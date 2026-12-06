// Agent-firma (mønster fra paperclip): dine egne agenter som et team med roller, mål, leder, månedsbudget og fast tjek-ind.
// Træk et kort over på et andet for at ændre hvem agenten refererer til. Lederen kan uddelegere opgaver til teamet.
import { $, $$, esc, toast } from "./core.js";
import { api, customAgents, jobs } from "./account.js";

export const TEMPLATES = [
  { name: "Direktør", icon: "👔", base_agent: "business", role: "CEO", heartbeat: "45 7 * * 1-5",
    goal: "Få Success Cleaning og byggeprojekterne til at vokse. Hold øje med tal, fordel opgaver til teamet og giv René et kort morgenoverblik.",
    instructions: "Du leder teamet. Brug team_status for at se hvem der gør hvad, og team_delegate for at give opgaver videre. Gør ikke specialisternes arbejde selv." },
  { name: "Boligjæger", icon: "🏠", base_agent: "research", role: "Analytiker", heartbeat: "15 8 * * 1",
    goal: "Find områder og boliger med gode købscases (pris under områdets m²-pris, mulighed for tilbygning) og rapportér de 3 bedste.",
    instructions: "Brug markedstal og lokalplaner. Angiv altid kilde. Gæt aldrig priser." },
  { name: "Rengøringsplanlægger", icon: "🧽", base_agent: "planning", role: "Driftsleder", heartbeat: "30 6 * * 1-5",
    goal: "Sørg for at alle rengøringsbesøg i ugen har en medarbejder, og at ingen er overbooket. Giv besked om huller.",
    instructions: "Tjek ugeplanen og opgaverne. Foreslå løsninger – flyt ikke selv aftaler uden godkendelse." },
  { name: "Bogholder", icon: "📒", base_agent: "finance", role: "Økonomi", heartbeat: "0 9 1 * *",
    goal: "Hold styr på ubetalte fakturaer, månedens omsætning og dækningsbidrag pr. kunde.",
    instructions: "Vis beregninger. Send aldrig noget og flyt aldrig penge." },
  { name: "Marketing", icon: "📣", base_agent: "marketing", role: "Marketing", heartbeat: "",
    goal: "Skaf flere faste rengøringskunder i Odense-området gennem hjemmeside, Google og opslag.", instructions: "" },
  { name: "Researcher", icon: "🔎", base_agent: "research", role: "Research", heartbeat: "", goal: "Undersøg det, teamet beder om, og svar med kilder.", instructions: "" },
];
export const BEATS = { "": "Intet fast tjek-ind", "45 7 * * 1-5": "Hverdage kl. 7.45", "30 6 * * 1-5": "Hverdage kl. 6.30", "15 8 * * 1": "Mandage kl. 8.15",
  "0 18 * * *": "Hver dag kl. 18", "0 9 1 * *": "Den 1. i måneden kl. 9" };
const STATUS = { queued: "I kø", running: "Arbejder", waiting_approval: "Venter på dig", reviewing: "Kontrol", succeeded: "Færdig", failed: "Fejlet", review_failed: "Kontrol fejlet", cancelled: "Annulleret", timed_out: "Tidsgrænse" };

let host = null, data = null, editing = null;

export async function renderTeam(mount) {
  host = mount;
  host.innerHTML = `<div class="muted">Henter teamet…</div>`;
  try { data = await api("/api/team"); } catch (e) { host.innerHTML = `<div class="warnbox">${esc(e.message)}</div>`; return; }
  draw();
}

function card(m) {
  const b = m.budget || {}, j = m.jobs || {};
  const busy = (j.running || 0) + (j.queued || 0), wait = j.waiting_approval || 0;
  return `<div class="tm-node"><article class="tm-card ${busy ? "busy" : ""} ${wait ? "wait" : ""}" draggable="true" data-id="${m.id}" tabindex="0" aria-label="${esc(m.name)}, ${esc(m.role || "agent")}">
      <header><span class="tm-ic" aria-hidden="true">${esc(m.icon || "🤖")}</span><div><b>${esc(m.name)}</b><small>${esc(m.role || m.base_agent)}</small></div>
        <span class="tm-dot" title="${busy ? "Arbejder" : wait ? "Venter på dig" : "Klar"}"></span></header>
      ${m.goal ? `<p class="tm-goal">${esc(m.goal)}</p>` : ""}
      <div class="tm-stats">${Object.entries(j).map(([k, v]) => `<span>${esc(STATUS[k] || k)} ${v}</span>`).join("") || "<span>Ingen opgaver denne måned</span>"}</div>
      ${b.budget_dkk ? `<div class="tm-budget ${b.stop ? "stop" : b.pct > 80 ? "hi" : ""}" title="Brugt ${b.spent_dkk} af ${b.budget_dkk} kr"><i style="width:${Math.min(100, b.pct || 0)}%"></i></div>
        <small class="muted">${String(b.spent_dkk).replace(".", ",")} af ${b.budget_dkk} kr denne måned${b.stop ? " – budget brugt, agenten holder pause" : ""}</small>` : ""}
      ${m.heartbeat ? `<small class="muted">Tjek-ind: ${esc(BEATS[m.heartbeat] || m.heartbeat)}</small>` : ""}
      ${m.last ? `<small class="tm-last">Seneste: ${esc((STATUS[m.last.status] || m.last.status))} – ${esc((m.last.result || m.last.goal || "").slice(0, 110))}</small>` : ""}
      <div class="row tm-acts"><button class="btn sm" data-task="${m.id}" type="button">Giv opgave</button><button class="btn ghost sm" data-edit="${m.id}" type="button">Redigér</button></div>
    </article>${m.team?.length ? `<div class="tm-children">${m.team.map(card).join("")}</div>` : ""}</div>`;
}

function draw() {
  const members = data.members || [];
  host.innerHTML = `<div class="card"><h3 style="margin-top:0">Dit agent-team</h3>
      <p class="muted" style="font-size:12.5px">Hver agent har en rolle, et mål og evt. et månedsbudget og et fast tjek-ind. Træk et kort over på et andet for at ændre hvem den refererer til. Lederen kan give opgaver videre til teamet, og serveren kører dem.</p>
      <div class="tm-tpl">${TEMPLATES.filter((t) => !members.some((m) => m.name === t.name)).map((t, i) => `<button class="starter" data-tpl="${TEMPLATES.indexOf(t)}" type="button">${t.icon} ${esc(t.name)}</button>`).join("")}
        <button class="starter" data-tpl="-1" type="button">＋ Egen agent</button></div></div>
    <div id="tmForm"></div>
    <div class="tm-root" data-root="1">${members.length ? `<div class="tm-dropzone" data-id="">Slip her for at gøre agenten til øverste leder</div>${data.tree.map(card).join("")}` : `<p class="muted">Ingen agenter endnu – vælg en skabelon ovenfor.</p>`}</div>`;
  $$("[data-tpl]", host).forEach((b) => b.onclick = () => form(+b.dataset.tpl >= 0 ? { ...TEMPLATES[+b.dataset.tpl] } : { name: "", base_agent: "personal", role: "", goal: "", heartbeat: "" }));
  $$("[data-edit]", host).forEach((b) => b.onclick = () => form(members.find((m) => m.id === +b.dataset.edit)));
  $$("[data-task]", host).forEach((b) => b.onclick = () => giveTask(members.find((m) => m.id === +b.dataset.task)));
  // Træk og slip: skift leder
  let dragId = null;
  $$(".tm-card", host).forEach((el) => {
    el.addEventListener("dragstart", (e) => { dragId = +el.dataset.id; e.dataTransfer.effectAllowed = "move"; el.classList.add("dragging"); });
    el.addEventListener("dragend", () => { el.classList.remove("dragging"); $$(".drop-on", host).forEach((x) => x.classList.remove("drop-on")); });
  });
  $$(".tm-card, .tm-dropzone", host).forEach((el) => {
    el.addEventListener("dragover", (e) => { e.preventDefault(); el.classList.add("drop-on"); });
    el.addEventListener("dragleave", () => el.classList.remove("drop-on"));
    el.addEventListener("drop", async (e) => {
      e.preventDefault(); el.classList.remove("drop-on");
      const boss = el.dataset.id ? +el.dataset.id : null;
      if (dragId == null || boss === dragId) return;
      if (boss && isBelow(boss, dragId, members)) return toast("En agent kan ikke referere til sin egen medarbejder");
      const m = members.find((x) => x.id === dragId);
      try { await customAgents.update(m.id, { ...pick(m), reports_to: boss }); toast(boss ? `${m.name} refererer nu til ${members.find((x) => x.id === boss).name}` : `${m.name} er nu øverst`); renderTeam(host); }
      catch (err) { toast(err.message); }
    });
  });
}

/** Er "id" medarbejder (direkte eller indirekte) under "boss"? Ren funktion. */
export function isBelow(id, boss, members) {
  let cur = members.find((m) => m.id === id), guard = 0;
  while (cur && cur.reports_to != null && guard++ < 50) { if (cur.reports_to === boss) return true; cur = members.find((m) => m.id === cur.reports_to); }
  return false;
}
const pick = (m) => ({ name: m.name, base_agent: m.base_agent, instructions: m.instructions || "", mode: m.mode || "", icon: m.icon || "",
  role: m.role || "", goal: m.goal || "", reports_to: m.reports_to ?? null, budget_dkk: +m.budget_dkk || 0, heartbeat: m.heartbeat || "",
  department: m.department || "", autonomy: m.autonomy || "assist", proactive: m.proactive !== false && m.proactive !== "false" });

function form(m) {
  editing = m;
  const members = data.members || [];
  const bases = ["personal", "planning", "research", "business", "marketing", "finance", "document", "computer", "executive", "sales", "support",
    "bookkeeping", "hr", "operations", "procurement", "legal", "it", "data", "secretary", "developer"];
  $("#tmForm").innerHTML = `<form class="card tm-edit" id="tmEdit"><h3 style="margin-top:0">${m.id ? "Redigér" : "Ny"} agent</h3>
    <div class="grid2">
      <label>Navn<input name="name" value="${esc(m.name || "")}" required maxlength="60"/></label>
      <label>Ikon<input name="icon" value="${esc(m.icon || "")}" maxlength="4"/></label>
      <label>Rolle<input name="role" value="${esc(m.role || "")}" maxlength="80" placeholder="fx Driftsleder"/></label>
      <label>Grundagent<select name="base_agent">${bases.map((b) => `<option ${b === m.base_agent ? "selected" : ""}>${b}</option>`).join("")}</select></label>
      <label>Refererer til<select name="reports_to"><option value="">Ingen (øverst)</option>${members.filter((x) => x.id !== m.id && !(m.id && isBelow(x.id, m.id, members))).map((x) => `<option value="${x.id}" ${x.id === m.reports_to ? "selected" : ""}>${esc(x.name)}</option>`).join("")}</select></label>
      <label>Månedsbudget (kr, 0 = intet loft)<input name="budget_dkk" type="number" min="0" step="1" value="${+m.budget_dkk || 0}"/></label>
      <label>Autonomi<select name="autonomy">${[["suggest", "Foreslår kun"], ["assist", "Assisteret"], ["auto", "Autonom"]].map(([k, v]) => `<option value="${k}" ${k === (m.autonomy || "assist") ? "selected" : ""}>${v}</option>`).join("")}</select></label>
      <label>Proaktiv<select name="proactive"><option value="true">Ja – vågner selv af signaler</option><option value="false" ${m.proactive === false ? "selected" : ""}>Nej – kun tjek-ind og opgaver</option></select></label>
      <label>Fast tjek-ind<select name="heartbeat">${Object.entries(BEATS).map(([k, v]) => `<option value="${k}" ${k === (m.heartbeat || "") ? "selected" : ""}>${v}</option>`).join("")}</select></label>
    </div>
    <label>Mål<textarea name="goal" rows="2" maxlength="2000">${esc(m.goal || "")}</textarea></label>
    <label>Faste instrukser<textarea name="instructions" rows="2" maxlength="6000">${esc(m.instructions || "")}</textarea></label>
    <div class="row" style="gap:6px;margin-top:8px"><button class="btn" type="submit">Gem</button><button class="btn ghost" type="button" id="tmCancel">Annullér</button>
      ${m.id ? `<button class="btn ghost" type="button" id="tmDel">Slet agent</button>` : ""}</div>
    <p class="muted" style="font-size:12px">Fast tjek-ind kører som en rutine på serveren. Kun én gang i døgnet, indtil serverens hjerteslag er sat op (CRON_SECRET).</p></form>`;
  $("#tmForm").scrollIntoView({ behavior: "smooth", block: "nearest" });
  $("#tmCancel").onclick = () => { $("#tmForm").innerHTML = ""; };
  $("#tmDel")?.addEventListener("click", async () => { if (!confirm(`Slet ${m.name}? Medarbejderne rykker op til næste leder.`)) return; try { await customAgents.remove(m.id); renderTeam(host); } catch (e) { toast(e.message); } });
  $("#tmEdit").onsubmit = async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const body = { ...pick({ ...m, ...Object.fromEntries(fd) }), reports_to: fd.get("reports_to") ? +fd.get("reports_to") : null, budget_dkk: +fd.get("budget_dkk") || 0 };
    try { m.id ? await customAgents.update(m.id, body) : await customAgents.create(body); toast("Gemt"); renderTeam(host); } catch (err) { toast(err.message); }
  };
}

async function giveTask(m) {
  const goal = prompt(`Hvad skal ${m.name} gøre?`);
  if (!goal?.trim()) return;
  try {
    const j = await jobs.create(goal.trim(), m.base_agent, false, m.id);
    jobs.run(j.id).catch(() => {});            // kører på serveren – siden opdateres
    toast(`${m.name} er gået i gang`);
    setTimeout(() => host?.isConnected && renderTeam(host), 1500);
  } catch (e) { toast(e.message); }
}
