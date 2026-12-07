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
  const renterAar = e.laan.reduce((a, l) => a + num(l.restgaeld) * num(l.rente_pct) / 100, 0);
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
  if (ltv != null && ltv > 80) adv.push(`Belåning ${Math.round(ltv)} % – over 80 % giver dyrere lån og lille buffer`);
  if (e.type === "udlejning" && !e.indtaegter.length) adv.push("Udlejning uden registreret leje");
  if (e.indtaegter.length && cashflowAar < 0) adv.push(`Negativt cashflow: ${Math.round(cashflowAar / 12).toLocaleString("da-DK")} kr/md`);
  if (frister.some((f) => f.forsinket)) adv.push("Der er forsinkede opgaver");
  if (!e.vaerdi && e.koebspris) adv.push("Værdien er ikke opdateret siden købet");
  else if (e.vaerdi_dato && e.vaerdi_dato < addDays(today, -365)) adv.push("Værdien er over et år gammel – opdatér den");
  const r = (x) => Math.round(x);
  return { id: e.id, navn: e.navn, vaerdi: r(vaerdi), gaeld: r(gaeld), friv: r(friv), ltv: ltv == null ? null : Math.round(ltv * 10) / 10,
    driftAar: r(driftAar), drift: Object.fromEntries(Object.entries(drift).map(([k, v]) => [k, r(v)])), engang: r(engang),
    ydelseAar: r(ydelseAar), renterAar: r(renterAar), afdragAar: r(afdragAar), lejeAar: r(lejeAar),
    resultatAar: r(resultatAar), cashflowAar: r(cashflowAar), cashflowMd: r(cashflowAar / 12), udgiftMd: r((driftAar + ydelseAar) / 12),
    afkast_pct: afkast == null ? null : Math.round(afkast * 10) / 10, brutto_pct: brutto == null ? null : Math.round(brutto * 10) / 10,
    stigning: r(stigning), kr_m2_aar: e.boligareal ? r(driftAar / e.boligareal) : null, frister, advarsler: adv };
}

/** Hele porteføljen. Ren funktion. */
export function portfolio(list = [], today) {
  const act = list.map(normalizeEstate).filter((e) => e.status !== "solgt");
  const rows = act.map((e) => estateSummary(e, today));
  const sum = (k) => rows.reduce((a, x) => a + (x[k] || 0), 0);
  const v = sum("vaerdi"), g = sum("gaeld");
  return { antal: rows.length, vaerdi: v, gaeld: g, friv: v - g, ltv: v ? Math.round(g / v * 1000) / 10 : null,
    driftAar: sum("driftAar"), ydelseAar: sum("ydelseAar"), lejeAar: sum("lejeAar"), resultatAar: sum("resultatAar"),
    cashflowMd: Math.round(sum("cashflowAar") / 12), udgiftMd: Math.round((sum("driftAar") + sum("ydelseAar")) / 12),
    frister: rows.flatMap((x) => x.frister.map((f) => ({ ...f, ejendom: x.navn, id: x.id }))).sort((a, b) => a.dato.localeCompare(b.dato)),
    advarsler: rows.flatMap((x) => x.advarsler.map((t) => ({ ejendom: x.navn, id: x.id, tekst: t }))), rows };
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
    item.navn = String(x.navn || "Lån").slice(0, 80); item.restgaeld = num(x.restgaeld); item.rente_pct = num(x.rente_pct);
    item.ydelse = num(x.ydelse); item.frekvens = FREQ[x.frekvens] ? x.frekvens : "md";
    if (!(item.restgaeld > 0)) throw new Error("Lånet skal have en restgæld");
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
