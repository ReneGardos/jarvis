// Agent-chat: samtaler med en agent der selv bruger værktøjer (som at tale med Claude), gemt lokalt.
// Ren logik uden DOM, så den kan testes.

export const KEY = "jarvis_agent_chats";
export const MAX_THREADS = 30, MAX_TURNS = 60;

/** Agenttyper man kan vælge i chatten. "auto" vælger selv ud fra beskeden. */
export const TYPES = [
  ["auto", "Auto", "✨", "Vælger selv den bedste agent"],
  ["assistant", "Jarvis-agent", "🧠", "Kan det hele: nettet, mail, kalender, dokumenter og firmaet"],
  ["research", "Research", "🔎", "Søger grundigt og svarer med kilder"],
  ["developer", "Kode", "💻", "Skriver og retter kode i dine projekter"],
  ["browser", "Browser", "🌐", "Åbner og arbejder på hjemmesider"],
  ["computer", "Din Mac", "🖥️", "Styrer apps og filer på din Mac"],
  ["document", "Dokumenter", "📄", "Læser, opsummerer og skriver dokumenter"],
  ["planning", "Planlægning", "🗓️", "Kalender, dagsplan og deadlines"],
  ["finance", "Økonomi", "📊", "Budgetter og beregninger"],
  ["marketing", "Marketing", "📣", "SEO, indhold og kampagner"],
  ["business", "Forretning", "💼", "Strategi og konkurrenter"],
];
export const TYPE = Object.fromEntries(TYPES.map(([k, n, i, d]) => [k, { key: k, name: n, icon: i, desc: d }]));

const RULES = [
  ["developer", /\b(kode|koden|bug|fejl i (koden|scriptet|appen)|script|repo|github|python|javascript|funktion(en)?|compile|stack ?trace|pull request|refaktor)/i],
  ["computer", /\b(på min mac|min computer|skærm(en)?|åbn (appen|programmet)|finder|genvej(en)?|terminal)/i],
  ["browser", /(^|\s)(klik|udfyld|log ind på|gå ind på|på siden|på hjemmesiden)(?=\s|$|[.,!?])/i],
  ["research", /\b(undersøg|research|sammenlign|find kilder|med kilder|hvad siger forskning|grundig(t)? overblik)/i],
  ["document", /\b(opsummer|sammenfat|resum[eé]) (dokumentet|pdf|filen|rapporten)|\bpdf\b/i],
];

/** Vælg agent ud fra beskeden. Generelle ting går til Jarvis-agenten, der har flest værktøjer. */
export function pickAgent(text) {
  const t = String(text || "");
  for (const [k, re] of RULES) if (re.test(t)) return k;
  return "assistant";
}

const clip = (s, n) => { s = String(s || "").replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n - 1) + "…" : s; };

/** Byg opgaveteksten med samtalen indtil nu, så agenten husker konteksten (jobs er ét skud hver). */
export function buildGoal(turns, msg, max = 7000) {
  const prev = [];
  for (const t of turns || []) {
    if (t.role === "user") prev.push(`Bruger: ${clip(t.text, 700)}`);
    else if (t.result) prev.push(`Agent: ${clip(t.result, 900)}`);
    else if (t.error) prev.push(`Agent (fejlede): ${clip(t.error, 200)}`);
  }
  if (!prev.length) return String(msg).slice(0, max);
  let ctx = prev.slice(-8);
  const head = "Samtalen indtil nu (ældst først):\n", tail = `\n\nNy besked fra brugeren – svar på den:\n${msg}`;
  while (ctx.length && head.length + ctx.join("\n").length + tail.length > max) ctx = ctx.slice(1);
  return (ctx.length ? head + ctx.join("\n") + tail : String(msg)).slice(0, max);
}

export const titleOf = (text) => clip(text, 60) || "Ny samtale";

export function newThread(now = Date.now()) { return { id: `c${now.toString(36)}${Math.random().toString(36).slice(2, 6)}`, title: "Ny samtale", at: now, turns: [] }; }

export function load(store = globalThis.localStorage) {
  try { const x = JSON.parse(store?.getItem(KEY) || "[]"); return Array.isArray(x) ? x.filter((t) => t && t.id && Array.isArray(t.turns)) : []; } catch { return []; }
}

export function save(threads, store = globalThis.localStorage) {
  const keep = [...threads].filter((t) => t.turns.length).sort((a, b) => b.at - a.at).slice(0, MAX_THREADS)
    .map((t) => ({ ...t, turns: t.turns.slice(-MAX_TURNS) }));
  try { store?.setItem(KEY, JSON.stringify(keep)); } catch {}
  return keep;
}

/** Opdatér agentens svar i tråden ud fra et job fra serveren. */
export function applyJob(turn, j) {
  if (!turn || !j) return turn;
  Object.assign(turn, { jobId: j.id, status: j.status, terminal: !!j.terminal, result: j.result || "", error: j.error || "",
    steps: (j.steps || []).filter((s) => s.kind !== "llm").map((s) => ({ kind: s.kind, plan: s.plan, tool: s.tool, ok: s.ok, approval: s.approval, note: s.note, args: s.tool === "team_ask" || s.tool === "team_delegate" ? s.args : undefined })) });
  return turn;
}

export const isWorking = (t) => t && t.role === "agent" && !t.terminal && t.status !== "waiting_approval";

/** Groft grupperet historik: I dag / I går / Tidligere. */
export function groupThreads(threads, now = Date.now()) {
  const day = 864e5, start = new Date(now); start.setHours(0, 0, 0, 0);
  const g = { "I dag": [], "I går": [], "Tidligere": [] };
  for (const t of [...threads].sort((a, b) => b.at - a.at)) g[t.at >= +start ? "I dag" : t.at >= +start - day ? "I går" : "Tidligere"].push(t);
  return Object.entries(g).filter(([, xs]) => xs.length);
}
