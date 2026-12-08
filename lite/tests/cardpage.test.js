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
