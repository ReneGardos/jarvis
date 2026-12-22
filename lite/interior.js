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
    const note = !ophold ? "" : !runs.length ? "ligger inde i huset uden ydervæg – intet dagslys" : !wins.length ? "mangler vindue" : pct < 9.5 ? `lidt dagslys (${Math.round(pct)} % af gulvarealet – sigt efter 10-15 %)` : !redning ? "mangler redningsåbning" : "";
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
  const rooms0 = detectRooms(m);
  m.meta = { ...(m.meta || {}), rum: rooms0.map((r) => ({ name: r.name, bbox: r.bbox, areal: Math.round((r.area > 500 ? r.area / 1e6 : r.area) * 10) / 10 })) };
  if (furnish) {
    const rooms = rooms0; m = autoFurnish(m, rooms);
    // garderobeskab i entréen og loftslem i gangen
    const en = rooms.find((r) => /entr/i.test(r.name)), ga = rooms.find((r) => /gang/i.test(r.name));
    if (en && Math.min(en.bbox.x1 - en.bbox.x0, en.bbox.y1 - en.bbox.y0) >= 1300 && !(m.items || []).some((t) => t.type === "garderobe" && t.x > en.bbox.x0 && t.x < en.bbox.x1 && t.y > en.bbox.y0 && t.y < en.bbox.y1)) { const lx = en.bbox.x1 - en.bbox.x0 >= en.bbox.y1 - en.bbox.y0; m = addItem(m, "garderobe", lx ? [(en.bbox.x0 + en.bbox.x1) / 2, en.bbox.y1 - 420] : [en.bbox.x1 - 420, (en.bbox.y0 + en.bbox.y1) / 2], { rot: lx ? 0 : 90, w: 1000 }); }
    if (ga && m.roof?.type !== "flat") m = addItem(m, "loftslem", [(ga.bbox.x0 + ga.bbox.x1) / 2, (ga.bbox.y0 + ga.bbox.y1) / 2]);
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
  // 4) Køkken uden ydervæg: åbn det mod stuen/alrummet ved siden af, så det får dagslys (åbent køkken)
  // (rumtjekket regnes på rummene før åbningen, så stue og køkken stadig står hver for sig – køkkenet låner stuens lys)
  const pre = roomChecks(m), hus = houseChecks(m); let aabnet = false;
  try { const r = openKitchen(m); if (r) { m = r.model; notes.push(r.note); aabnet = true; } } catch (e) { console.warn("åbent køkken:", e); }
  const checks = [...pre.map((c) => (aabnet && /^(køkken|koekken)$/i.test(c.navn.trim()) ? { ...c, ok: true, note: "", aabent: true } : c)), ...hus], bad = checks.filter((c) => c.ophold && !c.ok);
  if (bad.length) notes.push("Tjek: " + bad.map((c) => `${c.navn} ${c.note}`).join("; ") + ".");
  return { model: m, notes, checks };
}

/** Fjern et stykke af en væg (d0..d1 langs væggen). Åbninger i stykket forsvinder; resten følger med. */
function cutWall(m, wi, d0, d1) {
  const w = m.walls[wi], g = wallGeom(w), P = (d) => [Math.round(w.x1 + g.ux * d), Math.round(w.y1 + g.uy * d)], out = [];
  if (d0 > 300) { const b = P(d0); out.push({ ...w, x2: b[0], y2: b[1], openings: (w.openings || []).filter((o) => o.pos + o.width / 2 < d0 - 50) }); }
  if (g.len - d1 > 300) { const a = P(d1); out.push({ ...w, x1: a[0], y1: a[1], openings: (w.openings || []).filter((o) => o.pos - o.width / 2 > d1 + 50).map((o) => ({ ...o, pos: Math.round(o.pos - d1) })) }); }
  m.walls.splice(wi, 1, ...out);
}
/** Køkken helt inde i huset → åbn væggen mod stue/alrum/spisestue ved siden af. Returnerer { model, note } eller null. */
export function openKitchen(m0) {
  const rooms = detectRooms(m0), k = rooms.find((r) => /^(køkken|koekken)$/i.test(r.name.trim())); if (!k || extRuns(m0, k).length) return null;
  const m = JSON.parse(JSON.stringify(m0)), kb = k.bbox;
  for (const nb of rooms.filter((r) => /stue|alrum|spise/i.test(r.name) && extRuns(m0, r).length).sort((a, b) => b.area - a.area)) {
    const b = nb.bbox;
    for (let wi = 0; wi < m.walls.length; wi++) {
      const w = m.walls[wi]; if (w.type !== "int") continue; const horiz = Math.abs(w.y2 - w.y1) < Math.abs(w.x2 - w.x1), g = wallGeom(w);
      const c = horiz ? (w.y1 + w.y2) / 2 : (w.x1 + w.x2) / 2, [k0, k1, n0, n1] = horiz ? [kb.y0, kb.y1, b.y0, b.y1] : [kb.x0, kb.x1, b.x0, b.x1];
      const between = (Math.abs(c - k1) < TOL && Math.abs(c - n0) < TOL) || (Math.abs(c - k0) < TOL && Math.abs(c - n1) < TOL); if (!between) continue;
      const [ka, kc, na, nc, wa, wc] = horiz ? [kb.x0, kb.x1, b.x0, b.x1, Math.min(w.x1, w.x2), Math.max(w.x1, w.x2)] : [kb.y0, kb.y1, b.y0, b.y1, Math.min(w.y1, w.y2), Math.max(w.y1, w.y2)];
      const a = Math.max(ka, na, wa) + 200, e = Math.min(kc, nc, wc) - 200; if (e - a < 1200) continue;
      const d = [a, e].map((v) => (horiz ? (v - w.x1) * g.ux : (v - w.y1) * g.uy)).sort((p, q) => p - q);
      cutWall(m, wi, d[0], d[1]);
      return { model: m, note: `Køkkenet lå inde i huset uden vindue – væggen mod ${nb.name.toLowerCase()} er åbnet (${((e - a) / 1000).toFixed(1).replace(".", ",")} m), så det er et åbent køkken med dagslys.` };
    }
  }
  return null;
}
/** Sammenhæng i huset (som de AI-baserede plantegningsværktøjer tjekker): adgang, yderdør, køkken ved spiseplads. */
export function houseChecks(m) {
  const out = [], rooms = detectRooms(m), ext = m.walls.filter((w) => w.type !== "int").flatMap((w) => w.openings || []);
  if (!ext.some((o) => o.type === "door")) out.push({ navn: "Huset", ophold: true, ok: false, note: "har ingen yderdør" });
  const near = (a, b) => !(a.bbox.x0 > b.bbox.x1 + 400 || b.bbox.x0 > a.bbox.x1 + 400 || a.bbox.y0 > b.bbox.y1 + 400 || b.bbox.y0 > a.bbox.y1 + 400);
  const k = rooms.find((r) => /^(køkken|koekken)$/i.test(r.name.trim())), sp = rooms.filter((r) => /stue|alrum|spise/i.test(r.name));
  if (k && sp.length && !sp.some((r) => near(k, r))) out.push({ navn: "Køkken", ophold: true, ok: false, note: "ligger ikke ved stue eller spiseplads" });
  const sov = rooms.filter((r) => /værelse|vaerelse|sove/i.test(r.name)), bad = rooms.filter((r) => /bad|toilet/i.test(r.name));
  if (sov.length && !bad.length) out.push({ navn: "Huset", ophold: true, ok: false, note: "mangler bad/toilet" });
  return out;
}

/** Rummenes facader: [{ navn, facader:[{ nx, ny (udad), len, doer, bredDoer, vindue, x, y }] }] – til vurdering af planforslag. */
export function roomFacades(m) {
  return detectRooms(m).map((r) => {
    const rc = [(r.bbox.x0 + r.bbox.x1) / 2, (r.bbox.y0 + r.bbox.y1) / 2];
    return { navn: r.name, areal: r.area > 500 ? r.area / 1e6 : r.area, facader: extRuns(m, r).map((run) => {
      const { w, g } = run, mid = (run.d0 + run.d1) / 2, x = w.x1 + g.ux * mid, y = w.y1 + g.uy * mid, sg = Math.sign((x - rc[0]) * g.nx + (y - rc[1]) * g.ny) || 1, ops = (w.openings || []).filter((o) => inRun(o, run));
      return { nx: g.nx * sg, ny: g.ny * sg, len: run.d1 - run.d0, x, y, doer: ops.some((o) => o.type === "door" && o.width < 1400), bredDoer: ops.some((o) => o.type === "door" && o.width >= 1400), vindue: ops.some(isWin) };
    }) };
  });
}
