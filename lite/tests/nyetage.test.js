// Ny etage på et hus, der allerede er tegnet: trappens plads, planen ovenpå og at stueplanet bliver stående
import test from "node:test";
import assert from "node:assert/strict";
import { forskel, forstaa, husFraTekst, udfoer } from "../arkitekt-ord.js";
import { applyBuild } from "../cad-build.js";
import { CATALOG, itemBox } from "../cad-items.js";
import { applyOps, namedRooms } from "../cad-ops.js";
import { demoHouse, validateModel } from "../cad.js";
import { trapper } from "../foto-grund.js";
import { deckPlates, levelView, mergeLevel, stairDir, stairHoles } from "../levels.js";
import { friGang, krop, nyEtage, skiftEtager, trappesteder } from "../nyetage.js";

import { iSkabelon } from "../drej-hus.js";
/** Huset, som det vender i skabelonen – reglerne for trappen er målt i den retning. */
const skabelon = (m) => { let u; iSkabelon(m, (x) => ((u = x), { m: x })); return u; };
const hus = (t) => applyOps(husFraTekst(t).m, [{ op: "indret" }]).m, rum = (m, k) => namedRooms(levelView(m, k));
const HUSE = [["demo", applyBuild(demoHouse(), {})], ...["Tegn et hus på 80 m² med to værelser", "Tegn et hus på 110 m² med tre værelser", "Tegn et hus på 140 m² med fire værelser og garage", "Tegn et hus på 180 m² med fire værelser", "Tegn et hus på 12 x 10 meter med tre værelser"].map((t) => [t, hus(t)])];
const VALG = [{}, { vaer: 2 }, { vaer: 3, bad: 1 }, { vaer: 3, bad: 2 }, { vaer: 2, bad: 0, kontor: 1 }], ALLE = HUSE.flatMap(([t, m]) => VALG.map((o) => [`${t} ${JSON.stringify(o)}`, m, o, nyEtage(m, o)]));
const uden = (m) => JSON.stringify([m.walls, m.labels]);

test("alle huse får en 1. sal, og stueplanets vægge og rum er uændrede", () => {
  for (const [t, m, , r] of ALLE) { assert.ok(r.m, `${t}: ${r.fejl}`); assert.equal(uden(r.m), uden(m), t); assert.equal(r.m.floors, 2); for (const k of [0, 1]) assert.deepEqual(validateModel(levelView(r.m, k)).errors, [], t); }
});
test("de rum, man beder om, kommer – eller det siges, at der ikke er plads", () => {
  for (const [t, , o, r] of ALLE) { const N = rum(r.m, 1).map((q) => q.navn), v = N.filter((n) => /værelse/i.test(n)).length, kon = N.filter((n) => /kontor/i.test(n)).length; assert.ok(N.some((n) => /Gang/.test(n)), t); if (o.vaer) assert.ok(v === o.vaer || r.note.some((q) => /kun plads til/.test(q)), `${t}: ${N}`); if (o.kontor && !r.note.some((q) => /kun plads/.test(q))) assert.equal(kon, 1, t); assert.equal(N.filter((n) => /^Bad/.test(n)).length, o.bad ?? 1, `${t}: ${N}`); assert.doesNotMatch(N.join(), /Køkken|Entré|Garage/); }
});
test("rummene ovenpå er brugbare: størrelse, dør og vindue", () => {
  for (const [t, , , r] of ALLE) { const v = levelView(r.m, 1), O = v.walls.flatMap((w) => { const L = Math.hypot(w.x2 - w.x1, w.y2 - w.y1); return (w.openings || []).map((o) => ({ ...o, ude: w.type === "ext", x: w.x1 + ((w.x2 - w.x1) * o.pos) / L, y: w.y1 + ((w.y2 - w.y1) * o.pos) / L })); });
    for (const q of rum(r.m, 1)) { const b = q.bbox, ved = O.filter((o) => o.x > b.x0 - 400 && o.x < b.x1 + 400 && o.y > b.y0 - 400 && o.y < b.y1 + 400); assert.ok(ved.some((o) => o.type === "door"), `${t}: ingen dør til ${q.navn}`); if (/værelse|kontor|ophold/i.test(q.navn)) { assert.ok(q.area >= 6.3 && Math.min(b.x1 - b.x0, b.y1 - b.y0) >= 2050, `${t}: ${q.navn} ${q.area}`); assert.ok(ved.some((o) => o.ude && o.type === "window"), `${t}: intet vindue i ${q.navn}`); } } }
});
test("trappen står frit: ikke i vægge, døre, køkken eller bad, og man kan stadig gå gennem rummet", () => {
  for (const [t, m, , r] of ALLE) { const s = r.m.items.find((i) => i.type === "trappe"), b = itemBox(s); assert.equal(stairHoles(r.m, 1).length, 1); assert.equal(deckPlates(r.m)[0].holes.length, 1);
    for (const w of m.walls) { const h = w.thickness / 2 - 15; assert.ok(!(b.x0 < Math.max(w.x1, w.x2) + (w.x1 === w.x2 ? h : 0) && b.x1 > Math.min(w.x1, w.x2) - (w.x1 === w.x2 ? h : 0) && b.y0 < Math.max(w.y1, w.y2) + (w.y1 === w.y2 ? h : 0) && b.y1 > Math.min(w.y1, w.y2) - (w.y1 === w.y2 ? h : 0)), `${t}: trappen rammer en væg`); }
    for (const i of m.items || []) if (/køkken|bad|bryggers/i.test(CATALOG[i.type]?.kat || "")) assert.ok(r.m.items.some((q) => q.id === i.id), `${t}: ${i.type} er væk`);
    const M = skabelon(m), z = skabelon(r.m).items.find((i) => i.type === "trappe"), k = trappesteder(M, z.d).find((q) => Math.abs((q.s.x0 + q.s.x1) / 2 - z.x) < 2 && Math.abs((q.s.y0 + q.s.y1) / 2 - z.y) < 2 && q.rot === z.rot); assert.ok(k && friGang(M, k), t); }
});
test("trappen ender på gangen ovenpå, ikke i et værelse eller i en væg", () => {
  for (const [t, , , r] of ALLE) { const s = r.m.items.find((i) => i.type === "trappe"), [dx, dy] = stairDir(s), v = levelView(r.m, 1), x = s.x + dx * (s.d / 2 + 500), y = s.y + dy * (s.d / 2 + 500), R = rum(r.m, 1).find((q) => q.rects.some((b) => x > b.x0 && x < b.x1 && y > b.y0 && y < b.y1)); assert.equal(R?.navn, "Gang", `${t}: ender i ${R?.navn}`);
    const a = [s.x + dx * (s.d / 2 - 300), s.y + dy * (s.d / 2 - 300)]; for (const w of v.walls) { const lod = Math.abs(w.x1 - w.x2) < 2, k = lod ? w.x1 : w.y1, [p, q] = lod ? [a[0], x] : [a[1], y], l = lod ? y : x, lo = Math.min(lod ? w.y1 : w.x1, lod ? w.y2 : w.x2), hi = Math.max(lod ? w.y1 : w.x1, lod ? w.y2 : w.x2); if ((p - k) * (q - k) < 0 && l > lo && l < hi) assert.ok(w.openings.some((o) => { const c = lod ? w.y1 + Math.sign(w.y2 - w.y1) * o.pos : w.x1 + Math.sign(w.x2 - w.x1) * o.pos; return o.type === "door" && Math.abs(c - l) < 80; }), `${t}: væg for enden af trappen`); } }
});
test("ingen vinduer ovenpå ind over garagens tag, og garagen er lav", () => {
  const r = nyEtage(HUSE[3][1], { vaer: 3 }); assert.equal(r.m.roofParts.filter((q) => q.gar && q.tilbyg).length, 1); const ext = r.m.walls.filter((w) => w.type !== "int"); ext.forEach((w, i) => { if (w.gar === "ny") assert.deepEqual(r.m.levels[1].ext[i], []); });
});
test("for lille hus og hus med skrå væg: ærligt nej, og kopien kaldes en kopi", () => {
  const L = { units: "mm", wallHeight: 2600, walls: [[0, 0, 12000, 0], [12000, 0, 10000, 9000], [10000, 9000, 0, 9000], [0, 9000, 0, 0]].map(([x1, y1, x2, y2]) => ({ x1, y1, x2, y2, thickness: 300, type: "ext", openings: [] })), labels: [{ x: 3000, y: 3000, text: "Stue" }], roof: { type: "gable", pitch: 30 } };
  assert.equal(krop(L), null); assert.match(nyEtage(L).fejl, /rette hjørner/); const r = skiftEtager(L, 2); assert.match(r.tekst, /kopi af stueplanen uden trappe/); assert.match(r.tekst, /ingeniør/); assert.match(skiftEtager(HUSE[1][1], 3).tekst, /kan ikke lave planen til 2\. sal/);
  assert.match(nyEtage(hus("Tegn et sommerhus på 60 m² med to værelser")).fejl, /ikke et sted/);
});
test("fjern og hent 1. sal igen: samme plan, samme trappe, og taget som før", () => {
  const m = HUSE[3][1], a = applyOps(m, [{ op: "etager", antal: 2, vaer: 3 }]).m, b = applyOps(a, [{ op: "etager", antal: 1 }]).m, c = applyOps(b, [{ op: "etager", antal: 2 }]).m; assert.ok(!b.items.some((i) => i.type === "trappe")); assert.equal(b.roofParts, undefined); assert.deepEqual(c.levels, a.levels); assert.deepEqual(c.items.filter((i) => i.type === "trappe"), a.items.filter((i) => i.type === "trappe")); assert.deepEqual(c.roofParts, a.roofParts);
  assert.ok(a.levels[1].items.some((i) => /seng/.test(i.type)), "møbleret ovenpå, når stuen er møbleret"); const v = levelView(a, 1); assert.equal(v.nedefra.length, 1); assert.deepEqual(mergeLevel(a, 1, v).levels[1], a.levels[1]);
  const ny = applyOps(a, [{ op: "etager", antal: 2, vaer: 4, nyplan: true }]).m; assert.equal(rum(ny, 1).filter((r) => /værelse/i.test(r.navn)).length, 4); assert.equal(ny.items.filter((i) => i.type === "trappe").length, 1);
});
test("sætninger på dansk og engelsk uden AI", () => {
  const m = HUSE[2][1], f = (t) => forstaa(t, m)?.[0]; assert.deepEqual(f("Læg en etage ovenpå med tre værelser og et bad"), { op: "etager", antal: 2, vaer: 3, bad: 1 }); assert.deepEqual(f("Byg en 1. sal med to værelser og kontor"), { op: "etager", antal: 2, vaer: 2, kontor: 1 }); assert.deepEqual(f("add a second floor with three bedrooms and a bathroom"), { op: "etager", antal: 2, vaer: 3, bad: 1 }); assert.equal(f("gør huset til ét plan").antal, 1); assert.equal(f("gør huset til to etager").antal, 2); assert.equal(f("byg en etage mere uden bad").bad, 0); assert.notEqual(f("sæt et vindue i badet mod nord").op, "etager");
  const o = udfoer(m, forstaa("Læg en etage ovenpå med tre værelser og et bad", m)); assert.match(o.gjort[0], /Trappen står i/); assert.match(o.gjort[0], /byggetilladelse/); const d = forskel(m, o.m); assert.ok(d.stor); assert.ok(+d.linjer.find((l) => l.navn === "Rum").efter > +d.linjer.find((l) => l.navn === "Rum").foer);
});
test("en drejet trappe stiger samme vej, som pilen på tegningen viser", () => {
  for (const rot of [0, 90, 180, 270]) { const T = trapper({ wallHeight: 2600, floors: 2, items: [{ type: "trappe", x: 0, y: 0, w: 900, d: 3000, rot }] }, 0, 0).slice(0, 15), midt = (t) => [0, 1].map((i) => t.pts.reduce((s, p) => s + p[i], 0) / 8), [a, b] = [midt(T[0]), midt(T.at(-1))], [dx, dy] = stairDir({ rot }), r = (-rot * Math.PI) / 180; assert.ok((b[0] - a[0]) * dx + (b[1] - a[1]) * dy > 2500, String(rot));
    const pil = [0 * Math.cos(r) - -1 * Math.sin(r), 0 * Math.sin(r) + -1 * Math.cos(r)]; assert.ok(Math.abs(pil[0] - dx) < 1e-9 && Math.abs(-pil[1] - dy) < 1e-9, "pilen i SVG"); }   // SVG: rotate(-rot) af pilen op ad papiret
});
