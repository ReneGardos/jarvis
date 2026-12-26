// Det faste inventar i rummene på fotobillederne: indvendige døre med karm og greb, fodlister, vinduesplader, stikkontakter og pendler,
// og udenfor rygning, hoveddørens trin og måtte. Døre, vinduer og tag følger tegningen. Pendler, kontakter og måtte er pynt.
import { wallGeom } from "./cad.js";
import { outwardSign } from "./cad-build.js";
import { CATALOG } from "./cad-items.js";
import { itemsOn } from "./levels.js";
import { buildRoof, roofPlan } from "./roof3d.js";

const KASSE = [[0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]];
export const RUM_MAT = {
  r_dør: { art: "lak", farve: "#eeece6", ru: 0.42 }, r_karm: { art: "maling", farve: "#f3f1eb" }, r_greb: { art: "metal", farve: "#2b2d30", ru: 0.35 }, r_plade: { art: "maling", farve: "#f1efe9" }, r_trin: { art: "g_klinke", farve: "#8d8b86", fuge: "#66645f", b: 0.6, l: 0.6 },
  r_kontakt: { art: "lak", farve: "#fbfbf9", ru: 0.3 }, r_skygge: { art: "lak", farve: "#26282b", ru: 0.5 }, r_paere: { art: "skaerm", farve: "#ffe3b0" }, r_maatte: { art: "stof", farve: "#4c4034", ru: 1 },
};

/** Et drejet legeme om en lodret akse. profil = [[højde, radius]]. */
export function drej([x, y, z], profil, n = 28) { const pts = [], faces = []; for (const [h, r] of profil) for (let i = 0; i < n; i++) { const a = (i * 2 * Math.PI) / n; pts.push([x + Math.cos(a) * r, y + Math.sin(a) * r, z + h]); } for (let l = 0; l < profil.length - 1; l++) for (let i = 0; i < n; i++) { const j = (i + 1) % n; faces.push([l * n + i, l * n + j, (l + 1) * n + j, (l + 1) * n + i]); } return { pts, faces }; }

/** En kasse langs en væg: u0–u1 langs væggen, k0–k1 på tværs (fra vægmidten), z0–z1 i højden. */
const langs = (w, g) => (u0, u1, k0, k1, z0, z1) => { const P = (u, k, z) => [w.x1 + g.ux * u + g.nx * k, w.y1 + g.uy * u + g.ny * k, z], [a, b] = k0 < k1 ? [k0, k1] : [k1, k0]; return { pts: [P(u0, a, z0), P(u1, a, z0), P(u1, b, z0), P(u0, b, z0), P(u0, a, z1), P(u1, a, z1), P(u1, b, z1), P(u0, b, z1)], faces: KASSE }; };

/** Indvendige døre, gerigter, vinduesplader og kontakter. m er huset med alle etager lagt oven på hinanden. */
export function rumdetaljer(m) {
  const ud = [];
  for (const w of m.walls || []) {
    if (w.naht || w.facade) continue; const g = wallGeom(w), K = langs(w, g), t = w.thickness || 300, z = w.z0 || 0, ude = w.type !== "int", s = ude ? outwardSign(w, m) : 0;
    for (const o of w.openings || []) {
      const a = o.pos - o.width / 2, b = o.pos + o.width / 2, bund = z + (o.sill || 0), top = bund + o.height;
      if (ude) {   // vinduesplade og gerigt indvendigt
        const k = -s * t / 2; if (o.open || o.style === "garage") continue;
        if ((o.sill || 0) > 250) ud.push(["r_plade", K(a - 45, b + 45, k - s * 38, k + s * Math.max(20, t * 0.4 - 60), bund - 12, bund + 10)]);
        continue;
      }
      // Gerigter på begge sider og karm i hullet
      for (const e of [-1, 1]) { const k0 = e * t / 2 - e * 2, k1 = e * (t / 2 + 16); for (const [u0, u1, z0, z1] of [[a - 58, a + 4, bund, top + 58], [b - 4, b + 58, bund, top + 58], [a + 4, b - 4, top - 4, top + 58]]) ud.push(["r_karm", K(u0, u1, k0, k1, z0, z1)]); }
      for (const [u0, u1, z0, z1] of [[a - 1, a + 22, bund, top], [b - 22, b + 1, bund, top], [a + 22, b - 22, top - 22, top + 1]]) ud.push(["r_karm", K(u0, u1, -t / 2 + 1, t / 2 - 1, z0, z1)]);
      if (o.type !== "door" || o.open || o.width > 1250) continue;
      const bl = -t / 2 + 34; ud.push(["r_dør", K(a + 25, b - 25, bl - 20, bl + 20, bund + 8, top - 25)]);
      for (const e of [-1, 1]) { const u = b - 90, k = bl + e * 20; ud.push(["r_greb", K(u - 26, u + 26, k, k + e * 7, z + 990, z + 1042)], ["r_greb", K(u - 9, u + 9, k + e * 7, k + e * 48, z + 1007, z + 1025)], ["r_greb", K(u - 125, u + 9, k + e * 40, k + e * 56, z + 1007, z + 1025)]); }
      // En afbryder ved siden af døren, hvor der er væg nok
      for (const e of [-1, 1]) { const u = b + 58 + 110; if (u + 50 < g.len - 60 && !(w.openings || []).some((q) => q !== o && Math.abs(q.pos - u) < q.width / 2 + 60)) ud.push(["r_kontakt", K(u - 41, u + 41, e * t / 2, e * (t / 2 + 15), z + 960, z + 1042)], ["r_kontakt", K(u - 26, u + 26, e * (t / 2 + 15), e * (t / 2 + 19), z + 975, z + 1027)]); }
    }
  }
  return ud;
}

/** Fodliste langs et stykke væg (fra wallSkins). z er gulvets højde. */
export function fodliste(s, z = 0) {
  const ind = s.side === "n" || s.side === "e" ? -1 : 1, v = s.side === "e" || s.side === "w", f = s.fast - ind * 4, q = f + ind * 17, [a, b] = f < q ? [f, q] : [q, f], P = v ? [[a, s.a], [b, s.a], [b, s.b], [a, s.b]] : [[s.a, a], [s.b, a], [s.b, b], [s.a, b]];
  return ["r_karm", { pts: [...P.map((p) => [...p, z + 1]), ...P.map((p) => [...p, z + 88])], faces: KASSE }];
}

/** Pendler over spiseborde og køkkenøer. Står der allerede en pendel på tegningen, sættes der ikke flere op. */
export function pendler(m0, n, step, H) {
  const ud = []; for (let k = 0; k < n; k++) { const its = itemsOn(m0, k), P = its.filter((i) => i.type === "pendel"); for (const it of its) {
    if (!/^(?:spisebord|spisebord4|spisebord8|rundbord|koekkenoe)$/.test(it.type) || P.some((p) => Math.hypot(p.x - it.x, p.y - it.y) < 1500)) continue;
    const w = it.w || CATALOG[it.type].w, oe = it.type === "koekkenoe", a = ((it.rot || 0) * Math.PI) / 180, antal = it.type === "rundbord" ? 1 : oe ? (w > 1700 ? 3 : 2) : w > 1500 ? 2 : 1, z = k * step + (oe ? 1640 : 1480), R = oe ? 95 : antal === 1 ? 260 : 190;
    for (let i = 0; i < antal; i++) { const u = (w * (i + 0.5)) / antal - w / 2, c = [it.x + Math.cos(a) * u, it.y + Math.sin(a) * u, z], h = oe ? 210 : R * 0.95; ud.push(["r_skygge", drej(c, [[0, R], [h * 0.35, R * 0.93], [h * 0.68, R * 0.66], [h * 0.9, R * 0.3], [h, 24], [h + 60, 20], [h + 62, 3], [k * step + H - z - 32, 3], [k * step + H - z - 30, 48], [k * step + H - z - 4, 48]])], ["r_paere", drej([c[0], c[1], z + h * 0.28], [[0, 4], [8, 30], [38, 42], [70, 26], [90, 4]], 14)]); }
  } } return ud;
}

/** Udenfor: rygning på skrå tage og et trin med måtte ved hoveddøren. erHoved(o) finder hoveddøren. */
export function udedetaljer(m, m0, erHoved) {
  const ud = [], plan = m.roof?.type && m.roof.type !== "flat" ? roofPlan(m) : null, mk = {};
  if (plan) { buildRoof(m, plan, (() => { let i = 0; return () => i++; })(), () => {}, null, mk);
    for (const { a, b } of [...(mk.ridge || []), ...(mk.hip || [])]) { const d = b.map((v, i) => v - a[i]), L = Math.hypot(...d); if (L < 300) continue; const x = d.map((v) => v / L), h = Math.hypot(x[0], x[1]) || 1, s = [-x[1] / h, x[0] / h], pts = [], faces = [], N = 8; for (const [q, e] of [[a, -12], [b, 12]]) for (let i = 0; i <= N; i++) { const v = (Math.PI * i) / N; pts.push([q[0] + s[0] * Math.cos(v) * 118 + x[0] * e, q[1] + s[1] * Math.cos(v) * 118 + x[1] * e, q[2] + Math.sin(v) * 72 - 34 + x[2] * e]); } for (let i = 0; i < N; i++) faces.push([i, i + 1, i + N + 2, i + N + 1]); faces.push([...Array(N + 1).keys()].reverse(), [...Array(N + 1).keys()].map((i) => i + N + 1)); ud.push(["rygning", { pts, faces }]); } }
  let foer = false; for (const w of m0.walls || []) { if (w.type === "int" || (w.floor || 0) > 0 || foer) continue; const o = (w.openings || []).find(erHoved); if (!o) continue; foer = true; const g = wallGeom(w), K = langs(w, g), s = outwardSign(w, m0), t = (w.thickness || 300) / 2; ud.push(["r_trin", K(o.pos - o.width / 2 - 320, o.pos + o.width / 2 + 320, s * (t + 1), s * (t + 1150), -195, -42)], ["r_maatte", K(o.pos - 420, o.pos + 420, s * (t + 130), s * (t + 640), -43, -26)]); }
  return ud;
}
