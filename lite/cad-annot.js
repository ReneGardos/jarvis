// Annoteringer som på en arkitekt-/BricsCAD-tegning: modullinjer (akser), dør- og vinduesmærker med liste,
// rumstempler og regeltjek for tilbygninger. Rene funktioner – bruges af tegnefladen, tegningsarket og tilbygningen.
import { wallGeom } from "./cad.js";
import { byggeret } from "./terraen.js";

const isNew = (w) => w?.phase === "ny";
const r10 = (v) => Math.round(v / 10) * 10;

/**
 * Modullinjer: vægakser (centerlinjer) for ydervægge og lange indervægge. Lodrette akser nummereres 1, 2, 3 …
 * fra venstre, vandrette får bogstaver A, B, C … nedefra. Akser tættere end `merge` mm slås sammen.
 */
export function axesOf(m, { merge = 250, minLenFrac = 0.45 } = {}) {
  const ws = (m.walls || []).filter((w) => Math.hypot(w.x2 - w.x1, w.y2 - w.y1) > 300);
  if (!ws.length) return { xs: [], ys: [] };
  const xsAll = ws.flatMap((w) => [w.x1, w.x2]), ysAll = ws.flatMap((w) => [w.y1, w.y2]);
  const W = Math.max(...xsAll) - Math.min(...xsAll), D = Math.max(...ysAll) - Math.min(...ysAll);
  const pick = (vert) => {
    const vals = [];
    for (const w of ws) {
      const isV = Math.abs(w.x2 - w.x1) < 1, isH = Math.abs(w.y2 - w.y1) < 1;
      if (vert ? !isV : !isH) continue;
      const len = Math.abs(vert ? w.y2 - w.y1 : w.x2 - w.x1);
      if (w.type === "int" && len < (vert ? D : W) * minLenFrac) continue;
      vals.push(r10(vert ? w.x1 : w.y1));
    }
    vals.sort((a, b) => a - b);
    const out = [];
    for (const v of vals) if (!out.length || v - out[out.length - 1] > merge) out.push(v);
    return out;
  };
  const LET = "ABCDEFGHJKLMNPRSTUV";
  return { xs: pick(true).map((v, i) => ({ v, label: String(i + 1) })), ys: pick(false).map((v, i) => ({ v, label: LET[i] || "Z" + i })) };
}

/**
 * Dør- og vinduesmærker. Ens størrelser får samme kode (V1, V2 … / D1, D2 …). Mærket placeres lige uden for
 * ydervæggen (inde i rummet for indervægge). Returnerer { tags, schedule }.
 */
export function openingSchedule(m) {
  const types = new Map(), tags = [];
  let nv = 0, nd = 0;
  const cx = (() => { const xs = (m.walls || []).flatMap((w) => [w.x1, w.x2]), ys = (m.walls || []).flatMap((w) => [w.y1, w.y2]); return [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2]; })();
  (m.walls || []).forEach((w, i) => {
    let g; try { g = wallGeom(w); } catch { return; }
    (w.openings || []).forEach((o, j) => {
      const door = o.type === "door", key = `${door ? "D" : "V"}:${o.width}x${o.height}:${o.sill || 0}`;
      if (!types.has(key)) types.set(key, { code: door ? `D${++nd}` : `V${++nv}`, type: door ? "Dør" : "Vindue", w: o.width, h: o.height, sill: o.sill || 0, count: 0, ny: 0 });
      const t = types.get(key); t.count++; if (o.phase === "ny" || isNew(w)) t.ny++;
      const c = [w.x1 + g.ux * o.pos, w.y1 + g.uy * o.pos];
      // ud fra huset for ydervægge: normalen der peger væk fra midten
      let nx = g.nx, ny = g.ny;
      if (w.type !== "int" && (c[0] + nx - cx[0]) ** 2 + (c[1] + ny - cx[1]) ** 2 < (c[0] - nx - cx[0]) ** 2 + (c[1] - ny - cx[1]) ** 2) { nx = -nx; ny = -ny; }
      const off = (w.thickness || 300) / 2 + 380;
      tags.push({ i, j, code: t.code, door, x: c[0] + nx * off, y: c[1] + ny * off, ny: o.phase === "ny" || isNew(w) });
    });
  });
  const schedule = [...types.values()].map((t) => ({ ...t, area: Math.round((t.w * t.h * t.count) / 1e4) / 100 }));
  return { tags, schedule };
}

/** Rumstempler: navn, nettoareal, omtrentlig omkreds og rumhøjde. rooms = detectRooms(m). */
export function roomStamps(rooms, m) {
  const H = m.wallHeight || 2600;
  return rooms.map((r, k) => ({
    nr: String(k + 1).padStart(2, "0"), name: r.name, area: r.area, x: r.lx, y: r.ly, h: H,
    omkreds: Math.round(((r.bbox.x1 - r.bbox.x0) + (r.bbox.y1 - r.bbox.y0)) * 2 / 100) / 10,
  }));
}

/** Korteste afstand fra punkt til linjestykke. */
export function distToSeg(p, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy;
  const t = L ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L)) : 0;
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}

/** Korteste afstand fra et rektangel (x0,y0,x1,y1) til skel-polygonen (mm). null hvis skel mangler. */
export function minDistToBoundary(box, pts) {
  if (!pts || pts.length < 3) return null;
  const corners = [[box.x0, box.y0], [box.x1, box.y0], [box.x1, box.y1], [box.x0, box.y1]];
  let best = Infinity;
  for (let k = 0; k < pts.length; k++) {
    const a = pts[k], b = pts[(k + 1) % pts.length];
    for (const c of corners) best = Math.min(best, distToSeg(c, a, b));
    // skel-hjørner tæt på bygningens kanter
    for (const q of [a]) for (let e = 0; e < 4; e++) best = Math.min(best, distToSeg(q, corners[e], corners[(e + 1) % 4]));
  }
  return Math.round(best);
}

/** Højeste punkt på tilbygningens tag (mm over gulv). */
export function annexTop(m) {
  const a = m.annex; if (!a) return 0;
  const H = m.wallHeight || 2600, r = a.roof || {}, tan = Math.tan(((r.pitch ?? 15) * Math.PI) / 180);
  const vert = a.side === "E" || a.side === "W";
  if (r.type === "flat") return H + 400;
  if (r.type === "mono") return H + tan * a.depth + 300;
  // saddeltag: rygning vinkelret på facaden → spænd = bredden
  const span = r.ridgeAxis === (vert ? "x" : "y") ? a.width : a.depth;
  return H + tan * span / 2 + 300;
}

/**
 * Regeltjek for tilbygningen (vejledende, BR18 og lokalplan): areal, bebyggelsesprocent, afstand til skel,
 * højdegrænseplan (1,4 × afstand til skel), dagslys og byggetilladelse. Returnerer [{ ok, level, title, text }].
 * baseArea = bebygget areal før (m²); grund = grundareal (m²).
 */
export function annexChecks(m, { baseArea = null, grund = null } = {}) {
  const a = m.annex; if (!a) return [];
  const out = [], area = (a.width * a.depth) / 1e6, site = m.site || {};
  const add = (level, title, text) => out.push({ ok: level === "ok", level, title, text });
  const pct = byggeret(m).pct;
  grund ??= site.grund ?? null;
  if (grund && baseArea != null) {
    const after = baseArea + area, p = (after / grund) * 100;
    add(p <= pct ? "ok" : "bad", "Bebyggelsesprocent", `${dk(p)} % efter tilbygningen (${dk(after)} m² på ${Math.round(grund)} m² grund) – grænsen er ${pct} %${byggeret(m).egne.includes("pct") || site.byggeret?.kilde ? ` (${byggeret(m).pctKilde})` : ""}.`);
  } else if (site.byggeret?.rest_m2 != null) {
    add(area <= site.byggeret.rest_m2 ? "ok" : "bad", "Byggeret", `${dk(area)} m² ny – ledig byggeret ca. ${site.byggeret.rest_m2} m².`);
  } else add("info", "Bebyggelsesprocent", "Slå adressen op i Ejendomsmappen for at tjekke mod grund og lokalplan.");
  const box = { x0: a.x0 - 200, y0: a.y0 - 200, x1: a.x1 + 200, y1: a.y1 + 200 };
  const dist = minDistToBoundary(box, site.grundPts);
  const top = annexTop(m);
  if (dist != null) {
    const dm = dist / 1000;
    add(dm >= 2.5 ? "ok" : "warn", "Afstand til skel", `${dk(dm, 2)} m fra tilbygningen til nærmeste skel${dm < 2.5 ? " – under 2,5 m: tjek BR18 og lokalplanen (beboelse skal normalt holde 2,5 m)" : ""}.`);
    const lim = 1.4 * dm;
    add(top / 1000 <= lim + 0.001 ? "ok" : "bad", "Højdegrænseplan", `Højeste punkt ca. ${dk(top / 1000, 2)} m – må højst være 1,4 × afstanden til skel = ${dk(lim, 2)} m.`);
  } else add("info", "Afstand til skel", "Skel mangler – hent huset fra en adresse, så måles afstanden automatisk.");
  add(top <= 8500 ? "ok" : "bad", "Bygningshøjde", `${dk(top / 1000, 2)} m (maks. 8,5 m i BR18 for parcelhuse).`);
  // Dagslys: glas mindst 10 % af gulvarealet
  const glas = (m.walls || []).filter(isNew).flatMap((w) => w.openings || []).reduce((s, o) => s + (o.width * o.height) / 1e6 * (o.type === "door" ? 0.6 : 0.75), 0);
  add(glas >= area * 0.1 ? "ok" : "warn", "Dagslys", `Glasareal ca. ${dk(glas)} m² – kravet er mindst ${dk(area * 0.1)} m² (10 % af gulvet).`);
  add("info", "Byggetilladelse", area > 50 || !/udestue|carport|overdæk/i.test(a.name || "") ? "Tilbygning til beboelse kræver byggetilladelse – send ansøgning via Byg og Miljø (sagsmappen har tegninger og tekst)." : "Små uopvarmede tilbygninger kan være undtaget – tjek BR18 § 6 og lokalplanen.");
  return out;
}

const dk = (n, d = 1) => (Math.round(n * 10 ** d) / 10 ** d).toString().replace(".", ",");
