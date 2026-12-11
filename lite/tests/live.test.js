// Live-overblik: rene funktioner. Kør: node --test tests/live.test.js
import { test } from "node:test";
import assert from "node:assert/strict";
import { canContinue, canPause, detail, elapsed, flatten, forest, headline, merge, modelName, nextDelay, num, statusText, statusTone, usage } from "../live.js";

const NOW = Date.parse("2026-12-11T12:10:00Z");
const J = (id, o = {}) => ({ id, goal: "Opgave " + id, name: "Agent", status: "running", attempt: 1, max_attempts: 2, steps: 0, tool: "", model: "",
  approvals: 0, stopping: false, created_at: "2026-12-11T12:00:00Z", started_at: "2026-12-11T12:07:00Z", parent: null, depth: 0, ...o });

test("status, modelnavn og tid skrives, så mennesker kan læse det", () => {
  assert.equal(statusText("waiting_approval"), "Venter på dig"); assert.equal(statusTone("failed"), "bad");
  assert.equal(statusText("noget_nyt"), "noget_nyt"); assert.equal(statusTone("noget_nyt"), "idle");
  assert.equal(modelName("openai_compatible:openai/gpt-oss-120b"), "gpt-oss-120b");
  assert.equal(modelName("ollama:qwen2.5:7b"), "qwen2.5:7b"); assert.equal(modelName(""), "");
  assert.equal(elapsed("2026-12-11T12:09:48Z", NOW), "12 sek.");
  assert.equal(elapsed("2026-12-11T12:07:00Z", NOW), "3 min.");
  assert.equal(elapsed("2026-12-11T11:05:00Z", NOW), "1 t. 5 min.");
  assert.equal(elapsed("2026-12-11T10:10:00Z", NOW), "2 t.");
  assert.equal(elapsed(null, NOW), ""); assert.equal(elapsed("2026-12-11T12:11:00Z", NOW), "0 sek.");
});

test("opgavegraf: børn under deres forælder, i læserækkefølge", () => {
  const s = { active: [J(10), J(11, { parent: 10 }), J(12, { parent: 11 }), J(13), J(14, { parent: 10 }), J(15, { parent: 999 })] };
  assert.deepEqual(flatten(forest(s)).map((x) => [x.job.id, x.level]), [[10, 0], [11, 1], [12, 2], [14, 1], [13, 0], [15, 0]]);
  assert.deepEqual(forest({ active: [] }), []); assert.deepEqual(forest(null), []);
});

test("opgavegraf: en ring i dataene må ikke hænge appen", () => {
  const s = { active: [J(1, { parent: 2 }), J(2, { parent: 1 }), J(3, { parent: 3 })] };
  const flat = flatten(forest(s));
  assert.deepEqual(flat.map((x) => x.job.id).sort(), [1, 2, 3]);          // alle vises præcis én gang
});

test("linjen under opgaven fortæller, hvad der sker lige nu", () => {
  assert.equal(detail(J(1, { steps: 4, tool: "web_search", model: "openai_compatible:openai/gpt-oss-120b" }), NOW), "4 trin · web_search · gpt-oss-120b · 3 min.");
  assert.equal(detail(J(2, { status: "queued", started_at: null }), NOW), "Venter på tur · 10 min.");
  assert.equal(detail(J(3, { status: "waiting_approval", approvals: 1, steps: 2, tool: "mail_send" }), NOW), "Skal godkendes af dig · 2 trin · 3 min.");
  assert.equal(detail(J(4, { status: "waiting_approval", approvals: 3, started_at: null }), NOW), "3 ting skal godkendes");
  assert.equal(detail(J(5, { status: "retrying", attempt: 2, started_at: null }), NOW), "forsøg 2 af 2");
  assert.equal(detail(J(6, { stopping: true, started_at: null }), NOW), "stopper efter dette trin");
});

test("overskrift", () => {
  assert.deepEqual(headline(null), { tone: "idle", text: "Henter…" });
  assert.deepEqual(headline({ working: 0, queued: 0, waiting: 0 }), { tone: "idle", text: "Ingen opgaver i gang" });
  assert.deepEqual(headline({ working: 2, queued: 1, waiting: 0 }), { tone: "live", text: "2 arbejder · 1 i kø" });
  assert.deepEqual(headline({ working: 1, queued: 0, waiting: 2 }), { tone: "warn", text: "1 arbejder · 2 venter på dig" });
  assert.equal(headline({ working: 0, queued: 3, waiting: 0 }).tone, "idle");
});

test("hvor ofte der spørges: tit når noget kører, sjældnere i ro, pause når skjult, længere ved fejl", () => {
  assert.equal(nextDelay({ open: 2 }), 2500);
  assert.equal(nextDelay({ open: 0 }), 10_000);
  assert.equal(nextDelay({ open: 2, hidden: true }), null);
  assert.equal(nextDelay({ open: 2, failures: 1 }), 8000);
  assert.equal(nextDelay({ open: 2, failures: 3 }), 32_000);
  assert.equal(nextDelay({ open: 2, failures: 50 }), 60_000);
});

test("uændret svar beholder billedet; ugyldigt svar vælter intet", () => {
  const a = { version: "v1", active: [J(1)] }, b = { version: "v2", active: [] };
  assert.equal(merge(a, { unchanged: true, version: "v1" }), a);
  assert.equal(merge(a, b), b);
  assert.equal(merge(a, null), a); assert.equal(merge(a, { detail: "fejl" }), a);
  assert.equal(merge(null, { unchanged: true }), null);
});

test("forbrug: tal med tusindtalsadskiller, pr. opgave og pr. model det seneste døgn", () => {
  assert.equal(num(18400), "18.400"); assert.equal(num(999), "999"); assert.equal(num(1234567), "1.234.567"); assert.equal(num(-5), "0"); assert.equal(num("x"), "0");
  assert.equal(detail(J(1, { steps: 4, tool: "web_search", model: "x:gpt-oss-120b", tokens: 18400 }), NOW), "4 trin · web_search · gpt-oss-120b · 18.400 tokens · 3 min.");
  const u = usage({ day: { hours: 24, calls: 47, tokens: 102160, models: [
    { provider: "openai_compatible", model: "openai/gpt-oss-120b", calls: 41, tokens: 102000 }, { provider: "openai_compatible", model: "mistral-small-latest", calls: 6, tokens: 160 }] } });
  assert.equal(u.text, "47 modelkald · 102.160 tokens");
  assert.deepEqual(u.rows.map((r) => [r.name, r.text]), [["gpt-oss-120b", "41 kald · 102.000 tokens"], ["mistral-small-latest", "6 kald · 160 tokens"]]);
  assert.deepEqual(usage({ day: { models: [] } }), { text: "Ingen modelkald det seneste døgn", rows: [] });
  assert.deepEqual(usage(null).rows, []);                    // ældre server uden forbrug i billedet
});

test("pause og fortsæt: hvornår knapperne vises, og hvad linjen siger", () => {
  for (const st of ["queued", "running", "retrying", "reviewing", "waiting_steps"]) assert.equal(canPause(J(1, { status: st })), true, st);
  for (const st of ["waiting_approval", "paused", "succeeded", "failed", "cancelled"]) assert.equal(canPause(J(1, { status: st })), false, st);
  assert.equal(canPause(J(1, { stopping: true })), false);
  assert.equal(canContinue(J(1, { status: "paused" })), true); assert.equal(canContinue(J(1)), false);
  assert.equal(statusText("paused"), "Sat på pause");
  assert.equal(detail(J(1, { status: "paused", steps: 3 }), NOW), "3 trin gjort · fortsætter, hvor den slap");
  assert.equal(detail(J(1, { status: "paused" }), NOW), "Fortsætter, hvor den slap");
});
