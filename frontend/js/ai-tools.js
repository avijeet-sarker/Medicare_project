import { ask } from "./ui.js";
import { downloadSummary } from "./summary-pdf.js";
import { api, esc, values, notify } from "./api.js";
const names = { en: "English", bn: "বাংলা", hi: "हिन्दी" };
const features = {
  connection: "Connection test",
  chat: "Medi AI chat",
  find: "AI Find Doctor",
  report: "AI Report Analyzer",
  assistant: "Doctor assistant",
  booking: "Conversational booking",
};
const langs = (c) =>
  '<label>Language<select name="language">' +
  c.languages.map((l) => `<option value="${l}">${names[l]}</option>`).join("") +
  "</select></label>";
const note =
  "Educational use only. Verify every result against the original with a clinician. No diagnosis or treatment advice.";
function bind(form, handler) {
  form.onsubmit = async (e) => {
    e.preventDefault();
    const button = form.querySelector("button[type=submit]"),
      title = button.textContent;
    button.disabled = true;
    button.textContent = "Working…";
    const msg = form.querySelector("[role=status]");
    msg.textContent = "";
    try {
      await handler(await values(form));
    } catch (err) {
      msg.textContent = err.message;
    } finally {
      button.disabled = false;
      button.textContent = title;
    }
  };
}
const submit = (label) =>
  `<button type="submit">${label}</button><span class="ai-error" role="status"></span>`;
const consent = (text) => `<label><input type="checkbox" required> ${text}</label>`;
export async function management(root) {
  const draw = (c) => {
    const count = (key) => c.rows.reduce((a, r) => a + Number(r[key]), 0);
    const checks = (list, map, key) =>
      Object.entries(map)
        .map(
          ([v, t]) =>
            `<label><input type="checkbox" name="${key}" value="${v}" ${list.includes(v) ? "checked" : ""}> ${t}</label>`,
        )
        .join("");
    root.innerHTML = `<section class="ai-card"><strong>${esc(c.provider)} · ${esc(c.model)}</strong>
 <p>${c.ready ? "Connected · last verified" : "Disabled or not configured · see AI Settings"} · Last request: ${esc(c.last?.outcome || "none")} ${esc(c.last?.created)}</p></section>
 <div class="stats"><div class="stat"><b>${count("today")} / ${c.daily}</b>Daily calls</div><div class="stat"><b>${count("requests")}</b>Monthly calls</div><div class="stat"><b>${count("tokens")}</b>Reported tokens this month</div></div>
 <form class="ai-card"><div class="twocol"><fieldset><legend>Features</legend>${checks(c.enabled, features, "enabled")}</fieldset><fieldset><legend>Languages</legend>${checks(c.languages, names, "languages")}</fieldset></div>${submit("Save AI settings")}</form>
 <section class="ai-card"><h2>Usage and errors</h2><p class="muted">Monthly totals by feature. No patient text or identifiers.</p>${c.rows.map((r) => `<p>${esc(features[r.feature])} · ${esc(r.outcome)} · ${r.requests} calls · ${r.tokens} tokens</p>`).join("") || "No provider requests this month."}</section>`;
    const form = root.querySelector("form");
    bind(form, async () => {
      const fd = new FormData(form);
      if (!fd.has("languages")) throw Error("Select at least one language.");
      draw(
        await api("ai/management", {
          enabled: fd.getAll("enabled"),
          languages: fd.getAll("languages"),
        }),
      );
      notify("AI settings saved");
    });
  };
  draw(await api("ai/management"));
}
async function permissions(section, data) {
  const visits = await api("ai/consent");
  section.innerHTML =
    "<h2>Doctor assistant permissions</h2><p>Optional for each confirmed appointment. Allow Gemini to process recent visits with this doctor, prescriptions, prior notes, uploaded record descriptions and selected report text. These may contain personal details. Revoke to stop future requests.</p>";
  if (!visits.length)
    section.insertAdjacentHTML("beforeend", "<small>No confirmed appointments.</small>");
  for (const v of visits) {
    const a = data.appointments.find((a) => a.id === v.id);
    if (!a) continue;
    const b = document.createElement("button");
    b.textContent = (v.granted ? "Revoke" : "Allow") + " · " + a.physician + " · " + a.starts;
    b.className = "ghost";
    b.onclick = async () => {
      try {
        if (
          !v.granted &&
          !(await ask("Allow external AI processing for this visit as described above?"))
        )
          return;
        await api("ai/consent", { id: a.id, granted: !v.granted });
        await permissions(section, data);
      } catch (err) {
        notify(err.message);
      }
    };
    section.append(b);
  }
}
export async function report(root, c, data) {
  if (!c.enabled.includes("report")) {
    root.insertAdjacentHTML(
      "beforeend",
      '<p class="notice">Report analysis is disabled.</p><section class="ai-card" id="permissions"></section>',
    );
    return permissions(root.querySelector("#permissions"), data);
  }
  root.insertAdjacentHTML(
    "beforeend",
    `<form class="ai-card"><h2>Read a report locally</h2><p>Use synthetic reports only. Choose the document language. Files stay on this server during extraction and are not saved.</p>
 ${langs(c)}<label class="ai-drop">Drop a PDF, JPEG or PNG here or choose a file · 3 MB, 4 pages maximum<input required name="file" type="file" accept="application/pdf,image/jpeg,image/png"></label>
 ${submit("Extract report")}</form><section id="analysis"></section><section class="ai-card" id="permissions"></section>`,
  );
  const form = root.querySelector("form"),
    drop = form.querySelector(".ai-drop"),
    out = root.querySelector("#analysis");
  drop.ondragover = (e) => {
    e.preventDefault();
    drop.classList.add("over");
  };
  drop.ondragleave = () => drop.classList.remove("over");
  drop.ondrop = (e) => {
    e.preventDefault();
    drop.classList.remove("over");
    if (e.dataTransfer.files.length === 1) form.elements.file.files = e.dataTransfer.files;
    else notify("Choose one file.");
  };
  bind(form, async (b) => {
    out.replaceChildren();
    const r = await api("ai/extract", b);
    const rows = r.rows.filter((x) => !x.uncertain);
    out.innerHTML = `<div class="ai-card"><h2>Extracted values</h2>
 <p class="notice">${r.ocr ? "OCR is unverified. " : ""}${r.uncertain ? "Low confidence or unreadable page. " : ""}${r.truncated ? "Preview truncated. " : ""}Check all lines. Only simple printed numeric intervals are compared.</p>
 <div class="tablewrap"><table><thead><tr><th>Test</th><th>Value</th><th>Unit</th><th>Printed range</th></tr></thead><tbody>${rows.map((x) => `<tr class="${x.outside ? "ai-flag" : ""}"><td>${esc(x.name)}</td><td>${esc(x.value)} ${x.outside ? "• Outside" : ""}</td><td>${esc(x.unit)}</td><td>${esc(x.range)}</td></tr>`).join("")}</tbody></table></div>
 <p>${rows.length} parsed · ${r.rows.length - rows.length} unverified lines. Check or remove these before sending.</p>
 <details><summary>Unverified text</summary><pre>${esc(
   r.rows
     .filter((x) => x.uncertain)
     .map((x) => x.line)
     .join("\n"),
 )}</pre></details><small>${note}</small></div>
 <form class="ai-card"><h2>Review before sharing</h2><label>Only send verified test lines. Remove personal information.<textarea required rows="7" name="lines">${esc(rows.map((x) => r.lines[x.index]).join("\n"))}</textarea></label>
 ${langs(c)}${consent("I consent to sending the reviewed text above to Gemini for this summary.")}
 ${submit("Explain report")}</form><div id="ai-summary"></div>`;
    const review = out.querySelector("form");
    review.elements.language.value = b.language;
    bind(review, async (input) => {
      const lines = input.lines
        .split("\n")
        .map((t) => t.trim())
        .filter(Boolean);
      const s = await api("ai/report", { language: input.language, lines, consent: true });
      const result = out.querySelector("#ai-summary");
      result.innerHTML = `<section class="ai-card"><h2>Medicare · Report summary</h2><p>${esc(s.summary)}</p><h3>Terms</h3><p>${esc(s.terms)}</p><h3>Verify with a clinician</h3><p>${esc(s.uncertain)}</p><h3>Reviewed lines</h3><pre>${esc(lines.map((l, i) => i + 1 + ". " + l).join("\n"))}</pre><small>${note}</small><button>Download summary PDF</button></section>`;
      result.querySelector("button").onclick = () =>
        downloadSummary(
          [s.summary, s.terms, s.uncertain, ...lines.map((l, i) => i + 1 + ". " + l), note].join(
            "\n\n",
          ),
        ).catch(() => notify("PDF creation failed. Use Print → Save as PDF."));
      result.scrollIntoView({ block: "nearest" });
    });
  });
  await permissions(root.querySelector("#permissions"), data);
}
export async function assistant(root, c, data) {
  const appointments = data.appointments.filter((a) => a.status === "Confirmed");
  if (!appointments.length) {
    root.insertAdjacentHTML(
      "beforeend",
      '<p class="empty">No confirmed patients. Access is limited to assigned, confirmed visits.</p>',
    );
    return;
  }
  root.insertAdjacentHTML(
    "beforeend",
    `<section class="ai-card"><label>Confirmed appointment<select id="case"><option value="">Select patient</option>${appointments.map((a) => `<option value="${a.id}">${esc(a.person)} · ${a.starts} · #${a.id}</option>`).join("")}</select></label></section><section id="ai-case"></section>`,
  );
  const picker = root.querySelector("#case"),
    out = root.querySelector("#ai-case");
  picker.onchange = async () => {
    const id = Number(picker.value);
    out.replaceChildren();
    if (!id) return;
    const panel = document.createElement("section");
    out.append(panel);
    panel.textContent = "Loading assigned history…";
    try {
      const h = await api("ai/history/" + id);
      panel.innerHTML = `<div class="ai-card"><h2>Source timeline</h2><small>Latest 15 visits with you and 12 shared records. Verify source details before approval.</small>
 ${h.visits.map((v) => `<details><summary>Visit ${v.id} · ${v.starts} · ${v.status}</summary><p>${esc(v.reason)}</p><p>${esc(v.instructions)}</p><p>${esc(v.note)}</p></details>`).join("")}
 ${h.records.map((r) => `<p><a target="_blank" rel="noopener" href="/api/files/record/${r.id}">Record ${r.id} · ${esc(r.title)}</a> · ${r.created} · ${esc(r.note)}</p>`).join("")}</div>`;
      if (!h.granted) {
        panel.insertAdjacentHTML(
          "beforeend",
          '<p class="notice">Patient permission required in AI Report Analyzer → Doctor assistant permissions.</p>',
        );
        return;
      }
      panel.insertAdjacentHTML(
        "beforeend",
        `<form class="ai-card">${langs(c)}<label>Optional report OCR<select name="record"><option value="">Descriptions only</option>${h.records.map((r) => `<option value="${r.id}">${esc(r.title)}</option>`).join("")}</select></label>
 ${consent("I have reviewed these sources and have permission to send the clinical text to Gemini.")}
 ${submit("Generate review draft")}</form><div class="draft"></div>`,
      );
      bind(panel.querySelector("form"), async (b) => {
        const r = await api("ai/assistant", {
          id,
          consent: true,
          language: b.language,
          record: Number(b.record) || undefined,
        });
        const draft = panel.querySelector(".draft");
        draft.innerHTML = `<section class="ai-card"><h2>Unapproved draft</h2><h3>Documented history</h3><p>${esc(r.history)}</p><h3>Allergies · verify</h3><p>${esc(r.allergies)}</p><h3>Suggested questions</h3><p>${esc(r.questions)}</p></section>
 <form class="ai-card"><label>Consultation note<textarea name="body" required maxlength="6500" rows="9">${esc(r.note)}</textarea></label>
 ${consent("I have checked the original sources, edited this note and approve it. This replaces any note for this visit.")}
 ${submit("Approve and save note")}</form>`;
        bind(draft.querySelector("form"), async (input) => {
          await api("ai/notes", { id, approved: true, body: input.body });
          notify("Consultation note saved");
          picker.onchange();
        });
      });
    } catch (err) {
      panel.textContent = err.message;
    }
  };
}
