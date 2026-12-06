// Tekst→tale på serveren: appen sender en kort tekst, vi lader Gemini læse den op med en naturlig stemme og sender en WAV-fil tilbage.
// Lydfilen afspilles i appen som almindelig lyd – det virker også når iPhonens lydløs-knap er slået til, og det lyder ikke som en robot.
// Nøglen (GEMINI_KEY) bliver på serveren. Samme beskyttelse som chat.js og stt.js. Fejler det (fx kvote), bruger appen telefonens egen stemme.
import { clientIp, gate, hit, json, rateLimited } from "./_guard.js";

export const config = { runtime: "edge" };

export const MAX_TEXT = 1200;
export const VOICES = { Charon: "Rolig mand", Orus: "Fast mand", Puck: "Frisk mand", Kore: "Klar kvinde", Aoede: "Varm kvinde", Sulafat: "Blød kvinde" };
const MODEL = () => process.env.TTS_MODEL || "gemini-2.5-flash-preview-tts";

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
const rateOf = (mime) => +(/rate=(\d+)/.exec(String(mime || ""))?.[1] || 24000);

/** Kald Gemini og returnér { ok, status, pcm, rate, detail }. */
async function synth(text, voice, lang) {
  let up;
  try {
    up = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${MODEL()}:generateContent`, {
      method: "POST", headers: { "Content-Type": "application/json", "x-goog-api-key": process.env.GEMINI_KEY },
      body: JSON.stringify({
        contents: [{ parts: [{ text: `Læs følgende op på ${lang} i et roligt, venligt og naturligt tonefald, som en hjælpsom assistent: ${text}` }] }],
        generationConfig: { responseModalities: ["AUDIO"], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } } } },
      }),
    });
  } catch { return { ok: false, status: 0, detail: "netværk" }; }
  if (!up.ok) return { ok: false, status: up.status, detail: (await up.text().catch(() => "")).slice(0, 300) };
  const data = await up.json().catch(() => ({}));
  const part = (data?.candidates?.[0]?.content?.parts || []).find((p) => p?.inlineData?.data);
  if (!part) return { ok: false, status: 200, detail: "ingen lyd i svaret: " + JSON.stringify(data).slice(0, 200) };
  try { return { ok: true, status: 200, pcm: Uint8Array.from(atob(part.inlineData.data), (c) => c.charCodeAt(0)), rate: rateOf(part.inlineData.mimeType) }; }
  catch { return { ok: false, status: 200, detail: "ugyldig lyd" }; }
}

export default async function handler(req) {
  // Selvtest (GET): virker stemmen? Giver kun status tilbage – ingen lyd, ingen nøgle. Højst 4 gange i timen.
  if (req.method === "GET") {
    if (!hit("tts-probe", [{ n: 4, ms: 3_600_000 }]).ok) return json({ ok: false, error: "Selvtesten er brugt for denne time" }, 429);
    if (!process.env.GEMINI_KEY) return json({ ok: false, error: "GEMINI_KEY mangler" }, 200);
    const r = await synth("Hej", "Charon", "dansk");
    return json({ ok: r.ok, status: r.status, model: MODEL(), bytes: r.pcm?.length || 0, rate: r.rate || 0, detail: r.ok ? "" : r.detail }, 200);
  }
  const g = gate(req);
  if (g.res) return g.res;
  const { cors } = g;
  const rl = hit("tts:" + clientIp(req), [{ n: 20, ms: 60_000 }, { n: 600, ms: 86_400_000 }]);
  if (!rl.ok) return rateLimited(rl.retryAfter, cors);
  if (!process.env.GEMINI_KEY) return json({ error: "Serveren mangler nøglen til stemmen (GEMINI_KEY)", code: "nokey" }, 501, cors);

  let body; try { body = await req.json(); } catch { return json({ error: "Ugyldig forespørgsel" }, 400, cors); }
  const text = cleanText(body?.text);
  if (!text) return json({ error: "Ingen tekst" }, 400, cors);
  const voice = VOICES[body?.voice] ? body.voice : "Charon";
  const lang = body?.lang === "en" ? "engelsk" : "dansk";

  const r = await synth(text, voice, lang);
  if (!r.ok) {
    const limited = r.status === 429;
    return json({ error: limited ? "Stemmens gratis kvote er brugt lige nu" : r.status === 0 ? "Kunne ikke nå stemme-tjenesten" : "Stemme-tjenesten svarede med en fejl", code: limited ? "quota" : r.status === 0 ? "network" : r.status === 200 ? "empty" : "upstream", status: r.status, detail: String(r.detail || "").slice(0, 200) },
      limited ? 429 : 502, cors);
  }
  return new Response(pcmToWav(r.pcm, r.rate), { status: 200, headers: { ...cors, "Content-Type": "audio/wav", "Cache-Control": "no-store", "X-Voice": voice } });
}
