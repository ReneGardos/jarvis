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
