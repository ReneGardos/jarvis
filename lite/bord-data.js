// Bordets lister: dine egne opgaver, regninger, fakturaer, kunder og besøg som et panel. Rene funktioner – intet sendes nogen steder hen.
const day = (d) => String(d || "").slice(0, 10), kr = (n) => `${Math.round(n || 0).toLocaleString("da-DK")} kr.`;
const dk = (d) => { const x = new Date(String(d).length === 10 ? d + "T12:00" : d); return Number.isNaN(+x) ? "" : x.toLocaleDateString("da-DK", { weekday: "short", day: "numeric", month: "short" }); };
export const LISTS = { opgaver: "Mine opgaver", regninger: "Regninger", fakturaer: "Åbne fakturaer", kunder: "Kunder", besøg: "Kommende besøg" };
/** Hvilken liste menes der? */
export const listOf = (w) => { const t = String(w || "").toLowerCase(); return /opgave|to ?do|gøremål/.test(t) ? "opgaver" : /regning/.test(t) ? "regninger" : /faktura/.test(t) ? "fakturaer" : /kunde/.test(t) ? "kunder" : /besøg|arbejdsplan|vagtplan/.test(t) ? "besøg" : ""; };
/** Rækkerne lige nu: [{ t, s, late }] – højst 60. */
export function listRows(src, s, now = new Date()) {
  const b = s?.business || {}, today = now.toLocaleDateString("sv-SE"), name = (id) => (b.customers || []).find((c) => c.id === id)?.navn || "";
  const by = (k) => (x, y) => (day(x[k]) || "9999").localeCompare(day(y[k]) || "9999");
  if (src === "opgaver") return (s.tasks || []).filter((t) => !t.done).sort(by("due")).slice(0, 60).map((t) => ({ t: t.title, s: t.due ? dk(t.due) : "", late: !!t.due && new Date(t.due) < now }));
  if (src === "regninger") return (s.bills || []).filter((x) => x.status !== "betalt").sort(by("forfald")).slice(0, 60).map((x) => ({ t: x.kreditor, s: [kr(x.beloeb), x.forfald ? dk(x.forfald) : ""].filter(Boolean).join(" · "), late: !!x.forfald && x.forfald < today }));
  if (src === "fakturaer") return (b.invoices || []).filter((i) => i.status !== "betalt").slice(0, 60).map((i) => ({ t: name(i.kunde) || `Faktura ${i.nr || ""}`.trim(), s: kr((i.linjer || []).reduce((a, l) => a + (+l.antal || 0) * (+l.pris || 0), 0) * 1.25), late: false }));
  if (src === "kunder") return (b.customers || []).slice(0, 60).map((c) => ({ t: c.navn, s: [c.adresse, c.telefon].filter(Boolean).join(" · "), late: false }));
  if (src === "besøg") return (b.jobs || []).filter((j) => day(j.dato) >= today && j.status !== "aflyst").sort(by("dato")).slice(0, 60).map((j) => ({ t: name(j.kunde) || j.titel || "Besøg", s: [dk(j.dato), j.tid].filter(Boolean).join(" kl. "), late: false }));
  return [];
}
