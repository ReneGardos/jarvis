// Nyheder til Jarvis: henter de seneste artikler om et emne fra danske og internationale medier (Google News RSS,
// med Bing News som reserve) og returnerer dem som JSON. RSS kan ikke hentes direkte fra appen (ingen CORS), derfor
// går det gennem her. Ingen nøgler. Samme beskyttelse som chat.js: kun Jarvis' egne adresser, rate limiting og validering.
import { clientIp, gate, hit, json, rateLimited } from "./_guard.js";

export const config = { runtime: "edge" };

const LANGS = { da: { hl: "da", gl: "DK", ceid: "DK:da", cc: "dk", setlang: "da" }, en: { hl: "en-US", gl: "US", ceid: "US:en", cc: "us", setlang: "en" } };
const MAX_ITEMS = 15;

/** Renser en søgning: 2–100 tegn, ingen styretegn. Ren funktion. */
export function cleanQuery(q) {
  const t = String(q || "").replace(/[\u0000-\u001f<>]/g, " ").replace(/\s+/g, " ").trim();
  return t.length >= 2 && t.length <= 100 ? t : "";
}

const decode = (s) => String(s || "")
  .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
  .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&amp;/g, "&").trim();
const tag = (xml, name) => decode(xml.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`, "i"))?.[1]);

/** RSS → [{ title, url, source, date }]. Fjerner " - Kilde" fra titlen og dubletter. Ren funktion. */
export function parseRss(xml) {
  const out = [], seen = new Set();
  for (const m of String(xml || "").matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/gi)) {
    const it = m[1];
    let title = tag(it, "title").replace(/<[^>]+>/g, "");
    const source = tag(it, "source") || tag(it, "News:Source") || "";
    if (source && title.endsWith(" - " + source)) title = title.slice(0, -(source.length + 3));
    const url = tag(it, "link");
    const ts = Date.parse(tag(it, "pubDate"));
    const key = title.toLowerCase().replace(/\W+/g, " ").trim().slice(0, 80);
    if (!title || !/^https:\/\//.test(url) || seen.has(key)) continue;
    seen.add(key);
    out.push({ title: title.slice(0, 300), url, source: source.slice(0, 80), date: Number.isFinite(ts) ? new Date(ts).toISOString() : null });
  }
  return out.sort((a, b) => (b.date || "").localeCompare(a.date || "")).slice(0, MAX_ITEMS);
}

export function feedUrls(q, lang = "da", days = 7) {
  const L = LANGS[lang] || LANGS.da;
  return [
    `https://news.google.com/rss/search?${new URLSearchParams({ q: `${q} when:${days}d`, hl: L.hl, gl: L.gl, ceid: L.ceid })}`,
    `https://www.bing.com/news/search?${new URLSearchParams({ q, format: "rss", cc: L.cc, setlang: L.setlang })}`,
  ];
}

export default async function handler(req, { fetchImpl = globalThis.fetch } = {}) {
  const g = gate(req, { methods: "GET, OPTIONS" });
  if (g.res) return g.res;
  const { cors } = g;
  const lim = hit("news:" + clientIp(req), [{ n: 60, ms: 60_000 }, { n: 600, ms: 3_600_000 }]);
  if (!lim.ok) return rateLimited(lim.retryAfter, cors);
  const u = new URL(req.url);
  const q = cleanQuery(u.searchParams.get("q"));
  if (!q) return json({ error: "Skriv et emne på 2–100 tegn" }, 400, cors);
  const lang = LANGS[u.searchParams.get("lang")] ? u.searchParams.get("lang") : "da";
  const days = Math.min(30, Math.max(1, +u.searchParams.get("days") || 7));
  let lastErr = "";
  for (const url of feedUrls(q, lang, days)) {
    try {
      const r = await fetchImpl(url, { headers: { "User-Agent": "Mozilla/5.0 (compatible; JarvisNews/1.0)", Accept: "application/rss+xml, application/xml, text/xml" } });
      if (!r.ok) { lastErr = `kilden svarede ${r.status}`; continue; }
      const items = parseRss(await r.text());
      if (items.length) return json({ q, items, source: new URL(url).hostname }, 200, { ...cors, "Cache-Control": "public, s-maxage=900, stale-while-revalidate=1800" });
    } catch (e) { lastErr = e.message; }
  }
  return json({ q, items: [], note: lastErr ? "Nyhedskilderne svarede ikke: " + lastErr : "Ingen nyheder fundet" }, 200, cors);
}
