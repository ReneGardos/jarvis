// Agent-chat: skriv med en agent, der selv søger, læser, skriver og bruger dine apps – og viser hvert trin undervejs.
import { esc, toast } from "./core.js";
import { approvals, jobs } from "./account.js";
import { applyJob, buildGoal, friendlyError, groupThreads, isWorking, load, newThread, pickAgent, save, threadsFor, titleOf, TYPE, TYPES } from "./agent-chat.js";
import { deptLook, stepText } from "./company.js";
import { ic } from "./icons.js";
import { md } from "./md.js";

let root = null, threads = [], cur = null, firm = [], polls = new Map(), pick = "auto", scope = { key: "assistant" };
const curBy = new Map(), pickBy = new Map();
const SEND = `<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M12 19V5M5.5 11.5 12 5l6.5 6.5" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const STOP = `<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><rect x="6" y="6" width="12" height="12" rx="2.5" fill="currentColor"/></svg>`;
const STARTS = [
  ["Hvad skal jeg tage mig af i dag?", "Overblik over mails, kalender, fakturaer og regninger", "check"],
  ["Hvilke fakturaer er ikke betalt endnu? Skriv udkast til venlige rykkere.", "Spørger bogholderen og skriver udkast", "book"],
  ["Find de tre bedste leverandører af gipsplader i Østjylland med priser og kilder.", "Søger på nettet og sammenligner", "search"],
  ["Planlæg min uge ud fra kalenderen og mine opgaver.", "Kigger i kalender og opgaver", "calendar"],
];
/** Agent-mærke: streg-ikon på en tonet flise (ingen emojis). */
export const tile = (icon, tone = 2, cls = "") => `<span class="gl t${tone} ${cls}" aria-hidden="true">${ic(icon, cls.includes("lg") ? 24 : cls.includes("sm") ? 16 : 20)}</span>`;
const ARROW = ic("arrow", 16);
const pref = () => matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
const fine = () => matchMedia("(pointer: fine)").matches;
const saveAll = () => { const list = threads.filter((t) => t.id !== cur?.id); if (cur?.turns.length) list.push(cur); threads = save(list); scope.onThreads?.(); };

/** Monter chatten. agents = firmaets agenter, som også kan vælges. */
export function mountAgentChat(el, { agents = [], scope: sc = null } = {}) {
  root = el; firm = agents;
  if (cur) curBy.set(scope.key, cur);
  scope = sc || { key: "assistant" };
  threads = load();
  const mine = threadsFor(threads, scope.key);
  cur = curBy.get(scope.key);
  cur = cur?.turns.length ? cur : mine.find((t) => t.turns.some(isWorking)) || (cur && !cur.turns.length ? cur : null) || newScoped();
  const want = pickBy.get(scope.key);              // kun et valg brugeren selv har truffet huskes
  pick = want && (!scope.picks || scope.picks.some((p) => p[0] === want)) ? want : scope.defaultPick || "auto";
  paint();
  cur.turns.filter((t) => t.role === "agent" && t.jobId && !t.terminal).forEach((t) => poll(t));
}

function newScoped() { const t = newThread(); t.scope = scope.key; return t; }
export function newChat() { cur = newScoped(); curBy.set(scope.key, cur); paint(); root?.querySelector("#acIn")?.focus(); }

export function openHistory() {
  threads = load();
  const mine = threadsFor(threads, scope.key);
  const el = document.createElement("aside");
  el.className = "ax-sheet ac-hist"; el.setAttribute("role", "dialog"); el.setAttribute("aria-modal", "true"); el.setAttribute("aria-label", "Tidligere samtaler");
  const list = groupThreads(mine);
  el.innerHTML = `<div class="ax-sheet-bg"></div><div class="ax-sheet-panel">
    <header class="ax-shead"><button class="iconbtn" data-close type="button" aria-label="Luk">✕</button><div class="ax-swho"><div><b>${esc(scope.title || "Samtaler")}</b><small class="muted">${mine.length} samtale${mine.length === 1 ? "" : "r"} på denne enhed</small></div></div>
      <button class="btn sm" data-new type="button">Ny samtale</button></header>
    <div class="ax-thread">${list.length ? list.map(([g, xs]) => `<section class="ax-block"><h3 class="ax-h">${g}</h3><ul class="ax-tasks">${xs.map((t) => `<li class="ac-hrow"><button class="ac-hopen" data-id="${esc(t.id)}" type="button"><b>${esc(t.title)}</b><small>${t.turns.filter((x) => x.role === "user").length} beskeder · ${new Date(t.at).toLocaleString("da-DK", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</small></button><button class="iconbtn ac-hdel" data-del="${esc(t.id)}" type="button" aria-label="Slet samtalen">✕</button></li>`).join("")}</ul></section>`).join("")
      : `<p class="muted">Ingen samtaler endnu.</p>`}</div></div>`;
  document.body.appendChild(el); document.body.classList.add("ax-locked");
  requestAnimationFrame(() => el.classList.add("open"));
  const close = () => { document.body.classList.remove("ax-locked"); el.classList.remove("open"); setTimeout(() => el.remove(), 240); document.removeEventListener("keydown", esck); };
  const esck = (e) => { if (e.key === "Escape") close(); };
  document.addEventListener("keydown", esck);
  el.querySelector(".ax-sheet-bg").onclick = close; el.querySelector("[data-close]").onclick = close;
  el.querySelector("[data-new]").onclick = () => { close(); newChat(); };
  el.querySelectorAll("[data-id]").forEach((b) => b.onclick = () => { cur = threads.find((t) => t.id === b.dataset.id) || cur; curBy.set(scope.key, cur); close(); paint(); cur.turns.filter((t) => t.role === "agent" && t.jobId && !t.terminal).forEach((t) => poll(t)); });
  el.querySelectorAll("[data-del]").forEach((b) => b.onclick = () => {
    threads = save(threads.filter((t) => t.id !== b.dataset.del)); if (cur?.id === b.dataset.del) cur = newScoped();
    b.closest("li").remove(); paint();
  });
}

/** Samtaler i det aktuelle rum (til sidepanelet på computer). */
export function listThreads() { return threadsFor(load(), scope.key).sort((a, b) => b.at - a.at).map((t) => ({ id: t.id, title: t.title, at: t.at, on: t.id === cur?.id, busy: t.turns.some(isWorking) })); }
export function openThread(id) {
  const t = load().find((x) => x.id === id); if (!t) return;
  cur = t; curBy.set(scope.key, cur); paint();
  cur.turns.filter((x) => x.role === "agent" && x.jobId && !x.terminal).forEach((x) => poll(x));
}

function agentLabel(t) {
  if (t.custom) { const a = firm.find((x) => x.id === t.custom); return { name: a?.name || "Firma-agent", ...deptLook(a?.department) }; }
  const x = TYPE[t.agent]; return { name: x?.name || "Agent", icon: x?.icon || "bot", tone: 2 };
}

function paint() {
  if (!root) return;
  const busy = cur.turns.some(isWorking);
  root.innerHTML = `<div class="ac">
    <div class="ac-log" id="acLog" aria-live="polite">${cur.turns.length ? cur.turns.map(turnHtml).join("") : emptyHtml()}</div>
    <div class="ac-dock">${composer(busy)}<p class="ac-fine">Intet sendes, købes eller slettes uden dit ja.</p></div></div>`;
  scope.onThreads?.();
  wire();
  requestAnimationFrame(() => { if (cur.turns.length) root.querySelector("#acLog")?.lastElementChild?.scrollIntoView({ block: "end", behavior: "auto" }); });
}

function emptyHtml() {
  const starts = scope.starters || STARTS;
  return `<div class="ac-empty">${scope.kind ? "" : `<span class="ac-orb" aria-hidden="true"></span>`}<h3>${esc(scope.emptyTitle || "Hvad skal jeg klare for dig?")}</h3>
    <p>${esc(scope.emptyText || "Agenten søger, læser, skriver og bruger dine apps. Du ser hvert trin undervejs.")}</p>
    ${scope.heroHtml || ""}
    <ul class="ac-starts">${starts.map(([q, d, i, send]) => `<li><button type="button" data-start="${esc(send || q)}">${tile(i || "spark", 2, "sm")}<span><b>${esc(q)}</b>${d ? `<small>${esc(d)}</small>` : ""}</span><i class="ac-go" aria-hidden="true">${ARROW}</i></button></li>`).join("")}</ul></div>`;
}

const pickDesc = (v) => (scope.picks || []).find((p) => p[0] === v)?.[3] || (v.startsWith("c") ? "Firma-agent med egne regler" : TYPE[v]?.desc || "");
function composer(busy) {
  const opt = (k, n) => `<option value="${k}" ${pick === k ? "selected" : ""}>${esc(n)}</option>`;
  const opts = scope.picks ? scope.picks.map(([k, n, i]) => opt(k, n, i)).join("")
    : TYPES.map(([k, n, i]) => opt(k, n, i)).join("") + (firm.length ? `<optgroup label="Firmaets agenter">${firm.map((a) => opt(`c${a.id}`, a.name, a.icon || "🤖")).join("")}</optgroup>` : "");
  return `<form class="ax-composer ac-composer is-empty" id="acForm">
    <label class="visually-hidden" for="acIn">Besked til agenten</label>
    <textarea id="acIn" name="m" rows="1" enterkeyhint="send" placeholder="${busy ? "Ret kursen undervejs…" : cur.turns.length ? "Svar eller giv en ny opgave…" : esc(scope.placeholder || "Skriv til agenten…")}"></textarea>
    ${busy ? `<button class="ax-send ac-stop" type="button" id="acStop" aria-label="Stop agenten">${STOP}</button>` : `<button class="ax-send" type="submit" aria-label="Send">${SEND}</button>`}
    <div class="ax-crow ac-crow"><label class="ax-to"><span>Til</span><select name="a" aria-label="Vælg agent">${opts}</select></label>
      <small class="ac-hint">${esc(pickDesc(pick))}</small></div>
  </form>`;
}

function stepsHtml(t, open) {
  const plan = (t.steps || []).find((s) => s.kind === "plan")?.plan || [];
  const steps = (t.steps || []).filter((s) => s.kind !== "plan");
  if (!plan.length && !steps.length) return "";
  const done = t.status === "succeeded" ? plan.length : Math.min(plan.length, steps.filter((s) => s.tool && s.ok !== false).length);
  const n = steps.length;
  return `<details class="ac-work" ${open ? "open" : ""}><summary>${isWorking(t) ? `<span class="ax-dots" aria-hidden="true"><i></i><i></i><i></i></span>` : `<span class="ac-chk" aria-hidden="true"><svg viewBox="0 0 24 24" width="12" height="12"><path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg></span>`}
      ${isWorking(t) ? (n ? esc(stepText(steps[n - 1])) + "…" : "Lægger en plan…") : `Arbejdede i ${n} trin`}</summary>
    ${plan.length && isWorking(t) ? `<ol class="ac-plan">${plan.map((p, i) => `<li class="${i < done ? "done" : i === done && isWorking(t) ? "now" : ""}"><i aria-hidden="true"></i>${esc(p)}</li>`).join("")}</ol>` : ""}
    ${n ? `<ol class="ax-steps">${steps.map((s) => `<li class="${s.kind === "steer" ? "you" : s.ok === false ? "bad" : s.approval ? "warn" : "ok"}"><i aria-hidden="true"></i><span>${esc(stepText(s))}</span></li>`).join("")}</ol>` : ""}
  </details>`;
}

function turnHtml(t, i) {
  if (t.role === "user") return `<div class="ac-me" data-i="${i}">${esc(t.text)}</div>`;
  const a = agentLabel(t), w = isWorking(t);
  const appr = (t.steps || []).filter((s) => s.approval).pop();
  return `<div class="ac-ag" data-i="${i}"><div class="ac-who">${scope.who ? scope.who.html : tile(a.icon, a.tone, "sm")}<b>${esc(scope.who ? scope.who.name : a.name)}</b>${t.auto ? `<small class="muted">valgt af Auto</small>` : ""}</div>
    ${stepsHtml(t, w)}
    ${w && !(t.steps || []).length ? `<p class="ax-think"><span class="ax-dots" aria-hidden="true"><i></i><i></i><i></i></span>${t.jobId ? "Læser opgaven…" : "Går i gang…"}</p>` : ""}
    ${t.result ? `<div class="ac-md">${md(String(t.result))}</div>` : ""}
    ${t.error ? `<p class="ax-err">${esc(friendlyError(t.error))}</p>` : ""}
    ${t.status === "waiting_approval" ? `<div class="ax-ap ac-ap"><div class="ax-ap-t"><b>${esc(appr ? stepText(appr).replace(/ – venter på dit ja$/, "") : "Agenten vil gerne gøre noget, der kræver dit ja")}</b></div>
      <div class="ax-ap-row"><small>Kræver dit ja</small><div class="ax-ap-b">${appr ? `<button class="btn ghost sm" data-no="${appr.approval}" type="button">Afvis</button><button class="btn sm" data-ok="${appr.approval}" type="button">Godkend</button>` : ""}</div></div></div>` : ""}
    ${t.terminal ? `<div class="ac-acts">${t.result ? `<button class="ac-act" data-copy="${i}" type="button">${ic("copy", 16)}Kopiér</button>` : ""}<button class="ac-act" data-again="${i}" type="button">${ic("refresh", 16)}Prøv igen</button>${scope.onRoutine && t.status === "succeeded" ? `<button class="ac-act" data-routine="${i}" type="button">${ic("repeat", 16)}Gør til rutine</button>` : ""}</div>` : ""}
  </div>`;
}

function repaintTurn(t) {
  if (!root?.isConnected) return;
  const i = cur.turns.indexOf(t); if (i < 0) return;
  const old = root.querySelector(`.ac-ag[data-i="${i}"]`); if (!old) return paint();
  const wasOpen = old.querySelector("details")?.open;
  const near = innerHeight + scrollY > document.documentElement.scrollHeight - 220;
  old.outerHTML = turnHtml(t, i);
  const now = root.querySelector(`.ac-ag[data-i="${i}"]`);
  if (wasOpen !== undefined && now.querySelector("details") && !isWorking(t)) now.querySelector("details").open = false;
  else if (wasOpen && now.querySelector("details")) now.querySelector("details").open = true;
  wireTurn(now);
  const busy = cur.turns.some(isWorking), form = root.querySelector("#acForm");
  if (form && !!root.querySelector("#acStop") !== busy) { const val = form.m.value; form.outerHTML = composer(busy); wireComposer(); root.querySelector("#acIn").value = val; }
  if (near) now.scrollIntoView({ block: "end", behavior: pref() });
}

function grow(t) { t.style.height = "auto"; t.style.height = Math.min(t.scrollHeight, 160) + "px"; }

function wireComposer() {
  const form = root.querySelector("#acForm"); if (!form) return;
  const ta = form.m;
  const empty = () => form.classList.toggle("is-empty", !ta.value.trim());
  ta.addEventListener("input", () => { grow(ta); empty(); });
  ta.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey && fine()) { e.preventDefault(); form.requestSubmit(); } });
  form.a.onchange = () => { pick = form.a.value; pickBy.set(scope.key, pick); form.querySelector(".ac-hint").textContent = pickDesc(pick); };
  form.onsubmit = (e) => { e.preventDefault(); const m = ta.value.trim(); if (!m) return ta.focus(); ta.value = ""; grow(ta); empty(); send(m); };
  const stop = root.querySelector("#acStop");
  if (stop) stop.onclick = async () => {
    const t = cur.turns.find(isWorking); if (!t?.jobId) return;
    const m = ta.value.trim();
    if (m) { ta.value = ""; grow(ta); return steer(t, m); }
    stop.disabled = true; try { await jobs.cancel(t.jobId); toast("Stoppet"); } catch (err) { toast(err.message); stop.disabled = false; }
  };
}

function wireTurn(el) {
  el.querySelectorAll("[data-ok]").forEach((b) => b.onclick = () => decide(+b.dataset.ok, true, b));
  el.querySelectorAll("[data-no]").forEach((b) => b.onclick = () => decide(+b.dataset.no, false, b));
  el.querySelectorAll("[data-copy]").forEach((b) => b.onclick = async () => { try { await navigator.clipboard.writeText(cur.turns[+b.dataset.copy].result); toast("Kopieret"); } catch { toast("Kunne ikke kopiere"); } });
  el.querySelectorAll("[data-routine]").forEach((b) => b.onclick = () => {
    const i = +b.dataset.routine, u = [...cur.turns.slice(0, i)].reverse().find((x) => x.role === "user" && !x.steer); if (u) scope.onRoutine?.(u.text);
  });
  el.querySelectorAll("[data-again]").forEach((b) => b.onclick = () => {
    const i = +b.dataset.again, u = [...cur.turns.slice(0, i)].reverse().find((x) => x.role === "user"); if (u) send(u.text, cur.turns[i]);
  });
}

function wire() {
  wireComposer();
  root.querySelectorAll("[data-start]").forEach((b) => b.onclick = () => send(b.dataset.start));
  root.querySelectorAll(".ac-ag").forEach(wireTurn);
}

async function decide(id, ok, btn) {
  btn.disabled = true;
  try { if (ok) { const r = await approvals.approve(id); toast(r?.ok === false ? "Godkendt, men det fejlede: " + (r.error || "") : "Godkendt og udført"); } else { await approvals.reject(id); toast("Afvist"); } }
  catch (e) { toast(e.message); btn.disabled = false; return; }
  cur.turns.filter((t) => t.role === "agent" && t.status === "waiting_approval").forEach((t) => poll(t, true));
}

async function steer(t, text) {
  cur.turns.splice(cur.turns.indexOf(t), 0, { role: "user", text, at: Date.now(), steer: true });
  saveAll(); paint();
  try { await jobs.steer(t.jobId, text); toast("Agenten tager det med i næste trin"); } catch (e) { toast(e.message); }
}

/** Send en besked: Auto vælger agent, samtalen indtil nu følger med som kontekst. */
async function send(text, replace = null) {
  const working = cur.turns.find(isWorking);
  if (working?.jobId && !replace) return steer(working, text);
  const prior = cur.turns.slice(0, replace ? cur.turns.indexOf(replace) - 1 : undefined);
  const custom = pick.startsWith("c") ? +pick.slice(1) : null;
  const agent = custom ? "" : pick === "auto" ? pickAgent(text) : pick;
  if (!cur.turns.length) { cur.title = titleOf(text); cur.scope = scope.key; }
  let t;
  if (replace) { t = Object.assign(replace, { status: "queued", terminal: false, result: "", error: "", steps: [], jobId: null, agent: agent || replace.agent, custom, auto: pick === "auto" }); }
  else { cur.turns.push({ role: "user", text, at: Date.now() }); t = { role: "agent", agent, custom, auto: pick === "auto", status: "queued", terminal: false, at: Date.now() }; cur.turns.push(t); }
  cur.at = Date.now(); saveAll(); paint();
  try {
    const ctx = scope.context ? scope.context + "\n\n" : "";
    const job = await jobs.create(ctx + buildGoal(prior.filter((x) => !x.steer), text, 7600 - ctx.length), agent, false, custom, false);
    applyJob(t, job); saveAll(); repaintTurn(t); poll(t);
    jobs.run(job.id).then((j) => { applyJob(t, j); saveAll(); repaintTurn(t); }).catch(() => {});
  } catch (e) { Object.assign(t, { status: "failed", terminal: true, error: e.message }); saveAll(); repaintTurn(t); }
}

function poll(t, now = false) {
  if (!t.jobId) return;
  clearTimeout(polls.get(t.jobId));
  const tick = async () => {
    try { const j = await jobs.get(t.jobId); applyJob(t, j); saveAll(); if (cur.turns.includes(t)) repaintTurn(t); } catch {}
    if (!t.terminal && root?.isConnected) polls.set(t.jobId, setTimeout(tick, t.status === "waiting_approval" ? 5000 : 1800));
    else polls.delete(t.jobId);
  };
  if (now) tick(); else polls.set(t.jobId, setTimeout(tick, 1500));
}
