// Jarvis Labs – optimering. Bygger og regner alle kandidater med rigtige størrelser og finder den letteste, der opfylder hvert krav.
// Kun de mål, brugeren har sluppet fri, ændres. Priser er ikke med, fordi de ikke kendes.
import { byg, rensParam, SKABELONER } from "./lab-modeller.js";
import { adskil, kollisioner } from "./lab-skil.js";
const TRAE = [95, 120, 145, 170, 195, 220], alle = (type, k) => { const q = SKABELONER[type].param.find((x) => x.k === k); return Object.keys(q.valg); };
/** Mål, der giver mening at lade Jarvis vælge, og de størrelser der prøves. */
export const FRIE = {
  gearkasse: { hjul: 0, hus: 0, z1: [17, 19, 21, 25, 30] }, planetgear: { hjul: 0, hus: 0, m: [0, 1, 1.25, 1.5, 2, 2.5, 3] }, bjaelke: { profil: 0, mat: 0 }, spaer: { mat: 0, ho: TRAE, hu: TRAE, hd: [70, 95, 120] },
  loeftebuk: { profil: 0, rb: [60, 80, 100, 120, 140], fod: [1000, 1200, 1400, 1700, 2000] }, konsol: { mat: 0, t: [4, 5, 6, 8, 10, 12, 15, 20, 25, 30, 40], h: [80, 100, 120, 140, 170, 200, 250] },
};
export const kanOptimeres = (type) => !!FRIE[type];
export function* kandidater(type, base, frie) { const F = frie.filter((k) => FRIE[type]?.[k] !== undefined), N = F.map((k) => { const l = FRIE[type][k] || alle(type, k), nu = base[k]; return l.map(String).includes(String(nu)) ? l : [nu, ...l]; }); const rek = function* (i, p) { if (i === F.length) return yield p; for (const v of N[i]) yield* rek(i + 1, { ...p, [F[i]]: v }); }; yield* rek(0, { ...base }); }
const vurder = (type, param) => { const s = byg(type, param), U = s.regn.filter((k) => k.udnyt != null), v = U.sort((a, b) => b.udnyt - a.udnyt)[0]; return { param: rensParam(type, param), masse: s.masse, udnyt: v?.udnyt ?? null, svag: v?.navn || "", ok: s.regn.every((k) => k.ok !== false) && !!U.length }; };
/** Prøver alle. frem(0–1). → { proevet, umulige, nu, bedste (letteste gyldige, kollision og samling prøvet), top, punkter } */
export function optimer(type, base, frie, frem = null) {
  if (!FRIE[type]) throw new Error("Denne type har ingen styrkekrav at optimere efter."); const K = [...kandidater(type, base, frie)]; if (!frie.length) throw new Error("Vælg mindst ét mål, Jarvis må ændre."); const ud = []; let umulige = 0; const nu = vurder(type, base);
  K.forEach((p, i) => { try { ud.push(vurder(type, p)); } catch { umulige++; } if (i % 4 === 0) frem?.(i / K.length); });
  const top = ud.filter((x) => x.ok).sort((a, b) => a.masse - b.masse), god = []; for (const x of top) { if (god.length >= 5) break; if (god.some((g) => Math.abs(g.masse - x.masse) < 1e-6)) continue; const s = byg(type, x.param); if (kollisioner(s).length || (s.komp.length > 1 && adskil(s).laast.length)) continue; god.push(x); }
  return { proevet: ud.length, umulige, nu, bedste: god[0] || null, top: god, punkter: ud.map((x) => ({ m: x.masse, u: x.udnyt, ok: x.ok })) };
}
