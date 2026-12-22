// Investering – ekstra værktøjer (rene funktioner, testes i node):
// import af beholdning fra Nordnet/Saxo/regneark, fordeling af beholdningen, kommende regnskaber og sammenligning af papirer.
// Ingen ordrer og ingen anbefalinger – kun overblik over det, du selv har valgt at følge.

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const low = (s) => String(s ?? "").trim().toLowerCase();

/** Tal fra en fil: "1.234,56" (dansk), "1,234.56" (engelsk), "12 500", "412,5", "−3". Det SIDSTE skilletegn er decimaltegnet, når begge findes. */
export function num(v) {
  let s = String(v ?? "").replace(/[\s\u00a0']/g, "").replace(/[−–]/g, "-").replace(/[^\d.,-]/g, "");
  if (!s || !/\d/.test(s)) return 0;
  const dot = s.lastIndexOf("."), com = s.lastIndexOf(",");
  if (dot >= 0 && com >= 0) s = com > dot ? s.replace(/\./g, "").replace(",", ".") : s.replace(/,/g, "");
  else if (com >= 0) s = /^-?\d{1,3}(,\d{3})+$/.test(s) ? s.replace(/,/g, "") : s.replace(",", ".");
  else if (/^-?\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, "");
  const n = Number(s);
  return Number.isFinite(n) ? n : 0;
}

/** Del én linje efter skilletegn, med respekt for "anførselstegn". */
export function splitLine(line, sep) {
  const out = []; let cur = "", q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') { if (q && line[i + 1] === '"') { cur += '"'; i++; } else q = !q; }
    else if (c === sep && !q) { out.push(cur); cur = ""; }
    else cur += c;
  }
  out.push(cur);
  return out.map((x) => x.trim());
}

const COLS = {
  navn: ["navn", "name", "instrument", "værdipapir", "værdipapirer", "vaerdipapir", "papir", "produkt", "product", "beskrivelse", "description"],
  symbol: ["symbol", "ticker", "kortnavn", "tickersymbol", "instrumentsymbol"],
  antal: ["antal", "quantity", "mængde", "maengde", "stk", "stk.", "beholdning", "antal stk", "antal/pålydende", "units", "shares", "qty"],
  kurs: ["gak", "gennemsnitlig anskaffelseskurs", "gns. anskaffelseskurs", "anskaffelseskurs", "købskurs", "koebskurs", "åbningskurs", "aabningskurs", "snitkurs", "gennemsnitskurs", "average price", "avg price", "avg. price", "open price", "cost price", "kostpris"],
  valuta: ["valuta", "currency", "ccy"],
  isin: ["isin"],
};
const BOERS = { xcse: ".CO", xsto: ".ST", xhel: ".HE", xosl: ".OL", xetr: ".DE", xfra: ".F", xlon: ".L", xpar: ".PA", xams: ".AS", xswx: ".SW", xnas: "", xnys: "", arcx: "", bats: "", xase: "" };
// De danske navne, serveren kender i forvejen (markets.DK) – resten skal brugeren selv bekræfte.
const DK_NAVNE = [["novo nordisk", "novo"], ["novo", "novo"], ["a.p. møller", "mærsk"], ["møller - mærsk", "mærsk"], ["mærsk", "mærsk"], ["maersk", "mærsk"], ["dsv", "dsv"], ["vestas", "vestas"], ["carlsberg", "carlsberg"],
  ["ørsted", "ørsted"], ["orsted", "ørsted"], ["danske bank", "danske bank"], ["coloplast", "coloplast"], ["genmab", "genmab"], ["pandora", "pandora"], ["demant", "demant"], ["tryg", "tryg"], ["novonesis", "novonesis"]];
const KRYPTO = { bitcoin: "btc", ethereum: "eth", solana: "sol" };

/** Find det symbol, Jarvis kan slå op, ud fra en række fra filen. sikker = false betyder: bed brugeren tjekke det. */
export function symbolFor({ symbol = "", navn = "", isin = "" } = {}) {
  const s = String(symbol).trim();
  const saxo = s.match(/^([A-Za-z0-9_.\-]+):([a-z]{4})$/i);                         // Saxo: NOVOb:xcse, NVDA:xnas
  if (saxo) {
    const ex = low(saxo[2]); let t = saxo[1].replace(/_/g, "-");
    if (ex in BOERS) { if (BOERS[ex] && /[a-z]$/.test(t) && !t.includes("-")) t = `${t.slice(0, -1)}-${t.slice(-1)}`; return { sym: `${t.toUpperCase()}${BOERS[ex]}`, sikker: true }; }
    return { sym: t.toUpperCase(), sikker: false };
  }
  if (/^[A-Za-z0-9^=.\-]{1,12}$/.test(s) && !/^\d+$/.test(s)) return { sym: s.toUpperCase().replace(/\s+/g, "-"), sikker: !/^[A-Z]{2}\d/.test(s.toUpperCase()) };
  const n = low(navn);
  if (KRYPTO[n]) return { sym: KRYPTO[n], sikker: true };
  const dk = DK_NAVNE.find(([k]) => n.includes(k));
  if (dk && (!isin || /^DK/i.test(isin))) return { sym: dk[1], sikker: true };
  if (/^[A-Z]{1,5}$/.test(String(navn).trim())) return { sym: String(navn).trim(), sikker: false };
  return { sym: String(navn).trim().slice(0, 20), sikker: false };
}

/**
 * Læs en beholdning fra tekst: CSV/TSV fra Nordnet, Saxo eller et regneark – eller linjer som "10 NVDA 100".
 * → { rows: [{ sym, navn, antal, kurs, valuta, sikker }], sprunget, kolonner }
 */
export function parseHoldings(text) {
  const lines = String(text || "").replace(/^\uFEFF/, "").split(/\r?\n/).map((l) => l.replace(/\u0000/g, "")).filter((l) => l.trim());
  if (!lines.length) return { rows: [], sprunget: 0, kolonner: null };
  const count = (c) => lines.slice(0, 5).reduce((s, l) => s + splitLine(l, c).length - 1, 0);
  const sep = ["\t", ";", ","].map((c) => [c, count(c)]).sort((a, b) => b[1] - a[1])[0];
  const find = (head, keys) => head.findIndex((h) => keys.includes(low(h).replace(/[()*:]/g, "").trim()));
  let hi = -1, map = null;
  if (sep[1] > 0) for (let i = 0; i < Math.min(lines.length, 8) && hi < 0; i++) {
    const head = splitLine(lines[i], sep[0]);
    const m = Object.fromEntries(Object.entries(COLS).map(([k, keys]) => [k, find(head, keys)]));
    if (m.antal >= 0 && (m.navn >= 0 || m.symbol >= 0)) { hi = i; map = m; }
  }
  const rows = []; let sprunget = 0;
  const push = (r) => {
    const antal = num(r.antal);
    if (!(antal > 0) || !(r.symbol || r.navn)) { sprunget++; return; }
    if (/^(i alt|total|sum|kontant|cash|saldo)/i.test(String(r.navn || r.symbol).trim())) { sprunget++; return; }
    const { sym, sikker } = symbolFor(r);
    if (!sym) { sprunget++; return; }
    const old = rows.find((x) => low(x.sym) === low(sym));
    const kurs = Math.abs(num(r.kurs));
    if (old) { const tot = old.antal + antal; old.kurs = old.kurs && kurs ? Math.round(((old.kurs * old.antal + kurs * antal) / tot) * 10000) / 10000 : old.kurs || kurs; old.antal = tot; return; }
    rows.push({ sym, navn: String(r.navn || r.symbol).trim().slice(0, 60), antal, kurs, valuta: String(r.valuta || "").trim().toUpperCase().slice(0, 3), sikker });
  };
  if (map) {
    for (const l of lines.slice(hi + 1)) { const c = splitLine(l, sep[0]); push(Object.fromEntries(Object.entries(map).map(([k, i]) => [k, i >= 0 ? c[i] ?? "" : ""]))); }
    return { rows: rows.slice(0, 60), sprunget, kolonner: Object.fromEntries(Object.entries(map).filter(([, i]) => i >= 0)) };
  }
  // Fri tekst: "10 NVDA 100", "NVDA 10 stk à 100", "0,5 btc"
  for (const l of lines) {
    const a = l.match(/^\s*([\d.,]+)\s*(?:stk\.?|x)?\s+([A-Za-zÆØÅæøå^][\wÆØÅæøå.\-^= ]{0,24}?)(?:\s+(?:à|a|@|til|kurs)?\s*([\d.,]+))?\s*$/);
    const b = l.match(/^\s*([A-Za-zÆØÅæøå^][\wÆØÅæøå.\-^=]{0,19})\s*[:;,]?\s+([\d.,]+)\s*(?:stk\.?)?(?:\s+(?:à|a|@|til|kurs)?\s*([\d.,]+))?\s*$/);
    if (a) push({ symbol: a[2].trim(), navn: a[2].trim(), antal: a[1], kurs: a[3] || "" });
    else if (b) push({ symbol: b[1], navn: b[1], antal: b[2], kurs: b[3] || "" });
    else sprunget++;
  }
  return { rows: rows.slice(0, 60), sprunget, kolonner: null };
}

/** Læg importerede rækker oven i beholdningen: samme symbol lægges sammen (vægtet købskurs), nye tilføjes. */
export function mergeHoldings(holdings, rows) {
  const out = (holdings || []).map((h) => ({ ...h })); let nye = 0, opdateret = 0;
  for (const r of rows || []) {
    if (!r.sym || !(r.antal > 0)) continue;
    const old = out.find((h) => low(h.sym) === low(r.sym));
    if (old) { const tot = old.antal + r.antal; old.kurs = old.kurs && r.kurs ? Math.round(((old.kurs * old.antal + r.kurs * r.antal) / tot) * 10000) / 10000 : old.kurs || r.kurs || 0; old.antal = tot; opdateret++; }
    else { out.push({ id: `h${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, sym: String(r.sym).slice(0, 20), antal: r.antal, kurs: r.kurs || 0, dato: "" }); nye++; }
  }
  return { holdings: out, nye, opdateret };
}

/** Fordeling af beholdningen i kroner: pr. papir (de største, resten samlet) og pr. valuta. rows = portfolioValue(...).rows */
export function allocation(rows, max = 6) {
  const ok = (rows || []).filter((r) => r.vaerdi_dkk > 0), total = ok.reduce((s, r) => s + r.vaerdi_dkk, 0);
  if (!total) return { total: 0, papirer: [], valuta: [], top3_pct: 0 };
  const p = (v) => Math.round((v / total) * 1000) / 10;
  const sorted = [...ok].sort((a, b) => b.vaerdi_dkk - a.vaerdi_dkk);
  const papirer = sorted.slice(0, max).map((r) => ({ navn: r.navn || r.sym, sym: r.sym, vaerdi_dkk: r.vaerdi_dkk, pct: p(r.vaerdi_dkk) }));
  const rest = sorted.slice(max).reduce((s, r) => s + r.vaerdi_dkk, 0);
  if (rest > 0) papirer.push({ navn: `${sorted.length - max} andre`, sym: "", vaerdi_dkk: rest, pct: p(rest) });
  const by = {}; for (const r of ok) by[r.valuta || "?"] = (by[r.valuta || "?"] || 0) + r.vaerdi_dkk;
  const valuta = Object.entries(by).sort((a, b) => b[1] - a[1]).map(([k, v]) => ({ navn: k, vaerdi_dkk: v, pct: p(v) }));
  return { total, papirer, valuta, top3_pct: Math.round(sorted.slice(0, 3).reduce((s, r) => s + r.vaerdi_dkk, 0) / total * 1000) / 10 };
}

/** Kommende regnskaber, nærmeste først. items = [{ sym, navn, dato: "ÅÅÅÅ-MM-DD" }] */
export function earningsList(items, today = new Date()) {
  const t0 = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  return (items || []).filter((x) => /^\d{4}-\d{2}-\d{2}$/.test(x.dato || "")).map((x) => ({ ...x, dage: Math.round((Date.parse(`${x.dato}T00:00:00Z`) - t0) / 864e5) }))
    .filter((x) => x.dage >= 0 && x.dage <= 120).sort((a, b) => a.dage - b.dage);
}
export const inDays = (d) => (d === 0 ? "i dag" : d === 1 ? "i morgen" : d < 14 ? `om ${d} dage` : `om ${Math.round(d / 7)} uger`);
export const daDate = (iso) => { const d = new Date(`${iso}T12:00:00Z`); return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString("da-DK", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }); };

/** Gør kursforløb sammenlignelige: procent siden periodens start. charts = [{ sym, navn, punkter: [[unix, kurs], …] }] */
export function compareSeries(charts) {
  return (charts || []).map((c) => {
    const p = (c.punkter || []).filter((x) => Array.isArray(x) && Number.isFinite(x[1]) && x[1] > 0);
    if (p.length < 2) return null;
    const base = p[0][1];
    return { sym: c.sym, navn: c.navn || c.sym, ci: c.ci, punkter: p.map(([t, v]) => [t, Math.round((v / base - 1) * 10000) / 100]), slut: Math.round((p.at(-1)[1] / base - 1) * 10000) / 100 };
  }).filter(Boolean);
}

/** Graf med flere papirer i procent siden start. Farver via klasserne c0–c3. */
export function compareSvg(series, { w = 640, h = 260 } = {}) {
  const s = (series || []).filter((x) => x.punkter?.length > 1);
  if (!s.length) return `<div class="iv-empty">Ingen kurser at sammenligne.</div>`;
  const all = s.flatMap((x) => x.punkter), t0 = Math.min(...all.map((p) => p[0])), t1 = Math.max(...all.map((p) => p[0]));
  const lo = Math.min(0, ...all.map((p) => p[1])), hi = Math.max(0, ...all.map((p) => p[1])), span = hi - lo || 1, padT = 14, padB = 22;
  const X = (t) => ((t - t0) / (t1 - t0 || 1)) * w, Y = (v) => padT + (1 - (v - lo) / span) * (h - padT - padB);
  const f = (v) => `${v > 0 ? "+" : ""}${v.toLocaleString("da-DK", { maximumFractionDigits: 0 })} %`;
  const d = (ms) => new Date(ms * 1000).toLocaleDateString("da-DK", { day: "numeric", month: "short", year: t1 - t0 > 200 * 86400 ? "2-digit" : undefined });
  return `<svg class="ivp-cmp" viewBox="0 0 ${w} ${h}" role="img" aria-label="Sammenligning i procent siden periodens start: ${esc(s.map((x) => `${x.navn} ${f(x.slut)}`).join(", "))}">
    <line class="zero" x1="0" x2="${w}" y1="${Y(0).toFixed(1)}" y2="${Y(0).toFixed(1)}"/>
    ${s.map((x, i) => `<path class="c${(x.ci ?? i) % 4}" d="${x.punkter.map((p, j) => `${j ? "L" : "M"}${X(p[0]).toFixed(1)},${Y(p[1]).toFixed(1)}`).join("")}"/>`).join("")}
    <text x="4" y="11">${esc(f(hi))}</text><text x="4" y="${h - padB - 3}">${esc(f(lo))}</text>
    <text x="4" y="${h - 6}">${esc(d(t0))}</text><text x="${w - 4}" y="${h - 6}" text-anchor="end">${esc(d(t1))}</text></svg>`;
}
