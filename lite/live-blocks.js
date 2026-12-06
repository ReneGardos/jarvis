// Live-blokke: laver appens egne data om til almindelige blokke, hver gang en side vises.
// Så en side om firmaet altid viser de rigtige tal – ikke en kopi fra dengang den blev lavet. Ren funktion (testes i node).
import * as F from "./firms.js";

const kr = (n) => Math.round(+n || 0).toLocaleString("da-DK") + " kr";

/** b: { source, firm? } · state: appens tilstand · now: Date. Returnerer en blok (uden id) eller null. */
export function liveBlock(b, state, now = new Date()) {
  const src = b?.source;
  if (src === "opgaver") {
    const open = (state.tasks || []).filter((t) => !t.done).slice(0, 12);
    if (!open.length) return { type: "callout", tone: "ok", text: "Ingen åbne opgaver. 👌" };
    return { type: "checklist", items: open.map((t) => `[ ] ${String(t.title || t.text || "Opgave").slice(0, 120)}${t.due ? ` (${String(t.due).slice(0, 10)})` : ""}` ) };
  }
  if (!String(src || "").startsWith("firma_")) return null;
  const all = F.ensureFirms(state.business ||= {}, state.settings || {});
  const firm = all.companies.find((c) => c.id === b.firm) || F.activeFirm(all, state.settings || {});
  const v = F.scope(all, firm.id), s = F.firmStats(v, now, firm.frist || 8);
  const cname = (id) => v.customers.find((c) => c.id === id)?.navn || "—";
  switch (src) {
    case "firma_kpi": return { type: "stats", items: [
      `Omsætning i måneden | ${kr(s.maanedOmsaetning)}`, `Udestående | ${kr(s.udestaaende)}`,
      `Over forfald | ${s.overForfald}${s.overForfald ? " · " + kr(s.overForfaldBeloeb) : ""}`, `Åbne opgaver | ${s.aabneOpgaver}`] };
    case "firma_omsaetning": return { type: "chart", kind: "bar", unit: "kr", items: s.revenue };
    case "firma_ubetalte": {
      const rows = v.invoices.filter((i) => i.status === "sendt").slice(0, 15).map((i) => [`#${i.nr}`, cname(i.kunde), String(i.dato || ""), kr(F.totals(i).total)]);
      return rows.length ? { type: "table", columns: ["Nr.", "Kunde", "Dato", "Beløb inkl. moms"], rows } : { type: "callout", tone: "ok", text: "Ingen ubetalte fakturaer." };
    }
    case "firma_kunder": return s.top.length ? { type: "table", columns: ["Kunde", "Omsætning ekskl. moms"], rows: s.top.map((t) => [t.navn, kr(t.beloeb)]) } : { type: "callout", tone: "info", text: "Ingen fakturaer endnu." };
    case "firma_opgaver": {
      const today = now.toISOString().slice(0, 10), end = new Date(now.getTime() + 14 * 864e5).toISOString().slice(0, 10);
      const jobs = v.jobs.filter((j) => (j.status || "planlagt") === "planlagt" && j.dato >= today && j.dato <= end).sort((a, c) => (a.dato + (a.tid || "")).localeCompare(c.dato + (c.tid || ""))).slice(0, 14);
      return jobs.length ? { type: "timeline", items: jobs.map((j) => `${j.dato.slice(8)}/${j.dato.slice(5, 7)}${j.tid ? " " + j.tid : ""} | ${cname(j.kunde)}${j.beskrivelse ? " – " + j.beskrivelse : ""}`) } : { type: "callout", tone: "info", text: "Ingen planlagte besøg de næste 14 dage." };
    }
    case "firma_tilbud": {
      const rows = v.quotes.filter((q) => q.status === "sendt").map((q) => [`#${q.nr}`, cname(q.kunde), q.titel || "", kr(F.totals(q).ex)]);
      return rows.length ? { type: "table", columns: ["Nr.", "Kunde", "Hvad", "Beløb ekskl. moms"], rows } : { type: "callout", tone: "info", text: "Ingen åbne tilbud." };
    }
  }
  return null;
}

/** Skabelon: en side over et firma, bygget af live-blokke. Ren funktion. */
export function firmPageBlocks(firm) {
  const f = firm.id;
  const mods = firm.moduler || [];
  return [
    { type: "heading", text: firm.navn, sub: [firm.branche, "overblik der opdaterer sig selv"].filter(Boolean).join(" · ") },
    { type: "live", source: "firma_kpi", firm: f, title: "Nøgletal" },
    { type: "live", source: "firma_omsaetning", firm: f, title: "Omsætning", w: "half" },
    { type: "live", source: "firma_kunder", firm: f, title: "Største kunder", w: "half" },
    { type: "live", source: "firma_ubetalte", firm: f, title: "Ubetalte fakturaer" },
    ...(mods.includes("quotes") ? [{ type: "live", source: "firma_tilbud", firm: f, title: "Åbne tilbud", w: "half" }] : []),
    { type: "live", source: "firma_opgaver", firm: f, title: "Kommende besøg", w: mods.includes("quotes") ? "half" : "full" },
  ];
}
