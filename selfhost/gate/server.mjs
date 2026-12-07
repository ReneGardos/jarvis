// Jarvis AI-server – adgangsvagt foran Ollama.
// Kun den, der har nøglen, kan bruge modellen. Kun Jarvis' egne adresser må kalde fra en browser.
// Ingen afhængigheder: kører på ren Node 18+ (Docker-billedet node:22-alpine).
//
//   GET  /health                 → {"ok":true}            (ingen nøgle – til overvågning; afslører intet)
//   GET  /v1/info                → modeller og version    (nøgle)
//   GET  /v1/models              → Ollamas modelliste     (nøgle)
//   POST /v1/chat/completions    → OpenAI-format, stream  (nøgle)
import http from "node:http";
import { timingSafeEqual, createHash } from "node:crypto";

export const VERSION = "1.0.0";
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

async function readBody(req, max) {
  const chunks = []; let n = 0;
  for await (const c of req) { n += c.length; if (n > max) throw Object.assign(new Error("for stor"), { status: 413 }); chunks.push(c); }
  return Buffer.concat(chunks).toString("utf8");
}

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
