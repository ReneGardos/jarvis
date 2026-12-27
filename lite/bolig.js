// Bolig & marked: find områder med gode købscases, slå byggeret og lokalplan op på en adresse,
// sammenlign med solgte boliger og regn en købscase igennem (køb → tilbygning/renovering → salg).
// Markedstal: Finans Danmark via Danmarks Statistik. Plan: Plandata.dk. Beregningerne er rene funktioner (testes).
import { $, esc, generate, save, state, toast } from "./core.js";
import { attachAddressSuggest } from "./addr-suggest.js";
if (typeof document !== "undefined") document.addEventListener("focusin", (e) => { if (e.target?.id === "blAdr") attachAddressSuggest(e.target); });
import { api, isConnected } from "./account.js";

// Satser (2026). Tinglysning: skat.dk / tinglysningsafgiftsloven.
export const SATSER = {
  skoede_fast: 1850, skoede_pct: 0.6,          // ejerskifte: 1.850 kr + 0,6 % af købesum
  pant_fast: 1825, pant_pct: 1.25,             // pant i fast ejendom fra 1.1.2026: 1.825 kr + 1,25 %
  realkredit_maks: 80,                          // realkredit op til 80 % af værdien
  tilbyg_m2: 25000,                             // tilbygning fra ca. 25.000 kr/m² inkl. moms (Danske Boligarkitekter)
};
const kr = (n) => (Math.round(Number(n) || 0)).toLocaleString("da-DK") + " kr";
const pct = (n, d = 1) => (n == null ? "–" : `${Number(n).toFixed(d).replace(".", ",")} %`);
/** "2.450.000" → 2450000, "4,5" og "4.5" → 4.5. */
export const num = (v) => {
  if (typeof v === "number") return Number.isFinite(v) ? v : 0;
  let t = String(v ?? "").trim().replace(/\s|kr\.?/gi, "");
  if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(t)) t = t.replace(/\./g, "");    // tusindtalsprikker
  const n = Number(t.replace(",", "."));
  return Number.isFinite(n) ? n : 0;
};

/** Regn en købscase igennem. Alle beløb i kr. Ren funktion.
 *  in: { koebspris, boligareal, m2pris (områdets realiserede kr/m²), tilbyg_m2, tilbyg_pris_m2, renovering,
 *        standard (faktor på m²-prisen efter istandsættelse, fx 1.05), maaneder, rente_pct, udbetaling_pct,
 *        ejerudgift_md, raadgivning, maegler, markedsfoering, beboer (bor selv i den → gevinst normalt skattefri) } */
export function dealCalc(input = {}) {
  const i = { tilbyg_pris_m2: SATSER.tilbyg_m2, standard: 1, maaneder: 12, rente_pct: 4.5, udbetaling_pct: 20, ejerudgift_md: 3000,
    raadgivning: 15000, maegler: 60000, markedsfoering: 15000, renovering: 0, tilbyg_m2: 0, ...Object.fromEntries(Object.entries(input).filter(([, v]) => v !== "" && v != null)) };
  for (const k of Object.keys(i)) if (k !== "beboer") i[k] = num(i[k]);
  if (!i.koebspris || !i.boligareal || !i.m2pris) throw new Error("Mangler købspris, boligareal eller m²-pris for området");
  const laan = i.koebspris * (1 - i.udbetaling_pct / 100);
  const tingSkoede = SATSER.skoede_fast + Math.ceil(i.koebspris * SATSER.skoede_pct / 100 / 100) * 100;
  const tingPant = laan > 0 ? SATSER.pant_fast + Math.ceil(laan * SATSER.pant_pct / 100 / 100) * 100 : 0;
  const koebOmk = tingSkoede + tingPant + i.raadgivning;
  const byggeri = i.tilbyg_m2 * i.tilbyg_pris_m2 + i.renovering;
  const kapital = (i.koebspris + byggeri / 2) * (i.rente_pct / 100) * (i.maaneder / 12);   // byggeriet betales løbende → halv tid
  const drift = i.ejerudgift_md * i.maaneder;
  const salgsAreal = i.boligareal + i.tilbyg_m2;
  const salgspris = Math.round(salgsAreal * i.m2pris * i.standard / 1000) * 1000;
  const salgOmk = i.maegler + i.markedsfoering;
  const total = i.koebspris + koebOmk + byggeri + kapital + drift + salgOmk;
  const fortjeneste = salgspris - total;
  const egenkapital = i.koebspris - laan + koebOmk + byggeri;
  const vaerdiNu = i.boligareal * i.m2pris;
  const breakEvenM2 = Math.ceil((total / salgsAreal / i.standard) / 100) * 100;
  const margin = fortjeneste / total * 100;
  const dom = margin >= 15 ? "God case" : margin >= 5 ? "Måske – kræver skarp styring" : "Dårlig case";
  // Følsomhed: m²-pris ±10 %, byggepris ±15 %
  const scen = [];
  for (const dm of [-10, 0, 10]) for (const db of [15, 0, -15]) {
    const sp = salgsAreal * i.m2pris * i.standard * (1 + dm / 100), by = byggeri * (1 + db / 100);
    scen.push({ m2: dm, bygge: db, fortjeneste: Math.round(sp - (total - byggeri + by)) });
  }
  // Tilbygningen alene: koster den mere end den tilfører?
  const tilbygVaerdi = i.tilbyg_m2 * i.m2pris * i.standard, tilbygPris = i.tilbyg_m2 * i.tilbyg_pris_m2;
  return {
    input: i, laan: Math.round(laan), tingSkoede, tingPant, koebOmk: Math.round(koebOmk), byggeri: Math.round(byggeri),
    kapital: Math.round(kapital), drift: Math.round(drift), salgspris, salgOmk, total: Math.round(total),
    fortjeneste: Math.round(fortjeneste), margin: Math.round(margin * 10) / 10, egenkapital: Math.round(egenkapital),
    afkast_egenkapital: egenkapital > 0 ? Math.round(fortjeneste / egenkapital * 1000) / 10 : null,
    vaerdiNu: Math.round(vaerdiNu), rabat_pct: Math.round((1 - i.koebspris / vaerdiNu) * 1000) / 10,
    breakEvenM2, dom, scenarier: scen,
    tilbygning: i.tilbyg_m2 ? { m2: i.tilbyg_m2, pris: tilbygPris, vaerdi: Math.round(tilbygVaerdi), giver_mening: tilbygVaerdi > tilbygPris * 1.1 } : null,
    skat: i.beboer ? "Bor du selv i boligen, er gevinsten normalt skattefri (parcelhusreglen)." : "Bor du ikke selv i boligen, skal gevinsten som udgangspunkt beskattes – tal med en revisor.",
  };
}

/** Median kr/m² ud fra en indsat liste af solgte boliger (fx kopieret fra en salgsoversigt). Ren funktion.
 *  Finder linjer med en pris i kr og et areal i m² og fjerner tydelige afvigere. */
export function compsFromText(text) {
  const out = [];
  for (const line of String(text || "").split(/\n+/)) {
    const prisM = line.match(/(\d{1,3}(?:[.\s]\d{3})+|\d{6,})\s*(?:kr|,-)/i);
    const m2M = line.match(/(\d{2,3}(?:,\d)?)\s*(?:m²|m2|kvm)(?![\wæøå])/i);
    if (!prisM || !m2M) continue;
    const pris = num(prisM[1].replace(/\s/g, ".")), m2 = num(m2M[1]);
    if (pris < 200000 || m2 < 20) continue;
    out.push({ linje: line.trim().slice(0, 120), pris, m2, kr_m2: Math.round(pris / m2) });
  }
  if (!out.length) return { antal: 0, handler: [] };
  const sorted = out.map((x) => x.kr_m2).sort((a, b) => a - b);
  const med = sorted[Math.floor(sorted.length / 2)];
  const handler = out.filter((x) => x.kr_m2 > med * 0.5 && x.kr_m2 < med * 1.8);
  const s2 = handler.map((x) => x.kr_m2).sort((a, b) => a - b);
  return { antal: handler.length, median_kr_m2: s2[Math.floor(s2.length / 2)], min: s2[0], max: s2[s2.length - 1], handler };
}

/** Træk nøgletal ud af en indsat boligannonce (AI'en læser teksten, tallene tjekkes bagefter). */
export async function parseListing(text, gen = generate) {
  const raw = await gen([{ role: "system", content: `Læs en dansk boligannonce. Svar KUN med JSON: {"adresse":"…","pris":0,"boligareal":0,"grund":0,"opfoert":0,"vaerelser":0,"energimaerke":"","ejerudgift_md":0,"type":"hus|rækkehus|lejlighed|fritidshus"}. Brug 0 eller "" hvis noget ikke står i teksten. Gæt aldrig.` },
    { role: "user", content: String(text).slice(0, 6000) }], { temperature: 0, max_tokens: 400, json: true });
  const j = JSON.parse(raw.match(/\{[\s\S]*\}/)?.[0] || "{}");
  return { ...j, pris: num(j.pris), boligareal: num(j.boligareal), grund: num(j.grund), ejerudgift_md: num(j.ejerudgift_md) };
}

/** Læs de faste nøgletal i en dansk boligannonce med regler (deterministisk – AI'en må ikke opfinde tal). Ren funktion. */
export function listingRegex(text) {
  const t = String(text || "").replace(/ /g, " ");
  const grab = (re) => { const m = t.match(re); return m ? num(m[1]) : 0; };
  const mio = t.match(/(\d{1,2}(?:[.,]\d{1,3})?)\s*mio/i);
  const pris = grab(/(?:kontant\s*pris|udbudspris|kontantpris|pris)\s*[:\-–]?\s*(\d{1,3}(?:[.\s]\d{3}){1,2}|\d{6,8})\s*(?:kr|,-)?/i)
    || grab(/(\d{1,2}[.\s]\d{3}[.\s]\d{3})\s*(?:kr|,-)/i) || (mio ? Math.round(num(mio[1].replace(".", ",")) * 1e6) : 0);
  const boligareal = grab(/(?:bolig\s*areal|boligareal|bolig|beboelse|areal)\s*[:\-–]?\s*(\d{2,3}(?:,\d)?)\s*(?:m²|m2|kvm)/i)
    || grab(/(?<!grund\D{0,12}|til\D{0,6}|bygge\D{0,12})\b(\d{2,3}(?:,\d)?)\s*(?:m²|m2|kvm)(?!\s*(?:grund|til\b))/i);
  const grund = grab(/(?:grund\s*areal|grundareal|grund)\s*[:\-–]?\s*(\d{1,3}(?:\.\d{3})?|\d{3,6})\s*(?:m²|m2|kvm)/i);
  const opfoert = grab(/(?:opført|byggeår|bygget)\s*(?:i\s*)?[:\-–]?\s*((?:17|18|19|20)\d{2})/i);
  const ejer = grab(/ejerudgift(?:er)?\s*(?:pr\.?\s*md\.?|\/md\.?|månedlig)?\s*[:\-–]?\s*(\d{1,2}(?:\.\d{3})|\d{3,5})\s*(?:kr)?/i);
  const vaer = grab(/(\d{1,2})\s*(?:værelser|vær\.)/i) || grab(/værelser\s*[:\-–]?\s*(\d{1,2})/i);
  const em = (t.match(/energi\s*mærke\s*[:\-–]?\s*([A-G](?:20(?:10|15|20))?)\b/i) || [])[1] || "";
  const adr = (t.match(/^[^\n]*?([A-ZÆØÅ][\wæøåÆØÅéü .'-]+\s\d+[A-Za-z]?(?:,\s*[^\n,]{1,20})?,\s*\d{4}\s+[A-ZÆØÅ][\wæøåÆØÅ .-]+)/m) || [])[1] || "";
  const type = /ejerlejlighed|lejlighed/i.test(t) ? "lejlighed" : /fritidshus|sommerhus/i.test(t) ? "fritidshus" : /rækkehus|kædehus|dobbelthus/i.test(t) ? "rækkehus" : /villa|parcelhus|hus\b/i.test(t) ? "hus" : "";
  const m2omr = grab(/(?:område|kommune|naboer|solgt for)\D{0,25}?(\d{1,2}[.\s]?\d{3})\s*kr\.?\s*(?:\/|pr\.?)\s*(?:m²|m2|kvm)/i);
  const tilbyg = grab(/(?:bygge|tilbygning|tilbygge|udvide)\D{0,15}?(\d{1,3})\s*(?:m²|m2|kvm)/i);
  return { adresse: adr.trim(), tilbyg_m2: tilbyg, m2pris_omraade: m2omr, pris, boligareal, grund, opfoert, ejerudgift_md: ejer, vaerelser: vaer, energimaerke: em.toUpperCase(), type };
}

/** Højeste købspris der stadig giver den ønskede margin (%). Ren funktion (binær søgning i dealCalc). */
export function maxBid(input, target = 15) {
  let lo = 0, hi = num(input.boligareal) * num(input.m2pris) * 1.5;
  if (!hi) return null;
  for (let k = 0; k < 40; k++) {
    const mid = (lo + hi) / 2;
    if (dealCalc({ ...input, koebspris: Math.max(1, mid) }).margin >= target) lo = mid; else hi = mid;
  }
  return lo < 10000 ? 0 : Math.floor(lo / 5000) * 5000;
}

const CASE_KEYS = ["koebspris", "boligareal", "grund", "m2pris", "tilbyg_m2", "tilbyg_pris_m2", "renovering", "standard", "maaneder", "rente_pct", "udbetaling_pct", "ejerudgift_md", "raadgivning", "maegler", "markedsfoering", "beboer"];
const ALIAS = { pris: "koebspris", kontantpris: "koebspris", areal: "boligareal", m2: "boligareal", kr_m2: "m2pris", tilbygning: "tilbyg_m2", byggepris: "tilbyg_pris_m2", rente: "rente_pct", udbetaling: "udbetaling_pct", ejerudgift: "ejerudgift_md" };
const sameAdr = (a, b) => String(a || "").toLowerCase().replace(/[^a-z0-9æøå]/g, "").slice(0, 18) === String(b || "").toLowerCase().replace(/[^a-z0-9æøå]/g, "").slice(0, 18);

/** Saml én boligsag ud fra: den gemte sag, det brugeren/AI'en skriver, annoncen, adresseopslaget og naboernes handler.
 *  Prioritet for m²-pris: brugerens tal → naboernes handler (≥ 3) → kommunens realiserede pris. Ren funktion.
 *  Returnerer { sag, kilder, mangler, antagelser }. */
export function mergeCase({ prev = {}, input = {}, listing = null, lookup = null, market = null, comps = null } = {}) {
  const inp = {};
  for (const [k, v] of Object.entries(input || {})) { const key = ALIAS[k] || k; if (v !== "" && v != null && (CASE_KEYS.includes(key) || ["adresse", "omraade", "kategori"].includes(key))) inp[key] = key === "beboer" ? !!v : ["adresse", "omraade", "kategori"].includes(key) ? String(v) : num(v); }
  const newAdr = inp.adresse || listing?.adresse || "";
  const fresh = input?.ny === true || (newAdr && prev.adresse && !sameAdr(newAdr, prev.adresse));
  const base = fresh ? {} : { ...prev };
  const kilder = fresh ? {} : { ...(prev.kilder || {}) };
  const set = (k, v, kilde) => { if (v === "" || v == null || (typeof v === "number" && !(v > 0) && !(v === 0 && kilde === "dig"))) return; base[k] = v; kilder[k] = kilde; };
  if (listing) { set("adresse", listing.adresse, "annoncen"); set("koebspris", listing.pris, "annoncen"); set("boligareal", listing.boligareal, "annoncen"); set("grund", listing.grund, "annoncen");
    set("ejerudgift_md", listing.ejerudgift_md, "annoncen"); if (listing.tilbyg_m2 > 0) set("tilbyg_m2", listing.tilbyg_m2, "dig"); if (listing.m2pris_omraade > 0) set("m2pris", listing.m2pris_omraade, "dig"); set("opfoert", listing.opfoert, "annoncen"); set("energimaerke", listing.energimaerke, "annoncen"); if (listing.type) set("kategori", listing.type === "rækkehus" ? "hus" : listing.type, "annoncen"); }
  const mk = lookup?.marked?.m2_pris ? lookup.marked : market?.m2_pris ? market : null;
  if (mk && !(kilder.m2pris === "dig" || kilder.m2pris === "naboernes handler")) set("m2pris", mk.m2_pris, `${mk.omraade} ${mk.kvartal || ""}`.trim());
  if (comps?.antal >= 3) set("m2pris", comps.median_kr_m2, "naboernes handler");
  for (const [k, v] of Object.entries(inp)) set(k, v, "dig");
  const antagelser = [];
  const rest = lookup?.byggeret?.rest_m2;
  if (rest != null) base.byggeret_rest_m2 = rest;
  if (base.tilbyg_m2 == null && rest > 15) { base.tilbyg_m2 = Math.min(Math.floor(rest), 40); kilder.tilbyg_m2 = "forslag ud fra byggeretten"; antagelser.push(`Tilbygning på ${base.tilbyg_m2} m² (byggeretten giver ca. ${rest} m²)`); }
  if (mk && kilder.m2pris !== "dig" && kilder.m2pris !== "naboernes handler") antagelser.push(`m²-pris = kommunens gennemsnit (${mk.omraade}); naboernes handler giver et skarpere tal`);
  if (base.tilbyg_m2 && !base.tilbyg_pris_m2) antagelser.push(`Byggepris ${SATSER.tilbyg_m2.toLocaleString("da-DK")} kr/m² inkl. moms`);
  if (kilder.standard === "handlingsplanen" && base.standard > 1) antagelser.push(`Nyrenoveret sælges ca. ${Math.round((base.standard - 1) * 100)} % over områdets m²-pris (ret "Standard efter", hvis du er uenig)`);
  if (kilder.renovering === "handlingsplanen" && base.renovering > 0) antagelser.push(`Renovering ${Math.round(base.renovering).toLocaleString("da-DK")} kr fra handlingsplanen`);
  if (!base.rente_pct) antagelser.push("Rente 4,5 %, 20 % udbetaling, 12 måneder");
  const mangler = [["koebspris", "købspris"], ["boligareal", "boligareal (m²)"], ["m2pris", "områdets kr/m² (adresse, kommune eller naboernes salgspriser)"]].filter(([k]) => !(base[k] > 0)).map(([, l]) => l);
  return { sag: base, kilder, mangler, antagelser };
}

/** Hele analysen fra chatten: annonce/adresse/tal → opslag → købscase → maks. bud. deps: { api, isConnected, generate, userText }. */
export async function analyzeProperty(a = {}, deps = {}) {
  const s = S();
  const prev = { ...(s.case || {}), adresse: s.case?.adresse || s.adresse, kilder: s.kilder };
  const fejl = [];
  let listing = null;
  const adText = a.annonce === "brugerens besked" || a.annonce === true ? deps.userText : a.annonce;
  if (adText && String(adText).trim().length > 20) {
    listing = listingRegex(adText);
    if (deps.generate && (!listing.adresse || !listing.pris || !listing.boligareal)) {
      try { const ai = await parseListing(adText, deps.generate); for (const k of Object.keys(listing)) if (!listing[k] && ai[k]) listing[k] = k === "adresse" || k === "type" || k === "energimaerke" ? ai[k] : num(ai[k]); }
      catch (e) { fejl.push("AI-læsning af annoncen: " + e.message); }
    }
  }
  const comps = a.solgte ? compsFromText(a.solgte === "brugerens besked" ? deps.userText : a.solgte) : null;
  const first = mergeCase({ prev, input: a, listing, comps });
  const adresse = first.sag.adresse, kat = first.sag.kategori || a.kategori || "hus";
  let lookup = null, market = null;
  const online = deps.isConnected?.() && deps.api?.get;
  if (online && adresse && !a.uden_opslag) {
    try {
      const q = new URLSearchParams({ adresse, kategori: kat }); if (first.sag.grund) q.set("grund", first.sag.grund); if (first.sag.boligareal) q.set("areal", first.sag.boligareal);
      lookup = await deps.api.get(`/api/property/lookup?${q}`);
    } catch (e) { fejl.push("adresseopslag: " + e.message); }
  }
  if (online && !lookup?.marked?.m2_pris && (a.omraade || (!first.sag.m2pris && adresse))) {
    const omr = a.omraade || (adresse.match(/\d{4}\s+([^,]+)$/) || [])[1]?.replace(/\s+[NSVØC]$/, "") || "";
    if (omr) try { market = await deps.api.get(`/api/property/market?omraade=${encodeURIComponent(omr)}&kategori=${encodeURIComponent(kat)}`); } catch (e) { fejl.push("markedstal: " + e.message); }
  }
  // Naboernes faktiske handler fra Datafordeleren (kun hvis brugeren ikke selv har givet en liste)
  let dfComps = null;
  if (online && adresse && !comps && !a.uden_opslag && !(first.kilder?.m2pris === "dig")) {
    try { dfComps = await deps.api.get(`/api/property/comps?${new URLSearchParams({ adresse, radius: a.radius || 300 })}`); }
    catch (e) {
      const setup = /Datafordeler/i.test(e.message || "");
      if (!setup) fejl.push("naboernes salgspriser: " + e.message);
      else if (!s.dfNoted) { fejl.push("naboernes salgspriser – Datafordeler-adgang mangler (vejledning på Bolig-siden)"); s.dfNoted = true; }
    }
  }
  const m = mergeCase({ prev, input: a, listing, lookup, market, comps: comps || (dfComps?.antal >= 3 ? dfComps : null) });
  if (!online && !m.sag.m2pris) fejl.push("log ind under Konto for markedstal og lokalplan");
  let deal = null, bud = null, udenTilbyg = null;
  if (!m.mangler.length) {
    deal = dealCalc(m.sag);
    bud = maxBid(m.sag, a.maal_margin || 15);
    if (m.sag.tilbyg_m2) udenTilbyg = dealCalc({ ...m.sag, tilbyg_m2: 0 });
  }
  s.case = Object.fromEntries(Object.entries(m.sag).filter(([k]) => k !== "kilder"));
  s.kilder = m.kilder; if (m.sag.adresse) s.adresse = m.sag.adresse; if (m.sag.kategori) s.kat = m.sag.kategori;
  s.last = deal ? `${deal.dom}, fortjeneste ${deal.fortjeneste.toLocaleString("da-DK")} kr (${deal.margin} %), maks. bud ${bud ? bud.toLocaleString("da-DK") + " kr" : "–"}.` : "";
  s.lastLookup = lookup || s.lastLookup || null;
  save("settings");
  const kr0 = (n) => n.toLocaleString("da-DK") + " kr";
  const lines = [];
  if (m.sag.adresse) lines.push(m.sag.adresse);
  if (deal) {
    lines.push(`${deal.dom}: fortjeneste ${kr0(deal.fortjeneste)} (${String(deal.margin).replace(".", ",")} %), salgspris ${kr0(deal.salgspris)}, samlede udgifter ${kr0(deal.total)}.`);
    if (bud != null) lines.push(`Maks. bud for ${a.maal_margin || 15} % margin: ${bud ? kr0(bud) : "ingen pris giver det"}${m.sag.koebspris ? ` (udbudspris ${kr0(m.sag.koebspris)})` : ""}.`);
    if (udenTilbyg) lines.push(`Uden tilbygning: ${kr0(udenTilbyg.fortjeneste)} (${String(udenTilbyg.margin).replace(".", ",")} %) – ${udenTilbyg.fortjeneste > deal.fortjeneste ? "tilbygningen trækker ned" : "tilbygningen løfter casen"}.`);
  } else lines.push(`Mangler: ${m.mangler.join(", ")}. Skriv dem, indsæt annoncen eller en liste over solgte boliger.`);
  if (lookup?.byggeret?.bebygpct != null) lines.push(`Byggeret: ${lookup.byggeret.bebygpct} % (${lookup.byggeret.kilde})${lookup.byggeret.rest_m2 != null ? `, ca. ${lookup.byggeret.rest_m2} m² kan bygges til` : ""}${lookup.plan?.lokalplan ? `, lokalplan ${lookup.plan.lokalplan.nr}` : ""}.`);
  if (m.antagelser.length) lines.push("Antaget: " + m.antagelser.join("; ") + ".");
  if (fejl.length) lines.push("Kunne ikke: " + fejl.join("; ") + ".");
  if (dfComps?.antal) lines.splice(1, 0, `Naboernes handler (${dfComps.radius_m} m, ${dfComps.aar} år): ${dfComps.median_kr_m2.toLocaleString("da-DK")} kr/m², median af ${dfComps.antal}.`);
  return { ok: true, text: lines.join("\n"), html: analysisHtml({ m, deal, bud, udenTilbyg, lookup, market, comps: comps || dfComps, maal: a.maal_margin || 15 }), openPage: "bolig" };
}

export function compsTable(c) {
  const rows = (c?.handler || []).filter((h) => h.dato).slice(0, 10);
  if (!rows.length) return "";
  return `<details><summary>${rows.length} handler i nærheden</summary><div class="bl-table-wrap"><table class="bl-table"><thead><tr><th>Solgt</th><th>Pris</th><th>m²</th><th>kr/m²</th></tr></thead><tbody>
    ${rows.map((h) => `<tr><td>${esc(h.dato)}${h.adresse ? `<small>${esc(h.adresse)}</small>` : ""}</td><td>${kr(h.pris).replace(" kr", "")}</td><td>${h.m2 || "–"}</td><td>${h.kr_m2 ? kr(h.kr_m2).replace(" kr", "") : "–"}</td></tr>`).join("")}
    </tbody></table></div><p class="muted bl-src">${esc(c.kilde || "")}</p></details>`;
}

export function analysisHtml({ m, deal, bud, udenTilbyg, lookup, market, comps, maal = 15 }) {
  const src = Object.entries(m.kilder || {}).filter(([k]) => ["koebspris", "boligareal", "grund", "m2pris", "tilbyg_m2"].includes(k))
    .map(([k, v]) => `${{ koebspris: "Pris", boligareal: "Areal", grund: "Grund", m2pris: "kr/m²", tilbyg_m2: "Tilbygning" }[k]}: ${esc(v)}`).join(" · ");
  return `${deal && bud != null ? `<div class="bl-kpis"><div><b>${bud ? kr(bud) : "–"}</b><small>Maks. bud (${maal} % margin)</small></div>
      ${m.sag.koebspris ? `<div><b>${kr(m.sag.koebspris)}</b><small>Udbudspris</small></div>` : ""}
      ${udenTilbyg ? `<div><b>${kr(udenTilbyg.fortjeneste)}</b><small>Uden tilbygning</small></div>` : ""}</div>` : ""}
    ${deal ? dealHtml(deal) : `<p class="muted">Mangler ${esc(m.mangler.join(", "))}.</p>`}
    ${comps?.antal ? `<p style="font-size:13px">Naboernes handler: <b>${kr(comps.median_kr_m2)}/m²</b> (median af ${comps.antal})</p>${compsTable(comps)}` : ""}
    ${lookup ? `<details><summary>Byggeret, lokalplan og marked</summary>${lookupHtml(lookup)}</details>` : market ? `<details><summary>Markedet i ${esc(market.omraade)}</summary>${marketHtml(market)}</details>` : ""}
    ${src ? `<p class="muted" style="font-size:11.5px">Tal fra – ${src}</p>` : ""}`;
}

// ---------------- Visning ----------------
export function marketHtml(m) {
  if (!m?.ok) return `<p class="muted">Ingen markedstal for området.</p>`;
  const h = m.historik || [];
  const max = Math.max(...h.map((x) => x.m2)), min = Math.min(...h.map((x) => x.m2));
  const spark = h.length > 1 ? `<svg viewBox="0 0 ${h.length * 20} 40" class="spark" role="img" aria-label="m²-pris de seneste ${h.length} kvartaler">
    <polyline fill="none" stroke="currentColor" stroke-width="2" points="${h.map((x, k) => `${k * 20 + 5},${35 - ((x.m2 - min) / Math.max(1, max - min)) * 30}`).join(" ")}"/></svg>` : "";
  return `<div class="bl-kpis">
    <div><b>${kr(m.m2_pris)}/m²</b><small>Solgt ${esc(m.kvartal)}</small></div>
    <div><b>${pct(m.aendring_1aar_pct)}</b><small>Pris på 1 år</small></div>
    <div><b>${m.salgstid_dage ?? "–"} dage</b><small>Salgstid</small></div>
    <div><b>${pct(m.afslag_pct)}</b><small>Afslag ift. udbud</small></div>
    <div><b>${m.solgt_seneste_aar ?? "–"}</b><small>Solgt seneste år</small></div>
    <div><b>${m.til_salg ?? "–"}</b><small>Til salg nu</small></div></div>${spark}
    <p class="muted bl-src">${esc(m.omraade)} · ${esc(m.kategori || "")} · Kilde: ${esc(m.kilde || "Finans Danmark")}</p>`;
}

export function screenHtml(r) {
  const rows = (r.omraader || []).slice(0, 15);
  if (!rows.length) return `<p class="muted">Ingen data.</p>`;
  return `<div class="bl-table-wrap"><table class="bl-table"><thead><tr><th>#</th><th>Kommune</th><th>kr/m²</th><th>1 år</th><th>Salgstid</th><th>Score</th></tr></thead><tbody>
    ${rows.map((s, k) => `<tr data-omr="${esc(s.omraade)}" tabindex="0"><td>${k + 1}</td><td><b>${esc(s.omraade)}</b><small>${esc(s.hvorfor || "")}</small></td><td>${kr(s.m2_pris).replace(" kr", "")}</td><td>${pct(s.aendring_1aar_pct)}</td><td>${s.salgstid_dage ?? "–"} d</td><td>${s.score}</td></tr>`).join("")}
    </tbody></table></div><p class="muted bl-src">${esc(r.region)} · ${esc(r.kategori)} · ${esc(r.note || "")} Kilde: ${esc(r.kilde)}</p>`;
}

export function lookupHtml(r) {
  const p = r.plan, b = r.byggeret || {};
  const lp = p?.lokalplan ? `<a href="${esc(p.lokalplan.link)}" target="_blank" rel="noopener">Lokalplan ${esc(p.lokalplan.nr)} – ${esc(p.lokalplan.navn)}${p.lokalplan.delomraade ? `, delområde ${esc(p.lokalplan.delomraade)}` : ""}</a>` : "Ingen lokalplan fundet på punktet";
  const kp = p?.kommuneplanramme ? `<a href="${esc(p.kommuneplanramme.link)}" target="_blank" rel="noopener">Kommuneplanramme ${esc(p.kommuneplanramme.nr)} – ${esc(p.kommuneplanramme.navn)}</a>` : "";
  return `<p><b>${esc(r.adresse?.adresse || "")}</b></p>
    <div class="bl-kpis">
      <div><b>${b.bebygpct ?? "–"} %</b><small>Bebyggelsesprocent (${esc(b.kilde || "")})</small></div>
      <div><b>${b.maxetager != null ? String(b.maxetager).replace(".", ",") : "–"}</b><small>Maks. etager</small></div>
      <div><b>${b.maxhoejde != null ? String(b.maxhoejde).replace(".", ",") : "–"} m</b><small>Maks. højde</small></div>
      ${b.maks_etageareal ? `<div><b>${b.maks_etageareal} m²</b><small>Maks. etageareal på grunden</small></div>` : ""}
      ${b.rest_m2 != null ? `<div><b>${b.rest_m2} m²</b><small>Kan bygges til (ca.)</small></div>` : ""}
    </div>
    <p style="font-size:13px">${lp}${kp ? "<br>" + kp : ""}${p?.anvendelse ? `<br>Anvendelse: ${esc(p.anvendelse)}` : ""}${p?.mingrund ? ` · mindste grund ${p.mingrund} m²` : ""}</p>
    <p class="muted" style="font-size:12px">${esc(b.br18 || "")} Lokalplanen kan have andre krav (fx facader, tagform, byggefelt) – læs den før du køber.</p>
    ${r.marked ? `<h4 style="margin:12px 0 6px">Markedet i ${esc(r.marked.omraade)}</h4>${marketHtml(r.marked)}` : ""}
    <div class="row" style="gap:6px;flex-wrap:wrap;margin-top:8px">
      <a class="btn sub sm" href="${esc(r.links?.solgte_boliga)}" target="_blank" rel="noopener">Solgte i ${esc(r.adresse?.postnr || "området")} (Boliga)</a>
      <a class="btn sub sm" href="${esc(r.links?.til_salg_boligsiden)}" target="_blank" rel="noopener">Til salg (Boligsiden)</a>
      <a class="btn sub sm" href="${esc(r.links?.bbr)}" target="_blank" rel="noopener">BBR-oplysninger</a></div>
    ${(r.fejl || []).length ? `<p class="muted" style="font-size:12px">Kunne ikke hente: ${esc(r.fejl.join("; "))}</p>` : ""}`;
}

export function dealHtml(d) {
  const row = (k, v, cls = "") => `<tr class="${cls}"><td>${k}</td><td>${v}</td></tr>`;
  const tone = d.margin >= 15 ? "ok" : d.margin >= 5 ? "warn" : "bad";
  return `<div class="bl-verdict ${tone}"><b>${esc(d.dom)}</b> · fortjeneste ${kr(d.fortjeneste)} (${pct(d.margin)} af samlede udgifter)${d.afkast_egenkapital != null ? ` · ${pct(d.afkast_egenkapital)} på egenkapitalen` : ""}</div>
    <table class="bl-calc"><tbody>
      ${row("Købspris", kr(d.input.koebspris))}
      ${row(`Værdi i dag (${d.input.boligareal} m² × ${kr(d.input.m2pris)})`, `${kr(d.vaerdiNu)} – ${d.rabat_pct >= 0 ? `${pct(d.rabat_pct)} under` : `${pct(-d.rabat_pct)} over`} områdets pris`)}
      ${row("Tinglysning skøde + pant, rådgivning", kr(d.koebOmk))}
      ${row(d.tilbygning ? `Tilbygning ${d.tilbygning.m2} m² + renovering` : "Renovering", kr(d.byggeri))}
      ${row(`Renter/kapital (${d.input.maaneder} mdr.)`, kr(d.kapital))}
      ${row("Ejerudgifter i perioden", kr(d.drift))}
      ${row("Salgsomkostninger (mægler, markedsføring)", kr(d.salgOmk))}
      ${row("Samlede udgifter", `<b>${kr(d.total)}</b>`, "sum")}
      ${row(`Forventet salgspris (${d.input.boligareal + d.input.tilbyg_m2} m²)`, `<b>${kr(d.salgspris)}</b>`, "sum")}
      ${row("Break-even m²-pris", `${kr(d.breakEvenM2)}/m²`)}
      ${row("Egenkapital bundet", kr(d.egenkapital))}
    </tbody></table>
    ${d.tilbygning ? `<p style="font-size:13px">Tilbygningen koster ca. ${kr(d.tilbygning.pris)} og tilfører ca. ${kr(d.tilbygning.vaerdi)} i værdi – ${d.tilbygning.giver_mening ? "<b>den kan betale sig</b>" : "<b>den betaler sig ikke alene</b> (kun hvis du selv skal bo der eller kan bygge billigere)"}.</p>` : ""}
    <details><summary>Følsomhed (m²-pris ±10 %, byggepris ±15 %)</summary>
      <table class="bl-calc"><thead><tr><th></th><th>Byggeri +15 %</th><th>Som regnet</th><th>Byggeri −15 %</th></tr></thead><tbody>
      ${[-10, 0, 10].map((dm) => `<tr><td>m²-pris ${dm > 0 ? "+" : ""}${dm} %</td>${[15, 0, -15].map((db) => { const s = d.scenarier.find((x) => x.m2 === dm && x.bygge === db); return `<td class="${s.fortjeneste >= 0 ? "pos" : "neg"}">${kr(s.fortjeneste)}</td>`; }).join("")}</tr>`).join("")}
      </tbody></table></details>
    <p class="muted" style="font-size:12px">${esc(d.skat)} Tinglysning: 1.850 kr + 0,6 % (skøde) og 1.825 kr + 1,25 % (pant). Byggepris fra ca. 25.000 kr/m² inkl. moms for tilbygning – indhent tilbud. Jeg er ikke rådgiver; brug tallene som overslag.</p>`;
}

// ---------------- Ét tryk fra boligportalen ----------------
const appUrl = () => (typeof location !== "undefined" ? location.origin + location.pathname.replace(/[^/]*$/, "") : "https://renegardos.github.io/jarvis/");
/** JavaScript der læser den side brugeren ser (kun tekst, max ~6.500 tegn). Ren funktion. */
export const PAGE_GRAB = `var m=document.querySelector('main')||document.body;var t=(m.innerText||'').replace(/\\n{3,}/g,'\\n\\n').slice(0,15000);`;
export const bookmarklet = (url = appUrl()) => `javascript:(()=>{${PAGE_GRAB}window.open('${url}#bolig='+encodeURIComponent(location.href+'\\n'+t))})()`;
export const shortcutJs = (url = appUrl()) => `${PAGE_GRAB}completion('${url}#bolig='+encodeURIComponent(location.href+'\\n'+t));`;

// ---------------- Siden ----------------
const S = () => (state.settings.bolig ||= {});

export function renderBolig(host) {
  const s = S(), c = s.case || {};
  const on = isConnected();
  const sagTxt = c.adresse || s.adresse || (c.koebspris ? `${kr(c.koebspris)}, ${c.boligareal || "?"} m²` : "");
  const blm = state.settings.boligMode || "kort";
  host.dataset.blmode = blm;
  host.innerHTML = `<div class="ejd-linje" id="blLinje"></div><div class="seg cad-seg bl-mode" role="tablist" aria-label="Vælg værktøj"><button type="button" data-blm="kort" aria-selected="${blm === "kort"}">Kort</button><button type="button" data-blm="mappe" aria-selected="${blm === "mappe"}">Ejendomsmappe</button><button type="button" data-blm="case" aria-selected="${blm === "case"}">Købscase</button></div><div id="blKort"></div><div id="blBord"></div><div id="blDossier"></div><div class="card bl-ask"><h3 style="margin-top:0">Analysér en bolig</h3>
      <p class="muted" style="font-size:12.5px">Indsæt annoncen, en adresse – eller skriv frit (“Vestergade 12, 8800 Viborg, 1,9 mio, 128 m², vil bygge 30 m² til”). Jarvis slår lokalplan og marked op, regner casen og finder dit maks. bud. Du kan også bare skrive det i chatten.</p>
      <textarea id="blAsk" rows="4" placeholder="Annonce, adresse eller spørgsmål…"></textarea>
      <div class="row" style="gap:6px;flex-wrap:wrap;margin-top:6px"><button class="btn sm" id="blAskGo" type="button">Analysér</button>
        <button class="btn sub sm" id="blAskChat" type="button">Spørg Jarvis i chatten</button>
        <button class="btn sub sm" id="blPlan" type="button">Handlingsplan: materialer, maskiner, budget</button>
        ${sagTxt ? `<button class="btn ghost sm" id="blNew" type="button">Ny bolig</button>` : ""}</div>
      ${sagTxt ? `<p class="muted" style="font-size:12px;margin:8px 0 0">Aktiv sag: <b>${esc(sagTxt)}</b>${s.last ? ` – ${esc(s.last)}` : ""}</p>` : ""}
      <div id="blAskOut" style="margin-top:10px"></div>
      <p id="blDf" class="muted" style="font-size:12px;margin:8px 0 0"></p>
      <details class="bl-send"><summary>Send en bolig fra Boligsiden, Boliga m.fl. med ét tryk</summary>
        <p style="font-size:13px">Boligportalerne må ikke hentes automatisk af Jarvis' server. I stedet sender <b>din egen browser</b> den side, du kigger på, til Jarvis – lige så lovligt som at kopiere teksten, bare med ét tryk.</p>
        <p style="font-size:13px"><b>Computer (Safari/Chrome):</b> Lav et bogmærke, og indsæt koden herunder som adresse. Tryk på bogmærket, når du står på en bolig.</p>
        <textarea id="blBm" rows="3" readonly style="font:12px var(--mono, monospace)">${esc(bookmarklet())}</textarea>
        <button class="btn sub sm" id="blBmCopy" type="button">Kopiér bogmærke-koden</button>
        <p style="font-size:13px;margin-top:10px"><b>iPhone:</b> Åbn Genveje → ny genvej → <i>Vis i delingsark</i> (input: Safari-websider) → handlingen <i>Kør JavaScript på webside</i> med koden herunder → <i>Åbn URL'er</i> med resultatet. Navngiv den "Send til Jarvis". Del derefter en bolig fra Safari og vælg genvejen.</p>
        <textarea id="blSc" rows="3" readonly style="font:12px var(--mono, monospace)">${esc(shortcutJs())}</textarea>
        <button class="btn sub sm" id="blScCopy" type="button">Kopiér genvejs-koden</button>
        <p style="font-size:13px"><b>Billige materialer:</b> Samme bogmærke virker på en søgning på Facebook Marketplace eller DBA (fx "vinduer" eller "køkken"). Jarvis læser annoncerne og sætter de billigste ind i din handlingsplan med besparelsen i forhold til ny pris.</p>
        <p class="muted" style="font-size:12px">Deler du fra Boligsiden-appen på Android, eller deler du en tekst med "kontantpris", går den også direkte til boliganalysen.</p>
      </details></div>
    <details class="bl-manual"><summary>Manuelle værktøjer (områder, adresse, naboernes priser, købscase)</summary>
    <div class="card"><h3 style="margin-top:0">Find områder med gode købscases</h3>
      <p class="muted" style="font-size:12.5px">Rangerer kommunerne efter pris i forhold til regionen, prisudvikling, salgstid, afslag og hvor hurtigt boliger bliver solgt.</p>
      <div class="row" style="gap:6px;flex-wrap:wrap"><select id="blRegion"><option value="">Hele landet</option>${["Region Hovedstaden", "Region Sjælland", "Region Syddanmark", "Region Midtjylland", "Region Nordjylland"].map((r) => `<option ${s.region === r ? "selected" : ""}>${r}</option>`).join("")}</select>
        <select id="blKat"><option value="hus">Hus</option><option value="lejlighed">Ejerlejlighed</option><option value="fritidshus">Fritidshus</option></select>
        <button class="btn sm" id="blScreen" type="button" ${on ? "" : "disabled"}>Find områder</button></div>
      <div id="blScreenOut" style="margin-top:10px"></div></div>
    <div class="card"><h3 style="margin-top:0">Analysér en adresse</h3>
      <div class="grid2"><label>Adresse<input id="blAdr" value="${esc(s.adresse || "")}" placeholder="fx Hjallesevej 100, 5230 Odense M"/></label>
        <label>Grundareal (m²)<input id="blGrund" type="number" value="${c.grund || ""}" placeholder="fra annoncen/BBR"/></label>
        <label>Boligareal (m²)<input id="blAreal" type="number" value="${c.boligareal || ""}"/></label>
        <label>Pris (kr)<input id="blPris" type="number" value="${c.koebspris || ""}"/></label></div>
      <details style="margin-top:8px"><summary>Indsæt boligannoncen – så udfylder Jarvis felterne</summary>
        <textarea id="blAd" rows="5" placeholder="Kopiér teksten fra annoncen (pris, m², grund, opført …) og indsæt her"></textarea>
        <button class="btn sub sm" id="blAdGo" type="button">Læs annoncen</button></details>
      <div class="row" style="gap:6px;margin-top:8px"><button class="btn sm" id="blLookup" type="button" ${on ? "" : "disabled"}>Slå op</button></div>
      <div id="blLookupOut" style="margin-top:10px"></div></div>
    <div class="card"><h3 style="margin-top:0">Naboernes salgspriser</h3>
      <p class="muted" style="font-size:12.5px">Åbn "Solgte i området" ovenfor, kopiér listen og indsæt den her. Jarvis finder kr/m² for de handler, der ligner.</p>
      <textarea id="blComps" rows="4" placeholder="Fx: Hjallesevej 98 · 2.450.000 kr · 132 m² · solgt 03-2026">${esc(s.comps || "")}</textarea>
      <button class="btn sub sm" id="blCompsGo" type="button">Beregn kr/m²</button><div id="blCompsOut" style="margin-top:8px"></div></div>
    <div class="card"><h3 style="margin-top:0">Købscase: køb → byg til/renovér → sælg</h3>
      <div class="grid2 bl-in">
        ${[["koebspris", "Købspris (kr)"], ["boligareal", "Boligareal (m²)"], ["m2pris", "Områdets kr/m² (solgte)"], ["tilbyg_m2", "Tilbygning (m²)"], ["tilbyg_pris_m2", "Byggepris (kr/m²)"], ["renovering", "Renovering (kr)"], ["standard", "Standard efter (fx 1,05)"], ["maaneder", "Måneder til salg"], ["rente_pct", "Rente (%)"], ["udbetaling_pct", "Udbetaling (%)"], ["ejerudgift_md", "Ejerudgift pr. md."]].map(([k, l]) => `<label>${l}<input data-c="${k}" value="${c[k] ?? ""}" inputmode="decimal" placeholder="${{ tilbyg_pris_m2: SATSER.tilbyg_m2, standard: 1, maaneder: 12, rente_pct: 4.5, udbetaling_pct: 20, ejerudgift_md: 3000 }[k] ?? ""}"/></label>`).join("")}
        <label class="row" style="gap:6px;align-items:center"><input type="checkbox" data-c="beboer" ${c.beboer ? "checked" : ""}/> Jeg bor selv i den</label>
      </div>
      <button class="btn sm" id="blCalc" type="button" style="margin-top:8px">Regn casen</button>
      <div id="blCalcOut" style="margin-top:10px"></div></div>
    </details>
    ${on ? "" : `<p class="muted">Log ind under Konto for markedstal og lokalplaner. Købscasen virker uden.</p>`}`;
  const askGo = async (btn) => {
    const t = $("#blAsk").value.trim(); if (!t) return toast("Indsæt en annonce eller skriv en adresse");
    const done = busy(btn, "Analyserer…");
    try {
      const hasNumbers = /kr\b|mio|m²|m2|kvm|pris/i.test(t);
      const onlyAdr = !hasNumbers && /\d{4}\s+[A-ZÆØÅ]/.test(t) && t.length < 90;
      const r = await analyzeProperty(onlyAdr ? { adresse: t, ny: true } : { annonce: t, ny: true }, { api: { get: api }, isConnected, generate });
      out("#blAskOut").innerHTML = `<p style="font-size:13px">${esc(r.text).replace(/\n/g, "<br>")}</p>${r.html}`;
      syncCaseInputs();
    } catch (err) { out("#blAskOut").innerHTML = `<p class="muted">⚠️ ${esc(err.message)}</p>`; } finally { done(); }
  };
  Promise.all([import("./ejd-ui.js"), import("./bolig-case-ui.js"), import("./ejd.js")]).then(([U, B, J]) => {
    const l = $("#blLinje"), h = $("#blBord"); if (!l || !h) return; U.husk();
    // Er casen ny siden sidst (fx regnet i chatten), følger linjen casen. Ellers følger casen den ejendom, der er valgt på de andre sider.
    const her = s.case?.adresse || s.adresse || "", ny = her && s.vist !== her, p = U.aktiv(); if (!ny && p?.bolig && !J.sammeEjd(p.adresse, her)) { U.aabnCase(p.bolig); s.vist = s.adresse; return renderBolig(host); }
    s.vist = her; if (her && (ny || p)) U.saetAktiv(U.alle().find((q) => J.sammeEjd(q.adresse, her))?.key || "");
    U.ejdLinje(l, "bolig", { onVaelg: (q) => { if (q?.bolig) U.aabnCase(q.bolig); if (q && !q.bolig) return U.aabnStation("bolig", q); renderBolig(host); } });
    B.renderCase(h, { omtegn: () => renderBolig(host) });
  }).catch((e) => console.warn("købscase:", e));
  let kortOk = false;
  const kort = () => { if (kortOk || host.dataset.blmode !== "kort") return; kortOk = true; import("./bolig-kort.js").then((K) => { const h = $("#blKort"); if (h) K.renderKort(h); }).catch((e) => toast(e.message)); };
  host.querySelectorAll("[data-blm]").forEach((x) => (x.onclick = () => { state.settings.boligMode = host.dataset.blmode = x.dataset.blm; save("settings"); host.querySelectorAll("[data-blm]").forEach((y) => y.setAttribute("aria-selected", String(y === x))); kort(); }));
  kort();
  import("./ejendom-ui.js").then((E) => { const h = $("#blDossier"); if (h) E.mountDossier(h); }).catch(() => {});
  $("#blAskGo").onclick = (e) => askGo(e.target);
  if (on) api("/api/property/comps/status").then((st) => { const el = $("#blDf"); if (!el) return;
    el.innerHTML = st.klar ? "✓ Naboernes faktiske salgspriser hentes automatisk fra Datafordeleren." : `Naboernes faktiske salgspriser: ikke sat op endnu. ${esc(st.vejledning)}`; }).catch(() => {});
  // Svaret kan komme, efter man har skiftet fane eller side – så er feltet væk, og svaret lægges bare til side.
  const out = (id) => $(id) || document.createElement("div");
  const copy = (id) => { const t = $(id).value; (navigator.clipboard?.writeText(t) || Promise.reject()).then(() => toast("Kopieret")).catch(() => { $(id).select(); toast("Markeret – kopiér med ⌘C"); }); };
  $("#blBmCopy").onclick = () => copy("#blBm"); $("#blScCopy").onclick = () => copy("#blSc");
  $("#blPlan").onclick = () => { const t = $("#blAsk").value.trim(); dispatchEvent(new CustomEvent("jarvis:ask", { detail: `Lav en komplet handlingsplan for renoveringen (reno_plan)${t ? `: ${t.slice(0, 600)}` : sagTxt ? ` af ${sagTxt}` : ""} – materialer, maskiner, priser, budget og hvor jeg finder det billigst.` })); };
  $("#blAskChat").onclick = () => { const t = $("#blAsk").value.trim(); dispatchEvent(new CustomEvent("jarvis:ask", { detail: t ? `Analysér denne bolig:\n${t}` : "Analysér min aktive boligsag og sig hvad jeg skal byde" })); };
  if ($("#blNew")) $("#blNew").onclick = () => { s.case = {}; s.kilder = {}; s.last = ""; s.adresse = ""; s.lastLookup = null; save("settings"); renderBolig(host); };
  $("#blKat").value = s.kat || "hus";
  const busy = (b, t) => { b.disabled = true; const o = b.textContent; b.textContent = t; return () => { b.disabled = false; b.textContent = o; }; };
  $("#blScreen").onclick = async (e) => {
    const done = busy(e.target, "Henter…"); s.region = $("#blRegion").value; s.kat = $("#blKat").value; save("settings");
    try { const r = await api(`/api/property/screen?region=${encodeURIComponent(s.region)}&kategori=${s.kat}`); out("#blScreenOut").innerHTML = screenHtml(r); bindRows(); }
    catch (err) { out("#blScreenOut").innerHTML = `<p class="muted">⚠️ ${esc(err.message)}</p>`; } finally { done(); }
  };
  const bindRows = () => out("#blScreenOut").querySelectorAll("[data-omr]").forEach((tr) => {
    const open = async () => { try { const m = await api(`/api/property/market?omraade=${encodeURIComponent(tr.dataset.omr)}&kategori=${s.kat || "hus"}`); tr.insertAdjacentHTML("afterend", `<tr class="bl-detail"><td colspan="6">${marketHtml(m)}</td></tr>`); tr.onclick = null; } catch (err) { toast(err.message); } };
    tr.onclick = open; tr.onkeydown = (ev) => { if (ev.key === "Enter") open(); };
  });
  $("#blAdGo").onclick = async (e) => {
    const t = $("#blAd").value.trim(); if (!t) return;
    const done = busy(e.target, "Læser…");
    try {
      const j = await parseListing(t);
      if (j.adresse) $("#blAdr").value = j.adresse;
      if (j.grund) $("#blGrund").value = j.grund; if (j.boligareal) $("#blAreal").value = j.boligareal; if (j.pris) $("#blPris").value = j.pris;
      Object.assign(s.case ||= {}, { koebspris: j.pris || s.case.koebspris, boligareal: j.boligareal || s.case.boligareal, grund: j.grund || s.case.grund, ...(j.ejerudgift_md ? { ejerudgift_md: j.ejerudgift_md } : {}) });
      save("settings"); syncCaseInputs(); toast("Felterne er udfyldt – tjek dem");
    } catch (err) { toast(err.message); } finally { done(); }
  };
  $("#blLookup").onclick = async (e) => {
    const adr = $("#blAdr").value.trim(); if (!adr) return toast("Skriv en adresse");
    const done = busy(e.target, "Slår op…");
    s.adresse = adr; Object.assign(s.case ||= {}, { grund: num($("#blGrund").value) || undefined, boligareal: num($("#blAreal").value) || s.case.boligareal, koebspris: num($("#blPris").value) || s.case.koebspris }); save("settings");
    try {
      const q = new URLSearchParams({ adresse: adr, kategori: s.kat || "hus" });
      if (s.case.grund) q.set("grund", s.case.grund); if (s.case.boligareal) q.set("areal", s.case.boligareal);
      const r = await api(`/api/property/lookup?${q}`);
      out("#blLookupOut").innerHTML = lookupHtml(r);
      if (r.marked?.m2_pris && !s.case.m2pris) s.case.m2pris = r.marked.m2_pris;
      if (r.byggeret?.rest_m2 && !s.case.tilbyg_m2) s.case.tilbyg_m2 = Math.min(r.byggeret.rest_m2, 40);
      save("settings"); syncCaseInputs();
    } catch (err) { out("#blLookupOut").innerHTML = `<p class="muted">⚠️ ${esc(err.message)}</p>`; } finally { done(); }
  };
  $("#blCompsGo").onclick = () => {
    s.comps = $("#blComps").value; save("settings");
    const r = compsFromText(s.comps);
    out("#blCompsOut").innerHTML = r.antal ? `<p><b>${kr(r.median_kr_m2)}/m²</b> (median af ${r.antal} handler, ${kr(r.min)}–${kr(r.max)}/m²) <button class="btn sub sm" id="blUseComp" type="button">Brug i købscasen</button></p>` : `<p class="muted">Fandt ingen linjer med både pris (kr) og m².</p>`;
    if (r.antal) $("#blUseComp").onclick = () => { (s.case ||= {}).m2pris = r.median_kr_m2; save("settings"); syncCaseInputs(); toast("m²-prisen er sat ind"); };
  };
  const syncCaseInputs = () => document.querySelectorAll("[data-c]").forEach((el) => { const v = (s.case || {})[el.dataset.c]; if (el.type === "checkbox") el.checked = !!v; else if (v != null && v !== "") el.value = v; });
  $("#blCalc").onclick = () => {
    const c2 = {}; document.querySelectorAll("[data-c]").forEach((el) => { c2[el.dataset.c] = el.type === "checkbox" ? el.checked : el.value; });
    s.case = { ...s.case, ...c2 }; save("settings");
    try { out("#blCalcOut").innerHTML = dealHtml(dealCalc(s.case)); } catch (err) { out("#blCalcOut").innerHTML = `<p class="muted">⚠️ ${esc(err.message)}</p>`; }
  };
}
