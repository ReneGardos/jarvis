import { test } from "node:test";
import assert from "node:assert/strict";
import { bars, cardInfo, kpiTiles, messages, secs } from "../live.js";

test("nøgletal kun fra målte tal", () => {
  const t = kpiTiles({ kpis: { active_agents: 2, completed: 1234, failed: 3, success: 0.981, avg_s: 75.4, calls: 41, tokens: 18400 }, agents: [{}, {}, {}] });
  assert.deepEqual(t.map((x) => x.value), ["2", "1.234", "1 min. 15 sek.", "98 %", "41"]);
  assert.equal(t[0].sub, "3 kendte"); assert.equal(t[1].sub, "3 fejlede"); assert.equal(t[4].sub, "18.400 tokens");
  assert.deepEqual(kpiTiles({}).map((x) => x.value), ["0", "0", "–", "–", "0"]);       // intet målt → ingen opdigtede tal
  assert.equal(secs(8.25), "8,3 sek."); assert.equal(secs(120), "2 min."); assert.equal(secs(null), "–");
});

test("agentkort: status, tre tal og hvad den laver", () => {
  const run = cardInfo({ status: "running", goal: "Find priser", tool: "web_search", tasks: 3, success: 0.5, avg_s: 20, model: "openai_compatible:openai/gpt-oss-120b" });
  assert.equal(run.label, "Kører"); assert.equal(run.doing, "Find priser · web_search"); assert.equal(run.model, "gpt-oss-120b");
  assert.deepEqual(run.stats, [["3", "opgaver"], ["50 %", "succes"], ["20 sek.", "snit-tid"]]);
  assert.equal(cardInfo({ status: "idle", tasks: 0 }).doing, "Ingen opgaver endnu");
  assert.equal(cardInfo({ status: "paused", goal: "X" }).doing, "På pause: X");
  assert.equal(cardInfo({ status: "mærkelig" }).label, "Ledig");
});

test("søjler og beskeder", () => {
  const b = bars([{ done: 1, failed: 0 }, { done: 2, failed: 2 }, { done: 0, failed: 0 }]);
  assert.deepEqual(b.map((x) => x.h), [25, 100, 0]); assert.equal(b[0].label, "6 t. siden");
  assert.deepEqual(bars(null), []);
  const m = messages({ active: [{ id: 2, name: "Salg", goal: "Skriv tilbud" }], recent: [{ id: 1, name: "Direktør", goal: "Plan" }],
    edges: [[1, 2], [9, 2]], board: [{ agent: "Salg", kind: "result", text: "Tilbud klar", at: "x" }] });
  assert.equal(m.length, 2); assert.equal(m[0].text, "gav Salg en opgave: Skriv tilbud"); assert.equal(m[1].text, "Tilbud klar");
});
