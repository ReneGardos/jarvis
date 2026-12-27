import test from "node:test";
import assert from "node:assert/strict";
import * as C from "../tegning-chat.js";
import { demoHouse } from "../cad.js";
import { namedRooms } from "../cad-ops.js";

const hus = () => demoHouse();
const ydre = (m) => m.walls.findIndex((w) => w.type !== "int" && Math.hypot(w.x2 - w.x1, w.y2 - w.y1) > 6000);
const aabning = (m, type = "window") => { for (const [i, w] of m.walls.entries()) { const j = (w.openings || []).findIndex((o) => o.type === type); if (j >= 0) return [i, j]; } };

test("chat: høflige sætninger bliver til ordrer", () => {
  assert.equal(C.ordre("Kan du ikke lige flytte væggen 50 cm, tak?"), "flyt væggen 50 cm");
  assert.equal(C.ordre("Jarvis, vil du gerne sætte et vindue i stuen"), "sæt et vindue i stuen");
  assert.equal(C.ordre("Hvad koster huset?"), "Hvad koster huset");
});
test("chat: flere ændringer i én besked deles – og kun når det er flere", () => {
  assert.deepEqual(C.delOp("Flyt badets østvæg 50 cm og sæt et vindue i stuen mod syd"), ["Flyt badets østvæg 50 cm", "sæt et vindue i stuen mod syd"]);
  assert.deepEqual(C.delOp("- gør stuen større\n- mal badet hvidt\n2. skift til valmtag"), ["gør stuen større", "mal badet hvidt", "skift til valmtag"]);
  assert.deepEqual(C.delOp("Gør taget fladt. Fjern skorstenen"), ["Gør taget fladt", "Fjern skorstenen"]);
  assert.deepEqual(C.delOp("Fjern væggen mellem køkken og stue"), ["Fjern væggen mellem køkken og stue"]);
  assert.deepEqual(C.delOp("Lav et hus på 130 m2 med tre værelser og to bad"), ["Lav et hus på 130 m2 med tre værelser og to bad"]);
  assert.deepEqual(C.delOp("Gør vinduet 1.2 m bredt"), ["Gør vinduet 1.2 m bredt"]);
});
test("chat: spørgsmål og ordrer skelnes", () => {
  for (const t of ["Hvor stor er stuen?", "Er der nok lys i køkkenet?", "Kan jeg få plads til et bad", "hvad synes du om planen"]) assert.ok(C.erSpoergsmaal(t), t);
  for (const t of ["Kan du flytte væggen?", "Gør stuen større", "Vil du sætte en dør i gangen?", "50 cm bredere"]) assert.ok(!C.erSpoergsmaal(t), t);
});
test("chat: mål i ord og tal", () => {
  assert.equal(C.maalI("flyt den en halv meter"), 500); assert.equal(C.maalI("1,2 m"), 1200); assert.equal(C.maalI("50 cm"), 500); assert.equal(C.maalI("halvanden meter"), 1500); assert.equal(C.maalI("mod nord"), null);
});
test("chat: det valgte vindue rettes direkte, og kun det", () => {
  const m = hus(), v = { aabning: aabning(m) }, [i, j] = v.aabning, b = m.walls[i].openings[j].width, foer = JSON.stringify(m);
  const r = C.retValgt("gør den 20 cm bredere", m, v); assert.equal(r.fejl, undefined); assert.equal(r.m.walls[i].openings[j].width, b + 200); assert.equal(JSON.stringify(m), foer, "modellen må ikke ændres på stedet");
  assert.equal(C.retValgt("gør det 90 cm bredt", m, v).m.walls[i].openings[j].width, 900);
  assert.equal(C.retValgt("slet den", m, v).m.walls[i].openings.length, m.walls[i].openings.length - 1);
  assert.match(C.retValgt("gør den 40 meter bred", m, v).fejl, /lang/);
  assert.equal(C.retValgt("flyt sofaen 50 cm", m, v), null);
  assert.equal(C.retValgt("gør stuen større", m, null), null);
  for (const t of ["flyt den til 90 cm fra væggen mod øst", "hold den 80 cm fra hjørnet", "sæt den midt i væggen"]) assert.equal(C.retValgt(t, m, v), null, t);
});
test("chat: nævnes et andet rum, gælder sætningen ikke det valgte", () => {
  const m = hus(), v = { aabning: aabning(m) }, rum = namedRooms(m)[0].navn;
  assert.equal(C.retValgt(`gør ${rum} større`, m, v), null); assert.equal(C.medValg(`gør ${rum} større`, m, v), `gør ${rum} større`);
});
test("chat: sæt vindue og dør i den valgte væg – aldrig oven i et andet", () => {
  const m = hus(), i = ydre(m), r = C.retValgt("sæt et vindue i den her væg", m, { vaeg: i }); assert.ok(r.m, r.fejl);
  const O = r.m.walls[i].openings; assert.equal(O.length, (m.walls[i].openings || []).length + 1);
  for (let k = 1; k < O.length; k++) assert.ok(O[k].pos - O[k - 1].pos >= (O[k].width + O[k - 1].width) / 2 + 50);
  assert.deepEqual(r.valg.aabning[0], i);
  let n = m, sidst; for (let k = 0; k < 30; k++) { sidst = C.iVaeg(n, i, "vindue"); if (sidst.fejl) break; n = sidst.m; } assert.match(sidst.fejl, /ikke plads/);
  assert.match(C.iVaeg(m, m.walls.findIndex((w) => w.type === "int"), "vindue").fejl, /ydervæg/);
});
test("chat: den valgte væg beskrives med rummenes navne", () => {
  const m = hus(), int = m.walls.findIndex((w) => w.type === "int"); assert.match(C.beskrivValg(m, { vaeg: ydre(m) }).sted, /^ydervæggen i .+ mod (nord|syd|øst|vest)$/); assert.match(C.beskrivValg(m, { vaeg: int }).sted, /^væggen/);
  assert.equal(C.beskrivValg(m, { vaeg: 999 }), null); assert.equal(C.beskrivValg(m, { aabning: [0, 99] }), null); assert.equal(C.beskrivValg(m, null), null);
  assert.match(C.medValg("mal den her væg grøn", m, { vaeg: int }), /^mal væggen .* grøn$/); assert.match(C.beskrivValg(m, { tag: true }).sted, /tag/);
});
test("chat: svarer selv på mål og antal", () => {
  const m = hus(), r = namedRooms(m)[0]; assert.match(C.svarSelv(`Hvor stort er ${r.navn}?`, m), /m²/); assert.match(C.svarSelv("Hvor mange vinduer er der?", m), /\d+ vinduer/); assert.equal(C.svarSelv("Hvad synes du?", m), null);
});
test("chat: AI-svar deles i tekst og forslag", () => {
  const s = C.laesSvar("Stuen er mørk.\nFORSLAG: sæt et vindue på 150 cm i stuen mod syd\n- **FORSLAG:** \"gør vinduet større i stuen\""); assert.equal(s.tekst, "Stuen er mørk."); assert.equal(s.forslag.length, 2); assert.equal(s.forslag[1], "gør vinduet større i stuen");
});
test("chat: samtalen gemmes pr. projekt og bliver ikke for stor", () => {
  const L = {}; globalThis.localStorage = { getItem: (k) => L[k] ?? null, setItem: (k, v) => { L[k] = v; } };
  try { C.gem("a", Array.from({ length: 90 }, (_, i) => ({ r: "u", t: "x" + i })), 1); assert.equal(C.hent("a").length, C.MAX); assert.equal(C.hent("a").at(-1).t, "x89"); assert.deepEqual(C.hent("b"), []);
    for (let i = 0; i < 20; i++) C.gem("p" + i, [{ r: "u", t: "t" }], 10 + i); assert.equal(Object.keys(JSON.parse(L[C.KEY])).length, C.PROJEKTER); assert.deepEqual(C.hent("a"), []); L[C.KEY] = "{ødelagt"; assert.deepEqual(C.hent("a"), []); } finally { delete globalThis.localStorage; }
});
