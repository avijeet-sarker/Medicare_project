const { query } = require("../config/db");
class Sessions extends require("express-session").Store {
  get(id, cb) {
    query("SELECT payload FROM sessions WHERE sid=? AND expires>NOW()", [id]).then(
      (rows) => cb(null, rows[0]?.payload),
      cb,
    );
  }
  set(id, data, cb) {
    query("REPLACE INTO sessions VALUES (?,?,TIMESTAMPADD(SECOND,?,NOW()))", [
      id,
      JSON.stringify(data),
      data.ttl || 1800,
    ]).then(() => cb(), cb);
  }
  destroy(id, cb) {
    query("DELETE FROM sessions WHERE sid=?", [id]).then(() => cb(), cb);
  }
}
setInterval(
  () =>
    query("DELETE FROM sessions WHERE expires<=NOW()").catch(() =>
      console.warn("Session cleanup failed"),
    ),
  600000,
).unref();
module.exports = Sessions;
