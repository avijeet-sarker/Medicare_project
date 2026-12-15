const { query } = require("./db");
exports.generate = () => require("crypto").randomBytes(18).toString("base64url");
exports.prepare = async () => {
  if ((await query("SHOW COLUMNS FROM users LIKE 'temporary_expires'")).length) return;
  try {
    await query("ALTER TABLE users ADD COLUMN temporary_expires TIMESTAMP NULL");
  } catch (error) {
    if (error.code !== "ER_DUP_FIELDNAME") throw error;
  }
};
