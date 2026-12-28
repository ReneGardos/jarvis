// Udnyttet tagetage (1½-planshus): arealet efter 1,5 m-reglen, hvor der kan stås op, og planen til byggeansøgningen.
// BR18 § 455, stk. 5: i en udnyttelig tagetage medregnes det areal, der i et vandret plan 1,5 m over færdigt gulv ligger inden for tagbeklædningens
// udvendige side. m.roof.tagetage = "ny" (indrettes nu) | "findes" (er i brug) | intet. Rene funktioner, mål i mm.
import { bounds, floorsOf, stacked, wallGeom, DECK } from "./cad.js";
import { roofThickness } from "./cad-build.js";
import { omrids } from "./inst-grund.js";
import { tagTop } from "./roof3d.js";

export const MAAL = { plan: 1500, staa: 2300, staaAreal: 3.5 };
const inde = (g, x, y) => { let c = false; for (let i = 0, j = g.length - 1; i < g.length; j = i++) { const [xi, yi] = g[i], [xj, yj] = g[j]; if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c; } return c; };
const areal = (P) => Math.abs(P.reduce((s, a, i) => { const b = P[(i + 1) % P.length]; return s + a[0] * b[1] - b[0] * a[1]; }, 0)) / 2;
/** Klip en polygon [x, y, h] til den del, hvor h ≥ graense. */
const klip = (P, gr) => { const ud = []; P.forEach((a, i) => { const b = P[(i + 1) % P.length], ja = a[2] >= gr, jb = b[2] >= gr; if (ja) ud.push(a); if (ja !== jb) { const t = (gr - a[2]) / (b[2] - a[2]); ud.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, gr]); } }); return ud; };

/** Loftets eget inventar (tagvinduer og kviste): fra huset eller fra planen, man tegner i. */
const loftTing = (m) => (m?._loft ? m.items : iBrug(m) ? m.levels?.tag?.items : null) || [];
/** Planen, man tegner i, set som hele huset igen, så taget kan måles. */
const helt = (m) => (m?._loft ? { ...m, floors: m._floors, _loft: undefined, _level: undefined } : m);
/**
 * Tagvinduer og kviste lagt på taget. [{ id, type, x0, x1, y0, y1, dir, under, over, br, laengde, fejl, front, top }] – under/over er mm over gulvet i tagetagen,
 * målt indvendigt. dir = den vej, taget falder. En kvists dybde følger af taget: den slutter dér, hvor dens eget tag møder tagfladen.
 */
export function tagdele(m0) {
  const ting = loftTing(m0).filter((t) => t.type === "tagvindue" || t.type === "kvist"); if (!ting.length) return [];
  const hm = helt(m0), m = stacked(hm), T = tagTop(m); if (!T) return []; const gulv = (m.wallHeight || 2600) + DECK, tyk = roofThickness(m).v || 0;
  return ting.map((t) => {
    const q = Math.abs(Math.round((t.rot || 0) / 90)) % 2 === 1, z = (x, y) => T.z(x, y), gx = ((z(t.x + 50, t.y) ?? 0) - (z(t.x - 50, t.y) ?? 0)) / 100, gy = ((z(t.x, t.y + 50) ?? 0) - (z(t.x, t.y - 50) ?? 0)) / 100, X = Math.abs(gx) > Math.abs(gy), tan = Math.hypot(gx, gy), dir = X ? [-Math.sign(gx), 0] : [0, -Math.sign(gy)];
    const br = q === X ? t.w : t.d, ud = { id: t.id, type: t.type, dir, X, tan, br, fejl: "", gulv, tyk }; let dyb = q === X ? t.d : t.w; if (tan < 0.08) return { ...ud, ...rektangel(t.x, t.y, br, dyb, X), fejl: "Taget er for fladt her" };
    if (t.type === "kvist") { // forsiden ligger dér, hvor tingen vender ned ad taget; toppen er kvistens eget flade tag
      const f = [t.x + (dir[0] * dyb) / 2, t.y + (dir[1] * dyb) / 2], zf = z(...f), zt = gulv + (t.h || 2300) + 200; if (zf == null) return { ...ud, ...rektangel(t.x, t.y, br, dyb, X), fejl: "Kvisten ligger uden for taget" };
      if (zt < zf + 700) return { ...ud, ...rektangel(t.x, t.y, br, dyb, X), fejl: "Kvisten er for lav her. Flyt den ned mod tagfoden" };
      dyb = 0; for (let d = 0; d < 9000; d += 20) { const p = [f[0] - dir[0] * d, f[1] - dir[1] * d], h = z(...p); if (h == null || h >= zt) { dyb = h == null ? 0 : d; break; } } if (!dyb) return { ...ud, ...rektangel(t.x, t.y, br, 1000, X), fejl: "Kvisten er højere end tagryggen" };
      const c = [f[0] - (dir[0] * dyb) / 2, f[1] - (dir[1] * dyb) / 2]; return { ...ud, ...rektangel(...c, br, dyb, X), front: zf, top: zt, under: Math.max(zf + 150 - gulv, 900), over: t.h - 150 || 2150 };
    }
    const R = rektangel(t.x, t.y, br, dyb, X), H = [[R.x0, R.y0], [R.x1, R.y0], [R.x1, R.y1], [R.x0, R.y1]].map(([x, y]) => z(x, y)), m1 = z(t.x, t.y), jaevn = H.every((h, i) => { const p = [[R.x0, R.y0], [R.x1, R.y0], [R.x1, R.y1], [R.x0, R.y1]][i]; return h != null && Math.abs(h - (m1 + gx * (p[0] - t.x) + gy * (p[1] - t.y))) < 15; });
    return { ...ud, ...R, under: Math.min(...H) - tyk - gulv, over: Math.max(...H) - tyk - gulv, laengde: dyb * Math.hypot(1, tan), fejl: jaevn ? "" : "Vinduet går ud over tagfladen" };
  });
}
const rektangel = (x, y, br, dyb, X) => (X ? { x0: x - dyb / 2, x1: x + dyb / 2, y0: y - br / 2, y1: y + br / 2 } : { x0: x - br / 2, x1: x + br / 2, y0: y - dyb / 2, y1: y + dyb / 2 });
/** Ruden i en kvist: { b, z0, z1 } (bredde og højde over gulvet i tagetagen), eller null hvis der ikke er plads. */
export const kvistRude = (d) => { const b = d.br - 400, z1 = d.top - d.gulv - 450, z0 = Math.max(d.front - d.gulv + 250, 700); return b >= 400 && z1 - z0 >= 400 ? { b, z0, z1 } : null; };
/** Fladerne til facader og 3D: [{ art: "ramme"|"glas"|"facade"|"tag", pts: [[x, y, z]…], n }] – z er mm over gulvet i stuen, n peger ud. */
export function tagflader(m0) {
  const D = tagdele(m0).filter((d) => !d.fejl), ud = []; if (D.length) { const T = tagTop(stacked(helt(m0)));
    for (const d of D) { const { dir, X, tan } = d, r = (R, loeft) => { const P = [[R.x0, R.y0], [R.x1, R.y0], [R.x1, R.y1], [R.x0, R.y1]], c = Math.hypot(1, tan); return P.map(([x, y]) => [x, y, T.z(x, y) + loeft * c]); }, N = [dir[0] * tan, dir[1] * tan, 1];
      if (d.type === "tagvindue") { const i = 60, k = 60 / Math.hypot(1, tan), a = X ? k : i, b = X ? i : k; ud.push({ art: "ramme", id: d.id, n: N, pts: r(d, 105) }, { art: "glas", id: d.id, n: N, pts: r({ x0: d.x0 + a, x1: d.x1 - a, y0: d.y0 + b, y1: d.y1 - b }, 120) }); continue; }
      // Kvist: forside, to kinder og et fladt tag med udhæng
      const p = (s, f, z) => { const u = s * (d.br / 2), v = f ? 1 : -1, cx = (d.x0 + d.x1) / 2, cy = (d.y0 + d.y1) / 2, dd = X ? (d.x1 - d.x0) / 2 : (d.y1 - d.y0) / 2; return X ? [cx + dir[0] * v * dd, cy + u, z] : [cx + u, cy + dir[1] * v * dd, z]; }, n = [...dir, 0], tv = X ? [0, 1, 0] : [1, 0, 0], frem = (q, k) => [q[0] + dir[0] * k, q[1] + dir[1] * k, q[2]];
      ud.push({ art: "facade", id: d.id, n, pts: [p(-1, 1, d.front), p(1, 1, d.front), p(1, 1, d.top - 200), p(-1, 1, d.top - 200)] });
      for (const s of [-1, 1]) ud.push({ art: "facade", id: d.id, n: tv.map((v) => v * s), pts: [p(s, 1, d.front), p(s, 1, d.top - 200), p(s, 0, d.top - 200), p(s, 0, d.top)].slice(0, 3) });
      const R = kvistRude(d); if (R) for (const [art, k, i] of [["ramme", 12, 0], ["glas", 20, 70]]) { const s = (R.b / 2 - i) / (d.br / 2); ud.push({ art, id: d.id, n, pts: [p(-s, 1, d.gulv + R.z0 + i), p(s, 1, d.gulv + R.z0 + i), p(s, 1, d.gulv + R.z1 - i), p(-s, 1, d.gulv + R.z1 - i)].map((q) => frem(q, k)) }); }
      const s = 1 + 200 / d.br, o = [frem(p(-s, 1, d.top), 150), frem(p(s, 1, d.top), 150), p(s, 0, d.top), p(-s, 0, d.top)], u = o.map((q) => [q[0], q[1], q[2] - 200]); ud.push({ art: "tag", id: d.id, n: [0, 0, 1], pts: o }, { art: "stern", id: d.id, n, pts: [u[0], u[1], o[1], o[0]] }, { art: "stern", id: d.id, n: tv, pts: [u[1], u[2], o[2], o[1]] }, { art: "stern", id: d.id, n: tv.map((v) => -v), pts: [u[3], u[0], o[0], o[3]] }); } }
  return ud.concat(gavlVinduer(m0));
}
/** Vinduer og døre i gavlene på tagetagen, som flader lige uden for muren. */
function gavlVinduer(m0) {
  const hm = helt(m0), L = m0._loft ? (m0.walls || []).filter((w) => w.type !== "int").map((w) => w.openings || []) : (iBrug(m0) && m0.levels?.tag?.ext) || [], ext = (hm.walls || []).filter((w) => w.type !== "int"), m = stacked(hm), gulv = (m.wallHeight || 2600) + DECK, b = bounds({ walls: ext }), c = [b.minX + b.w / 2, b.minY + b.d / 2], ud = [];
  ext.forEach((w, i) => { for (const [j, o] of (L[i] || []).entries()) { const g = wallGeom(w), s = Math.sign((w.x1 + w.x2 - 2 * c[0]) * g.nx + (w.y1 + w.y2 - 2 * c[1]) * g.ny) || 1, n = [g.nx * s, g.ny * s, 0], t = (w.thickness || 300) / 2, z0 = gulv + (o.sill || 0); for (const [art, k, q] of [["ramme", t + 8, 0], ["glas", t + 16, 70]]) { const P = (a) => [w.x1 + g.ux * (o.pos + a * (o.width / 2 - q)) + n[0] * k, w.y1 + g.uy * (o.pos + a * (o.width / 2 - q)) + n[1] * k]; ud.push({ art, id: `g${i}.${j}`, gavl: true, n, pts: [[...P(-1), z0 + q], [...P(1), z0 + q], [...P(1), z0 + o.height - q], [...P(-1), z0 + o.height - q]] }); } } });
  return ud;
}
/** Fri højde under skråvæggen i tagetagen: (x, y) → mm (indvendigt), også i kviste. */
export function hoejdeI(m0) { const m = stacked(helt(m0)), T = tagTop(m); if (!T) return () => 0; const gulv = (m.wallHeight || 2600) + DECK, tyk = roofThickness(m).v || 0, K = tagdele(m0).filter((d) => d.type === "kvist" && !d.fejl); return (x, y) => Math.max((T.z(x, y) ?? -1e6) - tyk - gulv, ...K.filter((d) => x > d.x0 && x < d.x1 && y > d.y0 && y < d.y1).map((d) => d.top - 200 - gulv)); }

/**
 * Tagetagen, som den er eller kunne være: { brug, gulv, areal, staa, top, flader, staaFlader, omrids } – areal i m², gulv i mm over gulvet i stuen.
 * areal = det, der regnes med (1,5 m-planet mod tagets yderside); staa = gulv med mindst 2,3 m under skråvæggen; top = største højde indvendigt.
 * null, når taget er fladt, mangler eller er for lavt til, at noget tæller med.
 */
export function tagetage(m1) {
  const m0 = helt(m1);
  if (!m0?.walls?.length || !m0.roof?.type || m0.roof.type === "flat" || m0.roof.ingen) return null;
  const m = stacked(m0), T = tagTop(m), O = omrids(m0); if (!T || !(O?.length > 2)) return null;
  const gulv = (m.wallHeight || 2600) + DECK, tyk = roofThickness(m).v || 0, akse = (k, ekstra) => { const v = O.map((p) => p[k]), lo = Math.min(...v), hi = Math.max(...v), L = [lo, hi, ...v, ...ekstra.filter((q) => q > lo && q < hi)]; for (let q = lo; q < hi; q += 500) L.push(q); return [...new Set(L.map((q) => Math.round(q)))].sort((a, b) => a - b).filter((q, i, A) => !i || q - A[i - 1] > 1); };
  const K = tagdele(m1).filter((d) => d.type === "kvist" && !d.fejl), h = (x, y) => Math.max((T.z(x, y) ?? -1e6) - gulv, ...K.filter((d) => x > d.x0 && x < d.x1 && y > d.y0 && y < d.y1).map((d) => d.top - gulv)), skaer = (k) => { const v = O.map((p) => p[k]), lo = Math.min(...v), hi = Math.max(...v), R = []; for (const c of k ? T.xs : T.ys) for (let q = lo; q < hi; q += 100) { const f = (u) => (k ? h(c, u) : h(u, c)), a = f(q), b = f(Math.min(hi, q + 100)); if (a > -1e5 && b > -1e5) for (const gr of [MAAL.plan, MAAL.staa + tyk]) if (a < gr !== b < gr) R.push(q + ((gr - a) / (b - a)) * 100); } return R; };   // nettet får en linje dér, hvor højden passerer grænsen, så hjørnerne bliver skarpe
  const X = akse(0, [...T.xs, ...skaer(0), ...K.flatMap((d) => [d.x0, d.x1])]), Y = akse(1, [...T.ys, ...skaer(1), ...K.flatMap((d) => [d.y0, d.y1])]), ud = { brug: m0.roof.tagetage || "", gulv, areal: 0, staa: 0, top: 0, flader: [], staaFlader: [], omrids: O };
  for (let i = 1; i < X.length; i++) for (let j = 1; j < Y.length; j++) {
    const [x0, x1, y0, y1] = [X[i - 1], X[i], Y[j - 1], Y[j]], cx = (x0 + x1) / 2, cy = (y0 + y1) / 2; if (!inde(O, cx, cy)) continue;
    const e = 0.5, H = [[x0 + e, y0 + e], [x1 - e, y0 + e], [x1 - e, y1 - e], [x0 + e, y1 - e]].map(([x, y]) => h(x, y)), C = [[x0, y0, H[0]], [x1, y0, H[1]], [x1, y1, H[2]], [x0, y1, H[3]]], m1 = [cx, cy, h(cx, cy)]; ud.top = Math.max(ud.top, ...H.map((v) => v - tyk), m1[2] - tyk);
    for (let k = 0; k < 4; k++) { const tri = [C[k], C[(k + 1) % 4], m1]; for (const [gr, A, L] of [[MAAL.plan, "areal", ud.flader], [MAAL.staa + tyk, "staa", ud.staaFlader]]) { const q = klip(tri, gr); if (q.length > 2) { const a = areal(q); if (a > 1) { ud[A] += a; L.push(q); } } } }
  }
  ud.staaZ = MAAL.staa + tyk; ud.areal = Math.round(ud.areal / 1e5) / 10; ud.staa = Math.round(ud.staa / 1e5) / 10; return ud.areal > 0 ? ud : null;
}
/** Er tagetagen i brug (eller på vej til det)? Så er den en etage og tæller med. */
export const iBrug = (m) => !!m?.roof?.tagetage && !!m.roof.type && m.roof.type !== "flat" && !m.roof.ingen;
export function saetTagetage(m, brug) { const roof = { ...(m.roof || {}) }; if (brug === "ny" || brug === "findes") roof.tagetage = brug; else delete roof.tagetage; return { ...m, roof }; }

/** Det, kommunen vil se på: [{ id, level, title, text }]. koldt = taget er bygget op som koldt loft. */
export function tagetageTjek(m, { koldt = false, pct = null, maksPct = null } = {}) {
  const T = tagetage(m), k = (v, d = 1) => v.toFixed(d).replace(".", ","); if (!iBrug(m)) {
    if (!T || T.top < 2000) return []; return [{ id: "tagetage", level: "info", title: "Loftet", text: `Kan loftet udnyttes uden større indgreb i taget (fx med hanebåndsspær), tæller ${k(T.areal)} m² med i etagearealet, også selv om det ikke bruges (BR18 § 455).${pct != null ? ` Så bliver bebyggelsesprocenten ${k(pct)} %${maksPct != null && pct > maksPct ? `, og det er over grænsen på ${maksPct} %` : ""}.` : ""} Med gitterspær tæller det ikke.` }]; }
  if (!T) return [{ id: "tagetage", level: "bad", title: "Tagetage", text: "Der er ingen steder 1,5 m fra gulvet til tagets yderside. Vælg en stejlere taghældning." }];
  const ud = [{ id: "tagetage", level: T.staa >= MAAL.staaAreal ? "ok" : "bad", title: "Højde i tagetagen", text: T.staa >= MAAL.staaAreal ? `${k(T.staa)} m² har mindst 2,3 m under skråvæggen. Hvert opholdsrum skal have mindst 3,5 m² med den højde.` : `Kun ${k(T.staa)} m² har 2,3 m under skråvæggen, og hvert opholdsrum skal have mindst 3,5 m². Der er højst ${k(T.top / 1000, 2)} m indvendigt. Vælg en stejlere taghældning.` }];
  if (koldt) ud.push({ id: "tagetage-tag", level: "warn", title: "Taget over tagetagen", text: "Taget er bygget op som koldt loft. Vælg Isoleret tag under Design, så skråvæggene er isoleret. Gitterspær kan ikke bruges." });
  return ud;
}

const n0 = (v) => v.toFixed(0), flade = (L) => L.map((P) => "M" + P.map((p) => `${n0(p[0])} ${n0(-p[1])}`).join("L") + "Z").join("");
/** Linjerne, hvor højden er 1,5 m til tagets yderside (blå) og 2,3 m under skråvæggen (grøn): [[a, b, farve]]. */
export function hoejdekanter(T) { const ud = []; if (T) for (const [L, c, gr] of [[T.flader, "#1f5fa8", MAAL.plan], [T.staaFlader, "#1a7f37", T.staaZ]]) for (const P of L) P.forEach((a, i) => { const b = P[(i + 1) % P.length]; if (Math.abs(a[2] - gr) < 0.6 && Math.abs(b[2] - gr) < 0.6) ud.push([a, b, c]); }); return ud; }
/** Plan af tagetagen: husets omrids, det areal der tæller med, og hvor der kan stås op. */
export function tagetageSVG(m, T = tagetage(m), { fs = 250 } = {}) {
  if (!T) return ""; const xs = T.omrids.map((p) => p[0]), ys = T.omrids.map((p) => p[1]), [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)], S = [], tx = (x, y, t, o = {}) => `<text x="${n0(x)}" y="${n0(-y)}" font-size="${o.fs || fs}" text-anchor="middle" fill="${o.c || "#222"}"${o.b ? ' font-weight="700"' : ""}${o.r ? ` transform="rotate(-90 ${n0(x)} ${n0(-y)})"` : ""}>${t}</text>`, ln = (a, b, c = "#333", w = 14, d = "") => `<line x1="${n0(a[0])}" y1="${n0(-a[1])}" x2="${n0(b[0])}" y2="${n0(-b[1])}" stroke="${c}" stroke-width="${w}"${d ? ` stroke-dasharray="${d}"` : ""}/>`;
  S.push(`<defs><pattern id="te-lav" width="180" height="180" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="180" stroke="#b9bdc3" stroke-width="16"/></pattern></defs><polygon points="${T.omrids.map((p) => `${n0(p[0])},${n0(-p[1])}`).join(" ")}" fill="url(#te-lav)" stroke="#1b1d21" stroke-width="45"/>`, `<path d="${flade(T.flader)}" fill="#dcebf7" stroke="#dcebf7" stroke-width="4"/>`, `<path d="${flade(T.staaFlader)}" fill="#a9d3b4" stroke="#a9d3b4" stroke-width="4"/>`);
  for (const [a, b, c] of hoejdekanter(T)) S.push(ln(a, b, c, 28));
  const b0 = (k) => { const v = T.flader.flatMap((P) => P.map((p) => p[k])); return [Math.min(...v), Math.max(...v)]; }, [fx0, fx1] = b0(0), [fy0, fy1] = b0(1), k2 = (v) => (v / 1000).toFixed(2).replace(".", ","), st = (x, y) => ln([x - 90, y - 90], [x + 90, y + 90], "#333", 22);
  for (const [a, b, y, c] of [[x0, x1, y1 + fs * 4, "#333"], [fx0, fx1, y1 + fs * 1.8, "#1f5fa8"]]) S.push(ln([a, y], [b, y], c), st(a, y), st(b, y), tx((a + b) / 2, y + fs * 0.35, k2(b - a), { c }));
  for (const [a, b, x, c] of [[y0, y1, x0 - fs * 4, "#333"], [fy0, fy1, x0 - fs * 1.8, "#1f5fa8"]]) S.push(ln([x, a], [x, b], c), st(x, a), st(x, b), tx(x - fs * 0.35, (a + b) / 2, k2(b - a), { c, r: 1 }));
  const pk = (T.staaFlader.length ? T.staaFlader : T.flader).map((P) => [P.reduce((q, p) => q + p[0], 0) / P.length, P.reduce((q, p) => q + p[1], 0) / P.length]), midt = [(fx0 + fx1) / 2, (fy0 + fy1) / 2], [mx, my] = pk.reduce((q, p) => (Math.hypot(p[0] - midt[0], p[1] - midt[1]) < Math.hypot(q[0] - midt[0], q[1] - midt[1]) ? p : q)), hv = (t, y, o) => `<g paint-order="stroke" stroke="#fff" stroke-width="${fs * 0.3}">${tx(mx, y, t, o)}</g>`; S.push(hv("Tagetage", my + fs * 0.7, { fs: fs * 1.2, b: 1 }), hv(`${T.areal.toFixed(1).replace(".", ",")} m² regnes med`, my - fs * 0.8));
  const X0 = x0 - fs * 5.4, Y0 = -y1 - fs * 5.4; return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${n0(X0)} ${n0(Y0)} ${n0(x1 - X0 + fs)} ${n0(-y0 - Y0 + fs)}" font-family="Helvetica,Arial,sans-serif" role="img" aria-label="Tagetage">${S.join("")}</svg>`;
}
