import { esc } from "./api.js";
import { icon } from "./ui.js";
const symbols = {
  Overview: "layout-dashboard",
  Doctors: "stethoscope",
  Patients: "users",
  Departments: "building-2",
  "Activity log": "history",
  "Find doctors": "search",
  "AI Settings": "settings",
  "AI Management": "bot",
  "AI Assistant": "sparkles",
  "AI Find Doctor": "stethoscope",
  "AI Report Analyzer": "file-search",
  Appointments: "calendar-days",
  Prescriptions: "pill",
  "Medical records": "file-heart",
  Notifications: "bell",
  Profile: "circle-user-round",
  Availability: "calendar-clock",
  password: "key-round",
  logoutAll: "log-out",
  AppointmentsTotal: "calendar-days",
  Pending: "clock-3",
  Confirmed: "calendar-check",
  Completed: "circle-check",
  Cancelled: "calendar-x",
  Rejected: "circle-x",
};
export function navButton(key, label, current) {
  return `<button type="button" data-action="${key}" aria-label="${label}" title="${label}" ${current === key ? 'aria-current="page" class="active"' : ""}>${icon(symbols[key] || "activity")}<span>${label}</span></button>`;
}
export function summary(data, role, button, appointments, directory) {
  const visits = data.appointments;
  const active = visits.filter((a) => ["Pending", "Confirmed"].includes(a.status));
  const upcoming = active
    .filter((a) => a.starts.slice(0, 10) >= data.today)
    .sort((a, b) => a.starts.localeCompare(b.starts));
  const today = visits.filter((a) => a.starts.slice(0, 10) === data.today);
  const stats =
    role === "admin"
      ? [
          ["Doctors", data.doctors.length],
          ["Patients", data.patients.length],
        ]
      : [];
  stats.push(["Appointments", visits.length]);
  for (const status of ["Pending", "Confirmed", "Completed", "Cancelled", "Rejected"])
    stats.push([status, visits.filter((a) => a.status === status).length]);
  const text = {
    admin: "Manage people, departments and appointments.",
    doctor: "Review today’s schedule and manage your consultations.",
    patient: "Find a specialist, book a visit or review your care.",
  };
  const action = role === "patient" ? "Find doctors" : "Appointments";
  const quick =
    role === "patient"
      ? ["AI Find Doctor", "AI Report Analyzer"]
      : role === "doctor"
        ? ["AI Assistant", "Availability"]
        : ["AI Management", "Activity log"];
  return `<section class="hero"><div><div class="hero-label">${role.toUpperCase()} PORTAL</div><h1>Welcome, ${esc(data.user.name)}</h1><p>${text[role]}</p>${button(action, action)}</div>
 ${role === "patient" ? '<img src="/assets/images/consultation.png" alt="">' : icon(role === "doctor" ? "stethoscope" : "chart-column")}</section>
 ${role === "patient" ? directory() : ""}
 <div class="stats">${stats.map(([label, value]) => `<div class="stat">${icon(symbols[label])}<b>${value}</b><span>${label}</span></div>`).join("")}</div>
 <div class="quick">${quick.map((k) => `<button class="secondary" data-action="${k}">${icon(symbols[k])}<span>${k}</span>${icon("arrow-right")}</button>`).join("")}</div>
 ${role !== "patient" ? '<section class="panel trends"><div class="heading"><h2>Appointment activity</h2><select aria-label="Chart period" id="period"><option value="7">Next 7 days</option><option value="-7">Last 7 days</option><option value="30">Next 30 days</option></select></div><div id="chart"></div><div id="day-detail"></div></section>' : ""}
 ${role === "doctor" ? "<h2>Today’s appointments</h2>" + appointments(today) : ""}
 <h2>${role === "admin" ? "Open" : "Upcoming"} appointments</h2>${appointments((role === "admin" ? active.slice().reverse() : upcoming).slice(0, 5))}`;
}
export function chart(data, appointments) {
  const period = document.querySelector("#period");
  if (!period) return;
  const area = document.querySelector("#chart"),
    detail = document.querySelector("#day-detail");
  function draw() {
    const count = Number(period.value),
      days = [];
    for (let i = 0; i < Math.abs(count); i++) {
      const d = new Date(data.today + "T12:00:00Z");
      d.setUTCDate(d.getUTCDate() + i + (count < 0 ? count + 1 : 0));
      const date = d.toISOString().slice(0, 10);
      days.push({
        date,
        label: d.toLocaleDateString("en-GB", { month: "short", day: "numeric", timeZone: "UTC" }),
        visits: data.appointments.filter((v) => v.starts.startsWith(date)),
      });
    }
    const max = Math.max(1, ...days.map((d) => d.visits.length));
    area.innerHTML = days
      .map(
        (d, i) =>
          `<button type="button" class="chart-day" data-day="${i}" aria-pressed="false"><strong>${d.visits.length}</strong><svg viewBox="0 0 28 90" aria-hidden="true"><rect width="28" height="90" rx="8" fill="var(--bg)"/><rect width="28" height="${(90 * d.visits.length) / max}" y="${90 - (90 * d.visits.length) / max}" rx="7" fill="currentColor"/></svg>${d.label}</button>`,
      )
      .join("");
    detail.innerHTML = '<p class="muted">Select a date to see its appointments.</p>';
    area.onclick = (e) => {
      const b = e.target.closest("[data-day]");
      if (!b) return;
      for (const node of area.children) node.setAttribute("aria-pressed", String(node === b));
      detail.innerHTML = appointments(days[+b.dataset.day].visits);
    };
  }
  period.onchange = draw;
  draw();
}
export function calendar(slots) {
  const field = document.querySelector(".modal [name=slot]");
  const box = document.createElement("section");
  box.className = "booking-calendar";
  field.closest("label").before(box);
  const months = [...new Set(slots.map((s) => s.starts.slice(0, 7)))];
  let month = 0;
  const draw = () => {
    const key = months[month],
      start = new Date(key + "-01T12:00:00Z");
    const days = new Date(
      Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 0),
    ).getUTCDate();
    const selected = slots.find((s) => s.id === Number(field.value));
    const current = selected.starts.slice(0, 10);
    const title = start.toLocaleDateString("en", {
      month: "long",
      year: "numeric",
      timeZone: "UTC",
    });
    let grid =
      ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"]
        .map((day) => "<small>" + day + "</small>")
        .join("") + "<span></span>".repeat(start.getUTCDay());
    for (let day = 1; day <= days; day++) {
      const date = key + "-" + String(day).padStart(2, "0");
      const open = slots.find((s) => s.starts.startsWith(date));
      grid += `<button type="button" aria-label="${date}" aria-pressed="${date === current}" ${open ? 'data-slot="' + open.id + '"' : "disabled"}>${day}</button>`;
    }
    box.innerHTML = `<div class="month"><button type="button" data-dir="-1" aria-label="Earlier available month" ${month === 0 ? "disabled" : ""}>${icon("chevron-left")}</button><strong>${title}</strong><button type="button" data-dir="1" aria-label="Later available month" ${month === months.length - 1 ? "disabled" : ""}>${icon("chevron-right")}</button></div><div class="days">${grid}</div><div class="times">${slots
      .filter((s) => s.starts.startsWith(current))
      .map(
        (s) =>
          `<button type="button" data-slot="${s.id}" aria-pressed="${s === selected}">${s.starts.slice(11, 16)}</button>`,
      )
      .join("")}</div>`;
  };
  box.onclick = (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    if (b.dataset.dir) {
      month += +b.dataset.dir;
      field.value = slots.find((s) => s.starts.startsWith(months[month])).id;
    } else field.value = b.dataset.slot;
    draw();
  };
  field.onchange = () => {
    month = months.indexOf(slots.find((s) => s.id === +field.value).starts.slice(0, 7));
    draw();
  };
  draw();
}
