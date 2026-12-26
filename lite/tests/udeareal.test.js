// Udearealerne: ligger rigtigt om huset, er i rigtige materialer, og vises ens på situationsplan, stueplan, facader og fotobilleder.
import { test } from "node:test";
import assert from "node:assert/strict";
import { forstaa, husFraTekst, udfoer } from "../arkitekt-ord.js";
import { applyOps } from "../cad-ops.js";
import { demoHouse, validateModel, wallGeom } from "../cad.js";
import { facadeProSVG, sheetSVG, sitePlanSVG } from "../cad-plan.js";
import { drawingSet } from "../tegningssaet.js";
import { fotoScene } from "../foto-blender.js";
import { have } from "../foto-gpu.js";
import { houseBox, moveSiteElement, siteCost, siteParts, UDEMAT, udematAf, udePattern } from "../site-elements.js";
import { fjernUdearealer, havebord, havemoebler, lavUdearealer, udeplan, yderdoere } from "../udeareal.js";

const TEKST = ["Tegn et moderne hus på 170 m² med tre værelser og garage", "Tegn et hus på 180 m² i to etager med fire værelser", "Tegn et nordisk hus på 170 m² i to etager med fire værelser", "Tegn et hus på 120 m² med tre værelser"], HUSE = TEKST.map((t) => husFraTekst(t).m), GRUND = [[-9000, -11000], [20000, -12000], [21000, 26000], [-9000, 25000]];
const over = (a, b, e = 0) => a.x0 < b.x1 - e && a.x1 > b.x0 + e && a.y0 < b.y1 - e && a.y1 > b.y0 + e;
const nr = (s) => assert.ok(!/NaN|undefined|Infinity/.test(s), (/.{60}(?:NaN|undefined|Infinity).{40}/.exec(s) || [])[0]);

test("nye huse får terrasse, indkørsel, sti og træer, og intet ligger oven i huset eller hinanden", () => {
  for (const [i, m] of HUSE.entries()) {
    const U = udeplan(m), typer = U.dele.map((e) => e.type); for (const t of ["terrasse", "indkoersel", "sti"]) assert.ok(typer.includes(t), `${TEKST[i]}: ${t}`); assert.ok(U.traeer.length >= 3); assert.ok(U.bede.length >= 2); assert.ok(U.dele.every((e) => UDEMAT[e.mat]?.til.includes(e.type)));
    const V = m.walls.filter((w) => w.type !== "int"), hb = houseBox(m); for (const e of U.dele) for (const w of V) { const g = wallGeom(w), mid = { x0: Math.min(w.x1, w.x2), x1: Math.max(w.x1, w.x2), y0: Math.min(w.y1, w.y2), y1: Math.max(w.y1, w.y2) }; void g; assert.ok(!over(e, mid, 5), `${TEKST[i]}: ${e.type} går gennem en væg`); }
    for (const a of U.dele) for (const b of U.dele) if (a !== b) assert.ok(!over(a, b, 10), `${TEKST[i]}: ${a.type} og ${b.type} ligger oven i hinanden`);
    for (const t of U.traeer) { const q = { x0: t.x - t.d / 2, x1: t.x + t.d / 2, y0: t.y - t.d / 2, y1: t.y + t.d / 2 }; assert.ok(!over(q, hb)); assert.ok(U.dele.every((e) => !over(q, e)), "træ på belægningen"); }
    const port = yderdoere(m).find((d) => d.slags === "port"), ind = U.dele.find((e) => e.type === "indkoersel"); if (port) assert.ok(port.x > ind.x0 && port.x < ind.x1, "indkørslen går til porten");
    assert.deepEqual(validateModel(m).errors, []);
  }
});
test("kendt grund: alt holdes inden for skel, hækken er åben ved indkørslen, og resultatet er det samme hver gang", () => {
  const m = { ...fjernUdearealer(HUSE[1]), site: { grundPts: GRUND } }, a = lavUdearealer(m).m, b = lavUdearealer(m).m, U = udeplan(a); assert.deepEqual(U.traeer, udeplan(b).traeer); assert.ok(U.haek.length >= 4); for (const e of U.dele) assert.ok(e.x0 >= -9001 && e.x1 <= 21001 && e.y0 >= -12001 && e.y1 <= 26001);
  const ud = U.dele.filter((e) => e.type !== "terrasse"); for (const [p, q] of U.haek) for (const e of ud) for (const s of [0.1, 0.5, 0.9]) { const x = p[0] + (q[0] - p[0]) * s, y = p[1] + (q[1] - p[1]) * s; assert.ok(!(x > e.x0 && x < e.x1 && y > e.y0 && y < e.y1), "hæk på tværs af indkørslen"); }
});
test("ord: materialer og hele haven, og det, man selv har flyttet, bliver liggende", () => {
  const m = HUSE[0]; assert.deepEqual(forstaa("Tegn udearealerne", m), [{ op: "udearealer" }]); assert.deepEqual(forstaa("Indret haven", demoHouse()), [{ op: "udearealer" }]); assert.deepEqual(forstaa("Lav terrassen i hårdttræ", m), [{ op: "udemateriale", hvad: "terrasse", materiale: "haardttrae" }]); assert.deepEqual(forstaa("Indkørsel med grus", m), [{ op: "udemateriale", hvad: "indkoersel", materiale: "grus" }]);
  const r = udfoer(m, forstaa("Indkørslen skal være i asfalt", m)); assert.match(r.gjort[0], /asfalt/); assert.equal(siteParts(r.m).find((e) => e.type === "indkoersel").mat, "asfalt"); assert.match(applyOps(m, [{ op: "udemateriale", hvad: "terrasse", materiale: "asfalt" }]).fejl[0], /bruges ikke/);
  const t = siteParts(m).find((e) => e.type === "terrasse"), f = moveSiteElement(m, t.id, [(t.x0 + t.x1) / 2, (t.y0 + t.y1) / 2 + 1500]), igen = lavUdearealer(f).m; assert.deepEqual(siteParts(igen).filter((e) => e.type === "terrasse").map((e) => e.y0), [siteParts(f).find((e) => e.id === t.id).y0]); assert.equal(siteParts(lavUdearealer(r.m).m).find((e) => e.type === "indkoersel").mat, "asfalt", "valgt materiale bliver");
  assert.equal(udematAf("terrasse i lærk"), "laerk"); assert.equal(udematAf("60x60 fliser"), "fliser"); assert.equal(udematAf("noget pænt"), null);
});
test("huset ændres: haven følger med, og en tilbygning kommer ikke til at stå på terrassen", () => {
  const m = HUSE[3], r = udfoer(m, forstaa("tilføj en tilbygning på 20 m2 mod nord", m)); assert.ok(r.changed, r.fejl.join()); for (const e of siteParts(r.m)) for (const w of r.m.walls.filter((w) => w.type !== "int")) assert.ok(!over(e, { x0: Math.min(w.x1, w.x2), x1: Math.max(w.x1, w.x2), y0: Math.min(w.y1, w.y2), y1: Math.max(w.y1, w.y2) }, 5), e.type);
});
test("tegningerne viser omgivelserne, og et hus uden have ser ud som før", () => {
  for (const m of HUSE) { const s = sitePlanSVG(m), f = facadeProSVG(m, "south"), p = sheetSVG(m); [s, f, p].forEach(nr); assert.match(s, /ude-trae/); assert.match(s, /ude-tag/); assert.match(s, /antaget udsnit/); assert.match(s, /Lærkebrædder/); assert.match(f, /ude-person/); assert.match(p, /ude-plan/); }
  const D = demoHouse(); assert.doesNotMatch(sitePlanSVG(D) + facadeProSVG(D, "north") + sheetSVG(D), /ude-/); const S = drawingSet(HUSE[0]); assert.ok(S.ark.find((a) => a.nr === "A-01").svg.includes("ude-trae")); assert.ok(S.ark.some((a) => a.nr.startsWith("A-2") && a.svg.includes("ude-person")));
  for (const k of Object.keys(UDEMAT)) { nr(udePattern("x", k, true) + udePattern("x", k, false)); assert.ok(udePattern("x", k).includes("<pattern")); }
});
test("priser og møbler: valgt materiale styrer prisen, og havebordet står på terrassen", () => {
  const m = HUSE[0], t = siteParts(m).find((e) => e.type === "terrasse"), pris = (x) => siteCost(x).find((r) => /Terrasse/.test(r.post)).beløb; assert.equal(pris(m), Math.round(t.areal * UDEMAT.laerk.kr)); const b = havebord(t); assert.ok(b.x > t.x0 && b.x < t.x1 && b.y > t.y0 && b.y < t.y1); for (const q of havemoebler(b)) { assert.ok(q[0] >= t.x0 && q[3] <= t.x1 && q[1] >= t.y0 && q[4] <= t.y1, "møbel uden for terrassen"); assert.ok(q[0] < q[3] && q[1] < q[4] && q[2] < q[5]); }
});
test("fotobilleder: samme materialer og træer som på tegningen, og ingen belægning oven i hinanden", async () => {
  const S = await fotoScene(HUSE[0], { billeder: ["gade", "have", "luft"] }); for (const n of ["ude_laerk", "ude_sten", "ude_fliser", "havetrae"]) assert.ok(S.dele.some((d) => d.mat === n) && S.mat[n], n); assert.equal(S.traeer.length, udeplan(HUSE[0]).traeer.length); const G = have(S, S.kameraer[2]); assert.ok(G.every((d) => d.v.every(Number.isFinite)));
});
