// Liv: skelet, bevægelser, frosne stillinger og leddelte modeller.
import { test } from "node:test";
import assert from "node:assert/strict";
import { checkForm, cleanForm, meshForm } from "../form3d.js";
import { FIGURER, figur } from "../form3d-figur.js";
import { farveVed } from "../print3d-foto.js";
import { scaleForm } from "../form3d-ord.js";
import * as L from "../print3d-liv.js";

test("alle figurer får et skelet, og hver bevægelse holder nettet helt og uden udtrukne flader", () => {
  for (const f of FIGURER) { const s = figur(f), m = meshForm(s, { res: 64 }), R = L.skelet(s, m); assert.ok(R.kan.length >= 2, f); assert.equal(R.i4.length, m.tri.length * 4); for (let v = 0; v < m.pos.length / 3; v++) { const w = R.VW[v * 4] + R.VW[v * 4 + 1] + R.VW[v * 4 + 2] + R.VW[v * 4 + 3]; assert.ok(Math.abs(w - 1) < 1e-4, f); } const n0 = checkForm(m).pieces; for (const k of R.kan) { const U = L.stilling(R, k, 0.37); assert.ok(U.every((M) => M.length === 12 && M.every(Number.isFinite)), `${f} ${k}`); const q = L.frys(m, R, U), c = checkForm(q); assert.equal(c.open, 0); assert.equal(c.pieces, n0); assert.ok(Math.abs(Math.min(...q.pos.filter((_, i) => i % 3 === 2))) < 1e-3); } }
});
test("de rigtige dyr kan de rigtige ting", () => {
  const kan = (f) => { const s = figur(f); return L.skelet(s, meshForm(s, { res: 48 })).kan; }; assert.ok(kan("hest").includes("løb") && !kan("hest").includes("flyv")); assert.ok(kan("ørn").includes("flyv")); assert.deepEqual(kan("haj"), ["svøm", "hop"]); assert.ok(kan("mand").includes("vink")); assert.ok(kan("bil").includes("kør") && !kan("papegøje").includes("kør"));
  assert.equal(L.slagsAf("hoved"), "hoved"); assert.equal(L.slagsAf("hov"), "fod"); assert.equal(L.slagsAf("halefjer"), ""); assert.equal(L.slagsAf("Tårn"), "");
});
test("benene bevæger sig, og kroppen bliver", () => { const s = figur("hund"), m = meshForm(s, { res: 80 }), R = L.skelet(s, m), U = L.stilling(R, "gå", 0.28); let ben = 0, krop = 0; for (let v = 0; v < m.pos.length / 3; v++) { const p = [m.pos[v * 3], m.pos[v * 3 + 1], m.pos[v * 3 + 2]], q = [0, 0, 0]; for (let j = 0; j < 4; j++) { const w = R.VW[v * 4 + j]; if (w) L.paaPunkt(U[R.VI[v * 4 + j]], ...p).forEach((x, i) => (q[i] += x * w)); } const d = Math.hypot(...q.map((x, i) => x - p[i])); if (p[2] < 6) ben = Math.max(ben, d); else if (p[2] > 45 && Math.abs(p[1]) < 10) krop = Math.max(krop, d); } assert.ok(ben > 8 && krop < 5, `${ben} ${krop}`); });
test("AI-byggede og ukendte ting kan også leve", () => {
  const k = (parts) => { const s = { parts: cleanForm(parts) }; return L.skelet(s, meshForm(s, { res: 48 })); }, blok = k([{ type: "box", size: [20, 20, 40], at: [0, 0, 20] }]); assert.equal(blok.slags, "blød"); assert.deepEqual(blok.kan, ["dans", "hop"]);
  const bot = k([{ name: "krop", type: "box", size: [30, 20, 30], at: [0, 0, 35] }, { name: "hoved", type: "ball", size: [20, 20, 20], at: [0, 0, 58] }, { name: "ben", type: "cyl", r: 5, h: 24, at: [8, 0, 12], mirror: "x" }, { name: "arm", type: "pill", a: [16, 0, 45], b: [24, 0, 25], r: 4, mirror: "x" }]); assert.equal(bot.B.ben.length, 2); assert.equal(bot.B.arme.length, 2); assert.ok(bot.kan.includes("gå") && bot.kan.includes("vink")); const helt = L.skelet(null, meshForm({ parts: [{ type: "ball", size: [20, 20, 20], at: [0, 0, 10] }] }, { res: 40 })); assert.equal(helt.slags, "blød");
});
test("fuglen slår vingerne ud", () => { const s = figur("ørn"), a = meshForm(s, { res: 60 }), b = meshForm(L.slaaUd(s), { res: 60 }); assert.ok(b.size[0] > a.size[0] * 2); assert.equal(checkForm(b).pieces, 1); assert.equal(L.slaaUd(figur("hund")).udslaaet, undefined); });
test("leddelt: adskilte, lukkede led, også efter en ændring af størrelsen", () => {
  for (const f of ["haj", "hund", "ræv"]) { const m = meshForm({ ...figur(f), led: {} }, { res: 80 }), c = checkForm(m); assert.ok(m.led.n >= 3, f); assert.equal(c.pieces, m.led.n, f); assert.equal(c.open, 0, f); assert.ok(m.led.luft >= 0.45); const R = L.skelet({ led: {} }, m); assert.equal(R.B.length, m.led.n, f); assert.deepEqual(R.kan, ["vrik", "hop"]); }
  const stor = meshForm({ ...scaleForm(figur("haj"), 1.6), led: {} }, { res: 80 }); assert.equal(checkForm(stor).pieces, stor.led.n); const tynd = meshForm({ parts: [{ type: "box", size: [60, 40, 3], at: [0, 0, 1.5] }], led: {} }, { res: 60 }); assert.equal(tynd.led, null); assert.equal(checkForm(tynd).pieces, 1);
});
test("farverne følger med, når en stilling fryses", () => { const m = meshForm({ parts: [{ type: "box", size: [20, 20, 20], at: [0, 0, 10], color: "#ff0000" }, { type: "box", size: [20, 20, 20], at: [0, 0, 29], color: "#0000ff" }] }, { res: 40 }), q = { ...m, pos: m.pos.map((v, i) => (i % 3 === 2 ? v - m.size[2] / 2 : v)) }, f = L.farverAfNet(q, 40); assert.equal(farveVed(f, 10, 0, -12), "#ff0000"); assert.equal(farveVed(f, 10, 0, 12), "#0000ff"); });
test("ordene", () => {
  assert.deepEqual(L.livI("Få den til at løbe"), { mode: "løb" }); assert.deepEqual(L.livI("gør den levende"), { mode: "" }); assert.deepEqual(L.livI("lad den flyve"), { mode: "flyv" }); assert.deepEqual(L.livI("frys"), { frys: true }); assert.deepEqual(L.livI("stå stille"), { stop: true });
  for (const t of ["gør den rød", "gør den større", "kan den holde til 5 kg?", "kan den printes?", "lav en kørestol", "lad den være 10 cm høj", "stopur"]) assert.equal(L.livI(t), null, t); assert.deepEqual(L.livDel("lav en hund, der løber"), ["lav en hund", "løb"]); assert.equal(L.livDel("lav en hund"), null); assert.ok(L.vilLed("gør den leddelt") && !L.vilLed("gør den rød"));
});
