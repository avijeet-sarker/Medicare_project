export const icon = (name) =>
  `<svg class="ico" width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><use href="/assets/icons/ui.svg#${name}"></use></svg>`;
const theme = document.querySelector("#theme");
function paint() {
  const dark = document.documentElement.dataset.theme === "dark";
  theme.innerHTML = icon(dark ? "sun" : "moon");
  theme.title = dark ? "Use light mode" : "Use dark mode";
  theme.setAttribute("aria-label", theme.title);
}
theme.onclick = () => {
  const value = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  document.documentElement.dataset.theme = value;
  try {
    localStorage.setItem("medicare-theme", value);
  } catch {}
  paint();
};
paint();
const menu = document.querySelector("#menu"),
  shade = document.querySelector("#shade"),
  nav = document.querySelector("#nav");
const small = matchMedia("(max-width: 900px)");
function sync() {
  if (!menu) return;
  const open = small.matches
    ? document.body.classList.contains("drawer")
    : !document.body.classList.contains("compact");
  menu.innerHTML = icon(small.matches ? (open ? "x" : "menu") : "panel-left");
  menu.setAttribute("aria-expanded", String(open));
  nav.inert = small.matches && !open;
  shade.hidden = !small.matches || !open;
}
export function hideMenu() {
  if (!menu) return;
  document.body.classList.remove("drawer");
  sync();
}
if (menu) {
  menu.onclick = () => {
    document.body.classList.toggle(small.matches ? "drawer" : "compact");
    sync();
  };
  shade.onclick = hideMenu;
  small.addEventListener("change", hideMenu);
  nav.addEventListener("click", (e) => {
    if (e.target.closest("button")) hideMenu();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") hideMenu();
  });
  sync();
  document.querySelector("#logout").innerHTML = icon("log-out") + "<span>Sign out</span>";
  document.querySelector("#logout").setAttribute("aria-label", "Sign out");
}
export function ask(message) {
  return new Promise((resolve) => {
    const dialog = document.createElement("dialog");
    dialog.setAttribute("aria-labelledby", "question");
    dialog.innerHTML = `<form method="dialog"><div class="confirm-icon">${icon("circle-alert")}</div><h2 id="question"></h2><div class="actions"><button value="cancel" class="secondary" autofocus>Go back</button><button value="yes" class="confirm-yes">Confirm</button></div></form>`;
    dialog.querySelector("h2").textContent = message;
    if (/remove|cancel|delete|deactivate/i.test(message))
      dialog.querySelector(".confirm-yes").classList.add("danger");
    dialog.onclose = () => {
      resolve(dialog.returnValue === "yes");
      dialog.remove();
    };
    document.body.append(dialog);
    dialog.showModal();
  });
}
export function decorateForm(form) {
  const symbols = {
    name: "user",
    email: "mail",
    password: "lock-keyhole",
    current: "lock-keyhole",
    confirm: "lock-keyhole",
    phone: "phone",
    dob: "calendar-days",
    gender: "users",
  };
  for (const input of form.querySelectorAll("input,select")) {
    const wrap = document.createElement("span");
    wrap.className = "input-shell";
    wrap.innerHTML = icon(symbols[input.name] || "user");
    input.before(wrap);
    wrap.append(input);
    if (input.type === "password") {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "eye";
      function update() {
        const hidden = input.type === "password";
        b.innerHTML = icon(hidden ? "eye" : "eye-off");
        b.setAttribute("aria-label", hidden ? "Show password" : "Hide password");
      }
      b.onclick = () => {
        input.type = input.type === "password" ? "text" : "password";
        update();
      };
      update();
      wrap.append(b);
    }
  }
}
