import { test } from "node:test";
import assert from "node:assert/strict";
import { cardFacts, cardTarget } from "../card-page.js";

test("tryk på et kort: rigtig side hvis den findes, ellers kortside", () => {
  assert.equal(cardTarget("invoices"), "firma");
  assert.equal(cardTarget("inbox"), "mail");
  assert.equal(cardTarget("cw:1", { kind: "lib", type: "revenue" }), "firma");
  assert.equal(cardTarget("cw:2", { kind: "lib", type: "weather" }), null);
  assert.equal(cardTarget("cw:3", { kind: "note" }), null);
  assert.equal(cardTarget("cw:4", { kind: "tasks" }), "tasks");
  assert.equal(cardTarget("ukendt"), null);
});

test("kortsiden beskriver kortet: type, kategori, indstillinger og hvornår det blev hentet", () => {
  const f = Object.fromEntries(cardFacts({ kind: "lib", type: "weather", cfg: { city: { name: "Aarhus", lat: 56, lon: 10 } } }, 1000, 1000 + 5 * 60000));
  assert.equal(f.Type, "Vejr"); assert.equal(f.Kategori, "Fra nettet"); assert.equal(f.By, "Aarhus"); assert.equal(f.Opdateret, "for 5 min. siden");
  const e = Object.fromEntries(cardFacts({ kind: "lib", type: "elpris", cfg: { area: "DK1" } }));
  assert.match(e["Område"], /Vest for Storebælt/);
  assert.deepEqual(cardFacts(null), [["Type", "Fast kort"]]);
  assert.equal(Object.fromEntries(cardFacts({ kind: "note" })).Type, "Note");
});

import { agoText } from "../card-page.js";
import { aqiName, cheapestWindow, DETAIL, rainLine, ticks, workdaysUntil } from "../widget-detail.js";
import { LIB, pctText, price, weatherIcon } from "../widget-lib.js";

test("tal på kortene: små beløb får decimaler, og en ændring på nul får intet minus", () => {
  assert.equal(price(316252.4), "316.252 kr."); assert.equal(price(401.3), "401,30 kr."); assert.equal(price(1.234), "1,234 kr."); assert.equal(price(null), "–");
  assert.equal(pctText(-0.02), "0,0 %"); assert.equal(pctText(1.44), "+1,4 %"); assert.equal(pctText(-1.5), "−1,5 %"); assert.equal(pctText(undefined), "");
});
test("vejrsiden siger i én sætning, hvornår det regner", () => {
  const h = (a) => a.map((mm, i) => ({ t: `2026-12-22T${String(10 + i).padStart(2, "0")}:00`, mm, prob: mm ? 80 : 5 }));
  assert.equal(rainLine(h([0, 0, 1, 1])), "Tørt nu – nedbør fra kl. 12");
  assert.equal(rainLine(h([1, 1, 0])), "Nedbør nu – tørt fra kl. 12");
  assert.equal(rainLine(h([0, 0])), "Tørvejr de næste 12 timer");
});
test("elpris: billigste sammenhængende 3 timer, også hen over midnat", () => {
  const H = (p, d = 20) => p.map((kwh, i) => ({ hour: `2026-12-${22 + Math.floor((d + i) / 24)}T${String((d + i) % 24).padStart(2, "0")}`, kwh }));
  const w = cheapestWindow(H([5, 2, 1, 1, 4]));
  assert.deepEqual([w.from, w.to, w.start], ["21", "00", 1]);
  assert.equal(cheapestWindow(H([1, 2])), null);
});
test("nedtælling tæller hverdage uden weekend og helligdage", () => {
  assert.equal(workdaysUntil("2026-12-31", new Date(2026, 11, 22)), 4);   // 23., 28., 29. og 30.
  assert.equal(workdaysUntil("2026-12-20", new Date(2026, 11, 22)), 0);
});
test("akser, luftkvalitet, vejrikoner og alder", () => {
  assert.deepEqual(ticks(0, 1, 3), [0, 0.5, 1]); assert.equal(ticks(3, 3).length > 0, true);
  assert.equal(aqiName(34), "Rimelig"); assert.equal(aqiName(null), "Ukendt");
  for (const c of [0, 2, 3, 45, 53, 63, 73, 81, 95]) assert.match(weatherIcon(c), /^<svg class="wx"/);
  assert.equal(agoText(1000, 1000 + 5 * 60000), "opdateret for 5 min. siden"); assert.equal(agoText(null), "");
});
test("hver stor kortside hører til en korttype, og de lokale kan tegnes med det samme", () => {
  for (const k of Object.keys(DETAIL)) assert.ok(LIB[k], k);
  const ctx = { now: new Date(2026, 11, 22, 15) };
  for (const [k, c] of [["countdown", { label: "<b>Ferie", date: "2027-02-06" }], ["countdown", {}], ["holidays", {}], ["clock", { tz: "" }]]) {
    const html = DETAIL[k].render(DETAIL[k].load(c, ctx), c); assert.ok(html.length > 40); assert.ok(!html.includes("<b>Ferie"), "tekst escapes");
  }
});
