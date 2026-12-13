import { test } from "node:test";
import assert from "node:assert/strict";
import { agentCards, coreState, feedItems, memorySummary, monitorRows, QUICK, timeline } from "../command.js";

test("kernen viser rigtige tilstande – og fejl, når serveren er nede", () => {
  assert.equal(coreState("thinking"), "thinking");
  assert.equal(coreState("idle"), "idle");
  assert.equal(coreState("idle", { serverDown: true }), "error");
  assert.equal(coreState("speaking", { serverDown: true }), "speaking");
});

test("systemmonitoren finder ikke på tal: mangler en måling, står den som ikke tilgængelig", () => {
  const r = Object.fromEntries(monitorRows({}).map((m) => [m.id, m]));
  assert.equal(r.latency.value, "—"); assert.equal(r.latency.pct, null);
  assert.equal(r.storage.pct, null); assert.match(r.storage.sub, /Ikke tilgængelig/);
  assert.equal(r.cpu.pct, null);
  const m = Object.fromEntries(monitorRows({ latencyMs: 230, storage: { usage: 5e8, quota: 1e9 }, heap: { used: 1, limit: 4 }, online: true }).map((x) => [x.id, x]));
  assert.equal(m.latency.value, "230 ms"); assert.equal(m.latency.tone, "ok");
  assert.equal(m.storage.pct, 50); assert.equal(m.memory.pct, 25);
  assert.equal(monitorRows({ online: false }).find((x) => x.id === "net").value, "Offline");
});

test("agentkort: status ud fra de opgaver, der kører; arbejdende først", () => {
  const agents = [{ key: "research", name: "Research", enabled: true, calls: 5 }, { key: "developer", name: "Udvikler", enabled: true, calls: 9 },
    { key: "finance", name: "Økonomi", enabled: false, calls: 1 }, { key: "sales", name: "Salg", enabled: true }];
  const snap = { active: [{ agent: "research", status: "running", goal: "Find de bedste AI-modeller" }, { agent: "sales", status: "waiting_approval", goal: "Send tilbud" }] };
  const c = agentCards(agents, snap);
  assert.deepEqual(c.map((x) => [x.key, x.status]), [["research", "working"], ["sales", "waiting"], ["developer", "standby"], ["finance", "disabled"]]);
  assert.equal(c[0].task, "Find de bedste AI-modeller");
  assert.equal(agentCards(agents, null).every((x) => x.status !== "working"), true);
});

test("dagens tidslinje: aftaler og frister i dag, forsinkede sidst, andre dage udeladt", () => {
  const now = new Date(2026, 11, 12, 13, 0);
  const t = timeline([{ title: "Faktura til Hansen", due: "2026-12-12" }, { title: "Gammel", due: "2026-12-10" }, { title: "I morgen", due: "2026-12-13" }, { title: "Færdig", due: "2026-12-12", done: true }],
    [{ summary: "Møde med bank", start: { dateTime: new Date(2026, 11, 12, 9, 30).toISOString() } }, { title: "Tandlæge", start: new Date(2026, 11, 12, 15, 0).toISOString() }, { title: "Næste uge", start: "2026-12-19T10:00:00Z" }], now);
  assert.deepEqual(t.map((x) => x.title), ["Møde med bank", "Tandlæge", "Faktura til Hansen", "Gammel"]);
  assert.equal(t[0].state, "done"); assert.equal(t[0].time, "09.30"); assert.equal(t[1].state, "next"); assert.equal(t[3].state, "late");
});

test("live-strømmen: systemfejl, ventende godkendelser, fejlede opgaver og notifikationer", () => {
  const f = feedItems({ systemRows: [{ name: "Server", text: "Kan ikke nås", tone: "bad" }, { name: "App", tone: "ok" }],
    snap: { active: [{ status: "waiting_approval", goal: "Send mail" }], recent: [{ status: "failed", error: "timeout", agent: "research", goal: "x" }, { status: "cancelled", error: "stop", goal: "y" }] },
    notifications: [{ title: "Opgave færdig", level: "info" }] });
  assert.deepEqual(f.map((x) => x.level), ["error", "warn", "error", "info"]);
  assert.match(f[0].title, /Server/);
});

test("hukommelse i tal og hurtige kommandoer der alle gør noget", () => {
  const m = memorySummary({ groups: [{ kind: "fact", tier: "long", count: 30 }, { kind: "fact", tier: "short", count: 5 }, { kind: "preference", count: 4 }], pending: 2 });
  assert.equal(m.total, 39); assert.deepEqual(m.top[0], ["fact", 35]); assert.equal(m.pending, 2);
  assert.equal(memorySummary(null), null);
  assert.ok(QUICK.every((q) => q.go || q.ask));
});

import { movePanel, panelLayout, togglePanel } from "../command.js";
test("paneler på forsiden: kernen, live-strømmen og agenterne over dine kort, systemets tal under – og man kan flytte forbi kortene", () => {
  const l = panelLayout(null);
  assert.deepEqual(l.top, ["orb", "feed", "agents"]);
  assert.deepEqual(l.below, ["core", "mon", "mem", "llm"]);
  assert.deepEqual(l.hidden, ["time", "quick"]);
  const down = movePanel(l, "agents", 1);              // agenter ned forbi dine kort
  assert.deepEqual(down.top, ["orb", "feed"]); assert.equal(down.below[0], "agents");
  assert.deepEqual(movePanel(movePanel(l, "feed", 1), "feed", 1).below.slice(0, 1), ["feed"]);
  assert.equal(movePanel(l, "orb", -1), l); assert.equal(movePanel(l, "cards", 1), l);
  const h = togglePanel(l, "mon", false);
  assert.ok(!h.shown.includes("mon") && h.hidden.includes("mon"));
  assert.ok(togglePanel(h, "time", true).shown.includes("time"));
  assert.ok(!togglePanel(l, "cards", false).hidden.includes("cards"));
});
test("ældre gemt opstilling uden skillet: dine kort kommer efter kernen, live-strømmen og agenterne", () => {
  const l = panelLayout({ order: ["orb", "feed", "core", "agents", "mon", "mem", "llm", "time"], hidden: ["quick"] });
  assert.deepEqual(l.top, ["orb", "feed", "core", "agents"]); assert.deepEqual(l.below, ["mon", "mem", "llm", "time"]);
  assert.deepEqual(panelLayout({ order: ["llm"], hidden: [] }).shown.length, 9);
});
test("ja/nej i live-strømmen: godkendelser kommer først og erstatter den generelle 'venter på dit ja'", () => {
  const f = feedItems({ approvals: [{ id: 7, agent: "sales", tool: "mail_send", summary: "Send tilbud til Hansen", reason: "Kunden bad om det" }], snap: { active: [{ status: "waiting_approval", goal: "x" }] } });
  assert.equal(f.length, 1); assert.equal(f[0].approve, 7); assert.equal(f[0].title, "Send tilbud til Hansen");
});

import { agentIcon, taskLabel } from "../command.js";
test("agentkort: ikonnavne fra serveren bliver til ikoner (ikke tekst), og tjek-ind-opgaver forkortes", () => {
  assert.deepEqual(agentIcon("calendar"), { name: "calendar" });
  assert.deepEqual(agentIcon("sparkles"), { name: "spark" });
  assert.deepEqual(agentIcon(""), { name: "bot" });
  assert.deepEqual(agentIcon("🔎"), { text: "🔎" });
  assert.equal(taskLabel("Tjek-ind som Sekretær. Dit mål: Hold Renés indbakke under kontrol. Og mere til."), "Tjek-ind: Hold Renés indbakke under kontrol.");
  assert.equal(taskLabel("Find priser"), "Find priser");
  assert.ok(taskLabel("x".repeat(300)).length <= 110);
});
