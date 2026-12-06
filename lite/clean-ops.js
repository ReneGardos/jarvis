// Rengøringsfirma: faste aftaler → besøg i kalenderen, ugeplan pr. medarbejder, dagens rute, tidsregistrering,
// løn og dækningsbidrag pr. kunde, og månedsfakturering. Samme datamodel som Firma-siden (state.business).
// Rene funktioner uden DOM – testes i node.
import { addInvoice, ensure as ensureBiz, findByName, upsertCustomer } from "./biz-ops.js";

const newId = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
export const FREKVENS = { ugentlig: { navn: "Hver uge", pr_md: 52 / 12 }, "14dage": { navn: "Hver 14. dag", pr_md: 26 / 12 }, maanedlig: { navn: "Hver måned", pr_md: 1 } };
export const DAGE = ["", "Mandag", "Tirsdag", "Onsdag", "Torsdag", "Fredag", "Lørdag", "Søndag"];
export const LOEN_TILLAEG_PCT = 12.5;            // feriepenge for timelønnede; justeres i indstillinger

export function ensure(b) { ensureBiz(b); if (!Array.isArray(b.agreements)) b.agreements = []; return b; }

// ---------------- Datoer (lokal tid, ISO "YYYY-MM-DD") ----------------
export const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export const parse = (s) => { const [y, m, d] = String(s).slice(0, 10).split("-").map(Number); return new Date(y, m - 1, d, 12); };
export const addDays = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return iso(d); };
export const weekday = (s) => ((parse(s).getDay() + 6) % 7) + 1;           // 1 = mandag … 7 = søndag
export const monday = (s) => addDays(s, 1 - weekday(s));
const toMin = (t) => { const m = String(t || "").match(/^(\d{1,2})[:.](\d{2})/); return m ? +m[1] * 60 + +m[2] : null; };
const fromMin = (n) => `${String(Math.floor(n / 60)).padStart(2, "0")}:${String(n % 60).padStart(2, "0")}`;

function parseFrekvens(f) {
  const s = String(f || "").toLowerCase();
  if (/14|hver anden|2 uger|anden uge/.test(s)) return "14dage";
  if (/m[aå]ned/.test(s)) return "maanedlig";
  return "ugentlig";
}
function parseUgedag(d) {
  if (+d >= 1 && +d <= 7) return +d;
  const s = String(d || "").toLowerCase().slice(0, 3);
  const i = ["man", "tir", "ons", "tor", "fre", "lør", "søn"].indexOf(s.replace("lor", "lør").replace("son", "søn"));
  return i >= 0 ? i + 1 : 1;
}

/** Ny fast aftale. pris_type "time" = pris pr. time, "fast" = fast pris pr. måned. Ukendt kunde oprettes. */
export function addAgreement(b, f) {
  ensure(b);
  if (!f.kunde) throw new Error("Aftalen mangler en kunde");
  const c = findByName(b.customers, f.kunde) || upsertCustomer(b, { navn: f.kunde, adresse: f.adresse }).customer;
  const e = f.medarbejder ? findByName(b.employees, f.medarbejder) : null;
  const timer = +String(f.timer ?? "").replace(",", ".") || 0;
  if (!(timer > 0)) throw new Error("Hvor mange timer tager et besøg?");
  const a = {
    id: newId(), kunde: c.id, frekvens: parseFrekvens(f.frekvens), ugedag: parseUgedag(f.ugedag), tid: toMin(f.tid) != null ? fromMin(toMin(f.tid)) : "08:00",
    timer, medarbejder: e?.id || "", pris_type: f.pris_type === "fast" || /m[aå]ned/.test(String(f.pris_type || "")) ? "fast" : "time",
    pris: +f.pris || 0, start: /^\d{4}-\d{2}-\d{2}/.test(f.start || "") ? String(f.start).slice(0, 10) : iso(new Date()),
    tjekliste: String(f.tjekliste || "kontor"), noter: String(f.noter || "").slice(0, 500), aktiv: true,
  };
  b.agreements.unshift(a);
  return { agreement: a, customer: c, employee: e };
}

/** Datoer hvor aftalen giver et besøg i [from, to] (begge inkl.). Ren funktion. */
export function occurrences(a, from, to) {
  const out = [];
  let d = a.start > from ? a.start : from;
  // første forekomst af ugedagen fra start
  let first = a.start; while (weekday(first) !== a.ugedag) first = addDays(first, 1);
  if (a.frekvens === "maanedlig") {
    // første <ugedag> i hver måned, fra startmåneden
    let m = parse(a.start > from ? a.start : from); m.setDate(1);
    for (let k = 0; k < 24; k++) {
      let x = iso(m); while (weekday(x) !== a.ugedag) x = addDays(x, 1);
      if (x > to) break;
      if (x >= from && x >= a.start) out.push(x);
      m.setMonth(m.getMonth() + 1);
    }
    return out;
  }
  const step = a.frekvens === "14dage" ? 14 : 7;
  d = first;
  if (d < from) { const diff = Math.round((parse(from) - parse(d)) / 864e5); d = addDays(d, Math.ceil(diff / step) * step); }
  for (; d <= to; d = addDays(d, step)) out.push(d);
  return out;
}

/** Værdien af ét besøg (ekskl. moms): timepris × timer, eller månedspris fordelt på besøg pr. måned. */
export function visitValue(a) {
  return a.pris_type === "fast" ? Math.round(a.pris / FREKVENS[a.frekvens].pr_md) : Math.round(a.pris * a.timer);
}

/** Opret besøg (opgaver) fra alle aktive aftaler i perioden. Opretter aldrig dubletter. */
export function generateJobs(b, from, to) {
  ensure(b);
  let n = 0;
  for (const a of b.agreements.filter((x) => x.aktiv)) {
    const c = b.customers.find((x) => x.id === a.kunde);
    for (const dato of occurrences(a, from, to)) {
      if (b.jobs.some((j) => j.aftale === a.id && j.dato === dato)) continue;
      b.jobs.unshift({ id: newId(), aftale: a.id, dato, tid: a.tid, kunde: a.kunde, medarbejder: a.medarbejder, timer: a.timer,
        beskrivelse: `Rengøring ${c?.navn || ""}`.trim(), status: "planlagt", pris: visitValue(a), tjekliste: a.tjekliste });
      n++;
    }
  }
  return n;
}

const overlap = (a, b) => { const s1 = toMin(a.tid), s2 = toMin(b.tid); if (s1 == null || s2 == null) return false; return s1 < s2 + b.timer * 60 && s2 < s1 + a.timer * 60; };

/** Ugeplan: timer pr. medarbejder pr. dag + advarsler (overbooking, overlap, ingen medarbejder). Ren funktion. */
export function weekPlan(b, anyDay, { maxDag = 8, maxUge = 37 } = {}) {
  ensure(b);
  const start = monday(anyDay), days = Array.from({ length: 7 }, (_, i) => addDays(start, i));
  const jobs = b.jobs.filter((j) => j.dato >= days[0] && j.dato <= days[6] && j.status !== "aflyst");
  const people = b.employees.map((e) => {
    const perDag = days.map((d) => jobs.filter((j) => j.medarbejder === e.id && j.dato === d).sort((x, y) => (toMin(x.tid) ?? 0) - (toMin(y.tid) ?? 0)));
    const timer = perDag.map((l) => l.reduce((s, j) => s + (+j.timer || 0), 0));
    return { id: e.id, navn: e.navn, perDag, timer, uge: timer.reduce((s, t) => s + t, 0) };
  });
  const advarsler = [];
  for (const p of people) {
    p.timer.forEach((t, i) => { if (t > maxDag) advarsler.push(`${p.navn} har ${t} timer ${DAGE[i + 1].toLowerCase()}`); });
    if (p.uge > maxUge) advarsler.push(`${p.navn} har ${p.uge} timer i ugen (over ${maxUge})`);
    for (const l of p.perDag) for (let i = 1; i < l.length; i++) if (overlap(l[i - 1], l[i])) advarsler.push(`${p.navn}: to besøg overlapper ${l[i].dato} kl. ${l[i].tid}`);
  }
  const uden = jobs.filter((j) => !j.medarbejder);
  if (uden.length) advarsler.push(`${uden.length} besøg mangler en medarbejder`);
  return { start, days, people, uden, advarsler, timer_i_alt: jobs.reduce((s, j) => s + (+j.timer || 0), 0) };
}

/** Fordel besøg uden medarbejder til den, der har færrest timer den dag (uden overlap og under maks.). */
export function autoAssign(b, anyDay, { maxDag = 8 } = {}) {
  ensure(b);
  if (!b.employees.length) throw new Error("Opret medarbejdere først");
  const plan = weekPlan(b, anyDay);
  let n = 0;
  for (const j of plan.uden) {
    const load = b.employees.map((e) => {
      const same = b.jobs.filter((x) => x.medarbejder === e.id && x.dato === j.dato);
      return { e, t: same.reduce((s, x) => s + (+x.timer || 0), 0), clash: same.some((x) => overlap(x, j)) };
    }).filter((x) => !x.clash && x.t + j.timer <= maxDag).sort((a, b2) => a.t - b2.t);
    if (load[0]) { j.medarbejder = load[0].e.id; n++; }
  }
  return n;
}

/** Dagens rute: besøg i tidsrækkefølge + Google Maps-link med alle adresser (åbnes på telefonen). */
export function route(b, dato, medarbejder = "") {
  ensure(b);
  const e = medarbejder ? findByName(b.employees, medarbejder) : null;
  const jobs = b.jobs.filter((j) => j.dato === dato && j.status !== "aflyst" && (!e || j.medarbejder === e.id))
    .sort((x, y) => (toMin(x.tid) ?? 9999) - (toMin(y.tid) ?? 9999));
  const stops = jobs.map((j) => { const c = b.customers.find((x) => x.id === j.kunde) || {}; return { job: j.id, tid: j.tid || "", kunde: c.navn || "—", adresse: c.adresse || "", timer: j.timer, medarbejder: b.employees.find((x) => x.id === j.medarbejder)?.navn || "", noter: (b.agreements || []).find((a) => a.id === j.aftale)?.noter || "" }; });
  const adr = stops.map((s) => s.adresse).filter(Boolean);
  const maps = adr.length ? "https://www.google.com/maps/dir/" + adr.map((a) => encodeURIComponent(a)).join("/") : "";
  return { dato, medarbejder: e?.navn || "", stops, maps, timer: stops.reduce((s, x) => s + (+x.timer || 0), 0) };
}

/** Tidsregistrering: start/stop på et besøg. Faktiske timer afrundes til kvarter. */
export function clock(b, jobId, action, now = Date.now()) {
  ensure(b);
  const j = b.jobs.find((x) => x.id === jobId);
  if (!j) throw new Error("Besøget findes ikke");
  if (action === "start") { j.start_ts = now; delete j.stop_ts; j.status = "i gang"; return j; }
  if (j.start_ts == null) throw new Error("Besøget er ikke startet");
  j.stop_ts = now;
  j.faktisk_timer = Math.max(0.25, Math.round(((now - j.start_ts) / 36e5) * 4) / 4);
  j.status = "udført";
  return j;
}

const hoursOf = (j) => +(j.faktisk_timer ?? j.timer) || 0;
const done = (j) => j.status === "udført" || j.status === "faktureret";

/** Løn for perioden pr. medarbejder (timer × timeløn + tillæg, fx feriepenge). Ren funktion. */
export function payroll(b, from, to, tillaeg_pct = LOEN_TILLAEG_PCT) {
  ensure(b);
  const rows = b.employees.map((e) => {
    const jobs = b.jobs.filter((j) => j.medarbejder === e.id && done(j) && j.dato >= from && j.dato <= to);
    const timer = Math.round(jobs.reduce((s, j) => s + hoursOf(j), 0) * 100) / 100;
    const loen = timer * (+e.timeloen || 0), tillaeg = loen * tillaeg_pct / 100;
    const afvig = Math.round(jobs.reduce((s, j) => s + (j.faktisk_timer != null ? j.faktisk_timer - j.timer : 0), 0) * 100) / 100;
    return { navn: e.navn, timer, timeloen: +e.timeloen || 0, loen: Math.round(loen), tillaeg: Math.round(tillaeg), i_alt: Math.round(loen + tillaeg), besoeg: jobs.length, afvigelse_timer: afvig, mangler_timeloen: !(+e.timeloen > 0) };
  }).filter((r) => r.besoeg);
  return { from, to, tillaeg_pct, rows, i_alt: rows.reduce((s, r) => s + r.i_alt, 0), timer: rows.reduce((s, r) => s + r.timer, 0) };
}

/** Dækningsbidrag pr. kunde: omsætning (besøgenes værdi) − lønomkostning. Ren funktion. */
export function customerProfit(b, from, to, tillaeg_pct = LOEN_TILLAEG_PCT) {
  ensure(b);
  const rows = b.customers.map((c) => {
    const jobs = b.jobs.filter((j) => j.kunde === c.id && done(j) && j.dato >= from && j.dato <= to);
    if (!jobs.length) return null;
    const oms = jobs.reduce((s, j) => s + (+j.pris || 0), 0);
    const loen = jobs.reduce((s, j) => s + hoursOf(j) * (+b.employees.find((e) => e.id === j.medarbejder)?.timeloen || 0) * (1 + tillaeg_pct / 100), 0);
    const db = oms - loen;
    return { kunde: c.navn, besoeg: jobs.length, timer: Math.round(jobs.reduce((s, j) => s + hoursOf(j), 0) * 100) / 100, omsaetning: Math.round(oms), loen: Math.round(loen), db: Math.round(db), db_pct: oms ? Math.round(db / oms * 1000) / 10 : null, uden_pris: jobs.some((j) => !(+j.pris > 0)) };
  }).filter(Boolean).sort((a, b2) => (a.db_pct ?? -999) - (b2.db_pct ?? -999));
  const oms = rows.reduce((s, r) => s + r.omsaetning, 0), db = rows.reduce((s, r) => s + r.db, 0);
  return { from, to, rows, omsaetning: oms, db, db_pct: oms ? Math.round(db / oms * 1000) / 10 : null, lav: rows.filter((r) => r.db_pct != null && r.db_pct < 30).map((r) => r.kunde) };
}

/** Fakturér måneden: én faktura pr. kunde med udførte besøg. Faste aftaler faktureres som én månedslinje. */
export function invoiceMonth(b, ym) {
  ensure(b);
  if (!/^\d{4}-\d{2}$/.test(ym || "")) throw new Error("Angiv måned som ÅÅÅÅ-MM");
  const out = [];
  for (const c of b.customers) {
    const jobs = b.jobs.filter((j) => j.kunde === c.id && j.status === "udført" && j.dato.startsWith(ym));
    if (!jobs.length) continue;
    const linjer = [], brugt = new Set();
    for (const a of b.agreements.filter((x) => x.kunde === c.id && x.pris_type === "fast")) {
      const js = jobs.filter((j) => j.aftale === a.id);
      if (js.length) { linjer.push({ tekst: `Fast rengøring ${FREKVENS[a.frekvens].navn.toLowerCase()} – ${ym} (${js.length} besøg)`, antal: 1, pris: a.pris }); js.forEach((j) => brugt.add(j.id)); }
    }
    for (const j of jobs.filter((x) => !brugt.has(x.id))) {
      const a = b.agreements.find((x) => x.id === j.aftale);
      if (a?.pris_type === "time" && a.pris > 0) linjer.push({ tekst: `${j.beskrivelse} ${j.dato}`, antal: hoursOf(j), pris: a.pris });
      else if (+j.pris > 0) linjer.push({ tekst: `${j.beskrivelse} ${j.dato}`, antal: 1, pris: +j.pris });
    }
    if (!linjer.length) continue;
    const r = addInvoice(b, { kunde: c.navn, linjer, dato: `${ym}-${String(new Date(+ym.slice(0, 4), +ym.slice(5), 0).getDate()).padStart(2, "0")}` });
    jobs.forEach((j) => { if (brugt.has(j.id) || linjer.some((l) => l.tekst.endsWith(j.dato))) j.status = "faktureret"; });
    out.push({ kunde: c.navn, nr: r.invoice.nr, total: r.totals.total });
  }
  return out;
}
