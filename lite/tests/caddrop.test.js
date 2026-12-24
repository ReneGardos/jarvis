import test from "node:test";
import assert from "node:assert/strict";
import { demoHouse, validateModel, mesh3d } from "../cad.js";
import { CATALOG } from "../cad-items.js";
import { dropMenu, slip, flyt, drej, slet, snapMoebel, naermesteVaeg, moebelVed, erAabning, navnAf, AABNINGER } from "../cad-drop.js";

// Et enkelt hus: 8 × 6 m med én indervæg ved x = 5000
const hus = () => ({ units: "mm", wallHeight: 2600, slab: true, roof: { type: "gable", pitch: 30, overhang: 400 }, labels: [], items: [], walls: [
  { x1: 0, y1: 0, x2: 8000, y2: 0, thickness: 300, type: "ext", openings: [{ type: "window", width: 1200, height: 1200, sill: 900, pos: 2000 }] }, { x1: 8000, y1: 0, x2: 8000, y2: 6000, thickness: 300, type: "ext", openings: [] },
  { x1: 8000, y1: 6000, x2: 0, y2: 6000, thickness: 300, type: "ext", openings: [] }, { x1: 0, y1: 6000, x2: 0, y2: 0, thickness: 300, type: "ext", openings: [] },
  { x1: 5000, y1: 0, x2: 5000, y2: 6000, thickness: 108, type: "int", openings: [{ type: "door", width: 900, height: 2100, sill: 0, pos: 3000 }] } ] });

test("menuen har alle møbler efter kategori – og døre og vinduer til sidst", () => {
  const M = dropMenu(), alle = M.flatMap((g) => g.ting); assert.ok(M.length >= 6 && M[M.length - 1].navn === "Døre og vinduer");
  assert.equal(alle.filter((t) => t.slags === "moebel").length, Object.keys(CATALOG).length, "hvert møbel i kataloget kan trækkes ind"); assert.equal(alle.filter((t) => t.slags === "aabning").length, Object.keys(AABNINGER).length);
  assert.ok(alle.every((t) => t.navn && t.w > 0 && t.d > 0)); assert.equal(new Set(alle.map((t) => t.type)).size, alle.length);
  assert.ok(erAabning("vindue") && !erAabning("sofa")); assert.equal(navnAf("sofa"), "Sofa"); assert.equal(navnAf("terrassedoer"), "Terrassedør");
});
test("et møbel sættes ind dér, hvor det slippes – midt i rummet bliver det stående", () => {
  const m = hus(), r = slip(m, "spisebord", [2510, 3020]); assert.ok(r.m && r.id && !r.fejl); assert.equal(m.items.length, 0, "tegningen ændres ikke på stedet");
  const t = r.m.items[0]; assert.deepEqual([t.type, t.x, t.y, t.rot], ["spisebord", 2500, 3000, 0]); assert.match(r.tekst, /Spisebord \(6\) sat ind\.$/); assert.ok(validateModel(r.m).ok);
  const s = slip(m, "sofa", [2500, 3000]); assert.deepEqual([s.m.items[0].x, s.m.items[0].y], [2500, 3000], "en sofa midt i rummet rykkes ikke hen til en væg");
});
test("slippes et møbel tæt på en væg, stiller det sig op ad den med ryggen til", () => {
  const m = hus(), d = CATALOG.sofa.d;
  const n = slip(m, "sofa", [2500, 5500]).m.items[0]; assert.equal(n.rot, 0); assert.equal(n.y, 6000 - 150 - 20 - d / 2); assert.equal(n.x, 2500);   // nordvæggen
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
  const f = flyt(m, id, [6500, 5600]); assert.ok(f.m); assert.equal(f.m.items[0].rot, 0); assert.ok(f.m.items[0].y > 4500 && f.m.items[0].x === 6500); assert.match(f.tekst, /Dobbeltseng flyttet op ad væggen/);
  const g = flyt(f.m, id, [2500, 3000]); assert.deepEqual([g.m.items[0].x, g.m.items[0].y], [2500, 3000]); assert.equal(g.m.items[0].rot, 0, "midt i rummet beholdes retningen");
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
