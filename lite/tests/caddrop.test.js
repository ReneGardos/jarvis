import test from "node:test";
import { KATALOG } from "../moebel-katalog.js";
import assert from "node:assert/strict";
import { demoHouse, validateModel, mesh3d } from "../cad.js";
import { CATALOG } from "../cad-items.js";
import { dropMenu, slip, flyt, drej, slet, snapMoebel, naermesteVaeg, moebelVed, erAabning, navnAf, AABNINGER, fri, skillevaeg, aabningVed, flytAabning, sletAabning, aabningISigte, punktPaaVaeg, pladsLangsVaeg, kortVaeg, afstande, forhaandsvis, forhaandsvisAabning, vaegISigte, flytVaeg, sletVaeg, noegleUdenMoebler } from "../cad-drop.js";

// Et enkelt hus: 8 × 6 m med én indervæg ved x = 5000
const hus = () => ({ units: "mm", wallHeight: 2600, slab: true, roof: { type: "gable", pitch: 30, overhang: 400 }, labels: [], items: [], walls: [
  { x1: 0, y1: 0, x2: 8000, y2: 0, thickness: 300, type: "ext", openings: [{ type: "window", width: 1200, height: 1200, sill: 900, pos: 2000 }] }, { x1: 8000, y1: 0, x2: 8000, y2: 6000, thickness: 300, type: "ext", openings: [] },
  { x1: 8000, y1: 6000, x2: 0, y2: 6000, thickness: 300, type: "ext", openings: [] }, { x1: 0, y1: 6000, x2: 0, y2: 0, thickness: 300, type: "ext", openings: [] },
  { x1: 5000, y1: 0, x2: 5000, y2: 6000, thickness: 108, type: "int", openings: [{ type: "door", width: 900, height: 2100, sill: 0, pos: 3000 }] } ] });

test("menuen har alle møbler efter kategori – og døre og vinduer til sidst", () => {
  const M = dropMenu(), alle = M.flatMap((g) => g.ting); assert.ok(M.length >= 6 && M[M.length - 1].navn === "Døre og vinduer");
  assert.equal(alle.filter((t) => t.slags === "moebel").length, Object.keys(CATALOG).length + KATALOG.length, "hvert møbel i kataloget kan trækkes ind"); assert.equal(alle.filter((t) => t.slags === "aabning").length, Object.keys(AABNINGER).length); assert.ok(alle.some((t) => t.type === "skillevaeg" && t.slags === "vaeg")); assert.equal(navnAf("skillevaeg"), "Skillevæg");
  assert.ok(alle.every((t) => t.navn && t.w > 0 && t.d > 0)); assert.equal(new Set(alle.map((t) => t.type)).size, alle.length);
  assert.ok(erAabning("vindue") && !erAabning("sofa")); assert.equal(navnAf("sofa"), "Sofa"); assert.equal(navnAf("terrassedoer"), "Terrassedør");
});
test("et møbel sættes ind dér, hvor det slippes – midt i rummet bliver det stående", () => {
  const m = hus(), r = slip(m, "spisebord", [2510, 3020]); assert.ok(r.m && r.id && !r.fejl); assert.equal(m.items.length, 0, "tegningen ændres ikke på stedet");
  const t = r.m.items[0]; assert.deepEqual([t.type, t.x, t.y, t.rot], ["spisebord", 2548, 3000, 0], "midt mellem væggene (den ene er tyndere)"); assert.match(r.tekst, /Spisebord \(6\) sat ind\.$/); assert.ok(validateModel(r.m).ok);
  const s = slip(m, "sofa", [2500, 3000]); assert.deepEqual([s.m.items[0].x, s.m.items[0].y], [2548, 3000], "en sofa midt i rummet rykkes ikke hen til en væg");
});
test("slippes et møbel tæt på en væg, stiller det sig op ad den med ryggen til", () => {
  const m = hus(), d = CATALOG.sofa.d;
  const n = slip(m, "sofa", [2500, 5500]).m.items[0]; assert.equal(n.rot, 0); assert.equal(n.y, 6000 - 150 - 20 - d / 2); assert.equal(n.x, 2548);   // nordvæggen
  const s = slip(m, "sofa", [2500, 600]).m.items[0]; assert.equal(s.rot, 180); assert.equal(s.y, 150 + 20 + d / 2);
  const w = slip(m, "sofa", [500, 3000]).m.items[0]; assert.equal(w.rot, 90); assert.equal(w.x, 150 + 20 + d / 2);
  const e = slip(m, "koekken", [4700, 3000]).m.items[0]; assert.equal(e.rot, 270); assert.equal(e.x, 5000 - 54 - 20 - CATALOG.koekken.d / 2, "op ad indervæggen");
  assert.match(slip(m, "sofa", [2500, 5500]).tekst, /op ad væggen/);
  // i et hjørne holdes møblet inden for væggens længde
  const h = slip(m, "sofa", [300, 5600]).m.items[0]; assert.ok(h.x - CATALOG.sofa.w / 2 >= 0 || h.y + CATALOG.sofa.w / 2 <= 6000);
  // fritstående ting snapper ikke, og snap kan slås fra
  assert.equal(snapMoebel(m, "taeppe", [2500, 5600]).vedVaeg, false); assert.equal(slip(m, "sofa", [2500, 5500], { snap: false }).m.items[0].y, 5500);
});
test("døre og vinduer sætter sig i den nærmeste væg, hvor der er plads", () => {
  const m = hus(), v = slip(m, "vindue", [6500, 5700]); assert.ok(v.m, v.fejl); const o = v.m.walls[2].openings[0]; assert.equal(o.type, "window"); assert.equal(o.pos, 1500, "væggen går fra x=8000 mod 0: 8000 − 6500"); assert.match(v.tekst, /Vindue 120 × 120 sat i ydervæggen/); assert.ok(validateModel(v.m).ok); assert.ok(mesh3d(v.m).vertices.length > 50);
  const d = slip(m, "doer", [5200, 1200]); assert.equal(d.m.walls[4].openings.length, 2); assert.equal(d.m.walls[4].openings[0].pos, 1200); assert.match(d.tekst, /indervæggen/);
  // oven i en anden åbning: flyttes til nærmeste ledige plads
  const d2 = slip(m, "doer", [5100, 3000]); assert.ok(d2.m); const os = d2.m.walls[4].openings; assert.equal(os.length, 2); assert.ok(Math.abs(os[0].pos - os[1].pos) >= 900 + 150, "ingen overlap: " + os.map((x) => x.pos));
  // vindue hører til i en ydervæg – midt i huset findes den nærmeste ydervæg ikke inden for 1,2 m
  assert.match(slip(m, "vindue", [4000, 3000]).fejl, /ydervæg/); assert.match(slip(m, "doer", [2500, 3000]).fejl, /tæt på en/);
  // terrassedør er en glasdør i ydervæg
  const t = slip(m, "terrassedoer", [7800, 3000]); assert.ok(t.m.walls[1].openings[0].glas && t.m.walls[1].openings[0].width === 1800);
  // for kort væg
  const kort = { ...hus(), walls: [...hus().walls, { x1: 5000, y1: 3000, x2: 6000, y2: 3000, thickness: 108, type: "int", openings: [] }] }; assert.match(slip(kort, "dobbeltdoer", [5500, 3050]).fejl, /for kort/);
});
test("flyt, drej og slet – og fejl siges i klart sprog", () => {
  let m = slip(hus(), "seng2", [2500, 3000]).m; const id = m.items[0].id;
  const f = flyt(m, id, [6500, 5600]); assert.ok(f.m); assert.equal(f.m.items[0].rot, 0); assert.ok(f.m.items[0].y > 4500 && f.m.items[0].x === 6452); assert.match(f.tekst, /Dobbeltseng flyttet op ad væggen/);
  const g = flyt(f.m, id, [2500, 3000]); assert.deepEqual([g.m.items[0].x, g.m.items[0].y], [2548, 3000]); assert.equal(g.m.items[0].rot, 0, "midt i rummet beholdes retningen");
  assert.equal(drej(m, id).m.items[0].rot, 90); assert.equal(slet(m, id).m.items.length, 0);
  for (const fn of [flyt, drej, slet]) assert.match(fn(m, "findes-ikke", [0, 0]).fejl, /findes ikke/);
  assert.match(slip(m, "ukendt", [1, 1]).fejl, /Ukendt/); assert.match(slip(m, "sofa", null).fejl, /inde på tegningen/); assert.match(slip(null, "sofa", [1, 1]).fejl, /ingen tegning/);
  assert.equal(moebelVed(m, [2500, 3000]), id); assert.equal(moebelVed(m, [7000, 500]), null);
  assert.equal(naermesteVaeg(m, [100, 3000]).i, 3); assert.equal(naermesteVaeg(m, [4000, 3000], { max: 500 }), null);
});
test("virker på demohuset: hvert element kan slippes midt i huset uden at ødelægge tegningen", () => {
  const m = demoHouse(), xs = m.walls.flatMap((w) => [w.x1, w.x2]), ys = m.walls.flatMap((w) => [w.y1, w.y2]), c = [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
  for (const g of dropMenu()) for (const t of g.ting) { const r = slip(m, t.type, t.slags === "aabning" ? [Math.min(...xs) + 100, c[1]] : c); if (r.m) assert.ok(validateModel(r.m).ok, t.type); else assert.ok(r.fejl.length > 10, t.type); }
});

test("møbler lander ikke oven i hinanden: det nye rykkes til nærmeste frie plads", () => {
  let m = slip(hus(), "spisebord", [2500, 3000]).m; const r = slip(m, "sofabord", [2500, 3000]); assert.ok(r.m); const [a, b] = r.m.items;
  const fri2 = Math.abs(a.x - b.x) >= (a.w + b.w) / 2 - 41 || Math.abs(a.y - b.y) >= (a.d + b.d) / 2 - 41; assert.ok(fri2, `overlap: ${a.x},${a.y} og ${b.x},${b.y}`); assert.match(r.tekst, /rykket lidt/); assert.ok(Math.hypot(b.x - 2500, b.y - 3000) <= 2200);
  // op ad en væg rykkes der kun langs væggen
  m = slip(hus(), "sofa", [2500, 5600]).m; const s2 = slip(m, "kommode", [2500, 5600]).m.items[1]; assert.equal(s2.rot, 0); assert.ok(Math.abs(s2.x - 2500) >= 1650, "rykket til siden: " + s2.x); assert.ok(s2.y > 5500, "stadig op ad væggen"); assert.ok(s2.x - 500 >= 0 && s2.x + 500 <= 5000, "inde i rummet");
  // er der ikke plads langs væggen, siges det – og møblet flyttes aldrig gennem en væg
  const fuld = slip(m, "hjoernesofa", [2500, 5200]); assert.match(fuld.tekst, /oven i noget andet, træk det fri|rykket lidt/); const h = fuld.m.items[1]; assert.ok(h.x + 1400 <= 5000 + 60 || h.x === 2500, "ikke gennem indervæggen: " + h.x);
  // et tæppe må gerne ligge under bordet
  assert.equal(slip(slip(hus(), "spisebord", [2500, 3000]).m, "taeppe", [2500, 3000]).m.items[1].x, 2548);
  // flyt hen oven i et andet → rykkes; fri plads → urørt
  m = slip(slip(hus(), "spisebord", [1500, 3000]).m, "sofabord", [3500, 3000]).m; const f = flyt(m, m.items[1].id, [1500, 3000]); assert.match(f.tekst, /rykket lidt/); assert.deepEqual(fri(m, "plante", { x: 2500, y: 1500, rot: 0 }), { x: 2500, y: 1500, rot: 0 });
});
test("skillevæg: deler rummet på den korte led dér, hvor den slippes", () => {
  const m = hus(), r = slip(m, "skillevaeg", [2480, 3000]); assert.ok(r.m, r.fejl); const w = r.m.walls[r.m.walls.length - 1];
  assert.deepEqual([w.x1, w.y1, w.x2, w.y2, w.type], [0, 3000, 5000, 3000, "int"], "rummet er 5 × 6 m: væggen spænder over de 5 m og deler de 6"); assert.match(r.tekst, /Skillevæg på 5,0 m sat op\. Træk en dør ind/); assert.ok(validateModel(r.m).ok); assert.ok(mesh3d(r.m).vertices.length > 50);
  // i det smalle rum (3 × 6 m) går den vandret
  const v = skillevaeg(m, [6500, 2500]).m.walls.pop(); assert.deepEqual([v.x1, v.y1, v.x2, v.y2], [5000, 2500, 8000, 2500]);
  assert.match(skillevaeg(m, [2500, 400]).fejl, /mindst 90 cm/); assert.match(skillevaeg(m, [-3000, 3000]).fejl, /inde i et rum/);
  // og en dør kan trækkes ind i den bagefter
  const d = slip(r.m, "doer", [2500, 3050]); assert.equal(d.m.walls[d.m.walls.length - 1].openings.length, 1);
});
test("døre og vinduer kan findes, flyttes langs væggen og slettes", () => {
  const m = hus(), a = aabningVed(m, [2100, 200]); assert.deepEqual([a.i, a.j, a.o.type], [0, 0, "window"]); assert.equal(aabningVed(m, [2500, 3000]), null);
  const f = flytAabning(m, 0, 0, [5800, 300]); assert.equal(f.m.walls[0].openings[0].pos, 5800); assert.match(f.tekst, /Vinduet er flyttet 380 cm/); assert.equal(m.walls[0].openings[0].pos, 2000, "tegningen ændres ikke på stedet");
  assert.equal(flytAabning(m, 0, 0, [-900, 0]).m.walls[0].openings[0].pos, 600 + 120, "holdes inde på væggen");
  // en dør kan ikke flyttes oven i en anden
  const to = slip(m, "doer", [5000, 1200]).m, g = flytAabning(to, 4, 0, [5000, 3000]); const os = g.m.walls[4].openings; assert.ok(Math.abs(os[0].pos - os[1].pos) >= 900 + 150);
  const s = sletAabning(m, 4, 0); assert.equal(s.m.walls[4].openings.length, 0); assert.match(s.tekst, /Døren er fjernet/); assert.match(flytAabning(m, 9, 9, [0, 0]).fejl, /findes ikke/); assert.match(sletAabning(m, 0, 5).fejl, /findes ikke/);
});

test("3D: en sigtelinje finder vinduet, den peger på – ikke væggen ved siden af og ikke over eller under", () => {
  const m = hus(), fra = [2000, -6000, 1500];   // står syd for huset i 1,5 m højde og ser mod nord
  const a = aabningISigte(m, fra, [0, 1, 0]); assert.deepEqual([a.i, a.j, a.o.type], [0, 0, "window"]);
  assert.equal(aabningISigte(m, [4000, -6000, 1500], [0, 1, 0]), null, "ved siden af vinduet"); assert.equal(aabningISigte(m, [2000, -6000, 300], [0, 1, 0]), null, "under brystningen"); assert.equal(aabningISigte(m, fra, [0, -1, 0]), null, "kigger væk");
  // en væg foran spærrer: fra nord ser man ikke sydvæggens vindue gennem huset, og gennem døren i indervæggen ser man ikke videre
  assert.equal(aabningISigte(m, [2000, 12000, 1500], [0, -1, 0]), null, "nordvæggen står foran"); assert.ok(aabningISigte(m, [2000, 5000, 1500], [0, -1, 0]), "inde fra rummet ses vinduet");
  // oppefra, hen over sydvæggen: uden tag ses nordvæggens inderside ikke (intet vindue dér), men døren i indervæggen kan ses hen over vestvæggen – med tag på spærrer taget
  const oppe = [-4000, 3000, 5000], ned = [9000 / 9.85, 0, -4000 / 9.85]; assert.equal(aabningISigte(m, oppe, ned)?.i, 4, "uden tag: hen over ydervæggen"); assert.equal(aabningISigte(m, oppe, ned, { tag: true }), null, "med tag: spærret");
  // døren i indervæggen ses inde fra stuen
  const d = aabningISigte(m, [2500, 3000, 1000], [1, 0, 0]); assert.deepEqual([d.i, d.o.type], [4, "door"]);
  assert.deepEqual(punktPaaVaeg(m, 0, [5000, -6000, 1500], [0, 1, 0]), [5000, 0]); assert.equal(punktPaaVaeg(m, 0, fra, [1, 0, 0]), null);
  // peg et andet sted på væggen, og flyt vinduet derhen
  const p = punktPaaVaeg(m, a.i, [6000, -6000, 1500], [0, 1, 0]); assert.equal(flytAabning(m, a.i, a.j, p).m.walls[0].openings[0].pos, 6000);
});

test("kort væg: står vinkelret ud fra den nærmeste væg, ind i rummet hvor den slippes", () => {
  const m = hus(), r = slip(m, "kortvaeg", [2510, 5200]); assert.ok(r.m, r.fejl); const w = r.m.walls[r.m.walls.length - 1];
  assert.deepEqual([w.x1, w.y1, w.x2, w.y2, w.type], [2500, 6000, 2500, 4500, "int"], "fra nordvæggen 1,5 m ned i rummet"); assert.match(r.tekst, /Kort væg på 1,5 m sat op/); assert.ok(validateModel(r.m).ok); assert.ok(mesh3d(r.m).vertices.length > 50);
  const v = kortVaeg(m, [600, 3000]).m.walls.pop(); assert.deepEqual([v.x1, v.y1, v.x2, v.y2], [0, 3000, 1500, 3000], "fra vestvæggen mod øst");
  // i det 3 m brede rum mellem to vægge: den korte væg når ikke over i den anden væg
  const s = kortVaeg(m, [5300, 1500]); assert.ok(s.m); const q = s.m.walls.pop(); assert.equal(q.x1, 5000); assert.ok(q.x2 > 5000 && q.x2 <= 6500);
  assert.match(kortVaeg({ ...m, walls: m.walls.slice(0, 4) }, [4000, 3000]).fejl, /højst 2,5 m/); assert.match(kortVaeg(m, [200, 5800]).fejl, /hjørne/); assert.match(kortVaeg(m, [2000, 300]).fejl, /dør eller et vindue/);
  assert.equal(navnAf("kortvaeg"), "Kort væg"); assert.ok(dropMenu().find((g) => g.navn === "Vægge").ting.length === 2);
});
test("pladsen langs væggen findes uden at ændre tegningen (til at vise, hvor døren lander, mens den trækkes)", () => {
  const m = hus(); assert.equal(pladsLangsVaeg(m, 0, 0, [5800, 0]), 5800); assert.equal(pladsLangsVaeg(m, 0, 0, [99999, 0]), 8000 - 600 - 120); assert.equal(pladsLangsVaeg(m, 3, 0, [0, 0]), null); assert.equal(m.walls[0].openings[0].pos, 2000);
});

test("afstande: fri plads i de fire retninger, målt til væggens flade og til andre møbler", () => {
  const m = hus(), A = Object.fromEntries(afstande(m, [2000, 2500, 3000, 3500]).map((x) => [x.side, x.mm]));
  assert.deepEqual(A, { n: 2500 - 150, s: 2500 - 150, e: 2000 - 54, w: 2000 - 150 });
  const n = slip(m, "sofabord", [4000, 3000]).m, e = afstande(n, [2000, 2500, 3000, 3500]).find((x) => x.side === "e"); assert.equal(e.mm, 4000 - CATALOG.sofabord.w / 2 - 3000); assert.equal(e.mod, "sofabord"); assert.deepEqual(e.a, [3000, 3000]);
  assert.equal(afstande(n, [2000, 2500, 3000, 3500], n.items[0].id).find((x) => x.side === "e").mod, "væg", "møblet selv tæller ikke");
});
test("forhåndsvisning viser det, der sker ved slip – uden at ændre tegningen", () => {
  const m = hus(), foer = JSON.stringify(m);
  for (const [type, pt] of [["sofa", [2500, 5600]], ["spisebord", [2500, 3000]], ["vindue", [6500, 5800]], ["doer", [5100, 1200]], ["skillevaeg", [2500, 3000]], ["kortvaeg", [2500, 5200]]]) { const f = forhaandsvis(m, type, pt), r = slip(m, type, pt); assert.ok(!f.fejl, type + ": " + f.fejl); assert.equal(f.hjoerner.length, 4); assert.ok(f.maal.length >= 1, type + " har mål"); assert.deepEqual(f.m.walls, r.m.walls, type);
    if (r.id) assert.deepEqual([f.x, f.y, f.rot], [r.m.items[0].x, r.m.items[0].y, r.m.items[0].rot], type); }
  assert.equal(JSON.stringify(m), foer); assert.match(forhaandsvis(m, "vindue", [2500, 3000]).fejl, /ydervæg/);
  const n = slip(m, "spisebord", [2500, 3000]).m; assert.equal(forhaandsvis(n, "sofabord", [2500, 3000]).status, "optaget"); assert.equal(forhaandsvis(n, "sofabord", [2500, 1500]).status, "ok");
  const id = n.items[0].id, fl = forhaandsvis(n, "spisebord", [2600, 3100], { id }); assert.equal(fl.status, "ok", "kolliderer ikke med sig selv"); assert.equal(fl.m.items.length, 1);
  // et møbel, der er gjort større, måles med sit rigtige mål
  const stor = { ...n, items: [{ ...n.items[0], type: "sofa", w: 3000, d: 1200 }] }, g = flyt(stor, id, [2500, 5400]).m.items[0]; assert.equal(g.y, 6000 - 150 - 20 - 600);
  const a = forhaandsvisAabning(m, 0, 0, [6000, 0]); assert.equal(a.o.pos, 6000); assert.deepEqual(a.maal.map((x) => x.mm), [5400, 1400]);
});
test("en indervæg flyttes sidelæns: vægge, der støder til, følger med, og rummenes nye areal vises", () => {
  const m = hus(); m.walls.push({ x1: 5000, y1: 3000, x2: 8000, y2: 3000, thickness: 108, type: "int", openings: [{ type: "door", width: 800, height: 2100, sill: 0, pos: 1800 }] }); m.labels = [{ x: 2500, y: 3000, text: "Stue" }, { x: 6500, y: 1500, text: "Bad" }, { x: 6500, y: 4500, text: "Værelse" }];
  const r = flytVaeg(m, 4, [4020, 1000]); assert.ok(r.m, r.fejl); assert.equal(r.d, -1000); assert.deepEqual([r.m.walls[4].x1, r.m.walls[4].x2], [4000, 4000]); assert.equal(r.m.walls[5].x1, 4000, "tværvæggen forlænges"); assert.equal(r.m.walls[5].openings[0].pos, 2800, "døren bliver, hvor den var"); assert.ok(validateModel(r.m).ok);
  const R = Object.fromEntries(r.rum.map((x) => [x.navn, x])); assert.ok(R.Stue.efter < R.Stue.foer - 5 && R.Bad.efter > R.Bad.foer + 2, JSON.stringify(r.rum)); assert.match(r.tekst, /100 cm/); assert.equal(m.walls[4].x1, 5000);
  assert.equal(flytVaeg(m, 4, [-9000, 0]).m.walls[4].x1, 900, "mindst 90 cm til den næste væg"); assert.equal(flytVaeg(m, 4, [5010, 0]).d, 0);
  assert.match(flytVaeg(m, 4, [6600, 0]).fejl, /dør eller et vindue/);
  const s = sletVaeg(m, 5); assert.equal(s.m.walls.length, 5); assert.match(s.tekst, /bærende/); assert.match(sletVaeg(m, 0).fejl, /ydervæg/);
});
test("sigtelinjen finder den væg, der ses først, oppefra, men ikke gennem taget", () => {
  const m = hus(), o = [2000, 3000, 6000], l = Math.hypot(3000, 4500), d = [3000 / l, 0, -4500 / l]; assert.equal(vaegISigte(m, o, d), 4); assert.equal(vaegISigte(m, o, d, { tag: true }), null); assert.equal(vaegISigte(m, [2000, -5000, 1500], [0, 1, 0]), 0, "ydervæggen står foran");
});
test("nøglen er ens, når kun møbler er ændret – så 3D ikke bygger huset om", () => {
  const m = hus(), a = slip(m, "sofa", [2500, 3000]).m; assert.equal(noegleUdenMoebler(m), noegleUdenMoebler(a)); assert.notEqual(noegleUdenMoebler(m), noegleUdenMoebler(slip(m, "vindue", [6500, 5800]).m)); assert.notEqual(noegleUdenMoebler(m), noegleUdenMoebler(slip(m, "trappe", [2500, 3000]).m));
});
