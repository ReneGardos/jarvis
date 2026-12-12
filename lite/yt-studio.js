// YouTube-studie (rene funktioner – testes i node): kanal, idéer, manus i scener, YouTube-metadata, undertekster,
// bevægelse i billederne og godkendelseskøen. Selve videoen laves i appen (yt-studio-ui.js): gratis billeder,
// Jarvis' egen stemme på enheden og undertekster → én videofil. Intet udgives uden René's "Ja".

export const FORMATS = { short: { navn: "Shorts (lodret, under 1 min.)", w: 1080, h: 1920, scener: [5, 7], sek: [35, 58] },
  lang: { navn: "Almindelig video (vandret, 3–6 min.)", w: 1920, h: 1080, scener: [10, 16], sek: [180, 360] } };
export const FREQS = { daglig: "Hver dag", "3uge": "3 gange om ugen", ugentlig: "En gang om ugen" };
export const STATUS = { manus: "Manus", video: "Video lavet", klar: "Klar – venter på dit ja", godkendt: "Godkendt", udgivet: "Udgivet" };

export function defaultChannel() {
  return { navn: "", emne: "", stil: "Rolig, klar og venlig. Konkrete råd, ingen overdrivelser.", sprog: "da", format: "short", frekvens: "3uge", tidspunkt: "17:00" };
}

/** Prompt til manus. Svar kun med JSON – så kan det tjekkes og rettes, før der laves video. */
export function scriptPrompt(ch, idea = "", recent = []) {
  const f = FORMATS[ch.format] || FORMATS.short;
  return [{ role: "system", content: `Du skriver manus til YouTube-kanalen "${ch.navn || "uden navn"}" om ${ch.emne || "et emne brugeren vælger"}. Stil: ${ch.stil}.
Sprog: ${ch.sprog === "en" ? "engelsk" : "dansk"}. Format: ${f.navn}, ${f.scener[0]}–${f.scener[1]} scener, i alt ${f.sek[0]}–${f.sek[1]} sekunder fortælling.
Svar KUN med JSON: {"titel":"…","beskrivelse":"…","tags":["…"],"scener":[{"tekst":"det der siges (1–3 korte sætninger)","overlay":"højst 6 ord på skærmen","billede":"detaljeret ENGELSK billedbeskrivelse, fotorealistisk, ingen tekst i billedet"}]}
Regler: første scene fanger seeren på 3 sekunder. Sidste scene beder om at abonnere. Ingen påstande, du ikke kan stå inde for. Ingen rigtige personers navne eller varemærker i billederne.` },
    { role: "user", content: `${idea ? `Idé: ${idea}` : "Find selv en god idé, der passer til kanalen."}${recent.length ? `\nUndgå at gentage: ${recent.slice(0, 10).join("; ")}` : ""}` }];
}

const clip = (s, n) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, n);

/** AI'ens svar → rent manus. Kaster med en forståelig fejl, hvis der ikke er brugbare scener. */
export function parseScript(raw, format = "short") {
  let j = raw;
  if (typeof raw === "string") {
    const m = raw.match(/\{[\s\S]*\}/);
    try { j = JSON.parse(m ? m[0] : raw); } catch { throw new Error("AI'en svarede ikke med et brugbart manus – prøv igen"); }
  }
  const max = (FORMATS[format] || FORMATS.short).scener[1] + 2;
  const scener = (Array.isArray(j?.scener) ? j.scener : []).map((s) => ({ tekst: clip(s?.tekst, 400), overlay: clip(s?.overlay, 60), billede: clip(s?.billede, 400) }))
    .filter((s) => s.tekst).slice(0, max);
  if (scener.length < 2) throw new Error("Manuset havde for få scener – prøv igen");
  return { titel: clip(j.titel, 100) || clip(scener[0].overlay || scener[0].tekst, 100), beskrivelse: clip(j.beskrivelse, 4500), tags: (Array.isArray(j.tags) ? j.tags : []).map((t) => clip(t, 40)).filter(Boolean), scener };
}

/** YouTubes regler: titel ≤ 100 tegn, beskrivelse ≤ 5000, tags samlet ≤ 500, ingen < eller >. */
export function ytMeta(ep, ch = {}) {
  const no = (s) => String(s || "").replace(/[<>]/g, "");
  const tags = [];
  let len = 0;
  for (const t of (ep.tags || []).map(no)) { if (len + t.length + 1 > 500) break; tags.push(t); len += t.length + 1; }
  const desc = [no(ep.beskrivelse), "", ...(ch.navn ? [`Abonnér på ${no(ch.navn)} for flere videoer.`] : []), "", "Lavet med hjælp fra AI (billeder og stemme)."].join("\n").trim();
  return { title: no(ep.titel).slice(0, 100) || "Ny video", description: desc.slice(0, 5000), tags, containsSyntheticMedia: true,
    shorts: ep.format === "short" };
}

/** Gratis billede (Pollinations' åbne adresse). Ingen nøgle; højst ét billede pr. 15 sek. uden konto. */
export function imageUrl(prompt, { w = 1080, h = 1920, seed = 1 } = {}) {
  const p = encodeURIComponent(clip(prompt, 380) || "abstract calm background");
  return `https://image.pollinations.ai/prompt/${p}?width=${Math.min(w, 1536)}&height=${Math.min(h, 1536)}&seed=${seed}&nologo=true&model=flux`;
}

/** Hvor lang tid skal en scene vare uden stemme? Ca. 2,6 ord i sekundet, mindst 3 sek. */
export const readSeconds = (text) => Math.max(3, Math.round((String(text || "").split(/\s+/).filter(Boolean).length / 2.6) * 10) / 10);

/** Undertekster til én scene: korte linjer (højst ~38 tegn), fordelt efter antal ord over sekunderne. */
export function subtitleChunks(text, sec, maxChars = 38) {
  const words = String(text || "").split(/\s+/).filter(Boolean), lines = [];
  let cur = [];
  for (const w of words) {
    if (cur.length && (cur.join(" ") + " " + w).length > maxChars) { lines.push(cur); cur = []; }
    cur.push(w);
  }
  if (cur.length) lines.push(cur);
  const total = words.length || 1;
  let t = 0;
  return lines.map((ws) => { const d = (ws.length / total) * sec, out = { from: +t.toFixed(3), to: +(t + d).toFixed(3), text: ws.join(" ") }; t += d; return out; });
}

/** Langsom zoom/panorering (Ken Burns): p 0→1 → {scale, dx, dy} i andele af billedet. Retningen skifter pr. scene. */
export function kenBurns(p, i = 0) {
  const e = Math.min(1, Math.max(0, p)), dir = i % 4;
  const scale = dir % 2 ? 1.18 - 0.14 * e : 1.04 + 0.14 * e;
  const dx = [0.03, -0.03, 0.02, -0.02][dir] * (e - 0.5), dy = [0.02, 0.02, -0.02, -0.02][dir] * (e - 0.5);
  return { scale: +scale.toFixed(4), dx: +dx.toFixed(4), dy: +dy.toFixed(4) };
}

/** Næste udgivelsestidspunkter efter kanalens rytme (lokal tid). */
export function nextSlots(ch, from = new Date(), n = 3) {
  const [hh, mm] = String(ch.tidspunkt || "17:00").split(":").map(Number);
  const days = ch.frekvens === "daglig" ? [0, 1, 2, 3, 4, 5, 6] : ch.frekvens === "ugentlig" ? [4] : [1, 3, 5];   // 3uge: man, ons, fre
  const out = [], d = new Date(from);
  d.setSeconds(0, 0);
  for (let i = 0; out.length < n && i < 60; i++) {
    const c = new Date(d.getFullYear(), d.getMonth(), d.getDate() + i, hh || 0, mm || 0);
    if (c > from && days.includes(c.getDay())) out.push(c);
  }
  return out;
}

/** Godkendelseskøen: videoer, der er lavet og venter på René's "Ja", ældste først. */
export const awaiting = (eps = []) => eps.filter((e) => e.status === "klar").sort((a, b) => (a.lavet || 0) - (b.lavet || 0));

/** Skift status med kontrol – fx kan intet blive "udgivet" uden at være godkendt først. */
export function advance(ep, to, now = Date.now()) {
  const order = ["manus", "video", "klar", "godkendt", "udgivet"], a = order.indexOf(ep.status), b = order.indexOf(to);
  if (b < 0) throw new Error("Ukendt status");
  if (to === "udgivet" && ep.status !== "godkendt") throw new Error("En video skal godkendes, før den udgives");
  if (b > a + 1 && !(ep.status === "video" && to === "klar")) throw new Error(`Kan ikke springe fra ${STATUS[ep.status]} til ${STATUS[to]}`);
  return { ...ep, status: to, [to === "godkendt" ? "godkendtAt" : to === "udgivet" ? "udgivetAt" : "opdateret"]: now };
}
