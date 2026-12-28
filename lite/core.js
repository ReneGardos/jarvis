// Kerne: lokal lagring (IndexedDB), lokal AI-motor (WebLLM/WebGPU), vidensøgning og agenter.
import * as Pulse from "./pulse.js";
import { trimHistory } from "./budget.js";
import { buildIndex, chunk, search } from "./search.js";
import { SEED, SEED_VERSION } from "./knowledge/br18.js";
import * as Own from "./own-ai.js";
import { personaLines } from "./persona.js";
import { contextLine, EXTRACT_PROMPT, fromExtracted, isExpired, prune } from "./memkind.js";

export const WEBLLM_URL = "https://esm.run/@mlc-ai/web-llm@0.2";
export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
export const $ = (s, el = document) => el.querySelector(s);
export const $$ = (s, el = document) => [...el.querySelectorAll(s)];
export { esc } from "./md.js";

// ---------------- Lagring ----------------
// Preview af en udviklingsgren (udviklingsvinduet): appen kører i en iframe med sin egen kopi af dataene,
// så intet der sker i preview'et rører de rigtige data. Flaget sættes af service workeren.
export const PREVIEW = (() => { try { return typeof self.__JARVIS_PREVIEW__ === "string" ? self.__JARVIS_PREVIEW__ : ""; } catch { return ""; } })();
const DB_NAME = PREVIEW ? "jarvis-lite-preview" : "jarvis-lite";
let dbp;
/** Kopiér alle nøgler fra de rigtige data ind i preview-databasen (kun læsning af originalen). */
function copyFromMain(target) {
  return new Promise((res) => {
    let src;
    try { src = indexedDB.open("jarvis-lite", 1); } catch { return res(); }
    src.onupgradeneeded = () => src.result.createObjectStore("kv");
    src.onerror = () => res();
    src.onsuccess = () => {
      const d = src.result;
      try {
        const st = d.transaction("kv").objectStore("kv"), keys = st.getAllKeys(), vals = st.getAll();
        vals.onsuccess = () => {
          const w = target.transaction("kv", "readwrite").objectStore("kv");
          keys.result.forEach((k, i) => w.put(vals.result[i], k));
          w.transaction.oncomplete = () => { d.close(); res(); };
          w.transaction.onerror = () => { d.close(); res(); };
        };
        vals.onerror = () => { d.close(); res(); };
      } catch { d.close(); res(); }
    };
  });
}
// Reserve-lager i hukommelsen, hvis IndexedDB er utilgængelig (sker fx på iOS i private mode / lige efter installation).
// Så kan appen altid starte og bruges – data gemmes bare ikke på disk i den situation.
const memStore = {};
/** failed = mindst én læsning fra telefonens lager slog fejl i denne kørsel. Så er tomme lister IKKE et tegn på, at brugeren har slettet noget. */
export const storage = { failed: false };
let dbFailed = false;
function db() {
  if (dbFailed || typeof indexedDB === "undefined") return Promise.reject(new Error("IndexedDB utilgængelig"));
  dbp ||= new Promise((res, rej) => {
    let r;
    let fresh = false;
    try { r = indexedDB.open(DB_NAME, 1); } catch (e) { return rej(e); }
    r.onupgradeneeded = () => { fresh = true; r.result.createObjectStore("kv"); };
    r.onsuccess = () => (PREVIEW && fresh ? copyFromMain(r.result).then(() => res(r.result)) : res(r.result));
    r.onerror = () => rej(r.error);
    r.onblocked = () => rej(new Error("IndexedDB blokeret"));
    setTimeout(() => rej(new Error("IndexedDB timeout")), 3000); // iOS kan hænge – giv aldrig opstarten dødvande
  }).catch((e) => { dbFailed = true; dbp = null; throw e; });
  return dbp;
}
async function kvGet(key) {
  try {
    const d = await db();
    return await new Promise((res, rej) => { const t = d.transaction("kv").objectStore("kv").get(key); t.onsuccess = () => res(t.result); t.onerror = () => rej(t.error); });
  } catch { storage.failed = true; return memStore[key]; }
}
async function kvSet(key, val) {
  memStore[key] = val; // altid i hukommelsen
  try {
    const d = await db();
    await new Promise((res, rej) => { const t = d.transaction("kv", "readwrite"); t.objectStore("kv").put(val, key); t.oncomplete = res; t.onerror = () => rej(t.error); });
  } catch { /* disk utilgængelig – data lever videre i hukommelsen */ }
}

/** Store ting pr. enhed (originale projektfiler) – uden for state, så de ikke læses ved start. */
export const lagerHent = (k) => kvGet(k), lagerGem = (k, v) => kvSet(k, v);
export const KEYS = ["settings", "conversations", "memories", "tasks", "knowledge", "feedback", "projects", "patches", "folders", "business", "users", "cadProjects", "runs", "meetings", "activity", "bills", "docs", "cases", "estates", "byggesager", "boligcases", "ansog", "ansogFiles", "lab", "labBib", "labLaert", "biz", "health", "delte", "udsnit"];
export const state = {
  settings: { model: "", codeModel: "", lang: "da", agent: "konstruktor", autoMemory: true, autoLearn: true, voiceName: "", seedVersion: 0, whisper: "Xenova/whisper-base",
    profile: {
      navn: "René Rasmus Nielsen",
      firma: "Success Cleaning ApS (erhvervsrengøring) · baggrund i tømrerfaget/bygningskonstruktør · webudvikler (React/Next.js)",
      om: "Bor i Midtjylland. Far til sønnen Phillip. Idérig, teknisk, selvstændig – vil bygge og kontrollere sine egne løsninger og automatisere mest muligt.\n" +
        "Stack/værktøj: Mac, iPhone, VS Code, GitHub, Vercel; HTML/CSS/SCSS, JavaScript, React, Next.js, SEO, hosting/DNS. Interesse i SaaS, adminsystemer og AI-integrerede løsninger.\n" +
        "Håndværk: erfaring fra tømrerfaget; interesse i byggeri, konstruktioner, materialer, byggetegninger/CAD, BR18 og bygningskonstruktør-arbejde.\n" +
        "Firma: Success Cleaning ApS (erhvervsrengøring, vinduespolering, hovedrengøring, ejendomsservice) – vil automatisere driften. Brandfarver: guld #D4AF37, mørk guld #B8962E, sort #0A0A0A, mørkegrå #1A1A1A, hvid #FFFFFF.\n" +
        "Mål: økonomisk frihed, egne virksomheder, egne AI-systemer, tilbagevendende indtægter, stabil fremtid for familien. Vil føre idéer helt ud i livet.\n" +
        "Træner (ca. 175 cm, senest ~65 kg; mål: muskelopbygning, lav fedtprocent). Spiser ikke fisk, laks, hytteost eller søde kartofler.",
    },
  },
  conversations: [], memories: [], tasks: [], knowledge: [], feedback: [], projects: [], patches: [], folders: [], delte: {}, udsnit: [],
  business: { customers: [], employees: [], jobs: [], invoices: [] },
  users: [],
  cadProjects: [], // CAD "Byg projekt"-resultater (adskilt fra kodeværkstedets hjemmeside-projekter)
  runs: [],        // JARVIS-managerens opgavekørsler (plan, trin, resultat)
  activity: [],    // Lokal aktivitetslog til mønstergenkendelse (synkroniseres ikke)
  docs: [],        // Dokumenter Jarvis har lavet (guides, opskrifter, bøger, tilbud, analyser …) – se docs.js
  ansog: [],      // Jobsøgning: ansøgninger (sendt, klar, kræver dig) – se ansog.js
  ansogFiles: {}, // CV som PDF til ansøgninger (synkroniseres som "ansogfiler", så jobagenten på serveren kan vedhæfte den)
  cases: [],      // Juridiske sager (situation, regler, frister) – se jura.js
  labLaert: [],   // Jarvis Labs: regler, vaner og fejl, Jarvis har lært – se lab-laering.js
  labBib: [],     // Jarvis Labs: ting, Jarvis har undersøgt og kan bygge igen – se lab-bibliotek.js
  health: [],     // Health & Performance: profil, dagbog, planer, træning og mål – se docs/SUNDHED.md. Krypteres på serveren.
  biz: [],        // Forretningsmotoren: projekter, idélister, undersøgelser og analyser – se biz-projekt.js
  lab: [],        // Jarvis Labs: konstruktioner med parametre, versioner og noter – se lab-projekt.js
  byggesager: [], // Byggesager: faser, krav, frister, budget og log – se byggesag.js
  boligcases: [], // Købscases fra Bolig & marked, én pr. adresse – se ejd.js
  estates: [],    // Mine ejendomme: værdi, lån, drift, leje, vedligehold – se estates.js
  bills: [],       // Regninger (mail, e-Boks, indtastet) – betales af dig i bankappen; Jarvis minder dig om dem
  meetings: [],    // Møde-assistent: udskrift, noter, opsummering (lyd gemmes aldrig)
};
const timers = {};
/** Lyttere der får besked når noget gemmes (bruges af synkroniseringen). */
export const saveHooks = new Set();
export function save(key, opts = {}) {
  // opts.local: gem kun på enheden (mellemresultater, mens et svar streames) – sendes ikke til de andre enheder endnu
  if (!opts.fromSync && !opts.local) saveHooks.forEach((fn) => { try { fn(key); } catch {} });
  clearTimeout(timers[key]);
  pendingSaves.add(key);
  timers[key] = setTimeout(() => { pendingSaves.delete(key); kvSet(key, state[key]).catch((e) => toast("Kunne ikke gemme: " + e.message)); }, 250);
  if (key === "knowledge" || key === "memories") invalidateIndex();
}
/** Gem alt, der venter, med det samme – når appen skjules eller lukkes, ellers kan de sidste 250 ms gå tabt. */
const pendingSaves = new Set();
export function flushSaves() {
  for (const key of [...pendingSaves]) { clearTimeout(timers[key]); pendingSaves.delete(key); kvSet(key, state[key]).catch(() => {}); }
}
try {
  if (typeof document !== "undefined") {
    document.addEventListener("visibilitychange", () => { if (document.hidden) flushSaves(); });
    addEventListener("pagehide", flushSaves);
  }
} catch { /* ikke i en browser (tests) */ }
/** Samtaler fra lageret + samtaler startet i hukommelsen, før lageret var læst (brugeren skrev under opstarten).
 *  En samtale med beskeder går aldrig tabt; findes den begge steder, vinder den med flest beskeder. Ren funktion. */
export function mergeConversations(stored = [], mem = [], keepId = null) {
  const out = Array.isArray(stored) ? [...stored] : [];
  for (const c of mem || []) {
    if (!c?.id || (!c.messages?.length && c.id !== keepId)) continue;      // den åbne samtale beholdes, også tom
    const i = out.findIndex((x) => x?.id === c.id);
    if (i < 0) out.unshift(c);
    else if ((out[i].messages?.length || 0) < c.messages.length) out[i] = c;
  }
  return out;
}

export async function loadAll() {
  const memConvs = state.conversations, memCurrent = state.settings.currentConv;
  for (const k of KEYS) {
    const v = await kvGet(k);
    if (v !== undefined) state[k] = k === "settings" ? { ...state.settings, ...v } : v;
  }
  // Skrev brugeren, mens appen startede op, må den samtale ikke forsvinde – og den bliver ved med at være åben
  const memOpen = memConvs?.find((c) => c?.id === memCurrent);
  const merged = mergeConversations(state.conversations, memConvs, memOpen ? memCurrent : null);
  if (merged.length !== (state.conversations || []).length || merged.some((c, i) => c !== state.conversations[i])) {
    state.conversations = merged; save("conversations");
    if (memOpen) { state.settings.currentConv = memOpen.id; save("settings"); }
  }
  if ((state.settings.seedVersion || 0) < SEED_VERSION) {
    // Installer/opdatér startviden uden at røre brugerens egen viden
    state.knowledge = state.knowledge.filter((k) => k.kind !== "seed");
    state.knowledge.unshift(...SEED.map((s) => ({ ...s, id: "seed-" + uid(), kind: "seed", createdAt: Date.now() })));
    state.settings.seedVersion = SEED_VERSION;
    save("knowledge"); save("settings");
  }
  // Migrering: ældre versioner gemte CAD-projekter i kodeværkstedets liste, hvilket ødelagde kodeværkstedet.
  const misplaced = (state.projects || []).filter((p) => !p || typeof p.files !== "object" || p.files === null);
  if (misplaced.length) {
    state.cadProjects = [...misplaced.filter(Boolean), ...(state.cadProjects || [])];
    state.projects = state.projects.filter((p) => p && typeof p.files === "object" && p.files !== null);
    save("projects"); save("cadProjects");
  }
  if (navigator.storage?.persist) navigator.storage.persist().catch(() => {});
}
export async function exportAll() {
  const out = { app: "jarvis-lite", version: 1, exported: new Date().toISOString() };
  for (const k of KEYS) out[k] = state[k];
  return out;
}
export async function importAll(data) {
  if (data?.app !== "jarvis-lite") throw new Error("Det er ikke en Jarvis-backup");
  for (const k of KEYS) if (data[k] !== undefined) { state[k] = data[k]; await kvSet(k, data[k]); }
  invalidateIndex();
}

// ---------------- UI-hjælpere ----------------
let toastT;
export function toast(msg, ms = 3000) {
  const t = $("#toast");
  t.textContent = msg; t.classList.remove("hidden");
  clearTimeout(toastT); toastT = setTimeout(() => t.classList.add("hidden"), ms);
}
export function progress(pct, text) {
  const p = $("#progress");
  if (pct === null) { p.classList.add("hidden"); return; }
  p.classList.remove("hidden");
  $("#progressBar").style.width = Math.round(pct * 100) + "%";
  $("#progressText").textContent = text || "";
}
export function download(name, content, type = "application/octet-stream") {
  const blob = content instanceof Blob ? content : new Blob([content], { type });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

// ---------------- Lokal AI-motor ----------------
export const llm = { engine: null, model: "", loading: false, webllm: null, busy: false, queue: Promise.resolve() };

export async function webgpuInfo() {
  if (!("gpu" in navigator)) return { ok: false, reason: "Browseren understøtter ikke WebGPU. Brug Chrome eller Edge (computer/Android) eller Safari på iOS 26 / macOS 26 eller nyere." };
  try {
    const a = await navigator.gpu.requestAdapter();
    if (!a) return { ok: false, reason: "Der blev ikke fundet en kompatibel GPU." };
    return { ok: true, f16: a.features.has("shader-f16"), maxBuffer: a.limits.maxBufferSize };
  } catch (e) { return { ok: false, reason: String(e.message || e) }; }
}

async function lib() { return (llm.webllm ||= await import(WEBLLM_URL)); }

const PREFERRED = [/^Qwen2\.5-3B-Instruct/, /^gemma-2-2b-it/, /^Qwen2\.5-1\.5B-Instruct/, /^Llama-3\.2-3B-Instruct/, /^Qwen2\.5-7B-Instruct/,
  /^Llama-3\.1-8B-Instruct/, /^Phi-3\.5-mini-instruct/, /^Qwen2\.5-0\.5B-Instruct/];
const CODER = [/^Qwen2\.5-Coder-7B-Instruct/, /^Qwen2\.5-Coder-3B-Instruct/, /^Qwen2\.5-Coder-1\.5B-Instruct/];

/** Liste over relevante modeller fra WebLLM's katalog, med anslået hukommelsesbehov. */
export async function modelCatalog() {
  const w = await lib();
  const gpu = await webgpuInfo();
  const suffix = gpu.f16 ? "q4f16_1-MLC" : "q4f32_1-MLC";
  const all = w.prebuiltAppConfig.model_list.filter((m) => m.model_id.endsWith(suffix));
  const pick = (patterns, kind) => patterns.flatMap((p) => all.filter((m) => p.test(m.model_id)).slice(0, 1))
    .map((m) => ({ id: m.model_id, vram: Math.round(m.vram_required_MB || 0), kind }));
  return [...pick(PREFERRED, "chat"), ...pick(CODER, "code")];
}

export const isMobile = () => typeof navigator !== "undefined" &&
  (/Android|iPhone|iPad|iPod/i.test(navigator.userAgent || "") || (navigator.maxTouchPoints > 1 && /Mac/.test(navigator.platform || "")));

export function recommendedModel(cat, kind = "chat", { maxVram } = {}) {
  const mem = (typeof navigator !== "undefined" && navigator.deviceMemory) || 4; // GB (afrundet, kun Chrome)
  // Telefoner har stramme WebGPU-hukommelsesgrænser – vælg en lille model, så Safari ikke crasher.
  const budget = maxVram || (isMobile() ? 1500 : mem >= 8 ? 6000 : 3500);
  const list = cat.filter((m) => m.kind === kind).slice().sort((a, b) => (a.vram || 0) - (b.vram || 0));
  // Største model der er inden for budgettet; ellers den mindste tilgængelige.
  const fit = list.filter((m) => m.vram && m.vram <= budget);
  return ((fit.length ? fit[fit.length - 1] : list[0]) || {}).id || "";
}

/** Næste mindre model end den givne (bruges til automatisk nedgradering efter et crash). */
export function smallerModel(cat, id, kind = "chat") {
  const list = cat.filter((m) => m.kind === kind).slice().sort((a, b) => (a.vram || 0) - (b.vram || 0));
  const cur = list.findIndex((m) => m.id === id);
  return (cur > 0 ? list[cur - 1] : list[0] || {}).id || "";
}

export async function loadModel(modelId) {
  if (!modelId) throw new Error("Vælg en model");
  if (llm.model === modelId && llm.engine) return;
  const gpu = await webgpuInfo();
  if (!gpu.ok) throw new Error(gpu.reason);
  const w = await lib();
  llm.loading = true;
  progress(0, "Forbereder model…");
  try {
    const cb = (p) => progress(p.progress, (p.text || "").replace("Fetching param cache", "Henter model (kun første gang)").slice(0, 120));
    if (llm.engine) {
      await llm.engine.reload(modelId);
    } else {
      llm.engine = await w.CreateWebWorkerMLCEngine(new Worker(new URL("./llm-worker.js", import.meta.url), { type: "module" }),
        modelId, { initProgressCallback: cb });
    }
    llm.engine.setInitProgressCallback?.(cb);
    llm.model = modelId;
  } finally {
    llm.loading = false;
    progress(null);
  }
  document.dispatchEvent(new CustomEvent("model-changed"));
}

const stripThink = (t) => t.replace(/<think>[\s\S]*?(<\/think>|$)/g, "").trimStart();

// ---------------- Serveren ("hjernen" på Vercel – klar uden download) ----------------
export const CHAT_API = "https://jarvis-ai-steel-delta.vercel.app/api/chat";
export const STT_API = "https://jarvis-ai-steel-delta.vercel.app/api/stt";
export const aiMode = () => state.settings.aiMode || "server"; // "server" (standard) | "local"
export const aiReady = () => (aiMode() === "server" ? true : !!llm.engine);

/** Gør tekniske fejl til en forståelig besked. err.code bruges af chatten til at vise "Prøv igen". */
export function friendlyError(e) {
  const m = String(e?.message || e || "");
  if (e?.code === "stopped") return "Stoppet";
  if (e?.code === "timeout") return "Serveren svarede ikke i tide.";
  if (e?.code === "busy" || /429|travl|rate|for mange/i.test(m)) return "AI'en er travl lige nu.";
  if (e?.code === "offline" || /Failed to fetch|NetworkError|Load failed|network/i.test(m)) return navigator.onLine === false ? "Du er offline." : "Kunne ikke få forbindelse til serveren.";
  if (/for lang|too large|context/i.test(m)) return "Samtalen er blevet for lang. Start en ny chat, eller slet nogle beskeder.";
  return m || "Ukendt fejl";
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const mkErr = (message, code, extra = {}) => Object.assign(new Error(message), { code }, extra);

/**
 * Server-AI med stream. Prøver automatisk igen ved netværksfejl, travl server og 5xx – men kun hvis
 * intet svar er nået frem endnu (ellers ville teksten blive dobbelt).
 * opts.onThink(tanker) · opts.onMeta({finish, model}) · opts.background (blokerer ikke chatten, ingen stop-knap)
 * opts.effort: "low" | "medium" | "high" (tænkeniveau for tænkende modeller)
 */
async function hostedGenerate(messages, { onToken, onThink, onMeta, temperature = 0.4, max_tokens = 1500, json = false, tier, effort, background = false } = {}) {
  const ctrl = new AbortController();
  if (!background) { Pulse.setLlm("thinking"); llm.busy = true; llm._abort = ctrl; $("#orb")?.classList.add("busy"); document.dispatchEvent(new CustomEvent("jarvis-busy", { detail: true })); }
  let watchdog, timedOut = false;
  const arm = () => { clearTimeout(watchdog); watchdog = setTimeout(() => { timedOut = true; try { ctrl.abort(); } catch {} }, 45000); };
  let full = "", think = "";
  // Egen AI-server (se own-ai.js): bruges først eller som reserve. Er den slukket/langsom, går vi videre til gratis-AI'en.
  const ownCfg = Own.ownAiConfig(), images = Own.hasImages(messages);
  const ownTry = async (c, backup = false) => {
    const oc = new AbortController(); let slow = false, t;
    const link = () => oc.abort(); ctrl.signal.addEventListener("abort", link);
    const armOwn = (ms) => { clearTimeout(t); t = setTimeout(() => { slow = true; oc.abort(); }, ms); };
    armOwn(120000);                                   // første svar kan tage op til et par minutter, mens modellen lægges i hukommelsen
    try {
      if (backup) onMeta?.({ switched: "local" });   // gratis-AI'en gav op → "skifter til din egen server"
      const out = await Own.ownGenerate(c, messages, { temperature, max_tokens, json, signal: oc.signal, onMeta,
        onToken: (x) => { full = x; armOwn(60000); Pulse.token(); onToken?.(x); },
        onThink: (x) => { think = x; armOwn(60000); onThink?.(x); } });
      try { Own.noteLocal(messages, out, { backup }); } catch { /* tælleren må aldrig vælte et svar */ }
      return out;
    } catch (e) {
      if (ctrl.signal.aborted) throw mkErr("Stoppet", "stopped", { partial: full });
      if (full) throw mkErr(slow ? "Din AI-server gik i stå midt i svaret" : e.message, "upstream", { partial: full });   // undgå dobbelt tekst
      if (e.code === "no_vision") { try { Own.saveOwnAi({ ...c, vision: false }); } catch {} }
      else Own.markDown(slow ? "svarede ikke i tide" : e.message);
      return null;
    } finally { clearTimeout(t); ctrl.signal.removeEventListener("abort", link); }
  };
  try {
    const own1 = Own.pickOwn(ownCfg, { images, phase: "first" });
    if (own1) { const r = await ownTry(own1); if (r !== null) return r; }
    for (let attempt = 0; ; attempt++) {
      try {
        arm();
        const res = await fetch(CHAT_API, { method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ messages, temperature, max_tokens, json, ...(tier ? { tier } : {}), ...(effort ? { effort } : {}) }), signal: ctrl.signal });
        if (!res.ok || !res.body) {
          let e = {}; try { e = await res.json(); } catch {}
          const code = res.status === 429 ? "busy" : res.status >= 500 ? "upstream" : "bad";
          throw mkErr(e.error || "Serveren svarede " + res.status, code,   // aldrig rå udbyder-JSON (org-id, opgraderingslinks)
            { retryAfter: Number(e.retryAfter || res.headers.get("retry-after") || 0) });
        }
        const reader = res.body.getReader(); const dec = new TextDecoder(); let buf = "";
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          arm();
          buf += dec.decode(value, { stream: true });
          let i;
          while ((i = buf.indexOf("\n")) >= 0) {
            const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
            if (!line.startsWith("data:")) continue;
            const d = line.slice(5).trim();
            if (!d || d === "[DONE]") continue;
            let j; try { j = JSON.parse(d); } catch { continue; }
            if (j.text) { full += j.text; Pulse.token(); onToken?.(full); }
            else if (j.think) { think += j.think; onThink?.(think); }
            else if (j.done) onMeta?.({ ...j.done, think });
            else if (j.error) throw mkErr(j.error, "upstream");
          }
        }
        return full.trim();
      } catch (e) {
        if (ctrl.signal.aborted) throw timedOut ? mkErr("Serveren svarede ikke i tide", "timeout", { partial: full }) : mkErr("Stoppet", "stopped", { partial: full });
        const err = e.code ? e : mkErr(e.message || String(e), "offline");
        err.partial = full;
        const retryable = ["busy", "upstream", "offline"].includes(err.code) && !full && attempt < 2;
        if (!retryable) {
          const own2 = !full && Own.pickOwn(ownCfg, { images, phase: "backup" });   // gratis-AI'en kunne ikke → prøv din egen server
          if (own2) { const r = await ownTry(own2, true); if (r !== null) return r; }
          throw err;
        }
        await sleep(err.retryAfter ? Math.min(err.retryAfter, 8) * 1000 : 900 * (attempt + 1));
        if (ctrl.signal.aborted) throw mkErr("Stoppet", "stopped", { partial: full });
      }
    }
  } finally {
    clearTimeout(watchdog);
    if (!background) { Pulse.setLlm("idle"); llm.busy = false; llm._abort = null; $("#orb")?.classList.remove("busy"); document.dispatchEvent(new CustomEvent("jarvis-busy", { detail: false })); }
  }
}

async function webllmGenerate(messages, { onToken, temperature = 0.5, max_tokens = 1500, json = false } = {}) {
  if (!llm.engine) throw new Error("Ingen model indlæst. Vælg 'Lokal' under Indstillinger, eller skift til Server.");
  llm.busy = true; document.body.classList.add("busy"); $("#orb")?.classList.add("busy"); Pulse.setLlm("thinking");
  try {
    const req = { messages, temperature, max_tokens, stream: true, stream_options: { include_usage: true } };
    if (json) req.response_format = { type: "json_object" };
    const chunks = await llm.engine.chat.completions.create(req);
    let raw = "";
    for await (const c of chunks) {
      const d = c.choices?.[0]?.delta?.content || "";
      if (d) { raw += d; Pulse.token(); onToken?.(stripThink(raw)); }
    }
    return stripThink(raw);
  } finally {
    llm.busy = false; $("#orb")?.classList.remove("busy"); document.body.classList.remove("busy"); Pulse.setLlm("idle");
  }
}

/** Kører én forespørgsel ad gangen. Vælger server eller lokal model efter indstilling. */
export function generate(messages, opts = {}) {
  // Baggrundskald (hukommelse, læring) på serveren kører ved siden af – de må aldrig få chatten til at vente.
  if (opts.background && aiMode() === "server") return hostedGenerate(messages, opts);
  const run = () => (aiMode() === "local" ? webllmGenerate : hostedGenerate)(messages, opts);
  const p = llm.queue.then(run, run);
  llm.queue = p.catch(() => {});
  return p;
}
export function stopGenerating() {
  try { llm._abort?.abort(); } catch {}
  try { llm.engine?.interruptGenerate(); } catch {}
}

// ---------------- Vidensøgning ("træning" via din egen vidensbase) ----------------
let index = null;
export function invalidateIndex() { index = null; }
function getIndex() {
  if (index) return index;
  const docs = [];
  for (const k of state.knowledge) {
    if (k.disabled) continue;
    const boost = k.kind === "correction" ? 1.8 : k.kind === "lesson" ? 1.7 : k.kind === "fact" || k.kind === "method" ? 1.4 : 1;
    chunk(k.text, 900, 150).forEach((c, i) => docs.push({ id: `${k.id}:${i}`, kid: k.id, title: k.title, source: k.source, kind: k.kind, checked: k.checked,
      text: `${k.title}\n${c}`, boost }));
  }
  index = buildIndex(docs);
  return index;
}
export function searchKnowledge(q, k = 5) {
  const seen = new Set();
  return search(getIndex(), q, k * 2).filter((h) => (seen.has(h.id) ? false : seen.add(h.id))).slice(0, k);
}
export function searchMemories(q, k = 8) {
  const live = state.memories.filter((m) => m.pinned || !isExpired(m));          // udløbne midlertidige minder bruges ikke
  const docs = live.map((m) => ({ id: m.id, text: m.content, boost: 1 + (m.importance || 0.5) - (m.certainty === "antaget" ? 0.3 : 0) }));
  const hits = search(buildIndex(docs), q, k).map((h) => live.find((m) => m.id === h.id));
  const pinned = live.filter((m) => m.pinned);
  return [...new Map([...pinned, ...hits].filter(Boolean).map((m) => [m.id, m])).values()].slice(0, k + pinned.length);
}

// ---------------- Agenter ----------------
const BASE = "Du er Jarvis, René Rasmus Nielsens personlige AI. Svar på dansk medmindre brugeren skriver på et andet sprog. " +
  "Vær direkte og konkret – ingen lange intros. Vær ærlig, også når noget er en dårlig idé, og udfordr gerne idéer frem for bare at være enig. " +
  "Vær proaktiv: opdag selv problemer, muligheder og forbedringer. Lever komplette løsninger (hele kode-filer, ikke små snippets). " +
  "Opfind aldrig fakta, tal eller paragraffer – skeln mellem hvad du ved, hvad du antager, og hvad der skal undersøges. Spørg ikke om noget, der allerede er oplyst. " +
  "Brug ikke emojis i dine svar – hold en ren, professionel tone.";
export const AGENTS = {
  manager: { name: "Jarvis Manager", icon: "🧠", manager: true, useKnowledge: true,
    system: BASE + " Du er JARVIS-manageren: du forstår komplekse opgaver, deler dem i trin og lader specialistagenter udføre dem med rigtige værktøjer." },
  konstruktor: { name: "Bygningskonstruktør", icon: "📐", useKnowledge: true, tasks: true, calc: true,
    system: BASE + " Du er en erfaren dansk bygningskonstruktør og tømrer. Du kender BR18, tømrerfaget, materialer, konstruktioner, " +
      "byggesagsforløb, mængdeberegning, tilbud og byggeledelse. Når du henviser til krav, så angiv paragraf og kilde fra vidensbasen. " +
      "Hvis vidensbasen ikke dækker spørgsmålet, så sig at kravet skal kontrolleres på bygningsreglementet.dk. Henvis bærende konstruktioner " +
      "til en statiker. Lav ikke selv lange beregninger i hovedet – henvis til beregnerne under fanen 'Byg' (U-værdi, trappe, væg, tag, dagslys, ventilation)." },
  personal: { name: "Personlig assistent", icon: "🙂", useKnowledge: true, tasks: true,
    system: BASE + " Du hjælper med hverdag, planlægning, beslutninger og opgaver. Strukturér muligheder med fordele og ulemper." },
  planning: { name: "Planlægning", icon: "🗓️", tasks: true,
    system: BASE + " Du er ekspert i tidsstyring. Lav realistiske dags- og ugeplaner med pauser ud fra brugerens opgaver og deadlines." },
  research: { name: "Research", icon: "🔎", useKnowledge: true, research: true,
    system: BASE + " Du er researcher. Du får ubetroede kilder fra internettet (fx Wikipedia) og brugerens vidensbase. " +
      "Sammenfat sagligt på dansk, skeln mellem fakta og vurdering, og angiv kilder med titel. Hvis kilderne ikke rækker, så sig det." },
  tekst: { name: "Tekstforfatter", icon: "✍️", useKnowledge: true,
    system: BASE + " Du er en dygtig dansk tekstforfatter. Skriv klart, korrekt og i den tone og længde brugeren beder om " +
      "(fx tilbud, brev, e-mail, hjemmesidetekst, opslag, ansøgning, referat). Spørg kort ind, hvis formål eller modtager mangler." },
  developer: { name: "Programmør", icon: "⌨️", code: true,
    system: BASE + " Du er en erfaren webudvikler (HTML, CSS, JavaScript, React, Next.js, Python). Skriv komplet, fungerende kode. " +
      "Når du ændrer eller opretter en fil i projektet, så skriv HELE filen i dette format:\n### FILE: sti/filnavn.ext\n```sprog\n...hele indholdet...\n```\n" +
      "Forklar kort hvad du har ændret. Hold hjemmesider responsive og tilgængelige." },
  business: { name: "Forretning", icon: "💼", useKnowledge: true,
    system: BASE + " Du er strategikonsulent for små virksomheder i byggebranchen: tilbud, prissætning, kunder, økonomi og vækst." },
  marketing: { name: "Marketing", icon: "📣",
    system: BASE + " Du er marketing- og SEO-specialist. Skriv tekster til hjemmesider, sociale medier og annoncer på godt dansk." },
  finance: { name: "Økonomi", icon: "💰", useKnowledge: true,
    system: BASE + " Du hjælper med budgetter, kalkulation og økonomi. Vis udregninger trin for trin. Du giver ikke investeringsrådgivning." },
  document: { name: "Dokumenter", icon: "📄", useKnowledge: true,
    system: BASE + " Du læser, sammenfatter og skriver dokumenter: referater, tilbud, breve, beskrivelser og rapporter." },
};

// Handlingerne beskrives nu samlet i chat-actions.js (CONTROL_HELP), som app.js lægger på alle agenter.
export const TOOL_HELP = "Du kan foreslå handlinger, som brugeren skal bekræfte. Skriv i så fald en JSON-blok:\n" +
  '```json\n{"tool": "task_create", "title": "...", "due": "YYYY-MM-DDTHH:MM"}\n```\n' +
  'eller {"tool": "memory_save", "content": "..."} eller {"tool": "knowledge_save", "title": "...", "text": "..."}. Brug det kun når det er relevant.';

/** Hvem assistenten er, og for hvem: hver bruger har sin egen (navn fra velkomsten, ejerens navn kun for ejeren). */
export function identity(st = state) {
  const name = (st.settings.assistantName || "Jarvis").trim() || "Jarvis";
  const who = (st.settings.profile?.navn || "").trim();
  const gen = (n) => (/[sxz]$/i.test(n) ? n + "'" : n + "s");   // dansk ejefald: Lises, Lars'
  const extra = personaLines(st.settings.assistant || {});       // personlighed, stil, sprog og egne instruktioner
  return `Du er ${name}, ${who ? gen(who) : "brugerens"} personlige AI.` + (extra ? "\n" + extra : "");
}
export const IDENTITY_LINE = "Du er Jarvis, René Rasmus Nielsens personlige AI.";

export function buildContext(agentKey, userText, history, extra = "") {
  const a = AGENTS[agentKey] || AGENTS.konstruktor;
  const now = new Date();
  const parts = [a.system.replace(IDENTITY_LINE, identity()), `I dag er ${now.toLocaleDateString("da-DK", { weekday: "long", day: "numeric", month: "long", year: "numeric" })}, kl. ${now.toLocaleTimeString("da-DK", { hour: "2-digit", minute: "2-digit" })}.`];
  const p = state.settings.profile || {};
  if (p.navn || p.firma || p.om) parts.push("Om brugeren (brug det aktivt, tiltal personen personligt):\n" +
    [p.navn && `Navn: ${p.navn}`, p.firma && `Firma/fag: ${p.firma}`, p.om && p.om].filter(Boolean).join("\n"));
  const mems = searchMemories(userText, 6);
  if (mems.length) parts.push("Det du husker om brugeren (antagelser er ikke bekræftet – brug dem varsomt):\n" + mems.map(contextLine).join("\n"));
  let sources = [];
  if (a.useKnowledge) {
    sources = searchKnowledge(userText + " " + history.slice(-2).map((m) => m.content).join(" ").slice(0, 400), 5);
    if (sources.length) parts.push("Vidensbase (brugerens egen viden og rettelser har forrang). Henvis til titlen når du bruger den:\n" +
      sources.map((s, i) => `[${i + 1}] ${s.title}${s.kind === "correction" ? " (BRUGERENS RETTELSE – følg denne)" : ""}\n${s.text.slice(0, 900)}`).join("\n\n"));
  }
  if (a.tasks) {
    const open = state.tasks.filter((t) => !t.done).slice(0, 15);
    if (open.length) parts.push("Brugerens åbne opgaver:\n" + open.map((t) => `- ${t.title}${t.due ? ` (frist ${new Date(t.due).toLocaleString("da-DK")})` : ""}`).join("\n"));
  }
  if (extra) parts.push(extra);
  const messages = [{ role: "system", content: parts.join("\n\n") }, ...trimHistory(history),
    { role: "user", content: userText }];
  return { messages, sources };
}

// ---------------- Handlinger i svar ----------------
export function parseActions(text) {
  const out = [];
  for (const m of text.matchAll(/```json\s*(\{[\s\S]*?\})\s*```/g)) {
    try { const o = JSON.parse(m[1]); if (["task_create", "memory_save", "knowledge_save"].includes(o.tool)) out.push(o); } catch {}
  }
  return out;
}
export function stripActions(text) {
  let t = String(text).replace(/^\[Resultat af "[^\n]*\]?[ \t]*$\n?/gm, "").replace(/```json\s*\{[\s\S]*?"tool"[\s\S]*?\}\s*```/g, "");
  // rå {"tool": …} uden kodeblok (balancerede klammer)
  for (let k = 0, i; k < 5 && (i = t.search(/\{\s*"tool"\s*:/)) >= 0; k++) {
    let d = 0, s2 = false, e = false, j = i;
    for (; j < t.length; j++) { const c = t[j]; if (s2) { if (e) e = false; else if (c === "\\") e = true; else if (c === '"') s2 = false; continue; } if (c === '"') s2 = true; else if (c === "{") d++; else if (c === "}" && --d === 0) break; }
    if (j >= t.length) { t = t.slice(0, i); break; }
    t = t.slice(0, i) + t.slice(j + 1);
  }
  return t.trim();
}

/** Oprettes en opgave fra en samtale i et projekt, hører opgaven også til projektet. */
export function inProject() {
  if (globalThis.document?.body?.dataset?.tab !== "chat") return {};
  const f = state.conversations?.find((c) => c.id === state.settings.currentConv)?.folder;
  return f ? { folder: f } : {};
}
export function applyAction(a) {
  if (a.tool === "task_create") {
    state.tasks.unshift({ id: uid(), title: String(a.title || "Opgave").slice(0, 200), due: a.due ? new Date(a.due).toISOString() : null,
      priority: 2, done: false, createdAt: Date.now(), ...inProject() });
    save("tasks"); return "Opgave oprettet";
  }
  if (a.tool === "memory_save") {
    state.memories.unshift({ id: uid(), content: String(a.content).slice(0, 500), importance: 0.7, source: "værktøj", certainty: "sagt", createdAt: Date.now() });
    save("memories"); return "Gemt i hukommelsen";
  }
  if (a.tool === "knowledge_save") {
    state.knowledge.unshift({ id: uid(), kind: "fact", title: String(a.title || "Viden").slice(0, 200), text: String(a.text || ""), category: "Egen viden",
      source: "Lært i chat", createdAt: Date.now() });
    save("knowledge"); return "Tilføjet til vidensbasen";
  }
  return "";
}

// ---------------- Automatisk hukommelse ----------------
const EXTRACT = EXTRACT_PROMPT;     // memkind.js: type (person/firma/projekt/præference/midlertidig) og sikkerhed (sagt/antaget)
export async function extractMemories(userText, answer) {
  if (!state.settings.autoMemory || userText.length < 15) return;
  try {
    const raw = await generate([{ role: "system", content: EXTRACT }, { role: "user", content: `BRUGER: ${userText}\nASSISTENT: ${answer.slice(0, 800)}` }],
      { temperature: 0.1, max_tokens: 400, json: true, tier: "fast", background: true });
    const data = JSON.parse(raw.match(/\{[\s\S]*\}/)?.[0] || "{}");
    const existing = new Set(state.memories.map((m) => m.content.toLowerCase()));
    let n = 0;
    for (const raw of (data.memories || []).slice(0, 3)) {
      const c = fromExtracted(raw);
      if (c && !existing.has(c.content.toLowerCase())) {
        state.memories.unshift({ id: uid(), ...c, source: "samtale", importance: c.certainty === "antaget" ? 0.4 : 0.5, auto: true, createdAt: Date.now() }); n++;
      }
    }
    const { kept, removed } = prune(state.memories);                // ryd udløbne midlertidige minder op samtidig
    if (removed.length) state.memories = kept;
    if (n || removed.length) save("memories");
    if (n) toast(`🧠 Husker ${n} ny${n > 1 ? "e" : ""} ting`);
  } catch { /* hukommelse er best effort */ }
}

// Auto-læring: når et svar byggede på web-research, gemmer vi 1-2 varige faktakort i vidensbasen (RAG).
const LEARN = `Udtræk 1-2 VARIGE, faktuelle vidensbidder fra svaret, som er nyttige at kunne slå op igen (fakta/regler/tal/metoder – IKKE om brugeren, IKKE småsnak).
Svar KUN med JSON: {"facts":[{"title":"kort emne","text":"selvstændig faktasætning, tag tal med hvis relevant"}]} – tom liste hvis intet varigt.`;
export async function learnFromResearch(userText, answer, sources = []) {
  if (!state.settings.autoLearn || !sources.length || (answer || "").length < 120) return;
  try {
    const raw = await generate([{ role: "system", content: LEARN }, { role: "user", content: `SPØRGSMÅL: ${userText}\nSVAR: ${String(answer).slice(0, 1200)}` }],
      { temperature: 0.1, max_tokens: 500, json: true, tier: "fast", background: true });
    const data = JSON.parse(raw.match(/\{[\s\S]*\}/)?.[0] || "{}");
    const have = new Set(state.knowledge.map((k) => (k.title || "").toLowerCase()));
    const src = sources[0]?.url || sources[0]?.source || "web";
    let n = 0;
    for (const f of (data.facts || []).slice(0, 2)) {
      if (f && f.title && f.text && String(f.text).length > 15 && !have.has(String(f.title).toLowerCase())) {
        state.knowledge.unshift({ id: uid(), kind: "fact", title: String(f.title).slice(0, 160), text: String(f.text).slice(0, 800), category: "Lært (web)", source: src, createdAt: Date.now() });
        n++;
      }
    }
    if (n) { save("knowledge"); toast(`📚 Lærte ${n} ny${n > 1 ? "e" : ""} ting`); }
  } catch { /* best effort */ }
}

// Projekt-hukommelse: gem et byg-projekt, så "hvad besluttede vi om garagen?" kan findes igen.
export function saveProject(p) {
  try {
    const q = p.quantities || {};
    const title = "Projekt: " + String(p.request || "bygning").slice(0, 90);
    const text = `Opgave: ${p.request}. Gulvareal ${q.footprintArea ?? "?"} m², tagareal ${q.roofArea ?? "?"} m², ydervæg ${q.extWallArea ?? "?"} m², ${q.windows ?? 0} vinduer, ${q.doors ?? 0} døre.`
      + (p.budget ? ` Vejledende total ${Math.round(p.budget.total || 0)} kr.` : "");
    state.cadProjects = state.cadProjects || [];
    state.cadProjects.unshift({ id: uid(), request: p.request, quantities: q, budget: p.budget || null, model: p.model || null, createdAt: Date.now() });
    save("cadProjects");
    state.knowledge.unshift({ id: uid(), kind: "fact", title: title.slice(0, 160), text, category: "Projekt", source: "Byg-projekt", createdAt: Date.now() });
    save("knowledge");
    return true;
  } catch { return false; }
}

// ---------------- Brugere & rettigheder ----------------
// Alle funktioner/værktøjer der kan tildeles en bruger (id → label).
export const TOOL_LABELS = {
  tegning: "Tegning (CAD)", build: "Alle beregnere", code: "Kode & web", know: "Viden", tasks: "Opgaver", firma: "Firma (administration)",
  uvaerdi: "U-værdi", trappe: "Trappe", materialer: "Materialer", dagslys: "Dagslys", ventilation: "Ventilation", co2: "CO₂-krav",
  rengtilbud: "Tilbud (rengøring)", rengtjek: "Tjekliste (rengøring)", adresse: "Adresse", vejr: "Vejr", research: "Undersøg", image: "Billede",
  seo: "SEO-tjek", images: "Billedredigering",
  beton: "Beton", maling: "Maling", gulv: "Gulv og fliser", terrasse: "Terrasse", fald: "Fald", varmetab: "Varmetab", tag: "Tag",
  moms: "Moms", timepris: "Timepris", laan: "Lån og ydelse",
};
export const ALL_TOOLS = Object.keys(TOOL_LABELS);

/** Den aktive bruger, eller null når ejeren (René) er aktiv. */
/** Er en kildes kontroldato over `months` måneder gammel? (Bruges til at advare om forældet BR18-viden.) */
export function isStale(checked, now = new Date(), months = 6) {
  if (!checked) return false;
  const d = new Date(checked);
  if (isNaN(d)) return false;
  const lim = new Date(now); lim.setMonth(lim.getMonth() - months);
  return d < lim;
}

export function activeUser() { const id = state.settings.activeUser; return id ? (state.users || []).find((u) => u.id === id) || null : null; }
// ---------------- Adgang ----------------
// Logget ind på serveren: rollen og de funktioner ejeren har givet bestemmer (samme nøgler som serverens FEATURES).
// Ikke logget ind (gammel lokal tilstand): de lokale profiler med PIN bestemmer som før.
export const FEATURES = {
  agents: { label: "Agenter", tools: ["agents", "company", "stab"] },
  firma: { label: "Firma, forretning og regninger", tools: ["firma", "marketing", "bills", "rengtilbud", "rengtjek"] },
  byggeri: { label: "Byggeri og tegning", tools: ["tegning", "lab", "labny", "labskitse", "labstyrke", "labopt", "labtegn", "labregn", "labmat", "labhold", "build", "uvaerdi", "trappe", "materialer", "dagslys", "ventilation", "co2", "project"] },
  bolig: { label: "Bolig og marked", tools: ["bolig"] },
  web: { label: "Web og kode", tools: ["code", "seo", "pages"] },
  mail: { label: "Mail, svar og jobsøgning", tools: ["mail", "reply", "job"] },
  computer: { label: "Computer (Mac)", tools: ["computer"] },
};
const SUPER_ONLY = ["dev", "improve", "apps"];      // kræver ejeren (serveren afviser alle andre)
const ADMIN_ONLY = ["users"];
export const featureOf = (toolId) => Object.keys(FEATURES).find((k) => FEATURES[k].tools.includes(toolId)) || null;
export function serverUser() { try { return JSON.parse(localStorage.getItem("jarvis_backend_user") || "null"); } catch { return null; } }
/** true/false for en logget-ind bruger; undefined når ingen er logget ind (så gælder de lokale regler). Ren funktion. */
export function serverAccess(toolId, su = serverUser()) {
  if (!su || !su.role) return undefined;
  if (su.role === "super_admin") return true;
  if (SUPER_ONLY.includes(toolId)) return false;
  if (ADMIN_ONLY.includes(toolId)) return su.role === "org_admin";
  if (su.role === "org_admin") return true;
  const f = featureOf(toolId);
  return !f || su.features == null || su.features.includes(f);
}
/** Ejeren (null) eller en bruger med admin-flag har fuld adgang. Logget ind på serveren: kun ejer/administrator. */
export function isOwner() {
  const su = serverUser();
  if (su?.role) return ["super_admin", "org_admin"].includes(su.role);
  const u = activeUser(); return !u || !!u.admin;
}
export function canTool(id) { const sa = serverAccess(id); if (sa !== undefined) return sa; if (isOwner()) return true; const u = activeUser(); return !!u && (u.tools || []).includes(id); }
export function canAgent(key) { if (serverUser()?.role || isOwner()) return true; const u = activeUser(); return !!u && (u.agents || []).includes(key); }
export function allowedAgents() { if (serverUser()?.role || isOwner()) return Object.keys(AGENTS); const u = activeUser(); return (u?.agents || []).filter((k) => AGENTS[k]); }
export function switchUser(id) { state.settings.activeUser = id || null; save("settings"); }
export function userLabel() { const u = activeUser(); return u ? u.name : (state.settings.profile?.navn?.split(" ")[0] || "Ejer"); }

/** Baggrund til JARVIS-manageren: profil, relevante minder og viden – samme kilder som den almindelige chat. */
export function managerContext(text) {
  const sys = buildContext("manager", text, [], "").messages[0].content;
  return sys.replace(AGENTS.manager.system, "").trim().slice(0, 5000);
}
