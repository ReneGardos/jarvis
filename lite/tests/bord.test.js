import { test } from "node:test";
import assert from "node:assert/strict";
import * as B from "../bord.js";
import { emptyScene, resolve } from "../sketch.js";
import { docToDesign } from "../grafik-templates.js";

const make = (...kinds) => kinds.reduce((b, k) => B.newPanel(b, { kind: k, title: k === "graf" ? "Omsætning" : "" , chart: { items: [["Jan", 10], ["Feb", 20]] } }).board, B.emptyBoard());
const it = (t, b = B.emptyBoard()) => B.boardIntent(t, b);

test("tal, der bliver sagt", () => {
  const d = B.parseData("omsætningen i januar 10, februar 20 og marts 15 kroner"); assert.deepEqual([d.title, d.unit, d.items.map((x) => x.label + x.value).join()], ["Omsætningen", "kr.", "Januar10,Februar20,Marts15"]);
  assert.deepEqual(B.parseData("2023 100, 2024 150 og 2025 210").items.map((x) => x.value), [100, 150, 210]);
  assert.deepEqual(B.parseData("salg: Anna 1.250, Bo 2,5 tusind").items.map((x) => x.value), [1250, 2500]);
  assert.deepEqual(B.parseData("æbler er 5 og pærer er 7").items, [{ label: "Æbler", value: 5 }, { label: "Pærer", value: 7 }]);
  assert.equal(B.parseData("vejret i dag"), null);
});

test("træk frem: tegning, 3D, graf, billede og pdf", () => {
  for (const [t, kind, x] of [["Lav et lærred", "tegning"], ["Jarvis, lav en 3D-tegning af en bil", "tegning", "3d"], ["lav en pdf", "dok"], ["Lav en PDF-fil", "dok"], ["åbn et nyt dokument", "dok"], ["skriv en rapport om solenergi", "dok"],
    ["lav en graf med januar 10, februar 20 og marts 15", "graf"], ["vis mig en lagkage over husleje 5000, mad 3000 og transport 1200", "graf", "pie"], ["lav en graf over min omsætning", "graf"], ["træk en graf frem", "graf"], ["vis mig et billede af en tiger", "billede"]]) {
    const r = it(t); assert.ok(r, t); assert.equal(r[0].op, "new", t); assert.equal(r[0].kind, kind, t); if (x) assert.ok(r[0].mode === x || r[0].chart?.type === x, t);
  }
  assert.equal(it("lav en 3d-tegning af en bil")[0].pass, "tegn en bil"); assert.equal(it("lav en graf over min omsætning")[0].about, "min omsætning"); assert.ok(!it("lav en pdf")[0].about);
});

test("sæt det ene ind i det andet", () => {
  const b = make("tegning", "graf", "dok"), [t, g, d] = b.panels.map((p) => p.id);
  for (const s of ["sæt grafen ind i pdf'en", "put grafen over i PDF-en", "tag grafen og sæt den ind i dokumentet", "læg grafen ind i pdf-filen", "smid grafen over i dokumentet"]) assert.deepEqual(it(s, b), [{ op: "insert", from: [g], to: d }], s);
  assert.deepEqual(it("sæt tegningen og grafen ind i pdfen", b), [{ op: "insert", from: [t, g], to: d }]);
  assert.deepEqual(it("put det hele ind i pdf'en", b)[0].from, [t, g]);
  assert.deepEqual(it("sæt grafen ind i tegningen", b), [{ op: "insert", from: [g], to: t }]);
  const r = it("lav en pdf af grafen og tegningen", make("tegning", "graf")); assert.deepEqual(r.map((x) => x.op), ["new", "insert"]); assert.equal(r[1].from.length, 2);
  assert.deepEqual(it("sæt grafen ind i pdf'en", make("graf")).map((x) => x.op), ["new", "insert"], "pdf'en laves, hvis den ikke findes");
  assert.deepEqual(it("gem det hele som en pdf", make("tegning", "graf")).map((x) => x.op), ["new", "insert", "export"]);
});

test("styr panelerne – og lad tingene i tegningen være tegningens sag", () => {
  const b = { ...make("tegning", "graf", "dok"), active: "p1" };
  assert.deepEqual(it("gør grafen større", b)[0].op, "size"); assert.deepEqual(it("flyt grafen til venstre", b), [{ op: "move", id: "p2", dir: "venstre" }]);
  assert.deepEqual(it("luk grafen", b), [{ op: "close", ids: ["p2"] }]); assert.equal(it("luk alt", b)[0].ids.length, 3);
  assert.deepEqual(it("vis grafen", b), [{ op: "focus", id: "p2" }]); assert.deepEqual(it("træk omsætningen frem", b), [{ op: "focus", id: "p2" }]); assert.deepEqual(it("vis det hele", b), [{ op: "focus", id: "" }]);
  assert.deepEqual(it("lav grafen om til 3d", b), [{ op: "mode", id: "p2", mode: "3d" }]); assert.equal(it("lav grafen om til en lagkage", b)[0].chart.type, "pie"); assert.deepEqual(it("lav den om til 3D", b), [{ op: "mode", id: "p1", mode: "3d" }]);
  assert.deepEqual(it("gem pdf'en", b), [{ op: "export", id: "p3", as: "" }]);
  for (const t of ["gør den større", "gør bilen rød", "flyt den til venstre", "fjern den", "tegn et hus", "fjern træet", "sæt himmel og græs"]) assert.equal(it(t, b), null, t);
});

test("grafen kan rettes med ord, og blive til 3D-søjler", () => {
  const c = B.cleanChart({ title: "Salg", items: [["Januar", 10], ["Februar", 20]] });
  assert.equal(B.editChart(c, "tilføj marts 30").items[2].value, 30); assert.equal(B.editChart(c, "sæt januar til 12").items[0].value, 12); assert.equal(B.editChart(c, "fjern februar").items.length, 1); assert.equal(B.editChart(c, "kald den overskud").title, "Overskud"); assert.equal(B.editChart(c, "tegn et hus"), null);
  const s = B.chartScene(c); assert.equal(Object.keys(s.objects).length, 2); assert.ok(Math.abs(s.objects.søjle2.h / s.objects.søjle1.h - 2) < 0.01, "højderne passer til tallene"); assert.ok(s.shapes.some((x) => x.text === "Januar"));
});

test("dokumentet er levende: henvisning til grafen, og et fast billede, når grafen lukkes", () => {
  let b = make("graf", "dok"); let r = B.insert(b, ["p1"], "p2"); assert.deepEqual(r.ok, ["p1"]); r = B.insert(r.board, ["p1"], "p2"); assert.equal(r.board.panels[1].doc.sections.length, 1, "ikke to gange");
  b = B.closePanels(r.board, ["p1"], { p1: { url: "data:image/png;base64,AAAA", ratio: 0.6 } }); assert.equal(b.panels.length, 1); assert.equal(b.panels[0].doc.sections[0].image.ratio, 0.6);
  const d = docToDesign(b.panels[0].doc, "hav", 1, { cover: false }); assert.equal(d.pages.length, 1); const im = d.pages[0].els.find((e) => e.type === "image"); assert.ok(im && Math.abs(im.h / im.w - 0.6) < 0.01, "hele grafen, ikke beskåret"); assert.ok(d.pages[0].els.some((e) => e.id === "titel"));
  assert.ok(docToDesign({ title: "X", sections: [] }, "hav", 1).pages.length >= 1, "med forside som før");
});

test("en graf sat ind i en tegning får ledige navne og ødelægger intet", () => {
  const a = B.chartScene(B.cleanChart({ items: [["A", 1], ["B", 2]] })), j = B.joinScene(a, a); assert.equal(Object.keys(j.objects).length, 4); assert.equal(new Set(j.shapes.map((s) => s.id)).size, j.shapes.length); assert.deepEqual(resolve(j).slice(0, a.shapes.length), resolve(a)); assert.equal(B.joinScene(emptyScene(), a).shapes.length, a.shapes.length);
});

test("opstilling: inden for bordet, ingen overlap", () => {
  for (let n = 1; n <= 9; n++) { const b = make(...Array(n).fill("graf")); b.panels.forEach((p, i) => { assert.ok(p.x >= 0 && p.y >= 0 && p.x + p.w <= 1.001 && p.y + p.h <= 1.001, `${n}`); b.panels.slice(i + 1).forEach((q) => assert.ok(p.x + p.w <= q.x + 1e-6 || q.x + q.w <= p.x + 1e-6 || p.y + p.h <= q.y + 1e-6 || q.y + q.h <= p.y + 1e-6, `${n}: ${p.id} × ${q.id}`)); }); }
});

test("flere ønsker i én sætning, og hvornår bordet skal åbne", () => {
  assert.deepEqual(B.splitWishes("lav en graf med januar 10 og februar 20, og sæt den ind i pdf'en"), ["lav en graf med januar 10 og februar 20", "sæt den ind i pdf'en"]);
  assert.equal(B.splitWishes("tag grafen og sæt den ind i pdf'en").length, 1); assert.equal(B.splitWishes("tegn et hus og et træ").length, 1);
  for (const t of ["lav en graf over min omsætning", "åbn bordet", "lav en pdf", "lav et lærred", "lav en 3D-tegning af en raket", "vis mig et billede af en ørn", "lav en graf med a 1 og b 2 og sæt den ind i en pdf"]) assert.ok(B.wantsBoard(t), t);
  for (const t of ["tegn en raket", "skriv et brev til udlejeren", "lav en faktura til Hansen", "hvad er klokken", "lav en plantegning", "vis mine opgaver", "lav en flyer", "lav en rapport om solenergi som pdf"]) assert.ok(!B.wantsBoard(t), t);
});

test('på bordet er "vis dokumentet" bordets eget, men "gå til mail" er en side', () => {
  const b = make("graf", "dok", "tegning"); for (const s of ["vis dokumentet", "åbn dokumentet", "vis grafen", "vis tegningen", "luk dokumentet"]) assert.ok(it(s, b), s); for (const s of ["åbn opgaver", "åbn indbakken", "gå til mail"]) assert.equal(it(s, b), null, s);
});

test("AI'ens plan gøres sikker", () => {
  const b = make("graf"), p = B.cleanPlan({ say: "Klar", do: [{ op: "new", kind: "dok", title: "R", doc: { title: "R", sections: [{ title: "A", md: "B" }] } }, { op: "insert", from: ["p1", "p99"], to: "$ny" }, { op: "close", ids: ["p99"] }, { op: "format_disk" }, { op: "chart", id: "p1", chart: { items: [["x", "3"]] } }] }, b);
  assert.deepEqual(p.do.map((x) => x.op), ["new", "insert", "chart"]); assert.deepEqual(p.do[1].from, ["p1"]); assert.equal(p.do[2].chart.from, "ai"); assert.match(B.boardPrompt(b, "hej")[1].content, /Omsætning/);
});

test("grafen kan rettes, selv om et andet panel er valgt", () => {
  const b = { ...make("graf", "dok"), active: "p2" }, t = { ...make("graf", "tegning"), active: "p2" };
  for (const [s, bo] of [["tilføj april 50 til grafen", b], ["tilføj april 50", b], ["tilføj april 50 til grafen", t], ["i grafen tilføj april 50", t]]) { const r = it(s, bo); assert.equal(r?.[0].op, "chart", s); assert.equal(r[0].id, "p1"); assert.equal(r[0].chart.items.at(-1).value, 50); assert.equal(r[0].chart.items.at(-1).label, "April"); }
  assert.equal(it("tilføj april 50", t), null, "tegningen er valgt: det er tegningens sag");
});

test("når man selv har flyttet rundt, får nye paneler en ledig plads", () => {
  let b = make("graf", "dok"); b = { ...b, hand: true, panels: b.panels.map((p, i) => ({ ...p, x: 0, y: i * 0.5, w: 0.4, h: 0.5 })) }; const n = B.newPanel(b, { kind: "graf" }).board, p = n.panels[2];
  assert.ok(p.x >= 0.39, "ved siden af"); assert.deepEqual([n.panels[0].x, n.panels[1].y], [0, 0.5], "de andre bliver liggende"); assert.equal(B.closePanels(n, ["p1", "p2", "p3"]).hand, false);
});

test("\"pdf'en\" til sidst er en hel sætning", async () => {
  const { unfinished } = await import("../live-voice.js");
  for (const t of ["Sæt grafen ind i PDF'en.", "gem pdf’en", "gem PDF-en"]) assert.equal(unfinished(t), false, t); assert.equal(unfinished("tegn en"), true);
});

test("samlet bord: design, egne lister, farver, ret selv og spørgsmål", async () => {
  const D = await import("../bord-data.js"), b = { ...make("dok", "tegning", "graf"), active: "p1" };
  for (const t of ["lav en flyer til julefrokosten", "design et visitkort", "lav et opslag om tilbud på vinduespudsning"]) { const r = it(t, b); assert.equal(r?.[0].kind, "design", t); assert.equal(r[0].said, t); }
  assert.deepEqual(it("vis mine opgaver", b), [{ op: "new", kind: "liste", title: "Mine opgaver", src: "opgaver" }]); assert.equal(it("træk regningerne frem", b)[0].src, "regninger");
  assert.deepEqual(it("gør pdf'en grøn", b), [{ op: "look", id: "p1", look: "natur" }]); assert.equal(it("gør tegningen rød", b), null);
  assert.deepEqual(it("ret tegningen selv", b), [{ op: "edit", id: "p2" }]); assert.deepEqual(it("åbn tegningen i lærredet", b), [{ op: "edit", id: "p2" }]);
  assert.ok(B.isQuestion("hvor mange liter er en kubikmeter?") && B.isQuestion("Forklar fotosyntese") && !B.isQuestion("tegn en raket"));
  for (const t of ["skriv et brev til udlejeren om varmen", "lav en flyer til julefrokosten"]) { assert.ok(B.wantsBoard(t, { voice: true }), t); assert.ok(!B.wantsBoard(t), t + " (skrevet chat som før)"); }
  assert.ok(B.wantsBoard("træk mine opgaver frem")); assert.ok(!B.wantsBoard("vis mine opgaver"));
  const r = D.listRows("opgaver", { tasks: [{ title: "B", due: "2026-12-30T10:00" }, { title: "A", due: "2026-12-20T10:00" }, { title: "X", done: true }] }, new Date("2026-12-23T12:00")); assert.deepEqual(r.map((x) => [x.t, x.late]), [["A", true], ["B", false]]);
  assert.equal(D.listRows("regninger", { bills: [{ kreditor: "El", beloeb: 1200, forfald: "2026-12-28", status: "ubetalt" }, { kreditor: "V", beloeb: 1, status: "betalt" }] }).length, 1); assert.deepEqual(D.listRows("kunder", {}), []);
  const c = B.closePanels(B.insert(B.newPanel(B.newPanel(B.emptyBoard(), { kind: "svar", title: "S", md: "Hej" }).board, { kind: "dok" }).board, ["p1"], "p2").board, ["p1"], { p1: { md: "Hej" } }); assert.equal(c.panels[0].doc.sections[0].md, "Hej");
});
