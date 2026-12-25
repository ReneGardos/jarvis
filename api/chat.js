// Jarvis' "hjerne" på serveren: tager OpenAI-stil beskeder fra appen, vælger selv model og udbyder gennem den fælles
// AI-gateway (_providers.js: Groq, Gemini, Mistral, OpenRouter-gratis, egen server …) og streamer teksten tilbage som
// simple SSE-linjer: data: {"text":"..."}. Skifter automatisk og usynligt til næste model/udbyder ved loft, fejl
// eller afbrudt svar – samtalen (alle beskeder) sendes uændret videre, så sammenhængen bevares.
// API-nøglerne ligger KUN som krypterede miljøvariabler på Vercel – aldrig i appen eller koden.
//
// Sikkerhed (se _guard.js): kun Jarvis' egne adresser må kalde, rate limiting pr. IP, validering af alle
// beskeder og hårde lofter på tokens. Klienten vælger et NIVEAU (tier), aldrig et frit modelnavn.
import { limit, clamp, clientIp, gate, hit, json, LIMITS, rateLimited, validateMessages } from "./_guard.js";
import { candidates, coolDown, label, noteFailure, noteSuccess, orderByHealth, PROVIDERS, providerUrl, resetHealth,
  noteQuota, retryAfterSeconds } from "./_providers.js";

export const config = { runtime: "edge" };

// Model-niveauer hos Groq (første valg). Alle udbydere og deres modeller står i _providers.js.
export const TIERS = PROVIDERS.groq.tiers;
const KNOWN = new Set(Object.values(TIERS).flat());
export { retryAfterSeconds };

/** Groq-kandidater for et niveau (ældre grænseflade – bruges af tests og ældre app-versioner). Ren funktion. */
export function pickCandidates({ tier, model, images }) {
  if (images) return TIERS.vision;                       // billeder kræver altid en vision-model
  if (model && KNOWN.has(model)) return [model, ...TIERS.reasoning.filter((m) => m !== model)];
  return TIERS[tier] && tier !== "vision" ? TIERS[tier] : TIERS.reasoning;
}
export function _resetCooldown() { resetHealth(); }
/** Sortér Groq-modeller, så modeller i "køle-pause" kommer sidst. Ren funktion. */
export function orderByCooldown(models, now = Date.now()) {
  return orderByHealth(models.map((model) => ({ provider: "groq", model })), now).map((c) => c.model);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const CONNECT_TIMEOUT_MS = 20_000;                       // en udbyder, der ikke svarer, må ikke holde chatten fast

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

// ---------------- Passe til minutloftet ----------------
// Groqs gratis niveau tillader kun ca. 8.000 tokens pr. minut pr. model – og ÉN forespørgsel tæller sit input PLUS
// max_tokens. En lang systemprompt + historik + max_tokens 4096 kunne derfor blive afvist (413) hos ALLE modeller,
// så chatten bare sagde "AI-udbyderen svarede med en fejl". Nu gør vi forespørgslen mindre, så den passer.
export const TPM = { groq: 8000 };
// Billeder: Groq regner hvert billede som 2.048 tokens, og qwen3.8 har et loft på 7.000 INPUT-tokens pr. minut.
// Appen ser ofte på billedet to gange (hvad er det? → svar), så hvert kald holdes på højst 4.000 – ellers afvises nr. to.
export const IMAGE_TOKENS = 2048;
export const VISION_INPUT = { groq: 4000 };
export const countImages = (messages = []) => messages.reduce((n, m) => n + (Array.isArray(m.content) ? m.content.filter((p) => p.type === "image_url").length : 0), 0);
/** Groft skøn over tokens i beskederne (dansk tekst ≈ 3,2 tegn pr. token; billeder tæller ikke her). Ren funktion. */
export function estTokens(messages = []) {
  let chars = 0;
  for (const m of messages) chars += typeof m.content === "string" ? m.content.length : (m.content || []).reduce((n, p) => n + (p.text ? p.text.length : 0), 0);
  return Math.ceil(chars / 3.2) + messages.length * 6;
}
/** Skærer det ældste i samtalen væk (aldrig systemprompten eller den nyeste besked), til der er sparet `cut` tokens. Ren funktion. */
export function trimMessages(messages, cut) {
  const out = messages.map((m) => ({ ...m }));
  let saved = 0;
  // 1) dropper ældre beskeder mellem systemprompten og den nyeste besked
  while (saved < cut && out.length > 2) {
    const i = out[0].role === "system" ? 1 : 0;
    if (i >= out.length - 1) break;
    saved += estTokens([out[i]]); out.splice(i, 1);
  }
  // 2) stadig for stor: forkort systemprompten (det sidste af den er mindst vigtigt – værktøjslister o.l.)
  if (saved < cut && out[0]?.role === "system" && typeof out[0].content === "string") {
    // Midten skæres ud: rollen står først, og reglerne for netop denne opgave (fx billedhjælp) står sidst
    const sys = out[0].content, keep = Math.max(1500, sys.length - Math.ceil((cut - saved) * 3.2) - 200);
    if (keep < sys.length) { saved += Math.ceil((sys.length - keep) / 3.2); const head = Math.round(keep * 0.45); out[0].content = sys.slice(0, head) + "\n…\n" + sys.slice(sys.length - (keep - head)); }
  }
  return { messages: out, saved };
}
/** Gør en forespørgsel så lille, at den passer under et loft (input + max_tokens). Ren funktion. */
export function fitPayload(payload, limit, { inputOnly = false, requested } = {}) {
  const margin = 250;
  const input = estTokens(payload.messages);
  const need = (requested ?? (input + (inputOnly ? 0 : payload.max_tokens))) - limit + margin;
  if (need <= 0) return payload;
  let { max_tokens } = payload, messages = payload.messages, rest = need;
  if (!inputOnly) { const room = Math.max(0, max_tokens - 900); const take = Math.min(room, rest); max_tokens -= take; rest -= take; }
  if (rest > 0) messages = trimMessages(messages, rest).messages;
  return { ...payload, messages, max_tokens };
}
/** "Limit 8000, Requested 8361" + om det er et input-loft (ITPM). Ren funktion. */
export function parseTooLarge(text = "") {
  const m = String(text).match(/Limit\s*(\d+),\s*Requested\s*(\d+)/i);
  return m ? { limit: +m[1], requested: +m[2], inputOnly: /ITPM|input tokens/i.test(text) } : null;
}

/**
 * Åbner et svar hos den første kandidat, der kan. Husker lofter (cooldown) og fejl (afbryder) undervejs.
 * Returnerer et objekt med next(): Promise<{res, cand} | null> – kaldes igen, hvis et svar dør, før der er kommet tekst.
 */
export function opener(list, payload, env = process.env, fetchFn = (...a) => fetch(...a)) {
  const st = { lastErr: "", lastStatus: 502, minWait: Infinity, allLimited: true, tried: 0, i: 0, dead: new Set() };
  const order = orderByHealth(list);
  const call = async (c, pl) => {
    const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), CONNECT_TIMEOUT_MS);
    try {
      return await fetchFn(providerUrl(c.provider, env), { method: "POST", signal: ctrl.signal,
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${env[PROVIDERS[c.provider].keyEnv]}` },
        body: JSON.stringify(groqPayload(c.model, pl)) });
    } finally { clearTimeout(t); }
  };
  /** true = svar åbnet · null = prøv næste model · "skip" = prøv næste udbyder */
  const attempt = async (c) => {
    // Passer forespørgslen til udbyderens minutloft FØR vi sender (sparer en afvisning)
    let pl = payload;
    const imgs = VISION_INPUT[c.provider] ? countImages(payload.messages) : 0;
    if (imgs) {
      const text = Math.max(900, VISION_INPUT[c.provider] - imgs * IMAGE_TOKENS);
      pl = fitPayload(payload, text, { inputOnly: true });
      pl = { ...pl, max_tokens: Math.min(pl.max_tokens, Math.max(900, (TPM[c.provider] || 8000) - text - imgs * IMAGE_TOKENS - 250)) };
    } else if (TPM[c.provider]) pl = fitPayload(payload, TPM[c.provider]);
    for (let shrink = 0; ; shrink++) {
      const r = await attemptOnce(c, pl);
      if (r?.tooLarge && shrink < 2) { pl = fitPayload(pl, r.tooLarge.limit, r.tooLarge); continue; }   // gør den mindre og prøv igen
      return r?.tooLarge ? null : r;
    }
  };
  const attemptOnce = async (c, pl) => {
    st.tried++;
    let res;
    try { res = await call(c, pl); } catch (e) {
      st.allLimited = false; st.lastErr = "Kunne ikke nå AI-udbyderen"; noteFailure(c.provider);
      console.warn(`[gateway] ${c.provider}:${c.model} netværk/timeout: ${String(e?.name || e).slice(0, 80)}`);   // aldrig nøgler i loggen
      return "skip";
    }
    if (res.ok && res.body) { noteQuota(c.provider, c.model, res.headers); return res; }
    st.lastErr = await res.text().catch(() => ""); st.lastStatus = res.status;
    console.warn(`[gateway] ${c.provider}:${c.model} ${res.status}: ${st.lastErr.replace(/\s+/g, " ").slice(0, 240)}`);
    if (res.status === 413 || /request too large/i.test(st.lastErr)) {                 // for stor til modellens minutloft
      st.allLimited = false; st.tooLarge = true;
      const tl = parseTooLarge(st.lastErr);
      return tl ? { tooLarge: tl } : null;
    }
    if (res.status === 429 || /rate_limit|tokens per minute/i.test(st.lastErr)) {
      const w = retryAfterSeconds(st.lastErr, res.headers.get("retry-after"));
      coolDown(c, w); st.minWait = Math.min(st.minWait, w);
      return null;                                   // loft nået → næste model (hver model har sin egen kvote)
    }
    st.allLimited = false;
    if (res.status === 401 || res.status === 403) { noteFailure(c.provider); return "skip"; }   // nøglen virker ikke hos DENNE udbyder
    if (res.status >= 500) { noteFailure(c.provider); return null; }
    if (!RETRYABLE.test(st.lastErr)) return "skip";                   // fejl, en anden model hos samme udbyder ikke løser
    return null;
  };
  return {
    st, order,
    async next() {
      while (st.i < order.length) {
        const c = order[st.i++];
        if (st.dead.has(c.provider)) continue;
        const r = await attempt(c);
        if (r === "skip") { st.dead.add(c.provider); continue; }
        if (r) return { res: r, cand: c };
      }
      return null;
    },
    /** Alle havde travlt: vent kort (højst 8 sek.) og prøv den, der bliver ledig først. */
    async afterWait() {
      if (!(st.allLimited && st.minWait <= 8)) return null;
      await sleep(Math.ceil(st.minWait * 1000) + 250);
      const c = orderByHealth(list.filter((x) => !st.dead.has(x.provider)))[0];
      if (!c) return null;
      const r = await attempt(c);
      return r && r !== "skip" ? { res: r, cand: c } : null;
    },
  };
}

export default async function handler(req) {
  const g = gate(req);
  if (g.res) return g.res;
  const { cors } = g;

  const rl = await limit("chat:" + clientIp(req), [{ n: 30, ms: 60_000 }, { n: 600, ms: 86_400_000 }]);
  if (!rl.ok) return rateLimited(rl.retryAfter, cors);

  const len = Number(req.headers.get("content-length") || 0);
  if (len > LIMITS.maxBodyBytes) return json({ error: "Forespørgslen er for stor" }, 413, cors);

  let body;
  try { body = await req.json(); } catch { return json({ error: "Ugyldig JSON" }, 400, cors); }
  if (!body || typeof body !== "object") return json({ error: "Ugyldig forespørgsel" }, 400, cors);

  const v = validateMessages(body.messages);
  if (v.error) return json({ error: v.error }, 400, cors);

  // Alle kandidater har været gennem pris-firewallen og egenskabs-tjekket (billeder/JSON) i _providers.js.
  const list = candidates({ tier: body.tier, model: body.model, images: v.images > 0, json: body.json === true }, process.env);
  if (!list.length) return json({ error: "Serveren mangler API-nøgle (GROQ_KEY) eller en anden gratis AI-udbyder", code: "nokey" }, 500, cors);
  const temperature = clamp(body.temperature, 0, 1.5, 0.4);
  const max_tokens = Math.round(clamp(body.max_tokens, 1, LIMITS.maxTokens, 1500));
  const effort = typeof body.effort === "string" ? body.effort : undefined;

  const op = opener(list, { messages: v.messages, temperature, max_tokens, json: body.json === true, effort });
  let cur = await op.next();
  if (!cur) cur = await op.afterWait();
  const { st } = op;
  if (!cur) {
    if (st.allLimited && st.minWait < Infinity) {
      const sec = Math.ceil(st.minWait);
      return json({ error: `Alle gratis AI-modeller er travle lige nu – prøv igen om ${sec} sekunder.`, code: "busy", retryAfter: sec }, 429, { ...cors, "Retry-After": String(sec) });
    }
    const busy = st.lastStatus === 413 || st.tooLarge;
    return json({ error: busy ? "Beskeden er for lang til AI'en lige nu – prøv en kortere besked eller en ny samtale" : "AI-udbyderen svarede med en fejl", code: busy ? "busy" : "upstream", status: st.lastStatus, detail: st.lastErr.slice(0, 300) }, busy ? 429 : 502, cors);
  }
  const first = label(cur.cand);

  // Udbyderen streamer OpenAI-SSE → simple hændelser til appen:
  //   {text}  svartekst · {think} modellens tankegang (vises foldet) · {done:{finish,model,switched}} · {error}
  // Tankerne sender også liv til appen, så dens vagthund ikke afbryder, mens modellen tænker.
  // Dør et svar, FØR der er kommet tekst, skifter vi stille til næste model. Er der allerede sendt tekst, får appen
  // en fejl (ellers ville teksten blive dobbelt) – og svaret markeres aldrig som færdigt.
  const stream = new ReadableStream({
    async start(controller) {
      const dec = new TextDecoder(); const enc = new TextEncoder();
      const send = (o) => controller.enqueue(enc.encode("data: " + JSON.stringify(o) + "\n\n"));
      let sent = 0, switched = 0;
      /** Læser ét svar til ende. → {ok, finish} eller {ok:false, error} */
      const pump = async (up) => {
        const reader = up.body.getReader(); let buf = "", finish = "", err = "";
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
              let j; try { j = JSON.parse(d); } catch { continue; }                 // ugyldig bid → spring over
              if (j.error) { err = String(j.error.message || j.error).slice(0, 300); continue; }
              const c = j.choices?.[0]; if (!c) continue;
              const r = c.delta?.reasoning || c.delta?.reasoning_content; if (r) send({ think: r });
              const t = c.delta?.content || ""; if (t) { sent += t.length; send({ text: t }); }
              if (c.finish_reason) finish = c.finish_reason;
            }
          }
        } catch { return { ok: false, error: "Forbindelsen til AI-udbyderen blev afbrudt" }; }
        if (err && !finish) return { ok: false, error: err };
        if (!sent && !finish) return { ok: false, error: "AI-udbyderen sendte et tomt svar" };   // afbrudt uden afslutning
        return { ok: true, finish: finish || "stop" };
      };
      try {
        while (true) {
          const r = await pump(cur.res);
          if (r.ok) { noteSuccess(cur.cand.provider); send({ done: { finish: r.finish, model: label(cur.cand), ...(switched ? { switched } : {}) } }); break; }
          noteFailure(cur.cand.provider);
          const nxt = sent ? null : await op.next();        // kun skift, hvis appen endnu ikke har fået tekst
          if (!nxt) { send({ error: r.error }); break; }
          cur = nxt; switched++;
        }
      } catch { send({ error: "Forbindelsen til AI-udbyderen blev afbrudt" }); }
      finally { controller.enqueue(enc.encode("data: [DONE]\n\n")); controller.close(); }
    },
  });
  return new Response(stream, { status: 200, headers: { ...cors, "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-cache, no-transform", "X-Jarvis-Model": first, "Access-Control-Expose-Headers": "X-Jarvis-Model" } });
}
