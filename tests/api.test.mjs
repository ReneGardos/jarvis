// Tests af Vercel-funktionerne (api/). Kører de rigtige handlere mod en falsk Groq – ingen netværk, ingen rigtig nøgle.
// Kør: node --test tests/
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import chat, { pickCandidates, TIERS, groqPayload } from "../api/chat.js";
import stt from "../api/stt.js";
import { allowedOrigin, hit, validateMessages, _resetBuckets, LIMITS } from "../api/_guard.js";

const ORIGIN = "https://renegardos.github.io";
let calls = [];
function fakeGroq(responder) {
  globalThis.fetch = async (url, init) => {
    calls.push({ url, body: init.body, headers: init.headers });
    return responder(url, init);
  };
}
const sse = (texts) => new Response(new ReadableStream({
  start(c) { const e = new TextEncoder(); for (const t of texts) c.enqueue(e.encode(`data: ${JSON.stringify({ choices: [{ delta: { content: t } }] })}\n\n`)); c.enqueue(e.encode("data: [DONE]\n\n")); c.close(); },
}), { status: 200, headers: { "Content-Type": "text/event-stream" } });

const post = (body, { origin = ORIGIN, ip = "1.2.3.4", path = "/api/chat" } = {}) =>
  new Request("https://x.vercel.app" + path, { method: "POST", headers: { "Content-Type": "application/json", origin, "x-forwarded-for": ip }, body: JSON.stringify(body) });

beforeEach(() => { _resetBuckets(); calls = []; process.env.GROQ_KEY = "test-key"; fakeGroq(() => sse(["Hej", " René"])); });

test("origin-allowlist: egne adresser ja, fremmede nej", () => {
  assert.ok(allowedOrigin("https://renegardos.github.io"));
  assert.ok(allowedOrigin("http://localhost:8765"));
  assert.ok(allowedOrigin("https://jarvis-ai-steel-delta.vercel.app"));
  assert.ok(!allowedOrigin("https://evil.example"));
  assert.ok(!allowedOrigin("https://renegardos.github.io.evil.example"));
  assert.ok(!allowedOrigin(""));
  assert.ok(allowedOrigin("https://min.app", { ALLOWED_ORIGINS: "https://min.app" }));
});

test("chat: fremmed hjemmeside afvises med 403 og når aldrig Groq", async () => {
  const r = await chat(post({ messages: [{ role: "user", content: "hej" }] }, { origin: "https://evil.example" }));
  assert.equal(r.status, 403);
  assert.equal(calls.length, 0);
  assert.equal(r.headers.get("access-control-allow-origin"), null);
});

test("chat: preflight og forkert metode", async () => {
  const pre = await chat(new Request("https://x/api/chat", { method: "OPTIONS", headers: { origin: ORIGIN } }));
  assert.equal(pre.status, 204);
  assert.equal(pre.headers.get("access-control-allow-origin"), ORIGIN);
  const get = await chat(new Request("https://x/api/chat", { method: "GET", headers: { origin: ORIGIN } }));
  assert.equal(get.status, 405);
});

test("chat: gyldig forespørgsel streamer tekst", async () => {
  const r = await chat(post({ messages: [{ role: "user", content: "hej" }] }));
  assert.equal(r.status, 200);
  const txt = await r.text();
  assert.match(txt, /"text":"Hej"/);
  assert.match(txt, /\[DONE\]/);
  assert.equal(r.headers.get("x-jarvis-model"), TIERS.reasoning[0]);
});

test("chat: klienten kan ikke vælge en vilkårlig model eller sprænge loftet", async () => {
  await chat(post({ messages: [{ role: "user", content: "hej" }], model: "dyr/hemmelig-model", max_tokens: 999999, temperature: 9 }));
  const sent = JSON.parse(calls[0].body);
  assert.equal(sent.model, TIERS.reasoning[0]);
  assert.equal(sent.max_tokens, LIMITS.maxTokens);
  assert.equal(sent.temperature, 1.5);
});

test("chat: niveau 'fast' og fallback når en model mangler", async () => {
  let n = 0;
  fakeGroq(() => (++n === 1 ? new Response('{"error":{"code":"model_not_found"}}', { status: 404 }) : sse(["ok"])));
  const r = await chat(post({ messages: [{ role: "user", content: "hej" }], tier: "fast" }));
  assert.equal(r.status, 200);
  assert.equal(JSON.parse(calls[0].body).model, TIERS.fast[0]);
  assert.equal(JSON.parse(calls[1].body).model, TIERS.fast[1]);
});

test("chat: travl model (429/413) → næste model med egen kvote", async () => {
  let n = 0;
  fakeGroq(() => (++n === 1 ? new Response('{"error":{"message":"Rate limit reached ... tokens per minute (TPM)"}}', { status: 429 })
    : n === 2 ? new Response('{"error":{"message":"Request too large for model"}}', { status: 413 }) : sse(["ok"])));
  const r = await chat(post({ messages: [{ role: "user", content: "hej" }] }));
  assert.equal(r.status, 200);
  assert.deepEqual(calls.map((c) => JSON.parse(c.body).model), TIERS.reasoning.slice(0, 3));
});

test("chat: alle modeller travle → 429 med venlig besked", async () => {
  fakeGroq(() => new Response('{"error":{"code":"rate_limit_exceeded"}}', { status: 429 }));
  const r = await chat(post({ messages: [{ role: "user", content: "hej" }] }));
  assert.equal(r.status, 429);
  assert.equal((await r.json()).code, "busy");
});

test("chat: gpt-oss får lavt tænkeniveau som standard; andre modeller får det ikke", () => {
  const base = { messages: [], temperature: 0.4, max_tokens: 100 };
  assert.equal(groqPayload("openai/gpt-oss-120b", base).reasoning_effort, "low");
  assert.equal(groqPayload("openai/gpt-oss-120b", { ...base, effort: "high" }).reasoning_effort, "high");
  assert.equal(groqPayload("openai/gpt-oss-120b", { ...base, effort: "max" }).reasoning_effort, "low");
  assert.equal(groqPayload("llama-3.1-8b-instant", base).reasoning_effort, undefined);
});

test("chat: tankegang og afslutning sendes som egne hændelser", async () => {
  fakeGroq(() => new Response(new ReadableStream({ start(c) { const e = new TextEncoder();
    c.enqueue(e.encode(`data: ${JSON.stringify({ choices: [{ delta: { reasoning: "Overvejer" } }] })}\n\n`));
    c.enqueue(e.encode(`data: ${JSON.stringify({ choices: [{ delta: { content: "Svar" } }] })}\n\n`));
    c.enqueue(e.encode(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: "length" }] })}\n\n`));
    c.close(); } }), { status: 200 }));
  const txt = await (await chat(post({ messages: [{ role: "user", content: "hej" }] }))).text();
  assert.match(txt, /"think":"Overvejer"/);
  assert.match(txt, /"text":"Svar"/);
  assert.match(txt, /"finish":"length"/);
});

test("chat: billeder sendes altid til en vision-model", () => {
  assert.deepEqual(pickCandidates({ tier: "fast", images: true }), TIERS.vision);
  assert.deepEqual(pickCandidates({ tier: "vision", images: false }), TIERS.reasoning);
});

test("chat: validering afviser ugyldige roller, for mange beskeder og for lange tekster", async () => {
  for (const body of [
    { messages: [] },
    { messages: [{ role: "tool", content: "x" }] },
    { messages: Array.from({ length: 81 }, () => ({ role: "user", content: "x" })) },
    { messages: [{ role: "user", content: "x".repeat(60001) }] },
    { messages: [{ role: "user", content: [{ type: "image_url", image_url: { url: "javascript:alert(1)" } }] }] },
  ]) {
    const r = await chat(post(body));
    assert.equal(r.status, 400, JSON.stringify(body).slice(0, 80));
  }
  assert.equal(calls.length, 0);
});

test("validering accepterer tekst + billede", () => {
  const v = validateMessages([{ role: "user", content: [{ type: "text", text: "Hvad er det?" }, { type: "image_url", image_url: { url: "data:image/jpeg;base64,/9j/4AAQ" } }] }]);
  assert.equal(v.error, undefined);
  assert.equal(v.images, 1);
});

test("rate limiting: 31. kald inden for et minut afvises med 429 og Retry-After", async () => {
  for (let i = 0; i < 30; i++) assert.equal((await chat(post({ messages: [{ role: "user", content: "x" }] }))).status, 200);
  const r = await chat(post({ messages: [{ role: "user", content: "x" }] }));
  assert.equal(r.status, 429);
  assert.ok(Number(r.headers.get("retry-after")) >= 1);
  // en anden IP er upåvirket
  assert.equal((await chat(post({ messages: [{ role: "user", content: "x" }] }, { ip: "9.9.9.9" }))).status, 200);
});

test("rate limiter: vinduet glider", () => {
  const L = [{ n: 2, ms: 1000 }];
  assert.ok(hit("k", L, 0).ok); assert.ok(hit("k", L, 10).ok);
  assert.ok(!hit("k", L, 20).ok);
  assert.ok(hit("k", L, 1015).ok);
});

test("chat: manglende nøgle giver 500 uden at kalde Groq", async () => {
  delete process.env.GROQ_KEY;
  const r = await chat(post({ messages: [{ role: "user", content: "hej" }] }));
  assert.equal(r.status, 500);
  assert.equal(calls.length, 0);
});

// ---------------- STT ----------------
const audio = (bytes, { ct = "audio/webm;codecs=opus", origin = ORIGIN, lang = "da" } = {}) =>
  new Request(`https://x/api/stt?lang=${lang}`, { method: "POST", headers: { "Content-Type": ct, origin, "x-forwarded-for": "5.5.5.5" }, body: new Uint8Array(bytes) });

test("stt: transskriberer gyldig lyd og validerer sprog", async () => {
  fakeGroq(() => new Response(JSON.stringify({ text: " Hej Jarvis " }), { status: 200 }));
  const r = await stt(audio(2000, { lang: "klingon" }));
  assert.equal(r.status, 200);
  const j0 = await r.json(); assert.equal(j0.text, "Hej Jarvis"); assert.equal(j0.model, "whisper-large-v3"); assert.equal(j0.q.kept, 10);
  const fd = calls[0].body;
  assert.equal(fd.get("language"), "da"); // ukendt sprog → dansk
  assert.equal(fd.get("model"), "whisper-large-v3");   // fuld model: langt bedre til dansk end turbo
  assert.match(fd.get("prompt"), /Success Cleaning/);
});

test("stt: ordliste fra appen, reservemodel ved hastighedsgrænse og filter mod spøgelsestekster", async () => {
  let n = 0;
  fakeGroq(() => (++n === 1 ? new Response("{}", { status: 429 })
    : new Response(JSON.stringify({ text: "x", segments: [
      { text: " Opret en opgave til Mette", no_speech_prob: 0.01, avg_logprob: -0.2 },
      { text: " Undertekster af Ib Thomsen", no_speech_prob: 0.2, avg_logprob: -0.3 },
      { text: " øh", no_speech_prob: 0.9, avg_logprob: -1.0 }] }), { status: 200 })));
  const req = new Request("https://x/api/stt?lang=da&prompt=" + encodeURIComponent("Mette Hansen, Byg ApS <script>"),
    { method: "POST", headers: { "Content-Type": "audio/webm", origin: ORIGIN, "x-forwarded-for": "5.5.5.6" }, body: new Uint8Array(3000) });
  const r = await stt(req);
  const j1 = await r.json(); assert.equal(j1.text, "Opret en opgave til Mette"); assert.equal(j1.model, "whisper-large-v3-turbo");
  assert.deepEqual(j1.q, { sec: 0, segs: 3, raw: 1, kept: 25, logprob: -0.5, nospeech: 0.37, tries: 1, used: "ordliste" });   // kun tal – aldrig selve teksten
  assert.equal(calls.length, 2);
  assert.match(calls[1].body.get("prompt"), /Mette Hansen, Byg ApS  ?script/);
  assert.doesNotMatch(calls[1].body.get("prompt"), /</);
});

test("stt: kendte danske hallucinationer genkendes, almindelig tale gør ikke", async () => {
  const { isGhost } = await import("../api/stt.js");
  for (const g of ["Undertekster af Ib Thomsen", "Danske tekster af Amara.org", "Tekstning af Nordisk Film", "Tak fordi du så med.", "♪", "...", "Thanks for watching!"]) assert.ok(isGhost(g), g);
  for (const t of ["Tak", "Hvad skal jeg i dag?", "Tekst en besked til Mette", "Thank you", "Musikken skal være lavere"]) assert.ok(!isGhost(t), t);
});

test("stt: prompten er en naturlig dansk sætning, og en gentagelse af den smides væk", async () => {
  const { buildPrompt, echoesPrompt } = await import("../api/stt.js");
  const p = buildPrompt("da", "Mette Hansen");
  assert.match(p, /^Hej Jarvis\. Det er René\./); assert.match(p, /Mette Hansen$/);
  assert.ok(echoesPrompt("Hej Jarvis, det er René. Vi taler dansk om rengøring.", p));
  assert.ok(!echoesPrompt("Lav en faktura til Mette Hansen på fire timer", p));
  assert.ok(!echoesPrompt("Hej Jarvis", p));
});

test("stt: tvivlsom udskrift høres igen uden ordlisten, og den bedste beholdes", async () => {
  const { tooDense, doubtful, pickBetter } = await import("../api/stt.js");
  assert.ok(tooDense("x".repeat(58), 2.1));                       // 58 tegn på 2,1 sek. kan ingen nå at sige
  assert.ok(!tooDense("x".repeat(86), 9.8)); assert.ok(!tooDense("Hej Jarvis", 0.8)); assert.ok(!tooDense("hvad som helst", 0));
  const seg = (text, lp) => ({ text, avg_logprob: lp, no_speech_prob: 0 });
  assert.ok(doubtful({ duration: 3, segments: [seg(" Lav en faktura", -0.67)] }, "Lav en faktura"));
  assert.ok(!doubtful({ duration: 3, segments: [seg(" Lav en faktura", -0.1)] }, "Lav en faktura"));
  assert.ok(!doubtful({ duration: 3, segments: [] }, ""));
  const a = { text: "Hej Jarvis, det er rengøring hos Success Cleaning i dag", data: { duration: 3, segments: [seg("a", -0.7)] } };
  assert.equal(pickBetter(a, { text: "Hvad er klokken i Odense lige nu", data: { duration: 3, segments: [seg("b", -0.2)] } }), "b");
  assert.equal(pickBetter(a, { text: "noget helt tredje", data: { duration: 3, segments: [seg("b", -0.9)] } }), "a");
  assert.equal(pickBetter(a, { text: "", data: {} }), "a");

  // hele vejen: første svar er usikkert og præget af ordlisten → andet kald (uden prompt) vinder
  let n = 0;
  fakeGroq(() => new Response(JSON.stringify(++n === 1
    ? { duration: 3.2, text: "x", segments: [seg(" Hej Jarvis, vi taler om fakturaer hos Success Cleaning", -0.7)] }
    : { duration: 3.2, text: "y", segments: [seg(" Hvornår kommer maleren i morgen?", -0.15)] }), { status: 200 }));
  const j = await (await stt(audio(3000))).json();
  assert.equal(j.text, "Hvornår kommer maleren i morgen?");
  assert.equal(calls.length, 2);
  assert.ok(calls[0].body.get("prompt")); assert.equal(calls[1].body.get("prompt"), null);
  assert.equal(j.q.tries, 2); assert.equal(j.q.used, "uden");

  // sikker udskrift: kun ét kald
  _resetBuckets(); calls = [];
  fakeGroq(() => new Response(JSON.stringify({ duration: 3, text: "x", segments: [seg(" Lav en faktura til Mette", -0.1)] }), { status: 200 }));
  const k = await (await stt(audio(3000))).json();
  assert.equal(k.text, "Lav en faktura til Mette"); assert.equal(calls.length, 1); assert.equal(k.q.tries, 1);

  // begge forsøg har mere tekst, end lyden kan rumme, og lav sikkerhed → hellere tom tekst end noget forkert
  _resetBuckets(); calls = [];
  fakeGroq(() => new Response(JSON.stringify({ duration: 1, text: "x", segments: [seg(" " + "ord ".repeat(20), -0.8)] }), { status: 200 }));
  const m = await (await stt(audio(3000))).json();
  assert.equal(m.text, ""); assert.equal(calls.length, 2);

  // andet kald fejler → første svar bruges stadig
  _resetBuckets(); calls = []; n = 0;
  fakeGroq(() => (++n === 1 ? new Response(JSON.stringify({ duration: 3, text: "x", segments: [seg(" Ring til Mette", -0.6)] }), { status: 200 }) : new Response("{}", { status: 400 })));
  const o = await (await stt(audio(3000))).json();
  assert.equal(o.text, "Ring til Mette"); assert.equal(o.q.tries, 1);
});

test("stt: afviser fremmed origin, ikke-lyd og for store filer", async () => {
  assert.equal((await stt(audio(2000, { origin: "https://evil.example" }))).status, 403);
  assert.equal((await stt(audio(2000, { ct: "text/html" }))).status, 415);
  assert.equal((await stt(audio(10 * 1024 * 1024 + 1))).status, 413);
  assert.equal(calls.length, 0);
});

test("stt: for lidt lyd giver tom tekst uden Groq-kald", async () => {
  const r = await stt(audio(100));
  assert.deepEqual(await r.json(), { text: "" });
  assert.equal(calls.length, 0);
});

import { retryAfterSeconds, orderByCooldown, _resetCooldown } from "../api/chat.js";
const limited = (s = "6.0525") => new Response(`{"error":{"message":"Rate limit reached for model openai/gpt-oss-120b … Please try again in ${s}s.","type":"tokens","code":"rate_limit_exceeded"}}`, { status: 429 });

test("rate limit: ventetid læses fra Groqs besked og Retry-After", () => {
  assert.equal(retryAfterSeconds("Please try again in 6.0525s."), 6.0525);
  assert.equal(retryAfterSeconds("Please try again in 1m2.5s."), 62.5);
  assert.equal(retryAfterSeconds("try again in 450ms"), 0.45);
  assert.equal(retryAfterSeconds("", "3"), 3);
});

test("rate limit: skifter til næste model, og husker hvem der har travlt", async () => {
  _resetCooldown();
  fakeGroq((url, init) => (JSON.parse(init.body).model === "openai/gpt-oss-120b" ? limited() : sse(["ok"])));
  const r = await chat(post({ messages: [{ role: "user", content: "hej" }] }));
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("x-jarvis-model"), TIERS.reasoning[1]);
  // næste kald springer den travle model over fra start
  calls = [];
  await chat(post({ messages: [{ role: "user", content: "igen" }] }, { ip: "9.9.9.9" }));
  assert.equal(JSON.parse(calls[0].body).model, TIERS.reasoning[1]);
  assert.deepEqual(orderByCooldown(TIERS.reasoning).slice(-1), ["openai/gpt-oss-120b"]);
  _resetCooldown();
});

test("rate limit: alle travle → venlig dansk besked med Retry-After (ingen rå Groq-fejl)", async () => {
  _resetCooldown();
  fakeGroq(() => limited("30"));
  const r = await chat(post({ messages: [{ role: "user", content: "hej" }] }));
  assert.equal(r.status, 429);
  assert.equal(r.headers.get("retry-after"), "30");
  const j = await r.json();
  assert.match(j.error, /travle lige nu – prøv igen om 30 sekunder/);
  assert.doesNotMatch(JSON.stringify(j), /org_|Upgrade/);
  assert.equal(calls.length, TIERS.reasoning.length);       // ingen vente-runde når ventetiden er lang
  _resetCooldown();
});

test("rate limit: kort ventetid → venter og prøver igen", async () => {
  _resetCooldown();
  let n = 0;
  fakeGroq(() => (++n <= TIERS.reasoning.length ? limited("0.2") : sse(["efter pause"])));
  const r = await chat(post({ messages: [{ role: "user", content: "hej" }] }));
  assert.equal(r.status, 200);
  assert.match(await r.text(), /efter pause/);
  _resetCooldown();
});

test("rate limit: Gemini bruges som reserve, når nøglen er sat", async () => {
  _resetCooldown();
  process.env.GEMINI_KEY = "g-test";
  fakeGroq((url) => (String(url).includes("generativelanguage") ? sse(["fra gemini"]) : limited("40")));
  const r = await chat(post({ messages: [{ role: "user", content: "hej" }] }));
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("x-jarvis-model"), "gemini:gemini-flash-latest");
  const g = calls.find((c) => String(c.url).includes("generativelanguage"));
  assert.ok(g);
  delete process.env.GEMINI_KEY; _resetCooldown();
});

// ---------------- TTS ----------------
import tts, { cleanText, pcmToWav, MAX_TEXT, plan, providers, ssml, VOICES } from "../api/tts.js";
const say = (body, { origin = ORIGIN, ip = "7.7.7.7" } = {}) => new Request("https://x/api/tts", { method: "POST", headers: { "Content-Type": "application/json", origin, "x-forwarded-for": ip }, body: JSON.stringify(body) });
const TTS_KEYS = ["GEMINI_KEY", "ELEVENLABS_API_KEY", "ELEVENLABS_VOICE_ID", "AZURE_SPEECH_KEY", "AZURE_SPEECH_REGION"];
const noVoiceKeys = () => { for (const k of TTS_KEYS) delete process.env[k]; };

test("tts: tekst renses, PCM pakkes som gyldig WAV", () => {
  assert.equal(cleanText("**Hej** René! Se https://x.dk/a og ```js\nkode()```  nu."), "Hej René! Se og nu.");
  assert.equal(cleanText("a".repeat(5000)).length, MAX_TEXT);
  const w = pcmToWav(new Uint8Array([1, 2, 3, 4]), 24000);
  assert.equal(String.fromCharCode(...w.slice(0, 4)), "RIFF"); assert.equal(w.length, 48);
  assert.equal(new DataView(w.buffer).getUint32(24, true), 24000);
});

test("tts: rækkefølge – ønsket stemme først, derefter ElevenLabs → Azure → Gemini; kun udbydere med nøgle", () => {
  noVoiceKeys();
  assert.deepEqual(plan("az:jeppe", providers()), []);
  process.env.GEMINI_KEY = "g"; process.env.AZURE_SPEECH_KEY = "a"; process.env.AZURE_SPEECH_REGION = "northeurope";
  assert.deepEqual(plan("", providers()), ["az:jeppe", "Charon"]);
  assert.deepEqual(plan("Kore", providers()), ["Kore", "az:jeppe"]);
  assert.deepEqual(plan("el:brian", providers()), ["az:jeppe", "Charon"]);   // ingen ElevenLabs-nøgle
  process.env.ELEVENLABS_API_KEY = "e";
  assert.deepEqual(plan("az:christel", providers()), ["az:christel", "el:brian", "Charon"]);
  process.env.ELEVENLABS_VOICE_ID = "minstemme";
  assert.deepEqual(plan("", providers()), ["el:custom", "az:jeppe", "Charon"]);
  noVoiceKeys();
});

test("tts: Azure-SSML er gyldig, escaper tekst og beder flersprogede stemmer tale dansk", () => {
  const x = ssml("Tom & Jerry <3", VOICES["az:jeppe"], "da", "calm");
  assert.match(x, /<voice name="da-DK-JeppeNeural">/); assert.match(x, /Tom &amp; Jerry &lt;3/); assert.match(x, /prosody rate="-4%"/);
  assert.doesNotMatch(x, /<lang /);
  assert.match(ssml("Hej", VOICES["az:andrew"], "da", "fast"), /<lang xml:lang="da-DK">Hej<\/lang>.*rate="\+6%"|rate="\+6%".*<lang xml:lang="da-DK">Hej<\/lang>/);
});

test("tts: Azure giver MP3; nøglen sendes kun til Microsoft", async () => {
  noVoiceKeys(); process.env.AZURE_SPEECH_KEY = "test-az"; process.env.AZURE_SPEECH_REGION = "northeurope";
  fakeGroq(() => new Response(new Uint8Array([0xff, 0xfb, 1, 2]), { status: 200, headers: { "Content-Type": "audio/mpeg" } }));
  const r = await tts(say({ text: "Hej **René**", voice: "az:christel", tempo: "normal" }));
  assert.equal(r.status, 200); assert.equal(r.headers.get("content-type"), "audio/mpeg"); assert.equal(r.headers.get("x-voice"), "az:christel");
  assert.equal(calls.length, 1); assert.equal(String(calls[0].url), "https://northeurope.tts.speech.microsoft.com/cognitiveservices/v1");
  assert.equal(calls[0].headers["Ocp-Apim-Subscription-Key"], "test-az");
  assert.match(calls[0].body, /da-DK-ChristelNeural.*Hej René/);
  noVoiceKeys();
});

test("tts: ElevenLabs fejler (kvote) → Azure tager over", async () => {
  noVoiceKeys(); process.env.ELEVENLABS_API_KEY = "test-el"; process.env.AZURE_SPEECH_KEY = "test-az"; process.env.AZURE_SPEECH_REGION = "westeurope";
  fakeGroq((url) => (/elevenlabs/.test(String(url)) ? new Response('{"detail":"quota_exceeded"}', { status: 401 }) : new Response(new Uint8Array([1, 2, 3]), { status: 200 })));
  const r = await tts(say({ text: "Hej", voice: "el:george" }, { ip: "7.7.7.11" }));
  assert.equal(r.status, 200); assert.equal(r.headers.get("x-voice-provider"), "azure");
  assert.match(String(calls[0].url), /api\.elevenlabs\.io\/v1\/text-to-speech\/JBFqnCBsd6RMkjVDRZzb\?output_format=mp3/);
  assert.equal(calls[0].headers["xi-api-key"], "test-el");
  const sent = JSON.parse(calls[0].body); assert.equal(sent.model_id, "eleven_multilingual_v2"); assert.equal(sent.text, "Hej");
  noVoiceKeys();
});

test("tts: Gemini-lyd bliver til WAV; nøglen sendes kun til Google; ukendt stemme → standard", async () => {
  noVoiceKeys(); process.env.GEMINI_KEY = "test-gemini";
  const pcm = btoa(String.fromCharCode(0, 1, 2, 3, 4, 5));
  fakeGroq(() => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ inlineData: { mimeType: "audio/L16;codec=pcm;rate=24000", data: pcm } }] } }] }), { status: 200 }));
  const r = await tts(say({ text: "Hej **René**", voice: "Ukendt" }));
  assert.equal(r.status, 200); assert.equal(r.headers.get("content-type"), "audio/wav"); assert.equal(r.headers.get("x-voice"), "Charon");
  const bytes = new Uint8Array(await r.arrayBuffer()); assert.equal(bytes.length, 50);
  assert.match(String(calls[0].url), /generativelanguage\.googleapis\.com\/v1beta\/models\/gemini-2\.5-flash-preview-tts:generateContent$/);
  assert.equal(calls[0].headers["x-goog-api-key"], "test-gemini");
  const sent = JSON.parse(calls[0].body); assert.match(sent.contents[0].parts[0].text, /på dansk .*: Hej René$/);
  assert.equal(sent.generationConfig.speechConfig.voiceConfig.prebuiltVoiceConfig.voiceName, "Charon");
});

test("tts: kvote, manglende nøgle, tom tekst og fremmed origin", async () => {
  noVoiceKeys(); process.env.GEMINI_KEY = "test-gemini";
  fakeGroq(() => new Response("{}", { status: 429 }));
  const q = await tts(say({ text: "Hej" }, { ip: "7.7.7.8" })); assert.equal(q.status, 429); assert.equal((await q.json()).code, "quota");
  assert.equal((await tts(say({ text: "  " }, { ip: "7.7.7.9" }))).status, 400);
  assert.equal((await tts(say({ text: "Hej" }, { origin: "https://evil.example" }))).status, 403);
  delete process.env.GEMINI_KEY;
  assert.equal((await tts(say({ text: "Hej" }, { ip: "7.7.7.10" }))).status, 501);
});

test("tts: GET viser hvilke stemmer der findes – uden nøgler og uden lyd", async () => {
  noVoiceKeys(); process.env.AZURE_SPEECH_KEY = "test-az"; process.env.AZURE_SPEECH_REGION = "northeurope";
  const r = await tts(new Request("https://x/api/tts"));
  const j = await r.json();
  assert.equal(r.status, 200); assert.equal(j.ok, true); assert.equal(calls.length, 0);
  assert.deepEqual(j.providers, { elevenlabs: false, azure: true, gemini: false });
  assert.ok(j.voices.some((v) => v.id === "az:jeppe")); assert.ok(!j.voices.some((v) => v.provider !== "azure"));
  assert.doesNotMatch(JSON.stringify(j), /test-az/);
  noVoiceKeys();
});

test("tts: selvtest (GET ?probe) giver kun status – ingen lyd og ingen nøgle", async () => {
  noVoiceKeys(); process.env.GEMINI_KEY = "test-gemini";
  fakeGroq(() => new Response(JSON.stringify({ error: { message: "model not found" } }), { status: 404 }));
  const r = await tts(new Request("https://x/api/tts?probe"));
  const j = await r.json();
  assert.equal(r.status, 200); assert.equal(j.ok, false); assert.equal(j.status, 404); assert.match(j.detail, /model not found/);
  assert.doesNotMatch(JSON.stringify(j), /test-gemini/);
  noVoiceKeys();
});

import news, { cleanQuery, parseRss, feedUrls } from "../api/news.js";
const RSS = `<?xml version="1.0"?><rss><channel><item><title>Ny BR18-regel om tagterrasser - DR</title><link>https://news.google.com/a</link><pubDate>Sun, 06 Dec 2026 08:00:00 GMT</pubDate><source url="https://dr.dk">DR</source></item>
<item><title><![CDATA[Rengøring &amp; service vokser - Finans]]></title><link>https://news.google.com/b</link><pubDate>Sun, 06 Dec 2026 09:00:00 GMT</pubDate><source url="https://finans.dk">Finans</source></item>
<item><title>Rengøring &amp; service vokser - Finans</title><link>https://news.google.com/c</link><source>Finans</source></item>
<item><title>Usikker</title><link>http://ikke-https</link></item></channel></rss>`;
const newsReq = (q, origin = "https://renegardos.github.io") => new Request(`https://x/api/news?q=${encodeURIComponent(q)}`, { method: "GET", headers: { origin, "x-forwarded-for": "7.7.7.7" } });

test("news: RSS parses til rene overskrifter uden dubletter, nyeste først", () => {
  const items = parseRss(RSS);
  assert.equal(items.length, 2);
  assert.equal(items[0].title, "Rengøring & service vokser"); assert.equal(items[0].source, "Finans");
  assert.equal(items[1].title, "Ny BR18-regel om tagterrasser");
  assert.equal(cleanQuery("x"), ""); assert.equal(cleanQuery("  BR18 <script> "), "BR18 script");
  assert.match(feedUrls("elbiler")[0], /hl=da&gl=DK/);
});

test("news: kun egne adresser, gyldigt emne, og reserve-kilde når den første fejler", async () => {
  assert.equal((await news(newsReq("elbiler", "https://evil.example"))).status, 403);
  assert.equal((await news(newsReq("x"))).status, 400);
  const calls = [];
  const r = await news(newsReq("BR18"), { fetchImpl: async (u) => { calls.push(u); return u.includes("google") ? new Response("nej", { status: 503 }) : new Response(RSS, { status: 200 }); } });
  const j = await r.json();
  assert.equal(r.status, 200); assert.equal(j.items.length, 2); assert.equal(j.source, "www.bing.com"); assert.equal(calls.length, 2);
  assert.equal(r.headers.get("access-control-allow-origin"), "https://renegardos.github.io");
});

// ---------------- Fælles (global) rate limiting via Upstash ----------------
import { limit, sharedHit } from "../api/_guard.js";

test("fælles grænse: ingen store → kun lokal; store tæller på tværs; nede store lukker op", async () => {
  const L = [{ n: 2, ms: 60_000 }];
  assert.deepEqual(await sharedHit("x", L, { env: {} }), { ok: true, retryAfter: 0, shared: false });
  const env = { UPSTASH_REDIS_REST_URL: "https://eu1-x.upstash.io/", UPSTASH_REDIS_REST_TOKEN: "t" };
  const store = new Map(), seen = [];
  const fetchFn = async (url, init) => {
    seen.push({ url, auth: init.headers.Authorization });
    const out = JSON.parse(init.body).map(([cmd, k, v]) => {
      if (cmd === "SET") { if (!store.has(k)) store.set(k, +v); return { result: "OK" }; }
      store.set(k, store.get(k) + 1); return { result: store.get(k) };
    });
    return { ok: true, json: async () => out };
  };
  const now = 120_000 + 5_000;                                          // 55 sek. til vinduet slutter
  assert.equal((await sharedHit("chat:1.2.3.4", L, { env, fetchFn, now })).shared, true);
  assert.equal((await sharedHit("chat:1.2.3.4", L, { env, fetchFn, now })).ok, true);
  assert.deepEqual(await sharedHit("chat:1.2.3.4", L, { env, fetchFn, now }), { ok: false, retryAfter: 55, shared: true });   // "en anden instans" er nået til grænsen
  assert.equal(seen[0].url, "https://eu1-x.upstash.io/pipeline"); assert.equal(seen[0].auth, "Bearer t");
  assert.equal((await sharedHit("chat:1.2.3.4", L, { env, fetchFn, now: 180_000 })).ok, true);                                 // nyt vindue
  const down = await sharedHit("k", L, { env, fetchFn: async () => { throw new Error("nede"); } });
  assert.equal(down.ok, true); assert.equal(down.error, "unreachable");
  const bad = await sharedHit("k", L, { env, fetchFn: async () => ({ ok: false, status: 401 }) });
  assert.equal(bad.ok, true); assert.equal(bad.error, 401);
  _resetBuckets();
  let calls = 0;
  const count = async () => { calls++; return { ok: true, json: async () => [{ result: "OK" }, { result: 1 }] }; };
  const L1 = [{ n: 1, ms: 60_000 }];
  assert.equal((await limit("lok", L1, { env, fetchFn: count, now: 1 })).ok, true);
  assert.equal((await limit("lok", L1, { env, fetchFn: count, now: 2 })).ok, false);
  assert.equal(calls, 1);                                               // lokal grænse nået → storen spørges ikke
});

// ---------------- Minutloftet (8.000 tokens hos Groqs gratis niveau) ----------------
import { fitPayload, trimMessages, estTokens, parseTooLarge, countImages, IMAGE_TOKENS } from "../api/chat.js";

test("passer til minutloftet: max_tokens skæres ned, før der sendes", () => {
  const messages = [{ role: "system", content: "x".repeat(16000) }, { role: "user", content: "hej" }];   // ≈5.000 tokens input
  const p = fitPayload({ messages, max_tokens: 4096 }, 8000);
  assert.ok(estTokens(p.messages) + p.max_tokens <= 8000, `${estTokens(p.messages)} + ${p.max_tokens}`);
  assert.ok(p.max_tokens >= 900, "der skal stadig være plads til et ordentligt svar");
  assert.equal(p.messages, messages, "beskederne røres ikke, når det er nok at skære i max_tokens");
});

test("passer til minutloftet: for lang samtale → de ældste beskeder droppes, systemprompt og nyeste besked bevares", () => {
  const old = Array.from({ length: 10 }, (_, i) => ({ role: i % 2 ? "assistant" : "user", content: `gammel ${i} ` + "y".repeat(3000) }));
  const messages = [{ role: "system", content: "SYSTEM " + "s".repeat(6000) }, ...old, { role: "user", content: "NYESTE spørgsmål" }];
  const p = fitPayload({ messages, max_tokens: 2000 }, 8000);
  assert.ok(estTokens(p.messages) + p.max_tokens <= 8000);
  assert.match(p.messages[0].content, /^SYSTEM/);
  assert.equal(p.messages.at(-1).content, "NYESTE spørgsmål");
  assert.ok(p.messages.length < messages.length);
  assert.equal(trimMessages([{ role: "user", content: "a" }], 100).messages.length, 1);
});

test("413 'Request too large' → samme model prøves igen med en mindre forespørgsel (ikke fejl i chatten)", async () => {
  const sent = [];
  fakeGroq((url, init) => {
    const b = JSON.parse(init.body); sent.push(b);
    if (sent.length === 1) return new Response(JSON.stringify({ error: { message: `Request too large for model \`${b.model}\` on tokens per minute (TPM): Limit 8000, Requested 9000, please reduce your message size` } }), { status: 413 });
    return sse(["Svar"]);
  });
  const r = await chat(post({ messages: [{ role: "system", content: "z".repeat(9000) }, { role: "user", content: "hej" }], max_tokens: 4096 }));
  assert.equal(r.status, 200);
  assert.match(await r.text(), /"text":"Svar"/);
  assert.equal(sent[1].model, sent[0].model, "samme model");
  assert.ok(sent[1].max_tokens < sent[0].max_tokens, "mindre forespørgsel");
  assert.deepEqual(parseTooLarge("on input tokens per minute (ITPM): Limit 7000, Requested 8635"), { limit: 7000, requested: 8635, inputOnly: true });
});

test("billede + lang systemprompt: skæres til, så to billedkald kan nås inden for Groqs 7.000 input-tokens i minuttet", async () => {
  const sent = [];
  fakeGroq((url, init) => { sent.push(JSON.parse(init.body)); return sse(["En plantegning"]); });
  const img = { type: "image_url", image_url: { url: "data:image/jpeg;base64,/9j/4AAQ" } };
  const r = await chat(post({ messages: [{ role: "system", content: "ROLLE " + "s".repeat(17400) + " SIDSTE REGEL" }, { role: "user", content: [{ type: "text", text: "Hvad viser billedet?" }, img] }], max_tokens: 4096 }));
  assert.equal(r.status, 200); assert.match(await r.text(), /En plantegning/);
  assert.equal(sent.length, 1, "afvises ikke først");
  const b = sent[0];
  assert.equal(b.model, "qwen/qwen3.8-27b"); assert.equal(countImages(b.messages), 1, "billedet er stadig med");
  assert.ok(estTokens(b.messages) + IMAGE_TOKENS <= 4000, String(estTokens(b.messages)));
  assert.ok(b.max_tokens >= 3000 && estTokens(b.messages) + IMAGE_TOKENS + b.max_tokens <= 8000);
  assert.match(b.messages[0].content, /^ROLLE/); assert.match(b.messages[0].content, /SIDSTE REGEL$/);
});

test("stt: sidens ord (ctx) erstatter firma-ordene, og korte kommandoer er ikke ekko", async () => {
  const { buildPrompt, echoesPrompt } = await import("../api/stt.js");
  const p = buildPrompt("da", "René, Mette", "Vi tegner på lærredet. Tegn en raket. Gør den større, flyt den til venstre.");
  assert.ok(p.startsWith("Hej Jarvis. Det er René. Vi tegner på lærredet."));
  assert.ok(!/rengøring|faktura/i.test(p)); assert.ok(p.includes("Mette"));
  assert.ok(buildPrompt("da", "").includes("rengøring"), "uden ctx: som før");
  for (const t of ["Tegn en raket.", "Gør den større.", "flyt den til venstre"]) assert.ok(!echoesPrompt(t, p), t);
  assert.ok(echoesPrompt("Vi tegner på lærredet. Tegn en raket. Gør den større", p));
  assert.ok(echoesPrompt("Hej Jarvis. Det er René.", p));
});

test("stt: en ordre, der også står i ordlisten, er ikke et ekko", async () => {
  const { buildPrompt, oneOrder } = await import("../api/stt.js"), p = buildPrompt("da", "Mette", "Tegn en raket. Tegn et hus på 120 kvadratmeter. Lav en graf."), d = (n) => ({ segments: [{ avg_logprob: -0.2, no_speech_prob: n }] });
  assert.ok(oneOrder(d(0), "Tegn et hus på 120 kvadratmeter.", p)); assert.ok(!oneOrder(d(0.8), "Tegn et hus på 120 kvadratmeter.", p)); assert.ok(!oneOrder(d(0), "Tegn en raket. Tegn et hus på 120 kvadratmeter.", p)); assert.ok(!oneOrder(d(0), "Hej Jarvis.", p));
});
test("stt: opdigtet undertekst over rigtig tale høres igen, og en anden models udgave følger med", async () => {
  const { invented } = await import("../api/stt.js"), old = globalThis.fetch, key = process.env.GROQ_KEY; process.env.GROQ_KEY = "k"; const seen = [];
  const ghost = { text: "Danske tekster af Jesper Buhl Scandinavian Text Service 2018", duration: 4.2, segments: [{ text: "Danske tekster af Jesper Buhl Scandinavian Text Service 2018", avg_logprob: -0.16, no_speech_prob: 0.1 }] }, ok = (t, p = -0.3) => ({ text: t, duration: 3, segments: [{ text: t, avg_logprob: p, no_speech_prob: 0 }] });
  assert.ok(invented(ghost, "") && !invented({ ...ghost, duration: 0.5 }, "") && !invented(ok("hej"), "hej") && !invented({ text: "", duration: 3 }, ""));
  const mock = (map) => { seen.length = 0; globalThis.fetch = async (u, o) => { const k = `${o.body.get("model")}${o.body.get("prompt") ? "+" : "-"}`; seen.push(k); return new Response(JSON.stringify(map[k] || ghost), { status: 200 }); }; };
  const req = (alt) => new Request(`https://x/api/stt?lang=da${alt ? "&alt=1" : ""}`, { method: "POST", headers: { "Content-Type": "audio/wav", origin: "https://renegardos.github.io", "x-forwarded-for": "5.5.5.77" }, body: new Uint8Array(4000) });
  try {
    mock({ "whisper-large-v3-": ok("Lav en graf.") }); let j = await (await stt(req(false))).json(); assert.equal(j.text, "Lav en graf."); assert.deepEqual(seen, ["whisper-large-v3+", "whisper-large-v3-"]);
    mock({ "whisper-large-v3+": ok("Læv en kraft."), "whisper-large-v3-turbo-": ok("Lav en graf.") }); j = await (await stt(req(true))).json(); assert.equal(j.text, "Læv en kraft."); assert.deepEqual(j.alts, ["Lav en graf."]);
    mock({ "whisper-large-v3-turbo-": ok("Tegn en bil.") }); j = await (await stt(req(true))).json(); assert.equal(j.text, "Tegn en bil."); assert.equal(j.alts, undefined);
    mock({ "whisper-large-v3+": ok("Tegn en bil"), "whisper-large-v3-turbo-": ok("tegn en bil.") }); j = await (await stt(req(true))).json(); assert.equal(j.alts, undefined, "ens udgaver sendes ikke med");
  } finally { globalThis.fetch = old; if (key === undefined) delete process.env.GROQ_KEY; else process.env.GROQ_KEY = key; }
});
