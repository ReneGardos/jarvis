// Firma-handlinger som rene funktioner, så chatten kan oprette kunder, opgaver og fakturaer for dig.
// Samme datamodel som Firma-siden (state.business). Ingen DOM – testes i node.
import { emailProblem, isValidEmail, normalizeEmail } from "./email-kit.js";

const norm = (s) => String(s || "").toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9æøå ]+/g, " ").replace(/\s+/g, " ").trim();
const newId = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);

export function ensure(b) {
  b ||= {};
  for (const k of ["customers", "employees", "jobs", "invoices"]) if (!Array.isArray(b[k])) b[k] = [];
  return b;
}

/** Finder en kunde/medarbejder ud fra navn: præcis, så "starter med", så "indeholder". */
export function findByName(list, name) {
  const n = norm(name);
  if (!n) return null;
  return list.find((x) => norm(x.navn) === n) || list.find((x) => norm(x.navn).startsWith(n)) ||
    list.find((x) => norm(x.navn).includes(n) || n.includes(norm(x.navn))) || null;
}

/** Opretter kunden, eller opdaterer den eksisterende med nye oplysninger. Returnerer { customer, created }. */
export function upsertCustomer(b, f) {
  ensure(b);
  if (!String(f.navn || "").trim()) throw new Error("Kunden mangler et navn");
  const hit = findByName(b.customers, f.navn);
  const clean = Object.fromEntries(["navn", "kontakt", "tlf", "email", "adresse"].map((k) => [k, String(f[k] ?? "").trim().slice(0, 200)]).filter(([, v]) => v));
  if (clean.email) {
    clean.email = normalizeEmail(clean.email);
    if (!isValidEmail(clean.email)) throw new Error(`${clean.email} er ikke en gyldig mailadresse: ${emailProblem(clean.email)}`);
  }
  if (hit && norm(hit.navn) === norm(f.navn)) { const { navn, ...rest } = clean; Object.assign(hit, rest); return { customer: hit, created: false }; }
  const c = { id: newId(), ...clean, oprettet: new Date().toISOString().slice(0, 10) };
  b.customers.unshift(c);
  return { customer: c, created: true };
}

export function upsertEmployee(b, f) {
  ensure(b);
  if (!String(f.navn || "").trim()) throw new Error("Medarbejderen mangler et navn");
  const hit = findByName(b.employees, f.navn);
  const clean = { navn: String(f.navn).trim(), ...(f.rolle ? { rolle: String(f.rolle) } : {}), ...(f.tlf ? { tlf: String(f.tlf) } : {}),
    ...(f.timeloen ? { timeloen: +f.timeloen || 0 } : {}) };
  if (hit && norm(hit.navn) === norm(f.navn)) { const { navn, ...rest } = clean; Object.assign(hit, rest); return { employee: hit, created: false }; }
  const e = { id: newId(), ...clean };
  b.employees.unshift(e);
  return { employee: e, created: true };
}

export function addJob(b, { kunde, medarbejder, dato, timer, beskrivelse }) {
  ensure(b);
  const c = kunde ? findByName(b.customers, kunde) || upsertCustomer(b, { navn: kunde }).customer : null;
  const e = medarbejder ? findByName(b.employees, medarbejder) : null;
  const j = { id: newId(), dato: /^\d{4}-\d{2}-\d{2}/.test(dato || "") ? String(dato).slice(0, 10) : new Date().toISOString().slice(0, 10),
    kunde: c?.id || "", medarbejder: e?.id || "", timer: +timer || 0, beskrivelse: String(beskrivelse || "Opgave").slice(0, 300), status: "planlagt" };
  b.jobs.unshift(j);
  return { job: j, customer: c, employee: e };
}

export const lineTotal = (l) => (+l.antal || 0) * (+l.pris || 0);
export function invoiceTotals(inv) {
  const ex = (inv.linjer || []).reduce((s, l) => s + lineTotal(l), 0);
  return { ex, moms: ex * 0.25, total: ex * 1.25 };
}
export const nextInvoiceNo = (b) => Math.max(1000, ...ensure(b).invoices.map((i) => +i.nr || 0)) + 1;

/** Ny faktura (kladde). Linjer: [{tekst, antal, pris}] – pris ekskl. moms. Ukendt kunde oprettes. */
export function addInvoice(b, { kunde, linjer, dato }) {
  ensure(b);
  if (!kunde) throw new Error("Fakturaen mangler en kunde");
  const lines = (linjer || []).map((l) => ({ tekst: String(l.tekst || "").slice(0, 200), antal: +l.antal || 1, pris: +l.pris || 0 })).filter((l) => l.tekst.trim());
  if (!lines.length) throw new Error("Fakturaen mangler linjer");
  if (lines.some((l) => !(l.pris > 0))) throw new Error("En linje mangler pris");
  let c = findByName(b.customers, kunde), createdCustomer = false;
  if (!c) { c = upsertCustomer(b, { navn: kunde }).customer; createdCustomer = true; }
  const inv = { id: newId(), nr: nextInvoiceNo(b), kunde: c.id, dato: /^\d{4}-\d{2}-\d{2}/.test(dato || "") ? String(dato).slice(0, 10) : new Date().toISOString().slice(0, 10),
    linjer: lines, status: "kladde" };
  b.invoices.unshift(inv);
  return { invoice: inv, customer: c, createdCustomer, totals: invoiceTotals(inv) };
}

/** Lav fakturalinjer ud fra udførte opgaver for en kunde, og markér dem som faktureret. */
export function invoiceFromJobs(b, kunde, timepris) {
  ensure(b);
  const c = findByName(b.customers, kunde);
  if (!c) throw new Error(`Kender ikke kunden "${kunde}"`);
  if (!(+timepris > 0)) throw new Error("Mangler timepris");
  const jobs = b.jobs.filter((j) => j.kunde === c.id && j.status === "udført" && j.timer > 0);
  if (!jobs.length) throw new Error(`Ingen udførte opgaver med timer for ${c.navn}`);
  const r = addInvoice(b, { kunde: c.navn, linjer: jobs.map((j) => ({ tekst: `${j.beskrivelse} (${j.dato})`, antal: j.timer, pris: +timepris })) });
  jobs.forEach((j) => { j.status = "faktureret"; });
  return { ...r, jobs: jobs.length };
}

export const INVOICE_STATUS = ["kladde", "sendt", "betalt"];
export function setInvoiceStatus(b, nr, status) {
  ensure(b);
  if (!INVOICE_STATUS.includes(status)) throw new Error("Status: kladde, sendt eller betalt");
  const inv = b.invoices.find((i) => String(i.nr) === String(nr));
  if (!inv) throw new Error(`Faktura ${nr} findes ikke`);
  inv.status = status;
  return inv;
}

export function setJobStatus(b, beskrivelse, status) {
  ensure(b);
  if (!["planlagt", "udført", "faktureret"].includes(status)) throw new Error("Status: planlagt, udført eller faktureret");
  const n = norm(beskrivelse);
  const j = b.jobs.find((x) => norm(x.beskrivelse) === n) || b.jobs.find((x) => norm(x.beskrivelse).includes(n));
  if (!j) throw new Error(`Fandt ingen opgave "${beskrivelse}"`);
  j.status = status;
  return j;
}

const kr = (n) => Math.round(n).toLocaleString("da-DK") + " kr.";

/** Kort overblik til chatten. Ren funktion. */
export function overview(b, kunde = "") {
  ensure(b);
  const c = kunde ? findByName(b.customers, kunde) : null;
  if (kunde && !c) return `Kender ingen kunde "${kunde}".`;
  const inv = b.invoices.filter((i) => !c || i.kunde === c.id);
  const jobs = b.jobs.filter((j) => !c || j.kunde === c.id);
  const name = (id) => b.customers.find((x) => x.id === id)?.navn || "—";
  const unpaid = inv.filter((i) => i.status === "sendt");
  const lines = [
    c ? `**${c.navn}**${c.tlf ? " · " + c.tlf : ""}${c.email ? " · " + c.email : ""}${c.adresse ? " · " + c.adresse : ""}` : `${b.customers.length} kunder · ${b.employees.length} medarbejdere`,
    `Opgaver: ${jobs.filter((j) => j.status === "planlagt").length} planlagt, ${jobs.filter((j) => j.status === "udført").length} udført (ikke faktureret)`,
    `Fakturaer: ${inv.filter((i) => i.status === "kladde").length} kladder, ${unpaid.length} sendt og ubetalt (${kr(unpaid.reduce((s, i) => s + invoiceTotals(i).total, 0))} inkl. moms), ${inv.filter((i) => i.status === "betalt").length} betalt`,
  ];
  if (unpaid.length) lines.push("Ubetalte: " + unpaid.slice(0, 6).map((i) => `#${i.nr} ${name(i.kunde)} ${kr(invoiceTotals(i).total)}`).join(" · "));
  return lines.join("\n");
}
