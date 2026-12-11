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

test("tegninger fra serverens agenter kommer med i projektlisten – én gang", async () => {
  const { importBuilt } = await import("../cad-projects.js");
  const m = { walls: [{ x1: 0, y1: 0, x2: 6000, y2: 0 }] };
  const built = [{ id: "srv-1", source: "server", request: "Carport 6 x 4 m med skur", model: m, createdAt: 5 },
    { id: "lok-1", request: "lokal", model: m }, { id: "srv-2", source: "server", request: "tom", model: {} }];
  const a = importBuilt([{ id: "p1", name: "Mit hus", model: m }], built, []);
  assert.equal(a.added, 1);
  assert.deepEqual(a.list.map((p) => p.id), ["srv-1", "p1"]);
  assert.equal(a.list[0].name, "Carport 6 x 4 m med skur"); assert.equal(a.list[0].fromServer, true);
  assert.deepEqual(a.seen, ["srv-1"]);
  const again = importBuilt(a.list, built, a.seen);
  assert.equal(again.added, 0);
  const deleted = importBuilt([{ id: "p1", name: "Mit hus", model: m }], built, a.seen);       // brugeren slettede den
  assert.equal(deleted.added, 0);
});
