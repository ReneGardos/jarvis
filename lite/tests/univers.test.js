import { test } from "node:test";
import assert from "node:assert/strict";
import * as M from "../univers.js";
import { vilForretning } from "../biz-vil.js";

const CAT = [
  { id: "jura", label: "Juridisk hjælp", hint: "", cat: "Hjælp og tjek" }, { id: "firmatjek", label: "Firmatjek", hint: "CVR", cat: "Hjælp og tjek" },
  { id: "svindel", label: "Svindeltjek", hint: "", cat: "Hjælp og tjek" }, { id: "aftaletjek", label: "Gennemgå aftale", hint: "", cat: "Hjælp og tjek" },
  { id: "beton", label: "Beton", hint: "m³ og sække", cat: "Beregnere" }, { id: "uvaerdi", label: "U-værdi", hint: "", cat: "Beregnere" },
  { id: "kursalarm", label: "Kursalarmer", hint: "", cat: "Investering" }, { id: "traderscan", label: "Trader: scan", hint: "", cat: "Investering" },
  { id: "tegning", label: "Tegning", hint: "CAD", cat: "Byggeri og bolig" }, { id: "byggesag", label: "Byggesag", hint: "", cat: "Byggeri og bolig" },
  { id: "invest", label: "Investering", hint: "", cat: "Investering" }, { id: "code", label: "Webstudie", hint: "", cat: "Web og apps" },
];

test("indbyggede universer samler Hjælp og tjek + Investering og alle beregnere", () => {
  assert.deepEqual(M.listUniverses({}).map((u) => u.id), ["biz", "raad", "beregn"]);
  const raad = M.getUniverse({}, "raad");
  const tools = raad.tiles.filter((t) => t.kind === "tool").map((t) => t.ref);
  for (const id of ["jura", "lovopslag", "aftaletjek", "klagebrev", "minesager", "svindel", "firmatjek", "invest", "investbud", "aktier", "kursalarm", "traderscan", "tidsmaskine", "papirkonto"]) assert.ok(tools.includes(id), id);
  assert.ok(raad.tiles.some((t) => t.kind === "widget" && t.ref === "frister"));
  assert.deepEqual(M.dims(raad.tiles[0]), { w: 2, h: 2 }, "jura er stor");
  const b = M.getUniverse({}, "beregn").tiles.map((t) => t.ref);
  for (const id of ["uvaerdi", "beton", "moms", "laan", "co2", "build", "resultater"]) assert.ok(b.includes(id), id);
  assert.ok(M.isCalc("beton") && M.isCalc("uvaerdi") && !M.isCalc("jura"));
});

test("områder fra Mere er universer", () => {
  assert.deepEqual(M.listAreas(CAT), ["Byggeri og bolig", "Web og apps"]);
  const a = M.getUniverse({}, "cat:Byggeri og bolig", CAT);
  assert.equal(a.navn, "Byggeri og bolig"); assert.equal(a.ikon, "home");
  assert.deepEqual(a.tiles.filter((t) => t.kind === "tool").map((t) => t.ref), ["tegning", "byggesag"]);
  assert.ok(a.tiles.some((t) => t.ref === "opgaver"));
  assert.equal(M.getUniverse({}, "cat:Findes ikke", CAT), null);
  const u = {}; M.setTiles(u, "cat:Byggeri og bolig", M.addTile(a.tiles, "tool", "beton"));
  assert.equal(M.getUniverse(u, "cat:Byggeri og bolig", CAT).tiles.length, a.tiles.length + 1);
  assert.throws(() => M.removeUniverse(u, "cat:Byggeri og bolig"));
  assert.equal(M.findUniverse(u, "byggeri og bolig universet", CAT).id, "cat:Byggeri og bolig");
});

test("størrelse: træk (1-4), knap, gamle s/m/l-felter", () => {
  assert.deepEqual(M.dims({ size: "l" }), { w: 2, h: 2 });
  assert.deepEqual(M.dims({ w: 9, h: 0 }), { w: 4, h: 1 });
  let t = M.getUniverse({}, "raad").tiles;
  const id = t[1].id;
  t = M.setSize(t, id, 3, 4); assert.deepEqual(M.dims(t[1]), { w: 3, h: 4 });
  t = M.setSize(t, id, 1, 1); t = M.resizeTile(t, id); assert.deepEqual(M.dims(t[1]), { w: 2, h: 1 });
  t = M.resizeTile(t, id); assert.deepEqual(M.dims(t[1]), { w: 2, h: 2 });
  const u = {}; M.setTiles(u, "raad", [{ id: "x", kind: "tool", ref: "jura", size: "m" }]);
  assert.deepEqual(u.layout.raad[0], { id: "x", kind: "tool", ref: "jura", w: 2, h: 1 });
});

test("flyt, fjern, tilføj, fastgjort beregner – og nulstil", () => {
  const u = {};
  let t = M.getUniverse(u, "raad").tiles;
  const first = t[0].id;
  t = M.moveTile(t, 0, 3); assert.equal(t[3].id, first);
  t = M.removeTile(t, first); assert.ok(!t.some((x) => x.id === first));
  const n = t.length;
  t = M.addTile(t, "tool", "firmatjek"); assert.equal(t.length, n, "samme værktøj kun én gang");
  t = M.addTile(t, "calc", "beton"); assert.deepEqual(M.dims(t.at(-1)), { w: 2, h: 3 });
  t = M.addTile(t, "calc", "beton"); assert.equal(t.length, n + 1);
  M.setTiles(u, "raad", t);
  assert.equal(M.getUniverse(u, "raad").tiles.length, n + 1);
  M.resetUniverse(u, "raad");
  assert.equal(M.getUniverse(u, "raad").tiles.length, M.defaultTiles("raad").length);
});

test("eget univers, skabeloner og navne", () => {
  const u = {};
  const c = M.newUniverse(u, { navn: "Tilbygning 2027", ikon: "bricks", tekst: "anneks", tools: ["tegning", "beton", "beton", "firmatjek"] });
  const tools = c.tiles.filter((t) => t.kind === "tool");
  assert.equal(tools.length, 3);
  assert.deepEqual(M.dims(tools[0]), { w: 2, h: 2 });
  assert.ok(c.tiles.some((t) => t.ref === "note") && c.tiles.some((t) => t.ref === "resultater") && c.tiles.some((t) => t.ref === "firmaer"));
  assert.throws(() => M.newUniverse(u, { navn: "tilbygning 2027" }), /allerede/);
  assert.throws(() => M.newUniverse(u, { navn: "  " }), /navn/);
  const a = M.fromTemplate(u, "byg"), b = M.fromTemplate(u, "byg");
  assert.equal(a.navn, "Byggeprojekt"); assert.equal(b.navn, "Byggeprojekt 2");
  assert.equal(M.listUniverses(u).length, 6);
  assert.equal(M.findUniverse(u, "beregnere").id, "beregn");
  assert.equal(M.findUniverse(u, "jura og penge").id, "raad");
  M.removeUniverse(u, c.id); assert.equal(M.listUniverses(u).length, 5);
});

test("kommandolinjen forstår tilføj, fjern, større, flyt – resten går til Jarvis", () => {
  assert.deepEqual(M.parseCommand("tilføj beton", CAT), { op: "add", ref: "beton" });
  assert.deepEqual(M.parseCommand("Tilføj u-værdi", CAT), { op: "add", ref: "uvaerdi" });
  assert.deepEqual(M.parseCommand("læg mine beregninger ind", CAT), { op: "addw", widget: "resultater" });
  assert.deepEqual(M.parseCommand("fjern trader scan", CAT), { op: "remove", ref: "traderscan" });
  assert.deepEqual(M.parseCommand("gør firmatjek større", CAT), { op: "bigger", ref: "firmatjek" });
  assert.deepEqual(M.parseCommand("mindre kursalarmer", CAT), { op: "smaller", ref: "kursalarm" });
  assert.deepEqual(M.parseCommand("flyt kursalarmer først", CAT), { op: "first", ref: "kursalarm" });
  assert.deepEqual(M.parseCommand("åbn beton", CAT), { op: "open", ref: "beton" });
  assert.equal(M.parseCommand("tilføj rumskib", CAT).op, "unknown");
  assert.equal(M.parseCommand("Hvad koster en advokat i timen?", CAT), null);
  assert.equal(M.parseCommand("Er 1-2-3 rent til at stole på", CAT), null);

  let t = M.getUniverse({}, "raad").tiles;
  let r = M.applyCommand(t, { op: "bigger", ref: "svindel" }); assert.equal(r.msg, "Større");
  assert.deepEqual(M.dims(r.tiles.find((x) => x.ref === "svindel")), { w: 2, h: 1 });
  r = M.applyCommand(r.tiles, { op: "first", ref: "kursalarm" }); assert.equal(r.tiles[0].ref, "kursalarm");
  r = M.applyCommand(r.tiles, { op: "remove", widget: "papir" }); assert.ok(!r.tiles.some((x) => x.ref === "papir"));
  r = M.applyCommand(r.tiles, { op: "add", ref: "tegning" }); assert.equal(r.tiles.at(-1).ref, "tegning");
  assert.equal(M.applyCommand(r.tiles, { op: "add", ref: "tegning" }).msg, "Det er her allerede");
  assert.equal(M.applyCommand(r.tiles, { op: "remove", ref: "code" }).msg, "Det er ikke i universet");
});

test("forslag, AI-design og resultater", () => {
  const s = M.suggestTools("Jeg skal bygge et anneks og finde en håndværker", CAT);
  assert.ok(s.includes("tegning") && s.includes("beton") && s.includes("firmatjek"), s.join());
  assert.ok(!s.includes("invest"));
  assert.deepEqual(M.suggestTools("", CAT), []);
  assert.deepEqual(M.suggestWidgets(["beton", "firmatjek", "jura"]), ["resultater", "frister", "firmaer"]);
  const msgs = M.designMessages("anneks", CAT);
  assert.ok(msgs[0].content.includes("beton: Beton"));
  const d = M.parseDesign('Her: {"navn":"Anneks","ikon":"🏠","tools":["tegning","finder-ikke","beton"],"store":["tegning"],"widgets":["resultater","x"]}', CAT);
  assert.deepEqual(d.tools, ["tegning", "beton"]); assert.deepEqual(d.store, { tegning: [2, 2] }); assert.deepEqual(d.widgets, ["resultater"]);
  assert.equal(M.parseDesign("ingen json", CAT), null);
  const u = {};
  for (const t of ["a", "b", "c", "d", "e", "f", "g", "b"]) M.noteUsed(u, "beregn", t);
  assert.deepEqual(u.recent.beregn, ["b", "g", "f", "e", "d", "c"]);
  M.noteResult(u, "beregn", "beton", "2,5 m³ beton"); M.noteResult(u, "beregn", "beton", "3 m³ beton");
  assert.equal(u.results.beregn.beton.text, "3 m³ beton");
});

test("Jarvis' overblik: frister først, så næste skridt", () => {
  const ins = M.insights({
    navn: "Jura, tjek og penge", tools: ["jura", "minesager", "firmatjek", "kursalarm", "papirkonto", "beton"], today: "2026-12-27",
    cases: [{ titel: "Håndværker", status: "åben", frister: [{ hvad: "Reklamation", dato: "2026-12-29" }, { hvad: "Gammel", dato: "2026-12-01" }, { hvad: "Langt ude", dato: "2027-06-01" }] }],
    alerts: [], paper: { handler: 0 }, tasks: [{ title: "Ring til VVS", due: "2026-12-27T09:00" }, { title: "Senere", due: "2027-01-05" }],
    results: {}, watch: [], labels: { beton: "Beton" },
  });
  assert.match(ins[0].tekst, /Om 2 dage: Reklamation/); assert.equal(ins[0].tone, "fare"); assert.equal(ins[0].ikon, "clock"); assert.equal(ins[0].open, "minesager");
  assert.ok(!ins.some((x) => /Gammel|Langt ude/.test(x.tekst)));
  assert.match(ins[1].tekst, /1 opgave i dag: Ring til VVS/);
  assert.ok(ins.some((x) => x.open === "kursalarm") && ins.some((x) => x.open === "firmatjek") && ins.some((x) => x.open === "papirkonto"));
  assert.ok(ins.some((x) => x.open === "beton" && /regner direkte/.test(x.tekst)));
  const two = M.insights({ navn: "Byg", tools: ["beton", "tag"], results: { beton: { text: "3 m³" }, tag: { text: "120 m²" } }, labels: { beton: "Beton", tag: "Tag" } });
  assert.match(two[0].tekst, /2 beregninger/); assert.match(two[0].ask, /- Beton: 3 m³\n- Tag: 120 m²/);
  const own = M.insights({ navn: "Anneks", tekst: "bygge anneks", egen: true, tools: [] });
  assert.match(own[0].ask, /Anneks.*bygge anneks/);
  assert.equal(M.insights({ navn: "Tomt" }).length, 1);
  assert.ok(M.getUniverse({}, "raad").tiles.some((t) => t.ref === "overblik"));
  const u = {}; const c = M.newUniverse(u, { navn: "X", tools: ["beton"] });
  assert.equal(c.tiles.filter((t) => t.kind === "widget")[0].ref, "overblik");
});

test("skift til et andet univers med kommando", () => {
  assert.deepEqual(M.parseCommand("skift til beregnere", CAT), { op: "goto", text: "beregnere" });
  assert.deepEqual(M.parseCommand("Gå til universet Byggeri og bolig", CAT), { op: "goto", text: "byggeri og bolig" });
  assert.deepEqual(M.parseCommand("åbn byggeri og bolig universet", CAT), { op: "goto", text: "byggeri og bolig" });
});

test("links, historik, kontekst til Jarvis og rapport", () => {
  const l = M.linkTile("https://www.bygningsreglementet.dk/Tekniske-bestemmelser");
  assert.equal(l.kind, "link"); assert.equal(l.titel, "bygningsreglementet.dk"); assert.deepEqual(M.dims(l), { w: 2, h: 1 });
  assert.equal(M.linkTile("javascript:alert(1)"), null); assert.equal(M.linkTile("ikke en adresse"), null);
  const u = {};
  M.logEvent(u, "raad", "↗", "Åbnede Firmatjek", 1000); M.logEvent(u, "raad", "↗", "Åbnede Firmatjek", 5000); M.logEvent(u, "raad", "🧮", "Beton: 3 m³", 9000);
  assert.equal(u.log.raad.length, 2); assert.equal(u.log.raad[1].ts, 5000);
  for (let i = 0; i < 50; i++) M.logEvent(u, "raad", "•", "x" + i, 10000 + i * 70000);
  assert.equal(u.log.raad.length, 40);
  assert.equal(M.universePrompt("Hvad koster det?", { navn: "Byg" }), "Hvad koster det?");
  const p = M.universePrompt("Hvad koster det?", { navn: "Anneks", tekst: "anneks 25 m²", noter: ["Start i april", ""], resultater: [["Beton", "3 m³"]] });
  assert.ok(p.startsWith("Hvad koster det?")); assert.match(p, /Formål: anneks 25 m²\nNote: Start i april\nBeregning – Beton: 3 m³/);
  assert.equal(M.universeLabel(p), "Hvad koster det?  ·  Anneks"); assert.equal(M.universeLabel("almindelig"), null);
  assert.deepEqual(M.parseCommand("lav en rapport", []), { op: "report" });
  const r = M.reportPrompt({ navn: "Anneks", resultater: [["Beton", "3 m³"]], frister: ["2027-01-05: Svar"], noter: ["April"] });
  assert.match(r, /doc_create/); assert.equal(M.universeLabel(r), "Rapport over Anneks"); assert.match(r, /- Beton: 3 m³/); assert.match(r, /- 2027-01-05: Svar/); assert.match(r, /- April/);
  assert.ok(M.insights({ navn: "A", tools: ["beton"], results: { beton: { text: "3" } } }).some((x) => x.report));
  assert.ok(M.getUniverse({}, "raad").tiles.some((t) => t.ref === "kurser"));
  assert.equal(M.suggestWidgets(["aktier"])[0], "kurser");
});

test("fri placering: faste pladser, huller og skub nedad", () => {
  const t = [{ id: "a", kind: "tool", ref: "x", w: 2, h: 2 }, { id: "b", kind: "tool", ref: "y", w: 1, h: 1 }, { id: "c", kind: "tool", ref: "z", w: 2, h: 1 }];
  const p = M.placeAll(t, 6);
  assert.deepEqual(p.map((b) => [b.x, b.y]), [[0, 0], [2, 0], [3, 0]]);
  let m = M.moveTo(t, "b", 5, 3, 6);
  assert.deepEqual(m.find((x) => x.id === "b").p["6"], [5, 3]);
  assert.deepEqual(M.placeAll(m, 6).find((b) => b.id === "b"), { id: "b", w: 1, h: 1, x: 5, y: 3 });
  m = M.moveTo(m, "c", 0, 0, 6);   // c oven på a → a skubbes ned under c
  const pl = Object.fromEntries(M.placeAll(m, 6).map((b) => [b.id, [b.x, b.y]]));
  assert.deepEqual(pl.c, [0, 0]); assert.deepEqual(pl.a, [0, 1]);
  assert.deepEqual(M.placeAll(m, 8).map((b) => b.id), ["a", "b", "c"], "andet antal kolonner har sine egne pladser");
  m = M.settle(M.setSize(m, "c", 4, 2), "c", 6);
  const p2 = Object.fromEntries(M.placeAll(m, 6).map((b) => [b.id, b]));
  assert.equal(p2.a.y, 2, "a skubbes ned, når c bliver højere");
  assert.deepEqual(M.moveTo(t, "a", 99, -3, 6).find((x) => x.id === "a").p["6"], [4, 0], "holdes inden for kanten");
});

test("farver og del/importér univers", () => {
  const u = { farver: { raad: "#F472B6" }, fri: { raad: true } };
  assert.equal(M.getUniverse(u, "raad").farve, "#F472B6"); assert.equal(M.getUniverse(u, "raad").fri, true);
  const c = M.newUniverse(u, { navn: "Anneks", tools: ["tegning", "beton"] });
  c.tiles.push(M.linkTile("https://br18.dk"), { id: "q", kind: "tool", ref: "hemmelig-ukendt", w: 1, h: 1 });
  const ex = M.exportUniverse(M.getUniverse(u, c.id));
  assert.equal(ex.jarvisUnivers, 1); assert.ok(ex.tiles.every((t) => !t.id && !t.p));
  const store = { custom: [{ id: "z", navn: "Anneks", tiles: [] }] };
  const im = M.importUniverse(store, JSON.stringify(ex), [{ id: "tegning" }, { id: "beton" }]);
  assert.equal(im.navn, "Anneks 2");
  assert.deepEqual(im.tiles.filter((t) => t.kind === "tool").map((t) => t.ref), ["tegning", "beton"]);
  assert.ok(im.tiles.some((t) => t.kind === "link") && im.tiles.some((t) => t.ref === "overblik"));
  assert.throws(() => M.importUniverse(store, "{}", []), /ikke et univers/);
  assert.throws(() => M.importUniverse(store, "ikke json", []), /ikke et univers/);
});

test("ingen emojis: universer, skabeloner, områder og overblik bruger streg-ikoner", () => {
  const emoji = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;
  for (const u of M.listUniverses({})) assert.ok(M.UNIV_ICONS.includes(u.ikon), u.ikon);
  for (const t of M.TEMPLATES) assert.ok(M.UNIV_ICONS.includes(t.ikon) || ["wrench"].includes(t.ikon), t.ikon);
  for (const c of ["Web og apps", "Teknik og reparation", "Byggeri og bolig", "Rengøring", "Noget nyt"]) assert.ok(!emoji.test(M.areaIkon(c)));
  const ins = M.insights({ navn: "A", tools: ["jura", "kursalarm", "firmatjek", "papirkonto", "beton", "investbud"], results: { beton: { text: "1" } }, noter: ["en lang note her"] });
  for (const x of ins) { assert.ok(!emoji.test(x.ikon + x.tekst), x.ikon + x.tekst); }
  const u = {}; assert.equal(M.newUniverse(u, { navn: "Z", ikon: "🚀" }).ikon, "spark");
});

test("find mens du skriver og åbn ved præcist navn", () => {
  const items = [{ id: "1", navn: "Firmatjek", tekst: "Firmatjek CVR, ejere firmatjek", open: "firmatjek" }, { id: "2", navn: "Svindeltjek", tekst: "Svindeltjek Er beskeden falsk svindel", open: "svindel" },
    { id: "3", navn: "Næste frister", tekst: "Næste frister frister", open: null }];
  assert.deepEqual(M.filterTiles("tjek", items), ["1", "2"]);
  assert.deepEqual(M.filterTiles("cvr ejere", items), ["1"]);
  assert.deepEqual(M.filterTiles("frist", items), ["3"]);
  assert.equal(M.filterTiles("a", items), null);
  assert.equal(M.exactTool("firmatjek", items).open, "firmatjek");
  assert.equal(M.exactTool("Svindel-tjek", items).open, "svindel");
  assert.equal(M.exactTool("Næste frister", items), null, "live-felter åbnes ikke");
  assert.equal(M.exactTool("tjek", items), null);
});

test("selvtænkende: tal fra teksten, plan uden AI, AI-plan og problemer", () => {
  assert.deepEqual(M.extractValues("anneks på 6 x 4 m, 35 grader tag og 12 cm betonplade"), { laengde_m: 6, bredde_m: 4, areal_m2: 24, haeldning_grader: 35, tykkelse_m: 0.12 });
  assert.deepEqual(M.extractValues("lån på 2,5 mio til 4,5 % rente over 30 år"), { hovedstol: 2500000, rente_pct: 4.5, aar: 30 });
  assert.equal(M.extractValues("lån på 1.200.000 kr").hovedstol, 1200000);
  const v = M.extractValues("gulv i et rum på 16 m2"); assert.equal(v.laengde_m, 4); assert.equal(v.areal_m2, 16);
  const p = M.rulePlan("Jeg skal bygge et anneks på 6 x 4 m med 35 grader tag og 12 cm betonplade");
  assert.deepEqual(p.trin.map((t) => t.tool), ["beton", "tag", "gulv"]);
  assert.equal(p.trin[0].params.tykkelse_m, 0.12); assert.equal(p.trin[1].params.haeldning_grader, 35); assert.deepEqual(p.trin[0].antaget, []);
  const p2 = M.rulePlan("hvor meget beton til et fundament"); assert.ok(p2.trin[0].antaget.includes("laengde_m"), "manglende mål markeres som antaget");
  const p3 = M.rulePlan("beton til fundament", { shared: { laengde_m: 9, bredde_m: 3 } }); assert.equal(p3.trin[0].params.laengde_m, 9, "fælles mål bruges");
  assert.deepEqual(M.rulePlan("hvad koster en advokat").trin, []);
  assert.deepEqual(M.rulePlan("male stuen på 20 m2").trin[0].params.areal_m2, 54);
  assert.deepEqual(M.parseCommand("løs: anneks på 25 m2", []), { op: "solve", text: "anneks på 25 m2" });
  assert.equal(M.parseCommand("regn ud hvad et lån på 2 mio koster", []).op, "solve");
  const ai = M.parsePlan('{"forstaaelse":"Anneks","trin":[{"tool":"beton","params":{"laengde_m":6},"antaget":["10 cm"]},{"tool":"rm-rf","params":{}}],"forslag":[{"tool":"firmatjek","hvorfor":"Tjek håndværkeren"},{"tool":"ukendt"}],"spoerg":["Hvor står det?"]}', ["beton"], ["firmatjek"]);
  assert.deepEqual(ai.trin.map((t) => t.tool), ["beton"]); assert.equal(ai.forslag[0].tool, "firmatjek"); assert.equal(ai.forslag.length, 1); assert.equal(ai.kilde, "ai");
  assert.equal(M.parsePlan("nej", ["beton"]), null);
  const msgs = M.planMessages("anneks", { navn: "Byg" }, { beton: '{"tool":"beton"}' }, ["firmatjek"]);
  assert.match(msgs[0].content, /\{"tool":"beton"\}/); assert.match(msgs[0].content, /firmatjek/);
  assert.deepEqual(M.sharedFrom({ laengde_m: "6,5", form: "plade", spild_pct: 10, bredde_m: "" }), { laengde_m: 6.5 });
  assert.deepEqual(M.sharedFromResult("uvaerdi", "U-værdi for Ydervæg med 100 mm isolering: 0,354 W/m²K – PROBLEM: Over krav"), { u_efter: 0.354 });
  const pr = M.problems({ uvaerdi: { text: "U-værdi 0,354 W/m²K – PROBLEM: Over krav (krav 0,15)" }, beton: { text: "3 m³" } }, { uvaerdi: "U-værdi" });
  assert.equal(pr.length, 1); assert.equal(pr[0].tone, "fare"); assert.match(pr[0].solve, /^Løs problemet med U-værdi/);
  assert.equal(M.insights({ navn: "B", tools: ["uvaerdi"], results: { uvaerdi: { text: "x – PROBLEM: Over krav" } }, labels: { uvaerdi: "U-værdi" } })[0].solve.startsWith("Løs problemet"), true);
});

test("Forretning: business developer-universet sender sætninger, forretningsmotoren genkender", () => {
  const biz = M.getUniverse({}, "biz");
  assert.equal(biz.navn, "Forretning"); assert.equal(M.listUniverses({})[0].id, "biz");
  assert.ok(biz.tiles.filter((t) => t.kind === "biz").length >= 15);
  assert.ok(biz.tiles.some((t) => t.ref === "bizprojekter") && biz.tiles.some((t) => t.ref === "overblik"));
  const forvent = { ideer: "biz_ideas", startup: "biz_start", marked: "biz_research", konkurrenter: "biz_research", leverandoerer: "biz_research", budget: "biz_calc", rentabel: "biz_calc",
    krigsrum: "biz_warroom", forsoeg: "biz_experiment", strategi: "biz_lab", omsaetning: "biz_lab", automatisering: "biz_lab", opkoeb: "biz_lab", produkt: "biz_lab", plan: "business_plan", idetest: "idea_test",
    projekter: "biz_project", portefolje: "biz_portfolio" };
  const input = { ideer: "rengøring", startup: "vinduespudsning til erhverv med abonnement", marked: "erhvervsrengøring i Aarhus", konkurrenter: "vinduespudsning i Silkeborg", leverandoerer: "rengøringsmidler",
    budget: "en webshop med tøj", krigsrum: "Skal vi gå i gang med erhvervsrengøring?", forsoeg: "om kunder vil betale 499 kr om måneden", strategi: "mit rengøringsfirma", omsaetning: "rengøringsfirmaet",
    automatisering: "fakturering og opfølgning", opkoeb: "en lokal konkurrent", produkt: "et abonnement på vinduespudsning", plan: "erhvervsrengøring i Midtjylland", idetest: "rengøring som abonnement til børnefamilier" };
  for (const [id, tool] of Object.entries(forvent)) {
    const t = M.bizPrompt(id, input[id] || "");
    const hit = vilForretning(t, { tom: true });
    assert.equal(hit?.tool, tool, `${id}: "${t}" → ${JSON.stringify(hit)}`);
  }
  assert.equal(vilForretning(M.bizPrompt("fortsaet"), { projekt: true, nylig: true })?.tool, "biz_start");
  assert.equal(vilForretning(M.bizPrompt("hvadhvis", "prisen stiger 10 %"), { projekt: true })?.tool, "biz_whatif");
  assert.equal(M.findUniverse({}, "forretning").id, "biz");
});

test("Forretning: overblik over projekterne og Løs vælger den rette del", () => {
  const TRIN = [{ id: "ide", navn: "Idé" }, { id: "research", navn: "Undersøgelse" }, { id: "model", navn: "Forretningsmodel" }];
  const kontrol = (p) => ({ score: 40, punkter: p.navn === "Vinduer" ? [{ niveau: "fejl", tekst: "Der er ingen kilder endnu." }, { niveau: "advarsel", tekst: "Der er ikke regnet på økonomien." }] : [] });
  const liste = [{ slags: "projekt", navn: "Vinduer", ide: "vinduespudsning til erhverv", trin: { ide: { status: "klar" } }, beslutninger: [{ status: "foreslaaet", tekst: "Pris 499 kr" }], updatedAt: 2 },
    { slags: "projekt", navn: "Gammel", status: "afvist", updatedAt: 3 }];
  const ins = M.bizInsights(liste, { TRIN, kontrol });
  assert.equal(ins[0].tone, "fare"); assert.equal(ins[0].ask, "Undersøg markedet for vinduespudsning til erhverv");
  assert.ok(ins.some((x) => x.ask === "Lav et budget over 36 måneder for projektet Vinduer"));
  assert.ok(ins.some((x) => /næste trin er undersøgelse \(1 af 3 klar\)/.test(x.tekst) && x.ask === "Fortsæt projektet Vinduer"));
  assert.ok(ins.some((x) => /1 beslutning i Vinduer venter/.test(x.tekst)));
  assert.ok(!ins.some((x) => /Gammel/.test(x.tekst)));
  for (const x of ins) if (x.ask) assert.ok(vilForretning(x.ask, { tom: true, projekt: true, nylig: true }), x.ask);
  const tom = M.bizInsights([{ slags: "ideer", createdAt: 1, ideer: [{ navn: "Vinduespudsning" }] }]);
  assert.equal(tom[0].ask, "Byg en startup: Vinduespudsning");
  assert.equal(M.bizRoute("Skal vi købe konkurrenten?", vilForretning, { tom: true }).tool, "krigsrum");
  assert.equal(M.bizRoute("Skal vi købe firmaet Rent ApS?", vilForretning, { tom: true }).tool, "krigsrum");
  assert.equal(M.bizRoute("Find forretningsidéer inden for rengøring", vilForretning, { tom: true }).tool, "ideer");
  assert.equal(M.bizRoute("Find forretningsidéer inden for rengøring", vilForretning, { tom: true }).tekst, "Find forretningsidéer inden for rengøring");
  const r = M.bizRoute("vi mangler kunder og omsætningen falder");
  assert.ok(["omsaetning", "krigsrum", "marked"].includes(r.tool), r.tool);
  assert.match(M.bizRoute("noget helt andet").tekst, /^Krigsrum: /);
});

test("Forretning: Økonomi live – hvad-hvis-sætningen forstås af motoren, og likviditetslinjen", async () => {
  const { aendringer, FELT } = await import("../biz-regn.js");
  const base = { pris: 499, nye_kunder_md: 10, churn_pct_md: 3, cac: 400, loen_md: 30000 };
  const txt = M.whatIfText(base, { pris: 599, nye_kunder_md: 14, churn_pct_md: 2.5, cac: 350, loen_md: 35000 });
  assert.match(txt, /^Hvad hvis prisen er 599 kr og vi får 14 nye kunder/);
  const { patch } = aendringer(txt.replace(/^Hvad hvis /, ""), base);
  assert.equal(patch.pris, 599); assert.equal(patch.nye_kunder_md, 14); assert.equal(patch.churn_pct_md, 2.5); assert.equal(patch.cac, 350); assert.equal(patch.loen_md, 35000);
  assert.equal(vilForretning(txt, { projekt: true })?.tool, "biz_whatif");
  assert.equal(M.whatIfText(base, { pris: 499 }), "", "uændret = ingen sætning");
  for (const [k] of M.BIZ_SLIDERS) assert.ok(FELT[k], k);
  const c = M.cashPath([100, -50, 200], 240, 64); assert.match(c.d, /^M0\.0,/); assert.ok(c.zero > 0 && c.zero < 64);
  assert.equal(M.activeProject([{ slags: "projekt", id: "a", updatedAt: 1 }, { slags: "projekt", id: "b", updatedAt: 5 }]).id, "b");
  assert.equal(M.activeProject([{ slags: "projekt", id: "a", updatedAt: 1 }, { slags: "projekt", id: "b", updatedAt: 5 }], "a").id, "a");
});

test("Forretning: projektets cockpit – trin, huller med handling og beslutninger", () => {
  const TRIN = [{ id: "ide", navn: "Idé" }, { id: "research", navn: "Undersøgelse" }];
  const c = M.projectCockpit({ navn: "Vinduer", ide: "vinduespudsning", status: "undersoeges", trin: { ide: { status: "klar" } }, beslutninger: [{ status: "foreslaaet", tekst: "Pris 499" }, { status: "bekraeftet", tekst: "x" }] },
    { TRIN, kontrol: () => ({ score: 30, punkter: [{ niveau: "fejl", tekst: "Der er ingen kilder endnu." }, { niveau: "ok", tekst: "fint" }] }) });
  assert.equal(c.klar, 1); assert.equal(c.naeste, "Undersøgelse"); assert.equal(c.trin[1].naeste, true);
  assert.deepEqual(c.huller, [{ niveau: "fejl", tekst: "Der er ingen kilder endnu.", ask: "Undersøg markedet for vinduespudsning" }]);
  assert.deepEqual(c.beslut, [{ tekst: "Pris 499" }]); assert.equal(c.score, 30);
  assert.equal(M.projectCockpit(null), null);
});

test("Forretning: sammenlign projekter med motorens regnekerne", async () => {
  const { regn } = await import("../biz-regn.js");
  const liste = [
    { id: "a", slags: "projekt", navn: "Vinduer", antagelser: { model: "abonnement", pris: 499, nye_kunder_md: 10, churn_pct_md: 3, cac: 400, faste_md: 6000 } },
    { id: "b", slags: "projekt", navn: "Webshop", antagelser: { model: "engangs", pris: 300, nye_kunder_md: 40, cac: 150, faste_md: 20000, startinvestering: 200000, egenkapital: 50000 } },
    { id: "c", slags: "projekt", navn: "Uden budget" }];
  const c = M.compareProjects(liste, { regn, kontrol: (p) => ({ score: p.id === "a" ? 60 : 40 }) });
  assert.deepEqual(c.rows.map((r) => r.navn), ["Vinduer", "Webshop"]);
  assert.equal(c.best.kontrol, "a");
  assert.ok(c.rows[1].kapitalbehov > 0, "webshoppen mangler penge");
  assert.equal(c.best.kapitalbehov, "a");
  assert.equal(c.foerer.id, "a");
  assert.equal(M.compareProjects([liste[0]], { regn }).foerer, null);
});
