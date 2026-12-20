// Danmarks Højdemodel i appen: bygningshøjder (overflade minus terræn) → tagform, rygningens retning, taghældning,
// murhøjde – og husets omrids, når kortet ikke har det. Det er samme princip, som de professionelle tagmålings-
// programmer bruger (højdedata fra fly), bare med de frie danske laserscanninger. Rene funktioner.
import { segmentHouse } from "./roof-segment.js";

const b64 = (s) => (typeof atob === "function" ? Uint8Array.from(atob(s), (c) => c.charCodeAt(0)) : Uint8Array.from(Buffer.from(s, "base64")));
/** Svar fra /api/property/hoejder → gitter i meter. Række 0 er nordligst. */
export function decodeHeights(h) {
  if (!h?.dm || !h.bbox) return null;
  const raw = b64(h.dm), H = new Float32Array(raw.length); for (let i = 0; i < raw.length; i++) H[i] = raw[i] / 10;
  return { n: h.n, m: h.m || h.n, cell: h.celle || (h.bbox[2] - h.bbox[0]) / h.n, bbox: h.bbox, H };
}
/** Højde (m) i et UTM-punkt, eller null uden for gitteret. */
export function heightAt(g, x, y) {
  const i = Math.floor((x - g.bbox[0]) / g.cell), j = Math.floor((g.bbox[3] - y) / g.cell);
  return i < 0 || j < 0 || i >= g.n || j >= g.m ? null : g.H[j * g.n + i];
}
const pct = (a, p) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.min(s.length - 1, Math.max(0, Math.round(p * (s.length - 1))))] : 0; };
const mean = (a) => (a.length ? a.reduce((q, v) => q + v, 0) / a.length : 0);

/**
 * Mål taget over ét rektangel. toUtm(u, v) giver UTM for u,v ∈ [0,1] (u langs delens x-akse, v langs y-aksen); L og W er sidelængder i m.
 * Returnerer { type, ridge: "x"|"y", pitch (grader), eave (m), top (m), conf } eller null hvis der ikke er en bygning i højdedata.
 */
export function roofOfRect(g, toUtm, L, W, K = 14) {
  const Z = [], in0 = 0.07;
  for (let j = 0; j < K; j++) { const row = []; for (let i = 0; i < K; i++) { const p = toUtm(in0 + ((1 - 2 * in0) * i) / (K - 1), in0 + ((1 - 2 * in0) * j) / (K - 1)); row.push(heightAt(g, p[0], p[1])); } Z.push(row); }
  const all = Z.flat().filter((z) => z != null); if (all.length < K * K * 0.7) return null;
  const lo = pct(all, 0.08), hi = pct(all, 0.95), med = pct(all, 0.5);
  if (hi < 1.8) return null;                                             // ingen bygning her
  if (hi - lo < 0.7) return { type: "flat", ridge: L >= W ? "x" : "y", pitch: 2, eave: Math.round(med * 10) / 10, top: Math.round(hi * 10) / 10, conf: 0.85 };
  const col = (i) => Z.map((r) => r[i]).filter((z) => z != null), profU = Array.from({ length: K }, (_, i) => mean(col(i))), profV = Z.map((r) => mean(r.filter((z) => z != null)));
  const rng = (p) => Math.max(...p) - Math.min(...p), rU = rng(profU), rV = rng(profV);
  // taget hælder på tværs af rygningen: den profil, der varierer mest, går på tværs
  const acrossV = rV >= rU, prof = acrossV ? profV : profU, along = acrossV ? profU : profV, span = (acrossV ? W : L) * (1 - 2 * in0), lenAlong = (acrossV ? L : W) * (1 - 2 * in0);
  const k = prof.indexOf(Math.max(...prof)), pos = k / (K - 1), peak = prof[k], e0 = prof[0], e1 = prof[K - 1];
  let type = "gable", run, rise;
  if (pos < 0.2 || pos > 0.8) { type = "mono"; run = span; rise = Math.abs(e1 - e0); }
  else { run = span * Math.min(pos, 1 - pos) * 1.0 + span * Math.abs(0.5 - pos) * 0; run = span * (pos <= 0.5 ? pos : 1 - pos); rise = peak - (pos <= 0.5 ? e0 : e1); if (run < 0.5) run = span / 2; }
  const pitch = Math.max(3, Math.min(60, (Math.atan2(rise, run) * 180) / Math.PI));
  // valm: også langs rygningen falder taget i begge ender
  const aMid = mean(along.slice(Math.floor(K * 0.35), Math.ceil(K * 0.65))), drop = aMid - (along[0] + along[K - 1]) / 2, dropRun = Math.min(lenAlong / 2, (acrossV ? W : L) / 2);
  if (type === "gable" && drop > 0.45 * rise && along[0] < aMid - 0.5 && along[K - 1] < aMid - 0.5 && dropRun > 1) type = "hip";
  const tanP = Math.tan((pitch * Math.PI) / 180), eave = Math.min(e0, e1) - tanP * (acrossV ? W : L) * in0;
  const conf = Math.max(0.3, Math.min(0.97, 0.55 + Math.abs(rV - rU) / Math.max(rV, rU, 0.1) * 0.4));
  return { type, ridge: acrossV ? "x" : "y", pitch: Math.round(pitch), eave: Math.round(Math.max(1.8, eave) * 10) / 10, top: Math.round(peak * 10) / 10, conf: Math.round(conf * 100) / 100 };
}

/** Husets omrids ud fra højdedata: sammenhængende, plane flader over 2 m ved adressepunktet. Returnerer { ring (UTM), area, conf } eller null. */
export function houseFromHeights(g, seedUtm, { bbrArea = null, searchM = 18, minH = 2 } = {}) {
  const { n, m, H, cell } = g, S0 = Math.min(n, m), F = 3, S = S0 * F, px = cell / F, data = new Uint8ClampedArray(S * S * 4);
  const hB = (x, y) => { // bilineær højde i celle-koordinater, så skrå kanter ikke bliver trappetrin
    const i = Math.max(0, Math.min(S0 - 2, Math.floor(x - 0.5))), j2 = Math.max(0, Math.min(S0 - 2, Math.floor(y - 0.5))), fx = Math.max(0, Math.min(1, x - 0.5 - i)), fy = Math.max(0, Math.min(1, y - 0.5 - j2)), k = j2 * n + i;
    return H[k] * (1 - fx) * (1 - fy) + H[k + 1] * fx * (1 - fy) + H[k + n] * (1 - fx) * fy + H[k + n + 1] * fx * fy;
  };
  const rough = new Uint8Array(S0 * S0);
  for (let j2 = 1; j2 < S0 - 1; j2++) for (let i = 1; i < S0 - 1; i++) { const k = j2 * n + i, h = H[k]; if (h < minH) continue;
    const all = H[k - 1] >= minH && H[k + 1] >= minH && H[k - n] >= minH && H[k + n] >= minH; // kun inde på fladen – tagkanten er ikke "ru"
    if (all && Math.abs(H[k - 1] + H[k + 1] - 2 * h) > 0.9 && Math.abs(H[k - n] + H[k + n] - 2 * h) > 0.9) rough[j2 * S0 + i] = 1; }
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const cx = (x + 0.5) / F, cy = (y + 0.5) / F, roof = hB(cx, cy) >= minH * 0.6 && !rough[Math.min(S0 - 1, Math.floor(cy)) * S0 + Math.min(S0 - 1, Math.floor(cx))];
    const o = (y * S + x) * 4; data[o] = roof ? 150 : 88; data[o + 1] = roof ? 72 : 128; data[o + 2] = roof ? 55 : 64; data[o + 3] = 255;
  }
  const seed = [(seedUtm[0] - g.bbox[0]) / px, (g.bbox[3] - seedUtm[1]) / px];
  const r = segmentHouse(data, S, px, seed, { bbrArea, searchM }); if (!r) return null;
  return { ring: r.ringPx.map(([qx, qy]) => [g.bbox[0] + qx * px, g.bbox[3] - qy * px]), area: r.area, conf: Math.min(0.97, r.conf + 0.1), why: r.why };
}
