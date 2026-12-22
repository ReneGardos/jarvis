import { test } from "node:test";
import assert from "node:assert/strict";
import { blankBlock, blockBody, csvToBlocks, fromLines, normalizeBlock, normalizeBlocks, pagePrompt, pageText, parsePageJson, partialPage, safeUrl, toLines, BLOCK_TYPES } from "../blocks.js";
import { indexAt, moveItem } from "../dnd.js";
import { derive, onPulse, pulse, setLlm, setVoice, setWaiting, agentStart, agentEnd, token, _reset } from "../pulse.js";
import { advanceImpulses, nodeFor, styleFor, STYLE } from "../hud.js";
import { lookOf } from "../look.js";
import { runControl, parseLink, isAuto, CONTROL_HELP } from "../chat-actions.js";
import { sysbarItems } from "../dashboard.js";
import { state } from "../core.js";

test("puls: det der kræver dig vinder, så stemme, så AI, så agenter", () => {
  assert.equal(derive({}), "idle");
  assert.equal(derive({ llm: "thinking" }), "thinking");
  assert.equal(derive({ llm: "streaming", agents: ["research"] }), "streaming");
  assert.equal(derive({ agents: ["research"] }), "acting");
  assert.equal(derive({ voice: "hearing", llm: "thinking" }), "listening");
  assert.equal(derive({ voice: "speaking", waiting: 1 }), "waiting");
});

test("puls: kilder melder ind og abonnenter får hændelser", () => {
  _reset();
  const seen = [];
  onPulse((p, e) => seen.push([p.state, e.type]));
  setLlm("thinking"); token(); token();
  assert.equal(pulse.state, "streaming"); assert.equal(pulse.tokens, 2);
  setLlm("idle"); agentStart("cad"); assert.equal(pulse.state, "acting");
  setWaiting(1); assert.equal(pulse.state, "waiting"); setWaiting(0);
  agentEnd("cad"); setVoice("listening"); assert.equal(pulse.state, "listening");
  assert.ok(seen.some(([, t]) => t === "token") && seen.some(([, t]) => t === "agent"));
  _reset();
});

test("kerne: tilstande, impulser og faste agent-knuder", () => {
  for (const k of Object.keys(STYLE)) assert.ok(styleFor(k).speed > 0);
  assert.equal(styleFor("ukendt"), STYLE.idle);
  const next = advanceImpulses([{ p: 0.5, v: 1 }, { p: 0.95, v: 1 }], 0.1);
  assert.equal(next.length, 1); assert.ok(Math.abs(next[0].p - 0.6) < 1e-9);
  assert.equal(nodeFor("research", 170), nodeFor("research", 170));
  assert.ok(nodeFor("cad", 170) >= 0 && nodeFor("cad", 170) < 170);
});

test("blokke: AI-input valideres og forkortes; ukendte typer droppes", () => {
  const b = normalizeBlocks([
    { type: "stats", items: ["Kunder|12", "Omsætning|45.000 kr|+8%", { label: "Tilbud", value: "3" }] },
    { type: "script", md: "x" },
    { type: "checklist", items: ["[x] Ring til Bo", "[ ] Send tilbud", ""] },
    { type: "table", rows: [["Navn", "Pris"], ["Vask", "375"]] },
    { type: "chart", kind: "line", items: ["Jan|1.200", "Feb|1,5", "x|ikke tal"] },
    { type: "links", items: ["Ond|javascript:alert(1)", "DR|https://dr.dk", "Mail|mail"] },
    { type: "progress", items: ["Tag|140"] },
    { type: "text", md: "   " },
  ]);
  assert.deepEqual(b.map((x) => x.type), ["stats", "checklist", "table", "chart", "links", "progress"]);
  assert.equal(b[0].items[1].delta, "+8%");
  assert.deepEqual(b[1].items.map((i) => i.done), [true, false]);
  assert.deepEqual(b[2].columns, ["Navn", "Pris"]); assert.deepEqual(b[2].rows, [["Vask", "375"]]);
  assert.deepEqual(b[3].items.map((i) => i.value), [1200, 1.5]);
  assert.deepEqual(b[4].items.map((i) => i.url), ["https://dr.dk", "go:mail"]);
  assert.equal(b[5].items[0].value, 100);
  assert.equal(safeUrl("http://x.dk"), ""); assert.equal(safeUrl("page:abc"), "page:abc");
});

test("blokke: gamle sider bliver én tekstblok; tekst er altid escapet", () => {
  const b = normalizeBlocks(undefined, "# Hej\n<img src=x onerror=alert(1)>");
  assert.equal(b.length, 1); assert.equal(b[0].type, "text");
  for (const t of Object.keys(BLOCK_TYPES)) {
    const html = blockBody({ ...blankBlock(t), title: "<b>" });
    assert.ok(!/<script|onerror=/i.test(html) && (t === "image" || !/<img/i.test(html)), t);
  }
  const tbl = blockBody(normalizeBlock({ type: "table", columns: ["<x>"], rows: [["<script>"]] }));
  assert.ok(tbl.includes("&lt;script&gt;") && !tbl.includes("<script>"));
});

test("blokke: redigér som tekst og tilbage giver samme blok", () => {
  for (const t of Object.keys(BLOCK_TYPES)) {
    const b = blankBlock(t);
    const back = fromLines(b, toLines(b));
    assert.equal(back.id, b.id, t); assert.equal(back.type, t);
    assert.equal(toLines(back), toLines(b), t);
  }
  assert.equal(fromLines(blankBlock("checklist"), ""), null);
});

test("blokke: CSV bliver tabel + graf; sidetekst til søgning", () => {
  const b = csvToBlocks("Måned;Omsætning\nJan;100\nFeb;140,5\nMar;90", "omsætning.csv");
  assert.deepEqual(b.map((x) => x.type), ["table", "chart"]);
  assert.equal(b[0].title, "omsætning"); assert.equal(b[1].items[1].value, 140.5);
  assert.deepEqual(csvToBlocks('Navn,Note\n"Hansen, Bo",ok').map((x) => x.type), ["table"]);
  assert.match(pageText(b), /\| Måned \| Omsætning \|/);
});

test("blokke: siden bygges op mens Jarvis skriver", () => {
  const s = 'Her:\n```json\n{"tool":"page_create","title":"Min \\"uge\\"","blocks":[{"type":"stats","items":["Kunder|12"]},{"type":"checklist","items":["[x] Ring {til} Bo"]},{"type":"chart","items":["Jan|1';
  const p = partialPage(s);
  assert.equal(p.title, 'Min "uge"');
  assert.deepEqual(p.blocks.map((b) => b.type), ["stats", "checklist"]);
  assert.equal(partialPage("bare tekst"), null);
  assert.equal(partialPage('{"tool":"page_create","title":"T"').blocks.length, 0);
});

test("blokke: AI-svar læses robust og prompten beder om JSON", () => {
  assert.equal(parsePageJson("```json\n{\"title\":\"X\",\"blocks\":[{\"type\":\"text\",\"md\":\"hej\"}]}\n```").blocks.length, 1);
  assert.equal(parsePageJson("{\"title\":\"X\",\"blocks\":[]}"), null);
  assert.equal(parsePageJson("ikke json"), null);
  const m = pagePrompt({ title: "A", blocks: [{ type: "text", md: "x" }] }, "tilføj graf");
  assert.match(m[0].content, /KUN med JSON/); assert.match(m[1].content, /tilføj graf/);
});

test("træk og slip: plads ud fra position, og flyt i listen", () => {
  const rects = [0, 1, 2].map((i) => ({ left: 0, top: i * 100, width: 300, height: 90 }));
  assert.equal(indexAt(rects, 150, 10), 0);
  assert.equal(indexAt(rects, 150, 290), 3);
  assert.equal(indexAt([], 0, 0), 0);
  assert.deepEqual(moveItem(["a", "b", "c", "d"], 0, 2), ["b", "c", "a", "d"]);
  assert.deepEqual(moveItem(["a", "b", "c", "d"], 3, 0), ["d", "a", "b", "c"]);
});

test("chat: page_create laver en blokside, åbner selv og opdaterer ved samme titel", async () => {
  state.settings.customPages = [];
  assert.equal(isAuto({ tool: "page_create" }), true);
  assert.ok(CONTROL_HELP.includes('"type":"chart"'));
  const deps = { go: () => {}, applyAction: () => "", isConnected: () => false, confirm: () => true, api: {} };
  const r = await runControl({ tool: "page_create", title: "Uge", blocks: [{ type: "stats", items: ["Kunder|3"] }] }, deps);
  assert.equal(r.ok, true); assert.equal(r.studio, true);
  const r2 = await runControl({ tool: "page_create", title: "uge", blocks: [{ type: "text", md: "ny" }] }, deps);
  assert.equal(r2.pageId, r.pageId);
  assert.equal(state.settings.customPages.length, 1);
  assert.equal(state.settings.customPages[0].blocks[0].type, "text");
  assert.equal((await runControl({ tool: "page_create", title: "Tom", blocks: [] }, deps)).ok, false);
  assert.deepEqual(parseLink("Uge|page:abc"), { name: "Uge", studio: "abc" });
});

test("udseende og statuslinje", () => {
  assert.deepEqual(lookOf({}), { theme: "studio", motion: "standard", style: "studio" });
  assert.deepEqual(lookOf({ theme: "gold", motion: "calm", look: "klassisk" }), { theme: "guld", motion: "calm", style: "klassisk" });
  assert.equal(lookOf({ theme: "x" }).theme, "studio");
  const it = sysbarItems({ state: "acting", agents: ["cad"] }, { online: true, now: new Date(2026, 0, 1, 7, 5, 9) });
  assert.equal(it.find((x) => x.k === "clock").text, "07:05:09");
  assert.equal(it.find((x) => x.k === "agents").text, "1 agent aktiv");
  assert.match(it[0].text, /Arbejder/);
});
