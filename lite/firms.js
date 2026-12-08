// Flere firmaer: hvert firma har sine egne kunder, medarbejdere, opgaver, fakturaer, tilbud, udgifter og aftaler.
// Alle poster ligger stadig i de samme lister (state.business.*), så synkronisering, signaler og dagens overblik
// virker uændret. Hver post har et `firma`-felt; poster uden felt hører til hovedfirmaet ("main").
// Siderne og chatten arbejder på et "udsnit" af det aktive firma (scope) og skriver det tilbage (commit).
// Rene funktioner uden DOM – testes i node.

export const MAIN = "main";
export const FIRM_KEYS = ["customers", "employees", "jobs", "invoices", "agreements", "quotes", "expenses"];
export const COLORS = ["#D4AF37", "#38D4FF", "#7CE38B", "#FF8A65", "#B388FF", "#FF5C8A", "#4DD0E1", "#FFD54F"];
export const ICONS = ["🏢", "🧽", "🔨", "💻", "🏠", "🚚", "🍽️", "🌿", "📦", "⚡"];

/** Moduler der kan slås til og fra pr. firma (menuen viser kun de aktive). */
export const MODULES = {
  week: ["Ugeplan", "Besøg pr. medarbejder, rute og tid"],
  agreements: ["Faste aftaler", "Tilbagevendende besøg og abonnementer"],
  quotes: ["Tilbud", "Tilbud der kan blive til fakturaer"],
  expenses: ["Udgifter", "Køb, kørsel og regninger med moms"],
  money: ["Løn & DB", "Løn og dækningsbidrag pr. kunde"],
};
/** Standardmoduler efter branche. */
export function modulesFor(branche = "") {
  const b = String(branche).toLowerCase();
  if (/rengør|clean|vindue|service|pleje/.test(b)) return ["week", "agreements", "quotes", "expenses", "money"];
  return ["quotes", "expenses"];
}

const newId = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
const str = (v, n = 200) => String(v ?? "").trim().slice(0, n);
const norm = (s) => String(s || "").toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ").trim();

/** Sørger for at alle lister findes, og at der er mindst ét firma (hovedfirmaet laves ud fra de gamle oplysninger). */
export function ensureFirms(b, settings = {}) {
  b ||= {};
  for (const k of FIRM_KEYS) b[k] = cleanList(b[k]);
  b.companies = cleanList(b.companies).filter((c) => c.id != null);
  if (!b.companies.some((c) => c.id === MAIN)) {
    const co = settings.company || {};
    const prof = String(settings.profile?.firma || "");
    const navn = co.navn || (prof.split(/[·(]/)[0].trim()) || "Mit firma";
    const branche = /rengør/i.test(prof) || /clean/i.test(navn) ? "Rengøring" : "";
    b.companies.unshift({ id: MAIN, navn, branche, farve: COLORS[0], ikon: branche ? "🧽" : "🏢", moduler: modulesFor(branche), oprettet: new Date().toISOString().slice(0, 10) });
  }
  return b;
}

/** Tåler data i alle former (fx fra synk eller ældre versioner): altid en liste af objekter. Beholder listen, hvis den er fin. */
export function cleanList(v) {
  const arr = Array.isArray(v) ? v : v && typeof v === "object" ? (Array.isArray(v.items) ? v.items : Array.isArray(v.data) ? v.data : Object.values(v)) : [];
  return arr.every((x) => x && typeof x === "object" && !Array.isArray(x)) ? arr : arr.filter((x) => x && typeof x === "object" && !Array.isArray(x));
}

export const firmOf = (rec) => rec?.firma || MAIN;
export const inFirm = (rec, id) => firmOf(rec) === (id || MAIN);

/** Det aktive firma (falder tilbage til hovedfirmaet, hvis det valgte er slettet). */
export function activeFirm(b, settings = {}) {
  ensureFirms(b, settings);
  return b.companies.find((c) => c.id === settings.activeFirm) || b.companies.find((c) => c.id === MAIN) || b.companies[0];
}

const key = (x) => (x && x.id != null ? "id:" + x.id : x);

/** Udsnit af ét firma: samme objekter (så ændringer på en post slår igennem), men kun firmaets poster. */
export function scope(b, id) {
  const v = { firmId: id || MAIN };
  const orig = {};
  for (const k of FIRM_KEYS) { v[k] = (b[k] || []).filter((x) => inFirm(x, v.firmId)); orig[k] = new Set(v[k].map(key)); }
  Object.defineProperty(v, "_orig", { value: orig, enumerable: false });
  return v;
}

/**
 * Skriv et udsnit tilbage. Udsnittets poster kommer først (nye får firma-mærket). Poster der er slettet i udsnittet
 * fjernes; poster der er kommet til andre steder imens (chat, synk) bliver liggende.
 */
export function commit(b, v) {
  const id = v.firmId || MAIN;
  for (const k of FIRM_KEYS) {
    if (!Array.isArray(v[k])) continue;
    const mine = v[k].map((x) => { if (id !== MAIN && x && x.firma !== id) x.firma = id; return x; });
    const keep = new Set(mine.map(key)), was = v._orig?.[k] || new Set();
    b[k] = [...mine, ...(b[k] || []).filter((x) => !keep.has(key(x)) && !was.has(key(x)))];
    v._orig && (v._orig[k] = keep);
  }
  return b;
}

/** Kør en funktion på det aktive firmas udsnit og skriv tilbage. */
export function withFirm(b, id, fn) {
  const v = scope(b, id);
  const out = fn(v);
  if (out && typeof out.then === "function") return out.then((r) => (commit(b, v), r));
  commit(b, v);
  return out;
}

/** Ikon ud fra branche. */
export function iconFor(branche = "") {
  const b = String(branche).toLowerCase();
  return /rengør|clean/.test(b) ? "🧽" : /tømrer|byg|håndværk|murer|snedker/.test(b) ? "🔨" : /web|it|software|udvikl/.test(b) ? "💻" : /bolig|ejendom/.test(b) ? "🏠" : /transport|flyt/.test(b) ? "🚚" : /restaurant|café|mad/.test(b) ? "🍽️" : /have|anlæg/.test(b) ? "🌿" : "🏢";
}

/** Nyt firma. Returnerer firmaet. */
export function addFirm(b, f = {}) {
  ensureFirms(b);
  const navn = str(f.navn, 80);
  if (!navn) throw new Error("Firmaet mangler et navn");
  if (b.companies.some((c) => norm(c.navn) === norm(navn))) throw new Error(`Der findes allerede et firma der hedder ${navn}`);
  const branche = str(f.branche, 60);
  const c = { id: newId(), navn, branche, cvr: str(f.cvr, 20), adresse: str(f.adresse), tlf: str(f.tlf, 30), email: str(f.email, 120),
    bank: str(f.bank, 80), frist: +f.frist || 8, farve: COLORS.includes(f.farve) ? f.farve : COLORS[b.companies.length % COLORS.length],
    ikon: ICONS.includes(f.ikon) ? f.ikon : iconFor(branche), moduler: Array.isArray(f.moduler) ? f.moduler.filter((m) => MODULES[m]) : modulesFor(branche),
    oprettet: new Date().toISOString().slice(0, 10) };
  b.companies.push(c);
  return c;
}

/** Opdatér firmaets oplysninger (kun kendte felter). */
export function updateFirm(b, id, f = {}) {
  const c = (b.companies || []).find((x) => x.id === id);
  if (!c) throw new Error("Firmaet findes ikke");
  for (const k of ["navn", "branche", "cvr", "adresse", "tlf", "email", "bank", "web"]) if (f[k] != null) c[k] = str(f[k], k === "navn" ? 80 : 200);
  if (f.frist != null) c.frist = Math.max(1, Math.min(90, +f.frist || 8));
  if (f.farve && COLORS.includes(f.farve)) c.farve = f.farve;
  if (f.ikon && ICONS.includes(f.ikon)) c.ikon = f.ikon;
  if (Array.isArray(f.moduler)) c.moduler = f.moduler.filter((m) => MODULES[m]);
  if (!c.navn) throw new Error("Firmaet skal have et navn");
  c.updatedAt = Date.now();
  return c;
}

/** Slet et firma og alle dets poster. Hovedfirmaet kan ikke slettes. Returnerer antal slettede poster. */
export function removeFirm(b, id) {
  if (id === MAIN) throw new Error("Hovedfirmaet kan ikke slettes – omdøb det i stedet");
  let n = 0;
  for (const k of FIRM_KEYS) { const before = (b[k] || []).length; b[k] = (b[k] || []).filter((x) => !inFirm(x, id)); n += before - b[k].length; }
  b.companies = (b.companies || []).filter((c) => c.id !== id);
  return n;
}

/** Find firma ud fra navn (præcis, starter med, indeholder). */
export function findFirm(b, name) {
  const n = norm(name); if (!n) return null;
  const cs = b.companies || [];
  return cs.find((c) => norm(c.navn) === n) || cs.find((c) => norm(c.navn).startsWith(n)) || cs.find((c) => norm(c.navn).includes(n)) || null;
}

/** Oplysninger til fakturaer/tilbud. Hovedfirmaet bruger også de gamle indstillinger (settings.company). */
export function firmInfo(b, id, settings = {}) {
  const c = (b.companies || []).find((x) => x.id === id) || {};
  const old = id === MAIN ? settings.company || {} : {};
  const pick = (k) => c[k] || old[k] || "";
  return { navn: pick("navn") || "Mit firma", adresse: pick("adresse"), cvr: pick("cvr"), tlf: pick("tlf"), email: pick("email"), bank: pick("bank"), frist: +(c.frist || old.frist) || 8 };
}

// ---------------- Beløb ----------------
const lineSum = (ls) => (ls || []).reduce((s, l) => s + (+l.antal || 0) * (+l.pris || 0), 0);
export const totals = (doc) => { const ex = lineSum(doc.linjer); return { ex, moms: ex * 0.25, total: ex * 1.25 }; };
const ym = (d) => String(d || "").slice(0, 7);

// ---------------- Tilbud ----------------
export const QUOTE_STATUS = ["kladde", "sendt", "accepteret", "afvist"];
export function nextQuoteNo(v) { return Math.max(100, ...(v.quotes || []).map((q) => +q.nr || 0)) + 1; }
export function addQuote(v, { kunde, titel, linjer, gyldig } = {}) {
  const ls = (linjer || []).map((l) => ({ tekst: str(l.tekst, 200), antal: +l.antal || 1, pris: +l.pris || 0 })).filter((l) => l.tekst);
  if (!kunde) throw new Error("Vælg en kunde");
  if (!ls.length) throw new Error("Tilføj mindst én linje");
  const today = new Date().toISOString().slice(0, 10);
  const q = { id: newId(), nr: nextQuoteNo(v), kunde, titel: str(titel, 120), dato: today, gyldig: /^\d{4}-\d{2}-\d{2}$/.test(gyldig || "") ? gyldig : addDaysIso(today, 30), linjer: ls, status: "kladde" };
  v.quotes.unshift(q);
  return q;
}
/** Konvertering: hvor mange af de afgjorte tilbud blev til ordrer – og hvilke skal der følges op på? Ren funktion. */
export function quoteStats(v, now = new Date()) {
  const qs = v.quotes || [], today = now.toISOString().slice(0, 10);
  const by = (st) => qs.filter((q) => q.status === st), val = (list) => list.reduce((t, q) => t + lineSum(q.linjer), 0);
  const acc = by("accepteret"), afv = by("afvist"), ude = by("sendt"), afgjort = acc.length + afv.length;
  const dage = (q) => Math.floor((Date.parse(today) - Date.parse(q.dato)) / 864e5);
  return { i_alt: qs.length, kladder: by("kladde").length, ude: ude.length, ude_vaerdi: val(ude), accepteret: acc.length, afvist: afv.length,
    konvertering: afgjort ? Math.round(acc.length / afgjort * 100) : null, vundet_vaerdi: val(acc), snit_vundet: acc.length ? val(acc) / acc.length : 0,
    foelg_op: ude.filter((q) => dage(q) >= 7).map((q) => ({ id: q.id, nr: q.nr, kunde: q.kunde, dage: dage(q) })),
    udloeber: ude.filter((q) => q.gyldig && q.gyldig >= today && (Date.parse(q.gyldig) - Date.parse(today)) / 864e5 <= 5).map((q) => ({ id: q.id, nr: q.nr, kunde: q.kunde, gyldig: q.gyldig })) };
}
/** Accepteret tilbud → fakturakladde (samme linjer). */
export function quoteToInvoice(v, quoteId) {
  const q = v.quotes.find((x) => x.id === quoteId);
  if (!q) throw new Error("Tilbuddet findes ikke");
  if (q.faktura) throw new Error(`Tilbuddet er allerede faktureret (#${q.faktura})`);
  const nr = Math.max(1000, ...v.invoices.map((i) => +i.nr || 0)) + 1;
  const inv = { id: newId(), nr, kunde: q.kunde, dato: new Date().toISOString().slice(0, 10), linjer: q.linjer.map((l) => ({ ...l })), status: "kladde", tilbud: q.nr };
  v.invoices.unshift(inv);
  q.status = "accepteret"; q.faktura = nr;
  return inv;
}
function addDaysIso(s, n) { return new Date(Date.parse(s + "T12:00:00Z") + n * 864e5).toISOString().slice(0, 10); }

// ---------------- Udgifter ----------------
export const EXPENSE_CATS = ["Materialer", "Kørsel", "Udstyr", "Software", "Husleje", "Forsikring", "Reklame", "Løn", "Andet"];
export function addExpense(v, { tekst, beloeb, dato, kategori, moms = true } = {}) {
  const amount = +String(beloeb ?? "").replace(/\./g, "").replace(",", ".");
  if (!str(tekst)) throw new Error("Skriv hvad udgiften var");
  if (!Number.isFinite(amount) || amount <= 0) throw new Error("Skriv et beløb");
  const e = { id: newId(), tekst: str(tekst, 160), beloeb: Math.round(amount * 100) / 100, dato: /^\d{4}-\d{2}-\d{2}$/.test(dato || "") ? dato : new Date().toISOString().slice(0, 10),
    kategori: EXPENSE_CATS.includes(kategori) ? kategori : "Andet", moms: !!moms };
  v.expenses.unshift(e);
  return e;
}
/** Udgift inkl. moms → { ex, moms }. */
export const expenseParts = (e) => (e.moms ? { ex: e.beloeb / 1.25, moms: e.beloeb - e.beloeb / 1.25 } : { ex: e.beloeb, moms: 0 });

// ---------------- Overblik ----------------
/** Nøgletal for ét firma. now: Date. Ren funktion. */
export function firmStats(v, now = new Date(), frist = 8) {
  const today = now.toISOString().slice(0, 10), month = today.slice(0, 7);
  const inv = v.invoices || [], ex = (i) => totals(i).ex;
  const paid = inv.filter((i) => i.status === "betalt"), sent = inv.filter((i) => i.status === "sendt");
  const overdue = sent.filter((i) => addDaysIso(String(i.dato || today).slice(0, 10), frist) < today);
  const exps = v.expenses || [];
  // Omsætning (ekskl. moms) pr. måned for de seneste 6 måneder – fakturadato, sendt eller betalt
  const months = [];
  for (let k = 5; k >= 0; k--) { const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - k, 1)); months.push(d.toISOString().slice(0, 7)); }
  const MN = ["jan", "feb", "mar", "apr", "maj", "jun", "jul", "aug", "sep", "okt", "nov", "dec"];
  const revenue = months.map((m) => ({ label: MN[+m.slice(5) - 1], value: Math.round(inv.filter((i) => i.status !== "kladde" && ym(i.dato) === m).reduce((s, i) => s + ex(i), 0)) }));
  const costs = months.map((m) => Math.round(exps.filter((e) => ym(e.dato) === m).reduce((s, e) => s + expenseParts(e).ex, 0)));
  const byCust = new Map();
  for (const i of inv.filter((x) => x.status !== "kladde")) byCust.set(i.kunde, (byCust.get(i.kunde) || 0) + ex(i));
  const name = (id) => (v.customers || []).find((c) => c.id === id)?.navn || "Ukendt";
  const top = [...byCust].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([id, s]) => ({ navn: name(id), beloeb: Math.round(s) }));
  const monthRev = revenue[5].value, monthCost = costs[5];
  const quotes = v.quotes || [];
  return {
    kunder: (v.customers || []).length, medarbejdere: (v.employees || []).length,
    aabneOpgaver: (v.jobs || []).filter((j) => j.status !== "faktureret").length,
    udfoertIkkeFaktureret: (v.jobs || []).filter((j) => j.status === "udført").length,
    betalt: Math.round(paid.reduce((s, i) => s + totals(i).total, 0)),
    udestaaende: Math.round(sent.reduce((s, i) => s + totals(i).total, 0)),
    overForfald: overdue.length, overForfaldBeloeb: Math.round(overdue.reduce((s, i) => s + totals(i).total, 0)),
    kladder: inv.filter((i) => i.status === "kladde").length,
    maanedOmsaetning: monthRev, maanedUdgifter: monthCost, maanedResultat: monthRev - monthCost,
    aabneTilbud: quotes.filter((q) => q.status === "sendt").length,
    tilbudVaerdi: Math.round(quotes.filter((q) => q.status === "sendt").reduce((s, q) => s + totals(q).ex, 0)),
    revenue, costs, top, month,
  };
}

/** Kort sammenligning af alle firmaer (til "Alle firmaer"). Ren funktion. */
export function allFirmsSummary(b, now = new Date()) {
  return (b.companies || []).map((c) => { const s = firmStats(scope(b, c.id), now, c.frist || 8); return { id: c.id, navn: c.navn, farve: c.farve, ikon: c.ikon, ...s }; });
}
