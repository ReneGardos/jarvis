// Agent-HQ: sig hvad firmaet skal klare – direktøren fordeler det, afdelingerne løser det, du godkender det vigtige.
// Mønstre: paperclip (organisation, budget, bestyrelse), agencycli (agenter vågner selv), Claude-subagenter (team_ask).
import { $, $$, esc, state, toast } from "./core.js";
import { api, approvals, customAgents, isConnected, jobs, mode as modeApi, MODES } from "./account.js";
import { AUTONOMY, BY_KEY, DEPARTMENTS, groupAgents, lastLine, localSignals, sparkBars, statusLine, stepText, suggestHires, suggestions, upcoming } from "./company.js";
import { md } from "./md.js";

let host = null, nav = null, data = null, tab = "today", timer = null, drawer = null, live = null, lastRun = null, jobList = null;
const ago = (t) => { if (!t) return ""; const s = (Date.now() - new Date(t).getTime()) / 1000; return s < 60 ? "lige nu" : s < 3600 ? `${Math.round(s / 60)} min` : s < 86400 ? `${Math.round(s / 3600)} t` : `${Math.round(s / 86400)} d`; };
const since = (t) => { const a = ago(t); return a === "lige nu" ? a : `for ${a} siden`; };
const clock = (d) => d.toLocaleString("da-DK", { weekday: d.toDateString() === new Date().toDateString() ? undefined : "short", hour: "2-digit", minute: "2-digit" });
const SEV = { high: "Vigtigt", medium: "Snart", low: "Kan vente", info: "Info" };
const JOBST = { queued: ["I kø", ""], running: ["Arbejder", "acc"], retrying: ["Prøver igen", "warn"], reviewing: ["Kontrollerer", "acc"], waiting_approval: ["Venter på dig", "warn"],
  succeeded: ["Færdig", "ok"], review_failed: ["Kontrol fejlede", "bad"], failed: ["Fejlede", "bad"], timed_out: ["Tiden løb ud", "bad"], cancelled: ["Annulleret", ""] };
const KIND = { result: ["Resultat", "ok"], decision: ["Beslutning", "acc"], question: ["Spørgsmål", "warn"], problem: ["Problem", "bad"], note: ["Note", ""] };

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
  draw();
  timer = setInterval(async () => {
    if (!host?.isConnected || !document.querySelector(".hq")) return clearInterval(timer);
    if (document.hidden || live || host.querySelector("input:focus, textarea:focus")) return;
    try { data = await api("/api/company"); draw(); } catch {}
  }, 15000);
}

function offline(note = "") {
  const sigs = localSignals(state);
  host.innerHTML = `<section class="hq"><header class="hq-head"><h2>Agent-HQ</h2></header>
    <div class="hq-cmd hq-cmd-off"><h3>${note ? esc(note) : "Dit firma, drevet af agenter"}</h3>
      <p>Log ind, så får du en agent til hver post i firmaet. De holder selv øje med fakturaer, besøg og regninger, klarer det de må, og spørger dig om resten.</p>
      ${note ? "" : `<button class="btn" id="hqLogin" type="button">Log ind</button>`}</div>
    ${sigs.length ? `<section class="hq-sec"><h3>Det bør tages hånd om</h3>${signalList(sigs)}</section>` : ""}</section>`;
  $("#hqLogin", host)?.addEventListener("click", () => nav?.("account"));
  wireSignals(sigs);
}

// ---------------- hovedvisning ----------------
function draw() {
  const d = data;
  if (!d.agents.length) return drawEmpty(d);
  const brain = d.brain || {};
  host.innerHTML = `<section class="hq">
    <header class="hq-head"><div><h2>Agent-HQ</h2><p class="hq-status">${esc(statusLine(d))}</p></div>
      <button class="iconbtn hq-gear" id="hqSet" type="button" aria-label="Indstillinger">⚙︎</button></header>
    <form class="hq-cmd" id="hqCmd">
      <label for="hqCmdIn"><h3>Hvad skal firmaet klare?</h3></label>
      <div class="hq-cmd-row"><textarea id="hqCmdIn" name="g" rows="2" placeholder="Fx: få styr på ubetalte fakturaer"></textarea>
        <button class="btn" type="submit">Send</button></div>
      <div class="hq-chips">${suggestions(d).map((s) => `<button type="button" class="hq-chip" data-sug="${esc(s)}">${esc(s)}</button>`).join("")}</div>
      <div id="hqLiveMain">${lastRun ? jobHtml(lastRun.j, true, lastRun.who) + `<button class="linkbtn" id="hqLiveClose" type="button">Skjul</button>` : ""}</div>
      <small class="hq-brain">${brain.claude ? "Direktøren og de tænkende poster bruger Claude." : `De tænkende poster bruger ${esc(brain.model || "den stærkeste gratis model")}. Med en Claude-nøgle bliver de markant klogere.`}</small>
    </form>
    ${d.approvals.length ? `<section class="hq-sec hq-wait"><h3>Venter på dit ja</h3><ul class="hq-appr">${d.approvals.slice(0, 8).map(apprItem).join("")}</ul></section>` : ""}
    <div class="segment hq-tabs" role="tablist">${[["today", "I dag"], ["team", "Team"], ["jobs", "Opgaver"], ["board", "Tavle"]].map(([k, n]) =>
      `<button role="tab" aria-selected="${tab === k}" class="${tab === k ? "on" : ""}" data-tab2="${k}" type="button">${n}${k === "jobs" && d.kpi.busy ? ` <i class="hq-count">${d.kpi.busy}</i>` : ""}</button>`).join("")}</div>
    <div class="hq-body">${tab === "team" ? teamHtml(d) : tab === "board" ? boardHtml(d) : tab === "jobs" ? `<div id="hqJobs">${jobsHtml()}</div>` : todayHtml(d)}</div>
  </section>`;
  wire();
}

function drawEmpty() {
  host.innerHTML = `<section class="hq"><header class="hq-head"><h2>Agent-HQ</h2></header>
    <div class="hq-cmd"><h3>Ansæt dit agent-firma</h3>
      <p>${DEPARTMENTS.length} poster fra direktør og bogholder til kundeservice og din personlige sekretær. De starter forsigtigt: de foreslår, og du godkender. Du kan give dem mere frihed, når du stoler på dem.</p>
      <div class="hq-roster-preview">${DEPARTMENTS.map((x) => `<span title="${esc(x.name)}">${x.icon}</span>`).join("")}</div>
      <button class="btn" id="hqHireAll" type="button">Ansæt alle ${DEPARTMENTS.length}</button></div></section>`;
  $("#hqHireAll", host).onclick = () => hire([]);
}

function todayHtml(d) {
  const done = (d.activity || []).filter((j) => j.status === "succeeded").slice(0, 5);
  const next = upcoming(d.agents);
  return `<div class="hq-today">
    <section class="hq-sec"><h3>Klaret for nylig</h3>${done.length ? `<ul class="hq-done">${done.map((j) => `<li><b>${esc(j.agent_name)}</b><small class="muted"> ${ago(j.created_at)}</small><p>${esc(String(j.result || j.goal).replace(/\s+/g, " ").slice(0, 180))}</p></li>`).join("")}</ul>` : `<p class="muted">Intet endnu i dag. Giv firmaet en opgave ovenfor, eller tryk “Kig efter arbejde”.</p>`}</section>
    <section class="hq-sec"><div class="hq-sec-h"><h3>Det bør tages hånd om</h3><button class="btn ghost sm" id="hqWake" type="button">Kig efter arbejde</button></div>${d.signals.length ? signalList(d.signals) : `<p class="muted">Ingen ubetalte fakturaer, huller i ugeplanen eller regninger på vej. Godt.</p>`}</section>
    <section class="hq-sec"><h3>Næste tjek-ind</h3>${next.length ? `<ul class="hq-next">${next.map(({ a, at }) => `<li><span class="hq-ic sm">${esc(a.icon)}</span><b>${esc(a.name)}</b><span class="muted">ca. ${esc(clock(at))}</span></li>`).join("")}</ul>` : `<p class="muted">Ingen faste tjek-ind.</p>`}</section>
    <section class="hq-sec"><h3>Opgaver de sidste 14 dage</h3>${sparkBars(d.history || [])}<p class="muted hq-small">${d.kpi.done_month} klaret denne måned · ${String(d.kpi.spent_month_dkk).replace(".", ",")} kr brugt på AI</p></section>
  </div>`;
}

function teamHtml(d) {
  const order = suggestHires(d.vacant || [], d.signals || []);
  return `<div class="hq-team"><div class="hq-sec-h hq-team-h"><span class="muted">${d.agents.length} agenter · tryk på en for at give den en opgave</span><button class="btn ghost sm" id="hqOrg" type="button">Organisation</button></div><section class="hq-sec hq-roster-card">${groupAgents(d.agents).map((g) => `<div class="hq-group"><h3>${esc(g.group)}</h3><ul class="hq-roster">${g.items.map(rosterItem).join("")}</ul></div>`).join("")}</section>
    ${order.length ? `<section class="hq-sec"><h3>Ledige poster – tryk for at ansætte</h3><div class="hq-vacant">${order.map((v) => `<button class="hq-chip" data-hire="${esc(v.key)}" type="button">${v.icon} ${esc(v.name)}</button>`).join("")}</div></section>` : ""}
    <p class="muted hq-small">Vil du have flere af samme slags, fx en ekstra sælger? <button class="linkbtn" id="hqCustom" type="button">Ansæt en til</button></p></div>`;
}

function rosterItem(a) {
  const au = AUTONOMY[a.autonomy] || AUTONOMY.assist;
  return `<li><button class="hq-row st-${a.state}" data-open="${a.id}" type="button">
    <span class="hq-ic">${esc(a.icon || "🤖")}</span>
    <span class="hq-row-main"><b>${esc(a.name)}</b><small>${esc(lastLine(a))}</small></span>
    <span class="hq-row-meta">${a.signals ? `<span class="hq-pill warn">${a.signals}</span>` : ""}<span class="hq-pill au-${esc(a.autonomy)}">${esc(au[0])}</span><span class="hq-dot" aria-hidden="true"></span></span>
  </button></li>`;
}

function boardHtml(d) {
  return `<section class="hq-sec"><form id="hqBoardForm" class="row hq-board-form"><input name="t" placeholder="Skriv en besked eller beslutning til hele firmaet" maxlength="1200" autocomplete="off"/><button class="btn sm" type="submit">Del</button></form>
    <ul class="hq-board">${(d.board || []).map(boardItem).join("") || `<li class="muted">Her skriver agenterne, hvad de har gjort og besluttet. Du kan skrive beslutninger, som de læser ved næste tjek-ind.</li>`}</ul></section>`;
}

const apprItem = (x) => `<li><div><b>${esc(x.summary || x.tool)}</b><small class="muted">${esc(x.agent)} · ${since(x.created_at)}</small></div>
  <div class="row"><button class="btn sm" data-ok="${x.id}" type="button">Godkend</button><button class="btn ghost sm" data-no="${x.id}" type="button">Afvis</button></div></li>`;

function boardItem(p) {
  const [k, c] = KIND[p.kind] || KIND.note;
  return `<li><span class="hq-bi">${esc(p.icon || "•")}</span><div><b>${esc(p.agent)}</b> <span class="badge ${c}">${k}</span><small class="muted"> ${ago(p.at)}</small>
    <p>${esc(String(p.text).slice(0, 600))}</p></div></li>`;
}

function signalList(sigs) {
  return `<ul class="hq-signals">${sigs.slice(0, 8).map((s, i) => `<li class="sev-${s.severity}"><span class="hq-sev">${SEV[s.severity] || ""}</span>
    <div><b>${esc(s.title)}</b>${s.detail ? `<small>${esc(s.detail)}</small>` : ""}</div>
    <button class="btn ghost sm" data-sig="${i}" type="button">Klar det</button></li>`).join("")}</ul>`;
}

function jobsHtml() {
  if (!jobList) return `<div class="hq-skel"><div></div><div></div></div>`;
  const names = Object.fromEntries((data?.agents || []).map((a) => [a.id, a.name]));
  const who = (j) => names[j.custom_agent_id] || j.agent;
  const groups = [["Arbejder nu", (j) => ["queued", "running", "retrying", "reviewing"].includes(j.status)],
    ["Venter på dig", (j) => j.status === "waiting_approval"], ["Færdige og stoppede", (j) => j.terminal]];
  const used = new Set();
  const html = groups.map(([t, f]) => {
    const xs = jobList.filter((j) => !used.has(j.id) && f(j)).slice(0, 25); xs.forEach((j) => used.add(j.id));
    return xs.length ? `<section class="hq-sec"><h3>${t} <small class="muted">${xs.length}</small></h3><div class="hq-jobs">${xs.map((j) => `<div class="hq-jobwrap">${jobHtml(j, false, who(j))}
      <div class="row hq-jobacts">${!j.terminal ? `<button class="btn ghost sm" data-stop="${j.id}" type="button">Stop</button>` : ""}${["failed", "review_failed", "timed_out", "cancelled"].includes(j.status) ? `<button class="btn ghost sm" data-retry="${j.id}" type="button">Prøv igen</button>` : ""}</div></div>`).join("")}</div></section>` : "";
  }).join("");
  return html || `<p class="muted">Ingen opgaver endnu. Skriv en opgave i feltet ovenfor.</p>`;
}

async function loadJobs() {
  try { jobList = await jobs.list(); } catch (e) { jobList = []; toast(e.message); }
  const box = $("#hqJobs", host); if (!box) return;
  box.innerHTML = jobsHtml(); wireSteer(box);
  $$("[data-stop]", box).forEach((b) => b.onclick = async () => { try { await jobs.cancel(+b.dataset.stop); toast("Stoppet"); loadJobs(); } catch (e) { toast(e.message); } });
  $$("[data-retry]", box).forEach((b) => b.onclick = async () => { try { await jobs.retry(+b.dataset.retry); toast("Prøver igen"); loadJobs(); } catch (e) { toast(e.message); } });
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
async function refresh() { try { data = await api("/api/company"); draw(); } catch (e) { toast(e.message); } }
async function hire(keys, extra = {}) {
  try { const r = await api("/api/company/hire", { method: "POST", body: { keys, ...extra } }); toast(r.count ? `${r.count} agent${r.count > 1 ? "er" : ""} er ansat` : "De er allerede ansat"); refresh(); }
  catch (err) { toast(err.message); }
}
const boss = () => data?.agents.find((x) => x.department === "direktor") || data?.agents[0];

function wireSignals(sigs) {
  $$("[data-sig]", host).forEach((b) => b.onclick = () => {
    const s = sigs[+b.dataset.sig]; if (!s) return;
    const text = `${s.title}${s.detail ? ` (${s.detail})` : ""}. Tag hånd om det, og fortæl mig hvad du har gjort, og hvad du har brug for fra mig.`;
    if (!data) return document.dispatchEvent(new CustomEvent("jarvis-ask", { detail: text }));
    const owner = data.agents.find((a) => a.department === s.dept) || boss();
    command(owner, text);
  });
}

function wire() {
  wireSignals(data.signals || []);
  $$("[data-tab2]", host).forEach((b) => b.onclick = () => { tab = b.dataset.tab2; draw(); $(".hq-tabs", host)?.scrollIntoView({ block: "start", behavior: "auto" }); });
  $("#hqSet", host)?.addEventListener("click", openSettings);
  $("#hqOrg", host)?.addEventListener("click", async () => { const A = await import("./agents-ui.js"); A.openAgentSeg("team"); nav?.("agents"); });
  if (tab === "jobs") loadJobs();
  $("#hqWake", host)?.addEventListener("click", async (e) => {
    e.target.disabled = true;
    try {
      const r = await api("/api/company/wake", { method: "POST" });
      toast(r.queued ? `${r.queued} agent${r.queued > 1 ? "er" : ""} gik i gang` : r.signals ? "Agenterne er allerede på sagen" : "Der var ikke noget nyt at tage fat på");
      if (r.queued) api("/api/company/run-next", { method: "POST", timeoutMs: 120000 }).then(refresh).catch(() => {});
      refresh();
    } catch (err) { toast(err.message); e.target.disabled = false; }
  });
  $("#hqLiveClose", host)?.addEventListener("click", () => { lastRun = null; draw(); });
  if (lastRun) wireSteer($("#hqLiveMain", host));
  const form = $("#hqCmd", host);
  form?.addEventListener("submit", (e) => { e.preventDefault(); const g = form.g.value.trim(); if (g) command(boss(), g); });
  form?.g.addEventListener("keydown", (e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) form.requestSubmit(); });
  $$("[data-sug]", host).forEach((b) => b.onclick = () => command(boss(), b.dataset.sug));
  $$("[data-ok]", host).forEach((b) => b.onclick = async () => { b.disabled = true; try { const r = await approvals.approve(+b.dataset.ok); toast(r?.ok === false ? "Godkendt, men det fejlede: " + (r.error || "") : "Godkendt og udført"); } catch (e) { toast(e.message); } refresh(); });
  $$("[data-no]", host).forEach((b) => b.onclick = async () => { try { await approvals.reject(+b.dataset.no); toast("Afvist"); } catch (e) { toast(e.message); } refresh(); });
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

/** Send en opgave til en agent og vis fremdriften lige under kommandofeltet. */
function command(agent, goal) {
  if (!agent) return toast("Ansæt en direktør først");
  const box = $("#hqLiveMain", host); if (!box) return openDrawer(agent.id, goal);
  $("#hqCmd", host).g.value = "";
  box.scrollIntoView({ block: "nearest", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  runTask(agent, goal, box, (j) => { live = null; lastRun = { j, who: agent.name }; refresh(); });
}

// ---------------- opgave med live trin (bruges i kommandofeltet og agent-panelet) ----------------
function jobHtml(j, open = false, who = "") {
  const [t, c] = JOBST[j.status] || [j.status, ""];
  const steps = (j.steps || []).filter((s) => s.kind !== "llm");
  const working = !j.terminal && j.status !== "waiting_approval";
  return `<details class="hq-job ${working ? "running" : ""}" ${open ? "open" : ""}><summary>${working ? `<span class="hq-spin" aria-hidden="true"></span>` : ""}<span class="badge ${c}">${esc(t)}</span> ${who ? `<b>${esc(who)}:</b> ` : ""}${esc(String(j.goal).replace(/\s+/g, " ").slice(0, 110))}<small class="muted"> ${ago(j.created_at)}</small></summary>
    ${steps.length ? `<ol class="hq-steps">${steps.map((s) => `<li class="${s.ok === false ? "bad" : s.approval ? "warn" : ""}">${esc(stepText(s))}</li>`).join("")}</ol>` : working ? `<p class="muted hq-small">Læser opgaven og lægger en plan…</p>` : ""}
    ${j.result ? `<div class="hq-result">${md(String(j.result))}</div>` : j.error ? `<p class="warnbox">${esc(j.error)}</p>` : ""}
    ${j.status === "waiting_approval" ? `<p class="hq-small">Agenten venter på dit ja under “Venter på dit ja”.</p>` : ""}
    ${working ? `<form class="row hq-steer" data-steer="${j.id}"><input name="t" placeholder="Ret kursen undervejs, fx “kun kunder i Aarhus”" maxlength="500"/><button class="btn ghost sm">Send</button></form>` : ""}
  </details>`;
}

function wireSteer(root) {
  root.querySelectorAll("[data-steer]").forEach((f) => f.onsubmit = async (e) => {
    e.preventDefault(); const t = f.t.value.trim(); if (!t) return;
    try { await jobs.steer(+f.dataset.steer, t); f.reset(); toast("Sendt – agenten tager det med i næste trin"); } catch (err) { toast(err.message); }
  });
}

async function runTask(a, goal, box, onDone) {
  live = { box };
  box.innerHTML = `<div class="hq-job running"><p><span class="hq-spin"></span> ${esc(a.name)} går i gang…</p></div>`;
  let job;
  try { job = await jobs.create(goal, a.base_agent, false, a.id); } catch (e) { box.innerHTML = `<p class="warnbox">${esc(e.message)}</p>`; live = null; return; }
  const show = (j) => { if (!box.isConnected) return; box.innerHTML = jobHtml(j, true, a.name); wireSteer(box); };
  show(job);
  const poll = setInterval(async () => { try { const j = await jobs.get(job.id); show(j); if (j.terminal || j.status === "waiting_approval") stop(j); } catch {} }, 1800);
  let stopped = false;
  const stop = (j) => { if (stopped) return; stopped = true; live = null; clearInterval(poll); show(j); if (j.status === "waiting_approval") toast("Agenten venter på dit ja"); onDone?.(j); };
  try { stop(await jobs.run(job.id)); }
  catch (e) { if (box.isConnected) box.insertAdjacentHTML("beforeend", `<p class="muted hq-small">${esc(e.message)} – opgaven kører videre på serveren.</p>`); }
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
    <form class="hq-ask" id="hqAsk"><textarea name="g" rows="3" placeholder="Hvad skal ${esc(a.name.toLowerCase())} gøre? Agenten arbejder selv, spørger kolleger og fortæller dig resultatet.">${esc(autoGoal)}</textarea>
      <button class="btn" type="submit">Send opgave</button></form>
    <div id="hqLive"></div>
    <section><h4>Hvor meget må ${esc(a.name.toLowerCase())} selv?</h4>
      <div class="segment sm hq-au" role="radiogroup">${Object.entries(AUTONOMY).map(([k, [n, d]]) => `<button data-au2="${k}" role="radio" aria-checked="${a.autonomy === k}" class="${a.autonomy === k ? "on" : ""}" title="${esc(d)}" type="button">${n}</button>`).join("")}</div>
      <p class="muted hq-small">${esc(AUTONOMY[a.autonomy]?.[1] || "")}.${a.proactive ? " Vågner selv, når der sker noget i dens område." : ""}${a.mode === "best" ? " Bruger den stærkeste model." : ""}</p></section>
    <section><h4>Seneste opgaver</h4><div class="hq-jobs">${a.jobs.map((j) => jobHtml(j)).join("") || `<p class="muted">Ingen opgaver endnu.</p>`}</div></section>
    ${a.board.length ? `<section><h4>Har skrevet på tavlen</h4><ul class="hq-board">${a.board.map(boardItem).join("")}</ul></section>` : ""}`;
  panel.querySelector("[data-close]").onclick = closeDrawer;
  wireSteer(panel);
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
  const go = (g) => { form.g.value = ""; form.querySelector("button").disabled = true; runTask(a, g, panel.querySelector("#hqLive"), () => { form.querySelector("button").disabled = false; refresh(); }); };
  form.onsubmit = (e) => { e.preventDefault(); const g = form.g.value.trim(); if (g) go(g); };
  if (autoGoal) go(autoGoal); else form.g.focus();
}
