import test from "node:test";
import assert from "node:assert/strict";
import { planVariants, pickBestPlan, scorePlan } from "../plan-variants.js";
import { flipModel, houseFromDossier } from "../ejendom.js";

const X = 520000, Y = 6220000;
// rektangulært hus 16 × 9 m; vejen (adressepunktet) ligger mod NORD, haven mod syd
const d = () => ({ adresse: { adresse: "Testvej 1", x: X + 8, y: Y + 20 }, bygninger: [{ anvendelse: "Fritliggende enfamiliehus", bebygget_m2: 144, bolig_m2: 135, etager: 1, opfoert: 1975, tag: "Tegl" }],
  fodaftryk: { hus: { ring: [[0, 0], [16, 0], [16, 9], [0, 9]].map(([u, v]) => [X + u, Y + v]), areal: 144 }, udhuse: [] } });

test("spejling bevarer vægge, åbninger og rum", () => {
  const m = houseFromDossier(d()).model, f = flipModel(m, { flipX: true, flipY: true });
  assert.equal(f.walls.length, m.walls.length);
  assert.equal(f.walls.reduce((q, w) => q + w.openings.length, 0), m.walls.reduce((q, w) => q + w.openings.length, 0));
  const xs = (mm) => mm.walls.flatMap((w) => [w.x1, w.x2]); assert.equal(Math.min(...xs(f)), Math.min(...xs(m))); assert.equal(Math.max(...xs(f)), Math.max(...xs(m)));
});

test("planforslag: flere forslag, bedste først – stuen mod syd/haven og indgangen mod vejen vinder", () => {
  const vs = planVariants(d());
  assert.ok(vs.length >= 2, "kun ét forslag"); assert.ok(vs[0].score >= vs.at(-1).score); assert.ok(vs[0].score - vs.at(-1).score >= 15, `forskel ${vs[0].score} / ${vs.at(-1).score}`);
  assert.match(vs[0].grunde.join(" "), /Stuen vender mod syd/); assert.match(vs.at(-1).grunde.join(" "), /lidt direkte sol|nogen sol|væk fra vejen/);
  const dd = d(), b = pickBestPlan(dd); assert.ok(dd.planValg.auto && b.score === vs[0].score);
  assert.equal(scorePlan(houseFromDossier(dd).model).score, vs[0].score);
  dd.planValg = { flipX: false, flipY: false, bruger: true }; assert.equal(pickBestPlan(dd), null);
});

test("plantype med indgang midt på langsiden: entré i soverumsbåndet med dør til gang og hoveddør mod vejen", async () => {
  const { programToModel } = await import("../plan.js");
  const m = programToModel({ rum: [{ navn: "Entré" }, { navn: "Køkken" }, { navn: "Stue" }, { navn: "Bad" }, { navn: "Soveværelse" }, { navn: "Værelse" }, { navn: "Værelse" }, { navn: "Bryggers" }, { navn: "Toilet" }], indgang: "midt" });
  const e = m.rooms.find((r) => r.type === "entre"); assert.equal(e.y, 0, "entréen ligger i nordbåndet");
  const front = m.walls[0].openings.find((o) => o.front); assert.ok(front && Math.abs(front.pos - (e.x + e.w / 2)) < 5, "hoveddør i entréens ydervæg");
  assert.ok(m.walls.some((w) => w.type === "int" && w.openings.some((o) => o.room === e.navn)), "dør fra entré til gang");
  const vs = planVariants(d()); assert.equal(vs[0].type, "Indgang midt på langsiden"); assert.ok(vs[0].score >= 90, String(vs[0].score));
  assert.match(vs[0].grunde.join(" "), /Indgangen vender mod vejen/);
});
