// AI-modelcenter: gatewayens tilstand → læsbare rækker. Kør: node --test tests/aicenter.test.js
import { test } from "node:test";
import assert from "node:assert/strict";
import { headline, loadGateway, policyText, providerRows, routingRows, waitText } from "../ai-center.js";

const P = (o) => ({ id: "groq", label: "Groq", class: "free", configured: true, enabled: true, reason: "", trains: false,
  tiers: { reasoning: ["a", "b"], fast: ["b"], code: ["a"], vision: ["v"] }, cooling: [], pausedSeconds: 0, ...o });
const ZERO = { budgetDkk: 0, allowPaid: false, allowUnverified: false, privateOnly: false };

test("ventetid skrives i sekunder, minutter og timer", () => {
  assert.equal(waitText(40), "om 40 sek.");
  assert.equal(waitText(720), "om 12 min.");
  assert.equal(waitText(3 * 3600), "om 3 t.");
});

test("politik: 0 kr. som standard; betalt kun når ejeren har slået det til med budget", () => {
  assert.match(policyText(ZERO), /0 kr\.-politik/);
  assert.match(policyText({ allowPaid: true, budgetDkk: 0 }), /0 kr\.-politik/);
  assert.match(policyText({ allowPaid: true, budgetDkk: 150 }), /højst 150 kr/);
});

test("udbydere: klar, hviler delvist, loft nået, fejler, slået fra og ikke sat op", () => {
  const rows = providerRows({ providers: [
    P({}),
    P({ id: "g2", cooling: [{ model: "a", seconds: 30 }] }),
    P({ id: "g3", cooling: [{ model: "a", seconds: 900 }, { model: "b", seconds: 300 }, { model: "v", seconds: 400 }] }),
    P({ id: "g4", pausedSeconds: 45 }),
    P({ id: "cerebras", label: "Cerebras", class: "unverified", enabled: false, reason: "gratis-status er ikke bekræftet" }),
    P({ id: "gemini", label: "Google Gemini", configured: false, enabled: false, trains: true }),
  ] });
  assert.deepEqual(rows.map((r) => r.tone), ["ok", "ok", "wait", "wait", "off", "off"]);
  assert.equal(rows[0].status, "Klar");
  assert.equal(rows[1].status, "Klar · 1 model hviler");
  assert.equal(rows[2].status, "Loftet er nået – ledig om 5 min.");
  assert.match(rows[3].status, /Fejler – prøves igen om 45 sek/);
  assert.equal(rows[4].detail, "gratis-status er ikke bekræftet");
  assert.equal(rows[5].status, "Ikke sat op");
  assert.match(rows[0].detail, /Gratis niveau · 3 modeller/);
});

test("rute: første ledige model pr. niveau – hvilende modeller og fejlende udbydere springes over", () => {
  const state = { providers: [
    P({ cooling: [{ model: "a", seconds: 60 }] }),
    P({ id: "gemini", label: "Gemini", tiers: { reasoning: ["g"], fast: ["g"], code: ["g"], vision: [] } }),
  ] };
  const r = Object.fromEntries(routingRows(state).map((x) => [x.tier, x.text]));
  assert.equal(r.reasoning, "Groq · b");
  assert.equal(r.code, "Gemini · g");                       // Groqs kodemodel "a" hviler → næste udbyder
  assert.equal(r.vision, "Groq · v");
  const none = routingRows({ providers: [P({ pausedSeconds: 30 })] });
  assert.ok(none.every((x) => x.text === "Ingen ledig lige nu"));
});

test("overskrift: klar / alle hviler / intet sat op", () => {
  assert.equal(headline({ providers: [P({}), P({ id: "x", pausedSeconds: 10 })] }).text, "1 udbyder klar · 1 hviler – Jarvis skifter selv");
  assert.equal(headline({ providers: [P({ pausedSeconds: 10 })] }).tone, "wait");
  assert.equal(headline({ providers: [P({ configured: false, enabled: false })] }).tone, "off");
  assert.equal(headline(null).tone, "off");
});

test("hentning: ny server, gammel server (404), fejl og offline", async () => {
  const url = "https://jarvis-ai.example/api/chat"; let asked = "";
  const ok = await loadGateway(url, async (u) => { asked = u; return new Response(JSON.stringify({ providers: [], policy: ZERO }), { status: 200 }); });
  assert.equal(asked, "https://jarvis-ai.example/api/models");
  assert.equal(ok.ok, true);
  assert.deepEqual(await loadGateway(url, async () => new Response("", { status: 404 })), { ok: false, reason: "old" });
  assert.deepEqual(await loadGateway(url, async () => new Response("{}", { status: 500 })), { ok: false, reason: "error" });
  assert.deepEqual(await loadGateway(url, async () => new Response("{}", { status: 200 })), { ok: false, reason: "error" });
  assert.deepEqual(await loadGateway(url, async () => { throw new TypeError("Failed to fetch"); }), { ok: false, reason: "offline" });
});

test("resterende kvote, som udbyderen selv melder den", async () => {
  const { quotaText } = await import("../ai-center.js");
  assert.equal(quotaText(null), null);
  assert.deepEqual(quotaText({ model: "openai/gpt-oss-120b", remaining: 870, limit: 1000 }), { text: "870 af 1.000 kald tilbage (gpt-oss-120b)", low: false });
  assert.equal(quotaText({ remaining: 9, limit: 100 }).low, true);
  const base = { id: "groq", label: "Groq", class: "free", configured: true, enabled: true, tiers: { reasoning: ["m"] }, cooling: [], pausedSeconds: 0 };
  const [ok] = providerRows({ providers: [{ ...base, quota: { model: "m", remaining: 50, limit: 100 } }] });
  assert.equal(ok.tone, "ok"); assert.match(ok.detail, /50 af 100 kald tilbage/);
  const [low] = providerRows({ providers: [{ ...base, quota: { model: "m", remaining: 3, limit: 100 } }] });
  assert.equal(low.tone, "wait"); assert.match(low.status, /kvoten er næsten brugt/);
});

test("agentKeyRows: Gemini klar, Mistral mangler nøgle, Groq ikke sat op – nøglen selv vises aldrig", async () => {
  const { agentKeyRows } = await import("../ai-center.js");
  const rows = agentKeyRows([
    { secret_name: "gemini_api_key", enabled: true, available: true }, { secret_name: "gemini_api_key", enabled: true, available: true },
    { secret_name: "mistral_api_key", enabled: true, available: false }]);
  const by = Object.fromEntries(rows.map((r) => [r.name, r]));
  assert.equal(by.Gemini.status, "Klar"); assert.equal(by.Gemini.detail, "2 modeller klar"); assert.equal(by.Gemini.tone, "ok");
  assert.equal(by.Mistral.status, "Mangler nøgle"); assert.match(by.Mistral.detail, /MISTRAL_API_KEY/);
  assert.equal(by.Groq.status, "Ikke sat op"); assert.match(by.Groq.detail, /GROQ_API_KEY/);
});

test("usageRows samler forbrug pr. udbyder og usageText skriver det på dansk", async () => {
  const { usageRows, usageText } = await import("../ai-center.js");
  const models = [{ provider: "openai_compatible", model: "gemini-flash-latest", base_url: "https://generativelanguage.googleapis.com/v1beta/openai" },
    { provider: "openai_compatible", model: "openai/gpt-oss-20b", base_url: "https://api.groq.com/openai/v1" }];
  const rows = usageRows([
    { provider: "openai_compatible", model: "gemini-flash-latest", calls: 3, tokens_in: 1000, tokens_out: 200, cost_dkk: 0 },
    { provider: "openai_compatible", model: "openai/gpt-oss-20b", calls: 5, tokens_in: 500, tokens_out: 500, cost_dkk: 0 },
    { provider: "ollama", model: "llama3", calls: 1, tokens_in: 10, tokens_out: 10, cost_dkk: 0 }], models);
  assert.deepEqual(rows.map((r) => [r.name, r.calls]), [["Groq", 5], ["Gemini", 3], ["Din egen server", 1]]);
  assert.equal(usageText(rows[1]), "3 kald · 1.200 tokens · 0 kr.");
});
