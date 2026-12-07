import test from "node:test";
import assert from "node:assert/strict";
import { demoHouse, bounds } from "../cad.js";
import { applyBuild, detailSectionSVG } from "../cad-build.js";
import { addExtension } from "../ejendom.js";
import { sheetSVG } from "../cad-plan.js";
import { axesOf, openingSchedule, roomStamps, distToSeg, minDistToBoundary, annexChecks, annexTop } from "../cad-annot.js";

const house = () => applyBuild(demoHouse(), {});

test("akser: nummererede lodrette og bogstav-vandrette modullinjer", () => {
  const A = axesOf(house());
  assert.ok(A.xs.length >= 2 && A.ys.length >= 2);
  assert.equal(A.xs[0].label, "1"); assert.equal(A.ys[0].label, "A");
  assert.ok(A.xs.every((a, i) => !i || a.v > A.xs[i - 1].v));
});

test("dør- og vinduesliste: ens størrelser deler kode, nye markeres", () => {
  const m = addExtension(house(), { side: "S", width: 4000, depth: 3500 }).model;
  const { tags, schedule } = openingSchedule(m);
  const n = m.walls.reduce((s, w) => s + (w.openings || []).length, 0);
  assert.equal(tags.length, n);
  assert.equal(schedule.reduce((s, r) => s + r.count, 0), n);
  assert.ok(schedule.some((r) => r.code.startsWith("V")) && schedule.some((r) => r.code.startsWith("D")));
  assert.ok(tags.some((t) => t.ny));
});

test("rumstempler og afstand til skel", () => {
  const st = roomStamps([{ name: "Stue", area: 20, lx: 0, ly: 0, bbox: { x0: 0, y0: 0, x1: 5000, y1: 4000 } }], { wallHeight: 2500 });
  assert.equal(st[0].nr, "01"); assert.equal(st[0].omkreds, 18); assert.equal(st[0].h, 2500);
  assert.equal(distToSeg([0, 5], [-10, 0], [10, 0]), 5);
  assert.equal(minDistToBoundary({ x0: 0, y0: 0, x1: 10, y1: 10 }, [[-5, -5], [20, -5], [20, 20], [-5, 20]]), 5);
  assert.equal(minDistToBoundary({ x0: 0, y0: 0, x1: 1, y1: 1 }, null), null);
});

test("regeltjek for tilbygning: procent, skel, højdegrænseplan og dagslys", () => {
  let m = addExtension(house(), { side: "S", width: 4000, depth: 3500, roof: "gable", pitch: 30 }).model;
  const b = bounds(m);
  m = { ...m, site: { grund: 700, byggeret: { bebygpct: 30 }, grundPts: [[b.minX - 1000, b.minY - 1000], [b.maxX + 6000, b.minY - 1000], [b.maxX + 6000, b.maxY + 6000], [b.minX - 1000, b.maxY + 6000]] } };
  const c = annexChecks(m, { baseArea: 100 });
  const by = Object.fromEntries(c.map((x) => [x.title, x]));
  assert.equal(by["Bebyggelsesprocent"].level, "ok");
  assert.equal(by["Afstand til skel"].level, "warn");
  assert.equal(by["Højdegrænseplan"].level, "bad");
  assert.ok(annexTop(m) > 2600);
  assert.ok(by["Dagslys"]);
  const big = annexChecks(m, { baseArea: 250 });
  assert.equal(big.find((x) => x.title === "Bebyggelsesprocent").level, "bad");
});

test("tilbygning: valgfrie vinduer, terrassedør og gennembrud", () => {
  const r = addExtension(house(), { side: "S", width: 5000, depth: 4000, windows: 3, gardenDoor: true, opening: 2000 });
  const ny = r.model.walls.filter((w) => w.phase === "ny");
  assert.equal(ny[1].openings.length, 3);
  assert.equal(ny[0].openings[0].type, "door");
  assert.ok(r.model.walls.some((w) => w.phase !== "ny" && (w.openings || []).some((o) => o.phase === "ny" && o.width === 2000)));
  assert.equal(r.model.annex.gardenDoor, true);
});

test("snit gennem tilbygningen og 1:20-detaljer", () => {
  const m = addExtension(house(), { side: "S", width: 4000, depth: 3500 }).model, b = bounds(m);
  const svg = detailSectionSVG(m, { axis: "x", frac: ((m.annex.x0 + m.annex.x1) / 2 - b.minX) / b.w, title: "Snit C-C" });
  assert.match(svg, /NY TILBYGNING/);
  const d1 = detailSectionSVG(m, { detail: 1 }), d2 = detailSectionSVG(m, { detail: 2 });
  assert.match(d1, /Detalje 1/); assert.match(d2, /Detalje 2/); assert.match(d1, /clipPath/);
  assert.doesNotMatch(detailSectionSVG(house(), {}), /NY TILBYGNING/);
});

test("tegningsark: rumstempler, akser, mærker og dør/vinduesliste", () => {
  const m = addExtension(house(), { side: "S" }).model;
  const svg = sheetSVG(m, { sections: [{}] });
  assert.match(svg, /Dør- og vinduesliste/); assert.match(svg, /Signatur/); assert.match(svg, />V1</); assert.match(svg, /RH 2,60/);
  assert.match(svg, /#d9483b/);
});
