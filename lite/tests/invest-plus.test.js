import test from "node:test";
import assert from "node:assert/strict";
import { num, splitLine, symbolFor, parseHoldings, mergeHoldings, allocation, earningsList, inDays, compareSeries, compareSvg } from "../invest-plus.js";

test("tal: dansk, engelsk, tusindtal og minus", () => {
  assert.equal(num("1.234,56"), 1234.56); assert.equal(num("1,234.56"), 1234.56); assert.equal(num("412,5"), 412.5);
  assert.equal(num("12 500"), 12500); assert.equal(num("1.250"), 1250); assert.equal(num("1,250"), 1250); assert.equal(num("0,15"), 0.15);
  assert.equal(num("188.4"), 188.4); assert.equal(num("−3"), -3); assert.equal(num("DKK 2.100,00"), 2100); assert.equal(num(""), 0); assert.equal(num("n/a"), 0);
});

test("linjer deles med respekt for anførselstegn", () => {
  assert.deepEqual(splitLine('"Novo Nordisk B";25;"1.234,5"', ";"), ["Novo Nordisk B", "25", "1.234,5"]);
  assert.deepEqual(splitLine('a,"b, c",d', ","), ["a", "b, c", "d"]);
});

test("symbol: Saxo-koder, tickere, danske navne og usikre gæt", () => {
  assert.deepEqual(symbolFor({ symbol: "NOVOb:xcse" }), { sym: "NOVO-B.CO", sikker: true });
  assert.deepEqual(symbolFor({ symbol: "MAERSK_B:xcse" }), { sym: "MAERSK-B.CO", sikker: true });
  assert.deepEqual(symbolFor({ symbol: "NVDA:xnas" }), { sym: "NVDA", sikker: true });
  assert.deepEqual(symbolFor({ symbol: "VWS:xcse" }), { sym: "VWS.CO", sikker: true });
  assert.deepEqual(symbolFor({ symbol: "aapl" }), { sym: "AAPL", sikker: true });
  assert.deepEqual(symbolFor({ navn: "Novo Nordisk B", isin: "DK0062498333" }), { sym: "novo", sikker: true });
  assert.deepEqual(symbolFor({ navn: "Bitcoin" }), { sym: "btc", sikker: true });
  assert.equal(symbolFor({ navn: "Sparinvest INDEX Globale Aktier KL" }).sikker, false);
  assert.equal(symbolFor({ symbol: "US67066G1040" }).sikker, false, "et ISIN er ikke et symbol");
});

test("Nordnet-eksport (semikolon, dansk tal, sumlinje) læses", () => {
  const csv = "\uFEFFNavn;Valuta;Antal;GAK;Seneste kurs;Værdi DKK;ISIN\nNovo Nordisk B;DKK;25;650,40;412,50;10.312,50;DK0062498333\nNVIDIA;USD;10;100,00;188,40;13.188,00;US67066G1040\nVestas Wind Systems;DKK;40;1.020,00;151,20;6.048,00;DK0061539921\nI alt;;;;;29.548,50;\n";
  const r = parseHoldings(csv);
  assert.equal(r.rows.length, 3); assert.equal(r.sprunget, 1);
  assert.deepEqual(r.rows[0], { sym: "novo", navn: "Novo Nordisk B", antal: 25, kurs: 650.4, valuta: "DKK", sikker: true });
  assert.equal(r.rows[1].sikker, false, "NVIDIA er et navn, ikke en ticker – brugeren skal bekræfte"); assert.equal(r.rows[1].antal, 10);
  assert.deepEqual([r.rows[2].sym, r.rows[2].kurs], ["vestas", 1020]);
});

test("Saxo-eksport (komma, engelske tal) og tabulator fra regneark læses", () => {
  const saxo = 'Instrument,Symbol,Quantity,Open price,Currency\n"Novo Nordisk B A/S",NOVOb:xcse,25,650.40,DKK\n"NVIDIA Corp.",NVDA:xnas,10,"1,100.00",USD\n';
  const r = parseHoldings(saxo);
  assert.deepEqual(r.rows.map((x) => [x.sym, x.antal, x.kurs, x.sikker]), [["NOVO-B.CO", 25, 650.4, true], ["NVDA", 10, 1100, true]]);
  const tsv = "Ticker\tAntal\tKøbskurs\nAAPL\t5\t190,5\nAAPL\t5\t210,5\n";
  assert.deepEqual(parseHoldings(tsv).rows.map((x) => [x.sym, x.antal, x.kurs]), [["AAPL", 10, 200.5]], "samme papir på to linjer lægges sammen med vægtet kurs");
});

test("fri tekst: '10 NVDA 100', 'novo 25', '0,15 btc' – og vrøvl springes over", () => {
  const r = parseHoldings("10 NVDA 100\nnovo 25 650,40\n0,15 btc\nhej med dig\n");
  assert.deepEqual(r.rows.map((x) => [x.sym, x.antal, x.kurs]), [["NVDA", 10, 100], ["NOVO", 25, 650.4], ["BTC", 0.15, 0]]);
  assert.equal(r.sprunget, 1);
  assert.deepEqual(parseHoldings("").rows, []); assert.deepEqual(parseHoldings("<script>alert(1)</script>").rows, []);
});

test("import lægges oven i beholdningen uden dubletter", () => {
  const before = [{ id: "a", sym: "NVDA", antal: 10, kurs: 100 }];
  const r = mergeHoldings(before, [{ sym: "nvda", antal: 10, kurs: 200 }, { sym: "novo", antal: 25, kurs: 650 }, { sym: "", antal: 3 }, { sym: "X", antal: 0 }]);
  assert.deepEqual([r.nye, r.opdateret, r.holdings.length], [1, 1, 2]);
  assert.deepEqual([r.holdings[0].antal, r.holdings[0].kurs], [20, 150]); assert.equal(before[0].antal, 10, "originalen er uændret");
  assert.ok(r.holdings[1].id && r.holdings[1].sym === "novo");
});

test("fordeling: procent pr. papir og valuta, de små samles", () => {
  const rows = [["A", 500, "USD"], ["B", 300, "USD"], ["C", 100, "DKK"], ["D", 50, "DKK"], ["E", 30, "EUR"], ["F", 10, "DKK"], ["G", 10, "DKK"], ["H", 0, "DKK"]].map(([sym, v, valuta]) => ({ sym, navn: sym, vaerdi_dkk: v, valuta }));
  const a = allocation(rows, 4);
  assert.equal(a.total, 1000); assert.deepEqual(a.papirer.map((p) => [p.navn, p.pct]), [["A", 50], ["B", 30], ["C", 10], ["D", 5], ["3 andre", 5]]);
  assert.deepEqual(a.valuta.map((v) => [v.navn, v.pct]), [["USD", 80], ["DKK", 17], ["EUR", 3]]); assert.equal(a.top3_pct, 90);
  assert.deepEqual(allocation([{ sym: "X", mangler: true }]), { total: 0, papirer: [], valuta: [], top3_pct: 0 });
});

test("kommende regnskaber: nærmeste først, fortid og fjern fremtid væk", () => {
  const l = earningsList([{ sym: "A", dato: "2027-02-24" }, { sym: "B", dato: "2026-12-23" }, { sym: "C", dato: "2026-12-01" }, { sym: "D", dato: "2027-08-01" }, { sym: "E", dato: "" }, { sym: "F", dato: "2026-12-22" }], new Date(2026, 11, 22));
  assert.deepEqual(l.map((x) => [x.sym, x.dage]), [["F", 0], ["B", 1], ["A", 64]]);
  assert.deepEqual([inDays(0), inDays(1), inDays(5), inDays(64)], ["i dag", "i morgen", "om 5 dage", "om 9 uger"]);
});

test("sammenligning: procent fra samme start, og grafen tegner én linje pr. papir", () => {
  const s = compareSeries([{ sym: "A", punkter: [[1, 100], [2, 110], [3, 125]] }, { sym: "B", navn: "Beta", punkter: [[1, 50], [2, 45], [3, 40]] }, { sym: "C", punkter: [[1, 5]] }, { sym: "D" }]);
  assert.deepEqual(s.map((x) => [x.navn, x.slut]), [["A", 25], ["Beta", -20]]); assert.deepEqual(s[0].punkter[1], [2, 10]);
  const svg = compareSvg(s);
  assert.equal((svg.match(/<path /g) || []).length, 2); assert.match(svg, /class="zero"/); assert.match(svg, /A \+25 %, Beta -20 %/);
  assert.match(compareSvg([]), /Ingen kurser/);
  assert.doesNotMatch(compareSvg(compareSeries([{ sym: "X", navn: "<b>x</b>", punkter: [[1, 1], [2, 2]] }])), /<b>x/);
});
