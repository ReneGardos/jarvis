// Tale→tekst på serveren: appen optager lyd og sender den hertil; vi sender den videre til Groq Whisper og returnerer teksten.
// Nøglen bliver på serveren. Samme beskyttelse som chat.js.
// Dansk forstås langt bedre med den fulde whisper-large-v3 (turbo er kun reserve ved hastighedsgrænse), en ordliste
// med navne og fagord (prompt), og et filter mod Whispers kendte "spøgelsestekster" ved stilhed.
import { clientIp, gate, hit, json, rateLimited } from "./_guard.js";

export const config = { runtime: "edge" };

const MAX_AUDIO = 4 * 1024 * 1024; // 4 MB opus ≈ 15+ min tale (Vercel tillader højst 4,5 MB pr. request)
const LANGS = new Set(["da", "en", "sv", "no", "nb", "de", "auto"]);
const AUDIO_CT = /^audio\/(webm|ogg|mp4|m4a|x-m4a|mpeg|mp3|wav|x-wav)(;.*)?$/i;
export const MODELS = ["whisper-large-v3", "whisper-large-v3-turbo"];
const BASE_PROMPT = { da: "Jarvis, René, Success Cleaning, rengøring, faktura, tilbud, kunde, medarbejder, opgave, BR18, tegning, tilbygning, Odense.",
  en: "Jarvis, René, Success Cleaning, cleaning, invoice, quote, customer, employee, task." };

// Hvad Whisper finder på, når der kun er stilhed eller støj (lært af undertekster i træningsdata).
const GHOSTS = [
  /^(danske )?(under)?tekst(er|ning)?( af| ved|:)\b.*$/i, /\bib thomsen\b/i, /^tekstet af\b/i, /\bamara\.org\b/i,
  /^tak fordi (du|i) (så|lyttede) med\.?$/i, /^(husk at )?abonn[eé]r\b.*$/i, /^thanks? (you )?for watching[.!]?$/i, /^(please )?subscribe\b.*$/i, /^subtitles? by\b.*$/i,
  /^\W*(musik|music|♪+)\W*$/i, /^[\s.…,!?♪-]*$/,
];
/** Er teksten en kendt hallucination? Ren funktion. */
export function isGhost(text) {
  const t = String(text || "").trim();
  return !t || GHOSTS.some((r) => r.test(t));
}
/** Saml teksten af de segmenter, Whisper selv mener er tale. Ren funktion. */
export function keepSpeech(data) {
  const segs = Array.isArray(data?.segments) ? data.segments : null;
  if (!segs?.length) return isGhost(data?.text) ? "" : String(data?.text || "").trim();
  const kept = segs.filter((s) => !(s.no_speech_prob > 0.6 && s.avg_logprob < -0.7) && !(s.avg_logprob < -1.2) && !isGhost(s.text));
  return kept.map((s) => String(s.text || "").trim()).join(" ").replace(/\s+/g, " ").trim();
}
/** Tal til fejlfinding – UDEN selve teksten: hvor meget hørte Whisper, hvor sikker var den, og hvor meget sorterede vi fra? Ren funktion. */
export function quality(data, kept) {
  const segs = Array.isArray(data?.segments) ? data.segments : [];
  const avg = (k) => (segs.length ? +(segs.reduce((a, s) => a + (+s[k] || 0), 0) / segs.length).toFixed(2) : null);
  return { sec: +(+data?.duration || 0).toFixed(1), segs: segs.length, raw: String(data?.text || "").trim().length, kept: String(kept || "").length, logprob: avg("avg_logprob"), nospeech: avg("no_speech_prob") };
}

/** Ordlisten til Whisper: faste fagord + navne fra appen. Kort, fordi Whisper kun læser de sidste ~224 tokens. Ren funktion. */
export function buildPrompt(lang, extra = "") {
  const clean = String(extra || "").replace(/[\u0000-\u001f<>{}]/g, " ").replace(/\s+/g, " ").trim().slice(0, 400);
  return [BASE_PROMPT[lang] || BASE_PROMPT.da, clean].filter(Boolean).join(" ");
}

export default async function handler(req) {
  const g = gate(req);
  if (g.res) return g.res;
  const { cors } = g;

  const rl = hit("stt:" + clientIp(req), [{ n: 40, ms: 60_000 }, { n: 1500, ms: 86_400_000 }]);
  if (!rl.ok) return rateLimited(rl.retryAfter, cors);
  if (!process.env.GROQ_KEY) return json({ error: "Serveren mangler API-nøgle (GROQ_KEY)" }, 500, cors);

  const ct = (req.headers.get("content-type") || "audio/webm").toLowerCase();
  if (!AUDIO_CT.test(ct)) return json({ error: "Kun lydfiler accepteres" }, 415, cors);
  if (Number(req.headers.get("content-length") || 0) > MAX_AUDIO) return json({ error: "Lydfilen er for stor (maks 4 MB)" }, 413, cors);

  let buf;
  try { buf = await req.arrayBuffer(); } catch { return json({ error: "Kunne ikke læse lyd" }, 400, cors); }
  if (buf.byteLength > MAX_AUDIO) return json({ error: "Lydfilen er for stor (maks 4 MB)" }, 413, cors);
  if (buf.byteLength < 800) return json({ text: "" }, 200, cors); // for lidt lyd = ingen tale

  const q = new URL(req.url).searchParams;
  const langIn = (q.get("lang") || "da").toLowerCase();
  const lang = LANGS.has(langIn) ? langIn : "da";
  const ext = /mp4|m4a/.test(ct) ? "m4a" : /ogg/.test(ct) ? "ogg" : /wav/.test(ct) ? "wav" : /mpeg|mp3/.test(ct) ? "mp3" : "webm";
  const prompt = buildPrompt(lang, q.get("prompt") || "");

  const form = (model) => {
    const fd = new FormData();
    fd.append("file", new Blob([buf], { type: ct.split(";")[0] }), "audio." + ext);
    fd.append("model", model);
    if (lang !== "auto") fd.append("language", lang === "nb" ? "no" : lang);
    fd.append("prompt", prompt);
    fd.append("response_format", "verbose_json");
    fd.append("temperature", "0");
    return fd;
  };

  let up, model;
  for (model of MODELS) {
    try {
      up = await fetch("https://api.groq.com/openai/v1/audio/transcriptions", {
        method: "POST", headers: { Authorization: `Bearer ${process.env.GROQ_KEY}` }, body: form(model),
      });
    } catch { up = null; continue; }
    if (up.ok || (up.status !== 429 && up.status < 500)) break;   // hastighedsgrænse/serverfejl → prøv reservemodellen
  }
  if (!up) return json({ error: "Kunne ikke nå tale-tjenesten" }, 502, cors);
  if (!up.ok) { const t = await up.text().catch(() => ""); return json({ error: "Tale-tjenesten svarede med en fejl", status: up.status, detail: t.slice(0, 200) }, 502, cors); }
  const data = await up.json().catch(() => ({}));
  const text = keepSpeech(data).slice(0, 20000);
  return json({ text, model, q: quality(data, text) }, 200, cors);
}
