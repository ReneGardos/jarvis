// Analyse af huset: dagslys i rummene, soltimer ude og inde, klimaaftryk over 50 år, fejl i modellen og sammenligning af varianter.
// Rene funktioner uden DOM. Alt er overslag til at vælge den bedste løsning tidligt – ikke dokumentation til kommunen.
import { floorsOf, stacked, wallGeom, estimate, DECK } from "./cad.js";
import { levelView, itemsOn, levelName } from "./levels.js";
import { applyBuild, buildSummary, heatLoss, layersOf, takeoff, typedeFlader, uOf, outwardSign, DEFAULT_BUILD } from "./cad-build.js";
import { lagAf as typeLag } from "./vaegtyper.js";
import { coverOf, COVERS, designOf, DOORS } from "./design.js";
import { rumTjek } from "./myndighed.js";
import { omrids, polyAreal, iPoly, iRum } from "./inst-grund.js";
import { concrete, rafters } from "./konstruktion.js";
import { tagTop } from "./roof3d.js";
import { CATALOG, flytFraDoer } from "./cad-items.js";
import { latLonOfUtm, northOf, sunDir, sunHours, sunPosition, inShadow } from "./sun.js";
import { udeplan } from "./udeareal.js";
import { detectRooms } from "./cad-plan.js";
import { klip, nabohuse } from "./naboer.js";
import { drejHus, kanDrejes } from "./drej-hus.js";

const Y = (y) => -y, r1 = (v) => Math.round(v * 10) / 10, r2 = (v) => Math.round(v * 100) / 100;
export const dk = (v, d = 1) => (Number.isFinite(+v) ? (+v).toLocaleString("da-DK", { minimumFractionDigits: d, maximumFractionDigits: d }) : "–");
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
/** En åbning, lyset går igennem fra rum til rum: et hul uden dør eller en bred åbning. */
const fri = (o) => !!o.open || (o.type === "door" && o.width >= 1250);
const kryds = (a, b, c, d) => { const r = [b[0] - a[0], b[1] - a[1]], s = [d[0] - c[0], d[1] - c[1]], n = r[0] * s[1] - r[1] * s[0]; if (Math.abs(n) < 1e-9) return null; const t = ((c[0] - a[0]) * s[1] - (c[1] - a[1]) * s[0]) / n, u = ((c[0] - a[0]) * r[1] - (c[1] - a[1]) * r[0]) / n; return t > 1e-6 && t < 1 - 1e-6 && u >= 0 && u <= 1 ? { t, u } : null; };

// ---------------- Dagslys ----------------
/** 300 lux i halvdelen af rummet i halvdelen af dagslystimerne (BR18 § 379) svarer i Danmark til ca. 2,1 % dagslysfaktor (DS/EN 17037). */
export const DF_KRAV = 2.1;
const TAU = 0.7, KARM = 0.75;
/** Hvor højt naboer og træer rager op i horisonten (grader), og BRE's himmelfaktor for det. */
export const OMGIVELSER = { aaben: { navn: "Åbent land", grader: 5, C: 37 }, villa: { navn: "Villakvarter", grader: 12, C: 34 }, taet: { navn: "Tæt by", grader: 30, C: 25 } };
/** Uden et valg: villakvarter. Kendes nabohusene fra kortet, regnes de hver for sig, og resten sættes til åbent land, så de ikke tæller dobbelt. */
export const omgOf = (m) => OMGIVELSER[m.analyse?.omgivelser] || (m.site?.naboer?.length > 2 ? OMGIVELSER.aaben : OMGIVELSER.villa);
/**
 * Dagslysfaktor i hvert rum på etage k. Himlen er overskyet efter CIE (lysest øverst). Direkte himmellys regnes gennem hvert felt i ruderne
 * med skygge fra indervægge, udhæng og husets egne fløje; det reflekterede lys efter BRE's gennemsnitsformel.
 * → { rum: [{ navn, areal, ophold, median, andel, ok, celler: [[x, y, df]] }], cell }
 */
export function dagslys(m, k = 0, { cell = 300 } = {}) {
  const T = rumTjek(m, k), mv = T.model, H = mv.wallHeight || 2600, n = floorsOf(m), op = Math.max(0, n - 1 - k) * (H + DECK), oh = m.roof?.type ? (m.roof.overhang ?? 400) : 0, Z = 850, om0 = omgOf(m), HOR = Math.sin((om0.grader * Math.PI) / 180);
  const bund = k * (H + DECK), nab = nabohuse(m).filter((q) => q.h > bund + Z + 300).flatMap((q) => q.pts.map((p, i) => ({ a: p, b: q.pts[(i + 1) % q.pts.length], h: q.h - bund - Z })));   // nabohusenes sider, højde over bordet i rummet
  const seg = (mv.walls || []).map((w) => { let g; try { g = wallGeom(w); } catch { return null; } return { w, g, a: [w.x1, w.y1], b: [w.x2, w.y2], int: w.type === "int", huller: (w.openings || []).filter(fri).map((o) => [(o.pos - o.width / 2) / g.len, (o.pos + o.width / 2) / g.len]) }; }).filter(Boolean);
  // Ruderne delt i felter på ca. 40 cm
  const ruder = T.aabninger.map((e) => { const o = e.o, gl = o.type === "door" ? DOORS[o.style || designOf(m).door]?.glass || 0 : KARM; if (gl < 0.05) return null; const w = mv.walls[e.wi], g = wallGeom(w), t = (w.thickness || 300) / 2, z0 = Math.max(o.sill || 0, Z), z1 = Math.min(H, (o.sill || 0) + o.height); if (z1 - z0 < 100) return null; const nu = Math.max(1, Math.round(o.width / 400)), nv = Math.max(1, Math.round((z1 - z0) / 400));
    return { e, w, gl, z0, z1, felter: Array.from({ length: nu }, (_, i) => { const u = o.pos - o.width / 2 + (o.width * (i + 0.5)) / nu; return [w.x1 + g.ux * u - e.nx * t * 0.4, w.y1 + g.uy * u - e.ny * t * 0.4]; }), dA: (o.width / nu) * ((z1 - z0) / nv), nv, t }; }).filter(Boolean);
  const lum = (s) => (1 + 2 * s) / 3, E0 = (7 * Math.PI) / 9, ud = [];
  for (const r of T.rum) {
    if (r.kind === "garage") continue; const dele = r.r.dele || [r.r.bbox], celler = [];
    // Reflekteret lys (BRE): areal af glas, rummets overflader, lyse vægge og loft
    let Wg = 0; for (const q of ruder) if (r.vinduer.includes(q.e)) Wg += (q.e.o.width * q.e.o.height * q.gl) / 1e6;
    let om = 0; for (const b of dele) om += 2 * (b.x1 - b.x0 + b.y1 - b.y0); const A = 2 * r.areal + (om / 1000) * (H / 1000), irc = Wg ? (TAU * Wg * (om0.C * 0.4 + 5 * 0.7)) / (A * 0.5) : 0;
    const naer = ruder.filter((q) => dele.some((b) => q.felter.some(([x, y]) => x > b.x0 - 9000 && x < b.x1 + 9000 && y > b.y0 - 9000 && y < b.y1 + 9000)));
    for (const [di, b] of dele.entries()) for (let x = b.x0 + cell / 2; x < b.x1; x += cell) for (let y = b.y0 + cell / 2; y < b.y1; y += cell) {
      if (dele.slice(0, di).some((q) => x > q.x0 && x < q.x1 && y > q.y0 && y < q.y1)) continue; let E = 0;
      for (const q of naer) for (const f of q.felter) {
        const dx = f[0] - x, dy = f[1] - y, D = Math.hypot(dx, dy); if (D < 50) continue; const ca = (dx * q.e.nx + dy * q.e.ny) / D; if (ca <= 0.02) continue;
        let lukket = false; for (const s of seg) { if (s.w === q.w) continue; const c = kryds([x, y], f, s.a, s.b); if (c && !s.huller.some(([p, z]) => c.u > p && c.u < z)) { lukket = true; break; } } if (lukket) continue;
        // Husets egen fløj uden for vinduet
        let skaerm = 0; const F = [f[0] + (dx / D) * 30000, f[1] + (dy / D) * 30000], S = [f[0] + (dx / D) * (q.t * 2 + 50) / ca, f[1] + (dy / D) * (q.t * 2 + 50) / ca]; for (const s of seg) { if (s.int || s.w === q.w) continue; const c = kryds(S, F, s.a, s.b); if (c) skaerm = Math.max(skaerm, (H + op + 300 - Z) / (D + c.t * 30000)); }
        if (nab.length) { const G = [f[0] + (dx / D) * 60000, f[1] + (dy / D) * 60000]; for (const s of nab) { const c = kryds(f, G, s.a, s.b); if (c) skaerm = Math.max(skaerm, s.h / (D + c.t * 60000)); } }
        for (let v = 0; v < q.nv; v++) { const z = q.z0 + ((q.z1 - q.z0) * (v + 0.5)) / q.nv - Z; if (z <= 0) continue; const R2 = D * D + z * z, R = Math.sqrt(R2), s = z / R, tan = z / D, dw = (q.dA * ((ca * D) / R)) / R2; let L = s < HOR || tan < skaerm ? 0.2 : lum(s);
          if (oh > 60) { const ved = z + Z + ((oh + q.t) / ca) * tan; if (ved > H + op) L = 0.12; }
          E += TAU * q.gl * L * s * dw; }
      }
      celler.push([x, y, Math.min(30, (E / E0) * 100 + irc)]);
    }
    if (!celler.length) continue; const S = celler.map((c) => c[2]).sort((a, b) => a - b), median = S[Math.floor(S.length / 2)], andel = S.filter((v) => v >= DF_KRAV).length / S.length;
    ud.push({ navn: r.navn, areal: r.areal, ophold: r.ophold, median: r1(median), andel: Math.round(andel * 100), ok: !r.ophold || Math.round(andel * 100) >= 50, glas: r.glas, pct: r.pct, x: r.x, y: r.y, vinduer: r.vinduer.length, celler });
  }
  return { rum: ud, cell, k, model: mv };
}
const TRIN = [[0, "#3b4a7a"], [0.7, "#4c78a8"], [1.4, "#6fb0b8"], [2.1, "#b9d58a"], [3.5, "#f3dc6b"], [6, "#f6b04c"], [10, "#ef7f3b"]];
const SOLTRIN = [[0, "#3b4a7a"], [1, "#4c78a8"], [3, "#6fb0b8"], [5, "#b9d58a"], [7, "#f3dc6b"], [9, "#f6b04c"], [12, "#ef7f3b"]];
const farve = (T, v) => { let c = T[0][1]; for (const [g, f] of T) if (v >= g) c = f; return c; };
/** Felterne som SVG. Naboer i samme farve lægges sammen til én firkant. */
function felter(C, cell, T) { const G = new Map(); for (const [x, y, v] of C) { const k = Math.round(y); (G.get(k) || G.set(k, []).get(k)).push([x, farve(T, v)]); } const ud = {}; for (const [y, L] of G) { L.sort((a, b) => a[0] - b[0]); let s = null; const luk = () => s && (ud[s.f] = (ud[s.f] || "") + `M${(s.a - cell / 2 - 5).toFixed(0)} ${(Y(y) - cell / 2 - 5).toFixed(0)}h${(s.b - s.a + cell + 10).toFixed(0)}v${cell + 10}h${-(s.b - s.a + cell + 10).toFixed(0)}z`); for (const [x, f] of L) { if (s && s.f === f && x - s.b < cell * 1.5) s.b = x; else { luk(); s = { a: x, b: x, f }; } } luk(); } return Object.entries(ud).map(([f, d]) => `<path fill="${f}" d="${d}"/>`).join(""); }
function vaeggeSVG(mv) { return (mv.walls || []).map((w) => { let g; try { g = wallGeom(w); } catch { return ""; } const t = w.thickness || 120, O = [...(w.openings || [])].sort((a, b) => a.pos - b.pos); let u = -(w.type === "int" ? 0 : t / 2), s = ""; const P = (q, k) => `${(w.x1 + g.ux * q + g.nx * k).toFixed(0)},${Y(w.y1 + g.uy * q + g.ny * k).toFixed(0)}`, stk = (a, b) => b > a && (s += `<polygon points="${P(a, -t / 2)} ${P(b, -t / 2)} ${P(b, t / 2)} ${P(a, t / 2)}" fill="#22262b"/>`); for (const o of O) { stk(u, o.pos - o.width / 2); if (o.type !== "door") s += `<line x1="${P(o.pos - o.width / 2, 0).split(",")[0]}" y1="${P(o.pos - o.width / 2, 0).split(",")[1]}" x2="${P(o.pos + o.width / 2, 0).split(",")[0]}" y2="${P(o.pos + o.width / 2, 0).split(",")[1]}" stroke="#2c7fb8" stroke-width="${Math.max(50, t * 0.3)}"/>`; u = o.pos + o.width / 2; } stk(u, g.len + (w.type === "int" ? 0 : t / 2)); return s; }).join(""); }
const kasseAf = (mv) => { const X = mv.walls.flatMap((w) => [w.x1, w.x2]), YY = mv.walls.flatMap((w) => [w.y1, w.y2]); return { x0: Math.min(...X) - 400, x1: Math.max(...X) + 400, y0: Math.min(...YY) - 400, y1: Math.max(...YY) + 400 }; };
const skala = (T, x, y, w, fs, enhed) => T.map(([v, f], i) => `<rect x="${(x + (w * i) / T.length).toFixed(0)}" y="${y}" width="${(w / T.length).toFixed(0)}" height="${fs}" fill="${f}"/><text x="${(x + (w * i) / T.length).toFixed(0)}" y="${y + fs * 2}" font-size="${(fs * 0.85).toFixed(0)}" fill="#333">${dk(v, v % 1 ? 1 : 0)}${i === T.length - 1 ? ` ${enhed} eller mere` : ""}</text>`).join("");
/** Dagslyskort over etagen. */
export function dagslysSVG(D) {
  const b = kasseAf(D.model), W = b.x1 - b.x0, fs = Math.max(230, W / 36), h = b.y1 - b.y0 + fs * 5;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${b.x0.toFixed(0)} ${Y(b.y1).toFixed(0)} ${W.toFixed(0)} ${h.toFixed(0)}" font-family="Helvetica,Arial,sans-serif" role="img" aria-label="Dagslys i rummene"><rect x="${b.x0}" y="${Y(b.y1)}" width="${W}" height="${h}" fill="#fff"/>${D.rum.map((r) => felter(r.celler, D.cell, TRIN)).join("")}${vaeggeSVG(D.model)}<g text-anchor="middle" paint-order="stroke" stroke="#fff" stroke-width="${fs * 0.28}" stroke-linejoin="round" fill="#111">${D.rum.filter((r) => r.areal > 2.5).map((r) => `<text x="${r.x.toFixed(0)}" y="${Y(r.y).toFixed(0)}" font-size="${fs}" font-weight="700">${esc(r.navn)}</text>${r.ophold ? `<text x="${r.x.toFixed(0)}" y="${(Y(r.y) + fs * 1.15).toFixed(0)}" font-size="${fs * 0.85}">${r.andel} %</text>` : ""}`).join("")}</g>${skala(TRIN, b.x0 + 400, Y(b.y0) + fs * 0.8, W * 0.72, fs * 0.8, "%")}</svg>`;
}

// ---------------- Sol ----------------
export const DAGE = [[80, "21. marts"], [172, "21. juni"], [355, "21. december"]];
const stedOf = (m) => { const f = m.site?.frame; return f?.cx ? latLonOfUtm(f.cx, f.cy) : { lat: 56.1, lon: 9.5 }; };
/** Højdekort over hus, udhuse og træer (uden udhæng, så væggene ikke skygger for sig selv). */
function hoejdekort(m, cell = 300, rand = 14000) {
  const N = nabohuse(m); if (N.length) rand = 45000;
  const s = stacked(m), P = omrids(m), X = P.map((p) => p[0]), YY = P.map((p) => p[1]), x0 = Math.min(...X) - rand, y0 = Math.min(...YY) - rand, nx = Math.ceil((Math.max(...X) + rand - x0) / cell), ny = Math.ceil((Math.max(...YY) + rand - y0) / cell), h = new Float32Array(nx * ny).fill(-1e9), T = tagTop(m), top = (s.wallHeight || 2600) + 300, U = udeplan(m), ude = (m.site?.udhuse || []).filter((u) => u.pts?.length > 2);
  let max = 0; for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const x = x0 + (i + 0.5) * cell, y = y0 + (j + 0.5) * cell; let z = -1e9; if (iPoly(P, [x, y])) z = T?.z(x, y) ?? top; for (const u of ude) if (iPoly(u.pts, [x, y])) z = Math.max(z, u.hoejde || 2600); for (const t of U.traeer || []) if (Math.hypot(t.x - x, t.y - y) < t.d * 0.42) z = Math.max(z, t.h * 0.92); h[j * nx + i] = z; if (z > max) max = z; }
  for (const q of N) { const X2 = q.pts.map((p) => p[0]), Y2 = q.pts.map((p) => p[1]), i0 = Math.max(0, Math.floor((Math.min(...X2) - x0) / cell)), i1 = Math.min(nx - 1, Math.ceil((Math.max(...X2) - x0) / cell)), j0 = Math.max(0, Math.floor((Math.min(...Y2) - y0) / cell)), j1 = Math.min(ny - 1, Math.ceil((Math.max(...Y2) - y0) / cell)); for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) if (q.h > h[j * nx + i] && iPoly(q.pts, [x0 + (i + 0.5) * cell, y0 + (j + 0.5) * cell])) { h[j * nx + i] = q.h; if (q.h > max) max = q.h; } }
  return { nx, ny, cell, x0, y0, h, max, P, N };
}
/** Soltimer på grunden den dag, og hvornår solen kommer ind i hvert rum i stuen. */
export function solplan(m, dag = 80, { cell = 600 } = {}) {
  const lavSol = Math.max(3, omgOf(m).grader * 0.7), hf = hoejdekort(m), ll = stedOf(m), north = northOf(m), opt = { n: dag, lat: ll.lat, lon: ll.lon, north, step: 0.5, mindst: lavSol }, pts = [], b = { x0: Math.min(...hf.P.map((p) => p[0])) - 8000, x1: Math.max(...hf.P.map((p) => p[0])) + 8000, y0: Math.min(...hf.P.map((p) => p[1])) - 8000, y1: Math.max(...hf.P.map((p) => p[1])) + 8000 };
  for (let y = b.y0 + cell / 2; y < b.y1; y += cell) for (let x = b.x0 + cell / 2; x < b.x1; x += cell) if (!iPoly(hf.P, [x, y]) && !hf.N.some((q) => iPoly(q.pts, [x, y]))) pts.push([x, y, 100]);
  const S = sunHours(hf, pts, opt), celler = pts.map((p, i) => [p[0], p[1], S.hours[i]]), U = udeplan(m), terr = (U.dele || []).filter((e) => e.type === "terrasse").map((e) => { const T = []; for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) T.push([e.x0 + ((e.x1 - e.x0) * (i + 0.5)) / 4, e.y0 + ((e.y1 - e.y0) * (j + 0.5)) / 4, 700]); const h = sunHours(hf, T, opt).hours; return { ...e, timer: r1(h.reduce((a, v) => a + v, 0) / h.length) }; });
  const stil = []; for (let h = 0; h < 24; h += 0.25) { const p = sunPosition({ n: dag, hour: h, lat: ll.lat, lon: ll.lon }); if (p.alt > lavSol) stil.push({ h, d: sunDir(p.alt, p.az, north), alt: p.alt }); }
  const R = rumTjek(m, 0), oh = m.roof?.overhang ?? 400, Hs = stacked(m).wallHeight || 2600, rum = R.rum.filter((r) => r.ophold).map((r) => { const ti = stil.filter(({ h, d }) => r.vinduer.some((e) => { const gl = e.dor ? DOORS[e.o.style || designOf(m).door]?.glass || 0 : 1; if (gl < 0.1) return false; const ca = d[0] * e.nx + d[1] * e.ny; if (ca < 0.12) return false; const z = (e.o.sill || 0) + e.o.height * 0.5; if (z + (oh / ca) * d[2] > Hs) return false; return !inShadow(hf, e.x + e.nx * 450, e.y + e.ny * 450, z, d); })).map((q) => q.h); return { navn: r.navn, timer: r1(ti.length * 0.25), fra: ti.length ? ti[0] : null, til: ti.length ? ti.at(-1) + 0.25 : null }; });
  return { dag, celler, cell, dagslaengde: S.dayLength, have: r1(S.hours.reduce((a, v) => a + v, 0) / Math.max(1, S.hours.length)), terrasser: terr, rum, b, model: R.model, north, traeer: U.traeer || [], P: hf.P, naboer: hf.N };
}
/** Hvilken vej skal huset vende? Prøver fire retninger og måler sol på terrassen og i stue og køkken ved jævndøgn. kan = "" når huset kan drejes. */
export function retninger(m) {
  const t0 = m.site?.frame?.theta || 0, kan = kanDrejes(m), ud = [0, 90, 180, 270].map((v) => { let x = m, fejl = kan; if (v) { const r = kan ? {} : drejHus(m, v); fejl = kan || r.fejl || ""; x = r.m || { ...m, site: { ...(m.site || {}), frame: { ...(m.site?.frame || {}), theta: t0 + (v * Math.PI) / 180 } } }; } const S = solplan(x, 80, { cell: 3000 }), op = S.rum.filter((q) => /stue|alrum|køkken/i.test(q.navn)); return { v, fejl, model: v && !fejl ? x : null, terrasse: S.terrasser[0]?.timer ?? null, ophold: op.length ? r1(op.reduce((s, q) => s + q.timer, 0) / op.length) : 0 }; });
  const p = (q) => (q.terrasse ?? 0) + q.ophold, bedst = ud.reduce((a, b) => (p(b) > p(a) + 0.8 && (kan || !b.fejl) ? b : a)); return { alle: ud, bedst, kan };
}
export const kl = (h) => { const t = Math.floor(h), q = Math.round((h - t) * 60); return `${t}${q ? "." + String(q).padStart(2, "0") : ""}`; };
export function solSVG(S) {
  const b = S.b, W = b.x1 - b.x0, fs = W / 44, a = (Math.atan2(S.north[0], S.north[1]) * 180) / Math.PI, h = b.y1 - b.y0 + fs * 3.6;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${b.x0.toFixed(0)} ${Y(b.y1).toFixed(0)} ${W.toFixed(0)} ${h.toFixed(0)}" font-family="Helvetica,Arial,sans-serif" role="img" aria-label="Soltimer på grunden"><rect x="${b.x0}" y="${Y(b.y1)}" width="${W}" height="${h}" fill="#fff"/>${felter(S.celler, S.cell, SOLTRIN)}<polygon points="${S.P.map((p) => `${p[0].toFixed(0)},${Y(p[1]).toFixed(0)}`).join(" ")}" fill="#f7f7f5"/>${vaeggeSVG(S.model)}${S.naboer.map((q) => klip(q.pts, b)).filter((p) => p.length > 2).map((p) => `<polygon points="${p.map((c) => `${c[0].toFixed(0)},${Y(c[1]).toFixed(0)}`).join(" ")}" fill="#d9dadd" stroke="#6b7076" stroke-width="50"/>`).join("")}${S.traeer.filter((t) => t.x - t.d * 0.42 > b.x0 && t.x + t.d * 0.42 < b.x1 && t.y - t.d * 0.42 > b.y0 && t.y + t.d * 0.42 < b.y1).map((t) => `<circle cx="${t.x.toFixed(0)}" cy="${Y(t.y).toFixed(0)}" r="${(t.d * 0.42).toFixed(0)}" fill="#5f7a45" fill-opacity=".45" stroke="#3d5230" stroke-width="40"/>`).join("")}${S.terrasser.map((t) => `<rect x="${t.x0}" y="${Y(t.y1)}" width="${t.x1 - t.x0}" height="${t.y1 - t.y0}" fill="none" stroke="#111" stroke-width="70" stroke-dasharray="260 160"/><text x="${(t.x0 + t.x1) / 2}" y="${Y((t.y0 + t.y1) / 2)}" font-size="${fs}" font-weight="700" text-anchor="middle" paint-order="stroke" stroke="#fff" stroke-width="${fs * 0.3}">${dk(t.timer)} timer</text>`).join("")}<g transform="translate(${b.x1 - fs * 2} ${Y(b.y1) + fs * 2.4}) rotate(${a.toFixed(1)})"><circle r="${fs * 1.3}" fill="#fff" stroke="#222" stroke-width="40"/><path d="M0 ${-fs}L${fs * 0.45} ${fs * 0.6}L0 ${fs * 0.25}L${-fs * 0.45} ${fs * 0.6}Z" fill="#222"/><text y="${-fs * 1.45}" font-size="${fs * 0.8}" text-anchor="middle" font-weight="700">N</text></g>${skala(SOLTRIN, b.x0 + fs, Y(b.y0) + fs * 0.7, W * 0.72, fs * 0.8, "timer")}</svg>`;
}

// ---------------- Klima ----------------
/** Tal fra bygningsreglementets bilag 2, tabel 7 (fra 1. juli 2025): fremstilling (A1–A3) og bortskaffelse (C3–C4). skoen: intet tal i tabellen er brugt direkte. */
export const KLIMAKILDER = [["BR18 bilag 2, tabel 7 (bekendtgørelse, 1. juli 2025)", "https://www.lovtidende.dk/api/pdf/250708"], ["BR18 §§ 297–298 og tabel 8.1", "https://www.retsinformation.dk/eli/lta/2025/271/dan/pdf"], ["BUILD levetidstabel 2021:32", "https://vbn.aau.dk/files/465276076/BUILD_Levetidstabel_version_2021.pdf"]];
const TRAE = -670 + 728;   // konstruktionstræ, kg CO2 pr. m³ (det træet har optaget, slippes igen til sidst)
/** Klimaaftryk pr. m² af ét lag → [kg CO2e, levetid, skøn]. */
export function lagKlima(l) {
  const n = String(l.navn || "").toLowerCase(), d = l.d / 1000, R = l.lambda > 0 ? d / l.lambda : 0, uld = (/kl(asse)?\.? ?30|murbatts|hulmur/.test(n) ? 1.593 : 0.821) * (R || d / 0.037), st = l.traeandel ? (l.traeandel / 100) * d * TRAE : 0;
  if (!l.d || l.cat === "air" && !/stolper/.test(n) || /luft|hulrum|afstandslister/.test(n)) return [0.05 * 0.025 * TRAE, 50];
  if (/pir/.test(n)) return [110 * d + st, 80, true];
  if (/hamp/.test(n)) return [R * 1.415 + st, 80, true];
  if (/papiruld/.test(n)) return [43.75 * d * 0.591 + st, 80];
  if (/træfiber/.test(n)) return [R * 1.415 + st, 80];
  if (/eps|flamingo|xps|isolering med fald/.test(n)) return [R * 4.38, 80];
  if (/mineraluld|glasuld|stenuld|uld|isolering/.test(n)) return [uld + st, 80];
  if (/letbeton/.test(n)) return [27.642 * (l.d / 100), 100];
  if (/porebeton/.test(n)) return [256.6 * d, 100];
  if (/kapillar|leca|letklinker|fundablok/.test(n)) return [(/fundablok|blok/.test(n) ? 196.8 : 120) * d, 100];
  if (/kalksand/.test(n)) return [230 * d, 100, true];
  if (/beton/.test(n)) return [252.7 * d, 100];
  if (/tegl|mursten|formur/.test(n) && !/tag/.test(n)) return [46.7 * (l.d / 108), 100];
  if (/vindspærre|vindgips/.test(n)) return l.d < 1 ? [0.79, 50] : [0.519 * 255 * d, 50];
  if (/vådrumsplade|gips/.test(n)) return [2.5025 * (l.d / 13), 50];
  if (/damp|membran|undertag|folie/.test(n)) return [0.791, 50];
  if (/tagpap/.test(n)) return [32.2, 40];
  if (/krydsfiner/.test(n)) return [144 * d, 60];
  if (/osb/.test(n)) return [343.9 * d, 60];
  if (/clt|massivtræ|tømmer/.test(n)) return [80 * d, 100];
  if (/fibercement|skifer/.test(n)) return [13.1 * (l.d / 8), 50, /skifer/.test(n)];
  if (/stålplade/.test(n)) return [2.782 * 7.85 * l.d, 50];
  if (/trægulv|gulvbrædder/.test(n)) return [10.62 * (Math.min(l.d, 22) / 13), 60];
  if (/klinke|flise/.test(n)) return [6.19, 50];
  if (/puds|spartel/.test(n)) return [145.3 * d, 50];
  if (/tagsten|tagplader/.test(n)) return [0, 50];   // tagbelægningen regnes for sig
  if (/spær/.test(n)) return [0, 100];               // spærene regnes ud fra spærplanen
  if (/træ|bjælke|forskalling|stolper|brædder/.test(n)) return [TRAE * d * (/bjælker|stolper/.test(n) ? 0.1 : 1), 50];
  return [60 * d, 50, true];
}
const TAGKLIMA = { tegl_roed: [16.3, 100], tegl_sort: [25.7, 100], beton: [10.27, 80], fibercement: [13.1, 50], skifer: [13.1, 80, true], zink: [21, 80, true], staal: [16.7, 60], straa: [3, 40, true], tagpap: [32.2, 40], sedum: [36, 40, true], solcelle: [150, 30, true] };
export const VARMEKLIMA = { varmepumpe: { navn: "Varmepumpe", cop: 3, f: "el" }, fjernvarme: { navn: "Fjernvarme", cop: 1, f: "fj" }, gas: { navn: "Gas", cop: 0.95, f: "gas" } };
/** Gennemsnit over 50 år fra 2027 af tabel 8.1 (kg CO2e pr. kWh). */
const EMIS = { el: [[2027, 0.0611], [2028, 0.0515], [2029, 0.042], [2030, 0.0325], [2035, 0.0291], [2040, 0.0285], [2045, 0.0261], [2050, 0.0248], [2077, 0.0248]], fj: [[2027, 0.0323], [2028, 0.0276], [2029, 0.0228], [2030, 0.0181], [2035, 0.014], [2040, 0.0134], [2045, 0.0132], [2050, 0.0132], [2077, 0.0132]], gas: [[2027, 0.113], [2028, 0.0938], [2029, 0.0748], [2030, 0.0557], [2035, 0.0554], [2050, 0.0551], [2077, 0.0551]] };
export const snitEmis = (k) => { const T = EMIS[k]; let s = 0; for (let a = 2027; a < 2077; a++) { const i = T.findIndex(([q]) => q > a) - 1, [a0, v0] = T[i], [a1, v1] = T[i + 1]; s += v0 + ((v1 - v0) * (a - a0)) / (a1 - a0); } return s / 50; };
const AAR = 50, gange = (liv) => Math.max(1, Math.ceil(AAR / liv));
export const KLIMAKRAV = [[2025, 6.7], [2027, 6.0], [2029, 5.4]];
/** Klimaaftryk over 50 år for hele huset. → { total (kg/m²/år), areal, dele: [{ navn, kg, pr }], drift, krav, ... } */
export function klima(m, { varme = m.analyse?.varme || "varmepumpe" } = {}) {
  const q = estimate(m), n = floorsOf(m), S = Object.fromEntries(buildSummary(m.build, m).map((x) => [x.part, x])), F = typedeFlader(m), dele = [], skoen = new Set();
  const lag = (L, A, navn) => { let kg = 0; for (const l of L) { const [v, liv, s] = lagKlima(l); kg += v * gange(liv) * A; if (s && v) skoen.add(l.navn); } return { navn, kg }; };
  const vaegge = (part, areal, navn) => { let kg = 0; for (const x of F.typer.filter((t) => t.del === part)) kg += lag(typeLag(x.t), x.areal, "").kg; const typet = F.typer.filter((t) => t.del === part).reduce((s, x) => s + x.areal, 0), rest = Math.max(0, areal - typet); dele.push({ navn, kg: kg + lag(layersOf(m.build, part), rest, "").kg }); };
  let garage = 0; for (let k = 0; k < n; k++) try { garage += rumTjek(m, k).rum.filter((r) => /garage/i.test(r.navn)).reduce((s, r) => s + r.areal, 0); } catch { /* uden rum */ }
  const fod = polyAreal(omrids(m)) / 1e6 || q.footprintArea, areal = Math.max(20, fod * n - garage * 0.55), C = concrete(m), R = (() => { try { return rafters(m); } catch { return null; } })(), cov = Object.keys(COVERS).find((k) => COVERS[k] === coverOf(m) || COVERS[k].navn === coverOf(m).navn) || "beton", flad = !m.roof?.type || m.roof.type === "flat", tagA = q.roofArea || (fod * 1.08) / Math.max(0.3, Math.cos((((flad ? 0 : m.roof.pitch ?? 30)) * Math.PI) / 180));
  const intA = q.intWallArea ?? Math.max(0, stacked(m).walls.filter((w) => w.type === "int").reduce((s, w) => { try { return s + (wallGeom(w).len * (w.h || stacked(m).wallHeight || 2600)) / 1e6 - (w.openings || []).reduce((a, o) => a + (o.width * o.height) / 1e6, 0); } catch { return s; } }, 0));
  dele.push({ navn: "Fundament", kg: C.fundament * 252.7 + C.sokkelblokke * 196.8 });
  dele.push(lag(S.floor.layers, fod, "Gulv mod jord")); vaegge("ext", q.extWallArea, "Ydervægge"); vaegge("int", intA, "Indervægge");
  if (n > 1) dele.push({ navn: "Etagedæk", kg: fod * (n - 1) * (0.045 * TRAE + 2.7 * 0.821 + 2 * 2.5 + 18) });
  { const L = S.roof.layers.filter((l) => !(flad && /tagpap/i.test(l.navn))), T = TAGKLIMA[cov] || TAGKLIMA.beton, sp = R?.dim ? (R.lbm * R.dim[0] * R.dim[1]) / 1e6 : fod * 0.02; if (T[2]) skoen.add(COVERS[cov].navn); dele.push({ navn: "Tag og loft", kg: lag(L, tagA, "").kg + T[0] * gange(T[1]) * tagA + sp * TRAE }); }
  const inde = stacked(m).walls.filter((w) => w.type === "int").flatMap((w) => w.openings || []).filter((o) => o.type === "door" && !o.open).length, ude = stacked(m).walls.filter((w) => w.type !== "int").flatMap((w) => w.openings || []).filter((o) => o.type === "door"), glasD = ude.filter((o) => (DOORS[o.style || designOf(m).door]?.glass || 0) > 0.6), masD = ude.filter((o) => !glasD.includes(o));
  dele.push({ navn: "Vinduer og døre", kg: (q.windowArea + glasD.reduce((s, o) => s + (o.width * o.height) / 1e6, 0)) * (73.9 + 40) + masD.reduce((s, o) => s + 256 * Math.max(1, o.width / 1000), 0) + inde * 30 });
  dele.push({ navn: "Varme, vand, el og ventilation", kg: 0.5 * areal * AAR, skoen: true });
  // Drift: varmetab gennem klimaskærm + ventilation − gratis varme fra sol og mennesker + varmt vand
  const HL = heatLoss(m), vent = areal * 0.3 * 1.21 * 0.0697 * 1000 * 0.25, behov = Math.max(areal * 12, HL.kwh + vent - areal * 25), vand = areal * 13, V = VARMEKLIMA[varme] || VARMEKLIMA.varmepumpe, el = areal * 2.5, drift = (((behov + vand) / V.cop) * snitEmis(V.f) + el * snitEmis("el")) * AAR;
  const mat = dele.reduce((s, x) => s + x.kg, 0), f = areal * AAR, ud = dele.map((x) => ({ ...x, pr: x.kg / f })).sort((a, b) => b.pr - a.pr);
  return { total: r2((mat + drift) / f), materialer: r2(mat / f), drift: r2(drift / f), ton: r1((mat + drift) / 1000), areal: r1(areal), dele: ud, kwh: Math.round((behov + vand) / areal), varme, krav: KLIMAKRAV[0][1], ok: (mat + drift) / f <= KLIMAKRAV[0][1], skoen: [...skoen] };
}
/** Andre opbygninger, regnet igennem på netop dette hus. Bedste besparelse først. */
export function klimaForslag(m) {
  const nu = klima(m), b = { ...DEFAULT_BUILD, ...(m.build || {}) }, pris = (x) => { try { return takeoff(x, estimate(x)).total * 1.25; } catch { return null; } }, p0 = pris(m), ud = [];
  const proev = (id, navn, lav) => { let x; try { x = lav(); if (!x) return; const k = klima(x), du = ["ext", "roof", "floor"].some((q) => { const a = uOf(x.build, q); return a.ok === false && uOf(m.build, q).ok !== false; }), p = pris(x); if (k.total < nu.total - 0.04) ud.push({ id, navn, model: x, total: k.total, spar: r2(nu.total - k.total), pris: p0 && p ? Math.round((p - p0) / 1000) * 1000 : null, advarsel: du ? "Isoleringen skal være tykkere for at holde kravet" : id === "gulv" ? "Krybekælderen skal være ventileret og sikret mod fugt" : "" }); } catch { /* kan ikke lade sig gøre på dette hus */ } };
  const egne = (m.walls || []).some((w) => w.type !== "int" && w.vt);
  if (!egne) { if (b.ext !== "traeskelet") proev("ext-trae", "Ydervægge i træskelet med træfacade", () => applyBuild(m, { ext: "traeskelet" })); if (!["letbeton", "traeskelet", "clt"].includes(b.ext)) proev("ext-let", "Letbeton med isolering og puds i stedet for murede ydervægge", () => applyBuild(m, { ext: "letbeton" })); }
  if (b.floor !== "traebjaelke") proev("gulv", "Trædæk over krybekælder i stedet for beton på jord", () => applyBuild(m, { floor: "traebjaelke" }));
  if (m.roof?.type && m.roof.type !== "flat" && (m.roof.pitch ?? 30) >= 15) proev("tag", "Tagsten i beton", () => ({ ...m, design: { ...(m.design || {}), cover: "beton" } }));
  if (nu.varme !== "fjernvarme") proev("fjv", "Fjernvarme i stedet for " + VARMEKLIMA[nu.varme].navn.toLowerCase(), () => ({ ...m, analyse: { ...(m.analyse || {}), varme: "fjernvarme" } }));
  return { nu, forslag: ud.sort((a, b) => b.spar - a.spar) };
}

/** Klimaaftrykket som tegning til tegningssættet (mm på arket). */
export function klimaSVG(m) {
  const { nu: K, forslag } = klimaForslag(m), D = [...K.dele, { navn: "Strøm og varme i 50 år", pr: K.drift }].sort((a, b) => b.pr - a.pr), mx = Math.max(...D.map((d) => d.pr), 0.01), W = 360, y0 = 62, T = (x, y, t, s = 4, o = "") => `<text x="${x}" y="${y}" font-size="${s}" ${o}>${esc(t)}</text>`, h = y0 + D.length * 11 + 24 + Math.min(4, forslag.length) * 8 + 16, H0 = Math.max(K.total, K.krav) * 1.15;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${h}" font-family="Helvetica,Arial,sans-serif" fill="#111"><rect width="${W}" height="${h}" fill="#fff"/>${T(0, 8, `${dk(K.total, 1)} kg CO2 pr. m² pr. år. Grænsen for enfamiliehuse er ${dk(K.krav, 1)}.`, 7, 'font-weight="700"')}${T(0, 18, `${dk(K.ton, 0)} ton i alt over 50 år. ${dk(K.areal, 0)} m² er regnet med. Varme: ${VARMEKLIMA[K.varme].navn.toLowerCase()}, ca. ${K.kwh} kWh pr. m² om året.`)}<rect x="0" y="28" width="${W}" height="9" fill="#e6e8ea"/><rect x="0" y="28" width="${((K.total / H0) * W).toFixed(1)}" height="9" fill="${K.ok ? "#2f9e62" : "#c0392b"}"/><line x1="${((K.krav / H0) * W).toFixed(1)}" x2="${((K.krav / H0) * W).toFixed(1)}" y1="25" y2="40" stroke="#111" stroke-width="0.7"/>${T(((K.krav / H0) * W).toFixed(1), 46, `Grænse ${dk(K.krav, 1)}`, 3.5, 'text-anchor="middle"')}${D.map((d, i) => `${T(0, y0 + i * 11 + 5, d.navn)}<rect x="110" y="${y0 + i * 11}" width="${Math.max(0.5, (d.pr / mx) * 200).toFixed(1)}" height="6.5" fill="#1f6fa8"/>${T(W, y0 + i * 11 + 5, dk(d.pr, 2), 4, 'text-anchor="end" font-weight="700"')}`).join("")}${forslag.length ? T(0, y0 + D.length * 11 + 12, "Det kan sænke aftrykket", 5, 'font-weight="700"') + forslag.slice(0, 4).map((f, i) => T(0, y0 + D.length * 11 + 21 + i * 8, `${f.navn}: ${dk(K.total, 1)} bliver til ${dk(f.total, 1)}`)).join("") : ""}${T(0, h - 3, "Overslag efter BR18 bilag 2, tabel 7 og 8.1. Transport og byggeplads er ikke med. Kan ikke bruges som dokumentation til kommunen.", 3.5, 'fill="#8a2b20"')}</svg>`;
}

// ---------------- Modeltjek ----------------
const rumOf = (m) => { try { return detectRooms(m); } catch { return []; } };
const LOES = /^(taeppe|pendel|loftlampe|spot|lampe|gardin|billede|trappe)/, HOEJ = 100;
const boks = (t) => { const c = CATALOG[t.type] || {}, a = (((t.rot || 0) % 180) + 180) % 180, w = t.w || c.w || 500, d = t.d || c.d || 500, q = a > 45 && a < 135; return { x0: t.x - (q ? d : w) / 2, x1: t.x + (q ? d : w) / 2, y0: t.y - (q ? w : d) / 2, y1: t.y + (q ? w : d) / 2, h: t.h || c.h || 700 }; };
const faelles = (a, b) => [Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0), Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0)];
/**
 * Går modellen igennem som en kollisionskontrol: møbler foran døre og vinduer, ting oven i hinanden eller inde i vægge, vægge der rammer et vindue,
 * døre der slår sammen, rum uden dør, og bad på 1. sal uden vådrum under. → [{ id, k, x, y, slem, titel, tekst, ret? }]
 */
export function modeltjek(m) {
  const ud = [], n = floorsOf(m), add = (k, x, y, slem, titel, tekst, ret = null) => ud.push({ id: ud.length + 1, k, x, y, slem, titel, tekst, ret }), navn = (t) => t.navn || CATALOG[t.type]?.navn || "Møbel";
  const T0 = rumTjek(m, 0);
  for (let k = 0; k < n; k++) {
    const T = k ? rumTjek(m, k) : T0, mv = T.model, its = itemsOn(m, k).filter((t) => CATALOG[t.type] && !LOES.test(t.type) && !((t.rot || 0) % 90)).map((t) => ({ t, b: boks(t) })), rumVed = (x, y) => T.rum.find((r) => iRum(r.r, x, y, 40))?.navn;
    const vg = (mv.walls || []).map((w, wi) => { let g; try { g = wallGeom(w); } catch { return null; } return { w, wi, g, t: w.thickness || 120 }; }).filter(Boolean);
    const doere = vg.flatMap(({ w, wi, g, t }) => (w.openings || []).map((o, oi) => ({ o, oi, wi, w, g, t, x: w.x1 + g.ux * o.pos, y: w.y1 + g.uy * o.pos })).filter((q) => q.o.type === "door"));
    for (const { t, b } of its) {
      for (const q of doere) { if (q.o.style === "garage") continue; const l = q.o.width / 2 - 40, dz = q.t / 2 + 550, z = { x0: q.x - Math.abs(q.g.ux) * l - Math.abs(q.g.uy) * dz, x1: q.x + Math.abs(q.g.ux) * l + Math.abs(q.g.uy) * dz, y0: q.y - Math.abs(q.g.uy) * l - Math.abs(q.g.ux) * dz, y1: q.y + Math.abs(q.g.uy) * l + Math.abs(q.g.ux) * dz }, [a, c] = faelles(b, z); if (a > 120 && c > 120) { add(k, t.x, t.y, 2, `${navn(t)} spærrer en dør`, `Der er under 55 cm fri plads foran døren${rumVed(t.x, t.y) ? ` i ${rumVed(t.x, t.y).toLowerCase()}` : ""}.`, !k && t.id != null && flytFraDoer(m, t.id, rumOf(m)) ? { art: "flyt", id: t.id, tekst: "Flyt møblet væk fra døren" } : null); break; } }
      for (const q of vg) { if (q.w.type === "int") continue; const s = -outwardSign(q.w, mv); for (const [oi, o] of (q.w.openings || []).entries()) { if (o.type === "door") continue; const x = q.w.x1 + q.g.ux * o.pos + q.g.nx * s * (q.t / 2 + 150), y = q.w.y1 + q.g.uy * o.pos + q.g.ny * s * (q.t / 2 + 150), z = { x0: x - Math.abs(q.g.ux) * o.width / 2 - Math.abs(q.g.uy) * 150, x1: x + Math.abs(q.g.ux) * o.width / 2 + Math.abs(q.g.uy) * 150, y0: y - Math.abs(q.g.uy) * o.width / 2 - Math.abs(q.g.ux) * 150, y1: y + Math.abs(q.g.uy) * o.width / 2 + Math.abs(q.g.ux) * 150 }, [a, c] = faelles(b, z), l = Math.abs(q.g.ux) > 0.7 ? a : c; if (a > 40 && c > 40 && l > 250 && b.h > (o.sill || 0) + HOEJ) { const kok = /^koekken|^komfur|^opvask/.test(t.type), top = (o.sill || 0) + o.height, kan = kok && top - 1000 >= 400; add(k, x, y, kok ? 2 : 1, `${navn(t)} står foran et vindue`, kok ? `Vinduet begynder ${Math.round((o.sill || 0) / 10)} cm over gulvet, men bordet er ${Math.round(b.h / 10)} cm højt.` : `Møblet dækker ${Math.round((b.h - (o.sill || 0)) / 10)} cm af vinduet.`, kan ? { art: "brystning", k, wi: q.wi, oi, sill: 1000, tekst: "Hæv vinduets underkant til 100 cm" } : null); } } }
      for (const q of vg) { if (Math.abs(q.g.ux) > 0.02 && Math.abs(q.g.uy) > 0.02) continue; const z = { x0: Math.min(q.w.x1, q.w.x2) - (Math.abs(q.g.uy) > 0.5 ? q.t / 2 : 0), x1: Math.max(q.w.x1, q.w.x2) + (Math.abs(q.g.uy) > 0.5 ? q.t / 2 : 0), y0: Math.min(q.w.y1, q.w.y2) - (Math.abs(q.g.ux) > 0.5 ? q.t / 2 : 0), y1: Math.max(q.w.y1, q.w.y2) + (Math.abs(q.g.ux) > 0.5 ? q.t / 2 : 0) }, [a, c] = faelles(b, z), ind = Math.min(a, c); if (a > 0 && c > 0 && ind > 70) { add(k, t.x, t.y, 2, `${navn(t)} går ind i en væg`, `Det stikker ${Math.round(ind / 10)} cm ind i væggen.`); break; } }
    }
    for (let i = 0; i < its.length; i++) for (let j = i + 1; j < its.length; j++) { const [a, c] = faelles(its[i].b, its[j].b); if (a > 90 && c > 90 && !(/bord/.test(its[i].t.type + its[j].t.type) && /stol|sofa/.test(its[i].t.type + its[j].t.type))) add(k, (its[i].t.x + its[j].t.x) / 2, (its[i].t.y + its[j].t.y) / 2, 1, `${navn(its[i].t)} og ${navn(its[j].t).toLowerCase()} står oven i hinanden`, `De overlapper ${Math.round(Math.min(a, c) / 10)} cm.`); }
    // En indervæg, der rammer midt i et vindue eller en dør
    for (const q of vg) { if (q.w.type !== "int") continue; for (const p of [[q.w.x1, q.w.y1], [q.w.x2, q.w.y2]]) for (const e of vg) { if (e === q) continue; const u = (p[0] - e.w.x1) * e.g.ux + (p[1] - e.w.y1) * e.g.uy, v = Math.abs((p[0] - e.w.x1) * e.g.uy - (p[1] - e.w.y1) * e.g.ux); if (v > e.t / 2 + 80 || u < 0 || u > e.g.len) continue; const o = (e.w.openings || []).find((z) => !z.open && Math.abs(z.pos - u) < z.width / 2 + q.t / 2 - 30); if (o) add(k, p[0], p[1], 2, `En væg rammer ${o.type === "door" ? "en dør" : "et vindue"}`, "Flyt væggen eller åbningen, så der er væg på begge sider."); } }
    for (let i = 0; i < doere.length; i++) for (let j = i + 1; j < doere.length; j++) { const a = doere[i], c = doere[j]; if (a.o.open || c.o.open || /skyde|garage/.test((a.o.style || "") + (c.o.style || ""))) continue; if (a.w !== c.w && Math.abs(a.g.ux * c.g.ux + a.g.uy * c.g.uy) < 0.3 && Math.hypot(a.x - c.x, a.y - c.y) < (a.o.width + c.o.width) * 0.42) add(k, (a.x + c.x) / 2, (a.y + c.y) / 2, 1, "To døre kan slå sammen", "De sidder i samme hjørne. Hæng den ene i modsat side, eller vælg en skydedør."); }
    for (const r of T.rum) { if (r.areal < 1.5) continue; const doer = doere.some((q) => [1, -1].some((s) => iRum(r.r, q.x + q.g.nx * s * (q.t / 2 + 150), q.y + q.g.ny * s * (q.t / 2 + 150), 60))); if (!doer) add(k, r.x, r.y, 2, `${r.navn} har ingen dør`, "Der er ingen vej ind i rummet på tegningen."); if (r.ophold && !r.vinduer.length && !r.aabent) add(k, r.x, r.y, 2, `${r.navn} har intet vindue`, "Et opholdsrum skal have dagslys og udsyn (BR18 §§ 378–379)."); }
    if (k) for (const r of T.rum.filter((q) => /bad|toilet|wc/i.test(q.navn))) { const under = T0.rum.filter((q) => /bad|toilet|wc|bryggers|køkken/i.test(q.navn)), naer = under.some((q) => (q.r.dele || [q.r.bbox]).some((b) => r.x > b.x0 - 1500 && r.x < b.x1 + 1500 && r.y > b.y0 - 1500 && r.y < b.y1 + 1500)); if (!naer) add(k, r.x, r.y, 1, `${r.navn} på ${levelName(k).toLowerCase()} ligger ikke over et rum med afløb`, "Rørene skal føres vandret gennem etagedækket. Det koster mere og kan give støj."); }
  }
  return ud.sort((a, b) => b.slem - a.slem || a.k - b.k).map((q, i) => ({ ...q, id: i + 1 }));
}
/** Udfør en rettelse fra modeltjekket. Overkanten af vinduet bliver, hvor den er. */
export function retFejl(m, ret) { if (ret?.art === "flyt") return flytFraDoer(m, ret.id, rumOf(m)) || m; if (ret?.art !== "brystning") return m; const x = JSON.parse(JSON.stringify(m)), W = ret.k ? x.levels[ret.k].walls : x.walls, o = W?.[ret.wi]?.openings?.[ret.oi]; if (!o) return m; const top = (o.sill || 0) + o.height; o.sill = ret.sill; o.height = top - ret.sill; return x; }
export function tjekSVG(m, L, k = 0) {
  const mv = k ? levelView(m, k) : m, b = kasseAf(mv), W = b.x1 - b.x0, fs = Math.max(260, W / 40), its = itemsOn(m, k).filter((t) => CATALOG[t.type]);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${b.x0.toFixed(0)} ${Y(b.y1).toFixed(0)} ${W.toFixed(0)} ${(b.y1 - b.y0).toFixed(0)}" font-family="Helvetica,Arial,sans-serif" role="img" aria-label="Fundene vist på planen"><rect x="${b.x0}" y="${Y(b.y1)}" width="${W}" height="${b.y1 - b.y0}" fill="#fff"/>${its.map((t) => { const q = boks(t); return `<rect x="${q.x0}" y="${Y(q.y1)}" width="${q.x1 - q.x0}" height="${q.y1 - q.y0}" fill="#eef0f2" stroke="#a9b0b8" stroke-width="18"/>`; }).join("")}${vaeggeSVG(mv)}${L.filter((q) => q.k === k).map((q) => `<g data-fund="${q.id}"><circle cx="${q.x.toFixed(0)}" cy="${Y(q.y).toFixed(0)}" r="${fs}" fill="${q.slem > 1 ? "#c0392b" : "#b7791f"}" stroke="#fff" stroke-width="${fs * 0.14}"/><text x="${q.x.toFixed(0)}" y="${(Y(q.y) + fs * 0.4).toFixed(0)}" font-size="${fs * 1.15}" font-weight="700" fill="#fff" text-anchor="middle">${q.id}</text></g>`).join("")}</svg>`;
}

// ---------------- Nøgletal og varianter ----------------
/** De tal, varianter sammenlignes på. */
export function noegle(m) {
  const n = floorsOf(m), D = Array.from({ length: n }, (_, k) => dagslys(m, k, { cell: 450 })).flatMap((d) => d.rum).filter((r) => r.ophold), K = klima(m), F = modeltjek(m); let S = null, pris = null; try { S = solplan(m, 80, { cell: 1500 }); } catch { /* uden omrids */ } try { pris = Math.round((takeoff(m, estimate(m)).total * 1.25) / 1000) * 1000; } catch { /* uden priser */ }
  const A = D.reduce((s, r) => s + r.areal, 0) || 1;
  return { areal: r1((polyAreal(omrids(m)) / 1e6) * n), dagslys: Math.round(D.reduce((s, r) => s + r.andel * r.areal, 0) / A), moerke: D.filter((r) => !r.ok).length, klima: K.total, kwh: K.kwh, sol: S?.terrasser[0]?.timer ?? null, have: S?.have ?? null, fejl: F.filter((q) => q.slem > 1).length, pris };
}
const uden = (m) => { const { varianter, ...x } = m; return x; };
export const MAKS_VARIANTER = 4;
export function gemVariant(m, navn) { const L = [...(m.varianter || [])]; if (L.length >= MAKS_VARIANTER) throw new Error(`Der er plads til ${MAKS_VARIANTER} varianter. Slet en først.`); L.push({ id: `v${Date.now().toString(36)}${L.length}`, navn: String(navn || `Variant ${L.length + 1}`).slice(0, 40), tal: noegle(m), model: JSON.parse(JSON.stringify(uden(m))) }); return { ...m, varianter: L }; }
export const sletVariant = (m, id) => ({ ...m, varianter: (m.varianter || []).filter((v) => v.id !== id) });
/** Skift til en variant. De andre varianter følger med. */
export function brugVariant(m, id) { const v = (m.varianter || []).find((x) => x.id === id); return v ? { ...JSON.parse(JSON.stringify(v.model)), varianter: m.varianter } : m; }
/** Hvilken del af analysen handler teksten om? null = ingen. */
export function faneFraTekst(t) { const s = String(t).toLowerCase(); return /dagslys|nok lys|lyst nok|mørkt|mørke rum/.test(s) ? "lys" : /soltimer|sol på|sol i |skygge/.test(s) ? "sol" : /klimaaftryk|klima|co2|co₂|lca/.test(s) ? "klima" : /modeltjek|kollision|fejl i (?:modellen|huset|tegningen)|tjek modellen/.test(s) ? "tjek" : /variant|bedste løsning|optim[eé]r/.test(s) ? "var" : /analys/.test(s) ? "overblik" : null; }
