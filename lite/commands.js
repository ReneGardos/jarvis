// Lynkommandoer og genveje – udføres uden AI (øjeblikkeligt og gratis), ligesom Atticus' "instant commands".
//
// 1. Faste kommandoer: åbn en side, ny opgave (med danske datoudtryk), husk, færdig med, timer, klokken/datoen,
//    "hvad skal jeg i dag".
// 2. Egne genveje: en udløsersætning ("fokus-tilstand") der kører flere kommandoer i træk.
// 3. Lærte genveje: når Jarvis Manager har løst en opgave helt (alle trin lykkedes og kvalitetstjekket godkendte),
//    gemmes værktøjskaldene. Samme forespørgsel igen kører kaldene direkte uden AI. Kun sikre, lokale handlinger
//    læres (opret/gem på enheden) – aldrig noget der sender, sletter eller køber.

import { parseFeedback } from "./meld.js";
const VIEWS = {
  stabschef: "stab", stabschefen: "stab", færdigheder: "stab", dag: "dag", "min dag": "dag", "din dag": "dag", dagen: "dag", hjem: "home", forside: "home", overblik: "home", chat: "chat", samtale: "chat", opgaver: "tasks", opgave: "tasks",
  "engineering lab": "lab", ingeniørlab: "lab", "jarvis labs": "lab", labs: "lab", ingeniørafdelingen: "lab", ingeniørafdeling: "lab", tegning: "tegning", tegninger: "tegning", cad: "tegning", kode: "code", kodeværksted: "code", webstudie: "code", webstudiet: "code", hjemmeside: "code", hjemmesider: "code", viden: "know",
  vidensbase: "know", firma: "firma", administration: "firma", agenter: "agents", agent: "agents", konto: "account",
  seo: "seo", "seo-tjek": "seo", billeder: "images", billedredigering: "images", billedstudie: "images", fotos: "images", møde: "meeting", møder: "meeting", genveje: "shortcuts", stemme: "voice", tale: "voice",
  fjernsyn: "skaerm", fjernsynet: "skaerm", tv: "skaerm", "stor skærm": "skaerm", cast: "skaerm", skærmdeling: "skaerm",
  telefon: "telefon", telefonen: "telefon", "call center": "telefon", callcenter: "telefon", ringeliste: "telefon",
  jobsøgning: "job", job: "job", youtube: "youtube", "youtube-studie": "youtube", youtubestudie: "youtube", ansøgninger: "job", teknik: "teknik", sundhed: "sundhed", træning: "sundhed", kost: "sundhed", madplan: "sundhed", teknisk: "teknik", reservedele: "teknik", research: "intel", intelligence: "intel", indbakke: "indbakke", forbindelser: "forbindelser", live: "live", kontrolcenter: "command", "command center": "command", kommandocenter: "command", system: "system", systemstatus: "system", "system-status": "system", "live-overblik": "live", dokumenter: "docs", ejendomme: "ejendomme", "mine ejendomme": "ejendomme", byggesag: "byggesag", ejendomscenter: "ejendomscenter", ejendomscenteret: "ejendomscenter", byggesager: "byggesag", bolig: "bolig", animationer: "animationer", regninger: "bills", rutiner: "routines", computer: "computer", indstillinger: "more", brugere: "users", status: "status",
  home: "home", tasks: "tasks", knowledge: "know", agents: "agents", account: "account", meeting: "meeting",
};
const DAYS = ["søndag", "mandag", "tirsdag", "onsdag", "torsdag", "fredag", "lørdag"];
const MONTHS = ["januar", "februar", "marts", "april", "maj", "juni", "juli", "august", "september", "oktober", "november", "december"];

export const norm = (s) => String(s || "").toLowerCase().normalize("NFC").replace(/[.!?,;:"'“”]+/g, " ").replace(/\s+/g, " ").trim();

/**
 * Finder et dansk tidsudtryk i teksten. Returnerer { due: Date|null, rest: tekst uden udtrykket }.
 * Forstår: i dag, i morgen, i overmorgen, på mandag/næste fredag, den 5/12, 5. december, kl. 14, kl 9:30, om 2 timer,
 * om 20 minutter, i aften (19), i eftermiddag (14), i morgen tidlig (8).
 */
export function parseDue(text, now = new Date()) {
  let s = " " + String(text) + " ";
  let date = null, time = null, rel = null;
  const take = (re) => { const m = s.match(re); if (m) s = s.replace(m[0], " "); return m; };
  let m;
  if ((m = take(/\som\s+(\d{1,3})\s*(min(?:ut(?:ter)?)?|timer?|t)\b/i))) {
    const n = +m[1]; rel = new Date(now.getTime() + n * (/^t/i.test(m[2]) ? 3600e3 : 60e3));
  }
  if ((m = take(/\si\s+overmorgen\b/i))) date = addDays(now, 2);
  else if ((m = take(/\si\s+morgen\s+tidlig\b/i))) { date = addDays(now, 1); time = [8, 0]; }
  else if ((m = take(/\si\s+morgen\b/i))) date = addDays(now, 1);
  else if ((m = take(/\si\s+dag\b/i))) date = addDays(now, 0);
  else if ((m = take(/\si\s+aften\b/i))) { date = addDays(now, 0); time = [19, 0]; }
  else if ((m = take(/\si\s+eftermiddag\b/i))) { date = addDays(now, 0); time = [14, 0]; }
  if (!date && (m = take(new RegExp(`\\s(?:på\\s+|næste\\s+|på\\s+næste\\s+)?(${DAYS.join("|")})\\b`, "i")))) {
    const want = DAYS.indexOf(m[1].toLowerCase());
    let d = (want - now.getDay() + 7) % 7;
    if (d === 0 || /næste/i.test(m[0])) d = d === 0 ? 7 : d + (/næste/i.test(m[0]) && d < 7 ? 0 : 0);
    date = addDays(now, d);
  }
  if (!date && (m = take(/\s(?:den\s+)?(\d{1,2})[./](\d{1,2})(?:[./](\d{2,4}))?\b/))) {
    date = mkDate(now, +m[1], +m[2] - 1, m[3]);
  }
  if (!date && (m = take(new RegExp(`\\s(?:den\\s+)?(\\d{1,2})\\.?\\s+(${MONTHS.join("|")})\\b`, "i")))) {
    date = mkDate(now, +m[1], MONTHS.indexOf(m[2].toLowerCase()));
  }
  if ((m = take(/\s(?:kl\.?|klokken)\s*(\d{1,2})(?:[:.](\d{2}))?\b/i))) time = [+m[1], +(m[2] || 0)];
  const rest = s.replace(/\s+/g, " ").trim();
  if (rel) return { due: rel, rest };
  if (!date && time) {
    date = addDays(now, 0);
    const t = new Date(date); t.setHours(time[0], time[1], 0, 0);
    if (t <= now) date = addDays(now, 1);               // "kl. 8" efter kl. 8 betyder i morgen
  }
  if (!date) return { due: null, rest };
  const d = new Date(date);
  if (time) d.setHours(time[0], time[1], 0, 0); else d.setHours(9, 0, 0, 0);   // dato uden klokkeslæt → kl. 9
  return { due: d, rest };
}
function addDays(now, n) { const d = new Date(now); d.setDate(d.getDate() + n); return d; }
function mkDate(now, day, month, year) {
  let y = year ? (+year < 100 ? 2000 + +year : +year) : now.getFullYear();
  let d = new Date(y, month, day, 9, 0, 0, 0);
  if (!year && d < new Date(now.getFullYear(), now.getMonth(), now.getDate())) d = new Date(y + 1, month, day, 9);
  return d;
}

/**
 * Tolker en sætning til en lynkommando. Ren funktion: returnerer { type, ... } eller null (= send til AI).
 * shortcuts: [{ id, trigger, steps:[{cmd}|{tool,args}], learned }]
 */
export function parse(text, { shortcuts = [], now = new Date() } = {}) {
  const raw = String(text || "").trim();
  const t = norm(raw);
  if (!t || t.length > 300) return null;
  // Egne/lærte genveje først (præcis udløser)
  const sc = shortcuts.find((x) => x.trigger && norm(x.trigger) === t);
  if (sc) return { type: "shortcut", shortcut: sc };
  const fb = parseFeedback(raw); if (fb) return { type: "feedback", ...fb };
  let m;
  if ((m = t.match(/^(?:åbn|vis|gå til|skift til|open|show)\s+(?:min\s+|mine\s+|siden\s+)?([\wæøå-]+)$/))) {
    const v = VIEWS[m[1]];
    return v ? { type: "open", view: v } : null;
  }
  if ((m = raw.match(/^(?:ny opgave|opret (?:en )?opgave|tilføj (?:en )?opgave|husk mig på at|mind mig om at|mind mig om)\s*:?\s+(.+)$/i))) {
    const { due, rest } = parseDue(m[1], now);
    const title = rest.replace(/^(at|om)\s+/i, "").trim();
    return title ? { type: "task", title: cap(title), due } : null;
  }
  if ((m = raw.match(/^(?:husk(?: at)?|remember(?: that)?)\s*:?\s+(.+)$/i))) {
    return { type: "remember", content: cap(m[1].trim()) };
  }
  if ((m = raw.match(/^(?:færdig med|marker|afslut opgaven|jeg er færdig med)\s+(.+?)(?:\s+som færdig)?$/i))) {
    return { type: "done", query: m[1].trim() };
  }
  if ((m = t.match(/^(?:sæt (?:en )?)?timer(?: på)?\s+(\d{1,3})\s*(sek(?:under)?|s|min(?:ut(?:ter)?)?|m|timer?|t)$/))) {
    const n = +m[1], unit = m[2][0];
    const ms = n * (unit === "s" ? 1000 : unit === "t" ? 3600e3 : 60e3);
    return ms > 0 && ms <= 24 * 3600e3 ? { type: "timer", ms, label: `${n} ${unit === "s" ? "sek." : unit === "t" ? (n === 1 ? "time" : "timer") : "min."}` } : null;
  }
  if (/^(?:hvad er klokken|hvor mange er klokken|what time is it)$/.test(t)) return { type: "time" };
  if (/^(?:hvilken dag er det|hvad er datoen|hvad er dagen i dag|what day is it)$/.test(t)) return { type: "date" };
  if (/^(?:hvad skal jeg i dag|hvad står der på programmet|giv mig et overblik|dagens overblik|morgenbrief)$/.test(t)) return { type: "brief" };
  return null;
}
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

/** Bedste opgave der matcher en fritekst (ord-overlap). */
export function findTask(tasks, query) {
  const q = norm(query).split(" ").filter((w) => w.length > 2);
  let best = null, score = 0;
  for (const t of tasks || []) {
    if (t.done) continue;
    const words = norm(t.title || t.text).split(" ");
    const s = q.filter((w) => words.some((x) => x.startsWith(w) || w.startsWith(x))).length / (q.length || 1);
    if (s > score) { score = s; best = t; }
  }
  return score > 0.5 ? best : null;          // mere end halvdelen af ordene skal passe
}

/** Kun sikre, lokale handlinger må læres og afspilles uden AI. */
export const LEARNABLE = new Set(["task_create", "memory_save", "knowledge_add", "folder_create", "customer_create", "job_create",
  "employee_create", "invoice_draft"]);

/** Lærer en genvej fra en fuldført Manager-kørsel – eller returnerer null hvis den ikke er sikker at gentage. */
export function learnFromRun(request, run) {
  if (!run || run.status !== "done" || (run.qa && !run.qa.ok)) return null;
  const calls = (run.steps || []).flatMap((s) => s.calls || []);
  if (!calls.length || calls.length > 12) return null;
  if (!calls.every((c) => c.status === "ok" && LEARNABLE.has(c.tool))) return null;   // alt eller intet
  return { trigger: norm(request), title: String(request).slice(0, 80), learned: true,
    steps: calls.map((c) => ({ tool: c.tool, args: JSON.parse(JSON.stringify(c.args || {})) })), uses: 0, createdAt: Date.now() };
}

// ---------------- udførelse (browser) ----------------
/**
 * Udfører en tolket kommando. deps = { state, save, go, uid, tools, speak?, notify? }.
 * Returnerer { reply, done } – reply er det svar der vises/læses op.
 */
export async function execute(cmd, deps) {
  const { state, save, go, uid } = deps;
  const fmt = (d) => d.toLocaleString("da-DK", { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });
  switch (cmd.type) {
    case "open":
      go(cmd.view);
      return { reply: "Åbner." };
    case "feedback":
      if (!deps.feedback) return { reply: "Feedback kan sendes fra chatten eller menuen." };
      if (!cmd.text) { await deps.feedback(""); return { reply: "Skriv det i feltet, så sender jeg det videre." }; }
      try { await deps.feedback(cmd.text, cmd.kind); return { reply: "Tak. Din feedback er sendt og står på listen over det, der skal forbedres." }; }
      catch (e) { return { reply: `Din feedback blev ikke sendt: ${e.message || e}. Prøv igen om lidt.` }; }
    case "task": {
      const t = { id: uid(), title: cmd.title, due: cmd.due ? cmd.due.toISOString() : null, priority: 2, done: false, createdAt: Date.now(), ...(deps.inProject?.() || {}) };
      state.tasks.unshift(t); save("tasks");
      return { reply: `Opgave oprettet: ${t.title}${cmd.due ? ` – ${fmt(cmd.due)}` : ""}.` };
    }
    case "remember":
      state.memories.unshift({ id: uid(), content: cmd.content, importance: 0.7, createdAt: Date.now() }); save("memories");
      return { reply: `Husket: ${cmd.content}` };
    case "done": {
      const t = findTask(state.tasks, cmd.query);
      if (!t) return { reply: `Jeg fandt ingen åben opgave der ligner “${cmd.query}”.` };
      t.done = true; t.doneAt = Date.now(); t.updatedAt = Date.now(); save("tasks");
      return { reply: `Markeret som færdig: ${t.title || t.text}.` };
    }
    case "timer":
      startTimer(cmd, deps);
      return { reply: `Timer startet: ${cmd.label}.` };
    case "time":
      return { reply: "Klokken er " + new Date().toLocaleTimeString("da-DK", { hour: "2-digit", minute: "2-digit" }) + "." };
    case "date":
      return { reply: "Det er " + new Date().toLocaleDateString("da-DK", { weekday: "long", day: "numeric", month: "long", year: "numeric" }) + "." };
    case "brief": {
      const { computeDashboard, headline } = await import("./dashboard.js");
      const d = computeDashboard(state);
      const h = headline(d, (state.settings.profile?.navn || "").split(" ")[0], new Date().getHours());
      return { reply: `${h.lead} ${h.body}` };
    }
    case "shortcut":
      return runShortcut(cmd.shortcut, deps);
    default:
      return { reply: "Ukendt kommando." };
  }
}

/** Kører en genvej. Stopper ved første fejl og siger ærligt hvad der nåede at ske. */
export async function runShortcut(sc, deps) {
  const done = [];
  for (const step of sc.steps || []) {
    try {
      if (step.cmd) {
        const c = parse(step.cmd, { shortcuts: [] });             // ingen genveje i genveje (ingen løkker)
        if (!c) throw new Error(`“${step.cmd}” er ikke en lynkommando`);
        done.push((await execute(c, deps)).reply);
      } else if (step.tool) {
        if (!LEARNABLE.has(step.tool)) throw new Error(`${step.tool} må ikke køres uden AI`);
        const tool = (deps.tools || []).find((x) => x.name === step.tool);
        if (!tool) throw new Error(`værktøjet ${step.tool} findes ikke længere`);
        await tool.run(step.args || {}, {});
        done.push(`✓ ${step.tool.replace(/_/g, " ")}`);
      }
    } catch (e) {
      return { reply: `Genvejen “${sc.title || sc.trigger}” stoppede: ${e.message}. ${done.length ? "Udført før det: " + done.join(" · ") : "Intet blev udført."}`, done: false };
    }
  }
  sc.uses = (sc.uses || 0) + 1; sc.lastUsed = Date.now();
  deps.save("settings");
  return { reply: `${sc.learned ? "Kørt som lært genvej (uden AI)" : `Genvej “${sc.title || sc.trigger}” kørt`}: ${done.join(" · ")}`, done: true };
}

const timers = new Map();
function startTimer(cmd, deps) {
  const id = Date.now();
  const end = Date.now() + cmd.ms;
  timers.set(id, end);
  setTimeout(() => {
    timers.delete(id);
    deps.toast?.(`⏰ Timer færdig (${cmd.label})`, 8000);
    deps.speak?.(`Din timer på ${cmd.label} er færdig.`);
    try { if (typeof Notification !== "undefined" && Notification.permission === "granted") new Notification("Timer færdig", { body: cmd.label }); } catch {}
    try { navigator.vibrate?.([300, 150, 300]); } catch {}
  }, cmd.ms);
}
export const activeTimers = () => [...timers.values()].map((end) => Math.max(0, end - Date.now()));
