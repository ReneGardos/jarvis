import { test } from "node:test";
import assert from "node:assert/strict";
import { PLAY_TEMPLATES, startFor } from "../web-play.js";
import { FUNK_CSS, FUNK_JS, FUNK_SECTIONS } from "../web-funk.js";
import { insertSection } from "../web-sections.js";
import { connectForms, countForms } from "../web-form.js";
import { newProject } from "../web-core.js";
import { tags } from "../web-edit.js";
import { needsBuild, publishFiles } from "../web-preview.js";
import { blankLevel, knobs, paint, parseQuiz, readLevels, readQuiz, setKnob, solve, writeLevels, writeQuiz } from "../web-knobs.js";
import { PRIVACY, addPrivacy, applyKnobs, composeSite, priceText, quickCommand, readGoods, suggestExtras, writeGoods } from "../web-compose.js";
import { KITS, baseContent, buildSite } from "../web-kits.js";

const mod = (src) => import("data:text/javascript," + encodeURIComponent(src));

test("platformspil: alle krystaller og lågen kan nås i hver bane, og lågen kan nås fra hver krystal", async () => {
  const p = newProject("x", "platform"), L = readLevels(p.files), pause = async () => {}; assert.ok(L.length >= 3);
  for (const [n, l] of [...L, blankLevel()].entries()) { assert.equal(new Set(l.map((r) => r.length)).size, 1); const r = await solve(l, p.files, { pause }); assert.ok(r.ok, `bane ${n + 1}: ${r.text}`); }
  const muret = L[0].map((r, y) => (y < 8 ? r.slice(0, 12) + "#" + r.slice(13) : r)); assert.equal((await solve(muret, p.files, { pause })).ok, false); assert.match((await solve(L[0].map((r) => r.replace("S", " ")), p.files)).text, /start/);
});

test("skydere, baner og quiz: det, der læses, kan skrives tilbage uændret, og ugyldigt afvises", () => {
  for (const t of ["loeb3d", "murbryder", "rumskib", "platform", "vendespil"]) { const k = knobs(newProject("x", t).files); assert.ok(k.length, t); for (const x of k) { assert.ok(!/undefined|NaN/.test(x.label), t); if (x.type === "tal") assert.ok(x.min <= x.value && x.value <= x.max && x.step > 0, t + x.id); } }
  assert.deepEqual(knobs(newProject("x", "premium").files), []);
  const g = newProject("x", "rumskib"), code = g.files["game.js"]; assert.ok(setKnob(g.files, "LIV", 5)); assert.match(g.files["game.js"], /LIV = 5,/); assert.ok(setKnob(g.files, "fjende.2", "#112233")); assert.ok(!setKnob(g.files, "LIV", "alert(1)")); assert.ok(!setKnob(g.files, "skib", '"+x+"')); assert.ok(setKnob(g.files, "LIV", 3) && setKnob(g.files, "fjende.2", "#4fd1c5")); assert.equal(g.files["game.js"], code);
  const p = newProject("x", "platform"), L = readLevels(p.files); writeLevels(p.files, L); assert.deepEqual(readLevels(p.files), L); writeLevels(p.files, [['"];alert(1)//']]); assert.doesNotMatch(p.files["baner.js"], /alert/);
  const m = paint(["S ", " L"], 1, 0, "S"); assert.deepEqual(m, [" S", " L"]); assert.equal(paint(m, 9, 9, "#"), m);
  const q = newProject("x", "quiz"), Q = readQuiz(q.files); assert.equal(writeQuiz(q.files, Q), 10); assert.deepEqual(readQuiz(q.files), Q);
  const svaer = { sek: 999, antal: 3, list: [{ q: 'Han sagde "hej" \\ [1]; }?', svar: ["ja, {a}", "nej]", ""], fordi: "" }, { q: "tom", svar: ["", "x"], fordi: "" }] }; assert.equal(writeQuiz(q.files, svaer), 1); const r = readQuiz(q.files); assert.equal(r.sek, 120); assert.deepEqual(r.list, [{ q: svaer.list[0].q, svar: ["ja, {a}", "nej]"], fordi: "" }]);
  assert.equal(writeQuiz(q.files, { list: [], sek: 10, antal: 1 }), 0); assert.deepEqual(parseQuiz("nej"), []); assert.equal(parseQuiz('```{"list":[{"q":"a?","svar":["1","2"]},{"q":3}]}```').length, 1);
});

test("siden samles med de valgte funktioner i rækkefølge, menupunkter og brugerens mail", () => {
  const c = baseContent({ name: "X", about: "tømrer", mail: "a@b.dk" });
  for (const k of Object.keys(KITS)) { const h = composeSite(c, k, ["bestil", "booking"])["index.html"], at = (s) => h.indexOf(s); assert.ok(at('id="ydelser"') < at('id="bestil"') && at('id="bestil"') < at('id="booking"') && at('id="booking"') < at('id="kontakt"'), k); assert.match(h, /href="#bestil">Bestil<.*href="#kontakt">Kontakt/); assert.doesNotMatch(h, /din@mail\.dk/); assert.equal(tags(h).filter((t) => !t.self && !t.close).length, tags(h).filter((t) => t.close).length, k); }
  assert.deepEqual(composeSite(c, "solid"), buildSite(c, "solid")); assert.deepEqual(suggestExtras("frisør i Viborg"), ["booking"]);
});

test("varelisten: rettes, tilføjes og flyttes uden at røre resten af siden", () => {
  const f = composeSite(baseContent({ name: "X", about: "butik" }), "magasin", ["bestil"]), h = f["index.html"], G = readGoods(h); assert.equal(G.length, 3); assert.equal(readGoods("<p>x</p>"), null);
  G[0].navn = 'Hylde <i>&"'; G[0].pris = "1200"; G.push({ navn: "Ny", tekst: "", pris: "12,50", pic: "", src: "img/a.webp" }); G.splice(1, 1);
  const n = writeGoods(h, G), r = readGoods(n); assert.deepEqual(r.map((x) => [x.navn, x.pris]), [['Hylde <i>&"', "1.200 kr."], ["Vare tre", "100 kr."], ["Ny", "12,50 kr."]]); assert.doesNotMatch(n, /<h3>Hylde <i>/);
  assert.equal(n.slice(0, n.indexOf("jf-varer")), h.slice(0, h.indexOf("jf-varer"))); assert.equal(n.slice(n.indexOf('data-jf="bestil"')), h.slice(h.indexOf('data-jf="bestil"'))); assert.equal(priceText("Fra 100 kr."), "Fra 100 kr."); assert.equal(writeGoods(n, r), writeGoods(writeGoods(n, r), readGoods(n)));
});

test("chatten: klare ønsker klares med det samme, alt andet går til AI'en", () => {
  const side = { type: "side", site: {}, files: {} }, spil = newProject("x", "rumskib"), k = (t, p = side) => { const c = quickCommand(t, p); return c && [c.type, c.key || (c.set || []).map((s) => `${s.id}:${s.to}`).join(), !!c.rest].join(" "); };
  for (const [t, v] of [["tilføj en webshop", "section bestil false"], ["Kan du sætte booking på siden?", "section booking false"], ["jeg vil gerne have at kunderne kan booke en tid", "section booking false"], ["sæt en webshop på med mine hjemmelavede lys", "section bestil true"], ["skift udseende til Avis", "kit avis false"], ["Fortryd.", "undo  false"],
    ["lav overskriften større", null], ["gør kontaktformularen blå", null], ["fjern webshoppen", null], ["tilføj ikke en webshop", null], ["skriv en ny tekst om os", null]]) assert.equal(k(t), v, t);
  assert.equal(k("gør spillet hurtigere", spil), "knobs FJENDE_FART:88 false"); assert.equal(k("gør spillet nemmere", spil), "knobs FJENDE_FART:57,LIV:5 false"); assert.equal(k("giv mig flere liv", spil), "knobs LIV:5 false"); assert.equal(k("tilføj en drage", spil), null); assert.equal(k("tilføj en webshop", spil), null);
  const p = { ...spil, files: { ...spil.files } }; assert.equal(applyKnobs(p.files, quickCommand("gør det nemmere", p).set), 2); assert.match(p.files["game.js"], /LIV = 5/);
});

test("siden om privatliv: linket i bunden på alle sider, ikke i menuen, og uden løfter", () => {
  const f = composeSite(baseContent({ name: "A & B", about: "tømrer", mail: "a@b.dk" }), "rolig", ["booking"]); addPrivacy(f, { navn: "A & B", mail: "a@b.dk" });
  for (const p of ["index.html", PRIVACY]) { const h = f[p]; assert.equal((h.match(/href="privatliv\.html"/g) || []).length, 1, p); assert.ok(h.lastIndexOf('href="privatliv.html"') > h.indexOf("<footer")); }
  assert.match(f[PRIVACY], /A &amp; B har ansvaret/); assert.match(f[PRIVACY], /Skriv her, hvor længe/); assert.match(f[PRIVACY], /Datatilsynet/); assert.equal((f[PRIVACY].match(/<h1/g) || []).length, 1); assert.equal(addPrivacy(f), null);
});

test("materialeberegner: tallene er regnet rigtigt, og der rundes altid op til hele pakker", async () => {
  const { MATERIALER } = await mod(PLAY_TEMPLATES.materialer.files()["beregn.js"]);
  const r = (k, x = {}) => MATERIALER[k].regn({ ...Object.fromEntries(MATERIALER[k].felter.map(([a, , b]) => [a, b])), ...x });
  assert.equal(r("maling").koeb[0], 2);                                          // 31 m² × 2 ÷ 8 = 7,75 liter → 2 dåser
  assert.equal(r("maling", { l: 8, h: 2.5, fra: 0, lag: 2, raek: 8 }).koeb[0], 1);  // præcis 5 liter → 1 dåse, ikke 2
  assert.equal(r("fliser").linjer[1][1], 37); assert.equal(r("fliser").koeb[0], 7);
  assert.equal(r("beton").koeb[0], 101); assert.ok(Math.abs(r("beton").linjer[0][1] - 1.26) < 1e-9);
  assert.equal(r("gips").koeb[0], 13); assert.equal(r("gips").linjer[1][1], 13);
  assert.equal(r("braedder").linjer[0][1], 32); assert.equal(r("braedder").koeb[0], 176);
});

test("funktioner på siden: filerne følger med én gang, og alle formularer kan kobles til Jarvis", () => {
  const f = buildSite(baseContent({ name: "X", about: "tømrer" }), "solid"), forms = Object.values(FUNK_SECTIONS).filter((s) => s.html.includes("<form")).length;
  for (const k of Object.keys(FUNK_SECTIONS)) assert.ok(insertSection(f, "index.html", k) > 0, k);
  const h = f["index.html"]; for (const n of [FUNK_CSS, FUNK_JS, "sektioner.css"]) { assert.ok(f[n], n); assert.equal(h.split(`"${n}"`).length, 2, n); }
  assert.ok(h.indexOf("sektioner.css") < h.indexOf(FUNK_CSS)); assert.equal(countForms(f), 1 + forms);
  assert.equal(connectForms(f, "https://x.dk/api/form/abcdefghij0123456789"), 1 + forms); assert.equal((f["index.html"].match(/data-jf="/g) || []).length, forms);
  const p = newProject("x", "landing"); p.files["om/os.html"] = p.files["index.html"]; insertSection(p.files, "om/os.html", "booking"); assert.match(p.files["om/os.html"], /src="\.\.\/funktioner\.js"/);
  const q = newProject("x", "landing"); insertSection(q.files, "index.html", "nyheder"); assert.ok(q.files[FUNK_CSS] && !q.files[FUNK_JS]);
});

test("nye udgangspunkter findes ud fra idéen", () => {
  for (const [k, i, t] of [["spil", "en quiz til kunderne", "quiz"], ["spil", "vendespil til børnene", "vendespil"], ["spil", "et rumskib der skyder", "rumskib"], ["spil", "en gravemaskine samler sten", "platform"], ["spil", "bryd mursten", "murbryder"],
    ["program", "registrere arbejdstid", "timer"], ["program", "kartotek over kunder", "kunder"], ["program", "tilbud til kunder", "tilbud"], ["program", "hvor meget maling skal jeg bruge", "materialer"], ["app", "holde styr på mit forbrug", "budget"]]) assert.equal(startFor(k, i), t, i);
  assert.equal(Object.keys(KITS).length, 8);
});

test("udgivelse: pakker som three får en liste, browseren forstår, og alt andet er uændret", () => {
  const f = newProject("x", "loeb3d").files, u = publishFiles(f), h = u["index.html"]; assert.ok(h.indexOf("importmap") > h.indexOf("<head") && h.indexOf("importmap") < h.search(/<script[^>]*type="module"/));
  assert.deepEqual(JSON.parse(/importmap">(.*?)<\/script>/.exec(h)[1]), { imports: { three: "https://esm.sh/three" } }); assert.equal(u["game.js"], f["game.js"]); assert.doesNotMatch(f["index.html"], /importmap/); assert.deepEqual(publishFiles(u), u);
  for (const t of ["rumskib", "platform", "timer", "budget", "premium"]) { const g = newProject("x", t).files; assert.deepEqual(publishFiles(g), g, t); }
  const v = { "index.html": '<script type="module" src="a.js"></script>', "a.js": 'import x from "three/addons/x.js"; await import("chart.js"); import "./b.js"; import "https://x.dk/y.js";' }; assert.match(publishFiles(v)["index.html"], /^<script type="importmap">\{"imports":\{"chart\.js":"https:\/\/esm\.sh\/chart\.js","three\/addons\/x\.js"/);
  assert.equal(publishFiles({ ...v, "package.json": "{}" })["index.html"], v["index.html"]); assert.deepEqual(needsBuild({ "a.tsx": "", "b.d.ts": "", "c.js": "" }), ["a.tsx"]);
});
