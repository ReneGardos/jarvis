// Tale→tekst på serveren: appen optager lyd og sender den hertil; vi sender den videre til Groq Whisper og returnerer teksten.
// Nøglen bliver på serveren. Samme beskyttelse som chat.js.
// Dansk forstås langt bedre med den fulde whisper-large-v3 (turbo er kun reserve ved hastighedsgrænse), en ordliste
// med navne og fagord (prompt), og et filter mod Whispers kendte "spøgelsestekster" ved stilhed.
import { limit, clientIp, gate, hit, json, rateLimited } from "./_guard.js";

export const config = { runtime: "edge" };

const MAX_AUDIO = 4 * 1024 * 1024; // 4 MB opus ≈ 15+ min tale (Vercel tillader højst 4,5 MB pr. request)
const LANGS = new Set(["da", "en", "sv", "no", "nb", "de", "auto"]);
const AUDIO_CT = /^audio\/(webm|ogg|mp4|m4a|x-m4a|mpeg|mp3|wav|x-wav)(;.*)?$/i;
export const MODELS = ["whisper-large-v3", "whisper-large-v3-turbo"];
// Whisper bruger prompten som "teksten lige før" – en naturlig dansk sætning med tegnsætning giver bedre dansk
// (rigtig stavning, æ/ø/å, punktum) end en ordliste, som den ellers kan begynde at gentage.
const BASE_PROMPT = { da: "Hej Jarvis. Det er René. Vi taler dansk om rengøring hos Success Cleaning, fakturaer, tilbud, kunder, medarbejdere, opgaver og byggeri efter BR18 i Odense.",
  en: "Hi Jarvis, it's René. We talk about Success Cleaning, invoices, quotes, customers, employees and tasks." };
/** Har Whisper bare gentaget prompten (sker ved stilhed)? Ren funktion. */
export function echoesPrompt(text, prompt) {
  const w = (x) => String(x || "").toLowerCase().replace(/[^a-zæøå0-9 ]+/g, " ").split(/\s+/).filter((y) => y.length > 1);
  const t = w(text), p = w(prompt), known = new Set(p);
  if (t.length < 3) return false;
  // Et ægte ekko er en lang stump af ordlisten ord for ord. Korte kommandoer, der tilfældigvis bruger ordlistens ord
  // ("tegn en raket" på lærredet, hvor ordlisten er tegne-ord), er rigtig tale.
  let run = 0, at = 0;
  for (let i = 0; i < t.length; i++) for (let j = 0; j < p.length; j++) { let k = 0; while (t[i + k] && t[i + k] === p[j + k]) k++; if (k > run) { run = k; at = j; } }
  // ordlistens begyndelse ("Hej Jarvis, det er René") er det, Whisper oftest gentager ved stilhed
  if (at <= 1 && run >= 4 && run >= t.length * 0.7) return true;
  return run >= Math.min(6, Math.max(4, p.length - 1)) || (t.length >= 6 && t.filter((x) => known.has(x)).length / t.length >= 0.85);
}

/** Siger René præcis én af de ordrer, der står som eksempel i ordlisten ("Tegn et hus på 120 kvadratmeter"), er det tale og ikke et ekko. Ren funktion. */
export function oneOrder(data, text, prompt) {
  const f = (x) => String(x || "").toLowerCase().replace(/[^a-zæøå0-9 ]+/g, " ").replace(/\s+/g, " ").trim(), t = f(text), l = String(prompt || "").split(/[.!?]+/).map(f).filter(Boolean);
  const s = Array.isArray(data?.segments) ? data.segments : []; return l.slice(2).includes(t) && s.length > 0 && s.every((x) => (+x.no_speech_prob || 0) < 0.3 && (+x.avg_logprob || 0) > -0.6);
}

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
const isSpeech = (s) => !(s.no_speech_prob > 0.6 && s.avg_logprob < -0.7) && !(s.avg_logprob < -1.2) && !isGhost(s.text);
/** Saml teksten af de segmenter, Whisper selv mener er tale. Ren funktion. */
export function keepSpeech(data) {
  const segs = Array.isArray(data?.segments) ? data.segments : null;
  if (!segs?.length) return isGhost(data?.text) ? "" : String(data?.text || "").trim();
  const kept = segs.filter(isSpeech);
  return kept.map((s) => String(s.text || "").trim()).join(" ").replace(/\s+/g, " ").trim();
}
/** Tal til fejlfinding – UDEN selve teksten: hvor meget hørte Whisper, hvor sikker var den, og hvor meget sorterede vi fra? Ren funktion. */
export function quality(data, kept) {
  const segs = Array.isArray(data?.segments) ? data.segments : [];
  const avg = (k) => (segs.length ? +(segs.reduce((a, s) => a + (+s[k] || 0), 0) / segs.length).toFixed(2) : null);
  return { sec: +(+data?.duration || 0).toFixed(1), segs: segs.length, raw: String(data?.text || "").trim().length, kept: String(kept || "").length, logprob: avg("avg_logprob"), nospeech: avg("no_speech_prob") };
}

/** Gennemsnitlig sikkerhed (avg_logprob) over de segmenter, der tæller som tale – null hvis ukendt. Ren funktion. */
export function confidence(data) {
  const segs = (Array.isArray(data?.segments) ? data.segments : []).filter(isSpeech);   // kun det, vi faktisk beholder
  return segs.length ? segs.reduce((a, s) => a + (+s.avg_logprob || 0), 0) / segs.length : null;
}
/** Mere tekst end der kan nå at blive sagt på den tid (ca. 20 tegn i sekundet er hurtig dansk tale)? Så har Whisper digtet. Ren funktion. */
export function tooDense(text, sec) { return sec > 0 && String(text || "").length > 20 * sec + 8; }
/** Digtede Whisper en undertekst-linje ("Danske tekster af …") oven i rigtig tale? Så blev der sagt noget, vi ikke fik fat i. Ren funktion. */
export function invented(data, text) { return !text && !!String(data?.text || "").trim() && +data?.duration > 0.9 && !(confidenceAll(data).nospeech > 0.6); }
const confidenceAll = (data) => { const s = Array.isArray(data?.segments) ? data.segments : []; return { nospeech: s.length ? s.reduce((a, x) => a + (+x.no_speech_prob || 0), 0) / s.length : 0 }; };
/** Er to udskrifter i praksis ens (store bogstaver og tegn tæller ikke)? Ren funktion. */
export const sameText = (a, b) => { const f = (x) => String(x || "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim(); return f(a) === f(b); };
/** Skal vi høre lyden én gang til uden ordlisten? Ved lav sikkerhed eller umuligt meget tekst. Ren funktion. */
export function doubtful(data, text) {
  if (!text) return false;
  const c = confidence(data);
  return tooDense(text, +data?.duration || 0) || (c !== null && c < -0.5);
}
/**
 * Vælg mellem udskriften MED ordliste (a) og UDEN (b). Ordlisten hjælper med navne, men ved utydelig lyd kan den få
 * Whisper til at skrive ordlistens ord i stedet for det, der blev sagt. Returnerer "a" eller "b". Ren funktion.
 */
export function pickBetter(a, b) {
  if (!b.text) return "a";                                   // uden ordliste hørte den ingenting – behold den første
  if (!a.text) return "b";                                   // første forsøg gentog bare ordlisten
  const score = (x) => (confidence(x.data) ?? -1) - (tooDense(x.text, +x.data?.duration || 0) ? 1 : 0);
  return score(b) > score(a) + 0.05 ? "b" : "a";
}

const GREET = { da: "Hej Jarvis. Det er René.", en: "Hi Jarvis, it's René." };
const tidy = (x, n) => String(x || "").replace(/[\u0000-\u001f<>{}]/g, " ").replace(/\s+/g, " ").trim().slice(0, n);
/**
 * Ordlisten til Whisper: faste fagord + navne fra appen. Kort, fordi Whisper kun læser de sidste ~224 tokens. Ren funktion.
 * ctx: hvad der tales om lige nu (fx tegne-ord på lærredet). Så erstatter den firma-ordene, der ellers trækker
 * udskriften mod "rengøring" og "faktura", når René siger "raket" eller "spejlvend".
 */
export function buildPrompt(lang, extra = "", ctx = "") {
  const c = tidy(ctx, 500);
  const base = c ? `${GREET[lang] || GREET.da} ${c}` : BASE_PROMPT[lang] || BASE_PROMPT.da;
  return [base, tidy(extra, c ? 200 : 400)].filter(Boolean).join(" ");
}

export default async function handler(req) {
  const g = gate(req);
  if (g.res) return g.res;
  const { cors } = g;

  const rl = await limit("stt:" + clientIp(req), [{ n: 40, ms: 60_000 }, { n: 1500, ms: 86_400_000 }]);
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
  const prompt = buildPrompt(lang, q.get("prompt") || "", q.get("ctx") || "");

  const form = (model, withPrompt) => {
    const fd = new FormData();
    fd.append("file", new Blob([buf], { type: ct.split(";")[0] }), "audio." + ext);
    fd.append("model", model);
    if (lang !== "auto") fd.append("language", lang === "nb" ? "no" : lang);
    if (withPrompt) fd.append("prompt", prompt);
    fd.append("response_format", "verbose_json");
    fd.append("temperature", "0");
    return fd;
  };
  /** Ét forsøg: prøver modellerne i rækkefølge. Returnerer { up, model }. */
  const ask = async (withPrompt, models = MODELS) => {
    let up = null, model;
    for (model of models) {
      try {
        up = await fetch("https://api.groq.com/openai/v1/audio/transcriptions", {
          method: "POST", headers: { Authorization: `Bearer ${process.env.GROQ_KEY}` }, body: form(model, withPrompt),
        });
      } catch { up = null; continue; }
      if (up.ok || (up.status !== 429 && up.status < 500)) break;   // hastighedsgrænse/serverfejl → prøv reservemodellen
    }
    return { up, model };
  };

  // Anden mening: den lille model hører det samme UDEN ordliste. Den har sin egen kvote og kører samtidig, så det koster næsten ingen tid.
  const second$ = q.get("alt") === "1" && buf.byteLength < 500_000
    ? ask(false, [MODELS[1]]).then(async (r) => { if (!r.up?.ok) return null; const d = await r.up.json().catch(() => ({})); return { data: d, text: keepSpeech(d).slice(0, 2000), model: r.model }; }).catch(() => null) : null;
  let { up, model } = await ask(true);
  if (!up) return json({ error: "Kunne ikke nå tale-tjenesten" }, 502, cors);
  if (!up.ok) { const t = await up.text().catch(() => ""); return json({ error: "Tale-tjenesten svarede med en fejl", status: up.status, detail: t.slice(0, 200) }, 502, cors); }
  let data = await up.json().catch(() => ({}));
  let text = keepSpeech(data).slice(0, 20000);
  const echoed = echoesPrompt(text, prompt) && !oneOrder(data, text, prompt);              // Whisper gentog bare ordlisten – så ved vi ikke, hvad der blev sagt
  if (echoed) text = "";
  // Tvivlsom udskrift (lav sikkerhed, eller mere tekst end lyden kan rumme): hør den igen uden ordlisten, og behold den bedste.
  let tries = 1, used = "ordliste";
  if (echoed || invented(data, text) || doubtful(data, text)) {
    const second = await ask(false).catch(() => ({ up: null }));
    if (second.up?.ok) {
      tries = 2;
      const d2 = await second.up.json().catch(() => ({}));
      const t2 = keepSpeech(d2).slice(0, 20000);
      if (pickBetter({ data, text }, { data: d2, text: t2 }) === "b") { data = d2; text = t2; model = second.model; used = "uden"; }
    }
  }
  const other = second$ ? await Promise.race([second$, new Promise((r) => setTimeout(() => r(null), text ? 700 : 4000))]) : null;
  const alts = other?.text && !tooDense(other.text, +other.data?.duration || 0) ? [other.text] : [];
  if (!text && alts.length) { text = alts.shift(); data = other.data; model = other.model; used = "anden model"; }   // den første fik intet ud af det
  // Stadig mere tekst end der kan være sagt på den tid → det er digt, ikke tale. Hellere bede om en gentagelse end skrive noget forkert.
  if (tooDense(text, +data?.duration || 0) && (confidence(data) ?? 0) < -0.5) text = "";
  return json({ text, ...(alts.length && !sameText(alts[0], text) ? { alts } : {}), model, q: { ...quality(data, text), tries, used } }, 200, cors);
}
