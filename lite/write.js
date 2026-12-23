// Skriv: Jarvis skriver og designer et dokument, mens du taler – og gemmer det som PDF.
// To måder: "skriv" (AI'en formulerer og bygger videre) og "diktér" (det du siger skrives ordret).
// Rene funktioner (tests/write.test.js). Siden selv ligger i write-ui.js.
import { DESIGNS, DOC_TYPES, cleanDesign, normalizeDoc } from "./docs.js";

const norm = (s) => String(s || "").toLowerCase().replace(/[.!?,;:"'“”]+/g, " ").replace(/\s+/g, " ").trim();
const W1 = "(?![\\p{L}\\p{N}])";
const WHAT = "(?:en |et |mig en |mig et |lige en |lige et )?(?:tekst|dokument|dokumentet|pdf|pdf-dokument|pdf-fil|brev|artikel|notat|rapport|guide|vejledning|indlæg|blogindlæg|referat|beskrivelse|historie|novelle|tale|ansøgning|kontrakt|aftale|manual|essay|stil|opgave)";   // flyers, plakater, invitationer, foldere, CV m.m. → Design-studiet (grafik.js)
const OPEN = new RegExp("^(?:jarvis[, ]+)?(?:kan du |vil du |gider du |lad os |jeg vil gerne |jeg skal |prøv at )?(?:lige |også )?(?:skriv(?:e)?|lav(?:e)?|design(?:e)?|opret(?:te)?|start(?:e)?|diktér|dikter|diktere|sæt op|sætte op|byg(?:ge)?) " + WHAT + W1, "iu");
const OPEN2 = new RegExp("^(?:jarvis[, ]+)?(?:åbn|start) (?:skriveren|skrivesiden|skriv-siden|dokumentet|tekstbehandling(?:en)?|word)" + W1, "iu");
const DICTATE = /^(?:jarvis[, ]+)?(?:diktér|dikter|diktere|skriv ordret|skriv præcis|skriv det jeg siger|tag diktat|start diktat)/i;

/** Skal sætningen åbne Skriv-siden? Ren funktion. */
export function wantsWrite(text) {
  const t = norm(text);
  return OPEN.test(t) || OPEN2.test(t) || DICTATE.test(t);
}

/**
 * Hvad betyder sætningen, når Skriv-siden er åben? Ren funktion.
 * → { mode: "pdf" | "undo" | "new" | "dictate-on" | "dictate-off" | "design" | "stop" | "write" | "none", rest?, tema? }
 */
export function writeIntent(text, { dictating = false } = {}) {
  const t = norm(text);
  if (!t) return { mode: "none" };
  if (/^(?:jarvis )?(?:stop|stop med at lytte|det var det|tak det var det|hold op)$/.test(t)) return { mode: "stop" };
  if (/^(?:jarvis )?(?:stop diktat|stop med at diktere|slut diktat|diktat slut|det var diktatet|tilbage til normal)$/.test(t)) return { mode: "dictate-off" };
  if (DICTATE.test(t)) { const rest = String(text).replace(/^\s*(?:jarvis[, ]+)?(?:diktér|dikter|diktere|skriv ordret|skriv præcis|skriv det jeg siger|tag diktat|start diktat)[:,.\s]*/i, "").trim(); return { mode: "dictate-on", rest }; }
  if (/^(?:jarvis )?(?:fortryd|fortryd det|tilbage|slet det sidste|fjern det sidste)$/.test(t)) return { mode: "undo" };
  if (/^(?:jarvis )?(?:start forfra|nyt dokument|ny tekst|tomt dokument|ryd det hele|slet det hele)$/.test(t)) return { mode: "new" };
  if (/(?:^|\s)(?:gem|lav|eksportér|eksporter|print|udskriv|send)(?: den| det| dokumentet| teksten)?(?: som| til| i)? (?:en )?pdf(?:\s|$)/.test(t) || /^(?:jarvis )?(?:pdf|print|udskriv|udskriv det|gem som pdf|gem det)$/.test(t)) return { mode: "pdf" };
  const theme = Object.keys(DESIGNS).find((k) => new RegExp(`(?:^|\\s)(?:${k}|${DESIGNS[k].label.toLowerCase()})(?:t|e)?(?:\\s|$)`).test(t));
  if (theme && /(?:design|stil|udseende|tema|gør den|gør det|lav den|lav det|skift)/.test(t) && t.split(" ").length <= 8) return { mode: "design", tema: theme };
  if (dictating) return { mode: "dictate", rest: String(text).trim() };
  return { mode: "write" };
}

/** Et tomt dokument at starte på. Ren funktion. */
export const blankDoc = (now = Date.now()) => normalizeDoc({ title: "Nyt dokument", type: "rapport", sections: [], design: { tema: "moderne" } }, { now });

/**
 * Diktat: skriv sætningen ordret i det sidste tekstafsnit (eller et nyt). Små kommandoer: "ny overskrift X", "nyt afsnit",
 * "ny linje", "punkt X" (liste), "slet sidste sætning". Returnerer et nyt dokument. Ren funktion.
 */
export function dictate(doc, said, now = Date.now()) {
  const d = { ...doc, sections: doc.sections.map((s) => ({ ...s, items: s.items ? [...s.items] : s.items })), updatedAt: now };
  const raw = String(said || "").trim(); if (!raw) return d;
  const t = norm(raw);
  const last = d.sections[d.sections.length - 1];
  let m;
  if ((m = raw.match(/^\s*(?:ny |nyt )?(?:overskrift|kapitel|afsnit med overskriften)[:,.\s]+(.+)$/i)) && !/^(?:nyt afsnit)$/i.test(t)) { d.sections.push({ kind: "text", title: cap(m[1]).replace(/[.!]$/, ""), md: "" }); return d; }
  if (/^(?:nyt afsnit|ny paragraf)$/.test(t)) { d.sections.push({ kind: "text", title: "", md: "" }); return d; }
  if (/^(?:ny linje|linjeskift)$/.test(t)) { if (last?.kind === "text") last.md = (last.md || "") + "\n"; return d; }
  if (/^(?:slet sidste sætning|slet den sidste sætning|fjern sidste sætning)$/.test(t)) {
    if (last?.kind === "text" && last.md) last.md = last.md.replace(/\s*[^.!?\n]+[.!?]?\s*$/, "").trimEnd();
    else if (last?.items?.length) last.items.pop();
    return d;
  }
  if ((m = raw.match(/^\s*(?:punkt|nyt punkt|ny linje i listen)[:,.\s]+(.+)$/i))) {
    if (last?.kind === "list") last.items.push(cap(m[1])); else d.sections.push({ kind: "list", title: "", items: [cap(m[1])] });
    return d;
  }
  if (last?.kind === "text") last.md = [last.md, cap(raw)].filter(Boolean).join(last.md && !/\n$/.test(last.md) ? " " : "");
  else d.sections.push({ kind: "text", title: "", md: cap(raw) });
  return d;
}
const cap = (s) => { const x = String(s || "").trim(); return x ? x[0].toUpperCase() + x.slice(1) : x; };

/** Dokumentet kort beskrevet til AI'en: afsnit med nummer, så den kan rette i dem. Ren funktion. */
export function describeDoc(doc) {
  const parts = doc.sections.map((s, i) => {
    const body = s.md || (s.items || []).map((x) => (Array.isArray(x) ? x.join(": ") : x)).join(" | ") || (s.rows || []).map((r) => r.join(" / ")).join(" | ");
    return `${i + 1}. [${s.kind}] ${s.title ? `"${s.title}" ` : ""}${String(body || "").replace(/\s+/g, " ").slice(0, 220)}`;
  });
  const design = doc.design ? `${doc.design.tema}, farve ${doc.design.farve}${doc.design.forside ? ", forside" : ""}` : "klassisk";
  return `Titel: ${doc.title}${doc.subtitle ? `\nUndertitel: ${doc.subtitle}` : ""}\nType: ${doc.type}\nDesign: ${design}\nAfsnit:\n${parts.join("\n") || "(ingen endnu)"}`.slice(0, 9000);
}

/** Beskeder til AI'en: én sætning → små ændringer i JSON. Ren funktion. */
export function writePrompt(doc, said) {
  const sys = `Du skriver og designer et dokument på dansk, mens brugeren taler. Én sætning ad gangen.
Svar KUN med JSON med det, der skal ændres:
{"title":"…","subtitle":"…","type":"${Object.keys(DOC_TYPES).filter((k) => k !== "metode").join("|")}",
 "design":{"tema":"${Object.keys(DESIGNS).join("|")}","farve":"#rrggbb","forside":true|false},
 "add":[afsnit],"update":[{"nr":2, …felter der ændres}],"remove":[3],"cover_query":"engelske søgeord til forsidebillede"}
Afsnit: {"kind":"text","title":"…","md":"tekst i markdown"} · {"kind":"list","title":"…","items":["…"]} · {"kind":"steps","items":[…]}
· {"kind":"facts","items":[["Navn","Værdi"]]} · {"kind":"table","head":["…"],"rows":[["…"]]} · {"kind":"quote","md":"…"} · alle kan have "image_query":"engelske søgeord".
Et nyt afsnit kan have "efter":nr for at blive sat ind efter afsnit nr (ellers sidst).
Regler:
- Byg VIDERE på dokumentet. Ret eksisterende afsnit med "update" (brug deres nr) – skriv aldrig det hele igen.
- Første gang: giv dokumentet titel og 2-5 velskrevne afsnit, der passer til det brugeren beder om.
- Skriv godt, konkret, levende dansk. Ingen pladsholdere som [Navn] – brug det brugeren siger, ellers neutralt.
- Design kun når brugeren nævner udseende, farver, skrift, forside eller "flot".`;
  return [{ role: "system", content: sys }, { role: "user", content: `${describeDoc(doc)}\n\nBrugeren siger: "${String(said || "").slice(0, 800)}"` }];
}

/**
 * Læg AI'ens ændringer oven på dokumentet. Afsnit renses af normalizeDoc (intet HTML slipper igennem).
 * Returnerer { doc, changed: [afsnits-index], added: [index] }. Ren funktion.
 */
export function applyWriteOps(doc, ops, now = Date.now()) {
  const res = { doc: { ...doc, sections: [...doc.sections], updatedAt: now }, changed: [], added: [] };
  if (!ops || typeof ops !== "object") return res;
  const d = res.doc;
  const clean = (sec) => normalizeDoc({ sections: [sec] }).sections[0] || null;
  if (typeof ops.title === "string" && ops.title.trim()) d.title = ops.title.trim().slice(0, 160);
  if (typeof ops.subtitle === "string") d.subtitle = ops.subtitle.trim().slice(0, 240);
  if (ops.type && DOC_TYPES[ops.type] && ops.type !== "metode") d.type = ops.type;
  if (ops.design) d.design = cleanDesign({ ...(d.design || {}), ...ops.design }) || d.design;
  if (typeof ops.cover_query === "string" && ops.cover_query.trim()) d.coverQuery = ops.cover_query.trim().slice(0, 80);
  const removeIdx = new Set((Array.isArray(ops.remove) ? ops.remove : []).map((n) => Number(n) - 1).filter((i) => i >= 0 && i < d.sections.length));
  for (const u of Array.isArray(ops.update) ? ops.update : []) {
    const i = Number(u?.nr) - 1; if (!(i >= 0 && i < d.sections.length) || removeIdx.has(i)) continue;
    const merged = clean({ ...d.sections[i], ...u, md: u.md ?? u.text ?? d.sections[i].md, image_query: u.image_query ?? d.sections[i].imageQuery, image: u.image ?? d.sections[i].image });
    if (merged) { d.sections[i] = merged; res.changed.push(i); }
  }
  d.sections = d.sections.filter((_, i) => !removeIdx.has(i));
  const shift = (i) => i - [...removeIdx].filter((r) => r < i).length;
  res.changed = res.changed.filter((i) => !removeIdx.has(i)).map(shift);
  let offset = 0;
  for (const a of Array.isArray(ops.add) ? ops.add : []) {
    if (d.sections.length >= 60) break;
    const s = clean(a); if (!s) continue;
    const after = Number(a?.efter ?? a?.after);
    const at = Number.isFinite(after) && after >= 0 && after <= d.sections.length ? shift(after) + offset : d.sections.length;
    d.sections.splice(at, 0, s); res.added.push(at);
    if (at < d.sections.length - 1) { res.changed = res.changed.map((i) => (i >= at ? i + 1 : i)); offset++; }
  }
  return res;
}

/** Filnavn til PDF/HTML. Ren funktion. */
export const docFileName = (doc) => String(doc.title || "dokument").replace(/[^\p{L}\p{N} ._-]+/gu, "").trim().slice(0, 80) || "dokument";

/** "Åbn i design-studiet", "lav det om til et design", "design det i canva" … Ren funktion. */
export const wantsToDesign = (text) => /(?:design-?studie|\bcanva\b|(?:lav|gør|lave) (?:det|den|dokumentet) (?:om )?til (?:et )?design|design (?:det|den|dokumentet) (?:frit|selv))/i.test(String(text || ""));
