// Velkomst ved første login: navngiv din assistent, fortæl lidt om dig selv, og få en kort rundvisning.
// Vises én gang pr. konto (preferences.onboarded på serveren) – ikke for ejeren, der har sat det hele op.
import { esc, save, serverAccess, state, toast } from "./core.js";
import * as acc from "./account.js";
import { ic } from "./icons.js";

const NAMES = ["Jarvis", "Nova", "Atlas", "Friday", "Sage", "Echo"];
const USES = ["Arbejde", "Privat", "Firma", "Byggeri", "Skole", "Træning", "Økonomi", "Skrivning"];

/** Skal velkomsten vises for denne bruger? Ren funktion. */
export const needsWelcome = (u) => !!u?.id && !!u.role && u.role !== "super_admin" && !u.preferences?.onboarded;

export async function maybeWelcome(u, { go, refreshAccess } = {}) {
  if (!needsWelcome(u)) {
    // Assistentens navn følger kontoen til nye enheder
    if (!state.settings.assistantName) {
      try {
        const a = await acc.assistant.get();
        if (a?.name && a.name !== "Jarvis") { state.settings.assistantName = a.name; refreshAccess?.(); }
        if (a && !state.settings.assistant) state.settings.assistant = (await import("./persona.js")).fromServer(a);   // personlighed m.m. fra serveren
        save("settings");
      } catch {}
    }
    return false;
  }
  if (document.getElementById("welcome")) return true;
  let assistantName = "Jarvis";
  try { assistantName = (await acc.assistant.get())?.name || "Jarvis"; } catch {}
  const first = (u.name || "").split(" ")[0];
  const data = { name: assistantName, navn: u.name || "", firma: "", om: "", uses: new Set() };
  const el = document.createElement("div");
  el.id = "welcome"; el.className = "wl"; el.setAttribute("role", "dialog"); el.setAttribute("aria-modal", "true"); el.setAttribute("aria-label", "Velkommen");
  document.body.appendChild(el);
  let step = 0;
  const dots = () => `<div class="wl-dots" aria-hidden="true">${[0, 1, 2].map((i) => `<i class="${i === step ? "on" : i < step ? "done" : ""}"></i>`).join("")}</div>`;
  const tour = [
    ["chat", "Chat", "Skriv som til en kollega. Spørg, få hjælp til tekster, planer og idéer."],
    ["mic", "Tale", "Tryk på den runde knap nederst og tal – din assistent svarer med stemme."],
    ["check", "Opgaver og minder", "Sig ”mind mig om …” eller ”husk at …”, så holder den styr på det."],
    ...(serverAccess("agents") !== false ? [["bot", "Agenter", "Giv en større opgave, så arbejder AI-agenter på den for dig."]] : []),
    ["more", "Mere", "Alt det andet ligger under Mere – også dine indstillinger."],
  ];
  const draw = () => {
    const name = esc(data.name || "Jarvis");
    el.innerHTML = `<div class="wl-card">
      <div class="wl-top">${dots()}<button type="button" class="wl-skip" id="wlSkip">Spring over</button></div>
      ${step === 0 ? `
        <div class="wl-orb" aria-hidden="true"></div>
        <h1>${first ? `Hej ${esc(first)}` : "Velkommen"}</h1>
        <p class="wl-lead">Det her er din egen personlige AI. Den husker dine samtaler og lærer dig at kende.</p>
        <label class="wl-field"><span>Hvad skal din assistent hedde?</span><input id="wlName" value="${name}" maxlength="40" autocomplete="off" enterkeyhint="next"/></label>
        <div class="wl-chips">${NAMES.map((n) => `<button type="button" class="tm-chip ${n === data.name ? "on" : ""}" data-name="${n}">${n}</button>`).join("")}</div>`
      : step === 1 ? `
        <h1>Fortæl lidt om dig</h1>
        <p class="wl-lead">Så kan ${name} tiltale dig personligt og give svar, der passer til dig. Du kan altid rette det under Mere → Indstillinger.</p>
        <label class="wl-field"><span>Dit navn</span><input id="wlNavn" value="${esc(data.navn)}" maxlength="100" autocomplete="name"/></label>
        <label class="wl-field"><span>Hvad laver du?</span><input id="wlFirma" value="${esc(data.firma)}" maxlength="160" placeholder="Fx sygeplejerske, studerende, egen virksomhed"/></label>
        <div class="wl-field"><span>Hvad vil du bruge ${name} til?</span>
          <div class="wl-chips">${USES.map((x) => `<button type="button" class="tm-chip ${data.uses.has(x) ? "on" : ""}" data-use="${x}" aria-pressed="${data.uses.has(x)}">${x}</button>`).join("")}</div></div>
        <label class="wl-field"><span>Andet, den skal vide (valgfrit)</span><textarea id="wlOm" rows="3" maxlength="1500" placeholder="Fx interesser, familie, mål …">${esc(data.om)}</textarea></label>`
      : `
        <h1>Sådan bruger du ${name}</h1>
        <div class="wl-tour">${tour.map(([i, t, d]) => `<div class="wl-tip"><span class="gl t2">${ic(i, 20)}</span><div><b>${t}</b><p>${d}</p></div></div>`).join("")}</div>`}
      <div class="wl-nav">
        ${step > 0 ? `<button type="button" class="btn ghost" id="wlBack">Tilbage</button>` : ""}
        <button type="button" class="btn" id="wlNext">${step === 2 ? "Kom i gang" : "Videre"}</button>
      </div></div>`;
    const read = () => {
      if (step === 0) data.name = (el.querySelector("#wlName").value || "").trim() || "Jarvis";
      if (step === 1) { data.navn = el.querySelector("#wlNavn").value.trim(); data.firma = el.querySelector("#wlFirma").value.trim(); data.om = el.querySelector("#wlOm").value.trim(); }
    };
    el.querySelectorAll("[data-name]").forEach((b) => (b.onclick = () => { data.name = b.dataset.name; draw(); }));
    el.querySelectorAll("[data-use]").forEach((b) => (b.onclick = () => { read(); data.uses.has(b.dataset.use) ? data.uses.delete(b.dataset.use) : data.uses.add(b.dataset.use); draw(); }));
    el.querySelector("#wlBack")?.addEventListener("click", () => { read(); step--; draw(); });
    el.querySelector("#wlNext").onclick = () => { read(); if (step < 2) { step++; draw(); } else finish(true); };
    el.querySelector("#wlSkip").onclick = () => { read(); finish(false); };
    el.querySelector("#wlName")?.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); el.querySelector("#wlNext").click(); } });
  };
  const finish = async (full) => {
    const om = [data.uses.size ? `Bruger Jarvis til: ${[...data.uses].join(", ").toLowerCase()}.` : "", data.om].filter(Boolean).join("\n");
    state.settings.assistantName = data.name || "Jarvis";
    state.settings.profile = { navn: data.navn || u.name || "", firma: data.firma, om };
    save("settings");
    el.classList.add("out");
    setTimeout(() => el.remove(), 260);
    refreshAccess?.();
    try { await Promise.all([acc.assistant.set({ name: data.name || "Jarvis" }), acc.savePrefs({ onboarded: true })]); } catch (e) { console.warn("velkomst:", e); }
    if (full) { toast(`${data.name} er klar`); go?.("chat"); }
  };
  draw();
  return true;
}
