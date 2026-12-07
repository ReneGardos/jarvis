import { test } from "node:test";
import assert from "node:assert/strict";

const store = new Map();
globalThis.localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
const { serverAccess, featureOf, FEATURES, identity, isOwner } = await import("../core.js");
const { strength } = await import("../login-gate.js");
const { needsWelcome } = await import("../onboarding.js");

test("adgang: ikke logget ind = lokale regler (undefined)", () => {
  assert.equal(serverAccess("agents", null), undefined);
});

test("adgang: ejer har alt, administrator alt undtagen ejerens sider, bruger det givne", () => {
  const owner = { role: "super_admin" }, adm = { role: "org_admin" };
  for (const t of ["dev", "users", "agents", "mail"]) assert.equal(serverAccess(t, owner), true);
  assert.equal(serverAccess("dev", adm), false); assert.equal(serverAccess("users", adm), true); assert.equal(serverAccess("agents", adm), true);
  const all = { role: "user", features: null }, some = { role: "user", features: ["firma", "byggeri"] };
  assert.equal(serverAccess("agents", all), true);
  assert.equal(serverAccess("users", all), false);             // brugere kan aldrig styre brugere
  assert.equal(serverAccess("dev", all), false);
  assert.equal(serverAccess("agents", some), false); assert.equal(serverAccess("company", some), false);
  assert.equal(serverAccess("firma", some), true); assert.equal(serverAccess("uvaerdi", some), true);
  assert.equal(serverAccess("mail", some), false);
  for (const t of ["chat", "voice", "tasks", "know", "more", "account", "home"]) assert.equal(serverAccess(t, some), true, t);
  assert.equal(serverAccess("chat", { role: "user", features: [] }), true);
});

test("hver funktion hører til præcis én del, og nøglerne matcher serverens", () => {
  assert.deepEqual(Object.keys(FEATURES).sort(), ["agents", "bolig", "byggeri", "computer", "firma", "mail", "web"]);
  const tools = Object.values(FEATURES).flatMap((f) => f.tools);
  assert.equal(new Set(tools).size, tools.length);
  assert.equal(featureOf("bills"), "firma"); assert.equal(featureOf("chat"), null);
});

test("en almindelig bruger logget ind er ikke ejer", () => {
  store.set("jarvis_backend_user", JSON.stringify({ role: "user" }));
  assert.equal(isOwner(), false);
  store.set("jarvis_backend_user", JSON.stringify({ role: "super_admin" }));
  assert.equal(isOwner(), true);
  store.delete("jarvis_backend_user");
});

test("assistenten præsenterer sig med sit eget navn og for den rigtige person", () => {
  assert.equal(identity({ settings: { profile: { navn: "René Rasmus Nielsen" } } }), "Du er Jarvis, René Rasmus Nielsens personlige AI.");
  assert.equal(identity({ settings: { assistantName: "Nova", profile: { navn: "Lise" } } }), "Du er Nova, Lises personlige AI.");
  assert.equal(identity({ settings: { assistantName: "Atlas", profile: { navn: "Lars" } } }), "Du er Atlas, Lars' personlige AI.");
  assert.equal(identity({ settings: { profile: {} } }), "Du er Jarvis, brugerens personlige AI.");
});

test("adgangskodens styrke", () => {
  assert.equal(strength("kort"), 0);
  assert.equal(strength("abcdefghijkl"), 1);
  assert.equal(strength("abcdefghijklmn"), 2);
  assert.equal(strength("Abcdefgh-1234567"), 3);
});

test("velkomst: kun nye brugere, aldrig ejeren", () => {
  assert.equal(needsWelcome({ id: 7, role: "user", preferences: {} }), true);
  assert.equal(needsWelcome({ id: 7, role: "user", preferences: { onboarded: true } }), false);
  assert.equal(needsWelcome({ role: "super_admin", preferences: {} }), false);
  assert.equal(needsWelcome(null), false);
  assert.equal(needsWelcome({}), false);            // tomt svar fra serveren
  assert.equal(needsWelcome({ id: 7 }), false);
});
