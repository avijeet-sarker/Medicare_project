import { ask } from "./ui.js";
import { api, esc } from "./api.js";

export async function connectionPanel(root) {
  const draw = (config, message = "", failed = false) => {
    const c = config.connection;
    const locked = !c.editable ? "disabled" : "";
    root.innerHTML = `<section class="ai-card">
 <div class="heading"><h2>Gemini connection</h2><span class="badge ${c.connected ? "completed" : "pending"}">${c.connected ? "Connected" : c.configured ? (c.checked ? "Saved · Test failed" : "Saved · Not tested") : "Not Configured"}</span></div>
 <p>${esc(config.model)} · AI ${c.active ? "enabled" : "disabled"}${c.checked ? " · Last tested " + esc(c.checked) : ""}</p>
 <p class="muted">${!c.editable ? "Managed by another administrator." : c.configured ? (c.connected ? "Your saved key passed its last test. It cannot be displayed." : "Key saved. Enable AI and test the connection before use.") : "Add your own Gemini API key. It is encrypted on the server."}</p>
 <div class="actions"><button class="ghost" data-op="switch" ${locked}>${c.active ? "Disable AI" : "Enable AI"}</button>
 <button data-op="test" ${locked} ${!c.active || !c.configured ? "disabled" : ""}>Test API Connection</button></div>
 <small>The test sends only a fixed connectivity check to Google. It counts toward your daily request limit.</small>
 </section>
 ${
   c.editable
     ? `<form class="ai-card" autocomplete="off" novalidate><label>${c.configured ? "Replacement" : "New"} Gemini API key
 <input type="password" autocomplete="new-password" aria-label="Gemini API key" spellcheck="false" autocapitalize="off" required placeholder="Paste a private key"></label>
 <div class="actions"><button type="submit">${c.configured ? "Update key" : "Save key"}</button>
 ${c.configured ? '<button type="button" class="danger" data-op="remove">Remove key</button>' : ""}</div>
 <small>Use synthetic data only. Before enabling, review your provider’s privacy and billing terms.</small></form>`
     : ""
 }
 <p class="notice" role="status">${esc(message || "Feature permissions and usage are available under AI Management.")}</p>`;
    const status = root.querySelector("[role=status]");
    root.prepend(status);
    status.tabIndex = -1;
    if (failed) status.className = "ai-error";
    if (message) status.focus();
    async function run(body) {
      root.querySelectorAll("button").forEach((b) => (b.disabled = true));
      status.className = "notice";
      status.focus();
      status.textContent = body.action === "test" ? "Testing Gemini…" : "Saving…";
      try {
        const result = await api("ai/connection", body);
        draw(
          result,
          body.action === "test"
            ? "Connection verified."
            : body.action === "remove"
              ? "Key removed."
              : body.action === "save"
                ? "Gemini API key saved securely. " +
                  (result.connection.active
                    ? "Select Test API Connection."
                    : "Enable AI to test the connection.")
                : "Settings saved.",
        );
      } catch (err) {
        try {
          draw(await api("ai/management"), err.message, true);
        } catch {
          draw(
            config,
            "Unable to verify the result. Check the server and reload AI Settings.",
            true,
          );
        }
      }
    }
    const form = root.querySelector("form");
    if (form)
      form.onsubmit = async (e) => {
        e.preventDefault();
        const input = form.querySelector("input");
        const key = input.value.trim();
        if (!/^[A-Za-z0-9._~+/=-]{20,484}$/.test(key)) {
          status.textContent =
            "Paste the complete Gemini key without quotes, spaces or a variable name.";
          status.className = "ai-error";
          status.focus();
          return;
        }
        if (
          c.configured &&
          !(await ask(
            "Replace your saved key? AI calls will pause until the new key passes a connection test.",
          ))
        )
          return;
        input.value = "";
        run({ action: "save", key });
      };
    root.querySelectorAll("[data-op]").forEach(
      (b) =>
        (b.onclick = async () => {
          const action = b.dataset.op;
          if (
            action === "remove" &&
            !(await ask(
              "Remove this key from Medicare? Revoke it separately in Google AI Studio if needed.",
            ))
          )
            return;
          run(action === "switch" ? { action, active: !c.active } : { action });
        }),
    );
  };
  draw(await api("ai/management"));
}
