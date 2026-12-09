import test from "node:test";
import assert from "node:assert/strict";
import { cloneOwnVoice, ownSpeech, ownVoiceInfo, ownVoiceProfile, ownVoiceReady, ownVoiceStatus, speechBody, _resetOwnVoice } from "../own-voice.js";

const mem = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; };
globalThis.localStorage = mem();
const cfg = { url: "https://1-2-3-4.sslip.io", key: "k".repeat(64) };

test("speechBody: dansk, kort, standardstemme", () => {
  assert.deepEqual(speechBody("  Hej   René ", {}), { input: "Hej René", voice: "default", speed: 1, language: "da" });
  assert.equal(speechBody("x".repeat(3000)).input.length, 1500);
  assert.equal(speechBody("Hi", { lang: "en", voice: "v9" }).voice, "v9");
});

test("ownSpeech: kalder din server med nøglen og returnerer lyden", async () => {
  _resetOwnVoice();
  let seen;
  const fetchFn = async (url, init) => { seen = { url, init }; return new Response(new Uint8Array(500), { status: 200, headers: { "Content-Type": "audio/mpeg" } }); };
  const b = await ownSpeech("Hej", { cfg, fetchFn, voice: "v1" });
  assert.equal(b.size, 500);
  assert.equal(seen.url, "https://1-2-3-4.sslip.io/v1/voice/speech");
  assert.equal(seen.init.headers.Authorization, "Bearer " + "k".repeat(64));
  assert.equal(JSON.parse(seen.init.body).voice, "v1");
});

test("ownSpeech: uden stemme på serveren → null, og der ventes før næste forsøg", async () => {
  _resetOwnVoice();
  const fetchFn = async () => new Response(JSON.stringify({ code: "no_voice" }), { status: 503 });
  assert.equal(await ownSpeech("Hej", { cfg, fetchFn }), null);
  assert.equal(ownVoiceStatus().down, true); assert.match(ownVoiceStatus().lastError, /ikke slået til/);
  assert.equal(ownVoiceReady(cfg), false);
  assert.equal(await ownSpeech("Hej", { cfg: null }), null);
  _resetOwnVoice();
});

test("klon: sender lydklippet og husker stemmen", async () => {
  _resetOwnVoice();
  let seen;
  const fetchFn = async (url, init) => { seen = { url, init }; return new Response(JSON.stringify({ voice_id: "ny" }), { status: 200 }); };
  await assert.rejects(cloneOwnVoice(new Blob([new Uint8Array(10)]), { cfg, fetchFn }), /for kort/);
  const v = await cloneOwnVoice(new Blob([new Uint8Array(50_000)], { type: "audio/wav" }), { cfg, fetchFn, name: "Renés stemme" });
  assert.equal(v.id, "ny"); assert.equal(ownVoiceProfile().name, "Renés stemme");
  assert.equal(seen.url, "https://1-2-3-4.sslip.io/v1/voice/clone");
  assert.equal(seen.init.body.get("labels"), '{"language":"da"}');
  assert.equal(seen.init.body.get("files").name, "stemme.wav");
  await assert.rejects(cloneOwnVoice(new Blob([new Uint8Array(50_000)]), { cfg: null }), /Egen AI-server/);
});

test("info: fortæller ærligt, når stemmen ikke er slået til", async () => {
  const r = await ownVoiceInfo({ cfg, fetchFn: async () => new Response(JSON.stringify({ code: "no_voice" }), { status: 503 }) });
  assert.deepEqual(r, { ok: false, error: "no_voice" });
  const ok = await ownVoiceInfo({ cfg, fetchFn: async () => new Response(JSON.stringify({ ok: true, voices: [{ id: "v1", name: "René" }] }), { status: 200 }) });
  assert.equal(ok.voices[0].id, "v1");
});
