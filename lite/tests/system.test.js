// System-siden. Kør: node --test tests/system.test.js
import { test } from "node:test";
import assert from "node:assert/strict";
import { overall, rows } from "../system.js";

const P = (o = {}) => ({ id: "groq", enabled: true, pausedSeconds: 0, cooling: [], tiers: { reasoning: ["a", "b"] }, ...o });
const SYS = { heartbeat: { tone: "ok", text: "Kørte for 4 min. siden" }, jobs: { tone: "ok", text: "1 arbejder · 0 i kø", waiting: 0 },
  devices: { tone: "idle", text: "Ingen computere forbundet" } };
const by = (list) => Object.fromEntries(list.map((x) => [x.id, x]));

test("alt virker", () => {
  const r = rows({ online: true, appVersion: 215, loggedIn: true, backend: { ok: true, version: "3.0.0-dev", database: true }, system: SYS,
    gateway: { ok: true, state: { providers: [P(), P({ id: "gemini" })] } } });
  const b = by(r);
  assert.deepEqual(r.map((x) => x.id), ["app", "server", "db", "heartbeat", "jobs", "devices", "ai"]);
  assert.equal(b.app.text, "Version v215"); assert.equal(b.ai.text, "2 af 2 udbydere klar"); assert.equal(b.ai.tone, "ok");
  assert.deepEqual(overall(r), { tone: "ok", text: "Alt virker" });
});

test("ikke logget ind, offline og en udbyder: ærlige advarsler", () => {
  const r = by(rows({ online: false, loggedIn: false, gateway: { ok: true, state: { providers: [P()] } } }));
  assert.equal(r.server.tone, "idle"); assert.equal(r.app.tone, "warn"); assert.match(r.app.hint, /sendes, når der er forbindelse/);
  assert.equal(r.ai.tone, "warn"); assert.match(r.ai.hint, /Gemini- eller Mistral-nøgle/);
});

test("server nede, hjerteslag stoppet, ingen AI og egen server nede", () => {
  const list = rows({ online: true, loggedIn: true, backend: { error: "offline" }, system: { error: "offline" },
    gateway: { ok: false, reason: "offline" }, own: { ok: false, error: "Adressen svarer ikke" } });
  const r = by(list);
  assert.equal(r.server.tone, "bad"); assert.equal(r.ai.tone, "bad"); assert.equal(r.own.text, "Adressen svarer ikke");
  assert.equal(r.jobs, undefined);                                    // ingen dobbelt fejl, når serveren selv er nede
  assert.equal(overall(list).tone, "bad");
  const hb = by(rows({ loggedIn: true, backend: { ok: true, database: true }, system: { ...SYS, heartbeat: { tone: "bad", text: "Sidste hjerteslag for 95 min. siden" } },
    gateway: { ok: true, state: { providers: [P(), P()] } } }));
  assert.equal(hb.heartbeat.tone, "bad"); assert.match(hb.heartbeat.hint, /hvert 15\. minut/);
});

test("ældre servere og tom udbyderliste", () => {
  const r = by(rows({ loggedIn: true, backend: { ok: true, database: true }, system: { error: "old" }, gateway: { ok: false, reason: "old" } }));
  assert.equal(r.jobs.tone, "idle"); assert.equal(r.ai.tone, "ok");
  assert.equal(by(rows({ gateway: { ok: true, state: { providers: [P({ enabled: false })] } } })).ai.text, "Ingen AI-udbyder er sat op");
  assert.equal(overall(rows({ loggedIn: true })).tone, "wait");
});

test("alle modeller hviler → advarsel", () => {
  const r = by(rows({ gateway: { ok: true, state: { providers: [P({ cooling: [{ model: "a" }, { model: "b" }] }), P({ pausedSeconds: 30 })] } } }));
  assert.equal(r.ai.tone, "warn"); assert.equal(r.ai.text, "0 af 2 udbydere klar");
});

test("serverbrowseren vises på System-siden, når serveren melder den", async () => {
  const r = rows({ online: true, appVersion: 215, loggedIn: true, backend: { ok: true, version: "1", database: true },
    system: { ...SYS, browser: { tone: "warn", text: "Kunne ikke starte: GLIBC" } }, gateway: { ok: true, state: { providers: [P()] } } });
  const b = r.find((x) => x.id === "browser");
  assert.ok(b && b.tone === "warn" && /skycomputeren/.test(b.hint || b.help || JSON.stringify(b)));
});

