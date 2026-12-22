// UI for JARVIS-manageren i chatten: et live opgavekort (plan → trin → værktøjer → godkendelser → QA → resultater)
// efterfulgt af det endelige svar som en almindelig chatboble.
import * as Pulse from "./pulse.js";
import { esc, extractMemories, generate, managerContext, save, state, toast, uid, download } from "./core.js";
import { runTask, SPECIALISTS, RISK_LABEL, managerLimits } from "./manager.js";
import { createTools } from "./tools.js";
import { isConnected } from "./account.js";
import { learnFromRun } from "./commands.js";
import { buildProject } from "./orchestrator.js";

const live = new Map(); // runId → { cancel, resolve }
let navigate = () => {};
export function initManagerUI({ go }) { navigate = go; }
export const isManagerActive = () => [...live.values()].some((l) => !l.finished);
export function cancelManager() { for (const l of live.values()) if (!l.finished) { l.cancel = true; l.resolve?.(false); } }

const STATUS = { running: ["Kører", "acc"], done: ["Færdig", "ok"], partial: ["Delvist løst", "warn"], failed: ["Fejlede", "bad"], cancelled: ["Stoppet", ""], stale: ["Afbrudt", ""] };
const STEP_ICON = { pending: "○", running: "◌", done: "✓", failed: "✕", skipped: "–" };
const CALL_CLS = { ok: "ok", error: "bad", denied: "bad", rejected: "warn", running: "acc" };
const CALL_TXT = { ok: "", error: " – fejl", denied: " – afvist af regler", rejected: " – afvist af dig", running: "…" };

/** Kører en opgave gennem manageren og viser fremdriften i samtalen. onChange() gentegner chatten. */
export async function runManagerInChat(text, conv, { onChange = () => {}, note = "" } = {}) {
  const id = uid();
  const view = { id, request: text, goal: "", steps: [], status: "running", pending: null, qa: null, artifacts: [], note, startedAt: Date.now() };
  state.runs = [view, ...(state.runs || [])].slice(0, 30);
  conv.messages.push({ role: "user", content: text, ts: Date.now() });
  if (conv.title === "Ny samtale") conv.title = text.slice(0, 50);
  conv.messages.push({ role: "run", runId: id, ts: Date.now() });
  const bot = { role: "assistant", content: "", ts: Date.now(), agent: "manager", sources: [] };
  save("conversations"); save("runs");
  const L = { cancel: false, resolve: null, finished: false };
  live.set(id, L);
  onChange();

  const step = (sid) => view.steps.find((s) => s.id === sid);
  const lastCall = (sid, tool, status, note) => { const c = [...(step(sid)?.calls || [])].reverse().find((x) => x.tool === tool && x.status === "running"); if (c) { c.status = status; if (note) c.note = note; } };
  let botShown = false, paintT = 0;
  const repaint = () => {
    const el = document.querySelector(`[data-run="${id}"]`); if (!el) return;
    const nearBottom = window.innerHeight + window.scrollY > document.documentElement.scrollHeight - 260;
    const fresh = renderRunCard(view); el.replaceWith(fresh);
    // Godkendelse skal altid være synlig over input-feltet; ellers følg med nedad hvis brugeren er i bunden
    const ap = fresh.querySelector(".run-approve");
    if (ap) ap.scrollIntoView({ block: "center", behavior: "smooth" });
    else if (nearBottom) window.scrollTo(0, document.documentElement.scrollHeight);
  };
  const paintBot = () => {
    if (!botShown) { conv.messages.push(bot); botShown = true; onChange(); return; }
    if (performance.now() - paintT < 70) return; paintT = performance.now();
    const nodes = document.querySelectorAll("#chat .msg.bot .content"); const last = nodes[nodes.length - 1];
    if (last) { last.textContent = bot.content; }
  };

  const onEvent = (e) => {
    try { pulseFrom(e, view); } catch {}
    switch (e.type) {
      case "plan": view.goal = e.goal; view.steps = e.steps.map((s) => ({ ...s, status: "pending", calls: [] })); break;
      case "plan:fallback": view.note = "Kunne ikke lave en plan – løser opgaven direkte."; break;
      case "step:start": if (step(e.id)) { step(e.id).status = "running"; step(e.id).error = ""; } break;
      case "approval:request": view.pending = { step: e.id, tool: e.tool, args: e.args, reason: e.reason, risk: e.risk }; break;
      case "approval:result": view.pending = null; if (!e.approved) step(e.id)?.calls.push({ tool: e.tool, status: "rejected" }); break;
      case "tool:call": step(e.id)?.calls.push({ tool: e.tool, status: "running" }); break;
      case "tool:result": lastCall(e.id, e.tool, "ok"); break;
      case "tool:error": lastCall(e.id, e.tool, "error", e.error); break;
      case "tool:denied": step(e.id)?.calls.push({ tool: e.tool, status: "denied", note: e.reason }); break;
      case "step:done": if (step(e.id)) Object.assign(step(e.id), { status: "done", result: e.result }); break;
      case "step:failed": if (step(e.id)) Object.assign(step(e.id), { status: "failed", error: e.error }); break;
      case "repair": if (step(e.id)) Object.assign(step(e.id), { status: "running", repair: true }); break;
      case "qa": view.qa = { ok: e.ok, issues: e.issues || [] }; break;
      case "final:token": bot.content = e.text; paintBot(); return;
      case "done": view.status = e.status; break;
    }
    repaint(); save("runs");
  };

  const tools = createTools({ buildProject, serverConnected: isConnected });   // logget ind → planen må give trin videre til server-agenter
  let run;
  try {
    run = await runTask(text, {
      llm: (messages, opts) => generate(messages, opts),
      tools,
      context: managerContext(text),
      onEvent,
      isCancelled: () => L.cancel,
      limits: managerLimits(state.settings.manager || {}),
      approve: () => new Promise((resolve) => { L.resolve = (v) => { L.resolve = null; resolve(v); }; if (L.cancel) resolve(false); }),
    });
  } catch (e) {
    run = { status: "failed", answer: "Opgaven kunne ikke gennemføres: " + (e.message || e), artifacts: [] };
  } finally { L.finished = true; }

  Object.assign(view, { status: run.status, artifacts: run.artifacts || [], pending: null, endedAt: Date.now(), convId: conv.id });
  bot.content = run.status === "cancelled" ? "Opgaven blev stoppet. Det, der nåede at blive gjort, står i opgavekortet ovenfor." : run.answer;
  // Lær opgaven som genvej, hvis alle trin var sikre, lokale handlinger og lykkedes – næste gang uden AI
  try {
    const learned = learnFromRun(text, run);
    const list = (state.settings.shortcuts ||= []);
    if (learned && !list.some((x) => x.trigger === learned.trigger)) {
      list.push({ id: uid(), ...learned }); save("settings");
      bot.content += "\n\n_Lært som genvej: skriver eller siger du præcis det samme igen, udføres det med det samme uden AI. Se Mere → Genveje._";
    }
  } catch {}
  if (!botShown) { conv.messages.push(bot); botShown = true; }
  view.answer = String(bot.content || "").slice(0, 4000);
  save("runs"); save("conversations");
  onChange();
  if (run.answer) extractMemories(text, run.answer);
  return run;
}

/** Tegner opgavekortet. Virker også for gemte kørsler fra tidligere (uden live-forbindelse). */
export function renderRunCard(view) {
  const el = document.createElement("div");
  el.className = "msg bot run-card";
  el.dataset.run = view.id;
  const L = live.get(view.id);
  const status = view.status === "running" && (!L || L.finished) ? "stale" : view.status;
  const [stTxt, stCls] = STATUS[status] || STATUS.running;
  el.innerHTML = `
    <div class="run-head"><span class="run-title">Jarvis Manager</span><span class="badge ${stCls}">${stTxt}</span></div>
    ${view.goal ? `<div class="run-goal">${esc(view.goal)}</div>` : `<div class="run-goal muted"><span class="work">Planlægger</span></div>`}
    ${view.note ? `<div class="muted" style="font-size:12px;margin-top:4px">${esc(view.note)}</div>` : ""}
    <ol class="run-steps">${view.steps.map((s) => `
      <li class="run-step ${s.status}">
        <span class="run-ic">${STEP_ICON[s.status] || "○"}</span>
        <div class="run-body">
          <div class="run-agent">${esc(SPECIALISTS[s.agent]?.name || s.agent)} <span class="run-tier">${esc(s.tier || "")}</span>${s.repair ? ` <span class="badge warn">rettes</span>` : ""}</div>
          <div class="run-task">${esc(s.task)}</div>
          ${s.calls?.length ? `<div class="run-calls">${s.calls.map((c) => `<span class="badge ${CALL_CLS[c.status] || ""}" title="${esc(c.note || "")}">${esc(c.tool)}${CALL_TXT[c.status] || ""}</span>`).join("")}</div>` : ""}
          ${s.status === "failed" && s.error ? `<div class="run-err">${esc(s.error)}</div>` : ""}
        </div>
      </li>`).join("")}</ol>
    ${view.pending ? `<div class="run-approve">
      <div><b>Godkend handling:</b> ${esc(view.pending.tool)} <span class="muted">(${esc(RISK_LABEL[view.pending.risk] || "")})</span></div>
      <div class="muted" style="font-size:12px;margin:3px 0 6px">${esc(view.pending.reason)}</div>
      <pre>${esc(JSON.stringify(view.pending.args, null, 1).slice(0, 600))}</pre>
      <div class="row" style="margin-top:8px"><button class="btn sm" data-approve="1">Godkend</button><button class="btn ghost sm" data-approve="0">Afvis</button></div>
    </div>` : ""}
    ${view.qa ? `<div class="run-qa ${view.qa.ok ? "ok" : "warn"}"><b>Kvalitetstjek:</b> ${view.qa.ok ? "opfylder opgaven" : "mangler noget"}${view.qa.issues?.length ? `<ul>${view.qa.issues.map((i) => `<li>${esc(i)}</li>`).join("")}</ul>` : ""}</div>` : ""}
    ${(view.artifacts || []).map(artifactHTML).join("")}
    ${status === "running" ? `<div class="row" style="margin-top:10px"><button class="btn ghost sm" data-stop>Stop opgaven</button></div>` : ""}`;

  el.addEventListener("click", (e) => {
    const ap = e.target.closest("[data-approve]");
    if (ap && L?.resolve) { L.resolve(ap.dataset.approve === "1"); return; }
    if (e.target.closest("[data-stop]") && L) { L.cancel = true; L.resolve?.(false); toast("Stopper efter det aktuelle trin…"); return; }
    const a = e.target.closest("[data-art]"); if (!a) return;
    const art = view.artifacts[+a.dataset.art]; if (!art) return;
    if (a.dataset.act === "svg") download(safeName(art.title) + ".svg", art.svg, "image/svg+xml");
    if (a.dataset.act === "code") { state.settings.currentProject = art.projectId; save("settings"); navigate("code"); }
    if (a.dataset.act === "cad") navigate("tegning");
    if (a.dataset.act === "story") download(safeName(art.title) + ".md", storyboardMd(art), "text/markdown");
  });
  return el;
}

function artifactHTML(a, i) {
  if (a.type === "photo") return `<div class="run-art"><div class="run-art-h">Billede</div><div class="gen-slot" data-gal="${esc(a.gal)}"></div></div>`;
  if (a.type === "svg") return `<div class="run-art"><div class="run-art-h">${esc(a.title)}</div>
    <img class="run-svg" alt="${esc(a.title)}" src="data:image/svg+xml;charset=utf-8,${encodeURIComponent(a.svg)}" />
    <button class="btn sub sm" data-art="${i}" data-act="svg">Hent SVG</button></div>`;
  if (a.type === "code") return `<div class="run-art"><div class="run-art-h">Kodeprojekt: ${esc(a.title)}</div><button class="btn sub sm" data-art="${i}" data-act="code">Åbn i kodeværkstedet</button></div>`;
  if (a.type === "cad") return `<div class="run-art"><div class="run-art-h">Tegning: ${esc(a.title)}</div><button class="btn sub sm" data-art="${i}" data-act="cad">Åbn i Tegning</button></div>`;
  if (a.type === "storyboard") return `<div class="run-art"><div class="run-art-h">Storyboard: ${esc(a.title)} · ${a.scenes.length} scener · ${Math.round(a.seconds)} sek.</div>
    <div class="run-story">${a.scenes.slice(0, 8).map((s) => `<div><b>${s.nr}.</b> ${esc(s.tekst || s.billede)} <span class="muted">(${s.sekunder}s)</span></div>`).join("")}</div>
    <button class="btn sub sm" data-art="${i}" data-act="story">Hent manuskript</button></div>`;
  return "";
}
const safeName = (t) => String(t || "jarvis").replace(/[^\p{L}\p{N} _.-]/gu, "").trim().slice(0, 60) || "jarvis";
function storyboardMd(a) {
  return `# ${a.title}\n\nVarighed: ${Math.round(a.seconds)} sek.\n\n| # | Sek. | Billede | Tekst | Lyd |\n|---|---|---|---|---|\n` +
    a.scenes.map((s) => `| ${s.nr} | ${s.sekunder} | ${s.billede} | ${s.tekst} | ${s.lyd} |`).join("\n") + "\n";
}

/** Oversæt Managerens hændelser til Jarvis' puls (agenter lyser op i kernen, godkendelser gør den ravfarvet). */
function pulseFrom(e, view) {
  const agentOf = (id) => (view.steps || []).find((s) => s.id === id)?.agent;
  switch (e.type) {
    case "step:start": Pulse.agentStart(e.agent || agentOf(e.id) || "agent"); break;
    case "step:done": Pulse.agentEnd(agentOf(e.id) || "agent"); break;
    case "step:failed": Pulse.agentEnd(agentOf(e.id) || "agent"); Pulse.flash("error"); break;
    case "tool:call": Pulse.flash("agent", { name: e.tool }); break;
    case "approval:request": Pulse.setWaiting(1); break;
    case "approval:result": Pulse.setWaiting(0); break;
    case "done": Pulse.agentsClear(); Pulse.setWaiting(0); Pulse.flash(e.status === "failed" ? "error" : "success"); break;
  }
}
