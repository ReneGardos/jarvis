// Markedsradaren: regler for, hvad der "vokser". Rene funktioner. Tallene er månedlige Wikipedia-besøg – et mål for interesse, ikke for salg.
const L = (v) => (Array.isArray(v) ? v : []), tx = (v, n = 300) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n), sum = (l) => l.reduce((a, b) => a + b, 0);
export const STATUS = { hurtig: { navn: "Vokser hurtigt", tone: "ok", n: 5 }, vokser: { navn: "Vokser", tone: "ok", n: 4 }, top: { navn: "Toppet", tone: "tjek", n: 2 }, stabil: { navn: "Stabil", tone: "tjek", n: 3 }, falder: { navn: "Falder", tone: "bad", n: 1 }, ukendt: { navn: "Ikke målt", tone: "", n: 2.5 } };
/** i = { m: [{ md, n }] } fra interesse() med mindst 24 måneder. Sammenligner altid med de samme måneder året før, så årstiden ikke snyder. */
export function vaekst(i) {
  const m = L(i?.m).map((x) => Number(x.n) || 0).slice(-24); if (m.length < 24) return { s: "ukendt", pct: null };
  const foer = sum(m.slice(0, 12)), nyt = sum(m.slice(12)), k = sum(m.slice(9, 12)), k2 = sum(m.slice(21)); if (!foer || !k) return { s: "ukendt", pct: null };
  const pct = Math.round((nyt / foer - 1) * 100), kort = Math.round((k2 / k - 1) * 100), snit = nyt / 12, spids = Math.max(...m.slice(12)), enkelt = spids > snit * 3;      // én måned, der trækker det hele, er en nyhed og ikke en tendens
  const saeson = !enkelt && Math.max(...m.slice(0, 12)) > foer / 12 * 1.8 && spids > snit * 1.8;
  const s = enkelt ? "stabil" : pct >= 25 && kort >= 15 ? "hurtig" : pct >= 8 && kort >= 0 ? "vokser" : pct >= 8 ? "top" : pct <= -8 ? "falder" : "stabil"; return { s, pct, kort, m, ...(saeson ? { saeson } : {}), ...(enkelt ? { enkelt } : {}) };
}
export function rensEmner(l, vurder) { const set = new Set(); return L(l).map((x) => { const navn = tx(x?.navn, 60), n = navn.toLowerCase(); if (navn.length < 3 || set.has(n)) return null; set.add(n); return { navn, opslag: tx(x.opslag, 60), hvorfor: tx(x.hvorfor, 200), kunde: tx(x.kunde, 100), fund: vurder({ tekst: x.tekst || x.hvorfor, kilde: x.kilde, citat: x.citat }) }; }).filter(Boolean).slice(0, 8); }
/** Målt fremgang først, derefter hvor godt påstanden er belagt. */
export const rangér = (l) => [...l].sort((a, b) => STATUS[b.maal.s].n - STATUS[a.maal.s].n || ({ fakta: 2, rapporteret: 1 }[b.fund?.slags] || 0) - ({ fakta: 2, rapporteret: 1 }[a.fund?.slags] || 0) || (b.maal.pct ?? 0) - (a.maal.pct ?? 0));
