// Stemme: bruger telefonens INDBYGGEDE talegenkendelse (SpeechRecognition) + indbygget oplæsning.
// Ingen download, ingen tunge modeller → kan ikke crashe/reloade telefonen. Svaret kommer fra samme AI
// som chatten (server eller lokal). Turbaseret: lyt → svar → læs op → lyt igen.
import { $, AGENTS, aiReady, esc, state, toast, stripActions } from "./core.js";
import { sendMessage, speakText } from "./app.js";

const SR = typeof window !== "undefined" && (window.SpeechRecognition || window.webkitSpeechRecognition);
const V = { on: false, state: "off", rec: null, heard: "" };
const LABEL = { off: "Tryk for at tale", idle: "Lytter…", listening: "Jeg hører dig…", thinking: "Tænker…", speaking: "Taler – tryk stop for at afbryde" };

function setState(s) {
  V.state = s;
  const l = $("#vLabel"); if (l) l.textContent = LABEL[s];
  const o = $("#bigOrb");
  if (o) { o.classList.toggle("off", s === "off"); o.classList.toggle("speaking", s === "speaking"); }
  const t = $("#vToggle"); if (t) t.textContent = V.on ? "Stop" : "Tal med Jarvis";
}

function listen() {
  if (!V.on) return;
  V.heard = "";
  let rec;
  try { rec = new SR(); } catch { toast("Stemme kunne ikke starte"); return stopVoice(); }
  rec.lang = state.settings.lang === "en" ? "en-US" : "da-DK";
  rec.continuous = false;
  rec.interimResults = true;
  rec.maxAlternatives = 1;
  rec.onresult = (e) => {
    let txt = "";
    for (let i = 0; i < e.results.length; i++) txt += e.results[i][0].transcript;
    V.heard = txt.trim();
    const h = $("#vHeard"); if (h) h.textContent = V.heard ? "“" + V.heard + "”" : "";
    if (V.state === "idle" && V.heard) setState("listening");
  };
  rec.onerror = (e) => {
    if (e.error === "not-allowed" || e.error === "service-not-allowed") { toast("Giv adgang til mikrofonen"); stopVoice(); }
    // no-speech / aborted er normale – løkken fortsætter via onend
  };
  rec.onend = () => {
    if (!V.on) return;
    const text = V.heard.trim();
    if (text) process(text);
    else setTimeout(listen, 150);
  };
  V.rec = rec;
  try { rec.start(); setState("idle"); } catch { setTimeout(listen, 300); }
}

async function process(text) {
  setState("thinking");
  if (!aiReady()) { await say(state.settings.lang === "en" ? "The AI is not ready." : "AI'en er ikke klar endnu."); return next(); }
  let answer = "";
  try { answer = await sendMessage(text); } catch (e) { answer = "Der opstod en fejl: " + e.message; }
  const a = $("#vAnswer"); if (a) a.textContent = stripActions(answer).slice(0, 2000);
  await say(stripActions(answer));
  next();
}

function next() { if (V.on) listen(); }

function say(text) {
  return new Promise((resolve) => {
    if (!text.trim()) return resolve();
    setState("speaking");
    let done = false;
    const finish = () => { if (done) return; done = true; resolve(); };
    const u = speakText(text);
    if (u) { u.onend = finish; u.onerror = finish; }
    setTimeout(finish, Math.max(3500, Math.min(text.length * 90, 30000))); // iOS-sikkerhedsnet
  });
}

export function startVoice() {
  if (!SR) { toast("Denne browser understøtter ikke talegenkendelse"); return; }
  V.on = true;
  listen();
  setState("idle");
}

export function stopVoice() {
  V.on = false;
  try { if (V.rec) { V.rec.onend = null; V.rec.stop(); } } catch {}
  V.rec = null;
  try { speechSynthesis.cancel(); } catch {}
  setState("off");
}

export function renderVoice() {
  const supported = !!SR;
  $("#view").innerHTML = `<div class="voice">
    <div class="big-orb ${V.on ? "" : "off"}" id="bigOrb"></div>
    <div id="vLabel" style="font-size:18px;margin-bottom:18px">${V.on ? LABEL[V.state] : LABEL.off}</div>
    ${supported
      ? `<button class="btn" id="vToggle" type="button">${V.on ? "Stop" : "Tal med Jarvis"}</button>`
      : `<div class="warnbox" style="max-width:440px">Talegenkendelse understøttes ikke i denne browser. Du kan stadig skrive i chatten og få svar læst op med 🔊.</div>`}
    <p class="muted" style="text-align:center;max-width:460px;margin-top:22px">
      Tryk og tal. Jarvis svarer og lytter så videre af sig selv.<br>
      Assistent: ${esc(AGENTS[state.settings.agent]?.name || "")}.</p>
    <p id="vHeard" class="muted" style="text-align:center"></p>
    <div id="vAnswer" style="max-width:640px;white-space:pre-wrap;text-align:center;margin-top:6px"></div>
  </div>`;
  if (supported) $("#vToggle").onclick = () => { V.on ? stopVoice() : startVoice(); };
}
