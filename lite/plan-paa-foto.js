// Læg den tegnede plan oven på det rigtige hus på luftfotoet: vend den rigtigt (0, 90, 180 eller 270 grader), og flyt den, så den
// passer til taget. Rene funktioner (ingen DOM). En plads = { x, y, v }: planens midte i UTM (meter) og retningen af planens x-akse.
import { omrids } from "./inst-grund.js";
import { frameOf } from "./footprint.js";
import { overlap, ringArea, ringSupport } from "./luft-snap.js";

const kasse = (P) => { const xs = P.map((p) => p[0]), ys = P.map((p) => p[1]); return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]; };
const mod = (v) => { v %= 2 * Math.PI; return v > Math.PI ? v - 2 * Math.PI : v <= -Math.PI ? v + 2 * Math.PI : v; };
/** Planens ydre omrids og vægge i meter om planens midte (y opad), og midten i mm. */
export function planForm(m) {
  const R = omrids(m), k = kasse(R), c = [(k[0] + k[2]) / 2, (k[1] + k[3]) / 2], T = ([x, y]) => [(x - c[0]) / 1000, (y - c[1]) / 1000];
  return { c, ring: R.map(T), w: (k[2] - k[0]) / 1000, d: (k[3] - k[1]) / 1000, vaegge: (m.walls || []).filter((w) => w.type === "int").map((w) => [T([w.x1, w.y1]), T([w.x2, w.y2])]), navne: (m.labels || []).filter((l) => l.text).slice(0, 14).map((l) => ({ p: T([l.x, l.y]), t: String(l.text).split("\n")[0].slice(0, 14) })) };
}
/** Punkt på planen (meter om midten) → UTM. */
export const tilKort = (pl, [x, y]) => { const c = Math.cos(pl.v), s = Math.sin(pl.v); return [pl.x + x * c - y * s, pl.y + x * s + y * c]; };
/** Tegningens ramme (site.frame), når planen ligger på pladsen. Så kendes nord også. */
export const rammeAf = (form, pl) => ({ cx: pl.x, cy: pl.y, theta: mod(pl.v), sx: -form.c[0], sy: -form.c[1] });

// Udhæng: skub hver side u meter ud
function ud(ring, u) {
  if (!u) return ring; const n = ring.length, pos = ring.reduce((s, a, i) => { const b = ring[(i + 1) % n]; return s + a[0] * b[1] - b[0] * a[1]; }, 0) > 0 ? 1 : -1;
  const L = ring.map((a, i) => { const b = ring[(i + 1) % n], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, d = [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; return { p: [a[0] + d[1] * u * pos, a[1] - d[0] * u * pos], d }; });
  return L.map((l, i) => { const q = L[(i - 1 + n) % n], den = q.d[0] * l.d[1] - q.d[1] * l.d[0]; if (Math.abs(den) < 1e-6) return l.p; const t = ((l.p[0] - q.p[0]) * l.d[1] - (l.p[1] - q.p[1]) * l.d[0]) / den; return [q.p[0] + q.d[0] * t, q.p[1] + q.d[1] * t]; });
}
/**
 * Find den plads, der passer bedst. ring = husets omrids på fotoet (UTM). foto = { E, tilPx } (kanterne i billedet), når det haves.
 * Returnerer { x, y, v, k (kvarte omgange), sikker (tydeligt bedre end de andre retninger), passer (0-1) }.
 */
export function findPlads(form, ring, foto = null) {
  const f = frameOf(ring), kr = kasse(ring.map(f.fwd)), midt = f.back([(kr[0] + kr[2]) / 2, (kr[1] + kr[3]) / 2]), former = [0.4, 0, 0.7].map((u) => ud(form.ring, u));
  const point = (pl) => { const R = former[0].map((p) => tilKort(pl, p)), o = overlap(R, ring, 34); let s = 0; if (foto) for (const F of former) s = Math.max(s, ringSupport(foto.E, F.map((p) => foto.tilPx(tilKort(pl, p))))); return { o, p: o + 0.7 * s }; };
  const bedste = [0, 1, 2, 3].map((k) => {
    const v = mod(f.theta + (k * Math.PI) / 2), c = Math.cos(f.theta), s = Math.sin(f.theta); let b = null;
    const proev = (a, q) => { const pl = { x: midt[0] + a * c - q * s, y: midt[1] + a * s + q * c, v }, r = point(pl); if (!b || r.p > b.p + 1e-9) b = { ...r, a, q, pl }; };
    for (let a = -3; a <= 3; a++) for (let q = -3; q <= 3; q++) proev(a, q);
    for (const t of [0.5, 0.25, 0.12]) { const { a, q } = b; for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) if (i || j) proev(a + i * t, q + j * t); }
    return { ...b, k };
  }).sort((a, b) => b.p - a.p || Math.abs(a.pl.v) - Math.abs(b.pl.v));
  // Lige gode retninger (en firkant vender ens på begge led): tag den, hvor planen er mindst drejet
  const lige = bedste.filter((b) => bedste[0].p - b.p < 0.015).sort((a, b) => Math.abs(a.pl.v) - Math.abs(b.pl.v)), b = lige[0];
  return { ...b.pl, k: b.k, passer: b.o, sikker: lige.length === 1 && bedste[0].p - bedste[1].p > 0.05 };
}

const kryds = (a, b, c, d) => { const s = (p, q, r) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]); return s(a, b, c) * s(a, b, d) < 0 && s(c, d, a) * s(c, d, b) < 0; };
/** Krydser omridset sig selv? */
export function krydserSig(R) { const n = R.length; for (let i = 0; i < n; i++) for (let j = i + 2; j < n; j++) if (!(i === 0 && j === n - 1) && kryds(R[i], R[(i + 1) % n], R[j], R[(j + 1) % n])) return true; return false; }
const spids = (a, b, c) => { const u = [a[0] - b[0], a[1] - b[1]], w = [c[0] - b[0], c[1] - b[1]], l = Math.hypot(...u) * Math.hypot(...w); return l ? Math.acos(Math.max(-1, Math.min(1, (u[0] * w[0] + u[1] * w[1]) / l))) : 0; };
/** Ryd op i en grund, der er trykket ind med fingeren: dobbelte tryk, tynde spidser og sider, der krydser hinanden. */
export function rensGrund(ring, taet = 1) {
  const enkelt = (L) => L.filter((p, i) => { const q = L[(i - 1 + L.length) % L.length]; return Math.hypot(p[0] - q[0], p[1] - q[1]) >= taet; }); let R = enkelt(ring);
  for (let n = 0; n < 30 && R.length > 3; n++) {
    const fejl = (Q) => (krydserSig(Q) ? 1 : 0) + Q.filter((p, i) => spids(Q[(i - 1 + Q.length) % Q.length], p, Q[(i + 1) % Q.length]) < 0.21).length; if (!fejl(R)) break;
    // fjern det ene punkt, der gør formen pænest; er flere lige gode, det der ændrer arealet mindst
    const A = ringArea(R), Q = R.map((_, i) => R.filter((__, j) => j !== i)).map((q) => ({ q, f: fejl(q), a: Math.abs(ringArea(q) - A) })).sort((a, b) => a.f - b.f || a.a - b.a)[0]; R = Q.q;
  }
  R = enkelt(R); return R.length > 2 ? R : ring;
}
/**
 * Et skøn over grunden, når skellet ikke kan hentes: en firkant på linje med huset, der går halvvejs til nabohusene og rammer grundens
 * areal, hvis det kendes. naboer = andre huses omrids, med = egne bygninger, der skal være på grunden. Er IKKE skellet.
 */
export function skoenGrund(hus, { naboer = [], med = [], areal = 0 } = {}) {
  const f = frameOf(hus), h = kasse([...hus, ...med.flat()].map(f.fwd)).map((v) => v / 1000), max = [25, 25, 25, 25];   // vest, syd, øst, nord
  for (const r of naboer) { const q = kasse(r.map(f.fwd)).map((v) => v / 1000), gab = [h[0] - q[2], h[1] - q[3], q[0] - h[2], q[1] - h[3]], i = gab.indexOf(Math.max(...gab)); if (gab[i] > 1) max[i] = Math.min(max[i], Math.max(1, gab[i] / 2)); }
  const af = (t) => { const e = max.map((m) => Math.min(m, t)); return [h[0] - e[0], h[1] - e[1], h[2] + e[2], h[3] + e[3]]; }, stor = (b) => (b[2] - b[0]) * (b[3] - b[1]);
  let t = 9; if (areal > 0) { let a = 1.5, b = 25; for (let i = 0; i < 30; i++) { t = (a + b) / 2; if (stor(af(t)) < areal) a = t; else b = t; } }
  const b = af(t); return [[b[0], b[1]], [b[2], b[1]], [b[2], b[3]], [b[0], b[3]]].map(([x, y]) => f.back([x * 1000, y * 1000]).map((v) => Math.round(v * 100) / 100));
}
