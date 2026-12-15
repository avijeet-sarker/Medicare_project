// Optional real-browser workflow using local Chrome.
module.exports = async function browserFlow(url, email, password) {
  const { chromium } = require(
    require.resolve("playwright-core", { paths: [__dirname + "/../backend"] }),
  );
  const browser = await chromium.launch({ channel: "chrome" });
  const errors = [];
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 850 } });
    page.setDefaultTimeout(5000);
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("dialog", (d) => d.accept());
    const click = (s) => page.locator(s).first().click();
    const act = async (key) => {
      await page.waitForSelector("#nav button", { state: "attached" });
      const item = page.locator('#nav [data-action="' + key + '"]');
      if (await item.count()) {
        if (!(await item.isVisible())) await click("#menu");
        await item.click();
        await page
          .locator("#main > .heading h1")
          .getByText(key, { exact: true })
          .or(page.locator("#main > .heading h1").filter({ hasText: key }))
          .first()
          .waitFor();
      } else await click('[data-action="' + key + '"]');
      if (["remove", "Completed", "Confirmed"].includes(key)) await click(".confirm-yes");
    };
    const fill = async (inputs) => {
      for (const [key, value] of Object.entries(inputs))
        await page.locator('[name="' + key + '"]').fill(value);
    };
    const send = async (inputs) => {
      await fill(inputs);
      await click("button[type=submit]");
    };
    const login = async (expected, email, password) => {
      await page.goto(url);
      await page.waitForSelector("[name=email]");
      if (await page.locator("[data-role], [name=role], [name=remember]").count())
        throw Error("Unexpected login controls");
      await checkWidth();
      const response = page.waitForResponse((r) => r.url() === url + "/api/login");
      await send({ email, password });
      const fields = Object.keys((await response).request().postDataJSON())
        .sort()
        .join(",");
      if (fields !== "email,password") throw Error("Unexpected login request fields");
      if (expected === "temporary") return page.waitForSelector("[name=current]");
      await page.waitForURL(url + "/" + expected + "/dashboard.html");
      for (const other of ["admin", "doctor", "patient"].filter((r) => r !== expected)) {
        const denied = await page.request.get(url + "/" + other + "/dashboard.html", {
          maxRedirects: 0,
        });
        if (denied.status() !== 302) throw Error("Wrong dashboard accessible");
      }
      const viewport = page.viewportSize();
      await audit(expected);
      await page.setViewportSize(viewport);
      console.log("Verified redirect and dashboard isolation:", expected);
    };
    const logout = async () => {
      await click("#logout");
      await page.waitForSelector("[name=email]");
    };
    const checkWidth = async () => {
      if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth))
        throw Error("Horizontal overflow on " + page.url());
    };
    const widths = [320, 375, 390, 430, 768, 1024, 1440];
    async function responsive() {
      for (const width of widths) {
        await page.setViewportSize({ width, height: 850 });
        await page.evaluate(() => document.fonts.ready);
        await checkWidth();
      }
    }
    const audited = new Set();
    const audit = async (role) => {
      if (audited.has(role)) return;
      audited.add(role);
      await page.waitForSelector("#main .hero");
      await responsive();
      await click("#menu");
      await page.waitForSelector("body.compact");
      await click("#menu");
      if (role !== "patient") {
        await page.selectOption("#period", "-7");
        await click(".chart-day");
        await page.waitForSelector("#day-detail .panel");
      }
      const names = await page
        .locator("#nav button[data-action]")
        .evaluateAll((items) => items.slice(0, -2).map((b) => b.dataset.action));
      for (const name of names) {
        await act(name);
        await page.waitForFunction(
          () => !document.querySelector("#ai-view")?.textContent.startsWith("Loading"),
        );
        await responsive();
      }
      await act("Overview");
      console.log("All navigation views checked at seven widths:", role);
    };
    try {
      for (const path of ["/register.html", "/forgot-password.html", "/"]) {
        await page.goto(url + path);
        await page.waitForSelector("input[name=email]");
        await responsive();
      }
      await click(".eye");
      await page.waitForSelector("input[name=password][type=text]");
      await click("#theme");
      await page.reload();
      await page.waitForSelector("html[data-theme=dark]");
      await click("#theme");
      await login("admin", email, password);
      await act("AI Settings");
      await page.getByText("Not Configured", { exact: true }).waitFor();
      await page.getByLabel("Gemini API key").waitFor();
      if (await page.getByText("Test API Connection").isEnabled())
        throw Error("Test requires a saved key");
      await checkWidth();
      await act("AI Management");
      await page.getByText("Save AI settings").waitFor();
      await act("Departments");
      await act("departments");
      await send({ name: "Clinical test" });
      await page.getByText("Clinical test", { exact: true }).waitFor();
      await act("specializations");
      await send({ name: "Test medicine" });
      await page.getByText("Test medicine", { exact: true }).waitFor();
      await act("Doctors");
      await act("add");
      const doctor = "browser-doctor@example.test",
        patient = "browser-patient@example.test",
        phone = "0000000000";
      await send({
        name: "Browser doctor",
        email: doctor,
        phone,
        registration: "TEST-B",
        qualifications: "Test",
        experience: "5",
        fee: "300",
        clinic: "Browser clinic",
      });
      const temporary = await page.locator("code").innerText();
      await act("close");
      await logout();
      await login("temporary", doctor, temporary);
      await send({ current: temporary, password, confirm: password });
      await page.waitForURL("**/?changed");
      await login("doctor", doctor, password);
      await act("Availability");
      await act("add");
      await send({ starts: "2099-05-02T15:30" });
      await act("remove").then(() => page.waitForSelector(".empty"));
      await act("add");
      await send({ starts: "2099-05-03T15:30" });
      await page.waitForSelector("[data-action=remove]");
      await logout();
      await page.setViewportSize({ width: 375, height: 800 });
      await checkWidth();
      await page.goto(url + "/register.html");
      await send({
        name: "Browser patient",
        email: patient,
        phone,
        dob: "2001-10-12",
        password,
        confirm: password,
      });
      await page.waitForURL("**/?registered");
      await login("patient", patient, password);
      await page.locator("#directory [name=q]").fill("Clinical test");
      await page.locator("#directory .doctor").filter({ hasText: "Browser doctor" }).waitFor();
      await page.locator("#directory").getByText("Clear Filters").click();
      await click(".ai-launch");
      await page.getByText("Browse slots").click();
      await page.getByText("Check availability").click();
      await page.locator(".ai-window .ai-card strong").first().waitFor();
      await checkWidth();
      const card = page.locator(".ai-window article").filter({ hasText: "Browser doctor" });
      await card.getByText("Book Appointment").click();
      await card.getByPlaceholder("Reason for visit").fill("Test confirmation");
      await card.getByText("Confirm request").click();
      await page.getByText("Appointment request saved.", { exact: false }).first().waitFor();
      await page.locator(".ai-tools").getByText("Cancel visit").click();
      await page.getByText("Review cancellation").click();
      await page.getByText("Confirm cancel").click();
      await page.locator(".ai-log").getByText("Appointment cancelled.").waitFor();
      await click(".mini");
      await act("AI Find Doctor");
      await page.locator("#ai-view .ai-log").waitFor();
      await checkWidth();
      await act("AI Report Analyzer");
      await page.locator(".ai-drop").waitFor();
      const download = page.waitForEvent("download");
      await page.evaluate(async () => {
        const pdf = await import("/js/summary-pdf.js");
        await pdf.downloadSummary("Test · পরীক্ষা · परीक्षण");
      });
      const file = await download;
      if (file.suggestedFilename() !== "Medicare-summary.pdf" || (await file.failure()))
        throw Error("Download failed");
      const pdfjs = await import(
        require("node:url").pathToFileURL(
          require.resolve("pdfjs-dist/legacy/build/pdf.mjs", {
            paths: [__dirname + "/../backend"],
          }),
        ).href
      );
      const pdfTask = pdfjs.getDocument({
        data: new Uint8Array(require("fs").readFileSync(await file.path())),
      });
      const document = await pdfTask.promise;
      if (document.numPages !== 1) throw Error("Invalid summary PDF");
      await pdfTask.destroy();
      await file.delete();
      await checkWidth();
      await act("Find doctors");
      const directory = page.locator("#directory");
      const search = directory.locator("[name=q]");
      const dept = directory.locator("[name=department]");
      const spec = directory.locator("[name=spec]");
      for (const width of [1366, 820, 375]) {
        await page.setViewportSize({ width, height: 850 });
        await directory.locator(".doctor").first().waitFor();
        await checkWidth();
        if (await directory.evaluate((el) => el.scrollWidth > el.clientWidth + 1))
          throw Error("Directory overflow at " + width);
      }
      await search.fill("bRowS");
      await directory.getByRole("option", { name: /Browser doctor/ }).waitFor();
      await search.press("ArrowDown");
      await search.press("Enter");
      if ((await search.inputValue()) !== "Browser doctor")
        throw Error("Autocomplete did not select the doctor");
      await dept.selectOption({ label: "Clinical test" });
      if ((await spec.locator("option").count()) !== 2)
        throw Error("Department did not narrow specialties");
      await spec.selectOption({ label: "Test medicine" });
      await directory.locator("[name=availability]").selectOption("none");
      await directory.getByText("No Doctors Found").waitFor();
      await directory.getByText("Clear Filters").click();
      await directory.locator(".doctor").first().waitFor();
      if ((await search.inputValue()) || (await dept.inputValue()) || (await spec.inputValue()))
        throw Error("Clear failed");
      await directory.locator("[name=availability]").selectOption("open");
      await fill({ q: "Browser doctor", min: "4", max: "350" });
      await directory.getByText("1 doctor", { exact: true }).waitFor();
      await search.press("Escape");
      console.log("Responsive directory and keyboard search passed");
      await checkWidth();
      await act("view");
      await click(".modal [data-action=book]");
      await click(".days [data-slot]");
      await click(".times [data-slot]");
      await responsive();
      await page.setViewportSize({ width: 375, height: 850 });
      await send({ reason: "UI test" });
      await page.waitForSelector(".modal", { state: "hidden" });
      await act("Appointments");
      await page.getByText(/Pending · UI test/).waitFor();
      await checkWidth();
      await logout();
      await login("doctor", doctor, password);
      await act("Appointments");
      await act("Confirmed");
      await act("AI Assistant");
      await page.locator("#case").waitFor();
      await checkWidth();
      await act("Appointments");
      await act("Completed");
      await act("write");
      await send({ instructions: "Browser test prescription" });
      await page.waitForSelector("[data-action=read]");
      await logout();
      await login("patient", patient, password);
      await act("Prescriptions");
      await act("read");
      await page.getByText("Browser test prescription", { exact: true }).waitFor();
      await act("close");
      await logout();
      await login("admin", email, password);
      await act("Appointments");
      await page
        .getByText(/Completed/)
        .first()
        .waitFor();
      if (errors.length) throw Error(errors.join(", "));
      console.log("Chrome workflow passed");
    } catch (err) {
      console.error(
        page.url(),
        errors,
        await page
          .locator("#toast")
          .textContent()
          .catch(() => ""),
      );
      throw err;
    }
  } finally {
    await browser.close();
  }
};
