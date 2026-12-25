// Greb og mål, man kan røre ved: stræk og drej møbler, gør døre og vinduer bredere, og skriv en præcis afstand direkte på tegningen.
// Rene funktioner (ingen DOM) – fælles for Plan (2D) og 3D. Alle returnerer en ny tegning { m, … } eller { fejl }. Mål i mm; nord = større y.
import { CATALOG } from "./cad-items.js";
import { validateModel } from "./cad.js";
import { detectRooms } from "./cad-plan.js";
import { LAG, afstande, boks, firkant, flytVaeg, fri, lodret, moebelHjoerner, tykkelse, vaegMaal } from "./cad-drop.js";

const clone = (m) => JSON.parse(JSON.stringify(m)), cm = (v) => `${Math.round(v / 10)} cm`;
const FINDES = { fejl: "Det findes ikke længere på tegningen." };
const find = (m, id) => (m.items || []).find((t) => t.id === id);
const ret = (m, id, patch) => { const n = clone(m); Object.assign(find(n, id), patch); return n; };
const akse = (w) => { const L = Math.hypot(w.x2 - w.x1, w.y2 - w.y1) || 1; return { L, ux: (w.x2 - w.x1) / L, uy: (w.y2 - w.y1) / L }; };
const RET = { n: [0, 1], s: [0, -1], e: [1, 0], w: [-1, 0] }, MODSAT = { n: "s", s: "n", e: "w", w: "e" };

/** "243" → 2430 mm, "2,4" eller "2,4 m" → 2400 mm, "900 mm" → 900. null, hvis det ikke er et mål. Uden enhed: cm (kommatal under 20 er meter). */
export function laesMaal(t) {
  const q = String(t ?? "").trim().toLowerCase().match(/^(\d+(?:[.,]\d+)?)\s*(mm|cm|m)?$/); if (!q) return null;
  const v = +q[1].replace(",", "."), e = q[2] || (/[.,]/.test(q[1]) && v < 20 ? "m" : "cm"); return Math.round(v * { mm: 1, cm: 10, m: 1000 }[e]);
}

// ---------------- Møbler ----------------
/** Aftryk, mål og status for et møbel, som det står i m – samme form som forhaandsvis i cad-drop.js. */
export function moebelVisning(m, id) { const t = find(m, id); if (!t) return FINDES; return { slags: "moebel", m, hjoerner: moebelHjoerner(t), maal: afstande(m, boks(t), id), status: fri(m, t.type, { x: t.x, y: t.y, rot: t.rot || 0 }, id, t).x === t.x && !optaget(m, t) ? "ok" : "optaget" }; }
function optaget(m, t) { const s = { x: t.x, y: t.y, rot: t.rot || 0 }; return fri(m, t.type, s, t.id, t) !== s; }
/**
 * Træk i et af de forreste hjørner (hj = 1: højre set fra ryggen, −1: venstre). Det modsatte hjørne bagtil bliver stående.
 * Bredde og dybde går i trin på 5 cm, og kanten griber fat i en væg eller et møbel, der er under 12 cm væk.
 */
export function straekMoebel(m, id, hj, [px, py]) {
  const t = find(m, id); if (!t) return FINDES; const a = ((t.rot || 0) * Math.PI) / 180, u = [Math.cos(a), Math.sin(a)], f = [Math.sin(a), -Math.cos(a)];   // u: langs bredden, f: fremad
  const fast = [t.x - (u[0] * hj * t.w) / 2 - (f[0] * t.d) / 2, t.y - (u[1] * hj * t.w) / 2 - (f[1] * t.d) / 2], v = [px - fast[0], py - fast[1]], trin = (ny, gl) => (Math.abs(ny - gl) < 40 ? gl : Math.max(100, Math.min(8000, Math.round(ny / 50) * 50)));
  let w = trin((v[0] * u[0] + v[1] * u[1]) * hj, t.w), d = trin(v[0] * f[0] + v[1] * f[1], t.d);
  const byg = () => ({ w, d, x: Math.round(fast[0] + (u[0] * hj * w) / 2 + (f[0] * d) / 2), y: Math.round(fast[1] + (u[1] * hj * w) / 2 + (f[1] * d) / 2) });
  if ((t.rot || 0) % 90 === 0) for (const [led, r] of [["w", [u[0] * hj, u[1] * hj]], ["d", f]]) { if ((led === "w" ? w : d) === t[led]) continue; const side = Object.keys(RET).find((s) => Math.hypot(RET[s][0] - r[0], RET[s][1] - r[1]) < 0.1), kant = boks({ ...t, ...byg() });
    const q = afstande(m, kant, id, 0).find((x) => x.side === side); if (q && q.mm < 120) { const plus = q.mm - (q.mod === "væg" ? 20 : 0); if (led === "w") w += plus; else d += plus; } }
  return { m: ret(m, id, byg()), w, d, tekst: `${cm(w)} × ${cm(d)}` };
}
/** Drej møblet frit: trin på 15°, og det griber fat i de rette vinkler. Trapper drejes kun 90° ad gangen. */
export function drejTil(m, id, grader) { const t = find(m, id); if (!t) return FINDES; const g = ((grader % 360) + 360) % 360, lige = Math.round(g / 90) * 90, rot = (t.type === "trappe" || Math.abs(g - lige) <= 10 ? lige : Math.round(g / 15) * 15) % 360; return { m: ret(m, id, { rot }), rot, tekst: `${rot}°` }; }
/** Drej 90° fra den vinkel, møblet står i. */
export const drej90 = (m, id) => { const t = find(m, id); return t ? { m: ret(m, id, { rot: ((t.rot || 0) + 90) % 360 }) } : FINDES; };
/** Endnu et magen til, ved siden af (nærmeste frie plads). { m, id, tekst } */
export function kopier(m, id) {
  const t = find(m, id); if (!t) return FINDES; const a = ((t.rot || 0) * Math.PI) / 180, ved = boks(t), c = CATALOG[t.type], navn = c?.navn || t.type;
  const W = m.walls || [], bud = [1, -1].map((s) => ({ x: Math.round(t.x + Math.cos(a) * s * (t.w + 50)), y: Math.round(t.y + Math.sin(a) * s * (t.w + 50)), rot: t.rot || 0 }));
  const gennem = (q) => { const b = boks({ ...t, ...q }), u = [Math.min(b[0], ved[0]), Math.min(b[1], ved[1]), Math.max(b[2], ved[2]), Math.max(b[3], ved[3])]; return W.some((w) => { const x = [Math.min(w.x1, w.x2), Math.max(w.x1, w.x2)], y = [Math.min(w.y1, w.y2), Math.max(w.y1, w.y2)]; return x[0] < u[2] - 30 && x[1] > u[0] + 30 && y[0] < u[3] - 30 && y[1] > u[1] + 30; }); };
  let s = bud.find((q) => !gennem(q) && (LAG.test(t.type) || !optaget(m, { ...t, ...q, id: null }))); if (!s) s = fri(m, t.type, { x: t.x, y: t.y, rot: t.rot || 0 }, null, t); if (s.ovenI) return { fejl: `Der er ikke plads til en ${navn.toLowerCase()} mere her.` };
  const n = clone(m), ny = Math.random().toString(36).slice(2, 9); n.items.push({ ...find(n, id), id: ny, x: s.x, y: s.y }); return { m: n, id: ny, tekst: `${navn} kopieret.` };
}
/** Sæt den frie afstand til en side ("n" | "s" | "e" | "w") til præcis mm ved at flytte møblet. */
export function saetAfstand(m, id, side, mm) {
  const t = find(m, id); if (!t) return FINDES; const A = afstande(m, boks(t), id, 0), q = A.find((x) => x.side === side); if (!q || typeof mm !== "number" || !(mm >= 0)) return { fejl: "Skriv afstanden i cm, fx 120." };
  const d = q.mm - mm, bag = A.find((x) => x.side === MODSAT[side]); if (d < 0 && (bag ? bag.mm : 0) + d < -1) return { fejl: `Så langt er der ikke plads til. Højst ${cm(q.mm + (bag ? bag.mm : 0))}.` };
  return { m: ret(m, id, { x: Math.round(t.x + RET[side][0] * d), y: Math.round(t.y + RET[side][1] * d) }), tekst: `${cm(mm)} til ${q.mod === "væg" ? "væggen" : q.mod}.` };
}

// ---------------- Døre og vinduer ----------------
/** Aftryk og mål for en åbning. maal[0] er mod væggens start, maal[1] mod dens ende. */
export function aabningVisning(m, i, j) { const w = m.walls?.[i], o = w?.openings?.[j]; if (!o) return FINDES; const { ux, uy } = akse(w); return { slags: "aabning", m, w, o, hjoerner: firkant(w.x1 + ux * o.pos, w.y1 + uy * o.pos, ux, uy, o.width, tykkelse(w) + 60), maal: vaegMaal(w, o.pos, o.width, j), status: "ok" }; }
const fritStykke = (w, j) => { const { L } = akse(w), o = w.openings[j]; let lo = 120, hi = L - 120; w.openings.forEach((q, k) => { if (k === j) return; if (q.pos < o.pos) lo = Math.max(lo, q.pos + q.width / 2 + 150); else hi = Math.min(hi, q.pos - q.width / 2 - 150); }); return [Math.min(lo, o.pos - o.width / 2), Math.max(hi, o.pos + o.width / 2)]; };
/** Træk i den ene kant (ende = −1: mod væggens start, 1: mod slutningen). Den anden kant bliver stående. Mindst 40 cm, trin på 5 cm. */
export function straekAabning(m, i, j, ende, [px, py]) {
  const w = m.walls?.[i], o = w?.openings?.[j]; if (!o) return FINDES; const { ux, uy } = akse(w), [lo, hi] = fritStykke(w, j), t = (px - w.x1) * ux + (py - w.y1) * uy, fast = o.pos - (ende * o.width) / 2;
  const plads = ende > 0 ? hi - fast : fast - lo, bredde = Math.max(400, Math.min(plads, Math.round(((t - fast) * ende) / 50) * 50)), n = clone(m); Object.assign(n.walls[i].openings[j], { width: Math.round(bredde), pos: Math.round(fast + (ende * bredde) / 2) }); return { m: n, bredde: Math.round(bredde), tekst: `${o.type === "door" ? "Dør" : "Vindue"} ${cm(bredde)}` };
}
/** Sæt afstanden fra åbningen til hjørnet eller den næste åbning (ende som ovenfor) til præcis mm. */
export function saetAabningAfstand(m, i, j, ende, mm) {
  const w = m.walls?.[i], o = w?.openings?.[j]; if (!o) return FINDES; const { L } = akse(w); let kant = ende < 0 ? 0 : L; w.openings.forEach((q, k) => { if (k !== j && Math.sign(q.pos - o.pos) === ende) kant = ende < 0 ? Math.max(kant, q.pos + q.width / 2) : Math.min(kant, q.pos - q.width / 2); });
  const pos = kant - ende * (mm + o.width / 2), [lo, hi] = fritStykke(w, j); if (!(mm >= 0) || pos - o.width / 2 < lo - 1 || pos + o.width / 2 > hi + 1) return { fejl: "Det er der ikke plads til på væggen." };
  const n = clone(m); n.walls[i].openings[j].pos = Math.round(pos); return { m: n, tekst: `${cm(mm)} til ${kant === 0 || kant === L ? "hjørnet" : "den næste åbning"}.` };
}

// ---------------- Vægge og rum ----------------
/** Aftryk af en lige væg og den frie afstand til hver side (fra vægflade til vægflade, målt ved væggens midte). */
export function vaegVisning(m, i) {
  const w = m.walls?.[i]; if (!w) return FINDES; const { L, ux, uy } = akse(w), v = lodret(w), t = tykkelse(w) / 2, x = (w.x1 + w.x2) / 2, y = (w.y1 + w.y2) / 2, rent = { walls: m.walls.filter((_, k) => k !== i) };
  let maal = []; for (const f of [0.5, 0.25, 0.75, 0.1, 0.9]) { const c = [w.x1 + (w.x2 - w.x1) * f, w.y1 + (w.y2 - w.y1) * f]; maal = afstande(rent, v ? [c[0] - t, c[1], c[0] + t, c[1]] : [c[0], c[1] - t, c[0], c[1] + t]).filter((q) => (v ? "ew" : "ns").includes(q.side)); if (maal.length === 2 || (maal.length && w.type !== "int")) break; }
  return { slags: "vaeg", m, w, hjoerner: firkant(x, y, ux, uy, L, t * 2), maal, status: "ok" };
}
/** Flyt væggen, så der er præcis mm til væggen på den side. */
export function saetVaegAfstand(m, i, side, mm) {
  const w = m.walls?.[i], q = vaegVisning(m, i).maal?.find((x) => x.side === side); if (!w || !q || !(mm > 0)) return { fejl: "Skriv afstanden i cm, fx 360." };
  const d = q.mm - mm, r = flytVaeg(m, i, [w.x1 + RET[side][0] * d, w.y1 + RET[side][1] * d], { trin: 1 }); if (r.fejl) return r; if (Math.abs(Math.abs(r.d) - Math.abs(d)) > 1) return { fejl: "Så langt kan væggen ikke flyttes – der skal være mindst 90 cm til den næste væg." }; return r;
}
const RUM = new WeakMap();   // rummene regnes kun ud igen, når vægge eller navne er ændret (kameraet spørger ved hvert billede)
const rumAf = (m) => { const g = RUM.get(m.walls); if (g?.labels === m.labels) return g.rum; const rum = detectRooms(m, 100); RUM.set(m.walls, { labels: m.labels, rum }); return rum; };
/** Rummet omkring et punkt: { navn, areal, x: { lo, hi, a, b }, y: { … } } – lo/hi er vægflader, a/b væggenes numre. null uden for huset. */
export function rumVed(m, [px, py]) {
  const ud = {}; for (const [k, T, p, t] of [["x", "y", px, py], ["y", "x", py, px]]) { let lo = -Infinity, hi = Infinity, a = -1, b = -1;
    (m.walls || []).forEach((w, i) => { if (Math.abs(w[k + 1] - w[k + 2]) > 5) return; if (t < Math.min(w[T + 1], w[T + 2]) - 1 || t > Math.max(w[T + 1], w[T + 2]) + 1) return; const h = tykkelse(w) / 2, c = w[k + 1]; if (c <= p && c + h > lo) { lo = c + h; a = i; } if (c > p && c - h < hi) { hi = c - h; b = i; } });
    if (a < 0 || b < 0 || hi - lo < 300) return null; ud[k] = { lo, hi, a, b }; }
  const rum = rumAf(m), i2 = (z, k) => px >= z.x0 - k && px <= z.x1 + k && py >= z.y0 - k && py <= z.y1 + k, r = rum.find((q) => (q.rects || []).some((z) => i2(z, 100))) || rum.find((q) => i2(q.bbox, 0)); if (!r) return null;
  return { navn: r.name || "Rum", areal: r.area, ...ud };
}
/** Gør rummet præcis mm bredt (led "x") eller dybt (led "y") ved at flytte en væg – helst en indervæg. */
export function saetRumMaal(m, pt, led, mm) {
  const r = rumVed(m, pt); if (!r) return { fejl: "Rummet er ikke lukket af vægge." }; if (!(mm >= 700)) return { fejl: "Et rum skal være mindst 70 cm." }; const q = r[led], d = mm - (q.hi - q.lo); if (Math.abs(d) < 1) return { m, d: 0, tekst: "" };
  const int = (i) => m.walls[i].type === "int", valg = [[q.b, 1], [q.a, -1]].sort((x, y) => int(y[0]) - int(x[0])); let fejl = null;
  for (const [i, sg] of valg) { const w = m.walls[i], x = flytVaeg(m, i, [w.x1 + (led === "x" ? sg * d : 0), w.y1 + (led === "y" ? sg * d : 0)], { trin: 1 }); if (x.m && Math.abs(Math.abs(x.d) - Math.abs(d)) <= 1) return { ...x, tekst: `${r.navn} er nu ${cm(mm)} ${led === "x" ? "bred" : "dyb"} – ${int(i) ? "en indervæg" : "ydervæggen"} er flyttet ${cm(Math.abs(d))}.` }; fejl ||= x.fejl; }
  return { fejl: fejl || "Så langt kan væggen ikke flyttes – der skal være mindst 90 cm til den næste væg." };
}

// ---------------- Bevægelse ----------------
/** Tegningen på vej fra a til b (e = 0…1) – eller null, hvis de er for forskellige til at glide imellem, eller ens. */
export function mellem(a, b, e) {
  if (!a?.walls || !b?.walls || a.walls.length !== b.walls.length || a.walls.some((w, i) => (w.openings || []).length !== (b.walls[i].openings || []).length)) return null;
  const n = { ...b }; let rykker = false; const L = (p, q) => { if (p == null || q == null || p === q) return q; rykker = true; return p + (q - p) * e; };
  n.walls = b.walls.map((w, i) => { const g = a.walls[i]; return { ...w, x1: L(g.x1, w.x1), y1: L(g.y1, w.y1), x2: L(g.x2, w.x2), y2: L(g.y2, w.y2), openings: (w.openings || []).map((o, j) => ({ ...o, pos: L(g.openings[j].pos, o.pos), width: L(g.openings[j].width, o.width) })) }; });
  const A = new Map((a.items || []).map((t) => [t.id, t])); n.items = (b.items || []).map((t) => { const g = A.get(t.id); if (!g) return t; let r0 = g.rot || 0; const r1 = t.rot || 0; while (r1 - r0 > 180) r0 += 360; while (r1 - r0 < -180) r0 -= 360; return { ...t, x: L(g.x, t.x), y: L(g.y, t.y), w: L(g.w, t.w), d: L(g.d, t.d), rot: L(r0, r1) }; });
  if ((a.labels || []).length === (b.labels || []).length) n.labels = (b.labels || []).map((l, i) => ({ ...l, x: L(a.labels[i].x, l.x), y: L(a.labels[i].y, l.y) }));
  return rykker ? n : null;
}
