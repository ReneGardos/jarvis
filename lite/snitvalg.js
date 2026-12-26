// Hvor lægges snittene? Et snit må ikke gå langs midten af en væg (så ser man kun væg), og det siger mest, når det går gennem vinduer, trappe og
// tilbygning. Snit A-A går på tværs af rygningen, B-B på langs. Har brugeren selv sat snittene (m.sections), gælder de. Ren funktion.
import { bounds, section, wallGeom } from "./cad.js";

const midt = (w, o) => { const g = wallGeom(w); return [w.x1 + g.ux * o.pos, w.y1 + g.uy * o.pos]; };
/** Bedste placering af et snit vinkelret på aksen: { axis, frac }. oenske = hvor på huset (0–1) det helst skal ligge. */
export function bedsteSnit(m, axis, oenske = 0.5) {
  const X = axis === "x", b = bounds(m), lo = X ? b.minX : b.minY, L = X ? b.w : b.d; if (!(L > 0)) return { axis, frac: oenske };
  const W = [...(m.walls || []), ...(m.levels || []).flatMap((l) => l?.walls || [])], langs = W.filter((w) => Math.abs(X ? w.x1 - w.x2 : w.y1 - w.y2) < 30), a = m.annex, trappe = (m.items || []).filter((t) => t.type === "trappe");
  const aab = W.filter((w) => w.type !== "int" && !langs.includes(w)).flatMap((w) => (w.openings || []).map((o) => { try { return { v: midt(w, o)[X ? 0 : 1], w: o.width }; } catch { return null; } })).filter(Boolean);
  const paaTvaers = a && ((a.side === "S" || a.side === "N") === X);   // går snittet ud gennem tilbygningen?
  let best = null;
  for (let v = lo + Math.max(700, L * 0.12); v <= lo + L - Math.max(700, L * 0.12); v += 50) {
    if (langs.some((w) => Math.abs((X ? w.x1 : w.y1) - v) < (w.thickness || 100) / 2 + 200)) continue;
    let s = -Math.abs((v - lo) / L - oenske) * 1.6; s += Math.min(2, aab.filter((o) => Math.abs(o.v - v) < o.w / 2 - 150).length) * 0.22;
    if (trappe.some((t) => Math.abs((X ? t.x : t.y) - v) < 400)) s += 0.15; if (paaTvaers && v > (X ? a.x0 : a.y0) + 500 && v < (X ? a.x1 : a.y1) - 500) s += 1;
    if (!best || s > best.s + 1e-9) best = { s, v };
  }
  return { axis, frac: best ? Math.round(((best.v - lo) / L) * 1e4) / 1e4 : oenske };
}
/** De to snit til tegningerne: [A-A, B-B]. */
export function vaelgSnit(m) {
  if (Array.isArray(m.sections) && m.sections.length === 2) return m.sections;
  let a = "x"; try { a = section(m).axis; } catch { /* skrå vægge */ }
  try { return [bedsteSnit(m, a, 0.5), bedsteSnit(m, a === "x" ? "y" : "x", 0.4)]; } catch { return [{ axis: a, frac: 0.5 }, { axis: a === "x" ? "y" : "x", frac: 0.4 }]; }
}
