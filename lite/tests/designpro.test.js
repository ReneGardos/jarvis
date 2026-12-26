import test from "node:test";
import assert from "node:assert/strict";
import { demoHouse, estimate } from "../cad.js";
import { applyBuild, outwardSign } from "../cad-build.js";
import { facadeProSVG } from "../cad-plan.js";
import { applyDesign, coverOf, designOf, facadeOf, rammeFarve, FACADES, COVERS, facadePattern } from "../design.js";
import * as P from "../design-pro.js";
import { traceToModel } from "../plan-trace.js";
import { HUS } from "./plantrace.test.js";

const hus = () => applyBuild(demoHouse(), {}), rene = () => applyBuild(traceToModel(HUS, { aspect: 1300 / 1390 }), {}), sadel = () => ({ ...hus(), roof: { type: "gable", pitch: 35, overhang: 400 } });
test("uden avancerede valg er tegningen og materialet som før", () => {
  const m = hus(); assert.equal(P.harPro(m), false); assert.equal(facadeOf(m), FACADES.tegl_roed); assert.doesNotMatch(facadeProSVG(m, "south"), /skodde/); assert.equal(P.kasser3d(m, outwardSign).length, 0);
  const s = P.shaderData(m, 2600); assert.ok(s.pat.every((p) => p === 1) && s.under < 0 && s.gavlFra > 1e8); });
test("egne farver gælder overalt, og et nyt materiale nulstiller farven", () => {
  let m = P.medPro(hus(), { farver: { facade: "#703731", tag: "#111111", ramme: "#114232", rende: "ikke en farve" } });
  assert.equal(facadeOf(m).color, "#703731"); assert.equal(coverOf(m).color, "#111111"); assert.equal(rammeFarve(m), "#114232"); assert.equal(P.proOf(m).farver.rende, undefined); assert.equal(designOf(m).facade, "tegl_roed"); assert.match(facadeProSVG(m, "south"), /#703731/);
  m = applyDesign(m, { facade: "puds_hvid" }); assert.equal(facadeOf(m).color, FACADES.puds_hvid.color); assert.equal(coverOf(m).color, "#111111"); assert.equal(applyDesign(m, { style: "funkis" }, { buildFn: applyBuild }).design.pro, undefined); });
test("flere materialer: nederst, sokkel, gavl og hver side – arealerne går op", () => {
  const m = P.medPro(sadel(), { delt: { under: "tegl_sort", h: 1000 }, gavl: "trae_natur", sider: { north: "puds_hvid" }, sokkel: { h: 200 } }), Z = P.zoner(m, "south", 0, 2600);
  assert.deepEqual(Z.map((z) => [z.z0, z.z1, z.slags]), [[0, 200, "sokkel"], [200, 1000, "under"], [1000, 2600, "hoved"]]); assert.equal(P.zoner(m, "north", 0, 2600)[2].F.navn, "Hvid puds");
  const M = P.materialer(m), vaeg = M.filter((x) => x.slags !== "gavl").reduce((s, x) => s + x.m2, 0), q = estimate(m); assert.ok(Math.abs(vaeg - q.extWallArea) < 1, `${vaeg} mod ${q.extWallArea}`); assert.ok(M.some((x) => x.slags === "gavl" && x.m2 > 3));
  const S = P.shaderData(m, 2600); assert.deepEqual([S.under, S.sokkel, S.gavlFra, S.pat[2], S.pat[6]], [1000, 200, 2600, 7, 3]); assert.match(facadeProSVG(m, "east"), new RegExp(FACADES.trae_natur.color)); });
test("detaljer tegnes i 2D og 3D, skodder kun hvor der er plads, og aldrig på døre", () => {
  const m = P.medPro(rene(), { indfatning: "trae", skodder: "lamel", stik: "rulskifte", gesims: true, hjoerner: true }), K = P.kasser3d(m, outwardSign), slags = new Set(K.map((k) => k.slags)); assert.deepEqual([...slags].sort(), ["gesims", "hjoerne", "indfatning", "skodde", "stik"]);
  assert.ok(K.every((k) => [k.w, k.h, k.d, k.x, k.y, k.z].every(Number.isFinite) && k.w > 0)); for (const s of ["south", "north", "east", "west"]) assert.doesNotMatch(facadeProSVG(m, s), /NaN|undefined/); assert.match(facadeProSVG(m, "south"), /class="skodde"/);
  assert.equal(P.skoddeBredde(1200, 100), 0); assert.equal(P.skoddeBredde(1200, 400), 400); assert.equal(P.detaljer2d(P.medPro(hus(), { skodder: "lamel" }), { u: 0, sill: 0, w: 900, h: 2100, type: "door" }, FACADES.tegl_roed), "");
  assert.ok(P.raad(P.medPro(applyDesign(hus(), { facade: "puds_hvid" }), { stik: "bue" })).some((r) => /tegl/.test(r.text))); });
test("forbandt: hvert mønster er gyldigt og forskelligt", () => {
  const s = Object.keys(P.FORBANDT).map((f) => facadePattern("x", { ...FACADES.tegl_roed, forbandt: f })); assert.equal(new Set(s).size, 4); for (const q of s) assert.doesNotMatch(q, /NaN|undefined/); });
test("forslag: ni designs til huset, taget passer til hældningen, form og vinduer er urørt", () => {
  for (const m of [hus(), sadel(), rene(), { ...hus(), roof: { type: "flat", pitch: 2 } }]) { const F = P.forslag(m); assert.equal(F.length, 9); assert.equal(new Set(F.map((f) => JSON.stringify(f.m.design))).size, 9);
    for (const f of F) { assert.equal(JSON.stringify(f.m.walls), JSON.stringify(m.walls)); assert.deepEqual(f.m.roof, m.roof); assert.ok(f.total > 50000, f.navn); const c = COVERS[designOf(f.m).cover], p = m.roof.pitch ?? 30; if (m.roof.type !== "flat") assert.ok(p >= c.pitch[0] && p <= c.pitch[1], `${f.navn}: ${c.navn} på ${p}°`); assert.doesNotMatch(facadeProSVG(f.m, "south", { ren: true }), /NaN|undefined/); } } });
test("pris: hvert materiale og hver detalje for sig, og kun yderdøre tæller", () => {
  const m = P.medPro(rene(), { gavl: "trae_natur", skodder: "lamel", sokkel: { h: 200 } }), c = P.prisPro(m), post = c.rows.map((r) => r.post).join("|"); assert.match(post, /Lærk\/natur, lodret \(gavl\)/); assert.match(post, /Skodder: lameller \(skøn\)/); assert.equal(c.total, c.rows.reduce((s, r) => s + r.beløb, 0));
  const yder = m.walls.filter((w) => w.type !== "int").flatMap((w) => w.openings || []).filter((o) => o.type === "door").length; assert.equal(c.rows.find((r) => /^Yderdøre/.test(r.post)).mængde, yder); });
test("ønsker med ord læses del for del, og det, der ikke forstås, siges", () => {
  const u = P.designFraTekst(sadel(), "hvid puds, lærk i gavlen, sorte vinduer og sokkel på 30 cm, grønne skodder, nederst 1,2 m sort tegl, antracit tag, lilla elefant"), p = P.proOf(u.m);
  assert.equal(designOf(u.m).facade, "puds_hvid"); assert.equal(p.gavl, "trae_natur"); assert.equal(designOf(u.m).window.color, "sort"); assert.equal(p.sokkel.h, 300); assert.equal(p.skodder, "fyldning"); assert.deepEqual(p.delt, { under: "tegl_sort", h: 1200 }); assert.equal(p.farver.tag, "#383e42"); assert.deepEqual(u.ikke, ["lilla elefant"]);
  assert.equal(P.proOf(P.designFraTekst(u.m, "uden skodder").m).skodder, "ingen"); assert.equal(P.designFraTekst(hus(), "bla").gjort.length, 0); });
test("gem, brug og slet designs på tegningen", () => {
  let m = P.gemDesign(P.medPro(hus(), { gesims: true }), "Med gesims"); m = P.medPro(m, { gesims: false, farver: { facade: "#114232" } }); m = P.gemDesign(m, ""); assert.deepEqual(P.gemte(m).map((g) => g.navn), ["Med gesims", "Design 2"]);
  m = P.brugGemt(m, "g1"); assert.equal(P.proOf(m).gesims, true); assert.equal(facadeOf(m).color, FACADES.tegl_roed.color); assert.equal(P.gemte(P.sletDesign(m, "g1")).length, 1); });
test("ret ét vindue eller alle med samme mål; umulige mål afvises med en grund", () => {
  const m = rene(), wi = m.walls.findIndex((w) => w.type !== "int" && w.openings.some((o) => o.type === "window" && o.width === 1300)), oi = m.walls[wi].openings.findIndex((o) => o.width === 1300);
  const en = P.retAabning(m, wi, oi, { height: 1300 }); assert.equal(en.antal, 1); const ens = P.retAabning(m, wi, oi, { height: 1300 }, "ens"); assert.ok(ens.antal > 1); assert.match(P.retAabning(m, wi, oi, { height: 2600 }).fejl, /loftet/); assert.match(P.retAabning(m, wi, oi, { width: 9000 }).fejl, /hjørnet|naboen/); assert.ok(P.retAabning(m, 99, 0, {}).fejl);
  assert.match(facadeProSVG(m, "south"), /data-op="\d+:\d+"/); for (const s of ["south", "north", "east", "west"]) for (const [, a, b] of facadeProSVG(m, s).matchAll(/data-op="(\d+):(\d+)"/g)) assert.ok(m.walls[a].type !== "int" && m.walls[a].openings[b]); });
