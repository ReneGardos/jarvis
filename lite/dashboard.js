// Kommandocentral: overblik bygget KUN af rigtige data på enheden (+ serverens jobs når du er logget ind).
// Ingen tal opfindes: mangler der data, vises en tom tilstand med en vej videre.
import { homeCardHTML, wireHomeCard } from "./forbind-ui.js";
import { newestId, newsCardHTML, nudgeHTML } from "./whatsnew.js";
import { $, $$, AGENTS, activeUser, esc, save, state, toast, userLabel } from "./core.js";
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
import { ringFill } from "./hud.js";
import { mountOrb } from "./orb.js";
import * as Pulse from "./pulse.js";
import { devices as serverDevices } from "./account.js";
import { md } from "./md.js";
import { parseLink, WIDGET_KINDS, widgetFrom } from "./chat-actions.js";
import { thumbSVG } from "./cad-projects.js";
import { areaChart, computeKpis, donut, fitCharts, icon, kpiStrip, monthly } from "./dash-pro.js";
import { getUniverse, insights, listUniverses } from "./univers.js";
import { ic, hasIcon } from "./icons.js";
import { runWidgetAsk, widgetAsk } from "./widget-chat.js";
import { billFrom, brief, briefCardHtml, briefError, loadBrief, onBrief, wantMail } from "./mail-brief.js";
import { dashOwner, isPrimaryViewer, myWidgets } from "./who.js";
import { buildMyDashboard, ctxFor, dropCache, hydrateLib, libBody, openCatalog, openConfig, quickAdd, refreshWidget, snack } from "./widget-ui.js";
import { cardTarget, openCardPage } from "./card-page.js";
import { DETAIL, mountDetail } from "./widget-detail.js";
import { haptic } from "./native.js";
import { panelLayout } from "./command.js";
import { askHere, mountDayHome, Talk } from "./day-ui.js";
import { runningVersion } from "./update.js";
import { LIB } from "./widget-lib.js";
import { topPlaces } from "./patterns.js";
import { catalogItems } from "./menu-layout.js";
import { HEIGHTS, defaultSize } from "./dash-layout.js";
import { COLS, DEVICES, PREVIEW_WIDTH, clampSize, deviceOf, dragFree, freeFromRects, freeHeight, normalize, reorder, store, symmetric, toggleIn } from "./dash-layout.js";

export const WIDGETS = {
  quick: "Genveje",
  kpis: "Nøgletal",
  today: "I dag",
  inbox: "Mail-assistent",
  money: "Omsætning",
  invoices: "Fakturaer",
  agents: "Agenter",
  runs: "Seneste kørsler",
  business: "Firma",
  chats: "Samtaler",
  server: "Server-opgaver",
  universer: "Universer",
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

/** Faste kort uden indhold skjules, indtil der er noget i dem (vises stadig i redigering). Ren funktion. */
/** På forsiden viser kontrolcenteret allerede agenterne – så står kortet "Agenter" ikke to gange. */
function shownInControl(key) {
  if (key === "kpis" && host?.id === "dashHome" && !editing && state.settings.kcHome === false) return true;   // tallene står ved kernen
  if (key !== "agents" || host?.id !== "dashHome" || state.settings.kcHome === false) return false;
  return panelLayout(state.settings.kcLayout?.[dashOwner()]).shown.includes("agents");
}
export function isEmptyCard(key, d) {
  if (key === "kpis") return !kpisWorthShowing(computeKpis(state, new Date()));
  if (key === "chats") return !d.chats.length;
  if (key === "runs") return !d.runs.length;
  if (key === "server") return !isConnected();
  return false;
}

/** Det der kræver opmærksomhed, som små knapper under hilsenen. Ren funktion. */
export function attentionPills(d) {
  const p = [];
  if (d.overdue.length) p.push({ text: `${d.overdue.length} overskredet`, go: "tasks", tone: "bad" });
  if (d.dueToday.length) p.push({ text: `${d.dueToday.length} forfalder i dag`, go: "tasks", tone: "warn" });
  if (d.jobsToday.length) p.push({ text: `${d.jobsToday.length} ${d.jobsToday.length === 1 ? "vagt" : "vagter"} i dag`, go: "firma", tone: "acc" });
  if (d.unpaid.length) p.push({ text: `${d.unpaid.length} ubetalt${d.unpaid.length === 1 ? "" : "e"}`, go: "firma", tone: "warn" });
  return p;
}

/** Nye standardkort lægges lige efter "I dag" én gang, i stedet for nederst. Ren funktion. */
export function placeNewCards(order, fresh = ["inbox", "money", "invoices"], seen = [], anchor = "today") {
  const add = fresh.filter((k) => !seen.includes(k) && order.includes(k));
  if (!add.length) return order;
  const rest = order.filter((k) => !add.includes(k));
  const at = anchor ? Math.max(0, rest.indexOf(anchor) + 1) : 0;
  return [...rest.slice(0, at), ...add, ...rest.slice(at)];
}

// ---------------- tilpasning pr. bruger og skærmtype ----------------
const layoutKey = () => dashOwner();
export const cwKey = (w) => "cw:" + w.id;
const customOf = (key) => myWidgets(state.settings.customWidgets).find((w) => cwKey(w) === key);
export function allKeys() { return [...Object.keys(WIDGETS), ...myWidgets(state.settings.customWidgets).map(cwKey)]; }
const titleOf = (k) => WIDGETS[k] || customOf(k)?.title || k;
let editDevice = null;                       // hvilken skærmtype der redigeres (null = den du sidder på)
const screenDevice = () => deviceOf(typeof window !== "undefined" ? window.innerWidth : 1200);
const curDevice = () => editDevice || screenDevice();
export function layout(device = curDevice()) {
  const all = state.settings.dashboard || {};
  // Hovedbrugeren arver forsiden fra før der var konti; nye brugere starter med standardforsiden.
  const raw = all[layoutKey()] || (isPrimaryViewer() ? all.owner || all[activeUser()?.id] : null);
  const l = normalize(raw, allKeys(), device);
  // Nye egne kort lægges øverst (som på iPhone), så man ser dem med det samme.
  const saved = raw?.[device]?.order || (raw?.order ? raw.order : []);
  {
    const fresh = l.order.filter((k) => k.startsWith("cw:") && !saved.includes(k));
    if (fresh.length) { l.order = [...fresh.reverse(), ...l.order.filter((k) => !fresh.includes(k))]; saveLayout(l, device); }
  }
  const seen = state.settings.dashCardsSeen?.[device] || [];
  // Genveje og nøgletal var faste felter øverst; nu er de kort, der kan flyttes – de starter øverst.
  let order = placeNewCards(l.order, ["quick", "kpis"], seen, null);
  if (order !== l.order) {
    l.order = order;
    state.settings.dashCardsSeen = { ...(state.settings.dashCardsSeen || {}), [device]: [...new Set([...seen, "quick", "kpis"])] };
    saveLayout(l, device);
  }
  const seen3 = state.settings.dashCardsSeen?.[device] || [];
  order = placeNewCards(l.order, ["universer"], seen3, "today");
  if (order !== l.order) {
    l.order = order;
    state.settings.dashCardsSeen = { ...(state.settings.dashCardsSeen || {}), [device]: [...new Set([...seen3, "universer"])] };
    saveLayout(l, device);
  }
  const seen2 = state.settings.dashCardsSeen?.[device] || [];
  order = placeNewCards(l.order, ["inbox", "money", "invoices"], seen2);
  if (order !== l.order) {
    l.order = order;
    state.settings.dashCardsSeen = { ...(state.settings.dashCardsSeen || {}), [device]: [...new Set([...seen2, "inbox", "money", "invoices"])] };
    saveLayout(l, device);
  }
  return l;
}
function saveLayout(l, device = curDevice()) {
  const all = state.settings.dashboard || {};
  state.settings.dashboard = { ...all, [layoutKey()]: store(all[layoutKey()], device, l) };
  save("settings");
}
/** Vis eller skjul et kort på forsiden på alle skærmtyper (bruges af chatten: "læg min indbakke på forsiden"). */
export function setCardShown(key, shown) {
  for (const dev of Object.keys(DEVICES)) {
    const l = layout(dev);
    l.hidden = shown ? l.hidden.filter((k) => k !== key) : [...new Set([...l.hidden, key])];
    if (shown) l.collapsed = l.collapsed.filter((k) => k !== key);
    saveLayout(l, dev);
  }
}
export const cardTitle = (k) => titleOf(k);

export function moveWidget(order, key, dir) {
  const o = order.slice(), i = o.indexOf(key), j = i + dir;
  if (i < 0 || j < 0 || j >= o.length) return o;
  [o[i], o[j]] = [o[j], o[i]];
  return o;
}

// ---------------- visning ----------------
let host, nav, editing = false, serverCache = null;


/** Nøgletal kun når der er noget at vise – fire nuller er bare støj. */
export function kpisWorthShowing(k) {
  try { return !!(k.hasBusiness || k.unpaid?.count || k.tasks?.open || k.tasks?.done14 || k.week?.count || isConnected()); } catch { return true; }
}
/** "Fortsæt hvor du slap": seneste tegning, ejendom og samtale. */
function resumeHTML() {
  const items = [];
  const p = (state.settings.cadProjects || [])[0];
  if (p?.model?.walls?.length) items.push(`<button type="button" class="rs-item" data-resume="cad" data-id="${esc(p.id)}"><span class="rs-thumb">${thumbSVG(p.model, 44)}</span><span class="rs-txt"><small>Tegning</small><b>${esc(p.name)}</b></span></button>`);
  const adr = state.settings.ejendom?.hist?.[0] || state.settings.ejendom?.adresse;
  if (adr) items.push(`<button type="button" class="rs-item" data-resume="bolig"><span class="rs-thumb rs-ic">${icon("home")}</span><span class="rs-txt"><small>Ejendomsmappe</small><b>${esc(String(adr).split(",")[0])}</b></span></button>`);
  const c = (state.conversations || []).find((x) => (x.messages || []).length && !x.temp);
  if (c) items.push(`<button type="button" class="rs-item" data-resume="chat" data-id="${esc(c.id)}"><span class="rs-thumb rs-ic">${icon("chat")}</span><span class="rs-txt"><small>Samtale</small><b>${esc(c.title || "Samtale")}</b></span></button>`);
  return items.length ? `<section class="dash-resume" aria-label="Fortsæt hvor du slap"><h2>Fortsæt hvor du slap</h2><div class="rs-list">${items.join("")}</div></section>` : "";
}
function wireResume() {
  $$("[data-resume]", host).forEach((b) => (b.onclick = () => {
    const k = b.dataset.resume;
    if (k === "cad") { const p = (state.settings.cadProjects || []).find((x) => x.id === b.dataset.id); if (p) { state.settings.cadProjectId = p.id; state.settings.cadModel = p.model; save("settings"); } nav("tegning"); }
    else if (k === "chat") { state.settings.currentConv = b.dataset.id; save("settings"); nav("chat"); }
    else nav(k);
  }));
}

export function renderDashboard(mount, { go }) {
  host = mount; nav = go; host.classList.add("dash-v4");
  const now = new Date();
  const d = computeDashboard(state, now);
  const name = (state.settings.profile?.navn || "").split(" ")[0];
  const h = headline(d, activeUser() ? userLabel() : name, now.getHours());
  const l = layout();
  const pills = attentionPills(d);
  const kpis = computeKpis(state, now);
  if (!editing) editDevice = null;
  const raw = now.toLocaleDateString("da-DK", { weekday: "long", day: "numeric", month: "long" });
  const date = raw.charAt(0).toUpperCase() + raw.slice(1);
  let sugg = [];
  try { sugg = habitSuggestions(); } catch {}
  // Højst ÉT "kom i gang"-kort ad gangen: Kom i gang → Nyt i Jarvis → Gør forsiden din
  const wlHTML = !state.settings.wlStarted && !myWidgets(state.settings.customWidgets).some((w) => w.kind === "lib") ? nudgeHTML({ label: "Gør forsiden din", title: "Lad Jarvis bygge den", closeId: "wlNo", closeLabel: "Ikke nu",
    body: `<p>Jarvis kan selv finde vejret der hvor du er, elprisen i dit område, dit GitHub-projekt og dine tal – og lægge det på her.</p><button class="btn sm" id="wlBuild" type="button">Byg min forside</button><button class="btn ghost sm" id="wlPick" type="button">Vælg selv</button>` }) : "";
  const promo = homeCardHTML() || newsCardHTML(state.settings.newsSeen, 1) || wlHTML;
  // Stationer: kun i den symmetriske visning og ikke under redigering (der skal alle kort kunne ses og flyttes)
  const shown = l.order.filter((k) => !l.hidden.includes(k) && !shownInControl(k) && (editing || !isEmptyCard(k, d)));
  const catOf = (k) => LIB[customOf(k)?.type]?.cat || "";
  const sta = editing || l.mode !== "grid" ? { cur: "alt", tabs: [] } : stationTabs(shown, state.settings.dashStation?.[curDevice()], catOf, { penge: kpis.unpaid.overdue > 0, agenter: Pulse.pulse.waiting > 0 });
  host.innerHTML = `
    ${editing ? `<section class="dash-head has-hud pro">
          <div class="dash-hud" id="dashHud" aria-hidden="false"></div>
          <div class="dash-text">
          <div class="dash-date">${esc(date)}</div>
          <h1 class="dash-lead">${esc(h.lead)} <span class="dash-body">${esc(h.body)}</span></h1>
          ${pills.length ? `<div class="dash-pills">${pills.map((x) => `<button type="button" class="pill ${x.tone}" data-go="${x.go}">${esc(x.text)}</button>`).join("")}</div>` : `<div class="dash-pills"><span class="pill ok">Intet presserende</span></div>`}
          <div class="hud-legend" id="hudLegend"></div>
          <div class="sysbar" id="sysbar" aria-live="off"></div>
          <form class="cmdbar" id="cmdbar" role="search">
            ${icon("search", "ic cmd-ic")}
            <input id="cmdIn" type="text" autocomplete="off" enterkeyhint="send" aria-label="Spørg Jarvis eller skriv hvad du vil se på forsiden"
              placeholder="Spørg Jarvis"/>
            <button type="button" class="cmd-mic cmd-3d" id="kcGo" aria-label="Åbn Kontrolcenteret" title="Kontrolcenter: hele Jarvis på én skærm">${icon("pulse")}</button>
            <button type="button" class="cmd-mic cmd-3d" id="holoGo" aria-label="Åbn Holo-rummet (3D)" title="Holo-rum: dine kort i 3D">${icon("cube")}</button>
            <button type="button" class="cmd-mic" data-go="voice" aria-label="Tal med Jarvis">${icon("mic")}</button>
          </form>
          <div class="dash-actions">
            <button class="btn ghost sm" id="dashAdd">+ Tilføj kort</button>
            <button class="btn ghost sm" id="dashEdit">${editing ? "Færdig" : "Tilpas"}</button>
          </div>
          </div>
        </section>` : `<section class="rx" id="rxHome" aria-label="Din dag">
      <div class="rx-top"><h1>${esc(h.lead.replace(/\.$/, ""))}</h1><span>${esc(date)}</span><button type="button" class="rx-edit" data-editdash>Tilpas</button></div>
      <div class="ck-left"><div class="ck-hud"><div class="ck-side" data-ck="l"></div><div class="rx-stage"><div data-rx="ring"></div><div class="rx-orb" id="dashHud"></div></div><div class="ck-side" data-ck="r"></div></div>
        <button type="button" class="ck-say" data-ck="say"></button><div id="rxTalk"></div></div>
      <div data-rx="body"></div>
      <form class="cmdbar" id="cmdbar" role="search">
        ${icon("search", "ic cmd-ic")}
        <input id="cmdIn" type="text" autocomplete="off" enterkeyhint="send" aria-label="Spørg Jarvis eller skriv hvad du vil se på forsiden"
          placeholder="Spørg Jarvis"/>
        <button type="button" class="cmd-mic cmd-3d" id="kcGo" aria-label="Åbn Kontrolcenteret" title="Kontrolcenter: hele Jarvis på én skærm">${icon("pulse")}</button>
        <button type="button" class="cmd-mic cmd-3d" id="holoGo" aria-label="Åbn Holo-rummet (3D)" title="Holo-rum: dine kort i 3D">${icon("cube")}</button>
        <button type="button" class="cmd-mic" data-go="voice" aria-label="Tal med Jarvis">${icon("mic")}</button>
      </form>
    </section>`}
    ${!editing ? resumeHTML() : ""}
    ${!editing ? promo : ""}

    ${editing ? editBar(l) : ""}
    <div class="dash-stage ${editing ? "editing" : ""}" ${editing && editDevice && PREVIEW_WIDTH[editDevice] ? `style="max-width:${PREVIEW_WIDTH[editDevice]}px"` : ""}>
    ${sta.tabs.length && shown.includes("quick") ? panel("quick", d, l) : ""}
    ${sta.tabs.length ? `<nav class="dash-sta" role="tablist" aria-label="Vælg, hvilke kort du ser">${sta.tabs.map((t) => `<button type="button" role="tab" data-sta="${t.id}" aria-selected="${t.id === sta.cur}">${esc(t.label)}${t.dot ? `<i aria-label="kræver noget"></i>` : ""}<small>${t.n}</small></button>`).join("")}</nav>` : ""}
      <div class="dash-grid ${l.mode === "free" ? "free" : "packed"}" id="dashGrid" data-cols="${COLS[curDevice()]}">
        ${shown.filter((k) => (!sta.tabs.length || k !== "quick") && (sta.cur === "alt" || !stationOf(k, catOf(k)) || stationOf(k, catOf(k)) === sta.cur)).map((k) => panel(k, d, l)).join("")}
        ${l.mode === "grid" ? `<button type="button" class="dash-add-tile" id="dashAddTile"><b>+ Tilføj kort</b><span>Vejr, nyheder, grafer, mail, mål – eller skriv hvad du vil se</span></button>` : ""}</div></div>
    ${!editing && sugg.length ? `<section class="dash-sugg" aria-label="Forslag"><h2>Jarvis har lagt mærke til</h2>${suggestionCards(sugg.slice(0, 2))}</section>` : ""}
      ${editing ? `<div class="dash-dock" role="toolbar" aria-label="Redigér forsiden"><button type="button" class="btn sub" data-addcard>+ Tilføj</button><button type="button" class="dash-done btn" id="dashDone">✓ Færdig</button></div>` : ""}
      ${editing ? "" : `<div class="dash-foot"><button type="button" class="btn sub" data-editdash>✎ Tilpas forsiden</button><button type="button" class="btn sub" data-addcard>+ Tilføj kort</button></div>
      <p class="dash-hint muted">Tryk på et kort for at åbne det · hold fingeren på det for at flytte, ændre størrelse eller fjerne det.<br><span class="dash-ver">Jarvis ${runningVersion() ? "v" + runningVersion() : ""}</span></p>`}`;
  wire(l);
  if (!editing) mountDayHome(host.querySelector("#rxHome"), { go: nav });
  host.querySelector("#wnClose")?.addEventListener("click", () => { state.settings.newsSeen = newestId(); save("settings"); renderDashboard(host, { go }); });
  host.querySelectorAll("[data-wn-go]").forEach((b) => (b.onclick = () => go?.(b.dataset.wnGo)));
  $$(".dash-panel", host).forEach((p, i) => p.style.setProperty("--i", i));
  startHud();
  wireCustomWidgets(() => renderDashboard(host, { go }));
  hydrateLib(host, go);
  if (sugg.length) wireSuggestions(host, sugg, () => renderDashboard(host, { go }));
  if (!editing && !l.hidden.includes("server") && isConnected()) loadServer();
  if (!editing && isConnected()) loadInbox();
  requestAnimationFrame(() => { fitCharts(host); packGrid(); });
  watchPack();
  if (!chartObs && typeof ResizeObserver !== "undefined") { let t; chartObs = new ResizeObserver(() => { clearTimeout(t); t = setTimeout(() => host?.isConnected && fitCharts(host), 120); }); }
  chartObs?.disconnect(); chartObs?.observe(host);
  if (l.mode === "free") requestAnimationFrame(() => fitFree(l));
}

function panel(key, d, l) {
  const collapsed = l.collapsed.includes(key);
  const size = clampSize(l.size[key] || defaultSize(key, curDevice()), COLS[curDevice()]);
  const hgt = l.height?.[key] || "normal";
  const free = l.mode === "free" && l.pos[key];
  const style = free ? `style="left:${l.pos[key].x}%;top:${l.pos[key].y}px;width:${l.pos[key].w}%"` : `style="grid-column:span ${size}"`;
  const cw = WIDGETS[key] ? null : customOf(key);
  const body = WIDGETS[key] ? BODY[key](d) : widgetBody(cw || {});
  const tools = editing ? `<div class="dash-tools">
      <button class="x" data-move="${esc(key)}" data-dir="-1" aria-label="Flyt ${esc(titleOf(key))} frem" type="button">↑</button>
      <button class="x" data-move="${esc(key)}" data-dir="1" aria-label="Flyt ${esc(titleOf(key))} tilbage" type="button">↓</button>
      ${l.mode === "grid" && COLS[curDevice()] > 1 ? `<button class="x size" data-size="${esc(key)}" aria-label="Skift bredde (nu ${size})" type="button">${curDevice() === "mobile" ? ["", "½", "1"][size] : ["", "S", "M", "L"][size]}</button>` : ""}
      ${cw && LIB[cw.type]?.fields?.length ? `<button class="x" data-lib-edit="${esc(cw.id)}" aria-label="Redigér ${esc(titleOf(key))}" type="button">✎</button>` : ""}
      <button class="x" data-hide="${esc(key)}" aria-label="Tag ${esc(titleOf(key))} af forsiden" type="button">×</button>
      ${cw ? `<button class="x" data-del="${esc(cw.id)}" aria-label="Slet ${esc(titleOf(key))}" type="button">🗑</button>` : ""}</div>`
    : `<div class="dash-tools">${cw?.kind === "lib" && !LIB[cw.type]?.local ? `<button class="x" data-lib-refresh="${esc(cw.id)}" aria-label="Opdatér ${esc(titleOf(key))}" title="Opdatér" type="button">↻</button>` : ""}
      <button class="x card-menu" data-menu="${esc(key)}" aria-haspopup="menu" aria-label="Muligheder for ${esc(titleOf(key))}" title="Redigér, flyt, slet" type="button">⋯</button></div>`;
  const minus = editing ? `<button type="button" class="dash-minus" data-minus="${esc(key)}" aria-label="${cw ? "Slet" : "Fjern"} ${esc(titleOf(key))}" title="${cw ? "Slet kortet" : "Fjern fra forsiden"}">−</button>` : "";
  return `<section class="dash-panel p-${esc(key.replace(":", "-"))} h-${hgt} ${size === 1 && COLS[curDevice()] > 1 ? "is-narrow" : ""} ${collapsed ? "is-collapsed" : ""} ${free ? "is-free" : ""}" data-w="${esc(key)}" ${style}>
    <header ${editing ? `class="grip" data-grip="${esc(key)}" title="Træk for at flytte"` : ""}>
      ${editing || collapsed ? `<button class="fold" data-fold="${esc(key)}" aria-expanded="${!collapsed}" aria-label="${collapsed ? "Fold ud" : "Fold sammen"}: ${esc(titleOf(key))}" type="button">${collapsed ? "▸" : "▾"}</button>` : ""}
      <span class="card-ic">${icon(cw ? (cw.type || cw.kind) : key)}</span>
      <h2>${esc(titleOf(key))}</h2>${tools}</header>${minus}
    ${collapsed ? "" : `<div class="dash-body">${body}</div>`}
    ${editing && l.mode === "free" ? `<span class="resize" data-resize="${esc(key)}" aria-hidden="true"></span>` : ""}
    ${editing && l.mode === "grid" ? `<span class="gresize" data-gresize="${esc(key)}" title="Træk for at ændre størrelse" aria-hidden="true"></span>` : ""}</section>`;
}

function editBar(l) {
  const dev = curDevice();
  return `<div class="dash-editbar card" role="toolbar" aria-label="Redigér forsiden">
    <div class="segment" role="tablist" aria-label="Skærm">${Object.entries(DEVICES).map(([k, v]) => `<button type="button" data-dev="${k}" class="${k === dev ? "on" : ""}">${v}</button>`).join("")}</div>
    <div class="segment" role="radiogroup" aria-label="Placering">
      <button type="button" data-lmode="grid" class="${l.mode === "grid" ? "on" : ""}">Symmetrisk</button>
      <button type="button" data-lmode="free" class="${l.mode === "free" ? "on" : ""}">Fri placering</button></div>
    <button type="button" class="btn sm" data-addcard>+ Tilføj kort</button>
    <span class="muted" style="font-size:12px">Træk i kortenes top for at flytte${l.mode === "free" ? ", træk i hjørnet for bredde" : ""}.</span>
  </div>`;
}

const QUICK_LINKS = [["chat", "chat", "Ny chat"], ["live", "pulse", "Live"], ["tegning", "ruler", "Tegning"], ["bolig", "home", "Ejendom"], ["print3d", "box", "3D-print"], ["tasks", "check", "Opgaver"], ["code", "code", "Webstudie"], ["grafik", "image", "Design"], ["mail", "mail", "Mail"]];
/** Navn og ikon på et sted i Jarvis (en side eller et værktøj fra menuen), eller null hvis det ikke kendes. */
const PLACES = { agents: ["bot", "Agenter"], firma: ["spray", "Firma"], indbakke: ["mail", "Indbakke"], dag: ["calendar", "Din dag"], bills: ["file", "Regninger"], know: ["book", "Viden"], command: ["pulse", "Kontrolcenter"], voice: ["mic", "Tale"], company: ["bot", "Agenter"] };
function placeInfo(key) {
  const q = QUICK_LINKS.find((x) => x[0] === key); if (q) return [q[1], q[2]];
  if (PLACES[key]) return PLACES[key];
  let i = null; try { i = catalogItems().find((x) => x.id === key); } catch {}
  return i ? [(/data-ic="([a-z0-9-]+)"/.exec(i.html) || [])[1] || "spark", i.label] : null;
}
/**
 * Genvejene på forsiden: dine egne mest brugte steder først (højst fire), derefter de faste. Intet står to gange.
 * info(key) → [ikon, navn] eller null. → [[sted, ikon, navn, erDit]]. Ren funktion.
 */
export function quickLinks(events, info, now = Date.now()) {
  const mine = topPlaces(events, { now, n: 8 }).map((p) => [p.key, info(p.key)]).filter(([, i]) => i).slice(0, 4).map(([k, i]) => [k, i[0], i[1], true]);
  return [...mine, ...QUICK_LINKS.filter((q) => !mine.some((m) => m[0] === q[0])).map((q) => [...q, false])];
}

// ---------------- Stationer: forsiden viser én gruppe kort ad gangen i stedet for én lang side ----------------
export const STATIONS = [["nu", "Overblik"], ["penge", "Penge"], ["agenter", "Agenter"], ["post", "Indbakke"], ["mine", "Mine kort"]];
const STATION_OF = { today: "nu", chats: "nu", universer: "nu", kpis: "penge", money: "penge", invoices: "penge", business: "penge", agents: "agenter", runs: "agenter", server: "agenter", inbox: "post" };
/** Hvilken station et kort hører til. Genveje (quick) står altid fremme (null). cat = kortets kategori for egne kort. Ren funktion. */
export const stationOf = (key, cat = "") => (key === "quick" ? null : STATION_OF[key] || (cat === "ana" || cat === "salg" ? "penge" : "mine"));
/**
 * Fanerne over kortene: kun stationer med kort i, og "Alt" til sidst. Færre end to stationer → ingen faner.
 * keys = de kort, der vises; catOf(key) = kategori for egne kort; dots = { station: true } for dem, der kræver noget.
 * → { cur, tabs: [{ id, label, n, dot }] }. Ren funktion.
 */
export function stationTabs(keys, want, catOf = () => "", dots = {}) {
  const n = {}; for (const k of keys) { const s = stationOf(k, catOf(k)); if (s) n[s] = (n[s] || 0) + 1; }
  const tabs = STATIONS.filter(([id]) => n[id]).map(([id, label]) => ({ id, label, n: n[id], dot: !!dots[id] }));
  if (tabs.length < 2) return { cur: "alt", tabs: [] };
  tabs.push({ id: "alt", label: "Alt", n: keys.filter((k) => k !== "quick").length, dot: false });
  return { cur: tabs.some((t) => t.id === want) ? want : tabs[0].id, tabs };
}

/** Kortet "Universer" på forsiden: hvert univers med det vigtigste lige nu fra Jarvis' overblik. */
function universerCard() {
  const store = state.settings.universer || {}, today = dayKey(new Date());
  const rows = listUniverses(store).slice(0, 6).map((x) => {
    const u = getUniverse(store, x.id) || x;
    const tools = (u.tiles || []).filter((t) => t.kind === "tool" || t.kind === "calc").map((t) => t.ref);
    const top = insights({ navn: u.navn, tekst: u.tekst, egen: !u.indbygget, tools, cases: state.cases, alerts: state.settings.trader?.alerts, tasks: state.tasks,
      results: (store.results || {})[x.id] || {}, watch: state.settings.firmaWatch, today, paper: {} })[0];
    return `<button type="button" class="dash-univ" data-go="univ:${esc(x.id)}" style="--u:${esc(u.farve || x.farve)}">
      <span class="dash-univ-ic">${ic(hasIcon(u.ikon) ? u.ikon : "spark", 18)}</span>
      <span class="dash-univ-tx"><b>${esc(u.navn)}</b><small${top?.tone ? ` class="t-${top.tone}"` : ""}>${esc(top?.tekst || u.tekst || "")}</small></span>
      <span class="dash-univ-go">${ic("chevright", 16)}</span></button>`;
  });
  return `<div class="dash-univs">${rows.join("")}</div><button class="linkbtn" data-go="univ:ny">Nyt univers</button>`;
}

const BODY = {
  universer: () => universerCard(),
  quick: () => `<nav class="dash-quick in-card" aria-label="Genveje">${quickLinks(state.activity || [], placeInfo).map(([g, ic, l, mit]) => `<button type="button" data-go="${esc(g)}"${mit ? ' class="mit" title="Et af dine mest brugte steder"' : ""}>${icon(ic)}<span>${esc(l)}</span></button>`).join("")}</nav>`,
  kpis: () => kpiStrip(computeKpis(state, new Date()), { mailUnread: isConnected() ? null : "off" }),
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
    const used = Object.keys(SPECIALISTS).filter((k) => d.runStats[k]), idle = Object.keys(SPECIALISTS).filter((k) => !d.runStats[k]);
    if (used.length) return `<div class="roster">${used.map((k) => {
      const m = d.runStats[k], a = SPECIALISTS[k], rate = Math.round((m.done / m.steps) * 100);
      return `<div class="station used"><span class="st-light ${m.failed ? "bad" : "ok"}"></span>
        <span class="st-name">${esc(SPECIALIST_SHORT[k] || a.name)}</span><span class="st-meta">${m.done}/${m.steps} trin · ${rate} %</span>
        <span class="st-bar"><i style="width:${rate}%"></i></span></div>`;
    }).join("")}</div>
      ${idle.length ? `<p class="muted st-idle">Klar: ${idle.map((k) => esc(SPECIALIST_SHORT[k] || SPECIALISTS[k].name)).join(", ")}</p>` : ""}
      <button class="linkbtn" data-go="agents">Agent-oversigt</button>`;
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
    if (!d.customers && !d.jobsToday.length && !d.unpaid.length) return empty("Ingen kunder eller fakturaer endnu.", "Åbn Firma", "firma");
    return `<dl class="readouts">
      <div><dt>Vagter i dag</dt><dd>${d.jobsToday.length}</dd></div>
      <div><dt>Ubetalte fakturaer</dt><dd>${d.unpaid.length}</dd></div>
      <div><dt>Udestående inkl. moms</dt><dd>${d.unpaidSum ? money(d.unpaidSum) : "0 kr."}</dd></div>
      <div><dt>Kunder</dt><dd>${d.customers}</dd></div></dl>
      <button class="linkbtn" data-go="firma">Åbn Firma</button>`;
  },
  inbox() {
    if (!isConnected()) return empty("Jarvis holder øje med din mail og finder det, der kræver dig. Log ind og forbind din mail.", "Forbind mail", "mail");
    return `<div id="dashInbox">${briefCardHtml(brief(), { error: briefError() })}</div>`;
  },
  money() {
    const m = monthly(state.business, new Date(), 6);
    const total = m.reduce((a, x) => a + x.sum, 0);
    if (!total) return empty("Når du sender fakturaer, ser du omsætningen måned for måned her.", "Åbn Firma", "firma");
    const paid = m.reduce((a, x) => a + x.paid, 0), cur = m[m.length - 1];
    return `<div class="money-head"><div><span class="kpi-label">Denne måned</span><b>${Math.round(cur.sum).toLocaleString("da-DK")} kr.</b></div>
      <div><span class="kpi-label">6 måneder</span><b>${Math.round(total).toLocaleString("da-DK")} kr.</b></div>
      <div><span class="kpi-label">Betalt</span><b>${Math.round((paid / total) * 100)} %</b></div></div>
      ${areaChart([{ name: "Faktureret", values: m.map((x) => x.sum), cls: "s0" }, { name: "Betalt", values: m.map((x) => x.paid), cls: "s1" }], m.map((x) => x.label))}`;
  },
  invoices() {
    const inv = state.business?.invoices || [];
    if (!inv.length) return empty("Ingen fakturaer endnu.", "Lav en faktura", "firma");
    const tot = (i) => (i.linjer || []).reduce((a, l) => a + (+l.antal || 0) * (+l.pris || 0), 0) * 1.25;
    const by = (st) => inv.filter((i) => i.status === st).reduce((a, i) => a + tot(i), 0);
    const unpaid = inv.filter((i) => i.status === "sendt").sort((a, b) => (a.dato || "").localeCompare(b.dato || ""));
    const frist = state.settings.company?.frist || 8;
    const name = (id) => (state.business.customers || []).find((c) => c.id === id)?.navn || "Kunde";
    return donut([{ label: "Betalt", value: by("betalt"), cls: "ok" }, { label: "Sendt", value: by("sendt"), cls: "warn" }, { label: "Kladde", value: by("kladde"), cls: "mute" }],
      { center: String(unpaid.length), sub: unpaid.length === 1 ? "ubetalt" : "ubetalte" }) +
      (unpaid.length ? `<ul class="dash-list inv-list">${unpaid.slice(0, 3).map((i) => {
        const days = Math.max(0, Math.floor((Date.now() - new Date(i.dato)) / 864e5)), over = days > frist;
        return `<li><span>#${esc(i.nr)} ${esc(name(i.kunde))}</span><time class="${over ? "bad" : ""}">${Math.round(tot(i)).toLocaleString("da-DK")} kr. · ${over ? `${days - frist} d. over frist` : days ? `sendt for ${days} d.` : "sendt i dag"}</time></li>`;
      }).join("")}</ul>` : "") + `<button class="linkbtn" data-go="firma">Alle fakturaer</button>`;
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
  return `<div class="dash-empty compact"><p>${esc(text)}</p><button class="btn sub sm" data-go="${target}">${esc(cta)}</button></div>`;
}

let chartObs = null, briefOff = null;
/** Mail-assistenten: kortet og tallet "Ulæst mail" kommer fra samme gennemgang som "Din dag" (mail-brief.js). */
function paintBrief(b, { thinking = false } = {}) {
  const kpi = host?.querySelector(".kpi-mail .kpi-value"), kpiSub = host?.querySelector(".kpi-mail .kpi-sub");
  if (b) {
    if (kpi) kpi.textContent = String(b.unread);
    if (kpiSub) kpiSub.textContent = b.needs_reply ? `${b.needs_reply} venter på svar` : b.unread ? "intet haster" : "Alt er læst";
  } else if (briefError()) {
    if (kpi) kpi.textContent = "–";
    if (kpiSub) kpiSub.textContent = /forbund|404/i.test(briefError()) ? "Mail ikke forbundet" : "Kunne ikke hente";
  }
  const el = $("#dashInbox"); if (!el?.isConnected) return;
  el.innerHTML = briefCardHtml(b, { error: briefError(), thinking, bills: state.bills });
  el.querySelectorAll("[data-go]").forEach((x) => (x.onclick = () => nav(x.dataset.go)));
  el.querySelectorAll("[data-mail]").forEach((x) => (x.onclick = () => {
    const i = (brief()?.items || []).find((m) => m.uid === x.dataset.mail);
    if (x.dataset.do === "bill" && billFrom(i)) {           // ét tryk: regningen ligger i Regninger med beløb og forfald – du betaler selv
      import("./bills.js").then(({ addBill, makeBill }) => {
        const r = addBill(state.bills || [], { ...makeBill(billFrom(i)), mail: i.uid });
        state.bills = r.list; save("bills"); paintBrief(brief());
        toast(r.duplicate ? "Regningen lå der allerede" : `Lagt i Regninger: ${i.from_name} · ${Math.round(i.amount).toLocaleString("da-DK")} kr.${i.due ? ` · forfald ${i.due.slice(8, 10)}/${i.due.slice(5, 7)}` : ""}`, 4500);
      }).catch((e) => toast(e.message || "Kunne ikke lægge regningen ind"));
      return;
    }
    wantMail(x.dataset.mail, { act: x.dataset.do || "read", draft: i?.draft || "" }); nav("mail");
  }));
  const r = el.querySelector("[data-mb=refresh]");
  if (r) r.onclick = () => { paintBrief(brief(), { thinking: true }); loadBrief({ force: true, ai: true }); };
}
async function loadInbox() {
  briefOff ||= onBrief((b) => paintBrief(b));
  if (brief()) paintBrief(brief(), { thinking: true });
  await loadBrief({ ai: true });
  paintBrief(brief());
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
  } catch {
    // Selve nedbruddet står ÉT sted: statuslinjen øverst i kontrolcenteret. Her bare et roligt tomt kort.
    el.innerHTML = `<p class="muted">Venter på serveren – opgaverne vises, når den svarer igen.</p>`;
  }
}

function redraw() { renderDashboard(host, { go: nav }); }
/** Kontrolcenteret har ændret hvilke paneler der vises → kortene tegnes om (fx kommer Agenter-kortet tilbage). */
export function refreshDashboard() { if (host?.isConnected) redraw(); }

function wire(l) {
  $$("[data-go]", host).forEach((b) => (b.onclick = () => nav(b.dataset.go)));
  wireResume();
  $$("[data-chat]", host).forEach((b) => (b.onclick = () => { state.settings.currentConv = b.dataset.chat; save("settings"); nav("chat"); }));
  ($("#dashEdit") || {}).onclick = () => { editing = !editing; redraw(); };
  $$("[data-editdash]", host).forEach((b) => (b.onclick = () => { editing = true; redraw(); window.scrollTo({ top: Math.max(0, ($("#dashGrid")?.getBoundingClientRect().top || 0) + scrollY - 140), behavior: "smooth" }); }));
  ($("#dashAdd") || {}).onclick = () => openForside(nav);
  $("#cmdbar")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const inp = $("#cmdIn"), text = inp.value.trim();
    if (!text) return;
    if (/^(åbn |vis )?(holo-?rum(met)?|3d-?rum(met)?|3d|holo)$/i.test(text)) { inp.value = ""; return openRoom(); }
    if (/hologram|i 3d|vis (huset|tegningen|bygningen)/i.test(text)) { inp.value = ""; return import("./holo-cad.js").then((Hc) => Hc.openHologram()); }
    const ask = widgetAsk(text);
    if (ask) { inp.value = ""; await runWidgetAsk(ask, { go: nav }); return redraw(); }
    if ($("#rxHome") && Talk.send) { inp.value = ""; inp.blur(); return askHere(text, { go: nav }); }   // svaret kommer lige her ved kernen
    nav("chat");
    setTimeout(() => { const i = $("#input"); if (!i) return; i.value = text; i.dispatchEvent(new Event("input")); document.getElementById("composer")?.requestSubmit(); }, 150);
  });
  $$("[data-sta]", host).forEach((b) => (b.onclick = () => { (state.settings.dashStation ||= {})[curDevice()] = b.dataset.sta; save("settings"); haptic("light"); const y = scrollY; redraw(); scrollTo(0, y); }));
  $("#dashAddTile")?.addEventListener("click", () => openForside(nav));
  $("#holoGo")?.addEventListener("click", openRoom);
  $("#kcGo")?.addEventListener("click", () => nav("command"));
  $("#dashDone")?.addEventListener("click", () => { editing = false; redraw(); });
  $$("[data-menu]", host).forEach((b) => (b.onclick = (e) => { e.stopPropagation(); cardMenu(b, b.dataset.menu, l); }));
  if (!editing) $$(".dash-panel > header", host).forEach((h) => {
    const key = h.closest(".dash-panel")?.dataset.w, btn = h.querySelector("[data-menu]");
    h.querySelectorAll("h2, .card-ic").forEach((el) => { el.title = "Åbn"; el.onclick = (e) => { e.stopPropagation(); openCard(key); }; });
  });
  if (!editing) $$(".dash-panel", host).forEach((p) => p.addEventListener("click", (e) => {
    if (justLifted || e.defaultPrevented || e.target.closest("button, a, input, textarea, select, label, [data-go], [data-studio], summary") || getSelection()?.toString()) return;
    openCard(p.dataset.w);
  }));
  wireLongPress();
  wireHomeCard(host, nav);
  $("#wlBuild")?.addEventListener("click", async (e) => { e.currentTarget.disabled = true; e.currentTarget.textContent = "Finder dine kort…"; await buildMyDashboard(nav); });
  $("#wlPick")?.addEventListener("click", () => openForside(nav));
  $("#wlNo")?.addEventListener("click", () => { state.settings.wlStarted = true; save("settings"); redraw(); });
  $$("[data-fold]", host).forEach((b) => (b.onclick = (e) => { e.stopPropagation(); l.collapsed = toggleIn(l.collapsed, b.dataset.fold); saveLayout(l); redraw(); }));
  if (!editing) return;
  $$("[data-minus]", host).forEach((b) => (b.onclick = (e) => { e.stopPropagation(); removeCard(b.dataset.minus); }));
  $$("[data-move]", host).forEach((b) => (b.onclick = () => { l.order = moveWidget(l.order, b.dataset.move, +b.dataset.dir); saveLayout(l); redraw(); }));
  $$("[data-size]", host).forEach((b) => (b.onclick = () => {
    const k = b.dataset.size, cols = COLS[curDevice()];
    l.size[k] = (clampSize(l.size[k] || defaultSize(k, curDevice()), cols) % cols) + 1; saveLayout(l); redraw();
  }));
  $$("[data-del]", host).forEach((b) => (b.onclick = () => {
    const w = (state.settings.customWidgets || []).find((x) => x.id === b.dataset.del);
    if (!w) return;
    const at = state.settings.customWidgets.indexOf(w);
    state.settings.customWidgets = state.settings.customWidgets.filter((x) => x !== w); dropCache(w.id); save("settings"); redraw();
    snack(`“${w.title}” er slettet`, [["Fortryd", () => { const a2 = [...(state.settings.customWidgets || [])]; a2.splice(at, 0, w); state.settings.customWidgets = a2; save("settings"); redraw(); }]]);
  }));
  $$("[data-hide]", host).forEach((b) => (b.onclick = () => { l.hidden = toggleIn(l.hidden, b.dataset.hide); saveLayout(l); redraw(); toast("Taget af – tilføj det igen fra menuen ▦ øverst"); }));
  $$("[data-dev]", host).forEach((b) => (b.onclick = () => { editDevice = b.dataset.dev === screenDevice() ? null : b.dataset.dev; redraw(); }));
  $$("[data-lmode]", host).forEach((b) => (b.onclick = () => setMode(l, b.dataset.lmode)));
  $$("[data-addcard]", host).forEach((b) => (b.onclick = () => openForside(nav)));
  const grid = $("#dashGrid");
  $$("[data-grip]", host).forEach((h) => h.addEventListener("pointerdown", (e) => {
    if (e.button > 0 || e.target.closest("button")) return;
    l.mode === "free" ? dragFreeStart(e, l, h.dataset.grip, grid) : dragGridStart(e, l, h.dataset.grip, grid);
  }));
  $$("[data-resize]", host).forEach((r) => r.addEventListener("pointerdown", (e) => resizeStart(e, l, r.dataset.resize, grid)));
  $$("[data-gresize]", host).forEach((r) => r.addEventListener("pointerdown", (e) => gridResizeStart(e, l, r.dataset.gresize, grid)));
}

/** Holo-rummet: forsidens kort i en 3D-ring. Fjern = tag af forsiden (med Fortryd), tryk to gange = åbn kortet. */
export async function openRoom() {
  const { openHoloRoom } = await import("./holo-room.js");
  const cardsFromDom = () => $$(".dash-panel", host).map((p) => ({ key: p.dataset.w, title: p.querySelector("h2")?.textContent.trim() || "", html: p.querySelector(".dash-body")?.innerHTML || "" }));
  openHoloRoom(cardsFromDom(), {
    onRemove: (key) => {
      const l = layout(); l.hidden = [...new Set([...l.hidden, key])]; saveLayout(l); redraw();
      snack(`“${titleOf(key)}” er taget af forsiden`, [["Fortryd", () => { const c = layout(); c.hidden = c.hidden.filter((k) => k !== key); saveLayout(c); redraw(); }]]);
    },
    onOpen: (key) => { redraw(); requestAnimationFrame(() => { const p = host.querySelector(`[data-w="${CSS.escape(key)}"]`); p?.scrollIntoView({ behavior: "smooth", block: "center" }); p?.classList.add("pressing"); setTimeout(() => p?.classList.remove("pressing"), 900); }); },
    onAdd: async (ask) => {
      const r = await runWidgetAsk(ask, { go: nav }); redraw();
      const key = r.widget ? cwKey(r.widget) : null, p = key && host.querySelector(`[data-w="${CSS.escape(key)}"]`);
      return p ? { key, title: p.querySelector("h2")?.textContent.trim(), html: p.querySelector(".dash-body")?.innerHTML || "" } : null;
    },
    onChat: (text) => { nav("chat"); setTimeout(() => { const i = $("#input"); if (!i) return; i.value = text; i.dispatchEvent(new Event("input")); document.getElementById("composer")?.requestSubmit(); }, 150); },
    onHologram: () => import("./holo-cad.js").then((Hc) => Hc.openHologram()),
  });
}

/** ⋯-menuen på et kort: redigér, størrelse, flyt, fold, opdatér, fjern – uden at gå i redigering. */
function cardMenu(anchor, key, l) {
  document.getElementById("cardMenu")?.remove();
  const cw = WIDGETS[key] ? null : customOf(key);
  const spec = cw?.kind === "lib" ? LIB[cw.type] : null;
  const cols = COLS[curDevice()], size = clampSize(l.size[key] || defaultSize(key, curDevice()), cols);
  const sizeLabel = (n) => (curDevice() === "mobile" ? ["", "Halv", "Hel"][n] : ["", "S", "M", "L"][n]);
  const hgt = l.height?.[key] || "normal";
  const i = l.order.indexOf(key);
  const m = document.createElement("div");
  m.id = "cardMenu"; m.className = "card-pop"; m.setAttribute("role", "menu"); m.setAttribute("aria-label", titleOf(key));
  m.innerHTML = `<div class="cp-title">${esc(titleOf(key))}</div>
    ${spec?.fields?.length ? `<button role="menuitem" type="button" data-a="edit">✎ Redigér kortet</button>` : ""}
    ${cw && !spec ? `<button role="menuitem" type="button" data-a="rename">✎ Omdøb</button>` : ""}
    ${l.mode === "grid" && cols > 1 ? `<div class="cp-row" role="group" aria-label="Bredde"><span>Bredde</span>${[1, 2, 3].slice(0, cols).map((n) => `<button type="button" data-size="${n}" class="${n === size ? "on" : ""}">${sizeLabel(n)}</button>`).join("")}</div>` : ""}
    ${l.mode === "grid" ? `<div class="cp-row" role="group" aria-label="Højde"><span>Højde</span>${HEIGHTS.map((h) => `<button type="button" data-hgt="${h}" class="${h === hgt ? "on" : ""}">${{ compact: "Lav", normal: "Normal", tall: "Høj" }[h]}</button>`).join("")}</div>` : ""}
    <div class="cp-row" role="group" aria-label="Flyt"><span>Flyt</span><button type="button" data-a="first" ${i <= 0 ? "disabled" : ""}>Øverst</button><button type="button" data-a="up" ${i <= 0 ? "disabled" : ""}>↑</button><button type="button" data-a="down" ${i >= l.order.length - 1 ? "disabled" : ""}>↓</button></div>
    ${spec && !spec.local ? `<button role="menuitem" type="button" data-a="refresh">↻ Opdatér nu</button>` : ""}
    <button role="menuitem" type="button" data-a="page">⤢ Vis stort</button>
    <button role="menuitem" type="button" data-a="fold">${l.collapsed.includes(key) ? "▸ Fold ud" : "▾ Fold sammen"}</button>
    <button role="menuitem" type="button" data-a="arrange">⇅ Træk og slip alle kort</button>
    <button role="menuitem" type="button" data-a="remove" class="danger">${cw ? "🗑 Slet kortet" : "× Tag af forsiden"}</button>`;
  document.body.appendChild(m);
  const r = anchor.getBoundingClientRect(), mw = Math.min(260, innerWidth - 16);
  m.style.top = Math.min(r.bottom + 6, innerHeight - m.offsetHeight - 12) + "px";
  m.style.left = Math.max(8, Math.min(r.right - mw, innerWidth - mw - 8)) + "px";
  m.querySelector("button:not([disabled])")?.focus();
  const close = () => { m.remove(); removeEventListener("pointerdown", outside, true); removeEventListener("keydown", onKey); };
  const outside = (e) => { if (!m.contains(e.target)) close(); };
  const onKey = (e) => { if (e.key === "Escape") { close(); anchor.focus(); } };
  setTimeout(() => { addEventListener("pointerdown", outside, true); addEventListener("keydown", onKey); }, 0);
  m.querySelectorAll("[data-size]").forEach((b) => (b.onclick = () => { l.size[key] = +b.dataset.size; saveLayout(l); close(); redraw(); }));
  m.querySelectorAll("[data-hgt]").forEach((b) => (b.onclick = () => { l.height = { ...(l.height || {}) }; if (b.dataset.hgt === "normal") delete l.height[key]; else l.height[key] = b.dataset.hgt; saveLayout(l); close(); redraw(); }));
  m.querySelectorAll("[data-a]").forEach((b) => (b.onclick = () => {
    const a = b.dataset.a; close();
    if (a === "edit") return openConfig(cw, () => redraw());
    if (a === "rename") { const t = prompt("Nyt navn:", cw.title); if (t) { cw.title = t.slice(0, 80); save("settings"); redraw(); } return; }
    if (a === "refresh") return host.querySelector(`[data-lib-refresh="${CSS.escape(cw.id)}"]`)?.click();
    if (a === "fold") { l.collapsed = toggleIn(l.collapsed, key); saveLayout(l); return redraw(); }
    if (a === "arrange") { editing = true; return redraw(); }
    if (a === "first" || a === "up" || a === "down") {
      l.order = a === "first" ? [key, ...l.order.filter((k) => k !== key)] : moveWidget(l.order, key, a === "up" ? -1 : 1);
      saveLayout(l); redraw();
      return requestAnimationFrame(() => host.querySelector(`[data-w="${CSS.escape(key)}"]`)?.scrollIntoView({ behavior: "smooth", block: "center" }));
    }
    if (a === "remove") return removeCard(key);
    if (a === "page") return openCard(key, { big: true });
  }));
}

/** Fjerner et kort med ét tryk: dine egne kort slettes, faste kort tages af forsiden. Altid med Fortryd. */
function removeCard(key) {
  const cw = WIDGETS[key] ? null : customOf(key), l = layout();
  const el = host?.querySelector(`[data-w="${CSS.escape(key)}"]`);
  const done = () => {
    if (cw) {
      const all = state.settings.customWidgets || [], at = all.indexOf(cw);
      state.settings.customWidgets = all.filter((x) => x !== cw); dropCache(cw.id); save("settings"); redraw();
      snack(`“${cw.title}” er slettet`, [["Fortryd", () => { const a2 = [...(state.settings.customWidgets || [])]; a2.splice(at, 0, cw); state.settings.customWidgets = a2; save("settings"); redraw(); }]]);
    } else {
      l.hidden = [...new Set([...l.hidden, key])]; saveLayout(l); redraw();
      snack(`“${titleOf(key)}” er taget af forsiden`, [["Fortryd", () => { const c = layout(); c.hidden = c.hidden.filter((k) => k !== key); saveLayout(c); redraw(); }]]);
    }
  };
  if (el && !matchMedia("(prefers-reduced-motion: reduce)").matches) { el.classList.add("is-leaving"); setTimeout(done, 170); } else done();
}

/** Tryk på et kort: kortets egen side, hvis det har en – ellers en kortside, Jarvis laver til det.
 *  big: vis altid kortsiden (fra ⋯-menuen "Vis stort"). */
function openCard(key, { big = false } = {}) {
  if (key === "quick" && !big) return;   // Genveje er knapper – et tryk ved siden af dem gør ingenting
  const cw = WIDGETS[key] ? null : customOf(key);
  const target = cardTarget(key, cw);
  if (target && !big) return nav(target);
  const l = layout(), dev = curDevice(), cols = COLS[dev];
  const panelBody = host?.querySelector(`[data-w="${CSS.escape(key)}"] .dash-body`)?.innerHTML;
  const spec = cw?.kind === "lib" ? LIB[cw.type] : null;
  const related = spec ? Object.entries(LIB).filter(([k, x]) => x.cat === spec.cat && k !== cw.type && !myWidgets(state.settings.customWidgets).some((w) => w.type === k)).slice(0, 4).map(([k, x]) => ({ type: k, title: x.title, desc: x.desc })) : [];
  const libEl = () => document.querySelector(`#cpBody [data-lib]`);
  const leave = (then) => { document.querySelector("#cardPage [data-cp=close]")?.click(); setTimeout(then, 30); };
  openCardPage({
    key, cw, go: nav, title: titleOf(key), iconName: cw ? (cw.type || cw.kind) : key,
    bodyHTML: cw ? widgetBody(cw) : panelBody || BODY[key]?.(computeDashboard(state, new Date())) || "",
    at: spec && !spec.local ? +(host?.querySelector(`[data-w="${CSS.escape(key)}"] [data-lib]`)?.dataset.at || 0) || null : null,
    related,
    size: clampSize(l.size[key] || defaultSize(key, dev), cols),
    sizes: l.mode === "grid" && cols > 1 ? [1, 2, 3].slice(0, cols).map((n) => [n, dev === "mobile" ? ["", "Halv bredde", "Hel bredde"][n] : `${n} ${n === 1 ? "kolonne" : "kolonner"}`]) : [],
    onSize: (n) => { const c = layout(); c.size[key] = n; saveLayout(c); },
    detail: spec && DETAIL[cw.type] ? (el, onMeta) => mountDetail(el, cw, () => ctxFor(cw), { onMeta, onGo: (p) => leave(() => nav(p)), onAsk: (t) => leave(() => document.dispatchEvent(new CustomEvent("jarvis-ask", { detail: t }))) }) : null,
    onMount: (body) => {
      if (spec) { hydrateLib(document.querySelector("#cardPage"), nav); }
      body.querySelectorAll("[data-go]").forEach((b) => (b.onclick = () => { document.querySelector("#cardPage [data-cp=close]")?.click(); setTimeout(() => nav(b.dataset.go), 30); }));
      fitCharts(body);
    },
    onRefresh: spec && !spec.local ? () => refreshWidget(cw, libEl(), true) : null,
    onEdit: spec?.fields?.length ? () => openConfig(cw, () => redraw()) : cw && !spec ? () => { const t = prompt("Nyt navn:", cw.title); if (t) { cw.title = t.slice(0, 80); save("settings"); redraw(); } } : null,
    onAsk: (shown) => {
      const txt = String(shown || "").replace(/\s+/g, " ").trim().slice(0, 600);
      const text = `Fortæl mig mere om mit kort “${titleOf(key)}”${spec ? ` (${spec.title})` : ""}. Det viser lige nu: ${txt || "intet"}. Hvad skal jeg være opmærksom på?`;
      nav("chat"); setTimeout(() => { const i = $("#input"); if (!i) return; i.value = text; i.dispatchEvent(new Event("input")); document.getElementById("composer")?.requestSubmit(); }, 150);
    },
    onRemove: () => removeCard(key),
    onAdd: (type) => quickAdd(type, {}, undefined, nav),
    onClose: () => { if (host?.isConnected) redraw(); },
  });
}

/** Hold fingeren (eller musen) på et kort i ½ sekund → kortet løftes, og du kan trække det med det samme (som på iPhone).
 *  Slipper du uden at flytte, står forsiden i redigering med ✓ Færdig. */
let dragging = false, justLifted = false;
if (typeof document !== "undefined") document.addEventListener("touchmove", (e) => { if (dragging) e.preventDefault(); }, { passive: false });
const HOLD_MS = 420;
// Et klik lige efter "hold inde" må ikke også trykke på knappen under fingeren
if (typeof document !== "undefined") document.addEventListener("click", (e) => { if (justLifted) { e.preventDefault(); e.stopPropagation(); } }, true);
function wireLongPress() {
  // Hold hvor som helst på forsiden (hilsen, kort øverst, tomme områder) → redigering. Kortene har deres eget greb nedenfor.
  if (host && !host._holdWired) {
    host._holdWired = true;
    let t = null, x0 = 0, y0 = 0;
    const cancel = () => { clearTimeout(t); t = null; };
    host.addEventListener("pointerdown", (e) => {
      if (editing || e.button > 0 || e.target.closest(".dash-panel, input, textarea, select, form, .dash-pills, .dash-dock, .edit-bar, [contenteditable]")) return;
      x0 = e.clientX; y0 = e.clientY;
      t = setTimeout(() => { t = null; if (!host?.isConnected || editing) return; haptic(); justLifted = true; setTimeout(() => (justLifted = false), 700); editing = true; redraw(); }, HOLD_MS);
    });
    host.addEventListener("pointermove", (e) => { if (t && Math.hypot(e.clientX - x0, e.clientY - y0) > 10) cancel(); });
    ["pointerup", "pointercancel"].forEach((ev) => host.addEventListener(ev, cancel));
  }
  $$(".dash-panel", host).forEach((p) => {
    let t = null, x0 = 0, y0 = 0, x = 0, y = 0, ring = null;
    const track = (e) => { x = e.clientX; y = e.clientY; if (t && Math.hypot(x - x0, y - y0) > 10) cancel(); };
    const cancel = () => { clearTimeout(t); t = null; p.classList.remove("pressing"); ring?.remove(); ring = null; removeEventListener("pointermove", track); };
    p.addEventListener("pointerdown", (e) => {
      // Hold inde virker overalt på kortet – også på knapper og rækker. Kun tekstfelter, håndtag og − er undtaget.
      if (e.button > 0 || e.target.closest("input, textarea, select, [contenteditable], [data-grip], .gresize, .dash-minus, .resize")) return;
      x0 = x = e.clientX; y0 = y = e.clientY;
      addEventListener("pointermove", track);
      const key = p.dataset.w, wasEditing = editing;
      // Synlig respons med det samme: kortet trykkes ned, og en ring fyldes op under fingeren
      setTimeout(() => { if (!t) return; p.classList.add("pressing");
        ring = document.createElement("div"); ring.className = "press-ring"; ring.style.left = x + "px"; ring.style.top = y + "px"; document.body.appendChild(ring); }, 90);
      t = setTimeout(() => {
        t = null; p.classList.remove("pressing"); ring?.remove(); ring = null; removeEventListener("pointermove", track);
        haptic();
        justLifted = true; setTimeout(() => (justLifted = false), 700);
        if (!wasEditing) {
          // Forsiden tegnes om i redigering (værktøjslinjen kommer frem) – rul, så kortet bliver under fingeren.
          const top0 = p.getBoundingClientRect().top;
          editing = true; redraw(); packGrid();
          const n = host?.querySelector(`[data-w="${CSS.escape(key)}"]`);
          if (n) window.scrollBy(0, n.getBoundingClientRect().top - top0);
        }
        const grid = $("#dashGrid"), l2 = layout();
        if (!grid || l2.mode !== "grid") return;
        dragGridStart({ clientX: x, clientY: y, preventDefault() {} }, l2, key, grid);
        if (!wasEditing) followDetachedTouch(p);
      }, HOLD_MS);
    });
    ["pointerup", "pointercancel"].forEach((ev) => p.addEventListener(ev, cancel));
    p.addEventListener("contextmenu", (e) => { if (t || dragging || justLifted) e.preventDefault(); });
  });
}
/** iPhone/iPad: når forsiden tegnes om midt i et greb, sender Safari fingerens bevægelser til det gamle kort,
 *  som ikke længere er på siden – og de når aldrig frem til vinduet. Her sendes de videre, så kortet følger fingeren. */
function followDetachedTouch(old) {
  const send = (type, ev) => { const t0 = ev.changedTouches?.[0]; if (t0) dispatchEvent(new PointerEvent(type, { clientX: t0.clientX, clientY: t0.clientY, pointerType: "touch", isPrimary: true, bubbles: true })); };
  const move = (ev) => { if (!dragging) return stop(); ev.preventDefault(); send("pointermove", ev); };
  const end = (ev) => { send("pointerup", ev); stop(); };
  const stop = () => { old.removeEventListener("touchmove", move); old.removeEventListener("touchend", end); old.removeEventListener("touchcancel", end); };
  old.addEventListener("touchmove", move, { passive: false });
  old.addEventListener("touchend", end); old.addEventListener("touchcancel", end);
}

/** Tæt pakning ("murværk"): hvert kort fylder præcis så mange 4 px-rækker, som dets indhold er højt, så der ikke er huller. */
const ROW = 4;
export const rowSpan = (h, gap) => Math.max(1, Math.ceil((h + gap) / (ROW + gap)));
function packGrid() {
  const grid = $("#dashGrid");
  if (!grid || !grid.classList.contains("packed") || grid.dataset.cols === "1") return;
  const gap = parseFloat(getComputedStyle(grid).rowGap) || 16;
  grid.querySelectorAll(":scope > .dash-panel, :scope > .dash-add-tile, :scope > .dash-ph").forEach((el) => {
    if (el.classList.contains("dragging")) return;
    el.style.gridRowEnd = `span ${rowSpan(el.getBoundingClientRect().height, gap)}`;
  });
}
let packObs = null, packT = 0;
function watchPack() {
  if (typeof ResizeObserver === "undefined") return;
  packObs?.disconnect();
  packObs = new ResizeObserver(() => { clearTimeout(packT); packT = setTimeout(packGrid, 60); });
  $$("#dashGrid > .dash-panel", host).forEach((p) => packObs.observe(p));
}

/** Træk i hjørnet (redigering): vandret = bredde i kolonner, lodret = lav/normal/høj. */
function gridResizeStart(e, l, key, grid) {
  const el = grid.querySelector(`[data-w="${CSS.escape(key)}"]`);
  if (!el) return;
  e.preventDefault(); e.stopPropagation();
  const cols = COLS[curDevice()], colW = grid.getBoundingClientRect().width / cols;
  const w0 = el.getBoundingClientRect().width, x0 = e.clientX, y0 = e.clientY;
  const h0 = l.height?.[key] || "normal", i0 = HEIGHTS.indexOf(h0);
  let span = clampSize(l.size[key] || defaultSize(key, curDevice()), cols), hgt = h0;
  dragging = true; el.classList.add("resizing");
  const move = (ev) => {
    span = clampSize(Math.round((w0 + ev.clientX - x0) / colW), cols);
    const dy = ev.clientY - y0, step = dy > 90 ? 1 : dy < -70 ? -1 : 0;
    hgt = HEIGHTS[Math.max(0, Math.min(2, i0 + step))];
    el.style.gridColumn = `span ${span}`;
    HEIGHTS.forEach((h) => el.classList.toggle("h-" + h, h === hgt));
    el.dataset.sizeHint = `${curDevice() === "mobile" ? ["", "Halv", "Hel"][span] : span + " kol."} · ${{ compact: "Lav", normal: "Normal", tall: "Høj" }[hgt]}`;
    packGrid();
  };
  const up = () => {
    dragging = false; removeEventListener("pointermove", move); removeEventListener("pointerup", up); removeEventListener("pointercancel", up);
    l.size[key] = span; l.height = { ...(l.height || {}) }; if (hgt === "normal") delete l.height[key]; else l.height[key] = hgt;
    saveLayout(l); redraw();
  };
  addEventListener("pointermove", move); addEventListener("pointerup", up); addEventListener("pointercancel", up);
}

function setMode(l, mode) {
  if (mode === l.mode) return;
  if (mode === "free") {
    const grid = $("#dashGrid"), box = grid.getBoundingClientRect(), rects = {};
    $$(".dash-panel", grid).forEach((p) => { const r = p.getBoundingClientRect(); rects[p.dataset.w] = { left: r.left - box.left, top: r.top - box.top, width: r.width }; });
    Object.assign(l, freeFromRects(l, rects, box.width));
  } else Object.assign(l, symmetric(l));
  saveLayout(l); redraw();
  toast(mode === "free" ? "Fri placering – træk kortene hvorhen du vil" : "Symmetrisk – kortene passer i gitteret");
}

/** Ny rækkefølge efter et drop: de synlige kort som på skærmen, skjulte kort bagefter. Ren funktion. */
export function orderAfterDrop(onScreen, order) {
  const shown = onScreen.filter(Boolean);
  return [...shown, ...order.filter((k) => !shown.includes(k))];
}

/** Symmetrisk: kortet følger fingeren, og de andre rykker sig når det slippes over dem. */
function dragGridStart(e, l, key, grid) {
  const el = grid.querySelector(`[data-w="${CSS.escape(key)}"]`);
  if (!el) return;
  e.preventDefault();
  const r = el.getBoundingClientRect(), ox = e.clientX - r.left, oy = e.clientY - r.top;
  dragging = true;
  const ph = document.createElement("div"); ph.className = "dash-ph"; ph.style.gridColumn = el.style.gridColumn; ph.style.height = r.height + "px"; ph.style.gridRowEnd = el.style.gridRowEnd;
  el.after(ph);
  Object.assign(el.style, { position: "fixed", left: r.left + "px", top: r.top + "px", width: r.width + "px", zIndex: 40, pointerEvents: "none" });
  el.classList.add("dragging");
  const move = (ev) => {
    el.style.left = ev.clientX - ox + "px"; el.style.top = ev.clientY - oy + "px";
    let over = document.elementFromPoint(ev.clientX, ev.clientY)?.closest(".dash-panel");
    // Står fingeren i et mellemrum mellem kortene, bruges det nærmeste kort
    if (!over || !grid.contains(over)) over = nearestPanel(grid, el, ev.clientX, ev.clientY);
    if (over && over !== el && grid.contains(over)) {
      const o = over.getBoundingClientRect();
      const before = COLS[curDevice()] > 1 && Math.abs(ev.clientY - (o.top + o.height / 2)) < o.height / 3 ? ev.clientX < o.left + o.width / 2 : ev.clientY < o.top + o.height / 2;
      const already = before ? ph.nextSibling === over : over.nextSibling === ph;
      if (!already) flip(grid, el, () => { before ? over.before(ph) : over.after(ph); packGrid(); });
    }
    if (ev.clientY < 60) window.scrollBy(0, -12); else if (ev.clientY > innerHeight - 110) window.scrollBy(0, 12);
  };
  const up = () => {
    dragging = false;
    removeEventListener("pointermove", move); removeEventListener("pointerup", up); removeEventListener("pointercancel", up);
    l.order = orderAfterDrop([...grid.children].map((c) => (c === ph ? key : c === el ? null : c.dataset.w)), l.order);
    saveLayout(l); redraw();
  };
  addEventListener("pointermove", move); addEventListener("pointerup", up); addEventListener("pointercancel", up);
}

/** Kortene glider blødt til deres nye plads (FLIP), i stedet for at hoppe. */
function flip(grid, skip, change) {
  const cards = [...grid.querySelectorAll(":scope > .dash-panel")].filter((c) => c !== skip);
  const before = new Map(cards.map((c) => [c, c.getBoundingClientRect()]));
  change();
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  for (const c of cards) {
    const a = before.get(c), b = c.getBoundingClientRect(), dx = a.left - b.left, dy = a.top - b.top;
    if (!dx && !dy) continue;
    c.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "translate(0, 0)" }], { duration: 220, easing: "cubic-bezier(.2,.8,.2,1)" });
  }
}

/** Det kort i nettet, der er nærmest et punkt på skærmen (højst 120 px væk). */
function nearestPanel(grid, skip, x, y) {
  let best = null, bd = 120;
  for (const c of grid.querySelectorAll(":scope > .dash-panel")) {
    if (c === skip) continue;
    const r = c.getBoundingClientRect();
    const d = Math.hypot(Math.max(r.left - x, 0, x - r.right), Math.max(r.top - y, 0, y - r.bottom));
    if (d < bd) { bd = d; best = c; }
  }
  return best;
}

/** Fri placering: kortet flyttes hvorhen du vil (fanges til et 8 px-net, så det er nemt at flugte). */
function dragFreeStart(e, l, key, grid) {
  const el = grid.querySelector(`[data-w="${CSS.escape(key)}"]`);
  if (!el || !l.pos[key]) return;
  e.preventDefault();
  const start = { x: e.clientX, y: e.clientY }, p0 = { ...l.pos[key] }, W = grid.getBoundingClientRect().width;
  el.classList.add("dragging");
  const move = (ev) => {
    const p = dragFree(p0, (ev.clientX - start.x) / W * 100, ev.clientY - start.y);
    el.style.left = p.x + "%"; el.style.top = p.y + "px"; l.pos[key] = p;
    if (ev.clientY > innerHeight - 110) window.scrollBy(0, 12);
  };
  const up = () => {
    removeEventListener("pointermove", move); removeEventListener("pointerup", up); removeEventListener("pointercancel", up);
    el.classList.remove("dragging");
    l.order = [...l.order.filter((k) => k !== key), key];      // senest flyttede ligger øverst, hvis kort overlapper
    saveLayout(l); redraw();
  };
  addEventListener("pointermove", move); addEventListener("pointerup", up); addEventListener("pointercancel", up);
}

function resizeStart(e, l, key, grid) {
  const el = grid.querySelector(`[data-w="${CSS.escape(key)}"]`);
  if (!el || !l.pos[key]) return;
  e.preventDefault(); e.stopPropagation();
  const x0 = e.clientX, w0 = l.pos[key].w, W = grid.getBoundingClientRect().width;
  const move = (ev) => {
    const w = Math.max(15, Math.min(100 - l.pos[key].x, w0 + (ev.clientX - x0) / W * 100));
    l.pos[key] = { ...l.pos[key], w: Math.round(w * 2) / 2 }; el.style.width = l.pos[key].w + "%";
  };
  const up = () => { removeEventListener("pointermove", move); removeEventListener("pointerup", up); saveLayout(l); fitFree(l); };
  addEventListener("pointermove", move); addEventListener("pointerup", up);
}

/** Fri placering: beholderen skal være høj nok til det nederste kort. Kort uden position placeres under de andre. */
function fitFree(l) {
  const grid = $("#dashGrid");
  if (!grid || l.mode !== "free") return;
  const heights = {}; let bottom = 0, changed = false;
  $$(".dash-panel", grid).forEach((p) => { heights[p.dataset.w] = p.offsetHeight; if (l.pos[p.dataset.w]) bottom = Math.max(bottom, l.pos[p.dataset.w].y + p.offsetHeight); });
  $$(".dash-panel", grid).forEach((p) => {
    const k = p.dataset.w;
    if (!l.pos[k]) { l.pos[k] = { x: 0, y: bottom + 16, w: 100 / COLS[curDevice()] }; bottom += heights[k] + 16; changed = true;
      Object.assign(p.style, { left: "0%", top: l.pos[k].y + "px", width: l.pos[k].w + "%" }); p.classList.add("is-free"); }
  });
  if (changed) saveLayout(l);
  grid.style.height = freeHeight(l.pos, heights, Object.keys(heights)) + "px";
}

// ---------------- Menuen til forsiden: hvad der vises, rækkefølge, og nye kort ----------------
/** Det menuen "På forsiden" skal bruge. Alt går gennem layoutet for den aktuelle bruger og skærm. */
function dashManage(go) {
  const refresh = () => (host?.isConnected ? redraw() : go("home"));
  const apply = (fn) => { const cur = layout(); fn(cur); saveLayout(cur); refresh(); };
  const subOf = (k) => { const cw = customOf(k); if (!cw) return "Fast kort"; return cw.kind === "lib" ? `Dit kort · ${LIB[cw.type]?.title || "kort"}` : "Dit kort"; };
  return {
    items() { const l = layout(); return l.order.filter((k) => allKeys().includes(k)).map((k) => { const cw = customOf(k);
      return { key: k, title: titleOf(k), sub: subOf(k), shown: !l.hidden.includes(k), custom: !!cw, icon: cw ? (cw.kind === "lib" ? cw.type : cw.kind) : k }; }); },
    toggle: (k, on) => { setCardShown(k, on); refresh(); },
    move: (k, dir) => apply((x) => { x.order = moveWidget(x.order, k, dir); }),
    edit: (k) => { const cw = customOf(k); if (cw) openConfig(cw, refresh); },
    remove(k) {
      const cw = customOf(k); if (!cw) return;
      const all = state.settings.customWidgets || [], at = all.indexOf(cw);
      state.settings.customWidgets = all.filter((x) => x !== cw); dropCache(cw.id); save("settings"); refresh();
      snack(`“${cw.title}” er slettet`, [["Fortryd", () => { const a2 = [...(state.settings.customWidgets || [])]; a2.splice(at, 0, cw); state.settings.customWidgets = a2; save("settings"); refresh(); }]]);
    },
    mode: () => layout().mode,
    setMode: (mode) => { go("home"); setTimeout(() => setMode(layout(), mode), 50); },
    editDash: () => { editing = true; go("home"); if (host?.isConnected) redraw(); },
    fold: () => apply((x) => { x.collapsed = [...allKeys()]; }),
    unfold: () => apply((x) => { x.collapsed = []; }),
    reset: () => apply((x) => Object.assign(x, normalize(null, allKeys(), curDevice()))),
  };
}
/** Åbner menuen. tab "mine" = hvad der er på forsiden; "add" = kortbiblioteket. */
export const openForside = (go, tab = "add") => openCatalog(go, { tab, manage: dashManage(go) });
/** ▦ i topbjælken. */
export function openDashMenu(anchor, go) { openForside(go, "mine"); }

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

/** Live statuslinje: Jarvis' tilstand, aktive agenter, forbindelse og ur. Ren funktion (til test). */
export function sysbarItems(p, { online = true, server = false, now = new Date() } = {}) {
  const pad = (n) => String(n).padStart(2, "0");
  return [
    { k: "state", tone: p.state === "waiting" ? "warn" : p.state === "idle" ? "ok" : "acc", text: `JARVIS · ${Pulse.LABELS[p.state] || "Klar"}` },
    { k: "agents", tone: p.agents.length ? "acc" : "", text: `${p.agents.length} agent${p.agents.length === 1 ? "" : "er"} aktiv${p.agents.length === 1 ? "" : "e"}` },
    { k: "net", tone: online ? "ok" : "bad", text: online ? (server ? "Online · server" : "Online") : "Offline" },
    { k: "clock", tone: "", text: `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}` },
  ];
}
function sysbar() {
  const el = $("#sysbar"); if (!el) return;
  const items = sysbarItems(Pulse.pulse, { online: navigator.onLine !== false, server: isConnected() });
  el.innerHTML = items.map((i) => `<span class="sb ${i.tone}" data-k="${i.k}">${esc(i.text)}</span>`).join("");
}
let _sbOff = null;
function legend(rings) {
  const el = $("#hudLegend");
  if (el) el.innerHTML = rings.map((r) => `<span>${esc(r.text)}</span>`).join("");
}

function startHud() {
  hud?.destroy(); clearInterval(hudTick);
  const el = $("#dashHud");
  if (!el) return;
  // På den nye forside er reaktorens segmenter dagens ting – kuglens egne ringe ville bare være pynt
  const plain = el.classList.contains("rx-orb");
  let rings = plain ? [] : hudRings(state);
  const mount = mountOrb;
  hud = mount(el, { rings, mode: Pulse.pulse.state, onPulse: Pulse.onPulse, getPulse: () => Pulse.pulse, onHold: () => nav?.("voice"), onTap: plain ? () => (Talk.tap ? Talk.tap() : nav?.("voice")) : null });
  legend(rings);
  _sbOff?.(); _sbOff = Pulse.onPulse(() => { if (!$("#sysbar")) { _sbOff?.(); _sbOff = null; return; } sysbar(); });
  sysbar();
  hudTick = setInterval(() => {
    if (!el.isConnected) { hud?.destroy(); hud = null; return clearInterval(hudTick); }
    sysbar();
  }, 1000);
  if (!plain && isConnected()) serverDevices.list().then((ds) => {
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
  if (w.kind === "lib") return libBody(w);
  if (w.kind === "note") return `<div class="content">${md(w.text || "")}</div>`;
  if (w.kind === "stat") return `<div class="cw-stat"><b>${esc(w.value || "–")}</b><span>${esc(w.label || "")}</span></div>`;
  if (w.kind === "checklist") return `<ul class="cw-check">${(w.items || []).map((it, i) => `<li><label><input type="checkbox" data-cw-check="${esc(w.id)}:${i}" ${it.done ? "checked" : ""}/> ${esc(it.t)}</label></li>`).join("")}</ul>`;
  if (w.kind === "links") return `<div class="cw-links">${(w.items || []).map((x) => {
    const l = parseLink(x);
    return l.url ? `<a class="btn sub sm" href="${esc(l.url)}" target="_blank" rel="noopener">${esc(l.name)}</a>`
      : l.studio ? `<button class="btn sub sm" data-studio="${esc(l.studio)}" type="button">${esc(l.name)} →</button>`
      : l.page ? `<button class="btn sub sm" data-go="${esc(l.page)}" type="button">${esc(l.name)}</button>` : `<span class="muted">${esc(l.name)}</span>`;
  }).join("")}</div>`;
  if (w.kind === "tasks") {
    const list = filteredTasks(state.tasks, w.filter);
    return list.length ? `<ul class="dash-list">${list.map((t) => `<li><span>${esc(t.title)}</span><time>${t.due ? esc(new Date(t.due).toLocaleDateString("da-DK", { day: "numeric", month: "short" })) : ""}</time></li>`).join("")}</ul>`
      : `<div class="muted">Ingen åbne opgaver${w.filter ? ` med “${esc(w.filter)}”` : ""}.</div>`;
  }
  return "";
}

function wireCustomWidgets(redraw) {
  $$("[data-cw-check]", host).forEach((c) => (c.onchange = () => {
    const [id, i] = c.dataset.cwCheck.split(":");
    const w = (state.settings.customWidgets || []).find((x) => x.id === id);
    if (w?.items?.[+i]) { w.items[+i].done = c.checked; save("settings"); }
  }));
}
