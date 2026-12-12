import test from "node:test";
import assert from "node:assert/strict";
import { segmentHouse } from "../roof-segment.js";

// Syntetisk luftfoto: græs, vej, L-formet hus med to tagflader (drejet), et træ og et skur
function scene({ S = 400, mpp = 0.2, th = 20, L = true, wing = [2, 7, 4.5, 10] } = {}) {
  const d = new Uint8ClampedArray(S * S * 4), rnd = (i) => { const x = Math.sin(i * 12.9898) * 43758.5453; return x - Math.floor(x); };
  const c = Math.cos((th * Math.PI) / 180), s = Math.sin((th * Math.PI) / 180), cx = S / 2 + 10, cy = S / 2 - 15;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const o = (y * S + x) * 4, n = rnd(y * S + x) * 18 - 9;
    let col = [88 + n, 128 + n, 64 + n];                                     // græs
    if (y > S * 0.82 && y < S * 0.9) col = [128 + n, 130 + n, 132 + n];       // vej
    const u = ((x - cx) * c + (y - cy) * s) * mpp, v = (-(x - cx) * s + (y - cy) * c) * mpp; // meter i husets retning
    const inMain = Math.abs(u) <= 7 && Math.abs(v) <= 4.5, inWing = L && u >= wing[0] && u <= wing[1] && v >= wing[2] && v <= wing[3];
    if (inMain || inWing) col = (inWing ? u < 4.5 : v < 0) ? [150 + n, 72 + n, 55 + n] : [108 + n, 50 + n, 38 + n]; // to tagflader
    if (Math.hypot(x - (cx - 60), y - (cy - 40)) < 14) col = [50 + n, 92 + n, 40 + n];  // træ
    if (x > cx + 70 && x < cx + 85 && y > cy - 10 && y < cy + 12) col = [170 + n, 172 + n, 175 + n]; // skur
    d[o] = col[0]; d[o + 1] = col[1]; d[o + 2] = col[2]; d[o + 3] = 255;
  }
  return { d, S, mpp, seed: [cx - 5, cy + 30] };
}
const area = (p) => Math.abs(p.reduce((s, a, i) => { const b = p[(i + 1) % p.length]; return s + a[0] * b[1] - b[0] * a[1]; }, 0)) / 2;

test("L-formet hus findes ud fra pixels (begge tagflader, retvinklet)", () => {
  const { d, S, mpp, seed } = scene({ L: true });
  const r = segmentHouse(d, S, mpp, seed, { bbrArea: 153 });
  assert.ok(r, "fandt intet");
  const A = area(r.ringPx) * mpp * mpp;
  assert.ok(A > 130 && A < 180, `areal ${A}`);
  assert.ok(r.ringPx.length >= 6 && r.ringPx.length <= 10, `hjørner ${r.ringPx.length}`);
  assert.ok(Math.abs(((r.theta * 180) / Math.PI) % 90 - 20) < 4 || Math.abs(((r.theta * 180) / Math.PI) % 90 - 20) > 86, `retning ${(r.theta * 180) / Math.PI}`);
  assert.ok(r.conf > 0.5);
});

test("rektangulært hus og adressepunkt ved siden af huset", () => {
  const { d, S, mpp, seed } = scene({ L: false, th: -8 });
  const r = segmentHouse(d, S, mpp, [seed[0], seed[1] + 15], { bbrArea: 126 });
  const A = area(r.ringPx) * mpp * mpp;
  assert.ok(A > 110 && A < 145, `areal ${A}`);
  assert.equal(r.ringPx.length, 4);
});

test("lille fremspring bliver ikke rundet af til en perfekt firkant", () => {
  // hovedhus 14 × 9 m + en karnap på 3 × 1,5 m i det ene hjørne – rammen er 89 % fyldt
  const { d, S, mpp, seed } = scene({ L: true, wing: [4, 7, 4.5, 6] });
  const r = segmentHouse(d, S, mpp, seed, { bbrArea: 130 });
  assert.equal(r.ringPx.length, 6, `hjørner ${r.ringPx.length} – skal være et rent L (ikke firkant, ikke trappetrin)`);
  const A = area(r.ringPx) * mpp * mpp; assert.ok(A > 120 && A < 150, `areal ${A}`);
});
