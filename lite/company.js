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
