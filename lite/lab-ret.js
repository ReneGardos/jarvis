// Jarvis Labs – ret en fri konstruktion direkte: mål, sted, materiale og antal på hver del, hele tingens størrelse, træk i 3D og ændringer med ord.
// Rene funktioner over modellen { navn, dele, beslag }. Alt går gennem rensFri, så grænserne er de samme som for AI'ens svar.
import { byg, rensFri } from "./lab-modeller.js";
import { kollisioner } from "./lab-skil.js";
import { drejOm, gange, ID, ret, RETNING, vendAf, vendM } from "./lab-geo.js";
import { MATERIALER } from "./lab-mat.js";
const { abs, max, min, round, sqrt, hypot, PI } = Math, kopi = (o) => JSON.parse(JSON.stringify(o)), r1 = (v) => round(v * 10) / 10;
const LED = { lige: "Lige rør", roer: "Bukket rør", kegle: "Overgang", potte: "Potte", flex: "Flexstykke", flange: "Flange", ophaeng: "Ophæng" };
export const FORMER = { kasse: "Kasse", kar: "Kar eller skål", cylinder: "Rund stang", roer: "Rør", plade: "Plade", kegle: "Kegle", profil: "Stålprofil", drejet: "Drejet", beholder: "Beholder", baelg: "Bælg", bukketroer: "Bukket rør", streng: "Rørføring" };
export const NORMNAVN = { skrue: "Skrue", bolt: "Bolt", moetrik: "Møtrik", skive: "Skive", boltsamling: "Boltsamling", leje: "Kugleleje", tandhjul: "Tandhjul" };

// ---------------- Felter ----------------
const omfang = (P, j) => { const v = P.map((q) => q[j]); return [min(...v), max(...v)]; };
/** De mål, der ikke er et felt i sig selv, men følger af punkterne: omridset af en plade og profilen af en drejet del. */
const VIRT = {
  bx: { hent: (d) => { const [a, b] = omfang(d.punkter, 0); return b - a; }, saet: (d, v) => { const [a, b] = omfang(d.punkter, 0), c = (a + b) / 2, f = v / (b - a || 1); d.punkter = d.punkter.map((q) => [c + (q[0] - c) * f, ...q.slice(1)]); for (const h of d.huller || []) h.x = c + (h.x - c) * f; } },
  by: { hent: (d) => { const [a, b] = omfang(d.punkter, 1); return b - a; }, saet: (d, v) => { const [a, b] = omfang(d.punkter, 1), c = (a + b) / 2, f = v / (b - a || 1); d.punkter = d.punkter.map((q) => [q[0], c + (q[1] - c) * f, ...q.slice(2)]); for (const h of d.huller || []) h.y = c + (h.y - c) * f; } },
  dm: { hent: (d) => 2 * omfang(d.profil, 0)[1], saet: (d, v) => { const f = v / (2 * omfang(d.profil, 0)[1] || 1); d.profil = d.profil.map((q) => [q[0] * f, q[1]]); } },
  hh: { hent: (d) => { const [a, b] = omfang(d.profil, 1); return b - a; }, saet: (d, v) => { const [a, b] = omfang(d.profil, 1), f = v / (b - a || 1); d.profil = d.profil.map((q) => [q[0], a + (q[1] - a) * f]); } },
};
const F = (k, navn, mi = 1, ma = 30000, trin = 1, enhed = "mm") => ({ k, navn, min: mi, max: ma, trin, enhed });
const FELTER = {
  kasse: [F("maal.0", "Længde"), F("maal.1", "Bredde"), F("maal.2", "Højde", 0.5)],
  kar: [F("maal.0", "Længde", 10), F("maal.1", "Bredde", 10), F("maal.2", "Højde", 5), F("t", "Godstykkelse", 0.3, 100, 0.1), F("r", "Hjørnerunding", 0, 5000), F("kant", "Kant udad", 0, 1000), F("hul", "Hul i bunden Ø", 0, 5000)],
  cylinder: [F("d", "Diameter", 0.5, 10000), F("h", "Længde", 0.5)], roer: [F("d", "Diameter", 0.5, 10000), F("t", "Godstykkelse", 0.2, 500, 0.1), F("h", "Længde", 0.5)], profil: [F("h", "Længde")],
  plade: [F("bx", "Længde"), F("by", "Bredde"), F("h", "Tykkelse", 0.5, 5000, 0.5)], kegle: [F("d", "Diameter nederst", 0.5, 5000), F("d2", "Diameter øverst", 0.5, 5000), F("h", "Højde", 0.5, 10000), F("t", "Godstykkelse (0 = massiv)", 0, 500, 0.1)],
  drejet: [F("dm", "Diameter", 1, 10000), F("hh", "Højde", 0.5, 10000)], beholder: [F("w", "Bredde", 5, 5000), F("h2", "Højde", 5, 5000), F("L", "Længde", 5, 10000), F("t", "Godstykkelse", 0.3, 50, 0.1), F("hul", "Hul i enderne Ø", 0, 5000)],
  baelg: [F("d", "Diameter", 8, 1000), F("L", "Længde", 50, 2000)], bukketroer: [F("d", "Diameter", 1, 3000), F("t", "Godstykkelse (0 = massiv)", 0, 500, 0.1), F("R", "Bukkeradius", 1, 10000)], streng: [F("d", "Rørdiameter", 3, 2000), F("t", "Godstykkelse", 0.3, 500, 0.1), F("R", "Bukkeradius", 2, 10000)],
};
Object.assign(FELTER, { skrue: [F("l", "Længde", 8, 200, 5)], bolt: [F("l", "Længde", 8, 200, 5)], boltsamling: [F("m", "Bolt M", 6, 20, 2, ""), F("greb", "Tykkelse, der spændes", 1, 300)], tandhjul: [F("m", "Modul", 0.5, 20, 0.25), F("z", "Tænder", 12, 160, 1, "stk"), F("b", "Bredde", 1, 500), F("bore", "Hul", 0, 500)] });
const LEDFELT = { lige: [F("L", "Længde", 5, 20000)], flex: [F("L", "Længde", 60, 20000)], kegle: [F("L", "Længde", 5, 20000), F("d2", "Diameter efter", 3, 2000)], potte: [F("L", "Længde", 5, 20000), F("w", "Bredde", 10, 5000), F("h", "Højde", 10, 5000)] };
const hentSti = (o, k) => k.split(".").reduce((a, q) => a?.[q], o), saetSti = (o, k, v) => { const p = k.split("."), s = p.pop(); p.reduce((a, q) => a[q], o)[s] = v; };
const hent = (d, k) => (VIRT[k] ? VIRT[k].hent(d) : hentSti(d, k)), saet = (d, k, v) => (VIRT[k] ? VIRT[k].saet(d, v) : saetSti(d, k, v));
/** Alle felter til del nr. i (og led nr. led i en rørføring): { maal, sted }. Hvert felt har sin værdi i v. */
export function felter(model, i, led = -1) {
  const d = model.dele[i]; if (!d) return { maal: [], sted: [] }; const q = led >= 0 ? d.led?.[led] : null, med = (f, pre = "") => ({ ...f, k: pre + f.k, v: r1(hent(d, pre + f.k) ?? 0) });
  const maal = [...(q ? (LEDFELT[q.slags] || []).map((f) => med({ ...f, navn: `${LED[q.slags]}, ${f.navn.toLowerCase()}` }, `led.${led}.`)) : []), ...(FELTER[d.form] || []).map((f) => med(f)), med(F("antal", "Antal", 1, 30, 1, "stk"))];
  return { maal, sted: [...["X", "Y", "Z"].map((a, j) => med(F(`at.${j}`, a, -50000, 50000))), ...(d.form === "bukketroer" || d.form === "streng" ? [] : [med(F("drej", "Drej om sig selv", -360, 360, 5, "°")), ...["X", "Y", "Z"].map((a, j) => med(F(`vend.${j}`, `Vend om ${a}`, -180, 180, 5, "°")))]), ...(d.antal > 1 ? ["X", "Y", "Z"].map((a, j) => med(F(`trin.${j}`, `Afstand ${a}`, -50000, 50000))) : [])] };
}
export function saetFelt(model, i, k, v) { const m = kopi(model), d = m.dele[i]; if (!d || !Number.isFinite(Number(v))) return model; const f = [...felter(m, i, k.startsWith("led.") ? Number(k.split(".")[1]) : -1).maal, ...felter(m, i).sted].find((q) => q.k === k); if (!f) return model; saet(d, k, min(f.max, max(f.min, Number(v)))); return rensFri(m); }
export const saetMat = (model, i, m) => { if (!MATERIALER[m]) return model; const n = kopi(model); n.dele[i].mat = m; return rensFri(n); };
export const saetNavn = (model, i, navn) => { const n = kopi(model); if (String(navn).trim()) { const g = n.dele[i].navn, ny = String(navn).trim(); n.dele[i].navn = ny; for (const q of n.regn || []) if (q.for === g) q.for = ny; } return rensFri(n); };
export const slet = (model, I) => { const S = new Set([].concat(I)), n = kopi(model); n.dele = n.dele.filter((_, i) => !S.has(i)); if (!n.dele.length) throw new Error("Der skal være mindst én del tilbage."); return rensFri(n); };
/** Kopien lægges ved siden af, så man kan se den. */
export function kopier(model, i) { const n = kopi(model), d = kopi(n.dele[i]), s = byg("fri", { model }), K = s.komp.filter((k) => k.src?.[0] === i), b = K.length ? max(...K.map((k) => k.hi[0])) - min(...K.map((k) => k.lo[0])) : 100; if (n.dele.length >= 160) throw new Error("Der kan højst være 160 slags dele."); d.at = [r1(d.at[0] + b + 10), d.at[1], d.at[2]]; n.dele.splice(i + 1, 0, d); return rensFri(n); }
/** En ny del oven på det, der er der, i en størrelse der passer til resten. */
export function nyDel(model, form = "kasse") {
  const n = kopi(model), s = byg("fri", { model }), str = max(...s.hi.map((v, i) => v - s.lo[i])), a = max(10, round(str / 5 / 5) * 5), G = { kasse: { maal: [a, a, a / 2] }, kar: { maal: [a * 1.5, a, a / 2], t: 2, r: a / 8, kant: 0, hul: 0 }, cylinder: { d: a / 2, h: a }, roer: { d: a / 2, t: 2, h: a }, plade: { punkter: [[-a / 2, -a / 2], [a / 2, -a / 2], [a / 2, a / 2], [-a / 2, a / 2]], h: 5 }, kegle: { d: a, d2: a / 2, h: a, t: 0 } }[form] || null;
  if (!G) return model; if (n.dele.length >= 160) throw new Error("Der kan højst være 160 slags dele."); n.dele.push({ navn: FORMER[form], form, mat: n.dele.at(-1)?.mat || "s235", at: [r1((s.lo[0] + s.hi[0]) / 2), r1((s.lo[1] + s.hi[1]) / 2), r1(s.hi[2])], ...G }); return rensFri(n);
}

// ---------------- Træk i 3D ----------------
const grund = (d) => { const R = RETNING[d.akse] || ID; return d.drej ? gange(R, drejOm([0, 0, 1], (d.drej * PI) / 180)) : R; }, retning = (d) => gange(vendM(d.vend), grund(d));
const egne = (d) => d.form === "streng" || d.form === "bukketroer", T3 = (M) => [0, 1, 2].map((i) => [0, 1, 2].map((j) => M[j][i])), akseV = (j) => [0, 1, 2].map((q) => (q === j ? 1 : 0));
/** Stil delen, så dens matrix bliver M. */
const saetM = (d, M) => { d.vend = vendAf(gange(M, T3(grund(d)))); }, midt = (K) => [0, 1, 2].map((j) => (min(...K.map((k) => k.lo[j])) + max(...K.map((k) => k.hi[j]))) / 2);
/** Drejer en del med matricen Q om punktet c. Rør drejes i deres punkter, resten i deres stilling. */
function drejMed(d, Q, c) {
  d.at = ret(Q, d.at.map((v, j) => v - c[j])).map((v, j) => r1(v + c[j])); if (d.trin) d.trin = ret(Q, d.trin).map(r1); const r3 = (p) => ret(Q, p).map((v) => round(v * 1e3) / 1e3);
  if (d.form === "bukketroer") d.punkter = d.punkter.map((p) => [...r3(p.slice(0, 3)), ...p.slice(3)]); else if (d.form === "streng") { d.dir = ret(Q, d.dir).map((v) => round(v * 1e6) / 1e6); for (const q of d.led) if (q.punkter) q.punkter = q.punkter.map(r3); } else saetM(d, gange(Q, retning(d)));
}
/** Spejler en del i planet vinkelret på akse j gennem c. Formerne er ens til begge sider af deres egen x-akse, så det kan altid lade sig gøre. */
function spejlMed(d, j, c) {
  const S = (p) => p.map((v, q) => (q === j ? -v : v)); d.at = d.at.map((v, q) => (q === j ? r1(2 * c[j] - v) : v)); if (d.trin) d.trin = S(d.trin); if (d.form === "bukketroer") { d.punkter = d.punkter.map((p) => [...S(p.slice(0, 3)), ...p.slice(3)]); return; } if (d.form === "streng") { d.dir = S(d.dir); for (const q of d.led) if (q.punkter) q.punkter = q.punkter.map(S); return; }
  const M = retning(d).map(S); M[0] = M[0].map((v) => -v); if (d.punkter) d.punkter = d.punkter.map((p) => [-p[0], ...p.slice(1)]).reverse(); for (const h of d.huller || []) h.x = -h.x; saetM(d, M);
}
const komps = (model, I) => { const S = new Set([].concat(I)), s = byg("fri", { model }); return { s, K: s.komp.filter((k) => S.has(k.src[0])) }; };
/** Drej en eller flere dele om deres fælles midte, langs verdens akse j. */
export function drejDel(model, I, j, grader) { const n = kopi(model), L = [].concat(I), { K } = komps(model, L); if (!K.length || !grader) return model; const Q = drejOm(akseV(j), (grader * PI) / 180), c = midt(K); for (const i of L) drejMed(n.dele[i], Q, c); return rensFri(n); }
/** Drej hele tingen og sæt den på gulvet igen. */
export function drejAlt(model, j, grader) { const n = kopi(model), a = byg("fri", { model }), Q = drejOm(akseV(j), (grader * PI) / 180), c = midt(a.komp); for (const d of n.dele) drejMed(d, Q, c); const m = rensFri(n), b = byg("fri", { model: m }); return flytDel(m, m.dele.map((_, i) => i), [0, 0, a.lo[2] - b.lo[2]]); }
export function spejlDel(model, I, j) { const n = kopi(model), L = [].concat(I), c = midt(komps(model, L).K); for (const i of L) spejlMed(n.dele[i], j, c); return rensFri(n); }
const plads = (n, x = 1) => { if (n.dele.length + x > 60) throw new Error("Der kan højst være 60 slags dele."); };
/** En spejlvendt kopi på den modsatte side af tingens midte. */
export function modsat(model, i, j = 0) { const n = kopi(model); plads(n); const d = kopi(n.dele[i]); spejlMed(d, j, midt(byg("fri", { model }).komp)); n.dele.splice(i + 1, 0, d); return rensFri(n); }
/** I alt antal stk. i en ring om tingens lodrette midte. */
export function ring(model, i, antal) { const n = kopi(model), a = max(2, min(30, round(antal))); plads(n, a - 1); const { s, K } = komps(model, i), andre = s.komp.filter((k) => k.src[0] !== i), c = midt(andre.length ? andre : K), ny = []; for (let q = 1; q < a; q++) { const d = kopi(n.dele[i]); drejMed(d, drejOm([0, 0, 1], (2 * PI * q) / a), c); ny.push(d); } n.dele.splice(i + 1, 0, ...ny); return rensFri(n); }
/** Lader delen falde, til den står på noget – ellers på gulvet, tingens laveste punkt. */
export function saetNed(model, I) { const L = [].concat(I), { s, K } = komps(model, L), S = new Set(L), A = s.komp.filter((k) => !S.has(k.src[0])); if (!K.length || !A.length) return model; let bund = min(...A.map((k) => k.lo[2])), fald = Infinity; for (const k of K) { let z = bund; for (const q of A) if (q.hi[2] <= (k.lo[2] + k.hi[2]) / 2 && [0, 1].every((j) => k.lo[j] < q.hi[j] - 0.5 && q.lo[j] < k.hi[j] - 0.5)) z = max(z, q.hi[2]); fald = min(fald, k.lo[2] - z); } return Math.abs(fald) < 0.05 ? model : flytDel(model, L, [0, 0, -fald]); }
/** Midt på resten af tingen i de nævnte retninger. */
export function centrer(model, I, akser = [0, 1]) { const L = [].concat(I), { s, K } = komps(model, L), S = new Set(L), A = s.komp.filter((k) => !S.has(k.src[0])); if (!A.length) return model; const a = midt(K), b = midt(A); return flytDel(model, L, [0, 1, 2].map((j) => (akser.includes(j) ? b[j] - a[j] : 0))); }
/** Delens egen akse, der peger langs verdens akse j: [egen akse, fortegn]. */
const egenAkse = (d, j) => { const W = [0, 1, 2].map((l) => ret(retning(d), [0, 1, 2].map((q) => (q === l ? 1 : 0)))[j]), l = [0, 1, 2].sort((a, b) => abs(W[b]) - abs(W[a]))[0]; return [l, Math.sign(W[l]) || 1]; };
const AKSE = { kasse: ["maal.0", "maal.1", "maal.2"], kar: ["maal.0", "maal.1", "maal.2"], cylinder: ["d", "d", "h"], roer: ["d", "d", "h"], kegle: ["d", "d", "h"], profil: [null, null, "h"], plade: ["bx", "by", "h"], drejet: ["dm", "dm", "hh"], beholder: ["w", "h2", "L"], baelg: ["d", "d", "L"] };
export const kanStraekkes = (d, j) => !!AKSE[d?.form]?.[egenAkse(d, j)[0]];
export function flytDel(model, I, v) { const n = kopi(model); for (const i of [].concat(I)) { const d = n.dele[i]; d.at = d.at.map((x, j) => r1(x + (v[j] || 0))); if (d.roterer) d.roterer.om = d.roterer.om.map((x, j) => r1(x + (v[j] || 0))); } return rensFri(n); }
/**
 * Når del i har skiftet størrelse eller sted, rykker de dele med, der sad an mod den flade, der flyttede sig – og dem, der sidder på dem.
 * Gøres benene længere, løftes bordpladen; gøres kummen bredere, følger hanen med.
 */
export function folgMed(foer, efter, i) {
  if (foer === efter || foer.dele.length !== efter.dele.length || foer.dele.length < 2) return efter; let a, b; try { a = byg("fri", { model: foer }); b = byg("fri", { model: efter }); } catch { return efter; }
  const boks = (s, q) => { const K = s.komp.filter((k) => k.src[0] === q); return K.length ? K : null; }, om = (K) => [[0, 1, 2].map((j) => min(...K.map((k) => k.lo[j]))), [0, 1, 2].map((j) => max(...K.map((k) => k.hi[j])))], KA = foer.dele.map((_, q) => boks(a, q)), A = KA.map((K) => K && om(K)), Bi = boks(b, i); if (!A[i] || !Bi) return efter; const B = om(Bi), tol = max(3, hypot(...a.hi.map((v, j) => v - a.lo[j])) * 0.008);
  const roer = (p, q) => KA[p].some((x) => KA[q].some((y) => [0, 1, 2].every((j) => x.lo[j] <= y.hi[j] + tol && y.lo[j] <= x.hi[j] + tol))), R = foer.dele.map(() => [0, 0, 0]);
  for (const j of [0, 1, 2]) { const op = B[1][j] - A[i][1][j], ned = B[0][j] - A[i][0][j]; for (const [dl, uden] of [[op, (q) => A[q][0][j] >= A[i][1][j] - tol], [ned, (q) => A[q][1][j] <= A[i][0][j] + tol]]) { if (abs(dl) < 0.05) continue; const set = new Set(), koe = [i]; while (koe.length) { const p = koe.pop(); foer.dele.forEach((_, q) => { if (q !== i && !set.has(q) && A[q] && uden(q) && roer(p, q)) { set.add(q); koe.push(q); } }); } for (const q of set) R[q][j] += dl; } }
  if (!R.some((v) => v.some(Boolean))) return efter; const n = kopi(efter); n.dele.forEach((d, q) => { if (q === i) return; d.at = d.at.map((v, j) => r1(v + R[q][j])); if (d.roterer) d.roterer.om = d.roterer.om.map((v, j) => r1(v + R[q][j])); }); return rensFri(n);
}
/** Trækker delens side i retning j, så den modsatte side bliver stående. */
export function straek(model, i, j, mm) {
  const n = kopi(model), d = n.dele[i], [l, fs] = egenAkse(d, j), k = AKSE[d.form]?.[l]; if (!k) return model; const f = FELTER[d.form].find((q) => q.k === k), g = hent(d, k), v = min(f.max, max(f.min, round((g + mm) / f.trin) * f.trin)), dl = v - g; if (d.form === "kegle" && k === "d") d.d2 = max(0.5, d.d2 * (v / g)); saet(d, k, v);
  const u = ret(retning(d), akseV(l)), f2 = l !== 2 ? (fs * dl) / 2 : fs < 0 ? -dl : 0; d.at = d.at.map((v, q) => r1(v + u[q] * f2)); return rensFri(n);
}
/** Gør hele tingen større eller mindre langs x, y og z. Godstykkelser, huller og rørdiametre bliver, som de er. */
export function skaler(model, f) {
  const n = kopi(model), g = Math.cbrt(f[0] * f[1] * f[2]); for (const d of n.dele) {
    d.at = d.at.map((v, j) => r1(v * f[j])); d.trin = (d.trin || [0, 0, 0]).map((v, j) => r1(v * f[j])); if (d.roterer) d.roterer.om = d.roterer.om.map((v, j) => r1(v * f[j])); if (NORMNAVN[d.form]) { if (d.ringD) d.ringD = r1(d.ringD * g); continue; } if (d.form === "bukketroer") { d.punkter = d.punkter.map((q) => [...q.slice(0, 3).map((v, j) => v * f[j]), ...q.slice(3)]); continue; } if (d.form === "streng") { for (const q of d.led) { if (q.L && q.slags !== "flex") q.L = r1(q.L * g); if (q.punkter) q.punkter = q.punkter.map((p) => p.map((v, j) => v * f[j])); } continue; }
    const lf = [1, 1, 1]; for (const j of [0, 1, 2]) lf[egenAkse(d, j)[0]] = f[j]; const A = AKSE[d.form]; if (A[0] === A[1] && A[0]) { const q = sqrt(lf[0] * lf[1]); if (d.form === "kegle") d.d2 *= q; saet(d, A[0], r1(hent(d, A[0]) * q)); } else for (const l of [0, 1]) if (A[l]) saet(d, A[l], r1(hent(d, A[l]) * lf[l])); if (A[2] && !(d.form === "plade" && hent(d, "h") < 40)) saet(d, A[2], r1(hent(d, A[2]) * lf[2]));
    if (d.form !== "plade") for (const h of d.huller || []) { h.x = r1(h.x * lf[0]); h.y = r1(h.y * lf[1]); }
  } return rensFri(n);
}
export const maalAf = (s) => s.hi.map((v, i) => r1(v - s.lo[i]));

// ---------------- Med ord, uden AI ----------------
const N = "(\\d+(?:[.,]\\d+)?)", EN = { mm: 1, cm: 10, m: 1000, meter: 1000 }, ord = (t) => String(t || "").toLowerCase().replace(/[^a-zæøå0-9 ]/g, " ").split(/\s+/).filter((w) => w.length > 1);
const stamme = (w) => (w.length > 4 ? w.replace(/(?:erne|ene|en|et|er|ne|e)$/, "") : w);
/** "hane" og "hanen", "ben" og "benene": samme ord med anden endelse. */
const ens = (a, b) => a === b || (min(a.length, b.length) >= 3 && abs(a.length - b.length) <= 2 && (a.startsWith(b) || b.startsWith(a)));
const MATORD = [[/rustfri/, "rustfri"], [/alu/, "alu"], [/keramik|porcelæn/, "keramik"], [/\b(?:pla|plast(?:ik)?)\b/, "pla"], [/støbejern/, "gjl250"], [/beton/, "beton"], [/(?<!\p{L})(?:træ|fyr)(?!\p{L})/u, "c24"], [/\bstål\b/, "s235"], [/gummi/, "nbr"]];
/** Hvilke dele taler teksten om? → liste af numre, eller null hvis det er tvetydigt. */
export function findDele(model, t, valgt = -1) {
  const T = ord(t).map(stamme), P = model.dele.map((d) => { const n = ord(d.navn).map(stamme), h = n.filter((w) => T.some((q) => ens(w, q))).length; return n.length ? h / n.length + (h ? h * 0.01 : 0) : 0; }), b = max(0, ...P); if (b >= 0.5) { const I = P.map((v, i) => [v, i]).filter(([v]) => v === b).map(([, i]) => i), navne = new Set(I.map((i) => model.dele[i].navn.toLowerCase())); return navne.size > 1 && !/\balle\b/.test(t) ? null : I; }
  return valgt >= 0 ? [valgt] : [];
}
const RETN = [[/\bop(?:ad)?\b/, 2, 1], [/\bned(?:ad)?\b/, 2, -1], [/højre/, 0, 1], [/venstre/, 0, -1], [/\bfrem(?:ad)?\b/, 1, -1], [/tilbage|bagud|\bbag\b/, 1, 1]];
const DIM = [[/lang|læng|kort/, 0], [/bred|smal/, 1], [/dyb/, "dyb"], [/høj|lavere/, 2], [/tyk|tynd|gods/, "t"], [/diameter|(?<!\p{L})ø\s*\d/u, "d"]];
/** Feltet, der svarer til ordet, på den bestemte del. */
const feltTil = (d, dim) => { if (dim === "dyb") dim = d.form === "kar" ? 2 : 1; const FF = FELTER[d.form] || [], har = (k) => FF.some((f) => f.k === k); if (dim === "t") return har("t") ? "t" : d.form === "plade" ? "h" : d.form === "kasse" ? `maal.${[0, 1, 2].sort((a, b) => d.maal[a] - d.maal[b])[0]}` : null; if (dim === "d") return har("d") ? "d" : har("dm") ? "dm" : null; if (["cylinder", "roer", "profil"].includes(d.form)) return dim === 0 || (dim === 2 && d.akse === "z") ? "h" : null; if (d.form === "baelg") return dim === 0 ? "L" : null; const l = egenAkse(d, dim)[0]; return AKSE[d.form]?.[l] || null; };
/**
 * Forstår én eller flere enkle ændringer: "gør hylden 500 mm bred", "flyt hanen 50 mm op", "slet tætningen", "benene i rustfrit", "20 % større".
 * → { model, svar } eller null, hvis noget af teksten ikke forstås (så tager AI'en det hele).
 */
export function retMedOrd(model, tekst, valgt = -1) {
  let m = model, sidst = valgt, gjort = []; const led = String(tekst || "").toLowerCase().split(/\s*(?:,(?!\d)|;|\bog\b|\bsamt\b)\s*/).filter((x) => x.trim()); if (!led.length || led.length > 6) return null;
  for (const t of led) {
    const alt = /\b(?:det hele|hele (?:tingen|konstruktionen)|alt)\b/.test(t), I = alt ? [] : findDele(m, t, sidst); if (I === null) return null; if (I.length) sidst = I[0]; const navn = I.length ? m.dele[I[0]].navn : "Det hele", tal = t.match(new RegExp(`${N}\\s*(mm|cm|meter|m)?(?![\\p{L}\\d%])`, "u")), pct = t.match(new RegExp(`${N}\\s*(?:%|procent)`)), v = tal && !pct ? Number(tal[1].replace(",", ".")) * (EN[tal[2]] || 1) : null;
    if (/\b(?:slet|fjern|væk med)\b/.test(t)) { if (!I.length || v != null) return null; m = slet(m, I); sidst = -1; gjort.push(`${navn} er fjernet`); continue; }
    const om = /\bom\s+x\b/.test(t) ? 0 : /\bom\s+y\b/.test(t) ? 1 : /\bom\s+z\b/.test(t) ? 2 : null, hele = !I.length;
    if (/anden side|modsatte? side/.test(t) && /kopi|spejl|også|samme/.test(t)) { if (I.length !== 1) return null; m = modsat(m, I[0], /bag|for(?:an|side)/.test(t) ? 1 : 0); gjort.push(`${navn} er også på den anden side`); continue; }
    const rg = t.match(/(\d+)\s*(?:stk\.?\s*)?i (?:en )?(?:ring|cirkel|rundkreds)/); if (rg) { if (I.length !== 1) return null; m = ring(m, I[0], Number(rg[1])); gjort.push(`${navn} sidder nu ${rg[1]} gange i en ring`); continue; }
    if (/\bspejl/.test(t)) { if (hele && !alt) return null; m = spejlDel(m, hele ? m.dele.map((_, i) => i) : I, om ?? 0); gjort.push(`${navn} er spejlet`); continue; }
    if (/på hovedet|omvendt/.test(t)) { m = hele ? drejAlt(m, 0, 180) : drejDel(m, I, 0, 180); gjort.push(`${navn} er vendt på hovedet`); continue; }
    if (/\blæg\b.*\bned\b/.test(t)) { m = hele ? drejAlt(m, om ?? 0, 90) : drejDel(m, I, om ?? 0, 90); gjort.push(`${navn} er lagt ned`); continue; }
    if (/\b(?:drej|roter|rotér|vend|vip|tilt|hæld)\b/.test(t)) { const gr = t.match(/(\d+(?:[.,]\d+)?)\s*(?:°|grader|gr\b)/); if (!gr && !/\bvend\b/.test(t)) return null; const g = (gr ? Number(gr[1].replace(",", ".")) : 180) * (/venstre|bagud|tilbage|modsat|mod uret/.test(t) && !/\bmed uret/.test(t) ? 1 : -1), j = om ?? (/\b(?:vip|tilt|hæld)\b/.test(t) ? (/højre|venstre/.test(t) ? 1 : 0) : 2), gg = om != null ? Math.abs(g) : /\b(?:vip|tilt|hæld)\b/.test(t) && j === 0 ? -g : g; m = hele ? drejAlt(m, j, gg) : drejDel(m, I, j, gg); gjort.push(`${navn} er drejet ${Math.abs(g)}°`); continue; }
    if (/\b(?:sæt|stil|læg|ned)\b.*(?:gulvet|\bned\b|jorden)/.test(t) && v == null) { if (hele) return null; m = saetNed(m, I); gjort.push(`${navn} er sat ned`); continue; }
    if (/\b(?:centrer|centrér|midt(?:en|på)?)\b/.test(t) && v == null) { if (hele) return null; m = centrer(m, I); gjort.push(`${navn} er sat midt på`); continue; }
    if (/\b(?:kopier|kopiér|dupliker|dublér)\b/.test(t)) { if (I.length !== 1) return null; m = kopier(m, I[0]); gjort.push(`${navn} er kopieret`); continue; }
    if (/\b(?:flyt|ryk|skub|løft|sænk)\b/.test(t)) { const r = /\bløft\b/.test(t) ? [0, 2, 1] : /\bsænk\b/.test(t) ? [0, 2, -1] : RETN.find(([q]) => q.test(t)); if (!r || v == null || !I.length) return null; m = flytDel(m, I, [0, 1, 2].map((j) => (j === r[1] ? r[2] * v : 0))); gjort.push(`${navn} er flyttet ${v} mm`); continue; }
    const mt = MATORD.find(([q, k]) => q.test(t) && MATERIALER[k]); if (mt && v == null && !pct) { if (!I.length && !alt) return null; for (const i of I.length ? I : m.dele.map((_, q) => q)) m = saetMat(m, i, mt[1]); gjort.push(`${navn} er i ${MATERIALER[mt[1]].navn}`); continue; }
    const st = /større|længere|bredere|højere|tykkere|dybere/.test(t), mi = /mindre|kortere|smallere|lavere|tyndere/.test(t), dim = DIM.find(([q]) => q.test(t))?.[1], fak = pct ? 1 + ((mi ? -1 : 1) * Number(pct[1].replace(",", "."))) / 100 : st ? 1.2 : 1 / 1.2;
    if (dim == null) { if (!(st || mi) || v != null || !(fak > 0.05)) return null; if (!I.length) m = skaler(m, [fak, fak, fak]); else for (const i of I) { const d = m.dele[i]; for (const k of new Set((AKSE[d.form] || []).filter(Boolean))) m = saetFelt(m, i, k, hent(m.dele[i], k) * fak); } gjort.push(`${navn} er ${st ? "større" : "mindre"}`); continue; }
    if (v == null && !pct && !st && !mi) return null; if (!I.length) { if (dim === "dyb") return null; if (typeof dim !== "number") return null; const g = maalAf(byg("fri", { model: m }))[dim], ny = v == null ? g * fak : st ? g + v : mi ? g - v : v; if (!(ny > 0)) return null; m = skaler(m, [0, 1, 2].map((j) => (j === dim ? ny / g : 1))); gjort.push(`Det hele er nu ${round(ny)} mm`); continue; }
    for (const i of I) { const k = feltTil(m.dele[i], dim); if (!k) return null; const g = hent(m.dele[i], k), ny = v == null ? g * fak : st ? g + v : mi ? g - v : v; if (!(ny > 0)) return null; m = folgMed(m, saetFelt(m, i, k, ny), i); } gjort.push(`${navn} er rettet`);
  }
  return m === model || JSON.stringify(rensFri(m)) === JSON.stringify(rensFri(model)) ? null : { model: m, svar: `${gjort.join(". ")}.` };
}

// ---------------- Med AI: kun det, der skal ændres ----------------
export const retFriPrompt = (formater) => `Du retter en eksisterende konstruktion. Du får den som JSON med nummererede dele, x = højre, y = bagud, z = op, mål i mm. Lav KUN den ønskede ændring, og lad resten stå. Svar KUN med JSON:
{"ret":[{"nr":3,"maal":[600,400,27],"at":[0,0,700]}],"slet":[5],"nye":[{"navn":"...","form":"kasse","maal":[..],"at":[..],"mat":"..."}],"beslag":null,"svar":"én kort sætning om, hvad du ændrede"}
"ret" indeholder kun de felter, der ændres. Flyt naboer med, når noget skifter størrelse, så delene stadig rører hinanden og ikke går ind i hinanden. "nye" bruger de samme former. "beslag" er null, medmindre listen over indkøbte dele skal ændres (så hele listen).
${formater}
Forstår du ikke ønsket, så svar {"ret":[],"slet":[],"nye":[],"svar":"et kort spørgsmål"}.`;
export const tilAI = (model, valgt = -1) => JSON.stringify({ navn: model.navn, ...(valgt >= 0 ? { markeret: valgt + 1 } : {}), dele: model.dele.map((d, i) => ({ nr: i + 1, ...d })), beslag: model.beslag });
/** Lægger AI'ens ændringer oven på modellen. → { model | null, svar } */
export function brugRet(model, raw) {
  const t = String(raw || ""), a = t.indexOf("{"), b = t.lastIndexOf("}"); let o; try { o = JSON.parse(t.slice(a, b + 1)); } catch { return null; } const L = (x) => (Array.isArray(x) ? x : []), n = kopi(model), svar = String(o.svar ?? "").replace(/[<>]/g, "").slice(0, 300); let aendret = 0;
  for (const q of L(o.ret).slice(0, 60)) { const d = n.dele[Number(q?.nr) - 1]; if (!d) continue; const { nr: _n, ...f } = q; if (f.form && f.form !== d.form) { const { navn, mat, at, akse, drej, vend, antal, trin, gruppe } = d; n.dele[Number(q.nr) - 1] = { navn, mat, at, akse, drej, vend, antal, trin, gruppe, ...f }; } else { if (f.retning) delete d.dir; Object.assign(d, f); } aendret++; }
  const S = new Set(L(o.slet).map((x) => Number(x) - 1).filter((i) => n.dele[i])); if (S.size) { n.dele = n.dele.filter((_, i) => !S.has(i)); aendret++; } const N2 = L(o.nye).slice(0, max(0, 160 - n.dele.length)); if (N2.length) { n.dele.push(...N2); aendret++; } if (Array.isArray(o.beslag)) { n.beslag = o.beslag; aendret++; }
  const ud = rensFri(n); return aendret && ud.dele.length && JSON.stringify(ud) !== JSON.stringify(rensFri(model)) ? { model: ud, svar } : { model: null, svar };
}

// ---------------- Oprydning: dobbelte og svævende dele ----------------
/** Fjerner dele, der ligger oven i en anden, og rykker svævende dele hen, så de rører. → { model, noter, fjernet } */
export function reparer(model) {
  let m = rensFri(model), noter = [], fjernet = [], langt = []; const V = (k, q = k) => [0, 1, 2].reduce((v, j) => v * max(0, min(k.hi[j], q.hi[j]) - max(k.lo[j], q.lo[j])), 1);
  try {
    for (let runde = 0; runde < 12 && m.dele.length > 1; runde++) { const s = byg("fri", { model: m }), K = s.komp; if (K.length > 90) break; let vaek = -1; for (const { a, b } of kollisioner(s)) { const [l, st] = V(K[a]) <= V(K[b]) ? [K[a], K[b]] : [K[b], K[a]], d = m.dele[l.src?.[0]]; if (!d || l.src[0] === st.src?.[0] || d.form === "streng" || d.antal > 1) continue; const like = [0, 1, 2].filter((j) => l.hi[j] - l.lo[j] >= 0.7 * (st.hi[j] - st.lo[j])).length; if (like >= 2 && V(l, st) >= 0.8 * V(l)) { vaek = l.src[0]; noter.push(`"${d.navn}" lå oven i "${st.navn}" og er fjernet.`); fjernet.push(d.navn); break; } } if (vaek < 0) break; m = slet(m, vaek); }
    for (let runde = 0; runde < 12; runde++) {
      const s = byg("fri", { model: m }), K = s.komp, diag = hypot(...s.hi.map((v, i) => v - s.lo[i])), tol = max(1.5, diag * 0.002), led = K.map((_, i) => i), find = (i) => (led[i] === i ? i : (led[i] = find(led[i]))), gab = (p, q) => [0, 1, 2].map((j) => (q.lo[j] > p.hi[j] ? q.lo[j] - p.hi[j] : p.lo[j] > q.hi[j] ? q.hi[j] - p.lo[j] : 0));
      for (let a = 0; a < K.length; a++) for (let b = 0; b < a; b++) if (K[a].src[0] === K[b].src[0] || gab(K[a], K[b]).every((g) => abs(g) <= tol)) led[find(a)] = find(b);   // kopier af samme del flyttes samlet
      const G = new Map(); K.forEach((k, i) => { const r = find(i); (G.get(r) || G.set(r, []).get(r)).push(k); }); const oe = [...G.values()].sort((a, b) => b.length - a.length || b.reduce((v, k) => v + V(k), 0) - a.reduce((v, k) => v + V(k), 0)); if (oe.length < 2) break;
      let bedst = null; for (const g of oe.slice(1)) for (const p of g) for (const q of oe[0]) { const v = gab(p, q), l = hypot(...v); if (!bedst || l < bedst.l) bedst = { l, v, g, q }; } if (!bedst || bedst.l > diag * 0.6) break; m = flytDel(m, [...new Set(bedst.g.map((k) => k.src[0]))], bedst.v); if (bedst.l > diag * 0.12) langt.push(`"${bedst.g[0].navn}" hænger i luften ved (${bedst.g[0].lo.map(round).join(", ")}), ${round(bedst.l)} mm fra resten. Flyt den, så den rører naboen.`); noter.push(`"${bedst.g[0].navn}" svævede og er rykket ${round(bedst.l)} mm hen til "${bedst.q.navn}".`);
    }
  } catch { /* kan den ikke bygges, siger kontrollen det */ } return { model: m, noter: noter.slice(0, 12), fjernet, langt: langt.slice(0, 5) };
}
