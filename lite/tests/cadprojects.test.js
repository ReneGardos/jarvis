import { test } from "node:test";
import assert from "node:assert/strict";
import { upsertProject, removeProject, duplicateProject, projectName, thumbSVG } from "../cad-projects.js";
import { demoHouse } from "../cad.js";

test("projekter: gem, opdatér, kopi, slet og navn", () => {
  const m = demoHouse();
  let l = upsertProject([], "a", m, { now: 1 });
  l = upsertProject(l, "b", { ...m, site: { adresse: "Skovvej 4, 8800 Viborg" } }, { now: 2 });
  assert.equal(l[0].id, "b"); assert.equal(l[0].name, "Skovvej 4");
  l = upsertProject(l, "a", m, { now: 3 });
  assert.equal(l[0].id, "a"); assert.equal(l[0].created, 1); assert.equal(l.length, 2);
  l = duplicateProject(l, "a", 4); assert.equal(l.length, 3); assert.ok(l[0].name.endsWith("(kopi)")); assert.notEqual(l[0].id, "a");
  assert.equal(removeProject(l, "b").length, 2);
  assert.match(projectName(m), /Hus \d+ m²/);
  assert.ok(thumbSVG(m).includes("<line")); assert.ok(thumbSVG({ walls: [] }).includes("<rect"));
  let big = []; for (let i = 0; i < 50; i++) big = upsertProject(big, "x" + i, m, { now: i }); assert.equal(big.length, 40);
});
