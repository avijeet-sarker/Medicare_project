const { query: q } = require("../config/db");
const { check, id } = require("../middleware/security");
const visits =
  " FROM appointments a JOIN availability v ON a.slot=v.id JOIN users d ON d.id=v.doctor JOIN users p ON p.id=a.patient ";
const access =
  "EXISTS(SELECT 1 FROM appointments a JOIN availability v ON v.id=a.slot WHERE a.patient=r.patient AND v.doctor=? AND a.status='Confirmed')";
async function dashboard(req, res) {
  const { role, id: uid } = req.user,
    admin = role === "admin",
    doctor = role === "doctor";
  const [{ today }] = await q("SELECT DATE_FORMAT(CURDATE(),'%Y-%m-%d') AS today");
  const data = { user: req.user, today };
  data.departments = await q("SELECT * FROM departments ORDER BY name");
  data.specializations = await q("SELECT * FROM specializations ORDER BY name");
  data.doctors = await q(
    "SELECT u.id,u.name,u.gender,u.active,d.specialization,s.name AS specialty,d.qualifications,d.registration,d.experience,d.clinic,d.fee,d.photo IS NOT NULL AS pictured" +
      (role === "patient" ? "" : ",u.email,u.phone") +
      " FROM doctors d JOIN users u ON u.id=d.id JOIN specializations s ON s.id=d.specialization WHERE u.deleted=0" +
      (admin ? "" : doctor ? " AND u.id=?" : " AND u.active=1"),
    doctor ? [uid] : [],
  );
  if (admin) {
    data.patients = await q(
      "SELECT u.id,u.name,u.gender,u.email,u.phone,u.active,p.dob FROM users u JOIN patients p ON u.id=p.id WHERE deleted=0",
    );
    data.logs = await q(
      "SELECT l.*,u.name FROM activity_logs l LEFT JOIN users u ON u.id=l.actor ORDER BY l.id DESC LIMIT 250",
    );
  }
  if (role === "patient")
    data.user.dob = (await q("SELECT dob FROM patients WHERE id=?", [uid]))[0].dob;
  data.appointments = await q(
    "SELECT a.id,a.patient,v.doctor,a.slot,a.status,v.starts,d.name AS physician,p.name AS person" +
      (admin ? "" : ",a.reason,r.instructions") +
      visits +
      (admin
        ? ""
        : " LEFT JOIN prescriptions r ON r.appointment=a.id WHERE " +
          (doctor ? "v.doctor" : "a.patient") +
          "=?") +
      " ORDER BY v.starts DESC",
    admin ? [] : [uid],
  );
  if (doctor) {
    const notes = await q(
      "SELECT n.appointment,n.body,n.sources FROM ai_notes n JOIN appointments a ON a.id=n.appointment JOIN availability v ON v.id=a.slot WHERE v.doctor=?",
      [uid],
    );
    const byVisit = new Map(notes.map((n) => [n.appointment, n]));
    for (const a of data.appointments) a.approvedNote = byVisit.get(a.id);
  }
  if (!admin) {
    data.slots = await q(
      "SELECT v.* FROM availability v JOIN users u ON u.id=v.doctor WHERE v.hidden=0 AND u.active=1 AND v.starts>NOW() AND NOT EXISTS(SELECT 1 FROM appointments WHERE reserved=v.id)" +
        (doctor ? " AND v.doctor=?" : "") +
        " ORDER BY starts",
      doctor ? [uid] : [],
    );
    data.records = await q(
      "SELECT r.id,r.patient,r.title,r.note,r.created,u.name FROM medical_records r JOIN users u ON u.id=r.patient WHERE " +
        (doctor ? access : "r.patient=?") +
        " ORDER BY r.id DESC",
      [uid],
    );
    data.notifications = await q(
      "SELECT message,created FROM notifications WHERE recipient=? ORDER BY id DESC LIMIT 100",
      [uid],
    );
  }
  res.json(data);
}
async function image(req, res) {
  const { role, id: uid } = req.user,
    key = id.parse(Number(req.params.id));
  check(["photo", "record"].includes(req.params.kind), "Image unavailable", 404);
  const [row] =
    req.params.kind === "photo"
      ? await q(
          "SELECT photo AS image FROM doctors JOIN users USING(id) WHERE id=? AND deleted=0" +
            (role === "admin" ? "" : role === "doctor" ? " AND id=?" : " AND active=1"),
          role === "doctor" ? [key, uid] : [key],
        )
      : await q(
          "SELECT image FROM medical_records r WHERE r.id=? AND " +
            (role === "doctor" ? access : "r.patient=?"),
          [key, uid],
        );
  check(row?.image, "Image unavailable", 404);
  res.type("image/jpeg").send(row.image);
}
module.exports = { dashboard, image };
