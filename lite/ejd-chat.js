// Chatten → Byggesag og ejendomme på tværs. Siderne og chatten bruger de samme data, så begge er opdateret med det samme.
import { esc, state } from "./core.js";
import { num } from "./estates.js";
import { ARBEJDER, budgetStatus, iDag, logfoer, normSag, saetDato, saetKrav, sagStatus, sagTekst, startBudget, tidsplan } from "./byggesag.js";
import { adrKey, FASE_TXT, kortNavn, naesteSkridt, samletTekst, sammeEjd } from "./ejd.js";
import { alle, ctxFor, gaaTil, gemSag, kk, saetAktiv } from "./ejd-ui.js";

const kort = (titel, under, krop, knap = "") => `<div class="ec"><div class="ec-h"><b>${esc(titel)}</b>${under ? `<span>${esc(under)}</span>` : ""}</div>${krop}${knap ? `<div class="ec-acts">${knap}</div>` : ""}</div>`;
const aabn = (s) => `<button type="button" class="btn sub sm" data-ejd-chat="sag:${esc(s.id)}">Åbn byggesagen</button>`;
const post = (s) => alle().find((p) => p.sager.some((x) => x.id === s.id));
function find(q) {
  const L = (state.byggesager || []).map((x) => normSag(x)), aabne = L.filter((x) => !x.afsluttet), t = String(q || "").toLowerCase().trim();
  if (!t) return aabne.length === 1 ? aabne[0] : null;
  return L.find((x) => x.id === q) || L.find((x) => sammeEjd(x.adresse, q)) || L.find((x) => `${x.adresse} ${x.navn}`.toLowerCase().includes(t)) || null;
}
export function sagKort(s) {
  const c = ctxFor(post(s), s), st = sagStatus(s, c), b = budgetStatus(s), pl = tidsplan(s, c);
  return kort(kortNavn(s.adresse) || s.navn, `${ARBEJDER[s.arbejde]}${s.m2 ? `, ${Math.round(s.m2)} m²` : ""}`, `<div class="bs-mini">${st.faser.map((f) => `<i class="${f.status}${f.bad ? " bad" : ""}" title="${esc(f.navn)}"></i>`).join("")}</div>
    <div class="ec-kpis"><div class="big"><b>${st.pct} %</b><small>${esc(st.faseNavn)}</small></div>${b.budget ? `<div><b>${kk(b.ventet)}</b><small>Ender på</small></div>` : ""}${st.faerdig ? "" : `<div><b>${pl.slut.split("-").reverse().join("/")}</b><small>Ventet færdig (skøn)</small></div>`}</div>
    ${st.naeste ? `<p><b>Næste skridt:</b> ${esc(st.naeste.titel)}. ${esc(st.naeste.tekst)}</p>` : ""}${pl.frister.length ? `<ul class="ec-list">${pl.frister.map((f) => `<li><span>${esc(f.tekst)}</span><b>${f.dato.split("-").reverse().join("/")}</b></li>`).join("")}</ul>` : ""}`, aabn(s));
}
export function sagStatusChat(a = {}) {
  const L = (state.byggesager || []).map((x) => normSag(x)); if (!L.length) return { ok: true, text: "Der er ingen byggesager endnu. Opret en med byggesag_opdater (handling opret)." };
  const s = find(a.adresse || a.sag); if (s) return { ok: true, lead: "", text: sagTekst(s, ctxFor(post(s), s)), html: sagKort(s) };
  if (a.adresse) return { ok: false, text: `Jeg fandt ingen byggesag for "${a.adresse}". Der er: ${L.map((x) => x.adresse || x.navn).join("; ")}.` };
  const aabne = L.filter((x) => !x.afsluttet); return { ok: true, lead: "", text: aabne.map((x) => sagTekst(x, ctxFor(post(x), x))).join("\n\n") || "Alle byggesager er afsluttet.", html: aabne.slice(0, 4).map(sagKort).join("") };
}
const DATO = { indsendt: "indsendt", tilladelse: "tilladelse", paabegyndt: "paabegyndt", begyndt: "paabegyndt", faerdigmeldt: "faerdigmeldt", ibrug: "ibrug" };
export function sagOpdater(a = {}) {
  const h = String(a.handling || "").toLowerCase(), dato = /^\d{4}-\d{2}-\d{2}$/.test(a.dato || "") ? a.dato : iDag();
  try {
    if (h === "opret") {
      if (!adrKey(a.adresse)) return { ok: false, text: "Hvilken adresse gælder byggesagen? Skriv vej og husnummer." };
      const har = find(a.adresse); if (har && !har.afsluttet) return { ok: true, lead: "", text: `Der er allerede en åben sag. ${sagTekst(har)}`, html: sagKort(har) };
      const s = gemSag(logfoer({ adresse: a.adresse, arbejde: ARBEJDER[a.arbejde] ? a.arbejde : "tilbyg", m2: a.m2, sekundaer_m2: a.sekundaer_m2, baerende: a.baerende, beskrivelse: a.tekst }, "Oprettet fra chatten"));
      return { ok: true, lead: "Byggesagen er oprettet.", text: sagTekst(s, ctxFor(post(s), s)), html: sagKort(s) };
    }
    const s = find(a.adresse || a.sag); if (!s) return { ok: false, text: "Hvilken byggesag? Skriv adressen." };
    let n;
    if (DATO[h]) n = saetDato(s, DATO[h], dato);
    else if (h === "note") { if (!a.tekst) return { ok: false, text: "Hvad skal der stå i loggen?" }; n = logfoer(s, a.tekst); }
    else if (h === "klaret") {
      const t = String(a.tekst || "").toLowerCase(), k = sagStatus(s, ctxFor(post(s), s)).krav.find((x) => x.status !== "ok" && !x.dato && t && x.titel.toLowerCase().includes(t)); if (!k) return { ok: false, text: `Hvilket punkt? De åbne er: ${sagStatus(s, ctxFor(post(s), s)).krav.filter((x) => x.status !== "ok").map((x) => x.titel).join("; ")}.` };
      if (k.status === "bad") return { ok: false, text: `"${k.titel}" er en fejl i tegningen og kan ikke krydses af: ${k.tekst}` }; n = saetKrav(s, k.id, true);
    } else if (h === "udgift" || h === "budget") {
      const v = num(a.beloeb); if (!v) return { ok: false, text: "Hvor stort er beløbet?" }; const felt = h === "udgift" ? "brugt" : "budget", navn = String(a.tekst || "Andet"), B = s.budget.length ? s.budget : startBudget(s), i = B.findIndex((x) => x.tekst.toLowerCase().includes(navn.toLowerCase()));
      n = logfoer({ ...s, budget: i >= 0 ? B.map((x, k) => (k === i ? { ...x, [felt]: h === "udgift" ? num(x.brugt) + v : v } : x)) : [...B, { tekst: navn, budget: 0, brugt: 0, [felt]: v }] }, `${h === "udgift" ? "Udgift" : "Budget"}: ${navn} ${Math.round(v).toLocaleString("da-DK")} kr`);
    } else return { ok: false, text: "Ukendt handling. Brug opret, indsendt, tilladelse, paabegyndt, faerdigmeldt, ibrug, klaret, udgift, budget eller note." };
    n = gemSag(n); return { ok: true, lead: "Byggesagen er opdateret.", text: sagTekst(n, ctxFor(post(n), n)), html: sagKort(n) };
  } catch (e) { return { ok: false, text: e.message }; }
}
export function overblikChat() {
  const L = alle(), c = (p, s) => ctxFor(p, s); if (!L.length) return { ok: true, text: samletTekst(state, c) };
  return { ok: true, lead: "", text: samletTekst(state, c), html: kort("Alle ejendomme", `${L.length} fra køb til drift`, `<div class="ec-rows">${L.slice(0, 12).map((p) => { const n = naesteSkridt(p, c); return `<button type="button" class="ec-row" data-ejd-chat="post:${esc(p.key)}"><span><b>${esc(p.navn)}</b><small>${esc(n.tekst)}</small></span><b>${FASE_TXT[p.fase]}</b></button>`; }).join("")}</div>`) };
}
export async function klik(b) {
  const [k, ...r] = b.dataset.ejdChat.split(":"), id = r.join(":");
  if (k === "sag") { (await import("./byggesag-ui.js")).aabnSag(id); return dispatchEvent(new CustomEvent("jarvis:go", { detail: "byggesag" })); }
  const p = alle().find((x) => x.key === id); if (p) { saetAktiv(p.key); await gaaTil(naesteSkridt(p, (q, s) => ctxFor(q, s)), p); }
}
