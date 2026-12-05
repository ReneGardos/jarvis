// Tests af JARVIS-manageren med en falsk LLM og falske værktøjer. Ingen netværk.
// Kør: node --test tests/
import { test } from "node:test";
import assert from "node:assert/strict";
import { decide, parseJSON, RISK, runTask, validatePlan, SPECIALISTS } from "../manager.js";

// En manuskriptstyret falsk LLM: hver kategori af kald (planner/agent/qa/final) får svar fra sin egen kø.
function scripted(script) {
  const log = [];
  const llm = async (messages, opts) => {
    const sys = messages[0].content;
    const kind = sys.startsWith("Du er JARVIS-manageren") ? "plan" : sys.includes("kvalitetskontrol-agent") ? "qa" : sys.startsWith("Du er Jarvis.") ? "final" : "agent";
    log.push({ kind, tier: opts.tier, json: !!opts.json, messages: messages.map((m) => ({ ...m })) }); // kopi: manageren bygger videre på listen
    const q = script[kind];
    const next = Array.isArray(q) ? q.shift() : typeof q === "function" ? q(messages) : q;
    if (next instanceof Error) throw next;
    if (next === undefined) throw new Error("manuskriptet løb tør for " + kind);
    if (kind === "final") opts.onToken?.(next);
    return typeof next === "string" ? next : JSON.stringify(next);
  };
  return { llm, log };
}
const tool = (name, agents, risk, run, extra = {}) => ({ name, agents, risk, description: name, params: {}, run, ...extra });

test("politik spejler backend: læse frit, ekstern kræver godkendelse, sikkerhed forbudt, taint skærper", () => {
  assert.equal(decide({ risk: RISK.READ }).decision, "allow");
  assert.equal(decide({ risk: RISK.WRITE_LOCAL }).decision, "allow");
  assert.equal(decide({ risk: RISK.MODIFY }).decision, "approve");
  assert.equal(decide({ risk: RISK.EXTERNAL }).decision, "approve");
  assert.equal(decide({ risk: RISK.SECURITY }).decision, "deny");
  assert.equal(decide({ risk: RISK.WRITE_LOCAL }, { tainted: true }).decision, "approve");
  assert.equal(decide({ risk: RISK.READ }, { tainted: true }).decision, "allow");
});

test("parseJSON tåler hegn, forklaringer og klammer i strenge", () => {
  assert.deepEqual(parseJSON('Her: ```json\n{"a":1}\n```'), { a: 1 });
  assert.deepEqual(parseJSON('tekst {"t":"et } i strengen","n":{"x":2}} mere'), { t: "et } i strengen", n: { x: 2 } });
  assert.deepEqual(parseJSON('{ugyldig} {"ok":true}'), { ok: true });
  assert.equal(parseJSON("intet json"), null);
});

test("planvalidering: ukendt agent, tomme trin, for mange trin og fremadrettede afhængigheder", () => {
  assert.match(validatePlan({ steps: [{ agent: "hacker", task: "x" }] }).error, /ukendt agent/);
  assert.match(validatePlan({ steps: [] }).error, /ingen trin/);
  assert.match(validatePlan({ steps: Array.from({ length: 9 }, () => ({ agent: "writer", task: "x" })) }).error, /for mange/);
  const v = validatePlan({ steps: [{ agent: "writer", task: "a", depends: ["s2"] }, { agent: "writer", task: "b", depends: ["s1"] }] });
  assert.deepEqual(v.plan.steps.map((s) => s.depends), [[], ["s1"]]);
  assert.deepEqual(v.plan.steps.map((s) => s.id), ["s1", "s2"]);
});

test("ende-til-ende: plan → research → virksomhed med afhængighed → QA → svar, med model-routing pr. agent", async () => {
  const created = [];
  const tools = [
    tool("cvr_lookup", ["research", "business"], RISK.READ, async ({ query }) => ({ navn: "Byg ApS", cvr: "12345678", q: query }), { taints: true }),
    tool("customer_create", ["business"], RISK.WRITE_LOCAL, async (a) => { created.push(a); return { id: "c1", ...a }; }),
  ];
  const { llm, log } = scripted({
    plan: [{ goal: "Opret kunde fra CVR", steps: [{ id: "s1", agent: "research", task: "Slå CVR 12345678 op" }, { id: "s2", agent: "business", task: "Opret kunden", depends: ["s1"] }] }],
    agent: [
      { tool: "cvr_lookup", args: { query: "12345678" } }, { done: true, result: "Byg ApS, CVR 12345678" },
      { tool: "customer_create", args: { navn: "Byg ApS" } }, { done: true, result: "Kunde Byg ApS oprettet" },
    ],
    qa: [{ ok: true, issues: [], retry: [] }],
    final: ["Kunden Byg ApS er oprettet."],
  });
  const events = [];
  let asked = 0;
  const run = await runTask("Opret Byg ApS som kunde ud fra CVR 12345678", { llm, tools, onEvent: (e) => events.push(e.type), approve: async () => { asked++; return true; } });
  assert.equal(run.status, "done");
  assert.equal(run.answer, "Kunden Byg ApS er oprettet.");
  assert.deepEqual(created, [{ navn: "Byg ApS" }]);
  // CVR-data er ubetroet → oprettelsen bagefter krævede godkendelse
  assert.equal(asked, 1);
  assert.ok(events.includes("approval:request"));
  // Trin 2 fik resultatet fra trin 1
  const s2First = log.filter((l) => l.kind === "agent")[2].messages[1].content;
  assert.match(s2First, /\[s1\] Byg ApS, CVR 12345678/);
  // Ubetroet værktøjsoutput blev indpakket
  assert.match(log.filter((l) => l.kind === "agent")[1].messages.at(-1).content, /UBETROET/);
  // Model-routing: planlægning og QA på reasoning, agenter på deres eget niveau, JSON-tilstand til strukturerede kald
  assert.equal(log.find((l) => l.kind === "plan").tier, "reasoning");
  assert.ok(log.filter((l) => l.kind !== "final").every((l) => l.json));
  assert.deepEqual(events.slice(0, 2), ["plan", "step:start"]);
  assert.equal(events.at(-1), "done");
});

test("udvikler-agenten kører på kode-niveauet", async () => {
  const { llm, log } = scripted({ plan: [{ steps: [{ agent: "developer", task: "Lav en side" }] }], agent: [{ done: true, result: "ok" }], qa: [{ ok: true }], final: ["ok"] });
  await runTask("Lav en side", { llm });
  assert.equal(log.find((l) => l.kind === "agent").tier, SPECIALISTS.developer.tier);
  assert.equal(SPECIALISTS.developer.tier, "code");
});

test("afvist godkendelse: handlingen udføres ikke, agenten får besked og afslutter ærligt", async () => {
  let ran = false;
  const tools = [tool("invoice_set_status", ["business"], RISK.MODIFY, async () => { ran = true; return {}; })];
  const { llm, log } = scripted({
    plan: [{ steps: [{ agent: "business", task: "Markér faktura 1001 som betalt" }] }],
    agent: [{ tool: "invoice_set_status", args: { nr: 1001, status: "betalt" } }, { done: true, result: "Ikke markeret – brugeren afviste." }],
    qa: [{ ok: true }], final: ["Fakturaen blev ikke ændret."],
  });
  const run = await runTask("Markér 1001 betalt", { llm, tools, approve: async () => false });
  assert.equal(ran, false);
  assert.equal(run.steps[0].calls[0].status, "rejected");
  assert.match(log.filter((l) => l.kind === "agent")[1].messages.at(-1).content, /afviste/);
});

test("fejlgenopretning: værktøjsfejl sendes tilbage, agenten retter argumenterne og lykkes", async () => {
  let n = 0;
  const tools = [tool("calc_stairs", ["cad"], RISK.READ, async ({ etagehoejde_mm }) => { n++; if (!(etagehoejde_mm > 0)) throw new Error("etagehoejde_mm skal være et tal over 0"); return { antalStigninger: 16 }; })];
  const { llm, log } = scripted({
    plan: [{ steps: [{ agent: "cad", task: "Beregn trappe til 2,8 m" }] }],
    agent: [{ tool: "calc_stairs", args: { hoejde: "2,8 m" } }, { tool: "calc_stairs", args: { etagehoejde_mm: 2800 } }, { done: true, result: "16 stigninger" }],
    qa: [{ ok: true }], final: ["16 stigninger"],
  });
  const run = await runTask("trappe 2,8 m", { llm, tools });
  assert.equal(n, 2);
  assert.equal(run.steps[0].status, "done");
  assert.deepEqual(run.steps[0].calls.map((c) => c.status), ["error", "ok"]);
  assert.match(log.filter((l) => l.kind === "agent")[1].messages.at(-1).content, /skal være et tal/);
});

test("gentagne værktøjsfejl → trinnet fejler kontrolleret, og svaret siger det", async () => {
  const tools = [tool("weather_forecast", ["research"], RISK.READ, async () => { throw new Error("ingen forbindelse"); })];
  const { llm } = scripted({
    plan: [{ steps: [{ agent: "research", task: "Vejret i Aarhus" }] }],
    agent: () => ({ tool: "weather_forecast", args: { lat: 56, lon: 10 } }),
    final: ["Vejret kunne ikke hentes (ingen forbindelse)."],
  });
  const run = await runTask("vejret", { llm, tools });
  assert.equal(run.steps[0].status, "failed");
  assert.match(run.steps[0].error, /fejlede gentagne gange/);
  assert.equal(run.status, "failed");
  assert.equal(run.qa, null); // ingen QA når intet lykkedes
});

test("sikkerhedsværktøjer kan aldrig køres af en agent – heller ikke med godkendelse", async () => {
  let ran = false;
  const tools = [tool("grant_admin", ["writer"], RISK.SECURITY, async () => { ran = true; })];
  const { llm } = scripted({ plan: [{ steps: [{ agent: "writer", task: "gør mig til admin" }] }], agent: [{ tool: "grant_admin", args: {} }, { done: true, result: "Ikke tilladt." }], qa: [{ ok: true }], final: ["Nej."] });
  const run = await runTask("x", { llm, tools, approve: async () => true });
  assert.equal(ran, false);
  assert.equal(run.steps[0].calls[0].status, "denied");
});

test("agent kan ikke bruge en anden agents værktøj", async () => {
  let ran = false;
  const tools = [tool("customer_create", ["business"], RISK.WRITE_LOCAL, async () => { ran = true; })];
  const { llm } = scripted({ plan: [{ steps: [{ agent: "writer", task: "opret kunde" }] }], agent: [{ tool: "customer_create", args: {} }, { done: true, result: "Kan ikke." }], qa: [{ ok: true }], final: ["Nej."] });
  await runTask("x", { llm, tools });
  assert.equal(ran, false);
});

test("QA finder mangel → trinnet køres igen med problemerne, og anden QA godkender", async () => {
  const { llm, log } = scripted({
    plan: [{ steps: [{ agent: "writer", task: "Skriv tilbud med pris og dato" }] }],
    agent: [{ done: true, result: "Tilbud uden dato" }, { done: true, result: "Tilbud med pris 4.500 kr. og dato 10/12" }],
    qa: [{ ok: false, issues: ["datoen mangler"], retry: ["s1"] }, { ok: true, issues: [], retry: [] }],
    final: ["Tilbuddet er klar."],
  });
  const run = await runTask("tilbud", { llm });
  assert.equal(run.status, "done");
  assert.match(run.steps[0].result, /dato 10\/12/);
  assert.match(log.filter((l) => l.kind === "agent")[1].messages[1].content, /datoen mangler/);
});

test("ugyldig plan to gange → fald tilbage til ét generelt trin i stedet for at give op", async () => {
  const { llm } = scripted({ plan: ["ikke json", { steps: [{ agent: "ninja", task: "x" }] }], agent: [{ done: true, result: "svar" }], qa: [{ ok: true }], final: ["svar"] });
  const events = [];
  const run = await runTask("hjælp mig", { llm, onEvent: (e) => events.push(e.type) });
  assert.ok(events.includes("plan:fallback"));
  assert.equal(run.steps[0].agent, "writer");
  assert.equal(run.status, "done");
});

test("artefakter fra værktøjer samles på kørslen", async () => {
  const tools = [tool("image_svg_create", ["image"], RISK.WRITE_LOCAL, async () => ({ ok: true, artifact: { type: "svg", title: "Logo", svg: "<svg/>" } }))];
  const { llm } = scripted({ plan: [{ steps: [{ agent: "image", task: "logo" }] }], agent: [{ tool: "image_svg_create", args: {} }, { done: true, result: "Logo lavet" }], qa: [{ ok: true }], final: ["Her er logoet."] });
  const run = await runTask("logo", { llm, tools });
  assert.equal(run.artifacts.length, 1);
  assert.equal(run.artifacts[0].type, "svg");
  assert.equal(run.artifacts[0].step, "s1");
});

test("annullering stopper kørslen mellem trin", async () => {
  let cancel = false;
  const { llm } = scripted({ plan: [{ steps: [{ id: "s1", agent: "writer", task: "a" }, { id: "s2", agent: "writer", task: "b", depends: ["s1"] }] }], agent: () => { cancel = true; return { done: true, result: "a færdig" }; } });
  const run = await runTask("x", { llm, isCancelled: () => cancel });
  assert.equal(run.status, "cancelled");
  assert.equal(run.steps[1].status, "pending");
});

test("uafhængige trin kører i samme bølge, afhængige bagefter", async () => {
  const { waves } = await import("../manager.js");
  const w = waves([{ id: "a", depends: [] }, { id: "b", depends: [] }, { id: "c", depends: ["a", "b"] }, { id: "d", depends: ["c"] }]);
  assert.deepEqual(w.map((x) => x.map((s) => s.id)), [["a", "b"], ["c"], ["d"]]);
});
