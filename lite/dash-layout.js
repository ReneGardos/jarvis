// Forsidens opsætning – rene funktioner (ingen DOM), så de kan testes.
// Hver bruger har én opsætning pr. skærmtype (mobil, iPad, computer):
//   { order, hidden, collapsed, size: {key: 1..3}, mode: "grid"|"free", pos: {key: {x, y, w}} }
// grid = symmetrisk gitter (kortene passer sammen); free = fri placering (x og w i % af bredden, y i px).

export const DEVICES = { mobile: "Mobil", tablet: "iPad", desktop: "Computer" };
export const COLS = { mobile: 2, tablet: 2, desktop: 3 };
export const HEIGHTS = ["compact", "normal", "tall"];
/** Standardbredde: fuld bredde på telefon, ellers 1 kolonne (store kort 2). Ren funktion. */
export const defaultSize = (key, device) => device === "mobile" ? 2 : ["kpis", "quick"].includes(key) ? 3 : ["agents", "runs", "money"].includes(key) ? 2 : 1;
export const PREVIEW_WIDTH = { mobile: 390, tablet: 820, desktop: null };

export function deviceOf(width) {
  return width < 768 ? "mobile" : width < 1100 ? "tablet" : "desktop";
}

const uniq = (a) => [...new Set(a)];

/** Gør en gemt opsætning gyldig: ukendte kort fjernes, nye kort kommer til sidst, gamle formater migreres. */
export function normalize(raw, keys, device = "desktop") {
  const src = raw && (raw[device] || (raw.order ? raw : null)) || {};
  const known = new Set(keys);
  const order = uniq((src.order || []).filter((k) => known.has(k)));
  for (const k of keys) if (!order.includes(k)) order.push(k);
  const size = {};
  for (const [k, v] of Object.entries(src.size || {})) if (known.has(k)) size[k] = clampSize(v, COLS[device]);
  const pos = {};
  for (const [k, p] of Object.entries(src.pos || {})) {
    if (known.has(k) && p && Number.isFinite(+p.x) && Number.isFinite(+p.y)) {
      pos[k] = { x: clamp(+p.x, 0, 95), y: Math.max(0, Math.round(+p.y)), w: clamp(+p.w || 100 / COLS[device], 15, 100) };
    }
  }
  const height = {};
  for (const [k, v] of Object.entries(src.height || {})) if (known.has(k) && HEIGHTS.includes(v) && v !== "normal") height[k] = v;
  return {
    order, height,
    hidden: uniq((src.hidden || []).filter((k) => known.has(k))),
    collapsed: uniq((src.collapsed || []).filter((k) => known.has(k))),
    size, pos,
    mode: src.mode === "free" ? "free" : "grid",
  };
}

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
export const clampSize = (v, cols) => clamp(Math.round(+v || 1), 1, Math.max(1, cols));

/** Gemmer én skærmtypes opsætning ind i brugerens samlede opsætning (de andre skærme røres ikke). */
export function store(raw, device, l) {
  const base = raw && !raw.order ? { ...raw } : {};          // gammelt format → nyt
  base[device] = { order: l.order, hidden: l.hidden, collapsed: l.collapsed, size: l.size, pos: l.pos, mode: l.mode, height: l.height || {} };
  base.v = 2;
  return base;
}

/** Flyt et kort til en ny plads i rækkefølgen. */
export function reorder(order, key, toIndex) {
  const o = order.filter((k) => k !== key);
  o.splice(clamp(toIndex, 0, o.length), 0, key);
  return o;
}

export const toggleIn = (list, key) => (list.includes(key) ? list.filter((k) => k !== key) : [...list, key]);

/** "Gør symmetrisk": rækkefølgen sættes efter hvor kortene står (oppefra, venstre mod højre), og gitteret bruges igen. */
export function symmetric(l) {
  const at = (k) => l.pos[k] || { x: 0, y: Number.MAX_SAFE_INTEGER };
  const order = [...l.order].sort((a, b) => {
    const pa = at(a), pb = at(b);
    return Math.abs(pa.y - pb.y) > 40 ? pa.y - pb.y : pa.x - pb.x;
  });
  return { ...l, order, mode: "grid" };
}

/** Fra gitter til fri placering: tag kortenes nuværende placering (målt i px) som udgangspunkt. */
export function freeFromRects(l, rects, containerWidth) {
  const pos = { ...l.pos };
  for (const [k, r] of Object.entries(rects)) {
    pos[k] = { x: +(r.left / containerWidth * 100).toFixed(2), y: Math.round(r.top), w: +(r.width / containerWidth * 100).toFixed(2) };
  }
  return { ...l, pos, mode: "free" };
}

/** Træk i fri tilstand: ny position, holdt inden for bredden og (valgfrit) fanget til et 8 px-net. */
export function dragFree(p, dxPct, dyPx, snap = true) {
  const x = clamp(p.x + dxPct, 0, 100 - Math.min(p.w, 100));
  const y = Math.max(0, p.y + dyPx);
  return { ...p, x: snap ? Math.round(x * 2) / 2 : x, y: snap ? Math.round(y / 8) * 8 : y };
}

/** Højde fri-tilstand-beholderen skal have, så intet bliver klippet. */
export function freeHeight(pos, heights, keys) {
  return keys.reduce((m, k) => Math.max(m, (pos[k]?.y || 0) + (heights[k] || 0)), 0) + 16;
}

/** Hvor skal et kort lande, når det slippes over et andet? Før det, hvis markøren er i første halvdel. */
export function dropIndex(order, overKey, before) {
  const i = order.indexOf(overKey);
  if (i < 0) return order.length;
  return before ? i : i + 1;
}
