// Stemme = rigtig samtale på telefonen, uden iOS-besværet:
//  1) Vi beder om mikrofonen ÉN gang og beholder den (ingen "godkend hver gang").
//  2) Vi OPTAGER lyd og lader den stoppe AF SIG SELV, når du holder en pause (stilhedsdetektion).
//  3) Lyden sendes til Groq Whisper på serveren → tekst → svar fra samme AI som chatten.
//  4) Jarvis TALER svaret højt, og "hjernen" reagerer på din stemme.
import * as Pulse from "./pulse.js";
import { mountHud } from "./hud.js";
import { mountReactor } from "./reactor.js";
import { $, AGENTS, aiReady, esc, state, STT_API, stripActions, toast } from "./core.js";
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
  rec: null, chunks: [], mime: "", speaking: false, ampRAF: 0, pulse: null, watch: null,
};
const LABEL = {
  off: "Tryk på kuglen for at tale",
  listening: "Lytter – sig noget…",
  hearing: "Jeg hører dig…",
  thinking: "Tænker…",
  speaking: "Jarvis taler…",
};

function setPhase(p) {
  V.phase = p; Pulse.setVoice(V.on ? p : "off");
  const o = $("#jorb"); if (o) o.className = "jorb s-" + (V.on ? p : "off");
  const l = $("#vLabel"); if (l) l.textContent = V.on ? (LABEL[p] || "") : LABEL.off;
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
  V.chunks = [];
  let rec; try { rec = new MediaRecorder(V.stream, V.mime ? { mimeType: V.mime } : undefined); } catch { toast("Optagelse understøttes ikke her"); return stopVoice(); }
  V.rec = rec;
  rec.ondataavailable = (e) => { if (e.data && e.data.size) V.chunks.push(e.data); };
  rec.onstop = () => { const blob = new Blob(V.chunks, { type: V.mime || "audio/webm" }); transcribe(blob); };
  try { rec.start(); } catch { return stopVoice(); }

  // Stilhedsdetektion
  const t0 = performance.now(); let spokeAt = 0, lastLoud = 0;
  const tick = () => {
    if (!V.on || V.rec !== rec || rec.state !== "recording") return;
    const level = rms();
    setAmp(level * 6);                         // kuglen reagerer på din stemme
    const now = performance.now();
    if (level > 0.03) { if (!spokeAt) spokeAt = now; lastLoud = now; if (V.phase !== "hearing") setPhase("hearing"); }
    const dur = now - t0;
    const stop = (spokeAt && now - lastLoud > 1100 && now - spokeAt > 500) // pause efter tale
      || dur > 15000                                                        // maks 15s
      || (!spokeAt && dur > 9000);                                          // intet sagt på 9s → nulstil
    if (stop) { try { rec.stop(); } catch {} return; }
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
  if (!blob || blob.size < 1200) { if (V.on) listen(); return; } // for lidt lyd → lyt igen
  setPhase("thinking");
  try {
    const lang = state.settings.lang === "en" ? "en" : "da";
    const res = await fetch(STT_API + "?lang=" + lang, { method: "POST", headers: { "Content-Type": blob.type || "audio/webm" }, body: blob });
    const data = await res.json().catch(() => ({}));
    const text = (data.text || "").trim();
    const h = $("#vHeard"); if (h) h.textContent = text ? "“" + text + "”" : "";
    if (!text) { if (V.on) listen(); return; }     // hørte ingenting → lyt videre
    await handle(text);
  } catch (e) { toast("Stemme-fejl: " + (e.message || e)); if (V.on) listen(); }
}

async function handle(text) {
  let answer = "";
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
  else { try { answer = await sendMessage(text); } catch (e) { answer = "Beklager, der opstod en fejl."; } }
  const a = $("#vAnswer"); if (a) a.textContent = stripActions(answer).slice(0, 2000);
  await speak(answer);
  if (V.on) listen();                              // videre i samtalen af sig selv
}

export async function startVoice() {
  if (V.on) return;
  if (isNative()) {
    V.on = true; V.idle = 0; setPhase("listening");
    await speak(state.settings.lang === "en" ? "Hi, I'm listening." : "Hej, jeg lytter.");
    if (V.on) listen();
    return;
  }
  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
    return toast("Denne browser understøtter ikke optagelse. Opdatér iOS/Chrome.");
  }
  V.on = true; setPhase("listening");
  try {
    V.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
  } catch { V.on = false; setPhase("off"); return toast("Giv Jarvis adgang til mikrofonen"); }
  try {
    V.ac = new (window.AudioContext || window.webkitAudioContext)();
    await V.ac.resume();
    const src = V.ac.createMediaStreamSource(V.stream);
    V.analyser = V.ac.createAnalyser(); V.analyser.fftSize = 2048; V.data = new Uint8Array(V.analyser.fftSize);
    src.connect(V.analyser);
  } catch {}
  V.mime = pickMime();
  // Kort hilsen i selve trykket låser oplæsning op på iOS – derefter lytter vi.
  const hi = state.settings.lang === "en" ? "Hi, I'm listening." : "Hej, jeg lytter.";
  await speak(hi);
  if (V.on) listen();
}

export function stopVoice() {
  V.on = false; V.speaking = false;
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
      Assistent: ${esc(AGENTS[state.settings.agent]?.name || "")}.</p>
    <p id="vHeard" class="muted" style="text-align:center;min-height:22px"></p>
    <div id="vAnswer" style="max-width:640px;white-space:pre-wrap;text-align:center;margin-top:6px"></div>
  </div>`;
  if (ok) {
    const toggle = () => (V.on ? stopVoice() : startVoice());
    $("#vToggle").onclick = toggle;
    $("#jorb").onclick = toggle;
  }
  // Den levende kerne inde i kuglen: bølger med stemmen og lyser op når Jarvis tænker
  try {
    const j = $("#jorb");
    if (j && document.documentElement.dataset.theme !== "precision") {
      j.classList.add("has-core");
      (document.documentElement.dataset.theme === "reactor" ? mountReactor : mountHud)(j, { onPulse: Pulse.onPulse, getPulse: () => Pulse.pulse, size: document.documentElement.dataset.theme === "reactor" ? 420 : 260, nodes: 140, mode: Pulse.pulse.state });
    }
  } catch (e) { console.warn("kerne:", e); }
}
