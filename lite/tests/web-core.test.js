import { test } from "node:test";
import assert from "node:assert/strict";
import { TEMPLATES, newProject, normPath, resolvePath, slug, diffStat, changesBetween, addCheckpoint, restoreCheckpoint, parsePlan,
  planMessages, fileMessages, extractCode, quickTarget, deployTarget, needsBuild, githubTokenUrl, parseFileBlocks, langOf } from "../web-core.js";
import { buildDoc, rewriteImports, findModule, inlineCss, navTarget, needsTransform, APP_PREFIX } from "../web-preview.js";

test("stier: normalisering, relative stier og sikkerhed", () => {
  assert.equal(normPath("./a/../b/c.js"), "b/c.js");
  assert.equal(normPath("../x"), null);
  assert.equal(normPath(".git/config"), null);
  assert.equal(resolvePath("css/style.css", "../img/a.png"), "img/a.png");
  assert.equal(resolvePath("index.html", "https://x.dk/a.js"), null);
  assert.equal(resolvePath("a/b.html", "/c.css?v=2"), "c.css");
  assert.equal(slug("Ærø Tømrer & Søn!"), "aeroe-toemrer-soen");
  assert.equal(langOf("src/App.jsx"), "jsx");
});

test("diffStat og changesBetween", () => {
  assert.deepEqual(diffStat("a\nb\nc", "a\nB\nc\nd"), { added: 2, removed: 1 });
  assert.deepEqual(diffStat("", "x\ny"), { added: 2, removed: 0 });
  assert.deepEqual(diffStat("same", "same"), { added: 0, removed: 0 });
  const ch = changesBetween({ "a.js": "1", "b.js": "2" }, { "a.js": "1\n2", "c.js": "3" });
  assert.deepEqual(ch.map((c) => [c.path, c.kind]), [["a.js", "ændret"], ["b.js", "slettet"], ["c.js", "ny"]]);
});

test("checkpoints: gem, gendan og fortryd gendannelsen", () => {
  const p = { files: { "a.js": "v1" } };
  addCheckpoint(p, "første"); p.files["a.js"] = "v2";
  assert.ok(restoreCheckpoint(p, 0));
  assert.equal(p.files["a.js"], "v1");
  assert.equal(p.checkpoints.at(-1).files["a.js"], "v2");
  for (let i = 0; i < 30; i++) addCheckpoint(p, "x");
  assert.equal(p.checkpoints.length, 20);
});

test("parsePlan: JSON i tekst, ukendte handlinger rettes, farlige stier afvises", () => {
  const plan = parsePlan('Her: ```json\n{"summary":"Tilføjer kontakt","files":[{"path":"./kontakt.html","action":"create"},{"path":"index.html","action":"edit"},{"path":"../x","action":"create"},{"path":"style.css","action":"weird"},{"path":"nope.js","action":"delete"}]}\n```', { "index.html": "", "style.css": "" });
  assert.equal(plan.summary, "Tilføjer kontakt");
  assert.deepEqual(plan.files.map((f) => [f.path, f.action]), [["kontakt.html", "create"], ["index.html", "edit"], ["style.css", "edit"]]);
  assert.equal(parsePlan("intet json"), null);
});

test("prompts holder sig inden for rammerne og indeholder det vigtige", () => {
  const p = newProject("Test", "landing");
  const pm = planMessages(p, "tilføj en prisside", { errors: ["x is not defined"] });
  assert.match(pm[0].content, /Svar KUN med JSON/); assert.match(pm[1].content, /x is not defined/); assert.match(pm[1].content, /tilføj en prisside/);
  const plan = { summary: "s", files: [{ path: "index.html", action: "edit", why: "" }] };
  const fm = fileMessages(p, plan, plan.files[0], "gør knappen grøn");
  assert.match(fm[1].content, /Nuværende index\.html/);
  assert.ok(fm[1].content.length < 30000);
});

test("extractCode, parseFileBlocks og quickTarget", () => {
  assert.equal(extractCode("Her:\n```html\n<p>a</p>\n```"), "<p>a</p>\n");
  assert.equal(extractCode("```css\na{}\n```\n```css\nbody { color: red; }\n```"), "body { color: red; }\n");
  assert.equal(extractCode("<!doctype html><p>x</p>"), "<!doctype html><p>x</p>\n");
  assert.equal(extractCode("Jeg kan ikke det"), "");
  assert.deepEqual(parseFileBlocks("### FILE: js/app.js\n```js\nx()\n```"), [{ path: "js/app.js", content: "x()\n" }]);
  const p = newProject("x", "landing");
  assert.equal(quickTarget(p, "gør style.css mørkere"), "style.css");
  assert.equal(quickTarget(p, "lav en ny side"), null);
});

test("udgivelse: Pages vs Vercel", () => {
  assert.equal(deployTarget({ "index.html": "" }), "pages");
  assert.equal(deployTarget({ "index.html": "", "api/x.js": "" }), "needs-vercel");
  assert.equal(deployTarget({ "package.json": '{"scripts":{"build":"vite build"}}' }, { vercel: true }), "vercel");
  assert.ok(!needsBuild({ "package.json": '{"name":"x"}' }));
  const u = githubTokenUrl("ReneGardos");
  assert.match(u, /^https:\/\/github\.com\/settings\/personal-access-tokens\/new\?/);
  assert.match(u, /administration=write/); assert.match(u, /target_name=ReneGardos/); assert.match(u, /pages=write/);
});

test("alle skabeloner bygger en forhåndsvisning uden advarsler", () => {
  for (const [k, t] of Object.entries(TEMPLATES)) {
    const files = t.files();
    const tr = (c) => c.replace(/<[^>]+>/g, "null");      // stand-in for Babel i node
    const { html, warnings } = buildDoc(files, "index.html", { transform: tr });
    assert.deepEqual(warnings, [], k);
    assert.match(html, /jarvisWeb/, k);
    assert.doesNotMatch(html, /<link[^>]+rel="stylesheet"[^>]+href="(?!https?:)/, k);
  }
});

test("moduler: relative imports → import map, npm → esm.sh, CSS/JSON-import", () => {
  const files = { "index.html": '<html><head></head><body><script type="module" src="./src/main.js"></script></body></html>',
    "src/main.js": 'import { a } from "./util";\nimport data from "../data.json";\nimport "./app.css";\nimport confetti from "canvas-confetti";\nconsole.log(a, data, confetti);',
    "src/util.js": "export const a = 1;", "data.json": '{"x":1}', "src/app.css": "body{color:red}" };
  assert.equal(findModule(files, "src/main.js", "./util"), "src/util.js");
  const r = rewriteImports(files["src/main.js"], "src/main.js", files);
  assert.match(r, /from "@jarvis-app\/src\/util\.js"/); assert.match(r, /from "@jarvis-app\/data\.json"/);
  assert.match(r, /import "@jarvis-app\/src\/app\.css"/); assert.match(r, /from "https:\/\/esm\.sh\/canvas-confetti"/);
  const { html } = buildDoc(files);
  const map = JSON.parse(html.match(/<script type="importmap">([\s\S]*?)<\/script>/)[1].replace(/<\\\//g, "</"));
  assert.ok(map.imports[APP_PREFIX + "src/util.js"].startsWith("data:text/javascript"));
  assert.match(decodeURIComponent(map.imports[APP_PREFIX + "data.json"]), /export default \{"x":1\}/);
  assert.match(decodeURIComponent(map.imports[APP_PREFIX + "src/app.css"]), /createElement\("style"\)/);
  assert.match(html, /<script type="module">import "@jarvis-app\/src\/main\.js";<\/script>/);
  assert.ok(html.indexOf("importmap") < html.indexOf('type="module"'));
});

test("CSS og billeder: @import, url() og data:-billeder", () => {
  const img = "data:image/png;base64,iVBORw0KGgo=";
  const files = { "index.html": '<head><link rel="stylesheet" href="css/a.css"></head><img src="img/logo.png" alt="">', "css/a.css": '@import "b.css";\n.h{background:url(../img/logo.png)}', "css/b.css": ".b{}", "img/logo.png": img };
  assert.match(inlineCss(files["css/a.css"], "css/a.css", files), /\.b\{\}[\s\S]*url\("data:image\/png/);
  const { html, warnings } = buildDoc(files);
  assert.deepEqual(warnings, []);
  assert.match(html, /<img src="data:image\/png/);
  assert.match(html, /<style data-file="css\/a\.css">/);
});

test("manglende filer giver advarsler, navigation mellem sider", () => {
  const files = { "index.html": '<link rel="stylesheet" href="x.css"><script src="y.js"></script>', "om.html": "<p>om</p>", "blog/index.html": "b" };
  assert.deepEqual(buildDoc(files).warnings, ["Mangler x.css", "Mangler y.js"]);
  assert.equal(navTarget(files, "index.html", "om.html#top"), "om.html");
  assert.equal(navTarget(files, "index.html", "./om"), "om.html");
  assert.equal(navTarget(files, "om.html", "blog/"), "blog/index.html");
  assert.equal(navTarget(files, "om.html", "/"), "index.html");
  assert.equal(navTarget(files, "index.html", "findes-ikke.html"), null);
  assert.ok(needsTransform({ "a.jsx": "" })); assert.ok(!needsTransform({ "a.js": "" }));
});

test("klassiske scripts indlejres, </script> i koden kan ikke bryde ud", () => {
  const files = { "index.html": "<body><script src=\"a.js\"></script></body>", "a.js": 'const s = "</script><b>x</b>";' };
  const { html } = buildDoc(files);
  assert.match(html, /<script data-file="a\.js">/); assert.doesNotMatch(html, /"<\/script><b>/);
});
