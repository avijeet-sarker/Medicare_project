const { pool, query } = require("../config/db");
const { spawn, execFileSync } = require("node:child_process");
const path = require("node:path");
const e = process.env;
async function start() {
  const server = require("../server");
  let admins;
  try {
    admins = await query("SELECT id FROM admins LIMIT 1");
  } catch (err) {
    if (
      e.NODE_ENV === "production" ||
      err.code !== "ECONNREFUSED" ||
      e.LOCAL_MYSQL !== "1" ||
      process.platform !== "win32"
    )
      throw err;
    const root = path.join(e.LOCALAPPDATA, "MediConnect");
    const db = spawn(
      path.join(root, "mysql/bin/mysqld.exe"),
      [
        "--no-defaults",
        "--datadir=" + path.join(root, "data"),
        "--port=33892",
        "--bind-address=127.0.0.1",
        "--mysqlx=OFF",
      ],
      { windowsHide: true, detached: true, stdio: "ignore" },
    );
    db.unref();
    console.log("Starting local MySQL…");
    for (let i = 0; i < 30; i++) {
      await new Promise((done) => setTimeout(done, 500));
      try {
        admins = await query("SELECT id FROM admins LIMIT 1");
        break;
      } catch (error) {
        if (error.code !== "ECONNREFUSED" || i === 29) throw error;
      }
    }
  }
  if (!admins.length) {
    if (e.NODE_ENV === "production" && (!e.ADMIN_EMAIL || !e.ADMIN_PASSWORD))
      throw Error("Missing bootstrap credentials");
    console.log("Initializing first administrator");
    execFileSync(process.execPath, [path.join(__dirname, "admin.js")], {
      stdio: "inherit",
    });
  }
  delete e.ADMIN_EMAIL;
  delete e.ADMIN_PASSWORD;
  delete e.ADMIN_NAME;
  await require("../config/temporary").prepare();
  server.start();
}
start().catch((err) => {
  console.error(
    "Startup failed. Check database settings or administrator setup.",
    err.code || "",
  );
  pool.end();
  process.exitCode = 1;
});
