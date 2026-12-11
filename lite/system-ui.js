// Siden "System": om alle dele af Jarvis virker – appen, serveren, databasen, baggrundskørslen, agenterne, computerne og AI'en.
// Hver del tjekkes for sig, så én del, der er nede, ikke skjuler resten.
import { CHAT_API, esc } from "./core.js";
import { api, health, isConnected } from "./account.js";
import { loadGateway } from "./ai-center.js";
import { ownAiConfig, testOwnAi } from "./own-ai.js";
import { appVersion } from "./connections-ui.js";
import { overall, rows, TONE_TEXT } from "./system.js";

let state = {}, host = null, busy = false;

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
        <button class="btn ghost sm" type="button" id="sysAi">AI-modeller</button></div>
    </div>`;
}

const paint = () => { if (host?.isConnected) { host.innerHTML = html(); wire(); } };
let nav = null;
function wire() {
  host.querySelector("#sysAgain")?.addEventListener("click", () => check());
  host.querySelector("#sysLive")?.addEventListener("click", () => nav?.("live"));
  host.querySelector("#sysAi")?.addEventListener("click", () => nav?.("more"));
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
}
