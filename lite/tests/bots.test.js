import { test } from "node:test";
import assert from "node:assert/strict";
import * as B from "../bots.js";

test("rolle ud fra navnet", () => {
  assert.equal(B.inferRole("Mail-bot").base_agent, "secretary");
  assert.equal(B.inferRole("Salg").title, "Sælger");
  assert.equal(B.inferRole("Research bot").base_agent, "research");
  assert.equal(B.inferRole("Billed-bot").base_agent, "vision");
  const x = B.inferRole("Ole");
  assert.equal(x.base_agent, "assistant"); assert.equal(x.matched, false);
  const p = B.newBotPayload("  Bogholder  ", "Skriv altid kort");
  assert.equal(p.name, "Bogholder"); assert.equal(p.base_agent, "bookkeeping"); assert.match(p.instructions, /- Skriv altid kort$/);
  assert.throws(() => B.newBotPayload("x"), /navn/);
  for (const [n, w] of B.TEMPLATES) assert.ok(B.inferRole(w).matched, n);
});

test("lær den noget: regler samles, ingen dubletter, loft", () => {
  let i = B.teach("Du er Mail-bot.", "Svar altid på dansk");
  i = B.teach(i, "Brug fornavn");
  i = B.teach(i, "svar altid på dansk");
  assert.deepEqual(B.lessons(i), ["Brug fornavn", "svar altid på dansk"]);
  assert.ok(i.startsWith("Du er Mail-bot."));
  assert.throws(() => B.teach("", "x"));
  let big = "Grund";
  for (let n = 0; n < 200; n++) big = B.teach(big, `Regel nummer ${n} ${"x".repeat(60)}`);
  assert.ok(big.length <= 6000 && B.lessons(big).at(-1).startsWith("Regel nummer 199"));
});

test("avatar er stabil pr. navn", () => {
  assert.deepEqual(B.avatarOf("Salg"), B.avatarOf("Salg"));
  assert.notDeepEqual(B.avatarOf("Salg"), B.avatarOf("Mail-bot"));
  const a = B.avatarOf("æøå"); assert.ok(a.hue >= 0 && a.hue < 360 && a.shape < 4 && a.eyes < 3);
});

test("status og seneste linje", () => {
  const now = 1e12;
  assert.equal(B.statusOf({}), "idle");
  assert.equal(B.statusOf({ job: { status: "queued" } }), "thinking");
  assert.equal(B.statusOf({ job: { status: "running", steps: 2 } }), "working");
  assert.equal(B.statusOf({ job: { status: "waiting_approval" } }), "waiting");
  assert.equal(B.statusOf({ turn: { terminal: true, status: "failed", at: now } , now }), "blocked");
  assert.equal(B.statusOf({ turn: { terminal: true, status: "succeeded", at: now - 60000 }, now }), "done");
  assert.equal(B.statusOf({ turn: { terminal: true, status: "succeeded", at: now - 3600000 }, now }), "idle");
  assert.equal(B.previewOf({ job: { goal: "Find kunder", tool: "web_search" }, status: "working" }), "Find kunder · web_search");
  assert.equal(B.previewOf({ turn: { result: "**8 udkast** lavet\ni CRM" } }), "8 udkast lavet i CRM");
  assert.equal(B.previewOf({ desc: "Kan det hele" }), "Kan det hele");
  assert.equal(B.ago(now - 5 * 60000, now), "5 min"); assert.equal(B.ago(0), "");
});

test("listen: status fra live, sortering og sektioner", () => {
  const now = 1e12;
  const bots = B.allBots([{ id: 3, name: "Salg", role: "Salgschef", base_agent: "sales", department: "salg", state: "idle" }, { id: 4, name: "Mail-bot", base_agent: "secretary" }],
    [{ id: "g1", name: "Ledelsen", members: ["assistant", "c3"] }]);
  assert.equal(bots.length, 7);
  const threads = [{ scope: "bot:research", at: now - 1000, turns: [{ role: "user", text: "x" }, { role: "agent", terminal: true, status: "succeeded", result: "Rapport klar", at: now - 1000 }] }];
  const rows = B.rosterRows(bots, { threads, now, live: { active: [{ id: 9, custom_agent_id: 3, status: "waiting_approval", goal: "Send tilbud" }] } });
  assert.equal(rows[0].name, "Jarvis");                                  // stabschefen står øverst, når den er ledig
  assert.equal(rows[1].name, "Salg"); assert.equal(rows[1].status, "waiting"); assert.equal(rows[1].preview, "Venter på dit ja");
  const r = rows.find((x) => x.key === "research"); assert.equal(r.status, "done"); assert.equal(r.preview, "Rapport klar"); assert.equal(r.time, "nu");
  const sec = B.sections(rows);
  assert.deepEqual(sec.map(([n, l]) => [n, l.length]), [["Dine agenter", 5], ["Grupper", 1], ["Firmaet", 1]]);
});

test("grupper og samtale-rum", () => {
  assert.throws(() => B.makeGroup("A", ["assistant", "c3"]), /navn/);
  assert.throws(() => B.makeGroup("Team", ["assistant"]), /mindst to/);
  assert.throws(() => B.makeGroup("Team", ["c1", "c2", "c3", "c4", "c5", "c6", "c7"]), /Højst 6/);
  const g = B.makeGroup("Team", ["assistant", "c3", "c3", "g9"], 1000);
  assert.deepEqual(g.members, ["assistant", "c3"]);
  const bots = B.allBots([{ id: 3, name: "Direktør", base_agent: "executive", department: "direktor" }], [g]);
  const sc = B.botScope(bots.find((b) => b.kind === "group"), bots);
  assert.equal(sc.defaultPick, "c3"); assert.match(sc.context, /team_ask/); assert.match(sc.context, /Jarvis \(Stabschef\), Direktør/);
  const one = B.botScope(bots.find((b) => b.key === "research"), bots);
  assert.equal(one.key, "bot:research"); assert.deepEqual(one.picks.map((p) => p[0]), ["research"]); assert.ok(one.starters.length);
});

test("rutine ud fra en sætning + rutiner pr. bot", () => {
  assert.deepEqual(B.routineFrom("Giv mig et overblik hver morgen"), { freq: "daily", time: "07:00", weekday: 1 });
  assert.deepEqual(B.routineFrom("Send status hver mandag kl. 8.30"), { freq: "weekly", time: "08:30", weekday: 1 });
  assert.deepEqual(B.routineFrom("tjek indbakken på hverdage kl 16"), { freq: "weekdays", time: "16:00", weekday: 1 });
  assert.equal(B.routineFrom("hvad er klokken?"), null);
  const items = [{ id: 1, kind: "agent_job", config: { custom_agent_id: 3 } }, { id: 2, kind: "agent_job", config: { agent: "research" } }, { id: 3, kind: "agent_job", config: {} }, { id: 4, kind: "watch", config: {} }];
  assert.deepEqual(B.routinesFor({ kind: "custom", id: 3 }, items).map((x) => x.id), [1]);
  assert.deepEqual(B.routinesFor({ kind: "builtin", agent: "assistant" }, items).map((x) => x.id), [3]);
  assert.deepEqual(B.routinesFor({ kind: "group" }, items), []);
});
