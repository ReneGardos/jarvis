// Jarvis' "hjerne" på serveren: tager OpenAI-stil beskeder fra appen, kalder Groq (hurtig, OpenAI-kompatibel)
// og streamer teksten tilbage som simple SSE-linjer: data: {"text":"..."}.
// API-nøglen ligger KUN som krypteret miljøvariabel (GROQ_KEY) på Vercel – aldrig i appen eller koden.
//
// Sikkerhed (se _guard.js): kun Jarvis' egne adresser må kalde, rate limiting pr. IP, validering af alle
// beskeder og hårde lofter på tokens. Klienten vælger et NIVEAU (tier), aldrig et frit modelnavn.
import { clamp, clientIp, gate, hit, json, LIMITS, rateLimited, validateMessages } from "./_guard.js";

export const config = { runtime: "edge" };

// Model-niveauer. Hvert niveau er en prioriteret liste – serveren bruger den første, kontoen har adgang til.
export const TIERS = {
  reasoning: ["openai/gpt-oss-120b"],                                            // planlægning, svære opgaver, QA
  fast: ["openai/gpt-oss-20b", "llama-3.1-8b-instant", "openai/gpt-oss-120b"],    // korte svar, klassifikation
  code: ["openai/gpt-oss-120b"],                                                 // kode
  vision: [                                                                      // billeder (foto→CAD m.m.)
    "meta-llama/llama-4-scout-17b-16e-instruct",
    "meta-llama/llama-4-maverick-17b-128e-instruct",
    "qwen/qwen3.8-27b",
    "qwen/qwen3.6-27b",
    "llama-3.2-90b-vision-preview",
    "llama-3.2-11b-vision-preview",
  ],
};
const KNOWN = new Set(Object.values(TIERS).flat());

/** Vælger kandidat-modeller. Ældre app-versioner kan sende et modelnavn – det accepteres kun hvis det er kendt. */
export function pickCandidates({ tier, model, images }) {
  if (images) return TIERS.vision;                       // billeder kræver altid en vision-model
  if (model && KNOWN.has(model)) return [model, ...TIERS.reasoning.filter((m) => m !== model)];
  return TIERS[tier] && tier !== "vision" ? TIERS[tier] : TIERS.reasoning;
}

const RETRYABLE = /model_not_found|does not exist|do not have access|decommission|not available|not found|over capacity|rate_limit/i;

export default async function handler(req) {
  const g = gate(req);
  if (g.res) return g.res;
  const { cors } = g;

  const rl = hit("chat:" + clientIp(req), [{ n: 30, ms: 60_000 }, { n: 600, ms: 86_400_000 }]);
  if (!rl.ok) return rateLimited(rl.retryAfter, cors);

  if (!process.env.GROQ_KEY) return json({ error: "Serveren mangler API-nøgle (GROQ_KEY)" }, 500, cors);
  const len = Number(req.headers.get("content-length") || 0);
  if (len > LIMITS.maxBodyBytes) return json({ error: "Forespørgslen er for stor" }, 413, cors);

  let body;
  try { body = await req.json(); } catch { return json({ error: "Ugyldig JSON" }, 400, cors); }
  if (!body || typeof body !== "object") return json({ error: "Ugyldig forespørgsel" }, 400, cors);

  const v = validateMessages(body.messages);
  if (v.error) return json({ error: v.error }, 400, cors);

  const candidates = pickCandidates({ tier: body.tier, model: body.model, images: v.images > 0 });
  const temperature = clamp(body.temperature, 0, 1.5, 0.4);
  const max_tokens = Math.round(clamp(body.max_tokens, 1, LIMITS.maxTokens, 1500));

  let up = null, lastErr = "", lastStatus = 502, used = "";
  for (const model of candidates) {
    const payload = { model, messages: v.messages, temperature, max_tokens, stream: true, ...(body.json === true ? { response_format: { type: "json_object" } } : {}) };
    let res;
    try {
      res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.GROQ_KEY}` },
        body: JSON.stringify(payload),
      });
    } catch { return json({ error: "Kunne ikke nå AI-udbyderen" }, 502, cors); }
    if (res.ok && res.body) { up = res; used = model; break; }
    lastErr = await res.text().catch(() => ""); lastStatus = res.status;
    if (!RETRYABLE.test(lastErr) && res.status !== 429 && res.status < 500) break; // fejl der ikke løses af en anden model
  }
  if (!up) return json({ error: "AI-udbyderen svarede med en fejl", status: lastStatus, detail: lastErr.slice(0, 300) }, 502, cors);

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
      } catch { send({ error: "Forbindelsen til AI-udbyderen blev afbrudt" }); }
      finally { controller.enqueue(enc.encode("data: [DONE]\n\n")); controller.close(); }
    },
  });
  return new Response(stream, { status: 200, headers: { ...cors, "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-cache, no-transform", "X-Jarvis-Model": used } });
}
