// Siden "Mine ejendomme": overblik over alle ejendomme og én side pr. ejendom med udgifter, lån, leje,
// vedligehold og undersøgelser. Alt kan også gøres fra chatten (estate_add / estate_update / estate_overview).
import { $, $$, esc, save, state, toast } from "./core.js";
import { openComposer } from "./email-ui.js";
let FIND = null, redraw = null;
const findReady = import("./estates-find.js").then((m) => { FIND = m; redraw?.(); return m; }).catch(() => null);
import { CATS, FREQ_TXT, LOAN_TYPES, STATUS, TYPES, addItem, estateSummary, matchBills, normalizeEstate, perYear, portfolio, num, rateShock, rentStatus, reportCsv, saleCalc, setPayment, setValue, yearReport } from "./estates.js";

const kr = (n) => (Math.round(Number(n) || 0)).toLocaleString("da-DK") + " kr";
const kk = (n) => { const v = Math.round(Number(n) || 0); return Math.abs(v) >= 1e6 ? `${(v / 1e6).toFixed(2).replace(".", ",")} mio` : v.toLocaleString("da-DK") + " kr"; };
const pct = (n) => (n == null ? "–" : `${String(n).replace(".", ",")} %`);
const list = () => (state.estates ||= []);
const persist = () => save("estates");
let cands = { id: null, items: [], msg: "" }, lcands = { id: null, items: [], msg: "" };
let openId = null, tab = "overblik", repYear = new Date().getFullYear(), shock = 2;
let auto = { id: null, running: false, progress: "", res: null };
let pendingAuto = null;
/** Fra chatten: åbn ejendommen og start "Find alt automatisk" (estate_find). */
export function requestAutoFind(id) { pendingAuto = id; openId = id; tab = "overblik"; }

function sparkSVG(vals) {
  if (vals.length < 2) return "";
  const v = vals.map((x) => x.vaerdi), mn = Math.min(...v), mx = Math.max(...v), w = 320, h = 70;
  const pts = v.map((y, i) => `${(i / (v.length - 1) * w).toFixed(1)},${(h - 6 - (y - mn) / Math.max(1, mx - mn) * (h - 12)).toFixed(1)}`).join(" ");
  return `<svg class="es-spark" viewBox="0 0 ${w} ${h}" role="img" aria-label="Værdiudvikling"><polyline fill="none" stroke="currentColor" stroke-width="2.5" points="${pts}"/></svg>
    <div class="es-spark-lab"><span>${esc(vals[0].dato)}: ${kk(vals[0].vaerdi)}</span><span>${esc(vals.at(-1).dato)}: ${kk(vals.at(-1).vaerdi)}</span></div>`;
}

const opts = (o, sel) => Object.entries(o).map(([k, v]) => `<option value="${k}" ${k === sel ? "selected" : ""}>${esc(v)}</option>`).join("");
const tile = (v, l, tone = "") => `<div class="es-tile ${tone}"><b>${v}</b><small>${l}</small></div>`;

function overviewHTML() {
  const P = portfolio(list());
  const rows = P.rows;
  return `<div class="es-head"><h2>Mine ejendomme</h2><button class="btn sm" id="esNew" type="button">＋ Tilføj ejendom</button></div>
    ${rows.length ? `<div class="es-tiles">${tile(kk(P.vaerdi), "Samlet værdi")}${tile(kk(P.gaeld), "Gæld")}${tile(kk(P.friv), "Friværdi")}
      ${tile(kr(P.udgiftMd), "Udgifter pr. md (drift + lån)")}${P.lejeAar ? tile(kr(P.lejeAar / 12), "Leje pr. md") : ""}
      ${tile(kr(P.cashflowMd), "Cashflow pr. md", P.cashflowMd < 0 ? "neg" : "pos")}</div>` : ""}
    ${P.advarsler.length ? `<div class="es-warn">${P.advarsler.slice(0, 6).map((a) => `<button type="button" data-es-open="${a.id}">⚠ <b>${esc(a.ejendom)}:</b> ${esc(a.tekst)}</button>`).join("")}</div>` : ""}
    ${P.frister.length ? `<div class="card es-due"><h3>Næste 60 dage</h3>${P.frister.slice(0, 8).map((f) => `<div class="es-due-row ${f.forsinket ? "late" : ""}"><span>${esc(f.dato.split("-").reverse().join("/"))}</span><span>${esc(f.ejendom)} – ${esc(f.tekst)}</span><b>${f.beloeb ? kr(f.beloeb) : ""}</b></div>`).join("")}</div>` : ""}
    <div class="es-cards">${rows.map((r) => { const e = list().find((x) => x.id === r.id); return `<button type="button" class="es-card" data-es-open="${r.id}">
        <span class="es-type">${esc(TYPES[e.type])}${e.status !== "ejet" ? ` · ${esc(STATUS[e.status])}` : ""}</span>
        <b>${esc(e.navn)}</b>${e.adresse && e.adresse !== e.navn ? `<small>${esc(e.adresse)}</small>` : ""}
        <span class="es-nums"><span>Værdi <b>${kk(r.vaerdi)}</b></span><span>Udgifter <b>${kr(r.udgiftMd)}/md</b></span>${r.lejeAar ? `<span>Cashflow <b class="${r.cashflowMd < 0 ? "neg" : "pos"}">${kr(r.cashflowMd)}/md</b></span>` : ""}</span>
        ${r.advarsler.length ? `<span class="es-flag">${r.advarsler.length} ting at se på</span>` : ""}</button>`; }).join("")}</div>
    ${rows.length ? "" : `<div class="card es-empty"><h3>Hold styr på alle dine ejendomme</h3><p>Værdi, lån, alle driftsudgifter, leje, vedligehold og frister – samlet ét sted, med advarsler når noget mangler.</p>
      <p class="muted">Tryk <b>Tilføj ejendom</b> – eller skriv i chatten fx: <i>"Tilføj min ejendom Vestergade 12, 8800 Viborg, købt 2019 for 1,8 mio, udlejes for 8.500 kr/md"</i>.</p></div>`}
    ${list().some((e) => e.status === "solgt") ? `<details><summary>Solgte ejendomme</summary>${list().filter((e) => e.status === "solgt").map((e) => `<button type="button" class="btn ghost sm" data-es-open="${e.id}">${esc(e.navn)}</button>`).join(" ")}</details>` : ""}`;
}

function rowsHTML(items, cols, kind) {
  if (!items.length) return `<p class="muted" style="font-size:13px">Ingen endnu.</p>`;
  return `<div class="es-rows">${items.map((x) => `<div class="es-row">${cols.map((c) => `<span class="${c[2] || ""}">${c[1](x)}</span>`).join("")}<button type="button" class="es-del" data-es-del="${kind}:${x.id}" aria-label="Slet">✕</button></div>`).join("")}</div>`;
}

const SRC = { bank: "Banken", mail: "Mail", regninger: "Regninger" };
const FIX = { bank: ["forbind", "Forbind banken"], mail: ["mail", "Forbind mail"] };

function autoHTML(e) {
  const mine = auto.id === e.id, R = mine ? auto.res : null;
  const n = R ? R.udgifter.length + R.laan.length + R.leje.betalinger.length + R.leje.nye.length : 0;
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
      ${R.leje.betalinger.length || R.leje.nye.length ? `<h4>Leje</h4>
        ${R.leje.betalinger.length ? `<label class="es-chk-row ok"><input type="checkbox" data-au="b:0" checked> <div><b>Markér ${R.leje.betalinger.length} måned(er) som betalt</b><small>${esc(R.leje.betalinger.map((b) => `${b.lejer || b.navn} ${b.maaned.slice(5)}/${b.maaned.slice(2, 4)}`).join(", "))} – fundet i banken</small></div></label>` : ""}
        ${R.leje.nye.map((x, i) => `<label class="es-chk-row tjek"><input type="checkbox" data-au="n:${i}" checked> <div><b>Ny lejeindtægt: ${kr(x.beloeb)} ${esc(FREQ_TXT[x.frekvens] || "")}</b><small>${esc(x.lejer || "ukendt lejer")} · ${x.antal} indbetalinger siden ${esc(x.fra)}</small></div></label>`).join("")}` : ""}
      ${n ? `<div class="row" style="gap:6px"><button class="btn sm" type="button" id="esAutoAdd">Læg valgte ind</button><button class="btn ghost sm" type="button" id="esAutoClear">Ryd</button></div>` : ""}` : ""}
  </div>`;
}

function findHTML(e) {
  const C = FIND ? FIND.expenseChecklist(e) : null;
  const items = cands.id === e.id ? cands.items : [];
  const icon = { ok: "✓", mangler: "✕", tjek: "?", lav: "↓", hoej: "↑" };
  return `<div class="card es-find"><h3>Find udgifterne automatisk</h3>
      <p class="muted es-small">Jarvis leder selv – du vælger bagefter, hvad der lægges ind. <button type="button" class="linkbtn" data-es-autogo>Søg i bank og mail på én gang</button></p>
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
        <div class="row" style="gap:6px"><button class="btn sm" type="button" id="esCandAdd">Læg valgte ind</button><button class="btn ghost sm" type="button" id="esCandClear">Ryd forslag</button></div>` : ""}
    </div>
    ${C ? `<details class="card es-check" ${C.mangler ? "open" : ""}><summary><b>Udgiftstjek</b> – ${C.mangler ? `${C.mangler} mangler` : "alle faste udgifter er med"}${C.afvigelser ? ` · ${C.afvigelser} afviger` : ""}${C.tjek ? ` · ${C.tjek} at tjekke` : ""}</summary>
      ${C.rows.map((r) => `<div class="es-chk-row ${r.status}"><span class="es-ic">${icon[r.status]}</span><div><b>${esc(r.tekst)}</b><small>${r.aar ? `Registreret ${kr(r.aar)}/år · ` : ""}${r.typisk ? `typisk ${kr(r.typisk[0])}–${kr(r.typisk[1])}/år` : ""}${r.note ? ` · ${esc(r.note)}` : ""}</small><small class="muted">Findes: ${esc(r.hvor)}</small></div></div>`).join("")}
      <p class="muted es-small">Typiske beløb er grove tal for et dansk hus og skal kun fange huller – din egen regning er altid facit.</p></details>` : ""}`;
}

function loanFindHTML(e) {
  const items = lcands.id === e.id ? lcands.items : [];
  return `<div class="card es-find"><h3>Find lånene automatisk</h3>
      <p class="muted es-small">Rente, bidrag, restgæld, ydelse og rentetype – fra terminsopkrævninger, årsopgørelser og lånetilbud. Du vælger, hvad der lægges ind. <button type="button" class="linkbtn" data-es-autogo>Søg i bank og mail på én gang</button></p>
      <div class="es-find-btns">
        <button type="button" class="es-tool" data-lfind="mail"><b>Søg i mail</b><small>Terminsopkrævning, årsopgørelse, realkredit</small></button>
        <label class="es-tool"><b>PDF eller foto</b><small>Låneoversigt, terminsopkrævning – også scannede</small><input type="file" accept=".pdf,application/pdf,image/*,.txt,.docx" data-lfind-file multiple hidden></label>
        <button type="button" class="es-tool" data-lfind="bank"><b>Hent fra banken</b><small>Ydelser til realkredit/bank fra din forbundne bank</small></button>
        <label class="es-tool"><b>Bankudtog (CSV/Excel)</b><small>Finder ydelserne til realkredit/bank</small><input type="file" accept=".csv,text/csv,.xlsx" data-lfind-file hidden></label>
        <button type="button" class="es-tool" data-lfind="eboks"><b>e-Boks</b><small>Via Jarvis på din Mac</small></button>
        <button type="button" class="es-tool" data-lfind="tekst"><b>Skriv eller indsæt</b><small>"Totalkredit F5, 1,18 mio, 3,5 % + 0,75 % bidrag"</small></button>
        <button type="button" class="es-tool" data-lfind="renter"><b>Tjek dagens renter</b><small>Sammenlign med markedet – kan omlægning betale sig?</small></button></div>
      ${lcands.id === e.id && lcands.msg ? `<p class="es-small">${esc(lcands.msg)}</p>` : ""}
      ${items.length ? `<div class="es-cands">${items.map((c, i) => `<div class="es-lcand"><input type="checkbox" data-lcand="${i}" checked aria-label="Vælg">
          <label class="es-dl">Navn<input data-lf="${i}:navn" value="${esc(c.navn)}"></label><label class="es-dl">Restgæld<input data-lf="${i}:restgaeld" inputmode="numeric" value="${c.restgaeld || ""}" placeholder="udfyld"></label>
          <label class="es-dl">Rente %<input data-lf="${i}:rente_pct" inputmode="decimal" value="${c.rente_pct || ""}"></label><label class="es-dl">Bidrag %<input data-lf="${i}:bidrag_pct" inputmode="decimal" value="${c.bidrag_pct || ""}"></label>
          <label class="es-dl">Ydelse<input data-lf="${i}:ydelse" inputmode="numeric" value="${c.ydelse || ""}"></label><label class="es-dl">Hvor ofte<select data-lf="${i}:frekvens">${opts({ md: "pr. md", kvartal: "pr. kvartal" }, c.frekvens)}</select></label>
          <label class="es-dl">Type<select data-lf="${i}:rentetype">${opts(LOAN_TYPES, c.rentetype || "andet")}</select></label>
          <small>${esc(c.kilde || "")}${c.antal ? ` · ${c.antal} betalinger` : ""}${c.rentetilpasning ? ` · rentetilpasning ${esc(c.rentetilpasning)}` : ""}${c.afdragsfri ? " · afdragsfrit" : ""}</small></div>`).join("")}</div>
        <div class="row" style="gap:6px"><button class="btn sm" type="button" id="esLAdd">Læg valgte ind</button><button class="btn ghost sm" type="button" id="esLClear">Ryd forslag</button></div>` : ""}</div>`;
}

function detailHTML(e) {
  const r = estateSummary(e);
  const tabs = [["overblik", "Overblik"], ["udgifter", "Udgifter"], ["laan", "Lån"], ["indtaegter", "Leje"], ["opgaver", "Vedligehold"], ["regnskab", "Regnskab"], ["undersoeg", "Undersøg"]];
  const sale = saleCalc(e), rs = rateShock(e, shock), rep = yearReport(e, repYear);
  const bills = matchBills(e, state.bills || []).slice(0, 6);
  const max = Math.max(1, ...Object.values(r.drift));
  const body = {
    overblik: `${autoHTML(e)}<div class="es-tiles">${tile(kk(r.vaerdi), "Værdi" + (e.vaerdi_dato ? ` (${e.vaerdi_dato})` : ""))}${tile(kk(r.gaeld), `Gæld · belåning ${pct(r.ltv)}`)}${tile(kk(r.friv), "Friværdi")}
        ${tile(kr(r.udgiftMd), "Udgifter pr. md")}${r.lejeAar ? tile(kr(r.lejeAar / 12), "Leje pr. md") : ""}${tile(kr(r.cashflowMd), "Cashflow pr. md", r.cashflowMd < 0 ? "neg" : "pos")}
        ${r.afkast_pct != null && r.lejeAar ? tile(pct(r.afkast_pct), "Afkast af friværdi") : ""}${r.stigning ? tile(kk(r.stigning), "Værdistigning siden køb", r.stigning < 0 ? "neg" : "pos") : ""}</div>
      ${r.advarsler.length ? `<div class="es-warn">${r.advarsler.map((a) => `<span>⚠ ${esc(a)}</span>`).join("")}</div>` : ""}
      <div class="card"><h3>Hvad koster den om året?</h3>
        ${Object.entries(r.drift).sort((a, b) => b[1] - a[1]).map(([k, v]) => `<div class="es-bar"><span>${esc(CATS[k].split(" (")[0])}</span><i style="width:${(v / max * 100).toFixed(0)}%"></i><b>${kr(v)}</b></div>`).join("") || `<p class="muted">Ingen driftsudgifter endnu.</p>`}
        ${r.renterAar ? `<div class="es-bar"><span>Renter</span><i style="width:${Math.min(100, r.renterAar / max * 100).toFixed(0)}%"></i><b>${kr(r.renterAar)}</b></div>` : ""}
        <p class="es-total">Drift ${kr(r.driftAar)} + lån ${kr(r.ydelseAar)} (heraf afdrag ${kr(r.afdragAar)}) = <b>${kr(r.driftAar + r.ydelseAar)} om året</b>${r.kr_m2_aar ? ` · ${kr(r.kr_m2_aar)}/m² i drift` : ""}${r.engang ? ` · engangsudgifter i alt ${kr(r.engang)}` : ""}</p></div>
      <div class="es-two"><div class="card"><h3>Værdi</h3>${sparkSVG(e.vaerdier)}
          <div class="es-add"><input id="esVal" inputmode="numeric" placeholder="Ny værdi, fx 2.450.000" value=""><button class="btn sm" id="esValSave" type="button">Gem værdi</button>
          ${e.adresse && e.boligareal ? `<button class="btn sub sm" id="esValMarket" type="button">Hent markedsværdi</button>` : ""}</div>
          <p class="muted es-small">${e.adresse && e.boligareal ? "Markedsværdi = kommunens m²-pris for solgte boliger × boligareal (et groft overslag)." : "Udfyld adresse og boligareal under Stamdata for at hente en markedsværdi."}</p></div>
        <div class="card"><h3>Hvis du sælger nu</h3>
          <div class="es-kv"><span>Salgspris</span><b>${kr(sale.pris)}</b><span>Mægler og salg</span><b>−${kr(sale.maegler + sale.oevrige)}</b><span>Indfrielse af lån</span><b>−${kr(sale.gaeld)}</b><span>Til dig</span><b class="${sale.provenu < 0 ? "neg" : "pos"}">${kr(sale.provenu)}</b>
          ${e.koebspris ? `<span>Avance</span><b>${kr(sale.avance)}</b>` : ""}</div><p class="muted es-small">${esc(sale.skat)}. ${esc(sale.note)}</p></div></div>
      ${e.laan.length ? `<div class="card"><h3>Hvis renten stiger</h3><div class="es-add"><label class="es-small">Rente +<input id="esShock" type="number" step="0.5" min="-5" max="10" value="${shock}" style="width:70px"> %-point</label></div>
        <p style="font-size:13.5px">Koster <b>${kr(rs.ekstra_md)}</b> mere pr. md (${kr(rs.ekstra_aar)} om året) → cashflow <b class="${rs.cashflowMd < 0 ? "neg" : "pos"}">${kr(rs.cashflowMd)}/md</b>. Regnet på lån med variabel/tilpasset rente; fastforrentede lån påvirkes først ved omlægning.</p></div>` : ""}
      ${r.frister.length ? `<div class="card es-due"><h3>Næste 60 dage</h3>${r.frister.map((f) => `<div class="es-due-row ${f.forsinket ? "late" : ""}"><span>${esc(f.dato.split("-").reverse().join("/"))}</span><span>${esc(f.tekst)}</span><b>${f.beloeb ? kr(f.beloeb) : ""}</b></div>`).join("")}</div>` : ""}
      <details class="card"><summary>Stamdata</summary><div class="es-form">
        <label>Navn<input data-f="navn" value="${esc(e.navn)}"></label><label>Adresse<input data-f="adresse" value="${esc(e.adresse)}"></label>
        <label>Type<select data-f="type">${opts(TYPES, e.type)}</select></label><label>Status<select data-f="status">${opts(STATUS, e.status)}</select></label>
        <label>Købspris<input data-f="koebspris" inputmode="numeric" value="${e.koebspris || ""}"></label><label>Købt<input data-f="koebsdato" type="date" value="${esc(e.koebsdato)}"></label>
        <label>Værdi nu<input data-f="vaerdi" inputmode="numeric" value="${e.vaerdi || ""}"></label><label>Værdi pr.<input data-f="vaerdi_dato" type="date" value="${esc(e.vaerdi_dato)}"></label>
        <label>Boligareal m²<input data-f="boligareal" inputmode="numeric" value="${e.boligareal || ""}"></label><label>Grund m²<input data-f="grund" inputmode="numeric" value="${e.grund || ""}"></label>
        <label class="wide">Noter<textarea data-f="noter" rows="3">${esc(e.noter)}</textarea></label></div>
        <div class="row" style="gap:6px"><button class="btn sm" id="esSave" type="button">Gem</button><button class="btn ghost sm" id="esRemove" type="button">Slet ejendom</button></div></details>`,
    udgifter: `${findHTML(e)}${rowsHTML(e.udgifter, [["", (x) => `<b>${esc(x.navn)}</b><small>${esc(CATS[x.kategori]?.split(" (")[0] || "")}</small>`], ["", (x) => `${kr(x.beloeb)} <small>${FREQ_TXT[x.frekvens] || ""}</small>`, "n"], ["", (x) => x.frekvens === "engang" ? "" : `<small>${kr(perYear(x.beloeb, x.frekvens))}/år</small>`, "n"]], "udgift")}
      <form class="es-add" data-add="udgift"><select name="kategori">${opts(CATS, "skat")}</select><input name="navn" placeholder="Navn (valgfri)"><input name="beloeb" inputmode="numeric" placeholder="Beløb" required>
        <select name="frekvens">${opts(FREQ_TXT, "aar")}</select><label class="es-dl">Næste betaling<input name="dato" type="date"></label><button class="btn sm">Tilføj</button></form>
      ${bills.length ? `<div class="card"><h3>Regninger der kan høre til</h3>${bills.map((b) => `<div class="es-bill"><span><b>${esc(b.kreditor)}</b><small>${kr(b.beloeb)}${b.forfald ? ` · forfald ${esc(b.forfald)}` : ""}</small></span>
        <select data-bill-freq="${b.id}">${opts(FREQ_TXT, b.kategori === "forsikring" ? "kvartal" : b.kategori === "skat" ? "halvaar" : "aar")}</select><button class="btn sub sm" type="button" data-bill-add="${b.id}">Læg ind</button></div>`).join("")}</div>` : ""}
      <details class="card"><summary>Læs udgifter fra en tekst</summary><p class="muted es-small">Indsæt teksten fra en forsikringspolice, ejendomsskattebillet, forbrugsregning eller budget – Jarvis lægger posterne ind.</p>
        <textarea id="esTxt" rows="4" placeholder="Indsæt tekst"></textarea><button class="btn sub sm" type="button" id="esTxtGo">Læg ind via Jarvis</button></details>`,
    laan: `${loanFindHTML(e)}${rowsHTML(e.laan, [["", (x) => `<b>${esc(x.navn)}</b><small>${esc([LOAN_TYPES[x.rentetype], x.afdragsfri && "afdragsfrit", x.rentetilpasning && `rentetilpasning ${x.rentetilpasning}`].filter((v) => v && v !== "Andet").join(" · "))}</small>`], ["", (x) => `Restgæld ${x.restgaeld ? kr(x.restgaeld) : "?"}`, "n"], ["", (x) => `${pct(x.rente_pct)}${x.bidrag_pct ? ` + bidrag ${pct(x.bidrag_pct)}` : ""} · ydelse ${kr(x.ydelse)} ${FREQ_TXT[x.frekvens] || ""}`, "n"]], "laan")}
      <form class="es-add" data-add="laan"><input name="navn" placeholder="Fx Totalkredit F5"><input name="restgaeld" inputmode="numeric" placeholder="Restgæld"><input name="rente_pct" inputmode="decimal" placeholder="Rente %">
        <input name="bidrag_pct" inputmode="decimal" placeholder="Bidrag %"><input name="ydelse" inputmode="numeric" placeholder="Ydelse"><select name="frekvens">${opts({ md: "pr. md", kvartal: "pr. kvartal" }, "md")}</select>
        <select name="rentetype">${opts(LOAN_TYPES, "fast")}</select><label class="es-dl">Rentetilpasning<input name="rentetilpasning" type="date"></label><button class="btn sm">Tilføj</button></form>`,
    indtaegter: `${e.indtaegter.map((x) => { const st = rentStatus(x); return `<div class="card es-rent"><div class="es-rent-h"><div><b>${esc(x.navn)}</b>${x.lejer ? ` · ${esc(x.lejer)}` : ""}
          <small>${kr(x.beloeb)} ${FREQ_TXT[x.frekvens] || ""}${x.fra ? ` · fra ${esc(x.fra)}` : ""}${x.til ? ` · til ${esc(x.til)}` : ""}${x.depositum ? ` · depositum ${kr(x.depositum)}` : ""}${x.telefon ? ` · ${esc(x.telefon)}` : ""}${x.email ? ` · <button type="button" class="linkbtn" data-mail-to="${esc(x.email)}" data-mail-name="${esc(x.lejer || "")}" title="Skriv mail til lejeren">${esc(x.email)}</button>` : ""}</small></div>
          <button type="button" class="es-del" data-es-del="indtaegt:${x.id}" aria-label="Slet">✕</button></div>
        ${st.maaneder.length ? `<div class="es-pay">${st.maaneder.slice(-8).map((m) => `<button type="button" class="es-chip ${m.status}" data-pay="${x.id}:${m.maaned}" title="${m.status}">${m.maaned.slice(5)}/${m.maaned.slice(2, 4)}<small>${m.status === "betalt" ? "betalt" : m.status === "mangler" ? "mangler" : "–"}</small></button>`).join("")}</div>
          ${st.restance ? `<p class="neg es-small">Restance ${kr(st.restance)} (${st.ubetalt.length} md)</p>` : `<p class="pos es-small">Ingen restance</p>`}` : `<p class="muted es-small">Udfyld "fra"-dato for at følge betalingerne måned for måned.</p>`}</div>`; }).join("") || `<p class="muted" style="font-size:13px">Ingen lejere endnu.</p>`}
      <form class="es-add" data-add="indtaegt"><input name="navn" placeholder="Fx Husleje 1. sal"><input name="lejer" placeholder="Lejer"><input name="beloeb" inputmode="numeric" placeholder="Leje" required>
        <select name="frekvens">${opts({ md: "pr. md", kvartal: "pr. kvartal", aar: "pr. år" }, "md")}</select><label class="es-dl">Fra<input name="fra" type="date"></label><label class="es-dl">Udløber<input name="til" type="date"></label>
        <input name="depositum" inputmode="numeric" placeholder="Depositum"><input name="telefon" placeholder="Telefon"><input name="email" type="email" data-ek="contact" autocomplete="off" placeholder="E-mail"><button class="btn sm">Tilføj lejer</button></form>`,
    regnskab: `<div class="es-add"><label class="es-small">År <select id="esYear">${[0, 1, 2, 3].map((k) => new Date().getFullYear() - k).map((y) => `<option ${y === repYear ? "selected" : ""}>${y}</option>`).join("")}</select></label>
        <button class="btn sub sm" type="button" id="esCsv">Hent som CSV (Excel)</button><button class="btn ghost sm" type="button" id="esRepAsk">Få Jarvis til at gennemgå det</button></div>
      <div class="card"><h3>Indtægter ${rep.aar}</h3>${rep.leje.map((l) => `<div class="es-kv"><span>${esc(l.navn)}${l.lejer ? ` (${esc(l.lejer)})` : ""}</span><b>${kr(l.beloeb)}${l.betalt != null ? ` <small class="muted">(betalt ${kr(l.betalt)})</small>` : ""}</b></div>`).join("") || `<p class="muted">Ingen.</p>`}
        <p class="es-total">I alt <b>${kr(rep.indtaegter)}</b></p></div>
      <div class="card"><h3>Udgifter ${rep.aar}</h3>${Object.entries(rep.udgifter).map(([k, v]) => `<div class="es-kv"><span>${esc(CATS[k]?.split(" (")[0] || k)}</span><b>${kr(v)}</b></div>`).join("")}
        <div class="es-kv"><span>Renter (anslået)</span><b>${kr(rep.renter)}</b></div><p class="es-total">I alt <b>${kr(rep.udgifter_i_alt + rep.renter)}</b> · Resultat <b class="${rep.resultat < 0 ? "neg" : "pos"}">${kr(rep.resultat)}</b></p>
        <p class="muted es-small">${esc(rep.note)}</p></div>`,
    opgaver: `${rowsHTML(e.opgaver, [["", (x) => `<label class="es-chk"><input type="checkbox" data-es-done="${x.id}" ${x.status === "faerdig" ? "checked" : ""}> <span>${esc(x.tekst)}</span></label>`], ["", (x) => `${x.forfald ? esc(x.forfald) : ""}${x.pris ? ` · ${kr(x.pris)}` : ""}`, "n"]], "opgave")}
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
    <div class="es-title"><span class="es-type">${esc(TYPES[e.type])} · ${esc(STATUS[e.status])}</span><h2>${esc(e.navn)}</h2>${e.adresse && e.adresse !== e.navn ? `<p class="muted">${esc(e.adresse)}</p>` : ""}</div>
    <div class="seg es-tabs" role="tablist">${tabs.map(([k, l]) => `<button type="button" role="tab" data-es-tab="${k}" aria-selected="${k === tab}">${l}</button>`).join("")}</div>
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
  state.estates = list().map(normalizeEstate);
  const draw = () => {
    if (!host.isConnected && redraw === draw) { redraw = null; return; }
    const e = openId && list().find((x) => x.id === openId);
    host.innerHTML = `<div class="es-wrap">${e ? detailHTML(e) : overviewHTML()}</div>`;
    wire(e);
  };
  redraw = draw;
  const others = () => list().filter((x) => x.id !== openId && x.status !== "solgt");
  async function runAuto(e) {
    auto = { id: e.id, running: true, progress: "", res: null }; tab = "overblik"; draw();
    try {
      const F = FIND || await findReady; if (!F) throw new Error("Kunne ikke indlæse søgningen – prøv igen");
      const { api } = await import("./account.js"); const { generate } = await import("./core.js");
      const res = await F.autoFind(e, { api, generate, bills: state.bills || [], others: others(), onProgress: (t) => { if (auto.id === e.id) { auto.progress = t; const p = host.querySelector(".es-prog"); if (p) p.textContent = t; } } });
      auto = { id: e.id, running: false, progress: "", res };
    } catch (err) { auto = { id: null, running: false, progress: "", res: null }; toast(err.message || "Søgningen fejlede", 6000); }
    if (openId === e.id) draw();
  }
  const update = (e, fn) => { const i = list().findIndex((x) => x.id === e.id); const ne = normalizeEstate(fn(normalizeEstate(e))); ne.updated = Date.now(); state.estates[i] = ne; persist(); draw(); };
  function wire(e) {
    $$("[data-es-open]", host).forEach((b) => (b.onclick = () => { openId = b.dataset.esOpen; tab = "overblik"; draw(); }));
    const nb = $("#esNew", host);
    if (nb) nb.onclick = () => {
      const navn = prompt("Navn eller adresse på ejendommen"); if (!navn) return;
      const ne = normalizeEstate({ navn, adresse: /\d{4}/.test(navn) ? navn : "" });
      state.estates = [...list(), ne]; persist(); openId = ne.id; tab = "overblik"; draw();
    };
    if (!e) return;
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
      if (!u.length && !l.length && !nye.length && !bet.length) return toast("Vælg mindst én");
      const errs = [];
      const step = (acc, fn) => { try { return fn(acc); } catch (err) { errs.push(err.message); return acc; } };
      auto = { id: null, running: false, progress: "", res: null };
      update(e, (x) => {
        x = u.reduce((acc, c) => step(acc, (a) => addItem(a, "udgift", { navn: c.navn, kategori: c.kategori, beloeb: c.beloeb, frekvens: c.frekvens })), x);
        x = l.reduce((acc, c) => step(acc, (a) => addItem(a, "laan", c)), x);
        x = nye.reduce((acc, c) => step(acc, (a) => addItem(a, "indtaegt", { navn: c.navn, lejer: c.lejer, beloeb: c.beloeb, frekvens: c.frekvens, fra: c.fra })), x);
        return bet.reduce((acc, b) => step(acc, (a) => setPayment(a, b.id, b.maaned, "betalt")), x);
      });
      toast([u.length && `${u.length} udgift(er)`, l.length && `${l.length} lån`, nye.length && `${nye.length} lejeindtægt(er)`, bet.length && `${bet.length} lejebetaling(er)`].filter(Boolean).join(", ") + " lagt ind" + (errs.length ? ` – ${errs.length} sprunget over: ${errs[0]}` : "") + (l.some((c) => !c.restgaeld) ? ". Udfyld restgælden, hvor den mangler" : ""), 6000);
    };
    const ac = $("#esAutoClear", host); if (ac) ac.onclick = () => { auto = { id: null, running: false, progress: "", res: null }; draw(); };
    $("#esBack", host).onclick = () => { openId = null; draw(); };
    $$("[data-es-tab]", host).forEach((b) => (b.onclick = () => { tab = b.dataset.esTab; draw(); }));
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
