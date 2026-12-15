const router = require("express").Router();
const { rateLimit } = require("express-rate-limit");
const { query, transaction } = require("../config/db");
const { z, str, email, password, patient, check } = require("../middleware/security");
const bcrypt = require("bcrypt"),
  crypto = require("crypto"),
  send = require("../services/mail");
const token = () => crypto.randomBytes(32).toString("hex");
const digest = (x) => crypto.createHash("sha256").update(x).digest("hex");
const limit = rateLimit({
  windowMs: 900000,
  limit: 20,
  message: { error: "Too many attempts. Try again later." },
});
const loginSchema = z.object({ email, password: strRaw() });
const dummy = bcrypt.hashSync(token(), 12);
router.get("/session", (req, res) => {
  req.session.csrf ||= token();
  res.json({ csrf: req.session.csrf, user: req.user || null });
});
router.post("/register", limit, async (req, res) => {
  const b = z.object({ ...patient, password, confirm: password }).parse(req.body);
  check(b.password === b.confirm, "Passwords do not match", 400);
  const hash = await bcrypt.hash(b.password, 12);
  await transaction(async (q) => {
    const { insertId } = await q(
      "INSERT INTO users(role,name,email,phone,gender,password_hash) VALUES ('patient',?,?,?,?,?)",
      [b.name, b.email, b.phone, b.gender, hash],
    );
    await q("INSERT INTO patients VALUES (?,?)", [insertId, b.dob]);
    await q("INSERT INTO activity_logs(actor,action) VALUES (?,'Registered')", [insertId]);
  });
  res.json({ ok: true });
});
router.post(
  "/login",
  rateLimit({
    windowMs: 900000,
    limit: 10,
    skipSuccessfulRequests: true,
    message: { error: "Too many unsuccessful logins. Try again later." },
  }),
  async (req, res) => {
    // Ignore any client-supplied role. The unique email identifies the account.
    const parsed = loginSchema.safeParse(req.body);
    check(parsed.success, "Invalid email or password", 401);
    const b = parsed.data;
    const [u] = await query(
      "SELECT id, role, password_hash, active, deleted, version, must_change FROM users WHERE email=? AND (role<>'doctor' OR must_change=0 OR temporary_expires>NOW())",
      [b.email],
    );
    const valid = await bcrypt.compare(b.password, u?.password_hash || dummy);
    check(
      valid && u?.active && !u.deleted && Buffer.byteLength(b.password) <= 72,
      "Invalid email or password",
      401,
    );
    await new Promise((resolve, reject) =>
      req.session.regenerate((err) => (err ? reject(err) : resolve())),
    );
    const ttl = 1800;
    Object.assign(req.session, {
      uid: u.id,
      version: u.version,
      until: Date.now() + ttl * 1000,
      ttl,
      csrf: token(),
    });
    await query("INSERT INTO activity_logs(actor,action) VALUES (?,'Signed in')", [u.id]);
    res.json({ role: u.role, change: !!u.must_change, csrf: req.session.csrf });
  },
);
function strRaw() {
  return z.string().min(1).max(72);
}
router.post("/logout", (req, res, next) =>
  req.session.destroy((err) => (err ? next(err) : res.clearCookie("mc.sid").json({ ok: true }))),
);
router.post("/logout-all", async (req, res, next) => {
  check(req.user, "Sign in again", 401);
  await transaction(async (q) => {
    await q("UPDATE users SET version=version+1 WHERE id=?", [req.user.id]);
    await q("DELETE FROM password_reset_tokens WHERE user_id=?", [req.user.id]);
    await q("INSERT INTO activity_logs(actor,action) VALUES (?,'Signed out everywhere')", [req.user.id]);
  });
  req.session.destroy((err) => err ? next(err) : res.clearCookie("mc.sid").json({ok:true}));
});
router.post("/forgot", limit, async (req, res) => {
  const address = email.parse(req.body.email);
  check(
    process.env.SMTP_HOST && process.env.SMTP_FROM,
    "Email delivery is not configured. Contact the administrator.",
    503,
  );
  const key = token();
  const recipient = await transaction(async (q) => {
    const [u] = await q("SELECT id,email FROM users WHERE email=? AND active=1 AND deleted=0 FOR UPDATE", [address]);
    if (!u || u.email !== address) return null;
    await q(
      "REPLACE INTO password_reset_tokens VALUES (?,?,DATE_ADD(NOW(),INTERVAL 15 MINUTE))",
      [u.id, digest(key)],
    );
    return u.email;
  });
  if (recipient) send(recipient, key).catch(() => console.error("Password reset email delivery failed"));
  res.json({ ok: true });
});
router.post(["/reset", "/password"], limit, async (req, res) => {
  const b = z.object({ password, confirm: password }).parse(req.body);
  check(b.password === b.confirm, "Passwords do not match", 400);
  const reset = req.path === "/reset";
  if (!reset) check(req.user, "Sign in again", 401);
  await transaction(async (q) => {
    let uid = req.user?.id;
    if (reset) {
      const [row] = await q(
        "SELECT user_id FROM password_reset_tokens WHERE digest=? AND expires>NOW() FOR UPDATE",
        [digest(str(64).parse(req.body.token))],
      );
      check(row, "Invalid or expired link", 400);
      uid = row.user_id;
    }
    const [u] = await q(
      "SELECT password_hash,version,must_change,temporary_expires>NOW() fresh FROM users WHERE id=? AND active=1 AND deleted=0 FOR UPDATE",
      [uid],
    );
    check(u);
    if (!reset) check(u.version === req.session.version && (!u.must_change || u.fresh), "Sign in again", 401);
    if (!reset)
      check(
        await bcrypt.compare(strRaw().parse(req.body.current), u.password_hash),
        "Incorrect current password",
        400,
      );
    check(!(await bcrypt.compare(b.password, u.password_hash)), "Choose a different password", 400);
    await q("UPDATE users SET password_hash=?,must_change=0,temporary_expires=NULL,version=version+1 WHERE id=?", [
      await bcrypt.hash(b.password, 12),
      uid,
    ]);
    await q("DELETE FROM password_reset_tokens WHERE user_id=?", [uid]);
    await q("INSERT INTO activity_logs(actor,action) VALUES (?,'Password changed')", [uid]);
  });
  res.json({ ok: true });
});
router.post("/doctor/reset", require("../middleware/security").allow("admin"),
  rateLimit({ windowMs: 900000, limit: 5, skipSuccessfulRequests: true,
    message: { error: "Too many attempts. Try again later." } }),
  async (req, res) => {
    const { id, current } = z.object({
      id: z.number().int().positive(),
      current: strRaw().refine(value => Buffer.byteLength(value) <= 72),
      confirmed: z.literal("yes"),
    }).parse(req.body);
    const password = await transaction(async q => {
      const [admin] = await q(
        "SELECT password_hash FROM users WHERE id=? AND role='admin' AND active=1 AND deleted=0 AND version=? FOR UPDATE",
        [req.user.id, req.session.version],
      );
      check(admin && await bcrypt.compare(current, admin.password_hash), "Incorrect administrator password");
      const temporary = require("../config/temporary").generate();
      const result = await q(
        "UPDATE users SET password_hash=?,must_change=1,temporary_expires=NOW()+INTERVAL 30 MINUTE,version=version+1 WHERE id=? AND role='doctor' AND deleted=0",
        [await bcrypt.hash(temporary, 12), id],
      );
      check(result.affectedRows, "Doctor unavailable", 404);
      await q("DELETE FROM password_reset_tokens WHERE user_id=?", [id]);
      await q("INSERT INTO activity_logs(actor,action) VALUES (?,?)", [req.user.id, "Password reset for doctor #" + id]);
      return temporary;
    });
    res.json({ password });
  });
module.exports = router;
