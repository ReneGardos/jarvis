// De store kortsider: hvad man ser, når man trykker på et kort. Hver type har sin egen side med rigtige grafer
// (time for time, valgbar periode, omregner …). Typer uden egen side viser kortets almindelige indhold i stort format.
// load(cfg, ctx) → data · render(data, cfg) → html · wire(el, data, cfg, ctx) → knapper og grafer
import { esc } from "./md.js";
import { snapshot, waitingItems, weekStats } from "./waiting.js";
import { followUps, stats as leadStats } from "./leads.js";
import { newPaper, paperValue } from "./trader.js";
import { quoteStats } from "./firms.js";
import { checkSites, COIN_NAMES, danishHolidays, daysUntil, geocode, getJson, goalItems, goalProgress, invoiceTotal, isoWeek, LIB, localDay, num, parseFx, pctText, price, revenueByMonth, siteUrls, TZ_NAME, uptimeLog, weatherIcon, WMO } from "./widget-lib.js";

const tile = (label, value, sub = "") => `<div class="wd-tile"><span>${esc(label)}</span><b>${value}</b>${sub ? `<small>${esc(sub)}</small>` : ""}</div>`;
const tiles = (xs) => `<div class="wd-tiles">${xs.filter(Boolean).join("")}</div>`;
const sec = (title, body, extra = "") => `<section class="wd-sec"><header><h2>${esc(title)}</h2>${extra}</header>${body}</section>`;
const seg = (name, opts, cur) => `<div class="wd-seg" role="group" aria-label="${esc(name)}">${opts.map(([v, l]) => `<button type="button" data-seg="${esc(v)}" aria-pressed="${v === cur}" class="${v === cur ? "on" : ""}">${esc(l)}</button>`).join("")}</div>`;
const chartBox = (id, label) => `<div class="wd-chart" id="${id}" role="img" aria-label="${esc(label)}"></div>`;
const hh = (iso) => String(iso).slice(11, 13);
const dayName = (iso, i) => (i === 0 ? "I dag" : new Date(String(iso).slice(0, 10) + "T12:00").toLocaleDateString("da-DK", { weekday: "long" }).replace(/^./, (c) => c.toUpperCase()));

// ---------------- grafer ----------------

/** Pæne aksetrin (højst n+1) mellem lo og hi. Ren funktion. */
export function ticks(lo, hi, n = 3) {
  if (!(hi > lo)) { hi = lo + 1; }
  const raw = (hi - lo) / n, p = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 2.5, 5, 10].map((m) => m * p).find((s) => s >= raw);
  const out = []; for (let v = Math.ceil(lo / step) * step; v <= hi + step * 1e-6; v += step) out.push(+v.toFixed(10));
  return out;
}

/** Linjegraf med flade, akse, start/slut-etiketter og værdi under fingeren. pts: [{ x: tekst, y: tal }]. */
export function drawLine(el, pts, { fmt = (v) => num(v), h = 200, up = null, span = 0, pace = 0, labels = null } = {}) {
  const p = pts.filter((q) => Number.isFinite(q.y));
  if (p.length < 2) { el.innerHTML = `<p class="wd-empty">Ikke nok data til en graf endnu.</p>`; return; }
  const W = Math.max(260, el.clientWidth || 320), N = Math.max(span, p.length), lo0 = Math.min(...p.map((q) => q.y), ...(pace ? [0] : [])), hi0 = Math.max(...p.map((q) => q.y), pace), pad = (hi0 - lo0) * 0.12 || Math.abs(hi0) * 0.02 || 1;
  const lo = pace ? 0 : lo0 - pad, hi = hi0 + pad, tk = ticks(lo, hi, 3), R = 10 + Math.max(...tk.map((t) => fmt(t).length)) * 7, T = 10, B = 24;
  const x = (i) => (i / (N - 1)) * (W - R), y = (v) => T + (1 - (v - lo) / (hi - lo)) * (h - T - B);
  const line = p.map((q, i) => `${x(i).toFixed(1)},${y(q.y).toFixed(1)}`).join(" ");
  const n = Math.max(2, Math.min(N, Math.floor((W - R) / 78), 8)), at = [...new Set(Array.from({ length: n }, (_, k) => Math.round((k / (n - 1)) * (N - 1))))], end = x(p.length - 1).toFixed(1);
  el.className = `wd-chart ${up == null ? "" : up ? "is-up" : "is-down"}`;
  el.innerHTML = `<svg width="${W}" height="${h}" viewBox="0 0 ${W} ${h}" aria-hidden="true">
    ${tk.map((t) => `<line class="g" x1="0" x2="${W - R}" y1="${y(t).toFixed(1)}" y2="${y(t).toFixed(1)}"/><text x="${W}" y="${(y(t) + 4).toFixed(1)}" text-anchor="end">${esc(fmt(t))}</text>`).join("")}
    <polygon class="a" points="0,${h - B} ${line} ${end},${h - B}"/>${pace ? `<line class="p" x1="0" x2="${W - R}" y1="${y(pace / N).toFixed(1)}" y2="${y(pace).toFixed(1)}"/>` : ""}<polyline class="l" points="${line}"/>
    ${at.map((i, k) => `<text x="${x(i).toFixed(1)}" y="${h - 5}" text-anchor="${k === 0 ? "start" : k === at.length - 1 ? "end" : "middle"}">${esc(labels ? labels[i] : p[i].x)}</text>`).join("")}
    <g class="c" visibility="hidden"><line y1="${T}" y2="${h - B}"/><circle r="5"/></g></svg><output class="wd-tip" hidden></output>`;
  const g = el.querySelector(".c"), tip = el.querySelector(".wd-tip");
  const move = (e) => {
    const r = el.getBoundingClientRect(), i = Math.max(0, Math.min(p.length - 1, Math.round(((e.clientX - r.left) / (W - R)) * (N - 1))));
    g.setAttribute("visibility", "visible"); g.querySelector("line").setAttribute("x1", x(i)); g.querySelector("line").setAttribute("x2", x(i));
    g.querySelector("circle").setAttribute("cx", x(i)); g.querySelector("circle").setAttribute("cy", y(p[i].y));
    tip.hidden = false; tip.innerHTML = `<b>${esc(fmt(p[i].y))}</b> ${esc(p[i].full || p[i].x)}`;
    tip.style.left = Math.max(0, Math.min(W - tip.offsetWidth, x(i) - tip.offsetWidth / 2)) + "px";
  };
  const off = () => { g.setAttribute("visibility", "hidden"); tip.hidden = true; };
  el.onpointermove = move; el.onpointerdown = move; el.onpointerleave = off; el.onpointercancel = off;
}

/** Søjler hvor én kan være fremhævet (nu) og nogle markeret (billigst). items: [{ x, y, full, on, good, past }] */
export function drawBars(el, items, { fmt = (v) => num(v), h = 200 } = {}) {
  if (!items.length) { el.innerHTML = `<p class="wd-empty">Ingen data endnu.</p>`; return; }
  const W = Math.max(260, el.clientWidth || 320), lo = Math.min(0, ...items.map((q) => q.y)), hi = Math.max(...items.map((q) => q.y), lo + 0.01) * 1.05;
  const tk = ticks(lo, hi, 3), R = 10 + Math.max(...tk.map((t) => fmt(t).length)) * 7, T = 10, B = 24, bw = (W - R) / items.length;
  const y = (v) => T + (1 - (v - lo) / (hi - lo)) * (h - T - B), every = Math.ceil(items.length / Math.max(2, Math.min(W < 420 ? 6 : 12, Math.floor((W - R) / (Math.max(...items.map((q) => String(q.x).length)) * 7 + 22)))));
  el.innerHTML = `<svg width="${W}" height="${h}" viewBox="0 0 ${W} ${h}" aria-hidden="true">
    ${tk.map((t) => `<line class="g" x1="0" x2="${W - R}" y1="${y(t).toFixed(1)}" y2="${y(t).toFixed(1)}"/><text x="${W}" y="${(y(t) + 4).toFixed(1)}" text-anchor="end">${esc(fmt(t))}</text>`).join("")}
    ${items.map((q, i) => { const t = y(Math.max(0, q.y)), b = y(Math.min(0, q.y)), r = Math.min(4, bw / 3), w = Math.max(2, bw - 2), X = i * bw + 1, H = Math.max(2, b - t);
      return `<path class="b ${q.on ? "on" : ""} ${q.good ? "good" : ""} ${q.past ? "past" : ""}" data-i="${i}" d="M${X.toFixed(1)},${(t + H).toFixed(1)}v${(-(H - Math.min(r, H))).toFixed(1)}q0,${-Math.min(r, H).toFixed(1)} ${r.toFixed(1)},${-Math.min(r, H).toFixed(1)}h${(w - 2 * r).toFixed(1)}q${r.toFixed(1)},0 ${r.toFixed(1)},${Math.min(r, H).toFixed(1)}v${(H - Math.min(r, H)).toFixed(1)}z"/>`; }).join("")}
    ${items.map((q, i) => (i % every ? "" : `<text x="${(i * bw + bw / 2).toFixed(1)}" y="${h - 5}" text-anchor="${i ? "middle" : "start"}">${esc(q.x)}</text>`)).join("")}</svg><output class="wd-tip" hidden></output>`;
  const tip = el.querySelector(".wd-tip");
  const move = (e) => {
    const r = el.getBoundingClientRect(), i = Math.max(0, Math.min(items.length - 1, Math.floor((e.clientX - r.left) / bw)));
    el.querySelectorAll(".b").forEach((n) => n.classList.toggle("hov", +n.dataset.i === i));
    tip.hidden = false; tip.innerHTML = `<b>${esc(fmt(items[i].y))}</b> ${esc(items[i].full || items[i].x)}`;
    tip.style.left = Math.max(0, Math.min(W - tip.offsetWidth, i * bw + bw / 2 - tip.offsetWidth / 2)) + "px";
  };
  const off = () => { el.querySelectorAll(".hov").forEach((n) => n.classList.remove("hov")); tip.hidden = true; };
  el.onpointermove = move; el.onpointerdown = move; el.onpointerleave = off; el.onpointercancel = off;
}

/** Lille formlinje til en række. */
const mini = (v, up) => { const a = (v || []).filter(Number.isFinite); if (a.length < 2) return `<i class="wd-mini"></i>`;
  const lo = Math.min(...a), s = Math.max(...a) - lo || 1; return `<svg class="wd-mini ${up ? "is-up" : "is-down"}" viewBox="0 0 80 28" preserveAspectRatio="none" aria-hidden="true"><polyline points="${a.map((x, i) => `${(i / (a.length - 1) * 80).toFixed(1)},${(25 - (x - lo) / s * 22).toFixed(1)}`).join(" ")}"/></svg>`; };
const chg = (v) => `<em class="wd-chg ${!Number.isFinite(+v) || Math.abs(v) < 0.05 ? "" : v > 0 ? "is-up" : "is-down"}">${pctText(v)}</em>`;

// ---------------- beregninger (rene, testes) ----------------

/** Én sætning om nedbøren de næste 12 timer. hours: [{ t, prob, mm }] */
export function rainLine(hours) {
  const h = hours.slice(0, 12), wet = (x) => x.mm >= 0.1 && (x.prob == null || x.prob >= 40);
  if (!h.length) return "";
  if (wet(h[0])) { const stop = h.find((x) => !wet(x)); return stop ? `Nedbør nu – tørt fra kl. ${hh(stop.t)}` : "Nedbør de næste 12 timer"; }
  const start = h.find(wet);
  return start ? `Tørt nu – nedbør fra kl. ${hh(start.t)}` : "Tørvejr de næste 12 timer";
}

/** Det billigste sammenhængende tidsrum på n timer. hours: [{ hour, kwh }] → { from, to, avg, start } */
export function cheapestWindow(hours, n = 3) {
  let best = null;
  for (let i = 0; i + n <= hours.length; i++) { const avg = hours.slice(i, i + n).reduce((a, x) => a + x.kwh, 0) / n; if (!best || avg < best.avg - 1e-9) best = { start: i, avg }; }
  if (!best) return null;
  const end = (+hours[best.start + n - 1].hour.slice(11, 13) + 1) % 24;
  return { ...best, from: hours[best.start].hour.slice(11, 13), to: String(end).padStart(2, "0") };
}

/** Hverdage (man-fre, uden danske helligdage) fra i morgen til og med datoen. */
export function workdaysUntil(date, now = new Date()) {
  const n = daysUntil(date, now); if (!(n > 0)) return 0;
  const off = new Set([now.getFullYear(), now.getFullYear() + 1, now.getFullYear() + 2].flatMap((y) => danishHolidays(y).map((h) => h.date)));
  let c = 0;
  for (let i = 1; i <= Math.min(n, 1100); i++) { const d = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate() + i)), wd = d.getUTCDay(); if (wd && wd !== 6 && !off.has(d.toISOString().slice(0, 10))) c++; }
  return c;
}

export const AQI = [[20, "God"], [40, "Rimelig"], [60, "Moderat"], [80, "Dårlig"], [100, "Meget dårlig"], [Infinity, "Ekstremt dårlig"]];
export const aqiName = (v) => (Number.isFinite(+v) && v != null ? AQI.find(([m]) => v <= m)[1] : "Ukendt");

// ---------------- små byggeklodser til arbejdskortene ----------------
const dm = (d) => new Date(String(d).slice(0, 10) + "T12:00").toLocaleDateString("da-DK", { day: "numeric", month: "short" });
const pæn = (t) => String(t || "").replace(/\b\d{4}-\d\d-\d\d\b/g, dm);
const klok = (t) => new Date(t).toLocaleTimeString("da-DK", { hour: "2-digit", minute: "2-digit" });
const tidspunkt = (t) => `${new Date(t).toLocaleDateString("da-DK", { day: "numeric", month: "short" })} kl. ${klok(t)}`;
const empty = (t) => `<p class="wd-empty">${esc(t)}</p>`;
const more = (n, max) => (n > max ? `<p class="wd-foot">+ ${num(n - max)} flere</p>` : "");
const goBtn = (page, label) => `<button type="button" class="wd-link" data-go="${page}">${esc(label)}</button>`;
const askB = (text, label) => `<button type="button" class="wd-link" data-wask="${esc(text)}">${esc(label)}</button>`;
const CHEV = `<svg class="wd-chev" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 5 7 7-7 7"/></svg>`;
const hbars = (rows) => `<ul class="wd-hbars">${rows.map(([l, f, v]) => `<li><span>${esc(l)}</span><b>${esc(v)}</b><i><u style="width:${(Math.max(0, Math.min(1, f || 0)) * 100).toFixed(1)}%"></u></i></li>`).join("")}</ul>`;
const pick = (el, b) => b.parentElement.querySelectorAll("[data-seg]").forEach((x) => { x.classList.toggle("on", x === b); x.setAttribute("aria-pressed", x === b); });
const LEAD_TXT = { ny: "Ny", udkast: "Udkast klar", sendt: "Sendt", svar: "Har svaret", moede: "Møde aftalt", nej: "Ikke interesseret" };
const GOAL_GO = { omsaetning: ["firma", "Åbn Firma", "Ingen fakturaer i denne måned endnu. Kladder tæller ikke med."], kunder: ["firma", "Åbn Firma", "Ingen nye kunder i denne måned endnu."],
  vagter: ["firma", "Åbn Firma", "Ingen vagter i denne uge."], opgaver: ["tasks", "Åbn Opgaver", "Ingen løste opgaver i denne uge endnu."] };

/** Målingerne samlet: typisk svartid (median), hvor ofte den svarede, og de seneste udfald. log: [[tid, ms|0]] */
export function siteStats(log) {
  const ok = log.filter(([, ms]) => ms > 0).map(([, ms]) => ms).sort((a, b) => a - b);
  return { log, n: log.length, typ: ok.length ? ok[Math.floor((ok.length - 1) / 2)] : null, pct: log.length ? ok.length / log.length * 100 : 0, downs: log.filter(([, ms]) => !ms).slice(-3).map(([t]) => t) };
}

// ---------------- siderne ----------------
const RANGES = [["1", "Døgn"], ["7", "Uge"], ["30", "Måned"], ["365", "År"]];

export const DETAIL = {
  weather: {
    ttl: 15 * 60e3,
    async load(c, { fetch: f }) {
      const g = await geocode(c.city, f);
      const j = await getJson("https://api.open-meteo.com/v1/forecast?" + new URLSearchParams({ latitude: g.lat, longitude: g.lon, timezone: "Europe/Copenhagen", forecast_days: "7",
        current: "temperature_2m,apparent_temperature,weather_code,wind_speed_10m,wind_gusts_10m,relative_humidity_2m,is_day",
        hourly: "temperature_2m,precipitation_probability,precipitation,weather_code,is_day",
        daily: "weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,sunrise,sunset,uv_index_max" }), f);
      return { g, j };
    },
    source: ({ g }) => `${g.name} · Open-Meteo`,
    render({ j }) {
      const cur = j.current || {}, d = j.daily || {}, H = j.hourly || {}, i0 = Math.max(0, (H.time || []).findIndex((t) => t.slice(0, 13) === String(cur.time || "").slice(0, 13)));
      const hours = (H.time || []).slice(i0, i0 + 24).map((t, k) => ({ t, temp: H.temperature_2m[i0 + k], prob: H.precipitation_probability?.[i0 + k], mm: H.precipitation?.[i0 + k] || 0, code: H.weather_code[i0 + k], day: H.is_day?.[i0 + k] !== 0 }));
      const lo = Math.min(...(d.temperature_2m_min || [0])), hi = Math.max(...(d.temperature_2m_max || [1])), span = hi - lo || 1;
      return `<section class="wd-hero wd-weather"><span class="wd-sky">${weatherIcon(cur.weather_code, cur.is_day !== 0)}</span>
          <div><b class="wd-huge">${num(cur.temperature_2m)}°</b><p class="wd-lead">${esc(WMO[cur.weather_code] || "")}</p>
          <p class="wd-sub">Føles som ${num(cur.apparent_temperature)}° · højest ${num(d.temperature_2m_max?.[0])}° · lavest ${num(d.temperature_2m_min?.[0])}°</p></div>
          <p class="wd-say">${esc(rainLine(hours))}</p></section>
        ${sec("Næste 24 timer", `<div class="wd-hours" tabindex="0">${hours.map((x, k) => `<div><span>${k ? hh(x.t) : "Nu"}</span>${weatherIcon(x.code, x.day)}<b>${num(x.temp)}°</b><small>${x.prob >= 10 ? `${num(x.prob)} %` : ""}</small></div>`).join("")}</div>`)}
        <div class="wd-cols">${sec("7 dage", `<ul class="wd-days">${(d.time || []).map((t, k) => { const a = d.temperature_2m_min[k], b = d.temperature_2m_max[k];
            return `<li><span>${esc(dayName(t, k))}</span>${weatherIcon(d.weather_code[k], true)}<small>${d.precipitation_probability_max?.[k] >= 10 ? `${num(d.precipitation_probability_max[k])} %` : ""}</small><em>${num(a)}°</em><i><u style="left:${((a - lo) / span * 100).toFixed(1)}%;right:${((hi - b) / span * 100).toFixed(1)}%"></u></i><b>${num(b)}°</b></li>`; }).join("")}</ul>`)}
        ${sec("Lige nu", tiles([tile("Vind", `${num(cur.wind_speed_10m / 3.6)} m/s`, `Vindstød ${num(cur.wind_gusts_10m / 3.6)} m/s`), tile("Nedbør i dag", `${num(d.precipitation_sum?.[0], 1)} mm`),
          tile("Luftfugtighed", `${num(cur.relative_humidity_2m)} %`), tile("UV i dag", num(d.uv_index_max?.[0], 1), d.uv_index_max?.[0] >= 3 ? "Brug solcreme" : "Lav"),
          tile("Solopgang", esc(String(d.sunrise?.[0] || "").slice(11))), tile("Solnedgang", esc(String(d.sunset?.[0] || "").slice(11)))]))}</div>`;
    },
  },

  crypto: {
    ttl: 5 * 60e3,
    async load(c, { fetch: f }) {
      const m = await getJson("https://api.coingecko.com/api/v3/coins/markets?" + new URLSearchParams({ vs_currency: "dkk", ids: c.coins.join(","), sparkline: "true", price_change_percentage: "24h,7d" }), f);
      const coins = c.coins.map((id) => m.find((x) => x.id === id)).filter(Boolean);
      if (!coins.length) throw new Error("CoinGecko sendte ingen priser");
      return { coins };
    },
    source: () => "CoinGecko · priser i danske kroner",
    render({ coins }) {
      return `<div class="wd-cols wd-pick">${sec("Mønter", `<div class="wd-rows">${coins.map((x, i) => `<button type="button" data-pick="${esc(x.id)}" class="${i ? "" : "on"}" aria-pressed="${!i}"><span><b>${esc(COIN_NAMES[x.id] || x.name)}</b><small>${esc(String(x.symbol || "").toUpperCase())}</small></span>${mini(x.sparkline_in_7d?.price, x.price_change_percentage_7d_in_currency >= 0)}<span class="r"><b>${price(x.current_price)}</b>${chg(x.price_change_percentage_24h)}</span></button>`).join("")}</div>`)}
        <section class="wd-sec wd-focus"><header><div><h2 data-f="name"></h2><b class="wd-big" data-f="price"></b> <span data-f="chg"></span></div>${seg("Periode", RANGES, "7")}</header>${chartBox("wdChart", "Prisudvikling")}<div data-f="tiles"></div></section></div>`;
    },
    wire(el, { coins }, _c, { fetch: f }) {
      let cur = coins[0], days = "7", token = 0; const cache = new Map(), q = (k) => el.querySelector(`[data-f="${k}"]`), box = el.querySelector("#wdChart");
      const show = async () => {
        q("name").textContent = COIN_NAMES[cur.id] || cur.name; q("price").textContent = price(cur.current_price);
        q("tiles").innerHTML = tiles([tile("Højest i døgnet", price(cur.high_24h)), tile("Lavest i døgnet", price(cur.low_24h)), tile("Markedsværdi", big(cur.market_cap)), tile("Rekord", price(cur.ath), cur.ath_date ? new Date(cur.ath_date).toLocaleDateString("da-DK", { month: "short", year: "numeric" }) : "")]);
        const k = cur.id + days, my = ++token; box.classList.add("is-loading");
        try {
          if (!cache.has(k)) cache.set(k, (await getJson(`https://api.coingecko.com/api/v3/coins/${cur.id}/market_chart?vs_currency=dkk&days=${days}`, f)).prices || []);
          if (my !== token || !box.isConnected) return;
          const raw = cache.get(k), st = Math.max(1, Math.floor(raw.length / 160)), a = raw.filter((_, i) => i % st === 0 || i === raw.length - 1), up = a.at(-1)?.[1] >= a[0]?.[1];
          q("chg").innerHTML = a.length ? chg((a.at(-1)[1] / a[0][1] - 1) * 100) : "";
          drawLine(box, a.map(([t, y]) => ({ y, x: new Date(t).toLocaleString("da-DK", days === "1" ? { hour: "2-digit", minute: "2-digit" } : { day: "numeric", month: "short" }), full: new Date(t).toLocaleString("da-DK", { day: "numeric", month: "short", ...(+days <= 30 ? { hour: "2-digit", minute: "2-digit" } : { year: "numeric" }) }) })), { fmt: price, up, h: 230 });
        } catch { if (my === token) { q("chg").innerHTML = ""; box.innerHTML = `<p class="wd-empty">Grafen kunne ikke hentes lige nu. CoinGecko tillader kun få opslag i minuttet – prøv igen om lidt.</p>`; } }
        finally { if (my === token) box.classList.remove("is-loading"); }
      };
      pickers(el, (id) => { cur = coins.find((x) => x.id === id) || cur; show(); }, (v) => { days = v; show(); });
      show(); return show;
    },
  },

  fx: {
    ttl: 60 * 60e3,
    async load(c, { fetch: f, now }) {
      const from = new Date(now.getTime() - 366 * 864e5).toISOString().slice(0, 10), sy = c.symbols.join(",");
      let j; try { j = await getJson(`https://api.frankfurter.dev/v1/${from}..?base=DKK&symbols=${sy}`, f); } catch { j = await getJson(`https://api.frankfurter.app/${from}..?from=DKK&to=${sy}`, f); }
      const days = Object.keys(j.rates || {}).sort();
      return { date: days.at(-1), cur: c.symbols.map((code) => ({ code, pts: days.map((d) => ({ d, y: parseFx({ rates: { [code]: j.rates[d][code] } })[0]?.dkk * (code === "JPY" ? 100 : 1) })).filter((p) => Number.isFinite(p.y)) })).filter((x) => x.pts.length) };
    },
    source: ({ date }) => `Den Europæiske Centralbank · ${date ? new Date(date).toLocaleDateString("da-DK", { day: "numeric", month: "long" }) : ""}`,
    render({ cur }) {
      return `<div class="wd-cols wd-pick">${sec("Kurser i kroner", `<div class="wd-rows">${cur.map((x, i) => { const a = x.pts.slice(-23).map((p) => p.y), ch = (a.at(-1) / a[0] - 1) * 100;
          return `<button type="button" data-pick="${x.code}" class="${i ? "" : "on"}" aria-pressed="${!i}"><span><b>${x.code}</b><small>${esc(FX_NAMES[x.code] || "")}${x.code === "JPY" ? " · pr. 100" : ""}</small></span>${mini(a, ch >= 0)}<span class="r"><b>${num(a.at(-1), 3)}</b>${chg(ch)}</span></button>`; }).join("")}</div><p class="wd-foot">Ændring over den seneste måned</p>`)}
        <section class="wd-sec wd-focus"><header><div><h2 data-f="name"></h2><b class="wd-big" data-f="price"></b> <span data-f="chg"></span></div>${seg("Periode", RANGES.slice(2).concat([["90", "Kvartal"]]).sort((a, b) => a[0] - b[0]), "90")}</header>${chartBox("wdChart", "Kursudvikling")}
        <div class="wd-conv"><label><input type="number" inputmode="decimal" data-conv="a" value="100" min="0" step="any"/><span data-f="code"></span></label><i>=</i><label><input type="number" inputmode="decimal" data-conv="b" min="0" step="any"/><span>DKK</span></label></div></section></div>`;
    },
    wire(el, { cur }) {
      let c = cur[0], days = "90"; const q = (k) => el.querySelector(`[data-f="${k}"]`), a = el.querySelector('[data-conv="a"]'), b = el.querySelector('[data-conv="b"]');
      const rate = () => c.pts.at(-1).y / (c.code === "JPY" ? 100 : 1), r2 = (x) => Math.round(x * 100) / 100;
      const show = () => {
        const p = c.pts.slice(-Math.round(days * 23 / 31 + 1)), ch = (p.at(-1).y / p[0].y - 1) * 100;
        q("name").textContent = `${FX_NAMES[c.code] || c.code}${c.code === "JPY" ? " (100)" : ""}`; q("price").textContent = `${num(p.at(-1).y, 3)} kr.`; q("chg").innerHTML = chg(ch); q("code").textContent = c.code; b.value = r2(a.value * rate());
        drawLine(el.querySelector("#wdChart"), p.map((x) => ({ y: x.y, x: new Date(x.d).toLocaleDateString("da-DK", { day: "numeric", month: "short" }), full: new Date(x.d).toLocaleDateString("da-DK", { day: "numeric", month: "short", year: "numeric" }) })), { fmt: (v) => num(v, 2), h: 230, up: ch >= 0 });
      };
      a.oninput = () => { b.value = r2(a.value * rate()); }; b.oninput = () => { a.value = r2(b.value / rate()); };
      pickers(el, (id) => { c = cur.find((x) => x.code === id) || c; show(); }, (v) => { days = v; show(); });
      show(); return show;
    },
  },

  elpris: {
    ttl: 15 * 60e3,
    load: (c, ctx) => LIB.elpris.load(c, ctx),
    source: (_d, c) => `${c.area === "DK1" ? "Vest for Storebælt" : "Øst for Storebælt"} · Energi Data Service · spotpris uden afgifter, nettarif og moms`,
    render({ hours, nowH }) {
      const today = nowH.slice(0, 10), cur = hours.find((h) => h.hour === nowH) || hours[0], win = cheapestWindow(hours.filter((h) => h.hour >= nowH), 3);
      const t = hours.filter((h) => h.hour.startsWith(today)), avg = t.reduce((a, h) => a + h.kwh, 0) / (t.length || 1), rel = avg > 0 ? (cur.kwh / avg - 1) * 100 : 0;
      const wd = win && hours.filter((h) => h.hour >= nowH)[win.start].hour.slice(0, 10) !== today ? " i morgen" : "";
      return `<section class="wd-hero"><div><b class="wd-huge">${num(cur.kwh, 2)}</b><p class="wd-lead">kr. pr. kWh lige nu</p><p class="wd-sub">${Math.abs(rel) < 5 ? "Omkring dagens gennemsnit" : `${num(Math.abs(rel))} % ${rel < 0 ? "under" : "over"} dagens gennemsnit`}</p></div>
          ${win ? `<p class="wd-say good">Billigst at vaske og lade kl. ${win.from}–${win.to}${wd}<small>${num(win.avg, 2)} kr. pr. kWh i snit</small></p>` : ""}</section>
        <section class="wd-sec wd-focus"><header><h2>Time for time</h2>${hours.some((h) => h.hour.slice(0, 10) > today) ? seg("Dag", [["0", "I dag"], ["1", "I morgen"]], "0") : ""}</header>${chartBox("wdChart", "Elpris time for time")}<p class="wd-key"><i class="on"></i>Nu<i class="good"></i>Billigste 3 timer</p><div data-f="tiles"></div></section>`;
    },
    wire(el, { hours, nowH }) {
      const days = [...new Set(hours.map((h) => h.hour.slice(0, 10)))].filter((d) => d >= nowH.slice(0, 10)); let day = 0;
      const show = () => {
        const hs = hours.filter((h) => h.hour.startsWith(days[day])), win = cheapestWindow(hs.filter((h) => h.hour >= nowH), 3), g = win ? hs.filter((h) => h.hour >= nowH).slice(win.start, win.start + 3) : [];
        const s = [...hs].sort((a, b) => a.kwh - b.kwh);
        drawBars(el.querySelector("#wdChart"), hs.map((h) => ({ x: h.hour.slice(11, 13), full: `kl. ${h.hour.slice(11, 13)}`, y: h.kwh, on: h.hour === nowH, past: h.hour < nowH, good: g.includes(h) })), { fmt: (v) => num(v, 2), h: 230 });
        el.querySelector('[data-f="tiles"]').innerHTML = s.length ? tiles([tile("Gennemsnit", `${num(hs.reduce((a, h) => a + h.kwh, 0) / hs.length, 2)} kr.`), tile("Lavest", `${num(s[0].kwh, 2)} kr.`, `kl. ${s[0].hour.slice(11, 13)}`), tile("Højest", `${num(s.at(-1).kwh, 2)} kr.`, `kl. ${s.at(-1).hour.slice(11, 13)}`)]) : "";
      };
      pickers(el, null, (v) => { day = +v; show(); }); show(); return show;
    },
  },

  air: {
    ttl: 30 * 60e3,
    async load(c, { fetch: f }) {
      const g = await geocode(c.city, f);
      return { g, j: await getJson("https://air-quality-api.open-meteo.com/v1/air-quality?" + new URLSearchParams({ latitude: g.lat, longitude: g.lon, timezone: "Europe/Copenhagen", forecast_days: "2",
        current: "european_aqi,pm2_5,pm10,nitrogen_dioxide,ozone,birch_pollen,grass_pollen,alder_pollen,mugwort_pollen", hourly: "european_aqi" }), f) };
    },
    source: ({ g }) => `${g.name} · Open-Meteo (Copernicus)`,
    render({ j }) {
      const c = j.current || {}, a = c.european_aqi, pol = [["Birk", c.birch_pollen], ["Græs", c.grass_pollen], ["El", c.alder_pollen], ["Bynke", c.mugwort_pollen]].filter(([, v]) => v != null);
      return `<section class="wd-hero"><div><b class="wd-huge">${num(a)}</b><p class="wd-lead">${esc(aqiName(a))} luftkvalitet</p><p class="wd-sub">Europæisk luftkvalitetsindeks – lavere er bedre</p></div>
          <div class="wd-scale"><i style="left:${Math.min(100, Math.max(0, a || 0)).toFixed(0)}%"></i>${AQI.slice(0, 5).map(([, n]) => `<span>${esc(n)}</span>`).join("")}</div></section>
        ${sec("Næste 24 timer", chartBox("wdChart", "Luftkvalitetsindeks time for time"))}
        <div class="wd-cols">${sec("Partikler og gasser", tiles([tile("PM2,5", `${num(c.pm2_5, 1)} µg/m³`), tile("PM10", `${num(c.pm10, 1)} µg/m³`), tile("Kvælstofdioxid", `${num(c.nitrogen_dioxide)} µg/m³`), tile("Ozon", `${num(c.ozone)} µg/m³`)]))}
        ${sec("Pollen", pol.some(([, v]) => v >= 0.5) ? tiles(pol.map(([n, v]) => tile(n, num(v), "korn/m³"))) : `<p class="wd-empty">Ingen pollen i luften lige nu.</p>`)}</div>`;
    },
    wire(el, { j }) {
      const H = j.hourly || {}, i0 = Math.max(0, (H.time || []).findIndex((t) => t.slice(0, 13) === String(j.current?.time || "").slice(0, 13)));
      const show = () => drawLine(el.querySelector("#wdChart"), (H.time || []).slice(i0, i0 + 24).map((t, k) => ({ x: hh(t), full: `kl. ${hh(t)} · ${aqiName(H.european_aqi[i0 + k])}`, y: H.european_aqi[i0 + k] })), { h: 170 });
      show(); return show;
    },
  },

  countdown: {
    local: true,
    load: (c, { now }) => ({ n: daysUntil(c.date, now), now }),
    source: (_d, c) => (c.date ? new Date(c.date).toLocaleDateString("da-DK", { weekday: "long", day: "numeric", month: "long", year: "numeric" }) : ""),
    render({ n, now }, c) {
      if (n == null) return `<p class="wd-empty">Kortet mangler en dato. Tryk Redigér og vælg en.</p>`;
      return `<section class="wd-hero"><div><b class="wd-huge">${n === 0 ? "I dag" : num(Math.abs(n))}</b><p class="wd-lead">${n === 0 ? esc(c.label) : `${Math.abs(n) === 1 ? "dag" : "dage"} ${n > 0 ? "til" : "siden"} ${esc(c.label)}`}</p></div></section>
        ${n > 0 ? tiles([tile("Uger og dage", `${Math.floor(n / 7)} u. ${n % 7} d.`), tile("Hverdage", num(workdaysUntil(c.date, now)), "uden weekend og helligdage"), tile("Weekender", num(((w) => Math.floor((w + n + 2) / 7) - Math.floor((w + 2) / 7))((now.getDay() + 6) % 7))), tile("Ugenummer", num(isoWeek(new Date(c.date + "T12:00"))))]) : ""}`;
    },
  },

  holidays: {
    local: true,
    load: (_c, { now }) => { const t = now.toISOString().slice(0, 10), y = now.getFullYear(); return [...danishHolidays(y), ...danishHolidays(y + 1)].filter((h) => h.date >= t).slice(0, 14).map((h) => ({ ...h, n: daysUntil(h.date, now) })); },
    source: () => "Danske helligdage og mærkedage",
    render(hs) {
      const f = hs[0], D = (h, o) => new Date(h.date + "T12:00").toLocaleDateString("da-DK", o);
      return `<section class="wd-hero"><div><b class="wd-huge">${f.n === 0 ? "I dag" : num(f.n)}</b><p class="wd-lead">${f.n === 0 ? esc(f.name) : `${f.n === 1 ? "dag" : "dage"} til ${esc(f.name)}`}</p><p class="wd-sub">${esc(D(f, { weekday: "long", day: "numeric", month: "long" }))}</p></div></section>
        ${sec("De næste", `<ul class="wd-list">${hs.slice(1).map((h) => `<li><span><b>${esc(h.name)}</b><small>${esc(D(h, { weekday: "long" }))}</small></span><span class="r"><b>${esc(D(h, { day: "numeric", month: "short", ...(h.date.slice(0, 4) !== f.date.slice(0, 4) ? { year: "numeric" } : {}) }))}</b><small>om ${num(h.n)} dage</small></span></li>`).join("")}</ul>`)}`;
    },
  },

  goal: {
    local: true,
    load(c, { state, now }) {
      const g = goalProgress(state, c, now), { days, items } = goalItems(state, c, now), today = days.indexOf(localDay(now));
      let sum = 0; const last = Math.max(today, ...items.map((x) => days.indexOf(x.day)));
      const pts = days.slice(0, last + 1).map((d) => { sum += items.filter((x) => x.day === d).reduce((a, x) => a + x.n, 0); return { x: dm(d), full: dm(d), y: sum }; });
      return { g, days, items, pts, left: days.length - today - 1 };
    },
    source: ({ days }) => `${dm(days[0])} – ${dm(days.at(-1))}`,
    render({ g, items, left }, c) {
      const f = (v) => (g.money ? `${num(v)} kr.` : num(v, v % 1 ? 1 : 0)), miss = Math.max(0, g.target - g.value), done = miss <= 0, per = left ? miss / left : miss, go = GOAL_GO[c.metric] || GOAL_GO.omsaetning;
      const say = done ? "Målet er nået" : left ? `Du mangler ${f(miss)}` : `Sidste dag – du mangler ${f(miss)}`;
      const small = done ? `${f(g.value - g.target)} over målet` : left ? `Det er ${g.money ? f(per) : num(per, 1)} om dagen de næste ${left} ${left === 1 ? "dag" : "dage"}` : "";
      return `<section class="wd-hero"><div><b class="wd-huge ${g.money ? "is-money" : ""}">${f(g.value)}</b><p class="wd-lead">af ${f(g.target)}</p><p class="wd-sub">${esc(g.label)}${g.money ? " inkl. moms" : ""}</p></div>
          <div class="wd-prog" role="img" aria-label="${num(g.value / g.target * 100)} % af målet"><i style="width:${Math.min(100, g.value / g.target * 100).toFixed(1)}%"></i></div>
          <p class="wd-say ${done ? "good" : ""}">${esc(say)}${small ? `<small>${esc(small)}</small>` : ""}</p></section>
        ${sec("Dag for dag", `${chartBox("wdChart", "Fremdrift dag for dag")}<p class="wd-key"><i class="line"></i>Dig<i class="dash"></i>Jævnt tempo mod målet</p>`)}
        ${tiles([tile("Fremdrift", `${num(g.value / g.target * 100)} %`), tile("Prognose", f(Math.round(g.forecast)), c.metric === "vagter" ? "planlagt i alt" : "med samme tempo"), tile("Mangler", done ? "0" : f(miss)), tile("Dage tilbage", num(left))])}
        ${sec("Det tæller med", items.length ? `<ul class="wd-list">${items.slice(0, 12).map((x) => `<li><span><b>${esc(x.title)}</b><small>${esc([dm(x.day), x.sub].filter(Boolean).join(" · "))}</small></span>${g.money ? `<span class="r"><b>${f(x.n)}</b></span>` : ""}</li>`).join("")}</ul>${more(items.length, 12)}` : empty(go[2]), goBtn(go[0], go[1]))}`;
    },
    wire(el, { g, days, pts }) {
      const show = () => drawLine(el.querySelector("#wdChart"), pts, { span: days.length, pace: g.target, labels: days.map(dm), fmt: (v) => (g.money ? (v >= 1000 ? `${num(v / 1000, v % 1000 ? 1 : 0)} t.kr.` : `${num(v)} kr.`) : num(v, v % 1 ? 1 : 0)), h: 220 });
      show(); return show;
    },
  },

  revenue: {
    local: true,
    load(_c, { state, now }) {
      const b = state.business || {}, ms = revenueByMonth(b, now, 12), from = ms[0].key, by = {};
      for (const i of b.invoices || []) if (i.status !== "kladde" && String(i.dato || "") >= from) by[i.kunde] = (by[i.kunde] || 0) + invoiceTotal(i);
      return { ms, top: Object.entries(by).map(([id, sum]) => ({ navn: (b.customers || []).find((x) => x.id === id)?.navn || "Kunde", sum })).sort((x, y) => y.sum - x.sum).slice(0, 6) };
    },
    source: () => "Dine fakturaer · inkl. moms",
    render({ ms, top }) {
      const cur = ms.at(-1), prev = ms.at(-2), sum = ms.reduce((a, m) => a + m.sum, 0), paid = ms.reduce((a, m) => a + m.paid, 0), max = top[0]?.sum || 1;
      if (!sum) return `<section class="wd-sec">${empty("Der er ingen sendte fakturaer de sidste 12 måneder.")}${goBtn("firma", "Åbn Firma")}</section>`;
      return `<section class="wd-hero"><div><b class="wd-huge is-money">${num(cur.sum)} kr.</b><p class="wd-lead">faktureret denne måned</p><p class="wd-sub">Sidste måned: ${num(prev.sum)} kr.</p></div></section>
        ${sec("12 måneder", chartBox("wdChart", "Omsætning pr. måned"))}
        ${tiles([tile("I alt", `${num(sum)} kr.`, "12 måneder"), tile("Betalt", `${num(paid)} kr.`), tile("Ikke betalt", `${num(sum - paid)} kr.`), tile("Snit pr. måned", `${num(sum / 12)} kr.`)])}
        ${sec("Største kunder", hbars(top.map((t) => [t.navn, t.sum / max, `${num(t.sum)} kr.`])), goBtn("firma", "Åbn Firma"))}`;
    },
    wire(el, { ms }) {
      const show = () => drawBars(el.querySelector("#wdChart"), ms.map((m, i) => ({ x: m.label, full: `${m.label} · ${num(m.paid)} kr. betalt`, y: m.sum, on: i === ms.length - 1 })), { fmt: (v) => (v >= 1000 ? `${num(v / 1000)} t.kr.` : `${num(v)} kr.`), h: 220 });
      show(); return show;
    },
  },

  venter: {
    local: true,
    load(_c, { state, now }) { const s = snapshot(state); return { items: waitingItems(s, now), w: weekStats(s, now) }; },
    source: () => "Leads, tilbud, fakturaer og alarmer",
    render({ items, w }) {
      const li = (i) => { const l = i.type === "lead" && /^send mailen til /.test(i.sig || "") ? i.sig.replace(/^send mailen til /, "vis lead ") : i.sig;   // et tryk her må aldrig sende noget
        return `<li><button type="button" ${l ? `data-wask="${esc(l)}"` : `data-go="firma"`}><span><b>${esc(pæn(i.titel))}</b><small>${esc(pæn(i.sub))}</small></span>${CHEV}</button></li>`; };
      const grp = (t, v) => { const xs = items.filter((i) => i.vigtig === v); return xs.length ? sec(`${t} (${xs.length})`, `<ul class="wd-list is-tap">${xs.slice(0, 20).map(li).join("")}</ul>${more(xs.length, 20)}`) : ""; };
      return `<section class="wd-hero"><div><b class="wd-huge">${items.length}</b><p class="wd-lead">${items.length ? "venter på dig" : "ting venter på dig"}</p></div></section>
        ${grp("Haster", 3)}${grp("Tag dem, når du kan", 2)}${grp("Kladder", 1)}
        ${sec("De seneste 7 dage", tiles([tile("Mails sendt", num(w.mails_sendt)), tile("Tilbud sendt", num(w.tilbud_sendt)), tile("Nye leads", num(w.leads_nye)), tile("Fakturaer sendt", num(w.fakturaer))]))}`;
    },
  },

  leadpipe: {
    local: true,
    load(_c, { state, now }) { const l = state.settings?.leads?.list || [], fu = new Set(followUps(l, localDay(now)).map((x) => x.id)); return { l: [...l].sort((a, b) => (b.score || 0) - (a.score || 0)), st: leadStats(l), fu }; },
    source: () => "Din kundejagt",
    render({ l, st, fu }) {
      if (!l.length) return `<section class="wd-sec">${empty("Du har ingen leads endnu. Fortæl Jarvis, hvem du vil sælge til, så finder han firmaerne og slår dem op i CVR.")}${askB("Find kunder til mit firma", "Find kunder")}</section>`;
      const svar = st.svar + st.moede, m = l.length;
      return `<section class="wd-hero"><div><b class="wd-huge">${m}</b><p class="wd-lead">${m === 1 ? "lead" : "leads"} i alt</p></div>
          ${fu.size ? `<p class="wd-say">${fu.size === 1 ? "1 firma har" : `${fu.size} firmaer har`} ikke svaret i mindst 5 dage<small>Det er tid til en opfølgning</small></p>` : st.udkast ? `<p class="wd-say">${st.udkast === 1 ? "1 udkast er klar" : `${st.udkast} udkast er klar`}<small>Læs dem igennem, før de sendes</small></p>` : ""}</section>
        ${sec("Fra fundet til møde", hbars([["Fundet", 1, num(m)], ["Skrevet til", st.sendt_i_alt / m, num(st.sendt_i_alt)], ["Har svaret", svar / m, num(svar)], ["Møde aftalt", st.moede / m, num(st.moede)]]) + (st.svar_pct == null ? "" : `<p class="wd-foot">${st.svar_pct} % af dem, du har skrevet til, har svaret.</p>`))}
        <section class="wd-sec wd-focus"><header><h2>Firmaer</h2>${seg("Vis", [["alle", "Alle"], ["foelg", "Følg op"], ["udkast", "Udkast"], ["svar", "Svar"]], "alle")}</header><div data-f="list"></div></section>`;
    },
    wire(el, { l, fu }) {
      const box = el.querySelector("[data-f=list]"); if (!box) return null;
      const T = { alle: () => true, foelg: (x) => fu.has(x.id), udkast: (x) => x.status === "udkast", svar: (x) => x.status === "svar" || x.status === "moede" };
      const show = (k) => { const xs = l.filter(T[k]); box.innerHTML = xs.length ? `<ul class="wd-list is-tap">${xs.slice(0, 40).map((x) => `<li><button type="button" data-wask="${esc(fu.has(x.id) ? `skriv opfølgning til ${x.navn}` : `vis lead ${x.navn}`)}"><span><b>${esc(x.navn)}</b><small>${esc([fu.has(x.id) ? "Følg op" : LEAD_TXT[x.status] || x.status, x.branche].filter(Boolean).join(" · "))}</small></span><span class="r"><b>${x.score ?? "–"}</b><small>af 10</small></span>${CHEV}</button></li>`).join("")}</ul>${more(xs.length, 40)}` : empty("Ingen lige nu."); };
      el.querySelectorAll("[data-seg]").forEach((b) => (b.onclick = () => { pick(el, b); show(b.dataset.seg); })); show("alle"); return null;
    },
  },

  tilbudkonv: {
    local: true,
    load(_c, { state, now }) { const s = snapshot(state); return { q: quoteStats({ quotes: s.quotes }, now), qs: [...s.quotes].sort((a, b) => String(b.dato || "").localeCompare(String(a.dato || ""))), navn: Object.fromEntries(s.customers.map((c) => [c.id, c.navn])), now }; },
    source: () => "Dine tilbud · uden moms",
    render({ q, qs, navn, now }) {
      if (!q.i_alt) return `<section class="wd-sec">${empty("Du har ingen tilbud endnu.")}${goBtn("firma", "Lav et tilbud")}</section>`;
      const sum = (x) => (x.linjer || []).reduce((a, l) => a + (+l.antal || 0) * (+l.pris || 0), 0), age = (x) => Math.max(0, -(daysUntil(x.dato, now) ?? 0));
      const li = (x, sub) => `<li><button type="button" data-go="firma"><span><b>${esc(navn[x.kunde] || "Kunde")}</b><small>${esc(sub)}</small></span><span class="r"><b>${num(sum(x))} kr.</b></span>${CHEV}</button></li>`;
      const ude = qs.filter((x) => x.status === "sendt").sort((a, b) => age(b) - age(a)), rest = qs.filter((x) => x.status !== "sendt"), max = Math.max(1, q.ude, q.accepteret, q.afvist, q.kladder);
      return `<section class="wd-hero"><div><b class="wd-huge">${q.konvertering == null ? "–" : `${q.konvertering} %`}</b><p class="wd-lead">${q.konvertering == null ? "Ingen tilbud er afgjort endnu" : "af de afgjorte tilbud blev til ordrer"}</p></div>
          ${q.foelg_op.length ? `<p class="wd-say">Følg op på ${q.foelg_op.length === 1 ? "1 tilbud" : `${q.foelg_op.length} tilbud`}<small>Sendt for mindst 7 dage siden uden svar</small></p>` : ""}</section>
        ${sec("Status", hbars([["Venter på svar", q.ude / max, num(q.ude)], ["Vundet", q.accepteret / max, num(q.accepteret)], ["Afvist", q.afvist / max, num(q.afvist)], ["Kladder", q.kladder / max, num(q.kladder)]]))}
        ${tiles([tile("Vundet", `${num(q.vundet_vaerdi)} kr.`), tile("Venter på svar", `${num(q.ude_vaerdi)} kr.`), tile("Snit pr. ordre", q.accepteret ? `${num(q.snit_vundet)} kr.` : "–")])}
        ${ude.length ? sec("Venter på svar", `<ul class="wd-list is-tap">${ude.slice(0, 20).map((x) => li(x, `Tilbud ${x.nr} · sendt for ${age(x)} ${age(x) === 1 ? "dag" : "dage"} siden`)).join("")}</ul>`) : ""}
        ${rest.length ? sec("Andre tilbud", `<ul class="wd-list is-tap">${rest.slice(0, 12).map((x) => li(x, `Tilbud ${x.nr} · ${{ accepteret: "vundet", afvist: "afvist", kladde: "kladde" }[x.status] || x.status}`)).join("")}</ul>${more(rest.length, 12)}`) : ""}`;
    },
  },

  papirkonto: {
    local: true,
    load(_c, { state }) { const t = state.settings?.trader || {}, acc = t.paper || newPaper(); return { acc, v: paperValue(acc, t.last || {}), at: t.lastAt || "" }; },
    source: ({ at }) => `Legepenge · ${at ? `kurser fra ${new Date(at).toLocaleString("da-DK", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}` : "kurser er ikke hentet endnu"}`,
    render({ acc, v }) {
      const g = v.total - acc.start, cls = (n) => (n > 0 ? "is-up" : n < 0 ? "is-down" : ""), sg = (n) => `${n > 0 ? "+" : n < 0 ? "−" : ""}${num(Math.abs(n))}`, h = [...acc.handler].reverse();
      return `<section class="wd-hero"><div><b class="wd-huge is-money">${num(v.total)}</b><p class="wd-lead ${cls(g)}">${sg(g)} (${pctText(v.afkast_pct) || "0,0 %"})</p><p class="wd-sub">Du startede med ${num(acc.start)}</p></div></section>
        ${sec("Dine papirer", v.rows.length ? `<ul class="wd-list">${v.rows.map((r) => `<li><span><b>${esc(r.navn)}</b><small>${num(r.antal)} stk. · købt til ${num(r.snit, 2)}</small></span><span class="r"><b>${num(r.vaerdi)}</b><small class="${cls(r.gevinst)}">${sg(r.gevinst)} (${pctText(r.pct) || "0,0 %"})</small></span></li>`).join("")}</ul>` : empty("Du ejer ingen papirer. Skriv fx “køb 10 Novo på papir” i chatten."), askB("Vis min papirkonto", "Opdatér kurser"))}
        ${v.lukkede > 1 ? sec("Samlet gevinst på solgte papirer", chartBox("wdChart", "Samlet realiseret gevinst")) : ""}
        ${tiles([tile("Kontant", num(v.kontant)), tile("I papirer", num(v.total - v.kontant)), tile("Handler", num(v.handler)), tile("Solgt med gevinst", v.lukkede ? `${v.vundne} af ${v.lukkede}` : "–")])}
        ${h.length ? sec("Seneste handler", `<ul class="wd-list">${h.slice(0, 10).map((x) => `<li><span><b>${x.side === "koeb" ? "Købt" : "Solgt"} ${esc(x.navn || x.key)}</b><small>${esc(dm(x.dato))} · ${num(x.antal)} stk. til ${num(x.kurs, 2)}</small></span>${x.gevinst == null ? "" : `<span class="r"><b class="${cls(x.gevinst)}">${sg(x.gevinst)}</b></span>`}</li>`).join("")}</ul>${more(h.length, 10)}`) : ""}
        <p class="wd-foot">Ingen rigtige penge og ingen rigtige ordrer. Beløb regnes i hvert papirs egen valuta uden omregning. Ikke rådgivning.</p>`;
    },
    wire(el, { acc }) {
      const box = el.querySelector("#wdChart"); if (!box) return null;
      let s = 0; const pts = [{ x: "Start", y: 0 }, ...acc.handler.filter((x) => x.gevinst != null).map((x) => ({ x: dm(x.dato), full: `${dm(x.dato)} · ${x.navn || x.key}`, y: (s += x.gevinst) }))];
      const show = () => drawLine(box, pts, { up: s >= 0, h: 200 }); show(); return show;
    },
  },

  uptime: {
    ttl: 60e3,
    load: async (c, { fetch: f }) => (await checkSites(siteUrls(c), f)).map((r) => ({ ...r, ...siteStats(uptimeLog(r.url)) })),
    source: () => "Målt fra denne enhed",
    render(rs) {
      const down = rs.filter((r) => !r.up), name = (r) => r.url.replace(/^https:\/\//, "").replace(/\/$/, "");
      return `<section class="wd-hero"><div><b class="wd-big2 ${down.length ? "is-down" : "is-up"}">${down.length ? (down.length === 1 ? `${esc(name(down[0]))} svarer ikke` : `${down.length} af ${rs.length} svarer ikke`) : rs.length === 1 ? "Siden svarer" : "Alle sider svarer"}</b></div></section>
        ${rs.map((r, i) => `<section class="wd-sec"><header><h2>${esc(name(r))}</h2><a class="wd-link" href="${esc(r.url)}" target="_blank" rel="noopener">Åbn siden</a></header>
          ${tiles([tile("Svartid nu", r.up ? `${num(r.ms)} ms` : "Intet svar"), tile("Typisk", r.typ ? `${num(r.typ)} ms` : "–"), tile("Svarede", `${num(r.pct, r.pct % 1 ? 1 : 0)} %`, `af ${num(r.n)} ${r.n === 1 ? "måling" : "målinger"}`)])}
          ${r.n > 1 ? `<div class="wd-gap"></div>${chartBox(`wdUp${i}`, `Svartid for ${name(r)}`)}` : ""}
          ${r.downs.length ? `<p class="wd-foot">Svarede ikke: ${r.downs.map((t) => esc(tidspunkt(t))).join(", ")}</p>` : ""}</section>`).join("")}
        <p class="wd-foot">Jarvis måler hvert 5. minut, mens forsiden er åben, så der er huller, når appen er lukket. Målingen viser, om serveren svarer – ikke om siden selv viser en fejl.</p>`;
    },
    wire(el, rs) {
      const show = () => rs.forEach((r, i) => { const b = el.querySelector(`#wdUp${i}`); if (b) drawBars(b, r.log.slice(-40).map(([t, ms], k, a) => ({ x: klok(t), full: `${tidspunkt(t)}${ms ? "" : " · intet svar"}`, y: ms, on: k === a.length - 1 })), { fmt: (v) => `${num(v)} ms`, h: 170 }); });
      show(); return show;
    },
  },

  clock: {
    local: true, live: true,
    load: (c, { now }) => ({ now, tz: c.tz }),
    source: () => "",
    render({ now, tz }) {
      const T = (z, o) => now.toLocaleTimeString("da-DK", { hour: "2-digit", minute: "2-digit", ...o, ...(z ? { timeZone: z } : {}) }), D = (z) => now.toLocaleDateString("da-DK", { weekday: "long", day: "numeric", month: "long", ...(z ? { timeZone: z } : {}) });
      const zones = ["Europe/Copenhagen", "Europe/London", "America/New_York", "America/Los_Angeles", "Asia/Dubai", "Asia/Tokyo", "Australia/Sydney"].filter((z) => z !== tz);
      const hour = (z) => +new Intl.DateTimeFormat("en-GB", { hour: "2-digit", hourCycle: "h23", timeZone: z }).format(now);
      return `<section class="wd-hero"><div><b class="wd-huge">${esc(T(tz, { second: "2-digit" }))}</b><p class="wd-lead">${esc(D(tz))}</p><p class="wd-sub">Uge ${isoWeek(now)}${tz ? ` · ${esc(TZ_NAME[tz] || tz)}` : ""}</p></div></section>
        ${sec("Rundt i verden", `<ul class="wd-list">${zones.map((z) => { const h = hour(z); return `<li><span><b>${esc(TZ_NAME[z] || z.split("/").pop().replace(/_/g, " "))}</b><small>${h >= 9 && h < 17 ? "Arbejdstid" : h >= 23 || h < 7 ? "Nat" : "Uden for arbejdstid"}</small></span><span class="r"><b>${esc(T(z))}</b><small>${esc(D(z).split(" ")[0])}</small></span></li>`; }).join("")}</ul>`)}`;
    },
  },
};

const FX_NAMES = { EUR: "Euro", USD: "Amerikansk dollar", SEK: "Svensk krone", NOK: "Norsk krone", GBP: "Britisk pund", CHF: "Schweizerfranc", PLN: "Polsk zloty", JPY: "Japansk yen", CNY: "Kinesisk yuan" };
const big = (v) => (!Number.isFinite(+v) ? "–" : v >= 1e12 ? `${num(v / 1e12, 2)} bio. kr.` : v >= 1e9 ? `${num(v / 1e9, 1)} mia. kr.` : `${num(v / 1e6)} mio. kr.`);
function pickers(el, onPick, onSeg) {
  const group = (sel, attr, fn) => el.querySelectorAll(sel).forEach((b) => (b.onclick = () => { el.querySelectorAll(sel).forEach((x) => { x.classList.toggle("on", x === b); x.setAttribute("aria-pressed", x === b); }); fn(b.dataset[attr]); }));
  if (onPick) group("[data-pick]", "pick", onPick);
  if (onSeg) group("[data-seg]", "seg", onSeg);
}

const mem = new Map();
/** Tegner kortets store side i el. Returnerer { refresh, stop }. onMeta(kilde, tidspunkt) opdaterer linjen under titlen. */
export function mountDetail(el, w, ctx, { onMeta = () => {}, onGo = null, onAsk = null, now = () => Date.now() } = {}) {
  const D = DETAIL[w.type], key = w.type + JSON.stringify(w.cfg || {}); let redraw = null, tick = null, dead = false;
  const paint = (data, at) => { if (dead || !el.isConnected) return; el.innerHTML = D.render(data, w.cfg || {}); redraw = D.wire?.(el, data, w.cfg || {}, ctx()) || null; onMeta(D.source?.(data, w.cfg || {}) || "", at); };
  const run = async (force) => {
    if (D.local) return paint(D.load(w.cfg || {}, ctx()), null);
    const c = mem.get(key);
    if (c) paint(c.data, c.at);
    if (c && !force && now() - c.at < D.ttl) return;
    if (!c) el.innerHTML = `<div class="wd-skel" aria-label="Henter…"><i></i><i></i><i></i></div>`;
    el.classList.add("is-busy");
    try { const data = await D.load(w.cfg || {}, ctx()); mem.set(key, { data, at: now() }); paint(data, now()); }
    catch (e) {
      if (dead || !el.isConnected) return;
      if (!c) { el.innerHTML = `<div class="wd-fail"><b>Kunne ikke hente data</b><p>${esc(e.message || "Tjek din forbindelse, og prøv igen.")}</p><button type="button" class="btn sub sm">Prøv igen</button></div>`; el.querySelector("button").onclick = () => run(true); }
      else onMeta("Kunne ikke opdatere – viser de seneste tal", c.at);
    } finally { el.classList.remove("is-busy"); }
  };
  // Knapper inde på siden (én lytter, så de også virker efter en opdatering)
  el.addEventListener("click", (e) => { const b = e.target.closest("[data-go], [data-wask]"); if (b) (b.dataset.go ? onGo?.(b.dataset.go) : onAsk?.(b.dataset.wask)); });
  run(false);
  if (D.live) tick = setInterval(() => (el.isConnected ? run() : clearInterval(tick)), 1000);
  let W = innerWidth; const onSize = () => { if (innerWidth !== W) { W = innerWidth; redraw?.(); } };
  addEventListener("resize", onSize);
  return { refresh: () => run(true), stop: () => { dead = true; clearInterval(tick); removeEventListener("resize", onSize); } };
}
