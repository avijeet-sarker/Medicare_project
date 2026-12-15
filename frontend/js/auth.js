import { decorateForm, icon } from "./ui.js";
import { $, api, notify, field, patientFields, passwords, submit } from "./api.js";
import { initChat } from "./ai.js";
const page = document.body.dataset.page,
  main = $("#main");
const loginLink = '<a href="/">Back to sign in</a>';
const dashboard = (role) => location.replace("/" + role + "/dashboard.html");
function form(fields, label, handler, links = loginLink) {
  main.innerHTML =
    '<form class="form">' + fields + '<button type="submit">' + label + "</button></form>" + links;
  main.classList.remove("loading");
  document.querySelector(".auth-symbol").innerHTML = icon(
    page === "register" ? "user-plus" : page === "forgot-password" ? "key-round" : "heart-pulse",
  );
  decorateForm($("form"));
  $("form button[type=submit]").insertAdjacentHTML("beforeend", icon("arrow-right"));
  submit($("form"), handler);
}
function change() {
  $(".panel .muted").textContent = "Choose a new password before continuing.";
  $(".panel h1").textContent = "Change temporary password";
  form(
    field("Temporary password", "current", "", "password") + passwords(),
    "Change password",
    async (b) => {
      await api("password", b);
      location.replace("/?changed");
    },
    '<button id="exit" class="ghost">Sign out</button>',
  );
  $("#exit").onclick = async () => {
    await api("logout", {});
    location.replace("/");
  };
}
async function start() {
  const { user } = await api("session");
  if (!user) initChat("guest");
  if (page === "register")
    return form(patientFields() + passwords(), "Create account", async (b) => {
      await api("register", b);
      location.replace("/?registered");
    });
  if (page === "forgot-password") {
    const token = location.hash.slice(1);
    if (token) {
      history.replaceState(null, "", location.pathname);
      return form(passwords(), "Reset password", async (b) => {
        await api("reset", { ...b, token });
        location.replace("/?changed");
      });
    }
    return form(field("Account email", "email", "", "email"), "Send reset link", async (b) => {
      await api("forgot", b);
      main.innerHTML =
        "<p>If the account is active, check your email for a reset link.</p>" + loginLink;
    });
  }
  if (user) return user.must_change ? change() : dashboard(user.role);
  form(
    field("Email address", "email", "", "email", 'autocomplete="username"') +
      field("Password", "password", "", "password", 'autocomplete="current-password"'),
    "Sign in",
    async ({ email, password }) => {
      const result = await api("login", { email, password });
      if (result.change) return change();
      dashboard(result.role);
    },
    '<div class="login-links"><a href="/forgot-password.html">Forgot Password</a><a href="/register.html">Create Account</a></div>',
  );
  if (["?changed", "?registered"].includes(location.search))
    notify(
      location.search === "?registered"
        ? "Account created. Sign in."
        : "Password changed. Sign in again.",
    );
}
start().catch((err) => (main.textContent = err.message));
