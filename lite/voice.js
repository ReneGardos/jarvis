// Stemme = rigtig samtale på telefonen, uden iOS-besværet:
//  1) Vi beder om mikrofonen ÉN gang og beholder den (ingen "godkend hver gang").
//  2) Vi OPTAGER lyd og lader den stoppe AF SIG SELV, når du holder en pause (stilhedsdetektion).
//  3) Lyden sendes til Groq Whisper på serveren → tekst → svar fra samme AI som chatten.
//  4) Jarvis TALER svaret højt, og "hjernen" reagerer på din stemme.
import * as Pulse from "./pulse.js";
import { mountOrb } from "./orb.js";
import { $, AGENTS, aiReady, esc, save, state, STT_API, stripActions, toast } from "./core.js";
import { dayBriefing, shortBriefing, sttVocabulary, wantsBriefing } from "./day-brief.js";
import { iso } from "./clean-ops.js";
import { api, isConnected, jobs as serverJobs } from "./account.js";
import { commandDeps, sendMessage, speakText, stopSpeaking } from "./app.js";
import { isNative, nativeListen, nativeStopListening } from "./native.js";
import { chunkSpeech, idleMic, LISTEN, micLog, micState, openMic, recordOnce, unlockInGesture, vadStep } from "./mic.js";
export { LISTEN, speechLevel, vadStep, chunkSpeech } from "./mic.js";
import { parse as parseCommand, execute as execCommand } from "./commands.js";

// Handlinger der ændrer noget, bekræftes kort før de udføres (som Atticus) – læsning udføres med det samme.
const CONFIRM = new Set(["task", "remember", "done", "shortcut"]);
const CONFIRM_MS = 2500;

/** Viser den forståede kommando med nedtælling. Løser til true (udfør) eller false (annulleret). */
function confirmCard(text) {
  return new Promise((resolve) => {
    const h = $("#vHeard"); if (!h) return resolve(true);
    h.innerHTML = `<span class="vconfirm"><b>“${esc(text)}”</b><span class="vbar"><i style="animation-duration:${CONFIRM_MS}ms"></i></span>
      <button class="btn ghost sm" id="vCancel" type="button">Annullér</button><button class="btn sm" id="vGo" type="button">Udfør nu</button></span>`;
    let done = false;
    const end = (v) => { if (done) return; done = true; clearTimeout(t); resolve(v); };
    const t = setTimeout(() => end(true), CONFIRM_MS);
    $("#vCancel").onclick = () => end(false);
    $("#vGo").onclick = () => end(true);
  });
}

const V = { on: false, phase: "off", speaking: false, pulse: null, floor: 0.008, recording: false, sendNow: false, idle: 0, ttsOk: null };
const LABEL = {
  off: "Tryk på kuglen for at tale",
  listening: "Lytter – sig noget (tryk på kuglen, når du er færdig)",
  hearing: "Jeg hører dig…",
  thinking: "Tænker…",
  speaking: "Jarvis taler…",
};

function setPhase(p) {
  V.phase = p; Pulse.setVoice(V.on ? p : "off");
  const o = $("#jorb"); if (o) { [...o.classList].filter((c) => c.startsWith("s-")).forEach((c) => o.classList.remove(c)); o.classList.add("s-" + (V.on ? p : "off")); }
  const l = $("#vLabel"); if (l) { delete l.dataset.dead; l.textContent = V.on ? (LABEL[p] || "") : LABEL.off; }
  const t = $("#vToggle"); if (t) t.textContent = V.on ? "Stop" : "Tal med Jarvis";
}
function setAmp(v) { Pulse.setAmp(v); const o = $("#jorb"); if (o) o.style.setProperty("--amp", Math.max(0, Math.min(1, v)).toFixed(3)); }
const heard = (t) => { const h = $("#vHeard"); if (h) h.textContent = t; };

// ---------- Teknisk forløb (til fejlfinding) ----------
// Hvad der skete trin for trin – uden lyd og uden hvad der blev sagt. Sendes til din egen Jarvis-server, når du er logget ind.
export const VOICE_VERSION = "4.11 (app v90)";
const D = { events: [], t0: 0, sent: 0 };
function trace(e, data = {}) { if (!D.t0) D.t0 = Date.now(); D.events.push({ t: Date.now() - D.t0, e, ...data }); if (D.events.length > 80) D.events.shift(); }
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

/** Læs højt i sætninger. Opdager hvis telefonen ikke siger noget (fx lydløs) og viser så et tip. */
async function speak(text) {
  const clean = stripActions(text || "").replace(/[#*_`>|~]/g, "").trim();
  if (!clean) return;
  setPhase("speaking"); V.speaking = true; startPulse();
  try { for (const part of chunkSpeech(clean)) { if (!V.speaking) break; await sayOne(part); } }
  finally { V.speaking = false; stopPulse(); }
}
function startPulse() { stopPulse(); V.pulse = setInterval(() => setAmp(0.3 + Math.random() * 0.7), 130); }
function stopPulse() { if (V.pulse) { clearInterval(V.pulse); V.pulse = null; } setAmp(0); }

function pickMime() {
  for (const t of ["audio/mp4", "audio/webm;codecs=opus", "audio/webm", "audio/aac", "audio/ogg"]) { try { if (window.MediaRecorder && MediaRecorder.isTypeSupported(t)) return t; } catch {} }
  return "";
}

// ---------- Lytte-loop: optag → stop ved pause → transskribér ----------
async function listen() {
  if (isNative()) return listenNative();
  if (!V.on || V.speaking) return;
  try { await openMic(); } catch (e) { trace("mic", { ok: false, err: e.message }); heard(e.message); return stopVoice(); }
  if (!V.on) return;
  setPhase("listening");
  const st = { floor: V.floor };
  let spoke = false, peak = 0;
  V.recording = true; V.sendNow = false;
  const res = await recordOnce({
    mime: pickMime(),
    onLevel: (lv, alive) => {
      setAmp(lv * 6); if (lv > peak) peak = lv;
      if (!alive && V.phase === "listening") { const l = $("#vLabel"); if (l && !l.dataset.dead) { l.dataset.dead = "1"; l.textContent = "Tal nu – tryk på kuglen, når du er færdig"; } }
    },
    decide: ({ lv, ms, alive }) => {
      if (!V.on) return true;
      const r = vadStep(st, { lv, ms, alive, sendNow: V.sendNow });
      if (r.hearing && V.phase !== "hearing") setPhase("hearing");
      spoke = r.spoke;
      return r.stop;
    },
  });
  V.recording = false; V.floor = st.floor;
  trace("rec", { via: res.via, s: +res.seconds.toFixed(1), kb: Math.round((res.blob?.size || 0) / 1024), peak: +peak.toFixed(3), floor: +st.floor.toFixed(4), spoke, alive: res.alive });
  if (!V.on) return;
  if (!res.blob || res.blob.size < 1200 || !spoke) {
    V.idle++;
    if (V.idle >= 3) { heard("Jeg hørte ikke noget i et stykke tid, så jeg stopper. Tryk igen, når du vil tale."); return stopVoice(); }
    return listen();
  }
  V.idle = 0;
  await transcribe(res.blob, res.type);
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
  heard(text ? "“" + text + "”" : "");
  if (!text.trim()) { V.idle++; if (V.idle >= 3) return stopVoice(); return listen(); }   // 3× stilhed → stop
  V.idle = 0;
  setPhase("thinking");
  await handle(text.trim());
}

/** Send lyd til talegenkendelsen. Returnerer { text } eller { error }. */
async function stt(blob, type) {
  const lang = state.settings.lang === "en" ? "en" : "da";
  const vocab = sttVocabulary(state);
  try {
    const res = await fetch(STT_API + "?lang=" + lang + (vocab ? "&prompt=" + encodeURIComponent(vocab) : ""), { method: "POST", headers: { "Content-Type": type || blob.type || "audio/wav" }, body: blob });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return { error: (data.error || "HTTP " + res.status) + (data.detail ? ` (${String(data.detail).slice(0, 80)})` : "") };
    return { text: String(data.text || "").trim(), model: data.model };
  } catch (e) { return { error: "kunne ikke nå serveren: " + (e.message || e) }; }
}

async function transcribe(blob, type) {
  if (!V.on) return;
  setPhase("thinking");
  const t0 = performance.now();
  const r = await stt(blob, type);
  trace("stt", { ok: !r.error, chars: (r.text || "").length, model: r.model || "", err: r.error || "", ms: Math.round(performance.now() - t0) });
  if (r.error) { heard("Talegenkendelsen fejlede: " + r.error); if (V.on) listen(); return; }
  if (!r.text) { heard("Jeg hørte ikke noget tydeligt – prøv igen lidt tættere på telefonen"); if (V.on) listen(); return; }
  heard("“" + r.text + "”");
  await handle(r.text);
}

async function handle(text) {
  let answer = "";
  if (wantsBriefing(text)) { await briefing(true); if (V.on) listen(); return; }
  const cmd = parseCommand(text, { shortcuts: state.settings.shortcuts || [] });
  if (cmd && cmd.type !== "open") {
    const go = !CONFIRM.has(cmd.type) || (await confirmCard(text));
    answer = go ? (await execCommand(cmd, commandDeps({ speak: speakText }))).reply : "Annulleret.";
    const a = $("#vAnswer"); if (a) a.textContent = answer;
    await speak(answer);
    if (V.on) listen();
    return;
  }
  if (!aiReady()) answer = state.settings.lang === "en" ? "The AI is not ready yet." : "AI'en er ikke klar endnu.";
  else {
    setPhase("thinking"); const t0 = performance.now();
    try { answer = await sendMessage(text, { voice: true }); trace("chat", { ok: !/^Beklager – /.test(answer), chars: answer.length, ms: Math.round(performance.now() - t0), err: /^Beklager – /.test(answer) ? answer.slice(0, 160) : "" }); }
    catch (e) { answer = "Beklager, der opstod en fejl: " + (e.message || e); trace("chat", { ok: false, err: String(e.message || e) }); }
  }
  const a = $("#vAnswer"); if (a) a.textContent = stripActions(answer).slice(0, 2000);
  await speak(answer);
  if (V.on) listen();                              // videre i samtalen af sig selv
}

export async function startVoice() {
  if (V.on) return;
  V.on = true; V.idle = 0; heard("");
  if (isNative()) { setPhase("listening"); await briefing(); if (V.on) listen(); return; }
  // iPhone: lyd og oplæsning SKAL låses op i selve trykket – før vi venter på noget.
  unlockInGesture();
  setPhase("listening"); trace("start");
  try { await openMic(); trace("mic", { ok: true, ...micState() }); } catch (e) { trace("mic", { ok: false, err: e.message }); sendDiag("mic"); V.on = false; setPhase("off"); heard(e.message); return; }
  await briefing();                                 // dagens overblik (eller en kort hilsen)
  if (V.on) listen();
}

/** Serverens agenter: hvor mange venter på dig / arbejder. Højst 2,5 s – ellers springes det over. */
async function serverStatus() {
  if (!isConnected()) return null;
  try {
    const list = await Promise.race([serverJobs.list(), new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), 2500))]);
    return { waiting: list.filter((j) => j.status === "waiting_approval").length, active: list.filter((j) => ["queued", "running", "retrying", "reviewing"].includes(j.status)).length };
  } catch { return null; }
}

function showBrief(b) {
  const a = $("#vAnswer"); if (!a) return;
  a.innerHTML = b.items.length
    ? `<ul class="vbrief">${b.items.map((i) => `<li class="${i.t}">${esc(i.txt)}</li>`).join("")}</ul>`
    : `<p class="muted">Intet der kræver noget i dag.</p>`;
}

/** Læs dagens overblik op. Fuldt første gang om dagen (eller når du beder om det), ellers en kort velkomst. */
async function briefing(full = false) {
  const en = state.settings.lang === "en";
  if (en) return speak("Hi, I'm listening.");
  if (!full && state.settings.voiceBrief === false) return speak("Hej, jeg lytter.");
  const today = iso(new Date());
  const first = full || state.settings.voiceBriefDay !== today;
  const srv = serverStatus();                      // hentes mens hilsenen læses op
  const local = dayBriefing(state, new Date());
  if (!first) { showBrief(local); return speak(shortBriefing(local)); }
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
  try { recordOnce.stop?.(); } catch {}
  stopSpeaking(); if (isNative()) nativeStopListening();
  idleMic();                                        // mikrofonen holdes åben et par minutter, så du ikke skal godkende igen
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
  if (!r.blob || r.blob.size < 1200) { trace("selftest", { tts: t1.txt, mic: t2.txt, rec: t3.txt }); sendDiag("selftest"); idleMic(); return; }
  // 4. Talegenkendelse
  const t4 = row("Talegenkendelse:", "sender …");
  const s = await stt(r.blob, r.type);
  trace("selftest", { tts: t1.txt, mic: t2.txt, rec: t3.txt, sttOk: !s.error && !!s.text, sttErr: s.error || "" }); sendDiag("selftest");
  t4.txt = s.error ? "fejl: " + s.error : s.text ? `“${s.text}” (${s.model || "?"})` : "forstod ingen ord"; t4.ok = !s.error && !!s.text; show();
  idleMic();
}

export function renderVoice() {
  const ok = isNative() || !!(navigator.mediaDevices?.getUserMedia && (window.AudioContext || window.webkitAudioContext));
  $("#view").innerHTML = `<div class="voice">
    <div class="jorb ${V.on ? "s-" + V.phase : "s-off"}" id="jorb" role="button" aria-label="Tal med Jarvis">
      <div class="ring r3"></div><div class="ring r2"></div><div class="ticks"></div><div class="ring r1"></div>
      <div class="glow"></div><div class="core"></div>
    </div>
    <div id="vLabel" style="font-size:18px;margin-bottom:16px">${V.on ? (LABEL[V.phase] || "") : LABEL.off}</div>
    ${ok
      ? `<button class="btn" id="vToggle" type="button">${V.on ? "Stop" : "Tal med Jarvis"}</button>`
      : `<div class="warnbox" style="max-width:440px">Din browser understøtter ikke optagelse. Opdatér iOS eller brug Chrome – du kan stadig skrive i chatten.</div>`}
    <p class="muted" style="text-align:center;max-width:470px;margin-top:20px">
      Tryk, og tal. Jarvis sender, når du holder en pause (eller når du trykker på kuglen), svarer dig <b>højt</b> og lytter så videre.
      Mikrofonen holdes åben, mens appen er åben, så du kun skal godkende den én gang pr. opstart.<br>
      Assistent: ${esc(AGENTS[state.settings.agent]?.name || "")}.<br><small>Tale-version ${VOICE_VERSION}${isConnected() ? " · teknisk fejlrapport sendes til din egen server (ingen lyd, ingen tekst)" : " · log ind for at sende fejlrapporter"}</small></p>
    <div class="row vopts">
      <label class="chip-check"><input type="checkbox" id="vBriefOn" ${state.settings.voiceBrief === false ? "" : "checked"}/> Læs dagens overblik op, når jeg starter</label>
      <button class="btn ghost sm" id="vBriefNow" type="button">Dagens overblik</button>
      <button class="btn ghost sm" id="vTestBtn" type="button">Test mikrofon og lyd</button>
    </div>
    <div id="vTest"></div>
    <p id="vHeard" class="muted" style="text-align:center;min-height:22px"></p>
    <div id="vAnswer" style="max-width:640px;white-space:pre-wrap;text-align:center;margin-top:6px"></div>
  </div>`;
  if (ok) {
    const toggle = () => (V.on ? stopVoice() : startVoice());
    $("#vToggle").onclick = toggle;
    // Tryk på kuglen mens Jarvis lytter = "jeg er færdig, send nu". Stop-knappen stopper samtalen.
    $("#jorb").onclick = () => { if (V.on && V.recording) { V.sendNow = true; return; } toggle(); };
    $("#vTestBtn").onclick = () => selfTest();
    $("#vBriefOn").onchange = (e) => { state.settings.voiceBrief = e.target.checked; save("settings"); };
    $("#vBriefNow").onclick = async () => {
      if (V.on && (V.speaking || V.phase === "thinking")) return;
      if (!V.on) { const b = dayBriefing(state, new Date()); showBrief(b); return speakText(b.speech); }   // oplæs straks (iOS kræver det i trykket)
      if (V.recording) { V.on = false; try { recordOnce.stop?.(); } catch {} await new Promise((r) => setTimeout(r, 150)); V.on = true; }
      await briefing(true); if (V.on) listen();
    };
  }
  // Den levende kerne inde i kuglen: bølger med stemmen og lyser op når Jarvis tænker
  try {
    const j = $("#jorb");
    if (j) {
      j.classList.add("has-core");
      j.classList.add("reactor-core");
      mountOrb(j, { onPulse: Pulse.onPulse, getPulse: () => Pulse.pulse, size: 420, mode: Pulse.pulse.state });
    }
  } catch (e) { console.warn("kerne:", e); }
}
