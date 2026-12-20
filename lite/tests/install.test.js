import test from "node:test";
import assert from "node:assert/strict";
import { elPlan, ventPlan, installSVG } from "../install.js";
import { houseFromDossier } from "../ejendom.js";

const X = 520000, Y = 6220000;
const hus = (year) => houseFromDossier({ adresse: { adresse: "Testvej 1", x: X + 5, y: Y - 3 }, bygninger: [{ anvendelse: "Fritliggende enfamiliehus", bebygget_m2: 162, bolig_m2: 150, etager: 1, opfoert: year, tag: "Tegl", varme: "Fjernvarme" }],
  fodaftryk: { hus: { ring: [[0, 0], [14, 0], [14, 9], [6, 9], [6, 15], [0, 15]].map(([u, v]) => [X + u, Y + v]), areal: 162 }, udhuse: [] } }).model;

test("el-plan: stik og lamper pr. rum, egne grupper til køkken og bryggers, tavle", () => {
  const m = hus(1975), el = elPlan(m);
  assert.ok(el.rum.length >= 8); assert.ok(el.total.stik >= 35 && el.total.stik < 90, String(el.total.stik));
  assert.ok(el.rum.find((r) => /^Køkken/.test(r.navn)).faste.some((f) => /400 V/.test(f)));
  assert.ok(el.grupper.some((g) => g.sikring === "3×16 A") && el.grupper.some((g) => /Vaskemaskine/.test(g.navn)));
  assert.ok(el.tavle && /Bryggers/.test(el.tavle.rum)); assert.equal(el.punkter.filter((p) => p.type === "stik").length, el.total.stik);
  assert.match(installSVG(m, el, ventPlan(m)), /EL<\/text>/);
});

test("ventilation: luftmængde efter areal og våde rum, anlæg efter byggeår", () => {
  const m = hus(1975), v = ventPlan(m, { year: 1975 });
  assert.ok(Math.abs(v.grund_ls - v.areal * 0.3) < 0.2); assert.ok(v.krav_ls >= v.grund_ls && v.krav_ls >= 45);
  assert.match(v.system, /Naturlig/); assert.match(ventPlan(m, { year: 1995 }).system, /udsugning/); assert.match(ventPlan(m, { year: 2018 }).system, /varmegenvinding/);
  const ud = v.punkter.filter((p) => p.type === "udsug"), ind = v.punkter.filter((p) => p.type === "indbl");
  assert.ok(ud.length >= 3 && ind.length >= 4);
  assert.ok(Math.abs(ud.reduce((q, p) => q + p.ls, 0) - v.krav_ls) <= 3 && Math.abs(ind.reduce((q, p) => q + p.ls, 0) - v.krav_ls) <= 4);
});
