// Billeder → form, mål på billeder, opslag med efterprøvede tal, ingeniørens tabeller og styrken.
import { test } from "node:test";
import assert from "node:assert/strict";
import { NET, checkForm, cleanForm, meshForm } from "../form3d.js";
import * as F from "../print3d-foto.js";
import * as V from "../print3d-viden.js";
import * as S from "../print3d-styrke.js";
import { felt, midt } from "../print3d-pro.js";

const W = 240, H = 240, BLÅ = [38, 88, 160], HVID = [242, 242, 238], tæt = (a, b, d) => assert.ok(Math.abs(a - b) <= d, `${a} skulle være ${b}`);
const bil = (f, bg = [214, 203, 186]) => { const a = new Uint8ClampedArray(W * H * 4); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = (y * W + x) * 4, n = ((x * 7919 + y * 104729) % 13) - 6, c = f(x, y) || bg.map((v) => v - (x + y) * 0.06); a[i] = c[0] + n; a[i + 1] = c[1] + n; a[i + 2] = c[2] + n; a[i + 3] = 255; } return a; };
const krus = (x, y) => (x >= 60 && x < 140 && y >= 60 && y < 190 ? (y < 80 ? HVID : BLÅ) : x >= 136 && Math.abs(Math.hypot(x - 142, (y - 125) * 0.8) - 32) < 6 ? BLÅ : null), side = (x, y) => (x >= 80 && x < 160 && y >= 60 && y < 190 ? (y < 80 ? HVID : BLÅ) : null);
const O = { for: bil(krus), side: bil(side) }; for (const k in O) O[k] = { rgba: O[k], ...F.omrids(O[k], W, H) };
const net = (g, foto = false) => { NET.set("t", g); return meshForm({ parts: cleanForm([{ type: "net", fil: "t", size: g.size, at: [0, 0, 0], foto }]) }, { res: 100 }); };

test("omridset findes også med lys kant, skygge og et hul i hanken", () => {
  assert.equal(O.for.god, 1); const k = F.kasseOm(O.for); tæt(k[0], 60, 2); tæt(k[1], 60, 2); tæt(k[3], 189, 2); assert.equal(O.for.mask[125 * W + 148], 0); assert.equal(O.for.mask[70 * W + 100], 1);
  assert.equal(F.omrids(bil(() => null), W, H).god, 0); assert.match(F.omrids(bil((x, y) => (y > 60 && y < 200 ? BLÅ : null)), W, H).hvorfor, /kant/);
});
test("to sider bliver til en lukket form i de rigtige mål, med hul i hanken og farver", () => {
  const px = (o) => { const k = F.kasseOm(o); return [k[2] - k[0] + 1, k[3] - k[1] + 1]; }, s = F.stoerrelse({ for: px(O.for), side: px(O.side) }, { h: 130 }); tæt(s.w, 118, 4); tæt(s.d, 80, 3); assert.equal(s.gaet, false); assert.ok(F.stoerrelse({ for: [10, 20] }).gaet);
  const g = F.skaerUd(O, [s.w, s.d, s.h], { rund: 1 }); Object.assign(g, { farver: F.farver(g, O) }); const m = net(g, true), c = checkForm(m); assert.equal(c.open, 0); assert.equal(c.pieces, 1); tæt(m.size[0], s.w, 2); tæt(m.size[1], s.d, 2); tæt(m.size[2], 130, 2);
  const rum = (rund) => { const q = F.skaerUd(O, [s.w, s.d, s.h], { rund }); return q.inde * q.h ** 3; }; assert.ok(rum(1) / rum(0) < 0.75 && rum(1) / rum(0) > 0.55); assert.ok(new Set(m.col).size >= 2); assert.ok(F.overlap(O.for, F.silhuetAf(m, "for")) > 0.93); assert.ok(F.overlap(O.for, F.silhuetAf(m, "side")) < 0.85);
});
test("ét billede pustes op, og AI-dybde bruges, når den er der", () => { const m = net(F.pustOp(O.for, [118, 50, 130])); assert.equal(checkForm(m).open, 0); tæt(m.size[1], 50, 3); const d = new Float32Array(W * H).map((_, i) => (i % W) / W), g = F.pustOp(O.for, [118, 30, 130], { flad: true, dybde: d }); assert.ok(g.inde > 1000 && g.d.every(Number.isFinite)); });
test("mål på billedet: streg, betalingskort set skråt og ydermål", () => {
  assert.equal(F.maalStreg({ a: [0, 0], b: [100, 0], mm: 50 }, [0, 0], [0, 80]), 40); assert.equal(F.maalStreg(null, [0, 0], [1, 1]), null);
  const kam = ([x, y]) => { const w = 1 + x * 0.002 + y * 0.001; return [(x * 3 + y * 0.4 + 20) / w, (y * 2.6 + x * 0.2 + 30) / w]; }, ref = { P: [[0, 0], [85.6, 0], [85.6, 53.98], [0, 53.98]].map(kam), w: 85.6, h: 53.98 }; tæt(F.maalStreg(ref, kam([100, 10]), kam([160, 90])), 100, 0.01); const k = F.kasseMaal(O.for, { a: [60, 0], b: [140, 0], mm: 80 }); tæt(k[1], 130, 2);
});
test("hvornår slås der op, og hvad søges der efter", () => {
  for (const t of ["holder til iPhone 16 Pro", "reservedel til opvaskemaskinen", "etui til Bosch GSR 12V"]) assert.ok(V.kanSlaasOp(t), t); for (const t of ["lav en tiger", "vase på 15 cm", "beslag med M4 skruer 60 x 40 mm", "krog i PETG", "lav en raket på 12 cm"]) assert.ok(!V.kanSlaasOp(t), t);
  assert.ok(V.vilSoege("find målene på nettet og lav en holder")); assert.ok(!V.vilSoege("lav et net til bolde")); assert.equal(V.udenSoeg("find målene på nettet og lav en holder til min Dyson"), "lav en holder til min Dyson");
});
test("mål læses i flere enheder, og et tal, der ikke står i kilden, bruges aldrig", async () => {
  assert.deepEqual(V.maalI("146.6 x 70,6 x 8.25 mm, dybde 2 cm").sort((a, b) => a - b), [8.25, 20, 70.6, 146.6]); assert.ok(V.staarDer(71.5, "Width 2.8150 in, 71.50 mm") && !V.staarDer(71.5, "Pris 71.5 kr.")); assert.match(V.uddrag("Forside\nKurv\nWidth: 71.5 mm\nOm os", "bredde"), /71\.5/);
  const svar = (m) => (m[0].content === V.PLAN ? '{"ting":"X1","forhold":"til","soeg":["X1 dimensions"],"model":"x1"}' : '{"fakta":[{"navn":"bredde","mm":71.5,"kilde":1},{"navn":"højde","mm":150,"kilde":1},{"navn":"dybde","mm":8,"kilde":2}]}'), deps = { generate: async (m) => svar(m), search: async () => ({ answer: "Den er 8 mm tyk", sources: [{ title: "Spec", url: "https://a.dk/x", snippet: "71.5 mm bred" }, { title: "STL", url: "https://www.printables.com/model/1-x" }] }) };
  const r = await V.slaaOp("holder til X1", deps); assert.deepEqual(r.fakta.map((q) => [q.navn, q.mm, q.status]), [["bredde", 71.5, "kilde"], ["dybde", 8, "resume"]]); assert.equal(r.modeller.length, 1); assert.equal(r.forhold, "til"); await assert.rejects(V.slaaOp("X1", { ...deps, search: async () => { throw new Error("nede"); } }), /Søgningen/);
});
test("de fundne mål holder i modellen", () => {
  const f = [{ navn: "bredde", mm: 71.5 }, { navn: "højde", mm: 149.6 }, { navn: "dybde", mm: 8.25 }, { navn: "kameraets bredde", mm: 30 }], s = { parts: [{ type: "box", size: [90, 30, 60] }, { type: "box", cut: true, name: "plads", size: [9, 75, 140] }] }, r = V.retPlads(s, f); assert.deepEqual(r.spec.parts[1].size, [8.65, 71.9, 150]); assert.deepEqual(r.spec.parts[0].size, [90, 30, 60]); assert.equal(V.retPlads(s, []).sat, 0);
  assert.deepEqual(V.retYdre([70, 8, 150], f), [71.5, 8.25, 149.6]); assert.deepEqual(V.retYdre([150, 70, 8], f), [149.6, 71.5, 8.25]); assert.equal(V.retYdre([1, 2, 3], []), null); assert.match(V.brief({ ting: "X", forhold: "til", fakta: [{ navn: "bredde", mm: 5, vaerdi: "5 mm", status: "kilde" }] }), /bredde: 5 mm.*\n[\s\S]*plads/);
});
test("ingeniørens tabeller og viden fra Teknik", () => {
  const n = V.standardmaal("beslag med M4 skruer og et 608 leje").map((q) => `${q.navn}: ${q.vaerdi}`).join("\n"); assert.match(n, /M4 frit hul: Ø4,5 mm/); assert.match(n, /608: Ø8 × Ø22 × 7 mm/); assert.deepEqual(V.standardmaal("lav en vase"), []);
  const t = V.fraTeknik({ id: 3, name: "Pumpe", facts: [{ name: "Aksel", text: "Ø12 mm", status: "verified", status_label: "Efterprøvet" }, { name: "Gæt", text: "30 mm", status: "hypothesis" }, { name: "Spænding", text: "230 V", status: "verified" }] }); assert.deepEqual(t.fakta.map((q) => q.mm), [12]);
});
test("billedanalysen gøres sikker", () => { assert.equal(V.laesSe("nej"), null); const s = V.laesSe('x {"ting":"<b>Krus</b>","maal":[80,"80",1e9],"dele":["hank"],"farver":["#112233","rød"]}'); assert.equal(s.maal, null); assert.deepEqual(s.farver, ["#112233"]); assert.ok(!s.ting.includes("<")); });
test("styrken passer med bjælkeformlen, og fyld, materiale og vægt gør en forskel", () => {
  const g = felt(midt(meshForm({ parts: [{ type: "box", size: [10, 100, 20], at: [0, 0, 10] }] }, { res: 70 })), 64), k = { hold: "bag", last: "for" }, r = (kg, m = "PLA", i = 100) => S.styrke(g, { material: m, infill: i }, { kg, ...k }), a = r(2), F0 = 2 * 9.81; tæt(a.faktor, 45 / ((6 * F0 * 90) / 4000), 4.5); tæt(a.boej, (F0 * 95 ** 3) / (3 * 3000 * (10 * 8000 / 12)), 0.08);
  tæt(r(4).faktor, a.faktor / 2, 0.2); assert.ok(r(2, "PLA", 15).faktor < a.faktor * 0.7); assert.ok(r(2, "ABS").faktor < a.faktor); assert.equal(S.dom(a).god, 2); assert.equal(S.dom(r(60)).god, 0); assert.ok(S.belastning(a, 0, 40, 8) > S.belastning(a, 0, -40, 0)); assert.throws(() => S.styrke(g, { material: "PLA" }, { kg: 1, hold: "bund", last: "bund" }), /samme sted/);
  assert.deepEqual(S.styrkeI("kan den holde til 5 kg på væggen?"), { kg: 5, hold: "bag", last: "", vej: "ned" }); assert.equal(S.styrkeI("gør den 5 cm højere"), null); assert.equal(S.styrkeI("lav en holder til 500 g kaffe"), null); assert.equal(S.styrkeI("holder den til 500 g?")?.kg, 0.5);
});
