import { test } from "node:test";
import assert from "node:assert/strict";
import { resultRows, summaryLine, trend } from "../bench.js";

test("benchmark: linje, rækker og udvikling", () => {
  const run = { at: "2026-12-12T19:30:00+00:00", summary: { tasks: 7, passed: 6, success_rate: 0.857, avg_seconds: 8.4, recovery_rate: 1, model_calls: 15, cost_dkk: 0 },
    results: [{ id: "code-read", category: "kode", ok: true, seconds: 3.2, attempts: 1 }, { id: "tool-time", category: "værktøjsbrug", ok: false, note: "brugte ikke current_time", status: "succeeded" },
      { id: "x", category: "y", ok: false, status: "skipped" }] };
  assert.equal(summaryLine(run), "6/7 bestået (86 %) · snit 8,4 sek. · gendannet 100 % · 15 modelkald · 0 kr.");
  assert.deepEqual(resultRows(run).map((r) => r.text), ["3,2 sek.", "brugte ikke current_time", "sprunget over (tidsgrænse)"]);
  assert.equal(summaryLine({}), "Ingen opgaver kørt");
  assert.deepEqual(trend([run, { at: "2026-12-11T10:00", summary: { success_rate: 0.5 } }]).map((t) => t.rate), [0.5, 0.857]);
});
