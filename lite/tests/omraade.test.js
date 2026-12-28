import test from "node:test";
import assert from "node:assert/strict";
import * as O from "../omraade.js";
import * as R from "../omraade-rum.js";
import { detectRooms } from "../cad-plan.js";
import { validateModel } from "../cad.js";

const V = (x1, y1, x2, y2, openings = [], type = "ext", thickness = 300) => ({ x1, y1, x2, y2, type, thickness, openings }), doer = (pos, width = 1000) => ({ type: "door", pos, width, height: 2100, sill: 0 }), vin = (pos) => ({ type: "window", pos, width: 1200, height: 1200, sill: 900 });
const kasse = (w, d, n = [], s = [], navn = "") => ({ wallHeight: 2500, items: [], labels: navn ? [{ x: w / 2, y: d / 2, text: navn }] : [], walls: [V(0, 0, w, 0, s), V(w, 0, w, d), V(w, d, 0, d, n), V(0, d, 0, 0)] });
const hus = () => kasse(12000, 8000, [vin(3000), vin(7000)], [doer(6000)]);
const over = (a, b) => a.x0 < b.x1 - 45 && a.x1 > b.x0 + 45 && a.y0 < b.y1 - 45 && a.y1 > b.y0 + 45, tung = (t) => !/^(taeppe|pendel|gulvlampe)$/.test(t.type);

test("alle opstillinger kan bygges i et stort rum og i deres mindste mål: intet uden for feltet, intet oven i hinanden", () => {
  assert.ok(O.OPSTILLINGER.length >= 60); assert.ok(O.OPSTILLINGER.filter((o) => o.kat === "Køkken").length >= 10); assert.ok(O.OPSTILLINGER.filter((o) => o.kat === "Stue og salon").length >= 20); assert.ok(O.OPSTILLINGER.filter((o) => o.kat === "Skabe og reoler").length >= 8);
  for (const o of O.OPSTILLINGER) for (const [w, d] of [[Math.max(5000, o.min[0]), Math.max(5000, o.min[1])], [o.min[0], o.min[1]], [o.min[0] + 700, o.min[1] + 400]]) { const m = kasse(w + 300, d + 300), f = { x0: 150, y0: 150, x1: w + 150, y1: d + 150 }, r = O.udfyld(m, o.id, f); assert.ok(!r.fejl, `${o.id} ${w}×${d}: ${r.fejl}`); assert.equal(r.udeladt, 0, `${o.id} ${w}×${d}: noget kunne ikke være der`);
    const T = r.ting.filter(tung), K = T.map(O.kasser); K.flat().forEach((k) => assert.ok(k.x0 >= f.x0 - 31 && k.x1 <= f.x1 + 31 && k.y0 >= f.y0 - 31 && k.y1 <= f.y1 + 31, `${o.id} ${w}×${d} går uden for feltet`));
    K.forEach((a, i) => K.slice(i + 1).forEach((b, j) => assert.ok(!a.some((p) => b.some((q) => over(p, q))), `${o.id} ${w}×${d}: ${T[i].navn || T[i].type} står i ${T[i + 1 + j].navn || T[i + 1 + j].type}`))); }
});
test("køkkenet stiller sig op ad væggen, viger for døren, og skabe til loftet står ikke foran et vindue", () => {
  const m = kasse(5000, 4000, [doer(700)], []), f = O.heleRummet(m, [2500, 2000]), r = O.udfyld(m, "k-lige", f, { side: 0 });   // døren sidder i nordvæggen, 0,7 m fra østhjørnet
  assert.ok(!r.fejl && r.ids.length); for (let side = 0; side < r.sider; side++) for (const t of O.udfyld(m, "k-lige", f, { side }).ting) for (const k of O.kasser(t)) assert.ok(!over(k, { x0: 3800, x1: 4800, y0: 3000, y1: 4000 }), "intet foran døren");
  const v = kasse(5000, 4000, [vin(2500)], []); for (let side = 0; side < 4; side++) for (const t of O.udfyld(v, "c-vaeg", O.heleRummet(v, [2500, 2000]), { side }).ting) for (const k of O.kasser(t)) assert.ok(!(k.y1 > 3700 && k.x0 < 3050 && k.x1 > 1950), "intet højskab foran vinduet");
  assert.match(O.udfyld(m, "k-vinkel-oe", { x0: 150, y0: 150, x1: 1800, y1: 1800 }).fejl, /kræver mindst 3,7 × 3,3 m/);
});
test("feltet griber fat i væggene, holder sig i rummet, og det, der stod der, byttes ud", () => {
  const m = kasse(6000, 5000), f = O.tilpasFelt(m, [400, 2000], [4000, 4700]); assert.deepEqual([f.x0, f.y0, f.x1, f.y1], [150, 2000, 4000, 4850]);
  const a = O.udfyld(m, "k-lige", f, { gid: "a" }), b = O.udfyld(a.m, "k-vinkel", f, { gid: "b" }); assert.ok(b.fjernet >= 1); assert.ok(b.m.items.every((t) => t.omr === "b")); assert.equal(m.items.length, 0, "den gamle model røres ikke");
  assert.equal(O.udfyld(m, "k-lige", f, { udseende: "groen" }).ting[0].p.farve, "groen"); assert.equal(O.tilpasFelt(m, [20000, 0], [22000, 2000]).rum, null);
  // Et vinklet rum: feltet må gå på tværs af rummets bånd
  const L = { ...kasse(9000, 7000), walls: [V(0, 0, 9000, 0), V(9000, 0, 9000, 7000), V(9000, 7000, 4000, 7000), V(4000, 7000, 4000, 4000), V(4000, 4000, 0, 4000), V(0, 4000, 0, 0)] }, g = O.tilpasFelt(L, [4600, 1000], [8600, 6700]); assert.ok(g.y1 - g.y0 > 5500 && g.x1 === 8850, JSON.stringify(g));
});
test("et strøg rundt om et sted giver omkredsen, en streg giver diagonalen", () => {
  const rundt = Array.from({ length: 40 }, (_, i) => [2000 + 1500 * Math.cos((i / 39) * 6.1), 3000 + 1000 * Math.sin((i / 39) * 6.1)]), s = O.stroeg(rundt); assert.ok(s.rundt && Math.abs(s.x1 - s.x0 - 3000) < 30 && Math.abs(s.y1 - s.y0 - 2000) < 30);
  assert.deepEqual(O.stroeg([[0, 0], [1000, 900], [3000, 2000]]), { x0: 0, y0: 0, x1: 3000, y1: 2000, rundt: false });
});
test("cirka-felter bliver til et rigtigt hus: vægge på linje, dør til hvert rum, vindue, navn og møbler", () => {
  let m = hus(); const trin = [["sove", { x0: 300, y0: 4500, x1: 3900, y1: 7700 }], ["bad", { x0: 4300, y0: 5200, x1: 6400, y1: 7600 }], ["vaer", { x0: 250, y0: 400, x1: 3300, y1: 3700 }], ["stue", { x0: 7500, y0: 3300, x1: 11700, y1: 7800 }], ["koek", { x0: 7600, y0: 200, x1: 11600, y1: 3000 }]];
  for (const [id, f] of trin) { const r = R.lavRum(m, f, id); assert.ok(!r.fejl, id + ": " + r.fejl); assert.ok(r.ids.length, id + " er møbleret"); assert.ok(validateModel(r.m).ok); m = r.m; }
  const rum = detectRooms(m); assert.equal(rum.length, 4, "tre lukkede rum og det åbne: " + rum.map((r) => r.name + " " + r.area)); assert.deepEqual(m.labels.map((l) => l.text).sort(), ["Bad", "Køkken", "Soveværelse", "Stue", "Værelse"]);
  assert.ok(m.walls.some((w) => w.type === "int" && w.y1 === 8000 - 3500 && w.y2 === 4500)); const inde = m.walls.filter((w) => w.type === "int"); inde.forEach((a, i) => inde.slice(i + 1).forEach((b) => assert.ok(!(a.x1 === a.x2 && b.x1 === b.x2 && Math.abs(a.x1 - b.x1) < 400 && Math.min(Math.max(a.y1, a.y2), Math.max(b.y1, b.y2)) - Math.max(Math.min(a.y1, a.y2), Math.min(b.y1, b.y2)) > 300), "ingen dobbelte vægge")));
  // Hvert lukket rum har netop én indvendig dør, og den fører ikke ind i et andet soveværelse eller bad
  assert.equal(inde.flatMap((w) => w.openings).filter((o) => o.type === "door").length, 3); const ved = (x, y) => rum.find((r) => (r.rects || [r.bbox]).some((q) => x > q.x0 && x < q.x1 && y > q.y0 && y < q.y1))?.name || "åben";
  for (const w of inde) { const L = Math.hypot(w.x2 - w.x1, w.y2 - w.y1); for (const o of w.openings) { const x = w.x1 + ((w.x2 - w.x1) / L) * o.pos, y = w.y1 + ((w.y2 - w.y1) / L) * o.pos, l = w.x1 === w.x2, S = [ved(x + (l ? 250 : 0), y + (l ? 0 : 250)), ved(x - (l ? 250 : 0), y - (l ? 0 : 250))]; assert.ok(S.some((n) => !/sove|bad|værelse/i.test(n)), "dør mellem " + S); } }
  assert.ok(m.walls[3].openings.some((o) => o.type === "window"), "værelset fik et vindue i vestvæggen");
});
test("rum på en tom tegning, tilbygning, for lille felt vokser, og Jarvis gætter det, huset mangler", () => {
  const n = R.lavRum({ wallHeight: 2500, walls: [], items: [], labels: [] }, { x0: 0, y0: 0, x1: 5200, y1: 4100 }, "stue"); assert.equal(n.vaegge, 4); assert.ok(n.m.walls.every((w) => w.type === "ext") && n.vindue);
  const t = R.lavRum(hus(), { x0: 12500, y0: 2100, x1: 16000, y1: 6300 }, "kontor"); assert.equal(t.vaegge, 3); assert.ok(t.ude && t.doer); assert.equal(detectRooms(t.m).length, 2);
  const s = R.retInd(hus(), { x0: 200, y0: 6500, x1: 1200, y1: 7700 }, "sove"); assert.ok(s.x1 - s.x0 >= 2700 && s.y1 - s.y0 >= 2700, "vokser til et rigtigt soveværelse");
  assert.equal(R.gaetRum(hus(), { x0: 0, y0: 0, x1: 5500, y1: 4500 }), "stue"); assert.equal(R.gaetRum(hus(), { x0: 0, y0: 0, x1: 2200, y1: 2400 }), "bad"); assert.equal(R.lavRum(R.lavRum(hus(), { x0: 300, y0: 4500, x1: 3300, y1: 7700 }, "vaer").m, { x0: 300, y0: 300, x1: 3300, y1: 3300 }, "vaer").navn, "Værelse 2");
});
test("med ord: opstilling, betræk og udseende", () => {
  assert.deepEqual(O.forstaa("U-sofa i petrol"), { id: "s-u", stof: 6 }); assert.deepEqual(O.forstaa("vinkelkøkken med ø i grøn"), { id: "k-vinkel-oe", udseende: "groen" }); assert.deepEqual(O.forstaa("sort skabsvæg"), { id: "c-vaeg", udseende: "sort" }); assert.equal(O.forstaa("noget pjat"), null);
  const m = kasse(6000, 5000), f = O.heleRummet(m, [3000, 2500]); assert.equal(O.udfyld(m, "s-laeder", f).ting.find((t) => t.fam === "loungesofa").p.stof, 12, "lædersalonen er i cognac læder"); assert.equal(O.udfyld(m, "s-laeder", f, { stof: 6 }).ting.find((t) => t.fam === "loungesofa").p.stof, 6, "medmindre man vælger et andet betræk");
});
test("alle opstillinger kan også spejles og vendes mod alle fire vægge", () => {
  const m = kasse(6100, 6100), f = O.heleRummet(m, [3000, 3000]); for (const o of O.OPSTILLINGER) for (const vend of [false, true]) for (let side = 0; side < 4; side++) { const r = O.udfyld(m, o.id, f, { vend, side }); assert.ok(!r.fejl && !r.udeladt, `${o.id} vend ${vend} side ${side}: ${r.fejl || r.udeladt}`); }
});
