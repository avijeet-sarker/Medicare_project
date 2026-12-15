if (process.env.NODE_ENV !== "production") require("dotenv").config({ path: require("path").join(__dirname, "../.env"), quiet: true });
const e = process.env;
for (const key of ["DB_USER", "DB_NAME", "DB_PASSWORD"]) if (!e[key]) throw Error("Missing " + key);
const production = e.NODE_ENV === "production";
if (production && !e.DB_HOST) throw Error("Missing DB_HOST");
const local = !e.DB_HOST || ["localhost", "127.0.0.1"].includes(e.DB_HOST);
const ssl = !local || e.DB_SSL === "1" ? {
  rejectUnauthorized: true,
  verifyIdentity: true,
  ...(e.DB_SSL_CA ? { ca: require("fs").readFileSync(e.DB_SSL_CA, "utf8") } : {}),
} : undefined;
if (production && local && e.RENDER === "true") throw Error("Remote DB_HOST required");
const pool = require("mysql2/promise").createPool({
  ssl,
  connectionLimit: 5,
  serverPublicKey: e.DB_PUBLIC_KEY ? require("fs").readFileSync(e.DB_PUBLIC_KEY) : undefined,
  host: e.DB_HOST || "127.0.0.1",
  port: +e.DB_PORT || 3306,
  user: e.DB_USER,
  password: e.DB_PASSWORD,
  database: e.DB_NAME,
  dateStrings: true,
  decimalNumbers: true,
});
if (e.DB_TIME_ZONE) {
  if (!/^[+-]\d{2}:[0-5]\d$/.test(e.DB_TIME_ZONE)) throw Error("Invalid DB_TIME_ZONE");
  pool.on("connection", (conn) => {
    conn.query("SET time_zone = ?", [e.DB_TIME_ZONE], (err) => {
      if (err) conn.destroy();
    });
  });
}
async function query(sql, args = [], db = pool) {
  return (await db.execute(sql, args))[0];
}
async function transaction(fn) {
  const db = await pool.getConnection();
  try {
    await db.beginTransaction();
    const result = await fn((sql, args) => query(sql, args, db));
    await db.commit();
    return result;
  } catch (err) {
    await db.rollback();
    throw err;
  } finally {
    db.release();
  }
}
module.exports = { pool, query, transaction };
