import test from "node:test";
import assert from "node:assert/strict";
import { completeInterior, roomChecks } from "../interior.js";
import { houseFromDossier } from "../ejendom.js";

const X = 520000, Y = 6220000;
const dossier = (over = {}) => ({ adresse: { adresse: "Testvej 1", x: X + 5, y: Y - 3 }, bygninger: [{ anvendelse: "Fritliggende enfamiliehus", bebygget_m2: 162, bolig_m2: 150, etager: 1, opfoert: 1975, tag: "Tegl", varme: "Fjernvarme", ...over }],
  fodaftryk: { hus: { ring: [[0, 0], [14, 0], [14, 9], [6, 9], [6, 15], [0, 15]].map(([u, v]) => [X + u, Y + v]), areal: 162 }, udhuse: [] } });

test("huset bliver færdigt indeni: køkken, bad, senge, radiatorer, teknik, terrassedør og bagdør", () => {
  const { model: m, notes } = houseFromDossier(dossier());
  const typer = new Set(m.items.map((t) => t.type));
  for (const t of ["koekken", "seng2", "seng1", "toilet", "haandvask", "bruser", "sofa", "radiator", "teknik"]) assert.ok(typer.has(t), `mangler ${t}`);
  const ext = m.walls.filter((w) => w.type !== "int").flatMap((w) => w.openings);
  assert.ok(ext.some((o) => o.type === "door" && o.style === "skyde"), "terrassedøren er en dør");
  assert.ok(!ext.some((o) => o.type !== "door" && !(o.sill > 0) && o.height >= 1900), "ingen 'vinduer' fra gulv til loft");
  assert.ok(ext.filter((o) => o.type === "door").length >= 3, "hoveddør, terrassedør og bagdør");
  assert.ok(notes.some((n) => /Fjernvarmeunit/.test(n)));
  // alle soverum har vindue og redningsåbning
  for (const c of m.meta.rumtjek.filter((c) => /værelse|sove/i.test(c.navn))) assert.ok(c.vinduer >= 1 && c.redning, c.navn);
});

test("nyere hus får gulvvarme i stedet for radiatorer; rum uden vindue får et", () => {
  const ny = houseFromDossier(dossier({ opfoert: 2015 })).model;
  assert.ok(!ny.items.some((t) => t.type === "radiator"));
  // fjern alle vinduer og lad funktionen sætte dem ind igen i opholdsrum med ydervæg
  const m0 = houseFromDossier(dossier()).model; for (const w of m0.walls) if (w.type !== "int") w.openings = w.openings.filter((o) => o.type === "door");
  assert.ok(roomChecks(m0).some((c) => c.note === "mangler vindue"));
  const r = completeInterior(m0, { year: 1975, furnish: false });
  assert.ok(!r.checks.some((c) => c.note === "mangler vindue")); assert.match(r.notes.join(" "), /manglede vindue/);
});
