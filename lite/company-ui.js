// Agent-HQ: sig hvad firmaet skal klare – direktøren fordeler det, afdelingerne løser det, du godkender det vigtige.
// Mønstre: paperclip (organisation, budget, bestyrelse), agencycli (agenter vågner selv), Claude-subagenter (team_ask).
import { $, $$, esc, state, toast } from "./core.js";
import { api, approvals, customAgents, isConnected, jobs, mode as modeApi, MODES } from "./account.js";
import { AUTONOMY, BY_KEY, DEPARTMENTS, groupAgents, lastLine, localSignals, sparkBars, statusLine, stepText, suggestHires, suggestions, upcoming } from "./company.js";
import { md } from "./md.js";
import { mountAgentChat, newChat, openHistory } from "./agent-chat-ui.js";

let area = (() => { try { return localStorage.getItem("jarvis_agent_area") || "chat"; } catch { return "chat"; } })();
let host = null, nav = null, data = null, tab = "tasks", timer = null, drawer = null, sheet = null, jobList = null;
const ago = (t) => { if (!t) return ""; const s = (Date.now() - new Date(t).getTime()) / 1000; return s < 60 ? "nu" : s < 3600 ? `${Math.round(s / 60)} min` : s < 86400 ? `${Math.round(s / 3600)} t` : `${Math.round(s / 86400)} d`; };
const since = (t) => { const a = ago(t); return a === "nu" ? "lige nu" : `for ${a} siden`; };
const clock = (d) => d.toLocaleString("da-DK", { weekday: d.toDateString() === new Date().toDateString() ? undefined : "short", hour: "2-digit", minute: "2-digit" });
const oneLine = (t, n = 140) => String(t || "").replace(/[*_#`>]/g, "").replace(/\s+/g, " ").trim().slice(0, n);
const SEV = { high: "Vigtigt", medium: "Snart", low: "Kan vente", info: "Info" };
const JOBST = { queued: ["I kø", "live"], running: ["Arbejder", "live"], retrying: ["Prøver igen", "live"], reviewing: ["Kontrollerer", "live"], waiting_approval: ["Venter på dig", "warn"],
  succeeded: ["Færdig", "ok"], review_failed: ["Kontrol fejlede", "bad"], failed: ["Fejlede", "bad"], timed_out: ["Tiden løb ud", "bad"], cancelled: ["Stoppet", "idle"] };
const KIND = { result: ["Resultat", "ok"], decision: ["Beslutning", "acc"], question: ["Spørgsmål", "warn"], problem: ["Problem", "bad"], note: ["Note", ""] };
const working = (j) => !j.terminal && j.status !== "waiting_approval";
const SEND = `<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M12 19V5M5.5 11.5 12 5l6.5 6.5" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const BACK = `<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

export async function renderCompany(mount, { go } = {}) {
  host = mount; nav = go;
  clearInterval(timer);
  if (!isConnected()) return offline();
  if (!data) host.innerHTML = `<div class="hq-skel"><div></div><div></div><div></div></div>`;
  try { data = await api("/api/company"); }
  catch (e) {
    if (e.status === 404) return offline("Serveren er ikke opdateret til Agent-HQ endnu.");
    host.innerHTML = `<div class="warnbox">${esc(e.message)}</div>`; return;
  }
  draw(); if (area === "firma") loadJobs();
  timer = setInterval(async () => {
    if (!host?.isConnected || !document.querySelector(".hq")) return clearInterval(timer);
    if (area === "chat" || document.hidden || host.querySelector("input:focus, textarea:focus, select:focus")) return;
    try { data = await api("/api/company"); jobList = await jobs.list(); draw(); } catch {}
  }, 15000);
}

function offline(note = "") {
  const sigs = localSignals(state);
  host.innerHTML = `<section class="hq ax"><header class="ax-head"><h2>Agenter</h2></header>
    <div class="ax-hero"><h3>${note ? esc(note) : "Dit firma, drevet af agenter"}</h3>
      <p>Log ind, så får du en agent til hver post i firmaet. De holder selv øje med fakturaer, besøg og regninger, klarer det de må, og spørger dig om resten.</p>
      ${note ? "" : `<button class="btn" id="hqLogin" type="button">Log ind</button>`}</div>
    ${sigs.length ? `<section class="ax-block"><h3 class="ax-h">Det bør tages hånd om</h3>${signalCards(sigs)}</section>` : ""}</section>`;
  $("#hqLogin", host)?.addEventListener("click", () => nav?.("account"));
  wireSignals(sigs);
}

// ---------------- hovedvisning ----------------
const agentById = (id) => data?.agents.find((a) => a.id === id);
const agentOf = (j) => agentById(j.custom_agent_id) || { name: j.agent_name || j.agent || "Agent", icon: "🤖" };
const boss = () => data?.agents.find((x) => x.department === "direktor") || data?.agents[0];

const SW = () => `<div class="ac-switch" role="tablist" aria-label="Agenter">${[["chat", "Chat", "Skriv med en agent"], ["firma", "Firma", "Virksomhedens agenter"]].map(([k, n, d]) =>
  `<button role="tab" aria-selected="${area === k}" class="${area === k ? "on" : ""}" data-area="${k}" type="button" title="${d}">${n}</button>`).join("")}</div>`;
function wireSwitch() {
  host.querySelectorAll("[data-area]").forEach((b) => b.onclick = () => { if (area === b.dataset.area) return; area = b.dataset.area; try { localStorage.setItem("jarvis_agent_area", area); } catch {} draw(); if (area === "firma") loadJobs(); });
}

function drawChat() {
  host.innerHTML = `<section class="hq ax ac-wrap"><h2 class="visually-hidden">Agenter</h2>
    <header class="ax-head">${SW()}<div class="ac-tools"><button class="iconbtn" id="acHist" type="button" aria-label="Tidligere samtaler" title="Tidligere samtaler"><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M4 12a8 8 0 1 0 2.4-5.7M4 4v4h4M12 8v4l3 2" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg></button>
      <button class="iconbtn" id="acNew" type="button" aria-label="Ny samtale" title="Ny samtale"><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M12 20h8M16.5 3.5a2.1 2.1 0 1 1 3 3L7 19l-4 1 1-4Z" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg></button></div></header>
    <div id="acMount"></div></section>`;
  wireSwitch();
  host.querySelector("#acHist").onclick = openHistory;
  host.querySelector("#acNew").onclick = newChat;
  mountAgentChat(host.querySelector("#acMount"), { agents: data?.agents || [] });
}

function draw() {
  const d = data;
  if (area === "chat") return drawChat();
  if (!d.agents.length) return drawEmpty(d);
  const busy = d.kpi?.busy || 0, wait = d.approvals.length;
  const pill = wait ? `<button class="ax-pill warn" id="axWait" type="button"><i></i>${wait} venter på dig</button>` : busy ? `<span class="ax-pill live"><i></i>${busy} arbejder</span>` : `<span class="ax-pill"><i></i>${d.agents.length} agenter klar</span>`;
  const keep = host.querySelector("#hqCmdIn")?.value || "";
  host.innerHTML = `<section class="hq ax">
    <h2 class="visually-hidden">Agenter – firmaet</h2>
    <header class="ax-head">${SW()}<div class="ac-tools">${pill}<button class="iconbtn ax-gear" id="hqSet" type="button" aria-label="Indstillinger">⚙︎</button></div></header>
    <div class="ax-tabs" role="tablist">${[["tasks", "Opgaver"], ["team", "Team"], ["board", "Tavle"]].map(([k, n]) =>
      `<button role="tab" aria-selected="${tab === k}" class="${tab === k ? "on" : ""}" data-tab2="${k}" type="button">${n}</button>`).join("")}</div>
    <div class="hq-body">${tab === "tasks" && wait ? `<section class="ax-appr" id="axAppr" aria-label="Venter på dit ja">${d.approvals.slice(0, 5).map(apprItem).join("")}</section>` : ""}${tab === "team" ? teamHtml(d) : tab === "board" ? boardHtml(d) : tasksHtml(d)}</div>
    ${composer(keep)}
  </section>`;
  wire();
}

function composer(val = "") {
  const b = boss(), others = data.agents.filter((a) => a !== b);
  return `<form class="ax-composer" id="hqCmd">
    <div class="ax-sugs" role="list">${suggestions(data).map((s) => `<button type="button" class="ax-sug" data-sug="${esc(s)}">${esc(s)}</button>`).join("")}</div>
    <label class="visually-hidden" for="hqCmdIn">Opgave til agenterne</label>
    <textarea id="hqCmdIn" name="g" rows="1" enterkeyhint="send" placeholder="Giv agenterne en opgave…">${esc(val)}</textarea>
    <button class="ax-send" type="submit" aria-label="Send opgave">${SEND}</button>
    <div class="ax-crow"><label class="ax-to"><span>Til</span><select name="to" aria-label="Hvem skal have opgaven">
      ${b ? `<option value="${b.id}">${esc(b.icon)} ${esc(b.name)} (fordeler)</option>` : ""}${others.map((a) => `<option value="${a.id}">${esc(a.icon)} ${esc(a.name)}</option>`).join("")}</select></label></div>
  </form>`;
}

function drawEmpty() {
  host.innerHTML = `<section class="hq ax"><header class="ax-head">${SW()}</header>
    <div class="ax-hero"><h3>Ansæt dit agent-firma</h3>
      <p>${DEPARTMENTS.length} poster fra direktør og bogholder til kundeservice og din personlige sekretær. De starter forsigtigt: de foreslår, og du godkender. Du kan give dem mere frihed, når du stoler på dem.</p>
      <div class="hq-roster-preview">${DEPARTMENTS.map((x) => `<span title="${esc(x.name)}">${x.icon}</span>`).join("")}</div>
      <button class="btn" id="hqHireAll" type="button">Ansæt alle ${DEPARTMENTS.length}</button></div></section>`;
  $("#hqHireAll", host).onclick = () => hire([]);
  wireSwitch();
}

function tasksHtml(d) {
  const sigs = d.signals || [];
  const sug = sigs.length ? `<section class="ax-block"><div class="ax-hrow"><h3 class="ax-h">Agenterne foreslår</h3><button class="linkbtn" id="hqWake" type="button">Kig efter mere</button></div>${signalCards(sigs)}</section>`
    : `<div class="ax-quiet"><span>Ingen ubetalte fakturaer eller regninger på vej.</span><button class="linkbtn" id="hqWake" type="button">Kig efter arbejde</button></div>`;
  if (!jobList) return `<div class="hq-skel"><div></div><div></div></div>` + sug;
  if (!jobList.length) return sug + `<div class="ax-empty"><h3>Hvad skal firmaet have klaret?</h3><p>Skriv en opgave nederst. Direktøren fordeler den, kollegerne hjælper hinanden, og du ser hvert trin, mens de arbejder.</p>
    <ul class="ax-starts">${suggestions(d).slice(0, 4).map((s) => `<li><button type="button" data-sug="${esc(s)}">${esc(s)}<span aria-hidden="true">↗</span></button></li>`).join("")}</ul></div>`;
  const sec = (t, xs) => xs.length ? `<section class="ax-block"><h3 class="ax-h">${t}</h3><ul class="ax-tasks">${xs.map(taskRow).join("")}</ul></section>` : "";
  const now = jobList.filter(working).slice(0, 20), wait = jobList.filter((j) => j.status === "waiting_approval").slice(0, 20), past = jobList.filter((j) => j.terminal).slice(0, 30);
  return sec("I gang", now) + sec("Venter på dig", wait) + sug + sec("Tidligere", past)
    + `<p class="ax-foot">${d.kpi.done_month} opgaver klaret denne måned · ${String(d.kpi.spent_month_dkk).replace(".", ",")} kr brugt på AI</p>`;
}

function taskRow(j) {
  const a = agentOf(j), [t, c] = JOBST[j.status] || [j.status, "idle"];
  const steps = (j.steps || []).filter((s) => s.kind !== "llm" && s.kind !== "plan");
  const last = steps[steps.length - 1];
  const sub = j.status === "waiting_approval" ? "Venter på dit ja" : working(j) ? (last ? stepText(last) + "…" : "Lægger en plan…")
    : j.status === "succeeded" ? oneLine(j.result) || "Færdig" : `${t}${j.error ? `: ${oneLine(j.error, 90)}` : ""}`;
  return `<li><button class="ax-task s-${c}" data-task="${j.id}" type="button">
    <span class="ax-av">${esc(a.icon || "🤖")}</span>
    <span class="ax-tmain"><span class="ax-ttop"><b>${esc(a.name)}</b><time>${ago(j.created_at)}</time></span>
      <span class="ax-tgoal">${esc(oneLine(j.goal, 160))}</span>
      <span class="ax-tsub"><i aria-hidden="true"></i><span>${esc(sub)}</span></span></span>
    ${working(j) ? `<span class="ax-bar" aria-hidden="true"></span>` : ""}
  </button></li>`;
}

function signalCards(sigs) {
  return `<div class="ax-cards">${sigs.slice(0, 8).map((s, i) => `<article class="ax-card sev-${s.severity}">
    <span class="ax-sev">${SEV[s.severity] || ""}</span><b>${esc(s.title)}</b>${s.detail ? `<small>${esc(s.detail)}</small>` : ""}
    <button class="btn sm" data-sig="${i}" type="button">Klar det</button></article>`).join("")}</div>`;
}

function teamHtml(d) {
  const order = suggestHires(d.vacant || [], d.signals || []);
  const next = upcoming(d.agents).slice(0, 4);
  return `<div class="hq-team">
    <section class="ax-block ax-rhythm"><div class="ax-hrow"><h3 class="ax-h">Rytme</h3><button class="linkbtn" id="hqOrg" type="button">Organisation</button></div>
      ${sparkBars(d.history || [])}
      ${next.length ? `<p class="ax-next">Næste tjek-ind: ${next.map(({ a, at }) => `${esc(a.icon)} ${esc(clock(at))}`).join(" · ")}</p>` : ""}</section>
    ${groupAgents(d.agents).map((g) => `<section class="ax-block"><h3 class="ax-h">${esc(g.group)}</h3><ul class="ax-roster">${g.items.map(rosterItem).join("")}</ul></section>`).join("")}
    ${order.length ? `<section class="ax-block"><h3 class="ax-h">Ledige poster</h3><div class="hq-vacant">${order.map((v) => `<button class="hq-chip" data-hire="${esc(v.key)}" type="button">${v.icon} ${esc(v.name)}</button>`).join("")}</div></section>` : ""}
    <p class="ax-foot">Brug for flere af samme slags, fx en ekstra sælger? <button class="linkbtn" id="hqCustom" type="button">Ansæt en til</button></p></div>`;
}

function rosterItem(a) {
  const au = AUTONOMY[a.autonomy] || AUTONOMY.assist;
  return `<li><button class="ax-agent st-${a.state}" data-open="${a.id}" type="button">
    <span class="ax-av">${esc(a.icon || "🤖")}<i class="ax-dot" aria-hidden="true"></i></span>
    <span class="ax-tmain"><span class="ax-ttop"><b>${esc(a.name)}</b><span class="ax-au au-${esc(a.autonomy)}">${esc(au[0])}</span></span>
      <span class="ax-tsub plain"><span>${esc(lastLine(a))}</span></span></span>
    ${a.signals ? `<span class="ax-badge" title="Ting at tage hånd om">${a.signals}</span>` : ""}
  </button></li>`;
}

function boardHtml(d) {
  return `<section class="ax-block"><form id="hqBoardForm" class="ax-inline"><input name="t" placeholder="Skriv til hele firmaet" maxlength="1200" autocomplete="off" aria-label="Besked til firmaet"/><button class="btn sm" type="submit">Del</button></form>
    <ul class="hq-board">${(d.board || []).map(boardItem).join("") || `<li class="muted">Her skriver agenterne, hvad de har gjort og besluttet. Du kan skrive beslutninger, som de læser ved næste tjek-ind.</li>`}</ul></section>`;
}

const apprItem = (x) => `<article class="ax-ap"><div class="ax-ap-t"><b>${esc(x.summary || x.tool)}</b></div>
  <div class="ax-ap-row"><small>${esc(x.agent)} · ${since(x.created_at)}</small><div class="ax-ap-b"><button class="btn ghost sm" data-no="${x.id}" type="button">Afvis</button><button class="btn sm" data-ok="${x.id}" type="button">Godkend</button></div></div></article>`;

function boardItem(p) {
  const [k, c] = KIND[p.kind] || KIND.note;
  return `<li><span class="hq-bi">${esc(p.icon || "•")}</span><div><b>${esc(p.agent)}</b> <span class="badge ${c}">${k}</span><small class="muted"> ${ago(p.at)}</small>
    <p>${esc(String(p.text).slice(0, 600))}</p></div></li>`;
}

async function loadJobs() {
  try { jobList = await jobs.list(); } catch (e) { jobList = jobList || []; }
  if (area === "firma" && tab === "tasks" && host?.isConnected && document.querySelector(".hq") && !host.querySelector("input:focus, textarea:focus, select:focus")) draw();
}

/** Indstillinger som ark: firma, AI-model og de avancerede visninger – samlet ét sted. */
async function openSettings() {
  closeDrawer();
  const s = data?.settings || {};
  const el = document.createElement("aside");
  el.className = "hq-drawer"; el.setAttribute("role", "dialog"); el.setAttribute("aria-modal", "true"); el.setAttribute("aria-label", "Indstillinger");
  el.innerHTML = `<div class="hq-drawer-bg"></div><div class="hq-drawer-panel">
    <header class="hq-dhead"><div><h3>Indstillinger</h3><small class="muted">Agent-firmaet</small></div><button class="iconbtn" data-close aria-label="Luk">✕</button></header>
    <section><h4>Hvor klog skal Jarvis være?</h4><div class="segment sm" id="hqMode">${Object.entries(MODES).map(([k, n]) => `<button data-mode="${k}" type="button">${n}</button>`).join("")}</div>
      <p class="muted hq-small">${data?.brain?.claude ? "De tænkende poster bruger Claude." : "Tilføj en Claude-nøgle i ejerpanelet for at gøre de tænkende poster markant klogere."}</p></section>
    <form id="hqSettings" class="hq-settings-form">
      <label class="hq-check"><input type="checkbox" name="paused" ${s.paused ? "checked" : ""}/> <span>Sæt firmaet på pause<small class="muted">Agenterne vågner ikke selv</small></span></label>
      <label>Kontakter som autonome agenter må skrive til (én pr. linje)<textarea name="trusted" rows="3" placeholder="kontor@firma.dk&#10;+4512345678">${esc((s.trusted || []).join("\n"))}</textarea></label>
      <label>Betalingsfrist på fakturaer (dage)<input name="invoice_frist" type="number" min="1" max="90" value="${+s.invoice_frist || 8}"/></label>
      <p class="muted hq-small">Autonome agenter sender højst ${s.auto_cap || 20} mails og SMS om dagen og kun til kendte kontakter. Betalinger, køb og sletning kræver altid dit ja.</p>
      <button class="btn" type="submit">Gem</button></form>
    <section><h4>Avanceret</h4><ul class="hq-links">
      <li><button data-adv="team" type="button">Organisationsdiagram og budgetter<small>Hvem rapporterer til hvem, månedsbudget pr. agent</small></button></li>
      <li><button data-adv="server" type="button">Serverens agenter og grænser<small>Trin, tidsgrænser og kvalitetstjek pr. agenttype</small></button></li>
      <li><button data-adv="manager" type="button">Manager på enheden<small>Store opgaver delt i trin, uden server</small></button></li>
      <li><button data-adv="local" type="button">Assistenter i chatten<small>Hvilke roller chatten kan skifte mellem</small></button></li>
    </ul></section></div>`;
  document.body.appendChild(el); drawer = { el };
  requestAnimationFrame(() => el.classList.add("open"));
  el.querySelector(".hq-drawer-bg").onclick = closeDrawer;
  el.querySelector("[data-close]").onclick = closeDrawer;
  document.addEventListener("keydown", escClose);
  try { const m = await modeApi.get(); el.querySelectorAll("[data-mode]").forEach((b) => b.classList.toggle("on", b.dataset.mode === (m.mode || "balanced"))); } catch {}
  el.querySelectorAll("[data-mode]").forEach((b) => b.onclick = async () => {
    try { await modeApi.set(b.dataset.mode); el.querySelectorAll("[data-mode]").forEach((x) => x.classList.toggle("on", x === b)); toast(`Model: ${MODES[b.dataset.mode]}`); } catch (e) { toast(e.message); }
  });
  el.querySelector("#hqSettings").onsubmit = async (e) => {
    e.preventDefault(); const fd = new FormData(e.target);
    try {
      await api("/api/company/settings", { method: "PUT", body: { paused: fd.get("paused") === "on", invoice_frist: +fd.get("invoice_frist") || 8,
        trusted: String(fd.get("trusted") || "").split(/[\n,]/).map((x) => x.trim()).filter(Boolean) } });
      toast("Indstillingerne er gemt"); closeDrawer(); refresh();
    } catch (err) { toast(err.message); }
  };
  el.querySelectorAll("[data-adv]").forEach((b) => b.onclick = async () => {
    const A = await import("./agents-ui.js"); A.openAgentSeg(b.dataset.adv); closeDrawer(); nav?.("agents");
  });
}

// ---------------- handlinger ----------------
async function refresh() { try { data = await api("/api/company"); try { jobList = await jobs.list(); } catch {} draw(); } catch (e) { toast(e.message); } }
async function hire(keys, extra = {}) {
  try { const r = await api("/api/company/hire", { method: "POST", body: { keys, ...extra } }); toast(r.count ? `${r.count} agent${r.count > 1 ? "er" : ""} er ansat` : "De er allerede ansat"); refresh(); }
  catch (err) { toast(err.message); }
}

function wireSignals(sigs) {
  $$("[data-sig]", host).forEach((b) => b.onclick = () => {
    const s = sigs[+b.dataset.sig]; if (!s) return;
    const text = `${s.title}${s.detail ? ` (${s.detail})` : ""}. Tag hånd om det, og fortæl mig hvad du har gjort, og hvad du har brug for fra mig.`;
    if (!data) return document.dispatchEvent(new CustomEvent("jarvis-ask", { detail: text }));
    command(data.agents.find((a) => a.department === s.dept) || boss(), text);
  });
}

async function decide(id, ok, btn) {
  if (btn) btn.disabled = true;
  try {
    if (ok) { const r = await approvals.approve(id); toast(r?.ok === false ? "Godkendt, men det fejlede: " + (r.error || "") : "Godkendt og udført"); }
    else { await approvals.reject(id); toast("Afvist"); }
  } catch (e) { toast(e.message); if (btn) btn.disabled = false; }
  refresh(); if (sheet) pollSheet(true);
}

function grow(t) { t.style.height = "auto"; t.style.height = Math.min(t.scrollHeight, 150) + "px"; }

function wire() {
  wireSwitch();
  wireSignals(data.signals || []);
  $$("[data-tab2]", host).forEach((b) => b.onclick = () => { tab = b.dataset.tab2; draw(); });
  $("#hqSet", host)?.addEventListener("click", openSettings);
  $("#axWait", host)?.addEventListener("click", () => { if (tab !== "tasks") { tab = "tasks"; draw(); } $("#axAppr", host)?.scrollIntoView({ block: "center", behavior: "smooth" }); });
  $("#hqOrg", host)?.addEventListener("click", async () => { const A = await import("./agents-ui.js"); A.openAgentSeg("team"); nav?.("agents"); });
  $("#hqWake", host)?.addEventListener("click", async (e) => {
    e.target.disabled = true;
    try {
      const r = await api("/api/company/wake", { method: "POST" });
      toast(r.queued ? `${r.queued} agent${r.queued > 1 ? "er" : ""} gik i gang` : r.signals ? "Agenterne er allerede på sagen" : "Der var ikke noget nyt at tage fat på");
      if (r.queued) api("/api/company/run-next", { method: "POST", timeoutMs: 120000 }).then(refresh).catch(() => {});
      refresh();
    } catch (err) { toast(err.message); e.target.disabled = false; }
  });
  const form = $("#hqCmd", host);
  if (form) {
    const ta = form.g; grow(ta);
    const empty = () => form.classList.toggle("is-empty", !ta.value.trim());
    empty();
    ta.addEventListener("input", () => { grow(ta); empty(); });
    ta.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey && matchMedia("(pointer: fine)").matches) { e.preventDefault(); form.requestSubmit(); } });
    form.addEventListener("submit", (e) => { e.preventDefault(); const g = ta.value.trim(); if (!g) return ta.focus(); ta.value = ""; command(agentById(+form.to.value) || boss(), g); });
  }
  $$("[data-sug]", host).forEach((b) => b.onpointerdown = (e) => e.preventDefault());
  $$("[data-sug]", host).forEach((b) => b.onclick = () => command(boss(), b.dataset.sug));
  $$("[data-ok]", host).forEach((b) => b.onclick = () => decide(+b.dataset.ok, true, b));
  $$("[data-no]", host).forEach((b) => b.onclick = () => decide(+b.dataset.no, false, b));
  $$("[data-task]", host).forEach((b) => b.onclick = () => openTask(+b.dataset.task));
  $$("[data-open]", host).forEach((b) => b.onclick = () => openDrawer(+b.dataset.open));
  $$("[data-hire]", host).forEach((b) => b.onclick = () => hire([b.dataset.hire]));
  $("#hqCustom", host)?.addEventListener("click", () => {
    const key = prompt(`Hvilken slags post? (${DEPARTMENTS.map((x) => x.key).join(", ")})`, "salg"); if (!key) return; if (!BY_KEY[key]) return toast("Den post findes ikke");
    const name = prompt("Hvad skal agenten hedde?", BY_KEY[key].name + " 2"); if (name) hire([key], { name });
  });
  $("#hqBoardForm", host)?.addEventListener("submit", async (e) => {
    e.preventDefault(); const t = e.target.t.value.trim(); if (!t) return;
    try { await api("/api/company/board", { method: "POST", body: { text: t } }); e.target.reset(); toast("Delt med firmaet"); refresh(); } catch (err) { toast(err.message); }
  });
}

/** Giv en agent en opgave: åbner opgaven i fuld skærm og viser hvert trin live. */
async function command(agent, goal) {
  if (!agent) return toast("Ansæt en direktør først");
  closeDrawer();
  const tmp = { id: 0, goal, status: "queued", terminal: false, steps: [], custom_agent_id: agent.id, created_at: new Date().toISOString() };
  openTask(0, tmp);
  let job;
  try { job = await jobs.create(goal, agent.base_agent, false, agent.id); }
  catch (e) { if (sheet && sheet.id === 0) { sheet.job = { ...tmp, status: "failed", terminal: true, error: e.message }; paintSheet(); } return; }
  jobList = [job, ...(jobList || []).filter((x) => x.id !== job.id)];
  if (sheet && sheet.id === 0) { sheet.id = job.id; sheet.job = job; paintSheet(); pollSheet(); }
  if (tab === "tasks") draw();
  jobs.run(job.id).then((j) => { if (sheet?.id === job.id) { sheet.job = j; paintSheet(); } if (j.status === "waiting_approval") toast("Agenten venter på dit ja"); refresh(); })
    .catch(() => {});
}

// ---------------- opgaven i fuld skærm (som en samtale med agenten) ----------------
function openTask(id, preset = null) {
  closeSheet();
  const el = document.createElement("aside");
  el.className = "ax-sheet"; el.setAttribute("role", "dialog"); el.setAttribute("aria-modal", "true"); el.setAttribute("aria-label", "Opgave");
  el.innerHTML = `<div class="ax-sheet-bg"></div><div class="ax-sheet-panel">
    <header class="ax-shead"><button class="iconbtn" data-close type="button" aria-label="Tilbage">${BACK}</button><div class="ax-swho"></div><div class="ax-sacts"></div></header>
    <div class="ax-thread" aria-live="polite"></div><div class="ax-sfoot"></div></div>`;
  document.body.appendChild(el);
  sheet = { el, id, job: preset || (jobList || []).find((j) => j.id === id) || null, poll: null };
  document.body.classList.add("ax-locked");
  requestAnimationFrame(() => el.classList.add("open"));
  el.querySelector(".ax-sheet-bg").onclick = closeSheet;
  el.querySelector("[data-close]").onclick = closeSheet;
  document.addEventListener("keydown", escSheet);
  paintSheet(true);
  if (id) pollSheet(true);
}
function escSheet(e) { if (e.key === "Escape") closeSheet(); }
function closeSheet() {
  if (!sheet) return;
  clearTimeout(sheet.poll); document.removeEventListener("keydown", escSheet); document.body.classList.remove("ax-locked");
  const el = sheet.el; el.classList.remove("open"); setTimeout(() => el.remove(), 240); sheet = null;
  if (tab === "tasks" && document.querySelector(".hq")) loadJobs();
}
async function pollSheet(now = false) {
  if (!sheet || !sheet.id) return;
  clearTimeout(sheet.poll);
  const me = sheet;
  const tick = async () => {
    if (sheet !== me) return;
    try { me.job = await jobs.get(me.id); paintSheet(); } catch {}
    if (sheet === me && me.job && !me.job.terminal) me.poll = setTimeout(tick, me.job.status === "waiting_approval" ? 5000 : 1800);
  };
  if (now) tick(); else me.poll = setTimeout(tick, 1800);
}

function planState(j) {
  const plan = (j.steps || []).find((s) => s.kind === "plan")?.plan || [];
  const done = j.status === "succeeded" ? plan.length : Math.min(plan.length, (j.steps || []).filter((s) => s.tool && s.ok !== false).length);
  return plan.map((p, i) => ({ p, st: i < done ? "done" : i === done && working(j) ? "now" : "todo" }));
}

function paintSheet(first = false) {
  if (!sheet) return;
  const j = sheet.job, el = sheet.el;
  if (!j) { el.querySelector(".ax-thread").innerHTML = `<div class="hq-skel"><div></div><div></div></div>`; return; }
  const a = agentOf(j), [t, c] = JOBST[j.status] || [j.status, "idle"];
  el.querySelector(".ax-swho").innerHTML = `<span class="ax-av sm">${esc(a.icon || "🤖")}</span><div><b>${esc(a.name)}</b><small class="ax-st s-${c}"><i aria-hidden="true"></i>${esc(t)}</small></div>`;
  el.querySelector(".ax-sacts").innerHTML = j.id && !j.terminal ? `<button class="btn ghost sm" data-stop type="button">Stop</button>` : "";
  const steps = (j.steps || []).filter((s) => s.kind !== "llm" && s.kind !== "plan");
  const plan = planState(j);
  const thread = el.querySelector(".ax-thread");
  const atBottom = thread.scrollHeight - thread.scrollTop - thread.clientHeight < 80;
  thread.innerHTML = `<div class="ax-msg me">${esc(j.goal)}<time>${ago(j.created_at)}</time></div>
    <div class="ax-reply"><span class="ax-av sm">${esc(a.icon || "🤖")}</span><div class="ax-rbody">
      ${plan.length ? `<div class="ax-plan"><h4>Plan</h4><ol>${plan.map((x) => `<li class="${x.st}"><i aria-hidden="true"></i>${esc(x.p)}</li>`).join("")}</ol></div>` : ""}
      ${steps.length ? `<ol class="ax-steps">${steps.map((s) => `<li class="${s.kind === "steer" ? "you" : s.ok === false ? "bad" : s.approval ? "warn" : "ok"}"><i aria-hidden="true"></i><span>${esc(stepText(s))}</span>
        ${s.approval && j.status === "waiting_approval" ? `<span class="ax-ap-b"><button class="btn ghost sm" data-no="${s.approval}" type="button">Afvis</button><button class="btn sm" data-ok="${s.approval}" type="button">Godkend</button></span>` : ""}</li>`).join("")}</ol>` : ""}
      ${working(j) ? `<p class="ax-think"><span class="ax-dots" aria-hidden="true"><i></i><i></i><i></i></span>${!j.id ? "Går i gang…" : steps.length ? "Arbejder videre…" : "Læser opgaven og lægger en plan…"}</p>` : ""}
      ${j.result ? `<div class="ax-result">${md(String(j.result))}</div>` : ""}
      ${j.error ? `<p class="ax-err">${esc(j.error)}</p>` : ""}
      ${j.status === "waiting_approval" && !steps.some((s) => s.approval) ? `<p class="ax-note">Agenten venter på dit ja. Se det øverst i Agenter.</p>` : ""}
    </div></div>`;
  if (first || atBottom) thread.scrollTop = thread.scrollHeight;
  thread.querySelectorAll("[data-ok]").forEach((b) => b.onclick = () => decide(+b.dataset.ok, true, b));
  thread.querySelectorAll("[data-no]").forEach((b) => b.onclick = () => decide(+b.dataset.no, false, b));
  const stop = el.querySelector("[data-stop]");
  if (stop) stop.onclick = async () => { stop.disabled = true; try { await jobs.cancel(j.id); toast("Stoppet"); pollSheet(true); } catch (e) { toast(e.message); stop.disabled = false; } };
  // bundfeltet: styr undervejs, eller følg op når den er færdig
  const foot = el.querySelector(".ax-sfoot");
  const mode = working(j) ? "steer" : "follow";
  if (foot.dataset.mode !== mode || first) {
    foot.dataset.mode = mode;
    const failed = ["failed", "review_failed", "timed_out", "cancelled"].includes(j.status);
    foot.innerHTML = `${failed && j.id ? `<button class="btn ghost sm ax-retry" data-retry type="button">Prøv igen</button>` : ""}
      <form class="ax-composer in-sheet"><label class="visually-hidden" for="axSteer">Besked til agenten</label>
      <textarea id="axSteer" name="t" rows="1" enterkeyhint="send" placeholder="${mode === "steer" ? "Ret kursen, fx “kun kunder i Aarhus”" : `Følg op med ${esc(a.name.toLowerCase())}…`}"></textarea>
      <button class="ax-send" type="submit" aria-label="Send">${SEND}</button></form>`;
    const f = foot.querySelector("form"), ta = f.t;
    ta.addEventListener("input", () => grow(ta));
    ta.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey && matchMedia("(pointer: fine)").matches) { e.preventDefault(); f.requestSubmit(); } });
    f.onsubmit = async (e) => {
      e.preventDefault(); const txt = ta.value.trim(); if (!txt || !sheet) return;
      const cur = sheet.job; ta.value = ""; grow(ta);
      if (working(cur) && cur.id) { try { await jobs.steer(cur.id, txt); toast("Sendt – agenten tager det med i næste trin"); pollSheet(true); } catch (err) { toast(err.message); } return; }
      const ag = agentById(cur.custom_agent_id) || boss();
      command(ag, `Opfølgning på tidligere opgave: "${oneLine(cur.goal, 300)}".${cur.result ? ` Dit svar dengang: ${oneLine(cur.result, 600)}.` : cur.error ? ` Den fejlede: ${oneLine(cur.error, 200)}.` : ""}\n\nNy besked fra mig: ${txt}`);
    };
    const r = foot.querySelector("[data-retry]");
    if (r) r.onclick = async () => { r.disabled = true; try { await jobs.retry(j.id); toast("Prøver igen"); jobs.run(j.id).catch(() => {}); pollSheet(true); } catch (e) { toast(e.message); r.disabled = false; } };
  }
}

// ---------------- agent-panel ----------------
async function openDrawer(id, autoGoal = "") {
  closeDrawer();
  const el = document.createElement("aside");
  el.className = "hq-drawer"; el.setAttribute("role", "dialog"); el.setAttribute("aria-modal", "true"); el.setAttribute("aria-label", "Agent");
  el.innerHTML = `<div class="hq-drawer-bg"></div><div class="hq-drawer-panel"><div class="hq-skel"><div></div><div></div></div></div>`;
  document.body.appendChild(el); drawer = { el, id };
  requestAnimationFrame(() => el.classList.add("open"));
  el.querySelector(".hq-drawer-bg").onclick = closeDrawer;
  document.addEventListener("keydown", escClose);
  try { drawPanel(await api(`/api/company/agents/${id}`), autoGoal); }
  catch (e) { el.querySelector(".hq-drawer-panel").innerHTML = `<div class="warnbox">${esc(e.message)}</div>`; }
}
function escClose(e) { if (e.key === "Escape") closeDrawer(); }
function closeDrawer() {
  if (!drawer) return;
  document.removeEventListener("keydown", escClose);
  const el = drawer.el; el.classList.remove("open"); setTimeout(() => el.remove(), 220); drawer = null;
}

function drawPanel(a, autoGoal) {
  if (!drawer) return;
  const panel = drawer.el.querySelector(".hq-drawer-panel");
  panel.innerHTML = `<header class="hq-dhead"><span class="hq-ic lg">${esc(a.icon)}</span><div><h3>${esc(a.name)}</h3><small class="muted">${esc(BY_KEY[a.department]?.desc || a.role || "")}</small></div>
      <button class="iconbtn" data-close aria-label="Luk">✕</button></header>
    <p class="hq-goal">${esc(a.goal || "")}</p>
    <form class="ax-composer in-panel" id="hqAsk"><label class="visually-hidden" for="hqAskIn">Opgave</label><textarea id="hqAskIn" name="g" rows="2" placeholder="Hvad skal ${esc(a.name.toLowerCase())} gøre?">${esc(autoGoal)}</textarea>
      <button class="ax-send" type="submit" aria-label="Send opgave">${SEND}</button></form>
    <section><h4>Hvor meget må ${esc(a.name.toLowerCase())} selv?</h4>
      <div class="segment sm hq-au" role="radiogroup">${Object.entries(AUTONOMY).map(([k, [n, d]]) => `<button data-au2="${k}" role="radio" aria-checked="${a.autonomy === k}" class="${a.autonomy === k ? "on" : ""}" title="${esc(d)}" type="button">${n}</button>`).join("")}</div>
      <p class="muted hq-small">${esc(AUTONOMY[a.autonomy]?.[1] || "")}.${a.proactive ? " Vågner selv, når der sker noget i dens område." : ""}${a.mode === "best" ? " Bruger den stærkeste model." : ""}</p></section>
    <section><h4>Seneste opgaver</h4>${a.jobs.length ? `<ul class="ax-tasks">${a.jobs.map((j) => taskRow({ custom_agent_id: a.id, ...j })).join("")}</ul>` : `<p class="muted">Ingen opgaver endnu.</p>`}</section>
    ${a.board.length ? `<section><h4>Har skrevet på tavlen</h4><ul class="hq-board">${a.board.map(boardItem).join("")}</ul></section>` : ""}`;
  panel.querySelector("[data-close]").onclick = closeDrawer;
  panel.querySelectorAll("[data-task]").forEach((b) => b.onclick = () => { const j = a.jobs.find((x) => x.id === +b.dataset.task); closeDrawer(); openTask(+b.dataset.task, j ? { custom_agent_id: a.id, ...j } : null); });
  panel.querySelectorAll("[data-au2]").forEach((b) => b.onclick = async () => {
    const next = b.dataset.au2; if (next === a.autonomy) return;
    if (next === "auto" && !confirm(`Må ${a.name} selv sende mails og SMS?\n\n${AUTONOMY.auto[1]}.`)) return;
    try {
      const full = (await customAgents.list()).find((x) => x.id === a.id);
      await customAgents.update(a.id, { ...full, autonomy: next, reports_to: full.reports_to ?? null });
      a.autonomy = next; drawPanel(a, ""); toast(`${a.name}: ${AUTONOMY[next][0]}`); refresh();
    } catch (e) { toast(e.message); }
  });
  const form = panel.querySelector("#hqAsk");
  form.onsubmit = (e) => { e.preventDefault(); const g = form.g.value.trim(); if (g) command(agentById(a.id) || a, g); };
  if (autoGoal) command(agentById(a.id) || a, autoGoal); else if (matchMedia("(pointer: fine)").matches) form.g.focus();
}
