import { test } from "node:test";
import assert from "node:assert/strict";
import { WEB_KINDS, webCard, webMatches } from "../web-card.js";
import { KINDS } from "../web-play.js";

test("webkort: alle typer findes i Webstudiet og har egen knap", () => {
  assert.deepEqual(WEB_KINDS.map(([k]) => k), Object.keys(KINDS));
  for (const a of ["data-tool", "data-web"]) assert.equal(webCard(a).split(`${a}="code"`).length - 1, 5);
});
test("webkort: søgning på det, man vil lave", () => {
  for (const q of ["", "web", "Hjemmeside", "spil", "program", "byg app", "github"]) assert.ok(webMatches(q), q);
  for (const q of ["faktura", "mail", "byg hus"]) assert.ok(!webMatches(q), q);
});
