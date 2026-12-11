// Rutiners tidsplan og webhooks. Kør: node --test tests/cron.test.js
import { test } from "node:test";
import assert from "node:assert/strict";
import { cronFrom, describeCron, FREQS } from "../cron.js";

test("kun webhook: ingen tid, og teksten siger det", () => {
  assert.equal(cronFrom({ freq: "webhook", time: "07:00" }), "webhook");
  assert.equal(describeCron("webhook"), "Kun når den kaldes udefra (webhook)");
  assert.equal(FREQS.webhook, "Kun når den kaldes udefra");
  assert.equal(cronFrom({ freq: "weekdays", time: "07:30" }), "30 7 * * 1-5");                // det gamle virker som før
});

test("webhook-adressen vises med en advarsel om, at den kun vises én gang", async () => {
  globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
  const { hookHTML } = await import("../routines-ui.js");
  const h = hookHTML("https://x.test/api/hooks/3/abc<def");
  assert.match(h, /vises kun én gang/);
  assert.match(h, /abc&lt;def/);
  assert.match(h, /aldrig som instruktioner/);
});
