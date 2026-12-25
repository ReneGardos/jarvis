import { test } from "node:test";
import assert from "node:assert/strict";
import { addWatch, ago, chartSvg, da, dir, fxRates, marketStatus, moversOf, normHolding, pct, portfolioValue, rangeReturn, removeWatch, sparkPath, symbolsToFetch, syncDoc } from "../invest.js";

test("tal på dansk: store uden decimaler, små kurser med flere", () => {
  assert.equal(da(6012.4), "6.012"); assert.equal(da(182.456), "182,46"); assert.equal(da(0.12345), "0,1235"); assert.equal(da(null), "–");
  assert.equal(pct(1.5), "+1,50 %"); assert.equal(pct(-0.25), "-0,25 %"); assert.equal(pct(undefined), "–");
  assert.deepEqual([dir(2), dir(-2), dir(0), dir(undefined)], ["up", "down", "flat", "flat"]);
});

test("listen: ingen dubletter, ingen HTML, kan fjernes igen", () => {
  let l = addWatch(["novo"], "NVDA"); l = addWatch(l, "nvda"); l = addWatch(l, "<b>x"); l = addWatch(l, "  ");
  assert.deepEqual(l, ["novo", "NVDA"]);
  assert.deepEqual(removeWatch(l, "NOVO"), ["NVDA"]);
  assert.equal(Array.from({ length: 40 }, (_, i) => `S${i}`).reduce(addWatch, []).length, 25);
});

test("grafer: kurve, stor graf med høj/lav og afkast i perioden", () => {
  assert.match(sparkPath([1, 2, 3]), /^M0\.0,24\.0L40\.0,13\.0L80\.0,2\.0$/);
  assert.equal(sparkPath([1]), "");
  const pts = [[1766400000, 100], [1766403600, 104], [1766407200, 110]];
  const svg = chartSvg(pts, { prev: 98, range: "1d" });
  assert.match(svg, /class="iv-chart up"/); assert.match(svg, /class="prev"/); assert.match(svg, /aria-label="Kursgraf: fra 100,00 til 110,00/);
  assert.match(chartSvg([[1, 5], [2, 4]], {}), /iv-chart down/);
  assert.match(chartSvg([], {}), /Ingen kurser/);
  assert.equal(rangeReturn(pts), 10); assert.equal(rangeReturn([]), null);
});

const Q = [{ symbol: "NVDA", key: "nvda", navn: "NVIDIA", kurs: 150, valuta: "USD", aendring_pct: 5 }, { symbol: "novo", key: "novo-b.co", navn: "Novo", kurs: 400, valuta: "DKK", aendring_pct: -2 },
  { symbol: "btc", key: "bitcoin", navn: "BTC", kurs: 90000, valuta: "USD", aendring_pct: 0.5 }, { symbol: "DKK=X", key: "dkk=x", kurs: 7 }, { symbol: "SAP.DE", key: "sap.de", navn: "SAP", kurs: 200, valuta: "EUR" }];

test("beholdning: værdi, gevinst og dagens bevægelse i kroner", () => {
  const h = [normHolding({ sym: "nvda", antal: "10", kurs: "100" }), normHolding({ sym: "novo", antal: 5, kurs: 500 }), normHolding({ sym: "ukendt", antal: 1 }), normHolding({ sym: "SAP.DE", antal: 1, kurs: 100 })];
  const p = portfolioValue(h, Q);
  assert.equal(p.rows[0].vaerdi, 1500); assert.equal(p.rows[0].gevinst_pct, 50); assert.equal(p.rows[0].vaerdi_dkk, 10500);
  assert.equal(p.rows[1].gevinst, -500);
  assert.equal(p.total.vaerdi_dkk, 12500);                      // 10.500 + 2.000 – euro-papiret er ikke med (ingen eurokurs)
  assert.equal(p.total.gevinst_dkk, 12500 - (7000 + 2500));
  assert.ok(Math.abs(p.total.dag_dkk - (10500 - 10500 / 1.05 + (2000 - 2000 / 0.98))) < 0.01);
  assert.equal(p.rows[0].andel_pct, 84); assert.equal(p.total.stoerste_pct, 84);
  assert.deepEqual(p.mangler, ["ukendt", "SAP.DE (EUR)"]);
  assert.equal(fxRates(Q).USD, 7);
});

test("største bevægelser, hvad der hentes, og det serveren får", () => {
  assert.deepEqual(moversOf(Q, 2).map((q) => q.symbol), ["NVDA", "novo"]);
  assert.deepEqual(symbolsToFetch(["novo", "NVDA"], [{ sym: "nvda" }, { sym: "btc" }]), ["novo", "NVDA", "btc", "DKK=X", "EURDKK=X"]);
  assert.deepEqual(symbolsToFetch(["novo"], []), ["novo"]);
  const d = syncDoc({ trader: { watch: ["novo"] }, invest: { holdings: [{ id: "h1", sym: "btc", antal: 0.5, kurs: 50000, hemmelig: 1 }] } });
  assert.deepEqual(d, { id: "invest", watch: ["novo"], holdings: [{ id: "h1", sym: "btc", antal: 0.5, kurs: 50000, dato: "" }], graense_aktie: 3, graense_krypto: 6, maal: {}, maalIndskud: 0, opspar: {} });
});

test("børsernes åbningstid og 'for x min siden'", () => {
  const tirsdag1547 = new Date("2026-12-22T14:47:00Z");          // 15.47 i København, 9.47 i New York
  assert.deepEqual(marketStatus(tirsdag1547).map((m) => m.aaben), [true, true, true]);
  assert.deepEqual(marketStatus(new Date("2026-12-22T20:30:00Z")).map((m) => m.aaben), [false, true, true]);
  assert.deepEqual(marketStatus(new Date("2026-12-26T12:00:00Z")).map((m) => m.aaben), [false, false, true]);   // lørdag
  assert.equal(ago(1000, 1000e3 + 30e3), "lige nu"); assert.equal(ago(1000, 1000e3 + 600e3), "for 10 min siden"); assert.equal(ago(0), "");
});

test("største bevægelser: samme papir vises kun én gang, selv om det står både på listen og i markedsoverblikket", async () => {
  const { moversOf } = await import("../invest.js");
  const m = moversOf([{ symbol: "btc", key: "bitcoin", navn: "BTC", kurs: 97850, aendring_pct: -3.2 }, { symbol: "btc", key: "btc", navn: "Bitcoin", kurs: 97850, aendring_pct: -3.2 },
    { symbol: "NVDA", key: "nvda", kurs: 188.4, aendring_pct: 4.6 }, { symbol: "NVDA", key: "nvda", kurs: 188.5, aendring_pct: 4.7 }, { symbol: "X", key: "x", aendring_pct: 1 }, { symbol: "Y", key: "y", aendring_pct: 1 }]);
  assert.deepEqual(m.map((q) => q.navn || q.symbol), ["NVDA", "BTC", "X", "Y"]);
});

test("gevinst tæller kun papirer med købskurs, og beholdning + valuta hentes altid", () => {
  const q = [{ symbol: "A", kurs: 110, valuta: "DKK", aendring_pct: 0 }, { symbol: "B", kurs: 500, valuta: "DKK", aendring_pct: 0 }];
  const t = portfolioValue([{ sym: "A", antal: 1, kurs: 100 }, { sym: "B", antal: 1 }], q).total;
  assert.equal(t.vaerdi_dkk, 610); assert.equal(t.gevinst_dkk, 10); assert.equal(t.gevinst_pct, 10); assert.equal(t.uden_koebskurs, 1);
  assert.equal(portfolioValue([{ sym: "B", antal: 1 }], q).total.gevinst_dkk, null);
  const s = symbolsToFetch(Array.from({ length: 25 }, (_, i) => `W${i}`), Array.from({ length: 6 }, (_, i) => ({ sym: `H${i}` })));
  assert.equal(s.length, 30); assert.deepEqual(s.slice(-2), ["DKK=X", "EURDKK=X"]); for (let i = 0; i < 6; i++) assert.ok(s.includes(`H${i}`));
  assert.equal(s.filter((x) => x[0] === "W").length, 22);
});
