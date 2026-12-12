import { test } from "node:test";
import assert from "node:assert/strict";
import { applyServerTurns, createTurn, newRid } from "../chat-turns.js";

function fakeApi({ fail = false, delay = 0 } = {}) {
  const calls = [];
  const api = async (path, opts = {}) => {
    calls.push({ path, method: opts.method || "GET", body: opts.body });
    if (delay) await new Promise((r) => setTimeout(r, delay));
    if (fail) throw new Error("offline");
    return { ok: true };
  };
  return { api, calls };
}

test("request-id er unikt og har serverens format", () => {
  const a = newRid(), b = newRid();
  assert.notEqual(a, b); assert.match(a, /^r-[A-Za-z0-9._:-]{8,62}$/);
});

test("start før mellemmeldinger før slut – i rækkefølge, samlet og uden at blokere", async () => {
  let t0 = 0;
  const { api, calls } = fakeApi({ delay: 5 });
  const turn = createTurn({ api, rid: "r-test-0001", convId: "c1", text: "Hej", clock: () => t0, progressMs: 4000 }).start();
  assert.equal(turn.progress("Hej"), true);                       // første mellemmelding går igennem
  t0 = 1000; assert.equal(turn.progress("Hej med"), false);       // for tidligt – samles
  t0 = 5000; assert.equal(turn.progress("Hej med dig"), true);
  await turn.finish({ content: "Hej med dig!", model: "groq:x" });
  assert.deepEqual(calls.map((c) => c.method), ["POST", "PATCH", "PATCH", "PATCH"]);
  assert.deepEqual(calls[0].body, { request_id: "r-test-0001", conv_id: "c1", text: "Hej", device: "" });
  assert.equal(calls[2].body.answer, "Hej med dig");
  assert.deepEqual(calls[3].body, { answer: "Hej med dig!", status: "done", model: "groq:x" });
  assert.equal(turn.progress("mere"), false);                     // efter slut sendes intet
});

test("fejl og stop meldes; serveren nede → chatten mærker intet (ingen undtagelse, ingen flere kald)", async () => {
  const { api, calls } = fakeApi();
  await createTurn({ api, rid: "r-test-0002", convId: "c1" }).start().finish({ content: "", error: { msg: "AI'en er travl" } });
  assert.equal(calls[1].body.status, "error"); assert.equal(calls[1].body.error, "AI'en er travl");
  const off = fakeApi({ fail: true });
  const t = createTurn({ api: off.api, rid: "r-test-0003", convId: "c1" }).start();
  t.progress("x"); await t.finish({ content: "y", stopped: true });
  assert.equal(off.calls.length, 1);                                  // første fejl stopper resten
  const none = createTurn({ api: off.api, enabled: false, convId: "c1" });
  none.start(); none.progress("x"); await none.finish({});
  assert.equal(off.calls.length, 1);
});

test("genoptag: et svar afbrudt på en anden enhed overtages og kan fortsættes – men kun når det er gammelt nok og længere", () => {
  const now = Date.parse("2026-12-12T17:30:00Z"), old = "2026-12-12T17:20:00Z", fresh = "2026-12-12T17:29:30Z";
  const convs = [{ id: "c1", messages: [
    { role: "user", content: "Lav en plan", rid: "r-aaaa-0001" }, { role: "assistant", content: "", error: { msg: "Svaret blev afbrudt" }, done: true },
    { role: "user", content: "Og så?", rid: "r-aaaa-0002" },
    { role: "user", content: "Tredje", rid: "r-aaaa-0003" }, { role: "assistant", content: "Langt lokalt svar her", done: true },
  ] }];
  const turns = [
    { request_id: "r-aaaa-0001", conv_id: "c1", status: "streaming", answer: "1. Mandag: tilbud", updated_at: old },
    { request_id: "r-aaaa-0002", conv_id: "c1", status: "error", answer: "Delvist svar", updated_at: old },
    { request_id: "r-aaaa-0003", conv_id: "c1", status: "streaming", answer: "Kort", updated_at: old },
    { request_id: "r-aaaa-0004", conv_id: "c1", status: "streaming", answer: "Findes ikke her", updated_at: old },
    { request_id: "r-aaaa-0001", conv_id: "c1", status: "streaming", answer: "1. Mandag: tilbud. 2. Tirsdag", updated_at: fresh },
    { request_id: "r-aaaa-0002", conv_id: "c1", status: "done", answer: "Færdigt", updated_at: old },
  ];
  assert.equal(applyServerTurns(convs, turns, { now }), 2);
  const m = convs[0].messages;
  assert.equal(m[1].content, "1. Mandag: tilbud"); assert.equal(m[1].interrupted, true); assert.equal(m[1].error, undefined);
  assert.equal(m[3].role, "assistant"); assert.equal(m[3].content, "Delvist svar"); assert.equal(m[3].finish, "length");   // svar indsat
  assert.equal(m[5].content, "Langt lokalt svar her");                                                                   // enheden har mere
  assert.equal(applyServerTurns(convs, turns, { now }), 0);                                                              // to gange = ingen ændring
});
