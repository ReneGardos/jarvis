import { test } from "node:test";
import assert from "node:assert/strict";
import { execute, findTask, learnFromRun, parse, parseDue, runShortcut } from "../commands.js";

// Fredag 4. december 2026 kl. 10:00 (lokal tid)
const NOW = new Date(2026, 11, 4, 10, 0, 0);
const ymdh = (d) => [d.getFullYear(), d.getMonth() + 1, d.getDate(), d.getHours(), d.getMinutes()];

test("danske tidsudtryk", () => {
  assert.deepEqual(ymdh(parseDue("ring til revisor i morgen kl. 14", NOW).due), [2026, 12, 5, 14, 0]);
  assert.equal(parseDue("ring til revisor i morgen kl. 14", NOW).rest, "ring til revisor");
  assert.deepEqual(ymdh(parseDue("i dag kl 9:30", NOW).due), [2026, 12, 5, 9, 30].map((v, i) => (i === 2 ? 4 : v)));
  assert.deepEqual(ymdh(parseDue("kl. 8", NOW).due), [2026, 12, 5, 8, 0]);           // passeret → i morgen
  assert.deepEqual(ymdh(parseDue("kl. 16", NOW).due), [2026, 12, 4, 16, 0]);
  assert.deepEqual(ymdh(parseDue("på mandag", NOW).due), [2026, 12, 7, 9, 0]);
  assert.deepEqual(ymdh(parseDue("fredag", NOW).due), [2026, 12, 11, 9, 0]);        // samme ugedag → næste uge
  assert.deepEqual(ymdh(parseDue("den 24/12 kl 18", NOW).due), [2026, 12, 24, 18, 0]);
  assert.deepEqual(ymdh(parseDue("3. januar", NOW).due), [2027, 1, 3, 9, 0]);       // fortid i år → næste år
  assert.deepEqual(ymdh(parseDue("om 2 timer", NOW).due), [2026, 12, 4, 12, 0]);
  assert.deepEqual(ymdh(parseDue("om 20 minutter", NOW).due), [2026, 12, 4, 10, 20]);
  assert.deepEqual(ymdh(parseDue("i aften", NOW).due), [2026, 12, 4, 19, 0]);
  assert.equal(parseDue("bestil udstyr", NOW).due, null);
});

test("lynkommandoer tolkes – alt andet går til AI", () => {
  assert.deepEqual(parse("Åbn opgaver"), { type: "open", view: "tasks" });
  assert.deepEqual(parse("vis min firma"), { type: "open", view: "firma" });
  assert.equal(parse("åbn noget-ukendt"), null);
  const t = parse("Ny opgave: ring til Byg ApS i morgen kl. 9", { now: NOW });
  assert.equal(t.type, "task"); assert.equal(t.title, "Ring til Byg ApS"); assert.deepEqual(ymdh(t.due), [2026, 12, 5, 9, 0]);
  assert.equal(parse("mind mig om at bestille vinduesvask-udstyr på mandag", { now: NOW }).title, "Bestille vinduesvask-udstyr");
  assert.deepEqual(parse("Husk at Phillip har fødselsdag 3. maj"), { type: "remember", content: "Phillip har fødselsdag 3. maj" });
  assert.deepEqual(parse("færdig med tilbud til Byg ApS"), { type: "done", query: "tilbud til Byg ApS" });
  assert.deepEqual(parse("sæt en timer på 10 minutter"), { type: "timer", ms: 600000, label: "10 min." });
  assert.equal(parse("timer 2 timer").ms, 7200000);
  assert.equal(parse("timer 99 timer"), null);                                         // over et døgn
  assert.deepEqual(parse("Hvad er klokken?"), { type: "time" });
  assert.deepEqual(parse("hvad skal jeg i dag"), { type: "brief" });
  assert.equal(parse("Hvordan beregner jeg U-værdien for en ydervæg?"), null);
  assert.equal(parse("husker du hvad jeg sagde?"), null);                              // "husker" ≠ "husk"
});

test("egne genveje matcher præcis udløser", () => {
  const sc = [{ id: "f", trigger: "Fokus-tilstand", steps: [{ cmd: "åbn opgaver" }] }];
  assert.equal(parse("fokus-tilstand!", { shortcuts: sc }).type, "shortcut");
  assert.equal(parse("fokus", { shortcuts: sc }), null);
});

test("færdig med: finder den rigtige åbne opgave", () => {
  const tasks = [{ id: 1, title: "Send tilbud til Byg ApS" }, { id: 2, title: "Ring til revisor" }, { id: 3, title: "Tilbud gammelt", done: true }];
  assert.equal(findTask(tasks, "tilbud byg").id, 1);
  assert.equal(findTask(tasks, "revisoren").id, 2);
  assert.equal(findTask(tasks, "tilbud gammelt"), null);                              // færdige ignoreres
  assert.equal(findTask(tasks, "fodbold"), null);
});

test("lærte genveje: kun fuldt lykkede, sikre, lokale handlinger", () => {
  const ok = { status: "done", qa: { ok: true }, steps: [{ calls: [{ tool: "task_create", args: { title: "A" }, status: "ok" }, { tool: "memory_save", args: { content: "B" }, status: "ok" }] }] };
  const l = learnFromRun("Forbered mandagsmødet", ok);
  assert.equal(l.trigger, "forbered mandagsmødet"); assert.equal(l.steps.length, 2); assert.equal(l.learned, true);
  assert.equal(learnFromRun("x", { ...ok, status: "partial" }), null);
  assert.equal(learnFromRun("x", { ...ok, qa: { ok: false } }), null);
  const risky = { status: "done", steps: [{ calls: [{ tool: "wikipedia_search", args: {}, status: "ok" }] }] };
  assert.equal(learnFromRun("x", risky), null);                                       // læser nettet → ikke deterministisk
  const failed = { status: "done", steps: [{ calls: [{ tool: "task_create", args: {}, status: "error" }] }] };
  assert.equal(learnFromRun("x", failed), null);
});

test("udførelse: opgave, husk, færdig og genvej der stopper ærligt", async () => {
  const state = { tasks: [], memories: [], settings: {} };
  let n = 0;
  const deps = { state, save: () => {}, go: (v) => { deps.went = v; }, uid: () => "id" + ++n };
  assert.match((await execute(parse("ny opgave ring til kunden"), deps)).reply, /Opgave oprettet: Ring til kunden/);
  assert.equal(state.tasks[0].title, "Ring til kunden");
  await execute(parse("husk at nøglen ligger under måtten"), deps);
  assert.equal(state.memories[0].content, "Nøglen ligger under måtten");
  assert.match((await execute(parse("færdig med ring til kunden"), deps)).reply, /Markeret som færdig/);
  assert.equal(state.tasks[0].done, true);
  await execute(parse("åbn agenter"), deps); assert.equal(deps.went, "agents");

  const tools = [{ name: "task_create", run: async ({ title }) => { state.tasks.unshift({ id: "x", title }); } }];
  const good = { trigger: "start ugen", steps: [{ cmd: "åbn opgaver" }, { tool: "task_create", args: { title: "Ugeplan" } }] };
  const r = await runShortcut(good, { ...deps, tools });
  assert.equal(r.done, true); assert.equal(state.tasks[0].title, "Ugeplan"); assert.equal(good.uses, 1);
  const bad = { title: "Farlig", steps: [{ cmd: "åbn opgaver" }, { tool: "email_send", args: {} }, { cmd: "åbn chat" }] };
  const r2 = await runShortcut(bad, { ...deps, tools });
  assert.equal(r2.done, false); assert.match(r2.reply, /må ikke køres uden AI/); assert.match(r2.reply, /Udført før det/);
  assert.equal(deps.went, "tasks");                                                   // tredje trin kørte ikke
});

test("møde: udskrift, handlingspunkter, søgning og Markdown", async () => {
  const { actionItems, clock, searchMeetings, toMarkdown, transcriptText } = await import("../meeting.js");
  const m = { id: "1", title: "Byg ApS opstart", startedAt: 0, endedAt: 125000, notes: "Nøgle hos vicevært",
    segments: [{ t: 0, text: "Velkommen" }, { t: 61000, text: "Prisen er 375 kr. i timen" }], qa: [{ q: "Pris?", a: "375 kr." }],
    summary: "**Handlingspunkter**\n- [ ] Send tilbud (René, fredag)\n- [ ] Bestil udstyr (ukendt, ukendt)\n- ikke et punkt" };
  assert.equal(clock(125000), "02:05");
  assert.equal(transcriptText(m), "[00:00] Velkommen\n[01:01] Prisen er 375 kr. i timen");
  assert.deepEqual(actionItems(m.summary), ["Send tilbud (René, fredag)", "Bestil udstyr (ukendt, ukendt)"]);
  assert.equal(searchMeetings([m], "pris 375").length, 1);
  assert.equal(searchMeetings([m], "vicevært").length, 1);
  assert.equal(searchMeetings([m], "fodbold").length, 0);
  const md = toMarkdown(m);
  assert.match(md, /^# Byg ApS opstart/); assert.match(md, /## Udskrift/); assert.match(md, /\*\*Pris\?\*\*/);
});
