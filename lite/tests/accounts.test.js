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

test("med Composio er Google, Microsoft og GitHub ét tryk – og Outlook-konti samles", () => {
  const cat = [{ kind: "google", ready: true, via: "composio" }, { kind: "microsoft", ready: true, via: "composio" }, { kind: "github", ready: true, via: "composio" }, { kind: "notion", name: "Notion", ready: true, about: "Sider" }];
  const b = addButtons(cat, { owner: true, composio: true });
  assert.deepEqual(b.map((x) => [x.kind, x.setup]), [["google", ""], ["microsoft", ""], ["imap", ""], ["github", ""], ["notion", ""]]);
  assert.equal(b[0].sub, "Log ind hos Google – Gmail og Kalender");
  const g = groupAccounts([{ id: "o", kind: "outlook", account: "rene@outlook.dk", via: "composio", status: "ok" }, { id: "n", kind: "notion", name: "Notion – rene", via: "composio", status: "ok" }]);
  assert.deepEqual(g.map((x) => [x.provider, x.title, x.services.join()]), [["microsoft", "rene@outlook.dk", "Outlook-mail · Kalender"], ["other", "Notion – rene", "Notion"]]);
  assert.equal(accountReturn("?forbundet=microsoft&konto=rene%40outlook.dk").text, "Microsoft-kontoen rene@outlook.dk er forbundet");
});

test("uden mellemmand: ejeren får en opsætning pr. tjeneste", () => {
  const b = addButtons([{ kind: "google", ready: false }, { kind: "microsoft", ready: false }, { kind: "github", ready: false }], { owner: true });
  assert.deepEqual(b.map((x) => [x.kind, x.setup]), [["google", "google"], ["microsoft", "microsoft"], ["imap", ""], ["github", "github"]]);
  assert.equal(b[0].sub, "Log ind hos Google – Gmail, Kalender, Drive og Kontakter");
});

test("serviceTiles: tydelig status og én handling pr. tjeneste", async () => {
  const { serviceTiles } = await import("../accounts.js");
  const cat = [{ kind: "google", ready: true }, { kind: "microsoft", ready: false }, { kind: "github", ready: false }, { kind: "bank", ready: false }];
  const conns = [{ id: "g1", kind: "gmail", account: "rene@gmail.com", status: "ok" }, { id: "g2", kind: "gcal", account: "rene@gmail.com", status: "ok" }];
  const t = serviceTiles(conns, cat, { owner: true });
  assert.deepEqual(t.map((x) => [x.kind, x.state, x.action?.kind]), [["google", "ok", "login"], ["microsoft", "setup", "setup"], ["github", "setup", "gh-app"]]);
  assert.equal(t[0].line, "Forbundet · rene@gmail.com");
  assert.equal(t[0].action.label, "Tilføj konto");
  const u = serviceTiles([], cat, { owner: false });
  assert.deepEqual(u.map((x) => [x.state, x.action]), [["ready", { kind: "login", label: "Log ind" }], ["ask", null], ["ask", null]]);
  const bad = serviceTiles([{ id: "o1", kind: "outlook", account: "r@outlook.dk", status: "error", error: "Udløbet" }], [{ kind: "microsoft", ready: true }]);
  assert.deepEqual([bad[0].state, bad[0].line, bad[0].action.label], ["error", "Udløbet", "Log ind igen"]);
  const gh = serviceTiles([{ id: "h", kind: "github", account: "ReneGardos", status: "ok" }], [{ kind: "github", ready: true }]);
  assert.equal(gh[0].line, "Forbundet · ReneGardos");
});
