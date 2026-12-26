import test from "node:test";
import assert from "node:assert/strict";
import { erSnak, findTegning, nytHus, omTegning, tegningDel, tegningOrdre } from "../gor-det.js";
import { voiceFind } from "../voice-nav.js";

const P = [{ id: "a", name: "Hus 140 m² · 25. dec.", updated: 3e12, model: { walls: [1] } }, { id: "b", name: "Carport 18 m² · 24. dec.", updated: 2e12, model: { walls: [1], meta: { objekt: { navn: "Carport" } } } },
  { id: "c", name: "Tingvejen 14N", updated: 1e12, model: { walls: [1], site: { adresse: "Tingvejen 14N, 8800 Viborg" } } }];
const f = (t, o = {}) => findTegning(t, { projects: P, currentId: "a", ...o });

test("find den sidste byggetegning – sagt på mange måder, fra alle sider", () => {
  for (const t of ["Find den sidste byggetegning, jeg har bedt dig om inde på det der lærred", "find min sidste byggetegning", "Kan du finde den seneste hustegning?", "vis den sidste tegning", "åbn byggetegningen",
    "hvor er min byggetegning", "hent den tegning jeg lige lavede", "jeg vil gerne se den nyeste plantegning", "Jarvis, find den sidste byggetegning jeg bad om"]) assert.equal(f(t)?.id, "a", t);
  assert.equal(f("find den sidste byggetegning", { side: "laerred" })?.id, "a");
  assert.equal(f("find den forrige tegning")?.id, "b"); assert.equal(f("åbn den første byggetegning")?.id, "c");
  assert.equal(f("åbn tegningen af carporten")?.id, "b"); assert.equal(f("åbn projektet tingvejen")?.id, "c");
  assert.deepEqual([f("vis huset på Tingvejen i 3D")?.id, f("vis huset på Tingvejen i 3D")?.pane], ["c", "3d"]);
  assert.match(f("find den sidste byggetegning").say, /^Her er Hus 140 m² · 25\. dec\.$/);
});
test("find: det, der IKKE er at finde en byggetegning", () => {
  for (const t of ["åbn tegning", "åbn tegninger", "tegn et nyt hus på 120 kvadratmeter", "tegn en raket", "flyt døren", "lav et hus", "åbn mail", "vis mine opgaver", "find kunden Hansen"]) assert.equal(f(t), null, t);
  assert.equal(f("vis den sidste tegning", { side: "bord" }), null);            // Bordets egen tegning
  assert.equal(f("vis den sidste byggetegning", { side: "bord" })?.id, "a");
  assert.match(f("find tegningen af garagen").say, /ingen tegning med “garagen”/);
  assert.match(findTegning("find min sidste byggetegning", {}).say, /ingen byggetegninger endnu/);
  assert.equal(findTegning("find min sidste byggetegning", { aaben: true }).id, null);
});
test("dele af Tegning ved navn", () => {
  for (const [t, d] of [["3D-tegning", "3d"], ["i 3 d", "3d"], ["facaderne", "facader"], ["snittet", "snit"], ["byggetegningerne", "sider"], ["arkitekttegninger", "sider"], ["ingeniørberegningerne", "ing"], ["statikken", "ing"],
    ["plantegningen", "plan"], ["taget", "tag"], ["installationerne", "inst"], ["byggeansøgningen", "ansoeg"], ["tag mig til mail", ""], ["vinduet", ""]]) assert.equal(tegningDel(t), d, t);
});
test("sagt i Tegning: ret, vis, fortryd, ja", () => {
  assert.deepEqual(tegningOrdre("Vis huset i 3D"), { pane: "3d" }); assert.deepEqual(tegningOrdre("gå ind under 3D-tegning"), { pane: "3d" }); assert.deepEqual(tegningOrdre("skift til facaderne"), { pane: "facader" });
  assert.deepEqual(tegningOrdre("Fortryd."), { undo: true }); assert.deepEqual(tegningOrdre("ja", { dialog: true }), { ja: true }); assert.equal(tegningOrdre("ja").besked, "ja");
  assert.deepEqual(tegningOrdre("Jeg vil gerne have, at du flytter døren i stuen 30 cm mod øst"), { besked: "flyt døren i stuen 30 cm mod øst", ny: false });
  for (const t of ["lav byggetegninger", "Lav arkitekttegninger af huset", "tegn huset fra alle sider", "lav bygge tegninger"]) assert.deepEqual(tegningOrdre(t), { pane: "sider" }, t);
  assert.equal(findTegning("find den sidste bygge tegning", { projects: [{ id: "a", name: "Hus", updated: 1, model: {} }] })?.id, "a");
  assert.equal(tegningOrdre("gør facaden mod syd 2 meter bredere").pane, undefined);
  assert.equal(tegningOrdre("tegn et nyt hus på 150 kvadratmeter").ny, true); assert.equal(tegningOrdre("Tegn et hus på 140 kvadratmeter med fire værelser").ny, true); assert.ok(nytHus("lav et sommerhus på 80 m2")); assert.ok(!nytHus("tegn en raket")); assert.equal(tegningOrdre("sæt et vindue mod syd", { harVaegge: false }).ny, true);
});
test("ordrer om huset fra andre sider – og almindelige spørgsmål", () => {
  for (const t of ["flyt døren i stuen 30 cm mod øst", "lav byggetegninger", "lav arkitekttegninger", "lav ingeniørberegninger på huset", "gør stuen en meter bredere", "sæt et vindue i køkkenet mod syd", "vis huset i 3D", "fjern væggen mellem køkken og stue"]) assert.ok(omTegning(t), t);
  for (const t of ["tegn en raket", "tegn et hus på 120 kvadratmeter", "åbn mail", "hvad er klokken", "lav en graf", "skriv et brev til udlejeren", "ring til Hansen"]) assert.ok(!omTegning(t), t);
  assert.ok(erSnak("Hvad er klokken?")); assert.ok(erSnak("hvordan bliver vejret i morgen")); assert.ok(!erSnak("hvor stor er stuen")); assert.ok(!erSnak("flyt døren"));
});
test("kast mig ind på en side", () => {
  const s = { settings: { cadModel: { walls: [1] } } }, v = (t) => { const r = voiceFind(t, s); return r ? r.view + (r.pane ? ":" + r.pane : "") : null; };
  for (const [t, w] of [["Kast mig ind på tegning", "tegning"], ["gå ind under 3D-tegning", "tegning:3d"], ["smid mig over i mail", "mail"], ["hop over til bordet", "bord"], ["vis facaderne", "tegning:facader"],
    ["åbn ingeniørberegningerne", "tegning:ing"], ["åbn 3d print", "print3d"], ["gå ind på styring", "computer"], ["jeg vil gerne ind på investering", "invest"], ["spring til lærredet", "laerred"],
    ["tag mig til fjernsynet", "skaerm"], ["send mig over til opgaverne", "tasks"], ["åbn vinduet", null], ["vis mig en lader", null]]) assert.equal(v(t), w, t);
  assert.equal(voiceFind("åbn ingeniørberegningerne", { settings: {} }).view, "lab");
});
