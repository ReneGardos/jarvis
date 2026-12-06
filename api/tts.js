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

export default async function handler(req) {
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

  let up;
  try {
    up = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${MODEL()}:generateContent`, {
      method: "POST", headers: { "Content-Type": "application/json", "x-goog-api-key": process.env.GEMINI_KEY },
      body: JSON.stringify({
        contents: [{ parts: [{ text: `Læs følgende op på ${lang} i et roligt, venligt og naturligt tonefald, som en hjælpsom assistent: ${text}` }] }],
        generationConfig: { responseModalities: ["AUDIO"], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } } } },
      }),
    });
  } catch { return json({ error: "Kunne ikke nå stemme-tjenesten", code: "network" }, 502, cors); }
  if (!up.ok) {
    const t = await up.text().catch(() => "");
    const limited = up.status === 429;
    return json({ error: limited ? "Stemmens gratis kvote er brugt lige nu" : "Stemme-tjenesten svarede med en fejl", code: limited ? "quota" : "upstream", status: up.status, detail: t.slice(0, 200) },
      limited ? 429 : 502, cors);
  }
  const data = await up.json().catch(() => ({}));
  const part = (data?.candidates?.[0]?.content?.parts || []).find((p) => p?.inlineData?.data);
  if (!part) return json({ error: "Stemme-tjenesten sendte ingen lyd", code: "empty" }, 502, cors);
  let pcm; try { pcm = Uint8Array.from(atob(part.inlineData.data), (c) => c.charCodeAt(0)); } catch { return json({ error: "Ugyldig lyd fra stemme-tjenesten", code: "empty" }, 502, cors); }
  return new Response(pcmToWav(pcm, rateOf(part.inlineData.mimeType)), { status: 200, headers: { ...cors, "Content-Type": "audio/wav", "Cache-Control": "no-store", "X-Voice": voice } });
}
