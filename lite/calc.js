// Bygningsberegninger. Rene funktioner uden afhængigheder, så de kan testes (node --test).
// Bemærk: forenklede håndberegninger til overslag. Endelig dokumentation skal følge DS/EN ISO 6946,
// Eurocodes og BR18 – og bærende konstruktioner skal eftervises af en statiker.

/** Overgangsisolanser (m²K/W) efter DS/EN ISO 6946 */
export const RS = {
  vaeg: { rsi: 0.13, rse: 0.04, label: "Væg (vandret varmestrøm)" },
  tag: { rsi: 0.10, rse: 0.04, label: "Loft/tag (opadgående varmestrøm)" },
  gulv: { rsi: 0.17, rse: 0.04, label: "Gulv over det fri (nedadgående varmestrøm)" },
};

/** Typiske λ-værdier (W/mK). Brug altid producentens deklarerede værdi når den kendes. */
export const LAMBDA = {
  "Mineraluld (klasse 37)": 0.037,
  "Mineraluld (klasse 34)": 0.034,
  "Træfiberisolering": 0.038,
  "Papirisolering": 0.040,
  "PIR-isolering": 0.022,
  "EPS (klasse 34)": 0.034,
  "Konstruktionstræ (fyr/gran)": 0.13,
  "Krydsfiner": 0.13,
  "OSB": 0.13,
  "Gipsplade": 0.25,
  "Fibergips": 0.32,
  "Beton": 1.8,
  "Letbeton": 0.18,
  "Tegl (massiv)": 0.6,
  "Hulrum ventileret (medregnes ikke)": 0,
};

/**
 * U-værdi for lagdelt konstruktion. Lag: {navn, d_mm, lambda, traeandel?, lambdaTrae?}
 * Lag med træandel (stolper/spær i isoleringen) regnes forenklet med arealvægtet λ.
 * Lag efter et ventileret hulrum (udvendig beklædning) skal udelades – Rse dækker dem.
 */
export function uValue(lag, type = "vaeg") {
  const rs = RS[type] || RS.vaeg;
  const rows = lag.filter((l) => l.lambda > 0 && l.d_mm > 0).map((l) => {
    const f = Math.min(Math.max((l.traeandel || 0) / 100, 0), 1);
    const lam = f > 0 ? (1 - f) * l.lambda + f * (l.lambdaTrae || 0.13) : l.lambda;
    const R = l.d_mm / 1000 / lam;
    return { ...l, lambdaEff: lam, R };
  });
  const Rtot = rs.rsi + rs.rse + rows.reduce((s, r) => s + r.R, 0);
  return { U: 1 / Rtot, Rtot, rows, rsi: rs.rsi, rse: rs.rse };
}

/** BR18 bilag 2 – mindstekrav (W/m²K). Kilde: bygningsreglementet.dk, tabel 1–4. Kontrollér aktuel version. */
export const BR18_U = {
  nybyggeri: { label: "Nybyggeri – mindstekrav (§ 257, tabel 1)", vaeg: 0.30, tag: 0.20, skillevaeg: 0.40 },
  ombygning: { label: "Ombygning/forandring (tabel 3)", vaeg: 0.18, tag: 0.12, gulv: 0.10 },
  tilbygning: { label: "Ændret anvendelse/tilbygning, rum > 15 °C (tabel 2)", vaeg: 0.15, tag: 0.12, gulv: 0.10 },
  sommerhus: { label: "Sommerhus/feriebolig (tabel 4)", vaeg: 0.25, tag: 0.15, skillevaeg: 0.40 },
};

/** Trappe: etagehøjde (mm) → trin. Bruger tommelfingerreglen 2·stigning + grund ≈ 620 mm. */
export function stairs(etagehoejde_mm, { maalStigning = 180, skridt = 620, faellesAdgangsvej = false } = {}) {
  if (!(etagehoejde_mm > 0)) throw new Error("Angiv etagehøjden i mm");
  const n = Math.max(1, Math.ceil(etagehoejde_mm / maalStigning));
  const stigning = etagehoejde_mm / n;
  const grund = skridt - 2 * stigning;
  const warnings = [];
  if (faellesAdgangsvej && stigning > 180) warnings.push("BR18 § 57: stigningen må højst være 0,18 m i fælles adgangsveje.");
  if (grund < 220) warnings.push("Grunden er meget lille – trappen bliver stejl. Overvej flere trin eller svingtrappe.");
  if (stigning > 210) warnings.push("Stigning over 210 mm er generelt for stejl til en almindelig boligtrappe.");
  return {
    antalStigninger: n, antalTrin: n - 1, stigning_mm: round(stigning, 1), grund_mm: round(grund, 0),
    loebelaengde_mm: round((n - 1) * grund, 0), hældning_grader: round(Math.atan(stigning / grund) * 180 / Math.PI, 1),
    warnings,
  };
}

/** Let skillevæg/forsatsvæg: materialeoverslag. Mål i meter/mm. */
export function wallMaterials({ laengde_m, hoejde_m, cc_mm = 600, pladeB_m = 0.9, pladeH_m = 2.4, lagPlader = 1,
  sider = 2, isoleret = true, spild_pct = 10 }) {
  if (!(laengde_m > 0 && hoejde_m > 0)) throw new Error("Angiv længde og højde");
  const k = 1 + spild_pct / 100;
  const stolper = Math.ceil((laengde_m * 1000) / cc_mm) + 1;
  const areal = laengde_m * hoejde_m;
  const plader = Math.ceil((areal * sider * lagPlader) / (pladeB_m * pladeH_m) * k);
  return {
    areal_m2: round(areal, 2), stolper, stolpe_lm: round(stolper * hoejde_m * k, 1),
    skinner_lm: round(2 * laengde_m * k, 1), plader, isolering_m2: isoleret ? round(areal * k, 1) : 0,
    skruer_ca: Math.ceil(plader * pladeB_m * pladeH_m * 25), // ca. 25 skruer pr. m² plade
  };
}

/** Saddeltag: tagflade, spær og lægter. */
export function roof({ laengde_m, bredde_m, haeldning_grader, udhaeng_m = 0.4, cc_spaer_mm = 900, lægteafstand_mm = 350, spild_pct = 5 }) {
  if (!(laengde_m > 0 && bredde_m > 0 && haeldning_grader > 0 && haeldning_grader < 75)) throw new Error("Ugyldige mål");
  const k = 1 + spild_pct / 100;
  const rad = haeldning_grader * Math.PI / 180;
  const vandretHalv = bredde_m / 2 + udhaeng_m;
  const spaerLaengde = vandretHalv / Math.cos(rad);
  const tagLaengde = laengde_m + 2 * udhaeng_m;
  const tagflade = 2 * spaerLaengde * tagLaengde;
  const antalSpaer = Math.ceil((laengde_m * 1000) / cc_spaer_mm) + 1;
  const raekkerLaegter = Math.ceil((spaerLaengde * 1000) / lægteafstand_mm) + 1;
  return {
    tagflade_m2: round(tagflade * k, 1), spaerlaengde_m: round(spaerLaengde, 2), antalSpaer,
    rygHoejde_m: round((bredde_m / 2) * Math.tan(rad), 2), laegter_lm: round(2 * raekkerLaegter * tagLaengde * k, 0),
  };
}

/** BR18 § 379: glasareal ≥ 10 % af gulvarealet (før korrektioner for skygge, lystransmittans mv.). */
export function daylight(gulvareal_m2, glasareal_m2) {
  const pct = (glasareal_m2 / gulvareal_m2) * 100;
  return { pct: round(pct, 1), ok: pct >= 10, mangler_m2: pct >= 10 ? 0 : round(gulvareal_m2 * 0.1 - glasareal_m2, 2) };
}

/** BR18 §§ 441–447 (boliger): grundluftskifte 0,3 l/s pr. m² og forceret udsugning. */
export function ventilation({ areal_m2, koekkener = 1, badWc = 1, wcUdenBad = 0, bryggers = 0 }) {
  const grund = 0.3 * areal_m2;
  const forceret = koekkener * 20 + badWc * 15 + wcUdenBad * 10 + bryggers * 10;
  return { grundluftskifte_ls: round(grund, 1), grundluftskifte_m3h: round(grund * 3.6, 0), forceretUdsugning_ls: forceret };
}

/** BR18 §§ 297–298 grænseværdier for nybyggeri (kg CO2e/m²/år), ansøgning fra 1. juli 2025. */
export const CO2_LIMITS = {
  "Enfamiliehus, række-/kæde-/dobbelthus, tiny house (≥ 150 m²)": { 2025: 6.7, 2027: 6.0, 2029: 5.4 },
  "Feriebolig under 150 m²": { 2025: 4.0, 2027: 3.6, 2029: 3.2 },
  "Etagebolig": { 2025: 7.5, 2027: 6.8, 2029: 6.1 },
  "Kontorbygning": { 2025: 7.5, 2027: 6.8, 2029: 6.1 },
  "Institution": { 2025: 8.0, 2027: 7.2, 2029: 6.4 },
};

export function round(v, d = 2) { const p = 10 ** d; return Math.round(v * p) / p; }

// ---------------- Rengøring (Success Cleaning) – samme tal som tilbudsberegneren ----------------
export const CLEAN_RATES = { // m² pr. time (vejledende produktivitet)
  "Erhverv – vedligehold": 150, "Privat – vedligehold": 65, "Butik/showroom": 120, "Hovedrengøring": 28, "Flytterengøring": 22,
};
export const CLEAN_FREQ = { "Engangs": 1, "Ugentligt": 4.33, "Hver 14. dag": 2.17, "Månedligt": 1 };
export const CLEAN_LISTS = {
  "Kontor": ["Tømme skraldespande og skifte poser", "Støvsuge gulve og tæpper", "Vaske hårde gulve", "Aftørre borde og kontaktflader", "Rengøre tekøkken", "Rengøre toiletter og håndvaske", "Fylde sæbe og papir op", "Aftørre dørhåndtag og lyskontakter", "Pudse glasdøre og spejle"],
  "Privat bolig": ["Støvsuge alle rum", "Vaske gulve", "Aftørre støv på overflader", "Rengøre badeværelse (brus, toilet, håndvask)", "Rengøre køkken (bordplade, vask, kogeplade)", "Tømme skrald", "Skifte håndklæder (hvis aftalt)"],
  "Trappeopgang": ["Feje/støvsuge trapper og reposer", "Vaske trappetrin", "Aftørre gelænder og håndlister", "Pudse indgangsdøre og ruder", "Aftørre postkasser og dørtelefon", "Fjerne spindelvæv i hjørner"],
  "Flytterengøring": ["Rengøre alle skabe ind- og udvendigt", "Afkalke og rengøre badeværelse", "Rengøre ovn, komfur og emhætte", "Pudse alle vinduer ind- og udvendigt", "Aftørre paneler, døre og karme", "Vaske alle gulve", "Fjerne kalk på armaturer"],
  "Butik/showroom": ["Støvsuge og vaske salgsgulv", "Pudse indgangspartier og ruder", "Aftørre diske og hylder (front)", "Rengøre prøverum og spejle", "Rengøre personalerum og toilet", "Tømme skrald"],
};

/** Find nøglen der bedst matcher brugerens ord ("kontor" → "Erhverv – vedligehold" osv.). */
export function matchKey(obj, word, aliases = {}) {
  const w = String(word || "").toLowerCase();
  for (const [a, k] of Object.entries(aliases)) if (w.includes(a)) return k;
  return Object.keys(obj).find((k) => k.toLowerCase().includes(w) || w.includes(k.toLowerCase().split(/[ –/]/)[0])) || null;
}

/** Rengøringstilbud: tid (min. 30 min, kvarter), pris pr. gang og pr. måned. */
export function cleaningQuote({ type, m2, pris = 375, freq = "Engangs" }) {
  const t = matchKey(CLEAN_RATES, type, { kontor: "Erhverv – vedligehold", erhverv: "Erhverv – vedligehold", privat: "Privat – vedligehold",
    bolig: "Privat – vedligehold", butik: "Butik/showroom", hoved: "Hovedrengøring", flyt: "Flytterengøring" }) || "Erhverv – vedligehold";
  const f = matchKey(CLEAN_FREQ, freq, { uge: "Ugentligt", "14": "Hver 14. dag", "hver anden": "Hver 14. dag", måned: "Månedligt", maaned: "Månedligt", engang: "Engangs", én: "Engangs" }) || "Engangs";
  if (!(+m2 > 0)) throw new Error("Mangler areal (m²)");
  const timer = Math.max(0.5, Math.round((+m2 / CLEAN_RATES[t]) * 4) / 4);
  const perGang = timer * (+pris || 375);
  return { type: t, freq: f, timer, perGang: round(perGang, 0), inklMoms: round(perGang * 1.25, 0),
    perMaaned: f === "Engangs" ? null : round(perGang * CLEAN_FREQ[f], 0) };
}

/** U-værdi ud fra materialenavne ("mineraluld 195 mm, 10 % træ") og BR18-krav. */
export function uFromNames(lag, type = "vaeg", krav = "nybyggeri") {
  const rows = (lag || []).map((l) => {
    const key = matchKey(LAMBDA, l.materiale || l.navn, { mineral: "Mineraluld (klasse 37)", rockwool: "Mineraluld (klasse 37)", glasuld: "Mineraluld (klasse 37)",
      gips: "Gipsplade", fibergips: "Fibergips", osb: "OSB", krydsfiner: "Krydsfiner", træfiber: "Træfiberisolering", papir: "Papirisolering",
      pir: "PIR-isolering", eps: "EPS (klasse 34)", flamingo: "EPS (klasse 34)", beton: "Beton", letbeton: "Letbeton", tegl: "Tegl (massiv)", mursten: "Tegl (massiv)" });
    if (!key) throw new Error(`Kender ikke materialet "${l.materiale || l.navn}"`);
    return { navn: key, d_mm: +l.tykkelse_mm || +l.d_mm, lambda: LAMBDA[key], traeandel: +l.traeandel || 0 };
  });
  const t = ["vaeg", "tag", "gulv"].includes(type) ? type : "vaeg";
  const r = uValue(rows, t);
  const k = BR18_U[krav] || BR18_U.nybyggeri;
  const limit = k[t] ?? null;
  return { U: round(r.U, 3), lag: rows.map((x) => `${x.navn} ${x.d_mm} mm${x.traeandel ? ` (${x.traeandel}% træ)` : ""}`), krav: k.label, limit, ok: limit == null ? null : r.U <= limit };
}
