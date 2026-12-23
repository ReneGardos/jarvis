// 4.14: agent-chatten – valg af agent, hukommelse i samtalen og lokal gemning.
import { test } from "node:test";
import assert from "node:assert/strict";
import { applyJob, buildGoal, groupThreads, isWorking, KEY, load, newThread, pickAgent, save, titleOf, TYPE } from "../agent-chat.js";

const mem = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) }; };

test("Auto vælger agent ud fra beskeden – ellers Jarvis-agenten", () => {
  assert.equal(pickAgent("Der er en bug i scriptet til faktura-PDF'en"), "developer");
  assert.equal(pickAgent("Undersøg og sammenlign de tre bedste varmepumper"), "research");
  assert.equal(pickAgent("Åbn appen Noter på min Mac"), "computer");
  assert.equal(pickAgent("Gå ind på skat.dk og find fristen"), "browser");
  assert.equal(pickAgent("Hvilke fakturaer er ikke betalt, og skriv en rykker"), "assistant");
  assert.equal(pickAgent(""), "assistant");
  assert.ok(TYPE.assistant && TYPE.auto && TYPE.research);
});

test("buildGoal tager samtalen med, nyeste besked sidst, og holder sig under grænsen", () => {
  assert.equal(buildGoal([], "Hej"), "Hej");
  const turns = [{ role: "user", text: "Find 3 tagdækkere i Aarhus" }, { role: "agent", result: "1. Tag A  2. Tag B  3. Tag C" }];
  const g = buildGoal(turns, "Skriv en mail til nr. 2");
  assert.match(g, /Bruger: Find 3 tagdækkere/);
  assert.match(g, /Agent: 1\. Tag A/);
  assert.ok(g.trim().endsWith("Skriv en mail til nr. 2"));
  const long = Array.from({ length: 40 }, (_, i) => ({ role: i % 2 ? "agent" : "user", text: "x".repeat(700), result: "y".repeat(900) }));
  const g2 = buildGoal(long, "sidste", 3000);
  assert.ok(g2.length <= 3000 && g2.endsWith("sidste"));
});

test("tråde gemmes lokalt, tomme droppes, nyeste først", () => {
  const s = mem();
  const a = newThread(1000), b = newThread(2000), empty = newThread(3000);
  a.turns.push({ role: "user", text: "a" }); b.turns.push({ role: "user", text: "b" });
  save([a, b, empty], s);
  const back = load(s);
  assert.deepEqual(back.map((t) => t.at), [2000, 1000]);
  s.setItem(KEY, "ikke json");
  assert.deepEqual(load(s), []);
});

test("applyJob opdaterer svaret og isWorking følger status", () => {
  const t = { role: "agent" };
  applyJob(t, { id: 5, status: "running", terminal: false, steps: [{ kind: "llm" }, { kind: "plan", plan: ["a"] }, { tool: "web_search", ok: true }] });
  assert.equal(t.jobId, 5); assert.equal(t.steps.length, 2); assert.ok(isWorking(t));
  applyJob(t, { id: 5, status: "succeeded", terminal: true, result: "Færdig", steps: [] });
  assert.equal(t.result, "Færdig"); assert.ok(!isWorking(t));
  applyJob(t, { id: 5, status: "waiting_approval", terminal: false, steps: [] });
  assert.ok(!isWorking(t));
});

test("historik grupperes i I dag / I går / Tidligere og titler forkortes", () => {
  const now = new Date("2026-12-06T12:00:00").getTime();
  const g = groupThreads([{ at: now - 3600e3 }, { at: now - 30 * 3600e3 }, { at: now - 9 * 864e5 }], now);
  assert.deepEqual(g.map(([k]) => k), ["I dag", "I går", "Tidligere"]);
  assert.ok(titleOf("a".repeat(200)).length <= 60);
});

test("rum: virksomhed og idé giver agenten konteksten, tråde holdes adskilt", async () => {
  const { firmContext, ideaContext, makeIdea, threadsFor } = await import("../agent-chat.js");
  const c = firmContext({ navn: "Success Cleaning ApS", branche: "Rengøring", cvr: "12345678" }, { kunder: 12, udestaaende: 5000, overForfald: 1, overForfaldBeloeb: 5000, maanedOmsaetning: 42000 });
  assert.match(c, /Success Cleaning ApS/); assert.match(c, /12 kunder/); assert.match(c, /1 fakturaer over forfald/);
  const i = makeIdea("Vinduespudsning med drone", "Abonnement for erhverv");
  assert.match(ideaContext(i), /drone/);
  assert.throws(() => makeIdea("  "));
  const ts = [{ scope: "firm:main", turns: [] }, { turns: [] }, { scope: "idea:x", turns: [] }];
  assert.equal(threadsFor(ts, "assistant").length, 1); assert.equal(threadsFor(ts, "firm:main").length, 1);
});

test("tekniske fejl bliver til forståelige beskeder", async () => {
  const { friendlyError } = await import("../agent-chat.js");
  assert.match(friendlyError("Tidsgrænsen på 45 s blev overskredet (forsøg 2)"), /for lang tid/);
  assert.match(friendlyError("RuntimeError: openai/gpt-oss-120b gav ikke noget brugbart svar (x)"), /Prøv igen/);
  assert.match(friendlyError("RuntimeError: Alle AI-modeller er travle lige nu"), /travl/);
  assert.equal(friendlyError("ValueError: Mail er ikke forbundet"), "Mail er ikke forbundet");
  assert.equal(friendlyError(""), "");
});

test("Automatik: en fast opgave bygges rigtigt til serveren", async () => {
  globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
  const { buildAutomation, whoOf, PRESETS } = await import("../agent-auto.js");
  const a = buildAutomation({ goal: "Gennemgå ubetalte fakturaer og skriv rykkere", who: "c7", freq: "weekly", time: "08:00", weekday: 1 });
  assert.deepEqual(a.config, { goal: "Gennemgå ubetalte fakturaer og skriv rykkere", custom_agent_id: 7 });
  assert.equal(a.kind, "agent_job"); assert.equal(a.cron, "0 8 * * 1"); assert.ok(a.enabled && a.name.length <= 60);
  const b = buildAutomation({ goal: "Giv mig et overblik", who: "research", freq: "weekdays", time: "07:30", name: "Morgen" });
  assert.equal(b.config.agent, "research"); assert.equal(b.cron, "30 7 * * 1-5"); assert.equal(b.name, "Morgen");
  assert.throws(() => buildAutomation({ goal: "  ", who: "assistant" }));
  assert.equal(whoOf({ config: { custom_agent_id: 7 } }, [{ id: 7, name: "Bogholder", department: "bogholder" }]).name, "Bogholder");
  assert.equal(PRESETS.length, 3);
});

test("turnAgent: mail og kalender i en kodesamtale går til den personlige assistent, kode bliver hos Programmøren", async () => {
  const { turnAgent } = await import("../agent-chat.js");
  assert.equal(turnAgent("developer", "Nogle vigtige mails?"), "personal");
  assert.equal(turnAgent("developer", "Hvad har jeg i kalenderen i morgen?"), "personal");
  assert.equal(turnAgent("developer", "Ret fejlen i koden der sender mails"), "developer");
  assert.equal(turnAgent("developer", "Lav en hjemmeside"), "developer");
  assert.equal(turnAgent("research", "Nogle vigtige mails?"), "research");
});
