// Proaktiv motor (Jarvis 5.0) – mønsteret fra MIRA og Sentient: "watchers" der løbende kigger på dine data
// og enten ordner tingen selv (lav risiko, kan fortrydes) eller foreslår den med én knap.
// scan() er en ren funktion over appens data, så den er hurtig, virker offline og kan testes.
import { iso, addDays, generateJobs, weekPlan } from "./clean-ops.js";

const kr = (n) => Math.round(n).toLocaleString("da-DK") + " kr.";
const total = (inv) => (inv.linjer || []).reduce((s, l) => s + (+l.antal || 0) * (+l.pris || 0), 0) * 1.25;
const daysBetween = (a, b) => Math.round((new Date(b + "T12:00:00") - new Date(a + "T12:00:00")) / 86400000);

/**
 * Finder ting Jarvis bør gøre noget ved. Returnerer [{ id, level: "do"|"ask"|"info", text, actions: [...] }].
 * id er stabilt for samme sag samme dag, så den samme sag ikke meldes flere gange.
 * "do": Jarvis udfører handlingerne selv på autopilot (lokale, kan fortrydes). "ask": kræver et ja.
 */
export function scan(st, now = new Date()) {
  const today = iso(now), out = [];
  const b = st.business || {};
  const customers = b.customers || [], employees = b.employees || [], jobs = b.jobs || [], invoices = b.invoices || [];
  const cname = (id) => customers.find((c) => c.id === id)?.navn || "ukendt kunde";
  const frist = +(st.settings?.company?.frist) || 8;

  // 1) Besøg de næste 3 dage uden medarbejder → fordel dem (kan fortrydes)
  const soon = jobs.filter((j) => j.status === "planlagt" && !j.medarbejder && j.dato >= today && j.dato <= addDays(today, 3));
  if (soon.length && employees.length)
    out.push({ id: `assign:${today}`, level: "do", text: `${soon.length} besøg de næste dage havde ingen medarbejder – jeg fordeler dem.`,
      actions: [{ tool: "week_assign", dato: today }] });

  // 2) Ny måned: udførte besøg fra sidste måned der ikke er faktureret → lav fakturakladder (sendes ikke)
  const prev = iso(new Date(now.getFullYear(), now.getMonth() - 1, 15)).slice(0, 7);
  const unbilled = jobs.filter((j) => j.status === "udført" && String(j.dato).startsWith(prev));
  if (unbilled.length)
    out.push({ id: `invmonth:${prev}`, level: "do", text: `${unbilled.length} udførte besøg i ${prev} er ikke faktureret – jeg laver kladderne.`,
      actions: [{ tool: "invoice_month", maaned: prev }] });

  // 3) Fakturaer der er sendt og over forfald → foreslå en venlig rykker (mail kræver altid et ja)
  for (const inv of invoices.filter((i) => i.status === "sendt" && i.dato)) {
    const over = daysBetween(inv.dato, today) - frist;
    if (over < 3) continue;
    const c = customers.find((x) => x.id === inv.kunde) || {};
    const firma = st.settings?.company?.navn || "Success Cleaning ApS";
    out.push({ id: `remind:${inv.nr}:${Math.floor(over / 7)}`, level: "ask",
      text: `Faktura #${inv.nr} til ${c.navn || "kunden"} (${kr(total(inv))}) er ${over} dage over forfald.`,
      actions: c.email ? [{ tool: "mail_send", to: c.email, subject: `Påmindelse: faktura ${inv.nr}`,
        text: `Hej${c.kontakt ? " " + String(c.kontakt).split(" ")[0] : ""}\n\nVi har endnu ikke modtaget betaling for faktura nr. ${inv.nr} på ${kr(total(inv))} inkl. moms. Vil du se på det, når du har tid?\n\nMed venlig hilsen\n${firma}` }]
        : [] });
  }

  // 4) Kladder der har ligget i 2+ dage → foreslå at sende dem
  for (const inv of invoices.filter((i) => i.status === "kladde" && i.dato && daysBetween(i.dato, today) >= 2).slice(0, 5))
    out.push({ id: `draft:${inv.nr}`, level: "ask", text: `Fakturakladde #${inv.nr} til ${cname(inv.kunde)} (${kr(total(inv))}) er ikke sendt endnu.`,
      actions: [{ tool: "invoice_send", nr: inv.nr }] });

  // 5) Konflikter i denne uges plan (overbooking/overlap)
  if ((b.agreements || []).length || jobs.length) {
    try {
      const p = weekPlan(structuredClone(b), today);
      // besøg uden medarbejder fordeles allerede i punkt 1 – meld kun de øvrige advarsler
      const adv = (p.advarsler || []).filter((x) => !(soon.length && employees.length && /mangler en medarbejder/i.test(x)));
      if (adv.length) out.push({ id: `conflict:${today}:${adv.length}`, level: "info", text: `Ugeplanen har ${adv.length} advarsel(er): ${adv.slice(0, 2).join("; ")}` });
    } catch { /* ugeplan kræver gyldige data */ }
  }

  // 6) Overskredne opgaver/påmindelser
  const overdue = (st.tasks || []).filter((t) => !t.done && t.due && t.due.slice(0, 10) < today);
  if (overdue.length) out.push({ id: `tasks:${today}:${overdue.length}`, level: "info",
    text: `${overdue.length} opgave${overdue.length > 1 ? "r" : ""} er overskredet: ${overdue.slice(0, 3).map((t) => t.title).join(", ")}` });

  // 7) Besøg i morgen → rute klar
  const tomorrow = addDays(today, 1);
  if (jobs.some((j) => j.dato === tomorrow && j.status === "planlagt"))
    out.push({ id: `route:${tomorrow}`, level: "info", text: `Ruten for i morgen er klar.`, actions: [{ tool: "route_day", dato: tomorrow }] });

  return out;
}

/** Vedligehold der altid er sikkert: læg besøg fra faste aftaler ind 4 uger frem. Returnerer antal nye besøg. */
export function maintain(st, now = new Date()) {
  const b = st.business;
  if (!b || !(b.agreements || []).length) return 0;
  const today = iso(now);
  return generateJobs(b, today, addDays(today, 27));
}

/** Kun sager der ikke er meldt før. seen: { id: dato }. Rydder gamle id'er (>14 dage). Ren funktion. */
export function fresh(findings, seen = {}, now = new Date()) {
  const today = iso(now), keep = {};
  for (const [k, d] of Object.entries(seen || {})) if (daysBetween(d, today) <= 14) keep[k] = d;
  const out = findings.filter((f) => !keep[f.id]);
  for (const f of out) keep[f.id] = today;
  return { findings: out, seen: keep };
}

/** Beskeden Jarvis skriver i chatten. Handlinger skrives som JSON-blokke, så de bliver til kort (med Fortryd). */
export function message(findings) {
  if (!findings.length) return "";
  const head = findings.some((f) => f.level === "do") ? "Jeg har holdt øje og ordnet det her:" : "Jeg har holdt øje – det her kræver dig:";
  const lines = findings.map((f) => `- ${f.level === "do" ? "✅" : f.level === "ask" ? "❓" : "ℹ️"} ${f.text}`);
  const blocks = findings.flatMap((f) => f.actions || []).map((a) => "```json\n" + JSON.stringify(a) + "\n```");
  return [head, lines.join("\n"), ...blocks].join("\n\n");
}
