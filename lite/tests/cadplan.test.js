import { test } from "node:test";
import assert from "node:assert/strict";
import { demoHouse } from "../cad.js";
import { applyBuild, detailSectionSVG } from "../cad-build.js";
import { detectRooms, dimChains, dimGeometry, outerBox, sectionLine, sheetSVG } from "../cad-plan.js";
import { normalizeProgram, programToModel } from "../plan.js";

const house = () => applyBuild(programToModel(normalizeProgram({ rum: [{ navn: "Entré" }, { navn: "Køkken-alrum", m2: 40 }, { navn: "Stue", m2: 28 }, { navn: "Soveværelse" }, { navn: "Værelse", antal: 2 }, { navn: "Bad" }] })), {});

test("rum findes ud fra væggene med navn og areal", () => {
  const m = house(), rooms = detectRooms(m);
  for (const n of ["Køkken-alrum", "Stue", "Soveværelse", "Bad", "Entré"]) assert.ok(rooms.some((r) => r.name === n), n);
  assert.ok(rooms.some((r) => r.name === "Gang"), "lang smal rest kaldes Gang");
  const ob = outerBox(m), net = rooms.reduce((s, r) => s + r.area, 0);
  assert.ok(net < (ob.w * ob.d) / 1e6 && net > (ob.w * ob.d) / 1e6 * 0.7, "nettoareal er rimeligt ift. bruttoarealet");
});

test("målkæder: åbninger, indervægge og samlet mål går op", () => {
  const m = house(), ch = dimChains(m), ob = outerBox(m);
  for (const side of ["S", "N", "W", "E"]) {
    const total = ch.find((c) => c.side === side && c.level === 3);
    assert.ok(total, side);
    assert.equal(total.pts[1] - total.pts[0], Math.round(side === "S" || side === "N" ? ob.w : ob.d));
    for (const c of ch.filter((x) => x.side === side)) assert.equal(c.pts[c.pts.length - 1] - c.pts[0], total.pts[1] - total.pts[0], `${side}${c.level} summer til ydermålet`);
  }
  assert.ok(ch.some((c) => c.level === 1 && c.pts.length > 4), "åbninger målsat");
  assert.ok(dimGeometry(m).texts.length > 10);
});

test("tegningsark i 1:100 og snitlinjer", () => {
  const m = house(), svg = sheetSVG(m, { sections: [{ axis: "x", frac: 0.5 }, { axis: "y", frac: 0.4 }] });
  assert.ok(/width="[\d.]+mm"/.test(svg) && svg.includes("Mål 1:100") && svg.includes("m²"));
  assert.ok(!/NaN|undefined/.test(svg));
  const [a, b] = sectionLine(m, { axis: "x", frac: 0.5 });
  assert.equal(a[0], b[0]); assert.ok(a[1] < b[1]);
});

test("snit på langs og koter", () => {
  const m = { ...house(), roof: { type: "gable", pitch: 35, overhang: 500 } };
  const across = detailSectionSVG(m), along = detailSectionSVG(m, { axis: m.walls && "y", frac: 0.35, title: "Snit B-B" });
  for (const svg of [across, along]) assert.ok(!/NaN|undefined/.test(svg) && svg.includes("Gulv") && svg.includes("Rumhøjde"));
  assert.ok(along.includes("Snit B-B") && (along.includes("skåret over") || along.includes("Kip")));
  const hip = detailSectionSVG(applyBuild({ ...demoHouse(), roof: { type: "hip", pitch: 30 } }, { roof: "varmtag" }), { axis: "y", frac: 0.5 });
  assert.ok(!/NaN|undefined/.test(hip));
});
