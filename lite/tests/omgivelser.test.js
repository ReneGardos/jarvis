import test from "node:test";
import assert from "node:assert/strict";
import { SKABELONER, TING, fotoTilTegning, grundOf, iFlade, iHus, indsaetTing, omgOf, retTing, saetOmg, skabelon, sletTing, tegningTilFoto, traerIFoto, udenTing } from "../omgivelser.js";
import { menuHTML } from "../omgivelser-ui.js";
import { synligeKanter } from "../omgivelser-3d.js";
import { noegleUdenMoebler } from "../cad-drop.js";

const v = (x1, y1, x2, y2) => ({ x1, y1, x2, y2, thickness: 300, type: "ext", openings: [] });
const hus = (o = {}) => ({ units: "mm", wallHeight: 2600, items: [], walls: [v(0, 0, 10000, 0), v(10000, 0, 10000, 8000), v(10000, 8000, 0, 8000), v(0, 8000, 0, 0)], ...o });

test("omgivelser: standard, ukendte valg og grund uden skel", () => {
  assert.deepEqual(omgOf(hus()), { v: "have", grund: false, stil: "virkelig", under: "graes", traer: true, naboer: true, ting: [] });
  assert.equal(omgOf({ omg: { v: "x", stil: "y", ting: [{ t: "drage", x: 1, y: 1 }, null] } }).ting.length, 0);
  assert.deepEqual(grundOf(hus())[0], [-9150, -9150]);
  const skel = [[-5000, -5000], [20000, -5000], [20000, 15000]]; assert.deepEqual(grundOf(hus({ site: { grundPts: skel } })), skel);
});

test("omgivelser: sæt ind, flyt, drej og slet – aldrig i huset, og inden for skel når kun grunden vises", () => {
  assert.ok(indsaetTing(hus(), "trae", [5000, 4000]).fejl); assert.ok(indsaetTing(hus(), "drage", [0, -5000]).fejl);
  const a = indsaetTing(hus(), "trae", [5000, -5000]); assert.equal(omgOf(a.m).ting.length, 1);
  assert.ok(retTing(a.m, a.id, { x: 5000, y: 4000 }).fejl); assert.equal(omgOf(retTing(a.m, a.id, { r: 375, s: 9 }).m).ting[0].r, 15); assert.equal(omgOf(retTing(a.m, a.id, { s: 9 }).m).ting[0].s, 3);
  assert.equal(omgOf(sletTing(a.m, a.id).m).ting.length, 0);
  assert.ok(indsaetTing(saetOmg(hus(), { grund: true }), "trae", [50000, 0]).fejl);
});

test("omgivelser: færdige steder står ikke i huset, og kun grunden holder tingene inden for skel", () => {
  for (const k of Object.keys(SKABELONER)) for (const grund of [false, true]) {
    const m = saetOmg(hus(), { grund }), r = skabelon(m, k, 5), L = omgOf(r.m).ting; assert.ok(L.length >= 4, k); assert.equal(omgOf(r.m).v, "frit"); assert.equal(omgOf(r.m).grund, grund);
    for (const t of L) { if (!TING[t.t].flad) assert.ok(!iHus(m, [t.x, t.y]), `${k}: ${t.t} i huset`); if (grund) assert.ok(iFlade([t.x, t.y], grundOf(m)), `${k}: ${t.t} uden for grunden`); }
    assert.deepEqual(omgOf(skabelon(m, k, 5).m).ting.map((t) => [t.t, t.x, t.y]), L.map((t) => [t.t, t.x, t.y]), "samme frø, samme sted");
  }
});

test("omgivelser: 3D bygger ikke huset om, når en ting flyttes, men gør det, når udtrykket skifter", () => {
  const a = indsaetTing(hus(), "trae", [5000, -5000]), k = (m) => noegleUdenMoebler(udenTing(m)); assert.equal(k(a.m), k(retTing(a.m, a.id, { x: 6000 }).m)); assert.notEqual(k(a.m), k(saetOmg(a.m, { stil: "model" })));
});

test("luftfoto: punkt frem og tilbage, og træer findes på fotoet men ikke græs og tage", () => {
  const M = [70, -20, 20, 70, -5000, 3000], p = fotoTilTegning(M, 120, 340), q = tegningTilFoto(M, ...p); assert.ok(Math.hypot(q[0] - 120, q[1] - 340) < 1e-6);
  const S = 400, data = new Uint8ClampedArray(S * S * 4); let s = 3; const R = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const T = [[100, 100, 20], [300, 260, 26]]; for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const i = (y * S + x) * 4, t = T.some(([a, b, r]) => Math.hypot(x - a, y - b) < r), tag = x > 180 && x < 240 && y > 60 && y < 110, n = R(); data.set(t ? [25 + n * 45, 50 + n * 60, 20 + n * 30, 255] : tag ? [120, 60, 45, 255] : [125 + n * 20, 145 + n * 20, 85 + n * 15, 255], i); }
  const L = traerIFoto({ data, w: S, h: S }, 0.2); assert.ok(L.length >= 2 && L.length <= 6, String(L.length)); for (const [a, b, r] of T) assert.ok(L.some((q2) => Math.hypot(q2.px - a, q2.py - b) < r)); for (const q2 of L) assert.ok(T.some(([a, b, r]) => Math.hypot(q2.px - a, q2.py - b) < r + 6));
});

test("streg: en søm midt på en plan væg tegnes ikke, men omridset gør", () => {
  const f = (x0, y0, x1, y1) => [x0, y0, 0, x1, y0, 0, x1, y1, 0, x0, y0, 0, x1, y1, 0, x0, y1, 0], K = synligeKanter([...f(0, 0, 1000, 2600), ...f(1000, 0, 2000, 900), ...f(1000, 2100, 2000, 2600), ...f(2000, 0, 3000, 2600)]), L = [];
  for (let i = 0; i < K.length; i += 6) L.push(K.slice(i, i + 6)); const lodret = L.filter((k) => k[0] === 1000 && k[3] === 1000);
  assert.ok(lodret.length >= 1, "vinduets kant skal tegnes"); for (const k of lodret) assert.ok(Math.min(k[1], k[4]) > 600 && Math.max(k[1], k[4]) < 2400, "sømmen over og under vinduet skal ikke");
  assert.ok(L.some((k) => k[0] === 0 && k[3] === 0));
});

test("panelet Sted: uden adresse tilbydes adressen, med adresse træer fra fotoet", () => {
  assert.match(menuHTML(saetOmg(hus(), { v: "luft" })), /data-omg-adr/); assert.match(menuHTML({ ...saetOmg(hus(), { v: "luft" }), site: { frame: { cx: 5e5, cy: 6.2e6 } } }), /data-omg-traer/);
  assert.match(menuHTML(saetOmg(hus(), { v: "frit" })), /Villavej/);
});
