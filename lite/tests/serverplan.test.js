// Planer på serveren – appens rene del (serverplan.js). Kør: node --test tests/serverplan.test.js
import { test } from "node:test";
import assert from "node:assert/strict";
import { answerOnce, answerText, badge, needsDevice, nextWait, planWhere, progress, snapshot } from "../serverplan.js";

const JOB = (o = {}) => ({ id: 41, agent: "plan", status: "waiting_steps", terminal: false, result: "", error: "", review: { plan_goal: "Priser og tilbud" },
  steps: [{ id: "s1", agent: "research", task: "Find priser\nmed detaljer", status: "done", result: "x".repeat(5000), job_id: 50 },
    { id: "s2", agent: "business", task: "Lav tilbud", status: "running", job_id: 51 }], ...o });

test("kortets data er småt: ingen resultater, kun første linje af opgaven", () => {
  const s = snapshot(JOB());
  assert.deepEqual(s, { status: "waiting_steps", terminal: false, goal: "Priser og tilbud", partial: false, error: "",
    steps: [{ id: "s1", agent: "research", task: "Find priser", status: "done" }, { id: "s2", agent: "business", task: "Lav tilbud", status: "running" }] });
  assert.ok(JSON.stringify(s).length < 400);
  assert.equal(snapshot(null), null);
  assert.equal(snapshot(JOB({ status: "failed", terminal: true, error: "Ingen af planens trin lykkedes" })).error, "Ingen af planens trin lykkedes");
});

test("overskrift og fremdrift", () => {
  assert.deepEqual(badge(snapshot(JOB())), ["Kører", "acc"]);
  assert.deepEqual(badge(snapshot(JOB({ steps: [{ id: "s1", agent: "research", task: "x", status: "waiting" }] }))), ["Venter på dig", "warn"]);
  assert.deepEqual(badge(snapshot(JOB({ status: "succeeded", terminal: true, review: { ok: false } }))), ["Delvist færdig", "warn"]);
  assert.deepEqual(badge(snapshot(JOB({ status: "succeeded", terminal: true, review: { ok: true } }))), ["Færdig", "ok"]);
  assert.deepEqual(badge(null), ["Starter", "acc"]);
  assert.equal(progress(snapshot(JOB())), "1 af 2 trin færdige");
  assert.equal(progress(snapshot(JOB({ steps: [] }))), "");
});

test("svaret lægges i samtalen præcis én gang og siger ærligt, hvordan det gik", () => {
  const conv = { messages: [] };
  assert.equal(answerOnce(conv, 41, JOB()), false);                                   // ikke færdig endnu
  const done = JOB({ status: "succeeded", terminal: true, result: "Tilbud: 395 kr." });
  assert.equal(answerOnce(conv, 41, done, 5), true);
  assert.equal(answerOnce(conv, 41, done, 6), false);
  assert.deepEqual(conv.messages, [{ role: "assistant", content: "Tilbud: 395 kr.", ts: 5, done: true, agent: "manager", planAnswer: 41 }]);
  assert.equal(answerText(JOB({ status: "cancelled", terminal: true })), "Planen blev stoppet.");
  assert.match(answerText(JOB({ status: "cancelled", terminal: true, result: "Priser fundet" })), /nåede at blive gjort:\n\nPriser fundet/);
  assert.equal(answerText(JOB({ status: "failed", terminal: true, error: "Ingen af planens trin lykkedes" })), "Planen kunne ikke gennemføres: Ingen af planens trin lykkedes");
  assert.match(answerText(JOB({ status: "failed", terminal: true, error: "x", result: "Delsvar" })), /^Delsvar\n\n_Planen kunne ikke gennemføres helt: x_$/);
});

test("skub igen med det samme, når serveren kørte et trin; ellers vent; længere ved fejl", () => {
  assert.equal(nextWait({ ran: 51 }), 0);
  assert.equal(nextWait({ ran: null }), 4000);
  assert.equal(nextWait({ failures: 1 }), 6000);
  assert.equal(nextWait({ failures: 9 }), 60_000);
});

test("serveren eller appen: CAD, kode og billeder kræver appen; uden login altid appen", () => {
  assert.equal(planWhere(["research", "business"], true), "server");
  assert.equal(planWhere(["research", "cad"], true), "device");
  assert.equal(planWhere(["developer"], true), "device");
  assert.equal(planWhere(["image", "business"], true), "device");
  assert.equal(planWhere(["research", "business"], false), "device");
  assert.equal(planWhere([], true), "server");
});

test("at oprette eller ændre kunder, fakturaer, medarbejdere og vagter kræver appens egne data", () => {
  for (const t of ["Undersøg konkurrenterne og opret derefter kunden Viborg Tandklinik", "Find priserne og lav en fakturakladde til Hansen",
    "Tjek markedet og tilføj en ny medarbejder", "Ændr vagten på fredag og skriv et notat", "Lav derefter en faktura til kunden"])
    assert.equal(planWhere(["research", "business"], true, t), "device", t);
  for (const t of ["Undersøg konkurrenternes priser og skriv derefter et prisnotat til kunden Viborg Tandklinik",
    "Find tre leverandører og lav en sammenligning af deres priser"])
    assert.equal(planWhere(["research", "business"], true, t), "server", t);
  assert.equal(needsDevice(""), false);
});

test("planen på pause", () => {
  assert.deepEqual(badge(snapshot(JOB({ status: "paused" }))), ["Sat på pause", ""]);
});
