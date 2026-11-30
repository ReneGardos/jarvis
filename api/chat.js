// Jarvis "hjerne" på serveren: tager OpenAI-stil beskeder fra appen, kalder Google Gemini (streaming),
// og sender teksten tilbage som simple SSE-linjer: data: {"text":"..."}. API-nøglen ligger KUN som
// en krypteret miljøvariabel (GEMINI_KEY) på Vercel – aldrig i appen eller i koden.
export const config = { runtime: "edge" };

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};
const MODEL = "gemini-flash-latest";

const textOf = (c) => (typeof c === "string" ? c : Array.isArray(c) ? c.map((p) => p.text || "").join(" ") : String(c || ""));

// OpenAI-stil beskeder → Gemini-format (system adskilt, roller user/model, flettede naboer)
function toGemini(messages) {
  let system = "";
  const contents = [];
  for (const m of messages || []) {
    if (m.role === "system") { system += (system ? "\n\n" : "") + textOf(m.content); continue; }
    const role = m.role === "assistant" ? "model" : "user";
    const text = textOf(m.content);
    if (contents.length && contents[contents.length - 1].role === role) contents[contents.length - 1].parts[0].text += "\n\n" + text;
    else contents.push({ role, parts: [{ text }] });
  }
  if (!contents.length || contents[0].role !== "user") contents.unshift({ role: "user", parts: [{ text: "(fortsæt)" }] });
  return { system, contents };
}

const json = (obj, status) => new Response(JSON.stringify(obj), { status, headers: { ...CORS, "Content-Type": "application/json" } });

export default async function handler(req) {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (req.method !== "POST") return json({ error: "Brug POST" }, 405);
  if (!process.env.GEMINI_KEY) return json({ error: "Serveren mangler API-nøgle" }, 500);

  let body;
  try { body = await req.json(); } catch { return json({ error: "Ugyldig JSON" }, 400); }
  const { system, contents } = toGemini(body.messages);
  if (!contents.length) return json({ error: "Ingen beskeder" }, 400);

  const payload = {
    contents,
    ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {}),
    generationConfig: {
      temperature: typeof body.temperature === "number" ? body.temperature : 0.4,
      maxOutputTokens: body.max_tokens || 1500,
      ...(body.json ? { responseMimeType: "application/json" } : {}),
    },
    safetySettings: [
      { category: "HARM_CATEGORY_HARASSMENT", threshold: "BLOCK_NONE" },
      { category: "HARM_CATEGORY_HATE_SPEECH", threshold: "BLOCK_NONE" },
      { category: "HARM_CATEGORY_SEXUALLY_EXPLICIT", threshold: "BLOCK_NONE" },
      { category: "HARM_CATEGORY_DANGEROUS_CONTENT", threshold: "BLOCK_NONE" },
    ],
  };

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:streamGenerateContent?alt=sse`;
  let up;
  try {
    up = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json", "X-goog-api-key": process.env.GEMINI_KEY }, body: JSON.stringify(payload) });
  } catch (e) { return json({ error: "Kunne ikke nå Gemini", detail: String(e).slice(0, 300) }, 502); }
  if (!up.ok || !up.body) { const t = await up.text().catch(() => ""); return json({ error: "Gemini-fejl", status: up.status, detail: t.slice(0, 400) }, 502); }

  // Gemini-SSE → simpel {text}-SSE til appen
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
            if (!d) continue;
            try { const j = JSON.parse(d); const t = (j.candidates?.[0]?.content?.parts || []).map((p) => p.text || "").join(""); if (t) send({ text: t }); } catch {}
          }
        }
      } catch (e) { send({ error: String(e).slice(0, 200) }); }
      finally { controller.enqueue(enc.encode("data: [DONE]\n\n")); controller.close(); }
    },
  });
  return new Response(stream, { status: 200, headers: { ...CORS, "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-cache, no-transform" } });
}
