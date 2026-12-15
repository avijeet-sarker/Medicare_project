export const $ = (s) => document.querySelector(s);
export const esc = (value) =>
  String(value ?? "").replace(/[&<>"']/g, (c) => "&#" + c.charCodeAt(0) + ";");
let csrf, timer;
export function notify(message) {
  const el = $("#toast");
  el.textContent = message;
  el.hidden = false;
  clearTimeout(timer);
  timer = setTimeout(() => (el.hidden = true), 5000);
}
export async function api(path, body) {
  const res = await fetch(
    "/api/" + path,
    body
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-CSRF-Token": csrf },
          body: JSON.stringify(body),
        }
      : {},
  );
  const result = await res.json();
  if ($("#nav") && csrf && result.csrf && (result.csrf !== csrf || !result.user)) {
    document.body.hidden = true;
    location.replace("/");
    throw Error("Session changed");
  }
  if (result.csrf) csrf = result.csrf;
  if (
    $("#nav") &&
    path === "dashboard" &&
    result.user &&
    (result.user.role !== document.body.dataset.page || (account && account !== result.user.id))
  ) {
    document.body.hidden = true;
    location.replace("/");
    throw Error("Account changed");
  }
  if ($("#nav") && result.user) account = result.user.id;
  if (res.status === 401 && $("#nav")) location.replace("/");
  if (!res.ok) throw Error(result.error);
  return result;
}
let account;
window.addEventListener("pageshow", (event) => {
  if (event.persisted && $("#nav")) location.reload();
});
window.addEventListener("pagehide", () => {
  if ($("#nav")) document.body.hidden = true;
});
export function field(label, name, value = "", type = "text", extra = "") {
  return (
    "<label>" +
    label +
    '<input name="' +
    name +
    '" type="' +
    type +
    '" value="' +
    esc(value) +
    '" required ' +
    extra +
    "></label>"
  );
}
export function select(label, name, options, value) {
  return (
    "<label>" +
    label +
    '<select name="' +
    name +
    '" required>' +
    options
      .map(
        ([v, t]) =>
          '<option value="' +
          esc(v) +
          '" ' +
          (v == value ? "selected" : "") +
          ">" +
          esc(t) +
          "</option>",
      )
      .join("") +
    "</select></label>"
  );
}
export function contact(u = {}) {
  return (
    field("Full name", "name", u.name) +
    field("Email", "email", u.email, "email") +
    field("Phone", "phone", u.phone, "tel") +
    select(
      "Gender",
      "gender",
      ["Female", "Male", "Other", "Prefer not to say"].map((g) => [g, g]),
      u.gender,
    )
  );
}
export const patientFields = (u) => contact(u) + field("Date of birth", "dob", u?.dob, "date");
export const passwords = () =>
  field(
    "New password (10+ characters)",
    "password",
    "",
    "password",
    'minlength="10" autocomplete="new-password"',
  ) + field("Confirm password", "confirm", "", "password", 'minlength="10"');
export async function values(form) {
  const body = {};
  for (const [name, v] of new FormData(form)) {
    if (v instanceof File) {
      if (!v.size) continue;
      if (v.size > 3145728) throw Error("Choose a file up to 3 MB");
      body[name] = await new Promise((ok, fail) => {
        const r = new FileReader();
        r.onload = () => ok(r.result);
        r.onerror = () => fail(Error("Cannot read file"));
        r.readAsDataURL(v);
      });
    } else
      body[name] = ["id", "slot", "fee", "experience", "specialization", "department"].includes(
        name,
      )
        ? Number(v)
        : name === "active"
          ? v === "1"
          : v;
  }
  if (body.confirm !== undefined && body.confirm !== body.password)
    throw Error("Passwords do not match");
  return body;
}
export function submit(form, handler) {
  form.onsubmit = async (e) => {
    e.preventDefault();
    const button = form.querySelector("button[type=submit]"),
      text = button.innerHTML;
    button.disabled = true;
    button.textContent = "Please wait…";
    try {
      await handler(await values(form));
    } catch (err) {
      notify(err.message);
    } finally {
      button.disabled = false;
      button.innerHTML = text;
    }
  };
}
