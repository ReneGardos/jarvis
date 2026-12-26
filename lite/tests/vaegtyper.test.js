import { test } from "node:test";
import assert from "node:assert/strict";
import { demoHouse, estimate, toDXF, wallGeom, bounds } from "../cad.js";
import { applyBuild, heatLoss, layersOf, planLayers, takeoff, thicknessOf, uOf, vaegLag, detailSectionSVG } from "../cad-build.js";
import { applyOps, looksLikeEdit, namedRooms, editWithAI, OPS_PROMPT } from "../cad-ops.js";
import { detectRooms, sheetSVG } from "../cad-plan.js";
import { levelView, mergeLevel } from "../levels.js";
import { updateWall } from "../cad-edit.js";
import { toBIM as bimIFC } from "../bim.js";
import { MAT, TYPER, godkendType, lagAf, lagU, typeMaterialer, typeTal, typeTykkelse, variant } from "../vaegtyper.js";
import * as R from "../vaegtype-ret.js";

// 10 × 8 m: Stue mod vest, Bad og Værelse 1/2 mod øst. Yderlinjer i væggens midte.
const V = (x1, y1, x2, y2, type = "int", openings = []) => ({ x1, y1, x2, y2, type, thickness: 100, openings });
const hus = () => applyBuild({ wallHeight: 2600, slab: true, roof: { type: "gable", pitch: 35, overhang: 500 }, walls: [V(0, 0, 10000, 0, "ext", [{ pos: 2500, width: 1200, height: 1200, sill: 900, type: "window" }]), V(10000, 0, 10000, 8000, "ext"), V(10000, 8000, 0, 8000, "ext"), V(0, 8000, 0, 0, "ext"),
  V(5000, 0, 5000, 8000), V(5000, 2500, 10000, 2500), V(5000, 5200, 10000, 5200)], labels: [{ x: 2500, y: 4000, text: "Stue" }, { x: 7500, y: 1200, text: "Bad" }, { x: 7500, y: 3900, text: "Værelse" }, { x: 7500, y: 6600, text: "Værelse" }] }, {});
const lukket = (m) => { const E = m.walls.filter((w) => w.type === "ext"); return E.every((w, i) => { const n = E[(i + 1) % E.length]; return Math.abs(w.x2 - n.x1) < 1 && Math.abs(w.y2 - n.y1) < 1; }); };

test("biblioteket: alle typer er gyldige, og standardvæggene passer med husets fælles opbygning", () => {
  assert.ok(Object.keys(TYPER).length >= 50); assert.ok(Object.keys(MAT).length >= 30);
  for (const t of Object.values(TYPER)) { assert.doesNotThrow(() => godkendType(t, t.type), t.id); assert.equal(typeTykkelse(t), thicknessOf(lagAf(t)), t.id); const s = typeTal(t); assert.ok(s.U > 0.05 && s.U < 4.5 && s.pris > 0 && s.kg > 5, t.id); }
  assert.equal(typeTykkelse(TYPER.hulmur), thicknessOf(layersOf({ ext: "hulmur" }, "ext"))); assert.ok(Math.abs(lagU(lagAf(TYPER.hulmur)) - uOf({ ext: "hulmur" }, "ext").U) < 0.002);
  // Hånd: 0,13 + 0,04 + 0,108/0,6 + 0,19/0,034 + 0,1/0,2 = 6,438 → U 0,155
  assert.equal(typeTal(TYPER.hulmur).U, 0.155);
});
test("ny type på alle ydervægge: ydermål står fast, hjørner lukket, skillevægge og vinduer følger med", () => {
  const m = hus(), T0 = m.walls[0].thickness, n = R.saetAlle(m, "ext", TYPER.hulmur_kraftig, { hold: "ude" }), T1 = n.walls[0].thickness, b0 = bounds(m), b1 = bounds(n);
  assert.equal(T1, 458); assert.ok(lukket(n)); assert.ok(Math.abs((b0.w + T0) - (b1.w + T1)) < 0.01, "udvendig bredde"); assert.ok(Math.abs((b0.d + T0) - (b1.d + T1)) < 0.01);
  assert.equal(n.walls[4].y1, n.walls[0].y1, "skillevæggen når stadig ydervæggen"); assert.equal(n.walls[4].y2, n.walls[2].y1);
  const x = (q) => q.walls[0].x1 + wallGeom(q.walls[0]).ux * q.walls[0].openings[0].pos; assert.ok(Math.abs(x(n) - x(m)) < 0.01, "vinduet står samme sted");
  assert.equal(detectRooms(n).length, 4); const i = R.saetAlle(m, "ext", TYPER.hulmur_kraftig, { hold: "inde" }); for (const k of [0, 1, 2, 3]) assert.ok(Math.abs(detectRooms(i)[k].area - detectRooms(m)[k].area) < 0.15, "rummene er uændrede");
});
test("én væg for sig: kun den ændres, og resten af huset følger stadig Design", () => {
  const m = hus(), n = R.saetType(m, [2], TYPER.skelet245, { hold: "ude" }); assert.equal(n.walls[2].vt, "skelet245"); assert.equal(n.walls[0].vt, undefined); assert.ok(lukket(n));
  const d = applyBuild(n, { ext: "betonsandwich" }); assert.equal(d.walls[2].vt, "skelet245"); assert.equal(d.walls[2].thickness, 372); assert.equal(d.walls[0].thickness, 470);
  // Har man sat alle, overtager et nyt valg i Design igen – men ikke for en væg, man har valgt særskilt
  const a = R.saetType(R.saetAlle(m, "ext", TYPER.clt, { hold: "midte" }), [1], TYPER.skur, { hold: "midte" }), b = applyBuild(a, { ext: "hulmur" }); assert.equal(b.walls[0].vt, undefined); assert.equal(b.walls[0].thickness, 398); assert.equal(b.walls[1].vt, "skur");
  assert.equal(applyBuild(a, { roof: "fladt" }).walls[0].vt, "clt", "nyt tag rører ikke væggene");
});
test("to vægge på samme linje: den ene bliver ikke skæv, når den anden bliver tykkere", () => {
  const m = applyBuild({ ...hus(), walls: [V(0, 0, 4000, 0, "ext"), V(4000, 0, 10000, 0, "ext"), V(10000, 0, 10000, 8000, "ext"), V(10000, 8000, 0, 8000, "ext"), V(0, 8000, 0, 0, "ext")] }, {}), n = R.saetType(m, [0], TYPER.hulmur_kraftig, { hold: "ude" });
  for (const w of n.walls) assert.ok(Math.abs(w.x1 - w.x2) < 0.01 || Math.abs(w.y1 - w.y2) < 0.01); assert.ok(lukket(n));
  const a = R.saetType(m, [0, 1], TYPER.hulmur_kraftig, { hold: "ude" }); assert.equal(a.walls[0].y1, 30); assert.equal(a.walls[1].y2, 30); assert.ok(lukket(a));
});
test("tykkelse skrevet på en væg: isoleringen tilpasses, ellers slipper væggen typen", () => {
  const n = R.saetType(hus(), [2], TYPER.hulmur, {}); const a = R.saetTykkelse(n, 2, 458); assert.equal(a.walls[2].vt, "hulmur_kraftig"); const b = R.saetTykkelse(n, 2, 420); assert.equal(b.walls[2].thickness, 420); assert.equal(typeTykkelse(b.vtyper[0]), 420);
  const c = R.saetTykkelse(n, 2, 150); assert.equal(c.walls[2].vt, undefined); assert.equal(c.walls[2].thickness, 150); assert.equal(updateWall(n, 2, { type: "int" }).walls[2].vt, undefined);
});
test("variant og egen type: samme indhold giver samme type, og ugyldige lag afvises på dansk", () => {
  assert.equal(variant(TYPER.hulmur, { ins: 250 }).id, "hulmur_kraftig"); assert.equal(variant(variant(TYPER.hulmur, { ins: 220 }), { ins: 190 }).id, "hulmur"); assert.throws(() => variant(TYPER.letbeton100, { ins: 100 }), /intet isoleringslag/);
  assert.throws(() => godkendType({ lag: [{ mat: "guld", d: 100 }] }), /kender jeg ikke/); assert.throws(() => godkendType({ lag: [] }), /mindst ét lag/); assert.throws(() => godkendType({ lag: [{ mat: "gips", d: 13 }] }), /mellem 40 og 1200/); assert.throws(() => godkendType({ lag: [{ mat: "beton", d: -5 }] }), /tykkelsen/);
  const v = godkendType({ lag: [{ mat: "traebeklaed", d: 22 }, { mat: "luftv", d: 25 }, { mat: "uld37", d: 195 }] }); assert.ok(v.lag[0].vent && v.lag[1].vent && v.lag[2].ins, "regnskærmen tæller ikke med i U-værdien");
});
test("forstår vægge med ord", () => {
  const L = (s) => R.lagFraTekst(s)?.lag.map((l) => `${l.mat} ${l.d}${l.trae ? " s" : ""}`).join("|");
  assert.equal(L("108 tegl, 190 isolering, 100 letbeton"), "tegl 108|uld37 190|letbeton 100"); assert.equal(L("108 mm mursten, 25 cm træfiber og 15 cm beton"), "tegl 108|traefiber 250|beton 150"); assert.equal(L("2x13 gips, 45x95 skelet med papiruld, 12,5 fibergips"), "gips 26|papiruld 95 s|fibergips 12.5"); assert.equal(R.lagFraTekst("træskelet 245"), null);
  const t = (s, d = "ext", nu) => R.typeFraTekst(s, d, nu); assert.equal(t("træskelet med 245 mm isolering").id, "skelet245"); assert.equal(t("hulmur med 250 isolering").id, "hulmur_kraftig"); assert.equal(t("letbeton 150", "int").id, "letbeton150"); assert.equal(t("40 cm tyk hulmur").lag.reduce((s, l) => s + l.d, 0), 400); assert.equal(t("lydvæg", "int").id, "lyd"); assert.equal(t("250 mm isolering", "ext", TYPER.hulmur).id, "hulmur_kraftig"); assert.equal(t("noget pænt"), null); assert.throws(() => t("108 tegl, 50 marmelade, 100 letbeton"), /marmelade/);
});
test("sætninger bliver til ændringer – og andet lades i fred", () => {
  const rum = ["Stue", "Bad", "Værelse 1", "Værelse 2"], O = (s, o = {}) => R.vaegOps(s, { rum, ...o })[0];
  assert.equal(O("skift alle ydervægge til træskelet med 245 mm isolering").del, "ext"); assert.deepEqual(O("gør væggen mellem værelse 1 og værelse 2 til en lydvæg").mellem, ["Værelse 1", "Værelse 2"]); assert.equal(O("giv ydervæggen mod nord 250 mm isolering").side, "nord"); assert.deepEqual(O("skift væggen til letbeton 150", { valgt: [4] }).vaegge, [4]); assert.equal(O("vælg selv vægtyper").op, "auto_vaegtyper");
  const n = O("byg en lydvæg i stuen 2,5 m fra vest"); assert.equal(n.op, "ny_vaeg"); assert.equal(n.mm, 2500); assert.equal(n.fra, "vest"); assert.equal(n.rum, "Stue");
  for (const s of ["mal væggen i stuen grøn", "flyt badets østvæg 50 cm", "fjern væggen mellem stue og bad", "giv taget 300 mm isolering", "hvor meget isolering er der i ydervæggen?", "klinker i badet", "sæt en sofa i stuen", "tegn et badeværelse på 2 x 3 m", "sæt et vindue i ydervæggen mod syd"]) assert.deepEqual(R.vaegOps(s, { rum }), [], s);
  assert.ok(looksLikeEdit("giv ydervæggene 250 mm isolering", hus())); assert.ok(!looksLikeEdit("hvad koster 250 mm isolering", hus()));
});
test("ændringerne udføres på tegningen uden AI", async () => {
  const m = hus(), r = await editWithAI(() => { throw new Error("AI må ikke bruges"); }, m, "gør væggen mellem værelse 1 og værelse 2 til en lydvæg"); assert.ok(r.changed, r.tekst); assert.equal(r.m.walls[6].vt, "lyd"); assert.equal(r.m.walls.filter((w) => w.vt).length, 1);
  const b = applyOps(m, R.vaegOps("byg en lydvæg i stuen 1 m fra vest", { rum: namedRooms(m).map((q) => q.navn) })); assert.deepEqual(b.fejl, []); const w = b.m.walls.at(-1), st = detectRooms(m).find((q) => q.name === "Stue").bbox; assert.equal(w.vt, "lyd"); assert.ok(Math.abs(w.x1 - w.thickness / 2 - st.x0 - 1000) < 30, "fri afstand 1 m"); assert.equal(w.y1, 0); assert.equal(w.y2, 8000); assert.equal(w.openings.length, 1); assert.equal(detectRooms(b.m).length, 5);
  const c = applyOps(m, [{ op: "ny_vaeg", rum: "Stue", fra: "syd", mm: 3000, type: "let70", navn: "Kontor" }]); assert.deepEqual(c.fejl, []); assert.ok(detectRooms(c.m).some((q) => q.name === "Kontor")); assert.ok(detectRooms(c.m).some((q) => q.name === "Stue"));
  assert.match(applyOps(m, [{ op: "ny_vaeg", rum: "Stue", fra: "vest", mm: 2500 }]).fejl[0], /midt i en dør eller et vindue/); assert.match(applyOps(m, [{ op: "ny_vaeg", rum: "Stue", fra: "vest", mm: 200 }]).fejl[0], /50 cm/);
  const ai = applyOps(m, [{ op: "vaegtype", del: "ext", side: "nord", lag: [{ mat: "tegl", mm: 108 }, { mat: "uld34", mm: 250 }, { mat: "beton", mm: 150 }] }]); assert.deepEqual(ai.fejl, []); assert.equal(ai.m.walls[2].thickness, 508); assert.equal(ai.m.walls[0].vt, undefined); assert.match(applyOps(m, [{ op: "vaegtype", del: "int", type: "hulmur" }]).fejl[0], /ydervæg/); assert.match(OPS_PROMPT, /"op":"vaegtype"/);
});
test("Jarvis vælger typer efter rummene, vender den våde side rigtigt og rører ikke egne valg", () => {
  const m = hus(), r = R.vaelgSelv(m), w = r.m.walls; assert.equal(w[5].vt, "vaadrum"); assert.equal(w[6].vt, "let70d"); assert.equal(w[4].vt, "vaadrum", "lang væg, der også går forbi badet");
  // Badet ligger syd for væg 5 (y < 2500). Fliserne (sidste lag) skal vende mod syd.
  const g = wallGeom(w[5]), sidste = w[5].vende ? 1 : -1; assert.ok(g.ny * sidste < 0); const egen = R.saetType(m, [6], TYPER.halvsten, {}); assert.equal(R.vaelgSelv(egen).m.walls[6].vt, "halvsten"); assert.equal(R.foreslaa(r.m).length, 0);
  const gar = hus(); gar.labels[0].text = "Garage"; assert.equal(R.vaelgSelv(gar).m.walls[4].vt, "garage_skel");
});
test("plan, snit, mængder, varmetab, DXF, IFC og ark bruger væggens egne lag", () => {
  const m = hus(), n = R.saetAlle(m, "ext", TYPER.skelet295, { hold: "ude" }); assert.equal(vaegLag(n, n.walls[0]).length, 7 + 0); assert.ok(planLayers(n).lines.length > planLayers(m).lines.length);
  const H = (q) => heatLoss(q).parts.find((p) => p.key === "ext").U; assert.equal(H(n), typeTal(TYPER.skelet295).U); const een = R.saetType(m, [2], TYPER.skelet295, { hold: "midte" }); assert.ok(H(een) < H(m) && H(een) > H(n), "vægtet efter areal");
  const t = takeoff(n, estimate(n)); assert.ok(!t.rows.some((r) => r.key === "mursten")); assert.ok(t.rows.some((r) => /Træbeklædning/.test(r.post))); assert.ok(Number.isFinite(t.total)); const A = estimate(n).extWallArea, iso = t.rows.find((r) => r.key === "vt_uld37"); assert.ok(Math.abs(iso.mængde - (A * (0.295 * 0.9 + 0.045 * 0.88) * 1.07)) < 0.3, `${iso.mængde}`);
  assert.match(detailSectionSVG(n), /Ydervæg 422 mm/); assert.match(sheetSVG(n), />Y1</); assert.doesNotMatch(sheetSVG(m), />Y1</); assert.ok(toDXF(n).length > 500);
  const blandet = R.saetType(n, [6], TYPER.lyd, {}), f = bimIFC(blandet, {}), s = typeof f === "string" ? f : f.ifc || f.text || String(f.data || ""); assert.match(s, /IFCMATERIALLAYERSET/); assert.ok(s.includes("Lydv\\X2\\00E6\\X0\\g, to adskilte skeletter"));
  const O = R.oversigt(blandet); assert.equal(O[0].kode, "Y1"); assert.equal(O.filter((r) => r.del === "int").length, 2); const ark = R.typeArk(blandet); assert.doesNotMatch(ark, /NaN|undefined/); assert.match(R.csv(blandet), /Træskelet 295/); assert.ok(R.maerker(blandet).every((q) => q.kode));
});
test("tegn med type og bestemte mål: indvendige og udvendige mål passer", () => {
  const tom = { walls: [], wallHeight: 2600 }, i = R.tegnFirkant(tom, [0, 0], [4000, 3000], "ext", TYPER.skelet245, "inde"), u = R.tegnFirkant(tom, [0, 0], [4000, 3000], "ext", TYPER.skelet245, "ude"); assert.equal(bounds(i).w - 372, 4000); assert.equal(bounds(u).w + 372, 4000); assert.ok(i.walls.every((w) => w.vt === "skelet245")); const v = R.tegnVaeg(i, [500, 0], [500, 3000], "int", variant(TYPER.let95, { ins: 120 })); assert.equal(v.vtyper.length, 1); assert.equal(v.walls.at(-1).thickness, 146);
});
test("ret en egen type: alle vægge med typen følger med, også ovenpå", () => {
  const t = godkendType({ id: "egen-1", navn: "Min", lag: [{ mat: "gips", d: 13 }, { mat: "uld37", d: 95 }, { mat: "gips", d: 13 }] }, "int"); let n = R.saetType({ ...hus(), floors: 2 }, [4, 6], t, {}); const op = levelView(n, 1); n = mergeLevel(n, 1, R.saetType(op, [op.walls.length - 1], t, {}));
  assert.ok(n.levels[1].walls.some((w) => w.vt === "egen-1")); const r = R.retType(n, "egen-1", { ...t, lag: [{ mat: "gips", d: 26 }, t.lag[1], t.lag[2]] }); assert.equal(r.walls[4].thickness, 134); assert.equal(r.walls[6].thickness, 134); assert.ok(r.levels[1].walls.filter((w) => w.vt === "egen-1").every((w) => w.thickness === 134)); assert.throws(() => R.saetType(op, [0], TYPER.clt, {}), /stueplanet/);
  assert.equal(R.saetType(R.saetType(hus(), [4], t, {}), [4], TYPER.let70, {}).vtyper, undefined, "ubrugte egne typer ryddes væk");
});
test("skelettets træ står for sig i materialelisten", () => { const r = typeMaterialer(TYPER.let70); assert.ok(r.some((x) => /Stolper og remme 45×70/.test(x.navn) && x.enhed === "lbm")); });
test("facaden følger med: alle ydervægge i træ giver træfacade, og én anderledes væg får sin egen farve", () => {
  const m = hus(), n = R.saetAlle(m, "ext", TYPER.skelet245, { hold: "ude" }); assert.equal(n.design.facade, "trae_natur"); assert.ok(!R.egenFacade(n, n.walls[0])); const e = R.saetType(m, [1], TYPER.skelet245, {}); assert.ok(R.egenFacade(e, e.walls[1])); assert.equal(e.design?.facade, m.design?.facade); assert.equal(R.saetAlle({ ...m, design: { facade: "tegl_gul" } }, "ext", TYPER.hulmur_kraftig, {}).design.facade, "tegl_gul", "gul tegl bliver ikke rød");
});
