// Tekst→tale på serveren: appen sender en kort tekst, serveren lader en neural stemme læse den op og sender lyden tilbage.
// Lydfilen afspilles i appen som almindelig lyd – det virker også når iPhonens lydløs-knap er slået til.
//
// Tre udbydere (den første, der har en nøgle, bruges – fejler den, prøves den næste):
//   1. ElevenLabs (ELEVENLABS_API_KEY)                 – den mest menneskelige stemme. Gratis: ca. 10.000 tegn/md.
//   2. Microsoft Azure (AZURE_SPEECH_KEY + _REGION)    – rigtige danske stemmer (Christel, Jeppe). Gratis: 500.000 tegn/md.
//   3. Google Gemini (GEMINI_KEY)                      – kræver at betaling er slået til på nøglen.
// Nøglerne bliver på serveren. Samme beskyttelse som chat.js og stt.js. Fejler alt, bruger appen Jarvis' egen stemme på enheden.
import { limit, clientIp, gate, hit, json, rateLimited } from "./_guard.js";

export const config = { runtime: "edge" };

export const MAX_TEXT = 1200;
const env = () => globalThis.process?.env || {};

/** Alle stemmer. id = det appen sender. p = udbyder. */
export const VOICES = {
  // ElevenLabs – flersprogede stemmer, der taler naturligt dansk. Egen stemme: ELEVENLABS_VOICE_ID.
  "el:custom": { p: "elevenlabs", name: "Din egen ElevenLabs-stemme", id: "" },
  "el:brian": { p: "elevenlabs", name: "Brian – dyb, rolig mand", id: "nPczCjzI2devNBz1zQrb" },
  "el:george": { p: "elevenlabs", name: "George – varm, moden mand", id: "JBFqnCBsd6RMkjVDRZzb" },
  "el:daniel": { p: "elevenlabs", name: "Daniel – klar, autoritativ mand", id: "onwK4e9ZLuTAKqWW03F9" },
  "el:sarah": { p: "elevenlabs", name: "Sarah – blød kvinde", id: "EXAVITQu4vr4xnSDxMaL" },
  "el:alice": { p: "elevenlabs", name: "Alice – klar kvinde", id: "Xb7hH8MSUJpSbSDYk0k2" },
  // Microsoft Azure – neurale stemmer. De danske er indfødte; de flersprogede har mere liv i tonen.
  "az:jeppe": { p: "azure", name: "Jeppe – dansk mand", id: "da-DK-JeppeNeural" },
  "az:christel": { p: "azure", name: "Christel – dansk kvinde", id: "da-DK-ChristelNeural" },
  "az:andrew": { p: "azure", name: "Andrew – levende mand (flersproget)", id: "en-US-AndrewMultilingualNeural", multi: true },
  "az:ava": { p: "azure", name: "Ava – levende kvinde (flersproget)", id: "en-US-AvaMultilingualNeural", multi: true },
  // Google Gemini
  Charon: { p: "gemini", name: "Rolig mand (Gemini)", id: "Charon" }, Orus: { p: "gemini", name: "Fast mand (Gemini)", id: "Orus" },
  Puck: { p: "gemini", name: "Frisk mand (Gemini)", id: "Puck" }, Kore: { p: "gemini", name: "Klar kvinde (Gemini)", id: "Kore" },
  Aoede: { p: "gemini", name: "Varm kvinde (Gemini)", id: "Aoede" }, Sulafat: { p: "gemini", name: "Blød kvinde (Gemini)", id: "Sulafat" },
};
/** Standardstemme pr. udbyder. */
export const DEFAULTS = { elevenlabs: "el:brian", azure: "az:jeppe", gemini: "Charon" };
export const ORDER = ["elevenlabs", "azure", "gemini"];

/** Hvilke udbydere har en nøgle på serveren? Ren funktion. */
export function providers(e = env()) {
  return { elevenlabs: !!e.ELEVENLABS_API_KEY, azure: !!(e.AZURE_SPEECH_KEY && e.AZURE_SPEECH_REGION), gemini: !!e.GEMINI_KEY };
}

/**
 * Hvilke stemmer prøves, og i hvilken rækkefølge? Den ønskede først (hvis dens udbyder har nøgle), derefter
 * standardstemmen hos de andre udbydere. Ren funktion.
 */
export function plan(wanted, have = providers()) {
  const out = [];
  const w = VOICES[wanted];
  if (w && have[w.p] && !(wanted === "el:custom" && !env().ELEVENLABS_VOICE_ID)) out.push(wanted);
  for (const p of ORDER) if (have[p] && !out.some((k) => VOICES[k].p === p)) out.push(p === "elevenlabs" && env().ELEVENLABS_VOICE_ID ? "el:custom" : DEFAULTS[p]);
  return out;
}

/** Rå 16-bit PCM (mono) → WAV-fil. Ren funktion. */
export function pcmToWav(pcm, rate = 24000) {
  const n = pcm.length, out = new Uint8Array(44 + n), v = new DataView(out.buffer);
  const str = (o, s) => { for (let i = 0; i < s.length; i++) out[o + i] = s.charCodeAt(i); };
  str(0, "RIFF"); v.setUint32(4, 36 + n, true); str(8, "WAVE"); str(12, "fmt ");
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, rate, true);
  v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); str(36, "data"); v.setUint32(40, n, true);
  out.set(pcm, 44);
  return out;
}
/** Gør teksten klar til oplæsning: ingen markdown, kode eller links; højst MAX_TEXT tegn. Ren funktion. */
export function cleanText(t) {
  return String(t || "").replace(/```[\s\S]*?```/g, " ").replace(/https?:\/\/\S+/g, " ").replace(/[#*_`>|~\[\]{}<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, MAX_TEXT);
}
const xml = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
/** Tempo: "calm" | "normal" | "fast" → procent til Azure og hastighed til ElevenLabs. Ren funktion. */
export function tempoOf(t) { return t === "fast" ? { pct: "+6%", el: 1.08 } : t === "normal" ? { pct: "0%", el: 1.0 } : { pct: "-4%", el: 0.95 }; }

/**
 * SSML til Azure. Naturlig tale: lidt roligere tempo, korte pauser efter sætninger, og de flersprogede stemmer
 * får besked om at tale dansk. Ren funktion.
 */
export function ssml(text, v, lang = "da", tempo = "calm") {
  const loc = lang === "en" ? "en-US" : "da-DK";
  let body = xml(text);
  if (v.multi) body = `<lang xml:lang="${loc}">${body}</lang>`;
  return `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xmlns:mstts="http://www.w3.org/2001/mstts" xml:lang="${loc}">` +
    `<voice name="${v.id}"><mstts:silence type="Sentenceboundary" value="180ms"/><prosody rate="${tempoOf(tempo).pct}">${body}</prosody></voice></speak>`;
}
const rateOf = (mime) => +(/rate=(\d+)/.exec(String(mime || ""))?.[1] || 24000);
const fail = (status, detail) => ({ ok: false, status, detail: String(detail || "").slice(0, 300) });
async function call(url, init) {
  try { return await fetch(url, init); } catch { return null; }
}

/** ElevenLabs. Model: ELEVENLABS_MODEL (standard eleven_multilingual_v2 – bedst til dansk). */
async function elevenlabs(text, v, lang, tempo) {
  const e = env(), id = v.id || e.ELEVENLABS_VOICE_ID;
  if (!id) return fail(400, "ingen stemme-id");
  const model = e.ELEVENLABS_MODEL || "eleven_multilingual_v2";
  const body = { text, model_id: model, voice_settings: { stability: 0.42, similarity_boost: 0.8, style: 0.18, use_speaker_boost: true, speed: tempoOf(tempo).el } };
  if (/flash_v2_5|turbo_v2_5|v3/.test(model)) body.language_code = lang === "en" ? "en" : "da";
  const up = await call(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(id)}?output_format=mp3_44100_128`, {
    method: "POST", headers: { "Content-Type": "application/json", "xi-api-key": e.ELEVENLABS_API_KEY, Accept: "audio/mpeg" }, body: JSON.stringify(body),
  });
  if (!up) return fail(0, "netværk");
  if (!up.ok) return fail(up.status, await up.text().catch(() => ""));
  const audio = new Uint8Array(await up.arrayBuffer());
  return audio.length ? { ok: true, status: 200, audio, type: "audio/mpeg" } : fail(200, "tom lyd");
}

/** Microsoft Azure Speech (REST). */
async function azure(text, v, lang, tempo) {
  const e = env();
  const up = await call(`https://${encodeURIComponent(e.AZURE_SPEECH_REGION)}.tts.speech.microsoft.com/cognitiveservices/v1`, {
    method: "POST",
    headers: { "Ocp-Apim-Subscription-Key": e.AZURE_SPEECH_KEY, "Content-Type": "application/ssml+xml", "X-Microsoft-OutputFormat": "audio-24khz-96kbitrate-mono-mp3", "User-Agent": "jarvis" },
    body: ssml(text, v, lang, tempo),
  });
  if (!up) return fail(0, "netværk");
  if (!up.ok) return fail(up.status, await up.text().catch(() => ""));
  const audio = new Uint8Array(await up.arrayBuffer());
  return audio.length ? { ok: true, status: 200, audio, type: "audio/mpeg" } : fail(200, "tom lyd");
}

/** Google Gemini TTS. */
async function gemini(text, v, lang) {
  const model = env().TTS_MODEL || "gemini-2.5-flash-preview-tts";
  const up = await call(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: "POST", headers: { "Content-Type": "application/json", "x-goog-api-key": env().GEMINI_KEY },
    body: JSON.stringify({
      contents: [{ parts: [{ text: `Læs følgende op på ${lang === "en" ? "engelsk" : "dansk"} i et roligt, venligt og naturligt tonefald, som en hjælpsom assistent: ${text}` }] }],
      generationConfig: { responseModalities: ["AUDIO"], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: v.id } } } },
    }),
  });
  if (!up) return fail(0, "netværk");
  if (!up.ok) return fail(up.status, await up.text().catch(() => ""));
  const data = await up.json().catch(() => ({}));
  const part = (data?.candidates?.[0]?.content?.parts || []).find((p) => p?.inlineData?.data);
  if (!part) return fail(200, "ingen lyd i svaret: " + JSON.stringify(data).slice(0, 200));
  try { return { ok: true, status: 200, audio: pcmToWav(Uint8Array.from(atob(part.inlineData.data), (c) => c.charCodeAt(0)), rateOf(part.inlineData.mimeType)), type: "audio/wav" }; }
  catch { return fail(200, "ugyldig lyd"); }
}
const ENGINES = { elevenlabs, azure, gemini };

/** Prøv stemmerne i rækkefølge. Returnerer { ok, audio, type, voice, provider } eller sidste fejl. */
async function synth(text, wanted, lang, tempo) {
  const keys = plan(wanted);
  let last = fail(501, "ingen nøgle");
  for (const k of keys) {
    const v = VOICES[k];
    const r = await ENGINES[v.p](text, v, lang, tempo);
    if (r.ok) return { ...r, voice: k, provider: v.p };
    last = { ...r, voice: k, provider: v.p };
  }
  return last;
}

export default async function handler(req) {
  if (req.method === "GET") {
    const have = providers();
    const voices = Object.entries(VOICES).filter(([k, v]) => have[v.p] && (k !== "el:custom" || env().ELEVENLABS_VOICE_ID)).map(([k, v]) => ({ id: k, name: v.name, provider: v.p }));
    const url = new URL(req.url);
    // Uden ?probe: kun hvilke stemmer der findes (ingen lyd, ingen nøgle). Bruges af appens stemmevælger.
    if (!url.searchParams.has("probe")) return json({ ok: voices.length > 0, providers: have, voices }, 200, { "Access-Control-Allow-Origin": "*", "Cache-Control": "max-age=300" });
    // Selvtest (?probe): virker stemmen? Giver kun status tilbage – ingen lyd, ingen nøgle. Højst 4 gange i timen.
    if (!hit("tts-probe", [{ n: 4, ms: 3_600_000 }]).ok) return json({ ok: false, error: "Selvtesten er brugt for denne time" }, 429);
    if (!voices.length) return json({ ok: false, providers: have, error: "Ingen stemme-nøgle på serveren (ELEVENLABS_API_KEY, AZURE_SPEECH_KEY/AZURE_SPEECH_REGION eller GEMINI_KEY)" }, 200);
    const r = await synth("Hej", url.searchParams.get("probe") || "", "da", "calm");
    return json({ ok: r.ok, providers: have, provider: r.provider, voice: r.voice, status: r.status, bytes: r.audio?.length || 0, detail: r.ok ? "" : r.detail }, 200);
  }
  const g = gate(req);
  if (g.res) return g.res;
  const { cors } = g;
  const rl = await limit("tts:" + clientIp(req), [{ n: 30, ms: 60_000 }, { n: 800, ms: 86_400_000 }]);
  if (!rl.ok) return rateLimited(rl.retryAfter, cors);
  if (!Object.values(providers()).some(Boolean)) return json({ error: "Serveren mangler en nøgle til stemmen", code: "nokey" }, 501, cors);

  let body; try { body = await req.json(); } catch { return json({ error: "Ugyldig forespørgsel" }, 400, cors); }
  const text = cleanText(body?.text);
  if (!text) return json({ error: "Ingen tekst" }, 400, cors);
  const lang = body?.lang === "en" ? "en" : "da";
  const tempo = ["calm", "normal", "fast"].includes(body?.tempo) ? body.tempo : "calm";

  const r = await synth(text, String(body?.voice || ""), lang, tempo);
  if (!r.ok) {
    const limited = r.status === 429;
    return json({ error: limited ? "Stemmens gratis kvote er brugt lige nu" : r.status === 0 ? "Kunne ikke nå stemme-tjenesten" : "Stemme-tjenesten svarede med en fejl", code: limited ? "quota" : r.status === 0 ? "network" : r.status === 200 ? "empty" : "upstream", status: r.status, provider: r.provider, detail: String(r.detail || "").slice(0, 200) },
      limited ? 429 : 502, cors);
  }
  return new Response(r.audio, { status: 200, headers: { ...cors, "Content-Type": r.type, "Cache-Control": "no-store", "X-Voice": r.voice, "X-Voice-Provider": r.provider, "Access-Control-Expose-Headers": "X-Voice, X-Voice-Provider" } });
}
