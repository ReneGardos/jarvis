import { test } from "node:test";
import assert from "node:assert/strict";
import { connectionRows, githubRow, macRow, mailRow } from "../connections.js";

test("forbindelser: mail, GitHub og Mac viser rigtig status og næste skridt", () => {
  assert.equal(mailRow({ connected: true, email: "r@x.dk" }).detail, "Forbundet · r@x.dk");
  assert.deepEqual(mailRow({ connected: false }).action, { kind: "go", page: "mail", label: "Forbind mail" });
  assert.equal(mailRow(null).state, "unknown");

  assert.equal(githubRow({ connected: false }, { owner: false }), null);            // kun ejeren
  assert.equal(githubRow({ connected: false, app: null }, { owner: true }).action.kind, "gh-connect");
  const inst = githubRow({ connected: false, app: "jarvis-x", installed: false, manage_url: "https://github.com/apps/jarvis-x/installations/new" }, { owner: true });
  assert.equal(inst.action.kind, "link"); assert.match(inst.action.url, /installations\/new/);
  const norepo = githubRow({ connected: true, installed: true, repos: ["a/b"], manage_url: "u" }, { owner: true });
  assert.equal(norepo.state, "warn"); assert.equal(norepo.action.label, "Giv adgang");
  const ok = githubRow({ connected: true, installed: true, account: "ReneGardos", repos: ["ReneGardos/jarvis"] }, { owner: true });
  assert.equal(ok.state, "ok"); assert.equal(ok.action.page, "dev");

  assert.equal(macRow([]).action.label, "Forbind Mac");
  assert.equal(macRow([{ status: "active", online: false, name: "MacBook" }]).detail, "MacBook er offline");
  assert.equal(macRow([{ status: "active", online: true, name: "MacBook" }]).state, "ok");
  assert.equal(macRow(null).state, "unknown");

  assert.deepEqual(connectionRows({ mail: { connected: false }, gh: {}, devices: [], owner: true }).map((r) => r.id), ["mail", "github", "mac"]);
  assert.deepEqual(connectionRows({ mail: { connected: false }, devices: [], owner: false }).map((r) => r.id), ["mail", "mac"]);
});
