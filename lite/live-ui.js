// Siden "Live": hvad agenterne laver lige nu. Følger selv med (hvert 2,5 sek., når noget kører; pause når appen er skjult)
// og tegner kun om, når serveren melder en ændring – tiderne tæller videre i mellemtiden.
import { esc, toast } from "./core.js";
import { api, isConnected, jobs } from "./account.js";
import { bars, canContinue, canPause, cardInfo, detail, elapsed, flatten, forest, headline, kpiTiles, merge, messages, nextDelay, num, statusText, statusTone, usage } from "./live.js";

let host = null, nav = null, snap = null, timer = null, tick = null, failures = 0, note = "", lastOk = 0, usageOpen = false;
let view = "grid", side = "activity", openCard = "";

const KPI_ICON = { agents: "◎", done: "✓", time: "◷", rate: "↗", calls: "⌁" };

function kpis() {
  return `<div class="cc-kpis" id="ccKpis">${kpiTiles(snap).map((t) => `<div class="cc-kpi ${t.tone}" data-kpi="${t.id}">
    <span class="cc-ki" aria-hidden="true">${KPI_ICON[t.id]}</span><span><b>${esc(t.value)}</b><small>${esc(t.label)}</small><em>${esc(t.sub)}</em></span></div>`).join("")}</div>`;
}

function card(c) {
  const i = cardInfo(c), job = c.job ? (snap?.active || []).find((j) => j.id === c.job) : null;
  const initial = esc(String(c.name || "?").trim().charAt(0).toUpperCase());
  return `<article class="cc-card ${i.tone}" data-card="${esc(c.key)}">
    <header><span class="cc-av" aria-hidden="true">${initial}</span><span class="cc-nm"><b>${esc(c.name)}</b><small>${esc(c.agent)}${i.model ? ` · ${esc(i.model)}` : ""}</small></span>
      <span class="cc-badge ${i.tone}">${esc(i.label)}</span></header>
    <div class="cc-stats">${i.stats.map(([v, l]) => `<span><b>${esc(v)}</b><small>${esc(l)}</small></span>`).join("")}</div>
    <p class="cc-doing"><span class="lv-dot ${i.tone}" aria-hidden="true"></span>${esc(i.doing)}</p>
    ${openCard === c.key ? `<div class="cc-more">${job ? `<p class="muted">${esc(detail(job, Date.now()))}</p>` : ""}<p class="muted">${num(c.done)} løst · ${num(c.failed)} fejlede af de seneste ${num(c.tasks)}</p></div>` : ""}
    <div class="cc-acts">
      ${job && canPause(job) ? `<button class="btn ghost sm" type="button" data-pause="${job.id}">Pause</button>` : ""}
      ${job && canContinue(job) ? `<button class="btn sm" type="button" data-cont="${job.id}">Fortsæt</button>` : ""}
      <button class="btn ghost sm" type="button" data-more="${esc(c.key)}" aria-expanded="${openCard === c.key}">Detaljer</button>
      ${job && !job.stopping ? `<button class="btn ghost sm lv-stop" type="button" data-stop="${job.id}">Stop</button>` : ""}
    </div></article>`;
}

function sidePanel(now) {
  const tabs = [["activity", "Aktivitet"], ["messages", "Beskeder"], ["log", "Log"]];
  let body = "";
  if (side === "activity") {
    const b = bars(snap?.hourly);
    const k = snap?.kpis || {};
    body = `<section class="cc-box"><h4>Løste opgaver <span class="muted">seneste 24 t.</span></h4>
        ${b.length ? `<div class="cc-bars" role="img" aria-label="Løste og fejlede opgaver de seneste 24 timer">${b.map((x) => `<span title="${esc(x.label)}: ${x.done} løst, ${x.failed} fejlede" style="--h:${x.h}%"><i style="--f:${x.done + x.failed ? Math.round((x.failed / (x.done + x.failed)) * 100) : 0}%"></i></span>`).join("")}</div>` : `<p class="muted">Ingen data endnu.</p>`}</section>
      <section class="cc-box"><h4>Ressourcer</h4>
        ${[["I gang", snap?.working || 0, (snap?.agents || []).length || 1], ["I kø", snap?.queued || 0, Math.max(5, snap?.queued || 0)], ["Venter på dig", snap?.waiting || 0, Math.max(3, snap?.waiting || 0)]]
          .map(([l, v, m]) => `<div class="cc-res"><span>${l}</span><b>${num(v)}</b><span class="cc-meter"><i style="width:${Math.min(100, Math.round((v / m) * 100))}%"></i></span></div>`).join("")}
        <p class="muted cc-small">${num(k.calls || 0)} modelkald · ${num(k.tokens || 0)} tokens det seneste døgn</p></section>
      ${(snap?.recent || []).slice(0, 5).map((j) => `<div class="cc-event ${statusTone(j.status)}"><span class="lv-dot ${statusTone(j.status)}" aria-hidden="true"></span>
        <span><b>${esc(statusText(j.status))}</b> ${esc(j.name)}: ${esc(j.goal)}<small class="muted">${j.finished_at ? `for ${esc(elapsed(j.finished_at, now))} siden` : ""}</small></span></div>`).join("")}`;
  } else if (side === "messages") {
    const m = messages(snap);
    body = m.length ? m.map((x) => `<div class="cc-msg ${esc(x.kind)}"><b>${esc(x.agent)}</b> <span>${esc(x.text)}</span>${x.at ? `<small class="muted">${esc(String(x.at).slice(11, 16))}</small>` : ""}</div>`).join("")
      : `<p class="muted">Ingen beskeder mellem agenterne endnu. Når de spørger hinanden, giver opgaver videre eller skriver på tavlen, står det her.</p>`;
  } else {
    const bad = (snap?.recent || []).filter((j) => j.error);
    body = bad.length ? bad.map((j) => `<div class="cc-msg problem"><b>${esc(j.name)}</b> <span>${esc(j.error)}</span></div>`).join("")
      : `<p class="muted">Ingen fejl blandt de seneste opgaver.</p>`;
  }
  return `<aside class="cc-side" id="ccSide"><div class="cc-tabs" role="tablist">${tabs.map(([k, l]) => `<button type="button" role="tab" data-side="${k}" aria-selected="${side === k}" class="${side === k ? "on" : ""}">${l}</button>`).join("")}</div>${body}</aside>`;
}

const row = (j, level, now) => `<li class="lv-row" data-job="${j.id}" style="--lv:${Math.min(level, 4)}">
    ${level ? `<span class="lv-branch" aria-hidden="true"></span>` : ""}
    <span class="lv-dot ${statusTone(j.status)}" aria-hidden="true"></span>
    <span class="lv-main"><span class="lv-top"><b>${esc(j.name)}</b><span class="lv-st ${statusTone(j.status)}">${esc(statusText(j.status))}</span></span>
      <span class="lv-goal">${esc(j.goal)}</span>
      <span class="lv-sub muted" data-sub="${j.id}">${esc(detail(j, now))}</span></span>
    <span class="lv-acts">${canPause(j) ? `<button class="btn ghost sm" type="button" data-pause="${j.id}" aria-label="Sæt på pause: ${esc(j.goal)}">Pause</button>` : ""}
      ${canContinue(j) ? `<button class="btn sm" type="button" data-cont="${j.id}" aria-label="Fortsæt: ${esc(j.goal)}">Fortsæt</button>` : ""}
      ${j.stopping ? "" : `<button class="btn ghost sm lv-stop" type="button" data-stop="${j.id}" aria-label="Stop opgaven: ${esc(j.goal)}">Stop</button>`}</span></li>`;

const done = (j, now) => `<li class="lv-row lv-done" data-job="${j.id}">
    <span class="lv-dot ${statusTone(j.status)}" aria-hidden="true"></span>
    <span class="lv-main"><span class="lv-top"><b>${esc(j.name)}</b><span class="lv-st ${statusTone(j.status)}">${esc(statusText(j.status))}</span></span>
      <span class="lv-goal">${esc(j.goal)}</span>
      <span class="lv-sub muted">${j.error ? esc(j.error) + " · " : ""}${j.finished_at ? `for ${esc(elapsed(j.finished_at, now))} siden` : ""}</span></span>
    ${["failed", "timed_out", "review_failed"].includes(j.status) ? `<button class="btn ghost sm" type="button" data-retry="${j.id}">Prøv igen</button>` : ""}</li>`;

function html(now = Date.now()) {
  const h = !snap && note ? { tone: "warn", text: "Ingen forbindelse til serveren" } : headline(snap);
  const flat = flatten(forest(snap));
  const cards = snap?.agents || [];
  return `<h2>Live</h2>
    <p class="muted lv-lead">Kommandocentralen: hvad agenterne laver lige nu. Siden følger selv med.</p>
    ${snap ? kpis() : ""}
    <div class="cc-grid"><div class="cc-main">
    ${snap ? `<div class="cc-hd"><h3>Agenter (${cards.length})</h3><div class="segment sm" role="radiogroup" aria-label="Visning">
        <button type="button" data-view="grid" class="${view === "grid" ? "on" : ""}" aria-checked="${view === "grid"}" role="radio">Gitter</button>
        <button type="button" data-view="list" class="${view === "list" ? "on" : ""}" aria-checked="${view === "list"}" role="radio">Liste</button></div></div>
      ${cards.length ? `<div class="cc-cards ${view}" id="ccCards">${cards.map(card).join("")}</div>` : `<p class="muted">Ingen agenter har haft opgaver endnu.</p>`}` : ""}
    <div class="card lv-card" id="lvCard" aria-live="polite">
      <p class="lv-head"><span class="lv-dot ${h.tone}" aria-hidden="true"></span><b id="lvHead">${esc(h.text)}</b></p>
      ${note ? `<p class="lv-note" id="lvNote">${esc(note)}</p>` : ""}
      ${snap ? (flat.length ? `<h3 class="lv-h">I gang</h3><ul class="lv-list" id="lvActive">${flat.map((x) => row(x.job, x.level, now)).join("")}</ul>`
        : `<p class="muted lv-empty" id="lvEmpty">Ingen agenter arbejder lige nu. Giv en agent en opgave, så dukker den op her.</p>`) : ""}
      ${snap?.waiting ? `<div class="row"><button class="btn sm" type="button" id="lvApprove">Se hvad der venter på dig</button></div>` : ""}
      ${snap?.recent?.length ? `<h3 class="lv-h">Senest afsluttet</h3><ul class="lv-list" id="lvRecent">${snap.recent.map((j) => done(j, now)).join("")}</ul>` : ""}
      ${snap?.day ? (() => { const u = usage(snap); return `<details class="lv-usage" id="lvUsage"${usageOpen ? " open" : ""}>
        <summary><span class="lv-h">Forbrug det seneste døgn</span><span class="lv-usum" id="lvUsageSum">${esc(u.text)}</span></summary>
        ${u.rows.length ? `<ul class="lv-list lv-ulist">${u.rows.map((r) => `<li class="lv-urow"><b>${esc(r.name)}</b><span class="muted">${esc(r.text)}</span></li>`).join("")}</ul>
          <p class="muted lv-unote">Modelkald fra agenter og baggrundsopgaver på serveren. Chatten tæller ikke med her. Gratis-lofterne gælder pr. model hos udbyderen.</p>` : ""}
      </details>`; })() : ""}
      <p class="muted lv-foot" id="lvFoot"></p>
      <div class="row"><button class="btn ghost sm" type="button" id="lvAgents">Åbn agenter</button></div>
    </div></div>
    ${snap ? sidePanel(now) : ""}</div>`;
}

function draw() {
  if (!host?.isConnected) return;
  host.innerHTML = html();
  host.querySelectorAll("[data-stop]").forEach((b) => (b.onclick = async () => {
    b.disabled = true;
    try { await jobs.cancel(Number(b.dataset.stop)); toast("Stopper opgaven"); } catch (e) { toast(e.message || "Kunne ikke stoppe opgaven"); b.disabled = false; }
    load(true);
  }));
  host.querySelectorAll("[data-pause]").forEach((b) => (b.onclick = async () => {
    b.disabled = true;
    try { const j = await jobs.pause(Number(b.dataset.pause)); toast(j.status === "paused" ? "Sat på pause" : "Sættes på pause efter det aktuelle trin"); }
    catch (e) { toast(e.message || "Kunne ikke sætte på pause"); b.disabled = false; }
    load(true);
  }));
  host.querySelectorAll("[data-cont]").forEach((b) => (b.onclick = async () => {
    b.disabled = true; const id = Number(b.dataset.cont);
    jobs.cont(id).catch((e) => toast(e.message || "Kunne ikke fortsætte")).finally(() => load(true));   // kan tage lidt tid: den kører videre
    toast("Fortsætter"); setTimeout(() => load(true), 800);
  }));
  host.querySelectorAll("[data-retry]").forEach((b) => (b.onclick = async () => {
    b.disabled = true; const id = Number(b.dataset.retry);
    try { await jobs.retry(id); toast("Prøver igen"); jobs.run(id).catch(() => {}); } catch (e) { toast(e.message || "Kunne ikke prøve igen"); b.disabled = false; }
    load(true);
  }));
  host.querySelector("#lvAgents")?.addEventListener("click", () => nav?.("company"));
  host.querySelectorAll("[data-view]").forEach((b) => (b.onclick = () => { view = b.dataset.view; draw(); }));
  host.querySelectorAll("[data-side]").forEach((b) => (b.onclick = () => { side = b.dataset.side; draw(); }));
  host.querySelectorAll("[data-more]").forEach((b) => (b.onclick = () => { openCard = openCard === b.dataset.more ? "" : b.dataset.more; draw(); }));
  host.querySelector("#lvUsage")?.addEventListener("toggle", (e) => { usageOpen = e.target.open; });   // husk åben/lukket, når siden tegnes om
  host.querySelector("#lvApprove")?.addEventListener("click", () => nav?.("company"));
  foot();
}

/** Tiderne tæller videre hvert sekund uden at spørge serveren og uden at tegne listen om. */
function foot() {
  if (!host?.isConnected) return;
  const now = Date.now();
  for (const j of snap?.active || []) { const el = host.querySelector(`[data-sub="${j.id}"]`); if (el) el.textContent = detail(j, now); }
  const f = host.querySelector("#lvFoot");
  if (f) f.textContent = lastOk ? `Opdateret for ${elapsed(new Date(lastOk).toISOString(), now)} siden` : "";
}

async function load(now = false) {
  clearTimeout(timer);
  if (!host?.isConnected) return stop();
  if (document.hidden && !now) return;                           // pause, mens appen er skjult (se visibilitychange)
  const before = snap?.version || "", hadNote = note;
  try {
    const res = await api(`/api/jobs/live${before ? `?v=${encodeURIComponent(before)}` : ""}`, { timeoutMs: 15000 });
    snap = merge(snap, res); failures = 0; note = ""; lastOk = Date.now();
  } catch (e) {
    failures++;
    note = e?.status === 404 ? "Serveren er ikke opdateret til live-overblikket endnu."
      : e?.status === 401 ? "Du er logget ud – log ind igen for at følge agenterne."
      : "Kan ikke nå serveren lige nu – prøver igen.";
    if (e?.status === 404 || e?.status === 401) { draw(); return; }   // giver ikke mening at blive ved med at spørge
  }
  if (!host?.isConnected) return stop();
  if ((snap?.version || "") !== before || note !== hadNote || !host.querySelector("#lvCard")) draw(); else foot();
  const d = nextDelay({ open: (snap?.active || []).length, hidden: document.hidden, failures });
  if (d != null) timer = setTimeout(load, d);
}

function onVisible() { if (!document.hidden && host?.isConnected) load(true); }
function stop() { clearTimeout(timer); clearInterval(tick); document.removeEventListener("visibilitychange", onVisible); timer = tick = null; }

export function renderLive(mount, { go } = {}) {
  stop();
  host = mount; nav = go; snap = null; failures = 0; note = ""; lastOk = 0;
  if (!isConnected()) {
    host.innerHTML = `<h2>Live</h2><div class="card"><p>Live-overblikket viser agenternes opgaver på serveren. Log ind for at bruge det.</p>
      <button class="btn sm" type="button" id="lvLogin">Log ind</button></div>`;
    host.querySelector("#lvLogin").onclick = () => go?.("account");
    return;
  }
  draw();
  document.addEventListener("visibilitychange", onVisible);
  tick = setInterval(() => (host?.isConnected ? foot() : stop()), 1000);
  load(true);
}
