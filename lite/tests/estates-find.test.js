import { test } from "node:test";
import assert from "node:assert/strict";
import { state } from "../core.js";
import { runControl } from "../chat-actions.js";
import { addItem, normalizeEstate } from "../estates.js";
import { dedupe, expenseChecklist, extractFromText, extractWithAI, fromMail, parseBankCsv, recurringFromTransactions } from "../estates-find.js";

const E = () => normalizeEstate({ navn: "Vestergade 12", adresse: "Vestergade 12, 8800 Viborg", type: "udlejning", vaerdi: 2400000, boligareal: 120 });

test("udgiftstjek: mangler, afvigelser og typiske beløb", () => {
  let e = addItem(E(), "udgift", { kategori: "forsikring", beloeb: 300, frekvens: "aar" });
  const c = expenseChecklist(e);
  const by = Object.fromEntries(c.rows.map((r) => [r.kategori, r]));
  assert.equal(by.skat.status, "mangler"); assert.equal(by.forsikring.status, "lav");
  assert.ok(by.skat.typisk[1] >= 15000); assert.match(by.skat.hvor, /e-Boks/);
  assert.equal(by.admin.status, "tjek");                                              // kun for udlejning
  assert.equal(expenseChecklist({ ...E(), type: "bolig" }).rows.some((r) => r.kategori === "admin"), false);
  assert.equal(c.mangler, 3);                                                         // skat, renovation, vand
});

test("tekst → forslag: skattebillet og forbrugsregning", () => {
  const skat = `Viborg Kommune\nEjendomsskattebillet 2027\nGrundskyld 12.480,00 kr\nRenovation 3.150,00 kr\nI alt at betale 15.630,00 kr fordelt på 2 rater`;
  const r = extractFromText(skat, "skattebillet");
  const by = Object.fromEntries(r.map((x) => [x.kategori, x]));
  assert.equal(by.skat.beloeb, 12480); assert.equal(by.renovation.beloeb, 3150);
  assert.equal(by.skat.frekvens, "halvaar");
  const vand = extractFromText("Viborg Vand A/S\nAconto vand og afløb pr. kvartal: 1.240 kr", "mail");
  assert.deepEqual(vand.map((x) => [x.kategori, x.beloeb, x.frekvens]), [["vand", 1240, "kvartal"]]);
  assert.equal(extractFromText("Hej René, ses vi i 2026?").length, 0);
});

test("AI-udtræk som supplement", async () => {
  const gen = async () => '{"udgifter":[{"navn":"Husforsikring","kategori":"forsikring","beloeb":"1.450","frekvens":"kvartal"},{"navn":"x","beloeb":0}]}';
  const r = await extractWithAI("police …", gen, "police.pdf");
  assert.deepEqual(r, [{ navn: "Husforsikring", kategori: "forsikring", beloeb: 1450, frekvens: "kvartal", kilde: "police.pdf" }]);
});

test("bankudtog (CSV) → faste betalinger med frekvens", () => {
  const csv = `"Dato";"Tekst";"Beløb";"Saldo"
"02.01.2026";"BS Tryg Forsikring 123456";"-1.450,00";"10.000,00"
"02.04.2026";"BS Tryg Forsikring 123456";"-1.450,00";"9.000,00"
"01.07.2026";"BS Tryg Forsikring 123456";"-1.480,00";"8.000,00"
"05.01.2026";"Viborg Fjernvarme aconto";"-1.100,00";"7.000,00"
"05.02.2026";"Viborg Fjernvarme aconto";"-1.100,00";"6.000,00"
"05.03.2026";"Viborg Fjernvarme aconto";"-1.100,00";"5.000,00"
"10.03.2026";"Netto Viborg";"-312,50";"4.700,00"
"10.04.2026";"Netto Viborg";"-280,00";"4.400,00"
"25.03.2026";"Løn";"32.000,00";"36.000,00"`;
  const tx = parseBankCsv(csv);
  assert.equal(tx.length, 9); assert.deepEqual(tx[0], { dato: "2026-01-02", tekst: "BS Tryg Forsikring 123456", beloeb: -1450 });
  const rec = recurringFromTransactions(tx, E());
  const by = Object.fromEntries(rec.map((x) => [x.kategori, x]));
  assert.equal(by.forsikring.frekvens, "kvartal"); assert.equal(by.forsikring.beloeb, 1450); assert.equal(by.forsikring.antal, 3);
  assert.equal(by.varme.frekvens, "md"); assert.equal(by.varme.beloeb, 1100);
  assert.ok(!rec.some((x) => /netto/i.test(x.navn)));                              // dagligvarer er ikke ejendomsudgifter
  const nordea = parseBankCsv("Bogføringsdato,Beløb,Afsender,Modtager,Navn,Beskrivelse,Saldo\n2026-01-02,-450.00,,,Renovation Viborg,Renovation 1. kvt,1000\n");
  assert.equal(nordea[0].beloeb, -450); assert.match(nordea[0].tekst, /Renovation/);
});

test("dubletter mod det, der allerede står på ejendommen", () => {
  const e = addItem(E(), "udgift", { kategori: "forsikring", beloeb: 1450, frekvens: "kvartal" });
  const d = dedupe([{ kategori: "forsikring", beloeb: 1460, navn: "Tryg" }, { kategori: "vand", beloeb: 1240 }, { kategori: "vand", beloeb: 1240 }], e);
  assert.deepEqual(d.map((x) => x.kategori), ["vand"]);
});

test("mail: søger, læser og finder udgifter; fejl uden mailkonto", async () => {
  const calls = [];
  const api = async (p) => {
    calls.push(p);
    if (p.startsWith("/api/mail/inbox")) return p.includes("q=forsikring") ? [{ uid: "7", subject: "Din forsikring", date: "2026-11-01" }] : [];
    if (p === "/api/mail/message/7") return { subject: "Din forsikring", from_name: "Tryg", text: "Husforsikring Vestergade 12\nPræmie pr. kvartal 1.450 kr" };
  };
  const r = await fromMail(E(), { api });
  assert.equal(r.length, 1); assert.equal(r[0].kategori, "forsikring"); assert.equal(r[0].frekvens, "kvartal");
  assert.ok(calls.some((c) => c.includes("q=Vestergade")));
  await assert.rejects(fromMail(E(), { api: async () => { throw new Error("404 Ingen mailkonto forbundet"); } }), /Ingen mail forbundet/);
});

test("chatten: estate_check viser huller og hvor de findes", async () => {
  state.estates = [E()];
  const r = await runControl({ tool: "estate_check", ejendom: "vestergade" }, { isConnected: () => false });
  assert.ok(r.ok); assert.match(r.text, /4 faste udgifter mangler/); assert.match(r.text, /Ejendomsskat: mangler/);
});

import { extractLoans, extractLoansWithAI, loansFromTransactions, loansFromMail, dedupeLoans } from "../estates-find.js";
import { estateSummary, rateShock, guessLoanType } from "../estates.js";

const TERMIN = `Totalkredit
Terminsopkrævning 1. kvartal 2027
Lån nr. 1234-5678 F5
Obligationsrestgæld 1.182.000 kr
Kuponrente 3,5 %
Bidragssats 0,75 %
Terminsydelse 14.820,00 kr
Rentetilpasning 01.01.2029
Lån nr. 9999 Fastforrentet 4% 2053 afdragsfrit
Restgæld 450.000 kr
Rente 4,00 %
Bidrag 0,95 %
Ydelse 6.150 kr pr. kvartal`;

test("lån: terminsopkrævning med to lån → rente, bidrag, restgæld, ydelse, type, rentetilpasning", () => {
  const l = extractLoans(TERMIN, "termin.pdf");
  assert.equal(l.length, 2);
  assert.deepEqual([l[0].laangiver, l[0].restgaeld, l[0].rente_pct, l[0].bidrag_pct, l[0].ydelse, l[0].frekvens, l[0].rentetype, l[0].rentetilpasning], ["Totalkredit", 1182000, 3.5, 0.75, 14820, "kvartal", "f5", "2029-01-01"]);
  assert.equal(l[1].rentetype, "fast"); assert.equal(l[1].afdragsfri, true);
  assert.equal(extractLoans("Hej, vi ses på fredag").length, 0);
  assert.equal(guessLoanType("F-kort med renteloft"), "fkort");
});

test("lån: bidrag tæller med i renterne, og rentestigning rammer kun variable lån", () => {
  let e = normalizeEstate({ navn: "X", vaerdi: 3000000 });
  for (const x of extractLoans(TERMIN)) e = addItem(e, "laan", x);
  const r = estateSummary(e, "2026-12-07");
  assert.equal(r.renterAar, Math.round(1182000 * 0.0425 + 450000 * 0.0495));
  assert.equal(rateShock(e, 1, "2026-12-07").ekstra_aar, 11820);                    // kun F5-lånet
  const e2 = addItem(normalizeEstate({ navn: "Y" }), "laan", { navn: "Bank", restgaeld: 200000 });
  assert.ok(estateSummary(e2).advarsler.some((a) => /mangler rentesats/.test(a)));
  assert.throws(() => addItem(e2, "laan", { navn: "tom" }), /restgæld eller en ydelse/);
});

test("lån: bankudtog finder ydelser til realkredit; dubletter fjernes", async () => {
  const tx = parseBankCsv(`Dato;Tekst;Beløb\n01.01.2026;Totalkredit terminsydelse;-14.820,00\n01.04.2026;Totalkredit terminsydelse;-14.820,00\n01.07.2026;Totalkredit terminsydelse;-14.810,00\n03.03.2026;Netto;-200,00`);
  const l = loansFromTransactions(tx);
  assert.deepEqual([l.length, l[0].laangiver, l[0].ydelse, l[0].frekvens], [1, "Totalkredit", 14820, "kvartal"]);
  let e = addItem(normalizeEstate({ navn: "X" }), "laan", { navn: "Totalkredit F5", restgaeld: 1182000, rente_pct: 3.5, ydelse: 14820, frekvens: "kvartal" });
  assert.equal(dedupeLoans([...extractLoans(TERMIN), ...l], e).length, 1);         // F5 og ydelsen står der allerede
  const ai = await extractLoansWithAI("…", async () => '{"laan":[{"laangiver":"Nykredit","restgaeld":"900.000","rente_pct":"4,5","ydelse":5200,"frekvens":"md","rentetype":"fast"}]}');
  assert.deepEqual([ai[0].restgaeld, ai[0].rente_pct], [900000, 4.5]);
  const api = async (p) => (p.startsWith("/api/mail/inbox") ? (p.includes("q=terminsopkr") ? [{ uid: "3", subject: "Terminsopkrævning" }] : []) : { subject: "Terminsopkrævning", text: TERMIN });
  const m = await loansFromMail(normalizeEstate({ navn: "X" }), { api });
  assert.equal(m.length, 2);
});

test("chatten: lån med bidrag og rentetype", async () => {
  state.estates = [E()];
  const r = await runControl({ tool: "estate_update", ejendom: "vestergade", laan: { laangiver: "Nykredit", restgaeld: 900000, rente_pct: 4.5, bidrag_pct: 0.8, ydelse: 5200, rentetype: "fast" } }, { isConnected: () => false });
  assert.ok(r.ok, r.text);
  const l = state.estates[0].laan[0];
  assert.deepEqual([l.navn, l.bidrag_pct, l.rentetype], ["Nykredit", 0.8, "fast"]);
});

import { bankTransactions } from "../estates-find.js";

test("banken direkte: posteringer fra Forbindelser → faste betalinger og lån", async () => {
  const rows = [
    { dato: "2026-01-02", beloeb: -1450, tekst: "Husforsikring", modpart: "Tryg" }, { dato: "2026-04-02", beloeb: -1450, tekst: "Husforsikring", modpart: "Tryg" },
    { dato: "2026-07-01", beloeb: -1450, tekst: "Husforsikring", modpart: "Tryg" }, { dato: "2026-01-01", beloeb: -14820, tekst: "Terminsydelse", modpart: "Totalkredit" },
    { dato: "2026-04-01", beloeb: -14820, tekst: "Terminsydelse", modpart: "Totalkredit" }];
  const calls = [];
  const api = async (p, o) => { calls.push([p, o]); return p === "/api/connect" ? [{ id: "c1", kind: "bank", status: "ok" }] : { text: JSON.stringify(rows) }; };
  const tx = await bankTransactions({ api });
  assert.equal(calls[1][1].body.conn, "c1"); assert.equal(calls[1][1].body.tool, "bank_transactions");
  assert.equal(tx[0].tekst, "Tryg Husforsikring");
  assert.equal(recurringFromTransactions(tx).find((x) => x.kategori === "forsikring").frekvens, "kvartal");
  assert.equal(loansFromTransactions(tx)[0].laangiver, "Totalkredit");
  await assert.rejects(bankTransactions({ api: async () => [] }), /Banken er ikke forbundet/);
  await assert.rejects(bankTransactions({ api: async () => { throw new Error("404 Not Found"); } }), /kender ikke bankforbindelser/);
});

test("tekst med flere udgifter på én linje bliver til flere forslag med hver sin frekvens", async () => {
  const { extractFromText } = await import("../estates-find.js");
  const r = extractFromText("Forsikring 1.450 kr pr. kvartal, vand 400 kr/md, renovation 3.200 kr om året");
  assert.deepEqual(r.map((x) => [x.navn, x.kategori, x.beloeb, x.frekvens]), [["Forsikring", "forsikring", 1450, "kvartal"], ["Vand", "vand", 400, "md"], ["Renovation", "renovation", 3200, "aar"]]);
});
