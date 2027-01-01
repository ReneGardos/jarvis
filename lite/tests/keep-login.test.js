import test from "node:test";
import assert from "node:assert/strict";
const mem = new Map();
globalThis.localStorage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
const acc = await import("../account.js");
const K = "jarvis_backend_token", H = 3600, now = Math.floor(Date.now() / 1000);
const tok = (iat, exp, sid = "s") => "h." + Buffer.from(JSON.stringify({ iat, exp, sid })).toString("base64url") + ".x";
const svar = (status, data) => async () => new Response(JSON.stringify(data), { status });

test("login fornys højst én gang i døgnet, og straks når der er kort tid igen", () => {
  assert.equal(acc.renewDue(tok(now - H, now + 90 * 24 * H)), false);
  assert.equal(acc.renewDue(tok(now - 25 * H, now + 89 * 24 * H)), true);
  assert.equal(acc.renewDue(tok(now - H, now + 11 * H)), true, "de gamle 12-timers logins");
  assert.equal(acc.renewDue(tok(now - 13 * H, now - H)), false, "udløbet kan ikke fornys");
  assert.equal(acc.renewDue("vrøvl"), false); assert.equal(acc.renewDue(null), false);
});
test("nyt token gemmes; offline og ældre server lader det gamle blive", async () => {
  const old = tok(now - H, now + 11 * H), ny = tok(now, now + 90 * 24 * H, "ny");
  mem.set(K, old);
  assert.equal(await acc.keepLogin({ fetchImpl: async () => { throw new Error("offline"); } }), false); assert.equal(mem.get(K), old);
  assert.equal(await acc.keepLogin({ fetchImpl: svar(404, { detail: "Not Found" }) }), false); assert.equal(mem.get(K), old);
  assert.equal(await acc.keepLogin({ fetchImpl: svar(200, { renewed: false }) }), false); assert.equal(mem.get(K), old);
  assert.equal(await acc.keepLogin({ fetchImpl: svar(200, { access_token: ny }) }), true); assert.equal(mem.get(K), ny);
});
test("logger man ud imens, bliver man ude; et gammelt 401 logger ikke et nyt login ud", async () => {
  const old = tok(now - H, now + 11 * H);
  mem.set(K, old);
  assert.equal(await acc.keepLogin({ fetchImpl: async () => { mem.delete(K); return new Response(JSON.stringify({ access_token: "nyt" })); } }), false);
  assert.equal(mem.get(K), undefined);
  mem.set(K, "nyt");
  await assert.rejects(acc.api("/x", { tok: old, fetchImpl: svar(401, {}) })); assert.equal(mem.get(K), "nyt");
  await assert.rejects(acc.api("/x", { fetchImpl: svar(401, {}) })); assert.equal(mem.get(K), undefined);
});
