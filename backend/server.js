const express = require("express"),
  session = require("express-session"),
  path = require("path"),
  fs = require("fs");
const { pool } = require("./config/db");
const { identify, allow, check } = require("./middleware/security");
const Sessions = require("./models/sessions");
const { dashboard, image } = require("./controllers/dashboard");
const app = express(),
  e = process.env,
  web = path.resolve(__dirname, "../frontend");
const production = e.NODE_ENV === "production";
const directTLS = !!(e.TLS_KEY && e.TLS_CERT);
const proxy = e.RENDER === "true" || e.TRUST_PROXY === "1";
if (proxy) app.set("trust proxy", 1);
const secure = directTLS || proxy;
e.APP_URL ||= e.RENDER_EXTERNAL_URL || "";
let origin;
try {
  origin = new URL(e.APP_URL);
} catch {
  throw Error("Invalid APP_URL");
}
if (
  e.APP_URL !== origin.origin ||
  !e.SESSION_SECRET || e.SESSION_SECRET.length < 32 ||
  (secure ? origin.protocol !== "https:" :
    production || origin.protocol !== "http:" || !["localhost", "127.0.0.1"].includes(origin.hostname))
) throw Error("Check APP_URL, TLS and SESSION_SECRET");
app.get("/healthz", (req, res) => res.sendStatus(200));
app.use(
  require("helmet")({
    contentSecurityPolicy: {
      directives: {
        "upgrade-insecure-requests": secure ? [] : null,
        "frame-ancestors": ["'none'"],
        "base-uri": ["'none'"],
        "style-src": ["'self'"],
        "connect-src": ["'self'"],
        "object-src": ["'none'"],
      },
    },
    frameguard: { action: "deny" },
    strictTransportSecurity: secure,
  }),
);
for (const dir of ["css", "js", "assets"]) app.use("/" + dir, express.static(path.join(web, dir)));
app.use((req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});
app.use((req, res, next) => {

  if (
    req.get("host") !== origin.host ||
    (req.get("origin") && req.get("origin") !== origin.origin) ||
    (req.path.startsWith("/api/") && req.get("sec-fetch-site") === "cross-site")
  ) {
    return res.status(403).json({ error: "Open the configured Medicare address." });
  }
  next();
});
app.use(
  session({
    name: "mc.sid",
    secret: e.SESSION_SECRET,
    store: new Sessions(),
    resave: false,
    saveUninitialized: false,
    cookie: { httpOnly: true, secure, sameSite: "strict" },
  }),
);
app.use(identify);
for (const role of ["admin", "doctor", "patient"]) {
  app.get("/" + role + "/dashboard.html", (req, res) =>
    req.user?.role === role && !req.user.must_change
      ? res.sendFile(path.join(web, role, "dashboard.html"))
      : res.redirect("/"),
  );
}
for (const file of ["index", "register", "forgot-password"])
  app.get(file === "index" ? ["/", "/index.html"] : "/" + file + ".html", (req, res) =>
    res.sendFile(path.join(web, file + ".html")),
  );
app.use(
  "/api",
  (req, res, next) => {
    if (req.method !== "GET")
      check(
        req.session.csrf &&
          req.get("X-CSRF-Token") === req.session.csrf &&
          req.is("application/json"),
        "Reload this page and try again",
      );
    next();
  },
  (req, res, next) => {
    const upload = req.path === "/doctor" || req.path === "/record" || req.path === "/ai/extract";
    if (upload && (!req.user || req.user.must_change)) {
      return res
        .status(req.user ? 403 : 401)
        .json({ error: "Sign in with an authorized account." });
    }
    express.json({ limit: upload ? "4500kb" : "32kb", inflate: false })(req, res, next);
  },
  require("./routes/auth"),
);
const signed = allow("admin", "doctor", "patient");
app.get("/api/dashboard", signed, dashboard);
app.post("/api/doctors/search", allow("patient"), require("./controllers/doctor-search"));
app.get("/api/files/:kind/:id", signed, image);
app.use("/api/ai", require("./routes/ai"));
app.use("/api", require("./routes/actions"));
app.use((req, res) => res.status(404).json({ error: "Not found" }));
app.use((err, req, res, next) => {
  const invalid = err.name === "ZodError";
  const conflict = [
    "ER_DUP_ENTRY",
    "ER_ROW_IS_REFERENCED_2",
    "ER_NO_REFERENCED_ROW_2",
    "ER_LOCK_DEADLOCK",
  ].includes(err.code);
  const status = invalid ? 400 : conflict ? 409 : err.status || 500;
  if (status >= 500 && !err.public) console.error(err.code || err.name);
  res.status(status).json({
    error: err.public
      ? err.message
      : invalid
        ? "Check " + err.issues[0].path.join(".") + ": " + err.issues[0].message
        : conflict
          ? "Duplicate, unavailable or linked record. Refresh and try again."
          : status === 413
            ? "File too large"
            : "Unable to process request",
  });
});
const server = directTLS
  ? require("https").createServer(
      { key: fs.readFileSync(e.TLS_KEY), cert: fs.readFileSync(e.TLS_CERT) },
      app,
    )
  : require("http").createServer(app);
server.start = () => server.listen(Number(process.env.PORT || 3000),
  production || e.RENDER === "true" ? "0.0.0.0" : "127.0.0.1",
  () => console.log("Open " + origin.origin));
if (require.main === module)
  pool
    .query("SELECT id FROM admins LIMIT 1")
    .then(require("./config/temporary").prepare)
    .then(server.start)
    .catch((err) => {
      console.error("Database setup failed", err.code);
      process.exit(1);
    });
module.exports = server;
