import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizeProgram, layoutProgram, programToModel, planSVG, planSummary, roomType } from "../plan.js";
import { validateModel, estimate, toDXF, toIFC } from "../cad.js";

const HUS = { navn: "Parcelhus", rum: [{ navn: "Entré" }, { navn: "Køkken-alrum", m2: 42 }, { navn: "Stue", m2: 28 }, { navn: "Bryggers" }, { navn: "Bad", m2: 8 }, { navn: "Soveværelse" }, { navn: "Værelse", antal: 2 }, { navn: "Toilet" }] };

test("rumtyper genkendes fra danske navne", () => {
  assert.equal(roomType("Køkken-alrum"), "alrum");
  assert.equal(roomType("Badeværelse"), "bad");
  assert.equal(roomType("Børneværelse"), "vaerelse");
  assert.equal(roomType("Soveværelse"), "sovevaerelse");
  assert.equal(roomType("Gæstetoilet"), "toilet");
  assert.equal(normalizeProgram({ rum: [{ navn: "Værelse", antal: 3 }] }).rum.length, 3);
  assert.throws(() => normalizeProgram({ rum: [] }), /tomt/);
});

test("rummene fylder huset uden huller eller overlap", () => {
  const lay = layoutProgram(normalizeProgram(HUS));
  const area = lay.rooms.reduce((s, r) => s + r.w * r.d, 0);
  assert.equal(area, lay.L * lay.D);
  for (const a of lay.rooms) for (const b of lay.rooms) if (a !== b) {
    const ox = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x), oy = Math.min(a.y + a.d, b.y + b.d) - Math.max(a.y, b.y);
    assert.ok(ox <= 0 || oy <= 0, `${a.navn} overlapper ${b.navn}`);
  }
  // servicerum er ikke smalle rør
  for (const r of lay.rooms.filter((x) => ["entre", "toilet", "bryggers"].includes(x.type))) assert.ok(r.w >= 2000 && r.d >= 1300, r.navn);
});

test("modellen er gyldig CAD: lukkede ydervægge, døre til alle rum, vinduer i beboelsesrum", () => {
  const m = programToModel(HUS);
  assert.ok(validateModel(m).ok, JSON.stringify(validateModel(m).errors));
  const ops = m.walls.flatMap((w) => w.openings);
  for (const r of m.rooms.filter((x) => x.type !== "gang")) assert.ok(ops.some((o) => o.type === "door" && o.room === r.navn), `ingen dør til ${r.navn}`);
  assert.equal(ops.filter((o) => o.front).length, 1);
  for (const r of m.rooms.filter((x) => ["vaerelse", "sovevaerelse", "stue", "alrum"].includes(x.type))) assert.ok(ops.some((o) => o.type === "window" && o.room === r.navn), `intet vindue i ${r.navn}`);
  // åbninger overlapper ikke på samme væg
  for (const w of m.walls) { const o = [...w.openings].sort((a, b) => a.pos - b.pos); for (let i = 1; i < o.length; i++) assert.ok(o[i].pos - o[i].width / 2 >= o[i - 1].pos + o[i - 1].width / 2, "overlappende åbninger"); }
  const s = planSummary(m);
  assert.ok(s.netto > 120 && s.netto < s.brutto);
  // eksport virker stadig
  assert.match(toDXF(m), /ENTITIES/); assert.match(toIFC(m), /IFCWALL/i); assert.ok(estimate(m).windows > 5);
});

test("ønsket bredde og dybde overholdes", () => {
  const m = programToModel({ ...HUS, bredde: 18, dybde: 11 });
  assert.equal(m.plan.L, 18000); assert.equal(m.plan.D, 11000);
});

test("SVG har rum, m², mål og nordpil", () => {
  const svg = planSVG(programToModel(HUS));
  assert.match(svg, /^<svg/); assert.match(svg, /Køkken-alrum/); assert.match(svg, /m²/); assert.match(svg, />N</);
  assert.ok((svg.match(/<polygon class="w"/g) || []).length > 20);
  assert.doesNotMatch(svg, /NaN|undefined/);
});

test("lille hus uden entré og hus med kun ét bånd", () => {
  for (const p of [{ rum: ["Stue", "Køkken", "Bad", "Soveværelse"] }, { rum: [{ navn: "Stue", m2: 20 }, { navn: "Køkken", m2: 10 }] }]) {
    const m = programToModel(p);
    assert.ok(validateModel(m).ok);
    assert.doesNotMatch(planSVG(m), /NaN|undefined/);
  }
});
