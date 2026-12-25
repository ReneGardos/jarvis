// Find ejendommens udgifter automatisk: tjekliste over alle typiske udgifter, og forslag fundet i mail, bankudtog (CSV),
// PDF/foto og indsat tekst. Brugeren vælger, hvad der lægges ind – intet gemmes uden et tryk.
// Rene funktioner øverst (testes i node); net/AI kommer ind som deps.
import { CATS, FREQ, LENDERS, LOAN_TYPES, guessCategory, guessLoanType, matchBills, normalizeEstate, num, perYear } from "./estates.js";

// ---------------- Tjekliste ----------------
/** Typiske årlige beløb for et dansk enfamiliehus (2026, groft). [min, max] eller funktion af m²/værdi. */
const TYPICAL = {
  skat: { tekst: "Grundskyld (+ ejendomsværdiskat for egen bolig)", aar: (e) => [Math.max(4000, e.vaerdi * 0.004), Math.max(15000, e.vaerdi * 0.012)], hvor: "Kommunens opkrævning/skattebilletten (e-Boks, skat.dk → Ejendom) eller Betalingsservice" },
  forsikring: { tekst: "Husforsikring (og evt. udlejerforsikring)", aar: () => [4000, 12000], hvor: "Policen hos forsikringsselskabet (mail/PDF) eller Betalingsservice" },
  renovation: { tekst: "Renovation/affald", aar: () => [2500, 6000], hvor: "Kommunen eller forsyningen – ofte på ejendomsskattebilletten" },
  vand: { tekst: "Vand og afløb", aar: (e) => [3000, Math.max(9000, (e.boligareal || 120) * 90)], hvor: "Vandværket/forsyningen (acontoregning)" },
  el: { tekst: "El (hvis ejendommen betaler)", aar: (e) => [3000, Math.max(15000, (e.boligareal || 120) * 120)], hvor: "Elselskabet (aconto pr. md eller kvartal)", valgfri: true },
  varme: { tekst: "Varme (fjernvarme, gas, olie, varmepumpe)", aar: (e) => [6000, Math.max(22000, (e.boligareal || 120) * 170)], hvor: "Varmeværket/gasselskabet (aconto)", valgfri: true },
  forening: { tekst: "Grundejer-/ejerforening", aar: () => [300, 6000], hvor: "Foreningens opkrævning", valgfri: true },
  skorsten: { tekst: "Skorstensfejer (hvis brændeovn/fyr)", aar: () => [400, 1500], hvor: "Kommunens skorstensfejer – ofte på skattebilletten", valgfri: true },
  vedligehold: { tekst: "Vedligeholdelse (tommelfingerregel ca. 1 % af værdien)", aar: (e) => [Math.max(5000, e.vaerdi * 0.007), Math.max(15000, e.vaerdi * 0.015)], hvor: "Læg et årligt beløb til side – også selvom der ikke er en regning", valgfri: true },
  admin: { tekst: "Administration/udlejningsbureau", aar: (e) => [0, 0], hvor: "Administrationsaftalen", kun: ["udlejning", "erhverv"], valgfri: true },
};

/** Gennemgå alle typiske udgifter: registreret, mangler, eller usædvanligt lav/høj. Ren funktion. */
export function expenseChecklist(e0) {
  const e = normalizeEstate(e0);
  const val = { ...e, vaerdi: e.vaerdi || e.koebspris || 0 };
  const rows = [];
  for (const [k, t] of Object.entries(TYPICAL)) {
    if (e.type === "grund" && !["skat", "forsikring", "forening"].includes(k)) continue;
    if (t.kun && !t.kun.includes(e.type)) continue;
    const reg = e.udgifter.filter((u) => u.kategori === k && u.frekvens !== "engang");
    const aar = reg.reduce((a, u) => a + perYear(u.beloeb, u.frekvens), 0);
    const [lo, hi] = t.aar(val).map((x) => Math.round(x / 100) * 100);
    let status = reg.length ? "ok" : t.valgfri ? "tjek" : "mangler";
    let note = "";
    if (reg.length && lo && aar < lo * 0.5) { status = "lav"; note = "lavere end normalt – mangler en del af beløbet?"; }
    if (reg.length && hi && aar > hi * 1.6) { status = "hoej"; note = "højere end normalt – værd at undersøge"; }
    rows.push({ kategori: k, navn: CATS[k].split(" (")[0], tekst: t.tekst, status, aar: Math.round(aar), typisk: hi ? [lo, hi] : null, hvor: t.hvor, note });
  }
  const mangler = rows.filter((r) => r.status === "mangler").length;
  return { rows, mangler, tjek: rows.filter((r) => r.status === "tjek").length, afvigelser: rows.filter((r) => ["lav", "hoej"].includes(r.status)).length };
}

// ---------------- Tekst → forslag (regler; AI som supplement) ----------------
const AMT = /(-?\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?|-?\d+,\d{2}|-?\d{3,6})(?=\s*(?:kr\.?|dkk|,-)?(?:\s|$|[;)]))/gi;
const FREQ_WORDS = [[/pr\.?\s*md|månedlig|per måned|hver måned|\/md/i, "md"], [/kvartal|pr\.?\s*kvt/i, "kvartal"], [/halvår|halvårlig|2 rater|to rater/i, "halvaar"], [/årlig|pr\.?\s*år|om året|helårs|1\. rate|årsopgørelse/i, "aar"]];

/** Find beløb og hvad de dækker i en regning/police/skattebillet. Ren funktion. */
export function extractFromText(text, kilde = "tekst") {
  const t = String(text || "").replace(/ /g, " ");
  // En linje med flere beløb ("forsikring 1.450 kr pr. kvartal, vand 400 kr/md") deles i dele, så hver udgift får sit eget beløb og sin egen frekvens
  const countAmts = (l) => [...l.matchAll(AMT)].filter((m) => num(m[1]) >= 100).length;
  const lines = t.split(/\n+/).map((l) => l.trim()).filter(Boolean)
    .flatMap((l) => (countAmts(l) > 1 ? l.split(/[;,]\s+|\s+og\s+|\s+\+\s+/).map((x) => x.trim()).filter(Boolean) : [l]));
  const multi = lines.length > 1;
  const out = [];
  const head = lines.slice(0, 6).join(" ");
  const headCat = guessCategory(head);
  const totals = [];
  for (const l of lines) {
    const cat = guessCategory(l);
    const amts = [...l.matchAll(AMT)].map((m) => num(m[1])).filter((v) => Math.abs(v) >= 100 && Math.abs(v) < 1e6 && !(v >= 1900 && v <= 2100 && !/kr|dkk/i.test(l)));
    if (!amts.length) continue;
    const total = /i alt|at betale|total/i.test(l);
    const kat = cat !== "andet" && !total ? cat : headCat;
    if (kat === "andet" || (cat === "andet" && !total && !/kr|præmie|aconto|beløb|pris|betal/i.test(l))) continue;
    const beloeb = Math.abs(amts.at(-1));
    if (total) { totals.push({ l, kat, beloeb }); continue; }
    const fq = (FREQ_WORDS.find(([re]) => re.test(l)) || (!multi && FREQ_WORDS.find(([re]) => re.test(t))) || [null, kat === "skat" ? "halvaar" : "aar"])[1];
    const navn = l.replace(AMT, "").replace(/(?<![\p{L}])(kr\.?|dkk|,-|i alt|per (md|måned|kvartal|kvt|halvår|år)|pr\.?\s*(md|mdr|måned|kvartal|halvår|år)|om (året|måneden|kvartalet)|i (kvartalet|måneden)|månedlig\w*|kvartalsvis|halvårlig\w*|årlig\w*|hver måned)(?![\p{L}])|\/\s*(md|mdr|år|kvt)/giu, " ")
      .replace(/\s{2,}/g, " ").replace(/[:\-–,.]\s*$/, "").trim().slice(0, 60);
    out.push({ navn: navn ? navn[0].toUpperCase() + navn.slice(1) : CATS[kat].split(" (")[0], kategori: kat, beloeb, frekvens: fq, kilde });
  }
  // "I alt"-linjer bruges kun, når dokumentet ikke har specificerede linjer
  if (!out.length) for (const x of totals) {
    const fq = (FREQ_WORDS.find(([re]) => re.test(x.l)) || FREQ_WORDS.find(([re]) => re.test(t)) || [null, "aar"])[1];
    out.push({ navn: CATS[x.kat].split(" (")[0], kategori: x.kat, beloeb: x.beloeb, frekvens: fq, kilde });
  }
  // Én post pr. kategori (den største linje)
  const best = {};
  for (const x of out) if (!best[x.kategori] || x.beloeb > best[x.kategori].beloeb) best[x.kategori] = x;
  return Object.values(best);
}

/** AI-udtræk som supplement, når reglerne ikke fandt noget. deps.generate(messages, opts). */
export async function extractWithAI(text, generate, kilde = "tekst") {
  const raw = await generate([{ role: "system", content: `Find faste udgifter til en ejendom i teksten (regning, police, skattebillet, budget). Svar KUN med JSON: {"udgifter":[{"navn":"…","kategori":"${Object.keys(CATS).join("|")}","beloeb":0,"frekvens":"md|kvartal|halvaar|aar|engang"}]}. beloeb = beløbet pr. betaling i kr. Opfind intet; spring over hvis beløbet ikke står der.` },
    { role: "user", content: String(text).slice(0, 9000) }], { max_tokens: 900, temperature: 0, json: true });
  const m = String(raw).match(/\{[\s\S]*\}/); if (!m) return [];
  try {
    return (JSON.parse(m[0]).udgifter || []).filter((x) => num(x.beloeb) > 0).map((x) => ({ navn: String(x.navn || "").slice(0, 60), kategori: CATS[x.kategori] ? x.kategori : guessCategory(x.navn || ""),
      beloeb: num(x.beloeb), frekvens: FREQ[x.frekvens] != null ? x.frekvens : "aar", kilde }));
  } catch { return []; }
}

// ---------------- Bankudtog (CSV fra netbanken) ----------------
const DATE = /^(\d{1,2})[.\-/](\d{1,2})[.\-/](\d{2,4})$|^(\d{4})-(\d{2})-(\d{2})/;
const isoDate = (s) => { const m = String(s).trim().match(DATE); if (!m) return null; if (m[4]) return `${m[4]}-${m[5]}-${m[6]}`; const y = m[3].length === 2 ? "20" + m[3] : m[3]; return `${y}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`; };
function splitCsv(line, d) { const out = []; let cur = "", q = false; for (const ch of line) { if (ch === '"') q = !q; else if (ch === d && !q) { out.push(cur); cur = ""; } else cur += ch; } out.push(cur); return out.map((c) => c.trim()); }

/** Læs et bankudtog som CSV (Danske Bank, Nordea, Jyske, Lunar m.fl.): find dato, tekst og beløb selv. Ren funktion. */
export function parseBankCsv(text) {
  const lines = String(text || "").replace(/^﻿/, "").split(/\r?\n/).filter((l) => l.trim());
  if (lines.length < 2) return [];
  const d = (lines[0].match(/;/g) || []).length >= (lines[0].match(/,/g) || []).length ? ";" : ",";
  const rows = lines.map((l) => splitCsv(l, d));
  const body = rows.slice(1).filter((r) => r.some((c) => isoDate(c)));
  if (!body.length) return [];
  const cols = rows[0].length;
  const score = (fn) => [...Array(cols).keys()].map((i) => body.filter((r) => fn(r[i] || "")).length);
  const dateCol = score((c) => !!isoDate(c)).reduce((b, v, i, a) => (v > a[b] ? i : b), 0);
  const amtRe = /^-?\d{1,3}(\.\d{3})*,\d{2}$|^-?\d+([.,]\d{1,2})?$/;
  const hdr = rows[0].map((h) => h.toLowerCase());
  let amtCol = hdr.findIndex((h) => /^beløb|amount|^bevægelse/.test(h));
  if (amtCol < 0) amtCol = score((c) => amtRe.test(c.replace(/\s/g, ""))).map((v, i) => (i === dateCol ? -1 : v)).reduce((b, v, i, a) => (v > a[b] ? i : b), 0);
  const txtCol = [...Array(cols).keys()].filter((i) => i !== dateCol && i !== amtCol).map((i) => [i, body.reduce((a, r) => a + (/[a-zæøå]/i.test(r[i] || "") ? (r[i] || "").length : 0), 0)]).sort((a, b) => b[1] - a[1])[0]?.[0];
  return body.map((r) => ({ dato: isoDate(r[dateCol]), tekst: String(r[txtCol] ?? "").replace(/\s+/g, " ").slice(0, 120), beloeb: num(String(r[amtCol] || "").replace(/\s/g, "")) }))
    .filter((x) => x.dato && x.beloeb);
}

const norm = (t) => String(t).toLowerCase().replace(/\d{2,}[\d./-]*/g, "").replace(/\b(bs|betalingsservice|dankort|mobilepay|overf\w*|nota|kort)\b/g, "").replace(/[^a-zæøå ]/g, " ").replace(/\s+/g, " ").trim().slice(0, 40);
const FREQ_BY_DAYS = (d) => (d >= 25 && d <= 36 ? "md" : d >= 80 && d <= 100 ? "kvartal" : d >= 170 && d <= 200 ? "halvaar" : d >= 340 && d <= 390 ? "aar" : null);

/** Find faste betalinger i et bankudtog og hvad de sandsynligvis er. Ren funktion. */
export function recurringFromTransactions(txs, estate = null, others = []) {
  // Kun vejnavn/ejendomsnavn – ikke bynavnet (ellers ligner alle køb i byen en ejendomsudgift)
  const words = estate ? [...new Set(`${estate.navn} ${String(estate.adresse || "").split(",")[0]}`.toLowerCase().match(/[a-zæøå]{5,}/g) || [])] : [];
  const groups = {};
  for (const t of txs) if (t.beloeb < 0) (groups[norm(t.tekst)] ||= []).push(t);
  const out = [];
  for (const [key, g] of Object.entries(groups)) {
    if (!key) continue;
    const cat = guessCategory(g[0].tekst);
    const forEstate = words.some((w) => g.some((t) => t.tekst.toLowerCase().includes(w)));
    if (cat === "andet" && !forEstate) continue;
    const ds = g.map((t) => t.dato).sort();
    const gaps = ds.slice(1).map((d, i) => (Date.parse(d) - Date.parse(ds[i])) / 86400000).sort((a, b) => a - b);
    const freq = g.length >= 2 ? FREQ_BY_DAYS(gaps[Math.floor(gaps.length / 2)]) : cat === "skat" ? "halvaar" : null;
    if (!freq && g.length < 2 && !forEstate) continue;
    const amts = g.map((t) => Math.abs(t.beloeb)).sort((a, b) => a - b);
    out.push({ navn: g[0].tekst.slice(0, 60), kategori: cat, beloeb: Math.round(amts[Math.floor(amts.length / 2)]), frekvens: freq || "engang", antal: g.length, sidst: ds.at(-1), kilde: "bank" });
  }
  return notOnOthers(out, others).sort((a, b) => perYear(b.beloeb, b.frekvens) - perYear(a.beloeb, a.frekvens));
}

/** Fjern forslag, ejendommen allerede har (samme kategori og ca. samme beløb). Ren funktion. */
export function dedupe(cands, e0) {
  const e = normalizeEstate(e0);
  const seen = new Set();
  return cands.filter((c) => {
    const k = `${c.kategori}|${Math.round(num(c.beloeb) / 50)}`;
    if (seen.has(k)) return false; seen.add(k);
    return !e.udgifter.some((u) => u.kategori === c.kategori && Math.abs(num(u.beloeb) - num(c.beloeb)) <= Math.max(50, num(c.beloeb) * 0.05));
  });
}

// ---------------- Mail ----------------
export const MAIL_QUERIES = ["ejendomsskat", "grundskyld", "forsikring", "renovation", "vand", "fjernvarme", "elregning", "grundejerforening", "acontoopkrævning", "skorstensfejer"];

/** Kør fn over items med højst n ad gangen (mailserveren må ikke få 20 kald på én gang). */
export async function pool(items, n, fn) {
  const out = new Array(items.length); let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k], k); } }));
  return out;
}

const NO_MAIL = (err) => /404|Ingen mailkonto/i.test(err?.message || "");

/** Søg i mailen og læs de nyeste træf – med teksten fra PDF-bilag (regninger kommer næsten altid som bilag).
 *  Returnerer [{ uid, subject, text }]. Kaster kun, når ingen søgning lykkedes. */
export async function mailScan(queries, deps, { max = 10, perQuery = 5, onProgress } = {}) {
  const seen = new Map(); let ok = 0, lastErr = null;
  await pool(queries, 4, async (q) => {
    try { for (const m of (await deps.api(`/api/mail/inbox?${new URLSearchParams({ q, limit: perQuery })}`)) || []) if (m?.uid && !seen.has(m.uid)) seen.set(m.uid, m); ok++; }
    catch (err) { lastErr = err; }
  });
  if (!ok) throw new Error(NO_MAIL(lastErr) || !lastErr ? "Ingen mail forbundet – forbind den under Mail" : `Mailen svarede ikke: ${lastErr.message}`);
  const msgs = [...seen.values()].sort((a, b) => String(b.date || "").localeCompare(String(a.date || ""))).slice(0, max);
  let done = 0;
  const read = await pool(msgs, 3, async (m) => {
    try {
      const full = await deps.api(`/api/mail/message/${encodeURIComponent(m.uid)}?bilag=1`);
      const bilag = (full.bilag || []).map((x) => `\n=== Bilag: ${x.navn} ===\n${x.tekst}`).join("");
      return { uid: m.uid, subject: full.subject || m.subject || "", text: `${full.subject || m.subject || ""}\n${full.from_name || m.from_name || ""}\n${full.text || full.body || ""}${bilag}`, bilag: (full.bilag || []).length };
    } catch { return null; } finally { onProgress?.(`læser mail ${++done}/${msgs.length}`); }
  });
  return read.filter(Boolean);
}

const AI_MAX = 4;   // højst så mange AI-opslag pr. søgning (koster kvote)

/** Søg i mailen efter ejendommens udgifter. deps: { api, generate? }. Returnerer forslag. */
export async function fromMail(e, deps, opts = {}) {
  const adr = (e.adresse || "").split(",")[0];
  const msgs = await mailScan([...MAIL_QUERIES, ...(adr ? [adr] : [])], deps, { max: 10, ...opts });
  const out = []; let ai = 0;
  for (const m of msgs) {
    const kilde = `mail: ${m.subject.slice(0, 40)}`;
    let found = extractFromText(m.text, kilde);
    if (!found.length && deps.generate && ai < AI_MAX && /kr|beløb|præmie|aconto|opkrævning/i.test(m.text)) { ai++; try { found = await extractWithAI(m.text, deps.generate, kilde); } catch { /* AI svarede ikke */ } }
    out.push(...found);
  }
  return out;
}

// ---------------- Fil (PDF/foto/CSV/Excel/Word/tekst) ----------------
function imgDataUrl(file, max = 1400) {
  return new Promise((res, rej) => { const img = new Image(); img.onload = () => { const s = Math.min(1, max / Math.max(img.width, img.height)); const c = document.createElement("canvas"); c.width = Math.round(img.width * s); c.height = Math.round(img.height * s); c.getContext("2d").drawImage(img, 0, 0, c.width, c.height); res(c.toDataURL("image/jpeg", 0.85)); }; img.onerror = () => rej(new Error("Kunne ikke læse billedet")); img.src = URL.createObjectURL(file); });
}
const OCR_PROMPT = "Skriv al tekst på billedet af dokumentet (regning, police, låneopgørelse) af præcist – især beløb, procentsatser, perioder og afsender. Kun teksten.";
const ocrWith = (generate) => async (url) => generate([{ role: "system", content: OCR_PROMPT }, { role: "user", content: [{ type: "text", text: "Læs dokumentet." }, { type: "image_url", image_url: { url } }] }], { max_tokens: 1400, temperature: 0 });
const isCsv = (f) => /\.csv$/i.test(f.name || "") || f.type === "text/csv";
const isXlsx = (f) => /\.xlsx$/i.test(f.name || "");

/** Excel-bankudtog → posteringer (første ark). */
async function xlsxTransactions(file) {
  const D = await import("./docread.js");
  return parseBankCsv(D.rowsToCsv(await D.xlsxRows(await file.arrayBuffer())));
}

/** Læs en fil og find udgifter. CSV/Excel = bankudtog; PDF/Word/tekst = regning/police; foto og scannet PDF = AI læser teksten. */
export async function fromFile(file, e, deps = {}) {
  const name = file.name || "fil";
  if (isCsv(file)) return { kind: "bank", items: recurringFromTransactions(parseBankCsv(await file.text()), e, deps.others) };
  if (isXlsx(file)) { const tx = await xlsxTransactions(file); if (tx.length >= 3) return { kind: "bank", items: recurringFromTransactions(tx, e, deps.others) }; }
  const text = await fileText(file, deps);
  let items = extractFromText(text, name);
  if (deps.generate && items.length < 2) { try { items = [...items, ...await extractWithAI(text, deps.generate, name)]; } catch { /* AI svarede ikke */ } }
  return { kind: "dokument", items };
}

async function fileText(file, deps = {}) {
  let text = "";
  if (/^image\//.test(file.type)) {
    if (!deps.generate) throw new Error("AI'en er ikke klar til at læse billeder");
    text = await ocrWith(deps.generate)(await imgDataUrl(file));
  } else if (/\.(pdf|docx|xlsx|odt|rtf)$/i.test(file.name || "") || file.type === "application/pdf") {
    const D = await import("./docread.js");
    const r = await D.readDocument(file, { ocr: deps.generate ? ocrWith(deps.generate) : undefined, ocrPages: 3 });
    text = r.text.replace(/\[(Side|Dias) \d+\]/g, "");
  } else text = await file.text();
  if (!String(text).trim()) throw new Error("Ingen tekst i filen (scannet PDF? Tag et foto i stedet)");
  return text;
}


// ---------------- Lån: rente, bidrag, restgæld, ydelse ----------------
const PCT = (re, t) => { const m = t.match(re); return m ? num(m[1]) : 0; };
const KR = (re, t) => { const m = t.match(re); return m ? num(m[1]) : 0; };
const NUM = "(\\d{1,3}(?:\\.\\d{3})+(?:,\\d{1,2})?|\\d+(?:,\\d{1,2})?)";
const lenderIn = (t) => LENDERS.find((l) => new RegExp(l.replace(/ /g, "\\s*"), "i").test(t)) || "";

/** Find lån i en terminsopkrævning, årsopgørelse, lånetilbud eller indtastet tekst. Ren funktion. */
export function extractLoans(text, kilde = "tekst") {
  const t = String(text || "").replace(/\u00a0/g, " ");
  // Del op pr. lån, hvis dokumentet har flere ("Lån nr." / "Lånenummer")
  const parts = t.split(/(?=\blån(?:e)?\s*(?:nr\.?|nummer)\b)/i).filter((p) => /rente|restgæld|ydelse|hovedstol/i.test(p));
  const out = [];
  for (const p of parts.length ? parts : [t]) {
    const rente = PCT(new RegExp(`(?:kuponrente|nominel\\s*rente|rentesats|lånerente|rente)\\D{0,25}?${NUM}\\s*%`, "i"), p);
    const bidrag = PCT(new RegExp(`bidrag\\w*\\D{0,25}?${NUM}\\s*%`, "i"), p);
    const rest = KR(new RegExp(`(?:obligationsrestgæld|kontantrestgæld|restgæld|hovedstol|lånebeløb|restskyld)\\D{0,30}?${NUM}\\s*(?:kr|dkk)?`, "i"), p);
    const ydelse = KR(new RegExp(`(?:terminsydelse|ydelse|at betale|månedlig betaling|kvartalsvis betaling)[^\\d%]{0,30}?(?!(?:19|20)\\d\\d\\b)${NUM}(?!\\s*%)(?=\\s*(?:kr|dkk|$|\\n|\\s))`, "i"), p);
    if (!(rest > 1000 || ydelse > 100) || !(rente || bidrag || rest)) continue;
    const fq = /pr\.?\s*md|måned/i.test(p) ? "md" : /kvartal|termin/i.test(p) ? "kvartal" : "md";
    const tp = guessLoanType(p);
    const laangiver = lenderIn(p) || lenderIn(t);
    const tilp = (p.match(/rentetilpasning\D{0,20}(\d{1,2})[./-](\d{1,2})[./-](\d{4})/i) || []);
    out.push({ type: "laan", navn: `${laangiver || "Lån"}${tp !== "andet" ? " " + LOAN_TYPES[tp] : ""}`.trim(), laangiver, restgaeld: rest, rente_pct: rente, bidrag_pct: bidrag,
      ydelse, frekvens: fq, rentetype: tp, afdragsfri: /afdragsfri(?!hed\s*ophør)/i.test(p) && !/afdragsfrihed\s*(?:er\s*)?ophørt/i.test(p),
      rentetilpasning: tilp[3] ? `${tilp[3]}-${tilp[2].padStart(2, "0")}-${tilp[1].padStart(2, "0")}` : "", kilde });
  }
  return out;
}

export async function extractLoansWithAI(text, generate, kilde = "tekst") {
  const raw = await generate([{ role: "system", content: `Find boliglån i teksten (terminsopkrævning, årsopgørelse, lånetilbud). Svar KUN med JSON: {"laan":[{"laangiver":"…","navn":"…","restgaeld":0,"rente_pct":0,"bidrag_pct":0,"ydelse":0,"frekvens":"md|kvartal","rentetype":"${Object.keys(LOAN_TYPES).join("|")}","afdragsfri":false,"rentetilpasning":"ÅÅÅÅ-MM-DD eller tom"}]}. Procent som tal (4,5 % = 4.5). Opfind intet.` },
    { role: "user", content: String(text).slice(0, 9000) }], { max_tokens: 900, temperature: 0, json: true });
  const m = String(raw).match(/\{[\s\S]*\}/); if (!m) return [];
  try { return (JSON.parse(m[0]).laan || []).filter((l) => num(l.restgaeld) > 0 || num(l.ydelse) > 0).map((l) => ({ type: "laan", ...l, restgaeld: num(l.restgaeld), rente_pct: num(l.rente_pct), bidrag_pct: num(l.bidrag_pct), ydelse: num(l.ydelse), frekvens: l.frekvens === "kvartal" ? "kvartal" : "md", kilde })); }
  catch { return []; }
}

/** Faste betalinger til realkredit/bank i et bankudtog → lån (ydelse og frekvens; restgæld skal udfyldes). Ren funktion. */
export function loansFromTransactions(txs) {
  const lend = /realkredit|totalkredit|nykredit|dlr|brf|nordea kredit|lr realkredit|boliglån|terminsydelse|lån\s*\d|ydelse/i;
  const groups = {};
  for (const t of txs) if (t.beloeb < 0 && lend.test(t.tekst)) (groups[norm(t.tekst)] ||= []).push(t);
  return Object.values(groups).filter((g) => g.length >= 2).map((g) => {
    const ds = g.map((t) => t.dato).sort();
    const gaps = ds.slice(1).map((d, i) => (Date.parse(d) - Date.parse(ds[i])) / 86400000).sort((a, b) => a - b);
    const amts = g.map((t) => Math.abs(t.beloeb)).sort((a, b) => a - b);
    const laangiver = lenderIn(g[0].tekst);
    return { type: "laan", navn: laangiver || g[0].tekst.slice(0, 40), laangiver, restgaeld: 0, rente_pct: 0, bidrag_pct: 0, ydelse: Math.round(amts[Math.floor(amts.length / 2)]),
      frekvens: FREQ_BY_DAYS(gaps[Math.floor(gaps.length / 2)]) === "kvartal" ? "kvartal" : "md", rentetype: guessLoanType(g[0].tekst), antal: g.length, kilde: "bank" };
  });
}

/** Fjern lån, ejendommen allerede har (samme långiver eller ca. samme restgæld/ydelse). Ren funktion. */
export function dedupeLoans(cands, e0) {
  const e = normalizeEstate(e0);
  const same = (a, b) => (num(a) && num(b) && Math.abs(num(a) - num(b)) <= Math.max(500, num(b) * 0.03));
  const seen = [];
  return cands.filter((c) => {
    if (seen.some((x) => same(x.restgaeld, c.restgaeld) || (same(x.ydelse, c.ydelse) && !c.restgaeld))) return false;
    seen.push(c);
    return !e.laan.some((l) => same(l.restgaeld, c.restgaeld) || (!c.restgaeld && same(l.ydelse, c.ydelse)));
  });
}

export const LOAN_QUERIES = ["terminsopkrævning", "realkredit", "restgæld", "rentetilpasning", "årsopgørelse lån", "Totalkredit", "Nykredit", "Realkredit Danmark", "boliglån"];

/** Søg i mailen efter lånene (inkl. PDF-bilag som terminsopkrævninger). */
export async function loansFromMail(e, deps, opts = {}) {
  const msgs = await mailScan(LOAN_QUERIES, deps, { max: 10, perQuery: 4, ...opts });
  const out = []; let ai = 0;
  for (const m of msgs) {
    const kilde = `mail: ${m.subject.slice(0, 40)}`;
    let found = extractLoans(m.text, kilde);
    if (!found.length && deps.generate && ai < AI_MAX && /rente|restgæld|ydelse/i.test(m.text)) { ai++; try { found = await extractLoansWithAI(m.text, deps.generate, kilde); } catch { /* AI svarede ikke */ } }
    out.push(...found);
  }
  return out;
}

/** Læs fil for lån: CSV = bankudtog, PDF/foto/tekst = låneopgørelse. */
export async function loansFromFile(file, deps = {}) {
  if (isCsv(file)) return loansFromTransactions(parseBankCsv(await file.text()));
  if (isXlsx(file)) { const tx = await xlsxTransactions(file); if (tx.length >= 3) return loansFromTransactions(tx); }
  const text = await fileText(file, deps);
  let items = extractLoans(text, file.name);
  if (!items.length && deps.generate) { try { items = await extractLoansWithAI(text, deps.generate, file.name); } catch { /* AI svarede ikke */ } }
  return items;
}


// ---------------- Banken direkte (Enable Banking via Forbindelser) ----------------
/** Bankposteringer fra den forbundne bank (kun læsning). deps.api = account.api. Kaster med en forståelig besked.
 *  Resultatet har .fra (ældste dato), så siden kan sige, hvis banken kun gav 90 dage. */
export async function bankTransactions(deps, dage = 400) {
  let conns = [];
  try { conns = await deps.api("/api/connect"); } catch (err) { throw new Error(/404/.test(err.message || "") ? "Serveren kender ikke bankforbindelser endnu – prøv igen senere" : err.message); }
  const banks = (conns || []).filter((c) => c.kind === "bank");
  const bank = banks.find((c) => c.status !== "login");
  if (!bank) throw new Error(banks.length ? "Bankens samtykke er udløbet – forbind banken igen under Kom i gang → Bank" : "Banken er ikke forbundet – forbind den under Kom i gang → Bank (MitID, kun læseadgang)");
  let r;
  try { r = await deps.api("/api/connect/call", { method: "POST", body: { conn: bank.id, tool: "bank_transactions", args: { dage, max: 3000 } } }); }
  catch (err) { throw new Error(/401|log ind/i.test(err.message || "") ? "Bankens samtykke er udløbet – forbind banken igen under Kom i gang → Bank" : `Banken svarede ikke: ${err.message}`); }
  let rows = [];
  try { rows = JSON.parse(r.text || "[]"); } catch { throw new Error("Banken svarede ikke med posteringer"); }
  if (!Array.isArray(rows)) throw new Error("Banken svarede ikke med posteringer");
  const out = rows.map((x) => ({ dato: String(x.dato || "").slice(0, 10), tekst: `${x.modpart || ""} ${x.tekst || ""}`.trim().slice(0, 120), beloeb: Number(x.beloeb) || 0 })).filter((x) => x.dato && x.beloeb);
  out.fra = out.reduce((m, x) => (x.dato < m ? x.dato : m), "9999");
  return out;
}

// ---------------- Leje: indbetalinger fra lejerne ----------------
const monthOf = (d) => { const [y, m, day] = d.split("-").map(Number); const t = new Date(Date.UTC(y, m - 1 + (day >= 24 ? 1 : 0), 1)); return t.toISOString().slice(0, 7); };   // betalt sidst på måneden = næste måneds leje
const nameWords = (s) => (String(s || "").toLowerCase().match(/[a-zæøå]{3,}/g) || []).filter((w) => !["og", "the", "aps", "husleje", "leje"].includes(w));

/** Find lejeindbetalinger i banken: hvilke måneder er betalt pr. lejer, og nye faste indbetalinger der ligner husleje. Ren funktion. */
export function rentFromTransactions(txs, e0) {
  const e = normalizeEstate(e0);
  const inc = txs.filter((t) => t.beloeb > 0).sort((a, b) => a.dato.localeCompare(b.dato));
  const used = new Set(), betalinger = [];
  for (const x of e.indtaegter.filter((i) => i.frekvens === "md" && num(i.beloeb) > 0)) {
    const ws = nameWords(x.lejer), B = num(x.beloeb);
    for (const t of inc) {
      if (used.has(t)) continue;
      const txt = t.tekst.toLowerCase(), near = Math.abs(t.beloeb - B) <= Math.max(50, B * 0.03), exact = Math.abs(t.beloeb - B) <= Math.max(1, B * 0.002);
      const who = ws.some((w) => txt.includes(w));
      if (!(near && (who || (exact && /leje|husleje/.test(txt))) || (exact && who))) continue;
      const maaned = monthOf(t.dato);
      if ((x.fra && maaned < x.fra.slice(0, 7)) || (x.til && maaned > x.til.slice(0, 7))) continue;
      if (betalinger.some((b) => b.id === x.id && b.maaned === maaned)) continue;
      used.add(t);
      if ((x.betalinger || {})[maaned] !== "betalt") betalinger.push({ id: x.id, navn: x.navn, lejer: x.lejer, maaned, beloeb: t.beloeb, dato: t.dato });
    }
  }
  // Nye faste indbetalinger, der ligner leje (mindst 2 måneder, ca. samme beløb)
  const street = [...new Set(String(e.adresse || e.navn).split(",")[0].toLowerCase().match(/[a-zæøå]{5,}/g) || [])];
  const groups = {};
  for (const t of inc) if (!used.has(t) && t.beloeb >= 1500 && (/husleje|leje\b|lejer/i.test(t.tekst) || street.some((w) => t.tekst.toLowerCase().includes(w)))) (groups[norm(t.tekst)] ||= []).push(t);
  const nye = Object.values(groups).filter((g) => g.length >= 2).map((g) => {
    const ds = g.map((t) => t.dato).sort(), gaps = ds.slice(1).map((d, i) => (Date.parse(d) - Date.parse(ds[i])) / 864e5).sort((a, b) => a - b);
    const amts = g.map((t) => t.beloeb).sort((a, b) => a - b);
    return { navn: "Husleje", lejer: g[0].tekst.replace(/husleje|leje/gi, "").replace(/\s+/g, " ").trim().slice(0, 40), beloeb: Math.round(amts[Math.floor(amts.length / 2)]), frekvens: FREQ_BY_DAYS(gaps[Math.floor(gaps.length / 2)]) || "md", fra: ds[0].slice(0, 8) + "01", antal: g.length, kilde: "bank" };
  }).filter((x) => !e.indtaegter.some((i) => Math.abs(num(i.beloeb) - x.beloeb) <= Math.max(50, x.beloeb * 0.03)));
  return { betalinger, nye };
}

// ---------------- Flere ejendomme ----------------
/** Fjern forslag, der allerede står på en ANDEN af brugerens ejendomme (samme kategori og ca. samme beløb). Ren funktion. */
export function notOnOthers(cands, others = []) {
  const all = others.map(normalizeEstate);
  return cands.filter((c) => !all.some((o) => o.udgifter.some((u) => u.kategori === c.kategori && Math.abs(num(u.beloeb) - num(c.beloeb)) <= Math.max(50, num(c.beloeb) * 0.05))));
}

/** Slå lån fundet i dokumenter sammen med ydelser fundet i banken (samme långiver eller ca. samme ydelse). Ren funktion. */
export function mergeLoans(doc = [], bank = []) {
  const out = doc.map((l) => ({ ...l }));
  for (const b of bank) {
    const hit = out.find((l) => (b.laangiver && l.laangiver === b.laangiver && (!l.ydelse || Math.abs(l.ydelse - b.ydelse) <= Math.max(300, b.ydelse * 0.1))) || (l.ydelse && Math.abs(l.ydelse - b.ydelse) <= Math.max(100, b.ydelse * 0.03)));
    if (hit) { if (!hit.ydelse) { hit.ydelse = b.ydelse; hit.frekvens = b.frekvens; } hit.antal = b.antal; hit.kilde = `${hit.kilde} + bank`; }
    else out.push(b);
  }
  return out;
}

// ---------------- Prisændringer ----------------
const PERIODS = { md: 12, kvartal: 4, halvaar: 2, aar: 1 };
const streetWords = (e) => [...new Set(String(e.adresse || e.navn || "").split(",")[0].toLowerCase().match(/[a-zæøå]{5,}/g) || [])];

/** Faste udgifter, hvor banken viser et andet beløb end det registrerede (fx forsikringen er steget). Ren funktion. */
export function priceChanges(txs, e0) {
  const e = normalizeEstate(e0), groups = {};
  for (const t of txs) if (t.beloeb < 0) (groups[norm(t.tekst)] ||= []).push(t);
  const G = Object.values(groups).filter((g) => g.length >= 2).map((g) => {
    g.sort((a, b) => a.dato.localeCompare(b.dato));
    const gaps = g.slice(1).map((t, i) => (Date.parse(t.dato) - Date.parse(g[i].dato)) / 864e5).sort((a, b) => a - b);
    return { g, txt: g.at(-1).tekst, kat: guessCategory(g.map((t) => t.tekst).join(" ")), freq: FREQ_BY_DAYS(gaps[Math.floor(gaps.length / 2)]), sidst: g.at(-1) };
  }).filter((x) => x.freq);
  const out = [];
  for (const u of e.udgifter.filter((u) => PERIODS[u.frekvens] && num(u.beloeb) > 0)) {
    const words = (String(u.navn || "").toLowerCase().match(/[a-zæøå]{4,}/g) || []);
    const same = G.filter((x) => x.kat === u.kategori);
    const hit = same.find((x) => words.some((w) => x.txt.toLowerCase().includes(w))) || (same.length === 1 ? same[0] : null);
    if (!hit) continue;
    const nyAar = Math.abs(hit.sidst.beloeb) * PERIODS[hit.freq], gammelAar = num(u.beloeb) * PERIODS[u.frekvens];
    if (Math.abs(nyAar - gammelAar) < Math.max(200, gammelAar * 0.05)) continue;
    out.push({ id: u.id, navn: u.navn || CATS[u.kategori], kategori: u.kategori, fra: num(u.beloeb), til: Math.round(nyAar / PERIODS[u.frekvens]), frekvens: u.frekvens,
      aar_diff: Math.round(nyAar - gammelAar), dato: hit.sidst.dato, bank: hit.txt });
  }
  return out;
}

/** Hører en tekst (mail/regning) til ejendommen? "ja" (vejnavnet står der), "nej" (en anden ejendoms vejnavn), ellers "?". Ren funktion. */
export function belongs(text, e, others = []) {
  const t = String(text || "").toLowerCase();
  if (streetWords(e).some((w) => t.includes(w))) return "ja";
  if (others.some((o) => streetWords(o).some((w) => t.includes(w)))) return "nej";
  return "?";
}

// ---------------- Find alt automatisk ----------------
/** Kør alle kilder på én gang: banken, mailen (med PDF-bilag) og Regninger-siden.
 *  deps: { api, generate?, bills?, others?, onProgress? }. Returnerer forslag + status pr. kilde – fejl i én kilde stopper ikke de andre. */
export async function autoFind(e0, deps) {
  const e = normalizeEstate(e0), say = deps.onProgress || (() => {});
  const kilder = [], udg = [], laanDoc = []; let laanBank = [], leje = { betalinger: [], nye: [] };
  const others = deps.others || [], cache = deps.cache || {};
  const adrs = [e, ...(deps.cache ? others : [])].map((x) => String(x.adresse || "").split(",")[0]).filter(Boolean);
  const [bank, mail] = await Promise.allSettled([
    cache.bank ||= (async () => { say("henter bankposteringer…"); return bankTransactions(deps); })(),
    cache.mail ||= (async () => mailScan([...MAIL_QUERIES, ...LOAN_QUERIES, ...new Set(adrs)], deps, { max: deps.cache ? 20 : 14, perQuery: 4, onProgress: say }))(),
  ]);
  let aendringer = [];
  if (bank.status === "fulfilled") {
    const tx = bank.value;
    aendringer = priceChanges(tx, e);
    const changed = new Set(aendringer.map((c) => norm(c.bank)));
    udg.push(...recurringFromTransactions(tx, e).filter((x) => !changed.has(norm(x.navn)))); laanBank = loansFromTransactions(tx); leje = rentFromTransactions(tx, e);
    const days = tx.length ? Math.round((Date.now() - Date.parse(tx.fra)) / 864e5) : 0;
    kilder.push({ k: "bank", ok: true, tekst: tx.length ? `${tx.length} posteringer${days ? ` (${days < 120 ? "kun de seneste ~3 måneder – banken gav ikke mere" : `${Math.round(days / 30)} måneder`})` : ""}` : "ingen posteringer" });
  } else kilder.push({ k: "bank", ok: false, tekst: bank.reason?.message || "fejl" });
  if (mail.status === "fulfilled") {
    let ai = 0, bilag = 0;
    for (const m of mail.value) {
      const hvem = belongs(m.text, e, others);
      if (hvem === "nej") continue;                                // handler om en anden af dine ejendomme
      const kilde = `mail: ${m.subject.slice(0, 40)}${hvem === "?" && others.length ? " (nævner ikke adressen)" : ""}`; bilag += m.bilag || 0;
      let u = extractFromText(m.text, kilde), l = extractLoans(m.text, kilde);
      if (!u.length && !l.length && deps.generate && ai < AI_MAX && /kr|rente|restgæld|præmie|aconto|opkrævning/i.test(m.text)) {
        ai++;
        try { [u, l] = /rente|restgæld|terminsydelse/i.test(m.text) ? [[], await extractLoansWithAI(m.text, deps.generate, kilde)] : [await extractWithAI(m.text, deps.generate, kilde), []]; } catch { /* AI svarede ikke */ }
      }
      // En låneopgørelse er ikke en driftsudgift
      udg.push(...(l.length ? u.filter((x) => !["andet"].includes(x.kategori) && !/rente|ydelse|lån/i.test(x.navn)) : u)); laanDoc.push(...l);
    }
    kilder.push({ k: "mail", ok: true, tekst: `${mail.value.length} ${mail.value.length === 1 ? "mail" : "mails"} læst${bilag ? `, ${bilag} bilag` : ""}` });
  } else kilder.push({ k: "mail", ok: false, tekst: mail.reason?.message || "fejl" });
  const bills = matchBills(e, deps.bills || []).filter((b) => belongs(`${b.kreditor} ${b.note || ""}`, e, others) !== "nej").map((b) => ({ navn: b.kreditor, kategori: b.kategori, beloeb: num(b.beloeb), frekvens: b.kategori === "forsikring" ? "kvartal" : b.kategori === "skat" ? "halvaar" : "aar", kilde: "Regninger" }));
  if (bills.length) { udg.push(...bills); kilder.push({ k: "regninger", ok: true, tekst: `${bills.length} regninger` }); }
  const before = dedupe(udg, e), udgifter = notOnOthers(before, others);
  return { udgifter, andre: before.length - udgifter.length, laan: dedupeLoans(mergeLoans(laanDoc, laanBank), e), leje, aendringer, kilder };
}

/** Antal fund i et resultat (til mærker og "N nye fund"). Ren funktion. */
export const findCount = (r) => r ? r.udgifter.length + r.laan.length + r.leje.betalinger.length + r.leje.nye.length + (r.aendringer || []).length : 0;

/** Tjek alle ejendomme på én gang (baggrundstjek): banken og mailen hentes kun én gang. Returnerer { id: resultat }. */
export async function autoFindAll(list, deps) {
  const all = list.map(normalizeEstate).filter((e) => e.status !== "solgt"), cache = {}, out = {};
  for (const e of all) {
    try { out[e.id] = await autoFind(e, { ...deps, cache, others: all.filter((o) => o.id !== e.id) }); } catch { /* spring ejendommen over */ }
  }
  return assignOwners(out, all);
}

/** Med flere ejendomme ville det samme bankfund (fx en forsikring uden adresse i teksten) blive foreslået på dem alle.
 *  Her får hvert fund én ejer: ejendommen hvis vejnavn står i teksten → ellers den, der mangler den slags udgift/lån → ellers den første. Ren funktion. */
export function assignOwners(res, all) {
  const ids = Object.keys(res); if (ids.length < 2) return res;
  const E = Object.fromEntries(all.map((e) => [e.id, normalizeEstate(e)]));
  const pick = (key, cands, fit) => {
    const named = cands.filter((id) => streetWords(E[id]).some((w) => key.toLowerCase().includes(w)));
    if (named.length) return named[0];
    return cands.find((id) => fit(E[id])) || cands[0];
  };
  const groups = {};
  for (const id of ids) for (const u of res[id].udgifter) if (/^bank|^mail/.test(u.kilde || "")) (groups[`u|${u.kategori}|${Math.round(num(u.beloeb) / 25)}`] ||= []).push([id, u]);
  for (const id of ids) for (const l of res[id].laan) if (!l.restgaeld) (groups[`l|${l.laangiver}|${Math.round(num(l.ydelse) / 50)}`] ||= []).push([id, l]);
  for (const id of ids) for (const n of res[id].leje.nye) (groups[`n|${Math.round(n.beloeb / 25)}`] ||= []).push([id, n]);
  const drop = new Set();
  // Fund, som en ANDEN ejendom allerede forklarer (registreret udgift med samme navn, prisændring, lån, lejer) → væk
  const near = (a, b, pct) => num(a) && num(b) && Math.abs(num(a) - num(b)) <= Math.max(50, num(b) * pct);
  const GENERIC = new Set([...Object.values(CATS).join(" ").toLowerCase().match(/[a-zæøå]{4,}/g), "aconto", "opkrævning", "betaling", "regning", "husforsikring", "bygningsforsikring", "forsyning", "kommune"]);
  const nameHit = (u, txt) => (String(u.navn || "").toLowerCase().match(/[a-zæøå]{4,}/g) || []).filter((w) => !GENERIC.has(w)).some((w) => txt.toLowerCase().includes(w));
  for (const id of ids) {
    const others = ids.filter((o) => o !== id), r = res[id];
    for (const u of r.udgifter) if (u.kilde === "bank" && others.some((o) => E[o].udgifter.some((x) => x.kategori === u.kategori && nameHit(x, u.navn)) || (res[o].aendringer || []).some((c) => norm(c.bank) === norm(u.navn)))) drop.add(u);
    for (const l of r.laan) if (!l.restgaeld && others.some((o) => E[o].laan.some((x) => near(x.ydelse, l.ydelse, 0.03) || (l.laangiver && x.laangiver === l.laangiver && !x.ydelse)))) drop.add(l);
    for (const n of r.leje.nye) if (others.some((o) => E[o].indtaegter.some((x) => near(x.beloeb, n.beloeb, 0.03) || (x.lejer && nameWords(x.lejer).some((w) => String(n.lejer).toLowerCase().includes(w)))))) drop.add(n);
  }
  for (const [k, list] of Object.entries(groups)) {
    if (list.length < 2) continue;
    const [kind] = k.split("|"), item = list[0][1], txt = `${item.navn || ""} ${item.lejer || ""} ${item.kilde || ""}`;
    const owner = pick(txt, list.map(([id]) => id), kind === "u" ? (e) => !e.udgifter.some((u) => u.kategori === item.kategori)
      : kind === "l" ? (e) => e.laan.some((l) => l.laangiver && l.laangiver === item.laangiver) || !e.laan.length : (e) => ["udlejning", "erhverv", "sommerhus"].includes(e.type) && !e.indtaegter.length);
    for (const [id, x] of list) if (id !== owner) drop.add(x);
  }
  for (const id of ids) {
    const r = res[id];
    res[id] = { ...r, udgifter: r.udgifter.filter((x) => !drop.has(x)), laan: r.laan.filter((x) => !drop.has(x)), leje: { ...r.leje, nye: r.leje.nye.filter((x) => !drop.has(x)) } };
  }
  return res;
}
