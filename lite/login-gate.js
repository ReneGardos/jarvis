// Login før brug: uden en gyldig konto vises kun dette skærmbillede. Ejeren opretter konti under Konto → Brugere.
// Skærmen er en bekvemmelighed i appen – den rigtige sikkerhed ligger på serveren (hver konto ser kun egne data).
import { esc, save, state, toast } from "./core.js";
import * as acc from "./account.js";
import { ic } from "./icons.js";

const IN_PREVIEW = (() => { try { return typeof self.__JARVIS_PREVIEW__ === "string"; } catch { return false; } })();

/** Skal login-skærmen vises? (Ikke i preview af en udviklingsgren – den låner den indloggede kontos fane.) */
export const needsLogin = () => !IN_PREVIEW && !acc.isConnected();
/** Er appen åbnet fra et invitationslink (#invite=…)? */
export const pendingInvite = () => !IN_PREVIEW && !!acc.inviteFromHash();
/** Adgangskodens styrke til måleren: 0 for kort, 1 ok, 2 god, 3 stærk. Ren funktion. */
export function strength(pw) {
  const p = String(pw || "");
  if (p.length < 12) return 0;
  const kinds = [/[a-zæøå]/, /[A-ZÆØÅ]/, /\d/, /[^\wæøåÆØÅ]/].filter((r) => r.test(p)).length;
  return p.length >= 16 && kinds >= 3 ? 3 : p.length >= 14 || kinds >= 3 ? 2 : 1;
}
const STRENGTH = [["For kort – mindst 12 tegn", "bad"], ["OK", "warn"], ["God", "ok"], ["Stærk", "ok"]];

/** Appen starter med ejerens profil som standard. En ny bruger på en ny enhed skal ikke "være" ejeren over for AI'en. */
export function freshProfile(user) {
  const p = state.settings.profile || {};
  if (user.role === "super_admin" || !String(p.om || "").includes("Success Cleaning")) return;
  state.settings.profile = { navn: user.name || "", firma: "", om: "" };
  // Ejerens standard er byggeassistenten; en ny bruger starter med den personlige assistent
  if (state.settings.agent === "konstruktor") state.settings.agent = "personal";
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
          done(await acc.login(mail, pw));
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
    const done = (user) => {
      freshProfile(user);
      gate.classList.add("out");
      setTimeout(() => { gate.remove(); document.documentElement.classList.remove("gated"); }, 260);
      open = null;
      toast(`Velkommen${user.name ? ", " + user.name.split(" ")[0] : ""}`);
      resolve(user);
    };
    // Invitation: vælg selv adgangskode – og så er man logget ind
    const invite = async (token) => {
      gate.innerHTML = `<div class="lg-glow" aria-hidden="true"></div><div class="lg-card"><div class="lg-orb" aria-hidden="true"><i></i></div><p class="lg-sub">Åbner din invitation…</p></div>`;
      let who;
      try { who = await acc.inviteCheck(token); }
      catch (x) {
        gate.querySelector(".lg-card").innerHTML = `<div class="lg-orb" aria-hidden="true"><i></i></div><h1>Linket virker ikke</h1>
          <p class="lg-sub">${esc(x.status === 0 ? "Ingen forbindelse til serveren. Prøv igen om lidt." : x.message)}</p>
          <button class="btn lg-go" type="button" id="lgToLogin" style="width:100%">Gå til login</button>`;
        gate.querySelector("#lgToLogin").onclick = () => { history.replaceState(null, "", location.pathname + location.search); draw(); };
        return;
      }
      const first = esc((who.name || "").split(" ")[0]);
      gate.querySelector(".lg-card").innerHTML = `
        <div class="lg-orb" aria-hidden="true"><i></i></div>
        <h1>${first ? `Hej ${first}` : "Velkommen"}</h1>
        <p class="lg-sub">Du har fået din egen Jarvis. Vælg en adgangskode for at komme i gang.</p>
        <form id="lgInv" autocomplete="on" novalidate>
          <label class="lg-in">${ic("mail", 19)}<input name="email" type="email" autocomplete="username" value="${esc(who.email)}" readonly aria-label="E-mail"/></label>
          <label class="lg-in">${ic("lock", 19)}<input name="password" type="password" autocomplete="new-password" placeholder="Vælg adgangskode" aria-label="Vælg adgangskode" minlength="12" required enterkeyhint="go"/>
            <button type="button" class="lg-eye" id="lgEye" aria-label="Vis adgangskode" aria-pressed="false">${ic("eye", 19)}</button></label>
          <div class="lg-meter" aria-live="polite"><span><i></i><i></i><i></i></span><small id="lgStr">Mindst 12 tegn</small></div>
          <div class="lg-err" id="lgErr" role="alert" hidden></div>
          <button class="btn lg-go" type="submit"><span>Kom i gang</span></button>
        </form>
        <p class="lg-foot">${ic("shield", 14)}<span>Din egen Jarvis. Ejeren kan se de data, du gemmer.</span></p>`;
      const f = gate.querySelector("#lgInv"), errEl = gate.querySelector("#lgErr"), meter = gate.querySelector(".lg-meter");
      const showErr = (msg) => { errEl.textContent = msg; errEl.hidden = !msg; if (msg) { f.classList.remove("shake"); void f.offsetWidth; f.classList.add("shake"); } };
      f.password.oninput = () => {
        if (!errEl.hidden) showErr("");
        const n = strength(f.password.value);
        meter.dataset.s = f.password.value ? n : "";
        gate.querySelector("#lgStr").textContent = f.password.value ? STRENGTH[n][0] : "Mindst 12 tegn";
      };
      gate.querySelector("#lgEye").onclick = (e) => {
        const b = e.currentTarget, show = f.password.type === "password";
        f.password.type = show ? "text" : "password";
        b.innerHTML = ic(show ? "eyeoff" : "eye", 19); b.setAttribute("aria-pressed", show); f.password.focus();
      };
      f.onsubmit = async (e) => {
        e.preventDefault();
        showErr("");
        if (f.password.value.length < 12) { f.password.focus(); return showErr("Adgangskoden skal være mindst 12 tegn."); }
        const btn = f.querySelector("[type=submit]");
        btn.disabled = true; btn.classList.add("busy");
        try {
          const user = await acc.acceptInvite(token, f.password.value);
          history.replaceState(null, "", location.pathname + location.search);
          done(user);
        } catch (x) {
          if (x.code === "device_owned") { owned = x.user; history.replaceState(null, "", location.pathname + location.search); return draw("", who.email); }
          btn.disabled = false; btn.classList.remove("busy");
          showErr(x.message);
        }
      };
    };
    const token = acc.inviteFromHash();
    if (token) invite(token); else draw();
  });
  return open;
}

// Bliver man logget ud undervejs (sessionen udløber, kontoen spærres), vises login-skærmen igen.
if (typeof window !== "undefined") window.addEventListener("jarvis:loggedout", () => {
  if (needsLogin()) showLoginGate().then(() => location.reload());   // genindlæs, så alt på skærmen hører til den nye session
});

// Forny login, når appen åbnes eller hentes frem igen, så man ikke skal logge ind hver dag.
if (typeof window !== "undefined" && typeof document !== "undefined") {
  acc.keepLogin();
  document.addEventListener("visibilitychange", () => { if (!document.hidden) acc.keepLogin(); });
}
