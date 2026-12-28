// Jarvis Labs – prøvestanden: hvor meget kan tingen tåle ud over det, den er regnet til? Og hvilke mål skal der til, før den holder?
// Alt her er regning med de samme formler som i lab-ingenioer.js. Ingen AI og ingen gæt; lasterne er stadig dem, Jarvis eller brugeren har valgt.
import { regnAlle } from "./lab-ingenioer.js";
import { byg } from "./lab-modeller.js";
import { folgMed } from "./lab-ret.js";
const { min, max, round } = Math, kopi = (x) => JSON.parse(JSON.stringify(x));
/** Hvilke tal i hver beregning er en last? */
export const LAST = { bjaelke: ["F", "q"], aksel: ["M", "T"], bolt: ["V", "N"], soejle: ["N"], tryk: ["p"], leje: ["F"], svejs: ["F"], udmat: ["F"], vaelt: ["F"] };
const gang = (q, f) => ({ ...q, tal: Object.fromEntries(Object.entries(q.tal).map(([k, v]) => [k, (LAST[q.type] || []).includes(k) && typeof v === "number" ? v * f : v])) });
const et = (dele, q) => { const r = regnAlle(dele, [q]).regn[0]; return r && Number.isFinite(r.udnyt) ? r : null; };
const loft = 20;
/** Hvor mange gange kan lasten vokse, før kravet ikke er opfyldt? (0,5 = den holder kun til det halve) */
export function taaler(dele, q) { const u = (f) => et(dele, gang(q, f))?.udnyt ?? null; if (u(1) == null) return null; if (u(loft) <= 1) return loft; let a = 0, b = loft; for (let i = 0; i < 40; i++) { const m = (a + b) / 2; if (u(m) <= 1) a = m; else b = m; } return a; }
/** Udnyttelsen (1 = grænsen), når lasten er f gange så stor. */
export const udnytVed = (dele, q, f) => et(dele, gang(q, f))?.udnyt ?? null;
/** Prøver, tingen ikke er tegnet efter: mere last, last fra siden og dobbelt så lang levetid. */
function proever(dele, q) {
  const P = [["25 % mere last", gang(q, 1.25), 1]];
  if (q.type === "bjaelke" && q.tal.b && q.tal.h && !q.tal.d) { const s = gang(q, 0.3), bind = q.bind ? { ...q.bind } : null; if (bind) { const { b, h } = q.bind; delete bind.b; delete bind.h; if (h) bind.b = h; if (b) bind.h = b; } P.push(["30 % af lasten fra siden", { ...s, ...(bind ? { bind } : {}), tal: { ...s.tal, b: q.tal.h, h: q.tal.b } }, 1]); }
  if (q.type === "leje") P.push(["Dobbelt så mange timer", { ...q, tal: { ...q.tal, timer: q.tal.timer * 2 } }, 1]); if (q.type === "udmat") P.push(["Dobbelt så mange gange", { ...q, tal: { ...q.tal, N: q.tal.N * 2 } }, 1]);
  return P.map(([navn, x]) => { const r = et(dele, x); return r ? { navn, udnyt: r.udnyt, ok: r.udnyt <= 1.0001 } : null; }).filter(Boolean);
}
/** Hele prøven. → { linjer: [{ navn, taaler, udnyt, proever }], svagest, robust } eller null, når intet kan regnes. */
export function stresstest(model) {
  const linjer = (model.regn || []).map((q, nr) => { const r = et(model.dele, q); if (!r) return null; return { nr, for: q.for, navn: r.navn, udnyt: r.udnyt, taaler: taaler(model.dele, q), proever: proever(model.dele, q) }; }).filter((x) => x && x.taaler != null).sort((a, b) => a.taaler - b.taaler);
  return linjer.length ? { linjer, svagest: linjer[0], robust: linjer.every((l) => l.udnyt <= 1.0001 && l.proever.every((p) => p.ok)) } : null;
}
const TYK = [0.5, 0.8, 1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10, 12, 15, 16, 20, 25, 30, 35, 40, 50, 60, 80, 100], DIM = [4, 5, 6, 8, 10, 12, 16, 20, 25, 30, 35, 40, 42, 45, 48, 50, 60, 70, 76, 80, 89, 90, 100, 114, 120, 140, 160, 180, 200, 220, 250, 300, 350, 400, 450, 500, 600, 700, 800, 1000];
const NAVN = { d: "diameter", t: "godstykkelse", h: "højde", w: "bredde", "maal.0": "mål i x", "maal.1": "mål i y", "maal.2": "mål i z" };
const hent = (d, s) => s.split(".").reduce((a, k) => a?.[k], d), saet = (d, s, v) => { const K = s.split("."), l = K.pop(); K.reduce((a, k) => a[k], d)[l] = v; };
const masse = (m) => { try { return byg("fri", { model: m }).masse; } catch { return null; } };
const holder = (m, nr) => { const q = m.regn[nr], r = et(m.dele, q); return !!r && r.udnyt <= 1.0001 && proever(m.dele, q).every((p) => p.ok); };
const antalOk = (m) => m.regn.filter((_, i) => holder(m, i)).length;
/** Mål på delen, som både beregningen følger, og som gør den stærkere eller lettere. Længden røres ikke. */
const greb = (m, nr) => { const q = m.regn[nr], n = String(q.for).toLowerCase(), i = m.dele.findIndex((d) => d.navn.toLowerCase() === n); return i < 0 || !q.bind ? null : { i, stier: [...new Set(Object.entries(q.bind).filter(([k, s]) => k !== "L" && NAVN[s]).map(([, s]) => s))] }; };
/** Find de mindste standardmål, der får beregningerne til at holde med 25 % ekstra last. let = gør i stedet for kraftige dele lettere.
 *  kontrol(model) → point; en ændring, der giver nye sammenstød eller løse dele, bruges ikke. → { model, noter } */
export function dimensioner(model, { let: lettere = false, kontrol = null } = {}) {
  let m = kopi(model), noter = []; if (!m.regn?.length) return { model, noter }; const p0 = kontrol ? kontrol(m) : 0;
  for (let nr = 0; nr < m.regn.length; nr++) {
    const ok = holder(m, nr); if (lettere ? !ok : ok) continue; const G = greb(m, nr); if (!G) continue; const d = m.dele[G.i], for_ = antalOk(m), start = masse(m); let bedst = null;
    for (const s of G.stier) { const v0 = hent(d, s), R = (s === "t" ? TYK : DIM).filter((v) => (lettere ? v < v0 && v >= v0 * 0.4 : v > v0 && v <= v0 * 3) && (s !== "t" || !d.d || v < d.d * 0.45) && (s !== "d" || !d.t || d.t < v * 0.45)); if (lettere) R.reverse(); let sidst = null;
      for (const v of R) { const n = kopi(m); saet(n.dele[G.i], s, v); const f = folgMed(m, n, G.i), h = holder(f, nr) && antalOk(f) >= for_ && (!kontrol || kontrol(f) >= p0 - 3), kg = h ? masse(f) : null; if (lettere) { if (!h) break; sidst = { m: f, s, v0, v, kg }; } else if (h) { sidst = { m: f, s, v0, v, kg }; break; } }
      if (sidst && sidst.kg != null && (!bedst || sidst.kg < bedst.kg)) bedst = sidst; }
    if (!bedst || (lettere && !(bedst.kg < start * 0.995))) continue; m = bedst.m; noter.push(`${d.navn}: ${NAVN[bedst.s]} ændret fra ${String(round(bedst.v0 * 10) / 10).replace(".", ",")} til ${String(bedst.v).replace(".", ",")} mm`);
  }
  return { model: noter.length ? m : model, noter };
}
/** "2,3 gange lasten" som tekst. */
export const gangeTekst = (t) => (t >= loft ? `mere end ${loft} gange lasten` : `${String((t < 10 ? Math.floor(t * 10) / 10 : Math.floor(t))).replace(".", ",")} gange lasten`);
export const pct = (u) => `${min(999, max(0, round(u * 100)))} %`;
