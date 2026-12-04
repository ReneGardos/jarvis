// Møde-assistent: løbende udskrift med tidsstempler, egne noter, spørgsmål undervejs, AI-opsummering med
// handlingspunkter, arkiv med søgning og Markdown-eksport. LYDEN GEMMES ALDRIG – kun teksten.
// Udskrift: korte lydstykker (ca. 20 s) sendes til talegenkendelse og kasseres straks bagefter.
import { $, esc, generate, save, state, STT_API, toast, uid } from "./core.js";
import { md } from "./md.js";

const SEG_MS = 20000;
const M = { on: false, stream: null, rec: null, current: null, timer: null, started: 0, queue: Promise.resolve() };

// ---------------- rene hjælpere (testes i node) ----------------
export const clock = (ms) => { const s = Math.max(0, Math.round(ms / 1000)); return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`; };

export function transcriptText(m) {
  return (m.segments || []).map((s) => `[${clock(s.t)}] ${s.text}`).join("\n");
}

export function toMarkdown(m) {
  const d = new Date(m.startedAt).toLocaleString("da-DK", { dateStyle: "long", timeStyle: "short" });
  return [`# ${m.title || "Møde"}`, `*${d} · ${clock((m.endedAt || m.startedAt) - m.startedAt)}*`, "",
    m.summary ? "## Opsummering\n\n" + m.summary + "\n" : "",
    m.notes ? "## Noter\n\n" + m.notes + "\n" : "",
    (m.qa || []).length ? "## Spørgsmål undervejs\n\n" + m.qa.map((q) => `**${q.q}**\n\n${q.a}`).join("\n\n") + "\n" : "",
    "## Udskrift\n\n" + (transcriptText(m) || "_Ingen tale registreret._")].filter(Boolean).join("\n");
}

/** Handlingspunkter fra opsummeringen: linjer der starter med "- [ ]" (eventuelt med "(ansvarlig, frist)"). */
export function actionItems(summary) {
  return String(summary || "").split("\n").map((l) => l.match(/^\s*[-*]\s*\[ \]\s*(.+)$/)).filter(Boolean).map((m) => m[1].trim());
}

export function searchMeetings(list, q) {
  const words = String(q || "").toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return list;
  return list.filter((m) => {
    const hay = [m.title, m.notes, m.summary, transcriptText(m)].join(" ").toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}

export const SUMMARY_PROMPT = `Du opsummerer et møde ud fra en automatisk udskrift (kan indeholde fejl). Skriv på dansk:

**Kort resumé** (3–5 sætninger)

**Beslutninger**
- …

**Handlingspunkter**
- [ ] Hvad (ansvarlig, frist) – kun hvis det faktisk blev sagt; skriv "ukendt" hvis ansvarlig/frist ikke blev nævnt

Opdigt intet. Står noget ikke i udskriften eller noterne, så skriv det ikke.`;

// ---------------- optagelse ----------------
function pickMime() {
  for (const t of ["audio/webm;codecs=opus", "audio/mp4", "audio/webm", "audio/ogg"]) if (window.MediaRecorder?.isTypeSupported?.(t)) return t;
  return "";
}

async function transcribe(blob, t) {
  if (!blob || blob.size < 2000) return;
  try {
    const lang = state.settings.lang === "en" ? "en" : "da";
    const res = await fetch(STT_API + "?lang=" + lang, { method: "POST", headers: { "Content-Type": blob.type || "audio/webm" }, body: blob });
    const data = await res.json().catch(() => ({}));
    const text = (data.text || "").trim();
    if (text && M.current) { M.current.segments.push({ t, text }); save("meetings"); paintTranscript(); }
    if (!res.ok) setStatus("Talegenkendelsen svarede ikke – fortsætter med næste stykke.");
  } catch { setStatus("Ingen forbindelse til talegenkendelsen – noterne virker stadig."); }
}

function segment() {
  if (!M.on || !M.stream) return;
  const mime = pickMime();
  const rec = new MediaRecorder(M.stream, mime ? { mimeType: mime } : undefined);
  const chunks = [], t = Date.now() - M.started;
  rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  rec.onstop = () => { const b = new Blob(chunks, { type: rec.mimeType || mime }); chunks.length = 0; M.queue = M.queue.then(() => transcribe(b, t)); };
  rec.start();
  M.rec = rec;
  M.timer = setTimeout(() => { if (rec.state === "recording") rec.stop(); segment(); }, SEG_MS);
}

async function start() {
  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) return toast("Denne browser kan ikke optage lyd.");
  try { M.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); }
  catch { return toast("Giv Jarvis adgang til mikrofonen"); }
  M.on = true; M.started = Date.now();
  M.current = { id: uid(), title: $("#mtTitle")?.value.trim() || "Møde " + new Date().toLocaleDateString("da-DK"), startedAt: M.started,
    endedAt: 0, segments: [], notes: "", qa: [], summary: "", updatedAt: Date.now() };
  state.meetings = [M.current, ...(state.meetings || [])];
  save("meetings");
  segment();
  renderLive();
}

async function stop() {
  M.on = false;
  clearTimeout(M.timer);
  try { if (M.rec?.state === "recording") M.rec.stop(); } catch {}
  M.stream?.getTracks().forEach((t) => t.stop());
  M.stream = null;
  setStatus("Afslutter udskriften…");
  await M.queue;                                   // vent på de sidste lydstykker
  const m = M.current;
  m.endedAt = Date.now(); m.notes = $("#mtNotes")?.value || m.notes; m.updatedAt = Date.now();
  save("meetings");
  M.current = null;
  return m;
}

async function summarize(m) {
  const text = transcriptText(m);
  if (!text && !m.notes) { m.summary = ""; return toast("Der er ingen udskrift eller noter at opsummere."); }
  try {
    m.summary = String(await generate([{ role: "system", content: SUMMARY_PROMPT },
      { role: "user", content: `Mødetitel: ${m.title}\n\nNoter:\n${m.notes || "(ingen)"}\n\nUdskrift:\n${text.slice(-60000)}` }], { tier: "reasoning", maxTokens: 1200 }) || "").trim();
    m.updatedAt = Date.now(); save("meetings");
  } catch (e) { toast("Opsummering fejlede: " + (e.message || e), 6000); }
}

// ---------------- visning ----------------
let host, nav, openId = null, query = "";
const setStatus = (t) => { const el = $("#mtStatus"); if (el) el.textContent = t; };

export function renderMeeting(mount, { go }) {
  host = mount; nav = go;
  if (M.on) return renderLive();
  if (openId) return renderOne(openId);
  const list = searchMeetings(state.meetings || [], query);
  host.innerHTML = `
    <h2>Møde-assistent</h2>
    <p class="muted">Løbende udskrift, dine noter og en opsummering med handlingspunkter bagefter. Lyden gemmes ikke – kun teksten.
      Fortæl de andre i mødet, at du tager noter med Jarvis.</p>
    <div class="card row" style="gap:8px"><input id="mtTitle" placeholder="Mødets titel (valgfri)" style="flex:1 1 220px" maxlength="80">
      <button class="btn" id="mtStart">Start møde</button></div>
    <h3>Arkiv</h3>
    <input id="mtSearch" type="search" placeholder="Søg i tidligere møder" value="${esc(query)}" style="width:100%;margin-bottom:10px">
    <div class="card" style="padding:4px 16px">${list.map((m) => `<div class="item"><div class="body">
      <button class="linkrow" data-open="${m.id}"><span>${esc(m.title)}</span></button>
      <div class="sub">${new Date(m.startedAt).toLocaleString("da-DK", { dateStyle: "medium", timeStyle: "short" })} · ${clock((m.endedAt || m.startedAt) - m.startedAt)} · ${(m.segments || []).length} afsnit${m.summary ? " · opsummeret" : ""}</div></div></div>`).join("")
      || `<div class="empty">${query ? "Ingen møder matcher søgningen." : "Ingen møder endnu."}</div>`}</div>`;
  $("#mtStart").onclick = start;
  $("#mtSearch").oninput = (e) => { query = e.target.value; const pos = e.target.selectionStart; renderMeeting(host, { go: nav }); const i = $("#mtSearch"); i.focus(); i.setSelectionRange(pos, pos); };
  host.querySelectorAll("[data-open]").forEach((b) => (b.onclick = () => { openId = b.dataset.open; renderMeeting(host, { go: nav }); }));
}

function renderLive() {
  const m = M.current;
  host.innerHTML = `
    <h2>${esc(m.title)}</h2>
    <div class="row" style="justify-content:space-between;align-items:center">
      <span class="rec-dot" aria-hidden="true"></span><b id="mtClock" class="mt-clock">00:00</b>
      <span id="mtStatus" class="muted" style="flex:1;font-size:12.5px">Lytter – teksten kommer i bidder af ca. 20 sekunder.</span>
      <button class="btn danger sm" id="mtStop">Afslut møde</button></div>
    <div class="mt-grid">
      <section class="card"><h3 style="margin-top:0">Udskrift</h3><div id="mtTranscript" class="mt-transcript" aria-live="polite"></div></section>
      <section class="card"><h3 style="margin-top:0">Noter</h3><textarea id="mtNotes" rows="8" placeholder="Dine egne noter">${esc(m.notes)}</textarea>
        <h3>Spørg om mødet</h3><form id="mtAsk" class="row" style="gap:6px"><input id="mtQ" placeholder="Fx hvad blev prisen?" style="flex:1"><button class="btn sub sm">Spørg</button></form>
        <div id="mtAnswers">${(m.qa || []).map(qaHtml).join("")}</div></section>
    </div>`;
  paintTranscript();
  const tick = () => { const c = $("#mtClock"); if (!c || !M.on) return; c.textContent = clock(Date.now() - M.started); setTimeout(tick, 1000); };
  tick();
  $("#mtNotes").oninput = (e) => { m.notes = e.target.value; m.updatedAt = Date.now(); save("meetings"); };
  $("#mtAsk").onsubmit = async (e) => {
    e.preventDefault();
    const q = $("#mtQ").value.trim(); if (!q) return;
    $("#mtQ").value = "";
    const entry = { q, a: "Tænker…" }; m.qa.push(entry); $("#mtAnswers").innerHTML = m.qa.map(qaHtml).join("");
    try {
      entry.a = String(await generate([{ role: "system", content: "Svar kort på dansk ud fra mødeudskriften og noterne. Står svaret ikke der, så sig det." },
        { role: "user", content: `Noter:\n${m.notes}\n\nUdskrift:\n${transcriptText(m).slice(-40000)}\n\nSpørgsmål: ${q}` }], { tier: "fast", maxTokens: 400 }) || "").trim();
    } catch (x) { entry.a = "Kunne ikke svare: " + (x.message || x); }
    save("meetings"); const box = $("#mtAnswers"); if (box) box.innerHTML = m.qa.map(qaHtml).join("");
  };
  $("#mtStop").onclick = async (e) => {
    e.target.disabled = true;
    const done = await stop();
    openId = done.id; renderOne(done.id);
    setStatus("Opsummerer…");
    await summarize(done);
    if (openId === done.id) renderOne(done.id);
  };
}
const qaHtml = (x) => `<div class="mt-qa"><b>${esc(x.q)}</b><div>${esc(x.a)}</div></div>`;

function paintTranscript() {
  const el = $("#mtTranscript"); if (!el || !M.current) return;
  el.innerHTML = M.current.segments.map((s) => `<p><time>${clock(s.t)}</time> ${esc(s.text)}</p>`).join("") || `<p class="muted">Venter på første tale…</p>`;
  el.scrollTop = el.scrollHeight;
}

function renderOne(id) {
  const m = (state.meetings || []).find((x) => x.id === id);
  if (!m) { openId = null; return renderMeeting(host, { go: nav }); }
  const items = actionItems(m.summary);
  host.innerHTML = `
    <button class="linkbtn" id="mtBack">← Alle møder</button>
    <h2>${esc(m.title)}</h2>
    <div class="muted" style="margin-bottom:10px">${new Date(m.startedAt).toLocaleString("da-DK", { dateStyle: "long", timeStyle: "short" })} · ${clock((m.endedAt || m.startedAt) - m.startedAt)}</div>
    <div class="row" style="gap:6px;margin-bottom:12px">
      <button class="btn sub sm" id="mtSum">${m.summary ? "Opsummér igen" : "Opsummér"}</button>
      ${items.length ? `<button class="btn sm" id="mtTasks">Opret ${items.length} opgave${items.length === 1 ? "" : "r"}</button>` : ""}
      <button class="btn ghost sm" id="mtMd">Eksportér (Markdown)</button>
      <button class="btn ghost sm" id="mtDel">Slet</button></div>
    <section class="card"><h3 style="margin-top:0">Opsummering</h3><div id="mtSummary" class="mt-summary">${m.summary ? md(m.summary) : `<span class="muted">Ingen endnu.</span>`}</div></section>
    ${m.notes ? `<section class="card"><h3 style="margin-top:0">Noter</h3><div style="white-space:pre-wrap">${esc(m.notes)}</div></section>` : ""}
    <section class="card"><h3 style="margin-top:0">Udskrift</h3><div class="mt-transcript">${(m.segments || []).map((s) => `<p><time>${clock(s.t)}</time> ${esc(s.text)}</p>`).join("") || `<p class="muted">Ingen tale registreret.</p>`}</div></section>`;
  $("#mtBack").onclick = () => { openId = null; renderMeeting(host, { go: nav }); };
  $("#mtSum").onclick = async (e) => { e.target.disabled = true; e.target.textContent = "Opsummerer…"; await summarize(m); renderOne(id); };
  $("#mtTasks")?.addEventListener("click", () => {
    for (const t of items) state.tasks.unshift({ id: uid(), title: t.slice(0, 200), due: null, priority: 2, done: false, createdAt: Date.now(), source: "møde" });
    save("tasks"); toast(`${items.length} opgave${items.length === 1 ? "" : "r"} oprettet`);
  });
  $("#mtMd").onclick = () => {
    const url = URL.createObjectURL(new Blob([toMarkdown(m)], { type: "text/markdown" }));
    const a = Object.assign(document.createElement("a"), { href: url, download: `${(m.title || "mode").replace(/[^\wæøåÆØÅ -]+/g, "").trim() || "mode"}.md` });
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 2000);
  };
  $("#mtDel").onclick = () => {
    if (!confirm("Slet mødet permanent?")) return;
    state.meetings = state.meetings.filter((x) => x.id !== id); save("meetings"); openId = null; renderMeeting(host, { go: nav });
  };
}
