// Sådan siger folk det → sådan forstår Jarvis det. "Jeg vil gerne have, at du tegner en raket" → "tegn en raket".
// Rene funktioner, uden AI. Bruges kun til at finde ud af, HVOR sætningen hører til (og af siderne selv) – chatten får altid de rigtige ord.
import { LIB } from "./sketch-lib.js";
const DO = { tegn: "tegner|tegne|tegnet", mal: "maler|male", skitsér: "skitserer|skitsere", lav: "laver|lave|lavet", åbn: "åbner|åbne|åben|åbnet", skriv: "skriver|skrive|skrevet", vis: "viser|vise|vist", sæt: "sætter|sætte|sat", put: "putter|putte|puttet",
  læg: "lægger|lægge|lagt", gør: "gøre", find: "finder|finde", design: "designer|designe", farv: "farver|farve", flyt: "flytter|flytte|flyttet", gem: "gemmer|gemme|gemt", luk: "lukker|lukke|lukket", tilføj: "tilføjer|tilføje", fjern: "fjerner|fjerne|fjernet",
  hent: "henter|hente|hentet", byg: "bygger|bygge|bygget", skift: "skifter|skifte", gå: "går", træk: "trækker|trække", start: "starter|starte|startet", ret: "retter|rette|rettet", smid: "smider|smide", drej: "drejer|dreje" };
const IMP = new Map(Object.entries(DO).flatMap(([k, v]) => [[k, k], ...v.split("|").map((x) => [x, k])]));
const VERBS = [...IMP.keys()].sort((a, b) => b.length - a.length).join("|");
const SMALL = "(?:(?:lige|også|så|nu|gerne|godt|venligst|bare|måske|først|hurtigt|prøve at|prøv at)[, ]+)*";
const LEAD = /^(?:(?:øh+m?|hm+|altså|jamen|nå|hey|hej|ok|okay|jo|ja|så|nu|jarvis|prøv lige|hør)[,.! ]+)+/i;
// "jeg vil gerne have, at du …", "jeg kunne godt tænke mig, at du …", "kan/kunne/vil/gider du …", "du skal/må …", "det kunne være fedt, hvis du …"
const ASK = new RegExp(`^(?:(?:jeg |vi )(?:vil|ville|kunne|skal|ønsker|vil have|håber)[^.?!]{0,40}?(?:at|til at|om at|hvis)(?: du)?|(?:kan|kunne|vil|ville|gider|må|skal) (?:du|jeg)(?: ikke)?(?: bede dig om at| få dig til at)?|du (?:skal|må|kan|bedes)|(?:det )?(?:kunne|ville) være [^.?!]{2,20}?(?:hvis|at) du(?: kunne| ville)?|tag og|prøv at|lad os)[, ]+${SMALL}(${VERBS})(?=[ .,!?]|$)`, "i");
// "jeg vil gerne have en graf over …" → "lav en graf over …"
const WANT = /^(?:jeg|vi) (?:vil|ville|kunne|skal|ønsker)(?: (?:gerne|godt|lige|også))*(?: (?:have|bruge|se|tænke mig|have lavet|have tegnet))? (en|et) ((?:ny |nyt |3d[- ]?|lille |stor |flot |pæn )*(?:\p{L}*graf|\p{L}*diagram|kurve|lagkage|tabel|3d[- ]?\p{L}*|\p{L}*tegning|skitse|lærred|pdf\S*|dokument|rapport|brev|billede|foto|flyer|plakat|invitation|visitkort)(?=[ .,!?]|$).*)$/iu;
// Sådan staver talegenkendelsen udsagnsordet, når den hører forkert (fra Renés iPhone og iPad, december 2026):
// "Læv en PDF-fil", "Tejn Reket", "Tegnet billede af en raket", "Åben lader".
const HEARD = { lav: "læv|lev|lauv|lauw|laf|lave|laver|lov|løv|lavt|lavet|læve|lag|lab|labe|law|lafe|larv|larve", tegn: "tejn|tejne|tejnet|tejner|tegnet|tegne|tegner|tegns|tegnt|tain|tajn|tein|tegnen|tekn|tæjn|tæn|teng|degn|tegen|tegnede",
  vis: "hvis|viis|viss|wis|hvids", åbn: "åben|åbne|åbner|åbent|oben|åbnet|åbn", skriv: "skrev|skrive|skriver|skriw|skrivt", sæt: "set|sat|sæd|sætter|sætte|cet", design: "designet|decign|desein" };
const FIX1 = new RegExp(`^(?:${Object.values(HEARD).join("|")})(?= )`, "i"), WHICH = new Map(Object.entries(HEARD).flatMap(([k, v]) => v.split("|").map((w) => [w, k])));
// Det skal følges af noget, man kan lave – "hvis du kommer" og "lov mig" er ikke ordrer
const NEXT = { lav: /^ (?:mig )?(?:lige )?(?:en|et|ny|nyt|3d|min|mit|graf|pdf|tegning|billede)\b/i, tegn: /^ (?!op|på|abonnement)\S+/i, vis: /^ (?:mig|mine|min|mit|regninger|opgaver|grafen|tegningen|dokumentet)\b/i, åbn: /^ \S+/i, skriv: /^ (?:mig )?(?:en|et)\b/i, sæt: /^ \S+ (?:ind|over|i|på|til)\b|^ \S+(?: \S+)* (?:ind|over) i\b/i, design: /^ (?:en|et)\b/i };
const THINGS = Object.entries(LIB).flatMap(([k, v]) => v.words.map((w) => [k, w])), KNOWN = new Set(THINGS.map((x) => x[1]));
/** Ret det, talegenkendelsen typisk hører forkert, så ordren kan genkendes. Er sætningen i orden, kommer den uændret tilbage. */
export function repair(text) {
  let t = String(text || "").trim(); const m = FIX1.exec(t);
  if (m) { const w = WHICH.get(m[0].toLowerCase()), rest = t.slice(m[0].length); if (NEXT[w].test(rest)) t = w + rest; }
  // "tegn (et) billede af en raket" / "lav et billede af en raket" = tegn en raket
  t = t.replace(/^(?:tegn|lav)(?: mig)?(?: et| en)? (?:billede|tegning|skitse)(?:t|n|en)? (?:af|med|på) (?=\S)/i, (x) => (/^lav.*(?:tegning|skitse)/i.test(x) ? x : "tegn "));
  // "tegn reket" → "tegn raket": kun tingen lige efter "tegn (en)"
  t = t.replace(/^(tegn (?:en |et |mig en |mig et )?)(\p{L}{5,})(?!\p{L})/iu, (x, a, w) => { const l = w.toLowerCase(); if (KNOWN.has(l)) return x; const k = nearest(l, THINGS); return k ? a + k : x; });
  // "tegn raket" → "tegn en raket"
  t = t.replace(/^tegn (\p{L}+)(?=[ .,!]|$)/iu, (x, w) => (THINGS.some(([k, n]) => n === w.toLowerCase() && (k === n || !/(?:en|et|er)$/.test(n))) ? `tegn en ${w}` : x));
  return t;
}
/** Gør en høflig eller løs sætning til en ordre. Andre sætninger kommer uændret tilbage. */
export function wish(text) {
  const raw = String(text || "").trim(); if (!raw) return "";
  let t = raw.replace(LEAD, "").trim() || raw; let m;
  if ((m = ASK.exec(t))) return repair(`${IMP.get(m[1].toLowerCase())}${t.slice(m[0].length)}`.replace(/\?+$/, "").trim());
  if ((m = WANT.exec(t))) return `lav ${m[1]} ${m[2]}`;
  if ((m = new RegExp(`^${SMALL}(${VERBS})(?=[ .,!?]|$)`, "i").exec(t)) && /^(?:åben|åbne|åbner|tegne|tegner|lave|laver|vise|viser|skrive|skriver)$/i.test(m[1])) return IMP.get(m[1].toLowerCase()) + t.slice(m[0].length);
  return repair(t);
}
/** Hvor mange bogstaver er der forskel? */
export function distance(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) { const next = [i]; for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); row = next; }
  return row[b.length];
}
/** Det navn, der ligner det hørte mest – men kun når ét ligner tydeligt mere end de andre. names: [[id, navn], …] → id eller "". */
export function nearest(heard, names) {
  const h = String(heard || "").toLowerCase(); if (h.length < 4) return "";
  const best = new Map(); for (const [id, n] of names) { if (n.length < 5) continue; const d = distance(h, n), max = Math.min(h.length, n.length) >= 7 ? 2 : 1; if (d <= max && d < (best.get(id) ?? 9)) best.set(id, d); }
  const r = [...best].sort((a, b) => a[1] - b[1]); return r.length && (r.length === 1 || r[0][1] < r[1][1]) ? r[0][0] : "";
}
