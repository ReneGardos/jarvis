// Indretning, der kun er med på fotobillederne: tæppe, billeder på væggen, planter, bøger, vase og pendel.
// Det er pynt, som en fotograf ville stille det op. Det står ikke på tegningerne og ændrer ikke projektet.
import { wallGeom } from "./cad.js";
import { CATALOG } from "./cad-items.js";
import { itemsOn, levelView } from "./levels.js";
import { wallSkins } from "./finishes.js";
import { drej } from "./foto-rum.js";
import { roer } from "./foto-detaljer.js";

const KASSE = [[0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]];
export const STIL_MAT = {
  s_taeppe: { art: "stof", farve: "#cfc6b6", ru: 1 }, s_taeppe2: { art: "stof", farve: "#b9ae9b", ru: 1 }, s_ramme: { art: "moebeltrae", farve: "#a98a62", ru: 0.6 }, s_papir: { art: "maling", farve: "#f1ede4" },
  s_ler: { art: "maling", farve: "#a2624a" }, s_sand: { art: "maling", farve: "#cdb28a" }, s_oliven: { art: "maling", farve: "#6f7758" }, s_sort: { art: "lak", farve: "#22242a", ru: 0.5 },
  s_potte: { art: "beton", farve: "#c9c2b6" }, s_jord: { art: "beton", farve: "#3b2f26" }, s_blad: { art: "stof", farve: "#4f7443", ru: 0.6 }, s_gren: { art: "beton", farve: "#6a5540" }, s_vase: { art: "lak", farve: "#d9d4ca", ru: 0.35 },
};
const lod = (s) => () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

/** En stueplante i krukke med rigtige, buede blade. c = [x, y, z] i mm. */
export function stueplante(c, h = 1500, seed = 1) {
  const r = lod(seed), ud = [], [x, y, z] = c, R = Math.min(190, h * 0.13), ph = h * 0.24, n = 20, pot = { pts: [], faces: [] };
  for (const [k, q] of [[0, 0.78], [ph, 1], [ph, 0.88], [ph * 0.9, 0.86]]) for (let i = 0; i < n; i++) { const a = (i * 2 * Math.PI) / n; pot.pts.push([x + Math.cos(a) * R * q, y + Math.sin(a) * R * q, z + k]); }
  for (let l = 0; l < 3; l++) for (let i = 0; i < n; i++) { const j = (i + 1) % n; pot.faces.push([l * n + i, l * n + j, (l + 1) * n + j, (l + 1) * n + i]); }
  ud.push(["s_potte", pot], ["s_jord", { pts: pot.pts.slice(3 * n), faces: [[...Array(n).keys()]] }]);
  const B = { pts: [], faces: [] }, grene = Math.round(5 + r() * 2);
  for (let g = 0; g < grene; g++) {
    const a = g * 2.4 + r(), ud0 = (0.1 + 0.13 * r()) * h, top = z + h * (0.68 + 0.3 * r()), p0 = [x + Math.cos(a) * 25, y + Math.sin(a) * 25, z + ph * 0.88], p1 = [x + Math.cos(a) * ud0, y + Math.sin(a) * ud0, top]; ud.push(["s_gren", roer(p0, p1, 7, false, 6)]);
    for (let i = 0; i < 11; i++) { const t = 0.3 + 0.7 * (i / 10), q = p0.map((v, k) => v + (p1[k] - v) * t), v = a + i * 2.4 + r() * 0.6, L = h * (0.1 + 0.07 * r()), W = L * 0.24, op = 0.25 + r() * 0.5, d = [Math.cos(v), Math.sin(v)], s = [-d[1], d[0]], k = B.pts.length;
      for (const [u, w] of [[0, 0.08], [0.25, 0.85], [0.55, 1], [0.8, 0.6], [1, 0.02]]) { const ch = q[2] + L * (u * op - u * u * 0.75); for (const e of [-1, 0, 1]) B.pts.push([q[0] + d[0] * L * u + s[0] * W * w * e, q[1] + d[1] * L * u + s[1] * W * w * e, ch + (e ? W * w * 0.3 : 0)]); }
      for (let j = 0; j < 4; j++) for (const e of [0, 1]) { const m = k + j * 3 + e; B.faces.push([m, m + 1, m + 4, m + 3]); } }
  }
  ud.push(["s_blad", B]); return ud;
}

/** Pynt til alle etager. step = etagehøjde med dæk. Returnerer [[materiale, { pts, faces }]] i mm. */
export function indretningsstil(m0, n, step, rum) {
  const ud = [];
  for (let k = 0; k < n; k++) {
    const its = itemsOn(m0, k).map((i) => ({ ...i, w: i.w || CATALOG[i.type]?.w || 500, d: i.d || CATALOG[i.type]?.d || 500, h: CATALOG[i.type]?.h || 800 })), z0 = k * step + 1, etage = (w) => (w.floor || 0) === k;
    const L = (it) => { const a = ((it.rot || 0) * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a); return (x, y, z) => [it.x + x * c + y * s, it.y + x * s - y * c, z]; }, kasse = (P, x0, y0, a, x1, y1, b) => ({ pts: [[x0, y1, a], [x1, y1, a], [x1, y0, a], [x0, y0, a], [x0, y1, b], [x1, y1, b], [x1, y0, b], [x0, y0, b]].map((q) => P(...q)), faces: KASSE });
    const fri = (x, y, r, u = null) => !its.some((i) => { if (i === u) return false; const q = (i.rot || 0) % 180 === 90, w = (q ? i.d : i.w) / 2 + r, d = (q ? i.w : i.d) / 2 + r; return Math.abs(i.x - x) < w && Math.abs(i.y - y) < d; });
    const rumAf = (x, y) => rum.find((r) => r.k === k && (r.rects?.length ? r.rects : [r.bbox]).some((b) => x > b.x0 && x < b.x1 && y > b.y0 && y < b.y1));
    /** Væggen lige bag et møbel: afstanden fra bagkanten til vægfladen (mm), eller null, hvis der er åbning eller langt til væggen. */
    const vaegBag = (it, B) => { const P = L(it), b = P(0, -it.d / 2, 0), f = P(0, -it.d / 2 - 100, 0), nx = (f[0] - b[0]) / 100, ny = (f[1] - b[1]) / 100; for (const w of (m0.walls || []).filter(etage)) { const g = wallGeom(w); if (Math.abs(g.nx * nx + g.ny * ny) < 0.98) continue; const a = (w.x1 - b[0]) * nx + (w.y1 - b[1]) * ny - (w.thickness || 100) / 2, u = (b[0] - w.x1) * g.ux + (b[1] - w.y1) * g.uy; if (a < -60 || a > 450 || u - B / 2 < 60 || u + B / 2 > g.len - 60) continue; if ((w.openings || []).some((o) => Math.abs(o.pos - u) < o.width / 2 + B / 2 + 60)) return null; return a; } return null; };
    const billede = (it, x, w, h, z, a, farver) => { const P = L(it), y = -it.d / 2 - a + 14, f = 22; ud.push(["s_ramme", kasse(P, x - w / 2, y - 6, z, x + w / 2, y + 22, z + h)], ["s_papir", kasse(P, x - w / 2 + f, y + 20, z + f, x + w / 2 - f, y + 24, z + h - f)]);
      // Et enkelt, abstrakt motiv: en sol og bløde bakker
      const N = 28, cx = x + w * 0.1, cz = z + h * 0.62, r = Math.min(w, h) * 0.17; ud.push([farver[0], { pts: Array.from({ length: N }, (_, i) => P(cx + Math.cos((i * 2 * Math.PI) / N) * r, y + 26, cz + Math.sin((i * 2 * Math.PI) / N) * r)), faces: [[...Array(N).keys()]] }]);
      for (const [q, top, fas, mt] of [[27, 0.44, 0.6, farver[1]], [29, 0.3, 2.6, farver[2]]]) { const pts = [], faces = []; for (let i = 0; i <= 16; i++) { const u = i / 16, X = x - w * 0.36 + w * 0.72 * u; pts.push(P(X, y + q, z + h * 0.14), P(X, y + q, z + h * (top + 0.07 * Math.sin(u * 4 + fas)))); } for (let i = 0; i < 16; i++) faces.push([i * 2, i * 2 + 2, i * 2 + 3, i * 2 + 1]); ud.push([mt, { pts, faces }]); } };
    const F1 = ["s_ler", "s_sand", "s_oliven"], F2 = ["s_sand", "s_oliven", "s_ler"], harTaeppe = its.some((i) => i.type === "taeppe");
    for (const it of its) {
      const P = L(it);
      if (/^(?:sofa|sofa2|hjoernesofa)$/.test(it.type)) {
        const r = rumAf(it.x, it.y), W = it.w + 300, D = 1900, y0 = it.type === "hjoernesofa" ? -it.d / 2 + 700 : it.d / 2 - 260;
        const inde = (x, y) => { const q = P(x, y, 0); return rumAf(q[0], q[1]) === r; };
        if (r && !harTaeppe && inde(-W / 2, y0 + D) && inde(W / 2, y0 + D)) ud.push(["s_taeppe", kasse(P, -W / 2, y0, z0 + 7, W / 2, y0 + D, z0 + 18)], ["s_taeppe2", kasse(P, -W / 2 + 90, y0 + 90, z0 + 9, W / 2 - 90, y0 + 104, z0 + 19.5)], ["s_taeppe2", kasse(P, -W / 2 + 90, y0 + D - 104, z0 + 9, W / 2 - 90, y0 + D - 90, z0 + 19.5)]);
        const a = vaegBag(it, 1750); if (a != null) { billede(it, -430, 700, 950, z0 + 1080, a, F1); billede(it, 430, 700, 950, z0 + 1080, a, F2); }
        // En plante for enden af sofaen, hvor der er plads
        for (const e of [1, -1]) { const q = P(e * (it.w / 2 + 330), -it.d / 2 + 260, 0); if (r && rumAf(q[0], q[1]) === r && [[260, 0], [-260, 0], [0, 260], [0, -260]].every(([x, y]) => rumAf(q[0] + x, q[1] + y) === r) && fri(q[0], q[1], 260, it) && !dørNaer(m0, k, q)) { ud.push(...stueplante([q[0], q[1], z0 + 7], 1500, 3 + k)); break; } }
      }
      if (it.type === "sofabord") { const t = z0 + it.h + 7; for (const [i, [w, d, h, mt]] of [[270, 200, 28, "s_papir"], [240, 180, 24, "s_ler"]].entries()) ud.push([mt, kasse(P, -it.w * 0.22 - w / 2 + i * 8, -d / 2, t + (i ? 28 : 0), -it.w * 0.22 + w / 2 + i * 8, d / 2, t + (i ? 28 : 0) + h)]); ud.push(...vase(P(it.w * 0.2, 0, t))); }
      if (/^(?:seng2|seng160|seng140|seng1)$/.test(it.type)) { const a = vaegBag(it, 1000); if (a != null) billede(it, 0, 1000, 700, z0 + 1280, a, F2); }
      if (/^(?:spisebord|spisebord4|spisebord8|rundbord)$/.test(it.type)) { ud.push(...vase(P(0, 0, z0 + it.h + 7))); }
      if (it.type === "koekken") { const t = z0 + 912; ud.push(["s_ramme", kasse(P, it.w * 0.02, -it.d / 2 + 60, t, it.w * 0.02 + 330, -it.d / 2 + 82, t + 430)], ["s_ramme", kasse(P, it.w * 0.02 + 210, -it.d / 2 + 88, t, it.w * 0.02 + 450, -it.d / 2 + 108, t + 310)]); for (const [i, mt] of ["s_oliven", "s_vase", "s_ler"].entries()) ud.push([mt, drej(P(it.w * 0.02 - 90 - i * 95, -it.d / 2 + 110, t), i === 0 ? [[0, 34], [190, 34], [235, 13], [290, 13], [291, 2]] : [[0, 38], [130 - i * 20, 42], [132 - i * 20, 2]], 18)]); }
      if (it.type === "koekkenoe") ud.push(["s_vase", drej(P(-it.w * 0.2, 0, z0 + 908), [[0, 60], [12, 70], [50, 140], [82, 172], [80, 164], [48, 130], [16, 50], [14, 2]], 26)], ...[[0, 0, 0], [70, 30, 1], [-62, 48, 2], [10, -72, 0], [-30, -10, 3]].map(([x, y, q], i) => [["s_ler", "s_sand", "s_oliven", "s_ler"][q], drej(P(-it.w * 0.2 + x, y, z0 + 938 + (i === 4 ? 45 : 0)), [[0, 6], [8, 24], [36, 37], [62, 25], [72, 4]], 14)]));
      if (/^(?:haandvask|vaskeskab)$/.test(it.type)) ud.push(["s_oliven", drej(P(it.w * 0.38, -it.d / 2 + 90, z0 + it.h + 24), [[0, 28], [120, 28], [135, 10], [165, 10], [166, 2]], 14)]);
      if (it.type === "skaenk") { const a = vaegBag(it, 900); if (a != null) billede(it, -it.w * 0.15, 800, 600, z0 + it.h + 330, a, F1); ud.push(...vase(P(it.w * 0.3, 0, z0 + it.h + 7))); }
    }
    // Billeder på lange, tomme vægge i opholdsrum og gange – ikke hvor der står noget højt eller hænger et i forvejen
    for (const r of rum) { if (r.k !== k || !/stue|alrum|køkken|gang|entr|værelse|kontor/i.test(r.name) || /bad|bryggers/i.test(r.name)) continue; let antal = 0;
      let S = []; try { S = wallSkins(k ? levelView(m0, k) : m0, r); } catch {} for (const s of S.filter((q) => q.z0 === 0 && q.z1 > 2200 && q.b - q.a > 2000).sort((a, b) => b.b - b.a - a.b + a.a)) { if (antal >= 2) break; const v = s.side === "e" || s.side === "w", mid = (s.a + s.b) / 2, x = v ? s.fast : mid, y = v ? mid : s.fast, L0 = s.b - s.a; if (its.some((i) => { const du = Math.abs((v ? i.y : i.x) - mid), dk = Math.abs((v ? i.x : i.y) - s.fast), q = Math.max(i.w, i.d) / 2; return dk < q + 250 && du < q + 900 && (i.h > 850 || /sofa|seng|skaenk|koekken|skab|tvbord/.test(i.type)); })) continue;
        const it = { x, y, w: 0, d: 0, rot: { n: 0, e: 270, s: 180, w: 90 }[s.side] }; if (L0 > 3600) { billede(it, -560, 900, 1200, z0 + 900, -8, F1); billede(it, 560, 900, 1200, z0 + 900, -8, F2); } else billede(it, 0, 800, 1050, z0 + 980, -8, antal ? F2 : F1); antal++; } }
  }
  return ud;
}
/** En lav vase med et par grene. */
function vase(c) { const n = 18, pts = [], faces = [], [x, y, z] = c, ud = []; for (const [h, r] of [[0, 45], [40, 68], [95, 72], [150, 48], [185, 26], [205, 32]]) for (let i = 0; i < n; i++) { const a = (i * 2 * Math.PI) / n; pts.push([x + Math.cos(a) * r, y + Math.sin(a) * r, z + h]); } for (let l = 0; l < 5; l++) for (let i = 0; i < n; i++) { const j = (i + 1) % n; faces.push([l * n + i, l * n + j, (l + 1) * n + j, (l + 1) * n + i]); } ud.push(["s_vase", { pts, faces }]);
  const B = { pts: [], faces: [] }; for (let g = 0; g < 5; g++) { const a = g * 1.35 + 0.4, p0 = [x, y, z + 170], p1 = [x + Math.cos(a) * (90 + g * 14), y + Math.sin(a) * (90 + g * 14), z + 400 + (g % 3) * 55]; ud.push(["s_gren", roer(p0, p1, 2.5, false, 5)]); for (let i = 0; i < 7; i++) { const t = 0.4 + i * 0.1, q = p0.map((v, k) => v + (p1[k] - v) * t), v = a + (i % 2 ? 1.2 : -1.2), d = [Math.cos(v), Math.sin(v)], s = [-d[1], d[0]], L = 62, k = B.pts.length; B.pts.push(q, [q[0] + d[0] * L * 0.5 + s[0] * 15, q[1] + d[1] * L * 0.5 + s[1] * 15, q[2] + 20], [q[0] + d[0] * L, q[1] + d[1] * L, q[2] + 14], [q[0] + d[0] * L * 0.5 - s[0] * 15, q[1] + d[1] * L * 0.5 - s[1] * 15, q[2] + 20]); B.faces.push([k, k + 1, k + 2, k + 3]); } } ud.push(["s_blad", B]); return ud; }
/** Står punktet i vejen for en dør? */
function dørNaer(m0, k, q) { return (m0.walls || []).some((w) => (w.floor || 0) === k && (w.openings || []).some((o) => { if (o.type !== "door" && !o.open) return false; const g = wallGeom(w); return Math.hypot(w.x1 + g.ux * o.pos - q[0], w.y1 + g.uy * o.pos - q[1]) < o.width / 2 + 550; })); }
