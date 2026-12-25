import test from "node:test";
import assert from "node:assert/strict";
import { demoHouse, validateModel, mesh3d } from "../cad.js";
import { CATALOG } from "../cad-items.js";
import { detectRooms } from "../cad-plan.js";
import { slip, plads, forhaandsvis, flyt, flytVaeg, boks, afstande } from "../cad-drop.js";
import * as Y from "../cad-dyn.js";

const hus = () => ({ units: "mm", wallHeight: 2600, slab: true, roof: { type: "gable", pitch: 30, overhang: 400 }, labels: [{ x: 2500, y: 3000, text: "Stue" }, { x: 6500, y: 3000, text: "Værelse" }], items: [], walls: [
  { x1: 0, y1: 0, x2: 8000, y2: 0, thickness: 300, type: "ext", openings: [{ type: "window", width: 1200, height: 1200, sill: 900, pos: 1500 }] }, { x1: 8000, y1: 0, x2: 8000, y2: 6000, thickness: 300, type: "ext", openings: [] },
  { x1: 8000, y1: 6000, x2: 0, y2: 6000, thickness: 300, type: "ext", openings: [] }, { x1: 0, y1: 6000, x2: 0, y2: 0, thickness: 300, type: "ext", openings: [] },
  { x1: 5000, y1: 0, x2: 5000, y2: 6000, thickness: 108, type: "int", openings: [{ type: "door", width: 900, height: 2100, sill: 0, pos: 3000 }] } ] });
const med = (type, pt, rot = 0, m = hus()) => { const r = slip(m, type, pt, { rot, snap: false }); return [r.m, r.id]; }, af = (m, id) => Object.fromEntries(afstande(m, boks(m.items.find((t) => t.id === id)), id).map((q) => [q.side, q.mm]));

test("hjælpelinjer: midt i rummet, på linje med et andet møbel og midt for vinduet", () => {
  const m = hus(), a = plads(m, "spisebord", [2600, 3070]); assert.deepEqual([a.x, a.y, a.note], [2548, 3000, "midt i rummet"]); assert.equal(a.linjer.length, 2);
  const [n] = med("sofabord", [1200, 4000]), b = plads(n, "sofabord", [3200, 4080]); assert.equal(b.y, 4000); assert.match(b.note, /sofabord/); assert.ok(b.linjer[0].a[1] === 4000 && b.linjer[0].a[0] < 1200 && b.linjer[0].b[0] > 3200);
  const v = plads(m, "plante", [1560, 1200]); assert.equal(v.x, 1500); assert.equal(v.note, "midt for vinduet");
  assert.equal(plads(m, "plante", [1800, 1200]).linjer, undefined, "langt fra alt griber intet");
  // ikke på linje med noget i rummet ved siden af
  const [q] = med("sofabord", [6500, 1700]); assert.equal(plads(q, "plante", [1000, 1760]).y, 1750);
  // op ad væggen glider den kun langs væggen
  const s = plads(m, "sofa", [2600, 5500]); assert.deepEqual([s.x, s.y, s.vedVaeg], [2548, 6000 - 150 - 20 - CATALOG.sofa.d / 2, true]);
});
test("forhåndsvisning, slip og flyt lander præcis samme sted, også med hjælpelinjer", () => {
  const m = demoHouse(); let k = 0; for (let x = 900; x < 9000; x += 730) for (const type of ["sofa", "spisebord", "plante", "seng1"]) { const pt = [x, 1500 + (k++ * 313) % 4000], f = forhaandsvis(m, type, pt), r = slip(m, type, pt); assert.ok(r.id); if (f.status !== "ok") continue; const t = r.m.items.at(-1); assert.deepEqual([t.x, t.y, t.rot], [f.x, f.y, f.rot]);
    const g = flyt(r.m, r.id, pt).m.items.at(-1); assert.deepEqual([g.x, g.y], [t.x, t.y], `${type}: flyt til samme punkt giver samme sted`); }
});
test("mål kan skrives, som man siger dem", () => { for (const [t, v] of [["243", 2430], ["2,4", 2400], ["2,4 m", 2400], ["900 mm", 900], ["120 cm", 1200], ["37,5", 375], [" 80 ", 800]]) assert.equal(Y.laesMaal(t), v, t); for (const t of ["", "abc", "-5", "1 2", null]) assert.equal(Y.laesMaal(t), null); });
test("stræk et møbel i hjørnet: det modsatte hjørne står fast, og kanten griber væggen", () => {
  for (const rot of [0, 90, 180, 270]) { const [m, id] = med("koekken", [2500, 3000], rot), a = (rot * Math.PI) / 180, u = [Math.cos(a), Math.sin(a)], f = [Math.sin(a), -Math.cos(a)], t = m.items[0], hj = [t.x + u[0] * (t.w / 2 + 400) + f[0] * t.d / 2, t.y + u[1] * (t.w / 2 + 400) + f[1] * t.d / 2];
    const r = Y.straekMoebel(m, id, 1, hj), n = r.m.items[0]; assert.deepEqual([n.w, n.d], [2800, 600], `rot ${rot}`); const bag = (q) => [q.x - u[0] * q.w / 2 - f[0] * q.d / 2, q.y - u[1] * q.w / 2 - f[1] * q.d / 2]; bag(n).forEach((v, i) => assert.ok(Math.abs(v - bag(t)[i]) <= 1, `rot ${rot}`)); assert.equal(m.items[0].w, 2400); }
  const [m, id] = med("koekken", [1400, 5530]), r = Y.straekMoebel(m, id, 1, [4900, 5230]); assert.equal(af(r.m, id).e ?? 0, 0, "slutter ved væggen"); assert.ok(Math.abs(r.m.items[0].x + r.m.items[0].w / 2 - (5000 - 54 - 20)) <= 1);
  assert.equal(Y.straekMoebel(m, id, 1, [-9000, 9000]).w, 100, "aldrig negativt");
  assert.ok(Y.straekMoebel(m, "x", 1, [0, 0]).fejl);
});
test("drej frit i trin på 15° – de rette vinkler griber fat, og kassen omkring følger med", () => {
  const [m, id] = med("sofabord", [2500, 3000]); assert.equal(Y.drejTil(m, id, 47).rot, 45); assert.equal(Y.drejTil(m, id, 82).rot, 90); assert.equal(Y.drejTil(m, id, -4).rot, 0); assert.equal(Y.drejTil(m, id, 356).rot, 0);
  const n = Y.drejTil(m, id, 45).m, b = boks(n.items[0]); assert.ok(Math.abs(b[2] - b[0] - (1200 + 600) * Math.SQRT1_2) < 2); assert.equal(Y.drej90(n, id).m.items[0].rot, 135); assert.deepEqual(boks(m.items[0]), [1900, 2700, 3100, 3300]);
  const [t, tid] = med("trappe", [2500, 3000]); assert.equal(Y.drejTil(t, tid, 40).rot, 0);
});
test("kopi: et magen til ved siden af – ikke gennem væggen og ikke oven i noget", () => {
  let [m, id] = med("reol", [2500, 3000]); const r = Y.kopier(m, id); assert.equal(r.m.items.length, 2); assert.equal(r.m.items[1].x, 2500 + 850); assert.notEqual(r.id, id);
  const v = Y.kopier(...med("reol", [4500, 3000])); assert.equal(v.m.items[1].x, 4500 - 850, "til venstre, når væggen er til højre"); const tre = Y.kopier(r.m, id); assert.equal(tre.m.items[2].x, 2500 - 850);
});
test("skriv en afstand: møblet flytter sig præcis dertil, eller der siges fra", () => {
  const [m, id] = med("spisebord", [2500, 3000]); for (const [s, v] of [["w", 500], ["e", 730], ["n", 1000], ["s", 0]]) { const r = Y.saetAfstand(m, id, s, v); assert.ok(r.m, r.fejl); assert.equal(af(r.m, id)[s] ?? 0, v, s); }
  assert.match(Y.saetAfstand(m, id, "w", 4000).fejl, /Højst/); assert.ok(Y.saetAfstand(m, id, "w", null).fejl);
});
test("døre og vinduer: træk i kanten, og skriv afstanden til hjørnet", () => {
  const m = hus(), r = Y.straekAabning(m, 0, 0, 1, [2690, 0]); assert.equal(r.bredde, 1800); assert.equal(r.m.walls[0].openings[0].pos, 1800); assert.ok(validateModel(r.m).ok);
  assert.equal(Y.straekAabning(m, 0, 0, -1, [-900, 0]).m.walls[0].openings[0].pos, (120 + 2100) / 2, "stopper før hjørnet"); assert.equal(Y.straekAabning(m, 0, 0, 1, [0, 0]).bredde, 400);
  const a = Y.saetAabningAfstand(m, 0, 0, -1, 1000); assert.equal(a.m.walls[0].openings[0].pos, 1600); assert.equal(Y.saetAabningAfstand(m, 0, 0, 1, 1000).m.walls[0].openings[0].pos, 8000 - 1600); assert.ok(Y.saetAabningAfstand(m, 0, 0, 1, 7900).fejl);
});
test("ydervæggen kan flyttes: huset bliver større, naboerne følger med, og det forbliver lukket", () => {
  const m = hus(), r = flytVaeg(m, 1, [9000, 0]); assert.ok(r.m, r.fejl); assert.equal(r.m.walls[0].x2, 9000); assert.equal(r.m.walls[2].x1, 9000); assert.equal(r.m.walls[0].openings[0].pos, 1500); assert.ok(r.rum.find((q) => q.navn === "Værelse").efter > r.rum.find((q) => q.navn === "Værelse").foer + 5); assert.ok(mesh3d(r.m).vertices.length > 50);
  const v = flytVaeg(m, 3, [-1000, 0]).m; assert.equal(v.walls[0].openings[0].pos, 2500, "vinduet bliver, hvor det sad");
});
test("fortsætter væggen på samme linje, lukkes der med et stykke væg – og det forsvinder igen", () => {
  const m = hus(); m.walls[2] = { ...m.walls[2], x2: 5000 }; m.walls.push({ x1: 5000, y1: 6000, x2: 0, y2: 6000, thickness: 300, type: "ext", openings: [] }); const foer = detectRooms(m, 100).length;
  const ud = flytVaeg(m, 2, [0, 7000]); assert.ok(ud.m, ud.fejl); assert.equal(detectRooms(ud.m, 100).length, foer); assert.equal(ud.m.walls.at(-1).type, "ext"); assert.ok(validateModel(ud.m).ok);
  const ind = flytVaeg(m, 2, [0, 5000]); assert.ok(ind.m, ind.fejl); assert.equal(detectRooms(ind.m, 100).length, foer);
  const hjem = flytVaeg(ud.m, ud.i, [0, 6000]); assert.ok(hjem.m, hjem.fejl); assert.equal(hjem.m.walls.length, m.walls.length, "det lille stykke er væk igen");
});
test("møbler op ad væggen følger med, og rumnavnet bliver på sin side", () => {
  let m = hus(); m = slip(m, "reol", [4700, 1500]).m; m = slip(m, "seng1", [6200, 4500], { rot: 90, snap: false }).m; m = slip(m, "plante", [1000, 1000]).m; const [a, b, c] = m.items; const r = flytVaeg(m, 4, [6000, 0]); assert.ok(r.m, r.fejl); const [a2, b2, c2] = r.m.items; assert.equal(a2.x, a.x + 1000); assert.ok(boks(b2)[0] >= 6054, "sengen skubbes foran"); assert.equal(c2.x, c.x); assert.equal(r.moebler, 2); assert.match(r.tekst, /2 møbler fulgte med/); assert.ok(b.x < b2.x);
  assert.ok(flytVaeg(m, 4, [2700, 0]).m.labels[0].x < 2700 - 54); assert.equal(m.labels[0].x, 2500);
});
test("rum: tryk på gulvet, og skriv det mål, rummet skal have", () => {
  const m = hus(), r = Y.rumVed(m, [2000, 2000]); assert.equal(r.navn, "Stue"); assert.equal(r.x.hi - r.x.lo, 5000 - 150 - 54); assert.equal(Y.rumVed(m, [-3000, 0]), null);
  const n = Y.saetRumMaal(m, [2000, 2000], "x", 4000); assert.ok(n.m, n.fejl); const q = Y.rumVed(n.m, [2000, 2000]); assert.equal(q.x.hi - q.x.lo, 4000); assert.equal(n.m.walls[1].x1, 8000, "indervæggen flyttes, ikke ydervæggen"); assert.match(n.tekst, /Stue er nu 400 cm bred/);
  const d = Y.saetRumMaal(m, [2000, 2000], "y", 6200); assert.ok(d.m, d.fejl); assert.match(d.tekst, /ydervæggen/); assert.ok(Y.saetRumMaal(m, [2000, 2000], "x", 100).fejl); assert.match(Y.saetRumMaal(m, [2000, 2000], "x", 7500).tekst, /ydervæggen/, "er der ikke plads til at flytte indervæggen, bliver huset større");
});
test("skriv afstanden fra en væg til den næste", () => { const m = hus(), v = Y.vaegVisning(m, 4); assert.deepEqual(v.maal.map((q) => q.side).sort(), ["e", "w"]); const r = Y.saetVaegAfstand(m, 4, "e", 3000); assert.equal(Y.vaegVisning(r.m, 4).maal.find((q) => q.side === "e").mm, 3000); assert.ok(Y.saetVaegAfstand(m, 4, "e", 200).fejl); });
test("glid: tegningen på vej fra før til efter", () => {
  const [m, id] = med("sofa", [2500, 3000]), n = Y.drejTil({ ...m, items: [{ ...m.items[0], x: 3500, rot: 345 }] }, id, 345).m; const h = Y.mellem(m, n, 0.5).items[0]; assert.equal(h.x, 3000); assert.ok(Math.abs(h.rot + 7.5) < 1e-6 || Math.abs(h.rot - 352.5) < 1e-6, "korteste vej rundt: " + h.rot);
  assert.equal(Y.mellem(m, m, 0.5), null); assert.equal(Y.mellem(m, { ...m, walls: m.walls.slice(1) }, 0.5), null);
});
