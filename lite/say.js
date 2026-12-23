// Sådan siger folk det → sådan forstår Jarvis det. "Jeg vil gerne have, at du tegner en raket" → "tegn en raket".
// Rene funktioner, uden AI. Bruges kun til at finde ud af, HVOR sætningen hører til (og af siderne selv) – chatten får altid de rigtige ord.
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
/** Gør en høflig eller løs sætning til en ordre. Andre sætninger kommer uændret tilbage. */
export function wish(text) {
  const raw = String(text || "").trim(); if (!raw) return "";
  let t = raw.replace(LEAD, "").trim() || raw; let m;
  if ((m = ASK.exec(t))) return `${IMP.get(m[1].toLowerCase())}${t.slice(m[0].length)}`.replace(/\?+$/, "").trim();
  if ((m = WANT.exec(t))) return `lav ${m[1]} ${m[2]}`;
  if ((m = new RegExp(`^${SMALL}(${VERBS})(?=[ .,!?]|$)`, "i").exec(t)) && /^(?:åben|åbne|åbner|tegne|tegner|lave|laver|vise|viser|skrive|skriver)$/i.test(m[1])) return IMP.get(m[1].toLowerCase()) + t.slice(m[0].length);
  return t;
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
