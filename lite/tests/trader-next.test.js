import test from "node:test";
import assert from "node:assert/strict";
import { scanNext, suggestAlerts } from "../trader.js";

const rows = [
  { navn: "Novo", key: "novo", setup: { type: "udbrud", stop: 600, maal: 800, top20: 650 } },
  { navn: "Apple", key: "aapl", setup: { type: "taet_paa", stop: 180, maal: 220, top20: 200 } },
  { navn: "Mærsk", key: "maersk", setup: { type: "ingen", stop: 10000, maal: 13000, top20: 12000 } },
];

test("efter en scanning: tidsmaskine, alarm og øvelseshandel for den bedste opsætning", () => {
  const n = scanNext(rows);
  assert.equal(n.length, 3);
  assert.match(n[0][1], /Simulér en handel i novo med stop 600/);
  assert.match(n[1][1], /kursalarm på novo under 600/);
  assert.deepEqual(scanNext([rows[2]]), [], "ingen opsætning → ingen forslag");
});

test("alarmforslag kun til papirer uden aktiv alarm", () => {
  const f = suggestAlerts(rows, [{ key: "novo" }]);
  assert.ok(f.every(([, ask]) => !/novo/.test(ask)));
  assert.match(f[0][1], /aapl over 200/);
  assert.equal(f.length, 4);
});
