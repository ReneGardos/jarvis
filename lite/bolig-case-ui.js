// Købscase som arbejdsbord: alle cases side om side, skydere der regner med det samme, og hvor pengene bliver af.
import { esc, save, state, toast } from "./core.js";
import { ic } from "./icons.js";
import { num } from "./estates.js";
import { CASE_STATUS, kortNavn, laaneluft, regnCase, sammeEjd } from "./ejd.js";
import { aabnCase, ca, gaa, lavBankmappe, gemSag, husk, kk, koebt, kr, pct, saetAktiv, saetCaseStatus, spoerg } from "./ejd-ui.js";
import { sagFraCase } from "./ejd.js";
import { grebHTML, lejUdHTML, lejUdSvar, planHTML, risikoHTML } from "./ejd-plan-ui.js";
import { sammenlign } from "./ejd-plan.js";
import { hentData, udfyld } from "./ejd-hent.js";
import { api, isConnected } from "./account.js";
import { husSVG } from "./ejd-hus.js";

/** Cases side om side. Det bedste tal i hver række er fremhævet. */
function sammenlignHTML(L) {
  const S = sammenlign(L.slice(0, 6)); if (!S) return ""; const v = (x, e) => (x == null ? "–" : e === "%" ? pct(x) : `${x < 0 ? "−" : ""}${ca(Math.abs(x))}`);
  return `<details class="card bc-sam" ${samAabn ? "open" : ""}><summary>Sammenlign casene<small>${S.cases.length} side om side</small></summary><div class="bc-felt"><table><thead><tr><th></th>${S.cases.map((x) => `<th scope="col">${esc(kortNavn(x.adresse))}</th>`).join("")}</tr></thead><tbody>${S.raekker.map((r) => `<tr><th scope="row">${r.navn}</th>${r.vaerdier.map((x, i) => `<td class="${i === r.bedst ? "bedst" : ""}">${v(x, r.enhed)}</td>`).join("")}</tr>`).join("")}</tbody></table></div></details>`;
}
let samAabn = false, regnAabn = false, foer = null;      // tallene, før Jarvis' plan eller et greb blev lagt ind (så det kan fortrydes)
const hus = (c) => husSVG({ m2: num(c.boligareal), tilbyg: num(c.tilbyg_m2) });

const TONE = (d) => (d.margin >= 15 ? "ok" : d.margin >= 5 ? "varsel" : "fare");
/** Skydere: [felt, navn, min, maks, trin, enhed]. Grænserne følger casens egne tal. Ren funktion. */
export function skydere(c = {}) {
  const p = num(c.koebspris) || 2000000, m = num(c.m2pris) || 20000, r = (v, t) => Math.round(v / t) * t;
  return [["koebspris", "Købspris", r(p * 0.6, 25000), r(p * 1.25, 25000), 25000, "kr"], ["m2pris", "Salgspris pr. m²", r(m * 0.7, 250), r(m * 1.4, 250), 250, "kr"], ["renovering", "Renovering", 0, Math.max(500000, r(num(c.renovering) * 2, 10000)), 10000, "kr"], ["tilbyg_m2", "Tilbygning", 0, Math.max(60, num(c.byggeret_rest_m2) ? Math.min(150, Math.round(num(c.byggeret_rest_m2))) : 60), 1, "m²"], ["maaneder", "Måneder til salg", 3, 36, 1, "md"], ["rente_pct", "Rente", 0, 10, 0.1, "%"]];
}
const STD = { renovering: 0, tilbyg_m2: 0, maaneder: 12, rente_pct: 4.5 };
const vis = (v, e) => (e === "kr" ? kr(v) : `${String(Math.round(v * 10) / 10).replace(".", ",")} ${e}`);
/** Halvrund måler: margin fra −20 til +40 %. */
export function maaler(margin) {
  const t = Math.max(0, Math.min(1, (margin + 20) / 60)), pkt = (x, r = 80) => { const a = Math.PI * (1 - x); return `${(100 + r * Math.cos(a)).toFixed(1)},${(96 - r * Math.sin(a)).toFixed(1)}`; }, bue = (a, b, k) => `<path class="${k}" d="M${pkt(a)}A80,80 0 0 1 ${pkt(b)}"/>`;
  return `<svg class="bc-maaler" viewBox="0 0 200 108" role="img" aria-label="Margin ${pct(margin)}. God fra 15 %">${bue(0.004, 0.41, "fare")}${bue(0.422, 0.578, "varsel")}${bue(0.59, 0.996, "ok")}<line x1="100" y1="96" x2="${pkt(t, 62).split(",")[0]}" y2="${pkt(t, 62).split(",")[1]}"/><circle cx="100" cy="96" r="6"/></svg>`;
}
/** Hvor bliver pengene af? Udgifter mod salgspris på samme skala. */
export function pengene(d) {
  const p = d.input.koebspris, led = [["Køb", p, "a"], ["Handel", d.koebOmk, "b"], ["Byggeri", d.byggeri, "c"], ["Renter og drift", d.kapital + d.drift, "d"], ["Salg", d.salgOmk, "e"]].filter((x) => x[1] > 0), max = Math.max(d.total, d.salgspris, 1), w = (v) => `${((v / max) * 1000).toFixed(1)}`;
  let x = 0; const dele = led.map(([, v, k]) => { const r = `<rect class="${k}" x="${x.toFixed(1)}" y="0" width="${w(v)}" height="26"/>`; x += (v / max) * 1000; return r; }).join("");
  return `<svg class="bc-flow" viewBox="0 0 1000 62" preserveAspectRatio="none" aria-hidden="true">${dele}<rect class="salg" x="0" y="34" width="${w(d.salgspris)}" height="26"/></svg>
    <ul class="bc-led">${led.map(([n, v, k]) => `<li><i class="${k}"></i>${n}<b>${kr(v)}</b></li>`).join("")}<li class="sum">Koster i alt<b>${kr(d.total)}</b></li><li class="sum"><i class="salg"></i>Sælges for<b>${kr(d.salgspris)}</b></li></ul>`;
}
const tus = (v) => `${v < 0 ? "−" : ""}${Math.abs(Math.round(v / 1000)).toLocaleString("da-DK")}`;
const sum = (d) => `<div class="bc-felt"><table class="bc-heat"><caption>Hvis tallene skrider <small>gevinst i 1.000 kr</small></caption><thead><tr><th scope="col">Byggeri</th>${[-10, 0, 10].map((m) => `<th scope="col">Salg ${m > 0 ? "+" : m < 0 ? "−" : ""}${Math.abs(m)} %</th>`).join("")}</tr></thead><tbody>${[15, 0, -15].map((b) => `<tr><th scope="row">${b > 0 ? "+" : b < 0 ? "−" : ""}${Math.abs(b)} %</th>${[-10, 0, 10].map((m) => { const v = m || b ? d.scenarier.find((x) => x.m2 === m && x.bygge === b).fortjeneste : d.fortjeneste, q = (v / d.total) * 100; return `<td class="${q >= 15 ? "ok" : q >= 5 ? "varsel" : q >= 0 ? "svag" : "fare"}">${tus(v)}</td>`; }).join("")}</tr>`).join("")}</tbody></table></div>`;

/** Den korte linje, der følger med, mens man skruer på tallene. */
const kortLinje = (c) => { const { deal: d, bud } = regnCase(c); return d ? `<b class="t-${TONE(d)}">${d.fortjeneste < 0 ? "−" : "+"}${ca(Math.abs(d.fortjeneste))}</b><span>${pct(d.margin)} margin</span><span>byd højst ${bud ? ca(bud) : "–"}</span>` : ""; };
function dommen(c) {
  const { deal: d, bud, mangler } = regnCase(c); if (!d) return `<div class="card bc-hero"><h3>${esc(kortNavn(c.adresse) || "Ny case")}</h3><p>Jarvis mangler <b>${esc(mangler.join(", "))}</b>, før casen kan regnes. Træk i skyderne, eller indsæt annoncen nedenfor.</p>${c.adresse ? `<button type="button" class="btn" data-bc-hent>${ic("download", 17)} Hent tallene fra BBR og matriklen</button>` : ""}</div>`;
  const T = TONE(d), pris = d.input.koebspris, afslag = bud ? pris - bud : null;
  return `<div class="card bc-hero t-${T}"><div class="bc-top">${maaler(d.margin)}<div><small>${esc(d.dom)}</small><b class="bc-stor">${d.fortjeneste < 0 ? "−" : "+"}${kk(Math.abs(d.fortjeneste))}</b><span>${pct(d.margin)} margin${d.afkast_egenkapital != null ? ` · ${pct(d.afkast_egenkapital)} af dine egne penge` : ""}</span></div></div>
      <div class="bc-bud"><div><small>Byd højst (15 % margin)</small><b>${bud ? kr(bud) : "Ingen pris giver det"}</b></div><p>${bud == null ? "" : !bud ? "Selv gratis når casen ikke 15 %. Regn på mindre byggeri." : afslag > 0 ? `${kr(afslag)} under den købspris, du regner med (${pct(Math.round((afslag / pris) * 1000) / 10)} afslag).` : `Der er ${kr(-afslag)} luft op til dit loft.`}</p></div></div>`;
}
function detaljer(c) {
  const { deal: d } = regnCase(c); if (!d) return ""; const luft = laaneluft(state.estates || []);
  return `<div class="pl-par">${grebHTML(c)}${risikoHTML(c)}</div><details class="card bc-regn" ${regnAabn ? "open" : ""}><summary>Hele regnestykket<small>${kr(d.total)} ud, ${kr(d.salgspris)} ind</small></summary>${pengene(d)}<div class="bc-skel"></div>${sum(d)}${d.tilbygning ? `<p class="bc-note">${d.tilbygning.giver_mening ? `Tilbygningen på ${d.tilbygning.m2} m² løfter casen: den koster ${kk(d.tilbygning.pris)} og er værd ca. ${kk(d.tilbygning.vaerdi)}.` : `Tilbygningen på ${d.tilbygning.m2} m² koster ${kk(d.tilbygning.pris)}, men er kun værd ca. ${kk(d.tilbygning.vaerdi)}. Prøv at trække den ned.`}</p>` : ""}
      <p class="bc-note">Du skal selv lægge ca. <b>${kr(d.egenkapital)}</b>.${luft.ialt ? ` Du kan højst belåne dine ejendomme med ca. ${kk(luft.ialt)} mere (${esc(luft.rows.slice(0, 2).map((x) => x.navn).join(" og "))}). Banken afgør det.` : ""}</p><p class="muted es-small">${esc(d.skat)}</p></details>`;
}

/** Tegn arbejdsbordet i `host`. omtegn() kaldes, når en anden case åbnes. */
export function renderCase(host, { omtegn } = {}) {
  if (!host) return; const b = (state.settings.bolig ||= {}), c = (b.case ||= {}); husk();
  const L = (state.boligcases || []).map((x) => ({ x, r: regnCase(x.case) })), nu = L.find(({ x }) => sammeEjd(x.adresse, c.adresse || b.adresse))?.x, start = JSON.stringify([c, b.kilder || {}, b.last || ""]);
  if (!c.adresse && !c.koebspris && !L.length) { host.innerHTML = ""; return; }
  const kort = L.filter(({ x }) => x.status !== "droppet").sort((p, q) => (q.r.deal?.margin ?? -99) - (p.r.deal?.margin ?? -99)), droppet = L.length - kort.length;
  host.innerHTML = `<div class="bc">${L.length > 1 ? `<section class="bc-liste"><div class="bc-lh"><h3>Dine cases</h3><small class="muted">Bedste margin først${droppet ? ` · ${droppet} droppet` : ""}</small></div><div class="bc-kort">${kort.map(({ x, r }) => `<button type="button" class="bc-k${x === nu ? " on" : ""} t-${r.deal ? TONE(r.deal) : "info"}" data-bc-aabn="${esc(x.id)}"><b>${esc(kortNavn(x.adresse))}</b><span>${r.deal ? pct(r.deal.margin) : "–"}</span><small>${r.deal ? `${r.deal.fortjeneste < 0 ? "−" : "+"}${ca(Math.abs(r.deal.fortjeneste))}` : `mangler ${esc(r.mangler[0])}`}</small><em>${CASE_STATUS[x.status] || ""}</em></button>`).join("")}</div></section>${sammenlignHTML(kort.map((q) => q.x))}` : ""}
    ${c.adresse || c.koebspris ? `<div class="bc-hoved"><span class="bc-hus" data-bc-hus>${hus(c)}</span><div><h2>${esc(kortNavn(c.adresse) || "Uden adresse")}</h2><p class="muted">${[esc(c.adresse || ""), c.boligareal && `${Math.round(num(c.boligareal))} m² bolig`, c.grund && `${Math.round(num(c.grund))} m² grund`, c.opfoert && `opført ${esc(c.opfoert)}`, c.energimaerke && `energimærke ${esc(c.energimaerke)}`].filter(Boolean).join(" · ")}</p></div>
      ${nu ? `<label class="bc-status">Status<select data-bc-status>${Object.entries(CASE_STATUS).map(([k, t]) => `<option value="${k}" ${nu.status === k ? "selected" : ""}>${t}</option>`).join("")}</select></label>` : ""}</div>
    <div class="bc-bord"><div class="bc-dom"><div data-bc-dom aria-live="polite">${dommen(c)}</div><div data-bc-jarvis>${planHTML(c)}</div></div><div class="card bc-skyd"><div class="bc-foelg"><h3>Skru på tallene</h3><p data-bc-kort>${kortLinje(c)}</p></div>${skydere(c).map(([k, navn, min, max, trin, e]) => { const v = num(c[k] ?? STD[k]) || (k === "koebspris" || k === "m2pris" ? 0 : num(STD[k])); return `<label><span>${navn}<output data-bc-ud="${k}">${v || min === 0 ? vis(v, e) : "skriv et tal"}</output></span><input type="range" data-bc="${k}" data-e="${e}" min="${Math.min(min, v || min)}" max="${Math.max(max, v)}" step="${trin}" value="${v || (min === 0 ? 0 : (min + max) / 2)}"/></label>`; }).join("")}
        <p class="muted es-small">${b.kilder?.m2pris ? `Salgspris pr. m² kommer fra ${esc(b.kilder.m2pris === "dig" ? "dig" : b.kilder.m2pris)}.` : ""}</p><button type="button" class="linkbtn" data-bc-nulstil ${foer?.adr === c.adresse ? "" : "hidden"}>Fortryd ændringerne</button></div>
      <div class="bc-svar"><div data-bc-svar>${detaljer(c)}</div>${lejUdHTML(c)}</div></div>
    <div class="bc-knap">${nu && nu.status !== "koebt" ? `<button type="button" class="btn" data-bc-koebt>${ic("building", 17)} Købt: læg i Mine ejendomme</button>` : ""}<button type="button" class="btn sub" data-bc-sag>${ic("layers", 17)} Start byggesag</button><button type="button" class="btn sub" data-bc-mappe>${ic("folder", 17)} Hent ejendomsmappe</button><button type="button" class="btn sub" data-bc-plan>${ic("check", 17)} Handlingsplan</button><button type="button" class="btn sub" data-bc-bank>${ic("file", 17)} Mappe til banken</button></div>` : ""}</div>`;
  host.addEventListener("toggle", (e) => { if (e.target.matches?.(".bc-regn")) regnAabn = e.target.open; if (e.target.matches?.(".bc-sam")) samAabn = e.target.open; }, true);
  let ur = null; const $ = (q) => host.querySelector(q), gem = () => { save("settings"); husk(); };
  let ramme = 0; const tungt = () => { cancelAnimationFrame(ramme); ramme = requestAnimationFrame(() => { if (!host.isConnected || !$("[data-bc-svar]")) return; $("[data-bc-svar]").innerHTML = detaljer(c); $("[data-bc-jarvis]").innerHTML = planHTML(c); }); };      // 2.000 forløb regnes højst én gang pr. billede
  host.oninput = (e) => { if (e.target.matches("[data-pl-leje]")) { c.leje_md = num(e.target.value) || undefined; $("[data-pl-lejsvar]").innerHTML = lejUdSvar(c); clearTimeout(ur); ur = setTimeout(gem, 500); return; } const k = e.target.dataset?.bc; if (!k) return; const v = Number(e.target.value); c[k] = v; (b.kilder ||= {})[k] = "dig"; $(`[data-bc-ud="${k}"]`).textContent = vis(v, e.target.dataset.e); const r = regnCase(c); b.last = r.deal ? `${r.deal.dom}, fortjeneste ${kr(r.deal.fortjeneste)} (${pct(r.deal.margin)}), maks. bud ${r.bud ? kr(r.bud) : "–"}.` : ""; $("[data-bc-dom]").innerHTML = dommen(c); $("[data-bc-hus]").innerHTML = hus(c); tungt(); if ($("[data-pl-lejsvar]")) $("[data-pl-lejsvar]").innerHTML = lejUdSvar(c); $("[data-bc-kort]").innerHTML = kortLinje(c); $("[data-bc-nulstil]").hidden = false; clearTimeout(ur); ur = setTimeout(gem, 500); };
  host.onchange = (e) => { if (e.target.matches("[data-bc-status]") && nu) { const s = e.target.value; if (s === "koebt") return void koebt(nu); saetCaseStatus(nu.id, s); renderCase(host, { omtegn }); } };
  host.onclick = (e) => {
    const k = e.target.closest("button"); if (!k) return; const d = k.dataset;
    if (d.bcAabn) { const x = (state.boligcases || []).find((y) => y.id === d.bcAabn); if (x) { aabnCase(x); saetAktiv(""); omtegn?.(); } }
    else if (d.plBrug) { clearTimeout(ur); const y = scrollY; if (foer?.adr !== c.adresse) foer = { adr: c.adresse, json: start }; Object.assign(c, JSON.parse(d.plBrug)); b.kilder ||= {}; for (const q of Object.keys(JSON.parse(d.plBrug))) b.kilder[q] = "dig"; const r = regnCase(c); b.last = r.deal ? `${r.deal.dom}, fortjeneste ${kr(r.deal.fortjeneste)} (${pct(r.deal.margin)}), maks. bud ${r.bud ? kr(r.bud) : "–"}.` : ""; gem(); renderCase(host, { omtegn }); scrollTo(0, y); toast(`Lagt ind. Gevinsten er nu ${r.deal ? kr(r.deal.fortjeneste) : "–"}`); }
    else if ("bcNulstil" in d) { clearTimeout(ur); const til = foer?.adr === c.adresse ? foer.json : start; foer = null; for (const q of Object.keys(c)) delete c[q]; { const [c0, k0, l0] = JSON.parse(til); Object.assign(c, c0); b.kilder = k0; b.last = l0; } gem(); renderCase(host, { omtegn }); }
    else if ("bcKoebt" in d) koebt(nu);
    else if ("bcSag" in d) { if (!c.adresse) return toast("Skriv adressen først"); const har = (state.byggesager || []).find((s) => !s.afsluttet && sammeEjd(s.adresse, c.adresse)); import("./byggesag-ui.js").then((B) => { B.aabnSag((har || gemSag(sagFraCase({ adresse: c.adresse, case: c }))).id); gaa("byggesag"); }); }
    else if ("bcMappe" in d) { if (!c.adresse) return toast("Skriv adressen først"); state.settings.boligMode = "mappe"; Object.assign((state.settings.ejendom ||= {}), { adresse: c.adresse, autoGo: true }); save("settings"); omtegn?.(); }
    else if ("bcBank" in d) lavBankmappe(nu?.adresse || c.adresse);
    else if ("bcHent" in d) {
      if (!isConnected()) return toast("Log ind under Konto for at hente offentlige data"); k.disabled = true; k.textContent = "Henter BBR, matrikel og naboernes priser";
      hentData(c.adresse, api).then((x) => { const r = udfyld(c, b.kilder || {}, x); Object.assign(c, r.case); b.kilder = r.kilder; gem(); toast(r.nye.length ? "Tallene er sat ind" : "Der var ingen nye tal på adressen"); }).catch((err) => toast(err.message, 6000)).finally(() => host.isConnected && renderCase(host, { omtegn }));
    }
    else if ("bcPlan" in d) spoerg(`Lav en komplet handlingsplan for renoveringen (reno_plan) af ${c.adresse || "boligen"} – materialer, maskiner, priser, budget og hvor jeg finder det billigst.`);
  };
}
