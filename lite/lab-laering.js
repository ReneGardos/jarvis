// Jarvis Labs – det, Jarvis lærer af arbejdet: dine faste regler, det, du plejer at vælge, og de fejl, han selv har lavet før.
// Rene funktioner over listen state.labLaert. Hver post: { id, slags: "regel"|"vane"|"erfaring", tekst, ord, n, t, updatedAt, ... }
import { noegle } from "./lab-bibliotek.js";
import { MATERIALER } from "./lab-mat.js";
const tx = (v, n) => String(v ?? "").replace(/[<>\n]/g, " ").replace(/\s+/g, " ").trim().slice(0, n), nyId = () => "l" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const loft = (L) => { const R = L.filter((x) => x.slags === "regel").slice(0, 40), A = L.filter((x) => x.slags !== "regel").sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 120); return [...R, ...A]; };
/** Læg til, eller tæl op, når det er lært før. noegle2 afgør, hvad der er det samme. */
function laeg(L, x, nu) { const i = (L || []).findIndex((q) => q.slags === x.slags && q.id2 === x.id2), g = i >= 0 ? L[i] : null, ny = { id: g?.id || nyId(), t: g?.t || nu, ...x, n: (g?.n || 0) + 1, updatedAt: nu }; return loft([ny, ...(L || []).filter((_, j) => j !== i)]); }
/** "Husk at jeg altid bruger rustfrit" → reglen, ellers null. Kun når der bliver sagt husk, fremover, altid eller aldrig om selve måden at bygge på. */
export function regelI(t) { const s = tx(t, 240), m = s.match(/^(?:hey |ok |jarvis[, ]*)*husk(?: på)?(?:[,:]? at|[,:]|(?= altid| aldrig)) (.+)$/i) || s.match(/^((?:fremover|fra nu af|for fremtiden)[ ,].+)$/i) || s.match(/^((?:jeg (?:vil|bruger|bygger|skal)|du skal|brug|lav|byg) (?:altid|aldrig) .+)$/i); if (!m) return null; const r = m[1].replace(/[.!]+$/, "").trim(); return r.length >= 6 && !/^(?:den|denne|det|dette) (?:udgave|model)/i.test(r) ? r.replace(/^./, (c) => c.toUpperCase()) : null; }
export const laerRegel = (L, tekst, nu = Date.now()) => laeg(L, { slags: "regel", id2: tx(tekst, 240).toLowerCase(), tekst: tx(tekst, 240), ord: [] }, nu);
/** Lær af det, brugeren selv retter: materialeskift og dele, han tager væk. */
export function laerRettelse(L, ting, foer, efter, nu = Date.now()) {
  if (!foer?.dele || !efter?.dele) return L || []; let ud = L || []; const o = noegle(ting), S = new Set(), slaegt = (m) => MATERIALER[m]?.navn;
  if (foer.dele.length === efter.dele.length) foer.dele.forEach((d, i) => { const e = efter.dele[i]; if (e.navn !== d.navn || e.mat === d.mat || !slaegt(e.mat) || !slaegt(d.mat) || S.has(d.mat + e.mat)) return; S.add(d.mat + e.mat); ud = laeg(ud.filter((q) => q.id2 !== `mat:${e.mat}>${d.mat}`), { slags: "vane", id2: `mat:${d.mat}>${e.mat}`, tekst: `Vælger ${slaegt(e.mat)} i stedet for ${slaegt(d.mat)}`, ord: [] }, nu); });
  if (efter.dele.length < foer.dele.length && foer.dele.length - efter.dele.length <= 3) { const E = new Set(efter.dele.map((d) => d.navn)); for (const d of foer.dele) if (!E.has(d.navn) && !S.has(d.navn)) { S.add(d.navn); ud = laeg(ud, { slags: "vane", id2: `vaek:${o.join(" ")}:${d.navn.toLowerCase()}`, tekst: `${tx(ting, 60)}: tager "${tx(d.navn, 40)}" væk`, ord: o }, nu); } }
  return ud;
}
/** Lær af egne fejl: det, kontrollen, billedet eller beregningen fandt, og som blev rettet undervejs. */
export function laerErfaring(L, ting, fejl, nu = Date.now()) { let ud = L || []; const o = noegle(ting); if (!o.length) return ud; for (const f of (fejl || []).slice(0, 5)) { const t = tx(f, 200); if (t.length > 8) ud = laeg(ud, { slags: "erfaring", id2: `${o.join(" ")}:${t.toLowerCase().replace(/[\d.,()-]+/g, "").slice(0, 80)}`, tekst: `${tx(ting, 60)}: ${t}`, ord: o }, nu); } return ud; }
/** Er en vane set nok gange til at blive brugt? Én rettelse kan være et tilfælde. */
export const gaelder = (x) => x.slags !== "vane" || x.n >= 2;
/** Det, Jarvis skal have med, når han bygger eller retter: alle regler, vaner fra mindst to rettelser og fejl fra den samme slags ting. */
export function husk(L, tekst, antal = 14) { const o = new Set(noegle(tekst)), pas = (x) => !x.ord?.length || x.ord.some((w) => o.has(w)); const A = (L || []).filter((x) => gaelder(x) && pas(x) && (x.slags !== "erfaring" || x.ord.every((w) => o.has(w)))), r = { regel: 0, vane: 1, erfaring: 2 }; return A.sort((a, b) => r[a.slags] - r[b.slags] || b.n - a.n || b.updatedAt - a.updatedAt).slice(0, antal); }
export function huskTekst(L, tekst) { const H = husk(L, tekst), del = (s, t) => { const l = H.filter((x) => x.slags === s); return l.length ? `${t}\n${l.map((x) => `- ${x.tekst}`).join("\n")}` : ""; }; return [del("regel", "BRUGERENS FASTE REGLER (følg dem altid, medmindre opgaven siger andet, eller det bliver farligt):"), del("vane", "DET PLEJER BRUGEREN AT RETTE (gør det med det samme):"), del("erfaring", "FEJL, DU HAR LAVET FØR MED DEN SLAGS TING (undgå dem):")].filter(Boolean).join("\n"); }
