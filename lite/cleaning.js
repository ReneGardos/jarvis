// Rengøringsdrift: faste aftaler med automatisk planlægning og fakturering, tidsregistrering og løn,
// kvalitetskontrol med fotos og rentabilitet pr. kunde. Rene funktioner på state.business (testes i node).
import { addInvoice, ensure as ensureBiz, findByName, upsertCustomer } from "./biz-ops.js";

export const FREQ = { daglig: "Hverdage", ugentlig: "Hver uge", "14dage": "Hver 14. dag", maanedlig: "Hver måned" };
export const LOENFAKTOR = 1.25; // timeløn → reel lønomkostning (feriepenge 12,5 %, ATP, pension, forsikring – vejledende)
const DAY = 86400000;
const newId = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
const iso = (d) => new Date(d).toISOString().slice(0, 10);
const parse = (s) => new Date(String(s).slice(0, 10) + "T12:00:00Z");

export function ensure(b) {
  ensureBiz(b);
  for (const k of ["contracts", "time", "inspections"]) if (!Array.isArray(b[k])) b[k] = [];
  return b;
}

// ---------------- Faste aftaler ----------------
/** Opret/ret en fast aftale. f: { kunde, ydelse, frekvens, ugedag (1=man..7=søn), tid, timer, medarbejder, maanedspris | timepris, start, tjekliste[] } */
export function upsertContract(b, f) {
  ensure(b);
  if (!f.kunde) throw new Error("Aftalen mangler en kunde");
  if (!FREQ[f.frekvens || "ugentlig"]) throw new Error("Frekvens: daglig, ugentlig, 14dage eller maanedlig");
  const c = findByName(b.customers, f.kunde) || upsertCustomer(b, { navn: f.kunde }).customer;
  const e = f.medarbejder ? findByName(b.employees, f.medarbejder) : null;
  const hit = f.id ? b.contracts.find((x) => x.id === f.id) : b.contracts.find((x) => x.kunde === c.id && x.ydelse === (f.ydelse || "Rengøring"));
  const k = Object.assign(hit || { id: newId(), aktiv: true }, {
    kunde: c.id, ydelse: String(f.ydelse || hit?.ydelse || "Rengøring").slice(0, 120), frekvens: f.frekvens || hit?.frekvens || "ugentlig",
    ugedag: Math.min(7, Math.max(1, +f.ugedag || hit?.ugedag || 1)), tid: /^\d{1,2}:\d{2}$/.test(f.tid || "") ? f.tid : hit?.tid || "07:00",
    timer: +f.timer || hit?.timer || 2, medarbejder: e?.id || hit?.medarbejder || "",
    maanedspris: f.maanedspris != null ? +f.maanedspris || 0 : hit?.maanedspris || 0, timepris: f.timepris != null ? +f.timepris || 0 : hit?.timepris || 0,
    start: /^\d{4}-\d{2}-\d{2}$/.test(f.start || "") ? f.start : hit?.start || iso(Date.now()),
    tjekliste: Array.isArray(f.tjekliste) && f.tjekliste.length ? f.tjekliste.map(String) : hit?.tjekliste || DEFAULT_CHECKLIST,
  });
  if (!k.maanedspris && !k.timepris) throw new Error("Angiv fast månedspris eller timepris (ekskl. moms)");
  if (!hit) b.contracts.unshift(k);
  return { contract: k, customer: c, created: !hit };
}

export const DEFAULT_CHECKLIST = ["Skraldespande tømt", "Borde og kontaktflader aftørret", "Gulve støvsuget og vasket", "Toiletter og håndvaske rengjort",
  "Køkken/tekøkken rengjort", "Forbrugsvarer fyldt op", "Spejle og glasflader pudset", "Lys slukket og døre låst"];

/** Datoer for aftalens besøg i [from, to]. */
export function visitDates(k, from, to) {
  const out = [], s = parse(k.start), a = parse(from), z = parse(to);
  for (let d = new Date(Math.max(a, s)); d <= z; d = new Date(+d + DAY)) {
    const wd = ((d.getUTCDay() + 6) % 7) + 1; // 1=man
    if (k.frekvens === "daglig") { if (wd <= 5) out.push(iso(d)); continue; }
    if (wd !== k.ugedag) continue;
    if (k.frekvens === "ugentlig") out.push(iso(d));
    else if (k.frekvens === "14dage") { if (Math.round((d - s) / DAY / 7) % 2 === 0) out.push(iso(d)); }
    else if (k.frekvens === "maanedlig") { if (d.getUTCDate() <= 7) out.push(iso(d)); }
  }
  return out;
}

/** Læg besøg ind som opgaver (idempotent: samme aftale + dato oprettes kun én gang). */
export function planVisits(b, from, to) {
  ensure(b);
  const have = new Set(b.jobs.filter((j) => j.kontrakt).map((j) => j.kontrakt + "|" + j.dato));
  let n = 0;
  for (const k of b.contracts.filter((x) => x.aktiv !== false)) for (const dato of visitDates(k, from, to)) {
    if (have.has(k.id + "|" + dato)) continue;
    b.jobs.push({ id: newId(), kontrakt: k.id, dato, tid: k.tid, kunde: k.kunde, medarbejder: k.medarbejder, timer: k.timer, beskrivelse: k.ydelse, status: "planlagt" });
    n++;
  }
  b.jobs.sort((x, y) => String(y.dato).localeCompare(String(x.dato)));
  return n;
}

/** Månedsfaktura pr. aftale: fast pris, eller timer fra udførte besøg × timepris. month = "YYYY-MM". */
export function invoiceContracts(b, month) {
  ensure(b);
  const made = [];
  const monthName = new Date(month + "-15T12:00:00Z").toLocaleDateString("da-DK", { month: "long", year: "numeric" });
  for (const k of b.contracts.filter((x) => x.aktiv !== false)) {
    if ((k.faktureret || []).includes(month)) continue;
    const c = b.customers.find((x) => x.id === k.kunde);
    const jobs = b.jobs.filter((j) => j.kontrakt === k.id && String(j.dato).startsWith(month) && j.status === "udført");
    let linjer;
    if (k.maanedspris) linjer = [{ tekst: `${k.ydelse} – ${monthName} (fast aftale, ${jobs.length} besøg)`, antal: 1, pris: k.maanedspris }];
    else {
      const timer = jobs.reduce((s, j) => s + (actualHours(b, j.id) ?? (+j.timer || 0)), 0);
      if (!timer) continue;
      linjer = [{ tekst: `${k.ydelse} – ${monthName} (${jobs.length} besøg)`, antal: Math.round(timer * 100) / 100, pris: k.timepris }];
    }
    const r = addInvoice(b, { kunde: c?.navn || "Kunde", linjer });
    jobs.forEach((j) => { j.status = "faktureret"; });
    (k.faktureret ||= []).push(month);
    made.push(r.invoice);
  }
  return made;
}

// ---------------- Tidsregistrering og løn ----------------
export function clockIn(b, medarbejder, { job, now = Date.now() } = {}) {
  ensure(b);
  const e = findByName(b.employees, medarbejder);
  if (!e) throw new Error(`Kender ikke medarbejderen "${medarbejder}"`);
  if (b.time.some((t) => t.medarbejder === e.id && !t.slut)) throw new Error(`${e.navn} er allerede stemplet ind`);
  const jobId = job || b.jobs.find((j) => j.medarbejder === e.id && j.dato === iso(now) && j.status === "planlagt")?.id || "";
  const t = { id: newId(), medarbejder: e.id, job: jobId, start: now, slut: null };
  b.time.unshift(t);
  return { entry: t, employee: e };
}

export function clockOut(b, medarbejder, { now = Date.now(), pauseMin = 0 } = {}) {
  ensure(b);
  const e = findByName(b.employees, medarbejder);
  if (!e) throw new Error(`Kender ikke medarbejderen "${medarbejder}"`);
  const t = b.time.find((x) => x.medarbejder === e.id && !x.slut);
  if (!t) throw new Error(`${e.navn} er ikke stemplet ind`);
  t.slut = now; t.pause = +pauseMin || 0;
  const j = t.job && b.jobs.find((x) => x.id === t.job);
  if (j && j.status === "planlagt") j.status = "udført";
  return { entry: t, employee: e, timer: hours(t) };
}

export const hours = (t) => (t.slut ? Math.max(0, (t.slut - t.start) / 3600000 - (t.pause || 0) / 60) : 0);
export const actualHours = (b, jobId) => { const ts = (b.time || []).filter((t) => t.job === jobId && t.slut); return ts.length ? ts.reduce((s, t) => s + hours(t), 0) : null; };

/** Løn for en periode: timer, normal/overtid (over 37 t pr. uge), bruttoløn og reel omkostning. */
export function payroll(b, from, to) {
  ensure(b);
  const a = +parse(from) - DAY / 2, z = +parse(to) + DAY / 2;
  return b.employees.map((e) => {
    const ts = b.time.filter((t) => t.medarbejder === e.id && t.slut && t.start >= a && t.start <= z);
    const perWeek = {};
    for (const t of ts) { const d = new Date(t.start); const wk = iso(+d - ((d.getUTCDay() + 6) % 7) * DAY); perWeek[wk] = (perWeek[wk] || 0) + hours(t); }
    const total = Object.values(perWeek).reduce((s, h) => s + h, 0);
    const over = Object.values(perWeek).reduce((s, h) => s + Math.max(0, h - 37), 0);
    const loen = +e.timeloen || 0;
    const brutto = (total - over) * loen + over * loen * 1.5;
    return { id: e.id, navn: e.navn, timer: round2(total), overtid: round2(over), timeloen: loen, brutto: Math.round(brutto), omkostning: Math.round(brutto * LOENFAKTOR), registreringer: ts.length };
  }).filter((r) => r.registreringer);
}
const round2 = (n) => Math.round(n * 100) / 100;

// ---------------- Kvalitetskontrol ----------------
/** Ny kontrol. punkter: [{ tekst, ok, note, foto }] (foto = lille data-URL). */
export function addInspection(b, { kunde, job, punkter, af, dato }) {
  ensure(b);
  const c = findByName(b.customers, kunde) || b.customers.find((x) => x.id === kunde);
  if (!c) throw new Error("Vælg kunden for kontrollen");
  const p = (punkter || []).map((x) => ({ tekst: String(x.tekst || "").slice(0, 160), ok: x.ok !== false, note: String(x.note || "").slice(0, 300), foto: typeof x.foto === "string" && x.foto.startsWith("data:image/") && x.foto.length < 400000 ? x.foto : "" }));
  if (!p.length) throw new Error("Kontrollen har ingen punkter");
  const i = { id: newId(), kunde: c.id, job: job || "", dato: dato || iso(Date.now()), af: af || "", punkter: p, score: Math.round((p.filter((x) => x.ok).length / p.length) * 100) };
  b.inspections.unshift(i);
  return i;
}

export function qualityByCustomer(b) {
  ensure(b);
  return b.customers.map((c) => {
    const ins = b.inspections.filter((i) => i.kunde === c.id);
    return { kunde: c.navn, antal: ins.length, snit: ins.length ? Math.round(ins.reduce((s, i) => s + i.score, 0) / ins.length) : null, seneste: ins[0]?.dato || null,
      afvigelser: ins.flatMap((i) => i.punkter.filter((p) => !p.ok).map((p) => p.tekst)).slice(0, 5) };
  }).filter((x) => x.antal);
}

const escH = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
/** Kunderapport (HTML til print/PDF) i Success Cleanings farver. */
export function inspectionReportHTML(b, i, company = {}) {
  const c = b.customers.find((x) => x.id === i.kunde) || {};
  return `<!doctype html><meta charset="utf-8"><title>Kvalitetsrapport ${escH(c.navn)} ${escH(i.dato)}</title>
  <style>body{font:14px system-ui,sans-serif;color:#1a1a1a;margin:24px}h1{font-size:20px;margin:0;color:#0A0A0A}.bar{height:4px;background:#D4AF37;margin:10px 0 16px}
  .p{display:flex;gap:12px;padding:8px 0;border-bottom:1px solid #eee}.ok{color:#2e7d32}.bad{color:#c62828}img{max-width:180px;border-radius:6px}.score{font-size:28px;font-weight:700;color:#B8962E}</style>
  <h1>${escH(company.navn || "Success Cleaning ApS")} – kvalitetsrapport</h1><div class="bar"></div>
  <div>${escH(c.navn)}${c.adresse ? " · " + escH(c.adresse) : ""} · ${escH(i.dato)}${i.af ? " · kontrolleret af " + escH(i.af) : ""}</div>
  <p class="score">${i.score} %</p>
  ${i.punkter.map((p) => `<div class="p"><b class="${p.ok ? "ok" : "bad"}">${p.ok ? "✓" : "✕"}</b><div style="flex:1">${escH(p.tekst)}${p.note ? `<div style="color:#666">${escH(p.note)}</div>` : ""}</div>${p.foto ? `<img src="${p.foto}" alt="">` : ""}</div>`).join("")}`;
}

// ---------------- Rentabilitet ----------------
/** Pr. kunde i [from, to]: omsætning (fakturaer ekskl. moms), lønomkostning (registreret tid, ellers planlagte timer), DB og effektiv timepris. */
export function profitability(b, from, to) {
  ensure(b);
  const inRange = (d) => d >= from && d <= to;
  const rate = (empId) => (+b.employees.find((e) => e.id === empId)?.timeloen || 0) * LOENFAKTOR;
  return b.customers.map((c) => {
    const oms = b.invoices.filter((i) => i.kunde === c.id && inRange(i.dato)).reduce((s, i) => s + (i.linjer || []).reduce((t, l) => t + (+l.antal || 0) * (+l.pris || 0), 0), 0);
    const jobs = b.jobs.filter((j) => j.kunde === c.id && inRange(j.dato) && j.status !== "planlagt");
    let timer = 0, loen = 0;
    for (const j of jobs) {
      const ts = b.time.filter((t) => t.job === j.id && t.slut);
      if (ts.length) for (const t of ts) { timer += hours(t); loen += hours(t) * rate(t.medarbejder); }
      else { timer += +j.timer || 0; loen += (+j.timer || 0) * rate(j.medarbejder); }
    }
    const db = oms - loen;
    return { kunde: c.navn, omsaetning: Math.round(oms), timer: round2(timer), loen: Math.round(loen), db: Math.round(db), dbPct: oms ? Math.round((db / oms) * 100) : null,
      timepris: timer ? Math.round(oms / timer) : null, status: !oms && !timer ? "ingen" : db < 0 ? "taber" : oms && db / oms < 0.3 ? "lav" : "god" };
  }).filter((x) => x.status !== "ingen").sort((a, z) => a.db - z.db);
}
