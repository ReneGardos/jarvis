// Ejendomscenteret: alle ejendomme samlet. Hvad er vigtigst nu, hvor er hver ejendom, og hvad sker der med pengene det næste år?
import { esc, generate, save, state, toast } from "./core.js";
import { api, isConnected } from "./account.js";
import { attachAddressSuggest } from "./addr-suggest.js";
import { caseFraData, ejendomFraData, hentData, tolk } from "./ejd-hent.js";
import { ic } from "./icons.js";
import { findPost, gemCase, kortNavn, naesteSkridt, regnCase, sammeEjd } from "./ejd.js";
import { kalender, likviditet, noegletal, vigtigst } from "./ejd-plan.js";
import { aabnCase, aabnStation, alle, ca, ctxFor, ejdLinje, gaa, gaaTil, kk, kr, nyCase, pct, saetAktiv, spoerg } from "./ejd-ui.js";
import { husFor, husSVG } from "./ejd-hus.js";
import { estateSummary, num } from "./estates.js";
import { normSag, sagStatus } from "./byggesag.js";

const MDR = ["jan", "feb", "mar", "apr", "maj", "jun", "jul", "aug", "sep", "okt", "nov", "dec"], FULD = ["januar", "februar", "marts", "april", "maj", "juni", "juli", "august", "september", "oktober", "november", "december"];
const mdN = (m) => MDR[+m.slice(5, 7) - 1], mdF = (m) => FULD[+m.slice(5, 7) - 1], dag = (d) => `${+d.slice(8, 10)}. ${mdN(d)}`;
const minus = (v) => `${v < 0 ? "−" : ""}${kk(Math.abs(v))}`;
let flere = false, valgtMd = null, fund = null;      // fund = adressen, der er ved at blive hentet: { adresse, x, fejl, i_gang }
const E = () => (state.settings.ejd ||= {});

function kort(p) {
  const n = naesteSkridt(p, ctxFor), sag = p.sager.find((s) => !s.afsluttet); let tal = "", under = "", t = "", pctv = null;
  if (p.fase === "byg" && sag) { const st = sagStatus(sag, ctxFor(p, normSag(sag))); tal = `${st.pct} %`; under = st.faseNavn; pctv = st.pct; }
  else if (p.fase === "ejer") { const r = estateSummary(p.ejendom); tal = kk(r.friv); under = "friværdi"; }
  else if (p.bolig) { const D = regnCase(p.bolig.case).deal; if (D) { tal = `${D.fortjeneste < 0 ? "−" : "+"}${ca(Math.abs(D.fortjeneste))}`; under = `${pct(D.margin)} margin`; t = D.fortjeneste < 0 ? "neg" : D.margin >= 15 ? "pos" : ""; } else { tal = "–"; under = "mangler tal"; } }
  return `<button type="button" class="ce-kort f-${p.fase}" data-ce="${esc(p.key)}">${husFor(p)}<span class="ce-kt"><b>${esc(p.navn)}</b><small>${esc(p.adresse.split(",").slice(1).join(",").trim() || "")}</small></span><span class="ce-tal"><b class="${t}">${tal}</b><small>${esc(under)}</small></span>${pctv != null ? `<i class="ce-bar"><i style="width:${pctv}%"></i></i>` : ""}<em class="t-${n.tone}">${esc(n.tekst)}</em></button>`;
}
/** Likviditet: søjler for måneden og en linje for det, der er samlet sket. */
function pengeHTML(q, cases) {
  const M = q.mdr, N = M.length, W = 720, H = 190, ind = (m) => m.ind + m.salg, ud = (m) => m.drift + m.laan + m.byg + m.koeb, top = Math.max(1, ...M.map((m) => Math.max(ind(m), m.sum))), bund = Math.min(0, ...M.map((m) => Math.min(-ud(m), m.sum))), sp = top - bund, y = (v) => 8 + ((top - v) / sp) * (H - 16), b = W / N, vi = Math.max(0, M.findIndex((m) => m.md === valgtMd)), v = M[vi], r = (k, x, y1, y2, w) => (y2 - y1 > 0.3 ? `<rect class="${k}" x="${x.toFixed(1)}" y="${y1.toFixed(1)}" width="${w.toFixed(1)}" height="${(y2 - y1).toFixed(1)}" rx="2"/>` : "");
  const stak = (m, x, w, L, f) => { let u = 0; return L.map((k) => { const a = u; u += m[k]; return f > 0 ? r(k, x, y(u), y(a), w) : r(k, x, y(-a), y(-u), w); }).join(""); };
  const sj = M.map((m, i) => { const x = i * b + b * 0.2, w = b * 0.6; return `<g class="${i === vi ? "paa" : ""}"><rect class="felt" x="${i * b}" y="0" width="${b}" height="${H}"/>${stak(m, x, w, ["ind", "salg"], 1)}${stak(m, x, w, ["laan", "drift", "byg", "koeb"], -1)}</g>`; }).join("");
  const linje = M.map((m, i) => `${(i * b + b / 2).toFixed(1)},${y(m.sum).toFixed(1)}`).join(" "), K = E().koeb || [], harK = q.kapital > 0, B = q.bund, bi = M.findIndex((m) => m.md === B.md);
  const dom = q.lavest ? (harK || K.length ? `Du mangler ca. <b>${ca(-q.lavest.kr)}</b>, når det er strammest i ${mdF(q.lavest.md)} ${q.lavest.md.slice(0, 4)}.` : `Du skal have ca. <b>${ca(-q.lavest.kr)}</b> til rådighed. Det er lavest i ${mdF(q.lavest.md)}.`) : harK ? `Pengene rækker. Der er mindst <b>${ca(B.kr)}</b> tilbage, lavest i ${mdF(B.md)}.` : `Ejendommene betaler for sig selv. Der er ca. <b>${ca(q.slut)}</b> tilovers.`;
  return `<div class="ce-h"><h3>Pengene de næste ${N} måneder</h3></div>
    <div class="ce-hvad"><label>Penge, du har nu<input data-ce-kap inputmode="numeric" placeholder="fx 400.000" value="${q.kapital ? q.kapital.toLocaleString("da-DK") : ""}"/></label>${cases.length ? `<div role="group" aria-label="Hvad hvis du køber"><small>Hvad hvis du køber</small>${cases.map((x) => `<button type="button" class="ce-valg" aria-pressed="${K.includes(x.id)}" data-ce-koeb="${esc(x.id)}">${esc(kortNavn(x.adresse))}</button>`).join("")}</div>` : ""}</div>
    <p class="${q.lavest && (harK || K.length) ? "ce-mangler" : ""}" aria-live="polite">${dom}</p>
    <div class="ce-graf"><svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Penge ind og ud pr. måned">${sj}<line class="nul" x1="0" x2="${W}" y1="${y(0).toFixed(1)}" y2="${y(0).toFixed(1)}"/><polyline class="sum" points="${linje}"/></svg>${B.kr < 0 ? `<b class="ce-lav" style="top:${Math.min(H - 34, Math.max(2, y(B.kr) - 28)).toFixed(0)}px;${bi > N / 2 ? "right:4px" : `left:${((bi / N) * 100).toFixed(0)}%`}">${minus(B.kr)}</b>` : ""}
      <input type="range" class="ce-skrub" data-ce-skrub min="0" max="${N - 1}" value="${vi}" aria-label="Vælg måned" aria-valuetext="${mdF(v.md)} ${v.md.slice(0, 4)}"/><div class="ce-mdr" style="--n:${N}">${M.map((m, i) => `<span class="${i === vi ? "paa" : ""}">${N > 12 && i % 3 ? "" : mdN(m.md)}</span>`).join("")}</div></div>
    <div class="ce-mdet"><b>${mdF(v.md)[0].toUpperCase() + mdF(v.md).slice(1)} ${v.md.slice(0, 4)}</b><ul>${[["ind", "Leje ind", v.ind], ["salg", "Salg", v.salg], ["laan", "Lån", -v.laan], ["drift", "Drift", -v.drift], ["byg", "Byggeri og opgaver", -v.byg], ["koeb", "Nyt køb", -v.koeb]].filter((x) => x[2]).map(([k, n, t]) => `<li><i class="${k}"></i>${n}<b>${t > 0 ? "+" : "−"}${kr(Math.abs(t))}</b></li>`).join("") || `<li class="muted">Ingen poster</li>`}<li class="sum"><i class="sumi"></i>${harK ? "Tilbage" : "Samlet siden nu"}<b class="${v.sum < 0 ? "neg" : ""}">${v.sum < 0 ? "−" : harK ? "" : "+"}${kr(Math.abs(v.sum))}</b></li></ul></div>
    <p class="muted es-small">Et nyt køb regnes med overtagelse om to måneder, 20 % udbetaling, medmindre casen siger andet, og byggeri for egne penge. Løn, skat og lån til byggeriet er ikke med.</p>`;
}
/** Søgefeltet: adresse, annonce eller spørgsmål. */
const soegHTML = () => `<form class="ce-soeg" data-ce-soeg><span>${ic("search", 20)}</span><input id="ceSoeg" name="t" autocomplete="off" enterkeyhint="go" placeholder="Adresse eller spørgsmål" aria-label="Adresse, annonce eller spørgsmål"/><button class="btn" aria-label="Start">${ic("arrow", 18)}</button></form><div data-ce-fund aria-live="polite">${fundHTML()}</div>`;
const FELT = [["boligareal", "Bolig", (v) => `${Math.round(v)} m²`], ["grund", "Grund", (v) => `${Math.round(v)} m²`], ["opfoert", "Opført", (v) => v], ["energimaerke", "Energimærke", (v) => v], ["byggeret_rest_m2", "Kan bygges til", (v) => `ca. ${v} m²`], ["m2pris", "Pris pr. m²", (v) => kr(v)], ["koebspris", "Udbudt til", (v) => kr(v)]];
function fundHTML() {
  if (!fund) return ""; const { x, fejl } = fund, f = x?.felter || {};
  const L = FELT.filter(([k]) => f[k] != null), c = x ? caseFraData(x).case : {}, d = x && regnCase(c).deal;
  return `<section class="card ce-fund">${husSVG({ m2: f.boligareal || 130 })}<div class="ce-ft"><small>${fund.i_gang ? "Jarvis henter offentlige data" : fejl ? "Kunne ikke hente data" : "Fundet i offentlige data"}</small><h2>${esc(kortNavn(fund.adresse))}</h2><p>${fund.i_gang ? "BBR, matrikel, lokalplan og naboernes handler. Det tager op til et minut, og du kan vælge med det samme." : fejl ? esc(fejl) : L.length ? "" : "Der var ingen tal på adressen. Du kan skrive dem selv."}</p></div><button type="button" class="es-del" data-ce-luk aria-label="Luk">${ic("close", 16)}</button>
    ${fund.i_gang ? `<i class="ce-vent"></i>` : ""}${L.length ? `<dl>${L.map(([k, n, g]) => `<div><dt>${n}</dt><dd>${esc(g(f[k]))}<small>${esc(x.kilder[k] || "")}</small></dd></div>`).join("")}${x.sidst_solgt ? `<div><dt>Sidst solgt</dt><dd>${kr(x.sidst_solgt.pris)}<small>${x.sidst_solgt.dato.split("-").reverse().join(".")}</small></dd></div>` : ""}</dl>` : ""}
    ${d ? `<p class="ce-fdom">Til udbudsprisen giver den <b class="${d.fortjeneste < 0 ? "neg" : "pos"}">${d.fortjeneste < 0 ? "−" : "+"}${ca(Math.abs(d.fortjeneste))}</b>, hvis du sætter den i stand selv og sælger. Overslag.</p>` : ""}
    <div class="ce-fk"><button type="button" class="btn" data-ce-vaelg="bolig">Regn på et køb</button><button type="button" class="btn sub" data-ce-vaelg="ejendomme">Jeg ejer den</button><button type="button" class="btn sub" data-ce-vaelg="byggesag">Jeg vil bygge</button></div>${fund.valg ? `<p class="muted">Åbner, så snart tallene er her.</p>` : ""}</section>`;
}
function tomHTML() {
  return `<div class="ce-tom">${fund ? "" : husSVG({ m2: 140, tilbyg: 30, titel: "Hus" })}<h2>Saml dine ejendomme her</h2><p>Skriv en adresse. Så henter Jarvis areal, grund, byggeret og naboernes priser og regner resten.</p>${soegHTML()}<div><button type="button" class="card" data-ce-ny="bolig">${ic("search", 22)}<b>Regn på et køb</b><small>Indsæt en annonce eller adresse</small></button><button type="button" class="card" data-ce-ny="byggesag">${ic("layers", 22)}<b>Start en byggesag</b><small>En adresse er nok</small></button><button type="button" class="card" data-ce-ny="ejendomme">${ic("building", 22)}<b>Tilføj en ejendom</b><small>Lån, udgifter og leje</small></button></div></div>`;
}
export function renderCenter(host) {
  saetAktiv(""); const L = alle(), P = L.filter((p) => p.fase !== "ude"); if (!L.length) { host.innerHTML = `<div class="ce">${tomHTML()}</div>`; host.onclick = klik; soeg(host, L); return; }
  const n = noegletal(L), V = vigtigst(L, ctxFor), cases = L.filter((p) => p.bolig && !p.ejendom && !["droppet", "koebt"].includes(p.bolig.status) && regnCase(p.bolig.case).deal).map((p) => p.bolig), regn = () => likviditet(L, ctxFor, undefined, { kapital: E().kapital || 0, koeb: cases.filter((x) => (E().koeb || []).includes(x.id)) }), q = regn(), K = kalender(L, ctxFor).filter((x) => x.dage >= 0), vis = flere ? V : V.slice(0, 4), g = n.vaerdi ? Math.round((n.gaeld / n.vaerdi) * 100) : 0;
  const bane = (f, navn, tom, ny) => { const X = P.filter((p) => p.fase === f); return `<div class="ce-bane"><div class="ce-h"><h3>${navn}</h3><button type="button" class="ce-plus" data-ce-ny="${ny}" aria-label="${tom}">${ic("plus", 16)}</button></div>${X.length ? X.map(kort).join("") : `<button type="button" class="ce-tomk" data-ce-ny="${ny}">${tom}</button>`}</div>`; };
  host.innerHTML = `<div class="ce"><div class="ejd-linje"></div>${soegHTML()}
    <section class="ce-top"><div class="ce-stor"><small>${n.antal ? `Friværdi i ${n.antal} ${n.antal === 1 ? "ejendom" : "ejendomme"}` : "Ejendomme"}</small><strong>${n.antal ? minus(n.friv) : `${P.length} i gang`}</strong>${n.vaerdi ? `<i class="ce-del" role="img" aria-label="Gæld ${g} procent af værdien"><i style="width:${Math.min(100, g)}%"></i></i><span><em>Gæld ${kk(n.gaeld)}</em><em>Værdi ${kk(n.vaerdi)}</em></span>` : ""}</div>
      <dl>${n.case_bedst != null ? `<div><dt>Bedste købscase</dt><dd class="${n.case_bedst < 0 ? "neg" : "pos"}">${n.case_bedst < 0 ? "−" : "+"}${ca(Math.abs(n.case_bedst))}</dd></div>` : ""}${n.sager ? `<div><dt>Mangler at betale i byggeri</dt><dd>${kk(n.byg_rest)}</dd></div>` : ""}${n.luft ? `<div><dt>Kan højst belånes med</dt><dd>${kk(n.luft)}</dd></div>` : ""}</dl></section>
    ${V.length ? `<section class="ce-vigtig"><div class="ce-h"><h3>Vigtigst nu</h3>${V.length > 4 ? `<button type="button" class="linkbtn" data-ce-flere>${flere ? "Vis færre" : `Vis alle ${V.length}`}</button>` : ""}</div><ol>${vis.map((x, i) => `<li><button type="button" class="t-${x.tone}" data-ce-v="${i}"><span class="ce-ic">${ic(x.ikon, 18)}</span><span><small>${esc(x.p.navn)}</small><b>${esc(x.tekst)}</b>${x.detalje ? `<em>${esc(x.detalje)}</em>` : ""}</span>${ic("chevright", 17)}</button></li>`).join("")}</ol></section>` : ""}
    <section class="ce-baner">${bane("koeb", "Køb", "Regn på et køb", "bolig")}${bane("byg", "Byggesag", "Start en byggesag", "byggesag")}${bane("ejer", "Drift", "Tilføj en ejendom", "ejendomme")}</section>
    <div class="ce-to">${q.tom && !cases.length ? "" : `<section class="card ce-penge" data-ce-penge>${pengeHTML(q, cases)}</section>`}
    ${K.length ? `<section class="card ce-kal"><h3>Kommende datoer</h3><ul>${K.slice(0, 7).map((x, i) => `<li><button type="button" data-ce-k="${i}"><time>${dag(x.dato)}<small>${x.dage === 0 ? "i dag" : `${x.dage} ${x.dage === 1 ? "dag" : "dage"}`}</small></time><span><b>${esc(x.tekst)}</b><small>${esc(x.p.navn)}</small></span></button></li>`).join("")}</ul></section>` : ""}</div>
    <div class="ce-bund"><button type="button" class="btn sub" data-ce-spoerg>${ic("chat", 17)} Spørg Jarvis om ejendommene</button></div></div>`;
  ejdLinje(host.querySelector(".ejd-linje"), "ejendomscenter", { onVaelg: (p) => p && aabn(p) });
  function aabn(p) { return gaaTil({ side: { koeb: "bolig", byg: "byggesag", ejer: "ejendomme", ude: p.ejendom ? "ejendomme" : "bolig" }[p.fase], id: p.fase === "byg" ? p.sager.find((s) => !s.afsluttet)?.id : p.ejendom?.id }, p); }
  const penge = () => { const el = host.querySelector("[data-ce-penge]"); if (!el) return; el.innerHTML = pengeHTML(regn(), cases); };
  host.oninput = (e) => {
    if ("ceSkrub" in e.target.dataset) {      // skub fingeren hen over grafen: kun tallene skiftes, så grebet ikke slippes
      const m = regn().mdr[+e.target.value]; valgtMd = m.md; const ny = document.createElement("div"); ny.innerHTML = pengeHTML(regn(), cases); const el = host.querySelector("[data-ce-penge]"); for (const k of [".ce-mdet", ".ce-mdr", ".ce-graf svg"]) el.querySelector(k).replaceWith(ny.querySelector(k)); e.target.setAttribute("aria-valuetext", `${mdF(m.md)} ${m.md.slice(0, 4)}`);
    }
  };
  host.onchange = (e) => { if ("ceKap" in e.target.dataset) { E().kapital = Math.max(0, num(e.target.value)) || 0; save("settings"); setTimeout(() => host.isConnected && penge(), 120); } };
  soeg(host, L);
  host.onclick = (e) => {
    const b = e.target.closest("button"); if (!b || b.closest(".ejd-linje")) return; const d = b.dataset;
    if (d.ce) return void aabn(findPost(L, d.ce)); if (d.ceV) { const x = vis[+d.ceV]; return void gaaTil(x, x.p); } if (d.ceK) { const x = K[+d.ceK]; return void gaaTil(x.maal, x.p); }
    if ("ceFlere" in d) { flere = !flere; return renderCenter(host); } if (d.ceKoeb) { const K = E().koeb || []; E().koeb = K.includes(d.ceKoeb) ? K.filter((x) => x !== d.ceKoeb) : [...K, d.ceKoeb]; save("settings"); penge(); return host.querySelector(`[data-ce-koeb="${CSS.escape(d.ceKoeb)}"]`)?.focus({ preventScroll: true }); }
    if ("ceSpoerg" in d) return spoerg("Giv mig overblik over mine ejendomme, og hvad jeg skal gøre først. (ejendom_overblik)"); klik(e);
  };
}
const tegnFund = (host) => { const el = host.querySelector("[data-ce-fund]"); if (el) el.innerHTML = fundHTML(); };
function soeg(host, L) {
  const f = host.querySelector("[data-ce-soeg]"), i = host.querySelector("#ceSoeg"); if (!f) return; attachAddressSuggest(i, { onPick: () => f.requestSubmit() });
  f.onsubmit = async (e) => {
    e.preventDefault(); const t = i.value.trim(), v = tolk(t, L); if (v.slags === "tom") return i.focus();
    if (v.slags === "kendt") return void (v.side ? aabnStation(v.side, v.p) : gaaTil({ side: { koeb: "bolig", byg: "byggesag", ejer: "ejendomme", ude: v.p.ejendom ? "ejendomme" : "bolig" }[v.p.fase], id: v.p.fase === "byg" ? v.p.sager.find((s) => !s.afsluttet)?.id : v.p.ejendom?.id }, v.p));
    if (v.slags === "spoerg") return spoerg(t);
    if (v.slags === "annonce") { i.value = ""; toast("Jarvis læser annoncen"); try { const B = await import("./bolig.js"); await B.analyzeProperty({ annonce: t, ny: true }, { api: { get: api }, isConnected, generate }); state.settings.boligMode = "case"; save("settings"); gaa("bolig"); } catch (err) { toast(err.message, 6000); } return; }
    i.value = ""; i.blur(); const mit = (fund = { adresse: t, x: null, fejl: "", i_gang: true, valg: null });
    if (!isConnected()) { mit.i_gang = false; mit.fejl = "Log ind under Konto, så henter Jarvis tallene. Du kan også gå videre uden."; return tegnFund(host); }
    tegnFund(host); try { mit.x = await hentData(t, api); mit.adresse = mit.x.adresse || t; } catch (err) { mit.fejl = err.message || "Serveren svarede ikke. Prøv igen."; } mit.i_gang = false;
    if (fund !== mit) return; if (mit.valg && host.isConnected && host.querySelector("[data-ce-fund]")) return brugFund(mit.valg); if (host.isConnected) tegnFund(host);
  };
}
/** Læg de fundne tal ind det valgte sted. Findes adressen allerede, åbnes den i stedet for at blive lavet igen. */
async function brugFund(valg) {
  const { x, adresse } = fund, L = alle(), p = L.find((q) => sammeEjd(q.adresse, adresse)); fund = null;
  if (valg === "byggesag") { const s = p?.sager.find((q) => !q.afsluttet), B = await import("./byggesag-ui.js"); if (s) B.aabnSag(s.id); else B.nySag({ adresse }); return gaa("byggesag"); }
  if (valg === "ejendomme") {
    const U = await import("./estates-ui.js"); let e = p?.ejendom; if (!e) { e = ejendomFraData(x || { adresse, felter: {}, kilder: {} }); state.estates = [...(state.estates || []), e]; save("estates"); toast("Lagt i Mine ejendomme. Tilføj lån og udgifter, så regner Jarvis resten.", 5000); } U.openEstate(e.id); return gaa("ejendomme");
  }
  if (!p?.bolig) { const c = x ? caseFraData(x) : { case: { adresse }, kilder: {} }; state.boligcases = gemCase(state.boligcases || [], c); if (!state.boligcases.some((q) => sammeEjd(q.adresse, adresse))) state.boligcases = [{ id: "bc_" + Date.now().toString(36), adresse, status: "overvejer", created: Date.now(), updatedAt: Date.now(), case: c.case, kilder: c.kilder, last: "" }, ...state.boligcases]; save("boligcases"); }
  const b = alle().find((q) => sammeEjd(q.adresse, adresse)); aabnCase(b.bolig); saetAktiv(b.key); gaa("bolig");
}
async function klik(e) {
  const b = e.target.closest("button"); if (b && "ceLuk" in b.dataset) { fund = null; const h = b.closest(".ce"); return tegnFund(h); }
  if (b?.dataset.ceVaelg) { if (fund?.i_gang) { fund.valg = b.dataset.ceVaelg; return tegnFund(b.closest(".ce")); } return brugFund(b.dataset.ceVaelg); }
  const k = e.target.closest("[data-ce-ny]")?.dataset.ceNy; if (!k) return;
  if (k === "byggesag") (await import("./byggesag-ui.js")).nySag({}); if (k === "bolig") nyCase(); if (k === "ejendomme") saetAktiv(""); gaa(k);
}
