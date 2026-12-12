// Live-overblik over agenternes opgaver (rene funktioner, ingen DOM).
// Data kommer fra GET /api/jobs/live: åbne opgaver, de senest afsluttede, model, og hvem der gav opgaven videre.
export const STATUS = {
  queued: ["I kø", "idle"], running: ["Arbejder", "live"], retrying: ["Prøver igen", "live"], reviewing: ["Kontrollerer", "live"],
  waiting_approval: ["Venter på dig", "warn"], waiting_steps: ["Venter på trin", "live"], paused: ["Sat på pause", "idle"], succeeded: ["Færdig", "ok"], review_failed: ["Kontrol fejlede", "bad"],
  failed: ["Fejlede", "bad"], timed_out: ["Tiden løb ud", "bad"], cancelled: ["Stoppet", "idle"],
};
export const statusText = (s) => (STATUS[s] || [s || "Ukendt", "idle"])[0];
/** Kan sættes på pause / fortsættes (samme regler som serveren). */
export const PAUSABLE = new Set(["queued", "running", "retrying", "reviewing", "waiting_steps"]);
export const canPause = (j) => PAUSABLE.has(j?.status) && !j?.stopping;
export const canContinue = (j) => j?.status === "paused";
export const statusTone = (s) => (STATUS[s] || ["", "idle"])[1];

/** "openai_compatible:openai/gpt-oss-120b" → "gpt-oss-120b" */
export function modelName(m) {
  const s = String(m || ""); if (!s) return "";
  return s.slice(s.indexOf(":") + 1).split("/").pop();
}

/** Tid siden et tidspunkt: "12 sek." · "3 min." · "1 t. 5 min." */
export function elapsed(iso, now = Date.now()) {
  const t = iso ? new Date(iso).getTime() : NaN;
  if (!Number.isFinite(t)) return "";
  const s = Math.max(0, Math.round((now - t) / 1000));
  if (s < 60) return `${s} sek.`;
  if (s < 3600) return `${Math.floor(s / 60)} min.`;
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
  return m ? `${h} t. ${m} min.` : `${h} t.`;
}

/** Opgavegraf for de åbne opgaver: forældre med deres børn. En forælder, der ikke selv er åben, giver en rod. */
export function forest(snapshot) {
  const active = snapshot?.active || [];
  const ids = new Set(active.map((j) => j.id));
  const kids = new Map();
  for (const j of active) if (j.parent != null && ids.has(j.parent) && j.parent !== j.id) (kids.get(j.parent) || kids.set(j.parent, []).get(j.parent)).push(j);
  const build = (j, seen) => ({ job: j, children: (kids.get(j.id) || []).filter((c) => !seen.has(c.id)).map((c) => build(c, new Set([...seen, c.id]))) });
  const roots = active.filter((j) => !(j.parent != null && ids.has(j.parent) && j.parent !== j.id)).map((j) => build(j, new Set([j.id])));
  // Ingen opgave må forsvinde: peger dataene i ring (bør ikke ske), vises de berørte som rødder
  const reached = new Set(flatten(roots).map((x) => x.job.id));
  for (const j of active) if (!reached.has(j.id)) { const n = build(j, new Set([j.id, ...reached])); roots.push(n); flatten([n]).forEach((x) => reached.add(x.job.id)); }
  return roots;
}

/** Grafen som flad liste i læserækkefølge: [{job, level}] */
export function flatten(nodes, level = 0, out = []) {
  for (const n of nodes) { out.push({ job: n.job, level }); flatten(n.children, level + 1, out); }
  return out;
}

/** 18400 → "18.400" (dansk tusindtalsadskiller, uden at afhænge af enhedens sprog) */
export const num = (n) => String(Math.max(0, Math.round(Number(n) || 0))).replace(/\B(?=(\d{3})+(?!\d))/g, ".");

/** Forbrug det seneste døgn: {text, rows:[{name, calls, tokens, text}]} – tom liste, når intet er brugt. */
export function usage(snapshot) {
  const d = snapshot?.day;
  const rows = (d?.models || []).map((m) => ({ name: modelName(`${m.provider}:${m.model}`), calls: m.calls, tokens: m.tokens,
    text: `${num(m.calls)} kald · ${num(m.tokens)} tokens` }));
  return { text: rows.length ? `${num(d.calls)} modelkald · ${num(d.tokens)} tokens` : "Ingen modelkald det seneste døgn", rows };
}

/** Linjen under opgaven: hvad sker der lige nu. */
export function detail(j, now = Date.now()) {
  const parts = [];
  if (j.status === "queued") { const w = elapsed(j.created_at, now); return w ? `Venter på tur · ${w}` : "Venter på tur"; }
  if (j.status === "paused") return j.steps ? `${j.steps} trin gjort · fortsætter, hvor den slap` : "Fortsætter, hvor den slap";
  if (j.status === "waiting_approval") parts.push(j.approvals > 1 ? `${j.approvals} ting skal godkendes` : "Skal godkendes af dig");
  if (j.stopping) parts.push("stopper efter dette trin");
  if (j.status === "retrying" || j.attempt > 1) parts.push(`forsøg ${Math.max(1, j.attempt)} af ${Math.max(j.attempt, j.max_attempts || 1)}`);
  if (j.steps) parts.push(`${j.steps} trin`);
  if (j.tool && j.status !== "waiting_approval") parts.push(j.tool);
  const m = modelName(j.model); if (m) parts.push(m);
  if (j.tokens) parts.push(`${num(j.tokens)} tokens`);
  const t = elapsed(j.started_at, now); if (t) parts.push(t);
  return parts.join(" · ");
}

/** Overskriften: {tone, text} */
export function headline(s) {
  if (!s) return { tone: "idle", text: "Henter…" };
  const bits = [];
  if (s.working) bits.push(`${s.working} arbejder`);
  if (s.queued) bits.push(`${s.queued} i kø`);
  if (s.waiting) bits.push(`${s.waiting} venter på dig`);
  if (!bits.length) return { tone: "idle", text: "Ingen opgaver i gang" };
  return { tone: s.waiting ? "warn" : s.working ? "live" : "idle", text: bits.join(" · ") };
}

/** Hvor længe til næste forespørgsel (ms). null = hold pause (siden er skjult). */
export function nextDelay({ open = 0, hidden = false, failures = 0 } = {}) {
  if (hidden) return null;
  if (failures) return Math.min(60_000, 4000 * 2 ** Math.min(failures, 4));   // serveren svarer ikke → spørg sjældnere
  return open ? 2500 : 10_000;
}

/** Nyt svar fra serveren lagt oven på det, vi har: "unchanged" beholder det gamle billede. */
export function merge(prev, res) {
  if (res && res.unchanged) return prev || null;
  return res && Array.isArray(res.active) ? res : prev || null;
}

// ------------------------------------------------------------------ Kommandocentral (kort, nøgletal, søjler, beskeder)
const pct = (x) => (x == null ? "–" : `${Math.round(x * 100)} %`);
/** 75.3 → "1 min. 15 sek." · 8.2 → "8,2 sek." · null → "–" */
export function secs(s) {
  if (s == null || !Number.isFinite(Number(s))) return "–";
  const v = Number(s);
  if (v < 60) return `${String(Math.round(v * 10) / 10).replace(".", ",")} sek.`;
  const m = Math.floor(v / 60), r = Math.round(v % 60);
  return r ? `${m} min. ${r} sek.` : `${m} min.`;
}

/** De fem nøgletal øverst – kun tal serveren faktisk har målt. */
export function kpiTiles(snapshot) {
  const k = snapshot?.kpis || {};
  return [
    { id: "agents", label: "Aktive agenter", value: String(k.active_agents ?? 0), sub: `${(snapshot?.agents || []).length} kendte`, tone: "accent" },
    { id: "done", label: "Opgaver løst", value: num(k.completed ?? 0), sub: k.failed ? `${num(k.failed)} fejlede` : "ingen fejl", tone: "ok" },
    { id: "time", label: "Snit-tid", value: secs(k.avg_s), sub: "pr. opgave", tone: "warn" },
    { id: "rate", label: "Succesrate", value: pct(k.success), sub: "af afsluttede", tone: "ok" },
    { id: "calls", label: "Modelkald (døgn)", value: num(k.calls ?? 0), sub: `${num(k.tokens ?? 0)} tokens`, tone: "accent" },
  ];
}

export const CARD_STATUS = { running: ["Kører", "live"], waiting: ["Venter på dig", "warn"], queued: ["I kø", "idle"], paused: ["Pause", "warn"], idle: ["Ledig", "idle"] };

/** Kortets tre tal og linjen om, hvad agenten laver. */
export function cardInfo(c) {
  const [label, tone] = CARD_STATUS[c?.status] || CARD_STATUS.idle;
  const doing = c?.status === "idle" ? (c?.tasks ? "Klar til næste opgave" : "Ingen opgaver endnu")
    : c?.status === "paused" ? `På pause: ${c.goal}` : c?.status === "waiting" ? `Venter på dit ja: ${c.goal}`
    : `${c.goal}${c.tool ? ` · ${c.tool}` : ""}`;
  return { label, tone, doing, stats: [[num(c?.tasks ?? 0), "opgaver"], [pct(c?.success), "succes"], [secs(c?.avg_s), "snit-tid"]],
    model: modelName(c?.model) };
}

/** Søjler: [{h (0–100), done, failed, label}] – højden er relativ til den største spand. */
export function bars(hourly) {
  const list = Array.isArray(hourly) ? hourly : [];
  const max = Math.max(1, ...list.map((b) => (b.done || 0) + (b.failed || 0)));
  return list.map((b, i) => { const n = (b.done || 0) + (b.failed || 0);
    return { h: Math.round((n / max) * 100), done: b.done || 0, failed: b.failed || 0, label: `${(list.length - i) * 2} t. siden` }; });
}

/** Beskeder mellem agenterne: tavlen + hvem gav hvem en opgave (kanterne i opgavegrafen). Nyeste først. */
export function messages(snapshot) {
  const jobsById = new Map([...(snapshot?.active || []), ...(snapshot?.recent || [])].map((j) => [j.id, j]));
  const handoffs = (snapshot?.edges || []).map(([p, c]) => ({ from: jobsById.get(p)?.name, to: jobsById.get(c)?.name, goal: jobsById.get(c)?.goal }))
    .filter((x) => x.from && x.to).map((x) => ({ kind: "delegate", agent: x.from, text: `gav ${x.to} en opgave: ${x.goal}` }));
  const posts = (snapshot?.board || []).map((b) => ({ kind: b.kind || "note", agent: b.agent, text: b.text, at: b.at }));
  return [...handoffs, ...posts].slice(0, 14);
}
