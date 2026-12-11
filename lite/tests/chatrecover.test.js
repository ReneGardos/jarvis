// Chat-genopretning efter genindlæsning. Kør: node --test tests/chatrecover.test.js
import { test } from "node:test";
import assert from "node:assert/strict";
import { clearInflight, INFLIGHT_KEY, INTERRUPTED_MSG, isUnfinished, markInflight, readInflight, recoverInterrupted, STALE_MS, throttle } from "../chat-recover.js";

const mem = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; };
const NOW = 1_800_000_000_000;
const conv = (id, ...messages) => ({ id, messages });
const U = (content, ts = NOW) => ({ role: "user", content, ts });
const B = (o = {}) => ({ role: "assistant", content: "", ts: NOW, sources: [], status: "", ...o });

test("mærket for igangværende svar gemmes, læses og ryddes – og tåler manglende lager", () => {
  const s = mem();
  assert.equal(readInflight(s), null);
  markInflight("c1", s, NOW);
  assert.deepEqual(readInflight(s), { convId: "c1", ts: NOW });
  clearInflight(s);
  assert.equal(readInflight(s), null);
  s.setItem(INFLIGHT_KEY, "{ødelagt");
  assert.equal(readInflight(s), null);
  assert.doesNotThrow(() => { markInflight("x", null); clearInflight(null); readInflight(null); });
});

test("uafsluttet = assistent-svar uden afslutning, der er tomt eller har et mellemresultat", () => {
  assert.equal(isUnfinished(B()), true);
  assert.equal(isUnfinished(B({ content: "Halvt", partial: true })), true);
  assert.equal(isUnfinished(B({ content: "Færdigt svar fra en ældre version" })), false);   // gamle svar uden 'done' røres ikke
  assert.equal(isUnfinished(B({ done: true })), false);
  assert.equal(isUnfinished(B({ error: { msg: "x" } })), false);
  assert.equal(isUnfinished(B({ stopped: true })), false);
  assert.equal(isUnfinished(B({ card: { kind: "case" } })), false);                         // kort genoptager sig selv
  assert.equal(isUnfinished(U("hej")), false);
});

test("genindlæst midt i et svar, før noget kom frem → fejlkort med Prøv igen; brugerens besked er urørt", () => {
  const c = conv("c1", U("Lav et tilbud"), B());
  const n = recoverInterrupted([c], { inflight: { convId: "c1", ts: NOW }, now: NOW + 3000 });
  assert.equal(n, 1);
  assert.equal(c.messages[0].content, "Lav et tilbud");
  assert.deepEqual(c.messages[1].error, { msg: INTERRUPTED_MSG, code: "interrupted" });
  assert.equal(c.messages[1].done, true);
  assert.equal("status" in c.messages[1], false);
});

test("genindlæst midt i et svar med gemt mellemresultat → teksten beholdes og kan fortsættes", () => {
  const c = conv("c1", U("Skriv en plan"), B({ content: "Trin 1: mål op.\nTrin 2:", partial: true }));
  recoverInterrupted([c], { inflight: { convId: "c1", ts: NOW }, now: NOW + 3000 });
  const m = c.messages[1];
  assert.equal(m.content, "Trin 1: mål op.\nTrin 2:");
  assert.equal(m.interrupted, true); assert.equal(m.finish, "length"); assert.equal(m.done, true);
  assert.equal(m.error, undefined); assert.equal("partial" in m, false);
});

test("et friskt uafsluttet svar i en ANDEN samtale røres ikke (en anden enhed kan være ved at skrive)", () => {
  const other = conv("c2", U("hej"), B({ ts: NOW }));
  assert.equal(recoverInterrupted([other], { inflight: { convId: "c1", ts: NOW }, now: NOW + 60_000 }), 0);
  assert.equal(other.messages[1].done, undefined);
  assert.equal(recoverInterrupted([other], { inflight: null, now: NOW + 60_000 }), 0);
  // … men når det er gammelt, er det afbrudt uanset hvem der skrev
  assert.equal(recoverInterrupted([other], { inflight: null, now: NOW + STALE_MS + 1 }), 1);
  assert.equal(other.messages[1].error.code, "interrupted");
});

test("kører flere gange uden at ændre mere (ingen dobbelte rettelser), og tåler tomme data", () => {
  const c = conv("c1", U("a"), B(), U("b"), B({ content: "ok", done: true }));
  const opts = { inflight: { convId: "c1", ts: NOW }, now: NOW + 1 };
  assert.equal(recoverInterrupted([c], opts), 1);
  const snap = JSON.stringify(c);
  assert.equal(recoverInterrupted([c], opts), 0);
  assert.equal(JSON.stringify(c), snap);
  assert.equal(recoverInterrupted(undefined), 0);
  assert.equal(recoverInterrupted([{ id: "x" }, { id: "y", messages: [null] }]), 0);
});

test("mellemresultater gemmes højst én gang pr. interval", () => {
  let t = 0, n = 0; const save = throttle(() => n++, 2000, () => t);
  assert.equal(save(), true);
  t = 500; assert.equal(save(), false);
  t = 1999; save();
  t = 2000; assert.equal(save(), true);
  assert.equal(n, 2);
});

test("svaret, der streames lige nu, røres aldrig – heller ikke hvis mærket peger på samtalen", () => {
  const live = B();
  const c = conv("c1", U("gammel"), B({ ts: NOW - STALE_MS - 5 }), U("ny"), live);
  assert.equal(recoverInterrupted([c], { inflight: { convId: "c1", ts: NOW }, now: NOW, skip: live }), 1);
  assert.equal(live.done, undefined); assert.equal(live.error, undefined);
  assert.equal(c.messages[1].error.code, "interrupted");
});
