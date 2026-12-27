// Forretningsmotoren følger op: hvad i forretningsprojekterne venter på dig, og hvordan går det mod budgettet. Rene funktioner – ingen net, ingen AI.
// waiting.js henter opfoelgning() ved opstart, så filen må ikke hente andre.
const L = (v) => (Array.isArray(v) ? v : []), DAG = 864e5, dagIso = (d) => new Date(d).toISOString().slice(0, 10);
/** Punkter til "Venter på dig": overskredne milepæle, forsøg uden resultat, beslutninger uden svar og nye udbud. Højst ét af hver slags pr. projekt. */
export function opfoelgning(biz, vagter, nu = new Date(), uge = null) {
  const ud = [], i = dagIso(nu);
  for (const p of L(biz).filter((x) => x?.slags === "projekt" && !["afvist", "pause"].includes(x.status))) {
    const sig = `vis forretningsprojektet ${p.navn}`, m = L(p.milepaele).filter((x) => !x.klar && x.dato && x.dato < i).sort((a, b) => a.dato.localeCompare(b.dato));
    if (m.length) ud.push({ type: "forretning", vigtig: 2, titel: m.length > 1 ? `${m.length} milepæle i ${p.navn} er over tiden` : `Milepælen “${m[0].tekst}” er over tiden`, sub: m.length > 1 ? `Den ældste: ${m[0].tekst} (${m[0].dato})` : `${p.navn} · skulle være nået ${m[0].dato}`, sig });
    const f = L(p.forsoeg).find((x) => !x.resultat && x.t && x.t + (x.dage || 14) * DAG < +nu);
    if (f) ud.push({ type: "forretning", vigtig: 2, titel: `Forsøget i ${p.navn} er slut`, sub: "Skriv resultatet i chatten, fx “14 af 200 købte”", sig });
    const b = L(p.beslutninger).filter((x) => x.status === "foreslaaet" && x.t && x.t < +nu - 3 * DAG);
    if (b.length) ud.push({ type: "forretning", vigtig: 1, titel: b.length > 1 ? `${b.length} beslutninger i ${p.navn} venter` : `Beslutning i ${p.navn}: ${b[0].tekst.slice(0, 90)}`, sub: "Bekræft eller afvis", sig });
  }
  for (const v of L(vagter)) { const n = L(v.nye).filter((x) => !x.frist || x.frist >= i); if (!n.length) continue; const t = n.map((x) => x.frist).filter(Boolean).sort()[0];
    ud.push({ type: "forretning", vigtig: t && Date.parse(t) - nu < 4 * DAG ? 3 : 2, titel: `${n.length} ${n.length > 1 ? "nye udbud" : "nyt udbud"} om ${v.emne}`, sub: t ? `Første frist ${t}` : n[0].titel, sig: `vis nye udbud om ${v.emne}` }); }
  if (uge?.ny?.navn) ud.push({ type: "forretning", vigtig: 1, titel: `Ny forretningsidé: ${uge.ny.navn}`, sub: `${uge.ny.point} af 100 point`, sig: "vis ugens forretningsidé" });
  return ud;
}

const md = (y, m) => new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 7), plus = (s, n) => md(+s.slice(0, 4), +s.slice(5, 7) - 1 + n);
const MND = ["januar", "februar", "marts", "april", "maj", "juni", "juli", "august", "september", "oktober", "november", "december"];
/** "vi startede i september 2026" → "2026-09". Uden årstal er det den seneste måned af det navn. */
export function startMaaned(t, nu = new Date()) {
  const m = String(t || "").match(new RegExp(`(?:start\\p{L}*|begynd\\p{L}*|åbned\\p{L}*|siden|fra)\\s+(?:i\\s+)?(?:den\\s+)?(?:\\d{1,2}\\.\\s*)?(${MND.join("|")})(?:\\s+(20\\d\\d))?`, "iu")); if (!m) return "";
  const n = MND.indexOf(m[1].toLowerCase()), denne = nu.getUTCMonth(); return md(m[2] ? +m[2] : nu.getUTCFullYear() - (n > denne ? 1 : 0), n);
}
/**
 * Budgettet mod de rigtige tal. raekker = budgettets måneder (regn), rigtige = { "2026-09": { oms, udg } }, start = den måned, der er måned 1 i budgettet.
 * Kun hele måneder tæller med i summen; den, vi er midt i, vises for sig. Der gives først en fremskrivning efter to hele måneder.
 */
export function faktisk(raekker, rigtige, start, nu = new Date()) {
  const denne = dagIso(nu).slice(0, 7), ud = [], sum = (l, k) => l.reduce((s, x) => s + x[k], 0), udg = (r) => r.vareforbrug + r.marketing + r.loen + r.faste;
  for (let i = 0; i < raekker.length; i++) { const m = plus(start, i); if (m > denne) break; const r = raekker[i], v = rigtige[m] || {}; ud.push({ md: m, nr: i + 1, bOms: r.omsaetning, oms: v.oms || 0, bUdg: udg(r), udg: v.udg || 0, igang: m === denne }); }
  const hele = ud.filter((x) => !x.igang), T = { bOms: sum(hele, "bOms"), oms: sum(hele, "oms"), bUdg: sum(hele, "bUdg"), udg: sum(hele, "udg") };
  const pct = (a, b) => (b > 0 ? Math.round((a / b - 1) * 100) : null), n = hele.length, r = { maaneder: ud, n, ...T, bRes: T.bOms - T.bUdg, res: T.oms - T.udg, omsPct: pct(T.oms, T.bOms), udgPct: pct(T.udg, T.bUdg), aar: null };
  if (n >= 2 && n < 12 && raekker.length >= 12 && T.bOms > 0) { const b = sum(raekker.slice(0, 12), "omsaetning"); r.aar = { budget: b, tempo: Math.round(T.oms + (b - T.bOms) * T.oms / T.bOms) }; }
  return r;
}
