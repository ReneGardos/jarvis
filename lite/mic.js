// Mikrofon til talefunktionen – bygget til iPhone-hjemmeskærms-appen, hvor de almindelige browser-veje er upålidelige:
//  • Tilladelsen huskes ikke mellem opstarter i en hjemmeskærms-app (iOS gemmer den kun for Safari). Derfor åbner vi
//    mikrofonen ÉN gang og holder den åben, så længe appen er åben – så spørger iPhone kun én gang pr. opstart.
//  • MediaRecorder virker ofte kun første gang i en hjemmeskærms-app. Derfor optager vi selv den rå lyd gennem
//    Web Audio og laver en WAV-fil (16 kHz mono). MediaRecorder kører kun med som reserve.
//  • Lyd-motoren skal låses op i selve trykket, ellers starter den "sovende" og hører kun stilhed.
//  • Lydløs-knappen gør web-lyd stum. audioSession = "play-and-record" får lyden til at spille alligevel (Safari 16.4+).

export const RATE = 16000;

// Lytte-indstillinger: dansk tale har ofte små pauser midt i en sætning, så vi venter lidt længere før vi stopper.
export const LISTEN = { pauseMs: 1800, minSpeechMs: 400, maxMs: 30000, idleMs: 12000, deadMs: 6000, minLevel: 0.015, floorFactor: 2.6 };
/** Lydniveau der tæller som tale: over baggrundsstøjen, men aldrig under minLevel. Ren funktion. */
export const speechLevel = (floor) => Math.max(LISTEN.minLevel, Math.min(0.12, floor * LISTEN.floorFactor));

/**
 * Bestem om optagelsen skal stoppe. Ren funktion over en lille tilstand: { floor, spokeAt, lastLoud, loudMs, prevMs }.
 * Returnerer { stop, spoke, hearing } og opdaterer st.
 */
export function vadStep(st, { lv, ms, alive, sendNow = false }) {
  const dt = ms - (st.prevMs ?? ms); st.prevMs = ms;
  const thr = speechLevel(st.floor);
  if (lv > thr) { st.loudMs = (st.loudMs || 0) + dt; st.lastLoud = ms; if (!st.spokeAt && st.loudMs > 120) st.spokeAt = ms; }
  else if (!st.spokeAt) { st.loudMs = Math.max(0, (st.loudMs || 0) - dt / 2); st.floor = st.floor * 0.95 + lv * 0.05; }
  const stop = sendNow
    || (st.spokeAt && ms - st.lastLoud > (st.pauseMs || LISTEN.pauseMs) && ms - st.spokeAt > LISTEN.minSpeechMs)
    || ms > (alive ? LISTEN.maxMs : LISTEN.deadMs)
    || (alive && !st.spokeAt && ms > LISTEN.idleMs);
  return { stop: !!stop, spoke: !!st.spokeAt || !alive || sendNow, hearing: !!st.spokeAt };
}


/** Del lang tekst i sætninger på højst ~220 tegn – iPhone stopper ofte midt i lange oplæsninger. Ren funktion. */
export function chunkSpeech(text, max = 220) {
  // Sætningsgrænse = punktum/!/? efterfulgt af mellemrum og stort bogstav – så "kl. 8.30" og "ca. 5 m" ikke deles.
  const t = String(text || "").replace(/\s+/g, " ").trim();
  const parts = t ? t.split(/(?<=[.!?])\s+(?=[A-ZÆØÅ"“])/) : [];
  const out = [];
  for (let p of parts) {
    p = p.trim(); if (!p) continue;
    while (p.length > max) { const cut = p.lastIndexOf(" ", max) > 40 ? p.lastIndexOf(" ", max) : max; out.push(p.slice(0, cut).trim()); p = p.slice(cut).trim(); }
    if (out.length && out[out.length - 1].length + p.length + 1 <= max) out[out.length - 1] += " " + p; else out.push(p);
  }
  return out;
}

                 // Whisper arbejder i 16 kHz – mindre fil, hurtigere svar

/**
 * Hvilke hele sætninger er kommet til, siden vi sidst læste op? Bruges til at tale MENS svaret skrives.
 * full = hele svaret indtil nu, from = hvor langt vi er nået. final = svaret er færdigt (tag resten med). Ren funktion.
 */
export function newSentences(full, from = 0, final = false) {
  const rest = String(full || "").slice(from);
  if (final) return { text: rest.trim(), next: String(full || "").length };
  // sidste sætningsslut (. ! ? eller linjeskift) der efterfølges af mellemrum + stort bogstav eller linjeskift
  let cut = -1; const re = /[.!?:]["”)]?(?=\s+[A-ZÆØÅ"“])|\n+/g; let m;
  while ((m = re.exec(rest))) cut = m.index + m[0].length;
  if (cut < 25) return { text: "", next: from };              // for lidt til en naturlig bid – vent på mere
  return { text: rest.slice(0, cut).trim(), next: from + cut };
}

/**
 * Nedsampl Float32-lyd fra inRate til outRate med et rigtigt lavpasfilter (vinduet sinc, aflæst direkte på de nye
 * tidspunkter). Lyde over den halve nye frekvens (8 kHz) fjernes – ellers foldes de ned oven i talen som støj, og s, f og t
 * kommer til at ligne hinanden. Virker også ved 44,1 kHz, hvor forholdet ikke er et helt tal. Ren funktion.
 */
export function downsample(buf, inRate, outRate = RATE) {
  if (outRate >= inRate) return Float32Array.from(buf);
  const ratio = inRate / outRate, n = Math.floor(buf.length / ratio), out = new Float32Array(n);
  const PH = 32, half = Math.min(96, Math.ceil(16 * ratio)), taps = 2 * half + 1, fc = 0.45 / ratio;
  // Én filterkerne pr. brøkdel af en prøve (32 trin), så hvert nyt punkt kun koster én gennemløbning.
  const table = new Float32Array(PH * taps);
  for (let q = 0; q < PH; q++) {
    let sum = 0;
    for (let j = 0; j < taps; j++) {
      const t = j - half - q / PH, x = t / (half + 1);
      const sinc = Math.abs(t) < 1e-9 ? 2 * fc : Math.sin(2 * Math.PI * fc * t) / (Math.PI * t);
      const w = Math.abs(x) >= 1 ? 0 : 0.42 + 0.5 * Math.cos(Math.PI * x) + 0.08 * Math.cos(2 * Math.PI * x);   // Blackman
      sum += (table[q * taps + j] = sinc * w);
    }
    for (let j = 0; j < taps; j++) table[q * taps + j] /= sum;
  }
  const last = buf.length - 1;
  for (let i = 0; i < n; i++) {
    const p = i * ratio; let c = Math.floor(p), q = Math.round((p - c) * PH);
    if (q === PH) { q = 0; c++; }
    const o = q * taps; let v = 0;
    for (let j = 0; j < taps; j++) { const x = c + j - half; v += buf[x < 0 ? 0 : x > last ? last : x] * table[o + j]; }
    out[i] = v;
  }
  return out;
}

/** Værdien ved en given andel (0-1) af en sorteret kopi. Ren funktion. */
const pct = (arr, q) => { if (!arr.length) return 0; const s = Float32Array.from(arr).sort(); return s[Math.min(s.length - 1, Math.floor(q * s.length))]; };

/**
 * Gør optagelsen klar til talegenkendelse: fjern DC-forskydning, skru op (højst 8 gange) og skær lang stilhed af i
 * starten og slutningen (beholder 0,4 s).
 *
 * Grænsen for "stilhed" måles ud fra baggrundsstøjen i optagelsen – IKKE ud fra det højeste punkt. Før blev den sat til
 * 8 % af toppen, og så blev resten af sætningen skåret væk, hvis ét ord (eller et smæld mod telefonen) var meget højere
 * end resten: talegenkendelsen fik kun en stump og gættede sig til resten. Af samme grund skrues der op efter det
 * typiske tale-niveau og ikke efter ét enkelt højt punkt. Ren funktion.
 */
export function prepareSpeech(buf, rate = RATE) {
  const n = buf.length; if (!n) return buf;
  let mean = 0; for (let i = 0; i < n; i++) mean += buf[i]; mean /= n;
  const win = Math.max(1, Math.round(rate * 0.02)), keep = Math.round(rate * 0.4), wn = Math.ceil(n / win);
  const lv = new Float32Array(wn), pk = new Float32Array(wn);          // pr. 20 ms: gennemsnitligt niveau og top
  for (let w = 0; w < wn; w++) {
    let s = 0, p = 0; const e = Math.min(n, (w + 1) * win);
    for (let j = w * win; j < e; j++) { const x = Math.abs(buf[j] - mean); s += x; if (x > p) p = x; }
    lv[w] = s / (e - w * win); pk[w] = p;
  }
  const floor = pct(lv, 0.1), top = pct(lv, 0.99);
  // Over støjen (3 gange), men aldrig højere end en sjettedel af det normale tale-niveau – så lav tale ikke tæller som stilhed.
  const thr = Math.max(0.0015, Math.min(floor * 3, top / 6));
  let a = 0; while (a < wn && lv[a] <= thr) a++;
  let b = wn; while (b > a && lv[b - 1] <= thr) b--;
  if (a >= b) return Float32Array.from(buf, (x) => x - mean);            // ingen tale fundet: behold alt, uforstærket
  const speechPk = []; for (let w = a; w < b; w++) if (lv[w] > thr) speechPk.push(pk[w]);
  const ref = pct(speechPk, 0.95);                                       // typisk top i talen – et enkelt smæld tæller ikke
  const gain = ref > 0 ? Math.min(8, 0.7 / ref) : 1;
  const from = Math.max(0, a * win - keep), to = Math.min(n, b * win + keep);
  const out = new Float32Array(to - from);
  for (let i = from; i < to; i++) {
    const x = (buf[i] - mean) * gain, ax = Math.abs(x);
    // blød begrænser over 0,7, så høje ord ikke klippes hårdt (det giver forvrængning)
    out[i - from] = ax <= 0.7 ? x : Math.sign(x) * (0.7 + 0.29 * Math.tanh((ax - 0.7) / 0.29));
  }
  return out;
}

/** 16-bit PCM WAV af Float32-lyd. Returnerer Uint8Array. Ren funktion. */
export function encodeWav(samples, rate = RATE) {
  const n = samples.length, buf = new ArrayBuffer(44 + n * 2), v = new DataView(buf);
  const str = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  str(0, "RIFF"); v.setUint32(4, 36 + n * 2, true); str(8, "WAVE"); str(12, "fmt ");
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, rate, true);
  v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); str(36, "data"); v.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) { const x = Math.max(-1, Math.min(1, samples[i])); v.setInt16(44 + i * 2, x < 0 ? x * 0x8000 : x * 0x7fff, true); }
  return new Uint8Array(buf);
}

/** Lydniveau (RMS) af et stykke Float32-lyd. Ren funktion. */
export function level(buf) { let s = 0; for (let i = 0; i < buf.length; i++) s += buf[i] * buf[i]; return buf.length ? Math.sqrt(s / buf.length) : 0; }

const M = { ac: null, stream: null, src: null, proc: null, sink: null, chunks: null, alive: false, onFrame: null, idleT: 0, log: [] };
const note = (s) => { M.log.push(`${new Date().toLocaleTimeString("da-DK")} ${s}`); if (M.log.length > 30) M.log.shift(); };
export const micLog = () => M.log.slice();
export const micState = () => ({ ac: M.ac?.state || "ingen", stream: M.stream ? (M.stream.getAudioTracks()[0]?.readyState || "?") : "ingen", alive: M.alive, muted: M.stream ? !!M.stream.getAudioTracks()[0]?.muted : null,
  session: (typeof navigator !== "undefined" && navigator.audioSession?.type) || "ukendt" });

// Rapporten fra Renés iPhone (iOS 18.7, hjemmeskærms-app) viste: med audioSession sat i hånden og lyd-motoren oprettet FØR
// mikrofonen gav mikrofonen ren stilhed (0 KB), og oplæsningen startede aldrig. Derfor: rør ikke audioSession, bed om
// mikrofonen helt almindeligt, og opret lyd-motoren EFTER at mikrofonen er åben (ellers hører den kun nuller på iOS).
// audioSession røres ikke (se ovenfor). Fra Tale 7.0 holdes mikrofonen i stedet åben under hele samtalen ("opkalds-tilstand"),
// ligesom ChatGPT's stemmesamtale i browseren: så bliver iPhone i én og samme lyd-tilstand, og svaret spilles i højttaleren.
function setSession() {}

/** Kald SYNKRONT i brugerens tryk (før noget await): låser lyd-motor og oplæsning op. */
export function unlockInGesture() {
  // Kun oplæsningen låses op her (iPhone kræver første speak() i et tryk). Lyd-motoren oprettes først når mikrofonen er åben.
  unlockPlayer();
  try { if (!speechSynthesis.speaking && !speechSynthesis.pending) { const u = new SpeechSynthesisUtterance("hm"); u.volume = 0; u.rate = 2; u.lang = "da-DK"; speechSynthesis.speak(u); } } catch {}
}

// ---------- Afspilning af stemmen fra serveren ----------
// Et almindeligt <audio>-element: spiller også når iPhonens lydløs-knap er slået til (det gør browserens egen oplæsning ikke altid).
// iPhone kræver, at elementet har spillet én gang i et tryk – derefter må det spille af sig selv resten af tiden.
const P = { el: null, done: null, url: "" };
function playerEl() { if (!P.el) { P.el = new Audio(); P.el.setAttribute("playsinline", ""); P.el.preload = "auto"; } return P.el; }
export function unlockPlayer() {
  try {
    const el = playerEl(); if (!el.paused && !el.ended) return;
    let b = ""; for (const x of encodeWav(new Float32Array(400))) b += String.fromCharCode(x);
    el.src = "data:audio/wav;base64," + btoa(b); el.volume = 1;
    el.play()?.catch?.(() => {});
  } catch (e) { note("afspiller kunne ikke låses op: " + (e.message || e)); }
}
/** Afspil en lydfil. Løser med true når den er spillet færdig, false hvis den ikke kunne spilles eller blev stoppet. */
export function playBlob(blob) {
  return new Promise((resolve) => {
    const el = playerEl();
    try { if (P.url) URL.revokeObjectURL(P.url); } catch {}
    P.url = URL.createObjectURL(blob);
    let fin = false;
    const end = (ok) => { if (fin) return; fin = true; el.onended = el.onerror = null; P.done = null; clearTimeout(t); resolve(ok); };
    const t = setTimeout(() => end(false), 90_000);
    P.done = end; el.onended = () => end(true); el.onerror = () => { note("afspilning fejlede"); end(false); };
    el.src = P.url; el.currentTime = 0;
    const p = el.play(); if (p?.catch) p.catch((e) => { note("afspilning afvist: " + (e.name || e.message)); end(false); });
  });
}
export function stopPlayer() { try { P.el?.pause(); } catch {} P.done?.(false); }

const live = () => !!M.stream && M.stream.getAudioTracks().some((t) => t.readyState === "live");

/** Åbn mikrofonen (eller genbrug den åbne). Kaster en fejl med dansk besked, hvis det ikke går. */
export async function openMic() {
  clearTimeout(M.idleT);
  if (!live()) setSession("auto");                 // lad iPhone selv vælge optage-tilstand, før mikrofonen åbnes
  if (!navigator.mediaDevices?.getUserMedia) throw new Error("Denne browser kan ikke bruge mikrofonen");
  if (!live()) {
    try {
      M.stream = await navigator.mediaDevices.getUserMedia({ audio: true });      // helt almindelig forespørgsel – mest robust på iPhone
      note("mikrofon åbnet");
    } catch (e) {
      note("mikrofon afvist: " + (e.name || e.message));
      throw new Error(e.name === "NotAllowedError" ? "Jarvis fik ikke lov til at bruge mikrofonen. Tryk igen og vælg Tillad." : "Mikrofonen kunne ikke åbnes: " + (e.message || e.name));
    }
    M.stream.getAudioTracks().forEach((t) => { t.onended = () => { note("mikrofonen blev lukket af systemet"); M.src = null; }; t.onmute = () => note("mikrofonen blev gjort stum af systemet"); t.onunmute = () => note("mikrofonen er aktiv igen"); });
    M.src = null;
    try { M.ac?.close?.(); } catch {}
    M.ac = null;
  }
  // Lyd-motoren (til niveau-måling og egen WAV-optagelse) oprettes EFTER mikrofonen. Virker den ikke, optager MediaRecorder alligevel.
  try {
    if (!M.ac || M.ac.state === "closed") { M.ac = new (window.AudioContext || window.webkitAudioContext)(); M.src = null; }
    if (M.ac.state !== "running") { try { await Promise.race([M.ac.resume(), new Promise((r) => setTimeout(r, 400))]); } catch {} }
    if (!M.src) {
      M.src = M.ac.createMediaStreamSource(M.stream);
      M.proc = M.ac.createScriptProcessor(4096, 1, 1);
      M.sink = M.ac.createGain(); M.sink.gain.value = 0;          // skal være forbundet til output for at køre – men lydløst
      M.proc.onaudioprocess = (e) => {
        const d = e.inputBuffer.getChannelData(0);
        const lv = level(d);
        if (lv > 0.0005) M.alive = true;                            // rigtig lyd – ikke digital stilhed
        if (M.chunks) M.chunks.push(new Float32Array(d));
        M.onFrame?.(lv);
      };
      M.src.connect(M.proc); M.proc.connect(M.sink); M.sink.connect(M.ac.destination);
    }
  } catch (e) { note("lyd-motor fejl: " + (e.message || e)); }
  return M;
}

/**
 * Optag én ytring. opts.onLevel(lv) kaldes ~10 gange i sekundet; opts.decide({ lv, ms }) returnerer true når der skal stoppes.
 * Returnerer { blob, type, via, seconds, alive } – via = "wav" (egen optagelse) eller "recorder" (reserve).
 */
export function recordOnce({ onLevel = () => {}, decide = () => false, mime = "", rate = RATE } = {}) {   // rate: 16 kHz til talegenkendelse, 24 kHz til stemmekloning
  return new Promise((resolve) => {
    M.chunks = []; M.alive = false;
    const t0 = performance.now();
    // Reserve: MediaRecorder på samme mikrofon, hvis den egne optagelse ikke får lyd.
    let rec = null, recChunks = [];
    try { rec = new MediaRecorder(M.stream, mime ? { mimeType: mime } : undefined); rec.ondataavailable = (e) => e.data?.size && recChunks.push(e.data); rec.start(250); } catch (e) { note("MediaRecorder fejl: " + (e.message || e)); rec = null; }
    let done = false;
    const finish = () => {
      if (done) return; done = true;
      M.onFrame = null; clearInterval(poll);
      const chunks = M.chunks || []; M.chunks = null;
      const seconds = (performance.now() - t0) / 1000;
      if (M.alive && chunks.length) {
        try { rec?.stop(); } catch {}
        const all = new Float32Array(chunks.reduce((n, c) => n + c.length, 0));
        let o = 0; for (const c of chunks) { all.set(c, o); o += c.length; }
        const raw = downsample(all, M.ac.sampleRate, rate), ready = prepareSpeech(raw, rate);
        // captured = hvor meget lyd vi fik fat i, sent = hvor meget der sendes efter at stilhed er skåret af (til fejlfinding)
        return resolve({ blob: new Blob([encodeWav(ready, rate)], { type: "audio/wav" }), type: "audio/wav", via: "wav", seconds, alive: true,
          captured: raw.length / rate, sent: ready.length / rate, rate: M.ac.sampleRate });
      }
      if (!rec) return resolve({ blob: null, via: "ingen", seconds, alive: false });
      rec.onstop = () => resolve({ blob: new Blob(recChunks, { type: rec.mimeType || mime || "audio/mp4" }), type: rec.mimeType || mime || "audio/mp4", via: "recorder", seconds, alive: false });
      try { rec.stop(); } catch { resolve({ blob: null, via: "ingen", seconds, alive: false }); }
    };
    let lastLv = 0;
    M.onFrame = (lv) => { lastLv = lv; };
    const poll = setInterval(() => {
      const ms = performance.now() - t0;
      onLevel(lastLv, M.alive);
      if (decide({ lv: lastLv, ms, alive: M.alive })) finish();
    }, 100);
    recordOnce.stop = finish;
  });
}

/** Luk mikrofonen helt (når appen lægges væk, eller efter lang tids stilhed). */
export function closeMic(reason = "") {
  clearTimeout(M.idleT);
  try { M.proc?.disconnect(); M.src?.disconnect(); M.sink?.disconnect(); } catch {}
  try { M.stream?.getTracks().forEach((t) => t.stop()); } catch {}
  try { M.ac?.close?.(); } catch {}
  M.stream = null; M.src = null; M.proc = null; M.ac = null;
  if (reason) note("mikrofon lukket: " + reason);
}
/**
 * Slip mikrofonen helt, før Jarvis taler. Så længe mikrofonen er åben, står iPhone i "opkalds-tilstand", og oplæsning
 * kommer meget lavt eller i ørehøjttaleren. Uden mikrofon spiller den i den store højttaler med normal styrke.
 */
export function releaseForSpeech() {
  const was = !!M.stream;
  closeMic();
  setSession("playback");
  return was;                                       // true = mikrofonen var åben lige før (så skal lyd-vejen lige nå at skifte)
}

/** Hold mikrofonen åben lidt efter en samtale, så næste "Tal med Jarvis" ikke spørger igen. */
export function idleMic(ms = 5 * 60_000) { clearTimeout(M.idleT); M.idleT = setTimeout(() => closeMic("5 min uden brug"), ms); }

if (typeof document !== "undefined") {
  // iOS lukker alligevel mikrofonen når appen lægges væk – så gør vi det pænt selv.
  document.addEventListener("visibilitychange", () => { if (document.hidden) closeMic("appen blev lagt væk"); });
}
