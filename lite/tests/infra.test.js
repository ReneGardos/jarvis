// Infrastruktur-centret: rene funktioner – tilstande, tekster og den globale oversigt fra /api/infra/status.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ENGINES, STATUS_TEXT, engineLine, engineTone, globalRows, overall, pct, scenesFromText, shortcutSteps } from "../infra.js";

test("seks motorer, alle tilstande har dansk tekst", () => {
  assert.deepEqual(ENGINES.map((e) => e.id), ["computer", "phone", "google", "social", "media", "cloud"]);
  for (const s of ["created", "queued", "running", "waiting_approval", "paused", "retrying", "failed", "completed", "cancelled"]) assert.ok(STATUS_TEXT[s], s);
});

test("motorens tilstand og linje kommer kun fra rigtige tællere", () => {
  assert.equal(engineTone({}), "idle");
  assert.equal(engineLine({}), "Ingen opgaver endnu");
  assert.equal(engineTone({ counts: { running: 1 } }), "live");
  assert.equal(engineTone({ counts: { completed: 3 }, pending_approvals: 1 }), "warn");
  assert.equal(engineTone({ counts: { failed: 2 } }), "bad");
  assert.equal(engineLine({ counts: { running: 1, queued: 2, retrying: 1, failed: 1 }, pending_approvals: 1 }), "1 kører · 3 i kø · 1 venter på dig · 1 fejlede");
});

test("global oversigt: Mac-ressourcer, arbejdere, kø, 0 kr.-tilstand – og ærlig ved skyserver", () => {
  const s = { zero_cost_mode: true, resources: { os: "darwin", arch: "arm64", metal: true, cpu_count: 8, cpu_percent: 12, mem_used_percent: 61, mem_available_gb: 6.2,
    mem_total_gb: 16, disk_free_gb: 120, tools: { ffmpeg: "/x", adb: "", ollama: "/y", docker: "/z" } },
    workers: [{ id: "mac:1", online: true }, { id: "old:2", online: false }], queue: { queue: 2, active: 1, waiting_approval: 1, failed: 0 }, phones: 2 };
  const rows = Object.fromEntries(globalRows(s).map((r) => [r.id, r]));
  assert.match(rows.server.text, /Mac · arm64 · Metal-GPU · 8 kerner/);
  assert.equal(rows.workers.text, "1 online · 1 offline");
  assert.match(rows.queue.text, /2 i kø · 1 kører · 1 venter på dig/);
  assert.match(rows.tools.text, /adb –/);
  assert.equal(rows.zero.tone, "ok");
  assert.equal(overall(s).tone, "ok");
  const sky = Object.fromEntries(globalRows({ serverless: true, workers: [] }).map((r) => [r.id, r]));
  assert.match(sky.server.text, /venter på Mac'en/);
  assert.equal(sky.workers.tone, "bad");
  assert.equal(pct(null), "–");
});

test("video-scener fra tekst og iPhone-genvejens trin", () => {
  assert.deepEqual(scenesFromText("# Success Cleaning\nVi gør rent\n\n  Ring i dag "), [{ title: "Success Cleaning", text: "" }, { text: "Vi gør rent" }, { text: "Ring i dag" }]);
  const steps = shortcutSteps({ token: "jph_abcdefghijk", endpoints: { ask: "https://x/api/phone-bridge/ask", share: "https://x/api/phone-bridge/share" } });
  assert.ok(steps.some((s) => s.includes("https://x/api/phone-bridge/ask")) && steps.some((s) => s.includes("Hey Siri")));
  assert.ok(!steps.join(" ").includes("jph_abcdefghijk"), "hele nøglen gentages ikke i vejledningen");
});

test("siden er koblet på: visning, menu (+), kommandopalet og service worker", () => {
  const app = readFileSync(new URL("../app.js", import.meta.url), "utf8");
  const fns = readFileSync(new URL("../functions.js", import.meta.url), "utf8");
  const sw = readFileSync(new URL("../sw.js", import.meta.url), "utf8");
  assert.match(app, /infrastruktur: \(\) => onPage\(import\("\.\/infra-ui\.js"\)/);
  assert.match(app, /const VIEW_TOOLS = \[[^\]]*"infrastruktur"/);
  assert.match(fns, /id: "infrastruktur", kind: "view"/);
  assert.ok(sw.includes('"infra-ui.js"') && sw.includes('"infra.js"'));
  const ui = readFileSync(new URL("../infra-ui.js", import.meta.url), "utf8");
  for (const ep of ["/api/infra/status", "/api/infra/phones/ios", "/api/infra/google/properties", "/api/infra/social/posts", "/api/infra/media/projects", "/api/infra/zero-cost"])
    assert.ok(ui.includes(ep), ep);
});

test("ingen side kan tegne sig oven på den næste: #view udskiftes, og sene sider startes ikke", () => {
  const app = readFileSync(new URL("../app.js", import.meta.url), "utf8");
  const i = app.indexOf("const RENDER = {"), blk = app.slice(i, app.indexOf("\nfunction ", i));
  assert.doesNotMatch(blk, /(?<!onPage\()import\("[^"]+"\)\.then\(\((\w)\) => \1\.render/);
  assert.match(app, /old\.replaceWith\(fresh\)/);
});
test("et spørgsmål til chatten går ikke tabt, når man går videre til en anden side", async () => {
  const { readFileSync } = await import("node:fs"), src = readFileSync(new URL("../app.js", import.meta.url), "utf8");
  assert.match(src, /if \(\$\("#composer"\)\) submit\(t\); else askQueue \?\?= t;/);
  assert.ok(!/\$\("#attach"\)\.innerHTML/.test(src), "drawAttach skal tåle, at chatten er væk");
  assert.match(readFileSync(new URL("../bolig-kort.js", import.meta.url), "utf8"), /if \(!el\.isConnected\) return;/);
});
