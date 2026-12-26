// AI-arkitekten: de 12 accepttest fra opgaven, plus de fejl, der blev fundet undervejs. Alt regnes på den rigtige model – ingen mock.
import { test } from "node:test";
import assert from "node:assert/strict";
import { bebygget, forskel, forstaa, husFraTekst, tilDansk, udfoer } from "../arkitekt-ord.js";
import { bounds, demoHouse, facade, plan2d, section, stepSolids, toDXF, validateModel, wallGeom } from "../cad.js";
import { detailSectionSVG } from "../cad-build.js";
import { detectRooms, facadeProSVG, outerBox, sheetSVG } from "../cad-plan.js";
import { applyOps, namedRooms } from "../cad-ops.js";
import { fromIFC, toBIM, wallBody } from "../bim.js";
import { addRevision, drawingSet, setPdf, setProjekt } from "../tegningssaet.js";
import { concrete, materials, rafters, truss, volumes } from "../konstruktion.js";
import { renderSoft, sceneOf } from "../render-soft.js";
import { projectXlsx } from "../xlsx.js";
import { zipNames } from "../zip.js";
import { duplicateProject, upsertProject } from "../cad-projects.js";
import { validateIFC4 } from "./step.js";

const hus = (t = "Tegn et hus på 150 m² med tre værelser og to bade") => husFraTekst(t).m, near = (a, b, tol, m) => assert.ok(Math.abs(a - b) <= tol, `${m || ""} ${a} ≠ ${b}`), latin = (b) => Buffer.from(b).toString("latin1");
const kote = (svg) => +(/([+-][\d.,]+)\s*(?:Kip|Tag)|(?:Kip|Tag) ([+-][\d.,]+)/.exec(svg)?.slice(1).find(Boolean) || "NaN").replace(",", ".");

test("TEST 1: et hus på 150 m² ud fra en beskrivelse – på dansk og engelsk, uden AI", () => {
  for (const t of ["Tegn et hus på 150 m² med tre værelser og to bade", "Design a 150 square meter house with three bedrooms and two bathrooms"]) {
    const h = husFraTekst(t), r = namedRooms(h.m).map((x) => x.navn); near(bebygget(h.m), 150, 0.2, t); assert.deepEqual(validateModel(h.m).errors, []);
    assert.equal(r.filter((n) => /værelse/i.test(n)).length, 3, r.join()); assert.equal(r.filter((n) => /^bad/i.test(n)).length, 2, r.join()); assert.ok(h.antagelser.length, "det, der er gættet, skal siges");
  }
});
test("TEST 1b: eksemplet fra opgaven – 180 m² bolig med garage, skandinavisk", () => {
  const h = husFraTekst("Design a modern Scandinavian house with 180 m² living space, three bedrooms, two bathrooms, an open kitchen, living room, utility room and integrated garage."), n = namedRooms(h.m).map((r) => r.navn).join();
  assert.match(n, /Garage/); assert.match(n, /Bryggers/); assert.match(n, /alrum/); assert.equal(h.m.design.style, "nordisk"); assert.ok(bebygget(h.m) > 195); assert.ok(rafters(h.m), "taget kan bygges på den vinklede form");
});
test("bebygget areal følger husets form, ikke den omskrevne firkant", () => { const g = hus("Tegn et hus på 160 m² med tre værelser og garage"), o = outerBox(g); assert.ok(bebygget(g) < (o.w * o.d) / 1e6 - 5); });
test("TEST 2: plantegningens mål passer med modellen – målkæderne lægger sammen", () => {
  const m = hus(), o = outerBox(m), svg = sheetSVG(m), tal = [...svg.matchAll(/>(\d{2,5})</g)].map((x) => +x[1]); assert.ok(tal.includes(Math.round(o.w)) && tal.includes(Math.round(o.d)));
  const net = detectRooms(m).reduce((s, r) => s + r.area, 0), T = m.walls.find((w) => w.type === "ext").thickness; const inde = ((o.w - 2 * T) * (o.d - 2 * T)) / 1e6, iv = m.walls.filter((w) => w.type === "int").reduce((s, w) => s + (wallGeom(w).len * w.thickness) / 1e6, 0); near(net, inde - iv, inde * 0.04, "rum + vægge = husets indre");
});
test("TEST 3: alle fire facader med de rigtige vinduer og døre", () => {
  const m = hus(); let n = 0; for (const s of ["south", "east", "north", "west"]) { assert.match(facadeProSVG(m, s), /Facade mod/); n += facade(m, s).openings.length; } assert.equal(n, m.walls.filter((w) => w.type === "ext").flatMap((w) => w.openings).length);
});
test("TEST 4: snit på tværs og på langs – og samme kiphøjde i facade, snit, DXF og STEP for alle tagformer", () => {
  assert.match(detailSectionSVG(hus(), { axis: "x" }), /Kip/); assert.ok(detailSectionSVG(hus(), { axis: "y" }).length > 5000);
  for (const t of [{ haeldning: 25 }, { haeldning: 45 }, { type: "valmtag", haeldning: 30 }, { type: "ensidig", haeldning: 15 }, { type: "fladt" }]) { const m = applyOps(hus(), [{ op: "tag", ...t }]).m, s = section(m), top = Math.max(...stepSolids(m).flatMap((q) => q.pts.map((p) => p[2]))), F = kote(facadeProSVG(m, "east")) * 1000; near(F, top, 6, JSON.stringify(t)); near(s.top, top, 1); near(facade(m, "east").top, top, 1); if (t.type !== "fladt") near(kote(detailSectionSVG(m, { axis: s.axis })) * 1000, top, 2, "snit"); }
});
test("tilbygning: hus og tilbygning får hver sit tag – ikke ét tag over det hele", () => {
  const m = hus(), t = udfoer(m, [{ op: "tilbyg", side: "S", m2: 20 }]).m, R = rafters(t), top = (x) => Math.max(...stepSolids(x).flatMap((q) => q.pts.map((p) => p[2]))); near(top(t), top(m), 1, "kippen er husets egen"); assert.deepEqual(R.dele.map((d) => d.type), ["gable", "flat"]); near(kote(facadeProSVG(t, "east")) * 1000, top(m), 6);
});
test("TEST 5: 3D-modellen har husets mål, og taget dækker murene", () => {
  const m = hus(), P = sceneOf(m).flatMap((s) => s.pts), o = outerBox(m), V = sceneOf(m).filter((s) => s.navn === "vaeg").flatMap((s) => s.pts); near(Math.max(...V.map((p) => p[0])) - Math.min(...V.map((p) => p[0])), o.w, 5); assert.ok(Math.max(...P.map((p) => p[0])) > o.maxX + 300, "udhæng"); assert.ok(sceneOf(m, { eksploder: true }).some((s) => s.navn === "spaer"));
});
test("TEST 6: ret en væg med ord – og alle tegninger følger med, mens resten bliver stående", () => {
  const m = applyOps(setProjekt(hus(), { navn: "Prøve" }), [{ op: "indret" }]).m, o0 = outerBox(m);
  for (const t of ["Gør stuen 1 meter bredere", "Make the living room 1 meter wider."]) { const r = udfoer(m, forstaa(t, m)); assert.deepEqual(r.fejl, []); const o = outerBox(r.m); near(o.w - o0.w, 1000, 1); assert.ok(sheetSVG(r.m).includes(`>${Math.round(o.w)}<`)); near(facade(r.m, "south").width - facade(m, "south").width, 1000, 1); assert.equal(fromIFC(toBIM(r.m)).m.walls.length, m.walls.length); assert.ok(materials(r.m).total > materials(m).total); assert.equal(r.m.items.length, m.items.length); assert.equal(r.m.projekt.navn, "Prøve"); assert.deepEqual(r.m.design, m.design); assert.ok(concrete(r.m).fundament > concrete(m).fundament); }
});
test("TEST 6b: opgavens øvrige sætninger", () => {
  const g = hus("Tegn et hus på 160 m² med tre værelser og garage"), m = applyOps(hus(), [{ op: "moebel", rum: "Køkken-alrum", type: "koekkenoe" }]).m, x0 = m.items.at(-1).x;
  const gør = (t, q = m) => { const o = forstaa(t, q); assert.ok(o, t); const r = udfoer(q, o); assert.deepEqual(r.fejl, [], t); assert.deepEqual(validateModel(r.m).errors, [], t); return r.m; };
  assert.equal(gør("Move the kitchen island 80 centimeters to the left.").items.at(-1).x, x0 - 800); assert.equal(gør("Change the roof pitch to 35 degrees.").roof.pitch, 35);
  const e = gør("Add a 20 square meter extension.").annex; near((e.width * e.depth) / 1e6, 20, 0.5); const f = gør("Replace the wooden facade with dark brick.", gør("Udskift facaden med sort træ")); assert.equal(f.design.facade, "tegl_sort"); assert.equal(f.build.ext, "hulmur");
  const G = gør("Make the garage 7 by 9 meters.", g), r = G.walls.filter((w) => w.gar === "ny"), xs = r.flatMap((w) => [w.x1, w.x2]), ys = r.flatMap((w) => [w.y1, w.y2]), T = r[0].thickness; near(Math.max(...xs) - Math.min(...xs) + T / 2, 7000, 1); near(Math.max(...ys) - Math.min(...ys) + T, 9000, 1); near(bounds(G).maxX - bounds(g).maxX, 3000, 1);
  assert.equal(tilDansk("gør stuen større"), "gør stuen større", "dansk røres ikke");
});
test("store ændringer kræver et ja, små gør ikke", () => {
  const m = hus(), d = (t) => { const r = udfoer(m, forstaa(t, m)); return forskel(m, r.m); }; assert.equal(d("Gør stuen 5 meter bredere").stor, true); assert.equal(d("fjern væggen mellem stue og køkken-alrum").stor, true); assert.equal(d("tilføj en tilbygning på 20 m2").stor, true); assert.equal(d("taghældning 35 grader").stor, false); assert.ok(d("Gør stuen 5 meter bredere").linjer.some((l) => l.navn === "Bebygget areal"));
});
test("TEST 7: IFC4 er gyldig, har etager, rum, tag, fundament og mængder – og kommer hjem uden tab", () => {
  for (const m of [hus(), applyOps(hus(), [{ op: "etager", antal: 2 }, { op: "indret" }]).m, udfoer(hus(), forstaa("tilføj en tilbygning på 20 m2", hus())).m, demoHouse()]) {
    const s = toBIM(m), v = validateIFC4(s); assert.deepEqual(v.errors.slice(0, 5), []); const T = (t) => [...v.ents.values()].filter((e) => e.type === t).length; for (const t of ["IFCROOF", "IFCSPACE", "IFCFOOTING", "IFCELEMENTQUANTITY"]) assert.ok(T(t), t); assert.equal(T("IFCBUILDINGSTOREY"), m.floors || 1);
    const r = fromIFC(s); assert.deepEqual(r.m, JSON.parse(JSON.stringify(m))); assert.equal(toBIM(m, { date: new Date(0) }), toBIM(m, { date: new Date(0) }), "samme GlobalId hver gang");
  }
});
test("IFC uden Jarvis-data (som fra et andet program): vægge og åbninger læses på millimeteren ud fra geometrien", () => {
  const m = applyOps(hus(), [{ op: "etager", antal: 2 }]).m, s = toBIM(m).replace(/IFCTEXT\('(?:[^']|'')*'\)/, "IFCTEXT('')"), r = fromIFC(s); assert.equal(r.info.kilde, "geometri"); assert.equal(r.m.floors, 2);
  for (const w of m.walls) { const q = r.m.walls.find((z) => Math.abs(z.x1 - w.x1) + Math.abs(z.y1 - w.y1) + Math.abs(z.x2 - w.x2) + Math.abs(z.y2 - w.y2) < 1); assert.ok(q); assert.equal(q.type, w.type); assert.equal(q.thickness, w.thickness); assert.deepEqual(q.openings.map((o) => [o.pos, o.width, o.height, o.sill, o.type]), w.openings.map((o) => [o.pos, o.width, o.height, o.sill || 0, o.type])); }
  assert.deepEqual(r.m.labels.map((l) => l.text).sort(), namedRooms(m).map((x) => x.name).sort());
});
test("IFC, hvor en væg er flyttet i et andet program: filens vægge vinder, resten bevares", () => {
  const m = setProjekt(hus(), { navn: "Flyttet" }), i = m.walls.findIndex((w) => w.type === "int" && w.x1 === w.x2), n = { ...m, walls: m.walls.map((w, k) => (k === i ? { ...w, x1: w.x1 + 200, x2: w.x2 + 200 } : w)) }, data = /IFCTEXT\('(?:[^']|'')*'\)/, r = fromIFC(toBIM(n).replace(data, () => data.exec(toBIM(m))[0]));
  assert.equal(r.info.kilde, "geometri + Jarvis-data"); assert.ok(r.m.walls.some((w) => near2(w.x1, m.walls[i].x1 + 200))); assert.equal(r.m.projekt.navn, "Flyttet"); assert.deepEqual(r.m.build, m.build);
});
const near2 = (a, b) => Math.abs(a - b) < 1;
test("BIM: vægkroppene mødes i hjørnerne uden hul eller overlap", () => {
  const m = hus(), A = m.walls.reduce((s, w, i) => { if (w.type === "int") return s; const b = wallBody(w, i, m.walls); return s + (b.til - b.fra) * w.thickness; }, 0), o = outerBox(m), T = m.walls[0].thickness; near(A / 1e6, (o.w * o.d - (o.w - 2 * T) * (o.d - 2 * T)) / 1e6, 0.01);
});
test("TEST 8: DXF – hele planen, i mm, med lag", () => {
  const m = hus(), d = toDXF(m), X = [...d.matchAll(/\n10\n(-?[\d.]+)\n/g)].map((q) => +q[1]); assert.ok(d.trimEnd().endsWith("EOF")); for (const l of ["WALL", "WINDOW", "DOOR", "TEXT"]) assert.ok(d.includes(`\n8\n${l}\n`), l); assert.ok(Math.max(...X) - Math.min(...X) >= outerBox(m).w - 1);
  assert.equal(plan2d({ ...m, walls: [{ ...m.walls[0], openings: [{ pos: 3000, width: 2500, height: 2100, sill: 0, type: "door", style: "garage" }] }] }).doors.length, 0, "en garageport har ikke dørslag");
});
test("TEST 9: tegningssæt som PDF – alle ark, A3, i en rigtig målestok", async () => {
  const m = addRevision(setProjekt(hus(), { navn: "Hus på Ærø", nr: "2026-01" }), "Første udgave"), r = await setPdf(m), t = latin(r.pdf); assert.ok(t.startsWith("%PDF-1.5") && t.trimEnd().endsWith("%%EOF")); assert.equal((t.match(/\/Type \/Page /g) || []).length, r.ark.length);
  assert.equal((t.match(/\/MediaBox \[0 0 1190.551 841.89\]/g) || []).length, r.ark.length, "A3"); assert.match(t, /\/PrintScaling \/None/);
  const n = r.ark.map((a) => a.titel).join(); for (const k of ["Forside", "Situationsplan", "Stueplan", "Facade mod syd", "Tagplan", "Højder, skel og arealer", "Redning og dagslys", "Snit A-A", "Snit B-B", "Fundamentsplan", "spærplan", "gulvopbygning", "Tagopbygning", "Vindues- og dørskema", "arealskema", "Materialeoversigt", "3D"]) assert.ok(n.includes(k), k); assert.equal(new Set(r.ark.map((a) => a.nr)).size, r.ark.length);
  const plan = r.ark.find((a) => a.titel === "Stueplan"); assert.ok([50, 100, 200].includes(plan.skala)); assert.ok(plan.svg.includes(`scale(${1 / plan.skala})`)); assert.ok(r.mangler.some((x) => /skel/i.test(x)), "manglende skel siges"); assert.ok(r.ark.every((a) => a.svg.includes("ikke til udførelse")));
});
test("TEST 9b: også vinklede huse, flere etager og fladt tag kan samles", () => { for (const m of [applyOps(hus(), [{ op: "etager", antal: 2 }, { op: "tag", type: "fladt" }]).m, hus("Tegn et hus på 160 m² med tre værelser og garage"), demoHouse(), udfoer(hus(), [{ op: "tilbyg", side: "S", m2: 20 }]).m]) { const s = drawingSet(m); assert.ok(s.ark.length >= 14, s.ark.map((a) => a.nr).join()); assert.ok(s.ark.every((a) => !/NaN|undefined|native code/.test(a.svg)), s.ark.filter((a) => /NaN|undefined/.test(a.svg)).map((a) => a.nr).join()); } });
test("TEST 10: gem, luk og åbn – uden at miste geometri eller mål", () => {
  const m = addRevision(setProjekt(applyOps(hus(), [{ op: "indret" }, { op: "etager", antal: 2 }]).m, { navn: "Gemt", bygherre: "A" }), "x"), fil = JSON.parse(JSON.stringify({ projects: upsertProject([], "p1", m) })), igen = fil.projects[0].model; assert.deepEqual(igen, JSON.parse(JSON.stringify(m)));
  const tegn = (x) => { const r = Math.random; let n = 0; Math.random = () => ((n += 0.0137) % 0.9) + 0.05; try { return drawingSet(x, { date: new Date(0) }).ark.map((a) => a.svg); } finally { Math.random = r; } };   // mønstrene får tilfældige id'er
  assert.deepEqual(tegn(igen), tegn(m), "alle ark er ens efter genåbning"); assert.equal(duplicateProject(fil.projects, "p1").length, 2);
});
test("TEST 11: billedet er tegnet af modellen – mere mur og andre farver, når huset ændres", () => {
  const m = hus(), A = renderSoft(m, { w: 300, h: 200 }), roed = (im) => { let n = 0; for (let i = 0; i < im.rgb.length; i += 3) if (im.rgb[i] > im.rgb[i + 2] + 45) n++; return n; }; assert.equal(A.rgb.length, 300 * 200 * 3); assert.ok(roed(A) > 2000, "rød tegl ses"); assert.ok(roed(renderSoft(udfoer(m, [{ op: "facade", facade: "trae_sort" }]).m, { w: 300, h: 200 })) < 500, "sort træ er ikke rødt");
});
test("TEST 12: materialeliste med mængder, grundlag og Excel", async () => {
  const m = hus(), M = materials(m); for (const g of ["Beton og fundament", "Murværk", "Træ", "Isolering", "Plader og membraner", "Tag", "Gulv", "Vinduer og døre", "Stål", "Beslag"]) assert.ok(M.rows.some((r) => r.gruppe === g), g); assert.ok(M.rows.every((r) => r.kilde && r.mængde > 0)); assert.ok(M.rows.filter((r) => r.gruppe === "Beslag").every((r) => /Skøn/.test(r.kilde)));
  const x = await projectXlsx(m); assert.deepEqual(zipNames(x).filter((n) => /sheet\d/.test(n)).length, 5); assert.match(latin(x), /<f>SUM\(F5:F\d+\)<\/f>/);
});
test("spær: længden følger af spænd, udhæng og hældning; valm får kortere spær mod hjørnerne", () => {
  const m = hus(), d = rafters(m).dele[0], T = m.walls[0].thickness; near(d.laengder[0].L, (d.spaend / 2 + 400 + T / 2) / Math.cos((25 * Math.PI) / 180), 10); assert.ok(rafters(applyOps(m, [{ op: "tag", type: "valmtag" }]).m).dele[0].laengder.length > 3); const t = truss(d, { udhaeng: 400 }); near(t.staenger[0].L, d.spaend, 1); near(t.staenger[1].L, d.laengder[0].L, 260);
  const v = volumes({ ...m, build: undefined }), b = bounds(m), h = Math.tan((25 * Math.PI) / 180); near(v.etager, (b.w * b.d * 2.6) / 1e6, 0.2); near(v.tagrum, (b.w / 1000) * ((b.d / 1000) ** 2 / 4) * h + ((b.w * b.d) / 1e6) * h * 0.4, 2);
});
