// Tests af den fælles AI-gateway (api/_providers.js + api/chat.js + api/models.js): pris-firewall, egenskaber,
// automatisk skift mellem modeller OG udbydere, bevaret samtale ved skift, afbrudte svar og helbred.
// Ingen netværk, ingen rigtige nøgler. Kør: node --test tests/gateway.test.mjs
import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import chat, { _resetCooldown, TIERS } from "../api/chat.js";
import models from "../api/models.js";
import { _resetBuckets } from "../api/_guard.js";
import { BREAKER, PROVIDERS, candidates, eligible, gatewayState, modelsFor, noteFailure, orderByHealth, policy, providerUrl, resetHealth,
  retryAfterSeconds } from "../api/_providers.js";

const ORIGIN = "https://renegardos.github.io";
const KEYS = ["NVIDIA_KEY", "NVIDIA_MODEL", "AI_PROVIDER_ORDER", "GROQ_KEY", "GEMINI_KEY", "MISTRAL_KEY", "OPENROUTER_KEY", "CEREBRAS_KEY", "AI_CUSTOM_KEY", "AI_CUSTOM_URL", "AI_CUSTOM_CLASS",
  "AI_CUSTOM_MODEL", "AI_ALLOW_PAID_PROVIDERS", "AI_ALLOW_UNVERIFIED_FREE_PROVIDERS", "AI_MONTHLY_BUDGET_DKK", "AI_PRIVATE_ONLY",
  "AI_PROVIDER_ORDER", "OPENROUTER_MODEL", "GEMINI_MODEL", "MISTRAL_MODEL"];
let calls = [];
const fake = (responder) => { globalThis.fetch = async (url, init) => { calls.push({ url: String(url), body: JSON.parse(init.body), headers: init.headers }); return responder(String(url), init); }; };
const chunk = (o) => new TextEncoder().encode(`data: ${JSON.stringify(o)}\n\n`);
const sse = (texts, { finish = "stop" } = {}) => new Response(new ReadableStream({ start(c) {
  for (const t of texts) c.enqueue(chunk({ choices: [{ delta: { content: t } }] }));
  if (finish) c.enqueue(chunk({ choices: [{ delta: {}, finish_reason: finish }] }));
  c.enqueue(new TextEncoder().encode("data: [DONE]\n\n")); c.close(); } }), { status: 200 });
/** Et svar, der dør midt i det hele (forbindelsen ryger) efter de givne tekstbidder. */
const broken = (texts = []) => new Response(new ReadableStream({ start(c) { for (const t of texts) c.enqueue(chunk({ choices: [{ delta: { content: t } }] })); },
  pull(c) { c.error(new Error("socket hang up")); } }), { status: 200 });
const limited = (s = "40") => new Response(`{"error":{"message":"Rate limit reached. Please try again in ${s}s.","code":"rate_limit_exceeded"}}`, { status: 429 });
const post = (body, ip = "5.5.5.5") => new Request("https://x.vercel.app/api/chat", { method: "POST",
  headers: { "Content-Type": "application/json", origin: ORIGIN, "x-forwarded-for": ip }, body: JSON.stringify(body) });
const MSG = [{ role: "system", content: "Du er JARVIS." }, { role: "user", content: "Mit firma hedder Success Cleaning." },
  { role: "assistant", content: "Noteret." }, { role: "user", content: "Hvad hedder mit firma?" }];
const host = (u) => new URL(u).host;

beforeEach(() => { for (const k of KEYS) delete process.env[k]; _resetBuckets(); resetHealth(); calls = []; process.env.GROQ_KEY = "groq-test"; });
afterEach(() => { for (const k of KEYS) delete process.env[k]; resetHealth(); });

// ---------------- Pris-firewall ----------------
test("firewall: standard er 0 kr., ingen betalte og ingen ubekræftede udbydere", () => {
  assert.deepEqual(policy({}), { budgetDkk: 0, allowPaid: false, allowUnverified: false, privateOnly: false });
  assert.equal(eligible("groq", { GROQ_KEY: "x" }).ok, true);
  assert.equal(eligible("groq", {}).ok, false);                                    // ingen nøgle
  assert.equal(eligible("cerebras", { CEREBRAS_KEY: "x" }).ok, false);             // gratis-status ikke bekræftet
  assert.equal(eligible("cerebras", { CEREBRAS_KEY: "x", AI_ALLOW_UNVERIFIED_FREE_PROVIDERS: "true" }).ok, true);
});

test("firewall: en betalt tjeneste bruges ALDRIG uden både tilladelse og budget", () => {
  const paid = { AI_CUSTOM_KEY: "k", AI_CUSTOM_URL: "https://api.dyr.example/v1", AI_CUSTOM_CLASS: "paid" };
  assert.equal(eligible("custom", paid).ok, false);
  assert.match(eligible("custom", paid).reason, /betalt/);
  assert.equal(eligible("custom", { ...paid, AI_ALLOW_PAID_PROVIDERS: "true" }).ok, false);          // tilladt, men budget 0
  assert.equal(eligible("custom", { ...paid, AI_MONTHLY_BUDGET_DKK: "100" }).ok, false);             // budget, men ikke tilladt
  assert.equal(eligible("custom", { ...paid, AI_ALLOW_PAID_PROVIDERS: "true", AI_MONTHLY_BUDGET_DKK: "100" }).ok, true);
  assert.equal(eligible("custom", { ...paid, AI_CUSTOM_CLASS: "" }).ok, true);                      // egen server = ingen pris pr. kald
});

test("firewall: betalt reserve bliver ikke brugt, selv når alle gratis modeller er travle", async () => {
  Object.assign(process.env, { AI_CUSTOM_KEY: "k", AI_CUSTOM_URL: "https://api.dyr.example/v1", AI_CUSTOM_CLASS: "paid" });
  fake(() => limited("40"));
  const r = await chat(post({ messages: MSG }));
  assert.equal(r.status, 429);
  assert.ok(calls.length > 0 && calls.every((c) => host(c.url) === "api.groq.com"));
});

test("firewall: OpenRouter må kun bruge gratis-modeller – en betalt model i miljøet ignoreres", () => {
  const env = { OPENROUTER_KEY: "k", OPENROUTER_MODEL: "anthropic/claude-opus" };
  assert.deepEqual(modelsFor("openrouter", "reasoning", env), ["openrouter/free"]);
  assert.deepEqual(modelsFor("openrouter", "reasoning", { ...env, OPENROUTER_MODEL: "google/gemma-4-31b-it:free" }), ["google/gemma-4-31b-it:free", "openrouter/free"]);
});

test("firewall: privat-tilstand springer udbydere over, der må træne på indholdet", () => {
  const env = { GROQ_KEY: "a", GEMINI_KEY: "b", MISTRAL_KEY: "c", AI_PRIVATE_ONLY: "true" };
  assert.deepEqual([...new Set(candidates({}, env).map((c) => c.provider))], ["groq"]);
});

test("egen server: kun https, og adressen bygges rigtigt", () => {
  assert.equal(providerUrl("custom", { AI_CUSTOM_URL: "http://1.2.3.4:11434" }), "");
  assert.equal(providerUrl("custom", { AI_CUSTOM_URL: "https://ai.min.dk/" }), "https://ai.min.dk/v1/chat/completions");
  assert.equal(providerUrl("custom", { AI_CUSTOM_URL: "https://ai.min.dk/v1" }), "https://ai.min.dk/v1/chat/completions");
});

// ---------------- Egenskaber ----------------
test("egenskaber: billeder kun til vision-modeller; JSON kun til udbydere med JSON-svar", () => {
  const env = { GROQ_KEY: "a", GEMINI_KEY: "b", MISTRAL_KEY: "c", OPENROUTER_KEY: "d" };
  const vis = candidates({ tier: "fast", images: true }, env);
  assert.deepEqual(vis.filter((c) => c.provider === "groq").map((c) => c.model), TIERS.vision);
  assert.deepEqual(vis.filter((c) => c.provider === "mistral").map((c) => c.model), ["mistral-small-latest", "mistral-large-latest"]);
  assert.ok(vis.some((c) => c.provider === "gemini"));
  assert.ok(!candidates({ json: true }, env).some((c) => c.provider === "openrouter"));
  assert.ok(candidates({}, env).some((c) => c.provider === "openrouter"));
});

test("rækkefølge: Groq først uden Mistral-nøgle; AI_PROVIDER_ORDER kan ændre den", () => {
  const env = { GROQ_KEY: "a", GEMINI_KEY: "b" };
  assert.equal(candidates({}, env)[0].provider, "groq");
  assert.equal(candidates({}, { ...env, AI_PROVIDER_ORDER: "gemini" })[0].provider, "gemini");
});

test("rækkefølge: Mistrals open source-model er hovedmodel, når MISTRAL_KEY er sat – Groq er reserven", () => {
  const env = { GROQ_KEY: "a", MISTRAL_KEY: "m" };
  const c = candidates({}, env);
  assert.deepEqual([c[0].provider, c[0].model], ["mistral", "mistral-large-latest"]);
  assert.ok(c.some((x) => x.provider === "groq"));
  assert.equal(candidates({ tier: "fast" }, env)[0].model, "mistral-small-latest");
  assert.ok(Object.values(PROVIDERS.mistral.tiers).flat().every((m) => /^mistral-(large|small)-latest$/.test(m)));   // kun Apache 2.0-modeller
});

test("NVIDIA: prøvetjeneste – kun med nøgle OG udtrykkelig tilladelse, og altid efter Mistral og Groq", () => {
  const env = { GROQ_KEY: "a", MISTRAL_KEY: "m", NVIDIA_KEY: "n" };
  assert.ok(!candidates({}, env).some((c) => c.provider === "nvidia"));
  const on = candidates({}, { ...env, AI_ALLOW_UNVERIFIED_FREE_PROVIDERS: "true" });
  const order = [...new Set(on.map((c) => c.provider))];
  assert.deepEqual(order.slice(0, 3), ["mistral", "groq", "nvidia"]);
  assert.equal(providerUrl("nvidia", env), "https://integrate.api.nvidia.com/v1/chat/completions");
  assert.ok(!candidates({}, { ...env, AI_ALLOW_UNVERIFIED_FREE_PROVIDERS: "true", AI_PRIVATE_ONLY: "true" }).some((c) => c.provider === "nvidia"));
});

test("Groq: modeller, der svarer 404, er fjernet fra listerne", () => {
  assert.ok(!Object.values(PROVIDERS.groq.tiers).flat().some((m) => /^llama-3\.(3-70b-versatile|1-8b-instant)$/.test(m)));
});

// ---------------- Automatisk skift mellem udbydere ----------------
test("skift: Groq har nået loftet → næste gratis udbyder svarer, og HELE samtalen følger med", async () => {
  process.env.MISTRAL_KEY = "mistral-test";
  process.env.AI_PROVIDER_ORDER = "groq,mistral";
  fake((url) => (host(url) === "api.mistral.ai" ? sse(["Success", " Cleaning"]) : limited("600")));
  const r = await chat(post({ messages: MSG }));
  assert.equal(r.status, 200);
  assert.match(r.headers.get("x-jarvis-model"), /^mistral:/);
  const txt = await r.text();
  assert.match(txt, /"text":"Success"/);
  const m = calls.find((c) => host(c.url) === "api.mistral.ai");
  assert.deepEqual(m.body.messages, MSG);                                           // systemtekst + historik uændret
  assert.equal(m.headers.Authorization, "Bearer mistral-test");                     // hver udbyder får KUN sin egen nøgle
  assert.ok(calls.filter((c) => host(c.url) === "api.groq.com").every((c) => c.headers.Authorization === "Bearer groq-test"));
  assert.equal(m.body.reasoning_effort, undefined);                                 // udbyder-forskelle udjævnes i adapteren
  delete process.env.AI_PROVIDER_ORDER;
});

test("skift: dagsloft (lang ventetid) huskes – næste besked går direkte til den ledige udbyder", async () => {
  process.env.GEMINI_KEY = "g";
  fake((url) => (host(url) === "api.groq.com" ? limited("3h2m") : sse(["ok"])));
  await (await chat(post({ messages: MSG }))).text();
  calls = [];
  const r = await chat(post({ messages: MSG }, "6.6.6.6"));
  await r.text();
  assert.equal(host(calls[0].url), "generativelanguage.googleapis.com");            // ingen spildte kald til Groq
  assert.equal(calls.length, 1);
});

test("skift: ugyldig nøgle hos én udbyder (401) → hele udbyderen springes over, ikke én model ad gangen", async () => {
  process.env.GEMINI_KEY = "g";
  fake((url) => (host(url) === "api.groq.com" ? new Response('{"error":{"message":"Invalid API Key"}}', { status: 401 }) : sse(["hej"])));
  const r = await chat(post({ messages: MSG }));
  assert.equal(r.status, 200);
  assert.equal(calls.filter((c) => host(c.url) === "api.groq.com").length, 1);
  assert.match(await r.text(), /"text":"hej"/);
});

test("skift: netværksfejl hos udbyderen → næste udbyder", async () => {
  process.env.GEMINI_KEY = "g";
  fake((url) => { if (host(url) === "api.groq.com") throw new TypeError("fetch failed"); return sse(["ok"]); });
  const r = await chat(post({ messages: MSG }));
  assert.equal(r.status, 200);
  assert.match(r.headers.get("x-jarvis-model"), /^gemini:/);
});

test("ingen udbyder sat op → klar fejl (nokey), ingen kald", async () => {
  delete process.env.GROQ_KEY;
  fake(() => sse(["x"]));
  const r = await chat(post({ messages: MSG }));
  assert.equal(r.status, 500);
  assert.equal((await r.json()).code, "nokey");
  assert.equal(calls.length, 0);
});

test("Groq mangler, men en anden gratis udbyder er sat op → chatten virker", async () => {
  delete process.env.GROQ_KEY; process.env.GEMINI_KEY = "g";
  fake(() => sse(["hej"]));
  const r = await chat(post({ messages: MSG }));
  assert.equal(r.status, 200);
});

// ---------------- Afbrudte svar ----------------
test("stream: svaret dør FØR der er kommet tekst → stille skift til næste model, teksten kommer én gang", async () => {
  let n = 0;
  fake(() => (++n === 1 ? broken() : sse(["Hele", " svaret"])));
  const r = await chat(post({ messages: MSG }));
  const txt = await r.text();
  assert.equal(calls.length, 2);
  assert.equal(calls[1].body.model, TIERS.reasoning[1]);
  assert.deepEqual(calls[1].body.messages, MSG);
  assert.equal((txt.match(/"text":"Hele"/g) || []).length, 1);
  assert.doesNotMatch(txt, /"error"/);
  const done = JSON.parse(txt.split("\n").find((l) => l.includes('"done"')).slice(5));
  assert.equal(done.done.model, TIERS.reasoning[1]);
  assert.equal(done.done.switched, 1);
});

test("stream: svaret dør EFTER der er kommet tekst → fejl til appen, aldrig 'færdig', ingen dobbelt tekst", async () => {
  fake(() => broken(["Halvt sv"]));
  const txt = await (await chat(post({ messages: MSG }))).text();
  assert.equal(calls.length, 1);                                                    // intet nyt forsøg (ville give dobbelt tekst)
  assert.match(txt, /"text":"Halvt sv"/);
  assert.match(txt, /"error":"Forbindelsen til AI-udbyderen blev afbrudt"/);
  assert.doesNotMatch(txt, /"done"/);
  assert.match(txt, /\[DONE\]/);                                                    // strømmen lukkes altid → ingen evig "tænker"
});

test("stream: tomt svar uden afslutning regnes som afbrudt → næste model", async () => {
  let n = 0;
  fake(() => (++n === 1 ? sse([], { finish: "" }) : sse(["ok"])));
  const txt = await (await chat(post({ messages: MSG }))).text();
  assert.equal(calls.length, 2);
  assert.match(txt, /"text":"ok"/);
});

test("stream: fejl-hændelse fra udbyderen før tekst → næste model; ugyldige bidder springes over", async () => {
  let n = 0;
  fake(() => (++n === 1
    ? new Response(new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode("data: {ikke json\n\n")); c.enqueue(chunk({ error: { message: "overloaded" } })); c.close(); } }), { status: 200 })
    : sse(["ok"])));
  const txt = await (await chat(post({ messages: MSG }))).text();
  assert.match(txt, /"text":"ok"/);
  assert.doesNotMatch(txt, /overloaded/);
});

test("stream: alle modeller dør før tekst → én fejl, strømmen lukkes", async () => {
  fake(() => broken());
  const txt = await (await chat(post({ messages: MSG }))).text();
  assert.equal(calls.length, TIERS.reasoning.length);
  assert.equal((txt.match(/"error"/g) || []).length, 1);
  assert.match(txt, /\[DONE\]/);
});

// ---------------- Helbred ----------------
test("helbred: ventetid med timer forstås; afbryderen sender en fejlende udbyder bagest", () => {
  assert.equal(retryAfterSeconds("Please try again in 2h3m4s."), 7384);
  assert.equal(retryAfterSeconds("Please try again in 7m12s."), 432);
  assert.equal(retryAfterSeconds("ingen tid"), 10);
  const list = [{ provider: "groq", model: "a" }, { provider: "gemini", model: "b" }];
  for (let i = 0; i < BREAKER.threshold; i++) noteFailure("groq", 1000);
  assert.deepEqual(orderByHealth(list, 2000).map((c) => c.provider), ["gemini", "groq"]);
  assert.deepEqual(orderByHealth(list, 1000 + BREAKER.openMs + 1).map((c) => c.provider), ["groq", "gemini"]);   // prøves igen efter pausen
});

test("helbred: mange brugere kan skrive samtidig uden at dele tilstand forkert", async () => {
  fake(() => sse(["svar"]));
  const rs = await Promise.all(Array.from({ length: 25 }, (_, i) => chat(post({ messages: MSG }, "10.0.0." + i))));
  const txts = await Promise.all(rs.map((r) => r.text()));
  assert.ok(rs.every((r) => r.status === 200));
  assert.ok(txts.every((t) => (t.match(/"text":"svar"/g) || []).length === 1 && /"done"/.test(t)));
});

// ---------------- AI-modelcenter ----------------
test("modelcenter: viser udbydere, politik og hvilende modeller – men aldrig nøgler", async () => {
  Object.assign(process.env, { GROQ_KEY: "hemmelig-groq-nøgle", CEREBRAS_KEY: "hemmelig-cerebras" });
  fake(() => limited("120"));
  await chat(post({ messages: MSG }));
  const r = await models(new Request("https://x/api/models", { method: "GET", headers: { origin: ORIGIN } }));
  assert.equal(r.status, 200);
  const raw = await r.text(); const j = JSON.parse(raw);
  assert.doesNotMatch(raw, /hemmelig/);
  assert.deepEqual(j.policy, { budgetDkk: 0, allowPaid: false, allowUnverified: false, privateOnly: false });
  const groq = j.providers.find((p) => p.id === "groq"), cer = j.providers.find((p) => p.id === "cerebras"), gem = j.providers.find((p) => p.id === "gemini");
  assert.equal(groq.enabled, true);
  assert.ok(groq.cooling.length >= 1 && groq.cooling[0].seconds > 60);
  assert.equal(cer.configured, true); assert.equal(cer.enabled, false); assert.match(cer.reason, /ikke bekræftet/);
  assert.equal(gem.configured, false);
  assert.deepEqual(gatewayState({}).providers.filter((p) => p.enabled), []);
});

test("modelcenter: fremmede hjemmesider afvises", async () => {
  const r = await models(new Request("https://x/api/models", { method: "GET", headers: { origin: "https://evil.example" } }));
  assert.equal(r.status, 403);
});

test("kvote fra udbyderens headers huskes pr. udbyder og vises i status", async () => {
  const P = await import("../api/_providers.js");
  P.resetHealth();
  const H = (o) => ({ get: (k) => (k in o ? String(o[k]) : null) });
  assert.equal(P.noteQuota("groq", "m", H({}), 0), false);
  assert.equal(P.noteQuota("groq", "openai/gpt-oss-120b", H({ "x-ratelimit-remaining-requests": 87, "x-ratelimit-limit-requests": 100 }), 1000), true);
  assert.deepEqual(P.quotaOf("groq", 61_000), { model: "openai/gpt-oss-120b", remaining: 87, limit: 100, ageSeconds: 60 });
  assert.equal(P.quotaOf("groq", 1000 + 7 * 3600 * 1000), null);                      // for gammel til at vise
  assert.equal(P.noteQuota("mistral", "x", H({ "x-ratelimit-remaining": "abc", "x-ratelimit-limit": 5 })), false);
  const st = P.gatewayState({ GROQ_KEY: "k" }, 2000);
  assert.equal(st.providers.find((p) => p.id === "groq").quota.remaining, 87);
  P.resetHealth();
  assert.equal(P.quotaOf("groq"), null);
});
