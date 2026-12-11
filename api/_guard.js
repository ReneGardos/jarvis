// Fælles sikkerhed for Jarvis' Vercel-funktioner. Filer med "_" foran i api/ bliver ikke selv til endpoints.
//
// Beskytter mod at fremmede hjemmesider bruger Groq-kvoten (origin-allowlist), mod misbrug (rate limiting)
// og mod for store/ugyldige forespørgsler (validering og lofter). Rate limiting er pr. edge-instans og derfor
// "best effort": den stopper løbske klienter og simple scripts, men er ikke en global kvote. Ligger
// UPSTASH_REDIS_REST_URL og UPSTASH_REDIS_REST_TOKEN på serveren (Upstash har en gratis plan), tæller `limit()`
// også i en fælles store, så grænsen gælder på tværs af alle instanser.

const DEFAULT_ORIGINS = [
  "https://renegardos.github.io",
  "https://jarvis-ai-steel-delta.vercel.app",
];
// Lokal udvikling og Vercel-preview-adresser for projektet jarvis-ai.
const ORIGIN_PATTERNS = [
  /^http:\/\/localhost(:\d+)?$/,
  /^http:\/\/127\.0\.0\.1(:\d+)?$/,
  /^https:\/\/jarvis-ai-[a-z0-9-]+\.vercel\.app$/,
  /^https:\/\/jarvis-[a-z0-9]+-nordical-medias-projects\.vercel\.app$/,
];

export function allowedOrigin(origin, env = globalThis.process?.env || {}) {
  if (!origin) return false;
  const extra = String(env.ALLOWED_ORIGINS || "").split(",").map((s) => s.trim()).filter(Boolean);
  if ([...DEFAULT_ORIGINS, ...extra].includes(origin)) return true;
  return ORIGIN_PATTERNS.some((re) => re.test(origin));
}

export function corsHeaders(origin, methods = "POST, OPTIONS") {
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": methods,
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Max-Age": "600",
    Vary: "Origin",
    "X-Content-Type-Options": "nosniff",
  };
}

export const json = (obj, status, headers = {}) =>
  new Response(JSON.stringify(obj), { status, headers: { ...headers, "Content-Type": "application/json; charset=utf-8" } });

/** Fælles indgang: håndterer preflight og afviser fremmede origins. Returnerer {res} ved afvisning, ellers {cors}. */
export function gate(req, { methods = "POST, OPTIONS" } = {}) {
  const origin = req.headers.get("origin") || "";
  if (!allowedOrigin(origin)) {
    return { res: json({ error: "Forbudt: ukendt afsender" }, 403, { Vary: "Origin", "X-Content-Type-Options": "nosniff" }) };
  }
  const cors = corsHeaders(origin, methods);
  if (req.method === "OPTIONS") return { res: new Response(null, { status: 204, headers: cors }) };
  if (!methods.split(",").map((m) => m.trim()).includes(req.method)) return { res: json({ error: "Metode ikke tilladt" }, 405, cors) };
  return { cors };
}

// ---------------- Rate limiting (glidende vindue pr. IP og endpoint) ----------------
const buckets = new Map(); // nøgle → tidsstempler (ms)
const MAX_KEYS = 5000;

export function clientIp(req) {
  const xff = req.headers.get("x-forwarded-for") || "";
  return (xff.split(",")[0] || req.headers.get("x-real-ip") || "ukendt").trim();
}

/** Registrerer et kald. Returnerer {ok, retryAfter} ud fra grænserne [{n, ms}, …]. */
export function hit(key, limits, now = Date.now()) {
  const maxWindow = Math.max(...limits.map((l) => l.ms));
  const arr = (buckets.get(key) || []).filter((t) => now - t < maxWindow);
  for (const { n, ms } of limits) {
    const inWin = arr.filter((t) => now - t < ms);
    if (inWin.length >= n) {
      buckets.set(key, arr);
      return { ok: false, retryAfter: Math.max(1, Math.ceil((ms - (now - inWin[0])) / 1000)) };
    }
  }
  arr.push(now);
  buckets.set(key, arr);
  if (buckets.size > MAX_KEYS) buckets.delete(buckets.keys().next().value); // undgå ubegrænset hukommelse
  return { ok: true, retryAfter: 0 };
}
export function _resetBuckets() { buckets.clear(); } // kun til tests

/** Fælles (global) tælling i Upstash Redis via REST: faste vinduer. Ingen store sat op → {ok:true, shared:false}.
 *  Svarer storen ikke inden 800 ms, lukkes der op (den lokale grænse gælder stadig) – en nede store må ikke stoppe chatten. */
export async function sharedHit(key, limits, { env = globalThis.process?.env || {}, fetchFn = globalThis.fetch, now = Date.now() } = {}) {
  const url = env.UPSTASH_REDIS_REST_URL, tok = env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !tok) return { ok: true, retryAfter: 0, shared: false };
  const wins = limits.map(({ n, ms }) => { const w = Math.floor(now / ms); return { n, ms, k: `rl:${key}:${ms}:${w}`, end: (w + 1) * ms }; });
  const cmds = wins.flatMap(({ k, ms }) => [["SET", k, "0", "PX", String(ms + 1000), "NX"], ["INCR", k]]);
  const ctl = typeof AbortController !== "undefined" ? new AbortController() : null;
  const t = ctl ? setTimeout(() => ctl.abort(), 800) : null;
  try {
    const r = await fetchFn(url.replace(/\/$/, "") + "/pipeline", { method: "POST", headers: { Authorization: "Bearer " + tok, "Content-Type": "application/json" },
      body: JSON.stringify(cmds), signal: ctl?.signal });
    if (!r.ok) return { ok: true, retryAfter: 0, shared: false, error: r.status };
    const out = await r.json();
    for (let i = 0; i < wins.length; i++) {
      const count = Number(out?.[i * 2 + 1]?.result);
      if (Number.isFinite(count) && count > wins[i].n) return { ok: false, retryAfter: Math.max(1, Math.ceil((wins[i].end - now) / 1000)), shared: true };
    }
    return { ok: true, retryAfter: 0, shared: true };
  } catch {
    return { ok: true, retryAfter: 0, shared: false, error: "unreachable" };
  } finally { if (t) clearTimeout(t); }
}

/** Lokal grænse først (gratis og hurtig), derefter den fælles, hvis den er sat op. */
export async function limit(key, limits, opts = {}) {
  const local = hit(key, limits, opts.now);
  if (!local.ok) return local;
  return sharedHit(key, limits, opts);
}

export function rateLimited(retryAfter, cors) {
  return json({ error: "For mange forespørgsler – prøv igen om lidt", retryAfter }, 429, { ...cors, "Retry-After": String(retryAfter) });
}

// ---------------- Validering af chat-forespørgsler ----------------
export const LIMITS = {
  maxMessages: 80,
  maxTextChars: 60000,          // pr. tekstdel
  maxTotalChars: 400000,        // alle beskeder tilsammen (ekskl. billeder)
  maxImages: 4,
  maxImageBytes: 4 * 1024 * 1024, // pr. billede (Vercel tillader højst 4,5 MB pr. request)
  maxBodyBytes: 4.5 * 1024 * 1024,
  maxTokens: 4096,
};
const ROLES = new Set(["system", "user", "assistant"]);

/** Validerer og normaliserer beskeder. Returnerer {messages, images} eller {error}. */
export function validateMessages(input, L = LIMITS) {
  if (!Array.isArray(input) || !input.length) return { error: "Ingen beskeder" };
  if (input.length > L.maxMessages) return { error: `For mange beskeder (maks ${L.maxMessages})` };
  let total = 0, images = 0;
  const out = [];
  for (const m of input) {
    if (!m || typeof m !== "object" || !ROLES.has(m.role)) return { error: "Ugyldig rolle i en besked" };
    if (typeof m.content === "string") {
      if (m.content.length > L.maxTextChars) return { error: "En besked er for lang" };
      total += m.content.length;
      out.push({ role: m.role, content: m.content });
    } else if (Array.isArray(m.content)) {
      const parts = [];
      for (const p of m.content) {
        if (p?.type === "text" && typeof p.text === "string") {
          if (p.text.length > L.maxTextChars) return { error: "En besked er for lang" };
          total += p.text.length; parts.push({ type: "text", text: p.text });
        } else if (p?.type === "image_url" && typeof p.image_url?.url === "string") {
          const url = p.image_url.url;
          const okData = /^data:image\/(png|jpe?g|webp|gif);base64,[A-Za-z0-9+/]/.test(url);
          const okHttp = /^https:\/\//.test(url) && url.length < 2048;
          if (!okData && !okHttp) return { error: "Ugyldigt billede" };
          if (okData && url.length * 0.75 > L.maxImageBytes) return { error: "Billedet er for stort (maks 4 MB)" };
          if (++images > L.maxImages) return { error: `For mange billeder (maks ${L.maxImages})` };
          parts.push({ type: "image_url", image_url: { url } });
        } else return { error: "Ugyldigt beskedindhold" };
      }
      if (!parts.length) return { error: "Tom besked" };
      out.push({ role: m.role, content: parts });
    } else return { error: "Ugyldigt beskedindhold" };
  }
  if (total > L.maxTotalChars) return { error: "Samtalen er for lang – start en ny chat" };
  return { messages: out, images };
}

export const clamp = (v, lo, hi, dflt) => (typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : dflt);
