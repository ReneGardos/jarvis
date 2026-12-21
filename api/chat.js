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

// ---------------- Slankning: samtalen skal kunne være i gratis-kvoten ----------------
// Groqs gratisniveau afviser hele forespørgslen (413), når den er større end modellens minutkvote (7.000–8.000 tokens).
// Systemprompt + historik + boligkort o.l. kan let blive 9.000 tokens. Så forkorter vi samtalen og prøver igen.
// ~3 tegn pr. token på dansk (forsigtigt skøn) → 15.000 tegn ≈ 5.000 tokens + plads til svaret.
export const COMPACT_BUDGET_CHARS = 15_000;
const textOf = (m) => (typeof m.content === "string" ? m.content
  : Array.isArray(m.content) ? m.content.map((p) => (p && p.type === "text" ? String(p.text || "") : "")).join("") : "");
const sizeOf = (list) => list.reduce((n, m) => n + textOf(m).length, 0);
const cut = (s, max) => {
  if (s.length <= max) return s;
  const head = Math.max(0, Math.floor(max * 0.7)), tail = Math.max(0, max - head - 20);
  return s.slice(0, head) + "\n…(forkortet)…\n" + (tail ? s.slice(-tail) : "");
};
const withText = (m, max) => {
  if (typeof m.content === "string") return { ...m, content: cut(m.content, max) };
  if (!Array.isArray(m.content)) return m;
  return { ...m, content: m.content.map((p) => (p && p.type === "text" ? { ...p, text: cut(String(p.text || ""), max) } : p)) };
};

/** Forkorter en samtale til højst `budget` tegn. Beholder systemprompten (evt. forkortet) og den sidste besked;
 *  lange ældre beskeder afkortes, de ældste droppes først. Billeder bevares. Ren funktion. */
export function compactMessages(messages, budget = COMPACT_BUDGET_CHARS) {
  if (!Array.isArray(messages) || sizeOf(messages) <= budget) return messages;
  const sys = messages[0]?.role === "system" ? messages[0] : null;
  const last = messages[messages.length - 1];
  let mid = messages.slice(sys ? 1 : 0, -1).map((m) => withText(m, 1200));
  let sysM = sys, lastM = last;
  const total = () => sizeOf([...(sysM ? [sysM] : []), ...mid, lastM]);
  while (mid.length && total() > budget) mid.shift();                       // ældste først
  if (total() > budget) lastM = withText(lastM, Math.max(3000, Math.floor(budget * 0.4)));
  if (sysM && total() > budget) sysM = withText(sysM, Math.max(2000, budget - sizeOf([...mid, lastM])));
  if (total() > budget) lastM = withText(lastM, Math.max(1500, budget - sizeOf(sysM ? [sysM] : [])));
  return [...(sysM ? [sysM] : []), ...mid, lastM];
}

/**
 * Åbner et svar hos den første kandidat, der kan. Husker lofter (cooldown) og fejl (afbryder) undervejs.
 * Returnerer et objekt med next(): Promise<{res, cand} | null> – kaldes igen, hvis et svar dør, før der er kommet tekst.
 */
export function opener(list, payload, env = process.env, fetchFn = (...a) => fetch(...a)) {
  const st = { lastErr: "", lastStatus: 502, minWait: Infinity, allLimited: true, tried: 0, i: 0, dead: new Set(), compacted: false };
  let pl = payload;
  const order = orderByHealth(list);
  const call = async (c) => {
    const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), CONNECT_TIMEOUT_MS);
    try {
      return await fetchFn(providerUrl(c.provider, env), { method: "POST", signal: ctrl.signal,
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${env[PROVIDERS[c.provider].keyEnv]}` },
        body: JSON.stringify(groqPayload(c.model, pl)) });
    } finally { clearTimeout(t); }
  };
  /** true = svar åbnet · null = prøv næste model · "skip" = prøv næste udbyder */
  const attempt = async (c) => {
    st.tried++;
    let res;
    try { res = await call(c); } catch (e) {
      st.allLimited = false; st.lastErr = "Kunne ikke nå AI-udbyderen"; noteFailure(c.provider);
      console.warn(`[gateway] ${c.provider}:${c.model} netværk/timeout: ${String(e?.name || e).slice(0, 80)}`);   // aldrig nøgler i loggen
      return "skip";
    }
    if (res.ok && res.body) { noteQuota(c.provider, c.model, res.headers); return res; }
    st.lastErr = await res.text().catch(() => ""); st.lastStatus = res.status;
    console.warn(`[gateway] ${c.provider}:${c.model} ${res.status}: ${st.lastErr.replace(/\s+/g, " ").slice(0, 240)}`);
    if (res.status === 413) {                        // for stor til modellens minutkvote
      st.allLimited = false;
      if (!st.compacted) {                           // første gang: forkort samtalen og prøv SAMME model igen
        st.compacted = true;
        const before = sizeOf(pl.messages), small = compactMessages(pl.messages);
        if (sizeOf(small) < before) {
          pl = { ...pl, messages: small };
          console.warn(`[gateway] samtalen forkortet ${before} → ${sizeOf(small)} tegn (gratis-kvote)`);
          return "again";
        }
      }
      return null;                                   // ellers → prøv en anden model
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
        if (r === "again") { st.i--; continue; }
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
      let r = await attempt(c);
      if (r === "again") r = await attempt(c);
      return r && r !== "skip" && r !== "again" ? { res: r, cand: c } : null;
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
    const busy = st.lastStatus === 413;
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
