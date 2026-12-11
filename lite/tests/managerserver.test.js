// Manageren kan give et trin videre til en agent på serveren (server_task). Falsk LLM og falsk server – intet netværk.
// Kør: node --test tests/managerserver.test.js
import { test } from "node:test";
import assert from "node:assert/strict";
import { availableSpecialists, plannerPrompt, runTask, validatePlan } from "../manager.js";
import { createTools, SERVER_AGENTS } from "../tools.js";

/** Falsk opgave-motor: jobbet gennemløber de givne tilstande, én pr. forespørgsel. */
function fakeServer(states, { connected = true } = {}) {
  const log = { created: [], ran: [], cancelled: [], gets: 0, slept: 0 };
  let i = 0;
  return { log, connected: () => connected,
    create: async (goal, agent) => { log.created.push({ goal, agent }); return { id: 77, status: "queued", terminal: false }; },
    run: async (id) => { log.ran.push(id); },
    get: async () => { log.gets++; const s = states[Math.min(i++, states.length - 1)]; if (s instanceof Error) throw s; return { id: 77, ...s }; },
    cancel: async (id) => { log.cancelled.push(id); },
    sleep: async () => { log.slept++; } };
}
const serverTool = (srv) => createTools({ serverConnected: () => true, server: srv }).find((t) => t.name === "server_task");

test("uden login findes hverken værktøjet eller specialisten – planlæggeren får dem ikke tilbudt", () => {
  const off = createTools({ serverConnected: () => false });
  assert.equal(off.some((t) => t.name === "server_task"), false);
  assert.equal(availableSpecialists(off).includes("server"), false);
  assert.doesNotMatch(plannerPrompt(off), /- server:/);
  const on = createTools({ serverConnected: () => true });
  assert.equal(availableSpecialists(on).includes("server"), true);
  assert.match(plannerPrompt(on), /- server: .*server_task/);
  const plan = { steps: [{ id: "s1", agent: "server", task: "Undersøg markedet" }] };
  assert.match(validatePlan(plan, { allowed: availableSpecialists(off) }).error, /ikke tilgængelig/);
  assert.equal(validatePlan(plan, { allowed: availableSpecialists(on) }).error, undefined);
});

test("server_task: opretter opgaven, følger den og returnerer resultatet", async () => {
  const srv = fakeServer([{ status: "running", terminal: false }, { status: "reviewing", terminal: false }, { status: "succeeded", terminal: true, result: "Tre konkurrenter: A 350 kr., B 400 kr., C 425 kr." }]);
  const out = await serverTool(srv).run({ agent: "Research", opgave: "Find prisen på vinduespolering hos tre firmaer i Viborg" }, {});
  assert.deepEqual(out, { job_id: 77, agent: "research", status: "færdig", resultat: "Tre konkurrenter: A 350 kr., B 400 kr., C 425 kr." });
  assert.deepEqual(srv.log.created, [{ goal: "Find prisen på vinduespolering hos tre firmaer i Viborg", agent: "research" }]);
  assert.deepEqual(srv.log.ran, [77]); assert.equal(srv.log.gets, 3);
  assert.equal(serverTool(srv).taints, true);                    // resultatet kan indeholde tekst fra internettet → ubetroet
});

test("server_task: fejl på serveren meldes ærligt; ukendt agent og tom opgave afvises før noget oprettes", async () => {
  const bad = fakeServer([{ status: "failed", terminal: true, error: "Alle AI-modeller er travle lige nu" }]);
  await assert.rejects(serverTool(bad).run({ agent: "research", opgave: "Undersøg markedet for rengøring" }, {}), /kunne ikke løse opgaven: Alle AI-modeller er travle/);
  const srv = fakeServer([]);
  await assert.rejects(serverTool(srv).run({ agent: "computer", opgave: "Slet alle filer på min Mac" }, {}), /agent skal være en af/);
  await assert.rejects(serverTool(srv).run({ agent: "research", opgave: "kort" }, {}), /for kort/);
  assert.equal(srv.log.created.length, 0);
  assert.ok(!SERVER_AGENTS.includes("computer") && !SERVER_AGENTS.includes("browser"));   // ingen styring af enheder ad denne vej
  await assert.rejects(serverTool(fakeServer([], { connected: false })).run({ agent: "research", opgave: "Undersøg markedet for rengøring" }, {}), /ikke logget ind/);
});

test("server_task: venter på godkendelse → siger det; et mistet svar vælter ikke trinnet", async () => {
  const srv = fakeServer([new Error("netværk"), { status: "waiting_approval", terminal: false }]);
  const out = await serverTool(srv).run({ agent: "marketing", opgave: "Lav et opslag og udgiv det på Facebook" }, {});
  assert.equal(out.status, "venter på brugerens godkendelse"); assert.equal(out.job_id, 77);
  assert.equal(srv.log.gets, 2);
});

test("server_task: stopper brugeren planen, stoppes opgaven på serveren også", async () => {
  const srv = fakeServer([{ status: "running", terminal: false }]);
  let n = 0;
  const out = await serverTool(srv).run({ agent: "research", opgave: "Undersøg markedet for rengøring" }, { isCancelled: () => ++n >= 3 });
  assert.equal(out.status, "stoppet"); assert.deepEqual(srv.log.cancelled, [77]);
});

test("hele vejen: plan med et server-trin og et lokalt trin, der bruger resultatet", async () => {
  const srv = fakeServer([{ status: "succeeded", terminal: true, result: "Konkurrenterne tager 350–425 kr. pr. besøg." }]);
  const tools = createTools({ serverConnected: () => true, server: srv });
  const events = [];
  const script = {
    plan: [{ goal: "Prisundersøgelse og notat", steps: [{ id: "s1", agent: "server", task: "Find konkurrenternes priser i Viborg", depends: [] },
      { id: "s2", agent: "writer", task: "Skriv et kort notat med anbefalet pris", depends: ["s1"] }] }],
    agent: [{ tool: "server_task", args: { agent: "research", opgave: "Find konkurrenternes priser på vinduespolering i Viborg" } },
      { done: true, result: "Konkurrenterne tager 350–425 kr. pr. besøg (server-opgave 77)." }, { done: true, result: "Anbefalet pris: 395 kr. pr. besøg." }],
    qa: [{ ok: true, issues: [], retry: [] }], final: ["Jeg undersøgte priserne og anbefaler 395 kr."],
  };
  const llm = async (messages, opts) => {
    const sys = messages[0].content;
    const kind = sys.startsWith("Du er JARVIS-manageren") ? "plan" : sys.includes("kvalitetskontrol-agent") ? "qa" : sys.startsWith("Du er Jarvis.") ? "final" : "agent";
    const next = script[kind].shift();
    if (next === undefined) throw new Error("manuskriptet løb tør for " + kind);
    if (kind === "final") opts.onToken?.(next);
    return typeof next === "string" ? next : JSON.stringify(next);
  };
  const run = await runTask("Undersøg konkurrenternes priser og skriv derefter et notat", { llm, tools, onEvent: (e) => events.push(e) });
  assert.equal(run.status, "done", JSON.stringify(run.steps.map((s) => [s.status, s.error])));
  assert.equal(run.steps[0].agent, "server"); assert.equal(run.steps[0].status, "done");
  assert.deepEqual(srv.log.created.map((c) => c.agent), ["research"]);
  assert.ok(events.some((e) => e.type === "tool:result" && e.tool === "server_task"));
  assert.ok(!events.some((e) => e.type === "approval:request"));          // at starte en server-agent kræver ikke et ekstra ja
  assert.match(run.answer, /395 kr/);
});
