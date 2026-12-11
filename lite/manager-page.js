// Agenter → Manager: start store opgaver direkte her, følg dem live, se historik og nøgletal,
// og bestem hvor meget Manageren må (antal trin, værktøjskald, rettelsesrunder, kvalitetstjek og hvad der kræver godkendelse).
import { $, $$, esc, save, state, toast, uid } from "./core.js";
import { SPECIALISTS, LIMITS, managerLimits, RISK_LABEL } from "./manager.js";
import { runManagerInChat, renderRunCard, isManagerActive, cancelManager } from "./manager-ui.js";

const ST = { running: ["Kører", "acc"], done: ["Færdig", "ok"], partial: ["Delvist løst", "warn"], failed: ["Fejlede", "bad"], cancelled: ["Stoppet", ""], stale: ["Afbrudt", ""] };
const EXAMPLES = [
  "Lav en ugeplan for rengøringsholdet ud fra mine kunder og send mig et overblik",
  "Undersøg hvad et typisk parcelhus i Odense SV er solgt for det seneste år, med kilder",
  "Tegn et 120 m² hus med 3 værelser og lav et budget",
];

/** Nøgletal for Managerens kørsler på enheden. Ren funktion. */
export function runSummary(runs = []) {
  const ended = runs.filter((r) => r.status && r.status !== "running");
  const ok = ended.filter((r) => r.status === "done").length;
  const durs = ended.filter((r) => r.startedAt != null && r.endedAt != null && r.endedAt >= r.startedAt).map((r) => (r.endedAt - r.startedAt) / 1000);
  const spec = {};
  for (const r of runs) for (const s of r.steps || []) {
    if (!s.agent) continue;
    const m = (spec[s.agent] ||= { steps: 0, done: 0, failed: 0 });
    m.steps++; if (s.status === "done") m.done++; if (s.status === "failed") m.failed++;
  }
  const tools = {};
  for (const r of runs) for (const s of r.steps || []) for (const c of s.calls || []) tools[c.tool] = (tools[c.tool] || 0) + 1;
  return {
    total: runs.length, ended: ended.length, ok,
    successRate: ended.length ? Math.round((ok / ended.length) * 100) : null,
    avgSeconds: durs.length ? Math.round(durs.reduce((a, b) => a + b, 0) / durs.length) : null,
    specialists: spec,
    topTools: Object.entries(tools).sort((a, b) => b[1] - a[1]).slice(0, 6),
  };
}
const dur = (s) => (s == null ? "–" : s < 60 ? `${s} sek` : `${Math.round(s / 60)} min`);
const when = (t) => (t ? new Date(t).toLocaleString("da-DK", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "");

let host = null, nav = () => {}, liveId = null, openId = null;

export function renderManagerPage(mount, { go } = {}) {
  host = mount; if (go) nav = go;
  draw();
}

function managerConv() {
  // Én fast samtale til opgaver startet herfra, så de også kan læses og fortsættes i chatten
  let c = (state.conversations || []).find((x) => x.managerPage);
  if (!c) { c = { id: uid(), title: "Manager-opgaver", agent: "manager", folder: null, messages: [], createdAt: Date.now(), managerPage: true }; state.conversations.unshift(c); save("conversations"); }
  return c;
}

function draw() {
  if (!host?.isConnected) return;
  const runs = state.runs || [], sum = runSummary(runs), L = managerLimits(state.settings.manager || {});
  const active = isManagerActive();
  host.innerHTML = `
    <div class="mg-intro"><p>Manageren deler en stor opgave op i trin, giver hvert trin til den rette specialist, kvalitetstjekker resultatet og retter det, hvis noget mangler. Den kører på denne enhed med din valgte AI-model.</p></div>
    <form class="card mg-new" id="mgForm">
      <label for="mgGoal">Ny opgave til Manageren</label>
      <textarea id="mgGoal" rows="3" maxlength="6000" required placeholder="Beskriv resultatet du vil have – jo mere konkret, jo bedre plan" ${active ? "disabled" : ""}></textarea>
      <div class="mg-ex">${EXAMPLES.map((e, i) => `<button type="button" class="starter" data-ex="${i}" ${active ? "disabled" : ""}>${esc(e)}</button>`).join("")}</div>
      <div class="row" style="gap:6px"><button class="btn" type="submit" ${active ? "disabled" : ""}>Start opgave</button>
        ${active ? `<button class="btn ghost" type="button" id="mgStop">Stop kørende opgave</button><span class="muted" style="font-size:12.5px">En opgave kører allerede.</span>` : ""}</div>
    </form>
    <div id="mgLive"></div>
    <div class="mg-kpis tm-kpis" role="list">
      <div role="listitem"><b>${sum.total}</b><small>opgaver</small></div>
      <div role="listitem"><b>${sum.successRate == null ? "–" : sum.successRate + " %"}</b><small>løst helt</small></div>
      <div role="listitem"><b>${dur(sum.avgSeconds)}</b><small>gns. tid</small></div>
      <div role="listitem"><b>${Object.keys(sum.specialists).length}</b><small>specialister brugt</small></div>
    </div>
    <h3>Historik</h3>
    <div class="card mg-hist" style="padding:4px 14px">${runs.length ? runs.map(histRow).join("") : `<div class="empty">Ingen opgaver endnu. Start én ovenfor eller skriv "manager: …" i chatten.</div>`}</div>
    <div class="mg-cols">
      <section><h3>Specialister</h3><div class="card" style="padding:4px 14px">${Object.entries(SPECIALISTS).map(([k, a]) => {
        const m = sum.specialists[k];
        return `<div class="item"><span class="st-light ${m?.failed ? "bad" : m ? "ok" : ""}" style="margin-top:7px"></span>
          <div class="body"><b>${esc(a.name)}</b><div class="sub">${esc(a.role)}</div></div>
          <div class="ag-num">${m ? `<b>${m.done}/${m.steps}</b><small>trin løst</small>` : `<small>ikke brugt</small>`}</div></div>`;
      }).join("")}</div>
      ${sum.topTools.length ? `<p class="muted" style="font-size:12.5px">Mest brugte værktøjer: ${sum.topTools.map(([t, n]) => `${esc(t)} (${n})`).join(", ")}</p>` : ""}</section>
      <section><h3>Indstillinger</h3>${settingsForm(L)}</section>
    </div>`;
  wire();
  if (liveId) showLive(liveId);
}

function histRow(r) {
  const st = r.status === "running" && !isManagerActive() ? "stale" : r.status;
  const [t, c] = ST[st] || ST.running;
  const isOpen = openId === r.id;
  const done = (r.steps || []).filter((s) => s.status === "done").length;
  return `<div class="item job ${isOpen ? "open" : ""}">
    <div class="body"><button class="linkrow" type="button" data-run-open="${r.id}"><span>${esc((r.request || r.goal || "").slice(0, 140))}</span></button>
      <div class="sub">${esc(when(r.startedAt))} · ${done}/${(r.steps || []).length} trin${r.endedAt && r.startedAt ? ` · ${dur(Math.round((r.endedAt - r.startedAt) / 1000))}` : ""}${r.qa ? ` · QA ${r.qa.ok ? "ok" : "mangler noget"}` : ""}</div>
      ${isOpen ? `<div class="mg-detail" data-run-detail="${r.id}"></div>
        ${r.answer ? `<div class="mg-answer">${esc(r.answer)}</div>` : ""}
        <div class="row" style="gap:6px;margin-top:8px">
          <button class="btn sub sm" type="button" data-again="${r.id}" ${isManagerActive() ? "disabled" : ""}>Kør igen</button>
          ${r.convId && (state.conversations || []).some((x) => x.id === r.convId) ? `<button class="btn ghost sm" type="button" data-chat="${r.convId}">Åbn i chat</button>` : ""}
          <button class="btn ghost sm" type="button" data-del="${r.id}">Fjern fra historik</button>
        </div>` : ""}</div>
    <div class="job-side"><span class="badge ${c}">${t}</span></div></div>`;
}

function settingsForm(L) {
  return `<form class="card mg-set" id="mgSet">
    <label>Højst antal trin i en plan <output>${L.maxSteps}</output><input type="range" name="maxSteps" min="2" max="10" value="${L.maxSteps}"/></label>
    <label>Højst værktøjskald pr. trin <output>${L.maxToolCalls}</output><input type="range" name="maxToolCalls" min="1" max="8" value="${L.maxToolCalls}"/></label>
    <label>Rettelsesrunder efter kvalitetstjek <output>${L.repairRounds}</output><input type="range" name="repairRounds" min="0" max="2" value="${L.repairRounds}"/></label>
    <label class="chk"><input type="checkbox" name="autoPlan" ${state.settings.autoPlan !== false ? "checked" : ""}/> Lad Jarvis selv lave en plan i chatten, når en besked tydeligt har flere trin</label>
    <label class="chk"><input type="checkbox" name="qa" ${L.qa ? "checked" : ""}/> Kvalitetstjek resultatet før svaret</label>
    <label>Må gøre uden at spørge<select name="autoAllowMax">${[0, 1, 2].map((r) => `<option value="${r}" ${r === L.autoAllowMax ? "selected" : ""}>${r === 0 ? "Kun læse" : r === 1 ? "Læse og oprette" : "Læse, oprette og ændre"}</option>`).join("")}</select></label>
    <p class="muted" style="font-size:12px">Eksterne handlinger (${esc(RISK_LABEL[3])} og derover), fx at sende mails, kræver altid din godkendelse.</p>
    <div class="row" style="gap:6px"><button class="btn sm" type="submit">Gem</button><button class="btn ghost sm" type="button" id="mgReset">Standard</button></div>
  </form>`;
}

function wire() {
  $$("[data-ex]", host).forEach((b) => (b.onclick = () => { $("#mgGoal", host).value = EXAMPLES[+b.dataset.ex]; $("#mgGoal", host).focus(); }));
  $("#mgForm", host).onsubmit = (e) => { e.preventDefault(); start($("#mgGoal", host).value.trim()); };
  $("#mgStop", host)?.addEventListener("click", () => { cancelManager(); toast("Stopper efter det aktuelle trin…"); });
  $$("[data-run-open]", host).forEach((b) => (b.onclick = () => { openId = openId === b.dataset.runOpen ? null : b.dataset.runOpen; draw(); }));
  $$("[data-run-detail]", host).forEach((el) => { const r = (state.runs || []).find((x) => x.id === el.dataset.runDetail); if (r) el.append(renderRunCard(r)); });
  $$("[data-again]", host).forEach((b) => (b.onclick = () => { const r = state.runs.find((x) => x.id === b.dataset.again); if (r) start(r.request); }));
  $$("[data-chat]", host).forEach((b) => (b.onclick = () => { state.settings.currentConv = b.dataset.chat; save("settings"); nav("chat"); }));
  $$("[data-del]", host).forEach((b) => (b.onclick = () => { state.runs = (state.runs || []).filter((x) => x.id !== b.dataset.del); save("runs"); openId = null; draw(); }));
  const f = $("#mgSet", host);
  f.querySelectorAll("input[type=range]").forEach((i) => (i.oninput = () => { i.previousElementSibling.value = i.value; }));
  f.onsubmit = (e) => {
    e.preventDefault();
    const fd = new FormData(f);
    state.settings.manager = managerLimits({ maxSteps: fd.get("maxSteps"), maxToolCalls: fd.get("maxToolCalls"), repairRounds: fd.get("repairRounds"), qa: fd.get("qa") === "on", autoAllowMax: fd.get("autoAllowMax") });
    state.settings.autoPlan = fd.get("autoPlan") === "on";      // fordeleren i chatten (route.js)
    save("settings"); toast("Manager-indstillinger gemt");
  };
  $("#mgReset", host).onclick = () => { delete state.settings.manager; save("settings"); toast(`Standard: ${LIMITS.maxSteps} trin, kvalitetstjek til`); draw(); };
}

async function start(text) {
  if (!text) return;
  if (isManagerActive()) return toast("Manageren er allerede i gang med en opgave");
  const conv = managerConv();
  const before = new Set((state.runs || []).map((r) => r.id));
  const p = runManagerInChat(text, conv, { onChange: () => {
    const v = (state.runs || []).find((r) => !before.has(r.id));
    if (v && liveId !== v.id) { liveId = v.id; draw(); }
  } });
  try { await p; } catch (e) { toast(e.message || String(e)); }
  draw();
}

function showLive(id) {
  const el = $("#mgLive", host), v = (state.runs || []).find((r) => r.id === id);
  if (!el || !v) return;
  el.innerHTML = `<h3>Kører nu</h3>`;
  el.append(renderRunCard(v));
  if (v.status !== "running") {
    if (v.answer) el.insertAdjacentHTML("beforeend", `<div class="card mg-answer">${esc(v.answer)}</div>`);
    el.insertAdjacentHTML("beforeend", `<div class="row" style="gap:6px;margin:6px 0 14px"><button class="btn ghost sm" type="button" data-chat="${v.convId || ""}">Åbn i chat</button><button class="btn ghost sm" type="button" id="mgClear">Skjul</button></div>`);
    el.querySelector("[data-chat]").onclick = () => { state.settings.currentConv = v.convId; save("settings"); nav("chat"); };
    el.querySelector("#mgClear").onclick = () => { liveId = null; el.innerHTML = ""; };
  }
}
