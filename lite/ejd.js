// Ejendommen på tværs: samler købscase, tegning, byggesag og drift, der handler om den samme adresse, og finder det næste skridt.
// Kun rene funktioner (testes i node). Siderne Bolig & marked, Byggesag og Mine ejendomme bruger alle denne fil.
import { estateSummary, normalizeEstate, num } from "./estates.js";
import { normSag, sagStatus, vaerdiAf, budgetStatus, ARBEJDER } from "./byggesag.js";
import { dealCalc, maxBid } from "./bolig.js";

/** "Skovvej 4, st. tv, 8800 Viborg" og "skovvej 4 8800 Viborg" er samme ejendom → "skovvej 4|8800". Uden husnummer: null. */
export function adrKey(adr) {
  const t = String(adr || "").toLowerCase().replace(/\s+/g, " ").trim(), m = t.match(/^(.*?[a-zæøåéü.])\s*(\d+)\s*([a-z])?(?=[\s,]|$)/); if (!m) return null;
  const post = t.slice(m[0].length).match(/\b(\d{4})\b/)?.[1] || "";
  return `${m[1].replace(/[^a-zæøåéü0-9 ]/g, "").trim()} ${m[2]}${m[3] || ""}|${post}`;
}
/** Samme ejendom? Mangler postnummeret i den ene, er vej og nummer nok. */
export function sammeEjd(a, b) { const x = adrKey(a), y = adrKey(b); if (!x || !y) return false; const [vx, px] = x.split("|"), [vy, py] = y.split("|"); return vx === vy && (!px || !py || px === py); }
export const kortNavn = (adr) => String(adr || "").split(",")[0].trim();

// ---------------- Købscases: flere på én gang ----------------
export const CASE_STATUS = { overvejer: "Overvejer", budt: "Bud afgivet", koebt: "Købt", droppet: "Droppet" };
/** Gem den aktive case fra Bolig & marked i listen (én pr. adresse). Returnerer samme liste, hvis intet er ændret. */
export function gemCase(liste = [], b = {}, nu = Date.now()) {
  const c = b.case || {}, adresse = c.adresse || b.adresse || ""; if (!adrKey(adresse) || !(c.koebspris || c.boligareal || c.m2pris)) return liste;
  const i = liste.findIndex((x) => sammeEjd(x.adresse, adresse)), gl = liste[i], data = JSON.parse(JSON.stringify({ case: { ...c, adresse }, kilder: b.kilder || {}, last: b.last || "" }));
  if (gl && JSON.stringify([gl.case, gl.kilder, gl.last]) === JSON.stringify([data.case, data.kilder, data.last])) return liste;
  const ny = { ...(gl || { id: "bc_" + adrKey(adresse).replace(/[^a-zæøå0-9]+/g, "-"), status: "overvejer", created: nu }), adresse: gl?.adresse?.length > adresse.length ? gl.adresse : adresse, ...data, updatedAt: nu };
  return gl ? liste.map((x, k) => (k === i ? ny : x)) : [ny, ...liste].slice(0, 60);
}
/** Regn en case: { deal, bud, mangler }. Kaster aldrig. */
export function regnCase(c = {}, maal = 15) {
  const mangler = [["koebspris", "købspris"], ["boligareal", "boligareal"], ["m2pris", "områdets kr/m²"]].filter(([k]) => !(num(c[k]) > 0)).map((x) => x[1]);
  if (mangler.length) return { deal: null, bud: null, mangler };
  try { return { deal: dealCalc(c), bud: maxBid(c, maal), mangler }; } catch (e) { return { deal: null, bud: null, mangler: [e.message] }; }
}

// ---------------- Samlet billede ----------------
const modelAf = (s, adr) => { const c = s.settings?.cadModel; if (c?.walls?.length && sammeEjd(c.site?.adresse, adr)) return { model: c, id: s.settings.cadProjectId || null, aktiv: true }; const p = (s.cadProjects || []).find((x) => x.model?.walls?.length && sammeEjd(x.model.site?.adresse, adr)); return p ? { model: p.model, id: p.id, aktiv: false } : null; };
const mappeAf = (s, adr) => { const d = s.settings?.ejendom?.last; return d && sammeEjd(d.adresse?.adresse, adr) ? d : null; };
/** Alle ejendomme på tværs, én post pr. adresse: { key, adresse, navn, bolig, sager, ejendom, tegning, mappe, fase }. Solgte og droppede kommer sidst. */
export function samlede(s = {}) {
  const ud = [];
  const find = (adr) => ud.find((p) => sammeEjd(p.adresse, adr));
  const faa = (adr, navn) => { let p = find(adr); if (!p) { p = { key: adrKey(adr) || `navn:${navn}`, adresse: adr, navn: navn || kortNavn(adr), bolig: null, sager: [], ejendom: null }; ud.push(p); } if (String(adr).length > p.adresse.length) { p.adresse = adr; p.key = adrKey(adr) || p.key; } return p; };
  for (const e of s.estates || []) { const adr = adrKey(e.adresse) ? e.adresse : adrKey(e.navn) ? e.navn : ""; const p = adr ? faa(adr, e.navn) : { key: `e:${e.id}`, adresse: "", navn: e.navn, bolig: null, sager: [], ejendom: null }; if (!adr) ud.push(p); p.ejendom = e; p.navn = e.navn || p.navn; }
  for (const x of s.byggesager || []) { const p = adrKey(x.adresse) ? faa(x.adresse) : null; if (p) p.sager.push(x); else ud.push({ key: `s:${x.id}`, adresse: x.adresse || "", navn: x.navn || "Byggesag", bolig: null, sager: [x], ejendom: null }); }
  for (const x of s.boligcases || []) if (adrKey(x.adresse)) faa(x.adresse).bolig = x;
  for (const p of ud) { const t = modelAf(s, p.adresse); p.tegning = t; p.mappe = mappeAf(s, p.adresse); p.fase = faseAf(p); p.tid = Math.max(p.ejendom?.updated || 0, p.bolig?.updatedAt || 0, ...p.sager.map((x) => x.updatedAt || 0)); }
  const nr = { byg: 0, koeb: 1, ejer: 2, ude: 3 };
  return ud.sort((a, b) => nr[a.fase] - nr[b.fase] || b.tid - a.tid);
}
export const FASE_TXT = { koeb: "Køb", byg: "Byggesag", ejer: "Ejer", ude: "Ude" };
function faseAf(p) {
  if (p.sager.some((x) => !x.afsluttet)) return "byg";
  if (p.ejendom && p.ejendom.status !== "solgt") return p.ejendom.status === "koeb" ? "koeb" : "ejer";
  if (p.ejendom?.status === "solgt" || p.bolig?.status === "droppet") return "ude";
  return "koeb";
}
export const findPost = (L, key) => L.find((p) => p.key === key) || (key && !/^[es]:|^navn:/.test(key) ? L.find((p) => { const [v, n] = p.key.split("|"), [v2, n2] = key.split("|"); return v === v2 && (!n || !n2 || n === n2); }) : null) || null;

const BELAAN = { sommerhus: 0.75, erhverv: 0.6, grund: 0.4 };      // realkreditloftet; helårsbolig 80 %
/** Hvad kan du låne til byggeri eller køb? Realkreditloftet minus gælden, for de ejendomme, du ejer. Et overslag, banken afgør det. */
export function laaneluft(estates = []) {
  const rows = estates.map(normalizeEstate).filter((e) => e.status === "ejet" || e.status === "salg").map((e) => { const r = estateSummary(e), maks = (BELAAN[e.type] || 0.8) * r.vaerdi; return { id: e.id, navn: e.navn, luft: Math.max(0, Math.round(maks - r.gaeld)) }; });
  return { ialt: rows.reduce((a, x) => a + x.luft, 0), rows: rows.filter((x) => x.luft > 0).sort((a, b) => b.luft - a.luft) };
}
/** kr/m² til at vurdere et byggeri: købscasens tal, ellers ejendommens egen værdi pr. m². */
export function m2prisFor(p) {
  const c = num(p?.bolig?.case?.m2pris); if (c > 0) return { m2pris: c, kilde: p.bolig.kilder?.m2pris === "dig" ? "dit tal i købscasen" : p.bolig.kilder?.m2pris || "købscasen" };
  const e = p?.ejendom, v = num(e?.vaerdi) || num(e?.koebspris), a = num(e?.boligareal); return v && a ? { m2pris: Math.round(v / a), kilde: "ejendommens værdi pr. m²" } : null;
}

/** Det ene, der er vigtigst at gøre nu for ejendommen: { tekst, detalje, side, id, tone }. */
export function naesteSkridt(p, ctxFor = () => ({})) {
  const sag = p.sager.find((x) => !x.afsluttet);
  if (sag) { const st = sagStatus(sag, ctxFor(p, sag)); return st.faerdig ? { tekst: "Afslut byggesagen", detalje: p.ejendom ? "Læg de nye kvadratmeter og udgiften ind på ejendommen." : "Alt er klaret.", side: "byggesag", id: sag.id, tone: "ok" } : { tekst: st.naeste?.titel || "Fortsæt byggesagen", detalje: `${st.faseNavn} · ${st.pct} % klaret`, side: "byggesag", id: sag.id, tone: st.naeste?.status === "bad" ? "fare" : "info" }; }
  if (p.bolig && !["droppet"].includes(p.bolig.status) && !p.ejendom) {
    if (p.bolig.status === "koebt") return { tekst: "Læg den i Mine ejendomme", detalje: "Så følger Jarvis lån, udgifter og frister.", side: "bolig", id: p.bolig.id, tone: "ok" };
    const r = regnCase(p.bolig.case); if (!r.deal) return { tekst: "Gør casen færdig", detalje: `Mangler ${r.mangler.join(", ")}`, side: "bolig", id: p.bolig.id, tone: "varsel" };
    const pris = num(p.bolig.case.koebspris); return r.bud >= pris ? { tekst: r.deal.dom, detalje: `Margin ${String(r.deal.margin).replace(".", ",")} % ved udbudsprisen`, side: "bolig", id: p.bolig.id, tone: "ok" } : { tekst: r.bud ? `Byd højst ${Math.round(r.bud).toLocaleString("da-DK")} kr` : "Ingen pris giver 15 % margin", detalje: `Udbudt til ${pris.toLocaleString("da-DK")} kr`, side: "bolig", id: p.bolig.id, tone: "varsel" };
  }
  if (p.ejendom && p.ejendom.status !== "solgt") { const w = estateSummary(p.ejendom).warn[0]; return w ? { tekst: w.tekst, detalje: "Mine ejendomme", side: "ejendomme", id: p.ejendom.id, fane: w.tab, tone: w.niveau === "hoej" ? "fare" : w.niveau === "mellem" ? "varsel" : "info" } : { tekst: "Alt er i orden", detalje: "Ingen advarsler", side: "ejendomme", id: p.ejendom.id, tone: "ok" }; }
  return { tekst: p.bolig ? "Droppet" : "Solgt", detalje: "", side: p.bolig ? "bolig" : "ejendomme", id: p.bolig?.id || p.ejendom?.id, tone: "info" };
}

// ---------------- Overgange mellem siderne ----------------
/** Købscase → byggesag: tilbygningen og arealerne følger med. */
export function sagFraCase(x) { const c = x.case || {}; return normSag({ adresse: x.adresse, arbejde: num(c.tilbyg_m2) > 0 ? "tilbyg" : "ombyg", m2: num(c.tilbyg_m2) || 0, log: [{ ts: Date.now(), tekst: "Oprettet fra købscasen" }] }); }
/** Købt → Mine ejendomme. Kun tal, casen kender. Lånet er et forslag og kan rettes. */
export function ejendomFraCase(x, dato) {
  const c = x.case || {}, r = regnCase(c), pris = num(c.koebspris), laan = r.deal?.laan || 0;
  return normalizeEstate({ navn: kortNavn(x.adresse), adresse: x.adresse, type: c.beboer ? "bolig" : "projekt", status: "ejet", koebspris: pris, koebsdato: dato || "", vaerdi: pris, vaerdi_dato: dato || "", vaerdier: dato && pris ? [{ dato, vaerdi: pris, kilde: "købspris" }] : [], boligareal: num(c.boligareal), grund: num(c.grund),
    laan: laan ? [{ navn: "Lån (overslag fra købscasen)", restgaeld: laan, rente_pct: num(c.rente_pct) || 0, frekvens: "md" }] : [], noter: `Oprettet fra købscasen. ${x.last || ""}`.trim() });
}
/** Færdig byggesag → ejendommen: areal, engangsudgift og en post i historikken. → { ejendom, aendringer } (vises, før den gemmes). */
export function ejendomEfterSag(e0, sag0, { m2pris = 0, dato } = {}) {
  const e = normalizeEstate(e0), s = normSag(sag0), b = budgetStatus(s), d = dato || s.datoer.ibrug || s.datoer.faerdigmeldt || new Date().toISOString().slice(0, 10), aendringer = [], kr = (n) => Math.round(n).toLocaleString("da-DK") + " kr";
  if (e.udgifter.some((u) => u.sag === s.id)) return { ejendom: e, aendringer };
  const n = { ...e, udgifter: [...e.udgifter], undersoegelser: [...e.undersoegelser], vaerdier: [...e.vaerdier] };
  if (s.arbejde === "tilbyg" && s.m2 && e.boligareal) { n.boligareal = e.boligareal + s.m2; aendringer.push(`Boligareal ${e.boligareal} → ${n.boligareal} m²`); }
  const pris = b.brugt || b.ventet; n.udgifter.push({ id: "bs-" + s.id, sag: s.id, navn: `${ARBEJDER[s.arbejde]} (byggesag)`, kategori: "vedligehold", beloeb: pris, frekvens: "engang", dato: d }); if (pris) aendringer.push(`Engangsudgift ${kr(pris)}`);
  const v = vaerdiAf(s, m2pris); if (v && e.vaerdi) { n.vaerdi = e.vaerdi + v.vaerdi; n.vaerdi_dato = d; n.vaerdier.push({ id: "bsv-" + s.id, dato: d, vaerdi: n.vaerdi, kilde: "byggesag (overslag)" }); aendringer.push(`Værdi ${kr(e.vaerdi)} → ${kr(n.vaerdi)} (overslag: ${s.m2} m² × ${kr(m2pris)})`); }
  n.undersoegelser.push({ id: "bsu-" + s.id, titel: `Byggesag: ${s.navn}`, dato: d, tekst: [`Arbejde: ${ARBEJDER[s.arbejde]}${s.m2 ? `, ${s.m2} m²` : ""}`, s.journalnr && `Journalnr.: ${s.journalnr}`, ...Object.entries(s.datoer).filter(([, x]) => x).map(([k, x]) => `${k}: ${x}`), `Samlet pris: ${kr(pris)}`].filter(Boolean).join("\n") });
  aendringer.push("Sagens datoer og pris gemmes under Undersøg"); n.updated = Date.now(); return { ejendom: n, aendringer };
}
/** Overblik til chatten. */
export function samletTekst(s, ctxFor) { const L = samlede(s); return L.length ? L.map((p) => { const n = naesteSkridt(p, ctxFor); return `${p.navn}${p.adresse && p.adresse !== p.navn ? ` (${p.adresse})` : ""} – ${FASE_TXT[p.fase]}. Næste skridt: ${n.tekst}${n.detalje ? ` (${n.detalje})` : ""}.`; }).join("\n") : "Der er ingen ejendomme, købscases eller byggesager endnu."; }
