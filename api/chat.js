// Jarvis' "hjerne" på serveren: tager OpenAI-stil beskeder fra appen, kalder Groq (hurtig, OpenAI-kompatibel)
// og streamer teksten tilbage som simple SSE-linjer: data: {"text":"..."}.
// API-nøglen ligger KUN som krypteret miljøvariabel (GROQ_KEY) på Vercel – aldrig i appen eller koden.
//
// Sikkerhed (se _guard.js): kun Jarvis' egne adresser må kalde, rate limiting pr. IP, validering af alle
// beskeder og hårde lofter på tokens. Klienten vælger et NIVEAU (tier), aldrig et frit modelnavn.
import { clamp, clientIp, gate, hit, json, LIMITS, rateLimited, validateMessages } from "./_guard.js";

export const config = { runtime: "edge" };

// Model-niveauer. Hvert niveau er en prioriteret liste – serveren bruger den første, kontoen har adgang til.
// Groqs gratisniveau giver HVER model sit eget loft (8.000 tokens/min), så flere modeller pr. niveau ≈ flere gange så
// meget plads, før man rammer "rate limit". Gemini (gratis nøgle fra Google AI Studio) bruges som sidste reserve, hvis
// GEMINI_KEY er sat på Vercel.
export const TIERS = {
  // Hver liste slutter med modeller, der har deres EGEN kvote hos Groq – så en travl/opbrugt model ikke giver fejl i chatten.
  // Modeller kontoen ikke har (fx udfasede) springes automatisk over.
  reasoning: ["openai/gpt-oss-120b", "qwen/qwen3.8-27b", "llama-3.3-70b-versatile", "openai/gpt-oss-20b", "llama-3.1-8b-instant"], // chat, planlægning, QA
  fast: ["openai/gpt-oss-20b", "qwen/qwen3.8-27b", "llama-3.1-8b-instant", "openai/gpt-oss-120b"],                               // korte svar, klassifikation
  code: ["openai/gpt-oss-120b", "qwen/qwen3.8-27b", "llama-3.3-70b-versatile", "openai/gpt-oss-20b"],                            // kode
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

// Modeller der lige har ramt loftet, springes over (først) indtil ventetiden er gået. Lever pr. edge-instans.
const cooldown = new Map();
export function _resetCooldown() { cooldown.clear(); }
/** "Please try again in 6.0525s" / "in 1m2.5s" / Retry-After-header → sekunder. Ren funktion. */
export function retryAfterSeconds(text = "", header = null) {
  const h = Number(header);
  if (Number.isFinite(h) && h > 0) return h;
  const m = String(text).match(/try again in\s+(?:(\d+)m)?\s*([\d.]+)s/i);
  if (m) return (Number(m[1] || 0) * 60) + Number(m[2]);
  const ms = String(text).match(/try again in\s+([\d.]+)ms/i);
  return ms ? Number(ms[1]) / 1000 : 10;
}
/** Sortér kandidater, så modeller i "køle-pause" kommer sidst. Ren funktion. */
export function orderByCooldown(models, now = Date.now()) {
  const ready = models.filter((m) => !(cooldown.get(m) > now)), cool = models.filter((m) => cooldown.get(m) > now);
  return [...ready, ...cool.sort((a, b) => cooldown.get(a) - cooldown.get(b))];
}
const GEMINI_URL = "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const RETRYABLE = /model_not_found|does not exist|do not have access|decommission|not available|not found|over capacity|rate_limit|tokens per minute|request too large|context_length|reduce the length|reasoning_effort|unsupported|not supported/i;
const isGptOss = (m) => /gpt-oss/.test(m);
const EFFORTS = new Set(["low", "medium", "high"]);

/** Bygger forespørgslen. gpt-oss er "tænkende" modeller: tankerne tæller med i token-loftet,
 *  så vi styrer tænkeniveauet (lavt som standard i chatten), ellers kan svaret blive afkortet eller tomt. */
export function groqPayload(model, { messages, temperature, max_tokens, json, effort }) {
  const p = { model, messages, temperature, max_tokens, stream: true };
  if (json) p.response_format = { type: "json_object" };
  if (isGptOss(model)) p.reasoning_effort = EFFORTS.has(effort) ? effort : "low";
  return p;
}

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

  const effort = typeof body.effort === "string" ? body.effort : undefined;
  let up = null, lastErr = "", lastStatus = 502, used = "", minWait = Infinity, allLimited = true;
  const call = (model, provider = "groq") => fetch(provider === "gemini" ? GEMINI_URL : "https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${provider === "gemini" ? process.env.GEMINI_KEY : process.env.GROQ_KEY}` },
    body: JSON.stringify(groqPayload(model, { messages: v.messages, temperature, max_tokens, json: body.json === true, effort })),
  });
  const attempt = async (model, provider) => {
    let res;
    try { res = await call(model, provider); } catch { allLimited = false; lastErr = "Kunne ikke nå AI-udbyderen"; return false; }
    if (res.ok && res.body) { up = res; used = provider === "gemini" ? `gemini:${model}` : model; return true; }
    lastErr = await res.text().catch(() => ""); lastStatus = res.status;
    if (res.status === 413) { allLimited = false; return null; }   // for stor til modellens minutkvote → prøv en anden model
    if (res.status === 429 || /rate_limit|tokens per minute/i.test(lastErr)) {
      const w = retryAfterSeconds(lastErr, res.headers.get("retry-after"));
      cooldown.set(model, Date.now() + w * 1000); minWait = Math.min(minWait, w);
      return null;                                   // prøv næste model
    }
    allLimited = false;
    if (!RETRYABLE.test(lastErr) && res.status < 500) return "stop";   // fejl der ikke løses af en anden model
    return null;
  };
  const order = orderByCooldown(candidates);
  for (const model of order) { const r = await attempt(model, "groq"); if (r === true || r === "stop") break; }
  // Reserve: Gemini (hvis nøglen er sat og ikke billeder)
  if (!up && process.env.GEMINI_KEY && v.images === 0) await attempt(process.env.GEMINI_MODEL || "gemini-flash-latest", "gemini");
  // Alle modeller havde travlt: vent kort (højst 8 sek.) og prøv den, der bliver ledig først
  if (!up && allLimited && minWait <= 8) {
    await sleep(Math.ceil(minWait * 1000) + 250);
    await attempt(orderByCooldown(candidates)[0], "groq");
  }
  if (!up) {
    if (allLimited && minWait < Infinity) {
      const sec = Math.ceil(minWait);
      return json({ error: `Alle gratis AI-modeller er travle lige nu – prøv igen om ${sec} sekunder.`, code: "busy", retryAfter: sec }, 429, { ...cors, "Retry-After": String(sec) });
    }
    const busy = lastStatus === 413;
    return json({ error: busy ? "Beskeden er for lang til AI'en lige nu – prøv en kortere besked eller en ny samtale" : "AI-udbyderen svarede med en fejl", code: busy ? "busy" : "upstream", status: lastStatus, detail: lastErr.slice(0, 300) }, busy ? 429 : 502, cors);
  }

  // Groq streamer OpenAI-SSE → simple hændelser til appen:
  //   {text}  svartekst · {think} modellens tankegang (vises foldet) · {done:{finish,model}} · {error}
  // Tankerne sender også liv til appen, så dens vagthund ikke afbryder, mens modellen tænker.
  const stream = new ReadableStream({
    async start(controller) {
      const reader = up.body.getReader(); const dec = new TextDecoder(); const enc = new TextEncoder(); let buf = "", finish = "";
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
            let j; try { j = JSON.parse(d); } catch { continue; }
            if (j.error) { send({ error: String(j.error.message || j.error).slice(0, 300) }); continue; }
            const c = j.choices?.[0]; if (!c) continue;
            const r = c.delta?.reasoning; if (r) send({ think: r });
            const t = c.delta?.content || ""; if (t) send({ text: t });
            if (c.finish_reason) finish = c.finish_reason;
          }
        }
        send({ done: { finish: finish || "stop", model: used } });
      } catch { send({ error: "Forbindelsen til AI-udbyderen blev afbrudt" }); }
      finally { controller.enqueue(enc.encode("data: [DONE]\n\n")); controller.close(); }
    },
  });
  return new Response(stream, { status: 200, headers: { ...cors, "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-cache, no-transform", "X-Jarvis-Model": used, "Access-Control-Expose-Headers": "X-Jarvis-Model" } });
}
