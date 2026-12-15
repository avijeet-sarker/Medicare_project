// Run from backend. A fresh random database is always used.
const assert = require("node:assert/strict"),
  crypto = require("node:crypto"),
  fs = require("node:fs"),
  path = require("node:path");
const backend = path.resolve(__dirname, "../backend");
const lib = require("module").createRequire(backend + "/package.json");
lib("dotenv").config({ path: backend + "/.env", quiet: true });
const e = process.env;
const random = () => crypto.randomBytes(20).toString("hex");
const schema = "mc_test_" + random().slice(0, 16);
const adminPass = random(),
  patientPass = random(),
  newPass = random();
const mailbox = [];
const smtp = require("net").createServer((socket) => {
  socket.setEncoding("utf8");
  socket.write("220 localhost ESMTP\r\n");
  let buffer = "",
    message = null;
  socket.on("data", (part) => {
    buffer += part;
    while (buffer.includes("\r\n")) {
      const i = buffer.indexOf("\r\n"),
        line = buffer.slice(0, i);
      buffer = buffer.slice(i + 2);
      if (message !== null) {
        if (line !== ".") {
          message += line + "\n";
          continue;
        }
        mailbox.push(message.replace(/=\n/g, ""));
        message = null;
      } else if (line === "DATA") {
        message = "";
        socket.write("354 Send data\r\n");
        continue;
      } else if (line === "QUIT") {
        socket.end("221 Bye\r\n");
        return;
      }
      socket.write("250 OK\r\n");
    }
  });
});
const listen = (s) => new Promise((ok, fail) => s.once("error", fail).listen(0, "127.0.0.1", ok));
async function client() {
  let cookie = "",
    csrf;
  async function request(path, body, status = 200) {
    const res = await fetch(e.APP_URL + "/api/" + path, {
      method: body ? "POST" : "GET",
      redirect: "manual",
      headers: { cookie, "Content-Type": "application/json", "X-CSRF-Token": csrf || "" },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (res.headers.get("set-cookie")) cookie = res.headers.get("set-cookie").split(";")[0];
    const data = res.headers.get("content-type")?.includes("json")
      ? await res.json()
      : await res.arrayBuffer();
    assert.equal(res.status, status, path + " " + (data.error || "") + " HTTP " + res.status);
    if (data.csrf) csrf = data.csrf;
    return data;
  }
  await request("session");
  return request;
}
async function run() {
  const db = await lib("mysql2/promise").createConnection({
    host: e.DB_HOST || "127.0.0.1",
    user: e.TEST_DB_USER || e.DB_USER,
    password: e.TEST_DB_PASSWORD || e.DB_PASSWORD,
    port: +e.DB_PORT || 3306,
    serverPublicKey: e.DB_PUBLIC_KEY ? fs.readFileSync(e.DB_PUBLIC_KEY) : undefined,
  });
  let created = false,
    server,
    pool;
  try {
    await db.query("CREATE DATABASE " + schema + " CHARACTER SET utf8mb4");
    created = true;
    await db.query("USE " + schema);
    for (const sql of fs.readFileSync(__dirname + "/../database/schema.sql", "utf8").split(";"))
      if (sql.trim()) await db.query(sql.trim());
    for (const sql of fs.readFileSync(__dirname + "/../database/ai.sql", "utf8").split(";"))
      if (sql.trim()) await db.query(sql.trim());
    await listen(smtp);
    Object.assign(e, {
      DB_NAME: schema,
      DB_USER: e.TEST_DB_USER || e.DB_USER,
      DB_PASSWORD: e.TEST_DB_PASSWORD || e.DB_PASSWORD,
      ADMIN_EMAIL: "initial@example.test",
      ADMIN_PASSWORD: adminPass,
      NODE_ENV: "test",
      AI_ENCRYPTION_KEY: crypto.randomBytes(32).toString("base64"),
      SESSION_SECRET: random(),
      SMTP_HOST: "127.0.0.1",
      SMTP_PORT: String(smtp.address().port),
      SMTP_FROM: "portal@example.test",
      SMTP_USER: "",
      TLS_KEY: "",
      TLS_CERT: "",
      APP_URL: "http://127.0.0.1",
    });
    require("child_process").execFileSync(process.execPath, [backend + "/scripts/admin.js"]);
    const probe = require("net").createServer();
    await listen(probe);
    const port = probe.address().port;
    await new Promise(resolve => probe.close(resolve));
    e.APP_URL += ":" + port;
    server = lib("./server");
    pool = lib("./config/db").pool;
    await new Promise((resolve, reject) => server.once("error", reject).listen(port, "127.0.0.1", resolve));
    const headers = await fetch(e.APP_URL + "/");
    assert.equal(headers.headers.get("x-frame-options"), "DENY");
    assert.equal(
      (
        await fetch(e.APP_URL + "/api/session", {
          headers: { Origin: "https://unrelated.example" },
        })
      ).status,
      403,
    );
    const a = await client(),
      d = await client(),
      p = await client(),
      other = await client();
    const dash = "dashboard";
    await a(dash, null, 401);
    assert.equal(
      (await fetch(e.APP_URL + "/admin/dashboard.html", { redirect: "manual" })).status,
      302,
    );
    assert.equal((await fetch(e.APP_URL + "/api/register", { method: "POST" })).status, 403);
    assert.equal(
      (await a("login", { email: e.ADMIN_EMAIL, password: "invalid" }, 401)).error,
      "Invalid email or password",
    );
    await a("login", { email: e.ADMIN_EMAIL, password: adminPass });
    await p("ai/connection", { action: "remove" }, 401);
    const endpoint = "ai/connection";
    if (e.BROWSER_TEST === "1") await require("./connection")();
    const credential = "AQ." + random(),
      replacement = random();
    const saved = await a(endpoint, { action: "save", key: credential });
    assert(saved.connection.configured && !saved.connection.connected);
    assert(!JSON.stringify(saved).includes(credential));
    const stored = (await db.query("SELECT * FROM ai_connection"))[0][0];
    assert(!stored.encrypted.includes(credential));
    const vault = lib("./services/ai-connection");
    assert(vault.open(stored) === credential);
    const altered = Buffer.from(stored.encrypted);
    altered[altered.length - 1] ^= 1;
    assert.throws(() => vault.open({ ...stored, encrypted: altered }));
    await assert.rejects(vault.change(stored.owner + 1, { action: "remove" }));
    const normalFetch = global.fetch;
    let probes = 0,
      validProbe = true;
    // A transport stub restricted to this isolated test, never sent to Google.
    global.fetch = async (url, options) => {
      if (!String(url).startsWith("https://generativelanguage.googleapis.com/"))
        return normalFetch(url, options);
      probes++;
      validProbe &&=
        options.headers["x-goog-api-key"] === (probes === 1 ? credential : replacement) &&
        !options.body.includes(credential) &&
        !options.body.includes(replacement) &&
        JSON.parse(JSON.parse(options.body).contents[0].parts[0].text).ping === "OK";
      return probes === 1
        ? Response.json({
            candidates: [{ content: { parts: [{ text: '{"status":"OK"}' }] } }],
            usageMetadata: { totalTokenCount: 5 },
          })
        : new Response(null, { status: 429 });
    };
    try {
      const connected = await a(endpoint, { action: "test" });
      assert(connected.connection.connected && connected.ready);
      assert(!JSON.stringify(connected).includes(credential));
      await a(endpoint, { action: "switch", active: false });
      await a("ai/chat", { text: "Private test", consent: true }, 403);
      await a(endpoint, { action: "switch", active: true });
      assert(!(await a(endpoint, { action: "save", key: replacement })).connection.connected);
      await a(endpoint, { action: "test" }, 429);
      assert(validProbe && probes === 2);
      assert(!(await a(endpoint, { action: "remove" })).connection.configured);
      assert.equal((await db.query("SELECT encrypted FROM ai_connection"))[0][0].encrypted, null);
    } finally {
      global.fetch = normalFetch;
    }
    console.log(
      "AI credential encryption, tamper detection, owner checks, simulated connection, quota, disable and deletion passed",
    );
    const dep = await a("departments", { name: "Test department" });
    const spec = await a("specializations", { department: dep.id, name: "Test specialty" });
    const contact = {
      name: "Test physician",
      email: "doctor@example.test",
      gender: "Other",
      phone: "0000000000",
    };
    const picture =
      "data:image/png;base64," +
      (
        await lib("sharp")({ create: { width: 4, height: 4, channels: 3, background: "teal" } })
          .png()
          .toBuffer()
      ).toString("base64");
    const doctor = await a("doctor", {
      ...contact,
      experience: 4,
      clinic: "Test clinic",
      registration: "TEST-1",
      specialization: spec.id,
      fee: 50,
      qualifications: "Test",
      photo: picture,
    });
    const secondDoctor = await a("doctor", {
      ...contact,
      email: "second@example.test",
      experience: 5,
      clinic: "Another clinic",
      registration: "TEST-2",
      specialization: spec.id,
      fee: 90,
      qualifications: "Test",
    });
    const colleague = await client();
    const credentials = {
      email: "second@example.test",
      password: secondDoctor.password,
    };
    await colleague("login", credentials);
    await colleague("password", {
      current: secondDoctor.password,
      password: newPass,
      confirm: newPass,
    });
    await colleague("login", { ...credentials, password: newPass });
    const login = { email: contact.email, password: doctor.password };
    assert((await d("login", login)).change);
    await d(dash, null, 403);
    await d("password", { current: doctor.password, password: newPass, confirm: newPass });
    await d(dash, null, 401);
    await d("login", { ...login, password: newPass });
    const resetDoctor = { id: doctor.id, current: adminPass, confirmed: "yes" };
    await d("doctor/reset", resetDoctor, 403);
    await a("doctor/reset", { ...resetDoctor, confirmed: undefined }, 400);
    await a("doctor/reset", { ...resetDoctor, current: "incorrect" }, 403);
    await d(dash);
    const expired = await a("doctor/reset", resetDoctor);
    await d(dash, null, 401);
    await d("login", { ...login, password: newPass }, 401);
    assert((await d("login", { ...login, password: expired.password })).change);
    await db.query("UPDATE users SET temporary_expires=NOW()-INTERVAL 1 SECOND WHERE id=?", [doctor.id]);
    await d("password", { current: expired.password, password: newPass, confirm: newPass }, 401);
    await d("login", { ...login, password: expired.password }, 401);
    const issued = await a("doctor/reset", resetDoctor);
    assert(issued.password !== expired.password);
    assert((await d("login", { ...login, password: issued.password })).change);
    await d(dash, null, 403);
    await d("password", { current: issued.password, password: newPass, confirm: newPass });
    await d("login", { ...login, password: newPass });
    const [logs] = await db.query("SELECT action FROM activity_logs WHERE action LIKE 'Password reset for doctor #%'");
    assert.equal(logs.length, 2);
    assert(logs.every(row => row.action === "Password reset for doctor #" + doctor.id));
    const slot = await d("slot", { starts: "2099-12-12T10:00" });
    const second = await d("slot", { starts: "2099-12-12T11:00" });
    const patient = {
      ...contact,
      name: "Test patient",
      email: "patient@example.test",
      dob: "2000-01-01",
      password: patientPass,
      confirm: patientPass,
    };
    await p("register", { ...patient, role: "admin" });
    assert.equal(
      (await p("login", { email: patient.email, password: patientPass, role: "admin" })).role,
      "patient",
    );
    await p("departments", { name: "Denied" }, 403);
    await other("register", { ...patient, email: "other@example.test" });
    await other("login", { email: "other@example.test", password: patientPass });
    await p("doctor", {}, 403);
    assert((await p(dash)).doctors.find((x) => x.name === contact.name));
    const record = await p("record", { title: "Scan", note: "Test", image: picture });
    await p("record", { title: "Invalid", note: "", image: "data:image/png;base64,bm8=" }, 400);
    await other("files/record/" + record.id, null, 404);
    await d("files/record/" + record.id, null, 404);
    const search = async (filters) => (await p("doctors/search", filters)).doctors;
    await d("doctors/search", {}, 403);
    await a("doctors/search", {}, 403);
    await p("doctors/search", { department: -1 }, 400);
    await p("doctors/search", { availability: "invalid" }, 400);
    const combined = { department: dep.id, spec: spec.id, availability: "open", min: 4, max: 50 };
    for (const q of ["pHYsi", "DEPART", "specia", "test clinic"]) {
      const matches = await search({ ...combined, q });
      assert.equal(matches.length, 1);
      assert.equal(matches[0].id, doctor.id);
      assert(matches[0].pictured && matches[0].nextSlot);
      for (const key of ["password_hash", "phone", "email", "photo"]) assert(!(key in matches[0]));
    }
    assert.equal((await search({ q: "%_" })).length, 0);
    assert.equal((await search({ availability: "none" }))[0].id, secondDoctor.id);
    assert.equal((await search({ availability: "today" })).length, 0);
    assert.equal((await search({ availability: "week" })).length, 0);
    assert.equal((await search({ ...combined, min: 5 })).length, 0);
    await a("departments", { id: dep.id, name: "Updated directory" });
    assert.equal((await search({ q: "updated dir" })).length, 2);
    await a("departments", { id: dep.id, name: "Test department" });
    const booking = { slot: slot.id, reason: "Test visit" };
    await p("ai/management", null, 403);
    await p("ai/connection", { action: "save", key: random() }, 403);
    await d("ai/connection", { action: "test" }, 403);
    const cfg = await a("ai/management");
    assert.equal(cfg.ready, false);
    await a("ai/management", { enabled: ["chat"], languages: ["en"] });
    await p("ai/availability", {}, 403);
    await a("ai/management", { enabled: cfg.enabled, languages: cfg.languages });
    const chat = { text: "Where can I find doctors?", consent: true };
    await p("ai/chat", chat, 503);
    await p("ai/chat", { ...chat, consent: false }, 400);
    await p("ai/find", chat, 503);
    for (const text of ["chest pain", "বুকে ব্যথা", "सीने में दर्द"])
      assert((await p("ai/find", { text, consent: true })).urgent);
    await p("ai/report", { language: "en", lines: ["Sample 12 U 5-10"], consent: false }, 400);
    await p("ai/report", { language: "en", lines: ["Sample 12 U 5-10"], consent: true }, 503);
    const matches = (
      await p("ai/availability", {
        specialization: spec.id,
        date: "2099-12-12",
        from: "10:00",
        to: "10:15",
      })
    ).doctors;
    assert.deepEqual(
      matches.find((x) => x.id === doctor.id).slots.map((s) => s.id),
      [slot.id],
    );
    await p("book", { ...booking, channel: "medi-ai" }, 400);
    const { id } = await p("book", { ...booking, channel: "medi-ai", confirmed: true });
    await p("ai/extract", { file: "data:image/png;base64,bm8=", language: "en" }, 400);
    const { createCanvas } = lib("@napi-rs/canvas");
    const canvas = createCanvas(920, 160),
      ctx = canvas.getContext("2d");
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, 920, 160);
    ctx.fillStyle = "black";
    ctx.font = "42px Arial";
    ctx.fillText("Sample 123 mg/dL 80 - 100", 30, 80);
    const scan = await p("ai/extract", {
      file: "data:image/png;base64," + canvas.toBuffer("image/png").toString("base64"),
      language: "en",
    });
    assert(scan.ocr && scan.rows[0].outside);
    console.log(
      "AI controls, emergency routing, missing key, database matching, OCR, consent and booking checks passed",
    );
    await other("book", booking, 409);
    assert.deepEqual(
      (await p("doctors/search", { doctor: doctor.id })).slots.map((x) => x.id),
      [second.id],
    );
    assert.equal((await a(dash)).appointments[0].status, "Pending");
    await other("status", { id, status: "Cancelled" }, 403);
    await p("book", { ...booking, id, slot: second.id });
    assert.equal((await p(dash)).slots[0].id, slot.id);
    await d("status", { id, status: "Confirmed" });
    await colleague("ai/history/" + id, null, 403);
    await other("ai/consent", { id, granted: true }, 403);
    await d("ai/assistant", { id, language: "en", consent: true }, 403);
    await p("ai/consent", { id, granted: true });
    assert((await d("ai/history/" + id)).granted);
    await d("ai/assistant", { id, language: "en", consent: true }, 503);
    await d("ai/notes", { id, body: "Test", approved: false }, 400);
    await d("ai/notes", { id, body: "Test", approved: true });
    assert.equal((await d("ai/history/" + id)).visits[0].note, "Test");
    assert.equal((await d(dash)).appointments[0].approvedNote.body, "Test");
    assert.equal((await p(dash)).appointments[0].approvedNote, undefined);
    await p("ai/consent", { id, granted: false });
    await d("ai/notes", { id, body: "Test", approved: true }, 403);
    await d("files/record/" + record.id);
    await colleague("files/record/" + record.id, null, 404);
    await colleague("status", { id, status: "Completed" }, 403);
    assert.equal((await colleague(dash)).appointments.length, 0);
    await a("account", { id: doctor.id, active: false }, 409);
    assert.equal((await a(dash)).appointments[0].status, "Confirmed");
    await d("status", { id, status: "Completed" });
    await d("files/record/" + record.id, null, 404);
    await d("ai/history/" + id, null, 403);
    await d("prescription", { id, instructions: "Synthetic test text" });
    await colleague("prescription", { id, instructions: "Denied" }, 403);
    await a("account", { id: secondDoctor.id, active: false, remove: true });
    await colleague(dash, null, 401);
    assert.equal((await search({ doctor: secondDoctor.id })).length, 0);
    console.log("Search, combined filters, live catalog, availability and field privacy passed");
    assert.equal((await p(dash)).appointments[0].instructions, "Synthetic test text");
    assert.equal((await other(dash)).appointments.length, 0);
    assert.equal((await a(dash)).appointments[0].status, "Completed");
    for (const status of ["Rejected", "Cancelled"]) {
      const visit = await p("book", booking);
      await (status === "Rejected" ? d : p)("status", { id: visit.id, status });
    }
    const [persisted] = await db.query("SELECT * FROM prescriptions");
    assert.equal(persisted.length, 1);
    await p("forgot", { email: patient.email });
    for (let i = 0; i < 50 && !mailbox.length; i++) await new Promise((ok) => setTimeout(ok, 100));
    const token = mailbox[0]?.match(/#([a-f0-9]{64})/)?.[1];
    assert(token, "SMTP reset token");
    const reset = { token, password: newPass, confirm: newPass };
    await p("reset", reset);
    await p("reset", reset, 400);
    await p(dash, null, 401);
    await p("login", { email: patient.email, password: newPass });
    assert.equal((await p(dash)).appointments.length, 3);
    const concurrent = await Promise.allSettled([p("book", booking), other("book", booking)]);
    assert.equal(concurrent.filter((r) => r.status === "fulfilled").length, 1);
    assert.equal(
      (await db.query("SELECT COUNT(*) n FROM appointments WHERE reserved=?", [slot.id]))[0][0].n,
      1,
    );
    const another = await client();
    await another("login", { email: patient.email, password: newPass });
    await p("logout-all", {});
    await another(dash, null, 401);
    await p(dash, null, 401);
    await d("logout", {});
    await d(dash, null, 401);
    await db.query("UPDATE sessions SET expires=NOW() - INTERVAL 1 SECOND");
    await a(dash, null, 401);
    if (e.BROWSER_TEST === "1") await require("./browser")(e.APP_URL, e.ADMIN_EMAIL, adminPass);
    await a("session");
    for (let i = 0; i < 7; i++) await a("login", { email: e.ADMIN_EMAIL, password: "wrong" }, 401);
    await a("login", { email: e.ADMIN_EMAIL, password: "wrong" }, 429);
    console.log(
      "Passed: roles, initial password, visits, records, prescriptions, privacy, SMTP reset, logout, expiry and persistence",
    );
  } finally {
    server?.close();
    smtp.close();
    if (pool) await pool.end();
    if (created) await db.query("DROP DATABASE " + schema);
    await db.end();
  }
}
run().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
