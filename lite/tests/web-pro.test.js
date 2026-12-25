import { test } from "node:test";
import assert from "node:assert/strict";
import { THEMES, FONTS, THEME_FILE, applyTheme, canTheme, contrast, cssVars, roleOf, themeState, tokenize } from "../web-theme.js";
import { SECTIONS, SECTIONS_FILE, insertSection } from "../web-sections.js";
import { addPage, cleanDomain, deletePage, dnsFor, lineDiff, pageInfo, replaceAll, searchFiles, setPageInfo } from "../web-pages.js";
import { auditSite, elementAt, tags } from "../web-edit.js";
import { TEMPLATES, addCheckpoint, newProject, redo, undo } from "../web-core.js";
import { buildDoc } from "../web-preview.js";
import { ensureFx } from "../web-fx.js";

test("temaer: al tekst kan læses (WCAG AA)", () => {
  for (const t of THEMES) {
    for (const [a, b] of [["ink", "bg"], ["ink", "card"], ["ink", "soft"], ["muted", "bg"], ["muted", "card"]]) assert.ok(contrast(t[a], t[b]) >= 4.5, `${t.id} ${a}/${b} ${contrast(t[a], t[b]).toFixed(2)}`);
    assert.ok(contrast("#ffffff", t.brand) >= 4.5, `${t.id} hvid på mærkefarve ${contrast("#ffffff", t.brand).toFixed(2)}`);
    assert.ok(contrast("#1f0f08", t.hot) >= 4.5, `${t.id} mørk på hot`);
  }
});

test("roller genkendes på navnet", () => {
  for (const [n, r] of [["--bg", "bg"], ["--color-background", "bg"], ["--brand", "brand"], ["--color-primary", "brand"], ["--brand-ink", "brandInk"], ["--text-muted", "muted"], ["--ink", "ink"], ["--border-color", "line"], ["--border-radius", "radius"], ["--r", "radius"], ["--accent2", "hot"], ["--card", "card"]]) assert.equal(roleOf(n, "#fff"), r, n);
  assert.equal(roleOf("--gap", "12px"), null); assert.equal(roleOf("--brand", "12px"), null);
});

test("tema på og af: siden kommer tilbage til sit eget udseende", () => {
  for (const k of ["landing", "firma", "premium"]) {
    const p = newProject("x", k), html0 = p.files["index.html"]; assert.ok(canTheme(p.files), k);
    assert.ok(applyTheme(p.files, { theme: "guld", font: "klassisk", radius: "26" }));
    assert.deepEqual(themeState(p.files), { theme: "guld", font: "klassisk", radius: "26" });
    assert.match(p.files[THEME_FILE], /--bg: #0f0e0b/); assert.match(p.files["index.html"], /tema\.css">\n<\/head>/);
    assert.equal(p.files["index.html"].match(/tema\.css/g).length, 1); applyTheme(p.files, { theme: "hav" }); assert.equal(p.files["index.html"].match(/tema\.css/g).length, 1);
    applyTheme(p.files, { theme: "egen", font: "egen", radius: "egen" });
    assert.ok(!p.files[THEME_FILE]); assert.equal(p.files["index.html"], html0);
    for (const c of Object.values(p.files)) assert.doesNotMatch(c, /var\(--jx-card, var\(--jx/);
  }
  assert.equal(tokenize("a{background: #fff; color: #111}"), "a{background: var(--jx-card, #fff); color: var(--jx-ink, #111)}");
  assert.equal(tokenize(tokenize("a{background:#fff}")), tokenize("a{background:#fff}"));
  assert.ok(!canTheme({ "a.css": "body{background:red}" })); assert.ok(cssVars({ "a.css": ":root{--x:1px}" }).has("--x"));
  assert.ok(FONTS.every((f) => !/https?:|@import/.test((f.body || "") + (f.head || ""))));
});

test("sektioner: alle kan indsættes, er velformede og bruger sidens farver", () => {
  for (const [k, s] of Object.entries(SECTIONS)) {
    const p = newProject("x", "landing"), n = tags(p.files["index.html"]).length, pos = insertSection(p.files, "index.html", k); ensureFx(p.files);
    const h = p.files["index.html"]; assert.ok(pos > 0, k); assert.ok(h.includes(s.html.slice(0, 12))); assert.ok(h.indexOf('class="jx') < h.indexOf("</main>"));
    assert.equal(tags(h).filter((t) => !t.self && !t.close).length, tags(h).filter((t) => t.close).length, k + ": alle tags lukkes"); assert.ok(tags(h).length > n);
    assert.equal(h.match(/sektioner\.css/g).length, 1); assert.deepEqual(buildDoc(p.files).warnings, []);
    assert.equal((h.match(/id="kontakt"/g) || []).length, 1, k); assert.doesNotMatch(s.html, /lorem/i);
  }
  const p = newProject("x", "landing"); insertSection(p.files, "index.html", "faq"); assert.match(p.files[SECTIONS_FILE], /var\(--jx-brand, var\(--brand/);
});

test("sektion efter det valgte element", () => {
  const p = newProject("x", "landing"), h = p.files["index.html"], off = h.indexOf("<h3>Kontorrengøring");
  const pos = insertSection(p.files, "index.html", "tal", off), n = p.files["index.html"];
  assert.ok(n.indexOf('class="jx jx-nums') > n.indexOf('id="ydelser"')); assert.ok(n.indexOf('class="jx jx-nums') < n.indexOf('id="priser"'));
  assert.equal(n.slice(pos, pos + 8), "<section"); assert.match(elementAt(n, pos).attrs.class, /jx-nums/);
});

test("ny side: samme top og bund, link i menuen, og den kan slettes igen", () => {
  for (const k of ["landing", "firma", "premium"]) {
    const p = newProject("x", k), before = p.files["index.html"], path = addPage(p.files, "Om os & holdet");
    assert.equal(path, "om-os-holdet.html"); const h = p.files[path];
    assert.match(h, /<h1>Om os &amp; holdet<\/h1>/); assert.match(h, /<footer/); assert.match(h, /<header/); assert.match(p.files["index.html"], /<a[^>]*href="om-os-holdet\.html">Om os &amp; holdet<\/a>/, k);
    assert.equal(tags(h).filter((t) => !t.self && !t.close).length, tags(h).filter((t) => t.close).length);
    assert.ok(!auditSite(p.files).issues.some((x) => x.id === "link"), JSON.stringify(auditSite(p.files).issues)); assert.doesNotMatch(h, /href="#(ydelser|priser)"/);
    assert.doesNotMatch(h, /src="script\.js"/, k + ": forsidens script må ikke følge med, når det mangler sine elementer");
    assert.equal(addPage(p.files, "Om os & holdet"), null); assert.ok(deletePage(p.files, path)); assert.equal(p.files["index.html"], before); assert.ok(!deletePage(p.files, "index.html"));
  }
});

test("titel og beskrivelse", () => {
  const h = setPageInfo("<html><head><title>a</title></head></html>", { title: "Pris & \"tid\" $1", desc: 'Vi "gør" det' });
  assert.deepEqual(pageInfo(h), { title: 'Pris & "tid" $1', desc: 'Vi "gør" det' }); assert.equal(setPageInfo(h, pageInfo(h)), h);
});

test("søg, erstat, forskelle", () => {
  const f = { "a.html": "Hej\nhej igen", "b.css": "x", "i.png": "data:hej", "fx.js": "hej" };
  assert.deepEqual(searchFiles(f, "hej").map((x) => [x.path, x.line]), [["a.html", 1], ["a.html", 2]]); assert.equal(replaceAll(f, "hej", "$&"), 1); assert.equal(f["a.html"], "Hej\n$& igen"); assert.equal(f["i.png"], "data:hej");
  assert.deepEqual(lineDiff("a\nb\nc\nd\ne\nf", "a\nb\nc\nX\ne\nf", 1).map((l) => l.t + l.s), [" c", "-d", "+X", " e"]); assert.deepEqual(lineDiff("a", "a"), []);
  assert.equal(lineDiff("1\n2\n3\n4\n5\n6\n7\n8", "0\n2\n3\n4\n5\n6\n7\n9", 1).filter((l) => l.t === "…").length, 1);
});

test("fortryd og gentag; en ny ændring rydder gentag", () => {
  const p = { files: { a: "1" } }; addCheckpoint(p, "et"); p.files.a = "2"; addCheckpoint(p, "to"); p.files.a = "3";
  assert.equal(undo(p), "to"); assert.equal(p.files.a, "2"); assert.equal(undo(p), "et"); assert.equal(p.files.a, "1"); assert.equal(undo(p), "");
  assert.equal(redo(p), "et"); assert.equal(p.files.a, "2"); addCheckpoint(p, "ny"); assert.equal(redo(p), ""); assert.equal(undo(p), "ny");
});

test("eget domæne", () => {
  assert.equal(cleanDomain("https://www.Firma.dk/side"), "www.firma.dk"); assert.equal(cleanDomain("x"), ""); assert.equal(cleanDomain("a.github.io"), ""); assert.equal(cleanDomain("a b.dk"), "");
  assert.equal(dnsFor("firma.dk", "ReneGardos").filter((r) => r.type === "A").length, 4); assert.deepEqual(dnsFor("www.firma.dk", "ReneGardos"), [{ type: "CNAME", name: "www", value: "renegardos.github.io" }]);
});
