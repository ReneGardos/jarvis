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

import { boardColumns, COLUMNS, fmtDuration, relTime, heartbeatGoal } from "../team-ui.js";
import { runSummary } from "../manager-page.js";
import { managerLimits, LIMITS } from "../manager.js";

test("opgavetavle: hver status lander i præcis én kolonne", () => {
  const all = ["queued", "running", "retrying", "reviewing", "waiting_approval", "succeeded", "failed", "review_failed", "timed_out", "cancelled"];
  for (const s of all) assert.equal(COLUMNS.filter((c) => c.statuses.includes(s)).length, 1, s);
  const cols = boardColumns(all.map((s, i) => ({ id: i, status: s })));
  assert.deepEqual(Object.fromEntries(Object.entries(cols).map(([k, v]) => [k, v.length])), { queued: 1, working: 3, waiting: 1, done: 1, failed: 4 });
  assert.equal(boardColumns([{ id: 1, status: "ukendt" }]).queued.length, 0);
});

test("varighed og relativ tid på dansk", () => {
  assert.equal(fmtDuration(null), "–"); assert.equal(fmtDuration(42), "42 sek"); assert.equal(fmtDuration(180), "3 min");
  assert.equal(fmtDuration(4800), "1 t 20 min"); assert.equal(fmtDuration(7200), "2 t");
  const now = Date.parse("2026-12-06T10:00:00Z");
  assert.equal(relTime("2026-12-06T09:59:30Z", now), "lige nu");
  assert.equal(relTime("2026-12-06T09:55:00Z", now), "for 5 min siden");
  assert.equal(relTime("2026-12-05T08:00:00Z", now), "i går");
  assert.equal(relTime("", now), "");
});

test("Tjek ind nu bruger samme mål som serverens faste tjek-ind", () => {
  const g = heartbeatGoal({ name: "Bogholder", role: "Økonomi", goal: "Hold styr på fakturaer" });
  assert.match(g, /^Tjek-ind som Økonomi\. Dit mål: Hold styr på fakturaer\n/);
  assert.match(g, /gør det vigtigste næste skridt/);
});

test("Manager-indstillinger holdes inden for sikre grænser", () => {
  assert.deepEqual(managerLimits({}), { ...managerLimits(), maxSteps: LIMITS.maxSteps });
  const L = managerLimits({ maxSteps: 99, maxToolCalls: 0, repairRounds: 7, qa: false, autoAllowMax: 9 });
  assert.equal(L.maxSteps, 10); assert.equal(L.maxToolCalls, 1); assert.equal(L.repairRounds, 2); assert.equal(L.qa, false);
  assert.equal(L.autoAllowMax, 2);          // aldrig eksterne handlinger uden godkendelse
  assert.equal(managerLimits({ maxSteps: "abc" }).maxSteps, LIMITS.maxSteps);
});

test("Manager-historik: nøgletal regnes kun af afsluttede kørsler", () => {
  const runs = [
    { status: "done", startedAt: 0, endedAt: 60000, steps: [{ agent: "research", status: "done", calls: [{ tool: "web_search" }, { tool: "web_search" }] }] },
    { status: "failed", startedAt: 0, endedAt: 120000, steps: [{ agent: "cad", status: "failed", calls: [] }] },
    { status: "running", startedAt: 0, steps: [{ agent: "research", status: "running" }] },
  ];
  const s = runSummary(runs);
  assert.equal(s.total, 3); assert.equal(s.ended, 2); assert.equal(s.successRate, 50); assert.equal(s.avgSeconds, 90);
  assert.deepEqual(s.specialists.research, { steps: 2, done: 1, failed: 0 });
  assert.deepEqual(s.topTools[0], ["web_search", 2]);
  assert.equal(runSummary([]).successRate, null);
});
