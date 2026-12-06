// Agent-virksomheden (app-delen, rene funktioner): katalog over poster og de samme signal-regler som serveren,
// så kommandocentralen også viser "hvad kræver handling" uden forbindelse. Serveren er autoritativ, når du er logget ind.

export const AUTONOMY = { suggest: ["Foreslår", "Må kun læse og foreslå – du godkender alt"],
  assist: ["Assisteret", "Klarer interne ting selv; mails/SMS kræver dit ja"],
  auto: ["Autonom", "Sender selv mails/SMS til kendte kontakter (maks. 20/dag). Betalinger kræver altid dig"] };

export const GROUPS = ["Ledelse", "Salg & marketing", "Kunder", "Økonomi", "Drift", "Mennesker", "Jura & compliance", "Teknologi", "Analyse", "Assistent"];

/** Kort katalog (samme nøgler som backend/app/services/company.py). */
export const DEPARTMENTS = [
  ["direktor", "Direktør", "👔", "Ledelse", "Overblik, prioriteter og uddelegering"],
  ["strategi", "Forretningsudvikler", "🧭", "Ledelse", "Nye indtægter, priser og samarbejder"],
  ["salg", "Salgschef", "💼", "Salg & marketing", "Leads, tilbud og opfølgning"],
  ["marketing", "Marketingchef", "📣", "Salg & marketing", "SEO, Google og kampagner"],
  ["pr", "PR & sociale medier", "✨", "Salg & marketing", "Opslag, nyheder og cases"],
  ["kundeservice", "Kundeservice", "🎧", "Kunder", "Svarer kunder hurtigt og venligt"],
  ["bogholder", "Bogholder", "📒", "Økonomi", "Fakturaer, rykkere og regninger"],
  ["cfo", "Økonomichef", "📊", "Økonomi", "Likviditet, budget og DB"],
  ["drift", "Driftsleder", "🧽", "Drift", "Ugeplan, besøg og ruter"],
  ["indkob", "Indkøb & lager", "📦", "Drift", "Leverandører og indkøbslister"],
  ["projekt", "Projektleder", "🗂️", "Drift", "Deadlines og opgaver"],
  ["kvalitet", "Kvalitet & arbejdsmiljø", "✅", "Drift", "Tjeklister, APV og kemi"],
  ["hr", "HR & rekruttering", "🤝", "Mennesker", "Ansættelse, kontrakter og trivsel"],
  ["lon", "Løn & personale", "💳", "Mennesker", "Løn, timer og feriepenge"],
  ["jura", "Jura & kontrakter", "⚖️", "Jura & compliance", "Kontrakter, GDPR og forsikring"],
  ["it", "IT & sikkerhed", "🛡️", "Teknologi", "Systemer, backup og hjemmeside"],
  ["udvikler", "Web & udvikling", "💻", "Teknologi", "Hjemmeside og små værktøjer"],
  ["data", "Data & analyse", "📈", "Analyse", "Nøgletal og grafer"],
  ["research", "Research & marked", "🔎", "Analyse", "Undersøgelser med kilder"],
  ["ejendom", "Ejendomme & investering", "🏠", "Analyse", "Købscases og områder"],
  ["sekretaer", "Personlig sekretær", "🗓️", "Assistent", "Mail, e-Boks, SMS, kalender, regninger"],
].map(([key, name, icon, group, desc]) => ({ key, name, icon, group, desc }));
export const BY_KEY = Object.fromEntries(DEPARTMENTS.map((d) => [d.key, d]));

/** Streg-ikon og farvetone pr. post (tonen følger afdelingen), så agenterne ikke vises som emojis. */
const DEPT_IC = { direktor: "briefcase", strategi: "compass", salg: "tag", marketing: "megaphone", pr: "spark", kundeservice: "headset", bogholder: "book",
  cfo: "chart", drift: "calendar", indkob: "box", projekt: "layers", kvalitet: "check", hr: "people", lon: "card", jura: "scale", it: "shield",
  udvikler: "code", data: "trend", research: "search", ejendom: "home", sekretaer: "file" };
const GROUP_TONE = { "Ledelse": 0, "Salg & marketing": 1, "Kunder": 2, "Økonomi": 3, "Drift": 4, "Mennesker": 5, "Jura & compliance": 0, "Teknologi": 2, "Analyse": 1, "Assistent": 3 };
export function deptLook(key) { return { icon: DEPT_IC[key] || "bot", tone: GROUP_TONE[BY_KEY[key]?.group] ?? 0 }; }
/** Forbogstaver til et firma- eller idé-mærke: "Success Cleaning ApS" → "SC". */
export function monogram(name) {
  const w = String(name || "").replace(/\b(aps|a\/s|ivs|i\/s|k\/s)\b\.?/gi, "").trim().split(/[\s\-&]+/).filter(Boolean);
  return ((w[0]?.[0] || "") + (w[1]?.[0] || w[0]?.[1] || "")).toUpperCase() || "?";
}

const day = (s) => (/^\d{4}-\d{2}-\d{2}/.test(String(s || "")) ? String(s).slice(0, 10) : null);
const addDays = (iso, n) => new Date(Date.parse(iso + "T00:00:00Z") + n * 864e5).toISOString().slice(0, 10);
const amount = (inv) => (inv.linjer || []).reduce((s, l) => s + (+l.antal || 0) * (+l.pris || 0), 0) * 1.25;
const kr = (n) => Math.round(n).toLocaleString("da-DK") + " kr.";

/** Samme regler som serveren (signals()). state: appens tilstand. Ren funktion. */
export function localSignals(state, now = new Date(), fristDays = 8) {
  const today = now.toISOString().slice(0, 10), out = [];
  const add = (kind, dept, title, detail = "", severity = "info", count = 1) => out.push({ kind, dept, title, detail, severity, count, key: kind });
  const b = state.business || {}, inv = b.invoices || [], cust = Object.fromEntries((b.customers || []).map((c) => [c.id, c]));
  const name = (id) => cust[id]?.navn || "ukendt kunde";
  const overdue = inv.filter((i) => i.status === "sendt" && addDays(day(i.dato) || today, fristDays) < today);
  if (overdue.length) add("invoice_overdue", "bogholder", `${overdue.length} faktura(er) er over forfald (${kr(overdue.reduce((s, i) => s + amount(i), 0))})`, overdue.slice(0, 5).map((i) => `#${i.nr} ${name(i.kunde)}`).join(", "), "high", overdue.length);
  const drafts = inv.filter((i) => i.status === "kladde" && (day(i.dato) || today) <= addDays(today, -3));
  if (drafts.length) add("invoice_draft_old", "bogholder", `${drafts.length} fakturakladde(r) er ikke sendt`, drafts.slice(0, 6).map((i) => `#${i.nr}`).join(", "), "medium", drafts.length);
  const jobs = b.jobs || [];
  const done = jobs.filter((j) => j.status === "udført");
  if (done.length) add("jobs_uninvoiced", "bogholder", `${done.length} udført(e) opgave(r) er ikke faktureret`, [...new Set(done.map((j) => name(j.kunde)))].slice(0, 5).join(", "), "medium", done.length);
  const week = jobs.filter((j) => j.status === "planlagt" && !j.medarbejder && day(j.dato) && day(j.dato) >= today && day(j.dato) <= addDays(today, 7));
  if (week.length) add("jobs_unassigned", "drift", `${week.length} besøg de næste 7 dage mangler medarbejder`, week.slice(0, 5).map((j) => `${j.dato} ${name(j.kunde)}`).join(", "), "high", week.length);
  const late = (state.tasks || []).filter((t) => !t.done && t.due && new Date(t.due) < now);
  if (late.length) add("tasks_overdue", "projekt", `${late.length} opgave(r) er over tid`, late.slice(0, 5).map((t) => String(t.title).slice(0, 40)).join(", "), "medium", late.length);
  const bills = (state.bills || []).filter((x) => x.status !== "betalt" && day(x.forfald) && x.forfald <= addDays(today, 3));
  if (bills.length) {
    const lateB = bills.filter((x) => x.forfald < today);
    add("bill_due", "bogholder", `${bills.length} regning(er) forfalder snart (${kr(bills.reduce((s, x) => s + (+x.beloeb || 0), 0))})${lateB.length ? ` – ${lateB.length} er over forfald` : ""}`,
      bills.slice(0, 5).map((x) => `${x.kreditor} ${x.forfald}`).join(", "), lateB.length ? "high" : "medium", bills.length);
  }
  const noMail = (b.customers || []).filter((c) => !c.email);
  if (noMail.length) add("customer_missing_email", "kundeservice", `${noMail.length} kunde(r) mangler e-mail til fakturaer`, noMail.slice(0, 5).map((c) => c.navn).join(", "), "low", noMail.length);
  const noWage = (b.employees || []).filter((e) => !e.timeloen);
  if (noWage.length) add("employee_missing_wage", "hr", `${noWage.length} medarbejder(e) mangler timeløn`, noWage.slice(0, 5).map((e) => e.navn).join(", "), "low", noWage.length);
  const order = { high: 0, medium: 1, low: 2, info: 3 };
  return out.sort((x, y) => order[x.severity] - order[y.severity]);
}

/** Grupperer agenter efter afdelingsgruppe i katalogets rækkefølge; ukendte under "Egne". Ren funktion. */
export function groupAgents(agents = []) {
  const groups = new Map([...GROUPS, "Egne"].map((g) => [g, []]));
  for (const a of agents) (groups.get(a.group || BY_KEY[a.department]?.group || "Egne") || groups.get("Egne")).push(a);
  return [...groups].filter(([, xs]) => xs.length).map(([group, items]) => ({ group, items }));
}

/** Tekst til en agents seneste aktivitet. Ren funktion. */
export function lastLine(a) {
  if (!a.last) return a.proactive === false ? "Vågner kun ved tjek-ind" : "Klar – vågner selv når der sker noget";
  const st = { queued: "I kø", running: "Arbejder", waiting_approval: "Venter på dig", succeeded: "Færdig", failed: "Fejlede", review_failed: "QA fandt fejl", cancelled: "Annulleret", timed_out: "Tiden løb ud", reviewing: "Kvalitetstjek", retrying: "Prøver igen" }[a.last.status] || a.last.status;
  return `${st}: ${String(a.last.result || a.last.goal || "").replace(/\s+/g, " ").slice(0, 120)}`;
}

/** Hvilke poster bør besættes først (ud fra signaler) blandt de ledige. Ren funktion. */
export function suggestHires(vacant = [], signals = []) {
  const want = new Set(signals.map((s) => s.dept));
  return [...vacant].sort((a, b) => (want.has(b.key) ? 1 : 0) - (want.has(a.key) ? 1 : 0) || (a.key === "direktor" ? -1 : 0));
}

/** Søjlegraf (SVG) over opgaver pr. dag – færdige i fuld farve, resten dæmpet. Ren funktion. */
export function sparkBars(history = [], w = 600, h = 70) {
  if (!history.length) return "";
  const max = Math.max(1, ...history.map((d) => d.jobs || 0)), bw = w / history.length;
  const bar = (d, i) => {
    const all = Math.round(((d.jobs || 0) / max) * (h - 14)), done = Math.round(((d.done || 0) / max) * (h - 14));
    const x = (i * bw + 2).toFixed(1), wd = Math.max(2, bw - 4).toFixed(1);
    return `<g><title>${d.date}: ${d.jobs || 0} opgaver, ${d.done || 0} færdige</title>`
      + `<rect x="${x}" y="${h - 12 - all}" width="${wd}" height="${Math.max(all, 1)}" rx="2" class="sb-all"/>`
      + `<rect x="${x}" y="${h - 12 - done}" width="${wd}" height="${done}" rx="2" class="sb-done"/></g>`;
  };
  const label = (i) => `<text x="${(i * bw + bw / 2).toFixed(1)}" y="${h - 1}" text-anchor="middle" class="sb-lbl">${history[i].date.slice(8)}</text>`;
  return `<svg class="sparkbars" viewBox="0 0 ${w} ${h}" role="img" aria-label="Opgaver de sidste ${history.length} dage">${history.map(bar).join("")}${[0, Math.floor(history.length / 2), history.length - 1].map(label).join("")}</svg>`;
}

/** Kort, menneskelig tekst for et trin i et agent-job. Ren funktion. */
export function stepText(s) {
  if (s.kind === "plan") return `Plan: ${(s.plan || []).join(" → ")}`;
  if (s.kind === "steer") return `Du styrede: ${s.note || ""}`;
  const names = { team_ask: "Spurgte kolleger", team_delegate: "Uddelegerede", board_post: "Skrev på tavlen", board_read: "Læste tavlen",
    business_overview: "Hentede tal fra Firma", signals_list: "Tjekkede signaler", bills_list: "Så regninger", bill_add: "Lagde regning ind",
    mail_inbox: "Læste indbakke", mail_read: "Læste mail", mail_send: "Sendte mail", sms_read: "Læste SMS", sms_send: "Sendte SMS",
    eboks_list: "Tjekkede e-Boks", web_search: "Søgte på nettet", fetch_url: "Læste side", task_create: "Oprettede opgave", task_list: "Så opgaver",
    calendar_list: "Så kalender", calendar_create: "Lavede aftale", document_create: "Skrev dokument", notify_user: "Gav dig besked",
    company_status: "Så firmaet", memory_search: "Søgte i hukommelsen", current_time: "Tjekkede tiden",
    mail_draft: "Skrev udkast til mail", mail_search: "Søgte i mails", sms_draft: "Skrev udkast til SMS", note_create: "Skrev en note", contact_search: "Slog kontakt op",
    invoice_create: "Lavede faktura", invoice_list: "Så fakturaer", customer_list: "Så kunder", document_read: "Læste dokument", web_fetch: "Læste side", remember: "Huskede det" };
  const human = (t) => { const x = String(t || "Arbejdede").replace(/_/g, " "); return x.charAt(0).toUpperCase() + x.slice(1); };
  const who = s.tool === "team_ask" ? (s.args?.spørgsmål || []).map((q) => q.agent).join(", ") : s.tool === "team_delegate" ? s.args?.agent : "";
  return `${names[s.tool] || human(s.tool)}${who ? `: ${who}` : ""}${s.approval ? " – venter på dit ja" : s.ok === false ? " – fejlede" : ""}`;
}

/** Næste tidspunkt et cron-udtryk (min time dag måned ugedag) rammer efter `from` (lokal tid). Ren funktion. */
export function nextRun(expr, from = new Date()) {
  const p = String(expr || "").trim().split(/\s+/);
  if (p.length !== 5) return null;
  const field = (s, lo, hi) => {
    const set = new Set();
    for (const part of s.split(",")) {
      const [range, step] = part.split("/"); const st = +step || 1;
      let [a, b] = range === "*" ? [lo, hi] : range.split("-").map(Number); if (b === undefined) b = step ? hi : a;
      if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
      for (let x = a; x <= b; x += st) set.add(x === 7 && hi === 6 ? 0 : x);
    }
    return set;
  };
  const [mi, ho, dm, mo, dw] = [field(p[0], 0, 59), field(p[1], 0, 23), field(p[2], 1, 31), field(p[3], 1, 12), field(p[4], 0, 6)];
  if (![mi, ho, dm, mo, dw].every(Boolean)) return null;
  const d = new Date(from.getTime()); d.setSeconds(0, 0); d.setMinutes(d.getMinutes() + 1);
  for (let i = 0; i < 60 * 24 * 32; i++) {
    if (mo.has(d.getMonth() + 1) && dm.has(d.getDate()) && dw.has(d.getDay()) && ho.has(d.getHours()) && mi.has(d.getMinutes())) return d;
    d.setMinutes(d.getMinutes() + 1);
  }
  return null;
}

/** De næste n tjek-ind på tværs af agenterne. Ren funktion. */
export function upcoming(agents = [], from = new Date(), n = 4) {
  return agents.map((a) => ({ a, at: a.heartbeat ? nextRun(a.heartbeat, from) : null })).filter((x) => x.at)
    .sort((x, y) => x.at - y.at).slice(0, n);
}

/** Én menneskelig statussætning til toppen af Agent-HQ. Ren funktion. */
export function statusLine(d, hour = new Date().getHours()) {
  const hi = hour < 10 ? "Godmorgen" : hour < 18 ? "Hej" : "Godaften";
  const k = d.kpi || {}, parts = [];
  if (k.waiting) parts.push(k.waiting === 1 ? "1 ting venter på dit ja" : `${k.waiting} ting venter på dit ja`);
  if (k.busy) parts.push(k.busy === 1 ? "1 agent arbejder lige nu" : `${k.busy} agenter arbejder lige nu`);
  const done = (d.history || []).at(-1)?.done || 0;
  if (done) parts.push(`${done} opgave${done > 1 ? "r" : ""} er klaret i dag`);
  if (!parts.length) parts.push((d.signals || []).length ? `Jarvis har fundet ${(d.signals || []).length} ting, der bør tages hånd om` : "Alt er roligt");
  return `${hi}. ${parts.join(", ").replace(/, ([^,]*)$/, " og $1")}.`;
}

/** Forslag til kommandofeltet ud fra hvad der sker i firmaet. Ren funktion. */
export function suggestions(d) {
  const kinds = new Set((d.signals || []).map((s) => s.kind));
  const out = ["Hold morgenmøde og fordel dagens opgaver"];
  if (kinds.has("invoice_overdue")) out.push("Følg op på ubetalte fakturaer");
  if (kinds.has("jobs_unassigned")) out.push("Find medarbejdere til ugens besøg uden nogen");
  if (kinds.has("bill_due")) out.push("Gør regningerne klar til betaling");
  out.push("Planlæg næste uge", "Find 5 nye kunder i nærheden", "Hvordan går økonomien denne måned?");
  return [...new Set(out)].slice(0, 5);
}
