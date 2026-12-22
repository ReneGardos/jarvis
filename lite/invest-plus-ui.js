// Investering – ekstra kort på siden: sammenlign papirer, fordeling af beholdningen, import fra Nordnet/Saxo og kommende regnskaber.
// Siden (invest-ui.js) tegner sig selv om hvert minut; derfor ligger al tilstand her i modulet, og kortene tegnes igen ved hver mountPlus().
import { esc, toast } from "./core.js";
import { da, dir, keyOf, pct, portfolioValue } from "./invest.js";
import * as P from "./invest-plus.js";

const CMP_RANGES = [["1mo", "1 md"], ["6mo", "6 md"], ["1y", "1 år"], ["5y", "5 år"]];
const S = {
  cmp: { open: false, sel: null, range: "6mo", data: {}, busy: false, fejl: "" },
  earn: { key: "", at: 0, items: [], grund: "", busy: false, svar: 0 },
  imp: { open: false, text: "", res: null, fil: "" },
};
let ctx = null, host = null;

const nameOf = (sym) => ctx.kurser.find((q) => keyOf(q.symbol) === keyOf(sym))?.navn || sym;
const symbols = () => { const seen = new Set(); return [...ctx.watch, ...ctx.holdings.map((h) => h.sym)].filter((s) => s && !/=x$/i.test(s) && !seen.has(keyOf(s)) && seen.add(keyOf(s))); };
const alive = () => host?.isConnected;
const typing = () => !!host?.querySelector("textarea:focus, input:focus");

// ---------------- Sammenlign ----------------
async function loadCompare() {
  const c = S.cmp, need = c.sel.filter((s) => !c.data[`${keyOf(s)}|${c.range}`]);
  if (!need.length || c.busy) return;
  c.busy = true; c.fejl = ""; draw();
  const got = await Promise.allSettled(need.map((s) => ctx.srv.get(`/api/markets/chart?${new URLSearchParams({ symbol: s, range: c.range })}`)));
  got.forEach((g, i) => { if (g.status === "fulfilled" && g.value?.punkter?.length > 1) c.data[`${keyOf(need[i])}|${c.range}`] = g.value.punkter; });
  const miss = need.filter((s) => !c.data[`${keyOf(s)}|${c.range}`]);
  c.fejl = miss.length ? `Ingen kurser for ${miss.map(nameOf).join(", ")} i perioden.` : "";
  c.busy = false; draw();
}

function compareHtml() {
  const c = S.cmp, list = symbols().slice(0, 12);
  if (list.length < 2) return "";
  c.sel = (c.sel || list.slice(0, 3)).filter((s) => list.some((x) => keyOf(x) === keyOf(s)));
  const chips = `<div class="ivp-chips" role="group" aria-label="Vælg op til fire papirer">${list.map((s) => { const i = c.sel.findIndex((x) => keyOf(x) === keyOf(s)); return `<button type="button" class="ivp-chip${i >= 0 ? ` on c${i % 4}` : ""}" data-px="cmp:${esc(s)}" aria-pressed="${i >= 0}">${esc(nameOf(s))}</button>`; }).join("")}</div>`;
  if (!c.open) return `<div class="card ivp-card"><h3>Sammenlign papirer</h3><p class="muted iv-small">Se, hvem der har klaret sig bedst – alle regnet i procent fra samme startdag.</p>${chips}
    <button type="button" class="btn sub sm" data-px="cmpopen">Vis sammenligning</button></div>`;
  const series = P.compareSeries(c.sel.map((s, ci) => ({ sym: s, navn: nameOf(s), ci, punkter: c.data[`${keyOf(s)}|${c.range}`] })).filter((x) => x.punkter));
  const order = [...series].sort((a, b) => b.slut - a.slut);
  return `<div class="card ivp-card"><h3>Sammenlign papirer</h3>${chips}
    <div class="iv-ranges" role="tablist" aria-label="Periode">${CMP_RANGES.map(([k, l]) => `<button type="button" data-px="rng:${k}" aria-selected="${c.range === k}">${l}</button>`).join("")}</div>
    ${c.busy && !series.length ? `<div class="iv-empty">Henter kurser …</div>` : P.compareSvg(series)}
    <ul class="ivp-legend">${order.map((x) => `<li><i class="c${c.sel.findIndex((s) => keyOf(s) === keyOf(x.sym)) % 4}"></i><span>${esc(x.navn)}</span><b class="iv-chg ${dir(x.slut)}">${pct(x.slut)}</b></li>`).join("")}</ul>
    ${c.fejl ? `<p class="muted iv-small">${esc(c.fejl)}</p>` : ""}
    <p class="muted iv-small">Procent siden periodens start, i hvert papirs egen valuta. Historisk afkast siger ikke noget sikkert om fremtiden.</p></div>`;
}

// ---------------- Fordeling + import ----------------
function importHtml() {
  const m = S.imp;
  if (!m.open) return `<button type="button" class="btn sub sm" data-px="impopen">Hent beholdning fra Nordnet, Saxo eller regneark</button>`;
  if (m.res?.rows.length) {
    const usikre = m.res.rows.filter((r) => !r.sikker).length;
    return `<form class="ivp-imp" data-pf="impsave"><p><b>${m.res.rows.length} ${m.res.rows.length === 1 ? "papir" : "papirer"} fundet</b>${m.fil ? ` i ${esc(m.fil)}` : ""}${m.res.sprunget ? ` · ${m.res.sprunget} linjer sprunget over` : ""}</p>
      ${usikre ? `<p class="iv-note">${usikre} symbol${usikre === 1 ? "" : "er"} er gættet ud fra navnet. Ret dem til børsens kortnavn (fx NVDA, NOVO-B.CO, VWS.CO), ellers kan Jarvis ikke finde kursen.</p>` : ""}
      <ul class="ivp-prev">${m.res.rows.map((r, i) => `<li><label><small>${esc(r.navn)}${r.valuta ? ` · ${esc(r.valuta)}` : ""}</small><input name="sym${i}" value="${esc(r.sym)}" aria-label="Symbol for ${esc(r.navn)}" class="${r.sikker ? "" : "tjek"}" maxlength="20" autocapitalize="characters"/></label>
        <span><b>${da(r.antal, r.antal % 1 ? 4 : 0)} stk</b><small>${r.kurs ? `købt ${da(r.kurs)}` : "købskurs mangler"}</small></span></li>`).join("")}</ul>
      <div class="ivp-acts"><button class="btn sm">Læg ${m.res.rows.length === 1 ? "det" : `alle ${m.res.rows.length}`} ind</button><button type="button" class="btn ghost sm" data-px="impback">Tilbage</button></div>
      <p class="muted iv-small">Papirer, du allerede har, lægges sammen (antal lægges til, købskursen vægtes). Filen bliver på din enhed.</p></form>`;
  }
  return `<form class="ivp-imp" data-pf="impread">
    <p class="muted iv-small"><b>Nordnet:</b> Min økonomi → Beholdning → Eksportér (CSV). <b>Saxo:</b> Konto → Positioner → Eksportér. Eller skriv selv, én linje pr. papir.</p>
    <label class="btn sub sm ivp-file">Vælg fil<input type="file" accept=".csv,.tsv,.txt,text/csv,text/plain" hidden/></label>
    <textarea name="tekst" rows="4" placeholder="10 NVDA 100&#10;25 novo 650&#10;0,15 btc" aria-label="Beholdning som tekst">${esc(m.text)}</textarea>
    ${m.res && !m.res.rows.length ? `<p class="iv-note">Jeg fandt ingen papirer. Filen skal have en kolonne med navn eller symbol og en med antal – eller skriv linjer som "10 NVDA 100".</p>` : ""}
    <div class="ivp-acts"><button class="btn sm">Læs</button><button type="button" class="btn ghost sm" data-px="impclose">Fortryd</button></div></form>`;
}

function allocHtml() {
  const pv = portfolioValue(ctx.holdings, ctx.kurser), a = P.allocation(pv.rows);
  if (!a.total) return `<div class="card ivp-card"><h3>${ctx.holdings.length ? "Fordeling" : "Hent din beholdning ind"}</h3>
    <p class="muted iv-small">${ctx.holdings.length ? "Fordelingen vises, når kurserne er hentet." : "Har du papirerne hos Nordnet eller Saxo, kan du hente dem alle ind på én gang i stedet for at skrive dem."}</p>${importHtml()}</div>`;
  const usd = a.valuta.find((v) => v.navn === "USD")?.pct || 0, noter = [];
  if (a.papirer.length >= 3 && a.top3_pct >= 75) noter.push(`De tre største papirer er ${da(a.top3_pct, 0)} % af beholdningen.`);
  if (usd >= 60) noter.push(`${da(usd, 0)} % ligger i dollar – falder dollaren 5 % mod kronen, falder de papirer ca. ${da(a.total * usd / 100 * 0.05, 0)} kr i værdi, uanset kursen.`);
  return `<div class="card ivp-card"><h3>Fordeling</h3>
    <ul class="ivp-bars">${a.papirer.map((p, i) => `<li><span class="n">${esc(p.navn)}</span><span class="b"><i class="c${i % 4}" style="width:${Math.max(2, Math.min(100, p.pct)).toFixed(1)}%"></i></span><b>${da(p.pct, 0)} %</b></li>`).join("")}</ul>
    <p class="iv-small"><span class="muted">Valuta:</span> ${a.valuta.map((v) => `${esc(v.navn)} ${da(v.pct, 0)} %`).join(" · ")}</p>
    ${noter.map((n) => `<p class="iv-note">${esc(n)}</p>`).join("")}${importHtml()}</div>`;
}

async function readFile(file) {
  const buf = new Uint8Array(await file.arrayBuffer());
  if (buf[0] === 0xff && buf[1] === 0xfe) return new TextDecoder("utf-16le").decode(buf);          // Nordnets eksport er ofte UTF-16
  if (buf[0] === 0xfe && buf[1] === 0xff) return new TextDecoder("utf-16be").decode(buf);
  const utf = new TextDecoder("utf-8").decode(buf);
  return (utf.match(/\uFFFD/g) || []).length > 2 ? new TextDecoder("windows-1252").decode(buf) : utf;
}

// ---------------- Kommende regnskaber ----------------
async function loadEarnings() {
  const e = S.earn, syms = symbols().slice(0, 12), key = syms.map(keyOf).join(",");
  if (e.busy || !syms.length || (e.key === key && Date.now() - e.at < 6 * 3600e3)) return;
  e.busy = true;
  const one = async (s) => { try { return await ctx.srv.get(`/api/markets/fundamentals?${new URLSearchParams({ symbol: s })}`); } catch { return null; } };
  const items = []; let grund = "", svar = 0;
  const take = (s, r) => { if (!r) return; if (r.ok) { svar++; if (r.naeste_regnskab) items.push({ sym: s, navn: nameOf(s), dato: r.naeste_regnskab }); } else if (r.grund === "ingen nøgle") grund = "ingen nøgle"; };
  take(syms[0], await one(syms[0]));
  if (grund !== "ingen nøgle") (await Promise.all(syms.slice(1).map(one))).forEach((r, i) => take(syms[i + 1], r));
  Object.assign(e, { key, at: Date.now(), items, grund, svar, busy: false });
  if (alive() && !typing()) draw();
}

function earningsHtml() {
  const e = S.earn, list = P.earningsList(e.items);
  if (e.grund === "ingen nøgle") return `<div class="card ivp-card"><h3>Kommende regnskaber</h3><p class="muted iv-small">Regnskabsdatoer kræver en gratis Finnhub-nøgle under Konto → Nøgler. Så viser Jarvis, hvornår selskaberne på din liste aflægger regnskab – det er de dage, kurserne flytter sig mest.</p></div>`;
  if (!list.length) return e.svar ? `<div class="card ivp-card"><h3>Kommende regnskaber</h3><p class="muted iv-small">Ingen af de amerikanske aktier på din liste har et regnskab i kalenderen de næste fire måneder.</p></div>` : "";
  return `<div class="card ivp-card"><h3>Kommende regnskaber</h3>
    <ul class="iv-list">${list.slice(0, 8).map((x) => `<li class="iv-row"><button type="button" class="iv-rowb" data-open="${esc(x.sym)}"><span class="iv-name"><b>${esc(x.navn)}</b><small>${esc(P.daDate(x.dato))}</small></span>
      <span class="iv-px"><b class="${x.dage <= 7 ? "ivp-soon" : ""}">${esc(P.inDays(x.dage))}</b></span></button></li>`).join("")}</ul>
    <p class="muted iv-small">Kursen svinger ofte kraftigt omkring regnskabet. Datoer fra Finnhub – de kan blive flyttet. Kun amerikanske aktier.</p></div>`;
}

// ---------------- Tegn + hændelser ----------------
function draw() {
  if (!alive()) return;
  host.innerHTML = `<div class="ivp">${compareHtml()}${allocHtml()}${earningsHtml()}</div>`;
}

function onClick(ev) {
  const b = ev.target.closest("[data-px]"); if (!b) return;
  const [act, arg] = b.dataset.px.split(/:(.*)/s), c = S.cmp, m = S.imp;
  if (act === "cmpopen") { c.open = true; draw(); return void loadCompare(); }
  if (act === "cmp") {
    const i = c.sel.findIndex((s) => keyOf(s) === keyOf(arg));
    if (i >= 0) c.sel.splice(i, 1); else if (c.sel.length >= 4) return void toast("Højst fire ad gangen – fjern én først"); else c.sel.push(arg);
    draw(); if (c.open) loadCompare(); return;
  }
  if (act === "rng") { c.range = arg; draw(); return void loadCompare(); }
  if (act === "impopen") { m.open = true; m.res = null; return void draw(); }
  if (act === "impclose") { Object.assign(m, { open: false, text: "", res: null, fil: "" }); return void draw(); }
  if (act === "impback") { m.res = null; return void draw(); }
}

async function onChange(ev) {
  const f = ev.target.closest('.ivp-imp input[type="file"]'); if (!f?.files?.[0]) return;
  const file = f.files[0];
  if (file.size > 2e6) return void toast("Filen er for stor – eksportér kun beholdningen");
  try { S.imp.text = await readFile(file); S.imp.fil = file.name; S.imp.res = P.parseHoldings(S.imp.text); if (S.imp.res.rows.length) S.imp.text = ""; }
  catch { toast("Kunne ikke læse filen"); }
  draw();
}

function onSubmit(ev) {
  const f = ev.target.closest("form[data-pf]"); if (!f) return;
  ev.preventDefault(); ev.stopPropagation();
  const m = S.imp;
  if (f.dataset.pf === "impread") { m.text = f.elements.tekst.value; m.fil = ""; m.res = P.parseHoldings(m.text); return void draw(); }
  if (f.dataset.pf === "impsave") {
    const rows = m.res.rows.map((r, i) => ({ ...r, sym: String(f.elements[`sym${i}`]?.value || r.sym).trim().slice(0, 20) })).filter((r) => r.sym && !/[<>"']/.test(r.sym));
    if (!rows.length) return void toast("Ingen gyldige symboler");
    Object.assign(m, { open: false, text: "", res: null, fil: "" });
    const r = ctx.addHoldings(rows);
    toast(`${r.nye ? `${r.nye} ${r.nye === 1 ? "papir" : "papirer"} lagt ind` : ""}${r.nye && r.opdateret ? " · " : ""}${r.opdateret ? `${r.opdateret} lagt sammen med det, du havde` : ""}` || "Intet ændret", 5000);
  }
}

/** Kaldes af invest-ui.js efter hver tegning. c = { kurser, watch, holdings, srv, addHoldings(rows) → { nye, opdateret } } */
export function mountPlus(el, c) {
  if (!el) return;
  ctx = c; host = el;
  el.addEventListener("click", onClick); el.addEventListener("change", onChange); el.addEventListener("submit", onSubmit);
  el.addEventListener("input", (ev) => { if (ev.target.name === "tekst") S.imp.text = ev.target.value; });
  draw();
  loadEarnings();
}
