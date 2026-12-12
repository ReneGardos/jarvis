// Siden "YouTube-studie": kanal → idé → manus (gratis AI) → video (gratis billeder + Jarvis' egen stemme på enheden
// + undertekster, optaget på enheden) → godkendelseskø. Intet udgives, før René trykker "Ja".
// Upload direkte til YouTube kræver, at Google har godkendt appen (audit). Indtil da deles videoen til YouTube-appen.
import { $, esc, generate, save, state, toast } from "./core.js";
import { FORMATS, FREQS, STATUS, advance, awaiting, defaultChannel, imageUrl, kenBurns, nextSlots, parseScript, readSeconds, scriptPrompt, subtitleChunks, ytMeta } from "./yt-studio.js";

const Y = () => (state.settings.yt ||= { kanal: defaultChannel(), episoder: [] });
const persist = () => save("settings");
const busy = new Set();

// ---------- videoer gemmes på enheden (egen lille database, så de overlever genstart) ----------
const DB = "jarvis-yt", STORE = "videos";
function db() {
  return new Promise((res, rej) => { const r = indexedDB.open(DB, 1); r.onupgradeneeded = () => r.result.createObjectStore(STORE); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
}
async function putBlob(key, blob) { const d = await db(); await new Promise((res, rej) => { const t = d.transaction(STORE, "readwrite"); t.objectStore(STORE).put(blob, key); t.oncomplete = res; t.onerror = () => rej(t.error); }); }
async function getBlob(key) { try { const d = await db(); return await new Promise((res) => { const r = d.transaction(STORE).objectStore(STORE).get(key); r.onsuccess = () => res(r.result || null); r.onerror = () => res(null); }); } catch { return null; } }
async function delBlob(key) { try { const d = await db(); d.transaction(STORE, "readwrite").objectStore(STORE).delete(key); } catch {} }

// ---------- råmaterialer: billeder og stemme ----------
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let lastImg = 0;
/** Gratis billede. Uden konto må der højst hentes ét hvert 15. sekund – derfor ventes der imellem. Fejler det, bruges et farvekort. */
async function loadImage(prompt, w, h, seed) {
  const wait = lastImg + (globalThis.__YT_IMG_GAP ?? 15500) - Date.now();
  if (wait > 0) await sleep(wait);
  lastImg = Date.now();
  try {
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 60000);
    const r = await fetch(imageUrl(prompt, { w, h, seed }), { signal: ctl.signal });
    clearTimeout(t);
    if (!r.ok || !/^image\//.test(r.headers.get("content-type") || "")) throw new Error(String(r.status));
    return await createImageBitmap(await r.blob());
  } catch { return null; }
}
/** Gør Jarvis' egen stemme klar (hentes første gang, derefter fra enheden). false = ingen stemme denne gang. */
async function prepareVoice() {
  try {
    const V = await import("./voice.js");
    return await Promise.race([V.prepareLocalVoice(), sleep(globalThis.__YT_VOICE_WAIT ?? 120000).then(() => false)]);
  } catch { return false; }
}
async function voiceFor(text, actx) {
  try {
    const V = await import("./voice.js"), wav = await V.speakLocal(text);
    return wav ? await actx.decodeAudioData(await wav.arrayBuffer()) : null;
  } catch { return null; }
}

// ---------- tegning af ét billede i videoen ----------
const PALETTE = [["#0f2a4a", "#1f6f8b"], ["#3a1c4a", "#8b3a62"], ["#1b3a2a", "#3f8b5f"], ["#4a2a0f", "#b86b2a"]];
function wrap(c, text, maxW) {
  const out = [];
  let line = "";
  for (const w of String(text).split(/\s+/)) { const t = line ? `${line} ${w}` : w; if (c.measureText(t).width > maxW && line) { out.push(line); line = w; } else line = t; }
  if (line) out.push(line);
  return out;
}
export function drawScene(c, W, H, sc, i, p, tSec, sub) {
  const img = sc.img;
  c.fillStyle = "#000"; c.fillRect(0, 0, W, H);
  if (img) {
    const k = kenBurns(p, i), s = Math.max(W / img.width, H / img.height) * k.scale, w = img.width * s, h = img.height * s;
    c.drawImage(img, (W - w) / 2 + k.dx * W, (H - h) / 2 + k.dy * H, w, h);
  } else {
    const [a, b] = PALETTE[i % PALETTE.length], g = c.createLinearGradient(0, 0, W * (0.6 + 0.4 * p), H);
    g.addColorStop(0, a); g.addColorStop(1, b); c.fillStyle = g; c.fillRect(0, 0, W, H);
  }
  const u = Math.min(W, H) / 20;
  const shade = c.createLinearGradient(0, H * 0.55, 0, H); shade.addColorStop(0, "rgba(0,0,0,0)"); shade.addColorStop(1, "rgba(0,0,0,.65)");
  c.fillStyle = shade; c.fillRect(0, H * 0.55, W, H * 0.45);
  c.textAlign = "center"; c.textBaseline = "middle";
  if (sc.overlay) {
    c.font = `800 ${Math.round(u * 1.5)}px system-ui, sans-serif`;
    const lines = wrap(c, sc.overlay.toUpperCase(), W * 0.86), y0 = H * 0.13;
    lines.forEach((l, k) => { c.lineWidth = u * 0.28; c.strokeStyle = "rgba(0,0,0,.75)"; c.strokeText(l, W / 2, y0 + k * u * 1.75); c.fillStyle = "#fff"; c.fillText(l, W / 2, y0 + k * u * 1.75); });
  }
  const cur = sub.find((x) => tSec >= x.from && tSec < x.to) || (tSec >= (sub.at(-1)?.to || 0) ? sub.at(-1) : null);
  if (cur) {
    c.font = `700 ${Math.round(u * 0.95)}px system-ui, sans-serif`;
    const tw = c.measureText(cur.text).width, y = H * (W < H ? 0.78 : 0.86);
    c.fillStyle = "rgba(0,0,0,.6)"; c.beginPath(); c.roundRect?.(W / 2 - tw / 2 - u * 0.5, y - u * 0.8, tw + u, u * 1.6, u * 0.3); c.fill();
    c.fillStyle = "#ffe14d"; c.fillText(cur.text, W / 2, y);
  }
  if (p < 0.06) { c.fillStyle = `rgba(0,0,0,${1 - p / 0.06})`; c.fillRect(0, 0, W, H); }
}

const pickMime = () => ["video/mp4;codecs=avc1,mp4a.40.2", "video/mp4", "video/webm;codecs=vp9,opus", "video/webm"].find((m) => { try { return MediaRecorder.isTypeSupported(m); } catch { return false; } }) || "";

/** Laver hele videoen på enheden. Optager i realtid (en Short tager ca. lige så lang tid som den varer). */
async function renderVideo(ep, onStep) {
  const f = FORMATS[ep.format] || FORMATS.short, W = f.w > f.h ? 1280 : 720, H = f.w > f.h ? 720 : 1280;
  const mime = globalThis.MediaRecorder && HTMLCanvasElement.prototype.captureStream ? pickMime() : "";
  if (!mime) throw new Error("Denne browser kan ikke lave video – prøv Chrome eller Safari på telefonen");
  const actx = new (globalThis.AudioContext || globalThis.webkitAudioContext)();
  await actx.resume?.();
  onStep("Gør stemmen klar …");
  const voiceOk = await prepareVoice(), scenes = [];
  for (const [i, s] of ep.scener.entries()) {
    onStep(`Billede ${i + 1} af ${ep.scener.length} …`);
    const img = await loadImage(s.billede || s.overlay || s.tekst, W, H, (ep.seed || 1) + i);
    onStep(`Stemme ${i + 1} af ${ep.scener.length} …`);
    const audio = voiceOk ? await voiceFor(s.tekst, actx) : null;
    const sec = audio ? audio.duration + 0.45 : readSeconds(s.tekst);
    scenes.push({ ...s, img, audio, sec, sub: subtitleChunks(s.tekst, audio ? audio.duration : sec) });
  }
  const noImg = scenes.filter((s) => !s.img).length, noVoice = scenes.filter((s) => !s.audio).length;
  const cv = document.createElement("canvas"); cv.width = W; cv.height = H;
  const c = cv.getContext("2d"), dest = actx.createMediaStreamDestination();
  // Stille grundtone hele vejen: uden lyd i sporet stopper optageren efter få billeder (scener uden stemme).
  const hush = actx.createOscillator(), mute = actx.createGain(); mute.gain.value = 0; hush.connect(mute); mute.connect(dest); hush.start();
  const stream = new MediaStream([...cv.captureStream(30).getVideoTracks(), ...dest.stream.getAudioTracks()]);
  const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 5_000_000 }), parts = [];
  rec.ondataavailable = (e) => e.data.size && parts.push(e.data);
  const stopped = new Promise((r) => (rec.onstop = r));
  const total = scenes.reduce((a, s) => a + s.sec, 0) + 0.6;
  drawScene(c, W, H, scenes[0], 0, 0, 0, scenes[0].sub);
  rec.start(1000);
  const t0 = actx.currentTime + 0.15;
  let at = t0;
  for (const s of scenes) { s.at = at - t0; if (s.audio) { const src = actx.createBufferSource(); src.buffer = s.audio; src.connect(dest); src.start(at + 0.15); } at += s.sec; }
  await new Promise((done) => {
    const tick = () => {
      const t = actx.currentTime - t0;
      if (t >= total) return done();
      let i = scenes.findIndex((s) => t < s.at + s.sec); if (i < 0) i = scenes.length - 1;
      const s = scenes[i], lt = Math.max(0, t - s.at);
      drawScene(c, W, H, s, i, Math.min(1, lt / s.sec), lt - 0.15, s.sub);
      onStep(`Optager video … ${Math.min(100, Math.round((t / total) * 100))} %`);
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    setTimeout(done, (total + 5) * 1000);   // hvis fanen sover
  });
  rec.stop(); await stopped; try { hush.stop(); } catch {} stream.getTracks().forEach((t) => t.stop()); actx.close?.();
  if (!parts.length) throw new Error("Optagelsen blev tom – prøv igen med appen åben på skærmen");
  // Miniaturebillede: første scene med titlen stort
  const th = document.createElement("canvas"); th.width = W; th.height = H;
  drawScene(th.getContext("2d"), W, H, { ...scenes[0], overlay: ep.titel }, 0, 0.5, -1, []);
  const thumb = await new Promise((r) => th.toBlob(r, "image/jpeg", 0.9));
  return { video: new Blob(parts, { type: mime.split(";")[0] }), thumb, ext: mime.includes("mp4") ? "mp4" : "webm", sec: Math.round(total), noImg, noVoice };
}

// ---------- handlinger ----------
const fileName = (ep, ext) => `${String(ep.titel || "video").toLowerCase().replace(/[^a-z0-9æøå]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "video"}.${ext}`;
function download(blob, name) { const u = URL.createObjectURL(blob), a = document.createElement("a"); a.href = u; a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 8000); }

async function newEpisode(idea, view) {
  const y = Y(), ch = y.kanal;
  if (!ch.emne) { toast("Skriv først, hvad kanalen handler om"); return; }
  const ep = { id: `yt${Date.now().toString(36)}`, status: "manus", format: ch.format, idea, seed: Math.floor(Math.random() * 1e6), lavet: Date.now(), scener: [] };
  busy.add(ep.id); y.episoder.unshift({ ...ep, titel: "Skriver manus …" }); render(view);
  try {
    const raw = await generate(scriptPrompt(ch, idea, y.episoder.slice(1, 12).map((e) => e.titel)), { temperature: 0.8, max_tokens: 2500, json: true });
    Object.assign(y.episoder.find((e) => e.id === ep.id), parseScript(raw, ch.format));
  } catch (e) { y.episoder = y.episoder.filter((x) => x.id !== ep.id); toast(e.message || "Manus kunne ikke laves"); }
  busy.delete(ep.id); persist(); render(view);
}

async function makeVideo(ep, view) {
  if (busy.size) return toast("Vent til den igangværende video er færdig");
  busy.add(ep.id); render(view);
  const line = () => view.querySelector(`[data-step="${ep.id}"]`);
  try {
    const r = await renderVideo(ep, (t) => { const l = line(); if (l) l.textContent = t; });
    await putBlob(ep.id, r.video); await putBlob(`${ep.id}:thumb`, r.thumb);
    Object.assign(ep, { ext: r.ext, sek: r.sec, noter: [r.noImg && `${r.noImg} billede(r) kunne ikke hentes – der er brugt farvebaggrund`, r.noVoice && `${r.noVoice} scene(r) uden stemme (stemmen på enheden var ikke klar)`].filter(Boolean) });
    Object.assign(ep, advance(advance(ep.status === "manus" ? ep : { ...ep, status: "manus" }, "video"), "klar"));
    toast("Videoen er klar – den venter på dit ja");
  } catch (e) { toast(e.message || "Videoen kunne ikke laves"); }
  busy.delete(ep.id); persist(); render(view);
}

async function approve(ep, view) {
  const blob = await getBlob(ep.id);
  if (!blob) return toast("Videofilen findes ikke længere på enheden – tryk “Lav video” igen");
  Object.assign(ep, advance(ep, "godkendt"));
  persist();
  const meta = ytMeta(ep, Y().kanal), text = `${meta.title}\n\n${meta.description}\n\n${meta.tags.map((t) => `#${t.replace(/\s+/g, "")}`).join(" ")}`;
  try { await navigator.clipboard?.writeText(text); } catch {}
  const file = new File([blob], fileName(ep, ep.ext || "webm"), { type: blob.type });
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title: meta.title, text: meta.description.slice(0, 500) }); toast("Vælg YouTube – titel og beskrivelse er kopieret, sæt dem ind"); }
    catch { toast("Deling blev afbrudt – videoen er godkendt, du kan dele den igen"); }
  } else {
    download(blob, file.name);
    globalThis.open?.("https://studio.youtube.com/", "_blank", "noopener");
    toast("Videoen er hentet, og YouTube Studio er åbnet – titel og beskrivelse er kopieret");
  }
  render(view);
}

// ---------- siden ----------
function epCard(ep) {
  const meta = ep.titel && ep.scener?.length ? ytMeta(ep, Y().kanal) : null, b = busy.has(ep.id);
  const scenes = (ep.scener || []).map((s, i) => `<li><b>${esc(s.overlay || `Scene ${i + 1}`)}</b> – ${esc(s.tekst)}</li>`).join("");
  const actions = b ? `<p class="muted" data-step="${ep.id}" role="status" aria-live="polite">${ep.status === "manus" && !ep.scener?.length ? "Skriver manus …" : "Gør klar …"}</p>`
    : ep.status === "manus" ? `<button class="btn" data-yt="make" data-id="${ep.id}" type="button">Lav video</button>`
    : ep.status === "klar" ? `<button class="btn" data-yt="yes" data-id="${ep.id}" type="button">Ja – udgiv</button><button class="btn sub" data-yt="make" data-id="${ep.id}" type="button">Lav om</button>`
    : ep.status === "godkendt" ? `<button class="btn" data-yt="done" data-id="${ep.id}" type="button">Den er lagt op</button><button class="btn sub" data-yt="yes" data-id="${ep.id}" type="button">Del igen</button>` : "";
  return `<article class="card yt-ep" data-ep="${ep.id}">
    <div class="row" style="justify-content:space-between;gap:8px;align-items:flex-start"><h3 style="margin:0">${esc(ep.titel || "Uden titel")}</h3><span class="pill">${esc(STATUS[ep.status] || ep.status)}</span></div>
    ${ep.status !== "manus" ? `<video class="yt-video" data-vid="${ep.id}" controls playsinline preload="metadata"></video>` : ""}
    ${(ep.noter || []).map((n) => `<p class="muted" style="font-size:12px;margin:4px 0">⚠️ ${esc(n)}</p>`).join("")}
    ${scenes ? `<details><summary>Manus (${ep.scener.length} scener${ep.sek ? `, ${ep.sek} sek.` : ""})</summary><ol class="yt-scenes">${scenes}</ol>${meta ? `<p class="muted" style="white-space:pre-wrap;font-size:13px">${esc(meta.description)}</p><p class="muted" style="font-size:12px">${esc(meta.tags.join(", "))}</p>` : ""}</details>` : ""}
    <div class="row" style="gap:8px;flex-wrap:wrap;margin-top:8px">${actions}${b ? "" : `<button class="btn sub" data-yt="del" data-id="${ep.id}" type="button" aria-label="Slet ${esc(ep.titel || "video")}">Slet</button>`}</div>
  </article>`;
}

export function render(view) {
  const y = Y(), ch = y.kanal, q = awaiting(y.episoder), slots = nextSlots(ch, new Date(), 3);
  const fmt = new Intl.DateTimeFormat("da-DK", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  view.innerHTML = `<h2>YouTube-studie</h2>
    <p class="muted" style="margin-top:-6px">Jarvis skriver manus, laver billeder, indtaler og klipper videoen – gratis og på din telefon. Intet bliver lagt op, før du trykker <b>Ja</b>.</p>
    <div class="card yt-queue"><h3 style="margin-top:0">Venter på dit ja (${q.length})</h3>
      ${q.length ? `<p class="muted">Næste planlagte udgivelse: ${esc(slots[0] ? fmt.format(slots[0]) : "–")}</p>` : `<p class="muted">Ingen videoer venter. Lav en ny herunder.</p>`}</div>
    <form class="card yt-new" id="ytNew"><h3 style="margin-top:0">Ny video</h3>
      <label>Idé (valgfri – ellers finder Jarvis selv på en)<input name="idea" maxlength="200" autocomplete="off" placeholder="Fx 3 fejl folk laver med …"></label>
      <div class="row" style="gap:8px;flex-wrap:wrap;margin-top:8px"><button class="btn" type="submit">Skriv manus</button><button class="btn sub" type="button" id="ytFill">Fyld ugen (${slots.length} manus)</button></div></form>
    <div id="ytList">${y.episoder.map(epCard).join("") || ""}</div>
    <details class="card yt-chan" ${ch.emne ? "" : "open"}><summary><b>Kanalen</b>${ch.navn ? ` – ${esc(ch.navn)}` : ""}</summary>
      <form id="ytChan" style="margin-top:8px">
        <label>Kanalens navn<input name="navn" value="${esc(ch.navn)}" maxlength="60" autocomplete="off"></label>
        <label>Hvad handler kanalen om?<textarea name="emne" rows="2" maxlength="300" placeholder="Fx gode råd om rengøring og vinduespudsning">${esc(ch.emne)}</textarea></label>
        <label>Stil og tone<input name="stil" value="${esc(ch.stil)}" maxlength="200" autocomplete="off"></label>
        <label>Format<select name="format">${Object.entries(FORMATS).map(([k, v]) => `<option value="${k}"${k === ch.format ? " selected" : ""}>${esc(v.navn)}</option>`).join("")}</select></label>
        <label>Sprog<select name="sprog"><option value="da"${ch.sprog !== "en" ? " selected" : ""}>Dansk</option><option value="en"${ch.sprog === "en" ? " selected" : ""}>Engelsk</option></select></label>
        <label>Hvor tit?<select name="frekvens">${Object.entries(FREQS).map(([k, v]) => `<option value="${k}"${k === ch.frekvens ? " selected" : ""}>${v}</option>`).join("")}</select></label>
        <label>Klokkeslæt<input name="tidspunkt" type="time" value="${esc(ch.tidspunkt)}"></label>
      </form>
      <p class="muted" style="font-size:12px">Gratis kilder: tekst fra din valgte AI, billeder fra Pollinations (højst ét billede hvert 15. sek.), stemme fra Jarvis' egen stemme på enheden. Videoer markeres som AI-lavet over for YouTube.</p>
      <p class="muted" style="font-size:12px">Direkte upload uden at åbne YouTube kræver, at Google godkender appen (YouTube API-audit). Indtil da deler “Ja” videoen til YouTube-appen.</p>
    </details>`;
  const chan = $("#ytChan", view);
  chan.addEventListener("change", () => { const f = new FormData(chan); y.kanal = { ...ch, ...Object.fromEntries([...f].map(([k, v]) => [k, String(v).trim()])) }; persist(); });
  $("#ytNew", view).addEventListener("submit", (e) => { e.preventDefault(); const idea = String(new FormData(e.currentTarget).get("idea") || "").trim(); newEpisode(idea, view); });
  $("#ytFill", view).onclick = async () => { for (let i = 0; i < slots.length; i++) await newEpisode("", view); };
  $("#ytList", view).addEventListener("click", async (e) => {
    const b = e.target.closest("[data-yt]"); if (!b) return;
    const ep = y.episoder.find((x) => x.id === b.dataset.id); if (!ep) return;
    if (b.dataset.yt === "make") makeVideo(ep, view);
    else if (b.dataset.yt === "yes") approve(ep, view);
    else if (b.dataset.yt === "done") { Object.assign(ep, advance(ep, "udgivet")); persist(); render(view); toast("Markeret som udgivet"); }
    else if (b.dataset.yt === "del") { if (!confirm?.(`Slet "${ep.titel || "video"}"?`)) return; y.episoder = y.episoder.filter((x) => x !== ep); delBlob(ep.id); delBlob(`${ep.id}:thumb`); persist(); render(view); }
  });
  view.querySelectorAll("[data-vid]").forEach(async (v) => {
    const [blob, th] = await Promise.all([getBlob(v.dataset.vid), getBlob(`${v.dataset.vid}:thumb`)]);
    if (th) v.poster = URL.createObjectURL(th);
    if (blob) v.src = URL.createObjectURL(blob); else v.replaceWith(Object.assign(document.createElement("p"), { className: "muted", textContent: "Videofilen er ikke på denne enhed – tryk “Lav om”." }));
  });
}
export const renderYT = render;

/** Chat-værktøj: "lav en YouTube-video om …" → manus i studiet. */
export async function youtubeTool(a, deps) {
  deps.go?.("youtube");
  const view = document.querySelector("#view");
  if (a?.kanal_emne) { Y().kanal.emne = String(a.kanal_emne).slice(0, 300); persist(); }
  if (!Y().kanal.emne) return { ok: false, text: "Kanalen mangler et emne. Skriv i YouTube-studiet, hvad kanalen handler om." };
  if (view) await newEpisode(String(a?.ide || a?.idea || "").slice(0, 200), view);
  const ep = Y().episoder[0];
  return { ok: !!ep?.scener?.length, text: ep?.scener?.length ? `Manuset "${ep.titel}" er klar i YouTube-studiet (${ep.scener.length} scener). Tryk "Lav video", og derefter "Ja – udgiv", når du har set den.` : "Manuset kunne ikke laves – prøv igen." };
}
