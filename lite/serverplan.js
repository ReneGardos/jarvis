// Planer på serveren (rene funktioner, ingen DOM): hvordan et plan-job vises i chatten, og hvordan det færdige svar
// lægges i samtalen præcis én gang. Selve planen lever på serveren (backend/app/orchestration/plans.py).
export const AGENT_NAME = { research: "Research", business: "Forretning", finance: "Økonomi", marketing: "Marketing",
  document: "Dokumenter", planning: "Planlægning", sales: "Salg", legal: "Jura", assistant: "Assistent" };
export const STEP_ICON = { pending: "○", running: "◌", waiting: "!", done: "✓", failed: "✕", skipped: "–" };
export const STEP_TEXT = { pending: "Venter", running: "Arbejder", waiting: "Venter på dit ja", done: "Færdig", failed: "Fejlede", skipped: "Sprunget over" };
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

/** Skal planen køre på serveren eller i appen? CAD, kode og billeder kræver appens egne værktøjer – og det samme
 *  gør at oprette eller ændre kunder, fakturaer, medarbejdere og vagter, som ligger i appens egne data. */
export const DEVICE_DOMAINS = ["cad", "developer", "image"];
const LOCAL_WRITE = /(?<![\p{L}\p{N}])(?:opret|tilføj|registrér|registrer|ret|ændr|slet|markér|marker|lav)\s+(?:\S+\s+){0,3}?(?:kunde|faktura|fakturakladde|medarbejder|vagt|opgave\s+til\s+kunde)/iu;
export function needsDevice(text = "") { return LOCAL_WRITE.test(String(text)); }
export function planWhere(domains = [], connected = false, text = "") {
  if (!connected) return "device";
  if (needsDevice(text)) return "device";
  return domains.some((d) => DEVICE_DOMAINS.includes(d)) ? "device" : "server";
}
