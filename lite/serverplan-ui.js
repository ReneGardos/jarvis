// Planer på serveren i chatten: opretter planen, viser et kort, der følger med, og lægger svaret i samtalen.
// Mens appen er åben, skubber den planen (POST /api/jobs/{id}/advance – hvert kald kører højst ét trin).
// Lukkes appen, skubber serverens hjerteslag planen videre; næste gang samtalen åbnes, hentes status og svar.
// Blandede planer: trin i appens egne data (kunder, fakturaer …) udføres her i appen, mens planen følges.
import { esc, save, toast } from "./core.js";
import { api, isConnected, jobs } from "./account.js";
import { AGENT_NAME, answerOnce, badge, deviceId, deviceOutcome, deviceSteps, nextWait, progress, snapshot, STEP_ICON, STEP_TEXT } from "./serverplan.js";

const drivers = new Set();             // jobId'er, der skubbes lige nu (ét skub ad gangen pr. plan på denne enhed)
let navigate = () => {};
export function initPlanUI({ go } = {}) { navigate = go || navigate; }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function renderPlanCard(m) {
  const el = document.createElement("div");
  el.className = "msg bot run-card plan-card";
  el.dataset.plan = m.jobId;
  const s = m.snap, [bt, bc] = badge(s), done = s?.terminal;
  el.innerHTML = `
    <div class="run-head"><span class="run-title">Jarvis · plan på serveren</span><span class="badge ${bc}">${esc(bt)}</span></div>
    <div class="run-goal">${esc(s?.goal || m.request || "")}</div>
    ${m.note ? `<div class="muted plan-note">${esc(m.note)}</div>` : ""}
    ${s?.steps?.length ? `<ol class="run-steps">${s.steps.map((st) => `
      <li class="run-step ${st.status === "waiting" ? "pending" : esc(st.status)}" data-step="${esc(st.id)}">
        <span class="run-ic">${STEP_ICON[st.status] || "○"}</span>
        <div class="run-body"><div class="run-agent">${esc(AGENT_NAME[st.agent] || st.agent)} <span class="run-tier">${esc(STEP_TEXT[st.status] || st.status)}</span></div>
          <div class="run-task">${esc(st.task)}</div></div></li>`).join("")}</ol>`
      : `<div class="run-goal muted"><span class="work">Planlægger</span></div>`}
    ${s?.error ? `<div class="warnbox plan-err">${esc(s.error)}</div>` : ""}
    ${m.offline ? `<div class="muted plan-note">Kan ikke nå serveren lige nu – planen kører videre dér, og kortet opdateres, når forbindelsen er tilbage.</div>` : ""}
    <div class="plan-foot"><span class="muted">${esc(progress(s))}${done ? "" : `${progress(s) ? " · " : ""}Kører videre, også hvis du lukker appen`}</span>
      <span class="plan-acts">${s?.status === "paused" ? `<button class="btn sm" type="button" data-plan-cont="${m.jobId}">Fortsæt</button>`
        : !done && ["queued", "waiting_steps"].includes(s?.status) ? `<button class="btn ghost sm" type="button" data-plan-pause="${m.jobId}">Pause</button>` : ""}
        ${done ? "" : `<button class="btn ghost sm" type="button" data-plan-stop="${m.jobId}">Stop</button>`}
        <button class="btn ghost sm" type="button" data-plan-live>Følg på Live</button></span></div>`;
  el.querySelector("[data-plan-stop]")?.addEventListener("click", async (e) => {
    e.currentTarget.disabled = true;
    try { await jobs.cancel(m.jobId); toast("Stopper planen"); } catch (err) { toast(err.message || "Kunne ikke stoppe planen"); e.currentTarget.disabled = false; }
  });
  el.querySelector("[data-plan-live]")?.addEventListener("click", () => navigate("live"));
  el.querySelector("[data-plan-pause]")?.addEventListener("click", async (e) => {
    e.currentTarget.disabled = true;
    try { m.snap = snapshot(await jobs.pause(m.jobId)); save("conversations"); repaint(m); toast("Planen er sat på pause"); }
    catch (err) { toast(err.message || "Kunne ikke sætte planen på pause"); e.currentTarget.disabled = false; }
  });
  el.querySelector("[data-plan-cont]")?.addEventListener("click", async (e) => {
    e.currentTarget.disabled = true;
    try { m.snap = snapshot(await jobs.cont(m.jobId)); save("conversations"); repaint(m); if (m._conv) drive(m, m._conv, m._onChange); }
    catch (err) { toast(err.message || "Kunne ikke fortsætte planen"); e.currentTarget.disabled = false; }
  });
  if (m._approval) {
    const a = m._approval, w = document.createElement("div");
    w.className = "plan-approve run-approve";
    w.innerHTML = `<div><b>Trin ${esc(a.step)} vil gøre noget, der kræver dit ja</b><div class="muted">${esc(approvalText(a))}${a.reason ? ` – ${esc(a.reason)}` : ""}</div></div>
      <div class="row"><button class="btn sm" type="button" data-plan-yes>Godkend</button><button class="btn ghost sm" type="button" data-plan-no>Afvis</button></div>`;
    w.querySelector("[data-plan-yes]").onclick = () => a.done(true);
    w.querySelector("[data-plan-no]").onclick = () => a.done(false);
    el.querySelector(".plan-foot").before(w);
  }
  if (s?.steps?.some((x) => x.status === "waiting")) {
    const w = document.createElement("div");
    w.className = "row plan-approve";
    w.innerHTML = `<span class="muted">Et trin venter på dit ja.</span><button class="btn sm" type="button">Se hvad der venter</button>`;
    w.querySelector("button").onclick = () => navigate("company");
    el.querySelector(".plan-foot").before(w);
  }
  return el;
}

function repaint(m) {
  const el = document.querySelector(`[data-plan="${m.jobId}"]`);
  if (el) el.replaceWith(renderPlanCard(m));
}

/** Skub planen, til den er afsluttet, eller siden forlades / man logger ud. */
async function drive(m, conv, onChange) {
  Object.defineProperty(m, "_conv", { value: conv, enumerable: false, configurable: true, writable: true });   // gemmes ikke
  Object.defineProperty(m, "_onChange", { value: onChange, enumerable: false, configurable: true, writable: true });
  if (drivers.has(m.jobId)) return;
  drivers.add(m.jobId);
  let failures = 0;
  try {
    while (isConnected()) {
      if (document.hidden) { await new Promise((r) => document.addEventListener("visibilitychange", r, { once: true })); continue; }
      let res;
      try {
        res = await api(`/api/jobs/${m.jobId}/advance`, { method: "POST", timeoutMs: 290000 });
        failures = 0; m.offline = false;
      } catch (e) {
        if (e?.status === 404 || e?.status === 400) { m.snap = { ...(m.snap || {}), status: "gone", terminal: true, steps: m.snap?.steps || [] }; save("conversations"); repaint(m); break; }
        if (e?.status === 401) break;
        failures++; m.offline = true; repaint(m);
        await sleep(nextWait({ failures }));
        continue;
      }
      // blandet plan: trin, appen selv skal udføre (kunder, fakturaer …)
      for (const st of deviceSteps(res.job)) {
        const out = await runDeviceStep(m.jobId, st, m);
        if (out?.job) res = { ...res, job: out.job, ran: true };
      }
      m.snap = snapshot(res.job);
      repaint(m);
      if (res.job.terminal) {
        if (answerOnce(conv, m.jobId, res.job)) { save("conversations"); onChange?.(); }
        else save("conversations");
        break;
      }
      save("conversations", { local: true });
      if (res.job.status === "paused") break;                  // på pause: intet at skubbe, før brugeren trykker Fortsæt
      const w = nextWait({ ran: res.ran });
      if (w) await sleep(w);
    }
  } finally { drivers.delete(m.jobId); }
}

/** Et app-trin vil ændre, slette eller gøre noget udadtil: spørg på plankortet. Intet svar inden for 10 min. = nej. */
const APPROVAL_MS = 8 * 60 * 1000;                // inden kravet på trinnet (10 min.) udløber
export function askApproval(m, st, req = {}) {
  if (!m) return Promise.resolve(false);
  return new Promise((resolve) => {
    const done = (ok) => { clearTimeout(t); Object.defineProperty(m, "_approval", { value: null, enumerable: false, configurable: true, writable: true }); repaint(m); resolve(!!ok); };
    const t = setTimeout(() => done(false), APPROVAL_MS);
    Object.defineProperty(m, "_approval", { value: { step: st.id, tool: req.tool || "", args: req.args || {}, reason: req.reason || "", done },
      enumerable: false, configurable: true, writable: true });                       // gemmes ikke i samtalen
    repaint(m);
    try { if (document.hidden && "Notification" in globalThis && Notification.permission === "granted") new Notification("Jarvis venter på dit ja", { body: approvalText(m._approval) }); } catch {}
  });
}
export function approvalText(a) {
  const args = Object.entries(a?.args || {}).filter(([, v]) => v !== "" && v != null).slice(0, 4)
    .map(([k, v]) => `${k}: ${typeof v === "object" ? JSON.stringify(v).slice(0, 60) : String(v).slice(0, 60)}`).join(", ");
  return `${a?.tool || "handling"}${args ? ` (${args})` : ""}`;
}

/** Udfør ét app-trin her: gør krav på det, kør det med appens egne værktøjer, aflever resultatet.
 *  Handlinger, der kræver et ja (ændre/slette, eksterne), spørges der om på plankortet; svarer ingen inden for 8 min., afvises de. */
const deviceRuns = new Set();
async function runDeviceStep(jobId, st, m = null) {
  const key = jobId + ":" + st.id;
  if (deviceRuns.has(key)) return null;
  deviceRuns.add(key);
  const url = `/api/plans/${jobId}/device-step`, dev = deviceId();
  try {
    try { await api(url, { method: "POST", body: { step: st.id, device: dev, claim: true } }); }
    catch (e) { if (e?.status === 409) return null; throw e; }
    let run = null;
    try {
      const [{ runTask, managerLimits }, { createTools }, core, { buildProject }] = await Promise.all([import("./manager.js"), import("./tools.js"), import("./core.js"), import("./orchestrator.js")]);
      const tools = createTools({ buildProject, serverConnected: () => false });   // appens egne værktøjer inkl. tegning; ingen server-agenter herfra
      run = await runTask(st.task, { llm: (msgs, o) => core.generate(msgs, o), tools, context: core.managerContext?.(st.task) || "",
        limits: { ...managerLimits(core.state.settings.manager || {}), maxSteps: 4 }, approve: (req) => askApproval(m, st, req) });
    } catch (e) { run = { status: "failed", answer: e?.message || "appen kunne ikke udføre trinnet" }; }
    const out = deviceOutcome(run);
    return await api(url, { method: "POST", body: { step: st.id, device: dev, ok: out.ok, result: out.result } });
  } catch (e) {
    if (e?.status !== 409) console.warn("app-trin:", e);
    return null;
  } finally { deviceRuns.delete(key); }
}

/** Opret planen på serveren og læg kortet i samtalen. Returnerer, så snart planen er oprettet. */
export async function startServerPlan(text, conv, { onChange = () => {}, note = "" } = {}) {
  const job = await api("/api/plans", { method: "POST", body: { goal: text, device: true } });
  conv.messages.push({ role: "user", content: text, ts: Date.now() });
  if (conv.title === "Ny samtale") conv.title = text.slice(0, 50);
  const m = { role: "plan", jobId: job.id, request: text, note, ts: Date.now(), snap: snapshot(job) };
  conv.messages.push(m);
  save("conversations");
  onChange();
  drive(m, conv, onChange);
  return job;
}

/** Følg en plan, der allerede er oprettet på serveren (fx af Marketing Director). Beskeden ligger i samtalen i forvejen. */
export function followServerPlan(jobId, text, conv, { onChange = () => {}, note = "" } = {}) {
  const m = { role: "plan", jobId, request: text, note, ts: Date.now(), snap: { goal: text, status: "queued", terminal: false, steps: [] } };
  conv.messages.push(m);
  save("conversations");
  onChange();
  drive(m, conv, onChange);
}

/** Følg de planer i samtalen, der ikke er afsluttet (kaldes, når chatten tegnes). */
export function resumePlans(conv, onChange) {
  if (!isConnected()) return;
  for (const m of conv?.messages || []) {
    if (m.role !== "plan" || m.snap?.terminal) continue;
    if (m.snap?.status === "paused") { Object.defineProperty(m, "_conv", { value: conv, enumerable: false, configurable: true, writable: true });
      Object.defineProperty(m, "_onChange", { value: onChange, enumerable: false, configurable: true, writable: true }); continue; }
    drive(m, conv, onChange);
  }
}
