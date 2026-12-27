// Forretningsmotoren retter sine egne analyser: kvalitetskontrollen finder hullerne, koden vælger søgningerne, og AI'en læser kun kilderne.
// Tal fra nettet bliver aldrig sat ind i budgettet af sig selv – de vises med citat og en knap.
import { AGENTER } from "./biz-labs.js";
import { FELT, laesTal } from "./biz-regn.js";
import * as S from "./biz-score.js";
const L = (v) => (Array.isArray(v) ? v : []), tx = (v, n = 300) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n);
const KENDT = ["bruger", "kilde", "forsoeg"], SOEG = { pris: "priser pris pr. måned", cac: "pris på annoncer kundeanskaffelse", vareforbrug_pct: "vareforbrug procent af omsætning branche", faste_md: "driftsomkostninger forsikring pris", churn_pct_md: "kundefrafald abonnement procent", startinvestering: "udstyr pris start" };
/** Hvad mangler, og hvem kan svare på det? → { soeg: [søgning], felter: [felt], risici: [type], selv: [[knap, spørgsmål]] } */
export function huller(p) {
  const e = tx(`${p.navn} ${p.ide}`, 90), g = p.grundlag || {}, F = L(p.fund), belagt = F.filter((f) => ["fakta", "rapporteret"].includes(f.slags)).length, a = p.antagelser, soeg = [];
  const felter = a ? Object.keys(SOEG).filter((k) => !KENDT.includes(g[k]?.slags) && !(k === "churn_pct_md" && a.model !== "abonnement")).slice(0, 3) : [], typer = new Set(L(p.risici).map((r) => r.type)), risici = ["oekonomi", "marked", "drift"].filter((t) => !typer.has(t));
  if (new Set(L(p.kilder).map((k) => k.kilde)).size < 3 || !F.length || belagt / F.length < 0.4) soeg.push(`${e} marked statistik Danmark`); if (!L(p.konkurrenter).length) soeg.push(`${e} konkurrenter priser`); for (const k of felter) soeg.push(`${e} ${SOEG[k]}`);
  const selv = [!a && ["Regn på økonomien", "Beregn budgettet over 36 måneder"], a && !KENDT.includes(g.nye_kunder_md?.slags) && ["Hvor mange kunder kan I få?", "Hvad hvis vi får 5 nye kunder om måneden?"], a && !a.loen_md && !L(a.loen_efter_md).length && ["Sæt løn på", "Hvad hvis lønnen er 25.000 kr om måneden?"], !L(p.forsoeg).some((f) => f.resultat) && ["Planlæg et forsøg", "Lav et forretningseksperiment for projektet"]].filter(Boolean);
  return { soeg: [...new Set(soeg)].slice(0, 4), felter, risici, selv };
}
/** Ord, der skal stå i citatet, før tallet må foreslås til feltet. Uden dem kan en konkurrents pris ende som fx reklameudgift. */
const HANDLER_OM = { pris: /pris|koster|betal|kr\.? (?:om|pr|per)|abonnement/i, cac: /annonce|kundeanskaf|pr\.? (?:ny )?kunde|per (?:ny )?kunde|\blead|klik|reklame|markedsføring/i, vareforbrug_pct: /vareforbrug|materiale\p{L}*|råvare/iu, faste_md: /forsikring|husleje|\bleje|drift|faste (?:udgift|omkostning)|kontor/i, churn_pct_md: /frafald|opsig|churn|forlader|stopper/i, startinvestering: /udstyr|invester|maskin|indkøb|værktøj|startkapital/i };
/** Passer enheden? Procentfelter kræver % lige efter tallet; kronefelter kræver, at der ikke står %. */
const enhedOk = (k, n, c) => { const m = [...c.matchAll(/(\d[\d.,]*)\s*(%|procent|pct)?/giu)].filter((x) => laesTal(x[1].replace(/[.,]$/, "")) === n); return m.some((x) => !!x[2] === /_pct/.test(k)); };
/** Tal pr. år eller pr. uge må ikke sættes ind i et felt, der er pr. måned. */
const periodeOk = (k, c) => !/_md$/.test(k) || (/måned|md\.?(?![\p{L}])/iu.test(c) && !/om året|årligt|pr\.? år|om ugen|ugentlig/i.test(c));
/** Et tal til budgettet gælder kun, når citatet står ordret i kilden, handler om feltet, og tallet står i citatet med den rigtige enhed og periode. */
export function rensForslag(l, kilder, felter) {
  const ud = []; for (const x of L(l)) { const k = x?.felt, n = laesTal(x?.tal), nr = Number(x?.kilde), s = kilder[nr - 1]; if (!felter.includes(k) || !FELT[k] || !(n > 0) || n > (FELT[k].max ?? Infinity) || !s || ud.some((u) => u.k === k)) continue;
    const i = L(tx(x.citat, 400).match(/\d[\d.,]*/g)).map((t) => laesTal(t.replace(/[.,]$/, ""))); if (!S.staar(x.citat, s) || !i.includes(n) || !HANDLER_OM[k]?.test(x.citat) || !enhedOk(k, n, x.citat) || !periodeOk(k, x.citat)) continue; ud.push({ k, tal: n, kilde: nr, url: s.url, titel: s.title, citat: tx(x.citat, 200) }); } return ud;
}
export const opgave = (p, h, kildetekst) => [`Du er ${AGENTER.marked.navn}. Du lukker huller i en analyse. Brug kun kilderne. Er svaret der ikke, så skriv det under mangler.`,
  `Projekt: ${p.navn}. ${tx(p.ide, 500)}\n\n${kildetekst}\n\n${h.felter.length ? `Find tal til budgettet, ekskl. moms og kun for denne slags forretning: ${h.felter.map((k) => `${k} (${FELT[k].navn}, ${FELT[k].enhed})`).join(", ")}. Regn ikke om; skriv tallet, som det står.\n` : ""}${h.risici.length ? `Giv én risiko af hver slags: ${h.risici.join(", ")}.\n` : ""}\nForm: {"paastande":[{"tekst":"tal eller fakta","kilde":[1],"citat":"ordret fra kilden"}],"tal":[{"felt":"${h.felter[0] || "pris"}","tal":0,"kilde":1,"citat":"ordret fra kilden, med tallet"}],"konkurrenter":[{"navn":"firma fra kilderne","pris":"som i kilden"}],"risici":[{"tekst":"…","type":"${h.risici[0] || "marked"}","alvor":3,"sands":3,"modtraek":"…"}],"mangler":["det, kilderne ikke svarer på"]}`];
/** Alt det, forretningsmotoren har gemt om brugeren – til at hente eller slette. Firmaets fakturaer og kunder hører til Firma og er ikke med. */
export function mineData(s) {
  const l = L(s.biz), n = (k) => l.filter((x) => x?.slags === k).length, st = s.settings || {};
  return { antal: [["Projekter", n("projekt")], ["Idélister", n("ideer")], ["Undersøgelser", n("research")], ["Analyser", n("analyse")], ["n8n-forløb", n("forloeb")], ["Forretningsplaner", L(st.bizPlans).length], ["Udbud, jeg holder øje med", L(st.bizVagt).length], ["Ugentlige idéer slået til", st.bizUge ? 1 : 0], ["Kørsler i loggen", L(st.bizKoer).length]].filter(([, x]) => x), data: { hentet: new Date().toISOString(), biz: l, forretningsplaner: L(st.bizPlans), udbudsvagt: L(st.bizVagt), ugentlige_ideer: st.bizUge || null, koersler: L(st.bizKoer), slettefrist_maaneder: st.bizSlet || 0 } };
}
