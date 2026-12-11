// Realistiske billeder: Jarvis kalder verdens bedste billedmodeller gennem Vercel AI Gateway.
//
//  * Ingen nøgle i koden: på Vercel bruges projektets OIDC-token automatisk (eller AI_GATEWAY_API_KEY, hvis sat).
//  * Klienten vælger et NIVEAU, aldrig et frit modelnavn. Hvert niveau har reserver, hvis en model fejler.
//  * Prompten forbedres først (Groq, gratis): dansk → detaljeret engelsk fotobeskrivelse med kamera, lys og materialer.
//    Det er den største enkeltfaktor for realisme.
//  * Redigering: send et billede med (data-URL) + hvad der skal ændres – som Nano Banana.
//  * Rate limiting pr. IP; billeder koster penge (Vercel giver $5 i AI Gateway-kredit pr. måned).
import { limit, clamp, clientIp, gate, hit, json, rateLimited } from "./_guard.js";

export const config = { maxDuration: 120 };

const GATEWAY = "https://ai-gateway.vercel.sh/v1";

// Niveauer → prioriteret liste af [model, måde, ekstra]. "images" = /images/generations, "chat" = multimodal LLM.
export const TIERS = {
  hurtig: [["bfl/flux-3.1-image", "images", { quality: "fast" }], ["bfl/flux-3-image-klein", "images", {}], ["bytedance/seedream-5.5", "images", {}]],
  foto: [["openai/gpt-image-2.6-sunburst", "images", { quality: "medium" }], ["openai/gpt-image-2", "images", { quality: "medium" }], ["bfl/flux-3.1-image", "images", {}]],
  bedst: [["openai/gpt-image-2.6-sunburst", "images", { quality: "high" }], ["google/gemini-3-pro-image", "chat", {}], ["bfl/flux-3-image", "images", {}]],
  nano: [["google/gemini-3.1-flash-image", "chat", {}], ["google/gemini-3-pro-image", "chat", {}], ["openai/gpt-image-2.6-sunburst", "images", { quality: "medium" }]],
  "nano-pro": [["google/gemini-3-pro-image", "chat", {}], ["google/gemini-3.1-flash-image", "chat", {}]],
};
// Redigering af et eksisterende billede: modeller der tager billeder ind
export const EDIT_TIERS = {
  hurtig: [["google/gemini-3.1-flash-image", "chat", {}], ["openai/gpt-image-2", "edits", { quality: "low" }]],
  foto: [["openai/gpt-image-2.6-sunburst", "edits", { quality: "medium" }], ["google/gemini-3.1-flash-image", "chat", {}], ["bfl/flux-kontext-pro", "edits", {}]],
  bedst: [["openai/gpt-image-2.6-sunburst", "edits", { quality: "high" }], ["google/gemini-3-pro-image", "chat", {}], ["bfl/flux-kontext-max", "edits", {}]],
  nano: [["google/gemini-3.1-flash-image", "chat", {}], ["google/gemini-3-pro-image", "chat", {}]],
  "nano-pro": [["google/gemini-3-pro-image", "chat", {}], ["google/gemini-3.1-flash-image", "chat", {}]],
};

export const ASPECTS = ["1:1", "4:5", "3:4", "2:3", "9:16", "5:4", "4:3", "3:2", "16:9"];

/** Billedstørrelse pr. model. OpenAI: de tre sikre formater (appen beskærer præcist bagefter). Flux/Seedream: frit, ca. 1 MP (2 MP for "bedst"). */
export function sizeFor(model, aspect = "1:1", tier = "foto") {
  const [a, b] = String(aspect).split(":").map(Number); const r = a && b ? a / b : 1;
  if (model.startsWith("openai/")) return r > 1.15 ? "1536x1024" : r < 0.87 ? "1024x1536" : "1024x1024";
  const mp = (tier === "bedst" ? 2 : 1) * 1024 * 1024, s16 = (v) => Math.max(256, Math.round(v / 16) * 16);
  return `${s16(Math.sqrt(mp * r))}x${s16(Math.sqrt(mp / r))}`;
}

const ENHANCE = `You turn a short (often Danish) image request into ONE English prompt for a state-of-the-art photorealistic image model.
Rules: keep every concrete detail the user gave (people, objects, text in quotes, brand colours, place). Unless the user asks for another style,
describe it as a real photograph: subject and action, setting with specific Danish/Scandinavian details when relevant, time of day and light
(direction, quality), camera and lens (e.g. "full-frame camera, 35mm lens, f/2.8"), composition, realistic textures and imperfections,
natural skin, true-to-life colours. No "8k, masterpiece, trending" filler. Any text that must appear in the image stays in its original language
inside quotes. Max 110 words. Reply with the prompt only.`;

/** Forbedrer prompten med Groq (gratis og hurtigt). Fejl → original prompt. */
export async function enhancePrompt(prompt, { editing = false } = {}) {
  if (!process.env.GROQ_KEY) return prompt;
  try {
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 8000);
    const r = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST", signal: ctl.signal,
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.GROQ_KEY}` },
      body: JSON.stringify({ model: "openai/gpt-oss-120b", temperature: 0.4, max_tokens: 600,
        messages: [{ role: "system", content: editing ? "Translate this image-edit instruction to clear, specific English. Say what must change and that everything else (people, faces, composition, lighting) must stay exactly the same. Reply with the instruction only." : ENHANCE },
          { role: "user", content: prompt }] }),
    });
    clearTimeout(t);
    if (!r.ok) return prompt;
    const j = await r.json();
    const out = String(j.choices?.[0]?.message?.content || "").replace(/^["'\s]+|["'\s]+$/g, "").trim();
    return out.length > 10 ? out.slice(0, 2000) : prompt;
  } catch { return prompt; }
}

function token(req) {
  return process.env.AI_GATEWAY_API_KEY || req.headers.get("x-vercel-oidc-token") || process.env.VERCEL_OIDC_TOKEN || "";
}

/** Filtype ud fra de første bytes (modeller er ikke enige om at fortælle det). */
export const mimeOf = (b64) => (b64.startsWith("iVBOR") ? "image/png" : b64.startsWith("UklGR") ? "image/webp" : "image/jpeg");

const DATA_URL = /^data:image\/(png|jpe?g|webp);base64,[A-Za-z0-9+/=]+$/;
const MAX_IMAGE = 3_500_000;   // ~2,6 MB billede som base64 (Vercel-grænse for request: 4,5 MB)

/** Kalder én model. Returnerer { images: [dataUrl], text } eller kaster med { status, retry }. */
export async function callModel([model, mode, extra], { prompt, aspect, tier, image, auth, n = 1 }) {
  let url, body;
  if (mode === "chat") {
    const content = [{ type: "text", text: `${prompt}\n\n(Output: one image, aspect ratio ${aspect}.)` }];
    if (image) content.push({ type: "image_url", image_url: { url: image } });
    url = `${GATEWAY}/chat/completions`;
    body = { model, messages: [{ role: "user", content }], modalities: ["text", "image"], stream: false };
  } else if (mode === "edits") {
    url = `${GATEWAY}/images/edits`;
    body = { model, prompt, images: [{ image_url: image }], n, ...(model.startsWith("openai/") ? { quality: extra.quality || "medium", size: "auto" } : {}) };
  } else {
    url = `${GATEWAY}/images/generations`;
    body = { model, prompt, n, size: sizeFor(model, aspect, tier), ...(model.startsWith("openai/") ? {} : { response_format: "b64_json" }),
      ...(model.startsWith("openai/") ? { quality: extra.quality || "medium", output_format: "jpeg" } : {}),
      ...(model.startsWith("bfl/") ? { providerOptions: { blackForestLabs: { outputFormat: "jpeg", ...(extra.quality === "fast" ? { quality: "fast" } : {}) } } } : {}) };
  }
  let r;
  try {
    r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${auth}` }, body: JSON.stringify(body) });
  } catch { const e = new Error("Kunne ikke nå AI Gateway"); e.retry = true; throw e; }
  const text = await r.text();
  if (!r.ok) {
    const e = new Error(text.slice(0, 300) || `HTTP ${r.status}`); e.status = r.status;
    e.retry = r.status >= 500 || r.status === 404 || r.status === 429 || /model|not (found|supported|available)|unsupported|invalid.*(size|param)/i.test(text);
    throw e;
  }
  let j; try { j = JSON.parse(text); } catch { const e = new Error("Ugyldigt svar fra modellen"); e.retry = true; throw e; }
  let images;
  if (mode === "chat") images = (j.choices?.[0]?.message?.images || []).map((i) => i?.image_url?.url).filter(Boolean);
  else images = (j.data || []).map((d) => (d.b64_json ? `data:${mimeOf(d.b64_json)};base64,${d.b64_json}` : d.url)).filter(Boolean);
  if (!images.length) { const e = new Error(mode === "chat" ? (j.choices?.[0]?.message?.content || "Modellen lavede intet billede").slice(0, 300) : "Modellen lavede intet billede"); e.retry = true; e.refusal = mode === "chat"; throw e; }
  return { images, text: mode === "chat" ? String(j.choices?.[0]?.message?.content || "").slice(0, 500) : "" };
}

// Node-funktion (ikke edge): billeder kan tage over 25 sekunder. Web-standard handlere pr. metode.
export async function POST(req) { return handler(req); }
export async function OPTIONS(req) { return handler(req); }

async function handler(req) {
  const g = gate(req);
  if (g.res) return g.res;
  const { cors } = g;
  const rl = await limit("image:" + clientIp(req), [{ n: 15, ms: 3_600_000 }, { n: 60, ms: 86_400_000 }]);
  if (!rl.ok) return rateLimited(rl.retryAfter, cors);
  const auth = token(req);
  if (!auth) return json({ error: "Billedserveren er ikke sat op: slå OIDC til for projektet eller tilføj AI_GATEWAY_API_KEY i Vercel." }, 500, cors);
  if (Number(req.headers.get("content-length") || 0) > 4_400_000) return json({ error: "Billedet er for stort (maks ca. 3 MB)" }, 413, cors);

  let body; try { body = await req.json(); } catch { return json({ error: "Ugyldig JSON" }, 400, cors); }
  const prompt = String(body?.prompt || "").trim().slice(0, 2000);
  if (prompt.length < 2) return json({ error: "Beskriv billedet" }, 400, cors);
  const tier = Object.hasOwn(TIERS, body.tier) ? body.tier : "foto";
  const aspect = ASPECTS.includes(body.aspect) ? body.aspect : "1:1";
  const n = Math.round(clamp(body.n, 1, 2, 1));
  let image = null;
  if (body.image != null) {
    if (typeof body.image !== "string" || body.image.length > MAX_IMAGE || !DATA_URL.test(body.image)) return json({ error: "Ugyldigt eller for stort billede (png/jpg/webp, maks ca. 2,5 MB)" }, 400, cors);
    image = body.image;
  }
  const used = body.enhance === false ? prompt : await enhancePrompt(prompt, { editing: !!image });
  const chain = (image ? EDIT_TIERS : TIERS)[tier];
  const errors = [];
  for (const step of chain) {
    try {
      const out = await callModel(step, { prompt: used, aspect, tier, image, auth, n });
      return json({ images: out.images.slice(0, n), model: step[0], prompt: used, note: out.text, edited: !!image }, 200, { ...cors, "Cache-Control": "no-store" });
    } catch (e) {
      errors.push(`${step[0]}: ${e.message}`.slice(0, 200));
      if (e.status === 401 || e.status === 403) return json({ error: "AI Gateway afviste adgangen (tjek OIDC eller AI_GATEWAY_API_KEY i Vercel)", detail: e.message.slice(0, 200) }, 502, cors);
      if (e.status === 402 || /credit|insufficient|budget|quota/i.test(e.message)) return json({ error: "AI Gateway-kreditten er brugt op for denne måned. Tilføj kredit i Vercel eller vent til næste måned." }, 402, cors);
      if (!e.retry) break;
    }
  }
  return json({ error: "Ingen billedmodel kunne lave billedet lige nu", detail: errors }, 502, cors);
}
