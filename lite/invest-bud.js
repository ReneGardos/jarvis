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

export function ideaCard(i, nr, { compact = false, weak = false, chat = false } = {}) {
  const meter = `<svg class="ivb-meter" viewBox="0 0 100 6" preserveAspectRatio="none" role="img" aria-label="Score ${i.score} af 100"><rect class="bg" width="100" height="6" rx="3"/><rect class="fg" width="${Math.max(4, Math.min(100, i.score))}" height="6" rx="3"/></svg>`;
  if (compact) return `<li class="ivb-mini"><button type="button" class="iv-rowb" data-open="${esc(i.symbol)}"><span class="iv-name"><b>${nr}. ${esc(i.navn)}</b><small>${esc(i.grunde?.[0] || i.advarsler?.[0] || i.klasse || "")}</small></span>
    ${sparkSvg(i.spark, dir(i.afkast_3m))}<span class="iv-px"><b>${i.score}</b><small class="muted">score</small></span></button></li>`;
  return `<li class="ivb-card${weak ? " weak" : ""}"><div class="ivb-top"><span class="ivb-nr">${nr}</span><div class="ivb-name"><b>${esc(i.navn)}</b><small>${esc(i.symbol)} · ${esc(i.klasse || "")}</small></div>
      <div class="ivb-score"><b>${i.score}</b><small>af 100</small></div></div>
    ${meter}
    <div class="ivb-pills">${pill(i.type, i.type === "Momentum" ? "up" : i.type === "Svag" ? "down" : "")}${pill(`Risiko: ${i.risiko}`, RISK[i.risiko] || "")}${pill(`3 mdr. ${pct(i.afkast_3m)}`)}${pill(`1 år ${pct(i.afkast_1aar)}`)}</div>
    ${i.grunde?.length ? `<ul class="ivb-why">${i.grunde.map((g) => `<li>${esc(g)}</li>`).join("")}</ul>` : ""}
    ${i.advarsler?.length ? `<ul class="ivb-warn">${i.advarsler.map((g) => `<li>${esc(g)}</li>`).join("")}</ul>` : ""}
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

/** Hele fanen "Jarvis' bud". res = svaret fra /api/markets/ideas. */
export function budHtml(res, { record = null, busy = false, fejl = "" } = {}) {
  if (!res) return `<div class="card"><h3>Jarvis' bud</h3><p class="muted">${fejl ? esc(fejl) : busy ? "Jarvis gennemgår omkring 30 aktier og mønter – det tager et øjeblik …" : "Henter …"}</p>${fejl ? `<button type="button" class="btn sub sm" data-act="bud">Prøv igen</button>` : ""}</div>`;
  const t = res.tilbageblik;
  const tb = t ? `<div class="card"><h3>Holdt opskriften sidst?</h3><p class="iv-small">De ${t.top_antal} papirer, der havde højest score for ${t.dage} handelsdage siden, har siden givet <b class="iv-chg ${dir(t.top_snit_pct)}">${pct(t.top_snit_pct)}</b> i snit.
      Alle ${t.antal} papirer gav <b>${pct(t.alle_snit_pct)}</b>, og de ${t.top_antal} laveste gav <b class="iv-chg ${dir(t.bund_snit_pct)}">${pct(t.bund_snit_pct)}</b>.</p>
    <p class="muted iv-small">${t.top_snit_pct > t.alle_snit_pct ? "Denne gang klarede toppen sig bedre end gennemsnittet." : "Denne gang klarede toppen sig IKKE bedre end gennemsnittet."} Ét tilbageblik er ikke et bevis – det kan gå omvendt næste gang.</p></div>` : "";
  return `<div class="card ivb"><h3>Jarvis' bud lige nu</h3>
      <p class="muted iv-small">${res.univers} aktier og mønter målt${res.tid ? ` kl. ${new Date(res.tid * 1000).toLocaleTimeString("da-DK", { hour: "2-digit", minute: "2-digit" })}` : ""} · <a href="#" data-act="bud">Mål igen</a></p>
      ${res.bud?.length ? `<ol class="ivb-list">${res.bud.map((i, k) => ideaCard(i, k + 1)).join("")}</ol>` : `<p>Ingen papirer scorer højt nok lige nu (55 eller mere). Det er også et svar: markedet giver ikke et tydeligt signal.</p>`}
      <p class="iv-note">${esc(res.forbehold || "")}</p></div>
    ${recordHtml(record)}${tb}
    ${res.svage?.length ? `<div class="card ivb"><h3>Svagest lige nu</h3><ol class="ivb-list">${res.svage.map((i, k) => ideaCard(i, k + 1, { weak: true })).join("")}</ol></div>` : ""}
    <div class="card"><h3>Sådan laver Jarvis listen</h3><p class="iv-small">${esc(res.metode || "")}</p>
      <details class="iv-small"><summary>Alle ${res.alle?.length || 0} papirer efter score</summary><ul class="iv-list">${(res.alle || []).map((i) => `<li class="iv-row"><button type="button" class="iv-rowb ivb-rec" data-open="${esc(i.symbol)}"><span class="iv-name"><b>${esc(i.navn)}</b><small>Risiko: ${esc(i.risiko)}</small></span><span class="iv-px"><b>${i.score}</b></span></button></li>`).join("")}</ul></details>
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
export function filterNews(items = [], filter = "alle", navne = []) {
  if (filter === "da") return items.filter((n) => n.sprog === "da");
  if (filter === "int") return items.filter((n) => n.sprog !== "da");
  if (filter === "mine") { const ord = navne.map((x) => String(x || "").toLowerCase().replace(/\b(inc|corp|corporation|a\/s|plc|ltd|co)\b\.?|[,.]/g, "").trim().split(/\s+/)[0]).filter((x) => x.length >= 3);
    return items.filter((n) => { const t = ` ${String(n.titel).toLowerCase()} `; return ord.some((o) => new RegExp(`[^a-zæøå0-9]${o.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`).test(t)); }); }
  return items;
}
