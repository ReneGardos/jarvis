// "Find ting frem" med stemmen – uden AI, så det sker med det samme: åbn en side, find en kunde, en medarbejder eller en opgave.
// Ren funktion: voiceFind(tekst, state) → { view, say, kind } eller null (= lad AI'en svare).
import { nearest, wish } from "./say.js";
const PAGES = [
  ["home", "forsiden|forside|hjem|overblikket|overblik|dashboard"], ["chat", "chatten|chat|samtalen|samtaler"],
  ["tasks", "opgaverne|opgaver|opgavelisten|to do|todo"], ["firma", "firmaet|firma|fakturaerne|fakturaer|faktura|kunderne|kunder|kundelisten|medarbejderne|medarbejdere|tilbud|udgifter|administration"],
  ["telefon", "call center|callcenter|call centeret|callcenteret|telefonen|telefon|telefonsiden|ringelisten"],
  ["bills", "regningerne|regninger|regning"], ["job", "jobsøgningen|jobsøgning|mine ansøgninger"], ["company", "agent hq|agent-hq|agenterne|agenter|agentfirmaet"],
  ["lab", "engineering lab|jarvis labs|labs|ingeniørafdelingen|ingeniørafdeling|ingeniørlaboratoriet|ingeniørlab"], ["tegning", "tegningerne|tegninger|tegning|plantegning|cad"], ["ejendomme", "mine ejendomme|ejendommene|ejendomme|portefølje"], ["bolig", "boligmarkedet|bolig|boliger|boligsager"],
  ["mail", "mailen|mails|mail|indbakken|indbakke"], ["know", "vidensbasen|vidensbase|viden|dokumenterne|dokumenter"],
  ["routines", "rutinerne|rutiner"], ["meeting", "mødet|møder|møde|referat"], ["pages", "mine sider|siderne"], ["apps", "mine apps|apps"],
  ["code", "kodeværkstedet|kodeværksted|koden|kode"], ["account", "kontoen|konto|indstillingerne|indstillinger"], ["shortcuts", "genvejene|genveje"],
  ["bord", "bordet|arbejdsbordet|jarvis-bordet|jarvisbordet|iron man"],
  ["laerred", "lærredet|lærred|lærede|læred|læret|lærrede|lærdet|lærrets|lerredet|lerred|laredet|laret|ladet|lader|lærret|paint|tegneprogrammet|tegneprogram|tegnebrættet"],
  ["skriv", "skriveren|skrivesiden|tekstbehandlingen|tekstbehandling|word"],
  ["grafik", "designstudiet|design-studiet|designstudie|canva|designeren"],
  ["voice", "samtalesiden|talesiden|stemmen|stemme"],
];
const VERB = /^(?:jarvis[, ]+)?(?:kan du |vil du |prøv at |gider du )?(?:åbn(?:e)?|vis(?: mig)?|gå (?:ind )?(?:til|på)|skift til|find(?: mig)?(?: frem)?|hent|slå op|se|tag mig til|naviger til|lad mig se)\s+(?:lige\s+)?(?:frem\s+)?(?:til\s+)?(?:mine|min|mit|den|det|de|siden|listen over|oversigten over|kunden|medarbejderen|opgaven)?\s*(.+?)\s*(?:frem|op|for mig|tak)?$/i;
const norm = (s) => String(s || "").toLowerCase().replace(/[.!?,;:"'“”]+/g, " ").replace(/\s+/g, " ").trim();
const kr = (n) => `${Math.round(n).toLocaleString("da-DK")} kroner`;

export function voiceFind(text, s, now = new Date()) {
  const said = norm(wish(text)), m = VERB.exec(said); if (!m) return null;
  const q = m[1].trim(); if (!q || q.length > 60) return null;
  const b = s.business || {};
  // Kunde eller medarbejder ved navn (hele navnet eller første ord, mindst 3 bogstaver)
  const hit = (list) => (list || []).find((x) => { const n = norm(x.navn); return n && (n === q || n.startsWith(q + " ") || (q.length >= 3 && n.split(" ").includes(q)) || (q.length >= 4 && n.includes(q))); });
  const c = hit(b.customers);
  if (c) {
    const open = (b.invoices || []).filter((i) => i.kunde === c.id && i.status !== "betalt");
    const sum = open.reduce((a, i) => a + (i.linjer || []).reduce((x, l) => x + (+l.antal || 0) * (+l.pris || 0), 0) * 1.25, 0);
    const today = now.toISOString().slice(0, 10);
    const nextJob = (b.jobs || []).filter((j) => j.kunde === c.id && j.dato >= today && j.status !== "aflyst").sort((x, y) => x.dato.localeCompare(y.dato))[0];
    return { view: "firma", kind: "kunde", say: [`Her er ${c.navn}.`, c.adresse ? `Adresse: ${c.adresse}.` : "", c.telefon ? `Telefon: ${c.telefon}.` : "",
      open.length ? `${open.length} åbne fakturaer på i alt ${kr(sum)}.` : "Ingen åbne fakturaer.", nextJob ? `Næste besøg er ${nextJob.dato}${nextJob.tid ? " kl. " + nextJob.tid : ""}.` : ""].filter(Boolean).join(" ") };
  }
  const e = hit(b.employees);
  if (e) {
    const today = now.toISOString().slice(0, 10);
    const jobs = (b.jobs || []).filter((j) => j.medarbejder === e.id && j.dato === today && j.status !== "aflyst");
    return { view: "firma", kind: "medarbejder", say: `Her er ${e.navn}. ${jobs.length ? `${jobs.length} besøg i dag.` : "Ingen besøg i dag."}${e.telefon ? ` Telefon: ${e.telefon}.` : ""}` };
  }
  for (const [view, names] of PAGES) if (new RegExp(`^(?:${names})$`).test(q)) return { view, kind: "side", say: "Åbner " + q + "." };
  // Hørt lidt forkert ("åbn indbaken", "åbn bordet")? Kun ved "åbn/gå til/skift til", og kun når ét navn ligner klart mest
  const t = (s.tasks || []).find((x) => !x.done && q.length >= 4 && norm(x.title).includes(q));
  if (t) return { view: "tasks", kind: "opgave", say: `Jeg fandt opgaven "${t.title}"${t.due ? `, frist ${new Date(t.due).toLocaleDateString("da-DK", { weekday: "long", day: "numeric", month: "long" })}` : ""}.` };
  if (/^(?:åbn|gå|skift|naviger)/.test(said)) { const view = nearest(q, PAGES.flatMap(([v, names]) => names.split("|").map((n) => [v, n]))); if (view) return { view, kind: "side", say: `Åbner ${PAGES.find((p) => p[0] === view)[1].split("|")[0]}.` }; }
  return null;
}
