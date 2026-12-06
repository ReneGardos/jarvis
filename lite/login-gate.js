// Login før brug: uden en gyldig konto vises kun dette skærmbillede. Ejeren opretter konti under Konto → Brugere.
// Skærmen er en bekvemmelighed i appen – den rigtige sikkerhed ligger på serveren (hver konto ser kun egne data).
import { esc, save, state, toast } from "./core.js";
import * as acc from "./account.js";
import { ic } from "./icons.js";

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

    const draw = (err = "", email = "") => {
      gate.innerHTML = `
        <div class="lg-glow" aria-hidden="true"></div>
        <div class="lg-card">
          <div class="lg-orb" aria-hidden="true"><i></i></div>
          <h1>Jarvis</h1>
          <p class="lg-sub">Log ind for at fortsætte</p>
          ${owned ? `<div class="lg-alert">
            <b>Telefonen bruges af en anden konto</b>
            <p>${esc(owned.name || owned.email)} kan ikke logge ind oven på en andens data. Ryd telefonen for at bruge den selv. Det, der allerede er synkroniseret, ligger sikkert på serveren.</p>
            <div class="lg-row"><button class="btn sm" type="button" id="lgWipe">Ryd telefonen</button><button class="btn ghost sm" type="button" id="lgNo">Annullér</button></div></div>` : ""}
          <form id="lgForm" autocomplete="on" novalidate>
            <label class="lg-in">${ic("mail", 19)}<input name="email" type="email" inputmode="email" autocomplete="username" autocapitalize="off" spellcheck="false" placeholder="E-mail" aria-label="E-mail" enterkeyhint="next" value="${esc(email)}" required/></label>
            <label class="lg-in">${ic("lock", 19)}<input name="password" type="password" autocomplete="current-password" placeholder="Adgangskode" aria-label="Adgangskode" enterkeyhint="go" required/>
              <button type="button" class="lg-eye" id="lgEye" aria-label="Vis adgangskode" aria-pressed="false">${ic("eye", 19)}</button></label>
            <div class="lg-err" id="lgErr" role="alert" ${err ? "" : "hidden"}>${esc(err)}</div>
            <button class="btn lg-go" type="submit"><span>Log ind</span></button>
          </form>
          <button type="button" class="lg-link" id="lgHelp">Ingen konto eller glemt adgangskoden?</button>
          <p class="lg-help" id="lgHelpTxt" hidden>Ejeren af denne Jarvis opretter konti og kan give dig en ny adgangskode. Spørg ham eller hende.</p>
          <p class="lg-foot">${ic("shield", 14)}<span>Din egen Jarvis. Ejeren kan se de data, du gemmer.</span></p>
          <details class="lg-adv"><summary>Server</summary>
            <input id="lgUrl" type="url" inputmode="url" value="${esc(acc.backendUrl())}" autocomplete="off" aria-label="Serveradresse"/></details>
        </div>`;
      const f = gate.querySelector("#lgForm"), errEl = gate.querySelector("#lgErr");
      const showErr = (msg) => { errEl.textContent = msg; errEl.hidden = !msg; if (msg) { f.classList.remove("shake"); void f.offsetWidth; f.classList.add("shake"); } };
      gate.querySelector("#lgEye").onclick = (e) => {
        const b = e.currentTarget, show = f.password.type === "password";
        f.password.type = show ? "text" : "password";
        b.innerHTML = ic(show ? "eyeoff" : "eye", 19); b.setAttribute("aria-pressed", show); b.setAttribute("aria-label", show ? "Skjul adgangskode" : "Vis adgangskode");
        f.password.focus();
      };
      gate.querySelector("#lgHelp").onclick = () => { const t = gate.querySelector("#lgHelpTxt"); t.hidden = !t.hidden; };
      f.email.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); f.password.focus(); } });
      if (!email && matchMedia("(min-width: 768px)").matches) setTimeout(() => f.email.focus(), 50);
      else if (email) setTimeout(() => f.password.focus(), 50);
      f.onsubmit = async (e) => {
        e.preventDefault();
        const btn = f.querySelector("[type=submit]");
        const mail = f.email.value.trim(), pw = f.password.value;
        showErr("");
        if (!mail) { f.email.focus(); return showErr("Skriv din e-mail."); }
        if (!pw) { f.password.focus(); return showErr("Skriv din adgangskode."); }
        try { acc.setBackendUrl(gate.querySelector("#lgUrl").value); } catch (x) { return showErr(x.message); }
        btn.disabled = true; btn.classList.add("busy");
        try {
          const user = await acc.login(mail, pw);
          freshProfile(user);
          gate.classList.add("out");
          setTimeout(() => { gate.remove(); document.documentElement.classList.remove("gated"); }, 260);
          open = null;
          toast(`Velkommen${user.name ? ", " + user.name.split(" ")[0] : ""}`);
          resolve(user);
        } catch (x) {
          if (x.code === "device_owned") { owned = x.user; return draw("", mail); }
          btn.disabled = false; btn.classList.remove("busy");
          f.password.select?.();
          showErr(x.status === 0 && !navigator.onLine ? "Du er offline. Log ind, når du har forbindelse."
            : x.status === 401 ? "Forkert e-mail eller adgangskode." : x.message);
        }
      };
      gate.querySelector("#lgNo")?.addEventListener("click", () => { owned = null; draw("", f.email.value); });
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
