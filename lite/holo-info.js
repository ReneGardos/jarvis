// Hologrammets "viden" om huset: hvad er det, man har trykket på (mål, materiale, rum), byggetrinene,
// inventar på alle etager, udestuens glas og tag, grunden med udhuse – og forskellen på før og efter et forslag.
// Rene funktioner (ingen DOM, ingen three.js) – testes i node.
import { typeAf } from "./vaegtyper.js";
import { wallGeom, along, floorsOf, DECK } from "./cad.js";
import { CATALOG } from "./cad-items.js";
import { namedRooms } from "./cad-ops.js";
import { designOf, FACADES, COVERS, WINDOWS, FRAMES, GLASS, DOORS } from "./design.js";
import { diffModel } from "./plan-improve.js";
import { siteParts } from "./site-elements.js";

/** Byggetrin i den rækkefølge, et hus rejses. */
export const BUILD_STEPS = [["slab", "Gulv", "Fundament og gulv"], ["ext", "Ydervægge", "Ydervægge med vinduer og døre"], ["int", "Indervægge", "Indervægge"], ["roof", "Tag", "Tag"], ["inv", "Inventar", "Inventar og møbler"]];

const dk = (v, n = 2) => (Math.round(v * 10 ** n) / 10 ** n).toFixed(n).replace(".", ",");
const mtr = (mm) => `${dk(mm / 1000)} m`;
const cm = (mm) => `${Math.round(mm / 10)} cm`;
const WALL_MAT = { hulmur: "Hulmur (tegl, isolering, bagmur)", letbeton: "Letbeton med isolering og puds", traeskelet: "Træskelet med isolering", betonsandwich: "Betonsandwich-element", clt: "Massivtræ (CLT)" };
const ROOF_NAME = { gable: "Saddeltag", hip: "Valmtag", mono: "Ensidigt tag", flat: "Fladt tag" };

/** Hvilket rum ligger punktet i? Mindste rum, hvis ramme rummer punktet. */
export function roomAt(m, x, y, rooms = namedRooms(m)) {
  let best = null, ba = Infinity;
  for (const r of rooms) { const b = r.bbox; if (x < b.x0 - 60 || x > b.x1 + 60 || y < b.y0 - 60 || y > b.y1 + 60) continue; const a = (b.x1 - b.x0) * (b.y1 - b.y0); if (a < ba) { ba = a; best = r; } }
  return best;
}

/** Rummene på hver side af et punkt på en væg (null = ude). */
export function wallRooms(m, i, pos = null, rooms = namedRooms(m)) {
  const w = m.walls?.[i]; if (!w) return [];
  const g = wallGeom(w), [x, y] = along(w, pos ?? g.len / 2, g), off = (w.thickness || (w.type === "int" ? 108 : 300)) / 2 + 350;
  const a = roomAt(m, x + g.nx * off, y + g.ny * off, rooms), b = roomAt(m, x - g.nx * off, y - g.ny * off, rooms);
  return a && b && a.navn === b.navn ? [a] : [a, b];
}
const roomText = (rs, ext) => { const n = rs.filter(Boolean).map((r) => r.navn); return n.length === 2 ? `Mellem ${n[0]} og ${n[1]}` : n.length ? (ext ? `${n[0]} · mod det fri` : n[0]) : "–"; };

/** Alt inventar i huset med etage og højde over gulv (mm). Stueplanets ligger i m.items, øvre etagers i m.levels[k].items. */
export function allItems(m) {
  const H = m?.wallHeight || 2600, step = H + DECK, out = [];
  (m?.items || []).forEach((t, i) => out.push({ ...t, floor: 0, z: 0, idx: i }));
  for (let k = 1; k < floorsOf(m); k++) (m.levels?.[k]?.items || []).forEach((t, i) => out.push({ ...t, floor: k, z: step * k, idx: i }));
  return out.map((t) => { const c = CATALOG[t.type] || { navn: t.type, w: 600, d: 600, h: 800 }; return { ...t, navn: c.navn, w: t.w || c.w, d: t.d || c.d, h: t.type === "trappe" ? H + (floorsOf(m) > 1 ? DECK : 0) : c.h, kat: c.kat }; });
}

/**
 * Hvad er der trykket på? pick = { kind: "wall"|"opening"|"item"|"roof"|"udhus"|"grund"|"site", i, j }.
 * Returnerer { titel, rum, linjer: [[navn, værdi]] } eller null.
 */
export function inspect(m, pick) {
  if (!m || !pick) return null;
  const rooms = namedRooms(m), d = designOf(m), H = m.wallHeight || 2600, etager = floorsOf(m);
  if (pick.kind === "wall") {
    const w = m.walls?.[pick.i]; if (!w) return null;
    const g = wallGeom(w), ext = w.type !== "int", t = w.thickness || (ext ? 300 : 108), rs = wallRooms(m, pick.i, null, rooms), let_ = ext && (w.openings || []).some((o) => o.glasvaeg);
    const hul = (w.openings || []).reduce((a, o) => a + o.width * o.height, 0) / 1e6, areal = (g.len * (ext ? H * etager + DECK * (etager - 1) : H)) / 1e6 - hul;
    return { titel: let_ ? "Glasvæg (udestue)" : ext ? "Ydervæg" : "Indervæg", rum: roomText(rs, ext), linjer: [["Længde", mtr(g.len)], ["Højde", mtr(ext ? H * etager + DECK * (etager - 1) : H)], ["Tykkelse", cm(t)], ["Vægflade", `${dk(Math.max(0, areal), 1)} m²`],
      ["Materiale", let_ ? "Let konstruktion med glas fra gulv til tag" : typeAf(m, w.vt) ? typeAf(m, w.vt).navn : ext ? `${WALL_MAT[m.build?.ext] || WALL_MAT.hulmur} · ${FACADES[d.facade]?.navn || "facade"}` : m.build?.int === "letbeton" ? "Letbeton, pudset" : "Gips på stål- eller træskelet"],
      ["Åbninger", String((w.openings || []).length)], ...(w.phase === "ny" ? [["Fase", "Ny (tilbygning)"]] : [])] };
  }
  if (pick.kind === "opening") {
    const w = m.walls?.[pick.i], o = w?.openings?.[pick.j]; if (!o) return null;
    const door = o.type === "door", rs = wallRooms(m, pick.i, o.pos, rooms), ext = w.type !== "int";
    const titel = o.glasvaeg ? "Glasparti" : door ? (ext ? "Yderdør" : "Indvendig dør") : "Vindue";
    const type = o.glasvaeg ? "Fast glas fra gulv til tag" : door ? (ext ? DOORS[o.style || d.door]?.navn || "Yderdør" : o.width >= 1500 ? "Dobbeltdør" : "Glat dør") : WINDOWS[o.style || d.window.style]?.navn || "Vindue";
    return { titel, rum: roomText(rs, ext), linjer: [["Bredde × højde", `${cm(o.width)} × ${cm(o.height)}`], ...(door ? [] : [["Brystning", cm(o.sill || 0)]]), ["Glasareal", door && !ext ? "–" : `${dk((o.width * o.height * (door ? 0.6 : 0.8)) / 1e6, 1)} m²`], ["Type", type],
      ...(door && !ext ? [] : [["Materiale", `${FRAMES[d.window.frame]?.navn || "Træ"} · ${GLASS[d.window.glass]?.navn || "3-lags energi"}`]]), ["Sidder i", ext ? "ydervæg" : "indervæg"]] };
  }
  if (pick.kind === "item") {
    const t = allItems(m).find((x) => x.floor === (pick.floor || 0) && x.idx === pick.i); if (!t) return null;
    const lv = t.floor ? { ...m, walls: [...m.walls.filter((w) => w.type !== "int"), ...(m.levels?.[t.floor]?.walls || m.walls.filter((w) => w.type === "int"))], labels: m.levels?.[t.floor]?.labels || m.labels } : m;
    const r = roomAt(lv, t.x, t.y, t.floor ? namedRooms(lv) : rooms);
    return { titel: t.navn, rum: r?.navn || "–", linjer: [["Mål (b × d × h)", `${cm(t.w)} × ${cm(t.d)} × ${cm(t.h)}`], ["Type", t.kat || "Inventar"], ["Etage", t.floor ? `${t.floor}. sal` : "Stue"], ["Drejet", `${t.rot || 0}°`]] };
  }
  if (pick.kind === "roof") {
    const r = m.roof || { type: "flat" }, flat = r.type === "flat";
    return { titel: ROOF_NAME[r.type] || "Tag", rum: "Hele huset", linjer: [["Hældning", flat ? "ca. 1,5° (fald mod afløb)" : `${r.pitch ?? 30}°`], ["Udhæng", cm(r.overhang ?? 400)], ["Tagdækning", COVERS[d.cover]?.navn || "–"], ...(m.roofParts?.some((p) => p.tilbyg) ? [[m.roofParts.some((p) => p.floej) ? "Fløj" : "Tilbygning", m.roofParts.every((p) => !p.tilbyg || p.type === "flat") ? "Eget fladt tag" : "Eget tag i ét plan"]] : [])] };
  }
  if (pick.kind === "annex") {
    const p = (m.roofParts || []).filter((x) => x.tilbyg)[pick.i]; if (!p) return null;
    return { titel: "Udestue / tilbygning", rum: (m.meta?.tilbygning || [])[pick.i] || (m.meta?.tilbygning || [])[0] || "Tilbygning", linjer: [["Mål", `${dk((p.x1 - p.x0) / 1000, 1)} × ${dk((p.y1 - p.y0) / 1000, 1)} m`], ["Areal", `${dk(((p.x1 - p.x0) * (p.y1 - p.y0)) / 1e6, 1)} m²`], ["Tag", "Fladt, let tag"], ["Vægge", "Glas fra gulv til tag"]] };
  }
  if (pick.kind === "udhus") {
    const u = m.site?.udhuse?.[pick.i]; if (!u) return null;
    const xs = u.pts.map((p) => p[0]), ys = u.pts.map((p) => p[1]);
    return { titel: u.type || "Udhus", rum: "På grunden", linjer: [["Mål", `${dk((Math.max(...xs) - Math.min(...xs)) / 1000, 1)} × ${dk((Math.max(...ys) - Math.min(...ys)) / 1000, 1)} m`], ["Areal", `${u.areal ?? dk(polyArea(u.pts) / 1e6, 1)} m²`], ["Højde (anslået)", mtr(outHeight(u.type))], ["Kilde", "Kort/luftfoto"]] };
  }
  if (pick.kind === "site") {
    const e = siteParts(m)[pick.i]; if (!e) return null;
    return { titel: e.navn, rum: "På grunden", linjer: [["Mål", `${dk((e.x1 - e.x0) / 1000, 1)} × ${dk((e.y1 - e.y0) / 1000, 1)} m`], ["Areal", `${dk(e.areal, 1)} m²`], ["Belægning", e.belaegning]] };
  }
  if (pick.kind === "grund") {
    const gp = m.site?.grundPts; if (!gp?.length) return null;
    return { titel: "Grunden", rum: m.site.adresse || "–", linjer: [["Areal", `${m.site.grund ?? Math.round(polyArea(gp) / 1e6)} m²`], ["Udhuse", String((m.site.udhuse || []).length)], ...(m.site.byggeret?.rest_m2 != null ? [["Rest byggeret", `${m.site.byggeret.rest_m2} m²`]] : [])] };
  }
  return null;
}

export const polyArea = (pts) => Math.abs((pts || []).reduce((a, p, i) => { const q = pts[(i + 1) % pts.length]; return a + p[0] * q[1] - q[0] * p[1]; }, 0)) / 2;
export const outHeight = (type) => (type === "Huset" ? 3000 : /garage/i.test(type || "") ? 2500 : /carport|overdæk/i.test(type || "") ? 2300 : 2200);

/** Glaspartier (udestue): fire hjørner pr. rude i mm, midt i væggen. */
export function glassPanes(m) {
  const out = [];
  (m?.walls || []).forEach((w, wi) => { const g = wallGeom(w); for (const o of w.openings || []) { if (!o.glasvaeg) continue; const [x0, y0] = along(w, o.pos - o.width / 2, g), [x1, y1] = along(w, o.pos + o.width / 2, g), z0 = o.sill || 0, z1 = z0 + o.height; out.push({ wi, pts: [[x0, y0, z0], [x1, y1, z0], [x1, y1, z1], [x0, y0, z1]] }); } });
  return out;
}

/** Udestuer/tilbygninger med eget fladt tag: rektangel, navn og taghøjde (mm). */
export function annexParts(m) {
  const H = m?.wallHeight || 2600;
  return (m?.roofParts || []).filter((p) => p.tilbyg).map((p, i) => ({ i, x0: p.x0, y0: p.y0, x1: p.x1, y1: p.y1, z: H, navn: (m.meta?.tilbygning || [])[i] || (m.meta?.tilbygning || [])[0] || "Tilbygning", areal: Math.round(((p.x1 - p.x0) * (p.y1 - p.y0)) / 1e5) / 10 }));
}

/** Grunden om huset: skel, udhuse (med højde) og elementer som terrasse og indkørsel. null uden grund-data. */
export function siteGeometry(m) {
  const s = m?.site; if (!s) return null;
  const grund = s.grundPts?.length > 2 ? s.grundPts : null, udhuse = (s.udhuse || []).filter((u) => u.pts?.length > 2).map((u, i) => ({ i, type: u.type || "Udhus", pts: u.pts, h: outHeight(u.type), aaben: /carport|overdæk/i.test(u.type || "") }));
  const dele = siteParts(m);
  if (!grund && !udhuse.length && !dele.length) return null;
  const all = [...(grund || []), ...udhuse.flatMap((u) => u.pts), ...dele.flatMap((e) => [[e.x0, e.y0], [e.x1, e.y1]])], xs = all.map((p) => p[0]), ys = all.map((p) => p[1]);
  return { grund, udhuse, dele, box: { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) } };
}

// Træk de stykker fra et vægstykke, som også findes i det andet hus (samme linje) – så en væg, der bare er blevet
// kortere, ikke tæller som "ny væg + væg væk", men kun det stykke, der reelt er fjernet eller kommet til.
function minusWalls(w, others) {
  const L = Math.hypot(w.x2 - w.x1, w.y2 - w.y1); if (L < 1) return [];
  const ux = (w.x2 - w.x1) / L, uy = (w.y2 - w.y1) / L; let keep = [[0, L]];
  for (const o of others) {
    const d1 = Math.abs(-(o.x1 - w.x1) * uy + (o.y1 - w.y1) * ux), d2 = Math.abs(-(o.x2 - w.x1) * uy + (o.y2 - w.y1) * ux); if (d1 > 60 || d2 > 60) continue;
    const t1 = (o.x1 - w.x1) * ux + (o.y1 - w.y1) * uy, t2 = (o.x2 - w.x1) * ux + (o.y2 - w.y1) * uy, a = Math.min(t1, t2) - 20, z = Math.max(t1, t2) + 20;
    keep = keep.flatMap(([p, q]) => (z <= p || a >= q ? [[p, q]] : [[p, Math.min(q, a)], [Math.max(p, z), q]].filter(([m, n]) => n - m > 150)));
  }
  return keep.map(([p, q]) => ({ x1: Math.round(w.x1 + ux * p), y1: Math.round(w.y1 + uy * p), x2: Math.round(w.x1 + ux * q), y2: Math.round(w.y1 + uy * q), t: w.thickness || (w.type === "int" ? 108 : 300) }));
}

/** Før/efter: hvad skal lyse op i hologrammet? Vægge som linjestykker, åbninger og møbler som punkter (mm). */
export function compareMarks(before, after) {
  const d = diffModel(before, after);
  const marks = { nye: d.nyeVaegge.flatMap((w) => minusWalls(w, before?.walls || [])), vaek: d.vaekVaegge.flatMap((w) => minusWalls(w, after?.walls || [])), aabninger: d.nyeAabninger.map((o) => ({ x: o.x, y: o.y, type: o.type, width: o.width })), moebler: d.nyeMoebler.map((t) => ({ x: t.x, y: t.y, w: t.w, d: t.d, rot: t.rot || 0, type: t.type })), navne: d.nyeNavne.map((l) => ({ x: l.x, y: l.y, text: l.text })) };
  const n = marks.nye.length + marks.vaek.length + marks.aabninger.length + marks.moebler.length + marks.navne.length;
  const fl = (k, en, fl_) => (k ? `${k} ${k === 1 ? en : fl_}` : null);
  const dele = [fl(marks.vaek.length, "væg væk", "vægge væk"), fl(marks.nye.length, "ny væg", "nye vægge"), fl(marks.aabninger.length, "ny åbning", "nye åbninger"), fl(marks.moebler.length, "nyt møbel", "nye møbler"), fl(marks.navne.length, "nyt rumnavn", "nye rumnavne")].filter(Boolean);
  return { ...marks, antal: n, tekst: dele.join(" · ") || "Ingen synlige ændringer" };
}

/**
 * Dørtjek: alle døre i stueplanet med, hvilke rum de forbinder – så de kan holdes op mod den rigtige plantegning.
 * Returnerer { doere: [{ i, j, x, y, bredde, yder, gaet, mellem, dobbelt }], udenDoer: [rumnavne], tegnet, gaet }.
 */
export function doorCheck(m) {
  const rooms = namedRooms(m), doere = [];
  (m?.walls || []).forEach((w, i) => { const g = wallGeom(w); (w.openings || []).forEach((o, j) => { if (o.type !== "door") return;
    const [x, y] = along(w, o.pos, g), rs = wallRooms(m, i, o.pos, rooms).filter(Boolean).map((r) => r.navn), yder = w.type !== "int";
    doere.push({ i, j, x: Math.round(x), y: Math.round(y), bredde: o.width, yder, gaet: !!o.gaet, aaben: !!o.open, hoved: !!o.hoved, rum: rs, mellem: rs.length === 2 ? `${rs[0]} ↔ ${rs[1]}` : rs.length ? `${rs[0]} ↔ ${yder ? "ude" : "?"}` : yder ? "Yderdør" : "Indvendig dør" }); }); });
  // To døre mellem de samme to rum er ofte én dør, der er aflæst eller sat to gange
  const par = {}; for (const d of doere) if (d.rum.length === 2) { const k = [...d.rum].sort().join("|"); (par[k] ||= []).push(d); }
  for (const l of Object.values(par)) if (l.length > 1) l.forEach((d) => (d.dobbelt = l.length));
  const med = new Set(doere.flatMap((d) => d.rum));
  doere.sort((a, b) => a.mellem.localeCompare(b.mellem, "da"));
  return { doere, udenDoer: rooms.map((r) => r.navn).filter((n) => !med.has(n)), tegnet: doere.filter((d) => !d.gaet).length, gaet: doere.filter((d) => d.gaet).length };
}
/** Fjern alle døre, Jarvis selv har sat (mærket "gaet"). Returnerer samme model, hvis der ingen er. */
export function removeGuessedDoors(m) {
  if (!(m?.walls || []).some((w) => (w.openings || []).some((o) => o.type === "door" && o.gaet))) return m;
  return { ...m, walls: m.walls.map((w) => ({ ...w, openings: (w.openings || []).filter((o) => !(o.type === "door" && o.gaet)) })) };
}
