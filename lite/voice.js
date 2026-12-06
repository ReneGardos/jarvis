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
import { isConnected, jobs as serverJobs } from "./account.js";
import { commandDeps, sendMessage, speakText, stopSpeaking } from "./app.js";
import { isNative, nativeListen, nativeStopListening } from "./native.js";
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

const V = {
  on: false, phase: "off", stream: null, ac: null, analyser: null, data: null,
  rec: null, chunks: [], mime: "", speaking: false, ampRAF: 0, pulse: null, watch: null, floor: 0.01,
};
// Lytte-indstillinger: dansk tale har ofte små pauser midt i en sætning, så vi venter lidt længere før vi stopper.
export const LISTEN = { pauseMs: 1500, minSpeechMs: 400, maxMs: 30000, idleMs: 10000, deadMs: 8000, minLevel: 0.018, floorFactor: 2.6 };
/** Lydniveau der tæller som tale: over baggrundsstøjen, men aldrig under minLevel. Ren funktion. */
export const speechLevel = (floor) => Math.max(LISTEN.minLevel, Math.min(0.12, floor * LISTEN.floorFactor));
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

// ---------- Oplæsning ----------
function speak(text) {
  return new Promise((resolve) => {
    const clean = stripActions(text || "").trim();
    if (!clean) return resolve();
    setPhase("speaking"); V.speaking = true; startPulse();
    let done = false; const finish = () => { if (done) return; done = true; V.speaking = false; stopPulse(); resolve(); };
    let u; try { u = speakText(clean); } catch { return finish(); }
    if (u) { u.onend = finish; u.onerror = finish; }
    setTimeout(finish, Math.max(4000, Math.min(clean.length * 75, 40000)));
  });
}
function startPulse() { stopPulse(); V.pulse = setInterval(() => setAmp(0.3 + Math.random() * 0.7), 130); }
function stopPulse() { if (V.pulse) { clearInterval(V.pulse); V.pulse = null; } setAmp(0); }

// ---------- Mikrofon-niveau (til stilhed + reaktiv kugle) ----------
function rms() {
  if (!V.analyser) return 0;
  V.analyser.getByteTimeDomainData(V.data);
  let s = 0; for (let i = 0; i < V.data.length; i++) { const x = (V.data[i] - 128) / 128; s += x * x; }
  return Math.sqrt(s / V.data.length);
}

function pickMime() {
  const opts = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/aac", "audio/ogg"];
  for (const t of opts) { try { if (window.MediaRecorder && MediaRecorder.isTypeSupported(t)) return t; } catch {} }
  return "";
}

// ---------- Lytte-loop: optag → stop ved stilhed → transskribér ----------
function listen() {
  if (isNative()) return listenNative();
  if (!V.on || V.speaking || !V.stream) return;
  setPhase("listening");
  if (V.ac?.state === "suspended") V.ac.resume().catch(() => {});
  V.chunks = [];
  let rec; try { rec = new MediaRecorder(V.stream, V.mime ? { mimeType: V.mime } : undefined); } catch { toast("Optagelse understøttes ikke her"); return stopVoice(); }
  V.rec = rec;
  rec.ondataavailable = (e) => { if (e.data && e.data.size) V.chunks.push(e.data); };
  rec.onstop = () => { const blob = new Blob(V.chunks, { type: V.mime || "audio/webm" }); transcribe(blob); };
  try { rec.start(); } catch { return stopVoice(); }

  // Stilhedsdetektion med baggrundsstøj: grænsen følger støjen i rummet (bil, kontor, vind), så den ikke
  // klipper dig af i et stille rum eller aldrig stopper i et larmende.
  const t0 = performance.now(); let spokeAt = 0, lastLoud = 0, loudMs = 0, prev = t0;
  const tick = () => {
    if (!V.on || V.rec !== rec || rec.state !== "recording") return;
    const level = rms();
    if (level > 0.004) V.meterAlive = true;    // måleren virker (en rigtig mikrofon er aldrig helt digitalt stille)
    setAmp(level * 6);                         // kuglen reagerer på din stemme
    const now = performance.now(), dt = now - prev; prev = now;
    const thr = speechLevel(V.floor);
    if (level > thr) {
      loudMs += dt; lastLoud = now;
      if (!spokeAt && loudMs > 120) spokeAt = now;               // korte klik og bump tæller ikke som tale
      if (spokeAt && V.phase !== "hearing") setPhase("hearing");
    } else if (!spokeAt) {
      loudMs = Math.max(0, loudMs - dt / 2);
      V.floor = V.floor * 0.97 + level * 0.03;                   // lær baggrundsstøjen mens der er stille
    }
    const dur = now - t0;
    // Virker måleren ikke (fx iPhone), kan vi ikke høre pauser: så optager vi højst deadMs, og du kan trykke på kuglen når du er færdig.
    if (!V.meterAlive && dur > 1500 && V.phase === "listening") { const l = $("#vLabel"); if (l && !l.dataset.dead) { l.dataset.dead = "1"; l.textContent = "Tal nu – tryk på kuglen, når du er færdig"; } }
    const stop = V.sendNow
      || (spokeAt && now - lastLoud > LISTEN.pauseMs && now - spokeAt > LISTEN.minSpeechMs)  // pause efter tale
      || dur > (V.meterAlive ? LISTEN.maxMs : LISTEN.deadMs)                                  // maks 30 s (8 s uden måler)
      || (V.meterAlive && !spokeAt && dur > LISTEN.idleMs);                                  // intet sagt → nulstil
    if (stop) { V.spoke = !!spokeAt || !V.meterAlive || V.sendNow; V.sendNow = false; try { rec.stop(); } catch {} return; }
    V.ampRAF = requestAnimationFrame(tick);
  };
  V.ampRAF = requestAnimationFrame(tick);
}

// iOS-appen: talegenkendelse på selve telefonen (lyden forlader ikke enheden, ingen server-kald)
async function listenNative() {
  if (!V.on || V.speaking) return;
  setPhase("listening"); startPulse();
  let text = "";
  try { text = (await nativeListen(state.settings.lang === "en" ? "en" : "da")) || ""; }
  catch (e) { stopPulse(); toast(e.message || "Talegenkendelse fejlede"); return stopVoice(); }
  stopPulse();
  if (!V.on) return;
  const h = $("#vHeard"); if (h) h.textContent = text ? "“" + text + "”" : "";
  if (!text.trim()) { V.idle = (V.idle || 0) + 1; if (V.idle >= 3) return stopVoice(); return listen(); }   // 3× stilhed → stop
  V.idle = 0;
  setPhase("thinking");
  await handle(text.trim());
}

async function transcribe(blob) {
  if (!V.on) return;
  if (!blob || blob.size < 1200 || !V.spoke) { if (V.on) listen(); return; } // ingen tale → lyt igen (spar et serverkald)
  setPhase("thinking");
  try {
    const lang = state.settings.lang === "en" ? "en" : "da";
    const vocab = sttVocabulary(state);
    const res = await fetch(STT_API + "?lang=" + lang + (vocab ? "&prompt=" + encodeURIComponent(vocab) : ""), { method: "POST", headers: { "Content-Type": blob.type || "audio/webm" }, body: blob });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) { const h = $("#vHeard"); if (h) h.textContent = "Talegenkendelsen fejlede: " + (data.error || "HTTP " + res.status); if (V.on) listen(); return; }
    const text = (data.text || "").trim();
    const h = $("#vHeard"); if (h) h.textContent = text ? "“" + text + "”" : "";
    if (!text) { const h = $("#vHeard"); if (h) h.textContent = "Jeg hørte ikke noget – prøv igen lidt tættere på telefonen"; if (V.on) listen(); return; }
    await handle(text);
  } catch (e) { const h = $("#vHeard"); if (h) h.textContent = "Kunne ikke nå talegenkendelsen: " + (e.message || e); if (V.on) listen(); }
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
  else { try { answer = await sendMessage(text, { voice: true }); } catch (e) { answer = "Beklager, der opstod en fejl."; } }
  const a = $("#vAnswer"); if (a) a.textContent = stripActions(answer).slice(0, 2000);
  await speak(answer);
  if (V.on) listen();                              // videre i samtalen af sig selv
}

export async function startVoice() {
  if (V.on) return;
  if (isNative()) {
    V.on = true; V.idle = 0; setPhase("listening");
    await briefing();
    if (V.on) listen();
    return;
  }
  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
    return toast("Denne browser understøtter ikke optagelse. Opdatér iOS/Chrome.");
  }
  V.on = true; V.floor = 0.01; V.meterAlive = false; setPhase("listening");
  // iPhone: lyd-måler og oplæsning skal låses op I SELVE TRYKKET – før vi venter på mikrofon-tilladelsen.
  // Ellers starter måleren "sovende" og hører kun stilhed, og Jarvis ved aldrig, hvornår du har talt færdig.
  try { V.ac = new (window.AudioContext || window.webkitAudioContext)(); V.ac.resume().catch(() => {}); } catch { V.ac = null; }
  try { const u = new SpeechSynthesisUtterance(" "); u.volume = 0; speechSynthesis.speak(u); } catch {}
  try {
    V.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
  } catch { V.on = false; setPhase("off"); try { V.ac?.close(); } catch {} V.ac = null; return toast("Giv Jarvis adgang til mikrofonen"); }
  try {
    if (!V.ac) V.ac = new (window.AudioContext || window.webkitAudioContext)();
    await V.ac.resume();
    const src = V.ac.createMediaStreamSource(V.stream);
    V.analyser = V.ac.createAnalyser(); V.analyser.fftSize = 2048; V.data = new Uint8Array(V.analyser.fftSize);
    src.connect(V.analyser);
  } catch {}
  V.mime = pickMime();
  // Oplæsning i selve trykket låser oplæsning op på iOS: dagens overblik (eller en kort hilsen) – derefter lytter vi.
  await briefing();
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

export function stopVoice() {
  V.on = false; V.speaking = false; V.sendNow = false;
  cancelAnimationFrame(V.ampRAF); stopPulse();
  try { if (V.rec && V.rec.state !== "inactive") { V.rec.onstop = null; V.rec.stop(); } } catch {}
  V.rec = null;
  stopSpeaking(); if (isNative()) nativeStopListening();
  try { V.stream?.getTracks().forEach((t) => t.stop()); } catch {}
  try { V.ac?.close(); } catch {}
  V.stream = null; V.ac = null; V.analyser = null;
  setPhase("off");
}

export function renderVoice() {
  const ok = isNative() || !!(navigator.mediaDevices?.getUserMedia && window.MediaRecorder);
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
      Tryk, og tal. Jarvis optager, svarer dig <b>højt</b>, og lytter så videre af sig selv – som en samtale.
      Du giver kun mikrofon-adgang <b>én gang</b>, og den stopper selv, når du holder en pause.<br>
      Assistent: ${esc(AGENTS[state.settings.agent]?.name || "")}.<br><small>Tale-version 4.7.1 (app v84)</small></p>
    <div class="row vopts">
      <label class="chip-check"><input type="checkbox" id="vBriefOn" ${state.settings.voiceBrief === false ? "" : "checked"}/> Læs dagens overblik op, når jeg starter</label>
      <button class="btn ghost sm" id="vBriefNow" type="button">Dagens overblik</button>
    </div>
    <p id="vHeard" class="muted" style="text-align:center;min-height:22px"></p>
    <div id="vAnswer" style="max-width:640px;white-space:pre-wrap;text-align:center;margin-top:6px"></div>
  </div>`;
  if (ok) {
    const toggle = () => (V.on ? stopVoice() : startVoice());
    $("#vToggle").onclick = toggle;
    // Tryk på kuglen mens Jarvis lytter = "jeg er færdig, send nu". Stop-knappen stopper samtalen.
    $("#jorb").onclick = () => { if (V.on && V.rec?.state === "recording") { V.sendNow = true; return; } toggle(); };
    $("#vBriefOn").onchange = (e) => { state.settings.voiceBrief = e.target.checked; save("settings"); };
    $("#vBriefNow").onclick = async () => {
      if (V.on && (V.speaking || V.phase === "thinking")) return;
      if (!V.on) { const b = dayBriefing(state, new Date()); showBrief(b); return speakText(b.speech); }   // oplæs straks (iOS kræver det i trykket)
      try { if (V.rec && V.rec.state !== "inactive") { V.rec.onstop = null; V.rec.stop(); } } catch {}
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
