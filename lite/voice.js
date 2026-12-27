// Stemme = rigtig samtale på telefonen, uden iOS-besværet:
//  1) Vi beder om mikrofonen ÉN gang og beholder den (ingen "godkend hver gang").
//  2) Vi OPTAGER lyd og lader den stoppe AF SIG SELV, når du holder en pause (stilhedsdetektion).
//  3) Lyden sendes til Groq Whisper på serveren → tekst → svar fra samme AI som chatten.
//  4) Jarvis TALER svaret højt, og "hjernen" reagerer på din stemme.
import * as Pulse from "./pulse.js";
import { mountOrb } from "./orb.js";
import { $, AGENTS, aiReady, esc, generate, save, state, STT_API, stripActions, toast } from "./core.js";
import { ownSpeech, ownVoiceInfo, ownVoiceReady, ownVoiceStatus } from "./own-voice.js";
import { ownAiConfig } from "./own-ai.js";
import { dayBriefing, echoOfPrompt, forSpeech, shortBriefing, sttVocabulary, wantsBriefing, wantsEnd } from "./day-brief.js";
import { iso } from "./clean-ops.js";
import { api, devices, isConnected, jobs as serverJobs } from "./account.js";
import { askMarketing, commandDeps, currentConv, isMarketing, runVoiceActions, sendMessage, sigOmOpkald, speakText, stopSpeaking } from "./app.js";
import * as Ring from "./ring.js";
import { voiceFind } from "./voice-nav.js";
import * as Projekt from "./projekt-ui.js";
import * as TV from "./tegning-voice.js";
import { findTegning, omTegning } from "./gor-det.js";
import * as Sketch from "./sketch-ui.js";
import * as Live from "./live-voice.js";
import { wantsWrite } from "./write.js";
import { wantsDesign } from "./grafik.js";
import { wantsBoard } from "./bord.js";
import { findObjekt } from "./objekt.js";
import { useLearned, wish } from "./say.js";
import { choose } from "./laert.js";
import { readTolk, tolkPrompt, unclear } from "./tolk.js";
import { isNative, nativeListen, nativeStopListening } from "./native.js";
import { chunkSpeech, closeMic, LISTEN, micLog, micState, newSentences, openMic, playBlob, recordOnce, releaseForSpeech, stopPlayer, unlockInGesture, vadStep } from "./mic.js";
export { LISTEN, speechLevel, vadStep, chunkSpeech, newSentences } from "./mic.js";
import { parse as parseCommand, execute as execCommand } from "./commands.js";

// Handlinger der ændrer noget, bekræftes kort før de udføres (som Atticus) – læsning udføres med det samme.
const CONFIRM = new Set(["task", "remember", "done", "shortcut"]);
const CONFIRM_MS = 2500;

/** Viser den forståede kommando med nedtælling. Løser til true (udfør) eller false (annulleret). */
function confirmCard(text) {
  return new Promise((resolve) => {
    const h = $("#vConfirm"); if (!h) return resolve(true);
    h.innerHTML = `<span class="vconfirm"><b>“${esc(text)}”</b><span class="vbar"><i style="animation-duration:${CONFIRM_MS}ms"></i></span>
      <button class="btn ghost sm" id="vCancel" type="button">Annullér</button><button class="btn sm" id="vGo" type="button">Udfør nu</button></span>`;
    let done = false;
    const end = (v) => { if (done) return; done = true; clearTimeout(t); h.innerHTML = ""; resolve(v); };
    const t = setTimeout(() => end(true), CONFIRM_MS);
    $("#vCancel").onclick = () => end(false);
    $("#vGo").onclick = () => end(true);
  });
}

// Tilstande: off → listening/hearing → thinking → speaking → (håndfri: listening igen | ellers: ready)
const V = { on: false, phase: "off", speaking: false, pulse: null, floor: 0.008, recording: false, sendNow: false, idle: 0, ttsOk: null, log: [], turn: 0 };
const LABEL = {
  off: "Tryk for at tale med Jarvis",
  ready: "Tryk, når du vil sige noget",
  listening: "Jeg lytter – tal bare",
  hearing: "Jeg hører dig … (tryk for at sende nu)",
  thinking: "Tænker …",
  speaking: "Jarvis taler (tryk for at afbryde)",
};
const handsfree = () => state.settings.voiceHandsfree !== false;
/** Lyt hele tiden: næste sætning optages, mens Jarvis tænker, og mikrofonen slukker ikke af sig selv efter stilhed. */
const always = () => handsfree() && state.settings.voiceAlways !== false;

function setPhase(p) {
  V.phase = p; Pulse.setVoice(V.on ? (p === "ready" ? "listening" : p) : "off");
  const o = $("#jorb"); if (o) { [...o.classList].filter((c) => c.startsWith("s-")).forEach((c) => o.classList.remove(c)); o.classList.add("s-" + (V.on ? (p === "ready" ? "off" : p) : "off")); }
  const l = $("#vLabel"); if (l) { delete l.dataset.dead; l.textContent = V.on ? (LABEL[p] || "") : LABEL.off; }
  const t = $("#vToggle"); if (t) t.hidden = !V.on;
  try { document.body.dataset.voice = V.on ? p : "off"; } catch {}
  try { Sketch.micState(); Live.phaseChanged(); } catch {}
  drawMini();
}

// ---------- Samtalen følger med rundt i appen: en lille bjælke over menuen, når du ikke står på tale-siden ----------
function drawMini() {
  let el = document.getElementById("vMini");
  const onPage = !!$("#vLog");
  try { document.dispatchEvent(new Event("voice-live")); } catch {}   // forsiden viser selv samtalen ved kernen
  if (!V.on || onPage || document.querySelector(".bord") || document.querySelector("#rxTalk")?.offsetParent) { el?.remove(); return; }   // kun når samtalen faktisk ses ved kernen   // Bordet har sin egen mikrofon og viser selv, hvad der blev hørt
  if (!el) {
    el = document.createElement("div"); el.id = "vMini"; el.className = "vmini"; el.setAttribute("role", "status");
    el.innerHTML = `<button type="button" class="vmini-main" data-vm="tap"><b id="vMiniLabel"></b><span id="vMiniText"></span></button>
      <button type="button" class="btn ghost sm" data-vm="open">Åbn</button><button type="button" class="btn ghost sm" data-vm="stop" aria-label="Afslut samtalen">✕</button>`;
    el.addEventListener("click", (e) => {
      const b = e.target.closest("[data-vm]"); if (!b) return;
      if (b.dataset.vm === "tap") orbTap(); else if (b.dataset.vm === "stop") stopVoice(); else commandDeps().go("voice");
    });
    document.body.appendChild(el);
  }
  el.dataset.phase = V.phase;
  el.querySelector("#vMiniLabel").textContent = LABEL[V.phase] || "";
  const last = [...V.log].reverse().find((m) => m.who !== "info" || V.log.length === 1);
  el.querySelector("#vMiniText").textContent = last ? (last.who === "du" ? "Du: " : last.who === "jarvis" ? "Jarvis: " : "") + last.text.slice(0, 140) : "";
}

// ---------- Samtalen på skærmen ----------
/** Tilføj eller opdatér en boble. who: "du" | "jarvis" | "info". Returnerer boblen, så den kan opdateres mens svaret skrives. */
function bubble(who, text) {
  const m = { who, text: String(text || "") };
  V.log.push(m); if (V.log.length > 40) V.log.shift();
  drawLog(); return m;
}
function drawLog() {
  drawMini();
  const el = $("#vLog"); if (!el) return;
  el.innerHTML = V.log.map((m) => `<div class="vmsg ${m.who}">${m.who === "info" ? "" : `<small>${m.who === "du" ? "Du" : "Jarvis"}</small>`}<div>${m.html || esc(m.text)}</div></div>`).join("");
  el.scrollTop = el.scrollHeight;
  const last = el.lastElementChild; if (last && V.on) last.scrollIntoView({ block: "nearest" });
}
function setAmp(v) { Pulse.setAmp(v); const o = $("#jorb"); if (o) o.style.setProperty("--amp", Math.max(0, Math.min(1, v)).toFixed(3)); }
const heard = (t) => { if (t) bubble("info", t); };

// ---------- Teknisk forløb (til fejlfinding) ----------
// Hvad der skete trin for trin – uden lyd og uden hvad der blev sagt. Sendes til din egen Jarvis-server, når du er logget ind.
export const VOICE_VERSION = "7.3";
const D = { events: [], t0: 0, sent: 0 };
function trace(e, data = {}) { if (!D.t0) D.t0 = Date.now(); D.events.push({ t: Date.now() - D.t0, e, ...data }); if (D.events.length > 80) D.events.shift(); }
/** Til fejlfinding og test: de seneste hændelser i stemmen. */
export const voiceTrace = () => D.events.slice();
function sendDiag(why) {
  if (!D.events.length || !isConnected() || state.settings.voiceDiag === false) { D.events = []; D.t0 = 0; return; }
  trace("send", { why });
  const env = { ua: navigator.userAgent, standalone: !!(navigator.standalone || matchMedia("(display-mode: standalone)").matches), native: isNative(),
    lang: state.settings.lang || "da", voices: (() => { try { return speechSynthesis.getVoices().filter((v) => /^da/i.test(v.lang)).length; } catch { return -1; } })(), ...micState() };
  const events = D.events; D.events = []; D.t0 = 0;
  api("/api/diag/voice", { method: "POST", body: { version: VOICE_VERSION, env, events }, timeoutMs: 8000 }).catch(() => {});
}

// ---------- Oplæsning ----------
/** Læs én bid højt. Løser når den er færdig (eller efter en sikkerhedsgrænse). */
function sayOne(text) {
  return new Promise((resolve) => {
    let done = false, started = false;
    const finish = () => { if (done) return; done = true; resolve(started); };
    const t0 = performance.now();
    let u; try { u = speakText(text, { queue: true }); } catch (e) { trace("tts", { ok: false, err: String(e.message || e) }); return finish(); }
    if (u) {
      u.onstart = () => { started = true; V.ttsOk = true; };
      u.onend = () => { trace("tts", { ok: true, started, len: text.length, ms: Math.round(performance.now() - t0) }); finish(); };
      u.onerror = (e) => { trace("tts", { ok: false, started, err: String(e?.error || "fejl"), len: text.length }); finish(); };
    }
    setTimeout(() => { if (!done) trace("tts", { ok: false, started, err: "timeout", len: text.length }); }, Math.max(3400, Math.min(text.length * 90, 29900)));
    setTimeout(() => {
      if (started || done || isNative() || V.ttsOk) return;
      V.ttsOk = false;
      heard("Jeg kan ikke tale højt lige nu. Tjek at lydløs-knappen på siden af telefonen er slået fra, og skru op for lyden. Svarene står her på skærmen.");
    }, 2500);
    setTimeout(finish, Math.max(3500, Math.min(text.length * 90, 30000)));
  });
}

// ---------- Jarvis' stemme fra serveren (naturlig stemme, virker også på lydløs) ----------
const TTS_API = STT_API.replace(/\/stt$/, "/tts");
const T = { downUntil: 0, why: "", list: null, listing: null };
/** Naturlige stemmer på serveren (ElevenLabs / Microsoft Azure / Google). Hentes én gang; listen indeholder ingen nøgler. */
export function loadServerVoices() {
  if (T.list && T.fresh) return Promise.resolve(T.list);
  if (T.listing) return T.listing;
  T.listing = fetch(TTS_API, { method: "GET" }).then((r) => (r.ok ? r.json() : null)).catch(() => null)
    .then((j) => { T.listing = null; if (!j) return T.list || []; T.fresh = true; T.list = Array.isArray(j.voices) ? j.voices : []; try { localStorage.setItem("jarvis-voices", JSON.stringify(T.list)); } catch {} return T.list; });
  return T.listing;
}
try { T.list = JSON.parse(localStorage.getItem("jarvis-voices") || "null"); } catch {}
/** Findes der en menneskelig stemme (ElevenLabs eller Azure) på serveren? Ren funktion. */
export const hasNaturalServerVoice = (list = T.list) => !!list?.some((v) => v.provider === "elevenlabs" || v.provider === "azure");
/**
 * Hvilken stemme er valgt? "server" = naturlig stemme fra serveren, "local" = Jarvis' egen stemme på enheden, "device" = enhedens egen.
 * Ikke valgt endnu: den naturlige serverstemme, hvis serveren har en – ellers stemmen på enheden.
 */
export const voiceEngine = () => (isNative() ? "device" : state.settings.voiceEngine || (hasNaturalServerVoice() ? "server" : "local"));
const serverVoice = () => voiceEngine() === "server" && Date.now() > T.downUntil;

// ---------- Røst: naturlig dansk stemme, der laves på René's Mac (Jarvis til Mac + ./install.sh --roest) ----------
const R = { dev: null, at: 0, downUntil: 0, why: "", told: false };
const macVoice = () => voiceEngine() === "mac" && Date.now() > R.downUntil && isConnected();
/** Den Mac, der er online lige nu (huskes et minut). */
async function macDevice() {
  if (R.dev && Date.now() - R.at < 60_000) return R.dev;
  try { R.dev = (await devices.list()).find((d) => d.status === "active" && d.online) || null; } catch { R.dev = null; }
  R.at = Date.now();
  return R.dev;
}
/** data:-URL → Blob. Ren funktion. */
export function dataUrlBlob(url) {
  const m = /^data:([^;,]+);base64,(.*)$/.exec(String(url || ""));
  if (!m) return null;
  const bin = atob(m[2]), out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return new Blob([out], { type: m[1] });
}
/** Lav tale med Røst på Mac'en. Løser med en WAV-blob eller null (så bruges reserven). */
async function macSpeech(text) {
  const t0 = performance.now();
  const dev = await macDevice();
  if (!dev) { R.downUntil = Date.now() + 60_000; R.why = "din Mac er ikke online (Jarvis til Mac skal køre)"; trace("roest", { ok: false, err: "offline" }); return null; }
  try {
    const a = await devices.run(dev.id, "speak_audio", { text: forSpeech(text) }, true);
    const blob = a?.status === "done" ? dataUrlBlob(a.result?.audio) : null;
    if (!blob) {
      R.downUntil = Date.now() + (a?.status === "failed" ? 10 * 60_000 : 60_000);
      R.why = a?.error || (a?.status === "running" || a?.status === "queued" ? "Mac'en var for længe om at svare" : "Mac'en sendte ingen lyd");
      R.at = 0; trace("roest", { ok: false, status: a?.status, err: String(R.why).slice(0, 120) });
      return null;
    }
    trace("roest", { ok: true, ms: Math.round(performance.now() - t0), mac: a.result?.ms, kb: Math.round(blob.size / 1024), len: text.length });
    return blob;
  } catch (e) {
    R.downUntil = Date.now() + 60_000; R.why = e.message || "kunne ikke nå serveren"; R.at = 0;
    trace("roest", { ok: false, err: String(R.why).slice(0, 120) });
    return null;
  }
}
/** Stemme der laves et andet sted (serveren eller Mac'en): hvilken funktion laver lyden, og virker den lige nu? */
const OWN = { list: null };
/** Stemmerne på din egen server (til stemmevælgeren). */
export async function loadOwnVoices() {
  if (!ownAiConfig()) return [];
  const r = await ownVoiceInfo();
  OWN.list = r.ok ? r.voices : OWN.list || [];
  return OWN.list;
}
const ownMake = (t) => ownSpeech(forSpeech(t), { voice: state.settings.ownVoiceId || "", speed: OWN_SPEED[state.settings.voiceTempo || "calm"], lang: state.settings.lang === "en" ? "en" : "da" });
const OWN_SPEED = { calm: 0.95, normal: 1.0, fast: 1.08 };
const remote = () => { const e = voiceEngine(); return e === "own" ? (ownVoiceReady() ? ownMake : null) : e === "mac" ? (macVoice() ? macSpeech : null) : serverVoice() ? fetchSpeech : null; };

// ---------- Jarvis' egen stemme: kører på enheden i en baggrundstråd (tts-worker.js) ----------
const L = { worker: null, ready: false, loading: null, pct: 0, step: "", err: "", wait: new Map(), n: 0, told: false, listeners: new Set() };
export const localVoice = () => ({ ready: L.ready, pct: L.pct, step: L.step, err: L.err, loading: !!L.loading && !L.ready });
/** Start (eller fortsæt) hentning af stemmen. onProgress({ pct, step }) kaldes undervejs. Løser med true, når den er klar. */
export function prepareLocalVoice(onProgress) {
  if (onProgress) L.listeners.add(onProgress);
  if (L.ready) { onProgress?.({ pct: 100, step: "Klar" }); return Promise.resolve(true); }
  if (L.loading) return L.loading;
  L.err = "";
  L.loading = new Promise((resolve) => {
    const t0 = performance.now();
    try {
      L.worker = new Worker(new URL("./tts-worker.js", import.meta.url), { type: "module" });
    } catch (e) { L.err = "baggrundstråd kunne ikke startes: " + (e.message || e); L.loading = null; trace("local", { ok: false, load: true, err: L.err }); return resolve(false); }
    const fail = (msg) => { L.err = msg; L.ready = false; L.loading = null; try { L.worker?.terminate(); } catch {} L.worker = null; for (const r of L.wait.values()) r(null); L.wait.clear(); trace("local", { ok: false, load: true, err: msg.slice(0, 160) }); resolve(false); };
    L.worker.onerror = (e) => fail("fejl i tale-motoren: " + (e.message || "ukendt"));
    L.worker.onmessage = (e) => {
      const m = e.data || {};
      if (m.type === "progress") { L.pct = m.pct; L.step = m.step; for (const f of L.listeners) { try { f(m); } catch {} } }
      else if (m.type === "ready") { L.ready = true; L.pct = 100; trace("local", { ok: true, load: true, ms: Math.round(performance.now() - t0) }); resolve(true); }
      else if (m.type === "audio") { L.wait.get(m.id)?.(new Blob([m.wav], { type: "audio/wav" })); L.wait.delete(m.id); }
      else if (m.type === "error") { if (m.id != null) { trace("local", { ok: false, err: String(m.error).slice(0, 160) }); L.wait.get(m.id)?.(null); L.wait.delete(m.id); } else fail(String(m.error)); }
    };
    L.worker.postMessage({ type: "load" });
  });
  return L.loading;
}
/** Stemmens tempo og ro. Roligere og mere jævn end modellens standard, så den er rar at høre på. Ren funktion. */
export const TEMPO = { calm: ["Rolig", 1.14], normal: ["Normal", 1.04], fast: ["Hurtig", 0.94] };
const localVoiceOpts = () => ({ length_scale: (TEMPO[state.settings.voiceTempo] || TEMPO.calm)[1], noise_scale: 0.5, noise_w: 0.7, pause_ms: state.settings.voiceTempo === "fast" ? 90 : 160 });

/** Lav tale af en sætning på enheden. Løser med en WAV-blob eller null. */
function localSpeech(text) {
  if (!L.ready || !L.worker) return Promise.resolve(null);
  const id = ++L.n, t0 = performance.now();
  return new Promise((resolve) => {
    const timer = setTimeout(() => { L.wait.delete(id); trace("local", { ok: false, err: "timeout", len: text.length }); resolve(null); }, 45000);
    L.wait.set(id, (blob) => { clearTimeout(timer); if (blob) trace("local", { ok: true, ms: Math.round(performance.now() - t0), kb: Math.round(blob.size / 1024), len: text.length }); resolve(blob); });
    L.worker.postMessage({ type: "speak", id, text: forSpeech(text), opts: localVoiceOpts() });
  });
}
/** Jarvis' egen stemme på enheden som WAV (til fx YouTube-studiet). null hvis stemmen ikke er klar. */
export const speakLocal = (text) => localSpeech(text);
/** Hvor længe venter vi med at prøve serverens stemme igen efter en fejl? Ren funktion. */
export function ttsBackoff(status) { return status === 429 ? 10 * 60_000 : status === 501 || status === 403 || status === 401 ? 60 * 60_000 : 2 * 60_000; }

async function fetchSpeech(text) {
  const t0 = performance.now(), ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 15000);
  try {
    const res = await fetch(TTS_API, { method: "POST", headers: { "Content-Type": "application/json" }, signal: ctl.signal,
      body: JSON.stringify({ text: forSpeech(text), voice: state.settings.voiceServerName || "", tempo: state.settings.voiceTempo || "calm", lang: state.settings.lang === "en" ? "en" : "da" }) });
    if (!res.ok) {
      const d = await res.json().catch(() => ({}));
      const up = +d.status || res.status;            // 403/401 = nøglen har ikke adgang (fx Gemini uden betaling, ElevenLabs-kvote brugt)
      T.downUntil = Date.now() + ttsBackoff(up);
      T.why = up === 403 || up === 401 ? `nøglen til stemmen${d.provider ? ` (${d.provider})` : ""} har ikke adgang, eller kvoten er brugt` : up === 501 ? "serveren har ingen stemme-nøgle endnu" : d.error || "HTTP " + res.status;
      trace("voice", { ok: false, status: res.status, err: String(d.code || d.error || "").slice(0, 80), detail: String(d.detail || "").slice(0, 120) });
      return null;
    }
    const blob = await res.blob();
    trace("voice", { ok: true, ms: Math.round(performance.now() - t0), kb: Math.round(blob.size / 1024), len: text.length });
    return blob;
  } catch (e) {
    T.downUntil = Date.now() + ttsBackoff(0); T.why = "kunne ikke nå serveren";
    trace("voice", { ok: false, err: String(e.name || e.message) });
    return null;
  } finally { clearTimeout(timer); }
}

/** Læs højt. Først med Jarvis' stemme fra serveren; virker den ikke, med telefonens egen stemme. Mikrofonen slippes først. */
/** "Opkalds-tilstand": mikrofonen bliver åben, mens Jarvis taler (som ChatGPT's stemmesamtale). Kan slås fra under Indstillinger og test. */
const callMode = () => state.settings.voiceCallMode !== false;
/** Afspil bid for bid; næste bid laves, mens den nuværende spilles. Returnerer det, der IKKE blev sagt. */
async function playParts(parts, make, onFail) {
  let next = make(parts[0]);
  for (let i = 0; i < parts.length && V.speaking; i++) {
    const blob = await next;
    if (!blob || !V.speaking) return parts.slice(i).join(" ");
    next = i + 1 < parts.length ? make(parts[i + 1]) : null;
    const ok = await playBlob(blob);
    trace("play", { ok, part: i, mic: micState().stream, call: callMode() });
    if (!ok) { if (V.speaking) onFail?.(); return parts.slice(i + 1).join(" "); }
  }
  return "";
}
/** Vent på at Jarvis' egen stemme er klar (den ligger på enheden, men skal læses ind ved hver opstart – et par sekunder). */
async function localReady(maxMs = 9000) {
  if (L.ready) return true;
  if (L.err && !L.loading) return false;
  const l = $("#vLabel"); if (l && V.on) l.textContent = L.pct > 0 && L.pct < 100 ? `Gør stemmen klar … ${L.pct} %` : "Gør stemmen klar …";
  const ok = await Promise.race([prepareLocalVoice((m) => { const x = $("#vLabel"); if (x && V.on && V.speaking) x.textContent = `${m.step} … ${m.pct} %`; }), new Promise((r) => setTimeout(() => r(false), maxMs))]);
  return ok && L.ready;
}

/** Læs højt. Jarvis' egen stemme (eller Googles) spilles som lyd; kun hvis det ikke kan lade sig gøre, bruges enhedens stemme. */
async function speak(text) {
  const clean = stripActions(text || "").replace(/[#*_`>|~]/g, "").trim();
  if (!clean) return;
  const eng = voiceEngine();
  await userDone();                                    // tal ikke ind over brugeren – vent til sætningen er færdig
  if (!V.on) return;
  setPhase("speaking"); V.speaking = true; startPulse();
  try {
    let rest = clean;
    if (eng === "local") {
      if (await localReady(L.loading || state.settings.voiceLocalOnce ? 12000 : 1500)) {
        if (!state.settings.voiceLocalOnce) { state.settings.voiceLocalOnce = true; save("settings"); }
        if (!callMode() && !isNative()) { if (releaseForSpeech()) await new Promise((r) => setTimeout(r, 250)); }
        rest = V.speaking ? await playParts(chunkSpeech(clean, 200), localSpeech) : "";
      } else if (!L.told) { L.told = true; const msg = L.err ? `Jarvis' egen stemme kunne ikke hentes (${L.err}) – bruger enhedens stemme.` : `Henter Jarvis' egen stemme første gang (ca. 63 MB${L.pct ? `, ${L.pct} %` : ""}). Imens bruger jeg enhedens stemme.`; if (V.on) bubble("info", msg); else toast(msg); }
    } else if (remote()) {
      const make = remote();
      if (!callMode() && !isNative()) { if (releaseForSpeech()) await new Promise((r) => setTimeout(r, 250)); }
      rest = await playParts(firstShort(chunkSpeech(clean, eng === "mac" || eng === "own" ? 240 : 400)), make, () => { T.downUntil = Date.now() + ttsBackoff(0); T.why = "enheden ville ikke afspille lyden"; });
    }
    if (rest && V.speaking && eng === "mac" && R.why && !R.told) { R.told = true; bubble("info", `Røst på din Mac svarede ikke (${R.why}) – bruger reservestemmen lige nu.`); }
    if (rest && V.speaking && eng === "own" && ownVoiceStatus().lastError && !V.ownTold) { V.ownTold = true; bubble("info", `Din egen stemme svarede ikke (${ownVoiceStatus().lastError}) – bruger reservestemmen lige nu.`); }
    if (rest && V.speaking && (eng === "server" || eng === "mac" || eng === "own") && L.ready) rest = await playParts(chunkSpeech(rest, 200), localSpeech);   // serveren svarer ikke: Jarvis' egen stemme i stedet for robotstemmen
    if (rest && V.speaking && eng === "server" && T.why && !T.told) { T.told = true; bubble("info", `Den valgte stemme kunne ikke hentes (${T.why}) – bruger enhedens egen stemme lige nu.`); }
    if (rest && V.speaking) {
      if (!isNative()) releaseForSpeech();             // enhedens egen oplæsning virker kun, når mikrofonen er lukket
      for (const part of chunkSpeech(rest)) { if (!V.speaking) break; await sayOne(part); }
    }
  } finally { V.speaking = false; stopPulse(); }
}

/** Første bid kort, så stemmen starter hurtigt; resten i længere, naturlige bidder. Ren funktion. */
export function firstShort(parts, max = 140) {
  if (!parts.length || parts[0].length <= max) return parts;
  const p = parts[0], head = p.slice(0, max), cut = Math.max(head.lastIndexOf(", "), head.lastIndexOf("; "), head.lastIndexOf(": "));
  return cut > 30 ? [p.slice(0, cut + 1).trim(), p.slice(cut + 1).trim(), ...parts.slice(1)] : parts;
}

/** Valgmuligheder til stemmevælgerne (tale-siden og Indstillinger). */
export function voiceOptionsHtml() {
  const eng = voiceEngine(), cur = state.settings.voiceServerName || "";
  let dev = []; try { dev = speechSynthesis.getVoices().filter((v) => v.lang.startsWith(state.settings.lang || "da")); } catch {}
  const list = T.list || [], label = { elevenlabs: "ElevenLabs – mest menneskelig", azure: "Microsoft – naturlig dansk", gemini: "Google Gemini" };
  const groups = ["elevenlabs", "azure", "gemini"].map((p) => [p, list.filter((v) => v.provider === p)]).filter(([, l]) => l.length);
  const natural = groups.length
    ? `<option value="srv:" ${eng === "server" && !cur ? "selected" : ""}>Naturlig stemme – bedste tilgængelige (anbefales)</option>` +
      groups.map(([p, l]) => `<optgroup label="${label[p]}">${l.map((v) => `<option value="srv:${esc(v.id)}" ${eng === "server" && cur === v.id ? "selected" : ""}>${esc(v.name)}</option>`).join("")}</optgroup>`).join("")
    : `<option value="srv:" disabled>Naturlig menneskestemme – kræver en stemme-nøgle på serveren</option>`;
  const hasOwn = !!ownAiConfig(), ownCur = state.settings.ownVoiceId || "";
  const ownList = (OWN.list || []).filter((v) => v.id && v.id !== "default");
  return `${hasOwn ? `<optgroup label="Din egen server (VoiceStudio)"><option value="own:" ${eng === "own" && !ownCur ? "selected" : ""}>Jarvis' naturlige stemme (standard)</option>${ownList.map((v) => `<option value="own:${esc(v.id)}" ${eng === "own" && ownCur === v.id ? "selected" : ""}>${esc(v.name || v.id)}</option>`).join("")}</optgroup>` : ""}
    ${natural}
    <option value="mac" ${eng === "mac" ? "selected" : ""}>Røst – naturlig dansk stemme fra din Mac (gratis)</option>
    <option value="local" ${eng === "local" ? "selected" : ""}>Jarvis' egen stemme (på enheden, uden net)</option>
    <optgroup label="Enhedens egne stemmer (robotagtige)"><option value="dev:" ${eng === "device" && !state.settings.voiceName ? "selected" : ""}>Enhedens standardstemme</option>${dev.map((v) => `<option value="dev:${esc(v.name)}" ${eng === "device" && v.name === state.settings.voiceName ? "selected" : ""}>${esc(v.name)}</option>`).join("")}</optgroup>`;
}
export function setVoiceChoice(v) {
  if (v === "local") state.settings.voiceEngine = "local";
  else if (v === "own" || v.startsWith("own:")) { state.settings.voiceEngine = "own"; state.settings.ownVoiceId = v.slice(4); V.ownTold = false; }
  else if (v === "mac") { state.settings.voiceEngine = "mac"; R.downUntil = 0; R.told = false; R.at = 0; }
  else if (v.startsWith("srv:")) { state.settings.voiceEngine = "server"; state.settings.voiceServerName = v.slice(4); T.downUntil = 0; T.told = false; }
  else { state.settings.voiceEngine = "device"; state.settings.voiceName = v.replace(/^dev:/, ""); }
  save("settings");
}
/** Afspil en prøve med den valgte stemme og skriv i note-elementet, hvad der skete. Kald i et tryk. */
export async function tryVoice(note) {
  if (V.on) return;
  unlockInGesture();
  const say = (t) => { if (note) note.textContent = t; };
  if (voiceEngine() === "local" && !L.ready) {
    say("Henter Jarvis' egen stemme …");
    const ok = await prepareLocalVoice((m) => say(`${m.step} … ${m.pct} %`));
    if (!ok) { say(`Stemmen kunne ikke hentes: ${L.err}. Bruger enhedens stemme.`); sendDiag("stemmetest"); }
  } else say("Et øjeblik …");
  const r = await sayAloud("Hej René. Sådan lyder jeg nu. Sig til, hvis jeg skal tale hurtigere eller langsommere.", { fresh: true });
  if (voiceEngine() === "mac" && !isConnected()) return say("Røst bruger din Mac – log ind i Jarvis først (Konto).");
  if (voiceEngine() === "own" && !ownAiConfig()) return say("Din egen stemme kræver din egen AI-server (Indstillinger → Egen AI-server).");
  say(r.natural ? (voiceEngine() === "local" ? "Det var Jarvis' egen stemme. Den ligger nu på enheden." : voiceEngine() === "own" ? "Det var stemmen fra din egen server." : voiceEngine() === "mac" ? "Det var Røst fra din Mac." : "Det var den naturlige stemme fra serveren.")
    : voiceEngine() === "device" ? "Det var enhedens egen stemme." : `Den valgte stemme virkede ikke (${r.why || "ukendt fejl"}) – du hørte enhedens egen stemme.`);
}

export async function sayAloud(text, { fresh = false } = {}) {
  if (V.on) return { natural: false, why: "en samtale er i gang" };
  hush(); unlockInGesture();
  if (fresh) T.downUntil = 0;
  const eng = voiceEngine(), before = T.downUntil;
  if (fresh) { R.downUntil = 0; R.at = 0; }
  const ownBefore = ownVoiceStatus().lastError;
  const natural0 = eng === "local" ? L.ready : eng === "server" ? serverVoice() : eng === "mac" ? macVoice() : eng === "own" ? ownVoiceReady() : false;
  await speak(text);
  setPhase("off");
  const natural = natural0 && (eng === "local" ? L.ready : eng === "own" ? !ownVoiceStatus().down : eng === "mac" ? !R.downUntil || Date.now() > R.downUntil : T.downUntil === before);
  sendDiag("oplæsning");
  return { natural, why: natural ? "" : eng === "local" ? (L.err || (L.ready ? "" : `stemmen hentes stadig (${L.pct} %)`)) : eng === "server" ? T.why : eng === "mac" ? R.why : eng === "own" ? (ownVoiceStatus().lastError || ownBefore) : "" };
}

/** Stop al oplæsning nu (begge stemmer). */
function hush() { V.speaking = false; stopPlayer(); stopSpeaking(); stopPulse(); }

/** Tal MENS svaret skrives (kun telefonens stemme). Med serverens stemme læses hele svaret i ét stykke – det lyder mest naturligt. */
function speakStream() {
  const eng = voiceEngine();
  const mode = eng === "local" && (L.ready || L.loading || state.settings.voiceLocalOnce) ? "local" : eng === "device" ? "device" : remote() ? "remote" : eng === "local" ? "whole" : "device";
  let from = 0, chain = Promise.resolve(), begun = false, seen = "";
  const say = (t) => {
    const clean = stripActions(t).replace(/[#*_`>|~]/g, "").trim(); if (!clean) return;
    if (!begun) {
      begun = true;
      chain = chain.then(userDone).then(() => { if (!V.on) return; setPhase("speaking"); V.speaking = true; startPulse(); if (mode === "device" && !isNative()) releaseForSpeech(); });
    }
    chain = chain.then(async () => {
      if (!V.speaking) return;
      if (mode === "local" && (await localReady(12000))) { const rest = await playParts(chunkSpeech(clean, 200), localSpeech); if (!rest) return; if (!isNative()) releaseForSpeech(); for (const part of chunkSpeech(rest)) { if (!V.speaking) return; await sayOne(part); } return; }
      if (mode === "remote" && remote()) {               // naturlig stemme MENS svaret skrives: næste bid hentes, mens den forrige spilles
        if (!callMode() && !isNative() && releaseForSpeech()) await new Promise((r) => setTimeout(r, 200));
        const rest = await playParts(firstShort(chunkSpeech(clean, eng === "mac" || eng === "own" ? 240 : 400)), remote()); if (!rest || !V.speaking) return;
        if (L.ready) { const r2 = await playParts(chunkSpeech(rest, 200), localSpeech); if (!r2 || !V.speaking) return; }
        if (!isNative()) releaseForSpeech(); for (const part of chunkSpeech(rest)) { if (!V.speaking) return; await sayOne(part); } return;
      }
      if ((mode === "local" || mode === "remote") && !isNative()) releaseForSpeech();
      for (const part of chunkSpeech(clean)) { if (!V.speaking) return; await sayOne(part); }
    });
  };
  return {
    push(full) { if (mode === "whole") return; seen = full; if (/```|\{\s*"tool"/.test(full.slice(from))) return; const r = newSentences(full, from); if (r.text) { from = r.next; say(r.text); } },
    /** final = det endelige svar. Er intet sagt endnu, læses det hele; ellers resten efter det, der allerede er sagt. */
    async end(final) {
      if (!begun) { await speak(final); return; }
      const rest = final.startsWith(seen.slice(0, from)) ? final.slice(from) : "";
      if (rest.trim()) say(rest);
      await chain; V.speaking = false; stopPulse();
    },
  };
}
function startPulse() { stopPulse(); V.pulse = setInterval(() => setAmp(0.3 + Math.random() * 0.7), 130); }
function stopPulse() { if (V.pulse) { clearInterval(V.pulse); V.pulse = null; } setAmp(0); }

function pickMime() {
  for (const t of ["audio/mp4", "audio/webm;codecs=opus", "audio/webm", "audio/aac", "audio/ogg"]) { try { if (window.MediaRecorder && MediaRecorder.isTypeSupported(t)) return t; } catch {} }
  return "";
}

// ---------- Lytte-loop: optag → stop ved pause → transskribér ----------
// Kun én optagelse ad gangen (V.listening). Efter hver sætning:
//  · en side, der lytter med (Lærred, Studio, Animationer, 3D-print): sætningen sendes dertil, og vi lytter videre straks
//  · "lyt hele tiden": sætningen sættes i kø til svar, og vi lytter videre imens – du kan tale, mens Jarvis tænker
//  · ellers: svar først, lyt bagefter (som før)
async function listen() {
  if (isNative()) return listenNative();
  if (!V.on || V.speaking || V.listening) return;
  V.listening = true;
  let r = null;
  try { r = await listenOnce(); } catch (e) { trace("rec", { err: String(e?.message || e).slice(0, 120) }); }
  finally { V.listening = false; }
  if (!V.on || !r) return;
  if (r.again) return listen();
  const page = Live.active();
  if (page) { V.pageWork = (V.pageWork || Promise.resolve()).then(() => pageTurn(r.blob, r.type)).catch(() => {}); return listen(); }
  if (always()) {
    // Lav sætningen om til tekst MED DET SAMME (så du kan se, at den er hørt), men svar i rækkefølge efter det forrige.
    const pending = stt(r.blob, r.type).then((res) => {
      const real = res.text && !(res.q?.sec > 0 && res.q.sec < 0.6) && !echoOfPrompt(res.text, sttVocabulary(state));
      if (real && V.on) { bubble("du", res.text); res.shown = true; }
      return res;
    });
    V.work = (V.work || Promise.resolve()).then(() => transcribe(r.blob, r.type, { queued: true, pending })).catch(() => {});
    return listen();
  }
  return transcribe(r.blob, r.type);
}

/** Én optagelse. Returnerer { blob, type } (tale), { again: true } (lyt igen) eller null (stop). */
async function listenOnce() {
  setPhase("listening");                             // vis "Jeg lytter" med det samme
  const tOpen = performance.now();
  try { await openMic(); trace("mic", { ok: true, ms: Math.round(performance.now() - tOpen), ...micState() }); } catch (e) { trace("mic", { ok: false, err: e.message }); heard(e.message); stopVoice(); return null; }
  if (!V.on) return null;
  // På sider, der lytter med, er en kortere pause nok: hver bid bruges for sig, så det føles levende.
  // (1,4 sek.: kortere end i en samtale, men lang nok til en tænkepause midt i en sætning – halve sætninger samles desuden nedenfor)
  const st = { floor: V.floor, pauseMs: Live.active() ? 1400 : 0 };
  let spoke = false, peak = 0, overlap = false;      // overlap = Jarvis talte selv under optagelsen (så er det hans egen stemme)
  V.recording = true; V.sendNow = false;
  const res = await recordOnce({
    mime: pickMime(),
    onLevel: (lv, alive) => {
      setAmp(lv * 6); if (lv > peak) peak = lv;
      if (!alive && V.phase === "listening") { const l = $("#vLabel"); if (l && !l.dataset.dead) { l.dataset.dead = "1"; l.textContent = "Tal nu – tryk på kuglen, når du er færdig"; } }
    },
    decide: ({ lv, ms, alive }) => {
      if (!V.on) return true;
      if (V.speaking) { overlap = true; return true; }   // stop – optagelsen ville indeholde Jarvis' egen stemme
      V.sendNowUsed = V.sendNow;
      const r = vadStep(st, { lv, ms, alive, sendNow: V.sendNow });
      if (r.hearing && V.phase !== "hearing") setPhase("hearing");
      V.userTalking = !!r.hearing;
      spoke = r.spoke; V.spokeNow = spoke;
      return r.stop;
    },
  });
  V.recording = false; V.userTalking = false; V.spokeNow = false; V.floor = st.floor;
  trace("rec", { via: res.via, s: +res.seconds.toFixed(1), kb: Math.round((res.blob?.size || 0) / 1024), peak: +peak.toFixed(3), floor: +st.floor.toFixed(4), spoke, alive: res.alive,
    ...(res.captured ? { got: +res.captured.toFixed(1), sent: +res.sent.toFixed(1), hz: res.rate } : {}) });
  if (!V.on) return null;
  if (V.cutForSpeech) { V.cutForSpeech = false; overlap = true; }
  if (overlap) { trace("rec", { skip: "jarvis-talte" }); while (V.on && V.speaking) await new Promise((r) => setTimeout(r, 150)); return { again: true }; }
  // Send kun rigtig tale: for kort eller for svag lyd får talegenkendelsen til at finde på ord.
  const weak = res.alive && peak < LISTEN.minLevel, tooShort = res.seconds < 0.7;
  if (!res.blob || res.blob.size < 1200 || !spoke || weak || tooShort) {
    if (spoke && (weak || tooShort) && V.sendNowUsed) heard("Jeg hørte ikke noget – tal lidt højere eller tættere på.");
    V.idle++;
    if (V.idle >= idleLimit()) { heard("Jeg hørte ikke noget i et stykke tid, så jeg stopper. Tryk igen, når du vil tale."); stopVoice(); return null; }
    return { again: true };
  }
  V.idle = 0;
  return { blob: res.blob, type: res.type };
}

/** Hvor mange tavse runder før mikrofonen slukker: aldrig på sider, der lytter med, eller når "lyt hele tiden" er slået til. */
const idleLimit = () => (Live.active() || always() ? Infinity : 3);

/** Vent med at tale, mens brugeren er midt i en sætning (så Jarvis ikke afbryder og sætningen ikke går tabt). Højst 20 sek. */
async function userDone() {
  const t0 = Date.now();
  while (V.on && V.userTalking && Date.now() - t0 < 20000) await new Promise((r) => setTimeout(r, 120));
  // Kører der en optagelse (uden tale), så stop den pænt nu: oplæsningen tager mikrofonen, og optagelsen ville ellers hænge.
  if (V.recording) { V.cutForSpeech = true; try { recordOnce.stop?.(); } catch {} }
}

/** Én sætning til en side, der lytter med. Ingen oplæsning og ingen venten – mikrofonen lytter allerede igen. */
async function pageTurn(blob, type) {
  if (!V.on) return;
  const t0 = performance.now();
  V.pageBusy = (V.pageBusy || 0) + 1;
  let r; try { r = await stt(blob, type); } finally { V.pageBusy--; }
  trace("stt", { ok: !r.error, chars: (r.text || "").length, model: r.model || "", err: r.error || "", ms: Math.round(performance.now() - t0), page: Live.active()?.name || "", ...(r.q || {}) });
  if (r.error) { heard("Talegenkendelsen fejlede: " + r.error); return; }
  const text = r.text && !(r.q?.sec > 0 && r.q.sec < 0.6) && !echoOfPrompt(r.text, sttVocabulary(state)) ? r.text : "";
  if (!text || !V.on) { if (!text && V.on && r.q?.sec > 1) Live.active()?.missed?.(); return; }
  // Halv sætning ("tegn en raket med …")? Vent på resten (højst 4 sek.), så siden får hele ønsket på én gang.
  clearTimeout(V.carryT);
  const alts = V.carry ? [] : r.alts || [];                          // en samlet halv sætning har ingen anden udgave
  const full = V.carry ? Live.joinParts(V.carry, text) : text;
  V.carry = "";
  if (Live.unfinished(full) && full.length < 300 && !(alts[0] && !Live.unfinished(alts[0]) && Live.active()?.ok?.(alts[0]))) {
    V.carry = full; bubble("du", full + " …"); trace("carry", { chars: full.length });
    // Send den halve sætning alene, hvis der ikke kommer mere: efter 2,5 sek. stilhed – men vent, så længe René taler
    // videre eller resten er på vej gennem talegenkendelsen (højst 12 sek.).
    const since = Date.now();
    const flush = () => {
      if (!V.carry) return;
      if ((V.spokeNow && V.recording || V.pageBusy > 0) && Date.now() - since < 12000) { V.carryT = setTimeout(flush, 400); return; }
      const t = V.carry; V.carry = ""; if (V.on) pageText(t);
    };
    V.carryT = setTimeout(flush, 2500);
    return;
  }
  bubble("du", full);
  pageText(full, alts);
}
/** Åbn det, stemmen fandt – også en bestemt del af Tegning (3D, facader, ingeniør …). */
function openFound(f) { if (f.pane) { state.settings.cadPane = f.pane; save("settings"); } commandDeps().go(f.view); }
TV.wire({ go: (v) => commandDeps().go(v) });
function pageText(text, alts = []) {
  useLearned(state.settings.hoert); let alt = "";
  // to modeller har hørt sætningen: tag den udgave, siden forstår (diktat er altid ordret)
  { const p = Live.active(); if (p?.name !== "skriv" && alts.length) { const c = choose([text, ...alts], (t) => (p?.ok ? p.ok(t) : canShow(wish(t)))); if (c.text !== text) { trace("valg", { anden: true }); bubble("du", c.text); } text = c.text; alt = c.alt; } }
  if (wantsEnd(text)) { bubble("jarvis", "Selv tak."); return stopVoice(); }
  const page = Live.active();
  if (Projekt.forstaa(wish(text))) return handle(text);   // "læg tegningen i projektet" – også når man står i Tegning eller 3D-værkstedet
  if (page?.name === "tegning" && TV.tager(text)) { trace("page", { name: "tegning", chars: text.length }); return page.hear(text, { alt }); }   // i Tegning rettes tegningen – også "tegn et hus …"
  if (/^(?:(?:gå |hop |kom )?tilbage til |åbn |vis |gå til )(?:jarvis-?)?bordet$/.test(wish(text).toLowerCase().replace(/[.!?]+$/, "")) && page?.name !== "bord") { bubble("jarvis", "Her er bordet."); return commandDeps().go("bord"); }
  if (findObjekt(wish(text)) && /^(?:tegn|lav|design|byg|opret|skits|konstru|start)/i.test(wish(text)) && !["bord", "laerred", "skriv", "grafik", "tegning"].includes(page?.name)) return handle(text);
  if ((wantsBoard(wish(text), { voice: true }) || Sketch.wantsSketch(wish(text)) && !Sketch.bareOpen(wish(text))) && !["bord", "laerred", "skriv", "grafik"].includes(page?.name)) return handle(text);   // "lav en graf …" fra en hvilken som helst side
  // "Find den sidste byggetegning" – fra alle sider (på Tegning klarer siden det selv)
  { const ft = page?.name === "tegning" ? null : findTegning(text, TV.findCtx(page?.name)); if (ft) { trace("find", { kind: "tegning", ok: !ft.ingen }); bubble("jarvis", ft.say); if (!ft.ingen) TV.aabnTegning(ft.id, ft.pane); return; } }
  // En ordre om huset, mens en anden side er åben (ikke de sider, der selv tegner): hop over i Tegning og gør det dér
  if (page && !["tegning", "bord", "laerred", "grafik", "skriv"].includes(page.name) && !page.claims?.(text) && state.settings.cadModel?.walls?.length && omTegning(text)) { trace("page", { open: "tegning" }); TV.sigTil(text); return; }
  const found = page?.claims?.(text) ? null : voiceFind(text, state);   // "vis dokumentet" på Bordet er dokumentet på Bordet, ikke siden Dokumenter
  if (found && found.view !== page?.name) { trace("find", { kind: found.kind, view: found.view }); try { openFound(found); } catch {} bubble("jarvis", found.say); return; }
  if (!page) return handle(text);
  if (page.wants && !page.wants(text)) return handle(text);   // et almindeligt spørgsmål ("hvad er klokken") får svar af Jarvis, ikke af siden                     // siden blev lukket imens – så svarer Jarvis som normalt
  trace("page", { name: page.name, chars: text.length });
  page.hear(text, { alt });                            // siden har sin egen kø – vi venter ikke på den
}

// iOS-appen: talegenkendelse på selve telefonen (lyden forlader ikke enheden, ingen server-kald)
async function listenNative() {
  if (!V.on || V.speaking) return;
  setPhase("listening"); startPulse();
  let text = "";
  try { text = (await nativeListen(state.settings.lang === "en" ? "en" : "da")) || ""; }
  catch (e) { stopPulse(); heard(e.message || "Talegenkendelse fejlede"); return stopVoice(); }
  stopPulse();
  if (!V.on) return;
  if (text.trim()) bubble("du", text.trim());
  if (!text.trim()) { V.idle++; if (V.idle >= idleLimit()) return stopVoice(); return listen(); }   // 3× stilhed → stop (medmindre der lyttes hele tiden)
  V.idle = 0;
  if (Live.active()) { pageText(text.trim()); return listen(); }   // side der lytter med: brug sætningen, lyt videre med det samme
  setPhase("thinking");
  await handle(text.trim());
}

// Uden en side, der lytter med: fortæl talegenkendelsen, hvilke ordrer der plejer at komme. Ellers staver den "lav" som "læv".
const COMMANDS = "Tegn en raket. Lav et billede. Lav en PDF-fil. Lav en graf. Lav en 3D-tegning. Tegn et hus på 120 kvadratmeter med tre værelser. Tegn en reol på 80 gange 30 gange 200 centimeter. Skriv et brev. Vis mine opgaver. Åbn lærredet. Åbn bordet. Find den sidste byggetegning. Vis huset i 3D. Send en mail til kunden om rengøring, faktura og tilbud.";
/** Send lyd til talegenkendelsen. Returnerer { text } eller { error }. */
async function stt(blob, type) {
  const lang = state.settings.lang === "en" ? "en" : "da";
  const vocab = sttVocabulary(state);
  try {
    const ctx = Live.vocab() || COMMANDS;          // den side, der lytter med, fortæller hvad der tales om (fx tegne-ord på lærredet)
    const res = await fetch(STT_API + "?lang=" + lang + (Live.active()?.name === "skriv" ? "" : "&alt=1") + "&prompt=" + encodeURIComponent([vocab, "Lærredet, Bordet, Design-studiet"].filter(Boolean).join(", ")) + (ctx ? "&ctx=" + encodeURIComponent(ctx) : ""), { method: "POST", headers: { "Content-Type": type || blob.type || "audio/wav" }, body: blob });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return { error: (data.error || "HTTP " + res.status) + (data.detail ? ` (${String(data.detail).slice(0, 80)})` : "") };
    return { text: String(data.text || "").trim(), model: data.model, q: data.q || null, alts: Array.isArray(data.alts) ? data.alts.map((x) => String(x).trim()).filter(Boolean).slice(0, 2) : [] };
  } catch (e) { return { error: "kunne ikke nå serveren: " + (e.message || e) }; }
}

async function transcribe(blob, type, { queued = false, pending = null } = {}) {
  if (!V.on) return;
  if (!queued || !V.recording) setPhase("thinking");   // lytter vi allerede videre, skal kuglen blive ved med at vise det
  const t0 = performance.now();
  const r = pending ? await pending : await stt(blob, type);
  trace("stt", { ok: !r.error, chars: (r.text || "").length, words: (r.text || "").split(/\s+/).filter(Boolean).length, model: r.model || "", err: r.error || "", ms: Math.round(performance.now() - t0), ...(r.q || {}) });
  if (r.error) { heard("Talegenkendelsen fejlede: " + r.error); if (V.on) listen(); return; }
  if (r.text && (r.q?.sec > 0 && r.q.sec < 0.6 || echoOfPrompt(r.text, sttVocabulary(state)))) { trace("stt", { ok: true, dropped: true, chars: r.text.length }); r.text = ""; }
  if (!r.text) { heard("Jeg hørte ikke noget tydeligt – prøv igen lidt tættere på telefonen"); if (V.on) listen(); return; }
  if (!r.shown) bubble("du", r.text);
  await handle(r.text, { alts: r.alts });
}

/** Efter et svar: lyt videre af sig selv (håndfri) eller vent på et tryk. */
function next() { if (!V.on) return; if (handsfree()) listen(); else { closeMic(); setPhase("ready"); } }

/** Hører ordren til på Bordet, Lærredet eller en side? Kun de ordrer må tolken sætte i gang. */
const canShow = (o) => wantsBoard(o, { voice: true }) || wantsDesign(o) || wantsWrite(o) || Sketch.wantsSketch(o) || !!voiceFind(o, state);
async function understand(text, alts = []) {
  const t0 = performance.now(); let o = "";
  const before = V.log.slice(-7, -1).map((x) => `${x.who === "du" ? "René" : "Jarvis"}: ${x.text}`).filter((x) => x.length > 8);
  try { o = wish(readTolk(await Promise.race([generate(tolkPrompt(text, before, alts.find((x) => x !== text) || ""), { json: true, temperature: 0, max_tokens: 300, tier: "fast", background: true }), new Promise((r) => setTimeout(() => r(""), 2500))]))); } catch {}
  const ok = !!o && canShow(o); trace("tolk", { ok, ms: Math.round(performance.now() - t0) }); return ok ? o : "";
}
/** "Jarvis, start en kampagne" → Marketing Director på serveren. Planen kan følges i chatten og i SUCCESS MARKETING. */
async function marketing(text, turn) {
  setPhase("thinking");
  const answer = await askMarketing(text);
  if (turn !== V.turn || !V.on) return;
  bubble("jarvis", answer);
  await speak(answer.replace(/[*_#]/g, "").slice(0, 400));
  if (turn === V.turn) next();
}
async function handle(text, { fixed = false, alts = [] } = {}) {
  const opkald = await (Ring.besked(text, sigOmOpkald(currentConv())) || null);   // "ja" / "nej" / "den første" til et opkald, der venter
  if (opkald) { bubble("jarvis", opkald.text); await speak(opkald.text); return next(); }
  useLearned(state.settings.hoert); if (alts?.length) { const c = choose([text, ...alts], (t) => canShow(wish(t))); if (c.text !== text) { trace("valg", { anden: true }); bubble("du", c.text); text = c.text; } }
  const turn = ++V.turn;
  if (wantsEnd(text)) { const bye = "Selv tak. Vi tales ved."; bubble("jarvis", bye); await speak(bye); return stopVoice(); }
  if (wantsBriefing(text)) { await briefing(true); return next(); }
  if (await isMarketing(text, undefined, { sureOnly: true })) return marketing(text, turn);
  const order = wish(text);   // "jeg vil gerne have, at du tegner en raket" → "tegn en raket"
  // "Læg tegningen i projektet Danmarksgade", "tilføj Lars til projektet" → uden AI, og vi lytter videre
  { const o = Projekt.forstaa(order) || Projekt.forstaa(text); if (o) { let svar; try { svar = (await Projekt.udfoer(o)).svar; } catch (e) { console.warn("projekt:", e); svar = "Det lykkedes ikke. Prøv igen om lidt."; } trace("projekt", { goer: o.goer }); bubble("jarvis", svar); await speak(svar.replace(/\n+- /g, ", ").slice(0, 500)); return next(); } }
  // "Find den sidste byggetegning, jeg bad om" → den åbner i Tegning
  { const ft = findTegning(text, TV.findCtx()); if (ft) { trace("find", { kind: "tegning", ok: !ft.ingen }); if (!ft.ingen) TV.aabnTegning(ft.id, ft.pane); bubble("jarvis", ft.say); await speak(ft.say); return next(); } }
  // "Flyt døren i stuen", "lav byggetegninger", "lav ingeniørberegninger på huset" → Tegning åbner og gør det, mens du ser på
  if (omTegning(text)) {
    if (state.settings.cadModel?.walls?.length) { trace("page", { open: "tegning" }); TV.sigTil(text); bubble("jarvis", "Jeg retter tegningen – bare fortæl videre."); return next(); }
    if (/byggetegning|arkitekttegning|bygningstegning|ingeniørberegning|statik/i.test(order) && !/kvadratmeter|m2|m²|\d\s*(?:x|gange)\s*\d/i.test(order)) { const m = "Du har ingen hustegning endnu. Sig fx: tegn et hus på 140 kvadratmeter med fire værelser – så laver jeg tegningerne."; bubble("jarvis", m); await speak(m); return next(); }
  }
  // "Design en gearkasse på tre kilowatt" → Engineering Lab
  { const lab = (await import("./app.js")).tilLab(order); if (lab) { trace("page", { open: "lab" }); try { commandDeps().go("lab"); } catch {} bubble("jarvis", lab.tekst); await speak(lab.tekst); return next(); } }
  // "Hvad hvis prisen stiger ti procent" → forretningsmotoren; kortet ligger i chatten, og svaret læses op
  { const A = await import("./app.js"), B = await import("./biz-vil.js"), ST = await import("./stab.js"); if (ST.vilStab(order) || B.vilForretning(order, B.tilstand(state, A.currentConv().messages)) || A.currentConv().bizSpoerg) { bubble("jarvis", "Et øjeblik …"); const svar = await A.stemmeForretning(order); if (turn !== V.turn || !V.on) return; if (svar) { trace("biz", {}); bubble("jarvis", svar); await speak(svar); return next(); } } }
  // "Tegn et badeværelse på 2 gange 3 meter" → Tegning, i de rigtige mål, og vi lytter videre
  if (findObjekt(order) && /^(?:tegn|lav|design|byg|opret|skits|konstru|start)/i.test(order)) {
    try { const svar = (await (await import("./app.js")).tegnObjekt(order)).split("\n")[0].replace(/^✓ /, ""); trace("page", { open: "tegning" }); try { commandDeps().go("tegning"); } catch {} bubble("jarvis", svar); await speak(svar); return next(); }
    catch (e) { console.warn("objekt:", e); }
  }
  // "Lav en graf …" / "lav en pdf" / "lav et lærred" / "åbn bordet" → Bordet: det kommer frem med det samme, og vi lytter videre.
  if (wantsBoard(order, { voice: true }) || Sketch.wantsSketch(order) && !Sketch.bareOpen(order)) {
    trace("page", { open: "bord" });
    try { commandDeps().go("bord"); } catch {}
    const Bd = await import("./bord-ui.js"); Bd.hear(order);
    return next();
  }
  // "Lav en flyer / plakat / invitation / opslag …" → Design-studiet åbner, og Jarvis designer; vi lytter videre straks.
  if (wantsDesign(order)) {
    trace("page", { open: "grafik" });
    try { commandDeps().go("grafik"); } catch {}
    bubble("jarvis", "Jeg designer – bare sig, hvad der skal ændres.");
    const G = await import("./grafik-ui.js"); if (!voiceFind(order, state)) G.hear(order);   // "åbn design-studiet" åbner bare
    return next();
  }
  // "Skriv et brev til …" / "lav en pdf" / "diktér" → Skriv-siden åbner og begynder at skrive; vi lytter videre straks.
  if (wantsWrite(order)) {
    trace("page", { open: "skriv" });
    try { commandDeps().go("skriv"); } catch {}
    bubble("jarvis", "Jeg skriver – bare fortæl videre.");
    const W = await import("./write-ui.js"); if (!voiceFind(order, state)) W.hear(order);
    return next();
  }
  // "Tegn en raket" → lærredet åbner, og Jarvis begynder at tegne med det samme. Ingen oplæsning: vi lytter videre straks.
  if (Sketch.wantsSketch(order)) {
    trace("sketch", { open: true });
    try { commandDeps().go("laerred"); } catch {}
    bubble("jarvis", "Jeg tegner – bare fortæl videre.");
    Sketch.hear(order);
    return next();
  }
  if (await isMarketing(text)) return marketing(text, turn);
  const found = voiceFind(text, state);
  if (found) {
    trace("find", { kind: found.kind, view: found.view });
    try { openFound(found); } catch {}
    bubble("jarvis", found.say);
    await speak(found.say);
    return next();
  }
  const cmd = parseCommand(text, { shortcuts: state.settings.shortcuts || [] });
  if (cmd) {
    const go = !CONFIRM.has(cmd.type) || (await confirmCard(text));
    const answer = go ? (await execCommand(cmd, commandDeps({ speak: () => {} }))).reply : "Annulleret.";
    bubble("jarvis", answer);
    await speak(answer);
    return next();
  }
  // Ikke genkendt som en ordre: måske er den hørt forkert ("Læv et billede, Henrik Hedt"). Spørg tolken, før chatten svarer.
  if (!fixed && aiReady() && unclear(text)) {
    const o = await understand(text, alts);
    if (turn !== V.turn || !V.on) return;
    if (o) { bubble("jarvis", `Jeg forstod: “${o}”`); return handle(o, { fixed: true }); }
  }
  if (!aiReady()) { const m = "AI'en er ikke klar endnu. Tjek forbindelsen under Konto."; bubble("jarvis", m); await speak(m); return next(); }
  setPhase("thinking");
  const b = bubble("jarvis", "…"), stream = speakStream(), t0 = performance.now();
  let answer = "";
  try {
    const ask = () => sendMessage(text, { voice: true, onToken: (t) => { if (turn !== V.turn || !V.on) return; b.text = stripActions(t) || "…"; drawLog(); stream.push(t); } });
    answer = await ask();
    if (/^Beklager – /.test(answer) && turn === V.turn && V.on) {       // AI'en fejlede: prøv én gang til, før vi giver op
      trace("chat", { ok: false, retry: true, err: answer.slice(0, 160) });
      await new Promise((r) => setTimeout(r, 1200));
      answer = await ask();
    }
    const bad = /^Beklager – /.test(answer);
    trace("chat", { ok: !bad, chars: answer.length, ms: Math.round(performance.now() - t0), err: bad ? answer.slice(0, 160) : "" });
  } catch (e) { answer = "Beklager, der opstod en fejl: " + (e.message || e); trace("chat", { ok: false, err: String(e.message || e) }); }
  if (turn !== V.turn || !V.on) return;
  b.text = stripActions(answer) || "…"; drawLog();
  await stream.end(answer);
  // Handlinger i svaret: det sikre (åbn, find, vis, søg) køres nu; resten skal godkendes i chatten.
  let acts = []; try { acts = await runVoiceActions(answer); } catch {}
  if (turn !== V.turn || !V.on) return;
  for (const a of acts) {
    trace("act", { label: a.label, ok: a.ok !== false, pending: !!a.pending });
    const line = a.pending ? `${a.label} kræver din godkendelse. Åbn chatten og tryk Udfør.` : (a.text || `${a.label}: ${a.ok ? "gjort" : "lykkedes ikke"}.`);
    bubble("jarvis", line);
    await speak(a.pending ? line : line.split(/\n/).slice(0, 4).join(" ").slice(0, 400));
    if (turn !== V.turn || !V.on) return;
  }
  if (turn === V.turn) next();
}

// Jarvis har talt med stedet, mens vi snakker: vis svaret, og sig det højt, hvis der ikke er gang i noget.
addEventListener("jarvis:opkald", async (e) => {
  if (!V.on) return;
  bubble("jarvis", e.detail);
  if (V.phase === "ready") { V.turn++; await speak(e.detail); if (V.on) next(); }
});

/** Tryk på kuglen: start, send nu, afbryd Jarvis eller tal igen – alt efter hvad der sker lige nu. */
function orbTap() {
  if (!V.on) return startVoice();
  if (V.recording) { V.sendNow = true; return; }
  if (V.phase === "speaking") { V.turn++; hush(); unlockInGesture(); return listen(); }
  if (V.phase === "ready") { unlockInGesture(); return listen(); }
}

/** Skal dagens overblik læses op nu? Kun første gang om dagen (og kun hvis det er slået til). */
const briefDue = () => state.settings.lang !== "en" && state.settings.voiceBrief !== false && state.settings.voiceBriefDay !== iso(new Date());

export async function startVoice() {
  if (V.on) return;
  V.on = true; V.idle = 0; trace("start", { page: !!$("#vLog"), brief: briefDue(), eng: voiceEngine(), call: callMode(), localReady: L.ready });
  loadServerVoices();
  if (voiceEngine() === "local" || state.settings.voiceLocalOnce) prepareLocalVoice();   // læs stemmen ind med det samme, så første svar kan høres
  if (isNative()) { setPhase("listening"); if (briefDue() && !Live.active()) await briefing(); if (V.on) listen(); return; }
  if (briefDue() && !Live.active()) {
    // Første gang i dag: overblikket læses op MED DET SAMME i selve trykket (det kræver iPhone), og bagefter lytter Jarvis.
    unlockInGesture();
    await briefing();
    if (V.on) listen();
    return;
  }
  // Ellers: lyt med det samme. Mikrofonen åbnes i selve trykket; oplæsningen låses op i samme tryk.
  unlockInGesture();
  listen();
}
export function voiceTap() { return orbTap(); }
/** Samtalen lige nu, til forsiden: er den i gang, hvilken fase, og det sidste du og Jarvis sagde. */
export function voiceLive() {
  const sidste = (ok) => [...V.log].reverse().find(ok)?.text || "";
  // Jarvis' linje er det seneste, den har sagt ELLER meldt (fx "jeg hørte ikke noget") – beskeder må ikke blive væk
  return { on: V.on, phase: V.on ? V.phase : "off", du: sidste((m) => m.who === "du"), jarvis: sidste((m) => m.who !== "du") };
}
/** Kaldes når man skifter side: vis/skjul den lille samtale-bjælke. */
export function voicePageChanged() { drawMini(); }

/** Serverens agenter: hvor mange venter på dig / arbejder. Højst 2,5 s – ellers springes det over. */
async function serverStatus() {
  if (!isConnected()) return null;
  try {
    const list = await Promise.race([serverJobs.list(), new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), 2500))]);
    return { waiting: list.filter((j) => j.status === "waiting_approval").length, active: list.filter((j) => ["queued", "running", "retrying", "reviewing"].includes(j.status)).length };
  } catch { return null; }
}

function showBrief(b) {
  const m = bubble("jarvis", b.speech);
  m.html = `<b>${esc(b.greeting)}</b>` + (b.items.length
    ? `<ul class="vbrief">${b.items.map((i) => `<li class="${i.t}">${esc(i.txt)}</li>`).join("")}</ul>`
    : `<p class="muted">Intet der kræver noget i dag.</p>`);
  drawLog();
}

/** Læs dagens overblik op. Fuldt første gang om dagen (eller når du beder om det), ellers en kort velkomst. */
async function briefing(full = false) {
  const en = state.settings.lang === "en";
  if (en) return;
  if (!full && state.settings.voiceBrief === false) return;
  const today = iso(new Date());
  const first = full || state.settings.voiceBriefDay !== today;
  const srv = serverStatus();                      // hentes mens hilsenen læses op
  const local = dayBriefing(state, new Date());
  if (!first) return;
  if (serverVoice() || (voiceEngine() === "local" && L.ready)) {   // naturlig stemme: hele overblikket i ét forløb
    setPhase("thinking");
    const b = dayBriefing(state, new Date(), await srv);
    showBrief(b);
    state.settings.voiceBriefDay = today; save("settings");
    return speak(b.speech);
  }
  await speak(local.greeting);
  if (!V.on) return;
  setPhase("thinking");
  const b = dayBriefing(state, new Date(), await srv);
  showBrief(b);
  state.settings.voiceBriefDay = today; save("settings");
  await speak(b.speech.slice(b.greeting.length).trim());
}

// Send forløbet løbende (hvert 20. sek. mens samtalen kører) og når appen lægges væk – så en rapport når frem, selv hvis noget hænger.
setInterval(() => { if (V.on && D.events.length) sendDiag("løbende"); }, 20000);
if (typeof document !== "undefined") document.addEventListener("visibilitychange", () => { if (document.hidden && D.events.length) sendDiag("skjult"); });

export function stopVoice() {
  V.on = false; V.speaking = false; V.sendNow = false;
  stopPulse();
  V.turn++;
  try { recordOnce.stop?.(); } catch {}
  stopPlayer(); stopSpeaking(); if (isNative()) nativeStopListening();
  closeMic();                                        // mikrofonen holdes åben et par minutter, så du ikke skal godkende igen
  setPhase("off");
  sendDiag("stop");
}

/** Selvtest: oplæsning, mikrofon, optagelse og talegenkendelse – trin for trin, så man kan se hvad der fejler. */
async function selfTest() {
  if (V.on) stopVoice();
  const out = $("#vTest"); if (!out) return;
  const rows = [];
  const show = () => { out.innerHTML = `<ol class="vtest">${rows.map((r) => `<li class="${r.ok === true ? "ok" : r.ok === false ? "bad" : ""}"><b>${esc(r.name)}</b> ${esc(r.txt)}</li>`).join("")}</ol>
    <details><summary>Detaljer til fejlfinding</summary><pre>${esc(JSON.stringify({ ...micState(), standalone: !!(navigator.standalone || matchMedia("(display-mode: standalone)").matches), ua: navigator.userAgent, voices: (() => { try { return speechSynthesis.getVoices().filter((v) => /^da/i.test(v.lang)).map((v) => v.name); } catch { return []; } })(), log: micLog() }, null, 1))}</pre></details>`; };
  const row = (name, txt = "…", ok = null) => { const r = { name, txt, ok }; rows.push(r); show(); return r; };
  unlockInGesture();
  // 1. Oplæsning
  const t1 = row("Oplæsning:", "jeg siger \"Test\" …");
  await new Promise((res) => {
    let started = false; let u; try { u = speakText("Test. Kan du høre mig?"); } catch (e) { t1.txt = "fejl: " + e.message; t1.ok = false; show(); return res(); }
    if (u) { u.onstart = () => { started = true; }; u.onend = () => { t1.txt = started ? "virker (sagde du hørte det?)" : "blev afspillet uden lyd-start"; t1.ok = started; show(); res(); }; u.onerror = (e) => { t1.txt = "fejl: " + (e.error || "ukendt"); t1.ok = false; show(); res(); }; }
    setTimeout(() => { if (t1.ok === null) { t1.txt = started ? "startede, men blev ikke færdig" : "ingen lyd – er lydløs-knappen slået til?"; t1.ok = started; show(); res(); } }, 6000);
  });
  // 2. Mikrofon
  const t2 = row("Mikrofon:");
  try { await openMic(); t2.txt = "åben (" + micState().ac + ")"; t2.ok = true; } catch (e) { t2.txt = e.message; t2.ok = false; show(); trace("selftest", { tts: t1.txt, mic: t2.txt }); sendDiag("selftest"); return; }
  show();
  // 3. Optag 4 sekunder
  const t3 = row("Optagelse:", "sig noget i 4 sekunder nu …");
  let peak = 0;
  const r = await recordOnce({ mime: pickMime(), onLevel: (lv) => { peak = Math.max(peak, lv); setAmp(lv * 6); t3.txt = `sig noget i 4 sekunder nu … niveau ${(lv * 100).toFixed(1)}`; show(); }, decide: ({ ms }) => ms > 4000 });
  setAmp(0);
  t3.txt = `${r.via === "wav" ? "virker" : r.via === "recorder" ? "måleren hører intet – bruger reserve-optager" : "ingen lyd optaget"} · højeste niveau ${(peak * 100).toFixed(1)} · ${Math.round((r.blob?.size || 0) / 1024)} KB`;
  t3.ok = r.via === "wav" && peak > LISTEN.minLevel ? true : r.blob?.size > 1200 ? null : false; show();
  if (!r.blob || r.blob.size < 1200) { trace("selftest", { tts: t1.txt, mic: t2.txt, rec: t3.txt }); sendDiag("selftest"); closeMic(); return; }
  // 4. Talegenkendelse
  const t4 = row("Talegenkendelse:", "sender …");
  const s = await stt(r.blob, r.type);
  trace("selftest", { tts: t1.txt, mic: t2.txt, rec: t3.txt, sttOk: !s.error && !!s.text, sttErr: s.error || "" }); sendDiag("selftest");
  t4.txt = s.error ? "fejl: " + s.error : s.text ? `“${s.text}” (${s.model || "?"})` : "forstod ingen ord"; t4.ok = !s.error && !!s.text; show();
  closeMic();
}

export function renderVoice() {
  const ok = isNative() || !!(navigator.mediaDevices?.getUserMedia && (window.AudioContext || window.webkitAudioContext));
  $("#view").innerHTML = `<div class="voice v2">
    <div id="vLog" class="vlog" aria-live="polite"></div>
    <div class="vdock">
      <div class="jorb ${V.on ? "s-" + V.phase : "s-off"}" id="jorb" role="button" tabindex="0" aria-label="Tal med Jarvis">
        <div class="ring r3"></div><div class="ring r2"></div><div class="ticks"></div><div class="ring r1"></div>
        <div class="glow"></div><div class="core"></div>
      </div>
      <div id="vConfirm"></div>
      <div id="vLabel" class="vlabel">${V.on ? (LABEL[V.phase] || "") : LABEL.off}</div>
      ${ok ? `<button class="btn ghost sm" id="vToggle" type="button" ${V.on ? "" : "hidden"}>Afslut samtalen</button>`
        : `<div class="warnbox" style="max-width:440px">Din browser kan ikke bruge mikrofonen. Opdatér iOS eller brug Safari/Chrome – du kan stadig skrive i chatten.</div>`}
    </div>
    <details class="vmore" ${V.on ? "" : "open"}><summary>Stemme, indstillinger og test</summary>
      <label class="chip-check"><input type="checkbox" id="vHands" ${handsfree() ? "checked" : ""}/> Håndfri: lyt videre af sig selv efter hvert svar</label>
      <label class="chip-check"><input type="checkbox" id="vAlways" ${state.settings.voiceAlways === false ? "" : "checked"}/> Lyt hele tiden: tal videre, mens Jarvis tænker – mikrofonen slukker først, når du siger stop</label>
      <label class="vsel">Jarvis' stemme
        <select id="vVoice">${voiceOptionsHtml()}</select></label>
      <div class="row" style="gap:6px;flex-wrap:wrap"><button class="btn ghost sm" id="vVoiceTry" type="button">Hør stemmen</button>
        <button class="btn ghost sm" id="vVoiceLib" type="button">Stemmer, kloning og opkald</button></div>
      <p class="muted" id="vVoiceNote" style="font-size:12px;margin:4px 0 8px">${hasNaturalServerVoice() ? "Den naturlige stemme laves på serveren og lyder som et menneske. Uden net bruges Jarvis' egen stemme på enheden." : "En naturlig menneskestemme kræver en stemme-nøgle på serveren (Microsoft Azure: 500.000 tegn gratis om måneden, eller ElevenLabs). Indtil da bruges Jarvis' egen stemme på enheden."}</p>
      <label class="vsel">Tale-tempo
        <select id="vTempo">${Object.entries(TEMPO).map(([k, v]) => `<option value="${k}" ${(state.settings.voiceTempo || "calm") === k ? "selected" : ""}>${v[0]}</option>`).join("")}</select></label>
      <label class="chip-check"><input type="checkbox" id="vCall" ${callMode() ? "checked" : ""}/> Opkalds-tilstand: hold mikrofonen åben, mens Jarvis taler (anbefales på iPhone)</label>
      <label class="chip-check"><input type="checkbox" id="vBriefOn" ${state.settings.voiceBrief === false ? "" : "checked"}/> Start med dagens overblik</label>
      <div class="row" style="gap:6px;flex-wrap:wrap;margin-top:8px"><button class="btn ghost sm" id="vBriefNow" type="button">Dagens overblik</button>
        <button class="btn ghost sm" id="vTestBtn" type="button">Test mikrofon og lyd</button><button class="btn ghost sm" id="vClear" type="button">Ryd samtalen</button></div>
      <div id="vTest"></div>
      <p class="muted" style="font-size:12px;margin-top:8px">Assistent: ${esc(AGENTS[state.settings.agent]?.name || "")}. Tale-version ${VOICE_VERSION}.${isConnected() ? " Teknisk fejlrapport sendes til din egen server (ingen lyd, ingen tekst)." : " Log ind for at sende fejlrapporter."}</p>
    </details>
  </div>`;
  if (!V.log.length) bubble("info", "Tryk på kuglen og tal. Jarvis sender, når du holder en pause, og svarer højt. Tryk igen for at sende med det samme eller for at afbryde.");
  else drawLog();
  if (ok) {
    $("#vToggle").onclick = () => stopVoice();
    $("#jorb").onclick = orbTap;
    $("#jorb").onkeydown = (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); orbTap(); } };
    $("#vTestBtn").onclick = () => selfTest();
    $("#vClear").onclick = () => { V.log = []; drawLog(); };
    $("#vVoice").onchange = (e) => { setVoiceChoice(e.target.value); tryVoice($("#vVoiceNote")); };
    $("#vVoiceTry").onclick = () => tryVoice($("#vVoiceNote"));
    $("#vVoiceLib").onclick = () => { commandDeps().go("more"); setTimeout(() => document.getElementById("voiceCard")?.scrollIntoView({ block: "start", behavior: "smooth" }), 500); };
    const had = JSON.stringify(T.list || []);
    loadServerVoices().then((l) => { const sel = $("#vVoice"); if (sel && JSON.stringify(l) !== had) sel.innerHTML = voiceOptionsHtml(); });
    $("#vTempo").onchange = (e) => { state.settings.voiceTempo = e.target.value; save("settings"); tryVoice($("#vVoiceNote")); };
    $("#vCall").onchange = (e) => { state.settings.voiceCallMode = e.target.checked; save("settings"); };
    $("#vHands").onchange = (e) => { state.settings.voiceHandsfree = e.target.checked; save("settings"); };
    $("#vAlways").onchange = (e) => { state.settings.voiceAlways = e.target.checked; save("settings"); };
    $("#vBriefOn").onchange = (e) => { state.settings.voiceBrief = e.target.checked; save("settings"); };
    $("#vBriefNow").onclick = async () => {
      if (V.on && (V.speaking || V.phase === "thinking")) return;
      if (!V.on) { unlockInGesture(); const b = dayBriefing(state, new Date()); showBrief(b); await speak(b.speech); return setPhase("off"); }
      if (V.recording) { V.on = false; try { recordOnce.stop?.(); } catch {} await new Promise((r) => setTimeout(r, 150)); V.on = true; }
      await briefing(true); next();
    };
  }
  // Den levende kerne inde i kuglen: bølger med stemmen og lyser op når Jarvis tænker
  try {
    const j = $("#jorb");
    if (j) { j.classList.add("has-core"); j.classList.add("reactor-core"); mountOrb(j, { onPulse: Pulse.onPulse, getPulse: () => Pulse.pulse, size: 220, mode: Pulse.pulse.state }); }
  } catch (e) { console.warn("kerne:", e); }
}
