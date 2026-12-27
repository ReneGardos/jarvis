// Siden "Mine ejendomme": overblik over alle ejendomme og én side pr. ejendom med udgifter, lån, leje,
// vedligehold og undersøgelser. Alt kan også gøres fra chatten (estate_add / estate_update / estate_overview).
import { $, $$, esc, save, state, toast, uid } from "./core.js";
import { openComposer } from "./email-ui.js";
let FIND = null, redraw = null;
const findReady = import("./estates-find.js").then((m) => { FIND = m; redraw?.(); return m; }).catch(() => null);
import { CATS, FREQ_TXT, LOAN_TYPES, STATUS, TAX, TYPES, addItem, taxPortfolio, taxYear, estateSummary, insights, matchBills, nextDue, normalizeEstate, perYear, portfolio, num, rateShock, rentStatus, reportCsv, saleCalc, setPayment, setValue, yearReport } from "./estates.js";

import { ic } from "./icons.js";
import { budgetStatus, sagStatus } from "./byggesag.js";
import { laaneluft, m2prisFor, sammeEjd } from "./ejd.js";
import { ejerplanHTML } from "./ejd-plan-ui.js";
import { aabnStation, aktiv, aktivNoegle, alle, ctxFor, ejdLinje, gaa, saetAktiv } from "./ejd-ui.js";

const kr = (n) => (Math.round(Number(n) || 0)).toLocaleString("da-DK") + " kr";
const kk = (n) => { const v = Math.round(Number(n) || 0); return Math.abs(v) >= 1e6 ? `${(v / 1e6).toFixed(2).replace(".", ",")} mio` : v.toLocaleString("da-DK") + " kr"; };
const pct = (n) => (n == null ? "–" : `${String(n).replace(".", ",")} %`);
const list = () => (state.estates ||= []);
const persist = () => save("estates");
let cands = { id: null, items: [], msg: "" }, lcands = { id: null, items: [], msg: "" };
let adding = false, openId = null, tab = "overblik", repYear = new Date().getFullYear(), shock = 2;
let auto = { id: null, running: false, progress: "", res: null };
let pendingAuto = null;
const bg = { running: false, res: {} };            // baggrundstjek: resultater pr. ejendom (vises når ejendommen åbnes)
const WEEK = 7 * 864e5;
const fundOf = (id) => (state.settings?.esAuto?.fund || {})[id] || 0;
/** Fra chatten: åbn ejendommen og start "Find alt automatisk" (estate_find). */
let bedt = false;      // en bestemt ejendom er åbnet udefra: den vinder over den, der er valgt i ejendomslinjen
export function requestAutoFind(id) { bedt = true; pendingAuto = id; openId = id; tab = "overblik"; }
/** Fra chatten: åbn en bestemt ejendom. */
export function openEstate(id, t = "overblik") { bedt = true; openId = id; tab = t; pendingAuto = null; }
/** Fra chatten: vis fund, chatten allerede har hentet, så brugeren kan vælge til og fra. */
export function showFind(id, res) { bedt = true; openId = id; tab = "overblik"; pendingAuto = null; auto = { id, running: false, progress: "", res }; bg.res[id] = res; }

function sparkSVG(vals) {
  if (vals.length < 2) return "";
  const v = vals.map((x) => x.vaerdi), mn = Math.min(...v), mx = Math.max(...v), w = 320, h = 70;
  const xy = v.map((y, i) => [(i / (v.length - 1) * w), (h - 6 - (y - mn) / Math.max(1, mx - mn) * (h - 12))]);
  const pts = xy.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
  return `<svg class="es-spark" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" role="img" aria-label="Værdiudvikling"><polygon class="es-spark-fill" points="0,${h} ${pts} ${w},${h}"/><polyline fill="none" stroke="currentColor" stroke-width="2.5" vector-effect="non-scaling-stroke" points="${pts}"/></svg>
    <div class="es-spark-lab"><span>${dkDate(vals[0].dato)} · ${kk(vals[0].vaerdi)}</span><span>${dkDate(vals.at(-1).dato)} · ${kk(vals.at(-1).vaerdi)}</span></div>`;
}

const MDR = ["jan.", "feb.", "mar.", "apr.", "maj", "jun.", "jul.", "aug.", "sep.", "okt.", "nov.", "dec."];
const dkDate = (iso, year = true) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || ""); return m ? `${+m[3]}. ${MDR[+m[2] - 1]}${year ? " " + m[1] : ""}` : esc(iso || ""); };
const dayBadge = (iso) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || ""); return m ? `<span class="es-day"><b>${+m[3]}</b><small>${MDR[+m[2] - 1].replace(".", "")}</small></span>` : ""; };
const signed = (n) => (n > 0 ? "+" : "") + kr(n);
const opts = (o, sel) => Object.entries(o).map(([k, v]) => `<option value="${k}" ${k === sel ? "selected" : ""}>${esc(v)}</option>`).join("");
const tile = (v, l, tone = "") => `<div class="es-tile ${tone}"><b>${v}</b><small>${l}</small></div>`;
const TYPE_CLR = { bolig: "#52c2e8", udlejning: "#2fb67c", erhverv: "#a78bfa", sommerhus: "#f0b429", grund: "#c08457", projekt: "#f472b6" };
const NIV = { hoej: "Vigtigt", mellem: "Bør udfyldes", lav: "Til info" };
const openDet = new Set();
const det = (key, summary, body, open = false) => `<details class="card es-det" data-det="${key}" ${open || openDet.has(key) ? "open" : ""}><summary>${summary}</summary>${body}</details>`;

/** Lodret fordeling: gæld mod friværdi. */
function equityBar(vaerdi, gaeld) {
  if (!vaerdi) return "";
  const g = Math.min(100, Math.max(0, gaeld / vaerdi * 100));
  return `<div class="es-eq" role="img" aria-label="Belåning ${Math.round(g)} %"><i class="g" style="width:${g.toFixed(1)}%"></i><i class="f" style="width:${(100 - g).toFixed(1)}%"></i></div>
    <div class="es-eq-lab"><span><i class="dot g"></i>Gæld ${kk(gaeld)}</span><span>Belåning <b>${Math.round(g)} %</b></span><span><i class="dot f"></i>Friværdi ${kk(vaerdi - gaeld)}</span></div>`;
}

/** Hvor pengene går hen hver måned: drift, renter (udgift) og afdrag (opsparing) – og leje ind. */
function monthHTML(m, { egen, titel = "Pengene pr. måned" } = {}) {
  const ud = m.drift + m.renter + m.afdrag;
  if (!ud && !m.leje) return "";
  const seg = [["drift", "Drift", m.drift], ["renter", "Renter og bidrag", m.renter], ["afdrag", "Afdrag (opsparing)", m.afdrag]].filter((x) => x[2] > 0);
  const net = m.leje - ud;
  return `<div class="card es-month"><h3>${titel}</h3>
    ${seg.length ? `<div class="es-stack">` : `<div hidden>`}${seg.map(([k, , v]) => `<i class="${k}" style="flex:${v}"></i>`).join("")}</div>
    <div class="es-legend">${seg.map(([k, l, v]) => `<span><i class="dot ${k}"></i>${l}<b>${kr(v)}</b></span>`).join("")}</div>
    <div class="es-sum">${m.leje ? `<span>Leje ind</span><b class="pos">${kr(m.leje)}</b>` : ""}<span>Ud i alt</span><b>${kr(ud)}</b>
      ${m.leje ? `<span>${egen === "mix" ? "Netto inkl. egne boliger" : "Tilbage pr. md"}</span><b class="${egen === "mix" ? "" : net < 0 ? "neg" : "pos"}">${signed(net)}</b>` : `<span>Reel udgift (uden afdrag)</span><b>${kr(m.drift + m.renter)}</b>`}</div>
    ${egen === "mix" ? `<p class="muted es-small">Dine egne boliger giver ingen leje, så tallet er naturligt negativt – se Udlejning ovenfor for, hvad udlejningen giver.</p>` : egen ? `<p class="muted es-small">Afdraget er opsparing i boligen – det er drift og renter, der reelt koster.</p>` : ""}</div>`;
}

function warnHTML(warn, { withName = false, max = 3 } = {}) {
  if (!warn.length) return "";
  const row = (w) => `<button type="button" class="es-w ${w.niveau}" ${withName ? `data-es-open="${w.id}" data-es-totab="${w.tab}"` : `data-es-goto="${w.tab}"`}>
      <i class="es-wdot"></i><span>${withName ? `<b>${esc(w.ejendom)}</b>` : ""}${esc(w.tekst)}</span><small>${NIV[w.niveau]}</small></button>`;
  const hoej = warn.filter((w) => w.niveau === "hoej").length;
  return `<div class="card es-warnbox"><h3>Kræver handling <span class="es-count ${hoej ? "hoej" : ""}">${warn.length}</span></h3>
    <div class="es-wlist">${warn.slice(0, max).map(row).join("")}</div>
    ${warn.length > max ? `<details class="es-more" data-det="warn-more" ${openDet.has("warn-more") ? "open" : ""}><summary>Vis ${warn.length - max} mere</summary><div class="es-wlist">${warn.slice(max).map(row).join("")}</div></details>` : ""}</div>`;
}

const taskTitle = (f) => `${f.ejendom ? f.ejendom.split(",")[0] + ": " : ""}${f.tekst}${f.beloeb ? ` (${kr(f.beloeb)})` : ""}`;
const hasTask = (f) => (state.tasks || []).some((t) => t.title === taskTitle(f) && String(t.due || "").slice(0, 10) === f.dato);
function dueHTML(frister, withName, navn = "") {
  if (!frister.length) return "";
  const F = frister.slice(0, 8).map((f) => ({ ...f, ejendom: f.ejendom || navn }));
  const missing = F.filter((f) => f.slags !== "opgave" && !hasTask(f)).length;
  return `<div class="card es-due"><h3>Næste 60 dage ${missing > 1 ? `<button type="button" class="linkbtn es-due-all" data-es-task-all="${esc(JSON.stringify(F.filter((f) => f.slags !== "opgave" && !hasTask(f)).map((f) => [taskTitle(f), f.dato])))}">Læg alle i Opgaver</button>` : ""}</h3>${F.map((f) => `<div class="es-due-row ${f.forsinket ? "late" : ""}">${dayBadge(f.dato)}
      <span><b>${esc(f.tekst)}</b><small>${withName ? esc(f.ejendom) + " · " : ""}${f.forsinket ? "Forsinket" : { udgift: "Betaling", opgave: "Opgave", kontrakt: "Lejekontrakt", laan: "Lån" }[f.slags] || ""}</small></span>
      <b class="n">${f.beloeb ? kr(f.beloeb) : ""}${f.slags === "opgave" ? "" : hasTask(f) ? `<small class="es-tasked">i Opgaver ✓</small>` : `<button type="button" class="es-task-b" data-es-task="${esc(JSON.stringify([taskTitle(f), f.dato]))}" title="Læg i Opgaver med påmindelse">＋ Opgave</button>`}</b></div>`).join("")}</div>`;
}

function cardHTML(r, e) {
  const net = r.egen ? `<span>Koster</span><b>${kr(r.udgiftMd)}/md</b>` : r.lejeAar ? `<span>Cashflow</span><b class="${r.cashflowMd < 0 ? "neg" : "pos"}">${signed(r.cashflowMd)}/md</b>` : `<span>Udgifter</span><b>${kr(r.udgiftMd)}/md</b>`;
  const hoej = r.warn.filter((w) => w.niveau === "hoej").length;
  const ltv = r.vaerdi ? Math.min(100, r.gaeld / r.vaerdi * 100) : 0;
  return `<button type="button" class="es-card" data-es-open="${r.id}" style="--es-c:${TYPE_CLR[e.type]}">
    <span class="es-card-top"><span class="es-type-chip">${esc(TYPES[e.type])}${e.status !== "ejet" ? ` · ${esc(STATUS[e.status])}` : ""}</span>
      ${fundOf(r.id) ? `<span class="es-flag fund">${fundOf(r.id)} nye fund</span>` : ""}${r.warn.length ? `<span class="es-flag ${hoej ? "hoej" : ""}">${r.warn.length} at se på</span>` : `<span class="es-flag ok">I orden</span>`}</span>
    <b class="es-card-name">${esc(e.navn)}</b>${e.adresse && e.adresse !== e.navn ? `<small>${esc(e.adresse)}</small>` : ""}
    <span class="es-card-nums"><span><small>Værdi</small><b>${kk(r.vaerdi)}</b></span><span><small>Friværdi</small><b>${kk(r.friv)}</b></span><span class="es-card-net">${net}</span></span>
    ${r.vaerdi ? `<span class="es-mini"><i style="width:${ltv.toFixed(0)}%"></i></span><small class="es-mini-lab">Belåning ${Math.round(ltv)} %${r.rente_snit ? ` · rente ${pct(r.rente_snit)}` : ""}${r.stigning ? ` · ${r.stigning > 0 ? "+" : ""}${kk(r.stigning)} siden køb` : ""}</small>` : ""}
    <span class="es-q"><span class="es-qbar"><i style="width:${r.komplet.pct}%"></i></span><small>Oplysninger ${r.komplet.pct} %</small></span></button>`;
}


/** Konkrete muligheder (spar penge / gør nu) med handling. */
function mulHTML(mul, { withName = false } = {}) {
  if (!mul.length) return "";
  const TAB = { laan: "laan", indtaegter: "indtaegter", renter: "laan", udlej: "undersoeg" };
  return `<div class="card es-mul es-a-mul"><h3>Muligheder <span class="es-count">${mul.length}</span></h3><div class="es-wlist">${mul.slice(0, 5).map((m) => `<button type="button" class="es-m"
      ${withName ? `data-es-open="${m.id}" data-es-totab="${TAB[m.handling] || "overblik"}"` : m.handling === "renter" || m.handling === "udlej" ? `data-es-ask="${m.handling}"` : `data-es-goto="${m.handling}"`}>
      <span class="es-m-ic">${m.beloeb ? "kr" : "→"}</span><span>${withName ? `<b>${esc(m.ejendom)}</b>` : ""}<strong>${esc(m.tekst)}</strong><small>${esc(m.detalje)}</small></span></button>`).join("")}</div>
    <p class="muted es-small">Overslag ud fra dine tal – ikke rådgivning. Spørg banken, før du handler.</p></div>`;
}

/** Stor værdigraf med akse-etiketter. */
function chartHTML(h, titel = "Værdi over tid", stigning = null) {
  if (h.length < 2) return "";
  const W = 600, H = 150, v = h.map((x) => x.vaerdi), mn = Math.min(...v) * 0.97, mx = Math.max(...v) * 1.01;
  const t0 = Date.parse(h[0].dato), t1 = Date.parse(h.at(-1).dato) || t0 + 1;
  const xy = h.map((x) => [((Date.parse(x.dato) - t0) / Math.max(1, t1 - t0)) * W, H - 8 - (x.vaerdi - mn) / Math.max(1, mx - mn) * (H - 20)]);
  const step = xy.map(([x, y], i) => (i ? `H${x.toFixed(1)}V${y.toFixed(1)}` : `M0,${y.toFixed(1)}`)).join("");
  const ch = v.at(-1) - v[0], pc = v[0] ? Math.round(ch / v[0] * 1000) / 10 : 0;
  const yrs = Math.max(0.1, (t1 - t0) / 3.156e10);
  const aar = v[0] ? (Math.pow(v.at(-1) / v[0], 1 / yrs) - 1) * 100 : 0;
  const koeb = h.some((x) => x.koeb);
  const head = koeb && stigning != null ? `<b class="${stigning < 0 ? "neg" : "pos"}">${stigning > 0 ? "+" : ""}${kk(stigning)} <small>værdistigning</small></b>` : `<b class="${ch < 0 ? "neg" : "pos"}">${ch > 0 ? "+" : ""}${kk(ch)} <small>(${String(pc).replace(".", ",")} %)</small></b>`;
  return `<div class="card es-chart es-a-chart"><div class="es-qhead"><h3>${titel}</h3>${head}</div>
    <svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" class="es-chart-svg" role="img" aria-label="${esc(titel)}"><path class="fill" d="${step}V${H}H0Z"/><path class="line" d="${step}" vector-effect="non-scaling-stroke"/>
      ${xy.map(([x, y], i) => `<circle class="${h[i].koeb ? "k" : ""}" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${h[i].koeb ? 5 : 3}" vector-effect="non-scaling-stroke"><title>${dkDate(h[i].dato)}: ${kk(h[i].vaerdi)}${h[i].koeb ? " – køb af ejendom" : ""}</title></circle>`).join("")}</svg>
    <div class="es-spark-lab"><span>${dkDate(h[0].dato)} · ${kk(v[0])}</span><span>${dkDate(h.at(-1).dato)} · ${kk(v.at(-1))}</span></div>
    ${koeb ? `<p class="muted es-small"><i class="dot k"></i> Store prikker = køb af en ny ejendom (springet er købet, ikke værdistigning). Værdistigningen er nuværende værdi minus købspris for hver ejendom.</p>`
      : yrs >= 1 ? `<p class="muted es-small">Svarer til ca. ${aar.toFixed(1).replace(".", ",")} % om året.</p>` : ""}</div>`;
}

/** Byggeri på ejendommen: byggesager, plads til mere og luft i belåningen. */
function byggeriHTML(e) {
  const p = alle().find((x) => x.ejendom?.id === e.id); if (!p || e.status === "solgt") return "";
  const by = p.mappe?.byggeret, luft = laaneluft([e]).ialt, m2 = m2prisFor(p), rest = by?.rest_m2, aabne = p.sager.filter((x) => !x.afsluttet);
  return `<div class="card es-byg"><h3>Byggeri</h3>${p.sager.map((x) => { const st = sagStatus(x, ctxFor(p, x)), b = budgetStatus(x); return `<button type="button" class="es-m" data-es-sag="${esc(x.id)}"><span class="es-m-ic">${ic("layers", 17)}</span><span><strong>${esc(x.navn)}${x.m2 ? `, ${Math.round(x.m2)} m²` : ""}</strong><small>${st.faerdig ? "Færdig" : `${esc(st.faseNavn)}, ${st.pct} %. Næste: ${esc(st.naeste?.titel || "")}`}${b.budget ? ` · ender på ${kr(b.ventet)}` : ""}</small></span></button>`; }).join("")}
    ${!p.sager.length ? `<p class="es-small">${rest != null ? rest > 5 ? `Der er plads til ca. <b>${Math.round(rest)} m²</b> mere på grunden${m2 ? `, omkring ${kk(rest * m2.m2pris)} værd ved salg` : ""}.` : "Grunden er stort set fuldt bebygget." : "Hent ejendommens data, så siger Jarvis, hvor meget der må bygges til."}</p>` : ""}
    ${luft > 0 ? `<p class="es-small">Kan højst belånes med ca. <b>${kk(luft)}</b> mere. Banken afgør det.</p>` : ""}
    <div class="row">${aabne.length ? "" : `<button type="button" class="btn sub sm" data-es-nysag>Start en byggesag</button>`}${rest == null ? `<button type="button" class="btn sub sm" data-es-do="mappe">Hent ejendommens data</button>` : ""}</div></div>`;
}

function addFormHTML() {
  return `<form class="card es-new" id="esNewForm"><h3>Ny ejendom</h3><div class="es-form">
    <label class="wide">Adresse eller navn<input name="navn" required placeholder="Fx Vestergade 12, 8800 Viborg" autocomplete="off"></label>
    <label>Type<select name="type">${opts(TYPES, "bolig")}</select></label><label>Status<select name="status">${opts(STATUS, "ejet")}</select></label>
    <label>Købspris<input name="koebspris" inputmode="numeric" placeholder="fx 1.800.000"></label><label>Købt<input name="koebsdato" type="date"></label>
    <label>Værdi i dag (hvis du ved den)<input name="vaerdi" inputmode="numeric"></label><label>Boligareal m²<input name="boligareal" inputmode="numeric"></label>
    <label>Restgæld i alt<input name="restgaeld" inputmode="numeric" placeholder="valgfri"></label><label>Leje pr. md<input name="leje" inputmode="numeric" placeholder="hvis den udlejes"></label></div>
    <p class="muted es-small">Resten (udgifter, lån, lejere) kan Jarvis finde bagefter fra mail, bank eller PDF.</p>
    <div class="row" style="gap:6px"><button class="btn sm">Opret</button><button class="btn ghost sm" type="button" id="esNewCancel">Annullér</button></div></form>`;
}

function bgHTML() {
  const A = state.settings?.esAuto || {}, fund = Object.entries(A.fund || {}).filter(([id, n]) => n && list().some((e) => e.id === id));
  const total = fund.reduce((a, [, n]) => a + n, 0);
  const when = A.at ? new Date(A.at).toLocaleDateString("da-DK", { day: "numeric", month: "short" }) : "";
  return `<div class="card es-bg ${total ? "has" : ""}">${bg.running ? `<span class="es-bg-t"><b>Jarvis tjekker bank og mail…</b><small class="es-bg-p">${esc(bg.progress || "")}</small></span>`
    : total ? `<span class="es-bg-t"><b>${total} nye fund i bank og mail</b><small>${fund.map(([id, n]) => `${esc(list().find((e) => e.id === id).navn)}: ${n}`).join(" · ")} – tryk for at se og vælge</small></span>
      <span class="es-bg-b">${fund.map(([id]) => `<button type="button" class="btn sm" data-es-open="${id}">${esc(list().find((e) => e.id === id).navn.split(",")[0])}</button>`).join("")}</span>`
    : `<span class="es-bg-t"><small>${A.at ? `Bank og mail tjekket ${esc(when)} – intet nyt.` : "Jarvis kan tjekke bank og mail for nye udgifter, lån og lejebetalinger hver uge."}</small></span>`}
    ${bg.running ? "" : `<button type="button" class="linkbtn" id="esBgNow">Tjek nu</button>`}</div>`;
}

function overviewHTML() {
  const P = portfolio(list());
  const rows = P.rows;
  const byId = (id) => list().find((x) => x.id === id);
  const head = `<div class="es-head"><div><h2>Mine ejendomme</h2>${rows.length ? `<small class="muted">${rows.length} ${rows.length === 1 ? "ejendom" : "ejendomme"} · oplysninger ${P.komplet} % udfyldt</small>` : ""}</div><button class="btn sm" id="esNew" type="button">＋ Tilføj</button></div>`;
  if (!rows.length) return `${head}${adding ? addFormHTML() : ""}<div class="card es-empty"><h3>Hold styr på alle dine ejendomme</h3><p>Værdi, lån, alle driftsudgifter, leje, vedligehold og frister – samlet ét sted, med advarsler når noget mangler.</p>
      <p class="muted">Tryk <b>Tilføj</b> – eller skriv i chatten fx: <i>"Tilføj min ejendom Vestergade 12, 8800 Viborg, købt 2019 for 1,8 mio, udlejes for 8.500 kr/md"</i>.</p></div>${soldHTML()}`;
  const tot = P.vaerdi || 1;
  return `${head}${adding ? addFormHTML() : ""}<div class="es-grid">
    <div class="card es-hero es-a-hero"><div class="es-hero-top"><div><small>Friværdi</small><b class="es-big">${kk(P.friv)}</b><small>af samlet værdi ${kk(P.vaerdi)}</small></div>
      ${P.stigning ? `<div class="es-hero-side"><small>Værdistigning siden køb</small><b class="${P.stigning < 0 ? "neg" : "pos"}">${P.stigning > 0 ? "+" : ""}${kk(P.stigning)}</b></div>` : ""}</div>
      ${equityBar(P.vaerdi, P.gaeld)}
      <div class="es-kpis">${P.rente_snit != null ? `<span><small>Gns. rente inkl. bidrag</small><b>${pct(P.rente_snit)}</b></span>` : ""}
        ${P.renterAar ? `<span><small>Renter pr. år</small><b>${kr(P.renterAar)}</b></span>` : ""}
        ${P.afdragAar ? `<span><small>Afdrag (opsparing) pr. md</small><b>${kr(P.afdragAar / 12)}</b></span>` : ""}
        ${P.restance ? `<span><small>Ubetalt leje</small><b class="neg">${kr(P.restance)}</b></span>` : ""}</div>
      ${rows.length > 1 ? `<div class="es-alloc">${rows.map((r) => `<i style="flex:${Math.max(r.vaerdi, tot * 0.02)};background:${TYPE_CLR[byId(r.id).type]}" title="${esc(r.navn)}"></i>`).join("")}</div>
        <div class="es-legend">${rows.map((r) => `<span><i class="dot" style="background:${TYPE_CLR[byId(r.id).type]}"></i>${esc(r.navn)}<b>${Math.round(r.vaerdi / tot * 100)} %</b></span>`).join("")}</div>` : ""}</div>
    <div class="es-a-warn">${bgHTML()}${warnHTML(P.warn, { withName: true })}</div>
    ${mulHTML(P.muligheder, { withName: true })}
    <div class="es-a-cards"><div class="es-sec"><h3>Ejendomme</h3></div><div class="es-cards">${rows.map((r) => cardHTML(r, byId(r.id))).join("")}</div></div>
    ${P.udlejning.antal || P.egne.antal ? `<div class="es-two es-a-split">
      ${P.udlejning.antal ? `<div class="card es-split"><h3>Udlejning <small class="muted">${P.udlejning.antal}</small></h3>
        <div class="es-kv"><span>Leje pr. md</span><b>${kr(P.udlejning.lejeAar / 12)}</b><span>Cashflow pr. md</span><b class="${P.udlejning.cashflowMd < 0 ? "neg" : "pos"}">${signed(P.udlejning.cashflowMd)}</b>
        ${P.udlejning.brutto_pct != null ? `<span>Bruttoafkast</span><b>${pct(P.udlejning.brutto_pct)}</b>` : ""}</div></div>` : ""}
      ${P.egne.antal ? `<div class="card es-split"><h3>Egne boliger <small class="muted">${P.egne.antal}</small></h3>
        <div class="es-kv"><span>Koster pr. md</span><b>${kr(P.egne.udgiftMd)}</b><span>heraf afdrag (opsparing)</span><b>${kr(P.egne.afdragMd)}</b><span>Reel udgift pr. md</span><b>${kr(P.egne.udgiftMd - P.egne.afdragMd)}</b></div></div>` : ""}</div>` : ""}
    <div class="es-a-month">${monthHTML(P.maaned, { titel: "Hele porteføljen pr. måned", egen: P.egne.antal && P.udlejning.antal ? "mix" : P.egne.antal ? true : false })}</div>
    ${chartHTML(P.historik, "Porteføljens værdi", P.stigning)}
    <div class="es-a-due">${dueHTML(P.frister, true)}</div></div>${soldHTML()}`;
}
const soldHTML = () => list().some((e) => e.status === "solgt") ? `<details class="card"><summary>Solgte ejendomme</summary>${list().filter((e) => e.status === "solgt").map((e) => `<button type="button" class="btn ghost sm" data-es-open="${e.id}">${esc(e.navn)}</button>`).join(" ")}</details>` : "";

function rowsHTML(items, cols, kind) {
  if (!items.length) return `<p class="muted es-none">Ingen endnu.</p>`;
  return `<div class="es-rows">${items.map((x) => `<div class="es-row">${cols.map((c) => `<span class="${c[2] || ""}">${c[1](x)}</span>`).join("")}<button type="button" class="es-del" data-es-del="${kind}:${x.id}" aria-label="Slet">✕</button></div>`).join("")}</div>`;
}

const SRC = { bank: "Banken", mail: "Mail", regninger: "Regninger" };
const FIX = { bank: ["forbind", "Forbind banken"], mail: ["mail", "Forbind mail"] };

function autoHTML(e) {
  const mine = auto.id === e.id, R = mine ? auto.res : null;
  const n = R ? R.udgifter.length + R.laan.length + R.leje.betalinger.length + R.leje.nye.length + (R.aendringer || []).length : 0;
  return `<div class="card es-auto"><div class="es-auto-h"><div><h3>Find alt automatisk</h3>
      <p class="muted es-small">Jarvis gennemgår banken (et år tilbage), mailen inkl. PDF-bilag og dine regninger – og finder faste udgifter, lån og lejebetalinger. Intet lægges ind, før du har valgt.</p></div>
      <button class="btn sm" type="button" id="esAuto" ${mine && auto.running ? "disabled" : ""}>${mine && auto.running ? "Leder…" : R ? "Søg igen" : "Find alt"}</button></div>
    ${mine && auto.running ? `<p class="es-small es-prog">${esc(auto.progress || "starter…")}</p>` : ""}
    ${R ? `<div class="es-src">${R.kilder.map((k) => `<span class="es-srcchip ${k.ok ? "ok" : "bad"}">${k.ok ? "✓" : "✕"} <b>${SRC[k.k] || k.k}:</b> ${esc(k.tekst)}${!k.ok && FIX[k.k] && /forbind|samtykke|Ingen mail/i.test(k.tekst) ? ` <button type="button" class="linkbtn" data-go-page="${FIX[k.k][0]}">${FIX[k.k][1]}</button>` : ""}</span>`).join("")}</div>
      ${!n ? `<p class="es-small">Intet nyt fundet${R.andre ? ` (${R.andre} udgifter står allerede på dine andre ejendomme)` : ""}. Prøv at uploade en PDF eller et foto under Udgifter/Lån.</p>` : ""}
      ${R.udgifter.length ? `<h4>Udgifter (${R.udgifter.length})</h4><div class="es-cands">${R.udgifter.map((c, i) => `<div class="es-cand"><input type="checkbox" data-au="u:${i}" checked aria-label="Vælg">
          <input data-af="u:${i}:navn" value="${esc(c.navn)}"><select data-af="u:${i}:kategori">${opts(CATS, c.kategori)}</select>
          <input data-af="u:${i}:beloeb" inputmode="numeric" value="${Math.round(c.beloeb)}"><select data-af="u:${i}:frekvens">${opts(FREQ_TXT, c.frekvens)}</select>
          <small>${esc(c.kilde || "")}${c.antal ? ` · ${c.antal} betalinger` : ""}${c.sidst ? ` · senest ${esc(c.sidst)}` : ""}</small></div>`).join("")}</div>
        ${R.andre ? `<p class="muted es-small">${R.andre} udgift(er) er sprunget over, fordi de står på en af dine andre ejendomme.</p>` : ""}` : ""}
      ${R.laan.length ? `<h4>Lån (${R.laan.length})</h4><div class="es-cands">${R.laan.map((c, i) => `<div class="es-lcand"><input type="checkbox" data-au="l:${i}" checked aria-label="Vælg">
          <label class="es-dl">Navn<input data-af="l:${i}:navn" value="${esc(c.navn)}"></label><label class="es-dl">Restgæld<input data-af="l:${i}:restgaeld" inputmode="numeric" value="${c.restgaeld || ""}" placeholder="udfyld"></label>
          <label class="es-dl">Rente %<input data-af="l:${i}:rente_pct" inputmode="decimal" value="${c.rente_pct || ""}"></label><label class="es-dl">Bidrag %<input data-af="l:${i}:bidrag_pct" inputmode="decimal" value="${c.bidrag_pct || ""}"></label>
          <label class="es-dl">Ydelse<input data-af="l:${i}:ydelse" inputmode="numeric" value="${c.ydelse || ""}"></label><label class="es-dl">Hvor ofte<select data-af="l:${i}:frekvens">${opts({ md: "pr. md", kvartal: "pr. kvartal" }, c.frekvens)}</select></label>
          <label class="es-dl">Type<select data-af="l:${i}:rentetype">${opts(LOAN_TYPES, c.rentetype || "andet")}</select></label>
          <small>${esc(c.kilde || "")}${c.antal ? ` · ${c.antal} betalinger` : ""}${c.rentetilpasning ? ` · rentetilpasning ${esc(c.rentetilpasning)}` : ""}</small></div>`).join("")}</div>` : ""}
      ${(R.aendringer || []).length ? `<h4>Beløb der har ændret sig (${R.aendringer.length})</h4>${R.aendringer.map((c, i) => `<label class="es-chk-row ${c.aar_diff > 0 ? "hoej" : "ok"}"><input type="checkbox" data-au="c:${i}" checked> <div><b>${esc(c.navn)}: ${kr(c.fra)} → ${kr(c.til)} ${esc(FREQ_TXT[c.frekvens] || "")}</b><small>${c.aar_diff > 0 ? "+" : ""}${kr(c.aar_diff)} om året · senest betalt ${esc(c.dato)} (${esc(c.bank)})</small></div></label>`).join("")}` : ""}
      ${R.leje.betalinger.length || R.leje.nye.length ? `<h4>Leje</h4>
        ${R.leje.betalinger.length ? `<label class="es-chk-row ok"><input type="checkbox" data-au="b:0" checked> <div><b>Markér ${R.leje.betalinger.length} måned(er) som betalt</b><small>${esc(R.leje.betalinger.map((b) => `${b.lejer || b.navn} ${b.maaned.slice(5)}/${b.maaned.slice(2, 4)}`).join(", "))} – fundet i banken</small></div></label>` : ""}
        ${R.leje.nye.map((x, i) => `<label class="es-chk-row tjek"><input type="checkbox" data-au="n:${i}" checked> <div><b>Ny lejeindtægt: ${kr(x.beloeb)} ${esc(FREQ_TXT[x.frekvens] || "")}</b><small>${esc(x.lejer || "ukendt lejer")} · ${x.antal} indbetalinger siden ${esc(x.fra)}</small></div></label>`).join("")}` : ""}
      ${n ? `<div class="row" style="gap:6px"><button class="btn sm" type="button" id="esAutoAdd">Læg valgte ind</button><button class="btn ghost sm" type="button" id="esAutoClear">Ryd</button></div>` : ""}` : ""}
  </div>`;
}

function findHTML(e) {
  const items = cands.id === e.id ? cands.items : [];
  return det("find", `<b>Find udgifterne automatisk</b> <small class="muted">mail, bank, PDF, e-Boks</small>`, `
      <p class="muted es-small">Jarvis leder selv – du vælger bagefter, hvad der lægges ind.</p>
      <button type="button" class="btn sm es-autogo" data-es-autogo>Søg i bank og mail på én gang</button>
      <div class="es-find-btns">
        <button type="button" class="es-tool" data-find="mail"><b>Søg i mail</b><small>Regninger, policer, acontoopkrævninger</small></button>
        <button type="button" class="es-tool" data-find="bank"><b>Hent fra banken</b><small>Forbundet bank – faste betalinger det seneste år</small></button>
        <label class="es-tool"><b>Bankudtog (CSV/Excel)</b><small>Hent fra netbanken → Jarvis finder faste betalinger</small><input type="file" accept=".csv,text/csv,.xlsx" data-find-file hidden></label>
        <label class="es-tool"><b>PDF, foto eller Word</b><small>Police, skattebillet, regning – også scannede</small><input type="file" accept=".pdf,application/pdf,image/*,.txt,.docx" data-find-file multiple hidden></label>
        <button type="button" class="es-tool" data-find="eboks"><b>e-Boks</b><small>Via Jarvis på din Mac (Postboks)</small></button>
        <button type="button" class="es-tool" data-find="tekst"><b>Skriv eller indsæt</b><small>"Forsikring 1.450 i kvartalet …"</small></button></div>
      ${cands.id === e.id && cands.msg ? `<p class="es-small">${esc(cands.msg)}</p>` : ""}
      ${items.length ? `<div class="es-cands">${items.map((c, i) => `<div class="es-cand"><input type="checkbox" data-cand="${i}" checked aria-label="Vælg">
          <input data-cf="${i}:navn" value="${esc(c.navn)}"><select data-cf="${i}:kategori">${opts(CATS, c.kategori)}</select>
          <input data-cf="${i}:beloeb" inputmode="numeric" value="${Math.round(c.beloeb)}"><select data-cf="${i}:frekvens">${opts(FREQ_TXT, c.frekvens)}</select>
          <small>${esc(c.kilde || "")}${c.antal ? ` · ${c.antal} betalinger` : ""}</small></div>`).join("")}</div>
        <div class="row" style="gap:6px"><button class="btn sm" type="button" id="esCandAdd">Læg valgte ind</button><button class="btn ghost sm" type="button" id="esCandClear">Ryd forslag</button></div>` : ""}`,
    e.udgifter.length < 3 || items.length > 0 || (cands.id === e.id && !!cands.msg));
}

function checkHTML(e) {
  const C = FIND ? FIND.expenseChecklist(e) : null;
  if (!C) return "";
  const icon = { ok: "✓", mangler: "✕", tjek: "?", lav: "↓", hoej: "↑" };
  return `<details class="card es-check" data-det="check" ${C.mangler || openDet.has("check") ? "open" : ""}><summary><b>Udgiftstjek</b> – ${C.mangler ? `${C.mangler} mangler` : "alle faste udgifter er med"}${C.afvigelser ? ` · ${C.afvigelser} afviger` : ""}${C.tjek ? ` · ${C.tjek} at tjekke` : ""}</summary>
      ${C.rows.map((r) => `<div class="es-chk-row ${r.status}"><span class="es-ic">${icon[r.status]}</span><div><b>${esc(r.tekst)}</b><small>${r.aar ? `Registreret ${kr(r.aar)}/år · ` : ""}${r.typisk ? `typisk ${kr(r.typisk[0])}–${kr(r.typisk[1])}/år` : ""}${r.note ? ` · ${esc(r.note)}` : ""}</small><small class="muted">Findes: ${esc(r.hvor)}</small></div></div>`).join("")}
      <p class="muted es-small">Typiske beløb er grove tal for et dansk hus og skal kun fange huller – din egen regning er altid facit.</p></details>`;
}

function loanFindHTML(e) {
  const items = lcands.id === e.id ? lcands.items : [];
  return det("lfind", `<b>Find lånene automatisk</b> <small class="muted">mail, bank, PDF, dagens renter</small>`, `
      <p class="muted es-small">Rente, bidrag, restgæld, ydelse og rentetype – fra terminsopkrævninger, årsopgørelser og lånetilbud. Du vælger, hvad der lægges ind.</p>
      <button type="button" class="btn sm es-autogo" data-es-autogo>Søg i bank og mail på én gang</button>
      <div class="es-find-btns">
        <button type="button" class="es-tool" data-lfind="mail"><b>Søg i mail</b><small>Terminsopkrævning, årsopgørelse, realkredit</small></button>
        <label class="es-tool"><b>PDF eller foto</b><small>Låneoversigt, terminsopkrævning – også scannede</small><input type="file" accept=".pdf,application/pdf,image/*,.txt,.docx" data-lfind-file multiple hidden></label>
        <button type="button" class="es-tool" data-lfind="bank"><b>Hent fra banken</b><small>Ydelser til realkredit/bank fra din forbundne bank</small></button>
        <label class="es-tool"><b>Bankudtog (CSV/Excel)</b><small>Finder ydelserne til realkredit/bank</small><input type="file" accept=".csv,text/csv,.xlsx" data-lfind-file hidden></label>
        <button type="button" class="es-tool" data-lfind="eboks"><b>e-Boks</b><small>Via Jarvis på din Mac</small></button>
        <button type="button" class="es-tool" data-lfind="tekst"><b>Skriv eller indsæt</b><small>"Totalkredit F5, 1,18 mio, 3,5 % + 0,75 % bidrag"</small></button></div>
      ${lcands.id === e.id && lcands.msg ? `<p class="es-small">${esc(lcands.msg)}</p>` : ""}
      ${items.length ? `<div class="es-cands">${items.map((c, i) => `<div class="es-lcand"><input type="checkbox" data-lcand="${i}" checked aria-label="Vælg">
          <label class="es-dl">Navn<input data-lf="${i}:navn" value="${esc(c.navn)}"></label><label class="es-dl">Restgæld<input data-lf="${i}:restgaeld" inputmode="numeric" value="${c.restgaeld || ""}" placeholder="udfyld"></label>
          <label class="es-dl">Rente %<input data-lf="${i}:rente_pct" inputmode="decimal" value="${c.rente_pct || ""}"></label><label class="es-dl">Bidrag %<input data-lf="${i}:bidrag_pct" inputmode="decimal" value="${c.bidrag_pct || ""}"></label>
          <label class="es-dl">Ydelse<input data-lf="${i}:ydelse" inputmode="numeric" value="${c.ydelse || ""}"></label><label class="es-dl">Hvor ofte<select data-lf="${i}:frekvens">${opts({ md: "pr. md", kvartal: "pr. kvartal" }, c.frekvens)}</select></label>
          <label class="es-dl">Type<select data-lf="${i}:rentetype">${opts(LOAN_TYPES, c.rentetype || "andet")}</select></label>
          <small>${esc(c.kilde || "")}${c.antal ? ` · ${c.antal} betalinger` : ""}${c.rentetilpasning ? ` · rentetilpasning ${esc(c.rentetilpasning)}` : ""}${c.afdragsfri ? " · afdragsfrit" : ""}</small></div>`).join("")}</div>
        <div class="row" style="gap:6px"><button class="btn sm" type="button" id="esLAdd">Læg valgte ind</button><button class="btn ghost sm" type="button" id="esLClear">Ryd forslag</button></div>` : ""}`,
    !e.laan.length || items.length > 0 || (lcands.id === e.id && !!lcands.msg));
}

function loanCards(e, today) {
  if (!e.laan.length) return `<p class="muted es-none">Ingen lån registreret.</p>`;
  return `<div class="es-loans">${e.laan.map((l) => {
    const rente = num(l.rente_pct) + num(l.bidrag_pct), renterAar = num(l.restgaeld) * rente / 100, ydAar = perYear(l.ydelse, l.frekvens || "md");
    const mdr = l.rentetilpasning ? Math.round((Date.parse(l.rentetilpasning) - Date.parse(today)) / (30.44 * 864e5)) : null;
    return `<div class="card es-loan"><div class="es-loan-h"><div><b>${esc(l.navn)}</b><small>${esc([l.laangiver && l.laangiver !== l.navn && l.laangiver, LOAN_TYPES[l.rentetype], l.afdragsfri && "afdragsfrit"].filter((v) => v && v !== "Andet").join(" · "))}</small></div>
        <button type="button" class="es-del" data-es-del="laan:${l.id}" aria-label="Slet">✕</button></div>
      <div class="es-loan-nums"><span><small>Restgæld</small><b>${l.restgaeld ? kk(l.restgaeld) : "?"}</b></span><span><small>Rente + bidrag</small><b>${num(l.rente_pct) ? pct(Math.round(rente * 100) / 100) : "?"}</b></span>
        <span><small>Ydelse</small><b>${kr(l.ydelse)}</b><small>${FREQ_TXT[l.frekvens] || ""}</small></span><span><small>Renter pr. år</small><b>${renterAar ? kr(renterAar) : "–"}</b></span></div>
      ${ydAar && renterAar ? `<div class="es-stack sm"><i class="renter" style="flex:${Math.min(renterAar, ydAar)}"></i><i class="afdrag" style="flex:${Math.max(0, ydAar - renterAar)}"></i></div><small class="muted es-small">Af ydelsen går ${Math.round(Math.min(100, renterAar / ydAar * 100))} % til renter og bidrag, resten er afdrag</small>` : ""}
      ${mdr != null && mdr >= 0 ? `<p class="es-small ${mdr <= 4 ? "warnc" : ""}">Rentetilpasning ${dkDate(l.rentetilpasning)}${mdr <= 12 ? ` – om ${mdr || "under 1"} md` : ""}</p>` : ""}</div>`;
  }).join("")}</div>`;
}

function taxHTML(e) {
  const par = !!state.settings?.esSkat?.par, T = taxYear(e, repYear, { par }), all = list().filter((x) => x.status !== "solgt");
  const P = all.length > 1 ? taxPortfolio(all, repYear, { par }) : null;
  if (!T.renter && !T.leje) return "";
  return `<div class="card es-tax"><h3>Skat ${T.aar} – overslag</h3>
    ${T.linjer.map(([l, v]) => `<div class="es-kv"><span>${esc(l)}</span><b class="${v < 0 ? "neg" : ""}">${kr(v)}</b></div>`).join("")}
    ${P && P.renter !== T.renter ? `<p class="es-small">Alle dine ejendomme: renter og bidrag ${kr(P.renter)} → rentefradrag ca. <b>${kr(P.fradrag)}</b> (grænsen på ${kr(par ? TAX.graense_par : TAX.graense)} gælder samlet).</p>` : ""}
    <div class="es-tax-opts">${e.type === "sommerhus" ? `<label class="es-small"><input type="checkbox" id="esTaxPlat" ${e.skat.platform ? "checked" : ""}> Udlejes via bureau/platform</label>` : ""}
      <label class="es-small"><input type="checkbox" id="esTaxPar" ${par ? "checked" : ""}> Gift/samlevende (sambeskattet)</label></div>
    <p class="muted es-small">${esc(T.note)} Rentefradraget er ca. ${Math.round(TAX.rente_lav * 100)} % af renter op til ${kr(TAX.graense)} (${kr(TAX.graense_par)} for ægtepar) og ca. ${Math.round(TAX.rente_hoej * 100)} % derover – den præcise værdi afhænger af kommunen. Overslag, ikke rådgivning; brug årsopgørelsen fra banken og tal med en revisor.</p></div>`;
}

function detailHTML(e) {
  const today = new Date().toISOString().slice(0, 10);
  const r = estateSummary(e);
  const restance = r.restance;
  const tabs = [["overblik", "Overblik"], ["udgifter", "Udgifter", e.udgifter.length], ["laan", "Lån", e.laan.length], ["indtaegter", "Leje", e.indtaegter.length, restance ? "!" : ""], ["opgaver", "Vedligehold", e.opgaver.filter((o) => o.status !== "faerdig").length], ["regnskab", "Regnskab"], ["undersoeg", "Undersøg"]];
  const sale = saleCalc(e), rs = rateShock(e, shock), rep = yearReport(e, repYear);
  const bills = matchBills(e, state.bills || []).slice(0, 6);
  const max = Math.max(1, ...Object.values(r.drift), r.renterAar);
  const K = r.komplet;
  const body = {
    overblik: `${autoHTML(e)}<div class="card es-hero"><div class="es-hero-top"><div><small>Friværdi</small><b class="es-big">${kk(r.friv)}</b><small>af værdi ${kk(r.vaerdi)}${e.vaerdi_dato ? ` (${dkDate(e.vaerdi_dato)})` : e.vaerdi ? "" : " – købspris"}</small></div>
          <div class="es-hero-side">${r.egen ? `<small>Koster pr. md</small><b>${kr(r.udgiftMd)}</b>` : r.lejeAar ? `<small>Cashflow pr. md</small><b class="${r.cashflowMd < 0 ? "neg" : "pos"}">${signed(r.cashflowMd)}</b>` : `<small>Udgifter pr. md</small><b>${kr(r.udgiftMd)}</b>`}${K.pct < 60 ? `<small class="es-prelim">foreløbigt tal</small>` : ""}</div></div>
        ${equityBar(r.vaerdi, r.gaeld)}
        <div class="es-kpis">${r.rente_snit != null ? `<span><small>Rente inkl. bidrag</small><b>${pct(r.rente_snit)}</b></span>` : ""}${r.stigning ? `<span><small>Siden køb</small><b class="${r.stigning < 0 ? "neg" : "pos"}">${r.stigning > 0 ? "+" : ""}${kk(r.stigning)}</b></span>` : ""}
          ${r.brutto_pct != null ? `<span><small>Bruttoafkast</small><b>${pct(r.brutto_pct)}</b></span>` : ""}${r.afkast_pct != null && r.lejeAar && K.pct >= 60 ? `<span><small>Afkast af friværdi</small><b>${pct(r.afkast_pct)}</b></span>` : ""}
          ${r.kr_m2_aar ? `<span><small>Drift pr. m² pr. år</small><b>${kr(r.kr_m2_aar)}</b></span>` : ""}</div></div>
      ${warnHTML(r.warn, { max: 4 })}
      ${mulHTML(insights(e, today))}
      ${monthHTML(r.maaned, { egen: r.egen })}
      ${K.pct < 100 ? `<div class="card es-qcard"><div class="es-qhead"><h3>Oplysninger</h3><b>${K.pct} %</b></div><span class="es-qbar"><i style="width:${K.pct}%"></i></span>
        <p class="muted es-small">Jo mere der er udfyldt, jo mere rigtige er tallene. Mangler:</p><div class="es-qmiss">${K.mangler.map((m) => `<button type="button" class="chip" data-es-goto="${m.tab}">${esc(m.tekst)} →</button>`).join("")}</div></div>` : ""}
      <div class="card"><h3>Hvad koster den om året?</h3>
        ${Object.entries(r.drift).sort((a, b) => b[1] - a[1]).map(([k, v]) => `<div class="es-bar"><span>${esc(CATS[k].split(" (")[0])}</span><i style="width:${(v / max * 100).toFixed(0)}%"></i><b>${kr(v)}</b></div>`).join("") || `<p class="muted">Ingen driftsudgifter endnu.</p>`}
        ${r.renterAar ? `<div class="es-bar"><span>Renter og bidrag</span><i class="renter" style="width:${Math.min(100, r.renterAar / max * 100).toFixed(0)}%"></i><b>${kr(r.renterAar)}</b></div>` : ""}
        <p class="es-total">Drift ${kr(r.driftAar)} + lån ${kr(r.ydelseAar)} (heraf afdrag ${kr(r.afdragAar)}) = <b>${kr(r.driftAar + r.ydelseAar)} om året</b>${r.engang ? ` · engangsudgifter i alt ${kr(r.engang)}` : ""}</p></div>
      ${ejerplanHTML(alle().find((x) => x.ejendom?.id === e.id))}${byggeriHTML(e)}${dueHTML(r.frister, false, e.navn)}
      <div class="es-two"><div class="card"><h3>Værdi</h3>${sparkSVG(e.vaerdier)}
          <div class="es-add"><input id="esVal" inputmode="numeric" placeholder="Ny værdi, fx 2.450.000" value=""><button class="btn sm" id="esValSave" type="button">Gem værdi</button>
          ${e.adresse && e.boligareal ? `<button class="btn sub sm" id="esValMarket" type="button">Hent markedsværdi</button>` : ""}</div>
          <p class="muted es-small">${e.adresse && e.boligareal ? "Markedsværdi = kommunens m²-pris for solgte boliger × boligareal (et groft overslag)." : "Udfyld adresse og boligareal under Stamdata for at hente en markedsværdi."}</p></div>
        <div class="card"><h3>Hvis du sælger nu</h3>
          <div class="es-kv"><span>Salgspris</span><b>${kr(sale.pris)}</b><span>Mægler og salg</span><b>−${kr(sale.maegler + sale.oevrige)}</b><span>Indfrielse af lån</span><b>−${kr(sale.gaeld)}</b><span class="es-kv-tot">Til dig</span><b class="es-kv-tot ${sale.provenu < 0 ? "neg" : "pos"}">${kr(sale.provenu)}</b>
          ${e.koebspris ? `<span>Avance</span><b>${kr(sale.avance)}</b>` : ""}</div><p class="muted es-small">${esc(sale.skat)}. ${esc(sale.note)}</p></div></div>
      ${e.laan.length ? `<div class="card"><h3>Hvis renten stiger</h3><div class="es-add"><label class="es-small">Rente +<input id="esShock" type="number" step="0.5" min="-5" max="10" value="${shock}" style="width:70px"> %-point</label></div>
        <p style="font-size:13.5px">Koster <b>${kr(rs.ekstra_md)}</b> mere pr. md (${kr(rs.ekstra_aar)} om året)${r.lejeAar ? ` → cashflow <b class="${rs.cashflowMd < 0 ? "neg" : "pos"}">${signed(rs.cashflowMd)}/md</b>` : ""}. Regnet på lån med variabel/tilpasset rente; fastforrentede lån påvirkes først ved omlægning.</p></div>` : ""}
      <details class="card" data-det="stamdata" ${openDet.has("stamdata") ? "open" : ""}><summary>Stamdata</summary><div class="es-form">
        <label>Navn<input data-f="navn" value="${esc(e.navn)}"></label><label>Adresse<input data-f="adresse" value="${esc(e.adresse)}"></label>
        <label>Type<select data-f="type">${opts(TYPES, e.type)}</select></label><label>Status<select data-f="status">${opts(STATUS, e.status)}</select></label>
        <label>Købspris<input data-f="koebspris" inputmode="numeric" value="${e.koebspris || ""}"></label><label>Købt<input data-f="koebsdato" type="date" value="${esc(e.koebsdato)}"></label>
        <label>Værdi nu<input data-f="vaerdi" inputmode="numeric" value="${e.vaerdi || ""}"></label><label>Værdi pr.<input data-f="vaerdi_dato" type="date" value="${esc(e.vaerdi_dato)}"></label>
        <label>Boligareal m²<input data-f="boligareal" inputmode="numeric" value="${e.boligareal || ""}"></label><label>Grund m²<input data-f="grund" inputmode="numeric" value="${e.grund || ""}"></label>
        <label class="wide">Noter<textarea data-f="noter" rows="3">${esc(e.noter)}</textarea></label></div>
        <div class="row" style="gap:6px"><button class="btn sm" id="esSave" type="button">Gem</button><button class="btn ghost sm" id="esRemove" type="button">Slet ejendom</button></div></details>`,
    udgifter: `<div class="es-tabsum"><span><small>Drift pr. år</small><b>${kr(r.driftAar)}</b></span><span><small>Pr. md</small><b>${kr(r.driftAar / 12)}</b></span>${r.kr_m2_aar ? `<span><small>Pr. m²</small><b>${kr(r.kr_m2_aar)}</b></span>` : ""}${r.engang ? `<span><small>Engang</small><b>${kr(r.engang)}</b></span>` : ""}</div>
      ${rowsHTML(e.udgifter.slice().sort((a, b) => perYear(b.beloeb, b.frekvens) - perYear(a.beloeb, a.frekvens)), [["", (x) => `<b>${esc(x.navn)}</b><small>${esc(CATS[x.kategori]?.split(" (")[0] || "")}${nextDue(x, today) ? ` · næste ${dkDate(nextDue(x, today), false)}` : ""}</small>`], ["", (x) => `${kr(x.beloeb)} <small>${FREQ_TXT[x.frekvens] || ""}</small>`, "n"], ["", (x) => x.frekvens === "engang" ? "" : `<small>${kr(perYear(x.beloeb, x.frekvens))}/år</small>`, "n es-yr"]], "udgift")}
      ${det("addu", "＋ Tilføj udgift", `<form class="es-add" data-add="udgift"><select name="kategori">${opts(CATS, "skat")}</select><input name="navn" placeholder="Navn (valgfri)"><input name="beloeb" inputmode="numeric" placeholder="Beløb" required>
        <select name="frekvens">${opts(FREQ_TXT, "aar")}</select><label class="es-dl">Næste betaling<input name="dato" type="date"></label><button class="btn sm">Tilføj</button></form>`, !e.udgifter.length)}
      ${findHTML(e)}${checkHTML(e)}
      ${bills.length ? `<div class="card"><h3>Regninger der kan høre til</h3>${bills.map((b) => `<div class="es-bill"><span><b>${esc(b.kreditor)}</b><small>${kr(b.beloeb)}${b.forfald ? ` · forfald ${dkDate(b.forfald)}` : ""}</small></span>
        <select data-bill-freq="${b.id}">${opts(FREQ_TXT, b.kategori === "forsikring" ? "kvartal" : b.kategori === "skat" ? "halvaar" : "aar")}</select><button class="btn sub sm" type="button" data-bill-add="${b.id}">Læg ind</button></div>`).join("")}</div>` : ""}
      ${det("txt", "Læs udgifter fra en tekst", `<p class="muted es-small">Indsæt teksten fra en forsikringspolice, ejendomsskattebillet, forbrugsregning eller budget – Jarvis lægger posterne ind.</p>
        <textarea id="esTxt" rows="4" placeholder="Indsæt tekst"></textarea><button class="btn sub sm" type="button" id="esTxtGo">Læg ind via Jarvis</button>`)}`,
    laan: `${e.laan.length ? `<div class="es-tabsum"><span><small>Restgæld</small><b>${kk(r.gaeld)}</b></span><span><small>Rente inkl. bidrag</small><b>${pct(r.rente_snit)}</b></span><span><small>Ydelse pr. md</small><b>${kr(r.ydelseAar / 12)}</b></span><span><small>Afdrag pr. md</small><b>${kr(r.afdragAar / 12)}</b></span></div>` : ""}
      ${loanCards(e, today)}
      <button type="button" class="es-tool es-wide" data-lfind="renter"><b>Tjek dagens renter</b><small>Sammenlign med markedet – kan omlægning betale sig?</small></button>
      ${det("addl", "＋ Tilføj lån", `<form class="es-add" data-add="laan"><input name="navn" placeholder="Fx Totalkredit F5"><input name="restgaeld" inputmode="numeric" placeholder="Restgæld"><input name="rente_pct" inputmode="decimal" placeholder="Rente %">
        <input name="bidrag_pct" inputmode="decimal" placeholder="Bidrag %"><input name="ydelse" inputmode="numeric" placeholder="Ydelse"><select name="frekvens">${opts({ md: "pr. md", kvartal: "pr. kvartal" }, "md")}</select>
        <select name="rentetype">${opts(LOAN_TYPES, "fast")}</select><label class="es-dl">Rentetilpasning<input name="rentetilpasning" type="date"></label><button class="btn sm">Tilføj</button></form>`)}
      ${loanFindHTML(e)}`,
    indtaegter: `${e.indtaegter.length ? `<div class="es-tabsum"><span><small>Leje pr. md</small><b>${kr(r.lejeAar / 12)}</b></span><span><small>Pr. år</small><b>${kr(r.lejeAar)}</b></span>${r.brutto_pct != null ? `<span><small>Bruttoafkast</small><b>${pct(r.brutto_pct)}</b></span>` : ""}<span><small>Ubetalt</small><b class="${restance ? "neg" : "pos"}">${kr(restance)}</b></span></div>` : ""}
      ${e.indtaegter.map((x) => { const st = rentStatus(x); return `<div class="card es-rent"><div class="es-rent-h"><div><b>${esc(x.navn)}</b>${x.lejer ? ` · ${esc(x.lejer)}` : ""}
          <small>${kr(x.beloeb)} ${FREQ_TXT[x.frekvens] || ""}${x.fra ? ` · fra ${dkDate(x.fra)}` : ""}${x.til ? ` · til ${dkDate(x.til)}` : ""}${x.depositum ? ` · depositum ${kr(x.depositum)}` : ""}${x.telefon ? ` · ${esc(x.telefon)}` : ""}${x.email ? ` · <button type="button" class="linkbtn" data-mail-to="${esc(x.email)}" data-mail-name="${esc(x.lejer || "")}" title="Skriv mail til lejeren">${esc(x.email)}</button>` : ""}</small></div>
          <button type="button" class="es-del" data-es-del="indtaegt:${x.id}" aria-label="Slet">✕</button></div>
        ${st.maaneder.length ? `<div class="es-pay">${st.maaneder.slice(-6).map((m) => `<button type="button" class="es-chip ${m.status === "ikke forfalden" ? "fremtid" : m.status}" data-pay="${x.id}:${m.maaned}" title="Tryk for at skifte">${MDR[+m.maaned.slice(5) - 1].replace(".", "")} ${m.maaned.slice(2, 4)}<small>${{ betalt: "✓ betalt", mangler: "mangler", ukendt: "–", "ikke forfalden": "ikke forfalden" }[m.status] || "–"}</small></button>`).join("")}</div>
          ${!st.registreret ? `<p class="muted es-small">Tryk på en måned for at markere den betalt – så holder Jarvis øje med restance fra da af.</p>` : st.restance ? `<p class="neg es-small">Restance ${kr(st.restance)} (${st.ubetalt.length} md)</p>` : `<p class="pos es-small">Ingen restance</p>`}` : `<p class="muted es-small">Udfyld "fra"-dato for at følge betalingerne måned for måned.</p>`}</div>`; }).join("") || `<p class="muted es-none">Ingen lejere endnu.</p>`}
      ${det("addi", "＋ Tilføj lejer", `<form class="es-add" data-add="indtaegt"><input name="navn" placeholder="Fx Husleje 1. sal"><input name="lejer" placeholder="Lejer"><input name="beloeb" inputmode="numeric" placeholder="Leje" required>
        <select name="frekvens">${opts({ md: "pr. md", kvartal: "pr. kvartal", aar: "pr. år" }, "md")}</select><label class="es-dl">Fra<input name="fra" type="date"></label><label class="es-dl">Udløber<input name="til" type="date"></label>
        <input name="depositum" inputmode="numeric" placeholder="Depositum"><input name="telefon" placeholder="Telefon"><input name="email" type="email" data-ek="contact" autocomplete="off" placeholder="E-mail"><button class="btn sm">Tilføj lejer</button></form>`, !e.indtaegter.length)}`,
    regnskab: `<div class="es-add"><label class="es-small">År <select id="esYear">${[0, 1, 2, 3].map((k) => new Date().getFullYear() - k).map((y) => `<option ${y === repYear ? "selected" : ""}>${y}</option>`).join("")}</select></label>
        <button class="btn sub sm" type="button" id="esCsv">Hent som CSV (Excel)</button><button class="btn ghost sm" type="button" id="esRepAsk">Få Jarvis til at gennemgå det</button></div>
      <div class="es-tabsum"><span><small>Indtægter</small><b>${kr(rep.indtaegter)}</b></span><span><small>Udgifter inkl. renter</small><b>${kr(rep.udgifter_i_alt + rep.renter)}</b></span><span><small>Resultat</small><b class="${rep.resultat < 0 ? "neg" : "pos"}">${kr(rep.resultat)}</b></span></div>
      <div class="card"><h3>Indtægter ${rep.aar}</h3>${rep.leje.map((l) => `<div class="es-kv"><span>${esc(l.navn)}${l.lejer ? ` (${esc(l.lejer)})` : ""}</span><b>${kr(l.beloeb)}${l.betalt != null ? ` <small class="muted">(betalt ${kr(l.betalt)})</small>` : ""}</b></div>`).join("") || `<p class="muted">Ingen.</p>`}
        <p class="es-total">I alt <b>${kr(rep.indtaegter)}</b></p></div>
      <div class="card"><h3>Udgifter ${rep.aar}</h3>${Object.entries(rep.udgifter).map(([k, v]) => `<div class="es-kv"><span>${esc(CATS[k]?.split(" (")[0] || k)}</span><b>${kr(v)}</b></div>`).join("")}
        <div class="es-kv"><span>Renter og bidrag (anslået)</span><b>${kr(rep.renter)}</b></div><p class="es-total">I alt <b>${kr(rep.udgifter_i_alt + rep.renter)}</b> · Resultat <b class="${rep.resultat < 0 ? "neg" : "pos"}">${kr(rep.resultat)}</b></p>
        <p class="muted es-small">${esc(rep.note)}</p></div>
      ${taxHTML(e)}`,
    opgaver: `${rowsHTML(e.opgaver.slice().sort((a, b) => (a.status === "faerdig") - (b.status === "faerdig") || String(a.forfald || "9").localeCompare(String(b.forfald || "9"))), [["", (x) => `<label class="es-chk"><input type="checkbox" data-es-done="${x.id}" ${x.status === "faerdig" ? "checked" : ""}> <span>${esc(x.tekst)}</span></label>`], ["", (x) => `${x.forfald ? `<span class="${x.status !== "faerdig" && x.forfald < today ? "neg" : ""}">${dkDate(x.forfald)}</span>` : ""}${x.pris ? `<small>${kr(x.pris)}</small>` : ""}`, "n"]], "opgave")}
      <form class="es-add" data-add="opgave"><input name="tekst" placeholder="Fx Rens tagrender" required><label class="es-dl">Senest<input name="forfald" type="date"></label><input name="pris" inputmode="numeric" placeholder="Pris (valgfri)"><button class="btn sm">Tilføj</button></form>`,
    undersoeg: `<div class="es-tools">
        <button type="button" class="es-tool" data-es-do="mappe"><b>Ejendomsmappe</b><small>BBR, lokalplan, byggeret, luftfoto, 3D</small></button>
        <button type="button" class="es-tool" data-es-do="vaerdi"><b>Hvad er den værd?</b><small>Marked, naboernes salg, vurdering</small></button>
        <button type="button" class="es-tool" data-es-do="spar"><b>Find besparelser</b><small>Forsikring, energi, lån, skat</small></button>
        <button type="button" class="es-tool" data-es-do="vedligehold"><b>Vedligeholdelsesplan</b><small>Ud fra alder, tag, vinduer, installationer</small></button>
        <button type="button" class="es-tool" data-es-do="udlej"><b>Udlejning</b><small>Hvad kan den lejes ud for, og hvad giver det?</small></button>
        <button type="button" class="es-tool" data-es-do="spoerg"><b>Spørg Jarvis</b><small>Alt om denne ejendom</small></button></div>
      ${e.undersoegelser.length ? `<div class="card"><h3>Gemte undersøgelser</h3>${e.undersoegelser.slice().reverse().map((u) => `<details><summary>${esc(u.titel || "Undersøgelse")} <small class="muted">${esc(u.dato || "")}</small></summary><p style="white-space:pre-wrap;font-size:13px">${esc(u.tekst || "")}</p></details>`).join("")}</div>` : ""}`,
  };
  return `<div class="es-head"><button class="btn ghost sm" id="esBack" type="button">← Alle ejendomme</button></div>
    <div class="es-title" style="--es-c:${TYPE_CLR[e.type]}"><span class="es-type-chip">${esc(TYPES[e.type])} · ${esc(STATUS[e.status])}</span><h2>${esc(e.navn)}</h2>${e.adresse && e.adresse !== e.navn ? `<p class="muted">${esc(e.adresse)}${e.boligareal ? ` · ${e.boligareal} m²` : ""}${e.koebsdato ? ` · købt ${dkDate(e.koebsdato)}` : ""}</p>` : ""}</div>
    <div class="seg es-tabs" role="tablist">${tabs.map(([k, l, n, flag]) => `<button type="button" role="tab" data-es-tab="${k}" aria-selected="${k === tab}">${l}${n ? ` <small class="es-tn">${n}</small>` : ""}${flag ? `<i class="es-tdot"></i>` : ""}</button>`).join("")}</div>
    <div class="es-body">${body[tab]}</div>`;
}

const ASK = {
  vaerdi: (e) => `Hvad er min ejendom ${e.adresse || e.navn} værd i dag? Brug markedstal og naboernes salg, og opdatér værdien på ejendommen bagefter (estate_update).`,
  spar: (e) => `Gennemgå udgifterne på min ejendom ${e.navn} og find konkrete besparelser (forsikring, energi, lån/omlægning, ejendomsskat, abonnementer). Regn hvad hver ting sparer om året.`,
  vedligehold: (e) => `Lav en vedligeholdelsesplan for ${e.adresse || e.navn}${e.boligareal ? ` (${e.boligareal} m²)` : ""} for de næste 10 år med anslåede priser, og læg de første opgaver ind på ejendommen (estate_update opgave).`,
  udlej: (e) => `Hvad kan ${e.adresse || e.navn} lejes ud for, og hvad giver det efter alle udgifter, skat og risiko? Brug ejendommens tal.`,
  spoerg: (e) => `Fortæl mig om min ejendom ${e.navn} – hvordan ser økonomien ud, og hvad bør jeg gøre nu?`,
};

export function renderEstates(host) {
  if (bedt) bedt = false; else { const a = aktiv(); if (a) openId = a.ejendom?.id || null; }   // samme ejendom som på de andre sider
  state.estates = list().map(normalizeEstate);
  const draw = () => {
    if (!host.isConnected && redraw === draw) { redraw = null; return; }
    const e = openId && list().find((x) => x.id === openId);
    if (e && bg.res[e.id] && fundOf(e.id) && auto.id !== e.id) auto = { id: e.id, running: false, progress: "", res: bg.res[e.id] };   // vis baggrundsfund
    if (e) { const p = alle().find((x) => x.ejendom?.id === e.id); if (p && p.key !== aktivNoegle()) saetAktiv(p.key); }
    host.innerHTML = `<div class="ejd-linje"></div><div class="es-wrap">${e ? detailHTML(e) : overviewHTML()}</div>`;
    ejdLinje(host.querySelector(".ejd-linje"), "ejendomme", { onVaelg: (p) => { if (p && !p.ejendom) return aabnStation(p.sager.length ? "byggesag" : "bolig", p); openId = p?.ejendom.id || null; tab = "overblik"; draw(); } });
    $$("[data-es-sag]", host).forEach((b) => (b.onclick = () => import("./byggesag-ui.js").then((B) => { B.aabnSag(b.dataset.esSag); gaa("byggesag"); })));
    for (const ns of $$("[data-es-nysag]", host)) ns.onclick = () => aabnStation("byggesag", alle().find((x) => x.ejendom?.id === openId));
    wire(e);
    if (!e && list().length && !bg.running && Date.now() - (state.settings?.esAuto?.at || 0) > WEEK) setTimeout(runBg, 400);
  };
  redraw = draw;
  const others = () => list().filter((x) => x.id !== openId && x.status !== "solgt");
  async function runAuto(e) {
    auto = { id: e.id, running: true, progress: "", res: null }; tab = "overblik"; draw();
    try {
      const F = FIND || await findReady; if (!F) throw new Error("Kunne ikke indlæse søgningen – prøv igen");
      const { api } = await import("./account.js"); const { generate } = await import("./core.js");
      const res = await F.autoFind(e, { api, generate, bills: state.bills || [], others: others(), onProgress: (t) => { if (auto.id === e.id) { auto.progress = t; const p = host.querySelector(".es-prog"); if (p) p.textContent = t; } } });
      auto = { id: e.id, running: false, progress: "", res }; bg.res[e.id] = res; setFund(e.id, F.findCount(res));
    } catch (err) { auto = { id: null, running: false, progress: "", res: null }; toast(err.message || "Søgningen fejlede", 6000); }
    if (openId === e.id) draw();
  }
  const setFund = (id, n) => { const A = (state.settings.esAuto ||= {}); (A.fund ||= {})[id] = n; save("settings"); };
  async function runBg() {
    if (bg.running) return;
    const A = (state.settings.esAuto ||= {}); A.at = Date.now(); save("settings");
    bg.running = true; bg.progress = ""; if (!openId) draw();
    try {
      const F = FIND || await findReady; if (!F) throw new Error("");
      const { api } = await import("./account.js");
      // Uden AI i baggrunden (koster kvote) – kun regler; AI bruges, når du selv trykker "Find alt"
      const res = await F.autoFindAll(list(), { api, bills: state.bills || [], onProgress: (t) => { bg.progress = t; const p = host.querySelector(".es-bg-p"); if (p) p.textContent = t; } });
      const okAny = Object.values(res).some((r) => r.kilder.some((k) => k.ok && k.k !== "regninger"));
      for (const [id, r] of Object.entries(res)) { bg.res[id] = r; setFund(id, okAny ? F.findCount(r) : 0); }
    } catch { /* stille – prøver igen næste uge */ }
    bg.running = false; if (host.isConnected) draw();
  }
  const update = (e, fn) => { const i = list().findIndex((x) => x.id === e.id); const ne = normalizeEstate(fn(normalizeEstate(e))); ne.updated = Date.now(); state.estates[i] = ne; persist(); draw(); };
  function wire(e) {
    $$("[data-es-open]", host).forEach((b) => (b.onclick = () => { openId = b.dataset.esOpen; tab = b.dataset.esTotab || "overblik"; draw(); scrollTo({ top: 0 }); }));
    $$("details[data-det]", host).forEach((d) => d.addEventListener("toggle", () => { d.open ? openDet.add(d.dataset.det) : openDet.delete(d.dataset.det); }));
    $$("[data-es-goto]", host).forEach((b) => (b.onclick = () => {
      const g = b.dataset.esGoto;
      if (g === "stamdata") { tab = "overblik"; openDet.add("stamdata"); draw(); $("[data-det=stamdata]", host)?.scrollIntoView({ behavior: "smooth", block: "center" }); return; }
      tab = g; if (g === "udgifter") openDet.add("find"); draw(); scrollTo({ top: 0 });
    }));
    const nb = $("#esNew", host);
    if (nb) nb.onclick = () => { adding = !adding; draw(); if (adding) $("#esNewForm [name=navn]", host)?.focus(); };
    const nf = $("#esNewForm", host);
    if (nf) {
      $("#esNewCancel", host).onclick = () => { adding = false; draw(); };
      nf.onsubmit = (ev) => {
        ev.preventDefault();
        const d = Object.fromEntries(new FormData(nf).entries());
        const navn = d.navn.trim(); if (!navn) return;
        let ne = normalizeEstate({ navn: navn.split(",")[0], adresse: /\d{4}/.test(navn) ? navn : "", type: d.type, status: d.status, koebspris: d.koebspris, koebsdato: d.koebsdato, boligareal: d.boligareal });
        try {
          if (num(d.vaerdi)) ne = setValue(ne, d.vaerdi, "dig");
          if (num(d.restgaeld)) ne = addItem(ne, "laan", { navn: "Lån", restgaeld: d.restgaeld });
          if (num(d.leje)) ne = addItem(ne, "indtaegt", { navn: "Husleje", beloeb: d.leje, frekvens: "md" });
        } catch (err) { return toast(err.message); }
        state.estates = [...list(), ne]; persist(); adding = false; openId = ne.id; tab = "overblik"; draw(); scrollTo({ top: 0 });
        toast(`${ne.navn} oprettet – udfyld det, der mangler`);
      };
    }
    const bn = $("#esBgNow", host); if (bn) bn.onclick = () => runBg();
    const addTasks = (pairs) => {
      let n = 0;
      for (const [title, d] of pairs) if (!(state.tasks || []).some((t) => t.title === title && String(t.due || "").slice(0, 10) === d)) {
        (state.tasks ||= []).unshift({ id: uid(), title: title.slice(0, 200), due: new Date(`${d}T09:00:00`).toISOString(), priority: 2, done: false, createdAt: Date.now() }); n++;
      }
      save("tasks"); draw(); toast(n ? `${n} lagt i Opgaver med påmindelse` : "Står allerede i Opgaver");
    };
    $$("[data-es-task]", host).forEach((b) => (b.onclick = (ev) => { ev.stopPropagation(); addTasks([JSON.parse(b.dataset.esTask)]); }));
    $$("[data-es-task-all]", host).forEach((b) => (b.onclick = () => addTasks(JSON.parse(b.dataset.esTaskAll))));
    if (!e) return;
    const tp = $("#esTaxPlat", host); if (tp) tp.onchange = () => update(e, (x) => ({ ...x, skat: { ...x.skat, platform: tp.checked } }));
    const tq = $("#esTaxPar", host); if (tq) tq.onchange = () => { (state.settings.esSkat ||= {}).par = tq.checked; save("settings"); draw(); };
    if (pendingAuto === e.id) { pendingAuto = null; setTimeout(() => runAuto(e), 0); }
    const ab = $("#esAuto", host); if (ab) ab.onclick = () => runAuto(e);
    $$("[data-es-autogo]", host).forEach((b) => (b.onclick = () => runAuto(e)));
    $$("[data-af]", host).forEach((f) => (f.onchange = () => {
      const [w, i, k] = f.dataset.af.split(":"), arr = w === "u" ? auto.res.udgifter : auto.res.laan;
      arr[+i][k] = ["beloeb", "restgaeld", "rente_pct", "bidrag_pct", "ydelse"].includes(k) ? num(f.value) : f.value;
    }));
    const aa = $("#esAutoAdd", host);
    if (aa) aa.onclick = () => {
      const R = auto.res, on = (k) => !!$(`[data-au="${k}"]`, host)?.checked;
      const u = R.udgifter.filter((_, i) => on(`u:${i}`)), l = R.laan.filter((_, i) => on(`l:${i}`)), nye = R.leje.nye.filter((_, i) => on(`n:${i}`)), bet = on("b:0") ? R.leje.betalinger : [];
      const ch = (R.aendringer || []).filter((_, i) => on(`c:${i}`));
      if (!u.length && !l.length && !nye.length && !bet.length && !ch.length) return toast("Vælg mindst én");
      const errs = [];
      const step = (acc, fn) => { try { return fn(acc); } catch (err) { errs.push(err.message); return acc; } };
      delete bg.res[e.id]; setFund(e.id, 0); auto = { id: null, running: false, progress: "", res: null };
      update(e, (x) => {
        x = u.reduce((acc, c) => step(acc, (a) => addItem(a, "udgift", { navn: c.navn, kategori: c.kategori, beloeb: c.beloeb, frekvens: c.frekvens })), x);
        x = l.reduce((acc, c) => step(acc, (a) => addItem(a, "laan", c)), x);
        x = nye.reduce((acc, c) => step(acc, (a) => addItem(a, "indtaegt", { navn: c.navn, lejer: c.lejer, beloeb: c.beloeb, frekvens: c.frekvens, fra: c.fra })), x);
        x = { ...x, udgifter: x.udgifter.map((y) => { const c = ch.find((c) => c.id === y.id); return c ? { ...y, beloeb: c.til } : y; }) };
        return bet.reduce((acc, b) => step(acc, (a) => setPayment(a, b.id, b.maaned, "betalt")), x);
      });
      toast([u.length && `${u.length} udgift(er)`, l.length && `${l.length} lån`, nye.length && `${nye.length} lejeindtægt(er)`, bet.length && `${bet.length} lejebetaling(er)`, ch.length && `${ch.length} nye beløb`].filter(Boolean).join(", ") + " lagt ind" + (errs.length ? ` – ${errs.length} sprunget over: ${errs[0]}` : "") + (l.some((c) => !c.restgaeld) ? ". Udfyld restgælden, hvor den mangler" : ""), 6000);
    };
    const ac = $("#esAutoClear", host); if (ac) ac.onclick = () => { delete bg.res[e.id]; setFund(e.id, 0); auto = { id: null, running: false, progress: "", res: null }; draw(); };
    $("#esBack", host).onclick = () => { openId = null; saetAktiv(""); openDet.clear(); draw(); };
    $$("[data-es-tab]", host).forEach((b) => (b.onclick = () => { tab = b.dataset.esTab; draw(); }));
    { const tb = $(".es-tabs", host), on = $("[data-es-tab][aria-selected=true]", host); if (tb && on) tb.scrollLeft = on.offsetLeft - (tb.clientWidth - on.offsetWidth) / 2; }
    const sv = $("#esSave", host);
    if (sv) sv.onclick = () => update(e, (x) => { $$("[data-f]", host).forEach((f) => { const k = f.dataset.f; x[k] = ["koebspris", "vaerdi", "boligareal", "grund"].includes(k) ? num(f.value) : f.value; }); const before = e.vaerdi; if (x.vaerdi && x.vaerdi !== before) x = setValue(x, x.vaerdi, "dig"); if (x.vaerdi && !x.vaerdi_dato) x.vaerdi_dato = new Date().toISOString().slice(0, 10); toast("Gemt"); return x; });
    const rm = $("#esRemove", host);
    if (rm) rm.onclick = () => { if (!confirm(`Slet ${e.navn} og alle dens tal?`)) return; state.estates = list().filter((x) => x.id !== e.id); persist(); openId = null; draw(); };
    $$("form.es-add", host).forEach((f) => (f.onsubmit = (ev) => {
      ev.preventDefault();
      const data = Object.fromEntries(new FormData(f).entries());
      try { update(e, (x) => addItem(x, f.dataset.add, data)); } catch (err) { toast(err.message); }
    }));
    $$("[data-mail-to]", host).forEach((b) => (b.onclick = () => openComposer({ to: [b.dataset.mailName ? `${b.dataset.mailName} <${b.dataset.mailTo}>` : b.dataset.mailTo] })));
    $$("[data-es-del]", host).forEach((b) => (b.onclick = () => {
      const [kind, id] = b.dataset.esDel.split(":");
      const key = { udgift: "udgifter", laan: "laan", indtaegt: "indtaegter", opgave: "opgaver" }[kind];
      update(e, (x) => ({ ...x, [key]: x[key].filter((y) => y.id !== id) }));
    }));
    $$("[data-es-done]", host).forEach((c) => (c.onchange = () => update(e, (x) => ({ ...x, opgaver: x.opgaver.map((o) => (o.id === c.dataset.esDone ? { ...o, status: c.checked ? "faerdig" : "aaben" } : o)) }))));
    const today = () => new Date().toISOString().slice(0, 10);
    const vs = $("#esValSave", host);
    if (vs) vs.onclick = () => { try { update(e, (x) => setValue(x, $("#esVal", host).value, "dig", today())); toast("Værdi gemt"); } catch (err) { toast(err.message); } };
    const vm = $("#esValMarket", host);
    if (vm) vm.onclick = async () => {
      vm.disabled = true; vm.textContent = "Henter…";
      try {
        const { api } = await import("./account.js");
        const r = await api(`/api/property/lookup?${new URLSearchParams({ adresse: e.adresse, kategori: e.type === "sommerhus" ? "fritidshus" : "hus", areal: e.boligareal })}`);
        const m2 = r?.marked?.m2_pris; if (!m2) throw new Error("Ingen markedstal for området");
        update(e, (x) => setValue(x, Math.round(m2 * x.boligareal / 5000) * 5000, `${r.marked.omraade} ${m2.toLocaleString("da-DK")} kr/m²`, today()));
        toast(`Markedsværdi: ${kk(m2 * e.boligareal)}`);
      } catch (err) { toast(err.message || "Log ind under Konto for markedstal"); vm.disabled = false; vm.textContent = "Hent markedsværdi"; }
    };
    const sh = $("#esShock", host); if (sh) sh.onchange = () => { shock = num(sh.value); draw(); };
    $$("[data-pay]", host).forEach((b) => (b.onclick = () => { const [id, m] = b.dataset.pay.split(":"); update(e, (x) => setPayment(x, id, m, b.classList.contains("betalt") ? "mangler" : "betalt")); }));
    $$("[data-bill-add]", host).forEach((b) => (b.onclick = () => {
      const bill = (state.bills || []).find((x) => x.id === b.dataset.billAdd); if (!bill) return;
      const freq = $(`[data-bill-freq="${bill.id}"]`, host)?.value || "aar";
      try { update(e, (x) => addItem(x, "udgift", { navn: bill.kreditor, beloeb: bill.beloeb, frekvens: freq, dato: bill.forfald || "", kategori: "" })); toast("Lagt ind som udgift"); } catch (err) { toast(err.message); }
    }));
    const setCands = (items, msg) => {
      const kept = FIND ? FIND.dedupe(items, e) : items, skipped = items.length - kept.length;
      cands = { id: e.id, items: kept, msg: items.length ? `${kept.length} forslag fra ${msg}${skipped ? ` (${skipped} står der allerede)` : ""}` : `Fandt ingen udgifter i ${msg}` }; draw();
    };
    $$("[data-find]", host).forEach((b) => (b.onclick = async () => {
      const k = b.dataset.find;
      if (k === "eboks") return dispatchEvent(new CustomEvent("jarvis:ask", { detail: `Søg i e-Boks (eboks_list, 90 dage) efter regninger og opkrævninger for ejendommen ${e.navn}${e.adresse ? ` (${e.adresse})` : ""} – ejendomsskat, forsikring, renovation, vand, varme, el, forening – og læg dem ind med estate_update (rigtig kategori og frekvens).` }));
      if (k === "tekst") { const t = prompt("Skriv eller indsæt udgifterne (fx \"Forsikring 1.450 kr pr. kvartal, vand 400 kr/md\")"); if (!t) return;
        const items = FIND.extractFromText(t, "indtastet"); if (items.length) return setCands(items, "teksten");
        try { const { generate } = await import("./core.js"); setCands(await FIND.extractWithAI(t, generate, "indtastet"), "teksten (læst af AI'en)"); } catch (err) { toast(err.message); } return; }
      if (k === "bank") {
        const sm = b.querySelector("small"), was = sm.textContent; b.disabled = true; sm.textContent = "Henter posteringer…";
        try { const { api } = await import("./account.js"); const tx = await FIND.bankTransactions({ api }); setCands(FIND.recurringFromTransactions(tx, e, others()), `banken (faste betalinger, ${tx.length} posteringer)`); }
        catch (err) { toast(err.message, 6000); b.disabled = false; sm.textContent = was; }
        return;
      }
      if (k === "mail") {
        b.disabled = true; b.querySelector("small").textContent = "Søger…";
        try { const { api } = await import("./account.js"); const { generate } = await import("./core.js");
          const items = await FIND.fromMail(e, { api, generate }); setCands(items, "mailen (inkl. PDF-bilag fra mailkonti forbundet med IMAP)"); }
        catch (err) { toast(err.message); b.disabled = false; b.querySelector("small").textContent = "Regninger, policer, acontoopkrævninger"; }
      }
    }));
    $$("[data-find-file]", host).forEach((inp) => (inp.onchange = async () => {
      const files = [...inp.files]; if (!files.length || !FIND) return;
      const { generate } = await import("./core.js");
      const all = []; let kind = "";
      for (const f of files) { try { const r = await FIND.fromFile(f, e, { generate, others: others() }); kind = r.kind; all.push(...r.items); } catch (err) { toast(`${f.name}: ${err.message}`); } }
      setCands(all, kind === "bank" ? "bankudtoget (faste betalinger)" : files.map((f) => f.name).join(", "));
    }));
    $$("[data-cf]", host).forEach((f) => (f.onchange = () => { const [i, k] = f.dataset.cf.split(":"); cands.items[+i][k] = k === "beloeb" ? num(f.value) : f.value; }));
    const ca = $("#esCandAdd", host);
    if (ca) ca.onclick = () => {
      const pick = cands.items.filter((_, i) => $(`[data-cand="${i}"]`, host)?.checked);
      if (!pick.length) return toast("Vælg mindst én");
      cands = { id: null, items: [], msg: "" };
      try { update(e, (x) => pick.reduce((acc, c) => addItem(acc, "udgift", { navn: c.navn, kategori: c.kategori, beloeb: c.beloeb, frekvens: c.frekvens }), x)); toast(`${pick.length} udgift(er) lagt ind`); } catch (err) { toast(err.message); }
    };
    const cc = $("#esCandClear", host); if (cc) cc.onclick = () => { cands = { id: null, items: [], msg: "" }; draw(); };
    const setL = (items, msg) => {
      const kept = FIND ? FIND.dedupeLoans(items, e) : items, skipped = items.length - kept.length;
      lcands = { id: e.id, items: kept, msg: items.length ? `${kept.length} lån fundet i ${msg}${skipped ? ` (${skipped} står der allerede)` : ""}` : `Fandt ingen lån i ${msg}` }; draw();
    };
    $$("[data-lfind]", host).forEach((b) => (b.onclick = async () => {
      const k = b.dataset.lfind;
      const mine = e.laan.map((l) => `${l.navn}: restgæld ${kr(l.restgaeld)}, ${l.rente_pct} % + bidrag ${l.bidrag_pct || "?"} %, ${LOAN_TYPES[l.rentetype] || ""}${l.rentetilpasning ? `, rentetilpasning ${l.rentetilpasning}` : ""}`).join("; ");
      if (k === "renter") return dispatchEvent(new CustomEvent("jarvis:ask", { detail: `Find dagens realkreditrenter i Danmark (fast rente 30 år, F5, F3, F-kort/variabel, og bidragssatser hos de store realkreditinstitutter) med kilder, og sammenlign med mine lån på ${e.navn}: ${mine || "(ingen lån registreret endnu)"}. Kan det betale sig at omlægge op eller ned? Regn ydelse før/efter, kursgevinst/-tab og omkostninger, og sig hvornår det typisk betaler sig. Ikke rådgivning – sig hvad jeg skal spørge banken om.` }));
      if (k === "eboks") return dispatchEvent(new CustomEvent("jarvis:ask", { detail: `Søg i e-Boks (eboks_list, 365 dage) efter terminsopkrævninger, årsopgørelser og låneoversigter fra realkredit/bank for ejendommen ${e.navn}, og læg lånene ind med estate_update laan (restgaeld, rente_pct, bidrag_pct, ydelse, frekvens, rentetype, laangiver, rentetilpasning).` }));
      if (k === "tekst") { const t = prompt("Skriv eller indsæt låneoplysningerne (fx fra netbanken eller en terminsopkrævning)"); if (!t) return;
        let items = FIND.extractLoans(t, "indtastet");
        if (!items.length) { try { const { generate } = await import("./core.js"); items = await FIND.extractLoansWithAI(t, generate, "indtastet"); } catch (err) { toast(err.message); } }
        return setL(items, "teksten"); }
      if (k === "bank") {
        const sm = b.querySelector("small"), was = sm.textContent; b.disabled = true; sm.textContent = "Henter posteringer…";
        try { const { api } = await import("./account.js"); setL(FIND.loansFromTransactions(await FIND.bankTransactions({ api })), "banken (ydelser det seneste år – udfyld restgæld og rente)"); }
        catch (err) { toast(err.message, 6000); b.disabled = false; sm.textContent = was; }
        return;
      }
      if (k === "mail") {
        b.disabled = true; b.querySelector("small").textContent = "Søger…";
        try { const { api } = await import("./account.js"); const { generate } = await import("./core.js"); setL(await FIND.loansFromMail(e, { api, generate }), "mailen"); }
        catch (err) { toast(err.message); b.disabled = false; b.querySelector("small").textContent = "Terminsopkrævning, årsopgørelse, realkredit"; }
      }
    }));
    $$("[data-lfind-file]", host).forEach((inp) => (inp.onchange = async () => {
      const files = [...inp.files]; if (!files.length || !FIND) return;
      const { generate } = await import("./core.js");
      const all = [];
      for (const f of files) { try { all.push(...await FIND.loansFromFile(f, { generate })); } catch (err) { toast(`${f.name}: ${err.message}`); } }
      setL(all, files.map((f) => f.name).join(", "));
    }));
    $$("[data-lf]", host).forEach((f) => (f.onchange = () => { const [i, k] = f.dataset.lf.split(":"); lcands.items[+i][k] = ["restgaeld", "rente_pct", "bidrag_pct", "ydelse"].includes(k) ? num(f.value) : f.value; }));
    const la = $("#esLAdd", host);
    if (la) la.onclick = () => {
      const pick = lcands.items.filter((_, i) => $(`[data-lcand="${i}"]`, host)?.checked);
      if (!pick.length) return toast("Vælg mindst ét lån");
      lcands = { id: null, items: [], msg: "" };
      try { update(e, (x) => pick.reduce((acc, c) => addItem(acc, "laan", c), x)); toast(`${pick.length} lån lagt ind${pick.some((c) => !c.restgaeld) ? " – udfyld restgælden, hvor den mangler" : ""}`); } catch (err) { toast(err.message); }
    };
    const lc = $("#esLClear", host); if (lc) lc.onclick = () => { lcands = { id: null, items: [], msg: "" }; draw(); };
    const tg = $("#esTxtGo", host);
    if (tg) tg.onclick = () => { const t = $("#esTxt", host).value.trim(); if (!t) return toast("Indsæt en tekst"); dispatchEvent(new CustomEvent("jarvis:ask", { detail: `Læg udgifterne fra denne tekst ind på ejendommen ${e.navn} (estate_update, brug rigtige kategorier og frekvenser):\n${t.slice(0, 6000)}` })); };
    const ys = $("#esYear", host); if (ys) ys.onchange = () => { repYear = +ys.value; draw(); };
    const cv = $("#esCsv", host);
    if (cv) cv.onclick = () => { const url = URL.createObjectURL(new Blob([reportCsv(yearReport(e, repYear), e.navn)], { type: "text/csv" })); const a = document.createElement("a"); a.href = url; a.download = `${e.navn.replace(/[^\wæøåÆØÅ -]/g, "")} ${repYear}.csv`; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 20000); };
    const ra = $("#esRepAsk", host);
    if (ra) ra.onclick = () => dispatchEvent(new CustomEvent("jarvis:ask", { detail: `Gennemgå årsregnskabet ${repYear} for min ejendom ${e.navn} (estate_overview): hvad ser forkert eller dyrt ud, hvad mangler, og hvilke fradrag/regler skal jeg være opmærksom på som udlejer i Danmark?` }));
    $$("[data-es-ask]", host).forEach((b) => (b.onclick = () => {
      const k = b.dataset.esAsk;
      if (k === "udlej") return dispatchEvent(new CustomEvent("jarvis:ask", { detail: ASK.udlej(e) }));
      tab = "laan"; draw(); $("[data-lfind=renter]", host)?.click();
    }));
    $$("[data-es-do]", host).forEach((b) => (b.onclick = () => {
      const k = b.dataset.esDo;
      if (k === "mappe") {
        state.settings.boligMode = "mappe"; Object.assign((state.settings.ejendom ||= {}), { adresse: e.adresse || e.navn, autoGo: true }); save("settings");
        dispatchEvent(new CustomEvent("jarvis:go", { detail: "bolig" })); return;
      }
      dispatchEvent(new CustomEvent("jarvis:ask", { detail: ASK[k](e) }));
    }));
  }
  draw();
}
