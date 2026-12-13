// Mine ejendomme: hold styr på alle ejendomme – værdi, lån, drift, leje, vedligehold, frister og undersøgelser.
// Kun rene funktioner (testes i node). Data ligger i state.estates og synkroniseres mellem enheder.

export const TYPES = { bolig: "Egen bolig", udlejning: "Udlejning", erhverv: "Erhverv", sommerhus: "Sommerhus", grund: "Grund", projekt: "Projekt/flip" };
export const STATUS = { ejet: "Ejet", koeb: "Under køb", salg: "Til salg", solgt: "Solgt" };
export const FREQ = { md: 12, kvartal: 4, halvaar: 2, aar: 1, engang: 0 };
export const FREQ_TXT = { md: "pr. md", kvartal: "pr. kvartal", halvaar: "pr. halvår", aar: "pr. år", engang: "engang" };
export const CATS = {
  skat: "Ejendomsskat (grundskyld/ejendomsværdiskat)", forsikring: "Forsikring", renovation: "Renovation", vand: "Vand og afløb",
  el: "El", varme: "Varme", forening: "Grundejer-/ejerforening", vedligehold: "Vedligeholdelse", service: "Service (have, rengøring, snerydning)",
  admin: "Administration/udlejning", skorsten: "Skorstensfejer", internet: "Internet/TV", andet: "Andet",
};
/** Udgifter enhver ejendom (bortset fra grunde) normalt har – bruges til at opdage huller. */
export const EXPECTED = ["skat", "forsikring", "renovation", "vand"];

export const num = (v) => {
  if (typeof v === "number") return Number.isFinite(v) ? v : 0;
  const s = String(v ?? "").replace(/\s|kr\.?/gi, "");
  if (/^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(s)) return Number(s.replace(/\./g, "").replace(",", ".")) || 0;
  return Number(s.replace(",", ".")) || 0;
};
export const perYear = (beloeb, frekvens = "md") => num(beloeb) * (FREQ[frekvens] ?? 12);
const rid = () => Math.random().toString(36).slice(2, 10);

/** Ryd en ejendom op og giv den alle lister. Ren funktion. */
export function normalizeEstate(e = {}) {
  const list = (k) => (Array.isArray(e[k]) ? e[k] : []).filter(Boolean).map((x) => ({ id: x.id || rid(), ...x }));
  return {
    id: e.id || "e_" + rid(), navn: String(e.navn || e.adresse || "Ejendom").slice(0, 80), adresse: String(e.adresse || "").slice(0, 120),
    type: TYPES[e.type] ? e.type : "bolig", status: STATUS[e.status] ? e.status : "ejet",
    koebspris: num(e.koebspris), koebsdato: String(e.koebsdato || "").slice(0, 10), vaerdi: num(e.vaerdi), vaerdi_dato: String(e.vaerdi_dato || "").slice(0, 10),
    boligareal: num(e.boligareal), grund: num(e.grund), noter: String(e.noter || "").slice(0, 4000),
    udgifter: list("udgifter"), laan: list("laan"), indtaegter: list("indtaegter"), opgaver: list("opgaver"), undersoegelser: list("undersoegelser"),
    vaerdier: list("vaerdier"), skat: { platform: !!e.skat?.platform },
    created: e.created || Date.now(), updated: e.updated || Date.now(),
  };
}

/** Find ejendommen ud fra id, navn eller adresse (til chatten). Ren funktion. */
export function findEstate(list = [], q) {
  if (!q) return list.length === 1 ? list[0] : null;
  const s = String(q).toLowerCase().trim();
  return list.find((e) => e.id === q) || list.find((e) => e.navn.toLowerCase() === s || e.adresse.toLowerCase() === s)
    || list.find((e) => e.navn.toLowerCase().includes(s) || e.adresse.toLowerCase().includes(s) || (s.length > 3 && s.includes(e.navn.toLowerCase()))) || null;
}

/** Næste forfaldsdato for en post med startdato og frekvens. Ren funktion. */
export function nextDue(item, today = new Date().toISOString().slice(0, 10)) {
  const start = String(item.dato || "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start)) return null;
  const n = FREQ[item.frekvens] ?? 12;
  if (!n) return start >= today ? start : null;
  const step = 12 / n;
  const d = new Date(start + "T12:00:00Z");
  for (let k = 0; k < 600 && d.toISOString().slice(0, 10) < today; k++) d.setUTCMonth(d.getUTCMonth() + step);
  return d.toISOString().slice(0, 10);
}

const addDays = (iso, days) => new Date(Date.parse(iso + "T12:00:00Z") + days * 86400000).toISOString().slice(0, 10);

/** Alle tal for én ejendom. Ren funktion. */
export function estateSummary(e0, today = new Date().toISOString().slice(0, 10)) {
  const e = normalizeEstate(e0);
  const drift = {};
  for (const u of e.udgifter) if (u.frekvens !== "engang") drift[u.kategori || "andet"] = (drift[u.kategori || "andet"] || 0) + perYear(u.beloeb, u.frekvens);
  const driftAar = Object.values(drift).reduce((a, b) => a + b, 0);
  const engang = e.udgifter.filter((u) => u.frekvens === "engang").reduce((a, u) => a + num(u.beloeb), 0);
  const gaeld = e.laan.reduce((a, l) => a + num(l.restgaeld), 0);
  const ydelseAar = e.laan.reduce((a, l) => a + perYear(l.ydelse, l.frekvens || "md"), 0);
  const renterAar = e.laan.reduce((a, l) => a + num(l.restgaeld) * (num(l.rente_pct) + num(l.bidrag_pct)) / 100, 0);   // renter + bidrag
  const afdragAar = Math.max(0, ydelseAar - renterAar);
  const lejeAar = e.indtaegter.filter((i) => !i.til || i.til >= today).reduce((a, i) => a + perYear(i.beloeb, i.frekvens || "md"), 0);
  const vaerdi = e.vaerdi || e.koebspris;
  const friv = vaerdi - gaeld;
  const resultatAar = lejeAar - driftAar - renterAar;            // regnskabsmæssigt (afdrag er opsparing)
  const cashflowAar = lejeAar - driftAar - ydelseAar;             // hvad der går ind/ud af kontoen
  const ltv = vaerdi ? gaeld / vaerdi * 100 : null;
  const afkast = friv > 0 ? resultatAar / friv * 100 : null;
  const brutto = vaerdi && lejeAar ? lejeAar / vaerdi * 100 : null;
  const stigning = e.koebspris && vaerdi ? vaerdi - e.koebspris : 0;
  // Frister de næste 60 dage
  const frister = [];
  for (const u of e.udgifter) { const d = nextDue(u, today); if (d && d <= addDays(today, 60)) frister.push({ dato: d, tekst: u.navn || CATS[u.kategori] || "Udgift", beloeb: num(u.beloeb), slags: "udgift" }); }
  for (const o of e.opgaver) if (o.status !== "faerdig" && o.forfald && o.forfald <= addDays(today, 60)) frister.push({ dato: o.forfald, tekst: o.tekst, beloeb: num(o.pris), slags: "opgave", forsinket: o.forfald < today });
  for (const i of e.indtaegter) if (i.til && i.til >= today && i.til <= addDays(today, 90)) frister.push({ dato: i.til, tekst: `Lejekontrakt udløber (${i.lejer || i.navn || "lejer"})`, beloeb: 0, slags: "kontrakt" });
  frister.sort((a, b) => a.dato.localeCompare(b.dato));
  // Advarsler
  const adv = [];
  if (e.type !== "grund" && e.status !== "solgt") {
    const mangler = EXPECTED.filter((k) => !e.udgifter.some((u) => u.kategori === k));
    if (mangler.length) adv.push(`Mangler udgifter til ${mangler.map((k) => CATS[k].split(" (")[0].toLowerCase()).join(", ")} – tallene er derfor for pæne`);
  }
  for (const l of e.laan) if (l.rentetilpasning && l.rentetilpasning >= today && l.rentetilpasning <= addDays(today, 120)) frister.push({ dato: l.rentetilpasning, tekst: `Rentetilpasning: ${l.navn}`, beloeb: 0, slags: "laan" });
  if (e.laan.some((l) => num(l.restgaeld) > 0 && !num(l.rente_pct))) adv.push("Et lån mangler rentesats – renterne er derfor for lave");
  if (ltv != null && ltv > 80) adv.push(`Belåning ${Math.round(ltv)} % – over 80 % giver dyrere lån og lille buffer`);
  if (e.type === "udlejning" && !e.indtaegter.length) adv.push("Udlejning uden registreret leje");
  if (e.indtaegter.length && cashflowAar < 0) adv.push(`Negativt cashflow: ${Math.round(cashflowAar / 12).toLocaleString("da-DK")} kr/md`);
  if (frister.some((f) => f.forsinket)) adv.push("Der er forsinkede opgaver");
  const rest = e.indtaegter.reduce((a, i) => a + rentStatus(i, today).restance, 0);
  if (rest > 0) adv.push(`Restance: ${Math.round(rest).toLocaleString("da-DK")} kr i ubetalt leje`);
  if (!e.vaerdi && e.koebspris) adv.push("Værdien er ikke opdateret siden købet");
  else if (e.vaerdi_dato && e.vaerdi_dato < addDays(today, -365)) adv.push("Værdien er over et år gammel – opdatér den");
  // Advarsler med vægt (hoej/mellem/lav) og hvilken fane der løser dem – siden sorterer og grupperer efter dem
  const warn = adv.map((t) => ({ tekst: t,
    niveau: /Restance|Negativt cashflow|forsinkede|Belåning/.test(t) ? "hoej" : /Mangler udgifter|mangler rentesats|uden registreret leje/.test(t) ? "mellem" : "lav",
    tab: /Restance|leje/i.test(t) ? "indtaegter" : /rentesats|Belåning/.test(t) ? "laan" : /Mangler udgifter/.test(t) ? "udgifter" : /opgaver/.test(t) ? "opgaver" : "overblik" }));
  const rang = { hoej: 0, mellem: 1, lav: 2 };
  warn.sort((a, b) => rang[a.niveau] - rang[b.niveau]);
  const rente_snit = gaeld && !e.laan.some((l) => num(l.restgaeld) > 0 && !num(l.rente_pct)) ? Math.round(renterAar / gaeld * 1000) / 10 : null;
  const egen = (e.type === "bolig" || e.type === "sommerhus") && !lejeAar;
  const r = (x) => Math.round(x);
  return { id: e.id, navn: e.navn, type: e.type, egen, warn, komplet: completeness(e, today), rente_snit,
    maaned: { drift: r(driftAar / 12), renter: r(renterAar / 12), afdrag: r(afdragAar / 12), leje: r(lejeAar / 12) }, vaerdi: r(vaerdi), gaeld: r(gaeld), friv: r(friv), ltv: ltv == null ? null : Math.round(ltv * 10) / 10,
    driftAar: r(driftAar), drift: Object.fromEntries(Object.entries(drift).map(([k, v]) => [k, r(v)])), engang: r(engang),
    ydelseAar: r(ydelseAar), renterAar: r(renterAar), afdragAar: r(afdragAar), lejeAar: r(lejeAar),
    resultatAar: r(resultatAar), cashflowAar: r(cashflowAar), cashflowMd: r(cashflowAar / 12), udgiftMd: r((driftAar + ydelseAar) / 12),
    afkast_pct: afkast == null ? null : Math.round(afkast * 10) / 10, brutto_pct: brutto == null ? null : Math.round(brutto * 10) / 10,
    stigning: r(stigning), kr_m2_aar: e.boligareal ? r(driftAar / e.boligareal) : null, restance: r(rest), frister, advarsler: adv };
}

/** Hvor komplette er oplysningerne? 0–100 % + hvad der mangler, og hvilken fane det udfyldes på. Ren funktion. */
export function completeness(e0, today = new Date().toISOString().slice(0, 10)) {
  const e = normalizeEstate(e0);
  const tjek = [
    [!!e.adresse, "Adresse", "stamdata"],
    [e.boligareal > 0 || e.type === "grund", "Boligareal", "stamdata"],
    [e.koebspris > 0, "Købspris", "stamdata"],
    [e.vaerdi > 0 && (!e.vaerdi_dato || e.vaerdi_dato >= addDays(today, -365)), "Værdi fra det seneste år", "overblik"],
  ];
  if (e.type !== "grund") for (const k of EXPECTED) tjek.push([e.udgifter.some((u) => u.kategori === k), CATS[k].split(" (")[0], "udgifter"]);
  if (e.laan.length) tjek.push([e.laan.every((l) => num(l.restgaeld) > 0 && num(l.rente_pct) > 0), "Restgæld og rente på alle lån", "laan"]);
  if (e.type === "udlejning" || e.type === "erhverv") tjek.push([e.indtaegter.length > 0, "Leje", "indtaegter"]);
  const ok = tjek.filter((t) => t[0]).length;
  return { pct: Math.round(ok / tjek.length * 100), mangler: tjek.filter((t) => !t[0]).map(([, tekst, tab]) => ({ tekst, tab })) };
}

/** Hele porteføljen. Ren funktion. */
export function portfolio(list = [], today) {
  const act = list.map(normalizeEstate).filter((e) => e.status !== "solgt");
  const rows = act.map((e) => estateSummary(e, today));
  const sum = (k) => rows.reduce((a, x) => a + (x[k] || 0), 0);
  const v = sum("vaerdi"), g = sum("gaeld");
  const leje = rows.filter((x) => !x.egen), egne = rows.filter((x) => x.egen);
  const sumOf = (rs, k) => rs.reduce((a, x) => a + (x[k] || 0), 0);
  const renterAar = sum("renterAar");
  const rang = { hoej: 0, mellem: 1, lav: 2 };
  return { antal: rows.length, vaerdi: v, gaeld: g, friv: v - g, ltv: v ? Math.round(g / v * 1000) / 10 : null,
    renterAar, afdragAar: sum("afdragAar"), stigning: sum("stigning"), restance: sum("restance"),
    rente_snit: g && rows.every((x) => !x.gaeld || x.rente_snit != null) ? Math.round(renterAar / g * 1000) / 10 : null,
    maaned: { drift: Math.round(sum("driftAar") / 12), renter: Math.round(renterAar / 12), afdrag: Math.round(sum("afdragAar") / 12), leje: Math.round(sum("lejeAar") / 12) },
    udlejning: { antal: leje.length, cashflowMd: Math.round(sumOf(leje, "cashflowAar") / 12), lejeAar: sumOf(leje, "lejeAar"),
      brutto_pct: sumOf(leje, "vaerdi") && sumOf(leje, "lejeAar") ? Math.round(sumOf(leje, "lejeAar") / sumOf(leje, "vaerdi") * 1000) / 10 : null },
    egne: { antal: egne.length, udgiftMd: Math.round(sumOf(egne, "udgiftMd")), afdragMd: Math.round(sumOf(egne, "afdragAar") / 12) },
    komplet: rows.length ? Math.round(rows.reduce((a, x) => a + x.komplet.pct, 0) / rows.length) : 0,
    warn: rows.flatMap((x) => x.warn.map((w) => ({ ...w, ejendom: x.navn, id: x.id }))).sort((a, b) => rang[a.niveau] - rang[b.niveau]),
    driftAar: sum("driftAar"), ydelseAar: sum("ydelseAar"), lejeAar: sum("lejeAar"), resultatAar: sum("resultatAar"),
    cashflowMd: Math.round(sum("cashflowAar") / 12), udgiftMd: Math.round((sum("driftAar") + sum("ydelseAar")) / 12),
    frister: rows.flatMap((x) => x.frister.map((f) => ({ ...f, ejendom: x.navn, id: x.id }))).sort((a, b) => a.dato.localeCompare(b.dato)),
    advarsler: rows.flatMap((x) => x.advarsler.map((t) => ({ ejendom: x.navn, id: x.id, tekst: t }))),
    muligheder: act.flatMap((e) => insights(e, today).map((m) => ({ ...m, ejendom: e.navn, id: e.id }))), historik: valueHistory(act), rows };
}

/** Tilføj en post fra chatten/siden. type: udgift | laan | indtaegt | opgave | undersoegelse. Ren funktion (returnerer ny ejendom). */
export function addItem(e0, type, x = {}) {
  const e = normalizeEstate(e0);
  const key = { udgift: "udgifter", laan: "laan", indtaegt: "indtaegter", opgave: "opgaver", undersoegelse: "undersoegelser" }[type];
  if (!key) throw new Error("Ukendt slags post");
  const item = { id: rid(), ...x };
  if (type === "udgift") {
    item.kategori = CATS[x.kategori] ? x.kategori : guessCategory(x.navn || x.kategori || "");
    item.navn = String(x.navn || CATS[item.kategori].split(" (")[0]).slice(0, 80);
    item.beloeb = num(x.beloeb); item.frekvens = FREQ[x.frekvens] != null ? x.frekvens : "md";
    if (!(item.beloeb > 0)) throw new Error("Udgiften skal have et beløb");
  }
  if (type === "laan") {
    item.navn = String(x.navn || x.laangiver || "Lån").slice(0, 80); item.restgaeld = num(x.restgaeld); item.rente_pct = num(x.rente_pct);
    item.bidrag_pct = num(x.bidrag_pct); item.ydelse = num(x.ydelse); item.frekvens = FREQ[x.frekvens] ? x.frekvens : "md";
    item.laangiver = String(x.laangiver || "").slice(0, 60); item.rentetype = LOAN_TYPES[x.rentetype] ? x.rentetype : guessLoanType(`${x.navn || ""} ${x.rentetype || ""}`);
    item.afdragsfri = !!x.afdragsfri; item.rentetilpasning = /^\d{4}-\d{2}-\d{2}$/.test(x.rentetilpasning || "") ? x.rentetilpasning : "";
    if (!(item.restgaeld > 0) && !(item.ydelse > 0)) throw new Error("Lånet skal have en restgæld eller en ydelse");
  }
  if (type === "indtaegt") {
    item.navn = String(x.navn || "Husleje").slice(0, 80); item.beloeb = num(x.beloeb); item.frekvens = FREQ[x.frekvens] != null ? x.frekvens : "md";
    if (!(item.beloeb > 0)) throw new Error("Indtægten skal have et beløb");
  }
  if (type === "opgave") { item.tekst = String(x.tekst || x.navn || "").slice(0, 200); item.status = x.status || "aaben"; item.pris = num(x.pris); if (!item.tekst) throw new Error("Skriv hvad der skal gøres"); }
  e[key] = [...e[key], item];
  e.updated = Date.now();
  return e;
}

const GUESS = [[/skat|grundskyld|ejendomsværdi/i, "skat"], [/forsikr/i, "forsikring"], [/renovation|affald|skrald/i, "renovation"], [/vand|afløb|kloak/i, "vand"],
  [/\bel\b|strøm|elreg/i, "el"], [/varme|fjernvarme|gas|olie|pille|træpille/i, "varme"], [/forening|fællesudg/i, "forening"], [/skorsten/i, "skorsten"],
  [/internet|tv|bredbånd|fiber/i, "internet"], [/admin|udlejningsbureau|honorar/i, "admin"], [/have|græs|snerydning|rengøring|vinduespol/i, "service"],
  [/vedligehold|reparation|maling|tag|vinduer|håndværker/i, "vedligehold"]];
export const guessCategory = (t) => (GUESS.find(([re]) => re.test(t)) || [null, "andet"])[1];


// ---------------- Lejere og huslejebetalinger ----------------
const ym = (iso) => String(iso || "").slice(0, 7);
export function monthsBetween(fra, til) {
  const out = []; if (!/^\d{4}-\d{2}/.test(fra) || !/^\d{4}-\d{2}/.test(til)) return out;
  let [y, m] = fra.slice(0, 7).split("-").map(Number); const [ty, tm] = til.slice(0, 7).split("-").map(Number);
  for (let k = 0; k < 240 && (y < ty || (y === ty && m <= tm)); k++) { out.push(`${y}-${String(m).padStart(2, "0")}`); m++; if (m > 12) { m = 1; y++; } }
  return out;
}

/** Betalingsstatus for en månedlig leje: måneder der skulle være betalt, og restance. Ren funktion. */
export function rentStatus(i, today = new Date().toISOString().slice(0, 10)) {
  if ((i.frekvens || "md") !== "md" || !i.fra) return { maaneder: [], restance: 0, ubetalt: [] };
  const end = i.til && i.til < today ? i.til : today;
  const mdr = monthsBetween(i.fra, end).slice(-24);
  const bet = i.betalinger || {};
  // Måneder før den første registrerede betaling er "ukendt" – ellers bliver en lejer, man først begynder at følge nu,
  // regnet som skyldig i al leje siden indflytning. Er intet registreret endnu, regnes der ingen restance.
  const forste = Object.keys(bet).filter((k) => /^\d{4}-\d{2}$/.test(k)).sort()[0];
  const forfalden = (k) => k < ym(today) || Number(today.slice(8, 10)) > 5;   // forfald d. 1., 5 dages frist
  const ubetalt = forste ? mdr.filter((k) => k >= forste && bet[k] !== "betalt" && forfalden(k)) : [];
  return { maaneder: mdr.map((k) => ({ maaned: k, status: bet[k] || (ubetalt.includes(k) ? "mangler" : forfalden(k) ? "ukendt" : "ikke forfalden") })),
    ubetalt, restance: ubetalt.length * num(i.beloeb), registreret: !!forste };
}

/** Marker en husleje som betalt/ikke betalt. Ren funktion (ny ejendom). */
export function setPayment(e0, rentId, maaned, status = "betalt") {
  const e = normalizeEstate(e0);
  if (!/^\d{4}-\d{2}$/.test(maaned)) throw new Error("Måned skal være ÅÅÅÅ-MM");
  e.indtaegter = e.indtaegter.map((i) => (i.id === rentId ? { ...i, betalinger: { ...(i.betalinger || {}), [maaned]: status } } : i));
  return e;
}

// ---------------- Værdi over tid ----------------
/** Ny værdi + historik (samme dag overskrives). Ren funktion. */
export function setValue(e0, vaerdi, kilde = "dig", dato = new Date().toISOString().slice(0, 10)) {
  const e = normalizeEstate(e0);
  const v = num(vaerdi); if (!(v > 0)) throw new Error("Værdien skal være et beløb");
  const hist = e.vaerdier.filter((x) => x.dato !== dato);
  if (!hist.length && e.koebspris && e.koebsdato && e.koebsdato < dato) hist.push({ id: rid(), dato: e.koebsdato, vaerdi: e.koebspris, kilde: "købspris" });
  e.vaerdier = [...hist, { id: rid(), dato, vaerdi: v, kilde }].sort((a, b) => a.dato.localeCompare(b.dato)).slice(-60);
  e.vaerdi = v; e.vaerdi_dato = dato;
  return e;
}

// ---------------- Hvis du sælger nu ----------------
/** Overslag over provenu ved salg. Ren funktion. */
export function saleCalc(e0, { pris, maegler_pct = 1.5, maegler_fast = 25000, oevrige = 15000 } = {}) {
  const e = normalizeEstate(e0);
  const p = num(pris) || e.vaerdi || e.koebspris;
  const gaeld = e.laan.reduce((a, l) => a + num(l.restgaeld), 0);
  const maegler = p * maegler_pct / 100 + maegler_fast;
  const netto = p - maegler - oevrige - gaeld;
  const forbedringer = e.udgifter.filter((u) => u.frekvens === "engang" && u.kategori !== "vedligehold").reduce((a, u) => a + num(u.beloeb), 0);
  const avance = p - maegler - oevrige - (e.koebspris || 0) - forbedringer;
  const skattefri = e.type === "bolig" || e.type === "sommerhus";
  return { pris: Math.round(p), maegler: Math.round(maegler), oevrige: Math.round(oevrige), gaeld: Math.round(gaeld), provenu: Math.round(netto),
    avance: Math.round(avance), skat: skattefri ? "Normalt skattefri (parcelhusreglen/sommerhus brugt af dig) – kræver at du har boet/brugt den" : "Avancen er skattepligtig (ejendomsavancebeskatning) – få revisor til at regne den præcise skat",
    note: "Indfrielse kan koste kurstab/gebyr på lånet – tjek med banken." };
}

/** Hvad sker der, hvis renten ændrer sig? Ren funktion. */
export function rateShock(e0, delta_pct = 2, today) {
  const e = normalizeEstate(e0);
  const r0 = estateSummary(e, today);
  // Fastforrentede lån påvirkes ikke, før de omlægges
  const extra = e.laan.filter((l) => l.rentetype !== "fast").reduce((a, l) => a + num(l.restgaeld) * num(delta_pct) / 100, 0);
  return { ekstra_aar: Math.round(extra), ekstra_md: Math.round(extra / 12), cashflowMd: Math.round((r0.cashflowAar - extra) / 12) };
}

// ---------------- Årsregnskab ----------------
/** Indtægter og udgifter for et kalenderår (til udlejning/skat). Ren funktion. */
export function yearReport(e0, aar = new Date().getFullYear()) {
  const e = normalizeEstate(e0);
  const y = String(aar), start = `${y}-01-01`, slut = `${y}-12-31`;
  const leje = [];
  for (const i of e.indtaegter) {
    const fra = i.fra && i.fra > start ? i.fra : start, til = i.til && i.til < slut ? i.til : slut;
    if (fra > til) continue;
    const mdr = (i.frekvens || "md") === "md" ? monthsBetween(fra, til).length : null;
    const bel = mdr != null ? mdr * num(i.beloeb) : perYear(i.beloeb, i.frekvens);
    const betalt = mdr != null && i.betalinger ? monthsBetween(fra, til).filter((k) => i.betalinger[k] === "betalt").length * num(i.beloeb) : null;
    leje.push({ navn: i.navn, lejer: i.lejer || "", beloeb: Math.round(bel), betalt: betalt == null ? null : Math.round(betalt) });
  }
  const udg = {};
  for (const u of e.udgifter) {
    const v = u.frekvens === "engang" ? (String(u.dato || "").startsWith(y) ? num(u.beloeb) : 0) : perYear(u.beloeb, u.frekvens);
    if (v) udg[u.kategori || "andet"] = (udg[u.kategori || "andet"] || 0) + v;
  }
  const renter = e.laan.reduce((a, l) => a + num(l.restgaeld) * (num(l.rente_pct) + num(l.bidrag_pct)) / 100, 0);   // bidrag er også fradragsberettiget
  const ind = leje.reduce((a, x) => a + x.beloeb, 0), ud = Object.values(udg).reduce((a, b) => a + b, 0);
  return { aar: Number(y), leje, indtaegter: Math.round(ind), udgifter: Object.fromEntries(Object.entries(udg).map(([k, v]) => [k, Math.round(v)])), udgifter_i_alt: Math.round(ud),
    renter: Math.round(renter), resultat: Math.round(ind - ud - renter),
    note: "Overslag ud fra registrerede poster. Renter er beregnet af restgælden; brug årsopgørelsen fra banken. Udlejning af egen bolig/værelse og sommerhus har egne skatteregler (bundfradrag) – tjek med SKAT/revisor." };
}

// ---------------- Skat (overslag) ----------------
/** Satser for indkomståret 2026 (skat.dk / Skatteministeriet). Rentefradragets værdi er ca.-tal (afhænger af kommunen). */
export const TAX = { aar: 2026, rente_lav: 0.33, rente_hoej: 0.25, graense: 50000, graense_par: 100000,
  sommer_privat: 13800, sommer_platform: 50200, bolig_privat: 13800, bolig_platform: 35100, andel: 0.6 };

/** Renter og bidrag for et år (restgæld × (rente + bidrag)). Ren funktion. */
export const yearInterest = (e0) => Math.round(normalizeEstate(e0).laan.reduce((a, l) => a + num(l.restgaeld) * (num(l.rente_pct) + num(l.bidrag_pct)) / 100, 0));

/** Skatteværdi af rentefradraget: ca. 33 % op til grænsen og ca. 25 % over (grænsen gælder alle dine renter tilsammen). Ren funktion. */
export function interestRelief(renter, { par = false } = {}) {
  const g = par ? TAX.graense_par : TAX.graense, r = Math.max(0, num(renter));
  return Math.round(Math.min(r, g) * TAX.rente_lav + Math.max(0, r - g) * TAX.rente_hoej);
}

/** Skatteoverslag for én ejendom og ét år: tal til årsopgørelsen/revisor – ikke rådgivning. Ren funktion. */
export function taxYear(e0, aar = new Date().getFullYear(), { par = false } = {}) {
  const e = normalizeEstate(e0), rep = yearReport(e, aar), renter = yearInterest(e), leje = rep.indtaegter;
  const out = { aar: rep.aar, renter, fradrag: interestRelief(renter, { par }), leje, linjer: [], note: "" };
  if (e.type === "sommerhus" && leje) {
    const bund = e.skat.platform ? TAX.sommer_platform : TAX.sommer_privat, skattepligtig = Math.round(Math.max(0, leje - bund) * TAX.andel);
    out.metode = "bundfradrag"; out.skattepligtig = skattepligtig;
    out.linjer = [["Lejeindtægt (inkl. forbrug)", leje], [`Bundfradrag ${e.skat.platform ? "via bureau/platform" : "privat udlejning"}`, -Math.min(leje, bund)], ["Skattepligtigt (60 % af resten) – rubrik 37", skattepligtig]];
    out.note = `Sommerhus: bundfradrag ${kr0(TAX.sommer_privat)} (privat) eller ${kr0(TAX.sommer_platform)} (bureau/platform, der indberetter) i ${TAX.aar}; 60 % af resten beskattes. Du kan i stedet vælge regnskabsmæssigt fradrag (så kan du ikke skifte tilbage).`;
  } else if (["udlejning", "erhverv"].includes(e.type) && leje) {
    const overskud = leje - rep.udgifter_i_alt;
    out.metode = "regnskab"; out.skattepligtig = overskud;
    out.linjer = [["Lejeindtægt", leje], ["Driftsudgifter", -rep.udgifter_i_alt], ["Overskud før renter", overskud], ["Renter og bidrag (kapitalindkomst)", -renter], ["Resultat efter renter", overskud - renter]];
    out.note = "Udlejningsejendom: overskud før renter er som udgangspunkt personlig indkomst, renterne trækkes fra i kapitalindkomsten. Virksomhedsordningen/kapitalafkastordningen kan give en anden skat – tal med en revisor.";
  } else if (leje) {
    out.metode = "egen"; out.note = `Udlejning af egen bolig eller værelse: bundfradrag ${kr0(TAX.bolig_privat)} (uden platform) eller ${kr0(TAX.bolig_platform)} (via platform, der indberetter) i ${TAX.aar} – eller en regel med 1,33 % af ejendomsværdien / regnskab. Tjek skat.dk.`;
  }
  if (renter) out.linjer.push(["Anslået skatteværdi af rentefradraget", out.fradrag]);
  return out;
}

/** Samlet for alle ejendomme: renter og rentefradrag (grænsen gælder samlet). Ren funktion. */
export function taxPortfolio(list = [], aar, opt = {}) {
  const rows = list.map(normalizeEstate).filter((e) => e.status !== "solgt").map((e) => ({ id: e.id, navn: e.navn, ...taxYear(e, aar, opt) }));
  const renter = rows.reduce((a, r) => a + r.renter, 0);
  return { rows, renter, fradrag: interestRelief(renter, opt), skattepligtig_sommerhus: rows.filter((r) => r.metode === "bundfradrag").reduce((a, r) => a + r.skattepligtig, 0),
    overskud_udlejning: rows.filter((r) => r.metode === "regnskab").reduce((a, r) => a + r.skattepligtig, 0) };
}
const kr0 = (n) => Math.round(n).toLocaleString("da-DK") + " kr";

export function reportCsv(r, navn = "") {
  const rows = [["Ejendom", navn], ["År", r.aar], [], ["Indtægter", ""], ...r.leje.map((l) => [`${l.navn}${l.lejer ? " (" + l.lejer + ")" : ""}`, l.beloeb]), ["I alt", r.indtaegter], [],
    ["Udgifter", ""], ...Object.entries(r.udgifter).map(([k, v]) => [CATS[k] || k, v]), ["Renter og bidrag (anslået)", r.renter], ["I alt", r.udgifter_i_alt + r.renter], [], ["Resultat", r.resultat]];
  return "\ufeff" + rows.map((x) => x.map((c) => `"${String(c ?? "").replace(/"/g, '""')}"`).join(";")).join("\n");
}

// ---------------- Regninger → ejendom ----------------
/** Regninger fra Regninger-siden, der sandsynligvis hører til ejendommen. Ren funktion. */
export function matchBills(e0, bills = []) {
  const e = normalizeEstate(e0);
  const words = [...new Set(`${e.navn} ${String(e.adresse || "").split(",")[0]}`.toLowerCase().match(/[a-zæøå]{4,}/g) || [])].filter((w) => !["kommune", "ejendom", "sommerhus"].includes(w));
  const known = new Set(e.udgifter.map((u) => `${u.navn}|${num(u.beloeb)}`.toLowerCase()));
  return bills.filter((b) => {
    const t = `${b.kreditor} ${b.note || ""}`.toLowerCase();
    const cat = guessCategory(t);
    const ok = words.some((w) => t.includes(w)) || (cat !== "andet" && ["skat", "forsikring", "renovation", "vand", "forening"].includes(cat) && /ejendom|grundskyld|bolig|hus|forsikring|renovation|vand|forening/.test(t));
    return ok && !known.has(`${b.kreditor}|${num(b.beloeb)}`.toLowerCase());
  }).map((b) => ({ ...b, kategori: guessCategory(`${b.kreditor} ${b.note || ""}`) }));
}


// ---------------- Lån ----------------
export const LOAN_TYPES = { fast: "Fast rente", f1: "F1", f3: "F3", f5: "F5", fkort: "F-kort/variabel", rentemax: "Renteloft", bank: "Banklån", andet: "Andet" };
export const LENDERS = ["Totalkredit", "Nykredit", "Realkredit Danmark", "Jyske Realkredit", "BRFkredit", "DLR Kredit", "Nordea Kredit", "LR Realkredit", "Danske Bank", "Nordea", "Jyske Bank", "Sydbank", "Arbejdernes Landsbank", "Spar Nord", "Lån & Spar"];
export function guessLoanType(t) {
  const s = String(t).toLowerCase();
  return /f-?kort|cibor|cita|kort rente|variabel/.test(s) ? "fkort" : /\bf1\b|1-årig|1 år/.test(s) ? "f1" : /\bf3\b|3-årig/.test(s) ? "f3" : /\bf5\b|5-årig/.test(s) ? "f5"
    : /renteloft|rentemax|cap/.test(s) ? "rentemax" : /fast rente|fastforrentet|obligationslån|\d,\d+\s*%\s*(?:20[3-5]\d)/.test(s) ? "fast" : /banklån|boliglån|privatlån|bank/.test(s) ? "bank" : "andet";
}

// ---------------- Værdi over tid for hele porteføljen ----------------
/** Samlet værdi pr. dato: for hver ejendom bruges den senest kendte værdi (købsprisen fra købsdatoen). Ren funktion. */
export function valueHistory(list = []) {
  const act = list.map(normalizeEstate).filter((e) => e.status !== "solgt");
  const pts = act.map((e) => {
    const p = e.vaerdier.map((v) => ({ dato: v.dato, vaerdi: num(v.vaerdi) }));
    if (e.koebspris && e.koebsdato && !p.some((v) => v.dato === e.koebsdato)) p.push({ dato: e.koebsdato, vaerdi: e.koebspris });
    if (e.vaerdi && e.vaerdi_dato && !p.some((v) => v.dato === e.vaerdi_dato)) p.push({ dato: e.vaerdi_dato, vaerdi: e.vaerdi });
    return p.filter((v) => /^\d{4}-\d{2}-\d{2}$/.test(v.dato) && v.vaerdi > 0).sort((a, b) => a.dato.localeCompare(b.dato));
  });
  const datoer = [...new Set(pts.flat().map((v) => v.dato))].sort();
  const koeb = new Set(act.filter((e) => e.koebsdato).map((e) => e.koebsdato));
  return datoer.map((d) => ({ dato: d, koeb: koeb.has(d) && d !== datoer[0], vaerdi: Math.round(pts.reduce((a, p) => { const k = p.filter((v) => v.dato <= d).at(-1); return a + (k ? k.vaerdi : 0); }, 0)) }));
}

// ---------------- Muligheder: konkrete råd med beløb ----------------
/** Ting der kan spare penge eller bør gøres nu – med et anslået beløb og en handling. Ren funktion. */
export function insights(e0, today = new Date().toISOString().slice(0, 10)) {
  const e = normalizeEstate(e0);
  const r = estateSummary(e, today);
  const out = [];
  const rk = e.laan.filter((l) => l.rentetype !== "bank" && num(l.restgaeld) > 0);
  // Belåningsgrænser: realkreditinstitutterne sænker typisk bidragssatsen under 80, 60 og 40 %
  if (r.vaerdi && r.gaeld && rk.some((l) => num(l.bidrag_pct) > 0)) {
    const t = [80, 60, 40].find((x) => r.ltv > x);
    if (t) {
      const need = Math.round(r.gaeld - t / 100 * r.vaerdi);
      if (need > 0 && need <= r.gaeld * 0.15) out.push({ tekst: `Afdrag ${need.toLocaleString("da-DK")} kr, så kommer belåningen under ${t} %`, detalje: "Realkreditinstitutterne giver typisk lavere bidragssats under 80, 60 og 40 % – spørg banken, hvad du sparer.", handling: "laan", beloeb: need });
    }
  }
  for (const l of e.laan) {
    if (l.rentetilpasning && l.rentetilpasning >= today && l.rentetilpasning <= addDays(today, 150))
      out.push({ tekst: `Rentetilpasning på ${l.navn} ${l.rentetilpasning.split("-").reverse().join("/")}`, detalje: "Tjek dagens renter og overvej fast rente eller en anden løbetid i god tid.", handling: "renter" });
    if (l.rentetype === "fast" && num(l.rente_pct) >= 4 && num(l.restgaeld) > 0)
      out.push({ tekst: `${l.navn}: fast rente på ${String(l.rente_pct).replace(".", ",")} %`, detalje: "Er renten på nye fastforrentede lån faldet mindst ca. 1 %-point, kan det betale sig at omlægge ned.", handling: "renter" });
  }
  const bank = e.laan.filter((l) => l.rentetype === "bank" && num(l.restgaeld) > 0 && num(l.rente_pct) > 0);
  const rkRente = rk.length ? rk.reduce((a, l) => a + num(l.restgaeld) * (num(l.rente_pct) + num(l.bidrag_pct)), 0) / rk.reduce((a, l) => a + num(l.restgaeld), 0) : 4.5;
  for (const l of bank) {
    const spar = Math.round(num(l.restgaeld) * (num(l.rente_pct) - rkRente) / 100);
    if (spar > 2000 && (r.ltv == null || r.ltv < 80)) out.push({ tekst: `Flyt ${l.navn} ind i realkreditlånet – ca. ${spar.toLocaleString("da-DK")} kr/år`, detalje: `Banklånet koster ${String(l.rente_pct).replace(".", ",")} % mod ca. ${rkRente.toFixed(1).replace(".", ",")} % i realkredit, og belåningen er under 80 %. Omkostninger ved omlægning er ikke regnet med.`, handling: "laan", beloeb: spar });
  }
  if (r.brutto_pct != null && r.brutto_pct < 4 && e.type !== "bolig") out.push({ tekst: `Bruttoafkast kun ${String(r.brutto_pct).replace(".", ",")} %`, detalje: "Under ca. 4 % er udlejningen svag i forhold til værdien – tjek om lejen følger markedet.", handling: "udlej" });
  for (const i of e.indtaegter) if (i.til && i.til >= today && i.til <= addDays(today, 90))
    out.push({ tekst: `Lejekontrakten med ${i.lejer || i.navn} udløber ${i.til.split("-").reverse().join("/")}`, detalje: "Forlæng, genudlej eller varsl en lejeregulering i god tid.", handling: "indtaegter" });
  return out;
}
