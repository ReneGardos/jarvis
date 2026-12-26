// Skrå grund, vejskel og lokalplan: tallene skal følge med i højdekontrol, facader, snit, fundament og kloak.
import test from "node:test";
import assert from "node:assert/strict";
import { husFraTekst } from "../arkitekt-ord.js";
import { ansoegningsData, ansoegningsTjek } from "../ansoegning.js";
import { detailSectionSVG } from "../cad-build.js";
import { applyOps } from "../cad-ops.js";
import { outerBox } from "../cad-plan.js";
import { laengdeprofil } from "../inst-beregn.js";
import { sewerProposal } from "../kloak.js";
import { foundation } from "../konstruktion.js";
import { hoejdeTjek, myndighedsTjek, skelVedFacade } from "../myndighed.js";
import { facadeProjekt } from "../projekttegning.js";
import { situationsplanSVG } from "../situationsplan.js";
import { drawingSet } from "../tegningssaet.js";
import { byggeret, facadeTerraen, kantTyper, koteTekst, saetGraense, saetSkeltype, saetTerraen, skelSider, terraen } from "../terraen.js";

const hus = () => husFraTekst("Tegn et hus på 120 m² med tre værelser og et bad").m;
const grund = (m, { s = 9000, n = 9000, e = 6000, w = 6000 } = {}) => { const b = outerBox(m); return { ...m, site: { ...(m.site || {}), grundPts: [[b.minX - w, b.minY - s], [b.maxX + e, b.minY - s], [b.maxX + e, b.maxY + n], [b.minX - w, b.maxY + n]] } }; };
const skraa = (m, z = [-1200, -900, -150, -300]) => saetTerraen(m, outerBox(m), z), side = (m, r) => skelSider(m).findIndex((q) => q.retning === r), punkt = (m, id) => ansoegningsTjek(m).find((q) => q.id === id);

test("terræn: plant som standard, jævnt fald mellem hjørnerne, og det følger med, når grunden drejes", () => {
  const m = grund(hus()), b = outerBox(m); assert.deepEqual([terraen(m).maalt, terraen(m).z(0, 0)], [false, -150]); assert.equal(skraa(m, [-150, -150, -150, -150]).site.terraen, undefined);
  const q = skraa(m), T = terraen(q); assert.equal(Math.round(T.z(b.minX, b.minY)), -1200); assert.equal(Math.round(T.z(b.maxX, b.maxY)), -150); assert.equal(Math.round(T.z((b.minX + b.maxX) / 2, b.minY)), -1050); assert.equal(T.forskel, 1050); assert.deepEqual(facadeTerraen(q, "north", b).map(Math.round), [-150, -300]);
  const d = applyOps(q, [{ op: "drejgrund", grader: 180 }]).m; assert.equal(Math.round(terraen(d).z(b.maxX, b.maxY)), -1200);
  assert.equal(koteTekst(q, -1200), "−1,20"); assert.equal(koteTekst({ site: { gulvkote: 23.45 } }, -1200), "22,25");
});
test("højden måles fra terrænet under hvert punkt, og et fald kan vælte byggeretten", () => {
  const m = grund(hus()), a = hoejdeTjek(m), b = hoejdeTjek(skraa(m)); assert.ok(b.maks > a.maks + 200 && b.maks < a.maks + 1060); assert.ok(b.margin < a.margin); assert.ok(b.facade > a.facade + 1000);
  const dyb = skraa(m, [-5000, -5000, -5000, -5000]); assert.equal(Math.round(hoejdeTjek(dyb).maks - a.maks), 4850); assert.equal(punkt(dyb, "hoejde").level, "bad"); assert.ok(myndighedsTjek(skraa(m)).some((q) => q.id === "niveau")); assert.ok(myndighedsTjek(skraa(m, [-150, -150, 200, 200])).some((q) => q.id === "fugt")); assert.ok(!myndighedsTjek(m).some((q) => q.id === "fugt"));
});
test("det skrå højdegrænseplan gælder mod nabo og sti, ikke mod vej – og et gæt på vejen er ikke nok", () => {
  const m = grund(hus(), { w: 2600, e: 12000, s: 12000, n: 12000 }), i = side(m, "vest"); assert.ok(i >= 0); const lodret = { ...m, roof: { ...m.roof, pitch: 45 } }; assert.ok(hoejdeTjek(lodret).margin < 0);
  assert.ok(hoejdeTjek(saetSkeltype(lodret, i, "vej")).margin > 0); assert.ok(hoejdeTjek(saetSkeltype(lodret, i, "sti")).margin < 0); assert.equal(skelVedFacade(saetSkeltype(lodret, i, "vej"), "south").vType, "vej");
  const b = outerBox(m), gaet = { ...lodret, site: { ...lodret.site, addrPt: [b.minX - 2500, (b.minY + b.maxY) / 2] } }, q = myndighedsTjek(gaet).find((x) => x.id === "skraa"); assert.equal(kantTyper(gaet)[skelSider(gaet)[i].kanter[0]].type, "vej"); assert.equal(q.level, "warn"); assert.match(q.text, /hvis skellet ved adressen er mod vej/);
  assert.equal(myndighedsTjek(saetSkeltype(gaet, i, "vej")).find((x) => x.id === "skraa").level, "ok");
});
test("skellet deles i sider, også når en side er knækket i små stykker", () => {
  const m = hus(), g = [[0, 0], [10000, 100], [20000, 0], [30000, 0], [30000, 20000], [15000, 20200], [0, 20000]], q = { ...m, site: { grundPts: g } }, S = skelSider(q); assert.equal(S.length, 4); assert.deepEqual(S.map((s) => s.retning), ["syd", "øst", "nord", "vest"]);
  assert.deepEqual(skelSider({ ...m, site: { grundPts: [...g].reverse() } }).map((s) => s.retning).sort(), ["nord", "syd", "vest", "øst"]); assert.equal(kantTyper(saetSkeltype(q, 0, "vej")).filter((k) => k.type === "vej").length, 3);
});
test("lokalplanens grænser går forud for BR18 og kan tages af igen", () => {
  let m = grund(hus()); assert.equal(byggeret(m).hoejde, 8.5); m = saetGraense(saetGraense(saetGraense(m, "navn", "Lokalplan 123"), "hoejde", "4,5"), "pct", "10"); assert.equal(byggeret(m).hoejde, 4.5); assert.equal(punkt(m, "hoejde").level, "bad"); assert.match(punkt(m, "hoejde").text, /Lokalplan 123/); assert.equal(punkt(m, "pct").level, "bad");
  m = saetGraense(saetGraense(m, "hoejde", ""), "pct", ""); assert.equal(punkt(m, "hoejde").level, "ok"); assert.equal(saetGraense(m, "navn", "").site.graenser, undefined);
  let v = saetGraense(m, "byggelinje", "10"); assert.equal(punkt(v, "byggelinje").level, "warn"); v = saetSkeltype(v, side(v, "syd"), "vej"); assert.equal(punkt(v, "byggelinje").level, "bad"); assert.equal(ansoegningsData(v).vejskel, 9);
});
test("facader, snit, fundament, situationsplan og kloak følger terrænet", () => {
  const m = skraa(grund(hus())), f = facadeProjekt(m, "south"); assert.match(f, /−1,200 Terræn/); assert.match(f, /−0,900 Terræn/); assert.match(f, /0,90 til 1,20 m over terræn/);
  assert.match(detailSectionSVG(m, {}), /fundament mindst 0,9 m under terræn/); const F = foundation(m), F0 = foundation(grund(hus())); assert.equal(new Set(F0.map((q) => q.bund)).size, 1); assert.ok(Math.min(...F.map((q) => q.bund)) <= -2100);
  const s = situationsplanSVG({ ...m, site: { ...m.site, gulvkote: 23.45 } }); assert.match(s, />22,25</); assert.match(s, /Koter i DVR90/);
  const k = sewerProposal(m), dk = k.broende.map((q) => q.dk).filter((v) => v != null); assert.ok(new Set(dk).size > 2); for (const q of k.broende) if (q.bk != null) assert.ok(q.dk - q.bk >= 0.74, JSON.stringify(q)); assert.equal(laengdeprofil(k).punkter.find((q) => q.navn === "R1").tk, k.broende.find((q) => q.nr === "R1").dk);
  const med = { ...m, site: { ...m.site, kloak: sewerProposal(grund(hus())) } }; assert.match(punkt(med, "afloeb").text, /Terrænet er ændret/); assert.doesNotMatch(punkt({ ...m, site: { ...m.site, kloak: k } }, "afloeb").text, /Terrænet er ændret/);
  for (const a of drawingSet(m, { images: false, kun: "ansoegning" }).ark) assert.doesNotMatch(a.svg, /NaN|undefined/, a.nr);
});
