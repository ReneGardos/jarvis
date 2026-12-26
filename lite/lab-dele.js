// Engineering Lab – standarddele med rigtige normmål: lejer, skruer, bolte, møtrikker, skiver, kiler, tætninger, stålprofiler og tandhjul.
// En del: { id, navn, mat, norm?, koeb?, fast?, legemer: [...], tol?: [{ d, z }], note? }. Gevind er vist forenklet som glat cylinder.
import { bue, cirkel, drejLegeme, drejOm, flytLegeme, ID, lagLegeme, poly, rekt, rund } from "./lab-geo.js";
const { PI, sin, cos, tan, asin, acos, sqrt, hypot, ceil, max, min } = Math;

/** Sporkuglelejer, enkeltrækkede: betegnelse → [d, D, B, C kN, C0 kN]. Kilde: SKF's produktkatalog. */
export const LEJER = { 6003: [17, 35, 10, 6.37, 3.25], 6203: [17, 40, 12, 9.95, 4.75], 6303: [17, 47, 14, 14.3, 6.55], 6004: [20, 42, 12, 9.95, 5], 6204: [20, 47, 14, 13.5, 6.55], 6304: [20, 52, 15, 16.8, 7.8], 6005: [25, 47, 12, 11.9, 6.55], 6205: [25, 52, 15, 14.8, 7.8], 6305: [25, 62, 17, 23.4, 11.6], 6006: [30, 55, 13, 13.8, 8.3], 6206: [30, 62, 16, 20.3, 11.2], 6306: [30, 72, 19, 29.6, 16], 6007: [35, 62, 14, 16.8, 10.2], 6207: [35, 72, 17, 27, 15.3], 6307: [35, 80, 21, 35.1, 19], 6008: [40, 68, 15, 17.8, 11], 6208: [40, 80, 18, 32.5, 19], 6308: [40, 90, 23, 42.3, 24], 6210: [50, 90, 20, 37.1, 23.2], 6310: [50, 110, 27, 65, 38] };
/** Akseltætninger ISO 6194 / DIN 3760: d → [D, b]. */
export const TAETNING = { 17: [30, 7], 20: [35, 7], 25: [40, 7], 30: [47, 7], 35: [50, 7], 40: [55, 7], 50: [65, 8] };
/** Pasfedre DIN 6885-1: [d over, d til og med, b, h, t1 aksel, t2 nav]. */
const KILER = [[10, 12, 4, 4, 2.5, 1.8], [12, 17, 5, 5, 3, 2.3], [17, 22, 6, 6, 3.5, 2.8], [22, 30, 8, 7, 4, 3.3], [30, 38, 10, 8, 5, 3.3], [38, 44, 12, 8, 5, 3.3], [44, 50, 14, 9, 5.5, 3.8], [50, 58, 16, 10, 6, 4.3], [58, 65, 18, 11, 7, 4.4]];
export function kileMaal(d) { const k = KILER.find((x) => d > x[0] && d <= x[1]); if (!k) throw new Error(`Ingen pasfeder i tabellen til Ø${d}.`); return { b: k[2], h: k[3], t1: k[4], t2: k[5] }; }
/** ISO 4762 [hoved Ø, hovedhøjde, nøglevidde], ISO 4014 [k, s], ISO 4032 m, ISO 7089 [d1, d2, h], fri huller ISO 273 middel. */
export const M = { 4: { cyl: [7, 4, 3], fri: 4.5 }, 5: { cyl: [8.5, 5, 4], fri: 5.5 }, 6: { cyl: [10, 6, 5], hex: [4, 10], moet: 5.2, skive: [6.4, 12, 1.6], fri: 6.6 }, 8: { cyl: [13, 8, 6], hex: [5.3, 13], moet: 6.8, skive: [8.4, 16, 1.6], fri: 9 }, 10: { cyl: [16, 10, 8], hex: [6.4, 16], moet: 8.4, skive: [10.5, 20, 2], fri: 11 }, 12: { cyl: [18, 12, 10], hex: [7.5, 18], moet: 10.8, skive: [13, 24, 2.5], fri: 13.5 }, 16: { cyl: [24, 16, 14], hex: [10, 24], moet: 14.8, skive: [17, 30, 3], fri: 17.5 }, 20: { cyl: [30, 20, 17], hex: [12.5, 30], moet: 18, skive: [21, 37, 3], fri: 22 } };
const LAENGDER = [8, 10, 12, 16, 20, 25, 30, 35, 40, 45, 50, 55, 60, 65, 70, 80, 90, 100, 110, 120, 130, 140, 150, 160, 180, 200];
export const naesteLaengde = (l) => LAENGDER.find((x) => x >= l - 1e-6) || ceil(l / 20) * 20;
const sekskant = (s) => poly(Array.from({ length: 6 }, (_, i) => [(s / sqrt(3)) * cos((i * PI) / 3), (s / sqrt(3)) * sin((i * PI) / 3)]));
/** Cylinderskrue: hovedets underside i z = 0, skaftet mod +z. */
export function skrue(d, l) { const [dk, k, s] = M[d].cyl, t = k / 2; return { id: `iso4762-m${d}x${l}`, navn: `Cylinderskrue M${d}×${l}`, norm: `ISO 4762 M${d}×${l} – 8.8`, mat: "st88", koeb: true, fast: true, legemer: [flytLegeme(lagLegeme([{ h: t, ydre: cirkel(dk / 2), huller: [sekskant(s)] }, { h: k - t, ydre: cirkel(dk / 2) }, { h: l - 0.8, ydre: cirkel(d / 2) }, { h: 0.8, ydre: cirkel(d / 2), top: { ydre: cirkel(d / 2 - 0.8) } }]), ID, [0, 0, -k])] }; }
export function bolt(d, l) { const [k, s] = M[d].hex; return { id: `iso4017-m${d}x${l}`, navn: `Sætskrue M${d}×${l}`, norm: `ISO 4017 M${d}×${l} – 8.8`, mat: "st88", koeb: true, fast: true, legemer: [flytLegeme(lagLegeme([{ h: k, ydre: sekskant(s) }, { h: l - 1, ydre: cirkel(d / 2) }, { h: 1, ydre: cirkel(d / 2), top: { ydre: cirkel(d / 2 - 1) } }]), ID, [0, 0, -k])] }; }
export const moetrik = (d) => ({ id: `iso4032-m${d}`, navn: `Møtrik M${d}`, norm: `ISO 4032 M${d} – 8`, mat: "st88", koeb: true, fast: true, legemer: [lagLegeme([{ h: M[d].moet, ydre: sekskant(M[d].hex[1]), huller: [cirkel(d / 2)] }])] });
export const skive = (d) => ({ id: `iso7089-m${d}`, navn: `Skive M${d}`, norm: `ISO 7089 – ${d}`, mat: "st88", koeb: true, fast: true, legemer: [lagLegeme([{ h: M[d].skive[2], ydre: cirkel(M[d].skive[1] / 2), huller: [cirkel(M[d].skive[0] / 2)] }])] });

/** Sporkugleleje med ringe, løbebaner og kugler. Ydre mål er normens; kuglernes størrelse og antal er vejledende. z fra 0 til B. */
export function leje(nr) {
  const [d, D, B, C, C0] = LEJER[nr], ri = d / 2, ro = D / 2, rm = (ri + ro) / 2, rk = (ro - ri) * 0.3, rb = rk * 1.03, ai = rm - rk * 0.52, ay = rm + rk * 0.52, y = sqrt(rb ** 2 - (rk * 0.52) ** 2), f = min(1, B / 12), n = Math.floor((PI * 2 * rm) / (rk * 2 * 1.35));
  const v = acos((rk * 0.52) / rb), c = B / 2;
  const indre = drejLegeme([{ a: [ri, 0], b: [ai, 0] }, { a: [ai, 0], b: [ai, c - y] }, { ...bue(rm, c, rb, PI + v, PI - v), a: [ai, c - y], b: [ai, c + y] }, { a: [ai, c + y], b: [ai, B] }, { a: [ai, B], b: [ri, B] }, { a: [ri, B], b: [ri, 0] }]);
  const ydre = drejLegeme([{ a: [ay, 0], b: [ro - f, 0] }, { a: [ro - f, 0], b: [ro, f] }, { a: [ro, f], b: [ro, B - f] }, { a: [ro, B - f], b: [ro - f, B] }, { a: [ro - f, B], b: [ay, B] }, { a: [ay, B], b: [ay, c + y] }, { ...bue(rm, c, rb, v, -v), a: [ay, c + y], b: [ay, c - y] }, { a: [ay, c - y], b: [ay, 0] }]);
  const kugle = drejLegeme([bue(0, 0, rk, -PI / 2, 0), bue(0, 0, rk, 0, PI / 2), { a: [0, rk], b: [0, -rk] }]);
  return { id: `leje-${nr}`, navn: `Sporkugleleje ${nr}`, norm: `ISO 15 – ${nr} (${d}×${D}×${B})`, mat: "lejestaal", koeb: true, data: { d, D, B, C, C0, kilde: "SKF's produktkatalog" }, note: "Kuglernes antal og størrelse er vejledende", legemer: [indre, ydre, ...Array.from({ length: n }, (_, i) => flytLegeme(kugle, ID, [rm * cos((i * 2 * PI) / n), rm * sin((i * 2 * PI) / n), c]))] };
}
export function taetning(d) { const [D, b] = TAETNING[d]; return { id: `taetning-${d}`, navn: `Akseltætning ${d}×${D}×${b}`, norm: `ISO 6194-1 / DIN 3760 A ${d}×${D}×${b}`, mat: "nbr", koeb: true, legemer: [lagLegeme([{ h: 1.5, ydre: cirkel(D / 2), huller: [cirkel(d / 2)] }, { h: b - 1.5, ydre: cirkel(D / 2), huller: [cirkel(D / 2 - 1.5)], oeer: [cirkel(d / 2 + 2.5)] }].map((q, i) => (i ? { ...q, huller: [...q.huller, cirkel(d / 2)] } : q)))] }; }
export function pasfeder(d, l) { const k = kileMaal(d); return { id: `kile-${k.b}x${k.h}x${l}`, navn: `Pasfeder ${k.b}×${k.h}×${String(l).replace(".", ",")}`, norm: `DIN 6885-1 B ${k.b}×${k.h}×${String(l).replace(".", ",")}`, mat: "c45", koeb: true, legemer: [lagLegeme([{ h: l, ydre: poly([[-k.b / 2, d / 2 - k.t1], [k.b / 2, d / 2 - k.t1], [k.b / 2, d / 2 - k.t1 + k.h], [-k.b / 2, d / 2 - k.t1 + k.h]]) }])] }; }
/** Cirkel med kilenot opad (+y). dybde < 0 = not i akslen, > 0 = not i navet. */
export function notKontur(r, b, dybde) { const v = asin(b / 2 / r), y = r + dybde; return [...cirkelDel(r, PI / 2 + v, PI / 2 - v + 2 * PI), { a: [b / 2, r * cos(v)], b: [b / 2, y] }, { a: [b / 2, y], b: [-b / 2, y] }, { a: [-b / 2, y], b: [-b / 2, r * cos(v)] }]; }
const cirkelDel = (r, v0, v1) => [bue(0, 0, r, v0, (v0 + v1) / 2), bue(0, 0, r, (v0 + v1) / 2, v1)];
/** Aksel af cylindriske stykker: [{ d, l, not?: b, t1?, fas0?, fas1? }] (fas i mm i start/slut). Nabostykker med samme diameter deles samme sted som noten. */
export function akselLag(S) {
  const v = S.map((s) => (s.not ? asin(s.not / s.d) : 0)); for (let k = 0; k < S.length; k++) for (const [i, j] of [[k, k - 1], [k, k + 1]]) if (S[j] && !v[i] && v[j] && S[i].d === S[j].d) v[i] = v[j]; for (let i = S.length - 2; i >= 0; i--) if (!v[i] && v[i + 1] && S[i].d === S[i + 1].d) v[i] = v[i + 1];
  const ud = [], ring = (r, w) => (w ? cirkel(r, 0, 0, [PI / 2 - w, PI / 2 + w, (3 * PI) / 2]) : cirkel(r));
  S.forEach((s, i) => { const r = s.d / 2, w = v[i]; let l = s.l; if (s.fas0) { ud.push({ h: s.fas0, ydre: ring(r - s.fas0, w), top: { ydre: ring(r, w) } }); l -= s.fas0; } if (s.fas1) l -= s.fas1;
    ud.push({ h: l, ydre: s.not ? notKontur(r, s.not, -s.t1) : ring(r, w) }); if (s.fas1) ud.push({ h: s.fas1, ydre: ring(r, w), top: { ydre: ring(r - s.fas1, w) } }); }); return ud;
}

/** Tandhjulets kontur: evolvente 20°, hovedhøjde m, fodhøjde 1,25 m. fase = vinklen til midten af første tand.
 *  Et indvendigt hjul er hullet efter en tandkontur med hoved 1,25, fod 1 og negativt slip. */
export function tandKontur(m, z, { fase = 0, slip = 0.04, hoved = 1, fod = 1.25 } = {}) {
  const r = (m * z) / 2, rb = r * cos(PI / 9), ra = r + hoved * m, rf = r - fod * m, inv = (a) => tan(a) - a, half = PI / (2 * z) + inv(PI / 9) - (slip * m) / (2 * r), P = [], ved = (q) => half - inv(acos(min(1, rb / q))), r0 = max(rb, rf), N = 9;
  const flanke = Array.from({ length: N + 1 }, (_, i) => { const q = r0 + (ra - r0) * (i / N) ** 1.4; return [q, ved(q)]; });
  const pt = (q, v) => [q * cos(v), q * sin(v)], step = (2 * PI) / z;
  for (let k = 0; k < z; k++) { const c = fase + k * step, nv = c + step - flanke[0][1], v0 = c + flanke[0][1], T = [...flanke.map(([q, v]) => pt(q, c - v)), ...[...flanke].reverse().map(([q, v]) => pt(q, c + v))];
    if (rf < rb - 1e-6) { T.unshift(pt(rf, c - flanke[0][1])); T.push(pt(rf, v0)); }
    for (let i = 0; i + 1 < T.length; i++) P.push(i === (rf < rb - 1e-6 ? N + 1 : N) ? { ...bue(0, 0, ra, c - flanke[N][1], c + flanke[N][1]), a: T[i], b: T[i + 1] } : { a: T[i], b: T[i + 1] });
    P.push({ ...bue(0, 0, r0 > rf ? rf : r0, v0, nv), a: T.at(-1), b: null }); }
  P.forEach((s, i) => { if (!s.b) s.b = P[(i + 1) % P.length].a; }); return P;
}
/** Rørflanger EN 1092-1 type 01, PN 16: DN → [yderdiameter D, boltcirkel K, huldiameter, antal, tykkelse, bolt M, rør Ø, rør t]. */
export const FLANGER = { 25: [115, 85, 14, 4, 16, 12, 33.7, 2.6], 40: [150, 110, 18, 4, 18, 16, 48.3, 2.6], 50: [165, 125, 18, 4, 20, 16, 60.3, 2.9], 80: [200, 160, 18, 8, 20, 16, 88.9, 3.2], 100: [220, 180, 18, 8, 22, 16, 114.3, 3.6], 150: [285, 240, 22, 8, 24, 20, 168.3, 4.5], 200: [340, 295, 22, 12, 26, 20, 219.1, 6.3] };
/** Varmvalsede profiler: [h, b, tw, tf, r] i mm. Kilde: EN 10365. */
export const PROFILER = { IPE80: [80, 46, 3.8, 5.2, 5], IPE100: [100, 55, 4.1, 5.7, 7], IPE120: [120, 64, 4.4, 6.3, 7], IPE140: [140, 73, 4.7, 6.9, 7], IPE160: [160, 82, 5, 7.4, 9], IPE180: [180, 91, 5.3, 8, 9], IPE200: [200, 100, 5.6, 8.5, 12], IPE220: [220, 110, 5.9, 9.2, 12], IPE240: [240, 120, 6.2, 9.8, 15], IPE270: [270, 135, 6.6, 10.2, 15], IPE300: [300, 150, 7.1, 10.7, 15], IPE330: [330, 160, 7.5, 11.5, 18], IPE360: [360, 170, 8, 12.7, 18], IPE400: [400, 180, 8.6, 13.5, 21], HEB100: [100, 100, 6, 10, 12], HEB120: [120, 120, 6.5, 11, 12], HEB140: [140, 140, 7, 12, 12], HEB160: [160, 160, 8, 13, 15], HEB180: [180, 180, 8.5, 14, 15], HEB200: [200, 200, 9, 15, 18] };
export function profilKontur(navn) { const [h, b, tw, tf, r] = PROFILER[navn], x = b / 2, y = h / 2, w = tw / 2, i = y - tf; return rund([[-x, -y], [x, -y], [x, -i], [w, -i, r], [w, i, r], [x, i], [x, y], [-x, y], [-x, i], [-w, i, r], [-w, -i, r], [-x, -i]]); }
/** Kvadratisk rør EN 10219 (udvendig runding 2t, indvendig 1t). */
export const roerKontur = (b, t) => ({ ydre: rekt(b, b, 2 * t), huller: [rekt(b - 2 * t, b - 2 * t, t)] });
export { drejOm, hypot };
