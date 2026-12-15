const { transaction, pool } = require("../config/db");
const { email, password, str, check } = require("../middleware/security");
const bcrypt = require("bcrypt");
async function init() {
  if (!process.env.ADMIN_EMAIL || !process.env.ADMIN_PASSWORD) {
    if (process.env.NODE_ENV === "production" || !process.stdin.isTTY) throw Error("Interactive terminal required");
    const { Writable } = require("node:stream");
    const { createInterface } = require("node:readline/promises");
    let hidden = false;
    const output = new Writable({
      write(chunk, encoding, done) {
        if (!hidden) process.stdout.write(chunk);
        done();
      },
    });
    const input = createInterface({
      input: process.stdin,
      output,
      terminal: true,
    });
    try {
      process.env.ADMIN_EMAIL = (
        await input.question("Administrator email: ")
      ).trim();
      process.env.ADMIN_NAME = (
        await input.question("Full name (optional): ")
      ).trim();
      process.stdout.write(
        "Password (10+ characters, maximum 72 bytes, hidden): ",
      );
      hidden = true;
      process.env.ADMIN_PASSWORD = await input.question("");
      process.stdout.write("\nRepeat password: ");
      check(
        process.env.ADMIN_PASSWORD === (await input.question("")),
        "Passwords do not match",
      );
      process.stdout.write("\n");
    } finally {
      input.close();
    }
  }
  const name = str().parse(process.env.ADMIN_NAME || "Administrator");
  const address = email.parse(process.env.ADMIN_EMAIL);
  const hash = await bcrypt.hash(
    password.parse(process.env.ADMIN_PASSWORD),
    12,
  );
  await transaction(async (q) => {
    check(
      !(await q("SELECT id FROM admins FOR UPDATE")).length,
      "Administrator already exists",
    );
    const result = await q(
      "INSERT INTO users(role,name,email,password_hash) VALUES ('admin',?,?,?)",
      [name, address, hash],
    );
    await q("INSERT INTO admins VALUES (?)", [result.insertId]);
    await q(
      "INSERT INTO activity_logs(actor,action) VALUES (?,'Initial administrator created')",
      [result.insertId],
    );
  });
  console.log("Administrator created");
}
init()
  .catch((err) => {
    console.error(
      err.public
        ? err.message
        : err.code || "Check administrator email and password",
    );
    process.exitCode = 1;
  })
  .finally(() => pool.end());
