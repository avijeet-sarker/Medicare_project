const { fork } = require("node:child_process");
const { check } = require("../middleware/security");
let busy = false;
function parse(lines) {
  return lines.map((line, index) => {
    const normalized = line.replace(/[০-৯०-९]/g, (c) =>
      String(c.charCodeAt(0) - (c >= "০" ? 2534 : 2406)),
    );
    const m = normalized.match(
      /^(.{1,75}?)\s*[:=]?\s+(-?\d+(?:\.\d+)?)\s+([^\s]{1,28})\s+[\[(]?(-?\d+(?:\.\d+)?)\s*(?:-|–|—|to)\s*(-?\d+(?:\.\d+)?)[\])]?(?:\s+[HL*])?$/i,
    );
    if (!m || +m[4] > +m[5] || !/\p{L}/u.test(m[1])) return { index, uncertain: true, line };
    const [, name, value, unit, low, high] = m;
    return {
      index,
      name,
      value,
      unit,
      range: low + " – " + high,
      outside: +value < +low || +value > +high,
    };
  });
}
async function extract(file, language) {
  const m = /^data:(application\/pdf|image\/(?:png|jpeg));base64,/.exec(file);
  check(m, "Select a PDF, JPEG or PNG.", 400);
  const bytes = Buffer.from(file.slice(m[0].length), "base64");
  check(bytes.length > 8 && bytes.length <= 3145728, "Use a nonempty file up to 3 MB.", 400);
  check(!busy, "A report is being read. Try again shortly.", 429);
  busy = true;
  try {
    const output = await new Promise((resolve, reject) => {
      const worker = fork(require.resolve("./scan"), [], {
        serialization: "advanced",
        silent: true,
        execArgv: ["--max-old-space-size=360"],
        env: { SystemRoot: process.env.SystemRoot || "", PATH: process.env.PATH },
      });
      const timer = setTimeout(() => worker.kill(), 48000);
      worker.on("error", reject);
      worker.once("exit", () => {
        clearTimeout(timer);
        reject(Error("Scan failed"));
      });
      worker.once("message", (msg) => {
        clearTimeout(timer);
        resolve(msg);
        worker.kill();
      });
      worker.send({ bytes, mime: m[1], language });
    });
    check(
      output.lines?.length,
      "Cannot read this report. Try a clearer file, up to four pages, without password protection.",
      422,
    );
    return { ...output, rows: parse(output.lines) };
  } catch {
    check(false, "Unable to read file. Check type, clarity and page limit.", 422);
  } finally {
    busy = false;
  }
}
module.exports = { extract, parse };
