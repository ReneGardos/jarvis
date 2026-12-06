// Live-visning af svar: jævnt tempo og ingen halve tabeller.
import { test } from "node:test";
import assert from "node:assert/strict";
import { hidePartialTable, nextReveal, md } from "../md.js";

test("halv tabel vises ikke, før skillelinjen er kommet", () => {
  assert.equal(hidePartialTable("Her:\n\n| A | B |"), "Her:\n");
  assert.equal(hidePartialTable("Her:\n\n| A | B |\n| 1 | 2"), "Her:\n");
  const ok = "Her:\n\n| A | B |\n|---|---|\n| 1 | 2 |";
  assert.equal(hidePartialTable(ok), ok);
  assert.equal(hidePartialTable(ok + "\n| 3 | 4"), ok);           // halv række skjules
  assert.match(md(hidePartialTable(ok)), /<table>/);
  assert.equal(hidePartialTable("Almindelig tekst"), "Almindelig tekst");
});

test("svaret vises i jævnt tempo og slutter ved et ord", () => {
  const full = "Dette er en længere tekst ".repeat(20);
  let shown = 0, frames = 0;
  while (shown < full.length) { const n = nextReveal(shown, full); assert.ok(n > shown); shown = n; frames++; if (shown < full.length) assert.match(full[shown], /\s/); }
  assert.ok(frames > 20, `for hurtigt: ${frames} billeder`);       // ikke alt på én gang
  assert.ok(frames < 200, `for langsomt: ${frames} billeder`);
  // et meget langt svar indhentes hurtigt (højst et par sekunder ved 60 fps)
  const long = "ord ".repeat(5000); let s = 0, f = 0;
  while (s < long.length) { s = nextReveal(s, long); f++; }
  assert.ok(f < 240, `langt svar tager ${f} billeder`);
});
