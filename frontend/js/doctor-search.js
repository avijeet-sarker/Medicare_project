import { api, esc } from "./api.js";
import { data, page, button } from "./dashboard.js";

const state = {};
const icon =
  '<svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/></svg>';
const options = (items, label) =>
  '<option value="">' +
  label +
  "</option>" +
  items.map((x) => `<option value="${x.id}">${esc(x.name)}</option>`).join("");
export function directory() {
  return `<section id="directory" aria-label="Doctor directory">
 <form class="panel finder" role="search">
 <div class="search-line"><label class="search-input">${icon}<input name="q" type="search" placeholder="Search doctors, departments or specialties" aria-label="Search by doctor, department, specialization or clinic" maxlength="150" autocomplete="off" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="suggestions"></label>
 <ul id="suggestions" role="listbox" aria-label="Matching searches" hidden></ul></div>
 <div class="criteria">
 <label>Department<select name="department">${options(data.departments, "All departments")}</select></label>
 <label>Specialization<select name="spec"></select></label>
 <label>Availability<select name="availability"><option value="any">Any availability</option><option value="open">Open slots</option><option value="today">Today</option><option value="week">Next 7 days</option><option value="none">No open slots</option></select></label>
 <label>Experience (years)<input type="number" min="0" max="90" name="min" placeholder="Minimum"></label>
 <label>Fee (₹)<input type="number" min="0" max="99999999.99" step="0.01" name="max" placeholder="Maximum"></label>
 </div>
 <div class="search-summary"><strong role="status" aria-live="polite">Finding doctors…</strong><button type="reset" class="ghost small">Clear Filters</button></div>
 </form>
 <div class="matches"></div></section>`;
}
function card(d) {
  const initials = d.name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((n) => n[0])
    .join("");
  return `<article class="doctor card">
 <div class="identity">${d.pictured ? `<img loading="lazy" class="avatar" alt="" src="/api/files/photo/${d.id}">` : `<span class="avatar" aria-hidden="true">${esc(initials)}</span>`}
 <div><h3>${esc(d.name)}</h3><strong>${esc(d.specialty)}</strong></div></div>
 <div><span class="department">${esc(d.department)}</span><p>${esc(d.qualifications)}</p><p>${esc(d.clinic)}</p></div>
 <div class="meta"><div>Experience<b>${d.experience} ${d.experience === 1 ? "year" : "years"}</b></div><div>Consultation fee<b>₹${d.fee.toLocaleString("en-IN")}</b></div></div>
 <div class="next-slot ${d.nextSlot ? "open" : ""}">${d.nextSlot ? "Next slot · " + esc(d.nextSlot.slice(0, 16)) : "No open slots"}</div>
 <div class="actions">${button("View Profile", "view", d.id, "secondary")}${d.nextSlot ? button("Book Appointment", "book", d.id, "primary") : "<button disabled>Book Appointment</button>"}</div></article>`;
}
export function mountDirectory(root) {
  const form = root.querySelector("form"),
    fields = form.elements,
    q = fields.q;
  const results = root.querySelector(".matches"),
    status = root.querySelector("[role=status]"),
    menu = root.querySelector("ul");
  let generation = 0,
    timer,
    selected = -1,
    suggestions = [];
  function restore(field, value) {
    if (field.type !== "select-one" || Array.from(field.options).some((o) => o.value === value))
      field.value = value;
  }
  function specialties() {
    const current = fields.spec.value;
    fields.spec.innerHTML = options(
      data.specializations.filter(
        (s) => !fields.department.value || s.department === +fields.department.value,
      ),
      "All specializations",
    );
    restore(fields.spec, current);
  }
  for (const [name, value] of Object.entries(state))
    if (name !== "spec") restore(fields[name], value);
  specialties();
  if (state.spec) restore(fields.spec, state.spec);
  function dismiss() {
    menu.hidden = true;
    selected = -1;
    q.setAttribute("aria-expanded", "false");
    q.removeAttribute("aria-activedescendant");
  }
  function suggest(docs, term) {
    dismiss();
    if (!term || document.activeElement !== q) return;
    const choices = new Map();
    for (const [field, kind] of [
      ["name", "Doctor"],
      ["department", "Department"],
      ["specialty", "Specialization"],
      ["clinic", "Clinic"],
    ]) {
      for (const doc of docs) {
        const text = doc[field];
        if (text.toLowerCase().includes(term.toLowerCase()))
          choices.set(kind + text, { text, kind });
        if (choices.size === 7) break;
      }
      if (choices.size === 7) break;
    }
    suggestions = Array.from(choices.values());
    if (!suggestions.length) return;
    menu.innerHTML = suggestions
      .map(
        (s, i) =>
          `<li role="option" id="suggestion-${i}" aria-selected="false" data-index="${i}"><span>${esc(s.text)}</span><small>${s.kind}</small></li>`,
      )
      .join("");
    menu.hidden = false;
    q.setAttribute("aria-expanded", "true");
  }
  function choose(index) {
    q.value = suggestions[index].text;
    q.focus();
    queue(false, false);
  }
  menu.onmousedown = (e) => e.preventDefault();
  menu.onclick = (e) => {
    const item = e.target.closest("[data-index]");
    if (item) choose(+item.dataset.index);
  };
  q.onblur = () => setTimeout(dismiss, 150);
  q.onkeydown = (e) => {
    if (menu.hidden) return;
    if (e.key === "Escape") {
      dismiss();
      return;
    }
    if (e.key === "Enter" && selected >= 0) {
      e.preventDefault();
      choose(selected);
      return;
    }
    if (!["ArrowDown", "ArrowUp"].includes(e.key)) return;
    e.preventDefault();
    const n = suggestions.length;
    selected = e.key === "ArrowDown" ? (selected + 1) % n : selected <= 0 ? n - 1 : selected - 1;
    Array.from(menu.children).forEach((el, i) =>
      el.setAttribute("aria-selected", String(i === selected)),
    );
    q.setAttribute("aria-activedescendant", menu.children[selected].id);
    menu.children[selected].scrollIntoView({ block: "nearest" });
  };
  function display(docs) {
    const total = docs.length;
    const preview = page === "Overview" && total > 3;
    status.textContent =
      total + " doctor" + (total === 1 ? "" : "s") + (preview ? " · showing first 3" : "");
    if (!total) {
      results.innerHTML =
        '<div class="empty"><h3>No Doctors Found</h3><p>Try a shorter name or clear a filter to see more doctors.</p></div>';
      return;
    }
    results.innerHTML =
      (preview ? docs.slice(0, 3) : docs).map(card).join("") +
      (preview ? button("View all " + total + " doctors", "Find doctors") : "");
  }
  function queue(delay = false, showSuggestions = true) {
    clearTimeout(timer);
    dismiss();
    const ticket = ++generation;
    Object.assign(state, Object.fromEntries(new FormData(form)));
    const filters = { q: state.q.trim(), availability: state.availability };
    for (const name of ["department", "spec", "min", "max"])
      if (state[name] !== "") filters[name] = Number(state[name]);
    results.replaceChildren();
    if (!form.checkValidity()) {
      status.textContent = "Check the experience and fee limits.";
      form.removeAttribute("aria-busy");
      return;
    }
    form.setAttribute("aria-busy", "true");
    status.textContent = "Finding doctors…";
    timer = setTimeout(
      async () => {
        if (!root.isConnected) return;
        try {
          const { doctors } = await api("doctors/search", filters);
          if (!root.isConnected || ticket !== generation) return;
          display(doctors);
          if (showSuggestions) suggest(doctors, filters.q);
        } catch (err) {
          if (ticket === generation) status.textContent = err.message + " Try refreshing.";
        } finally {
          if (ticket === generation) form.removeAttribute("aria-busy");
        }
      },
      delay ? 280 : 0,
    );
  }
  form.oninput = (e) => {
    if (e.target === fields.department) specialties();
    queue(e.target.tagName === "INPUT", e.target === q);
  };
  form.onsubmit = (e) => {
    e.preventDefault();
    queue(false, false);
  };
  form.onreset = (e) => {
    e.preventDefault();
    q.value = fields.department.value = fields.min.value = fields.max.value = "";
    fields.availability.value = "any";
    specialties();
    fields.spec.value = "";
    q.focus();
    queue(false, false);
  };
  queue(false, false);
}
