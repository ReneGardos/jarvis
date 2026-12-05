import test from "node:test";
import assert from "node:assert/strict";
import * as P from "../property.js";

test("byggeret: plan vinder over BR18, ellers 30 %", () => {
  const a = P.buildingRights({ grund: 900, boligareal: 140 });
  assert.equal(a.pct, 30); assert.equal(a.tilladt, 270); assert.equal(a.ledig, 130); assert.match(a.pctKilde, /BR18/);
  const b = P.buildingRights({ grund: 900, boligareal: 140, bebygpct: 25, kilde: "lokalplan" });
  assert.equal(b.tilladt, 225); assert.equal(b.pctKilde, "lokalplan");
  assert.equal(P.buildingRights({ grund: 900, boligareal: 140, zone: "sommerhusområde" }).pct, 15);
  assert.equal(P.buildingRights({}).ok, false);
});

test("tilbygning: pris, værdi og gevinst", () => {
  const e = P.extensionCase({ ledig: 130, kvmPris: 25000, kvm: 40, byggepris: 19000 });
  assert.equal(e.areal, 40); assert.equal(e.pris, 760000); assert.equal(e.vaerdi, 850000); assert.equal(e.gevinst, 90000); assert.equal(e.giverMening, true);
  assert.equal(P.extensionCase({ ledig: 130, kvmPris: 12000 }).giverMening, false);
  assert.equal(P.extensionCase({ ledig: 3 }).mulig, false);
});

test("købscases: billig, stor grund og lang liggetid scorer højst", () => {
  const stats = { median_kvm_pris: 20000 };
  const deals = P.rankDeals([
    { adresse: "Dyr", pris: 3000000, boligareal: 120, grundareal: 500, dage_til_salg: 10 },
    { adresse: "Case", pris: 1900000, boligareal: 130, grundareal: 1200, dage_til_salg: 240, prisfald_pct: -6, byggeaar: 1968, energimaerke: "E" },
    { adresse: "Middel", pris: 2300000, boligareal: 125, grundareal: 700, dage_til_salg: 100 },
  ], stats);
  assert.equal(deals[0].adresse, "Case");
  assert.ok(deals[0].why.some((w) => w.includes("under områdets")));
  assert.ok(!deals.some((d) => d.adresse === "Dyr"));
});

test("rapport bygges uden fejl, også med manglende data", () => {
  const html = P.reportHTML({ adresse: { adresse: "Skovvej 4, 8800 Viborg", postnr: "8800" }, bolig: { boligareal: 140, grundareal: 1000, handler: [{ pris: 2e6, dato: "2020-01-01" }] },
    plan: { planer: [{ type: "lokalplan", nr: "123", navn: "Skovvej", dokument: "https://dokument.plandata.dk/x.pdf", bebyggelsesprocent: 25 }], gaeldende: { bebyggelsesprocent: 25, bebyggelsesprocent_kilde: "lokalplan" }, zone: "byzone" },
    marked: { median_kvm_pris: 21000, antal: 30 }, handler: [], annoncer: [], kilder: { a: "Plandata.dk" }, fejl: {} });
  assert.ok(html.includes("Ledig byggeret") && html.includes("110 m²") && !html.includes("undefined") && !html.includes("NaN"));
  assert.ok(!P.reportHTML({}).includes("undefined"));
  assert.ok(P.marketHTML({ postnr: "8800", type: "villa", annoncer: [], marked: {} }).includes("8800"));
});
