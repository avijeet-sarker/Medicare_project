import { api, esc, notify } from "./api.js";
import { report, assistant, management } from "./ai-tools.js";
import { connectionPanel } from "./ai-settings.js";
const pages = {
  patient: ["AI Find Doctor", "AI Report Analyzer"],
  doctor: ["AI Assistant"],
  admin: ["AI Settings", "AI Management"],
};
export function aiViews(role) {
  return Object.fromEntries(
    pages[role].map((name) => [
      name,
      () => '<div id="ai-view" class="ai" aria-live="polite">Loading…</div>',
    ]),
  );
}
let role, refresh;
const disclaimer =
  "For information only. Medi AI can make mistakes. It cannot diagnose or prescribe. For emergencies, contact local emergency services immediately.";
const icon =
  '<svg width="24" height="24" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.8" fill="none" aria-hidden="true"><path d="M4 16a9 9 0 1 1 4 4l-5 1z"/><path d="M5 12h4l2-5 3 10 2-5h3"/></svg>';
function element(parent, tag, cls, text) {
  const node = document.createElement(tag);
  node.className = cls;
  node.textContent = text || "";
  parent.append(node);
  return node;
}
function action(parent, label, handler, cls = "ghost") {
  const b = element(parent, "button", cls, label);
  b.type = "button";
  b.onclick = async () => {
    b.disabled = true;
    try {
      await handler();
    } catch (e) {
      element(parent, "p", "ai-error", e.message);
    } finally {
      b.disabled = false;
    }
  };
  return b;
}
export async function mountAI(root, page, data) {
  try {
    if (page === "AI Settings") return await connectionPanel(root);
    if (page === "AI Management") return await management(root);
    const config = await api("ai/config");
    const feature = {
      "AI Find Doctor": "find",
      "AI Report Analyzer": "report",
      "AI Assistant": "assistant",
    }[page];
    if (!config.active && feature !== "report") {
      root.textContent = "AI is disabled by the administrator.";
      return;
    }
    if (!config.active) config.enabled = [];
    if (feature !== "report" && !config.enabled.includes(feature)) {
      root.textContent = "Disabled by the administrator.";
      return;
    }
    root.replaceChildren();
    if (!config.ready)
      element(
        root,
        "p",
        "notice",
        "Gemini is not configured. AI responses are unavailable. You can still use local tools and the regular dashboard.",
      );
    if (feature === "find") conversation(root, config, true);
    else if (feature === "report") await report(root, config, data);
    else await assistant(root, config, data);
  } catch (err) {
    root.textContent = err.message;
  }
}
export function initChat(current, update) {
  role = current;
  refresh = update;
  if (document.querySelector("#medi-ai")) return;
  const root = element(document.body, "div", "ai");
  root.id = "medi-ai";
  const box = element(root, "section", "ai-window");
  box.hidden = true;
  box.setAttribute("aria-label", "Medi AI");
  const toggle = action(
    root,
    "",
    async () => {
      box.hidden = !box.hidden;
      toggle.setAttribute("aria-expanded", String(!box.hidden));
      if (box.hidden) return;
      box.textContent = "Loading…";
      try {
        const config = await api("ai/config");
        box.replaceChildren();
        if (!config.active) {
          box.textContent = "AI is disabled by the administrator.";
          return;
        }
        if (
          !config.enabled.includes("chat") &&
          !(role === "patient" && config.enabled.includes("booking"))
        ) {
          box.textContent = "Medi AI chat is disabled.";
          return;
        }
        conversation(box, config, false);
      } catch (e) {
        box.textContent = e.message;
      }
    },
    "ai-launch",
  );
  toggle.innerHTML = icon + " Medi AI";
  toggle.setAttribute("aria-label", "Medi AI");
  toggle.title = "Medi AI";
  toggle.setAttribute("aria-expanded", "false");
  const first = toggle.onclick;
  toggle.onclick = async () => {
    if (!box.querySelector(".ai-log")) return first();
    box.hidden = !box.hidden;
    toggle.setAttribute("aria-expanded", String(!box.hidden));
  };
}
function conversation(root, config, find) {
  const patient = role === "patient",
    booking = patient && config.enabled.includes("booking");
  const ui = element(root, "div", "ai-dialog");
  ui.innerHTML = `<div class="ai-head">${icon}<strong>${find ? "Describe your symptoms" : "Medi AI"}</strong><button type="button" class="ghost small clear">Clear</button>${find ? "" : '<button type="button" class="ghost small mini" aria-label="Minimize">−</button>'}</div>
 <div class="ai-log" role="log" aria-live="polite"></div>
 <form class="ai-compose"><label><input type="checkbox" required> I consent to sending this conversation to Gemini. Omit names, contact and ID details.</label>
 <div><input aria-label="Message" maxlength="1400" required placeholder="${find ? "Describe symptoms and duration" : "Ask Medi AI…"}"><button>Send</button></div></form>
 <small>${disclaimer}</small>`;
  const log = ui.querySelector(".ai-log"),
    form = ui.querySelector("form"),
    input = form.querySelector("[maxlength]"),
    send = form.querySelector("button");
  if (!find && !config.enabled.includes("chat")) form.hidden = true;
  let history = [],
    epoch = 0;
  function reset() {
    epoch++;
    history = [];
    form.reset();
    log.replaceChildren();
    element(
      log,
      "p",
      "ai-bubble",
      find
        ? "What are you experiencing? I can help you find a specialty, and ask follow-up questions."
        : "Hello · নমস্কার · नमस्ते\nAsk about health, appointments or using Medicare.",
    );
    if (!config.ready)
      element(log, "p", "ai-error", "AI connection unavailable. Contact the administrator.");
    if (form.hidden)
      element(log, "p", "notice", "Chat is disabled. Use the appointment controls below.");
    if (booking) {
      const tools = element(log, "div", "ai-tools");
      action(tools, "Browse slots", () => browse(log));
      action(tools, "Reschedule", () => manage(log, "move"));
      action(tools, "Cancel visit", () => manage(log, "cancel"));
    }
  }
  reset();
  ui.querySelector(".clear").onclick = reset;
  if (!find) ui.querySelector(".mini").onclick = () => document.querySelector(".ai-launch").click();
  form.onsubmit = async (e) => {
    e.preventDefault();
    const text = input.value.trim();
    if (!text || send.disabled) return;
    const turn = epoch;
    input.value = "";
    send.disabled = true;
    element(log, "p", "ai-bubble mine", text);
    const wait = element(log, "p", "ai-typing", "Medi AI •••");
    log.scrollTop = log.scrollHeight;
    try {
      const r = await api(find ? "ai/find" : "ai/chat", {
        text,
        history: history.slice(-6),
        consent: true,
      });
      if (epoch !== turn) return;
      history.push(text, r.answer.slice(0, 1500));
      const reply = element(log, "p", r.urgent ? "ai-error" : "ai-bubble", r.answer);
      if (r.specialty || r.department)
        element(log, "strong", "", [r.department, r.specialty].filter(Boolean).join(" · "));
      if (r.doctors) cards(log, r.doctors, booking);
      if (booking && ["move", "cancel"].includes(r.intent)) await manage(log, r.intent);
      reply.scrollIntoView({ block: "nearest" });
    } catch (err) {
      if (turn === epoch) {
        element(log, "p", "ai-error", err.message);
        log.scrollTop = log.scrollHeight;
      }
    } finally {
      wait.remove();
      send.disabled = false;
    }
  };
}
async function browse(log) {
  const d = await api("dashboard");
  const f = element(log, "div", "ai-card");
  f.innerHTML = `<label>Specialization<select><option value="">All specialties</option>${d.specializations.map((s) => `<option value="${s.id}">${esc(s.name)}</option>`).join("")}</select></label><label>Clinic date (optional)<input type="date"></label>`;
  action(f, "Check availability", async () => {
    const specialization = Number(f.querySelector("select").value) || undefined,
      date = f.querySelector("input").value || undefined;
    const r = await api("ai/availability", { specialization, date });
    cards(log, r.doctors, true);
  });
  log.scrollTop = log.scrollHeight;
}
function cards(log, doctors, booking, visit) {
  if (!doctors.length)
    element(
      log,
      "p",
      "notice",
      "No matching doctors are listed. Try another specialty or contact the clinic.",
    );
  for (const d of doctors) {
    const c = element(log, "article", "ai-card");
    c.innerHTML = `${d.pictured ? `<img class="avatar" alt="" src="/api/files/photo/${d.id}">` : ""}<strong>${esc(d.name)}</strong><p>${esc(d.department)} · ${esc(d.specialty)}</p><p>${esc(d.clinic)} · ${d.experience} years · ₹${d.fee}</p>`;
    if (!d.slots.length) {
      element(c, "small", "", "No open times for this selection.");
      continue;
    }
    const sel = element(c, "select", "");
    sel.setAttribute("aria-label", "Clinic time for " + d.name);
    for (const s of d.slots) sel.add(new Option(s.starts, s.id));
    if (booking)
      action(c, visit ? "Review reschedule" : "Book Appointment", () =>
        review(
          c,
          d,
          d.slots.find((s) => s.id === Number(sel.value)),
          visit,
        ),
      );
    else
      element(
        c,
        "small",
        "",
        role === "patient" ? "Use Find doctors to book." : "Sign in as a patient to book.",
      );
  }
}
async function manage(log, intent) {
  const d = await api("dashboard");
  const visits = d.appointments.filter((a) => ["Confirmed", "Pending"].includes(a.status));
  if (!visits.length) element(log, "p", "notice", "No active appointments.");
  for (const visit of visits) {
    const c = element(log, "div", "ai-card");
    element(c, "strong", "", visit.physician + " · " + visit.starts + " · " + visit.status);
    if (intent === "cancel") action(c, "Review cancellation", () => review(c, null, null, visit));
    else
      action(c, "Choose new time", async () => {
        const { doctors } = await api("ai/availability", {});
        cards(
          log,
          doctors.filter((x) => x.id === visit.doctor),
          true,
          visit,
        );
      });
  }
  log.scrollTop = log.scrollHeight;
}
function review(c, d, slot, visit) {
  c.querySelector(".ai-review")?.remove();
  const box = element(c, "div", "ai-review");
  const verb = !d ? "Cancel" : visit ? "Reschedule" : "Request";
  element(box, "strong", "", verb + " appointment?");
  if (visit) element(box, "p", "", "Current: " + visit.physician + " · " + visit.starts);
  let reason;
  if (d) {
    element(
      box,
      "p",
      "",
      d.name + " · " + slot.starts + " · ₹" + d.fee + " · Pending doctor approval",
    );
    reason = element(box, "input", "");
    reason.placeholder = "Reason for visit";
    reason.maxLength = 500;
    reason.value = visit?.reason || "";
    reason.setAttribute("aria-label", "Reason for visit");
  }
  action(
    box,
    "Confirm " + verb.toLowerCase(),
    async () => {
      if (d && !reason.value.trim()) throw Error("Enter a reason for your visit.");
      const payload = d
        ? { slot: slot.id, id: visit?.id, reason: reason.value.trim() }
        : { id: visit.id, status: "Cancelled" };
      await api(d ? "book" : "status", { ...payload, channel: "medi-ai", confirmed: true });
      c.textContent = d ? "Appointment request saved. See Appointments." : "Appointment cancelled.";
      notify(c.textContent);
      if (refresh && !document.querySelector("#ai-view")) await refresh();
    },
    "primary",
  );
  action(box, "Go back", () => box.remove());
  box.scrollIntoView({ block: "nearest" });
}
