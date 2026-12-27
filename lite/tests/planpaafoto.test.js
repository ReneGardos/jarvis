import test from "node:test";
import assert from "node:assert/strict";
import { findPlads, krydserSig, planForm, rensGrund, skoenGrund, tilKort } from "../plan-paa-foto.js";
import { attachSite } from "../site-attach.js";
import { dossierMed, fotoMatrix } from "../luft-model.js";
import { inRing, overlap, ringArea, ringMid } from "../luft-snap.js";

const V = (P) => P.map((a, i) => { const b = P[(i + 1) % P.length]; return { x1: a[0], y1: a[1], x2: b[0], y2: b[1], thickness: 400, type: "ext", openings: [] }; });
// Et hus med tilbygning foroven til højre, som på Renés tegning
const hus = () => ({ walls: V([[0, 0], [14200, 0], [14200, 7800], [12400, 7800], [12400, 11300], [6700, 11300], [6700, 7800], [0, 7800]]), labels: [{ x: 9500, y: 9500, text: "Stue" }], items: [], wallHeight: 2500 });
const lagt = (form, x, y, grader) => { const pl = { x, y, v: (grader * Math.PI) / 180 }; return { pl, ring: form.ring.map((p) => tilKort(pl, p)) }; };
const vinkel = (a, b) => { let d = Math.abs(a - b) % (2 * Math.PI); if (d > Math.PI) d = 2 * Math.PI - d; return (d * 180) / Math.PI; };

test("planen vendes, så tilbygningen passer med huset på kortet – alle fire retninger og skæve huse", () => {
  const form = planForm(hus()); assert.ok(Math.abs(form.w - 14.6) < 0.05 && Math.abs(form.d - 11.7) < 0.05);
  for (const g of [0, 180, 90, -90, 27, 207, 117]) { const { pl, ring } = lagt(form, 535000, 6225000, g), r = findPlads(form, ring); assert.ok(vinkel(r.v, pl.v) < 1, `${g}: ${(r.v * 180) / Math.PI}`); assert.ok(Math.hypot(r.x - pl.x, r.y - pl.y) < 0.4); assert.ok(r.sikker, `${g} skal være sikker`); }
});
test("en firkant kan ligge på to måder: det siges, og planen drejes mindst muligt", () => {
  const form = planForm({ walls: V([[0, 0], [14000, 0], [14000, 8000], [0, 8000]]) }), r = findPlads(form, lagt(form, 0, 0, 180).ring); assert.equal(r.sikker, false); assert.ok(vinkel(r.v, 0) < 1);
});
test("huset på kortet er en firkant, men kanterne på fotoet viser tilbygningen: fotoet afgør retningen", () => {
  const form = planForm(hus()), { pl, ring } = lagt(form, 0, 0, 180), S = 600, mpp = 0.06, tilPx = ([x, y]) => [300 + x / mpp, 300 - y / mpp], px = ring.map(tilPx), gx = new Float32Array(S * S), gy = new Float32Array(S * S);
  for (let y = 3; y < S - 3; y++) for (let x = 3; x < S - 3; x++) { const v = (a, b) => (inRing([a, b], px) ? 60 : 0); gx[y * S + x] = v(x + 2, y) - v(x - 2, y); gy[y * S + x] = v(x, y + 2) - v(x, y - 2); }
  const firkant = [[-7.3, -5.85], [7.3, -5.85], [7.3, 5.85], [-7.3, 5.85]], r = findPlads(form, firkant, { E: { S, gx, gy }, tilPx }); assert.ok(vinkel(r.v, pl.v) < 1, `${(r.v * 180) / Math.PI}`);
});
test("grund, foto og nord følger planens plads: huset på kortet ligger under planen", () => {
  const m = hus(), form = planForm(m), { pl, ring } = lagt(form, 535000, 6225000, 200), G = [[534980, 6224980], [535022, 6224982], [535020, 6225021], [534979, 6225018]], d = { adresse: { adresse: "Testvej 1", x: 535000, y: 6224990 }, bygninger: [{ bolig_m2: 138, bebygget_m2: 138, etager: 1 }], matrikel: { omrids: G, grundareal: 1600 }, fodaftryk: { hus: { ring }, udhuse: [] } };
  const { d: n } = dossierMed(d, [{ ring, type: "Hus" }], G), r = attachSite(m, n, pl); assert.ok(!r.fejl, r.fejl); const f = r.m.site.frame; assert.ok(vinkel(f.theta, pl.v) < 0.01); assert.equal(r.m.site.fotoFrame, undefined);
  // fotoets matrix og grundens hjørner skal være enige
  const M = fotoMatrix(f, [534960, 6224960, 535040, 6225040], 800); G.forEach(([x, y], i) => { const a = (x - 534960) * 10, b = (6225040 - y) * 10, q = [M[0] * a + M[2] * b + M[4], -(M[1] * a + M[3] * b + M[5])]; assert.ok(Math.hypot(q[0] - r.m.site.grundPts[i][0], q[1] - r.m.site.grundPts[i][1]) < 30, `${q} ${r.m.site.grundPts[i]}`); });
  assert.doesNotMatch(r.noter.join(" "), /anderledes i ydermål/);
});
test("grunden renses for dobbelte tryk, spidser og kryds", () => {
  const ok = [[0, 0], [30, -1], [31, 26], [1, 25]]; assert.deepEqual(rensGrund(ok), ok);
  // som på Renés billede: et fejltryk inde på grunden og et ekstra lige ved hjørnet
  const skaev = [[0, 0], [22, 4], [31.6, 0.1], [31, 0], [32, 26], [1, 25]]; assert.ok(rensGrund(skaev).length >= 4); const R = rensGrund([[0, 0], [31, 0], [22, 4], [31.8, 0.2], [32, 26], [1, 25]]); assert.equal(krydserSig(R), false); assert.ok(Math.abs(ringArea(R) - 790) < 40, String(ringArea(R))); assert.equal(R.length, 4, JSON.stringify(R));
  assert.equal(krydserSig([[0, 0], [10, 10], [10, 0], [0, 10]]), true);
});
test("skøn over grunden: rammer arealet, stopper halvvejs til naboen og har hele huset med", () => {
  const h = [[0, 0], [15, 0], [15, 9], [0, 9]], G = skoenGrund(h, { areal: 800 }); assert.ok(Math.abs(ringArea(G) - 800) < 8); assert.ok(h.every((p) => inRing(p, G)));
  const N = skoenGrund(h, { areal: 800, naboer: [[[23, 0], [35, 0], [35, 9], [23, 9]]] }); assert.ok(Math.max(...N.map((p) => p[0])) <= 19.01); assert.ok(Math.abs(ringArea(N) - 800) < 8);
  assert.ok(overlap(G, h) > 0.1 && ringMid(G)[0] > 7);
});
