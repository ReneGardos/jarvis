import { test } from "node:test";
import assert from "node:assert/strict";
import { annotate, elementAt, setText, setAttr, setStyle, setFx, removeEl, duplicateEl, moveEl, parentOf, tags, applyPatch, auditSite, autoFix, animatePage, PATCH_MIN } from "../web-edit.js";
import { EFFECTS, FX_JS, FX_FILES, toggleFx, cleanFx, ensureFx } from "../web-fx.js";
import { TEMPLATES, newProject, fileMessages, filesOverview, parsePlan } from "../web-core.js";
import { buildDoc } from "../web-preview.js";

const H = `<!doctype html><html><head><title>a<b</title></head><body>\n<!-- <h1>nej</h1> -->\n<h1 class="x" title="a > b">Hej</h1>\n<div id="d"><p>Et</p><p>To <b>fed</b></p><img src="a.png"></div>\n<script>const s = "<p>nej</p>";</script></body></html>`;
const at = (h, s) => h.indexOf(s);

test("annotate: elementer får deres position; head, scripts og kommentarer røres ikke", () => {
  const a = annotate(H);
  assert.match(a, new RegExp(`<h1 data-jw="${at(H, '<h1 class')}" class="x" title="a > b">`));
  assert.match(a, /const s = "<p>nej<\/p>"/); assert.match(a, /<!-- <h1>nej<\/h1> -->/); assert.doesNotMatch(a, /<(html|head|title|script) data-jw/);
  assert.equal(a.replace(/ data-jw="\d+"/g, ""), H);
});

test("tekst, attributter og stil rettes præcis dét sted", () => {
  const o = at(H, "<h1 class");
  assert.match(setText(H, o, "A & <B>"), /<h1 class="x" title="a > b">A &amp; &lt;B&gt;<\/h1>/);
  assert.equal(setText(H, at(H, "<p>To"), "x"), H, "et element med andre elementer i må ikke få sin tekst overskrevet");
  assert.match(setAttr(H, o, "class", 'y"z'), /class="y&quot;z" title="a > b"/);
  assert.equal(setAttr(setAttr(H, o, "data-fx", "words"), o, "data-fx", null), H);
  assert.equal(setAttr('<a title="x href=1 y" href="u">t</a>', 0, "href", "v"), '<a title="x href=1 y" href="v">t</a>');
  const s = setStyle(setStyle(H, o, "color", "red"), o, "font-size", "20px;x{");
  assert.equal(elementAt(s, o).attrs.style, "color: red; font-size: 20pxx");
  assert.equal(setStyle('<b style="background: url(data:a;b,c); color: red">t</b>', 0, "color", null), '<b style="background: url(data:a;b,c)">t</b>');
  assert.equal(elementAt("<p>ulukket", 0), null); assert.equal(setText("<p>ulukket", 0, "x"), "<p>ulukket");
});

test("slet, kopiér, flyt og find forælder", () => {
  const a = at(H, "<p>Et"), b = at(H, "<p>To");
  assert.ok(!removeEl(H, a).includes("<p>Et</p>")); assert.equal(removeEl(H, at(H, "<body")), H);
  assert.equal(duplicateEl(H, a).split("<p>Et</p>").length, 3);
  assert.doesNotMatch(duplicateEl(H, at(H, "<div")).slice(at(H, "<script")), /id="d"[\s\S]*id="d"/);
  const m = moveEl(H, b, -1);
  assert.ok(m.html.indexOf("<p>To") < m.html.indexOf("<p>Et")); assert.equal(elementAt(m.html, m.off).text, "To fed");
  const d = moveEl(H, a, 1); assert.equal(elementAt(d.html, d.off).text, "Et"); assert.equal(d.html, m.html);
  assert.equal(moveEl(H, a, -1).html, H); assert.equal(parentOf(H, b), at(H, "<div")); assert.equal(parentOf(H, at(H, "<body")), null);
});

test("effekter: én pr. gruppe, ukendte afvises, biblioteket tilføjes kun når det bruges", () => {
  assert.equal(toggleFx("reveal", "zoom"), "zoom"); assert.equal(toggleFx("reveal", "tilt"), "reveal tilt"); assert.equal(toggleFx("reveal tilt", "tilt"), "reveal");
  assert.deepEqual(cleanFx("reveal <x> onclick"), ["reveal"]);
  assert.match(setFx(H, at(H, "<h1 class"), "words"), /data-fx="words"/);
  const f = { "index.html": H, "u/b.html": '<html><head></head><body><h2 data-fx="reveal">x</h2></body></html>' };
  assert.deepEqual(ensureFx({ "index.html": H }), []);
  assert.deepEqual(ensureFx(f), ["u/b.html", ...FX_FILES]);
  assert.match(f["u/b.html"], /href="\.\.\/fx\.css"/); assert.match(f["u/b.html"], /<script src="\.\.\/fx\.js"><\/script>\n<\/body>/);
  assert.deepEqual(ensureFx(f), [], "gentagelse ændrer intet");
  new Function(FX_JS);
  for (const e of EFFECTS) assert.ok(FX_JS.includes(`"${e.id}"`) || f["fx.css"].includes(`"${e.id}"`), e.id);
});

test("små rettelser i store filer: præcis, tåler indrykning, gætter aldrig", () => {
  const code = "a {\n    color: red;\n}\nb {\n  x: 1;\n}\nc {\n  x: 1;\n}\n";
  const r = applyPatch(code, "@@FIND\ncolor: red;\n@@NY\ncolor: blue;\n@@SLUT\n@@FIND\n  x: 1;\n@@NY\n  x: 2;\n@@SLUT");
  assert.equal(r.applied, 1); assert.equal(r.failed.length, 1); assert.match(r.code, /color: blue/); assert.doesNotMatch(r.code, /x: 2/);
  const q = applyPatch(code, "@@FIND\n a {\ncolor: red;\n@@NY\na {\n    color: green;\n@@SLUT");
  assert.equal(q.applied, 1); assert.match(q.code, /^a \{\n    color: green;\n\}/);
  assert.equal(applyPatch("x $& y", "@@FIND\n$&\n@@NY\n$1$&\n@@SLUT").code, "x $1$& y");
  assert.equal(applyPatch(code, "```css\nhele filen\n```").total, 0);
  const p = newProject("x", "tom"); p.files["style.css"] = "/* */\n".repeat(PATCH_MIN / 5);
  const it = { path: "style.css", action: "edit" }, plan = { summary: "", files: [it] };
  assert.match(fileMessages(p, plan, it, "x")[0].content, /@@FIND/); assert.doesNotMatch(fileMessages(p, plan, it, "x", { patch: false })[0].content, /@@FIND/);
});

test("animationsbiblioteket fylder ikke i prompten og kan ikke planlægges overskrevet", () => {
  const p = newProject("x", "premium");
  assert.ok(p.files["fx.js"]); assert.doesNotMatch(filesOverview(p.files), /fx\.js/);
  assert.deepEqual(parsePlan('{"files":[{"path":"fx.js","action":"edit"},{"path":"index.html","action":"edit"}]}', p.files).files.map((f) => f.path), ["index.html"]);
});

test("kvalitetstjek finder fejlene, og autoFix retter dem, der kan rettes uden AI", () => {
  const f = { "index.html": '<!doctype html><html><head><title>Mit firma</title></head><body><h1>Hej</h1><p>Vi gør rent i hele Midtjylland for både private og erhverv.</p><img src="a.png"><img src="b.png" alt=""><a href="priser.html">Priser</a><form><input name="n"></form></body></html>' };
  const ids = (r) => r.issues.map((x) => x.id);
  const a = auditSite(f, { rt: { overflow: 40, small: 0 } });
  for (const k of ["lang", "viewport", "desc", "og", "icon", "alt", "lazy", "link", "label", "form", "overflow"]) assert.ok(ids(a).includes(k), k);
  assert.equal(autoFix(f, {}), 1);
  const b = auditSite(f);
  assert.ok(b.score > a.score); assert.ok(b.issues.every((x) => !x.auto), JSON.stringify(b.issues));
  assert.match(f["index.html"], /name="description" content="Vi gør rent/); assert.equal(autoFix(f, {}), 0);
});

test("de nye skabeloner består kvalitetstjekket", () => {
  for (const k of ["premium", "tred", "mobilapp"]) {
    const p = newProject("x", k), r = auditSite(p.files);
    assert.ok(r.score >= 90, `${k}: ${r.score} ${JSON.stringify(r.issues)}`);
  }
});

test("giv hele siden liv: alle gamle skabeloner animeres uden at teksten ændres", () => {
  const plain = (h) => h.replace(/<script[\s\S]*?<\/script>/g, "").replace(/<[^>]+>/g, "").replace(/\s+/g, " ");
  for (const k of ["landing", "firma"]) for (const style of ["elegant", "vild"]) {
    const h = TEMPLATES[k].files()["index.html"], r = animatePage(h, style);
    assert.ok(r.count >= 3, `${k} ${r.count}`); assert.equal(plain(r.html), plain(h)); assert.equal(tags(r.html).length, tags(h).length);
    assert.equal(animatePage(r.html, style).count, 0);
  }
});

test("forhåndsvisning med valg: kun når den beder om det", () => {
  const f = { "index.html": H };
  assert.match(buildDoc(f, "index.html", { inspect: true, scroll: 120.4 }).html, /__JARVIS_SCROLL=120;/);
  assert.doesNotMatch(buildDoc(f).html, /<h1 data-jw/); assert.match(buildDoc(f, "index.html", { inspect: true }).html, /<h1 data-jw="\d+"/);
});
