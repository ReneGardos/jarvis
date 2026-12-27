// De nye beregnere regner rigtigt (kendte facitter) og afviser manglende værdier.
import { test } from "node:test";
import assert from "node:assert/strict";
import { concrete, paint, flooring, paintAndFloor, deck, slope, heatLoss, vat, hourlyRate, loan, GRADDAGE } from "../calc.js";

test("maling og gulv genvej: 5×4 m = 20 m² + 10 % spild", () => {
  const r = paintAndFloor({ laengde_m: 5, bredde_m: 4 });
  assert.equal(r.areal_m2, 20);
  assert.equal(r.medSpild_m2, 22);
  assert.throws(() => paintAndFloor({ laengde_m: 5 }), /bredde/);
});

test("beton: plade 6×4×0,1 m = 2,4 m³ (+5 % spild), sække", () => {
  const r = concrete({ laengde_m: 6, bredde_m: 4, tykkelse_m: 0.1 });
  assert.equal(r.m3, 2.4); assert.equal(r.m3MedSpild, 2.52); assert.equal(r.saekke25kg, 202);
  assert.equal(concrete({ form: "punkt", laengde_m: 0.4, bredde_m: 0.4, tykkelse_m: 0.9, antal: 6 }).m3, 0.86);
  assert.throws(() => concrete({ laengde_m: 6, bredde_m: 4 }), /tykkelse/);
});
test("maling: rum 4×3×2,5 m med loft, 2 lag, 8 m²/l", () => {
  const r = paint({ laengde_m: 4, bredde_m: 3, hoejde_m: 2.5, loft: true });
  assert.equal(r.areal_m2, 47); assert.equal(r.liter, 12); assert.equal(r.spande, 2);
  assert.equal(paint({ areal_m2: 40, fradrag_m2: 8, lag: 1 }).liter, 4);
});
test("gulv: 5×4 m + 10 % spild, pakker á 2,2 m²", () => {
  const r = flooring({ laengde_m: 5, bredde_m: 4, pakke_m2: 2.2 });
  assert.equal(r.medSpild_m2, 22); assert.equal(r.pakker, 10);
});
test("terrasse: 5×3 m, 120 mm brædder + 5 mm fuge, strøer c/c 500", () => {
  const r = deck({ laengde_m: 5, bredde_m: 3 });
  assert.equal(r.raekker, 24); assert.equal(r.stroeer, 11); assert.equal(r.braedder_lm, 126); assert.equal(r.skruer, 528);
});
test("fald: 20 ‰ over 8 m = 160 mm; og omvendt", () => {
  assert.equal(slope({ laengde_m: 8, promille: 20 }).hoejdeforskel_mm, 160);
  assert.equal(slope({ laengde_m: 10, hoejdeforskel_mm: 100 }).promille, 10);
  assert.equal(slope({ laengde_m: 10, hoejdeforskel_mm: 100 }).procent, 1);
});
test("varmetab: Q = U·A·graddage·24/1000", () => {
  const r = heatLoss({ u_foer: 0.6, u_efter: 0.15, areal_m2: 100, pris_kwh: 1 });
  assert.equal(r.kwh_foer, Math.round(0.6 * 100 * GRADDAGE * 24 / 1000));
  assert.ok(Math.abs(r.sparet_kwh - (r.kwh_foer - r.kwh_efter)) <= 1);
  assert.equal(heatLoss({ u_foer: 0.3, areal_m2: 10 }).sparet_kwh, null);
});
test("moms 25 %", () => {
  assert.deepEqual(vat({ beloeb: 1000 }), { ekskl: 1000, moms: 250, inkl: 1250 });
  assert.deepEqual(vat({ beloeb: 1250, inkl: true }), { ekskl: 1000, moms: 250, inkl: 1250 });
});
test("timepris: kostpris og pris rundet op til 5 kr.", () => {
  const r = hourlyRate({ loen_t: 200, tillaeg_pct: 25, overhead_t: 0, fakturerbar_pct: 100, avance_pct: 20 });
  assert.equal(r.kostpris_t, 250); assert.equal(r.timepris, 315); assert.equal(r.inklMoms, 394);
});
test("lån: 1 mio. kr., 4 %, 30 år = 4.774 kr./md.; 0 % rente", () => {
  assert.equal(loan({ hovedstol: 1e6, rente_pct: 4, aar: 30 }).ydelse, 4774);
  assert.equal(loan({ hovedstol: 120000, rente_pct: 0, aar: 10 }).ydelse, 1000);
});
