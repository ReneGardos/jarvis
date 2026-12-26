// Ret en fri konstruktion direkte: felter, træk, naboer, ord, AI-ændringer og oprydning.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as G from "../lab-geo.js";
import * as R from "../lab-ret.js";
import { byg, rensFri } from "../lab-modeller.js";
import { kollisioner } from "../lab-skil.js";
import { kontrol } from "../lab-konstruktoer.js";
import { FRI_PROMPT, RET_FRI_PROMPT } from "../lab-ord.js";
const naer = (a, b, t = 0.2) => assert.ok(Math.abs(a - b) <= t, `${a} ≠ ${b}`), M = (m) => R.maalAf(byg("fri", { model: m })), K = (m, i) => byg("fri", { model: m }).komp.filter((k) => k.src[0] === i);
const VASK = () => rensFri({ navn: "Vask", dele: [{ navn: "Vaskekumme", form: "kar", maal: [500, 400, 200], t: 1.2, r: 40, kant: 25, hul: 90, at: [0, 0, 0], mat: "rustfri" }, { navn: "Afløbsrør", form: "streng", d: 88, t: 2, at: [0, 0, 0], retning: [0, 0, -1], led: [{ slags: "lige", L: 200, navn: "Rør" }], mat: "pla" }, { navn: "Hane", form: "cylinder", d: 30, h: 250, at: [0, 210, 200], mat: "rustfri" }] });
const BORD = () => rensFri({ navn: "Bord", dele: [{ navn: "Ben", form: "kasse", maal: [50, 50, 700], at: [-500, -250, 0], antal: 2, trin: [1000, 0, 0], mat: "c24" }, { navn: "Bagben", form: "kasse", maal: [50, 50, 700], at: [-500, 250, 0], antal: 2, trin: [1000, 0, 0], mat: "c24" }, { navn: "Bordplade", form: "kasse", maal: [1200, 600, 27], at: [0, 0, 700], mat: "c24" }, { navn: "Skål", form: "kar", maal: [200, 200, 80], t: 3, r: 100, at: [0, 0, 727], mat: "keramik" }] });

test("kar: lukket legeme i ét stykke, med rigtigt rumfang, kant og hul – og rund, når rundingen er halvdelen", () => {
  const s = byg("fri", { model: VASK() }), d = s.dele.fri1; assert.ok(d.legemer.every(G.lukket)); assert.equal(d.legemer.length, 1); assert.deepEqual(d.hi.map((v, i) => Math.round(v - d.lo[i])), [550, 450, 200]); assert.ok(d.volumen < 500 * 400 * 200 * 0.03, "den er hul");
  for (const o of [{ maal: [100, 100, 50], t: 2, r: 999 }, { maal: [100, 60, 5], t: 50 }, { maal: [10, 10, 5], hul: 900 }, { maal: ["x"], kant: -4 }]) assert.ok(byg("fri", { model: rensFri({ dele: [{ form: "kar", ...o }] }) }).dele.fri1.legemer.every(G.lukket), JSON.stringify(o)); assert.match(FRI_PROMPT, /"kar"/);
});
test("en rørføring beholder sin retning, når modellen renses igen (fejlen med de løse rør)", () => {
  let m = VASK(); for (let i = 0; i < 4; i++) m = rensFri(JSON.parse(JSON.stringify(m))); assert.deepEqual(m.dele[1].dir, [0, 0, -1]); const [k] = K(m, 1); naer(k.lo[2], -200); naer(k.hi[2], 0);
});
test("felter kan læses og sættes på alle former, og modellen kan altid bygges", () => {
  const dele = [{ form: "kasse", maal: [100, 60, 20] }, { form: "kar", maal: [100, 60, 40] }, { form: "cylinder", d: 20, h: 90, akse: "x" }, { form: "roer", d: 30, t: 2, h: 100, akse: "y" }, { form: "plade", punkter: [[0, 0], [100, 0], [100, 50], [0, 50]], h: 5, huller: [{ x: 20, y: 20, d: 8 }] }, { form: "kegle", d: 60, d2: 30, h: 50, t: 2 }, { form: "profil", profil: "IPE100", h: 500 }, { form: "drejet", profil: [[0, 0], [30, 0], [30, 10], [0, 10]] }, { form: "beholder", w: 100, h2: 80, L: 200, t: 2 }, { form: "baelg", d: 60, L: 100 }, { form: "bukketroer", d: 20, t: 2, R: 40, punkter: [[0, 0, 0], [200, 0, 0], [200, 0, 200]] }, { form: "streng", d: 40, t: 2, led: [{ slags: "lige", L: 100 }, { slags: "potte", L: 200, w: 120, h: 90 }] }];
  for (const d of dele) { const m = rensFri({ dele: [{ navn: "X", ...d }] }), f = R.felter(m, 0, d.form === "streng" ? 1 : -1); assert.ok(f.maal.length >= 2 && f.sted.length >= 3, d.form); for (const q of [...f.maal, ...f.sted]) { assert.ok(Number.isFinite(q.v), `${d.form} ${q.k}`); const v = q.k === "antal" ? 3 : /^(?:at|trin)|drej/.test(q.k) ? q.v + 15 : q.k === "kant" || q.k === "hul" ? 10 : q.v * 1.1, n = R.saetFelt(m, 0, q.k, v), nu = [...R.felter(n, 0, d.form === "streng" ? 1 : -1).maal, ...R.felter(n, 0).sted].find((x) => x.k === q.k).v; naer(nu, v, 0.11); assert.ok(byg("fri", { model: n }).dele); } }
  const m = VASK(); assert.equal(R.saetFelt(m, 0, "maal.0", "abc"), m); assert.equal(R.saetFelt(m, 0, "__proto__", 5), m); assert.equal(R.saetFelt(m, 9, "h", 5), m); assert.equal(R.saetMat(m, 0, "guld"), m);
});
test("træk i en side: den modsatte bliver stående, også når delen ligger ned eller er drejet", () => {
  for (const d of [{ form: "kasse", maal: [100, 60, 20] }, { form: "kasse", maal: [100, 60, 20], akse: "x" }, { form: "kasse", maal: [100, 60, 20], akse: "y" }, { form: "kasse", maal: [100, 60, 20], drej: 90 }, { form: "kasse", maal: [100, 60, 20], akse: "x", drej: 90 }, { form: "cylinder", d: 40, h: 100, akse: "x" }, { form: "kar", maal: [100, 60, 40] }]) for (const j of [0, 1, 2]) {
    const m = rensFri({ dele: [{ navn: "X", at: [10, 20, 30], ...d }] }), a = K(m, 0)[0], b = K(R.straek(m, 0, j, 24), 0)[0]; assert.ok(R.kanStraekkes(m.dele[0], j)); naer(b.lo[j], a.lo[j]); naer(b.hi[j], a.hi[j] + 24, 0.3); }
  const v = VASK(); assert.equal(R.kanStraekkes(v.dele[1], 0), false); assert.equal(R.straek(v, 1, 0, 20), v); naer(K(R.flytDel(v, 2, [5, -3, 7]), 2)[0].lo[2], 207);
});
test("naboerne følger med: længere ben løfter bordpladen og skålen, en dybere kumme flytter hanen", () => {
  const b = BORD(), n = R.folgMed(b, R.saetFelt(b, 0, "maal.2", 800), 0); naer(K(n, 2)[0].lo[2], 800); naer(K(n, 3)[0].lo[2], 827); naer(K(n, 1)[0].lo[2], 0);
  const smal = R.folgMed(b, R.straek(b, 0, 0, 30), 0); naer(K(smal, 2)[0].lo[0], -600); naer(K(smal, 1)[0].lo[0], -525);   // resten af bordet bliver stående
  const v = VASK(), d = R.folgMed(v, R.saetFelt(v, 0, "maal.2", 250), 0); naer(K(d, 2)[0].lo[2], 250); naer(K(d, 1)[0].hi[2], 0); assert.equal(R.folgMed(v, v, 0), v);
});
test("hele tingen kan gøres større i én eller alle retninger, uden at godset bliver tykkere", () => {
  const b = BORD(), n = R.skaler(b, [1.5, 1, 1]); naer(M(n)[0], M(b)[0] * 1.5, 2); naer(M(n)[1], M(b)[1]); assert.equal(n.dele[3].t, 3); const v = R.skaler(VASK(), [1.2, 1.2, 1.2]); assert.equal(v.dele[0].t, 1.2); assert.equal(v.dele[1].d, 88); naer(v.dele[0].maal[0], 600);
});
test("kopiér, slet og tilføj", () => {
  const b = BORD(), k = R.kopier(b, 3); assert.equal(k.dele.length, 5); assert.deepEqual(kollisioner(byg("fri", { model: k })), []); assert.equal(R.slet(b, [0, 1]).dele.length, 2); assert.throws(() => R.slet(b, [0, 1, 2, 3]), /mindst én/); for (const f of ["kasse", "kar", "cylinder", "roer", "plade", "kegle"]) { const n = R.nyDel(b, f); assert.equal(n.dele.length, 5); naer(K(n, 4)[0].lo[2], 807); }
});
test("ændringer med ord uden AI – og nej tak, når noget ikke forstås", () => {
  const b = BORD(), r = (t, v = -1) => R.retMedOrd(b, t, v); naer(K(r("gør bordpladen 1500 mm lang").model, 2)[0].hi[0], 750); naer(r("bordpladen 80 cm bred").model.dele[2].maal[1], 800); naer(K(r("flyt skålen 100 mm til højre").model, 3)[0].lo[0], 0); naer(K(r("løft skålen 5 cm").model, 3)[0].lo[2], 777);
  assert.equal(r("slet skålen").model.dele.length, 3); assert.equal(r("bordpladen i rustfrit stål").model.dele[2].mat, "rustfri"); assert.equal(r("skålen i træ").model.dele[3].mat, "c24"); const to = r("skålen i alu og 120 mm høj").model.dele[3]; assert.equal(to.mat, "alu"); naer(to.maal[2], 120); naer(r("gør den 10 mm tykkere", 2).model.dele[2].maal[2], 37); naer(M(r("gør det hele 10 % større").model)[0], 1320, 3); naer(M(r("gør den 1800 mm lang").model)[0], 1800, 3);
  for (const t of ["lav en skuffe under bordet", "gør den pænere", "gør bordpladen 1500 mm lang og lav en skuffe", "flyt skålen", "hvor stor er den?", "slet flyvemaskinen", "", "lav hjul på"]) assert.equal(r(t), null, t);
  const p = R.retMedOrd(b, "benene 750 mm høje"); naer(K(p.model, 2)[0].lo[2], 750);
});
test("AI'ens ændringer lægges oven på: kun de nævnte dele, og vrøvl afvises", () => {
  const b = BORD(), q = R.brugRet(b, 'Her: {"ret":[{"nr":3,"maal":[1400,700,30]},{"nr":99,"maal":[1,1,1]}],"slet":[4],"nye":[{"navn":"Hylde<b>","form":"kasse","maal":[900,400,18],"at":[0,0,200],"mat":"c24"}],"beslag":[{"navn":"Skrue","antal":8}],"svar":"Større plade og en hylde"}');
  assert.equal(q.model.dele.length, 4); assert.deepEqual(q.model.dele[2].maal, [1400, 700, 30]); assert.deepEqual(q.model.dele[0], b.dele[0]); assert.ok(!/[<>]/.test(q.model.dele[3].navn)); assert.equal(q.model.beslag[0][1], 8); assert.equal(R.brugRet(b, "nej"), null); assert.equal(R.brugRet(b, '{"ret":[],"svar":"Hvilken?"}').model, null); assert.equal(R.brugRet(b, '{"slet":[1,2,3,4],"svar":"x"}').model, null);
  const v = VASK(); assert.deepEqual(R.brugRet(v, '{"ret":[{"nr":2,"retning":[0,1,0]}],"svar":""}').model.dele[1].dir, [0, 1, 0]); assert.match(RET_FRI_PROMPT, /"kar"/); assert.ok(!/EKSEMPEL/.test(RET_FRI_PROMPT)); assert.match(R.tilAI(b, 2), /"markeret":3/);
});
test("oprydning: dele, der ligger oven i hinanden, fjernes, og svævende dele rykkes hen", () => {
  const v = VASK(); v.dele.push({ navn: "Vægge", form: "kar", maal: [500, 400, 195], t: 3, r: 40, at: [0, 0, 1], mat: "rustfri" }, { navn: "Armatur", form: "cylinder", d: 30, h: 50, at: [150, 210, 260], mat: "rustfri" }); const q = R.reparer(v); assert.deepEqual(q.fjernet, ["Vægge"]); assert.ok(q.noter.some((n) => /Armatur/.test(n))); assert.deepEqual(kontrol(q.model, { dele: ["Vaskekumme", "Vægge", "Hane"], fjernet: q.fjernet }).fejl, []); assert.deepEqual(R.reparer(BORD()).noter, []); assert.equal(R.reparer({ dele: [] }).model.dele.length, 0);
});
