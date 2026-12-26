// Ny etage på et hus, der allerede er tegnet. Stueplanet bliver stående: Jarvis finder en plads til trappen, hvor døre og gangveje
// stadig er fri, og lægger 1. sal rundt om den med gang, bad og værelser. Rene funktioner (mm).
import { iSkabelon } from "./drej-hus.js";
import { annexRects, annexSeams, isAnnexWall, stacked, validateModel } from "./cad.js";
import { buildRoof, extLoop, roofPlan } from "./roof3d.js";
import { CATALOG, itemBox } from "./cad-items.js";
import { detectRooms as findRum } from "./cad-plan.js";
import { levelView, stairDir, stairSteps } from "./levels.js";

const T = 108, B = 900, GANG = 1200, MINB = 2400, r10 = (v) => Math.round(v / 10) * 10;
const erDoer = (o) => o.type === "door", VAAD = /bad|toilet|wc|bryggers/i, OPHOLD = /entr|gang|hall|stue|alrum|køkken|spise|opholds|fordeling/i;
const paa = (w, pos) => { const L = Math.hypot(w.x2 - w.x1, w.y2 - w.y1) || 1; return [w.x1 + ((w.x2 - w.x1) * pos) / L, w.y1 + ((w.y2 - w.y1) * pos) / L, (w.x2 - w.x1) / L, (w.y2 - w.y1) / L]; };
const rammer = (a, b) => a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0;

const detectRooms = (m) => findRum(m).map((r) => ({ ...r, _at: (x, y) => r.rects.some((q) => x >= q.x0 && x < q.x1 && y >= q.y0 && y < q.y1) }));

const garRect = (g, F) => { const xs = [...g.flatMap((w) => [w.x1, w.x2]), F.x1], ys = g.flatMap((w) => [w.y1, w.y2]); return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys), type: "flat", tilbyg: true, gar: true }; };

/** Husets krop (uden garage og udestue) som rektangel mellem væggenes midter, eller null for vinkelhuse og skæve huse. */
export function krop(m) {
  const ax = annexRects(m), E = (m.walls || []).filter((w) => w.type !== "int" && !isAnnexWall(m, w, ax)); if (E.length < 3 || m.annex) return null;
  const xs = E.flatMap((w) => [w.x1, w.x2]), ys = E.flatMap((w) => [w.y1, w.y2]), r = { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys), t: Math.max(...E.map((w) => w.thickness || 300)) }, ved = (w, v) => (v ? [r.x0, r.x1].some((k) => Math.abs(w.x1 - k) < 30 && Math.abs(w.x2 - k) < 30) : [r.y0, r.y1].some((k) => Math.abs(w.y1 - k) < 30 && Math.abs(w.y2 - k) < 30));
  if (!E.every((w) => (Math.abs(w.x1 - w.x2) < 5 && ved(w, true)) || (Math.abs(w.y1 - w.y2) < 5 && ved(w, false)))) return null;
  // hele kanten skal være lukket af ydervæg eller af en lav bygningsdel
  const alle = [...E, ...annexSeams(m, ax)]; for (const [v, k, a, z] of [[false, r.y0, r.x0, r.x1], [false, r.y1, r.x0, r.x1], [true, r.x0, r.y0, r.y1], [true, r.x1, r.y0, r.y1]]) { let s = 0; for (const w of alle) if (v ? Math.abs(w.x1 - w.x2) < 5 && Math.abs(w.x1 - k) < 460 : Math.abs(w.y1 - w.y2) < 5 && Math.abs(w.y1 - k) < 460) s += Math.max(0, Math.min(z, Math.max(v ? w.y1 : w.x1, v ? w.y2 : w.x2)) - Math.max(a, Math.min(v ? w.y1 : w.x1, v ? w.y2 : w.x2))); if (s < (z - a) * 0.93) return null; }
  return r;
}

/**
 * Vinkelhuse (L, T, U): 1. sal lægges over husets største del, og fløjene bliver i ét plan med deres eget tag.
 * En ydervæg, der løber langs både huset og fløjen, deles ved hjørnet. → { m, floeje } eller { fejl }.
 */
export function medFloeje(m) {
  if (m.annex) return { fejl: "Huset har en tilbygning, der er tegnet for sig. Dér kan jeg ikke lave planen til 1. sal endnu" };
  const loop = extLoop(m); if (!loop) return { fejl: "Jeg kan kun lave planen til 1. sal på huse med rette hjørner og lukkede ydervægge" };
  const P = roofPlan({ ...m, floors: 1 }).parts, h = P[0], ax = annexRects(m), daek = (p) => ax.reduce((s, r) => s + Math.max(0, Math.min(p.x1, r.x1) - Math.max(p.x0, r.x0)) * Math.max(0, Math.min(p.y1, r.y1) - Math.max(p.y0, r.y0)), 0) / (p.w * p.d), floeje = P.slice(1).filter((p) => daek(p) < 0.5);
  const walls = []; for (const w of m.walls) {
    const L = Math.hypot(w.x2 - w.x1, w.y2 - w.y1), v = Math.abs(w.x1 - w.x2) < 5, ret = v ? Math.sign(w.y2 - w.y1) : Math.sign(w.x2 - w.x1), paaKanten = w.type !== "int" && (v ? [h.x0, h.x1].some((k) => Math.abs(k - w.x1) < 30) : [h.y0, h.y1].some((k) => Math.abs(k - w.y1) < 30));
    const snit = paaKanten ? (v ? [h.y0, h.y1].map((k) => (k - w.y1) * ret) : [h.x0, h.x1].map((k) => (k - w.x1) * ret)).filter((d) => d > 60 && d < L - 60).sort((a, b) => a - b) : [];
    if (!snit.length) { walls.push(w); continue; }
    if ((w.openings || []).some((o) => snit.some((d) => Math.abs(o.pos - d) < o.width / 2 + 20))) return { fejl: "Et vindue eller en dør sidder lige dér, hvor 1. sal skal slutte mod fløjen. Flyt den lidt, så prøver jeg igen" };
    const kanter = [0, ...snit, L]; for (let i = 0; i + 1 < kanter.length; i++) { const [a, b] = [kanter[i], kanter[i + 1]], q = (d) => (v ? [w.x1, w.y1 + ret * d] : [w.x1 + ret * d, w.y1]), [p, e] = [q(a), q(b)]; walls.push({ ...w, ...(i && w.id ? { id: `${w.id}_${i}` } : {}), x1: Math.round(p[0]), y1: Math.round(p[1]), x2: Math.round(e[0]), y2: Math.round(e[1]), openings: (w.openings || []).filter((o) => o.pos > a && o.pos < b).map((o) => ({ ...o, pos: Math.round(o.pos - a) })) }); }
  }
  const type = m.roof?.type || "flat", n = { ...m, walls, roofParts: [...(m.roofParts || []), ...floeje.map((p) => ({ x0: p.x0, y0: p.y0, x1: p.x1, y1: p.y1, type, tilbyg: true, floej: true }))] };
  // Fløjens tag må ikke nå op over husets nye tagfod
  const st = stacked({ ...n, floors: 2 }), rp = roofPlan(st), mk = {}; if (!rp) return { fejl: "Jeg kan ikke lægge taget rigtigt på det her hus" }; buildRoof(st, rp, (x, y, z) => [x, y, z], () => {}, null, mk); const lave = new Set(rp.parts.filter((p) => p.lav || (p.tilbyg && p.i)).map((p) => p.i)), top = Math.max(0, ...(mk.facet || []).filter((f) => lave.has(f.del)).flatMap((f) => f.pts.map((p) => p[2])));
  if (top + 300 > st.wallHeight) return { fejl: "Taget på fløjen er så højt, at det rammer taget på 1. sal. Gør taghældningen mindre, så prøver jeg igen" };
  return krop(n) ? { m: n, floeje } : { fejl: "Husets form er for sammensat til, at jeg kan lave planen til 1. sal" };
}

/** Steder, hvor en lige trappe kan stå i stueplanet: langs en væg, uden at spærre døre. Sorteret, bedst først. */
export function trappesteder(m, loeb, k0 = null) {
  const R = detectRooms(m), ud = [], K = (m.items || []).filter((t) => t.type !== "trappe" && CATALOG[t.type]).map((t) => ({ t, b: itemBox({ ...CATALOG[t.type], ...t }) }));
  const O = (m.walls || []).flatMap((w) => (w.openings || []).map((o) => { const [x, y, ux, uy] = paa(w, o.pos); return { o, x, y, ux, uy, t: w.thickness || 108 }; }));
  // fri plads foran døre: 80 cm på begge sider
  const foran = O.filter((q) => erDoer(q.o) || q.o.terrasse || (q.o.sill || 0) < 100).map((q) => { const l = q.o.width / 2 + 30, n = q.t / 2 + 800; return { x0: q.x - Math.abs(q.ux) * l - Math.abs(q.uy) * n, x1: q.x + Math.abs(q.ux) * l + Math.abs(q.uy) * n, y0: q.y - Math.abs(q.uy) * l - Math.abs(q.ux) * n, y1: q.y + Math.abs(q.uy) * l + Math.abs(q.ux) * n }; });
  const ruder = O.filter((q) => !erDoer(q.o)).map((q) => ({ x0: q.x - Math.abs(q.ux) * q.o.width / 2 - Math.abs(q.uy) * 500, x1: q.x + Math.abs(q.ux) * q.o.width / 2 + Math.abs(q.uy) * 500, y0: q.y - Math.abs(q.uy) * q.o.width / 2 - Math.abs(q.ux) * 500, y1: q.y + Math.abs(q.uy) * q.o.width / 2 + Math.abs(q.ux) * 500 }));
  for (const r of R) {
    const navn = r.name || "Rum"; if (!OPHOLD.test(navn) || /gæst|garage/i.test(navn) || r.area < 8) continue;
    const { bbox: b } = r, ok = (x0, y0, x1, y1) => { for (let x = x0; ; x = Math.min(x + 150, x1)) { for (let y = y0; ; y = Math.min(y + 150, y1)) { if (!r._at(x, y)) return false; if (y >= y1) break; } if (x >= x1) break; } return true; };
    for (const rot of [0, 90, 180, 270]) { const [dx, dy] = stairDir({ rot }), w = dx ? loeb : B, d = dx ? B : loeb;
      const X = [], Y = [], g = r.praecis ? 0 : 25; for (let x = b.x0 - g; x + w <= b.x1 + g + 1; x += 100) X.push(x); if (b.x1 - b.x0 >= w) X.push(b.x1 + g - w); for (let y = b.y0 - g; y + d <= b.y1 + g + 1; y += 100) Y.push(y); if (b.y1 - b.y0 >= d) Y.push(b.y1 + g - d);
      for (const x0 of X) for (const y0 of Y) {
        const s = { x0, y0, x1: x0 + w, y1: y0 + d }, vaeg = (px, py, qx, qy) => { let n = 0; for (let i = 0; i <= 8; i++) if (!r._at(px + ((qx - px) * i) / 8, py + ((qy - py) * i) / 8)) n++; return n >= 7; }, langs = dx ? [vaeg(x0 + 60, y0 - 90, s.x1 - 60, y0 - 90), vaeg(x0 + 60, s.y1 + 90, s.x1 - 60, s.y1 + 90)] : [vaeg(x0 - 90, y0 + 60, x0 - 90, s.y1 - 60), vaeg(s.x1 + 90, y0 + 60, s.x1 + 90, s.y1 - 60)]; if (k0 && (x0 < k0.x0 || s.x1 > k0.x1 || y0 < k0.y0 || s.y1 > k0.y1)) continue; if (!langs[0] && !langs[1]) continue; if (!ok(x0 + 60, y0 + 60, s.x1 - 60, s.y1 - 60)) continue;
        const fod = { x: (x0 + s.x1) / 2 - dx * (w / 2 + 450), y: (y0 + s.y1) / 2 - dy * (d / 2 + 450) }; if (!ok(fod.x - 380, fod.y - 380, fod.x + 380, fod.y + 380) || foran.some((f) => rammer(f, s))) continue;
        const ramt = K.filter((k) => rammer({ x0: k.b.x0 + 40, y0: k.b.y0 + 40, x1: k.b.x1 - 40, y1: k.b.y1 - 40 }, s)); if (ramt.some((k) => /køkken|bad|bryggers/i.test(CATALOG[k.t.type].kat || ""))) continue;
        const p = (/entr|gang|hall|fordeling/i.test(navn) ? 0 : /stue|opholds/i.test(navn) ? 0.5 : 0.8) + (3 * (B * loeb)) / 1e6 / r.area + ramt.length * 0.15 + ruder.filter((q) => rammer(q, s)).length * 0.5; ud.push({ s, rot, r, navn, fod, p, ramt: ramt.map((k) => k.t) });
      } }
  }
  return ud.sort((a, b) => a.p - b.p);
}

/** Kan man stadig gå mellem alle rummets døre og hen til trappens fod (mindst 76 cm bredt)? */
export function friGang(m, k) {
  const C = 100, G = 380, { r, s } = k, b = r.bbox, nx = Math.ceil((b.x1 - b.x0) / C) + 1, ny = Math.ceil((b.y1 - b.y0) / C) + 1, P = (i, j) => [b.x0 + i * C, b.y0 + j * C], F = new Uint8Array(nx * ny), g = G - 60;
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const [x, y] = P(i, j); F[j * nx + i] = r._at(x, y) && r._at(x - g, y) && r._at(x + g, y) && r._at(x, y - g) && r._at(x, y + g) && !(x > s.x0 - G && x < s.x1 + G && y > s.y0 - G && y < s.y1 + G) ? 1 : 0; }
  const naer = (x, y, max) => { let q = -1, d0 = max; for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) if (F[j * nx + i]) { const [a, c] = P(i, j), d = Math.hypot(a - x, c - y); if (d < d0) { d0 = d; q = j * nx + i; } } return q; };
  const maal = [naer(k.fod.x, k.fod.y, 350)]; for (const w of m.walls) for (const o of w.openings || []) if (erDoer(o) || o.terrasse) { const [x, y, ux, uy] = paa(w, o.pos); for (const q of [-1, 1]) { const n = q * ((w.thickness || T) / 2 + 200); if (r._at(x - uy * n, y + ux * n)) { const l = q * ((w.thickness || T) / 2 + 450); maal.push(naer(x - uy * l, y + ux * l, 500)); } } }
  if (maal.some((q) => q < 0)) return false; const set = new Uint8Array(F.length), st = [maal[0]]; set[maal[0]] = 1; while (st.length) { const q = st.pop(), i = q % nx; for (const z of [i ? q - 1 : -1, i < nx - 1 ? q + 1 : -1, q - nx, q + nx]) if (z >= 0 && z < F.length && F[z] && !set[z]) { set[z] = 1; st.push(z); } } return maal.every((q) => set[q]);
}

/* ---------- 1. sal rundt om trappen. u = langs gangen, v = på tværs ---------- */
// Skemaer: hvor er gangen, og hvilke stykker er der til rum? Hvert stykke: { u0, u1, v0, v1, gv (væggen mod gangen), adgang: [[a, b]] }
function skemaer(H, S, s, paaLangs) {
  const ud = [], t2 = H.t / 2, dyb = 2350 + t2;
  if (!paaLangs) { // trappen kommer op vinkelret på gangen
    const top = s > 0 ? S.v1 : S.v0, fod = s > 0 ? S.v0 : S.v1, cA = top + s * 54; let cB = cA + s * GANG; const yder = s > 0 ? H.v1 : H.v0, inder = s > 0 ? H.v0 : H.v1, rest = (yder - cB) * s; if (rest < dyb) { if (rest > 900 || (yder - cA) * s < 950 + t2) return ud; cB = yder; }
    const doed = Math.abs(fod - inder) - t2; if (doed > 2200) return ud; const st = [], W = [["v", cA, H.u0, H.u1]], g = [H.u0, H.u1], band = s > 0 ? { v0: H.v0, v1: cA } : { v0: cA, v1: H.v1 };
    const vL = S.u0 - 54, vR = S.u1 + 54; for (const [a, b, k] of [[H.u0, vL, vL], [vR, H.u1, vR]]) { if (b - a > t2 + 60) W.push(["u", k, band.v0, band.v1]); if (b - a < t2 + 60) continue; st.push({ u0: a, u1: b, ...band, gv: cA, adgang: [g] }); }
    if (cB !== yder) { W.push(["v", cB, H.u0, H.u1]); st.push({ u0: H.u0, u1: H.u1, ...(s > 0 ? { v0: cB, v1: H.v1 } : { v0: H.v0, v1: cB }), gv: cB, adgang: [g] }); }
    ud.push({ W, st, hul: [{ v: cA, u: (S.u0 + S.u1) / 2, b: 840 }], gang: { u0: H.u0, u1: H.u1, v0: Math.min(cA, cB), v1: Math.max(cA, cB) }, trappe: { u: (S.u0 + S.u1) / 2, v: (S.v0 + S.v1) / 2 }, p: Math.max(0, doed - 1000) / 2500, ender: [] }); return ud;
  }
  for (const p of [1, -1]) { // trappen ligger langs gangen, bag en væg; gangen går forbi på siden p
    let a = p > 0 ? S.v0 - 54 : S.v1 + 54, bag = true; const ya = p > 0 ? H.v0 : H.v1, q = p > 0 ? S.v1 + 54 : S.v0 - 54, da = (a - ya) * p; if (da < dyb) { if (da > 700) continue; a = ya; bag = false; }
    let b = q + p * GANG, foran = true; const yb = p > 0 ? H.v1 : H.v0, db = (yb - b) * p; if (db < dyb) { if (db > 900 || (yb - q) * p < 950 + t2) continue; b = yb; foran = false; } if (!bag && !foran) continue;
    const top = s > 0 ? S.u1 : S.u0, fod = s > 0 ? S.u0 : S.u1, eT = s > 0 ? H.u1 : H.u0, eF = s > 0 ? H.u0 : H.u1, lT = Math.abs(eT - top) - t2, lF = Math.abs(eF - fod) - t2; if (lT < 950) continue;
    // Enderne af gangen kan blive til bad eller depot
    for (const kF of lF >= 1750 ? [true, false] : [false]) for (const kT of lT >= 2900 ? [true, false] : [false]) {
      const f = fod - s * 54, wF = kF ? f : eF, wT = kT ? eT - s * Math.max(1900 + t2, Math.abs(eT - top) - 2600) : eT, h = [Math.min(wF, wT), Math.max(wF, wT)], lo = Math.min(a, b), hi = Math.max(a, b), W = [["v", q, Math.min(fod, top), Math.max(fod, top)]], st = [], ender = [];
      if (lF > 60) W.push(["u", f, kF ? lo : Math.min(a, q), kF ? hi : Math.max(a, q)]); if (kT) W.push(["u", wT, lo, hi]); if (bag) W.push(["v", a, H.u0, H.u1]); if (foran) W.push(["v", b, H.u0, H.u1]);
      if (kF) ender.push({ u0: Math.min(eF, f), u1: Math.max(eF, f), v0: lo, v1: hi, gu: f, dv: (q + b) / 2 }); if (kT) ender.push({ u0: Math.min(eT, wT), u1: Math.max(eT, wT), v0: lo, v1: hi, gu: wT, dv: (q + b) / 2 });
      const bagA = []; if (s > 0) { if (!kF) bagA.push([H.u0, f]); bagA.push([top, h[1]]); } else { bagA.push([h[0], top]); if (!kF) bagA.push([f, H.u1]); }
      if (bag) st.push({ u0: H.u0, u1: H.u1, v0: Math.min(ya, a), v1: Math.max(ya, a), gv: a, adgang: bagA }); if (foran) st.push({ u0: H.u0, u1: H.u1, v0: Math.min(yb, b), v1: Math.max(yb, b), gv: b, adgang: [h] });
      ud.push({ W, st, hul: [], gang: { u0: h[0], u1: h[1], v0: Math.min(q, b), v1: Math.max(q, b) }, trappe: null, p: 0, ender, plads: { lo, hi, h } });
    }
  }
  return ud;
}

/** Del et stykke i n rum, så alle rum kan få en dør til gangen. bad = bredden af et bad i den ene ende (0 = intet). stor = det sidste rum er opholdsrum og får resten af pladsen. */
function del(st, n, bad, ende, t2, stor = false) {
  const L = st.u1 - st.u0, D = st.v1 - st.v0, fri = L - bad, w = n ? fri / n : 0; if (n ? w < MINB + (n === 1 ? t2 * 0.5 : 0) : fri > 60) return null;
  const vb = stor && n > 1 ? Math.max(MINB, Math.min(w, r10(13e6 / (D - t2)))) : w, vend = stor && ende === 1 && bad;   // opholdsrummet ligger længst væk fra badet
  const B2 = []; let x = st.u0; const add = (type, b) => { B2.push({ type, u0: x, u1: x + b, v0: st.v0, v1: st.v1, gv: st.gv }); x += b; }; if (bad && ende === 0) add("bad", bad); for (let i = 0; i < n; i++) { const o = stor && i === (vend ? 0 : n - 1), slut = i === n - 1 && !(bad && ende === 1); add(o ? "ophold" : "vaer", slut ? st.u1 - x : r10(o ? fri - vb * (n - 1) : vb)); } if (bad && ende === 1) add("bad", st.u1 - x);
  for (const r of B2) { let bedst = null; for (const [a, b] of st.adgang) { const p = Math.max(a, r.u0) + 80, q = Math.min(b, r.u1) - 80; if (q - p >= 900 && (!bedst || q - p > bedst[1] - bedst[0])) bedst = [p, q]; } if (!bedst) return null; r.doer = bedst; }
  return B2;
}

/** Bedste rumfordeling i et skema. oensker: { vaer (0 = Jarvis vælger), bad, kontor }. */
function fordel(K, H, onsk, vaadt) {
  const t2 = H.t / 2, net = (r) => ((r.u1 - r.u0 - T) * (r.v1 - r.v0 - t2 - 54)) / 1e6; let bedst = null; const n = K.st.length, maks = K.st.map((s) => Math.floor((s.u1 - s.u0) / MINB)), badB = 2100 + t2 - 54, vil = onsk.vaer + (onsk.kontor || 0);
  // Badet: i gangens ende eller i enden af et stykke
  const steder = [...K.ender.map((e, i) => ({ e: i })), ...K.st.flatMap((s, i) => [{ s: i, ende: 0 }, { s: i, ende: 1 }])], saet = onsk.bad > 1 ? steder.flatMap((a, i) => steder.slice(i + 1).filter((b) => a.s == null || a.s !== b.s).map((b) => [a, b])) : onsk.bad ? steder.map((a) => [a]) : [[]];
  const taeller = (i, acc, f) => { if (i === n) return f(acc); for (let q = 0; q <= maks[i]; q++) taeller(i + 1, [...acc, q], f); };
  for (const bade of saet) taeller(0, [], (antal) => {
    const sm = antal.reduce((a, b) => a + b, 0); if (!sm) return;
   for (let stor = -1; stor < n; stor++) { const vs = sm - (stor >= 0 ? 1 : 0); if (!vs || (vil ? vs !== vil : vs > 5) || (stor >= 0 && !antal[stor])) continue; proev(antal, stor, bade); } });
  function proev(antal, stor, bade) { const R = [];
    for (let i = 0; i < n; i++) { const b = bade.find((q) => q.s === i), d = del(K.st[i], antal[i], b ? Math.max(badB, antal[i] ? 0 : K.st[i].u1 - K.st[i].u0) : 0, b?.ende ?? 0, t2, stor === i); if (!d) return; R.push(...d); }
    for (const [i, e] of K.ender.entries()) R.push({ type: bade.some((q) => q.e === i) ? "bad" : "depot", ...e });
    let p = K.p, stoerst = Math.max(...R.filter((r) => r.type === "vaer").map(net)); for (const r of R) { const a = net(r), w = r.u1 - r.u0, d = r.v1 - r.v0; if (r.type === "ophold") { if (a < 14) return; p += 0.1 + Math.abs(Math.log(a / 24)) * 0.5 + Math.max(0, Math.max(w, d) / Math.min(w, d) - 1.9) * 0.5; } else if (r.type === "vaer") { if (a < 6.8) return; p += Math.abs(Math.log(a / (a === stoerst ? 14.5 : 12))) * 0.7 + Math.max(0, Math.max(w, d) / Math.min(w, d) - 1.7) * 0.5; } else if (r.type === "bad") { p += Math.max(0, a - 9) * 0.09 + Math.max(0, 4 - a) * 0.4; if (vaadt.length) p += Math.min(...vaadt.map((q) => Math.hypot(q[0] - (r.u0 + r.u1) / 2, q[1] - (r.v0 + r.v1) / 2))) * 0.00006; } else p += 0.12 + Math.max(0, a - 6) * 0.08; }
    p += (((K.gang.u1 - K.gang.u0) * (K.gang.v1 - K.gang.v0)) / ((H.u1 - H.u0) * (H.v1 - H.v0))) * 2.2; if (!vil) p += Math.max(0, antal.reduce((a, b) => a + b, 0) - 5) * 0.3; if (!bedst || p < bedst.p) bedst = { p, R };
  }
  return bedst;
}

/** Skemaet som vægge, døre, vinduer og navne på etagen (verdenskoordinater). null, hvis et værelse ikke kan få vindue. */
function byg(m, K, R, H, vend, harSove, lav, onsk) {
  const V = (u, v) => (vend ? [v, u] : [u, v]), I = K.W.map(([ret, k, a, b]) => { const [p, q] = ret === "v" ? [V(a, k), V(b, k)] : [V(k, a), V(k, b)]; return { x1: r10(p[0]), y1: r10(p[1]), x2: r10(q[0]), y2: r10(q[1]), thickness: T, type: "int", openings: [] }; }), ext = m.walls.filter((w) => w.type !== "int"), eO = ext.map(() => []);
  const seen = new Set(); for (const r of R) for (const k of [r.u0, r.u1]) { if (Math.abs(k - H.u0) < 5 || Math.abs(k - H.u1) < 5 || r.gu != null) continue; const id = `${Math.round(k / 20)}|${Math.round(r.v0 / 20)}`; if (seen.has(id) || K.W.some(([ret, q, a, b]) => ret === "u" && Math.abs(q - k) < 30 && a <= r.v0 + 30 && b >= r.v1 - 30)) continue; seen.add(id); const [p, q] = [V(k, r.v0), V(k, r.v1)]; I.push({ x1: r10(p[0]), y1: r10(p[1]), x2: r10(q[0]), y2: r10(q[1]), thickness: T, type: "int", openings: [] }); }
  const find = (ws, x, y, tol) => ws.findIndex((w) => { const L = Math.hypot(w.x2 - w.x1, w.y2 - w.y1), ux = (w.x2 - w.x1) / L, uy = (w.y2 - w.y1) / L, s = (x - w.x1) * ux + (y - w.y1) * uy; return s > 0 && s < L && Math.abs((x - w.x1) * uy - (y - w.y1) * ux) < tol; });
  const saet = (ws, L, x, y, o, tol = 40) => { const i = find(ws, x, y, tol); if (i < 0) return false; const w = ws[i], len = Math.hypot(w.x2 - w.x1, w.y2 - w.y1), pos = Math.round(Math.hypot(x - w.x1, y - w.y1)), l = L(i); const fri = tol === 60 ? 320 : 60; if (pos - o.width / 2 < fri || pos + o.width / 2 > len - fri || l.some((q) => Math.abs(q.pos - pos) < (q.width + o.width) / 2 + 120)) return false; l.push({ pos, ...o }); return true; }, iw = (i) => I[i].openings;
  const doer = (b, x = {}) => ({ width: b, height: 2100, sill: 0, type: "door", ...x }); for (const h of K.hul) if (!saet(I, iw, ...V(h.u, h.v), doer(h.b, { open: true }))) return null;
  // Vinduer: helst lige over stueplanets, ellers jævnt fordelt. Ikke mod garage eller udestue
  const under = ext.flatMap((w) => (w.openings || []).filter((o) => !erDoer(o) && (o.width || 0) >= 700).map((o) => paa(w, o.pos))), eL = (i) => (lav(ext[i]) ? [{ pos: 0, width: 1e9 }] : eO[i]);
  const rude = (r, o, maks) => { let n = 0; const kant = []; if (Math.abs(r.v0 - H.v0) < 5) kant.push(["v", H.v0]); if (Math.abs(r.v1 - H.v1) < 5) kant.push(["v", H.v1]); if (Math.abs(r.u0 - H.u0) < 5) kant.push(["u", H.u0]); if (Math.abs(r.u1 - H.u1) < 5) kant.push(["u", H.u1]);
    for (const [ret, k] of kant) { const [a, b] = ret === "v" ? [r.u0, r.u1] : [r.v0, r.v1], ind = (q) => q - o.width / 2 > a + (Math.abs(a - (ret === "v" ? H.u0 : H.v0)) < 5 ? H.t / 2 : 54) + 150 && q + o.width / 2 < b - (Math.abs(b - (ret === "v" ? H.u1 : H.v1)) < 5 ? H.t / 2 : 54) - 150, pkt = (q) => (ret === "v" ? V(q, k) : V(k, q)), felt = Math.max(1, Math.min(maks - n, Math.floor((b - a) / 1900)));
      const over = under.map(([x, y]) => (vend ? [y, x] : [x, y])).filter(([u, v]) => Math.abs((ret === "v" ? v : u) - k) < 60).map(([u, v]) => (ret === "v" ? u : v)).filter(ind); for (const q of [...over, ...Array.from({ length: felt }, (_, i) => a + ((b - a) * (i + 1)) / (felt + 1)), (a + b) / 2]) if (n < maks && ind(q) && saet(ext, eL, ...pkt(q), o, 60)) n++; if (n >= maks) break; }
    return n; };
  const net = (r) => ((r.u1 - r.u0) * (r.v1 - r.v0)) / 1e6, vaer = R.filter((r) => r.type === "vaer").sort((a, b) => net(b) - net(a)); for (const r of R) if (r.type === "ophold") r.navn = "Opholdsrum"; vaer.forEach((r, i) => (r.navn = !harSove && !i ? "Soveværelse" : i >= vaer.length - (onsk.kontor || 0) ? "Kontor" : "Værelse"));
  const labels = []; for (const r of R) { const navn = r.navn || (r.type === "bad" ? "Bad" : "Depot"), lys = r.type === "vaer" || r.type === "ophold", bd = lys ? 900 : 800; labels.push({ x: Math.round(V((r.u0 + r.u1) / 2, 0)[vend ? 1 : 0]), y: 0, ...Object.fromEntries([["x", 0], ["y", 1]].map(([k, i]) => [k, Math.round(V((r.u0 + r.u1) / 2, (r.v0 + r.v1) / 2)[i])])), text: navn });
    if (r.gu != null) { if (![0, 60, -60].some((q) => saet(I, iw, ...V(r.gu, r.dv + q), doer(800)))) return null; } else { const [a, b] = r.doer, h = bd / 2 + 40; if (![a + h, b - h, (a + b) / 2, a + (b - a) / 3, b - (b - a) / 3].some((u) => u - h >= a - 1 && u + h <= b + 1 && saet(I, iw, ...V(u, r.gv), doer(bd)))) return null; }
    if (lys) { const n = Math.max(1, Math.ceil((net(r) * 0.9 * 0.1) / 1.15)); if (!rude(r, { width: 1200, height: 1200, sill: 900, type: "window" }, n) && !rude(r, { width: 900, height: 1200, sill: 900, type: "window" }, n)) return null; } else rude(r, { width: 600, height: 600, sill: 1500, type: "window" }, 1); }
  const g = K.gang; labels.push({ ...Object.fromEntries([["x", 0], ["y", 1]].map(([k, i]) => [k, Math.round(V((g.u0 + g.u1) / 2, (g.v0 + g.v1) / 2)[i])])), text: "Gang" }); if (K.trappe) labels.push({ ...Object.fromEntries([["x", 0], ["y", 1]].map(([k, i]) => [k, Math.round(V(K.trappe.u, K.trappe.v)[i])])), text: "Trappe" });
  rude({ ...g, v0: g.v0 === H.v0 ? H.v0 : g.v0, v1: g.v1 }, { width: 600, height: 1200, sill: 900, type: "window" }, 1); for (const w of I) w.openings.sort((a, b) => a.pos - b.pos); return { ext: eO.map((l) => l.sort((a, b) => a.pos - b.pos)), walls: I, labels, items: [] };
}

/**
 * Læg en ny 1. sal på huset med egen plan og trappe. oensker = { vaer, bad, kontor }; 0 værelser = Jarvis vælger antallet.
 * → { m, note: [...] } eller { fejl: "hvorfor ikke" }. Den gamle model ændres ikke.
 */
export const nyEtage = (m, oensker = {}) => iSkabelon(m, (x) => nyEtageRaa(x, oensker));
function nyEtageRaa(m0, oensker = {}) {
  const onsk = { vaer: Math.max(0, Math.min(8, Math.round(+oensker.vaer || 0))), bad: oensker.bad == null ? 1 : Math.max(0, Math.min(2, Math.round(+oensker.bad))), kontor: Math.max(0, Math.min(2, Math.round(+oensker.kontor || 0))) }, note = [];
  if (m0.levels?.[1]?.walls) return { fejl: "Jeg kan kun lave planen til 1. sal, ikke til en etage mere" }; let m = { ...m0, floors: 1 };
  // Garagen er kun i ét plan
  const gar = (m.walls || []).filter((w) => w.gar === "ny"), F = m.walls.find((w) => w.gar === "faelles"); if (gar.length && F && !(m.roofParts || []).some((r) => r.gar)) { m = { ...m, roofParts: [...(m.roofParts || []), garRect(gar, F)] }; note.push("Garagen bliver i ét plan med fladt tag"); }
  let k0 = krop(m); if (!k0) { const v = medFloeje(m); if (v.fejl) return v; m = v.m; k0 = krop(m); }
  const fl = (m.roofParts || []).filter((q) => q.floej), dk = (v) => (Math.round(v / 100) / 10).toFixed(1).replace(".", ","); if (fl.length) note.push(`1. sal ligger over husets største del (${dk(k0.x1 - k0.x0 + k0.t)} × ${dk(k0.y1 - k0.y0 + k0.t)} m). ${fl.length === 1 ? "Fløjen bliver" : `De ${fl.length} fløje bliver`} i ét plan med eget tag`);
  const stige = (m.wallHeight || 2600) + 300, trin = stairSteps(stige), har = (m.items || []).find((t) => t.type === "trappe"), ax = annexRects(m), lav = (w) => ax.length > 0 && isAnnexWall(m, w, ax), rum = detectRooms(m), harSove = rum.some((r) => /sovev/i.test(r.name || "")); let steder = [], loeb = 0;
  if (har) { const b = itemBox({ w: B, d: 3000, ...har }); steder = [{ s: b, rot: ((har.rot || 0) % 360 + 360) % 360, p: 0, ramt: [], gammel: true }]; if (b.x0 < k0.x0 || b.x1 > k0.x1 || b.y0 < k0.y0 || b.y1 > k0.y1) return { fejl: "Trappen står i fløjen, og 1. sal ligger over husets største del. Flyt eller fjern trappen, så prøver jeg igen" }; }
  const proev = (st) => { const ud = [];
    for (const k of st) { const [dx, dy] = stairDir(k); for (const vend of [false, true]) { const H = vend ? { u0: k0.y0, u1: k0.y1, v0: k0.x0, v1: k0.x1, t: k0.t } : { u0: k0.x0, u1: k0.x1, v0: k0.y0, v1: k0.y1, t: k0.t }, S = vend ? { u0: k.s.y0, u1: k.s.y1, v0: k.s.x0, v1: k.s.x1 } : { u0: k.s.x0, u1: k.s.x1, v0: k.s.y0, v1: k.s.y1 }, du = vend ? dy : dx, dv = vend ? dx : dy, vaadt = rum.filter((r) => VAAD.test(r.name || "")).map((r) => (vend ? [r.y, r.x] : [r.x, r.y]));
      for (const K of skemaer(H, S, du || dv, !!du)) { const f = fordel(K, H, onsk, vaadt); if (f) ud.push({ p: f.p + k.p, k, K, R: f.R, H, vend }); } } }
    ud.sort((a, b) => a.p - b.p); const gang = new Map();
    for (const q of ud.slice(0, 250)) { if (!q.k.gammel) { if (!gang.has(q.k)) gang.set(q.k, friGang(m, q.k)); if (!gang.get(q.k)) continue; } const lv = byg(m, q.K, q.R.map((r) => ({ ...r })), q.H, q.vend, harSove, lav, onsk); if (!lv) continue;
      const s = q.k.s, trappe = har || { id: "trappe1", type: "trappe", x: Math.round((s.x0 + s.x1) / 2), y: Math.round((s.y0 + s.y1) / 2), w: B, d: loeb, rot: q.k.rot }, n = { ...m, floors: 2, items: [...(m.items || []).filter((t) => !q.k.ramt.includes(t)), ...(har ? [] : [trappe])], levels: { ...(m.levels || {}), 1: lv } }; const lv1 = levelView(n, 1); if (validateModel(lv1).errors.length || validateModel(n).errors.length) continue;
      const fundet = detectRooms(lv1); if (!lv.labels.every((l) => fundet.some((r) => r._at(l.x, l.y))) || fundet.filter((r) => r.area > 1.6 && r.name === "Rum").length) continue; return { m: n, q }; }
    return null; };
  let r = null; const vil = onsk.vaer; for (;;) { if (har) r = proev(steder); else for (const l of [3500, 3150]) { loeb = l; r = proev(trappesteder(m, l, k0)); if (r) break; } if (r || onsk.vaer + onsk.kontor <= 1) break; if (onsk.vaer > 1) onsk.vaer--; else onsk.kontor--; }
  if (!r) return { fejl: har ? "Trappen står et sted, hvor der ikke kan blive gang og værelser rundt om den på 1. sal. Flyt eller fjern den, så prøver jeg igen" : "Der er ikke et sted i stueplanet, hvor en trappe kan stå uden at spærre for døre eller gangplads, og hvor 1. sal samtidig går op" };
  if (vil && onsk.vaer < vil) note.push(`Der er kun plads til ${onsk.vaer} af de ${vil} værelser`); if (!har) note.push(`Trappen står i ${(r.q.k.navn || "stueplanet").toLowerCase()} (${trin} trin på ${String(Math.round(stige / trin) / 10).replace(".", ",")} cm)`); const fj = r.q.k.ramt.filter((t) => t.type !== "trappe"); if (fj.length) note.push(`${fj.length} ${fj.length === 1 ? "møbel" : "møbler"} er fjernet, hvor trappen står`);
  if (vil && r.q.R.some((x) => x.type === "ophold")) note.push("Der var også plads til et opholdsrum ovenpå"); return { m: r.m, note };
}

const BAERER = "Om fundament, vægge og dæk kan bære en etage mere, skal en ingeniør vurdere. En ny etage kræver byggetilladelse.";
/**
 * Skift antal etager. Den gamle plan af 1. sal og dens trappe gemmes, når huset sættes ned til ét plan, og kommer tilbage igen.
 * oensker = { vaer, bad, kontor, nyplan } → { m, tekst }.
 */
export const skiftEtager = (m, antal, oensker = {}) => iSkabelon(m, (x) => etagerRaa(x, antal, oensker));
function etagerRaa(m0, antal, oensker = {}) {
  if (oensker.vaer || oensker.kontor || oensker.bad != null) oensker = { ...oensker, nyplan: true };   // nye ønsker: læg planen igen
  const foer = Math.max(1, m0.floors || 1), n = Math.max(1, Math.min(3, Math.round(+antal || 1))); let m = { ...m0, floors: n }; const lv = m0.levels?.[1];
  if (n === 1) {
    if (lv?.walls) { const tr = (m0.items || []).filter((t) => t.type === "trappe"); m = { ...m, items: (m0.items || []).filter((t) => t.type !== "trappe"), levels: { ...m0.levels, 1: { ...lv, ...(tr.length ? { trappe: tr } : {}), ...(m0.roofParts?.some((r) => r.floej) ? { floeje: m0.roofParts.filter((r) => r.floej) } : {}) } } }; }
    if (m.roofParts?.some((r) => r.gar || r.floej)) { m = { ...m, roofParts: m.roofParts.filter((r) => !r.gar && !r.floej) }; if (!m.roofParts.length) delete m.roofParts; } return { m, tekst: foer > 1 ? "Huset er nu i ét plan. Planen af 1. sal er gemt, hvis du vil have den igen." : "Huset er allerede i ét plan." };
  }
  if (n === 2 && lv?.walls && !oensker.nyplan) { if (foer > 2) return { m, tekst: "Huset har nu 2 etager." }; if (foer === 2) return { m, tekst: "Huset har allerede 2 etager. Skriv “lav en ny plan til 1. sal”, hvis rummene ovenpå skal lægges om." };
    const g = (m.walls || []).filter((w) => w.gar === "ny"), F = m.walls.find((w) => w.gar === "faelles"), har = (m.items || []).some((t) => t.type === "trappe"), { trappe, floeje, ...rest } = lv; m = { ...m, levels: { ...m.levels, 1: rest }, items: [...(m.items || []), ...(har ? [] : trappe || [])] };
    if (g.length && F && !m.roofParts?.some((r) => r.gar)) m = { ...m, roofParts: [...(m.roofParts || []), garRect(g, F)] }; if (floeje?.length) m = { ...m, roofParts: [...(m.roofParts || []), ...floeje] }; if (krop({ ...m, floors: 1 })) return { m, tekst: "Huset har nu 2 etager igen med den plan, 1. sal havde før." }; m = { ...m0, floors: n }; }   // huset er ændret imens: læg planen igen
  if (n === 2) { const { 1: _, ...andre } = m0.levels || {}, uden = { ...m0, floors: 1, levels: andre, ...(oensker.nyplan ? { items: (m0.items || []).filter((t) => t.type !== "trappe") } : {}) }, r = nyEtageRaa(uden, oensker); if (r.m) return { m: r.m, ny: true, tekst: `${foer > 1 ? "1. sal har fået sin egen plan" : "Huset har fået en 1. sal"} med egne rum. ${r.note.join(". ")}. ${BAERER}` };
    if (foer === 2) return { fejl: `${r.fejl}.` }; return { m, tekst: `Huset har nu 2 etager, men 1. sal er kun en kopi af stueplanen uden trappe. ${r.fejl}. ${BAERER}` }; }
  return { m, tekst: foer === 3 ? "Huset har allerede 3 etager." : `Huset har nu 3 etager. Jarvis kan ikke lave planen til 2. sal endnu, så den er en kopi af stueplanen. ${BAERER}` };
}
