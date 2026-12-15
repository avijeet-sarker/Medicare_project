const { query } = require("../config/db");
const { z, id } = require("../middleware/security");
const filters = z
  .object({
    q: z.string().trim().max(150).default(""),
    department: id.optional(),
    spec: id.optional(),
    doctor: id.optional(),
    availability: z.enum(["any", "open", "today", "week", "none"]).default("any"),
    min: z.number().int().min(0).max(90).optional(),
    max: z.number().min(0).max(99999999.99).optional(),
  })
  .strict();

// Keep time comparisons in MySQL's clinic timezone, just like booking.
const openSlot =
  "v.hidden=0 AND v.starts>NOW() AND NOT EXISTS (SELECT 1 FROM appointments a WHERE a.reserved=v.id)";
const availability = {
  any: "1=1",
  open: "o.nextSlot IS NOT NULL",
  none: "o.nextSlot IS NULL",
  today: "o.nextSlot < CURDATE() + INTERVAL 1 DAY",
  week: "o.nextSlot < NOW() + INTERVAL 7 DAY",
};
module.exports = async function search(req, res) {
  const f = filters.parse(req.body);
  const conditions = ["u.active=1", "u.deleted=0", availability[f.availability]];
  const params = [];
  function filter(sql, value) {
    if (value !== undefined) {
      conditions.push(sql);
      params.push(value);
    }
  }
  filter("d.id=?", f.doctor);
  filter("s.department=?", f.department);
  filter("d.specialization=?", f.spec);
  filter("d.experience>=?", f.min);
  filter("d.fee<=?", f.max);
  if (f.q) filter("LOCATE(LOWER(?),LOWER(CONCAT_WS(' ',u.name,t.name,s.name,d.clinic)))>0", f.q);
  const doctors = await query(
    `
 SELECT d.id,u.name,d.photo IS NOT NULL AS pictured,d.specialization,s.name AS specialty,
 t.name AS department,s.department AS departmentId,d.qualifications,d.experience,
 d.clinic,d.fee,d.registration,o.nextSlot
 FROM doctors d JOIN users u ON u.id=d.id
 JOIN specializations s ON s.id=d.specialization JOIN departments t ON t.id=s.department
 LEFT JOIN (SELECT v.doctor,MIN(v.starts) AS nextSlot FROM availability v
 WHERE ${openSlot} GROUP BY v.doctor) o ON o.doctor=d.id
 WHERE ${conditions.join(" AND ")}
 ORDER BY o.nextSlot IS NULL,o.nextSlot,u.name,d.id`,
    params,
  );
  const result = { doctors };
  if (f.doctor && doctors.length) {
    result.slots = await query(
      `SELECT v.id,v.starts FROM availability v JOIN users u ON u.id=v.doctor
 WHERE v.doctor=? AND u.active=1 AND u.deleted=0 AND ${openSlot} ORDER BY v.starts`,
      [f.doctor],
    );
  }
  res.json(result);
};
