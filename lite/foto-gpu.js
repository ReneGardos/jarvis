// Fotorealistiske billeder direkte på telefonen: en lille strålemotor (path tracer) i WebGL2.
// Lyset følges fra kameraet rundt i huset, som det gør i virkeligheden: sol, himmel, vinduer, lamper, spejlinger og skygger.
// Regnes i små felter, så telefonen ikke fryser, og billedet bliver roligere for hver omgang. Intet sendes nogen steder hen.

const hexLin = (h) => [1, 3, 5].map((i) => { const x = parseInt(h.slice(i, i + 2), 16) / 255; return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; });
const T = { plan: 0, sten: 1, graes: 2, blad: 3, trae: 4, glas: 5, lys: 6 };
export const UDE = new Set(["facade", "tag", "stern", "sokkel", "belaegning", "bund", "port", "jord", "haek", "krone", "straa", "bark", "kerne"]);

/** Materialet som tal til grafikchippen. Samme mål på sten, planker og fliser som i Blender-udgaven. */
export function matTal(navn, d) {
  const c = hexLin(d.farve || "#cccccc"), o = { type: T.plan, c, fuge: hexLin(d.fuge || d.farve || "#888888"), ru: d.ru ?? 0.5, bw: 0, rh: 0, mo: 0, of: 0.5, drej: 0, var: 0.12, dyb: 0, metal: 0, korn: 0, boelge: 0, lys: 0, ude: UDE.has(navn) || d.ude ? 1 : 0 }, sten = (bw, rh, mo, of, x = {}) => Object.assign(o, { type: T.sten, bw, rh, mo, of }, x), moerk = (f) => c.map((v) => v * f);
  switch (d.art) {
    case "glas": o.type = T.glas; break;
    case "brick": sten(0.24, 0.0667, 0.011, 0.5, { var: 0.3, dyb: 0.005, ru: 0.9, korn: 0.16, metal: 0.2 }); break;
    case "longbrick": sten(0.54, 0.05, 0.01, 0.5, { var: 0.25, dyb: 0.005, ru: 0.9, korn: 0.16, metal: 0.2 }); break;
    case "stik": sten(0.228, 0.0667, 0.011, 0, { drej: 1, var: 0.3, dyb: 0.005, ru: 0.9, korn: 0.16, metal: 0.2 }); break;   // metal 0,2 = brændt sten: egne farver pr. sten
    case "boardV": case "boardH": sten(3.6, 0.125, 0.008, -1, { drej: d.art === "boardV" ? 1 : 0, var: 0.22, dyb: 0.01, ru: 0.75, korn: 0.25, fuge: moerk(0.2) }); break;
    case "tile": sten(0.3, 0.35, 0.008, 0, { boelge: 0.3, var: 0.16, dyb: 0.012, ru: 0.62, fuge: moerk(0.4) }); break;
    case "wave": sten(1, 1.5, 0.006, 0, { boelge: 0.177, var: 0.08, dyb: 0.006, ru: 0.8, fuge: moerk(0.5) }); break;
    case "slate": sten(0.3, 0.2, 0.005, 0.5, { var: 0.2, dyb: 0.005, ru: 0.55, fuge: moerk(0.4) }); break;
    case "seam": sten(0.5, 300, 0.03, 0, { var: 0.03, dyb: -0.02, ru: 0.4, fuge: c }); break;
    case "pv": sten(1, 1.7, 0.02, 0, { var: 0.05, dyb: 0.002, ru: 0.12, fuge: moerk(2.5) }); break;
    case "panel": sten(3, 1.2, 0.01, 0, { var: 0.06, dyb: 0.006, fuge: moerk(0.35) }); break;
    case "port": sten(60, 0.5, 0.012, 0, { var: 0.02, dyb: 0.006, ru: 0.45, fuge: moerk(0.4) }); break;
    case "thatch": case "green": Object.assign(o, { korn: 0.7, ru: 0.95, dyb: 0.02 }); break;
    case "render": case "beton": case "maling": case "v_maling": case "g_plan": Object.assign(o, { ru: 0.88, korn: d.art === "render" || d.art === "beton" ? 0.12 : 0.02 }); break;
    case "l_traebeton": sten(d.l || 1.2, d.b || 0.6, 0.005, 0, { var: 0.05, dyb: 0.003, ru: 0.98, korn: 0.9, fuge: hexLin(d.fuge || d.farve) }); break;   // Troldtekt: korn over 0,8 = træuld på kryds og tværs
    case "l_lamel": sten(8, d.b || 0.04, 0.014, 0, { var: 0.16, dyb: 0.012, korn: 0.2, fuge: moerk(0.07) }); break;
    case "g_beton": Object.assign(o, { ru: 0.35, korn: 0.18 }); break;
    case "grus": Object.assign(o, { type: T.sten, bw: 0.022, rh: 0.018, mo: 0.005, of: -1, var: 0.45, dyb: 0.004, ru: 0.92, fuge: moerk(0.55) }); break;
    case "g_terrazzo": sten(0.03, 0.025, 0.004, -1, { var: 0.5, ru: 0.25, fuge: c }); break;
    case "g_planke": sten(d.l || 2.2, d.b || 0.18, 0.0022, -1, { var: 0.16, dyb: 0.0006, ru: 0.42, korn: 0.3, fuge: moerk(0.3) }); break;
    case "g_sildeben": sten(d.l || 0.35, d.b || 0.07, 0.002, 0.5, { var: 0.3, dyb: 0.0005, ru: 0.42, korn: 0.25, fuge: moerk(0.35) }); break;
    case "g_klinke": case "g_tern": sten(d.l || 0.6, d.b || 0.6, 0.004, d.forbandt ? 0.5 : 0, { var: d.art === "g_tern" ? 0 : 0.07, dyb: 0.001, ru: 0.4, korn: 0.05, fuge: hexLin(d.fuge || "#888888") }); break;
    case "v_flise": sten(d.b || 0.2, d.l || 0.1, 0.003, d.forbandt ? 0.5 : 0, { var: 0.05, dyb: 0.0012, ru: d.blank ? 0.1 : 0.4, fuge: hexLin(d.fuge || "#999999") }); break;
    case "v_lamel": sten(8, 0.04, 0.014, 0, { drej: 1, var: 0.12, dyb: 0.015, korn: 0.2, fuge: moerk(0.06) }); break;
    case "moebeltrae": Object.assign(o, { type: T.trae, ru: 0.45, korn: 0.3 }); break;
    case "metal": Object.assign(o, { metal: 1, ru: Math.max(0.03, d.ru ?? 0.3) }); break;
    case "stof": Object.assign(o, { ru: 1, korn: 0.12 }); break;
    case "skaerm": Object.assign(o, { type: T.lys, lys: 1.6 }); break;
    case "graes": Object.assign(o, { type: T.graes, ru: 0.95 }); break;
    case "blad": Object.assign(o, { type: T.blad, ru: 0.75, var: d.farve ? 1 : 0 }); break;
    default: o.ru = d.ru ?? 0.45;
  }
  return o;
}

/** Fast tilfældighed, så hæk og træer står ens fra gang til gang. */
const lod = (s) => () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
/** Have: jord, hæk, træer og græsstrå tæt på kameraet. */
export function have(S, kam) {
  const G = [], r = lod(11), h = S.hus, g = S.haek, X0 = h.x0 - g, X1 = h.x1 + g, Y0 = h.y0 - g, Y1 = h.y1 + g, J = -0.15, del = (mat) => { const d = { mat, v: [], f: [] }; G.push(d); return d; }, tri = (d, a, b, c) => { const n = d.v.length / 3; d.v.push(...a, ...b, ...c); d.f.push([n, n + 1, n + 2]); }, gs = () => (r() + r() + r() - 1.5) * 1.1;
  const jord = del("jord"); jord.v.push(-1500, -1500, J, 1500, -1500, J, 1500, 1500, J, -1500, 1500, J); jord.f.push([0, 1, 2, 3]);
  const kasse = (d, x0, y0, z0, x1, y1, z1) => { const n = d.v.length / 3; for (const z of [z0, z1]) d.v.push(x0, y0, z, x1, y0, z, x1, y1, z, x0, y1, z); for (const f of [[4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]]) d.f.push(f.map((i) => i + n)); };
  const kerne = del("kerne"), blade = del("haek"); for (const q of [[X0 - 0.25, Y0 - 0.25, X1 + 0.25, Y0 + 0.25], [X0 - 0.25, Y1 - 0.25, X1 + 0.25, Y1 + 0.25], [X0 - 0.25, Y0, X0 + 0.25, Y1], [X1 - 0.25, Y0, X1 + 0.25, Y1]]) kasse(kerne, q[0], q[1], J, q[2], q[3], 1.55);
  const lx = X1 - X0, ly = Y1 - Y0, omk = 2 * (lx + ly), nb = Math.min(46000, Math.round(omk * (kam?.ude === false ? 110 : 330))); for (let i = 0; i < nb; i++) { const t = r() * omk, w = r() < 0.75 ? (r() < 0.5 ? -1 : 1) * (0.24 + r() * 0.16) : (r() - 0.5) * 0.6, z = J + 1.74 * Math.sqrt(r()) + 0.07 * Math.sin(t * 1.7) + 0.05 * Math.sin(t * 4.3), p = t < lx ? [X0 + t, Y0 + w] : t < lx + ly ? [X1 + w, Y0 + t - lx] : t < 2 * lx + ly ? [X1 - (t - lx - ly), Y1 + w] : [X0 + w, Y1 - (t - 2 * lx - ly)], s = 0.125, a = () => [p[0] + gs() * s, p[1] + gs() * s, z + gs() * s]; tri(blade, a(), a(), a()); }
  const sne = S.vejr === "sne", krone = del("krone"), bark = del("bark"), gren = (a, v, l, t, dyb) => { const b = a.map((q, i) => q + v[i] * l), P = (q, u, k) => { const w = (k * 2 * Math.PI) / 3; return [q[0] + Math.cos(w) * u, q[1] + Math.sin(w) * u, q[2]]; }; for (let k = 0; k < 3; k++) { tri(bark, P(a, t, k), P(a, t, k + 1), P(b, t * 0.6, k + 1)); tri(bark, P(a, t, k), P(b, t * 0.6, k + 1), P(b, t * 0.6, k)); } if (dyb) for (let k = 0; k < 4; k++) { let u = v.map((q) => q + gs() * 0.75); u[2] += 0.15; const L = Math.hypot(...u) || 1; gren(a.map((q, i) => q + (b[i] - q) * (0.45 + 0.55 * r())), u.map((q) => q / L), l * (0.55 + r() * 0.25), t * 0.55, dyb - 1); } };
  // Et træ: stamme, hovedgrene og en krone af løvklynger ude på grenene. antal = klynger, blad = bladenes størrelse (m)
  const trae = (x, y, H, antal, pr0, blad) => { const pr = kam?.ude === false ? Math.round(pr0 * 0.4) : pr0; const R = H * 0.015, bund = H * (0.14 + r() * 0.08), skaev = [gs() * 0.03 * H, gs() * 0.03 * H], P = (a, z, u) => [x + skaev[0] * (z - J) / H + Math.cos(a) * u, y + skaev[1] * (z - J) / H + Math.sin(a) * u, z]; for (let k = 0; k < 7; k++) { const a = (k * 2 * Math.PI) / 7, b = ((k + 1) * 2 * Math.PI) / 7; tri(bark, P(a, J, R * 1.5), P(b, J, R * 1.5), P(b, H * 0.5, R * 0.45)); tri(bark, P(a, J, R * 1.5), P(b, H * 0.5, R * 0.45), P(a, H * 0.5, R * 0.45)); }
    if (sne) { for (let k = 0; k < 8; k++) { const w = r() * 6.283; gren([x, y, J + H * (0.28 + 0.37 * r())], [Math.cos(w) * 0.75, Math.sin(w) * 0.75, 0.66], H * 0.26, R * 0.55, pr0 > 60 ? 3 : 1); } return; }   // om vinteren står træerne uden blade
    const br = H * (0.3 + r() * 0.07); for (let k = 0; k < antal; k++) { const v = k * 2.39996 + r() * 0.6, h = (k + 0.5) / antal, bue = Math.sin(Math.PI * Math.min(1, 0.18 + h * 0.86)) ** 0.7, u = br * bue * (0.55 + 0.45 * Math.sqrt(r())), m = [x + skaev[0] + Math.cos(v) * u, y + skaev[1] + Math.sin(v) * u, J + bund + (H - bund) * (0.08 + h * 0.88)], f = [x + skaev[0] * 0.6, y + skaev[1] * 0.6, Math.max(J + bund, m[2] - u * 0.8)]; if (pr0 > 60) { const d = m.map((q, i) => q - f[i]), L = Math.hypot(...d) || 1; gren(f, d.map((q) => q / L), L * 0.95, R * 0.28, 0); }
      const s = H * 0.074 * (0.75 + r() * 0.5); for (let b = 0; b < pr; b++) { const c = [m[0] + gs() * s * 1.75, m[1] + gs() * s * 1.75, m[2] + gs() * s * 1.15], a = () => c.map((w) => w + gs() * blad); tri(krone, a(), a(), a()); } } };
  const cx = (X0 + X1) / 2, cy = (Y0 + Y1) / 2, iVejen = (x, y, e) => kam && Math.hypot(x - kam.pos[0], y - kam.pos[1]) < e;
  // Træer, som er tegnet på situationsplanen, står på deres rigtige plads – undtagen lige foran kameraet
  const plan = S.traeer || []; for (const t of plan) { const f = kam && [kam.maal[0] - kam.pos[0], kam.maal[1] - kam.pos[1]], L = f && Math.hypot(...f), a = f ? ((t.x - kam.pos[0]) * f[0] + (t.y - kam.pos[1]) * f[1]) / L : 0, b = f ? Math.abs((t.x - kam.pos[0]) * f[1] - (t.y - kam.pos[1]) * f[0]) / L : 99; if (kam?.ude && a > -t.d && a < L * 0.8 && b < a * 0.62 + t.d * 0.6 && kam.pos[2] < 4) { S.skjulteTraeer = (S.skjulteTraeer || 0) + 1; continue; } trae(t.x, t.y, t.h, 40, 115, 0.3); }
  for (let i = 0; i < 9; i++) { const v = (2 * Math.PI * (i + 0.15 + r() * 0.55)) / 9, x = cx + Math.cos(v) * (lx / 2 + 4 + r() * 7), y = cy + Math.sin(v) * (ly / 2 + 4 + r() * 7), H = 7 + r() * 5; if (!iVejen(x, y, 9)) trae(x, y, H, 44, 115, 0.36); }
  // Skel af store træer længere ude, så man ikke ser en flad horisont
  for (let i = 0; i < 46; i++) { const v = (2 * Math.PI * (i + r() * 0.9)) / 46, a = 34 + r() * 38, x = cx + Math.cos(v) * (lx / 2 + a), y = cy + Math.sin(v) * (ly / 2 + a); if (!iVejen(x, y, 25)) trae(x, y, 9 + r() * 8, 24, 44, 1.0); }
  for (let i = 0; i < 9000; i++) { const v = r() * 6.283, a = 38 + r() * 6, h = 3.2 * Math.sqrt(r()) * (0.7 + 0.5 * Math.sin(v * 13) * Math.sin(v * 5)), p = [cx + Math.cos(v) * (lx / 2 + a), cy + Math.sin(v) * (ly / 2 + a), J + h], q = () => p.map((w) => w + gs() * 0.55); if (!iVejen(p[0], p[1], 12)) tri(sne ? bark : krone, q(), q(), q()); }
  // Et træ bag kameraet, som kaster sin skygge ind over plænen. Det må ikke stå på noget eller ses i billedet
  if (kam?.ude && !kam.fri && kam.pos[2] < 4 && S.vejr === "klart" && kam.lys !== "aften") { const s = lysTil(S, kam).sD, l = Math.hypot(s[0], s[1]), f = [kam.maal[0] - kam.pos[0], kam.maal[1] - kam.pos[1]], fl = Math.hypot(...f), x = kam.pos[0] + (s[0] / l) * 9.5 + (f[0] / fl) * 6.5, y = kam.pos[1] + (s[1] / l) * 9.5 + (f[1] / fl) * 6.5, foran = ((x - kam.pos[0]) * f[0] + (y - kam.pos[1]) * f[1]) / fl; if (foran < 3 && !S.haard.some((q) => x > q[0] - 2 && x < q[2] + 2 && y > q[1] - 2 && y < q[3] + 2) && (x < h.x0 - 3 || x > h.x1 + 3 || y < h.y0 - 3 || y > h.y1 + 3)) trae(x, y, 9, 34, 90, 0.34); }
  if (!sne && kam?.ude && kam.pos[2] < 4) { const st = del("straa"), d0 = [kam.maal[0] - kam.pos[0], kam.maal[1] - kam.pos[1]], L = Math.hypot(...d0) || 1, d = d0.map((v) => v / L), tx = (18 / kam.linse) * 1.1; for (let i = 0; i < 42000; i++) { const a = 1.6 + 13 * r() * r() ** 0.35, s = (r() * 2 - 1) * tx * a, x = kam.pos[0] + d[0] * a - d[1] * s, y = kam.pos[1] + d[1] * a + d[0] * s; if (S.haard.some((q) => x > q[0] && x < q[2] && y > q[1] && y < q[3])) continue; const v = r() * 6.283, w = 0.0028 + a * 0.0004, hh = 0.022 + r() * 0.04, b = r() * 0.03; tri(st, [x - Math.cos(v) * w, y - Math.sin(v) * w, J], [x + Math.cos(v) * w, y + Math.sin(v) * w, J], [x - Math.sin(v) * b, y + Math.cos(v) * b, J + hh]); } }
  // Prydgræs helt tæt på kameraet i det ene hjørne: det giver dybde, som når en fotograf stiller sig bag et bed
  if (!sne && kam?.ude && !kam.fri && kam.pos[2] < 4) { const st = G.find((q) => q.mat === "straa"), d0 = [kam.maal[0] - kam.pos[0], kam.maal[1] - kam.pos[1]], L = Math.hypot(...d0) || 1, d = d0.map((q) => q / L), tx = 18 / kam.linse, so = lysTil(S, kam).sD, si = so[0] * d[1] - so[1] * d[0] > 0 ? -1 : 1; if (st) for (let k = 0; k < 4; k++) { const a = 2.6 + k * 0.55 + r() * 0.3, b = si * tx * a * (0.93 + r() * 0.16), x0 = kam.pos[0] + d[0] * a + d[1] * b, y0 = kam.pos[1] + d[1] * a - d[0] * b; if (S.haard.some((q) => x0 > q[0] && x0 < q[2] && y0 > q[1] && y0 < q[3])) continue; for (let i = 0; i < 520; i++) { const v = r() * 6.283, w = r() * 6.283, hh = (0.42 + r() * 0.42), u = 0.1 + r() * r() * 0.55, x = x0 + gs() * 0.09, y = y0 + gs() * 0.09, B = 0.0016 + r() * 0.0014, c = [x + Math.cos(v) * u * hh * 0.35, y + Math.sin(v) * u * hh * 0.35, J + hh * 0.62], e = [x + Math.cos(v) * u * hh, y + Math.sin(v) * u * hh, J + hh * (1 - u * 0.3)], q = [Math.cos(w) * B, Math.sin(w) * B]; tri(st, [x - q[0], y - q[1], J], [x + q[0], y + q[1], J], [c[0] + q[0], c[1] + q[1], c[2]]); tri(st, [x - q[0], y - q[1], J], [c[0] + q[0], c[1] + q[1], c[2]], [c[0] - q[0], c[1] - q[1], c[2]]); tri(st, [c[0] - q[0], c[1] - q[1], c[2]], [c[0] + q[0], c[1] + q[1], c[2]], e); } } }
  return G;
}

/** Trekanter + søgetræ (BVH) som teksturdata. */
export function bygBVH(dele, matNr) {
  let n = 0; for (const d of dele) for (const f of d.f) n += f.length - 2;
  const P = new Float32Array(n * 9), M = new Float32Array(n), C = new Float32Array(n * 3), B = new Float32Array(n * 6); let k = 0;
  for (const d of dele) for (const f of d.f) for (let i = 1; i + 1 < f.length; i++) { const q = [f[0], f[i], f[i + 1]]; for (let a = 0; a < 3; a++) { let lo = 1e30, hi = -1e30; for (let c = 0; c < 3; c++) { const v = d.v[q[c] * 3 + a]; P[k * 9 + c * 3 + a] = v; if (v < lo) lo = v; if (v > hi) hi = v; } B[k * 6 + a] = lo; B[k * 6 + 3 + a] = hi; C[k * 3 + a] = (lo + hi) / 2; } M[k++] = matNr(d.mat); }
  const ord = new Uint32Array(n).map((_, i) => i), N = [], areal = (b) => { const x = b[3] - b[0], y = b[4] - b[1], z = b[5] - b[2]; return x < 0 ? 0 : x * y + y * z + z * x; }, tom = () => [1e30, 1e30, 1e30, -1e30, -1e30, -1e30], ind = (b, i) => { for (let a = 0; a < 3; a++) { if (B[i * 6 + a] < b[a]) b[a] = B[i * 6 + a]; if (B[i * 6 + 3 + a] > b[3 + a]) b[3 + a] = B[i * 6 + 3 + a]; } };
  const byg = (s, e, dyb) => {
    const id = N.length, b = tom(), cb = [1e30, 1e30, 1e30, -1e30, -1e30, -1e30]; N.push(null); for (let i = s; i < e; i++) { ind(b, ord[i]); for (let a = 0; a < 3; a++) { const c = C[ord[i] * 3 + a]; if (c < cb[a]) cb[a] = c; if (c > cb[3 + a]) cb[3 + a] = c; } }
    const blad = () => { N[id] = [...b, -(s + 1), e - s]; return id; }; if (e - s <= 3 || dyb > 26) return blad();
    let best = { k: (e - s) * areal(b) }, K = 12; for (let a = 0; a < 3; a++) { const w = cb[3 + a] - cb[a]; if (w < 1e-7) continue; const bi = Array.from({ length: K }, () => ({ n: 0, b: tom() })); for (let i = s; i < e; i++) { const q = bi[Math.min(K - 1, Math.floor(((C[ord[i] * 3 + a] - cb[a]) / w) * K))]; q.n++; ind(q.b, ord[i]); } const L = [], sm = (x, y) => { for (let c = 0; c < 3; c++) { x[c] = Math.min(x[c], y[c]); x[3 + c] = Math.max(x[3 + c], y[3 + c]); } }; let x = tom(), c = 0; for (let i = 0; i < K - 1; i++) { sm(x, bi[i].b); c += bi[i].n; L.push(c * areal(x)); } x = tom(); c = 0; for (let i = K - 1; i > 0; i--) { sm(x, bi[i].b); c += bi[i].n; const pris = L[i - 1] + c * areal(x) + areal(b) * 0.6; if (c && c < e - s && pris < best.k) best = { k: pris, a, i, w }; } }
    let mid; if (best.a == null) { if (e - s <= 8) return blad(); mid = (s + e) >> 1; const a = [0, 1, 2].sort((p, q) => cb[3 + q] - cb[q] - (cb[3 + p] - cb[p]))[0]; ord.subarray(s, e).sort((p, q) => C[p * 3 + a] - C[q * 3 + a]); } else { let i = s, j = e - 1; while (i <= j) { if (Math.min(K - 1, Math.floor(((C[ord[i] * 3 + best.a] - cb[best.a]) / best.w) * K)) < best.i) i++; else { const t = ord[i]; ord[i] = ord[j]; ord[j--] = t; } } mid = i; if (mid === s || mid === e) return blad(); }
    const l = byg(s, mid, dyb + 1), r = byg(mid, e, dyb + 1); N[id] = [...b, l, r]; return id; };
  if (n) byg(0, n, 0);
  const node = new Float32Array(N.length * 8), tri = new Float32Array(n * 12); N.forEach((q, i) => node.set([q[0], q[1], q[2], q[6], q[3], q[4], q[5], q[7]], i * 8)); for (let i = 0; i < n; i++) { const t = ord[i], o = t * 9; tri.set([P[o], P[o + 1], P[o + 2], M[t], P[o + 3] - P[o], P[o + 4] - P[o + 1], P[o + 5] - P[o + 2], 0, P[o + 6] - P[o], P[o + 7] - P[o + 1], P[o + 8] - P[o + 2], 0], i * 12); }
  return { node, tri, n, noder: N.length };
}

const VS = `#version 300 es
void main(){ vec2 p = vec2(gl_VertexID == 1 ? 3. : -1., gl_VertexID == 2 ? 3. : -1.); gl_Position = vec4(p, 0., 1.); }`;
const FAELLES = `#version 300 es
precision highp float; precision highp int; precision highp sampler2D;
`;
const FS = FAELLES + `
layout(location=0) out vec4 oC; layout(location=1) out vec4 oA; layout(location=2) out vec4 oN;
uniform sampler2D tN, tT, tM, p0, p1, p2; uniform int uF, uNP, uNL; uniform vec2 uR; uniform vec3 cO, cX, cY, cZ, sD, sE; uniform vec4 uC; uniform float uAften, uSky, uSunR, uVaad, uSne; uniform bool uInde;
uniform vec4 pO[20], pU[20], pV[20], lP[24], lS[24];
const float PI = 3.14159265; uvec4 S;
float R(){ S = S * 1664525u + 1013904223u; S.x += S.y * S.w; S.y += S.z * S.x; S.z += S.x * S.y; S.w += S.y * S.z; S ^= S >> 16u; S.x += S.y * S.w; return float(S.x >> 8) / 16777216.; }
vec4 F(sampler2D t, int i){ return texelFetch(t, ivec2(i & 2047, i >> 11), 0); }
float H3(vec3 p){ p = fract(p * .1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float V3(vec3 p){ vec3 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(mix(H3(i), H3(i + vec3(1,0,0)), f.x), mix(H3(i + vec3(0,1,0)), H3(i + vec3(1,1,0)), f.x), f.y), mix(mix(H3(i + vec3(0,0,1)), H3(i + vec3(1,0,1)), f.x), mix(H3(i + vec3(0,1,1)), H3(i + vec3(1,1,1)), f.x), f.y), f.z); }
float fbm(vec3 p){ return .5 * V3(p) + .27 * V3(p * 2.1 + 7.) + .15 * V3(p * 4.3 + 3.) + .08 * V3(p * 8.7); }
float box(vec3 lo, vec3 hi, vec3 o, vec3 id, float t){ vec3 a = (lo - o) * id, b = (hi - o) * id, n = min(a, b), f = max(a, b); float x = max(max(n.x, n.y), max(n.z, 0.)), y = min(min(f.x, f.y), min(f.z, t)); return x <= y ? x : 1e30; }
// Løv: hver flade er en lille gren med mange blade. Mellem bladene går strålen lige igennem
bool blad(vec2 q, float nr){ q *= 5.; vec2 c = floor(q), p = fract(q) - .5; float a = H3(vec3(c, nr * .37)), f = a * 6.283; if (a < .12) return false; p = vec2(cos(f) * p.x + sin(f) * p.y, cos(f) * p.y - sin(f) * p.x); p.x += p.y * .5; return dot(p * vec2(1.9, 3.1), p * vec2(1.9, 3.1)) < 1.; }
// Nærmeste træf. skygge = true: ét træf er nok, og ruder tæller ikke.
bool traf(vec3 o, vec3 d, inout float t, out int hit, bool skygge){
  int st[32]; int sp = 0, n = 0; vec3 id = 1. / (abs(d) + vec3(1e-9)) * vec3(d.x < 0. ? -1. : 1., d.y < 0. ? -1. : 1., d.z < 0. ? -1. : 1.); hit = -1;
  for (int g = 0; g < 700; g++) {
    vec4 a = F(tN, n * 2), b = F(tN, n * 2 + 1);
    if (a.w < 0.) { int s = int(-a.w) - 1, c = int(b.w);
      for (int i = 0; i < c; i++) { int k = (s + i) * 3; vec4 v0 = F(tT, k); vec3 e1 = F(tT, k + 1).xyz, e2 = F(tT, k + 2).xyz, p = cross(d, e2); float dt = dot(e1, p); if (abs(dt) < 1e-12) continue; float iv = 1. / dt; vec3 q = o - v0.xyz; float u = dot(q, p) * iv; if (u < 0. || u > 1.) continue; vec3 r = cross(q, e1); float v = dot(d, r) * iv; if (v < 0. || u + v > 1.) continue; float x = dot(e2, r) * iv; if (x > 1e-4 && x < t) { if (v0.w > 0. && fract(v0.w) > .25 && !blad(vec2(u, v), float(s + i))) continue; if (skygge) { if (v0.w >= 0.) return true; } else { t = x; hit = s + i; } } }
      if (sp == 0) break; n = st[--sp];
    } else { int l = int(a.w), r = int(b.w); vec4 la = F(tN, l * 2), lb = F(tN, l * 2 + 1), ra = F(tN, r * 2), rb = F(tN, r * 2 + 1); float x = box(la.xyz, lb.xyz, o, id, t), y = box(ra.xyz, rb.xyz, o, id, t);
      if (x > 1e29 && y > 1e29) { if (sp == 0) break; n = st[--sp]; } else if (y > 1e29) n = l; else if (x > 1e29) n = r; else { bool nl = x <= y; n = nl ? l : r; if (sp < 31) st[sp++] = nl ? r : l; } }
  }
  return hit >= 0; }
bool fri(vec3 o, vec3 d, float l){ int h; float t = l; return !traf(o, d, t, h, true); }
vec3 himmel(vec3 d, bool sol){
  float h = max(d.z, 0.), s = max(dot(d, sD), 0.); vec3 c;
  if (uSky > .5) { float k = fbm(vec3(d.xy / (h + .25) * 1.6, 2.)); c = mix(vec3(.80,.85,.92), vec3(.52,.58,.66), smoothstep(.35,.75,k)) * (uVaad > .5 ? .72 : 1.) * (uAften > .5 ? .06 : 1.05); }
  else if (uAften > .5) { vec3 z = vec3(.045,.085,.215), m = vec3(.165,.215,.36), w = vec3(.92,.47,.24); float r = .5 + .5 * dot(normalize(d.xy + 1e-5), normalize(sD.xy)); c = mix(mix(w * (.3 + .7 * r * r), m, smoothstep(0.,.18,h)), z, smoothstep(.1,.7,h)) * 1.05; float k = fbm(vec3(d.xy / (h + .12) * 1.1, 5.)); c = mix(c, mix(vec3(.48,.27,.24), vec3(.10,.125,.21), smoothstep(0.,.35,h)), smoothstep(.55,.85,k) * .45); }
  else { c = mix(vec3(.74,.85,.98), vec3(.055,.23,.70), pow(h, .5)) * 1.22 + vec3(1.,.80,.52) * (pow(s, 6.) * .22 + pow(s, 60.) * .5); vec2 w = d.xy / (h + .16); float v = fbm(vec3(w * .55, 9.)), k = fbm(vec3(w * vec2(.8, 1.5) + v * 1.3, 1.)) + (fbm(vec3(w * 5., 4.)) - .5) * .22, q = smoothstep(.52,.80,k) * smoothstep(.02,.2,h); c = mix(c, vec3(1.32,1.29,1.26) - vec3(.34,.30,.24) * smoothstep(.68,.95,k), q * .75); }
  if (d.z < 0.) c = mix(c, uSne > .5 ? vec3(.62,.66,.72) : vec3(.10,.13,.05), smoothstep(0.,-.05,d.z));
  if (sol && s > cos(uSunR)) c += sE / (PI * uSunR * uSunR) * .5; return c; }
struct M { vec3 c, fu; float type, ru, bw, rh, mo, of, drej, var, dyb, ude, metal, korn, boel, lys; };
M hentM(int i){ vec4 a = F(tM, i * 5), b = F(tM, i * 5 + 1), c = F(tM, i * 5 + 2), d = F(tM, i * 5 + 3), e = F(tM, i * 5 + 4); return M(a.xyz, b.xyz, a.w, b.w, c.x, c.y, c.z, c.w, d.x, d.y, d.z, d.w, e.x, e.y, e.z, e.w); }
// Sten, planker og fliser: x = fuge (0–1), y = højde, z = stenens eget tal
vec3 sten(M m, vec2 u){ if (m.drej > .5) u = u.yx; u += 50.; float r = floor(u.y / m.rh), x = u.x / m.bw + (m.of < 0. ? H3(vec3(r, 3., 7.)) : m.of * mod(r, 2.)), i = floor(x); vec2 f = vec2(fract(x), fract(u.y / m.rh)); vec2 e = min(f, 1. - f) * vec2(m.bw, m.rh); float d = min(e.x, e.y), h = smoothstep(0., m.mo, d); return vec3(1. - smoothstep(m.mo * .35, m.mo * .6, d), h, H3(vec3(i, r, 1.))); }
float uld(vec2 u){ u += .02 * vec2(V3(vec3(u * 30., 3.)), V3(vec3(u * 30., 8.))); vec2 k = mat2(.77, .64, -.64, .77) * u; float a = abs(V3(vec3(u.x * 34., u.y * 260., 1.)) - .5), b = abs(V3(vec3(u.y * 34., u.x * 260., 5.)) - .5), d = abs(V3(vec3(k.x * 34., k.y * 230., 9.)) - .5); return smoothstep(.02, .2, min(a, min(b, d))); }
float hojde(M m, vec2 u){ float h = m.type == 1. ? sten(m, u).y * m.dyb : 0.; if (m.boel > 0.) h += (.5 + .5 * sin(u.x / m.boel * 2. * PI)) * .035; if (m.korn > .8) h += uld(u) * m.dyb; else if (m.korn > .5) h += V3(vec3(u * vec2(60., 12.), 1.)) * m.dyb; return h; }
void flade(M m, vec3 p, inout vec3 n, vec3 g, int b, out vec3 c, out float ru){
  c = m.c; ru = m.ru; vec3 U = abs(g.z) > .9998 ? vec3(1,0,0) : normalize(cross(vec3(0,0,1), g)), W = cross(g, U); if (abs(g.z) > .9998) W = vec3(0,1,0); vec2 u = vec2(dot(p, U), dot(p, W));
  if (m.type == 1.) { vec3 s = sten(m, u); float k = s.z * 2. - 1.; c *= 1. + k * m.var; vec2 q = m.drej > .5 ? u.yx : u; if (m.korn > .8) c *= .68 + .42 * uld(u); else if (m.korn > .0) { float w = m.bw > 1. || m.of < 0. ? V3(vec3(q.x * 2.2, q.y * 48., s.z * 40.)) * .65 + V3(vec3(q.x * 7., q.y * 150., s.z * 40.)) * .35 : V3(vec3(q * 55., s.z * 40.)); c *= 1. + (w - .5) * 2. * m.korn; } c = mix(c, m.fu * (.85 + .3 * V3(vec3(u * 30., 2.))), s.x); if (s.x > .5) ru = max(ru, .8);
    // Brændte sten: nogle er mørke og blålige, andre lyse, og hver sten sidder en anelse skævt i muren
    if (m.metal > .1 && m.metal < .3) { float x2 = fract(s.z * 17.3), x3 = fract(s.z * 53.7); vec3 k2 = mix(vec3(1.), vec3(.42,.40,.47), smoothstep(.80,.97,x2)); c = mix(vec3(dot(c, vec3(.3,.59,.11))), c, .84) * .80; k2 = mix(k2, vec3(1.18,1.05,.86), smoothstep(.75,1.,x3) * .7); c = mix(c * k2 * (.86 + .3 * fbm(p * .55)), m.fu * (.58 + .22 * V3(vec3(u * 30., 2.))), s.x); if (b < 2) n = normalize(n + (U * (x2 - .5) + W * (x3 - .5)) * .07 * (1. - s.x)); } }
  else if (m.type == 2.) { float a = fbm(vec3(p.xy * .35, 0.)), f = V3(vec3(p.xy * 38., 1.)) * .6 + V3(vec3(p.xy * 110., 4.)) * .4; c = mix(vec3(.046,.066,.020), vec3(.165,.178,.066), a * .8 + .25 * V3(vec3(p.xy * 3., 9.))) * (.55 + .8 * f); float kl = smoothstep(.5, .72, fbm(vec3(p.xy * 1.7, 21.))); c = mix(c, vec3(.20,.185,.09), smoothstep(.62,.85,fbm(vec3(p.xy * .9, 6.))) * .45); c = mix(c, c * vec3(.62, .92, .68), kl * .55); c *= .84 + .32 * fbm(vec3(p.xy * .14, 40.)); c *= .93 + .14 * smoothstep(-.35, .35, sin((p.x * .94 + p.y * .34) * 5.6)); { vec2 q = p.xy * 5.5, i = floor(q), o = fract(q) - .5; float h = H3(vec3(i, 7.)); if (h > .9 && fbm(vec3(p.xy * .55, 30.)) > .5) { vec2 w = o - (vec2(H3(vec3(i, 8.)), H3(vec3(i, 9.))) - .5) * .6; float d2 = length(w); if (d2 < .085) c = d2 < .03 ? vec3(.62,.44,.05) : vec3(.62,.62,.56); } } if (abs(g.z) < .8) { c *= min(1.7, .92 + 6. * max(0., p.z + .15)); n = normalize(vec3(0,0,1) + g * .3); } else if (b < 2) n = normalize(n + (vec3(V3(vec3(p.xy * 60., 3.)), V3(vec3(p.xy * 60., 8.)), .5) - .5) * 1.1); }
  else if (m.type == 3.) { float f = V3(p * 26.) * .7 + V3(p * 9.) * .3, a = V3(p * 1.3); c = m.var > .5 ? m.c * (.55 + .6 * f + .3 * a) : mix(vec3(.034,.058,.018), vec3(.135,.175,.055), f * .55 + a * .45); }
  else if (m.type == 4.) { vec3 q = p * vec3(1.3, 1.3, 1.3); float w = V3(vec3(q.x * 6., q.y * 60., q.z * 60.)) * .5 + V3(vec3(q.x * 60., q.y * 6., q.z * 6.)) * .5; c *= 1. + (w - .5) * 2. * m.korn; }
  else if (m.korn > 0.) c *= 1. + (fbm(p * (m.ru > .97 ? 90. : 3.)) - .5) * 2. * m.korn;
  // Vejr og vind: facaden er mørkere nederst, hvor regnen sprøjter op, og en anelse skjoldet
  if (m.ude > .5 && m.type < 2. && abs(g.z) < .3) c *= mix(.72, 1., smoothstep(-.1, .55, p.z + .3 * V3(vec3(p.xy * 2.5, 3.)))) * (.93 + .14 * fbm(vec3(p.xy * .8, p.z * .35)));
  if (b < 2 && (m.dyb != 0. || m.boel > 0.)) { float e = m.boel > 0. ? .004 : .0012, h = hojde(m, u); n = normalize(n - U * (hojde(m, u + vec2(e, 0.)) - h) / e * .8 - W * (hojde(m, u + vec2(0., e)) - h) / e * .8); if (dot(n, g) < .05) n = normalize(n + g * .3); }
}
void basis(vec3 n, out vec3 a, out vec3 b){ float s = n.z >= 0. ? 1. : -1., q = -1. / (s + n.z), w = n.x * n.y * q; a = vec3(1. + s * n.x * n.x * q, s * w, -s * n.x); b = vec3(w, s + n.y * n.y * q, -n.y); }
vec3 cosv(vec3 n){ vec3 a, b; basis(n, a, b); float r = sqrt(R()), f = 2. * PI * R(); return normalize(a * r * cos(f) + b * r * sin(f) + n * sqrt(max(0., 1. - r * r))); }
void main(){
  ivec2 px = ivec2(gl_FragCoord.xy); S = uvec4(px, uF, px.x + px.y * 7919); for (int i = 0; i < 3; i++) R();
  vec2 q = (gl_FragCoord.xy + vec2(R(), R()) - .5) / uR * 2. - 1.; vec3 o = cO, d = normalize(cZ + cX * (q.x * uC.x) + cY * (q.y * uC.y + uC.z)), L = vec3(0), th = vec3(1), al = vec3(1), nn = vec3(0); float dyb = 400.; bool foerst = true, blank = true, inde = false, rude = false, spejlet = false; int b = 0;
  for (int g = 0; g < 14; g++) {
    float t = 1e4; int h; if (!traf(o, d, t, h, false)) { if (!(inde && uInde)) { vec3 H = himmel(d, blank && uSky < .5 && uAften < .5); if (b > 0 && !blank && uAften > .5) H = mix(vec3(dot(H, vec3(.3,.59,.11))) * vec3(1.02,1.,1.03), H, .5); if (b > 0 && !blank && uAften < .5) H = mix(vec3(dot(H, vec3(.3,.59,.11))) * vec3(1.03,1.,.96), H, .38) * (uSky > .5 ? 1. : .72); L += th * H; } if (foerst) { al = vec3(1); nn = vec3(0); } break; }
    vec4 v0 = F(tT, h * 3); vec3 e1 = F(tT, h * 3 + 1).xyz, e2 = F(tT, h * 3 + 2).xyz, gn = normalize(cross(e1, e2)); if (dot(gn, d) > 0.) gn = -gn; vec3 p = o + d * t; bool gl = v0.w < 0.; M m = hentM(gl ? int(-v0.w) - 1 : int(v0.w));
    if (gl) { float c = abs(dot(gn, d)), f = .10 + .88 * pow(1. - c, 5.); bool spejl; if (b == 0 && !rude) { spejl = (uF & 1) == 1; th *= 2. * (spejl ? f : 1. - f); rude = true; if (spejl) spejlet = true; } else spejl = b > 0 && R() < f;   // hver anden omgang ser vi spejlingen, hver anden rummet: ingen prikker i ruden
      if (spejl) { d = reflect(d, gn); o = p + gn * 1e-3; if (foerst && f > .5) foerst = true; } else { o = p - gn * 1e-3; th *= vec3(.94,.965,.96); rude = true; } continue; }
    if (inde && uInde && rude && m.ude > .5) break;
    vec3 n = gn, c; float ru; flade(m, p, n, gn, b, c, ru); bool kold = false;
    // Sne og regn lægger sig kun dér, hvor der er åbent op til himlen
    if (uSne + uVaad > .5 && m.ude > .5) { float op = abs(gn.z); if (m.type == 3.) op = .45 + .5 * V3(p * 14.); vec3 q0 = m.type == 3. ? p + vec3(0., 0., .16) : p + gn * 2e-3; if (uSne > .5 && m.type == 2.) c *= vec3(.8, .62, .7);
      if (uSne > .5 && op > .35 && (gn.z > 0. || m.type == 3.)) { bool aab = b > 0 || fri(q0, normalize(vec3(.12, .07, 1.)), 1e4); float k = aab ? smoothstep(.35, .62, op + (V3(p * 5.) - .5) * .25) : 0.; if (m.type == 3.) k = max(k, smoothstep(.5, .68, V3(p * 5.)) * .85); if (k > 0.) { c = mix(c, vec3(.83,.86,.90) * (.93 + .09 * V3(p * 1.7)), k); ru = mix(ru, .85, k); vec3 sn = normalize(gn + (vec3(V3(p * 2.3), V3(p * 2.3 + 9.), .5) - .5) * .28); n = normalize(mix(n, sn, k)); kold = k > .5; } }
      if (uVaad > .5) { bool aab = op < .3 || b > 0 || fri(q0, normalize(vec3(.12, .07, 1.)), 1e4); if (aab) { c *= op > .3 ? .62 : .85; if (m.type < 2.) { ru *= op > .3 ? .4 : .8; float pyt = op > .97 ? smoothstep(.52, .6, fbm(vec3(p.xy * .9, 4.))) : 0.; if (pyt > .5) { ru = .03; n = gn; c *= .7; } } } } }
    c = clamp(c, 0., .92);
    if (foerst) { foerst = false; if (kold) m.metal = 0.; al = m.metal > .5 ? vec3(1) : c; nn = n; dyb = distance(p, cO); }
    if (m.lys > 0.) { L += th * c * m.lys * (uAften > .5 ? 3. : 1.); if (blank) break; }
    if (++b > 6) break; vec3 po = p + gn * 1.5e-3;
    float cv = max(dot(n, -d), .02), f0 = m.metal > .5 ? 1. : .04, fr = f0 + (max(1. - ru, f0) - f0) * pow(1. - cv, 5.); fr = m.metal > .5 ? 1. : fr * (1. - ru * .55); if (kold) fr = .01;
    if (m.ude > .5 && m.type >= 2. && m.type <= 3.) fr = 0.;
    if (R() < fr) { float a = ru * ru, x = R(), ct = sqrt((1. - x) / (1. + (a * a - 1.) * x)), sn = sqrt(max(0., 1. - ct * ct)), f = 2. * PI * R(); vec3 A, B; basis(n, A, B); vec3 hv = normalize(A * sn * cos(f) + B * sn * sin(f) + n * ct); d = reflect(d, hv); if (dot(d, gn) <= 0.) d = normalize(d - 2. * dot(d, gn) * gn); if (m.metal > .5) th *= c; o = po; blank = ru < .25; if (!blank) blank = true; inde = false; rude = false; continue; }
    th *= c; bool iv = uInde && m.ude < .5;
    // Blade og strå er tynde: en del af lyset går igennem og kommer varmt og grønt ud på den anden side
    if (m.type == 3. && !kold && R() < .38) { n = -n; gn = -gn; po = p + gn * 1.5e-3; th *= vec3(1.35,1.5,.75); }
    // Solen
    float nl = dot(n, sD); if (sE.x > 0. && nl > 0.) { vec3 A, B; basis(sD, A, B); float r = uSunR * sqrt(R()), f = 2. * PI * R(); vec3 l = normalize(sD + A * r * cos(f) + B * r * sin(f)); if (dot(l, gn) > 0. && fri(po, l, 1e4)) L += th * sE * nl / PI; }
    // Vinduerne: himlen og haven set gennem ruderne
    if (iv && uNP > 0) { float w[20]; float s = 0.; for (int i = 0; i < uNP; i++) { vec3 v = pO[i].xyz - p; float d2 = dot(v, v); vec3 nv = cross(pU[i].xyz, pV[i].xyz); float x = max(0., -dot(v, nv)) * max(0., dot(n, v) / sqrt(d2) + .35) / (d2 * sqrt(d2) + .1); w[i] = x; s += x; }
      if (s > 0.) { float x = R() * s; int k = 0; for (int i = 0; i < uNP; i++) { k = i; x -= w[i]; if (x <= 0.) break; } vec3 y = pO[k].xyz + pU[k].xyz * (R() - .5) + pV[k].xyz * (R() - .5), v = y - p; float d2 = dot(v, v), l = sqrt(d2); v /= l; vec3 nv = cross(pU[k].xyz, pV[k].xyz); float A = length(nv), cs = dot(n, v), cl = -dot(v, nv) / A; if (cs > 0. && cl > 0. && w[k] > 0. && dot(v, gn) > 0. && fri(po, v, l - .002)) { vec3 E = v.z > 0. ? himmel(v, false) : (uSne > .5 ? vec3(.7,.74,.8) : vec3(.10,.14,.045)) * (sE * max(sD.z, 0.) / PI + (uAften > .5 ? .12 : .8)); E *= .93; L += th * E * cs * cl * A / d2 / PI * s / w[k]; } } }
    // Lamperne
    if (uNL > 0) { float w[24]; float s = 0.; for (int i = 0; i < uNL; i++) { vec3 v = lP[i].xyz - p; float x = lP[i].w / pow(dot(v, v) + .6, 2.); w[i] = v.z > 0. ? x : 0.; s += w[i]; }
      if (s > 0.) { float x = R() * s; int k = 0; for (int i = 0; i < uNL; i++) { k = i; x -= w[i]; if (x <= 0.) break; } vec3 y = lP[k].xyz + vec3((R() - .5) * lS[k].x, (R() - .5) * lS[k].y, 0.), v = y - p; float d2 = dot(v, v), l = sqrt(d2); v /= l; float cs = dot(n, v); if (cs > 0. && v.z > 0. && w[k] > 0. && fri(po, v, l - .01)) L += min(th * (uAften > .5 ? vec3(1.,.72,.44) : vec3(1.,.92,.84)) * lP[k].w * cs * v.z / d2 / (PI * PI) * s / w[k], vec3(12.)); } }
    if (b > 2) { float x = clamp(max(th.x, max(th.y, th.z)), .05, .95); if (R() > x) break; th /= x; }
    d = cosv(n); if (dot(d, gn) <= 0.) break; o = po; blank = false; inde = iv; rude = false;
  }
  L = min(L, vec3(uAften > .5 ? 6. : 14.)); if (any(isnan(L)) || any(isinf(L))) L = vec3(0); float a = 1. / float(uF + 1); vec4 c0 = vec4(L, dot(L, L)), c1 = vec4(al, 1.), c2 = vec4(nn, dyb);
  if (uF > 0) { c0 = mix(texelFetch(p0, px, 0), c0, a); /* støjrensningen går efter rummet bag ruden, ikke efter spejlingen */ if (spejlet) a = 0.; c1 = mix(texelFetch(p1, px, 0), c1, a); c2 = mix(texelFetch(p2, px, 0), c2, a); } oC = c0; oA = c1; oN = c2;
}`;
// Støjrensning: udglat lyset, men stands ved kanter i form og materiale. Farven tages ud først, så mursten og træ bliver skarpe.
const FD = FAELLES + `out vec4 o; uniform sampler2D c, a, n; uniform int st, foerste; uniform float kl; uniform vec2 uR;
void main(){ ivec2 p = ivec2(gl_FragCoord.xy), m = ivec2(uR) - 1; vec4 A = texelFetch(a, p, 0), N = texelFetch(n, p, 0); vec3 al = max(A.xyz, vec3(.02)), C = texelFetch(c, p, 0).xyz; if (foerste == 1) { C /= al; float hi = 0.; for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { if (x == 0 && y == 0) continue; ivec2 q = clamp(p + ivec2(x, y), ivec2(0), m); hi = max(hi, dot(texelFetch(c, q, 0).xyz / max(texelFetch(a, q, 0).xyz, vec3(.02)), vec3(.3,.6,.1))); } float me = dot(C, vec3(.3,.6,.1)); if (me > hi) C *= hi / me; } if (dot(N.xyz, N.xyz) < .01) { o = vec4(C, 1.); return; } float lc = dot(C, vec3(.3,.6,.1)); vec3 s = C; float w = 1.;
  for (int y = -2; y <= 2; y++) for (int x = -2; x <= 2; x++) { if (x == 0 && y == 0) continue; ivec2 q = p + ivec2(x, y) * st; if (any(lessThan(q, ivec2(0))) || any(greaterThan(q, m))) continue; vec4 B = texelFetch(n, q, 0); vec3 bl = max(texelFetch(a, q, 0).xyz, vec3(.02)), D = texelFetch(c, q, 0).xyz; if (foerste == 1) D /= bl; float k = (abs(x) == 2 ? .0625 : abs(x) == 1 ? .25 : .375) * (abs(y) == 2 ? .0625 : abs(y) == 1 ? .25 : .375) / .1406; k *= pow(max(dot(normalize(N.xyz), normalize(B.xyz + 1e-5)), 0.), 48.) * exp(-abs(N.w - B.w) / (.02 * N.w * float(st) + .02)); float ld = dot(D, vec3(.3,.6,.1)); k *= exp(-abs(lc - ld) / (kl * (sqrt(max(lc, ld)) + .05))); s += D * k; w += k; } o = vec4(s / w, 1.); }`;
// Farver som et kamera (AgX): lyse steder brænder blødt ud
const FT = FAELLES + `out vec4 o; uniform sampler2D c, a; uniform float ex; uniform int raa; uniform vec2 uR, uV; uniform float uNed;
float H2(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
// Snefnug eller regnstreger foran kameraet: tre lag, de nærmeste er størst og mest uskarpe
float nedboer(vec2 u){ float s = 0.; for (int i = 0; i < 4; i++) { float f = float(i), g = uNed < 1.5 ? 11. + f * 9. : 9. + f * 9.; vec2 q = u * g; if (uNed > 1.5) { q.x += q.y * .09; q *= vec2(2.2, .28); } vec2 c = floor(q) + f * 57., p = fract(q) - .5, j = (vec2(H2(c), H2(c + 31.)) - .5) * .7; float a = H2(c + 77.); if (a < .45) continue; p -= j; if (uNed < 1.5) s += (1. - smoothstep(.02, .05 + .05 * H2(c + 5.), length(p))) * (.75 - f * .1); else s += (1. - smoothstep(.008, .03, abs(p.x))) * (1. - smoothstep(.12, .42, abs(p.y))) * .16; } return min(s, 1.); }
vec3 agx(vec3 v){ v = mat3(.842479062253094,.0423282422610123,.0423756549057051,.0784335999999992,.878468636469772,.0784336,.0792237451477643,.0791661274605434,.879142973793104) * v; v = clamp((clamp(log2(max(v, 1e-10)), -12.47393, 4.026069) + 12.47393) / 16.499999, 0., 1.); vec3 x2 = v * v, x4 = x2 * x2; v = 15.5 * x4 * x2 - 40.14 * x4 * v + 31.96 * x4 - 6.868 * x2 * v + .4298 * x2 + .1191 * v - .00232; float l = dot(v, vec3(.2126,.7152,.0722)); v = l + (pow(max(v, 0.), vec3(1.24)) * 1.05 - l) * 1.12; return mat3(1.19687900512017,-.0528968517574562,-.0529716355144438,-.0980208811401368,1.15190312990417,-.0980434501171241,-.0990297440797205,-.0989611768448433,1.15107367264116) * v; }
vec3 punkt(ivec2 p){ p = clamp(p, ivec2(0), ivec2(uR) - 1); vec3 C = texelFetch(c, p, 0).xyz; if (raa == 0) C *= max(texelFetch(a, p, 0).xyz, vec3(.02)); vec2 q = (vec2(p) + .5) / uR - .5; return clamp(agx(C * exp2(ex) * (1. - dot(q, q) * .35)), 0., 1.); }
// Kanterne udjævnes langs deres egen retning, så karme, tagrender og sprosser ikke bliver takkede
vec3 glat(ivec2 p){ vec3 m = punkt(p), n = punkt(p + ivec2(0,1)), s = punkt(p - ivec2(0,1)), e = punkt(p + ivec2(1,0)), w = punkt(p - ivec2(1,0)); vec3 k = vec3(.3,.59,.11); float M = dot(m, k), N = dot(n, k), S = dot(s, k), E = dot(e, k), W = dot(w, k), hi = max(M, max(max(N, S), max(E, W))), lo = min(M, min(min(N, S), min(E, W))); if (hi - lo < max(.05, hi * .12)) return m; float NW = dot(punkt(p + ivec2(-1,1)), k), NE = dot(punkt(p + 1), k), SW = dot(punkt(p - 1), k), SE = dot(punkt(p + ivec2(1,-1)), k); vec2 d = vec2(-((NW + NE) - (SW + SE)), (NW + SW) - (NE + SE)); float r = 1. / (min(abs(d.x), abs(d.y)) + max((NW + NE + SW + SE) * .03, .008)); d = clamp(d * r, -3., 3.); vec3 A = .5 * (punkt(p + ivec2(round(d * .5))) + punkt(p - ivec2(round(d * .5)))), B = .5 * A + .25 * (punkt(p + ivec2(round(d))) + punkt(p - ivec2(round(d)))); float lb = dot(B, k); return mix(m, lb < lo || lb > hi ? A : B, .75); }
void main(){ vec2 u = gl_FragCoord.xy / uV; ivec2 p = ivec2(u * uR); vec3 f = raa == 0 ? glat(p) : punkt(p); if (uNed > .5) f = mix(f, vec3(.93,.95,.97), nedboer(vec2(u.x * uR.x / uR.y, u.y)) * .8); o = vec4(f, 1.); }`;

/** Kan telefonen regne billeder? Returnerer en forklaring, hvis ikke. */
export function kanRegne() { try { const g = document.createElement("canvas").getContext("webgl2"); if (!g) return "Browseren har ikke WebGL 2."; if (!g.getExtension("EXT_color_buffer_float") && !g.getExtension("EXT_color_buffer_half_float")) return "Grafikchippen kan ikke gemme lysværdier."; g.getExtension("WEBGL_lose_context")?.loseContext(); return ""; } catch { return "Grafikchippen kan ikke bruges."; } }

/** Solens retning og lysstyrker til ét kamera. */
export function lysTil(S, k) {
  const aften = k.lys === "aften", sky = !!S.vejr && S.vejr !== "klart", d = [k.pos[0] - k.maal[0], k.pos[1] - k.maal[1]], nord = !aften && !sky && !!k.ude && !k.fri && d[1] > 0.55 * Math.hypot(...d), h = ((aften ? 3 : nord ? 16 : 31) * Math.PI) / 180; let az = k.ude ? Math.atan2(d[1], d[0]) + 0.87 : -2.1; if (!aften && k.ude && Math.sin(az) > 0.35) az = Math.cos(az) > 0 ? -0.35 : -2.8;
  // Nordsiden får kun sol tidligt og sent på en sommerdag: lav, varm sol, der stryger hen over facaden
  if (nord) az = d[0] >= 0 ? 0.36 : Math.PI - 0.36;
  return { sD: [Math.cos(az) * Math.cos(h), Math.sin(az) * Math.cos(h), Math.sin(h)], sE: sky ? [0, 0, 0] : aften ? [0.2, 0.125, 0.07] : nord ? [8.6, 6.1, 3.7] : [8.4, 7.1, 5.5], aften, sky, lampe: aften ? (k.ude ? 4.5 : 20) : k.ude ? 0 : 1.6, ex: k.ude ? (aften ? 1.5 : S.vejr === "sne" ? 0.2 : S.vejr === "regn" ? 0.55 : sky ? 0.4 : nord ? 0.12 : Math.cos(az) * d[0] + Math.sin(az) * d[1] < 0.45 * Math.hypot(...d) ? 0.42 : -0.02) : aften ? 0.1 : 0.75 };
}

/**
 * Regn ét billede. canvas viser det undervejs. valg: { w, h, prik (omgange), signal, frem(andel, sek), husk }.
 * Returnerer { omgange, sek, stoppet }. Canvas har det færdige billede i fuld størrelse.
 */
export async function regn(canvas, S, kam, { w = 1280, h = 720, prik = 96, signal, frem = () => {} } = {}) {
  const gl = canvas.getContext("webgl2", { alpha: false, antialias: false, preserveDrawingBuffer: true, powerPreference: "high-performance" }); if (!gl) throw new Error("Browseren har ikke WebGL 2");
  const f32 = !!gl.getExtension("EXT_color_buffer_float"); if (!f32 && !gl.getExtension("EXT_color_buffer_half_float")) throw new Error("Grafikchippen kan ikke gemme lysværdier");
  canvas.width = w; canvas.height = h; let tabt = false; const mist = (e) => { e.preventDefault(); tabt = true; }; canvas.addEventListener("webglcontextlost", mist);
  const slet = [], tex = (W, H, data, fmt = gl.RGBA32F, ty = gl.FLOAT) => { const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, fmt, W, H, 0, gl.RGBA, ty, data); for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.NEAREST); for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE); slet.push(() => gl.deleteTexture(t)); return t; };
  const data = (a) => { const H = Math.max(1, Math.ceil(a.length / 4 / 2048)), b = new Float32Array(2048 * H * 4); b.set(a); return tex(2048, H, b); };
  const prog = (fs) => { const p = gl.createProgram(), sh = [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, fs]].map(([t, s]) => { const q = gl.createShader(t); gl.shaderSource(q, s); gl.compileShader(q); gl.attachShader(p, q); return q; }); gl.linkProgram(p); return { p, sh, ok: () => { if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error("Grafikchippen afviste programmet: " + (gl.getShaderInfoLog(sh[1]) || gl.getProgramInfoLog(p) || "ukendt fejl").slice(0, 300)); slet.push(() => gl.deleteProgram(p)); const m = {}; return { p, u: (n) => (m[n] ??= gl.getUniformLocation(p, n)) }; } }; };
  try {
    const par = gl.getExtension("KHR_parallel_shader_compile"), raw = [FS, FD, FT].map(prog), navne = [...Object.keys(S.mat), "jord", "haek", "krone", "straa", "bark", "kerne"], mats = navne.map((n) => matTal(n, S.mat[n] || { jord: { art: "graes" }, straa: { art: "graes" }, bark: { art: "beton", farve: "#5d5146" }, kerne: { art: "blad", farve: "#26331a" } }[n] || { art: "blad" })), nr = new Map(navne.map((n, i) => [n, mats[i].type === T.glas ? -(i + 1) : i]));
    const B = bygBVH([...S.dele, ...have(S, kam)], (n) => nr.get(n) + (n === "krone" || n === "haek" ? 0.5 : 0)), tN = data(B.node), tT = data(B.tri), tM = data(new Float32Array(mats.flatMap((m) => [...m.c, m.type, ...m.fuge, m.ru, m.bw, m.rh, m.mo, m.of, m.drej, m.var, m.dyb, m.ude, m.metal, m.korn, m.boelge, m.lys])));
    if (par) for (let i = 0; i < 600 && !raw.every((r) => gl.getProgramParameter(r.p, par.COMPLETION_STATUS_KHR)); i++) { if (signal?.aborted) return { omgange: 0, sek: 0, stoppet: true }; await new Promise((r) => setTimeout(r, 50)); }
    const [PT, DN, TM] = raw.map((r) => r.ok()), fbt = f32 ? [gl.RGBA32F, gl.FLOAT] : [gl.RGBA16F, gl.HALF_FLOAT], halv = [gl.RGBA16F, gl.HALF_FLOAT], maal = (n) => { const t = Array.from({ length: n }, (_, i) => tex(w, h, null, ...(n > 1 && !i ? fbt : halv))), f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f); t.forEach((x, i) => gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, x, 0)); gl.drawBuffers(t.map((_, i) => gl.COLOR_ATTACHMENT0 + i)); if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error("Billedet er for stort til grafikchippen – vælg en mindre størrelse"); slet.push(() => gl.deleteFramebuffer(f)); return { t, f }; };
    let A = maal(3), C = maal(3); const D = [maal(1), maal(1)], vao = gl.createVertexArray(); gl.bindVertexArray(vao); gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST);
    const brug = (P, tx) => { gl.useProgram(P.p); tx.forEach(([n, t], i) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, t); gl.uniform1i(P.u(n), i); }); };
    // Kamera: i øjenhøjde holdes lodrette linjer lodrette ved at forskyde billedet
    const lod2 = !kam.fri && (!kam.ude || kam.pos[2] < 3), z = [kam.maal[0] - kam.pos[0], kam.maal[1] - kam.pos[1], lod2 ? 0 : kam.maal[2] - kam.pos[2]], zl = Math.hypot(...z), Z = z.map((v) => v / zl), xl = Math.hypot(Z[0], Z[1]) || 1, X = [Z[1] / xl, -Z[0] / xl, 0], Y = [X[1] * Z[2], -X[0] * Z[2], X[0] * Z[1] - X[1] * Z[0]], tx = 18 / kam.linse, ls = lysTil(S, kam), sk = lod2 ? (kam.ude ? (kam.maal[2] - kam.pos[2]) / zl : -0.06) : 0;
    const pt = [...(S.portaler || [])].map((p) => ({ ...p, a: Math.hypot(p.o[0] - kam.pos[0], p.o[1] - kam.pos[1]) })).sort((a, b) => a.a - b.a).slice(0, 20), la = [...S.lamper].map((l) => ({ ...l, a: Math.hypot(l.x - kam.pos[0], l.y - kam.pos[1]) })).sort((a, b) => a.a - b.a).slice(0, 24), fl = (n, A2, f) => { const q = new Float32Array(n * 4); A2.forEach((v, i) => q.set(f(v), i * 4)); return q; };
    brug(PT, [["tN", tN], ["tT", tT], ["tM", tM]]); gl.uniform2f(PT.u("uR"), w, h); gl.uniform3fv(PT.u("cO"), kam.pos); gl.uniform3fv(PT.u("cX"), X); gl.uniform3fv(PT.u("cY"), Y); gl.uniform3fv(PT.u("cZ"), Z); gl.uniform4f(PT.u("uC"), tx, (tx * h) / w, sk, 0); gl.uniform3fv(PT.u("sD"), ls.sD); gl.uniform3fv(PT.u("sE"), ls.sE); gl.uniform1f(PT.u("uAften"), ls.aften ? 1 : 0); gl.uniform1f(PT.u("uSky"), ls.sky ? 1 : 0); gl.uniform1f(PT.u("uSunR"), 0.012); gl.uniform1f(PT.u("uVaad"), S.vejr === "regn" ? 1 : 0); gl.uniform1f(PT.u("uSne"), S.vejr === "sne" ? 1 : 0); gl.uniform1i(PT.u("uInde"), kam.ude ? 0 : 1); gl.uniform1i(PT.u("uNP"), kam.ude ? 0 : pt.length); gl.uniform1i(PT.u("uNL"), ls.lampe ? la.length : 0);
    gl.uniform4fv(PT.u("pO"), fl(20, pt, (p) => [...p.o, 0])); gl.uniform4fv(PT.u("pU"), fl(20, pt, (p) => [...p.u, 0])); gl.uniform4fv(PT.u("pV"), fl(20, pt, (p) => [...p.v, 0])); gl.uniform4fv(PT.u("lP"), fl(24, la, (l) => [l.x, l.y, l.z - 0.02, l.areal * ls.lampe])); gl.uniform4fv(PT.u("lS"), fl(24, la, (l) => [l.w, l.d, 0, 0]));
    const vis = (rens, n) => {
      gl.disable(gl.SCISSOR_TEST); let c = A.t[0]; if (rens) for (let i = 0; i < 5; i++) { brug(DN, [["c", c], ["a", A.t[1]], ["n", A.t[2]]]); gl.uniform1i(DN.u("st"), 1 << i); gl.uniform1i(DN.u("foerste"), i ? 0 : 1); gl.uniform1f(DN.u("kl"), Math.min(2.5, 5 / Math.sqrt(n)) / (1 + i * 0.35)); gl.uniform2f(DN.u("uR"), w, h); gl.bindFramebuffer(gl.FRAMEBUFFER, D[i & 1].f); gl.viewport(0, 0, w, h); gl.drawArrays(gl.TRIANGLES, 0, 3); c = D[i & 1].t[0]; }
      brug(TM, [["c", c], ["a", A.t[1]]]); gl.uniform1f(TM.u("ex"), ls.ex); gl.uniform1f(TM.u("uNed"), !kam.ude ? 0 : S.vejr === "sne" ? 1 : S.vejr === "regn" ? 2 : 0); gl.uniform1i(TM.u("raa"), rens ? 0 : 1); gl.uniform2f(TM.u("uR"), w, h); gl.uniform2f(TM.u("uV"), w, h); gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, w, h); gl.drawArrays(gl.TRIANGLES, 0, 3); };
    // Vent på grafikchippen uden at låse siden
    const vent = () => new Promise((ok) => { const s = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0); gl.flush(); const kig = () => { if (tabt) return ok(); const r = s ? gl.clientWaitSync(s, 0, 0) : gl.ALREADY_SIGNALED; if (r === gl.TIMEOUT_EXPIRED) setTimeout(kig, 3); else { if (s) gl.deleteSync(s); ok(); } }; setTimeout(kig, 0); });
    const t0 = performance.now(); let felt = 96, n = 0, sidst = 0;
    for (; n < prik; n++) {
      for (let y = 0; y < h; ) { const fh = Math.min(felt, h - y); for (let x = 0; x < w; ) { const fw = Math.min(felt * 2, w - x);
        if (signal?.aborted || tabt) break; brug(PT, [["tN", tN], ["tT", tT], ["tM", tM], ["p0", A.t[0]], ["p1", A.t[1]], ["p2", A.t[2]]]); gl.uniform1i(PT.u("uF"), n); gl.bindFramebuffer(gl.FRAMEBUFFER, C.f); gl.viewport(0, 0, w, h); gl.enable(gl.SCISSOR_TEST); gl.scissor(x, y, fw, fh); const a = performance.now(); gl.drawArrays(gl.TRIANGLES, 0, 3); await vent(); const ms = performance.now() - a; x += fw; felt = Math.max(24, Math.min(1024, Math.round((felt * Math.max(0.6, Math.min(1.5, Math.sqrt(45 / Math.max(ms, 1))))) / 8) * 8)); frem((n + (y * w + x * fh) / (w * h)) / prik, (performance.now() - t0) / 1000, n); } if (signal?.aborted || tabt) break; y += fh; }
      if (tabt) throw new Error("Telefonen stoppede grafikken undervejs. Luk andre apps, eller vælg en mindre størrelse"); if (signal?.aborted) break; [A, C] = [C, A]; const nu = performance.now(); if (n < 2 || nu - sidst > 1500) { vis(true, n + 1); sidst = nu; } }
    if (n) { vis(true, n); await vent(); } const e = gl.getError(); if (e) throw new Error(`Grafikfejl ${e}`); return { omgange: n, sek: (performance.now() - t0) / 1000, stoppet: n < prik, trekanter: B.n };
  } finally { canvas.removeEventListener("webglcontextlost", mist); slet.forEach((f) => { try { f(); } catch {} }); }
}
