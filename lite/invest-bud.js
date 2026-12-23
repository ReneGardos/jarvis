// Jarvis' bud: visning af den målte rangliste fra /api/markets/ideas + regnskab over, hvordan tidligere bud er gået.
// Rene funktioner (testes i node). Listen er en model, ikke en anbefaling – derfor vises grunde, risiko og resultatet af tidligere bud.
import { da, dir, keyOf, pct, sparkSvg } from "./invest.js";

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
export const MAX_DAYS = 90;
export const today = (now = new Date()) => new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);

/** Gem dagens bud (højst én gang pr. dag, de fem øverste) – så Jarvis senere kan vise, hvordan det gik. */
export function snapshotPicks(hist = [], res, dato = today()) {
  const bud = (res?.bud || []).slice(0, 5).filter((i) => i.kurs > 0).map((i) => ({ sym: i.symbol, navn: i.navn, kurs: i.kurs, score: i.score }));
  if (!bud.length || hist.some((h) => h.dato === dato)) return hist;
  return [...hist, { dato, bud }].slice(-MAX_DAYS);
}

/** Hvordan er tidligere bud gået? kurser: { symbol (små bogstaver): kurs nu }. Dagens egne bud tæller ikke med. */
export function pickRecord(hist = [], kurser = {}, dato = today()) {
  const rows = [];
  for (const h of hist) {
    if (h.dato >= dato) continue;
    for (const b of h.bud || []) { const nu = kurser[keyOf(b.sym)]; if (nu > 0 && b.kurs > 0) rows.push({ dato: h.dato, sym: b.sym, navn: b.navn, fra: b.kurs, nu, pct: Math.round((nu / b.kurs - 1) * 1000) / 10 }); }
  }
  if (!rows.length) return { antal: 0, dage: 0, rows: [] };
  const snit = Math.round((rows.reduce((s, r) => s + r.pct, 0) / rows.length) * 10) / 10;
  const perSym = new Map();                                  // samme papir flere dage i træk: vis det første bud
  for (const r of rows) if (!perSym.has(keyOf(r.sym))) perSym.set(keyOf(r.sym), r);
  return { antal: rows.length, dage: new Set(rows.map((r) => r.dato)).size, snit_pct: snit, positive_pct: Math.round((rows.filter((r) => r.pct > 0).length / rows.length) * 100),
    foerste: rows[0].dato, rows: [...perSym.values()].sort((a, b) => b.pct - a.pct) };
}

/** Kort over kurser nu for hele universet (til regnskabet over tidligere bud). */
export const priceMap = (res) => Object.fromEntries((res?.alle || []).map((i) => [keyOf(i.symbol), i.kurs]));

const RISK = { "Lav": "ok", "Middel": "mid", "Høj": "hot" };
const pill = (txt, cls = "") => `<span class="ivb-pill ${cls}">${esc(txt)}</span>`;

/** Scoren del for del: 50 er udgangspunktet, hver del lægger til eller trækker fra. */
export function breakdownHtml(dele) {
  const rows = Object.entries(dele || {}).filter(([, v]) => Math.abs(v) >= 0.05);
  if (!rows.length) return "";
  const max = Math.max(10, ...rows.map(([, v]) => Math.abs(v)));
  return `<details class="ivb-dele"><summary>Sådan er scoren regnet</summary><ul><li><span>Udgangspunkt</span><span></span><b>50</b></li>${rows.map(([k, v]) => { const w = Math.round((Math.abs(v) / max) * 50);
    return `<li><span>${esc(k)}</span><svg viewBox="0 0 100 8" preserveAspectRatio="none" aria-hidden="true"><rect class="mid" x="49.5" width="1" height="8"/><rect class="${v > 0 ? "pos" : "neg"}" x="${v > 0 ? 50 : 50 - w}" width="${w}" height="8" rx="2"/></svg><b class="iv-chg ${dir(v)}">${v > 0 ? "+" : ""}${da(v, 1)}</b></li>`; }).join("")}</ul></details>`;
}

/** Filtrér hele målingen (res.alle) på klasse og risiko og del den i bud (score ≥ 55) og svage (≤ 40). */
export function filterIdeas(res, { klasse = "alle", risiko = "alle" } = {}) {
  const K = { dk: "dansk aktie", us: "amerikansk aktie", krypto: "krypto" };
  if (klasse === "alle" && risiko === "alle") return { bud: res?.bud || [], svage: res?.svage || [], filtreret: false };
  const xs = (res?.alle || []).filter((i) => (klasse === "alle" || i.klasse === K[klasse]) && (risiko === "alle" || i.risiko === risiko));
  return { bud: xs.filter((i) => i.score >= 55).slice(0, 6), svage: xs.filter((i) => i.score <= 40).slice(-3).reverse(), filtreret: true, antal: xs.length };
}

const heatCls = (p) => (!Number.isFinite(p) ? "h0" : p >= 2 ? "u2" : p >= 0.4 ? "u1" : p <= -2 ? "d2" : p <= -0.4 ? "d1" : "h0");
/** Varmekort: alle målte papirer som felter, farvet efter dagens bevægelse (seneste lukkekurs mod dagen før). */
export function heatHtml(res) {
  const xs = (res?.alle || []).filter((i) => Number.isFinite(i.afkast_1d));
  if (xs.length < 6) return "";
  const grp = [["dansk aktie", "Danske aktier"], ["amerikansk aktie", "Amerikanske aktier"], ["krypto", "Krypto"], ["andet", "Andre"]];
  return `<div class="card"><h3>Varmekort</h3>${grp.map(([k, l]) => { const g = xs.filter((i) => i.klasse === k).sort((a, b) => b.afkast_1d - a.afkast_1d); return g.length ? `<h4 class="ivh-h">${l}</h4><div class="ivh">${g.map((i) => `<button type="button" class="ivh-t ${heatCls(i.afkast_1d)}" data-open="${esc(i.symbol)}" aria-label="${esc(i.navn)} ${pct(i.afkast_1d)}"><b>${esc(String(i.navn).slice(0, 12))}</b><small>${pct(i.afkast_1d)}</small></button>`).join("")}</div>` : ""; }).join("")}
    <p class="muted iv-small">Farven viser seneste dags bevægelse (lukkekurs mod dagen før). Tryk på et felt for graf og nyheder.</p></div>`;
}

/** Efterprøvning måned for måned: toppen mod gennemsnittet. */
export function backtestHtml(e) {
  if (!e?.raekke?.length) return "";
  const max = Math.max(4, ...e.raekke.flatMap((r) => [Math.abs(r.top_pct), Math.abs(r.alle_pct)])), H = 60, bw = 100 / e.raekke.length;
  const bar = (v, x, cls) => { const h = (Math.abs(v) / max) * (H / 2 - 2); return `<rect class="${cls}" x="${x.toFixed(2)}" y="${(v >= 0 ? H / 2 - h : H / 2).toFixed(2)}" width="${(bw * 0.36).toFixed(2)}" height="${Math.max(0.6, h).toFixed(2)}"/>`; };
  return `<div class="card"><h3>Holder opskriften? Efterprøvet måned for måned</h3>
    <div class="iv-hero"><div><b>${e.slog_snittet} af ${e.perioder}</b><small>måneder slog toppen gennemsnittet</small></div><div class="${dir(e.forskel_pct)}"><b>${pct(e.forskel_pct)}</b><small>forskel pr. måned i snit</small></div><div><b>${pct(e.top_snit_pct)} / ${pct(e.alle_snit_pct)}</b><small>top ${e.top_antal} / alle, pr. måned</small></div></div>
    <svg class="ivb-bt" viewBox="0 0 100 ${H}" preserveAspectRatio="none" role="img" aria-label="Afkast pr. måned: top ${e.top_antal} mod alle papirer, ældste måned til venstre"><line x1="0" x2="100" y1="${H / 2}" y2="${H / 2}"/>${e.raekke.map((r, k) => bar(r.top_pct, k * bw + bw * 0.1, "top") + bar(r.alle_pct, k * bw + bw * 0.52, "alle")).join("")}</svg>
    <p class="iv-small muted"><span class="ivb-key ivb-k1"></span> Top ${e.top_antal} efter score <span class="ivb-key ivb-k2"></span> Alle papirer · ældste måned til venstre</p>
    <p class="muted iv-small">${e.forskel_pct > 0.3 && e.slog_snittet > e.perioder / 2 ? "I denne periode klarede toppen sig bedre end gennemsnittet." : "I denne periode gav scoren INGEN tydelig fordel."} ${e.perioder} måneder og ${e.top_antal} papirer er lidt at dømme på, og der er ikke regnet handelsomkostninger med.</p></div>`;
}

/** Stresstest: hvad koster et markedsfald, hvis beholdningen følger markedet som det seneste år (fald × beta)? Ren funktion. */
export function stress(r, total, falds = [10, 20, 30]) {
  if (!r || !(total > 0)) return [];
  const beta = Number.isFinite(r.beta) ? r.beta : null;
  const rows = [{ navn: "En dårlig dag (1 af 20 dage er værre)", pct: -r.vaerste_dag_95_pct }];
  if (beta != null) for (const f of falds) rows.push({ navn: `Markedet falder ${f} %`, pct: -f * beta });
  if (Number.isFinite(r.stoerste_fald_pct)) rows.push({ navn: "Samme fald som det største det seneste år", pct: r.stoerste_fald_pct });
  return rows.filter((x) => Number.isFinite(x.pct)).map((x) => ({ ...x, pct: Math.max(-100, x.pct), kr: Math.round((total * Math.max(-100, x.pct)) / 100) }));
}

export function stressHtml(r, total) {
  const rows = stress(r, total);
  if (!rows.length) return "";
  return `<h4>Stresstest</h4><ul class="ivs">${rows.map((x) => `<li><span>${esc(x.navn)}</span><b class="iv-chg down">${da(x.kr, 0)} kr.</b><small class="muted">${pct(x.pct)}</small></li>`).join("")}</ul>
    <p class="muted iv-small">Regnet på en beholdning på ${da(total, 0)} kr.${Number.isFinite(r.beta) ? ` Markedsfald er ganget med beta ${da(r.beta, 2)} – et overslag, ikke en grænse: det kan gå værre.` : ""}</p>`;
}

const trendTxt = (d) => (Number.isFinite(d) && Math.abs(d) >= 3 ? `<small class="iv-chg ${dir(d)}">${d > 0 ? "▲ +" : "▼ "}${d} på en uge</small>` : "");

/** Hvem er på vej op og ned i scoren i forhold til for en uge siden (mindst 3 point)? Ren funktion. */
export function scoreMoves(res, n = 3) {
  const xs = (res?.alle || []).filter((i) => Number.isFinite(i.score_aendring) && Math.abs(i.score_aendring) >= 3);
  return { op: xs.filter((i) => i.score_aendring > 0).sort((a, b) => b.score_aendring - a.score_aendring).slice(0, n), ned: xs.filter((i) => i.score_aendring < 0).sort((a, b) => a.score_aendring - b.score_aendring).slice(0, n) };
}

export function scoreMovesHtml(res) {
  const m = scoreMoves(res);
  if (!m.op.length && !m.ned.length) return "";
  const li = (i) => `<li class="iv-row"><button type="button" class="iv-rowb ivb-rec" data-open="${esc(i.symbol)}"><span class="iv-name"><b>${esc(i.navn)}</b><small>score ${i.score_uge_siden} → ${i.score}</small></span><span class="iv-px"><b class="iv-chg ${dir(i.score_aendring)}">${i.score_aendring > 0 ? "+" : ""}${i.score_aendring}</b></span></button></li>`;
  return `<div class="card"><h3>Score i bevægelse</h3>${m.op.length ? `<h4 class="ivh-h">På vej op den seneste uge</h4><ul class="iv-list">${m.op.map(li).join("")}</ul>` : ""}${m.ned.length ? `<h4 class="ivh-h">På vej ned den seneste uge</h4><ul class="iv-list">${m.ned.map(li).join("")}</ul>` : ""}
    <p class="muted iv-small">Samme måling i dag og for fem handelsdage siden (uden dagens nyheder). En stigende score er ikke et løfte om stigende kurs.</p></div>`;
}

/** Hvad nu hvis: sammenlign risikoen før og efter et tænkt køb. Ren funktion → rækker. */
export function whatIf(before, after) {
  if (!before || !after) return [];
  const row = (navn, k, dec, lavere) => (Number.isFinite(before[k]) && Number.isFinite(after[k]) ? { navn, foer: before[k], efter: after[k], dec, bedre: Math.abs(after[k] - before[k]) < 10 ** -dec / 2 ? null : (after[k] < before[k]) === lavere } : null);
  return [row("Udsving om året (%)", "udsving_pct", 1, true), row("En dårlig dag (%)", "vaerste_dag_95_pct", 2, true), row("Beta mod S&P 500", "beta", 2, true), row("Spredningen dæmper udsving med (%)", "spredning_gevinst_pct", 0, false)].filter(Boolean);
}

export function whatIfHtml(h, navn) {
  const rows = whatIf(h?.foer, h?.efter);
  if (!rows.length) return "";
  const ud = rows[0], txt = ud.bedre == null ? "ændrer næsten ikke udsvingene" : ud.bedre ? "sænker udsvingene" : "øger udsvingene";
  return `<div class="ivw"><p><b>Hvis du lagde ${da(h.kr, 0)} kr. i ${esc(navn || h.sym)}</b> – det ${txt} i beholdningen.</p>
    <table class="ivw-t"><thead><tr><th></th><th>Nu</th><th>Med købet</th></tr></thead><tbody>${rows.map((r) => `<tr><th>${esc(r.navn)}</th><td>${da(r.foer, r.dec)}</td><td class="${r.bedre == null ? "" : r.bedre ? "up" : "down"}">${da(r.efter, r.dec)}</td></tr>`).join("")}</tbody></table>
    <p class="muted iv-small">Kun en beregning af risiko ud fra det seneste års kurser – den siger intet om, hvorvidt købet er en god idé.</p></div>`;
}

/** Nyt siden sidst: hvem er kommet på listen over bud, og hvem er røget ud, i forhold til den seneste gemte dag før i dag? Ren funktion. */
export function sinceLast(hist = [], res, dato = today()) {
  const før = [...hist].reverse().find((h) => h.dato < dato && h.bud?.length), nu = (res?.bud || []).slice(0, 5);
  if (!før || !nu.length) return null;
  const gl = new Map(før.bud.map((b) => [keyOf(b.sym), b])), ny = new Set(nu.map((i) => keyOf(i.symbol)));
  const alle = new Map((res.alle || []).map((i) => [keyOf(i.symbol), i]));
  return { dato: før.dato, nye: nu.filter((i) => !gl.has(keyOf(i.symbol))).map((i) => ({ sym: i.symbol, navn: i.navn, score: i.score })),
    ude: før.bud.filter((b) => !ny.has(keyOf(b.sym))).map((b) => ({ sym: b.sym, navn: b.navn, score_foer: b.score, score: alle.get(keyOf(b.sym))?.score ?? null })) };
}

export function sinceLastHtml(d) {
  if (!d || (!d.nye.length && !d.ude.length)) return "";
  const dag = new Date(`${d.dato}T12:00:00`).toLocaleDateString("da-DK", { weekday: "long", day: "numeric", month: "short" });
  const knap = (x, txt) => `<button type="button" class="iv-chip" data-open="${esc(x.sym)}">${esc(x.navn)} <small>${txt}</small></button>`;
  return `<div class="card"><h3>Nyt siden ${esc(dag)}</h3>
    ${d.nye.length ? `<p class="iv-small">Nye blandt de fem øverste:</p><div class="iv-chips">${d.nye.map((x) => knap(x, `score ${x.score}`)).join("")}</div>` : ""}
    ${d.ude.length ? `<p class="iv-small">Ikke længere blandt de fem øverste:</p><div class="iv-chips">${d.ude.map((x) => knap(x, x.score != null ? `${x.score_foer} → ${x.score}` : `var ${x.score_foer}`)).join("")}</div>` : ""}
    <p class="muted iv-small">At et papir ryger af listen, betyder kun, at scoren er faldet eller andre er steget – ikke at det skal sælges.</p></div>`;
}

/** Score-mærke til en række på Min liste. */
export function scoreBadge(res, sym) {
  const i = (res?.alle || []).find((x) => keyOf(x.symbol) === keyOf(sym) || x.key === keyOf(sym));
  return i ? `<span class="ivb-badge ${i.score >= 55 ? "up" : i.score <= 40 ? "down" : "flat"}" title="Jarvis' måling: ${i.score} af 100">${i.score}</span>` : "";
}

const MAX_VALUE_DAYS = 400;
/** Gem beholdningens værdi én gang pr. dag (dagens tal overskrives med det seneste). Ren funktion. */
export function snapshotValue(hist = [], vaerdi, dato = today()) {
  if (!(vaerdi > 0)) return hist;
  const v = Math.round(vaerdi), sidste = hist[hist.length - 1];
  if (sidste?.dato === dato) return sidste.v === v ? hist : [...hist.slice(0, -1), { dato, v }];
  return [...hist, { dato, v }].slice(-MAX_VALUE_DAYS);
}

/** Værdi over tid: ændring siden første måling, bedste og værste dag. Ren funktion. */
export function valueStats(hist = []) {
  if (hist.length < 2) return null;
  const første = hist[0], sidst = hist[hist.length - 1];
  const dage = hist.slice(1).map((h, k) => ({ dato: h.dato, kr: h.v - hist[k].v, pct: hist[k].v ? Math.round((h.v / hist[k].v - 1) * 1000) / 10 : 0 }));
  const top = Math.max(...hist.map((h) => h.v));
  return { fra: første.dato, dage: hist.length, kr: sidst.v - første.v, pct: Math.round((sidst.v / første.v - 1) * 1000) / 10, fra_top_pct: Math.round((sidst.v / top - 1) * 1000) / 10,
    bedste: dage.reduce((a, b) => (b.kr > a.kr ? b : a)), vaerste: dage.reduce((a, b) => (b.kr < a.kr ? b : a)) };
}

export function valueHistHtml(hist = []) {
  const st = valueStats(hist);
  if (!st) return hist.length ? `<div class="card"><h3>Værdi over tid</h3><p class="muted iv-small">Jarvis gemmer beholdningens værdi hver dag, du åbner Investering. Kurven kommer, når der er to dage.</p></div>` : "";
  const d = (x) => new Date(`${x}T12:00:00`).toLocaleDateString("da-DK", { day: "numeric", month: "short" });
  return `<div class="card"><h3>Værdi over tid</h3>
    <div class="iv-hero"><div class="${dir(st.kr)}"><b>${st.kr >= 0 ? "+" : ""}${da(st.kr, 0)} kr</b><small>siden ${d(st.fra)} (${pct(st.pct)})</small></div>
      <div class="up"><b>+${da(Math.max(0, st.bedste.kr), 0)} kr</b><small>bedste dag (${d(st.bedste.dato)})</small></div><div class="down"><b>${da(Math.min(0, st.vaerste.kr), 0)} kr</b><small>værste dag (${d(st.vaerste.dato)})</small></div></div>
    <div class="ivv">${sparkSvg(hist.map((h) => h.v), dir(st.kr))}</div>
    <p class="muted iv-small">${st.dage} dage målt${st.fra_top_pct < -0.5 ? ` · ${pct(st.fra_top_pct)} fra toppen` : ""}. Tallene er beholdningens værdi – køb og salg undervejs tæller med, så det er ikke et rent afkast. Gemt på denne enhed.</p></div>`;
}

/** Markedsklima (res.klima): bredden i de målte papirer. */
export function regimeHtml(k) {
  if (!k) return "";
  const cls = k.navn === "Medvind" ? "up" : k.navn === "Modvind" ? "down" : "flat";
  return `<div class="card ivk"><h3>Markedsklima: <span class="iv-chg ${cls}">${esc(k.navn)}</span></h3>
    <svg class="ivk-bar" viewBox="0 0 100 8" preserveAspectRatio="none" role="img" aria-label="${k.optrend} i optrend, ${k.nedtrend} i nedtrend af ${k.antal}"><rect class="mid" width="100" height="8" rx="3"/><rect class="pos" width="${(k.optrend / k.antal) * 100}" height="8" rx="3"/><rect class="neg" x="${100 - (k.nedtrend / k.antal) * 100}" width="${(k.nedtrend / k.antal) * 100}" height="8" rx="3"/></svg>
    <p class="iv-small">${k.optrend} af ${k.antal} målte papirer i optrend · ${k.nedtrend} i nedtrend · ${k.steget_3m} steget på 3 måneder · snit-score ${k.snit_score}</p>
    <p class="muted iv-small">${esc(k.tekst)}</p></div>`;
}

/** For og imod for ét papir (svaret fra /api/markets/thesis). */
export function thesisHtml(t) {
  if (!t) return "";
  const li = (p, cls) => `<li class="${cls}">${esc(p.tekst)}${p.kilde?.url ? ` <a class="ivth-src" href="${esc(p.kilde.url)}" target="_blank" rel="noopener" title="${esc(p.kilde.titel)}">kilde</a>` : ""}</li>`;
  return `<div class="ivth"><h4>For og imod</h4>${t.kort ? `<p>${esc(t.kort)}</p>` : ""}
    <div class="ivth-cols"><div><h5>Taler for</h5>${t.for?.length ? `<ul class="ivb-why">${t.for.map((p) => li(p, "pro")).join("")}</ul>` : `<p class="muted iv-small">Målingen finder ikke noget, der taler tydeligt for lige nu.</p>`}</div>
      <div><h5>Taler imod</h5>${t.imod?.length ? `<ul class="ivb-why">${t.imod.map((p) => li(p, "con")).join("")}</ul>` : `<p class="muted iv-small">Ingen advarsler i målingen – det betyder ikke, at der ingen risiko er.</p>`}</div></div>
    ${t.hold_oeje?.length ? `<h5>Hold øje med</h5><ul class="iv-small">${t.hold_oeje.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : ""}
    <p class="muted iv-small">${t.metode === "AI" ? "Skrevet af AI. " : "AI svarede ikke – her er målingens egne punkter. "}${esc(t.forbehold || "")}</p></div>`;
}

/** Jarvis' tjek af beholdningen: faste regler på risikoberegningen + dagens måling. Ren funktion → fund sorteret efter alvor.
 *  risk = svaret fra /api/markets/risk, res = /api/markets/ideas (må mangle), navne = { key: navn }. */
export function checkup(risk, res = null, navne = {}) {
  if (!risk?.bidrag?.length) return [];
  const n = (s) => navne[keyOf(s)] || s, out = [], add = (niveau, titel, tekst) => out.push({ niveau, titel, tekst });
  const top = [...risk.bidrag].sort((a, b) => b.vaegt_pct - a.vaegt_pct)[0];
  if (risk.bidrag.length === 1) add(2, "Kun ét papir", `Hele beholdningen står i ${n(top.symbol)}. Der er ingen spredning til at dæmpe et fald.`);
  else if (top.vaegt_pct >= 40) add(2, "Ét papir fylder meget", `${n(top.symbol)} udgør ${da(top.vaegt_pct, 0)} % af beholdningen.`);
  else if (top.vaegt_pct >= 25) add(1, "Ét papir fylder en del", `${n(top.symbol)} udgør ${da(top.vaegt_pct, 0)} % af beholdningen.`);
  for (const b of risk.bidrag) if (b.andel_af_risiko_pct >= 30 && b.andel_af_risiko_pct >= b.vaegt_pct * 1.5) add(1, "Risikoen er skævt fordelt", `${n(b.symbol)} fylder ${da(b.vaegt_pct, 0)} % men står for ${da(b.andel_af_risiko_pct, 0)} % af udsvingene.`);
  const par = (risk.foelges_ad || []).filter((p) => p.korrelation >= 0.75);
  if (par.length) add(1, "Papirer, der følges ad", `${par.map((p) => `${n(p.a)} og ${n(p.b)}`).join(", ")} bevæger sig næsten ens – de spreder ikke risikoen ret meget.`);
  if (risk.bidrag.length > 1 && risk.spredning_gevinst_pct < 10) add(1, "Lille effekt af spredningen", "Papirerne svinger næsten i takt, så beholdningen opfører sig som ét papir.");
  if (risk.udsving_pct >= 35) add(2, "Store udsving", `Beholdningen har svinget ca. ${da(risk.udsving_pct, 0)} % om året – fald på en tredjedel eller mere er set ved det niveau.`);
  if (Number.isFinite(risk.beta) && risk.beta >= 1.4) add(1, "Følsom over for markedet", `Beta ${da(risk.beta, 2)}: falder markedet 10 %, har beholdningen typisk fulgt med ned med ca. ${da(risk.beta * 10, 0)} %.`);
  const maalt = new Map((res?.alle || []).map((i) => [keyOf(i.symbol), i]));
  const svage = risk.bidrag.map((b) => maalt.get(keyOf(b.symbol))).filter((i) => i && i.score <= 40);
  if (svage.length) add(1, "Papirer med lav score", `${svage.map((i) => `${i.navn} (${i.score})`).join(", ")} ligger lavt i Jarvis' måling lige nu. Det er en måling af kursens bevægelser, ikke en opfordring til at sælge.`);
  if (res?.klima?.navn === "Modvind") add(1, "Markedet er i modvind", "Mange af de målte papirer ligger i nedtrend lige nu.");
  if (!out.length) add(0, "Ingen røde flag i målingen", "Vægte, spredning og udsving ligger inden for de grænser, Jarvis tjekker. Det er ikke en garanti mod tab.");
  return out.sort((a, b) => b.niveau - a.niveau);
}

export function checkupHtml(fund) {
  if (!fund?.length) return "";
  return `<div class="card"><h3>Jarvis' tjek af min beholdning</h3><ul class="ivc">${fund.map((f) => `<li class="n${f.niveau}"><b>${esc(f.titel)}</b><span>${esc(f.tekst)}</span></li>`).join("")}</ul>
    <p class="muted iv-small">Faste regler på det seneste års kurser og dagens måling. Jarvis kender ikke din økonomi eller tidshorisont – det er observationer, ikke råd om at købe eller sælge.</p></div>`;
}

/** Jarvis' måling af ét papir til papirsiden: score, plads på listen og delene. */
export function scoreBlock(res, sym) {
  const alle = res?.alle || [], k = alle.findIndex((i) => keyOf(i.symbol) === keyOf(sym) || i.key === keyOf(sym));
  if (k < 0) return "";
  const i = alle[k];
  return `<h4>Jarvis' måling</h4><svg class="ivb-meter${i.score <= 40 ? " lav" : ""}" viewBox="0 0 100 6" preserveAspectRatio="none" role="img" aria-label="Score ${i.score} af 100"><rect class="bg" width="100" height="6" rx="3"/><rect class="fg" width="${Math.max(4, Math.min(100, i.score))}" height="6" rx="3"/></svg>
    <p><b>${i.score} af 100</b> · nr. ${k + 1} af ${alle.length} målte · ${esc(i.type || "")} · risiko ${esc(String(i.risiko || "").toLowerCase())}</p>
    ${(i.grunde || []).length || (i.advarsler || []).length ? `<ul class="ivb-why">${(i.grunde || []).map((g) => `<li class="pro">${esc(g)}</li>`).join("")}${(i.advarsler || []).map((g) => `<li class="con">${esc(g)}</li>`).join("")}</ul>` : ""}
    ${breakdownHtml(i.dele)}<p class="muted iv-small">En måling af kursens bevægelser – ikke en anbefaling.</p>`;
}

/** Dagens temaer i nyhederne (svaret fra /api/markets/digest). */
export function digestHtml(d) {
  if (!d?.temaer?.length) return "";
  return `<div class="card"><h3>Dagens temaer</h3><ul class="ivt">${d.temaer.map((t) => `<li><details><summary><b>${esc(t.tema)}</b> <small class="muted">${t.antal} overskrift${t.antal === 1 ? "" : "er"}</small>${t.resume ? `<span>${esc(t.resume)}</span>` : ""}</summary>
      <ul>${t.overskrifter.map((o) => `<li><a href="${esc(o.url)}" target="_blank" rel="noopener">${esc(o.titel)}</a>${o.kilde ? ` <small class="muted">${esc(o.kilde)}</small>` : ""}</li>`).join("")}</ul></details></li>`).join("")}</ul>
    <p class="muted iv-small">${d.metode === "AI" ? "Sætningerne er skrevet af AI ud fra overskrifterne. " : ""}${esc(d.forbehold || "")}</p></div>`;
}

const RTXT = (v) => (v >= 30 ? "højt" : v >= 18 ? "middel" : "lavt");
/** Risiko i beholdningen (svaret fra /api/markets/risk). navne: { symbol: navn }. */
export function riskHtml(r, navne = {}, total = 0, hvis = null) {
  if (!r) return "";
  const n = (s) => esc(navne[keyOf(s)] || s);
  return `<div class="card"><h3>Risiko i min beholdning</h3>
    <div class="iv-hero"><div><b>${da(r.udsving_pct, 0)} %</b><small>udsving om året (${RTXT(r.udsving_pct)})</small></div><div class="down"><b>−${da(r.vaerste_dag_95_pct, 1)} %</b><small>en dårlig dag (1 af 20 dage er værre)</small></div><div class="down"><b>${da(r.stoerste_fald_pct, 0)} %</b><small>største fald det seneste år</small></div>
      ${r.beta != null ? `<div><b>${da(r.beta, 2)}</b><small>beta mod S&amp;P 500 (1 = følger markedet)</small></div>` : ""}</div>
    <h4>Hvem står for risikoen</h4><ul class="ivr">${r.bidrag.map((b) => `<li><span>${n(b.symbol)}</span><svg viewBox="0 0 100 8" preserveAspectRatio="none" aria-hidden="true"><rect class="bg" width="100" height="8" rx="3"/><rect class="fg" width="${Math.max(1, Math.min(100, b.andel_af_risiko_pct))}" height="8" rx="3"/></svg><b>${da(b.andel_af_risiko_pct, 0)} %</b><small class="muted">fylder ${da(b.vaegt_pct, 0)} %</small></li>`).join("")}</ul>
    ${r.foelges_ad?.length ? `<p class="iv-small">Følges mest ad: ${r.foelges_ad.filter((p) => p.korrelation >= 0.5).map((p) => `${n(p.a)} og ${n(p.b)} (${da(p.korrelation, 2)})`).join(", ") || "ingen papirer følges tæt ad"}.${r.modsat?.length ? ` Går mest hver sin vej: ${r.modsat.map((p) => `${n(p.a)} og ${n(p.b)} (${da(p.korrelation, 2)})`).join(", ")}.` : ""}</p>` : ""}
    <p class="iv-small">${r.spredning_gevinst_pct >= 15 ? `Spredningen sænker udsvingene med ca. ${da(r.spredning_gevinst_pct, 0)} % i forhold til papirerne hver for sig.` : "Papirerne svinger næsten i takt – spredningen dæmper ikke udsvingene ret meget."}</p>
    ${stressHtml(r, total)}
    ${hvis === false ? "" : `<h4>Hvad nu hvis?</h4><form class="iv-form" data-form="hvis"><input name="sym" placeholder="Papir, fx novo, MSFT, btc" required aria-label="Papir"/><input name="kr" inputmode="decimal" placeholder="Beløb i kr." required aria-label="Beløb i kroner"/><button class="btn sub sm"${hvis?.busy ? " disabled" : ""}>${hvis?.busy ? "Regner …" : "Regn"}</button></form>`}
    ${hvis?.fejl ? `<p class="iv-note">${esc(hvis.fejl)}</p>` : ""}${hvis?.efter ? whatIfHtml({ ...hvis, foer: r }, navne[keyOf(hvis.sym)]) : ""}
    ${r.mangler?.length ? `<p class="muted iv-small">Ikke med (for få kurser): ${r.mangler.map(esc).join(", ")}.</p>` : ""}
    <p class="muted iv-small">${esc(r.forbehold || "")} Regnet på ${r.dage} handelsdage.</p></div>`;
}

export function ideaCard(i, nr, { compact = false, weak = false, chat = false } = {}) {
  const meter = `<svg class="ivb-meter" viewBox="0 0 100 6" preserveAspectRatio="none" role="img" aria-label="Score ${i.score} af 100"><rect class="bg" width="100" height="6" rx="3"/><rect class="fg" width="${Math.max(4, Math.min(100, i.score))}" height="6" rx="3"/></svg>`;
  if (compact) return `<li class="ivb-mini"><button type="button" class="iv-rowb" data-open="${esc(i.symbol)}"><span class="iv-name"><b>${nr}. ${esc(i.navn)}</b><small>${esc(i.grunde?.[0] || i.advarsler?.[0] || i.klasse || "")}</small></span>
    ${sparkSvg(i.spark, dir(i.afkast_3m))}<span class="iv-px"><b>${i.score}</b><small class="muted">score</small></span></button></li>`;
  return `<li class="ivb-card${weak ? " weak" : ""}"><div class="ivb-top"><span class="ivb-nr">${nr}</span><div class="ivb-name"><b>${esc(i.navn)}</b><small>${esc(i.symbol)} · ${esc(i.klasse || "")}</small></div>
      <div class="ivb-score"><b>${i.score}</b><small>af 100</small>${trendTxt(i.score_aendring)}</div></div>
    ${meter}
    <div class="ivb-pills">${pill(i.type, i.type === "Momentum" ? "up" : i.type === "Svag" ? "down" : "")}${pill(`Risiko: ${i.risiko}`, RISK[i.risiko] || "")}${pill(`3 mdr. ${pct(i.afkast_3m)}`)}${pill(`1 år ${pct(i.afkast_1aar)}`)}</div>
    ${i.grunde?.length ? `<ul class="ivb-why">${i.grunde.map((g) => `<li>${esc(g)}</li>`).join("")}</ul>` : ""}
    ${i.advarsler?.length ? `<ul class="ivb-warn">${i.advarsler.map((g) => `<li>${esc(g)}</li>`).join("")}</ul>` : ""}
    ${i.dele && !chat ? breakdownHtml(i.dele) : ""}
    ${i.nyheder?.length ? `<p class="ivb-news">${i.nyheder.map((n) => `<a href="${esc(n.url)}" target="_blank" rel="noopener">${esc(n.titel)}</a>`).join("<br>")}</p>` : ""}
    <div class="iv-acts"><button type="button" class="btn sub sm" ${chat ? `data-mk="open:${esc(i.symbol)}"` : `data-open="${esc(i.symbol)}"`}>Se graf og nyheder</button>${chat ? `<button type="button" class="btn sub sm" data-mk="sim:${esc(i.symbol)}">Test en handel</button><button type="button" class="btn ghost sm" data-mk="watch:${esc(i.symbol)}">＋ Min liste</button>` : weak ? "" : `<button type="button" class="btn sub sm" data-bud-sim="${esc(i.symbol)}">Test en handel</button><button type="button" class="btn ghost sm" data-bud-watch="${esc(i.symbol)}">＋ Min liste</button>`}</div></li>`;
}

export function recordHtml(rec) {
  if (!rec?.antal) return `<div class="card"><h3>Sådan er Jarvis' bud gået</h3><p class="muted iv-small">Jarvis gemmer dagens fem øverste bud, hver gang du åbner siden. Fra i morgen kan du se her, hvordan de er gået – også når de går dårligt.</p></div>`;
  return `<div class="card"><h3>Sådan er Jarvis' bud gået</h3>
    <div class="iv-hero"><div class="${dir(rec.snit_pct)}"><b>${pct(rec.snit_pct)}</b><small>i snit pr. bud</small></div><div><b>${rec.positive_pct} %</b><small>af buddene er steget</small></div><div><b>${rec.antal}</b><small>bud over ${rec.dage} dag${rec.dage > 1 ? "e" : ""} (siden ${esc(rec.foerste)})</small></div></div>
    <ul class="iv-list">${rec.rows.slice(0, 8).map((r) => `<li class="iv-row"><button type="button" class="iv-rowb ivb-rec" data-open="${esc(r.sym)}"><span class="iv-name"><b>${esc(r.navn)}</b><small>bud ${esc(r.dato)} ved ${da(r.fra)}</small></span><span class="iv-px"><b>${da(r.nu)}</b><span class="iv-chg ${dir(r.pct)}">${pct(r.pct)}</span></span></button></li>`).join("")}</ul>
    <p class="muted iv-small">${rec.antal < 30 ? "Få bud endnu – tallene siger ikke meget, før der er gået nogle uger. " : ""}Regnet fra kursen den dag, buddet blev vist, til seneste lukkekurs. Uden handelsomkostninger og valutakurs.</p></div>`;
}

/** Hele fanen "Jarvis' bud". res = svaret fra /api/markets/ideas. filter = { klasse: alle|dk|us|krypto, risiko: alle|Lav|Middel|Høj }. */
export function budHtml(res, { record = null, busy = false, fejl = "", filter = {}, siden = null } = {}) {
  if (!res) return `<div class="card"><h3>Jarvis' bud</h3><p class="muted">${fejl ? esc(fejl) : busy ? "Jarvis gennemgår omkring 30 aktier og mønter – det tager et øjeblik …" : "Henter …"}</p>${fejl ? `<button type="button" class="btn sub sm" data-act="bud">Prøv igen</button>` : ""}</div>`;
  const t = res.tilbageblik, f = filterIdeas(res, filter), kl = filter.klasse || "alle", ri = filter.risiko || "alle";
  const chip = (attr, k, l, on) => `<button type="button" class="iv-chip${on ? " on" : ""}" data-${attr}="${k}" aria-pressed="${on}">${l}</button>`;
  const filtre = `<div class="iv-chips iv-filter" role="group" aria-label="Vis">${[["alle", "Alle"], ["dk", "Danske"], ["us", "USA"], ["krypto", "Krypto"]].map(([k, l]) => chip("bud-k", k, l, kl === k)).join("")}</div>
    <div class="iv-chips iv-filter" role="group" aria-label="Risiko">${[["alle", "Al risiko"], ["Lav", "Lav"], ["Middel", "Middel"], ["Høj", "Høj"]].map(([k, l]) => chip("bud-r", k, l, ri === k)).join("")}</div>`;
  const tb = res.efterproevning ? backtestHtml(res.efterproevning) : t ? `<div class="card"><h3>Holdt opskriften sidst?</h3><p class="iv-small">De ${t.top_antal} papirer, der havde højest score for ${t.dage} handelsdage siden, har siden givet <b class="iv-chg ${dir(t.top_snit_pct)}">${pct(t.top_snit_pct)}</b> i snit.
      Alle ${t.antal} papirer gav <b>${pct(t.alle_snit_pct)}</b>, og de ${t.top_antal} laveste gav <b class="iv-chg ${dir(t.bund_snit_pct)}">${pct(t.bund_snit_pct)}</b>.</p>
    <p class="muted iv-small">${t.top_snit_pct > t.alle_snit_pct ? "Denne gang klarede toppen sig bedre end gennemsnittet." : "Denne gang klarede toppen sig IKKE bedre end gennemsnittet."} Ét tilbageblik er ikke et bevis – det kan gå omvendt næste gang.</p></div>` : "";
  return `${regimeHtml(res.klima)}<div class="card ivb"><h3>Jarvis' bud lige nu</h3>
      <p class="muted iv-small">${res.univers} aktier og mønter målt${res.tid ? ` kl. ${new Date(res.tid * 1000).toLocaleTimeString("da-DK", { hour: "2-digit", minute: "2-digit" })}` : ""} · <a href="#" data-act="bud">Mål igen</a></p>
      ${filtre}
      ${f.bud.length ? `<ol class="ivb-list">${f.bud.map((i, k) => ideaCard(i, k + 1)).join("")}</ol>` : `<p>${f.filtreret ? `Ingen af de ${f.antal} papirer i dette udsnit scorer 55 eller mere lige nu.` : "Ingen papirer scorer højt nok lige nu (55 eller mere). Det er også et svar: markedet giver ikke et tydeligt signal."}</p>`}
      <p class="iv-note">${esc(res.forbehold || "")}</p></div>
    ${sinceLastHtml(siden)}${scoreMovesHtml(res)}${recordHtml(record)}${tb}${heatHtml(res)}
    ${f.svage.length ? `<div class="card ivb"><h3>Svagest lige nu</h3><ol class="ivb-list">${f.svage.map((i, k) => ideaCard(i, k + 1, { weak: true })).join("")}</ol></div>` : ""}
    <div class="card"><h3>Sådan laver Jarvis listen</h3><p class="iv-small">${esc(res.metode || "")}</p>
      <details class="iv-small"><summary>Alle ${res.alle?.length || 0} papirer efter score</summary><ul class="iv-list">${(res.alle || []).map((i) => `<li class="iv-row"><button type="button" class="iv-rowb ivb-rec" data-open="${esc(i.symbol)}"><span class="iv-name"><b>${esc(i.navn)}</b><small>${esc(i.type || "")} · risiko ${esc(String(i.risiko).toLowerCase())}</small></span><span class="iv-px"><b>${i.score}</b></span></button></li>`).join("")}</ul></details>
      ${res.sprunget_over ? `<p class="muted iv-small">${res.sprunget_over} papir${res.sprunget_over > 1 ? "er" : ""} kunne ikke måles (ingen kurser eller for kort historik).</p>` : ""}</div>`;
}

/** Tre øverste bud til Overblik. */
export function budTeaser(res, busy) {
  if (!res) return `<div class="card"><h3>Jarvis' bud</h3><p class="muted">${busy ? "Måler markedet …" : "Henter …"}</p></div>`;
  if (!res.bud?.length) return `<div class="card"><h3>Jarvis' bud</h3><p class="muted iv-small">Ingen papirer scorer højt nok lige nu.</p><button type="button" class="btn sub sm" data-tab="bud">Se målingen</button></div>`;
  return `<div class="card"><h3>Jarvis' bud</h3><ul class="iv-list">${res.bud.slice(0, 3).map((i, k) => ideaCard(i, k + 1, { compact: true })).join("")}</ul>
    <button type="button" class="btn sub sm" data-tab="bud">Se alle bud og begrundelser</button></div>`;
}

/** Kortet i chatten ("hvad er dine bedste bud?"). */
export function budChatHtml(res) {
  if (!res?.bud?.length) return `<div class="card"><h3>Jarvis' bud</h3><p>Ingen papirer scorer højt nok lige nu. ${esc(res?.forbehold || "")}</p></div>`;
  return `<div class="card ivb"><h3>Jarvis' bud lige nu</h3><ol class="ivb-list">${res.bud.slice(0, 5).map((i, k) => ideaCard(i, k + 1, { chat: true })).join("")}</ol><p class="iv-note">${esc(res.forbehold || "")}</p></div>`;
}

export function budText(res) {
  if (!res?.bud?.length) return `Ingen papirer scorer højt nok lige nu (målt på ${res?.univers || 0} aktier og mønter). ${res?.forbehold || ""}`;
  const t = res.tilbageblik;
  return [`Jarvis' målte rangliste (${res.univers} aktier og mønter) – ikke en anbefaling:`,
    ...res.bud.slice(0, 5).map((i, k) => `${k + 1}. ${i.navn} – score ${i.score}, risiko ${i.risiko.toLowerCase()}: ${[...(i.grunde || []), ...(i.advarsler || []).map((a) => `OBS ${a}`)].join("; ")}`),
    t ? `Tilbageblik: toppen for ${t.dage} handelsdage siden gav ${pct(t.top_snit_pct)} mod ${pct(t.alle_snit_pct)} for alle.` : "", res.forbehold || ""].filter(Boolean).join("\n");
}

/** Nyhedsfilter: alle | da | int | mine (overskrifter, der nævner noget fra listen). */
// Første ord, der er for almindeligt til at finde et firma alene: "Danske Bank" må ikke fange "Danske boligejere".
const ALMENE = new Set(["danske", "dansk", "american", "general", "united", "first", "bank", "the", "eli", "new", "nordic", "global"]);
export function filterNews(items = [], filter = "alle", navne = []) {
  if (filter === "da") return items.filter((n) => n.sprog === "da");
  if (filter === "int") return items.filter((n) => n.sprog !== "da");
  if (filter === "mine") { const ord = navne.map((x) => String(x || "").toLowerCase().replace(/\b(inc|corp|corporation|a\/s|plc|ltd|co)\b\.?|[,.]/g, "").trim().split(/\s+/)).map((o) => (ALMENE.has(o[0]) ? o.slice(0, 2).join(" ") : o[0])).filter((x) => x.length >= 3 && !ALMENE.has(x));
    return items.filter((n) => { const t = ` ${String(n.titel).toLowerCase()} `; return ord.some((o) => new RegExp(`[^a-zæøå0-9]${o.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`).test(t)); }); }
  return items;
}

/** Tekst til modellen efter et tjek af beholdningen. */
export function checkupText(fund, risk) {
  return `Tjek af beholdningen (faste regler på et års kurser): udsving ${risk.udsving_pct} % om året, en dårlig dag ca. −${risk.vaerste_dag_95_pct} %, største fald ${risk.stoerste_fald_pct} %${risk.beta != null ? `, beta ${risk.beta}` : ""}. Fund: ${fund.map((f) => `${f.titel}: ${f.tekst}`).join(" | ")}. Gengiv fundene som observationer – giv ingen råd om at købe eller sælge.`;
}
