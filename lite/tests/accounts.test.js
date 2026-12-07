import test from "node:test";
import assert from "node:assert/strict";
import { accountReturn, accountsLine, addButtons, groupAccounts } from "../accounts.js";

const conns = [
  { id: "gmail-1", kind: "gmail", account: "rene@gmail.com", status: "ok", tools: 30 },
  { id: "gcal-1", kind: "gcal", account: "rene@gmail.com", status: "ok" },
  { id: "gmail-2", kind: "gmail", account: "firma@success.dk", status: "error", error: "Log ind igen" },
  { id: "github-1", kind: "github", account: "ReneGardos", status: "ok" },
  { id: "bank-1", kind: "bank", name: "Bank – Nordea", detail: "3 konti", status: "ok" },
  { id: "custom-1", kind: "custom", name: "Notion", tools: 12, status: "ok" },
];
test("flere konti af samme slags samles pr. konto", () => {
  const g = groupAccounts(conns);
  assert.deepEqual(g.map((x) => x.title), ["firma@success.dk", "rene@gmail.com", "GitHub – ReneGardos", "Bank – Nordea", "Notion"]);
  const rene = g.find((x) => x.title === "rene@gmail.com");
  assert.deepEqual(rene.services, ["Gmail", "Kalender"]); assert.deepEqual(rene.ids, ["gmail-1", "gcal-1"]);
  assert.equal(g[0].status, "error"); assert.equal(g[0].error, "Log ind igen");
  assert.deepEqual(groupAccounts([]), []);
});
test("knapperne viser, om ejeren skal slå tjenesten til", () => {
  const cat = [{ kind: "google", ready: false }, { kind: "github", ready: true }, { kind: "bank", ready: false }];
  const own = addButtons(cat, { owner: true }), usr = addButtons(cat, { owner: false });
  assert.deepEqual(own.map((b) => [b.kind, b.ready, b.setup]), [["google", false, "google"], ["imap", true, ""], ["github", true, ""], ["bank", false, "bank"]]);
  assert.equal(usr[0].setup, "ask"); assert.deepEqual(addButtons([]), []);
});
test("besked efter login", () => {
  assert.equal(accountReturn(""), null);
  assert.equal(accountReturn("?forbundet=google&konto=rene%40gmail.com").text, "Google-kontoen rene@gmail.com er forbundet");
  const p = accountReturn("?forbundet=google&konto=a%40b.dk&mangler=Google%20Drive");
  assert.ok(p.partial); assert.match(p.text, /Google Drive svarede ikke/);
  assert.equal(accountReturn("?forbind_fejl=Afbrudt").ok, false);
  assert.equal(accountReturn("?forbundet=github&konto=ReneGardos").text, "GitHub ReneGardos er forbundet");
});
test("accountsLine til chatten springer fejlramte konti over", () => {
  assert.equal(accountsLine(conns), "rene@gmail.com (Gmail, Kalender); GitHub – ReneGardos; Bank – Nordea; Notion");
});

test("ekstra mailkonti (iCloud, Outlook …) vises som egne konti", () => {
  const g = groupAccounts([{ id: "imap-1", kind: "imap", account: "rene@icloud.com", detail: "iCloud", status: "ok" }, { id: "gmail-1", kind: "gmail", account: "rene@gmail.com", status: "ok" }]);
  assert.deepEqual(g.map((x) => [x.provider, x.title, x.services.join()]), [["google", "rene@gmail.com", "Gmail"], ["mail", "rene@icloud.com", "Mail · iCloud"]]);
});
