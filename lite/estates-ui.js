// Siden "Mine ejendomme": overblik over alle ejendomme og én side pr. ejendom med udgifter, lån, leje,
// vedligehold og undersøgelser. Alt kan også gøres fra chatten (estate_add / estate_update / estate_overview).
import { $, $$, esc, save, state, toast } from "./core.js";
import { CATS, FREQ_TXT, STATUS, TYPES, addItem, estateSummary, normalizeEstate, perYear, portfolio, num } from "./estates.js";

const kr = (n) => (Math.round(Number(n) || 0)).toLocaleString("da-DK") + " kr";
const kk = (n) => { const v = Math.round(Number(n) || 0); return Math.abs(v) >= 1e6 ? `${(v / 1e6).toFixed(2).replace(".", ",")} mio` : v.toLocaleString("da-DK") + " kr"; };
const pct = (n) => (n == null ? "–" : `${String(n).replace(".", ",")} %`);
const list = () => (state.estates ||= []);
const persist = () => save("estates");
let openId = null, tab = "overblik";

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

function detailHTML(e) {
  const r = estateSummary(e);
  const tabs = [["overblik", "Overblik"], ["udgifter", "Udgifter"], ["laan", "Lån"], ["indtaegter", "Leje"], ["opgaver", "Vedligehold"], ["undersoeg", "Undersøg"]];
  const max = Math.max(1, ...Object.values(r.drift));
  const body = {
    overblik: `<div class="es-tiles">${tile(kk(r.vaerdi), "Værdi" + (e.vaerdi_dato ? ` (${e.vaerdi_dato})` : ""))}${tile(kk(r.gaeld), `Gæld · belåning ${pct(r.ltv)}`)}${tile(kk(r.friv), "Friværdi")}
        ${tile(kr(r.udgiftMd), "Udgifter pr. md")}${r.lejeAar ? tile(kr(r.lejeAar / 12), "Leje pr. md") : ""}${tile(kr(r.cashflowMd), "Cashflow pr. md", r.cashflowMd < 0 ? "neg" : "pos")}
        ${r.afkast_pct != null && r.lejeAar ? tile(pct(r.afkast_pct), "Afkast af friværdi") : ""}${r.stigning ? tile(kk(r.stigning), "Værdistigning siden køb", r.stigning < 0 ? "neg" : "pos") : ""}</div>
      ${r.advarsler.length ? `<div class="es-warn">${r.advarsler.map((a) => `<span>⚠ ${esc(a)}</span>`).join("")}</div>` : ""}
      <div class="card"><h3>Hvad koster den om året?</h3>
        ${Object.entries(r.drift).sort((a, b) => b[1] - a[1]).map(([k, v]) => `<div class="es-bar"><span>${esc(CATS[k].split(" (")[0])}</span><i style="width:${(v / max * 100).toFixed(0)}%"></i><b>${kr(v)}</b></div>`).join("") || `<p class="muted">Ingen driftsudgifter endnu.</p>`}
        ${r.renterAar ? `<div class="es-bar"><span>Renter</span><i style="width:${Math.min(100, r.renterAar / max * 100).toFixed(0)}%"></i><b>${kr(r.renterAar)}</b></div>` : ""}
        <p class="es-total">Drift ${kr(r.driftAar)} + lån ${kr(r.ydelseAar)} (heraf afdrag ${kr(r.afdragAar)}) = <b>${kr(r.driftAar + r.ydelseAar)} om året</b>${r.kr_m2_aar ? ` · ${kr(r.kr_m2_aar)}/m² i drift` : ""}${r.engang ? ` · engangsudgifter i alt ${kr(r.engang)}` : ""}</p></div>
      ${r.frister.length ? `<div class="card es-due"><h3>Næste 60 dage</h3>${r.frister.map((f) => `<div class="es-due-row ${f.forsinket ? "late" : ""}"><span>${esc(f.dato.split("-").reverse().join("/"))}</span><span>${esc(f.tekst)}</span><b>${f.beloeb ? kr(f.beloeb) : ""}</b></div>`).join("")}</div>` : ""}
      <details class="card"><summary>Stamdata</summary><div class="es-form">
        <label>Navn<input data-f="navn" value="${esc(e.navn)}"></label><label>Adresse<input data-f="adresse" value="${esc(e.adresse)}"></label>
        <label>Type<select data-f="type">${opts(TYPES, e.type)}</select></label><label>Status<select data-f="status">${opts(STATUS, e.status)}</select></label>
        <label>Købspris<input data-f="koebspris" inputmode="numeric" value="${e.koebspris || ""}"></label><label>Købt<input data-f="koebsdato" type="date" value="${esc(e.koebsdato)}"></label>
        <label>Værdi nu<input data-f="vaerdi" inputmode="numeric" value="${e.vaerdi || ""}"></label><label>Værdi pr.<input data-f="vaerdi_dato" type="date" value="${esc(e.vaerdi_dato)}"></label>
        <label>Boligareal m²<input data-f="boligareal" inputmode="numeric" value="${e.boligareal || ""}"></label><label>Grund m²<input data-f="grund" inputmode="numeric" value="${e.grund || ""}"></label>
        <label class="wide">Noter<textarea data-f="noter" rows="3">${esc(e.noter)}</textarea></label></div>
        <div class="row" style="gap:6px"><button class="btn sm" id="esSave" type="button">Gem</button><button class="btn ghost sm" id="esRemove" type="button">Slet ejendom</button></div></details>`,
    udgifter: `${rowsHTML(e.udgifter, [["", (x) => `<b>${esc(x.navn)}</b><small>${esc(CATS[x.kategori]?.split(" (")[0] || "")}</small>`], ["", (x) => `${kr(x.beloeb)} <small>${FREQ_TXT[x.frekvens] || ""}</small>`, "n"], ["", (x) => x.frekvens === "engang" ? "" : `<small>${kr(perYear(x.beloeb, x.frekvens))}/år</small>`, "n"]], "udgift")}
      <form class="es-add" data-add="udgift"><select name="kategori">${opts(CATS, "skat")}</select><input name="navn" placeholder="Navn (valgfri)"><input name="beloeb" inputmode="numeric" placeholder="Beløb" required>
        <select name="frekvens">${opts(FREQ_TXT, "aar")}</select><input name="dato" type="date" title="Næste betaling"><button class="btn sm">Tilføj</button></form>`,
    laan: `${rowsHTML(e.laan, [["", (x) => `<b>${esc(x.navn)}</b>`], ["", (x) => `Restgæld ${kr(x.restgaeld)}`, "n"], ["", (x) => `${pct(x.rente_pct)} · ydelse ${kr(x.ydelse)} ${FREQ_TXT[x.frekvens] || ""}`, "n"]], "laan")}
      <form class="es-add" data-add="laan"><input name="navn" placeholder="Fx Totalkredit F5"><input name="restgaeld" inputmode="numeric" placeholder="Restgæld" required><input name="rente_pct" inputmode="decimal" placeholder="Rente %">
        <input name="ydelse" inputmode="numeric" placeholder="Ydelse"><select name="frekvens">${opts({ md: "pr. md", kvartal: "pr. kvartal" }, "md")}</select><button class="btn sm">Tilføj</button></form>`,
    indtaegter: `${rowsHTML(e.indtaegter, [["", (x) => `<b>${esc(x.navn)}</b><small>${esc(x.lejer || "")}${x.til ? ` · til ${esc(x.til)}` : ""}</small>`], ["", (x) => `${kr(x.beloeb)} <small>${FREQ_TXT[x.frekvens] || ""}</small>`, "n"]], "indtaegt")}
      <form class="es-add" data-add="indtaegt"><input name="navn" placeholder="Fx Husleje 1. sal"><input name="lejer" placeholder="Lejer"><input name="beloeb" inputmode="numeric" placeholder="Beløb" required>
        <select name="frekvens">${opts({ md: "pr. md", kvartal: "pr. kvartal", aar: "pr. år" }, "md")}</select><input name="til" type="date" title="Kontrakt udløber"><button class="btn sm">Tilføj</button></form>`,
    opgaver: `${rowsHTML(e.opgaver, [["", (x) => `<label class="es-chk"><input type="checkbox" data-es-done="${x.id}" ${x.status === "faerdig" ? "checked" : ""}> <span>${esc(x.tekst)}</span></label>`], ["", (x) => `${x.forfald ? esc(x.forfald) : ""}${x.pris ? ` · ${kr(x.pris)}` : ""}`, "n"]], "opgave")}
      <form class="es-add" data-add="opgave"><input name="tekst" placeholder="Fx Rens tagrender" required><input name="forfald" type="date"><input name="pris" inputmode="numeric" placeholder="Pris (valgfri)"><button class="btn sm">Tilføj</button></form>`,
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
    const e = openId && list().find((x) => x.id === openId);
    host.innerHTML = `<div class="es-wrap">${e ? detailHTML(e) : overviewHTML()}</div>`;
    wire(e);
  };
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
    $("#esBack", host).onclick = () => { openId = null; draw(); };
    $$("[data-es-tab]", host).forEach((b) => (b.onclick = () => { tab = b.dataset.esTab; draw(); }));
    const sv = $("#esSave", host);
    if (sv) sv.onclick = () => update(e, (x) => { $$("[data-f]", host).forEach((f) => { const k = f.dataset.f; x[k] = ["koebspris", "vaerdi", "boligareal", "grund"].includes(k) ? num(f.value) : f.value; }); if (x.vaerdi && !x.vaerdi_dato) x.vaerdi_dato = new Date().toISOString().slice(0, 10); toast("Gemt"); return x; });
    const rm = $("#esRemove", host);
    if (rm) rm.onclick = () => { if (!confirm(`Slet ${e.navn} og alle dens tal?`)) return; state.estates = list().filter((x) => x.id !== e.id); persist(); openId = null; draw(); };
    $$("form.es-add", host).forEach((f) => (f.onsubmit = (ev) => {
      ev.preventDefault();
      const data = Object.fromEntries(new FormData(f).entries());
      try { update(e, (x) => addItem(x, f.dataset.add, data)); } catch (err) { toast(err.message); }
    }));
    $$("[data-es-del]", host).forEach((b) => (b.onclick = () => {
      const [kind, id] = b.dataset.esDel.split(":");
      const key = { udgift: "udgifter", laan: "laan", indtaegt: "indtaegter", opgave: "opgaver" }[kind];
      update(e, (x) => ({ ...x, [key]: x[key].filter((y) => y.id !== id) }));
    }));
    $$("[data-es-done]", host).forEach((c) => (c.onchange = () => update(e, (x) => ({ ...x, opgaver: x.opgaver.map((o) => (o.id === c.dataset.esDone ? { ...o, status: c.checked ? "faerdig" : "aaben" } : o)) }))));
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
