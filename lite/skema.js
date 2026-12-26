// Skemaer (som "schedules" i Revit): alle vægge, døre og vinduer, rum og inventar i tabeller, hvor hvert felt kan rettes –
// ét ad gangen eller for alle valgte på én gang. Rene funktioner: hver ændring giver en ny tegning. Skærmen ligger i skema-ui.js.
import { wallGeom } from "./cad.js";
import * as E from "./cad-edit.js";
import { openingSchedule } from "./cad-annot.js";
import { CATALOG } from "./cad-items.js";
import { DOORS, WINDOWS, designOf } from "./design.js";
import { finishOf, GULVE, roomsOf, setFinish, VAEGGE } from "./finishes.js";
import { applyOp, namedRooms } from "./cad-ops.js";
import { saetTykkelse, vaegensType } from "./vaegtype-ret.js";
import { samlet as DE, synlige } from "./detalje.js";

const clone = (m) => JSON.parse(JSON.stringify(m));
export const SLAG = { "": "Almindelig", dobbelt: "Dobbeltdør", skyde: "Skydedør", fold: "Foldedør" };
const valg = (o) => Object.entries(o).map(([k, v]) => [k, v.navn || v]);
/** Kolonner pr. skema: { k, navn, art: "tal|tekst|valg|ja|vis", valg, min, max } – "vis" kan ikke rettes. */
export const SKEMAER = {
  vaegge: { navn: "Vægge", kol: [{ k: "nr", navn: "Nr.", art: "vis" }, { k: "type", navn: "Type", art: "valg", valg: [["ext", "Ydervæg"], ["int", "Indervæg"]] }, { k: "laengde", navn: "Længde", art: "tal", min: 100, max: 60000 }, { k: "vtype", navn: "Vægtype", art: "vis" }, { k: "thickness", navn: "Tykkelse", art: "tal", min: 30, max: 1000 }, { k: "h", navn: "Højde", art: "tal", min: 100, max: 12000 }, { k: "baerende", navn: "Bærende", art: "valg", valg: [["", "Ukendt"], ["ja", "Ja"], ["nej", "Nej"]] }, { k: "phase", navn: "Fase", art: "valg", valg: [["", "Eksisterende"], ["ny", "Ny"]] }, { k: "note", navn: "Bemærkning", art: "tekst" }] },
  aabninger: { navn: "Døre og vinduer", kol: [{ k: "nr", navn: "Mærke", art: "vis" }, { k: "rum", navn: "Rum", art: "vis" }, { k: "style", navn: "Type", art: "valg" }, { k: "width", navn: "Bredde", art: "tal", min: 300, max: 8000 }, { k: "height", navn: "Højde", art: "tal", min: 200, max: 6000 }, { k: "sill", navn: "Brystning", art: "tal", min: 0, max: 4000 }, { k: "pos", navn: "Placering", art: "tal", min: 0, max: 60000 }, { k: "slag", navn: "Åbner som", art: "valg", valg: valg(SLAG) }, { k: "hs", navn: "Hængsel", art: "valg", valg: [["", "Side 1"], ["1", "Side 2"]] }, { k: "vend", navn: "Åbner mod", art: "valg", valg: [["", "Den ene side"], ["1", "Den anden side"]] }, { k: "note", navn: "Bemærkning", art: "tekst" }] },
  rum: { navn: "Rum", kol: [{ k: "navn", navn: "Navn", art: "tekst" }, { k: "maal", navn: "Mål", art: "vis" }, { k: "areal", navn: "Areal", art: "vis" }, { k: "gulv", navn: "Gulv", art: "valg", valg: valg(GULVE) }, { k: "vaeg", navn: "Vægge", art: "valg", valg: valg(VAEGGE) }] },
  inventar: { navn: "Inventar", kol: [{ k: "navn", navn: "Ting", art: "vis" }, { k: "rum", navn: "Rum", art: "vis" }, { k: "w", navn: "Bredde", art: "tal", min: 20, max: 12000 }, { k: "d", navn: "Dybde", art: "tal", min: 20, max: 12000 }, { k: "h", navn: "Højde", art: "tal", min: 5, max: 6000 }, { k: "z", navn: "Over gulv", art: "tal", min: 0, max: 5000 }, { k: "rot", navn: "Drejet", art: "valg", valg: [["0", "0°"], ["90", "90°"], ["180", "180°"], ["270", "270°"]] }, { k: "note", navn: "Bemærkning", art: "tekst" }] },
};
const iRum = (rooms, x, y) => rooms.find((r) => (r.rects?.length ? r.rects : [r.bbox]).some((q) => x > q.x0 - 5 && x < q.x1 + 5 && y > q.y0 - 5 && y < q.y1 + 5))?.name || "";
/** Rækkerne i et skema. id: vægge "w3", åbninger "o3:1", rum "r:Bad", inventar "i:abc". */
export function raekker(m, skema) {
  const rooms = roomsOf(m);
  if (skema === "vaegge") return (m.walls || []).map((w, i) => { let L = 0; try { L = wallGeom(w).len; } catch {} return { id: "w" + i, nr: String(i + 1), type: w.type === "int" ? "int" : "ext", vtype: vaegensType(m, w).navn, laengde: Math.round(L), thickness: Math.round(w.thickness || 0), h: Math.round(w.h || m.wallHeight || 2600), baerende: w.baerende || "", phase: w.phase || "", note: w.note || "" }; });
  if (skema === "aabninger") { const ds = designOf(m), mrk = new Map(openingSchedule(m).tags.map((t) => [`${t.i}:${t.j}`, t.code])); /* samme mærker som på planen: ens døre har samme nummer */ return (m.walls || []).flatMap((w, i) => (w.openings || []).map((o, j) => { let g; try { g = wallGeom(w); } catch { return null; } const x = w.x1 + g.ux * o.pos, y = w.y1 + g.uy * o.pos, a = (w.thickness || 300) / 2 + 150, r = [1, -1].map((s) => iRum(rooms, x + g.nx * a * s, y + g.ny * a * s)).filter(Boolean), dør = o.type === "door"; return { id: `o${i}:${j}`, art: o.type, nr: mrk.get(`${i}:${j}`) || (dør ? "D" : "V"), rum: r.length > 1 ? r.join(" / ") : (r[0] || "") + (r.length === 1 && w.type !== "int" && m.meta?.objekt?.slags !== "inde" ? " / ude" : ""), style: o.style || (dør ? (w.type === "int" ? "inder" : ds.door) : ds.window.style), stilvalg: valg(dør ? DOORS : WINDOWS), width: Math.round(o.width), height: Math.round(o.height), sill: Math.round(o.sill || 0), pos: Math.round(o.pos), slag: o.slag || "", hs: o.hs ? "1" : "", vend: o.vend ? "1" : "", note: o.note || "" }; }).filter(Boolean)); }
  if (skema === "rum") return rooms.map((r) => { const f = finishOf(m, r.name); return { id: "r:" + r.name, navn: r.name, maal: `${((r.bbox.x1 - r.bbox.x0) / 1000).toFixed(2)} × ${((r.bbox.y1 - r.bbox.y0) / 1000).toFixed(2)} m`.replace(/\./g, ","), areal: `${String(r.area).replace(".", ",")} m²`, gulv: f.gulv, vaeg: f.vaeg }; });
  return (m.items || []).map((t) => ({ id: "i:" + t.id, navn: t.navn || CATALOG[t.type]?.navn || t.type, rum: iRum(rooms, t.x, t.y), w: t.w, d: t.d, h: t.h || CATALOG[t.type]?.h || 0, z: t.z || 0, rot: String((((t.rot || 0) % 360) + 360) % 360), note: t.note || "" }));
}
/** Ret ét felt på én række. Kaster en dansk fejl, når det ikke kan lade sig gøre. */
export function ret(m, skema, id, felt, v) {
  const K = SKEMAER[skema]?.kol.find((q) => q.k === felt); if (!K || K.art === "vis") throw new Error("Det felt kan ikke rettes.");
  if (K.art === "tal") { v = Math.round(Number(String(v).replace(",", "."))); if (!Number.isFinite(v) || v < K.min || v > K.max) throw new Error(`${K.navn} skal være mellem ${K.min} og ${K.max} mm.`); }
  if (skema === "vaegge") {
    const i = +id.slice(1), w = m.walls[i]; if (!w) throw new Error("Væggen findes ikke længere.");
    if (felt === "laengde") { const g = wallGeom(w); return E.moveEndpoint(m, i, 2, [w.x1 + g.ux * v, w.y1 + g.uy * v], { orthoLock: false }); }
    if (felt === "thickness") return saetTykkelse(m, i, v); if (felt === "type") return E.updateWall(m, i, { [felt]: v });
    const n = clone(m), q = n.walls[i];
    if (felt === "h") { const top = Math.max(0, ...(q.openings || []).map((o) => (o.sill || 0) + o.height)); if (v < top) throw new Error(`Væg ${i + 1} har en åbning, der går op i ${top} mm.`); if (v === (m.wallHeight || 2600)) delete q.h; else q.h = v; } else if (v) q[felt] = v; else delete q[felt];
    return n;
  }
  if (skema === "aabninger") {
    const [i, j] = id.slice(1).split(":").map(Number), o = m.walls[i]?.openings?.[j]; if (!o) throw new Error("Åbningen findes ikke længere.");
    if (felt === "pos") return E.moveOpening(m, i, j, v);
    if (["width", "height", "sill"].includes(felt)) { const n = E.addOpening(E.removeOpening(m, i, j), i, o.pos, o.type, { ...o, [felt]: v }); return n; }
    const n = clone(m), q = n.walls[i].openings[j]; if (v === "" || v === null) delete q[felt]; else q[felt] = felt === "hs" || felt === "vend" ? true : v; if (o.type !== "door" && ["slag", "hs", "vend"].includes(felt)) throw new Error("Det gælder kun døre."); return n;
  }
  if (skema === "rum") { const navn = id.slice(2); if (felt === "navn") { const r = applyOp(m, { op: "omdoeb", rum: navn, til: v }); if (r.fejl) throw new Error(r.fejl); return r.m; } if (!namedRooms(m).some((r) => r.navn === navn)) throw new Error("Rummet findes ikke længere."); return setFinish(m, [navn], { [felt]: v }); }
  const n = clone(m), t = (n.items || []).find((q) => "i:" + q.id === id); if (!t) throw new Error("Tingen findes ikke længere."); if (felt === "rot") t.rot = +v; else if (v === "" || (felt === "z" && !v)) delete t[felt]; else t[felt] = v; return n;
}
/** Ret samme felt på mange rækker. Åbninger tages bagfra, så numrene passer hele vejen. → { m, ok, fejl[] } */
export function retFlere(m, skema, ids, felt, v) {
  let n = m, ok = 0; const fejl = [], liste = [...ids].sort((a, b) => b.localeCompare(a, "da", { numeric: true }));
  for (const id of liste) try { n = ret(n, skema, id, felt, v); ok++; } catch (e) { fejl.push(e.message); }
  return { m: n, ok, fejl: [...new Set(fejl)] };
}
/** Slet valgte rækker (vægge, åbninger, inventar). */
export function sletFlere(m, skema, ids) {
  let n = clone(m); const I = new Set(ids);
  if (skema === "vaegge") n.walls = n.walls.filter((_, i) => !I.has("w" + i)); else if (skema === "aabninger") n.walls.forEach((w, i) => { w.openings = (w.openings || []).filter((_, j) => !I.has(`o${i}:${j}`)); }); else if (skema === "inventar") n.items = n.items.filter((t) => !I.has("i:" + t.id)); else throw new Error("Rum slettes ved at fjerne vægge.");
  if (!n.walls.length) throw new Error("Der skal være mindst én væg tilbage."); return n;
}
export function csv(m, skema) { const K = SKEMAER[skema].kol, vis = (r, k) => { const c = k.k === "style" ? r.stilvalg : k.valg; return c ? c.find(([q]) => q === r[k.k])?.[1] ?? r[k.k] : r[k.k]; }; return [K.map((k) => k.navn), ...raekker(m, skema).map((r) => K.map((k) => String(vis(r, k) ?? "")))].map((l) => l.map((c) => (/[;"\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(";")).join("\n"); }

// ---------------- Flere ad gangen i planen ----------------
/** valgt = Set af "w3" og "i:abc". Flyt/kopiér/drej/slet samlet. Vægge flyttes som de er – naboer strækkes ikke. */
export function flytValgte(m, valgt, dx, dy, { kopi = false } = {}) {
  const n = clone(m), nye = new Set(), W = [...valgt].filter((k) => k[0] === "w").map((k) => +k.slice(1)), I = new Set([...valgt].filter((k) => k[0] === "i").map((k) => k.slice(2))), D = new Set([...valgt].filter((k) => k[0] === "d").map((k) => k.slice(2))); if (!W.length && !I.size && !D.size) throw new Error("Vælg noget først.");
  for (const i of W) { if (!n.walls[i]) continue; const w = kopi ? clone(n.walls[i]) : n.walls[i]; w.x1 += dx; w.x2 += dx; w.y1 += dy; w.y2 += dy; if (kopi) { n.walls.push(w); nye.add("w" + (n.walls.length - 1)); } else nye.add("w" + i); }
  for (const t of [...(n.items || [])]) if (I.has(t.id)) { const q = kopi ? { ...clone(t), id: Math.random().toString(36).slice(2, 9) } : t; q.x += dx; q.y += dy; if (kopi) n.items.push(q); nye.add("i:" + q.id); }
  for (const e of [...(n.detalje || [])]) if (D.has(e.id)) { const q = kopi ? { ...clone(e), id: Math.random().toString(36).slice(2, 9) } : e; DE.flytE(q, dx, dy); if (kopi) n.detalje.push(q); nye.add("d:" + q.id); }
  // alle vægge i et rum valgt → rummets navn følger med
  if (W.length >= 4) { const xs = W.flatMap((i) => [m.walls[i].x1, m.walls[i].x2]), ys = W.flatMap((i) => [m.walls[i].y1, m.walls[i].y2]), b = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]; for (const l of [...(n.labels || [])]) if (l.x > b[0] && l.x < b[1] && l.y > b[2] && l.y < b[3]) { if (kopi) n.labels.push({ ...l, x: l.x + dx, y: l.y + dy }); else { l.x += dx; l.y += dy; } } }
  return { m: n, valgt: nye };
}
export function drejValgte(m, valgt) {
  const n = clone(m), pts = [], W = [], I = [], D = []; for (const k of valgt) { if (k[0] === "d") { const e = (n.detalje || []).find((q) => "d:" + q.id === k); if (e) { D.push(e); const b = DE.boks(e); pts.push([b.x0, b.y0], [b.x1, b.y1]); } } else if (k[0] === "w" && n.walls[+k.slice(1)]) { const w = n.walls[+k.slice(1)]; W.push(w); pts.push([w.x1, w.y1], [w.x2, w.y2]); } else { const t = (n.items || []).find((q) => "i:" + q.id === k); if (t) { I.push(t); pts.push([t.x, t.y]); } } } if (!pts.length) throw new Error("Vælg noget først.");
  const cx = (Math.min(...pts.map((p) => p[0])) + Math.max(...pts.map((p) => p[0]))) / 2, cy = (Math.min(...pts.map((p) => p[1])) + Math.max(...pts.map((p) => p[1]))) / 2, r = (x, y) => [Math.round(cx - (y - cy)), Math.round(cy + (x - cx))];
  for (const w of W) { [w.x1, w.y1] = r(w.x1, w.y1); [w.x2, w.y2] = r(w.x2, w.y2); } for (const t of I) { [t.x, t.y] = r(t.x, t.y); t.rot = ((t.rot || 0) + 90) % 360; } for (const e of D) DE.drejE(e, cx, cy); return n;
}
export function sletValgte(m, valgt) { const n = clone(m); n.walls = n.walls.filter((_, i) => !valgt.has("w" + i)); n.items = (n.items || []).filter((t) => !valgt.has("i:" + t.id)); if (n.detalje) n.detalje = n.detalje.filter((e) => !valgt.has("d:" + e.id)); return n; }
/** Ramme som i AutoCAD: trukket mod højre tages det, der ligger helt inde; trukket mod venstre (kryds) alt, rammen rører. */
export function iFirkant(m, a, b, kryds = b[0] < a[0]) { const x0 = Math.min(a[0], b[0]), x1 = Math.max(a[0], b[0]), y0 = Math.min(a[1], b[1]), y1 = Math.max(a[1], b[1]), inde = (x, y) => x >= x0 && x <= x1 && y >= y0 && y <= y1, s = new Set(); (m.walls || []).forEach((w, i) => { if (inde(w.x1, w.y1) && inde(w.x2, w.y2)) s.add("w" + i); else if (kryds) { for (let k = 0; k <= 60; k++) if (inde(w.x1 + ((w.x2 - w.x1) * k) / 60, w.y1 + ((w.y2 - w.y1) * k) / 60)) { s.add("w" + i); break; } } }); for (const t of m.items || []) { const h = (t.rot || 0) % 180 === 90, w = (h ? t.d : t.w) / 2, d = (h ? t.w : t.d) / 2; if (kryds ? t.x + w > x0 && t.x - w < x1 && t.y + d > y0 && t.y - d < y1 : inde(t.x - w, t.y - d) && inde(t.x + w, t.y + d)) s.add("i:" + t.id); } for (const e of synlige(m)) { const b = DE.boks(e); if (kryds ? b.x1 > x0 && b.x0 < x1 && b.y1 > y0 && b.y0 < y1 : inde(b.x0, b.y0) && inde(b.x1, b.y1)) s.add("d:" + e.id); } return s; }
