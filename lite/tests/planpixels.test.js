import test from "node:test";
import assert from "node:assert/strict";
import { roomsFromPixels, labelRegions } from "../plan-pixels.js";
import { traceToModel, traceSummary } from "../plan-trace.js";
import { detectRooms } from "../cad-plan.js";

// Et tegnet hus (600 × 440 px): 4 rum + åbent køkken/alrum i L-form, døråbninger, et vindue (tynde streger mellem vægender),
// et blåt bad, et møbel i tynd streg, tekst-lignende småstreger og et stiplet "overdækket" areal udenfor.
function tegning() {
  const W = 600, H = 440, g = new Uint8Array(W * H).fill(255), box = (x0, y0, x1, y1, v) => { for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) g[y * W + x] = v; };
  box(50, 50, 549, 389, 228);                                   // gulv
  box(50, 50, 549, 59, 20); box(50, 380, 549, 389, 20); box(50, 50, 59, 389, 20); box(540, 50, 549, 389, 20);   // ydervægge (10 px)
  box(200, 50, 205, 220, 20); box(50, 215, 330, 220, 20);        // bad | værelse, og væggen under dem
  box(325, 50, 330, 389, 20);                                    // lang lodret væg midt i huset
  box(330, 240, 430, 245, 20);                                   // vægstump: køkken/alrum bliver L-formet
  box(60, 60, 199, 214, 165);                                    // blåt badeværelsesgulv
  box(100, 215, 150, 220, 228); box(240, 215, 290, 220, 228); box(325, 280, 330, 330, 228);   // tre døråbninger
  box(400, 50, 500, 59, 228); box(400, 51, 500, 51, 120); box(400, 58, 500, 58, 120);         // vindue i nordvæggen: to tynde streger
  box(70, 70, 110, 71, 120); box(70, 70, 71, 150, 120); box(110, 70, 111, 150, 120); box(70, 150, 110, 151, 120);   // badekar i tynd streg
  for (let x = 380; x < 460; x += 7) box(x, 150, x + 1, 160, 40);                                // "tekst"
  for (let x = 560; x < 598; x += 12) box(x, 100, x + 6, 100, 60);                               // stiplet linje udenfor
  return { g, W, H };
}
const NAVNE = { rum: [{ navn: "BAD", x: 215, y: 310, maal: ["2,80m"] }, { navn: "VÆRELSE", x: 440, y: 310 }, { navn: "STUE", x: 310, y: 700 }, { navn: "KØKKEN", x: 730, y: 320, maal: [] }, { navn: "ALRUM", x: 800, y: 720 }, { navn: "CARPORT", x: 960, y: 230 }], inventar: [{ type: "badekar", x: 150, y: 250, lodret: true }], ude: ["Overdækket"] };

test("rummene findes ud fra væggene: rigtige kanter, åbninger lukket, farvet gulv og tynde streger forstyrrer ikke", () => {
  const { g, W, H } = tegning(), px = roomsFromPixels(g, W, H);
  assert.ok(px, "fandt vægge"); assert.ok(px.T >= 5 && px.T <= 10, "vægtykkelse " + px.T); assert.equal(px.regions.length, 4, JSON.stringify(px.regions.map((r) => r.bbox)));
  const bad = px.regions[px.label(130, 130)]; [60, 60, 200, 215].forEach((v, i) => assert.ok(Math.abs([bad.bbox.x0, bad.bbox.y0, bad.bbox.x1, bad.bbox.y1][i] - v) <= 1, "badets kant " + i));
  const kok = px.regions[px.label(440, 130)]; assert.equal(kok.rects.length, 2, "køkken/alrum er L-formet: " + JSON.stringify(kok.rects)); assert.equal(px.label(440, 320), px.label(440, 130));
  assert.equal(px.label(575, 100), -1, "det stiplede areal udenfor er ikke et rum"); assert.equal(roomsFromPixels(new Uint8Array(100).fill(255), 10, 10), null);
});
test("navne fra AI'en sættes på rummene; et åbent rum med to navne får begge – uden væg imellem", () => {
  const { g, W, H } = tegning(), px = roomsFromPixels(g, W, H), tr = labelRegions(px, NAVNE);
  assert.deepEqual(tr.tabt, ["Carport"], "navn uden for huset tegnes ikke"); assert.equal(tr.unavngivne, 0);
  assert.deepEqual([...new Set(tr.rum.map((r) => r.navn))].sort(), ["Alrum", "Bad", "Køkken", "Stue", "Værelse"]);
  const m = traceToModel(tr, { aspect: W / H }); assert.ok(m); const rooms = detectRooms(m);
  assert.equal(rooms.length, 4, "fire lukkede rum"); assert.equal(m.labels.length, 5, "fem navne"); assert.equal(m.meta.rum, 5);
  const bad = rooms.find((r) => r.name === "Bad"); assert.ok(Math.abs((bad.bbox.x1 - bad.bbox.x0) - 2800 * 1.045) < 320, "målestok fra badets 2,80 m: " + (bad.bbox.x1 - bad.bbox.x0));
  assert.ok(m.items.some((i) => i.type === "badekar")); assert.match(traceSummary(m, tr), /målt direkte på billedets vægge .* ikke lukkede rum \(ikke tegnet\): Carport/);
});
test("hele vejen: billede → rum fra vægge → navne fra AI → model (i browseren; her uden billede bruges reserven)", async () => {
  const D = await import("../drawing-import.js"); let n = 0;
  const out = await D.traceFromImage(async () => (++n, "ingen json"), "x"); assert.equal(out, null); assert.ok(n >= 1);
});
