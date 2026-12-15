const fs = require("node:fs");
const path = require("node:path");
const { fork } = require("node:child_process");
const crypto = require("node:crypto");
const assert = require("node:assert/strict");
const backend = path.resolve(__dirname, "../backend");
const lib = require("node:module").createRequire(backend + "/package.json");

// Run only against the randomly named workflow database. No external API request.
if (require.main === module) {
  if (
    !process.send ||
    process.env.NODE_ENV !== "test" ||
    !/^mc_test_[a-f0-9]{16}$/.test(process.env.DB_NAME)
  )
    throw Error("Test database required");
  global.fetch = async (url, opts) => {
    const hash = crypto.createHash("sha256").update(opts.headers["x-goog-api-key"]).digest("hex");
    assert(hash === process.env.EXPECTED_DIGEST);
    assert(
      url ===
        "https://generativelanguage.googleapis.com/v1beta/models/" +
          process.env.GEMINI_MODEL +
          ":generateContent",
    );
    assert(JSON.parse(JSON.parse(opts.body).contents[0].parts[0].text).ping === "OK");
    return Response.json({ candidates: [{ content: { parts: [{ text: '{"status":"OK"}' }] } }] });
  };
  const server = lib("./server");
  server.listen(0, "127.0.0.1", () => {
    process.env.APP_URL = "http://127.0.0.1:" + server.address().port;
    process.send(process.env.APP_URL);
  });
}
module.exports = async function verify() {
  const dir = fs.mkdtempSync(path.join(require("node:os").tmpdir(), "mc-credential-"));
  const browser = await lib("playwright-core").chromium.launch({ channel: "chrome" });
  const key = "AQ." + crypto.randomBytes(200).toString("base64url");
  const env = {
    ...process.env,
    LOCALAPPDATA: dir,
    AI_ENCRYPTION_KEY: "",
    GEMINI_MODEL: process.env.GEMINI_MODEL || "gemini-3.6-flash",
    EXPECTED_DIGEST: crypto.createHash("sha256").update(key).digest("hex"),
  };
  try {
    for (const first of [true, false]) {
      const child = fork(__filename, [], { env, stdio: ["ignore", "ignore", "ignore", "ipc"] });
      try {
        const url = await new Promise((ok, fail) => {
          child.once("message", ok);
          child.once("exit", () => fail(Error("Restart test failed")));
        });
        const page = await browser.newPage();
        page.setDefaultTimeout(8000);
        await page.goto(url);
        await page.fill("[name=email]", env.ADMIN_EMAIL);
        await page.fill("[name=password]", env.ADMIN_PASSWORD);
        await page.click("button[type=submit]");
        await page.click('[data-action="AI Settings"]');
        const field = page.getByLabel("Gemini API key");
        await field.waitFor();
        if (first) {
          await field.fill("short");
          await page.getByText("Save key", { exact: true }).click();
          await page.getByText(/Paste the complete Gemini key/).waitFor();
          await field.fill(key);
          const response = page.waitForResponse((r) => r.url() === url + "/api/ai/connection");
          await page.getByText("Save key", { exact: true }).click();
          const result = await response;
          assert(result.ok() && !(await result.text()).includes(key));
          await page.getByText(/Gemini API key saved securely/).waitFor();
        }
        await page.getByText("Saved · Not tested", { exact: true }).waitFor();
        assert((await field.inputValue()) === "");
        if (!first) {
          await page.getByText("Test API Connection").click();
          await page.getByText("Connected", { exact: true }).waitFor();
          await page.reload();
          await page.click('[data-action="AI Settings"]');
          await page.getByText("Connected", { exact: true }).waitFor();
          page.on("dialog", (d) => d.accept());
          await page.getByText("Remove key").click();
          await page.locator(".confirm-yes").click();
          await page.getByText("Not Configured", { exact: true }).waitFor();
        }
        await page.close();
      } finally {
        child.kill();
        await new Promise((done) =>
          child.exitCode !== null || child.signalCode ? done() : child.once("exit", done),
        );
      }
    }
    console.log(
      "Chrome key save, server restart, encrypted recovery, simulated Test API Connection and removal passed",
    );
  } finally {
    await browser.close();
    const folder = path.join(dir, ".mediconnect-secrets");
    fs.rmSync(path.join(folder, "gemini-v1.key"), { force: true });
    if (fs.existsSync(folder)) fs.rmdirSync(folder);
    fs.rmdirSync(dir);
  }
};
