// De små dele, der får huset til at ligne et hus på tæt hold: vinduesrammer og greb, murstik, sålbænke, gerigter, dørfyldninger,
// lamper, gardiner og billeder. Åbninger, mål og typer følger tegningen; lamper, gardiner, billeder og afbrydere er pynt og står ikke på tegningerne.
// Alt samles pr. materiale (samler), så mange dele koster få tegnekald på en telefon.
import { wallGeom } from "./cad.js";
import { DOORS, WINDOWS, windowPanes } from "./design.js";
import { rundKasse } from "./cad-3d-parts.js";

const rnd = (n) => { const x = Math.sin(n * 73.3 + 5.7) * 43758.5453; return x - Math.floor(x); };

/** Lægger geometri sammen i ét net pr. materiale. laeg(geometri, materiale, matrix) … meshes(). */
export function samler(THREE) {
  const B = new Map(), v = new THREE.Vector3(), nm = new THREE.Matrix3(), M0 = new THREE.Matrix4();
  const K = {
    laeg(g, mt, M = M0, kast = true) {
      const k = mt.uuid + kast, q = B.get(k) || { mt, kast, P: [], N: [], I: [] }; B.set(k, q);
      const p = g.attributes.position, n = g.attributes.normal, o = q.P.length / 3, spejl = M.determinant() < 0; nm.getNormalMatrix(M);
      for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).applyMatrix4(M); q.P.push(v.x, v.y, v.z); v.fromBufferAttribute(n, i).applyMatrix3(nm).normalize(); q.N.push(v.x, v.y, v.z); }
      const t = g.index ? g.index.count : p.count; for (let i = 0; i < t; i += 3) { const a = [0, 1, 2].map((j) => o + (g.index ? g.index.getX(i + j) : i + j)); if (spejl) a.reverse(); q.I.push(...a); }
      g.dispose?.();
    },
    /** Kasse med midten i (x, y, z) i rammen M. r = afrundede kanter i mm. */
    kasse(M, w, h, d, mt, x, y, z, { r = 0, rx = 0, rz = 0, kast = true } = {}) {
      if (!(w > 0 && h > 0 && d > 0)) return; const g = r > 1 ? rundKasse(THREE, w, h, d, r, 1) : new THREE.BoxGeometry(w, h, d);
      if (rx) g.rotateX(rx); if (rz) g.rotateZ(rz); g.translate(x, y, z); K.laeg(g, mt, M, kast);
    },
    cyl(M, r, h, mt, x, y, z, { r2 = r, akse = "y", n = 16, kast = true } = {}) { const g = new THREE.CylinderGeometry(r2, r, h, n); if (akse === "x") g.rotateZ(Math.PI / 2); if (akse === "z") g.rotateX(Math.PI / 2); g.translate(x, y, z); K.laeg(g, mt, M, kast); },
    meshes() { const ud = []; for (const q of B.values()) { const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(q.P, 3)); g.setAttribute("normal", new THREE.Float32BufferAttribute(q.N, 3)); g.setIndex(q.I); const o = new THREE.Mesh(g, q.mt); o.castShadow = q.kast; o.receiveShadow = true; ud.push(o); } B.clear(); return ud; },
  };
  return K;
}

/** Ramme på en væg: x langs væggen, y op, z ud af huset (eller mod siden s på en indervæg). Nul er væggens midte ved u mm fra start. */
export function vaegramme(THREE, w, g, u, s) {
  const M = new THREE.Matrix4().makeBasis(new THREE.Vector3(-s * g.ux, 0, s * g.uy), new THREE.Vector3(0, 1, 0), new THREE.Vector3(s * g.nx, 0, -s * g.ny));
  return M.setPosition(w.x1 + g.ux * u, 0, -(w.y1 + g.uy * u));
}

const VAADT = /bad|wc|toilet|bryggers|vask/i, KOEK = /køk|kok/i, KOLDT = /udhus|garage|depot|skur|carport|teknik/i;
/** Hvad hænger ved vinduet? Gardiner i stue og værelser, rullegardin i vådrum, ingenting i køkken og udhus. */
export const gardinTil = (navn) => (KOLDT.test(navn || "") ? "" : VAADT.test(navn || "") ? "rulle" : KOEK.test(navn || "") ? "" : navn ? "stof" : "");

/** Gardinbane: et bølget stykke stof med bredden b og højden h. */
function bane(THREE, b, h, seed) {
  const n = Math.max(12, Math.round(b / 14)), P = [], I = [], bl = 62;
  for (let j = 0; j <= 6; j++) for (let i = 0; i <= n; i++) { const x = (i / n) * b - b / 2, f = 0.75 + (j / 6) * 0.45; P.push(x * (0.97 + 0.03 * (j / 6)), h * (1 - j / 6), Math.sin((x / bl) * Math.PI * 1.35 + seed) * 24 * f + Math.sin((x / bl) * 1.1 + seed * 3 + j * 0.25) * 6); }
  for (let j = 0; j < 6; j++) for (let i = 0; i < n; i++) { const a = j * (n + 1) + i; I.push(a, a + n + 1, a + 1, a + 1, a + n + 1, a + n + 2); }
  const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(P, 3)); g.setIndex(I); g.computeVertexNormals(); return g;
}

/**
 * Alle døre og vinduer med deres dele. ctx: { mat, design, facade (0xrrggbb), ramme (0xrrggbb), glas, fuge, mur (bool), rumVed(x, y), ude(w) → 1 | -1 | 0, spring(o) }
 * Returnerer { K, lamper } – K er samleren, som cad-ui.js tømmer i scenen.
 */
export function aabninger(THREE, m, ctx) {
  const K = samler(THREE), { mat, design: DZ } = ctx, H = m.wallHeight || 2600;
  const F = mat(ctx.ramme, { roughness: 0.45 }), plast = mat(0xf3f1ec), brick = mat(ctx.facade), hvid = mat(0xf1efe9, { roughness: 0.5 }), doerM = mat(0x4a3a2a, { roughness: 0.5 }), doerF = mat(0x3d2f22, { roughness: 0.55 }), greb = mat(0x9a9fa4, { roughness: 0.3, metalness: 0.85 });
  const zink = mat(0x6d7075, { roughness: 0.45, metalness: 0.5 }), liste = mat(0xf4f2ed, { roughness: 0.55 }), sten = mat(0x77797b, { roughness: 0.8 }), sort = mat(0x24272b, { roughness: 0.6 }), stof = mat(0xe9e4da, { roughness: 1 }), traeM = mat(0xc9a97e, { roughness: 0.55 }), kontakt = mat(0xfafaf8, { roughness: 0.35 });
  const lys = mat(0xfff1d6, { emissive: 0xffc46b, emissiveIntensity: 0.25, roughness: 0.4 }), fc = new THREE.Color(ctx.facade), sten3 = [0.86, 1, 1.12].map((f) => mat(fc.clone().multiplyScalar(f).getHex(), { roughness: 0.92 })), fuge = mat(ctx.fuge ?? 0xb9b2a6, { roughness: 1 });
  for (const [wi, w] of m.walls.entries()) {
    let g; try { g = wallGeom(w); } catch { continue; }
    const T = w.thickness || 300, sg = w.type === "int" ? 0 : ctx.ude(w), s = sg || 1, ang0 = vaegramme(THREE, w, g, 0, s), OP = (w.openings || []).filter((o) => !ctx.spring?.(o));
    // Fodlister indvendigt, afbrudt ved døre
    if (!ctx.inde && !w.facade && !w.z0) for (const k of sg ? [-1] : [-1, 1]) {
      if (VAADT.test(ctx.rumVed((w.x1 + w.x2) / 2 + g.nx * s * k * (T / 2 + 300), (w.y1 + w.y2) / 2 + g.ny * s * k * (T / 2 + 300)))) continue;   // fliser går helt til gulvet
      const hul = (w.openings || []).filter((o) => (o.sill || 0) < 100).map((o) => [o.pos - o.width / 2 - 68, o.pos + o.width / 2 + 68]).sort((p, q) => p[0] - q[0]); let fra = 0;
      for (const [a0, a1] of [...hul, [g.len, g.len]]) { if (a0 - fra > 120) { K.kasse(ang0, a0 - fra, 84, 14, liste, -s * (fra + a0) / 2, 50, k * (T / 2 + 7), { kast: false }); K.kasse(ang0, a0 - fra, 14, 8, liste, -s * (fra + a0) / 2, 99, k * (T / 2 + 4), { kast: false }); } fra = a1; }
    }
    for (const [oi, o] of OP.entries()) {
      const M = vaegramme(THREE, w, g, o.pos, s), W = o.width, h = o.height, y0 = o.sill || 0, top = y0 + h, fw = 60, zf = sg ? T * 0.12 : 0, doer = o.type === "door", b = (ww, hh, dd, mt, x, y, z, q) => K.kasse(M, ww, hh, dd, mt, x, y, z, q), navn = sg ? ctx.rumVed(w.x1 + g.ux * o.pos - g.nx * s * (T / 2 + 400), w.y1 + g.uy * o.pos - g.ny * s * (T / 2 + 400)) : "";
      const naer = (du, luft) => OP.some((q) => q !== o && Math.abs(q.pos - (o.pos - s * du)) < q.width / 2 + luft) || o.pos - s * du < T + 80 || o.pos - s * du > g.len - T - 80;   // står noget i vejen du mm til siden?
      // Lysningen: hullet i muren beklædes, så man ikke ser ind i isoleringen
      const lin = (z, dyb, mt) => { for (const k of [-1, 1]) b(18, h, dyb, mt, k * (W / 2 - 8), y0 + h / 2, z); b(W, 18, dyb, mt, 0, top - 8, z); if (!doer) b(W, 18, dyb, mt, 0, y0 + 8, z); };
      if (sg) { lin(-T * 0.25, T / 2 - 2, plast); lin(T * 0.25, T / 2 - 2, brick); } else lin(0, T - 2, plast);
      // Karm
      const kd = Math.min(116, T - 6); b(W, fw, kd, F, 0, top - fw / 2, zf, { r: 5 }); if (!doer) b(W, fw, kd, F, 0, y0 + fw / 2, zf, { r: 5 }); for (const k of [-1, 1]) b(fw, h, kd, F, k * (W / 2 - fw / 2), y0 + h / 2, zf, { r: 5 });
      // Gerigter indvendigt
      for (const k of sg ? [-1] : [-1, 1]) { const z = k * (T / 2 + 8); for (const q of [-1, 1]) b(62, h + 62, 16, liste, q * (W / 2 + 25), y0 + (h + 62) / 2, z, { r: 3, kast: false }); b(W + 112, 62, 16, liste, 0, top + 31, z + k, { r: 3, kast: false }); }
      if (!doer) {
        const st = o.style || DZ.window.style, S = WINDOWS[st] || WINDOWS.fag2, ps = windowPanes(st, -W / 2, y0, W, h, fw, 50), rs = S.bars ? 20 : S.opening === "none" ? 22 : 44;
        const xs = [...new Set(ps.map((p) => Math.round(p.x + p.w)))].filter((x) => x < W / 2 - fw - 1), zs = [...new Set(ps.map((p) => Math.round(p.z)))].filter((z) => z > y0 + fw + 1);
        for (const x of xs) b(50, h - 2 * fw, S.bars ? 44 : 84, F, -s * (x + 25), y0 + h / 2, zf, { r: 4 }); for (const z of zs) b(W - 2 * fw, S.bars ? 28 : 50, S.bars ? 44 : 84, F, 0, z - 25, zf, { r: 4 });
        for (const [i, p] of ps.entries()) {
          const x = -s * (p.x + p.w / 2), y = p.z + p.h / 2, z = zf + 16;   // gående ramme, en anelse uden for karmens midte
          for (const k of [-1, 1]) { b(rs, p.h, 62, F, x + k * (p.w / 2 - rs / 2), y, z, { r: 4 }); b(p.w - 2 * rs, rs, 62, F, x, y + k * (p.h / 2 - rs / 2), z, { r: 4 }); b(12, p.h - 2 * rs, 36, sort, x + k * (p.w / 2 - rs - 4), y, z, { kast: false }); }
          b(p.w - 2 * rs, p.h - 2 * rs, 24, ctx.glas, x, y, z + 2, { kast: false });
          if (S.opening !== "none" && !S.bars && i < 2 && p.h > 450) { const gx = S.opening === "top" ? x : x + (i % 2 ? -1 : 1) * s * -(p.w / 2 - rs / 2), gy = S.opening === "top" ? p.z + rs / 2 : y; b(26, 90, 10, greb, gx, gy, z - 36, { r: 3 }); b(16, 118, 14, greb, gx, gy - 48, z - 52, { r: 4 }); }
        }
        if (sg) {
          // Sålbænk med fald, drypkant og opkant i enderne
          const a = zf + 54, e = T / 2 + 48, dy = e - a; b(W + 90, 22, dy, zink, 0, y0 - 6, (a + e) / 2, { rx: 0.1, r: 3 }); b(W + 90, 34, 10, zink, 0, y0 - 20 - dy * 0.05, e - 2); for (const k of [-1, 1]) b(12, 40, dy, zink, k * (W / 2 + 40), y0 + 6, (a + e) / 2, { rx: 0.1 });
          // Vinduesplade
          b(W + 110, 24, T / 2 + zf, traeM, 0, y0 + 20, (zf - 110 - T / 2) / 2, { r: 4 });
          const gt = ctx.inde ? "" : gardinTil(navn), zi = -(T / 2 + 78);
          if (gt === "stof" && top < H - 150) { const yt = Math.min(H - 60, top + 130), gulv = h > 700, bund = gulv ? 25 : Math.max(25, y0 - 120); K.cyl(M, 11, W + 620, sort, 0, yt, zi, { akse: "x", n: 10 }); for (const k of [-1, 1]) { K.cyl(M, 20, 34, sort, k * (W / 2 + 320), yt, zi, { akse: "x", n: 12 }); b(16, 16, 76, sort, k * (W / 2 + 230), yt, zi + 38); const br = 250 + Math.min(220, W * 0.1), gx = k * (W / 2 + 180 - 20); if (!naer(k * (W / 2 + 260), 60)) { const q = bane(THREE, br, yt - bund - 12, wi * 3 + oi + k); q.translate(gx, bund, zi); K.laeg(q, stof, M); } } }
          if (gt === "rulle") { K.cyl(M, 26, W - 130, stof, 0, top - 95, zf - 88, { akse: "x" }); b(W - 140, h * 0.3, 4, stof, 0, top - 95 - h * 0.15, zf - 112); b(W - 140, 22, 12, hvid, 0, top - 95 - h * 0.3, zf - 112, { r: 3 }); }
        }
      } else {
        const D = sg ? DOORS[o.style] || (W >= 1400 ? DOORS[DZ.door]?.leaves === 2 ? DOORS[DZ.door] : DOORS.fransk : DOORS[DZ.door] || DOORS.glas) : DOORS.inder, blad = D.glass > 0.5 ? F : sg ? doerM : hvid, fyld = D.glass > 0.5 ? F : sg ? doerF : hvid, n = D.leaves, lw = (W - 2 * fw - (n - 1) * 6) / n, lh = h - fw - 8, y1 = y0 + 8, tk = Math.min(46, T - 20);
        for (let i = 0; i < n; i++) {
          const x = -(W / 2 - fw) + lw / 2 + i * (lw + 6), z = zf + (D.slide ? (i ? 26 : -26) : 0), ra = D.glass > 0.5 ? (D.slide ? 70 : 100) : 118;
          if (D.panels) { const k = Math.max(4, Math.round(lh / 500)); for (let q = 0; q < k; q++) { b(lw - 6, lh / k - 10, tk, blad, x, y1 + (lh / k) * (q + 0.5), z, { r: 5 }); b(lw - 160, lh / k - 150, 10, fyld, x, y1 + (lh / k) * (q + 0.5), z + tk / 2, { r: 4 }); } b(140, 24, 30, greb, x, y1 + 260, z + tk / 2 + 20, { r: 5 }); continue; }
          if (D.glass > 0) {   // ramme med rude, og en fyldning forneden i hoveddøren
            const bund = D.glass > 0.5 ? (D.slide ? 90 : 230) : lh * 0.46, gb = lw - 2 * ra, gh = lh - bund - ra;
            for (const k of [-1, 1]) b(ra, lh, tk, blad, x + k * (lw / 2 - ra / 2), y1 + lh / 2, z, { r: 4 }); b(gb, ra, tk, blad, x, y1 + lh - ra / 2, z, { r: 4 }); b(gb, bund, tk - 8, blad, x, y1 + bund / 2, z, { r: 4 });
            if (D.glass <= 0.5) for (const k of [-1, 1]) b(gb - 60, bund - 220, 14, fyld, x, y1 + bund / 2, z + k * (tk / 2 - 2), { r: 6 });
            b(gb, gh, 22, ctx.glas, x, y1 + bund + gh / 2, z, { kast: false }); for (const k of [-1, 1]) b(12, gh, 34, sort, x + k * (gb / 2 - 4), y1 + bund + gh / 2, z, { kast: false });
          } else {   // tæt dør: tre fyldninger ude, to inde
            b(lw - 4, lh, tk, blad, x, y1 + lh / 2, z, { r: 3 }); const FY = sg ? [[0.05, 0.3], [0.37, 0.27], [0.68, 0.26]] : [[0.07, 0.36], [0.49, 0.44]];
            for (const [a, l] of FY) for (const k of [-1, 1]) { const yy = y1 + lh * (a + l / 2), zz = z + k * (tk / 2 + 1), bb = lw - 240, hh = lh * l; for (const q of [-1, 1]) { b(16, hh, 9, blad, x + (q * bb) / 2, yy, zz, { r: 3, kast: false }); b(bb + 16, 16, 9, blad, x, yy + (q * hh) / 2, zz, { r: 3, kast: false }); } b(bb - 70, hh - 70, 6, fyld, x, yy, zz, { r: 3, kast: false }); }
          }
          // Greb med roset (eller langskilt ude), låsecylinder og hængsler
          const side = n === 2 ? (i ? -1 : 1) : 1, gx = x + side * (lw / 2 - 62), gy = y0 + 1030; if (n === 2 && i && !D.slide) continue;
          for (const k of [-1, 1]) { const zz = z + (k * tk) / 2; if (D.slide) { b(22, 320, 26, greb, gx + side * 20, gy, zz + k * 20, { r: 8 }); continue; } if (sg) b(42, 230, 8, greb, gx, gy - 40, zz + k * 4, { r: 4 }); else K.cyl(M, 26, 8, greb, gx, gy, zz + k * 4, { akse: "z", n: 20 }); K.cyl(M, 9, 42, greb, gx, gy, zz + k * 25, { akse: "z", n: 12 }); b(128, 18, 16, greb, gx - side * 55, gy, zz + k * 46, { r: 7 }); K.cyl(M, 12, 12, sort, gx, gy - 90, zz + k * 7, { akse: "z", n: 12 }); }
          for (const yy of [220, lh - 220]) K.cyl(M, 9, 100, greb, x - side * (lw / 2 + 2), y1 + yy, z - tk / 2 - 6, { n: 10 });
        }
        b(W, 22, sg ? T * 0.55 : T + 8, sg ? sten : traeM, 0, y0 + 5, sg ? T * 0.2 : 0, { r: 4 });
        if (!sg) for (const k of [-1, 1]) if (!naer(W / 2 + 160, 40)) { b(82, 82, 9, kontakt, W / 2 + 150, 1050, k * (T / 2 + 5), { r: 4, kast: false }); b(52, 52, 6, kontakt, W / 2 + 150, 1050, k * (T / 2 + 11), { r: 3, kast: false, rx: 0.06 }); }
        if (sg && !D.panels) {   // udelampe ved døren
          const k = !naer(W / 2 + 300, 120) ? 1 : !naer(-W / 2 - 300, 120) ? -1 : 0, x = k * (W / 2 + 300); if (k && !w.z0) { b(90, 170, 18, sort, x, 1900, T / 2 + 9, { r: 5 }); b(18, 18, 70, sort, x, 1940, T / 2 + 40); K.cyl(M, 58, 34, sort, x, 1990, T / 2 + 95, { n: 24 }); K.cyl(M, 44, 130, lys, x, 1908, T / 2 + 95, { n: 24, kast: false }); K.cyl(M, 50, 12, sort, x, 1838, T / 2 + 95, { n: 24 }); }
        }
      }
      // Murstik af stående sten over åbninger i en muret facade
      if (sg && ctx.mur(w) && !w.facade) { const n = Math.max(3, Math.round((W + 180) / 66)), bb = n * 66, yy = top + 116; if (top + 236 < H + 40) { b(bb + 10, 236, 8, fuge, 0, yy, T / 2 + 1, { kast: false }); for (let i = 0; i < n; i++) b(54, 226, 18, sten3[Math.floor(rnd(wi * 41 + oi * 7 + i) * 3)], -bb / 2 + 33 + i * 66, yy, T / 2 + 1, { r: 3, kast: false }); } }
    }
  }
  return { K, lys };
}

/** Billeder på væggen bag sofa, seng og skrivebord – kun hvor væggen er fri. Returnerer [{ x, y, ud: [nx, ny], z, w, h, slags }] i tegningens mm. */
export function billeder(m) {
  const ud = [];
  for (const [i, t] of (m.items || []).entries()) {
    const k = /^sofa|^hjoernesofa/.test(t.type) ? "sofa" : /^seng/.test(t.type) ? "seng" : /^(skrivebord|skaenk|kommode)$/.test(t.type) ? "bord" : ""; if (!k) continue;
    const a = ((t.rot || 0) * Math.PI) / 180, bx = -Math.sin(a), by = Math.cos(a), dyb = (t.d || 900) / 2; let best = null;
    for (const w of m.walls) { let g; try { g = wallGeom(w); } catch { continue; } const q = g.nx * bx + g.ny * by; if (Math.abs(q) < 0.98 || w.z0) continue; const af = ((w.x1 - t.x) * bx + (w.y1 - t.y) * by) - (w.thickness || 108) / 2, u = (t.x - w.x1) * g.ux + (t.y - w.y1) * g.uy; if (af < dyb - 120 || af > dyb + 450 || u < 0 || u > g.len) continue; if (!best || af < best.af) best = { w, g, af, u }; }
    if (!best) continue; const B = k === "sofa" ? 1500 : k === "seng" ? 620 : 700, { g, u, w, af } = best;
    if (u < B / 2 + 150 || u > g.len - B / 2 - 150 || (w.openings || []).some((o) => Math.abs(o.pos - u) < o.width / 2 + B / 2 + 200)) continue;
    const px = t.x + bx * af, py = t.y + by * af, z = k === "sofa" ? 1560 : k === "seng" ? 1620 : 1600, l = [-by, bx];
    for (const [du, ww, hh] of k === "sofa" ? [[-430, 600, 800], [330, 600, 800]] : k === "seng" ? [[0, 560, 720]] : [[0, 620, 460]]) ud.push({ x: px + l[0] * du, y: py + l[1] * du, ud: [-bx, -by], z, w: ww, h: hh, nr: i * 3 + ud.length });
  }
  return ud;
}
/** Billedramme med passepartout og et enkelt, abstrakt motiv. */
export function haengBilleder(THREE, K, m, mat, pal = {}) {
  const ramme = mat(pal.trae ?? 0xb98f62, { roughness: 0.5 }), sort = mat(0x24272b, { roughness: 0.5 }), pap = mat(0xf6f3ec, { roughness: 1 }), F = [0x8c5a45, 0x4d6672, 0xc9a66b, 0x6d7d5e, 0x2f3b45, 0xd9cbb4].map((c) => mat(c, { roughness: 0.95 }));
  for (const q of billeder(m)) {
    const z3 = new THREE.Vector3(q.ud[0], 0, -q.ud[1]), y3 = new THREE.Vector3(0, 1, 0), M = new THREE.Matrix4().makeBasis(y3.clone().cross(z3), y3, z3).setPosition(q.x, q.z, -q.y), rm = q.nr % 2 ? sort : ramme, b = (...a) => K.kasse(M, ...a);
    for (const k of [-1, 1]) { b(18, q.h, 26, rm, k * (q.w / 2 - 9), 0, 14, { r: 3 }); b(q.w, 18, 26, rm, 0, k * (q.h / 2 - 9), 14, { r: 3 }); } b(q.w - 30, q.h - 30, 6, pap, 0, 0, 8, { kast: false });
    const iw = q.w * 0.62, ih = q.h * 0.66, c = (i) => F[Math.floor(rnd(q.nr * 5 + i) * 6)], ho = 0.3 + rnd(q.nr) * 0.25; b(iw, ih, 2, F[5], 0, 0, 12, { kast: false }); b(iw, ih * ho, 2, c(1), 0, -ih / 2 + (ih * ho) / 2, 13, { kast: false }); b(iw * 0.6, ih * 0.2, 2, c(2), -iw * 0.2, -ih / 2 + ih * ho, 14, { kast: false }); K.cyl(M, iw * 0.17, 2, c(3), iw * (rnd(q.nr + 9) * 0.4 - 0.2), ih * 0.24, 13, { akse: "z", n: 32, kast: false });
  }
}
/** Samler et møbels dele, så et køkken med 60 dele kun koster ét net pr. materiale. */
export function saml(THREE, gruppe) {
  const K = samler(THREE), rest = []; gruppe.updateMatrixWorld(true); const inv = gruppe.matrixWorld.clone().invert();
  gruppe.traverse((o) => { if (!o.isMesh) return; if (o.geometry.attributes.uv && o.material.map || o.geometry.attributes.color) return rest.push(o); K.laeg(o.geometry, o.material, inv.clone().multiply(o.matrixWorld)); });
  const { userData } = gruppe; gruppe.clear(); for (const o of [...K.meshes(), ...rest]) gruppe.add(o); gruppe.userData = userData; return gruppe;
}
