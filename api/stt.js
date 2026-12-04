// Tale→tekst på serveren: appen optager lyd og sender den hertil; vi sender den videre til Groq Whisper
// (whisper-large-v3-turbo) og returnerer teksten. Nøglen bliver på serveren. Samme beskyttelse som chat.js.
import { clientIp, gate, hit, json, rateLimited } from "./_guard.js";

export const config = { runtime: "edge" };

const MAX_AUDIO = 4 * 1024 * 1024; // 4 MB opus ≈ 15+ min tale (Vercel tillader højst 4,5 MB pr. request)
const LANGS = new Set(["da", "en", "sv", "no", "nb", "de", "auto"]);
const AUDIO_CT = /^audio\/(webm|ogg|mp4|m4a|x-m4a|mpeg|mp3|wav|x-wav)(;.*)?$/i;

export default async function handler(req) {
  const g = gate(req);
  if (g.res) return g.res;
  const { cors } = g;

  const rl = hit("stt:" + clientIp(req), [{ n: 40, ms: 60_000 }, { n: 1500, ms: 86_400_000 }]);
  if (!rl.ok) return rateLimited(rl.retryAfter, cors);
  if (!process.env.GROQ_KEY) return json({ error: "Serveren mangler API-nøgle (GROQ_KEY)" }, 500, cors);

  const ct = (req.headers.get("content-type") || "audio/webm").toLowerCase();
  if (!AUDIO_CT.test(ct)) return json({ error: "Kun lydfiler accepteres" }, 415, cors);
  if (Number(req.headers.get("content-length") || 0) > MAX_AUDIO) return json({ error: "Lydfilen er for stor (maks 4 MB)" }, 413, cors);

  let buf;
  try { buf = await req.arrayBuffer(); } catch { return json({ error: "Kunne ikke læse lyd" }, 400, cors); }
  if (buf.byteLength > MAX_AUDIO) return json({ error: "Lydfilen er for stor (maks 4 MB)" }, 413, cors);
  if (buf.byteLength < 800) return json({ text: "" }, 200, cors); // for lidt lyd = ingen tale

  const langIn = (new URL(req.url).searchParams.get("lang") || "da").toLowerCase();
  const lang = LANGS.has(langIn) ? langIn : "da";
  const ext = /mp4|m4a/.test(ct) ? "m4a" : /ogg/.test(ct) ? "ogg" : /wav/.test(ct) ? "wav" : /mpeg|mp3/.test(ct) ? "mp3" : "webm";

  const fd = new FormData();
  fd.append("file", new Blob([buf], { type: ct.split(";")[0] }), "audio." + ext);
  fd.append("model", "whisper-large-v3-turbo");
  if (lang !== "auto") fd.append("language", lang === "nb" ? "no" : lang);
  fd.append("response_format", "json");
  fd.append("temperature", "0");

  let up;
  try {
    up = await fetch("https://api.groq.com/openai/v1/audio/transcriptions", {
      method: "POST", headers: { Authorization: `Bearer ${process.env.GROQ_KEY}` }, body: fd,
    });
  } catch { return json({ error: "Kunne ikke nå tale-tjenesten" }, 502, cors); }
  if (!up.ok) { const t = await up.text().catch(() => ""); return json({ error: "Tale-tjenesten svarede med en fejl", status: up.status, detail: t.slice(0, 200) }, 502, cors); }
  const data = await up.json().catch(() => ({}));
  return json({ text: String(data.text || "").trim().slice(0, 20000) }, 200, cors);
}
