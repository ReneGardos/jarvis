// Agent-chat: samtaler med en agent der selv bruger værktøjer (som at tale med Claude), gemt lokalt.
// Ren logik uden DOM, så den kan testes.

export const KEY = "jarvis_agent_chats";
export const MAX_THREADS = 30, MAX_TURNS = 60;

/** Agenttyper man kan vælge i chatten. "auto" vælger selv ud fra beskeden. */
export const TYPES = [
  ["auto", "Auto", "spark", "Vælger selv den bedste agent"],
  ["assistant", "Jarvis-agent", "brain", "Kan det hele: nettet, mail, kalender, dokumenter og firmaet"],
  ["research", "Research", "search", "Søger grundigt og svarer med kilder"],
  ["developer", "Kode", "code", "Skriver og retter kode i dine projekter"],
  ["browser", "Browser", "globe", "Åbner og arbejder på hjemmesider"],
  ["computer", "Din Mac", "cpu", "Styrer apps og filer på din Mac"],
  ["document", "Dokumenter", "file", "Læser, opsummerer og skriver dokumenter"],
  ["planning", "Planlægning", "calendar", "Kalender, dagsplan og deadlines"],
  ["finance", "Økonomi", "chart", "Budgetter og beregninger"],
  ["marketing", "Marketing", "megaphone", "SEO, indhold og kampagner"],
  ["business", "Forretning", "briefcase", "Strategi og konkurrenter"],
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

// Hverdagsting (mail, kalender, regninger …), som kun den personlige assistent har værktøjerne til
const EVERYDAY = /\b(mail(s|en|ene)?|e-?mails?|indbakke(n)?|ulæste|kalende(r|ren)|aftale(r|n)?|møde(r|t)?|påmind\w*|regning(er|en)?|e-?boks|sms('er)?|opgave(r|n)?|huskeliste|vejret)\b/i;
const CODEY = RULES[0][1];

/** Hvilken persona skal svare på netop denne besked? En samtale med Programmøren svarer stadig selv på kode,
 *  men "Nogle vigtige mails?" går til den personlige assistent (ellers gætter kodemodellen på mail-id'er). */
export function turnAgent(base, text) {
  const t = String(text || "");
  if (base === "developer" && EVERYDAY.test(t) && !CODEY.test(t)) return "personal";
  return base;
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

// ---------------- Rum: Assistent, en virksomhed eller en idé ----------------
export const scopeOf = (t) => t?.scope || "assistant";
export const threadsFor = (threads, key) => threads.filter((t) => scopeOf(t) === key);

const kr = (n) => `${Math.round(+n || 0).toLocaleString("da-DK")} kr`;

/** Kort om virksomheden til agenten – så den ved, hvilket firma den arbejder for. Ren funktion. */
export function firmContext(f, s = {}) {
  const facts = [f.branche && `branche: ${f.branche}`, f.cvr && `CVR ${f.cvr}`, f.adresse && `adresse: ${f.adresse}`].filter(Boolean).join(", ");
  const nums = [s.kunder != null && `${s.kunder} kunder`, s.medarbejdere != null && `${s.medarbejdere} medarbejdere`, s.aabneOpgaver != null && `${s.aabneOpgaver} åbne opgaver`,
    s.udestaaende ? `${kr(s.udestaaende)} udestående` : "", s.overForfald ? `${s.overForfald} fakturaer over forfald (${kr(s.overForfaldBeloeb)})` : "",
    s.maanedOmsaetning != null && `omsætning denne måned ${kr(s.maanedOmsaetning)}`].filter(Boolean).join(", ");
  return `Du arbejder for virksomheden "${f.navn}"${facts ? ` (${facts})` : ""}. ${nums ? `Status lige nu: ${nums}. ` : ""}`
    + `Når du henter tal eller kunder, så hold dig til denne virksomhed. Svar kort og konkret, og afslut med hvad du har gjort, og hvad du har brug for fra brugeren.`;
}

/** Kort om en forretningsidé til agenten. Ren funktion. */
export function ideaContext(i) {
  return `Brugeren arbejder på forretningsidéen "${i.navn}"${i.beskrivelse ? `: ${String(i.beskrivelse).slice(0, 800)}` : ""}. `
    + `Vær en skarp, ærlig sparringspartner: brug fakta fra nettet med kilder, regn på tallene, og sig det tydeligt hvis noget ikke holder.`;
}

/** Ny idé (gemmes i state.business.ideas, så den synkroniseres som firmaerne). */
export function makeIdea(navn, beskrivelse = "", now = Date.now()) {
  const n = String(navn || "").trim().slice(0, 80);
  if (!n) throw new Error("Idéen mangler et navn");
  return { id: `i${now.toString(36)}`, navn: n, beskrivelse: String(beskrivelse || "").trim().slice(0, 1000), oprettet: new Date(now).toISOString().slice(0, 10) };
}


/** Serverens tekniske fejl oversat til noget, man kan handle på. Ren funktion. */
export function friendlyError(e) {
  const t = String(e || "").replace(/^[A-Za-z]*(Error|Exception):\s*/, "").trim();
  if (!t) return "";
  if (/Tidsgrænsen/i.test(t)) return "Opgaven tog for lang tid og blev stoppet. Prøv igen, eller del den op i mindre bidder.";
  if (/travle|rate.?limit|429/i.test(t)) return "AI-tjenesten er travl lige nu. Prøv igen om et øjeblik.";
  if (/Ingen API-nøgle|api.?key/i.test(t)) return "Der mangler en AI-nøgle på serveren (Konto → Nøgler).";
  if (/brugbart svar|tomt svar/i.test(t)) return "AI-modellen gav ikke et brugbart svar. Tryk Prøv igen.";
  if (/månedsbudget/i.test(t)) return t;
  if (/gentog .* gange/i.test(t)) return "Agenten kørte i ring og blev stoppet. Prøv at formulere opgaven mere konkret.";
  if (/Failed to fetch|NetworkError|Load failed|aborted/i.test(t)) return "Ingen forbindelse til serveren. Tjek nettet og prøv igen.";
  return t.length > 220 ? t.slice(0, 219) + "…" : t;
}
