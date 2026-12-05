import { test } from "node:test";
import assert from "node:assert/strict";
import { dealCalc, compsFromText, num, SATSER } from "../bolig.js";
import { runControl } from "../chat-actions.js";

test("tal: danske og engelske decimaler og tusindtal", () => {
  assert.equal(num("2.450.000"), 2450000);
  assert.equal(num("4,5"), 4.5);
  assert.equal(num("4.5"), 4.5);
  assert.equal(num("1,05"), 1.05);
  assert.equal(num("2.450.000 kr"), 2450000);
  assert.equal(num(""), 0);
});

test("købscase: tinglysning, salgspris og fortjeneste regnes rigtigt", () => {
  const d = dealCalc({ koebspris: 2000000, boligareal: 120, m2pris: 21000, tilbyg_m2: 30, tilbyg_pris_m2: 25000, renovering: 100000,
    maaneder: 12, rente_pct: 4, udbetaling_pct: 20, ejerudgift_md: 3000, raadgivning: 15000, maegler: 60000, markedsfoering: 15000 });
  assert.equal(d.tingSkoede, 1850 + 12000);                     // 0,6 % af 2 mio.
  assert.equal(d.laan, 1600000);
  assert.equal(d.tingPant, 1825 + 20000);                       // 1,25 % af 1,6 mio.
  assert.equal(d.byggeri, 30 * 25000 + 100000);
  assert.equal(d.salgspris, 150 * 21000);
  assert.equal(d.kapital, Math.round((2000000 + 425000) * 0.04));
  const total = 2000000 + d.koebOmk + d.byggeri + d.kapital + 36000 + 75000;
  assert.equal(d.total, Math.round(total));
  assert.equal(d.fortjeneste, d.salgspris - d.total);
  assert.equal(d.vaerdiNu, 120 * 21000);
  assert.ok(d.rabat_pct > 20);                                  // købt langt under områdets pris
  assert.equal(d.scenarier.length, 9);
  assert.equal(d.tilbygning.vaerdi, 30 * 21000);
  assert.equal(d.tilbygning.giver_mening, false);              // 25.000 kr/m² at bygge, 21.000 kr/m² værd
  assert.match(d.skat, /beskattes/);
  assert.ok(d.breakEvenM2 > 0);
});

test("købscase: dårlig case og manglende tal", () => {
  const d = dealCalc({ koebspris: 3000000, boligareal: 120, m2pris: 21000 });
  assert.equal(d.dom, "Dårlig case");
  assert.throws(() => dealCalc({ koebspris: 1 }), /Mangler/);
  assert.match(dealCalc({ koebspris: 1500000, boligareal: 120, m2pris: 21000, beboer: true }).skat, /skattefri/);
  assert.equal(SATSER.skoede_pct, 0.6);
});

test("naboernes salgspriser: median kr/m² og afvigere fjernes", () => {
  const r = compsFromText(`Hjallesevej 98 · 2.450.000 kr · 132 m² · solgt 03-2026
Hjallesevej 102, 2.100.000 kr., 118 m2
Hjallesevej 110 – 1.950.000 kr – 110 m²
Familiehandel 300.000 kr 140 m²
Ingen tal her`);
  assert.equal(r.antal, 3);
  assert.equal(r.median_kr_m2, Math.round(2100000 / 118));
  assert.equal(compsFromText("").antal, 0);
});

test("chatten regner en købscase uden server", async () => {
  const r = await runControl({ tool: "deal_calc", koebspris: 1800000, boligareal: 130, m2pris: 21000, renovering: 150000 }, { isConnected: () => false });
  assert.ok(r.ok);
  assert.match(r.text, /case/);
  assert.match(r.html, /Samlede udgifter/);
});
