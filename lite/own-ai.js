// Egen AI-server: Jarvis kan bruge din egen sprogmodel (Ollama bag "Jarvis AI-server", se selfhost/) i stedet for
// gratis-AI'en med tokenloft. Adresse og nøgle gemmes KUN på denne enhed (localStorage, synkroniseres ikke).
// Er din server slukket eller langsom, bruges gratis-AI'en automatisk som reserve.

const LS = "jarvis_own_ai";
const MODES = ["first", "backup", "off"];         // først · kun som reserve · fra

/** Læs indstillingen. */
export function ownAiConfig(store = globalThis.localStorage) {
  try { const c = JSON.parse(store?.getItem(LS) || "null"); return c && c.url && c.key ? { mode: "first", ...c } : null; } catch { return null; }
}
export function saveOwnAi(cfg, store = globalThis.localStorage) {
  if (!cfg) { store?.removeItem(LS); downUntil = 0; return null; }
  const c = { url: normalizeUrl(cfg.url), key: String(cfg.key || "").trim(), mode: MODES.includes(cfg.mode) ? cfg.mode : "first",
    model: cfg.model || "", vision: cfg.vision ?? null, checkedAt: cfg.checkedAt || 0 };
  if (!c.url || !c.key) throw new Error("Adresse og nøgle skal begge udfyldes");
  store?.setItem(LS, JSON.stringify(c)); downUntil = 0;
  return c;
}

/** Kun HTTPS (browseren tillader ikke andet fra en HTTPS-side) – undtagen localhost til test. Ren funktion. */
export function normalizeUrl(u) {
  let s = String(u || "").trim().replace(/\/+$/, "").replace(/\/v1(\/chat\/completions)?$/, "");
  if (!s) return "";
  if (!/^https?:\/\//i.test(s)) s = "https://" + s;
  let url; try { url = new URL(s); } catch { return ""; }
  const local = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(url.hostname);
  if (url.protocol !== "https:" && !local) return "";
  return url.origin + url.pathname.replace(/\/+$/, "");
}

/** Forbindelseskoden fra install.sh: "jarvis-ai:" + base64("adresse\nnøgle"). Ren funktion. */
export function parseConnectionCode(code) {
  const s = String(code || "").trim().replace(/\s+/g, "");
  const m = /^jarvis-ai:([A-Za-z0-9+/=]+)$/.exec(s);
  if (!m) return null;
  let txt; try { txt = typeof atob === "function" ? atob(m[1]) : Buffer.from(m[1], "base64").toString("utf8"); } catch { return null; }
  const [url, key] = txt.split("\n").map((x) => (x || "").trim());
  const u = normalizeUrl(url);
  return u && key && key.length >= 24 ? { url: u, key } : null;
}

// Er serveren nede, prøves den ikke igen i et par minutter (så chatten ikke venter hver gang)
let downUntil = 0, lastError = "", lastModel = "";
export function markDown(err, ms = 3 * 60_000, now = Date.now()) { downUntil = now + ms; lastError = String(err?.message || err || ""); }
export function ownStatus(now = Date.now()) { return { down: downUntil > now, downUntil, lastError, lastModel }; }
export function _resetOwn() { downUntil = 0; lastError = ""; lastModel = ""; }

export const hasImages = (messages) => Array.isArray(messages) && messages.some((m) => Array.isArray(m?.content) && m.content.some((p) => p?.type === "image_url"));

/** Skal egen server bruges til dette kald? Returnerer config eller null. Ren funktion (med now). */
export function pickOwn(cfg, { images = false, phase = "first", now = Date.now() } = {}) {
  if (!cfg || cfg.mode === "off" || cfg.mode !== phase) return null;
  if (downUntil > now) return null;
  if (images && cfg.vision === false) return null;
  return cfg;
}

/** Del en tekst med <think>…</think> i tanker og svar (nogle modeller tænker sådan). Ren funktion. */
export function splitThink(raw) {
  let think = "", text = "";
  const re = /<think>([\s\S]*?)(<\/think>|$)/g; let last = 0, m;
  while ((m = re.exec(raw))) { text += raw.slice(last, m.index); think += m[1]; last = m.index + m[0].length; }
  text += raw.slice(last);
  return { think, text: text.replace(/^\s+/, "") };
}

/**
 * Kald egen server med stream (OpenAI-format). Kalder onToken(fuld tekst), onThink(tanker), onMeta({finish, model}).
 * Kaster fejl med .code: "own_down" (kan ikke nås/afviser), "no_vision", "stopped" – og .partial med tekst indtil da.
 */
export async function ownGenerate(cfg, messages, { onToken, onThink, onMeta, temperature = 0.4, max_tokens = 1500, json = false, signal, fetchFn = fetch } = {}) {
  let raw = "", reasoning = "", model = "", finish = "";
  const err = (message, code) => Object.assign(new Error(message), { code, partial: splitThink(raw).text });
  let res;
  try {
    res = await fetchFn(cfg.url + "/v1/chat/completions", {
      method: "POST", signal,
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${cfg.key}` },
      body: JSON.stringify({ model: "auto", messages, temperature, max_tokens, stream: true, ...(json ? { response_format: { type: "json_object" } } : {}) }),
    });
  } catch (e) {
    if (signal?.aborted) throw err("Stoppet", "stopped");
    throw err("Kunne ikke nå din AI-server", "own_down");
  }
  if (!res.ok || !res.body) {
    let e = {}; try { e = await res.json(); } catch {}
    if (e.code === "no_vision") throw err("Din AI-server har ingen billedmodel", "no_vision");
    throw err(res.status === 401 ? "Din AI-server afviste nøglen" : e.error || `Din AI-server svarede ${res.status}`, "own_down");
  }
  model = res.headers.get("x-jarvis-model") || "";
  const reader = res.body.getReader(); const dec = new TextDecoder(); let buf = "";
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
        if (j.error) throw err(String(j.error.message || j.error), "own_down");
        if (j.model && !model) model = j.model;
        const c = j.choices?.[0]; if (!c) continue;
        const r = c.delta?.reasoning ?? c.delta?.reasoning_content;
        if (r) { reasoning += r; onThink?.(reasoning); }
        if (c.delta?.content) {
          raw += c.delta.content;
          const s = splitThink(raw);
          if (s.think) onThink?.(reasoning + s.think);
          onToken?.(s.text);
        }
        if (c.finish_reason) finish = c.finish_reason;
      }
    }
  } catch (e) {
    if (signal?.aborted) throw err("Stoppet", "stopped");
    if (e.code) throw e;
    throw err("Forbindelsen til din AI-server blev afbrudt", "own_down");
  }
  lastModel = model; downUntil = 0;
  const out = splitThink(raw);
  onMeta?.({ finish: finish || "stop", model: "egen:" + (model || "model"), think: reasoning + out.think });
  return out.text.trim();
}

// ---------------- Agenterne på Jarvis-serveren bruger også din egen AI-server ----------------
export const AGENT_SECRET = "own_ai_key", AGENT_LABEL = "Egen AI-server";
/** Modelposten, serveren skal have (OpenAI-kompatibelt gennem adgangsvagten). Ren funktion; null ved ugyldig opsætning. */
export function agentModelBody(cfg) {
  if (!cfg?.url || !/^https:\/\//.test(cfg.url) || String(cfg.key || "").length < 24) return null;
  return { provider: "openai_compatible", model: "auto", label: AGENT_LABEL, tier: "local_large", enabled: true, context_window: 16384,
    cost_in_dkk_per_mtok: 0, cost_out_dkk_per_mtok: 0, base_url: cfg.url.replace(/\/+$/, "") + "/v1", secret_name: AGENT_SECRET, capabilities: ["chat", "tools"] };
}
/** Læg nøglen i serverens krypterede nøglelager og opret/ret modelposten. `api(path, opts)` er appens serverkald. */
export async function linkAgents(cfg, api) {
  const body = agentModelBody(cfg);
  if (!body) return { ok: false, error: "Serveren skal have en https-adresse og en nøgle – forbind og test den først" };
  await api("/api/secrets", { method: "PUT", body: { name: AGENT_SECRET, value: cfg.key } });
  const list = (await api("/api/models"))?.models || [], old = list.find((m) => m.secret_name === AGENT_SECRET);
  if (old) await api(`/api/models/${old.id}`, { method: "PATCH", body: { base_url: body.base_url, enabled: true, label: body.label } });
  else await api("/api/models", { method: "POST", body });
  return { ok: true, updated: !!old };
}
export async function unlinkAgents(api) {
  const old = ((await api("/api/models"))?.models || []).find((m) => m.secret_name === AGENT_SECRET);
  if (old) await api(`/api/models/${old.id}`, { method: "DELETE" });
  try { await api(`/api/secrets/${AGENT_SECRET}`, { method: "DELETE" }); } catch { /* nøglen fandtes ikke */ }
  return { ok: true, removed: !!old };
}

// ---------------- Tæller: hvad har din egen server klaret? ----------------
const LS_STATS = "jarvis_own_ai_stats";
/** Læs tælleren: { svar, tegn_ind, tegn_ud, reddet, siden }. */
export function localStats(store = globalThis.localStorage) {
  let s = {};
  try { s = JSON.parse(store?.getItem(LS_STATS) || "{}") || {}; } catch { s = {}; }
  const svar = +s.svar || 0, ind = +s.tegn_ind || 0, ud = +s.tegn_ud || 0;
  return { svar, tegn_ind: ind, tegn_ud: ud, reddet: +s.reddet || 0, siden: s.siden || "", tokens: Math.round((ind + ud) / 3) };   // ca. 3 tegn pr. token
}
const chars = (messages) => (messages || []).reduce((n, m) => n + (typeof m?.content === "string" ? m.content.length : Array.isArray(m?.content) ? m.content.reduce((k, p) => k + String(p?.text || "").length, 0) : 0), 0);
/** Tæl ét svar fra din egen server. `backup` = gratis-AI'en gav op, og din server reddede svaret. */
export function noteLocal(messages, answer, { backup = false, store = globalThis.localStorage, now = new Date() } = {}) {
  const s = localStats(store);
  const next = { svar: s.svar + 1, tegn_ind: s.tegn_ind + chars(messages), tegn_ud: s.tegn_ud + String(answer || "").length, reddet: s.reddet + (backup ? 1 : 0), siden: s.siden || now.toISOString().slice(0, 10) };
  try { store?.setItem(LS_STATS, JSON.stringify(next)); } catch { /* fuldt lager – tælleren er ikke vigtig */ }
  return next;
}
export function statsLine(s) {
  if (!s?.svar) return "";
  return `0 kr. pr. svar · ${s.svar.toLocaleString("da-DK")} svar på din egen server${s.siden ? ` siden ${s.siden}` : ""} · ca. ${s.tokens.toLocaleString("da-DK")} tokens uden om gratis-loftet${s.reddet ? ` · reddede ${s.reddet} svar, da gratis-AI'en var optaget` : ""}`;
}

/** Test forbindelsen: tjek nøgle, modeller og et lille svar. Returnerer { ok, model, vision, models, ms, error }. */
export async function testOwnAi(cfg, fetchFn = fetch) {
  const t0 = Date.now();
  try {
    const h = await fetchFn(cfg.url + "/health").catch(() => null);
    if (!h || !h.ok) return { ok: false, error: "Adressen svarer ikke. Er maskinen tændt, og kører ./install.sh-serveren?" };
    const r = await fetchFn(cfg.url + "/v1/info", { headers: { Authorization: `Bearer ${cfg.key}` } });
    if (r.status === 401) return { ok: false, error: "Nøglen passer ikke. Indsæt forbindelseskoden igen (./install.sh --show)." };
    if (r.status === 403) return { ok: false, error: "Serveren tillader ikke denne adresse. Tjek ALLOWED_ORIGINS i .env." };
    if (!r.ok) return { ok: false, error: `Serveren svarede ${r.status}` };
    const info = await r.json();
    if (!info.ollama) return { ok: false, error: "Adgangsvagten kører, men kan ikke nå Ollama. Start Ollama og prøv igen." };
    const answer = await ownGenerate(cfg, [{ role: "user", content: "Svar kun med ordet: klar" }], { max_tokens: 400, temperature: 0, fetchFn });
    return { ok: true, model: info.model, vision: !!info.vision, models: (info.models || []).map((m) => m.name), ms: Date.now() - t0, answer: answer.slice(0, 80) };
  } catch (e) {
    return { ok: false, error: e.message || String(e) };
  }
}

// ---------- Sky-server uden Terminal ----------
const LS_PENDING = "jarvis_own_ai_pending";
export const CLOUD_SCRIPT_URL = "https://raw.githubusercontent.com/ReneGardos/jarvis/main/selfhost/cloud.sh";

/** Ny tilfældig nøgle (64 hex-tegn). */
export function newKey(cryptoObj = globalThis.crypto) {
  const b = new Uint8Array(32); cryptoObj.getRandomValues(b);
  return [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
}
/** Nøglen til den server, der er ved at blive oprettet – gemmes, så man kan lukke appen og komme tilbage. */
export function pendingKey(store = globalThis.localStorage, make = newKey) {
  let k = store?.getItem(LS_PENDING);
  if (!/^[0-9a-f]{64}$/.test(k || "")) { k = make(); store?.setItem(LS_PENDING, k); }
  return k;
}
export function clearPending(store = globalThis.localStorage) { store?.removeItem(LS_PENDING); }

/** Teksten til feltet "Cloud config" / "User data", når serveren oprettes. Ren funktion. */
export function cloudInitText(key, { model = "" } = {}) {
  if (!/^[0-9a-f]{64}$/.test(key)) throw new Error("Ugyldig nøgle");
  if (model && !/^[a-z0-9._:-]{2,40}$/i.test(model)) throw new Error("Ugyldigt modelnavn");
  return `#!/bin/bash\nexport JARVIS_AI_KEY=${key}\n${model ? `export JARVIS_MODEL=${model}\n` : ""}curl -fsSL ${CLOUD_SCRIPT_URL} | bash\n`;
}
/** Serverens adresse ud fra dens IP: https://1-2-3-4.sslip.io (gratis navn → rigtigt HTTPS). "" hvis ikke en offentlig IPv4. */
export function sslipUrl(ip) {
  const m = /^\s*(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})\s*$/.exec(String(ip || ""));
  if (!m) return "";
  const p = m.slice(1).map(Number);
  if (p.some((n) => n > 255) || p[0] === 0 || p[0] === 10 || p[0] === 127 || (p[0] === 192 && p[1] === 168) || (p[0] === 172 && p[1] >= 16 && p[1] <= 31) || (p[0] === 169 && p[1] === 254)) return "";
  return `https://${p.join("-")}.sslip.io`;
}
/** Forbindelseskode til en anden enhed (samme format som install.sh). */
export function connectionCode(cfg) {
  const txt = `${cfg.url}\n${cfg.key}`;
  return "jarvis-ai:" + (typeof btoa === "function" ? btoa(txt) : Buffer.from(txt).toString("base64"));
}
