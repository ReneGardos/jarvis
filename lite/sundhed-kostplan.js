// Health & Performance – madplanen. Vælger opskrifter efter brugerens ønsker og regner grammene ud, så dagens mål passer.
// Faste regler, ingen AI: samme profil og samme frø giver samme plan.
import { afvist, alleMad, naering } from "./sundhed-mad.js";
import { BYT, BYT_G, OPSKRIFTER } from "./sundhed-opskrifter.js";
import { af, DAGE, dagsmaal, dagstype, gange, laeg, NUL, plusDage } from "./sundhed-regn.js";

export const MAALTID = { m: "Morgenmad", f: "Frokost", a: "Aftensmad", s: "Mellemmåltid" };
const FORDEL = { 3: [["m", 0.27], ["f", 0.33], ["a", 0.4]], 4: [["m", 0.24], ["f", 0.29], ["s", 0.13], ["a", 0.34]], 5: [["m", 0.22], ["s", 0.11], ["f", 0.26], ["s", 0.12], ["a", 0.29]], 6: [["m", 0.2], ["s", 0.1], ["f", 0.24], ["s", 0.1], ["a", 0.26], ["s", 0.1]] };
const rng = (f) => { let s = (f >>> 0) || 1; return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; }; };
export const opskrifterAf = (H = []) => [...OPSKRIFTER, ...af(H, "opskrift")];
export const delN = (dele, M) => laeg(dele.map(([k, g]) => (M[k] ? naering(M[k], g) : NUL)));
export const delPris = (dele, M) => dele.reduce((a, [k, g]) => a + (M[k]?.pris || 0) * g / 1000, 0);
/** Opskriften, som brugeren kan spise den: uønskede varer byttes. null = kan ikke lade sig gøre. */
export function tilpas(o, p, M) {
  const byttet = []; const dele = [];
  for (const [k, g] of o.dele) { if (!M[k]) return null; const nej = afvist(M[k], p); if (!nej) { dele.push([k, g]); continue; }
    const ny = (BYT[k] || []).find((b) => M[b] && !afvist(M[b], p) && !o.dele.some(([x]) => x === b)); if (!ny) { if (g <= 40 || g * M[k].n[0] / 100 < 45) { byttet.push(`uden ${M[k].navn.toLowerCase()}`); continue; } return null; }
    dele.push([ny, Math.round(g * (BYT_G[`${k}>${ny}`] || 1))]); byttet.push(`${M[ny].navn} i stedet for ${M[k].navn.toLowerCase()}`); }
  return dele.length ? { ...o, dele, byttet } : null;
}
const rolle = (f) => (f.m.includes("p") ? "p" : f.m.includes("k") ? "k" : f.m.includes("f") ? "f" : "x");
/** Runder til mål, man kan veje: 5 g, dog hele æg og 1 g ved små mængder. */
const paent = (k, g, M) => (k === "aeg" ? Math.max(1, Math.round(g / 58)) * 58 : g < 12 ? Math.max(2, Math.round(g)) : Math.round(g / 5) * 5);
/** Skaler dagens måltider, så kcal, protein, kulhydrat og fedt rammer målet. Hver rolle må kun ændres inden for rimelige grænser. */
export function skaler(maaltider, maal, M) {
  const fak = maaltider.map(() => ({ p: 1, k: 1, f: 1, x: 1 })), and = maaltider.map((x) => x.andel);
  const n0 = maaltider.map((x) => { const r = { p: [...NUL], k: [...NUL], f: [...NUL], x: [...NUL] }; for (const [k, g] of x.dele) { const ro = rolle(M[k]); r[ro] = laeg([r[ro], naering(M[k], g)]); } return r; });
  const sum = (i) => laeg(["p", "k", "f", "x"].map((r) => gange(n0[i][r], fak[i][r]))), pris = () => { const S = maaltider.map((_, i) => sum(i)), t = laeg(S), e = (v, m) => (m ? (v - m) / m : 0); return 6 * e(t[0], maal.kcal) ** 2 + 5 * Math.min(0, e(t[1], maal.protein)) ** 2 * 1.6 + 1.2 * Math.max(0, e(t[1], maal.protein)) ** 2 + 1.5 * e(t[3], maal.fedt) ** 2 + e(t[2], maal.kulhydrat) ** 2 + 0.5 * S.reduce((a, s, i) => a + (s[0] / maal.kcal - and[i]) ** 2, 0) * 3 + 0.02 * fak.reduce((a, f) => a + (f.p - 1) ** 2 + (f.k - 1) ** 2 + (f.f - 1) ** 2, 0); };
  // Så meget kan man spise af én ting i ét måltid
  const top = maaltider.map((x) => { const o = { p: 1.9, k: 2.2, f: 2.2, x: 1.4 }; for (const [k, g] of x.dele) { const r = rolle(M[k]), c = LOFT[k]; if (c) o[r] = Math.min(o[r], Math.max(1, c / g)); } return o; });
  let b = pris(); for (const trin of [0.2, 0.1, 0.05, 0.02]) for (let r = 0; r < 14; r++) { let aendret = false; for (const f of fak) for (const k of ["p", "k", "f", "x"]) for (const d of [trin, -trin]) { const g = f[k], v = Math.max(k === "x" ? 0.8 : k === "p" ? 0.7 : 0.5, Math.min(top[fak.indexOf(f)][k], g + d)); if (v === g) continue; f[k] = v; const c = pris(); if (c < b - 1e-9) { b = c; aendret = true; } else f[k] = g; } if (!aendret) break; }
  return maaltider.map((x, i) => ({ ...x, dele: x.dele.map(([k, g]) => [k, paent(k, g * fak[i][rolle(M[k])], M)]) }));
}
const LOFT = { kartofler: 550, bagekartoffel: 380, havregryn: 130, ris: 150, brunris: 150, pasta: 160, fuldkornspasta: 160, bulgur: 140, nudler: 150, banan: 240, rugbroed: 200, fuldkornsbroed: 180, bolle: 210, tortilla: 248, skyr: 450, aeg: 290, whey: 45, planteprotein: 45 };
const smag = (H) => { const o = {}; for (const v of af(H, "vurdering")) o[v.opskrift] = v.svar === "god" ? 1 : -1; for (const x of (H.find((y) => y.id === "fav")?.ids || [])) o[x] = 1; return o; };
/** De opskrifter, der passer til et måltid, bedste først. */
export function kandidater(type, p, H, M, { hurtig = false, madpakke = false, brugt = {} } = {}) {
  const S = smag(H), tid = type === "a" ? (p.kogetid || 45) : type === "f" ? Math.min(p.kogetid || 30, 30) : 15;
  return opskrifterAf(H).filter((o) => o.t.includes(type) && S[o.id] !== -1).map((o) => tilpas(o, p, M)).filter(Boolean).filter((o) => o.min <= (hurtig ? Math.min(25, tid) : tid) + (type === "a" ? 5 : 0))
    .map((o) => ({ o, point: (S[o.id] || 0) * 1.2 + (madpakke && o.tag.includes("madpakke") ? 0.8 : 0) - (brugt[o.id] || 0) * 1.6 - Math.min(1.2, o.byttet.length * 0.6) - (p.budget ? delPris(o.dele, M) / 60 : 0) })).sort((a, b) => b.point - a.point);
}
/** Én dag. opt.laas = måltider, der skal blive stående. */
export function lavDag(p, d, H = [], { frø = 1, brugt = {}, M = alleMad(H), igen = null } = {}) {
  const maal = dagsmaal(p, d); if (!maal) return null; const r = rng(frø * 31 + d * 7 + 3), t = dagstype(p, d), fordel = FORDEL[Math.max(3, Math.min(6, +p.maaltider || 4))], idag = {}, valgt = [];
  for (const [type, andel] of fordel) {
    let o; if (type === "a" && igen) o = igen; else { const k = kandidater(type, p, H, M, { hurtig: t.traener && type === "a", madpakke: type === "f" && d < 5, brugt: { ...brugt, ...Object.fromEntries(Object.keys(idag).map((x) => [x, 9])) } }).map((x) => ({ ...x, point: x.point + r() * 0.9 })).sort((a, b) => b.point - a.point)[0]; if (!k) return { fejl: `Ingen opskrifter til ${MAALTID[type].toLowerCase()} passer til dine ønsker. Fjern et fravalg, eller lav din egen opskrift.` }; o = k.o; }
    idag[o.id] = 1; valgt.push({ type, andel, opskrift: o.id, navn: o.navn, dele: o.dele, byttet: o.byttet || [] });
  }
  // Bliver portionerne urealistisk store, kommer der hellere et mellemmåltid mere på dagen
  let ud = skaler(valgt, maal, M); for (let q = 0; q < 2 && laeg(ud.map((m) => delN(m.dele, M)))[0] < maal.kcal * 0.94; q++) { const o = kandidater("s", p, H, M, { brugt }).map((x) => x.o).find((x) => !idag[x.id]); if (!o) break; idag[o.id] = 1; valgt.splice(-1, 0, { type: "s", andel: 0.12, opskrift: o.id, navn: o.navn, dele: o.dele, byttet: o.byttet, ekstra: true }); const sum = valgt.reduce((a, m) => a + m.andel, 0); ud = skaler(valgt.map((m) => ({ ...m, andel: m.andel / sum })), maal, M); }
  return { d, dag: DAGE[d], traener: t.traener, haard: t.haard, maal, maaltider: ud };
}
export const dagN = (dag, M) => laeg(dag.maaltider.map((m) => delN(m.dele, M)));
export const ugePris = (plan, M) => plan.dage.reduce((a, d) => a + d.maaltider.reduce((b, m) => b + delPris(m.dele, M), 0), 0);
/** Hele ugen: aftensmad i portioner to dage i træk, når opskriften egner sig, og variation ellers. Holder budgettet, hvis det kan lade sig gøre. */
export function lavUge(p, H = [], { uge, frø = 1 } = {}) {
  const M = alleMad(H); let bedst = null;
  for (let f = 0; f < (p.budget ? 7 : 1); f++) {
    const brugt = {}, dage = []; let rest = null, fejl = "";
    for (let d = 0; d < 7; d++) { const x = lavDag(p, d, H, { frø: frø + f * 101, brugt, M, igen: rest }); if (!x) return null; if (x.fejl) { fejl = x.fejl; break; } for (const m of x.maaltider) brugt[m.opskrift] = (brugt[m.opskrift] || 0) + 1; const a = x.maaltider.find((m) => m.type === "a"), o = opskrifterAf(H).find((y) => y.id === a.opskrift); if (rest) { a.rest = true; rest = null; } else if (o?.tag.includes("gryde") && d % 2 === 0 && d < 6) rest = { ...tilpas(o, p, M) }; dage.push(x); }
    if (fejl) return { fejl }; const plan = { id: "kostplan", slags: "kostplan", uge, frø: frø + f * 101, dage }; plan.pris = Math.round(ugePris(plan, M)); if (!bedst || plan.pris < bedst.pris) bedst = plan; if (!p.budget || plan.pris <= p.budget) break;
  }
  if (p.budget && bedst.pris > p.budget) bedst.note = `Planen koster ca. ${bedst.pris} kr. Det er over dit budget på ${p.budget} kr.`; return bedst;
}
/** Skift et måltid ud. Uden `til` vælges det næste bedste. Resten af dagen regnes om. Ren funktion. */
export function skift(plan, d, i, p, H = [], til = null) {
  const M = alleMad(H), dag = plan.dage[d], nu = dag.maaltider[i], paaDagen = new Set(dag.maaltider.map((m) => m.opskrift)), k = kandidater(nu.type, p, H, M).map((x) => x.o), afvistFoer = [...(nu.set || []), nu.opskrift];
  const o = til ? k.find((x) => x.id === til) : k.find((x) => !paaDagen.has(x.id) && !afvistFoer.includes(x.id)) || k.find((x) => x.id !== nu.opskrift); if (!o) return null;
  const m = dag.maaltider.map((x, j) => (j === i ? { type: nu.type, andel: nu.andel, opskrift: o.id, navn: o.navn, dele: o.dele, byttet: o.byttet, set: afvistFoer.slice(-8) } : { ...x, dele: tilpas(opskrifterAf(H).find((y) => y.id === x.opskrift) || x, p, M)?.dele || x.dele }));
  const dage = plan.dage.map((x, j) => (j === d ? { ...x, maaltider: skaler(m, x.maal, M) } : x)); return { ...plan, dage, pris: Math.round(ugePris({ dage }, M)) };
}
/** Flyt et måltid til en anden dag: de to dages måltider af samme slags bytter plads, og begge dage regnes om. */
export function flyt(plan, fra, i, til, p, H = []) {
  const M = alleMad(H), a = plan.dage[fra], m = a?.maaltider[i], b = plan.dage[til], j = b?.maaltider.findIndex((x) => x.type === m?.type); if (!m || j < 0 || fra === til) return plan;
  const saet = (dag, k, x) => ({ ...dag, maaltider: skaler(dag.maaltider.map((y, q) => (q === k ? { ...x, andel: y.andel } : y)), dag.maal, M) }); const dage = plan.dage.map((x, q) => (q === fra ? saet(a, i, b.maaltider[j]) : q === til ? saet(b, j, m) : x)); return { ...plan, dage, pris: Math.round(ugePris({ dage }, M)) };
}
/** Indkøbslisten for ugen, samlet pr. vare og sorteret efter afdeling. fra/til = ugedage. */
export function indkoeb(plan, H = [], { fra = 0, til = 6, hjemme = [] } = {}) {
  const M = alleMad(H), s = {}; for (const d of plan.dage) if (d.d >= fra && d.d <= til) for (const m of d.maaltider) for (const [k, g] of m.dele) s[k] = (s[k] || 0) + g;
  return Object.entries(s).filter(([k]) => M[k] && !hjemme.includes(k)).map(([k, g]) => ({ key: k, navn: M[k].navn, kat: M[k].kat, g: g > 100 ? Math.ceil(g / 10) * 10 : g, stk: M[k].stk && M[k].stk >= 50 && ["Frugt og grønt", "Mejeri og æg"].includes(M[k].kat) ? Math.ceil(g / M[k].stk) : null, pris: Math.round((M[k].pris || 0) * g / 100) / 10, ok: false })).sort((a, b) => a.kat.localeCompare(b.kat, "da") || a.navn.localeCompare(b.navn, "da"));
}
export const datoFor = (plan, d) => plusDage(plan.uge, d);
export const maengde = (k, g, M) => (k === "aeg" ? `${Math.round(g / 58)} stk.` : `${g} g`);
/** Det, der kan bruges i stedet for en vare, man mangler. */
export const alternativer = (k, p, H = []) => { const M = alleMad(H); return [...new Set([...(BYT[k] || []), ...Object.keys(BYT).filter((x) => BYT[x].includes(k)), ...Object.values(M).filter((f) => f.kat === M[k]?.kat && f.key !== k && Math.abs(f.n[1] - M[k].n[1]) < 5 && Math.abs(f.n[0] - M[k].n[0]) < 60).map((f) => f.key)])].filter((x) => M[x] && !afvist(M[x], p || {})).slice(0, 5).map((x) => M[x]); };
