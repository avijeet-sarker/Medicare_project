import { summary, navButton, chart } from "./workspace.js";
import { icon } from "./ui.js";
import { ask } from "./ui.js";
import {
  $,
  api,
  esc,
  submit,
  field,
  select,
  contact,
  patientFields,
  passwords,
  notify,
} from "./api.js";
import { aiViews, mountAI, initChat } from "./ai.js";
export const role = document.body.dataset.page;
export let data = {},
  page = "Overview";
let views,
  events,
  revision = 0;
export const button = (text, action, id = "", kind = "ghost") =>
  '<button type="button" class="' +
  kind +
  '" data-action="' +
  action +
  '" data-id="' +
  id +
  '">' +
  esc(text) +
  "</button>";
export const list = (items, render, empty = "No entries yet.") =>
  items.length
    ? items.map(render).join("")
    : '<div class="empty">' + icon("clipboard-list") + esc(empty) + "</div>";
export const row = (title, text, actions = "") =>
  '<div class="row"><div class="grow"><h3>' +
  esc(title) +
  '</h3><p class="muted">' +
  esc(text) +
  '</p></div><div class="actions">' +
  actions +
  "</div></div>";
export const panel = (content) => '<section class="panel">' + content + "</section>";
export const file = (name, required = false) =>
  '<label>JPEG or PNG · up to 3 MB<input type="file" accept="image/png,image/jpeg" name="' +
  name +
  '" ' +
  (required ? "required" : "") +
  "></label>";
export const find = (key, id) => data[key].find((x) => x.id === id);
export const textArea = (label, name, value = "", limit = 500) =>
  "<label>" +
  label +
  '<textarea name="' +
  name +
  '" required maxlength="' +
  limit +
  '">' +
  esc(value) +
  "</textarea></label>";
export function modal(title, body) {
  $("#overlay").innerHTML =
    '<div class="modalback"><section class="modal" role="dialog" aria-modal="true"><div class="modalhead"><h2>' +
    esc(title) +
    "</h2>" +
    button("Close", "close") +
    "</div>" +
    body +
    "</section></div>";
  $(".modal button").focus();
}
export function edit(title, fields, path, extra = {}, label = "Save") {
  modal(
    title,
    '<form class="form">' + fields + '<button type="submit">' + label + "</button></form>",
  );
  submit($(".modal form"), (b) => save(path, { ...b, ...extra }));
}
export async function save(path, body) {
  const result = await api(path, body);
  close();
  if (path === "password") {
    location.replace("/?changed");
    return;
  }
  if (result.password) {
    modal(
      path === "doctor/reset" ? "Doctor password reset" : "Doctor created",
      "<p>Temporary password for " + esc(body.email || find("doctors", body.id).email) +
        '</p><p><code id="temporary">' + esc(result.password) +
        '</code></p><button type="button" id="copyPassword">Copy Password</button>' +
        "<p>Shown once. Share privately. The doctor must sign in and change it within 30 minutes.</p>",
    );
    $("#copyPassword").onclick = async () => {
      const code = $("#temporary");
      try {
        await navigator.clipboard.writeText(code.textContent);
        notify("Password copied");
      } catch {
        window.getSelection().selectAllChildren(code);
        notify("Password selected. Use your device Copy command.");
      }
    };
  } else notify("Changes saved");
  await refresh();
}
function close() {
  $("#overlay").innerHTML = "";
}
export function doctorForm(u = {}) {
  if (!data.specializations.length) return notify("Create a department and specialization first.");
  edit(
    u.id ? "Doctor profile" : "New doctor",
    contact(u) +
      select(
        "Specialization",
        "specialization",
        data.specializations.map((x) => [x.id, x.name]),
        u.specialization,
      ) +
      field("Qualifications", "qualifications", u.qualifications) +
      field("Registration number", "registration", u.registration) +
      field("Experience in years", "experience", u.experience, "number", 'min="0" max="90"') +
      field("Hospital or clinic", "clinic", u.clinic) +
      field("Consultation fee (₹)", "fee", u.fee, "number", 'min="0" step="0.01"') +
      "<strong>Profile picture</strong>" +
      file("photo") +
      (role === "admin" && !u.id
        ? select(
            "Account status",
            "active",
            [
              [1, "Active"],
              [0, "Inactive"],
            ],
            u.active ?? 1,
          )
        : ""),
    "doctor",
    u.id ? { id: u.id } : {},
  );
  if (role === "doctor") {
    $("[name=registration]").readOnly = true;
    $("[name=email]").readOnly = true;
    const s = $("[name=specialization]");
    for (const o of s.options) o.disabled = !o.selected;
  }
}
export function appointments(items) {
  return panel(
    list(
      items,
      (a) => {
        const active = ["Pending", "Confirmed"].includes(a.status);
        let actions = "";
        if (role !== "patient" && active)
          actions +=
            a.status === "Pending"
              ? button("Accept", "Confirmed", a.id) + button("Reject", "Rejected", a.id, "danger")
              : button("Complete", "Completed", a.id);
        if (role === "patient" && active) actions += button("Reschedule", "move", a.id);
        if (active) actions += button("Cancel", "Cancelled", a.id, "danger");
        if (role === "doctor" && a.status === "Completed")
          actions += button(a.instructions ? "Edit prescription" : "Prescribe", "write", a.id);
        if (a.approvedNote) actions += button("Approved note", "approvedNote", a.id);
        if (a.instructions) actions += button("View prescription", "read", a.id);
        return row(
          "#" + a.id + " · " + a.person + " / " + a.physician,
          a.starts + " · " + a.status + (a.reason ? " · " + a.reason : ""),
          actions,
        );
      },
      "No matching appointments.",
    ),
  );
}
function overview() {
  return summary(data, role, button, appointments, events.directory);
}
function records() {
  return (
    (role === "patient"
      ? button("Upload record", "upload")
      : '<p class="notice">Records are visible only during confirmed appointments.</p>') +
    panel(
      list(data.records, (r) =>
        row(
          r.title,
          r.name + " · " + r.created + " · " + r.note,
          '<a target="_blank" rel="noopener" href="/api/files/record/' +
            r.id +
            '">View image</a>' +
            (role === "patient" ? button("Delete", "removeRecord", r.id, "danger") : ""),
        ),
      ),
    )
  );
}
function render() {
  $("#main").classList.remove("loading");
  $("#nav").innerHTML =
    '<div class="label">' +
    role.toUpperCase() +
    " WORKSPACE</div>" +
    Object.keys(views)
      .map((key) => navButton(key, key, page))
      .join("") +
    navButton("password", "Change password") +
    navButton("logoutAll", "Sign out everywhere");
  $("#main").innerHTML =
    '<div class="heading"><h1>' +
    esc(page) +
    "</h1>" +
    button("Refresh", "refresh") +
    "</div>" +
    views[page]();
  chart(data, appointments);
  if ($("#directory")) events.mountDirectory($("#directory"));
  if ($("#ai-view")) mountAI($("#ai-view"), page, data);
  if ($("#status"))
    $("#status").onchange = (e) =>
      ($("#results").innerHTML = appointments(
        data.appointments.filter((a) => !e.target.value || a.status === e.target.value),
      ));
  if ($("#filters")) $("#filters").onsubmit = (e) => e.preventDefault();
  if ($("#filters"))
    $("#filters").oninput = () =>
      ($("#results").innerHTML = events.filter(Object.fromEntries(new FormData($("#filters")))));
}
async function refresh() {
  const key = ++revision;
  $("#main").setAttribute("aria-busy", "true");
  let result;
  try {
    result = await api("dashboard");
  } finally {
    if (key === revision) $("#main").removeAttribute("aria-busy");
  }
  if (key === revision) {
    data = result;
    render();
  }
}
export async function start(custom, actions) {
  views = {
    Overview: overview,
    ...custom,
    ...aiViews(role),
    Appointments: () =>
      '<div class="filters"><select id="status" aria-label="Filter status"><option value="">All statuses</option>' +
      ["Pending", "Confirmed", "Rejected", "Completed", "Cancelled"]
        .map((s) => "<option>" + s + "</option>")
        .join("") +
      '</select></div><div id="results">' +
      appointments(data.appointments) +
      "</div>",
  };
  if (role !== "admin")
    Object.assign(views, {
      Prescriptions: () => appointments(data.appointments.filter((a) => a.instructions)),
      "Medical records": records,
      Notifications: () => panel(list(data.notifications, (n) => row(n.message, n.created))),
      Profile: () =>
        panel(
          row(
            data.user.name,
            data.user.email + " · " + data.user.phone,
            button("Edit profile", "profile"),
          ) + (role === "doctor" ? bio(data.doctors[0]) : ""),
        ),
    });
  events = {
    ...actions,
    approvedNote: (id) => {
      const n = find("appointments", id).approvedNote;
      modal(
        "Approved note #" + id,
        '<p class="prescription-text">' +
          esc(n.body) +
          '</p><p class="muted">Visits: ' +
          esc(n.sources.visits.join(", ")) +
          " · Records: " +
          esc(n.sources.records.join(", ") || "none") +
          "</p>",
      );
    },
    close,
    refresh,
    profile: () =>
      role === "doctor"
        ? doctorForm(data.doctors[0])
        : edit(
            "My profile",
            patientFields(data.user) +
              '<label>Current password if changing email<input type="password" name="current"></label>',
            "patient",
            { id: data.user.id },
          ),
    logoutAll: async () => {
      if (!(await ask("Sign out on all devices and invalidate outstanding password reset links?")))
        return;
      await api("logout-all", {});
      location.replace("/");
    },
    password: () =>
      edit(
        "Change password",
        field("Current password", "current", "", "password") + passwords(),
        "password",
      ),
    read: (id) =>
      modal(
        "Prescription #" + id,
        '<p class="prescription-text">' + esc(find("appointments", id).instructions) + "</p>",
      ),
  };
  document.addEventListener("click", async (e) => {
    const b = e.target.closest("[data-action]");
    if (!b) return;
    const action = b.dataset.action,
      id = +b.dataset.id;
    try {
      if (Object.hasOwn(views, action)) {
        page = action;
        await refresh();
        window.scrollTo(0, 0);
      } else if (["Confirmed", "Rejected", "Completed", "Cancelled"].includes(action)) {
        if (await ask("Set appointment #" + id + " to " + action + "?"))
          await save("status", { id, status: action });
      } else await events[action](id);
    } catch (err) {
      notify(err.message);
    }
  });
  document.onkeydown = (e) => {
    if (e.key === "Escape") close();
  };
  $("#logout").onclick = async () => {
    try {
      await api("logout", {});
      location.replace("/");
    } catch (e) {
      notify(e.message);
    }
  };
  try {
    const { user } = await api("session");
    if (!user || user.role !== role || user.must_change) return location.replace("/");
    await refresh();
    initChat(role, refresh);
    notify("Signed in as " + data.user.name);
  } catch (err) {
    $("#main").textContent = err.message;
  }
  setInterval(async () => {
    if (document.hidden) return;
    try {
      if ($("#overlay").children.length) {
        await api("session");
        return;
      }
      if ($("#ai-view")) {
        await api("session");
        return;
      }
      const key = revision,
        next = await api("dashboard");
      if (key !== revision) return;
      if ($("#overlay").children.length || JSON.stringify(next) === JSON.stringify(data)) return;
      data = next;
      if ($("#status")) $("#status").dispatchEvent(new Event("change"));
      else if ($("#filters")) $("#filters").dispatchEvent(new Event("input"));
      else render();
    } catch (err) {
      notify(err.message);
    }
  }, 20000);
}
export function bio(d) {
  return (
    '<div class="identity">' +
    (d.pictured
      ? '<img class="avatar" alt="" src="/api/files/photo/' + d.id + '">'
      : '<span class="avatar">' + esc(d.name[0]) + "</span>") +
    "<div><h2>" +
    esc(d.name) +
    "</h2>" +
    esc(d.specialty) +
    "</div></div><p>" +
    esc(d.qualifications) +
    " · " +
    d.experience +
    " years</p><p>" +
    esc(d.clinic) +
    " · ₹" +
    d.fee +
    '</p><p class="muted">Registration ' +
    esc(d.registration) +
    "</p>"
  );
}
