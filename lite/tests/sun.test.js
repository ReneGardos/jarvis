import test from "node:test";
import assert from "node:assert/strict";
import { sunPosition, sunDir, dayOfYear, isDST, latLonOfUtm, compass } from "../sun.js";

test("solen i Ikast: sommer- og vintermiddag, solopgang og retning", () => {
  const lat = 56.14, lon = 9.16;
  const sommer = sunPosition({ n: dayOfYear(5, 21), hour: 13.6, lat, lon });
  assert.ok(sommer.alt > 56 && sommer.alt < 58.5, `sommer ${sommer.alt}`);           // 90 - 56,1 + 23,4 ≈ 57,3°
  assert.ok(Math.abs(sommer.az - 180) < 6, `syd ${sommer.az}`);
  const vinter = sunPosition({ n: dayOfYear(11, 21), hour: 12.4, lat, lon });
  assert.ok(vinter.alt > 9.5 && vinter.alt < 11.5, `vinter ${vinter.alt}`);          // 90 - 56,1 - 23,4 ≈ 10,4°
  assert.ok(sunPosition({ n: dayOfYear(11, 21), hour: 22, lat, lon }).alt < -20, "nat");
  const morgen = sunPosition({ n: dayOfYear(5, 21), hour: 7, lat, lon });
  assert.equal(compass(morgen.az), "Ø");
  assert.ok(isDST(2026, 6, 1) && !isDST(2026, 0, 1) && !isDST(2026, 9, 30));
  const { lat: la } = latLonOfUtm(510000, 6222000); assert.ok(la > 55.9 && la < 56.2);
});

test("solretning i modellen følger husets nordretning", () => {
  const [x, y, z] = sunDir(30, 180, [0, 1]); assert.ok(y < -0.8 && Math.abs(x) < 1e-9 && z > 0.49);   // syd = -y
  const [x2, y2] = sunDir(0, 90, [0, 1]); assert.ok(x2 > 0.99 && Math.abs(y2) < 1e-9);               // øst = +x
  const [x3, y3] = sunDir(0, 0, [1, 0]); assert.ok(x3 > 0.99 && Math.abs(y3) < 1e-9);                // huset drejet: nord = +x
});

test("soltimer: huset skygger mod nord, syd får sol hele dagen", async () => {
  const { rasterHeights, inShadow, sunHours, dayOfYear } = await import("../sun.js");
  // en klods 10 × 10 m, 5 m høj (to tagflader som trekanter + fire vægge)
  const B = (x, y, z) => [x, y, z], tris = [[B(0, 0, 5000), B(10000, 0, 5000), B(10000, 10000, 5000)], [B(0, 0, 5000), B(10000, 10000, 5000), B(0, 10000, 5000)], [B(0, 0, 0), B(10000, 0, 0), B(10000, 0, 5000)], [B(0, 10000, 0), B(10000, 10000, 0), B(10000, 10000, 5000)]];
  const hf = rasterHeights(tris, { x0: -20000, y0: -20000, x1: 30000, y1: 40000 }, 250);
  assert.ok(hf.max >= 4999);
  assert.ok(inShadow(hf, 5000, 13000, 0, [0, -0.85, 0.5]), "nord for huset ved middagssol mod syd");
  assert.ok(!inShadow(hf, 5000, -3000, 0, [0, -0.85, 0.5]), "syd for huset");
  const { hours, dayLength } = sunHours(hf, [[5000, -6000, 0], [5000, 13000, 0], [5000, 30000, 0]], { n: dayOfYear(11, 21), lat: 56.1, lon: 9.2 });
  assert.ok(Math.abs(hours[0] - dayLength) < 0.3, `syd ${hours[0]} af ${dayLength}`);
  assert.ok(hours[1] < 1, `lige nord for huset om vinteren: ${hours[1]}`);
  assert.ok(hours[2] > hours[1], "længere væk får mere sol");
  const sommer = sunHours(hf, [[5000, 13000, 0]], { n: dayOfYear(5, 21), lat: 56.1, lon: 9.2 });
  assert.ok(sommer.hours[0] > 5, `nordsiden om sommeren: ${sommer.hours[0]}`);
  // jordpunkter lidt under nul (terræn i 3D) må ikke skygges af tomme celler
  assert.ok(!inShadow(hf, 5000, -6000, -100, [0, -0.85, 0.18]), "tom celle skyggede");
});
