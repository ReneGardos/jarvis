// Etager: hver øvre etage kan have sin egen plan (indervægge, rumnavne, inventar og vinduer).
// Ydervæggene er fælles for hele huset og rettes i stueplanet.
import { upperOpenings, floorsOf, bounds, DECK, annexRects, annexSeams, isAnnexWall } from "./cad.js";
import { slabRects } from "./roof3d.js";
import { itemBox } from "./cad-items.js";

const clone = (x) => JSON.parse(JSON.stringify(x ?? null));
export const levelName = (k) => (k ? `${k}. sal` : "Stue");
/** Er loftet taget i brug? Så har det sin egen plan øverst, gemt i m.levels.tag. */
export const harLoft = (m) => !!m?.roof?.tagetage && !!m.roof.type && m.roof.type !== "flat" && !m.roof.ingen && !m._loft;
/** Antal planer, man kan tegne i: etagerne og tagetagen. */
export const antalPlaner = (m) => floorsOf(m) + (harLoft(m) ? 1 : 0);
export const planNavn = (m, k) => (k >= floorsOf(m) && harLoft(m) ? "Tagetage" : levelName(k));

// Planen for én etage som en almindelig model, planeditoren kan tegne i
export function levelView(m, k) {
  const loft = !!k && k === floorsOf(m) && harLoft(m); if (!m || !k || (k >= floorsOf(m) && !loft)) return m;
  const lv = (loft ? m.levels?.tag || { ext: [], walls: [], labels: [] } : m.levels?.[k]) || {}, ext = (m.walls || []).filter((w) => w.type !== "int"), ints = (m.walls || []).filter((w) => w.type === "int");
  // Udestue og garage er kun i stueplan: deres vægge er ikke med heroppe, og huset får sin egen ydervæg over deres tag
  const egne = ext.filter((w) => !isAnnexWall(m, w)), hb = bounds({ walls: egne.length ? egne : ext }), klem = (v, a, b) => Math.max(a, Math.min(b, v)), klip = (s) => ({ x1: klem(s.x1, hb.minX, hb.maxX), y1: klem(s.y1, hb.minY, hb.maxY), x2: klem(s.x2, hb.minX, hb.maxX), y2: klem(s.y2, hb.minY, hb.maxY) });
  const ax = annexRects(m), lav = (w) => ax.length > 0 && isAnnexWall(m, w, ax), tyk = ext.find((w) => !lav(w))?.thickness || 300, naht = ax.length ? annexSeams(m, ax).map(klip).map((s) => ({ ...s, type: "int", facade: true, naht: true, thickness: tyk, openings: [] })) : [];
  const walls = [...ext.map((w, i) => (lav(w) ? null : { ...w, openings: clone(lv.ext?.[i]) || (loft ? [] : (w.openings || []).map(upperOpenings)) })).filter(Boolean), ...naht, ...(lv.walls ? clone(lv.walls) : clone(ints))];
  const { levels, floors, ...rest } = m;
  return { ...rest, walls, labels: clone(lv.labels) || clone(m.labels) || [], items: clone(lv.items) || [], detalje: clone(lv.detalje) || [], bindinger: clone(lv.bindinger) || [], inst: m.inst?.etager?.[k], ...(loft ? { _loft: true, _floors: floorsOf(m) } : {}), nedefra: (k > 1 ? m.levels?.[k - 1]?.items || [] : m.items || []).filter((t) => t.type === "trappe").map((t) => ({ w: 900, d: 3000, ...t })), _level: k };
}

// Gem en rettet etageplan tilbage i huset. Ydervæggenes placering kan ikke flyttes fra en øvre etage – kun deres vinduer.
export function mergeLevel(m, k, edited) {
  if (!m || !k || !edited) return edited || m;
  const alle = (m.walls || []).filter((w) => w.type !== "int"), ax = annexRects(m), lav = (w) => ax.length > 0 && isAnnexWall(m, w, ax), ext = alle.filter((w) => !lav(w)), eExt = (edited.walls || []).filter((w) => w.type !== "int");
  const same = eExt.length === ext.length && eExt.every((w, i) => Math.abs(w.x1 - ext[i].x1) + Math.abs(w.y1 - ext[i].y1) + Math.abs(w.x2 - ext[i].x2) + Math.abs(w.y2 - ext[i].y2) < 2);
  if (k === floorsOf(m) && harLoft(m)) k = "tag";
  const prev = m.levels?.[k] || {};
  const lv = { ...(prev.trappe ? { trappe: prev.trappe } : {}), ...(prev.floeje ? { floeje: prev.floeje } : {}), ext: same ? alle.map((w, i) => (lav(w) ? prev.ext?.[i] || [] : clone(eExt[ext.indexOf(w)].openings) || [])) : prev.ext, walls: clone((edited.walls || []).filter((w) => w.type === "int" && !w.naht)), labels: clone(edited.labels) || [], items: clone(edited.items) || [] };
  if (edited.detalje?.length) lv.detalje = clone(edited.detalje); if (edited.bindinger?.length) lv.bindinger = clone(edited.bindinger);
  // En lås til en ydervæg har brug for væggens mærke, og ydervæggene ligger i stueplanet
  const maerker = same && eExt.some((w, i) => w.bid && !ext[i].bid) ? { walls: m.walls.map((w) => { const i = ext.indexOf(w); return i >= 0 && eExt[i].bid && !w.bid ? { ...w, bid: eExt[i].bid } : w; }) } : {};
  return { ...m, ...maerker, ...(edited.vtyper ? { vtyper: [...(m.vtyper || []).filter((t) => !edited.vtyper.some((q) => q.id === t.id)), ...clone(edited.vtyper)] } : {}), ...(edited.lag ? { lag: clone(edited.lag) } : {}), ...(edited.rev ? { rev: clone(edited.rev) } : {}), ...(edited.mlag ? { mlag: clone(edited.mlag) } : {}), levels: { ...(m.levels || {}), [k]: lv } };
}

// Sæt en trappe i øvre plan samme sted som i stueplanet, så hullet i dækket passer
export function stairsOf(m) { return (m?.items || []).filter((it) => it.type === "trappe"); }

const floorH = (m) => (m?._stacked ? m.floorHeight : m?.wallHeight) || 2600;
/** Inventaret på én etage (0 = stue). */
export const itemsOn = (m, k) => (k ? m?.levels?.[k]?.items || [] : m?.items || []);
/** Hullerne i dækket over etage k-1: dér, hvor trapperne nedefra kommer op (med 5 cm luft). */
export function stairHoles(m, k) {
  return itemsOn(m, k - 1).filter((t) => t.type === "trappe").map((t) => { const b = itemBox({ w: 900, d: 3000, ...t }); return { x0: b.x0 - 50, y0: b.y0 - 50, x1: b.x1 + 50, y1: b.y1 + 50 }; });
}
// Et rektangel minus et hul = op til fire rektangler rundt om hullet
export const cut = (r, h) => { const x0 = Math.max(r.x0, h.x0), x1 = Math.min(r.x1, h.x1), y0 = Math.max(r.y0, h.y0), y1 = Math.min(r.y1, h.y1); if (x0 >= x1 || y0 >= y1) return [r];
  return [{ x0: r.x0, y0: r.y0, x1: r.x1, y1: y0 }, { x0: r.x0, y0: y1, x1: r.x1, y1: r.y1 }, { x0: r.x0, y0, x1: x0, y1 }, { x0: x1, y0, x1: r.x1, y1 }].filter((q) => q.x1 - q.x0 > 1 && q.y1 - q.y0 > 1); };
/**
 * Etagedækkene i et hus med flere etager: ét pr. etageskel, som plader rundt om trappehullerne.
 * Returnerer [{ k (etagen ovenpå), z0, z1 (mm), rects, holes }]. Tom liste for huse i ét plan.
 */
export function deckPlates(m) {
  const n = floorsOf(m); if (!m?.walls?.length || n < 2) return [];
  const H = floorH(m), step = H + DECK, b = bounds({ walls: m.walls.filter((w) => w.type !== "int") });
  const base = slabRects(m) || [{ x0: b.minX, y0: b.minY, x1: b.maxX, y1: b.maxY }], out = [];
  // intet dæk over udestuen (den er i ét plan)
  for (let k = 1; k < n; k++) { const holes = stairHoles(m, k); let rects = base.map((r) => ({ ...r })); for (const h of [...annexRects(m).map((a) => { const e = a.floej ? 0 : 300; return { x0: a.x0 - e, y0: a.y0 - e, x1: a.x1 + e, y1: a.y1 + e }; }), ...holes]) rects = rects.flatMap((r) => cut(r, h)); out.push({ k, z0: step * k - DECK, z1: step * k, rects, holes }); }
  return out;
}
/** Inventar på øvre etager med højden (z, mm) af det gulv, det står på. */
export function upperItems(m) {
  const step = floorH(m) + DECK, out = [];
  for (let k = 1; k < floorsOf(m); k++) for (const t of itemsOn(m, k)) out.push({ ...t, floor: k, z: step * k });
  return out;
}
/** Hvor højt skal en trappe på etage k nå? Op til næste gulv, hvis der er en etage over – ellers én etagehøjde. */
export const stairRise = (m, k = 0) => floorH(m) + (k < antalPlaner(m) - 1 ? DECK : 0);

/** Antal trin, så hvert trin er højst 20 cm. Bruges af 3D, hologram og fotobilleder, så trappen er ens overalt. */
export const stairSteps = (hoejde) => Math.max(3, Math.ceil(hoejde / 200));

/** Vejen op ad trappen i planen, som pilen på tegningen: [x, y]. rot 0 = op ad papiret (nord), 90 = mod venstre, 180 = ned, 270 = mod højre. */
export const stairDir = (t) => [[0, 1], [-1, 0], [0, -1], [1, 0]][((Math.round((t?.rot || 0) / 90) % 4) + 4) % 4];
