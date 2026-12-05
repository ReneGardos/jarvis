import { test } from "node:test";
import assert from "node:assert/strict";
import { CONTROL_HELP, appResult, describe, isAuto, parseControl, runControl } from "../chat-actions.js";
import { deployLabel } from "../apps-ui.js";
import { apps } from "../account.js";

const answer = (o) => "```json\n" + JSON.stringify(o) + "\n```";

test("apps: chatten kan bygge og rette apps – kun med tryk", () => {
  const a = parseControl(answer({ tool: "app_create", name: "Booking", description: "Book vinduespudsning" }) + answer({ tool: "app_change", repo: "rene/booking", instruction: "guld knapper" }));
  assert.deepEqual(a.map((x) => x.tool), ["app_create", "app_change"]);
  assert.equal(isAuto(a[0]), false);
  assert.equal(isAuto(a[1]), false);
  assert.equal(isAuto({ tool: "app_list" }), true);
  assert.match(describe(a[1]), /rene\/booking: guld knapper/);
  assert.ok(CONTROL_HELP.includes("app_create") && CONTROL_HELP.includes("app_change"));
});

test("apps: handlinger kalder serveren og giver links tilbage", async () => {
  const calls = [];
  const api = { apps: {
    create: async (n, d) => { calls.push(["create", n, d]); return { repo: "rene/booking", url: "https://github.com/rene/booking", live: "https://rene.github.io/booking/", files: ["index.html", "app.js"], summary: "Booking-app", commit: { url: "https://github.com/c" } }; },
    change: async (r, i) => { calls.push(["change", r, i]); return { repo: r, changed: ["index.html"], deleted: [], summary: "Guld knapper", commit: { url: "u" } }; },
    list: async () => ({ apps: [{ repo: "rene/booking", homepage: "https://x" }] }) } };
  const deps = { isConnected: () => true, api };
  const c = await runControl({ tool: "app_create", name: "Booking", description: "Book vinduespudsning" }, deps);
  assert.equal(c.ok, true);
  assert.equal(c.openApp, "rene/booking");
  assert.match(c.text, /2 filer i rene\/booking/);
  assert.match(c.html, /Åbn appen/);
  const ch = await runControl({ tool: "app_change", repo: "rene/booking", instruction: "guld" }, deps);
  assert.match(ch.text, /1 fil\(er\) ændret/);
  assert.equal((await runControl({ tool: "app_change", repo: "rene/booking" }, deps)).ok, false);
  assert.match((await runControl({ tool: "app_list" }, deps)).text, /rene\/booking – https:\/\/x/);
  assert.equal((await runControl({ tool: "app_create", name: "x", description: "y" }, { isConnected: () => false, api })).ok, false);
  assert.equal(calls.length, 2);
});

test("apps: tekster og status", () => {
  assert.equal(appResult({ changed: [], commit: null, summary: "" }), "Ingen ændringer var nødvendige");
  assert.deepEqual(deployLabel(null), ["Ikke udgivet", ""]);
  assert.deepEqual(deployLabel({ state: "READY" }), ["Live", "ok"]);
  assert.deepEqual(deployLabel({ state: "building" }), ["Bygger…", "warn"]);
  assert.equal(typeof apps.change, "function");
});
