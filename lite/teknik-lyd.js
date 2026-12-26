// Lydmåling i Teknik: optag maskinen, og find dens tydeligste toner og rytme. Regnes ud på enheden; kun tallene gemmes, ikke lyden.
// En måling viser, hvad der lyder anderledes end sidst. Den siger ikke, hvad der er i stykker. Rene funktioner øverst (testes i node).

/** FFT på stedet (længde = potens af 2). */
export function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) { let b = n >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; } }
  for (let len = 2; len <= n; len <<= 1) {
    const a = (-2 * Math.PI) / len, h = len >> 1, wr = Math.cos(a), wi = Math.sin(a);
    for (let i = 0; i < n; i += len) for (let k = 0, cr = 1, ci = 0; k < h; k++) { const x = i + k, y = x + h, tr = re[y] * cr - im[y] * ci, ti = re[y] * ci + im[y] * cr; re[y] = re[x] - tr; im[y] = im[x] - ti; re[x] += tr; im[x] += ti; [cr, ci] = [cr * wr - ci * wi, cr * wi + ci * wr]; }
  }
}
/** Gennemsnitligt spektrum (effekt pr. bånd) over hele optagelsen. */
export function spectrum(x, rate, N = 8192) {
  const P = new Float64Array(N / 2), win = Float64Array.from({ length: N }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N)); let c = 0;
  for (let s = 0; s + N <= x.length; s += N / 2, c++) { const re = new Float64Array(N), im = new Float64Array(N); for (let i = 0; i < N; i++) re[i] = x[s + i] * win[i]; fft(re, im); for (let i = 0; i < N / 2; i++) P[i] += re[i] * re[i] + im[i] * im[i]; }
  if (c) for (let i = 0; i < N / 2; i++) P[i] /= c;
  return { P, step: rate / N, frames: c };
}
const dB = (v) => 10 * Math.log10(Math.max(v, 1e-20));
/** De tydeligste toner: toppe, der rager mindst 10 dB op over naboerne. dB er i forhold til den højeste. */
export function peaks({ P, step }, n = 6, lo = 20, hi = 8000) {
  const a = Math.max(3, Math.ceil(lo / step)), b = Math.min(P.length - 3, Math.floor(hi / step)), out = [];
  for (let i = a; i < b; i++) {
    if (P[i] < P[i - 1] || P[i] <= P[i + 1] || P[i] < P[i - 2] || P[i] < P[i + 2]) continue;
    const w = Math.max(8, Math.round(i * 0.12)), near = []; for (let k = Math.max(1, i - w); k <= Math.min(P.length - 1, i + w); k++) if (Math.abs(k - i) > 3) near.push(P[k]);
    near.sort((x, y) => x - y); const floor = near[near.length >> 1] || 1e-20; if (dB(P[i]) - dB(floor) < 10) continue;
    const l = dB(P[i - 1]), m = dB(P[i]), r = dB(P[i + 1]), d = (0.5 * (l - r)) / (l - 2 * m + r || 1); out.push({ hz: (i + d) * step, p: P[i] });
  }
  out.sort((x, y) => y.p - x.p); const top = out[0]?.p || 1;
  return out.slice(0, n).filter((x) => dB(x.p) - dB(top) > -40).map((x) => ({ hz: Math.round(x.hz * 10) / 10, db: Math.round((dB(x.p) - dB(top)) * 10) / 10 }));
}
export const BANDS = [[20, 60], [60, 150], [150, 400], [400, 1000], [1000, 2500], [2500, 6000]];
/** Hvor meget af lyden ligger i hvert område (dB i forhold til det hele, så afstanden til maskinen betyder mindre). */
export function bands({ P, step }) { const sum = (l, h) => { let s = 0; for (let i = Math.ceil(l / step); i < Math.min(P.length, h / step); i++) s += P[i]; return s; }, all = sum(20, 6000) || 1e-20; return BANDS.map(([l, h]) => Math.round((dB(sum(l, h)) - dB(all)) * 10) / 10); }
/** Slag eller banken: gentager lydstyrken sig med fast mellemrum? → { hz, strength 0–1 } */
export function beat(x, rate) {
  const hop = Math.round(rate / 200), n = Math.floor(x.length / hop), raw = new Float64Array(n), e = new Float64Array(n); if (n < 400) return { hz: 0, strength: 0 };
  for (let i = 0; i < n; i++) { let s = 0; for (let k = 0; k < hop; k++) s += x[i * hop + k] ** 2; raw[i] = s / hop; }
  for (let i = 0; i < n; i++) { let s = 0, c = 0; for (let k = Math.max(0, i - 4); k < Math.min(n, i + 4); k++, c++) s += raw[k]; e[i] = Math.sqrt(s / c); }   // 40 ms glidende: en netbrummen på 50 Hz er en tone, ikke et slag
  const mean = e.reduce((a, b) => a + b, 0) / n; let v0 = 0; for (let i = 0; i < n; i++) { e[i] -= mean; v0 += e[i] ** 2; } if (Math.sqrt(v0 / n) < mean * 0.08) return { hz: 0, strength: 0 };
  const L = Math.min(400, n >> 1), r = new Float64Array(L + 1); for (let k = 15; k <= L; k++) { let s = 0; for (let i = 0; i + k < n; i++) s += e[i] * e[i + k]; r[k] = (s / v0) * (n / (n - k)); }
  let top = 0; for (let k = 16; k < L; k++) if (r[k] > r[k - 1] && r[k] >= r[k + 1] && r[k] > top) top = r[k]; if (top < 0.3) return { hz: 0, strength: 0 };
  for (let k = 16; k < L; k++) if (r[k] > r[k - 1] && r[k] >= r[k + 1] && r[k] >= top * 0.85) return { hz: Math.round((200 / k) * 100) / 100, strength: Math.round(Math.min(1, top) * 100) / 100 };   // den korteste periode, ikke et multiplum
  return { hz: 0, strength: 0 };
}
/** Hele målingen. null, hvis der næsten ingen lyd er. */
export function measure(x, rate) {
  let s = 0; for (const v of x) s += v * v; const level = dB(s / Math.max(1, x.length)); if (x.length < rate * 2 || level < -75) return null;
  const S = spectrum(x, rate), b = beat(x, rate);
  return { peaks: peaks(S), bands: bands(S), seconds: Math.round((x.length / rate) * 10) / 10, level: Math.round(level * 10) / 10, beat_hz: b.hz || null, beat_strength: b.strength };
}
/** Forskelle fra en tidligere måling, i ord. Tom liste = lyder som sidst. */
export function compare(now, was) {
  const out = [], near = (p, l) => l.some((q) => Math.abs(q.hz - p.hz) <= Math.max(4, p.hz * 0.03)), f = (h) => h.toLocaleString("da-DK", { maximumFractionDigits: 0 });
  for (const p of now.peaks.slice(0, 4)) if (p.db > -18 && !near(p, was.peaks)) out.push(`Ny tone ved ${f(p.hz)} Hz`);
  for (const p of was.peaks.slice(0, 3)) if (p.db > -12 && !near(p, now.peaks)) out.push(`Tonen ved ${f(p.hz)} Hz er væk`);
  const names = ["dyb rumlen", "brummen", "lav støj", "mellemtoner", "høje toner", "hvin og hvislen"];
  now.bands.forEach((b, i) => { const d = b - (was.bands[i] ?? b); if (Math.abs(d) >= 6 && Math.max(b, was.bands[i]) > -20) out.push(`${d > 0 ? "Mere" : "Mindre"} ${names[i]} (${d > 0 ? "+" : "−"}${Math.abs(d).toFixed(0)} dB)`); });
  if ((now.beat_strength || 0) >= 0.35 && (was.beat_strength || 0) < 0.35) out.push(`Nyt rytmisk slag, ${now.beat_hz.toLocaleString("da-DK")} gange i sekundet`);
  return out;
}

// ---------------- mikrofon ----------------
/** Optager uden støjfjernelse (den ville fjerne netop maskinens lyd). onTick(sekunder tilbage). */
export async function record(seconds = 8, onTick = () => {}) {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } }), AC = globalThis.AudioContext || globalThis.webkitAudioContext, ac = new AC();
  try {
    await ac.resume?.(); const src = ac.createMediaStreamSource(stream), an = ac.createScriptProcessor(4096, 1, 1), mute = ac.createGain(), parts = []; mute.gain.value = 0;
    an.onaudioprocess = (e) => parts.push(new Float32Array(e.inputBuffer.getChannelData(0))); src.connect(an); an.connect(mute); mute.connect(ac.destination);
    for (let i = seconds; i > 0; i--) { onTick(i); await new Promise((r) => setTimeout(r, 1000)); }
    an.disconnect(); src.disconnect(); const out = new Float32Array(parts.reduce((n, p) => n + p.length, 0)); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; }
    return { samples: out, rate: ac.sampleRate };
  } finally { stream.getTracks().forEach((t) => t.stop()); ac.close?.(); }
}
