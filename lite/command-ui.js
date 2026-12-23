// Kontrolcenteret: ét holografisk overblik over hele Jarvis – kernen, agenterne, dagens tidslinje, AI-modellerne,
// hukommelsen og systemet. Alt hentes fra de rigtige kilder (serveren, AI-motoren, enheden, appens data);
// hvert felt fører videre til den side, hvor man styrer det. Ingen opdigtede tal.
import { activeUser, CHAT_API, esc, save, state, toast, userLabel } from "./core.js";
import { attentionPills, computeDashboard, headline, refreshDashboard } from "./dashboard.js";
import { api, approvals, health, isConnected } from "./account.js";
import { dashOwner } from "./who.js";
import { loadGateway, providerRows } from "./ai-center.js";
import { ownAiConfig, testOwnAi } from "./own-ai.js";
import { appVersion } from "./connections-ui.js";
import { overall, rows as sysRows } from "./system.js";
import { icon } from "./dash-pro.js";
import { mountOrb } from "./orb.js";
import * as Pulse from "./pulse.js";
import { ic } from "./icons.js";
import { AGENT_STATUS, agentCards, agentIcon, CORE_TEXT, coreRows, coreState, currentSaved, feedItems, LAYOUT_V, memorySummary, monitorRows, movePanel, outage, panelLayout, PANELS, QUICK, timeline, togglePanel } from "./command.js";

const MEM_NAME = { fact: "Fakta", preference: "Præferencer", person: "Personer", project: "Projekter", episode: "Hændelser", skill: "Arbejdsgange", procedure: "Arbejdsgange", note: "Noter", firma: "Firma", projekt: "Projekter", praeference: "Præferencer" };
let S = {}, host = null, nav = null, timers = [], unsub = null, isHome = false, first = true, kcEdit = false;

/** Henter alt parallelt. Hver kilde for sig – én der fejler, skjuler ikke resten. */
async function load(full = true) {
  const logged = isConnected();
  S.logged = logged;
  S.online = navigator.onLine !== false;
  const jobs = [];
  if (full) {
    jobs.push(appVersion().then((v) => (S.appVersion = v)));
    jobs.push(loadGateway(CHAT_API).then((g) => (S.gateway = g)));
    jobs.push(measureDevice().then((d) => (S.device = d)));
    const own = ownAiConfig();
    if (own) jobs.push(testOwnAi(own).then((r) => (S.own = r), () => (S.own = { ok: false })));
  }
  if (logged) {
    if (full) {
      const t0 = performance.now();
      jobs.push(health().then((h) => { S.latency = performance.now() - t0; S.backend = { ok: true, version: h?.version, database: !!h?.database }; },
        () => { S.latency = null; S.backend = { error: "offline" }; }));
      jobs.push(api("/api/system/health", { timeoutMs: 20000 }).then((x) => (S.system = x), (e) => (S.system = { error: e?.status === 404 ? "old" : "offline" })));
      jobs.push(api("/api/memory/stats", { timeoutMs: 15000 }).then((x) => (S.mem = x), () => (S.mem = null)));
      jobs.push(api("/api/hub/agenda?days=1", { timeoutMs: 15000 }).then((h) => (S.events = Array.isArray(h?.events) ? h.events : []),
        () => api("/api/calendar/events?days=1", { timeoutMs: 15000 }).then((e) => (S.events = Array.isArray(e) ? e : e?.events || []), () => (S.events = []))));
    }
    jobs.push(api("/api/agents", { timeoutMs: 15000 }).then((x) => (S.agents = Array.isArray(x) ? x : []), () => (S.agents = S.agents || [])));
    jobs.push(api("/api/jobs/live", { timeoutMs: 15000 }).then((x) => { if (!x?.unchanged) S.snap = x; }, () => {}));
    jobs.push(approvals.list().then((r) => (S.appr = (Array.isArray(r) ? r : r?.approvals || r?.items || []).filter((x) => !x.status || x.status === "pending").slice(0, 5)), () => (S.appr = S.appr || [])));
    jobs.push(api("/api/notifications", { timeoutMs: 15000 }).then((x) => (S.notes = Array.isArray(x) ? x : []), () => (S.notes = S.notes || [])));
  }
  await Promise.all(jobs.map((p) => p.then(paint, paint)));
  paint();
}

/** Det, enheden selv kan oplyse – intet gættes. */
async function measureDevice() {
  const d = { cores: navigator.hardwareConcurrency || null, deviceMemory: navigator.deviceMemory || null, online: navigator.onLine !== false };
  try { const e = await navigator.storage?.estimate?.(); if (e?.quota) d.storage = { usage: e.usage || 0, quota: e.quota }; } catch {}
  const pm = performance.memory;
  if (pm?.jsHeapSizeLimit) d.heap = { used: pm.usedJSHeapSize, limit: pm.jsHeapSizeLimit };
  const c = navigator.connection;
  if (c) d.net = { type: c.effectiveType || c.type || "", downlink: c.downlink || null, rtt: c.rtt || null };
  return d;
}

function sysList() {
  return sysRows({ online: S.online, loggedIn: S.logged, appVersion: S.appVersion, backend: S.backend, system: S.system,
    gateway: S.gateway ? (S.gateway.ok ? { ok: true, state: S.gateway.state } : S.gateway) : null, own: S.own || null });
}

const TONE = { ok: "ok", warn: "warn", bad: "bad", idle: "idle", wait: "idle", busy: "busy", off: "idle" };

function html() {
  const list = sysList(), o = overall(list);
  const prov = S.gateway?.ok ? providerRows(S.gateway.state) : [];
  const ready = prov.filter((p) => p.tone === "ok").length;
  const working = S.snap?.working || 0;
  const pState = coreState(Pulse.pulse.state, { serverDown: !!S.backend?.error, aiDown: S.gateway && !S.gateway.ok && S.gateway.reason !== "old" });
  const mem = memorySummary(S.mem);
  const memTotal = mem ? mem.total : (state.memories?.length ?? null);
  const core = coreRows({ pulseState: pState, memTotal, voice: Pulse.pulse.state === "listening" ? "listening" : Pulse.pulse.state === "speaking" ? "speaking" : "off",
    agentsWorking: working, aiReady: S.gateway ? ready : null, aiTotal: S.gateway ? prov.length : null, system: o });
  const agents = agentCards(S.agents || [], S.snap, 6);
  const line = timeline(state.tasks || [], S.events || [], new Date());
  const down = outage({ online: S.online, logged: S.logged, backend: S.backend, gateway: S.gateway, rows: list });
  const feed = feedItems({ notifications: S.notes || [], snap: S.snap, systemRows: list, approvals: S.appr || [], skipDown: !!down });
  const mon = monitorRows({ ...(S.device || {}), latencyMs: S.latency, online: S.online });
  const now = new Date();
  if (isHome && state.settings.kcHome === false) return `<button type="button" class="kc-collapsed" id="kcShow"><span class="kc-logo" aria-hidden="true"></span><b>Kontrolcenter</b><span class="kc-dot ${TONE[o.tone]}"></span><span class="kc-ctxt">${esc(foldedText(o, list))}${working ? ` · ${working} arbejder` : ""}</span><i>Vis ▾</i></button>`;
  return `<div class="kc${isHome ? " kc-home" : ""}${first ? " kc-first" : ""}" data-core="${pState}">
  <header class="kc-head">
    <div class="kc-brand"><span class="kc-logo" aria-hidden="true"></span><div><b>JARVIS</b><small>KONTROLCENTER</small></div></div>
    <div class="kc-status ${TONE[o.tone]}" role="status"><span class="kc-led"></span>SYSTEM · ${esc(o.text)}</div>
    <div class="kc-clock" aria-label="Klokken"><small id="kcDate">${esc(now.toLocaleDateString("da-DK", { weekday: "long", day: "numeric", month: "long" }))}</small><b id="kcTime">${hms(now)}</b></div>
    ${isHome ? `<button type="button" class="kc-ref${kcEdit ? " on" : ""}" id="kcEdit" aria-label="Tilpas kontrolcenteret" aria-pressed="${kcEdit}" title="Flyt eller skjul paneler">${kcEdit ? "✓" : "✎"}</button>` : ""}
    ${isHome ? `<button type="button" class="kc-ref" id="kcHide" aria-label="Skjul kontrolcenteret" title="Skjul">▴</button>` : ""}
    <button type="button" class="kc-ref" id="kcRefresh" aria-label="Opdatér" title="Opdatér">↻</button>
  </header>
  ${down ? `<div class="kc-alert" role="status"><span class="kc-dot bad"></span><div><b>${esc(down.text)}</b><span>${esc(down.sub)}</span></div><button type="button" class="btn sm ghost" data-retry>Prøv igen</button></div>` : ""}
  ${!S.logged ? `<p class="kc-note">Du er ikke logget ind på serveren – agenter, hukommelse og notifikationer vises, når du logger ind under <button type="button" class="linkish" data-go="account">Konto</button>.</p>` : ""}
  <div class="kc-grid">
    <section class="kc-panel kc-core-list" aria-label="AI-kerne"><h3>AI-kerne</h3>
      <ul>${core.map((r) => `<li><button type="button" data-go="${r.go}"><span class="kc-dot ${TONE[r.tone]}"></span><b>${esc(r.label)}</b><span>${esc(r.value)}</span></button></li>`).join("")}</ul></section>

    <section class="kc-panel kc-orb-wrap" aria-label="Jarvis">
      <div class="kc-orb" id="kcOrb"></div>
      ${isHome ? greetHTML(!!down) : ""}
      <div class="kc-scan" aria-hidden="true"></div>
      <div class="kc-orb-txt"><b>JARVIS</b><span id="kcCoreTxt" class="kc-state ${pState}">${esc(CORE_TEXT[pState] || "Klar")}</span><small>${S.appVersion ? "v" + esc(S.appVersion) : ""}</small></div>
      <form class="kc-ask" id="kcAsk"><input id="kcAskIn" type="text" enterkeyhint="send" autocomplete="off" placeholder="${isHome ? "Spørg Jarvis om noget" : "Giv Jarvis en opgave – fx “analysér mit projekt”"}" aria-label="Giv Jarvis en opgave"/>
        ${isHome ? `<button type="button" class="kc-mic" id="kcHolo" aria-label="Åbn Holo-rummet (3D)" title="Holo-rum: dine kort i 3D">${icon("cube")}</button>` : ""}<button type="button" class="kc-mic" data-go="voice" aria-label="Tal med Jarvis">${icon("mic")}</button><button type="submit" class="kc-send" aria-label="Send">→</button></form>
    </section>

    <section class="kc-panel kc-feed" aria-label="Live-strøm"><h3>Live-strøm <em class="kc-live">LIVE</em></h3>
      ${feed.length ? `<ul>${feed.map((f) => f.approve != null
        ? `<li class="lv-warn kc-appr"><div><span class="kc-tag warn">JA?</span><b>${esc(f.title)}</b>${f.sub ? `<span>${esc(f.sub)}</span>` : ""}</div><div class="kc-yn"><button type="button" class="yes" data-yes="${esc(String(f.approve))}">Ja, gør det</button><button type="button" data-no="${esc(String(f.approve))}">Nej</button></div></li>`
        : `<li class="lv-${f.level}"><button type="button" ${f.go ? `data-go="${esc(f.go)}"` : ""}><span class="kc-tag ${f.level}">${f.level === "error" ? "FEJL" : f.level === "warn" ? "OBS" : "INFO"}</span><b>${esc(f.title)}</b>${f.sub ? `<span>${esc(f.sub)}</span>` : ""}</button></li>`).join("")}</ul>`
        : `<p class="kc-empty">${down ? "Ingen nye beskeder." : S.logged ? "Intet nyt – alt kører, og intet venter på dig." : "Log ind for at se notifikationer."}</p>`}</section>

    <section class="kc-panel kc-agents" aria-label="Aktive agenter"><h3>Agenter <button type="button" class="kc-more" data-go="agents">Alle →</button></h3>
      ${agents.length ? `<div class="kc-agent-grid">${agents.map((a) => `<button type="button" class="kc-agent ${a.status}" ${a.status === "working" || a.status === "waiting" ? `data-go="live"` : a.status === "disabled" ? `data-go="agents"` : `data-agent="${esc(a.name)}"`} title="${a.status === "standby" || a.status === "planning" ? "Giv " + esc(a.name) + " en opgave" : esc(AGENT_STATUS[a.status])}">
        <span class="kc-agent-ic">${agentIc(a.icon)}</span><span class="kc-agent-txt"><b>${esc(a.name)}</b><span><i class="kc-dot ${a.status === "working" ? "busy" : a.status === "waiting" ? "warn" : a.status === "disabled" ? "idle" : "ok"}"></i>${esc(AGENT_STATUS[a.status])}</span>
        ${a.task ? `<small>${esc(a.task)}</small>` : ""}</span>${a.status === "working" ? `<span class="kc-wave" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></span>` : ""}</button>`).join("")}</div>`
        : `<p class="kc-empty">${S.logged ? "Henter agenter…" : "Agenterne bor på serveren – log ind for at se dem."}</p>`}</section>

    <section class="kc-panel kc-time" aria-label="Dagens tidslinje"><h3>Dagens tidslinje <button type="button" class="kc-more" data-go="tasks">Opgaver →</button></h3>
      ${line.length ? `<ol>${line.map((t) => `<li class="${t.state}"><time>${esc(t.time)}</time><span>${esc(t.title)}</span><em>${t.state === "done" ? "Ovre" : t.state === "late" ? "Forsinket" : t.kind === "event" ? "Aftale" : "Opgave"}</em></li>`).join("")}</ol>`
        : `<p class="kc-empty">Ingen aftaler eller frister i dag.</p>`}</section>

    <section class="kc-panel kc-quick" aria-label="Hurtige kommandoer"><h3>Hurtige kommandoer</h3>
      <div>${QUICK.map((q) => `<button type="button" class="kc-q" ${q.go ? `data-go="${q.go}"` : `data-ask="${esc(q.ask)}"`}>${icon(q.icon)}<span>${esc(q.label)}</span></button>`).join("")}</div></section>

    <section class="kc-panel kc-mon" aria-label="Systemmonitor"><h3>Systemmonitor <button type="button" class="kc-more" data-go="system">System →</button></h3>
      <div class="kc-rings">${mon.slice(0, 4).map(ringHTML).join("")}</div>
      <p class="kc-mon-note">${esc(mon[4].value)} · ${esc(mon[4].sub)}</p></section>

    <section class="kc-panel kc-mem" aria-label="Hukommelse"><h3>Hukommelse <button type="button" class="kc-more" data-go="know">Åbn →</button></h3>
      <div class="kc-mem-body">${constellation(memTotal || 0)}
        <dl><div><dt>Minder</dt><dd>${memTotal == null ? "—" : memTotal.toLocaleString("da-DK")}</dd></div>
        ${mem ? mem.top.map(([k, n]) => `<div><dt>${esc(MEM_NAME[k] || k)}</dt><dd>${n}</dd></div>`).join("") : `<div><dt>På enheden</dt><dd>${state.memories?.length || 0}</dd></div>`}
        ${mem?.pending ? `<div class="warn"><dt>Venter på dig</dt><dd>${mem.pending}</dd></div>` : ""}</dl></div></section>

    <section class="kc-panel kc-llm" aria-label="AI-modeller"><h3>AI-modeller <em class="kc-count">${S.gateway?.ok ? `${ready} klar` : ""}</em> <button type="button" class="kc-more" data-go="more">Styr →</button></h3>
      ${S.gateway?.ok ? `<div class="kc-llm-grid">${prov.map((p) => `<div class="kc-llm-row ${TONE[p.tone] || "idle"}"><b>${esc(p.name)}</b><span>${esc(p.status)}</span></div>`).join("")}
        ${S.own ? `<div class="kc-llm-row ${S.own.ok ? "ok" : "bad"}"><b>Egen AI-server</b><span>${S.own.ok ? "Klar" : "Svarer ikke"}</span></div>` : ""}</div>
        <p class="kc-mon-note">Kun gratis modeller · skifter selv ved fejl eller loft</p>`
        : `<p class="kc-empty">${!S.gateway ? "Tjekker AI-motoren…" : S.gateway.reason === "offline" ? "AI-motoren kan ikke nås lige nu." : "AI-motoren svarer ikke som ventet."}</p>`}</section>
  </div>
  <button type="button" class="kc-talk" data-go="voice"><span class="kc-talk-wave" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i><i></i><i></i></span><b>TAL MED JARVIS</b><small id="kcTalkTxt">${esc(Pulse.LABELS[Pulse.pulse.state] || "Klar")}</small></button>
</div>`;
}

function agentIc(v) { const i = agentIcon(v); return i.text ? esc(i.text) : ic(i.name, 18); }
function ringHTML(m) {
  const r = 34, c = 2 * Math.PI * r, p = m.pct == null ? 0 : m.pct;
  return `<figure class="kc-ring ${m.tone}" title="${esc(m.sub)}"><svg viewBox="0 0 84 84" aria-hidden="true"><circle cx="42" cy="42" r="${r}" class="bg"/>
    <circle cx="42" cy="42" r="${r}" class="fg" stroke-dasharray="${c.toFixed(1)}" stroke-dashoffset="${(c * (1 - p / 100)).toFixed(1)}"/></svg>
    <figcaption><b>${esc(m.value)}</b><span>${esc(m.label)}</span></figcaption><small>${esc(m.sub)}</small></figure>`;
}

/** Lille stjernekort over hukommelsen – antallet af prikker følger antallet af minder (højst 16). */
function constellation(n) {
  const k = Math.max(3, Math.min(16, Math.round(Math.log2(n + 2) * 2.5)));
  let seed = 7; const rnd = () => ((seed = (seed * 9301 + 49297) % 233280) / 233280);
  const pts = Array.from({ length: k }, () => [10 + rnd() * 140, 10 + rnd() * 70]);
  const lines = pts.slice(1).map((p, i) => `<line x1="${pts[i][0].toFixed(0)}" y1="${pts[i][1].toFixed(0)}" x2="${p[0].toFixed(0)}" y2="${p[1].toFixed(0)}"/>`).join("");
  return `<svg class="kc-const" viewBox="0 0 160 90" aria-hidden="true">${lines}${pts.map((p, i) => `<circle cx="${p[0].toFixed(0)}" cy="${p[1].toFixed(0)}" r="${i % 4 ? 2 : 3.2}" style="animation-delay:${(i * 0.37).toFixed(2)}s"/>`).join("")}</svg>`;
}

const hms = (d) => d.toLocaleTimeString("da-DK", { hour: "2-digit", minute: "2-digit", second: "2-digit" });

let orbMounted = null;
const P_CLASS = { "kc-orb-wrap": "orb", "kc-core-list": "core", "kc-feed": "feed", "kc-agents": "agents", "kc-mon": "mon", "kc-mem": "mem", "kc-llm": "llm", "kc-time": "time", "kc-quick": "quick" };
const myLayout = () => panelLayout(currentSaved(state.settings.kcLayout?.[dashOwner()]));
const saveLayout = (l) => { state.settings.kcLayout = { ...(state.settings.kcLayout || {}), [dashOwner()]: { v: LAYOUT_V, order: l.order, hidden: l.hidden } }; save("settings"); };

/** Giver panelerne navn og – på forsiden – brugerens egen rækkefølge: panelerne over dine kort står i det øverste gitter,
 *  dem under dine kort i et gitter til sidst (flyttes ned under kortene ved tegning). Plus redigeringsknapper. */
function arrange(root) {
  const grid = root.querySelector(".kc-grid"); if (!grid) return;
  for (const sec of grid.children) for (const c of sec.classList) if (P_CLASS[c]) sec.dataset.p = P_CLASS[c];
  if (!isHome) return;
  const l = myLayout(), by = Object.fromEntries([...grid.children].map((c) => [c.dataset.p, c]));
  grid.classList.add("kc-flow");
  grid.replaceChildren(...l.top.map((k) => by[k]).filter(Boolean));
  const bg = document.createElement("div"); bg.className = "kc-grid kc-flow kc-below-grid";
  bg.replaceChildren(...l.below.map((k) => by[k]).filter(Boolean));
  root.appendChild(bg);
  if (!kcEdit) return;
  root.classList.add("kc-editing");
  l.seq.forEach((k, i) => k !== "cards" && by[k]?.insertAdjacentHTML("afterbegin", `<div class="kc-edit-bar"><span>${esc(PANELS[k])}</span><button type="button" data-kmv="-1" data-k="${k}" ${i === 0 ? "disabled" : ""} aria-label="Flyt ${esc(PANELS[k])} op">↑</button><button type="button" data-kmv="1" data-k="${k}" ${i === l.seq.length - 1 ? "disabled" : ""} aria-label="Flyt ${esc(PANELS[k])} ned">↓</button><button type="button" class="minus" data-khide="${k}" aria-label="Skjul ${esc(PANELS[k])}">−</button></div>`));
  grid.insertAdjacentHTML("beforeend", `<div class="kc-cards-mark">▼ Her kommer dine kort – flyt paneler forbi med ↑ ↓</div>`);
  if (l.below.length) bg.insertAdjacentHTML("afterbegin", `<div class="kc-cards-mark">▲ Dine kort står ovenfor</div>`);
  root.insertAdjacentHTML("beforeend", `<div class="kc-hidden-row">${l.hidden.map((k) => `<button type="button" data-kshow="${k}">+ ${esc(PANELS[k])}</button>`).join("")}<button type="button" class="done" id="kcEditDone">✓ Færdig</button></div>`);
}
const noClock = (h) => h.replace(/id="kcTime">[^<]*</, "");
const partsOf = (root, extra = null) => [root.querySelector(":scope > .kc-head"), ...root.querySelectorAll(":scope > .kc-grid > [data-p]"), ...(extra ? extra.querySelectorAll(":scope > .kc-grid > [data-p]") : [])].filter(Boolean);
const structure = (root) => root.className.replace(" kc-first", "") + "|" + [...root.children].map((c) => c.className.split(" ")[0]).join(",") + "|" + [...root.querySelectorAll(":scope > .kc-grid")].map((g) => [...g.querySelectorAll(":scope > [data-p]")].map((c) => c.dataset.p).join(",")).join("/") + "|" + (root.querySelector(".kc-hidden-row")?.innerHTML || "") + (root.querySelector(".kc-grid") ? "" : root.innerHTML);
const belowHost = () => (isHome ? document.querySelector("#kcBelow") : null);

function mountCore(slot) {
  try { mountOrb(slot, { onPulse: Pulse.onPulse, getPulse: () => Pulse.pulse, size: (host.clientWidth || 360) < 700 ? 132 : Math.min(320, Math.max(180, (host.clientWidth || 360) * 0.42)), mode: Pulse.pulse.state, count: (host.clientWidth || 360) < 700 ? 520 : 1100 }); orbMounted = slot; } catch { orbMounted = null; }
}

/** Tegner kontrolcenteret. Første gang hele siden; derefter kun de paneler, hvis indhold faktisk er ændret. */
function paint() {
  if (!host?.isConnected) return stop();
  const tpl = document.createElement("template"); tpl.innerHTML = html();
  const next = tpl.content.firstElementChild;
  arrange(next);
  const sig = structure(next), cur = host.firstElementChild;
  const keep = host.querySelector("#kcOrb"), inp0 = host.querySelector("#kcAskIn"), typed = inp0?.value || "", focus = document.activeElement === inp0 && !!inp0;
  const reuseOrb = (scope) => { const slot = scope.querySelector("#kcOrb"); if (!slot) return; if (keep && orbMounted === keep) slot.replaceWith(keep); else mountCore(slot); };
  const restoreAsk = () => { const i = host.querySelector("#kcAskIn"); if (i && typed) i.value = typed; if (i && focus) i.focus(); };
  const bh = belowHost();
  if (!cur || cur._sig !== sig) {
    for (const el of partsOf(next)) el._sig = noClock(el.outerHTML);
    next._sig = sig;
    wire(next);
    // Panelerne under dine kort flyttes ned under kortene (egen ramme med samme udseende)
    const moveDown = [...next.querySelectorAll(":scope > .kc-below-grid, :scope > .kc-hidden-row")].filter((e) => e.matches(".kc-hidden-row") || e.children.length);
    if (bh) {
      if (moveDown.length) { const w = document.createElement("div"); w.className = `kc kc-home kc-below-wrap${kcEdit ? " kc-editing" : ""}${first ? " kc-first" : ""}`; w.append(...moveDown); bh.replaceChildren(w); }
      else bh.replaceChildren();
    }
    next.querySelectorAll(":scope > .kc-below-grid").forEach((e) => e.remove());
    host.replaceChildren(next); first = false;
    if (next.querySelector("#kcOrb")) reuseOrb(next); else orbMounted = null;
    restoreAsk();
    return;
  }
  cur.setAttribute("data-core", next.getAttribute("data-core") || "");
  const old = partsOf(cur, bh?.firstElementChild || null), fresh = partsOf(next);
  fresh.forEach((el, i) => {
    const s = noClock(el.outerHTML), o = old[i];
    if (!o || o._sig === s) return;
    el._sig = s;
    if (el.dataset.p === "orb") reuseOrb(el);
    o.replaceWith(el);
    if (el.dataset.p === "orb") restoreAsk();
    wire(el);
  });
}

/** Hilsen og det, der kræver opmærksomhed, øverst i kernen på forsiden. */
function greetHTML(down = false) {
  const now = new Date(), d = computeDashboard(state, now);
  const name = (state.settings.profile?.navn || "").split(" ")[0];
  const h = headline(d, activeUser() ? userLabel() : name, now.getHours());
  const pills = attentionPills(d);
  return `<div class="kc-greet"><h1>${esc(h.lead)}</h1>${h.body && !down ? `<p>${esc(h.body)}</p>` : ""}
    <div class="kc-pills">${pills.length ? pills.map((x) => `<button type="button" class="pill ${x.tone}" data-go="${x.go}">${esc(x.text)}</button>`).join("") : down ? "" : `<span class="pill ok">Intet presser sig på</span>`}</div></div>`;
}

/** Sender opgaven til Jarvis i chatten – samme vej som resten af appen (fordeler → agenter → plan). */
function ask(text) {
  if (!text.trim()) return;
  // På forsiden går feltet gennem forsidens egen kommandolinje, så “læg vejret på forsiden” lægger et kort på med det samme
  const cmd = isHome && document.querySelector("#dashHome #cmdbar"), cin = cmd?.querySelector("#cmdIn");
  if (cin) { cin.value = text.trim(); const i = host.querySelector("#kcAskIn"); if (i) i.value = ""; return cmd.requestSubmit(); }
  document.dispatchEvent(new CustomEvent("jarvis-ask", { detail: text.trim() }));
}

async function decide(id, ok, btn) {
  btn.closest(".kc-yn")?.querySelectorAll("button").forEach((x) => (x.disabled = true));
  try {
    if (ok) { const r = await approvals.approve(id); toast(r?.ok === false ? "Godkendt, men det fejlede: " + (r.error || "") : "Godkendt og udført"); }
    else { await approvals.reject(id); toast("Afvist"); }
    S.appr = (S.appr || []).filter((a) => String(a.id) !== String(id));
  } catch (e) { toast(e?.message || "Det lykkedes ikke – prøv igen"); }
  paint(); load(false);
}
function setEdit(on) { kcEdit = on; paint(); }
function changeLayout(fn) {
  const before = myLayout().shown.includes("agents");
  saveLayout(fn(myLayout())); paint();
  if (before !== myLayout().shown.includes("agents")) refreshDashboard();
}

function wire(scope = host) {
  const all = (sel) => [...(scope.matches?.(sel) ? [scope] : []), ...scope.querySelectorAll(sel)];
  all("[data-go]").forEach((b) => b.addEventListener("click", (e) => { e.preventDefault(); if (kcEdit) return; const g = b.dataset.go; if (/^https?:/.test(g)) open(g, "_blank", "noopener"); else nav?.(g.replace(/^#\/?/, "")); }));
  all("[data-ask]").forEach((b) => b.addEventListener("click", () => ask(b.dataset.ask)));
  // Tryk på en ledig agent → skriv opgaven med det samme (feltet i kernen udfyldes og får fokus)
  all("[data-agent]").forEach((b) => b.addEventListener("click", () => {
    if (kcEdit) return;
    const i = host.querySelector("#kcAskIn");
    if (!i || i.offsetParent === null) return ask(`Jeg vil give ${b.dataset.agent}-agenten en opgave:`);
    i.value = `${b.dataset.agent}-agenten: `; i.scrollIntoView({ block: "center", behavior: "smooth" }); i.focus({ preventScroll: true }); i.setSelectionRange(i.value.length, i.value.length);
  }));
  all("[data-yes]").forEach((b) => b.addEventListener("click", () => decide(b.dataset.yes, true, b)));
  all("[data-no]").forEach((b) => b.addEventListener("click", () => decide(b.dataset.no, false, b)));
  all("#kcAsk").forEach((f) => f.addEventListener("submit", (e) => { e.preventDefault(); ask(host.querySelector("#kcAskIn").value); }));
  all("#kcRefresh, [data-retry]").forEach((b) => b.addEventListener("click", () => load(true)));
  all("#kcHolo").forEach((b) => b.addEventListener("click", () => document.querySelector("#dashHome #holoGo")?.click()));
  all("#kcHide").forEach((b) => b.addEventListener("click", () => { state.settings.kcHome = false; save("settings"); kcEdit = false; orbMounted = null; paint(); refreshDashboard(); }));
  all("#kcShow").forEach((b) => b.addEventListener("click", () => { state.settings.kcHome = true; save("settings"); orbMounted = null; paint(); refreshDashboard(); }));
  all("#kcEdit").forEach((b) => b.addEventListener("click", () => setEdit(!kcEdit)));
  all("#kcEditDone").forEach((b) => b.addEventListener("click", () => setEdit(false)));
  all("[data-kmv]").forEach((b) => b.addEventListener("click", () => changeLayout((l) => movePanel(l, b.dataset.k, +b.dataset.kmv))));
  all("[data-khide]").forEach((b) => b.addEventListener("click", () => changeLayout((l) => togglePanel(l, b.dataset.khide, false))));
  all("[data-kshow]").forEach((b) => b.addEventListener("click", () => changeLayout((l) => togglePanel(l, b.dataset.kshow, true))));
  // Hold fingeren på et panel → tilpas (flyt/skjul), ligesom på kortene nedenunder
  if (isHome && !kcEdit) all(".kc-panel").forEach((p) => {
    let t = null, x0 = 0, y0 = 0; const cancel = () => { clearTimeout(t); t = null; };
    p.addEventListener("pointerdown", (e) => { if (e.target.closest("input, textarea")) return; x0 = e.clientX; y0 = e.clientY; t = setTimeout(() => { t = null; held = Date.now(); setEdit(true); }, 450); });
    p.addEventListener("pointermove", (e) => { if (t && Math.hypot(e.clientX - x0, e.clientY - y0) > 10) cancel(); });
    ["pointerup", "pointercancel", "pointerleave"].forEach((ev) => p.addEventListener(ev, cancel));
  });
}
let held = 0;
/** Den sammenfoldede linje siger, HVAD der ikke virker – ikke bare at noget gør det. */
export function foldedText(o, list = []) {
  const bad = list.filter((x) => x.tone === "bad");
  return bad.length ? `${bad[0].name} virker ikke${bad.length > 1 ? ` + ${bad.length - 1}` : ""}` : o.text;
}
if (typeof document !== "undefined") document.addEventListener("click", (e) => { if (Date.now() - held < 600 && e.target.closest?.("#kcHome, #kcBelow")) { e.preventDefault(); e.stopPropagation(); } }, true);

function stop() { timers.forEach(clearInterval); timers = []; unsub?.(); unsub = null; }

export function renderCommand(root, { go, home = false } = {}) {
  stop();
  host = root; nav = go; orbMounted = null; isHome = home; first = true; kcEdit = false;
  root.classList.add("kc-view");
  paint();
  load(true);
  // Uret hvert sekund; agenter/opgaver hvert 10. sek.; resten hvert minut – kun mens siden er synlig.
  timers.push(setInterval(() => { if (!host?.isConnected) return stop(); const t = host.querySelector("#kcTime"); if (t) t.textContent = hms(new Date()); }, 1000));
  timers.push(setInterval(() => { if (!document.hidden) load(false); }, 10000));
  timers.push(setInterval(() => { if (!document.hidden) load(true); }, 60000));
  // Kernens tilstand følger pulsen med det samme (rigtige hændelser: AI'en tænker, stemmen lytter, agenter arbejder)
  unsub = Pulse.onPulse((p) => {
    if (!host?.isConnected) return stop();
    const st = coreState(p.state, { serverDown: !!S.backend?.error });
    const el = host.querySelector("#kcCoreTxt"); if (el) { el.textContent = CORE_TEXT[st] || "Klar"; el.className = `kc-state ${st}`; }
    host.querySelector(".kc")?.setAttribute("data-core", st);
    const t = host.querySelector("#kcTalkTxt"); if (t) t.textContent = Pulse.LABELS[p.state] || "Klar";
  });
}
