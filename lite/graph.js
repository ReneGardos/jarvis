// Videngraf (Jarvis 5.0) – mønsteret fra MIRA: personer, kunder, aftaler, besøg, fakturaer og minder er knuder,
// og forbindelserne mellem dem gør, at Jarvis "bare ved" tingene. Nævner René "Hansen", får AI'en med det samme
// Hansens kontaktinfo, faste aftale og pris, seneste besøg, ubetalte fakturaer og hvad Jarvis husker om Hansen.
// Så skal René aldrig udfylde felter eller gentage sig selv. Ren funktion over appens data – ingen netværk.

const fold = (s) => String(s || "").toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/ø/g, "o").replace(/æ/g, "ae").replace(/å/g, "a");
const words = (s) => fold(s).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
const STOP = new Set(["aps", "as", "a/s", "ivs", "og", "i", "the", "firma", "kunde", "hus"]);
const kr = (n) => Math.round(+n || 0).toLocaleString("da-DK") + " kr.";
const DAGE = ["", "mandag", "tirsdag", "onsdag", "torsdag", "fredag", "lørdag", "søndag"];
const FREK = { ugentlig: "hver uge", "14dage": "hver 14. dag", maanedlig: "hver måned" };
const invTotal = (i) => (i.linjer || []).reduce((s, l) => s + (+l.antal || 0) * (+l.pris || 0), 0) * 1.25;

/** Navne-nøgler for en knude: hele navnet + markante ord (fx "Hansen" i "Hansen & Søn ApS"). */
function keys(name) {
  const w = words(name).filter((x) => x.length >= 3 && !STOP.has(x));
  return [...new Set([fold(name).trim(), ...w])].filter(Boolean);
}

/** Bygger grafen: { nodes: [{ id, type, name, keys, data }], edges: [[fra, til, relation]] }. */
export function buildGraph(st) {
  const b = st.business || {}, nodes = [], edges = [];
  for (const c of b.customers || []) nodes.push({ id: "c:" + c.id, type: "kunde", name: c.navn, keys: keys(c.navn).concat(c.kontakt ? keys(c.kontakt) : []), data: c });
  for (const e of b.employees || []) nodes.push({ id: "e:" + e.id, type: "medarbejder", name: e.navn, keys: keys(e.navn), data: e });
  for (const a of b.agreements || []) { edges.push(["c:" + a.kunde, "a:" + a.id, "aftale"]); if (a.medarbejder) edges.push(["e:" + a.medarbejder, "c:" + a.kunde, "gør rent hos"]); }
  for (const j of b.jobs || []) { edges.push(["c:" + j.kunde, "j:" + j.id, "besøg"]); if (j.medarbejder) edges.push(["e:" + j.medarbejder, "j:" + j.id, "udfører"]); }
  for (const i of b.invoices || []) edges.push(["c:" + i.kunde, "i:" + i.id, "faktura"]);
  return { nodes, edges };
}

/** Hvilke knuder nævnes i teksten? Længste/mest præcise match først. */
export function mentioned(text, graph) {
  const hay = " " + words(text).join(" ") + " ";
  const hits = [];
  for (const n of graph.nodes) {
    const k = n.keys.find((x) => hay.includes(" " + x + " "));
    if (k) hits.push({ n, score: k.length + (k === fold(n.name).trim() ? 10 : 0) });
  }
  return hits.sort((a, b) => b.score - a.score).map((h) => h.n);
}

function customerFacts(c, st, today) {
  const b = st.business || {};
  const ags = (b.agreements || []).filter((a) => a.kunde === c.id && a.aktiv !== false);
  const jobs = (b.jobs || []).filter((j) => j.kunde === c.id).sort((x, y) => String(y.dato).localeCompare(String(x.dato)));
  const invs = (b.invoices || []).filter((i) => i.kunde === c.id);
  const emp = (id) => (b.employees || []).find((e) => e.id === id)?.navn;
  const lines = [`Kunde: ${c.navn}` + [c.kontakt && `kontakt ${c.kontakt}`, c.tlf && `tlf ${c.tlf}`, c.email && `e-mail ${c.email}`, c.adresse && `adresse ${c.adresse}`].filter(Boolean).map((x) => ", " + x).join("")
    + (c.email ? "" : " (ingen e-mail registreret)")];
  for (const a of ags) lines.push(`  Fast aftale: ${FREK[a.frekvens] || a.frekvens} ${DAGE[a.ugedag] || ""} kl. ${a.tid || "?"}, ${a.timer} t, ${a.pris_type === "fast" ? `fast ${kr(a.pris)}/md` : `${kr(a.pris)}/time`} ekskl. moms${a.medarbejder ? `, ${emp(a.medarbejder) || "medarbejder"}` : ""}${a.noter ? ` – ${a.noter}` : ""}`);
  // seneste kendte timepris (aftale eller seneste fakturalinje) – så Jarvis ikke behøver spørge
  const price = ags.find((a) => a.pris_type === "time")?.pris ?? invs.flatMap((i) => i.linjer || []).find((l) => +l.antal > 0 && +l.pris > 0)?.pris;
  if (price && !ags.some((a) => a.pris_type === "time")) lines.push(`  Seneste pris brugt: ${kr(price)} ekskl. moms`);
  const next = jobs.filter((j) => j.dato >= today && j.status === "planlagt").slice(-3).reverse();
  if (next.length) lines.push(`  Kommende besøg: ${next.map((j) => `${j.dato}${j.tid ? " " + j.tid : ""}${j.medarbejder ? ` (${emp(j.medarbejder) || "?"})` : " (ingen medarbejder)"}`).join(", ")}`);
  const done = jobs.filter((j) => j.status === "udført");
  if (done.length) lines.push(`  Udførte besøg ikke faktureret: ${done.length} (${done.slice(0, 3).map((j) => j.dato).join(", ")})`);
  const unpaid = invs.filter((i) => i.status !== "betalt");
  if (unpaid.length) lines.push(`  Ubetalte fakturaer: ${unpaid.map((i) => `#${i.nr} ${i.status} ${i.dato} ${kr(invTotal(i))}`).join(", ")}`);
  else if (invs.length) lines.push(`  Alle ${invs.length} fakturaer er betalt`);
  return lines;
}

function employeeFacts(e, st, today) {
  const b = st.business || {};
  const week = (b.jobs || []).filter((j) => j.medarbejder === e.id && j.dato >= today && j.status === "planlagt").sort((x, y) => String(x.dato).localeCompare(String(y.dato)));
  const cust = (id) => (b.customers || []).find((c) => c.id === id)?.navn || "?";
  const lines = [`Medarbejder: ${e.navn}` + [e.rolle && `rolle ${e.rolle}`, e.timeloen && `timeløn ${kr(e.timeloen)}`, e.tlf && `tlf ${e.tlf}`, e.email && `e-mail ${e.email}`].filter(Boolean).map((x) => ", " + x).join("")];
  if (week.length) lines.push(`  Kommende besøg: ${week.slice(0, 6).map((j) => `${j.dato}${j.tid ? " " + j.tid : ""} ${cust(j.kunde)}`).join(", ")}`);
  return lines;
}

/** Kort faktablok til AI'en om det der nævnes i teksten (højst `max` knuder). "" hvis intet nævnes. */
export function graphContext(text, st, { now = new Date(), max = 4 } = {}) {
  const g = buildGraph(st);
  if (!g.nodes.length && !(st.business?.invoices || []).length) return "";
  const today = now.toISOString().slice(0, 10);
  const out = [];
  for (const n of mentioned(text, g).slice(0, max)) {
    out.push(...(n.type === "kunde" ? customerFacts(n.data, st, today) : employeeFacts(n.data, st, today)));
    const mem = (st.memories || []).filter((m) => n.keys.some((k) => k.length >= 4 && fold(m.content).includes(k))).slice(0, 3);
    for (const m of mem) out.push(`  Husker: ${m.content}`);
  }
  // fakturanumre nævnt direkte ("faktura 1003", "#1003")
  for (const nr of new Set([...String(text).matchAll(/(?:#|faktura\s*(?:nr\.?\s*)?)(\d{3,6})/gi)].map((m) => m[1]))) {
    const i = (st.business?.invoices || []).find((x) => String(x.nr) === nr);
    if (i) out.push(`Faktura #${i.nr}: ${(st.business.customers || []).find((c) => c.id === i.kunde)?.navn || "?"}, ${i.dato}, ${i.status}, ${kr(invTotal(i))} inkl. moms`);
  }
  return out.length ? "Det Jarvis ved om det der nævnes (brug det i stedet for at spørge):\n" + out.join("\n") : "";
}
