// Tegn frit med pen, finger eller mus – Jarvis retter stregen op og forstår, hvad den skal være:
//   lige streg            → væg (indervæg inde i huset, ellers ydervæg)
//   streg med knæk        → flere vægge i træk
//   lukket runding/firkant→ et rum (fire vægge)
//   kort streg på tværs af en væg → dør
//   streg langs en væg    → vindue i den bredde
//   kruseduller hen over noget    → slet det
// Ren geometri uden skærm. Mål i mm; `px` er, hvor mange mm ét skærmpunkt svarer til lige nu (så tolerancer følger zoom).
import { wallGeom } from "./cad.js";
import * as E from "./cad-edit.js";

const R = (v, n = 50) => Math.round(v / n) * n;
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const dk = (mm) => (mm / 1000).toFixed(2).replace(".", ",").replace(/0$/, "");

/** Ramer–Douglas–Peucker: fjern rystelser, behold knæk. */
export function forenkl(pts, eps) {
  if (pts.length < 3) return pts.slice();
  const [a, b] = [pts[0], pts[pts.length - 1]], L = dist(a, b) || 1;
  let im = 0, dm = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const d = dist(a, b) < 1 ? dist(pts[i], a) : Math.abs((b[0] - a[0]) * (a[1] - pts[i][1]) - (a[0] - pts[i][0]) * (b[1] - a[1])) / L;
    if (d > dm) { dm = d; im = i; }
  }
  if (dm <= eps) return [a, b];
  return [...forenkl(pts.slice(0, im + 1), eps).slice(0, -1), ...forenkl(pts.slice(im), eps)];
}

function boks(pts) { let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const [x, y] of pts) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); } return { x0, y0, x1, y1, w: x1 - x0, h: y1 - y0 }; }
function laengde(pts) { let l = 0; for (let i = 1; i < pts.length; i++) l += dist(pts[i], pts[i - 1]); return l; }
// Hvor mange gange vender stregen om langs en akse (kruseduller vender mange gange)
function vendinger(pts, k, min) { let n = 0, ret = 0, sidst = pts[0][k]; for (const p of pts) { const d = p[k] - sidst; if (Math.abs(d) < min) continue; const r = Math.sign(d); if (ret && r !== ret) n++; ret = r; sidst = p[k]; } return n; }
function husBoks(m) { const y = (m?.walls || []).filter((w) => w.type !== "int"); return y.length ? boks(y.flatMap((w) => [[w.x1, w.y1], [w.x2, w.y2]])) : null; }
const inde = (b, p, luft = 0) => !!b && p[0] > b.x0 + luft && p[0] < b.x1 - luft && p[1] > b.y0 + luft && p[1] < b.y1 - luft;
const lodret = (w) => Math.abs(w.x1 - w.x2) < Math.abs(w.y1 - w.y2);

// Læg et punkt på en væglinje tæt ved (så en ny væg rammer den gamle præcist), ellers på 50 mm
function paaVaeg(m, p, tol) {
  let q = [R(p[0]), R(p[1])], bd = tol;
  for (const w of m?.walls || []) for (const e of [[w.x1, w.y1], [w.x2, w.y2]]) { const d = dist(e, p); if (d < bd) { bd = d; q = e.slice(); } }
  if (bd < tol) return q;
  for (const w of m?.walls || []) {
    let g; try { g = wallGeom(w); } catch { continue; }
    const t = (p[0] - w.x1) * g.ux + (p[1] - w.y1) * g.uy; if (t < -tol || t > g.len + tol) continue;
    const d = Math.abs((p[0] - w.x1) * g.nx + (p[1] - w.y1) * g.ny);
    if (d < bd) { bd = d; q = lodret(w) ? [w.x1, R(p[1])] : [R(p[0]), w.y1]; }
  }
  return q;
}

/**
 * Forstå en frihåndsstreg. pts: [[x, y], ...] i mm. Returnerer null (forstod den ikke) eller ét af:
 *   { slags: "vaeg", a, b, type }  { slags: "kaede", pts, type, lukket }  { slags: "rum", a, b, type }
 *   { slags: "doer", i, pos }      { slags: "vindue", i, pos, bredde }    { slags: "slet", vaegge: [i], aabninger: [[i, j]] }
 */
export function genkend(pts, m, { px = 10, skraa = false } = {}) {
  if (!Array.isArray(pts) || pts.length < 2) return null;
  const L = laengde(pts), b = boks(pts), diag = Math.hypot(b.w, b.h);
  if (L < 14 * px) return null;
  const hus = husBoks(m), tol = 16 * px;

  // 1. Kruseduller = slet
  // En vending tæller kun, når den er stor i forhold til hele stregen – ellers ville en rystet hånd ligne kruseduller
  const vend = Math.max(vendinger(pts, 0, Math.max(5 * px, 0.3 * b.w)), vendinger(pts, 1, Math.max(5 * px, 0.3 * b.h)));
  if (vend >= 3 && L > 2.4 * diag) {
    const aabninger = [], vaegge = [];
    (m?.walls || []).forEach((w, i) => {
      let g; try { g = wallGeom(w); } catch { return; }
      (w.openings || []).forEach((o, j) => { const c = [w.x1 + g.ux * o.pos, w.y1 + g.uy * o.pos]; if (inde({ x0: b.x0 - tol / 2, y0: b.y0 - tol / 2, x1: b.x1 + tol / 2, y1: b.y1 + tol / 2 }, c)) aabninger.push([i, j]); });
      let kryds = 0; for (let k = 1; k < pts.length; k++) { const s0 = (pts[k - 1][0] - w.x1) * g.nx + (pts[k - 1][1] - w.y1) * g.ny, s1 = (pts[k][0] - w.x1) * g.nx + (pts[k][1] - w.y1) * g.ny; if (s0 * s1 >= 0) continue; const f = s0 / (s0 - s1), t = (pts[k - 1][0] + (pts[k][0] - pts[k - 1][0]) * f - w.x1) * g.ux + (pts[k - 1][1] + (pts[k][1] - pts[k - 1][1]) * f - w.y1) * g.uy; if (t >= 0 && t <= g.len) kryds++; }
      if (kryds >= 2) vaegge.push(i);
    });
    if (aabninger.length) return { slags: "slet", vaegge: [], aabninger };   // kruseduller på et vindue fjerner vinduet, ikke væggen
    return vaegge.length ? { slags: "slet", vaegge, aabninger: [] } : null;
  }

  // 2. Lukket figur = rum
  if (dist(pts[0], pts[pts.length - 1]) < Math.max(0.22 * L, 2 * tol) && L > 2.2 * Math.max(b.w, b.h) && Math.min(b.w, b.h) > Math.max(600, 3 * tol)) {
    const a = paaVaeg(m, [b.x0, b.y0], tol), c = paaVaeg(m, [b.x1, b.y1], tol);
    if (Math.abs(c[0] - a[0]) < 600 || Math.abs(c[1] - a[1]) < 600) return null;
    return { slags: "rum", a, b: c, type: inde(hus, [(a[0] + c[0]) / 2, (a[1] + c[1]) / 2]) ? "int" : "ext" };
  }

  // 3. Ret stregen op: knæk findes, og hvert stykke lægges vandret eller lodret
  const hj = forenkl(pts, Math.max(7 * px, 0.05 * diag));
  const led = [];   // [akse (0 = vandret, 1 = lodret), slutkoordinat]
  for (let i = 1; i < hj.length; i++) {
    const dx = hj[i][0] - hj[i - 1][0], dy = hj[i][1] - hj[i - 1][1], k = Math.abs(dx) >= Math.abs(dy) ? 0 : 1;
    if (led.length && led[led.length - 1][0] === k) led[led.length - 1][1] = hj[i][k]; else led.push([k, hj[i][k]]);
  }
  const start = hj[0], ud = [[start[0], start[1]]];
  for (const [k, v] of led) { const p = ud[ud.length - 1].slice(); p[k] = v; ud.push(p); }
  // Meget korte stykker (en hale i enden af stregen) tæller ikke
  let rene = ud.filter((p, i) => i === 0 || dist(p, ud[i - 1]) >= Math.max(250, 8 * px));
  if (rene.length < 2) return null;

  // Skrå vægge slået til: en lige streg, der tydeligt ikke er vandret eller lodret, beholder sin vinkel (15° ad gangen)
  if (skraa && hj.length === 2) {
    const [p0, q0] = hj, v = ((Math.atan2(q0[1] - p0[1], q0[0] - p0[0]) * 180) / Math.PI + 360) % 360, n = Math.round(v / 15) * 15;
    if (n % 90 !== 0 && dist(p0, q0) >= 600) { const a = paaVaeg(m, p0, tol), L = R(dist(p0, q0), 50), r = (n * Math.PI) / 180, b = [Math.round(a[0] + Math.cos(r) * L), Math.round(a[1] + Math.sin(r) * L)];
      return { slags: "vaeg", a, b, skraa: true, type: inde(hus, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], -tol) ? "int" : "ext" }; }
  }
  if (rene.length === 2) {
    const [p, q] = rene, len = dist(p, q), vandret = Math.abs(q[0] - p[0]) >= Math.abs(q[1] - p[1]), midt = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
    for (const [i, w] of (m?.walls || []).entries()) {
      let g; try { g = wallGeom(w); } catch { continue; }
      const T = (w.thickness || 300) / 2 + tol * 0.6, af = (z) => Math.abs((z[0] - w.x1) * g.nx + (z[1] - w.y1) * g.ny), t = (z) => (z[0] - w.x1) * g.ux + (z[1] - w.y1) * g.uy;
      // Langs væggen og oven på den = vindue
      if (lodret(w) !== vandret && af(p) < T && af(q) < T && Math.min(t(p), t(q)) > -tol && Math.max(t(p), t(q)) < g.len + tol && len >= 350) {
        const bredde = Math.max(400, Math.min(4000, R(len, 100)));
        return { slags: "vindue", i, pos: Math.round(t(midt)), bredde };
      }
      // Kort streg tværs over væggen = dør
      if (lodret(w) === vandret && len <= Math.max(1700, 70 * px) && af(midt) < len * 0.3 && t(midt) > 0 && t(midt) < g.len) return { slags: "doer", i, pos: Math.round(t(midt)) };
    }
    const a = paaVaeg(m, p, tol), c0 = paaVaeg(m, q, tol), c = vandret ? [c0[0], a[1]] : [a[0], c0[1]];
    if (dist(a, c) < 300) return null;
    return { slags: "vaeg", a, b: c, type: inde(hus, [(a[0] + c[0]) / 2, (a[1] + c[1]) / 2], -tol) ? "int" : "ext" };
  }

  // Flere stykker i træk. Første punkt lægges på en væg tæt ved, resten følger akserne.
  const k0 = paaVaeg(m, rene[0], tol), flyt = [k0[0] - rene[0][0], k0[1] - rene[0][1]];
  rene = rene.map((p) => [R(p[0] + flyt[0]), R(p[1] + flyt[1])]); rene[0] = k0;
  const lukket = rene.length >= 4 && dist(rene[0], rene[rene.length - 1]) < Math.max(3 * tol, 0.12 * L);
  if (lukket) { const n = rene.length - 1, a0 = rene[0]; if (Math.abs(rene[n][0] - rene[n - 1][0]) < 1) { rene[n] = [rene[n][0], a0[1]]; rene.push(a0.slice()); } else { rene[n] = [a0[0], rene[n][1]]; rene.push(a0.slice()); } rene = rene.filter((p, i) => i === 0 || dist(p, rene[i - 1]) > 1); }
  else { const n = rene.length - 1, e = paaVaeg(m, rene[n], tol), k = Math.abs(rene[n][0] - rene[n - 1][0]) < 1 ? 1 : 0; rene[n][k] = e[k]; }
  const mid = [rene.reduce((s, p) => s + p[0], 0) / rene.length, rene.reduce((s, p) => s + p[1], 0) / rene.length];
  return { slags: "kaede", pts: rene, lukket, type: inde(hus, mid) ? "int" : "ext" };
}

/**
 * Udfør det, stregen blev forstået som. Returnerer { m, tekst }. Kaster en fejl med en almindelig sætning, hvis det ikke kan lade sig gøre.
 * `vaeg(m, a, b, type)` og `firkant(m, a, b, type)` kan gives med, så tegnefladen bruger sine egne vægtyper.
 */
export function udfoer(m, g, { vaeg = (mm, a, b, type, opt) => E.addWall(mm, a, b, type, undefined, opt), firkant = E.addRect } = {}) {
  if (!g) throw new Error("Det forstod jeg ikke – tegn en streg, en firkant eller en kort streg hen over en væg.");
  if (g.slags === "vaeg") return { m: vaeg(m, g.a, g.b, g.type, g.skraa ? { skraa: true } : undefined), tekst: `${g.type === "int" ? "Indervæg" : "Ydervæg"} ${dk(dist(g.a, g.b))} m` };
  if (g.slags === "kaede") { let n = m, antal = 0; for (let i = 1; i < g.pts.length; i++) { if (dist(g.pts[i], g.pts[i - 1]) < E.MIN_WALL) continue; n = vaeg(n, g.pts[i - 1], g.pts[i], g.type); antal++; } if (!antal) throw new Error("Stregen var for kort til en væg."); return { m: n, tekst: `${antal} ${g.type === "int" ? "indervægge" : "ydervægge"}${g.lukket ? " – lukket" : ""}` }; }
  if (g.slags === "rum") return { m: firkant(m, g.a, g.b, g.type), tekst: `Rum ${dk(Math.abs(g.b[0] - g.a[0]))} × ${dk(Math.abs(g.b[1] - g.a[1]))} m` };
  if (g.slags === "doer") return { m: E.addOpening(m, g.i, g.pos, "door", { width: 900 }), tekst: "Dør 90 cm" };
  if (g.slags === "vindue") return { m: E.addOpening(m, g.i, g.pos, "window", { width: g.bredde }), tekst: `Vindue ${Math.round(g.bredde / 10)} cm` };
  if (g.slags === "slet") {
    let n = m;
    for (const [i, j] of [...g.aabninger].sort((x, y) => y[0] - x[0] || y[1] - x[1])) n = E.removeOpening(n, i, j);
    for (const i of [...g.vaegge].sort((x, y) => y - x)) n = E.deleteWall(n, i);
    const a = g.aabninger.length, v = g.vaegge.length;
    return { m: n, tekst: a ? `${a} ${a === 1 ? "åbning" : "åbninger"} slettet` : `${v} ${v === 1 ? "væg" : "vægge"} slettet` };
  }
  throw new Error("Det forstod jeg ikke.");
}
