// Chattens tekstvisning: indlejrede lister, telefon/mail/adresse som links og dag-overskrifter.
import test from "node:test";
import assert from "node:assert/strict";
import { md, dayLabel, daySeps } from "../md.js";

test("flade lister er som før", () => {
  assert.equal(md("- a\n- b"), "<ul><li>a</li><li>b</li></ul>");
  assert.equal(md("1. a\n2. b"), "<ol><li>a</li><li>b</li></ol>");
  assert.equal(md("3. a"), '<ol start="3"><li>a</li></ol>');
  assert.equal(md("- [x] klar\n- [ ] mangler"), '<ul class="tasks"><li><span class="tick on"></span>klar</li><li><span class="tick"></span>mangler</li></ul>');
  assert.equal(md("- a\n\ntekst"), "<ul><li>a</li></ul><p>tekst</p>");
});
test("lister inde i lister følger indrykningen", () => {
  assert.equal(md("1. Tag\n   - tegl\n   - lægter\n2. Bad"), "<ol><li>Tag<ul><li>tegl</li><li>lægter</li></ul></li><li>Bad</li></ol>");
  assert.equal(md("- a\n  - b\n    - c\n- d"), "<ul><li>a<ul><li>b<ul><li>c</li></ul></li></ul></li><li>d</li></ul>");
  assert.equal(md("- a\n1. b"), "<ul><li>a</li></ul><ol><li>b</li></ol>");
});
test("en tom linje mellem punkter deler ikke listen, og indrykket tekst hører til punktet", () => {
  assert.equal(md("1. a\n\n2. b\n\n3. c"), "<ol><li>a</li><li>b</li><li>c</li></ol>");
  assert.equal(md("1. Titel\n   forklaring\n2. Næste"), "<ol><li>Titel<br>forklaring</li><li>Næste</li></ol>");
  assert.equal(md("- a\n\n---\n"), "<ul><li>a</li></ul><hr>");
});
test("telefonnumre og mail kan trykkes på", () => {
  assert.match(md("**Telefon:** +45 97 12 01 23 (97 12 01 23)"), /<a class="tel" href="tel:\+4597120123">\+45 97 12 01 23<\/a> \(<a class="tel" href="tel:\+4597120123">97 12 01 23<\/a>\)/);
  assert.match(md("Ring på +4597120123."), /href="tel:\+4597120123">\+4597120123<\/a>\./);
  assert.match(md("Skriv til info@pizza.dk i dag"), /<a href="mailto:info@pizza\.dk">info@pizza\.dk<\/a> i dag/);
  for (const t of ["CVR 12345678", "Pris 12 34 56 78 90 kr", "1 250 000 kr", "kl. 16 00 20 30 12", "2026 12 26", "`97 12 01 23`", "https://a.dk/97 12"]) assert.doesNotMatch(md(t), /tel:/, t);
  assert.equal((md("[ring](https://a.dk/+4597120123)").match(/<a /g) || []).length, 1, "links røres ikke");
});
test("en adresselinje åbner i Kort", () => {
  const h = md("- **Adresse:** Østergade 45, 7430 Ikast");
  assert.match(h, /<strong>Adresse:<\/strong> <a href="https:\/\/maps\.apple\.com\/\?q=%C3%98stergade%2045%2C%207430%20Ikast"[^>]*>Østergade 45, 7430 Ikast<\/a>/);
  assert.doesNotMatch(md("Adresse: ukendt"), /maps\.apple/);
  assert.doesNotMatch(md("Adresse: se https://a.dk/1"), /maps\.apple/);
  assert.ok(!md("Adresse: <script>1</script> vej 2").includes("<script>"));
});
test("dag-overskrifter", () => {
  const now = new Date(2026, 11, 26, 12, 0).getTime(), t = (d, h = 10) => new Date(2026, 11, d, h).getTime();
  assert.equal(dayLabel(t(26), now), "I dag"); assert.equal(dayLabel(t(25, 23), now), "I går");
  assert.match(dayLabel(t(23), now), /23\. december/); assert.match(dayLabel(new Date(2025, 4, 2).getTime(), now), /2025/);
  assert.equal(daySeps([{ ts: t(26) }, { ts: t(26, 11) }], now).size, 0, "en samtale fra i dag får ingen overskrift");
  assert.deepEqual([...daySeps([{ ts: t(25) }, { ts: t(25, 11) }, {}, { ts: t(26) }], now)], [[0, "I går"], [3, "I dag"]]);
  assert.deepEqual([...daySeps([{ ts: t(25) }], now)], [[0, "I går"]]);
});

test("formler vises som matematik i stedet for rå LaTeX", async () => {
  const { tex } = await import("../md.js");
  assert.equal(tex("U = \\frac{1}{R_{si} + R + R_{se}}"), 'U = <span class="frac"><span>1</span><span>R<sub>si</sub> + R + R<sub>se</sub></span></span>');
  assert.equal(tex("A = 12{,}5 \\times 4 = 50\\,\\text{m}^2"), "A = 12,5 × 4 = 50 m<sup>2</sup>");
  assert.equal(tex("\\sqrt{a^2+b^2} \\approx 5 \\cdot \\pi"), '√<span class="rad">a<sup>2</sup>+b<sup>2</sup></span> ≈ 5 · π');
  assert.equal(tex("M_{Ed} \\leq M_{Rd},\\ 30^\\circ"), "M<sub>Ed</sub> ≤ M<sub>Rd</sub>, 30°");
  assert.ok(!tex("<img src=x onerror=1> \\frac{<b>}{2}").includes("<img") && !tex("\\frac{<b>}{2}").includes("<b>"));
  const h = md("Varmetabet er \\(Q = U \\cdot A \\cdot \\Delta T\\) for væggen.\n\n\\[ q = \\frac{g \\cdot l^2}{8} \\]\n\nKoster $5 og $6. Men $x^2 = 4$ er en formel. `$a_b$` er kode.");
  assert.match(h, /er <span class="math">Q = U · A · Δ T<\/span> for væggen/);
  assert.match(h, /<div class="math">q = <span class="frac"><span>g · l<sup>2<\/sup><\/span><span>8<\/span><\/span><\/div>/);
  assert.match(h, /Koster \$5 og \$6\./); assert.match(h, /<span class="math">x<sup>2<\/sup> = 4<\/span>/); assert.match(h, /<code>\$a_b\$<\/code>/);
  assert.doesNotMatch(h, /\\\(|\\\[|\u0001|<p><div/);
  assert.match(md("```\n\\(x\\)\n```"), /\\\(x\\\)/, "kodeblokke røres ikke");
});
test("m2 og m3 skrives pænt", () => {
  assert.match(md("Huset er 250 m2, rummer 600 m3 og koster 12.000 kr./m2."), /250 m², rummer 600 m³ og koster 12\.000 kr\.\/m²\./);
  for (const t of ["model m2x", "`25 m2`", "https://a.dk/25m2", "side 2"]) assert.doesNotMatch(md(t), /[²³]/, t);
});
test("tabeller kan kopieres til regneark", async () => {
  const { rowsToTsv, rowsToCsv } = await import("../md.js");
  const rows = [["Post", "Pris"], ["Tag; tegl", '25 "nye"'], ["Bad\nnyt", 185000]];
  assert.equal(rowsToTsv(rows), 'Post\tPris\nTag; tegl\t25 "nye"\nBad nyt\t185000');
  assert.equal(rowsToCsv(rows), 'Post;Pris\r\n"Tag; tegl";"25 ""nye"""\r\nBad nyt;185000');
});

test("kodeblokke kan hentes som fil, lange beskeder foldes, og svar kan tilpasses", async () => {
  const { codeFileName, isLongText, TUNE } = await import("../md.js");
  assert.equal(codeFileName("Python"), "kode.py"); assert.equal(codeFileName("tsx"), "kode.tsx"); assert.equal(codeFileName(""), "kode.txt"); assert.equal(codeFileName('"><x'), "kode.txt");
  const done = md("```js\nlet a = 1;\n```"), open = md("```js\nlet a = 1;");
  assert.match(done, /<div class="cb-head"><span>JavaScript<\/span>.*data-dlcode="kode\.js".*data-copycode/);
  assert.doesNotMatch(open, /data-dlcode/, "ingen Hent, mens svaret skrives"); assert.match(open, /data-copycode/);
  assert.equal(isLongText("kort besked"), false); assert.equal(isLongText("x".repeat(701)), true); assert.equal(isLongText("a\n".repeat(13)), true);
  assert.ok(TUNE.length >= 5 && TUNE.every(([k, t]) => k.length < 16 && /seneste svar/.test(t)));
});

test("oversigt over samtalen: spørgsmål og gemte svar", async () => {
  const { outline, wantsOutline } = await import("../md.js");
  const msgs = [{ role: "user", content: "Hvad koster et nyt tag på 180 m2?", ts: 1 }, { role: "assistant", content: "**Ca. 252.000 kr.**\n```js\nx\n```\n{\"tool\":\"web_search\",\"q\":\"tag\"}", ts: 2, pin: true },
    { role: "calc", calc: {} }, { role: "user", content: "   ", ts: 3 }, { role: "assistant", content: "Ikke gemt", ts: 4 }, { role: "user", content: "ord ".repeat(60), ts: 5 }];
  const o = outline(msgs);
  assert.deepEqual(o.map((x) => [x.i, x.kind]), [[0, "q"], [1, "pin"], [5, "q"]]);
  assert.equal(o[1].text, "Ca. 252.000 kr."); assert.ok(o[2].text.length <= 92 && o[2].text.endsWith("…"));
  assert.equal(wantsOutline(o), true, "et gemt svar er nok");
  assert.equal(wantsOutline(outline(msgs.filter((m) => !m.pin))), false, "en kort samtale får ingen oversigt");
  assert.equal(wantsOutline(outline(Array.from({ length: 5 }, (_, k) => ({ role: "user", content: "spørgsmål " + k })))), true);
});
