import test from "node:test";
import assert from "node:assert/strict";
import { _resetOwn, markDown, normalizeUrl, ownAiConfig, ownGenerate, parseConnectionCode, pickOwn, saveOwnAi, splitThink, testOwnAi } from "../own-ai.js";

const mem = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; };
const KEY = "a".repeat(64);
const sse = (parts, headers = {}) => new Response(new ReadableStream({ start(c) { const e = new TextEncoder(); for (const p of parts) c.enqueue(e.encode(p)); c.close(); } }), { status: 200, headers: { "content-type": "text/event-stream", ...headers } });
const chunk = (delta, extra = {}) => `data: ${JSON.stringify({ choices: [{ delta, ...extra }] })}\n\n`;

test("normalizeUrl kræver https (undtagen localhost) og fjerner /v1", () => {
  assert.equal(normalizeUrl("min-mac.tailnet.ts.net/"), "https://min-mac.tailnet.ts.net");
  assert.equal(normalizeUrl("https://ai.firma.dk/v1/chat/completions"), "https://ai.firma.dk");
  assert.equal(normalizeUrl("http://192.168.1.20:8080"), "");
  assert.equal(normalizeUrl("http://localhost:8080"), "http://localhost:8080");
  assert.equal(normalizeUrl("javascript:alert(1)"), "");
});
test("forbindelseskoden fra install.sh læses", () => {
  const code = "jarvis-ai:" + Buffer.from(`https://x.trycloudflare.com\n${KEY}`).toString("base64");
  assert.deepEqual(parseConnectionCode(code), { url: "https://x.trycloudflare.com", key: KEY });
  assert.deepEqual(parseConnectionCode("  " + code.slice(0, 20) + "\n" + code.slice(20) + " "), { url: "https://x.trycloudflare.com", key: KEY });
  assert.equal(parseConnectionCode("jarvis-ai:" + Buffer.from("http://ond.dk\n" + KEY).toString("base64")), null);
  assert.equal(parseConnectionCode("jarvis-ai:" + Buffer.from("https://x.dk\nkort").toString("base64")), null);
  assert.equal(parseConnectionCode("noget andet"), null);
});
test("gem/læs indstilling, og kun på enheden", () => {
  const s = mem();
  assert.equal(ownAiConfig(s), null);
  saveOwnAi({ url: "x.ts.net", key: KEY }, s);
  assert.deepEqual(ownAiConfig(s).mode, "first"); assert.equal(ownAiConfig(s).url, "https://x.ts.net");
  assert.throws(() => saveOwnAi({ url: "", key: KEY }, s), /udfyldes/);
  saveOwnAi(null, s); assert.equal(ownAiConfig(s), null);
});
test("pickOwn: tilstand, nedetid og billeder", () => {
  _resetOwn();
  const c = { url: "https://x", key: KEY, mode: "first" };
  assert.equal(pickOwn(c, { phase: "first" }), c); assert.equal(pickOwn(c, { phase: "backup" }), null);
  assert.equal(pickOwn({ ...c, mode: "off" }, { phase: "first" }), null);
  assert.equal(pickOwn({ ...c, vision: false }, { images: true }), null);
  markDown("nede", 60_000); assert.equal(pickOwn(c, { phase: "first" }), null);
  assert.equal(pickOwn(c, { phase: "first", now: Date.now() + 120_000 }), c);
  _resetOwn();
});
test("splitThink skiller tanker fra svar", () => {
  assert.deepEqual(splitThink("<think>hmm</think>\nHej"), { think: "hmm", text: "Hej" });
  assert.deepEqual(splitThink("<think>halvt"), { think: "halvt", text: "" });
  assert.deepEqual(splitThink("Bare svar"), { think: "", text: "Bare svar" });
});
test("ownGenerate streamer svar og tanker og sender nøglen", async () => {
  let sent;
  const fetchFn = async (url, init) => { sent = { url, init }; return sse([chunk({ reasoning: "tænker" }), chunk({ content: "Hej" }), chunk({ content: " René" }, { finish_reason: "stop" }), "data: [DONE]\n\n"], { "x-jarvis-model": "gemma4:e4b" }); };
  const toks = [], meta = [];
  const out = await ownGenerate({ url: "https://x", key: KEY }, [{ role: "user", content: "hej" }], { fetchFn, onToken: (t) => toks.push(t), onMeta: (m) => meta.push(m) });
  assert.equal(out, "Hej René"); assert.equal(toks.at(-1), "Hej René");
  assert.equal(sent.url, "https://x/v1/chat/completions"); assert.equal(sent.init.headers.Authorization, `Bearer ${KEY}`);
  assert.equal(JSON.parse(sent.init.body).model, "auto"); assert.equal(meta[0].model, "egen:gemma4:e4b"); assert.equal(meta[0].think, "tænker");
});
test("ownGenerate giver forståelige fejl", async () => {
  await assert.rejects(ownGenerate({ url: "https://x", key: KEY }, [], { fetchFn: async () => { throw new TypeError("Failed to fetch"); } }), (e) => e.code === "own_down");
  await assert.rejects(ownGenerate({ url: "https://x", key: KEY }, [], { fetchFn: async () => new Response("{}", { status: 401 }) }), /afviste nøglen/);
  await assert.rejects(ownGenerate({ url: "https://x", key: KEY }, [], { fetchFn: async () => new Response(JSON.stringify({ code: "no_vision" }), { status: 422 }) }), (e) => e.code === "no_vision");
});
test("testOwnAi forklarer hvad der er galt", async () => {
  assert.match((await testOwnAi({ url: "https://x", key: KEY }, async () => { throw new Error("nede"); })).error, /tændt/);
  const f401 = async (u) => u.endsWith("/health") ? new Response("{}") : new Response("{}", { status: 401 });
  assert.match((await testOwnAi({ url: "https://x", key: KEY }, f401)).error, /Nøglen passer ikke/);
  const fOk = async (u) => u.endsWith("/health") ? new Response("{}") : u.endsWith("/v1/info") ? new Response(JSON.stringify({ model: "gemma4:e4b", vision: "gemma4:e4b", ollama: true, models: [{ name: "gemma4:e4b" }] })) : sse([chunk({ content: "klar" })]);
  const r = await testOwnAi({ url: "https://x", key: KEY }, fOk);
  assert.equal(r.ok, true); assert.equal(r.model, "gemma4:e4b"); assert.equal(r.vision, true);
});

import { cloudInitText, connectionCode, newKey, pendingKey, sslipUrl } from "../own-ai.js";
test("sky-server: nøgle, opstartstekst, adresse fra IP og kode til anden enhed", () => {
  const k = newKey(); assert.match(k, /^[0-9a-f]{64}$/); assert.notEqual(k, newKey());
  const s = mem(); const p = pendingKey(s); assert.equal(pendingKey(s), p);
  const t = cloudInitText(k);
  assert.ok(t.startsWith("#!/bin/bash\n")); assert.ok(t.includes(`export JARVIS_AI_KEY=${k}\n`)); assert.match(t, /raw\.githubusercontent\.com\/ReneGardos\/jarvis\/main\/selfhost\/cloud\.sh \| bash/);
  assert.throws(() => cloudInitText("x; rm -rf /"), /Ugyldig/); assert.throws(() => cloudInitText(k, { model: "a b;c" }), /Ugyldigt/);
  assert.match(cloudInitText(k, { model: "gemma4:e4b" }), /export JARVIS_MODEL=gemma4:e4b\n/);
  assert.equal(sslipUrl(" 65.108.12.34 "), "https://65-108-12-34.sslip.io");
  for (const bad of ["192.168.1.5", "10.0.0.1", "127.0.0.1", "999.1.1.1", "65.108.12", "min-server.dk", ""]) assert.equal(sslipUrl(bad), "", bad);
  const cfg = { url: "https://65-108-12-34.sslip.io", key: k };
  assert.deepEqual(parseConnectionCode(connectionCode(cfg)), cfg);
});

test("tælleren: svar, tokens og reddede svar lægges sammen og overlever i lageret", async () => {
  const { localStats, noteLocal, statsLine } = await import("../own-ai.js");
  const mem = new Map(), store = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v) };
  assert.equal(localStats(store).svar, 0); assert.equal(statsLine(localStats(store)), "");
  noteLocal([{ role: "user", content: "x".repeat(300) }], "y".repeat(300), { store, now: new Date("2026-12-07T10:00:00Z") });
  noteLocal([{ role: "user", content: [{ type: "text", text: "z".repeat(300) }, { type: "image_url" }] }], "", { store, backup: true });
  const s = localStats(store);
  assert.equal(s.svar, 2); assert.equal(s.reddet, 1); assert.equal(s.tokens, 300); assert.equal(s.siden, "2026-12-07");
  assert.match(statsLine(s), /0 kr\. pr\. svar · 2 svar .* reddede 1 svar/);
  mem.set("jarvis_own_ai_stats", "ødelagt"); assert.equal(localStats(store).svar, 0);
});

test("agenterne kobles på egen AI-server: nøgle i serverens lager, modelpost oprettes én gang og rettes derefter", async () => {
  const { agentModelBody, linkAgents, unlinkAgents, AGENT_SECRET } = await import("../own-ai.js");
  const cfg = { url: "https://65-108-12-34.sslip.io/", key: "a".repeat(64) };
  const b = agentModelBody(cfg);
  assert.equal(b.provider, "openai_compatible"); assert.equal(b.base_url, "https://65-108-12-34.sslip.io/v1"); assert.equal(b.secret_name, AGENT_SECRET); assert.equal(b.cost_in_dkk_per_mtok, 0);
  assert.equal(agentModelBody({ url: "http://usikker.dk", key: "a".repeat(64) }), null); assert.equal(agentModelBody({ url: cfg.url, key: "kort" }), null); assert.equal(agentModelBody(null), null);
  const kald = [], models = [];
  const api = async (path, o = {}) => { kald.push(`${o.method || "GET"} ${path}`);
    if (path === "/api/models" && !o.method) return { models };
    if (path === "/api/models" && o.method === "POST") { models.push({ id: 7, ...o.body }); return models[0]; }
    if (o.method === "PATCH") { Object.assign(models[0], o.body); return models[0]; }
    if (o.method === "DELETE" && path.startsWith("/api/models/")) { models.length = 0; return {}; }
    if (path === "/api/secrets") { assert.equal(o.body.name, AGENT_SECRET); assert.equal(o.body.value, cfg.key); return {}; }
    return {}; };
  assert.deepEqual(await linkAgents(cfg, api), { ok: true, updated: false }); assert.equal(models.length, 1);
  assert.deepEqual(await linkAgents({ ...cfg, url: "https://ny.example.dk" }, api), { ok: true, updated: true }); assert.equal(models.length, 1); assert.equal(models[0].base_url, "https://ny.example.dk/v1");
  assert.equal((await linkAgents({ url: "http://x", key: "y" }, api)).ok, false);
  assert.deepEqual(await unlinkAgents(api), { ok: true, removed: true }); assert.equal(models.length, 0);
  assert.ok(kald.includes("PUT /api/secrets") && kald.includes("POST /api/models") && kald.includes("PATCH /api/models/7") && kald.includes(`DELETE /api/secrets/${AGENT_SECRET}`));
});
