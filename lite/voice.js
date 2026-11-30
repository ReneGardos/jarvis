// Stemme: telefonens INDBYGGEDE talegenkendelse (SpeechRecognition) + indbygget oplæsning.
// Ingen download, intet tungt → kan ikke crashe/reloade. Samtale-loop som en rigtig samtale:
// lyt → tænk → TAL svaret højt → lyt automatisk videre. Svaret kommer fra samme AI som chatten.
import { $, AGENTS, aiReady, esc, state, toast, stripActions } from "./core.js";
import { sendMessage, speakText } from "./app.js";

const SR = typeof window !== "undefined" && (window.SpeechRecognition || window.webkitSpeechRecognition);
const V = { on: false, phase: "off", rec: null, heard: "", final: "", speaking: false, amp: null, restart: null, silence: null, langTried: false };
const LABEL = {
  off: "Tryk på kuglen for at tale",
  listening: "Lytter – sig noget…",
  hearing: "Jeg hører dig…",
  thinking: "Tænker…",
  speaking: "Jarvis taler…",
};

function setPhase(p) {
  V.phase = p;
  const orb = $("#jorb"); if (orb) orb.className = "jorb s-" + (V.on ? p : "off");
  const l = $("#vLabel"); if (l) l.textContent = V.on ? (LABEL[p] || "") : LABEL.off;
  const t = $("#vToggle"); if (t) t.textContent = V.on ? "Stop" : "Tal med Jarvis";
}
function setAmp(v) { const o = $("#jorb"); if (o) o.style.setProperty("--amp", v.toFixed(3)); }

// ---------------- Oplæsning (tale) ----------------
function speak(text) {
  return new Promise((resolve) => {
    const clean = stripActions(text || "").trim();
    if (!clean) return resolve();
    setPhase("speaking"); V.speaking = true; startPulse();
    let done = false;
    const finish = () => { if (done) return; done = true; V.speaking = false; stopPulse(); resolve(); };
    let u; try { u = speakText(clean); } catch { return finish(); }
    if (u) { u.onend = finish; u.onerror = finish; }
    setTimeout(finish, Math.max(4000, Math.min(clean.length * 75, 40000))); // iOS-sikkerhedsnet
  });
}
// Får "hjernen" til at pulsere i takt med talen
function startPulse() { stopPulse(); V.amp = setInterval(() => setAmp(0.3 + Math.random() * 0.7), 130); }
function stopPulse() { if (V.amp) { clearInterval(V.amp); V.amp = null; } setAmp(0); }

// ---------------- Lytte-loop ----------------
function clearTimers() { clearTimeout(V.restart); clearTimeout(V.silence); }
function stopRec() { try { if (V.rec) { V.rec.onend = V.rec.onresult = V.rec.onerror = null; (V.rec.abort || V.rec.stop).call(V.rec); } } catch {} V.rec = null; }

function listen() {
  if (!V.on || V.speaking) return;
  stopRec(); clearTimers(); V.heard = ""; V.final = "";
  let rec; try { rec = new SR(); } catch { toast("Stemme kunne ikke starte"); return stopVoice(); }
  // Dansk som standard. Virker dansk diktering ikke på enheden, prøver vi uden fast sprog (enhedens eget).
  if (!V.langTried) rec.lang = state.settings.lang === "en" ? "en-US" : "da-DK";
  rec.continuous = false; rec.interimResults = true; rec.maxAlternatives = 1;
  rec.onstart = () => { if (V.on && !V.speaking) setPhase("listening"); };
  rec.onresult = (e) => {
    let interim = "", fin = "";
    for (let i = 0; i < e.results.length; i++) { const r = e.results[i]; (r.isFinal ? (fin += r[0].transcript) : (interim += r[0].transcript)); }
    if (fin) V.final = (V.final + " " + fin).trim();
    V.heard = (V.final + " " + interim).trim();
    const h = $("#vHeard"); if (h) h.textContent = V.heard ? "“" + V.heard + "”" : "";
    if (V.heard) setPhase("hearing");
    // når man holder en lille pause efter at have talt, afsluttes turen og Jarvis svarer
    clearTimeout(V.silence);
    if (V.heard) V.silence = setTimeout(() => { try { rec.stop(); } catch {} }, 1300);
  };
  rec.onerror = (e) => {
    if (e.error === "not-allowed" || e.error === "service-not-allowed") { toast("Giv Jarvis adgang til mikrofonen"); return stopVoice(); }
    if (e.error === "language-not-supported" && !V.langTried) { V.langTried = true; toast("Dansk diktering er ikke slået til på enheden – bruger enhedens sprog."); }
    // no-speech / aborted / network er normale – onend genstarter løkken
  };
  rec.onend = () => {
    if (!V.on) return;
    clearTimeout(V.silence);
    const text = (V.final || V.heard).trim();
    if (text) handle(text);
    else V.restart = setTimeout(listen, 250); // intet hørt → lyt igen
  };
  V.rec = rec;
  try { rec.start(); } catch { V.restart = setTimeout(listen, 400); }
}

async function handle(text) {
  stopRec(); clearTimers(); setPhase("thinking");
  const h = $("#vHeard"); if (h) h.textContent = "“" + text + "”";
  let answer = "";
  if (!aiReady()) answer = state.settings.lang === "en" ? "The AI is not ready yet." : "AI'en er ikke klar endnu.";
  else { try { answer = await sendMessage(text); } catch (e) { answer = "Beklager, der opstod en fejl: " + (e.message || e); } }
  const a = $("#vAnswer"); if (a) a.textContent = stripActions(answer).slice(0, 2000);
  await speak(answer);                       // TALER svaret højt
  if (V.on) V.restart = setTimeout(listen, 350); // og lytter automatisk videre
}

export function startVoice() {
  if (!SR) { toast("Denne browser understøtter ikke talegenkendelse. Prøv Chrome (Android) eller Safari på iOS 17+."); return; }
  V.on = true; V.langTried = false;
  try { speechSynthesis.getVoices(); } catch {}
  // Kort hilsen FØRST (låser oplæsning op i brugertrykket på iOS) → DEREFTER lyt. De to deles, så
  // mikrofon og højttaler ikke spænder ben for hinanden.
  const hi = state.settings.lang === "en" ? "Hi, I'm listening." : "Hej, jeg lytter.";
  speak(hi).then(() => { if (V.on) listen(); });
}

export function stopVoice() {
  V.on = false; V.speaking = false;
  stopRec(); clearTimers(); stopPulse();
  try { speechSynthesis.cancel(); } catch {}
  setPhase("off");
}

export function renderVoice() {
  const supported = !!SR;
  $("#view").innerHTML = `<div class="voice">
    <div class="jorb ${V.on ? "s-" + V.phase : "s-off"}" id="jorb" role="button" aria-label="Tal med Jarvis">
      <div class="ring r3"></div><div class="ring r2"></div><div class="ring r1"></div>
      <div class="glow"></div><div class="core"></div>
    </div>
    <div id="vLabel" style="font-size:18px;margin-bottom:16px">${V.on ? (LABEL[V.phase] || "") : LABEL.off}</div>
    ${supported
      ? `<button class="btn" id="vToggle" type="button">${V.on ? "Stop" : "Tal med Jarvis"}</button>`
      : `<div class="warnbox" style="max-width:440px">Talegenkendelse understøttes ikke i denne browser. Du kan stadig skrive i chatten og få svaret læst op med 🔊.</div>`}
    <p class="muted" style="text-align:center;max-width:470px;margin-top:20px">
      Tryk, og tal. Jarvis svarer dig <b>højt</b> og lytter så videre af sig selv – som en samtale.<br>
      Assistent: ${esc(AGENTS[state.settings.agent]?.name || "")}.</p>
    <p id="vHeard" class="muted" style="text-align:center;min-height:22px"></p>
    <div id="vAnswer" style="max-width:640px;white-space:pre-wrap;text-align:center;margin-top:6px"></div>
  </div>`;
  if (supported) {
    const toggle = () => (V.on ? stopVoice() : startVoice());
    $("#vToggle").onclick = toggle;
    $("#jorb").onclick = toggle;              // man kan trykke direkte på "hjernen"
  }
}
