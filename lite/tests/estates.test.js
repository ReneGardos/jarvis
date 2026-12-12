import { test } from "node:test";
import assert from "node:assert/strict";
import { state } from "../core.js";
import { runControl, controlHelpFor, describe } from "../chat-actions.js";
import { addItem, estateSummary, findEstate, guessCategory, nextDue, normalizeEstate, perYear, portfolio, num } from "../estates.js";

const T = "2026-12-07";
const base = () => {
  let e = normalizeEstate({ navn: "Vestergade 12", adresse: "Vestergade 12, 8800 Viborg", type: "udlejning", koebspris: 1800000, koebsdato: "2019-05-01", vaerdi: 2400000, vaerdi_dato: "2026-06-01", boligareal: 120 });
  e = addItem(e, "udgift", { kategori: "skat", beloeb: 14400, frekvens: "aar", dato: "2027-01-01" });
  e = addItem(e, "udgift", { navn: "Husforsikring Tryg", beloeb: 1500, frekvens: "kvartal", dato: "2026-10-01" });
  e = addItem(e, "udgift", { navn: "Renovation", beloeb: 3200, frekvens: "aar" });
  e = addItem(e, "udgift", { navn: "Vand", beloeb: 400, frekvens: "md" });
  e = addItem(e, "udgift", { navn: "Nyt tag", beloeb: 95000, frekvens: "engang" });
  e = addItem(e, "laan", { navn: "Totalkredit", restgaeld: 1200000, rente_pct: 4, ydelse: 6500, frekvens: "md" });
  e = addItem(e, "indtaegt", { navn: "Husleje", beloeb: 9500, frekvens: "md", lejer: "Hansen", til: "2027-02-01" });
  e = addItem(e, "opgave", { tekst: "Rens tagrender", forfald: "2026-11-15" });
  return e;
};

test("én ejendom: drift, lån, leje, cashflow, belåning, frister og advarsler", () => {
  const r = estateSummary(base(), T);
  assert.equal(r.driftAar, 14400 + 6000 + 3200 + 4800);
  assert.equal(r.drift.forsikring, 6000); assert.equal(r.drift.vand, 4800);       // kategorier gættes fra navnet
  assert.equal(r.engang, 95000);
  assert.equal(r.ydelseAar, 78000); assert.equal(r.renterAar, 48000); assert.equal(r.afdragAar, 30000);
  assert.equal(r.lejeAar, 114000);
  assert.equal(r.cashflowAar, 114000 - 28400 - 78000); assert.equal(r.cashflowMd, Math.round(7600 / 12));
  assert.equal(r.resultatAar, 114000 - 28400 - 48000);
  assert.equal(r.ltv, 50); assert.equal(r.friv, 1200000); assert.equal(r.stigning, 600000);
  assert.ok(r.frister.some((f) => f.tekst === "Husforsikring Tryg" && f.dato === "2027-01-01"));
  assert.ok(r.frister.some((f) => f.slags === "opgave" && f.forsinket));
  assert.ok(r.frister.some((f) => f.slags === "kontrakt"));
  assert.ok(r.advarsler.some((a) => /forsinkede/.test(a)));
  assert.ok(!r.advarsler.some((a) => /Mangler udgifter/.test(a)));
});

test("advarsler: manglende faste udgifter, høj belåning, negativt cashflow", () => {
  let e = normalizeEstate({ navn: "Sommerhus", type: "udlejning", vaerdi: 1000000 });
  e = addItem(e, "laan", { restgaeld: 900000, rente_pct: 5, ydelse: 7000 });
  e = addItem(e, "indtaegt", { beloeb: 3000 });
  const r = estateSummary(e, T);
  assert.ok(r.advarsler.some((a) => /Mangler udgifter til ejendomsskat, forsikring, renovation, vand/.test(a)));
  assert.ok(r.advarsler.some((a) => /Belåning 90 %/.test(a)));
  assert.ok(r.advarsler.some((a) => /Negativt cashflow/.test(a)));
});

test("hjælpere: frekvens, forfald, kategorier, søgning, tal", () => {
  assert.equal(perYear(1500, "kvartal"), 6000); assert.equal(perYear(5000, "engang"), 0);
  assert.equal(nextDue({ dato: "2026-01-15", frekvens: "kvartal" }, T), "2027-01-15");
  assert.equal(nextDue({ dato: "2026-01-15", frekvens: "engang" }, T), null);
  assert.equal(guessCategory("Fjernvarme Viborg"), "varme"); assert.equal(guessCategory("Grundskyld"), "skat"); assert.equal(guessCategory("noget"), "andet");
  assert.equal(num("1.250.000"), 1250000); assert.equal(num("4,5"), 4.5);
  const l = [base(), normalizeEstate({ navn: "Sommerhuset", adresse: "Klitvej 3, 6960 Hvide Sande" })];
  assert.equal(findEstate(l, "klitvej").navn, "Sommerhuset"); assert.equal(findEstate(l, "vestergade 12").type, "udlejning");
  assert.throws(() => addItem(l[0], "udgift", { navn: "x" }), /beløb/);
  const P = portfolio([...l, normalizeEstate({ navn: "Solgt", status: "solgt", vaerdi: 9e6 })], T);
  assert.equal(P.antal, 2); assert.equal(P.vaerdi, 2400000);
});

test("chatten: tilføj ejendom, udgifter og lån, overblik og kontekst", async () => {
  state.estates = [];
  const r = await runControl({ tool: "estate_add", navn: "Vestergade 12", adresse: "Vestergade 12, 8800 Viborg", type: "udlejning", koebspris: 1800000, vaerdi: 2400000, husleje: 9500, restgaeld: 1200000, rente_pct: 4, ydelse: 6500 }, { isConnected: () => false });
  assert.ok(r.ok, r.text); assert.equal(state.estates.length, 1);
  assert.match(r.html, /data-go-page="ejendomme"/);
  const u = await runControl({ tool: "estate_update", ejendom: "vestergade", udgift: [{ kategori: "skat", beloeb: 14400, frekvens: "aar" }, { navn: "Forsikring", beloeb: 500, frekvens: "md" }], opgave: { tekst: "Mal vinduer", forfald: "2027-05-01" }, felter: { vaerdi: 2500000 } }, { isConnected: () => false });
  assert.ok(u.ok, u.text);
  const e = state.estates[0];
  assert.equal(e.udgifter.length, 2); assert.equal(e.opgaver.length, 1); assert.equal(e.vaerdi, 2500000); assert.ok(e.vaerdi_dato);
  const o = await runControl({ tool: "estate_overview" }, { isConnected: () => false });
  assert.match(o.text, /1 ejendomme: værdi 2\.500\.000 kr/);
  assert.match(controlHelpFor("hvad koster min udlejningsejendom om måneden"), /Brugerens ejendomme: Vestergade 12/);
  assert.equal((await runControl({ tool: "estate_update", ejendom: "findes ikke", udgift: { beloeb: 1 } }, { isConnected: () => false })).ok, false);
  assert.equal(describe({ tool: "estate_update", ejendom: "Vestergade 12", udgift: {}, laan: {} }), "Vestergade 12 · udgift · lån");
  const g = await runControl({ tool: "estate_update", ejendom: "Vestergade 12", undersoegelse: { titel: "Besparelser", tekst: "Skift forsikring: spar 2.000 kr/år" } }, { isConnected: () => false });
  assert.ok(g.ok); assert.equal(state.estates[0].undersoegelser.length, 1);
});

import { matchBills, monthsBetween, rateShock, rentStatus, reportCsv, saleCalc, setPayment, setValue, yearReport } from "../estates.js";

test("lejere: betalinger måned for måned og restance", () => {
  assert.deepEqual(monthsBetween("2026-10-15", "2026-12-07"), ["2026-10", "2026-11", "2026-12"]);
  let e = addItem(normalizeEstate({ navn: "X", type: "udlejning" }), "indtaegt", { navn: "Husleje", beloeb: 9000, frekvens: "md", fra: "2026-09-01", lejer: "Hansen" });
  const id = e.indtaegter[0].id;
  e = setPayment(e, id, "2026-09"); e = setPayment(e, id, "2026-10");
  const st = rentStatus(e.indtaegter[0], T);
  assert.deepEqual(st.ubetalt, ["2026-11", "2026-12"]); assert.equal(st.restance, 18000);
  assert.ok(estateSummary(e, T).advarsler.some((a) => /Restance: 18\.000 kr/.test(a)));
  assert.equal(rentStatus(e.indtaegter[0], "2026-12-03").ubetalt.length, 1);       // december ikke forfalden før d. 5.
  assert.throws(() => setPayment(e, id, "dec"), /ÅÅÅÅ-MM/);
});

test("værdi over tid, salg, rentestigning, årsregnskab og regninger", () => {
  let e = setValue(base(), 2500000, "dig", "2026-12-07");
  assert.deepEqual(e.vaerdier.map((v) => v.dato), ["2019-05-01", "2026-12-07"]);
  e = setValue(e, 2550000, "dig", "2026-12-07");
  assert.equal(e.vaerdier.length, 2); assert.equal(e.vaerdi, 2550000);
  const s = saleCalc(e);
  assert.equal(s.maegler, Math.round(2550000 * 0.015 + 25000)); assert.equal(s.provenu, 2550000 - s.maegler - 15000 - 1200000);
  assert.match(s.skat, /skattepligtig/);
  assert.match(saleCalc({ ...e, type: "bolig" }).skat, /skattefri/);
  const rs = rateShock(e, 2, T); assert.equal(rs.ekstra_aar, 24000); assert.equal(rs.ekstra_md, 2000);
  const r = yearReport(e, 2026);
  assert.equal(r.indtaegter, 114000);                                               // uden "fra"-dato regnes hele året
  let e2 = addItem(e, "indtaegt", { navn: "Ny lejer", beloeb: 10000, frekvens: "md", fra: "2026-07-01" });
  const r2 = yearReport(e2, 2026);
  assert.equal(r2.leje.find((l) => l.navn === "Ny lejer").beloeb, 60000);
  assert.equal(r2.udgifter.vedligehold, undefined);                                // "Nyt tag" uden dato tælles ikke i 2026
  assert.equal(r2.renter, 48000); assert.equal(r2.resultat, r2.indtaegter - r2.udgifter_i_alt - r2.renter);
  assert.match(reportCsv(r2, "Vestergade 12"), /"Resultat";"-?\d+"/);
  const bills = [{ id: "b1", kreditor: "Viborg Kommune – ejendomsskat Vestergade 12", beloeb: 7200 }, { id: "b2", kreditor: "Netflix", beloeb: 129 }, { id: "b3", kreditor: "Tryg forsikring", beloeb: 1500 }];
  const m = matchBills(e, bills);
  assert.deepEqual(m.map((b) => b.id), ["b1", "b3"]); assert.equal(m[0].kategori, "skat");
});

test("chatten: husleje betalt, ny værdi, årsregnskab og salg", async () => {
  state.estates = [];
  await runControl({ tool: "estate_add", navn: "Vestergade 12", type: "udlejning", koebspris: 1800000, koebsdato: "2019-05-01", vaerdi: 2400000 }, { isConnected: () => false });
  await runControl({ tool: "estate_update", ejendom: "Vestergade 12", indtaegt: { navn: "Husleje", lejer: "Hansen", beloeb: 9500, fra: "2026-11-01", depositum: 28500 } }, { isConnected: () => false });
  const p = await runControl({ tool: "estate_update", ejendom: "Vestergade 12", betaling: { lejer: "hansen", maaned: "2026-11" }, felter: { vaerdi: 2600000 } }, { isConnected: () => false });
  assert.ok(p.ok, p.text); assert.match(p.text, /husleje 2026-11 betalt/);
  const e = state.estates[0];
  assert.equal(e.indtaegter[0].betalinger["2026-11"], "betalt"); assert.equal(e.indtaegter[0].depositum, 28500);
  assert.equal(e.vaerdi, 2600000); assert.ok(e.vaerdier.length >= 2);
  const r = await runControl({ tool: "estate_report", ejendom: "vestergade", aar: 2026 }, { isConnected: () => false });
  assert.match(r.text, /indtægter 19\.000 kr/);
  const s = await runControl({ tool: "estate_sale", ejendom: "vestergade" }, { isConnected: () => false });
  assert.match(s.text, /Sælger du Vestergade 12 for 2\.600\.000 kr/);
});

import { completeness } from "../estates.js";
test("restance: kun fra første registrerede måned – ellers ingen falsk gæld", () => {
  let e = addItem(normalizeEstate({ navn: "X", type: "udlejning" }), "indtaegt", { navn: "Leje", beloeb: 7800, frekvens: "md", fra: "2025-02-01" });
  const id = e.indtaegter[0].id;
  let st = rentStatus(e.indtaegter[0], T);
  assert.equal(st.restance, 0); assert.equal(st.registreret, false);
  assert.ok(st.maaneder.every((m) => m.status !== "mangler"));
  e = setPayment(e, id, "2026-10"); st = rentStatus(e.indtaegter[0], T);
  assert.deepEqual(st.ubetalt, ["2026-11", "2026-12"]); assert.equal(st.restance, 15600);
  assert.equal(st.maaneder.find((m) => m.maaned === "2026-09").status, "ukendt");
});

test("oversigt: vægtede advarsler, oplysningsgrad, måned og egne boliger vs udlejning", () => {
  const r = estateSummary(base(), T);
  assert.equal(r.warn[0].niveau, "hoej"); assert.ok(r.warn.every((w) => w.tab));
  assert.equal(r.rente_snit, 4);
  assert.deepEqual(r.maaned, { drift: Math.round(28400 / 12), renter: 4000, afdrag: 2500, leje: 9500 });
  assert.equal(r.egen, false);
  const own = normalizeEstate({ navn: "Hjem", type: "bolig" });
  const c = completeness(own, T); assert.ok(c.pct < 50); assert.ok(c.mangler.some((m) => m.tab === "udgifter"));
  assert.equal(completeness(base(), T).pct, 100);
  const P = portfolio([base(), addItem(own, "laan", { restgaeld: 1000000, rente_pct: 3, ydelse: 5000 })], T);
  assert.equal(P.udlejning.antal, 1); assert.equal(P.egne.antal, 1);
  assert.equal(P.udlejning.cashflowMd, Math.round(7600 / 12)); assert.equal(P.egne.udgiftMd, 5000);
  assert.equal(P.renterAar, 48000 + 30000); assert.ok(P.warn.length >= 1);
});

import { insights, valueHistory } from "../estates.js";
test("værdi over tid og muligheder", () => {
  const a = { navn: "A", koebspris: 1000000, koebsdato: "2019-01-01", vaerdi: 1500000, vaerdi_dato: "2026-01-01" };
  const b = { navn: "B", koebspris: 500000, koebsdato: "2022-01-01" };
  const h = valueHistory([a, b]);
  assert.deepEqual(h.map((x) => [x.dato, x.vaerdi, x.koeb]), [["2019-01-01", 1000000, false], ["2022-01-01", 1500000, true], ["2026-01-01", 2000000, false]]);
  let e = normalizeEstate({ navn: "C", vaerdi: 2000000 });
  e = addItem(e, "laan", { navn: "F5", restgaeld: 1300000, rente_pct: 3, bidrag_pct: 0.8, ydelse: 6000, rentetype: "f5", rentetilpasning: "2027-01-01" });
  e = addItem(e, "laan", { navn: "Banklån", restgaeld: 100000, rente_pct: 7, ydelse: 1500, rentetype: "bank" });
  const m = insights(e, T);
  assert.ok(m.some((x) => /under 60 %/.test(x.tekst) && x.beloeb === 200000));
  assert.ok(m.some((x) => /Rentetilpasning/.test(x.tekst) && x.handling === "renter"));
  assert.ok(m.some((x) => /Flyt Banklån/.test(x.tekst) && x.beloeb === 3200));
});
