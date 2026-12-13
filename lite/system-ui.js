// Siden "System": om alle dele af Jarvis virker – appen, serveren, databasen, baggrundskørslen, agenterne, computerne og AI'en.
// Hver del tjekkes for sig, så én del, der er nede, ikke skjuler resten.
import { CHAT_API, esc } from "./core.js";
import { api, cachedUser, health, isConnected } from "./account.js";
import { resultRows, summaryLine, trend } from "./bench.js";
import { loadGateway } from "./ai-center.js";
import { ownAiConfig, testOwnAi } from "./own-ai.js";
import { appVersion } from "./connections-ui.js";
import { overall, rows, TONE_TEXT } from "./system.js";

let state = {}, host = null, busy = false, bench = null, benchBusy = false, benchErr = "";

const icon = { ok: "ok", warn: "warn", bad: "bad", idle: "idle", wait: "idle" };

function html() {
  const list = rows(state), o = overall(list);
  return `<h2>System</h2>
    <p class="muted lv-lead">Om alle dele af Jarvis virker lige nu – tjekket direkte, ikke gættet.</p>
    <div class="card lv-card" id="sysCard" aria-live="polite">
      <p class="lv-head"><span class="lv-dot ${icon[o.tone]}" aria-hidden="true"></span><b id="sysHead">${esc(o.text)}</b></p>
      <ul class="lv-list" id="sysList">${list.map((r) => `<li class="lv-row sys-row" data-sys="${r.id}">
        <span class="lv-dot ${icon[r.tone]}" aria-hidden="true"></span>
        <span class="lv-main"><span class="lv-top"><b>${esc(r.name)}</b><span class="lv-st ${icon[r.tone]}">${esc(TONE_TEXT[r.tone])}</span></span>
          <span class="lv-goal">${esc(r.text)}</span>${r.hint ? `<span class="lv-sub muted">${esc(r.hint)}</span>` : ""}</span></li>`).join("")}</ul>
      <div class="row"><button class="btn sm" type="button" id="sysAgain"${busy ? " disabled" : ""}>${busy ? "Tjekker…" : "Tjek igen"}</button>
        <button class="btn ghost sm" type="button" id="sysLive">Live</button>
        <button class="btn ghost sm" type="button" id="sysAi">AI-modeller</button>
        <button class="btn ghost sm" type="button" data-go-page="infrastruktur">Infrastruktur</button></div>
    </div>
    ${cachedUser()?.role === "super_admin" && isConnected() ? benchCard() : ""}`;
}

function benchCard() {
  const last = bench?.runs?.[0];
  const t = trend(bench?.runs);
  return `<h3 class="lv-h">Benchmark</h3><div class="card" id="benchCard">
    <p class="muted">Faste opgaver (ræsonnement, kode, værktøjer, hukommelse) kørt gennem de rigtige agenter og kontrolleret automatisk. Kør den efter ændringer for at se, om Jarvis blev bedre. Tager 1–4 minutter.</p>
    ${benchErr ? `<p class="lv-note">${esc(benchErr)}</p>` : ""}
    ${last ? `<p><b id="benchSum">${esc(summaryLine(last))}</b> <span class="muted">· ${esc(String(last.at).slice(0, 16).replace("T", " "))}</span></p>
      <ul class="lv-list">${resultRows(last).map((r) => `<li class="lv-row"><span class="lv-dot ${r.ok ? "ok" : "bad"}" aria-hidden="true"></span>
        <span class="lv-main"><span class="lv-top"><b>${esc(r.id)}</b><span class="muted">${esc(r.category)}</span></span><span class="lv-sub muted">${esc(r.text)}</span></span></li>`).join("")}</ul>
      ${t.length > 1 ? `<p class="muted">Udvikling: ${t.map((x) => (x.rate == null ? "–" : `${Math.round(x.rate * 100)} %`)).join(" → ")}</p>` : ""}`
      : `<p class="muted" id="benchSum">Ikke kørt endnu.</p>`}
    <div class="row"><button class="btn sm" type="button" id="benchRun"${benchBusy ? " disabled" : ""}>${benchBusy ? "Kører… (op til 4 min.)" : "Kør hurtig runde"}</button>
      <button class="btn ghost sm" type="button" id="benchFull"${benchBusy ? " disabled" : ""}>Med research</button></div></div>`;
}

async function loadBench() {
  try { bench = await api("/api/bench", { timeoutMs: 15000 }); benchErr = ""; }
  catch (e) { bench = null; benchErr = e?.status === 404 ? "Serveren er ikke opdateret til benchmark endnu." : ""; }
  paint();
}

async function runBench(full) {
  if (benchBusy) return;
  benchBusy = true; benchErr = ""; paint();
  try {
    const run = await api("/api/bench/run", { method: "POST", body: full ? { full: true, tasks: ["research-fact", "research-compare", "team-plan"] } : {}, timeoutMs: 280000 });
    bench = { ...(bench || {}), runs: [run, ...((bench?.runs) || [])] };
  } catch (e) { benchErr = e?.message || "Benchmark kunne ikke køres"; }
  benchBusy = false; paint();
}

const paint = () => { if (host?.isConnected) { host.innerHTML = html(); wire(); } };
let nav = null;
function wire() {
  host.querySelector("#sysAgain")?.addEventListener("click", () => check());
  host.querySelector("#sysLive")?.addEventListener("click", () => nav?.("live"));
  host.querySelector("#sysAi")?.addEventListener("click", () => nav?.("more"));
  host.querySelector("#benchRun")?.addEventListener("click", () => runBench(false));
  host.querySelector("#benchFull")?.addEventListener("click", () => runBench(true));
}

export async function check() {
  if (busy) return;
  busy = true;
  const loggedIn = isConnected();
  state = { online: navigator.onLine !== false, loggedIn, appVersion: state.appVersion };
  paint();
  const own = ownAiConfig();
  const jobs = [
    appVersion().then((v) => { state.appVersion = v; }),
    loadGateway(CHAT_API).then((g) => { state.gateway = g; }),
  ];
  if (loggedIn) {
    jobs.push(health().then((h) => { state.backend = { ok: true, version: h?.version, database: !!h?.database }; },
      () => { state.backend = { error: "offline" }; }));
    jobs.push(api("/api/system/health", { timeoutMs: 20000 }).then((s) => { state.system = s; },
      (e) => { state.system = { error: e?.status === 404 ? "old" : "offline" }; }));
  }
  if (own) jobs.push(testOwnAi(own).then((r) => { state.own = r; }, () => { state.own = { ok: false }; }));
  await Promise.all(jobs.map((p) => p.then(paint, paint)));
  busy = false;
  paint();
}

export function renderSystem(root, { go } = {}) {
  host = root; nav = go;
  paint();
  check();
  if (cachedUser()?.role === "super_admin" && isConnected()) loadBench();
}
