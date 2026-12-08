import { test } from "node:test";
import assert from "node:assert/strict";
import { ARTIFACT_RULE, addVersion, artifactDoc, collectVersions, compactArtifacts, fileName, findArtifacts, fixPrompt, keyOf,
  latestArtifactCtx, priorVersions, showVersion, versionOf, wantsArtifact } from "../artifacts.js";
import { md } from "../md.js";

const PAGE = "<!doctype html>\n<html><head><title>Lommeregner</title></head>\n<body><button id=b>1</button><script>b.onclick=()=>1</script></body></html>";

test("findArtifacts: hel HTML-side med titel på fence-linjen", () => {
  const t = "Her er den:\n\n```html Min lommeregner\n" + PAGE + "\n```\n\nSig til hvis du vil have mere.";
  const a = findArtifacts(t);
  assert.equal(a.length, 1);
  assert.equal(a[0].kind, "html"); assert.equal(a[0].title, "Min lommeregner"); assert.equal(a[0].block, 0); assert.ok(a[0].done);
  assert.equal(a[0].key, "min lommeregner");
});

test("findArtifacts: titel fra <title>, svg, mermaid og bloknummer tæller alle kodeblokke", () => {
  const t = "```js\nconst x = 1;\n```\n```html\n" + PAGE + "\n```\n```svg Hus\n<svg viewBox=\"0 0 10 10\"><rect width=\"5\" height=\"5\"/></svg>\n```\n```mermaid\nflowchart TD\nA-->B\n```";
  const a = findArtifacts(t);
  assert.deepEqual(a.map((x) => [x.kind, x.title, x.block]), [["html", "Lommeregner", 1], ["svg", "Hus", 2], ["mermaid", "Diagram", 3]]);
});

test("findArtifacts: små HTML-stumper og almindelig kode er ikke artefakter", () => {
  assert.equal(findArtifacts("```html\n<b>fed</b>\n```").length, 0);
  assert.equal(findArtifacts("```python\nprint(1)\n```").length, 0);
  assert.equal(findArtifacts("ingen kode").length, 0);
});

test("findArtifacts: åben (streamende) blok markeres som ikke færdig", () => {
  const a = findArtifacts("```html Spil\n<!doctype html><html><body><canvas id=c></canvas>");
  assert.equal(a.length, 1); assert.equal(a[0].done, false);
});

test("findArtifacts: uden sprog men tydelig HTML/SVG", () => {
  assert.equal(findArtifacts("```\n" + PAGE + "\n```")[0].kind, "html");
  assert.equal(findArtifacts("```xml\n<svg viewBox=\"0 0 1 1\"></svg>\n```")[0].kind, "svg");
});

test("bloknumre passer med md.js's kodeblokke", () => {
  const t = "```js\na\n```\ntekst\n```html Side\n" + PAGE + "\n```";
  const html = md(t);
  assert.equal((html.match(/class="codeblock/g) || []).length, 2);
  assert.equal(findArtifacts(t)[0].block, 1);
});

test("collectVersions: samme titel = versioner, gentagelse af samme kode tæller ikke", () => {
  const v1 = "```html Spil\n" + PAGE + "\n```", v2 = "```html Spil\n" + PAGE.replace("1</button>", "2</button>") + "\n```";
  const msgs = [{ role: "user", content: "lav et spil" }, { role: "assistant", content: v1 }, { role: "user", content: "ret" },
    { role: "assistant", content: v2 }, { role: "assistant", content: v2 }];
  const map = collectVersions(msgs);
  const list = map.get("spil");
  assert.equal(list.length, 2);
  assert.deepEqual(versionOf(map, "spil", 3, 0), { n: 2, total: 2 });
  assert.deepEqual(versionOf(map, "spil", 1, 0), { n: 1, total: 2 });
});

test("artifactDoc: fejl-krog i HTML, SVG og mermaid pakkes ind", () => {
  const h = artifactDoc({ kind: "html", code: PAGE });
  assert.match(h, /<head><script>try\{window.localStorage/);
  assert.ok(h.indexOf("jarvisArt") < h.indexOf("<title>"));
  const frag = artifactDoc({ kind: "html", code: "<div>hej</div>" });
  assert.match(frag, /^<!doctype html>/); assert.match(frag, /<div>hej<\/div>/);
  const s = artifactDoc({ kind: "svg", code: '<?xml version="1.0"?><svg viewBox="0 0 1 1"></svg>' });
  assert.match(s, /<body><svg/); assert.doesNotMatch(s, /<\?xml/);
  const m = artifactDoc({ kind: "mermaid", code: "flowchart TD\nA-->B<script>" });
  assert.match(m, /mermaid@11/); assert.match(m, /A--&gt;B&lt;script&gt;/);
});

test("fileName og fixPrompt", () => {
  assert.equal(fileName({ title: "Ærø Søndag – Plan!", kind: "html" }), "aeroe-soendag-plan.html");
  assert.equal(fileName({ title: "", kind: "svg" }), "artefakt.svg");
  assert.match(fixPrompt({ title: "Spil" }, "x is not defined"), /“Spil”[\s\S]*x is not defined[\s\S]*samme titel/);
  assert.equal(keyOf("  Mit  Spil! "), "mit spil");
});

test("wantsArtifact: bygge-ønsker, opfølgning og ikke almindelige spørgsmål", () => {
  assert.ok(wantsArtifact("lav en lommeregner til tagspær"));
  assert.ok(wantsArtifact("Byg et snake-spil"));
  assert.ok(wantsArtifact("tegn et flowchart over byggesagen"));
  assert.ok(wantsArtifact("lav en hjemmeside til Success Cleaning"));
  assert.ok(!wantsArtifact("hvad er U-værdien for en ydervæg?"));
  assert.ok(!wantsArtifact("hej"));
  const recent = [{ role: "assistant", content: "```html Spil\n" + PAGE + "\n```" }];
  assert.ok(wantsArtifact("gør baggrunden mørk", recent));
  assert.ok(wantsArtifact("ændr farven på knappen", recent));          // æ i starten af ordet
  assert.ok(!wantsArtifact("gør baggrunden mørk", []));
  assert.match(ARTIFACT_RULE, /samme titel/);
});

test("compactArtifacts og latestArtifactCtx sparer tokens men giver den nyeste kode", () => {
  const t = "Her:\n```html Spil\n" + PAGE + "\n```\n```js\nkeep()\n```";
  const c = compactArtifacts(t);
  assert.doesNotMatch(c, /<button/); assert.match(c, /```html Spil\n\(\d+ linjer/); assert.match(c, /keep\(\)/);
  assert.equal(compactArtifacts("ingen"), "ingen");
  const msgs = [{ role: "assistant", content: t }, { role: "user", content: "ok" }];
  assert.match(latestArtifactCtx(msgs, "gør knappen større i spillet"), /NUVÆRENDE VERSION[\s\S]*<button id=b>/);
  assert.equal(latestArtifactCtx(msgs, "tak for hjælpen i går"), "");
  assert.match(latestArtifactCtx(msgs, "x", { force: true }), /Spil/);
  assert.match(latestArtifactCtx([{ role: "assistant", content: "```html S\n" + PAGE + "x".repeat(200) + "\n```" }], "", { force: true, max: 50 }), /afkortet/);
});

test("svarversioner: nyt svar gemmer det gamle, skift frem og tilbage uden tab", () => {
  const old = { role: "assistant", content: "første", model: "a", done: true, forslag: ["x"] };
  const prior = priorVersions(old);
  const b = addVersion({ role: "assistant", content: "andet", model: "b", done: true }, prior);
  assert.equal(b.versions.length, 2); assert.equal(b.vi, 1);
  showVersion(b, 0);
  assert.equal(b.content, "første"); assert.deepEqual(b.forslag, ["x"]); assert.equal(b.vi, 0);
  showVersion(b, 1);
  assert.equal(b.content, "andet"); assert.equal(b.forslag, undefined);
  // tredje svar: alle tre bevares, og den viste version gemmes med eventuelle ændringer
  b.rating = 1;
  const c = addVersion({ role: "assistant", content: "tredje", done: true }, priorVersions(b));
  assert.deepEqual(c.versions.map((v) => v.content), ["første", "andet", "tredje"]);
  assert.deepEqual(priorVersions({ role: "assistant", content: "" }), []);
});
