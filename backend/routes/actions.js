const router = require("express").Router();
const { transaction } = require("../config/db");
const { z, id, str, check, contact, patient, allow } = require("../middleware/security");
const image = require("../services/image");
const bcrypt = require("bcrypt");
const admin = ["admin"],
  doctor = ["doctor"],
  patientOnly = ["patient"],
  all = ["admin", "doctor", "patient"];
function action(path, roles, schema, fn) {
  router.post("/" + path, allow(...roles), async (req, res) => {
    if (req.body?.channel === "medi-ai") {
      check(
        req.user.role === "patient" &&
          ["book", "status"].includes(path) &&
          req.body.confirmed === true,
        "Confirm your selection first.",
        400,
      );
      await require("../services/ai").enabled("booking");
    }
    const b = z.object(schema).parse(req.body);
    const data = await transaction(async (q) => {
      const result = await fn(q, b, req.user.id, req.user.role);
      await q("INSERT INTO activity_logs(actor,action) VALUES (?,?)", [
        req.user.id,
        [
          path,
          b.id || result?.id,
          b.status,
          path === "account"
            ? b.remove
              ? "deleted"
              : b.active
                ? "activated"
                : "deactivated"
            : null,
        ]
          .filter(Boolean)
          .join(" "),
      ]);
      return result || { ok: true };
    });
    res.json(data);
  });
}
for (const table of ["departments", "specializations"]) {
  const spec = table === "specializations";
  action(
    table,
    admin,
    { id: id.optional(), name: str(), ...(spec ? { department: id } : {}) },
    async (q, b) => {
      const args = spec ? [b.name, b.department] : [b.name];
      if (b.id)
        await q("UPDATE " + table + " SET name=?" + (spec ? ",department=?" : "") + " WHERE id=?", [
          ...args,
          b.id,
        ]);
      else
        return {
          id: (
            await q(
              "INSERT INTO " +
                table +
                " (name" +
                (spec ? ",department" : "") +
                ") VALUES (" +
                (spec ? "?,?" : "?") +
                ")",
              args,
            )
          ).insertId,
        };
    },
  );
  action(table + "/remove", admin, { id }, async (q, b) => {
    await q("DELETE FROM " + table + " WHERE id=?", [b.id]);
  });
}
const details = {
  ...contact,
  specialization: id,
  qualifications: str(200),
  registration: str(80),
  experience: z.number().int().min(0).max(90),
  clinic: str(150),
  fee: z.number().min(0).max(99999999),
  photo: z.string().optional(),
};
action(
  "doctor",
  ["admin", "doctor"],
  { ...details, id: id.optional(), active: z.boolean().optional() },
  async (q, b, uid, role) => {
    const fields = [
      b.specialization,
      b.qualifications,
      b.registration,
      b.experience,
      b.clinic,
      b.fee,
    ];
    const user = [b.name, b.email, b.phone, b.gender];
    const photo = b.photo ? await image(b.photo, 600) : null;
    if (!b.id) {
      check(role === "admin");
      const password = require("../config/temporary").generate();
      const result = await q(
        "INSERT INTO users(name,email,phone,gender,role,active,must_change,password_hash,temporary_expires) VALUES (?,?,?,?,'doctor',?,1,?,NOW()+INTERVAL 30 MINUTE)",
        [...user, b.active ?? true, await bcrypt.hash(password, 12)],
      );
      await q("INSERT INTO doctors VALUES (?,?,?,?,?,?,?,?)", [result.insertId, ...fields, photo]);
      return { id: result.insertId, password };
    }
    check(role === "admin" || uid === b.id);
    const [old] = await q(
      "SELECT * FROM users WHERE id=? AND role='doctor' AND deleted=0 FOR UPDATE",
      [b.id],
    );
    check(old);
    if (role === "doctor") {
      const [d] = await q("SELECT * FROM doctors WHERE id=?", [uid]);
      check(
        b.registration === d.registration &&
          b.specialization === d.specialization &&
          b.email === old.email,
      );
    }
    const active = old.active;
    check(
      b.active === undefined || Number(b.active) === old.active,
      "Use the account activation button",
      400,
    );
    await q(
      "UPDATE users SET name=?,email=?,phone=?,gender=?,active=?,version=version+? WHERE id=?",
      [...user, active, Number(!active || old.email !== b.email), b.id],
    );
    if (!active || old.email !== b.email)
      await q("DELETE FROM password_reset_tokens WHERE user_id=?", [b.id]);
    await q(
      "UPDATE doctors SET specialization=?,qualifications=?,registration=?,experience=?,clinic=?,fee=?,photo=COALESCE(?,photo) WHERE id=?",
      [...fields, photo, b.id],
    );
  },
);
action("patient", ["admin", "patient"], { ...patient, id }, async (q, b, uid, role) => {
  check(role === "admin" || uid === b.id);
  const [old] = await q("SELECT email FROM users WHERE id=? AND role='patient' FOR UPDATE", [b.id]);
  check(old);
  if (role === "patient" && old.email !== b.email) {
    const [row] = await q("SELECT password_hash FROM users WHERE id=?", [uid]);
    check(
      await bcrypt.compare(z.string().max(72).parse(b.current), row.password_hash),
      "Enter your current password to change email",
      400,
    );
  }
  if (old.email !== b.email) await q("DELETE FROM password_reset_tokens WHERE user_id=?", [b.id]);
  await q("UPDATE users SET name=?,email=?,phone=?,gender=?,version=version+? WHERE id=?", [
    b.name,
    b.email,
    b.phone,
    b.gender,
    Number(old.email !== b.email),
    b.id,
  ]);
  await q("UPDATE patients SET dob=? WHERE id=?", [b.dob, b.id]);
});
action(
  "account",
  admin,
  { id, active: z.boolean(), remove: z.boolean().optional() },
  async (q, b) => {
    const [user] = await q(
      "SELECT role FROM users WHERE id=? AND role!='admin' AND deleted=0 FOR UPDATE",
      [b.id],
    );
    check(user && (!b.remove || user.role === "doctor"));
    if (!b.active || b.remove) {
      const pending = await q(
        "SELECT a.id FROM appointments a JOIN availability v ON v.id=a.slot WHERE (a.patient=? OR v.doctor=?) AND status IN ('Pending','Confirmed') FOR UPDATE",
        [b.id, b.id],
      );
      check(!pending.length, "Resolve active appointments first", 409);
    }
    await q("UPDATE users SET active=?,deleted=?,version=version+1 WHERE id=?", [
      b.remove ? false : b.active,
      !!b.remove,
      b.id,
    ]);
    await q("DELETE FROM password_reset_tokens WHERE user_id=?", [b.id]);
  },
);
action(
  "slot",
  doctor,
  { starts: z.iso.datetime({ local: true }).refine((x) => /^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(x)) },
  async (q, b, uid) => {
    const [existing] = await q(
      "SELECT id,hidden FROM availability WHERE doctor=? AND starts=? FOR UPDATE",
      [uid, b.starts],
    );
    check(!existing || existing.hidden, "This time already exists", 409);
    const r = await q(
      "INSERT INTO availability(doctor,starts) SELECT ?,? WHERE ?>NOW() ON DUPLICATE KEY UPDATE id=LAST_INSERT_ID(id),hidden=0",
      [uid, b.starts, b.starts],
    );
    check(r.affectedRows, "Choose a future time", 400);
    return { id: r.insertId };
  },
);
action("slot/remove", doctor, { id }, async (q, b, uid) => {
  const r = await q(
    "UPDATE availability SET hidden=1 WHERE id=? AND doctor=? AND NOT EXISTS(SELECT 1 FROM appointments WHERE reserved=?)",
    [b.id, uid, b.id],
  );
  check(r.affectedRows, "Slot unavailable", 409);
});
async function notify(q, doctor, patient, text) {
  await q("INSERT INTO notifications(recipient,message) VALUES (?,?),(?,?)", [
    doctor,
    text,
    patient,
    text,
  ]);
}
action(
  "book",
  patientOnly,
  { slot: id, reason: str(500), id: id.optional() },
  async (q, b, uid) => {
    const [v] = await q(
      "SELECT v.* FROM availability v JOIN users u ON u.id=v.doctor WHERE v.id=? AND hidden=0 AND active=1 AND starts>NOW() FOR UPDATE",
      [b.slot],
    );
    check(v, "Time no longer available", 409);
    check((await q("SELECT id FROM users WHERE id=? AND active=1 FOR UPDATE", [uid])).length);
    let key = b.id;
    if (key) {
      const r = await q(
        "UPDATE appointments a JOIN availability v ON v.id=a.slot SET a.slot=?,a.reason=?,a.status='Pending' WHERE a.id=? AND patient=? AND v.doctor=? AND a.status IN ('Pending','Confirmed') AND v.starts>NOW() AND a.slot<>?",
        [b.slot, b.reason, key, uid, v.doctor, b.slot],
      );
      check(r.affectedRows, "Cannot reschedule", 409);
      await q("DELETE FROM ai_consent WHERE appointment=?", [key]);
    } else
      key = (
        await q("INSERT INTO appointments(slot,patient,reason) VALUES (?,?,?)", [
          b.slot,
          uid,
          b.reason,
        ])
      ).insertId;
    await notify(
      q,
      v.doctor,
      uid,
      "Appointment #" + key + (b.id ? " rescheduled" : " requested") + " for " + v.starts,
    );
    return { id: key };
  },
);
action(
  "status",
  all,
  { id, status: z.enum(["Confirmed", "Rejected", "Completed", "Cancelled"]) },
  async (q, b, uid, role) => {
    const [a] = await q(
      "SELECT a.*,v.doctor FROM appointments a JOIN availability v ON v.id=a.slot WHERE a.id=? FOR UPDATE",
      [b.id],
    );
    check(
      a &&
        (role === "admin" ||
          (role === "doctor" && a.doctor === uid) ||
          (role === "patient" && a.patient === uid && b.status === "Cancelled")),
    );
    check(
      (
        { Pending: ["Confirmed", "Rejected", "Cancelled"], Confirmed: ["Completed", "Cancelled"] }[
          a.status
        ] || []
      ).includes(b.status),
      "Invalid status transition",
      409,
    );
    await q("UPDATE appointments SET status=? WHERE id=?", [b.status, b.id]);
    await notify(q, a.doctor, a.patient, "Appointment #" + b.id + " · " + b.status);
  },
);
action("prescription", doctor, { id, instructions: str(5000) }, async (q, b, uid) => {
  const [a] = await q(
    "SELECT patient FROM appointments a JOIN availability v ON v.id=a.slot WHERE a.id=? AND v.doctor=? AND a.status='Completed'",
    [b.id, uid],
  );
  check(a);
  await q(
    "INSERT INTO prescriptions(appointment,instructions) VALUES (?,?) ON DUPLICATE KEY UPDATE instructions=?",
    [b.id, b.instructions, b.instructions],
  );
  await q("INSERT INTO notifications(recipient,message) VALUES (?,?)", [
    a.patient,
    "Prescription updated for appointment #" + b.id,
  ]);
});
action(
  "record",
  patientOnly,
  { title: str(), note: z.string().max(500), image: z.string() },
  async (q, b, uid) => {
    return {
      id: (
        await q("INSERT INTO medical_records(patient,title,note,image) VALUES (?,?,?,?)", [
          uid,
          b.title,
          b.note,
          await image(b.image, 3200),
        ])
      ).insertId,
    };
  },
);
action("record/remove", patientOnly, { id }, async (q, b, uid) => {
  check(
    (await q("DELETE FROM medical_records WHERE patient=? AND id=?", [uid, b.id])).affectedRows,
  );
});
module.exports = router;
