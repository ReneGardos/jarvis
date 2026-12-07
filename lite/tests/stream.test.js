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

test("svaret vises i roligt, tidsbaseret tempo og slutter ved et ord", () => {
  const full = "Dette er en længere tekst ".repeat(20);       // 520 tegn
  const run = (fps) => { let shown = 0, ms = 0; const carry = { v: 0 };
    while (shown < full.length) { const n = nextReveal(shown, full, 1000 / fps, carry); if (n > shown && n < full.length) assert.match(full[n], /\s/); shown = n; ms += 1000 / fps; }
    return ms; };
  const t60 = run(60), t120 = run(120);
  assert.ok(t60 > 4000, `for hurtigt: ${t60} ms for 520 tegn`);    // ~55 tegn/s → ca. 9 s
  assert.ok(Math.abs(t60 - t120) < 1500, `120 Hz må ikke være hurtigere (${t60} vs ${t120})`);
  const long = "ord ".repeat(5000); let s = 0, ms = 0; const c = { v: 0 };   // 20.000 tegn indhentes
  while (s < long.length) { s = nextReveal(s, long, 16.7, c); ms += 16.7; }
  assert.ok(ms < 40000, `langt svar tager ${ms} ms`);
});

