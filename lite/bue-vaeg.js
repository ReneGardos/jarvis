// Buede vægge: en bue bygges af korte, lige stykker med fælles mærke { bue: { id } }, så plan, tag, rum, facader og filer regner rigtigt på dem.
// Et vindue eller en dør får sit eget plane stykke, som når man murer det i virkeligheden. Pilhøjde (mm) = buens højde over korden, + er til venstre set fra a mod b.
import { wallGeom } from "./cad.js";

const r1 = (v) => Math.round(v * 10) / 10, kopi = (x) => JSON.parse(JSON.stringify(x)), uid = () => "b" + Math.random().toString(36).slice(2, 8);
/** Buens mål ud fra korden og pilhøjden → { c, r, a0, v (rad, med fortegn), l } eller null, når den er lige. */
export function bueMaal(a, b, pil) {
  const k = Math.hypot(b[0] - a[0], b[1] - a[1]); if (k < 1 || Math.abs(pil) < 1) return null; const p = Math.abs(pil), r = (k * k) / (8 * p) + p / 2, u = [(b[0] - a[0]) / k, (b[1] - a[1]) / k], n = [-u[1] * Math.sign(pil), u[0] * Math.sign(pil)], c = [(a[0] + b[0]) / 2 + n[0] * (p - r), (a[1] + b[1]) / 2 + n[1] * (p - r)], v = 4 * Math.atan((2 * p) / k) * (pil > 0 ? -1 : 1);
  return { c, r, a0: Math.atan2(a[1] - c[1], a[0] - c[0]), v, l: r * Math.abs(v), k };
}
/** Pilhøjden for en bue gennem tre punkter (p ligger på buen). */
export function pilGennem(a, b, p) { const k = Math.hypot(b[0] - a[0], b[1] - a[1]); if (k < 1) return 0; const u = [(b[0] - a[0]) / k, (b[1] - a[1]) / k], x = (p[0] - a[0]) * u[0] + (p[1] - a[1]) * u[1], y = -(p[0] - a[0]) * u[1] + (p[1] - a[1]) * u[0]; if (Math.abs(y) < 1) return 0; const e = (x * x + y * y - k * x) / (2 * y), r = Math.hypot(k / 2, e); return y > 0 ? e + r : e - r; }
/** Del buen op: hver åbning får et plant stykke, resten deles pr. højst 9°. åbninger: [{ t: 0–1 langs buen, width }]. → [{ t0, t1, i }] */
function stykker(B, ops, tyk, ekstra = []) {   // ekstra: vinduer på andre etager, der også skal have et plant stykke
  const hel = B.l, f = (o, i) => { const h = (o.width / 2 + Math.min(150, tyk / 2)) / hel; return { a: o.t - h, b: o.t + h, i }; }, L = ops.map(f); for (const q of ekstra.map((o) => f(o, -1))) if (q.a >= 0 && q.b <= 1 && !L.some((z) => q.a < z.b && q.b > z.a)) L.push(q); L.sort((x, y) => x.a - y.a); const ud = [], fyld = (a, b) => { if (b - a < 0.002) return; const n = Math.max(1, Math.ceil(((b - a) * Math.abs(B.v)) / (Math.PI / 20))); for (let k = 0; k < n; k++) ud.push({ t0: a + ((b - a) * k) / n, t1: a + ((b - a) * (k + 1)) / n, i: -1 }); };
  let nu = 0; for (const q of L) { const a = Math.max(nu, q.a), b = Math.min(1, q.b); if (q.a < nu - 1e-6 || q.b > 1 + 1e-6) { ud.push(null); continue; } fyld(nu, a); ud.push({ t0: a, t1: b, i: q.i }); nu = b; } fyld(nu, 1); return ud;
}
const punkt = (B, t) => { const v = B.a0 + B.v * t; return [r1(B.c[0] + B.r * Math.cos(v)), r1(B.c[1] + B.r * Math.sin(v))]; };
/** Vægstykkerne i en bue. w: skabelon (type, tykkelse …). → { walls, tabt } */
export function bueVaegge(w, a, b, pil, ops = [], id = uid(), ekstra = []) {
  const B = bueMaal(a, b, pil), t = w.thickness || 300; if (!B) throw new Error("Buen er næsten lige. Skriv en større pilhøjde."); if (Math.abs(B.v) > Math.PI * 1.7) throw new Error("Buen er for stor – den bider sig selv i halen."); if (B.r < t / 2 + 400) throw new Error("Buen er for skarp. Radius skal være mindst 0,4 m på indersiden.");
  const S = stykker(B, ops, t, ekstra), P = S.filter(Boolean); const q = P.map((s) => ({ s, a: s.t0 === 0 ? a : punkt(B, s.t0), b: s.t1 >= 1 - 1e-9 ? b : punkt(B, s.t1) })); const { openings: _o, bue: _b, ...rest } = w; void _o; void _b;
  return { walls: q.map(({ s, a: p, b: z }) => { const l = Math.hypot(z[0] - p[0], z[1] - p[1]), o = s.i >= 0 ? ops[s.i] : null, { t: _t, ...rent } = o || {}; void _t; return { ...rest, x1: p[0], y1: p[1], x2: z[0], y2: z[1], bue: { id }, openings: o ? [{ ...rent, pos: r1(l / 2) }] : [] }; }), tabt: S.length - P.length, id, B };
}
/** Skift væg i ud med nye vægge – også vinduerne på de øvre etager. paaNy(åbninger) → en liste åbninger pr. ny væg. */
export function erstat(m, i, nye, paaNy) {
  const n = kopi(m), w = n.walls[i], x = n.walls.slice(0, i).filter((q) => q.type !== "int").length; n.walls.splice(i, 1, ...nye.map(kopi));
  if (w.type !== "int") for (const lv of Object.values(n.levels || {})) if (lv?.ext) { while (lv.ext.length < x) lv.ext.push([]); const o = paaNy(lv.ext[x] || []); lv.ext.splice(x, 1, ...o); } delete n.roofParts; return n;
}

/** Væggene i en bue i rækkefølge, med ender, pilhøjde og åbninger langs buen – fundet fra tegningen, så den også passer, når noget er flyttet. */
export function bueGruppe(m, id) {
  const W = (m?.walls || []).map((w, i) => ({ w, i })).filter((q) => q.w.bue?.id === id); if (!W.length) return null; const n = W.length, a = [W[0].w.x1, W[0].w.y1], b = [W[n - 1].w.x2, W[n - 1].w.y2];
  let pil = 0; for (const { w } of W) for (const p of [[w.x1, w.y1], [w.x2, w.y2]]) { const k = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, y = (-(p[0] - a[0]) * (b[1] - a[1]) + (p[1] - a[1]) * (b[0] - a[0])) / k; if (Math.abs(y) > Math.abs(pil)) pil = y; } const midt = W.flatMap(({ w }) => [[w.x1, w.y1], [w.x2, w.y2]]).map((p) => ({ p, d: Math.abs(Math.hypot(p[0] - a[0], p[1] - a[1]) - Math.hypot(p[0] - b[0], p[1] - b[1])) })).sort((x, y) => x.d - y.d)[0].p; const g = n > 1 ? pilGennem(a, b, midt) : 0; if (g) pil = g;
  const B = bueMaal(a, b, pil), t = (p) => { if (!B) return 0; let v = Math.atan2(p[1] - B.c[1], p[0] - B.c[0]) - B.a0; while (B.v > 0 && v < -0.2) v += 2 * Math.PI; while (B.v < 0 && v > 0.2) v -= 2 * Math.PI; return v / B.v; };
  const paa = (ops, w) => ops.map((o) => { const g2 = wallGeom(w); return { ...o, t: t([w.x1 + g2.ux * o.pos, w.y1 + g2.uy * o.pos]) }; }); return { id, i: W[0].i, antal: n, W, a, b, pil: Math.round(pil), B, sammen: W.every((q, k) => q.i === W[0].i + k), ops: W.flatMap(({ w }) => paa(w.openings || [], w)), paa };
}
/** Vægge, der støder til midt på den gamle væg, forlænges eller afkortes i deres egen retning, så de rammer den nye. Gælder alle etager. */
function foelgMed(n, gamle, nye) {
  const naer = (p, W) => W.some((w) => { const g = wallGeom(w), s = (p[0] - w.x1) * g.ux + (p[1] - w.y1) * g.uy; return s > -20 && s < g.len + 20 && Math.abs((p[0] - w.x1) * g.nx + (p[1] - w.y1) * g.ny) < (w.thickness || 300) / 2 + 120; }), ender = [[gamle[0].x1, gamle[0].y1], [gamle[gamle.length - 1].x2, gamle[gamle.length - 1].y2]];
  const ret = (q) => { if (q.type !== "int" || q.bue || nye.includes(q)) return; const g = wallGeom(q); let flyt = 0; for (const e of [1, 2]) { const p = [q["x" + e], q["y" + e]]; if (!naer(p, gamle) || ender.some((z) => Math.hypot(z[0] - p[0], z[1] - p[1]) < 250)) continue; let best = null; for (const w of nye) { const h = wallGeom(w), c = g.ux * h.uy - g.uy * h.ux; if (Math.abs(c) < 0.1) continue; const dx = w.x1 - p[0], dy = w.y1 - p[1], t = (dx * h.uy - dy * h.ux) / c, s = (dx * g.uy - dy * g.ux) / c; if (s > -5 && s < h.len + 5 && (best === null || Math.abs(t) < Math.abs(best))) best = t; } if (best === null || (e === 1 ? g.len - best : g.len + best) < 300) continue; if (e === 1) flyt = best; q["x" + e] = r1(p[0] + g.ux * best); q["y" + e] = r1(p[1] + g.uy * best); } if (flyt) q.openings = (q.openings || []).map((o) => ({ ...o, pos: r1(o.pos - flyt) })); };
  (n.walls || []).forEach(ret); for (const lv of Object.values(n.levels || {})) (lv?.walls || []).forEach(ret); return n;
}
/** Vinduerne i væg i på de øvre etager. */
const oevre = (m, i, til) => { const x = m.walls.slice(0, i).filter((q) => q.type !== "int").length; return m.walls[i].type === "int" ? [] : Object.values(m.levels || {}).flatMap((l) => til(l?.ext?.[x] || [])); };
/** Gør en lige væg buet. pil > 0 buler udad på en ydervæg. */
export function goerBuet(m, i, pil, udad = 1) {
  const w = m.walls?.[i]; if (!w) throw new Error("Væggen findes ikke."); if (w.bue) return retBue(m, w.bue.id, pil * udad); if (m.annex) throw new Error("Buede vægge kan ikke bruges på et hus med tilbygning endnu."); const g = wallGeom(w), til = (ops) => ops.map((o) => ({ ...o, t: o.pos / g.len })), R = bueVaegge(w, [w.x1, w.y1], [w.x2, w.y2], pil * udad, til(w.openings || []), undefined, oevre(m, i, til));
  return { m: foelgMed(erstat(m, i, R.walls, (ops) => fordelt(R, til(ops))), [w], R.walls), id: R.id, tabt: R.tabt, B: R.B };
}
/** Åbninger fra en øvre etage lagt på de stykker, der findes. Er der ikke plads, bliver de smallere eller udeladt. */
function fordelt(R, ops) { const ud = R.walls.map(() => []); for (const { t, ...o } of ops) { const B = R.B, p = punkt(B, t); let best = 0, d = Infinity; R.walls.forEach((w, k) => { const e = Math.hypot((w.x1 + w.x2) / 2 - p[0], (w.y1 + w.y2) / 2 - p[1]); if (e < d) { d = e; best = k; } }); const w = R.walls[best], l = Math.hypot(w.x2 - w.x1, w.y2 - w.y1), br = Math.min(o.width, Math.floor((l - 100) / 10) * 10); if (br >= 400 && !ud[best].length) ud[best].push({ ...o, width: br, pos: r1(l / 2) }); } return ud; }
/** Ret en bue: ny pilhøjde (0 = lige). Vinduerne bliver, hvor de er langs buen. */
export function retBue(m, id, pil) {
  const G = bueGruppe(m, id); if (!G) throw new Error("Buen findes ikke længere."); if (!G.sammen) throw new Error("Buens stykker er blandet med andre vægge – slet den, og tegn den igen."); const w0 = G.W[0].w, x = m.walls.slice(0, G.i).filter((q) => q.type !== "int").length; let nye, paa, tabt = 0;
  if (Math.abs(pil) < 5) { const l = Math.hypot(G.b[0] - G.a[0], G.b[1] - G.a[1]), { bue: _b, openings: _o, ...rest } = w0; void _b; void _o; const lig = (ops) => { const ud = []; let slut = 0; for (const { t, ...o } of [...ops].sort((p, q) => p.t - q.t)) { const pos = r1(t * l); if (pos - o.width / 2 < slut || pos + o.width / 2 > l) { tabt++; continue; } ud.push({ ...o, pos }); slut = pos + o.width / 2; } return ud; }; nye = [{ ...rest, x1: G.a[0], y1: G.a[1], x2: G.b[0], y2: G.b[1], openings: lig(G.ops) }]; paa = (ops) => [lig(ops)]; }
  else { const R = bueVaegge(w0, G.a, G.b, pil, G.ops, id, w0.type === "int" ? [] : Object.values(m.levels || {}).flatMap((lv) => G.W.flatMap(({ w }, k) => G.paa(lv?.ext?.[x + k] || [], w)))); nye = R.walls; tabt = R.tabt; paa = (ops) => fordelt(R, ops); }
  const n = kopi(m); n.walls.splice(G.i, G.antal, ...nye); if (w0.type !== "int") for (const lv of Object.values(n.levels || {})) if (lv?.ext?.length > x) { const ops = G.W.flatMap(({ w }, k) => G.paa(lv.ext[x + k] || [], w)); lv.ext.splice(x, G.antal, ...paa(ops)); } delete n.roofParts; return { m: foelgMed(n, G.W.map((q) => q.w), nye), id, tabt };
}
/** Tegn en ny buet væg fra a til b gennem p. */
export function tegnBue(m, a, b, p, w) { const R = bueVaegge(w, a, b, pilGennem(a, b, p)), n = kopi(m); (n.walls ||= []).push(...R.walls); return { m: n, id: R.id }; }
/** Slet hele buen. */
export function sletBue(m, id) { const G = bueGruppe(m, id); if (!G) return m; const n = kopi(m), x = n.walls.slice(0, G.i).filter((q) => q.type !== "int").length; n.walls = n.walls.filter((w) => w.bue?.id !== id); if (G.W[0].w.type !== "int") for (const lv of Object.values(n.levels || {})) lv?.ext?.splice(x, G.antal); return n; }

/** Sæt et vindue midt i buen – eller det nærmeste sted, hvor der er plads. */
export function vindueIBue(m, id, bredde = 1200, o = {}) {
  const G = bueGruppe(m, id); if (!G?.B) throw new Error("Buen findes ikke længere."); const h = m.wallHeight || 2500, ny = { type: "window", width: bredde, height: Math.min(1300, h - 1100), sill: 800, ...o }, halv = (b) => (b / 2 + 150) / G.B.l; if (halv(bredde) * 2 > 1) throw new Error("Vinduet er bredere end buen.");
  for (let d = 0; d <= 0.5; d += 0.02) for (const t of [0.5 + d, 0.5 - d]) { if (t - halv(bredde) < 0 || t + halv(bredde) > 1 || G.ops.some((q) => Math.abs(q.t - t) < halv(bredde) + halv(q.width))) continue; const w0 = G.W[0].w, R = bueVaegge(w0, G.a, G.b, G.pil, [...G.ops, { ...ny, t }], id), x = m.walls.slice(0, G.i).filter((q) => q.type !== "int").length, n = kopi(m); if (!G.sammen) throw new Error("Buens stykker er blandet med andre vægge."); n.walls.splice(G.i, G.antal, ...R.walls); if (w0.type !== "int") for (const lv of Object.values(n.levels || {})) if (lv?.ext?.length > x) lv.ext.splice(x, G.antal, ...fordelt(R, G.W.flatMap(({ w }, k) => G.paa(lv.ext[x + k] || [], w)))); return n; }
  throw new Error("Der er ikke plads til flere vinduer i buen.");
}

/** Radius og længde skrevet ved hver bue: [{ x, y, rot, t }]. */
export function bueTekster(m, afstand = 500) {
  const ud = []; for (const id of new Set((m?.walls || []).map((w) => w.bue?.id).filter(Boolean))) { const G = bueGruppe(m, id); if (!G?.B) continue; const B = G.B, v = B.a0 + B.v / 2, t = (G.W[0].w.thickness || 300) / 2, R = B.r + t + afstand; let rot = (v * 180) / Math.PI - 90; while (rot > 90) rot -= 180; while (rot <= -90) rot += 180; const d = (q) => (q / 1000).toLocaleString("da-DK", { minimumFractionDigits: 2, maximumFractionDigits: 2 }); ud.push({ x: r1(B.c[0] + R * Math.cos(v)), y: r1(B.c[1] + R * Math.sin(v)), rot, t: `R ${d(B.r)} m · bue ${d(B.l)} m` }); }
  return ud;
}
