// Agent-firma (mønster fra paperclip): dine egne agenter som et team med roller, mål, leder, månedsbudget og fast tjek-ind.
// Tre visninger: Organisation (træk et kort over på et andet for at skifte leder), Opgavetavle (kanban – træk en opgave
// i kø over på en agent for at flytte den) og Aktivitet. Klik på en agent for nøgletal, opgaver med fuldt forløb og "Tjek ind nu".
import { $, $$, esc, toast } from "./core.js";
import { api, customAgents, jobs, JOB_STATUS } from "./account.js";
import { loadJobDetail } from "./agents-ui.js";
import { setAgentBadge } from "./dashboard.js";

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

/** Kolonnerne på opgavetavlen og hvilke statusser de samler. */
export const COLUMNS = [
  { key: "queued", title: "I kø", statuses: ["queued"] },
  { key: "working", title: "Arbejder", statuses: ["running", "retrying", "reviewing"] },
  { key: "waiting", title: "Venter på dig", statuses: ["waiting_approval"] },
  { key: "done", title: "Færdig", statuses: ["succeeded"] },
  { key: "failed", title: "Fejlet eller stoppet", statuses: ["failed", "review_failed", "timed_out", "cancelled"] },
];
/** Fordel opgaver på tavlens kolonner (nyeste først, som serveren sender dem). Ren funktion. */
export function boardColumns(board = []) {
  const out = Object.fromEntries(COLUMNS.map((c) => [c.key, []]));
  for (const j of board) { const c = COLUMNS.find((x) => x.statuses.includes(j.status)); if (c) out[c.key].push(j); }
  return out;
}
/** Sekunder → "45 sek", "3 min", "1 t 20 min". Ren funktion. */
export function fmtDuration(s) {
  if (s == null || !isFinite(s)) return "–";
  s = Math.round(s);
  if (s < 60) return `${s} sek`;
  if (s < 3600) return `${Math.round(s / 60)} min`;
  const h = Math.floor(s / 3600), m = Math.round((s % 3600) / 60);
  return m ? `${h} t ${m} min` : `${h} t`;
}
/** Relativ tid på dansk ("lige nu", "for 5 min siden", "i går"). Ren funktion. */
export function relTime(iso, now = Date.now()) {
  const t = Date.parse(iso || ""); if (!t) return "";
  const d = Math.max(0, (now - t) / 1000);
  if (d < 60) return "lige nu";
  if (d < 3600) return `for ${Math.round(d / 60)} min siden`;
  if (d < 86400) return `for ${Math.round(d / 3600)} t siden`;
  if (d < 172800) return "i går";
  return new Date(t).toLocaleDateString("da-DK", { day: "numeric", month: "short" });
}
/** Samme mål som serverens faste tjek-ind, så "Tjek ind nu" gør præcis det samme som rutinen. Ren funktion. */
export function heartbeatGoal(m) {
  return `Tjek-ind som ${m.role || m.name}. Dit mål: ${m.goal || "(intet mål sat)"}\nSe på hvad der er sket siden sidst, gør det vigtigste næste skridt, og skriv kort hvad du gjorde og hvad du foreslår.`;
}
const pct = (r) => (r == null ? "–" : `${Math.round(r * 100)} %`);
const kr = (n) => String(Math.round((+n || 0) * 100) / 100).replace(".", ",");
const status = (s) => JOB_STATUS[s] || [s, ""];

let host = null, data = null, view = "org", sel = null, openJob = null, poll = null;

export async function renderTeam(mount) {
  host = mount;
  if (!data) host.innerHTML = `<div class="muted">Henter teamet…</div>`;
  try { data = await api("/api/team"); }
  catch (e) { host.innerHTML = `<div class="warnbox">${esc(e.message)}</div>`; return; }
  if (sel && !data.members.some((m) => m.id === sel)) sel = null;
  draw();
  schedule();
}

/** Opdatér af sig selv mens noget arbejder – men ikke mens du skriver i en formular eller har en opgave åben. */
function schedule() {
  clearTimeout(poll);
  if (!(data?.totals?.active > 0)) return;
  poll = setTimeout(() => {
    if (!host?.isConnected) return;
    const typing = host.contains(document.activeElement) && /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName);
    if (typing || openJob || $("#tmEdit", host)) return schedule();
    renderTeam(host);
  }, 5000);
}

function draw() {
  const members = data.members || [], t = data.totals || {};
  setAgentBadge(t.waiting || 0);
  host.innerHTML = `
    <div class="tm-kpis" role="list">
      <div role="listitem"><b>${t.agents ?? members.length}</b><small>agenter</small></div>
      <div role="listitem" class="${t.active ? "on" : ""}"><b>${t.active || 0}</b><small>i gang</small></div>
      <div role="listitem" class="${t.waiting ? "warn" : ""}"><b>${t.waiting || 0}</b><small>venter på dig</small></div>
      <div role="listitem"><b>${t.done || 0}</b><small>løst denne måned</small></div>
      <div role="listitem"><b>${kr(t.spent_dkk)} kr</b><small>brugt denne måned</small></div>
    </div>
    <div class="row tm-bar">
      <div class="segment" role="tablist" aria-label="Teamvisning">
        ${[["org", "Organisation"], ["board", "Opgavetavle"], ["feed", "Aktivitet"]].map(([k, v]) => `<button type="button" role="tab" aria-selected="${view === k}" data-view="${k}" class="${view === k ? "on" : ""}">${v}${k === "board" && t.waiting ? ` <span class="badge warn">${t.waiting}</span>` : ""}</button>`).join("")}
      </div>
      <button class="btn ghost sm" type="button" id="tmReload" title="Hent igen">Opdatér</button>
    </div>
    <div id="tmForm"></div>
    <div id="tmMain"></div>
    <div id="tmPanel"></div>`;
  $$("[data-view]", host).forEach((b) => (b.onclick = () => { view = b.dataset.view; openJob = null; draw(); }));
  $("#tmReload", host).onclick = () => renderTeam(host);
  if (view === "board") drawBoard(); else if (view === "feed") drawFeed(); else drawOrg();
  if (sel) drawPanel(members.find((m) => m.id === sel));
}

// ---------------- Organisation ----------------
function card(m) {
  const b = m.budget || {}, s = m.stats || {};
  const busy = (s.active || 0) - (s.waiting || 0), wait = s.waiting || 0;
  return `<div class="tm-node"><article class="tm-card ${busy > 0 ? "busy" : ""} ${wait ? "wait" : ""} ${sel === m.id ? "sel" : ""}" draggable="true" data-id="${m.id}" tabindex="0" aria-label="${esc(m.name)}, ${esc(m.role || "agent")}">
      <header><span class="tm-ic" aria-hidden="true">${esc(m.icon || "🤖")}</span><div><b>${esc(m.name)}</b><small>${esc(m.role || m.base_agent)}</small></div>
        <span class="tm-dot" title="${wait ? "Venter på dig" : busy > 0 ? "Arbejder" : "Klar"}"></span></header>
      ${m.goal ? `<p class="tm-goal">${esc(m.goal)}</p>` : ""}
      <div class="tm-stats"><span>${s.done || 0} løst</span><span>${pct(s.success_rate)} succes</span>${s.active ? `<span class="acc-t">${s.active} i gang</span>` : ""}${wait ? `<span class="warn-t">${wait} venter</span>` : ""}</div>
      ${b.budget_dkk ? `<div class="tm-budget ${b.stop ? "stop" : b.pct > 80 ? "hi" : ""}" title="Brugt ${kr(b.spent_dkk)} af ${b.budget_dkk} kr"><i style="width:${Math.min(100, b.pct || 0)}%"></i></div>` : ""}
      ${m.last ? `<small class="tm-last">Seneste: ${esc(status(m.last.status)[0])} – ${esc((m.last.result || m.last.goal || "").slice(0, 90))}</small>` : ""}
      <div class="row tm-acts"><button class="btn sm" data-open-m="${m.id}" type="button">Åbn</button><button class="btn ghost sm" data-edit="${m.id}" type="button">Redigér</button></div>
    </article>${m.team?.length ? `<div class="tm-children">${m.team.map(card).join("")}</div>` : ""}</div>`;
}

function drawOrg() {
  const members = data.members || [];
  const free = TEMPLATES.filter((t) => !members.some((m) => m.name === t.name));
  $("#tmMain", host).innerHTML = `
    <div class="tm-tpl" aria-label="Tilføj agent">${free.map((t) => `<button class="starter" data-tpl="${TEMPLATES.indexOf(t)}" type="button">${t.icon} ${esc(t.name)}</button>`).join("")}
      <button class="starter" data-tpl="-1" type="button">＋ Egen agent</button></div>
    <div class="tm-root">${members.length
      ? `<div class="tm-dropzone" data-id="">Slip her for at gøre agenten til øverste leder</div>${data.tree.map(card).join("")}`
      : `<div class="card"><p>Teamet er tomt. Vælg en skabelon ovenfor – fx en Direktør, der fordeler opgaver til resten.</p></div>`}</div>
    ${members.length ? `<p class="muted tm-hint">Træk et kort over på et andet for at skifte leder. Lederen kan selv give opgaver videre til sine medarbejdere.</p>` : ""}`;
  $$("[data-tpl]", host).forEach((b) => (b.onclick = () => form(+b.dataset.tpl >= 0 ? { ...TEMPLATES[+b.dataset.tpl] } : { name: "", base_agent: "personal", role: "", goal: "", heartbeat: "" })));
  wireMemberButtons();
  let dragId = null;
  $$(".tm-card", host).forEach((el) => {
    el.addEventListener("dragstart", (e) => { dragId = +el.dataset.id; e.dataTransfer.effectAllowed = "move"; el.classList.add("dragging"); });
    el.addEventListener("dragend", () => { el.classList.remove("dragging"); $$(".drop-on", host).forEach((x) => x.classList.remove("drop-on")); });
    el.addEventListener("keydown", (e) => { if (e.key === "Enter" && e.target === el) select(+el.dataset.id); });
  });
  $$(".tm-card, .tm-dropzone", host).forEach((el) => {
    el.addEventListener("dragover", (e) => { if (dragId == null) return; e.preventDefault(); el.classList.add("drop-on"); });
    el.addEventListener("dragleave", () => el.classList.remove("drop-on"));
    el.addEventListener("drop", async (e) => {
      e.preventDefault(); el.classList.remove("drop-on");
      const boss = el.dataset.id ? +el.dataset.id : null, id = dragId; dragId = null;
      if (id == null || boss === id) return;
      if (boss && isBelow(boss, id, members)) return toast("En agent kan ikke referere til sin egen medarbejder");
      const m = members.find((x) => x.id === id);
      try { await customAgents.update(m.id, { ...pick(m), reports_to: boss }); toast(boss ? `${m.name} refererer nu til ${members.find((x) => x.id === boss).name}` : `${m.name} er nu øverst`); renderTeam(host); }
      catch (err) { toast(err.message); }
    });
  });
}

function wireMemberButtons() {
  const members = data.members || [];
  $$("[data-edit]", host).forEach((b) => (b.onclick = (e) => { e.stopPropagation(); form(members.find((m) => m.id === +b.dataset.edit)); }));
  $$("[data-open-m]", host).forEach((b) => (b.onclick = (e) => { e.stopPropagation(); select(+b.dataset.openM); }));
}
function select(id) { sel = sel === id ? null : id; openJob = null; draw(); if (sel) $("#tmPanel", host)?.scrollIntoView({ behavior: "smooth", block: "nearest" }); }

/** Er "id" medarbejder (direkte eller indirekte) under "boss"? Ren funktion. */
export function isBelow(id, boss, members) {
  let cur = members.find((m) => m.id === id), guard = 0;
  while (cur && cur.reports_to != null && guard++ < 50) { if (cur.reports_to === boss) return true; cur = members.find((m) => m.id === cur.reports_to); }
  return false;
}
const pick = (m) => ({ name: m.name, base_agent: m.base_agent, instructions: m.instructions || "", mode: m.mode || "", icon: m.icon || "",
  role: m.role || "", goal: m.goal || "", reports_to: m.reports_to ?? null, budget_dkk: +m.budget_dkk || 0, heartbeat: m.heartbeat || "",
  department: m.department || "", autonomy: m.autonomy || "assist", proactive: m.proactive !== false && m.proactive !== "false" });

// ---------------- Opgavetavle ----------------
function boardCard(j) {
  const [t, c] = status(j.status);
  const m = (data.members || []).find((x) => x.id === j.custom_agent_id);
  return `<article class="tb-card ${openJob === j.id ? "open" : ""}" data-job="${j.id}" ${j.status === "queued" ? `draggable="true"` : ""} tabindex="0">
    <div class="tb-top"><span class="tb-who">${esc(m?.icon || "🤖")} ${esc(j.member || m?.name || "")}</span><span class="badge ${c}">${esc(t)}</span></div>
    <p>${esc(j.goal.slice(0, 140))}</p>
    <small class="muted">#${j.id} · ${esc(relTime(j.finished_at || j.started_at || j.created_at))}${j.pending_approvals?.length ? ` · ${j.pending_approvals.length} til godkendelse` : ""}</small>
  </article>`;
}

function drawBoard() {
  const cols = boardColumns(data.board || []), members = data.members || [];
  $("#tmMain", host).innerHTML = `
    ${members.length ? `<div class="tb-drop-row" aria-label="Flyt en opgave i kø til en anden agent">${members.map((m) => `<div class="tb-member" data-to="${m.id}" title="Slip en opgave i kø her">${esc(m.icon || "🤖")} ${esc(m.name)}</div>`).join("")}</div>` : ""}
    <div class="tb-board">${COLUMNS.map((c) => `<section class="tb-col tb-${c.key}" aria-label="${c.title}">
      <h4>${c.title} <span class="muted">${cols[c.key].length}</span></h4>
      ${cols[c.key].slice(0, c.key === "done" || c.key === "failed" ? 12 : 40).map(boardCard).join("") || `<div class="tb-empty">–</div>`}
    </section>`).join("")}</div>
    <div id="tbDetail"></div>
    ${(data.board || []).length ? `<p class="muted tm-hint">Klik på en opgave for hele forløbet. Træk en opgave fra "I kø" over på en agent ovenfor for at flytte den.</p>` : `<div class="card"><p>Ingen teamopgaver endnu. Åbn en agent under Organisation og giv den en opgave.</p></div>`}`;
  $$(".tb-card", host).forEach((el) => {
    const open = () => showJob(+el.dataset.job, $("#tbDetail", host));
    el.onclick = open; el.onkeydown = (e) => { if (e.key === "Enter") open(); };
    el.addEventListener("dragstart", (e) => { e.dataTransfer.setData("text/plain", el.dataset.job); e.dataTransfer.effectAllowed = "move"; el.classList.add("dragging"); host.classList.add("tb-dragging"); });
    el.addEventListener("dragend", () => { el.classList.remove("dragging"); host.classList.remove("tb-dragging"); });
  });
  $$(".tb-member", host).forEach((el) => {
    el.addEventListener("dragover", (e) => { e.preventDefault(); el.classList.add("drop-on"); });
    el.addEventListener("dragleave", () => el.classList.remove("drop-on"));
    el.addEventListener("drop", async (e) => {
      e.preventDefault(); el.classList.remove("drop-on");
      const jid = +e.dataTransfer.getData("text/plain"), to = +el.dataset.to;
      const j = (data.board || []).find((x) => x.id === jid);
      if (!j || j.custom_agent_id === to) return;
      try { await jobs.assign(jid, to); toast(`Opgave #${jid} flyttet til ${members.find((m) => m.id === to)?.name}`); renderTeam(host); }
      catch (err) { toast(err.message); }
    });
  });
}

async function showJob(id, el) {
  if (!el) return;
  if (openJob === id) { openJob = null; el.innerHTML = ""; $$(".tb-card.open, .tm-job.open", host).forEach((x) => x.classList.remove("open")); schedule(); return; }
  openJob = id;
  $$(".tb-card, .tm-job", host).forEach((x) => x.classList.toggle("open", +x.dataset.job === id));
  el.innerHTML = `<div class="card job-detail"><div class="row" style="justify-content:space-between"><b>Opgave #${id}</b><button class="btn ghost sm" type="button" data-close>Luk</button></div><div class="jd-body"><div class="muted">Henter…</div></div></div>`;
  el.querySelector("[data-close]").onclick = () => showJob(id, el);
  el.scrollIntoView({ behavior: "smooth", block: "nearest" });
  await loadJobDetail(el.querySelector(".jd-body"), id, { onChange: () => refreshSoon() });
}
let refreshT = 0;
function refreshSoon() { clearTimeout(refreshT); refreshT = setTimeout(async () => { try { data = await api("/api/team"); setAgentBadge(data.totals?.waiting || 0); } catch {} }, 600); }

// ---------------- Aktivitet ----------------
const ACT_ICON = { succeeded: "✓", failed: "✕", review_failed: "✕", timed_out: "⏱", cancelled: "–", waiting_approval: "!", running: "▸", queued: "＋", reviewing: "◎", retrying: "↻" };
function drawFeed() {
  const items = data.activity || [];
  $("#tmMain", host).innerHTML = items.length ? `<ol class="tm-feed">${items.map((a) => `
    <li class="tm-ev ${status(a.to)[1]}"><span class="tm-ev-ic" aria-hidden="true">${ACT_ICON[a.to] || "•"}</span>
      <div><div><b>${esc(a.member || "Agent")}</b> ${esc(a.note || status(a.to)[0])}</div>
        <button class="linkrow" type="button" data-feed-job="${a.job}"><span>#${a.job} ${esc(a.goal)}</span></button></div>
      <small class="muted">${esc(relTime(a.at))}</small></li>`).join("")}</ol><div id="tfDetail"></div>`
    : `<div class="card"><p>Ingen aktivitet endnu. Når teamets agenter arbejder, kan du følge hvert skridt her.</p></div>`;
  $$("[data-feed-job]", host).forEach((b) => (b.onclick = () => showJob(+b.dataset.feedJob, $("#tfDetail", host))));
}

// ---------------- Agentpanel ----------------
async function drawPanel(m) {
  const el = $("#tmPanel", host); if (!el || !m) return;
  const s = m.stats || {}, b = m.budget || {};
  const boss = (data.members || []).find((x) => x.id === m.reports_to);
  el.innerHTML = `<section class="card tm-panel" aria-label="${esc(m.name)}">
    <header class="tm-ph"><span class="tm-ic" aria-hidden="true">${esc(m.icon || "🤖")}</span>
      <div><h3>${esc(m.name)}</h3><small class="muted">${esc(m.role || m.base_agent)}${boss ? ` · refererer til ${esc(boss.name)}` : ""}${m.team?.length ? ` · leder for ${m.team.length}` : ""}</small></div>
      <button class="btn ghost sm" type="button" data-close-p aria-label="Luk">Luk</button></header>
    ${m.goal ? `<p class="tm-goal">${esc(m.goal)}</p>` : ""}
    <div class="tm-pstats">
      <div><b>${s.total || 0}</b><small>opgaver i måneden</small></div>
      <div><b>${pct(s.success_rate)}</b><small>lykkedes</small></div>
      <div><b>${fmtDuration(s.avg_seconds)}</b><small>gns. tid</small></div>
      <div><b>${b.budget_dkk ? `${kr(b.spent_dkk)} / ${b.budget_dkk} kr` : `${kr(b.spent_dkk)} kr`}</b><small>${b.budget_dkk ? (b.stop ? "budget brugt – pause" : "budget") : "brugt, intet loft"}</small></div>
    </div>
    <p class="muted" style="font-size:12.5px;margin:6px 0">Fast tjek-ind: ${esc(BEATS[m.heartbeat || ""] || m.heartbeat)}</p>
    <form class="tm-task" id="tmTask">
      <label>Ny opgave til ${esc(m.name)}<textarea name="goal" rows="2" maxlength="8000" required placeholder="Hvad skal ${esc(m.name)} nå frem til?"></textarea></label>
      <div class="row" style="gap:6px;flex-wrap:wrap">
        <button class="btn sm" type="submit" name="how" value="run" ${b.stop ? "disabled" : ""}>Start nu</button>
        <button class="btn sub sm" type="submit" name="how" value="queue">Sæt i kø</button>
        <button class="btn ghost sm" type="button" id="tmBeat" ${b.stop ? "disabled" : ""} title="Kører det samme som det faste tjek-ind">Tjek ind nu</button>
        <button class="btn ghost sm" type="button" data-edit="${m.id}">Redigér agent</button>
      </div>
    </form>
    <h4 class="tm-sub">Opgaver</h4>
    <div class="tm-jobs" id="tmJobs"><div class="muted">Henter…</div></div>
    <div id="tmJobDetail"></div>
  </section>`;
  el.querySelector("[data-close-p]").onclick = () => { sel = null; openJob = null; draw(); };
  el.querySelector("[data-edit]").onclick = () => form(m);
  const start = async (goal, run) => {
    try {
      const j = await jobs.create(goal, m.base_agent, false, m.id);
      if (run) jobs.run(j.id).catch((e) => toast(e.message));   // kører på serveren; tavlen opdateres
      toast(run ? `${m.name} er gået i gang` : `Opgaven står i kø hos ${m.name}`);
      setTimeout(() => host?.isConnected && renderTeam(host), run ? 1200 : 300);
    } catch (e) { toast(e.message); }
  };
  $("#tmTask", el).onsubmit = (e) => {
    e.preventDefault();
    const goal = new FormData(e.target).get("goal").trim(); if (!goal) return;
    start(goal, (e.submitter?.value || "run") === "run");
  };
  $("#tmBeat", el).onclick = () => start(heartbeatGoal(m), true);
  let list = [];
  try { list = await jobs.forAgent(m.id); } catch (e) { $("#tmJobs", el).innerHTML = `<div class="warnbox">${esc(e.message)}</div>`; return; }
  if (!host.contains(el) || sel !== m.id) return;
  $("#tmJobs", el).innerHTML = list.length ? list.slice(0, 30).map((j) => {
    const [t, c] = status(j.status);
    return `<button type="button" class="tm-job ${openJob === j.id ? "open" : ""}" data-job="${j.id}"><span class="tm-job-g">#${j.id} ${esc(j.goal.slice(0, 110))}</span>
      <span class="muted">${esc(relTime(j.finished_at || j.started_at || j.created_at))}</span><span class="badge ${c}">${esc(t)}</span></button>`;
  }).join("") : `<div class="muted">Ingen opgaver endnu. Giv ${esc(m.name)} en opgave ovenfor.</div>`;
  $$(".tm-job", el).forEach((b) => (b.onclick = () => showJob(+b.dataset.job, $("#tmJobDetail", el))));
}

// ---------------- Formular ----------------
function form(m) {
  const members = data.members || [];
  const bases = ["personal", "planning", "research", "business", "marketing", "finance", "document", "computer", "executive", "sales", "support",
    "bookkeeping", "hr", "operations", "procurement", "legal", "it", "data", "secretary", "developer"];
  $("#tmForm", host).innerHTML = `<form class="card tm-edit" id="tmEdit"><h3 style="margin-top:0">${m.id ? "Redigér" : "Ny"} agent</h3>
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
  $("#tmForm", host).scrollIntoView({ behavior: "smooth", block: "nearest" });
  $("#tmCancel", host).onclick = () => { $("#tmForm", host).innerHTML = ""; schedule(); };
  $("#tmDel", host)?.addEventListener("click", async () => {
    if (!confirm(`Slet ${m.name}? Medarbejderne rykker op til næste leder.`)) return;
    try { await customAgents.remove(m.id); if (sel === m.id) sel = null; renderTeam(host); } catch (e) { toast(e.message); }
  });
  $("#tmEdit", host).onsubmit = async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const body = { ...pick({ ...m, ...Object.fromEntries(fd) }), reports_to: fd.get("reports_to") ? +fd.get("reports_to") : null, budget_dkk: +fd.get("budget_dkk") || 0 };
    try { const r = m.id ? await customAgents.update(m.id, body) : await customAgents.create(body); toast("Gemt"); if (!m.id && r?.id) sel = r.id; $("#tmForm", host).innerHTML = ""; renderTeam(host); }
    catch (err) { toast(err.message); }
  };
}
