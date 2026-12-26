// Trader-pakken: scanner, risiko/budget, "tidsmaskinen" (10.000 afspilninger), kursalarmer og PAPIRHANDEL.
// Alt regnes på enheden ud fra de daglige lukkekurser, serveren allerede henter til market_analyze (/api/markets/analyze → seneste).
// Jarvis lægger ALDRIG rigtige ordrer – papirkontoen er legepenge. Ikke rådgivning.
import { esc, save, state } from "./core.js";
import { DEFAULT_WATCH } from "./invest.js";

const num = (v) => { const t = String(v ?? "").replace(/\s/g, "").replace(",", "."); if (!t) return null; const n = Number(t); return Number.isFinite(n) ? n : null; };
const pos = (v) => { const n = num(v); return n > 0 ? n : null; };   // 0 fra modellen betyder "ikke angivet"
const da = (n, d = 2) => (n == null || !Number.isFinite(n) ? "–" : n.toLocaleString("da-DK", { maximumFractionDigits: d }));
const pc = (n) => (n == null ? "–" : `${da(n, 1)} %`);
export const FORBEHOLD = "Regnet på historiske dagskurser – fremtiden kan se anderledes ud. Papirhandel er legepenge. Ikke rådgivning.";

// ---------------- Rene regnestykker ----------------
/** Lille, hurtig tilfældighedsgenerator med frø, så samme spørgsmål giver samme svar (og tests er stabile). */
export function rng(seed = 1) {
  let a = (seed >>> 0) || 1;
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** Lukkekurser i datoorden fra serverens {dato: kurs}. */
export function closesOf(seneste) {
  return Object.keys(seneste || {}).sort().map((d) => Number(seneste[d])).filter((x) => Number.isFinite(x) && x > 0);
}

export function dailyReturns(closes) {
  const r = [];
  for (let i = 1; i < closes.length; i++) r.push(closes[i] / closes[i - 1] - 1);
  return r;
}

const mean = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0);
const sd = (a) => { if (a.length < 2) return 0; const m = mean(a); return Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / (a.length - 1)); };

export function rsi(closes, n = 14) {
  if (closes.length <= n) return null;
  let g = 0, l = 0;
  for (let i = closes.length - n; i < closes.length; i++) { const d = closes[i] - closes[i - 1]; if (d >= 0) g += d; else l -= d; }
  return l === 0 ? 100 : Math.round(100 - 100 / (1 + g / l));
}

/**
 * Tidsmaskinen: afspil de næste `dage` handelsdage `runs` gange ved at trække tilfældige dagsafkast fra historikken.
 * Lang handel når mål > indgang, kort når mål < indgang. Stop og mål tjekkes på lukkekurs (ikke i løbet af dagen).
 */
export function simulate({ closes, entry, stop, target, dage = 10, runs = 10000, seed = 7 } = {}) {
  const rets = dailyReturns(closes || []);
  if (rets.length < 30) return { ok: false, grund: "For lidt kurshistorik (kræver mindst 30 handelsdage)" };
  const e = num(entry) ?? closes.at(-1), s = num(stop), t = num(target);
  if (!(e > 0) || !(s > 0) || !(t > 0)) return { ok: false, grund: "Indgang, stop og mål skal være tal over 0" };
  const lang = t > e;
  if (lang ? !(s < e) : !(s > e && t < e)) return { ok: false, grund: lang ? "Ved køb skal stop ligge under indgangen og målet over" : "Ved short skal stop ligge over indgangen og målet under" };
  const n = Math.max(1, Math.min(60, Math.round(num(dage) || 10))), N = Math.max(100, Math.min(20000, Math.round(runs)));
  const rand = rng(seed);
  let maal = 0, stp = 0, sum = 0, dageTilMaal = 0;
  const slut = [];
  for (let k = 0; k < N; k++) {
    let p = e, ud = null, i = 0;
    for (; i < n; i++) {
      p *= 1 + rets[(rand() * rets.length) | 0];
      if (lang ? p >= t : p <= t) { ud = "maal"; break; }
      if (lang ? p <= s : p >= s) { ud = "stop"; break; }
    }
    if (ud === "maal") { maal++; dageTilMaal += i + 1; } else if (ud === "stop") stp++;
    const afkast = (lang ? 1 : -1) * (p / e - 1) * 100;
    sum += afkast; slut.push(afkast);
  }
  slut.sort((a, b) => a - b);
  const r1 = (x) => Math.round(x * 10) / 10;
  const gevinst = Math.abs(t - e), tab = Math.abs(e - s);
  return { ok: true, retning: lang ? "køb" : "short", runs: N, dage: n, entry: e, stop: s, target: t, historik_dage: rets.length,
    p_maal: r1(maal / N * 100), p_stop: r1(stp / N * 100), p_ingen: r1((N - maal - stp) / N * 100),
    forventet_pct: Math.round(sum / N * 100) / 100, median_pct: Math.round(slut[N >> 1] * 100) / 100,
    vaerste5_pct: Math.round(slut[Math.floor(N * 0.05)] * 100) / 100, dage_til_maal: maal ? r1(dageTilMaal / maal) : null,
    rr: Math.round(gevinst / tab * 100) / 100, break_even_pct: r1(tab / (tab + gevinst) * 100) };
}

/** Risiko og budget: hvor mange stk. må jeg købe, når jeg højst vil tabe X % af kontoen på handlen? */
export function positionSize({ konto, risiko_pct = 1, entry, stop, target, max_pos_pct = 25 } = {}) {
  const k = num(konto), e = num(entry), s = num(stop), t = num(target), rp = num(risiko_pct) ?? 1, mp = num(max_pos_pct) ?? 25;
  if (!(k > 0) || !(e > 0) || !(s > 0)) return { ok: false, grund: "Jeg skal bruge kontostørrelse, indgang og stop" };
  if (e === s) return { ok: false, grund: "Stop må ikke ligge på indgangskursen" };
  const tabPrStk = Math.abs(e - s), maxTab = k * rp / 100;
  let antal = Math.floor(maxTab / tabPrStk);
  const adv = [];
  const loft = Math.floor(k * mp / 100 / e);
  if (antal > loft) { antal = loft; adv.push(`Skåret ned til højst ${da(mp, 0)} % af kontoen i én position`); }
  if (rp > 2) adv.push(`Du risikerer ${da(rp, 1)} % på én handel – de fleste holder sig på 1-2 %`);
  if (antal < 1) adv.push("Kontoen er for lille til denne handel med den risiko – flyt stoppet tættere på eller spring over");
  const rr = t > 0 ? Math.round(Math.abs(t - e) / tabPrStk * 100) / 100 : null;
  if (rr != null && rr < 1.5) adv.push(`Gevinst/risiko er kun ${da(rr)} – kig efter mindst 1,5-2`);
  return { ok: true, antal: Math.max(0, antal), beloeb: Math.max(0, antal) * e, max_tab: Math.max(0, antal) * tabPrStk, tab_pr_stk: tabPrStk,
    andel_pct: Math.round(Math.max(0, antal) * e / k * 1000) / 10, risiko_pct: rp, rr, gevinst: t > 0 ? Math.max(0, antal) * Math.abs(t - e) : null, advarsler: adv };
}

/** Find opsætninger i en kursserie: udbrud over 20-dages top, oversolgt (RSI), og forslag til stop/mål ud fra de daglige udsving. */
export function setupOf(closes) {
  if (!closes || closes.length < 30) return null;
  const last = closes.at(-1), prev20 = closes.slice(-21, -1), top = Math.max(...prev20), bund = Math.min(...prev20);
  const s = sd(dailyReturns(closes).slice(-20)), r = rsi(closes);
  const ma50 = mean(closes.slice(-50)), dag = (last / closes.at(-2) - 1) * 100;
  const afstand = (last / top - 1) * 100;
  let type = "ingen", score = 0, tekst = "Ingen tydelig opsætning";
  if (last > top) { type = "udbrud"; score = 60 + Math.min(30, afstand * 10) + (last > ma50 ? 10 : 0); tekst = `Udbrud: lukket over 20-dages toppen (${da(top)})`; }
  else if (r != null && r <= 30) { type = "oversolgt"; score = 50 + (30 - r); tekst = `Oversolgt: RSI ${r}`; }
  else if (afstand > -1.5 && last > ma50) { type = "taet_paa"; score = 40 + (1.5 + afstand) * 10; tekst = `Tæt på udbrud: ${da(-afstand, 1)} % under 20-dages toppen`; }
  const stop = last * (1 - Math.max(0.01, 2 * s)), maal = last + 2 * (last - stop);
  const rund = (x) => Number(x.toPrecision(5));
  return { type, score: Math.round(score), tekst, kurs: last, dag_pct: Math.round(dag * 100) / 100, rsi: r, top20: top, bund20: bund,
    udsving_pct: Math.round(s * 1000) / 10, over_ma50: last > ma50, stop: rund(stop), maal: rund(maal) };
}

/** Næste skridt efter en scanning: tidsmaskinen, alarm ved udbrud/stop og en øvelseshandel på papir. Ren funktion. */
export function scanNext(sorted = []) {
  const best = sorted.find((x) => x.setup && x.setup.type !== "ingen"), near = sorted.find((x) => x.setup?.type === "taet_paa");
  const out = [];
  if (best) {
    const n = best.key || best.navn;
    out.push([`Test ${best.navn} i tidsmaskinen`, `Simulér en handel i ${n} med stop ${da(best.setup.stop)} og mål ${da(best.setup.maal)} (tidsmaskinen)`]);
    out.push([`Alarm hvis ${best.navn} falder til stop`, `Sæt en kursalarm på ${n} under ${da(best.setup.stop)}`]);
    out.push([`Øvelseshandel i ${best.navn}`, `Hvor mange ${n} kan jeg købe på papirkontoen med 1 % risiko og stop ${da(best.setup.stop)}? Køb dem så på papir.`]);
  }
  if (near && near !== best) out.push([`Alarm ved udbrud i ${near.navn}`, `Sæt en kursalarm på ${near.key || near.navn} over ${da(near.setup.top20)}`]);
  return out.slice(0, 3);
}
/** Foreslåede alarmer til papirer uden alarm: over 20-dages toppen (udbrud) og under stop. Ren funktion. */
export function suggestAlerts(rows = [], alerts = []) {
  const har = new Set(alerts.filter((x) => !x.ramt).map((x) => x.key));
  return rows.filter((r) => r.setup && !har.has(r.key)).slice(0, 3).flatMap((r) => [
    [`${r.navn} over ${da(r.setup.top20)}`, `Sæt en kursalarm på ${r.key || r.navn} over ${da(r.setup.top20)}`],
    [`${r.navn} under ${da(r.setup.stop)}`, `Sæt en kursalarm på ${r.key || r.navn} under ${da(r.setup.stop)}`],
  ]).slice(0, 4);
}

export const rankSetups = (rows) => [...rows].sort((a, b) => (b.setup?.score || 0) - (a.setup?.score || 0));

// ---------------- Alarmer ----------------
export function alertHit(a, kurs) {
  if (!(kurs > 0)) return false;
  return a.retning === "over" ? kurs >= a.graense : kurs <= a.graense;
}
/** Hvilke alarmer er udløst af de kendte kurser? Ren funktion (muterer ikke). */
export function checkAlerts(alerts, prices) {
  return (alerts || []).filter((a) => !a.ramt && alertHit(a, prices[a.key]));
}

// ---------------- Papirkonto ----------------
export const START_KONTO = 100000;
export function newPaper(start = START_KONTO) { return { start, kontant: start, pos: {}, handler: [] }; }

/** Køb/sælg på papir. Returnerer en NY konto eller {fejl}. Kurserne er i papirets egen valuta – der omregnes ikke. */
export function paperTrade(acc, { key, navn, symbol, side, antal, kurs, dato = new Date().toISOString().slice(0, 10) }) {
  const n = Math.floor(num(antal) || 0), p = num(kurs);
  if (n < 1 || !(p > 0)) return { fejl: "Antal og kurs skal være over 0" };
  const a = { ...acc, pos: { ...acc.pos }, handler: [...acc.handler] };
  const cur = a.pos[key] || { navn, antal: 0, snit: 0 };
  let gevinst = null;
  if (side === "koeb") {
    if (n * p > a.kontant + 1e-9) return { fejl: `Der er kun ${da(a.kontant, 0)} på papirkontoen – du kan højst købe ${Math.floor(a.kontant / p)} stk.` };
    a.kontant -= n * p;
    a.pos[key] = { navn: navn || cur.navn, symbol: symbol || cur.symbol, antal: cur.antal + n, snit: (cur.antal * cur.snit + n * p) / (cur.antal + n) };
  } else {
    if (n > cur.antal) return { fejl: cur.antal ? `Du har kun ${cur.antal} stk. ${cur.navn || key}` : `Du har ingen ${navn || key} på papirkontoen` };
    a.kontant += n * p; gevinst = n * (p - cur.snit);
    if (cur.antal === n) delete a.pos[key]; else a.pos[key] = { ...cur, antal: cur.antal - n };
  }
  a.handler = [...a.handler, { dato, key, navn: navn || cur.navn, side, antal: n, kurs: p, gevinst }].slice(-200);
  return { acc: a, gevinst };
}

export function paperValue(acc, prices = {}) {
  const rows = Object.entries(acc.pos).map(([key, p]) => {
    const kurs = prices[key] ?? p.snit;
    return { key, navn: p.navn || key, antal: p.antal, snit: p.snit, kurs, vaerdi: p.antal * kurs, gevinst: p.antal * (kurs - p.snit), pct: (kurs / p.snit - 1) * 100 };
  });
  const total = acc.kontant + rows.reduce((s, r) => s + r.vaerdi, 0);
  const lukket = acc.handler.filter((h) => h.gevinst != null);
  return { rows, total, kontant: acc.kontant, afkast_pct: (total / acc.start - 1) * 100,
    handler: acc.handler.length, vundne: lukket.filter((h) => h.gevinst > 0).length, lukkede: lukket.length };
}

// ---------------- Dagsbudget ----------------
/** Må der handles mere i dag? `budget`: { max_handler, max_tab_pct }. Ren funktion. Salg er altid tilladt (man skal kunne komme ud). */
export function budgetCheck(acc, budget = {}, today = new Date().toISOString().slice(0, 10), side = "koeb") {
  const idag = (acc.handler || []).filter((h) => h.dato === today), tab = -idag.reduce((s, h) => s + Math.min(0, h.gevinst || 0), 0);
  const loft = budget.max_tab_pct > 0 ? acc.start * budget.max_tab_pct / 100 : null;
  const info = { handler_idag: idag.length, tab_idag: tab, tab_loft: loft, max_handler: budget.max_handler || null };
  if (side !== "koeb") return { ok: true, ...info };
  if (budget.max_handler > 0 && idag.length >= budget.max_handler) return { ok: false, grund: `Dagens loft på ${budget.max_handler} handler er nået – det er din egen regel. Fortsæt i morgen.`, ...info };
  if (loft != null && tab >= loft) return { ok: false, grund: `Du har tabt ${da(tab, 0)} i dag – dit loft er ${da(loft, 0)} (${da(budget.max_tab_pct, 1)} % af kontoen). Stop for i dag.`, ...info };
  return { ok: true, ...info };
}

// ---------------- Kort i chatten (samme .ec-kort som ejendomme og aktieanalysen) ----------------
const kpi = (val, lab, cls = "") => `<div class="${cls}"><b>${val}</b><small>${esc(lab)}</small></div>`;
const card = (title, sub, body, acts = "", note = "") => `<div class="ec trc"><div class="ec-h"><b>${esc(title)}</b>${sub ? `<span>${esc(sub)}</span>` : ""}</div>${body}${acts ? `<div class="ec-acts">${acts}</div>` : ""}${note ? `<p class="ec-note">${note}</p>` : ""}</div>`;
const row = (l, val, cls = "") => `<li class="${cls}"><span>${esc(l)}</span><b>${val}</b></li>`;
const sg = (n) => (!Number.isFinite(Number(n)) || Number(n) === 0 ? "" : n > 0 ? "pos" : "neg");
const ask = (label, text, primary = false) => `<button type="button" class="btn ${primary ? "" : "sub "}sm" data-mk="ask:${esc(text)}">${esc(label)}</button>`;

export function simHtml(navn, r) {
  const god = r.forventet_pct > 0 && r.p_maal > r.break_even_pct, tone = god ? "ok" : r.forventet_pct < 0 ? "bad" : "tjek";
  const dom = god ? "Positiv forventning" : r.forventet_pct < 0 ? "Negativ forventning" : "Omkring nul";
  const w = (p) => Math.round(Math.max(0, Math.min(100, Number(p) || 0)) * 10) / 10;
  return card(navn, `${r.retning} · ${r.dage} handelsdage`,
    `<div class="ec-kpis">${kpi(pc(r.p_maal), "Rammer målet", `big ${god ? "pos" : ""}`)}${kpi(pc(r.p_stop), "Rammer stoppet")}${kpi(pc(r.p_ingen), "Ingen af delene")}${kpi(pc(r.forventet_pct), "Snit pr. handel", sg(r.forventet_pct))}${kpi(pc(r.vaerste5_pct), "Værste 5 %", "neg")}</div>
    <svg class="trd-bar" viewBox="0 0 100 6" preserveAspectRatio="none" role="img" aria-label="Udfald: mål ${pc(r.p_maal)}, ingen af delene ${pc(r.p_ingen)}, stop ${pc(r.p_stop)}"><rect class="n" x="0" width="100" height="6"/><rect class="m" x="0" width="${w(r.p_maal)}" height="6"/><rect class="s" x="${(100 - w(r.p_stop)).toFixed(1)}" width="${w(r.p_stop)}" height="6"/></svg>
    <p class="mk-verdict"><i class="ec-pill ${tone}">${dom}</i><span>Skal ramme målet mere end ${pc(r.break_even_pct)} af gangene for at gå i nul – den ramte ${pc(r.p_maal)}.</span></p>
    <ul class="ec-list">${row("Indgang", da(r.entry))}${row("Stop", da(r.stop), "sub")}${row("Mål", da(r.target), "sub")}${row("Gevinst/risiko", da(r.rr), "sub")}${r.dage_til_maal ? row("Typisk tid til målet", `${da(r.dage_til_maal, 1)} dage`, "sub") : ""}</ul>`,
    ask("Hvor mange må jeg købe?", `Hvor mange ${navn} må jeg købe med indgang ${da(r.entry)} og stop ${da(r.stop)}?`, true) + ask("Prøv på papir", `Køb ${navn} på papirkontoen`),
    `Afspillet ${r.runs.toLocaleString("da-DK")} gange ud fra ${r.historik_dage} dages kursudsving. Stop og mål er tjekket på lukkekurs, ikke i løbet af dagen. ${esc(FORBEHOLD)}`);
}

export function riskHtml(r, navn = "") {
  return card(navn || "Positionsstørrelse", `${pc(r.risiko_pct)} risiko pr. handel`,
    `<div class="ec-kpis">${kpi(`${da(r.antal, 0)} stk.`, "Køb højst", "big")}${kpi(da(r.beloeb, 0), `Position (${pc(r.andel_pct)} af kontoen)`)}${kpi(da(r.max_tab, 0), "Største tab ved stop", "neg")}${kpi(r.rr == null ? "–" : da(r.rr), "Gevinst/risiko")}</div>
    ${r.advarsler.length ? `<ul class="ec-warn">${r.advarsler.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : ""}`,
    navn ? ask("Test handlen i tidsmaskinen", `Simulér en handel i ${navn} med de foreslåede niveauer (tidsmaskinen)`, true) : "",
    `Et stop sikrer ikke prisen, hvis kursen springer hen over det. ${esc(FORBEHOLD)}`);
}

export function scanHtml(rows, hits = [], fejl = []) {
  const PILL = { udbrud: ["ok", "Udbrud"], oversolgt: ["ok", "Oversolgt"], taet_paa: ["tjek", "Tæt på"], ingen: ["", "Intet nu"] };
  const gode = rows.filter((x) => x.setup.type !== "ingen").length;
  return card("Signaler på din liste", `${gode} af ${rows.length} med opsætning`,
    `${hits.length ? `<ul class="ec-warn">${hits.map((a) => `<li><b>Alarm:</b> ${esc(a.navn)} er ${esc(a.retning)} ${da(a.graense)}</li>`).join("")}</ul>` : ""}
    <ul class="trd-scan">${rows.map((x) => { const [cls, lab] = PILL[x.setup.type] || ["", x.setup.type]; return `<li><div class="trd-top"><span><b>${esc(x.navn)}</b><small>${da(x.setup.kurs)} <em class="${sg(x.setup.dag_pct)}">${x.setup.dag_pct >= 0 ? "+" : ""}${pc(x.setup.dag_pct)}</em> · RSI ${x.setup.rsi ?? "–"}</small></span><i class="ec-pill ${cls}">${lab}</i></div>
      <p>${esc(x.setup.tekst)}${x.setup.type !== "ingen" ? ` <small>Forslag: stop ${da(x.setup.stop)} · mål ${da(x.setup.maal)}</small>` : ""}</p>
      ${x.setup.type !== "ingen" ? `<button type="button" class="btn sub sm" data-mk="sim:${esc(x.key || x.navn)}">Test i tidsmaskinen</button>` : ""}</li>`; }).join("")}</ul>
    ${fejl.length ? `<p class="ec-note">Kunne ikke hente: ${fejl.map(esc).join(", ")}</p>` : ""}`,
    "", `En opsætning er et mønster i kursen, ikke en anbefaling – test den, før du gør noget. ${esc(FORBEHOLD)}`);
}

export function paperHtml(v) {
  return card("Papirkonto", "legepenge",
    `<div class="ec-kpis">${kpi(da(v.total, 0), "I alt", "big")}${kpi(`${v.afkast_pct > 0 ? "+" : ""}${pc(v.afkast_pct)}`, "Afkast", sg(v.afkast_pct))}${kpi(da(v.kontant, 0), "Kontant")}${kpi(v.lukkede ? `${v.vundne} af ${v.lukkede}` : "–", "Vundne handler")}</div>
    ${v.rows.length ? `<div class="ec-sec"><h5>Åbne positioner <em>${v.rows.length}</em></h5><ul class="ec-list two">${v.rows.map((r) => `<li><span><b>${esc(r.navn)}</b><small>${da(r.antal, 0)} stk. à ${da(r.snit)} · nu ${da(r.kurs)}</small></span><span class="r ${sg(r.gevinst)}"><b>${r.gevinst > 0 ? "+" : ""}${da(r.gevinst, 0)}</b><small>${r.pct > 0 ? "+" : ""}${pc(r.pct)}</small></span></li>`).join("")}</ul></div>` : `<p class="ec-note">Ingen åbne positioner. Sig fx "køb 10 novo på papir".</p>`}`,
    "", `Legepenge – ingen rigtige ordrer. Kurserne regnes i hvert papirs egen valuta uden omregning. ${esc(FORBEHOLD)}`);
}

export function newsHtml(navn, ny, items, sym = navn) {
  const sc = Number(ny.score) || 0, tone = sc > 0.15 ? "ok" : sc < -0.15 ? "bad" : "tjek", stemning = sc > 0.15 ? "Overvejende positiv" : sc < -0.15 ? "Overvejende negativ" : "Blandet";
  const safe = (u) => (/^https?:\/\//i.test(String(u || "")) ? u : "");
  return card(navn, `${items.length} nyheder`,
    `<p class="mk-verdict"><i class="ec-pill ${tone}">${stemning}</i><span>stemning i overskrifterne</span></p>
    ${ny.opsummering ? `<p class="mk-sum">${esc(ny.opsummering)}</p>` : ""}
    <ul class="mk-news">${items.map((n) => `<li><i class="mk-dot ${n.sentiment > 0.15 ? "pos" : n.sentiment < -0.15 ? "neg" : ""}"></i><span>${safe(n.url) ? `<a href="${esc(safe(n.url))}" target="_blank" rel="noopener">${esc(n.titel)}</a>` : esc(n.titel)}<small>${esc([n.kilde, n.dato].filter(Boolean).join(" · "))}</small></span></li>`).join("")}</ul>`,
    `<button type="button" class="btn sm" data-mk="open:${esc(sym)}">Åbn med graf</button>`,
    `Stemningen er et groft skøn ud fra overskrifter (${esc(ny.metode || "automatisk")}). ${esc(FORBEHOLD)}`);
}

export function alertsHtml(alerts, prices = {}) {
  return card("Kursalarmer", `${alerts.filter((x) => !x.ramt).length} aktive`,
    `<ul class="ec-list two">${alerts.map((x) => `<li><span><b>${esc(x.navn)}</b><small>${esc(x.retning)} ${da(x.graense)}</small></span><span class="r"><b>${x.ramt ? "Ramt" : prices[x.key] ? da(prices[x.key]) : "–"}</b><small>${x.ramt ? `${esc(x.ramt)} ved ${da(x.kurs)}` : prices[x.key] ? "kurs nu" : ""}</small></span></li>`).join("")}</ul>`,
    "", `Alarmer tjekkes, når du åbner Jarvis, og på dagens lukkekurs, hvis du har slået notifikationer til.`);
}

export { DEFAULT_WATCH };
// Tåler en halvt udfyldt post (fx kun `alerts`, hentet fra en anden enhed via synkronisering)
const T = () => { const t = (state.settings.trader ||= {}); t.watch ||= [...DEFAULT_WATCH]; t.alerts ||= []; t.paper ||= newPaper(); return t; };
const cache = new Map();   // nøgle → {t, data} (10 min), så scan + simulering ikke henter det samme to gange

async function quote(sym, api) {
  const k = String(sym).trim().toLowerCase();
  const c = cache.get(k);
  if (c && Date.now() - c.t < 600000) return c.data;
  const r = await api.get(`/api/markets/analyze?${new URLSearchParams({ symbol: sym, type: "" })}`);
  const closes = closesOf(r.seneste);
  if (closes.length < 30) throw new Error(`For lidt kurshistorik for ${r.symbol?.navn || sym}`);
  const data = { key: (r.symbol?.id || r.symbol?.yahoo || k).toLowerCase(), navn: r.symbol?.navn || sym, closes, kurs: closes.at(-1), nyheder: r.nyheder || null };
  cache.set(k, { t: Date.now(), data });
  return data;
}
export const _clearCache = () => cache.clear();

/** Husk de seneste kurser (til forsidens kort, der ikke selv henter fra nettet). */
function remember(prices) {
  const t = T(), keys = Object.keys(prices || {});
  if (!keys.length) return;
  t.last = { ...(t.last || {}), ...prices }; t.lastAt = new Date().toISOString();
  save("settings");
}

function fireAlerts(prices) {
  remember(prices);
  const t = T(), hits = checkAlerts(t.alerts, prices);
  for (const a of hits) { a.ramt = new Date().toISOString().slice(0, 10); a.kurs = prices[a.key]; }
  if (hits.length) save("settings");
  return hits;
}

export async function tradeScan(a, api) {
  const t = T();
  const liste = (Array.isArray(a.symboler) ? a.symboler : String(a.symboler || "").split(/[,;\s]+/)).map((s) => String(s).trim()).filter(Boolean);
  if (liste.length && a.gem !== false) { t.watch = [...new Set(liste)].slice(0, 12); save("settings"); }
  const syms = (liste.length ? liste : t.watch).slice(0, 8);
  const rows = [], fejl = [], prices = {};
  for (const s of syms) {
    try { const q = await quote(s, api); prices[q.key] = q.kurs; rows.push({ navn: q.navn, key: q.key, setup: setupOf(q.closes) }); }
    catch { fejl.push(s); }
  }
  if (!rows.length) return { ok: false, text: "Jeg kunne ikke hente kurser lige nu – prøv igen om lidt" };
  const sorted = rankSetups(rows), hits = fireAlerts(prices);
  const gode = sorted.filter((x) => x.setup.type !== "ingen");
  const nxt = (await import("./tjek-smart.js")).asksHtml(scanNext(sorted));
  return { ok: true, lead: "", html: scanHtml(sorted, hits, fejl) + nxt,
    text: `Scannet ${rows.length} papirer. ${gode.length ? gode.slice(0, 3).map((x) => `${x.navn}: ${x.setup.tekst} (forslag stop ${da(x.setup.stop)}, mål ${da(x.setup.maal)})`).join("; ") : "Ingen tydelige opsætninger i dag"}.${hits.length ? ` ALARM: ${hits.map((h) => `${h.navn} ${h.retning} ${da(h.graense)}`).join(", ")}.` : ""} ${FORBEHOLD}` };
}

export async function tradeSim(a, api) {
  let sym = String(a.symbol || a.aktie || "").trim(), valgt = "";
  if (!sym) {   // Tænk selv: tag det øverste af Jarvis' seneste bud, ellers det første på listen
    const bud = (state.settings.invest?.bud || []).at(-1)?.bud?.[0];
    sym = bud?.sym || T().watch?.[0] || "";
    valgt = sym ? (bud?.sym ? ` – jeg valgte ${bud.navn || sym}, øverst i mine seneste bud` : ` – jeg valgte ${sym}, først på din liste`) : "";
  }
  if (!sym) return { ok: false, text: "Hvilket papir skal jeg simulere? Fx novo, AAPL eller btc" };
  const q = await quote(sym, api), su = setupOf(q.closes);
  const entry = pos(a.entry ?? a.indgang) ?? q.kurs, stop = pos(a.stop) ?? su.stop, target = pos(a.maal ?? a.target) ?? (pos(a.stop) ? entry + 2 * (entry - stop) : su.maal);
  const r = simulate({ closes: q.closes, entry, stop, target, dage: a.dage || 10, runs: 10000 });
  if (!r.ok) return { ok: false, text: r.grund };
  return { ok: true, lead: "", html: simHtml(q.navn, r),
    text: `${valgt ? `(${valgt.slice(3)}) ` : ""}${q.navn} afspillet ${r.runs} gange over ${r.dage} handelsdage (${r.retning} ${da(r.entry)}, stop ${da(r.stop)}, mål ${da(r.target)}): rammer målet ${pc(r.p_maal)}, stoppet ${pc(r.p_stop)}, ingen af delene ${pc(r.p_ingen)}. Skal ramme over ${pc(r.break_even_pct)} for at gå i nul. Snit pr. handel ${pc(r.forventet_pct)}. ${FORBEHOLD}` };
}

/** Nyheder om ét papir: overskrifter, kilde og en samlet stemning (fra serverens markedsanalyse). */
export async function tradeNews(a, api) {
  const sym = String(a.symbol || a.aktie || "").trim();
  if (!sym) return { ok: false, text: "Hvilket papir vil du have nyheder om? Fx novo, AAPL eller btc" };
  const q = await quote(sym, api), ny = q.nyheder || {}, items = (ny.items || []).filter((n) => n.titel).slice(0, 6);
  if (!items.length) return { ok: true, text: `Jeg fandt ingen friske nyheder om ${q.navn}.` };
  const sc = Number(ny.score) || 0, stemning = sc > 0.15 ? "overvejende positiv" : sc < -0.15 ? "overvejende negativ" : "blandet";
  return { ok: true, lead: "", html: newsHtml(q.navn, ny, items, sym),
    text: `${q.navn}: stemningen i ${items.length} nyheder er ${stemning}.${ny.opsummering ? " " + ny.opsummering : ""} Seneste: ${items.slice(0, 3).map((n) => `"${n.titel}" (${n.kilde || "ukendt kilde"})`).join("; ")}. ${FORBEHOLD}` };
}

/** Tjek kursalarmer, når appen åbnes (højst hver halve time). Returnerer de udløste alarmer. Kaster aldrig. */
export async function autoCheckAlerts(api, now = Date.now()) {
  try {
    const t = state.settings.trader, aktive = (t?.alerts || []).filter((x) => !x.ramt);
    if (!aktive.length || now - (Date.parse(t.checkedAt || 0) || 0) < 30 * 60000) return [];
    t.checkedAt = new Date(now).toISOString(); save("settings");
    const prices = {};
    for (const x of aktive.slice(0, 6)) { try { prices[x.key] = (await quote(x.symbol || x.key, api)).kurs; } catch { /* springes over */ } }
    return fireAlerts(prices);
  } catch { return []; }
}

export async function tradeRisk(a, api) {
  let entry = pos(a.entry ?? a.indgang), navn = "";
  const sym = String(a.symbol || "").trim();
  let stop = pos(a.stop), target = pos(a.maal ?? a.target), forslag = false;
  if (sym) {
    const q = await quote(sym, api), su = setupOf(q.closes); navn = q.navn; entry ??= q.kurs;
    if (!stop) { stop = su.stop; target ??= su.maal; forslag = true; }   // intet stop angivet → Jarvis' forslag ud fra udsvingene
  }
  const konto = pos(a.konto) ?? T().paper.kontant;
  const r = positionSize({ konto, risiko_pct: pos(a.risiko_pct) ?? 1, entry, stop, target, max_pos_pct: pos(a.max_pos_pct) ?? 25 });
  if (r.ok && forslag) r.advarsler.unshift(`Du gav intet stop – jeg har brugt mit forslag: stop ${da(stop)}, mål ${da(target)}`);
  if (!r.ok) return { ok: false, text: r.grund };
  return { ok: true, lead: "", html: riskHtml(r, navn),
    text: `${navn ? navn + ": " : ""}køb højst ${r.antal} stk. (${da(r.beloeb, 0)}, ${pc(r.andel_pct)} af kontoen). Største tab ved stop: ${da(r.max_tab, 0)} (${pc(r.risiko_pct)} af kontoen).${r.rr != null ? ` Gevinst/risiko ${da(r.rr)}.` : ""}${r.advarsler.length ? " Bemærk: " + r.advarsler.join(". ") + "." : ""} ${FORBEHOLD}` };
}

export async function tradeAlert(a, api) {
  const t = T();
  if (a.slet) {
    const f = String(a.slet).toLowerCase(), før = t.alerts.length;
    t.alerts = f === "alle" || a.slet === true ? [] : t.alerts.filter((x) => !x.navn.toLowerCase().includes(f) && x.key !== f);
    save("settings");
    return { ok: true, text: `Slettede ${før - t.alerts.length} alarm(er). ${t.alerts.length} tilbage.` };
  }
  const sym = String(a.symbol || "").trim();
  if (sym) {
    const graense = num(a.over ?? a.under ?? a.graense), retning = a.under != null ? "under" : "over";
    if (!(graense > 0)) return { ok: false, text: "Ved hvilken kurs? Fx over 800 eller under 650" };
    const q = await quote(sym, api);
    t.alerts = [...t.alerts.filter((x) => !(x.key === q.key && x.retning === retning && x.graense === graense)), { id: `${q.key}-${retning}-${graense}`, key: q.key, navn: q.navn, symbol: sym, retning, graense, oprettet: new Date().toISOString().slice(0, 10) }].slice(-30);
    save("settings");
    const nu = alertHit(t.alerts.at(-1), q.kurs);
    return { ok: true, text: `Alarm sat: ${q.navn} ${retning} ${da(graense)} (kurs nu ${da(q.kurs)}${nu ? " – den er allerede ramt" : ""}). Jeg tjekker, når du åbner Jarvis. Er du logget ind og har sagt ja til notifikationer, får du også en besked, når dagens lukkekurs rammer – selv om appen er lukket.` };
  }
  const aktive = t.alerts.filter((x) => !x.ramt);
  const Ts = await import("./tjek-smart.js");
  // Tænk selv: foreslå alarmer ved udbrud og stop for papirerne på listen, der ikke har en alarm
  const forslag = async (n = 4) => { const rows = []; for (const s of (t.watch || []).slice(0, n)) { try { const q = await quote(s, api); rows.push({ navn: q.navn, key: q.key, setup: setupOf(q.closes) }); } catch {} } return suggestAlerts(rows, t.alerts); };
  if (!t.alerts.length) {
    const fs = await forslag();
    return { ok: true, text: fs.length ? "Du har ingen kursalarmer endnu. Her er forslag ud fra din liste: over 20-dages toppen (udbrud) og under et fornuftigt stop – tryk for at sætte dem." : "Du har ingen kursalarmer. Sig fx \"alarm når novo er over 800\".", html: Ts.asksHtml(fs) };
  }
  const prices = {};
  for (const x of aktive.slice(0, 8)) { try { const q = await quote(x.symbol || x.key, api); prices[x.key] = q.kurs; } catch { /* springes over */ } }
  const hits = fireAlerts(prices);
  const fs = aktive.length < 4 ? await forslag(3) : [];
  return { ok: true, html: alertsHtml(t.alerts, prices) + (fs.length ? `<p class="muted">Forslag til flere alarmer:</p>${Ts.asksHtml(fs)}` : ""),
    text: hits.length ? `ALARM: ${hits.map((h) => `${h.navn} er ${h.retning} ${da(h.graense)} (kurs ${da(h.kurs)})`).join("; ")}.` : `Ingen alarmer udløst. ${aktive.length} aktive.` };
}

export async function tradePaper(a, api) {
  const t = T();
  if (a.max_handler != null || a.max_tab_pct != null) {
    t.budget = { max_handler: Math.max(0, Math.floor(num(a.max_handler) ?? t.budget?.max_handler ?? 0)), max_tab_pct: Math.max(0, num(a.max_tab_pct) ?? t.budget?.max_tab_pct ?? 0) }; save("settings");
    if (!a.koeb && !a.saelg) return { ok: true, text: `Dagsbudget gemt: ${t.budget.max_handler ? `højst ${t.budget.max_handler} handler om dagen` : "intet loft på antal handler"}, ${t.budget.max_tab_pct ? `stop ved ${da(t.budget.max_tab_pct, 1)} % tab på en dag` : "intet tabsloft"}. Gælder papirkontoen.` };
  }
  if (a.nulstil) { t.paper = newPaper(num(a.start) || START_KONTO); save("settings"); return { ok: true, text: `Papirkontoen er nulstillet til ${da(t.paper.start, 0)}.`, html: paperHtml(paperValue(t.paper)) }; }
  const side = a.koeb ? "koeb" : a.saelg ? "saelg" : /^(k|b)/i.test(String(a.side || "")) ? "koeb" : /^s/i.test(String(a.side || "")) ? "saelg" : null;
  const sym = String(a.koeb || a.saelg || a.symbol || "").trim();
  const prices = {};
  let besked = "";
  if (side && sym) {
    const q = await quote(sym, api);
    prices[q.key] = q.kurs;
    const bc = budgetCheck(t.paper, t.budget, undefined, side);
    if (!bc.ok) return { ok: false, text: bc.grund };
    const antal = a.antal === "alt" && side === "saelg" ? t.paper.pos[q.key]?.antal : num(a.antal);
    const r = paperTrade(t.paper, { key: q.key, navn: q.navn, symbol: sym, side, antal, kurs: q.kurs });
    if (r.fejl) return { ok: false, text: r.fejl };
    t.paper = r.acc; save("settings");
    besked = `${side === "koeb" ? "Købt" : "Solgt"} ${Math.floor(antal)} stk. ${q.navn} til ${da(q.kurs)} på PAPIR${r.gevinst != null ? ` – ${r.gevinst >= 0 ? "gevinst" : "tab"} ${da(Math.abs(r.gevinst), 0)}` : ""}. `;
  }
  for (const [key, p] of Object.entries(t.paper.pos)) if (prices[key] == null) { try { prices[key] = (await quote(p.symbol || key, api)).kurs; } catch { /* bruger snitkurs */ } }
  remember(prices);
  const v = paperValue(t.paper, prices);
  const Ts = await import("./tjek-smart.js");
  const nxt = Ts.asksHtml(v.rows.length || v.lukkede ? [
    ["Hvad har jeg lært af mine handler?", "Gennemgå mine papirhandler: hvad gik godt, hvad gik skidt, og hvilket mønster ser du? Kort og ærligt."],
    ["Mod at købe og holde?", "Hvordan har min papirkonto klaret sig mod bare at købe og holde det samme fra start? Brug tallene."],
    v.rows.length ? ["Hvor skal mine stop ligge?", "Foreslå stop og mål for mine åbne papirpositioner ud fra udsvinget, og sæt alarmer ved stoppene."] : ["Find en ny øvelseshandel", "Scan mine aktier for udbrud"],
  ] : [["Find en øvelseshandel", "Scan mine aktier for udbrud"], ["Sæt et dagsbudget", "Sæt et dagsbudget på papirkontoen: højst 3 handler om dagen og stop ved 2 % tab."]]);
  return { ok: true, lead: besked, html: paperHtml(v) + nxt,
    text: `${besked}Papirkonto: ${da(v.total, 0)} (${v.afkast_pct >= 0 ? "+" : ""}${pc(v.afkast_pct)}), kontant ${da(v.kontant, 0)}, ${v.rows.length} åbne positioner${v.lukkede ? `, ${v.vundne} af ${v.lukkede} lukkede handler vundet` : ""}. Legepenge – ingen rigtige ordrer.` };
}
