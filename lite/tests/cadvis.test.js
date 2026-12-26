import test from "node:test";
import assert from "node:assert/strict";
import { demoHouse } from "../cad.js";
import { detectRooms, facadeProSVG } from "../cad-plan.js";
import { skridt, fordeling, ring, kunHuset } from "../cad-vis.js";
const m = demoHouse(), rum = detectRooms(m);
test("næste skridt: det, der mangler, står først, og procenten passer", () => {
  const s = skridt(m, { rum, score: 38, fejl: 0 }); assert.equal(s.liste.length, 7); const i = s.liste.findIndex((x) => x.ok); assert.ok(s.liste.slice(i).every((x) => x.ok)); assert.equal(s.procent, Math.round((s.liste.filter((x) => x.ok).length / 7) * 100)); assert.ok(s.liste.every((x) => (x.til || x.klik) && x.tekst));
  const alt = skridt({ ...m, items: [1, 2, 3], design: { style: "funkis" }, site: { adresse: "Vejen 1, 7100 Vejle", kloak: {} } }, { rum: [{ name: "Stue", area: 20 }], score: 75 }); assert.equal(alt.procent, 100); assert.equal(alt.liste.find((x) => x.navn === "Adresse og grund").tekst, "Vejen 1");
});
test("et rum for sig spørger ikke om grund, facade og kloak", () => { const s = skridt({ walls: [], items: [] }, { rum: [], inde: true }); assert.deepEqual(s.liste.map((x) => x.navn).sort(), ["Møbler", "Rum med navne", "Tegningen er tjekket"]); });
test("rum uden rigtigt navn tælles", () => assert.match(skridt(m, { rum: [{ name: "Rum 1", area: 5 }, { name: "Stue", area: 9 }] }).liste.find((x) => x.navn === "Rum med navne").tekst, /1 rum mangler/));
test("m² fordeles på slags rum og går op", () => { const F = fordeling([{ name: "Stue", area: 30 }, { name: "Køkken", area: 10 }, { name: "Værelse 2", area: 12 }, { name: "Bad", area: 6 }, { name: "Gang", area: 2 }]); assert.deepEqual(F.map((x) => x.m2), [40, 12, 6, 2]); assert.ok(Math.abs(F.reduce((n, x) => n + x.andel, 0) - 1) < 1e-9); assert.deepEqual(fordeling([]), []); assert.equal((ring(F, "60", "m²").match(/stroke-dasharray/g) || []).length, 4); });
test("facaden beskæres til huset, og grundlinjen er med", () => { const v = kunHuset(facadeProSVG(m, "south")).match(/viewBox="([^"]+)"/)[1].split(" ").map(Number); assert.ok(v[0] < 0 && v[2] > 10000 && v[2] < 13000, v.join()); assert.ok(v[1] + v[3] > 200 && v[1] + v[3] < 400); });
