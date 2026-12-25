// Bots (rene funktioner, ingen DOM): agenterne som navngivne medarbejdere i en liste – hver med sin egen samtale, status,
// rutiner og hukommelse. Listen er indgangen; samtalen er måden man arbejder med en bot på. Bygger på det, der findes:
// server-agenter (assistant, research …), dine egne agenter (/api/custom-agents) og opgave-motoren (/api/jobs).

/** De faste bots, alle har. [nøgle, navn, titel, agenttype, beskrivelse, ikon] */
export const BUILTIN = [
  ["assistant", "Jarvis", "Stabschef", "assistant", "Kan det hele: nettet, mail, kalender, dokumenter – og fordeler arbejde til de andre bots", "brain"],
  ["research", "Research", "Researcher", "research", "Undersøger grundigt og svarer med kilder", "search"],
  ["developer", "Kode", "Udvikler", "developer", "Skriver, forklarer og retter kode", "code"],
  ["browser", "Browser", "Arbejder på hjemmesider", "browser", "Åbner sider, læser og klikker sig frem for dig", "globe"],
];

/** Rolle ud fra navnet: skriv "Mail-bot" eller "Salg", og botten ved, hvad den skal. Første regel, der passer, vinder. */
const ROLES = [
  [/mail|indbakke|inbox|post|sekretær|kalender|aftale/i, "secretary", "Personlig sekretær", "Holder styr på indbakke, kalender og regninger. Skriver udkast til svar – sender aldrig uden dit ja.",
    ["Hvad er vigtigt i min indbakke i dag?", "Skriv udkast til svar på de mails, der venter", "Hvad har jeg i kalenderen denne uge?"]],
  [/research|undersøg|analyse|marked|konkurrent/i, "research", "Researcher", "Undersøger grundigt: søger flere steder, læser kilderne og svarer med konklusion og links.",
    ["Find mine største konkurrenter og deres priser", "Hvad er nyt i min branche denne uge?", "Sammenlign de tre bedste løsninger på …"]],
  [/kode|udvikl|dev|program|script|bug/i, "developer", "Udvikler", "Skriver komplet, kørbar kode, forklarer den kort og finder årsagen før den retter fejl.",
    ["Forklar denne fejl og ret den", "Lav et script der …", "Gennemgå koden og foreslå forbedringer"]],
  [/salg|sælg|lead|kunde ?emne|outreach|linkedin|tilbud/i, "sales", "Sælger", "Finder kundeemner, skriver tilbud og følger op. Udkast venter på dit ja, før noget sendes.",
    ["Find 10 mulige kunder i mit område", "Skriv et tilbud til …", "Hvem skal jeg følge op på i denne uge?"]],
  [/bogholder|faktura|regnskab|moms|rykker|økonomi|budget/i, "bookkeeping", "Bogholder", "Holder øje med fakturaer, rykkere og regninger – uden at flytte penge.",
    ["Hvilke fakturaer er ikke betalt?", "Skriv venlige rykkere på dem over forfald", "Hvad forfalder de næste 14 dage?"]],
  [/marketing|seo|social|opslag|indhold|kampagne|annonce|nyhedsbrev/i, "marketing", "Marketing", "Planlægger og skriver indhold, SEO og kampagner med din tone.",
    ["Lav en indholdsplan for næste måned", "Skriv tre opslag om …", "Tjek min hjemmeside for SEO-fejl"]],
  [/support|kundeservice|service|klage|henvendelse/i, "support", "Kundeservice", "Svarer kunder venligt og hurtigt. Udkast venter på dit ja.",
    ["Skriv svar på de kundemails, der venter", "Lav standardsvar til de mest stillede spørgsmål"]],
  [/jura|kontrakt|aftale|gdpr|lov|advokat/i, "legal", "Jura", "Gennemgår kontrakter og vilkår og forklarer dine rettigheder med henvisning til loven.",
    ["Gennemgå denne kontrakt før jeg skriver under", "Hvad siger loven om …?"]],
  [/plan|morgen|dag|uge|opgave|deadline|projektleder/i, "planning", "Planlægger", "Laver dags- og ugeplaner ud fra kalender, opgaver og frister.",
    ["Planlæg min uge", "Hvad skal jeg nå i dag?", "Del dette projekt op i trin med frister"]],
  [/billed|foto|skærmbillede|scan|vision/i, "vision", "Billed-agent", "Ser på fotos, skærmbilleder og scannede dokumenter og fortæller, hvad der er på dem.",
    ["Hvad viser dette billede? (indsæt linket)", "Læs teksten på dette scannede brev"]],
  [/tænk|logik|strategi|beslut|problem|regn/i, "reasoning", "Tænker", "Løser svære problemer trin for trin, afvejer løsninger og tjekker sit eget resultat.",
    ["Hjælp mig med at vælge mellem to muligheder", "Regn på om det kan betale sig at …"]],
  [/web|browser|hjemmeside|side|klik|bestil|book/i, "browser", "Web-agent", "Arbejder på hjemmesider for dig. Køb og bestillinger venter på dit ja.",
    ["Find den billigste pris på …", "Tjek om der er ledige tider hos …"]],
  [/dokument|rapport|skriv|tekst|referat|notat/i, "document", "Skribent", "Læser, opsummerer og skriver dokumenter.",
    ["Opsummér dette dokument", "Skriv et referat ud fra mine noter"]],
  [/drift|vagt|rute|medarbejder|besøg|rengøring/i, "operations", "Driftsleder", "Planlægger besøg, vagter og ruter og holder øje med kvaliteten.",
    ["Planlæg næste uges besøg", "Hvem mangler vagter?"]],
];
const DEFAULT_ROLE = ["assistant", "Assistent", "En alsidig bot med alle værktøjer. Fortæl den i chatten, hvad den skal tage sig af.",
  ["Hvad kan du hjælpe mig med?", "Giv mig et overblik over i dag"]];

export function inferRole(name) {
  const n = String(name || "").trim();
  const r = ROLES.find(([re]) => re.test(n));
  const [base, title, desc, starters] = r ? r.slice(1) : DEFAULT_ROLE;
  return { base_agent: base, title, desc, starters, matched: !!r,
    instructions: n ? `Du er ${n}, brugerens ${title.toLowerCase()}. ${desc} Vær konkret, og spørg kun, når du ikke kan komme videre uden et svar.` : "" };
}

/** Færdige bots, man kan tilføje med ét tryk. [navn, rolle-ord (til inferRole), første opgave] */
export const TEMPLATES = [
  ["Mail-bot", "mail", "Gennemgå min indbakke og fortæl mig, hvad der er vigtigt"],
  ["Salgsbot", "salg", "Find 10 mulige kunder og skriv et kort oplæg til hver"],
  ["Bogholder", "bogholder", "Hvilke fakturaer er ikke betalt endnu?"],
  ["Marketingbot", "marketing", "Lav en indholdsplan for de næste fire uger"],
  ["Morgenplan", "morgenplan", "Giv mig et overblik over dagen"],
  ["Billed-bot", "billede", "Hvad kan du se på et billede, jeg sender et link til?"],
];

/** Payload til POST /api/custom-agents. Kaster ved tomt navn. */
export function newBotPayload(name, extra = "") {
  const n = String(name || "").trim().slice(0, 60);
  if (n.length < 2) throw new Error("Giv botten et navn – fx “Mail-bot” eller “Salg”");
  const r = inferRole(n);
  const more = String(extra || "").trim();
  return { name: n, base_agent: r.base_agent, role: r.title, goal: r.desc, autonomy: "assist", proactive: false,
    instructions: (r.instructions + (more ? `\n\nSådan vil brugeren have det gjort:\n- ${more}` : "")).slice(0, 6000) };
}

/** "Lær den noget": læg en regel til bottens instrukser (nyeste nederst, dubletter fjernes, højst 6000 tegn). */
export function teach(instructions, lesson) {
  const l = String(lesson || "").replace(/\s+/g, " ").trim();
  if (l.length < 4) throw new Error("Skriv hvad botten skal huske");
  const HEAD = "Sådan vil brugeren have det gjort:";
  const text = String(instructions || "").trim();
  const [base, rules = ""] = text.includes(HEAD) ? text.split(HEAD) : [text, ""];
  const list = rules.split("\n").map((x) => x.replace(/^[-•]\s*/, "").trim()).filter(Boolean).filter((x) => x.toLowerCase() !== l.toLowerCase());
  list.push(l);
  let out = `${base.trim()}\n\n${HEAD}\n${list.map((x) => `- ${x}`).join("\n")}`.trim();
  while (out.length > 6000 && list.length > 1) { list.shift(); out = `${base.trim()}\n\n${HEAD}\n${list.map((x) => `- ${x}`).join("\n")}`.trim(); }
  return out.slice(0, 6000);
}
export function lessons(instructions) {
  const HEAD = "Sådan vil brugeren have det gjort:";
  const t = String(instructions || "");
  return t.includes(HEAD) ? t.split(HEAD)[1].split("\n").map((x) => x.replace(/^[-•]\s*/, "").trim()).filter(Boolean) : [];
}

/** Udseende ud fra navnet: altid det samme for samme navn. hue 0–359, form 0–3, øjne 0–2. */
export function avatarOf(name) {
  let h = 2166136261;
  for (const ch of String(name || "?")) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619) >>> 0; }
  return { hue: h % 360, shape: (h >>> 9) % 4, eyes: (h >>> 13) % 3 };
}

const OPEN = new Set(["queued", "running", "retrying", "reviewing", "waiting_steps"]);
const BAD = new Set(["failed", "timed_out", "review_failed"]);
/** Bottens tilstand: idle · thinking (i kø/lægger plan) · working · waiting (dit ja) · blocked (fejl) · done (lige blevet færdig). */
export function statusOf({ job = null, turn = null, now = Date.now() } = {}) {
  const st = job?.status || (turn && !turn.terminal ? turn.status : "");
  if (st === "waiting_approval") return "waiting";
  if (st === "paused") return "waiting";
  if (st === "queued") return "thinking";
  if (OPEN.has(st)) return (job?.steps || (turn?.steps || []).length) ? "working" : "thinking";
  if (turn?.terminal && BAD.has(turn.status)) return "blocked";
  if (turn?.terminal && turn.status === "succeeded" && now - (turn.at || 0) < 10 * 60 * 1000) return "done";
  return "idle";
}
export const STATUS_TEXT = { idle: "Klar", thinking: "Tænker", working: "Arbejder", waiting: "Venter på dig", blocked: "Kunne ikke komme videre", done: "Færdig" };

const one = (s, n = 90) => { s = String(s || "").replace(/[*#`>|]/g, "").replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n - 1) + "…" : s; };
/** Linjen under navnet: det seneste, botten har lavet eller er i gang med. */
export function previewOf({ job = null, turn = null, status = "idle", desc = "" } = {}) {
  if (status === "waiting") return "Venter på dit ja";
  if (job && (status === "working" || status === "thinking")) return one(job.tool ? `${job.goal} · ${job.tool}` : job.goal);
  if (turn?.result) return one(turn.result);
  if (turn?.error) return one(turn.error);
  if (turn && !turn.terminal) return "Arbejder…";
  return one(desc);
}

/** "nu" · "12 min" · "3 t" · "2 d" */
export function ago(at, now = Date.now()) {
  if (!at) return "";
  const s = Math.max(0, (now - at) / 1000);
  return s < 60 ? "nu" : s < 3600 ? `${Math.round(s / 60)} min` : s < 86400 ? `${Math.round(s / 3600)} t` : `${Math.round(s / 86400)} d`;
}

export const botKey = (b) => (b.kind === "custom" ? `c${b.id}` : b.kind === "group" ? `g${b.id}` : b.id);
export const scopeKey = (key) => `bot:${key}`;

/** Alle bots som én liste. agents = /api/company.agents (eller /api/custom-agents). groups = state.settings.botGroups. */
export function allBots(agents = [], groups = []) {
  const built = BUILTIN.map(([id, name, title, agent, desc, icon]) => ({ kind: "builtin", id, key: id, name, title, agent, desc, icon, pick: agent }));
  const mine = (agents || []).map((a) => ({ kind: "custom", id: a.id, key: `c${a.id}`, name: a.name, title: a.role || inferRole(a.name).title, agent: a.base_agent,
    desc: a.goal || inferRole(a.name).desc, department: a.department || "", pick: `c${a.id}`, instructions: a.instructions || "", serverState: a.state || "" }));
  const grp = (groups || []).map((g) => ({ kind: "group", id: g.id, key: `g${g.id}`, name: g.name, title: `Gruppe · ${g.members.length} bots`, members: g.members, desc: "Flere bots arbejder sammen i én samtale" }));
  return [...built, ...mine, ...grp];
}

/** Rækker til listen: hver bot med status, seneste linje og tid. threads = alle tråde (agent-chat), live = /api/jobs/live. */
export function rosterRows(bots, { threads = [], live = null, now = Date.now() } = {}) {
  const active = live?.active || [];
  const rows = bots.map((b) => {
    const mine = threads.filter((t) => (t.scope || "assistant") === scopeKey(b.key)).sort((x, y) => (y.at || 0) - (x.at || 0));
    const turn = [...(mine[0]?.turns || [])].reverse().find((t) => t.role === "agent") || null;
    const job = b.kind === "custom" ? active.find((j) => j.custom_agent_id === b.id)
      : b.kind === "builtin" ? (turn && !turn.terminal ? active.find((j) => j.id === turn.jobId) : null) || null : null;
    let status = statusOf({ job, turn, now });
    if (status === "idle" && b.serverState === "waiting") status = "waiting";
    if (status === "idle" && b.serverState === "busy") status = "working";
    const at = Math.max(mine[0]?.at || 0, job?.started_at ? Date.parse(job.started_at) || 0 : 0);
    return { ...b, status, preview: previewOf({ job, turn, status, desc: b.desc }), at, time: ago(at, now), threads: mine.length };
  });
  const rank = { waiting: 0, blocked: 1, working: 2, thinking: 2, done: 3, idle: 4 };
  const order = (r) => (r.kind === "builtin" && r.id === "assistant" && rank[r.status] === 4 ? -1 : rank[r.status]);
  return rows.sort((a, b) => order(a) - order(b) || b.at - a.at || 0);
}

/** Sektioner i listen: Dine bots (faste + egne) · Grupper · Firmaet (agenter ansat til en post i firmaet). */
export function sections(rows) {
  const firm = rows.filter((r) => r.kind === "custom" && r.department);
  const groups = rows.filter((r) => r.kind === "group");
  const mine = rows.filter((r) => r.kind === "builtin" || (r.kind === "custom" && !r.department));
  return [["Dine agenter", mine], ["Grupper", groups], ["Firmaet", firm]].filter(([, list]) => list.length);
}

export const MAX_GROUP = 6;
/** Ny gruppe. members = bot-nøgler (2–6). */
export function makeGroup(name, members, now = Date.now()) {
  const n = String(name || "").trim().slice(0, 60);
  const m = [...new Set(members || [])].filter((k) => !String(k).startsWith("g"));
  if (n.length < 2) throw new Error("Giv gruppen et navn");
  if (m.length < 2) throw new Error("Vælg mindst to bots");
  if (m.length > MAX_GROUP) throw new Error(`Højst ${MAX_GROUP} bots i en gruppe`);
  return { id: now.toString(36), name: n, members: m };
}

/** Hvem leder gruppen: Direktøren, hvis den er med; ellers første egne bot; ellers Jarvis. → pick-værdi til chatten. */
export function coordinatorOf(group, bots) {
  const mem = (group.members || []).map((k) => bots.find((b) => b.key === k)).filter(Boolean);
  return (mem.find((b) => b.department === "direktor") || mem.find((b) => b.kind === "custom") || mem.find((b) => b.id === "assistant") || mem[0] || { pick: "assistant" }).pick;
}

/** Det, der gives til samtalen (mountAgentChat): hvem der svarer, hvad der står i den tomme samtale, og konteksten. */
export function botScope(bot, bots = []) {
  const key = scopeKey(bot.key);
  if (bot.kind === "group") {
    const mem = (bot.members || []).map((k) => bots.find((b) => b.key === k)).filter(Boolean);
    const who = mem.map((b) => `${b.name} (${b.title})`).join(", ");
    const pick = coordinatorOf(bot, bots);
    return { key, kind: "mode", title: bot.name, defaultPick: pick, picks: [[pick, "Gruppen", "", `Koordineres af ${mem.find((b) => b.pick === pick)?.name || "Jarvis"}`]],
      context: `Dette er gruppechatten "${bot.name}". Deltagere: ${who}. Du koordinerer: del opgaven op, spørg de relevante deltagere med team_ask (flere ad gangen), `
        + "giv videre med team_delegate, når en anden skal eje opgaven, og saml ét svar til brugeren med hvem der gjorde hvad. Spørg kun brugeren, når en beslutning kræver hans vurdering.",
      emptyTitle: `Hvad skal ${bot.name} klare?`, emptyText: `${who}. Skriv opgaven én gang – de fordeler den selv og samler svaret.`, placeholder: `Skriv til ${bot.name}…`,
      starters: [["Giv mig en status fra jer alle", "Hver bot svarer kort på sit område", "people"], ["Læg en plan for ugen, og fordel opgaverne mellem jer", "", "calendar"]] };
  }
  const r = inferRole(bot.kind === "builtin" ? bot.title + " " + bot.id : bot.name + " " + bot.title);
  return { key, kind: "mode", title: bot.name, defaultPick: bot.pick, picks: [[bot.pick, bot.name, "", bot.desc]],
    context: bot.kind === "builtin" && bot.id === "assistant"
      ? "Du er brugerens stabschef. Løs opgaven selv, når du kan; brug de andre agenter (team_ask/team_delegate), når deres område passer bedre. Kom kun tilbage med spørgsmål, der kræver brugerens vurdering."
      : "",
    emptyTitle: `Hvad skal ${bot.name} klare?`, emptyText: bot.desc, placeholder: `Skriv til ${bot.name}…`,
    starters: (bot.kind === "builtin" && bot.id === "assistant"
      ? ["Hvad skal jeg tage mig af i dag?", "Planlæg min uge ud fra kalenderen og mine opgaver", "Hvilke fakturaer er ikke betalt endnu?"]
      : r.starters).slice(0, 4).map((q) => [q, "", bot.icon || "spark"]) };
}

/** Finder en tidsplan i en besked: "hver morgen", "hver mandag kl. 8", "hverdage kl. 7.30", "hver time". → {freq,time,weekday} | null */
export function routineFrom(text) {
  const t = String(text || "").toLowerCase();
  const days = ["søndag", "mandag", "tirsdag", "onsdag", "torsdag", "fredag", "lørdag"];
  const m = t.match(/kl\.?\s*(\d{1,2})(?:[.:](\d{2}))?/);
  const time = m ? `${String(Math.min(23, +m[1])).padStart(2, "0")}:${m[2] || "00"}` : /aften/.test(t) ? "18:00" : /eftermiddag/.test(t) ? "14:00" : "07:00";
  const wd = days.findIndex((d) => new RegExp(`hver ${d}|om ${d}en|${d}e\\b`).test(t));
  if (wd >= 0) return { freq: "weekly", time, weekday: wd };
  if (/hver time|en gang i timen/.test(t)) return { freq: "hourly", time, weekday: 1 };
  if (/hverdag|mandag til fredag|man-fre/.test(t)) return { freq: "weekdays", time, weekday: 1 };
  if (/hver (dag|morgen|aften|eftermiddag)|dagligt|daglig/.test(t)) return { freq: "daily", time, weekday: 1 };
  if (/hver uge|ugentlig/.test(t)) return { freq: "weekly", time, weekday: 1 };
  return null;
}

/** Rutiner, der hører til en bot (fra /api/automations). */
export function routinesFor(bot, items = []) {
  return (items || []).filter((a) => a.kind === "agent_job" && (bot.kind === "custom" ? a.config?.custom_agent_id === bot.id : bot.kind === "builtin" && !a.config?.custom_agent_id && (a.config?.agent || "assistant") === bot.agent));
}
