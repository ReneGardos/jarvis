// 3D-værkstedets regler: ret en del, huller, vending, skabeloner, printtjek og det gamle format.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as C from "../print3d-core.js";
import { checkForm, cleanForm, meshForm, rotM } from "../form3d.js";
import { formOf } from "../form3d-lib.js";
import * as G from "../print3d-geo.js";

const lib = (n) => { const s = formOf(n); s.parts = cleanForm(s.parts); return s; }, nær = (a, b, e = 0.6) => assert.ok(Math.abs(a - b) <= e, `${a} ≠ ${b}`);
const klods = () => ({ navn: "K", parts: cleanForm([{ type: "box", name: "plade", size: [60, 40, 6], at: [0, 0, 3], color: "#ff0000" }, { type: "ball", name: "knop", size: [12, 12, 12], at: [15, 0, 10], color: "#00ff00" }]) });

test("ret en valgt del med ord", () => {
  const s = klods(), r = (t, v = [1]) => C.retDel(s, t, v);
  assert.equal(r("gør den blå").spec.parts[1].color, "#2f7fd0"); assert.equal(r("gør den blå").spec.parts[0].color, "#ff0000");
  assert.deepEqual(r("flyt den 5 mm op").spec.parts[1].at, [15, 0, 15]); assert.deepEqual(r("flyt den 1 cm til venstre").spec.parts[1].at, [5, 0, 10]);
  assert.equal(r("flyt pladen 4 mm frem", []).spec.parts[0].at[1], -4);            // nævnt ved navn går forud
  assert.equal(r("flyt pladen 4 mm frem").spec.parts[1].at[1], 0);
  const h = r("den skal være 2 cm høj").spec.parts[1]; assert.equal(h.size[2], 20); assert.equal(h.size[0], 12);
  const k = r("kopiér den"); assert.equal(k.spec.parts.length, 3); assert.deepEqual(k.valgt, [2]);
  assert.equal(r("fjern den").spec.parts.length, 1); assert.equal(r("spejl den").spec.parts[1].mirror, "x");
  assert.equal(r("gør modellen større"), null); assert.equal(C.retDel(s, "gør den større", []), null);
  assert.equal(s.parts.length, 2); assert.deepEqual(s.parts[1].at, [15, 0, 10]);          // originalen røres ikke
});

test("en del bliver større om sin egen midte, og mål kan sættes præcist", () => {
  const p = klods().parts[1], q = C.skalerDel(p, 1.5), b = C.delKasse(q); nær(b.size[0], 18); nær((b.lo[2] + b.hi[2]) / 2, 10);
  assert.equal(C.saetMaal(p, "size.0", 30).size[0], 30); assert.equal(C.saetMaal(p, "size.0", "x"), p);
  const t = cleanForm([{ type: "pill", a: [0, 0, 0], b: [0, 0, 20], r: 4 }])[0], f = C.flyt(t, [1, 2, 3]); assert.deepEqual([f.a, f.b], [[1, 2, 3], [1, 2, 23]]);
});

test("huller går hele vejen igennem og er lukkede net", () => {
  const s = klods(); s.parts.pop(); const før = checkForm(meshForm(s, { res: 100 })).cm3, h = C.lavHul(s, "lav to skruehuller på 4 mm"); assert.equal(h.spec.parts.length, 3); assert.match(h.tekst, /4,5 mm/);
  const c = checkForm(meshForm(h.spec, { res: 120 })); assert.equal(c.open, 0); assert.equal(c.pieces, 1); nær(før - c.cm3, (2 * Math.PI * 2.25 ** 2 * 6) / 1000, 0.12);
  assert.equal(C.lavHul(s, "lav et hul på 8 cm").spec, null); assert.equal(C.lavHul(s, "gør den rød"), null); assert.equal(C.lavHul(s, "hul til en snor"), null);
  assert.equal(C.lavHul(s, "lav et hul på 5 mm forfra").spec.parts[1].rot[0], 90);
});

test("drejninger lægges rigtigt oven i hinanden", () => {
  const gang = (M, v) => [0, 1, 2].map((r) => M[r * 3] * v[0] + M[r * 3 + 1] * v[1] + M[r * 3 + 2] * v[2]), v = [1, 2, 3];
  for (const a of [[0, 0, 0], [90, 0, 0], [0, 90, 0], [0, -90, 0], [30, 40, 50], [180, 0, 90]]) for (const b of [[90, 0, 0], [0, 90, 0], [0, 0, 90], [-90, 0, 0]]) { const w = gang(rotM(b), gang(rotM(a), v)), u = gang(rotM(C.drejMere(a, b)), v); for (let i = 0; i < 3; i++) nær(w[i], u[i], 0.01); }
  const T = [30, 40, 50], t = C.drejTilbage(T, gang(rotM(T), v)); for (let i = 0; i < 3; i++) nær(t[i], v[i], 0.001);
});

test("bedste side giver mindre støtte", () => {
  const s = { parts: cleanForm([{ type: "box", size: [8, 8, 50], at: [0, 0, 25] }, { type: "box", size: [70, 8, 8], at: [0, 0, 50] }]) }, m = meshForm(s, { res: 70 }); assert.equal(checkForm(m).support, true);
  const b = C.bedstVend(m, null); assert.ok(b.bedre); assert.equal(checkForm(meshForm({ ...s, turn: b.turn }, { res: 70 })).support, false); assert.equal(C.bedstVend(meshForm(klods(), { res: 60 }), null).bedre, false);
});

test("alle skabeloner kan printes, også med skæve mål", () => {
  for (const [k, T] of Object.entries(C.SKABELONER)) for (const pick of [2, 3, 4]) {
    const s = C.skabelon(k, Object.fromEntries(T.felter.map((f) => [f[0], f[pick]]))); assert.ok(s.parts.length, k); if (pick !== 2) continue;
    const u = { ...s, parts: s.parts.filter((p) => p.type !== "text") }, c = checkForm(meshForm(u, { res: 110 })); assert.equal(c.open, 0, k); assert.equal(c.pieces, s.pieces || 1, k); assert.ok(c.stands, k);
  }
  assert.equal(C.skabelon("findes ikke"), null); assert.equal(C.skabelon("skilt", { t: "Hej" }).parts[1].text, "Hej"); assert.equal(C.skabelon("afstand", { D: "abc" }).skab.v.D, 20);
});

test("printtjek: for stor, støtte, pris og tid", () => {
  const s = lib("raket"), m = meshForm(s, { res: 64 }), a = C.printInfo(m, { printer: "a1mini" }, s); assert.ok(a.fits && a.klar); assert.ok(a.kr > 0);
  const g = C.printInfo(m, { printer: "egen", bed: [50, 50, 50] }, s); assert.equal(g.klar, false); assert.equal(g.problemer[0].fix[0], "passer");
  const lille = C.saaDenPasser(s, m.size, [50, 50, 50]); assert.ok(meshForm(lille, { res: 60 }).size.every((v) => v <= 50));
  assert.ok(C.printInfo(m, { lag: "fin" }, s).minutes > a.minutes); assert.ok(C.passer([100, 200, 10], [210, 110, 50])); assert.equal(C.setupOf({ printer: "x", infill: "abc" }).infill, 15);
});

test("spørgsmål besvares uden AI, og en ordre er ikke et spørgsmål", () => {
  const s = lib("raket"), i = C.printInfo(meshForm(s, { res: 64 }), {}, s);
  assert.match(C.svarSelv("hvad koster den at printe?", i), /kr\./); assert.match(C.svarSelv("hvor lang tid tager den?", i), /Ca\. /); assert.match(C.svarSelv("hvor stor er den?", i), /høj/); assert.equal(C.svarSelv("kan den tåle opvaskemaskinen?", i), "");
  assert.equal(C.erSpoerg("kan du gøre den blå?"), false); assert.equal(C.erSpoerg("hvilket materiale skal jeg bruge"), true);
  for (const t of ["lav en drage", "en knage til badeværelset", "kan du lave en holder til mine briller"]) assert.ok(C.erNy(t), t); for (const t of ["sæt en hat på", "lav et hul", "lav en større", "en hat på hovedet", "gør den rød"]) assert.ok(!C.erNy(t), t);
});

test("lag, løse trekanter og modeller fra den gamle side", () => {
  const m = meshForm({ parts: cleanForm([{ type: "box", size: [20, 20, 20], at: [0, 0, 10] }]) }, { res: 40 }), L = C.lagStreger(m, 10); let len = 0; for (let i = 0; i < L.length; i += 4) len += Math.hypot(L[i + 2] - L[i], L[i + 3] - L[i + 1]); nær(len, 80, 1.5); assert.equal(m.own.length, m.tri.length / 3); assert.ok(m.own.every((x) => x === 0));
  const n = C.samlNet(G.box(10, 20, 30)); assert.equal(n.pos.length / 3, 8); assert.equal(checkForm(n).open, 0); nær(checkForm(n).cm3, 6, 0.01);
  const g = C.fraGammel([{ type: "box", size: [18, 5, 60], at: [0, 0, 0] }, { type: "cylinder", r: 3, h: 25, at: [0, 0, 45], rot: [90, 0, 0] }, { type: "tube", r: 8, hole: 4, h: 10, at: [0, 0, 0] }, { type: "nonsens" }]); assert.equal(g.length, 4); assert.deepEqual(g[0].at, [0, 0, 30]); nær(g[1].at[1], -12.5); assert.ok(g[3].cut); assert.deepEqual(C.fraGammel(undefined), []);
});
