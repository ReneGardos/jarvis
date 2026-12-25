// Investering – rene funktioner (testes i node): tal, grafer, beholdning, bevægelser og børsernes åbningstid.
// Siden viser kurser, nyheder og målte signaler. Den lægger ingen ordrer og er ikke investeringsrådgivning.

export const FORBEHOLD = "Kurser og nyheder fra offentlige kilder – børskurser kan være op til 15 min forsinkede. Signaler er regnet på historiske kurser. Ikke investeringsrådgivning.";
export const MAX_WATCH = 25;
export const DEFAULT_WATCH = ["novo", "vestas", "mærsk", "AAPL", "NVDA", "btc"];      // listen på en ny enhed
export const RANGES = [["1d", "1D"], ["5d", "1U"], ["1mo", "1M"], ["6mo", "6M"], ["1y", "1Å"], ["5y", "5Å"]];

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
export const toNum = (v) => { const n = Number(String(v ?? "").replace(/\s/g, "").replace(/\.(?=\d{3}\b)/g, "").replace(",", ".")); return Number.isFinite(n) ? n : 0; };

/** Dansk tal: store tal uden decimaler, små kurser (krypto) med flere. */
export function da(n, dec) {
  if (n == null || !Number.isFinite(Number(n))) return "–";
  const v = Number(n), d = dec ?? (Math.abs(v) >= 1000 ? 0 : Math.abs(v) >= 1 ? 2 : 4);
  return v.toLocaleString("da-DK", { minimumFractionDigits: d, maximumFractionDigits: d });
}
export const pct = (n) => (n == null || !Number.isFinite(Number(n)) ? "–" : `${n > 0 ? "+" : ""}${da(n, 2)} %`);
export const dir = (n) => (!Number.isFinite(Number(n)) || Number(n) === 0 ? "flat" : n > 0 ? "up" : "down");
export const keyOf = (s) => String(s || "").trim().toLowerCase();

/** Tilføj/fjern på listen (ingen dubletter uanset store/små bogstaver, højst MAX_WATCH). */
export function addWatch(list, sym) {
  const s = String(sym || "").trim().slice(0, 20);
  if (!s || /[<>"']/.test(s)) return list;
  return list.some((x) => keyOf(x) === keyOf(s)) ? list : [...list, s].slice(-MAX_WATCH);
}
export const removeWatch = (list, sym) => list.filter((x) => keyOf(x) !== keyOf(sym));

/** Lille kurve til en række (SVG-sti). */
export function sparkPath(values, w = 80, h = 26) {
  const v = (values || []).filter((x) => Number.isFinite(x));
  if (v.length < 2) return "";
  const lo = Math.min(...v), hi = Math.max(...v), span = hi - lo || 1;
  return v.map((y, i) => `${i ? "L" : "M"}${((i / (v.length - 1)) * w).toFixed(1)},${(h - 2 - ((y - lo) / span) * (h - 4)).toFixed(1)}`).join("");
}
export const sparkSvg = (values, cls = "") => { const d = sparkPath(values); return d ? `<svg class="iv-spark ${cls}" viewBox="0 0 80 26" preserveAspectRatio="none" aria-hidden="true"><path d="${d}"/></svg>` : `<span class="iv-spark"></span>`; };

/** Stor graf: punkter [[unix-sek, kurs], …]. Linje + flade, stiplet linje ved sidste lukning, høj/lav og tidsakse. */
export function chartSvg(points, { prev = null, range = "1mo", w = 640, h = 300, snit = null } = {}) {
  const p = (points || []).filter((x) => Array.isArray(x) && Number.isFinite(x[1]));
  if (p.length < 2) return `<div class="iv-empty">Ingen kurser for perioden.</div>`;
  const linjer = ["50", "200"].filter((k) => snit?.[k]?.length === p.length && snit[k].some(Number.isFinite)), sv = linjer.flatMap((k) => snit[k].filter(Number.isFinite));
  const ys = p.map((x) => x[1]), lo = Math.min(...ys, ...sv, prev ?? Infinity), hi = Math.max(...ys, ...sv, prev ?? -Infinity), span = hi - lo || 1;
  const padT = 20, padB = 30, X = (i) => (i / (p.length - 1)) * w, Y = (v) => padT + (1 - (v - lo) / span) * (h - padT - padB);
  const line = p.map((x, i) => `${i ? "L" : "M"}${X(i).toFixed(1)},${Y(x[1]).toFixed(1)}`).join("");
  const up = p.at(-1)[1] >= (prev ?? p[0][1]);
  const t = (s) => { const d = new Date(s * 1000); return range === "1d" ? d.toLocaleTimeString("da-DK", { hour: "2-digit", minute: "2-digit" }) : d.toLocaleDateString("da-DK", range === "5y" || range === "1y" ? { month: "short", year: "2-digit" } : { day: "numeric", month: "short" }); };
  const mid = p[Math.floor(p.length / 2)];
  return `<svg class="iv-chart ${up ? "up" : "down"}" viewBox="0 0 ${w} ${h}" role="img" aria-label="Kursgraf: fra ${da(p[0][1])} til ${da(p.at(-1)[1])}, høj ${da(Math.max(...ys))}, lav ${da(Math.min(...ys))}">
    <path class="area" d="${line}L${w},${h - padB}L0,${h - padB}Z"/>
    ${prev != null ? `<line class="prev" x1="0" x2="${w}" y1="${Y(prev).toFixed(1)}" y2="${Y(prev).toFixed(1)}"/>` : ""}
    ${linjer.map((k) => { let pen = false; return `<path class="snit s${k}" d="${snit[k].map((v, i) => { if (!Number.isFinite(v)) { pen = false; return ""; } const c = pen ? "L" : "M"; pen = true; return `${c}${X(i).toFixed(1)},${Y(v).toFixed(1)}`; }).join("")}"/>`; }).join("")}
    <path class="line" d="${line}"/>
    <circle class="dot" cx="${w - 3}" cy="${Y(p.at(-1)[1]).toFixed(1)}" r="3.5"/>
    <text x="4" y="15">${da(hi)}</text><text x="4" y="${h - padB - 4}">${da(lo)}</text>
    <text x="4" y="${h - 8}">${esc(t(p[0][0]))}</text><text x="${w / 2}" y="${h - 8}" text-anchor="middle">${esc(t(mid[0]))}</text><text x="${w - 4}" y="${h - 8}" text-anchor="end">${esc(t(p.at(-1)[0]))}</text>
  </svg>`;
}

/** Afkast i perioden ud fra grafens punkter. */
export function rangeReturn(points) {
  const p = (points || []).filter((x) => Number.isFinite(x?.[1]));
  return p.length < 2 || !p[0][1] ? null : Math.round((p.at(-1)[1] / p[0][1] - 1) * 10000) / 100;
}

/** Største bevægelser i dag (begge veje). */
export function moversOf(quotes, n = 5) {
  // Samme papir kan stå to gange (på listen som "btc" og i markedsoverblikket som "Bitcoin"): samme kurs og samme bevægelse = samme papir.
  const seen = new Set(), sig = (q) => `${q.kurs}|${q.aendring_pct}`;
  return (quotes || []).filter((q) => Number.isFinite(q.aendring_pct)).filter((q) => (seen.has(keyOf(q.key || q.symbol)) || (q.kurs != null && seen.has(sig(q))) ? false : (seen.add(keyOf(q.key || q.symbol)), seen.add(sig(q)), true)))
    .sort((a, b) => Math.abs(b.aendring_pct) - Math.abs(a.aendring_pct)).slice(0, n);
}

/** Valutakurser til kroner ud fra de hentede kurser (DKK=X = dollar i kroner, EURDKK=X = euro i kroner). */
export function fxRates(quotes) {
  const q = (s) => (quotes || []).find((x) => keyOf(x.symbol) === s)?.kurs;
  return { DKK: 1, USD: q("dkk=x") || null, EUR: q("eurdkk=x") || null, SEK: q("sekdkk=x") || null, NOK: q("nokdkk=x") || null, GBP: q("gbpdkk=x") || null };
}

export function normHolding(h = {}) {
  return { id: h.id || `h${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, sym: String(h.sym || "").trim().slice(0, 20), antal: toNum(h.antal), kurs: toNum(h.kurs), dato: h.dato || "" };
}

/** Beholdning: værdi, gevinst siden køb og dagens bevægelse – pr. papir (i papirets valuta) og samlet i kroner. */
export function portfolioValue(holdings, quotes, fx = fxRates(quotes)) {
  const by = Object.fromEntries((quotes || []).map((q) => [keyOf(q.symbol), q]));
  const rows = [], mangler = [];
  let vaerdi = 0, koeb = 0, dag = 0, medKoeb = 0, udenKoeb = 0;      // gevinst regnes KUN på papirer med købskurs – ellers tæller de andre som gratis
  for (const h of holdings || []) {
    const q = by[keyOf(h.sym)];
    if (!q?.kurs || !(h.antal > 0)) { rows.push({ ...h, navn: q?.navn || h.sym, mangler: true }); mangler.push(h.sym); continue; }
    const val = h.antal * q.kurs, cost = h.antal * (h.kurs || 0), rate = fx[q.valuta || "USD"];
    const dagV = Number.isFinite(q.aendring_pct) ? val - val / (1 + q.aendring_pct / 100) : 0;
    const row = { ...h, navn: q.navn || h.sym, valuta: q.valuta || "", nu: q.kurs, aendring_pct: q.aendring_pct, vaerdi: val, gevinst: h.kurs ? val - cost : null,
      gevinst_pct: h.kurs ? Math.round((q.kurs / h.kurs - 1) * 10000) / 100 : null, dag: dagV, vaerdi_dkk: rate ? val * rate : null };
    rows.push(row);
    if (rate) { vaerdi += val * rate; dag += dagV * rate; if (h.kurs > 0) { koeb += cost * rate; medKoeb += val * rate; } else udenKoeb++; } else mangler.push(`${h.sym} (${q.valuta || "ukendt valuta"})`);
  }
  for (const r of rows) r.andel_pct = r.vaerdi_dkk && vaerdi ? Math.round((r.vaerdi_dkk / vaerdi) * 1000) / 10 : null;
  return { rows, total: { vaerdi_dkk: vaerdi, koeb_dkk: koeb, gevinst_dkk: koeb ? medKoeb - koeb : null, gevinst_pct: koeb ? Math.round((medKoeb / koeb - 1) * 10000) / 100 : null, uden_koebskurs: udenKoeb,
    dag_dkk: dag, dag_pct: vaerdi - dag ? Math.round((dag / (vaerdi - dag)) * 10000) / 100 : null, stoerste_pct: Math.max(0, ...rows.map((r) => r.andel_pct || 0)) }, mangler };
}

/** Er børserne åbne? Normale åbningstider (helligdage er ikke med). now = Date. */
export function marketStatus(now = new Date()) {
  const part = (tz) => { const f = new Intl.DateTimeFormat("en-GB", { timeZone: tz, weekday: "short", hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(now);
    const g = (t) => f.find((x) => x.type === t)?.value; return { dag: g("weekday"), min: Number(g("hour")) * 60 + Number(g("minute")) }; };
  const open = (tz, fra, til) => { const p = part(tz); return !["Sat", "Sun"].includes(p.dag) && p.min >= fra && p.min < til; };
  return [{ navn: "København", aaben: open("Europe/Copenhagen", 9 * 60, 17 * 60) }, { navn: "USA", aaben: open("America/New_York", 9 * 60 + 30, 16 * 60) }, { navn: "Krypto", aaben: true }];
}

/** "for 2 min siden" ud fra et unix-tidspunkt i sekunder. */
export function ago(tid, now = Date.now()) {
  if (!tid) return "";
  const s = Math.max(0, Math.round(now / 1000 - tid));
  return s < 90 ? "lige nu" : s < 3600 ? `for ${Math.round(s / 60)} min siden` : s < 86400 ? `for ${Math.round(s / 3600)} t siden` : `for ${Math.round(s / 86400)} d siden`;
}

/** Hvad siden skal hente kurser for: listen + beholdningen + de valutaer, beholdningen skal regnes om fra. */
export function symbolsToFetch(watch, holdings) {
  const out = [...(watch || []), ...(holdings || []).map((h) => h.sym)].filter(Boolean);
  const seen = new Set(), uniq = out.filter((s) => !seen.has(keyOf(s)) && seen.add(keyOf(s)));
  if (!(holdings || []).length) return uniq.slice(0, 30);
  // Serveren tager højst 30. Er der flere, ryger de sidste fra listen ud – aldrig beholdningen eller valutaen, for så bliver summen forkert.
  const fx = ["DKK=X", "EURDKK=X"], ejer = new Set(holdings.map((h) => keyOf(h.sym)));
  let plads = 30 - fx.length - uniq.filter((s) => ejer.has(keyOf(s))).length;
  return [...uniq.filter((s) => ejer.has(keyOf(s)) || plads-- > 0).slice(0, 30 - fx.length), ...fx];
}

/** Det, der synkroniseres til serveren, så den kan sende besked om store bevægelser, når appen er lukket. */
export const syncDoc = (settings) => ({ id: "invest", watch: (settings.trader?.watch || []).slice(0, MAX_WATCH), holdings: (settings.invest?.holdings || []).map((h) => ({ id: h.id, sym: h.sym, antal: h.antal, kurs: h.kurs, dato: h.dato || "" })),
  graense_aktie: settings.invest?.graense_aktie || 3, graense_krypto: settings.invest?.graense_krypto || 6,
  maal: settings.invest?.maal || {}, maalIndskud: settings.invest?.maalIndskud || 0, opspar: settings.invest?.opspar || {} });

/** Flet to enheders investering uden at miste noget: beholdning og liste lægges sammen, resten tages fra `foerst`, hvis den har noget.
 *  Et papir, der er slettet på én enhed, mens den anden også er ændret, kommer derfor tilbage – hellere det end at det forsvinder. */
export function combineInvest(foerst = {}, anden = {}) {
  const fyldt = (v) => v != null && !(typeof v === "object" && !Object.keys(v).length), ids = new Set((foerst.holdings || []).map((h) => h.id));
  const std = anden.holdings?.length ? [] : DEFAULT_WATCH.map(keyOf);        // en urørt ny enhed skal ikke lægge standardlisten oven i din egen
  const out = { ...anden, ...foerst, holdings: [...(foerst.holdings || []), ...(anden.holdings || []).filter((h) => !ids.has(h.id))] };
  out.watch = [...(foerst.watch || [])];
  for (const w of anden.watch || []) if (!std.includes(keyOf(w))) out.watch = out.watch.length < MAX_WATCH ? addWatch(out.watch, w) : out.watch;
  if (!out.watch.length) out.watch = [...(anden.watch || [])];
  for (const k of ["maal", "opspar"]) if (!fyldt(foerst[k]) && fyldt(anden[k])) out[k] = anden[k];
  if (!foerst.maalIndskud) out.maalIndskud = anden.maalIndskud || 0;
  return out;
}
