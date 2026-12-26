import test from "node:test";
import assert from "node:assert/strict";
import { demoHouse, estimate, stacked } from "../cad.js";
import { applyBuild, outwardSign } from "../cad-build.js";
import { facadeProSVG } from "../cad-plan.js";
import { applyDesign, coverOf, designOf, facadeOf, rammeFarve, FACADES, COVERS, facadePattern } from "../design.js";
import * as P from "../design-pro.js";
import * as M from "../design-motor.js";
import { designArk, designPdf } from "../design-ark.js";
import { fotoScene } from "../foto-blender.js";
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

// ---------------- Udstyr, idéer, vurdering, 50 år, sammenligning og ark ----------------
const toEt = () => ({ ...rene(), floors: 2 });
test("udstyr: sættes kun, hvor der er plads, ens i 2D og 3D, og siges, når det ikke kan lade sig gøre", () => {
  const m = P.medPro(rene(), { udstyr: { felt: "alle", kasser: "alle", markiser: "south", espalier: "alle", lamper: "opned", baldakin: "flad", nummer: "14b", vaern: true, baand: true } }), U = P.alleUdstyr(m), har = P.oppe(m);
  assert.deepEqual([...har].sort(), ["baldakin", "espalier", "felt", "kasser", "lamper", "markiser", "nummer"]); assert.ok(P.raad(m).some((r) => /Bånd mellem etagerne: ikke sat op/.test(r.text))); assert.doesNotMatch(P.beskriv(m), /bånd/);
  const K = P.kasser3d(m, outwardSign).filter((k) => k.udstyr); assert.equal(K.length, U.length); for (const k of K) { const q = P.krop(k); assert.ok(q.pts.every((h) => h.every(Number.isFinite)) && q.faces.every((f) => f.every((i) => q.pts[i]))); }
  const svg = facadeProSVG(m, "south"); assert.match(svg, /ud-markise/); assert.match(svg, />14B</); assert.doesNotMatch(facadeProSVG(m, "north"), /ud-markise/); for (const s of ["south", "north", "east", "west"]) assert.doesNotMatch(facadeProSVG(m, s, { nat: true }), /NaN|undefined/);
  const c = P.prisPro(m); assert.equal(c.total, c.rows.reduce((s, r) => s + r.beløb, 0)); assert.equal(c.rows.find((r) => /^Markiser/.test(r.post)).mængde, U.filter((k) => k.slags === "markise").length); assert.deepEqual(P.proOf(P.medPro(hus(), { udstyr: { markiser: "op", nummer: "<b>", lamper: "x" } })).udstyr, {}); });
test("markiser falder udad, og alt udstyr sidder uden på muren", () => {
  const m = P.medPro(rene(), { udstyr: { markiser: "alle", kasser: "alle" } });
  for (const k of P.kasser3d(m, outwardSign).filter((q) => q.slags === "markise")) { const H = P.hjoerner(k), ud = [-Math.sin(k.ang) * k.sg, Math.cos(k.ang) * k.sg], d = (p) => p[0] * ud[0] + p[1] * ud[1], s = [...H].sort((a, b) => d(a) - d(b)); assert.ok((s[0][2] + s[1][2]) / 2 > (s[6][2] + s[7][2]) / 2 + 200, "markisen skal falde udad"); } });
test("1. sal: værn, og ét vindue kan rettes uden at røre stueplan", () => {
  let m = toEt(); const keys = [...facadeProSVG(m, "south").matchAll(/data-op="(\d+):(\d+):1"/g)].map((q) => [+q[1], +q[2], 1]); assert.ok(keys.length > 1); const v = keys.find((k) => P.aabning(m, k).height > 900), foer = P.aabning(m, v), u = P.retAabning(m, v[0], v[1], { sill: 200, height: 2000 }, "en", 1); assert.equal(u.fejl, undefined); assert.equal(u.antal, 1);
  assert.equal(P.aabning(u.m, v).sill, 200); assert.deepEqual(u.m.walls, m.walls); assert.notEqual(foer.sill, 200); assert.ok(P.raad(u.m).some((r) => /uden værn/.test(r.text))); m = P.medPro(u.m, { udstyr: { vaern: true, baand: true } }); assert.ok(P.oppe(m).has("vaern") && P.oppe(m).has("baand")); const sl = (x) => P.kasser3d(x, outwardSign).filter((k) => k.udstyr).map((k) => [k.slags, Math.round(k.x), Math.round(k.y), Math.round(k.z)].join()).sort(); assert.deepEqual(sl(stacked(m)), sl(m), "3D får huset med etagerne lagt sammen – delene skal sidde ens"); assert.ok(!P.raad(m).some((r) => /uden værn/.test(r.text))); });
test("idéer: seks nye pr. runde uden gentagelser, låse holder, taget passer, og huset er urørt", () => {
  for (const m of [rene(), sadel(), { ...hus(), roof: { type: "flat", pitch: 2 } }, { ...hus(), roof: { type: "hip", pitch: 30 } }]) for (const oenske of Object.keys(M.OENSKER)) { const A = M.ideer(m, { oenske }), B = M.ideer(m, { oenske, runde: 1 }); assert.equal(A.length, 6); assert.equal(new Set([...A, ...B].map((x) => x.id)).size, 12);
    for (const x of A) { assert.equal(x.m.walls, m.walls); assert.equal(x.m.roof, m.roof); const c = COVERS[designOf(x.m).cover], p = m.roof.pitch ?? 30; assert.ok(p >= c.pitch[0] && p <= c.pitch[1], x.ide); assert.ok(x.total > 0); if (["flat", "hip"].includes(m.roof.type)) assert.equal(P.proOf(x.m).gavl, null); } }
  const m = P.medPro(applyDesign(sadel(), { facade: "tegl_gul", window: { color: "groen" } }), { farver: { tag: "#111111" }, skodder: "lamel" }), L = M.ideer(m, { laas: { facade: true, tag: true, vinduer: true, detaljer: false } }); assert.ok(L.length > 2); for (const x of L) { assert.equal(designOf(x.m).facade, "tegl_gul"); assert.equal(coverOf(x.m).color, "#111111"); assert.equal(designOf(x.m).window.color, "groen"); }
  assert.ok(M.ideer(m, { laas: { detaljer: true } }).every((x) => P.proOf(x.m).skodder === "lamel")); assert.ok(M.ideer(sadel(), { oenske: "nem" }).every((x) => !/^Træ/.test(FACADES[designOf(x.m).facade].group))); });
test("vurdering: rettelserne retter faktisk det, de siger, og pointene stiger", () => {
  let m = P.medPro(applyDesign(rene(), { facade: "trae_sort", window: { color: "sort" }, cover: "straa" }), { delt: { under: "trae_sort", h: 1500 } }); m = { ...m, roof: { type: "gable", pitch: 30, overhang: 400 } }; const v = M.vurder(m); for (const x of v.punkter.filter((q) => q.ret)) { const n = M.vurder(x.ret.m), y = n.punkter.find((q) => q.id === x.id); assert.ok(!y || y.p > x.p, x.navn); } assert.ok(v.punkter.filter((x) => x.ret).length >= 4);
  let n = m; for (let i = 0; i < 8; i++) { const r = M.vurder(n).punkter.find((x) => x.ret); if (!r) break; n = r.ret.m; } assert.ok(M.vurder(n).score > v.score + 15); assert.ok(M.vurder(n).score <= 100);
  const s = rene(), w = s.walls.find((q) => q.type !== "int" && q.openings?.some((o) => o.type !== "door")), o = w.openings.find((q) => q.type !== "door"); o.sill -= 150; const f = M.flugt(s); assert.equal(f.skaeve, 1); assert.equal(M.flugt(f.m).skaeve, 0); });
test("50 år: summen går op, træ koster mere at passe end tegl, og tag med kort levetid skiftes", () => {
  const t = M.levetid(applyDesign(sadel(), { facade: "tegl_roed", cover: "tegl_roed" })), w = M.levetid(applyDesign(sadel(), { facade: "trae_natur", cover: "staal" })); for (const L of [t, w]) { assert.equal(L.ialt, L.nyt + L.drift); assert.ok(Math.abs(L.drift - L.rows.reduce((s, r) => s + r.kr, 0)) < 5); } assert.ok(w.drift > t.drift + 50000); assert.match(w.rows.find((r) => /Stål/.test(r.navn)).tekst, /skiftes 1 gang/); });
test("sammenligning og designark", async () => {
  const a = sadel(), b = M.ideer(a)[0].m, R = M.sammenlign(a, b); assert.equal(R.length, 6); assert.equal(R.find((r) => r.navn === "Lavet nyt").bedst, P.prisPro(a).total < P.prisPro(b).total ? "a" : "b"); assert.ok(M.sammenlign(a, a).every((r) => r.bedst === null));
  for (const m of [a, P.medPro(toEt(), { delt: { under: "tegl_sort", h: 900 }, gavl: "trae_natur", skodder: "lamel", sokkel: { h: 200 }, sider: { north: "zink" }, udstyr: { felt: "alle", kasser: "alle", nummer: "7" } })]) { const s = designArk(m).svg; assert.equal([...s.matchAll(/Facade mod/g)].length, 4); assert.doesNotMatch(s, /NaN|undefined|null/); } const pdf = await designPdf(a); assert.equal(String.fromCharCode(...pdf.slice(0, 5)), "%PDF-"); });
test("udstyr med ord", () => {
  const u = P.designFraTekst(rene(), "røde markiser mod syd, espalier, klassiske lamper, baldakin i glas, husnummer 14B, zink mellem vinduerne, uden altankasser"); assert.deepEqual(u.ikke, []); assert.deepEqual(P.proOf(u.m).udstyr, { felt: "alle", feltmat: "zink", markiser: "south", espalier: "alle", lamper: "klassisk", baldakin: "glas", nummer: "14B", stof: "#703731" }); });
test("fotobilledet får zoner, gavl og detaljer med, og et hus uden er som før", async () => {
  const m = P.medPro(sadel(), { delt: { under: "tegl_sort", h: 1000 }, gavl: "trae_natur", sokkel: { h: 200 }, indfatning: "trae", udstyr: { markiser: "alle", baldakin: "glas" } }), S = await fotoScene(m, { billeder: ["gade"] }), navne = S.dele.map((d) => d.mat); assert.ok(navne.includes("facade_sokkel")); assert.ok(navne.some((n) => n.startsWith("facade_Lærk"))); assert.ok(navne.some((n) => n.startsWith("facade_Sort/antracit"))); assert.ok(navne.some((n) => n.startsWith("detalje_"))); for (const d of S.dele) assert.ok(S.mat[d.mat], d.mat); assert.ok(S.dele.every((d) => d.v.every(Number.isFinite)));
  const z = S.dele.find((d) => d.mat.startsWith("facade_Sort")).v.filter((_, i) => i % 3 === 2); assert.equal(Math.min(...z), 0.2); assert.equal(Math.max(...z), 1); assert.ok((await fotoScene(sadel(), { billeder: ["gade"] })).dele.every((d) => !/^facade_|^detalje_/.test(d.mat))); });
test("fotobillede: gavlen stikker ikke op gennem taget, heller ikke uden valgt tagopbygning", async () => {
  for (const m of [sadel(), { ...demoHouse(), roof: { type: "gable", pitch: 35, overhang: 400 } }]) { const S = await fotoScene(P.medPro(m, { gavl: "trae_natur" }), { billeder: ["gade"] }), z = (n) => Math.max(...S.dele.filter((d) => d.mat.startsWith(n)).flatMap((d) => d.v.filter((_, i) => i % 3 === 2))); assert.ok(z("facade_Lærk") < z("tag") - 0.03, `${z("facade_Lærk")} mod ${z("tag")}`); } });
