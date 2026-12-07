// "Som Claude": Jarvis afgør selv, hvornår den skal søge på nettet, og kan køre kode for at regne/analysere præcist.
// Rene funktioner uden DOM (tests/smart.test.js). Kørslen af koden ligger i analysis-ui.js.

const B = "(?<![\\p{L}\\p{N}])";
const E = "(?![\\p{L}\\p{N}])";
const rx = (words, flags = "iu") => new RegExp(`${B}(${words})${E}`, flags);

// ---------------- Selv-søgning ----------------
// Spørgsmål om noget, der ændrer sig (priser, nyheder, hvem der har en post, åbningstider, regler "nu"), eller
// navngivne produkter/versioner – dér gætter modellen ellers ud fra gammel viden.
const NOW = rx("i dag|i går|lige nu|nu|aktuel|aktuelle|aktuelt|seneste|nyeste|nyheder|nyhed|denne uge|i år|i morgen|current|latest|today|news|stadig|endnu|for tiden|p\\.t\\.|pt");
const FAST = rx("pris|priser|prisen|koster|kurs|kursen|aktie|aktien|aktiekurs|bitcoin|krypto|rente|renten|inflation|valuta|vejret|vejrudsigt|åbningstid|åbningstider|åbent|lukket|billetter|udsalg|tilbud på|lagerstatus|på lager|resultat|resultater|stilling|kamp|valg|valget|meningsmåling|ceo|direktør|minister|statsminister|formand|borgmester|præsident|træner");
const RULES = rx("gælder|gældende|lov|loven|regler|reglerne|bekendtgørelse|krav|kravene|frist|fristen|sats|satser|satsen|fradrag|tilskud|støtte|afgift|moms|skat|skattesats|grænse|grænsen|takst|takster");
const YEAR = /(?<!\d)20(2[5-9]|3\d)(?!\d)/;
const WHO = /^(hvem er|hvem ejer|hvem leder|hvem vandt|hvad skete|hvad sker der|hvornår åbner|hvornår lukker|hvornår er|er .{2,40} (død|lukket|gået konkurs|stadig))/i;
const PRODUCT = /\b(iphone|ipad|macbook|galaxy|pixel|playstation|xbox|tesla|gpt-?\d|claude|gemini|llama|windows 1\d|ios \d\d|macos|android \d\d|rtx ?\d{4})\b/i;
const NO = rx("hvordan laver|opskrift|skriv|oversæt|forklar|hvad betyder|beregn|regn ud|digt|historie|joke|hej|tak");
const TIMELESS = rx("definition|hvad er forskellen på|matematik|ligning|grammatik");

/** Skal Jarvis selv søge på nettet før svaret? */
export function needsWeb(text) {
  const t = String(text || "").trim();
  if (t.length < 8 || t.length > 600) return false;
  if (/```/.test(t)) return false;
  if (TIMELESS.test(t)) return false;
  let score = 0;
  if (NOW.test(t)) score += 2;
  if (FAST.test(t)) score += 2;
  if (RULES.test(t) && (NOW.test(t) || YEAR.test(t) || /\?$/.test(t))) score += 2;
  if (YEAR.test(t)) score += 1;
  if (WHO.test(t)) score += 3;
  if (PRODUCT.test(t)) score += 2;
  if (NO.test(t) && score < 4) score -= 2;
  return score >= 3;
}

/** Søgeord til nettet: fyldord væk, årstal bevares, højst 12 ord. */
export function webQuery(text) {
  const stop = new Set("hvad hvem hvor hvordan hvornår hvilken hvilke er det den de der jeg du vi man kan skal vil må gerne lige nu mig dig os en et og eller i på til af for med om at som har have hvis så også bare lidt meget please tak".split(" "));
  const words = String(text || "").replace(/[?!.,;:"“”()]/g, " ").split(/\s+/).filter(Boolean);
  const kept = words.filter((w) => !stop.has(w.toLowerCase()));
  return (kept.length >= 2 ? kept : words).slice(0, 12).join(" ");
}

// ---------------- Analyse: kode, der køres ----------------
const NUM = new RegExp(`${B}(${"beregn|beregne|regn|regne|udregn|udregne|hvor meget|hvor mange|gennemsnit|median|sum|summen|procent|procentdel|statistik|analysér|analyser|analysere|analyse|sammenlign|sorter|sortér|top \\d+|fordeling|vækst|afkast|rente|renters rente|tilbagebetaling|budget|amortisering|ydelse|kvadratmeter|m2|m²|m3|m³|volumen|areal|simulér|simuler|tæl|tælle|optæl|hyppigst|trend|graf over|korrelation"})`, "iu");   // præfiks: "gennemsnittet", "beregningen"
const DATA = /\.(csv|tsv|json|xlsx?|txt)$/i;

/** Skal modellen have lov til at køre kode i denne besked? */
export function wantsAnalysis(text, files = []) {
  const t = String(text || "");
  if ((files || []).some((f) => DATA.test(f?.name || "")) && (NUM.test(t) || !t.trim())) return true;
  if (!NUM.test(t)) return false;
  return /\d/.test(t) || (files || []).length > 0 || /data|tal|liste|tabel|regneark/i.test(t);
}

export const RUN_RULE = `ANALYSE-VÆRKTØJ: Skal du regne præcist, analysere data eller tjekke noget med tal, så skriv JavaScript i ÉN kodeblok med sproget \`js-kør\`:
\`\`\`js-kør
const r = 1250000 * 0.045 / 12; console.log(r.toFixed(2));
\`\`\`
Koden køres med det samme (ingen DOM, intet net, højst 8 sek.), og du får det, der skrives med console.log, tilbage – derefter skriver du det endelige svar. Vedhæftede tekstfiler findes i FILES (array af { name, text }); CSV kan læses med parseCSV(text) → array af objekter. Gæt aldrig tal, du kan regne ud. Skriv ingen tekst efter kodeblokken – vent på resultatet.`;

const RUN = /```(?:js-kør|js-kor|js-run|javascript-kør|kør-js)[^\n]*\n([\s\S]*?)```/i;
/** Første kodeblok, der skal køres, og teksten før den. */
export function findRun(text) {
  const s = String(text || ""), m = s.match(RUN);
  if (!m) return null;
  return { code: m[1].replace(/\s+$/, ""), before: s.slice(0, m.index).trim(), after: s.slice(m.index + m[0].length).trim(), raw: m[0] };
}

const clip = (s, n) => (s.length > n ? s.slice(0, n) + `\n… (${s.length - n} tegn mere)` : s);
/** Kørsel → markdown i svaret (kodeblok "analyse" + "resultat"; boblen folder dem sammen til ét kort). */
export function runMarkdown(code, res) {
  const out = res.error ? `FEJL: ${res.error}${res.out ? "\n" + res.out : ""}` : res.out || "(intet skrevet med console.log)";
  return "```analyse\n" + code + "\n```\n```resultat\n" + clip(out, 3000) + "\n```";
}

/** Beskeden til modellen efter kørslen. */
export function resultPrompt(res, round, maxRounds) {
  const out = res.error ? `Koden fejlede: ${res.error}${res.out ? "\nUdskrift før fejlen:\n" + res.out : ""}` : res.out || "(koden skrev intet med console.log)";
  const more = round < maxRounds ? "Hvis koden fejlede eller du mangler noget, må du køre én rettet js-kør-blok mere. Ellers:" : "Du kan ikke køre mere kode.";
  return `RESULTAT af din kode (kørsel ${round}):\n${clip(out, 4000)}\n\n${more} Skriv nu det endelige svar til brugeren på dansk ud fra resultatet. Gentag ikke koden, og nævn ikke "console.log".`;
}

/** Simpel CSV-læser (komma eller semikolon, citationstegn, danske decimaltal bevares som tekst). Bruges også inde i kørslen. */
export function parseCSV(text) {
  const s = String(text || "").replace(/^﻿/, "");
  const first = s.split("\n")[0] || "";
  const sep = (first.match(/;/g) || []).length > (first.match(/,/g) || []).length ? ";" : first.includes("\t") ? "\t" : ",";
  const rows = []; let row = [], cell = "", q = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) { if (c === '"' && s[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') q = false; else cell += c; continue; }
    if (c === '"') q = true;
    else if (c === sep) { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && s[i + 1] === "\n") i++; row.push(cell); rows.push(row); row = []; cell = ""; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  const clean = rows.filter((r) => r.some((x) => x.trim() !== ""));
  if (clean.length < 2) return [];
  const head = clean[0].map((h, i) => h.trim() || `kolonne${i + 1}`);
  return clean.slice(1).map((r) => Object.fromEntries(head.map((h, i) => {
    const v = (r[i] ?? "").trim();
    const n = /^-?\d{1,3}(\.\d{3})*(,\d+)?$|^-?\d+(,\d+)?$/.test(v) && sep === ";" ? Number(v.replace(/\./g, "").replace(",", ".")) : /^-?\d+(\.\d+)?$/.test(v) ? Number(v) : v;
    return [h, n];
  })));
}
