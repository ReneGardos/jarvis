// Gratis AI-billeder – den bedste vej, der er sat op, prøves først; fejler den, tager den næste over:
//
//  1. Puter (js.puter.com) → Googles Nano Banana 2, på René's EGEN gratis Puter-konto (månedlig gratis kvote). Kun når
//     kontoen er forbundet på enheden (login kræver et tryk – kan ikke ske midt i et chatsvar). Kan også redigere.
//  2. Cloudflare Workers AI via Jarvis-serveren (/api/image-free): FLUX.1 schnell / Leonardo Lucid Origin, 10.000 gratis
//     neurons pr. døgn. Kun når CF_ACCOUNT_ID + CF_AI_TOKEN er sat på Vercel – ellers springes den over.
//  3. AI Horde (aihorde.net): frivilliges grafikkort, Juggernaut XL m.fl. Anonymt, men 1–5 min. i kø. Kan redigere (img2img).
//  4. Pollinations' gamle gratis adresse: hurtig men svag (dec. 2026: modellen sana, højst 768 px, logo i billedet,
//     1 billede pr. 45 sek.). Kun som sidste udvej eller "hurtig prøve".
//
// Rene funktioner (URL'er, størrelser, payloads, svar-tolkning) er eksporteret og testet uden netværk.

export const POLLINATIONS = "https://image.pollinations.ai/prompt/";
export const HORDE = "https://aihorde.net/api/v2";
export const HORDE_ANON = "0000000000";
export const HORDE_AGENT = "jarvis:1.0:github.com/ReneGardos/jarvis";
/** Fotorealistiske modeller hos AI Horde i prioriteret rækkefølge (Horde vælger den første ledige). */
export const HORDE_PHOTO = ["Juggernaut XL", "AlbedoBase XL (SDXL)", "ICBINP XL", "AlbedoBase XL 3.1", "AbsoluteReality"];
export const NEGATIVE = "cartoon, illustration, painting, drawing, 3d render, cgi, anime, blurry, lowres, deformed, bad anatomy, extra fingers, watermark, text artifacts, oversaturated";

export const ASPECTS = { "1:1": 1, "4:5": 4 / 5, "3:4": 3 / 4, "2:3": 2 / 3, "9:16": 9 / 16, "5:4": 5 / 4, "4:3": 4 / 3, "3:2": 3 / 2, "16:9": 16 / 9 };

/** Bredde × højde i ca. `mp` megapixel, afrundet til `step` (Horde kræver 64). */
export function dims(aspect = "1:1", mp = 1, step = 64, max = 1536) {
  const r = ASPECTS[aspect] || 1, area = mp * 1024 * 1024, snap = (v) => Math.max(step * 4, Math.min(max, Math.round(v / step) * step));
  return { w: snap(Math.sqrt(area * r)), h: snap(Math.sqrt(area / r)) };
}

export const seed = () => Math.floor(Math.random() * 2_000_000_000);

/** Pollinations-adresse. Prompten renses for tegn, der kan ødelægge stien. */
export function pollinationsUrl(prompt, { aspect = "1:1", s = seed() } = {}) {
  const { w, h } = dims(aspect, 1, 16, 1536);
  const p = encodeURIComponent(String(prompt).replace(/[\/\\?#%]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 1500));
  return `${POLLINATIONS}${p}?width=${w}&height=${h}&seed=${s}&model=flux&nologo=true&private=true&safe=true`;
}

/** Bestilling hos AI Horde. Med `source` (base64 uden data:-præfiks) bliver det en redigering af billedet. */
export function hordePayload(prompt, { aspect = "1:1", source = null, strength = 0.55, negative = NEGATIVE } = {}) {
  const { w, h } = dims(aspect, 1, 64, 1024);           // anonyme brugere: højst ~1 MP
  return {
    prompt: `${String(prompt).trim().slice(0, 900)} ### ${negative}`,
    params: { sampler_name: "k_dpmpp_2m", karras: true, cfg_scale: 5.5, steps: 28, width: w, height: h, n: 1,
      ...(source ? { denoising_strength: Math.max(0.15, Math.min(0.9, Number(strength) || 0.55)) } : {}) },
    models: HORDE_PHOTO, nsfw: false, censor_nsfw: true, r2: true, shared: false, slow_workers: true, trusted_workers: false,
    ...(source ? { source_image: source, source_processing: "img2img" } : {}),
  };
}

/** Tolker Hordes status-svar → { done, wait, position, url, error } */
export function hordeState(j = {}) {
  if (j.faulted) return { done: true, error: "AI Horde kunne ikke lave billedet" };
  if (j.is_possible === false) return { done: true, error: "Ingen ledige AI Horde-maskiner kan lave dette lige nu" };
  const g = (j.generations || [])[0];
  if (g?.censored) return { done: true, error: "Billedet blev filtreret fra af AI Horde – prøv en anden beskrivelse" };
  if (g?.img) return { done: true, url: g.img, model: g.model || "" };
  return { done: false, wait: Number(j.wait_time) || 0, position: Number(j.queue_position) || 0, processing: Number(j.processing) || 0 };
}

const sleep = (ms, signal) => new Promise((res, rej) => {
  const t = setTimeout(res, ms);
  signal?.addEventListener("abort", () => { clearTimeout(t); rej(new DOMException("Afbrudt", "AbortError")); }, { once: true });
});

/** Hent et billede som data-URL (så det kan gemmes og redigeres). Kræver CORS; ellers bruges adressen direkte. */
export async function toDataUrl(url, { fetchImpl = fetch, signal, timeout = 90_000 } = {}) {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), timeout);
  signal?.addEventListener("abort", () => ctl.abort(), { once: true });
  try {
    const r = await fetchImpl(url, { signal: ctl.signal });
    if (!r.ok) { const e = new Error(r.status === 429 ? "for mange billeder lige nu" : r.status === 402 || r.status === 401 ? "kræver nu en nøgle" : `svarede ${r.status}`); e.status = r.status; throw e; }
    const type = r.headers.get("content-type") || "";
    if (!/^image\//.test(type)) throw new Error("svarede ikke med et billede");
    const blob = await r.blob();
    if (blob.size < 2000) throw new Error("billedet var tomt");
    return await new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.onerror = () => rej(new Error("kunne ikke læse billedet")); fr.readAsDataURL(blob); });
  } finally { clearTimeout(t); }
}

export async function viaPollinations(prompt, { aspect, fetchImpl = fetch, signal, onStatus } = {}) {
  onStatus?.("Laver en hurtig prøve (Pollinations) …");
  const url = pollinationsUrl(prompt, { aspect });
  const image = await toDataUrl(url, { fetchImpl, signal, timeout: 75_000 });
  return { image, source: "Pollinations (gratis prøve, 768 px)" };
}

// ---------------------------------------------------------------- Puter → Nano Banana (brugerens egen gratis konto)
export const PUTER_JS = "https://js.puter.com/v2/";
export const PUTER_MODELS = { auto: "gemini-3.1-flash-image", hurtig: "gemini-3.1-flash-lite-image", kvalitet: "gemini-3.1-flash-image" };
const PUTER_FLAG = "jarvis_puter";
const ls = () => { try { return globalThis.localStorage || null; } catch { return null; } };
/** Har brugeren forbundet Puter på denne enhed? (Så indlæses Puters script kun for dem, der har valgt det.) */
export const puterWanted = () => ls()?.getItem(PUTER_FLAG) === "1";
let puterP = null;
export function loadPuter(doc = globalThis.document) {
  if (globalThis.puter) return Promise.resolve(globalThis.puter);
  if (!doc) return Promise.reject(new Error("Puter kan kun bruges i appen"));
  if (!puterP) puterP = new Promise((res, rej) => {
    const s = doc.createElement("script"); s.src = PUTER_JS; s.async = true;
    s.onload = () => (globalThis.puter ? res(globalThis.puter) : rej(new Error("Puter indlæste ikke")));
    s.onerror = () => { puterP = null; rej(new Error("Puter kunne ikke hentes")); };
    doc.head.appendChild(s);
  });
  return puterP;
}
/** Kaldes fra et tryk (login åbner et vindue hos Puter). */
export async function connectPuter() {
  const P = await loadPuter();
  if (!(await P.auth.isSignedIn())) await P.auth.signIn();
  const ok = await P.auth.isSignedIn();
  if (ok) ls()?.setItem(PUTER_FLAG, "1");
  return ok;
}
export async function disconnectPuter() {
  ls()?.removeItem(PUTER_FLAG);
  try { if (globalThis.puter) await globalThis.puter.auth.signOut(); } catch {}
}
export async function puterReady() {
  if (!puterWanted()) return false;
  try { const P = await loadPuter(); return !!(await P.auth.isSignedIn()); } catch { return false; }
}
/** Puters svar er et <img>; hent dets indhold som data-URL. */
export async function imgToDataUrl(el, { fetchImpl = fetch, signal } = {}) {
  const src = typeof el === "string" ? el : el?.src;
  if (!src) throw new Error("Nano Banana returnerede intet billede");
  if (src.startsWith("data:image/")) return src;
  return toDataUrl(src, { fetchImpl, signal });
}
export async function viaPuter(prompt, { mode = "auto", source = null, sourceMime = "image/jpeg", onStatus, puter: P0, fetchImpl = fetch, signal } = {}) {
  const P = P0 || (await loadPuter());
  if (!P0 && !(await P.auth.isSignedIn())) throw new Error("Puter er ikke forbundet");
  onStatus?.(source ? "Nano Banana redigerer billedet …" : "Nano Banana laver billedet …");
  const opts = { model: PUTER_MODELS[mode] || PUTER_MODELS.auto, ...(source ? { input_image: source, input_image_mime_type: sourceMime } : {}) };
  let el;
  try { el = await P.ai.txt2img(prompt, opts); }
  catch (e) {
    const m = String(e?.message || e?.error?.message || e || "");
    throw new Error(/insufficient|funds|credit|limit|quota|upgrade/i.test(m) ? "din gratis Puter-kvote er brugt for denne måned" : m.slice(0, 160) || "Puter fejlede");
  }
  return { image: await imgToDataUrl(el, { fetchImpl, signal }), source: "Nano Banana 2 (din Puter-konto)" };
}

// ---------------------------------------------------------------- Cloudflare Workers AI via Jarvis-serveren
export const FREE_API = "https://jarvis-ai-steel-delta.vercel.app/api/image-free";
const CF_OFF = "jarvis_cf_off";
/** Serveren har sagt "ikke sat op" for nylig → spring over i 6 timer (spar et kald pr. billede). */
const cfOff = () => { const t = Number(ls()?.getItem(CF_OFF) || 0); return t && Date.now() - t < 6 * 3600_000; };
export async function viaCloudflare(prompt, { aspect = "1:1", mode = "auto", fetchImpl = fetch, signal, onStatus } = {}) {
  if (cfOff()) { const e = new Error("ikke sat op"); e.skip = true; throw e; }
  onStatus?.(mode === "kvalitet" ? "Laver billedet (Leonardo via Cloudflare, gratis) …" : "Laver billedet (FLUX via Cloudflare, gratis) …");
  const r = await fetchImpl(FREE_API, { method: "POST", headers: { "Content-Type": "application/json" }, signal,
    body: JSON.stringify({ prompt, aspect, tier: mode === "kvalitet" ? "kvalitet" : "hurtig" }) });
  const j = await r.json().catch(() => ({}));
  if (r.status === 501 || r.status === 404) { ls()?.setItem(CF_OFF, String(Date.now())); const e = new Error("ikke sat op"); e.skip = true; throw e; }
  if (!r.ok || !j.images?.[0]) throw new Error(j.error || `svarede ${r.status}`);
  return { image: j.images[0], source: `${j.model === "lucid-origin" ? "Leonardo Lucid Origin" : "FLUX.1 schnell"} (Cloudflare, gratis)` };
}

export async function viaHorde(prompt, { aspect, source = null, strength, fetchImpl = fetch, signal, onStatus, maxWait = 600_000, poll = 4000 } = {}) {
  const headers = { "Content-Type": "application/json", apikey: HORDE_ANON, "Client-Agent": HORDE_AGENT };
  const r = await fetchImpl(`${HORDE}/generate/async`, { method: "POST", headers, body: JSON.stringify(hordePayload(prompt, { aspect, source, strength })), signal });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.id) throw new Error(j.message || `AI Horde svarede ${r.status}`);
  const t0 = Date.now();
  while (Date.now() - t0 < maxWait) {
    await sleep(poll, signal);
    const c = await (await fetchImpl(`${HORDE}/generate/check/${j.id}`, { headers: { "Client-Agent": HORDE_AGENT }, signal })).json().catch(() => ({}));
    const st = hordeState(c);
    if (st.error) throw new Error(st.error);
    if (c.done) {
      const s = hordeState(await (await fetchImpl(`${HORDE}/generate/status/${j.id}`, { headers: { "Client-Agent": HORDE_AGENT }, signal })).json());
      if (s.error) throw new Error(s.error);
      if (!s.url) throw new Error("AI Horde returnerede intet billede");
      let image = s.url;
      try { image = await toDataUrl(s.url, { fetchImpl, signal }); } catch {}
      return { image, source: `AI Horde · ${s.model || "SDXL"}` };
    }
    onStatus?.(st.processing ? "AI Horde maler billedet nu …" : `I kø hos AI Horde${st.position ? ` (nr. ${st.position})` : ""}${st.wait ? ` · ca. ${Math.max(1, Math.round(st.wait / 60))} min.` : ""}`);
  }
  fetchImpl(`${HORDE}/generate/status/${j.id}`, { method: "DELETE", headers: { "Client-Agent": HORDE_AGENT } }).catch(() => {});
  throw new Error("AI Horde havde for travlt – prøv igen om lidt");
}

/**
 * Lav (eller redigér) et billede gratis.
 * mode: "auto" (hurtig først, så kvalitet) | "hurtig" (kun Pollinations) | "kvalitet" (kun AI Horde)
 * image: data-URL → redigering (kun AI Horde kan det gratis).
 * → { image (data-URL eller adresse), source, tried: [fejl] }
 */
const NAMES = { puter: "Nano Banana (Puter)", cloudflare: "Cloudflare", horde: "AI Horde", pollinations: "Pollinations" };

/** Rækkefølgen af tjenester. Ren funktion (testes). */
export function plan({ mode = "auto", edit = false, puter = false } = {}) {
  if (edit) return [...(puter ? ["puter"] : []), "horde"];
  if (mode === "hurtig") return [...(puter ? ["puter"] : []), "cloudflare", "pollinations", "horde"];
  return [...(puter ? ["puter"] : []), "cloudflare", "horde", "pollinations"];
}

/**
 * Lav (eller redigér) et billede gratis.
 * mode: "auto" | "hurtig" | "kvalitet". image: data-URL → redigering (Nano Banana hvis forbundet, ellers AI Horde).
 * → { image (data-URL eller adresse), source, tried: [fejl] }
 */
export async function makeImage(prompt, { aspect = "1:1", mode = "auto", image = null, strength = 0.55, fetchImpl = fetch, signal, onStatus, puter, usePuter } = {}) {
  const p = String(prompt || "").trim();
  if (p.length < 3) throw new Error("Beskriv billedet");
  const withPuter = usePuter ?? (puter ? true : await puterReady());
  const order = plan({ mode, edit: !!image, puter: withPuter });
  const source = image ? String(image).replace(/^data:image\/[a-z]+;base64,/, "") : null;
  const sourceMime = image ? (String(image).match(/^data:(image\/[a-z]+);/)?.[1] || "image/jpeg") : null;
  const run = { puter: viaPuter, cloudflare: viaCloudflare, horde: viaHorde, pollinations: viaPollinations };
  const tried = [];
  for (const name of order) {
    try { return { ...(await run[name](p, { aspect, mode, source, sourceMime, strength, fetchImpl, signal, onStatus, puter })), tried }; }
    catch (e) {
      if (e.name === "AbortError") throw e;
      if (!e.skip) tried.push(`${NAMES[name]}: ${e.message || e}`);
      const next = order[order.indexOf(name) + 1];
      if (next && !e.skip) onStatus?.(`${NAMES[name]} svarede ikke – prøver ${NAMES[next]}${next === "horde" ? " (kan tage et par minutter)" : ""} …`);
    }
  }
  const err = new Error(`Ingen gratis billedtjeneste kunne lave billedet lige nu (${tried.join("; ")})`); err.tried = tried; throw err;
}

/** Systemprompt til at gøre en dansk beskrivelse til en engelsk fotoprompt (bruges med den gratis chat-AI). */
export const PHOTO_PROMPT = `Turn the user's (often Danish) image request into ONE English prompt for a photorealistic image model.
Keep every concrete detail (people, objects, colours, place, text in quotes). Unless another style is asked for, describe a real photograph:
subject and action, setting (Danish/Scandinavian details when relevant), time of day and light, camera and lens (e.g. "full-frame camera, 35mm, f/2.8"),
composition, real textures and natural imperfections. No filler words like "8k, masterpiece". Max 80 words. Reply with the prompt only.`;

/** Dansk → engelsk fotoprompt med den gratis chat-AI; fejler den, bruges teksten som den er. */
export async function photoPrompt(text, gen) {
  if (!gen) return text;
  try {
    const out = String(await gen([{ role: "system", content: PHOTO_PROMPT }, { role: "user", content: text }], { temperature: 0.4, max_tokens: 300, tier: "fast" }) || "")
      .replace(/^["'\s]+|["'\s]+$/g, "").trim();
    return out.length > 10 ? out.slice(0, 1200) : text;
  } catch { return text; }
}
