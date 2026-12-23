// Siden "Investering": markedet lige nu, din liste, din beholdning, signaler, nyheder og en side pr. papir med graf.
// Opdaterer selv hvert minut, mens siden er åben. Lægger ingen ordrer – beslutningen er din.
import { $, esc, save, state, toast } from "./core.js";
import { api, isConnected } from "./account.js";
import { FORBEHOLD, RANGES, addWatch, ago, chartSvg, da, dir, keyOf, marketStatus, moversOf, normHolding, pct, portfolioValue, rangeReturn, removeWatch, sparkSvg, symbolsToFetch, toNum } from "./invest.js";
import { averagesText, bySymbol, normPlan, savingsHtml, targetHtml } from "./invest-plan.js";
import { budHtml, budTeaser, checkup, checkupHtml, digestHtml, regimeHtml, thesisHtml, filterNews, heatHtml, pickRecord, priceMap, riskHtml, scoreBadge, scoreBlock, sinceLast, snapshotPicks, snapshotValue, valueHistHtml } from "./invest-bud.js";
import { DEFAULT_WATCH } from "./trader.js";
import { mergeHoldings } from "./invest-plus.js";
import { mountPlus } from "./invest-plus-ui.js";

const srv = { get: (p) => api(p), post: (p, body) => api(p, { method: "POST", body }) };
const T = () => { const t = (state.settings.trader ||= {}); t.watch ||= [...DEFAULT_WATCH]; t.alerts ||= []; return t; };
const I = () => { const i = (state.settings.invest ||= {}); i.holdings ||= []; return i; };
const persist = () => save("settings");

let root = null, timer = null, busy = false;
let D = { over: [], kurser: [], news: [], brief: null, at: 0, fejl: "", realtid: false };
let detail = null;        // { sym, range, chart, an, fund, loading }
let scan = null, adding = false;
const TABS = [["overblik", "Overblik"], ["bud", "Jarvis' bud"], ["mine", "Mine papirer"], ["nyheder", "Nyheder"], ["plan", "Plan"]];
let tab = "overblik", newsFilter = "alle";
let budFilter = { klasse: "alle", risiko: "alle" };
let R = { res: null, busy: false, fejl: "", hvis: null };
let G = { res: null, at: 0, busy: false };                       // dagens temaer i nyhederne
async function loadDigest() {
  if (G.busy || (G.res && Date.now() - G.at < 30 * 60e3)) return;
  G.busy = true;
  try { G = { res: await srv.get("/api/markets/digest"), at: Date.now(), busy: false }; paint(); } catch { G.busy = false; G.at = Date.now(); }
}                    // risiko i beholdningen
let B = { res: null, busy: false, fejl: "", at: 0 };          // Jarvis' bud (målt rangliste fra serveren)
const anCache = new Map();

const qOf = (sym) => D.kurser.find((q) => keyOf(q.symbol) === keyOf(sym));
const chg = (n) => `<span class="iv-chg ${dir(n)}">${pct(n)}</span>`;

async function load({ brief = false } = {}) {
  if (!isConnected() || busy) return;
  busy = true; paintStatus();
  const t = T(), i = I(), syms = symbolsToFetch(t.watch, i.holdings);
  const [over, kurser, news] = await Promise.allSettled([
    srv.get("/api/markets/overview"),
    syms.length ? srv.get(`/api/markets/quotes?symbols=${encodeURIComponent(syms.join(","))}`) : Promise.resolve({ kurser: [] }),
    !D.news.length || Date.now() - (D.newsAt || 0) > 5 * 60e3 ? srv.get("/api/markets/news?limit=30") : Promise.resolve(null),
  ]);
  if (over.status === "fulfilled") D.over = over.value.kurser || [];
  if (kurser.status === "fulfilled") { D.kurser = kurser.value.kurser || []; D.realtid = !!kurser.value.realtid_usa; }
  if (kurser.status === "fulfilled" && i.holdings.length) {                    // værdi over tid: ét tal pr. dag, kun når alle papirer har kurs
    const pv = portfolioValue(i.holdings, D.kurser);
    if (!pv.mangler.length && pv.rows.every((r) => !r.mangler)) { const ny = snapshotValue(i.vaerdi || [], pv.total.vaerdi_dkk); if (ny !== (i.vaerdi || [])) { i.vaerdi = ny; persist(); } }
  }
  if (news.status === "fulfilled" && news.value) { D.news = news.value.nyheder || []; D.newsAt = Date.now(); }
  D.fejl = over.status === "rejected" && kurser.status === "rejected" ? "Datakilderne svarer ikke lige nu – viser de seneste tal." : "";
  if (over.status === "fulfilled" || kurser.status === "fulfilled") D.at = Date.now();
  // Husk kurserne til forsidens kort og kursalarmerne
  const last = Object.fromEntries(D.kurser.filter((q) => q.kurs && q.key).map((q) => [q.key, q.kurs]));
  if (Object.keys(last).length) { t.last = { ...(t.last || {}), ...last }; t.lastAt = new Date().toISOString(); persist(); }
  busy = false;
  paint();
  if (brief || !D.brief || Date.now() / 1000 - (D.brief.tid || 0) > 20 * 60) loadBrief();
}

async function loadBrief() {
  if (D.briefBusy) return; D.briefBusy = true;
  try { D.brief = await srv.get(`/api/markets/brief?symbols=${encodeURIComponent(T().watch.slice(0, 12).join(","))}`); } catch { /* overblikket er valgfrit */ }
  D.briefBusy = false; paint();
}

/** Jarvis' bud: hentes første gang Overblik eller Bud vises, og igen efter 30 minutter. Dagens fem øverste gemmes til regnskabet. */
async function loadIdeas(force = false) {
  if (!isConnected() || B.busy || (!force && B.res && Date.now() - B.at < 30 * 60e3)) return;
  B.busy = true; B.fejl = ""; if (force) B.res = null; paint();
  try {
    B.res = await srv.get(`/api/markets/ideas?symbols=${encodeURIComponent(T().watch.slice(0, 12).join(","))}`); B.at = Date.now();
    const i = I(), før = (i.bud || []).length; i.bud = snapshotPicks(i.bud || [], B.res); if (i.bud.length !== før) persist();
  } catch (e) { B.fejl = e?.message || "Kunne ikke måle markedet lige nu – prøv igen om lidt."; }
  B.busy = false; paint();
}

async function openDetail(sym, range = "1mo") {
  detail = { sym, range, chart: null, an: anCache.get(keyOf(sym))?.data || null, fund: null, loading: true };
  paint(true); root?.scrollIntoView?.({ block: "start" });
  const cur = detail;
  const need = !cur.an || Date.now() - anCache.get(keyOf(sym)).t > 10 * 60e3;
  const [c, a, f] = await Promise.allSettled([
    srv.get(`/api/markets/chart?${new URLSearchParams({ symbol: sym, range })}`),
    need ? srv.get(`/api/markets/analyze?${new URLSearchParams({ symbol: sym, type: "" })}`) : Promise.resolve(cur.an),
    srv.get(`/api/markets/fundamentals?${new URLSearchParams({ symbol: sym })}`),
  ]);
  if (detail !== cur) return;
  cur.chart = c.status === "fulfilled" ? c.value : null;
  if (a.status === "fulfilled" && a.value) { cur.an = a.value; anCache.set(keyOf(sym), { t: Date.now(), data: a.value }); }
  cur.fund = f.status === "fulfilled" ? f.value : null;
  cur.fejl = c.status === "rejected" ? (c.reason?.message || "Kunne ikke hente grafen") : "";
  cur.loading = false; paint();
}

async function setRange(range) {
  if (!detail) return;
  detail.range = range; detail.chartBusy = true; paint();
  const cur = detail;
  try { cur.chart = await srv.get(`/api/markets/chart?${new URLSearchParams({ symbol: cur.sym, range })}`); cur.fejl = ""; } catch (e) { cur.fejl = e?.message || "Kunne ikke hente grafen"; }
  cur.chartBusy = false; if (detail === cur) paint();
}

async function runScan() {
  scan = { busy: true }; paint();
  try { const TR = await import("./trader.js"); const r = await TR.tradeScan({ gem: false }, srv); scan = { html: r.html || "", text: r.text || "", ok: r.ok }; }
  catch { scan = { text: "Kunne ikke scanne lige nu – prøv igen om lidt.", ok: false }; }
  paint();
}

// ---------------- Visning ----------------
function paintStatus() { const el = root && $("#ivStatus", root); if (el) el.textContent = busy ? "Opdaterer …" : D.at ? `Opdateret ${new Date(D.at).toLocaleTimeString("da-DK", { hour: "2-digit", minute: "2-digit", second: "2-digit" })}` : ""; }

const tile = (q) => `<button type="button" class="iv-tile ${dir(q.aendring_pct)}" data-open="${esc(q.symbol)}"><span class="iv-tn">${esc(q.navn || q.symbol)}</span>
  <b>${q.fejl ? "–" : da(q.kurs)}</b>${chg(q.aendring_pct)}${sparkSvg(q.spark, dir(q.aendring_pct))}</button>`;

const row = (q, extra = "") => `<li class="iv-row"><button type="button" class="iv-rowb" data-open="${esc(q.symbol)}">
  <span class="iv-name"><b>${esc(q.navn || q.symbol)} ${scoreBadge(B.res, q.symbol)}</b><small>${esc(q.symbol)}${q.valuta ? ` · ${esc(q.valuta)}` : ""}${q.lukkekurs ? " · lukkekurs" : ""}</small></span>
  ${sparkSvg(q.spark, dir(q.aendring_pct))}
  <span class="iv-px"><b>${q.fejl ? "–" : da(q.kurs)}</b>${q.fejl ? `<small class="muted">ingen kurs</small>` : chg(q.aendring_pct)}</span></button>${extra}</li>`;

function briefHtml() {
  const b = D.brief;
  if (!b) return `<div class="card iv-brief"><h3>Sådan bevæger markedet sig</h3><p class="muted">${D.briefBusy ? "Læser kurser og overskrifter …" : "Henter overblik …"}</p></div>`;
  return `<div class="card iv-brief"><h3>Sådan bevæger markedet sig</h3><p>${esc(b.overblik || "Intet overblik lige nu.")}</p>
    ${b.hold_oeje?.length ? `<ul>${b.hold_oeje.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : ""}
    <p class="muted iv-small">${b.metode === "AI" ? "AI-overblik ud fra de viste kurser og overskrifter" : "Ud fra kurserne"} · ${esc(ago(b.tid))} · <a href="#" data-act="brief">Opdater</a></p></div>`;
}

function portfolioHtml() {
  const i = I(), pv = portfolioValue(i.holdings, D.kurser), tot = pv.total;
  const form = adding ? `<form class="iv-form" data-form="hold"><input name="sym" placeholder="Symbol, fx NVDA, novo, btc" required aria-label="Symbol"/><input name="antal" inputmode="decimal" placeholder="Antal" required aria-label="Antal"/>
    <input name="kurs" inputmode="decimal" placeholder="Købskurs (valgfri)" aria-label="Købskurs"/><button class="btn sm">Gem</button><button type="button" class="btn ghost sm" data-act="add-cancel">Fortryd</button></form>` : "";
  if (!i.holdings.length) return `<div class="card"><h3>Min beholdning</h3><p class="muted">Skriv det, du ejer, så regner Jarvis værdi, gevinst og dagens bevægelse – og giver besked ved store udsving.</p>${form || `<button type="button" class="btn sub sm" data-act="add">Tilføj papir eller mønt</button>`}</div>`;
  return `<div class="card"><h3>Min beholdning</h3>
    <div class="iv-hero"><div><b>${da(tot.vaerdi_dkk, 0)} kr</b><small>værdi i alt</small></div>
      <div class="${dir(tot.dag_dkk)}"><b>${tot.dag_dkk >= 0 ? "+" : ""}${da(tot.dag_dkk, 0)} kr</b><small>i dag (${pct(tot.dag_pct)})</small></div>
      ${tot.gevinst_dkk != null ? `<div class="${dir(tot.gevinst_dkk)}"><b>${tot.gevinst_dkk >= 0 ? "+" : ""}${da(tot.gevinst_dkk, 0)} kr</b><small>siden køb (${pct(tot.gevinst_pct)})</small></div>` : ""}</div>
    ${tot.stoerste_pct >= 40 && pv.rows.length > 1 ? `<p class="iv-note">Ét papir fylder ${da(tot.stoerste_pct, 0)} % af beholdningen – udsving i det slår hårdt igennem.</p>` : ""}
    <ul class="iv-list">${pv.rows.map((r) => `<li class="iv-row"><button type="button" class="iv-rowb" data-open="${esc(r.sym)}"><span class="iv-name"><b>${esc(r.navn)}</b><small>${da(r.antal, r.antal % 1 ? 4 : 0)} stk${r.kurs ? ` · købt ${da(r.kurs)}` : ""}${r.andel_pct != null ? ` · ${da(r.andel_pct, 0)} %` : ""}</small></span>
      <span class="iv-px">${r.mangler ? `<small class="muted">ingen kurs</small>` : `<b>${da(r.vaerdi)} ${esc(r.valuta)}</b>${r.gevinst_pct != null ? chg(r.gevinst_pct) : chg(r.aendring_pct)}`}</span></button>
      <button type="button" class="x" data-del-hold="${esc(r.id)}" aria-label="Fjern ${esc(r.navn)} fra beholdningen">✕</button></li>`).join("")}</ul>
    ${tot.uden_koebskurs && tot.gevinst_dkk != null ? `<p class="muted iv-small">"Siden køb" er uden ${tot.uden_koebskurs} papir${tot.uden_koebskurs > 1 ? "er" : ""}, hvor du ikke har skrevet en købskurs.</p>` : ""}
    ${pv.mangler.length ? `<p class="muted iv-small">Ikke med i summen: ${pv.mangler.map(esc).join(", ")}.</p>` : ""}
    ${form || `<button type="button" class="btn sub sm" data-act="add">Tilføj</button>`}</div>`;
}

function listHtml() {
  const t = T(), qs = t.watch.map((s) => qOf(s) || { symbol: s, navn: s, fejl: D.at ? "ingen kurs" : "" });
  return `<div class="card"><h3>Min liste</h3>
    <ul class="iv-list">${qs.map((q) => row(q, `<button type="button" class="x" data-del-watch="${esc(q.symbol)}" aria-label="Fjern ${esc(q.navn || q.symbol)} fra listen">✕</button>`)).join("") || `<li class="muted">Listen er tom.</li>`}</ul>
    <form class="iv-form" data-form="watch"><input name="sym" placeholder="Tilføj: NVDA, novo, vestas, btc …" required aria-label="Tilføj symbol til listen"/><button class="btn sub sm">Tilføj</button></form></div>`;
}

function moversHtml() {
  const m = moversOf([...D.kurser.filter((q) => !/=x$/i.test(q.symbol)), ...D.over.filter((q) => !D.kurser.some((k) => k.key === q.key))], 5);
  if (!m.length) return "";
  return `<div class="card"><h3>Største bevægelser i dag</h3><ul class="iv-list">${m.map((q) => row(q)).join("")}</ul></div>`;
}

/** Risiko i beholdningen: regnes først, når du trykker (et års kurser pr. papir). */
function riskCard() {
  const pv = portfolioValue(I().holdings, D.kurser), rows = pv.rows.filter((r) => r.vaerdi_dkk > 0);
  if (!rows.length) return "";
  const navne = Object.fromEntries(rows.map((r) => [keyOf(r.sym), r.navn]));
  return `${R.res ? checkupHtml(checkup(R.res, B.res, navne)) : ""}${R.res ? riskHtml(R.res, navne, rows.reduce((a, r) => a + r.vaerdi_dkk, 0), R.hvis) : `<div class="card"><h3>Risiko i min beholdning</h3><p class="muted iv-small">Se hvor meget beholdningen svinger, hvad en dårlig dag koster, hvilke papirer der står for risikoen, og om de følges ad.</p>${R.fejl ? `<p class="iv-note">${esc(R.fejl)}</p>` : ""}</div>`}
    <button type="button" class="btn sub sm iv-more" data-act="risk" ${R.busy ? "disabled" : ""}>${R.busy ? "Regner …" : R.res ? "Regn risikoen igen" : "Mål risikoen"}</button>`;
}

async function loadRisk() {
  const pv = portfolioValue(I().holdings, D.kurser), pos = pv.rows.filter((r) => r.vaerdi_dkk > 0).map((r) => ({ sym: r.sym, vaerdi: Math.round(r.vaerdi_dkk) }));
  if (!pos.length || R.busy) return;
  R = { res: R.res, busy: true, fejl: "", hvis: null }; paint(true);
  try { R = { res: await srv.post("/api/markets/risk", { positioner: pos }), busy: false, fejl: "", hvis: null }; } catch (e) { R = { res: null, busy: false, fejl: e?.message || "Kunne ikke regne risikoen lige nu.", hvis: null }; }
  paint();
}

const thesisCache = new Map();
async function loadThesis() {
  const d = detail; if (!d || d.thesisBusy) return;
  const hit = thesisCache.get(keyOf(d.sym)); if (hit) { d.thesis = hit; return void paint(true); }
  d.thesisBusy = true; d.thesisFejl = ""; paint(true);
  try { d.thesis = await srv.get(`/api/markets/thesis?symbol=${encodeURIComponent(d.sym)}`); thesisCache.set(keyOf(d.sym), d.thesis); } catch (e) { d.thesisFejl = e?.message || "Kunne ikke lave analysen lige nu."; }
  d.thesisBusy = false; if (detail === d) paint(true);
}

/** Hvad nu hvis: samme beregning med et tænkt køb lagt oveni. Intet gemmes, og der handles ikke. */
async function loadWhatIf(sym, kr) {
  const pv = portfolioValue(I().holdings, D.kurser), pos = pv.rows.filter((r) => r.vaerdi_dkk > 0).map((r) => ({ sym: r.sym, vaerdi: Math.round(r.vaerdi_dkk) }));
  if (!R.res || !pos.length || R.hvis?.busy) return;
  const k = pos.findIndex((p) => keyOf(p.sym) === keyOf(sym));
  const ny = k >= 0 ? pos.map((p, i) => (i === k ? { ...p, vaerdi: p.vaerdi + kr } : p)) : [...pos, { sym, vaerdi: kr }];
  R.hvis = { sym, kr, busy: true }; paint(true);
  try {
    const efter = await srv.post("/api/markets/risk", { positioner: ny });
    R.hvis = efter.mangler?.some((m) => keyOf(m) === keyOf(sym)) ? { sym, kr, fejl: `Der var ikke kurser nok til ${sym} – tjek symbolet.` } : { sym, kr, efter };
  } catch (e) { R.hvis = { sym, kr, fejl: e?.message || "Kunne ikke regne det lige nu." }; }
  paint(true);
}

function scanHtmlCard() {
  return `<div class="card"><h3>Signaler på min liste</h3>
    <p class="muted iv-small">Jarvis måler hvert papir på listen: udbrud over 20-dages toppen, oversolgt (RSI) og afstand til toppen – med forslag til stop og mål, du kan teste i tidsmaskinen først.</p>
    ${scan?.busy ? `<p class="muted">Henter historik og regner …</p>` : scan ? `${scan.text ? `<p>${esc(scan.text)}</p>` : ""}${scan.html || ""}` : ""}
    <button type="button" class="btn sub sm" data-act="scan" ${scan?.busy ? "disabled" : ""}>${scan && !scan.busy ? "Scan igen" : "Find signaler nu"}</button></div>`;
}

function newsHtml(items, title = "Nyheder", max = 12) {
  if (!items?.length) return "";
  return `<div class="card"><h3>${esc(title)}</h3><ul class="iv-news">${items.slice(0, max).map((n) => `<li><span class="iv-sent ${dir(n.sentiment)}" title="${n.sentiment > 0 ? "Positiv" : n.sentiment < 0 ? "Negativ" : "Neutral"} overskrift"></span>
    <a href="${esc(n.url)}" target="_blank" rel="noopener">${esc(n.titel)}</a><small class="muted">${esc(n.kilde || "")}${n.tid ? ` · ${esc(ago(n.tid))}` : n.dato ? ` · ${esc(n.dato)}` : ""}</small></li>`).join("")}</ul></div>`;
}

function detailHtml() {
  const d = detail, q = qOf(d.sym) || D.over.find((x) => keyOf(x.symbol) === keyOf(d.sym)) || {};
  const an = d.an, tech = an?.teknisk || {}, v = an?.vurdering, bt = an?.backtest, f = d.fund?.ok ? d.fund : null;
  const navn = q.navn || an?.symbol?.navn || d.sym, rr = rangeReturn(d.chart?.punkter);
  const stat = (l, val) => (val == null || val === "" ? "" : `<div><small>${esc(l)}</small><b>${esc(String(val))}</b></div>`);
  const tal = f?.tal || {};
  const inWatch = T().watch.some((s) => keyOf(s) === keyOf(d.sym));
  return `<div class="card iv-detail">
    <button type="button" class="btn ghost sm" data-act="back">← Tilbage</button>
    <div class="iv-dhead"><div><h3>${esc(navn)}</h3><small class="muted">${esc(d.sym)}${q.boers ? ` · ${esc(q.boers)}` : ""}</small></div>
      <div class="iv-dpx"><b>${da(q.kurs ?? tech.kurs)} <small>${esc(q.valuta || d.chart?.valuta || "")}</small></b>${chg(q.aendring_pct)}</div></div>
    <div class="iv-ranges" role="tablist" aria-label="Periode">${RANGES.map(([k, l]) => `<button type="button" data-range="${k}" aria-selected="${d.range === k}">${l}</button>`).join("")}</div>
    ${d.loading || d.chartBusy ? `<div class="iv-empty">Henter graf …</div>` : d.fejl ? `<div class="iv-empty">${esc(d.fejl)}</div>` : chartSvg(d.chart?.punkter, { prev: d.range === "1d" ? d.chart?.forrige ?? q.forrige : null, range: d.range, snit: d.chart?.snit })}
    ${d.chart?.snit && !d.loading && !d.chartBusy ? `<p class="iv-small muted"><span class="ivb-key ivf-50"></span> 50-dages snit <span class="ivb-key ivf-200"></span> 200-dages snit<br>${esc(averagesText(d.chart.punkter, d.chart.snit))}</p>` : ""}
    ${rr != null && !d.loading ? `<p class="iv-small muted">Perioden: ${chg(rr)} · ${esc(q.kilde || d.chart?.kilde || "")}${q.tid ? ` · ${esc(ago(q.tid))}` : ""}</p>` : ""}
    <div class="iv-acts"><button type="button" class="btn sub sm" data-act="${inWatch ? "unwatch" : "watch"}">${inWatch ? "Fjern fra listen" : "Tilføj til listen"}</button>
      <button type="button" class="btn sub sm" data-act="alarm">Kursalarm</button><button type="button" class="btn sub sm" data-act="thesis"${d.thesisBusy ? " disabled" : ""}>${d.thesisBusy ? "Analyserer …" : "For og imod"}</button><button type="button" class="btn sub sm" data-act="ask">Spørg Jarvis</button><button type="button" class="btn sub sm" data-act="sim">Test en handel</button></div>
    ${d.alarm ? `<form class="iv-form" data-form="alarm"><select name="retning" aria-label="Retning"><option value="over">Når kursen er over</option><option value="under">Når kursen er under</option></select>
      <input name="graense" inputmode="decimal" placeholder="Kurs" required aria-label="Kurs"/><button class="btn sm">Sæt alarm</button></form>` : ""}
    ${d.thesisFejl ? `<p class="iv-note">${esc(d.thesisFejl)}</p>` : ""}${thesisHtml(d.thesis)}${scoreBlock(B.res, d.sym)}
    ${an ? `<h4>Nøgletal</h4><div class="iv-stats">${stat("Trend", tech.trend)}${stat("RSI (14)", tech.rsi14 != null ? `${da(tech.rsi14, 0)} · ${tech.rsi_tekst || ""}` : null)}${stat("1 uge", tech.afkast?.["1u"] != null ? pct(tech.afkast["1u"]) : null)}${stat("1 måned", tech.afkast?.["1m"] != null ? pct(tech.afkast["1m"]) : null)}${stat("3 måneder", tech.afkast?.["3m"] != null ? pct(tech.afkast["3m"]) : null)}${stat("1 år", tech.afkast?.["1aar"] != null ? pct(tech.afkast["1aar"]) : null)}
      ${stat("Udsving p.a.", tech.volatilitet_pct != null ? `${da(tech.volatilitet_pct, 0)} %` : null)}${stat("Største fald (1 år)", tech.max_fald_1aar_pct != null ? `${da(tech.max_fald_1aar_pct, 0)} %` : null)}${stat("50-dages snit", tech.sma50 != null ? da(tech.sma50) : null)}${stat("200-dages snit", tech.sma200 != null ? da(tech.sma200) : null)}${stat("1 år høj/lav", tech.top_1aar != null ? `${da(tech.top_1aar)} / ${da(tech.bund_1aar)}` : null)}
      ${stat("P/E", tal.pe != null ? da(tal.pe, 1) : null)}${stat("Markedsværdi", tal.markedsvaerdi_mio != null ? `${da(tal.markedsvaerdi_mio / 1000, 1)} mia USD` : null)}${stat("Udbytte", tal.udbytte_pct != null ? `${da(tal.udbytte_pct, 2)} %` : null)}${stat("Omsætningsvækst", tal.omsaetning_vaekst_pct != null ? pct(tal.omsaetning_vaekst_pct) : null)}
      ${stat("Overskudsgrad", tal.margin_pct != null ? `${da(tal.margin_pct, 1)} %` : null)}${stat("Næste regnskab", f?.naeste_regnskab || null)}</div>
      ${!f && an.symbol?.type === "aktie" ? `<p class="muted iv-small">Regnskabstal (P/E, vækst, næste regnskab) og realtidskurser for amerikanske aktier kræver en gratis Finnhub-nøgle under Konto → Nøgler.</p>` : ""}
      ${v ? `<h4>Målt signal</h4><p><b>${esc(v.retning)}</b>${v.sandsynlighed_op != null ? ` · modellens sandsynlighed for stigning over 20 handelsdage: ${da(v.sandsynlighed_op, 0)} %` : ""}</p>
        ${bt?.ok ? `<p class="iv-small muted">Testet på kurser, modellen ikke har set: ${da(bt.traeffer_pct, 0)} % træf mod ${da(bt.naivt_pct, 0)} % ved bare at gætte "stiger". ${bt.paalidelig ? "" : "Ingen dokumenteret fordel – brug det ikke som købssignal."}</p>` : ""}
        ${v.noter?.length ? `<ul class="iv-small">${v.noter.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : ""}` : ""}
      ${an.nyheder?.opsummering ? `<h4>Hvad siger nyhederne</h4><p>${esc(an.nyheder.opsummering)}</p>` : ""}` : d.loading ? `<p class="muted">Henter nøgletal og nyheder …</p>` : ""}
  </div>${an?.nyheder?.items?.length ? newsHtml(an.nyheder.items, `Nyheder om ${navn}`) : ""}`;
}

let pending = false;
/** Tegn siden. Mens du skriver i et felt, venter baggrundsopdateringer, så teksten ikke forsvinder (force = din egen handling). */
function paint(force = false) {
  if (!root) return;
  if (!force && root.querySelector("form input:focus, form select:focus, form textarea:focus")) { pending = true; return; }
  pending = false;
  if (!isConnected()) { root.innerHTML = `<div class="card"><h3>Investering</h3><p>Log ind på serveren for at se kurser, nyheder og din beholdning.</p><button type="button" class="btn sm" data-act="login">Åbn Konto</button></div>`; return; }
  const ms = marketStatus(), gamle = [...D.over, ...D.kurser].filter((q) => q.lukkekurs).length;
  const head = `<div class="iv-head"><div><h2>Investering</h2><p class="muted iv-small"><span id="ivStatus"></span> · opdaterer selv hvert minut${D.realtid ? " · USA i realtid" : ""}</p></div>
    <button type="button" class="btn sub sm" data-act="refresh" aria-label="Opdater nu">↻</button></div>
    <div class="iv-chips">${ms.map((m) => `<span class="iv-chip ${m.aaben ? "on" : ""}">${esc(m.navn)} ${m.aaben ? "åben" : "lukket"}</span>`).join("")}</div>
    ${D.fejl ? `<p class="iv-note">${esc(D.fejl)}</p>` : ""}${gamle ? `<p class="iv-note">Kilden til dagens kurser svarer ikke for ${gamle} papir${gamle > 1 ? "er" : ""} – de viser seneste lukkekurs (mærket "lukkekurs").</p>` : ""}`;
  const navne = [...T().watch, ...D.kurser.map((q) => q.navn)];
  const nyh = filterNews(D.news, newsFilter, navne);
  const tabs = `<nav class="iv-tabs" role="tablist" aria-label="Investering">${TABS.map(([k, l]) => `<button type="button" role="tab" data-tab="${k}" aria-selected="${!detail && tab === k}">${l}</button>`).join("")}</nav>`;
  const marked = `<div class="card"><h3>Markedet nu</h3><div class="iv-tiles">${D.over.length ? D.over.map(tile).join("") : `<p class="muted">${D.at ? "Ingen kurser." : "Henter kurser …"}</p>`}</div></div>`;
  const views = {
    overblik: () => `${briefHtml()}${marked}${regimeHtml(B.res?.klima)}<div class="iv-cols"><div>${budTeaser(B.res, B.busy)}</div><div>${moversHtml()}</div></div>${heatHtml(B.res)}
      ${D.news.length ? `${newsHtml(D.news.slice(0, 5), "Seneste nyheder")}<button type="button" class="btn sub sm iv-more" data-tab="nyheder">Alle nyheder</button>` : ""}`,
    bud: () => budHtml(B.res, { record: pickRecord(I().bud || [], priceMap(B.res)), busy: B.busy, fejl: B.fejl, filter: budFilter, siden: sinceLast(I().bud || [], B.res) }),
    mine: () => `<div class="iv-cols"><div>${listHtml()}${moversHtml()}</div><div>${portfolioHtml()}${valueHistHtml(I().holdings.length ? I().vaerdi || [] : [])}${riskCard()}${scanHtmlCard()}</div></div>
    <div id="ivPlus"></div>`,
    plan: () => `<div class="iv-cols"><div>${targetHtml(bySymbol(portfolioValue(I().holdings, D.kurser).rows), I().maal || {}, I().maalIndskud || 0)}</div><div>${savingsHtml(I().opspar || {})}</div></div>`,
    nyheder: () => `${briefHtml()}${digestHtml(G.res)}<div class="iv-chips iv-filter" role="group" aria-label="Vis nyheder">${[["alle", "Alle"], ["da", "Danske"], ["int", "Internationale"], ["mine", "Om mine papirer"]].map(([k, l]) => `<button type="button" class="iv-chip${newsFilter === k ? " on" : ""}" data-news="${k}" aria-pressed="${newsFilter === k}">${l}</button>`).join("")}</div>
      ${nyh.length ? newsHtml(nyh, newsFilter === "mine" ? "Nyheder om mine papirer" : "Markedsnyheder", 30) : `<div class="card"><p class="muted">${D.news.length ? "Ingen overskrifter passer til filteret lige nu." : D.newsAt ? "Nyhedskilderne svarer ikke lige nu." : "Henter nyheder …"}</p></div>`}`,
  };
  const body = detail ? detailHtml() : (views[tab] || views.overblik)();
  root.innerHTML = `<div class="iv">${head}${tabs}${body}<p class="muted iv-small iv-foot">${esc(FORBEHOLD)}</p></div>`;
  paintStatus();
  // Ekstra kort: sammenlign, fordeling, import fra Nordnet/Saxo og kommende regnskaber (invest-plus-ui.js holder selv sin tilstand)
  if (!detail && tab === "mine") mountPlus($("#ivPlus", root), { kurser: [...D.kurser, ...D.over.filter((q) => !D.kurser.some((k) => keyOf(k.symbol) === keyOf(q.symbol)))], watch: T().watch, holdings: I().holdings, srv,
    addHoldings: (rows) => { const r = mergeHoldings(I().holdings, rows); I().holdings = r.holdings; persist(); paint(true); load(); return r; } });
}

function onClick(e) {
  const t = e.target.closest("[data-open],[data-act],[data-range],[data-del-watch],[data-del-hold],[data-tab],[data-news],[data-bud-sim],[data-bud-watch],[data-bud-k],[data-bud-r]"); if (!t || !root.contains(t)) return;
  if (t.dataset.budK) { budFilter = { ...budFilter, klasse: t.dataset.budK }; return void paint(true); }
  if (t.dataset.budR) { budFilter = { ...budFilter, risiko: t.dataset.budR }; return void paint(true); }
  if (t.dataset.tab) return void setTab(t.dataset.tab);
  if (t.dataset.news) { newsFilter = t.dataset.news; return void paint(true); }
  if (t.dataset.budSim) return void dispatchEvent(new CustomEvent("jarvis:ask", { detail: `Simulér en handel i ${t.dataset.budSim} med de foreslåede niveauer (tidsmaskinen)` }));
  if (t.dataset.budWatch) { const før = T().watch.length; T().watch = addWatch(T().watch, t.dataset.budWatch); persist(); toast(T().watch.length === før ? "Står allerede på listen" : "Tilføjet til Min liste"); return void load(); }
  if (t.dataset.open) return void openDetail(t.dataset.open, "1mo");
  if (t.dataset.range) return void setRange(t.dataset.range);
  if (t.dataset.delWatch) { T().watch = removeWatch(T().watch, t.dataset.delWatch); persist(); return void paint(true); }
  if (t.dataset.delHold) { I().holdings = I().holdings.filter((h) => h.id !== t.dataset.delHold); persist(); return void paint(true); }
  const a = t.dataset.act;
  if (a === "brief") { e.preventDefault(); D.brief = null; paint(true); return void loadBrief(); }
  if (a === "refresh") { if (tab === "bud") loadIdeas(true); return void load(); }
  if (a === "bud") { e.preventDefault(); return void loadIdeas(true); }
  if (a === "risk") return void loadRisk();
  if (a === "thesis") return void loadThesis();
  if (a === "back") { detail = null; return void paint(true); }
  if (a === "add") { adding = true; return void paint(true); }
  if (a === "add-cancel") { adding = false; return void paint(true); }
  if (a === "scan") return void runScan();
  if (a === "login") return void import("./app.js").then((m) => m.go("more"));
  if (!detail) return;
  if (a === "watch") { T().watch = addWatch(T().watch, detail.sym); persist(); toast("Tilføjet til listen"); load(); return void paint(true); }
  if (a === "unwatch") { T().watch = removeWatch(T().watch, detail.sym); persist(); return void paint(true); }
  if (a === "alarm") { detail.alarm = !detail.alarm; return void paint(true); }
  if (a === "ask") return void dispatchEvent(new CustomEvent("jarvis:ask", { detail: `Analysér ${detail.sym}: hvad bevæger kursen lige nu, hvad siger nyhederne, og hvad er risikoen?` }));
  if (a === "sim") return void dispatchEvent(new CustomEvent("jarvis:ask", { detail: `Simulér en handel i ${detail.sym} med de foreslåede niveauer (tidsmaskinen)` }));
}

function onSubmit(e) {
  const f = e.target.closest("form[data-form]"); if (!f || !root.contains(f)) return;
  e.preventDefault();
  const v = Object.fromEntries(new FormData(f));
  if (f.dataset.form === "hvis") { const kr = toNum(v.kr), sym = String(v.sym || "").trim(); if (!sym || !(kr > 0)) return void toast("Skriv et papir og et beløb"); return void loadWhatIf(sym, Math.round(kr)); }
  if (f.dataset.form === "maal") {
    I().maal = Object.fromEntries(Object.entries(v).filter(([k]) => k.startsWith("m:")).map(([k, x]) => [k.slice(2), Math.min(100, Math.max(0, toNum(x)))]).filter(([, x]) => x > 0));
    I().maalIndskud = Math.max(0, Math.round(toNum(v.indskud))); persist(); return void paint(true);
  }
  if (f.dataset.form === "opspar") { I().opspar = normPlan(v); persist(); return void paint(true); }
  if (f.dataset.form === "watch") { const før = T().watch.length; T().watch = addWatch(T().watch, v.sym); if (T().watch.length === før) toast("Står allerede på listen"); persist(); paint(true); load(); }
  if (f.dataset.form === "hold") { const h = normHolding(v); if (!h.sym || !(h.antal > 0)) return void toast("Skriv symbol og antal"); I().holdings.push(h); adding = false; persist(); paint(true); load(); }
  if (f.dataset.form === "alarm" && detail) {
    const g = toNum(v.graense), q = qOf(detail.sym) || {}; if (!(g > 0)) return void toast("Skriv en kurs");
    const key = q.key || detail.an?.symbol?.id || keyOf(detail.an?.symbol?.yahoo || detail.sym), t = T();
    t.alerts = [...t.alerts.filter((x) => !(x.key === key && x.retning === v.retning && x.graense === g)), { id: `${key}-${v.retning}-${g}`, key, navn: q.navn || detail.sym, symbol: detail.sym, retning: v.retning === "under" ? "under" : "over", graense: g, oprettet: new Date().toISOString().slice(0, 10) }];
    persist(); detail.alarm = false; toast(`Alarm sat: ${q.navn || detail.sym} ${v.retning} ${da(g)}`); paint(true);
  }
}

function setTab(k) {
  tab = TABS.some(([x]) => x === k) ? k : "overblik"; detail = null; I().tab = tab; persist();
  paint(true); root?.scrollIntoView?.({ block: "start" });
  if (tab === "bud" || tab === "overblik") loadIdeas();
  if (tab === "nyheder") loadDigest();
}

let wanted = null, wantedTab = null;
/** Åbn Investering på en bestemt fane (fx fra chatten: "bud"). */
export function requestTab(k) { wantedTab = k; }
/** Fra chatten: åbn Investering direkte på et bestemt papir. */
export function requestOpen(sym) { wanted = String(sym || "").trim() || null; }

export function renderInvest(el) {
  el.innerHTML = `<div id="ivRoot"></div>`;
  root = el.firstElementChild; detail = null; adding = false; pending = false;
  root.addEventListener("click", onClick); root.addEventListener("submit", onSubmit);
  root.addEventListener("focusout", () => setTimeout(() => { if (pending) paint(); }, 50));
  tab = wantedTab || I().tab || "overblik"; wantedTab = null; if (!TABS.some(([x]) => x === tab)) tab = "overblik";
  paint(); load();
  if (tab === "bud" || tab === "overblik") loadIdeas();
  if (tab === "nyheder") loadDigest();
  if (wanted) { const s = wanted; wanted = null; openDetail(s); }
  clearInterval(timer);
  timer = setInterval(() => {
    if (!root?.isConnected || document.body.dataset.tab !== "invest") return void clearInterval(timer);
    if (document.visibilityState === "visible" && !root.querySelector("form :focus")) load();
  }, 60000);
}
