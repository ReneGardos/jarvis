import test from "node:test";
import assert from "node:assert/strict";
import * as F from "../familier.js";
import * as S from "../komponent-stykliste.js";
const find = (s, n) => s.emner.find((q) => q.navn === n), del = (s, n) => s.dele.filter((q) => q.navn === n).reduce((a, q) => a + q.antal, 0);

test("alle familier og alle yderpunkter giver en stykliste med rigtige tal", () => {
  for (const [k, f] of Object.entries(F.FAM)) for (const i of [0, 1, 2]) for (const y of ["min", "max", "std"]) { const t = F.nyFam(k, { w: f.maal.w[i], d: f.maal.d[i], h: f.maal.h[i], p: Object.fromEntries(f.valg.map((v) => [v.k, v[y]])) }), s = S.styk(t), id = `${k} ${i} ${y}`;
    assert.ok(s.emner.length + s.dele.length, id); for (const q of s.emner) assert.ok(q.antal > 0 && q.l > 0 && q.b > 0 && q.t > 0, `${id} ${JSON.stringify(q)}`); for (const q of s.dele) assert.ok(q.antal > 0 && !/NaN|undefined|-\d/.test(q.maal), `${id} ${JSON.stringify(q)}`); }
});
test("reol 160 × 200 med to fag: målene kan samles uden overlap", () => {
  const s = S.styk(F.nyFam("reol", { w: 1600, d: 320, h: 2000, p: { fag: 2, hylder: 5, ryg: 1 } })), h = find(s, "Hylde"), v = find(s, "Skillevæg");
  assert.deepEqual([find(s, "Side").l, find(s, "Side").b], [2000, 320]); assert.equal(find(s, "Top og bund").l, 1564); assert.equal(v.l, 1964); assert.equal(h.antal, 10);
  assert.equal(2 * 18 + v.antal * 18 + 2 * h.l, 1600);   // side + hylde + skillevæg + hylde + side = hele bredden
  const s4 = S.styk(F.nyFam("reol", { w: 3200, h: 2400, p: { fag: 4, hylder: 1 } })); assert.equal(2 * 18 + 3 * 18 + 2 * find(s4, "Hylde, yderste fag").l + 2 * find(s4, "Hylde, midterste fag").l, 3200);
});
test("låger, skuffer, greb og hængsler tælles fra tegningen", () => {
  const s = S.styk(F.nyFam("skab", { w: 1200, h: 2100, p: { laager: 2, greb: 1 } })); assert.equal(find(s, "Låge").antal, 2); assert.equal(del(s, "Greb"), 2); assert.equal(del(s, "Hængsel"), 8);
  assert.equal(del(S.styk(F.nyFam("skab", { p: { laager: 2, greb: 0 } })), "Greb"), 0); assert.equal(del(S.styk(F.nyFam("skuffer", { p: { raekker: 3, kol: 2 } })), "Skuffeudtræk, sæt"), 6);
  const k = S.styk(F.nyFam("koekken", { w: 3000, p: { modul: 5, vask: 1, kog: 1, ovn: 1, overskabe: 1 } })); assert.equal(del(k, "Underskab"), 5); assert.equal(del(k, "Overskab"), 4); for (const n of ["Vask", "Kogeplade", "Ovn til indbygning", "Emhætte"]) assert.equal(del(k, n), 1, n);
});
test("hele huset: ens ting lægges sammen, også fra førstesalen", () => {
  const t = F.nyFam("reol"), m = { items: [{ ...t, id: "a" }, { ...t, id: "b", x: 500 }, { id: "s", type: "sofa" }], levels: [{}, { items: [{ ...t, id: "c" }] }] }, s = S.stykliste(m);
  assert.equal(s.typer.length, 1); assert.equal(s.typer[0].antal, 3); assert.equal(s.emner.find((q) => q.navn === "Side").antal, 6); assert.match(S.csv(m), /Reol;Side;6;2000;320;18;Eg|Reol;Side;6;2000;320;18;Hvid/);
  assert.deepEqual(S.stykliste({ items: [] }).typer, []);
});
test("opskæringen: intet overlapper, alt er på pladen, og alle emner er med", () => {
  const items = ["reol", "skab", "skuffer", "skydeskab", "bord"].flatMap((k, i) => [0, 1].map((j) => ({ ...F.nyFam(k, { p: { farve: i % 2 ? "hvid" : "eg" } }), id: k + j }))), E = S.stykliste({ items }).emner, O = S.opskaering(E); let n = 0;
  for (const g of O) { n += g.forStore.reduce((a, q) => a + q.antal, 0); assert.ok(g.udnyttet > 0 && g.udnyttet <= 100); for (const p of g.plader) { n += p.length; p.forEach((a, i) => { assert.ok(a.x >= 0 && a.y >= 0 && a.x + a.l <= 2440 && a.y + a.b <= 1220, JSON.stringify(a)); for (const b of p.slice(i + 1)) assert.ok(a.x + a.l + 4 <= b.x || b.x + b.l + 4 <= a.x || a.y + a.b + 4 <= b.y || b.y + b.b + 4 <= a.y, "overlap"); }); assert.ok(!/NaN|undefined/.test(S.pladeSVG(p, "x"))); } }
  assert.equal(n, E.filter((q) => q.t <= 22 && q.mat !== "Spejl").reduce((a, q) => a + q.antal, 0)); assert.ok(S.kantbaand(E) > 0);
  const lang = S.opskaering([{ navn: "Side", antal: 2, l: 2600, b: 300, t: 18, mat: "Eg" }])[0]; assert.equal(lang.plader.length, 0); assert.equal(lang.forStore.length, 1);
});
import { pris } from "../komponent-pris.js";
import { arbejdstegning, navnPaa } from "../komponent-tegning.js";
import { toBIM, fromIFC, parseSTEP } from "../bim.js";
test("pris: hele plader, egne priser slår igennem, og det ukendte gættes ikke", () => {
  const S0 = S.stykliste({ items: [{ ...F.nyFam("reol"), id: "a" }, { ...F.nyFam("ovn"), id: "b" }] }), p = pris(S0), pl = p.rows.find((q) => q.k.startsWith("plade|") && q.k.endsWith("|18")); assert.equal(pl.antal, S.opskaering(S0.emner).find((g) => g.t === 18).plader.length);
  assert.equal(p.total, p.rows.reduce((s, q) => s + (q.beloeb || 0), 0)); assert.ok(p.mangler.some((n) => /Brændeovn/.test(n))); const ovn = p.rows.find((q) => /Brændeovn/.test(q.post)); assert.equal(ovn.beloeb, null);
  const e = pris(S0, { [ovn.k]: 9000, [pl.k]: 0 }); assert.equal(e.total, p.total + 9000 - pl.beloeb); assert.ok(!e.mangler.some((n) => /Brændeovn/.test(n))); assert.match(S.csv({ items: [F.nyFam("reol")] }, p), /I alt;;;;\d+/);
});
test("store bagplader deles, så de kan skæres af en standardplade", () => {
  const s = S.styk(F.nyFam("reol", { w: 3200, h: 2400, p: { fag: 4 } })), b = s.emner.find((q) => q.navn.startsWith("Bagplade")); assert.equal(b.antal * b.b, 3164); assert.ok(b.b <= 1220); assert.equal(S.opskaering([b])[0].forStore.length, 0);
});
test("arbejdstegningen: alle familier i alle størrelser uden fejl, og numrene passer til skærelisten", () => {
  for (const [k, f] of Object.entries(F.FAM)) for (const i of [0, 1, 2]) { const t = F.nyFam(k, { w: f.maal.w[i], d: f.maal.d[i], h: f.maal.h[i] }), g = arbejdstegning(t); assert.ok(!/NaN|undefined|Infinity/.test(g), `${k} ${i}`); assert.ok(g.includes(`>${t.w}<`) && g.includes("Isometri"), `${k} ${i} mål`); }
  for (const k of ["reol", "skab", "skydeskab", "skuffer", "bord", "baenk", "hoejbed"]) { const t = F.nyFam(k), s = S.styk(t), fundet = new Set(F.dele(t).map((q) => navnPaa(t, q, s)).filter(Boolean)); for (const e of s.emner) if (!/ender|Skuffekasse/.test(e.navn)) assert.ok(fundet.has(e.navn), `${k}: ${e.navn} har intet på tegningen`); }
});
test("BIM: komponenter får alle dele, én fælles type, mål og materiale – og filen kan læses igen", () => {
  const w = (x1, y1, x2, y2) => ({ x1, y1, x2, y2, type: "ext", thickness: 300, openings: [] }), t = F.nyFam("reol", { w: 1600, p: { farve: "eg" } }), m = { units: "mm", wallHeight: 2500, walls: [w(0, 0, 8000, 0), w(8000, 0, 8000, 6000), w(8000, 6000, 0, 6000), w(0, 6000, 0, 0)], labels: [], roof: { type: "gable", pitch: 25 }, items: [{ ...t, id: "a", x: 2000, y: 5500 }, { ...t, id: "b", x: 6000, y: 500, rot: 180 }] };
  const f = toBIM(m), D = [...parseSTEP(f).values()], af = (n) => D.filter((e) => e.t === n); assert.equal(af("IFCFURNITURETYPE").length, 1); assert.equal(af("IFCMAPPEDITEM").length, 2); assert.equal(af("IFCRELDEFINESBYTYPE")[0].a[4].length, 2);
  const rep = parseSTEP(f).get(af("IFCREPRESENTATIONMAP")[0].a[1].r); assert.equal(rep.a[3].length, F.dele(t).length); assert.ok(af("IFCPROPERTYSINGLEVALUE").some((p) => p.a[0] === "Materiale" && p.a[2]?.v === "Eg")); assert.equal(fromIFC(f).m.items.length, 2);
  const ids = new Set([...f.matchAll(/^#(\d+)=/gm)].map((x) => x[1])); for (const x of f.replace(/'(?:[^']|'')*'/g, "").matchAll(/#(\d+)/g)) assert.ok(ids.has(x[1]), "ukendt reference #" + x[1]);
});

test("glaslåger: rammestykker og glas i stedet for en hel plade", () => {
  const s = S.styk(F.nyFam("skab", { w: 1200, p: { laager: 2, stil: 4 } })), l = find(s, "Ramme til glaslåge, lodret"), v = find(s, "Ramme til glaslåge, vandret"); assert.equal(find(s, "Låge"), undefined); assert.equal(l.antal, 4); assert.equal(l.l, 1996); assert.equal(v.l + 2 * l.b, 596); assert.equal(del(s, "Glas til låge, 4 mm"), 2); assert.equal(del(s, "Hængsel"), 8);
});
test("skuffekasser: kassen plus 2 × 13 mm udtræk fylder netop hullet mellem siderne", () => {
  const s = S.styk(F.nyFam("skuffer", { w: 1000, p: { kol: 1, raekker: 4 } })); assert.equal(find(s, "Skuffekasse, bund").b + 26, 1000 - 36); assert.equal(find(s, "Skuffekasse, for og bag").l + 24, find(s, "Skuffekasse, bund").b); assert.equal(find(s, "Skuffekasse, side").antal, 8);
});
