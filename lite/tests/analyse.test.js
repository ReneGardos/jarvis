import test from "node:test"; import assert from "node:assert/strict";
import * as A from "../analyse.js"; import { husFraTekst } from "../arkitekt-ord.js"; import { applyOps } from "../cad-ops.js";
/** Ét rum på 4 × 5 m med et vindue mod syd. */
const kasse = (vb = 2000, sill = 900, h = 1200, roof = { type: "flat", overhang: 0 }) => ({ units: "mm", wallHeight: 2600, slab: true, roof, build: { ext: "hulmur", int: "let", roof: "fladt", floor: "terraen", ins: {} }, labels: [{ text: "Stue", x: 2500, y: 2000 }], items: [], walls: [[0, 0, 5000, 0, [{ type: "window", pos: 2500, width: vb, sill, height: h }]], [5000, 0, 5000, 4000, []], [5000, 4000, 0, 4000, [{ type: "door", pos: 1000, width: 900, height: 2100, style: "massiv" }]], [0, 4000, 0, 0, []]].map(([x1, y1, x2, y2, openings], i) => ({ id: "w" + i, x1, y1, x2, y2, thickness: 400, type: "ext", openings })) });
const HUS = ["Tegn et moderne hus på 170 m² med tre værelser og garage", "Tegn et hus på 180 m² i to etager med fire værelser", "Tegn et hus på 140 m² med tre værelser og sadeltag"].map((t) => applyOps(husFraTekst(t).m, [{ op: "indret" }]).m);
const R = (m) => A.dagslys(m, 0).rum[0];
test("dagslys: mere glas giver mere lys, lyset falder ind i rummet, og udhæng skygger", () => {
  const a = R(kasse(1000)), b = R(kasse(3000)); assert.ok(b.median > a.median * 1.6, `${a.median} ${b.median}`); assert.ok(a.median > 0.2 && b.median < 12);
  const ved = b.celler.filter((c) => c[1] < 900 && Math.abs(c[0] - 2500) < 500), bag = b.celler.filter((c) => c[1] > 3300); const g = (L) => L.reduce((s, c) => s + c[2], 0) / L.length; assert.ok(g(ved) > g(bag) * 3);
  assert.ok(R(kasse(3000, 900, 1200, { type: "gable", pitch: 25, overhang: 1500 })).median < b.median);
});
test("dagslys: et vindue uden for et punkts plan giver samme svar som håndregningen", () => {
  // Himmellys gennem en lille rude lige over for et punkt: τ·karm·L(θ)·sinθ·dω / (7π/9)
  const m = kasse(400, 1450, 400), c = R(m).celler.filter((q) => Math.abs(q[0] - 2500) < 160).find((q) => q[1] > 2000 && q[1] < 2400), D = c[1] - 80, z = 800, r = Math.hypot(D, z), s = z / r, dw = (400 * 400 * (D / r)) / r ** 2, Wg = 0.4 * 0.4 * 0.75, A0 = 2 * R(m).areal + 2 * (4.6 + 3.6) * 2.6, irc = (0.7 * Wg * 17.5) / (A0 * 0.5);
  const haand = ((0.7 * 0.75 * ((1 + 2 * s) / 3) * s * dw) / ((7 * Math.PI) / 9)) * 100 + irc; assert.ok(Math.abs(c[2] - haand) < haand * 0.08, `${c[2]} mod ${haand}`);
});
test("sol: syd for huset er der mere sol end nord for, og december er kortest", () => {
  const m = kasse(), S = A.solplan(m, 80), nord = S.celler.filter((c) => c[1] > 4500 && c[1] < 6500 && c[0] > 500 && c[0] < 4500), syd = S.celler.filter((c) => c[1] < -900 && c[1] > -3000 && c[0] > 500 && c[0] < 4500), g = (L) => L.reduce((s, c) => s + c[2], 0) / L.length; assert.ok(g(syd) > g(nord) + 4); assert.ok(A.solplan(m, 355).dagslaengde < A.solplan(m, 172).dagslaengde - 8);
  const r = S.rum[0]; assert.ok(r.fra < 11 && r.til > 13, JSON.stringify(r)); assert.equal(A.retninger(m).alle.length, 4);
});
test("klima: tallene hænger sammen, og grænserne er dem fra BR18", () => {
  assert.deepEqual(A.KLIMAKRAV, [[2025, 6.7], [2027, 6.0], [2029, 5.4]]); const e = A.snitEmis("el"); assert.ok(e > 0.0248 && e < 0.035, String(e)); assert.ok(A.snitEmis("fj") < e);
  for (const m of HUS) { const k = A.klima(m); assert.ok(k.total > 2 && k.total < 14, String(k.total)); assert.ok(Math.abs(k.dele.reduce((s, d) => s + d.pr, 0) + k.drift - k.total) < 0.03); for (const f of A.klimaForslag(m).forslag) { assert.ok(f.total < k.total); assert.equal(A.klima(f.model).total, f.total); } }
  const m = kasse(), let_ = A.lagKlima({ navn: "Beton", d: 100, lambda: 1.7, cat: "concrete" })[0]; assert.ok(Math.abs(let_ - 25.27) < 0.01); assert.ok(A.klima({ ...m, analyse: { varme: "gas" } }).drift > A.klima(m).drift * 2);
});
test("hvert lag i alle Jarvis' opbygninger har et klimatal", async () => { const { CONSTRUCTIONS } = await import("../cad-build.js"); for (const del of Object.values(CONSTRUCTIONS)) for (const c of Object.values(del)) for (const l of c.layers) { const [v, liv] = A.lagKlima(l); assert.ok(Number.isFinite(v) && v >= 0 && v < 90 && liv > 0, `${l.navn} ${v}`); } });
test("modeltjek: finder køkken foran vindue og hæver underkanten uden at flytte overkanten", () => {
  const m = kasse(2400, 300, 1800); m.items = [{ id: 1, type: "koekken", x: 2500, y: 520, w: 2400, d: 600, rot: 180 }]; const F = A.modeltjek(m), f = F.find((q) => q.ret?.art === "brystning"); assert.ok(f, JSON.stringify(F)); const x = A.retFejl(m, f.ret), o = x.walls[0].openings[0]; assert.equal(o.sill, 1000); assert.equal(o.sill + o.height, 2100); assert.ok(!A.modeltjek(x).some((q) => /vindue/.test(q.titel))); assert.equal(m.walls[0].openings[0].sill, 300);
});
test("modeltjek: rum uden dør, væg i vindue og møbel foran dør", () => {
  const m = kasse(); m.walls.push({ id: "i", x1: 2500, y1: 0, x2: 2500, y2: 4000, thickness: 100, type: "int", openings: [] }); m.labels = [{ text: "Stue", x: 1000, y: 2000 }, { text: "Kontor", x: 4000, y: 2000 }]; m.items = [{ id: 7, type: "kommode", x: 4000, y: 3400, rot: 0 }]; const F = A.modeltjek(m).map((q) => q.titel); assert.ok(F.some((t) => /rammer et vindue/.test(t)), F.join()); assert.ok(F.some((t) => /ingen dør/.test(t)), F.join()); assert.ok(F.some((t) => /spærrer en dør/.test(t)), F.join());
});
test("rettelserne giver færre fejl og ændrer ikke den oprindelige tegning", () => { for (const m of HUS) { const j = JSON.stringify(m); let x = m; const n = A.modeltjek(m).filter((q) => q.ret).length; for (let i = 0; i < 12; i++) { const q = A.modeltjek(x).find((z) => z.ret); if (!q) break; x = A.retFejl(x, q.ret); } assert.equal(A.modeltjek(x).filter((q) => q.ret).length, 0); assert.ok(n === 0 || A.modeltjek(x).length < A.modeltjek(m).length); assert.equal(JSON.stringify(m), j); } });
test("varianter: gem, skift og slet, højst fire, og en variant gemmer ikke de andre i sig", () => { let m = A.gemVariant(HUS[2], "Et"); assert.equal(m.varianter[0].model.varianter, undefined); m = { ...m, roof: { ...m.roof, pitch: 41 } }; m = A.gemVariant(m, "To"); const x = A.brugVariant(m, m.varianter[0].id); assert.notEqual(x.roof.pitch, 41); assert.equal(x.varianter.length, 2); m = A.gemVariant(A.gemVariant(m), ""); assert.throws(() => A.gemVariant(m)); assert.equal(A.sletVariant(m, m.varianter[0].id).varianter.length, 3); });
test("kortene er gyldige, og ordene finder den rigtige fane", () => { for (const m of HUS) for (const s of [A.dagslysSVG(A.dagslys(m, 0)), A.solSVG(A.solplan(m, 172)), A.tjekSVG(m, A.modeltjek(m), 0)]) { assert.match(s, /^<svg.*<\/svg>$/s); assert.doesNotMatch(s, /NaN|undefined|Infinity/); } assert.equal(A.faneFraTekst("Er der nok dagslys i stuen?"), "lys"); assert.equal(A.faneFraTekst("hvad er klimaaftrykket"), "klima"); assert.equal(A.faneFraTekst("vis soltimer"), "sol"); assert.equal(A.faneFraTekst("gør stuen større"), null); });
