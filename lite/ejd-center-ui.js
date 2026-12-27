// Ejendomscenteret: alle ejendomme samlet. Hvad er vigtigst nu, hvor er hver ejendom, og hvad sker der med pengene det næste år?
import { esc, state } from "./core.js";
import { ic } from "./icons.js";
import { findPost, naesteSkridt, regnCase } from "./ejd.js";
import { kalender, likviditet, noegletal, vigtigst } from "./ejd-plan.js";
import { alle, ca, ctxFor, ejdLinje, gaa, gaaTil, kk, kr, nyCase, pct, saetAktiv, spoerg } from "./ejd-ui.js";
import { husFor, husSVG } from "./ejd-hus.js";
import { estateSummary } from "./estates.js";
import { normSag, sagStatus } from "./byggesag.js";

const MDR = ["jan", "feb", "mar", "apr", "maj", "jun", "jul", "aug", "sep", "okt", "nov", "dec"], FULD = ["januar", "februar", "marts", "april", "maj", "juni", "juli", "august", "september", "oktober", "november", "december"];
const mdN = (m) => MDR[+m.slice(5, 7) - 1], mdF = (m) => FULD[+m.slice(5, 7) - 1], dag = (d) => `${+d.slice(8, 10)}. ${mdN(d)}`;
const minus = (v) => `${v < 0 ? "−" : ""}${kk(Math.abs(v))}`;
let flere = false, valgtMd = null;

function kort(p) {
  const n = naesteSkridt(p, ctxFor), sag = p.sager.find((s) => !s.afsluttet); let tal = "", under = "", t = "", pctv = null;
  if (p.fase === "byg" && sag) { const st = sagStatus(sag, ctxFor(p, normSag(sag))); tal = `${st.pct} %`; under = st.faseNavn; pctv = st.pct; }
  else if (p.fase === "ejer") { const r = estateSummary(p.ejendom); tal = kk(r.friv); under = "friværdi"; }
  else if (p.bolig) { const D = regnCase(p.bolig.case).deal; if (D) { tal = `${D.fortjeneste < 0 ? "−" : "+"}${ca(Math.abs(D.fortjeneste))}`; under = `${pct(D.margin)} margin`; t = D.fortjeneste < 0 ? "neg" : D.margin >= 15 ? "pos" : ""; } else { tal = "–"; under = "mangler tal"; } }
  return `<button type="button" class="ce-kort f-${p.fase}" data-ce="${esc(p.key)}">${husFor(p)}<span class="ce-kt"><b>${esc(p.navn)}</b><small>${esc(p.adresse.split(",").slice(1).join(",").trim() || "")}</small></span><span class="ce-tal"><b class="${t}">${tal}</b><small>${esc(under)}</small></span>${pctv != null ? `<i class="ce-bar"><i style="width:${pctv}%"></i></i>` : ""}<em class="t-${n.tone}">${esc(n.tekst)}</em></button>`;
}
/** Likviditet: søjler for måneden og en linje for det, der er samlet sket. */
function pengeHTML(q) {
  const M = q.mdr, W = 720, H = 190, top = Math.max(1, ...M.map((m) => Math.max(m.ind, m.netto, m.sum))), bund = Math.min(0, ...M.map((m) => Math.min(-(m.drift + m.laan + m.byg), m.sum))), sp = top - bund, y = (v) => 8 + ((top - v) / sp) * (H - 16), b = W / M.length, v = M.find((m) => m.md === valgtMd) || M[0], r = (k, x, y1, y2, w) => (y2 - y1 > 0.3 ? `<rect class="${k}" x="${x.toFixed(1)}" y="${y1.toFixed(1)}" width="${w.toFixed(1)}" height="${(y2 - y1).toFixed(1)}" rx="2"/>` : "");
  const s = M.map((m, i) => { const x = i * b + b * 0.2, w = b * 0.6; let u = 0; const ned = [["laan", m.laan], ["drift", m.drift], ["byg", m.byg]].map(([k, q2]) => { const a = y(-u); u += q2; return r(k, x, a, y(-u), w); }).join(""); return `<g class="${m === v ? "paa" : ""}"><rect class="felt" x="${i * b}" y="0" width="${b}" height="${H}"/>${r("ind", x, y(m.ind), y(0), w)}${ned}</g>`; }).join("");
  const linje = M.map((m, i) => `${(i * b + b / 2).toFixed(1)},${y(m.sum).toFixed(1)}`).join(" ");
  return `<section class="card ce-penge"><div class="ce-h"><h3>Pengene det næste år</h3></div><p>${q.lavest ? `Du skal have ca. <b>${kr(-q.lavest.kr)}</b> til rådighed. Det er lavest i ${mdF(q.lavest.md)}.` : `Ejendommene betaler for sig selv. Efter et år er der ca. <b>${kr(q.slut)}</b> tilovers.`}</p>
    <div class="ce-graf"><svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Penge ind og ud pr. måned">${s}<line class="nul" x1="0" x2="${W}" y1="${y(0).toFixed(1)}" y2="${y(0).toFixed(1)}"/><polyline class="sum" points="${linje}"/></svg>${q.lavest ? `<b class="ce-lav" style="top:${Math.min(H - 34, y(q.lavest.kr) - 26).toFixed(0)}px;${M.findIndex((m) => m.md === q.lavest.md) > 5 ? "right:4px" : "left:4px"}">${minus(q.lavest.kr)}</b>` : ""}<div class="ce-mdr">${M.map((m) => `<button type="button" data-ce-md="${m.md}" aria-pressed="${m === v}" aria-label="${mdF(m.md)}">${mdN(m.md)}</button>`).join("")}</div></div>
    <div class="ce-mdet"><b>${mdF(v.md)[0].toUpperCase() + mdF(v.md).slice(1)} ${v.md.slice(0, 4)}</b><ul>${[["ind", "Leje ind", v.ind], ["laan", "Lån", -v.laan], ["drift", "Drift", -v.drift], ["byg", "Byggeri og opgaver", -v.byg]].filter((x) => x[2]).map(([k, n, t]) => `<li><i class="${k}"></i>${n}<b>${t > 0 ? "+" : "−"}${kr(Math.abs(t))}</b></li>`).join("") || `<li class="muted">Ingen poster</li>`}<li class="sum"><i class="sumi"></i>Samlet siden nu<b class="${v.sum < 0 ? "neg" : ""}">${v.sum < 0 ? "−" : "+"}${kr(Math.abs(v.sum))}</b></li></ul></div>
    <p class="muted es-small">Ud fra det, der står i Mine ejendomme og Byggesag. Byggeriet er fordelt jævnt over byggetiden. Løn, skat og lån til byggeriet er ikke med.</p></section>`;
}
function tomHTML() {
  return `<div class="ce-tom">${husSVG({ m2: 140, tilbyg: 30, titel: "Hus" })}<h2>Saml dine ejendomme her</h2><p>Start med det, du har. Jarvis regner, holder øje med frister og lader tallene følge ejendommen hele vejen.</p><div><button type="button" class="card" data-ce-ny="bolig">${ic("search", 22)}<b>Regn på et køb</b><small>Indsæt en annonce eller adresse</small></button><button type="button" class="card" data-ce-ny="byggesag">${ic("layers", 22)}<b>Start en byggesag</b><small>En adresse er nok</small></button><button type="button" class="card" data-ce-ny="ejendomme">${ic("building", 22)}<b>Tilføj en ejendom</b><small>Lån, udgifter og leje</small></button></div></div>`;
}
export function renderCenter(host) {
  saetAktiv(""); const L = alle(), P = L.filter((p) => p.fase !== "ude"); if (!L.length) { host.innerHTML = `<div class="ce">${tomHTML()}</div>`; host.onclick = klik; return; }
  const n = noegletal(L), V = vigtigst(L, ctxFor), q = likviditet(L, ctxFor), K = kalender(L, ctxFor).filter((x) => x.dage >= 0), vis = flere ? V : V.slice(0, 4), g = n.vaerdi ? Math.round((n.gaeld / n.vaerdi) * 100) : 0;
  const bane = (f, navn, tom, ny) => { const X = P.filter((p) => p.fase === f); return `<div class="ce-bane"><div class="ce-h"><h3>${navn}</h3><button type="button" class="ce-plus" data-ce-ny="${ny}" aria-label="${tom}">${ic("plus", 16)}</button></div>${X.length ? X.map(kort).join("") : `<button type="button" class="ce-tomk" data-ce-ny="${ny}">${tom}</button>`}</div>`; };
  host.innerHTML = `<div class="ce"><div class="ejd-linje"></div>
    <section class="ce-top"><div class="ce-stor"><small>${n.antal ? `Friværdi i ${n.antal} ${n.antal === 1 ? "ejendom" : "ejendomme"}` : "Ejendomme"}</small><strong>${n.antal ? minus(n.friv) : `${P.length} i gang`}</strong>${n.vaerdi ? `<i class="ce-del" role="img" aria-label="Gæld ${g} procent af værdien"><i style="width:${Math.min(100, g)}%"></i></i><span><em>Gæld ${kk(n.gaeld)}</em><em>Værdi ${kk(n.vaerdi)}</em></span>` : ""}</div>
      <dl>${n.case_bedst != null ? `<div><dt>Bedste købscase</dt><dd class="${n.case_bedst < 0 ? "neg" : "pos"}">${n.case_bedst < 0 ? "−" : "+"}${ca(Math.abs(n.case_bedst))}</dd></div>` : ""}${n.sager ? `<div><dt>Mangler at betale i byggeri</dt><dd>${kk(n.byg_rest)}</dd></div>` : ""}${n.luft ? `<div><dt>Kan højst belånes med</dt><dd>${kk(n.luft)}</dd></div>` : ""}</dl></section>
    ${V.length ? `<section class="ce-vigtig"><div class="ce-h"><h3>Vigtigst nu</h3>${V.length > 4 ? `<button type="button" class="linkbtn" data-ce-flere>${flere ? "Vis færre" : `Vis alle ${V.length}`}</button>` : ""}</div><ol>${vis.map((x, i) => `<li><button type="button" class="t-${x.tone}" data-ce-v="${i}"><span class="ce-ic">${ic(x.ikon, 18)}</span><span><small>${esc(x.p.navn)}</small><b>${esc(x.tekst)}</b>${x.detalje ? `<em>${esc(x.detalje)}</em>` : ""}</span>${ic("chevright", 17)}</button></li>`).join("")}</ol></section>` : ""}
    <section class="ce-baner">${bane("koeb", "Køb", "Regn på et køb", "bolig")}${bane("byg", "Byggesag", "Start en byggesag", "byggesag")}${bane("ejer", "Drift", "Tilføj en ejendom", "ejendomme")}</section>
    <div class="ce-to">${q.tom ? "" : pengeHTML(q)}
    ${K.length ? `<section class="card ce-kal"><h3>Kommende datoer</h3><ul>${K.slice(0, 7).map((x, i) => `<li><button type="button" data-ce-k="${i}"><time>${dag(x.dato)}<small>${x.dage === 0 ? "i dag" : `${x.dage} ${x.dage === 1 ? "dag" : "dage"}`}</small></time><span><b>${esc(x.tekst)}</b><small>${esc(x.p.navn)}</small></span></button></li>`).join("")}</ul></section>` : ""}</div>
    <div class="ce-bund"><button type="button" class="btn sub" data-ce-spoerg>${ic("chat", 17)} Spørg Jarvis om ejendommene</button></div></div>`;
  ejdLinje(host.querySelector(".ejd-linje"), "ejendomscenter", { onVaelg: (p) => p && aabn(p) });
  function aabn(p) { return gaaTil({ side: { koeb: "bolig", byg: "byggesag", ejer: "ejendomme", ude: p.ejendom ? "ejendomme" : "bolig" }[p.fase], id: p.fase === "byg" ? p.sager.find((s) => !s.afsluttet)?.id : p.ejendom?.id }, p); }
  host.onclick = (e) => {
    const b = e.target.closest("button"); if (!b || b.closest(".ejd-linje")) return; const d = b.dataset;
    if (d.ce) return void aabn(findPost(L, d.ce)); if (d.ceV) { const x = vis[+d.ceV]; return void gaaTil(x, x.p); } if (d.ceK) { const x = K[+d.ceK]; return void gaaTil(x.maal, x.p); }
    if ("ceFlere" in d) { flere = !flere; return renderCenter(host); } if (d.ceMd) { valgtMd = d.ceMd; const y = scrollY; renderCenter(host); scrollTo(0, y); return host.querySelector(`[data-ce-md="${d.ceMd}"]`)?.focus({ preventScroll: true }); }
    if ("ceSpoerg" in d) return spoerg("Giv mig overblik over mine ejendomme, og hvad jeg skal gøre først. (ejendom_overblik)"); klik(e);
  };
}
async function klik(e) {
  const k = e.target.closest("[data-ce-ny]")?.dataset.ceNy; if (!k) return;
  if (k === "byggesag") (await import("./byggesag-ui.js")).nySag({}); if (k === "bolig") nyCase(); if (k === "ejendomme") saetAktiv(""); gaa(k);
}
