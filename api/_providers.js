// JARVIS' fælles AI-gateway (edge): udbyder-adaptere, model-egenskaber, pris-firewall og helbred.
// Filer med "_" foran i api/ bliver ikke selv til endpoints.
//
// Én sandhed for HVILKE modeller chatten må bruge og i hvilken rækkefølge:
//   • Hver udbyder er en OpenAI-kompatibel adapter (url + nøgle fra miljøvariabel + modeller pr. niveau).
//   • PRIS-FIREWALL: kun udbydere, der er bekræftet gratis (eller din egen server), må bruges. Betalte og
//     ubekræftede udbydere er slået fra, indtil ejeren udtrykkeligt slår dem til med miljøvariabler:
//       AI_MONTHLY_BUDGET_DKK=0 · AI_ALLOW_PAID_PROVIDERS=false · AI_ALLOW_UNVERIFIED_FREE_PROVIDERS=false
//     Firewallen kan IKKE se, om der er slået betaling til på selve kontoen hos en udbyder – den sikrer,
//     at Jarvis aldrig selv vælger en udbyder, der er klassificeret som betalt.
//   • EGENSKABER: en opgave med billeder eller JSON sendes aldrig til en model, der ikke kan det.
//   • HELBRED: en model, der har ramt sit loft, hviler til loftet er væk (cooldown); en udbyder med gentagne
//     fejl springes over i en kort periode (afbryder / circuit breaker). Lever pr. edge-instans.
//
// Gratis-status er slået op 11. december 2026 (se docs/JARVIS_MODEL_ROUTING.md for kilder og lofter).

export const CHECKED = "2026-12-11";

/** class: "free" (bekræftet gratis niveau) · "unverified" (modstridende oplysninger) · "selfhosted" · "paid" */
export const PROVIDERS = {
  groq: {
    label: "Groq", url: "https://api.groq.com/openai/v1/chat/completions", keyEnv: "GROQ_KEY", class: "free", trains: false,
    // Hver liste slutter med modeller, der har deres EGEN kvote – så en travl/opbrugt model ikke giver fejl i chatten.
    // Modeller kontoen ikke har (fx udfasede) springes automatisk over.
    tiers: {
      // llama-3.3-70b-versatile og llama-3.1-8b-instant fjernet 21/12-2026: Groq svarer 404 model_not_found.
      reasoning: ["openai/gpt-oss-120b", "qwen/qwen3.8-27b", "openai/gpt-oss-20b"],
      fast: ["openai/gpt-oss-20b", "qwen/qwen3.8-27b", "openai/gpt-oss-120b"],
      code: ["openai/gpt-oss-120b", "qwen/qwen3.8-27b", "openai/gpt-oss-20b"],
      vision: [
        "meta-llama/llama-4-scout-17b-16e-instruct",
        "meta-llama/llama-4-maverick-17b-128e-instruct",
        "qwen/qwen3.8-27b",
        "qwen/qwen3.6-27b",
        "llama-3.2-90b-vision-preview",
        "llama-3.2-11b-vision-preview",
      ],
    },
    json: true,
  },
  gemini: {
    label: "Google Gemini", url: "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions", keyEnv: "GEMINI_KEY",
    class: "free", trains: true,                          // gratisniveauet: Google må bruge indholdet til at forbedre modellerne
    modelEnv: "GEMINI_MODEL",
    tiers: { reasoning: ["gemini-flash-latest", "gemini-flash-lite-latest"], fast: ["gemini-flash-lite-latest", "gemini-flash-latest"],
      code: ["gemini-flash-latest", "gemini-flash-lite-latest"], vision: ["gemini-flash-latest", "gemini-flash-lite-latest"] },
    json: true,
  },
  // HOVEDMODEL, når MISTRAL_KEY er sat: kun Mistrals open source-modeller (Apache 2.0 – Mistral Large 3 og Small 3.2).
  // Gratis "Experiment"-plan: ca. 500.000 tokens/min og 1 forespørgsel/sek. – langt over Groqs 8.000 tokens/min.
  // OBS: på gratisplanen må Mistral bruge indholdet til træning (slå AI_PRIVATE_ONLY til for at springe den over).
  mistral: {
    label: "Mistral (open source)", url: "https://api.mistral.ai/v1/chat/completions", keyEnv: "MISTRAL_KEY", class: "free", trains: true,
    modelEnv: "MISTRAL_MODEL",
    tiers: { reasoning: ["mistral-large-latest", "mistral-small-latest"], fast: ["mistral-small-latest", "mistral-large-latest"],
      code: ["mistral-large-latest", "mistral-small-latest"], vision: ["mistral-small-latest", "mistral-large-latest"] },
    json: true,
  },
  openrouter: {
    label: "OpenRouter (gratis-modeller)", url: "https://openrouter.ai/api/v1/chat/completions", keyEnv: "OPENROUTER_KEY",
    class: "free", trains: true, modelEnv: "OPENROUTER_MODEL",
    // Kun modeller, der ender på ":free", eller routeren "openrouter/free" – alt andet koster penge og afvises (se onlyFree).
    tiers: { reasoning: ["openrouter/free"], fast: ["openrouter/free"], code: ["openrouter/free"], vision: ["openrouter/free"] },
    json: false, onlyFree: true,
  },
  cerebras: {
    label: "Cerebras", url: "https://api.cerebras.ai/v1/chat/completions", keyEnv: "CEREBRAS_KEY", class: "unverified", trains: false,
    modelEnv: "CEREBRAS_MODEL",
    tiers: { reasoning: ["gpt-oss-120b"], fast: ["gpt-oss-120b"], code: ["gpt-oss-120b"], vision: [] },
    json: true,
  },
  // NVIDIA API-kataloget (build.nvidia.com): open source-modeller, ca. 40 forespørgsler/min. Det er en PRØVE-tjeneste
  // (vilkårene sigter mod udvikling og test), så den står som "unverified" og bruges kun som reserve, når ejeren
  // både har sat NVIDIA_KEY og AI_ALLOW_UNVERIFIED_FREE_PROVIDERS=true.
  nvidia: {
    label: "NVIDIA (open source)", url: "https://integrate.api.nvidia.com/v1/chat/completions", keyEnv: "NVIDIA_KEY",
    class: "unverified", trains: true, modelEnv: "NVIDIA_MODEL",
    tiers: { reasoning: ["openai/gpt-oss-120b", "qwen/qwen3-next-80b-a3b-instruct", "meta/llama-3.3-70b-instruct"],
      fast: ["openai/gpt-oss-20b", "meta/llama-3.3-70b-instruct"], code: ["openai/gpt-oss-120b", "qwen/qwen3-coder-480b-a35b-instruct"],
      vision: ["meta/llama-4-maverick-17b-128e-instruct"] },
    json: true,
  },
  // Din egen OpenAI-kompatible server (fx selfhost/gate foran Ollama). Klassen kan sættes til "paid" for en betalt tjeneste.
  custom: {
    label: "Egen server", urlEnv: "AI_CUSTOM_URL", keyEnv: "AI_CUSTOM_KEY", classEnv: "AI_CUSTOM_CLASS", class: "selfhosted", trains: false,
    modelEnv: "AI_CUSTOM_MODEL", visionEnv: "AI_CUSTOM_VISION_MODEL",
    tiers: { reasoning: ["auto"], fast: ["auto"], code: ["auto"], vision: [] },
    json: true,
  },
};
// Mistral først: den har langt mest plads på gratisplanen. Uden MISTRAL_KEY springes den bare over, og Groq tager over.
export const DEFAULT_ORDER = ["mistral", "groq", "gemini", "nvidia", "openrouter", "cerebras", "custom"];
export const TIER_NAMES = ["reasoning", "fast", "code", "vision"];

const envOf = (env) => env || globalThis.process?.env || {};
const truthy = (v) => /^(1|true|yes|ja|on)$/i.test(String(v || "").trim());
const CLASSES = new Set(["free", "unverified", "selfhosted", "paid"]);

/** Pris-politikken, som den er sat i miljøet. Standard: 0 kr., ingen betalte, ingen ubekræftede. */
export function policy(env) {
  const e = envOf(env);
  const budget = Number(e.AI_MONTHLY_BUDGET_DKK);
  return {
    budgetDkk: Number.isFinite(budget) && budget > 0 ? budget : 0,
    allowPaid: truthy(e.AI_ALLOW_PAID_PROVIDERS),
    allowUnverified: truthy(e.AI_ALLOW_UNVERIFIED_FREE_PROVIDERS),
    privateOnly: truthy(e.AI_PRIVATE_ONLY),            // spring udbydere over, der må træne på indholdet
  };
}

export function providerClass(id, env) {
  const p = PROVIDERS[id]; if (!p) return "paid";
  const c = p.classEnv ? String(envOf(env)[p.classEnv] || "").trim().toLowerCase() : "";
  return CLASSES.has(c) ? c : p.class;
}
export function providerUrl(id, env) {
  const p = PROVIDERS[id]; if (!p) return "";
  if (!p.urlEnv) return p.url;
  const u = String(envOf(env)[p.urlEnv] || "").trim().replace(/\/+$/, "");
  if (!/^https:\/\/[^\s/]+/.test(u)) return "";                       // kun https – nøglen må aldrig sendes i klartekst
  return /\/chat\/completions$/.test(u) ? u : u + (/\/v1$/.test(u) ? "" : "/v1") + "/chat/completions";
}

/**
 * PRIS-FIREWALL: må denne udbyder bruges? Returnerer {ok, reason}. Ren funktion.
 * Hvert eneste kald til en model går gennem denne (via candidates()).
 */
export function eligible(id, env) {
  const p = PROVIDERS[id], e = envOf(env);
  if (!p) return { ok: false, reason: "ukendt udbyder" };
  if (!e[p.keyEnv]) return { ok: false, reason: "ingen nøgle" };
  if (!providerUrl(id, e)) return { ok: false, reason: "ingen adresse" };
  const pol = policy(e), cls = providerClass(id, e);
  if (cls === "paid" && !(pol.allowPaid && pol.budgetDkk > 0)) return { ok: false, reason: "betalt udbyder er slået fra (0 kr.-politik)" };
  if (cls === "unverified" && !pol.allowUnverified) return { ok: false, reason: "gratis-status er ikke bekræftet" };
  if (pol.privateOnly && p.trains) return { ok: false, reason: "udbyderen må træne på indholdet (privat-tilstand)" };
  return { ok: true, reason: "" };
}

/** Modeller for et niveau hos en udbyder. Miljøvariablen (fx GEMINI_MODEL) kommer forrest. */
export function modelsFor(id, tier, env) {
  const p = PROVIDERS[id], e = envOf(env); if (!p) return [];
  let list = [...(p.tiers[tier] || [])];
  if (tier === "vision") { const v = p.visionEnv && e[p.visionEnv]; if (v) list = [String(v)]; }
  else if (p.modelEnv && e[p.modelEnv]) { const m = String(e[p.modelEnv]); list = [m, ...list.filter((x) => x !== m && x !== "auto")]; }
  if (p.onlyFree) list = list.filter((m) => m === "openrouter/free" || /:free$/.test(m));   // aldrig en model, der koster
  return list;
}

export function providerOrder(env) {
  const raw = String(envOf(env).AI_PROVIDER_ORDER || "").split(",").map((s) => s.trim().toLowerCase()).filter((s) => PROVIDERS[s]);
  return [...new Set([...raw, ...DEFAULT_ORDER])];
}

const GROQ_KNOWN = new Set(Object.values(PROVIDERS.groq.tiers).flat());
export const label = (c) => (c.provider === "groq" ? c.model : `${c.provider}:${c.model}`);
export const keyOf = (c) => `${c.provider}:${c.model}`;

/**
 * Kandidater i prioriteret rækkefølge: [{provider, model}]. Kun udbydere, firewallen tillader, og kun modeller,
 * der kan det, opgaven kræver (billeder → vision-modeller; JSON → udbydere med JSON-svar).
 * Ældre app-versioner kan sende et modelnavn – det accepteres kun, hvis det er en kendt Groq-model.
 */
export function candidates({ tier, model, images = false, json = false } = {}, env) {
  const e = envOf(env);
  const t = images ? "vision" : (TIER_NAMES.includes(tier) && tier !== "vision" ? tier : "reasoning");
  const out = [];
  for (const id of providerOrder(e)) {
    if (!eligible(id, e).ok) continue;
    if (json && !PROVIDERS[id].json) continue;
    let list = modelsFor(id, t, e);
    if (id === "groq" && !images && model && GROQ_KNOWN.has(model)) list = [model, ...PROVIDERS.groq.tiers.reasoning.filter((m) => m !== model)];
    for (const m of list) out.push({ provider: id, model: m });
  }
  return out;
}

// ---------------- Helbred: cooldown pr. model + afbryder pr. udbyder ----------------
const cooldown = new Map();            // "udbyder:model" → tidspunkt, hvor loftet er væk
const breaker = new Map();             // udbyder → {fails, openUntil}
export const BREAKER = { threshold: 3, openMs: 60_000 };
const MAX_COOL_MS = 24 * 3600 * 1000;

const quota = new Map();               // udbyder → {model, remaining, limit, at} fra udbyderens egne svar-headers
const QUOTA_MAX_AGE_MS = 6 * 3600 * 1000;
export function resetHealth() { cooldown.clear(); breaker.clear(); quota.clear(); }

/** Udbyderens resterende kvote, som den selv melder den (Groq/OpenAI-stil: x-ratelimit-remaining-requests og -limit-requests).
 *  Pr. instans og kun så frisk som seneste svar – vises som et skøn, ikke en garanti. */
export function noteQuota(provider, model, headers, now = Date.now()) {
  const get = (k) => { try { return headers?.get?.(k) ?? null; } catch { return null; } };
  for (const [r, l] of [["x-ratelimit-remaining-requests", "x-ratelimit-limit-requests"], ["x-ratelimit-remaining", "x-ratelimit-limit"]]) {
    const remaining = Number(get(r)), limit = Number(get(l));
    if (get(r) !== null && Number.isFinite(remaining) && Number.isFinite(limit) && limit > 0) {
      quota.set(provider, { model, remaining: Math.max(0, Math.floor(remaining)), limit: Math.floor(limit), at: now });
      return true;
    }
  }
  return false;
}
export function quotaOf(provider, now = Date.now()) {
  const q = quota.get(provider);
  if (!q || now - q.at > QUOTA_MAX_AGE_MS) return null;
  return { model: q.model, remaining: q.remaining, limit: q.limit, ageSeconds: Math.round((now - q.at) / 1000) };
}
export function coolDown(c, seconds, now = Date.now()) {
  cooldown.set(keyOf(c), now + Math.min(MAX_COOL_MS, Math.max(0, seconds) * 1000));
}
export const coolingUntil = (c) => cooldown.get(keyOf(c)) || 0;
export function noteFailure(provider, now = Date.now()) {
  const b = breaker.get(provider) || { fails: 0, openUntil: 0 };
  b.fails += 1;
  if (b.fails >= BREAKER.threshold) { b.openUntil = now + BREAKER.openMs; b.fails = 0; }
  breaker.set(provider, b);
}
export function noteSuccess(provider) { breaker.delete(provider); }
export const breakerOpenUntil = (provider) => breaker.get(provider)?.openUntil || 0;

/** Hvornår en kandidat er klar igen (0 = nu). */
export function readyAt(c, now = Date.now()) {
  const t = Math.max(coolingUntil(c), breakerOpenUntil(c.provider));
  return t > now ? t : 0;
}
/** Klar-kandidater først (i prioriteret rækkefølge); de hvilende sidst, den der bliver ledig først forrest. Ren funktion. */
export function orderByHealth(list, now = Date.now()) {
  const ready = list.filter((c) => !readyAt(c, now)), rest = list.filter((c) => readyAt(c, now));
  return [...ready, ...rest.sort((a, b) => readyAt(a, now) - readyAt(b, now))];
}

/** "Please try again in 6.0525s" / "in 1m2.5s" / "in 2h3m4s" / "450ms" / Retry-After-header → sekunder. Ren funktion. */
export function retryAfterSeconds(text = "", header = null) {
  const h = Number(header);
  if (Number.isFinite(h) && h > 0) return h;
  const s = String(text);
  const ms = s.match(/try again in\s+([\d.]+)ms/i);
  if (ms) return Number(ms[1]) / 1000;
  const m = s.match(/try again in\s+(?:(\d+)h)?\s*(?:(\d+)m)?\s*(?:([\d.]+)s)?/i);
  if (m && (m[1] || m[2] || m[3])) return Number(m[1] || 0) * 3600 + Number(m[2] || 0) * 60 + Number(m[3] || 0);
  return 10;
}

/** Overblik til AI-modelcentret (GET /api/models). Indeholder ALDRIG nøgler – kun om de er sat. */
export function gatewayState(env, now = Date.now()) {
  const e = envOf(env), pol = policy(e);
  const providers = providerOrder(e).map((id) => {
    const p = PROVIDERS[id], el = eligible(id, e);
    const tiers = {}, cooling = [];
    for (const t of TIER_NAMES) {
      tiers[t] = modelsFor(id, t, e);
      for (const m of tiers[t]) {
        const u = coolingUntil({ provider: id, model: m });
        if (u > now && !cooling.some((x) => x.model === m)) cooling.push({ model: m, seconds: Math.ceil((u - now) / 1000) });
      }
    }
    const open = breakerOpenUntil(id);
    return { id, label: p.label, class: providerClass(id, e), configured: !!e[p.keyEnv], enabled: el.ok, reason: el.reason,
      trains: !!p.trains, json: !!p.json, vision: tiers.vision.length > 0, tiers, cooling, pausedSeconds: open > now ? Math.ceil((open - now) / 1000) : 0,
      quota: quotaOf(id, now) };
  });
  return { checked: CHECKED, policy: pol, order: providerOrder(e), providers };
}
