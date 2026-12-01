// Tale→tekst på serveren: appen optager lyd og sender den hertil; vi sender den videre til Groq Whisper
// (whisper-large-v3-turbo, gratis og hurtig, multilingual) og returnerer teksten. Nøglen bliver på serveren.
export const config = { runtime: "edge" };

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};
const json = (obj, status) => new Response(JSON.stringify(obj), { status, headers: { ...CORS, "Content-Type": "application/json" } });

export default async function handler(req) {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (req.method !== "POST") return json({ error: "Brug POST" }, 405);
  if (!process.env.GROQ_KEY) return json({ error: "Serveren mangler API-nøgle (GROQ_KEY)" }, 500);

  const ct = req.headers.get("content-type") || "audio/webm";
  let buf;
  try { buf = await req.arrayBuffer(); } catch { return json({ error: "Kunne ikke læse lyd" }, 400); }
  if (!buf || buf.byteLength < 800) return json({ text: "" }, 200); // for lidt lyd = ingen tale

  const lang = new URL(req.url).searchParams.get("lang") || "da";
  const ext = /mp4|m4a/.test(ct) ? "m4a" : /ogg/.test(ct) ? "ogg" : /wav/.test(ct) ? "wav" : /mpeg|mp3/.test(ct) ? "mp3" : "webm";

  const fd = new FormData();
  fd.append("file", new Blob([buf], { type: ct }), "audio." + ext);
  fd.append("model", "whisper-large-v3-turbo");
  if (lang && lang !== "auto") fd.append("language", lang);
  fd.append("response_format", "json");
  fd.append("temperature", "0");

  let up;
  try {
    up = await fetch("https://api.groq.com/openai/v1/audio/transcriptions", {
      method: "POST", headers: { Authorization: `Bearer ${process.env.GROQ_KEY}` }, body: fd,
    });
  } catch (e) { return json({ error: "Kunne ikke nå Groq", detail: String(e).slice(0, 200) }, 502); }
  if (!up.ok) { const t = await up.text().catch(() => ""); return json({ error: "Groq STT-fejl", status: up.status, detail: t.slice(0, 300) }, 502); }
  const data = await up.json().catch(() => ({}));
  return json({ text: (data.text || "").trim() }, 200);
}
