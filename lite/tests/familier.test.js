import test from "node:test";
import assert from "node:assert/strict";
import * as F from "../familier.js";
import { symbolSVG } from "../cad-items.js";
import { detectRooms } from "../cad-plan.js";
import { opslag, opslagSVG } from "../vaegopslag.js";

test("alle familier: dele holder sig inden for målene, også i yderpunkterne", () => {
  for (const [k, f] of Object.entries(F.FAM)) for (const i of [0, 1, 2]) for (const yder of ["min", "max", "std"]) { const t = F.nyFam(k, { w: f.maal.w[i], d: f.maal.d[i], h: f.maal.h[i], p: Object.fromEntries(f.valg.map((v) => [v.k, v[yder]])) }), D = F.dele(t); assert.ok(D.length >= 2, k);
    for (const q of D) { assert.ok([q.x, q.y, q.z, q.w, q.d, q.h].every(Number.isFinite), k); assert.ok(q.w > 0 && q.d > 0 && q.h > 0 && q.z >= -1, `${k} ${JSON.stringify(q)}`); if (k !== "ovn") assert.ok(Math.abs(q.x) + q.w / 2 <= t.w / 2 + 11, `${k} bred ${JSON.stringify(q)}`); }
    const s = symbolSVG({ ...t, id: "a" }); assert.ok(!/NaN|undefined/.test(s) && /<rect|<circle/.test(s)); for (const [, x] of f.str) assert.doesNotThrow(() => F.retFam(t, x), `${k} størrelse`); }
});
test("ret mål og valg, og ret alle af samme type på én gang", () => {
  const t = F.nyFam("skab"); assert.equal(F.dele(F.retFam(t, { p: { laager: 4 } })).filter((q) => q.s === "laage").length, 4); assert.throws(() => F.retFam(t, { w: 9000 }), /mellem 300 og 4000/); assert.equal(F.retFam(t, { p: { laager: 99 } }).p.laager, 8);
  const m = { items: [{ ...t, id: "a" }, { ...t, id: "b" }, { ...t, id: "c", navn: "Højskab" }, { id: "d", type: "sofa", w: 1, d: 1 }] }; let r = F.retIModel(m, "a", { w: 800 }, true); assert.equal(r.antal, 2); assert.deepEqual(r.m.items.map((q) => q.w), [800, 800, 1200, 1]); r = F.retIModel(m, "a", { w: 800 }); assert.equal(r.antal, 1); assert.equal(F.ens(m, m.items[0]), 2); assert.equal(m.items[0].w, 1200);
});
test("vægopslaget viser lågerne", () => {
  const w = (x1, y1, x2, y2) => ({ x1, y1, x2, y2, type: "ext", thickness: 200, openings: [] }), m = { wallHeight: 2500, walls: [w(0, 0, 4000, 0), w(4000, 0, 4000, 3000), w(4000, 3000, 0, 3000), w(0, 3000, 0, 0)], labels: [{ x: 2000, y: 1500, text: "Entré" }], items: [{ ...F.nyFam("skab", { p: { laager: 3 } }), id: "s", x: 2000, y: 2600, rot: 0 }] };
  const r = detectRooms(m)[0], alt = opslagSVG(m, r, "n"), uden = opslagSVG({ ...m, items: [] }, r, "n"); assert.equal(opslag(m, r, "n").ting.length, 1); assert.ok((alt.match(/<rect/g) || []).length >= (uden.match(/<rect/g) || []).length + 6);
});

test("frontstile: lågen beholder rolle og ydermål, pynten holder sig inden for skabet, også på fronter til siden", () => {
  for (const fam of ["skab", "skuffer", "koekken", "vinkelkoekken", "koekkenoe", "skydeskab", "vaskemoebel"]) { const glat = F.dele(F.nyFam(fam, { p: { stil: 0 } })), n = glat.filter((q) => q.m === "front" && q.s).length; for (const stil of [1, 2, 3, 4]) { const t = F.nyFam(fam, { p: { stil } }), D = F.dele(t); assert.equal(D.filter((q) => q.s && !q.pynt && (q.m === "front" || (q.m === "glas" && q.s === "laage"))).length, n, `${fam} ${stil}`); assert.ok(D.length > glat.length); const y = (L) => Math.max(...L.filter((q) => q.m === "front").map((q) => q.y + q.d / 2)); assert.ok(Math.abs(y(D) - y(glat)) < 0.01); } }
});
test("gamle ting ændrer ikke udseende, når der kommer nye valg", () => {
  const gl = { type: "egen", fam: "bord", id: "x", w: 2000, d: 950, h: 740, p: { farve: "eg", plade: 28, ben: 60, skuffer: 0 } }; assert.equal(F.valgAf(gl).sarg, 0); assert.equal(F.dele(gl).length, 5); assert.equal(F.valgAf(F.nyFam("bord")).sarg, 80);
  assert.equal(F.valgAf({ fam: "skydeskab", id: "y", p: { farve: "hvid" } }).stang, 0);
});

test("sofaer: seks former i mål, spejling, stof på polster og træ på ben, og stykliste", async () => {
  const { STOFFER, sofaGulv } = await import("../siddemoebler.js"), { styk } = await import("../komponent-stykliste.js"); assert.ok(STOFFER.length >= 16);
  for (const [w, d, form] of [[2300, 950, 0], [2800, 1650, 1], [2800, 2300, 2], [3600, 2200, 3], [2000, 850, 4], [1900, 2250, 5]]) for (const side of [0, 1]) { const t = F.nyFam("loungesofa", { w, d, p: { form, side, stof: 6, pynt: 4 } }), D = F.dele(t); for (const q of D) assert.ok(Math.abs(q.x) + q.w / 2 <= w / 2 + 2 && Math.abs(q.y) + q.d / 2 <= d / 2 + 2 && q.z + q.h <= t.h + 120, `form ${form} side ${side}: ${JSON.stringify(q)}`);
    assert.equal(F.farveAf(t, "pude"), STOFFER[6][1]); assert.equal(F.farveAf(t, "ben"), F.MATERIALER.eg[1]); assert.ok(styk(t).dele.length); }
  // Chaiselongen skifter side, og midten af en U-sofa er fri til et bord
  const tyngde = (side) => F.dele(F.nyFam("loungesofa", { w: 2800, d: 1650, p: { form: 1, side } })).filter((q) => q.y > 300).reduce((a, q) => a + q.x, 0); assert.ok(tyngde(0) > 0 && tyngde(1) < 0);
  const u = F.nyFam("loungesofa", { w: 3600, d: 2200, p: { form: 3 } }); assert.ok(!sofaGulv(u, F.valgAf(u)).some((q) => Math.abs(q.x) < q.w / 2 && Math.abs(500 - q.y) < q.d / 2));
});
