// Hvad står der om huset på luftfotoet? Træer, buske, hæk i skel, terrasse, indkørsel og stier findes i billedet, og tagets farve måles.
// Alt er et skøn, som man ser på fotoet og kan fravælge eller rette, før det lægges ind i tegningen. Rene funktioner (ingen DOM, ingen AI).
import { frameOf } from "./footprint.js";
import { inRing, overlap, ringArea, ringMid, ringSupport, snapTap } from "./luft-snap.js";
import { MAX_TING, TING, omgOf, traerIFoto } from "./omgivelser.js";

export const UDETYPER = ["Træ", "Busk", "Hæk", "Terrasse", "Indkørsel", "Sti"];
export const erUde = (v) => UDETYPER.includes(v?.type ?? v), rund = (v) => ["Træ", "Busk"].includes(v?.type ?? v);
const firkant = ([x, y], r) => [[x - r, y - r], [x + r, y - r], [x + r, y + r], [x - r, y + r]];
/** Et træ er en firkant om kronen, så det kan flyttes og trækkes større som alt andet. */
export const nytRundt = (type, c, r = type === "Træ" ? 2.4 : 0.9) => ({ type, ring: firkant(c, r), kilde: "hånd" });
export const radius = (ring) => Math.sqrt(ringArea(ring)) / 2;
/** Et felt på linje med huset mellem to punkter (UTM). */
export function felt(hus, a, b) { const f = frameOf(hus), p = f.fwd(a), q = f.fwd(b), x0 = Math.min(p[0], q[0]), x1 = Math.max(p[0], q[0]), y0 = Math.min(p[1], q[1]), y1 = Math.max(p[1], q[1]); return [[x0, y0], [x1, y0], [x1, y1], [x0, y1]].map(f.back); }
/** En hæk fra a til b, d meter bred. */
export function haekRing(a, b, d = 0.8) { const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, n = [(-(b[1] - a[1]) / L) * d / 2, ((b[0] - a[0]) / L) * d / 2]; return [[a[0] - n[0], a[1] - n[1]], [b[0] - n[0], b[1] - n[1]], [b[0] + n[0], b[1] + n[1]], [a[0] + n[0], a[1] + n[1]]]; }

const afstandTil = (p, R) => { let d = Infinity; for (let i = 0; i < R.length; i++) { const a = R[i], b = R[(i + 1) % R.length], dx = b[0] - a[0], dy = b[1] - a[1], t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1))); d = Math.min(d, Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy)); } return d; };
/** Største fyldte rektangel i et gitter (histogram-metoden): [x0, y0, x1, y1] uden slutkant. */
export function stoersteFelt(G, nx, ny) {
  const H = new Array(nx).fill(0); let b = null, ba = 0;
  for (let y = 0; y < ny; y++) { for (let x = 0; x < nx; x++) H[x] = G[y * nx + x] ? H[x] + 1 : 0;
    const st = []; for (let x = 0; x <= nx; x++) { const h = x < nx ? H[x] : 0; let fra = x; while (st.length && st.at(-1)[1] >= h) { const [i, q] = st.pop(), a = q * (x - i); if (a > ba) { ba = a; b = [i, y - q + 1, x, y + 1]; } fra = i; } st.push([fra, h]); } }
  return b;
}
/** Hvad ligner tagets farve mest? rgb → nøgle i COVERS. */
export function tagAf([r, g, b]) { const l = 0.3 * r + 0.59 * g + 0.11 * b; if (r > b * 1.22 && r > g * 1.08) return "tegl_roed"; if (g > r * 1.06 && g > b * 1.15) return "sedum"; return l < 62 ? "tegl_sort" : l < 128 ? "beton" : "fibercement"; }
/** Tagets farve: midten af målingerne inde på taget. null uden for billedet. */
export function tagFarve(img, tilPx, ring) {
  const c = ringMid(ring), P = []; for (const p of ring) for (const t of [0.25, 0.45, 0.65]) P.push([c[0] + (p[0] - c[0]) * t, c[1] + (p[1] - c[1]) * t]); const L = [];
  for (const p of P) { if (!inRing(p, ring)) continue; const [x, y] = tilPx(p).map(Math.round); if (x < 0 || y < 0 || x >= img.S || y >= img.S) continue; const k = (y * img.S + x) * 4; L.push([img.data[k], img.data[k + 1], img.data[k + 2]]); }
  if (L.length < 3) return null; return [0, 1, 2].map((i) => L.map((q) => q[i]).sort((a, b) => a - b)[L.length >> 1]);
}

/** Kaster omridset skygge? Andel (0-1) af den mest skyggede side, hvor der er klart mørkere lige udenfor end længere ude. px-omrids. */
export function skygge(img, R, mpp) {
  const lys = (x, y) => { x = Math.round(x); y = Math.round(y); if (x < 1 || y < 1 || x >= img.S - 1 || y >= img.S - 1) return null; let l = 0; for (const [a, b] of [[0, 0], [1, 0], [0, 1], [-1, 0], [0, -1]]) { const k = ((y + b) * img.S + x + a) * 4; l += 0.3 * img.data[k] + 0.59 * img.data[k + 1] + 0.11 * img.data[k + 2]; } return l / 5; }, c = ringMid(R); let bedst = 0;
  R.forEach((a, i) => { const b = R[(i + 1) % R.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L * mpp < 1.8) return; let n = [-(b[1] - a[1]) / L, (b[0] - a[0]) / L]; if ((c[0] - a[0]) * n[0] + (c[1] - a[1]) * n[1] > 0) n = n.map((v) => -v); let m = 0, t = 0; for (let k = 0.15; k < 0.9; k += 0.07) { const x = a[0] + (b[0] - a[0]) * k, y = a[1] + (b[1] - a[1]) * k, naer = lys(x + (n[0] * 0.7) / mpp, y + (n[1] * 0.7) / mpp), inde = lys(x - (n[0] * 1) / mpp, y - (n[1] * 1) / mpp), langt = lys(x + (n[0] * 4) / mpp, y + (n[1] * 4) / mpp); if (naer == null || langt == null) continue; t++; if (naer < langt * 0.72 && naer < inde * 0.8) m++; } if (t > 5) bedst = Math.max(bedst, m / t); });
  return bedst;
}
/** Flere bygninger på grunden (garage, udhus, anneks), når kortet ikke kender dem: tage med tydelige kanter, der kaster skygge. Ringe i UTM. */
export function findBygninger({ img, mpp, tilPx, tilUtm, hus, kendte = [], grund = null, max = 5 }) {
  const f = frameOf(hus), O = (grund?.length > 2 ? grund : hus).map(f.fwd).map((p) => [p[0] / 1000, p[1] / 1000]), l = grund?.length > 2 ? 0 : 14, x0 = Math.min(...O.map((p) => p[0])) - l, x1 = Math.max(...O.map((p) => p[0])) + l, y0 = Math.min(...O.map((p) => p[1])) - l, y1 = Math.max(...O.map((p) => p[1])) + l, ud = [], alle = [hus, ...kendte]; let n = 0;
  const trin = Math.max(2.6, Math.sqrt(((x1 - x0) * (y1 - y0)) / 190)); for (let y = y0 + trin / 2; y < y1; y += trin) for (let x = x0 + trin / 2; x < x1; x += trin) {
    const p = f.back([x * 1000, y * 1000]); if (grund?.length > 2 && !inRing(p, grund)) continue; if ([...alle, ...ud.map((q) => q.ring)].some((r) => inRing(p, r) || afstandTil(p, r) < 1)) continue; const q = tilPx(p), k = (Math.round(q[1]) * img.S + Math.round(q[0])) * 4, r = img.data[k], g = img.data[k + 1], b = img.data[k + 2]; if (r == null || (g > r * 1.05 && g > b * 1.08) || 0.3 * r + 0.59 * g + 0.11 * b < 45) continue;   // græs, løv og skygge er ikke tag
    if (++n > 70) return ud; const s = snapTap(img, mpp, q); if (!s) continue; const ring = s.ring.map(tilUtm), A = ringArea(ring); if (A < 7 || A > 160) continue; if (alle.some((e) => overlap(e, ring) > 0.08 || inRing(ringMid(ring), e))) continue; const sk = skygge(img, s.ring, mpp), ka = ringSupport(img.E, s.ring); if (sk < 0.6 || ka < 0.4) continue;
    const gl = ud.findIndex((e) => overlap(e.ring, ring) > 0.15 || inRing(ringMid(ring), e.ring)); if (gl >= 0) { if (ka > ud[gl].ka) ud[gl] = { ring, ka }; } else ud.push({ ring, ka });
  }
  return ud.sort((a, b) => b.ka - a.ka).slice(0, max);
}

/**
 * Find tingene på fotoet. img = { data (RGBA), S }, mpp = meter pr. pixel, tilPx/tilUtm = omregning, hus = husets omrids, bygninger = alle omrids
 * på fotoet (også naboernes), grund = skellet eller skønnet. Returnerer [{ type, ring (UTM), kilde: "foto", mat? }].
 */
export function findTing({ img, mpp, tilPx, tilUtm, hus, bygninger = [], grund = null, egne = [] }) {
  const f = frameOf(hus), G = grund?.length > 2 ? grund : null, omr = (G || hus).map(f.fwd).map((p) => [p[0] / 1000, p[1] / 1000]), luft = G ? 0.5 : 14, C = 0.4, ud = [];
  const x0 = Math.min(...omr.map((p) => p[0])) - luft, y0 = Math.min(...omr.map((p) => p[1])) - luft, x1 = Math.max(...omr.map((p) => p[0])) + luft, y1 = Math.max(...omr.map((p) => p[1])) + luft, nx = Math.min(400, Math.ceil((x1 - x0) / C)), ny = Math.min(400, Math.ceil((y1 - y0) / C));
  const utm = (i, j) => f.back([(x0 + i * C) * 1000, (y0 + j * C) * 1000]), alle = [hus, ...bygninger], q = Math.max(1, Math.round(0.15 / mpp));
  const farve = (p) => { const [cx, cy] = tilPx(p).map(Math.round); let r = 0, g = 0, b = 0, n = 0; for (let y = -q; y <= q; y += q) for (let x = -q; x <= q; x += q) { const X = cx + x, Y = cy + y; if (X < 0 || Y < 0 || X >= img.S || Y >= img.S) continue; const k = (Y * img.S + X) * 4; r += img.data[k]; g += img.data[k + 1]; b += img.data[k + 2]; n++; } return n ? [r / n, g / n, b / n] : null; };
  // Fast belægning: lys, næsten uden farve. Græs er gulgrønt, tage er taget ud
  const F = new Uint8Array(nx * ny), M = new Uint8Array(nx * ny); let inde = 0, fast = 0;
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const p = utm(i + 0.5, j + 0.5); if (G && (!inRing(p, G) || afstandTil(p, G) < 1.1)) continue; if (alle.some((r) => inRing(p, r) || afstandTil(p, r) < 0.5)) continue; inde++;   // vejen lige uden for skellet må ikke gro sammen med indkørslen
       const c = farve(p); if (!c) continue; const mx = Math.max(...c), mn = Math.min(...c), l = 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2]; if (l > 82 && (mx - mn) / mx < 0.17 && c[1] < c[0] * 1.06) { F[j * nx + i] = 1; fast++; } }
  if (fast < inde * 0.6) {   // er næsten alt "gråt", kan fotoet ikke bruges til det
    for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) { let s = 0; for (let b = -1; b < 2; b++) for (let a = -1; a < 2; a++) s += F[(j + b) * nx + i + a]; M[j * nx + i] = s >= 5 ? 1 : 0; }
    const H = hus.map(f.fwd).map((p) => [p[0] / 1000, p[1] / 1000]);
    // Sammenhængende flader. En flade, der ligger skævt for huset (en indkørsel), får sin egen vinkel; er formen kringlet, deles den i felter
    const rum = []; { const set = new Uint8Array(nx * ny); for (let k0 = 0; k0 < nx * ny; k0++) { if (!M[k0] || set[k0]) continue; const st = [k0], L = []; set[k0] = 1; while (st.length) { const k = st.pop(), x = k % nx; L.push(k); for (const [q2, ok] of [[k - 1, x > 0], [k + 1, x < nx - 1], [k - nx, k >= nx], [k + nx, k < nx * (ny - 1)]]) if (ok && M[q2] && !set[q2]) { set[q2] = 1; st.push(q2); } } if (L.length * C * C >= 6) rum.push(L); } }
    rum.sort((a, b) => b.length - a.length); const felter = [];   // { a0, b0, a1, b1 (m), v } i et koordinatsystem drejet v om huset
    for (const L of rum.slice(0, 8)) {
      const P = L.map((k) => [x0 + ((k % nx) + 0.5) * C, y0 + (Math.floor(k / nx) + 0.5) * C]), passer = (v) => { const c = Math.cos(v), s = Math.sin(v), U = P.map(([x, y]) => x * c + y * s).sort((a, b) => a - b), V = P.map(([x, y]) => -x * s + y * c).sort((a, b) => a - b), t = Math.floor(P.length * 0.015), h = C / 2, b = { a0: U[t] - h, a1: U.at(-1 - t) + h, b0: V[t] - h, b1: V.at(-1 - t) + h, v }; return { b, f: (P.length * C * C) / ((b.a1 - b.a0) * (b.b1 - b.b0)) }; };
      let bedst = passer(0); bedst.f += 0.08; for (let g = 5; g < 90; g += 5) { const q3 = passer((g * Math.PI) / 180); if (q3.f > bedst.f) bedst = q3; }
      if (bedst.f >= 0.68) { felter.push(bedst.b); continue; }
      const N = new Uint8Array(nx * ny); for (const k of L) N[k] = 1; for (let n = 0; n < 3; n++) { const R = stoersteFelt(N, nx, ny); if (!R || (R[2] - R[0]) * (R[3] - R[1]) * C * C < 8) break; for (let j = Math.max(0, R[1] - 1); j < Math.min(ny, R[3] + 1); j++) for (let i = Math.max(0, R[0] - 1); i < Math.min(nx, R[2] + 1); i++) N[j * nx + i] = 0; felter.push({ a0: x0 + R[0] * C, b0: y0 + R[1] * C, a1: x0 + R[2] * C, b1: y0 + R[3] * C, v: 0 }); }
    }
    for (let { a0, b0, a1, b1, v } of felter) {
      const w = a1 - a0, d = b1 - b0; if (w * d < 6 || Math.min(w, d) < 1) continue; const c0 = Math.cos(v), s0 = Math.sin(v), kort = ([a, b]) => f.back([(a * c0 - b * s0) * 1000, (a * s0 + b * c0) * 1000]), midt = kort([(a0 + a1) / 2, (b0 + b1) / 2]);
      // Tæt på huset: gå helt ind til muren (kanten under tagudhænget er sprunget over)
      const sider = [[(a0 + a1) / 2, b0], [(a0 + a1) / 2, b1], [a0, (b0 + b1) / 2], [a1, (b0 + b1) / 2]].map((p) => afstandTil(kort(p), hus)), taet = Math.min(...sider) < 1.4;
      if (taet && !v) { const i = sider.indexOf(Math.min(...sider)); if (i === 0) b0 -= 0.9; if (i === 1) b1 += 0.9; if (i === 2) a0 -= 0.9; if (i === 3) a1 += 0.9; }
      const ring = [[a0, b0], [a1, b0], [a1, b1], [a0, b1]].map(kort), smal = Math.min(w, d), kant = G ? Math.min(...ring.map((p) => afstandTil(p, G))) < 2.6 : Math.max(w, d) > 10, garage = egne.some((v2) => /garage|carport/i.test(v2.type) && ring.some((p) => afstandTil(p, v2.ring) < 2.2));
      const type = smal < 1.9 ? "Sti" : garage || (kant && Math.max(w, d) > 5) || !taet ? "Indkørsel" : "Terrasse"; if (type === "Sti" && (Math.max(w, d) < 3 || smal < 1)) continue;
      const c = farve(midt) || [150, 150, 150], l = 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2]; ud.push({ type, ring, kilde: "foto", mat: type === "Indkørsel" ? (l < 105 ? "asfalt" : "sten") : "fliser" });
    }
  }
  // Træer og buske
  const groent = []; for (let j = 0; j < ny; j += 3) for (let i = 0; i < nx; i += 3) { const p = utm(i + 0.5, j + 0.5); if (G && !inRing(p, G)) continue; const c = farve(p); if (c && c[1] > c[0] * 1.02 && c[1] > c[2] * 1.04) groent.push(0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2]); }
  groent.sort((a, b) => a - b); const graes = groent[Math.floor(groent.length * 0.6)] ?? 90;
  /** Mørkere og grønnere end græsset hele vejen rundt? Ellers er det skygge eller ujævn plæne. */
  const blad = (t) => { let n = 0, L = 0; for (const [a, b] of [[0, 0], [0.5, 0], [-0.5, 0], [0, 0.5], [0, -0.5]]) { const c = farve([t.c[0] + a * t.r, t.c[1] + b * t.r]); if (!c) continue; const l = 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2]; L += l; if (c[1] > c[0] * 1.07 && l < graes - 10 && l > 22) n++; } return n >= 4; };
  const T = traerIFoto({ data: img.data, w: img.S, h: img.S }, mpp, 90).map((t) => ({ c: tilUtm([t.px, t.py]), r: t.r })).filter((t) => (G ? inRing(t.c, G) || afstandTil(t.c, G) < 0.8 : afstandTil(t.c, hus) < 18) && !alle.some((r) => inRing(t.c, r) || afstandTil(t.c, r) < (t.r < 1.9 ? 1.8 : 0.6)) && (t.r >= 3 || blad(t)));
  // Hæk: en grøn stribe langs skellet
  if (G) G.forEach((a, i) => { const b = G[(i + 1) % G.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 4) return; const m = ringMid(G), n = [-(b[1] - a[1]) / L, (b[0] - a[0]) / L], s = (m[0] - a[0]) * n[0] + (m[1] - a[1]) * n[1] > 0 ? 1 : -1, trin = Math.round(L), groen = [];
    for (let k = 0; k < trin; k++) { const t = (k + 0.5) / trin, paa = (o) => [a[0] + (b[0] - a[0]) * t + n[0] * s * o, a[1] + (b[1] - a[1]) * t + n[1] * s * o], moerk = (p) => { const c = farve(p); if (!c) return 0; const l = 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2]; return c[1] > c[0] * 1.03 && c[1] > c[2] * 1.05 && l > 14 && l < 92 ? 1 : 0; }, plaene = farve(paa(3.2)), lp = plaene ? 0.3 * plaene[0] + 0.59 * plaene[1] + 0.11 * plaene[2] : 255, c0 = farve(paa(0.6)); groen.push(moerk(paa(0.3)) + moerk(paa(0.6)) + moerk(paa(0.9)) >= 2 && c0 && 0.3 * c0[0] + 0.59 * c0[1] + 0.11 * c0[2] < lp - 9 ? 1 : 0); }
    let fra = -1; for (let k = 0; k <= trin; k++) { const g = k < trin && (groen[k] || (groen[k - 1] && groen[k + 1])); if (g && fra < 0) fra = k; if (!g && fra >= 0) { if (k - fra >= 4) { const pt = (t) => [a[0] + ((b[0] - a[0]) * t) / trin + n[0] * s * 0.6, a[1] + ((b[1] - a[1]) * t) / trin + n[1] * s * 0.6]; ud.push({ type: "Hæk", ring: haekRing(pt(fra), pt(k)), kilde: "foto" }); } fra = -1; } } });
  const haekke = ud.filter((v) => v.type === "Hæk"), flader = ud.filter((v) => v.type !== "Hæk"); let nt = 0, nb = 0;
  for (const t of T) { if (nt >= 40) break; if (flader.some((v) => inRing(t.c, v.ring)) || (t.r < 2.2 && haekke.some((v) => inRing(t.c, v.ring) || afstandTil(t.c, v.ring) < 0.8))) continue; const type = t.r < 1.9 ? "Busk" : "Træ"; if (type === "Busk" && ++nb > 14) continue; ud.push({ type, ring: firkant(t.c, type === "Busk" ? Math.max(0.7, t.r * 0.7) : t.r), kilde: "foto" }); nt++; }
  return ud;
}

const uid = () => "f" + Math.random().toString(36).slice(2, 8), KODE = { Terrasse: "terrasse", "Indkørsel": "indkoersel", Sti: "sti" };
/** Læg tingene fra fotoet ind i tegningen. m skal have site.frame. ude = [{ type, ring, mat }] i UTM, byg = bygningerne med tag og farve. */
export function udeTilTegning(m, ude = [], byg = []) {
  const f = m?.site?.frame || m?.site?.fotoFrame; if (!f) return { m, antal: 0 }; const c = Math.cos(-f.theta), s = Math.sin(-f.theta), T = ([x, y]) => { const a = (x - f.cx) * 1000, b = (y - f.cy) * 1000; return [Math.round(a * c - b * s - f.sx), Math.round(a * s + b * c - f.sy)]; };
  const W = (m.walls || []).flatMap((w) => [[w.x1, w.y1], [w.x2, w.y2]]), hm = W.length ? [(Math.min(...W.map((p) => p[0])) + Math.max(...W.map((p) => p[0]))) / 2, (Math.min(...W.map((p) => p[1])) + Math.max(...W.map((p) => p[1]))) / 2] : [0, 0];
  const ting = [], elementer = []; for (const v of ude) { const R = v.ring.map(T), mid = ringMid(R), L = (i) => Math.hypot(R[(i + 1) % R.length][0] - R[i][0], R[(i + 1) % R.length][1] - R[i][1]);
    if (rund(v)) { const r = radius(v.ring) * 1000, t = v.type === "Træ" ? "trae" : "busk"; ting.push({ id: uid(), t, x: Math.round(mid[0]), y: Math.round(mid[1]), r: Math.abs(Math.round(mid[0])) % 360, s: Math.round(Math.max(0.4, Math.min(2.2, r / (t === "trae" ? 2600 : 900))) * 100) / 100, foto: true }); }
    else if (v.type === "Hæk") { const i = L(0) >= L(1) ? 0 : 1, a = R[i], b = R[(i + 1) % R.length]; ting.push({ id: uid(), t: "haek", x: Math.round(mid[0]), y: Math.round(mid[1]), w: Math.round(L(i)), d: Math.round(Math.max(500, L(1 - i))), r: Math.round(((((Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI) % 180) + 180) % 180 * 10) / 10, s: 1, foto: true }); }
    else { const flad = Math.abs(R[1][0] - R[0][0]) >= Math.abs(R[1][1] - R[0][1]), w = L(flad ? 0 : 1) / 2, d = L(flad ? 1 : 0) / 2, dx = mid[0] - hm[0], dy = mid[1] - hm[1];
      elementer.push({ id: uid(), type: KODE[v.type], side: Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? "e" : "w") : dy > 0 ? "n" : "s", mat: v.mat || (v.type === "Indkørsel" ? "sten" : "fliser"), x0: Math.round(mid[0] - w), x1: Math.round(mid[0] + w), y0: Math.round(mid[1] - d), y1: Math.round(mid[1] + d), foto: true }); } }
  const O = omgOf(m), gamle = O.ting.filter((t) => !t.foto && TING[t.t]), site = { ...m.site, udeFraFoto: true, elementer: [...(m.site.elementer || []).filter((e) => !e.foto && !e.auto), ...elementer] };
  site.udhuse = (site.udhuse || []).map((u) => { const q = ringMid(u.pts), b = byg.map((v) => ({ v, a: Math.hypot(...ringMid(v.ring.map(T)).map((w, i) => w - q[i])) })).sort((x, y) => x.a - y.a)[0]; return b && b.a < 2000 ? { ...u, ...(b.v.tag ? { tag: b.v.tag } : {}), ...(b.v.farve ? { farve: b.v.farve } : {}) } : u; });
  return { m: { ...m, site, omg: { ...O, traer: false, ting: [...gamle, ...ting].slice(0, MAX_TING) } }, antal: ting.length + elementer.length };
}
/** "3 træer, 1 terrasse og 2 hække" */
export function opregn(ude) { const N = { "Træ": "træer", Busk: "buske", "Hæk": "hække", Terrasse: "terrasser", "Indkørsel": "indkørsler", Sti: "stier" }, L = UDETYPER.map((t) => [t, ude.filter((v) => v.type === t).length]).filter(([, n]) => n).map(([t, n]) => `${n} ${n === 1 ? t.toLowerCase() : N[t]}`); return L.length > 1 ? L.slice(0, -1).join(", ") + " og " + L.at(-1) : L[0] || ""; }
