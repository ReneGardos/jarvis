// Siden Byggesag: alle sager, og én sag fra idé til ibrugtagning med faser, tjekliste, økonomi, tidsplan og log.
import { esc, save, state, toast, uid } from "./core.js";
import { ic } from "./icons.js";
import { api, isConnected } from "./account.js";
import { thumbSVG } from "./cad-projects.js";
import { attachAddressSuggest } from "./addr-suggest.js";
import { num } from "./estates.js";
import { ARBEJDER, FASER, SERVICEMAAL, budgetStatus, dageTil, iDag, kraeverTilladelse, logfoer, normSag, plusDage, saetDato, saetKrav, sagStatus, startBudget, tidsplan, tilbudStatus, vaelgTilbud, vaerdiAf } from "./byggesag.js";
import { adrKey, ejendomEfterSag, kortNavn, laaneluft, m2prisFor, sammeEjd } from "./ejd.js";
import { budgetFraPlan, planTil } from "./ejd-hent.js";
import { husFor } from "./ejd-hus.js";
import { FLUEBEN, aktiv, aktivNoegle, alle, ctxFor, ejdLinje, gaa, gemSag, kk, kr, lavBankmappe, saetAktiv, spoerg } from "./ejd-ui.js";

let aaben = null, fane = "overblik", ny = null, koerer = null, sidst = null;
export function aabnSag(id, f = "overblik") { saetAktiv(""); aaben = id; fane = f; ny = null; }
export function nySag(forslag = {}) { aaben = null; ny = forslag; }
const MDR = ["jan.", "feb.", "mar.", "apr.", "maj", "jun.", "jul.", "aug.", "sep.", "okt.", "nov.", "dec."];
const dk = (iso, aar = true) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || ""); return m ? `${+m[3]}. ${MDR[+m[2] - 1]}${aar ? " " + m[1] : ""}` : ""; };
const omDage = (n) => (n < 0 ? `${-n} ${n === -1 ? "dag" : "dage"} over` : n === 0 ? "i dag" : n === 1 ? "i morgen" : `om ${n} dage`);
const opts = (o, v) => Object.entries(o).map(([k, t]) => `<option value="${k}" ${k === v ? "selected" : ""}>${esc(t)}</option>`).join("");
const postAf = (sag, L = alle()) => L.find((p) => p.sager.some((x) => x.id === sag.id)) || null;

function ring(pct, tone = "") { const o = 2 * Math.PI * 26; return `<svg class="bs-ring ${tone}" viewBox="0 0 64 64" role="img" aria-label="${pct} % klaret"><circle cx="32" cy="32" r="26"/><circle class="v" cx="32" cy="32" r="26" stroke-dasharray="${((pct / 100) * o).toFixed(1)} ${o.toFixed(1)}" transform="rotate(-90 32 32)"/><text x="32" y="37">${pct}</text></svg>`; }
const spor = (st) => `<ol class="bs-spor">${st.faser.map((f) => `<li class="${f.status}${f.bad ? " bad" : ""}"><button type="button" data-bs-fase="${f.id}" ${f.status === "nu" ? 'aria-current="step"' : ""}><i>${f.bad ? "!" : f.status === "ok" ? FLUEBEN : ""}</i><b>${f.navn}</b><small>${f.ok} af ${f.ialt}</small></button></li>`).join("")}</ol>`;

function formHTML(f) {
  const L = alle().filter((p) => adrKey(p.adresse) && !p.sager.some((x) => !x.afsluttet)), m = f.arbejde || "tilbyg";
  return `<form class="card bs-form" data-bs-ny><h3>Ny byggesag</h3>
    ${L.length ? `<div class="bs-forslag"><small>Dine ejendomme og cases</small>${L.slice(0, 8).map((p) => `<button type="button" class="ejd-chip f-${p.fase}" data-bs-adr="${esc(p.adresse)}"><i aria-hidden="true"></i>${esc(p.navn)}</button>`).join("")}</div>` : ""}
    <label>Adresse<input name="adresse" id="bsAdr" required autocomplete="off" placeholder="Fx Skovvej 4, 8800 Viborg" value="${esc(f.adresse || "")}"/></label>
    <div class="bs-to"><label>Hvad vil du bygge?<select name="arbejde">${opts(ARBEJDER, m)}</select></label><label>Størrelse i m²<input name="m2" inputmode="decimal" value="${f.m2 || ""}" placeholder="fx 25"/></label></div>
    <label data-bs-sek ${m === "smaabyg" ? "" : "hidden"}>Carport, garage og skur på grunden i forvejen (m²)<input name="sekundaer_m2" inputmode="decimal" placeholder="0, hvis der ikke er noget"/></label>
    <label class="bs-kryds" data-bs-bae ${m === "ombyg" ? "" : "hidden"}><input type="checkbox" name="baerende"/> Jeg ændrer i bærende vægge eller bjælker</label>
    <p class="bs-svar" data-bs-svar></p>
    <div class="row"><button class="btn">Opret sagen</button><button type="button" class="btn ghost" data-bs-fortryd>Annullér</button></div></form>`;
}
const svarHTML = (t) => `<b class="t-${{ ja: "varsel", nej: "ok", tjek: "info" }[t.svar]}">${{ ja: "Kræver byggetilladelse", nej: "Normalt uden byggetilladelse", tjek: "Skal afklares" }[t.svar]}</b><span>${esc(t.hvorfor)}</span>`;

function listeHTML(L, valgt = null) {
  const S = L.flatMap((p) => p.sager.map((s) => ({ p, s: normSag(s) }))).map((x) => ({ ...x, st: sagStatus(x.s, ctxFor(x.p, x.s)), pl: tidsplan(x.s, ctxFor(x.p, x.s)) })), i_gang = S.filter((x) => !x.s.afsluttet), slut = S.filter((x) => x.s.afsluttet);
  const frister = i_gang.flatMap((x) => x.pl.frister.map((f) => ({ ...f, x }))).filter((f) => f.dage <= 60).sort((a, b) => a.dage - b.dage);
  const kort = ({ p, s, st, pl }) => `<button type="button" class="bs-kort" data-bs-aabn="${esc(s.id)}"><span class="bs-thumb">${p.tegning ? thumbSVG(p.tegning.model, 60) : husFor(p)}</span><span class="bs-kt"><small>${esc(ARBEJDER[s.arbejde])}${s.m2 ? `, ${Math.round(s.m2)} m²` : ""}</small><b>${esc(kortNavn(s.adresse) || s.navn)}</b><em>${st.faerdig ? "Færdig" : esc(st.naeste?.titel || st.faseNavn)}</em></span>${ring(st.pct, st.naeste?.status === "bad" ? "fare" : "")}
      <span class="bs-mini">${st.faser.map((f) => `<i class="${f.status}${f.bad ? " bad" : ""}"></i>`).join("")}</span><span class="bs-fod"><span>${esc(st.faseNavn)}</span><span>${st.faerdig ? "" : `færdig ca. ${dk(pl.slut)}`}</span></span></button>`;
  return `<div class="bs-head"><div><h2>Byggesag</h2><p class="muted">${i_gang.length ? `${i_gang.length} i gang` : "Fra idé til ibrugtagning"}</p></div>${ny || !S.length ? "" : `<button type="button" class="btn" data-bs-nyknap>${ic("plus", 17)} Ny byggesag</button>`}</div>
    ${ny ? formHTML(ny) : ""}
    ${frister.length ? `<div class="card bs-frist">${frister.slice(0, 4).map((f) => `<button type="button" data-bs-aabn="${esc(f.x.s.id)}" class="${f.slags === "vigtig" || f.dage < 0 ? "vigtig" : ""}"><b>${omDage(f.dage)}</b><span>${esc(f.tekst)}<small>${esc(kortNavn(f.x.s.adresse))}, ${dk(f.dato)}</small></span></button>`).join("")}</div>` : ""}
    ${i_gang.length ? `<div class="bs-kortliste">${i_gang.map(kort).join("")}</div>` : ny ? "" : valgt ? `<div class="card bs-tom"><span class="bs-tomic">${ic("layers", 34)}</span><h3>Ingen byggesag på ${esc(valgt.navn)}</h3><p>Skal der bygges til, om eller rives ned? Så følger Jarvis sagen fra idé til ibrugtagning.</p><button type="button" class="btn" data-bs-nyknap>${ic("plus", 17)} Start en byggesag</button></div>` : `<div class="card bs-tom"><span class="bs-tomic">${ic("layers", 34)}</span><h3>Ingen byggesager endnu</h3><p>Opret en sag ud fra en adresse. Jarvis afklarer, om det kræver tilladelse, holder øje med lokalplan og byggeret, minder dig om fristerne og lægger resultatet på ejendommen, når du er færdig.</p><button type="button" class="btn" data-bs-nyknap>${ic("plus", 17)} Opret den første</button></div>`}
    ${slut.length ? `<details class="card"><summary>Afsluttede sager (${slut.length})</summary><div class="bs-kortliste">${slut.map(kort).join("")}</div></details>` : ""}`;
}

function kravHTML(k) {
  const knap = k.handling === "hent" ? `<button type="button" class="btn sub sm" data-bs-hent>Hent data</button>` : k.handling === "tegning" ? `<button type="button" class="btn sub sm" data-bs-tegn>${k.fraTegning ? "Ret i Tegning" : "Åbn Tegning"}</button>` : k.handling === "ansoeg" ? `<button type="button" class="btn sub sm" data-bs-saet>Åbn ansøgningen</button>` : k.handling === "stam" ? `<button type="button" class="btn sub sm" data-bs-fane="sag">Ret sagen</button>` : "";
  const kryds = k.dato || (k.auto && k.status !== "aaben") || (k.auto && !k.fraTegning && k.handling !== "stam") ? `<i class="bs-m ${k.status}">${k.status === "ok" ? FLUEBEN : k.status === "bad" ? "!" : ""}</i>` : `<button type="button" class="bs-m ${k.status}" role="checkbox" aria-checked="${k.status === "ok"}" aria-label="${esc(k.titel)}" data-bs-krav="${esc(k.id)}">${k.status === "ok" ? FLUEBEN : ""}</button>`;
  return `<li class="${k.status}">${kryds}<div><b>${esc(k.titel)}</b>${k.tekst ? `<p>${esc(k.tekst)}</p>` : ""}${k.dato ? `<label class="bs-dato"><input type="date" data-bs-dato="${k.dato}" value="${esc(k.datoVaerdi)}" aria-label="Dato: ${esc(k.titel)}"/></label>` : ""}${(knap && k.status !== "ok") || k.link ? `<span class="bs-kn">${k.status !== "ok" ? knap : ""}${k.link && /^https:\/\//.test(k.link) ? `<a class="linkbtn" href="${esc(k.link)}" target="_blank" rel="noopener">${esc(k.linkTekst)}</a>` : ""}</span>` : ""}</div></li>`;
}
/** Tidsplanen som søjler på en fælles tidslinje med "i dag". */
export function gantt(pl, today = iDag()) {
  const a = Date.parse(pl.trin[0].fra), b = Math.max(Date.parse(pl.slut), Date.parse(today)), W = 1000, x = (d) => ((Date.parse(d) - a) / Math.max(1, b - a)) * W, nu = x(today);
  return `<div class="bs-gantt">${pl.trin.map((t) => `<div class="bs-g"><span>${t.navn}</span><svg viewBox="0 0 ${W} 16" preserveAspectRatio="none" aria-hidden="true"><rect class="spor" width="${W}" height="16" rx="6"/><rect class="${t.faktisk ? "fakt" : "skoen"}" x="${x(t.fra).toFixed(1)}" width="${Math.max(10, x(t.til) - x(t.fra)).toFixed(1)}" height="16" rx="6"/>${nu >= 0 && nu <= W ? `<rect class="nu" x="${Math.min(W - 3, nu).toFixed(1)}" width="3" height="16"/>` : ""}</svg><small>${dk(t.til, false)}</small></div>`).join("")}</div>`;
}

/** Tilbud side om side pr. post. Søjlen viser prisen mod det dyreste. */
function tilbudHTML(s) {
  const G = tilbudStatus(s);
  return `<div class="card bs-tilbud"><h3>Tilbud fra håndværkere</h3>${G.length ? G.map((g) => { const max = g.tilbud.at(-1).pris || 1; return `<section><h4>${esc(g.navn)}${g.spar > 0 ? `<small>${kr(g.spar)} mellem billigst og dyrest</small>` : ""}</h4><ul>${g.tilbud.map((t, i) => `<li class="${t.valgt ? "valgt" : ""}"><span><b>${esc(t.firma)}</b><small>${[t.note && esc(t.note), i === 0 && g.tilbud.length > 1 && "Billigst", g.budget && t.pris !== g.budget && `${kr(Math.abs(t.pris - g.budget))} ${t.pris > g.budget ? "over" : "under"} budgettet`].filter(Boolean).join(" · ")}</small></span><strong>${kr(t.pris)}</strong><i><i style="width:${((t.pris / max) * 100).toFixed(1)}%"></i></i>${t.valgt ? `<em>${FLUEBEN} Valgt</em>` : `<button type="button" class="linkbtn" data-bs-tvaelg="${esc(t.id)}">Vælg</button>`}<button type="button" class="es-del" data-bs-tslet="${esc(t.id)}" aria-label="Slet tilbuddet fra ${esc(t.firma)}">${ic("close", 14)}</button></li>`).join("")}</ul></section>`; }).join("") : `<p class="muted">Skriv tilbuddene ind, så ser du dem side om side. Det valgte bliver budgettet.</p>`}
    <form class="bs-tny" data-bs-tilbud><input name="firma" required placeholder="Firma" aria-label="Firma"/><input name="pris" required inputmode="numeric" placeholder="Pris inkl. moms" aria-label="Pris"/>${s.budget.length ? `<select name="post" aria-label="Budgetpost">${s.budget.filter((x) => !x.buffer).map((x) => `<option value="${esc(x.id)}">${esc(x.tekst)}</option>`).join("")}</select>` : ""}<input name="note" placeholder="Note, fx uden el" aria-label="Note"/><button class="btn sub sm">Tilføj</button></form></div>`;
}
function sagHTML(sag, p) {
  const s = normSag(sag), ctx = ctxFor(p, s), st = sagStatus(s, ctx), pl = tidsplan(s, ctx), b = budgetStatus(s), m2 = m2prisFor(p), v = m2 ? vaerdiAf(s, m2.m2pris) : null, n = st.naeste, luft = laaneluft(state.estates || []), d = ctx.dossier, by = d?.byggeret;
  const f = st.faser.find((x) => x.id === (sidst || st.fase)) || st.faser[0], faseKrav = st.krav.filter((x) => x.fase === f.id);
  const tjekliste = `<div class="card bs-krav"><div class="bs-kh"><h3>${f.navn}</h3><small class="muted">${f.ok} af ${f.ialt} klaret</small></div><ul>${faseKrav.map(kravHTML).join("")}</ul></div>`;
  const okonomi = `<div class="card"><h3>Budget mod virkelighed</h3>${b.linjer.length ? `<div class="bs-pen"><span><small>Budget</small><b>${kr(b.budget)}</b></span><span><small>Brugt</small><b>${kr(b.brugt)}</b></span><span><small>Ender på</small><b class="${b.afvigelse > 0 ? "neg" : ""}">${kr(b.ventet)}</b></span></div>
      <svg class="bs-bar" viewBox="0 0 1000 14" preserveAspectRatio="none" role="img" aria-label="Brugt ${b.budget ? Math.round((b.brugt / b.budget) * 100) : 0} % af budgettet"><rect width="1000" height="14" rx="6"/><rect class="${b.brugt > b.budget ? "over" : "v"}" width="${b.budget ? Math.min(1000, (b.brugt / b.budget) * 1000).toFixed(1) : 0}" height="14" rx="6"/></svg>
      ${b.over > 0 ? `<p class="bs-adv">${kr(b.over)} over på enkelte poster. ${b.buffer_tilbage > 0 ? `Der er ${kr(b.buffer_tilbage)} tilbage til det uforudsete.` : "Pengene til det uforudsete er brugt."}</p>` : ""}
      <div class="bs-bud"><div class="h"><span>Post</span><span>Budget</span><span>Brugt</span><span></span></div>${b.linjer.map((x) => `<div class="${x.brugt > x.budget && x.brugt ? "over" : ""}"><input data-bs-b="${x.id}:tekst" value="${esc(x.tekst)}" aria-label="Post"/><input data-bs-b="${x.id}:budget" inputmode="numeric" value="${x.budget ? x.budget.toLocaleString("da-DK") : ""}" placeholder="Budget" aria-label="Budget for ${esc(x.tekst)}"/><input data-bs-b="${x.id}:brugt" inputmode="numeric" value="${x.brugt ? x.brugt.toLocaleString("da-DK") : ""}" placeholder="Brugt" aria-label="Brugt på ${esc(x.tekst)}"/><button type="button" class="es-del" data-bs-bslet="${x.id}" aria-label="Slet posten">${ic("close", 14)}</button></div>`).join("")}</div>
      ${b.mangler.length ? `<p class="muted es-small">Mangler pris: ${esc(b.mangler.join(", ").toLowerCase())}.</p>` : ""}` : `<p>Der er intet budget endnu.</p>`}
      <div class="row"><button type="button" class="btn sub sm" data-bs-bny>${ic("plus", 15)} Tilføj post</button>${b.linjer.length ? "" : `<button type="button" class="btn sm" data-bs-bstart>Lav et første budget</button>`}${(() => { const q = b.brugt ? null : planTil(s, p); return q?.plan?.ok ? `<button type="button" class="btn sub sm" data-bs-bplan>${ic("wrench", 15)} ${q.gemt ? "Hent fra handlingsplanen" : "Regn ud fra huset"} (${kk(q.plan.budget.total)})</button>` : ""; })()}</div></div>
    ${tilbudHTML(s)}
    ${v ? `<div class="card bs-vaerdi"><h3>Kan det betale sig?</h3><div class="bs-pen"><span><small>Koster</small><b>${kr(v.pris)}</b></span><span><small>Værd ved salg</small><b>${kr(v.vaerdi)}</b></span><span><small>Forskel</small><b class="${v.forskel < 0 ? "neg" : "pos"}">${v.forskel > 0 ? "+" : ""}${kr(v.forskel)}</b></span></div><p class="muted es-small">Overslag: ${Math.round(s.m2)} m² × ${kr(v.m2pris)} (${esc(m2.kilde)}). Du får også glæden af pladsen, og den står ikke i regnestykket.</p></div>` : ""}
    ${b.ventet && luft.ialt ? `<div class="card"><h3>Hvor kan pengene komme fra?</h3><p>Dine ejendomme kan højst belånes med ca. <b>${kr(luft.ialt)}</b> mere. ${luft.ialt >= b.ventet ? "Det dækker byggeriet." : `Der mangler ca. ${kr(b.ventet - luft.ialt)}.`}</p><ul class="bs-luft">${luft.rows.slice(0, 4).map((x) => `<li>${esc(x.navn)}<b>${kr(x.luft)}</b></li>`).join("")}</ul><p class="muted es-small">Realkreditloftet minus gælden i Mine ejendomme. Banken ser også på din økonomi og afgør det.</p></div>` : ""}`;
  const tid = `<div class="card"><h3>Tidsplan</h3>${gantt(pl)}<p class="bs-tidnote">${st.faerdig ? "Sagen er færdig." : `Ventet færdig ca. <b>${dk(pl.slut)}</b>.`} De lyse søjler er skøn. Kommunen er sat til servicemålet på ${SERVICEMAAL} dage, og mange sager tager længere.</p><label class="bs-uger">Uger til selve byggeriet<input type="number" min="1" max="200" data-bs-uger value="${pl.uger}"/></label></div>
    ${pl.frister.length ? `<div class="card"><h3>Frister</h3><ul class="bs-fl">${pl.frister.map((q) => `<li class="${q.slags === "vigtig" || q.dage < 0 ? "vigtig" : ""}"><b>${omDage(q.dage)}</b><span>${esc(q.tekst)}<small>${dk(q.dato)}</small></span></li>`).join("")}</ul><button type="button" class="btn sub sm" data-bs-opg>Læg fristerne i Opgaver</button></div>` : ""}`;
  const folk = `<div class="card"><h3>Oplysninger om sagen</h3><div class="bs-stam"><label>Navn<input data-bs-s="navn" value="${esc(s.navn)}"/></label><label>Adresse<input data-bs-s="adresse" value="${esc(s.adresse)}"/></label><label>Arbejde<select data-bs-s="arbejde">${opts(ARBEJDER, s.arbejde)}</select></label><label>Størrelse (m²)<input data-bs-s="m2" inputmode="decimal" value="${s.m2 || ""}"/></label>${s.arbejde === "smaabyg" ? `<label>Carport, garage og skur i forvejen (m²)<input data-bs-s="sekundaer_m2" inputmode="decimal" value="${s.sekundaer_m2 ?? ""}"/></label>` : ""}${s.arbejde === "ombyg" ? `<label class="bs-kryds"><input type="checkbox" data-bs-s="baerende" ${s.baerende ? "checked" : ""}/> Ændrer i bærende dele</label>` : ""}<label>Kommunens journalnummer<input data-bs-s="journalnr" value="${esc(s.journalnr)}"/></label></div><p class="bs-svar">${svarHTML(st.tilladelse)}</p></div>
    <div class="card"><h3>Folk på sagen</h3>${s.folk.length ? `<ul class="bs-folk">${s.folk.map((q) => `<li><span><b>${esc(q.navn)}</b><small>${esc(q.rolle || "")}</small></span>${q.tlf ? `<a class="btn sub sm" href="tel:${esc(String(q.tlf).replace(/[^\d+]/g, ""))}">Ring</a>` : ""}${q.mail ? `<a class="btn sub sm" href="mailto:${esc(q.mail)}">Skriv</a>` : ""}<button type="button" class="es-del" data-bs-fslet="${q.id}" aria-label="Fjern ${esc(q.navn)}">${ic("close", 14)}</button></li>`).join("")}</ul>` : `<p class="muted">Sagsbehandler, tømrer, kloakmester og andre, du skal have fat i.</p>`}<form class="bs-fny" data-bs-folk><input name="navn" required placeholder="Navn"/><input name="rolle" placeholder="Rolle"/><input name="tlf" inputmode="tel" placeholder="Telefon"/><input name="mail" type="email" placeholder="Mail"/><button class="btn sub sm">Tilføj</button></form></div>
    <div class="card"><h3>Log</h3><form class="bs-lny" data-bs-log><input name="tekst" required placeholder="Fx Talte med kommunen om taghældning"/><button class="btn sub sm">Skriv</button></form><ul class="bs-log">${s.log.slice().reverse().slice(0, 40).map((q) => `<li><time>${new Date(q.ts).toLocaleDateString("da-DK", { day: "numeric", month: "short" })}</time>${esc(q.tekst)}</li>`).join("") || `<li class="muted">Tom endnu.</li>`}</ul></div>
    <div class="row"><button type="button" class="btn ghost sm" data-bs-slut>${s.afsluttet ? "Genåbn sagen" : "Afslut sagen"}</button><button type="button" class="btn ghost sm" data-bs-slet>Slet sagen</button></div>`;
  const overblik = `<div class="bs-gitter"><div>${tjekliste}</div><div>
      ${d ? `<div class="card bs-ejd"><h3>Ejendommen</h3><dl>${[["Matrikel", d.matrikel?.matrikelnr], ["Kommune", d.adresse?.kommune], ["Opført", d.bygninger?.[0]?.opfoert], ["Grund", (by?.grund || d.matrikel?.areal) && `${Math.round(by?.grund || d.matrikel.areal)} m²`], ["Bebyggelsesprocent", by?.bebygpct != null && `${by.bebygpct} % er loftet`], ["Kan bygges til", by?.rest_m2 != null && `ca. ${Math.round(by.rest_m2)} m²`], ["Lokalplan", d.plan?.lokalplan?.nr || (d.plan && "Ingen fundet")]].filter((x) => x[1]).map(([a, x]) => `<dt>${a}</dt><dd>${esc(x)}</dd>`).join("")}</dl>${by?.rest_m2 != null && s.m2 > by.rest_m2 && s.arbejde === "tilbyg" ? `<p class="bs-adv">Du vil bygge ${Math.round(s.m2)} m², men der er kun ca. ${Math.round(by.rest_m2)} m² tilbage. Byg mindre, eller søg om dispensation.</p>` : ""}</div>` : ""}
      <div class="card">${gantt(pl)}<p class="bs-tidnote">${st.faerdig ? "" : `Ventet færdig ca. <b>${dk(pl.slut)}</b>`}</p></div>
      ${b.linjer.length ? `<button type="button" class="card bs-hop" data-bs-fane="okonomi"><span><small>Budget</small><b>${kr(b.budget)}</b></span><span><small>Ender på</small><b class="${b.afvigelse > 0 ? "neg" : ""}">${kr(b.ventet)}</b></span>${ic("chevright", 18)}</button>` : `<button type="button" class="card bs-hop" data-bs-bstart><span><small>Økonomi</small><b>Lav et første budget</b></span>${ic("chevright", 18)}</button>`}</div></div>`;
  return `<button type="button" class="linkbtn bs-til" data-bs-til>${ic("back", 16)} Alle byggesager</button>
    <div class="card bs-hero"><span class="bs-hthumb">${ctx.model ? thumbSVG(ctx.model, 108) : p ? husFor(p) : ic("layers", 40)}</span><div class="bs-ht"><small>${esc(ARBEJDER[s.arbejde])}${s.m2 ? `, ${Math.round(s.m2)} m²` : ""}</small><h2>${esc(kortNavn(s.adresse) || s.navn)}</h2><p class="muted">${esc(s.adresse)}${s.journalnr ? ` · journalnr. ${esc(s.journalnr)}` : ""}</p></div>${ring(st.pct, n?.status === "bad" ? "fare" : "")}
      ${n && !koerer ? `<div class="bs-nu ${n.status}"><div><small>Næste skridt</small><b>${esc(n.titel)}</b><p>${esc(n.tekst)}</p></div>${n.handling === "hent" ? `<button type="button" class="btn" data-bs-hent>Hent alt og tegn huset</button>` : n.handling === "tegning" ? `<button type="button" class="btn" data-bs-tegn>Åbn Tegning</button>` : n.handling === "ansoeg" ? `<button type="button" class="btn" data-bs-saet>Åbn ansøgningen</button>` : n.handling === "stam" ? `<button type="button" class="btn" data-bs-fane="sag">Ret sagen</button>` : n.dato ? `<button type="button" class="btn" data-bs-idag="${n.dato}">Det er sket i dag</button>` : `<button type="button" class="btn" data-bs-krav="${esc(n.id)}">Klaret</button>`}</div>` : koerer ? `<div class="bs-nu" role="status"><div><small>Jarvis arbejder</small><b data-bs-trin>${esc(koerer.tekst)}</b><p>Matrikel, BBR, lokalplan, luftfoto og husets form.</p></div></div>` : `<div class="bs-nu ok"><div><small>Sagen er færdig</small><b>${s.afsluttet ? "Afsluttet" : "Alt er klaret"}</b></div>${s.afsluttet ? "" : `<button type="button" class="btn" data-bs-slut>Afslut${p?.ejendom ? " og opdatér ejendommen" : " sagen"}</button>`}</div>`}</div>
    ${spor(st)}
    <div class="seg bs-faner" role="tablist">${[["overblik", "Overblik"], ["okonomi", "Økonomi"], ["tid", "Tidsplan"], ["sag", "Sagen"]].map(([k, l]) => `<button type="button" role="tab" data-bs-fane="${k}" aria-selected="${k === fane}">${l}</button>`).join("")}</div>
    <div class="bs-krop">${{ overblik, okonomi, tid, sag: folk }[fane]}</div>
    <div class="bs-bund"><button type="button" class="btn sub" data-bs-spoerg>${ic("chat", 17)} Spørg Jarvis om sagen</button><button type="button" class="btn sub" data-bs-bank>${ic("file", 17)} Mappe til banken</button></div>`;
}

/** Afslut: vis, hvad der sker med ejendommen, og gør det først efter ja. */
function afslut(sag, p) {
  if (sag.afsluttet) return gemSag(logfoer({ ...sag, afsluttet: false }, "Sagen er åbnet igen"));
  if (p?.ejendom) {
    const { ejendom, aendringer } = ejendomEfterSag(p.ejendom, sag, { m2pris: m2prisFor(p)?.m2pris || 0 });
    if (aendringer.length && confirm(`Skal ${p.ejendom.navn} opdateres i Mine ejendomme?\n\n${aendringer.map((x) => `• ${x}`).join("\n")}\n\nVælger du Annullér, afsluttes sagen uden at ændre ejendommen.`)) { state.estates = state.estates.map((e) => (e.id === ejendom.id ? ejendom : e)); save("estates"); toast(`${ejendom.navn} er opdateret`); }
  }
  return gemSag(logfoer({ ...sag, afsluttet: true }, "Sagen er afsluttet"));
}

export function renderByggesag(host) {
  // Et rettet felt må ikke tegne siden om, mens man er på vej til det næste felt eller en knap: så går trykket tabt, og tastaturet lukker.
  let ur = 0, nede = false; host.onpointerdown = () => { nede = true; }; host.onpointerup = host.onpointercancel = () => { nede = false; };
  const iGang = () => { const a = document.activeElement; return host.contains(a) && a.matches("input:not([type=checkbox]), textarea") && a.value !== a.defaultValue; };
  const senere = () => { clearTimeout(ur); ur = setTimeout(() => (host.isConnected ? (nede || iGang() ? senere() : tegn()) : null), 120); };
  const noegle = (el) => { const k = host.contains(el) ? [...el.attributes].find((x) => x.name.startsWith("data-bs-")) : null; return k ? `[${k.name}="${CSS.escape(k.value)}"]` : null; };
  const tegn = () => {
    clearTimeout(ur); if (!host.isConnected) return; const fokus = noegle(document.activeElement);
    const L = alle(); let raa = aaben && (state.byggesager || []).find((x) => x.id === aaben);
    if (raa && aktivNoegle()) { const a = aktiv(L); if (a && !a.sager.some((x) => x.id === raa.id)) raa = null; }      // en anden ejendom er valgt i linjen
    const p = raa ? postAf(raa, L) : null; if (raa) { if (p) { saetAktiv(p.key); husSnap(raa, p); } } else aaben = null;
    host.innerHTML = `<div class="bs"><div class="ejd-linje"></div><div class="bs-side">${raa ? sagHTML((state.byggesager || []).find((x) => x.id === aaben) || raa, p) : (() => { const v = aktiv(L); return listeHTML(v ? L.filter((x) => x === v) : L, v); })()}</div></div>`;
    ejdLinje(host.querySelector(".ejd-linje"), "byggesag", { onVaelg: (q) => { const s = q?.sager.find((x) => !x.afsluttet) || q?.sager[0]; aaben = s?.id || null; sidst = null; ny = q && !s ? { adresse: q.adresse } : null; tegn(); } });
    const i = host.querySelector("#bsAdr"); if (i) { attachAddressSuggest(i); svar(); }
    if (fokus) host.querySelector(fokus)?.focus({ preventScroll: true });
  };
  const nu = () => normSag((state.byggesager || []).find((x) => x.id === aaben)), ret = (fn, om = tegn) => { try { gemSag(fn(nu())); } catch (e) { toast(e.message, 5000); } om(); };
  const svar = () => { const f = host.querySelector("[data-bs-ny]"); if (!f) return; const v = Object.fromEntries(new FormData(f)); f.querySelector("[data-bs-sek]").hidden = v.arbejde !== "smaabyg"; f.querySelector("[data-bs-bae]").hidden = v.arbejde !== "ombyg"; f.querySelector("[data-bs-svar]").innerHTML = svarHTML(kraeverTilladelse({ ...v, baerende: v.baerende === "on" })); };
  async function hent() {
    const s = nu(); if (!s.adresse) return toast("Skriv adressen under Sagen"); if (!isConnected()) return toast("Log ind under Konto for at hente offentlige data");
    koerer = { id: s.id, tekst: "Henter matrikel, BBR og lokalplan" }; tegn();
    const tekst = (t) => { koerer.tekst = t; const el = host.querySelector("[data-bs-trin]"); if (el) el.textContent = t; };
    try {
      const C = await import("./case-ui.js"), kort = { adresse: s.adresse, purpose: "ansoegning", annex: s.arbejde === "tilbyg" && s.m2 ? { m2: s.m2 } : null };
      await C.runCase(kort, api, { onStep: () => tekst(kort.stepText || "Henter matrikel, BBR og lokalplan") });
      gemSag(logfoer((state.byggesager || []).find((x) => x.id === s.id), "Jarvis har hentet ejendommens data og tegnet huset")); toast("Data er hentet, og huset er tegnet");
    } catch (e) { toast(e.message || "Det lykkedes ikke. Prøv igen.", 6000); }
    koerer = null; tegn();
  }
  host.oninput = (e) => { if (e.target.closest("[data-bs-ny]")) svar(); };
  host.onsubmit = (e) => {
    const f = e.target; e.preventDefault(); const v = Object.fromEntries(new FormData(f));
    if (f.matches("[data-bs-ny]")) {
      if (!adrKey(v.adresse)) return toast("Skriv vej og husnummer"); const s = gemSag(logfoer({ adresse: v.adresse.trim(), arbejde: v.arbejde, m2: v.m2, sekundaer_m2: v.sekundaer_m2, baerende: v.baerende === "on" }, "Sagen er oprettet"));
      ny = null; aaben = s.id; fane = "overblik"; sidst = null; saetAktiv(""); tegn(); scrollTo({ top: 0 });
    } else if (f.matches("[data-bs-folk]")) ret((s) => logfoer({ ...s, folk: [...s.folk, { navn: v.navn.trim(), rolle: v.rolle.trim(), tlf: v.tlf.trim(), mail: v.mail.trim() }] }, `Tilføjet: ${v.navn.trim()}`));
    else if (f.matches("[data-bs-tilbud]")) { const pris = num(v.pris); if (!(pris > 0)) return toast("Skriv prisen som et tal"); ret((s) => logfoer({ ...s, tilbud: [...s.tilbud, { id: uid(), firma: v.firma.trim(), pris, post: v.post || "", note: (v.note || "").trim(), dato: iDag() }] }, `Tilbud fra ${v.firma.trim()}: ${kr(pris)}`)); }
    else if (f.matches("[data-bs-log]")) ret((s) => logfoer(s, v.tekst.trim()));
  };
  host.onchange = (e) => {
    const d = e.target.dataset, v = e.target.type === "checkbox" ? e.target.checked : e.target.value;
    if (d.bsDato) { if (v && v < "1990") return; ret((s) => saetDato(s, d.bsDato, v), senere); }      // året skrives ét tal ad gangen på computer
    else if ("bsUger" in d) ret((s) => ({ ...s, byg_uger: v }), senere);
    else if (d.bsS) ret((s) => { const n = { ...s, [d.bsS]: v }; if (d.bsS === "arbejde" && s.navn === ARBEJDER[s.arbejde]) n.navn = ARBEJDER[v]; if (d.bsS === "adresse" && !adrKey(v)) throw new Error("Skriv vej og husnummer"); return n; }, senere);
    else if (d.bsB) { const [id, k] = d.bsB.split(":"); ret((s) => ({ ...s, budget: s.budget.map((x) => (x.id === id ? { ...x, [k]: k === "tekst" ? v : num(v) } : x)) }), senere); }
  };
  host.onclick = (e) => {
    const k = e.target.closest("button"); if (!k || k.closest(".ejd-linje")) return; const d = k.dataset;
    if ("bsNyknap" in d) { ny = { adresse: aktiv()?.adresse || "" }; tegn(); host.querySelector("#bsAdr")?.focus(); }
    else if ("bsFortryd" in d) { ny = null; tegn(); } else if (d.bsAdr) { host.querySelector("#bsAdr").value = d.bsAdr; }
    else if (d.bsAabn) { aaben = d.bsAabn; fane = "overblik"; sidst = null; ny = null; saetAktiv(""); tegn(); scrollTo({ top: 0 }); }
    else if ("bsTil" in d) { aaben = null; saetAktiv(""); tegn(); } else if (d.bsFane) { fane = d.bsFane; tegn(); }
    else if (d.bsFase) { sidst = d.bsFase; fane = "overblik"; tegn(); host.querySelector(".bs-krav")?.scrollIntoView({ block: "nearest", behavior: "smooth" }); }
    else if (d.bsKrav) { sidst = null; ret((s) => saetKrav(s, d.bsKrav, sagStatus(s, ctxFor(postAf(s), s)).krav.find((x) => x.id === d.bsKrav)?.status !== "ok")); }
    else if (d.bsIdag) { sidst = null; ret((s) => saetDato(s, d.bsIdag, iDag())); }
    else if ("bsHent" in d) hent();
    else if ("bsTegn" in d || "bsSaet" in d) { const p = postAf(nu()); if (!p?.tegning) return hent(); if (!p.tegning.aktiv) { state.settings.cadModel = p.tegning.model; state.settings.cadProjectId = p.tegning.id; } if ("bsSaet" in d) state.settings.cadPane = "ansoeg"; save("settings"); gaa("tegning"); }
    else if ("bsBstart" in d) { fane = "okonomi"; ret((s) => logfoer({ ...s, budget: startBudget(s) }, "Første budget er lavet")); }
    else if (d.bsTvaelg) ret((s) => vaelgTilbud(s, d.bsTvaelg)); else if (d.bsTslet) ret((s) => ({ ...s, tilbud: s.tilbud.filter((x) => x.id !== d.bsTslet) }));
    else if ("bsBplan" in d) ret((s) => { const q = planTil(s, postAf(s)); return logfoer({ ...s, budget: budgetFraPlan(q.plan) }, q.gemt ? "Budget hentet fra handlingsplanen" : "Budget regnet ud fra husets størrelse og alder"); });
    else if ("bsBank" in d) lavBankmappe(nu().adresse);
    else if ("bsBny" in d) ret((s) => ({ ...s, budget: [...s.budget, { id: uid(), tekst: "Ny post", budget: 0, brugt: 0 }] }));
    else if (d.bsBslet) ret((s) => ({ ...s, budget: s.budget.filter((x) => x.id !== d.bsBslet) })); else if (d.bsFslet) ret((s) => ({ ...s, folk: s.folk.filter((x) => x.id !== d.bsFslet) }));
    else if ("bsOpg" in d) { const s = nu(); let n = 0; for (const f of tidsplan(s, ctxFor(postAf(s), s)).frister) { const title = `${kortNavn(s.adresse) || s.navn}: ${f.tekst}`, dag = f.slags === "vigtig" ? plusDage(f.dato, -30) : f.dato, due = dageTil(dag) < 0 ? iDag() : dag; if ((state.tasks || []).some((t) => t.title === title)) continue; (state.tasks ||= []).unshift({ id: uid(), title, due: new Date(`${due}T09:00:00`).toISOString(), priority: f.slags === "vigtig" ? 1 : 2, done: false, createdAt: Date.now() }); n++; } save("tasks"); toast(n ? `${n} lagt i Opgaver` : "De står allerede i Opgaver"); }
    else if ("bsSlut" in d) { const s = nu(), p = postAf(s); if (!s.afsluttet && !sagStatus(s, ctxFor(p, s)).faerdig && !confirm("Der er stadig åbne punkter. Afslut alligevel?")) return; afslut(s, p); tegn(); }
    else if ("bsSlet" in d) { if (!confirm(`Slet byggesagen for ${kortNavn(nu().adresse) || nu().navn}? Tegning og ejendom bliver.`)) return; state.byggesager = state.byggesager.filter((x) => x.id !== aaben); save("byggesager"); aaben = null; saetAktiv(""); tegn(); }
    else if ("bsSpoerg" in d) { const s = nu(); spoerg(`Hvordan står det til med byggesagen på ${s.adresse || s.navn}, og hvad skal jeg gøre nu? (byggesag_status)`); }
  };
  if (!aaben && !ny) { const a = aktiv(), s = a?.sager.find((x) => !x.afsluttet) || a?.sager[0]; if (s) { aaben = s.id; fane = "overblik"; } }      // samme ejendom som på de andre sider
  tegn();
}
/** Gem tegningens kontrol i sagen, så den kan ses, når en anden tegning er åben. Kun når den er ændret. */
function husSnap(sag, p) {
  if (!p?.tegning) return; const tjek = ctxFor(p, sag).tjek; if (!tjek.length || JSON.stringify(sag.snap?.tjek) === JSON.stringify(tjek)) return;
  state.byggesager = state.byggesager.map((x) => (x.id === sag.id ? { ...x, snap: { ts: Date.now(), tjek }, updatedAt: x.updatedAt || Date.now() } : x)); save("byggesager");
}

/** Fra chatten: "lav en byggesag for Skovvej 4" → sagen oprettes også på siden (én åben sag pr. adresse). */
export function fraChat(ask, tekst = "") {
  if (!adrKey(ask?.adresse) || !(ask.annex || /byggesag|ansøg|byggetillad|tilbyg/i.test(tekst))) return null;
  const har = (state.byggesager || []).find((s) => !s.afsluttet && sammeEjd(s.adresse, ask.adresse)); if (har) return har;
  const m2 = num(ask.annex?.m2) || num((tekst.match(/(\d{1,3})\s*(?:m²|m2|kvm)/i) || [])[1]);
  return gemSag(logfoer({ adresse: ask.adresse, arbejde: /carport|garage|skur|udhus/i.test(tekst) ? "smaabyg" : /nedriv/i.test(tekst) ? "nedriv" : "tilbyg", m2 }, "Oprettet fra chatten"));
}
