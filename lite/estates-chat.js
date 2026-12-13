// Chatten → Mine ejendomme: tilføj ejendomme og poster, og giv overblik. Alt gemmes lokalt og synkroniseres.
import { esc, save, state } from "./core.js";
import { CATS, TYPES, addItem, taxPortfolio, taxYear, estateSummary, findEstate, normalizeEstate, num, portfolio, saleCalc, setPayment, setValue, yearReport } from "./estates.js";

const kr = (n) => (Math.round(Number(n) || 0)).toLocaleString("da-DK") + " kr";
const list = () => (state.estates ||= []);
const put = (e) => { const i = list().findIndex((x) => x.id === e.id); if (i < 0) state.estates = [...list(), e]; else state.estates[i] = e; save("estates"); };
const goBtn = `<button type="button" class="btn sub sm" data-go-page="ejendomme">Åbn Mine ejendomme</button>`;

export function overviewHtml(e) {
  if (e) {
    const r = estateSummary(e);
    return `<div class="bl-kpis"><div><b>${kr(r.vaerdi)}</b><small>Værdi</small></div><div><b>${kr(r.gaeld)}</b><small>Gæld</small></div>
      <div><b>${kr(r.udgiftMd)}</b><small>Udgifter pr. md</small></div>${r.lejeAar ? `<div><b>${kr(r.cashflowMd)}</b><small>Cashflow pr. md</small></div>` : ""}</div>
      ${r.advarsler.length ? `<ul style="font-size:13px">${r.advarsler.map((a) => `<li>${esc(a)}</li>`).join("")}</ul>` : ""}${goBtn}`;
  }
  const P = portfolio(list());
  return `<div class="bl-kpis"><div><b>${P.antal}</b><small>ejendomme</small></div><div><b>${kr(P.vaerdi)}</b><small>Samlet værdi</small></div>
      <div><b>${kr(P.friv)}</b><small>Friværdi</small></div><div><b>${kr(P.udgiftMd)}</b><small>Udgifter pr. md</small></div><div><b>${kr(P.cashflowMd)}</b><small>Cashflow pr. md</small></div></div>
    ${P.frister.length ? `<p style="font-size:13px"><b>Næste frister:</b> ${P.frister.slice(0, 4).map((f) => `${esc(f.dato)} ${esc(f.ejendom)} – ${esc(f.tekst)}`).join(" · ")}</p>` : ""}
    ${P.advarsler.length ? `<ul style="font-size:13px">${P.advarsler.slice(0, 5).map((a) => `<li><b>${esc(a.ejendom)}:</b> ${esc(a.tekst)}</li>`).join("")}</ul>` : ""}${goBtn}`;
}

export function estateAdd(a) {
  const navn = String(a.navn || a.adresse || "").trim();
  if (!navn) return { ok: false, text: "Hvad hedder ejendommen, eller hvad er adressen?" };
  if (findEstate(list(), a.adresse || navn) && !a.ny) return { ok: false, text: `${navn} findes allerede – brug estate_update til at ændre den.` };
  let e = normalizeEstate({ ...a, navn, vaerdi_dato: a.vaerdi ? new Date().toISOString().slice(0, 10) : "" });
  if (a.husleje) e = addItem(e, "indtaegt", { navn: "Husleje", beloeb: a.husleje, frekvens: "md", lejer: a.lejer || "" });
  if (a.restgaeld) e = addItem(e, "laan", { navn: a.laan_navn || "Realkreditlån", restgaeld: a.restgaeld, rente_pct: a.rente_pct, ydelse: a.ydelse, frekvens: "md" });
  put(e);
  const r = estateSummary(e);
  return { ok: true, text: `${e.navn} er tilføjet (${TYPES[e.type]}). ${r.advarsler[0] || ""} Fortæl mig udgifterne (ejendomsskat, forsikring, renovation, vand, el, varme …), så regner jeg den rigtige pris.`, html: overviewHtml(e) };
}

export function estateUpdate(a) {
  const e0 = findEstate(list(), a.ejendom || a.navn || a.adresse);
  if (!e0) return { ok: false, text: list().length ? `Hvilken ejendom? Du har: ${list().map((e) => e.navn).join(", ")}.` : "Du har ingen ejendomme endnu – tilføj en først." };
  let e = normalizeEstate(e0);
  const done = [];
  try {
    for (const [type, key] of [["udgift", "udgifter"], ["laan", "laan"], ["indtaegt", "indtaegter"], ["opgave", "opgaver"]]) {
      const v = a[type] || a[key];
      for (const x of Array.isArray(v) ? v : v ? [v] : []) { e = addItem(e, type, x); done.push(type === "udgift" ? `${x.navn || CATS[e.udgifter.at(-1).kategori].split(" (")[0]} ${kr(num(x.beloeb))}` : type); }
    }
    if (a.undersoegelse) { e = addItem(e, "undersoegelse", { titel: String(a.undersoegelse.titel || "Undersøgelse").slice(0, 100), tekst: String(a.undersoegelse.tekst || "").slice(0, 8000), dato: new Date().toISOString().slice(0, 10) }); done.push("undersøgelse gemt"); }
  } catch (err) { return { ok: false, text: err.message }; }
  try {
    for (const b of Array.isArray(a.betaling) ? a.betaling : a.betaling ? [a.betaling] : []) {
      const rents = e.indtaegter.filter((x) => (x.frekvens || "md") === "md");
      const i = b.lejer ? rents.find((x) => `${x.lejer} ${x.navn}`.toLowerCase().includes(String(b.lejer).toLowerCase())) : (rents.filter((x) => x.fra).at(-1) || rents.at(-1));
      if (!i) throw new Error("Ejendommen har ingen lejere registreret");
      e = setPayment(e, i.id, b.maaned || new Date().toISOString().slice(0, 7), b.status === "mangler" ? "mangler" : "betalt");
      done.push(`husleje ${b.maaned || "denne md"} ${b.status === "mangler" ? "ikke betalt" : "betalt"}`);
    }
  } catch (err) { return { ok: false, text: err.message }; }
  const f = a.felter || {};
  if (f.vaerdi) { e = setValue(e, f.vaerdi, f.vaerdi_kilde || "dig"); delete f.vaerdi; done.push("værdi"); }
  for (const k of ["navn", "adresse", "type", "status", "koebspris", "koebsdato", "vaerdi", "boligareal", "grund", "noter"]) if (f[k] != null && f[k] !== "") { e[k] = f[k]; done.push(k); }
  e = normalizeEstate({ ...e, updated: Date.now() });
  put(e);
  const r = estateSummary(e);
  return { ok: true, text: `${e.navn}: ${done.join(", ") || "intet ændret"}. Udgifter nu ${kr(r.udgiftMd)}/md${r.lejeAar ? `, cashflow ${kr(r.cashflowMd)}/md` : ""}.`, html: overviewHtml(e) };
}

export function estateOverview(a) {
  const e = a.ejendom ? findEstate(list(), a.ejendom) : null;
  if (a.ejendom && !e) return { ok: false, text: `Fandt ikke ${a.ejendom}.` };
  if (!list().length) return { ok: true, text: "Du har ingen ejendomme registreret endnu.", html: goBtn };
  const P = portfolio(list());
  const text = e ? `${e.navn}: ${(() => { const r = estateSummary(e); return `værdi ${kr(r.vaerdi)}, gæld ${kr(r.gaeld)}, udgifter ${kr(r.udgiftMd)}/md, drift ${kr(r.driftAar)}/år${r.lejeAar ? `, cashflow ${kr(r.cashflowMd)}/md` : ""}. ${r.advarsler.join(" ")}`; })()}`
    : `${P.antal} ejendomme: værdi ${kr(P.vaerdi)}, gæld ${kr(P.gaeld)}, friværdi ${kr(P.friv)}, udgifter ${kr(P.udgiftMd)}/md, cashflow ${kr(P.cashflowMd)}/md. ${P.advarsler.slice(0, 3).map((x) => `${x.ejendom}: ${x.tekst}`).join(" ")}`;
  return { ok: true, text, html: overviewHtml(e) };
}

export function estateReport(a) {
  const e = findEstate(list(), a.ejendom); if (!e) return { ok: false, text: "Hvilken ejendom?" };
  const aar = Number(a.aar) || new Date().getFullYear(), r = yearReport(e, aar), par = !!state.settings?.esSkat?.par;
  const T = taxYear(e, aar, { par }), P = taxPortfolio(list(), aar, { par });
  const skat = T.linjer.length ? ` Skat (overslag): ${T.linjer.map(([l, v]) => `${l} ${kr(v)}`).join("; ")}.${list().length > 1 ? ` Alle ejendomme: renter ${kr(P.renter)} → rentefradrag ca. ${kr(P.fradrag)}.` : ""} ${T.note}` : "";
  return { ok: true, text: `${e.navn} ${r.aar}: indtægter ${kr(r.indtaegter)}, udgifter ${kr(r.udgifter_i_alt)} + renter og bidrag ${kr(r.renter)} → resultat ${kr(r.resultat)}. Udgifter: ${Object.entries(r.udgifter).map(([k, v]) => `${CATS[k]?.split(" (")[0] || k} ${kr(v)}`).join(", ")}.${skat} ${r.note}`,
    html: `<div class="bl-kpis"><div><b>${kr(r.indtaegter)}</b><small>Indtægter ${r.aar}</small></div><div><b>${kr(r.udgifter_i_alt + r.renter)}</b><small>Udgifter inkl. renter</small></div><div><b>${kr(r.resultat)}</b><small>Resultat</small></div></div>${goBtn}` };
}

export function estateSale(a) {
  const e = findEstate(list(), a.ejendom); if (!e) return { ok: false, text: "Hvilken ejendom?" };
  const s = saleCalc(e, { pris: a.pris, maegler_pct: a.maegler_pct ?? 1.5 });
  return { ok: true, text: `Sælger du ${e.navn} for ${kr(s.pris)}: mægler og salg ca. ${kr(s.maegler + s.oevrige)}, lån ${kr(s.gaeld)} → ca. ${kr(s.provenu)} til dig. Avance ${kr(s.avance)}. ${s.skat}. ${s.note}`,
    html: `<div class="bl-kpis"><div><b>${kr(s.pris)}</b><small>Salgspris</small></div><div><b>${kr(s.gaeld)}</b><small>Lån der indfries</small></div><div><b>${kr(s.provenu)}</b><small>Til dig</small></div></div>${goBtn}` };
}

export async function estateCheck(a) {
  const e = findEstate(list(), a.ejendom); if (!e) return { ok: false, text: list().length ? `Hvilken ejendom? Du har: ${list().map((x) => x.navn).join(", ")}.` : "Du har ingen ejendomme endnu." };
  const F = await import("./estates-find.js");
  const C = F.expenseChecklist(e);
  const lines = C.rows.filter((r) => r.status !== "ok").map((r) => `${r.navn}: ${r.status === "mangler" ? "mangler" : r.status === "tjek" ? "tjek om den findes" : r.note}${r.typisk ? ` (typisk ${kr(r.typisk[0])}–${kr(r.typisk[1])}/år)` : ""} – findes i ${r.hvor}`);
  return { ok: true, text: `${e.navn}: ${C.mangler} faste udgifter mangler, ${C.afvigelser} afviger, ${C.tjek} skal tjekkes.\n${lines.join("\n")}\nJarvis kan selv lede: Mine ejendomme → ${e.navn} → Udgifter → Find udgifterne (mail, bankudtog som CSV, PDF/foto, e-Boks via Mac).`,
    html: `<ul style="font-size:13px">${C.rows.map((r) => `<li>${r.status === "ok" ? "✓" : r.status === "mangler" ? "✕" : "?"} <b>${esc(r.navn)}</b>${r.aar ? ` ${kr(r.aar)}/år` : ""}${r.status !== "ok" && r.typisk ? ` <span class="muted">(typisk ${kr(r.typisk[0])}–${kr(r.typisk[1])})</span>` : ""}${r.note ? ` – ${esc(r.note)}` : ""}</li>`).join("")}</ul>${goBtn}` };
}

/** Chatten: "find mine udgifter/lån til X" → åbn ejendommen og søg i bank, mail (med PDF-bilag) og regninger. */
export async function estateFind(a) {
  const e = findEstate(list(), a.ejendom || a.navn || a.adresse) || (list().length === 1 ? list()[0] : null);
  if (!e) return { ok: false, text: list().length ? `Hvilken ejendom? Du har: ${list().map((x) => x.navn).join(", ")}.` : "Du har ingen ejendomme endnu – tilføj en først (estate_add)." };
  const UI = await import("./estates-ui.js");
  UI.requestAutoFind(e.id);
  dispatchEvent(new CustomEvent("jarvis:go", { detail: "ejendomme" }));
  return { ok: true, text: `Jeg leder nu efter udgifter, lån og lejebetalinger for ${e.navn} i banken, mailen (inkl. PDF-bilag) og dine regninger. Resultatet står øverst på siden Mine ejendomme – vælg dér, hvad der skal lægges ind.` };
}
