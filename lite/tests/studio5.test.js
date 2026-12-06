import test from "node:test";
import assert from "node:assert/strict";
import { PALETTE, LIVE_SOURCES, blankBlock, blockBody, normalizeBlocks, parseStudioReply, partialStudio, safeImage, setLiveResolver, studioChatPrompt, toLines, fromLines, pageText } from "../blocks.js";
import { liveBlock, firmPageBlocks } from "../live-blocks.js";
import * as F from "../firms.js";

test("nye blokke: overskrift, skillelinje, billede (kun https/små billeder) og live", () => {
  const b = normalizeBlocks([
    { type: "heading", text: "Salg 2026", sub: "Q4", w: "half" }, { type: "divider", title: "x" },
    { type: "image", src: "https://x.dk/a.jpg", caption: "Kontor" }, { type: "image", src: "javascript:alert(1)" }, { type: "image", src: "data:text/html;base64,AAAA" },
    { type: "live", source: "firma_kpi", firm: "abc" }, { type: "live", source: "hack" },
  ]);
  assert.deepEqual(b.map((x) => x.type), ["heading", "divider", "image", "live"]);
  assert.equal(b[0].w, "full", "overskrifter er altid fuld bredde");
  assert.equal(b[3].firm, "abc");
  assert.equal(safeImage("data:image/png;base64,iVBORw0KGgo="), "data:image/png;base64,iVBORw0KGgo=");
  assert.equal(safeImage("data:image/svg+xml;base64,AAAA"), "", "SVG kan indeholde script");
  assert.match(pageText(b), /# Salg 2026/);
  const h = fromLines(b[0], "Nyt navn | ny undertekst");
  assert.equal(h.text, "Nyt navn"); assert.equal(h.sub, "ny undertekst");
});

test("paletten har alle bloktyper og live-kilder, og hver flise giver en gyldig blok", () => {
  const types = PALETTE.flatMap(([, items]) => items.map(([t]) => t));
  for (const t of types) { const b = blankBlock(t); assert.ok(b, t); assert.equal(b.type, t.startsWith("live:") ? "live" : t); }
  assert.ok(Object.keys(LIVE_SOURCES).every((k) => types.includes("live:" + k)));
});

test("live-blokke tegnes med appens rigtige data, og falder pænt tilbage uden data", () => {
  const state = { settings: {}, tasks: [{ title: "Ring til Bo" }, { title: "Færdig", done: true }],
    business: { customers: [{ id: "c1", navn: "Byg ApS" }], employees: [], jobs: [], invoices: [{ id: "i", nr: 1001, kunde: "c1", dato: "2026-12-01", status: "sendt", linjer: [{ tekst: "x", antal: 2, pris: 500 }] }] } };
  const now = new Date("2026-12-06T10:00:00Z");
  const kpi = liveBlock({ source: "firma_kpi" }, state, now);
  assert.equal(kpi.type, "stats"); assert.ok(kpi.items.some((i) => /Udestående \| 1\.250 kr/.test(i)));
  const unpaid = liveBlock({ source: "firma_ubetalte" }, state, now);
  assert.deepEqual(unpaid.rows[0], ["#1001", "Byg ApS", "2026-12-01", "1.250 kr"]);
  assert.equal(liveBlock({ source: "opgaver" }, state, now).items.length, 1);
  assert.equal(liveBlock({ source: "firma_tilbud" }, state, now).type, "callout");
  assert.equal(liveBlock({ source: "firma_omsaetning" }, state, now).items.at(-1).value, 1000);
  // Et andet firma ser ikke hovedfirmaets tal
  const c = F.addFirm(state.business, { navn: "Web" });
  assert.equal(liveBlock({ source: "firma_ubetalte", firm: c.id }, state, now).type, "callout");
  // blockBody bruger den registrerede kilde
  setLiveResolver((b) => liveBlock(b, state, now));
  assert.match(blockBody(normalizeBlocks([{ type: "live", source: "firma_kunder" }])[0]), /LIVE.*Byg ApS/s);
  setLiveResolver(null);
  assert.match(blockBody(normalizeBlocks([{ type: "live", source: "firma_kunder" }])[0]), /Ingen data/);
  const tpl = normalizeBlocks(firmPageBlocks({ id: c.id, navn: "Web", moduler: ["quotes"] }));
  assert.ok(tpl.length >= 6 && tpl.filter((b) => b.type === "live").every((b) => b.firm === c.id));
});

test("Studio-chat: svaret og blokkene læses, mens det streamer, og bagefter", () => {
  const raw = '{"reply":"Jeg har lavet et overblik.","title":"Firma","blocks":[{"type":"heading","text":"Firma"},{"type":"live","source":"firma_kpi"},{"type":"tab';
  const p = partialStudio(raw);
  assert.equal(p.reply, "Jeg har lavet et overblik.");
  assert.deepEqual(p.blocks.map((b) => b.type), ["heading", "live"]);
  assert.equal(partialStudio('{"reply":"Hal').reply, "Hal");
  const done = parseStudioReply(raw + 'le","columns":["A"],"rows":[["1"]]}]}');
  assert.equal(done.page.blocks.length, 3); assert.equal(done.reply, "Jeg har lavet et overblik.");
  assert.deepEqual(parseStudioReply('{"reply":"Tabellen viser dine kunder."}'), { reply: "Tabellen viser dine kunder.", page: null });
  assert.equal(parseStudioReply("Bare tekst").page, null);
  assert.equal(parseStudioReply(""), null);
  const msgs = studioChatPrompt({ title: "A", blocks: [{ type: "text", md: "x" }] }, [{ role: "user", text: "hej" }, { role: "jarvis", text: "ok" }], "tilføj graf", "René", "Aktivt: X");
  assert.equal(msgs[0].role, "system"); assert.match(msgs[0].content, /live/); assert.match(msgs[0].content, /Aktivt: X/);
  assert.deepEqual(msgs.slice(1, 3).map((m) => m.role), ["user", "assistant"]);
  assert.match(msgs.at(-1).content, /tilføj graf/);
});

test("redigér som tekst virker for de nye blokke", () => {
  for (const t of ["heading", "divider", "image", "live"]) {
    const b = blankBlock(t), back = fromLines(b, toLines(b));
    assert.equal(back.type, t, t); assert.equal(back.id, b.id, t);
  }
});
