const { query } = require("../config/db");
const { z } = require("zod");
const id = z.number().int().positive().max(2147483647);
const str = (n = 100) => z.string().trim().min(1).max(n);
const email = z.email().max(180).toLowerCase();
const password = z
  .string()
  .min(10)
  .refine((s) => Buffer.byteLength(s) <= 72, "Maximum 72 bytes");
const contact = {
  name: str(),
  email,
  phone: z
    .string()
    .regex(/^\+?[0-9 ()-]{7,23}$/)
    .refine((x) => x.replace(/\D/g, "").length >= 7),
  gender: z.enum(["Female", "Male", "Other", "Prefer not to say"]),
};
const patient = {
  ...contact,
  dob: z.iso.date().refine((x) => x >= "1900-01-01" && x <= new Date().toISOString().slice(0, 10)),
};
function check(ok, message = "Access denied", status = 403) {
  if (!ok) throw Object.assign(Error(message), { status, public: true });
}
async function identify(req, res, next) {
  const s = req.session;
  if (s.uid) {
    const [user] = await query(
      "SELECT id,name,role,email,phone,gender,must_change FROM users WHERE id=? AND version=? AND active=1 AND deleted=0 AND (role<>'doctor' OR must_change=0 OR temporary_expires>NOW())",
      [s.uid, s.version],
    );
    if (user && Date.now() < s.until) req.user = user;
  }
  next();
}
const allow =
  (...roles) =>
  (req, res, next) => {
    check(req.user, "Please sign in again", 401);
    check(!req.user.must_change && roles.includes(req.user.role));
    next();
  };
module.exports = { z, id, str, email, password, contact, patient, check, identify, allow };
