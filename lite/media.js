// Video til Jarvis: stillbilleder fra hele videoen samles i ét kontaktark (med tidsstempler), som billed-AI'en kan se,
// og lyden skrives ud af talegenkendelsen. Alt sker på enheden – kun kontaktarket og en kort lydfil sendes.
// Rene hjælpere øverst (testes i node); browserdelen nederst.

export const VIDEO_FILE = /\.(mp4|m4v|mov|webm|ogv|3gp|mkv)$/i;
export const isVideo = (file) => /^video\//.test(file?.type || "") || VIDEO_FILE.test(file?.name || "");

/** Tidspunkter jævnt over videoen (midt i hvert stykke – ikke sort første/sidste billede). */
export function pickTimes(duration, n = 9) {
  const d = Number(duration);
  if (!isFinite(d) || d <= 0) return [0];
  const k = Math.max(1, Math.min(n, Math.ceil(d * 2)));        // meget korte klip: højst 2 billeder pr. sekund
  return Array.from({ length: k }, (_, i) => Math.round(((i + 0.5) / k) * d * 100) / 100);
}
/** 75 → "1:15", 3725 → "1:02:05". */
export function fmtTime(sec) {
  const s = Math.max(0, Math.floor(Number(sec) || 0)), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}` : `${m}:${String(r).padStart(2, "0")}`;
}
/** Gitter til n billeder: 1 → 1×1, 4 → 2×2, 9 → 3×3. */
export function grid(n) { const cols = Math.ceil(Math.sqrt(n)); return { cols, rows: Math.ceil(n / cols) }; }

/** Lineær omsampling (fx 48 kHz → 16 kHz til talegenkendelse). */
export function resample(data, from, to) {
  if (from === to) return Float32Array.from(data);
  const ratio = from / to, out = new Float32Array(Math.floor(data.length / ratio));
  for (let i = 0; i < out.length; i++) {
    const x = i * ratio, j = Math.floor(x), f = x - j;
    out[i] = (data[j] ?? 0) * (1 - f) + (data[j + 1] ?? data[j] ?? 0) * f;
  }
  return out;
}
/** Mono 16-bit PCM WAV. */
export function encodeWav(samples, rate = 16000) {
  const buf = new ArrayBuffer(44 + samples.length * 2), v = new DataView(buf);
  const str = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  str(0, "RIFF"); v.setUint32(4, 36 + samples.length * 2, true); str(8, "WAVE"); str(12, "fmt ");
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true);
  v.setUint16(32, 2, true); v.setUint16(34, 16, true); str(36, "data"); v.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) { const s = Math.max(-1, Math.min(1, samples[i])); v.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true); }
  return new Uint8Array(buf);
}
/** Er der lyd (ikke bare stilhed)? */
export const hasSound = (samples, threshold = 0.01) => { let sum = 0; for (let i = 0; i < samples.length; i += 16) sum += samples[i] * samples[i]; return Math.sqrt(sum / Math.max(1, samples.length / 16)) > threshold; };

/** Teksten, der følger med videoen til AI'en. */
export function videoText({ name, duration, width, height, times, transcript, audioNote }) {
  return [`Video "${name}": ${fmtTime(duration)} lang${width ? `, ${width}×${height}` : ""}.`,
    `Det vedhæftede billede er et kontaktark med ${times.length} stillbilleder i tidsrækkefølge (venstre→højre, oppefra og ned). Tidspunktet står i hjørnet af hvert felt: ${times.map(fmtTime).join(", ")}.`,
    "Beskriv hvad der sker hvornår (brug tidspunkterne), og sig ærligt, at du kun ser stillbilleder – ikke bevægelse imellem dem.",
    transcript ? `Lyd (automatisk udskrift${audioNote ? ", " + audioNote : ""}):\n${transcript}` : `Lyd: ${audioNote || "ingen tale fundet"}.`].join("\n");
}

// ---------------- Browser ----------------
const once = (el, ev, ms = 8000) => new Promise((res, rej) => {
  const t = setTimeout(() => { el.removeEventListener(ev, ok); rej(new Error("videoen svarer ikke (formatet understøttes måske ikke af browseren)")); }, ms);
  const ok = () => { clearTimeout(t); res(); };
  el.addEventListener(ev, ok, { once: true });
});
/** Video → kontaktark (JPEG data-URL) med tidsstempler. */
export async function videoToSheet(file, { n = 9, width = 1536, onProgress } = {}) {
  const url = URL.createObjectURL(file);
  const v = Object.assign(document.createElement("video"), { muted: true, playsInline: true, preload: "auto", src: url });
  v.setAttribute("playsinline", "");
  try {
    await once(v, "loadeddata", 15000);
    const duration = isFinite(v.duration) ? v.duration : 0;
    const times = pickTimes(duration, n), { cols, rows } = grid(times.length);
    const cw = Math.floor(width / cols), ch = Math.round(cw * (v.videoHeight / Math.max(1, v.videoWidth)) || cw * 0.5625);
    const c = Object.assign(document.createElement("canvas"), { width: cw * cols, height: ch * rows }), g = c.getContext("2d");
    g.fillStyle = "#000"; g.fillRect(0, 0, c.width, c.height);
    for (const [i, t] of times.entries()) {
      onProgress?.(`billede ${i + 1}/${times.length}`);
      if (Math.abs(v.currentTime - t) > 0.01) { v.currentTime = t; await once(v, "seeked"); }
      const x = (i % cols) * cw, y = Math.floor(i / cols) * ch;
      g.drawImage(v, x, y, cw, ch);
      const label = fmtTime(t), fs = Math.max(14, Math.round(cw / 16));
      g.font = `600 ${fs}px system-ui, sans-serif`;
      const w = g.measureText(label).width + fs * 0.8;
      g.fillStyle = "rgba(0,0,0,.72)"; g.fillRect(x + 6, y + 6, w, fs * 1.5);
      g.fillStyle = "#fff"; g.fillText(label, x + 6 + fs * 0.4, y + 6 + fs * 1.1);
      g.strokeStyle = "#000"; g.lineWidth = 2; g.strokeRect(x, y, cw, ch);
    }
    return { dataUrl: c.toDataURL("image/jpeg", 0.82), duration, width: v.videoWidth, height: v.videoHeight, times };
  } finally { v.removeAttribute("src"); v.load?.(); URL.revokeObjectURL(url); }
}
/** Lydsporet → 16 kHz mono WAV (højst maxSec sekunder), eller null hvis der ingen lyd er. */
export async function videoAudio(file, { maxSec = 120 } = {}) {
  if (file.size > 200e6) return { wav: null, note: "videoen er for stor til at læse lyden på enheden" };
  const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
  if (!AC) return { wav: null, note: "browseren kan ikke læse lyden" };
  const ac = new AC();
  try {
    const audio = await ac.decodeAudioData(await file.arrayBuffer());
    const n = Math.min(audio.length, Math.floor(maxSec * audio.sampleRate)), mono = new Float32Array(n);
    for (let ch = 0; ch < audio.numberOfChannels; ch++) { const d = audio.getChannelData(ch); for (let i = 0; i < n; i++) mono[i] += d[i] / audio.numberOfChannels; }
    if (!hasSound(mono)) return { wav: null, note: "ingen lyd i videoen" };
    const cut = audio.duration > maxSec ? `kun de første ${fmtTime(maxSec)}` : "";
    return { wav: new Blob([encodeWav(resample(mono, audio.sampleRate, 16000), 16000)], { type: "audio/wav" }), note: cut };
  } catch { return { wav: null, note: "ingen lyd i videoen (eller formatet kan ikke læses)" }; }
  finally { ac.close?.(); }
}
