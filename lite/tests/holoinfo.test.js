import { test } from "node:test";
import assert from "node:assert/strict";
import { BUILD_STEPS, inspect, roomAt, wallRooms, allItems, glassPanes, annexParts, siteGeometry, compareMarks } from "../holo-info.js";
import { addSiteElement, removeSiteElement, siteParts, houseBox, sitePartsSVG } from "../site-elements.js";
import { demoHouse, validateModel } from "../cad.js";
import { applyOps } from "../cad-ops.js";
import { improvements } from "../plan-improve.js";

const E = (x1, y1, x2, y2, openings = []) => ({ x1, y1, x2, y2, thickness: 300, type: "ext", openings });
const I = (x1, y1, x2, y2, openings = []) => ({ x1, y1, x2, y2, thickness: 108, type: "int", openings });
const win = (pos, width = 1200) => ({ pos, width, height: 1300, sill: 900, type: "window" }), door = (pos, width = 900) => ({ pos, width, height: 2100, sill: 0, type: "door" });
// Vinkelhus: hovedhus 12 × 8 m og en fløj mod nord (bliver udestue)
function vinkelhus() {
  const m = { units: "mm", wallHeight: 2600, slab: true, roof: { type: "gable", pitch: 30, overhang: 500 }, items: [{ id: "s1", type: "sofa", x: 6200, y: 6800, w: 2400, d: 900, rot: 0 }],
    walls: [E(0, 0, 12000, 0, [win(2000), door(5200, 1000), win(8000)]), E(12000, 0, 12000, 8000, [win(2500)]), E(12000, 8000, 11000, 8000), E(11000, 8000, 11000, 11500), E(11000, 11500, 7000, 11500), E(7000, 11500, 7000, 8000), E(7000, 8000, 0, 8000, [win(2000)]), E(0, 8000, 0, 0, [win(2000)]),
      I(7000, 8000, 11000, 8000, [door(2000, 1600)]), I(4500, 0, 4500, 4000, [door(3000)]), I(0, 4000, 8000, 4000, [door(6000)]), I(8000, 0, 8000, 8000, [door(1500), door(6000)]), I(4500, 4000, 4500, 8000, [door(1500)])],
    labels: [{ x: 2200, y: 2000, text: "Værelse" }, { x: 6200, y: 2000, text: "Køkken" }, { x: 10000, y: 2000, text: "Bad" }, { x: 2200, y: 6000, text: "Soveværelse" }, { x: 6200, y: 6000, text: "Stue" }, { x: 10000, y: 6000, text: "Gang" }, { x: 9000, y: 9800, text: "Udestue" }] };
  assert.ok(validateModel(m).ok);
  return m;
}
const medUdestue = () => { const r = applyOps(vinkelhus(), [{ op: "udestue", rum: "Udestue" }]); assert.deepEqual(r.fejl, []); return r.m; };
const val = (info, k) => info.linjer.find((l) => l[0] === k)?.[1];

test("hologram: fem byggetrin i den rækkefølge, et hus rejses", () => {
  assert.deepEqual(BUILD_STEPS.map((s) => s[1]), ["Gulv", "Ydervægge", "Indervægge", "Tag", "Inventar"]);
});

test("hologram: tryk på en væg giver mål, materiale og rum", () => {
  const m = vinkelhus();
  const yder = inspect(m, { kind: "wall", i: 0 });
  assert.equal(yder.titel, "Ydervæg"); assert.equal(val(yder, "Længde"), "12,00 m"); assert.equal(val(yder, "Tykkelse"), "30 cm"); assert.equal(val(yder, "Højde"), "2,60 m");
  assert.match(val(yder, "Materiale"), /Hulmur.*tegl/i); assert.match(yder.rum, /mod det fri/);
  const inder = inspect(m, { kind: "wall", i: 9 });   // væggen mellem Værelse og Køkken
  assert.equal(inder.titel, "Indervæg"); assert.equal(val(inder, "Længde"), "4,00 m"); assert.match(inder.rum, /Mellem (Værelse og Køkken|Køkken og Værelse)/);
  assert.equal(inspect(m, { kind: "wall", i: 99 }), null); assert.equal(inspect(m, null), null);
  // To etager: ydervæggen går hele vejen op, indervæggen kun én etage
  assert.equal(val(inspect({ ...m, floors: 2 }, { kind: "wall", i: 0 }), "Højde"), "5,50 m");
  assert.equal(val(inspect({ ...m, floors: 2 }, { kind: "wall", i: 9 }), "Højde"), "2,60 m");
});

test("hologram: tryk på vindue, dør og møbel", () => {
  const m = vinkelhus();
  const v = inspect(m, { kind: "opening", i: 0, j: 0 });
  assert.equal(v.titel, "Vindue"); assert.equal(val(v, "Bredde × højde"), "120 cm × 130 cm"); assert.equal(val(v, "Brystning"), "90 cm"); assert.match(v.rum, /Værelse/);
  const d = inspect(m, { kind: "opening", i: 0, j: 1 });
  assert.equal(d.titel, "Yderdør"); assert.equal(val(d, "Brystning"), undefined); assert.match(d.rum, /Køkken/);
  const ind = inspect(m, { kind: "opening", i: 9, j: 0 });
  assert.equal(ind.titel, "Indvendig dør"); assert.equal(val(ind, "Sidder i"), "indervæg");
  const s = inspect(m, { kind: "item", i: 0, floor: 0 });
  assert.equal(s.titel, "Sofa"); assert.equal(s.rum, "Stue"); assert.equal(val(s, "Mål (b × d × h)"), "240 cm × 90 cm × 80 cm"); assert.equal(val(s, "Etage"), "Stue");
  assert.equal(inspect(m, { kind: "item", i: 5, floor: 0 }), null);
});

test("hologram: rum findes ud fra et punkt og på begge sider af en væg", () => {
  const m = vinkelhus();
  assert.equal(roomAt(m, 2200, 2000).navn, "Værelse"); assert.equal(roomAt(m, -5000, -5000), null);
  assert.deepEqual(wallRooms(m, 0).filter(Boolean).length, 1);
  assert.equal(wallRooms(m, 9).filter(Boolean).length, 2);
});

test("hologram: inventar på øvre etager får etage og højde over gulv", () => {
  const m = { ...vinkelhus(), floors: 2, levels: { 1: { items: [{ id: "b1", type: "seng2", x: 3000, y: 3000, rot: 90 }] } } };
  const all = allItems(m);
  assert.equal(all.length, 2); assert.deepEqual(all.map((t) => t.floor), [0, 1]);
  assert.equal(all[1].z, 2900); assert.equal(all[1].navn, "Dobbeltseng"); assert.equal(all[1].w, 1800);
  assert.equal(inspect(m, { kind: "item", i: 0, floor: 1 }).linjer.find((l) => l[0] === "Etage")[1], "1. sal");
  // Én etage: øvre planer tæller ikke med
  assert.equal(allItems({ ...m, floors: 1 }).length, 1);
  // Trappen når op til næste etage
  assert.equal(allItems({ ...m, items: [{ type: "trappe", x: 0, y: 0 }] })[0].h, 2900);
});

test("hologram: udestuen har glasruder og eget fladt tag", () => {
  const m = medUdestue();
  const ruder = glassPanes(m);
  assert.ok(ruder.length >= 3); for (const r of ruder) { assert.equal(r.pts.length, 4); assert.equal(r.pts[0][2], 200); assert.equal(r.pts[2][2], 2100); }
  assert.equal(glassPanes(vinkelhus()).length, 0);
  const ax = annexParts(m);
  assert.equal(ax.length, 1); assert.equal(ax[0].navn, "Udestue"); assert.equal(ax[0].z, 2600); assert.ok(ax[0].areal > 10 && ax[0].areal < 14);
  const wi = ruder[0].wi, info = inspect(m, { kind: "wall", i: wi });
  assert.equal(info.titel, "Glasvæg (udestue)"); assert.match(val(info, "Materiale"), /glas/i);
  assert.equal(inspect(m, { kind: "opening", i: wi, j: m.walls[wi].openings.findIndex((o) => o.glasvaeg) }).titel, "Glasparti");
  assert.equal(inspect(m, { kind: "annex", i: 0 }).titel, "Udestue / tilbygning");
  assert.equal(val(inspect(m, { kind: "roof" }), "Tilbygning"), "Eget fladt tag");
});

test("hologram: grund og udhuse omkring huset", () => {
  assert.equal(siteGeometry(vinkelhus()), null);
  const m = { ...vinkelhus(), site: { adresse: "Testvej 1", grund: 800, grundPts: [[-9000, -7000], [21000, -7000], [21000, 17000], [-9000, 17000]], udhuse: [{ type: "Garage", areal: 30, pts: [[14500, -3000], [19500, -3000], [19500, 3000], [14500, 3000]] }, { type: "Carport", pts: [[0, 0], [1, 1]] }] } };
  const sg = siteGeometry(m);
  assert.equal(sg.grund.length, 4); assert.equal(sg.udhuse.length, 1); assert.equal(sg.udhuse[0].h, 2500); assert.equal(sg.udhuse[0].aaben, false);
  assert.deepEqual(sg.box, { x0: -9000, y0: -7000, x1: 21000, y1: 17000 });
  const g = inspect(m, { kind: "udhus", i: 0 });
  assert.equal(g.titel, "Garage"); assert.equal(val(g, "Mål"), "5,0 × 6,0 m"); assert.equal(val(g, "Areal"), "30 m²");
  assert.equal(val(inspect(m, { kind: "grund" }), "Areal"), "800 m²");
});

test("grund: terrasse lægges op ad facaden og holdes inden for skel", () => {
  const base = { ...vinkelhus(), site: { grundPts: [[-9000, -7000], [21000, -7000], [21000, 17000], [-9000, 17000]], udhuse: [{ type: "Garage", pts: [[14500, -6000], [19500, -6000], [19500, 0], [14500, 0]] }] } };
  const hb = houseBox(base); assert.deepEqual(hb, { x0: -150, y0: -150, x1: 12150, y1: 11650 });
  const t = addSiteElement(base, "terrasse", { side: "syd", bredde: 6000, dybde: 4000 });
  assert.equal(t.fejl, undefined); assert.match(t.tekst, /6 × 4 m \(24 m²\).*syd/);
  const el = siteParts(t.m)[0];
  assert.equal(el.y1, -150); assert.equal(el.y0, -4150); assert.equal(el.x1 - el.x0, 6000); assert.equal(el.areal, 24); assert.equal(el.navn, "Terrasse");
  assert.equal((base.site.elementer || []).length, 0);   // den oprindelige model er urørt
  // Ud for et rum
  const ved = addSiteElement(base, "terrasse", { side: "syd", bredde: 3000, ved: { x0: 0, y0: 0, x1: 4500, y1: 4000 } });
  assert.equal(siteParts(ved.m)[0].x0, 750);
  // For dyb: skæres til, så den bliver på grunden (6,85 m fra facade til skel, 30 cm luft)
  assert.equal(siteParts(addSiteElement(base, "terrasse", { side: "syd", dybde: 12000 }).m)[0].y0, -6700);
  // Samme type på samme side erstattes; en anden side lægges til
  const to = addSiteElement(t.m, "terrasse", { side: "syd", bredde: 4000 }); assert.equal(siteParts(to.m).length, 1); assert.equal(siteParts(to.m)[0].x1 - siteParts(to.m)[0].x0, 4000);
  assert.equal(siteParts(addSiteElement(t.m, "terrasse", { side: "vest" }).m).length, 2);
  assert.match(addSiteElement(base, "pool").fejl, /Ukendt/); assert.match(addSiteElement({ walls: [] }, "terrasse").fejl, /intet hus/);
  assert.match(addSiteElement({ ...base, site: { grundPts: [[-500, -500], [12500, -500], [12500, 12000], [-500, 12000]] } }, "terrasse", { side: "syd" }).fejl, /ikke plads/);
});

test("grund: indkørsel går fra huset ud til skel – eller fra garagen, hvis der er en", () => {
  const grundPts = [[-9000, -7000], [21000, -7000], [21000, 17000], [-9000, 17000]];
  const base = { ...vinkelhus(), site: { grundPts, addrPt: [6000, -9000], udhuse: [{ type: "Garage", pts: [[14500, -3000], [19500, -3000], [19500, 3000], [14500, 3000]] }] } };
  const r = addSiteElement(base, "indkoersel");
  const el = siteParts(r.m)[0];
  assert.equal(el.side, "s");              // vejen (adressepunktet) ligger mod syd
  assert.equal(el.y0, -7000); assert.equal(el.y1, -3000);   // fra garagens port ud til skel
  assert.equal((el.x0 + el.x1) / 2, 17000); assert.equal(el.x1 - el.x0, 3500);   // midt for garagen
  assert.equal(el.belaegning, "Belægningssten"); assert.match(r.tekst, /foran garagen mod syd/);
  // Uden garage: fra huset ud til skel på den side, vejen ligger
  const ug = siteParts(addSiteElement({ ...base, site: { grundPts, addrPt: [6000, -9000] } }, "indkoersel").m)[0];
  assert.equal(ug.side, "s"); assert.equal(ug.y1, -150); assert.equal(ug.y0, -7000); assert.equal(ug.x1, 12150);   // ved husets hjørne
  // Bedt om en bestemt side: så gælder den, også selv om der er en garage
  assert.equal(siteParts(addSiteElement(base, "indkoersel", { side: "vest" }).m)[0].x1, -150);
  // Uden grund-data: standardmål og en bemærkning
  const uden = addSiteElement(vinkelhus(), "indkoersel", { side: "øst" });
  assert.match(uden.tekst, /skellet kendes ikke/); assert.equal(siteParts(uden.m)[0].x0, 12150); assert.equal(siteParts(uden.m)[0].x1, 18150);
  // Terrassen undgår indkørslens side, når der ikke er sagt andet
  assert.equal(siteParts(addSiteElement(r.m, "terrasse").m).find((e) => e.type === "terrasse").side, "w");
  // Fjern
  const f = removeSiteElement(r.m, "indkoersel"); assert.equal(siteParts(f.m).length, 0); assert.match(removeSiteElement(f.m, "indkoersel").fejl, /ingen indkørsel/);
  // Hologram og tegning kan vise dem
  assert.equal(inspect(r.m, { kind: "site", i: 0 }).titel, "Indkørsel"); assert.equal(siteGeometry(r.m).dele.length, 1);
  assert.match(sitePartsSVG(r.m), /Indkørsel 14 m²/); assert.equal(sitePartsSVG(vinkelhus()), "");
});

test("hologram: før/efter viser kun det stykke væg, der reelt forsvinder", () => {
  const m = vinkelhus(), list = improvements(m), p = list.find((x) => x.id === "alrum");
  assert.ok(p, "forslaget køkken-alrum findes for testhuset");
  const mk = compareMarks(m, p.m);
  assert.ok(mk.vaek.length >= 1); assert.equal(mk.nye.length, 0);   // resten af den afkortede væg er ikke en "ny væg"
  const L = mk.vaek.reduce((a, s) => a + Math.hypot(s.x2 - s.x1, s.y2 - s.y1), 0); assert.ok(L > 2500 && L < 4000, "ca. 3,5 m væg mellem køkken og stue: " + L);
  assert.match(mk.tekst, /væg væk/); assert.ok(mk.antal >= 1);
  const samme = compareMarks(m, m); assert.equal(samme.antal, 0); assert.equal(samme.tekst, "Ingen synlige ændringer");
  // En ny væg i et hus uden den er ny i fuld længde
  const ny = compareMarks(demoHouse(), { ...demoHouse(), walls: [...demoHouse().walls, I(1000, 5000, 3000, 5000)] });
  assert.equal(ny.nye.length, 1); assert.equal(ny.vaek.length, 0); assert.equal(ny.nye[0].x2 - ny.nye[0].x1, 2000);
});

// ---- Flyt, slet og pris for terrasse/indkørsel; hologram i flere etager ----
import { moveSiteElement, removeSiteById, siteCost } from "../site-elements.js";
import { designCost } from "../design.js";
import { estimate } from "../cad.js";
import { totH, holoFacts } from "../holo-cad.js";

test("grund: terrassen kan flyttes (bliver på grunden), slettes og får en pris", () => {
  const base = { ...vinkelhus(), site: { grundPts: [[-9000, -7000], [21000, -7000], [21000, 17000], [-9000, 17000]] } };
  const m = addSiteElement(base, "terrasse", { side: "syd", bredde: 6000, dybde: 4000 }).m, id = siteParts(m)[0].id;
  const f = siteParts(moveSiteElement(m, id, [-4020, 3010]))[0];
  assert.deepEqual([f.x0, f.x1, f.y0, f.y1], [-7000, -1000, 1000, 5000]);   // midten snapper til 50 mm, størrelsen bevares
  const k = siteParts(moveSiteElement(m, id, [-50000, -50000]))[0];
  assert.deepEqual([k.x0, k.y0, k.x1 - k.x0, k.y1 - k.y0], [-9000, -7000, 6000, 4000]);   // holdes inde i skellets hjørne
  assert.equal(moveSiteElement(m, "findes-ikke", [0, 0]), m); assert.equal(siteParts(m)[0].y1, -150);   // originalen er urørt
  assert.equal(siteParts(removeSiteById(m, id)).length, 0); assert.equal(removeSiteById(m, "x"), m);
  const to = addSiteElement(m, "indkoersel", { side: "øst", bredde: 3500, dybde: 6000 }).m;
  assert.deepEqual(siteCost(to).map((r) => [r.mængde, r.enhed, r.beløb]), [[24, "m²", 38400], [21, "m²", 18900]]);
  assert.deepEqual(siteCost(base), []);
  const uden = designCost(base, estimate(base)).total, med = designCost(to, estimate(to));
  assert.equal(med.total - uden, 38400 + 18900); assert.ok(med.rows.some((r) => /^Terrasse/.test(r.post)));
});

test("hologram: højden følger antal etager", () => {
  const m = vinkelhus();
  assert.equal(totH(m), 2600); assert.equal(totH({ ...m, floors: 2 }), 5500); assert.equal(totH({ ...m, floors: 3 }), 8400);
  assert.equal(holoFacts({ ...m, floors: 2 }).h, 5.5); assert.equal(holoFacts({ ...m, floors: 2 }).etager, 2); assert.equal(holoFacts(m).etager, 1);
});

// ---- Udestuen bliver i ét plan, når huset har flere etager ----
import { stacked, mesh3d, annexSeams, isAnnexWall } from "../cad.js";
import { roofPlan, roofHeightAt } from "../roof3d.js";
import { deckPlates } from "../levels.js";

test("flere etager: udestuen bliver i ét plan med lavt tag, og huset får facade ovenover", () => {
  const m = { ...medUdestue(), floors: 2 }, s = stacked(m);
  assert.equal(s.wallHeight, 5500);
  const lave = s.walls.filter((w) => w.annex);
  assert.equal(lave.length, 3);                                    // udestuens tre frie sider
  for (const w of lave) { assert.equal(w.h, 2600); assert.ok(w.openings.every((o) => !o.floor), "ingen vinduer gentaget ovenpå"); }
  assert.ok(s.walls.filter((w) => w.type !== "int" && !w.annex).every((w) => !w.h), "husets egne ydervægge går hele vejen op");
  // Sømmen mod huset: én væg dér, hvor indervæggen mellem stue og udestue står, fra første dæk til tagfod
  assert.deepEqual(annexSeams(m).map((q) => [q.y1, q.y2]), [[8000, 8000]]);
  const fac = s.walls.filter((w) => w.facade);
  assert.equal(fac.length, 1); assert.equal(fac[0].z0, 2600); assert.equal(fac[0].h, 2900); assert.equal(fac[0].thickness, 300); assert.ok(fac[0].x1 < 7300 && fac[0].x2 > 10800);
  // Taget: udestuen i 2,6 m, huset over 5,5 m
  const pl = roofPlan(s), ude = roofHeightAt(s, pl, 9000, 10000), hus = roofHeightAt(s, pl, 6000, 4000);
  assert.equal(ude, 2600); assert.ok(hus > 5500);
  const zs = mesh3d(m).vertices.filter((v) => v[1] > 9000 && v[0] > 7500 && v[0] < 10500).map((v) => v[2]);
  assert.ok(Math.max(...zs) <= 2600, "intet af udestuen rager over ét plan: " + Math.max(...zs));
  // Intet etagedæk over udestuen
  for (const r of deckPlates(m)[0].rects) assert.ok(r.y1 <= 8200, "dækket stopper ved huset");
  // Ét plan og huse uden udestue er uændrede
  assert.equal(stacked({ ...medUdestue(), floors: 1 }).walls.some((w) => w.annex || w.facade), false);
  assert.equal(stacked({ ...vinkelhus(), floors: 2 }).walls.some((w) => w.annex || w.facade), false);
  assert.equal(isAnnexWall(m, m.walls[0]), false);
});

import { section, estimate as est2 } from "../cad.js";
import { facadeProSVG } from "../cad-plan.js";
test("flere etager: facade, snit og mængder regner udestuen i ét plan", () => {
  const m = { ...medUdestue(), floors: 2 }, ren = { ...vinkelhus(), floors: 2 };
  // Snit på langs af udestuen (x = 9000): udestuens nordvæg er 2,6 m høj, husets facade ovenover går fra 2,6 til 5,5 m
  const s = section(m, "x", 0.75), top = (c) => [c.z0, c.height];
  const nord = s.cuts.find((c) => Math.abs(c.u - 11500) < 200), soem = s.cuts.filter((c) => Math.abs(c.u - 8000) < 200);
  assert.deepEqual(top(nord), [0, 2600]);
  assert.ok(soem.some((c) => c.z0 === 2600 && c.height === 5500 && c.th === 300), "facaden over udestuen er med i snittet");
  assert.deepEqual(top(s.cuts.find((c) => Math.abs(c.u) < 200)), [0, 5500]);   // husets sydvæg går hele vejen op
  // Mængder: mindre ydervæg end hvis udestuen var stablet i to etager, men mere end kun husets egne vægge i stueplan
  const a = est2(m).extWallArea, fuld = est2(ren).extWallArea;
  assert.ok(a < fuld - 15, `ydervæg ${a} m² skal være klart under ${fuld} m²`); assert.ok(a > fuld * 0.6);
  assert.equal(est2({ ...ren, floors: 1 }).extWallArea, est2({ ...vinkelhus() }).extWallArea);
  // Facaden fra nord kan tegnes, og udestuens væg når kun 2,6 m op
  const svg = facadeProSVG(m, "north"); assert.match(svg, /<svg/); assert.match(svg, /,-2600 /); assert.match(svg, /,-5500 /);
});

import { detailSectionSVG } from "../cad-build.js";
test("flere etager: det detaljerede snit snitter huset for sig og tegner udestuen lavt ved siden af", () => {
  const m = { ...medUdestue(), floors: 2 };
  const gennem = detailSectionSVG(m, { axis: "x", frac: 0.75 }), udenom = detailSectionSVG(m, { axis: "x", frac: 0.3 });
  assert.match(gennem, /snit-udestue/); assert.match(gennem, /Udestue/); assert.match(gennem, /let, glas · ét plan/);
  assert.doesNotMatch(udenom, /snit-udestue/);
  for (const svg of [gennem, udenom]) { assert.match(svg, /Etagedæk/); assert.match(svg, />8[.,]?[34]\d\d</, "husets bredde er ca. 8,4 m – ikke med udestuen"); }
  // Ét plan: uændret (udestuen er en del af snittet som før)
  assert.doesNotMatch(detailSectionSVG(medUdestue(), { axis: "x", frac: 0.75 }), /snit-udestue/);
});

import { doorCheck, removeGuessedDoors } from "../holo-info.js";
test("dørtjek: hver dør med de rum, den forbinder; dobbelte, gættede og rum uden dør peges ud", () => {
  const m = vinkelhus(), d = doorCheck(m);
  assert.equal(d.doere.length, 7); assert.equal(d.gaet, 0); assert.equal(d.tegnet, 7);
  const navne = d.doere.map((x) => x.mellem);
  assert.ok(navne.includes("Køkken ↔ ude"), navne.join(" | ")); assert.ok(navne.some((n) => /Værelse/.test(n) && /Køkken/.test(n)));
  assert.equal(d.doere.find((x) => x.yder).bredde, 1000);
  assert.deepEqual(navne, [...navne].sort((a, b) => a.localeCompare(b, "da")));
  // Et rum uden dør nævnes
  const uden = { ...m, walls: m.walls.map((w, i) => (i === 9 || i === 10 || i === 12 ? { ...w, openings: [] } : w)) };
  assert.ok(doorCheck(uden).udenDoer.length >= 1);
  // To døre mellem de samme rum markeres som mulig dobbelt
  const dob = structuredClone(m); dob.walls[9].openings.push({ pos: 1200, width: 900, height: 2100, sill: 0, type: "door", gaet: true });
  const dd = doorCheck(dob); assert.equal(dd.doere.filter((x) => x.dobbelt === 2).length, 2); assert.equal(dd.gaet, 1);
  // Gættede døre kan fjernes samlet – de tegnede bliver
  const ren = removeGuessedDoors(dob); assert.equal(doorCheck(ren).doere.length, 7); assert.equal(dob.walls[9].openings.length, 2);
  assert.equal(removeGuessedDoors(m), m);
  assert.deepEqual(doorCheck({ walls: [] }).doere, []);
});
