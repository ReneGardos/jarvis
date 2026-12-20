// Gør huset færdigt indeni – det, et rigtigt hus har, og som en plan ud fra areal alene mangler:
// vindue i alle opholdsrum (dagslys og redningsåbning), rigtig terrassedør, bagdør i bryggers, køkken, bad, senge,
// radiatorer under vinduerne og varmeunit/teknik. Og et tjek af dagslys og redningsåbninger efter BR18's vejledende niveauer.
// Rene funktioner.
import { wallGeom } from "./cad.js";
import { detectRooms } from "./cad-plan.js";
import { autoFurnish, addItem } from "./cad-items.js";

const OPHOLD = /stue|alrum|køkken|koekken|værelse|vaerelse|sove|kontor|ophold|spise/i, SOV = /værelse|vaerelse|sove/i;
const TOL = 280;
/** Ydervægs-stykker langs et rum: [{ wi, w, g, d0, d1 (mm langs væggen), side }] */
function extRuns(m, r) {
  const out = [], { x0, y0, x1, y1 } = r.bbox;
  m.walls.forEach((w, wi) => {
    if (w.type === "int") return; let g; try { g = wallGeom(w); } catch { return; }
    const horiz = Math.abs(w.y2 - w.y1) < Math.abs(w.x2 - w.x1), t = (w.thickness || 300) / 2 + TOL;
    if (horiz) { const y = (w.y1 + w.y2) / 2; if (Math.abs(y - y0) > t && Math.abs(y - y1) > t) return; const a = Math.max(x0, Math.min(w.x1, w.x2)), b = Math.min(x1, Math.max(w.x1, w.x2)); if (b - a < 600) return;
      const d = [a, b].map((x) => (x - w.x1) * g.ux).sort((p, q) => p - q); out.push({ wi, w, g, d0: d[0], d1: d[1] }); }
    else { const x = (w.x1 + w.x2) / 2; if (Math.abs(x - x0) > t && Math.abs(x - x1) > t) return; const a = Math.max(y0, Math.min(w.y1, w.y2)), b = Math.min(y1, Math.max(w.y1, w.y2)); if (b - a < 600) return;
      const d = [a, b].map((y) => (y - w.y1) * g.uy).sort((p, q) => p - q); out.push({ wi, w, g, d0: d[0], d1: d[1] }); }
  });
  return out;
}
const inRun = (o, run) => o.pos > run.d0 - 50 && o.pos < run.d1 + 50;
const isWin = (o) => o.type !== "door" || (o.width >= 1400 && !o.sill);          // glasdøre tæller som lysåbning
const glassOf = (o) => (o.width * o.height * (o.type === "door" ? 0.6 : 0.72)) / 1e6;

/** Dagslys og redningsåbning pr. rum. Returnerer [{ navn, areal, glas, pct, vinduer, redning, ydervaeg, ok, note }]. */
export function roomChecks(m) {
  return detectRooms(m).map((r) => {
    const runs = extRuns(m, r), ops = runs.flatMap((run) => (run.w.openings || []).filter((o) => inRun(o, run)));
    const wins = ops.filter(isWin), glas = wins.reduce((q, o) => q + glassOf(o), 0), areal = r.area > 500 ? r.area / 1e6 : r.area;
    const ophold = OPHOLD.test(r.name), pct = areal ? (glas / areal) * 100 : 0;
    // redningsåbning (vejl.): fri åbning med højde + bredde ≥ 1,5 m, mindst 0,5 m på hver led, og højst 1,2 m over gulv – eller en dør til det fri
    const redning = ops.some((o) => o.type === "door" || (o.width >= 600 && o.height >= 600 && o.width + o.height >= 1500 + 300 && (o.sill || 0) <= 1200));
    const note = !ophold ? "" : !runs.length ? "ligger inde i huset uden ydervæg – intet dagslys" : !wins.length ? "mangler vindue" : pct < 10 ? `lidt dagslys (${Math.round(pct)} % af gulvarealet – sigt efter 10-15 %)` : !redning ? "mangler redningsåbning" : "";
    return { navn: r.name, areal: Math.round(areal * 10) / 10, glas: Math.round(glas * 10) / 10, pct: Math.round(pct), vinduer: wins.length, redning, ydervaeg: runs.length > 0, ophold, ok: !note, note };
  });
}

/**
 * Gør huset færdigt indeni. opts: { varme (BBR-tekst), year, furnish = true }.
 * Returnerer { model, notes, checks }.
 */
export function completeInterior(m0, { varme = "", year = 1975, furnish = true } = {}) {
  let m = JSON.parse(JSON.stringify(m0)); const notes = [], add = { vinduer: 0, doere: 0 };
  // 1) Terrassedør: en "vindues"-åbning fra gulv til 2 m er en dør med glas
  for (const w of m.walls) for (const o of w.openings || []) if (w.type !== "int" && o.type !== "door" && !(o.sill > 0) && o.height >= 1900) { o.type = "door"; o.style = o.width >= 1700 ? "skyde" : "terrasse"; o.sill = 0; }
  // 2) Vindue i alle opholdsrum, bagdør i bryggers
  const free = (run, width) => { // midten af det længste frie stykke på ydervæggen ud for rummet
    const occ = (run.w.openings || []).map((o) => [o.pos - o.width / 2 - 350, o.pos + o.width / 2 + 350]).sort((a, b) => a[0] - b[0]); let best = null, cur = run.d0 + 300;
    for (const [a, b] of [...occ, [run.d1 - 300, Infinity]]) { if (a - cur >= width && (!best || a - cur > best[1] - best[0])) best = [cur, a]; cur = Math.max(cur, b); }
    return best ? (best[0] + best[1]) / 2 : null;
  };
  for (const r of detectRooms(m)) {
    const runs = extRuns(m, r).sort((a, b) => (b.d1 - b.d0) - (a.d1 - a.d0)); if (!runs.length) continue;
    const ops = runs.flatMap((run) => (run.w.openings || []).filter((o) => inRun(o, run)));
    if (OPHOLD.test(r.name) && !ops.some(isWin)) {
      for (const run of runs) { const wdt = run.d1 - run.d0 > 3200 ? 1500 : 1200, pos = free(run, wdt); if (pos == null) continue;
        (run.w.openings ||= []).push({ pos: Math.round(pos), width: wdt, height: 1200, sill: 900, type: "window" }); run.w.openings.sort((a, b) => a.pos - b.pos); add.vinduer++; break; }
    }
    if (/bryggers/i.test(r.name) && !ops.some((o) => o.type === "door")) {
      for (const run of runs) { const pos = free(run, 1000); if (pos == null) continue; (run.w.openings ||= []).push({ pos: Math.round(pos), width: 900, height: 2100, sill: 0, type: "door", style: "glas" }); run.w.openings.sort((a, b) => a.pos - b.pos); add.doere++; break; }
    }
  }
  if (add.vinduer) notes.push(`${add.vinduer} opholdsrum manglede vindue og har fået ét (dagslys og redningsåbning).`);
  if (add.doere) notes.push("Bryggerset har fået en bagdør til det fri.");
  // 3) Inventar: køkken, bad, senge … + radiatorer og varmeunit
  if (furnish) {
    const rooms = detectRooms(m); m = autoFurnish(m, rooms);
    const gulvvarme = year >= 2005 || /gulvvarme/i.test(m.build?.floor || ""), vand = !/^el|ovne|varmepumpe.*luft-luft/i.test(varme || "");
    if (!gulvvarme && vand) {
      let n = 0;
      for (const r of rooms) { if (!OPHOLD.test(r.name) && !/bad|entr/i.test(r.name)) continue;
        for (const run of extRuns(m, r)) for (const o of run.w.openings || []) { if (!inRun(o, run) || o.type === "door" || (o.sill || 0) < 600) continue;
          const g = run.g, w = run.w, cx0 = w.x1 + g.ux * o.pos, cy0 = w.y1 + g.uy * o.pos, rc = [(r.bbox.x0 + r.bbox.x1) / 2, (r.bbox.y0 + r.bbox.y1) / 2];
          const sg = Math.sign((rc[0] - cx0) * g.nx + (rc[1] - cy0) * g.ny) || 1, k = sg * ((w.thickness || 300) / 2 + 90);
          m = addItem(m, "radiator", [cx0 + g.nx * k, cy0 + g.ny * k], { w: Math.min(1400, Math.max(600, o.width - 200)), rot: Math.abs(g.ux) > 0.5 ? 0 : 90 }); n++; break; } }
      if (n) notes.push(`${n} radiatorer er sat under vinduerne (huset er fra ${year}, så der er regnet med radiatorer – ikke gulvvarme).`);
    }
    const tek = rooms.find((r) => /bryggers|teknik/i.test(r.name)) || rooms.find((r) => /entr|gang/i.test(r.name));
    if (tek && !(m.items || []).some((t) => t.type === "teknik")) { m = addItem(m, "teknik", [tek.bbox.x1 - 450, tek.bbox.y0 + 450]); notes.push(`${/fjernvarme/i.test(varme) ? "Fjernvarmeunit" : /varmepumpe/i.test(varme) ? "Varmepumpens indedel" : /gas|olie/i.test(varme) ? "Fyr/kedel" : "Varme- og teknikskab"} er placeret i ${tek.name.toLowerCase()}.`); }
  }
  const checks = roomChecks(m), bad = checks.filter((c) => c.ophold && !c.ok);
  if (bad.length) notes.push("Tjek: " + bad.map((c) => `${c.navn} ${c.note}`).join("; ") + ".");
  return { model: m, notes, checks };
}
