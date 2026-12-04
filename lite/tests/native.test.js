import { test } from "node:test";
import assert from "node:assert/strict";
import { isNative, reminderPayload, routeInbox } from "../native.js";

const NOW = Date.parse("2026-12-04T12:00:00Z");

test("uden for iOS-appen er broen slået fra", () => {
  assert.equal(isNative(), false);
});

test("reminderPayload: kun åbne opgaver med fremtidig frist, sorteret", () => {
  const out = reminderPayload([
    { id: 1, title: "Gammel", due: "2026-12-01T09:00:00Z", done: false },
    { id: 2, title: "Senere", due: "2026-12-10T09:00:00Z", done: false },
    { id: 3, title: "Færdig", due: "2026-12-05T09:00:00Z", done: true },
    { id: 4, title: "Snart", due: "2026-12-05T09:00:00Z", done: false },
    { id: 5, title: "Ingen frist", due: null, done: false },
  ], NOW);
  assert.deepEqual(out.map((t) => t.title), ["Snart", "Senere"]);
  assert.equal(out[0].id, "4");
  assert.equal(out[0].due, "2026-12-05T09:00:00.000Z");
});

test("reminderPayload: højst 60 (iOS tillader 64 ventende)", () => {
  const many = Array.from({ length: 80 }, (_, i) => ({ id: i, title: "T" + i, due: new Date(NOW + (i + 1) * 3600e3).toISOString() }));
  assert.equal(reminderPayload(many, NOW).length, 60);
  assert.deepEqual(reminderPayload(null, NOW), []);
});

test("routeInbox: Siri-spørgsmål og kommandoer går til chatten", () => {
  assert.deepEqual(routeInbox({ type: "ask", text: " Hvad skal jeg i dag? " }), { go: "chat", send: "Hvad skal jeg i dag?" });
  assert.deepEqual(routeInbox({ type: "command", text: "ny opgave ring til revisor" }), { go: "chat", send: "ny opgave ring til revisor" });
  assert.equal(routeInbox({ type: "ask", text: "  " }), null);
});

test("routeInbox: kun kendte sider kan åbnes", () => {
  assert.deepEqual(routeInbox({ type: "open", text: "meeting" }), { go: "meeting" });
  assert.deepEqual(routeInbox({ type: "open", text: "users" }), { go: "home" });
  assert.equal(routeInbox({ type: "eval", text: "x" }), null);
  assert.equal(routeInbox(null), null);
});
