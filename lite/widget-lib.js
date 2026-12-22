// Kortbiblioteket: alle de kort man kan lægge på forsiden ud over de faste.
// Hvert kort-type har: titel, kategori, beskrivelse, felter (opsætning), ttl (hvor længe data er friske),
// load(cfg, ctx) → data (må hente fra nettet, dine projekter eller appens data) og render(data, cfg) → html.
// Al parsing er rene funktioner, så de kan testes uden net. Ingen tal opfindes: fejler en kilde, siger kortet det.
import { esc } from "./md.js";
import { icon } from "./dash-pro.js";
import { snapshot, waitingItems, weekStats } from "./waiting.js";
import { stats as leadStats, followUps } from "./leads.js";
import { paperValue, newPaper } from "./trader.js";
import { quoteStats } from "./firms.js";

export const CATS = { net: "Fra nettet", proj: "Dine projekter", ana: "Analyser", salg: "Salg og marked", tool: "Værktøjer", custom: "Byg selv" };
const MIN = 60e3, HOUR = 60 * MIN;

// ---------------- små hjælpere ----------------
const kr = (n, d = 0) => (Number.isFinite(+n) ? (+n).toLocaleString("da-DK", { minimumFractionDigits: d, maximumFractionDigits: d }) : "–");
export const num = kr;
/** Ændring i procent: "+1,4 %", "−0,8 %" og "0,0 %" (aldrig "−0,0 %"). */
const pct = (n) => { if (n == null || !Number.isFinite(+n)) return ""; const r = Math.round(+n * 10) / 10; return `${r > 0 ? "+" : r < 0 ? "−" : ""}${Math.abs(r).toFixed(1).replace(".", ",")} %`; };
export const pctText = pct;
/** Pris med så mange decimaler, som beløbet fortjener: 316.252 kr. · 401,20 kr. · 1,234 kr. */
export const price = (v) => (v == null || !Number.isFinite(+v) ? "–" : `${kr(v, v >= 1000 ? 0 : v >= 10 ? 2 : v >= 0.1 ? 3 : 5)} kr.`);
const dayKey = (d) => new Date(d).toISOString().slice(0, 10);
export async function getJson(url, fetchImpl = globalThis.fetch) {
  const r = await fetchImpl(url);
  if (!r.ok) throw new Error(`Kilden svarede ${r.status}`);
  return r.json();
}
const list = (rows) => `<ul class="dash-list">${rows.join("")}</ul>`;
const row = (left, right = "", cls = "") => `<li class="${cls}"><span>${left}</span>${right ? `<time>${right}</time>` : ""}</li>`;
const readouts = (pairs) => `<dl class="readouts">${pairs.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${v}</dd></div>`).join("")}</dl>`;
const note = (t) => `<p class="muted wl-note">${esc(t)}</p>`;
/** Knap der sender en besked til Jarvis i chatten (slutter teksten med ": ", venter chatten på resten). */
const askBtn = (text, label) => `<button class="btn sub sm" data-wask="${esc(text)}" type="button">${esc(label)}</button>`;

/** Små søjler (SVG) – bruges af analyse-kortene. values: tal, labels: tekst under. Ren funktion. */
export function bars(values, labels = [], { h = 64, fmt = (v) => kr(v), cls = () => "" } = {}) {
  const max = Math.max(1, ...values.map((v) => Math.abs(+v || 0)));
  const n = values.length || 1, w = 100 / n;
  return `<div class="wl-bars" role="img" aria-label="${esc(values.map((v, i) => `${labels[i] || i + 1}: ${fmt(v)}`).join(", "))}">
    <svg viewBox="0 0 100 ${h}" preserveAspectRatio="none">${values.map((v, i) => {
      const bh = Math.max(1.5, (Math.abs(+v || 0) / max) * (h - 4));
      return `<rect class="${cls(i)}" x="${(i * w + w * 0.15).toFixed(2)}" y="${(h - bh).toFixed(2)}" width="${(w * 0.7).toFixed(2)}" height="${bh.toFixed(2)}" rx="1.2"><title>${esc(labels[i] || "")}: ${esc(fmt(v))}</title></rect>`;
    }).join("")}</svg>
    <div class="wl-bar-labels">${labels.map((l) => `<span>${esc(l)}</span>`).join("")}</div></div>`;
}

/** Linje (sparkline) som SVG. Ren funktion. */
export function spark(values, { h = 48 } = {}) {
  const v = values.filter((x) => Number.isFinite(+x)).map(Number);
  if (v.length < 2) return "";
  const lo = Math.min(...v), hi = Math.max(...v), span = hi - lo || 1;
  const pts = v.map((x, i) => `${(i / (v.length - 1) * 100).toFixed(2)},${(h - 3 - (x - lo) / span * (h - 6)).toFixed(2)}`).join(" ");
  return `<svg class="wl-spark" viewBox="0 0 100 ${h}" preserveAspectRatio="none" aria-hidden="true"><polyline points="${pts}" /></svg>`;
}

// ---------------- rene parsere og beregninger (testes) ----------------

/** Henter en værdi ud af JSON med en sti som "data.items.0.name". Ren funktion. */
export function pick(obj, path) {
  if (!path) return obj;
  return String(path).split(".").filter(Boolean).reduce((o, k) => (o == null ? undefined : o[k]), obj);
}

/** Elpriser fra Energi Data Service (DayAheadPrices eller ældre Elspotprices) → timepriser i kr./kWh. */
export function parseElpris(json) {
  const recs = json?.records || [];
  const byHour = new Map();
  for (const r of recs) {
    const t = r.TimeDK || r.HourDK;
    const mwh = r.DayAheadPriceDKK ?? r.SpotPriceDKK;
    if (!t || !Number.isFinite(+mwh)) continue;
    const h = String(t).slice(0, 13);                       // "2026-12-05T17"
    const m = byHour.get(h) || { sum: 0, n: 0 };
    m.sum += +mwh; m.n++; byHour.set(h, m);
  }
  return [...byHour.entries()].sort((a, b) => a[0].localeCompare(b[0]))
    .map(([h, m]) => ({ hour: h, kwh: m.sum / m.n / 1000 }));
}

/** Kurser fra Frankfurter (ECB) → [{ code, rate, per100 }]. Basen er DKK: hvor mange kr. koster 1 (eller 100) enheder. */
export function parseFx(json) {
  const rates = json?.rates || {};
  return Object.entries(rates).map(([code, r]) => ({ code, rate: +r, dkk: r ? 1 / +r : null })).filter((x) => Number.isFinite(x.dkk));
}

/** CoinGecko simple/price → [{ id, price, change }]. */
export function parseCoins(json, ids, vs = "dkk") {
  return ids.map((id) => ({ id, price: json?.[id]?.[vs], change: json?.[id]?.[`${vs}_24h_change`] })).filter((x) => Number.isFinite(+x.price));
}

/** Danske helligdage for et år (beregnet lokalt ud fra påskedag – intet net). */
export function danishHolidays(year) {
  const a = year % 19, b = Math.floor(year / 100), c = year % 100, d = Math.floor(b / 4), e = b % 4;
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
  const easter = Date.UTC(year, month - 1, day);
  const rel = (n) => new Date(easter + n * 864e5).toISOString().slice(0, 10);
  return [
    { date: `${year}-01-01`, name: "Nytårsdag" },
    { date: rel(-3), name: "Skærtorsdag" }, { date: rel(-2), name: "Langfredag" },
    { date: rel(0), name: "Påskedag" }, { date: rel(1), name: "2. påskedag" },
    { date: rel(39), name: "Kristi himmelfartsdag" },
    { date: rel(49), name: "Pinsedag" }, { date: rel(50), name: "2. pinsedag" },
    { date: `${year}-06-05`, name: "Grundlovsdag" },
    { date: `${year}-12-24`, name: "Juleaften" }, { date: `${year}-12-25`, name: "1. juledag" }, { date: `${year}-12-26`, name: "2. juledag" },
    { date: `${year}-12-31`, name: "Nytårsaften" },
  ].sort((x, y) => x.date.localeCompare(y.date));
}

export function nextHolidays(now = new Date(), n = 5) {
  const t = dayKey(now), y = now.getFullYear();
  return [...danishHolidays(y), ...danishHolidays(y + 1)].filter((h) => h.date >= t).slice(0, n);
}

/** ISO-ugenummer. */
export function isoWeek(d = new Date()) {
  const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const day = t.getUTCDay() || 7; t.setUTCDate(t.getUTCDate() + 4 - day);
  return Math.ceil(((t - Date.UTC(t.getUTCFullYear(), 0, 1)) / 864e5 + 1) / 7);
}

/** Hele dage til en dato (0 = i dag, negativ = passeret). */
export function daysUntil(date, now = new Date()) {
  const a = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const [y, m, d] = String(date).slice(0, 10).split("-").map(Number);
  if (!y || !m || !d) return null;
  return Math.round((Date.UTC(y, m - 1, d) - a) / 864e5);
}

export const invoiceTotal = (i) => (i.linjer || []).reduce((a, l) => a + (+l.antal || 0) * (+l.pris || 0), 0) * 1.25;

/** Faktureret omsætning pr. måned (inkl. moms) de seneste n måneder. */
export function revenueByMonth(business, now = new Date(), n = 6) {
  const out = [];
  for (let k = n - 1; k >= 0; k--) {
    const d = new Date(now.getFullYear(), now.getMonth() - k, 1);
    out.push({ key: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`, label: d.toLocaleDateString("da-DK", { month: "short" }).replace(".", ""), sum: 0, paid: 0 });
  }
  for (const i of business?.invoices || []) {
    const m = out.find((o) => (i.dato || "").startsWith(o.key));
    if (!m || i.status === "kladde") continue;
    const t = invoiceTotal(i); m.sum += t; if (i.status === "betalt") m.paid += t;
  }
  return out;
}

/** Løste opgaver pr. dag de seneste n dage (bruger doneAt). */
export function tasksDoneByDay(tasks, now = new Date(), n = 14) {
  const days = [];
  for (let k = n - 1; k >= 0; k--) days.push({ key: dayKey(new Date(now.getTime() - k * 864e5)), n: 0 });
  for (const t of tasks || []) {
    if (!t.done || !t.doneAt) continue;
    const d = days.find((x) => x.key === dayKey(t.doneAt));
    if (d) d.n++;
  }
  return days;
}

/** Succesrate pr. agent ud fra Managerens kørsler. */
export function agentSuccess(runs) {
  const m = {};
  for (const r of runs || []) for (const s of r.steps || []) {
    if (!s.agent) continue;
    const x = (m[s.agent] ||= { agent: s.agent, steps: 0, done: 0, failed: 0 });
    x.steps++; if (s.status === "done") x.done++; if (s.status === "failed") x.failed++;
  }
  return Object.values(m).map((x) => ({ ...x, rate: x.steps ? x.done / x.steps : 0 })).sort((a, b) => b.steps - a.steps);
}

/** Kunder sorteret efter faktureret beløb. */
export function topCustomers(business, n = 5) {
  const name = (id) => (business?.customers || []).find((c) => c.id === id)?.navn || "Ukendt";
  const sums = {};
  for (const i of business?.invoices || []) if (i.status !== "kladde") sums[i.kunde] = (sums[i.kunde] || 0) + invoiceTotal(i);
  return Object.entries(sums).map(([id, sum]) => ({ id, name: name(id), sum })).sort((a, b) => b.sum - a.sum).slice(0, n);
}

/** Vagter de næste n dage, grupperet pr. dag. */
export function upcomingJobs(business, now = new Date(), n = 7) {
  const from = dayKey(now), to = dayKey(new Date(now.getTime() + (n - 1) * 864e5));
  const name = (id) => (business?.customers || []).find((c) => c.id === id || c.navn === id)?.navn || id || "";
  return (business?.jobs || []).filter((j) => j.dato >= from && j.dato <= to && j.status !== "faktureret")
    .sort((a, b) => a.dato.localeCompare(b.dato)).map((j) => ({ ...j, kundeNavn: name(j.kunde) }));
}

/** Gør et kort-spec fra AI'en eller brugeren gyldigt: kendt type, kun kendte felter, https-adresser. Ren funktion. */
export function cleanCfg(type, cfg = {}) {
  const spec = LIB[type];
  if (!spec) return {};
  const out = {};
  for (const f of spec.fields || []) {
    let v = cfg[f.k] ?? f.def ?? "";
    if (f.type === "number") v = Math.min(f.max ?? 1e9, Math.max(f.min ?? 0, +v || +f.def || 0));
    else if (f.type === "multi") v = (Array.isArray(v) ? v : String(v).split(",")).map((x) => String(x).trim()).filter((x) => f.options ? f.options.includes(x) : x).slice(0, 12);
    else if (f.type === "select") v = f.options.includes(String(v)) ? String(v) : f.def;
    else if (f.type === "place") v = normPlace(v) || normPlace(f.def);
    else if (f.type === "date") v = /^\d{4}-\d{2}-\d{2}$/.test(String(v).slice(0, 10)) ? String(v).slice(0, 10) : "";
    else if (f.type === "tz") v = isTz(v) ? String(v) : "";
    else if (f.type === "topics") v = [...new Set((Array.isArray(v) ? v : String(v).split(",")).map((x) => String(x).trim().slice(0, 60)).filter((x) => x.length >= 2))].slice(0, 8);
    else v = String(v).slice(0, f.long ? 1500 : 200);
    if (f.type === "url" && v && !/^https:\/\//i.test(v)) v = "";
    out[f.k] = v;
  }
  return out;
}

// ---------------- byer → koordinater (open-meteo geokodning) ----------------
const geoCache = new Map();
export async function geocode(place, f) {
  const p = normPlace(place);
  if (p && Number.isFinite(p.lat) && Number.isFinite(p.lon)) return { lat: p.lat, lon: p.lon, name: p.name };
  const city = p?.name || "København";
  const k = String(city || "København").trim().toLowerCase();
  if (geoCache.has(k)) return geoCache.get(k);
  const j = await getJson("https://geocoding-api.open-meteo.com/v1/search?" + new URLSearchParams({ name: city || "København", count: "1", language: "da" }), f);
  const r = j?.results?.[0];
  if (!r) throw new Error(`Kunne ikke finde byen “${city}”`);
  const g = { lat: r.latitude, lon: r.longitude, name: r.name };
  geoCache.set(k, g);
  return g;
}

export const WMO = { 0: "Klart", 1: "Næsten klart", 2: "Let skyet", 3: "Overskyet", 45: "Tåge", 48: "Rimtåge", 51: "Let støvregn", 53: "Støvregn", 55: "Kraftig støvregn",
  61: "Let regn", 63: "Regn", 65: "Kraftig regn", 71: "Let sne", 73: "Sne", 75: "Kraftig sne", 80: "Byger", 81: "Kraftige byger", 82: "Voldsomme byger", 95: "Torden", 96: "Torden m. hagl" };
/** Vejrikon i to farver ud fra WMO-koden (sol/måne, skyer, regn, sne, tåge, torden). Ren funktion. */
export function weatherIcon(code, day = true) {
  const c = +code, sun = (x, y, r) => `<g class="sun"><circle cx="${x}" cy="${y}" r="${r}"/>${[0, 45, 90, 135, 180, 225, 270, 315].map((a) => { const k = a * Math.PI / 180, q = (d) => `${(x + Math.cos(k) * d).toFixed(1)} ${(y + Math.sin(k) * d).toFixed(1)}`; return `<path d="M${q(r + 2.2)}L${q(r + 4)}"/>`; }).join("")}</g>`;
  const moon = (x, y, s) => `<path class="moon" transform="translate(${x} ${y}) scale(${s})" d="M6 0A8 8 0 1 0 12 9 6.5 6.5 0 0 1 6 0z"/>`;
  const cloud = `<path class="cloud" d="M9.5 24h12a5 5 0 0 0 .6-10 7 7 0 0 0-13.4-1.6A5.9 5.9 0 0 0 9.5 24z"/>`;
  const drops = (n) => `<g class="rain">${[11, 16, 21].slice(0, n).map((x) => `<path d="M${x} 26.5l-1.4 3.2"/>`).join("")}</g>`;
  let g = cloud;
  if (c === 0) g = day ? sun(16, 16, 6) : moon(9, 7, 1.1);
  else if (c === 1 || c === 2) g = (day ? sun(21.5, 10, 4) : moon(18, 3, 0.75)) + cloud;
  else if (c === 45 || c === 48) g = cloud + `<g class="fog"><path d="M8 27h16M11 30h10"/></g>`;
  else if (c >= 51 && c <= 55) g = cloud + drops(2);
  else if ((c >= 61 && c <= 67) || (c >= 80 && c <= 82)) g = cloud + drops(3);
  else if ((c >= 71 && c <= 77) || c === 85 || c === 86) g = cloud + `<g class="snow">${[11, 16, 21].map((x) => `<circle cx="${x}" cy="28.5" r="1.1"/>`).join("")}</g>`;
  else if (c >= 95) g = cloud + `<path class="bolt" d="M17 21l-3.5 5h3.5l-1.5 5"/>`;
  return `<svg class="wx" viewBox="0 0 32 32" aria-hidden="true">${g}</svg>`;
}
export const COIN_NAMES = { bitcoin: "Bitcoin", ethereum: "Ethereum", solana: "Solana", cardano: "Cardano", ripple: "XRP", dogecoin: "Dogecoin" };

// ---------------- steder, repos og tidszoner: forslag mens man skriver ----------------

/** Et sted er { name, lat?, lon? }. Tekst ("Aarhus") accepteres også. Ren funktion. */
export function normPlace(v) {
  if (!v) return null;
  if (typeof v === "string") return v.trim() ? { name: v.trim().slice(0, 80) } : null;
  const name = String(v.name || "").trim().slice(0, 80);
  const lat = +v.lat, lon = +v.lon;
  if (!name && !Number.isFinite(lat)) return null;
  return Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180
    ? { name: name || "Din placering", lat: +lat.toFixed(4), lon: +lon.toFixed(4) } : { name };
}
export const placeName = (v) => normPlace(v)?.name || "";

/** Byer der matcher det man skriver (Open-Meteo, danske navne først). */
export async function placeSearch(q, f = globalThis.fetch) {
  if (String(q).trim().length < 2) return [];
  const j = await getJson("https://geocoding-api.open-meteo.com/v1/search?" + new URLSearchParams({ name: q.trim(), count: "8", language: "da" }), f);
  return parsePlaces(j);
}
/** Open-Meteo geokodning → forslag. Danske steder sorteres først. Ren funktion. */
export function parsePlaces(j) {
  return (j?.results || []).map((r) => ({
    label: r.name, sub: [r.admin2 && r.admin2 !== r.name ? r.admin2 : r.admin1, r.country].filter(Boolean).join(", "),
    value: { name: r.name, lat: r.latitude, lon: r.longitude }, dk: r.country_code === "DK",
  })).sort((a, b) => b.dk - a.dk).map(({ dk, ...x }) => x);
}
/** Navn på et punkt i Danmark (DAWA) – til "Brug min placering". */
export async function placeFromCoords(lat, lon, f = globalThis.fetch) {
  try { const j = await getJson(`https://api.dataforsyningen.dk/postnumre/reverse?x=${lon}&y=${lat}`, f); if (j?.navn) return { name: j.navn, lat, lon }; } catch {}
  return { name: "Din placering", lat, lon };
}
/** DK1 = vest for Storebælt (Jylland og Fyn), DK2 = øst (Sjælland, øerne, Bornholm). Ren funktion. */
export const priceArea = (lon) => (Number.isFinite(+lon) && +lon < 11.0 ? "DK1" : "DK2");

export const CITY_CHIPS = [["København", 55.6761, 12.5683], ["Aarhus", 56.1567, 10.2108], ["Odense", 55.3959, 10.3883], ["Aalborg", 57.048, 9.9187], ["Esbjerg", 55.4703, 8.4519], ["Roskilde", 55.6415, 12.0803]]
  .map(([name, lat, lon]) => ({ label: name, value: { name, lat, lon } }));

const TZ = [["Europe/Copenhagen", "Danmark"], ["Europe/London", "London"], ["Europe/Paris", "Paris"], ["Europe/Berlin", "Berlin"], ["Europe/Stockholm", "Stockholm"], ["Europe/Oslo", "Oslo"],
  ["Europe/Helsinki", "Helsinki"], ["Europe/Madrid", "Madrid"], ["Europe/Rome", "Rom"], ["Europe/Athens", "Athen"], ["Europe/Istanbul", "Istanbul"], ["Europe/Warsaw", "Warszawa"],
  ["Atlantic/Reykjavik", "Reykjavik"], ["America/Nuuk", "Nuuk (Grønland)"], ["Atlantic/Faroe", "Tórshavn (Færøerne)"], ["America/New_York", "New York"], ["America/Chicago", "Chicago"],
  ["America/Denver", "Denver"], ["America/Los_Angeles", "Los Angeles"], ["America/Toronto", "Toronto"], ["America/Mexico_City", "Mexico City"], ["America/Sao_Paulo", "São Paulo"],
  ["Asia/Dubai", "Dubai"], ["Asia/Kolkata", "Indien"], ["Asia/Bangkok", "Bangkok"], ["Asia/Singapore", "Singapore"], ["Asia/Shanghai", "Kina"], ["Asia/Hong_Kong", "Hongkong"],
  ["Asia/Tokyo", "Tokyo"], ["Asia/Seoul", "Seoul"], ["Australia/Sydney", "Sydney"], ["Pacific/Auckland", "Auckland"], ["Africa/Cairo", "Kairo"], ["Africa/Johannesburg", "Johannesburg"]];
export const TZ_NAME = Object.fromEntries(TZ);
export function isTz(v) {
  if (!v) return false;
  try { new Intl.DateTimeFormat("da-DK", { timeZone: String(v) }); return true; } catch { return false; }
}
/** Tidszoner der matcher by- eller zonenavn. Ren funktion. */
export function tzSearch(q) {
  const t = String(q || "").toLowerCase().trim();
  return TZ.filter(([z, n]) => !t || n.toLowerCase().includes(t) || z.toLowerCase().includes(t)).slice(0, 8).map(([z, n]) => ({ label: n, sub: z, value: z }));
}

/** Repos for en ejer (offentlige), nyeste først. */
export async function repoSearch(q, f = globalThis.fetch, owner = "ReneGardos") {
  const [o, name = ""] = String(q || "").includes("/") ? String(q).split("/") : [owner, String(q || "")];
  const j = await getJson(`https://api.github.com/users/${encodeURIComponent(o || owner)}/repos?sort=pushed&per_page=30`, f);
  return parseRepos(j, name);
}
export function parseRepos(j, filter = "") {
  const t = filter.toLowerCase();
  return (Array.isArray(j) ? j : []).filter((r) => !t || r.name.toLowerCase().includes(t)).slice(0, 8)
    .map((r) => ({ label: r.full_name, sub: [r.description, r.language].filter(Boolean).join(" · ").slice(0, 80), value: r.full_name }));
}

/** Hurtigvalg til nedtælling: de næste helligdage og faste spring frem. Ren funktion. */
export function dateChips(now = new Date()) {
  const plus = (d) => dayKey(new Date(now.getTime() + d * 864e5));
  return [...nextHolidays(now, 3).map((h) => ({ label: h.name, value: h.date, fill: { label: h.name } })),
    { label: "Om 1 uge", value: plus(7) }, { label: "Om 1 måned", value: plus(30) }];
}

/** "Forslag til dig": kort der giver mening ud fra de data du allerede har. Ren funktion. */
export function suggestFor(st = {}, { connected = false, existing = [] } = {}) {
  const has = new Set(existing), out = [];
  const add = (type, why, cfg = {}) => { if (!has.has(type) && out.length < 6) out.push({ type, why, cfg }); };
  const b = st.business || {};
  const place = st.settings?.wlPlace;
  add("mynews", "Nyheder kun til dig – ud fra dit firma og dine interesser");
  add("weather", place ? `Vejret i ${placeName(place)}` : "Vejret der hvor du er", place ? { city: place } : {});
  if ((st.settings?.leads?.list || []).length || (b.quotes || []).length) add("venter", "Alt der mangler dit ja – samlet ét sted");
  if ((st.settings?.leads?.list || []).length) add("leadpipe", `Du har ${st.settings.leads.list.length} leads`);
  if ((b.quotes || []).length >= 2) add("tilbudkonv", `Du har ${b.quotes.length} tilbud`);
  if ((b.invoices || []).length) add("revenue", `Du har ${b.invoices.length} fakturaer`);
  if ((b.jobs || []).length) add("week", "Dine kommende vagter");
  if ((st.tasks || []).some((t) => t.done)) add("taskstrend", "Se hvor meget du får løst");
  add("elpris", "Hvornår strømmen er billigst", place?.lon != null ? { area: priceArea(place.lon) } : {});
  add("github", "Følg dit Jarvis-projekt", { repo: "ReneGardos/jarvis" });
  if (connected) add("mail", "Dine ulæste mails");
  if ((st.runs || []).length) add("agentrate", "Hvordan agenterne klarer sig");
  add("ai", "Jarvis fortæller dig, hvad der haster", { q: "Hvad bør jeg fokusere på i dag?", sources: ["opgaver", "firma"] });
  add("holidays", "De næste fridage");
  return out;
}

// ---------------- Nyheder kun til dig ----------------
export const NEWS_API = "https://jarvis-ai-steel-delta.vercel.app/api/news";

// Ord i din profil, dit firma og din hukommelse → nyhedsemner. Rækkefølgen er prioritet.
const TOPIC_RULES = [
  [/success cleaning/i, () => "\"Success Cleaning\""],
  [/rengøring|vinduespolering|ejendomsservice/i, () => "rengøringsbranchen"],
  [/erhvervsrengøring/i, () => "erhvervsrengøring"],
  [/br18|bygningsreglement/i, () => "BR18 bygningsreglement"],
  [/byggeri|bygningskonstrukt|tømrer|tilbygning|konstruktion/i, () => "byggebranchen"],
  [/boligmarked|bolig|købscase|ejendom/i, () => "boligmarkedet"],
  [/\bai\b|kunstig intelligens|ai-integr|llm/i, () => "kunstig intelligens"],
  [/next\.js|react/i, () => "Next.js React"],
  [/saas|selvstændig|egne virksomheder|iværksæt/i, () => "iværksættere Danmark"],
  [/midtjylland/i, () => "Midtjylland"],
  [/iphone|\bmac\b|apple/i, () => "Apple"],
  [/elbil/i, () => "elbiler"],
  [/elpris|strøm/i, () => "elpriser"],
];
export const TOPIC_IDEAS = ["rengøringsbranchen", "byggebranchen", "BR18 bygningsreglement", "boligmarkedet", "kunstig intelligens", "Next.js React", "Apple", "elbiler", "elpriser",
  "renter og lån", "SKAT og moms", "iværksættere Danmark", "Midtjylland", "Aarhus", "vejret Danmark", "cybersikkerhed"];

/** Dine nyhedsemner, fundet ud fra profil, firma, kunder og hukommelse + dem du selv har tilføjet. Ren funktion. */
export function profileTopics(st = {}, max = 6) {
  const set = st.settings || {};
  const own = (set.newsTopics || []).map(String);
  const muted = new Set((set.newsMuted || []).map((x) => String(x).toLowerCase()));
  const p = set.profile || {}, c = set.company || {};
  const text = [p.firma, p.om, p.navn && "", c.navn, ...(st.memories || []).slice(-40).map((m) => m.content)].filter(Boolean).join("\n");
  const found = [];
  for (const [re, f] of TOPIC_RULES) if (re.test(text)) found.push(f(text));
  if (c.navn && !/success cleaning/i.test(c.navn)) found.unshift(`"${c.navn.replace(/\s+(ApS|A\/S|IVS)$/i, "")}"`);
  return [...new Set([...own, ...found])].filter((t) => !muted.has(t.toLowerCase())).slice(0, Math.max(max, own.length));
}

/** Flere emners nyheder → én liste: dubletter fjernes, en artikel får alle de emner den matcher, nyeste først. Ren funktion. */
export function mergeNews(lists, now = Date.now()) {
  const by = new Map();
  for (const { topic, items } of lists) for (const it of items || []) {
    const key = String(it.title || "").toLowerCase().replace(/\W+/g, " ").trim().slice(0, 70);
    if (!key) continue;
    const e = by.get(key) || { ...it, topics: [] };
    if (!e.topics.includes(topic)) e.topics.push(topic);
    by.set(key, e);
  }
  const age = (d) => (d ? Math.max(0, now - Date.parse(d)) / 36e5 : 999);
  return [...by.values()].map((x) => ({ ...x, score: x.topics.length * 6 - Math.min(48, age(x.date)) / 8 }))
    .sort((a, b) => b.score - a.score || (b.date || "").localeCompare(a.date || ""));
}

/** "for 3 t. siden". Ren funktion. */
export function timeAgo(d, now = Date.now()) {
  if (!d) return "";
  const m = Math.round((now - Date.parse(d)) / 6e4);
  if (!Number.isFinite(m)) return "";
  if (m < 60) return `${Math.max(1, m)} min.`;
  if (m < 1440) return `${Math.round(m / 60)} t.`;
  return `${Math.round(m / 1440)} d.`;
}

/** Nyheder om ét emne: Jarvis' nyhedstjeneste, ellers serverens websøgning. */
async function newsFor(topic, ctx) {
  try {
    const r = await getJson(`${NEWS_API}?${new URLSearchParams({ q: topic, lang: "da", days: "7" })}`, ctx.fetch);
    if (r.items?.length) return r.items;
  } catch {}
  if (ctx.search) {
    try { const r = await ctx.search(`${topic} nyheder`); return (r.sources || []).map((s) => ({ title: s.title || s.url, url: s.url, source: (() => { try { return new URL(s.url).hostname.replace(/^www\./, ""); } catch { return ""; } })(), date: null })); } catch {}
  }
  return [];
}

function newsList(items, now, { topics = true } = {}) {
  return `<ul class="dash-list wl-news">${items.map((x) => `<li data-topics="${esc((x.topics || []).join("|"))}">
    <a href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.title)}</a>
    <small>${esc(x.source || "")}${x.date ? ` · ${esc(timeAgo(x.date, now))}` : ""}${topics && x.topics?.length ? ` · <span class="wl-tag">${esc(x.topics[0].replace(/"/g, ""))}</span>` : ""}</small></li>`).join("")}</ul>`;
}

const QUICK = { "Tal med Jarvis": ["voice", "mic"], "Spørg Jarvis": ["chat", "chat"], "Ny opgave": ["tasks", "check"], "Ny faktura": ["firma", "receipt"], "Ny kunde": ["firma", "users"],
  "Svar på besked": ["reply", "reply"], "Ny tegning": ["tegning", "ruler"], "Mail": ["mail", "mail"], "Møde": ["meeting", "calendar"], "Bolig & marked": ["bolig", "home"], "Byg en side": ["pages", "pages"], "Agenter": ["agents", "bot"] };

/** Fremdrift mod et mål + prognose ud fra hvor langt man er i perioden. Ren funktion. */
/** Dagens dato i lokal tid (toISOString er UTC, så i Danmark blev "mandag kl. 00" til søndag). */
export const localDay = (d) => { const x = new Date(d); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`; };

/** Perioden og det, der tæller med i målet: { days: [datoer], items: [{ day, n, title, sub, go }] }. Ren funktion. */
export function goalItems(st = {}, c = {}, now = new Date()) {
  const b = st.business || {}, week = c.metric === "opgaver" || c.metric === "vagter", kunde = (id) => (b.customers || []).find((x) => x.id === id)?.navn || "Kunde";
  const first = week ? new Date(now.getFullYear(), now.getMonth(), now.getDate() - (now.getDay() + 6) % 7) : new Date(now.getFullYear(), now.getMonth(), 1);
  const n = week ? 7 : new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const days = Array.from({ length: n }, (_, i) => localDay(new Date(first.getFullYear(), first.getMonth(), first.getDate() + i)));
  const made = (x) => (x.createdAt ? localDay(x.createdAt) : String(x.oprettet || "").slice(0, 10));
  const all = c.metric === "opgaver" ? (st.tasks || []).filter((t) => t.done && t.doneAt).map((t) => ({ day: localDay(t.doneAt), n: 1, title: t.title || "Opgave" }))
    : c.metric === "kunder" ? (b.customers || []).map((x) => ({ day: made(x), n: 1, title: x.navn || "Kunde" }))
    : c.metric === "vagter" ? (b.jobs || []).map((j) => ({ day: String(j.dato || ""), n: 1, title: kunde(j.kunde), sub: j.beskrivelse || "" }))
    : (b.invoices || []).filter((i) => i.status !== "kladde").map((i) => ({ day: String(i.dato || ""), n: invoiceTotal(i), title: kunde(i.kunde), sub: `Faktura ${i.nr ?? ""}` }));
  return { days, items: all.filter((x) => x.day >= days[0] && x.day <= days[n - 1]).sort((x, y) => (x.day < y.day ? 1 : x.day > y.day ? -1 : 0)) };
}

export function goalProgress(st = {}, c = {}, now = new Date()) {
  const { days, items } = goalItems(st, c, now), target = Math.max(1, +c.target || 1);
  const [label, money] = { opgaver: ["løste opgaver denne uge", false], kunder: ["nye kunder denne måned", false], vagter: ["vagter denne uge", false] }[c.metric] || ["omsætning denne måned", true];
  const value = items.reduce((a, x) => a + x.n, 0), frac = c.metric === "vagter" ? 1 : (days.indexOf(localDay(now)) + 1) / days.length;
  const forecast = frac > 0 ? value / frac : value;
  return { value, target, label, money, forecast, onTrack: forecast >= target };
}

/** Er en adresse oppe? (no-cors: vi kan se at den svarer, ikke statuskoden). */
export async function pingUrl(url, f = globalThis.fetch, timeout = 8000) {
  const t0 = Date.now(), ctl = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timer = setTimeout(() => ctl?.abort(), timeout);
  try { await f(url, { mode: "no-cors", cache: "no-store", signal: ctl?.signal }); return { url, up: true, ms: Date.now() - t0 }; }
  catch { return { url, up: false, ms: null }; }
  finally { clearTimeout(timer); }
}

const UP_KEY = "jarvis-oppetid";
const upStore = () => { try { return globalThis.localStorage || null; } catch { return null; } };
/** Målingerne for en adresse på denne enhed: [[tid, ms eller 0 når den ikke svarede], …] */
export function uptimeLog(url, store = upStore()) { try { const l = JSON.parse(store?.getItem(UP_KEY) || "{}")[url]; return Array.isArray(l) ? l : []; } catch { return []; } }
/** Mål adresserne og gem svaret (de seneste 200 pr. adresse). Er enheden selv uden net, gemmes intet. */
export async function checkSites(urls, f, { store = upStore(), now = Date.now() } = {}) {
  const rs = await Promise.all(urls.map((u) => pingUrl(u, f)));
  if (rs.some((r) => r.up) || globalThis.navigator?.onLine !== false) {
    try { const all = JSON.parse(store?.getItem(UP_KEY) || "{}"); for (const r of rs) all[r.url] = [...(all[r.url] || []), [now, r.up ? Math.max(1, r.ms) : 0]].slice(-200); store?.setItem(UP_KEY, JSON.stringify(all)); } catch { /* uden lager vises kun den seneste måling */ }
  }
  return rs;
}
export const siteUrls = (c) => { const urls = String(c.urls || "").split(/[\s,]+/).filter((u) => /^https:\/\//.test(u)).slice(0, 6); if (!urls.length) throw new Error("Skriv en https-adresse under ✎"); return urls; };

// ---------------- selve biblioteket ----------------
export const LIB = {
  // ===== Fra nettet =====
  weather: {
    title: "Vejr", cat: "net", desc: "Vejret nu og de næste dage for en by.", ttl: 30 * MIN,
    fields: [{ k: "city", label: "By", type: "place", suggest: "place", chips: "cities", geo: true, def: "København", placeholder: "Skriv en by…" }],
    async load(c, { fetch: f }) {
      const g = await geocode(c.city, f);
      const j = await getJson("https://api.open-meteo.com/v1/forecast?" + new URLSearchParams({ latitude: g.lat, longitude: g.lon, timezone: "Europe/Copenhagen",
        current: "temperature_2m,apparent_temperature,weather_code,wind_speed_10m,precipitation,is_day", daily: "weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,sunrise,sunset", forecast_days: "4" }), f);
      return { g, j };
    },
    render({ g, j }) {
      const cur = j.current || {}, d = j.daily || {};
      return `<div class="wx-now">${weatherIcon(cur.weather_code, cur.is_day !== 0)}<div class="wl-big"><b>${kr(cur.temperature_2m)}°</b><span>${esc(WMO[cur.weather_code] || "")} · føles som ${kr(cur.apparent_temperature)}°</span></div></div>
        <div class="wx-days">${(d.time || []).slice(1, 4).map((t, i) => `<div><span>${esc(new Date(t).toLocaleDateString("da-DK", { weekday: "short" }).replace(".", ""))}</span>${weatherIcon(d.weather_code[i + 1])}<b>${kr(d.temperature_2m_max[i + 1])}°</b><small>${kr(d.temperature_2m_min[i + 1])}°</small></div>`).join("")}</div>
        ${note(`${g.name} · vind ${kr(cur.wind_speed_10m / 3.6)} m/s · sol ned ${(d.sunset?.[0] || "").slice(11)}`)}`;
    },
  },
  air: {
    title: "Luftkvalitet og pollen", cat: "net", desc: "Europæisk luftkvalitetsindeks, partikler og pollen.", ttl: HOUR,
    fields: [{ k: "city", label: "By", type: "place", suggest: "place", chips: "cities", geo: true, def: "København", placeholder: "Skriv en by…" }],
    async load(c, { fetch: f }) {
      const g = await geocode(c.city, f);
      const j = await getJson("https://air-quality-api.open-meteo.com/v1/air-quality?" + new URLSearchParams({ latitude: g.lat, longitude: g.lon,
        current: "european_aqi,pm2_5,pm10,birch_pollen,grass_pollen,alder_pollen", timezone: "Europe/Copenhagen" }), f);
      return { g, cur: j.current || {} };
    },
    render({ g, cur }) {
      const aqi = cur.european_aqi, lvl = aqi == null ? "–" : aqi <= 20 ? "God" : aqi <= 40 ? "Rimelig" : aqi <= 60 ? "Moderat" : aqi <= 80 ? "Dårlig" : "Meget dårlig";
      const pol = [["Birk", cur.birch_pollen], ["Græs", cur.grass_pollen], ["El", cur.alder_pollen]].filter(([, v]) => v != null);
      return readouts([["Luftkvalitet", `${kr(aqi)} <small>${lvl}</small>`], ["PM2,5", `${kr(cur.pm2_5, 1)} µg`], ["PM10", `${kr(cur.pm10, 1)} µg`],
        ...pol.map(([n, v]) => [`${n}pollen`, kr(v)])]) + note(g.name);
    },
  },
  elpris: {
    title: "Elpris", cat: "net", desc: "Spotprisen på strøm time for time – og hvornår den er billigst.", ttl: 30 * MIN,
    fields: [{ k: "area", label: "Område", type: "select", options: ["DK1", "DK2"], labels: { DK1: "Vest for Storebælt (Jylland og Fyn)", DK2: "Øst for Storebælt (Sjælland og øerne)" }, def: "DK2", geoArea: true }],
    async load(c, { fetch: f, now }) {
      const start = dayKey(now), end = dayKey(new Date(now.getTime() + 2 * 864e5));
      const q = (ds) => `https://api.energidataservice.dk/dataset/${ds}?` + new URLSearchParams({ start, end, filter: JSON.stringify({ PriceArea: [c.area] }), sort: "TimeDK asc", limit: "400" });
      let hours = [];
      try { hours = parseElpris(await getJson(q("DayAheadPrices"), f)); } catch {}
      if (!hours.length) hours = parseElpris(await getJson(q("Elspotprices").replace("TimeDK", "HourDK"), f));
      if (!hours.length) throw new Error("Ingen elpriser for i dag endnu");
      return { hours, nowH: `${dayKey(now)}T${String(now.getHours()).padStart(2, "0")}` };
    },
    render({ hours, nowH }, c) {
      const cur = hours.find((h) => h.hour === nowH) || hours[0];
      const ahead = hours.filter((h) => h.hour >= nowH);
      const shown = ahead.slice(0, 24);
      const cheap = shown.slice().sort((a, b) => a.kwh - b.kwh)[0];
      return `<div class="wl-big"><b>${kr(cur.kwh, 2)}</b><span>kr. pr. kWh nu</span></div>
        ${bars(shown.map((h) => h.kwh), shown.map((h, i) => (i % 4 ? "" : h.hour.slice(11) )), { fmt: (v) => kr(v, 2) + " kr.", cls: (i) => (shown[i] === cur ? "now" : shown[i] === cheap ? "best" : "") })}
        ${cheap ? note(`Billigst: kl. ${cheap.hour.slice(11)}${cheap.hour.slice(0, 10) !== nowH.slice(0, 10) ? " i morgen" : ""} (${kr(cheap.kwh, 2)} kr.) · spotpris uden afgifter`) : ""}`;
    },
  },
  fx: {
    title: "Valutakurser", cat: "net", desc: "Hvad euro, dollar m.fl. koster i danske kroner (ECB).", ttl: 6 * HOUR,
    fields: [{ k: "symbols", label: "Valutaer", type: "multi", def: ["EUR", "USD", "SEK", "NOK", "GBP"], options: ["EUR", "USD", "SEK", "NOK", "GBP", "CHF", "PLN", "JPY", "CNY"] }],
    async load(c, { fetch: f }) {
      const qs = "base=DKK&symbols=" + c.symbols.join(",");
      let j;
      try { j = await getJson("https://api.frankfurter.dev/v1/latest?" + qs, f); } catch { j = await getJson("https://api.frankfurter.app/latest?" + qs.replace("base=", "from=").replace("symbols=", "to="), f); }
      return { rates: parseFx(j), date: j.date };
    },
    render({ rates, date }) {
      return list(rates.map((r) => row(`<b>${esc(r.code)}</b>`, `${kr(r.dkk * (["JPY"].includes(r.code) ? 100 : 1), 3)} kr.${r.code === "JPY" ? " pr. 100" : ""}`))) + note(`Kurs fra ${date ? new Date(date).toLocaleDateString("da-DK", { day: "numeric", month: "long" }) : "i dag"} · Den Europæiske Centralbank`);
    },
  },
  crypto: {
    title: "Krypto", cat: "net", desc: "Priser i kr. og ændring det sidste døgn.", ttl: 10 * MIN,
    fields: [{ k: "coins", label: "Mønter", type: "multi", def: ["bitcoin", "ethereum"], options: Object.keys(COIN_NAMES) }],
    async load(c, { fetch: f }) {
      try {
        const m = await getJson("https://api.coingecko.com/api/v3/coins/markets?" + new URLSearchParams({ vs_currency: "dkk", ids: c.coins.join(","), sparkline: "true" }), f);
        const by = new Map(m.map((x) => [x.id, x]));
        const out = c.coins.map((id) => by.get(id)).filter((x) => Number.isFinite(+x?.current_price)).map((x) => { const s = x.sparkline_in_7d?.price || [], st = Math.ceil(s.length / 40) || 1; return { id: x.id, price: x.current_price, change: x.price_change_percentage_24h, spark: s.filter((_, i) => i % st === 0) }; });
        if (out.length) return out;
      } catch { /* prøver det enkle opslag */ }
      const j = await getJson("https://api.coingecko.com/api/v3/simple/price?" + new URLSearchParams({ ids: c.coins.join(","), vs_currencies: "dkk", include_24hr_change: "true" }), f);
      return parseCoins(j, c.coins);
    },
    render(coins) {
      return `<ul class="wl-quotes">${coins.map((x) => { const up = x.change >= 0; return `<li><b>${esc(COIN_NAMES[x.id] || x.id)}</b><i class="${up ? "wl-up" : "wl-down"}">${x.spark?.length ? spark(x.spark, { h: 28 }) : ""}</i><span><b>${price(x.price)}</b><small class="${Math.abs(x.change) < 0.05 ? "" : up ? "wl-up" : "wl-down"}">${pct(x.change)}</small></span></li>`; }).join("")}</ul>`;
    },
  },
  hn: {
    title: "Tech-nyheder", cat: "net", desc: "Tophistorierne på Hacker News lige nu.", ttl: 20 * MIN,
    fields: [{ k: "count", label: "Antal", type: "number", def: 6, min: 3, max: 12 }],
    async load(c, { fetch: f }) {
      const ids = (await getJson("https://hacker-news.firebaseio.com/v0/topstories.json", f)).slice(0, c.count);
      return Promise.all(ids.map((id) => getJson(`https://hacker-news.firebaseio.com/v0/item/${id}.json`, f)));
    },
    render(items) {
      return `<ul class="dash-list">${items.filter(Boolean).map((i) => `<li><a href="${esc(i.url || `https://news.ycombinator.com/item?id=${i.id}`)}" target="_blank" rel="noopener">${esc(i.title)}</a><time>${kr(i.score)} ↑</time></li>`).join("")}</ul>`;
    },
  },
  wiki: {
    title: "Dagens viden", cat: "net", desc: "En tilfældig artikel fra dansk Wikipedia – ny hver dag.", ttl: 24 * HOUR,
    fields: [],
    async load(_c, { fetch: f }) { return getJson("https://da.wikipedia.org/api/rest_v1/page/random/summary", f); },
    render(a) {
      return `<div class="content"><b>${esc(a.title)}</b><p>${esc((a.extract || "").slice(0, 420))}${(a.extract || "").length > 420 ? "…" : ""}</p></div>
        ${a.content_urls?.mobile?.page ? `<a class="linkbtn" href="${esc(a.content_urls.mobile.page)}" target="_blank" rel="noopener">Læs på Wikipedia</a>` : ""}`;
    },
  },
  mynews: {
    title: "Mine nyheder", cat: "net", desc: "Nyheder kun til dig – Jarvis finder selv emnerne ud fra dit firma, dine interesser og det du har fortalt den.", ttl: 20 * MIN,
    fields: [{ k: "topics", label: "Emner (tom = Jarvis vælger selv)", type: "topics", def: [] },
      { k: "count", label: "Antal nyheder", type: "number", def: 8, min: 3, max: 20 }],
    async load(c, ctx) {
      const auto = !c.topics?.length;
      const topics = (auto ? profileTopics(ctx.state) : c.topics).slice(0, 8);
      if (!topics.length) throw new Error("Jarvis kender ikke dine interesser endnu – vælg emner under ✎");
      const lists = await Promise.all(topics.map(async (topic) => ({ topic, items: await newsFor(topic, ctx) })));
      const items = mergeNews(lists, ctx.now.getTime()).slice(0, c.count || 8);
      if (!items.length) throw new Error("Kunne ikke hente nyheder lige nu");
      return { topics, auto, items, at: ctx.now.getTime() };
    },
    render({ topics, auto, items, at }) {
      return `<div class="wl-chips wl-news-topics" role="group" aria-label="Filtrér efter emne"><button type="button" class="chip on" data-news-filter="">Alle</button>${topics.filter((t) => items.some((x) => x.topics?.includes(t))).map((t) =>
        `<button type="button" class="chip" data-news-filter="${esc(t)}">${esc(t.replace(/"/g, ""))} <small>${items.filter((x) => x.topics?.includes(t)).length}</small></button>`).join("")}</div>
        ${newsList(items, at)}
        <div class="wl-news-foot"><button type="button" class="linkbtn" data-news-sum>✨ Opsummér for mig</button>
        <span class="muted">${auto ? "Emner valgt ud fra din profil" : "Dine emner"} · ✎ for at ændre</span></div>
        <div class="wl-news-sum content" hidden></div>`;
    },
  },
  websearch: {
    title: "Nyt om et emne", cat: "net", desc: "De seneste nyheder om lige præcis det emne, du vælger.", ttl: 30 * MIN,
    fields: [{ k: "q", label: "Emne", def: "rengøringsbranchen Danmark nyheder", placeholder: "Hvad vil du holde øje med?",
      chips: ["rengøringsbranchen Danmark", "byggeri og BR18", "boligmarkedet", "AI-nyheder", "elbiler", "iPhone og Apple"] }],
    async load(c, ctx) {
      const items = await newsFor(c.q, ctx);
      if (items.length) return { news: mergeNews([{ topic: c.q, items }], ctx.now.getTime()).slice(0, 8), at: ctx.now.getTime() };
      if (!ctx.search) throw new Error("Ingen nyheder fundet om “" + c.q + "” lige nu");
      return ctx.search(c.q);
    },
    render(r) {
      if (r.news) return newsList(r.news, r.at, { topics: false }) + `<div class="wl-news-foot"><button type="button" class="linkbtn" data-news-sum>✨ Opsummér for mig</button></div><div class="wl-news-sum content" hidden></div>`;
      const src = (r.sources || []).slice(0, 5);
      return `${r.answer ? `<div class="content">${esc(r.answer.slice(0, 700))}</div>` : ""}
        ${src.length ? `<ul class="dash-list">${src.map((s) => `<li><a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.title || s.url)}</a></li>`).join("")}</ul>` : note("Ingen resultater")}`;
    },
  },

  // ===== Dine projekter =====
  github: {
    title: "GitHub-projekt", cat: "proj", desc: "Seneste commits, byggestatus og åbne issues/PR'er for et repo.", ttl: 10 * MIN,
    fields: [{ k: "repo", label: "Repo", def: "ReneGardos/jarvis", suggest: "repo", chips: "repos", placeholder: "Søg i dine repos eller skriv ejer/navn" },
      { k: "show", label: "Vis", type: "select", options: ["overblik", "commits", "issues"], def: "overblik" }],
    async load(c, { fetch: f }) {
      if (!/^[\w.-]+\/[\w.-]+$/.test(c.repo)) throw new Error("Skriv repoet som ejer/navn");
      const base = `https://api.github.com/repos/${c.repo}`;
      const [info, commits, runs, issues] = await Promise.all([
        getJson(base, f), getJson(base + "/commits?per_page=5", f),
        getJson(base + "/actions/runs?per_page=5", f).catch(() => ({ workflow_runs: [] })),
        c.show !== "commits" ? getJson(base + "/issues?state=open&per_page=6", f).catch(() => []) : [],
      ]);
      return { info, commits, runs: runs.workflow_runs || [], issues };
    },
    render({ info, commits, runs, issues }, c) {
      const last = runs[0];
      const ci = last ? (last.status !== "completed" ? ["Bygger…", "acc"] : last.conclusion === "success" ? ["Grøn", "ok"] : [last.conclusion || "fejl", "bad"]) : null;
      const head = readouts([["Byg", ci ? `<span class="badge ${ci[1]}">${esc(ci[0])}</span>` : "–"], ["Åbne issues/PR", kr(info.open_issues_count)], ["Stjerner", kr(info.stargazers_count)],
        ["Sidst opdateret", esc(new Date(info.pushed_at).toLocaleString("da-DK", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }))]]);
      const cm = list(commits.slice(0, 5).map((x) => row(esc(x.commit.message.split("\n")[0]), esc(new Date(x.commit.author.date).toLocaleDateString("da-DK", { day: "numeric", month: "short" })))));
      const is = issues.length ? list(issues.map((i) => row(`${i.pull_request ? "PR" : "Issue"} #${i.number} ${esc(i.title)}`))) : note("Ingen åbne issues");
      const link = `<a class="linkbtn" href="${esc(info.html_url)}" target="_blank" rel="noopener">Åbn ${esc(c.repo)}</a>`;
      return (c.show === "commits" ? cm : c.show === "issues" ? is : head + cm) + link;
    },
  },
  devices: {
    title: "Mine enheder", cat: "proj", desc: "Er din Mac online, og hvad laver den (kræver serveren).", ttl: 2 * MIN,
    fields: [],
    async load(_c, ctx) { if (!ctx.server) throw new Error("Log ind under Konto for at se dine enheder"); return ctx.server.devices(); },
    render(ds) {
      if (!ds.length) return note("Ingen enheder parret endnu – par din Mac under Computer.");
      return list(ds.map((d) => row(esc(d.name || d.kind || "Enhed"), `<span class="badge ${d.online ? "ok" : ""}">${d.online ? "Online" : "Offline"}</span>`)));
    },
  },
  mail: {
    title: "Ulæst mail", cat: "proj", desc: "De nyeste ulæste mails i din indbakke (kræver serveren).", ttl: 5 * MIN,
    fields: [{ k: "q", label: "Kun mails med (valgfri)", def: "", placeholder: "Fx et navn eller emne", chips: ["faktura", "tilbud", "kunde", "ordre"] }],
    async load(c, ctx) { if (!ctx.server) throw new Error("Log ind under Konto for at se din mail"); return ctx.server.mail(c.q); },
    render(r) {
      const m = (r.messages || r.items || r || []).slice?.(0, 6) || [];
      return m.length ? list(m.map((x) => row(`<b>${esc(x.from_name || x.from || "")}</b> ${esc(x.subject || "")}`, esc((x.date || "").slice(5, 10))))) + `<button class="linkbtn" data-go="mail">Åbn mail</button>` : note("Ingen ulæste mails.");
    },
  },
  code: {
    title: "Kodeprojekter", cat: "proj", desc: "Dine projekter i kodeværkstedet og tegninger i CAD.", ttl: 0, local: true,
    fields: [],
    load(_c, { state }) { return { code: state.projects || [], cad: state.cadProjects || [] }; },
    render({ code, cad }) {
      const all = [...code.map((p) => ({ n: p.name || p.title || "Projekt", t: "Kode", ts: p.updatedAt || p.createdAt, files: Object.keys(p.files || {}).length })),
        ...cad.map((p) => ({ n: p.name || p.title || "Tegning", t: "CAD", ts: p.updatedAt || p.createdAt }))].sort((a, b) => (b.ts || 0) - (a.ts || 0)).slice(0, 6);
      return all.length ? list(all.map((p) => row(`${esc(p.n)} <small class="muted">${p.t}${p.files ? ` · ${p.files} filer` : ""}</small>`, p.ts ? esc(new Date(p.ts).toLocaleDateString("da-DK", { day: "numeric", month: "short" })) : ""))) : note("Ingen projekter endnu.");
    },
  },

  // ===== Analyser (appens egne data) =====
  revenue: {
    title: "Omsætning", cat: "ana", desc: "Faktureret pr. måned og hvor meget der er betalt.", ttl: 0, local: true,
    fields: [{ k: "months", label: "Måneder", type: "number", def: 6, min: 3, max: 12 }],
    load(c, { state, now }) { return revenueByMonth(state.business, now, c.months); },
    render(m) {
      const total = m.reduce((a, x) => a + x.sum, 0), paid = m.reduce((a, x) => a + x.paid, 0);
      if (!total) return note("Ingen fakturaer i perioden endnu.");
      const last = m[m.length - 1], prev = m[m.length - 2];
      return `<div class="wl-big"><b>${kr(last.sum)} kr.</b><span>denne måned${prev?.sum ? ` · ${pct((last.sum - prev.sum) / prev.sum * 100)} mod sidste` : ""}</span></div>
        ${bars(m.map((x) => x.sum), m.map((x) => x.label), { fmt: (v) => kr(v) + " kr." })}
        ${note(`I alt ${kr(total)} kr. inkl. moms · ${kr(paid)} kr. betalt`)}`;
    },
  },
  topcustomers: {
    title: "Største kunder", cat: "ana", desc: "Kunderne du har faktureret mest.", ttl: 0, local: true, fields: [],
    load(_c, { state }) { return topCustomers(state.business); },
    render(t) { return t.length ? list(t.map((c) => row(esc(c.name), `${kr(c.sum)} kr.`))) : note("Ingen fakturaer endnu."); },
  },
  week: {
    title: "Ugens vagter", cat: "ana", desc: "Planlagte opgaver i Firma de næste 7 dage.", ttl: 0, local: true, fields: [],
    load(_c, { state, now }) { return upcomingJobs(state.business, now); },
    render(js) {
      return js.length ? list(js.map((j) => row(`${esc(j.kundeNavn)} <small class="muted">${esc(j.beskrivelse || "")}</small>`, esc(new Date(j.dato).toLocaleDateString("da-DK", { weekday: "short", day: "numeric" }))))) + `<button class="linkbtn" data-go="firma">Åbn Firma</button>`
        : note("Ingen vagter de næste 7 dage.");
    },
  },
  taskstrend: {
    title: "Løste opgaver", cat: "ana", desc: "Hvor mange opgaver du har løst pr. dag de sidste 14 dage.", ttl: 0, local: true, fields: [],
    load(_c, { state, now }) { return tasksDoneByDay(state.tasks, now); },
    render(days) {
      const total = days.reduce((a, d) => a + d.n, 0);
      return `<div class="wl-big"><b>${total}</b><span>løst de sidste 14 dage</span></div>${bars(days.map((d) => d.n), days.map((d, i) => (i % 3 ? "" : d.key.slice(8))), { fmt: (v) => `${v} løst` })}`;
    },
  },
  agentrate: {
    title: "Agenternes træfsikkerhed", cat: "ana", desc: "Andel af trin hver agent har løst uden fejl.", ttl: 0, local: true, fields: [],
    load(_c, { state }) { return agentSuccess(state.runs); },
    render(a) {
      return a.length ? `<div class="wl-meters">${a.slice(0, 8).map((x) => `<div class="wl-meter"><span>${esc(x.agent)}</span><i style="--v:${Math.round(x.rate * 100)}%"></i><b>${Math.round(x.rate * 100)} %</b></div>`).join("")}</div>`
        : note("Manageren har ikke kørt nogen opgaver endnu.");
    },
  },
  ai: {
    title: "Jarvis-analyse", cat: "ana", desc: "Stil et fast spørgsmål – Jarvis svarer ud fra de data du vælger og opdaterer selv svaret.", ttl: 6 * HOUR,
    fields: [{ k: "q", label: "Spørgsmål", long: true, def: "Hvad bør jeg fokusere på i dag?",
      chips: ["Hvad bør jeg fokusere på i dag?", "Hvilke kunder skylder penge, og hvad skal jeg gøre?", "Hvordan går ugen i forhold til sidste uge?", "Hvad er der sket i mit GitHub-projekt?", "Hvad er nyt i min branche?"] },
      { k: "sources", label: "Brug data fra", type: "multi", def: ["opgaver", "firma"], options: ["opgaver", "firma", "agenter", "hukommelse", "github", "nettet"] },
      { k: "repo", label: "GitHub-repo (hvis valgt)", def: "" },
      { k: "hours", label: "Opdatér hver (timer)", type: "number", def: 6, min: 1, max: 168 }],
    ttlOf: (c) => (+c.hours || 6) * HOUR,
    async load(c, ctx) { return ctx.analyze(c); },
    render(r) { return `<div class="content">${r.html || esc(r.text || "")}</div>${r.at ? note(`Opdateret ${new Date(r.at).toLocaleString("da-DK", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}`) : ""}`; },
  },

  // ===== Salg og marked (leads, tilbud, trader – alt fra enhedens egne data, intet hentes) =====
  venter: {
    title: "Venter på dig", cat: "salg", desc: "Alt der mangler dit ja: udkast, opfølgninger, tilbud, fakturaer og kursalarmer.", ttl: 0, local: true,
    fields: [{ k: "max", label: "Antal linjer", type: "number", def: 5, min: 3, max: 10 }],
    load(c, { state, now }) { const s = snapshot(state); return { items: waitingItems(s, now), w: weekStats(s, now), max: +c.max || 5 }; },
    render({ items, w, max }) {
      const IK = { alarm: "pulse", tilbud: "pages", faktura: "receipt", lead: "mail" };
      return `<div class="wl-big"><b>${items.length}</b><span>${items.length ? "venter på dit ja" : "Intet venter på dig"} · ${w.mails_sendt} mails og ${w.tilbud_sendt} tilbud sendt på 7 dage</span></div>
        ${items.length ? list(items.slice(0, max).map((i) => row(`${icon(IK[i.type] || "bell", "ic wl-rowic")}${esc(i.titel)}`, "", i.vigtig === 3 ? "warn" : ""))) : ""}
        ${items.length > max ? note(`+ ${items.length - max} flere`) : ""}${askBtn("Hvad venter på mig", "Åbn i chatten")}`;
    },
  },
  leadpipe: {
    title: "Leads", cat: "salg", desc: "Din kundejagt: nye, udkast, sendt, svar og møder – og hvem du skal følge op på.", ttl: 0, local: true, fields: [],
    load(_c, { state, now }) { const l = state.settings?.leads?.list || []; return { st: leadStats(l), fu: followUps(l, dayKey(now)), top: [...l].filter((x) => x.status === "ny" || x.status === "udkast").sort((a, b) => (b.score || 0) - (a.score || 0)).slice(0, 3) }; },
    render({ st, fu, top }) {
      if (!st.i_alt) return note("Ingen leads endnu.") + askBtn("Find kunder: ", "Find kunder");
      return readouts([["Leads", st.i_alt], ["Udkast klar", st.udkast], ["Sendt", st.sendt_i_alt], ["Har svaret", st.svar_pct == null ? "–" : st.svar_pct + " %"], ["Møder", st.moede]])
        + (fu.length ? list(fu.slice(0, 3).map((l) => row(`Følg op: ${esc(l.navn)}`, esc(l.sendt || ""), "warn"))) : "")
        + (top.length ? list(top.map((l) => row(esc(l.navn), `${l.score ?? "–"}/10`))) : "") + askBtn("Vis mine leads", "Åbn i chatten");
    },
  },
  tilbudkonv: {
    title: "Tilbud → ordre", cat: "salg", desc: "Hvor mange af dine tilbud bliver til ordrer – og hvilke skal der følges op på.", ttl: 0, local: true, fields: [],
    load(_c, { state, now }) { const s = snapshot(state); return { q: quoteStats({ quotes: s.quotes }, now), navn: Object.fromEntries(s.customers.map((c) => [c.id, c.navn])) }; },
    render({ q, navn }) {
      if (!q.i_alt) return note("Ingen tilbud endnu.") + `<button class="btn sub sm" data-go="firma" type="button">Lav et tilbud</button>`;
      return `<div class="wl-big"><b>${q.konvertering == null ? "–" : q.konvertering + " %"}</b><span>${q.konvertering == null ? "Ingen tilbud er afgjort endnu" : "af de afgjorte tilbud blev til ordrer"}</span></div>`
        + readouts([[`Vundet (${q.accepteret})`, `${kr(q.vundet_vaerdi)} kr.`], [`Ude (${q.ude})`, `${kr(q.ude_vaerdi)} kr.`], ["Afvist", q.afvist], ["Kladder", q.kladder]])
        + (q.foelg_op.length ? list(q.foelg_op.slice(0, 3).map((x) => row(`Følg op: tilbud ${esc(String(x.nr))} · ${esc(navn[x.kunde] || "kunden")}`, `${x.dage} dage`, "warn"))) : "")
        + `<button class="btn sub sm" data-go="firma" type="button">Åbn Firma</button>`;
    },
  },
  papirkonto: {
    title: "Papirkonto", cat: "salg", desc: "Din øvekonto med legepenge: værdi, afkast og åbne positioner. Ingen rigtige ordrer.", ttl: 0, local: true, fields: [],
    load(_c, { state }) { const t = state.settings?.trader || {}; return { v: paperValue(t.paper || newPaper(), t.last || {}), at: t.lastAt || "" }; },
    render({ v, at }) {
      return `<div class="wl-big"><b>${kr(v.total)}</b><span>${pct(v.afkast_pct) || "0 %"} · kontant ${kr(v.kontant)}${v.lukkede ? ` · ${v.vundne}/${v.lukkede} handler vundet` : ""}</span></div>`
        + (v.rows.length ? list(v.rows.slice(0, 5).map((r) => row(`${esc(r.navn)} · ${r.antal} stk.`, pct(r.pct) || "0 %", r.gevinst < 0 ? "warn" : ""))) : note("Ingen åbne positioner."))
        + note(`Legepenge. ${at ? `Kurser fra ${new Date(at).toLocaleString("da-DK", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}` : "Kurserne opdateres, når du åbner kontoen i chatten"}. Ikke rådgivning.`) + askBtn("Vis min papirkonto", "Opdatér kurser");
    },
  },
  kursalarmer: {
    title: "Kursalarmer", cat: "salg", desc: "Dine alarmer og overvågningslisten. Tjekkes, når du beder om et scan.", ttl: 0, local: true, fields: [],
    load(_c, { state }) { const t = state.settings?.trader || {}; return { alerts: t.alerts || [], watch: t.watch || [], last: t.last || {} }; },
    render({ alerts, watch, last }) {
      const rows = alerts.slice(-6).reverse().map((a) => row(`${esc(a.navn)} ${esc(a.retning)} ${kr(a.graense, 2)}`, a.ramt ? `ramt ${esc(a.ramt)}` : last[a.key] ? `nu ${kr(last[a.key], 2)}` : "venter", a.ramt ? "warn" : ""));
      return (rows.length ? list(rows) : note("Ingen alarmer. Sig fx “alarm når novo er over 800”."))
        + (watch.length ? note(`Overvåger: ${watch.slice(0, 8).join(", ")}`) : "") + askBtn("Scan mine aktier for udbrud", "Scan nu");
    },
  },

  // ===== Værktøjer =====
  clock: {
    title: "Ur", cat: "tool", desc: "Klokken, datoen og ugenummer – også i en anden by.", ttl: 0, local: true, live: true,
    fields: [{ k: "tz", label: "By eller tidszone (tom = her)", type: "tz", suggest: "tz", def: "", placeholder: "Fx New York, Tokyo…", chips: "tzs" }],
    load(c, { now }) { return { now, tz: c.tz }; },
    render({ now, tz }) {
      const city = TZ_NAME[tz] || (tz ? tz.split("/").pop().replace(/_/g, " ") : "");
      let t, dt;
      try { t = now.toLocaleTimeString("da-DK", { hour: "2-digit", minute: "2-digit", ...(tz ? { timeZone: tz } : {}) }); dt = now.toLocaleDateString("da-DK", { weekday: "long", day: "numeric", month: "long", ...(tz ? { timeZone: tz } : {}) }); }
      catch { return note("Ukendt tidszone"); }
      return `<div class="wl-big wl-clock"><b>${esc(t)}</b><span>${esc(dt)} · uge ${isoWeek(now)}${city ? ` · ${esc(city)}` : ""}</span></div>`;
    },
  },
  countdown: {
    title: "Nedtælling", cat: "tool", desc: "Dage til en vigtig dato (deadline, ferie, møde).", ttl: 0, local: true,
    fields: [{ k: "label", label: "Hvad", def: "Ferie", chips: ["Ferie", "Deadline", "Fødselsdag", "Møde", "Aflevering"] }, { k: "date", label: "Dato", type: "date", def: "", chips: "dates" }],
    load(c, { now }) { return { n: daysUntil(c.date, now), c }; },
    render({ n, c }) {
      if (n == null) return note("Vælg en dato under Tilpas → ✎.");
      return `<div class="wl-big"><b>${Math.abs(n)}</b><span>${n === 0 ? "I dag!" : n > 0 ? `dage til ${esc(c.label)}` : `dage siden ${esc(c.label)}`} · ${esc(new Date(c.date).toLocaleDateString("da-DK", { day: "numeric", month: "long", year: "numeric" }))}</span></div>`;
    },
  },
  holidays: {
    title: "Helligdage", cat: "tool", desc: "De næste danske helligdage.", ttl: 0, local: true, fields: [],
    load(_c, { now }) { return nextHolidays(now).map((h) => ({ ...h, n: daysUntil(h.date, now) })); },
    render(hs) { return list(hs.map((h) => row(esc(h.name), `${esc(new Date(h.date).toLocaleDateString("da-DK", { day: "numeric", month: "short" }))} · ${h.n === 0 ? "i dag" : `om ${h.n} d.`}`))); },
  },
  scratch: {
    title: "Hurtig note", cat: "tool", desc: "Et felt du kan skrive direkte i – gemmes med det samme.", ttl: 0, local: true, fields: [],
    load(_c, { widget }) { return widget; },
    render(w) { return `<textarea class="wl-scratch" data-scratch="${esc(w.id)}" rows="5" placeholder="Skriv noget…">${esc(w.cfg?.text || "")}</textarea>`; },
  },
  focus: {
    title: "Fokus-timer", cat: "tool", desc: "Arbejd koncentreret i et fast antal minutter.", ttl: 0, local: true,
    fields: [{ k: "min", label: "Minutter", type: "number", def: 25, min: 5, max: 120 }],
    load(c, { widget }) { return { c, id: widget.id }; },
    render({ c, id }) { return `<div class="wl-big wl-clock"><b data-focus-out="${esc(id)}">${String(c.min).padStart(2, "0")}:00</b><span>fokus</span></div><button class="btn sub sm" data-focus="${esc(id)}" data-min="${c.min}" type="button">Start</button>`; },
  },

  goal: {
    title: "Mål", cat: "ana", desc: "Et mål med fremdrift og prognose – fx 60.000 kr. i omsætning denne måned.", ttl: 0, local: true,
    fields: [{ k: "metric", label: "Hvad måles", type: "select", options: ["omsaetning", "opgaver", "kunder", "vagter"],
        labels: { omsaetning: "Omsætning denne måned (kr.)", opgaver: "Løste opgaver denne uge", kunder: "Nye kunder denne måned", vagter: "Vagter denne uge" }, def: "omsaetning" },
      { k: "target", label: "Mål", type: "number", def: 50000, min: 1, max: 1e9 }],
    load(c, { state, now }) { return goalProgress(state, c, now); },
    render(g) {
      const pctv = Math.min(100, Math.round((g.value / g.target) * 100) || 0), R = 34, C = 2 * Math.PI * R;
      const fmtv = (v) => (g.money ? `${kr(v)} kr.` : kr(v));
      return `<div class="goal"><svg class="goal-ring" viewBox="0 0 84 84" role="img" aria-label="${pctv} % af målet"><circle class="track" cx="42" cy="42" r="${R}"/>
        <circle class="bar ${g.onTrack ? "ok" : "warn"}" cx="42" cy="42" r="${R}" stroke-dasharray="${(C * pctv / 100).toFixed(1)} ${C.toFixed(1)}"/><text x="42" y="47" text-anchor="middle">${pctv}%</text></svg>
        <div class="goal-txt"><b>${esc(fmtv(g.value))}</b><span>af ${esc(fmtv(g.target))} · ${esc(g.label)}</span>
        <span class="${g.onTrack ? "wl-up" : "wl-down"}">${g.value >= g.target ? "Målet er nået 🎉" : `Prognose: ${esc(fmtv(Math.round(g.forecast)))} ${g.onTrack ? "– på sporet" : "– bagud"}`}</span></div></div>`;
    },
  },
  actions: {
    title: "Hurtige handlinger", cat: "tool", desc: "Dine mest brugte handlinger som store knapper.", ttl: 0, local: true,
    fields: [{ k: "items", label: "Knapper", type: "multi", options: Object.keys(QUICK), def: ["Tal med Jarvis", "Ny opgave", "Ny faktura", "Svar på besked", "Ny tegning", "Mail"] }],
    load(c) { return c.items; },
    render(items) { return `<div class="qa-grid">${items.filter((k) => QUICK[k]).map((k) => `<button type="button" class="qa" data-go="${QUICK[k][0]}">${icon(QUICK[k][1], "ic qa-ic")}${esc(k)}</button>`).join("")}</div>`; },
  },
  pages: {
    title: "Mine sider", cat: "proj", desc: "Siderne du har bygget med Jarvis – ét tryk åbner dem.", ttl: 0, local: true, fields: [],
    load(_c, { state }) { return (state.settings?.customPages || []).slice().reverse().slice(0, 6); },
    render(ps) { return ps.length ? list(ps.map((p) => row(`<button type="button" class="linkrow" data-go="pages">${esc(p.title)}</button>`, p.createdAt ? esc(new Date(p.createdAt).toLocaleDateString("da-DK", { day: "numeric", month: "short" })) : ""))) : note("Ingen sider endnu – bed Jarvis lave en side i chatten."); },
  },
  uptime: {
    title: "Hjemmeside-status", cat: "proj", desc: "Er din hjemmeside oppe, og hvor hurtigt svarer den?", ttl: 5 * MIN,
    fields: [{ k: "urls", label: "Adresser (én pr. linje)", long: true, def: "https://successcleaning.dk" }],
    load: async (c, { fetch: f }) => checkSites(siteUrls(c), f),
    render(rs) {
      return list(rs.map((r) => row(`<span class="st-dot ${r.up ? "ok" : "bad"}"></span>${esc(r.url.replace(/^https:\/\//, ""))}`, r.up ? `${r.ms} ms` : "Svarer ikke"))) + note("Tjekkes hvert 5. minut, mens forsiden er åben");
    },
  },

  // ===== Byg selv =====
  source: {
    title: "Data fra en adresse", cat: "custom", desc: "Hent JSON fra et åbent API og vis et tal, en liste eller en graf.", ttl: 30 * MIN,
    presets: [
      { label: "Danske helligdage (Nager)", cfg: { url: "https://date.nager.at/api/v3/NextPublicHolidays/DK", path: "", show: "liste", label: "localName", value: "date" } },
      { label: "Rumstationens position", cfg: { url: "https://api.wheretheiss.at/v1/satellites/25544", path: "", show: "liste", label: "key", value: "value" } },
      { label: "Bitcoin i USD (Coinbase)", cfg: { url: "https://api.coinbase.com/v2/prices/BTC-USD/spot", path: "data.amount", show: "tal", label: "BTC i USD", unit: "$" } },
    ],
    fields: [{ k: "url", label: "Adresse (https, JSON)", type: "url", def: "" },
      { k: "path", label: "Sti til data (fx data.items)", def: "" },
      { k: "show", label: "Vis som", type: "select", options: ["tal", "liste", "graf"], def: "liste" },
      { k: "label", label: "Felt med tekst (liste/graf)", def: "" },
      { k: "value", label: "Felt med tal/værdi", def: "" },
      { k: "unit", label: "Enhed (valgfri)", def: "" },
      { k: "mins", label: "Opdatér hver (minutter)", type: "number", def: 30, min: 1, max: 1440 }],
    ttlOf: (c) => (+c.mins || 30) * MIN,
    async load(c, { fetch: f }) {
      if (!c.url) throw new Error("Kortet mangler en adresse");
      return getJson(c.url, f);
    },
    render(json, c) { return renderSource(json, c); },
  },
};

/** Viser vilkårlig JSON efter opsætningen. Ren funktion. */
export function renderSource(json, c) {
  const data = pick(json, c.path);
  const unit = c.unit ? " " + esc(c.unit) : "";
  if (c.show === "tal" || (data != null && typeof data !== "object")) {
    const v = typeof data === "object" ? pick(data, c.value) : data;
    return `<div class="wl-big"><b>${esc(typeof v === "number" ? kr(v, Number.isInteger(v) ? 0 : 2) : String(v ?? "–"))}${unit}</b><span>${esc(c.label || "")}</span></div>`;
  }
  const arr = Array.isArray(data) ? data : data && typeof data === "object" ? Object.entries(data).map(([k, v]) => ({ key: k, value: v })) : [];
  if (!arr.length) return note("Ingen data på den sti.");
  const lab = (x, i) => String(pick(x, c.label || "key") ?? pick(x, "name") ?? pick(x, "title") ?? i + 1);
  const val = (x) => pick(x, c.value || "value");
  if (c.show === "graf") {
    const items = arr.slice(0, 24).filter((x) => Number.isFinite(+val(x)));
    return items.length ? bars(items.map((x) => +val(x)), items.map((x, i) => lab(x, i).slice(0, 6))) : note("Feltet med tal blev ikke fundet.");
  }
  return list(arr.slice(0, 10).map((x, i) => {
    const v = val(x);
    return row(esc(lab(x, i)), v != null && typeof v !== "object" ? esc(typeof v === "number" ? kr(v, Number.isInteger(v) ? 0 : 2) : String(v)) + unit : "");
  }));
}

/** Til AI-prompten: kort beskrivelse af alle typer og deres felter. */
export function libHelp() {
  return Object.entries(LIB).map(([k, s]) => `${k} (${s.title}${(s.fields || []).length ? ": " + s.fields.map((f) => f.k + (f.options ? "=" + f.options.join("|") : "")).join(", ") : ""})`).join(" · ");
}

export const WIDGET_SPEC_HELP = `Korttyper ("type") og felter: ${libHelp()} · Simple: note(text), checklist(items), links(items "Navn|side-eller-https"), tasks(filter), stat(value,label).
Regler: Brug den mest specifikke type. "source" kun til åbne JSON-API'er der tillader browser-adgang (https). Brug "ai" (sources: opgaver|firma|agenter|hukommelse|github|nettet) når kortet skal analysere, sammenligne eller vurdere noget, eller når ingen anden type passer. Brug "websearch" til nyheder om et emne og "github" til repos.`;

// ---------------- Forstå hvad brugeren skriver ("vejret i Aarhus", "dage til jul") ----------------
const has = (t, ...ws) => ws.some((w) => t.includes(w));
const after = (raw, words) => {
  for (const w of words) {
    const m = raw.match(new RegExp(`\\b${w}\\s+(?:i|for|på|om|til|ved)?\\s*([^,.?!]+)`, "i"));
    if (m && m[1].trim()) return m[1].trim();
  }
  return "";
};
const cap = (s) => s.replace(/(^|[\s-])(\p{L})/gu, (m, a, b) => a + b.toUpperCase());
const FX_WORDS = { euro: "EUR", eur: "EUR", dollar: "USD", usd: "USD", kroner: "SEK", svenske: "SEK", sek: "SEK", norske: "NOK", nok: "NOK", pund: "GBP", gbp: "GBP", franc: "CHF", zloty: "PLN", yen: "JPY", yuan: "CNY" };
const COIN_WORDS = { bitcoin: "bitcoin", btc: "bitcoin", ethereum: "ethereum", eth: "ethereum", solana: "solana", cardano: "cardano", xrp: "ripple", ripple: "ripple", doge: "dogecoin", dogecoin: "dogecoin" };
const DAY_WORDS = { jul: "Juleaften", juleaften: "Juleaften", nytår: "Nytårsaften", nytårsaften: "Nytårsaften", påske: "Påskedag", pinse: "Pinsedag", grundlovsdag: "Grundlovsdag", "kristi himmelfart": "Kristi himmelfartsdag" };

/** Tekst → de bedste kort-bud [{ type, title, cfg, why }], bedste først. Ren funktion (ingen net). */
export function parseIntent(text, now = new Date()) {
  const raw = String(text || "").trim(), t = raw.toLowerCase();
  if (raw.length < 2) return [];
  const out = [], seen = new Set();
  const add = (type, cfg = {}, title, why) => { if (seen.has(type) || !LIB[type]) return; seen.add(type); out.push({ type, cfg, title: title || LIB[type].title, why: why || LIB[type].desc }); };

  if (/\bmål(et)?\b|\btarget\b/.test(t)) { const n = +(raw.match(/(\d[\d.]*)/)?.[1] || "").replace(/\./g, ""); add("goal", { metric: has(t, "opgave") ? "opgaver" : has(t, "kunde") ? "kunder" : has(t, "vagt") ? "vagter" : "omsaetning", ...(n ? { target: n } : {}) }, n ? `Mål · ${n.toLocaleString("da-DK")}${has(t, "opgave", "kunde", "vagt") ? "" : " kr."}` : "Mål", "Fremdrift og prognose mod dit mål"); }
  if (has(t, "vejr", "regn", "temperatur", "grader", "blæs", "sne", "solopgang", "solnedgang")) {
    const c = after(raw, ["vejret", "vejr", "regn", "temperaturen", "temperatur", "grader"]);
    add("weather", c ? { city: cap(c) } : {}, c ? `Vejr · ${cap(c)}` : "Vejr", c ? `Vejret i ${cap(c)}` : "Vejret der hvor du er");
  }
  if (has(t, "pollen", "luftkvalitet", "luften", "forurening", "partikler", "høfeber")) {
    const c = after(raw, ["pollen", "luftkvalitet", "luften", "forurening"]);
    add("air", c ? { city: cap(c) } : {}, c ? `Luft og pollen · ${cap(c)}` : undefined);
  }
  if (has(t, "elpris", "strøm", "el-pris", "elprisen", "kwh", "billig strøm", "vaske", "opvask")) {
    const area = has(t, "dk1", "jylland", "fyn", "vest") ? "DK1" : has(t, "dk2", "sjælland", "københavn", "øst", "bornholm") ? "DK2" : undefined;
    add("elpris", area ? { area } : {}, undefined, "Hvornår strømmen er billigst");
  }
  const fx = [...new Set(Object.entries(FX_WORDS).filter(([w]) => new RegExp(`\\b${w}\\b`).test(t)).map(([, c]) => c))];
  if (fx.length || has(t, "valuta", "kurs", "veksel")) add("fx", fx.length ? { symbols: fx } : {}, fx.length ? `Kurs · ${fx.join(", ")}` : undefined, fx.length ? `${fx.join(", ")} i danske kroner` : undefined);
  const coins = [...new Set(Object.entries(COIN_WORDS).filter(([w]) => new RegExp(`\\b${w}\\b`).test(t)).map(([, c]) => c))];
  if (coins.length || has(t, "krypto", "crypto", "coin")) add("crypto", coins.length ? { coins } : {}, coins.length ? coins.map((c) => COIN_NAMES[c]).join(" og ") : undefined);
  const repo = raw.match(/\b([\w.-]+\/[\w.-]+)\b/)?.[1];
  if (repo || has(t, "github", "repo", "commit", "pull request", "issues", "byggestatus", "deploy")) {
    const show = has(t, "issue", "pull request", " pr") ? "issues" : has(t, "commit") ? "commits" : "overblik";
    add("github", { ...(repo && !/^https?:/.test(repo) ? { repo } : {}), show }, repo ? `GitHub · ${repo.split("/")[1]}` : undefined);
  }
  if (has(t, "klokken", "ur ", "tidszone", "hvad er klokken", "tid i") || /^ur\b/.test(t)) {
    const c = after(raw, ["klokken", "tiden", "tid", "ur"]);
    const z = c ? tzSearch(c)[0] : null;
    add("clock", z ? { tz: z.value } : {}, z ? `Klokken i ${z.label}` : "Ur");
  }
  const dayKeyW = Object.keys(DAY_WORDS).find((w) => t.includes(w));
  const iso = raw.match(/\b(\d{4}-\d{2}-\d{2})\b/)?.[1];
  if (has(t, "nedtælling", "dage til", "hvor længe til", "tæl ned", "deadline") || (iso && has(t, "til"))) {
    const name = dayKeyW ? DAY_WORDS[dayKeyW] : cap(after(raw, ["dage til", "nedtælling til", "tæl ned til", "længe til"]) || "Deadline");
    const h = dayKeyW ? [...danishHolidays(now.getFullYear()), ...danishHolidays(now.getFullYear() + 1)].find((x) => x.name === name && x.date >= dayKey(now)) : null;
    add("countdown", { label: name, date: iso || h?.date || "" }, `Nedtælling · ${name}`);
  }
  if (has(t, "helligdag", "fridag", "fri dag")) add("holidays");
  const topic = after(raw, ["nyheder om", "nyt om", "nyheder fra", "hold øje med", "seneste om", "følg"]);
  if (topic) {
    const many = topic.split(/\s*(?:,| og )\s*/).filter((x) => x.length > 1);
    if (many.length > 1) add("mynews", { topics: many }, `Nyheder · ${many.slice(0, 3).join(", ")}`, "Nyheder om dine emner, samlet ét sted");
    else add("websearch", { q: topic }, `Nyt om ${topic}`, "De seneste nyheder om emnet");
  } else if (has(t, "nyheder", "news", "nyt ")) {
    if (has(t, "tech", "teknologi", "hacker")) add("hn");
    else add("mynews", {}, "Mine nyheder", "Nyheder kun til dig, ud fra dit firma og dine interesser");
  }
  if (has(t, "tech-nyheder", "hacker news", "teknologi")) add("hn");
  if (has(t, "omsætning", "salg", "indtjening", "faktureret", "penge ind")) add("revenue");
  if (has(t, "største kunder", "bedste kunder", "top kunder", "topkunder")) add("topcustomers");
  if (has(t, "venter på mig", "venter på dig", "godkend", "mangler mit ja")) add("venter");
  if (has(t, "leads", "kundeemner", "kundejagt")) add("leadpipe");
  if (has(t, "konvertering", "tilbud til ordre", "tilbud → ordre", "vundne tilbud")) add("tilbudkonv");
  if (has(t, "papirkonto", "papirhandel", "øvekonto")) add("papirkonto");
  if (has(t, "kursalarm", "overvågningsliste", "watchlist")) add("kursalarmer");
  if (has(t, "vagt", "ugens opgaver", "ugeplan", "kalender", "denne uge")) add("week");
  if (has(t, "løste opgaver", "produktivitet", "hvor meget jeg når")) add("taskstrend");
  if (has(t, "agent")) add("agentrate");
  if (has(t, "mail", "indbakke", "e-mail")) add("mail", {}, undefined);
  if (has(t, "mac", "computer", "enhed")) add("devices");
  if (has(t, "kodeprojekt", "projekter", "tegninger", "cad")) add("code");
  if (has(t, "wikipedia", "viden", "lær noget", "fun fact")) add("wiki");
  if (has(t, "fokus", "pomodoro", "timer")) add("focus");
  if (false) { const n = +(raw.match(/(\d[\d.]*)/)?.[1] || "").replace(/\./g, ""); add("goal", { metric: has(t, "opgave") ? "opgaver" : has(t, "kunde") ? "kunder" : has(t, "vagt") ? "vagter" : "omsaetning", ...(n ? { target: n } : {}) }); }
  if (has(t, "genvej", "hurtige handlinger", "knapper")) add("actions");
  if (has(t, "mine sider", "sider jeg har")) add("pages");
  if (has(t, "oppe", "nede", "uptime", "hjemmeside-status", "status på min hjemmeside", "status på hjemmeside")) { const u = raw.match(/https:\/\/\S+/)?.[0]; add("uptime", u ? { urls: u } : {}); }
  if (has(t, "note", "notat", "kladde", "huskeseddel")) add("scratch", {}, "Hurtig note");
  if (/^https:\/\//i.test(raw)) add("source", { url: raw });
  // Spørgsmål eller analyser → Jarvis-analyse, der svarer på præcis det.
  if (/\?$/.test(raw) || has(t, "analys", "hvad bør", "hvordan går", "hvilke", "sammenlign", "vurder", "skylder", "hvad haster", "overblik")) {
    const sources = ["opgaver", "firma", ...(has(t, "github", "repo", "kode") ? ["github"] : []), ...(has(t, "nyt", "marked", "branche", "nettet", "nyheder") ? ["nettet"] : []), ...(has(t, "agent") ? ["agenter"] : [])];
    add("ai", { q: raw.replace(/^(lav|vis|giv mig)( et kort( med| der viser)?)?\s*/i, ""), sources, ...(repo ? { repo } : {}) }, raw.length <= 40 ? raw.charAt(0).toUpperCase() + raw.slice(1).replace(/\?$/, "") : "Jarvis-analyse", "Jarvis svarer ud fra dine data og opdaterer selv");
  }
  return out.slice(0, 4);
}

/** Et lille, menneskeligt resumé af et korts data – til forslag ("3° og let regn i Odense"). Ren funktion. */
export function teaser(type, data) {
  try {
    if (type === "weather") return `${kr(data.j.current.temperature_2m)}° og ${(WMO[data.j.current.weather_code] || "").toLowerCase()} i ${data.g.name}`;
    if (type === "air") return `Luftkvalitet ${kr(data.cur.european_aqi)} i ${data.g.name}`;
    if (type === "elpris") { const c = data.hours.find((h) => h.hour === data.nowH) || data.hours[0]; return `${kr(c.kwh, 2)} kr./kWh lige nu`; }
    if (type === "github") { const r = data.runs[0]; return `${r ? (r.conclusion === "success" ? "Bygger grønt" : r.status !== "completed" ? "Bygger nu" : "Byg fejlede") : "Ingen byg"} · ${data.info.open_issues_count} åbne`; }
    if (type === "fx") return data.rates.slice(0, 2).map((r) => `${r.code} ${kr(r.dkk, 2)} kr.`).join(" · ");
    if (type === "crypto") return data.slice(0, 1).map((c) => `${COIN_NAMES[c.id]} ${kr(c.price)} kr.`).join("");
    if (type === "mynews" || type === "websearch") return (data.items || data.news || [])[0]?.title?.slice(0, 70) || "";
    if (type === "holidays") return `${data[0].name} om ${data[0].n} dage`;
    if (type === "revenue") return `${kr(data[data.length - 1].sum)} kr. denne måned`;
  } catch {}
  return "";
}

// ---------------- Kort fra chatten: "læg vejret på forsiden", "lav et kort med mine fakturaer", "fjern elpris fra forsiden" ----------------
const PLACE_RE = /\s*\b(?:på|til|ind på|op på|i|fra|af)\s+(?:min(?:e)?\s+|mit\s+)?(?:forside(?:n)?|dashboard(?:et)?|overblik(?:ket)?|start(?:siden)?|hjem(?:mesiden)?|hjemskærm(?:en)?)\b\s*/i;
const ADD_RE = /^(?:jarvis,?\s+)?(?:(?:kan|vil|gider|må) du(?: ikke)?\s+(?:lige\s+)?)?(?:(?:læg(?:ge)?|lav(?:e)?|tilføj(?:e)?|sæt(?:te)?|opret(?:te)?|byg(?:ge)?|put(?:te)?|vis(?:e)?|indsæt(?:te)?)(?:\s+mig)?|jeg vil (?:gerne |godt )?have|jeg ønsker|giv mig)\b\s*/i;
const CARD_RE = /^(?:(?:et|en|nyt|ny|lille|nogle|flere)\s+)?(?:kort|widget(?:s)?|felt|boks|panel|graf|oversigt)\s*(?:(?:med|til|om|over|der viser|som viser|for|af)\s+)?/i;
const DEL_RE = /^(?:kan du\s+)?(?:fjern|slet|tag|skjul)\b\s*(?:kortet\s+|widget(?:en)?\s+)?(.+?)\s*(?:\b(?:fra|af|på)\s+(?:min\s+)?(?:forside(?:n)?|dashboard(?:et)?|overblik(?:ket)?))?\s*[.!]?$/i;

/** Er beskeden en bestilling af (eller fjernelse af) et kort? → { action: "add"|"remove", subject } eller null. Ren funktion. */
export function widgetAsk(text) {
  const raw = String(text || "").trim().replace(/[?!.]+$/, "");
  if (!raw || raw.length > 200) return null;
  const onDash = PLACE_RE.test(raw);
  const del = raw.match(DEL_RE);
  if (del && (onDash || /\bkort(et)?\b|widget/i.test(raw))) return { action: "remove", subject: del[1].replace(PLACE_RE, " ").replace(/^(kortet|widgeten|kort)\s+/i, "").trim() };
  const verb = ADD_RE.test(raw);
  const afterVerb = raw.replace(ADD_RE, "");
  const card = CARD_RE.test(afterVerb) && /\b(kort|widget|felt|boks|panel)\b/i.test(afterVerb.slice(0, 24));
  if (!(verb && (onDash || card)) && !(/^(?:et|en|nyt)?\s*(?:kort|widget)\s+(?:med|til|om|der viser)\b/i.test(raw))) return null;
  const subject = afterVerb.replace(CARD_RE, "").replace(PLACE_RE, " ").replace(/\s{2,}/g, " ").trim();
  return subject.length >= 2 ? { action: "add", subject } : null;
}

/** De faste kort på forsiden og de ord, der peger på dem. */
export const BUILTIN_WORDS = [
  ["inbox", /\b(indbakke|mails?|e-?mails?)\b(?!.*\b(om|fra)\b)/i], ["money", /\b(omsætning|salg|indtjening)\b/i], ["invoices", /\b(faktura|fakturaer|ubetalt\w*)\b/i],
  ["today", /\b(opgaver|to-?do|i dag)\b/i], ["agents", /\bagent(er|erne)?\b/i], ["runs", /\bkørsler\b/i], ["business", /\bfirma(et)?\b/i], ["chats", /\bsamtaler\b/i], ["server", /\bserver-?opgaver\b/i],
];
/** Hvilket fast kort peger teksten på (kun hvis intet biblioteks-kort passer bedre)? Ren funktion. */
export function builtinFor(subject) {
  const t = String(subject || "");
  if (/nyhed|vejr|elpris|strøm|github|repo|valuta|krypto|pollen|nedtælling|klokken|ur\b|helligdag/i.test(t)) return null;
  return BUILTIN_WORDS.find(([, re]) => re.test(t))?.[0] || null;
}

/** Kortbiblioteket som grupper til menuen "Tilføj kort". Søger i titel, beskrivelse og kategori.
 *  items: [{k,t,d,c}] · onTypes: typer der allerede ligger på forsiden. Ren funktion. */
export function catalogGroups(items, { cat = "all", q = "", onTypes = [] } = {}) {
  const fold = (s) => String(s || "").toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "");
  const words = fold(q).split(/\s+/).filter(Boolean);
  const hit = (x) => words.every((w) => fold(`${x.t} ${x.d} ${CATS[x.c] || ""} ${x.k}`).includes(w));
  const list = items.filter((x) => (cat === "all" || x.c === cat) && hit(x)).map((x) => ({ ...x, on: onTypes.includes(x.k) }));
  if (words.length || cat !== "all") return [{ c: cat, title: words.length ? `${list.length} ${list.length === 1 ? "kort" : "kort"} fundet` : CATS[cat], items: list }].filter((g) => g.items.length);
  return Object.keys(CATS).map((c) => ({ c, title: CATS[c], items: list.filter((x) => x.c === c) })).filter((g) => g.items.length);
}
/** Antal kort pr. kategori (til fanerne). Ren funktion. */
export const catCounts = (items) => items.reduce((a, x) => ((a[x.c] = (a[x.c] || 0) + 1), (a.all = (a.all || 0) + 1), a), {});
