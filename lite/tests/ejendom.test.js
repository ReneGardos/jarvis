import { test } from "node:test";
import assert from "node:assert/strict";
import { houseFromDossier, insulationByYear, addExtension, removeExtension, annexModel, mainModel, buildGuide, requiresAction } from "../ejendom.js";
import { estimate, bounds } from "../cad.js";
import { takeoff } from "../cad-build.js";

const D = { adresse: { adresse: "Skovvej 4, 8800 Viborg" }, matrikel: { grundareal: 820 },
  bygninger: [{ bolig_m2: 142, bebygget_m2: 150, etager: 1, opfoert: 1972, tag: "Fibercement (asbest)", ydervaeg: "Mursten" }] };

test("hus fra BBR: areal, tag og isolering efter år", () => {
  const { model: m, notes } = houseFromDossier(D);
  const q = estimate(m);
  assert.ok(q.footprintArea > 110 && q.footprintArea < 200, `areal ${q.footprintArea}`);
  assert.equal(m.roof.type, "gable"); assert.equal(m.roof.pitch, 20);
  assert.equal(m.build.ext, "hulmur"); assert.equal(m.build.ins.ext, 75);
  assert.equal(m.site.grund, 820); assert.ok(notes[0].includes("BBR"));
  assert.equal(insulationByYear(1950).ext, 50); assert.equal(insulationByYear(2020).roof, 300);
});

test("tilbygning: tre nye vægge, dør i facaden, annex og fjern igen", () => {
  const { model: m0 } = houseFromDossier(D);
  for (const side of ["N", "S", "E", "W"]) {
    const { model: m } = addExtension(m0, { side, width: 4000, depth: 3500, roof: "flat" });
    const nyt = m.walls.filter((w) => w.phase === "ny");
    assert.equal(nyt.length, 3, side);
    assert.ok(m.walls.some((w) => w.phase !== "ny" && w.openings.some((o) => o.phase === "ny" && o.type === "door")), `dør ${side}`);
    const b0 = bounds(m0), b = bounds(m);
    assert.ok(Math.abs((b.w * b.d) - (b0.w * b0.d)) > 1e6, side);   // huset er vokset ud mod siden
    const a = annexModel(m); assert.equal(a.walls.length, 3); assert.equal(m.annex.width, 4000);
    assert.equal(mainModel(m).walls.length, m0.walls.length);
    const back = removeExtension(m);
    assert.equal(back.walls.length, m0.walls.length); assert.ok(!back.annex);
    assert.ok(!back.walls.some((w) => (w.openings || []).some((o) => o.phase === "ny")));
  }
});

test("opførelsesplan: faser, timer og pris", () => {
  const { model: m0 } = houseFromDossier(D);
  const { model: m } = addExtension(m0, { side: "S", width: 5000, depth: 4000, roof: "gable", pitch: 25 });
  const a = annexModel(m), t = takeoff(a, estimate(a)), g = buildGuide(t, { timepris: 500, mand: 2 });
  assert.equal(g.phases.length, 9);
  assert.ok(g.timer > 100 && g.dage > 5, `${g.timer} t`);
  assert.ok(g.total > t.total && g.inklMoms === Math.round(g.total * 1.25));
  assert.ok(g.phases.find((p) => p.key === "fundament").materialer.length >= 1);
});

test("kræver handling detektering", () => {
  assert.equal(requiresAction(null), false);
  assert.equal(requiresAction({ vurdering: [{ type: "info", tekst: "OK" }] }), false);
  assert.equal(requiresAction({ vurdering: [{ type: "advarsel", tekst: "Bemærk" }] }), true);
  assert.equal(requiresAction({ fejl: { bbr: "fejl" } }), true);
  assert.equal(requiresAction({ geo: { stoej_db: 60 } }), true);
  assert.equal(requiresAction({ geo: { forurening: [{ niveau: "V1" }] } }), true);
});
