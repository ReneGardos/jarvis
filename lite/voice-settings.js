// Indstillinger → "Stemme og telefon": ét sted til alt om stemmer.
//   1. Når Jarvis taler med dig  – Jarvis' egen stemme (aldrig din klon, medmindre du selv vælger den)
//   2. Stemmer                   – dit bibliotek: klon en stemme (din egen eller en, du har lov til at bruge)
//   3. Når Jarvis ringer op      – opkaldsstemme (fx din klon), dit eget nummer, Bland-forbindelse
import { $, esc, state, save, toast } from "./core.js";
import { closeMic, openMic, recordOnce, unlockInGesture } from "./mic.js";
import { ownAiConfig } from "./own-ai.js";
import { CLONE_TEXT, cloneOwnVoice, ownVoiceInfo } from "./own-voice.js";
import { cloneCallVoice, phoneStatus, savePhoneSettings } from "./phone.js";
import { TEMPO, loadOwnVoices, loadServerVoices, setVoiceChoice, tryVoice, voiceOptionsHtml } from "./voice.js";
import { isConnected } from "./account.js";

export function voiceCardHTML() {
  return `<div class="card" id="voiceCard"><h3 style="margin-top:0">Stemme og telefon</h3>
    <h4 class="vs-h">Når Jarvis taler med dig</h4>
    <label>Jarvis' stemme<select id="vsTalk">${voiceOptionsHtml()}</select></label>
    <div class="row" style="gap:6px;margin-top:6px;flex-wrap:wrap;align-items:end">
      <label style="flex:1;min-width:140px">Tempo<select id="vsTempo">${Object.entries(TEMPO).map(([k, v]) => `<option value="${k}" ${(state.settings.voiceTempo || "calm") === k ? "selected" : ""}>${v[0]}</option>`).join("")}</select></label>
      <button class="btn ghost sm" id="vsTry" type="button">Hør stemmen</button></div>
    <p class="muted" id="vsNote" style="font-size:12px;margin:4px 0 0"></p>

    <h4 class="vs-h">Stemmer</h4>
    <div id="vsLib" class="muted" style="font-size:13px">Henter …</div>
    <div class="row" style="gap:6px;margin-top:8px;flex-wrap:wrap">
      <input id="vsName" placeholder="Navn, fx Min stemme" style="flex:1;min-width:150px" maxlength="60" value="${esc(firstName() ? firstName() + "s stemme" : "Min stemme")}" />
      <button class="btn sm" id="vsClone" type="button">Klon en stemme</button></div>
    <div id="vsCloneBox"></div>

    <h4 class="vs-h">Når Jarvis ringer op for dig</h4>
    <div id="vsPhone" class="muted" style="font-size:13px">${isConnected() ? "Henter …" : "Log ind på serveren (Konto) for at bruge opkald."}</div>
  </div>`;
}

const firstName = () => String(state.settings.profile?.navn || "").trim().split(" ")[0];

export function wireVoiceCard(root, { go } = {}) {
  const note = (t) => { const n = root.querySelector("#vsNote"); if (n) n.textContent = t; };
  const fillTalk = () => { const s = root.querySelector("#vsTalk"); if (s) s.innerHTML = voiceOptionsHtml(); };
  root.querySelector("#vsTalk").onchange = (e) => { setVoiceChoice(e.target.value); tryVoice(root.querySelector("#vsNote")); };
  root.querySelector("#vsTempo").onchange = (e) => { state.settings.voiceTempo = e.target.value; save("settings"); tryVoice(root.querySelector("#vsNote")); };
  root.querySelector("#vsTry").onclick = () => tryVoice(root.querySelector("#vsNote"));
  root.querySelector("#vsClone").onclick = () => cloneFlow(root, () => { drawLib(); drawPhone(); fillTalk(); });
  loadServerVoices().then(fillTalk);
  let phone = null;

  async function drawLib() {
    const box = root.querySelector("#vsLib"); if (!box) return;
    const rows = [];
    if (ownAiConfig()) {
      const own = await ownVoiceInfo();
      if (own.ok) { await loadOwnVoices(); fillTalk(); for (const v of own.voices.filter((x) => x.id !== "default")) rows.push({ name: v.name || v.id, where: "din server", talk: state.settings.voiceEngine === "own" && state.settings.ownVoiceId === v.id }); }
    }
    for (const v of (phone?.voices || []).filter((x) => x.own)) rows.push({ name: v.name, where: "Bland", call: phone.call_voice === v.id });
    box.innerHTML = rows.length
      ? `<ul class="vs-list">${rows.map((r) => `<li><b>${esc(r.name)}</b> <span class="muted">· ${esc(r.where)}${r.talk ? " · Jarvis taler med den" : ""}${r.call ? " · bruges ved opkald" : ""}</span></li>`).join("")}</ul>`
      : "Ingen klonede stemmer endnu. Tryk \"Klon en stemme\" og læs en kort tekst højt.";
  }

  async function drawPhone() {
    const box = root.querySelector("#vsPhone"); if (!box || !isConnected()) return drawLib();
    try { phone = await phoneStatus(); } catch (e) { box.textContent = "Kunne ikke hente opkalds-indstillinger: " + (e.message || e); return drawLib(); }
    if (!phone.bland) {
      box.innerHTML = `<p style="margin:0 0 6px">Opkald går gennem <b>Bland</b>: Jarvis ringer, taler dansk med den stemme, du vælger, og fortæller dig bagefter, hvordan det gik. Hvert opkald kræver dit ja.</p>
        <button class="btn sm" id="vsBland" type="button">Forbind Bland</button>
        <p class="muted" style="font-size:12px;margin:6px 0 0">Opret en konto på bland.ai → API Keys → indsæt nøglen. Opkald koster pr. minut hos Bland.</p>`;
      box.querySelector("#vsBland").onclick = () => go?.("forbindelser");
      return drawLib();
    }
    const vs = phone.voices || [];
    box.innerHTML = `<label>Stemme ved opkald<select id="vsCall"><option value="">Blands standardstemme</option>
        ${vs.filter((v) => v.own).length ? `<optgroup label="Dine stemmer">${vs.filter((v) => v.own).map((v) => `<option value="${esc(v.id)}" ${phone.call_voice === v.id ? "selected" : ""}>${esc(v.name)}</option>`).join("")}</optgroup>` : ""}
        <optgroup label="Blands stemmer">${vs.filter((v) => !v.own).map((v) => `<option value="${esc(v.id)}" ${phone.call_voice === v.id ? "selected" : ""}>${esc(v.name)}</option>`).join("")}</optgroup></select></label>
      <label style="margin-top:8px">Dit nummer (det modtageren ser)
        <div class="row" style="gap:6px"><input id="vsFrom" inputmode="tel" placeholder="+45 …" value="${esc(phone.from_number || "")}" style="flex:1" /><button class="btn ghost sm" id="vsFromSave" type="button">Gem</button></div></label>
      <p class="muted" style="font-size:12px;margin:6px 0 0">Nummeret skal være dit og lagt ind hos Bland (købt hos Bland eller dit eget via Twilio). Tomt = Blands nummer. Nøglen til eget Twilio-nummer sættes på siden Telefon.
        Jarvis siger altid først, at det er din AI-assistent, der ringer. ${phone.calls_today}/${phone.max_per_day} opkald i dag.
        Bed om et opkald i chatten, fx "ring til Restaurant X på 33 44 55 66 og bestil bord til 4 fredag kl. 19".</p>
      ${phone.error ? `<p class="warnbox" style="font-size:12px">${esc(phone.error)}</p>` : ""}`;
    box.querySelector("#vsCall").onchange = async (e) => {
      const o = e.target.selectedOptions[0];
      try { await savePhoneSettings({ call_voice: e.target.value, call_voice_name: e.target.value ? o.textContent.trim() : "" }); phone.call_voice = e.target.value; toast("Opkaldsstemme gemt"); drawLib(); }
      catch (err) { toast("⚠️ " + (err.message || err)); }
    };
    box.querySelector("#vsFromSave").onclick = async () => {
      try { const r = await savePhoneSettings({ from_number: box.querySelector("#vsFrom").value.trim() }); box.querySelector("#vsFrom").value = r.from_number; toast("Nummer gemt"); }
      catch (err) { toast("⚠️ " + (err.detail || err.message || err)); }
    };
    drawLib();
  }
  drawPhone();
}

/**
 * Klon en stemme: vis en dansk tekst, optag den (24 kHz) og send klippet til de steder, der kan bruge den:
 * din egen server (VoiceStudio – Jarvis kan tale med den) og Bland (opkald). Klonen bliver opkaldsstemme,
 * men Jarvis beholder sin egen stemme, når den taler med dig.
 */
async function cloneFlow(root, done) {
  const box = root.querySelector("#vsCloneBox"), name = (root.querySelector("#vsName").value || "Min stemme").trim().slice(0, 60);
  const targets = [];
  if (ownAiConfig()) targets.push("own");
  if (isConnected()) { try { if ((await phoneStatus()).bland) targets.push("bland"); } catch {} }
  if (!targets.length) {
    box.innerHTML = `<div class="warnbox" style="margin-top:8px">Der er ikke noget sted at gemme stemmen endnu. Forbind <b>Bland</b> (til opkald) herunder,
      eller sæt din <b>egen AI-server</b> op (Indstillinger → Egen AI-server) – så kan Jarvis også tale med stemmen.</div>`;
    return;
  }
  box.innerHTML = `<div class="card" style="margin-top:8px;padding:12px">
    <b>Læs denne tekst højt i dit normale tempo</b><p style="margin:6px 0 10px;line-height:1.5">${esc(CLONE_TEXT)}</p>
    <p class="muted" style="font-size:12px;margin:0 0 8px">Sid et stille sted, 20-30 cm fra telefonen. Klon kun din egen stemme eller en, du har lov til at bruge.</p>
    <div class="row" style="gap:6px"><button class="btn sm" id="vsRec" type="button">Start optagelse</button><span id="vsMsg" class="muted" style="font-size:13px"></span></div></div>`;
  const msg = (t) => { const m = box.querySelector("#vsMsg"); if (m) m.textContent = t; };
  const btn = box.querySelector("#vsRec");
  btn.onclick = async () => {
    if (btn.dataset.rec) { recordOnce.stop?.(); return; }
    unlockInGesture();
    try { await openMic(); } catch (e) { return msg("Fik ikke adgang til mikrofonen: " + (e.message || e)); }
    btn.dataset.rec = "1"; btn.textContent = "Stop optagelse";
    const r = await recordOnce({ rate: 24000, onLevel: (lv) => { if (btn.dataset.rec) msg(`Optager … ${"▮".repeat(Math.min(10, Math.round(lv * 60)))}`); }, decide: ({ ms }) => ms > 45_000 });
    delete btn.dataset.rec; btn.textContent = "Optag igen";
    closeMic("klon færdig");
    if (!r.blob || r.seconds < 8) return msg("For kort – læs hele teksten op (mindst 10 sekunder).");
    msg("Laver stemmen …");
    const ok = [], bad = [];
    if (targets.includes("own")) { try { await cloneOwnVoice(r.blob, { name }); ok.push("din server"); } catch (e) { bad.push("din server: " + e.message); } }
    if (targets.includes("bland")) { try { await cloneCallVoice(r.blob, name); ok.push("Bland (bruges nu ved opkald)"); } catch (e) { bad.push("Bland: " + e.message); } }
    box.innerHTML = `<p style="font-size:13px;margin-top:8px">${ok.length ? `✓ "${esc(name)}" er gemt hos ${esc(ok.join(" og "))}.` : ""}${bad.length ? `<br><span class="warn">${esc(bad.join(" · "))}</span>` : ""}
      ${ok.includes("din server") ? "<br><span class=\"muted\">Vil du høre Jarvis tale med den, så vælg den under \"Jarvis' stemme\" ovenfor.</span>" : ""}</p>`;
    done?.();
  };
}
