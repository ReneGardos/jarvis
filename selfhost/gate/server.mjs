// Jarvis AI-server – adgangsvagt foran Ollama.
// Kun den, der har nøglen, kan bruge modellen. Kun Jarvis' egne adresser må kalde fra en browser.
// Ingen afhængigheder: kører på ren Node 18+ (Docker-billedet node:22-alpine).
//
//   GET  /health                 → {"ok":true}            (ingen nøgle – til overvågning; afslører intet)
//   GET  /v1/info                → modeller og version    (nøgle)
//   GET  /v1/models              → Ollamas modelliste     (nøgle)
//   POST /v1/chat/completions    → OpenAI-format, stream  (nøgle)
//   GET  /v1/voice/info          → kører stemmen? + stemmer (nøgle)          ┐ VoiceStudio (naturlig stemme og
//   POST /v1/voice/speech        → tekst → MP3              (nøgle)          │ stemmekloning), når serveren er
//   POST /v1/voice/clone         → lydklip → ny stemme      (nøgle)          ┘ startet med --voice
import http from "node:http";
import { timingSafeEqual, createHash } from "node:crypto";

export const VERSION = "1.1.0";
const DEFAULT_ORIGINS = ["https://renegardos.github.io", "capacitor://localhost", "ionic://localhost", "http://localhost", "https://localhost"];

export function config(env = process.env) {
  return {
    key: String(env.JARVIS_AI_KEY || ""),
    ollama: String(env.OLLAMA_URL || "http://ollama:11434").replace(/\/+$/, ""),
    port: Number(env.PORT || 8080),
    host: env.HOST || "0.0.0.0",
    origins: (env.ALLOWED_ORIGINS ? env.ALLOWED_ORIGINS.split(",") : DEFAULT_ORIGINS).map((s) => s.trim()).filter(Boolean),
    model: env.JARVIS_MODEL || "",
    vision: env.JARVIS_VISION_MODEL || "",
    maxBody: Number(env.MAX_BODY_MB || 25) * 1024 * 1024,
    voice: String(env.VOICE_URL || "").replace(/\/+$/, ""),      // fx http://voice:3900 (tom = ingen stemme)
    voiceKey: String(env.VOICE_KEY || env.JARVIS_AI_KEY || ""),
    perMinute: Number(env.RATE_PER_MIN || 120),
  };
}

/** Nøglen sammenlignes i konstant tid (hash først, så længden ikke afsløres). */
export function keyOk(header, key) {
  if (!key || key.length < 24) return false;                  // ingen eller for svag nøgle = alt lukket
  const m = /^Bearer\s+(.+)$/i.exec(String(header || "").trim());
  if (!m) return false;
  const a = createHash("sha256").update(m[1].trim()).digest(), b = createHash("sha256").update(key).digest();
  return timingSafeEqual(a, b);
}

/** Tillad browserkald fra Jarvis' adresser (localhost med vilkårlig port). */
export function originAllowed(origin, list) {
  if (!origin) return false;
  return list.some((o) => o === origin || ((o === "http://localhost" || o === "https://localhost") && origin.startsWith(o + ":")));
}

/** Har beskederne billeder? */
export const hasImages = (messages) => Array.isArray(messages) && messages.some((m) => Array.isArray(m?.content) && m.content.some((p) => p?.type === "image_url"));

/**
 * Gør forespørgslen klar til Ollama: vælg model ("auto"/tom → standard; billeder → billedmodel), og fjern felter
 * Ollama ikke kender. Ren funktion.
 */
export function prepare(body, cfg) {
  const b = { ...body };
  const images = hasImages(b.messages);
  if (images && cfg.vision) b.model = cfg.vision;
  else if (!b.model || b.model === "auto" || b.model === "default") b.model = cfg.model;
  if (!b.model) return { error: "Serveren har ingen standardmodel (JARVIS_MODEL)" };
  delete b.reasoning_effort; delete b.tier; delete b.effort;
  if (b.max_tokens != null) b.max_tokens = Math.max(1, Math.min(16384, Math.round(Number(b.max_tokens) || 1500)));
  return { body: b, images };
}

/**
 * Stemme: kun de felter VoiceStudio skal bruge, og dansk som standard. Lange tekster afvises (appen sender én
 * sætning ad gangen, så første lyd kommer hurtigt). Ren funktion.
 */
export function voiceRequest(body) {
  const input = String(body?.input ?? body?.text ?? "").replace(/\s+/g, " ").trim();
  if (!input) return { error: "Ingen tekst" };
  if (input.length > 1500) return { error: "Teksten er for lang (højst 1500 tegn ad gangen)" };
  const voice = String(body?.voice || "default").slice(0, 80);
  const speed = Math.max(0.7, Math.min(1.3, Number(body?.speed) || 1));
  const lang = /^[a-z]{2}(-[A-Z]{2})?$/.test(String(body?.language || "")) ? body.language : "da";
  return { body: { model: String(body?.model || "omnivoice").slice(0, 40), input, voice, speed, language: lang, response_format: "mp3" } };
}

// Enkel hastighedsgrænse pr. IP (beskytter mod at en lækket nøgle bruges til at overbelaste maskinen)
const hits = new Map();
export function rateOk(ip, perMinute, now = Date.now()) {
  const w = hits.get(ip) || []; const recent = w.filter((t) => now - t < 60_000);
  if (recent.length >= perMinute) { hits.set(ip, recent); return false; }
  recent.push(now); hits.set(ip, recent);
  if (hits.size > 5000) hits.clear();
  return true;
}

function send(res, status, obj, headers = {}) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...headers });
  res.end(JSON.stringify(obj));
}

async function readRaw(req, max) {
  const chunks = []; let n = 0;
  for await (const c of req) { n += c.length; if (n > max) throw Object.assign(new Error("for stor"), { status: 413 }); chunks.push(c); }
  return Buffer.concat(chunks);
}
async function readBody(req, max) { return (await readRaw(req, max)).toString("utf8"); }

export function createServer(cfg = config(), fetchFn = fetch) {
  return http.createServer(async (req, res) => {
    const origin = req.headers.origin;
    const cors = originAllowed(origin, cfg.origins) ? {
      "Access-Control-Allow-Origin": origin, "Vary": "Origin",
      "Access-Control-Allow-Headers": "Authorization, Content-Type", "Access-Control-Allow-Methods": "GET, POST, OPTIONS", "Access-Control-Max-Age": "86400",
    } : {};
    const url = new URL(req.url, "http://x");
    try {
      if (req.method === "OPTIONS") { res.writeHead(cors["Access-Control-Allow-Origin"] ? 204 : 403, cors); return res.end(); }
      if (origin && !cors["Access-Control-Allow-Origin"]) return send(res, 403, { error: "Adressen må ikke bruge serveren" });
      if (url.pathname === "/health") return send(res, 200, { ok: true }, cors);
      const ip = String(req.headers["cf-connecting-ip"] || req.headers["x-forwarded-for"] || req.socket.remoteAddress || "").split(",")[0].trim();
      if (!keyOk(req.headers.authorization, cfg.key)) return send(res, 401, { error: "Forkert eller manglende nøgle" }, cors);
      if (!rateOk(ip, cfg.perMinute)) return send(res, 429, { error: "For mange forespørgsler – vent et øjeblik" }, { ...cors, "Retry-After": "20" });

      if (req.method === "GET" && url.pathname === "/v1/models") {
        const r = await fetchFn(cfg.ollama + "/v1/models");
        return send(res, r.status, await r.json().catch(() => ({ data: [] })), cors);
      }
      if (req.method === "GET" && url.pathname === "/v1/info") {
        let models = [];
        try { const r = await fetchFn(cfg.ollama + "/api/tags"); models = ((await r.json()).models || []).map((m) => ({ name: m.name, size: m.size })); } catch {}
        return send(res, 200, { version: VERSION, model: cfg.model, vision: cfg.vision || null, models, ollama: models.length > 0 }, cors);
      }
      if (req.method === "POST" && url.pathname === "/v1/chat/completions") {
        let body; try { body = JSON.parse(await readBody(req, cfg.maxBody)); } catch (e) { return send(res, e.status || 400, { error: e.status ? "Forespørgslen er for stor" : "Ugyldig JSON" }, cors); }
        if (!body || !Array.isArray(body.messages) || !body.messages.length) return send(res, 400, { error: "messages mangler" }, cors);
        const p = prepare(body, cfg);
        if (p.error) return send(res, 500, { error: p.error }, cors);
        if (p.images && !cfg.vision) return send(res, 422, { error: "Serveren har ingen billedmodel", code: "no_vision" }, cors);
        const ctrl = new AbortController();
        res.on("close", () => { if (!res.writableFinished) ctrl.abort(); });   // brugeren trykkede stop → stop modellen
        let up;
        try {
          up = await fetchFn(cfg.ollama + "/v1/chat/completions", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(p.body), signal: ctrl.signal });
        } catch { return send(res, 502, { error: "Modellen svarer ikke – kører Ollama?" }, cors); }
        res.writeHead(up.status, { "Content-Type": up.headers.get("content-type") || "application/json", "Cache-Control": "no-store", "X-Accel-Buffering": "no", "X-Jarvis-Model": p.body.model, ...cors,
          ...(cors["Access-Control-Allow-Origin"] ? { "Access-Control-Expose-Headers": "X-Jarvis-Model" } : {}) });
        if (!up.body) return res.end();
        try { for await (const chunk of up.body) res.write(chunk); } catch {}
        return res.end();
      }
      if (url.pathname.startsWith("/v1/voice/")) {
        if (!cfg.voice) return send(res, 503, { error: "Stemmen er ikke slået til på serveren (installér med --voice)", code: "no_voice" }, cors);
        const vh = { Authorization: `Bearer ${cfg.voiceKey}` };
        if (req.method === "GET" && url.pathname === "/v1/voice/info") {
          try {
            const r = await fetchFn(cfg.voice + "/v1/audio/voices", { headers: vh });
            const j = await r.json().catch(() => ({}));
            const list = (Array.isArray(j) ? j : j.voices || j.data || []).map((v) => ({ id: v.voice_id || v.id, name: v.name || "" })).filter((v) => v.id);
            return send(res, 200, { ok: r.ok, voices: list }, cors);
          } catch { return send(res, 200, { ok: false, voices: [], error: "Stemmen starter stadig op (første gang hentes ca. 2,4 GB)" }, cors); }
        }
        if (req.method === "POST" && url.pathname === "/v1/voice/speech") {
          let body; try { body = JSON.parse(await readBody(req, 64 * 1024)); } catch { return send(res, 400, { error: "Ugyldig JSON" }, cors); }
          const v = voiceRequest(body);
          if (v.error) return send(res, 400, { error: v.error }, cors);
          const ctrl = new AbortController();
          res.on("close", () => { if (!res.writableFinished) ctrl.abort(); });
          let up;
          try { up = await fetchFn(cfg.voice + "/v1/audio/speech", { method: "POST", headers: { ...vh, "Content-Type": "application/json" }, body: JSON.stringify(v.body), signal: ctrl.signal }); }
          catch { return send(res, 502, { error: "Stemmen svarer ikke" }, cors); }
          if (!up.ok) { const t = await up.text().catch(() => ""); return send(res, 502, { error: "Stemmen svarede med en fejl", status: up.status, detail: t.slice(0, 300) }, cors); }
          res.writeHead(200, { "Content-Type": up.headers.get("content-type") || "audio/mpeg", "Cache-Control": "no-store", "X-Accel-Buffering": "no", ...cors });
          if (!up.body) return res.end();
          try { for await (const chunk of up.body) res.write(chunk); } catch {}
          return res.end();
        }
        if (req.method === "POST" && url.pathname === "/v1/voice/clone") {
          const ct = String(req.headers["content-type"] || "");
          if (!/^multipart\/form-data;\s*boundary=/i.test(ct)) return send(res, 400, { error: "Send lydklippet som multipart/form-data" }, cors);
          let raw; try { raw = await readRaw(req, 12 * 1024 * 1024); } catch (e) { return send(res, e.status || 400, { error: "Lydklippet er for stort (højst 12 MB)" }, cors); }
          try {
            const r = await fetchFn(cfg.voice + "/v1/voices/add", { method: "POST", headers: { ...vh, "Content-Type": ct }, body: raw });
            const j = await r.json().catch(() => ({}));
            if (!r.ok) return send(res, 502, { error: "Stemmen kunne ikke laves", status: r.status, detail: JSON.stringify(j).slice(0, 300) }, cors);
            return send(res, 200, { voice_id: j.voice_id }, cors);
          } catch { return send(res, 502, { error: "Stemmen svarer ikke" }, cors); }
        }
      }
      return send(res, 404, { error: "Ukendt adresse" }, cors);
    } catch (e) {
      if (!res.headersSent) send(res, 500, { error: "Intern fejl" }, cors); else res.end();
    }
  });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const cfg = config();
  if (!cfg.key || cfg.key.length < 24) { console.error("JARVIS_AI_KEY mangler eller er for kort (mindst 24 tegn). Kør install.sh."); process.exit(1); }
  createServer(cfg).listen(cfg.port, cfg.host, () => console.log(`Jarvis AI-server ${VERSION} lytter på ${cfg.host}:${cfg.port} → ${cfg.ollama} (model ${cfg.model || "?"}${cfg.vision ? ", billeder " + cfg.vision : ""})`));
}
