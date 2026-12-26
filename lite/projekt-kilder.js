// Ting i Jarvis uden deres egen liste – boligsagen, animationen, et felt på Bordet, investeringerne og ting fra Teknik – gjort til
// noget, der kan ligge i et projekt (state.udsnit). Rene funktioner; siderne læses og skrives i projekt-ui.js.
import { totals } from "./firms.js";

const kr = (n) => `${Math.round(+n || 0).toLocaleString("da-DK")} kr.`;
const kopi = (x) => JSON.parse(JSON.stringify(x ?? null));
const linjer = (o, navne) => Object.entries(navne).filter(([k]) => o?.[k] != null && o[k] !== "" && o[k] !== 0).map(([k, [n, u]]) => `${n}: ${typeof o[k] === "number" ? o[k].toLocaleString("da-DK") : o[k]}${u || ""}`);
const BOLIG = { adresse: ["Adresse"], koebspris: ["Pris", " kr."], boligareal: ["Boligareal", " m²"], grund: ["Grund", " m²"], m2pris: ["Områdets pris", " kr./m²"], tilbyg_m2: ["Mulig tilbygning", " m²"], renovering: ["Renovering", " kr."], ejerudgift_md: ["Ejerudgift", " kr./md."], energimaerke: ["Energimærke"], opfoert: ["Opført"] };

/** Boligsagen, der er åben i Bolig og marked. null, hvis der ingen er. */
export function boligsag(b) {
  const c = b?.case || {}; if (!c.adresse && !b?.adresse && !c.koebspris) return null; const adresse = c.adresse || b.adresse || "";
  return { titel: adresse || `Bolig til ${kr(c.koebspris)}`, ref: `bolig:${adresse.toLowerCase()}`, data: kopi({ case: { ...c, adresse }, kilder: b.kilder || {}, last: b.last || "", adresse }) };
}
export const animation = (a, navn = "") => (a?.id ? { titel: a.data?.titel || navn || "Animation", ref: `anim:${a.id}:${a.data?.titel || ""}`, data: kopi({ id: a.id, data: a.data || {} }) } : null);
const PLADS = ["id", "ps", "psFra", "x", "y", "w", "h", "projId"];
export const feltData = (p) => { const o = kopi(p); for (const k of PLADS) delete o[k]; return o; };
/** Et felt på Bordet. Lister viser ens egne private poster og kan derfor ikke deles. */
export const bordfelt = (p) => (p && p.kind !== "liste" ? { titel: p.title || "Felt fra Bordet", ref: p.ps ? `felt:${p.ps}` : "", data: feltData(p) } : null);
export const investering = (i) => (i?.holdings?.length ? { titel: "Mine investeringer", ref: "invest", data: kopi({ holdings: i.holdings.map((h) => ({ sym: h.sym, antal: h.antal, kurs: h.kurs, dato: h.dato || "" })) }) } : null);
/** En ting fra Teknik, sådan som serveren svarer på /api/engineering/objects/{id}. */
export function teknik(o) {
  if (!o?.id) return null;
  return { titel: o.name || "Ting", ref: `teknik:${o.id}`, data: { type: o.type || "", maerke: o.manufacturer || "", model: o.model || "", kort: o.summary || "", forklaring: o.system?.explanation || "", dele: (o.components || []).map((c) => c.name).slice(0, 80),
    viden: (o.facts || []).slice(0, 150).map((f) => ({ navn: f.name, tekst: f.text, status: f.status_label })), fejl: (o.diagnoses || []).map((d) => [d.symptom, d.cause, d.outcome_label].filter(Boolean).join(": ")).slice(0, 20),
    dokumenter: (o.documents || []).map((d) => ({ titel: d.title, url: /^https?:\/\//i.test(d.url || "") ? d.url : "" })).slice(0, 40) } };
}
export function tekst(art, d = {}) {
  const L = (v) => (Array.isArray(v) ? v : []);
  if (art === "boligsag") return [...linjer(d.case, BOLIG), d.last && `Seneste resultat: ${d.last}`].filter(Boolean).join("\n");
  if (art === "animation") return [d.data?.titel, d.data?.under, ...L(d.data?.punkter), L(d.data?.tal).join(", ")].filter(Boolean).join("\n");
  if (art === "investering") return L(d.holdings).map((h) => `${h.sym}: ${Number(h.antal || 0).toLocaleString("da-DK")} stk.${h.kurs ? `, købt til ${Number(h.kurs).toLocaleString("da-DK")}` : ""}${h.dato ? ` (${h.dato})` : ""}`).join("\n");
  if (art === "bordfelt") return [d.md, L(d.chart?.items).map((i) => `${i.label ?? i.navn ?? ""}: ${i.value ?? i.v ?? ""}`).join("\n"), d.doc && JSON.stringify(d.doc.blocks || d.doc.sections || d.doc.md || "").replace(/["{}[\]]/g, " ").replace(/\s+/g, " ").slice(0, 4000)].filter((x) => x && x.trim()).join("\n\n");
  if (art === "teknik") return [[d.type, d.maerke, d.model].filter(Boolean).join(", "), d.kort, d.forklaring, L(d.dele).length && `Dele: ${d.dele.join(", ")}`, L(d.viden).map((v) => `- ${v.navn}: ${v.tekst} (${v.status})`).join("\n"), L(d.fejl).length && `Fejl:\n${d.fejl.map((x) => `- ${x}`).join("\n")}`, L(d.dokumenter).length && `Dokumenter:\n${d.dokumenter.map((x) => `- ${x.titel} ${x.url}`).join("\n")}`].filter(Boolean).join("\n\n");
  return "";
}
export function fakta(art, d = {}) {
  if (art === "boligsag") return [d.case?.koebspris && kr(d.case.koebspris), d.case?.boligareal && `${d.case.boligareal} m²`].filter(Boolean).join(", ");
  if (art === "investering") return `${(d.holdings || []).length} papirer`;
  if (art === "teknik") return [d.type, d.maerke, d.model].filter(Boolean).join(", ");
  return "";
}
/** Tilbud og fakturaer med kundens og firmaets navn på, så de kan læses af andre. */
export const bilag = (s, slags) => (s.business?.[slags] || []).map((x) => ({ ...x, kundeNavn: (s.business.customers || []).find((c) => c.id === x.kunde)?.navn || x.kundeNavn || "", firmaNavn: (s.business.companies || []).find((c) => c.id === (x.firma || "main"))?.navn || "" }));
export const bilagFakta = (x) => { let t = 0; try { t = totals({ ...x, linjer: x.linjer || [] }).total; } catch {} return [x.kundeNavn, `${kr(t)} inkl. moms`, x.status].filter(Boolean).join(", "); };
export const bilagTekst = (x) => [x.titel, x.firmaNavn && `Fra: ${x.firmaNavn}`, x.kundeNavn && `Til: ${x.kundeNavn}`, x.dato && `Dato: ${x.dato}`, x.gyldig && `Gælder til: ${x.gyldig}`, ...(x.linjer || []).map((l) => `- ${l.tekst}: ${l.antal} × ${kr(l.pris)}`), bilagFakta(x)].filter(Boolean).join("\n");
