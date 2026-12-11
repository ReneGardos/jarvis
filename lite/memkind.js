// Hukommelsens klassificering (rene funktioner): hvad slags oplysning er det, hvor sikker er den, og hvor længe gælder den.
//   kind:      person · firma · projekt · praeference · midlertidig  (midlertidig udløber efter 7 dage)
//   certainty: bekræftet (brugeren skrev det selv eller har bekræftet det) · sagt (brugeren sagde det i en samtale)
//              · antaget (assistenten sluttede det – bruges som antagelse, ikke som fakta)
//   source:    manuel · samtale · værktøj
// Ældre minder uden felterne regnes som: manuelt tilføjede = bekræftet, automatisk lærte = sagt.
export const KINDS = { person: "Om dig", firma: "Firma", projekt: "Projekt", praeference: "Præference", midlertidig: "Midlertidig" };
export const CERTAINTY = { bekraeftet: "Bekræftet", sagt: "Du sagde det", antaget: "Antagelse" };
export const TEMP_DAYS = 7;
const DAY = 86_400_000;

const KIND_ALIAS = { person: "person", personlig: "person", privat: "person", firma: "firma", virksomhed: "firma", business: "firma",
  projekt: "projekt", project: "projekt", praeference: "praeference", "præference": "praeference", preference: "praeference",
  midlertidig: "midlertidig", temporary: "midlertidig", temp: "midlertidig" };
const CERT_ALIAS = { sagt: "sagt", stated: "sagt", said: "sagt", antaget: "antaget", inferred: "antaget", assumed: "antaget", "bekræftet": "bekraeftet", bekraeftet: "bekraeftet" };

/** Et udtrukket minde fra modellen (streng eller objekt) → {content, kind, certainty} eller null. */
export function fromExtracted(x) {
  if (typeof x === "string") return x.trim().length > 8 ? { content: x.trim().slice(0, 300), kind: "person", certainty: "sagt" } : null;
  if (!x || typeof x !== "object") return null;
  const content = String(x.text || x.content || "").trim();
  if (content.length <= 8) return null;
  const kind = KIND_ALIAS[String(x.type || x.kind || "").toLowerCase()] || "person";
  const certainty = CERT_ALIAS[String(x.sikkerhed || x.certainty || "").toLowerCase()] === "antaget" ? "antaget" : "sagt";   // modellen kan aldrig selv "bekræfte"
  return { content: content.slice(0, 300), kind, certainty };
}

/** Udfyld felterne på et minde (også ældre). Ændrer ikke originalen. */
export function classify(m = {}) {
  const kind = KINDS[m.kind] ? m.kind : "person";
  const certainty = CERTAINTY[m.certainty] ? m.certainty : m.auto ? "sagt" : "bekraeftet";
  const source = m.source || (m.auto ? "samtale" : "manuel");
  const expiresAt = m.expiresAt || (kind === "midlertidig" ? (Number(m.createdAt) || Date.now()) + TEMP_DAYS * DAY : null);
  return { ...m, kind, certainty, source, expiresAt };
}

export const isExpired = (m, now = Date.now()) => { const c = classify(m); return !!c.expiresAt && c.expiresAt <= now; };

/** Linjen i systemteksten: antagelser og midlertidige mærkes, så modellen ikke bruger dem som sikre fakta. */
export function contextLine(m) {
  const c = classify(m);
  const tags = [c.certainty === "antaget" ? "antagelse – ikke bekræftet" : "", c.kind === "midlertidig" ? "midlertidigt" : ""].filter(Boolean);
  return `- ${c.content}${tags.length ? ` (${tags.join(", ")})` : ""}`;
}

/** Linjen under mindet i listen. */
export function badgeText(m, now = Date.now()) {
  const c = classify(m);
  const parts = [KINDS[c.kind], CERTAINTY[c.certainty], c.source === "manuel" ? "tilføjet af dig" : c.source === "værktøj" ? "gemt af en agent" : "lært i en samtale"];
  if (c.expiresAt) parts.push(c.expiresAt <= now ? "udløbet" : `udløber ${new Date(c.expiresAt).toLocaleDateString("da-DK", { day: "numeric", month: "short" })}`);
  return parts.join(" · ");
}

/** Fjern udløbne minder (fastgjorte bliver). → {kept, removed} */
export function prune(list = [], now = Date.now()) {
  const kept = [], removed = [];
  for (const m of list) (isExpired(m, now) && !m.pinned ? removed : kept).push(m);
  return { kept, removed };
}

export const EXTRACT_PROMPT = `Udtræk varige, nyttige oplysninger om BRUGEREN fra samtalen (præferencer, fakta om brugerens arbejde/firma/liv, projekter, beslutninger, planer, personer).
Ignorer småsnak og ting assistenten sagde. For hver: "type" er person, firma, projekt, praeference eller midlertidig (gælder kun de næste dage),
og "sikkerhed" er "sagt" hvis brugeren selv sagde det, eller "antaget" hvis du slutter det.
Svar KUN med JSON: {"memories": [{"text": "kort selvstændig sætning", "type": "…", "sikkerhed": "…"}]} – tom liste hvis intet.`;
