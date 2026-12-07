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
