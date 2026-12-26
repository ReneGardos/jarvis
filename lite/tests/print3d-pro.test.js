// Det tunge værktøj i 3D-værkstedet: filer, felt, deling med stifter, plade, tynde vægge, lag, gitter, gevind og AR-fil.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as P from "../print3d-pro.js";
import * as C from "../print3d-core.js";
import { NET, checkForm, cleanForm, loose, meshForm, rotM, threeMF } from "../form3d.js";
import { formOf } from "../form3d-lib.js";
import { toBinarySTL } from "../print3d-geo.js";
import { crc32, makeZip, packFiles } from "../zip.js";

const nær = (a, b, e) => assert.ok(Math.abs(a - b) <= e, `${a} ≠ ${b}`), net = (parts, res = 80) => meshForm({ parts: cleanForm(parts) }, { res }), B = (size, at = [0, 0, 0], o = {}) => ({ type: "box", size, at, ...o });
const enc = (s) => new TextEncoder().encode(s).buffer;

test("STL, OBJ og 3MF læses med rigtige mål", async () => {
  const m = net([B([40, 20, 10], [0, 0, 5]), { type: "cyl", r: 3, h: 40, cut: true }]);
  for (const [n, d] of [["a.stl", toBinarySTL(loose(m))], ["a.3mf", makeZip(await packFiles(threeMF(m, "x"))).buffer]]) { const q = await P.laesFil(n, d); nær(q.size[0], 40, 0.1); nær(q.size[2], 10, 0.1); const c = checkForm(C.samlNet(loose(q))); assert.equal(c.open, 0, n); nær(c.cm3, checkForm(m).cm3, 0.05); }
  const o = await P.laesFil("a.obj", enc("v 0 0 0\nv 10 0 0\nv 10 20 0\nv 0 20 0\nv 0 0 5\nf 1/1/1 2/2/2 3 4\nf -5 -4 -1\n")); assert.deepEqual(o.size, [10, 20, 5]); assert.equal(o.tri.length / 3, 3);
  const t = await P.laesFil("a.STL", enc("solid x\nfacet normal 0 0 1\nouter loop\nvertex 0 0 0\nvertex 10 0 0\nvertex 0 10 4\nendloop\nendfacet\nendsolid")); assert.equal(t.tri.length, 3);
  await assert.rejects(P.laesFil("a.step", enc("x")), /STL, 3MF og OBJ/); await assert.rejects(P.laesFil("a.stl", enc("solid tom")), /ingen model/); await assert.rejects(P.laesFil("a.3mf", enc("ikke en zip fil, bare tekst")), /gyldig 3MF/);
});

test("3MF med komponenter i andre filer og tommer (som Bambu Studio)", () => {
  const V = '<vertices><vertex x="0" y="0" z="0"/><vertex x="1" y="0" z="0"/><vertex x="0" y="1" z="0"/><vertex x="0" y="0" z="1"/></vertices><triangles><triangle v1="0" v2="2" v3="1"/><triangle v1="0" v2="1" v3="3"/><triangle v1="1" v2="2" v3="3"/><triangle v1="0" v2="3" v3="2"/></triangles>';
  const m = P.midt(P.laes3MF({ "3D/3dmodel.model": '<model unit="inch"><resources><object id="2"><components><component p:path="/3D/Objects/o.model" objectid="1" transform="1 0 0 0 1 0 0 0 1 0 0 0"/><component p:path="/3D/Objects/o.model" objectid="1" transform="1 0 0 0 1 0 0 0 1 3 0 0"/></components></object></resources><build><item objectid="2" transform="2 0 0 0 1 0 0 0 1 0 0 0"/></build></model>', "3D/Objects/o.model": `<model unit="inch"><resources><object id="1"><mesh>${V}</mesh></object></resources></model>` }));
  assert.equal(m.tri.length / 3, 8); nær(m.size[0], 8 * 25.4, 0.01); nær(m.size[1], 25.4, 0.01);
});

test("en hentet fil kan bores og skæres i, og urørt bruges de originale trekanter", () => {
  const org = P.midt(net([{ type: "ball", size: [40, 40, 40], at: [0, 0, 20] }], 90)), f = P.felt(org, 70); NET.set("t", f); nær((f.inde * f.h ** 3) / 1000, 33, 1.2);
  const s = { navn: "k", parts: cleanForm([{ type: "net", fil: "t", size: org.size }]) }, m = meshForm(s, { res: 80 }), c = checkForm(m); assert.equal(c.open, 0); nær(c.cm3, 33, 1.2); assert.ok(P.urørt(s));
  const h = C.lavHul(s, "lav et hul på 10 mm forfra").spec; assert.ok(!P.urørt(h)); const d = checkForm(meshForm(h, { res: 80 })); assert.equal(d.open, 0); nær(c.cm3 - d.cm3, 3.05, 0.4);
  const n = P.filNet({ ...s, s: [1, 1, 2], turn: [90, 0, 0] }, org); nær(n.size[1], org.size[2] * 2, 0.01); assert.equal(n.tri.length, org.tri.length);
  assert.equal(meshForm({ parts: cleanForm([{ type: "net", fil: "mangler", size: [9, 9, 9] }]) }), null); NET.delete("t");
});

test("en delt model har samme rumfang, hele stykker og plads til stifterne", () => {
  const s = { parts: cleanForm([B([120, 30, 30], [0, 0, 15])]), turn: undefined }, m = meshForm(s, { res: 100 });
  for (const ax of [0, 1, 2]) { const d = P.delI2(s, m, { ax, pos: 0.4 }); assert.equal(d.stifter, 2); let v = 0; d.dele.forEach((x, i) => { const n = P.stilNet(meshForm(x, { res: 100 }), { M: [rotM(d.vend[i])] }), c = checkForm(n); assert.equal(c.open, 0); assert.equal(c.pieces, 1); assert.ok(!c.support, "snitfladen ligger nedad"); assert.ok(c.stands); v += c.cm3; }); nær(v, 108 - (2 * Math.PI * 2.15 ** 2 * 16.6) / 1000, 0.8); }
  assert.equal(P.delI2(s, m, { ax: 0, stift: false }).stifter, 0); assert.equal(checkForm(meshForm(P.stiftSpec(2), { res: 60 })).pieces, 2);
});

test("plade: emner overlapper ikke, og for mange siges til", () => {
  const m = net([B([50, 30, 10], [0, 0, 5])], 40), r = P.pak([m, m, m, m, m], [110, 110, 100]); assert.equal(r.lagt, 5); assert.equal(checkForm(r.net).pieces, 5); assert.ok(r.net.size[0] <= 110 && r.net.size[1] <= 110); assert.equal(P.pak(Array(9).fill(m), [110, 110, 100]).uden, 3); assert.equal(P.pak([m], [20, 20, 20]).net, null);
});

test("tynde vægge findes, men skarpe kanter tæller ikke med", () => {
  const s = (p) => { const x = { parts: cleanForm(p) }; return P.tyndt(x, meshForm(x, { res: 110 })); }; assert.ok(s([B([40, 0.5, 30], [0, 0, 15]), B([40, 30, 4], [0, 0, 2])]).del > 0.2); assert.ok(s([B([40, 3, 30], [0, 0, 15])]).del < 0.005); const r = formOf("raket"); assert.ok(s(r.parts).del < 0.015);
});

test("lagene regnes rigtigt: en massiv klods, tomt fyld og fyld-streger", () => {
  const m = net([B([20, 20, 20], [0, 0, 10])], 50), k = (o) => C.skiv(m, C.setupOf(o)); nær(k({ infill: 100 }).gram, 8 * 1.24, 0.15); assert.ok(k({ infill: 0 }).gram < k({ infill: 15 }).gram); assert.ok(k({ printer: "ender" }).minutes > k({}).minutes); nær(k({}).vaeg, 1.34, 0.08);
  const L = C.lagStreger(m, 10), F = C.fyldStreger(L, 20); assert.ok(F.length > 40); for (let i = 0; i < F.length; i++) assert.ok(Math.abs(F[i]) <= 10); assert.deepEqual(C.fyldStreger(L, 0), []);
});

test("gitter, gevind og tandhjul er lukkede og lettere", () => {
  const hel = checkForm(net([B([40, 40, 40], [0, 0, 20])])), g = checkForm(net([B([40, 40, 40], [0, 0, 20], { gitter: "gyroid", celle: 14, vaeg: 2.4 })], 110)); assert.equal(g.open, 0); assert.ok(g.cm3 < hel.cm3 * 0.6, String(g.cm3)); const h = checkForm(net([B([60, 40, 4], [0, 0, 2], { gitter: "hex", celle: 10, vaeg: 2 })], 130)); assert.equal(h.open, 0); assert.equal(h.pieces, 1); assert.ok(h.cm3 < 6.5);
  const b = C.skabelon("bolt", { M: 10, l: 20 }), m = checkForm(meshForm(b, { res: 130 })); assert.equal(m.open, 0); assert.equal(m.pieces, 1); nær(m.size[2], 26.4, 0.4); const t = C.tandhjul(20, 2); nær(Math.max(...t.map((p) => Math.hypot(...p))), 22, 0.01); assert.equal(checkForm(meshForm(C.skabelon("tandhjul", { z: 20, m: 2 }), { res: 110 })).pieces, 1);
  const s = { navn: "p", parts: cleanForm([B([60, 40, 4], [0, 0, 2], { name: "plade" })]) }, q = C.lavGitter(s, "gør pladen til bikube"); assert.equal(q.spec.parts[0].gitter, "hex"); assert.equal(C.lavGitter(q.spec, "fjern gitteret").spec.parts[0].gitter, undefined); assert.equal(C.lavGitter(s, "gør den rød"), null);
});

test("ønsker om antal og flere bud forstås", () => {
  assert.equal(C.antalI("print 4 stk"), 4); assert.equal(C.antalI("læg seks kopier på pladen"), 6); assert.equal(C.antalI("gør den 4 cm høj"), 0); assert.deepEqual(C.budI("Vis tre bud på en lampe"), { n: 3, ting: "en lampe" }); assert.deepEqual(C.budI("giv mig 2 forslag"), { n: 2, ting: "" }); assert.equal(C.budI("lav en lampe"), null);
});

test("AR-filen er en gyldig USDZ i meter, og indholdet ligger på 64 byte", () => {
  const m = net([B([100, 20, 10], [0, 0, 5], { color: "#ff0000" }), { type: "ball", r: 8, at: [0, 0, 14], color: "#00ff00" }], 40), u = P.usdz(m, crc32), v = new DataView(u.buffer), o = 30 + v.getUint16(26, true) + v.getUint16(28, true); assert.equal(o % 64, 0); const t = new TextDecoder().decode(u.subarray(o, o + v.getUint32(18, true))); assert.ok(t.startsWith("#usda 1.0")); assert.equal((t.match(/def Mesh/g) || []).length, 2); assert.match(t, /-0\.0500/); assert.equal(crc32(u.subarray(o, o + v.getUint32(18, true))), v.getUint32(14, true));
});
