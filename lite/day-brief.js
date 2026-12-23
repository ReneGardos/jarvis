// Dagens overblik til talefunktionen: alt hvad du skal forholde dig til i dag – besøg, huller i planen, opgaver,
// fakturaer, regninger og agenter der venter på dig. Bygget KUN af rigtige data (ingen AI, intet gættes), så det er
// øjeblikkeligt og kan ikke finde på noget. speech er skrevet til at blive læst højt; items vises på skærmen.
import { iso, addDays } from "./clean-ops.js";

const WEEKDAY = ["søndag", "mandag", "tirsdag", "onsdag", "torsdag", "fredag", "lørdag"];
const MONTH = ["januar", "februar", "marts", "april", "maj", "juni", "juli", "august", "september", "oktober", "november", "december"];
const day = (s) => (/^\d{4}-\d{2}-\d{2}/.test(String(s || "")) ? String(s).slice(0, 10) : null);
const invTotal = (i) => (i.linjer || []).reduce((s, l) => s + (+l.antal || 0) * (+l.pris || 0), 0) * 1.25;
/** Beløb som det siges: "2.500 kroner". */
export const kroner = (n) => `${Math.round(+n || 0).toLocaleString("da-DK")} kroner`;
const tal = (n, en, flere) => `${n} ${n === 1 ? en : flere}`;
/** "kl. 8.30" ud fra "08:30". */
const kl = (t) => { const m = /^(\d{1,2})[:.](\d{2})/.exec(String(t || "")); return m ? `kl. ${+m[1]}${m[2] === "00" ? "" : "." + m[2]}` : ""; };
const list = (xs) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} og ${xs[xs.length - 1]}`);

/**
 * Ren funktion. s = appens tilstand, now = Date, server = { waiting, active, approvals } fra serveren (valgfri).
 * Returnerer { greeting, items: [{ t: "warn"|"acc"|"ok", txt }], speech, count }.
 */
export function dayBriefing(s, now = new Date(), server = null) {
  const today = iso(now), tomorrow = addDays(today, 1), hour = now.getHours();
  const name = String(s.settings?.profile?.navn || "").split(" ")[0];
  const hej = hour < 10 ? "Godmorgen" : hour < 18 ? "Goddag" : "Godaften";
  const greeting = `${hej}${name ? " " + name : ""}. Det er ${WEEKDAY[now.getDay()]} den ${now.getDate()}. ${MONTH[now.getMonth()]}.`;
  const b = s.business || {}, items = [], said = [];
  const cust = (id) => (b.customers || []).find((c) => c.id === id)?.navn || "";
  const emp = (id) => (b.employees || []).find((e) => e.id === id)?.navn?.split(" ")[0] || "";
  const add = (t, txt, say = txt) => { items.push({ t, txt }); said.push(say); };

  // Besøg og opgaver i kalenderen
  const jobs = (b.jobs || []).filter((j) => j.status !== "aflyst" && j.status !== "faktureret");
  const todayJobs = jobs.filter((j) => j.dato === today && j.status !== "udført").sort((a, c) => String(a.tid || "99").localeCompare(String(c.tid || "99")));
  if (todayJobs.length) {
    const first = todayJobs[0];
    const who = [...new Set(todayJobs.map((j) => emp(j.medarbejder)).filter(Boolean))];
    add("acc", `${tal(todayJobs.length, "besøg", "besøg")} i dag${first.tid ? `, første ${kl(first.tid)}` : ""}`,
      `Du har ${tal(todayJobs.length, "besøg", "besøg")} i dag.${first.tid || cust(first.kunde) ? ` Det første er${first.tid ? " " + kl(first.tid) : ""}${cust(first.kunde) ? " hos " + cust(first.kunde) : ""}.` : ""}${who.length ? ` ${list(who)} er på.` : ""}`);
  }
  const holes = jobs.filter((j) => !j.medarbejder && j.status === "planlagt" && (j.dato === today || j.dato === tomorrow));
  if (holes.length) {
    const nToday = holes.filter((j) => j.dato === today).length;
    add("warn", `${tal(holes.length, "besøg", "besøg")} mangler medarbejder (i dag/i morgen)`,
      `${tal(holes.length, "besøg", "besøg")} mangler en medarbejder${nToday === holes.length ? " i dag" : nToday ? `, heraf ${nToday} i dag` : " i morgen"}: ${list(holes.slice(0, 3).map((j) => cust(j.kunde) || "ukendt kunde"))}.`);
  }
  const done = jobs.filter((j) => j.status === "udført");
  if (done.length) add("warn", `${tal(done.length, "udført opgave", "udførte opgaver")} er ikke faktureret`, `${tal(done.length, "udført opgave", "udførte opgaver")} er ikke faktureret endnu.`);

  // Dine egne opgaver
  const open = (s.tasks || []).filter((t) => !t.done);
  const late = open.filter((t) => t.due && day(t.due) < today), due = open.filter((t) => t.due && day(t.due) === today);
  const titles = (xs) => list(xs.slice(0, 3).map((t) => `"${String(t.title || "").slice(0, 60)}"`));
  if (late.length) add("warn", `${tal(late.length, "opgave", "opgaver")} er over tid`, `${tal(late.length, "opgave", "opgaver")} er over tid: ${titles(late)}${late.length > 3 ? " med flere" : ""}.`);
  if (due.length) add("acc", `${tal(due.length, "opgave", "opgaver")} skal klares i dag`, `I dag skal du nå ${titles(due)}${due.length > 3 ? ` og ${due.length - 3} til` : ""}.`);

  // Penge ind og ud
  const inv = b.invoices || [];
  const overdue = inv.filter((i) => i.status === "sendt" && day(i.dato) && addDays(day(i.dato), 8) < today);
  if (overdue.length) add("warn", `${tal(overdue.length, "faktura", "fakturaer")} over forfald – ${kroner(overdue.reduce((a, i) => a + invTotal(i), 0)).replace(" kroner", " kr.")}`,
    `${tal(overdue.length, "faktura", "fakturaer")} er over forfald, i alt ${kroner(overdue.reduce((a, i) => a + invTotal(i), 0))}. Det er ${list(overdue.slice(0, 3).map((i) => cust(i.kunde) || "#" + i.nr))}.`);
  const drafts = inv.filter((i) => i.status === "kladde");
  if (drafts.length) add("acc", `${tal(drafts.length, "fakturakladde", "fakturakladder")} er ikke sendt`, `${tal(drafts.length, "fakturakladde", "fakturakladder")} venter på at blive sendt.`);
  const bills = (s.bills || []).filter((x) => x.status !== "betalt" && day(x.forfald) && x.forfald <= addDays(today, 3));
  if (bills.length) {
    const lateB = bills.filter((x) => x.forfald < today), todayB = bills.filter((x) => x.forfald === today);
    add(lateB.length || todayB.length ? "warn" : "acc", `${tal(bills.length, "regning", "regninger")} skal betales snart – ${kroner(bills.reduce((a, x) => a + (+x.beloeb || 0), 0)).replace(" kroner", " kr.")}`,
      `${tal(bills.length, "regning", "regninger")} skal betales inden for tre dage, i alt ${kroner(bills.reduce((a, x) => a + (+x.beloeb || 0), 0))}${lateB.length ? `, og ${lateB.length} er allerede over forfald` : todayB.length ? `, heraf ${todayB.length} i dag` : ""}: ${list(bills.slice(0, 3).map((x) => x.kreditor || "ukendt"))}.`);
  }

  // Agenterne på serveren
  if (server?.waiting) add("warn", `${tal(server.waiting, "agent-opgave", "agent-opgaver")} venter på din godkendelse`, `${tal(server.waiting, "agent-opgave", "agent-opgaver")} venter på din godkendelse.`);
  if (server?.active) add("acc", `Agenterne arbejder på ${tal(server.active, "opgave", "opgaver")}`, `Dine agenter arbejder på ${tal(server.active, "opgave", "opgaver")} lige nu.`);

  // I morgen
  const tmr = jobs.filter((j) => j.dato === tomorrow).sort((a, c) => String(a.tid || "99").localeCompare(String(c.tid || "99")));
  if (tmr.length) said.push(`I morgen har du ${tal(tmr.length, "besøg", "besøg")}${tmr[0].tid ? `, det første ${kl(tmr[0].tid)}` : ""}.`);

  const speech = [greeting,
    items.length ? said.join(" ") : "Der er ingen besøg, opgaver eller betalinger, du skal forholde dig til i dag." + (said.length ? " " + said.join(" ") : ""),
    items.length ? "Hvad vil du starte med?" : "Hvad kan jeg hjælpe med?"].join(" ");
  return { greeting, items, speech, count: items.length };
}

/** Kort velkomst, når du allerede har hørt overblikket i dag. Ren funktion. */
export function shortBriefing(brief) {
  const warn = brief.items.filter((i) => i.t === "warn").length;
  if (!brief.count) return "Hej igen. Der er stadig intet, der haster i dag. Jeg lytter.";
  return `Hej igen. Du har stadig ${tal(brief.count, "ting", "ting")} i dag${warn ? `, og ${warn} af dem haster` : ""}. Sig "dagens overblik", hvis du vil høre det hele. Jeg lytter.`;
}

/** Spørger brugeren om dagens overblik? Ren funktion. */
export function wantsBriefing(text) {
  return /^(?:hvad (?:skal|har) jeg (?:i dag|lavet i dag|nået i dag)|(?:giv mig |læs )?(?:dagens|dags)(?: ?overblik| ?plan|briefing)|hvad sker der i dag|overblik(?:ket)?(?: for i dag)?)[\s?.!]*$/i.test(String(text || "").trim());
}

/** Ordliste til talegenkendelsen: navne Jarvis skal kunne stave rigtigt (kunder, medarbejdere, dine agenter). Ren funktion. */
export function sttVocabulary(s) {
  const b = s.business || {};
  const firma = String(s.settings?.profile?.firma || "").split(/[(·,;\n]/)[0].trim();   // kun selve navnet, ikke beskrivelsen
  const names = [s.settings?.profile?.navn, firma.length <= 50 ? firma : "",
    ...(b.employees || []).map((e) => e.navn), ...(b.customers || []).map((c) => c.navn)].filter(Boolean).map((x) => String(x).trim());
  return [...new Set(names)].join(", ").slice(0, 400);
}

const PROMPT_WORDS = "jarvis rené success cleaning rengøring faktura tilbud kunde medarbejder opgave br18 tegning tilbygning odense lærredet bordet design studiet";
/** Har talegenkendelsen bare gentaget ordlisten (det gør Whisper ved stilhed)? Ren funktion. */
export function echoOfPrompt(text, vocab = "") {
  const norm = (x) => String(x || "").toLowerCase().replace(/[^a-zæøå0-9 ]+/g, " ").split(/\s+/).filter(Boolean);
  const words = norm(text), known = new Set(norm(PROMPT_WORDS + " " + vocab));
  if (words.length < 3) return false;
  return words.filter((w) => known.has(w)).length / words.length >= 0.8;
}


/**
 * Gør en tekst klar til at blive SAGT: forkortelser, tegn og enheder skrives ud, så stemmen ikke snubler. Ren funktion.
 */
const MONTHS = ["januar", "februar", "marts", "april", "maj", "juni", "juli", "august", "september", "oktober", "november", "december"];
const dateWords = (d, m, y) => (+m >= 1 && +m <= 12 && +d >= 1 && +d <= 31 ? `${+d}. ${MONTHS[+m - 1]}${y ? " " + (y.length === 2 ? "20" + y : y) : ""}` : null);
export function forSpeech(text) {
  return String(text || "")
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}\u{200D}]/gu, "")            // emojis læses ikke op
    .replace(/^\s*[-•*]\s+/gm, "").replace(/^\s*(\d{1,2})[.)]\s+(?=\D)/gm, "")          // punkttegn og "1." i lister
    .replace(/([^.!?:;,\s])[ \t]*\n+\s*/g, "$1. ")                                            // linjeskift = lille pause
    .replace(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{4}|\d{2}))?\b/g, (m, d, mo, y) => dateWords(d, mo, y) || m)        // 7/12 → 7. december
    .replace(/\b(\d{1,2})\.(\d{1,2})\.(\d{4})\b/g, (m, d, mo, y) => dateWords(d, mo, y) || m)                    // 07.12.2026
    .replace(/(\d)\s?kr\.?\s?\/\s?md\.?/gi, "$1 kroner om måneden").replace(/\/\s?md\.?(?=\s|,|\.|$)/gi, " om måneden").replace(/\/\s?t(ime)?\b/gi, " i timen")
    .replace(/(\d)\s?km\/t\b/gi, "$1 kilometer i timen").replace(/(\d)\s?°C?/g, "$1 grader")
    .replace(/\b(\d{1,4})\s?[-–]\s?(\d{1,4})\b(?![-–]\d)/g, "$1 til $2")                                          // 8-16 → 8 til 16
    .replace(/\bkl\.\s*(\d{1,2})[.:](\d{2})\b/gi, (_, h, m) => `klokken ${+h}${m === "00" ? "" : " " + m}`)
    .replace(/\b(\d{1,2}):(\d{2})\b/g, (_, h, m) => `${+h}${m === "00" ? "" : " " + m}`)
    .replace(/\bkl\./gi, "klokken").replace(/\bca\./gi, "cirka").replace(/\bf\.?\s?eks\.?(?=\s|,|$)/gi, "for eksempel").replace(/\bfx\b/gi, "for eksempel")
    .replace(/\bbl\.?\s?a\.?(?=\s|,|$)/gi, "blandt andet").replace(/\bosv\.?(?=\s|,|\.|$)/gi, "og så videre").replace(/\bmfl\.?(?=\s|,|$)/gi, "med flere")
    .replace(/\bnr\.\s*(?=\d)/gi, "nummer ").replace(/\btlf\.?(?=\s|:)/gi, "telefon").replace(/\binkl\.?(?=\s)/gi, "inklusive").replace(/\bekskl\.?(?=\s)/gi, "eksklusive")
    .replace(/(\d)\s?kr\.?(?=\s|,|\.|$)/gi, "$1 kroner").replace(/(\d)\s?m²/g, "$1 kvadratmeter").replace(/(\d)\s?m2\b/g, "$1 kvadratmeter").replace(/(\d)\s?%/g, "$1 procent")
    .replace(/(\d)\s?km\b/g, "$1 kilometer").replace(/(\d)\s?cm\b/g, "$1 centimeter").replace(/(\d)\s?mm\b/g, "$1 millimeter").replace(/(\d)\s?kg\b/g, "$1 kilo")
    .replace(/\bApS\b/g, "A P S").replace(/\bA\/S\b/g, "A S").replace(/\bBR18\b/gi, "B R 18").replace(/\bCVR\b/g, "C V R")
    .replace(/(\d)\.(\d{3})(?!\d)/g, "$1$2")                       // 2.500 → 2500 (ellers siges "to punktum fem hundrede")
    .replace(/\s*[–—]\s*/g, ", ").replace(/\s*&\s*/g, " og ").replace(/[()\[\]"“”«»]/g, "").replace(/\s*\/\s*/g, " eller ")
    .replace(/\s+/g, " ").replace(/\s+([,.!?])/g, "$1").trim()
    .replace(/([^.!?])$/, (m, c) => (/[.!?]\s*$/.test(String(text)) ? c + "." : c));
}

/** Siger brugeren farvel / "det var det"? Så slutter samtalen pænt. Ren funktion. */
export function wantsEnd(text) {
  const t = String(text || "").toLowerCase().replace(/[.!?,]+/g, " ").replace(/\s+/g, " ").trim();
  return /^(?:ok(?:ay)? )?(?:tak )?(?:(?:det var (?:det|alt)(?: for nu)?)|farvel(?: jarvis)?|hej hej|vi ses|vi snakkes(?: ved)?|vi tales(?: ved)?|stop samtalen|afslut samtalen|luk samtalen|tak for (?:nu|i dag|hjælpen)|det er (?:alt|fint) tak|godnat(?: jarvis)?)(?: tak)?(?: jarvis)?$/.test(t);
}
