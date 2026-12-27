// Lofter pr. rum: glat gips, Troldtekt (træbeton), lameller, brædder og synlige bjælker – i rigtige formater, med mængder og hvad det koster i loftshøjde.
// Troldtekt: 600 × 600, 600 × 1200 og 600 × 2400 mm i 25 og 35 mm (producentens tekniske data 2024). Mindste rumhøjde i enfamiliehuse: 2,3 m (Bolius om BR18).
import { MERE_LOFTE } from "./stilarter.js";
/** b × l i mm, fald = hvor meget loftet kommer ned (forskalling + plade), akustik 0-3 (dæmper genklang: ingen, lidt, godt, meget). */
export const LOFTE = {
  gips:       { navn: "Glat loft, hvidt", art: "plan", farve: 0xf7f6f2, fald: 0, akustik: 0, ord: /glat loft|gips(?:loft)?|hvidt loft/ },
  trold_natur:{ navn: "Troldtekt, lys natur", art: "traebeton", b: 600, l: 1200, farve: 0xd9cfb8, fuge: 0xa99f88, fald: 50, akustik: 3, ord: /trold ?t[eæ]?[kg]t?|træbeton|akustikloft/ },
  trold_hvid: { navn: "Troldtekt, hvid", art: "traebeton", b: 600, l: 1200, farve: 0xf1efe9, fuge: 0xc9c6bd, fald: 50, akustik: 3, ord: /hvid(?:t|e)? trold ?t[eæ]?[kg]t?|trold ?t[eæ]?[kg]t?.{0,8}hvid/ },
  trold_graa: { navn: "Troldtekt, grå", art: "traebeton", b: 600, l: 1200, farve: 0x9b9d9c, fuge: 0x757776, fald: 50, akustik: 3, ord: /grå(?:t)? trold ?t[eæ]?[kg]t?|trold ?t[eæ]?[kg]t?.{0,8}grå/ },
  trold_sort: { navn: "Troldtekt, sort", art: "traebeton", b: 600, l: 1200, farve: 0x2c2d2e, fuge: 0x171818, fald: 50, akustik: 3, ord: /sort(?:e)? trold ?t[eæ]?[kg]t?|trold ?t[eæ]?[kg]t?.{0,8}sort/ },
  trold_lang: { navn: "Troldtekt, lange plader 60 × 240", art: "traebeton", b: 600, l: 2400, farve: 0xd9cfb8, fuge: 0xa99f88, fald: 50, akustik: 3, ord: /lang(?:e|t)? trold ?t[eæ]?[kg]t?|60 ?[x×] ?240/ },
  lameller:   { navn: "Egelameller på filt", art: "lamel", b: 40, l: 2400, farve: 0xb98f62, fald: 45, akustik: 2, ord: /lamel(?:loft|ler i loftet)|lameller på loftet|listeloft/ },
  braedder:   { navn: "Hvide brædder", art: "planke", b: 120, l: 3600, farve: 0xf0ede4, fald: 45, akustik: 0, ord: /hvide brædder|bræddeloft|panelloft/ },
  fyr:        { navn: "Fyrrebrædder, lyse", art: "planke", b: 120, l: 3600, farve: 0xe3c795, fald: 45, akustik: 0, ord: /fyr(?:re)?(?:loft|brædder)|træloft/ },
  bjaelker:   { navn: "Synlige bjælker, hvidt loft", art: "bjaelker", b: 950, l: 0, farve: 0xf4f2ec, farve2: 0xc7a675, fald: 0, akustik: 0, ord: /synlige bjælker|bjælkeloft/ },
  ...MERE_LOFTE,
};
export const MIN_HOEJDE = 2300, SPILD = 0.1;
export const AKUSTIK = ["dæmper ikke lyden", "dæmper lidt", "dæmper godt", "dæmper genklang meget"];
export const loftOrd = (t) => { let b = null; for (const [k, s] of Object.entries(LOFTE)) { const m = String(t || "").toLowerCase().match(s.ord); if (m && (!b || m[0].length > b.n)) b = { k, n: m[0].length }; } return b?.k || null; };
/** Fri højde i rummet med loftet på: { mm, ok }. H = væggens højde til det rå loft. */
export const friHoejde = (H, key) => { const mm = H - (LOFTE[key]?.fald || 0); return { mm, ok: mm >= MIN_HOEJDE }; };
/** Plader og forskalling til et areal (m²): { stk, koeb, laegter (m) } – 10 % spild, forskalling pr. 60 cm. */
export const loftMaengde = (key, m2) => { const L = LOFTE[key], koeb = m2 * (1 + (L.b && L.art !== "bjaelker" ? SPILD : 0)); return { koeb: Math.round(koeb * 10) / 10, stk: L.art === "traebeton" ? Math.ceil(koeb / ((L.b * L.l) / 1e6)) : 0, laegter: L.fald ? Math.ceil(m2 / 0.6) : 0 }; };
/** Loftet som mønster i 3D (three.js-shader i mm). floorMat og painted sendes ind fra cad-3d-parts.js. */
export function loftMat(THREE, s, { painted, floorMat }, o = {}) {
  const x = { side: THREE.DoubleSide, emissive: s.farve, emissiveIntensity: 0.22, ...o }, key = "loft-" + [s.art, s.b, s.l, s.farve].join("-"), f = (v) => Number(v).toFixed(1);
  if (s.art === "planke") return floorMat(THREE, s, x);
  if (s.art === "traebeton") return painted(THREE, key, s.farve, `vec2 sz = vec2(${f(s.l)}, ${f(s.b)}), q = mod(p, sz); float aw = max(fwidth(p.x) + fwidth(p.y), 0.4), far = smoothstep(2.0, 16.0, aw);
  float g = max(1.0 - smoothstep(4.0, 4.0 + aw, min(q.x, sz.x - q.x)), 1.0 - smoothstep(4.0, 4.0 + aw, min(q.y, sz.y - q.y)));
  vec2 v = p + 26.0 * vec2(n2(p / 34.0), n2(p / 34.0 + 9.0)); float a = abs(n2(vec2(v.x / 30.0, v.y / 3.4)) - 0.5), b = abs(n2(vec2(v.y / 28.0, v.x / 3.4) + 5.0) - 0.5), d = abs(n2(vec2((v.x + v.y) / 34.0, (v.x - v.y) / 4.2) + 2.0) - 0.5), t = min(a, min(b, d));
  float fib = smoothstep(0.02, 0.16, t); c *= mix(0.66 + 0.46 * fib, 0.96, far); c *= 0.97 + 0.05 * h2(floor(p / sz)); c = mix(c, c * 0.62, g * (1.0 - smoothstep(14.0, 70.0, aw))); gH = (fib * 2.6 - 5.0 * g) * (1.0 - far); gR = 0.05;`, { roughness: 0.98, ...x });
  if (s.art === "lamel") return painted(THREE, key, s.farve, `float q = mod(p.y, ${f(s.b)}), aw = max(fwidth(p.y), 0.5), g = 1.0 - smoothstep(${f(s.b * 0.34)}, ${f(s.b * 0.34)} + aw, q); c *= 0.88 + 0.2 * h2(vec2(floor(p.y / ${f(s.b)}), 3.0)); c = mix(c, vec3(0.035), g * 0.92 * (1.0 - 0.6 * smoothstep(8.0, 40.0, aw)));`, { roughness: 0.7, ...x });
  return painted(THREE, key, s.farve, `c *= 0.985 + 0.02 * n2(p / 500.0);`, { roughness: 1, ...x, emissiveIntensity: 0.3 });
}
/** Synlige bjælker under loftet i et rektangel: [{ x0, y0, x1, y1 }], 14 cm brede pr. 95 cm, på den korte led. Højde: BJAELKE_H. */
export const BJAELKE_H = 150;
export function bjaelker(q) { const w = q.x1 - q.x0, d = q.y1 - q.y0, langsY = w >= d, L = langsY ? w : d, n = Math.max(1, Math.round(L / 950) - 1), ud = []; for (let i = 1; i <= n; i++) { const c = (langsY ? q.x0 : q.y0) + (L * i) / (n + 1); ud.push(langsY ? { x0: c - 70, x1: c + 70, y0: q.y0, y1: q.y1 } : { x0: q.x0, x1: q.x1, y0: c - 70, y1: c + 70 }); } return ud; }
/** SVG-mønster af loftet til prøver. */
export function loftProeve(key, id) { const s = LOFTE[key], h = (n) => "#" + n.toString(16).padStart(6, "0"); if (s.art === "traebeton") return `<pattern id="${id}" width="60" height="30" patternUnits="userSpaceOnUse"><rect width="60" height="30" fill="${h(s.farve)}"/>${Array.from({ length: 26 }, (_, i) => { const x = (i * 23.7) % 60, y = (i * 11.3) % 30, v = i * 1.9; return `<path d="M${x.toFixed(1)} ${y.toFixed(1)}q${(Math.cos(v) * 4).toFixed(1)} ${(Math.sin(v) * 4).toFixed(1)} ${(Math.cos(v + 0.8) * 9).toFixed(1)} ${(Math.sin(v + 0.8) * 7).toFixed(1)}" stroke="${h(s.fuge)}" stroke-width=".9" fill="none"/>`; }).join("")}<path d="M0 0H60M0 0V30" stroke="${h(s.fuge)}" stroke-width="1.2"/></pattern>`;
  const f2 = h(s.farve2 || (s.art === "lamel" ? 0x2b2016 : 0xbfb49c)); return `<pattern id="${id}" width="${s.art === "bjaelker" ? 30 : 6}" height="30" patternUnits="userSpaceOnUse"><rect width="30" height="30" fill="${h(s.farve)}"/>${s.art === "plan" ? "" : `<rect width="${s.art === "bjaelker" ? 7 : s.art === "lamel" ? 2 : 0.6}" height="30" fill="${f2}"/>`}</pattern>`; }
