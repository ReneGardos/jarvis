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
    if (p.startsWith("/api/mail/message/7")) return { subject: "Din forsikring", from_name: "Tryg", text: "Husforsikring Vestergade 12\nPræmie pr. kvartal 1.450 kr" };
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

import { autoFind, mailScan, mergeLoans, notOnOthers, pool, rentFromTransactions } from "../estates-find.js";
import { rowsToCsv } from "../docread.js";

const TX = [
  { dato: "2026-01-02", beloeb: -1450, tekst: "Tryg Husforsikring" }, { dato: "2026-04-02", beloeb: -1450, tekst: "Tryg Husforsikring" }, { dato: "2026-07-01", beloeb: -1450, tekst: "Tryg Husforsikring" },
  { dato: "2026-01-01", beloeb: -14820, tekst: "Totalkredit Terminsydelse" }, { dato: "2026-04-01", beloeb: -14820, tekst: "Totalkredit Terminsydelse" },
  { dato: "2026-09-30", beloeb: 8500, tekst: "Mads Jensen husleje" }, { dato: "2026-11-01", beloeb: 8500, tekst: "MADS JENSEN" }, { dato: "2026-11-03", beloeb: 8500, tekst: "Anden person" },
  { dato: "2026-10-01", beloeb: 6200, tekst: "Overførsel husleje Vestergade 12 st" }, { dato: "2026-11-01", beloeb: 6200, tekst: "Overførsel husleje Vestergade 12 st" },
];

test("leje: bankens indbetalinger markerer måneder betalt og finder nye lejere", () => {
  const e = addItem(E(), "indtaegt", { navn: "Husleje 1. sal", lejer: "Mads Jensen", beloeb: 8500, frekvens: "md", fra: "2026-01-01" });
  const r = rentFromTransactions(TX, e);
  assert.deepEqual(r.betalinger.map((b) => b.maaned), ["2026-10", "2026-11"]);        // betalt 30/9 = oktobers leje
  assert.equal(r.nye.length, 1); assert.equal(r.nye[0].beloeb, 6200); assert.equal(r.nye[0].frekvens, "md");
});

test("flere ejendomme: udgifter, der står på en anden ejendom, foreslås ikke igen", () => {
  const other = addItem(normalizeEstate({ navn: "Sommerhus" }), "udgift", { kategori: "forsikring", beloeb: 1450, frekvens: "kvartal" });
  assert.equal(notOnOthers([{ kategori: "forsikring", beloeb: 1450 }, { kategori: "vand", beloeb: 400 }], [other]).length, 1);
  assert.equal(recurringFromTransactions(TX, E(), [other]).some((x) => x.kategori === "forsikring"), false);
});

test("lån: dokument + bank slås sammen; ydelse uden 'kr'", () => {
  const l = extractLoans("Totalkredit lån nr. 123\nRestgæld 1.182.000 kr\nKuponrente 3,5 %\nBidragssats 0,75 %\nTerminsydelse 14.820,00\nFast rente");
  assert.equal(l[0].ydelse, 14820);
  const m = mergeLoans([{ laangiver: "Totalkredit", restgaeld: 1182000, ydelse: 0, kilde: "pdf" }], [{ laangiver: "Totalkredit", ydelse: 14820, frekvens: "kvartal", antal: 2, kilde: "bank" }]);
  assert.deepEqual([m.length, m[0].ydelse, m[0].frekvens, m[0].kilde], [1, 14820, "kvartal", "pdf + bank"]);
});

test("mail: læser PDF-bilag, kører parallelt og siger fra, når mailen er nede", async () => {
  assert.deepEqual(await pool([1, 2, 3, 4, 5], 2, async (x) => x * 2), [2, 4, 6, 8, 10]);
  const api = async (p) => p.startsWith("/api/mail/inbox") ? (p.includes("q=vand") ? [{ uid: "9", subject: "Vandregning" }] : [])
    : (assert.ok(p.includes("bilag=1")), { subject: "Vandregning", text: "Se bilag", bilag: [{ navn: "regning.pdf", tekst: "Vand og afløb aconto pr. kvartal 1.240,00 kr" }] });
  const r = await fromMail(E(), { api });
  assert.equal(r[0].kategori, "vand"); assert.equal(r[0].beloeb, 1240);
  await assert.rejects(mailScan(["x"], { api: async () => { throw new Error("502 Login afvist"); } }), /Mailen svarede ikke: 502 Login afvist/);
});

test("find alt: bank + mail + regninger samlet, og en kilde må fejle", async () => {
  const e = addItem(E(), "indtaegt", { navn: "Husleje", lejer: "Mads Jensen", beloeb: 8500, frekvens: "md", fra: "2026-01-01" });
  const rows = TX.map((t) => ({ dato: t.dato, beloeb: t.beloeb, tekst: t.tekst, modpart: "" }));
  const api = async (p) => {
    if (p === "/api/connect") return [{ id: "b1", kind: "bank", status: "ok" }];
    if (p === "/api/connect/call") return { text: JSON.stringify(rows) };
    throw new Error("404 Ingen mailkonto forbundet");
  };
  const r = await autoFind(e, { api, bills: [{ id: "x", kreditor: "Viborg Kommune ejendomsskat", beloeb: 6400 }] });
  assert.ok(r.udgifter.some((x) => x.kategori === "forsikring" && x.kilde === "bank"));
  assert.ok(r.udgifter.some((x) => x.kilde === "Regninger"));
  assert.equal(r.laan[0].laangiver, "Totalkredit");
  assert.equal(r.leje.betalinger.length, 2);
  assert.deepEqual(r.kilder.map((k) => [k.k, k.ok]), [["bank", true], ["mail", false], ["regninger", true]]);
  assert.match(r.kilder[1].tekst, /Ingen mail forbundet/);
});

test("Excel-bankudtog: rækker → samme CSV-læser", () => {
  const tx = parseBankCsv(rowsToCsv([["Dato", "Tekst", "Beløb"], ["2026-01-02", "Tryg; forsikring", "-1450,00"], ["2026-04-02", "Tryg; forsikring", "-1450,00"]]));
  assert.equal(tx.length, 2); assert.equal(tx[0].tekst, "Tryg; forsikring"); assert.equal(tx[0].beloeb, -1450);
});

test("chatten: estate_find søger selv og viser fundene i chatten – uden at forlade den", async () => {
  state.estates = [addItem(E(), "udgift", { navn: "Tryg husforsikring", kategori: "forsikring", beloeb: 1450, frekvens: "kvartal" })];
  const { estateFind, applyFind, findHtml } = await import("../estates-chat.js");
  const tx = [["2026-02-05", -2140, "Renovation og genbrug"], ["2026-08-05", -2140, "Renovation og genbrug"], ["2026-04-02", -1450, "Tryg Husforsikring"], ["2026-07-01", -1450, "Tryg Husforsikring"], ["2026-10-01", -1610, "Tryg Husforsikring"]]
    .map(([dato, beloeb, tekst]) => ({ dato, beloeb, tekst }));
  const api = async (path) => {
    if (path === "/api/connect") return [{ id: "b1", kind: "bank", status: "ok" }];
    if (path.startsWith("/api/connect/call")) return { ok: true, text: JSON.stringify(tx) };
    if (path.startsWith("/api/mail/inbox")) return [];
    return {};
  };
  const seen = []; globalThis.addEventListener ||= () => {}; const orig = globalThis.dispatchEvent;
  globalThis.dispatchEvent = (ev) => { seen.push(ev.type); return true; };
  try {
    const r = await estateFind({ ejendom: "vestergade" }, { api, generate: async () => "" });
    assert.equal(r.ok, true); assert.match(r.text, /Fandt \d+ ting/); assert.match(r.text, /Intet er lagt ind endnu/);
    assert.match(r.html, /data-es-chat="add:/); assert.match(r.html, /Renovation/); assert.match(r.html, /1\.610 kr/);
    assert.equal(seen.includes("jarvis:go"), false, "chatten må ikke skifte side");
    assert.equal(typeof r.lead, "string");
  } finally { globalThis.dispatchEvent = orig; }
  // "Læg alle ind": udgiften kommer med, og det ændrede beløb rettes
  const e0 = state.estates[0];
  const R = { udgifter: [{ navn: "Renovation", kategori: "renovation", beloeb: 2140, frekvens: "halvaar" }], laan: [], leje: { betalinger: [], nye: [] }, aendringer: [{ id: e0.udgifter[0].id, navn: "Tryg", fra: 1450, til: 1610, frekvens: "kvartal", aar_diff: 640 }], kilder: [{ k: "bank", ok: true, tekst: "5 posteringer" }] };
  const { estate, n, errs } = applyFind(e0, R);
  assert.deepEqual([n.udgifter, n.aendringer, errs.length], [1, 1, 0]);
  assert.equal(estate.udgifter.length, 2); assert.equal(estate.udgifter[0].beloeb, 1610);
  assert.equal(e0.udgifter.length, 1, "originalen er uændret");
  // Tomt resultat uden bank: siger ærligt hvorfor og tilbyder at forbinde
  const tom = findHtml(e0, { udgifter: [], laan: [], leje: { betalinger: [], nye: [] }, aendringer: [], kilder: [{ k: "bank", ok: false, tekst: "Banken er ikke forbundet" }] });
  assert.match(tom, /ingen nye fund/); assert.match(tom, /data-go-page="forbind"/); assert.doesNotMatch(tom, /data-es-chat="add:/);
});

test("chatten: almindelige formuleringer om ejendomme giver chatten værktøjerne", async () => {
  const { groupsFor } = await import("../chat-actions.js"); const { needsActions } = await import("../budget.js");
  for (const q of ["hvad koster huset om måneden", "har lejeren betalt", "hvad er min friværdi", "find renterne på mit realkreditlån", "hvordan går det med udlejningen", "hvad er forsikringen steget til"]) {
    assert.ok(groupsFor(q).includes("ejendom"), q); assert.ok(needsActions(q), q);
  }
});

import { belongs, findCount, priceChanges, autoFindAll } from "../estates-find.js";
import { interestRelief, taxPortfolio, taxYear, TAX } from "../estates.js";

test("prisændringer: banken viser en højere forsikring end den registrerede", () => {
  let e = addItem(E(), "udgift", { navn: "Tryg husforsikring", kategori: "forsikring", beloeb: 1450, frekvens: "kvartal" });
  const tx = [["2026-04-02", -1450], ["2026-07-01", -1450], ["2026-10-01", -1610]].map(([dato, beloeb]) => ({ dato, beloeb, tekst: "Tryg Husforsikring" }));
  const c = priceChanges(tx, e);
  assert.deepEqual([c.length, c[0].fra, c[0].til, c[0].aar_diff], [1, 1450, 1610, 640]);
  e = addItem(E(), "udgift", { navn: "Forsikring", kategori: "forsikring", beloeb: 1610, frekvens: "kvartal" });
  assert.equal(priceChanges(tx, e).length, 0);
});

test("mail til flere ejendomme: hører til, en anden eller uklart", () => {
  const a = E(), b = normalizeEstate({ navn: "Sommerhus", adresse: "Klitvej 3, 6960 Hvide Sande" });
  assert.equal(belongs("Forsikring Vestergade 12", a, [b]), "ja");
  assert.equal(belongs("Forsikring Klitvej 3", a, [b]), "nej");
  assert.equal(belongs("Forsikring", a, [b]), "?");
});

test("baggrundstjek: banken og mailen hentes kun én gang for alle ejendomme", async () => {
  let calls = 0, inbox = 0;
  const api = async (p) => {
    if (p === "/api/connect") return [{ id: "b", kind: "bank", status: "ok" }];
    if (p === "/api/connect/call") { calls++; return { text: JSON.stringify([{ dato: "2026-01-02", beloeb: -1450, tekst: "Husforsikring", modpart: "Tryg" }, { dato: "2026-04-02", beloeb: -1450, tekst: "Husforsikring", modpart: "Tryg" }]) }; }
    if (p.startsWith("/api/mail/inbox")) { inbox++; return []; }
  };
  const r = await autoFindAll([E(), normalizeEstate({ navn: "Sommerhus", adresse: "Klitvej 3" })], { api });
  assert.equal(Object.keys(r).length, 2); assert.equal(calls, 1);
  assert.ok(inbox <= MAIL_COUNT + 2);
  assert.equal(findCount(Object.values(r)[0]) >= 1, true);
});
const MAIL_COUNT = 19;

test("skat: rentefradrag, sommerhus med bundfradrag og udlejning", () => {
  assert.equal(interestRelief(60000), Math.round(50000 * TAX.rente_lav + 10000 * TAX.rente_hoej));
  assert.equal(interestRelief(60000, { par: true }), Math.round(60000 * TAX.rente_lav));
  let s = normalizeEstate({ navn: "Sommerhus", type: "sommerhus" });
  s = addItem(s, "indtaegt", { navn: "Leje", beloeb: 80000, frekvens: "aar" });
  assert.equal(taxYear(s, 2026).skattepligtig, Math.round((80000 - 13800) * 0.6));
  assert.equal(taxYear({ ...s, skat: { platform: true } }, 2026).skattepligtig, Math.round((80000 - 50200) * 0.6));
  let u = addItem(E(), "indtaegt", { navn: "Husleje", beloeb: 10000, frekvens: "md", fra: "2026-01-01" });
  u = addItem(u, "udgift", { kategori: "skat", beloeb: 20000, frekvens: "aar" });
  u = addItem(u, "laan", { navn: "Lån", restgaeld: 1000000, rente_pct: 4, bidrag_pct: 0.5 });
  const t = taxYear(u, 2026);
  assert.equal(t.metode, "regnskab"); assert.equal(t.skattepligtig, 120000 - 20000); assert.equal(t.renter, 45000);
  assert.equal(taxPortfolio([u, s], 2026).renter, 45000);
});

test("flere ejendomme: et bankfund foreslås kun på én ejendom", async () => {
  const a = E(), b = addItem(normalizeEstate({ navn: "Sommerhus", adresse: "Klitvej 3", type: "sommerhus" }), "udgift", { kategori: "vand", beloeb: 300, frekvens: "md" });
  const api = async (p) => p === "/api/connect" ? [{ id: "b", kind: "bank", status: "ok" }] : p === "/api/connect/call"
    ? { text: JSON.stringify([["2026-01-02", -1450, "Husforsikring"], ["2026-04-02", -1450, "Husforsikring"], ["2026-01-05", -900, "Viborg Vand aconto"], ["2026-04-05", -900, "Viborg Vand aconto"]].map(([dato, beloeb, tekst]) => ({ dato, beloeb, tekst, modpart: "" }))) } : [];
  const r = await autoFindAll([a, b], { api });
  const n = (id, k) => r[id].udgifter.filter((x) => x.kategori === k).length;
  assert.equal(n(a.id, "forsikring") + n(b.id, "forsikring"), 1);
  assert.equal(n(a.id, "vand"), 1);                 // sommerhuset har allerede vand → Vestergade får den
});
