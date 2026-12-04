// Agent-oversigt: assistenterne i chatten, Manager-specialisterne (med rigtige kørselstal fra enheden)
// og – når du er logget ind – serverens agenter med grænser, metrikker og persistente opgaver.
import { $, $$, AGENTS, allowedAgents, esc, save, state, toast } from "./core.js";
import { SPECIALISTS } from "./manager.js";
import { computeDashboard } from "./dashboard.js";
import { ApiError, isConnected, jobs, JOB_STATUS, registry } from "./account.js";

let host, nav, seg = "local", open = null, busy = false;

export function renderAgents(mount, { go }) {
  host = mount; nav = go;
  host.innerHTML = `
    <h2>Agenter</h2>
    <div class="segment" role="tablist">
      <button data-seg="local" class="${seg === "local" ? "on" : ""}">På enheden</button>
      <button data-seg="server" class="${seg === "server" ? "on" : ""}">På serveren</button>
    </div>
    <div id="agBody"></div>`;
  $$("[data-seg]", host).forEach((b) => (b.onclick = () => { seg = b.dataset.seg; renderAgents(host, { go }); }));
  seg === "local" ? local() : server();
}

const ABOUT = {
  manager: "Deler store opgaver i trin, lader specialister udføre dem og kvalitetstjekker resultatet.",
  konstruktor: "BR18, konstruktioner, materialer, mængder og tilbud – med kildehenvisning til reglementet.",
  personal: "Hverdag, planlægning og beslutninger med fordele og ulemper.",
  planning: "Realistiske dags- og ugeplaner ud fra dine opgaver og deadlines.",
  research: "Søger i åbne kilder og din vidensbase og sammenfatter med kilder.",
  tekst: "Tilbud, breve, mails, hjemmesidetekster og opslag i den tone du beder om.",
  developer: "Hjemmesider og små apps som komplette filer i kodeværkstedet.",
  business: "Strategi, priser og drift for små virksomheder i byggeri og service.",
  marketing: "Tekster til hjemmeside, sociale medier og annoncer.",
  finance: "Budgetter og beregninger – fakta og scenarier, ikke investeringsråd.",
  document: "Referater, tilbud, beskrivelser og rapporter ud fra dine dokumenter.",
};
const about = (k, a) => ABOUT[k] || String(a.system || "").split(". ")[1] || "";

function local() {
  const d = computeDashboard(state);
  const allowed = new Set(allowedAgents());
  $("#agBody").innerHTML = `
    <h3>Assistenter i chatten</h3>
    <div class="agent-grid">${Object.entries(AGENTS).filter(([k]) => allowed.has(k)).map(([k, a]) => `
      <article class="agent-card">
        <div class="ac-top"><span class="ac-ic">${a.icon || "•"}</span><b>${esc(a.name)}</b>
          ${state.settings.agent === k ? `<span class="badge acc">valgt</span>` : ""}</div>
        <p>${esc(about(k, a))}</p>
        <div class="ac-caps">${[a.useKnowledge && "vidensbase", a.tasks && "opgaver", a.research && "internetkilder", a.code && "kode", a.calc && "beregnere"].filter(Boolean).map((c) => `<span class="cap">${c}</span>`).join("")}</div>
        <button class="btn sub sm" data-chat="${k}">Start samtale</button>
      </article>`).join("")}</div>
    <h3>Manager-specialister</h3>
    <p class="muted">Jarvis Manager fordeler trin til disse. Tallene er fra dine egne kørsler på denne enhed.</p>
    <div class="card" style="padding:4px 16px">${Object.entries(SPECIALISTS).map(([k, a]) => {
      const m = d.runStats[k];
      return `<div class="item"><span class="st-light ${m?.failed ? "bad" : m ? "ok" : ""}" style="margin-top:7px"></span>
        <div class="body"><b>${esc(a.name)}</b><div class="sub">${esc(a.role)}</div></div>
        <div class="ag-num">${m ? `<b>${m.done}/${m.steps}</b><small>trin løst</small>` : `<small>ikke brugt</small>`}</div></div>`;
    }).join("")}</div>`;
  $$("[data-chat]", host).forEach((b) => (b.onclick = () => { state.settings.agent = b.dataset.chat; save("settings"); nav("chat"); }));
}

// ---------------- server ----------------
async function server() {
  const body = $("#agBody");
  if (!isConnected()) {
    body.innerHTML = `<div class="card"><p>Server-agenter kører opgaver, der overlever at du lukker appen. De prøver igen ved fejl,
      stopper ved tidsgrænsen og får deres resultat tjekket af en uafhængig QA-agent.</p>
      <button class="btn sm" id="toAcc">Log ind</button></div>`;
    $("#toAcc").onclick = () => nav("account");
    return;
  }
  body.innerHTML = `<div class="muted">Henter…</div>`;
  let reg, list;
  try { [reg, list] = await Promise.all([registry.list(), jobs.list()]); }
  catch (e) { body.innerHTML = `<div class="warnbox">${esc(e.message)}</div>`; return; }
  const usable = reg.filter((a) => a.platform_enabled && a.limits.enabled);
  body.innerHTML = `
    <form class="card job-new" id="jobForm">
      <label>Ny opgave<textarea id="jobGoal" rows="3" maxlength="8000" placeholder="Beskriv hvad agenten skal nå frem til" required></textarea></label>
      <div class="row">
        <select id="jobAgent">${usable.map((a) => `<option value="${a.key}">${esc(a.name)}</option>`).join("")}</select>
        <button class="btn" type="submit" ${usable.length ? "" : "disabled"}>Start opgave</button>
      </div>
    </form>
    <h3>Opgaver</h3>
    <div class="card" style="padding:4px 16px" id="jobList">${list.length ? list.map(jobRow).join("") : `<div class="empty">Ingen opgaver endnu.</div>`}</div>
    <h3>Agenter og grænser</h3>
    <div class="agent-grid">${reg.map(regCard).join("")}</div>`;
  wireServer(reg);
}

function jobRow(j) {
  const [t, c] = JOB_STATUS[j.status] || [j.status, ""];
  const isOpen = open === j.id;
  return `<div class="item job ${isOpen ? "open" : ""}" data-job="${j.id}">
    <div class="body"><button class="linkrow" data-open="${j.id}"><span>${esc(j.goal.slice(0, 120))}</span></button>
      <div class="sub">${esc(j.agent)} · forsøg ${j.attempts}/${j.max_attempts}${j.error ? ` · <span class="bad-t">${esc(j.error.slice(0, 120))}</span>` : ""}</div>
      ${isOpen ? `<div class="job-detail" id="jd-${j.id}"><div class="muted">Henter…</div></div>` : ""}</div>
    <div class="job-side"><span class="badge ${c}">${t}</span>${actions(j)}</div></div>`;
}

function actions(j) {
  const b = [];
  if (!j.terminal) b.push(`<button class="btn ghost sm" data-act="cancel" data-id="${j.id}">Annullér</button>`);
  if (["failed", "timed_out", "cancelled", "review_failed"].includes(j.status)) b.push(`<button class="btn sub sm" data-act="retry" data-id="${j.id}">Prøv igen</button>`);
  if (j.status === "queued") b.push(`<button class="btn sub sm" data-act="run" data-id="${j.id}">Kør</button>`);
  if (j.status === "waiting_approval") b.push(`<button class="btn sub sm" data-act="resume" data-id="${j.id}">Fortsæt</button>`);
  return b.join("");
}

function detail(j) {
  const log = (j.log || []).map((x) => `<li><b>${esc((JOB_STATUS[x.to] || [x.to])[0])}</b>${x.note ? ` – ${esc(x.note)}` : ""}${x.at ? ` <small>${esc(new Date(x.at).toLocaleTimeString("da-DK"))}</small>` : ""}</li>`).join("");
  const steps = (j.steps || []).map((s) => `<li class="${s.ok ? "" : "bad-t"}">${esc(s.tool)}${s.ok ? "" : " – " + esc(String(s.error || "fejl").slice(0, 160))}</li>`).join("");
  const rv = j.review ? `<div class="${j.review.ok ? "okbox" : "warnbox"}"><b>Kvalitetstjek:</b> ${j.review.ok ? "godkendt" : "fandt problemer"}${j.review.summary ? " – " + esc(j.review.summary) : ""}
      ${(j.review.issues || []).length ? `<ul>${j.review.issues.map((i) => `<li>${esc(i)}</li>`).join("")}</ul>` : ""}</div>` : "";
  return `${j.result ? `<div class="job-result">${esc(j.result)}</div>` : ""}${rv}
    ${steps ? `<div class="sub">Værktøjer</div><ul class="job-steps">${steps}</ul>` : ""}
    <div class="sub">Forløb</div><ol class="job-log">${log}</ol>`;
}

function regCard(a) {
  const m = a.metrics, l = a.limits;
  const off = !a.platform_enabled ? "slået fra af administratoren" : !l.enabled ? "slået fra" : "";
  return `<article class="agent-card ${off ? "off" : ""}">
    <div class="ac-top"><b>${esc(a.name)}</b>${off ? `<span class="badge">${off}</span>` : ""}</div>
    <p>${esc(a.description)}</p>
    <div class="ac-metrics">${m ? `
      <div><b>${m.jobs}</b><small>opgaver</small></div>
      <div><b>${m.success_rate == null ? "–" : Math.round(m.success_rate * 100) + " %"}</b><small>lykkedes</small></div>
      <div><b>${m.avg_seconds == null ? "–" : m.avg_seconds + " s"}</b><small>gns. tid</small></div>` : `<small class="muted">Ingen opgaver endnu</small>`}</div>
    <details><summary>Grænser</summary>
      <form class="limits" data-key="${a.key}">
        <label><input type="checkbox" name="enabled" ${l.enabled ? "checked" : ""} ${a.platform_enabled ? "" : "disabled"}/> Aktiv</label>
        <label><input type="checkbox" name="qa" ${l.qa ? "checked" : ""}/> Kvalitetstjek af resultatet</label>
        <label>Maks. trin <input type="number" name="max_steps" min="1" max="${a.caps.max_steps}" value="${l.max_steps}"/></label>
        <label>Tidsgrænse (s) <input type="number" name="timeout_s" min="5" max="${a.caps.timeout_s}" value="${l.timeout_s}"/></label>
        <label>Forsøg <input type="number" name="max_attempts" min="1" max="${a.caps.max_attempts}" value="${l.max_attempts}"/></label>
        <button class="btn sub sm" type="submit">Gem grænser</button>
      </form></details>
  </article>`;
}

async function act(fn, okMsg) {
  if (busy) return;
  busy = true;
  try { const r = await fn(); if (okMsg) toast(okMsg); return r; }
  catch (e) { toast(e instanceof ApiError ? e.message : "Fejl: " + e.message, 5000); }
  finally { busy = false; }
}

function wireServer() {
  $("#jobForm").onsubmit = async (e) => {
    e.preventDefault();
    const goal = $("#jobGoal").value.trim(), agent = $("#jobAgent").value;
    if (!goal) return;
    const btn = e.target.querySelector("button[type=submit]");
    btn.disabled = true; btn.textContent = "Agenten arbejder…";
    const j = await act(() => jobs.create(goal, agent));
    if (j) { open = j.id; toast(`Opgave ${(JOB_STATUS[j.status] || [j.status])[0].toLowerCase()}`); }
    server();
  };
  $$("[data-open]", host).forEach((b) => (b.onclick = async () => {
    const id = +b.dataset.open; open = open === id ? null : id;
    await server();
    if (open) { const j = await act(() => jobs.get(open)); const el = $(`#jd-${open}`); if (j && el) el.innerHTML = detail(j); }
  }));
  $$("[data-act]", host).forEach((b) => (b.onclick = async () => {
    const id = +b.dataset.id, a = b.dataset.act;
    b.disabled = true; if (a !== "cancel") b.textContent = "Arbejder…";
    await act(() => jobs[a](id));
    open = id; server();
  }));
  $$("form.limits", host).forEach((f) => (f.onsubmit = async (e) => {
    e.preventDefault();
    const fd = new FormData(f);
    const patch = { enabled: !!fd.get("enabled"), qa: !!fd.get("qa"), max_steps: +fd.get("max_steps"),
      timeout_s: +fd.get("timeout_s"), max_attempts: +fd.get("max_attempts") };
    if (f.querySelector("[name=enabled]").disabled) delete patch.enabled;
    if (await act(() => registry.update(f.dataset.key, patch), "Grænser gemt")) server();
  }));
}
