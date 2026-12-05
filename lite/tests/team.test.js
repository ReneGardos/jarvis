import { test } from "node:test";
import assert from "node:assert/strict";
import { isBelow, TEMPLATES, BEATS } from "../team-ui.js";
import { missionHtml } from "../agents-ui.js";

test("team: kan ikke gøre en agent til leder for sin egen leder", () => {
  const m = [{ id: 1, reports_to: null }, { id: 2, reports_to: 1 }, { id: 3, reports_to: 2 }];
  assert.equal(isBelow(3, 1, m), true);     // 3 er under 1
  assert.equal(isBelow(1, 3, m), false);
  assert.equal(isBelow(2, 3, m), false);
  for (const t of TEMPLATES) { assert.ok(t.name && t.base_agent && t.goal); assert.ok(t.heartbeat in BEATS); }
});

test("missionsliste viser planens fremdrift", () => {
  const steps = [{ kind: "plan", plan: ["Find tal", "Beregn", "Skriv rapport"] }, { kind: "llm" }, { tool: "web_search", ok: true }];
  const run = missionHtml({ status: "running", terminal: false, steps });
  assert.equal((run.match(/class="done"/g) || []).length, 1);
  assert.match(run, /class="now">Beregn/);
  const done = missionHtml({ status: "succeeded", terminal: true, steps });
  assert.equal((done.match(/class="done"/g) || []).length, 3);
  assert.equal(missionHtml({ steps: [] }), "");
});
