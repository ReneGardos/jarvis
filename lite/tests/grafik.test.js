import { test } from "node:test";
import assert from "node:assert/strict";
import { FORMATS, applyOps, cleanDesign, cleanEl, corners, designIntent, designPrompt, describe, dragEl, hit, newEl, parseJson, partialEls, pick, reformat, snapTo, wantsDesign, wrapText } from "../grafik.js";
import { PALETTES, TEMPLATES, fromTemplate, recolor } from "../grafik-templates.js";
import { scaleFor, fileBase } from "../grafik-pdf.js";

test("lav en flyer / plakat / invitation åbner Design-studiet – tekster og tegninger gør ikke", () => {
  for (const t of ["Lav en flyer til julefrokosten", "design en plakat til udsalget", "lav et instagram opslag om vores tilbud", "Jarvis, kan du lave en invitation til min fødselsdag", "lav et visitkort", "åbn designstudiet", "lav en præsentation om strategi"]) assert.ok(wantsDesign(t), t);
  for (const t of ["skriv et brev til udlejer", "tegn en raket", "hvad er klokken", "lav et tilbud til Hansen"]) assert.ok(!wantsDesign(t), t);
});

test("lokale kommandoer i studiet", () => {
  const m = (t) => designIntent(t).mode;
  assert.equal(m("gem som pdf"), "pdf"); assert.equal(m("lav det til en pdf"), "pdf"); assert.equal(m("gem som billede"), "png");
  assert.equal(m("fortryd"), "undo"); assert.equal(m("gentag"), "redo"); assert.equal(m("næste side"), "next"); assert.equal(m("nyt design"), "new");
  assert.deepEqual(designIntent("skift til instagram-opslag"), { mode: "format", format: "ig" });
  for (const t of ["gør titlen større", "brug rød som baggrund", "tilføj et billede af en hund"]) assert.equal(m(t), "ai", t);
});

test("elementer gøres sikre", () => {
  const f = FORMATS.a4;
  assert.equal(cleanEl({ type: "script" }, f), null);
  assert.equal(cleanEl({ type: "text", text: "  " }, f), null);
  assert.equal(cleanEl({ type: "image", src: "javascript:alert(1)" }, f), null);
  const t = cleanEl({ type: "text", text: "Hej", font: "comic", size: 9999, color: "rød", weight: 650, bold: true }, f);
  assert.equal(t.font, "sans"); assert.equal(t.size, 400); assert.equal(t.color, "#e53935"); assert.equal(t.weight, 700);
  const r = cleanEl({ type: "rect", fill: "url(x)", x: "10", w: -4 }, f);
  assert.equal(r.fill, "#1e66f5"); assert.equal(r.x, 10); assert.equal(r.w, 2);
  assert.equal(cleanEl({ type: "line" }, f).stroke, "#111111");
  const d = cleanDesign({ format: "nope", pages: [{ els: [{ type: "rect", id: "a" }, { type: "rect", id: "a" }] }] });
  assert.equal(d.format, "a4"); assert.notEqual(d.pages[0].els[0].id, d.pages[0].els[1].id);
  assert.equal(cleanDesign({}).pages.length, 1);
});

test("tekstombrydning", () => {
  const m = (s) => s.length * 10;
  assert.deepEqual(wrapText("en to tre fire", 70, m), ["en to", "tre", "fire"]);
  assert.deepEqual(wrapText("a\n\nb", 100, m), ["a", "", "b"]);
  assert.deepEqual(wrapText("Supercalifragilistic", 50, m), ["Super", "calif", "ragil", "istic"]);
});

test("ramme, hit-test, træk, skalér, drej og hjælpelinjer", () => {
  const e = { x: 100, y: 100, w: 200, h: 100, rot: 0, type: "rect" };
  assert.ok(hit(e, 150, 150)); assert.ok(!hit(e, 50, 50));
  const r = { ...e, rot: 90 };
  assert.ok(hit(r, 200, 200)); assert.ok(!hit(r, 110, 110), "drejet 90°: hjørnet er udenfor");
  assert.equal(corners(e)[2][0], 300);
  const page = { els: [e, { ...e, id: "top", x: 120 }] };
  assert.equal(pick(page, 150, 150).id, "top");
  assert.equal(pick({ els: [{ ...e, lock: true }] }, 150, 150), null);
  assert.deepEqual([dragEl(e, "move", [10, 5]).x, dragEl(e, "move", [10, 5]).y], [110, 105]);
  assert.equal(dragEl(e, "se", [100, 0], { keep: true }).h, 150);
  assert.equal(dragEl({ ...e, type: "text", size: 20 }, "se", [200, 0], { keep: true }).size, 40);
  assert.equal(dragEl(e, "rot", [178, 0]).rot, 90, "drej klikker på 90°");
  const s = snapTo({ x: 295, y: 10, w: 200, h: 50 }, { w: 794, h: 1123 }, 10);
  assert.equal(s[0], 2, "midten trækkes ind på sidens midte (397)");
});

test("ændringer: nyt design, tilføj, ret, fjern, forrest, ny side, slet side, format", () => {
  let d = cleanDesign({ format: "a4", pages: [{}] });
  let r = applyOps(d, { title: "Flyer", pages: [{ bg: "#ff0000", els: [{ id: "titel", type: "text", text: "Hej", size: 40 }, { id: "boks", type: "rect" }] }] });
  d = r.design; assert.equal(d.title, "Flyer"); assert.equal(d.pages[0].bg, "#ff0000"); assert.deepEqual(r.added, ["titel", "boks"]);
  r = applyOps(d, { update: [{ id: "titel", size: 80, color: "blå", front: true }, { id: "nope", size: 1 }], add: [{ type: "ellipse", id: "titel" }] });
  assert.equal(r.design.pages[0].els.find((e) => e.id === "titel").size, 80);
  assert.equal(r.design.pages[0].els.at(-1).type, "ellipse", "ny figur lægges øverst");
  assert.equal(r.design.pages[0].els.filter((e) => e.id === "titel").length, 1, "dublet-id får nyt id");
  assert.deepEqual(r.changed, ["titel"]);
  assert.equal(d.pages[0].els[0].size, 40, "det gamle design er urørt (fortryd)");
  r = applyOps(d, { update: [{ id: "boks", back: true }], remove: ["titel"] });
  assert.deepEqual(r.design.pages[0].els.map((e) => e.id), ["boks"]);
  r = applyOps(d, { newPage: { bg: "#000000", els: [{ type: "text", text: "Side 2" }] } });
  assert.equal(r.design.pages.length, 2); assert.equal(r.page, 1);
  assert.equal(applyOps(r.design, { deletePage: 1 }).design.pages.length, 1);
  assert.equal(applyOps(d, { deletePage: 1 }).design.pages.length, 1, "sidste side kan ikke slettes");
  assert.equal(applyOps(d, { gradient: { from: "#000000", to: "#ffffff" } }).design.pages[0].gradient.to, "#ffffff");
  const big = reformat(d, "a3");
  assert.equal(big.format, "a3"); assert.ok(big.pages[0].els[0].size > 40);
});

test("AI: prompt beskriver designet; svar læses – også mens det skrives", () => {
  const d = fromTemplate("flyer_event", "jul");
  const txt = describe(d);
  assert.match(txt, /format a5/); assert.match(txt, /titel text .*"Sommerfest i gården"/);
  const [sys1] = designPrompt(d, "lav en flyer", { fresh: true }); assert.match(sys1.content, /grafisk designer/); assert.match(sys1.content, /"pages"/);
  const [sys2, u2] = designPrompt(d, "gør titlen større"); assert.match(sys2.content, /ret de elementer, der findes/); assert.match(u2.content, /gør titlen større/);
  assert.deepEqual(parseJson('ok ```json\n{"title":"x"}\n```'), { title: "x" }); assert.equal(parseJson("nej"), null);
  const els = partialEls('{"format":"ig","pages":[{"bg":"#fff","els":[{"type":"text","text":"a \\"b\\" {c}"},{"type":"rect"},{"type":"ell');
  assert.equal(els.length, 2); assert.equal(els[0].text, 'a "b" {c}');
  assert.equal(partialEls('{"add":[{"type":"rect"}],"update":[{"id":"x"}]}').length, 1);
});

test("skabeloner: alle bygger rene designs inden for siden, og farver kan skiftes", () => {
  for (const [id, t] of Object.entries(TEMPLATES)) {
    const d = fromTemplate(id, "natur");
    assert.equal(d.format, t.format, id);
    const f = FORMATS[d.format];
    for (const p of d.pages) for (const e of p.els) {
      assert.ok(e.x + e.w > 0 && e.y + e.h > 0 && e.x < f.w && e.y < f.h, `${id}/${e.id} rører siden`);
      if (e.type === "text") assert.ok(e.x >= 0 && e.x + e.w <= f.w + 1, `${id}/${e.id} tekst inden for bredden`);
    }
  }
  const a = fromTemplate("plakat_tilbud", "hav"), b = recolor(a, "hav", "koral");
  assert.equal(b.pages[0].bg, PALETTES.koral.accent.toLowerCase());
  assert.ok(newEl("heading", "ig").size > 50); assert.equal(newEl("nope", "a4"), null);
});

test("PDF: skala og filnavn", () => {
  assert.ok(Math.abs(scaleFor("a4", 200) * 794 - (210 / 25.4) * 200) < 1);
  assert.ok(scaleFor("story", 300) * 1920 <= 4800.5, "loft på 4800 px");
  assert.equal(fileBase({ title: "Jule/frokost?" }), "Julefrokost");
});
