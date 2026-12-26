// Udnyttet tagetage (1½-planshus): arealet efter 1,5 m-reglen, hvor der kan stås op, og planen til byggeansøgningen.
// BR18 § 455, stk. 5: i en udnyttelig tagetage medregnes det areal, der i et vandret plan 1,5 m over færdigt gulv ligger inden for tagbeklædningens
// udvendige side. m.roof.tagetage = "ny" (indrettes nu) | "findes" (er i brug) | intet. Rene funktioner, mål i mm.
import { floorsOf, stacked, DECK } from "./cad.js";
import { roofThickness } from "./cad-build.js";
import { omrids } from "./inst-grund.js";
import { tagTop } from "./roof3d.js";

export const MAAL = { plan: 1500, staa: 2300, staaAreal: 3.5 };
const inde = (g, x, y) => { let c = false; for (let i = 0, j = g.length - 1; i < g.length; j = i++) { const [xi, yi] = g[i], [xj, yj] = g[j]; if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c; } return c; };
const areal = (P) => Math.abs(P.reduce((s, a, i) => { const b = P[(i + 1) % P.length]; return s + a[0] * b[1] - b[0] * a[1]; }, 0)) / 2;
/** Klip en polygon [x, y, h] til den del, hvor h ≥ graense. */
const klip = (P, gr) => { const ud = []; P.forEach((a, i) => { const b = P[(i + 1) % P.length], ja = a[2] >= gr, jb = b[2] >= gr; if (ja) ud.push(a); if (ja !== jb) { const t = (gr - a[2]) / (b[2] - a[2]); ud.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, gr]); } }); return ud; };

/**
 * Tagetagen, som den er eller kunne være: { brug, gulv, areal, staa, top, flader, staaFlader, omrids } – areal i m², gulv i mm over gulvet i stuen.
 * areal = det, der regnes med (1,5 m-planet mod tagets yderside); staa = gulv med mindst 2,3 m under skråvæggen; top = største højde indvendigt.
 * null, når taget er fladt, mangler eller er for lavt til, at noget tæller med.
 */
export function tagetage(m0) {
  if (!m0?.walls?.length || !m0.roof?.type || m0.roof.type === "flat" || m0.roof.ingen) return null;
  const m = stacked(m0), T = tagTop(m), O = omrids(m0); if (!T || !(O?.length > 2)) return null;
  const gulv = (m.wallHeight || 2600) + DECK, tyk = roofThickness(m).v || 0, akse = (k, ekstra) => { const v = O.map((p) => p[k]), lo = Math.min(...v), hi = Math.max(...v), L = [lo, hi, ...v, ...ekstra.filter((q) => q > lo && q < hi)]; for (let q = lo; q < hi; q += 500) L.push(q); return [...new Set(L.map((q) => Math.round(q)))].sort((a, b) => a - b).filter((q, i, A) => !i || q - A[i - 1] > 1); };
  const h = (x, y) => (T.z(x, y) ?? -1e6) - gulv, skaer = (k) => { const v = O.map((p) => p[k]), lo = Math.min(...v), hi = Math.max(...v), R = []; for (const c of k ? T.xs : T.ys) for (let q = lo; q < hi; q += 100) { const f = (u) => (k ? h(c, u) : h(u, c)), a = f(q), b = f(Math.min(hi, q + 100)); if (a > -1e5 && b > -1e5) for (const gr of [MAAL.plan, MAAL.staa + tyk]) if (a < gr !== b < gr) R.push(q + ((gr - a) / (b - a)) * 100); } return R; };   // nettet får en linje dér, hvor højden passerer grænsen, så hjørnerne bliver skarpe
  const X = akse(0, [...T.xs, ...skaer(0)]), Y = akse(1, [...T.ys, ...skaer(1)]), ud = { brug: m0.roof.tagetage || "", gulv, areal: 0, staa: 0, top: 0, flader: [], staaFlader: [], omrids: O };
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
  ud.push({ id: "tagetage-rum", level: "warn", title: "Rum i tagetagen", text: "Rummene, trappen og vinduerne i tagetagen er ikke tegnet. Kommunen skal se dem på planen, og hvert opholds- og soverum skal have en redningsåbning." }); return ud;
}

const n0 = (v) => v.toFixed(0), flade = (L) => L.map((P) => "M" + P.map((p) => `${n0(p[0])} ${n0(-p[1])}`).join("L") + "Z").join("");
/** Plan af tagetagen: husets omrids, det areal der tæller med, og hvor der kan stås op. */
export function tagetageSVG(m, T = tagetage(m), { fs = 250 } = {}) {
  if (!T) return ""; const xs = T.omrids.map((p) => p[0]), ys = T.omrids.map((p) => p[1]), [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)], S = [], tx = (x, y, t, o = {}) => `<text x="${n0(x)}" y="${n0(-y)}" font-size="${o.fs || fs}" text-anchor="middle" fill="${o.c || "#222"}"${o.b ? ' font-weight="700"' : ""}${o.r ? ` transform="rotate(-90 ${n0(x)} ${n0(-y)})"` : ""}>${t}</text>`, ln = (a, b, c = "#333", w = 14, d = "") => `<line x1="${n0(a[0])}" y1="${n0(-a[1])}" x2="${n0(b[0])}" y2="${n0(-b[1])}" stroke="${c}" stroke-width="${w}"${d ? ` stroke-dasharray="${d}"` : ""}/>`;
  S.push(`<defs><pattern id="te-lav" width="180" height="180" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="180" stroke="#b9bdc3" stroke-width="16"/></pattern></defs><polygon points="${T.omrids.map((p) => `${n0(p[0])},${n0(-p[1])}`).join(" ")}" fill="url(#te-lav)" stroke="#1b1d21" stroke-width="45"/>`, `<path d="${flade(T.flader)}" fill="#dcebf7" stroke="#dcebf7" stroke-width="4"/>`, `<path d="${flade(T.staaFlader)}" fill="#a9d3b4" stroke="#a9d3b4" stroke-width="4"/>`);
  // Kanten af de to felter: de linjestykker, der ligger på selve højdegrænsen
  for (const [L, c, gr] of [[T.flader, "#1f5fa8", MAAL.plan], [T.staaFlader, "#1a7f37", T.staaZ]]) for (const P of L) P.forEach((a, i) => { const b = P[(i + 1) % P.length]; if (Math.abs(a[2] - gr) < 0.6 && Math.abs(b[2] - gr) < 0.6) S.push(ln(a, b, c, 28)); });
  const b0 = (k) => { const v = T.flader.flatMap((P) => P.map((p) => p[k])); return [Math.min(...v), Math.max(...v)]; }, [fx0, fx1] = b0(0), [fy0, fy1] = b0(1), k2 = (v) => (v / 1000).toFixed(2).replace(".", ","), st = (x, y) => ln([x - 90, y - 90], [x + 90, y + 90], "#333", 22);
  for (const [a, b, y, c] of [[x0, x1, y1 + fs * 4, "#333"], [fx0, fx1, y1 + fs * 1.8, "#1f5fa8"]]) S.push(ln([a, y], [b, y], c), st(a, y), st(b, y), tx((a + b) / 2, y + fs * 0.35, k2(b - a), { c }));
  for (const [a, b, x, c] of [[y0, y1, x0 - fs * 4, "#333"], [fy0, fy1, x0 - fs * 1.8, "#1f5fa8"]]) S.push(ln([x, a], [x, b], c), st(x, a), st(x, b), tx(x - fs * 0.35, (a + b) / 2, k2(b - a), { c, r: 1 }));
  const pk = (T.staaFlader.length ? T.staaFlader : T.flader).map((P) => [P.reduce((q, p) => q + p[0], 0) / P.length, P.reduce((q, p) => q + p[1], 0) / P.length]), midt = [(fx0 + fx1) / 2, (fy0 + fy1) / 2], [mx, my] = pk.reduce((q, p) => (Math.hypot(p[0] - midt[0], p[1] - midt[1]) < Math.hypot(q[0] - midt[0], q[1] - midt[1]) ? p : q)), hv = (t, y, o) => `<g paint-order="stroke" stroke="#fff" stroke-width="${fs * 0.3}">${tx(mx, y, t, o)}</g>`; S.push(hv("Tagetage", my + fs * 0.7, { fs: fs * 1.2, b: 1 }), hv(`${T.areal.toFixed(1).replace(".", ",")} m² regnes med`, my - fs * 0.8));
  const X0 = x0 - fs * 5.4, Y0 = -y1 - fs * 5.4; return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${n0(X0)} ${n0(Y0)} ${n0(x1 - X0 + fs)} ${n0(-y0 - Y0 + fs)}" font-family="Helvetica,Arial,sans-serif" role="img" aria-label="Tagetage">${S.join("")}</svg>`;
}
