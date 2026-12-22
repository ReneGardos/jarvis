// Gratis AI-billeder direkte fra appen – ingen nøgle, ingen Jarvis-server, ingen betaling.
//
//  1. Pollinations (image.pollinations.ai, FLUX): hurtigt (5–20 sek.), ca. 1 billede pr. 15 sek. pr. telefon.
//  2. AI Horde (aihorde.net): frivilliges grafikkort, fotorealistiske SDXL-modeller (Juggernaut XL m.fl.). Langsommere
//     (typisk 1–5 min. i kø), men også gratis og anonymt – og kan REDIGERE et billede (img2img).
// Begge kaldes fra telefonen selv, så kvoten er brugerens egen og deles ikke med andre. Fejler den ene, prøves den næste.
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
  onStatus?.("Laver billedet (FLUX) …");
  const url = pollinationsUrl(prompt, { aspect });
  const image = await toDataUrl(url, { fetchImpl, signal, timeout: 75_000 });
  return { image, source: "Pollinations · FLUX" };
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
export async function makeImage(prompt, { aspect = "1:1", mode = "auto", image = null, strength = 0.55, fetchImpl = fetch, signal, onStatus } = {}) {
  const p = String(prompt || "").trim();
  if (p.length < 3) throw new Error("Beskriv billedet");
  const steps = image ? [["horde", viaHorde]] : mode === "hurtig" ? [["pollinations", viaPollinations]] : mode === "kvalitet" ? [["horde", viaHorde]] : [["pollinations", viaPollinations], ["horde", viaHorde]];
  const source = image ? String(image).replace(/^data:image\/[a-z]+;base64,/, "") : null;
  const tried = [];
  for (const [name, fn] of steps) {
    try { return { ...(await fn(p, { aspect, source, strength, fetchImpl, signal, onStatus })), tried }; }
    catch (e) {
      if (e.name === "AbortError") throw e;
      tried.push(`${name === "pollinations" ? "Pollinations" : "AI Horde"}: ${e.message || e}`);
      if (steps.length > 1) onStatus?.("Første tjeneste svarede ikke – prøver AI Horde (kan tage et par minutter) …");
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
