// Jarvis' egen stemme: en åben dansk stemmemodel (Piper "talesyntese"), der kører HER på enheden – i browseren.
// Ingen nøgle, ingen kvote og ingen tjeneste, der skal svare: første gang hentes modellen (ca. 63 MB) og motoren,
// derefter ligger de på enheden og virker også uden net. Lyden laves som en WAV-fil, som appen afspiller.
//   besked ind:  { type: "load" } | { type: "speak", id, text }
//   besked ud:   { type: "progress", pct, step } | { type: "ready" } | { type: "audio", id, wav, ms } | { type: "error", id?, error }
const VOICE = "https://huggingface.co/diffusionstudio/piper-voices/resolve/main/da/da_DK/talesyntese/medium/da_DK-talesyntese-medium.onnx";
const PHON = "https://cdn.jsdelivr.net/npm/@diffusionstudio/piper-wasm@1.0.0/build/piper_phonemize";
const ORT = [
  ["https://cdn.jsdelivr.net/npm/onnxruntime-web@1.18.0/dist/esm/ort.min.js", "https://cdn.jsdelivr.net/npm/onnxruntime-web@1.18.0/dist/"],
  ["https://cdn.jsdelivr.net/npm/onnxruntime-web@1.18.0/+esm", "https://cdn.jsdelivr.net/npm/onnxruntime-web@1.18.0/dist/"],
  ["https://cdn.jsdelivr.net/npm/onnxruntime-web@1.20.1/dist/ort.min.mjs", "https://cdn.jsdelivr.net/npm/onnxruntime-web@1.20.1/dist/"],
];
const CACHE = "jarvis-voice-v1";
let ort = null, session = null, config = null, glue = null, loading = null;
const post = (m, t) => self.postMessage(m, t || []);

/** Hent en fil med fremdrift og gem den på enheden (Cache Storage virker også på iPhone). */
async function cached(url, onPct) {
  let cache = null; try { cache = await caches.open(CACHE); const hit = await cache.match(url); if (hit) return hit; } catch {}
  const res = await fetch(url);
  if (!res.ok) throw new Error(`kunne ikke hente ${url.split("/").pop()} (HTTP ${res.status})`);
  const total = +res.headers.get("Content-Length") || 0, reader = res.body?.getReader();
  if (!reader) { const b = await res.blob(); try { await cache?.put(url, new Response(b)); } catch {} return new Response(b); }
  const chunks = []; let got = 0;
  for (;;) { const { done, value } = await reader.read(); if (done) break; chunks.push(value); got += value.length; if (total) onPct?.(got / total); }
  const blob = new Blob(chunks, { type: res.headers.get("Content-Type") || "application/octet-stream" });
  try { await cache?.put(url, new Response(blob, { headers: { "Content-Type": blob.type, "Content-Length": String(blob.size) } })); } catch {}
  return new Response(blob);
}

async function load() {
  if (session) return;
  post({ type: "progress", pct: 1, step: "Henter tale-motoren" });
  let lastErr = null;
  for (const [url, wasm] of ORT) {
    try { const m = await Promise.race([import(url), new Promise((_, rej) => setTimeout(() => rej(new Error("tale-motoren svarede ikke (tjek nettet)")), 25000))]); ort = m.default?.InferenceSession ? m.default : m; ort.env.wasm.wasmPaths = wasm; ort.env.wasm.numThreads = 1; break; }
    catch (e) { lastErr = e; ort = null; }
  }
  if (!ort?.InferenceSession) throw new Error("tale-motoren kunne ikke hentes: " + (lastErr?.message || "ukendt"));
  glue = await import("./piper-phonemize.js");
  post({ type: "progress", pct: 4, step: "Henter stemmen" });
  config = await (await cached(VOICE + ".json")).json();
  const model = await (await cached(VOICE, (f) => post({ type: "progress", pct: 4 + Math.round(f * 88), step: "Henter stemmen" }))).arrayBuffer();
  post({ type: "progress", pct: 94, step: "Gør stemmen klar" });
  session = await ort.InferenceSession.create(model, { executionProviders: ["wasm"] });
  post({ type: "progress", pct: 100, step: "Klar" });
}

/** Tekst → fonem-id'er (espeak-ng i WebAssembly). */
function phonemize(text) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("fonemer tog for lang tid")), 20000);
    glue.createPiperPhonemize({
      print: (data) => { try { clearTimeout(timer); resolve(JSON.parse(data).phoneme_ids); } catch (e) { reject(e); } },
      printErr: (m) => { if (/error|abort/i.test(String(m))) { clearTimeout(timer); reject(new Error(String(m))); } },
      locateFile: (u) => (u.endsWith(".wasm") ? PHON + ".wasm" : u.endsWith(".data") ? PHON + ".data" : u),
    }).then((p) => p.callMain(["-l", config.espeak.voice, "--input", JSON.stringify([{ text }]), "--espeak_data", "/espeak-ng-data"])).catch(reject);
  });
}

function wav(f32, rate) {
  const n = f32.length, buf = new ArrayBuffer(44 + n * 2), v = new DataView(buf);
  const str = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  str(0, "RIFF"); v.setUint32(4, 36 + n * 2, true); str(8, "WAVE"); str(12, "fmt ");
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, rate, true);
  v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); str(36, "data"); v.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) { const x = Math.max(-1, Math.min(1, f32[i])); v.setInt16(44 + i * 2, x < 0 ? x * 0x8000 : x * 0x7fff, true); }
  return buf;
}

/** Gør lyden rarere: blød start/slut (ingen klik), ens lydstyrke og en lille pause efter sætningen. */
function polish(f32, rate, pauseMs = 140) {
  let peak = 0; for (let i = 0; i < f32.length; i++) { const a = Math.abs(f32[i]); if (a > peak) peak = a; }
  const gain = peak > 0.01 ? Math.min(2.5, 0.85 / peak) : 1, fade = Math.min(f32.length >> 1, Math.round(rate * 0.012));
  const out = new Float32Array(f32.length + Math.round(rate * pauseMs / 1000));
  for (let i = 0; i < f32.length; i++) out[i] = f32[i] * gain * (i < fade ? i / fade : i >= f32.length - fade ? (f32.length - 1 - i) / fade : 1);
  return out;
}

async function speak(text, opts = {}) {
  const ids = await phonemize(text);
  const inf = { ...(config.inference || {}), ...opts };
  const feeds = {
    input: new ort.Tensor("int64", BigInt64Array.from(ids.map((x) => BigInt(x))), [1, ids.length]),
    input_lengths: new ort.Tensor("int64", BigInt64Array.from([BigInt(ids.length)])),
    scales: new ort.Tensor("float32", Float32Array.from([inf.noise_scale ?? 0.667, inf.length_scale ?? 1, inf.noise_w ?? 0.8])),
  };
  if (Object.keys(config.speaker_id_map || {}).length) feeds.sid = new ort.Tensor("int64", BigInt64Array.from([0n]));
  const out = await session.run(feeds);
  const rate = config.audio?.sample_rate || 22050;
  return wav(polish(out.output.data, rate, opts.pause_ms), rate);
}

let queue = Promise.resolve();
self.onmessage = (e) => {
  const m = e.data || {};
  if (m.type === "load") {
    loading ||= load().then(() => post({ type: "ready" })).catch((err) => { loading = null; post({ type: "error", error: String(err?.message || err) }); });
    return;
  }
  if (m.type === "speak") {
    queue = queue.then(async () => {
      const t0 = performance.now();
      try { await (loading ||= load().then(() => post({ type: "ready" }))); const buf = await speak(String(m.text || "").slice(0, 600), m.opts || {}); post({ type: "audio", id: m.id, wav: buf, ms: Math.round(performance.now() - t0) }, [buf]); }
      catch (err) { post({ type: "error", id: m.id, error: String(err?.message || err) }); }
    });
  }
};
