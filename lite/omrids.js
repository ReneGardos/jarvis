// Bygningernes omrids, også når ydervæggene ikke danner én ren løkke: fritliggende carport, tilbygning midt på en væg, et hul eller en manglende væg.
// Uden det lagde taget sig som ét stort rektangel hen over det hele. Rene funktioner.

const erYder = (w) => w.type === "ext" || (w.type === undefined && (w.thickness || 0) >= 250);
const af = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
/** Nærmeste punkt på linjestykket s = [a, b]: [punkt, t 0–1, afstand]. */
const naer = (p, [a, b]) => { const dx = b[0] - a[0], dy = b[1] - a[1], l = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l)), q = [a[0] + dx * t, a[1] + dy * t]; return [q, t, af(p, q)]; };
const skaer = ([a, b], [c, d]) => { const r = [b[0] - a[0], b[1] - a[1]], s = [d[0] - c[0], d[1] - c[1]], k = r[0] * s[1] - r[1] * s[0]; if (Math.abs(k) < 1e-6) return null; const t = ((c[0] - a[0]) * s[1] - (c[1] - a[1]) * s[0]) / k, u = ((c[0] - a[0]) * r[1] - (c[1] - a[1]) * r[0]) / k; return t > 0 && t < 1 && u > 0 && u < 1 ? [a[0] + r[0] * t, a[1] + r[1] * t] : null; };
export const areal = (P) => P.reduce((s, a, i) => { const b = P[(i + 1) % P.length]; return s + a[0] * b[1] - b[0] * a[1]; }, 0) / 2;

/** Del linjestykker, hvor de mødes, og saml punkter tættere end tol. → { P: punkter, N: [Set af naboer] } */
function graf(S, tol) {
  const P = [], id = (p) => { let i = P.findIndex((q) => af(p, q) <= tol); if (i < 0) i = P.push(p) - 1; return i; };
  for (const s of S) { id(s[0]); id(s[1]); } for (let i = 0; i < S.length; i++) for (let j = i + 1; j < S.length; j++) { const x = skaer(S[i], S[j]); if (x) id(x); }
  const N = P.map(() => new Set());
  for (const s of S) { const paa = P.map((p, i) => [i, ...naer(p, s).slice(1)]).filter((q) => q[2] <= tol).sort((a, b) => a[1] - b[1]); for (let k = 1; k < paa.length; k++) { const a = paa[k - 1][0], b = paa[k][0]; if (a !== b) { N[a].add(b); N[b].add(a); } } }
  return { P, N };
}
/** Fjern blindgyder: en fritstående mur er ikke en bygning. */
const beskaer = ({ P, N }) => { const n = N.map((s) => new Set(s)); let igen = true; while (igen) { igen = false; n.forEach((s, i) => { if (s.size === 1) { const [j] = s; s.clear(); n[j].delete(i); igen = true; } }); } return { P, N: n }; };

/** Yderste omrids af hver sammenhængende del. */
function yderkanter({ P, N }) {
  const set = new Set(), ud = [];
  for (let i = 0; i < P.length; i++) {
    if (set.has(i) || !N[i].size) continue; const del = [], ko = [i]; set.add(i); while (ko.length) { const a = ko.pop(); del.push(a); for (const b of N[a]) if (!set.has(b)) { set.add(b); ko.push(b); } }
    // gå rundt langs ydersiden: start nederst til venstre, og drej altid mest muligt til højre
    const start = del.reduce((a, b) => (P[b][1] < P[a][1] - 1e-6 || (Math.abs(P[b][1] - P[a][1]) < 1e-6 && P[b][0] < P[a][0]) ? b : a)), v = (a, b) => Math.atan2(P[b][1] - P[a][1], P[b][0] - P[a][0]), T = Math.PI * 2;
    let a = start, ind = -Math.PI, L = []; for (let vagt = 0; vagt < del.length * 4 + 8; vagt++) { const b = [...N[a]].map((q) => [q, ((v(a, q) - ind) % T + T) % T || T]).sort((x, y) => x[1] - y[1])[0][0]; L.push(a); ind = v(b, a); a = b; if (a === start && L.length > 1) break; }
    ud.push(L.map((q) => P[q]));
  }
  return ud;
}
const enkel = (Q) => { let P = Q, igen = true; while (igen && P.length > 3) { igen = false; for (let i = 0; i < P.length; i++) { const a = P[(i + P.length - 1) % P.length], b = P[i], c = P[(i + 1) % P.length], k = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]); if (Math.abs(k) < 0.004 * af(a, b) * af(b, c)) { P = P.filter((_, z) => z !== i); igen = true; break; } } } return P; };

/**
 * Omridset af hver bygning i modellen, mod uret, i mm. Løse vægender op til `hul` mm fra en anden væg lukkes, og mangler der én væg (eller et hjørne), sættes den i tankerne.
 * → [[[x, y], …], …] største først; tom liste, når der ingen bygning er.
 */
export function omrids(m, { hul = 1500, tol = 40 } = {}) {
  const S = (m?.walls || []).filter(erYder).map((w) => [[w.x1, w.y1], [w.x2, w.y2]]).filter((s) => af(...s) > 50); if (S.length < 3) return [];
  let G = graf(S, tol); const loese = () => G.N.map((s, i) => (s.size === 1 ? i : -1)).filter((i) => i >= 0), kant = (a, b) => { S.push([a, b]); G = graf(S, tol); };
  // 1) små huller: den løse ende forlænges til nærmeste væg
  for (let vagt = 0, sprunget = new Set(); vagt < 24; vagt++) {
    const i = loese().find((q) => !sprunget.has(G.P[q].map(Math.round).join())); if (i == null) break; const p = G.P[i], j = [...G.N[i]][0]; sprunget.add(p.map(Math.round).join());
    const m2 = [...loese().filter((q) => q !== i && q !== j).map((q) => [G.P[q], af(p, G.P[q]) * 0.7]), ...S.filter((s) => naer(p, s)[2] > tol).map((s) => { const [q, , d] = naer(p, s); return [q, d]; })].filter((q) => q[1] <= hul).sort((a, b) => a[1] - b[1])[0]; if (m2) kant(p, m2[0]);
  }
  // 2) en hel væg mangler: de to løse ender i samme del forbindes lige eller om hjørnet, så mest muligt af huset er med
  for (let vagt = 0; vagt < 4; vagt++) {
    const L = loese(), del = (a) => { const s = new Set([a]), k = [a]; while (k.length) for (const b of G.N[k.pop()]) if (!s.has(b)) { s.add(b); k.push(b); } return s; }; let par = null; for (const a of L) { const d = del(a); if (d.size < 4) continue; const b = L.find((q) => q !== a && d.has(q)); if (b != null) { par = [a, b]; break; } } if (!par) break;
    const [p, q] = par.map((i) => G.P[i]); if (Math.abs(p[0] - q[0]) < 60 || Math.abs(p[1] - q[1]) < 60) { kant(p, q); continue; }
    // hjørnet ligger i forlængelse af den ene væg
    const ret = (i) => { const j = [...G.N[i]][0], d = [G.P[i][0] - G.P[j][0], G.P[i][1] - G.P[j][1]]; return Math.abs(d[0]) > Math.abs(d[1]) ? 0 : 1; }, h = ret(par[0]) === 0 ? [q[0], p[1]] : [p[0], q[1]]; S.push([p, h]); kant(h, q);
  }
  return yderkanter(beskaer(G)).map(enkel).filter((P) => P.length > 2 && Math.abs(areal(P)) > 2e6).map((P) => (areal(P) < 0 ? [...P].reverse() : P)).sort((a, b) => areal(b) - areal(a));
}
/** En model pr. bygning med rene ydervægge, så hver får sit eget tag og sit eget gulv. null, når omridset ikke kan findes. */
export function bygninger(m) {
  const O = omrids(m); if (!O.length) return null; const Y = m.walls.filter(erYder);
  return O.map((P, i) => ({ ...m, annex: undefined, roofParts: i ? undefined : m.roofParts, roof: i && m.roof?.ridgeAxis ? { ...m.roof, ridgeAxis: undefined } : m.roof, walls: P.map((a, k) => { const b = P[(k + 1) % P.length], c = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], w = Y.map((q) => [q, naer(c, [[q.x1, q.y1], [q.x2, q.y2]])[2]]).sort((x, y) => x[1] - y[1])[0][0]; return { x1: a[0], y1: a[1], x2: b[0], y2: b[1], type: "ext", thickness: w.thickness || 300, openings: [] }; }) }));
}
