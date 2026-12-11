// Forbedringer: oversigten over Jarvis' egne forslag. Kør: node --test tests/improve.test.js
import { test } from "node:test";
import assert from "node:assert/strict";
globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
const { proposalsHTML } = await import("../improve-ui.js");

test("forslag vises med titel, nummer og Åbn; tom liste og fejl forklares", () => {
  const h = proposalsHTML({ sessions: [{ branch: "jarvis-dev/morkt-tema", pr: 171, title: "Mørkere tema <b>", updated_at: "2026-12-10T10:00:00Z" }] });
  assert.match(h, /<span class="badge">1<\/span>/);
  assert.match(h, /Mørkere tema &lt;b&gt;/);
  assert.match(h, /#171 · ændret 10\.12\.2026/);
  assert.match(h, /data-branch="jarvis-dev\/morkt-tema"/);
  assert.match(proposalsHTML({ sessions: [] }), /Ingen åbne forslag/);
  assert.match(proposalsHTML({ error: "GitHub er ikke forbundet endnu" }), /GitHub er ikke forbundet endnu/);
});
