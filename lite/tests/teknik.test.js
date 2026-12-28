import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as K from "../teknik.js";
import * as L from "../teknik-lyd.js";
import * as Pl from "../teknik-pleje.js";
import * as Mo from "../teknik-model.js";
import { controlHelpFor, describe, runControl } from "../chat-actions.js";
import { needsActions } from "../budget.js";

const src = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
const tetra = (d = 0) => { const a = [d, 0, 0], b = [d + 10, 0, 0], c = [d, 20, 0], e = [d, 0, 30]; return [a, c, b, a, b, e, b, c, e, a, e, c].flat(); };
function stl(v) { const n = v.length / 9, b = new ArrayBuffer(84 + n * 50), d = new DataView(b); d.setUint32(80, n, true); for (let i = 0; i < n; i++) for (let k = 0; k < 9; k++) d.setFloat32(84 + i * 50 + 12 + k * 4, v[i * 9 + k], true); return b; }

test("teknik: STL deles i de stykker, der ikke hænger sammen, med rigtige mål", () => {
  const P = K.modelParts(stl([...tetra(), ...tetra(50)]), "STL");
  assert.equal(P.length, 2); assert.deepEqual(P[0].size, [10, 20, 30]); assert.equal(P[1].name, "Del 2");
  const txt = new TextEncoder().encode("solid x\nfacet normal 0 0 0\nouter loop\nvertex 0 0 0\nvertex 1 0 0\nvertex 0 1 0\nendloop\nendfacet\nendsolid").buffer;
  assert.equal(K.modelParts(txt, "STL")[0].tris.length, 9);
  assert.throws(() => K.parseSTL(new TextEncoder().encode("ikke en model").buffer), /STL/);
});

test("teknik: OBJ beholder delenes navne og tåler negative indeks", () => {
  const P = K.modelParts(new TextEncoder().encode("o Aksel\nv 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\no Hus\nv 0 0 5\nv 1 0 5\nv 0 1 5\nf -3/1 -2/2 -1/3\n").buffer, "OBJ");
  assert.deepEqual(P.map((p) => p.name), ["Aksel", "Hus"]);
  assert.throws(() => K.parseOBJ("v 0 0 0\nf 1 2 9"), /OBJ/);
});

test("teknik: adskillelse flytter delene væk fra midten og lader modellen være samlet ved 0", () => {
  const whole = { size: [100, 10, 10], mid: [50, 5, 5] };
  assert.deepEqual(K.explodeOffset({ mid: [90, 5, 5], index: 1 }, whole, 0), [0, 0, 0]);
  assert.ok(K.explodeOffset({ mid: [90, 5, 5], index: 1 }, whole, 1)[0] > 0 && K.explodeOffset({ mid: [10, 5, 5], index: 0 }, whole, 1)[0] < 0);
  assert.ok(K.explodeOffset({ mid: [50, 5, 5], index: 2 }, whole, 1)[0] > 0, "dele inde i hinanden skilles langs den længste led");
});

const F = (o) => ({ id: 1, kind: "function", name: "", text: "Tømmer maskinen", status: "hypothesis", evidence: [], ...o });
test("teknik: status og kilde vises altid, og farlige links og HTML slipper ikke igennem", () => {
  assert.match(K.factHTML(F()), /AI-antagelse[\s\S]*Ingen kilde/);
  const h = K.factHTML(F({ status: "manufacturer", text: "<img onerror=x>", evidence: [{ url: "javascript:alert(1)", title: "<b>x</b>", origin: "manufacturer", quote: "drain pump" }] }));
  assert.ok(!h.includes("<img onerror") && !h.includes("javascript:") && !h.includes("<b>x</b>")); assert.match(h, /Fra fabrikanten[\s\S]*drain pump/);
  assert.match(K.identityHTML({ name: "X", status: "probable", confidence: 0.63, evidence: [{ text: "Læst på skilt", weight: 0.5 }], conflicts: ["Uenige"] }), /63 %[\s\S]*Læst på skilt[\s\S]*Uenige/);
});

const D = { id: 4, symptom: "Larmer", outcome: "open", causes: [{ name: "Blokeret filter", level: "probable", why: "Brummer", checks: ["Se efter"], professional_checks: ["Mål på motoren"], evidence: [] }, { name: "Slidt leje", level: "possible", tested: "ruled_out", why: "x", evidence: [] }] };
test("teknik: fejl vises som hypoteser, og fagmandens arbejde står for sig", () => {
  const h = K.diagnosisHTML(D);
  assert.match(h, /Ingen er bekræftet/); assert.match(h, /Kontrollér selv[\s\S]*Se efter[\s\S]*Kun for en fagmand[\s\S]*Mål på motoren/); assert.match(h, /Udelukket/);
  assert.ok(!/>Bekræftet</.test(h)); assert.equal(K.diagnosisHTML(null), "");
  const p = K.planHTML({ cause: "Blokeret filter", cause_level: "probable", difficulty: "let", solution: "Rens", steps: ["Åbn"], parts: [{ name: "Pumpe", part_number: "" }], safety: [] }, { id: 4 });
  assert.match(p, /delnummer ikke fundet/); assert.match(p, /ikke på fabrikantens/);
});

test("teknik: principskitsen har kun rigtige dele, og CAD-kortet siger, hvad filen ikke viser", () => {
  const s = K.systemSVG([{ id: 1, name: "Motor" }, { id: 2, name: "Pumpe" }], [{ from: "Motor", to: "Pumpe", how: "rem" }, { from: "Motor", to: "Findes ikke" }]);
  assert.equal((s.match(/<path/g) || []).length, 1); assert.match(s, /data-comp="2"/); assert.equal(K.systemSVG([{ name: "Motor" }]), "");
  const c = K.cadHTML({ name: "m.step", format: "STEP", units: "mm", size: null, parts: [], assembly: [{ parent: "A", child: "B", count: 2 }, { parent: "B", child: "A", count: 1 }, { parent: "Top", child: "A", count: 1 }], limits: ["Fladerne vises ikke"] }, 3);
  assert.match(c, /Top[\s\S]*2 stk\.[\s\S]*Fladerne vises ikke/); assert.ok(!c.includes("data-view3d"), "STEP kan ikke vises i 3D");
  assert.match(K.cadHTML({ name: "m.stl", format: "STL", size: [1, 2, 3] }, 3), /data-view3d="3"/);
});

test("teknik: chatten kan slå tidligere viden op og siger ærligt, når den mangler", async () => {
  for (const t of ["Hvad ved du om min vaskemaskine?", "Har du set den fejl før på pumpen?", "Find en reservedel til motoren"]) { assert.ok(needsActions(t), t); assert.ok(controlHelpFor(t, []).includes("engineering_lookup"), t); }
  assert.match(describe({ tool: "engineering_lookup", q: "pumpe" }), /pumpe/);
  const got = []; const api = { get: async (p) => { got.push(p); return { objects: [{ id: 7, name: "Nordvask", status_label: "Genkendt", documented: 3 }], results: [{ object: "Nordvask", component: "Pumpe", kind_label: "Funktion", name: "", text: "Tømmer", status_label: "Fra fabrikanten", evidence: [] }] }; } };
  const r = await runControl({ tool: "engineering_lookup", q: "vaskemaskine æ" }, { api, isConnected: () => true, isOwner: () => true });
  assert.ok(r.ok); assert.match(r.text, /Fra fabrikanten/); assert.match(r.html, /data-teknik-obj="7"/); assert.match(got[0], /q=vaskemaskine%20%C3%A6/);
  const none = await K.runTeknik({ q: "ukendt" }, { get: async () => ({ objects: [], results: [] }) });
  assert.match(none.text, /ikke undersøgt/);
});

test("teknik: siden kan findes i menuen og ligger i appens lager", () => {
  assert.ok(src("index.html").includes('data-tool="teknik"') && src("index.html").includes("teknik.css"));
  for (const f of ["teknik.css", "teknik.js", "teknik-3d.js", "teknik-ui.js", "teknik-pleje.js", "teknik-lyd.js", "teknik-model.js"]) assert.ok(src("sw.js").includes(`"${f}"`), f);
  assert.equal((src("app.js").match(/"teknik"/g) || []).length, 6);
});

const rate = 16000, tone = (f, a = 0.2) => (t) => a * Math.sin(2 * Math.PI * f * t);
let seed = 7; const noise = () => ((seed = (seed * 48271) % 2147483647) / 1073741823.5 - 1) * 0.01;
const synth = (...fs) => Float32Array.from({ length: rate * 8 }, (_, i) => noise() + fs.reduce((s, f) => s + f(i / rate), 0));
const bank = (hz) => (t) => 0.5 * Math.exp(-((t * hz) % 1) * 48 / hz) * Math.sin(2 * Math.PI * 300 * t);
test("teknik-lyd: finder kendte toner og rytme i en konstrueret lyd", () => {
  const m = L.measure(synth(tone(50), tone(123.4, 0.1)), rate);
  assert.deepEqual(m.peaks.slice(0, 2).map((p) => Math.round(p.hz)), [50, 123]); assert.equal(m.beat_hz, null);
  const b = L.measure(synth(bank(3)), rate); assert.ok(Math.abs(b.beat_hz - 3) < 0.1 && b.beat_strength > 0.35, JSON.stringify(b));
  assert.equal(L.measure(new Float32Array(rate * 8), rate), null, "stilhed er ikke en måling");
  assert.equal(L.measure(synth(tone(50)).slice(0, 8000), rate), null, "for kort");
  assert.deepEqual(L.measure(synth(), rate).peaks, [], "støj alene giver ingen toner");
});
test("teknik-lyd: en ny tone og nye slag meldes, og samme lyd giver ingen forskel, heller ikke når den er svagere", () => {
  const was = L.measure(synth(tone(50)), rate);
  assert.deepEqual(L.compare(L.measure(synth(tone(50, 0.12)), rate), was), []);
  assert.ok(L.compare(L.measure(synth(tone(50), tone(1800, 0.15)), rate), was).some((x) => /Ny tone ved 1\.800 Hz/.test(x)));
  assert.ok(L.compare(L.measure(synth(tone(50, 0.02), bank(4)), rate), was).some((x) => /rytmisk slag/.test(x)));
});

test("teknik: guiden tager én årsag ad gangen, springer over og stopper, når en er bekræftet", () => {
  const d = { causes: [{ name: "A", level: "probable", checks: ["Se efter"], confirmed_when: "Der er kalk" }, { name: "B", level: "possible", checks: [] }, { name: "C", level: "possible", checks: ["x"] }] };
  assert.equal(Pl.nextCause(d), 0); assert.match(Pl.guideHTML(d), /Kontrol 1 af 3[\s\S]*Se efter[\s\S]*Der er kalk/);
  d.causes[0].tested = "ruled_out"; assert.equal(Pl.nextCause(d), 1); assert.equal(Pl.nextCause(d, [1]), 2);
  assert.equal(Pl.nextCause(d, [1, 2]), null); assert.match(Pl.guideHTML(d, [1, 2]), /1 af 3 er udelukket, og 2 er sprunget over/);
  d.causes[2].level = "confirmed"; assert.equal(Pl.nextCause(d), null); assert.match(Pl.guideHTML(d, [1]), /Fundet: C[\s\S]*data-gplan="2"/);
});
test("teknik: intervaller, priser, datoer og link på mærkaten", () => {
  assert.deepEqual([7, 14, 30, 91, 182, 365, 730, 45].map(Pl.every), ["en gang om ugen", "hver 2. uge", "en gang om måneden", "hver 3. måned", "hver 6. måned", "en gang om året", "hvert 2. år", "hver 45. dag"]);
  assert.deepEqual(["1.250", "1.250,50", "45,5", "99.5", ""].map(Pl.pris), [1250, 1250.5, 45.5, 99.5, null]); assert.throws(() => Pl.pris("gratis"));
  assert.equal(Pl.da("2026-12-06"), "6.12.2026");
  assert.equal(Pl.linkTo(12, { origin: "https://x.dk", pathname: "/jarvis/index.html" }), "https://x.dk/jarvis/#teknik=12");
});
test("teknik: rapporten udelader AI-antagelser om delene og viser status på resten", () => {
  const f = (x) => ({ id: 1, kind: "component", name: "", component: "", text: "Tømmer maskinen", status: "hypothesis", evidence: [], ...x });
  const o = { name: "Nordvask", type: "vaskemaskine", manufacturer: "Nordvask", model: "NV", status_label: "Genkendt", confidence: 0.9, safety: [], facts: [f({ status: "manufacturer", component: "Pumpe" }), f({ text: "Opdigtet" })], diagnoses: [], documents: [] };
  const t = Pl.reportText(o, { owned: { place: "Kælder", bought: "2024-05-01" }, items: [], log: [{ kind: "note", day: "2026-12-26", text: "Ny rem", cost: 200 }], cost: 200 });
  assert.ok(t.includes(`Pumpe: Tømmer maskinen [${K.KNOW.manufacturer[0]}]`), t); assert.ok(!t.includes("Opdigtet")); assert.match(t, /Købt: 1\.5\.2024/); assert.match(t, /Logbog, 200 kr\. i alt/);
  assert.ok(!Pl.ownedHTML({ place: '"><img>' }).includes("<img>"));
});

test("teknik: svaret står øverst, og et første indtryk ligner aldrig et kontrolleret svar", () => {
  assert.match(K.answerHTML({ status: "running", first: { text: "En pumpe.", answer: "" } }), /En pumpe\.[\s\S]*ikke kontrolleret mod kilder endnu/);
  const a = K.answerHTML({ status: "done", first: { text: "En pumpe." }, answer: { text: "Den flytter vand.", lines: ["Pumpe: Funktion <b>"], sure: true } });
  assert.match(a, /Den flytter vand/); assert.ok(!a.includes("En pumpe.") && !a.includes("<b>\"") && a.includes("&lt;b&gt;"));
  assert.match(K.answerHTML({ answer: { text: "Måske", lines: [], sure: false } }), /ikke et sikkert svar/);
  assert.equal(K.answerHTML({}), "");
});
test("teknik: fremskridt og den rigtige manual", () => {
  const h = K.progressHTML([{ label: "A", status: "done" }, { label: "B", status: "running", agent_name: "X" }, { label: "C", status: "running", agent_name: "Y" }, { label: "D", status: "pending" }]);
  assert.match(h, /<b>B · C<\/b>/); assert.match(h, /width:25%/); assert.match(h, /Trin 2 af 4/);
  const d = (x) => ({ url: "https://a.dk/x.pdf", doc_type: "service", doc_label: "Servicemanual", origin: "independent", exact_model: false, ...x });
  assert.equal(K.bestManual([d({}), d({ exact_model: true, title: "rigtig" }), d({ origin: "manufacturer" })]).title, "rigtig");
  assert.equal(K.bestManual([d({ url: "javascript:x" }), d({ doc_type: "video" })]), null);
  assert.deepEqual(K.TABS.map((t) => t[0]), ["overblik", "fejl", "pleje", "alt"]);
});

const dim = (v, status = "manufacturer") => ({ mm: v, text: `${v} mm`, status, evidence: status === "user" ? [] : [{ title: "NV-7412 X datasheet", quote: "848 x 598 x 590 mm" }] });
const GEO = { form: "box", dims: { width: dim(598), height: dim(848), depth: dim(590, "user") }, other: [{ name: "Dybde med åben låge", mm: 1017 }], parts: [{ name: "Tromle", shape: "cylinder", zone: "midt", share: 0.5 }, { name: "Afløbspumpe", shape: "box", zone: "bund", share: 0.2 }, { name: "Motor", shape: "box", zone: "bund", share: 0.2 }] };
test("teknik-model: 3D-modellen har manualens ydre mål, og delene ligger inde i den uden at overlappe", () => {
  const P = Mo.build3d(GEO), all = P.reduce((b, p) => ({ lo: b.lo.map((v, i) => Math.min(v, p.lo[i])), hi: b.hi.map((v, i) => Math.max(v, p.hi[i])) }), { lo: [9e9, 9e9, 9e9], hi: [-9e9, -9e9, -9e9] });
  assert.deepEqual(P.map((p) => p.name), ["Ydre mål", "Tromle", "Afløbspumpe", "Motor"]); assert.deepEqual(P.map((p) => p.sure), [true, false, false, false]);
  assert.deepEqual(all.hi.map((v, i) => Math.round(v - all.lo[i])), [598, 590, 848]);
  const [, , pump, motor] = P; assert.ok(pump.hi[0] <= motor.lo[0] + 1e-6, "to dele samme sted ligger ved siden af hinanden");
  const dv = new DataView(Mo.stl(P)); assert.equal(dv.getUint32(80, true), P.reduce((n, p) => n + p.tris.length / 9, 0)); assert.equal(dv.byteLength, 84 + dv.getUint32(80, true) * 50);
  assert.deepEqual(Mo.build3d({ form: "box", dims: { width: dim(598) }, parts: [] }), []); assert.deepEqual(Mo.missing({ form: "box", dims: { width: dim(598) } }), ["height", "depth"]); assert.deepEqual(Mo.missing(null), ["width", "height", "depth"]);
});
test("teknik-model: måltegningen viser målene med kilde, mærker egne mål og tegner skønnede dele stiplet", () => {
  const S = Mo.sheet(GEO, { name: "Vaskemaskinen", model: "Nordvask NV-7412 X", date: "26.12.2026" }), svg = S.ark.svg();
  assert.equal(Mo.scaleName(S.scale), "1:10"); for (const t of [">598<", ">848<", ">590 *<", "Set forfra", "Set fra siden", "Set oppefra", "målt af dig", "fra fabrikanten", "848 x 598 x 590 mm", "skala 1:10", "2  Afløbspumpe", "kan ikke bruges til fremstilling"]) assert.ok(svg.includes(t), t);
  assert.match(svg, /stroke-dasharray="2\.4 1\.2"/); assert.ok(S.ark.dxf().includes("SKJULT") && S.ark.dxf().endsWith("EOF\n"));
  assert.equal(Mo.sheet({ form: "box", dims: { width: dim(598) }, parts: [] }), null);
  const c = Mo.sheet({ form: "cylinder", dims: { diameter: dim(120), length: dim(300) }, parts: [] }); assert.equal(Mo.scaleName(c.scale), "1:5"); assert.ok(c.ark.svg().includes(">300<") && c.ark.svg().includes(">120<"));
  assert.match(Mo.cardHTML({ form: "box", dims: { width: dim(598) }, parts: [] }, (x) => x), /Fundet: Bredde 598 mm[\s\S]*name="height"[\s\S]*name="depth"/); assert.match(Mo.cardHTML(GEO, (x) => x), /data-built="1"[\s\S]*Ret mine egne mål/);
});

test("teknik: markeringer på fotoet står dér, AI'en pegede, og nøgletallene er rigtige tal", () => {
  const h = K.scanHTML([11, 12], [{ id: 12, kind: "plate", label: "Typeskilt", note: "", box: [100, 250, 300, 750] }, { id: 12, kind: "part", label: "<b>Motor", note: "slidt", box: [400, 0, 900, 500] }], true);
  assert.match(h, /class="tk-scan live"[\s\S]*data-full="12"[\s\S]*top:10\.0%;left:25\.0%;height:20\.0%;width:50\.0%[\s\S]*data-thumb="11"/); assert.ok(h.includes("&lt;b&gt;Motor <small>slidt</small>") && !h.includes("<b>Motor"));
  assert.equal(K.scanHTML([]), ""); assert.ok(!K.scanHTML([5]).includes("tk-marks"));
  const o = { confidence: 0.98, status: "identified", counts: { manufacturer: 4, single: 2, hypothesis: 3 }, components: [1, 2], documents: [1], facts: [{ kind: "spec", name: "Effekt", text: "2300 W", status: "user" }, { kind: "spec", name: "Gæt", text: "5 kg", status: "hypothesis" }] };
  const t = K.hudHTML(o); assert.match(t, /aria-label="Genkendelse 98 %"/); assert.match(t, /Med kilde<\/dt><dd>6</); assert.match(t, /Antagelser<\/dt><dd>3</); assert.match(t, /Effekt<\/dt><dd>2300 W</); assert.ok(!t.includes("5 kg"));
});
test("teknik-model: tegningen har isometri og data, og skærmudgaven er samme streger i lys", () => {
  const S = Mo.sheet(GEO, { specs: [["Effekt", "2300 W", "Oplyst af dig"]] }), svg = S.ark.svg(), h = Mo.holo(svg);
  assert.ok(svg.includes("Isometrisk (ikke i skala)") && svg.includes("Effekt: 2300 W  (oplyst af dig)"));
  assert.ok(!h.includes("#111111") && !h.includes('fill="#ffffff"') && h.includes("currentColor"));
  assert.equal((h.match(/<path/g) || []).length, (svg.match(/<path/g) || []).length);
});
