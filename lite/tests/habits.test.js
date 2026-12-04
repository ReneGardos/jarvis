import { test } from "node:test";
import assert from "node:assert/strict";
import { analyze, insights, MAX_EVENTS, norm, record } from "../patterns.js";
import { buildReplyPrompt, mailLink, parseReplies, rememberExample, smsLink } from "../reply.js";
import { cronFrom, describeCron, parseCron } from "../cron.js";
import { routeInbox } from "../native.js";

// Lokal tid: mandag 30. nov. 2026 kl. 12
const NOW = new Date(2026, 10, 30, 12, 0).getTime();
const at = (daysAgo, h, m = 0) => { const d = new Date(NOW - daysAgo * 86400000); d.setHours(h, m, 0, 0); return d.getTime(); };

test("record: gemmer, afkorter og smider de ældste ud", () => {
  const log = [];
  record(log, "view", "tasks", 1);
  record(log, "ask", "x".repeat(500), 2);
  record(log, "view", "", 3);
  assert.equal(log.length, 2);
  assert.equal(log[1].v.length, 160);
  for (let i = 0; i < MAX_EVENTS + 10; i++) record(log, "view", "home", i);
  assert.equal(log.length, MAX_EVENTS);
});

test("vane: opgaver tjekket kl. 7 på hverdage → forslag om overblik 6:55 på hverdage", () => {
  const ev = [3, 4, 5, 6, 7].map((d) => ({ t: at(d, 7, 0), k: "view", v: "tasks" }));   // fre, tor, ons, tir, man
  const s = analyze(ev, [], { now: NOW });
  const brief = s.find((x) => x.id.startsWith("brief:"));
  assert.ok(brief, JSON.stringify(s));
  assert.equal(brief.automation.kind, "daily_report");
  assert.equal(brief.automation.cron, "55 6 * * 1-5");
  assert.match(brief.text, /kl\. 6:55/);
});

test("vane: for få dage giver intet forslag, og afviste forslag kommer ikke igen", () => {
  const few = [1, 2].map((d) => ({ t: at(d, 7), k: "view", v: "tasks" }));
  assert.equal(analyze(few, [], { now: NOW }).length, 0);
  const ev = [0, 1, 2, 3, 4, 5, 6].map((d) => ({ t: at(d, 8), k: "view", v: "home" }));
  const s = analyze(ev, [], { now: NOW });
  assert.equal(s.length, 1);
  assert.equal(analyze(ev, [], { now: NOW, dismissed: [s[0].id] }).length, 0);
});

test("vane: samme spørgsmål flere dage → rutine der sender svaret", () => {
  const ev = [1, 2, 3].map((d) => ({ t: at(d, 7, 30), k: "ask", v: d === 2 ? "Hvad skal jeg i dag" : "hvad skal jeg i dag?" }));
  const s = analyze(ev, [], { now: NOW });
  const ask = s.find((x) => x.id.startsWith("ask:"));
  assert.ok(ask);
  assert.equal(ask.automation.kind, "agent_prompt");
  assert.equal(ask.automation.config.prompt.toLowerCase().startsWith("hvad skal jeg i dag"), true);
  assert.match(ask.automation.cron, /^25 7 \* \* /);
});

test("vane: samme opgave hver mandag i 3 uger → ugentlig påmindelse mandag kl. 8", () => {
  const tasks = [0, 7, 14].map((d, i) => ({ id: "t" + i, title: "Bestil materialer", createdAt: at(d, 9) }));
  const s = analyze([], tasks, { now: NOW });
  const t = s.find((x) => x.id.startsWith("task:"));
  assert.ok(t);
  assert.equal(t.automation.cron, "0 8 * * 1");
  assert.equal(t.automation.kind, "notify");
  assert.match(t.text, /mandag/);
});

test("insights: aktive dage, travleste time og mest brugte sider", () => {
  const ev = [{ t: at(1, 7), k: "view", v: "tasks" }, { t: at(1, 7), k: "view", v: "tasks" }, { t: at(2, 19), k: "view", v: "voice" }];
  const r = insights(ev, NOW);
  assert.equal(r.activeDays, 2);
  assert.equal(r.peakHour, 7);
  assert.deepEqual(r.top.map((x) => x.name), ["Opgaver", "Tale"]);
  assert.equal(insights([], NOW).peakHour, null);
  assert.equal(norm("Hvad skal JEG i dag??"), "hvad skal jeg i dag");
});

test("svar: prompten har tone, kanal, din stil og forbud mod opdigtede priser", () => {
  const [sys, user] = buildReplyPrompt({ message: "Kan I komme tirsdag?", from: "Lone", intent: "ja kl 10", tone: "professionel",
    channel: "mail", examples: ["Hej Lone, det passer fint 👍"], facts: ["Timepris 450 kr"] });
  assert.match(sys.content, /professionel/);
  assert.match(sys.content, /e-mail/);
  assert.match(sys.content, /Opfind aldrig priser/);
  assert.match(sys.content, /det passer fint/);
  assert.match(user.content, /fra Lone/);
  assert.match(user.content, /ja kl 10/);
});

test("svar: forslag læses fra JSON, nummereret liste eller ren tekst", () => {
  assert.deepEqual(parseReplies('Her: {"replies": ["Ja tak", "Det passer", "Fint"]}'), ["Ja tak", "Det passer", "Fint"]);
  assert.deepEqual(parseReplies("1. Ja tak\n2. Det passer fint\n3. Vi ses"), ["Ja tak", "Det passer fint", "Vi ses"]);
  assert.deepEqual(parseReplies('"Ja, det passer"'), ["Ja, det passer"]);
  assert.deepEqual(parseReplies(""), []);
});

test("svar: brugte svar huskes (højst 8, ingen dubletter) og links er kodet", () => {
  let ex = [];
  for (let i = 0; i < 10; i++) ex = rememberExample(ex, "svar " + i);
  ex = rememberExample(ex, "svar 9");
  assert.equal(ex.length, 8);
  assert.equal(ex.filter((x) => x === "svar 9").length, 1);
  assert.equal(smsLink("Ja & tak"), "sms:&body=Ja%20%26%20tak");
  assert.ok(mailLink("Hej").startsWith("mailto:?body="));
});

test("cron: frem og tilbage mellem dansk og cron", () => {
  assert.equal(cronFrom({ freq: "weekdays", time: "07:30" }), "30 7 * * 1-5");
  assert.equal(cronFrom({ freq: "weekly", time: "08:00", weekday: 1 }), "0 8 * * 1");
  assert.equal(cronFrom({ freq: "hourly", time: "00:15" }), "15 * * * *");
  assert.equal(cronFrom({ freq: "daily", time: "99:99" }), "59 23 * * *");
  assert.equal(describeCron("30 7 * * 1-5"), "Hverdage kl. 07:30");
  assert.equal(describeCron("0 8 * * 1"), "Hver mandag kl. 08:00");
  assert.equal(describeCron("15 * * * *"), "Hver time (minut 15)");
  assert.equal(describeCron("*/5 * * * *"), "*/5 * * * *");
  assert.deepEqual(parseCron("0 8 * * 1"), { freq: "weekly", time: "08:00", weekday: 1 });
});

test("iOS/Del-menu: en delt besked åbner svar-assistenten", () => {
  assert.deepEqual(routeInbox({ type: "reply", text: "Hej, er I ledige?" }), { go: "reply", reply: "Hej, er I ledige?" });
  assert.deepEqual(routeInbox({ type: "open", text: "routines" }), { go: "routines" });
});
