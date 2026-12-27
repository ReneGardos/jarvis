// Ejendomslinjen øverst på Bolig & marked, Byggesag og Mine ejendomme: vælg en ejendom, og se den hele vejen fra køb til drift.
import { esc, save, state, toast } from "./core.js";
import { ic } from "./icons.js";
import { ansoegningsTjek } from "./ansoegning.js";
import { FASE_TXT, ejendomFraCase, findPost, gemCase, kortNavn, naesteSkridt, regnCase, sagFraCase, samlede, sammeEjd } from "./ejd.js";
import { normSag, sagStatus } from "./byggesag.js";

const E = () => (state.settings.ejd ||= {});
export const gaa = (side) => dispatchEvent(new CustomEvent("jarvis:go", { detail: side }));
export const spoerg = (tekst) => dispatchEvent(new CustomEvent("jarvis:ask", { detail: tekst }));
export const kr = (n) => (Math.round(Number(n) || 0)).toLocaleString("da-DK") + " kr";
export const kk = (n) => { const v = Math.round(Number(n) || 0); return Math.abs(v) >= 1e6 ? `${(v / 1e6).toFixed(2).replace(".", ",")} mio` : v.toLocaleString("da-DK") + " kr"; };
export const pct = (n) => `${String(n).replace(".", ",").replace("-", "−")} %`;

/** Kort beløb til små felter: 18.700 → "19.000 kr", 1.240.000 → "1,24 mio". */
export const ca = (n) => { const v = Math.round((Number(n) || 0) / 1000) * 1000; return kk(v); };
export const FLUEBEN = `<svg class="tegn" viewBox="0 0 16 16" width="15" height="15" aria-hidden="true"><path d="M3.2 8.6l3.1 3.1 6.5-7.2" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
/** Mappen til banken: lægges i Dokumenter og åbnes, så den kan rettes, printes eller gemmes som PDF. */
export async function lavBankmappe(adresse) {
  const p = alle().find((x) => sammeEjd(x.adresse, adresse)); if (!p) return toast("Skriv en adresse på casen først"); const [B, D] = await Promise.all([import("./ejd-bank.js"), import("./docs-ui.js")]), s = p.sager.find((x) => !x.afsluttet);
  const d = D.saveDoc(B.bankmappe(p, { estates: state.estates || [], ctx: s ? ctxFor(p, s) : {}, navn: state.settings.profile?.navn || "" })); D.openDoc(d.id);
}
/** Gem den åbne købscase i listen, så den ikke forsvinder, når der kommer en ny. */
export function husk() { const f = state.boligcases || [], n = gemCase(f, state.settings.bolig || {}); if (n !== f) { state.boligcases = n; save("boligcases"); } return n; }

/** Tegning og ejendomsdata til en sag. Kontrollen af tegningen gemmes i sagen, så den også kan ses, når en anden tegning er åben. */
export function ctxFor(p, sag) {
  const m = p?.tegning?.model; let tjek = null;
  if (m) { try { tjek = ansoegningsTjek(m).map((q) => ({ id: q.id, gruppe: q.gruppe, level: q.level, title: q.title, text: q.text })); } catch (e) { console.warn("byggesag: tegningens kontrol", e); } }
  return { dossier: p?.mappe || null, model: m || null, tjek: tjek || sag?.snap?.tjek || [] };
}
export const alle = () => { husk(); return samlede(state); };
export const aktivNoegle = () => E().aktiv || "";
export const aktiv = (L = alle()) => (E().aktiv ? findPost(L, E().aktiv) : null);
export function saetAktiv(key) { if ((E().aktiv || "") === (key || "")) return; E().aktiv = key || ""; save("settings"); }

/** Læg en case ind som den åbne i Bolig & marked. */
export function aabnCase(x) {
  husk(); const b = (state.settings.bolig ||= {}); Object.assign(b, { case: JSON.parse(JSON.stringify(x.case || {})), kilder: { ...(x.kilder || {}) }, last: x.last || "", adresse: x.adresse }); if (!sammeEjd(b.lastLookup?.adresse?.adresse || b.lastLookup?.adresse, x.adresse)) b.lastLookup = null;
  state.settings.boligMode = "case"; save("settings");
}
/** Tom købscase. Den gamle ligger i listen. */
export function nyCase() { husk(); Object.assign((state.settings.bolig ||= {}), { case: {}, kilder: {}, last: "", adresse: "", lastLookup: null, vist: "" }); state.settings.boligMode = "case"; save("settings"); saetAktiv(""); }
export function gemSag(sag) { const s = { ...normSag(sag), updatedAt: Date.now() }, L = state.byggesager || []; state.byggesager = L.some((x) => x.id === s.id) ? L.map((x) => (x.id === s.id ? s : x)) : [s, ...L]; save("byggesager"); return s; }
export function saetCaseStatus(id, status) { state.boligcases = (state.boligcases || []).map((x) => (x.id === id ? { ...x, status, updatedAt: Date.now() } : x)); save("boligcases"); }

/** Gå til en station for ejendommen. Findes den ikke endnu, oprettes den ud fra det, der er. */
export async function aabnStation(station, p) {
  if (!p) return gaa(station === "tegning" ? "tegning" : station);
  saetAktiv(p.key);
  if (station === "bolig") {
    if (p.bolig) aabnCase(p.bolig);
    else { husk(); const e = p.ejendom || {}; Object.assign((state.settings.bolig ||= {}), { adresse: p.adresse, case: { adresse: p.adresse, boligareal: e.boligareal || undefined, grund: e.grund || undefined }, kilder: {}, last: "", lastLookup: null }); state.settings.boligMode = "case"; save("settings"); }
    return gaa("bolig");
  }
  if (station === "ejendomme") {
    const U = await import("./estates-ui.js");
    if (p.ejendom) { U.openEstate(p.ejendom.id); return gaa("ejendomme"); }
    if (!p.bolig) return void toast("Den står ikke i Mine ejendomme endnu");
    if (!confirm(`Er ${kortNavn(p.adresse)} købt? Så lægger Jarvis den i Mine ejendomme med tallene fra købscasen.`)) return;
    return koebt(p.bolig);
  }
  if (station === "byggesag") {
    const B = await import("./byggesag-ui.js"), sag = p.sager.find((x) => !x.afsluttet) || p.sager[0];
    if (sag) B.aabnSag(sag.id); else B.nySag({ adresse: p.adresse, ...(p.bolig ? { arbejde: sagFraCase(p.bolig).arbejde, m2: sagFraCase(p.bolig).m2 } : {}) });
    return gaa("byggesag");
  }
  if (station === "tegning") {
    if (p.tegning) { if (!p.tegning.aktiv) { state.settings.cadModel = p.tegning.model; state.settings.cadProjectId = p.tegning.id; save("settings"); } return gaa("tegning"); }
    spoerg(`Lav en plantegning af huset på ${p.adresse}`);
  }
}
/** Casen er købt: opret ejendommen og åbn den. */
export async function koebt(x) {
  const U = await import("./estates-ui.js"), findes = (state.estates || []).find((e) => sammeEjd(e.adresse || e.navn, x.adresse)), d = new Date(), z = (n) => String(n).padStart(2, "0");
  const e = findes || ejendomFraCase(x, `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`);
  if (!findes) { state.estates = [...(state.estates || []), e]; save("estates"); }
  saetCaseStatus(x.id, "koebt"); U.openEstate(e.id); gaa("ejendomme"); toast(findes ? "Den stod allerede i Mine ejendomme" : `${e.navn} er lagt i Mine ejendomme. Ret lån og dato, når du kender dem.`, 5000);
}
export function gaaTil(n, p) { if (p) saetAktiv(p.key); if (n.side === "ejendomme") return import("./estates-ui.js").then((U) => { U.openEstate(n.id, n.fane || "overblik"); gaa("ejendomme"); }); if (n.side === "byggesag") return import("./byggesag-ui.js").then((B) => { B.aabnSag(n.id, n.fane || "overblik"); saetAktiv(p?.key || ""); gaa("byggesag"); }); return aabnStation(n.side, p); }

const STATIONER = [["bolig", "Køb", "search"], ["tegning", "Tegning", "cube"], ["byggesag", "Byggesag", "layers"], ["ejendomme", "Drift", "building"]];
/** Hvad står der på hver station for ejendommen? */
export function stationer(p) {
  const r = p.bolig ? regnCase(p.bolig.case) : null, sag = p.sager.find((x) => !x.afsluttet) || p.sager[0], st = sag ? sagStatus(sag, ctxFor(p, sag)) : null;
  return { bolig: { har: !!r?.deal || !!p.ejendom, tekst: p.ejendom && !r?.deal ? "Købt" : !p.bolig ? "Ingen case" : r.deal ? `${r.deal.fortjeneste < 0 ? "−" : "+"}${ca(Math.abs(r.deal.fortjeneste))}` : "Mangler tal" }, tegning: { har: !!p.tegning, tekst: p.tegning ? "Tegnet" : "Ikke tegnet" },
    byggesag: { har: !!sag, tekst: st ? (st.faerdig ? "Færdig" : st.faseNavn) : "Start en sag" }, ejendomme: { har: !!p.ejendom, tekst: p.ejendom ? (p.ejendom.status === "solgt" ? "Solgt" : "I drift") : "Ikke købt" } };
}

/** Tegn linjen i `el`. side = den side, vi står på. onVaelg kaldes, når en anden ejendom vælges (siden tegner sig selv om). */
export function ejdLinje(el, side, { onVaelg } = {}) {
  if (!el) return; const L = alle();
  if (!L.length) { el.innerHTML = ""; el.hidden = true; return; } el.hidden = false;
  const a = aktiv(L), n = a ? naesteSkridt(a, ctxFor) : null, S = a ? stationer(a) : null;
  el.innerHTML = `<div class="ejd-chips" role="listbox" aria-label="Vælg ejendom"><button type="button" class="ejd-chip alle" role="option" aria-selected="${!a && side === "ejendomscenter"}" data-ejd="">${ic("grid", 15)} Overblik</button>${L.slice(0, 30).map((p) => `<button type="button" class="ejd-chip f-${p.fase}" role="option" aria-selected="${p === a}" data-ejd="${esc(p.key)}"><i aria-hidden="true"></i>${esc(p.navn)}<small>${FASE_TXT[p.fase]}</small></button>`).join("")}</div>
    ${a ? `<div class="ejd-spor" role="group" aria-label="${esc(a.navn)} fra køb til drift">${STATIONER.map(([k, navn, ikon]) => `<button type="button" class="ejd-st${S[k].har ? " har" : ""}" data-ejd-st="${k}" ${k === side ? 'aria-current="page"' : ""}><span class="ejd-ic">${ic(ikon, 18)}</span><b>${navn}</b><small>${esc(S[k].tekst)}</small></button>`).join("")}</div>
      <button type="button" class="ejd-naeste t-${n.tone}" data-ejd-naeste><span><small>Næste skridt for ${esc(a.navn)}</small><b>${esc(n.tekst)}</b>${n.detalje ? `<em>${esc(n.detalje)}</em>` : ""}</span>${ic("chevright", 18)}</button>` : ""}`;
  el.onclick = (ev) => {
    const c = ev.target.closest("[data-ejd]"), s = ev.target.closest("[data-ejd-st]");
    if (c) { const p = findPost(L, c.dataset.ejd); saetAktiv(p?.key || ""); if (!p) return gaa("ejendomscenter"); return onVaelg ? onVaelg(p) : ejdLinje(el, side); }
    if (s) return void aabnStation(s.dataset.ejdSt, a);
    if (ev.target.closest("[data-ejd-naeste]")) gaaTil(n, a);
  };
  const v = el.querySelector('.ejd-chip[aria-selected="true"]'), r = el.querySelector(".ejd-chips"); if (v && r) r.scrollLeft = Math.max(0, v.offsetLeft - 60);
}
