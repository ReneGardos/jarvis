import test from "node:test";
import assert from "node:assert/strict";
import { komponentFraTekst as K, udfoerKomponent as U } from "../komponent-ord.js";
import { editWithAI } from "../cad-ops.js";
import { itemBox } from "../cad-items.js";
const V = (x1, y1, x2, y2, type = "ext", openings = []) => ({ x1, y1, x2, y2, type, thickness: type === "ext" ? 300 : 100, openings }), D = (pos, width, type, sill, height) => ({ pos, width, type, sill, height });
const hus = () => ({ wallHeight: 2500, walls: [V(0, 0, 9000, 0, "ext", [D(1500, 900, "door", 0, 2100), D(6500, 1800, "window", 900, 1200)]), V(9000, 0, 9000, 5000), V(9000, 5000, 0, 5000, "ext", [D(2000, 1200, "window", 900, 1200)]), V(0, 5000, 0, 0), V(3500, 0, 3500, 5000, "int", [D(2500, 800, "door", 0, 2100)])], items: [], labels: [{ x: 1700, y: 2500, text: "Entré" }, { x: 6000, y: 2500, text: "Stue" }], roof: { type: "gable" } });

test("sætningen fra René: skab på 120 cm med 3 låger i entréen", () => {
  const m = hus(), r = U("Sæt et skab på 120 cm med 3 låger ind i entréen", m); assert.ok(r?.changed, r?.tekst); const t = r.m.items[0]; assert.equal(t.fam, "skab"); assert.equal(t.w, 1200); assert.equal(t.p.laager, 3); assert.ok(t.x < 3500, "i entréen"); assert.equal(m.items.length, 0);
  const b = itemBox(t); assert.ok(b.x0 >= 148 && b.x1 <= 3452 && b.y0 >= 148 && b.y1 <= 4852, JSON.stringify(b)); const doer = { x0: 1050, x1: 1950, y0: 150, y1: 1050 }; assert.ok(!(b.x0 < doer.x1 && b.x1 > doer.x0 && b.y0 < doer.y1 && b.y1 > doer.y0), "ikke foran døren"); assert.match(r.tekst, /3 låger.*Entré/);
});
test("mål, valg og farver på dansk", () => {
  const m = hus(), x = (s) => K(s, m)?.x; assert.deepEqual([x("tilføj en reol 160 x 32 x 200 cm i stuen").w, x("tilføj en reol 160 x 32 x 200 cm i stuen").d, x("tilføj en reol 160 x 32 x 200 cm i stuen").h], [1600, 320, 2000]);
  const r = x("lav en reol i eg, 2,4 m lang og 210 cm høj med 6 hylder og 3 fag i stuen"); assert.equal(r.w, 2400); assert.equal(r.h, 2100); assert.equal(r.p.hylder, 6); assert.equal(r.p.fag, 3); assert.equal(r.p.farve, "eg");
  const k = x("sæt et køkken på 3 m uden overskabe med vask i stuen"); assert.equal(k.w, 3000); assert.equal(k.p.overskabe, 0); assert.equal(k.p.vask, 1); assert.equal(x("byg et skab til loftet i entréen").h, 2480); assert.equal(K("sæt to kommoder ind i stuen", m).antal, 2); assert.equal(x("stil en kommode med 5 skuffer i stuen").p.raekker, 5);
});
test("ret og fjern med ord", () => {
  let r = U("sæt et skab på 120 cm ind i entréen", hus()); r = U("gør skabet 80 cm bredt og sort", r.m); assert.equal(r.m.items[0].w, 800); assert.equal(r.m.items[0].p.farve, "sort"); r = U("giv skabet 7 hylder", r.m); assert.equal(r.m.items[0].p.hylder, 7); r = U("sæt et skab på 60 cm ind i stuen", r.m); r = U("alle skabe skal være i eg", r.m); assert.ok(r.m.items.every((t) => t.p.farve === "eg")); r = U("fjern skabet i entréen", r.m); assert.equal(r.m.items.length, 1); assert.ok(r.m.items[0].x > 3500);
  assert.match(U("gør skabet 9 meter bredt", r.m).tekst, /mellem/);
});
test("hel væg, bestemt væg, flere ad gangen, og ærligt nej når der ikke er plads", () => {
  const m = hus(); let r = U("sæt en reol på hele væggen i stuen på østvæggen", m); assert.ok(r.changed, r.tekst); assert.ok(r.m.items[0].w >= 4600 && r.m.items[0].rot === 270, JSON.stringify(r.m.items[0])); r = U("sæt tre skabe på 80 cm ind i stuen", m); assert.equal(r.m.items.length, 3); const B = r.m.items.map(itemBox); for (let i = 0; i < 3; i++) for (let j = i + 1; j < 3; j++) assert.ok(!(B[i].x0 < B[j].x1 - 10 && B[i].x1 > B[j].x0 + 10 && B[i].y0 < B[j].y1 - 10 && B[i].y1 > B[j].y0 + 10));
  assert.match(U("sæt et køkken på 6 m ind i entréen", m).tekst, /ikke plads/); assert.match(U("sæt et skab ind i kontoret", m).tekst, /Rummene er: /);
});
test("andre sætninger får lov at gå videre", async () => {
  const m = hus(); for (const s of ["sæt en sofa ind i stuen", "flyt væggen 50 cm mod øst", "klinker i badet", "gør stuen større", "skift ydervæggene til træskelet med 245 mm isolering", "indret huset i dansk design", "sæt et vindue i køkkenet", "hvad koster huset?", "depotet er et skur"]) assert.equal(U(s, m), null, s);
  const r = await editWithAI(() => { throw new Error("AI må ikke spørges"); }, m, "sæt en brændeovn ind i stuen"); assert.ok(r.changed, r.tekst); assert.equal(r.m.items[0].fam, "ovn");
});
test("chatten sender sætningen videre til Tegning, og et navn i et åbent rum forstås", async () => {
  const { looksLikeEdit } = await import("../cad-ops.js"), m = hus(); for (const s of ["sæt en reol på 80 cm ind i stuen", "tilføj en brændeovn i stuen", "sæt et skab med 3 låger ind i entréen"]) assert.ok(looksLikeEdit(s, m), s); assert.ok(!looksLikeEdit("hvad koster en brændeovn?", m));
  m.labels.push({ x: 7800, y: 4200, text: "Køkken" }); const r = U("tilføj et vinkelkøkken på 2,4 x 1,8 m i køkkenet", m); assert.ok(r.changed, r.tekst); assert.equal(r.m.items[0].fam, "vinkelkoekken");
});
test("frontstil, bordplade og bøjlestang med ord", () => {
  const p = (s) => K(s, hus())?.x?.p || {}; assert.equal(p("sæt et skab på 120 cm med rammelåger ind i stuen").stil, 1); assert.equal(p("sæt et skab med lameller ind i stuen").stil, 3); assert.equal(p("sæt et skab med glaslåger ind i stuen").stil, 4);
  const k = p("sæt en køkkenrække på 3 m i støvet grøn med shaker fronter og bordplade i lys sten"); assert.deepEqual([k.stil, k.top, k.farve], [1, 3, "groen"]); const e = p("sæt en hvid køkkenrække på 3 m med bordplade i eg"); assert.deepEqual([e.top, e.farve], [2, "hvid"]);
  assert.equal(p("sæt et skydeskab på 2,4 m uden bøjlestang i stuen").stang, 0); assert.equal(p("sæt et skrivebord med runde ben i stuen").benform, 1);
});
