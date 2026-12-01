// Jarvis "hjerne" på serveren: tager OpenAI-stil beskeder fra appen, kalder Groq (gratis, meget hurtig,
// OpenAI-kompatibel) og streamer teksten tilbage som simple SSE-linjer: data: {"text":"..."}.
// API-nøglen ligger KUN som en krypteret miljøvariabel (GROQ_KEY) på Vercel – aldrig i appen eller koden.
export const config = { runtime: "edge" };

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};
// Tekst-model (stærk og hurtig) + vision-model (til billeder: foto→CAD, tegningsanalyse).
const MODEL = "openai/gpt-oss-120b";
const MODEL_VISION = "meta-llama/llama-4-scout-17b-16e-instruct";
const json = (obj, status) => new Response(JSON.stringify(obj), { status, headers: { ...CORS, "Content-Type": "application/json" } });
// Er der et billede i beskederne? (OpenAI-format: content er et array med et image_url-element)
const hasImage = (messages) => messages.some((m) => Array.isArray(m.content) && m.content.some((c) => c && c.type === "image_url"));

export default async function handler(req) {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (req.method !== "POST") return json({ error: "Brug POST" }, 405);
  if (!process.env.GROQ_KEY) return json({ error: "Serveren mangler API-nøgle (GROQ_KEY)" }, 500);

  let body;
  try { body = await req.json(); } catch { return json({ error: "Ugyldig JSON" }, 400); }
  const messages = Array.isArray(body.messages) ? body.messages : [];
  if (!messages.length) return json({ error: "Ingen beskeder" }, 400);

  const vision = hasImage(messages);
  const payload = {
    model: body.model || (vision ? MODEL_VISION : MODEL),
    // Streng (tekst) sendes som streng; billed-beskeder (array med text/image_url) sendes uændret igennem.
    messages: messages.map((m) => ({ role: m.role, content: (typeof m.content === "string" || Array.isArray(m.content)) ? m.content : JSON.stringify(m.content) })),
    temperature: typeof body.temperature === "number" ? body.temperature : 0.4,
    max_tokens: body.max_tokens || 1500,
    stream: true,
    ...(body.json ? { response_format: { type: "json_object" } } : {}),
  };

  let up;
  try {
    up = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.GROQ_KEY}` },
      body: JSON.stringify(payload),
    });
  } catch (e) { return json({ error: "Kunne ikke nå Groq", detail: String(e).slice(0, 300) }, 502); }
  if (!up.ok || !up.body) { const t = await up.text().catch(() => ""); return json({ error: "Groq-fejl", status: up.status, detail: t.slice(0, 500) }, 502); }

  // Groq streamer OpenAI-SSE (data: {choices:[{delta:{content}}]}) → simpel {text}-SSE til appen
  const stream = new ReadableStream({
    async start(controller) {
      const reader = up.body.getReader(); const dec = new TextDecoder(); const enc = new TextEncoder(); let buf = "";
      const send = (o) => controller.enqueue(enc.encode("data: " + JSON.stringify(o) + "\n\n"));
      try {
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          buf += dec.decode(value, { stream: true });
          let i;
          while ((i = buf.indexOf("\n")) >= 0) {
            const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
            if (!line.startsWith("data:")) continue;
            const d = line.slice(5).trim();
            if (!d || d === "[DONE]") continue;
            try { const j = JSON.parse(d); const t = j.choices?.[0]?.delta?.content || ""; if (t) send({ text: t }); } catch {}
          }
        }
      } catch (e) { send({ error: String(e).slice(0, 200) }); }
      finally { controller.enqueue(enc.encode("data: [DONE]\n\n")); controller.close(); }
    },
  });
  return new Response(stream, { status: 200, headers: { ...CORS, "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-cache, no-transform" } });
}
