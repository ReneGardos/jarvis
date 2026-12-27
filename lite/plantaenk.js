// Jarvis tænker planen igennem: skæve mål, vægge der næsten flugter, smalle gange, døre der slår ind i noget, vinduer i forskellig højde …
// Hvert fund har en rettelse, som er prøvet af på en kopi først. gennemgaa() retter det hele i træk og stopper, når der ikke er mere at vinde.
// Faste regler uden AI – de virker uden net. Anbefalinger er skrevet som anbefalinger; kun det, der står i bygningsreglementet, kaldes et krav.
import { doorSwing, validateModel } from "./cad.js";
import { CATALOG } from "./cad-items.js";
import { LAG, boks } from "./cad-drop.js";
import { synlige } from "./moebel-lag.js";
import { rumVed, saetRumMaal } from "./cad-dyn.js";
import { afstand, bestemt, cmT, del, flytDel, naboer, rumI, rumVedPkt, siderAf } from "./afstand.js";
import * as B from "./bindinger.js";

const clone = (x) => JSON.parse(JSON.stringify(x)), I = { x: 0, y: 1 };
const stor = (s) => s.charAt(0).toUpperCase() + s.slice(1), lille = (s) => s.charAt(0).toLowerCase() + s.slice(1);
const aabninger = (m) => (m.walls || []).flatMap((w, i) => (w.openings || []).map((_, j) => `o${i}:${j}`));
const mid = (D, l) => (D.b[I[l]] + D.b[I[l] + 2]) / 2;
const sikker = (r) => { if (!r || r.fejl) throw new Error(r?.fejl || "Det kunne ikke gøres."); return r.m; };

/** Det felt, dørbladet dækker, når det går op: kasse, eller null for skydedøre, porte og huller. */
function sving(D, o = D.o) {
  if (o.type !== "door" || o.open || /skyde|garage|fold/.test(`${o.style || ""}${o.slag || ""}`) || D.skraa) return null; const g = D.g, w = D.w, a = [w.x1 + g.ux * (o.pos - o.width / 2), w.y1 + g.uy * (o.pos - o.width / 2)], b = [w.x1 + g.ux * (o.pos + o.width / 2), w.y1 + g.uy * (o.pos + o.width / 2)];
  const P = doorSwing(o, a, b, g).flat(), s = o.vend ? -1 : 1, T = D.t; return [Math.min(...P.map((p) => p[0])) + Math.max(0, g.uy * s) * T, Math.min(...P.map((p) => p[1])) + Math.max(0, -g.ux * s) * T, Math.max(...P.map((p) => p[0])) + Math.min(0, g.uy * s) * T, Math.max(...P.map((p) => p[1])) + Math.min(0, -g.ux * s) * T];
}
const rammer = (a, b, k = 60) => Math.min(a[2], b[2]) - Math.max(a[0], b[0]) > k && Math.min(a[3], b[3]) - Math.max(a[1], b[1]) > k;
/** Rummet, dørbladet åbner ind i. */
function rumVedSving(m, D, o) { const s = o.vend ? -1 : 1, g = D.g, x = D.w.x1 + g.ux * o.pos + g.uy * s * (D.t + 250), y = D.w.y1 + g.uy * o.pos - g.ux * s * (D.t + 250); return rumVedPkt(m, x, y); }
/** Hvad slår døren ind i, hvis den åbner som o? */
function svingFejl(m, k, o) {
  const D = del(m, k), S = sving(D, o); if (!S) return []; const ud = [];
  for (const q of aabninger(m)) { if (q === k) continue; const E = del(m, q), z = sving(E); if (z && rammer(S, z, 120)) ud.push("en anden dør"); }
  for (const t of synlige(m)) if (CATALOG[t.type] && !LAG.test(t.type) && rammer(S, boks({ ...t, w: t.w || CATALOG[t.type].w, d: t.d || CATALOG[t.type].d }))) ud.push(lille(t.navn || CATALOG[t.type].navn));
  (m.walls || []).forEach((w, i) => { if (i === D.i) return; const V = del(m, "w" + i); if (V && !V.skraa && rammer(S, V.b, 40)) ud.push("en væg"); });
  return ud;
}

/** Alle fund, vigtigste først: { id, tekst, hvorfor, vaegt (3 = bør rettes, 1 = pænere), linjer, boks, dele, brug(m) }. */
export function taenk(m, { maks = 40 } = {}) {
  if (!(m?.walls?.length >= 3)) return []; const ud = [], add = (f) => { if (!ud.some((q) => q.id === f.id)) ud.push(f); }, K = aabninger(m), sted = (k) => { const D = del(m, k); return `${Math.round(mid(D, "x") / 100)}.${Math.round(mid(D, "y") / 100)}`; };

  // Låse, der er brudt af en ændring et andet sted
  for (const b of B.brudte(m)) { const t = B.tilstand(m, b); add({ id: `laas-${b.id}`, vaegt: 3, tekst: "Ret til den låste afstand", hvorfor: t.tekst, linjer: t.linjer, dele: t.dele, brug: (n) => sikker(B.hold(null, n)) }); }

  // Vægge, der næsten flugter (2–15 cm ved siden af hinanden)
  const V = m.walls.map((_, i) => del(m, "w" + i));
  for (let i = 0; i < V.length; i++) for (let j = i + 1; j < V.length; j++) {
    const a = V[i], b = V[j]; if (!a || !b || a.skraa || b.skraa || a.led !== b.led || a.fast && b.fast || (a.ydre && b.ydre)) continue; const l = a.led, e = l === "x" ? "y" : "x", d = mid(b, l) - mid(a, l); if (Math.abs(d) < 15 || Math.abs(d) > 150) continue;
    const mellemrum = Math.max(a.b[I[e]], b.b[I[e]]) - Math.min(a.b[I[e] + 2], b.b[I[e] + 2]); if (mellemrum > 2500 || mellemrum < -600) continue;
    const [k, dk] = a.ydre || (!b.ydre && a.b[I[e] + 2] - a.b[I[e]] >= b.b[I[e] + 2] - b.b[I[e]]) ? [b.k, -d] : [a.k, d]; if (flytDel(m, k, l, dk).fejl) continue;
    add({ id: `flugt-${sted(a.k)}-${sted(b.k)}`, vaegt: 2, tekst: `Stil to vægge på linje (${cmT(Math.abs(d))})`, hvorfor: `${stor(bestemt(m, a.k))} og ${bestemt(m, b.k)} står næsten, men ikke helt, ud for hinanden`, linjer: [a, b].map((q) => (l === "x" ? [[mid(q, l), q.b[1]], [mid(q, l), q.b[3]]] : [[q.b[0], mid(q, l)], [q.b[2], mid(q, l)]])), dele: [a.k, b.k], brug: (n) => sikker(flytDel(n, k, l, dk)) });
  }

  // Gange: under 1 m er smalt
  for (const r of rumI(m)) { if (!/gang|entr|forstue|fordeling/i.test(r.name || "") || r.poly) continue; const z = (r.rects?.length ? [...r.rects].sort((p, q) => (q.x1 - q.x0) * (q.y1 - q.y0) - (p.x1 - p.x0) * (p.y1 - p.y0))[0] : r.bbox), pt = [(z.x0 + z.x1) / 2, (z.y0 + z.y1) / 2], q = rumVed(m, pt); if (!q) continue;
    const bx = q.x.hi - q.x.lo, by = q.y.hi - q.y.lo, led = bx < by ? "x" : "y", mm = Math.min(bx, by); if (mm >= 995 || mm < 600) continue; if (saetRumMaal(m, pt, led, 1000).fejl) continue;
    add({ id: `gang-${r.name}-${led}`, vaegt: 3, tekst: `Gør ${lille(r.name)} 1 m bred`, hvorfor: `Den er ${cmT(mm)}. To kan ikke komme forbi hinanden, og møbler er svære at få igennem. 1–1,2 m er en god bredde`, boks: r.bbox, linjer: [led === "x" ? [[q.x.lo, pt[1]], [q.x.hi, pt[1]]] : [[pt[0], q.y.lo], [pt[0], q.y.hi]]], brug: (n) => sikker(saetRumMaal(n, pt, led, 1000)) }); }

  for (const k of K) {
    const D = del(m, k), o = D.o; if (D.skraa || o.open) continue; const N = naboer(m, k).filter((q) => q.led === D.langs && q.kan), navn = bestemt(m, k), S = siderAf(m, D).filter(Boolean).map((r) => r.name || "");
    if (o.type === "door") {
      // Dørbladet slår ind i noget: prøv de tre andre måder at hænge den på
      const nu = svingFejl(m, k, o); if (nu.length) { const valg = [{ hs: !o.hs }, { vend: !o.vend }, { hs: !o.hs, vend: !o.vend }].map((p) => ({ p, n: svingFejl(m, k, { ...o, ...p }).length })).filter((q) => q.n === 0)[0]; if (valg) { const p = valg.p, hvad = p.hs != null && p.vend != null ? "Hæng og vend" : p.hs != null ? "Flyt hængslet på" : "Vend"; add({ id: `sving-${sted(k)}`, vaegt: 3, tekst: `${hvad} ${navn}`, hvorfor: `Den slår ind i ${[...new Set(nu)].slice(0, 2).join(" og ")}${p.vend != null ? ` – så åbner den ${D.ydre ? "den anden vej" : `ud i ${(siderAf(m, D).find((r) => r && r !== rumVedSving(m, D, o))?.name || "det andet rum")}`}` : ""}`, dele: [k], brug: (n) => { const x = clone(n), D2 = del(x, k), q = x.walls[D2.i].openings[D2.j]; for (const f of Object.keys(p)) if (p[f]) q[f] = true; else delete q[f]; return x; } }); } }
      // For tæt på en væg: der er ikke plads til karm og gerigt
      const t = N.filter((q) => q.k[0] === "w" && q.mm < 48).sort((p, q) => p.mm - q.mm)[0]; if (t && N.every((q) => q === t || q.mm > 160)) { const d = -t.sg * (100 - t.mm); if (!flytDel(m, k, D.langs, d).fejl) add({ id: `karm-${sted(k)}`, vaegt: 2, tekst: `Flyt ${navn} ${cmT(Math.abs(d))} fra væggen`, hvorfor: `Der er kun ${cmT(t.mm)} til væggen – karm og gerigt skal bruge ca. 10 cm`, linjer: [[t.a, t.b]], dele: [k], brug: (n) => sikker(flytDel(n, k, D.langs, d)) }); }
      // Smal dør til et rum, man bor i
      if (o.width < 800 && !D.ydre && !S.some((q) => /depot|skab|teknik|skunk|pulter|viktualie/i.test(q))) { const bred = (n) => { const x = clone(n), E = del(x, k); x.walls[E.i].openings[E.j].width = 900; return x; }, x = bred(m), E = naboer(x, k).filter((q) => q.led === D.langs); if (E.length && N.every((q) => q.mm > (900 - o.width) / 2 + 50)) add({ id: `bred-${sted(k)}`, vaegt: 2, tekst: `Gør ${navn} 90 cm bred`, hvorfor: `Den er ${cmT(o.width)}. En dør på 90 cm giver ca. 77–80 cm fri passage – så kan en kørestol og store møbler komme igennem`, dele: [k], brug: bred }); }
    } else {
      // Næsten midt i rummet
      const [p, q] = N; if (N.length === 2 && p.k[0] === "w" && q.k[0] === "w" && Math.abs(p.mm - q.mm) >= 30 && Math.abs(p.mm - q.mm) <= 300) { const d = ((q.mm - p.mm) / 2) * q.sg; if (!flytDel(m, k, D.langs, d).fejl) add({ id: `midt-${sted(k)}`, vaegt: 1, tekst: `Centrér ${navn}`, hvorfor: `${cmT(p.mm)} til den ene væg og ${cmT(q.mm)} til den anden`, linjer: [[p.a, p.b], [q.a, q.b]], dele: [k], brug: (n) => sikker(flytDel(n, k, D.langs, d)) }); }
    }
  }

  // Samme facade: overkanten af vinduerne skal ligge i samme højde, og næsten ens bredder skal være ens
  m.walls.forEach((w, i) => { if (w.type === "int" || w.bue) return; const O = (w.openings || []).map((o, j) => ({ o, j, top: (o.sill || 0) + o.height })).filter(({ o }) => o.style !== "garage" && !o.open); if (O.length < 2) return;
    const tal = {}; for (const q of O) tal[q.top] = (tal[q.top] || 0) + 1; const top = +Object.entries(tal).sort((p, q) => q[1] - p[1] || q[0] - p[0])[0][0], sk = O.filter((q) => q.top !== top && Math.abs(q.top - top) <= 200 && q.o.type !== "door" && (q.o.sill || 0) + top - q.top >= 0 && top <= (m.wallHeight || 2600));
    if (sk.length) add({ id: `top-${sted("w" + i)}`, vaegt: 2, tekst: `Samme overkant på ${sk.length === 1 ? "vinduet" : `${sk.length} vinduer`} (${cmT(top)})`, hvorfor: `De andre i ${bestemt(m, "w" + i)} slutter ${cmT(top)} over gulvet – ellers bliver facaden urolig`, dele: sk.map((q) => `o${i}:${q.j}`), brug: (n) => { const x = clone(n); for (const q of sk) { const z = x.walls[i].openings[q.j]; z.sill = Math.round((z.sill || 0) + top - q.top); } return x; } });
    const F = O.filter(({ o }) => o.type !== "door"), par = F.flatMap((p, a) => F.slice(a + 1).map((q) => [p, q])).find(([p, q]) => { const d = Math.abs(p.o.width - q.o.width); return d >= 15 && d <= 120 && siderAf(m, del(m, `o${i}:${p.j}`)).some((r) => r && siderAf(m, del(m, `o${i}:${q.j}`)).includes(r)); });
    if (par) { const [s, b] = par[0].o.width < par[1].o.width ? par : [par[1], par[0]], brug = (n) => { const x = clone(n); x.walls[i].openings[s.j].width = b.o.width; return x; }; if (naboer(m, `o${i}:${s.j}`).filter((q) => q.led === del(m, "o" + i + ":" + s.j).langs).every((q) => q.mm > (b.o.width - s.o.width) / 2 + 60)) add({ id: `ens-${sted(`o${i}:${s.j}`)}`, vaegt: 1, tekst: `Gør to vinduer lige brede (${cmT(b.o.width)})`, hvorfor: `De er ${cmT(s.o.width)} og ${cmT(b.o.width)} i samme rum`, dele: [`o${i}:${s.j}`, `o${i}:${b.j}`], brug }); } });

  return ud.sort((p, q) => q.vaegt - p.vaegt).slice(0, maks);
}

/**
 * Ret det hele i træk. Hver rettelse skal give et gyldigt hus med lige så mange rum, holde låsene og ikke skabe nye fund af samme eller større vægt.
 * → { m, trin: [{ id, tekst, hvorfor }], foer, efter (antal fund) }
 */
export function gennemgaa(m, { maks = 25, uden = [] } = {}) {
  let nu = m, F = taenk(m); const foer = F.length, trin = [], proevet = new Set(uden), sum = (L) => L.reduce((s, f) => s + f.vaegt, 0), n0 = rumI(m).length;
  for (let i = 0; i < 60 && trin.length < maks; i++) {
    const f = F.find((q) => !proevet.has(q.id)); if (!f) break; proevet.add(f.id);
    try { let n = f.brug(nu); const h = B.hold(nu, n); if (h.fejl) continue; n = h.m; if (!validateModel(n).ok || rumI(n).length !== n0) continue; const G = taenk(n); if (sum(G) >= sum(F)) continue; nu = n; F = G; trin.push({ id: f.id, tekst: f.tekst, hvorfor: f.hvorfor }); } catch { /* den rettelse kunne ikke gøres */ }
  }
  return { m: nu, trin, foer, efter: F.length, rest: F };
}

/** Mål, der er værd at låse, lige efter at man har skrevet dem: "Hold de 90 cm". sat: { ka, kb, led, mm } */
export function husk(m, sat) { if (!sat || !del(m, sat.ka) || !del(m, sat.kb) || B.mellemTo(m, sat.ka, sat.kb, sat.led)) return null; const q = afstand(m, sat.ka, sat.kb, { led: sat.led }); if (!q || q.led === "fri" || Math.abs(q.mm - sat.mm) > 1) return null; return { id: `hold-${Math.round(q.a[0])}-${Math.round(q.a[1])}`, tekst: `Hold de ${cmT(q.mm)}`, hvorfor: "Så følger de med, når du flytter en af dem", linjer: [[q.a, q.b]], brug: (n) => sikker(B.laasAfstand(n, sat.ka, sat.kb, { led: sat.led })) }; }
