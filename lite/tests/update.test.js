import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { checkUpdate, decide, shellOf, versionOf } from "../update.js";

const SW = readFileSync(new URL("../sw.js", import.meta.url), "utf8");
const mem = (o = {}) => ({ getItem: (k) => o[k] ?? null, setItem: (k, v) => { o[k] = v; }, o });

test("selvopdatering læser version og filliste fra den rigtige sw.js", () => {
  assert.ok(versionOf(SW) > 200);
  const files = shellOf(SW);
  assert.ok(files.includes("app.js") && files.includes("dashboard.js") && files.includes("update.js") && files.includes("day.js"));
  assert.ok(!files.some((f) => f.endsWith(".png")));
});

test("beslutning: ny version → hent frisk; samme → intet; aldrig løkke", () => {
  assert.equal(decide(240, 244), "refresh");
  assert.equal(decide(244, 244), "none");
  assert.equal(decide(null, 244), "remember");
  assert.equal(decide(null, 244, { native: true }), "refresh");
  assert.equal(decide(240, 244, { triedFor: 244 }), "remember");
  assert.equal(decide(240, null), "none");
});

test("opdatering henter alle filer uden om mellemlageret og genindlæser én gang", async () => {
  const calls = []; let reloads = 0;
  const fetchFn = async (u, o) => { calls.push([u, o.cache]); return { ok: true, text: async () => 'const CACHE = "jarvis-lite-v244";\nconst SHELL = ["./", "app.js", "x.png"];' }; };
  const store = mem({ jarvis_shell_v: "240" }), session = mem();
  assert.equal(await checkUpdate({ fetchFn, store, session, reload: () => reloads++ }), "refresh");
  assert.deepEqual(calls.slice(1).map((c) => c[1]), ["reload", "reload"]);
  assert.equal(store.o.jarvis_shell_v, "244"); assert.equal(reloads, 1);
  assert.equal(await checkUpdate({ fetchFn, store, session, reload: () => reloads++ }), "none");
  assert.equal(reloads, 1);
});
