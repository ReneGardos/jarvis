import { test } from "node:test";
import assert from "node:assert/strict";
import { unzip, readBytes, docxText, rtfText, odfText, parseNum, tableStats, parseCsv, csvWithStats, chunkDoc, pickExcerpts, excelDate, isDocument, DOC_RULE } from "../docread.js";

// Lille zip-skriver til testene (deflate via CompressionStream, ligesom rigtige Office-filer)
async function zip(files) {
  const enc = new TextEncoder(), local = [], central = [];
  let off = 0;
  for (const [name, text] of Object.entries(files)) {
    const raw = enc.encode(text);
    const data = new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream("deflate-raw"))).arrayBuffer());
    const n = enc.encode(name);
    const h = new DataView(new ArrayBuffer(30)); h.setUint32(0, 0x04034b50, true); h.setUint16(8, 8, true); h.setUint32(18, data.length, true); h.setUint32(22, raw.length, true); h.setUint16(26, n.length, true);
    const c = new DataView(new ArrayBuffer(46)); c.setUint32(0, 0x02014b50, true); c.setUint16(10, 8, true); c.setUint32(20, data.length, true); c.setUint32(24, raw.length, true); c.setUint16(28, n.length, true); c.setUint32(42, off, true);
    local.push(new Uint8Array(h.buffer), n, data); central.push(new Uint8Array(c.buffer), n);
    off += 30 + n.length + data.length;
  }
  const csize = central.reduce((s, x) => s + x.length, 0);
  const e = new DataView(new ArrayBuffer(22)); e.setUint32(0, 0x06054b50, true); e.setUint16(8, central.length / 2, true); e.setUint16(10, central.length / 2, true); e.setUint32(12, csize, true); e.setUint32(16, off, true);
  return new Uint8Array(await new Blob([...local, ...central, new Uint8Array(e.buffer)]).arrayBuffer());
}

const DOCX = `<?xml version="1.0"?><w:document xmlns:w="x"><w:body>
<w:p><w:pPr><w:pStyle w:val="Title"/></w:pPr><w:r><w:t>Entreprisekontrakt</w:t></w:r></w:p>
<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>1. Parter</w:t></w:r></w:p>
<w:p><w:r><w:t xml:space="preserve">Bygherre: René </w:t></w:r><w:r><w:t>&amp; Co</w:t></w:r><w:r><w:tab/><w:t>slut</w:t></w:r></w:p>
<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/></w:numPr></w:pPr><w:r><w:t>Punkt</w:t></w:r></w:p>
<w:p/>
<w:tbl><w:tblPr/><w:tr><w:tc><w:p><w:r><w:t>Post</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>Beløb</w:t></w:r></w:p></w:tc></w:tr>
<w:tr><w:tc><w:p><w:r><w:t>Fundament</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>125.000 kr.</w:t></w:r></w:p></w:tc></w:tr></w:tbl>
<w:sectPr/></w:body></w:document>`;

test("Word: overskrifter, punkter, tabeller og danske tegn", async () => {
  const r = await readBytes("kontrakt.docx", await zip({ "word/document.xml": DOCX, "word/styles.xml": "<x/>" }));
  assert.equal(r.kind, "docx");
  assert.equal(r.text, "# Entreprisekontrakt\n\n# 1. Parter\n\nBygherre: René & Co\tslut\n\n- Punkt\n\n| Post | Beløb |\n| Fundament | 125.000 kr. |");
  assert.equal(docxText("<w:body><w:p><w:r><w:t>&#230;&#xf8;</w:t></w:r></w:p></w:body>"), "æø");
});

test("Excel: ark i rigtig rækkefølge, delte tekster, datoer, skjulte ark springes over, nøgletal regnes præcist", async () => {
  const files = {
    "xl/workbook.xml": `<workbook><sheets><sheet name="Budget" sheetId="1" r:id="rId1"/><sheet name="Skjult" sheetId="2" state="hidden" r:id="rId2"/><sheet name="Noter &amp; mere" sheetId="3" r:id="rId3"/></sheets></workbook>`,
    "xl/_rels/workbook.xml.rels": `<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Target="worksheets/sheet2.xml"/><Relationship Id="rId3" Target="/xl/worksheets/sheet3.xml"/></Relationships>`,
    "xl/sharedStrings.xml": `<sst><si><t>Post</t></si><si><t>Beløb</t></si><si><r><t>Tøm</t></r><r><t>rer</t></r></si><si><t>Dato</t></si></sst>`,
    "xl/styles.xml": `<styleSheet><numFmts><numFmt numFmtId="164" formatCode="dd/mm/yyyy"/></numFmts><cellXfs count="2"><xf numFmtId="0"/><xf numFmtId="164"/></cellXfs></styleSheet>`,
    "xl/worksheets/sheet1.xml": `<worksheet><sheetData>
      <row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="s"><v>3</v></c></row>
      <row r="2"><c r="A2" t="s"><v>2</v></c><c r="B2"><v>1500.5</v></c><c r="C2" s="1"><v>46402</v></c></row>
      <row r="4"><c r="A4" t="inlineStr"><is><t>Murer</t></is></c><c r="B4"><v>2.125</v></c></row>
      <row r="5"><c r="A5" t="str"><v>I alt</v></c><c r="C5" t="b"><v>1</v></c></row></sheetData></worksheet>`,
    "xl/worksheets/sheet2.xml": `<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>hemmelig</t></is></c></row></sheetData></worksheet>`,
    "xl/worksheets/sheet3.xml": `<worksheet><sheetData><row r="1"><c r="B1" t="inlineStr"><is><t>Æble</t></is></c></row></sheetData></worksheet>`,
  };
  const r = await readBytes("budget.xlsx", await zip(files));
  assert.match(r.text, /^## Ark: Budget \(4 rækker × 3 kolonner\)/);
  assert.match(r.text, /"Beløb": 2 tal · sum 1\.502,63 · gennemsnit 751,31 · min 2,13 · maks 1\.500,5/);
  assert.match(r.text, /Tømrer \| 1500,5 \| 2027-01-15/);
  assert.match(r.text, /Murer \| 2,125 \| /);
  assert.match(r.text, /I alt \|  \| SAND/);
  assert.match(r.text, /## Ark: Noter & mere[\s\S]*\| Æble/);
  assert.doesNotMatch(r.text, /hemmelig/);
  assert.equal(excelDate(46402), "2027-01-15");
});

test("PowerPoint: dias i talrækkefølge med noter", async () => {
  const slide = (t) => `<p:sld><a:p><a:r><a:t>${t}</a:t></a:r></a:p><a:p><a:r><a:t>Punkt</a:t></a:r><a:r><a:t> to</a:t></a:r></a:p></p:sld>`;
  const r = await readBytes("p.pptx", await zip({ "ppt/slides/slide10.xml": slide("Ti"), "ppt/slides/slide2.xml": slide("To"), "ppt/notesSlides/notesSlide2.xml": "<a:t>Husk</a:t><a:t>2</a:t>" }));
  assert.equal(r.pages, 2);
  assert.equal(r.text, "[Dias 2]\nTo\nPunkt to\n(Noter: Husk 2)\n\n[Dias 10]\nTi\nPunkt to");
});

test("OpenDocument og RTF", async () => {
  const odt = `<office:document-content><office:body><office:text><text:h>Titel</text:h><text:p>A<text:tab/>B<text:s text:c="2"/>C &amp; D</text:p><table:table><table:table-row><table:table-cell><text:p>x</text:p><text:p>y</text:p></table:table-cell><table:table-cell><text:p>z</text:p></table:table-cell><table:table-cell table:number-columns-repeated="3"/></table:table-row></table:table></office:text></office:body></office:document-content>`;
  assert.equal(odfText(odt), "Titel\nA\tB  C & D\nx y | z");
  assert.equal((await readBytes("k.odt", await zip({ "content.xml": odt }))).text, "Titel\nA\tB  C & D\nx y | z");
  const rtf = String.raw`{\rtf1\ansi\uc1{\fonttbl{\f0 Arial;}}{\*\generator Word;}{\info{\title Hemmelig}}\pard Bygherre: Ren\'e9 G\u248\'f8r {\b fed}\par Pris\tab 125.000 kr.\par\intbl A\cell B\cell\row ` + "\\u8211? slut\\}}";   // \u-escapes skrives uden String.raw
  assert.equal(rtfText(rtf), "Bygherre: René Gør fed\nPris\t125.000 kr.\nA | B\n– slut}");
});

test("ødelagte og gamle filer giver en forståelig fejl", async () => {
  await assert.rejects(readBytes("x.docx", new Uint8Array([1, 2, 3, 4, 5])), /ikke en gyldig Office-fil/);
  await assert.rejects(unzip(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0, 0])), /kodeordsbeskyttet eller i et gammelt format/);
  await assert.rejects(readBytes("x.docx", await zip({ "andet.xml": "<x/>" })), /mangler sit indhold/);
  assert.ok(isDocument({ name: "A.PDF" }) && isDocument({ name: "x", type: "application/pdf" }) && isDocument({ name: "b.xlsx" }));
  assert.ok(!isDocument({ name: "noter.txt" }) && !isDocument({ name: "gammel.doc" }));
});

test("tal på dansk og engelsk", () => {
  const cases = { "1.234,50": 1234.5, "1234.5": 1234.5, "1.200": 1200, "kr. 1.200": 1200, "125.000 kr.": 125000, "12 %": 12, "2,5": 2.5, "1,234,567": 1234567, "-3,5": -3.5, "1 200,-": 1200, "abc": null, "": null, "12-01-2027": null, "1.2.3": 123 };
  for (const [s, n] of Object.entries(cases)) assert.equal(parseNum(s), n, s);
});

test("CSV: skilletegn gættes, citationstegn håndteres, nøgletal foran teksten", () => {
  assert.deepEqual(parseCsv('a;b\n"x;y";2\n"sagde ""hej""";3'), [["a", "b"], ["x;y", "2"], ['sagde "hej"', "3"]]);
  assert.deepEqual(parseCsv("a,b\r\n1,2"), [["a", "b"], ["1", "2"]]);
  const t = csvWithStats("s.csv", "Navn;Timer;Note\nAnne;7,5;ok\nBo;8;\nCarl;6,25;x");
  assert.match(t, /^Nøgletal[\s\S]*"Timer": 3 tal · sum 21,75 · gennemsnit 7,25 · min 6,25 · maks 8\n\nNavn;Timer/);
  assert.doesNotMatch(t, /"Navn"|"Note"/);
  assert.equal(csvWithStats("x.csv", "kun tekst\nher"), "kun tekst\nher");
  assert.equal(tableStats([["a"]]), "");
});

// ---------------- Lange dokumenter ----------------
const pages = (n, fn) => Array.from({ length: n }, (_, i) => `[Side ${i + 1}]\n${fn(i + 1)}`).join("\n\n");
const filler = (p) => `Afsnit om almindelige forhold på side ${p}. `.repeat(30);

test("bidder husker side og er ikke for store", () => {
  const ch = chunkDoc(pages(5, filler));
  assert.ok(ch.length >= 5);
  assert.equal(ch[0].label, "s. 1"); assert.equal(ch.at(-1).label, "s. 5");
  assert.ok(ch.every((c) => c.text.length <= 2100));
  assert.equal(chunkDoc("## Ark: Budget (2 rækker)\na | b")[0].label, "ark Budget");
});

test("korte dokumenter sendes helt; lange får begyndelsen + de dele, der matcher spørgsmålet", () => {
  const short = { name: "kort.pdf", kind: "pdf", pages: 1, text: "[Side 1]\nHej" };
  const s = pickExcerpts([short], "hvad står der?", 9000);
  assert.equal(s.partial, false);
  assert.equal(s.text, "=== Dokument: kort.pdf (1 sider) ===\n[Side 1]\nHej");

  const long = { name: "kontrakt.pdf", kind: "pdf", pages: 40, text: pages(40, (p) => p === 1 ? "Entreprisekontrakt mellem René og Byg ApS. " + filler(1) : p === 27 ? "Dagbod: Ved forsinkelse betales en dagbod på 0,5 promille af entreprisesummen. " + filler(27) : filler(p)) };
  const r = pickExcerpts([long], "Hvor stor er dagboden ved forsinkelse?", 6000);
  assert.ok(r.partial);
  assert.ok(r.text.length <= 6000 + 600, String(r.text.length));
  assert.match(r.text, /^=== Dokument: kontrakt\.pdf \(40 sider\) – uddrag ===/);
  assert.match(r.text, /Entreprisekontrakt mellem René/);             // begyndelsen er altid med
  assert.match(r.text, /\(s\. 27\) Dagbod: Ved forsinkelse/);           // det relevante afsnit, med side
  assert.match(r.text, /\[…\]/);
  // rækkefølgen i dokumentet bevares
  assert.ok(r.text.indexOf("Entreprisekontrakt") < r.text.indexOf("Dagbod"));
});

test("analyse af et langt dokument: dele fra hele dokumentet, ikke kun starten", () => {
  const long = { name: "rapport.pdf", kind: "pdf", pages: 60, text: pages(60, filler) };
  const r = pickExcerpts([long], "Analysér dokumentet", 9000);
  const seen = [...r.text.matchAll(/\(s\. (\d+)\)/g)].map((m) => +m[1]);
  assert.ok(seen.includes(1));
  assert.ok(Math.max(...seen) > 40, `seneste side: ${Math.max(...seen)}`);
  assert.ok(seen.some((p) => p > 15 && p < 40));
  assert.ok(r.text.length <= 9000 + 600);
});

test("flere dokumenter: alle kommer med, og budgettet holdes", () => {
  const a = { name: "a.docx", kind: "docx", text: "Tilbud fra Murer A. " + "Pris og betingelser. ".repeat(600) };
  const b = { name: "b.docx", kind: "docx", text: "Tilbud fra Murer B. " + "Pris og betingelser. ".repeat(600) };
  const r = pickExcerpts([a, b], "Sammenlign de to tilbud", 8000);
  assert.match(r.text, /Dokument: a\.docx[\s\S]*Tilbud fra Murer A[\s\S]*Dokument: b\.docx[\s\S]*Tilbud fra Murer B/);
  assert.ok(r.text.length <= 8000 + 800);
  assert.deepEqual(pickExcerpts([], "x"), { text: "", partial: false });
  assert.match(DOC_RULE, /Hovedpunkter/);
});

test("spørgsmål om en bestemt side henter netop den side", () => {
  const long = { name: "r.pdf", kind: "pdf", pages: 30, text: pages(30, (p) => (p === 17 ? "Særlige vilkår her. " : "") + filler(p)) };
  for (const q of ["Hvad står der på side 17?", "forklar s. 17", "Analysér side 17"]) assert.match(pickExcerpts([long], q, 4500).text, /\(s\. 17\) Særlige vilkår/, q);
  const deck = { name: "p.pptx", kind: "pptx", pages: 12, text: Array.from({ length: 12 }, (_, i) => `[Dias ${i + 1}]\n${i === 2 ? "Budskab tre. " : ""}${filler(i)}`).join("\n\n") };
  assert.match(pickExcerpts([deck], "Hvad handler dias tre om?", 4500).text, /\(dias 3\) Budskab tre/);
});
