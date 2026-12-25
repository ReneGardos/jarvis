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

// ---------- Design-studie 2 ----------
import { ICONS, SHAPES, alignEls, applyBrand, applyFilter, boundsOf, cleanFilter, distributeEls, groupIds, moveLayer, shapePoints } from "../grafik.js";

test("nye elementer: figurer, QR, ikoner, filtre og kontur gøres sikre", () => {
  const f = FORMATS.a4;
  assert.equal(cleanEl({ type: "shape", shape: "nope" }, f).shape, "star");
  assert.equal(cleanEl({ type: "qr", data: " " }, f), null);
  const q = cleanEl({ type: "qr", data: "https://x.dk", w: 100, h: 60 }, f); assert.equal(q.w, q.h); assert.equal(q.bg, "#ffffff");
  assert.equal(cleanFilter({ bright: 0 }), null); assert.deepEqual(cleanFilter({ sat: 500, gray: 1 }), { bright: 0, contrast: 0, sat: 100, warm: 0, gray: true });
  const t = cleanEl({ type: "text", text: "Hej", outline: "#000000", size: 100 }, f); assert.equal(t.outline, "#000000"); assert.equal(t.outlineW, 6);
  assert.equal(cleanEl({ type: "text", text: "Hej", outline: "none" }, f).outline, undefined);
  assert.ok(ICONS.length >= 20); assert.ok(Object.keys(SHAPES).length >= 8);
  for (const k of Object.keys(SHAPES)) {
    const P = shapePoints(k, 10, 20, 100, 80);
    assert.ok(P.length >= 4, k);
    assert.ok(P.every(([x, y]) => x >= 9 && x <= 111 && y >= 19 && y <= 101), `${k} inden for boksen`);
  }
  assert.equal(newEl("qr:https://jarvis.dk/a?b=1", "a4").data, "https://jarvis.dk/a?b=1");
});

test("billedfiltre: sort/hvid, lysstyrke og mætning", () => {
  const px = () => new Uint8ClampedArray([200, 100, 50, 255]);
  const g = applyFilter(px(), { gray: true }); assert.equal(g[0], g[1]); assert.equal(g[1], g[2]);
  assert.ok(applyFilter(px(), { bright: 50 })[1] > 100);
  const d = applyFilter(px(), { sat: -100 }); assert.ok(Math.abs(d[0] - d[2]) < 2);
  assert.equal(applyFilter(px(), null)[0], 200);
});

test("justér, fordel, grupper og lag", () => {
  const els = [{ id: "a", x: 10, y: 10, w: 100, h: 50 }, { id: "b", x: 300, y: 200, w: 50, h: 50 }, { id: "c", x: 120, y: 90, w: 30, h: 30 }];
  assert.deepEqual(boundsOf(els), { x: 10, y: 10, w: 340, h: 240 });
  assert.deepEqual(alignEls(els, "left", { w: 794, h: 1123 }).map((o) => o.x), [10, 10, 10]);
  assert.equal(alignEls([els[0]], "center", { w: 800, h: 1000 })[0].x, 350, "ét element centreres på siden");
  assert.equal(alignEls(els, "bottom", {}).find((o) => o.id === "b").y, 200);
  const dist = distributeEls(els, "x"); const c = dist.find((o) => o.id === "c");
  assert.equal(c.x, 10 + 100 + (350 - 10 - 180) / 2, "lige stor afstand");
  const page = { els: [{ id: "a", group: "g1" }, { id: "b", group: "g1" }, { id: "c" }] };
  assert.deepEqual(groupIds(page, "a"), ["a", "b"]); assert.deepEqual(groupIds(page, "c"), ["c"]);
  assert.deepEqual(moveLayer(page.els, "a", "front").map((e) => e.id), ["b", "c", "a"]);
  assert.deepEqual(moveLayer(page.els, "c", "down").map((e) => e.id), ["a", "c", "b"]);
  assert.deepEqual(moveLayer(page.els, "a", "back").map((e) => e.id), ["a", "b", "c"]);
  let d = cleanDesign({ pages: [{ els: [{ type: "rect", id: "r", hidden: true, group: "x y" }] }] });
  assert.equal(d.pages[0].els[0].hidden, true); assert.equal(d.pages[0].els[0].group, "xy");
});

test("brandkit: designets mest brugte farver og skrifter skiftes ud", () => {
  const d = fromTemplate("flyer_event", "hav");
  const b = applyBrand(d, { colors: ["#ff0000", "#00ff00"], head: "serif", body: "mono" });
  const used = new Set(b.pages[0].els.flatMap((e) => [e.fill, e.color]).filter(Boolean));
  assert.ok(used.has("#ff0000") && used.has("#00ff00"));
  assert.equal(b.pages[0].els.find((e) => e.id === "titel").font, "serif");
  assert.equal(b.pages[0].els.find((e) => e.id === "tekst").font, "mono");
  assert.equal(applyBrand(d, {}).pages[0].els.find((e) => e.id === "titel").font, "display");
});

test("22 skabeloner – også de nye formater", () => {
  assert.ok(Object.keys(TEMPLATES).length >= 22);
  for (const k of ["yt", "li", "pin", "a6"]) assert.ok(Object.values(TEMPLATES).some((t) => t.format === k), k);
  const yt = fromTemplate("yt_thumb", "koral"); assert.ok(yt.pages[0].els.some((e) => e.type === "shape")); assert.ok(yt.pages[0].els.find((e) => e.id === "titel").outline);
  assert.ok(fromTemplate("kupon", "hav").pages[0].els.some((e) => e.type === "qr"));
});

test("brand: intet forsvinder i baggrunden, og kontrast udregnes som WCAG", async () => {
  const g = await import("../grafik.js");
  assert.equal(Math.round(g.contrast("#fff", "#000000")), 21);
  assert.equal(g.contrast("#777777", "#777777"), 1);
  const d = g.cleanDesign({ format: "a5", pages: [{ bg: "#f4d35e", els: [
    { id: "s", type: "shape", shape: "badge", x: 300, y: 40, w: 150, h: 150, fill: "#0b2545" },
    { id: "t", type: "text", text: "20%", x: 320, y: 90, w: 110, h: 50, size: 40, color: "#ffffff" },
    { id: "h", type: "text", text: "Titel", x: 40, y: 40, w: 200, h: 60, size: 48, color: "#0b2545" } ] }] });
  // brandets første farve ligner baggrunden: figuren må ikke blive gul på gul
  const b = g.applyBrand(d, { colors: ["#ffcc33", "#222244"] });
  const els = b.pages[0].els, by = (id) => els.find((e) => e.id === id);
  assert.ok(g.contrast(by("s").fill, "#f4d35e") >= 1.4, by("s").fill);
  assert.ok(g.contrast(by("t").color, by("s").fill) >= 3);
  assert.ok(g.contrast(by("h").color, "#f4d35e") >= 3, by("h").color);
});

test("Design-studie 3: links, animation, video-kommando", async () => {
  const g = await import("../grafik.js");
  assert.equal(g.safeLink("jarvis.dk"), "https://jarvis.dk");
  assert.equal(g.safeLink("www.jarvis.dk/kontakt"), "https://www.jarvis.dk/kontakt");
  assert.equal(g.safeLink("rene@jarvis.dk"), "mailto:rene@jarvis.dk");
  assert.equal(g.safeLink("+45 12 34 56 78"), "tel:+4512345678");
  assert.equal(g.safeLink("javascript:alert(1)"), "");
  assert.equal(g.safeLink("data:text/html,x"), "");
  const d = g.cleanDesign({ format: "ig", pages: [{ anim: "pop", dur: 99, els: [{ type: "text", text: "Hej", link: "jarvis.dk" }, { type: "rect", link: "javascript:x" }] }, { anim: "kaboom" }] });
  assert.equal(d.pages[0].anim, "pop"); assert.equal(d.pages[0].dur, 15);
  assert.equal(d.pages[1].anim, undefined);
  assert.equal(d.pages[0].els[0].link, "https://jarvis.dk"); assert.equal(d.pages[0].els[1].link, undefined);
  assert.equal(g.pageDur(d.pages[0]), 15); assert.equal(g.pageDur(d.pages[1]), 3);
  const off = g.applyOps(d, { page: 1, anim: "none" }).design; assert.equal(off.pages[0].anim, undefined);
  const on = g.applyOps(d, { page: 2, anim: "rise", dur: 5 }).design; assert.equal(on.pages[1].anim, "rise"); assert.equal(on.pages[1].dur, 5);
  // elementer kommer ind ét ad gangen og står stille til sidst
  for (const a of Object.keys(g.ANIMS)) {
    const end = g.animAt(a, 10, 3, 5, { type: "text", text: "Hej med dig" });
    assert.deepEqual([end.a, end.dx, end.dy, end.s, end.chars], [1, 0, 0, 1, 1], a);
  }
  assert.equal(g.animAt("fade", 0, 0, 3).a, 0);
  assert.ok(g.animAt("rise", 0.2, 0, 3).dy > 0);
  assert.ok(g.animAt("fade", 0.2, 0, 3).a > g.animAt("fade", 0.2, 2, 3).a, "første element kommer først");
  assert.ok(g.animAt("type", 0.3, 0, 1, { type: "text", text: "En lang overskrift her" }).chars < 1);
  assert.equal(g.designIntent("gem den som video").mode, "video");
  assert.equal(g.designIntent("eksportér som mp4").mode, "video");
  assert.equal(g.designIntent("animer det").mode, "ai");
});

test("Design-studie 3: fjern baggrund på et foto med ensfarvet baggrund", async () => {
  const g = await import("../grafik.js");
  const w = 60, h = 40, data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4, inside = (x - 30) ** 2 + (y - 20) ** 2 < 12 ** 2, n = ((x * 7 + y * 13) % 9) - 4;   // lidt støj i baggrunden
    data.set(inside ? [200, 40, 40, 255] : [235 + n, 235 + n, 230 + n, 255], i);
  }
  const part = g.removeBg(data, w, h, 30);
  assert.ok(part > 0.6 && part < 0.95, part);
  assert.equal(data[(0 * w + 0) * 4 + 3], 0, "hjørnet er gennemsigtigt");
  assert.equal(data[(20 * w + 30) * 4 + 3], 255, "tingen i midten er der stadig");
  // et billede uden ensfarvet kant: meget lidt fjernes
  const rnd = new Uint8ClampedArray(w * h * 4); let s = 7;
  for (let i = 0; i < rnd.length; i++) { s = (s * 1103515245 + 12345) & 0x7fffffff; rnd[i] = i % 4 === 3 ? 255 : (s >> 16) & 255; }
  assert.ok(g.removeBg(rnd, w, h, 10) < 0.05);
});

test("Design-studie 3: et Skriv-dokument bliver til et design på flere A4-sider", async () => {
  const { docToDesign } = await import("../grafik-templates.js");
  const { wantsToDesign } = await import("../write.js");
  const doc = { title: "Årsrapport 2026", subtitle: "Sådan gik det", meta: { Forfatter: "René" }, coverQuery: "office team",
    sections: [{ kind: "text", title: "Indledning", md: "Dette er en **lang** sætning. ".repeat(250) }, { kind: "list", title: "Punkter", items: ["Et", "To"] },
      { kind: "steps", items: ["Først", "Så"] }, { kind: "table", title: "Tal", head: ["År", "Kr."], rows: [["2025", "10"], ["2026", "12"]] },
      { kind: "quote", md: "Godt gået" }, { kind: "facts", title: "Fakta", items: [["Ansatte", "12"]] }] };
  const d = docToDesign(doc, "jul");
  assert.equal(d.format, "a4"); assert.equal(d.title, "Årsrapport 2026");
  assert.ok(d.pages.length >= 3, d.pages.length);
  assert.ok(d.pages[0].els.some((e) => e.type === "image" && e.query === "office team"));
  assert.ok(d.pages[0].els.some((e) => e.type === "text" && e.text === "Årsrapport 2026"));
  const texts = d.pages.flatMap((p) => p.els.filter((e) => e.type === "text").map((e) => e.text)).join("\n");
  for (const want of ["Indledning", "•  Et", "1. Først", "2025", "“Godt gået”", "Ansatte: 12", "Forfatter: René"]) assert.ok(texts.includes(want), want);
  assert.ok(!texts.includes("**"), "markdown fjernes");
  for (const p of d.pages) for (const e of p.els) assert.ok(e.y + e.h <= 1123 + 1, `${e.id} går ud over siden`);
  assert.ok(wantsToDesign("åbn i design-studiet")); assert.ok(wantsToDesign("lav det om til et design")); assert.ok(wantsToDesign("design det i Canva"));
  assert.ok(!wantsToDesign("skriv et brev til udlejeren"));
});
