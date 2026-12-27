// Forretningsmotoren – regnekernen. Alle tal i budgetter, scenarier, følsomhed, værdiansættelse og forsøg regnes her og aldrig af AI'en.
// Samme model som backend/app/services/businessplan.py (biz-regn.test.js sammenligner med tal fra Python), udvidet med 12/36/60 måneder,
// arbejdskapital, afskrivning, prisstigninger, flere produkter og tilfældige udfald. Rene funktioner uden DOM.
const r0 = (n) => Math.round(n) || 0, r1 = (n) => Math.round(n * 10) / 10 || 0;
export const PERIODER = [12, 36, 60];
export const VALUTA = "DKK";
/** Skattesatsen er en antagelse, der kan ændres – ikke en påstand om gældende lov. */
export const SKAT = { pct: 22, note: "Illustrativ selskabsskat (22 %). Tjek satsen hos Skattestyrelsen, og ret den med “sæt skatten til …”." };

/** Felterne: navn, enhed, standard og grænser. Ny antagelse = ny post her; så virker "hvad hvis", skydere og Excel af sig selv. */
export const FELT = {
  pris: { navn: "Pris pr. kunde", enhed: "kr", std: 499, max: 1e9 },
  start_kunder: { navn: "Kunder ved start", enhed: "stk.", std: 0, max: 1e9 },
  nye_kunder_md: { navn: "Nye kunder pr. måned", enhed: "stk.", std: 10, max: 1e8 },
  vaekst_pct_md: { navn: "Vækst i nye kunder", enhed: "% pr. md.", std: 8, max: 100, min: -50, pct: true },
  max_nye_kunder_md: { navn: "Højst nye kunder pr. måned", enhed: "stk.", std: 400, max: 1e8 },
  churn_pct_md: { navn: "Kunder, der stopper", enhed: "% pr. md.", std: 3, max: 60, pct: true },
  vareforbrug_pct: { navn: "Direkte omkostninger", enhed: "% af salget", std: 20, max: 100, pct: true },
  cac: { navn: "Pris for at få en kunde", enhed: "kr", std: 400, max: 1e8 },
  marketing_fast_md: { navn: "Fast markedsføring", enhed: "kr/md.", std: 5000, max: 1e9 },
  loen_md: { navn: "Løn", enhed: "kr/md.", std: 0, max: 1e10 },
  faste_md: { navn: "Faste omkostninger", enhed: "kr/md.", std: 6000, max: 1e10 },
  momsfri_pct: { navn: "Faste omkostninger uden moms", enhed: "% af de faste", std: 0, max: 100, pct: true },
  startinvestering: { navn: "Startinvestering", enhed: "kr", std: 50000, max: 1e11 },
  egenkapital: { navn: "Egne penge", enhed: "kr", std: 100000, max: 1e11 },
  laan: { navn: "Lån", enhed: "kr", std: 0, max: 1e11 },
  rente_pct: { navn: "Rente", enhed: "% pr. år", std: 7, max: 60, pct: true },
  loebetid_md: { navn: "Lånets løbetid", enhed: "md.", std: 60, max: 480, min: 1 },
  skat_pct: { navn: "Selskabsskat", enhed: "%", std: SKAT.pct, max: 80, pct: true },
  afskriv_aar: { navn: "Afskrivning af startinvestering", enhed: "år", std: 0, max: 50 },
  moms_pct: { navn: "Moms i kassen", enhed: "%", std: 0, max: 50, pct: true },
  moms_periode_md: { navn: "Momsperiode", enhed: "md.", std: 3, max: 6, min: 1 },
  debitor_dage: { navn: "Kundernes betalingsfrist", enhed: "dage", std: 0, max: 365 },
  lager_dage: { navn: "Dage på lager", enhed: "dage", std: 0, max: 720 },
  kreditor_dage: { navn: "Frist hos leverandører", enhed: "dage", std: 0, max: 365 },
  prisstigning_pct_aar: { navn: "Prisstigning", enhed: "% pr. år", std: 0, max: 100, min: -50, pct: true },
  loenstigning_pct_aar: { navn: "Lønstigning", enhed: "% pr. år", std: 0, max: 100, pct: true },
  omkostningsstigning_pct_aar: { navn: "Stigning i omkostninger", enhed: "% pr. år", std: 0, max: 100, pct: true },
};
export const FELTER = Object.keys(FELT);

/** "25.000", "10,000", "1,5 mio", "25k" → tal, ellers null. */
export function laesTal(v) {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  const m = String(v ?? "").trim().toLowerCase().match(/^(-?\d[\d.,\s]*)(mio\.?|million(?:er)?|mia\.?|k\b|t\.?kr|tusind)?/); if (!m) return null;
  let s = m[1].replace(/\s/g, "").replace(/[.,]$/, "");
  if (/^-?\d{1,3}([.,]\d{3})+$/.test(s)) s = s.replace(/[.,]/g, "");
  else if (/,\d+$/.test(s) && s.includes(".")) s = s.replace(/\./g, "").replace(",", ".");
  else if (/\.\d+$/.test(s) && s.includes(",")) s = s.replace(/,/g, "");
  else s = s.replace(",", ".");
  const n = Number(s), g = { mi: 1e6, k: 1e3, t: 1e3, tu: 1e3 };
  return Number.isFinite(n) ? n * (!m[2] ? 1 : m[2].startsWith("mia") ? 1e9 : g[m[2].slice(0, 2)] || g[m[2][0]] || 1) : null;
}
const klem = (k, v) => { const f = FELT[k]; return Math.max(f.min ?? 0, Math.min(f.max, v)); };
const produkt = (p) => ({ navn: String(p.navn || "Nyt produkt").slice(0, 80), pris: Math.max(0, laesTal(p.pris) || 0), nye_md: Math.max(0, laesTal(p.nye_md ?? p.nye_kunder_md) || 0), churn_pct: Math.max(0, Math.min(60, laesTal(p.churn_pct) || 0)),
  variabel_pct: Math.max(0, Math.min(100, laesTal(p.variabel_pct) || 0)), start_md: Math.max(1, Math.min(60, r0(laesTal(p.start_md) || 1))), investering: Math.max(0, laesTal(p.investering) || 0), abonnement: !!p.abonnement });

/** Kendte felter med fornuftige grænser. nul: felter, der ikke er oplyst, bliver 0 i stedet for standardtal (når brugeren selv giver tallene). */
export function rens(a = {}, { nul = false } = {}) {
  const ud = { model: /^(eng|salg|one)/i.test(a.model || "") ? "engangs" : "abonnement" };
  ud.laantype = /annu/i.test(a.laantype || "") ? "annuitet" : "serie";
  for (const k of FELTER) {
    const v = a[k] === "" || a[k] == null ? null : laesTal(a[k]);
    ud[k] = klem(k, v ?? (nul && !["loebetid_md", "skat_pct", "moms_periode_md", "max_nye_kunder_md"].includes(k) ? 0 : nul && k === "max_nye_kunder_md" ? FELT[k].max : FELT[k].std));
  }
  ud.loen_efter_md = (Array.isArray(a.loen_efter_md) ? a.loen_efter_md : []).filter((x) => x && typeof x === "object").slice(0, 12).map((x) => ({ maaned: Math.max(1, r0(laesTal(x.maaned) || 1)), beloeb: Math.max(0, laesTal(x.beloeb) || 0) }));
  ud.produkter = (Array.isArray(a.produkter) ? a.produkter : []).filter((x) => x && typeof x === "object").slice(0, 8).map(produkt);
  return ud;
}

/** Regn måned for måned. raa = afrund ikke (bruges til følsomhed). → { antagelser, maaneder, resume } */
export function regn(antagelser, { maaneder = 36 } = {}) {
  const a = rens(antagelser), n = Math.max(1, Math.min(120, r0(maaneder))), abo = a.model === "abonnement", rk = [];
  let kunder = a.start_kunder, kasse = a.egenkapital + a.laan - a.startinvestering, rest = a.laan, akk = 0, top = 0, nwcFoer = 0, fri = -a.startinvestering, tilbage = null, lav = kasse, lavMd = 0;
  const pk = a.produkter.map(() => 0), rmd = a.rente_pct / 1200, annu = rmd ? a.laan * rmd / (1 - (1 + rmd) ** -a.loebetid_md) : a.laan / a.loebetid_md;
  // Moms flytter kun penge i kassen: den lægges på salg og køb (ikke løn) og betales to måneder efter perioden. Købsmoms af startinvesteringen kommer retur dér.
  const mp = a.moms_pct / 100, per = Math.max(1, r0(a.moms_periode_md)), forfald = new Map(); let skyldig = -a.startinvestering * mp; kasse -= a.startinvestering * mp; fri -= a.startinvestering * mp; lav = kasse;
  for (let m = 1; m <= n; m++) {
    const aar = Math.floor((m - 1) / 12), fp = (1 + a.prisstigning_pct_aar / 100) ** aar, fl = (1 + a.loenstigning_pct_aar / 100) ** aar, fo = (1 + a.omkostningsstigning_pct_aar / 100) ** aar;
    const nye = Math.min(a.nye_kunder_md * (1 + a.vaekst_pct_md / 100) ** (m - 1), a.max_nye_kunder_md);
    kunder = abo ? kunder * (1 - a.churn_pct_md / 100) + nye : nye;
    let oms = kunder * a.pris * fp, vare = oms * a.vareforbrug_pct / 100, inv = 0; const abOms = abo ? oms : 0; let gentag = abOms;
    a.produkter.forEach((p, i) => { if (m < p.start_md) return; if (m === p.start_md) inv += p.investering; pk[i] = p.abonnement ? pk[i] * (1 - p.churn_pct / 100) + p.nye_md : p.nye_md; const o = pk[i] * p.pris * fp; oms += o; vare += o * p.variabel_pct / 100; if (p.abonnement) gentag += o; });
    const db = oms - vare, marketing = (nye * a.cac + a.marketing_fast_md) * fo, loen = (a.loen_md + a.loen_efter_md.reduce((s, x) => s + (m >= x.maaned ? x.beloeb : 0), 0)) * fl, faste = a.faste_md * fo;
    const ebitda = db - marketing - loen - faste, afskr = a.afskriv_aar > 0 && m <= a.afskriv_aar * 12 ? a.startinvestering / (a.afskriv_aar * 12) : 0, rente = rest * a.rente_pct / 1200, afdrag = Math.min(rest, a.laantype === "annuitet" ? annu - rente : a.laan / a.loebetid_md);
    rest -= afdrag; akk += ebitda - afskr - rente;
    const skat = Math.max(0, akk - Math.max(top, 0)) * a.skat_pct / 100; top = Math.max(top, akk);        // underskud trækkes fra, før der betales skat; samme krone beskattes kun én gang
    const nwc = (oms * a.debitor_dage + vare * a.lager_dage - vare * a.kreditor_dage) / 30, dN = nwc - nwcFoer; nwcFoer = nwc;
    const momsNu = (oms - vare - marketing - faste * (1 - a.momsfri_pct / 100) - inv) * mp; skyldig += momsNu; if (m % per === 0) { forfald.set(m + 2, skyldig); skyldig = 0; } const momsKasse = momsNu - (forfald.get(m) || 0);
    kasse += ebitda - skat - rente - afdrag - dN - inv + momsKasse; fri += ebitda - skat - dN - inv + momsKasse;
    if (tilbage === null && fri >= 0) tilbage = m; if (tilbage !== null && fri < 0) tilbage = null;
    if (kasse < lav) { lav = kasse; lavMd = m; }
    rk.push({ maaned: m, nye, kunder, omsaetning: oms, gentagen: gentag, vareforbrug: vare, daekningsbidrag: db, marketing, loen, faste, ebitda, afskrivning: afskr, renter: rente, skat, resultat: ebitda - afskr - rente - skat, afdrag, arbejdskapital: dN, investering: inv, moms: momsKasse, likviditet: kasse });
  }
  const sum = (k, f = 0, t = n) => rk.slice(f, t).reduce((s, x) => s + x[k], 0), gm = 1 - a.vareforbrug_pct / 100, bidrag = a.pris * gm, faste = a.loen_md + a.faste_md + a.marketing_fast_md;
  const ltv = abo && a.churn_pct_md > 0 ? bidrag / (a.churn_pct_md / 100) : abo ? null : bidrag, be = rk.find((x) => x.ebitda > 0)?.maaned ?? null;
  let varig = null; for (let i = n - 1; i >= 0 && rk[i].ebitda > 0; i--) varig = i + 1;
  const oms = sum("omsaetning"), aarene = Array.from({ length: Math.ceil(n / 12) }, (_, i) => { const f = i * 12, t = Math.min(n, f + 12); return { aar: i + 1, omsaetning: r0(sum("omsaetning", f, t)), daekningsbidrag: r0(sum("daekningsbidrag", f, t)), ebitda: r0(sum("ebitda", f, t)), skat: r0(sum("skat", f, t)), resultat_efter_skat: r0(sum("resultat", f, t)), kunder_ultimo: r0(rk[t - 1].kunder), likviditet: r0(rk[t - 1].likviditet) }; });
  return { antagelser: a, maaneder: rk.map((x) => Object.fromEntries(Object.entries(x).map(([k, v]) => [k, ["nye", "kunder"].includes(k) ? r1(v) : r0(v)]))), resume: {
    aar: aarene, omsaetning: r0(oms), resultat: r0(sum("resultat")), ebitda: r0(sum("ebitda")),
    break_even_maaned: be, varig_break_even_maaned: varig, break_even_kunder: bidrag > 0 ? Math.ceil(faste / bidrag - 1e-9) : null, tilbagebetalt_maaned: tilbage,
    laveste_likviditet: r0(lav), laveste_likviditet_maaned: lavMd, kapitalbehov: Math.max(0, r0(-lav)), likviditet_slut: r0(kasse),
    bruttomargin_pct: oms ? r1(sum("daekningsbidrag") / oms * 100) : null, nettomargin_pct: oms ? r1(sum("resultat") / oms * 100) : null, daekning_pr_kunde: r0(bidrag),
    ltv: ltv == null ? null : r0(ltv), cac: r0(a.cac), ltv_cac: a.cac && ltv != null ? r1(ltv / a.cac) : null, payback_maaneder: abo && bidrag > 0 && a.cac ? r1(a.cac / bidrag) : null,
    mrr_slut: abo ? r0(rk.at(-1).gentagen) : null, arr_slut: abo ? r0(rk.at(-1).gentagen * 12) : null, laanerest: r0(rest) } };
}

/** Det, der skal stå ved ethvert finansielt resultat. */
export function stempel({ maaneder = 36, scenarie = "forventet", kilder = {}, nu = Date.now(), antagelser = {} } = {}) {
  const sat = FELTER.filter((k) => !kilder[k] || ["standard", "skoen", "nul"].includes(kilder[k].slags)), kendt = FELTER.filter((k) => kilder[k] && ["bruger", "kilde", "forsoeg"].includes(kilder[k].slags));
  return { valuta: VALUTA, periode: `${maaneder} måneder fra start`, maaneder, scenarie, tid: new Date(nu).toISOString(), kendt: kendt.length, skoen: sat.length,
    metode: `Månedsmodel ekskl. moms: kunder × pris − direkte omkostninger − markedsføring − løn − faste omkostninger. Skat beregnes af overskud efter tidligere underskud, afskrivning og renter. ${antagelser.laantype === "annuitet" ? "Lånet er et annuitetslån med fast ydelse." : "Lånet afdrages med lige store beløb."} ${antagelser.moms_pct ? `Moms på ${String(antagelser.moms_pct).replace(".", ",")} % er med i kassen og betales to måneder efter hver periode på ${antagelser.moms_periode_md} måneder; tjek dine egne frister hos Skattestyrelsen.` : "Moms er ikke med i kassen."}`,
    skat: `${String(antagelser.skat_pct ?? SKAT.pct).replace(".", ",")} % (antagelse, ikke en påstand om gældende lov)`,
    usikkerhed: kendt.length >= 8 ? "middel" : "høj" };
}

// ---------------- Scenarier, følsomhed og risiko ----------------
export const SCENARIER = {
  forsigtig: { navn: "Forsigtig", f: { vaekst_pct_md: 0.5, churn_pct_md: 1.5, cac: 1.4, pris: 0.9 } },
  forventet: { navn: "Forventet", f: {} },
  optimistisk: { navn: "Optimistisk", f: { vaekst_pct_md: 1.4, churn_pct_md: 0.7, cac: 0.8, pris: 1.05 } },
};
export const medFaktor = (a, f) => { const ud = { ...a }; for (const [k, x] of Object.entries(f)) ud[k] = a[k] * x; return ud; };
export function scenarier(antagelser, { maaneder = 36, egne = [] } = {}) {
  const a = rens(antagelser), ud = Object.entries(SCENARIER).map(([id, s]) => ({ id, navn: s.navn, ...regn(medFaktor(a, s.f), { maaneder }).resume }));
  return [...ud, ...egne.slice(0, 5).map((e, i) => ({ id: `eget${i + 1}`, navn: String(e.navn || `Eget ${i + 1}`).slice(0, 60), eget: true, ...regn({ ...a, ...(e.patch || {}) }, { maaneder }).resume }))];
}
const FOELS = ["pris", "nye_kunder_md", "vaekst_pct_md", "churn_pct_md", "vareforbrug_pct", "cac", "marketing_fast_md", "loen_md", "faste_md", "startinvestering", "rente_pct", "debitor_dage"];
/** Hver antagelse ±udsving for sig. Størst virkning på resultatet først. */
export function foelsomhed(antagelser, { maaneder = 36, udsving = 0.2 } = {}) {
  const a = rens(antagelser), g = regn(a, { maaneder }).resume, m = (k, f) => regn({ ...a, [k]: a[k] * f }, { maaneder }).resume;
  return FOELS.filter((k) => a[k] && !(k === "churn_pct_md" && a.model !== "abonnement")).map((k) => { const l = m(k, 1 - udsving), h = m(k, 1 + udsving); return { k, navn: FELT[k].navn, lav: l.resultat - g.resultat, hoej: h.resultat - g.resultat, kasse: Math.min(l.laveste_likviditet, h.laveste_likviditet) - g.laveste_likviditet, virkning: Math.max(Math.abs(l.resultat - g.resultat), Math.abs(h.resultat - g.resultat)) }; }).filter((x) => x.virkning > 0 || x.kasse < 0).sort((x, y) => y.virkning - x.virkning);
}
/** Fast talrække, så samme antagelser altid giver samme svar. */
function tilfaeldig(fro) { let s = fro >>> 0; return () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const SPREDNING = { pris: 0.1, nye_kunder_md: 0.4, vaekst_pct_md: 0.5, churn_pct_md: 0.4, vareforbrug_pct: 0.2, cac: 0.4, faste_md: 0.15, loen_md: 0.1 };
/** Mange udfald, hvor antagelserne svinger samtidig. Spredningen er valgt af Jarvis, så procenterne er en pejling og ikke en sandsynlighed for virkeligheden. */
export function risiko(antagelser, { maaneder = 36, antal = 400, fro = 7 } = {}) {
  const a = rens(antagelser), rnd = tilfaeldig(fro), ud = [];
  for (let i = 0; i < antal; i++) { const x = { ...a }; for (const [k, s] of Object.entries(SPREDNING)) x[k] = a[k] * (1 + s * (rnd() + rnd() - 1)); const r = regn(x, { maaneder }).resume; ud.push([r.laveste_likviditet, r.likviditet_slut, r.resultat]); }
  const q = (i, p) => ud.map((x) => x[i]).sort((x, y) => x - y)[Math.min(antal - 1, Math.floor(p * antal))], pct = (f) => r0(ud.filter(f).length / antal * 100);
  return { antal, holder_pct: pct((x) => x[0] >= 0), overskud_pct: pct((x) => x[2] > 0), kasse: { p10: q(1, 0.1), p50: q(1, 0.5), p90: q(1, 0.9) }, spredning: SPREDNING };
}

// ---------------- "Hvad hvis" med almindelige ord ----------------
const ORD = [
  ["momsfri_pct", /momsfri\w*/i],
  ["prisstigning_pct_aar", /prisstigning(?:en)? (?:om året|pr\.? år|årligt)|inflation/i],
  ["loenstigning_pct_aar", /lønstigning(?:en)?/i],
  ["cac", /\bcac\b|anskaffelsespris|pris(?:en)? (?:for at få|pr\.? ny) (?:en )?(?:ny )?kunde|(?:koster|kost) (?:\S+ ){0,4}at få en (?:ny )?kunde|acquisition cost/i],
  ["max_nye_kunder_md", /(?:højst|maks\.?|max) (?:\S+ )?nye kunder/i],
  ["vaekst_pct_md", /vækst(?:en|rate)?|growth/i],
  ["churn_pct_md", /churn|frafald|opsigelser|kunder(?:ne)? (?:der )?(?:stopper|forlader)/i],
  ["start_kunder", /start(?:er)? med (?:\S+ )?kunder|kunder (?:ved|fra) start|startkunder/i],
  ["nye_kunder_md", /nye kunder|kundetilgang|kundeanskaffelse|kunder (?:om måneden|pr\.? måned|i måneden|hver måned)|customer acquisition|new customers|salg (?:om måneden|pr\.? måned)|antal(?:let af)? kunder|flere kunder|færre kunder/i],
  ["vareforbrug_pct", /vareforbrug|direkte omkostninger|variable omkostninger|materialeomkostninger|cogs|variable costs?/i],
  ["marketing_fast_md", /markedsføring\w*|marketing\w*|annoncebudget|reklame\w*/i],
  ["loen_md", /løn(?:nen|ninger(?:ne)?|omkostning\w*|udgift\w*)?(?![\p{L}])|wages?|salar(?:y|ies)|personaleomkostning\w*/iu],
  ["rente_pct", /rente(?:n|sats)?(?![\p{L}])|interest rate/iu],
  ["loebetid_md", /løbetid(?:en)?/i],
  ["laan", /(?<![\p{L}])lån(?:et)?(?![\p{L}])|låner|loan/iu],
  ["skat_pct", /skat(?:ten|teprocent\w*)?(?![\p{L}])|tax/iu],
  ["afskriv_aar", /afskriv\w*/i], ["lager_dage", /lager\w*/i], ["kreditor_dage", /leverandør(?:frist|kredit)\w*|frist hos leverandør\w*/i],
  ["debitor_dage", /betalingsfrist\w*|kredittid\w*|kunderne betaler (?:først )?efter/i],
  ["faste_md", /faste (?:omkostninger|udgifter)|fixed costs?|husleje\w*/i],
  ["egenkapital", /egenkapital\w*|start ?budget\w*|budget(?:tet)?(?![\p{L}])|start ?kapital\w*|egne penge|startup budget|kapital(?:en)?(?![\p{L}])/iu],
  ["startinvestering", /start ?investering\w*|investering(?:en)?(?![\p{L}])|opstartsomkostning\w*|initial investment/iu],
  ["moms_periode_md", /momsperiode\w*/i],
  ["pris", /pris(?:en|er|erne)?(?![\p{L}])|prices?|timepris\w*|abonnement(?:et)?(?: til| koster)/iu],
];
const TAL = "(-?\\d[\\d.,]*(?:\\s\\d{3})*\\s*(?:mio\\.?|mia\\.?|k(?![\\p{L}])|tusind)?)", OP = /stig|hæv|øg|op(?![\p{L}])|mere|højere|flere|vokse|increas|rais|higher/iu, NED = /fald|sænk|ned(?![\p{L}])|mindre|lavere|færre|reducer|billigere|decreas|lower|drop/iu;
/** Perioden i måneder ("over 36 måneder", "3 år", "60 months"), ellers null. */
export function periode(t) { const m = String(t).match(/(?:over|for|i|næste|på)?\s*(\d{1,3})\s*(måned\w*|md\.?|months?|år(?![\p{L}])|years?)/iu); if (!m) return null; const n = /^(å|y)/i.test(m[2]) ? +m[1] * 12 : +m[1]; return n >= 6 && n <= 120 ? n : null; }
const VAL = { EUR: "€|euro(?:s)?|eur", USD: "\\$|dollars?|usd", GBP: "£|pund|gbp", SEK: "svenske? kr(?:oner)?\\.?|sek", NOK: "norske? kr(?:oner)?\\.?|nok" };
/** Beløb i fremmed valuta: hvilke valutaer nævnes, og teksten regnet om til kroner. kurs(v) = kroner pr. enhed. Ukendt kurs → null. */
export const valutaer = (t) => Object.keys(VAL).filter((v) => new RegExp(`(?:\\d\\s*(?:${VAL[v]})(?![\\p{L}])|(?:${VAL[v]})\\s*\\d)`, "iu").test(t));
export function tilKroner(tekst, kurs) {
  let t = String(tekst), linjer = [];
  for (const v of valutaer(t)) { const k = kurs(v); if (!(k > 0)) return null; const om = (hel, n) => { const x = laesTal(n); if (x == null) return hel; const kr = Math.round(x * k * 100) / 100; linjer.push(`${talTekst(x)} ${v} = ${talTekst(kr)} kr (kurs ${talTekst(k)})`); return `${String(kr).replace(".", ",")} kr`; }; t = t.replace(new RegExp(`(\\d[\\d.,]*)\\s*(?:${VAL[v]})(?![\\p{L}])`, "giu"), om).replace(new RegExp(`(?:${VAL[v]})\\s*(\\d[\\d.,]*\\d|\\d)`, "giu"), om); }
  return { tekst: t, linjer };
}
/** Læs ændringer i en sætning. → { patch, linjer: [tekst], maaneder, antaget: [tekst] }. Forstår den intet, er patch tom. */
export function aendringer(tekst, nu = {}) {
  const a = rens(nu), patch = {}, linjer = [], antaget = [], t = String(tekst || "");
  const maaneder = /måned|month|(?:over|næste|for)\s+\d+\s*(?:år|year)/i.test(t) && !/løbetid|afskriv/i.test(t) ? periode(t) : null;
  for (const led of t.split(/\s+(?:og|samt|and)\s+|;|\n|,\s+|(?<=\D)\.\s+/i)) {
    const hit = ORD.find(([, r]) => r.test(led)); if (!hit) continue;
    const [k] = hit, f = FELT[k], gl = a[k], ren = led.replace(/(?:over|de næste|i)\s+\d+\s*(?:måneder|months)/gi, " ");
    const op = OP.test(ren), ned = !op && NED.test(ren), x = ren.match(/fordobl|dobbelt|double/i) ? 2 : ren.match(/halver|halvt|halve/i) ? 0.5 : ren.match(/tredobl|triple/i) ? 3 : null;
    const pct = ren.match(new RegExp(TAL + "\\s*(?:%|procent(?!point)|percent)", "iu")), pp = ren.match(new RegExp(TAL + "\\s*(?:procentpoint|pp\\b)", "iu")), til = ren.match(new RegExp("(?:til|på|er|bliver|når|rammer|=|to|reaches|koster|med|:)\\s*(?:ca\\.?\\s*)?" + TAL, "iu"));
    const foerst = ren.match(new RegExp(TAL, "iu")), n = (m) => laesTal(m?.[1]); let ny = null;
    if (x) ny = gl * x;
    else if (pp) ny = gl + (ned ? -1 : 1) * n(pp);
    else if (f.pct && pct) ny = (op || ned) && /\bmed\b|\bby\b/i.test(ren) ? gl + (ned ? -1 : 1) * n(pct) : n(pct);      // "churn stiger med 2 %" = 2 procentpoint
    else if (pct && (op || ned)) ny = gl * (1 + (ned ? -1 : 1) * n(pct) / 100);
    else if (!pct && (op || ned) && /\bmed\b|\bby\b/i.test(ren) && foerst) ny = gl + (ned ? -1 : 1) * n(foerst);
    else if (!pct && (til || foerst)) ny = n(til || foerst);
    else if ((op || ned) && !pct) { ny = f.pct ? gl + (ned ? -1 : 1) * Math.max(1, gl * 0.1) : gl * (ned ? 0.9 : 1.1); antaget.push(`${f.navn}: du nævnte ikke hvor meget, så jeg brugte 10 %.`); }
    if (ny == null || !Number.isFinite(ny)) continue;
    if (k === "loebetid_md" && /år|year/i.test(ren)) ny *= 12;
    ny = klem(k, Math.round(ny * 100) / 100); if (ny === gl && !foerst) continue;
    patch[k] = ny; if (x === null && f.pct && pct && /\bmed\b/i.test(ren) && (op || ned)) antaget.push(`${f.navn}: “med ${pct[1].trim()} %” er læst som procentpoint.`);
    linjer.push(`${f.navn}: ${talTekst(gl)} → ${talTekst(ny)} ${f.enhed}`);
  }
  if (/annuitet/i.test(t)) { patch.laantype = "annuitet"; linjer.push("Lånet: annuitet med fast ydelse"); } else if (/serielån|lige store afdrag/i.test(t)) { patch.laantype = "serie"; linjer.push("Lånet: lige store afdrag"); }
  { const m = t.match(/(\d+(?:[.,]\d+)?)\s*%\s*moms(?![\p{L}])/iu); if (m || /(?:med|regn|medregn|tag|with)\b.{0,12}(?<!inkl\. )(?<!ekskl\. )(?:moms|vat)(?![\p{L}])/iu.test(t)) { patch.moms_pct = m ? laesTal(m[1]) : 25; linjer.push(`Moms i kassen: ${talTekst(patch.moms_pct)} %`); } else if (/uden moms i kassen|fjern momsen/i.test(t)) { patch.moms_pct = 0; linjer.push("Moms i kassen: slået fra"); } }
  if (/engangssalg|one.?time/i.test(t)) patch.model = "engangs"; else if (/abonnement(?:smodel)?(?: i stedet)|subscription model/i.test(t)) patch.model = "abonnement";
  return { patch, linjer, maaneder, antaget };
}
export const talTekst = (v) => (Math.round(v * 100) / 100).toLocaleString("da-DK");

// ---------------- Andre regnestykker ----------------
/** Værdi af en virksomhed: multipel, tilbagediskonteret pengestrøm og egenkapital. Multipler og afkastkrav er antagelser. */
export function vaerdi(t = {}) {
  const v = (k, d = 0) => laesTal(t[k]) ?? d, eb = v("ebitda"), g = v("vaekst_pct", 2) / 100, r = Math.max(0.03, v("afkastkrav_pct", 15) / 100), gl = v("gaeld") - v("likvider"), mul = [v("multipel_lav", 3), v("multipel", 4), v("multipel_hoej", 5)].sort((a, b) => a - b), inv = v("investeringer_aar"), sk = v("skat_pct", SKAT.pct) / 100, evig = Math.min(0.02, r - 0.01);
  const dcf = (gg, rr) => { let s = 0, f = 0; for (let i = 1; i <= 5; i++) { f = eb * (1 + gg) ** i * (1 - sk) - inv; s += f / (1 + rr) ** i; } return s + f * (1 + evig) / (rr - evig) / (1 + rr) ** 5; };
  const oms = v("omsaetning"), d = [dcf(g - 0.03, r + 0.03), dcf(g, r), dcf(g + 0.02, Math.max(evig + 0.02, r - 0.02))], pris = v("pris"), laan = pris * v("belaaning_pct", 60) / 100, ydelse = laan ? laan / v("loebetid_aar", 7) + laan * v("rente_pct", 8) / 100 : 0;
  return { multipler: mul, multipel: mul.map((m) => r0(eb * m - gl)), dcf: d.map((x) => r0(x - gl)), egenkapital: t.egenkapital == null ? null : r0(v("egenkapital")), margin_pct: oms ? r1(eb / oms * 100) : null, nettogaeld: r0(gl), afkastkrav_pct: r1(r * 100), vaekst_pct: r1(g * 100),
    ...(pris ? { pris: r0(pris), pris_multipel: eb > 0 ? r1((pris + gl) / eb) : null, tilbagebetaling_aar: eb > 0 ? r1(pris / (eb * (1 - sk))) : null, daekning_ydelse: ydelse ? r1((eb * (1 - sk) - inv) / ydelse) : null } : {}) };
}
/** Hvad en automatisering giver. */
export function autoRoi(t = {}) {
  const v = (k, d = 0) => laesTal(t[k]) ?? d, timer = v("timer_uge") * 46 * Math.min(1, v("andel_pct", 60) / 100), spar = timer * v("timeloen", 250), drift = v("drift_md") * 12, pris = v("pris"), netto = spar - drift;
  return { timer_aar: r0(timer), besparelse_aar: r0(spar), drift_aar: r0(drift), netto_aar: r0(netto), tilbagebetalt_md: netto > 0 ? r1(pris / (netto / 12)) : null, netto_3aar: r0(netto * 3 - pris), pris: r0(pris), andel_pct: v("andel_pct", 60), timeloen: v("timeloen", 250) };
}
/** Kiloprisen for hvert materiale læst ud af teksten: "stål 25 kr/kg og aluminium 60 kr pr. kg". Én pris uden navn gælder alt. */
export function kiloPriser(t) { return [...String(t).matchAll(/([\p{L}]{3,})?\s*(?:er|til|på|koster|:|=)?\s*(\d[\d.,]*)\s*(?:kr\.?|kroner)?\s*(?:\/|pr\.?\s*|per\s*|i )(?:kg|kilo(?:et)?)(?![\p{L}])/giu)].map((m) => ({ ord: /^(?:til|koster|med|pris|kiloprisen|prisen|og)$/i.test(m[1] || "") ? "" : (m[1] || "").toLowerCase(), pris: laesTal(m[2]) })).filter((x) => x.pris > 0); }
/** Styklisten fra Jarvis Labs → materialer efter vægt og en liste over det, der skal købes. Priser gættes aldrig: det, der mangler, står i mangler. */
export function fraStykliste(liste, priser = [], { koeb = null, spild_pct = 10 } = {}) {
  const m = new Map(), indkoeb = [], mangler = []; for (const r of liste) { if (r.slags !== "Fremstilles") { indkoeb.push({ navn: r.navn, antal: r.antal }); continue; } const x = m.get(r.mat) || { mat: r.mat, kg: 0, uden: 0 }; if (r.samlet == null) x.uden += r.antal; else x.kg += r.samlet; m.set(r.mat, x); }
  const en = priser.length === 1 && !priser[0].ord ? priser[0].pris : null, mat = [...m.values()].map((x) => { const p = priser.find((q) => q.ord && (x.mat.toLowerCase().includes(q.ord) || (q.ord === "stål" && /^s\d{3}|stål|c45|42crmo/i.test(x.mat)) || (/^alu/.test(q.ord) && /alu|en aw/i.test(x.mat))))?.pris ?? en, kg = x.kg * (1 + spild_pct / 100); if (p == null) mangler.push(`kiloprisen på ${x.mat}`); if (x.uden) mangler.push(`vægten på ${x.uden} dele i ${x.mat}`); return { mat: x.mat, kg: Math.round(kg * 1000) / 1000, pris: p, beloeb: p == null ? null : kg * p }; });
  if (indkoeb.length && koeb == null) mangler.push(`prisen på ${indkoeb.reduce((s, x) => s + x.antal, 0)} indkøbte dele`); return { mat, indkoeb, mangler, spild_pct, koeb, materialer: mat.reduce((s, x) => s + (x.beloeb || 0), 0) + (koeb || 0) };
}
/** Et fysisk produkts økonomi pr. stk. og break-even i antal. */
export function produktkalkule(t = {}) {
  const v = (k, d = 0) => laesTal(t[k]) ?? d, loen = v("minutter") / 60 * v("timeloen", 250), stk = v("materialer") + loen + v("emballage") + v("fragt"), spild = stk * v("spild_pct") / 100, kost = stk + spild + v("andre"), pris = v("pris"), gebyr = pris * v("salgsgebyr_pct") / 100, bidrag = pris - kost - gebyr, fast = v("vaerktoej") + v("udvikling");
  return { kostpris: Math.round(kost * 100) / 100, loen: Math.round(loen * 100) / 100, bidrag: Math.round(bidrag * 100) / 100, margin_pct: pris ? r1(bidrag / pris * 100) : null, break_even_stk: bidrag > 0 ? Math.ceil(fast / bidrag) : null, faste: r0(fast), mindstepris: Math.ceil(kost / (1 - Math.min(0.9, (v("oensket_margin_pct", 40) + v("salgsgebyr_pct")) / 100))) };
}
const Zcdf = (z) => { const t = 1 / (1 + 0.2316419 * Math.abs(z)), d = 0.3989423 * Math.exp(-z * z / 2), p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274)))); return z > 0 ? 1 - p : p; };
/** Resultatet af et forsøg mod et mål i procent. Dommen følger det 95 %-interval, som så få besøgende giver – ikke kun procenten. */
export function forsoegResultat({ besoeg, ja, maal_pct, besoeg_b, ja_b } = {}) {
  const n = laesTal(besoeg) || 0, k = laesTal(ja) || 0; if (n <= 0 || k < 0 || k > n) return null;
  const z = 1.96, p = k / n, d = 1 + z * z / n, c = (p + z * z / (2 * n)) / d, h = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / d, m = laesTal(maal_pct), ud = { pct: r1(p * 100), lav: r1((c - h) * 100), hoej: r1((c + h) * 100), n, ja: k };
  if (m != null) ud.dom = ud.lav >= m ? "bestået" : ud.hoej < m ? "dumpet" : "for tidligt at sige";
  const n2 = laesTal(besoeg_b) || 0, k2 = laesTal(ja_b) || 0;
  if (n2 > 0 && k2 <= n2) { const q = k2 / n2, pp = (k + k2) / (n + n2), se = Math.sqrt(pp * (1 - pp) * (1 / n + 1 / n2)), zz = se ? (q - p) / se : 0, pv = 2 * (1 - Zcdf(Math.abs(zz))); ud.b = { pct: r1(q * 100), n: n2, ja: k2 }; ud.p = Math.round(pv * 1000) / 1000; ud.ab = pv < 0.05 ? (q > p ? "B er bedst" : "A er bedst") : "ingen sikker forskel"; }
  return ud;
}
/** Hvor mange besøgende pr. udgave, før man kan se forskel på basis_pct og oensket_pct (95 % sikkerhed, 80 % styrke)? */
export function stikproeve(basis_pct, oensket_pct) { const a = basis_pct / 100, b = oensket_pct / 100; if (!(a > 0 && b > 0 && a < 1 && b < 1) || a === b) return null; return Math.ceil((1.96 + 0.84) ** 2 * (a * (1 - a) + b * (1 - b)) / (a - b) ** 2); }

/** Budgettet som ark til Excel (xlsx.js). */
export function regneark(navn, antagelser, kilder = {}, { maaneder = 36 } = {}) {
  const R = regn(antagelser, { maaneder }), h = (...t) => t.map((v) => ({ v, s: 1 })), kr = (v) => ({ v, s: 4 }), T = (v) => [{ v, s: 2 }], S = stempel({ maaneder, kilder, antagelser: R.antagelser }), K = { bruger: "Oplyst af dig", kilde: "Fra kilde", forsoeg: "Målt i forsøg", skoen: "Skøn", standard: "Jarvis' standardtal", nul: "Ikke oplyst (0)" };
  return [
    { navn: "Antagelser", bredder: [40, 16, 16, 24, 60], frys: 3, rows: [T(navn), [], h("Antagelse", "Værdi", "Enhed", "Grundlag", "Kilde"), ...FELTER.map((k) => [FELT[k].navn, R.antagelser[k], FELT[k].enhed, K[kilder[k]?.slags] || K.standard, kilder[k]?.url || kilder[k]?.note || ""]), [], ["Metode", S.metode], ["Skat", S.skat], ["Regnet", S.tid], ["Valuta", S.valuta]] },
    { navn: "Pr. år", bredder: [8, 16, 18, 16, 14, 18, 14, 16], frys: 1, rows: [h("År", "Omsætning", "Dækningsbidrag", "EBITDA", "Skat", "Efter skat", "Kunder", "Likviditet"), ...R.resume.aar.map((y) => [y.aar, kr(y.omsaetning), kr(y.daekningsbidrag), kr(y.ebitda), kr(y.skat), kr(y.resultat_efter_skat), y.kunder_ultimo, kr(y.likviditet)])] },
    { navn: "Pr. måned", bredder: [8, ...Array(18).fill(14)], frys: 1, rows: [h("Måned", "Nye", "Kunder", "Omsætning", "Heraf gentagen", "Vareforbrug", "Dækningsbidrag", "Marketing", "Løn", "Faste", "EBITDA", "Afskrivning", "Renter", "Skat", "Resultat", "Afdrag", "Arbejdskapital", "Investering", "Moms", "Likviditet"), ...R.maaneder.map((x) => Object.values(x))] },
    { navn: "Scenarier", bredder: [18, 18, 18, 16, 16], frys: 1, rows: [h("Scenarie", "Omsætning", "Resultat", "Break-even md.", "Kapitalbehov"), ...scenarier(R.antagelser, { maaneder }).map((s) => [s.navn, kr(s.omsaetning), kr(s.resultat), s.break_even_maaned ?? "ikke i perioden", kr(s.kapitalbehov)])] },
  ];
}
