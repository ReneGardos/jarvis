// Luftfoto: det rigtige hus – BBR's punkt og egen grund. Kør: node --test tests/aerialplot.test.js
import { test } from "node:test";
import assert from "node:assert/strict";
import { segmentHouse } from "../roof-segment.js";

const A = await import("../aerial.js").catch(() => null);

test("BBR's punkt for hovedhuset (ikke garagen) og test af egen grund", { skip: !A }, () => {
  const d = { bygninger: [{ anvendelse_kode: "910", bebygget_m2: 36, punkt: [5, 5] }, { anvendelse_kode: "120", bolig_m2: 120, bebygget_m2: 120, punkt: [-24, 13] }],
    matrikel: { omrids: [[-40, 0], [-5, 0], [-5, 30], [-40, 30]] } };
  assert.deepEqual(A.mainHousePoint(d), [-24, 13]);
  assert.equal(A.mainHousePoint({ bygninger: [{ anvendelse_kode: "120", bebygget_m2: 120 }] }), null);
  const sq = (x0, y0, w, h) => [[x0, y0], [x0 + w, y0], [x0 + w, y0 + h], [x0, y0 + h]];
  assert.equal(A.onOwnPlot(sq(-30, 8, 12, 10), d), true);                 // eget hus
  assert.equal(A.onOwnPlot(sq(0, 8, 12, 10), d), false);                  // naboens hus
  assert.equal(A.onOwnPlot(sq(0, 8, 12, 10), {}), true);                  // ukendt grund: afvis ikke
  assert.equal(A.pointInRing([-24, 13], sq(-30, 8, 12, 10)), true);
});

test("start på BBR-punktet finder eget hus – start på adressepunktet ved vejen kan ramme naboen", () => {
  // To ens huse på 12 × 10 m (120 m²); adressepunktet ligger tættest på naboens tag
  const S = 768, mpp = 80 / 768, d = new Uint8ClampedArray(S * S * 4);
  const roof = (X, Y) => (X > -30 && X < -18 && Y > -18 && Y < -8) || (X > 2 && X < 14 && Y > -18 && Y < -8);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const X = (x - S / 2) * mpp, Y = (S / 2 - y) * mpp, i = (y * S + x) * 4, c = roof(X, Y) ? [150, 60, 50] : [80, 120, 70];
    d[i] = c[0] + ((x * 7 + y * 13) % 9) - 4; d[i + 1] = c[1]; d[i + 2] = c[2]; d[i + 3] = 255;
  }
  const px = ([X, Y]) => [X / mpp + S / 2, S / 2 - Y / mpp];
  const cx = (r) => r.ringPx.reduce((s, p) => s + p[0], 0) / r.ringPx.length * mpp - 40;
  const fromAddr = segmentHouse(d, S, mpp, px([4, -6]), { bbrArea: 120, searchM: 16 });
  const fromBbr = segmentHouse(d, S, mpp, px([-24, -13]), { bbrArea: 120, searchM: 6 });
  assert.ok(fromAddr && cx(fromAddr) > 0, "adressepunktet fandt naboen (det er fejlen, vi retter)");
  assert.ok(fromBbr && cx(fromBbr) < -15 && Math.abs(fromBbr.area - 120) < 8, `BBR-punktet fandt eget hus: ${fromBbr?.area} m²`);
});
