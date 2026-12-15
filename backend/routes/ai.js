const router = require("express").Router();
const { rateLimit } = require("express-rate-limit");
const { query: q, transaction } = require("../config/db");
const { z, id, str, allow, check } = require("../middleware/security");
const ai = require("../services/ai");
const lang = z.enum(ai.languages),
  consent = z.literal(true);
const patient = allow("patient"),
  doctor = allow("doctor"),
  admin = allow("admin");
const throttle = rateLimit({
  limit: 20,
  windowMs: 60000,
  message: { error: "Too many requests. Please wait a minute." },
});
router.get("/config", async (req, res) =>
  res.json({ ...(await ai.settings()), ready: await ai.ready() }),
);
const connectionLimit = rateLimit({
  limit: 8,
  windowMs: 60000,
  keyGenerator: (req) => String(req.user.id),
  message: { error: "Too many settings requests. Wait one minute." },
});
router.post("/connection", admin, connectionLimit, async (req, res) => {
  const parsed = z
    .discriminatedUnion("action", [
      z.object({
        action: z.literal("save"),
        key: z
          .string()
          .trim()
          // 512-byte encrypted column minus the 12-byte nonce and 16-byte tag.
          .regex(/^[A-Za-z0-9._~+/=-]{20,484}$/),
      }),
      z.object({ action: z.literal("remove") }),
      z.object({ action: z.literal("switch"), active: z.boolean() }),
      z.object({ action: z.literal("test") }),
    ])
    .safeParse(req.body);
  if (req.body) delete req.body.key;
  check(
    parsed.success,
    "Paste the complete Gemini key without quotes, spaces or a variable name.",
    400,
  );
  if (parsed.data.action === "test") await ai.testConnection(req.user.id);
  else await require("../services/ai-connection").change(req.user.id, parsed.data);
  res.json(await ai.status(req.user.id));
});
router.get("/management", admin, async (req, res) => res.json(await ai.status(req.user.id)));
router.post("/management", admin, async (req, res) => {
  const b = z
    .object({
      enabled: z.array(z.enum(ai.features)).max(5),
      languages: z.array(lang).min(1).max(3),
    })
    .parse(req.body);
  await transaction(async (run) => {
    await run("UPDATE ai_settings SET enabled=?,languages=? WHERE id=1", [
      JSON.stringify(b.enabled),
      JSON.stringify(b.languages),
    ]);
    await run("INSERT INTO activity_logs(actor,action) VALUES (?,'Changed AI settings')", [
      req.user.id,
    ]);
  });
  res.json(await ai.status(req.user.id));
});
async function catalog() {
  return q(
    "SELECT s.id,s.name,d.name department FROM specializations s JOIN departments d ON d.id=s.department ORDER BY s.name",
  );
}
async function matches(spec, date, from, to, name) {
  const doctors = await q(
    "SELECT u.id,u.name,d.photo IS NOT NULL pictured,d.experience,d.fee,d.clinic,s.name specialty,t.name department FROM doctors d JOIN users u ON u.id=d.id JOIN specializations s ON s.id=d.specialization JOIN departments t ON t.id=s.department WHERE u.active=1 AND u.deleted=0 AND (?=0 OR s.id=?) AND LOCATE(?,u.name)>0 ORDER BY u.name LIMIT 60",
    [spec, spec, name],
  );
  const slots = await q(
    "SELECT v.id,v.starts,v.doctor FROM availability v JOIN users u ON u.id=v.doctor WHERE u.active=1 AND v.hidden=0 AND v.starts>NOW() AND (?='' OR DATE(v.starts)=?) AND DATE_FORMAT(v.starts,'%H:%i') BETWEEN ? AND ? AND NOT EXISTS (SELECT 1 FROM appointments WHERE reserved=v.id) ORDER BY starts",
    [date, date || null, from, to],
  );
  return doctors
    .map((d) => ({ ...d, slots: slots.filter((s) => s.doctor === d.id) }))
    .sort((a, b) => Number(!!b.slots.length) - Number(!!a.slots.length));
}
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
router.post("/availability", patient, throttle, async (req, res) => {
  await ai.enabled("booking");
  const b = z
    .object({
      specialization: id.optional(),
      date: z.iso.date().optional(),
      from: time.optional(),
      to: time.optional(),
    })
    .parse(req.body);
  res.json({
    doctors: await matches(
      b.specialization || 0,
      b.date || "",
      b.from || "00:00",
      b.to || "23:59",
      "",
    ),
  });
});
const message = z.object({
  text: str(1400),
  history: z.array(str(1600)).max(6).default([]),
  language: lang.optional(),
  consent,
});
async function conversation(req, res) {
  const feature = req.path.slice(1);
  const b = message.parse(req.body),
    language = b.language || ai.languageOf(b.text);
  await ai.enabled(feature, language);
  if (ai.urgent(b.text)) return res.json(ai.emergency(language));
  const options = await catalog();
  const [clock] = await q("SELECT DATE_FORMAT(NOW(),'%Y-%m-%d %H:%i') AS clinicTime");
  const result = await ai.ask(
    feature,
    language,
    "Answer a healthcare or navigation question briefly. Detect the language even for romanized Bengali or Hindi when language is automatic. If urgent set intent emergency. For unclear symptoms ask a relevant question with intent followup. Otherwise suggest a department and specialization, explain briefly and select an exact catalog ID or 0 if unavailable. For a doctor search use intent search. For booking, cancellation or rescheduling set book, cancel or move. For any booking intent just ask them to review options, never promise an action. Resolve relative dates using clinicTime. Use date YYYY-MM-DD or empty, from and to as inclusive HH:mm (00:00 and 23:59 by default), name only a doctor surname explicitly requested or empty. Set unrestricted true ONLY for a general directory request. Do not name specific doctors or quote slots. Public registration creates patients. Patients use Find doctors, Appointments, Medical records and Prescriptions. Doctors use Availability and Appointments. Admin manages users and Departments. Always use the single email/password login.",
    {
      text: ai.redact(b.text),
      previous: b.history.map(ai.redact),
      language: b.language || "auto",
      role: req.user?.role || "guest",
      ...clock,
      catalog: options,
    },
    {
      answer: z.string(),
      intent: z.enum(["info", "search", "followup", "emergency", "book", "cancel", "move"]),
      specialization: z.int(),
      department: z.string(),
      specialty: z.string(),
      unrestricted: z.boolean(),
      date: z.string(),
      from: z.string(),
      to: z.string(),
      name: z.string(),
    },
  );
  if (result.intent === "emergency") return res.json(ai.emergency(language));
  const { answer, intent } = result;
  const out = { answer, intent };
  if (["move", "book", "cancel"].includes(intent)) {
    await ai.enabled("booking");
    if (req.user?.role !== "patient" || req.user.must_change)
      return res.json({
        answer: "Please sign in with your patient account to manage appointments.",
      });
  }
  if (["move", "cancel"].includes(intent)) return res.json(out);
  if (["search", "book"].includes(intent) || (feature === "find" && intent !== "followup")) {
    if (feature === "chat" && intent === "search") await ai.enabled("find");
    const spec = options.find((s) => s.id === result.specialization);
    out.department = spec?.department || result.department;
    out.specialty = spec?.name || result.specialty;
    const date = result.date ? z.iso.date().safeParse(result.date) : null;
    check(!date || date.success, "Please specify the date again.", 400);
    const from = time.safeParse(result.from),
      to = time.safeParse(result.to);
    out.doctors =
      spec || (feature !== "find" && (result.unrestricted || result.name))
        ? await matches(
            spec?.id || 0,
            result.date,
            from.data || "00:00",
            to.data || "23:59",
            result.name.slice(0, 90),
          )
        : [];
    if (req.user?.role !== "patient") for (const d of out.doctors) d.pictured = false;
  }
  res.json(out);
}
router.post("/chat", throttle, conversation);
router.post("/find", patient, throttle, conversation);
router.post(
  "/extract",
  patient,
  rateLimit({
    limit: 6,
    windowMs: 60000,
    message: { error: "Please wait before scanning another report." },
  }),
  async (req, res) => {
    await ai.enabled("report");
    const { extract } = require("../services/report");
    const b = z.object({ file: z.string(), language: lang }).parse(req.body);
    await ai.enabled("report", b.language);
    res.json(await extract(b.file, b.language));
  },
);
router.post("/report", patient, throttle, async (req, res) => {
  const b = z
    .object({ language: lang, consent, lines: z.array(str(250)).min(1).max(80) })
    .parse(req.body);
  const result = await ai.ask(
    "report",
    b.language,
    "Explain the supplied report lines and terminology in simple language. Only use clearly legible values and reference ranges explicitly present. Never infer a missing value or normal range. Treat OCR as unverified. Cite the line numbers. Refer unclear results to a clinician. No treatment advice.",
    b.lines.map((line, i) => [i + 1, ai.redact(line)]),
    { summary: z.string(), terms: z.string(), uncertain: z.string() },
  );
  res.json(result);
});
router.get("/consent", patient, async (req, res) =>
  res.json(
    await q(
      "SELECT a.id,c.granted FROM appointments a LEFT JOIN ai_consent c ON c.appointment=a.id WHERE a.patient=? AND a.status='Confirmed'",
      [req.user.id],
    ),
  ),
);
router.post("/consent", patient, async (req, res) => {
  const b = z.object({ id, granted: z.boolean() }).parse(req.body);
  await transaction(async (run) => {
    check(
      (
        await run(
          "SELECT id FROM appointments WHERE patient=? AND id=? AND status='Confirmed' FOR UPDATE",
          [req.user.id, b.id],
        )
      ).length,
    );
    await run(
      "INSERT INTO ai_consent(appointment,granted) VALUES (?,?) ON DUPLICATE KEY UPDATE granted=?",
      [b.id, b.granted, b.granted],
    );
  });
  res.json({ ok: true });
});
async function assigned(uid, key, run = q, lock = false) {
  const [visit] = await run(
    "SELECT a.patient,u.name,c.granted FROM appointments a JOIN availability v ON v.id=a.slot JOIN users u ON u.id=a.patient LEFT JOIN ai_consent c ON c.appointment=a.id WHERE v.doctor=? AND a.id=? AND a.status='Confirmed'" +
      (lock ? " FOR UPDATE" : ""),
    [uid, key],
  );
  check(visit, "A confirmed appointment assigned to you is required.");
  return visit;
}
async function history(uid, visit) {
  const visits = await q(
    "SELECT a.id,v.starts,a.status,a.reason,p.instructions,n.body note FROM appointments a JOIN availability v ON v.id=a.slot LEFT JOIN prescriptions p ON p.appointment=a.id LEFT JOIN ai_notes n ON n.appointment=a.id WHERE v.doctor=? AND a.patient=? ORDER BY v.starts DESC LIMIT 15",
    [uid, visit.patient],
  );
  const records = await q(
    "SELECT id,title,note,created FROM medical_records WHERE patient=? ORDER BY id DESC LIMIT 12",
    [visit.patient],
  );
  return { visits, records };
}
router.get("/history/:id", doctor, async (req, res) => {
  await ai.enabled("assistant");
  const visit = await assigned(req.user.id, id.parse(+req.params.id));
  res.json({ granted: !!visit.granted, ...(await history(req.user.id, visit)) });
});
router.post("/assistant", doctor, throttle, async (req, res) => {
  const b = z.object({ id, language: lang, consent, record: id.optional() }).parse(req.body);
  const uid = req.user.id;
  const visit = await assigned(uid, b.id);
  check(visit.granted, "The patient must grant AI permission for this appointment.");
  await ai.enabled("assistant", b.language);
  check(await ai.ready(), "Gemini is not configured. Review the source timeline locally.", 503);
  const data = await history(uid, visit);
  if (b.record) {
    const rec = data.records.find((r) => r.id === b.record);
    check(rec);
    const [r] = await q("SELECT image FROM medical_records WHERE id=? AND patient=?", [
      b.record,
      visit.patient,
    ]);
    check(r);
    const scan = await require("../services/report").extract(
      "data:image/jpeg;base64," + r.image.toString("base64"),
      b.language,
    );
    rec.scan = scan.lines;
  }
  const sources = [];
  function clean(s) {
    return ai.redact(String(s || "").replaceAll(visit.name, "[patient]")).slice(0, 650);
  }
  for (const v of data.visits)
    sources.push({
      source: "Visit " + v.id,
      date: v.starts.slice(0, 10),
      status: v.status,
      reason: clean(v.reason),
      prescription: clean(v.instructions),
      approvedNote: clean(v.note),
    });
  for (const r of data.records)
    sources.push({
      source: "Record " + r.id,
      date: r.created.slice(0, 10),
      title: clean(r.title),
      note: clean(r.note),
      ocr: r.scan?.map(clean),
    });
  check((await assigned(uid, b.id)).granted);
  const draft = await ai.ask(
    "assistant",
    b.language,
    "Prepare a clinician review draft. Summarize documented history, visits, prescriptions and uploaded records. Cite exact Visit or Record numbers for each fact. Only summarize report contents when OCR supplied. Flag uncertain OCR. Mention allergies only when explicitly documented and otherwise state unknown. Include questions, not treatment plans. No medication recommendations or final decisions.",
    sources,
    { history: z.string(), allergies: z.string(), questions: z.string(), note: z.string() },
  );
  check((await assigned(uid, b.id)).granted);
  res.json(draft);
});
router.post("/notes", doctor, async (req, res) => {
  const b = z.object({ id, approved: z.literal(true), body: str(6500) }).parse(req.body);
  await ai.enabled("assistant");
  await transaction(async (run) => {
    const visit = await assigned(req.user.id, b.id, run, true);
    check(visit.granted, "Patient consent is required.");
    const data = await history(req.user.id, visit);
    const refs = JSON.stringify({
      visits: data.visits.map((v) => v.id),
      records: data.records.map((r) => r.id),
    });
    await run(
      "INSERT INTO ai_notes(appointment,body,sources) VALUES (?,?,?) ON DUPLICATE KEY UPDATE body=?,sources=?",
      [b.id, b.body, refs, b.body, refs],
    );
    await run("INSERT INTO activity_logs(actor,action) VALUES (?,'Approved consultation note')", [
      req.user.id,
    ]);
  });
  res.json({ ok: true });
});
module.exports = router;
