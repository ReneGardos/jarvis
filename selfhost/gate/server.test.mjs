import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { createServer, keyOk, originAllowed, prepare, config } from "./server.mjs";

const KEY = "k".repeat(40);
let fake, gate, base, lastBody;
test.before(async () => {
  fake = http.createServer(async (req, res) => {
    let b = ""; for await (const c of req) b += c;
    if (req.url === "/api/tags") { res.writeHead(200, { "Content-Type": "application/json" }); return res.end(JSON.stringify({ models: [{ name: "gemma4:e4b", size: 1 }] })); }
    if (req.url === "/v1/models") { res.writeHead(200, { "Content-Type": "application/json" }); return res.end(JSON.stringify({ data: [{ id: "gemma4:e4b" }] })); }
    lastBody = { ...JSON.parse(b), origin: req.headers.origin };
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    res.write('data: {"choices":[{"delta":{"content":"Hej"}}]}\n\n');
    setTimeout(() => { res.write('data: {"choices":[{"delta":{"content":" René"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n'); res.end(); }, 30);
  }).listen(0);
  const op = fake.address().port;
  gate = createServer(config({ JARVIS_AI_KEY: KEY, OLLAMA_URL: `http://127.0.0.1:${op}`, JARVIS_MODEL: "gemma4:e4b", JARVIS_VISION_MODEL: "gemma4:e4b" })).listen(0);
  base = `http://127.0.0.1:${gate.address().port}`;
});
test.after(() => { fake.close(); gate.close(); });
const auth = { Authorization: `Bearer ${KEY}`, "Content-Type": "application/json" };

test("nøglen tjekkes, og en svag nøgle lukker alt", () => {
  assert.equal(keyOk(`Bearer ${KEY}`, KEY), true); assert.equal(keyOk("Bearer forkert", KEY), false);
  assert.equal(keyOk(undefined, KEY), false); assert.equal(keyOk("Bearer kort", "kort"), false);
});
test("kun Jarvis' adresser må kalde fra en browser", () => {
  const l = config({}).origins;
  assert.ok(originAllowed("https://renegardos.github.io", l)); assert.ok(originAllowed("http://localhost:8791", l));
  assert.equal(originAllowed("https://ond.example", l), false); assert.equal(originAllowed("http://localhost.ond.dk", l), false);
});
test("prepare vælger model og fjerner ukendte felter", () => {
  const cfg = { model: "m", vision: "v" };
  assert.equal(prepare({ messages: [{ role: "user", content: "x" }], tier: "fast", reasoning_effort: "low" }, cfg).body.model, "m");
  assert.equal(prepare({ messages: [{ role: "user", content: [{ type: "image_url", image_url: { url: "data:" } }] }] }, cfg).body.model, "v");
  assert.equal(prepare({ messages: [] }, { model: "" }).error.includes("standardmodel"), true);
  assert.equal(prepare({ messages: [{ role: "user", content: "x" }], tier: "fast" }, cfg).body.tier, undefined);
});
test("/health svarer uden nøgle, alt andet kræver nøgle", async () => {
  assert.equal((await fetch(base + "/health")).status, 200);
  assert.equal((await fetch(base + "/v1/info")).status, 401);
  const info = await (await fetch(base + "/v1/info", { headers: auth })).json();
  assert.equal(info.model, "gemma4:e4b"); assert.equal(info.ollama, true);
});
test("chat streames igennem, Origin fjernes før Ollama, og CORS sættes for Jarvis", async () => {
  const r = await fetch(base + "/v1/chat/completions", { method: "POST", headers: { ...auth, Origin: "https://renegardos.github.io" }, body: JSON.stringify({ model: "auto", stream: true, messages: [{ role: "user", content: "hej" }] }) });
  assert.equal(r.status, 200); assert.equal(r.headers.get("access-control-allow-origin"), "https://renegardos.github.io");
  const t = await r.text(); assert.match(t, /Hej/); assert.match(t, /René/); assert.match(t, /\[DONE\]/);
  assert.equal(lastBody.model, "gemma4:e4b"); assert.equal(lastBody.origin, undefined);
});
test("fremmede browseradresser afvises, også med nøgle", async () => {
  const r = await fetch(base + "/v1/chat/completions", { method: "POST", headers: { ...auth, Origin: "https://ond.example" }, body: "{}" });
  assert.equal(r.status, 403);
  const p = await fetch(base + "/v1/chat/completions", { method: "OPTIONS", headers: { Origin: "https://renegardos.github.io", "Access-Control-Request-Method": "POST" } });
  assert.equal(p.status, 204); assert.match(p.headers.get("access-control-allow-headers"), /Authorization/);
});
test("ugyldig forespørgsel og for stor krop", async () => {
  assert.equal((await fetch(base + "/v1/chat/completions", { method: "POST", headers: auth, body: "ikke json" })).status, 400);
  assert.equal((await fetch(base + "/v1/chat/completions", { method: "POST", headers: auth, body: JSON.stringify({ messages: [] }) })).status, 400);
  assert.equal((await fetch(base + "/hemmelig", { headers: auth })).status, 404);
});

// ---------- Stemme (VoiceStudio) ----------
import { voiceRequest } from "./server.mjs";
test("voiceRequest: dansk som standard, grænser for fart og længde", () => {
  const v = voiceRequest({ input: "  Hej   René ", speed: 9 }).body;
  assert.deepEqual(v, { model: "omnivoice", input: "Hej René", voice: "default", speed: 1.3, language: "da", response_format: "mp3" });
  assert.equal(voiceRequest({ text: "Hi", language: "en", voice: "abc" }).body.language, "en");
  assert.ok(voiceRequest({ input: "" }).error); assert.ok(voiceRequest({ input: "x".repeat(1501) }).error);
  assert.equal(voiceRequest({ input: "x", language: "dk; rm -rf" }).body.language, "da");
});

test("stemmen: tale, klon og info går videre til VoiceStudio med serverens nøgle", async () => {
  const seen = [];
  const vs = http.createServer(async (req, res) => {
    const chunks = []; for await (const c of req) chunks.push(c);
    seen.push({ url: req.url, auth: req.headers.authorization, ct: req.headers["content-type"], body: Buffer.concat(chunks) });
    if (req.url === "/v1/audio/voices") { res.writeHead(200, { "Content-Type": "application/json" }); return res.end(JSON.stringify({ voices: [{ voice_id: "v1", name: "René" }] })); }
    if (req.url === "/v1/audio/speech") { res.writeHead(200, { "Content-Type": "audio/mpeg" }); return res.end(Buffer.from([0xff, 0xfb, 1, 2])); }
    if (req.url === "/v1/voices/add") { res.writeHead(200, { "Content-Type": "application/json" }); return res.end(JSON.stringify({ voice_id: "ny-stemme" })); }
    res.writeHead(404); res.end();
  }).listen(0);
  const g = createServer(config({ JARVIS_AI_KEY: KEY, VOICE_URL: `http://127.0.0.1:${vs.address().port}/` })).listen(0);
  const b = `http://127.0.0.1:${g.address().port}`;
  try {
    const info = await (await fetch(b + "/v1/voice/info", { headers: auth })).json();
    assert.deepEqual(info, { ok: true, voices: [{ id: "v1", name: "René" }] });
    const sp = await fetch(b + "/v1/voice/speech", { method: "POST", headers: { ...auth, Origin: "https://renegardos.github.io" }, body: JSON.stringify({ input: "Hej René", voice: "v1" }) });
    assert.equal(sp.status, 200); assert.equal(sp.headers.get("content-type"), "audio/mpeg");
    assert.equal(sp.headers.get("access-control-allow-origin"), "https://renegardos.github.io");
    assert.equal((await sp.arrayBuffer()).byteLength, 4);
    const sent = JSON.parse(seen.find((x) => x.url === "/v1/audio/speech").body);
    assert.equal(sent.voice, "v1"); assert.equal(sent.language, "da");
    assert.equal(seen[0].auth, `Bearer ${KEY}`);
    const fd = new FormData(); fd.append("name", "René"); fd.append("files", new Blob([new Uint8Array(100)], { type: "audio/wav" }), "r.wav");
    const cl = await fetch(b + "/v1/voice/clone", { method: "POST", headers: { Authorization: `Bearer ${KEY}` }, body: fd });
    assert.deepEqual(await cl.json(), { voice_id: "ny-stemme" });
    assert.match(seen.at(-1).ct, /^multipart\/form-data; boundary=/);
    assert.equal((await fetch(b + "/v1/voice/speech", { method: "POST", body: "{}" })).status, 401);   // uden nøgle
  } finally { vs.close(); g.close(); }
});

test("stemmen: uden --voice svarer serveren ærligt 503", async () => {
  const r = await fetch(base + "/v1/voice/speech", { method: "POST", headers: auth, body: JSON.stringify({ input: "Hej" }) });
  assert.equal(r.status, 503); assert.equal((await r.json()).code, "no_voice");
});
