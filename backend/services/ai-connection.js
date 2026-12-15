const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const crypto = require("node:crypto");
const { query, transaction } = require("../config/db");
const { check } = require("../middleware/security");

const directory = path.join(process.env.LOCALAPPDATA || os.homedir(), ".mediconnect-secrets");
const filename = path.join(directory, "gemini-v1.key");
function master(create) {
  if (process.env.AI_ENCRYPTION_KEY) {
    const key = Buffer.from(process.env.AI_ENCRYPTION_KEY, "base64");
    if (key.length !== 32) throw Error("Invalid encryption configuration");
    return key;
  }
  if (process.env.NODE_ENV === "production") throw Error("Missing AI_ENCRYPTION_KEY");
  if (create) {
    fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
    try {
      fs.writeFileSync(filename, crypto.randomBytes(32), { flag: "wx", mode: 0o600 });
    } catch (err) {
      if (err.code !== "EEXIST") throw err;
    }
  }
  return fs.readFileSync(filename);
}
function context(owner) {
  return Buffer.from("MediConnect:gemini:v1:" + owner);
}
function seal(value, owner) {
  const nonce = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", master(true), nonce);
  cipher.setAAD(context(owner));
  const payload = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return Buffer.concat([nonce, cipher.getAuthTag(), payload]);
}
function open(row) {
  const b = row.encrypted;
  try {
    const cipher = crypto.createDecipheriv("aes-256-gcm", master(false), b.subarray(0, 12));
    cipher.setAAD(context(row.owner));
    cipher.setAuthTag(b.subarray(12, 28));
    return Buffer.concat([cipher.update(b.subarray(28)), cipher.final()]).toString("utf8");
  } catch {
    check(false, "Cannot unlock AI credentials. Ask the owner to check server configuration.", 503);
  }
}
async function connection(run = query, lock = false) {
  const [r] = await run(
    "SELECT c.*,u.active AS owner_active,u.deleted FROM ai_connection c LEFT JOIN users u ON c.owner=u.id WHERE c.id=1" +
      (lock ? " FOR UPDATE" : ""),
  );
  check(r, "AI configuration is unavailable.", 503);
  return r;
}
function info(r, uid, model) {
  return {
    active: !!r.active,
    configured: !!r.encrypted,
    editable: !r.owner || r.owner === uid,
    connected: !!(r.encrypted && r.owner_active && !r.deleted && r.verified_model === model),
    checked: r.checked_at,
  };
}
async function change(uid, b) {
  await transaction(async (run) => {
    const r = await connection(run, true);
    check(!r.owner || r.owner === uid, "Only the administrator who saved this key can change it.");
    let action;
    if (b.action === "save") {
      let encrypted;
      try {
        encrypted = seal(b.key, uid);
      } catch {
        check(
          false,
          "Key not saved. Check the server encryption secret and folder permissions.",
          503,
        );
      }
      await run(
        "UPDATE ai_connection SET owner=?,encrypted=?,verified_model=NULL,checked_at=NULL,revision=revision+1 WHERE id=1",
        [uid, encrypted],
      );
      action = r.encrypted ? "Replaced AI key" : "Added AI key";
    } else if (b.action === "remove") {
      check(r.owner === uid);
      await run(
        "UPDATE ai_connection SET owner=NULL,encrypted=NULL,verified_model=NULL,checked_at=NULL,revision=revision+1 WHERE id=1",
      );
      action = "Removed AI key";
    } else {
      await run("UPDATE ai_connection SET active=?,revision=revision+1 WHERE id=1", [b.active]);
      action = b.active ? "Enabled AI" : "Disabled AI";
    }
    await run("INSERT INTO activity_logs(actor,action) VALUES (?,?)", [uid, action]);
  });
}
module.exports = { open, connection, info, change };
