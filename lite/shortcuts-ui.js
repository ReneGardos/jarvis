// Genveje: egne udløsersætninger der kører flere lynkommandoer, og genveje Jarvis selv har lært.
import { $, esc, save, state, toast, uid } from "./core.js";
import { norm, parse, runShortcut } from "./commands.js";

export const EXAMPLES = [
  { trigger: "Fokus-tilstand", steps: ["åbn opgaver", "timer 25 min"] },
  { trigger: "Start dagen", steps: ["hvad skal jeg i dag", "åbn hjem"] },
];

/** Tjekker trinene: hver linje skal være en lynkommando (ingen AI, ingen genveje i genveje). */
export function validateSteps(lines) {
  const steps = [], errors = [];
  for (const l of lines.map((x) => x.trim()).filter(Boolean)) {
    const c = parse(l, { shortcuts: [] });
    if (!c || c.type === "shortcut") errors.push(l); else steps.push({ cmd: l });
  }
  return { steps, errors };
}

export function renderShortcuts(host, { go }) {
  const list = state.settings.shortcuts || [];
  const own = list.filter((x) => !x.learned), learned = list.filter((x) => x.learned);
  const row = (x) => `<div class="item"><div class="body"><b>${esc(x.title || x.trigger)}</b>
      <div class="sub">Sig eller skriv: “${esc(x.trigger)}”${x.uses ? ` · brugt ${x.uses} gang${x.uses === 1 ? "" : "e"}` : ""}</div>
      <div class="sub">${(x.steps || []).map((s) => esc(s.cmd || s.tool.replace(/_/g, " ") + (s.args?.title ? `: ${s.args.title}` : s.args?.content ? `: ${s.args.content}` : ""))).join(" → ")}</div></div>
      <button class="btn sub sm" data-run="${x.id}">Kør</button><button class="x" data-del="${x.id}" aria-label="Slet genvej">✕</button></div>`;
  host.innerHTML = `
    <h2>Genveje</h2>
    <p class="muted">Lynkommandoer udføres med det samme uden AI: “åbn opgaver”, “ny opgave ring til revisor i morgen kl. 9”,
      “husk at …”, “færdig med …”, “timer 10 min”, “hvad skal jeg i dag”. En genvej samler flere af dem under én sætning.</p>
    <form class="card" id="scForm">
      <label>Udløsersætning<input name="trigger" required maxlength="60" placeholder="fx Fokus-tilstand"></label>
      <label>Trin – én lynkommando pr. linje<textarea name="steps" rows="4" required placeholder="åbn opgaver&#10;timer 25 min"></textarea></label>
      <div class="row" style="margin-top:8px"><button class="btn" type="submit">Gem genvej</button>
        <span class="muted" style="font-size:12px">Eksempler: ${EXAMPLES.map((e, i) => `<button type="button" class="linkbtn" data-ex="${i}">${esc(e.trigger)}</button>`).join(" · ")}</span></div>
      <div id="scErr" class="bad-t" role="alert"></div>
    </form>
    <h3>Dine genveje</h3>
    <div class="card" style="padding:4px 16px">${own.map(row).join("") || `<div class="empty">Ingen endnu.</div>`}</div>
    <h3>Lært af Jarvis</h3>
    <p class="muted" style="font-size:13px">Når Jarvis Manager har løst en opgave helt, og alle trin var sikre handlinger på enheden, huskes trinene. Samme forespørgsel igen udføres uden AI.</p>
    <div class="card" style="padding:4px 16px">${learned.map(row).join("") || `<div class="empty">Ingen endnu.</div>`}</div>`;
  const f = $("#scForm");
  host.querySelectorAll("[data-ex]").forEach((b) => (b.onclick = () => { const e = EXAMPLES[+b.dataset.ex]; f.trigger.value = e.trigger; f.steps.value = e.steps.join("\n"); }));
  f.onsubmit = (e) => {
    e.preventDefault();
    const trigger = f.trigger.value.trim();
    const { steps, errors } = validateSteps(f.steps.value.split("\n"));
    if (errors.length) { $("#scErr").textContent = `Ikke en lynkommando: ${errors.join(", ")}`; return; }
    if (!steps.length) { $("#scErr").textContent = "Tilføj mindst ét trin."; return; }
    if (parse(trigger, { shortcuts: [] })) { $("#scErr").textContent = "Udløseren er allerede en lynkommando – vælg en anden sætning."; return; }
    const lst = (state.settings.shortcuts ||= []);
    const i = lst.findIndex((x) => x.trigger === norm(trigger));
    const sc = { id: i >= 0 ? lst[i].id : uid(), trigger: norm(trigger), title: trigger, steps, learned: false, uses: 0, createdAt: Date.now() };
    if (i >= 0) lst[i] = sc; else lst.push(sc);
    save("settings"); toast("Genvej gemt"); renderShortcuts(host, { go });
  };
  host.querySelectorAll("[data-del]").forEach((b) => (b.onclick = () => {
    state.settings.shortcuts = (state.settings.shortcuts || []).filter((x) => x.id !== b.dataset.del);
    save("settings"); renderShortcuts(host, { go });
  }));
  host.querySelectorAll("[data-run]").forEach((b) => (b.onclick = async () => {
    const sc = (state.settings.shortcuts || []).find((x) => x.id === b.dataset.run);
    const { commandDeps } = await import("./app.js");
    const r = await runShortcut(sc, commandDeps());
    toast(r.reply, 6000);
    if (host.isConnected && document.querySelector("#scForm")) renderShortcuts(host, { go });
  }));
}
