import { test } from "node:test";
import assert from "node:assert/strict";

// localStorage-attrap til node, så account.js kan køres uden browser
const store = new Map();
globalThis.localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k), key: (i) => [...store.keys()][i], get length() { return store.size; } };
const acc = await import("../account.js");

const fakeFetch = (routes, calls = []) => async (url, init) => {
  calls.push({ url, method: init.method, body: init.body && JSON.parse(init.body), auth: init.headers.Authorization });
  const path = url.replace("https://x.test", "");
  const [status, data] = routes[`${init.method} ${path}`] || [404, { detail: "Findes ikke" }];
  return { ok: status < 400, status, json: async () => data };
};
const base = "https://x.test";

test("midlertidig adgangskode: 16 tegn i grupper, ingen forvekslelige tegn, opfylder serverens 12-tegns-krav", () => {
  for (let i = 0; i < 50; i++) {
    const pw = acc.tempPassword();
    assert.match(pw, /^[a-zA-Z2-9]{4}(-[a-zA-Z2-9]{4}){3}$/);
    assert.ok(!/[01oOlI]/.test(pw));
    assert.ok(pw.length >= 12);
  }
});

test("enheden bindes til den første konto – en anden konto kan ikke logge ind oven på dens data", async () => {
  store.clear();
  assert.equal(acc.deviceFreeFor(7), true);
  const calls = [];
  const fetchImpl = fakeFetch({
    "POST /api/auth/login": [200, { access_token: "t-rene", user: { id: 1, email: "rene@x.dk", role: "super_admin" } }],
  }, calls);
  await acc.login("rene@x.dk", "pw", { base, fetchImpl });
  assert.equal(acc.deviceAccount(), "1");
  assert.equal(acc.deviceFreeFor(1), true);
  assert.equal(acc.deviceFreeFor(2), false);
  acc.forget();                                   // log ud: bindingen består
  assert.equal(acc.deviceAccount(), "1");

  const calls2 = [];
  const other = fakeFetch({
    "POST /api/auth/login": [200, { access_token: "t-lise", user: { id: 2, email: "lise@x.dk", role: "user" } }],
    "POST /api/auth/logout": [200, { ok: true }],
  }, calls2);
  await assert.rejects(acc.login("lise@x.dk", "pw", { base, fetchImpl: other }), (e) => e.code === "device_owned" && e.user.id === 2);
  assert.equal(acc.token(), null);                // intet token gemt for den fremmede konto
  assert.ok(calls2.some((c) => c.url.endsWith("/api/auth/logout") && c.auth === "Bearer t-lise"));  // sessionen lukkes igen
});

test("samme konto kan altid logge ind igen på sin egen enhed", async () => {
  store.clear(); store.set("jarvis_device_account", "5");
  const fetchImpl = fakeFetch({ "POST /api/auth/login": [200, { access_token: "t5", user: { id: 5, email: "a@x.dk", role: "user" } }] });
  const u = await acc.login("a@x.dk", "pw", { base, fetchImpl });
  assert.equal(u.id, 5); assert.equal(acc.token(), "t5");
});

test("rydning af enheden fjerner login, binding og synk-data", async () => {
  store.clear();
  store.set("jarvis_device_account", "1"); store.set("jarvis_backend_token", "t"); store.set("jarvis_sync_meta", "{}"); store.set("andet", "x");
  globalThis.indexedDB = { deleteDatabase: () => { const r = {}; setTimeout(() => r.onsuccess?.(), 0); return r; } };
  await acc.wipeDevice();
  assert.deepEqual([...store.keys()], ["andet"]);
  assert.equal(acc.deviceFreeFor(2), true);
});

test("admin-kald rammer de rigtige ruter", async () => {
  const calls = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = fakeFetch({
    "POST /api/admin/users": [200, { id: 9 }], "PATCH /api/admin/users/9": [200, { id: 9 }],
    "POST /api/admin/users/9/reset-password": [200, { ok: true }], "DELETE /api/admin/users/9": [200, { ok: true }],
  }, calls);
  store.clear(); store.set("jarvis_backend_url", base); store.set("jarvis_backend_token", "t");
  try {
    await acc.admin.create({ email: "n@x.dk", password: "p".repeat(12), display_name: "N", role: "user", assistant_name: "Nova" });
    await acc.admin.update(9, { display_name: "Ny", role: "org_admin" });
    await acc.admin.resetPassword(9, "q".repeat(12));
    await acc.admin.remove(9);
  } finally { globalThis.fetch = realFetch; }
  assert.deepEqual(calls.map((c) => `${c.method} ${c.url.replace(base, "")}`),
    ["POST /api/admin/users", "PATCH /api/admin/users/9", "POST /api/admin/users/9/reset-password", "DELETE /api/admin/users/9"]);
  assert.equal(calls[0].body.assistant_name, "Nova");
  assert.deepEqual(calls[2].body, { new_password: "q".repeat(12) });
});

test("brugerens data samles læsbart: samtaler først, tomme samlinger skjult, serverens tabeller talt", () => {
  const s = acc.summarizeUserData({ account: { email: "m@x.dk" }, data: {
    sync_docs: [{ collection: "tasks", data: [{ id: 1, title: "Køb ind" }] }, { collection: "bills", data: [] },
      { collection: "conversations", data: [{ id: "c", title: "Lasagne", messages: [] }, null] }],
    tasks: [], memories: [{ id: 1 }, { id: 2 }] } });
  assert.deepEqual(s.sections.map((x) => [x.label, x.items.length]), [["Samtaler", 1], ["Opgaver", 1]]);
  assert.deepEqual(s.server, [{ table: "memories", count: 2 }]);
  assert.equal(s.account.email, "m@x.dk");
});

test("udlogning giver besked, så login-skærmen kan vises igen", () => {
  let fired = 0;
  const h = () => fired++;
  globalThis.addEventListener?.("jarvis:loggedout", h);
  acc.forget();
  globalThis.removeEventListener?.("jarvis:loggedout", h);
  assert.equal(fired, typeof globalThis.addEventListener === "function" ? 1 : 0);
});

test("invitationslink: bygges og læses fra adressen, ugyldige afvises", () => {
  const url = acc.inviteUrl("abc_DEF-1234567890123456", "https://x.dk/jarvis/");
  assert.equal(url, "https://x.dk/jarvis/#invite=abc_DEF-1234567890123456");
  assert.equal(acc.inviteFromHash("#invite=abc_DEF-1234567890123456"), "abc_DEF-1234567890123456");
  assert.equal(acc.inviteFromHash("#invite=kort"), null);
  assert.equal(acc.inviteFromHash("#invite=abc<script>1234567890123"), null);
  assert.equal(acc.inviteFromHash("#chat"), null);
});

test("invitation respekterer enhedens ejer ligesom login", async () => {
  store.clear(); store.set("jarvis_device_account", "1");
  const calls = [];
  const fetchImpl = fakeFetch({
    "POST /api/auth/invite/accept": [200, { access_token: "t9", user: { id: 9, email: "kim@x.dk", role: "user" } }],
    "POST /api/auth/logout": [200, { ok: true }],
  }, calls);
  await assert.rejects(acc.acceptInvite("tok", "Adgangskode-123", { base, fetchImpl }), (e) => e.code === "device_owned");
  assert.equal(acc.token(), null);
  store.clear();
  const u = await acc.acceptInvite("tok", "Adgangskode-123", { base, fetchImpl });
  assert.equal(u.id, 9); assert.equal(acc.token(), "t9"); assert.equal(acc.deviceAccount(), "9");
  assert.deepEqual(calls.find((c) => c.url.endsWith("/accept")).body, { token: "tok", new_password: "Adgangskode-123" });
});
