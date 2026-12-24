// Det, Jarvis har lært af Renés egne rettelser: "Tejn Reket" → "tegn en raket". Gemmes i hans indstillinger (følger med på iPhone, iPad og Mac)
// og kun, når han selv retter en sætning. Rene funktioner.
const n = (s) => String(s || "").toLowerCase().replace(/[^\p{L}\p{N} ]+/gu, " ").replace(/\s+/g, " ").trim();
const ORD = /^(?:jeg|du|den|det|de|en|et|er|og|i|på|til|med|af|om|for|som|at|lav|tegn|skriv|vis|åbn|luk|gem|gør|sæt|put|flyt|fjern|tilføj|nej|ja|ikke|min|mit|mine|graf|grafen|dokument|dokumentet|pdf|tegning|tegningen|hus|huset|billede|side|større|mindre|rød|blå|grøn|gul|hvid|sort|stor|lille|ny|nyt|kan|vil|skal|have|over|under|ind|ud|op|ned)$/;
/** Gem en rettelse. Samme fejl to gange erstatter den gamle. Højst 120. */
export function learn(list, fra, til, now = Date.now()) {
  const a = n(fra), b = String(til || "").trim(); if (!a || !b || a === n(b) || a.length > 160 || b.length > 200) return list || [];
  return [{ fra: a, til: b, t: now }, ...(list || []).filter((x) => x.fra !== a)].slice(0, 120);
}
/** Enkelte ord, der altid bliver hørt forkert – kun ord, der ikke selv er almindelige. → Map */
export function words(list) {
  const m = new Map(); for (const x of [...(list || [])].reverse()) { const a = x.fra.split(" "), b = n(x.til).split(" "); if (a.length !== b.length) continue; const d = a.map((w, i) => [w, b[i]]).filter(([p, q]) => p !== q); if (d.length <= 2) for (const [p, q] of d) if (p.length > 2 && !ORD.test(p)) m.set(p, q); }
  return m;
}
/** Ret en sætning ud fra det lærte: først hele sætningen, så enkelte ord. */
export function apply(list, text) {
  if (!list?.length) return text; const t = n(text), hit = list.find((x) => x.fra === t); if (hit) return hit.til;
  const m = words(list); return m.size ? String(text).replace(/\p{L}+/gu, (w) => { const r = m.get(w.toLowerCase()); return r ? (w[0] !== w[0].toLowerCase() ? r[0].toUpperCase() + r.slice(1) : r) : w; }) : text;
}
/** Ligner de to sætninger hinanden nok til, at den ene er en forkert hørt udgave af den anden? 0–1. */
export function alike(a, b) { const x = n(a), y = n(b); if (!x || !y) return 0; let row = Array.from({ length: y.length + 1 }, (_, i) => i); for (let i = 1; i <= x.length; i++) { const r = [i]; for (let j = 1; j <= y.length; j++) r[j] = Math.min(row[j] + 1, r[j - 1] + 1, row[j - 1] + (x[i - 1] === y[j - 1] ? 0 : 1)); row = r; } return 1 - row[y.length] / Math.max(x.length, y.length); }
/** Vælg mellem det, de to modeller hørte: den første, der giver mening – ellers den første. → { text, alt } hvor alt er en anden mulig læsning. */
export function choose(texts, ok) {
  const u = texts.filter((t, i) => t && texts.findIndex((z) => n(z) === n(t)) === i); if (!u.length) return { text: "", alt: "" };
  const i = Math.max(0, u.findIndex((t) => { try { return !!ok(t); } catch { return false; } })), rest = u.filter((_, k) => k !== i); return { text: u[i], alt: rest[0] || "" };
}
