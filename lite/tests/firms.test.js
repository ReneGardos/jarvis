import test from "node:test";
import assert from "node:assert/strict";
import * as F from "../firms.js";

const base = () => ({
  customers: [{ id: "c1", navn: "Byg ApS" }, { id: "c2", navn: "Kontor A/S", firma: "x" }],
  employees: [], jobs: [{ id: "j1", kunde: "c1", status: "udført" }], invoices: [{ id: "i1", nr: 1004, kunde: "c1", dato: "2026-11-02", status: "sendt", linjer: [{ tekst: "Rengøring", antal: 10, pris: 400 }] }],
});

test("hovedfirmaet laves ud fra de gamle firmaoplysninger, og gamle poster hører til det", () => {
  const b = F.ensureFirms(base(), { company: { navn: "Success Cleaning ApS", cvr: "123" }, profile: { firma: "Success Cleaning ApS (erhvervsrengøring)" } });
  assert.equal(b.companies.length, 1);
  assert.equal(b.companies[0].id, F.MAIN);
  assert.equal(b.companies[0].navn, "Success Cleaning ApS");
  assert.ok(b.companies[0].moduler.includes("week"), "rengøring får ugeplan og aftaler");
  assert.deepEqual(F.scope(b, F.MAIN).customers.map((c) => c.id), ["c1"]);
  assert.ok(Array.isArray(b.quotes) && Array.isArray(b.expenses));
  F.ensureFirms(b); assert.equal(b.companies.length, 1, "kun én gang");
});

test("udsnit og tilbageskrivning: nye poster mærkes, slettede fjernes, andres poster og poster fra chatten bevares", () => {
  const b = F.ensureFirms(base());
  const v = F.scope(b, "x");
  assert.deepEqual(v.customers.map((c) => c.id), ["c2"]);
  v.customers.unshift({ id: "c3", navn: "Ny kunde" });
  v.customers = v.customers.filter((c) => c.id !== "c2");
  b.customers.push({ id: "c4", navn: "Fra synk", firma: "x" });   // kommer til imens
  F.commit(b, v);
  const ids = b.customers.map((c) => c.id).sort();
  assert.deepEqual(ids, ["c1", "c3", "c4"]);
  assert.equal(b.customers.find((c) => c.id === "c3").firma, "x");
  assert.equal(b.customers.find((c) => c.id === "c1").firma, undefined, "hovedfirmaets poster røres ikke");
  // Ny post i hovedfirmaet får intet felt (så gamle data ikke ændres)
  const r = F.withFirm(b, F.MAIN, (m) => { m.customers.unshift({ id: "c5", navn: "Main ny" }); return 1; });
  assert.equal(r, 1);
  assert.equal(b.customers.find((c) => c.id === "c5").firma, undefined);
  assert.ok(F.inFirm(b.customers.find((c) => c.id === "c5"), F.MAIN));
});

test("tilbageskrivning to gange i træk giver ikke dubletter", () => {
  const b = F.ensureFirms(base());
  const v = F.scope(b, F.MAIN);
  v.customers.unshift({ id: "n1", navn: "A" }); F.commit(b, v);
  v.customers.unshift({ id: "n2", navn: "B" }); F.commit(b, v);
  assert.equal(b.customers.filter((c) => c.id === "n1").length, 1);
  assert.equal(b.customers.length, 4);
});

test("nye firmaer, skift, oplysninger og sletning", () => {
  const b = F.ensureFirms(base(), { company: { navn: "Success Cleaning ApS", bank: "1234 5678" } });
  const c = F.addFirm(b, { navn: "Rasmus Byg", branche: "Tømrer" });
  assert.ok(c.id && c.id !== F.MAIN);
  assert.deepEqual(c.moduler, ["quotes", "expenses"]);
  assert.throws(() => F.addFirm(b, { navn: "rasmus byg" }), /findes allerede/);
  assert.throws(() => F.addFirm(b, { navn: " " }), /navn/);
  assert.equal(F.activeFirm(b, { activeFirm: c.id }).navn, "Rasmus Byg");
  assert.equal(F.activeFirm(b, { activeFirm: "slettet" }).id, F.MAIN);
  assert.equal(F.findFirm(b, "rasmus").id, c.id);
  F.updateFirm(b, c.id, { cvr: "999", frist: 14, moduler: ["quotes", "nope"] });
  assert.deepEqual(F.firmInfo(b, c.id), { navn: "Rasmus Byg", adresse: "", cvr: "999", tlf: "", email: "", bank: "", frist: 14 });
  assert.equal(F.firmInfo(b, F.MAIN, { company: { bank: "1234 5678" } }).bank, "1234 5678", "hovedfirmaet bruger de gamle oplysninger");
  assert.deepEqual(b.companies.find((x) => x.id === c.id).moduler, ["quotes"]);
  F.withFirm(b, c.id, (v) => { v.customers.push({ id: "z", navn: "Z" }); v.expenses.push({ id: "e", tekst: "x", beloeb: 1, dato: "2026-12-01" }); });
  assert.throws(() => F.removeFirm(b, F.MAIN), /Hovedfirmaet/);
  assert.equal(F.removeFirm(b, c.id), 2);
  assert.equal(b.companies.length, 1);
  assert.ok(!b.customers.some((x) => x.id === "z"));
});

test("tilbud → faktura med næste fakturanummer i firmaet", () => {
  const b = F.ensureFirms(base());
  const v = F.scope(b, F.MAIN);
  assert.throws(() => F.addQuote(v, { kunde: "c1", linjer: [] }), /linje/);
  const q = F.addQuote(v, { kunde: "c1", titel: "Hovedrengøring", linjer: [{ tekst: "Kontor", antal: 1, pris: 5000 }] });
  assert.equal(q.nr, 101); assert.equal(q.status, "kladde");
  assert.match(q.gyldig, /^\d{4}-\d{2}-\d{2}$/);
  const inv = F.quoteToInvoice(v, q.id);
  assert.equal(inv.nr, 1005); assert.equal(inv.tilbud, 101); assert.equal(F.totals(inv).total, 6250);
  assert.equal(q.status, "accepteret"); assert.equal(q.faktura, 1005);
  assert.throws(() => F.quoteToInvoice(v, q.id), /allerede/);
  F.commit(b, v);
  assert.equal(b.invoices.length, 2); assert.equal(b.quotes.length, 1);
});

test("udgifter og nøgletal pr. måned", () => {
  const b = F.ensureFirms(base());
  const v = F.scope(b, F.MAIN);
  assert.throws(() => F.addExpense(v, { tekst: "x", beloeb: "0" }), /beløb/);
  F.addExpense(v, { tekst: "Sæbe", beloeb: "1.250,00", dato: "2026-12-03", kategori: "Materialer" });
  F.addExpense(v, { tekst: "Gebyr", beloeb: 100, dato: "2026-12-04", moms: false });
  v.invoices.push({ id: "i2", nr: 1005, kunde: "c1", dato: "2026-12-01", status: "betalt", linjer: [{ tekst: "x", antal: 1, pris: 4000 }] });
  const s = F.firmStats(v, new Date("2026-12-06T10:00:00Z"));
  assert.equal(s.revenue.length, 6);
  assert.deepEqual(s.revenue.map((r) => r.label), ["jul", "aug", "sep", "okt", "nov", "dec"]);
  assert.equal(s.maanedOmsaetning, 4000);
  assert.equal(s.maanedUdgifter, 1100);              // 1000 ekskl. moms + 100 uden moms
  assert.equal(s.maanedResultat, 2900);
  assert.equal(s.udestaaende, 5000);                  // 4000 + moms
  assert.equal(s.overForfald, 1);
  assert.equal(s.top[0].navn, "Byg ApS");
  assert.equal(s.udfoertIkkeFaktureret, 1);
});

test("samlet overblik over alle firmaer", () => {
  const b = F.ensureFirms(base());
  const c = F.addFirm(b, { navn: "Web" });
  const sum = F.allFirmsSummary(b, new Date("2026-12-06T10:00:00Z"));
  assert.deepEqual(sum.map((x) => x.navn), [b.companies[0].navn, "Web"]);
  assert.equal(sum.find((x) => x.id === c.id).kunder, 0);
});

test("firmadata i mærkelige former (synk, ældre versioner) giver altid lister af objekter", () => {
  const b = F.ensureFirms({ customers: { a: { id: "a", navn: "A" }, b: null }, jobs: null, invoices: [null, "x", { id: "i", nr: 1 }], employees: { items: [{ id: "e" }] }, companies: [{ navn: "uden id" }] });
  assert.deepEqual(b.customers.map((c) => c.id), ["a"]);
  assert.deepEqual(b.jobs, []);
  assert.deepEqual(b.invoices.map((i) => i.id), ["i"]);
  assert.deepEqual(b.employees.map((e) => e.id), ["e"]);
  assert.deepEqual(b.companies.map((c) => c.id), [F.MAIN]);
  const fine = [{ id: "x" }]; const b2 = F.ensureFirms({ customers: fine });
  assert.equal(b2.customers, fine, "en fin liste beholdes (samme objekt)");
  const s = F.firmStats(F.scope(b, F.MAIN), new Date("2026-12-06T10:00:00Z"));
  assert.equal(s.kunder, 1);
});
