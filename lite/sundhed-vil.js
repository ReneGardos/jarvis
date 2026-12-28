// Health & Performance – genkender en opgave i chat og tale uden AI. Lille, fordi appen henter den ved opstart. I tvivl: null, så svarer den almindelige chat.
const HEJ = "(?:(?:hey |hej )?jarvis[,:]?\\s*)?(?:(?:kan|vil|kunne) du (?:lige |godt )?|jeg (?:vil|skal)(?: gerne)?(?: have)?\\s*|prøv at |så )?";
const st = (r, t) => new RegExp(`^\\s*${HEJ}(?:${r})`, "iu").test(t), har = (r, t) => r.test(t);
const ORD = { en: 1, et: 1, to: 2, tre: 3, fire: 4, fem: 5, seks: 6, syv: 7, otte: 8, ni: 9, ti: 10 };
const n = (s) => (s == null ? null : ORD[String(s).toLowerCase()] ?? parseFloat(String(s).replace(",", ".")));
/** Flere opgaver i én sætning hører til planlæggeren, og andre dele af Jarvis har også "træning" og "plan". */
const ANDET = /derefter|bagefter|firma|medarbejder|kunde|rengør|hund(?!red)|kat(?![\p{L}])|\bbarn|\bbaby|model(?:len)? træn|træn (?:jarvis|dig|en model|modellen)|\bAI\b|hjemmeside|forretning|aktie/iu;
const EMNE = /muskel|hypertrofi|styrketræn|træning|kreatin|protein|kosttilskud|supplement|koffein|søvn(?!ighed i trafik)|restitution|fedttab|vægttab|ernæring|kost(?:en|råd|plan)?(?![\p{L}])|kondition|beta-alanin|citrullin|omega|magnesium|d-vitamin|intervaltræning|faste(?![\p{L}])/iu;
export const SIG = { health_plan: "Jeg laver planen.", health_log: "Det skriver jeg ned.", health_status: "Her er dit overblik.", health_analyse: "Jeg ser på dine tal.", health_research: "Jeg søger i PubMed og vurderer studierne.", health_indkoeb: "Her er listen.", health_kort: "Jeg korter passet.", open_page: "Jeg åbner den." };
export function vilSundhed(tekst) {
  const t = String(tekst || "").replace(/\s+/g, " ").trim(); if (t.length < 5 || t.length > 600 || /^\//.test(t) || har(ANDET, t)) return null; let m;
  if (st("(?:åbn|vis|gå til) (?:mit |min |siden )?(?:health(?: ?(?:&|og|and) ?performance)?|sundhed(?:suniverset)?|træningsdagbog|kostdagbog)\\W*$", t)) return { tool: "open_page", page: "sundhed" };
  // Forskning
  if (har(EMNE, t) && har(/(?:nyeste|ny|nye|seneste) (?:inden ?for|forskning|studier|viden)|(?:siger|viser) (?:den (?:nyeste |seneste )?)?forskning|forskning(?:en)? (?:om|i|bag)|hvad er det nyeste|find .*(?:studier|forskning)/iu, t)) return { tool: "health_research", q: t.replace(/[?.!]+$/, "") };
  // Planer
  if (st("(?:lav|byg|opret|giv mig|planlæg|udarbejd|design|sammensæt|en|et)\\b", t) || /^(?:kostplan|madplan|træningsprogram)/iu.test(t)) {
    if (har(/kostplan|madplan|ernæringsplan/iu, t) && !har(/til (?:mine|vores|familien|gæster|festen)/iu, t)) return { tool: "health_plan", type: "kost", ...maalAf(t) };
    if (har(/træningsprogram|træningsplan|styrkeprogram|løbeprogram|løbeplan/iu, t)) { const d = t.match(/(\d|to|tre|fire|fem|seks) (?:dage|gange|pas)/iu), min = t.match(/(\d{2,3}) ?min/i); return { tool: "health_plan", type: "traening", ...maalAf(t), ...(d ? { dage: n(d[1]) } : {}), ...(min ? { min: +min[1] } : {}) }; }
    if (har(/indkøbsliste/iu, t) && har(/dage|ugen?|madplan|kostplan/iu, t)) { m = t.match(/(\d+|en|to|tre|fire|fem|seks|syv) dage/iu); return { tool: "health_indkoeb", ...(m ? { dage: n(m[1]) } : {}) }; }
  }
  if ((m = t.match(/(?:kun|højst) (\d{1,3}) ?min(?:utter)?/iu)) && har(/træn|pas(?:set)?\b|program/iu, t)) return { tool: "health_kort", min: +m[1] };
  // Analyse
  if (st("(?:analy[sz]er|undersøg|tjek|gennemgå|vurdér|vurder|hvordan går|se på)", t) || har(/^(?:får|spiser) jeg nok|taget .* (?:på|tabt)|tabt .* kilo/iu, t)) {
    if (har(/tilskud|supplement|stack/iu, t) && har(/\bmine?\b/iu, t)) return { tool: "health_analyse", emne: "tilskud" };
    if (har(/protein|\bkost\b|kosten|kalorie/iu, t) && har(/\bmin\b|\bjeg\b|\bmit\b/iu, t)) return { tool: "health_analyse", emne: "kost" };
    if (har(/\bmin træning|mit program|mine træninger/iu, t)) return { tool: "health_analyse", emne: "traening" };
    if (har(/\bmin søvn|min restitution/iu, t)) return { tool: "health_analyse", emne: "soevn" };
    if (har(/\bmin vægt|kilo|\bkg\b/iu, t) && har(/\bjeg\b|\bmin\b/iu, t)) return { tool: "health_analyse", emne: "vaegt" };
  }
  // Skriv ned
  if ((m = t.match(/^(?:jeg vejer|min vægt er|vægt(?:en)?(?: er| i dag)?:?)\s*(?:nu |i dag )?(\d{2,3}(?:[.,]\d)?)\s*(?:kg|kilo)?(?:\s*i dag)?[.!]?$/iu))) return { tool: "health_log", vaegt: n(m[1]) };
  if ((m = t.match(/^jeg (?:har sovet|sov)\s*(?:i nat )?(?:ca\.? |cirka )?(\d{1,2}(?:[.,]\d)?|[a-zæøå]{2,4})( ?(?:en|og en) halv)? timer?(?: i nat)?[.!]?$/iu)) && n(m[1]) >= 0) return { tool: "health_log", soevn: n(m[1]) + (m[2] ? 0.5 : 0) };
  if (/^jeg (?:har )?(?:lige )?(?:spist|spiste|drukket)\s+(?=.*(?:\d|\ben\b|\bet\b|\bto\b|\btre\b))(?!.*\?)/iu.test(t)) return { tool: "health_log", mad: t };
  if (/^(?:hvordan (?:går|ser) (?:det med )?min (?:sundhed|form)|vis mit (?:sundheds|trænings|kost)overblik|er jeg klar til at træne)/iu.test(t)) return { tool: "health_status" };
  return null;
}
const maalAf = (t) => { const m = /fedttab|tabe (?:mig|fedt)|vægttab|cut/iu.test(t) ? "fedttab" : /recomp|mindre fedt/iu.test(t) ? "recomp" : /muskel|tage på|hypertrofi/iu.test(t) ? "byg" : /styrke(?!træn)|maks/iu.test(t) ? "styrke" : /udholdenhed|kondi|løb/iu.test(t) ? "udhold" : /vedligehold|holde vægten/iu.test(t) ? "hold" : ""; return m ? { maal: m } : {}; };
