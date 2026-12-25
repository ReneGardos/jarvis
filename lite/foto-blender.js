// Fotorealistiske billeder: huset pakkes med materialer, møbler, lys og kameraer i ét Python-script, som Blender (gratis) kører på en Mac eller pc.
// Alt kommer fra den samme model som tegningerne, så billedet har husets rigtige mål. Selve billedet regnes af Blenders strålemotor, Cycles.
import { floorsOf, plateSolids, stacked, wallBoxes, wallGeom, DECK } from "./cad.js";
import { outwardSign } from "./cad-build.js";
import { detectRooms } from "./cad-plan.js";
import { CATALOG } from "./cad-items.js";
import { coverOf, designOf, DOORS, facadeOf, FRAME_COLORS } from "./design.js";
import { finishOf, GULVE, numbered, palOf, wallSkins } from "./finishes.js";
import { bede, DETALJE_MAT, gardiner, murstik, tagdetaljer, udelampe } from "./foto-detaljer.js";
import { grundTing, skjult, trapper } from "./foto-grund.js";
import { cut, deckPlates, itemsOn, levelView, stairHoles } from "./levels.js";

/** Billederne, man kan vælge. lys: dag | aften. */
export const BILLEDER = {
  gade: { navn: "Indgangen, i øjenhøjde", lys: "dag" }, have: { navn: "Haven, i øjenhøjde", lys: "dag" }, luft: { navn: "Set fra luften", lys: "dag" },
  aften: { navn: "Haven om aftenen", lys: "aften" }, stue: { navn: "Stuen", lys: "dag", rum: [/^stue|opholds/i, /alrum|stue/i] }, koekken: { navn: "Køkkenet", lys: "dag", rum: [/køkken/i, /alrum/i] }, sovevaer: { navn: "Soveværelset", lys: "dag", rum: [/sove/i, /værelse/i] }, bad: { navn: "Badeværelset", lys: "dag", rum: [/^bad/i] },
};
export const KVALITET = { hurtig: { navn: "Hurtig prøve", w: 1280, h: 720, prik: 64 }, god: { navn: "God", w: 1920, h: 1080, prik: 256 }, bedst: { navn: "Bedst (4K)", w: 3840, h: 2160, prik: 512 } };
export const VEJR = { klart: "Klart", sky: "Overskyet", regn: "Regn", sne: "Sne" };
const ASPEKT = 16 / 9, SENSOR = 36, hx = (n) => (typeof n === "string" ? n : "#" + (n >>> 0).toString(16).padStart(6, "0").slice(-6)), r4 = (v) => Math.round(v * 1e4) / 1e4;
const BOX = [[0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]];
const box = (x0, y0, z0, x1, y1, z1) => ({ pts: [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], faces: BOX });
const bar = (a, b, t, z0, z1, off = 0) => { const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = -(b[1] - a[1]) / L, ny = (b[0] - a[0]) / L, p = (q, k, z) => [q[0] + nx * k, q[1] + ny * k, z], h = t / 2; return { pts: [p(a, off - h, z0), p(b, off - h, z0), p(b, off + h, z0), p(a, off + h, z0), p(a, off - h, z1), p(b, off - h, z1), p(b, off + h, z1), p(a, off + h, z1)], faces: BOX }; };

/** Scenen i meter: { dele: [{ mat, v, f }], mat: { navn: {...} }, lamper, kameraer, hus, baelte }. */
export async function fotoScene(m0, { billeder = ["gade", "have", "aften", "stue"], vejr = "klart", egen = null } = {}) {
  if (!m0?.walls?.length) throw new Error("Der er ingen tegning endnu – tegn eller beskriv et hus først");
  const m = stacked(m0), H = m0.wallHeight || 2600, D = designOf(m0), F = facadeOf(m0), C = coverOf(m0), ramme = FRAME_COLORS[D.window.color]?.color || "#f4f4f2", G = {}, mat = {}, lamper = [], portaler = [];
  const M = (navn, o) => { mat[navn] ??= o; return navn; }, add = (navn, s) => { const g = (G[navn] ||= { mat: navn, v: [], f: [] }), n = g.v.length / 3; for (const p of s.pts) g.v.push(r4(p[0] / 1000), r4(p[1] / 1000), r4(p[2] / 1000)); for (const f of s.faces) g.f.push(f.map((i) => i + n)); };
  const fac = M("facade", { art: F.pattern, farve: F.color, fuge: F.joint || F.line }), tag = M("tag", { art: C.pattern, farve: C.color }), hvid = M("maling_hvid", { art: "maling", farve: "#f4f2ed" }), kar = M("karm", { art: "lak", farve: ramme }), stern = M("stern", { art: "lak", farve: /Træ/.test(F.group) ? F.color : m0.roof?.type !== "flat" && /^(?:sort|antracit)$/.test(D.window.color) ? ramme : "#e2ded5" }), glas = M("glas", { art: "glas" }), sok = M("sokkel", { art: "beton", farve: "#8f8f8b" }), doer = M("doer", { art: "lak", farve: "#3a3f42" }), port = M("port", { art: "port", farve: "#4a4d50" });
  const ext = (m.walls || []).filter((w) => w.type !== "int" || w.facade), int = (m.walls || []).filter((w) => w.type === "int" && !w.facade);
  // Fortsætter en anden ydervæg i samme linje? Så må væggen ikke forlænges ind over den (flader oven i hinanden bliver sorte i Blender)
  const lige = (w, x, y) => ext.some((o) => o !== w && (o.z0 || 0) === (w.z0 || 0) && (Math.hypot(o.x1 - x, o.y1 - y) < 5 || Math.hypot(o.x2 - x, o.y2 - y) < 5) && Math.abs(wallGeom(o).ux * wallGeom(w).ux + wallGeom(o).uy * wallGeom(w).uy) > 0.99);
  // Ydervæggen har to sider: facaden ude (til vinduets inderside) og malet væg inde
  const TU = (t) => Math.min(t * 0.6, 143), lag = (ude) => ext.map((w) => { const g = wallGeom(w), sg = outwardSign(w, m), t = w.thickness || 300, th = ude ? TU(t) : t - TU(t), k = sg * (ude ? t / 2 - th / 2 : -t / 2 + th / 2), ind = !ude && w.facade ? -TU(t) - 20 : 0, e0 = ude && !w.facade && !lige(w, w.x1, w.y1) ? t / 2 - 1 : ind, e1 = ude && !w.facade && !lige(w, w.x2, w.y2) ? t / 2 - 1 : ind; return { ...w, thickness: th, x1: w.x1 + g.nx * k - g.ux * e0, y1: w.y1 + g.ny * k - g.uy * e0, x2: w.x2 + g.nx * k + g.ux * e1, y2: w.y2 + g.ny * k + g.uy * e1, openings: (w.openings || []).map((o) => ({ ...o, pos: o.pos + e0 })) }; });
  for (const b of wallBoxes({ ...m, walls: lag(true) })) add(fac, { pts: b.corners, faces: BOX }); for (const b of wallBoxes({ ...m, walls: lag(false) })) add(hvid, { pts: b.corners, faces: BOX }); for (const b of wallBoxes({ ...m, walls: int })) add(hvid, { pts: b.corners, faces: BOX });
  // Fladt tag ligger på en rem: luk stykket mellem murkronen og taget med facade
  if (m.build && m0.roof?.type === "flat") { const top = m.wallHeight || H; for (const w of ext) { const g = wallGeom(w), t = w.thickness || 300, z1 = (w.z0 || 0) + (w.height || top); if (z1 > top - 5 && !w.naht) add(fac, bar([w.x1 - g.ux * (t / 2 - 2), w.y1 - g.uy * (t / 2 - 2)], [w.x2 + g.ux * (t / 2 - 2), w.y2 + g.uy * (t / 2 - 2)], 100, z1 + 0.5, z1 + 99, outwardSign(w, m) * (t / 2 - 51))); } }
  for (const w of ext) {
    const g = wallGeom(w), z = w.z0 || 0, t = w.thickness || 300, ud = outwardSign(w, m), off = ud * (t / 2 - TU(t) + 8), P = (u) => [w.x1 + g.ux * u, w.y1 + g.uy * u]; if (!z) add(sok, bar(P(lige(w, w.x1, w.y1) ? 0 : 27 - t / 2), P(g.len + (lige(w, w.x2, w.y2) ? 0 : t / 2 - 27)), t - 50, -600, -1));
    for (const o of w.openings || []) {
      if (o.open) continue; const a = o.pos - o.width / 2, b = o.pos + o.width / 2, s = (o.sill || 0) + z, top = s + o.height, ds = DOORS[o.style || D.door] || DOORS.glas, d = o.type === "door", gl = !d || (ds.glass || 0) >= 0.5, f = 65, gar = o.style === "garage";
      for (const [p, q, z0, z1] of [[a, b, s, s + (d ? 25 : f)], [a, b, top - f, top], [a, a + f, s + (d ? 25 : f), top - f], [b - f, b, s + (d ? 25 : f), top - f]]) add(kar, bar(P(p), P(q), 95, z0, z1, off));
      if (gar) add(port, bar(P(a + f), P(b - f), 45, s + 20, top - f, off)); else if (!gl) { add(doer, bar(P(a + f), P(b - f), 50, s + 25, top - f, off)); add(M("staal", { art: "metal", farve: "#c3c8cc" }), bar(P(b - f - 130), P(b - f - 100), 40, s + 950, s + 1250, off + ud * 50)); }
      else { { const q = bar(P(a + f), P(b - f), 0, s + (d ? 25 : f), top - f, off).pts; add(glas, { pts: [q[0], q[1], q[5], q[4]], faces: [[0, 1, 2, 3]] }); const u = [0, 1, 2].map((i) => r4((q[1][i] - q[0][i]) / 1000)), v = [0, 0, r4((q[4][2] - q[0][2]) / 1000)]; if ((u[1] * v[2]) * g.nx * ud + (-u[0] * v[2]) * g.ny * ud > 0) for (let i = 0; i < 3; i++) u[i] = -u[i]; portaler.push({ o: [0, 1, 2].map((i) => r4((q[0][i] + q[1][i]) / 2000 + (i === 2 ? v[2] / 2 : 0))), u, v }); }   // én rude: refleksen beregnes for hele glasset
      if (o.width > 1100) { const n = Math.max(1, Math.round(o.width / 1000) - 1); for (let i = 1; i <= n; i++) { const u = a + ((b - a) * i) / (n + 1); add(kar, bar(P(u - 45), P(u + 45), 85, s + (d ? 25 : f), top - f, off)); } } }
      if (!d) add(M("bund", { art: "metal", farve: "#8a8f93" }), bar(P(a + 1), P(b - 1), 90, s - 6, s + 12, ud * (t / 2 - 5)));
    }
  }
  // Tag: oversiden er tagdækning, undersiden og kanterne er malet træ
  // Delene rykkes under 1 mm fra hinanden, så ingen flader ligger præcis oven i hinanden
  for (const [nr, s0] of plateSolids(m).entries()) { const s = { ...s0, pts: s0.pts.map((p) => [p[0] + nr * 0.13, p[1] + nr * 0.17, p[2] + nr * 0.11]) }; if (s.kind === "gable") { add(fac, s); continue; } if (s.kind !== "roof") continue; const mid = s.pts.reduce((q, p) => q.map((v, i) => v + p[i] / s.pts.length), [0, 0, 0]);
    for (const f of s.faces) { let nz = 0, cz = 0; f.forEach((i, k) => { const p = s.pts[i], q = s.pts[f[(k + 1) % f.length]]; nz += (p[0] - q[0]) * (p[1] + q[1]); cz += p[2] / f.length; }); add(Math.abs(nz) > 1e4 && cz > mid[2] ? tag : stern, { pts: f.map((i) => s.pts[i]), faces: [f.map((_, i) => i)] }); } }
  // Rum: gulv, loft, vægoverflader og en lampe pr. rum – på hver etage
  const rum = [], n = floorsOf(m0), step = H + DECK;
  for (let k = 0; k < n; k++) {
    const mv = k ? levelView(m0, k) : m0, z = k * step; let R = []; try { R = numbered(detectRooms(mv, 100)); } catch {}
    for (const r of R) {
      const fi = finishOf(m0, r.name), garage = /garage|carport/i.test(r.name), g = garage ? GULVE.beton : k ? GULVE.eg : fi.G, gm = M(`gulv_${g.navn}`, { art: "g_" + g.art, farve: hx(g.farve), farve2: g.farve2 ? hx(g.farve2) : undefined, fuge: g.fuge ? hx(g.fuge) : undefined, b: (g.b || 0) / 1000, l: (g.l || 0) / 1000, forbandt: !!g.forbandt }), Q = r.rects?.length ? r.rects : [r.bbox];
      // Gulv og loft får hul, hvor trappen kommer op
      const hul = (kk) => (kk > 0 && kk < n ? stairHoles(m0, kk) : []), e = 60, R4 = (hs) => hs.reduce((l, h) => l.flatMap((q) => cut(q, h)), Q.map((q) => ({ x0: q.x0 - e, y0: q.y0 - e, x1: q.x1 + e, y1: q.y1 + e })));
      for (const q of R4(hul(k))) add(gm, box(q.x0, q.y0, z - 40, q.x1, q.y1, z)); for (const q of R4(hul(k + 1))) add(M("loft", { art: "maling", farve: "#f8f7f3" }), box(q.x0, q.y0, z + H - 2, q.x1, q.y1, z + H + 30));
      if (!k && !garage) { const V = fi.V, vm = M(`vaeg_${V.navn}`, { art: "v_" + V.art, farve: hx(V.farve), fuge: V.fuge ? hx(V.fuge) : undefined, b: (V.b || 0) / 1000, l: (V.h || 0) / 1000, forbandt: !!V.forbandt, blank: !!V.blank }); let S = []; try { S = wallSkins(mv, r, H); } catch {} for (const s of S) { const v = s.side === "e" || s.side === "w", d = s.side === "n" || s.side === "e" ? 5 : -5; add(vm, v ? box(Math.min(s.fast, s.fast + d), s.a, s.z0, Math.max(s.fast, s.fast + d), s.b, s.z1 - 3) : box(s.a, Math.min(s.fast, s.fast + d), s.z0, s.b, Math.max(s.fast, s.fast + d), s.z1 - 3)); } }
      const q = [...Q].sort((a, b) => (b.x1 - b.x0) * (b.y1 - b.y0) - (a.x1 - a.x0) * (a.y1 - a.y0))[0]; lamper.push({ x: r4((q.x0 + q.x1) / 2000), y: r4((q.y0 + q.y1) / 2000), z: r4((z + H - 60) / 1000), w: r4(Math.max(0.4, (q.x1 - q.x0) / 2200)), d: r4(Math.max(0.4, (q.y1 - q.y0) / 2200)), areal: r4(r.area) }); rum.push({ ...r, k, z, q });
    }
  }
  for (const d of deckPlates(m0)) for (const r of d.rects) add(hvid, box(r.x0, r.y0, d.z0 + 35, r.x1, r.y1, d.z1 - 45));
  // Møbler: de samme former som i 3D-visningen
  const [THREE, P3] = await Promise.all([import("./vendor/three.module.min.js"), import("./cad-3d-parts.js")]), pal = palOf(m0), mm = (hex, o = {}) => ({ hex: hx(hex), o });
  for (let k = 0; k < n; k++) for (const it of itemsOn(m0, k)) {
    const c = CATALOG[it.type]; if (!c || it.type === "trappe") continue; const q = (it.rot || 0) % 180 === 90; void q; let g; try { g = P3.furniture(THREE, { ...it, w: it.w || c.w, d: it.d || c.d }, { ...c, h: c.h || 800 }, mm, pal); } catch { continue; } g.position.set(it.x, k * step + 8, -it.y); g.rotation.y = ((it.rot || 0) * Math.PI) / 180; g.children.forEach((o, i) => o.scale.multiplyScalar(1 - (i % 9) * 0.0012)); g.updateMatrixWorld(true);
    g.traverse((o) => { if (!o.isMesh) return; const X = o.material || {}, e = X.o || {}, lyser = e.emissive != null, navn = M(`m_${X.hex}_${e.roughness ?? 0.8}_${e.metalness ?? 0}_${e.opacity ?? 1}${lyser ? "_l" : ""}`, { art: lyser ? "skaerm" : e.transparent ? "glas" : (e.metalness || 0) > 0.4 ? "metal" : hx(pal.trae ?? 0xb98f62) === X.hex ? "moebeltrae" : (e.roughness ?? 0.8) >= 0.9 ? "stof" : "lak", farve: X.hex, ru: e.roughness ?? 0.8 }), A = o.geometry.attributes.position, I = o.geometry.index, v = new THREE.Vector3(), pts = [], key = new Map(), id = []; for (let i = 0; i < A.count; i++) { v.fromBufferAttribute(A, i).applyMatrix4(o.matrixWorld); const p = [v.x, -v.z, v.y], kk = p.map((x) => x.toFixed(1)).join(); if (!key.has(kk)) { key.set(kk, pts.length); pts.push(p); } id.push(key.get(kk)); } const T = []; for (let i = 0; i < (I ? I.count : A.count); i += 3) { const f = [0, 1, 2].map((j) => id[I ? I.getX(i + j) : i + j]); if (new Set(f).size === 3) T.push(f); } add(navn, { pts, faces: T }); });
  }
  for (let k = 0; k < n; k++) for (const s of trapper(m0, k, k * step)) add(M("trappetrae", { art: "moebeltrae", farve: "#b08a5e", ru: 0.5 }), s);
  // Grunden: udhuse, terrasse, carport, solceller … (foto-grund.js)
  const tagT = (G.tag?.f || []).flatMap((f) => f.slice(1, -1).map((_, i) => [f[0], f[i + 1], f[i + 2]].map((j) => G.tag.v.slice(j * 3, j * 3 + 3).map((v) => v * 1000)))), grund = grundTing(m0, m, tagT, THREE); Object.assign(mat, grund.mat); for (const [navn, s] of grund.ting) add(navn, s);
  // Byggedetaljer: tagrender, nedløb, underbeklædning, murstik, gardiner og udelampe (foto-detaljer.js)
  const pynt = (T) => { for (const [navn, s] of T) add(M(navn, navn === "murstik" ? { ...mat.facade, art: "stik" } : DETALJE_MAT[navn]), s); }, erHoved = (o) => o.type === "door" && o.style !== "garage" && ((DOORS[o.style || D.door] || {}).glass || 0) < 0.5, lygte = udelampe(m0, erHoved);
  pynt([...tagdetaljer(m), ...murstik(m, F.pattern), ...gardiner(m, m0, rum, step), ...lygte.ting]); lamper.push(...lygte.lamper);
  // Husets kasse, indgang og kameraer
  const A = [...(G.facade?.v || []), ...(G.tag?.v || [])], ax = (i) => A.filter((_, k) => k % 3 === i), hus = { x0: Math.min(...ax(0)), x1: Math.max(...ax(0)), y0: Math.min(...ax(1)), y1: Math.max(...ax(1)), z1: Math.max(...ax(2)) }, sider = { S: 0, N: 0, E: 0, W: 0 }, glasS = { S: 0, N: 0, E: 0, W: 0 }; let garS = "";
  for (const w of m0.walls) if (w.type !== "int") { const g = wallGeom(w), s = outwardSign(w, m0), nx = g.nx * s, ny = g.ny * s, sd = Math.abs(nx) > Math.abs(ny) ? (nx > 0 ? "E" : "W") : ny > 0 ? "N" : "S"; for (const o of w.openings || []) { const ds = DOORS[o.style || D.door] || {}; if (o.style === "garage") { sider[sd] += 2; garS = w.x1 + w.x2 > (hus.x0 + hus.x1) * 1000 ? "E" : "W"; } else if (o.type === "door" && (ds.glass || 0) < 0.5) sider[sd] += 3; if (o.type !== "door" || (ds.glass || 0) >= 0.5) glasS[sd] += (o.width * o.height) / 1e6; } }
  const R0 = grund.naer.reduce((r, b) => ({ x0: Math.min(r.x0, b.x0 / 1000), y0: Math.min(r.y0, b.y0 / 1000), x1: Math.max(r.x1, b.x1 / 1000), y1: Math.max(r.y1, b.y1 / 1000), z1: r.z1 }), hus);   // det, der skal være med i billedet
  const best = (o) => Object.keys(o).sort((a, b) => o[b] - o[a])[0], hb = hus.x1 - hus.x0, hd = hus.y1 - hus.y0, lang = Math.max(hb, hd) < 1.35 * Math.min(hb, hd) ? ["S", "N", "E", "W"] : hb >= hd ? ["S", "N"] : ["E", "W"], front = lang.includes(best(sider)) ? best(sider) : sider[lang[0]] >= sider[lang[1]] ? lang[0] : lang[1], hv = { n: "N", s: "S", e: "E", w: "W" }[m0.meta?.haveside], bag = hv && hv !== front ? hv : { S: "N", N: "S", E: "W", W: "E" }[front], RET = { S: -90, N: 90, E: 0, W: 180 };
  const ude1 = (navn, side, dvinkel, el, linse, pz) => { const a = ((RET[side] + dvinkel) * Math.PI) / 180, e = (el * Math.PI) / 180, c = [(R0.x0 + R0.x1) / 2, (R0.y0 + R0.y1) / 2, R0.z1 * 0.42], dir = [Math.cos(a) * Math.cos(e), Math.sin(a) * Math.cos(e), Math.sin(e)], hoej = [-Math.sin(a), Math.cos(a), 0], op = [-Math.cos(a) * Math.sin(e), -Math.sin(a) * Math.sin(e), Math.cos(e)], tx = SENSOR / 2 / linse, ty = tx / ASPEKT; let d = 6;
    for (const x of [R0.x0, R0.x1]) for (const y of [R0.y0, R0.y1]) for (const z of [0, R0.z1]) { const p = [x - c[0], y - c[1], z - c[2]], dt = (q) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2]; d = Math.max(d, dt(dir) + Math.abs(dt(hoej)) / tx, dt(dir) + Math.abs(dt(op)) / ty); } d *= 1.09; const pos = c.map((v, i) => v + dir[i] * d); if (pz) pos[2] = pz; return { navn, pos: pos.map(r4), maal: c.map(r4), linse, ude: true }; };
  // Står der et udhus i vejen, prøves andre vinkler på samme side af huset
  const ude = (navn, side, v, ...r) => { let b = null; for (const q of [v, -v, v / 2, -v / 2, 0, v * 1.5, -v * 1.5]) { const k = ude1(navn, side, q, ...r), s = skjult(k.pos, hus, grund.spaerrer); if (!b || s < b.s) b = { s, k }; if (!s) break; } return b.k; };
  // Den anden side, der ses skråt, skal være den med flest vinduer – ikke en tom gavl. Garagen vinder på vejsiden
  const GLAD = { S: ["E", "W"], N: ["W", "E"], E: ["N", "S"], W: ["S", "N"] }, pæn = (sd) => (glasS[GLAD[sd][0]] >= glasS[GLAD[sd][1]] ? 1 : -1), g2 = garS && /[SN]/.test(front) ? ((front === "S") === (garS === "E") ? 1 : -1) : pæn(front), laver = [];
  const inde = (navn, re) => { const r = re.map((e) => rum.filter((x) => e.test(x.name) && !x.k).sort((a, b) => b.area - a.area)[0]).find(Boolean); if (!r) return null; const q = r.q, ind = 320, its = itemsOn(m0, 0).map((i) => ({ x: i.x, y: i.y, r: Math.hypot(i.w || CATALOG[i.type]?.w || 500, i.d || CATALOG[i.type]?.d || 500) / 2, h: CATALOG[i.type]?.h || 800, t: i.type })), W = m0.walls.flatMap((w) => { const g = wallGeom(w); return (w.openings || []).filter((o) => o.type !== "door").map((o) => [w.x1 + g.ux * o.pos, w.y1 + g.uy * o.pos]); }).filter((p) => p[0] > q.x0 - 500 && p[0] < q.x1 + 500 && p[1] > q.y0 - 500 && p[1] < q.y1 + 500), kerne = its.filter((i) => i.x > q.x0 && i.x < q.x1 && i.y > q.y0 && i.y < q.y1 && (navn === "koekken" ? /koekken|hoejskab|koeleskab|komfur/.test(i.t) : navn === "stue" ? /sofa|lænestol|taeppe/.test(i.t) : /seng|vask|bad|bruser/.test(i.t)));
    const mx = (q.x0 + q.x1) / 2, my = (q.y0 + q.y1) / 2, T = kerne.length ? [kerne.reduce((s, i) => s + i.x, 0) / kerne.length * 0.6 + mx * 0.4, kerne.reduce((s, i) => s + i.y, 0) / kerne.length * 0.6 + my * 0.4] : [mx, my]; let bedst = null;
    for (const x of [q.x0 + ind, mx, q.x1 - ind]) for (const y of [q.y0 + ind, my, q.y1 - ind]) { const fri = Math.min(1500, ...its.map((i) => Math.hypot(i.x - x, i.y - y) - i.r * (i.h > 1200 ? 1.3 : 0.7))), afst = Math.hypot(T[0] - x, T[1] - y), v = [(T[0] - x) / (afst || 1), (T[1] - y) / (afst || 1)], lys = W.filter((p) => (p[0] - x) * v[0] + (p[1] - y) * v[1] > 600).length, s = afst + (fri < 150 ? 6 : 2) * Math.min(fri, 700) + 350 * Math.min(2, lys); if (afst > 900 && (!bedst || s > bedst.s)) bedst = { s, x, y }; } if (!bedst) return null;
    return { navn, pos: [bedst.x / 1000, bedst.y / 1000, 1.45].map(r4), maal: [T[0] / 1000, T[1] / 1000, 1.05].map(r4), linse: 19, ude: false, rum: r.name }; };
  const mangler = [...grund.mangler], kameraer = [];
  for (const b of billeder) { const B = BILLEDER[b]; if (!B) continue; const k = b === "gade" ? ude(b, front, 32 * g2, 3, 30, 1.65) : b === "have" ? ude(b, bag, 34 * pæn(bag), 3, 30, 1.65) : b === "luft" ? ude(b, front, 38 * g2, 30, 32) : b === "aften" ? ude(b, bag, (glasS[GLAD[bag][0]] > 0.8 && glasS[GLAD[bag][1]] > 0.8 ? -30 : 30) * pæn(bag), 3, 30, 1.65) : inde(b, B.rum); if (!k) { mangler.push(`${B.navn}: rummet findes ikke på stueplanen`); continue; } kameraer.push({ ...k, titel: B.navn, lys: B.lys }); laver.push(b); }
  if (egen) kameraer.unshift({ navn: "egen", titel: "Din vinkel", lys: "dag", fri: true, ...egen });
  if (!kameraer.length) throw new Error("Ingen af de valgte billeder kan laves af denne tegning");
  // Belægning: 60 cm kant om huset, indkørsel foran porten og terrasse på havesiden
  const pl = M("belaegning", { art: "g_klinke", farve: "#a7a5a0", fuge: "#6f6d69", b: 0.4, l: 0.6, forbandt: true }), haard = [], raa = [], fl = (x0, y0, x1, y1) => raa.push([x0, y0, x1, y1].map(Math.round));
  for (const w of m0.walls) if (w.type !== "int") { const g = wallGeom(w), s = outwardSign(w, m0), t = (w.thickness || 300) / 2, ind = (u, k) => [w.x1 + g.ux * u + g.nx * s * k, w.y1 + g.uy * u + g.ny * s * k], R = (u0, u1, k) => { const a = ind(u0, 0), b = ind(u1, t + k); fl(Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])); }; R(-t - 600, g.len + t + 600, 600); for (const o of w.openings || []) { const ds = DOORS[o.style || D.door] || {}; if (o.style === "garage") R(o.pos - o.width / 2 - 300, o.pos + o.width / 2 + 300, grund.koersel.length ? 1500 : 6500); else if (o.type === "door" && (ds.glass || 0) >= 0.5) { if (!grund.terrasse) R(o.pos - o.width / 2 - 1500, o.pos + o.width / 2 + 1500, 3600); } else if (o.type === "door") R(o.pos - 900, o.pos + 900, 5000); } }
  for (const q of grund.koersel) fl(q.x0, q.y0, q.x1, q.y1); for (const q of grund.haard) haard.push([q.x0, q.y0, q.x1, q.y1].map((v) => r4(v / 1000)));
  for (const [x0, y0, x1, y1] of forenet(raa)) { haard.push([x0, y0, x1, y1].map((v) => r4(v / 1000))); add(pl, { pts: [[x0, y0, -110], [x1, y0, -110], [x1, y1, -110], [x0, y1, -110], [x0, y0, -200], [x1, y0, -200], [x1, y1, -200], [x0, y1, -200]], faces: [[0, 1, 2, 3], [4, 5, 1, 0], [5, 6, 2, 1], [6, 7, 3, 2], [7, 4, 0, 3]] }); }
  const bed = bede(m0, [...forenet(raa).map(([x0, y0, x1, y1]) => ({ x0, y0, x1, y1 })), ...grund.haard, ...grund.koersel, ...grund.spaerrer]); pynt(bed.ting); for (const q of bed.felter) haard.push([q.x0, q.y0, q.x1, q.y1].map((v) => r4(v / 1000)));
  const lx = Math.max(...kameraer.filter((k) => k.ude && Math.abs(k.pos[0]) < 90 && Math.abs(k.pos[1]) < 90).map((k) => Math.max(Math.abs(k.pos[0] - (hus.x0 + hus.x1) / 2) - (hus.x1 - hus.x0) / 2, Math.abs(k.pos[1] - (hus.y0 + hus.y1) / 2) - (hus.y1 - hus.y0) / 2)), 8, ...grund.spaerrer.concat(grund.haard, grund.koersel).map((q) => Math.min(60, Math.max(hus.x0 - q.x0 / 1000, q.x1 / 1000 - hus.x1, hus.y0 - q.y0 / 1000, q.y1 / 1000 - hus.y1) - 3))) + 5;
  return { v: 1, vejr: VEJR[vejr] ? vejr : "klart", dele: Object.values(G), mat, lamper, portaler, kameraer, haard, hus, haek: r4(lx), mangler, laver };
}

/** Overlappende rektangler → rektangler, der ligger kant mod kant. */
export function forenet(R) {
  const xs = [...new Set(R.flatMap((r) => [r[0], r[2]]))].sort((a, b) => a - b), ys = [...new Set(R.flatMap((r) => [r[1], r[3]]))].sort((a, b) => a - b), out = [];
  for (let j = 0; j + 1 < ys.length; j++) { let fra = null; for (let i = 0; i < xs.length; i++) { const x = (xs[i] + xs[i + 1]) / 2, y = (ys[j] + ys[j + 1]) / 2, i0 = i + 1 < xs.length && R.some((r) => x > r[0] && x < r[2] && y > r[1] && y < r[3]); if (i0 && fra == null) fra = xs[i]; if (!i0 && fra != null) { out.push([fra, ys[j], xs[i], ys[j + 1]]); fra = null; } } }
  return out;
}

/** Python-scriptet med scenen indeni. navn = mappen, billederne lægges i. */
export async function fotoScript(m, { navn = "Hus", kvalitet = "god", ...opt } = {}) {
  const S = await fotoScene(m, opt), K = KVALITET[kvalitet] || KVALITET.god, py = (await hentPy()).replace("__SCENE__", () => JSON.stringify(JSON.stringify(S)).replace(/[\u007f-\uffff]/g, (c) => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0"))).replace("__VALG__", () => JSON.stringify(JSON.stringify({ navn: String(navn).replace(/[\\/:*?"<>|]/g, " ").trim() || "Hus", w: K.w, h: K.h, prik: K.prik })).replace(/[\u007f-\uffff]/g, (c) => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0")));
  return { py, mangler: S.mangler, billeder: S.kameraer.map((k) => k.titel), scene: S };
}
async function hentPy() { const u = new URL("./foto-blender.py", import.meta.url); if (u.protocol === "file:") return (await import("node:fs")).readFileSync(u, "utf8"); const r = await fetch(u); if (!r.ok) throw new Error("Skabelonen til Blender kunne ikke hentes – prøv igen, når du har net"); return r.text(); }
