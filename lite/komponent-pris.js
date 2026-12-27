// Pris på komponenterne: plader (hele plader fra opskæringsplanen), massivt træ, kantbånd og beslag. DKK inkl. moms.
// Priserne er vejledende og kan rettes; de rettede gemmes som { nøgle: kr } og bruges i alle tegninger.
import { BIRK, kantbaand, opskaering } from "./komponent-stykliste.js";
import { MATERIALER, TRAESORTER } from "./familier.js";

const TRAE = TRAESORTER.map((k) => MATERIALER[k][0]), DYRT = ["valnoed", "teak", "mahogni"].map((k) => MATERIALER[k][0]), BLOEDT = [MATERIALER.fyr[0]];
/** Standardpris: plade pr. stk. på 2440 × 1220 efter materiale og tykkelse. */
function pladePris(mat, t) { const tynd = t <= 12; if (BLOEDT.includes(mat)) return tynd ? 350 : 550; if (TRAE.includes(mat) && !DYRT.includes(mat)) return tynd ? 650 : 1100; if (DYRT.includes(mat)) return tynd ? 850 : 1500; if (mat === BIRK) return tynd ? 450 : 650; if (mat === "Hvid") return tynd ? 300 : 500; return tynd ? 400 : 750; }
const massivPris = (mat) => (DYRT.includes(mat) ? 60000 : TRAE.includes(mat) && !BLOEDT.includes(mat) ? 32000 : 14000);   // kr/m³
const DEL = { "Hængsel": 45, "Greb": 60, "Hyldebærer": 3, "Skuffe med udtræk": 350, "Skuffeudtræk, sæt": 180, "Bøjlestang": 90, "Ben": 60, "Hjulsæt til skydelåge": 180, "Skinnesæt til skydelåger, top og bund": 700, "Vask": 1200, "Armatur": 1000, "Kogeplade": 3500, "Ovn til indbygning": 4000, "Emhætte": 2500, "Vaskeplade": 1800, "Pude": 200, "Dyne": 600, "Madras": 4000 };
/** Bredden af en del i mm ud fra dens måltekst ("600 × 582 × 720 mm"). */
const foerste = (maal) => +(/^\d+/.exec(maal || "")?.[0] || 0);
function delPris(q) {
  const b = foerste(q.maal); if (q.navn === "Underskab") return Math.round((900 + b * 1.6) / 50) * 50; if (q.navn === "Overskab") return Math.round((600 + b * 1.2) / 50) * 50;
  if (q.navn.startsWith("Bordplade, ")) return Math.round((b / 1000) * ({ "laminat, mørk": 900, "laminat, hvid": 900, "eg, massiv": 1300, "lys sten": 3500, "mørk sten": 3500, "rustfrit stål": 3000 }[q.navn.slice(11)] ?? 900) / 50) * 50; if (q.navn === "Sokkel") return Math.round(parseFloat(q.maal.replace(",", ".")) * 90); if (q.navn.startsWith("Glas til")) return Math.round((b * +(/× (\d+)/.exec(q.maal)?.[1] || 0) * 900) / 1e6 / 10) * 10; if (q.navn === "Spejl") return Math.round((b / 1000) * 900 / 50) * 50;
  return DEL[q.navn] ?? null;   // sofa, brændeovn, røgrør, sengeramme … har ikke en fornuftig standardpris
}
/** S = stykliste(m) → { rows: [{ k, post, antal, enhed, pris, beloeb, egen }], total, mangler: [navn] }. pris null = skriv den selv. */
export function pris(S, egne = {}) {
  const rows = [], add = (k, post, antal, enhed, std) => { if (!(antal > 0)) return; const e = egne[k], har = Number.isFinite(e) && e >= 0, p = har ? e : std; rows.push({ k, post, antal, enhed, pris: p, beloeb: p == null ? null : Math.round(p * antal), egen: har }); };
  for (const g of opskaering(S.emner)) { add(`plade|${g.mat}|${g.t}`, `${g.mat}, plade ${g.t} mm`, g.plader.length, "plade", pladePris(g.mat, g.t)); const a = g.forStore.reduce((s, q) => s + (q.antal * q.l * q.b) / 1e6, 0); if (a) add(`lang|${g.mat}|${g.t}`, `${g.mat}, ${g.t} mm, for stor til pladen`, Math.ceil(a * 11) / 10, "m²", Math.round(pladePris(g.mat, g.t) / 2.98 * 1.4)); }
  const M = new Map(); for (const q of S.emner) if (q.t > 22 && q.mat !== "Spejl") M.set(q.mat, (M.get(q.mat) || 0) + (q.antal * q.l * q.b * q.t) / 1e9); for (const [mat, v] of M) add(`massiv|${mat}`, `${mat}, massivt træ inkl. 15 % spild`, Math.ceil(v * 1150) / 1000, "m³", massivPris(mat));
  const sp = S.emner.filter((q) => q.mat === "Spejl").reduce((s, q) => s + (q.antal * q.l * q.b) / 1e6, 0); add("spejl", "Skydelåge med spejl", Math.round(sp * 100) / 100, "m²", 900);
  for (const trae of [true, false]) add(trae ? "kant|trae" : "kant|glat", trae ? "Kantbånd, finér" : "Kantbånd, melamin", Math.ceil(kantbaand(S.emner.filter((q) => TRAE.includes(q.mat) === trae)) * 1.1), "m", trae ? 20 : 14);
  for (const q of S.dele) add(`del|${q.navn}|${q.maal}`, q.maal && !["bøjle", "knop", "skål"].includes(q.maal) ? `${q.navn} (${q.maal})` : q.navn, q.antal, "stk.", delPris(q));
  return { rows, total: rows.reduce((s, r) => s + (r.beloeb || 0), 0), mangler: rows.filter((r) => r.pris == null).map((r) => r.post) };
}
