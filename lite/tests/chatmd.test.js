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
