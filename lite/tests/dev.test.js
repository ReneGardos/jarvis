import { test } from "node:test";
import assert from "node:assert/strict";
import {
  canMerge, checksLabel, chipLabel, describeElement, describeMove, elapsed, fileKind, githubLinks, guessPage, parsePatch, previewUrl, selectorFrom,
} from "../dev-core.js";
import { CONTROL_HELP, controlHelpFor, describe, isAuto, parseControl, runControl } from "../chat-actions.js";
import { selfdev } from "../account.js";

const answer = (o) => "```json\n" + JSON.stringify(o) + "\n```";

test("udvikling: preview-adressen er sikker og peger på commit'en", () => {
  assert.equal(previewUrl("abc1234", "ReneGardos/jarvis", "chat"), "./__preview__/ReneGardos/jarvis/abc1234/index.html#chat");
  assert.equal(previewUrl("<script>", "ond/../repo", "x y"), "./__preview__/ReneGardos/jarvis/main/index.html#home");
  // service workerens mønster genkender adressen
  const re = /^__preview__\/([A-Za-z0-9-]{1,39})\/([A-Za-z0-9._-]{1,100})\/([0-9a-f]{7,40}|main)\/(.*)$/;
  const m = previewUrl("deadbeef12", "rene/x").slice(2).split("#")[0].match(re);
  assert.deepEqual(m.slice(1), ["rene", "x", "deadbeef12", "index.html"]);
});

test("udvikling: elementer man peger på bliver til præcise beskrivelser", () => {
  const chain = [{ tag: "MAIN" }, { tag: "SECTION", classes: ["card", "on"] }, { tag: "BUTTON", classes: ["btn", "sm", "jv-hl"], nth: 2 }];
  assert.equal(selectorFrom(chain), "main > section.card > button.btn.sm:nth-of-type(2)");
  assert.equal(selectorFrom([{ tag: "DIV", id: "dash" }, { tag: "P" }]), "#dash > p");
  const d = describeElement({ selector: "#x", text: "  Gem   faktura ", html: "<button>Gem</button>", page: "Firma" });
  assert.match(d, /Firma.*#x/); assert.match(d, /Tekst: "Gem faktura"/); assert.match(d, /HTML: <button>/);
  assert.match(describeMove({ selector: "#a", text: "Vejr", page: "Hjem" }, { selector: "#b", text: "Opgaver" }, "efter"), /#a.*lige efter #b/);
  assert.equal(chipLabel({ kind: "element", selector: "#x" }), "Element: #x");
  assert.equal(chipLabel({ name: "logo.png" }), "logo.png");
});

test("udvikling: filer, links og status", () => {
  assert.deepEqual(fileKind({ type: "image/png", name: "a.png", size: 1000 }), { ok: true, as: "image" });
  assert.equal(fileKind({ type: "image/png", name: "a.png", size: 3e6 }).ok, false);
  assert.deepEqual(fileKind({ type: "", name: "app.js", size: 10 }), { ok: true, as: "text" });
  assert.equal(fileKind({ type: "application/zip", name: "x.zip", size: 10 }).ok, false);
  assert.deepEqual(githubLinks("se https://github.com/a/b og https://github.com/a/b/tree/main/src."), ["https://github.com/a/b", "https://github.com/a/b/tree/main/src."]);
  assert.equal(checksLabel({ state: "success" })[1], "ok");
  assert.equal(checksLabel(null)[1], "warn");
  assert.equal(canMerge({ state: "open", checks: { state: "success" }, mergeable: true }).ok, true);
  assert.match(canMerge({ state: "open", checks: { state: "failure" } }).why, /Ret fejlene/);
  assert.match(canMerge({ state: "open", checks: { state: "pending" } }).why, /Vent/);
  assert.match(canMerge({ state: "open", checks: { state: "success" }, mergeable: false }).why, /main/);
  assert.equal(canMerge({ state: "merged", checks: { state: "success" } }).ok, false);
  assert.deepEqual(parsePatch("@@ -1 +1 @@\n-a\n+b\n c").map((l) => l.k), ["hunk", "del", "add", "ctx"]);
  assert.equal(elapsed(65000), "1 min 05 s");
  assert.equal(guessPage(["backend/x.py", "lite/chat-actions.js"]), "chat");
  assert.equal(guessPage(["lite/style.css"]), "home");
});

test("udvikling: chatten kan starte selvudvikling – kun med tryk", async () => {
  const [a] = parseControl(answer({ tool: "self_improve", opgave: "Byg https://github.com/a/b ind" }));
  assert.equal(a.tool, "self_improve");
  assert.equal(isAuto(a), false);
  assert.match(describe(a), /github\.com\/a\/b/);
  assert.ok(CONTROL_HELP.includes("self_improve"));
  assert.ok(controlHelpFor("kan du ændre dig selv så du får en ny funktion?").includes("self_improve"));
  assert.ok(!controlHelpFor("hvad er klokken").includes("self_improve"));
  const went = [];
  const r = await runControl(a, { isConnected: () => true, go: (p) => went.push(p), api: {} });
  assert.equal(r.ok, true); assert.deepEqual(went, ["dev"]);
  assert.equal((await runControl({ tool: "self_improve", opgave: "" }, { isConnected: () => true, go: () => {}, api: {} })).ok, false);
  assert.equal(typeof selfdev.start, "function"); assert.equal(typeof selfdev.merge, "function");
});

test("udvikling: i preview må appen kun læse fra serveren", async () => {
  globalThis.self ??= globalThis;
  self.__JARVIS_PREVIEW__ = "abc1234";
  try {
    const A = await import("../account.js?preview");
    const fetchImpl = async () => ({ ok: true, status: 200, json: async () => ({ ok: 1 }) });
    assert.deepEqual(await A.api("/api/x", { base: "https://s", tok: "t", fetchImpl }), { ok: 1 });
    await assert.rejects(A.api("/api/mail/send", { method: "POST", body: {}, base: "https://s", tok: "t", fetchImpl }), /Preview/);
  } finally { delete self.__JARVIS_PREVIEW__; }
});

test("service worker: fillisten findes og peger kun på filer der findes", async () => {
  const fs = await import("node:fs");
  const src = fs.readFileSync(new URL("../sw.js", import.meta.url), "utf8");
  const m = src.match(/const SHELL = (\[[\s\S]*?\]);/);
  assert.ok(m, "SHELL mangler i sw.js – så kan service workeren ikke installere sig");
  const list = [...src.matchAll(/const SHELL(?:_[A-Z]+)? = (\[[\s\S]*?\]);/g)].flatMap((x) => JSON.parse(x[1]));
  assert.deepEqual(list.filter((f, i) => list.indexOf(f) !== i), [], "dubletter i SHELL får cache.addAll til at fejle, så service workeren ikke installeres");
  const missing = list.filter((f) => f !== "./" && !fs.existsSync(new URL("../" + f, import.meta.url)));
  assert.deepEqual(missing, []);
  const js = fs.readdirSync(new URL("..", import.meta.url)).filter((f) => f.endsWith(".js") && f !== "sw.js");
  assert.deepEqual(js.filter((f) => !list.includes(f)), [], "nye filer skal med i SHELL");
});
