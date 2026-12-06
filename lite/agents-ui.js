// Agent-oversigt: assistenterne i chatten, Manager-specialisterne (med rigtige kørselstal fra enheden)
// og – når du er logget ind – serverens agenter med grænser, metrikker og persistente opgaver.
import { $, $$, AGENTS, allowedAgents, esc, save, state, toast } from "./core.js";
import { SPECIALISTS } from "./manager.js";
import { attention, computeDashboard, setAgentBadge } from "./dashboard.js";
import { ApiError, approvals, customAgents, isConnected, jobs, JOB_STATUS, mode as modeApi, MODES, registry } from "./account.js";

let host, nav, seg = "local", open = null, busy = false, poll = null, forced = false;
/** Agent-HQ's indstillinger åbner en bestemt avanceret visning. */
export function openAgentSeg(s) { seg = s; forced = true; advanced = true; }
/** Den gamle side vises kun, når man har valgt "Avanceret" – ellers åbner Agenter altid det nye. */
let advanced = false;
export function takeAdvanced() { const a = advanced; advanced = false; return a; }

export function renderAgents(mount, { go }) {
  host = mount; nav = go;
  if (seg === "local" && isConnected() && !forced) seg = "server";   // med konto er serverens opgaver det vigtigste
  forced = false;
  host.innerHTML = `
    <button class="linkbtn ag-back" data-seg="hq" type="button">← Agent-HQ</button>
    <h2>Avancerede agent-indstillinger</h2>
    <div class="segment ag-seg" role="tablist">
      <button data-seg="local" class="${seg === "local" ? "on" : ""}">På enheden</button>
      <button data-seg="server" class="${seg === "server" ? "on" : ""}">På serveren</button>
      <button data-seg="team" class="${seg === "team" ? "on" : ""}">Team</button>
      <button data-seg="manager" class="${seg === "manager" ? "on" : ""}">Manager</button>
    </div>
    <div id="agBody"></div>`;
  $$("[data-seg]", host).forEach((b) => (b.onclick = () => { if (b.dataset.seg === "hq") return go("company"); seg = b.dataset.seg; renderAgents(host, { go }); }));
  if (seg === "manager") { import("./manager-page.js").then((M) => M.renderManagerPage($("#agBody"), { go })); return; }
  if (seg === "team") {
    if (!isConnected()) { $("#agBody").innerHTML = `<div class="card"><p>Teamet kører på serveren. Log ind for at bruge det.</p><button class="btn sm" id="toAcc">Log ind</button></div>`; $("#toAcc").onclick = () => go("account"); return; }
    import("./team-ui.js").then((T) => T.renderTeam($("#agBody")));
    return;
  }
  seg === "local" ? local() : server();
}

/** Missionsliste: agentens plan med fremdrift (planen laves før udførelsen). Ren funktion. */
export function missionHtml(j) {
  const p = (j.steps || []).find((s) => s.kind === "plan");
  if (!p?.plan?.length) return "";
  const done = j.status === "succeeded" ? p.plan.length : Math.min(p.plan.length - 1, (j.steps || []).filter((s) => s.kind !== "llm" && s.kind !== "plan" && s.ok !== false).length);
  const failed = ["failed", "review_failed", "timed_out"].includes(j.status);
  return `<div class="sub">Plan</div><ol class="mission">${p.plan.map((t, i) => `<li class="${i < done ? "done" : i === done && !j.terminal ? "now" : failed && i === done ? "bad" : ""}">${esc(t)}</li>`).join("")}</ol>`;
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
  let reg, list, mine = [], cur = "balanced";
  try {
    [reg, list] = await Promise.all([registry.list(), jobs.list()]);
    // Nyere serverfunktioner: fejler de (ældre server), virker resten stadig
    [mine, cur] = await Promise.all([customAgents.list().catch(() => []), modeApi.get().then((m) => m.mode).catch(() => "balanced")]);
  }
  catch (e) { body.innerHTML = `<div class="warnbox">${esc(e.message)}</div>`; return; }
  const usable = reg.filter((a) => a.platform_enabled && a.limits.enabled);
  const att = attention(list);
  setAgentBadge(att.waiting.length);
  // Opdatér automatisk mens noget kører (fx startet fra en anden enhed) – stop når siden forlades
  clearTimeout(poll);
  if (att.active.length && !open) poll = setTimeout(() => { if (host.isConnected && seg === "server") server(); }, 5000);
  body.innerHTML = `
    <div class="mode-row"><span class="muted">Model</span>
      <div class="segment" role="radiogroup" aria-label="Model">${Object.entries(MODES).map(([k, v]) => `<button type="button" data-mode="${k}" class="${k === cur ? "on" : ""}" role="radio" aria-checked="${k === cur}">${v}</button>`).join("")}</div></div>
    <form class="card job-new" id="jobForm">
      <label>Ny opgave<textarea id="jobGoal" rows="3" maxlength="8000" placeholder="Beskriv hvad agenten skal nå frem til" required></textarea></label>
      <div class="row">
        <select id="jobAgent">${mine.length ? `<optgroup label="Dine agenter">${mine.map((a) => `<option value="c:${a.id}">${esc(a.name)}</option>`).join("")}</optgroup><optgroup label="Indbyggede">` : ""}${usable.map((a) => `<option value="${a.key}">${esc(a.name)}</option>`).join("")}${mine.length ? "</optgroup>" : ""}</select>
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

export function jobActionsHtml(j) { return actions(j); }
export function jobDetailHtml(j) { return detail(j); }

/** Hent én opgave og vis hele forløbet (plan, sporing, styring, godkendelser, kvalitetstjek, forbrug) i el. Bruges også af Team. */
export async function loadJobDetail(el, id, { onChange = () => {} } = {}) {
  let j;
  try { j = await jobs.get(id); } catch (e) { el.innerHTML = `<div class="warnbox">${esc(e.message)}</div>`; return null; }
  el.innerHTML = `<div class="row" style="gap:6px;flex-wrap:wrap;margin-bottom:6px">${actions(j)}</div>${detail(j)}`;
  el.querySelectorAll("[data-act]").forEach((b) => (b.onclick = async () => {
    b.disabled = true; if (b.dataset.act !== "cancel") b.textContent = "Arbejder…";
    const p = jobs[b.dataset.act](+b.dataset.id);
    if (b.dataset.act === "run" || b.dataset.act === "retry" || b.dataset.act === "resume") { setTimeout(() => { loadJobDetail(el, id, { onChange }); onChange(); }, 900); p.catch((e) => toast(e.message)); return; }
    try { await p; } catch (e) { toast(e.message); }
    loadJobDetail(el, id, { onChange }); onChange();
  }));
  el.querySelectorAll("[data-steer]").forEach((f) => (f.onsubmit = async (e) => {
    e.preventDefault();
    const inp = f.querySelector("input"), text = inp.value.trim();
    if (!text) return;
    try { await jobs.steer(id, text); toast("Instruksen er sendt – agenten får den før næste trin"); loadJobDetail(el, id, { onChange }); } catch (err) { toast(err.message); }
  }));
  el.querySelectorAll("[data-appr]").forEach((b) => (b.onclick = async () => {
    b.disabled = true;
    try { await approvals[b.dataset.appr](+b.dataset.aid); toast(b.dataset.appr === "approve" ? "Godkendt og udført" : "Afvist"); b.closest(".appr").innerHTML = `#${b.dataset.aid} ${b.dataset.appr === "approve" ? "godkendt" : "afvist"}`; onChange(); }
    catch (err) { toast(err.message); b.disabled = false; }
  }));
  return j;
}

function actions(j) {
  const b = [];
  if (!j.terminal) b.push(`<button class="btn ghost sm" data-act="cancel" data-id="${j.id}">Annullér</button>`);
  if (["failed", "timed_out", "cancelled", "review_failed"].includes(j.status)) b.push(`<button class="btn sub sm" data-act="retry" data-id="${j.id}">Prøv igen</button>`);
  if (j.status === "queued") b.push(`<button class="btn sub sm" data-act="run" data-id="${j.id}">Kør</button>`);
  if (j.status === "waiting_approval") b.push(`<button class="btn sub sm" data-act="resume" data-id="${j.id}">Fortsæt</button>`);
  return b.join("");
}

/** Sporing som et vandfaldsdiagram: hver række er et modelkald eller værktøjskald, bredden er varigheden. */
export function traceRows(steps) {
  const rows = (steps || []).filter((x) => x.ms != null || x.kind === "llm");
  const total = rows.reduce((a, x) => a + (x.ms || 0), 0) || 1;
  let acc = 0;
  return rows.map((x) => {
    const r = { label: x.kind === "llm" ? `Model · ${x.tool}` : x.tool, kind: x.kind === "llm" ? "llm" : "tool", ok: x.ok !== false,
      ms: x.ms || 0, left: (acc / total) * 100, width: Math.max(0.8, ((x.ms || 0) / total) * 100), error: x.error, approval: x.approval };
    acc += x.ms || 0;
    return r;
  });
}

function detail(j) {
  const log = (j.log || []).map((x) => `<li><b>${esc((JOB_STATUS[x.to] || [x.to])[0])}</b>${x.note ? ` – ${esc(x.note)}` : ""}${x.at ? ` <small>${esc(new Date(x.at).toLocaleTimeString("da-DK"))}</small>` : ""}</li>`).join("");
  const rows = traceRows(j.steps);
  const fmt = (ms) => ms >= 1000 ? (ms / 1000).toFixed(1).replace(".", ",") + " s" : ms + " ms";
  const trace = rows.length ? `<div class="trace" role="table" aria-label="Sporing">${rows.map((r) => `
      <div class="tr ${r.kind} ${r.ok ? "" : "bad"}" role="row">
        <span class="tr-label" role="cell">${esc(r.label)}${r.approval ? ` <span class="badge warn">godkendelse #${r.approval}</span>` : ""}</span>
        <span class="tr-track" role="cell"><span class="tr-bar" style="left:${r.left.toFixed(2)}%;width:${r.width.toFixed(2)}%"></span></span>
        <span class="tr-ms" role="cell">${fmt(r.ms)}</span>
      </div>${r.ok ? "" : `<div class="tr-err">${esc(String(r.error || "fejl").slice(0, 200))}</div>`}`).join("")}</div>` : "";
  const u = j.usage;
  const usage = u ? `<div class="job-usage"><span><b>${u.calls}</b> modelkald registreret</span>
      <span><b>${(u.tokens_in + u.tokens_out).toLocaleString("da-DK")}</b> tokens</span>
      <span><b>${u.cost_dkk.toLocaleString("da-DK", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} kr.</b></span>
      ${u.models.length ? `<span>${esc(u.models.join(", "))}</span>` : ""}</div>` : "";
  const pend = (j.pending_approvals || []);
  const appr = j.status === "waiting_approval" && pend.length ? `<div class="warnbox"><b>Agenten venter på din godkendelse.</b>
      <div class="row" style="margin-top:8px">${pend.map((id) => `<span class="appr">#${id}
        <button class="btn sm" data-appr="approve" data-aid="${id}">Godkend</button>
        <button class="btn ghost sm" data-appr="reject" data-aid="${id}">Afvis</button></span>`).join("")}</div>
      <div class="muted" style="font-size:12px;margin-top:6px">Når alle er besluttet, trykker du Fortsæt.</div></div>` : "";
  const rv = j.review ? `<div class="${j.review.ok ? "okbox" : "warnbox"}"><b>Kvalitetstjek:</b> ${j.review.ok ? "godkendt" : "fandt problemer"}${j.review.summary ? " – " + esc(j.review.summary) : ""}
      ${(j.review.issues || []).length ? `<ul>${j.review.issues.map((i) => `<li>${esc(i)}</li>`).join("")}</ul>` : ""}</div>` : "";
  const steer = !j.terminal ? `<form class="steer" data-steer="${j.id}">
      <input maxlength="2000" placeholder="Giv agenten en ny instruks undervejs" aria-label="Ny instruks"/>
      <button class="btn sub sm" type="submit">Send</button></form>
      ${(j.guidance || []).length ? `<div class="sub">Dine instrukser: ${(j.guidance || []).map((g) => esc(g.text)).join(" · ")}</div>` : ""}` : "";
  return `${steer}${appr}${missionHtml(j)}${j.result ? `<div class="job-result">${esc(j.result)}</div>` : ""}${rv}${usage}
    ${trace ? `<div class="sub">Sporing</div>${trace}` : ""}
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
      <div><b>${m.avg_seconds == null ? "–" : m.avg_seconds + " s"}</b><small>gns. tid</small></div>
      <div><b>${m.p95_seconds == null ? "–" : m.p95_seconds + " s"}</b><small>95 % under</small></div>
      <div><b>${(m.cost_dkk || 0).toLocaleString("da-DK", { maximumFractionDigits: 2 })} kr.</b><small>forbrug</small></div>` : `<small class="muted">Ingen opgaver endnu</small>`}</div>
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

async function showDetail(id) {
  const j = await act(() => jobs.get(id));
  const el = $(`#jd-${id}`);
  if (!j || !el) return;
  el.innerHTML = detail(j);
  el.querySelectorAll("[data-steer]").forEach((f) => (f.onsubmit = async (e) => {
    e.preventDefault();
    const inp = f.querySelector("input"), text = inp.value.trim();
    if (!text) return;
    if (await act(() => jobs.steer(id, text), "Instruksen er sendt – agenten får den før næste trin")) { inp.value = ""; showDetail(id); }
  }));
  el.querySelectorAll("[data-appr]").forEach((b) => (b.onclick = async () => {
    b.disabled = true;
    const ok = await act(() => approvals[b.dataset.appr](+b.dataset.aid), b.dataset.appr === "approve" ? "Godkendt og udført" : "Afvist");
    if (ok) b.closest(".appr").innerHTML = `#${b.dataset.aid} ${b.dataset.appr === "approve" ? "godkendt" : "afvist"}`;
  }));
}

function wireServer() {
  $("#jobForm").onsubmit = async (e) => {
    e.preventDefault();
    const goal = $("#jobGoal").value.trim(), pick = $("#jobAgent").value;
    if (!goal) return;
    const btn = e.target.querySelector("button[type=submit]");
    btn.disabled = true; btn.textContent = "Agenten arbejder…";
    const j = await act(() => pick.startsWith("c:") ? jobs.create(goal, "", true, +pick.slice(2)) : jobs.create(goal, pick));
    if (j) { open = j.id; toast(`Opgave ${(JOB_STATUS[j.status] || [j.status])[0].toLowerCase()}`); }
    await server();
    if (j) await showDetail(j.id);
  };
  $$("[data-mode]", host).forEach((b) => (b.onclick = async () => {
    if (await act(() => modeApi.set(b.dataset.mode), `Model: ${MODES[b.dataset.mode]}`)) {
      $$("[data-mode]", host).forEach((x) => { x.classList.toggle("on", x === b); x.setAttribute("aria-checked", x === b); });
    }
  }));
  $$("[data-open]", host).forEach((b) => (b.onclick = async () => {
    const id = +b.dataset.open; open = open === id ? null : id;
    await server();
    if (open) await showDetail(open);
  }));
  $$("[data-act]", host).forEach((b) => (b.onclick = async () => {
    const id = +b.dataset.id, a = b.dataset.act;
    b.disabled = true; if (a !== "cancel") b.textContent = "Arbejder…";
    await act(() => jobs[a](id));
    open = id; await server(); await showDetail(id);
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
