// Facaden komponeret, som en arkitekt gør det: store glaspartier i stuen, rolige vinduer i værelserne, fælles overkant og vinduer lige over hinanden.
// Kun vinduer ændres. Vægge, døre og rum bliver stående, og et vindue flyttes aldrig hen over en skillevæg eller et møbel.
import { floorsOf, wallGeom } from "./cad.js";
import { detectRooms } from "./cad-plan.js";
import { CATALOG } from "./cad-items.js";
import { levelView, mergeLevel } from "./levels.js";

const rund = (v, t = 50) => Math.round(v / t) * t, OP = /stue|alrum|opholds|spise/i, SOV = /sove|værelse|kontor|gæst/i;

/** Ét plan. under = åbningerne i planet nedenunder pr. ydervæg (samme rækkefølge). Returnerer antal ændrede vinduer. */
function plan(v, under, nye) {
  const ext = v.walls.filter((w) => w.type !== "int"), H = v.wallHeight || 2600; let R = [], n = 0; try { R = detectRooms(v, 50); } catch {}
  ext.forEach((w, nr) => {
    if (w.naht || (w.gar && !under)) return; const g = wallGeom(w), t = w.thickness || 300, O = w.openings || [], ov = Math.min(H - 250, Math.max(2100, ...O.filter((o) => !o.open && o.style !== "garage").map((o) => (o.sill || 0) + o.height)));
    // Husets inderside er den side af muren, hvor rummene ligger
    const ved = (u, s) => { const p = [w.x1 + g.ux * u + g.nx * s * (t / 2 + 350), w.y1 + g.uy * u + g.ny * s * (t / 2 + 350)]; return R.find((r) => (r.rects?.length ? r.rects : [r.bbox]).some((b) => p[0] >= b.x0 - 30 && p[0] <= b.x1 + 30 && p[1] >= b.y0 - 30 && p[1] <= b.y1 + 30)); };
    const hits = [1, -1].map((s) => { let c = 0; for (let u = 300; u < g.len - 300; u += 300) if (ved(u, s)) c++; return c; }), s = hits[0] >= hits[1] ? 1 : -1, inde = (u) => ved(u, s); if (Math.min(...hits) > 1) return;
    // Hvor langt kan vinduet gå til hver side, før rummet slutter?
    const zone = (o, r) => { let a = o.pos, b = o.pos; while (a > t / 2 + 50 && inde(a - 50) === r) a -= 50; while (b < g.len - t / 2 - 50 && inde(b + 50) === r) b += 50; a = Math.max(a + 250, t + 200); b = Math.min(b - 250, g.len - t - 200); for (const q of O) if (q !== o) { if (q.pos < o.pos) a = Math.max(a, q.pos + q.width / 2 + 350); else b = Math.min(b, q.pos - q.width / 2 - 350); } return [a, b]; };
    const moebel = (u0, u1, over) => (v.items || []).some((i) => { const c = CATALOG[i.type] || {}, k = Math.max(i.w || c.w || 500, i.d || c.d || 500) / 2, u = (i.x - w.x1) * g.ux + (i.y - w.y1) * g.uy, d = Math.abs((i.x - w.x1) * g.nx + (i.y - w.y1) * g.ny); return (c.h || 800) > over && d < t / 2 + k + 60 && u > u0 - k && u < u1 + k; });
    const saet = (o, x) => { if (Object.keys(x).some((k) => Math.abs((o[k] || 0) - x[k]) > 20)) { Object.assign(o, x); n++; } };
    // En lang, tom mur ud for et opholdsrum eller værelse får et vindue
    if (nye) for (let u = t / 2 + 100; u < g.len - t / 2 - 100; ) { const r = inde(u); let e = u; while (e < g.len - t / 2 - 100 && inde(e) === r) e += 100; const navn = r?.name || "", midt = rund((u + e) / 2, 10), L = e - u; if (r && L > 2400 && (OP.test(navn) || SOV.test(navn)) && !/køkken|bad/i.test(navn) && !O.some((o) => o.pos + o.width / 2 > u && o.pos - o.width / 2 < e)) { const B = OP.test(navn) ? 1500 : 900, S = OP.test(navn) ? 450 : 600; if (!moebel(midt - B / 2, midt + B / 2, S)) { O.push({ pos: midt, width: B, height: ov - S, sill: S, type: "window", ...(O.find((o) => o.type !== "door" && o.style)?.style ? { style: O.find((o) => o.type !== "door" && o.style).style } : {}) }); O.sort((a, b) => a.pos - b.pos); w.openings = O; n++; } } u = e + 100; }
    for (const o of O) {
      if (o.type === "door" || o.open) continue; const r = inde(o.pos), navn = r?.name || ""; if (!r || /bad|toilet|bryggers|depot|entr|gang|repos|garage|udestue/i.test(navn)) continue; const [a, b] = zone(o, r), plads = b - a; if (plads < o.width) continue;
      const passer = (B, sill) => { const w2 = Math.min(rund(Math.min(B, plads), 100) > plads ? Math.floor(plads / 100) * 100 : rund(Math.min(B, plads), 100), 4200), bredde = Math.max(o.width, w2), pos = rund(Math.min(b - bredde / 2, Math.max(a + bredde / 2, o.pos)), 10); return moebel(pos - bredde / 2, pos + bredde / 2, sill) ? null : { pos, width: bredde, sill, height: ov - sill }; };
      const stort = o.height >= 2000 || (o.sill || 0) < 150, valg = OP.test(navn) && !/køkken/i.test(navn) ? [passer(plads * 0.62, stort ? o.sill || 0 : 450), passer(1800, 750)] : OP.test(navn) ? [passer(stort ? plads * 0.55 : 1800, stort ? o.sill || 0 : 950)] : /køkken/i.test(navn) ? [passer(1800, 1000)] : SOV.test(navn) ? [passer(stort ? 1500 : 1600, stort ? o.sill || 0 : 600), passer(1500, 900)] : [];
      const x = valg.find(Boolean); if (x) saet(o, x);
    }
    // Vinduer lige over hinanden: det øverste retter sig efter det nederste, når rummet tillader det
    for (const o of under ? O : []) { if (o.type === "door" || o.open) continue; const r = inde(o.pos); if (!r) continue; const q = (under[nr] || []).filter((u) => !u.open && Math.abs(u.pos - o.pos) < 1100).sort((x, y) => Math.abs(x.pos - o.pos) - Math.abs(y.pos - o.pos))[0]; if (!q) continue; const [a, b] = zone(o, r), lille = o.width < 900, B = !lille && q.type !== "door" && q.width <= 2400 && q.width >= 900 && b - a >= q.width ? q.width : o.width; if (q.pos - B / 2 >= a && q.pos + B / 2 <= b && !moebel(q.pos - B / 2, q.pos + B / 2, o.sill || 0)) saet(o, { pos: q.pos, width: B }); }
  });
  return n;
}

/** Hele huset. → { m, antal, tekst }. Modellen, der sendes ind, ændres ikke. */
export function komponer(m0) {
  let m = JSON.parse(JSON.stringify(m0)), antal = plan(m, null, true); const nede = m.walls.filter((w) => w.type !== "int");
  for (let k = 1; k < floorsOf(m); k++) { if (!m.levels?.[k]?.walls) continue; const v = levelView(m, k), under = v.walls.filter((w) => w.type !== "int").map((w) => nede.find((q) => Math.abs(q.x1 - w.x1) + Math.abs(q.y1 - w.y1) + Math.abs(q.x2 - w.x2) + Math.abs(q.y2 - w.y2) < 5)?.openings || []), n = plan(v, under, true); if (n) { m = mergeLevel(m, k, v); antal += n; } }
  return { m, antal, tekst: `Vinduerne er komponeret forfra: ${antal} er gjort større, flyttet eller sat ind, så de sidder på linje og over hinanden.` };
}
