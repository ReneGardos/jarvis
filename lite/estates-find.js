// Find ejendommens udgifter automatisk: tjekliste over alle typiske udgifter, og forslag fundet i mail, bankudtog (CSV),
// PDF/foto og indsat tekst. Brugeren vælger, hvad der lægges ind – intet gemmes uden et tryk.
// Rene funktioner øverst (testes i node); net/AI kommer ind som deps.
import { CATS, FREQ, LENDERS, LOAN_TYPES, guessCategory, guessLoanType, normalizeEstate, num, perYear } from "./estates.js";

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
    const navn = l.replace(AMT, "").replace(/(?<![\p{L}])(kr\.?|dkk|i alt|pr\.?\s*(md|mdr|måned|kvartal|halvår|år)|om (året|måneden|kvartalet)|i (kvartalet|måneden)|månedlig\w*|kvartalsvis|halvårlig\w*|årlig\w*|hver måned)(?![\p{L}])|\/\s*(md|mdr|år|kvt)/giu, " ")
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
export function recurringFromTransactions(txs, estate = null) {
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
  return out.sort((a, b) => perYear(b.beloeb, b.frekvens) - perYear(a.beloeb, a.frekvens));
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

/** Søg i mailen efter ejendommens udgifter. deps: { api, generate? }. Returnerer forslag. */
export async function fromMail(e, deps, { max = 8 } = {}) {
  const adr = (e.adresse || "").split(",")[0];
  const qs = [...MAIL_QUERIES, ...(adr ? [adr] : [])];
  const seen = new Map();
  for (const q of qs) {
    try { for (const m of await deps.api(`/api/mail/inbox?${new URLSearchParams({ q, limit: 5 })}`)) if (!seen.has(m.uid)) seen.set(m.uid, m); } catch (err) { if (/404|Ingen mailkonto/i.test(err.message || "")) throw new Error("Ingen mail forbundet – forbind den under Mail"); }
  }
  const msgs = [...seen.values()].sort((a, b) => String(b.date || "").localeCompare(String(a.date || ""))).slice(0, max);
  const out = [];
  for (const m of msgs) {
    try {
      const full = await deps.api(`/api/mail/message/${encodeURIComponent(m.uid)}`);
      const text = `${full.subject || m.subject || ""}\n${full.from_name || m.from_name || ""}\n${full.text || full.body || ""}`;
      let found = extractFromText(text, `mail: ${(m.subject || "").slice(0, 40)}`);
      if (!found.length && deps.generate) found = await extractWithAI(text, deps.generate, `mail: ${(m.subject || "").slice(0, 40)}`);
      out.push(...found);
    } catch { /* spring mailen over */ }
  }
  return out;
}

// ---------------- Fil (PDF/foto/CSV/tekst) ----------------
let _pdfjs = null;
async function pdfText(file) {
  if (!_pdfjs) {
    _pdfjs = await import("https://cdn.jsdelivr.net/npm/pdfjs-dist@4.7.76/build/pdf.min.mjs");
    _pdfjs.GlobalWorkerOptions.workerSrc = "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.7.76/build/pdf.worker.min.mjs";
  }
  const doc = await _pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
  let out = "";
  for (let p = 1; p <= Math.min(doc.numPages, 20); p++) { const tc = await (await doc.getPage(p)).getTextContent(); out += tc.items.map((it) => it.str).join(" ") + "\n"; }
  return out.trim();
}
function imgDataUrl(file, max = 1400) {
  return new Promise((res, rej) => { const img = new Image(); img.onload = () => { const s = Math.min(1, max / Math.max(img.width, img.height)); const c = document.createElement("canvas"); c.width = Math.round(img.width * s); c.height = Math.round(img.height * s); c.getContext("2d").drawImage(img, 0, 0, c.width, c.height); res(c.toDataURL("image/jpeg", 0.85)); }; img.onerror = () => rej(new Error("Kunne ikke læse billedet")); img.src = URL.createObjectURL(file); });
}

/** Læs en fil og find udgifter. CSV = bankudtog; PDF/tekst = regning/police; foto = AI læser teksten. */
export async function fromFile(file, e, deps = {}) {
  const name = file.name || "fil";
  if (/\.csv$/i.test(name) || file.type === "text/csv") return { kind: "bank", items: recurringFromTransactions(parseBankCsv(await file.text()), e) };
  const text = await fileText(file, deps);
  let items = extractFromText(text, name);
  if (deps.generate && items.length < 2) { const ai = await extractWithAI(text, deps.generate, name); items = [...items, ...ai]; }
  return { kind: "dokument", items };
}

async function fileText(file, deps = {}) {
  const name = file.name || "fil";
  let text = "";
  if (/^image\//.test(file.type)) {
    if (!deps.generate) throw new Error("AI'en er ikke klar til at læse billeder");
    text = await deps.generate([{ role: "system", content: "Skriv al tekst på billedet af dokumentet (regning, police, låneopgørelse) af præcist – især beløb, procentsatser, perioder og afsender. Kun teksten." },
      { role: "user", content: [{ type: "text", text: "Læs dokumentet." }, { type: "image_url", image_url: { url: await imgDataUrl(file) } }] }], { max_tokens: 1200, temperature: 0 });
  } else if (/\.pdf$/i.test(name) || file.type === "application/pdf") text = await pdfText(file);
  else text = await file.text();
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
    const ydelse = KR(new RegExp(`(?:terminsydelse|ydelse|at betale|månedlig betaling|kvartalsvis betaling)[^\\d%]{0,30}?${NUM}\\s*(?:kr|dkk)`, "i"), p);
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

/** Søg i mailen efter lånene. */
export async function loansFromMail(e, deps, { max = 8 } = {}) {
  const seen = new Map();
  for (const q of LOAN_QUERIES) {
    try { for (const m of await deps.api(`/api/mail/inbox?${new URLSearchParams({ q, limit: 4 })}`)) if (!seen.has(m.uid)) seen.set(m.uid, m); } catch (err) { if (/404|Ingen mailkonto/i.test(err.message || "")) throw new Error("Ingen mail forbundet – forbind den under Mail"); }
  }
  const out = [];
  for (const m of [...seen.values()].sort((a, b) => String(b.date || "").localeCompare(String(a.date || ""))).slice(0, max)) {
    try {
      const full = await deps.api(`/api/mail/message/${encodeURIComponent(m.uid)}`);
      const text = `${full.subject || ""}\n${full.from_name || ""}\n${full.text || ""}`;
      let found = extractLoans(text, `mail: ${(m.subject || "").slice(0, 40)}`);
      if (!found.length && deps.generate && /rente|restgæld|ydelse/i.test(text)) found = await extractLoansWithAI(text, deps.generate, `mail: ${(m.subject || "").slice(0, 40)}`);
      out.push(...found);
    } catch { /* spring over */ }
  }
  return out;
}

/** Læs fil for lån: CSV = bankudtog, PDF/foto/tekst = låneopgørelse. */
export async function loansFromFile(file, deps = {}) {
  if (/\.csv$/i.test(file.name || "") || file.type === "text/csv") return loansFromTransactions(parseBankCsv(await file.text()));
  const text = await fileText(file, deps);
  let items = extractLoans(text, file.name);
  if (!items.length && deps.generate) items = await extractLoansWithAI(text, deps.generate, file.name);
  return items;
}


// ---------------- Banken direkte (Enable Banking via Forbindelser) ----------------
/** Bankposteringer fra den forbundne bank (kun læsning). deps.api = account.api. Kaster med en forståelig besked. */
export async function bankTransactions(deps, dage = 400) {
  let conns = [];
  try { conns = await deps.api("/api/connect"); } catch (err) { throw new Error(/404/.test(err.message || "") ? "Serveren kender ikke bankforbindelser endnu – prøv igen senere" : err.message); }
  const bank = (conns || []).find((c) => c.kind === "bank" && c.status !== "login");
  if (!bank) throw new Error("Banken er ikke forbundet – forbind den under Kom i gang → Bank (MitID, kun læseadgang)");
  const r = await deps.api("/api/connect/call", { method: "POST", body: { conn: bank.id, tool: "bank_transactions", args: { dage } } });
  let rows = [];
  try { rows = JSON.parse(r.text || "[]"); } catch { throw new Error("Banken svarede ikke med posteringer"); }
  return rows.map((x) => ({ dato: String(x.dato || "").slice(0, 10), tekst: `${x.modpart || ""} ${x.tekst || ""}`.trim().slice(0, 120), beloeb: Number(x.beloeb) || 0 })).filter((x) => x.dato && x.beloeb);
}
