import { test } from "node:test";
import assert from "node:assert/strict";
import { demoHouse, estimate } from "../cad.js";
import { applyBuild, takeoff } from "../cad-build.js";
import { detectRooms, facadeProSVG, sheetSVG } from "../cad-plan.js";
import * as IT from "../cad-items.js";
import { normalizeProgram, programToModel } from "../plan.js";

const house = () => applyBuild(programToModel(normalizeProgram({ rum: [{ navn: "Entré" }, { navn: "Køkken-alrum", m2: 40 }, { navn: "Stue", m2: 28 }, { navn: "Soveværelse" }, { navn: "Værelse", antal: 2 }, { navn: "Bad" }] })), {});

test("møbler: tilføj, flyt, drej, ret mål og slet", () => {
  let m = IT.addItem({ walls: [] }, "seng2", [1000, 2000]);
  const id = m.items[0].id;
  m = IT.moveItem(m, id, [1500, 2500]); assert.deepEqual([m.items[0].x, m.items[0].y], [1500, 2500]);
  m = IT.rotateItem(m, id); assert.equal(m.items[0].rot, 90);
  const b = IT.itemBox(m.items[0]); assert.equal(b.x1 - b.x0, 2000, "drejet: dybden ligger langs x");
  assert.equal(IT.hitItem(m, [1500, 2500]).id, id); assert.equal(IT.hitItem(m, [9000, 9000]), null);
  m = IT.updateItem(m, id, { w: 1600 }); assert.equal(m.items[0].w, 1600);
  assert.throws(() => IT.updateItem(m, id, { w: 20 }));
  assert.equal(IT.removeItem(m, id).items.length, 0);
  for (const type of Object.keys(IT.CATALOG)) assert.ok(IT.symbolSVG({ id: "x", type, x: 0, y: 0, w: IT.CATALOG[type].w, d: IT.CATALOG[type].d, rot: 0 }).startsWith("<g"), type);
});

test("automatisk møblering lægger møbler i de rigtige rum og kun én gang", () => {
  const m = house(), rooms = detectRooms(m), n = IT.autoFurnish(m, rooms);
  const inRoom = (name, type) => { const r = rooms.find((x) => x.name === name); return n.items.some((t) => t.type === type && t.x > r.bbox.x0 && t.x < r.bbox.x1 && t.y > r.bbox.y0 && t.y < r.bbox.y1); };
  assert.ok(inRoom("Soveværelse", "seng2")); assert.ok(inRoom("Køkken-alrum", "koekken")); assert.ok(inRoom("Bad", "toilet"));
  assert.equal(IT.autoFurnish(n, rooms).items.length, n.items.length, "allerede møblerede rum røres ikke");
  assert.ok(!/NaN|undefined/.test(sheetSVG(n)));
});

test("facader tegnes for alle sider og tagtyper", () => {
  for (const roof of [{ type: "gable", pitch: 35 }, { type: "hip", pitch: 30 }, { type: "flat" }, { type: "mono", pitch: 12 }]) {
    const m = { ...house(), roof };
    for (const sd of ["south", "north", "east", "west"]) { const svg = facadeProSVG(m, sd); assert.ok(svg.startsWith("<svg") && !/NaN|undefined/.test(svg), `${roof.type} ${sd}`); }
  }
});

test("materialeudtræk og pris følger konstruktionen", () => {
  const m = applyBuild(demoHouse(), {}), q = estimate(m), t = takeoff(m, q);
  const row = (k) => t.rows.find((r) => r.key === k);
  assert.ok(row("mursten").mængde > q.extWallArea * 72, "mursten ≈ 72/m² + spild");
  assert.ok(Number.isInteger(row("mursten").mængde));
  assert.ok(row("tagsten_stk") && row("spaer_stk"));
  assert.equal(t.total, t.rows.reduce((s, r) => s + r.beløb, 0));
  const tr = takeoff(applyBuild(demoHouse(), { ext: "traeskelet" }), q);
  assert.ok(!tr.rows.some((r) => r.key === "mursten") && tr.rows.some((r) => r.key === "traebeklaedning_m2"));
  assert.ok(takeoff({ ...m, prices: { mursten: 18 } }, q).total > t.total, "egne priser bruges");
});
