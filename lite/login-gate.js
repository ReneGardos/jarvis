// Login før brug: uden en gyldig konto vises kun dette skærmbillede. Ejeren opretter konti under Konto → Brugere.
// Skærmen er en bekvemmelighed i appen – den rigtige sikkerhed ligger på serveren (hver konto ser kun egne data).
import { esc, save, state, toast } from "./core.js";
import * as acc from "./account.js";

const IN_PREVIEW = (() => { try { return typeof self.__JARVIS_PREVIEW__ === "string"; } catch { return false; } })();

/** Skal login-skærmen vises? (Ikke i preview af en udviklingsgren – den låner den indloggede kontos fane.) */
export const needsLogin = () => !IN_PREVIEW && !acc.isConnected();

/** Appen starter med ejerens profil som standard. En ny bruger på en ny enhed skal ikke "være" ejeren over for AI'en. */
export function freshProfile(user) {
  const p = state.settings.profile || {};
  if (user.role === "super_admin" || !String(p.om || "").includes("Success Cleaning")) return;
  state.settings.profile = { navn: user.name || "", firma: "", om: "" };
  save("settings");
}

let open = null;
/** Viser login-skærmen og løser, når brugeren er logget ind. Kaldes igen, hvis man bliver logget ud undervejs. */
export function showLoginGate() {
  if (open) return open;
  open = new Promise((resolve) => {
    const gate = document.createElement("div");
    gate.id = "loginGate";
    gate.setAttribute("role", "dialog");
    gate.setAttribute("aria-modal", "true");
    gate.setAttribute("aria-label", "Log ind");
    document.body.appendChild(gate);
    document.documentElement.classList.add("gated");
    let owned = null;

    const draw = (err = "") => {
      gate.innerHTML = `
        <div class="lg-card">
          <div class="lg-orb" aria-hidden="true"></div>
          <h1>Jarvis</h1>
          <p class="muted">Log ind for at bruge din personlige assistent.</p>
          ${owned ? `<div class="warnbox" style="text-align:left"><b>Telefonen bruges af en anden konto</b>
            <div style="margin-top:6px">${esc(owned.name || owned.email)} kan ikke logge ind oven på en andens data. Ryd telefonen for at bruge den selv. Det, den anden konto har synkroniseret, ligger stadig på serveren.</div>
            <div class="row" style="margin-top:10px"><button class="btn sm" type="button" id="lgWipe">Ryd telefonen</button><button class="btn ghost sm" type="button" id="lgNo">Annullér</button></div></div>` : ""}
          <form id="lgForm" autocomplete="on">
            <label>E-mail<input name="email" type="email" autocomplete="username" inputmode="email" required autofocus/></label>
            <label>Adgangskode<input name="password" type="password" autocomplete="current-password" required/></label>
            <button class="btn" type="submit">Log ind</button>
            <div class="bad-t" id="lgErr" role="alert">${esc(err)}</div>
          </form>
          <p class="muted lg-note">Har du ingen konto, eller har du glemt adgangskoden? Spørg ejeren af denne Jarvis.<br>Ejeren kan se de data, du gemmer her.</p>
          <details class="lg-adv"><summary class="muted">Server</summary>
            <label>Serveradresse<input id="lgUrl" type="url" inputmode="url" value="${esc(acc.backendUrl())}" autocomplete="off"/></label></details>
        </div>`;
      const f = gate.querySelector("#lgForm");
      f.onsubmit = async (e) => {
        e.preventDefault();
        const fd = new FormData(f), btn = f.querySelector("[type=submit]"), errEl = gate.querySelector("#lgErr");
        errEl.textContent = "";
        try { acc.setBackendUrl(gate.querySelector("#lgUrl").value); } catch (x) { errEl.textContent = x.message; return; }
        btn.disabled = true; btn.textContent = "Logger ind…";
        try {
          const user = await acc.login(String(fd.get("email")).trim(), String(fd.get("password")));
          freshProfile(user);
          gate.remove();
          document.documentElement.classList.remove("gated");
          open = null;
          toast(`Velkommen${user.name ? ", " + user.name : ""}`);
          resolve(user);
        } catch (x) {
          if (x.code === "device_owned") { owned = x.user; return draw(); }
          btn.disabled = false; btn.textContent = "Log ind";
          errEl.textContent = x.status === 0 && !navigator.onLine ? "Du er offline. Log ind, når du har forbindelse." : x.message;
        }
      };
      gate.querySelector("#lgNo")?.addEventListener("click", () => { owned = null; draw(); });
      gate.querySelector("#lgWipe")?.addEventListener("click", async () => {
        if (!confirm("Slet ALT på denne telefon (samtaler, minder, opgaver, indstillinger)? Det kan ikke fortrydes.")) return;
        await acc.wipeDevice();
        location.reload();
      });
    };
    draw();
  });
  return open;
}

// Bliver man logget ud undervejs (sessionen udløber, kontoen spærres), vises login-skærmen igen.
if (typeof window !== "undefined") window.addEventListener("jarvis:loggedout", () => {
  if (needsLogin()) showLoginGate().then(() => location.reload());   // genindlæs, så alt på skærmen hører til den nye session
});
