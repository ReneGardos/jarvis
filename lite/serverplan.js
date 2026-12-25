// Planer på serveren (rene funktioner, ingen DOM): hvordan et plan-job vises i chatten, og hvordan det færdige svar
// lægges i samtalen præcis én gang. Selve planen lever på serveren (backend/app/orchestration/plans.py).
export const AGENT_NAME = { research: "Research", business: "Forretning", finance: "Økonomi", marketing: "Marketing",
  document: "Dokumenter", planning: "Planlægning", sales: "Salg", legal: "Jura", assistant: "Assistent", app: "Appen",
  mk_director: "Marketing Director", mk_strategy: "Strategy Director", mk_seo: "SEO Specialist", mk_social: "Social Media Manager", mk_content: "Content Creator", mk_copy: "Copywriter",
  mk_design: "Graphic Designer", mk_video: "Video Producer", mk_ads: "Advertising Specialist", mk_leads: "Lead Generation Agent", mk_sales: "Sales Agent", mk_email: "Email Marketing Agent",
  mk_competitor: "Competitor Intelligence Agent", mk_analytics: "Marketing Analytics Agent", mk_brand: "Brand Manager" };
export const STEP_ICON = { pending: "○", running: "◌", waiting: "!", device: "◌", done: "✓", failed: "✕", skipped: "–" };
export const STEP_TEXT = { pending: "Venter", running: "Arbejder", waiting: "Venter på dit ja", device: "Udføres i appen", done: "Færdig", failed: "Fejlede", skipped: "Sprunget over" };
const JOB = { queued: ["Starter", "acc"], running: ["Planlægger", "acc"], waiting_steps: ["Kører", "acc"], succeeded: ["Færdig", "ok"],
  paused: ["Sat på pause", ""], failed: ["Fejlede", "bad"], cancelled: ["Stoppet", ""], timed_out: ["Fejlede", "bad"], review_failed: ["Fejlede", "bad"], gone: ["Findes ikke længere", ""] };

/** Det, kortet skal bruge (lille, så samtalen ikke bliver tung at synkronisere). */
export function snapshot(job) {
  if (!job) return null;
  const steps = (job.steps || []).filter((s) => s && s.id).map((s) => ({ id: s.id, agent: s.agent, task: String(s.task || "").split("\n")[0].slice(0, 240), status: s.status || "pending" }));
  const partial = job.status === "succeeded" && job.review && job.review.ok === false;
  return { status: job.status, terminal: !!job.terminal, goal: job.review?.plan_goal || "", steps, partial,
    error: job.terminal && job.status !== "succeeded" ? String(job.error || "").slice(0, 300) : "" };
}

/** Kortets overskrift: [tekst, tone]. Når et trin venter på brugeren, siges det. */
export function badge(snap) {
  if (!snap) return ["Starter", "acc"];
  if (snap.status === "succeeded" && snap.partial) return ["Delvist færdig", "warn"];
  if (snap.status === "waiting_steps" && snap.steps.some((s) => s.status === "waiting")) return ["Venter på dig", "warn"];
  return JOB[snap.status] || [snap.status, ""];
}

/** "2 af 3 trin færdige" */
export function progress(snap) {
  const n = snap?.steps?.length || 0;
  if (!n) return "";
  const done = snap.steps.filter((s) => s.status === "done").length;
  return `${done} af ${n} trin færdige`;
}

/** Svaret, der lægges i samtalen, når planen er afsluttet. */
export function answerText(job) {
  if (!job) return "";
  if (job.status === "cancelled") return job.result ? `Planen blev stoppet. Det, der nåede at blive gjort:\n\n${job.result}` : "Planen blev stoppet.";
  if (job.status === "succeeded") return job.result || "Planen er færdig.";
  return job.result ? `${job.result}\n\n_Planen kunne ikke gennemføres helt: ${job.error || job.status}_` : `Planen kunne ikke gennemføres: ${job.error || job.status}`;
}

/** Læg svaret i samtalen præcis én gang (også hvis flere enheder følger samme plan). → true hvis lagt ind nu. */
export function answerOnce(conv, jobId, job, now = Date.now()) {
  if (!conv || !job?.terminal) return false;
  if ((conv.messages || []).some((m) => m.planAnswer === jobId)) return false;
  conv.messages.push({ role: "assistant", content: answerText(job), ts: now, done: true, agent: "manager", planAnswer: jobId });
  return true;
}

/** Hvor længe der ventes før næste skub. ran = serveren kørte et trin nu (så skub igen med det samme). */
export function nextWait({ ran = null, failures = 0 } = {}) {
  if (failures) return Math.min(60_000, 3000 * 2 ** Math.min(failures, 5));
  return ran ? 0 : 4000;
}

// ---------------- Blandede planer: trin, appen selv udfører ----------------
/** Trin i planen, der venter på appen (agent "app"). Bruger den fulde opgavetekst fra serveren (med tidligere resultater). */
export function deviceSteps(job) {
  if (!job || job.terminal || job.status !== "waiting_steps") return [];
  return (job.steps || []).filter((s) => s && s.status === "device").map((s) => ({ id: s.id, task: String(s.brief || s.task || "") }));
}

/** Appens kørsel → det, serveren får: ok, og en tekst (svaret, eller hvorfor det ikke lykkedes). */
export function deviceOutcome(run) {
  if (!run) return { ok: false, result: "appen kunne ikke udføre trinnet" };
  const ok = run.status === "done" || run.status === "partial";
  const text = String(run.answer || "").trim();
  if (ok) return { ok: true, result: (text || "Udført i appen.").slice(0, 20000) };
  return { ok: false, result: (run.status === "cancelled" ? "stoppet i appen" : text || "appen kunne ikke udføre trinnet").slice(0, 400) };
}

/** Et fast id for denne enhed, så to enheder ikke udfører samme app-trin. */
export function deviceId(store = globalThis.localStorage) {
  try {
    let id = store?.getItem("jarvis_device_id");
    if (!id) { id = "d-" + Math.random().toString(36).slice(2, 10) + Date.now().toString(36); store?.setItem("jarvis_device_id", id); }
    return id;
  } catch { return "d-ukendt"; }
}

/** Skal planen køre på serveren eller i appen? CAD, kode og billeder kræver appens egne værktøjer og kører i appen.
 *  At oprette eller ændre kunder, fakturaer, medarbejdere og vagter (appens egne data) kører på serveren som en blandet
 *  plan: serveren laver resten, og appen udfører netop de trin (de kræver, at appen er åben). */
// Kode kræver appens udviklerværktøjer hele vejen og kører i appen. Tegninger (CAD) og billeder kører som blandet plan:
// serveren laver research, beregninger og tekst, og appen laver selve tegningen/billedet som et app-trin.
export const DEVICE_DOMAINS = ["developer"];
const LOCAL_WRITE = /(?<![\p{L}\p{N}])(?:opret|tilføj|registrér|registrer|ret|ændr|slet|markér|marker|lav)\s+(?:\S+\s+){0,3}?(?:kunde|faktura|fakturakladde|medarbejder|vagt|opgave\s+til\s+kunde)/iu;
export function needsDevice(text = "") { return LOCAL_WRITE.test(String(text)); }
export function planWhere(domains = [], connected = false, text = "") {
  if (!connected) return "device";
  return domains.some((d) => DEVICE_DOMAINS.includes(d)) ? "device" : "server";
}
