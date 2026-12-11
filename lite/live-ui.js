// Siden "Live": hvad agenterne laver lige nu. Følger selv med (hvert 2,5 sek., når noget kører; pause når appen er skjult)
// og tegner kun om, når serveren melder en ændring – tiderne tæller videre i mellemtiden.
import { esc, toast } from "./core.js";
import { api, isConnected, jobs } from "./account.js";
import { canContinue, canPause, detail, elapsed, flatten, forest, headline, merge, nextDelay, statusText, statusTone, usage } from "./live.js";

let host = null, nav = null, snap = null, timer = null, tick = null, failures = 0, note = "", lastOk = 0, usageOpen = false;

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
  return `<h2>Live</h2>
    <p class="muted lv-lead">Hvad agenterne laver lige nu. Siden følger selv med.</p>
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
    </div>`;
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
