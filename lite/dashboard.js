// Kommandocentral: overblik bygget KUN af rigtige data på enheden (+ serverens jobs når du er logget ind).
// Ingen tal opfindes: mangler der data, vises en tom tilstand med en vej videre.
import { $, $$, AGENTS, activeUser, esc, save, state, userLabel } from "./core.js";
import { cachedUser, isConnected, jobs as serverJobs, JOB_STATUS } from "./account.js";

/** Hvor mange server-opgaver kræver handling (venter på godkendelse) eller arbejder lige nu? */
export function attention(list) {
  const waiting = (list || []).filter((j) => j.status === "waiting_approval");
  const active = (list || []).filter((j) => ["queued", "running", "retrying", "reviewing"].includes(j.status));
  return { waiting, active };
}

/** Lille tal på Agenter-fanen i docken, så ventende godkendelser ses fra alle skærme. */
export function setAgentBadge(n) {
  const b = typeof document !== "undefined" && document.querySelector('.dock [data-tab="agents"]');
  if (!b) return;
  let el = b.querySelector(".dock-badge");
  if (!n) { el?.remove(); b.removeAttribute("aria-description"); return; }
  if (!el) { el = document.createElement("span"); el.className = "dock-badge"; b.appendChild(el); }
  el.textContent = n > 9 ? "9+" : String(n);
  b.setAttribute("aria-description", `${n} opgave${n === 1 ? "" : "r"} venter på dig`);
}
import { SPECIALISTS, SPECIALIST_SHORT } from "./manager.js";
import { habitSuggestions, suggestionCards, wireSuggestions } from "./routines-ui.js";
import { mountHud, ringFill } from "./hud.js";
import { devices as serverDevices } from "./account.js";
import { llm } from "./core.js";
import { md } from "./md.js";
import { parseLink } from "./chat-actions.js";

export const WIDGETS = {
  today: "I dag",
  agents: "Agenter",
  runs: "Seneste kørsler",
  business: "Firma",
  chats: "Samtaler",
  server: "Server-opgaver",
};
const DEFAULT_ORDER = Object.keys(WIDGETS);

const dayKey = (d) => d.toISOString().slice(0, 10);
const money = (n) => Math.round(n).toLocaleString("da-DK") + " kr.";
const invoiceTotal = (i) => (i.linjer || []).reduce((a, l) => a + (+l.antal || 0) * (+l.pris || 0), 0) * 1.25;

/** Ren funktion: alle tal til dashboardet ud fra appens tilstand. Testes i node. */
export function computeDashboard(s, now = new Date()) {
  const today = dayKey(now);
  const tasks = s.tasks || [];
  const open = tasks.filter((t) => !t.done);
  const overdue = open.filter((t) => t.due && t.due.slice(0, 10) < today);
  const dueToday = open.filter((t) => t.due && t.due.slice(0, 10) === today);
  const upcoming = open.slice().sort((a, b) => (a.due || "9999").localeCompare(b.due || "9999")).slice(0, 5);
  const b = s.business || {};
  const jobsToday = (b.jobs || []).filter((j) => (j.dato || "") === today && j.status !== "faktureret");
  const unpaid = (b.invoices || []).filter((i) => i.status !== "betalt");
  const runs = (s.runs || []).slice(0, 6);
  const runStats = {};
  for (const r of s.runs || []) {
    for (const st of r.steps || []) {
      const k = st.agent;
      if (!k) continue;
      const m = (runStats[k] ||= { steps: 0, done: 0, failed: 0 });
      m.steps++;
      if (st.status === "done") m.done++;
      if (st.status === "failed") m.failed++;
    }
  }
  const chats = (s.conversations || []).filter((c) => (c.messages || []).length)
    .map((c) => ({ id: c.id, title: c.title || "Ny samtale", agent: c.agent, ts: c.messages[c.messages.length - 1]?.ts || c.createdAt || 0 }))
    .sort((a, b) => b.ts - a.ts).slice(0, 4);
  return {
    today, overdue, dueToday, upcoming, openCount: open.length,
    jobsToday, unpaid, unpaidSum: unpaid.reduce((a, i) => a + invoiceTotal(i), 0),
    customers: (b.customers || []).length, runs, runStats, chats,
  };
}

/** Én sætning der siger det vigtigste – det er dashboardets overskrift. */
export function headline(d, name, hour) {
  const hej = hour < 10 ? "Godmorgen" : hour < 18 ? "Goddag" : "Godaften";
  const parts = [];
  if (d.overdue.length) parts.push(`${d.overdue.length} ${d.overdue.length === 1 ? "opgave er" : "opgaver er"} overskredet`);
  if (d.dueToday.length) parts.push(`${d.dueToday.length} ${d.dueToday.length === 1 ? "forfalder" : "forfalder"} i dag`);
  if (d.jobsToday.length) parts.push(`${d.jobsToday.length} ${d.jobsToday.length === 1 ? "vagt" : "vagter"} i kalenderen`);
  if (d.unpaid.length) parts.push(`${d.unpaid.length} ubetalt${d.unpaid.length === 1 ? " faktura" : "e fakturaer"}`);
  const lead = `${hej}${name ? ", " + name : ""}.`;
  if (!parts.length) return { lead, body: "Intet presserende lige nu." };
  const body = parts.length === 1 ? parts[0] : parts.slice(0, -1).join(", ") + " og " + parts[parts.length - 1];
  return { lead, body: body.charAt(0).toUpperCase() + body.slice(1) + "." };
}

// ---------------- tilpasning pr. bruger ----------------
const layoutKey = () => activeUser()?.id || "owner";
export function layout() {
  const all = state.settings.dashboard || {};
  const l = all[layoutKey()] || {};
  const order = (l.order || []).filter((k) => WIDGETS[k]);
  for (const k of DEFAULT_ORDER) if (!order.includes(k)) order.push(k);
  return { order, hidden: new Set((l.hidden || []).filter((k) => WIDGETS[k])) };
}
function saveLayout(l) {
  state.settings.dashboard = { ...(state.settings.dashboard || {}), [layoutKey()]: { order: l.order, hidden: [...l.hidden] } };
  save("settings");
}
export function moveWidget(order, key, dir) {
  const o = order.slice(), i = o.indexOf(key), j = i + dir;
  if (i < 0 || j < 0 || j >= o.length) return o;
  [o[i], o[j]] = [o[j], o[i]];
  return o;
}

// ---------------- visning ----------------
let host, nav, editing = false, serverCache = null;


export function renderDashboard(mount, { go }) {
  host = mount; nav = go;
  const now = new Date();
  const d = computeDashboard(state, now);
  const name = (state.settings.profile?.navn || "").split(" ")[0];
  const h = headline(d, activeUser() ? userLabel() : name, now.getHours());
  const l = layout();
  const raw = now.toLocaleDateString("da-DK", { weekday: "long", day: "numeric", month: "long" });
  const date = raw.charAt(0).toUpperCase() + raw.slice(1);
  let sugg = [];
  try { sugg = habitSuggestions(); } catch {}
  host.innerHTML = `
    <section class="dash-head has-hud">
      <div class="dash-hud" id="dashHud" aria-hidden="false"></div>
      <div class="dash-text">
      <div class="dash-date">${esc(date)}</div>
      <h1 class="dash-lead">${esc(h.lead)} <span>${esc(h.body)}</span></h1>
      <div class="hud-legend" id="hudLegend"></div>
      <div class="dash-actions">
        <button class="btn sm" data-go="chat">Spørg Jarvis</button>
        <button class="btn sub sm" data-go="voice">Tal</button>
        <button class="btn sub sm" data-go="reply">Svar på besked</button>
        <button class="btn ghost sm" id="dashEdit">${editing ? "Færdig" : "Tilpas"}</button>
      </div>
      </div>
    </section>
    ${!editing && sugg.length ? `<section class="dash-sugg" aria-label="Forslag"><h2>Jarvis har lagt mærke til</h2>${suggestionCards(sugg.slice(0, 2))}</section>` : ""}
    ${customWidgetsHtml()}
    <div class="dash-grid">${l.order.filter((k) => editing || !l.hidden.has(k)).map((k) => panel(k, d, l)).join("")}</div>`;
  wire(l);
  startHud();
  wireCustomWidgets(() => renderDashboard(host, { go }));
  if (sugg.length) wireSuggestions(host, sugg, () => renderDashboard(host, { go }));
  if (!editing && !l.hidden.has("server") && isConnected()) loadServer();
}

function panel(key, d, l) {
  const hidden = l.hidden.has(key);
  const tools = editing ? `<div class="dash-tools">
      <button class="x" data-move="${key}" data-dir="-1" aria-label="Flyt op">↑</button>
      <button class="x" data-move="${key}" data-dir="1" aria-label="Flyt ned">↓</button>
      <button class="btn ghost sm" data-toggle="${key}">${hidden ? "Vis" : "Skjul"}</button></div>` : "";
  return `<section class="dash-panel p-${key} ${hidden ? "is-hidden" : ""}" data-w="${key}">
    <header><h2>${WIDGETS[key]}</h2>${tools}</header>${hidden ? `<div class="muted">Skjult</div>` : BODY[key](d)}</section>`;
}

const BODY = {
  today(d) {
    if (!d.openCount) return empty("Ingen åbne opgaver.", "Tilføj opgave", "tasks");
    const row = (t) => {
      const late = t.due && t.due.slice(0, 10) < d.today;
      const due = t.due ? new Date(t.due).toLocaleDateString("da-DK", { day: "numeric", month: "short" }) : "";
      return `<li class="${late ? "late" : ""}"><span>${esc(t.title || t.text || "Opgave")}</span><time>${esc(due)}</time></li>`;
    };
    return `<ul class="dash-list">${d.upcoming.map(row).join("")}</ul>
      <button class="linkbtn" data-go="tasks">Alle ${d.openCount} åbne opgaver</button>`;
  },
  agents(d) {
    return `<div class="roster">${Object.entries(SPECIALISTS).map(([k, a]) => {
      const m = d.runStats[k];
      const act = m ? `${m.done} af ${m.steps} trin løst` : "ikke brugt endnu";
      return `<div class="station ${m ? "used" : ""}"><span class="st-light ${m?.failed ? "bad" : m ? "ok" : ""}"></span>
        <span class="st-name">${esc(SPECIALIST_SHORT[k] || a.name)}</span><span class="st-meta">${act}</span></div>`;
    }).join("")}</div>
    <button class="linkbtn" data-go="agents">Agent-oversigt</button>`;
  },
  runs(d) {
    if (!d.runs.length) return empty("Jarvis Manager har ikke kørt nogen opgaver endnu.", "Giv en opgave", "chat");
    const ST = { running: ["Kører", "acc"], done: ["Færdig", "ok"], partial: ["Delvist", "warn"], failed: ["Fejlede", "bad"], cancelled: ["Stoppet", ""], stale: ["Afbrudt", ""] };
    return `<ol class="timeline">${d.runs.map((r) => {
      const [txt, cls] = ST[r.status] || [r.status, ""];
      const when = r.startedAt ? new Date(r.startedAt).toLocaleString("da-DK", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "";
      return `<li class="${cls}"><div class="tl-title">${esc(r.goal || r.request || "Opgave")}</div>
        <div class="tl-meta"><span class="badge ${cls}">${txt}</span> ${esc(when)} · ${(r.steps || []).length} trin</div></li>`;
    }).join("")}</ol>`;
  },
  business(d) {
    if (!d.customers && !d.jobsToday.length && !d.unpaid.length) return empty("Ingen kunder eller fakturaer endnu.", "Åbn administration", "firma");
    return `<dl class="readouts">
      <div><dt>Vagter i dag</dt><dd>${d.jobsToday.length}</dd></div>
      <div><dt>Ubetalte fakturaer</dt><dd>${d.unpaid.length}</dd></div>
      <div><dt>Udestående inkl. moms</dt><dd>${d.unpaidSum ? money(d.unpaidSum) : "0 kr."}</dd></div>
      <div><dt>Kunder</dt><dd>${d.customers}</dd></div></dl>
      <button class="linkbtn" data-go="firma">Åbn administration</button>`;
  },
  chats(d) {
    if (!d.chats.length) return empty("Ingen samtaler endnu.", "Start en samtale", "chat");
    return `<ul class="dash-list chats">${d.chats.map((c) => `<li><button class="linkrow" data-chat="${esc(c.id)}">
      <span>${esc(c.title)}</span><small>${esc(AGENTS[c.agent]?.name || "")}</small></button></li>`).join("")}</ul>`;
  },
  server() {
    if (!isConnected()) {
      return `<p class="muted">Opgaver der kører på serveren og overlever, at du lukker appen. Kræver en konto.</p>
        <button class="btn sub sm" data-go="account">Log ind</button>`;
    }
    return `<div id="dashServer"><div class="muted">Henter…</div></div>`;
  },
};

function empty(text, cta, target) {
  return `<div class="dash-empty"><p>${esc(text)}</p><button class="btn sub sm" data-go="${target}">${esc(cta)}</button></div>`;
}

async function loadServer() {
  const el = $("#dashServer");
  if (!el) return;
  try {
    serverCache = await serverJobs.list();
    const list = serverCache.slice(0, 5);
    const u = cachedUser();
    const att = attention(serverCache);
    setAgentBadge(att.waiting.length);
    const banner = att.waiting.length ? `<button class="attn" data-go="agents"><b>${att.waiting.length} ${att.waiting.length === 1 ? "opgave venter" : "opgaver venter"} på din godkendelse</b><span>Se og beslut</span></button>` : "";
    el.innerHTML = banner + (list.length
      ? `<ul class="dash-list">${list.map((j) => {
          const [t, c] = JOB_STATUS[j.status] || [j.status, ""];
          return `<li><span>${esc(j.goal.slice(0, 80))}</span><span class="badge ${c}">${t}</span></li>`;
        }).join("")}</ul><button class="linkbtn" data-go="agents">Alle opgaver</button>`
      : `<div class="dash-empty"><p>Ingen server-opgaver endnu${u ? ` for ${esc(u.email)}` : ""}.</p><button class="btn sub sm" data-go="agents">Giv en agent en opgave</button></div>`);
    el.querySelectorAll("[data-go]").forEach((b) => (b.onclick = () => nav(b.dataset.go)));
  } catch (e) {
    el.innerHTML = `<div class="warnbox">${esc(e.message)}</div>`;
  }
}

function wire(l) {
  $$("[data-go]", host).forEach((b) => (b.onclick = () => nav(b.dataset.go)));
  $$("[data-chat]", host).forEach((b) => (b.onclick = () => { state.settings.currentConv = b.dataset.chat; save("settings"); nav("chat"); }));
  $("#dashEdit").onclick = () => { editing = !editing; renderDashboard(host, { go: nav }); };
  $$("[data-move]", host).forEach((b) => (b.onclick = () => {
    l.order = moveWidget(l.order, b.dataset.move, +b.dataset.dir); saveLayout(l); renderDashboard(host, { go: nav });
  }));
  $$("[data-toggle]", host).forEach((b) => (b.onclick = () => {
    const k = b.dataset.toggle; l.hidden.has(k) ? l.hidden.delete(k) : l.hidden.add(k); saveLayout(l); renderDashboard(host, { go: nav });
  }));
}


// ---------------- Den neurale kerne ----------------
let hud = null, hudTick = 0;

/** Ringe: opgaver løst, Manager-trin løst, Mac online. Ren funktion af tilstanden. */
export function hudRings(st, macOnline = null) {
  const tasks = st.tasks || [];
  const done = tasks.filter((t) => t.done).length;
  const runs = (st.runs || []).flatMap((r) => r.steps || []);
  const okSteps = runs.filter((x) => x.status === "done").length;
  const rings = [
    { label: "Opgaver løst", value: ringFill(done, tasks.length), text: tasks.length ? `${done}/${tasks.length} opgaver løst` : "Ingen opgaver" },
    { label: "Agent-trin løst", value: ringFill(okSteps, runs.length), text: runs.length ? `${okSteps}/${runs.length} agent-trin` : "Ingen agent-kørsler" },
  ];
  if (macOnline != null) rings.push({ label: "Mac", value: macOnline ? 1 : 0, text: macOnline ? "Mac online" : "Mac offline" });
  return rings;
}

function legend(rings) {
  const el = $("#hudLegend");
  if (el) el.innerHTML = rings.map((r) => `<span>${esc(r.text)}</span>`).join("");
}

function startHud() {
  hud?.destroy(); clearInterval(hudTick);
  const el = $("#dashHud");
  if (!el) return;
  let rings = hudRings(state);
  hud = mountHud(el, { rings });
  legend(rings);
  hudTick = setInterval(() => {
    if (!el.isConnected) { hud?.destroy(); hud = null; return clearInterval(hudTick); }
    hud.setMode(llm.busy ? "busy" : "idle");
  }, 400);
  if (isConnected()) serverDevices.list().then((ds) => {
    const active = ds.filter((d) => d.status === "active");
    if (!active.length || !el.isConnected) return;
    rings = hudRings(state, active.some((d) => d.online));
    hud?.setRings(rings); legend(rings);
  }).catch(() => {});
}


// ---------------- Dine kort (lavet i chatten) ----------------
/** Opgaver der matcher et ord (live). Ren funktion. */
export function filteredTasks(tasks, filter, limit = 6) {
  const f = String(filter || "").toLowerCase();
  return (tasks || []).filter((t) => !t.done && (!f || String(t.title || "").toLowerCase().includes(f))).slice(0, limit);
}

function widgetBody(w) {
  if (w.kind === "note") return `<div class="content">${md(w.text || "")}</div>`;
  if (w.kind === "stat") return `<div class="cw-stat"><b>${esc(w.value || "–")}</b><span>${esc(w.label || "")}</span></div>`;
  if (w.kind === "checklist") return `<ul class="cw-check">${(w.items || []).map((it, i) => `<li><label><input type="checkbox" data-cw-check="${esc(w.id)}:${i}" ${it.done ? "checked" : ""}/> ${esc(it.t)}</label></li>`).join("")}</ul>`;
  if (w.kind === "links") return `<div class="cw-links">${(w.items || []).map((x) => {
    const l = parseLink(x);
    return l.url ? `<a class="btn sub sm" href="${esc(l.url)}" target="_blank" rel="noopener">${esc(l.name)}</a>`
      : l.page ? `<button class="btn sub sm" data-go="${esc(l.page)}" type="button">${esc(l.name)}</button>` : `<span class="muted">${esc(l.name)}</span>`;
  }).join("")}</div>`;
  if (w.kind === "tasks") {
    const list = filteredTasks(state.tasks, w.filter);
    return list.length ? `<ul class="dash-list">${list.map((t) => `<li><span>${esc(t.title)}</span><time>${t.due ? esc(new Date(t.due).toLocaleDateString("da-DK", { day: "numeric", month: "short" })) : ""}</time></li>`).join("")}</ul>`
      : `<div class="muted">Ingen åbne opgaver${w.filter ? ` med “${esc(w.filter)}”` : ""}.</div>`;
  }
  return "";
}

function customWidgetsHtml() {
  const ws = state.settings.customWidgets || [];
  if (!ws.length) return "";
  return `<section class="cw-grid" aria-label="Dine kort">${ws.map((w) => `
    <article class="dash-panel cw" data-cw="${esc(w.id)}"><header><h2>${esc(w.title)}</h2>
      <button class="x" data-cw-del="${esc(w.id)}" aria-label="Fjern kortet ${esc(w.title)}" type="button">×</button></header>${widgetBody(w)}</article>`).join("")}</section>`;
}

function wireCustomWidgets(redraw) {
  $$("[data-cw-del]", host).forEach((b) => (b.onclick = () => {
    if (!confirm("Fjern kortet fra forsiden?")) return;
    state.settings.customWidgets = (state.settings.customWidgets || []).filter((w) => w.id !== b.dataset.cwDel);
    save("settings"); redraw();
  }));
  $$("[data-cw-check]", host).forEach((c) => (c.onchange = () => {
    const [id, i] = c.dataset.cwCheck.split(":");
    const w = (state.settings.customWidgets || []).find((x) => x.id === id);
    if (w?.items?.[+i]) { w.items[+i].done = c.checked; save("settings"); }
  }));
}
