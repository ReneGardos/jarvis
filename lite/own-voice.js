// Egen stemme: naturlig tale og kloning af din egen stemme via VoiceStudio på din egen AI-server (selfhost/ --voice).
// Bruger samme adresse og nøgle som "Egen AI-server" (own-ai.js) – intet andet skal sættes op.
// Kaldes direkte fra appen til din server (ikke gennem Vercel), så der er ingen tidsgrænse og ingen ekstra nøgler.
import { ownAiConfig } from "./own-ai.js";

const LS = "jarvis_own_voice";       // { id, name, at } – den klonede stemme (kun id'et; lyden ligger på din server)

/** Den gemte klon (eller null). */
export function ownVoiceProfile(store = globalThis.localStorage) {
  try { const v = JSON.parse(store?.getItem(LS) || "null"); return v && v.id ? v : null; } catch { return null; }
}
export function saveOwnVoiceProfile(v, store = globalThis.localStorage) {
  if (!v) return store?.removeItem(LS);
  store?.setItem(LS, JSON.stringify({ id: String(v.id), name: String(v.name || "Min stemme"), at: v.at || Date.now() }));
}

/** Tekst at læse højt, når stemmen klones: tydeligt dansk med mange forskellige lyde (ca. 20 sekunder). */
export const CLONE_TEXT = "Hej, det er mig. I dag har jeg travlt: Først skal jeg ud til en kunde i Odense klokken halv ni, " +
  "og bagefter skal fakturaen sendes. Kan du minde mig om det i eftermiddag? Tak, det er rart, når tingene bare kører. " +
  "Rødgrød med fløde, syv sølvskeer og en kop kaffe – så er dagen godt i gang.";

let downUntil = 0, lastError = "";
export const ownVoiceStatus = (now = Date.now()) => ({ down: downUntil > now, lastError });
export function _resetOwnVoice() { downUntil = 0; lastError = ""; }
const mark = (err, ms) => { downUntil = Date.now() + ms; lastError = String(err?.message || err || ""); };

/** Kan egen stemme bruges lige nu? (egen AI-server sat op og ikke markeret nede) */
export function ownVoiceReady(cfg = ownAiConfig(), now = Date.now()) { return !!(cfg?.url && cfg?.key) && downUntil <= now; }

/** Byg forespørgslen til /v1/voice/speech. Ren funktion. */
export function speechBody(text, { voice = "", speed = 1, lang = "da" } = {}) {
  return { input: String(text || "").replace(/\s+/g, " ").trim().slice(0, 1500), voice: voice || "default", speed, language: lang === "en" ? "en" : "da" };
}

/** Tekst → MP3-blob fra din server. null ved fejl (så bruges reservestemmen). */
export async function ownSpeech(text, { voice = ownVoiceProfile()?.id || "", speed = 1, lang = "da", cfg = ownAiConfig(), fetchFn = fetch, timeoutMs = 60_000 } = {}) {
  if (!ownVoiceReady(cfg)) return null;
  const ctrl = new AbortController(), t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const r = await fetchFn(cfg.url + "/v1/voice/speech", { method: "POST", signal: ctrl.signal,
      headers: { Authorization: `Bearer ${cfg.key}`, "Content-Type": "application/json" }, body: JSON.stringify(speechBody(text, { voice, speed, lang })) });
    if (!r.ok) {
      const j = await r.json().catch(() => ({}));
      mark(j.code === "no_voice" ? "stemmen er ikke slået til på din server" : j.error || "HTTP " + r.status, j.code === "no_voice" ? 30 * 60_000 : 2 * 60_000);
      return null;
    }
    const b = await r.blob();
    return b.size > 200 ? b : (mark("tom lyd", 60_000), null);
  } catch (e) {
    mark(e.name === "AbortError" ? "serveren var for længe om at svare" : "kunne ikke nå din server", 2 * 60_000);
    return null;
  } finally { clearTimeout(t); }
}

/** Hvilke stemmer har serveren? { ok, voices } eller { ok:false, error }. */
export async function ownVoiceInfo({ cfg = ownAiConfig(), fetchFn = fetch } = {}) {
  if (!cfg?.url) return { ok: false, error: "Ingen egen AI-server" };
  try {
    const r = await fetchFn(cfg.url + "/v1/voice/info", { headers: { Authorization: `Bearer ${cfg.key}` } });
    const j = await r.json().catch(() => ({}));
    return r.ok ? { ok: !!j.ok, voices: j.voices || [], error: j.error || "" } : { ok: false, error: j.code === "no_voice" ? "no_voice" : j.error || "HTTP " + r.status };
  } catch { return { ok: false, error: "Kunne ikke nå din server" }; }
}

/** Send et lydklip og få en ny stemme. Returnerer { id } eller kaster en forståelig fejl. */
export async function cloneOwnVoice(blob, { name = "Min stemme", cfg = ownAiConfig(), fetchFn = fetch } = {}) {
  if (!cfg?.url) throw new Error("Sæt først din egen AI-server op (Indstillinger → Egen AI-server)");
  if (!blob || blob.size < 20_000) throw new Error("Optagelsen er for kort – læs hele teksten op");
  const fd = new FormData();
  fd.append("name", name);
  fd.append("labels", JSON.stringify({ language: "da" }));
  fd.append("files", blob, "stemme." + (/wav/.test(blob.type) ? "wav" : /mp4|m4a/.test(blob.type) ? "m4a" : "webm"));
  const r = await fetchFn(cfg.url + "/v1/voice/clone", { method: "POST", headers: { Authorization: `Bearer ${cfg.key}` }, body: fd });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.voice_id) throw new Error(j.code === "no_voice" ? "Stemmen er ikke slået til på din server" : j.error || "Serveren kunne ikke lave stemmen");
  const v = { id: j.voice_id, name, at: Date.now() };
  saveOwnVoiceProfile(v);
  _resetOwnVoice();
  return v;
}
