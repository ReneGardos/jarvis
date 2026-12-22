// Renoveringsplan: fra en bolig (m², opført, energimærke) til en komplet handlingsplan:
// hvilke arbejder, rækkefølge, materialer med mængder, maskiner (leje eller køb brugt), budget og tidsplan –
// plus links til de billigste steder at finde det (Facebook Marketplace, DBA, genbrug, byggemarkeder, udlejning).
// Annoncer fra Marketplace/DBA kommer fra brugerens EGEN browser ("Send til Jarvis"-bogmærket) – Jarvis henter dem aldrig selv.
// Priserne er vejledende 2026-niveau inkl. moms (skøn ud fra byggemarkeder, udlejere og Håndværkerindekset 2. kvt. 2026) – tjek altid.

const kr = (n) => (Math.round(Number(n) || 0)).toLocaleString("da-DK") + " kr";
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const num = (v) => { const n = Number(String(v ?? "").replace(/\s/g, "").replace(/\.(?=\d{3}\b)/g, "").replace(",", ".")); return Number.isFinite(n) ? n : 0; };

export const PRIS_AAR = 2026;
export const GENSALG = 0.7;        // brugt værktøj kan typisk sælges igen til ca. 70 % af det, du gav
export const BUFFER = 0.15;        // uforudsete udgifter (20 % for huse før 1960)

// ---------------- Maskiner (leje pr. dag / køb brugt / køb ny) ----------------
export const MASKINER = {
  rullestillads: { navn: "Rullestillads (alu, ca. 6 m)", leje: 250, uge: 1400, brugt: 6000, ny: 15000, soeg: ["rullestillads", "stillads"] },
  facadestillads: { navn: "Facadestillads (bukke/facade)", leje: 350, uge: 1800, brugt: 0, ny: 0, soeg: ["facadestillads", "bukkestillads", "stillads"] },
  container: { navn: "Affaldscontainer 10 m³", leje: 0, fast: 3800, brugt: 0, ny: 0, soeg: ["container"] },
  trailer: { navn: "Trailer", leje: 200, uge: 800, brugt: 0, ny: 0, soeg: ["trailer"] },
  hammer: { navn: "Nedbrydningshammer", leje: 400, uge: 1600, brugt: 1200, ny: 3500, soeg: ["nedbrydningshammer", "mejselhammer", "borehammer"] },
  fliseskaerer: { navn: "Fliseskærer (våd)", leje: 300, uge: 1200, brugt: 1000, ny: 3000, soeg: ["fliseskærer", "flisesav"] },
  kapsav: { navn: "Kap-/geringssav", leje: 250, uge: 1000, brugt: 800, ny: 2500, soeg: ["kapsav", "geringssav", "kap/geringssav"] },
  multicutter: { navn: "Multicutter", leje: 150, uge: 600, brugt: 400, ny: 1200, soeg: ["multicutter", "multimaster", "multiværktøj"] },
  roerevaerk: { navn: "Røreværk/blander", leje: 200, uge: 800, brugt: 500, ny: 1500, soeg: ["røreværk", "tvangsblander"] },
  gulvsliber: { navn: "Gulvsliber", leje: 600, uge: 2400, brugt: 0, ny: 0, soeg: ["gulvsliber", "gulvslibemaskine"] },
  airless: { navn: "Malersprøjte (airless)", leje: 400, uge: 1600, brugt: 1500, ny: 4000, soeg: ["airless", "malersprøjte", "sprøjtemaler"] },
  rundsav: { navn: "Rundsav/dyksav", leje: 200, uge: 800, brugt: 600, ny: 2000, soeg: ["rundsav", "dyksav"] },
  stige: { navn: "Skydestige/kombistige", leje: 150, uge: 600, brugt: 700, ny: 2000, soeg: ["skydestige", "kombistige", "stige"] },
};

// ---------------- Arbejder ----------------
// m: materialer { navn, enhed, pr (mængde pr. enhed af arbejdets mængde), pris (ny, pr. enhed), brugt (andel af ny-prisen brugt, 0 = køb nyt), soeg }
// mask: [maskine-id, dage = f(mængde)] · t: timer pr. enhed (gør-det-selv) · hv: håndværkerpris pr. enhed inkl. materialer og moms
// aut: beløb der SKAL laves af autoriseret (el/VVS/køl), også når du selv gør resten
export const ARBEJDER = {
  affald: { navn: "Nedrivning og bortskaffelse", fase: 1, enhed: "container", mngd: (h, valgt) => Math.max(1, Math.round(valgt.length / 3)),
    m: [{ navn: "Byggesække, presenning, afdækning", enhed: "sæt", pr: 1, pris: 600, brugt: 0, soeg: ["presenning"] }],
    mask: [["container", (q) => q], ["trailer", (q) => q * 2]], t: 10, hv: 9000, note: "Asbest i huse før 1986 (eternit, gulvklæber, fuger): få en prøve, før du river ned. Asbest skal fjernes og bortskaffes efter reglerne." },
  tag: { navn: "Nyt tag", fase: 2, enhed: "m² tag", mngd: (h) => Math.round(h.grundplan * 1.35),
    m: [{ navn: "Betontagsten", enhed: "m²", pr: 1, pris: 150, brugt: 0.5, soeg: ["tagsten", "betontagsten"] },
      { navn: "Undertag (dug)", enhed: "m²", pr: 1.1, pris: 45, brugt: 0, soeg: ["undertag"] },
      { navn: "Lægter og afstandslister", enhed: "m²", pr: 1, pris: 35, brugt: 0, soeg: ["lægter"] },
      { navn: "Rygning, inddækning, tagrender", enhed: "m² (andel)", pr: 1, pris: 60, brugt: 0.6, soeg: ["tagrende", "inddækning"] }],
    mask: [["facadestillads", (q) => Math.max(10, Math.round(q / 8))], ["container", () => 1]], t: 1.2, hv: 2100,
    note: "Nyt tag udløser ofte krav om rentabel efterisolering (BR18). Samme tagtype som før kræver normalt ikke byggetilladelse." },
  loft: { navn: "Efterisolering af loft", fase: 2, enhed: "m²", mngd: (h) => Math.round(h.grundplan),
    m: [{ navn: "Mineraluld 200 mm", enhed: "m²", pr: 1.05, pris: 60, brugt: 0.5, soeg: ["isolering", "mineraluld", "rockwool", "glasuld"] },
      { navn: "Dampspærre + tape", enhed: "m²", pr: 1.1, pris: 12, brugt: 0, soeg: ["dampspærre"] }],
    mask: [], t: 0.25, hv: 260, note: "Tjek Energistyrelsens tilskudspuljer (sparenergi.dk) FØR du går i gang – tilskud skal søges inden arbejdet starter." },
  vinduer: { navn: "Nye vinduer og døre", fase: 2, enhed: "stk", mngd: (h) => Math.max(4, Math.round(h.boligareal / 9)),
    m: [{ navn: "Vindue træ/alu 3-lag (ca. 120×120)", enhed: "stk", pr: 1, pris: 7000, brugt: 0.35, soeg: ["vindue", "vinduer", "dannebrogsvindue"] },
      { navn: "Fugebånd, skum, fugemasse", enhed: "stk", pr: 1, pris: 180, brugt: 0, soeg: ["fugemasse"] }],
    mask: [["multicutter", (q) => Math.ceil(q / 3)], ["rullestillads", (q) => (q > 8 ? Math.ceil(q / 4) : 0)]], t: 5, hv: 12500,
    note: "Brugte vinduer: mål hulmålet FØRST (bredde × højde, ±1 cm) – tjek glas for dug og rammer for råd. Andre vinduesformater kan kræve tilladelse." },
  facade: { navn: "Udvendigt træværk (stern, vindskeder, maling)", fase: 2, enhed: "løbende m", mngd: (h) => Math.round(h.omkreds),
    m: [{ navn: "Sternbrædder/vindskeder", enhed: "m", pr: 0.6, pris: 90, brugt: 0.5, soeg: ["sternbrædder", "brædder"] },
      { navn: "Træbeskyttelse/maling", enhed: "m", pr: 1, pris: 35, brugt: 0, soeg: ["træbeskyttelse"] }],
    mask: [["rullestillads", (q) => Math.max(3, Math.round(q / 12))], ["kapsav", (q) => Math.round(q / 20)]], t: 0.5, hv: 600, note: "" },
  el: { navn: "El-installation (ny/delvis)", fase: 3, enhed: "m² bolig", mngd: (h) => Math.round(h.boligareal), m: [], mask: [], t: 0, hv: 700, kunAut: true,
    note: "Skal laves af autoriseret elinstallatør. Du kan selv fræse, bore og lukke – aftal det med elektrikeren, så sparer du timer." },
  varme: { navn: "Varmepumpe (luft/vand)", fase: 3, enhed: "stk", mngd: () => 1, m: [], mask: [], t: 0, hv: 95000, kunAut: true,
    note: "Kræver installatør med kølecertifikat. Tjek tilskud og fjernvarme-muligheder på sparenergi.dk." },
  bad: { navn: "Nyt badeværelse", fase: 4, enhed: "stk", mngd: () => 1,
    m: [{ navn: "Fliser gulv + væg (ca. 28 m²)", enhed: "m²", pr: 28, pris: 350, brugt: 0.4, soeg: ["fliser", "klinker", "vægfliser"] },
      { navn: "Vådrumsplader og vådrumssikring", enhed: "m²", pr: 28, pris: 160, brugt: 0, soeg: ["vådrumsplader"] },
      { navn: "Toilet (væghængt)", enhed: "stk", pr: 1, pris: 3500, brugt: 0.45, soeg: ["toilet", "væghængt toilet"] },
      { navn: "Håndvask med møbel", enhed: "stk", pr: 1, pris: 3500, brugt: 0.4, soeg: ["håndvask", "badeværelsesmøbel"] },
      { navn: "Brusearmatur + glasvæg", enhed: "stk", pr: 1, pris: 5000, brugt: 0.45, soeg: ["brusearmatur", "brusevæg", "brusesæt"] },
      { navn: "Gulvafløb, fliseklæb, fuge", enhed: "sæt", pr: 1, pris: 2500, brugt: 0, soeg: ["gulvafløb"] }],
    mask: [["hammer", () => 2], ["fliseskaerer", () => 4], ["roerevaerk", () => 3], ["container", () => 1]], t: 120, hv: 230000, aut: 25000,
    note: "Vand, afløb og gulvafløb skal laves af autoriseret VVS'er (regnet med i 'autoriseret'). Følg SBi-anvisning 252 for vådrum – ellers dækker forsikringen ikke." },
  koekken: { navn: "Nyt køkken", fase: 4, enhed: "stk", mngd: () => 1,
    m: [{ navn: "Skabe, låger, skuffer", enhed: "sæt", pr: 1, pris: 35000, brugt: 0.4, soeg: ["køkken", "køkkenelementer", "køkkenskabe"] },
      { navn: "Bordplade", enhed: "stk", pr: 1, pris: 6000, brugt: 0.5, soeg: ["bordplade"] },
      { navn: "Hvidevarer (ovn, kogeplade, emhætte, køl/frys, opvask)", enhed: "sæt", pr: 1, pris: 18000, brugt: 0.45, soeg: ["hvidevarer", "induktionskogeplade", "køleskab", "opvaskemaskine", "emhætte", "ovn"] },
      { navn: "Vask og armatur", enhed: "sæt", pr: 1, pris: 3000, brugt: 0.5, soeg: ["køkkenvask", "køkkenarmatur"] }],
    mask: [["kapsav", () => 2], ["multicutter", () => 2], ["rundsav", () => 1]], t: 60, hv: 140000, aut: 8000,
    note: "Brugt køkken er den største besparelse – tjek mål på væggene og at alle låger/hængsler følger med. Tilslutning af el og vand: autoriseret." },
  gulv: { navn: "Nye gulve", fase: 5, enhed: "m²", mngd: (h) => Math.round(h.boligareal * 0.75),
    m: [{ navn: "Trægulv/laminat", enhed: "m²", pr: 1.08, pris: 250, brugt: 0.45, soeg: ["trægulv", "parket", "laminat", "plankegulv"] },
      { navn: "Underlag + fodlister", enhed: "m²", pr: 1, pris: 50, brugt: 0, soeg: ["fodlister"] }],
    mask: [["kapsav", (q) => Math.max(2, Math.round(q / 30))], ["multicutter", () => 1]], t: 0.6, hv: 650, note: "" },
  maling: { navn: "Indvendig maling (vægge og lofter)", fase: 5, enhed: "m² flade", mngd: (h) => Math.round(h.boligareal * 3),
    m: [{ navn: "Vægmaling (2 gange)", enhed: "m²", pr: 1, pris: 18, brugt: 0.5, soeg: ["vægmaling", "maling"] },
      { navn: "Spartel, filt, afdækning", enhed: "m²", pr: 1, pris: 13, brugt: 0, soeg: ["spartelmasse"] }],
    mask: [["airless", (q) => (q > 250 ? 2 : 0)], ["stige", () => 0]], t: 0.15, hv: 130, note: "" },
};

export const NAVNE = {
  affald: ["affald", "nedrivning", "container", "rive"], tag: ["tag", "tagsten", "tagrenovering"], loft: ["loft", "isolering", "efterisolering", "isolere"],
  vinduer: ["vindue", "vinduer", "døre", "dør"], facade: ["facade", "stern", "vindskede", "udvendig"], el: ["el", "elinstallation", "stikkontakt", "eltavle"],
  varme: ["varme", "varmepumpe", "fyr", "oliefyr", "gasfyr"], bad: ["bad", "badeværelse", "toilet"], koekken: ["køkken", "koekken", "kokken"],
  gulv: ["gulv", "gulve", "parket", "laminat"], maling: ["maling", "male", "mal", "vægge"],
};

/** Hvilke arbejder (projekter som tekst, liste eller tom = Jarvis vælger ud fra alder og energimærke). */
export function pickWork(h, projekter) {
  const list = Array.isArray(projekter) ? projekter : projekter ? String(projekter).split(/[,;/+]|\bog\b/) : [];
  const want = new Set();
  for (const p of list) {
    const w = String(p).toLowerCase().trim(); if (!w) continue;
    for (const [id, ord] of Object.entries(NAVNE)) if (ord.some((o) => (o.length <= 3 ? new RegExp(`\\b${o}\\b`).test(w) : w.includes(o)))) want.add(id);
  }
  if (!want.size) {
    const em = h.energimaerke, aar = h.opfoert || 0, gammel = aar > 0 && aar < 1980, daarlig = ["E", "F", "G"].includes(em);
    if (daarlig || gammel || !aar) { want.add("loft"); want.add("vinduer"); }
    if (aar && aar < 1975) { want.add("el"); want.add("bad"); want.add("koekken"); }
    if (aar && aar < 1970) want.add("tag");
    if (["F", "G"].includes(em)) want.add("varme");
    if (!aar || aar < 1995) want.add("facade");
    if (!aar || aar < 1995 || "DEFG".includes(em || "-")) want.add("gulv");
    want.add("maling");
  }
  if (want.size) want.add("affald");
  return Object.keys(ARBEJDER).filter((id) => want.has(id)).sort((a, b) => ARBEJDER[a].fase - ARBEJDER[b].fase);
}

const lejeCost = (m, dage) => (m.fast ? m.fast * dage : !dage ? 0 : Math.min(dage * m.leje, Math.ceil(dage / 7) * (m.uge || m.leje * 5), Math.floor(dage / 7) * (m.uge || m.leje * 5) + (dage % 7) * m.leje));

/** Lej eller køb brugt (og sælg igen)? */
export function machineChoice(id, dage) {
  const m = MASKINER[id]; if (!m || !(dage > 0)) return null;
  const leje = lejeCost(m, dage), koebNet = m.brugt ? Math.round(m.brugt * (1 - GENSALG)) : Infinity;
  const valg = koebNet < leje ? "koeb" : "leje";
  return { id, navn: m.navn, dage, leje, koeb_brugt: m.brugt || 0, koeb_net: Number.isFinite(koebNet) ? koebNet : 0, valg, pris: valg === "koeb" ? koebNet : leje,
    hvorfor: m.fast ? `${dage} stk – fast pris pr. container inkl. tømning` : valg === "koeb" ? `køb brugt for ca. ${kr(m.brugt)} og sælg igen (netto ca. ${kr(koebNet)}) – billigere end ${dage} dages leje (${kr(leje)})` : `lej i ${dage} dage${m.brugt ? ` – billigere end at købe brugt og sælge igen (netto ca. ${kr(koebNet)})` : ""}` };
}

/** Hele planen. h: { boligareal, opfoert, energimaerke, etager, projekter, selv (gør det selv), timer_uge, adresse }. */
export function buildPlan(input = {}) {
  const boligareal = num(input.boligareal) || 0;
  if (!(boligareal > 0)) return { ok: false, mangler: ["boligareal (m²)"] };
  const etager = Math.max(1, num(input.etager) || 1);
  const grundplan = boligareal / etager;
  const h = { boligareal, etager, grundplan, omkreds: 4 * Math.sqrt(grundplan) * 1.1, opfoert: Math.round(num(input.opfoert)) || 0,
    energimaerke: String(input.energimaerke || "").trim().slice(0, 1).toUpperCase() };
  const fravalg = (Array.isArray(input.fravalg) ? input.fravalg : []).filter((id) => ARBEJDER[id]);
  const maengder = Object.fromEntries(Object.entries(input.maengder || {}).filter(([id, q]) => ARBEJDER[id] && num(q) > 0).map(([id, q]) => [id, num(q)]));
  const alle = pickWork(h, input.projekter);
  let valgt = alle.filter((id) => !fravalg.includes(id));
  if (valgt.length === 1 && valgt[0] === "affald") valgt = [];          // intet at rive ned, når alt andet er valgt fra
  const selv = input.selv !== false && input.selv !== "false";
  const timerUge = Math.max(4, num(input.timer_uge) || 15);
  const maskDage = {};
  const arbejder = valgt.map((id) => {
    const w = ARBEJDER[id], std = w.mngd(h, valgt), q = maengder[id] || std;
    const mat = w.m.map((x) => { const antal = Math.ceil(q * x.pr), ny = antal * x.pris, brugt = x.brugt ? Math.round(ny * x.brugt) : ny;
      return { navn: x.navn, antal, enhed: x.enhed, stk_pris: x.pris, ny, brugt, brugt_ok: x.brugt > 0, soeg: x.soeg }; });
    for (const [mid, f] of w.mask) { const d = Math.ceil(f(q) || 0); if (d > 0) maskDage[mid] = (maskDage[mid] || 0) + d; }
    const matNy = mat.reduce((s, x) => s + x.ny, 0), matBrugt = mat.reduce((s, x) => s + x.brugt, 0);
    const timer = Math.round(w.t * q), hv = Math.round(w.hv * q);
    return { id, navn: w.navn, fase: w.fase, maengde: q, std_maengde: std, enhed: w.enhed, materialer: mat, mat_ny: matNy, mat_brugt: matBrugt, timer, haandvaerker: hv,
      autoriseret: w.kunAut ? hv : (w.aut || 0), kun_autoriseret: !!w.kunAut, note: w.note, maskiner: w.mask.map(([mid]) => mid).filter((mid) => maskDage[mid]) };
  });
  const maskiner = Object.entries(maskDage).map(([id, d]) => machineChoice(id, d)).filter(Boolean);
  const maskSum = maskiner.reduce((s, m) => s + m.pris, 0);
  const sum = (f) => arbejder.reduce((s, a) => s + f(a), 0);
  const selvNy = sum((a) => (a.kun_autoriseret ? a.haandvaerker : a.mat_ny + a.autoriseret)) + maskSum;
  const selvBrugt = sum((a) => (a.kun_autoriseret ? a.haandvaerker : a.mat_brugt + a.autoriseret)) + maskSum;
  const haandvaerker = sum((a) => a.haandvaerker) + (maskiner.find((m) => m.id === "container")?.pris || 0);
  const bufPct = h.opfoert && h.opfoert < 1960 ? 0.2 : BUFFER;
  const timer = sum((a) => (a.kun_autoriseret ? 0 : a.timer));
  const valgtSum = selv ? selvBrugt : haandvaerker;
  const budget = { selv_ny: selvNy, selv_brugt: selvBrugt, haandvaerker, buffer_pct: Math.round(bufPct * 100), buffer: Math.round(valgtSum * bufPct),
    total: Math.round(valgtSum * (1 + bufPct)), spar_brugt: selvNy - selvBrugt, spar_selv: haandvaerker - selvBrugt, timer, uger: Math.ceil(timer / timerUge) };
  const FASER = { 1: "Ryd og riv ned", 2: "Klimaskærm: tag, vinduer, facade, isolering", 3: "Installationer: el, VVS, varme (autoriseret)", 4: "Rum: bad og køkken", 5: "Overflader: gulve og maling" };
  const faser = [...new Set(arbejder.map((a) => a.fase))].map((f) => ({ fase: f, navn: FASER[f], arbejder: arbejder.filter((a) => a.fase === f).map((a) => a.navn),
    uger: Math.max(1, Math.ceil(arbejder.filter((a) => a.fase === f).reduce((s, a) => s + (a.kun_autoriseret ? 20 : a.timer), 0) / timerUge)) }));
  const p = { ok: true, h, selv, timer_uge: timerUge, arbejder, maskiner, budget, faser, adresse: input.adresse || "", pris_aar: PRIS_AAR,
    fravalgt: alle.filter((id) => !valgt.includes(id) && id !== "affald").map((id) => ({ id, navn: ARBEJDER[id].navn })),
    input: { boligareal, opfoert: h.opfoert, energimaerke: h.energimaerke, etager, projekter: input.projekter || "", selv, timer_uge: timerUge, adresse: input.adresse || "",
      fravalg, maengder, sag: !!input.sag } };
  p.standard = standardFor(p);
  return p;
}

/** Hvor meget over områdets gennemsnitlige m²-pris en nyrenoveret bolig kan sælges (faktor). Et forsigtigt skøn, højst 8 % –
 *  kommunens gennemsnit dækker både slidte og nye huse. Kan rettes i købscasen ("Standard efter"). */
export function standardFor(p) {
  const ids = new Set((p?.arbejder || []).map((a) => a.id));
  let f = 1;
  f += ids.has("bad") && ids.has("koekken") ? 0.04 : ids.has("bad") || ids.has("koekken") ? 0.02 : 0;
  f += ids.has("gulv") && ids.has("maling") ? 0.02 : ids.has("gulv") || ids.has("maling") ? 0.01 : 0;
  const energi = ["vinduer", "loft", "varme", "tag"].filter((id) => ids.has(id)).length;
  f += energi >= 2 ? 0.02 : energi === 1 ? 0.01 : 0;
  return Math.round(Math.min(1.08, f) * 100) / 100;
}

/** Hurtigt tal til boligkortets score: samme plan som handlingsplanen. mode: "selv" | "haandvaerker". */
export function renoQuick(b, mode = "selv") {
  const p = buildPlan({ boligareal: b.boligareal, opfoert: b.opfoert, energimaerke: b.energimaerke, selv: mode !== "haandvaerker" });
  return p.ok ? { renovering: p.budget.total, standard: p.standard, reno_mode: mode === "haandvaerker" ? "haandvaerker" : "selv" } : null;
}

export const planKey = (adresse) => String(adresse || "").toLowerCase().replace(/\s+/g, " ").trim();

// ---------------- Hvor finder man det billigst ----------------
const enc = encodeURIComponent;
export function sourceLinks(soeg, { postnr = "", maskine = false } = {}) {
  const q = (Array.isArray(soeg) ? soeg[0] : soeg) || "";
  const links = [
    { navn: "Facebook Marketplace", url: `https://www.facebook.com/marketplace/search/?query=${enc(q)}` },
    { navn: "DBA", url: `https://www.dba.dk/recommerce/forsale/search?q=${enc(q)}` },
    { navn: "Genbrug (Genbyg m.fl.)", url: `https://www.google.com/search?q=${enc(`${q} brugt genbrugsbyggematerialer`)}` },
  ];
  if (maskine) links.push({ navn: "Leje i nærheden", url: `https://www.google.com/search?q=${enc(`leje ${q} ${postnr}`.trim())}` });
  else links.push({ navn: "Ny pris (byggemarkeder)", url: `https://www.google.com/search?q=${enc(`${q} pris`)}+site%3Astark.dk+OR+site%3Abygma.dk+OR+site%3Axl-byg.dk+OR+site%3Asilvan.dk+OR+site%3Abauhaus.dk` });
  return links;
}

// ---------------- Annoncer fra Marketplace/DBA m.fl. (tekst fra brugerens egen browser) ----------------
export const MARKED_URL = /facebook\.com\/marketplace|dba\.dk|guloggratis\.dk|genbyg\.dk|lauritz\.com|reshopper|qxl\.dk|byggebasen/i;
const PRIS_LINJE = /^(?:kr\.?\s*|dkk\s*)?(\d{1,3}(?:[.,\s]\d{3})*|\d+)(?:,-|,\d{2})?\s*(?:kr\.?|dkk|,-)?$|^gratis$|^gives væk$/i;
const STOEJ = /^(gå til annoncen|føj til favoritter|betalt placering|fremhævet|sponsoreret|se mere|marketplace|til salg|send besked|\d+\s*(min|t|timer|dage?|uger?)\.?( siden)?|i dag|i går|kun afhentning|fiks færdig)$/i;

export function parseOffers(text) {
  const raw = String(text || "").replace(/ /g, " ");
  const first = raw.split("\n")[0] || "";
  const kilde = /facebook/i.test(first) ? "Facebook Marketplace" : /dba\.dk/i.test(first) ? "DBA" : /guloggratis/i.test(first) ? "GulogGratis" : /genbyg/i.test(first) ? "Genbyg" : /lauritz/i.test(first) ? "Lauritz" : "annonce";
  const alle = raw.split(/\n+/).map((l) => l.trim()).filter(Boolean).slice(1);
  const lines = alle.filter((l) => !/^https?:\/\//.test(l));
  const out = [], seen = new Set();
  // DBA m.fl.: hver annonce slutter med "Gå til annoncen". Titlen står lige FØR prisen (ny visning) eller lige efter (ældre visning).
  if (lines.filter((l) => /^gå til annoncen$/i.test(l)).length >= 2) {
    const TID = /\s*(\d+\s*(?:min|t|timer?|dage?|dag|uger?|mdr?|måneder?)\.?)$/i;
    let blok = [], url = "";
    const flush = () => {
      const pi = blok.findIndex((l) => PRIS_LINJE.test(l));
      const betalt = blok.some((l) => /^betalt placering$/i.test(l));
      if (pi >= 0 && !betalt) {
        const ok = (l) => l && l.length >= 3 && l.length <= 120 && !PRIS_LINJE.test(l) && !STOEJ.test(l) && /[a-zæøå]{3}/i.test(l);
        const titel = ok(blok[pi - 1]) ? blok[pi - 1] : ok(blok[pi + 1]) ? blok[pi + 1] : "";
        const pris = /^(gratis|gives væk)$/i.test(blok[pi]) ? 0 : num(((blok[pi].match(/(\d{1,3}(?:[.,\s]\d{3})*|\d+)/) || [])[1] || "").replace(/[,.\s](?=\d{3}\b)/g, ""));
        let sted = "";
        for (let k = pi + 1; k < blok.length; k++) {
          if (blok[k] === titel) continue;
          const m = blok[k].match(TID);
          if (m) { sted = blok[k].slice(0, m.index).trim() || (blok[k - 1] !== titel && k - 1 > pi ? blok[k - 1] : ""); break; }
        }
        const key = `${titel.toLowerCase()}|${pris}`;
        if (titel && pris <= 500000 && !seen.has(key)) { seen.add(key); out.push({ titel: titel.slice(0, 120), pris, sted: sted.slice(0, 50), kilde, ...(url ? { url } : {}) }); }
      }
      blok = []; url = "";
    };
    for (const l of alle) { if (/^https?:\/\//.test(l)) { if (!url && /\/item\/\d+/.test(l)) url = l.slice(0, 200); } else if (/^gå til annoncen$/i.test(l)) flush(); else if (!/^føj til favoritter/i.test(l)) blok.push(l); }
    flush();
    return out;
  }
  const prisAf = (l) => (/^(gratis|gives væk)$/i.test(l) ? 0 : num(((l.match(/(\d{1,3}(?:[.,\s]\d{3})*|\d+)/) || [])[1] || "").replace(/[,.\s](?=\d{3}\b)/g, "")));
  const titleOk = (l) => l && l.length >= 3 && l.length <= 120 && !PRIS_LINJE.test(l) && !STOEJ.test(l) && /[a-zæøå]{3}/i.test(l);
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    let titel = "", sted = "", pris = null, skip = i;
    if (PRIS_LINJE.test(l)) {
      pris = prisAf(l);
      // Facebook/DBA: pris → (evt. gammel pris) → titel → sted
      let j = i + 1; while (j < lines.length && (PRIS_LINJE.test(lines[j]) || STOEJ.test(lines[j]))) j++;
      if (titleOk(lines[j])) { titel = lines[j]; skip = j; const s = lines[j + 1]; if (s && s.length < 50 && !PRIS_LINJE.test(s) && !STOEJ.test(s) && /^[A-ZÆØÅ][a-zæøå]/.test(s) && (/,\s*DK$|\d+\s*(min|t|timer|dage?)\.?$/i.test(s) || s.split(/\s+/).length <= 3)) sted = s.replace(/,\s*DK$/i, "").replace(/\d+\s*(min|t|timer|dage?)\.?$/i, "").trim(); }
    } else {
      const m = l.match(/^(.{3,100}?)\s*[–·|-]?\s*(\d{1,3}(?:[.\s]\d{3})*|\d+)\s*(?:kr\.?|,-|dkk)\s*(?:[–·|-]\s*(.{2,40}))?$/i);
      if (m && /[a-zæøå]{3}/i.test(m[1])) { titel = m[1].trim(); pris = num(m[2]); sted = (m[3] || "").trim(); }
    }
    i = skip;
    if (!titel || pris == null || pris > 500000) continue;
    const key = `${titel.toLowerCase()}|${pris}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ titel: titel.slice(0, 120), pris, sted: sted.slice(0, 50), kilde });
  }
  return out;
}

const IKKE = /dukkehus|legetøj|lego|playmobil|reservedel|tætningsliste|hængsel|greb\b|håndtag|søges|købes|bytte[sr]?\b|model\s?tog|miniature|gardin|persienne|rullegardin|plakat|bog\b|bøger/i;
const norm = (s) => String(s || "").toLowerCase().replace(/[^a-zæøå0-9 ]/g, " ");
/** Kobl annoncerne til planens materialer og maskiner: de billigste 3 pr. ting, med besparelse i forhold til ny pris. */
export function matchOffers(plan, offers = []) {
  if (!plan?.ok || !offers.length) return [];
  const things = [];
  for (const a of plan.arbejder) for (const m of a.materialer) if (m.brugt_ok) things.push({ type: "materiale", arbejde: a.navn, navn: m.navn, soeg: m.soeg, ny_stk: m.stk_pris, enhed: m.enhed });
  for (const mk of plan.maskiner) { const M = MASKINER[mk.id]; if (M.brugt) things.push({ type: "maskine", arbejde: "Maskiner", navn: M.navn, soeg: M.soeg, ny_stk: M.ny, enhed: "stk" }); }
  const used = new Set();
  return things.map((t) => {
    // Sorter støj fra: "1 kr." (= giv et bud), reservedele, legetøj, efterlysninger og udlejning tæller ikke som billigste fund
    const stk = t.enhed === "stk" || t.enhed === "sæt";
    const gulv = stk ? Math.max(25, t.ny_stk * 0.03) : 10;
    const hits = offers.map((o, i) => ({ ...o, i })).filter((o) => !used.has(o.i) && (o.pris === 0 || o.pris >= gulv) && !IKKE.test(o.titel)
      && (t.type === "maskine" || !/udlej|til leje/i.test(o.titel)) && t.soeg.some((s) => norm(o.titel).includes(norm(s).trim())));
    const best = hits.sort((a, b) => a.pris - b.pris).slice(0, 3);
    best.forEach((o) => used.add(o.i));
    return { ...t, fund: best.map((o) => ({ titel: o.titel, pris: o.pris, sted: o.sted, kilde: o.kilde, url: o.url || "",
      spar: t.enhed === "stk" || t.enhed === "sæt" ? Math.max(0, t.ny_stk - o.pris) : null })) };
  }).filter((t) => t.fund.length);
}

// ---------------- Visning ----------------
export function planText(p) {
  if (!p.ok) return `Jeg mangler ${p.mangler.join(", ")} for at lave handlingsplanen.`;
  const b = p.budget;
  return [`Handlingsplan${p.adresse ? ` for ${p.adresse}` : ""}: ${p.arbejder.filter((a) => a.id !== "affald").map((a) => a.navn.toLowerCase()).join(", ")}.`,
    `Budget ${p.selv ? "hvor du selv gør arbejdet og køber brugt" : "med håndværkere"}: ${kr(b.total)} inkl. ${b.buffer_pct} % buffer.`,
    `Gør det selv med nye materialer: ${kr(b.selv_ny)} · med brugt hvor det giver mening: ${kr(b.selv_brugt)} · håndværkere: ${kr(b.haandvaerker)} (før buffer).`,
    p.selv ? `Ca. ${b.timer} timers eget arbejde ≈ ${b.uger} uger ved ${p.timer_uge} t/uge.` : "",
    `Priserne er vejledende ${p.pris_aar}-niveau – tjek dem, før du handler.`].filter(Boolean).join("\n");
}

export function planHtml(p, { fund = [], postnr = "" } = {}) {
  if (!p.ok) return "";
  const b = p.budget, matched = matchOffers(p, fund);
  const lnk = (soeg, maskine) => sourceLinks(soeg, { postnr, maskine }).map((l) => `<a href="${esc(l.url)}" target="_blank" rel="noopener">${esc(l.navn)}</a>`).join("");
  const span = (lo, hi) => (lo === hi ? kr(lo) : `${kr(lo)}–${kr(hi)}`);
  const aendret = p.input.fravalg.length || Object.keys(p.input.maengder).length;
  const head = `<div class="seg rp-mode" role="tablist" aria-label="Hvem laver arbejdet"><button type="button" data-rp-selv="1" aria-selected="${p.selv}">Jeg laver selv arbejdet</button><button type="button" data-rp-selv="0" aria-selected="${!p.selv}">Håndværkere</button></div>
    <div class="rp-hero"><div><b>${kr(b.total)}</b><small>budget inkl. ${b.buffer_pct} % buffer (${p.selv ? "gør det selv + brugt" : "håndværkere"})</small></div>
    <div><b>${kr(b.selv_brugt)}</b><small>gør det selv, brugt hvor muligt</small></div>
    <div><b>${kr(b.selv_ny)}</b><small>gør det selv, alt nyt</small></div>
    <div><b>${kr(b.haandvaerker)}</b><small>med håndværkere</small></div>
    ${p.selv ? `<div><b>${b.timer} t</b><small>eget arbejde ≈ ${b.uger} uger</small></div>` : ""}</div>
    <p class="muted rp-small">Brugt sparer ca. <b>${kr(b.spar_brugt)}</b>, eget arbejde ca. <b>${kr(b.spar_selv)}</b> i forhold til håndværkere. Vejledende ${p.pris_aar}-priser inkl. moms – tjek altid.${p.standard > 1 ? ` Som nyrenoveret regner købscasen med en salgspris ca. ${Math.round((p.standard - 1) * 100)} % over områdets gennemsnit (antagelse).` : ""}</p>`;
  const faser = p.faser.length ? `<h4>Rækkefølge</h4><ol class="rp-faser">${p.faser.map((f) => `<li><b>${esc(f.navn)}</b> – ${esc(f.arbejder.join(", "))} <span class="muted">(ca. ${f.uger} uge${f.uger > 1 ? "r" : ""})</span></li>`).join("")}</ol>` : "";
  const arb = p.arbejder.map((a) => `<div class="rp-row"><input type="checkbox" data-rp-work="${a.id}" checked aria-label="${esc(a.navn)} er med i planen"/><details class="rp-work" data-rp-id="${a.id}"><summary><b>${esc(a.navn)}</b> · ${a.maengde} ${esc(a.enhed)} · ${a.kun_autoriseret ? `${kr(a.haandvaerker)} (autoriseret)` : `${span(a.mat_brugt + a.autoriseret, a.mat_ny + a.autoriseret)} selv / ${kr(a.haandvaerker)} håndværker`}</summary>
      <label class="rp-qty">Mængde <input type="number" inputmode="decimal" min="1" step="1" data-rp-qty="${a.id}" value="${a.maengde}" aria-label="Mængde for ${esc(a.navn)}"/> ${esc(a.enhed)}${a.maengde !== a.std_maengde ? ` <span class="muted">(Jarvis' skøn: ${a.std_maengde})</span>` : ""}</label>
      ${a.materialer.length ? `<table class="rp-tab"><thead><tr><th>Materiale</th><th>Antal</th><th>Ny</th><th>Brugt (skøn)</th></tr></thead><tbody>${a.materialer.map((m) => `<tr><td>${esc(m.navn)}<div class="rp-links">${lnk(m.soeg)}</div></td><td>${m.antal} ${esc(m.enhed)}</td><td>${kr(m.ny)}</td><td>${m.brugt_ok ? kr(m.brugt) : "køb nyt"}</td></tr>`).join("")}</tbody></table>` : ""}
      ${a.autoriseret && !a.kun_autoriseret ? `<p class="rp-small">Autoriseret del (el/VVS): ca. ${kr(a.autoriseret)}</p>` : ""}
      ${a.timer && !a.kun_autoriseret ? `<p class="rp-small">Eget arbejde: ca. ${a.timer} timer.</p>` : ""}
      ${a.note ? `<p class="rp-small rp-note">${esc(a.note)}</p>` : ""}</details></div>`).join("")
    + p.fravalgt.map((a) => `<div class="rp-row rp-off"><input type="checkbox" data-rp-work="${a.id}" aria-label="${esc(a.navn)} er ikke med i planen"/><span>${esc(a.navn)} <small class="muted">– valgt fra</small></span></div>`).join("");
  const mask = p.maskiner.length ? `<h4>Maskiner og udstyr</h4><ul class="rp-mask">${p.maskiner.map((m) => { const M = MASKINER[m.id]; return `<li><div class="rp-mrow"><b>${esc(m.navn)}</b><span>${kr(m.pris)}</span></div>
      <div class="rp-small">${M.fast ? `Bestil ${m.dage} stk` : m.valg === "koeb" ? `Køb brugt (ca. ${kr(m.koeb_brugt)}) og sælg igen – ${m.dage} dages leje ville koste ${kr(m.leje)}` : `Lej i ${m.dage} dag${m.dage > 1 ? "e" : ""}`}</div>
      <div class="rp-links">${lnk(M.soeg, true)}</div></li>`; }).join("")}</ul>` : "";
  const fundHtml = matched.length ? `<h4>Billigste fund fra dine annoncer</h4><ul class="rp-fund">${matched.map((t) => `<li><b>${esc(t.navn)}</b> <span class="muted">(${esc(t.arbejde)}${t.fund[0].spar != null ? ` · ny ca. ${kr(t.ny_stk)}` : ""})</span><ul>${t.fund.map((o) => `<li>${o.pris ? kr(o.pris) : "Gratis"} – ${/^https:\/\/www\.dba\.dk\//.test(o.url) ? `<a href="${esc(o.url)}" target="_blank" rel="noopener">${esc(o.titel)}</a>` : esc(o.titel)}${o.sted ? `, ${esc(o.sted)}` : ""} <span class="muted">(${esc(o.kilde)})</span></li>`).join("")}</ul></li>`).join("")}</ul><p class="rp-small muted">Tjek mål, stand og antal – en annonce er ikke altid det samme som det, planen regner med.</p>`
    : `<p class="rp-small muted">${fund.length ? `Ingen af de ${fund.length} annoncer passede til planens materialer – søg på de præcise ord fra listen ovenfor.` : "Tryk <b>Søg på DBA nu</b>, så finder Jarvis selv de billigste annoncer. Facebook Marketplace kræver dit login: åbn et af linkene og tryk på dit <b>Send til Jarvis</b>-bogmærke."}</p>`;
  const tjek = `<h4>Før du køber</h4><ul class="rp-small"><li>Få 2–3 tilbud på de autoriserede dele (el, VVS, varmepumpe) – og på hele jobbet, så du kender prisen for ikke at gøre det selv.</li><li>Brugt: se varen, mål efter, og betal først ved afhentning (MobilePay). Facebook-handler har ingen køberbeskyttelse.</li><li>Tjek tilskud på sparenergi.dk og håndværkerfradrag på skat.dk, før arbejdet går i gang.</li><li>Huse før 1986: asbest- og PCB-prøve før nedrivning.</li></ul>`;
  const knapper = `<div class="rp-act"><button type="button" class="btn sm" data-rp-dba>Søg på DBA nu</button><button type="button" class="btn sub sm" data-rp-csv>Hent indkøbsliste (regneark)</button>${aendret ? `<button type="button" class="btn ghost sm" data-rp-reset>Nulstil til Jarvis' forslag</button>` : ""}</div>
    <p class="rp-small muted">Sæt flueben ved de arbejder, der skal med, og ret mængderne. Planen gemmes på boligen${p.input.sag ? " og opdaterer renoveringen i købscasen" : ""}.</p>`;
  return `<div class="card rp-card" data-rp="${esc(JSON.stringify(p.input))}" data-rp-postnr="${esc(postnr)}"><h3 style="margin-top:0">Handlingsplan${p.adresse ? ` – ${esc(p.adresse)}` : ""}</h3>${head}${faser}<h4>Arbejder, materialer og priser</h4>${arb || `<p class="muted rp-small">Ingen arbejder valgt.</p>`}${knapper}${mask}${fundHtml}${tjek}</div>`;
}

/** Indkøbsliste som CSV (til regneark). */
export function shoppingCsv(p) {
  if (!p?.ok) return "";
  const rows = [["Arbejde", "Materiale/maskine", "Mængde", "Enhed", "Ny pris", "Brugt skøn"]];
  for (const a of p.arbejder) for (const m of a.materialer) rows.push([a.navn, m.navn, m.antal, m.enhed, m.ny, m.brugt_ok ? m.brugt : ""]);
  for (const m of p.maskiner) rows.push(["Maskiner", m.navn, m.dage, "dage", m.valg === "koeb" ? m.koeb_brugt : m.leje, m.valg === "koeb" ? m.koeb_net : ""]);
  return rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(";")).join("\n");
}

/** Chat-værktøjet reno_plan. s = state.settings.bolig (læses og opdateres). Returnerer { ok, text, html, plan, gem }. */
export function renoPlanAction(a = {}, s = {}) {
  const c = s.case || {};
  const nyBolig = a.boligareal && c.boligareal && Math.abs(num(a.boligareal) - num(c.boligareal)) > 2 && !a.brug_sagen;
  const src = nyBolig ? {} : c;
  const adresse = a.adresse || (nyBolig ? "" : c.adresse || "");
  const harProjekter = Array.isArray(a.projekter) ? a.projekter.length > 0 : !!a.projekter;
  const gemt = (s.planer || {})[planKey(adresse)] || {};
  const input = { boligareal: a.boligareal || src.boligareal, opfoert: a.opfoert || src.opfoert, energimaerke: a.energimaerke || src.energimaerke,
    etager: a.etager, projekter: harProjekter ? a.projekter : gemt.projekter, selv: a.selv ?? gemt.selv ?? (s.renoMode !== "haandvaerker"), timer_uge: a.timer_uge || gemt.timer_uge, adresse,
    fravalg: harProjekter ? [] : gemt.fravalg, maengder: harProjekter ? {} : gemt.maengder, sag: !nyBolig && num(c.boligareal) > 0 };
  const p = buildPlan(input);
  if (!p.ok) return { ok: false, text: `${planText(p)} Skriv fx "lav en handlingsplan for 120 m², opført 1968, energimærke E".` };
  const postnr = (String(p.adresse).match(/\b(\d{4})\b/) || [])[1] || a.postnr || "";
  const fund = Array.isArray(s.fund) ? s.fund : [];
  let text = planText(p);
  if (!p.h.opfoert && !p.h.energimaerke && !harProjekter) text += "\nJeg kender ikke byggeår eller energimærke, så arbejderne er et gæt – sig hvad der skal laves, eller vælg fra i planen.";
  const matched = matchOffers(p, fund);
  if (matched.length) text += `\nFandt billige annoncer til ${matched.length} ting i dine ${fund.length} gemte annoncer.`;
  const gem = { plan: { ...p.input, total: p.budget.total, at: Date.now() } };
  if (p.input.sag && p.budget.total > 0) { gem.renovering = p.budget.total; gem.standard = p.standard; text += `\nRenoveringen i købscasen er sat til ${kr(p.budget.total)} fra planen${p.standard > 1 ? `, og salgsprisen regnes ${Math.round((p.standard - 1) * 100)} % over områdets gennemsnit som nyrenoveret (antagelse – kan rettes)` : ""}.`; }
  return { ok: true, text, html: planHtml(p, { fund, postnr }), plan: p, gem };
}

/** Læg planens tal i boligsagen (renovering + standard) og gem rettelserne på adressen. s = state.settings.bolig. */
export function applyPlan(s, p) {
  if (!p?.ok) return;
  const i = p.input, key = planKey(i.adresse);
  if (key) {
    const all = (s.planer ||= {});
    all[key] = { fravalg: i.fravalg, maengder: i.maengder, selv: i.selv, projekter: i.projekter, timer_uge: i.timer_uge, at: Date.now() };
    const keys = Object.keys(all); if (keys.length > 30) keys.sort((x, y) => (all[x].at || 0) - (all[y].at || 0)).slice(0, keys.length - 30).forEach((k) => delete all[k]);
  }
  s.plan = { ...i, total: p.budget.total, at: Date.now() };
  if (i.sag && s.case) {
    const k = (s.kilder ||= {});
    s.case.renovering = p.budget.total; k.renovering = "handlingsplanen";
    if (k.standard !== "dig") { s.case.standard = p.standard; k.standard = "handlingsplanen"; }
  }
}

// I browseren: flueben, mængder, "selv/håndværkere", nulstil og indkøbsliste virker direkte på kortet (også i chatten)
if (typeof document !== "undefined") {
  const rerender = async (card, change) => {
    let input; try { input = JSON.parse(card.dataset.rp); } catch { return; }
    change(input);
    const p = buildPlan(input); if (!p.ok) return;
    const { state, save } = await import("./core.js");
    const s = (state.settings.bolig ||= {});
    applyPlan(s, p); s.renoMode = p.selv ? "selv" : "haandvaerker"; save("settings");
    const open = [...card.querySelectorAll("details[open][data-rp-id]")].map((d) => d.dataset.rpId);
    const box = document.createElement("div"); box.innerHTML = planHtml(p, { fund: s.fund || [], postnr: card.dataset.rpPostnr || "" });
    const ny = box.firstElementChild; open.forEach((id) => { const d = ny.querySelector(`details[data-rp-id="${id}"]`); if (d) d.open = true; });
    card.replaceWith(ny);
    dispatchEvent(new CustomEvent("jarvis:plan", { detail: { total: p.budget.total } }));
  };
  document.addEventListener("change", (e) => {
    const t = e.target, card = t.closest?.(".rp-card[data-rp]"); if (!card) return;
    if (t.matches("[data-rp-work]")) rerender(card, (i) => { const id = t.dataset.rpWork; i.fravalg = t.checked ? (i.fravalg || []).filter((x) => x !== id) : [...new Set([...(i.fravalg || []), id])]; });
    else if (t.matches("[data-rp-qty]")) rerender(card, (i) => { const q = num(t.value); i.maengder = { ...(i.maengder || {}) }; if (q > 0) i.maengder[t.dataset.rpQty] = q; else delete i.maengder[t.dataset.rpQty]; });
  });
  document.addEventListener("click", (e) => {
    const t = e.target.closest?.("[data-rp-selv],[data-rp-reset],[data-rp-csv],[data-rp-dba]"), card = t?.closest(".rp-card[data-rp]"); if (!card) return;
    if (t.matches("[data-rp-dba]")) {
      let input; try { input = JSON.parse(card.dataset.rp); } catch { return; }
      t.disabled = true; t.textContent = "Søger på DBA …";
      Promise.all([import("./core.js"), import("./account.js")]).then(async ([{ state, save }, A]) => {
        const s = (state.settings.bolig ||= {});
        if (!A.isConnected()) { t.textContent = "Log ind på serveren for at søge"; return; }
        const r = await autoSearch(buildPlan(input), s, A.api, { force: true }); save("settings");
        t.textContent = r.soegt.length ? `Fandt ${r.nye} nye annoncer` : "DBA svarede ikke";
        if (r.soegt.length) rerender(card, () => {});
      }).catch(() => { t.disabled = false; t.textContent = "DBA svarede ikke – prøv igen"; });
    }
    else if (t.matches("[data-rp-selv]")) rerender(card, (i) => { i.selv = t.dataset.rpSelv === "1"; });
    else if (t.matches("[data-rp-reset]")) rerender(card, (i) => { i.fravalg = []; i.maengder = {}; });
    else { let input; try { input = JSON.parse(card.dataset.rp); } catch { return; }
      const p = buildPlan(input), a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob(["\ufeff" + shoppingCsv(p)], { type: "text/csv;charset=utf-8" }));
      a.download = `indkoebsliste-${planKey(input.adresse).replace(/[^a-z0-9æøå]+/g, "-") || "renovering"}.csv`; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); }
  });
}

/** Hvad Jarvis selv skal søge efter på DBA: de ting, hvor brugt sparer mest (højst 6 søgeord). */
export function dbaQueries(p, max = 6) {
  if (!p?.ok) return [];
  const ting = [];
  for (const a of p.arbejder) for (const m of a.materialer) if (m.brugt_ok) ting.push({ q: m.soeg[0], spar: m.ny - m.brugt });
  for (const mk of p.maskiner) if (mk.valg === "koeb") ting.push({ q: MASKINER[mk.id].soeg[0], spar: mk.leje - mk.koeb_net });
  const seen = new Set();
  return ting.sort((a, b) => b.spar - a.spar).filter((t) => !seen.has(t.q) && seen.add(t.q)).slice(0, max).map((t) => t.q);
}

/** Jarvis søger selv på DBA (serveren henter den åbne søgeside; annoncerne læses her). s = state.settings.bolig.
 *  Søgeord, der er slået op inden for 6 timer, springes over. Returnerer { soegt, nye, fejl }. */
export async function autoSearch(p, s, api, { now = Date.now(), force = false } = {}) {
  const at = (s.soegt ||= {}), alle = dbaQueries(p);
  const qs = alle.filter((q) => force || now - (at[q] || 0) > 6 * 3600e3);
  if (!qs.length) return { soegt: [], nye: 0, fejl: 0, ord: alle };
  const r = await api.post("/api/property/market-search", { soeg: qs });
  let nye = 0, fejl = 0; const soegt = [];
  for (const x of r?.resultater || []) {
    if (x.fejl || !x.tekst) { fejl++; continue; }
    const fund = parseOffers(x.tekst);
    const foer = (s.fund || []).length;
    s.fund = mergeOffers(s.fund || [], fund); nye += Math.max(0, s.fund.length - foer);
    at[x.q] = now; soegt.push(x.q);
  }
  return { soegt, nye, fejl, ord: alle };
}

/** Gem annoncer fra en søgeside (nyeste først, ingen dubletter, højst 150). */
export function mergeOffers(old = [], ny = []) {
  const seen = new Set(), out = [];
  for (const o of [...ny.map((x) => ({ ...x, at: Date.now() })), ...old]) { const k = `${String(o.titel).toLowerCase()}|${o.pris}`; if (seen.has(k)) continue; seen.add(k); out.push(o); }
  return out.slice(0, 150);
}
