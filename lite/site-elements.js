// Elementer på grunden uden for huset: terrasse og indkørsel. De ligger i m.site.elementer =
// [{ id, type, x0, y0, x1, y1, side }] (mm, y op = nord) og tegnes i plan, 3D, situationsplan og hologram.
// Rene funktioner (ingen DOM) – testes i node.
import { bounds } from "./cad.js";

export const SITE_TYPES = {
  terrasse: { navn: "Terrasse", belaegning: "Træ eller fliser", w: 5000, d: 4000, color: "#b08a5e", h: 120 },
  indkoersel: { navn: "Indkørsel", belaegning: "Belægningssten", w: 3500, d: 6000, color: "#8f8f8a", h: 30 },
  sti: { navn: "Sti", belaegning: "Fliser", w: 1400, d: 5000, color: "#b5b1a8", h: 30 },
};
/** Materialer til udearealer. foto = overfladen på fotobillederne, m = mønsteret på tegningerne (mm), kr = vejledende pr. m² ekskl. moms. */
export const UDEMAT = {
  laerk: { navn: "Lærkebrædder", til: ["terrasse"], color: "#b98d5c", kr: 1600, foto: { art: "g_planke", farve: "#a9804f", b: 0.12, l: 4 }, m: { t: "braet", b: 120 } },
  haardttrae: { navn: "Hårdttræ", til: ["terrasse"], color: "#8a5b3a", kr: 2100, foto: { art: "g_planke", farve: "#7a4a2c", b: 0.145, l: 3.6 }, m: { t: "braet", b: 145 } },
  fliser: { navn: "Betonfliser 60 × 60 cm", til: ["terrasse", "sti", "indkoersel"], color: "#b5b1a8", kr: 750, foto: { art: "g_klinke", farve: "#a8a5a0", fuge: "#6d6a65", b: 0.6, l: 0.6 }, m: { t: "flise", b: 600, h: 600 } },
  skifer: { navn: "Skifer", til: ["terrasse", "sti"], color: "#5d646b", kr: 1500, foto: { art: "g_klinke", farve: "#4c5359", fuge: "#33383c", b: 0.4, l: 0.8, forbandt: true }, m: { t: "flise", b: 800, h: 400, f: 1 } },
  tegl: { navn: "Teglklinker", til: ["terrasse", "sti", "indkoersel"], color: "#a65a42", kr: 1150, foto: { art: "g_klinke", farve: "#8d4632", fuge: "#6b5a4e", b: 0.06, l: 0.23, forbandt: true }, m: { t: "flise", b: 230, h: 60, f: 1 } },
  sten: { navn: "Belægningssten", til: ["indkoersel", "sti", "terrasse"], color: "#8f8f8a", kr: 900, foto: { art: "g_klinke", farve: "#7f7e7a", fuge: "#55534f", b: 0.14, l: 0.21, forbandt: true }, m: { t: "flise", b: 210, h: 140, f: 1 } },
  grus: { navn: "Perlegrus", til: ["indkoersel", "sti"], color: "#cdc3ae", kr: 260, foto: { art: "grus", farve: "#b8ab92" }, m: { t: "prik", b: 260 } },
  asfalt: { navn: "Asfalt", til: ["indkoersel"], color: "#5b5d60", kr: 420, foto: { art: "grus", farve: "#3a3b3d" }, m: { t: "prik", b: 420 } },
};
/** Find et materiale ud fra ord: "terrasse i lærk", "indkørsel med grus". */
export const udematAf = (t) => { const s = String(t || "").toLowerCase(); return [[/lærk|laerk|(?:lyst )?træterrasse|brædder/, "laerk"], [/hårdttræ|hardttrae|haardttrae|mørkt træ|ipe|bangkirai/, "haardttrae"], [/skifer/, "skifer"], [/tegl|klinke/, "tegl"], [/grus|ral|skærver/, "grus"], [/asfalt/, "asfalt"], [/belægningssten|chaussesten|brosten|herregårdssten|sf-?sten|(?<!\p{L})sten(?!\p{L})/u, "sten"], [/flise|beton/, "fliser"], [/træ/, "laerk"]].find(([re]) => re.test(s))?.[1] || (UDEMAT[s] ? s : null); };
const SIDE_NAME = { n: "nord", s: "syd", e: "øst", w: "vest" }, SIDE_KEY = { nord: "n", syd: "s", øst: "e", oest: "e", vest: "w", n: "n", s: "s", e: "e", w: "w" };
const clone = (x) => JSON.parse(JSON.stringify(x));
const uid = () => Math.random().toString(36).slice(2, 8);
const dk = (v) => String(Math.round(v * 10) / 10).replace(".", ",");
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/** Husets ydre ramme (ydersiden af ydervæggene). */
export function houseBox(m) {
  const b = bounds(m), t = ((m.walls || []).find((w) => w.type !== "int")?.thickness || 300) / 2;
  return { x0: b.minX - t, y0: b.minY - t, x1: b.maxX + t, y1: b.maxY + t };
}
/** Grundens ramme, eller null hvis skellet ikke kendes. */
export function plotBox(m) {
  const g = m?.site?.grundPts; if (!(g?.length > 2)) return null;
  const xs = g.map((p) => p[0]), ys = g.map((p) => p[1]);
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
}

/** Elementerne med navn, areal og belægning – klar til at tegne. */
export function siteParts(m) {
  return (m?.site?.elementer || []).filter((e) => SITE_TYPES[e.type] && e.x1 > e.x0 && e.y1 > e.y0).map((e) => ({ ...e, navn: SITE_TYPES[e.type].navn, belaegning: UDEMAT[e.mat]?.navn || SITE_TYPES[e.type].belaegning, color: UDEMAT[e.mat]?.color || SITE_TYPES[e.type].color, h: SITE_TYPES[e.type].h, areal: Math.round(((e.x1 - e.x0) * (e.y1 - e.y0)) / 1e5) / 10 }));
}

// Den side af huset, der ligger nærmest vejen (adressepunktet), ellers nærmeste skel, ellers syd
function roadSide(m, hb) {
  const a = m.site?.addrPt, pb = plotBox(m), cx = (hb.x0 + hb.x1) / 2, cy = (hb.y0 + hb.y1) / 2;
  if (a && pb) return Object.entries({ s: Math.abs(a[1] - pb.y0), n: Math.abs(a[1] - pb.y1), w: Math.abs(a[0] - pb.x0), e: Math.abs(a[0] - pb.x1) }).sort((p, q) => p[1] - q[1])[0][0];   // det skel, adressepunktet ligger ved
  if (a) { const dx = a[0] - cx, dy = a[1] - cy; if (Math.hypot(dx, dy) > 2000) return Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? "e" : "w") : dy > 0 ? "n" : "s"; }
  if (pb) { const d = { s: hb.y0 - pb.y0, n: pb.y1 - hb.y1, w: hb.x0 - pb.x0, e: pb.x1 - hb.x1 }; return Object.entries(d).filter(([, v]) => v > 1500).sort((p, q) => p[1] - q[1])[0]?.[0] || "s"; }
  return "s";
}

/**
 * Læg en terrasse eller indkørsel på grunden. opts: { side ("syd"…), bredde, dybde (mm), ved: { x0, y0, x1, y1 } (et rums ramme) }.
 * Terrassen lægges op ad facaden (ud for rummet, hvis "ved" er givet); indkørslen går fra huset ud til skel.
 * Et element af samme type på samme side erstattes. Returnerer { m, tekst } eller { fejl }.
 */
export function addSiteElement(m, type, opts = {}) {
  const T = SITE_TYPES[type]; if (!T) return { fejl: "Ukendt element – vælg terrasse eller indkørsel." };
  if (!m?.walls?.length) return { fejl: "Der er intet hus at lægge den ved." };
  const pb = plotBox(m), ved = opts.ved || null;
  // Indkørslen hører til garagen/carporten, hvis der er en på grunden (og der ikke er bedt om en bestemt side): fra porten ud til skel
  const gar = type === "indkoersel" && !ved && !opts.side ? (m.site?.udhuse || []).find((u) => /garage|carport/i.test(u.type || "") && u.pts?.length > 2) : null;
  const hb = gar ? { x0: Math.min(...gar.pts.map((p) => p[0])), y0: Math.min(...gar.pts.map((p) => p[1])), x1: Math.max(...gar.pts.map((p) => p[0])), y1: Math.max(...gar.pts.map((p) => p[1])) } : houseBox(m);
  let side = SIDE_KEY[String(opts.side || "").toLowerCase()] || null;
  const other = siteParts(m).find((e) => e.type !== type)?.side;
  if (!side) side = type === "indkoersel" ? roadSide(m, hb) : other === "s" ? "w" : "s";
  const horiz = side === "n" || side === "s";   // elementet ligger langs en vandret facade
  let bredde = Math.round(+opts.bredde || T.w), dybde = Math.round(+opts.dybde || T.d);
  if (!(bredde >= 1000 && bredde <= 30000) || !(dybde >= 1000 && dybde <= 40000)) return { fejl: "Målene skal være mellem 1 og 30 meter." };
  // Plads fra facaden ud til skel
  const edge = side === "s" ? hb.y0 : side === "n" ? hb.y1 : side === "w" ? hb.x0 : hb.x1;
  const free = pb ? (side === "s" ? edge - pb.y0 : side === "n" ? pb.y1 - edge : side === "w" ? edge - pb.x0 : pb.x1 - edge) : Infinity;
  if (free < 1000) return { fejl: `Der er ikke plads mod ${SIDE_NAME[side]} – ${gar ? "garagen" : "huset"} ligger tæt på skel.` };
  if (type === "indkoersel") dybde = Number.isFinite(free) && !opts.dybde ? Math.round(free) : Math.min(dybde, free);
  else dybde = Math.min(dybde, Math.round(free - 300));
  // Langs facaden: ud for rummet, ellers midt på huset (terrasse) eller ved hjørnet (indkørsel)
  const a0 = horiz ? hb.x0 : hb.y0, a1 = horiz ? hb.x1 : hb.y1, lim0 = pb ? (horiz ? pb.x0 : pb.y0) + 200 : -Infinity, lim1 = pb ? (horiz ? pb.x1 : pb.y1) - 200 : Infinity;
  let mid = ved ? (horiz ? (ved.x0 + ved.x1) / 2 : (ved.y0 + ved.y1) / 2) : type === "indkoersel" ? a1 - bredde / 2 : (a0 + a1) / 2;
  if (gar) { mid = (a0 + a1) / 2; bredde = Math.min(bredde, a1 - a0); }
  if (type === "terrasse" && bredde <= a1 - a0) mid = clamp(mid, a0 + bredde / 2, a1 - bredde / 2);   // terrassen rager ikke ud over husets hjørne
  bredde = Math.min(bredde, lim1 - lim0);
  mid = clamp(mid, lim0 + bredde / 2, lim1 - bredde / 2);
  const lo = Math.round(mid - bredde / 2), hi = lo + bredde;
  const el = { id: uid(), type, side, ...(UDEMAT[opts.mat] ? { mat: opts.mat } : {}), ...(horiz ? { x0: lo, x1: hi, y0: side === "s" ? Math.round(edge - dybde) : Math.round(edge), y1: side === "s" ? Math.round(edge) : Math.round(edge + dybde) } : { y0: lo, y1: hi, x0: side === "w" ? Math.round(edge - dybde) : Math.round(edge), x1: side === "w" ? Math.round(edge) : Math.round(edge + dybde) }) };
  const n = clone(m); n.site = { ...(n.site || {}) };
  n.site.elementer = [...(n.site.elementer || []).filter((e) => !(e.type === type && e.side === side)), el];
  return { m: n, el, tekst: `${T.navn} på ${dk(bredde / 1000)} × ${dk(dybde / 1000)} m (${dk((bredde * dybde) / 1e6)} m²) er lagt${UDEMAT[opts.mat] ? ` i ${UDEMAT[opts.mat].navn.toLowerCase()}` : ""} ${gar ? `foran ${String(gar.type).toLowerCase().replace(/e?$/, "en")} mod` : "mod"} ${SIDE_NAME[side]}${pb ? "" : " – skellet kendes ikke, så tjek selv pladsen"}.` };
}

/** Fjern elementer af en type (evt. kun på én side). Returnerer { m, tekst } eller { fejl }. */
export function removeSiteElement(m, type, side = null) {
  const s = SIDE_KEY[String(side || "").toLowerCase()] || null, all = m?.site?.elementer || [], keep = all.filter((e) => !(e.type === type && (!s || e.side === s)));
  if (keep.length === all.length) return { fejl: `Der er ingen ${SITE_TYPES[type]?.navn.toLowerCase() || "elementer"} at fjerne.` };
  const n = clone(m); n.site.elementer = keep;
  return { m: n, tekst: `${SITE_TYPES[type].navn} er fjernet.` };
}

/** Flyt et element, så dets midte ligger i [x, y] (mm). Størrelsen bevares, og det holdes inde på grunden. */
export function moveSiteElement(m, id, [x, y]) {
  const i = (m?.site?.elementer || []).findIndex((e) => e.id === id); if (i < 0) return m;
  const n = clone(m), e = n.site.elementer[i], w = e.x1 - e.x0, d = e.y1 - e.y0, pb = plotBox(m);
  let cx = Math.round(x / 50) * 50, cy = Math.round(y / 50) * 50;
  if (pb && pb.x1 - pb.x0 >= w && pb.y1 - pb.y0 >= d) { cx = clamp(cx, pb.x0 + w / 2, pb.x1 - w / 2); cy = clamp(cy, pb.y0 + d / 2, pb.y1 - d / 2); }
  delete e.auto;   // flyttet med hånden: Jarvis laver den ikke om igen
  Object.assign(e, { x0: Math.round(cx - w / 2), x1: Math.round(cx + w / 2), y0: Math.round(cy - d / 2), y1: Math.round(cy + d / 2) });
  return n;
}
/** Fjern ét element ud fra dets id. */
export function removeSiteById(m, id) { if (!(m?.site?.elementer || []).some((e) => e.id === id)) return m; const n = clone(m); n.site.elementer = n.site.elementer.filter((e) => e.id !== id); return n; }
/** Vejledende pris (ekskl. moms) for elementerne på grunden – samme form som de andre prisrækker. */
export const SITE_KR = { terrasse: 1600, indkoersel: 900, sti: 750 };
export function siteCost(m) { return siteParts(m).map((e) => ({ post: `${e.navn} (${e.belaegning.toLowerCase()})`, mængde: e.areal, enhed: "m²", beløb: Math.round(e.areal * (UDEMAT[e.mat]?.kr || SITE_KR[e.type])) })); }

/** Mønsteret som SVG-pattern i rigtig størrelse (mm). langs = elementet er bredest øst-vest. */
export function udePattern(id, mat, langs = true) {
  const M = UDEMAT[mat], q = M?.m; if (!q) return ""; const c = M.color, s = "#2b2a28", r = (w, h, body, x = "") => `<pattern id="${id}" width="${w}" height="${h}" patternUnits="userSpaceOnUse"${x}><rect width="${w}" height="${h}" fill="${c}" fill-opacity=".5"/>${body}</pattern>`;
  if (q.t === "braet") return r(2400, q.b, `<path d="M0 0H2400M${900} 0V${q.b}" stroke="${s}" stroke-opacity=".45" stroke-width="9"/>`, langs ? "" : ' patternTransform="rotate(90)"');
  if (q.t === "flise") return r(q.b, q.h * (q.f ? 2 : 1), `<path d="M0 0H${q.b}M0 0V${q.h}${q.f ? `M0 ${q.h}H${q.b}M${q.b / 2} ${q.h}V${2 * q.h}` : ""}" stroke="${s}" stroke-opacity=".5" stroke-width="${Math.max(6, Math.min(12, q.b * 0.03))}" fill="none"/>`);
  return r(q.b * 2, q.b * 2, [[0.2, 0.3], [0.7, 0.15], [0.45, 0.7], [0.9, 0.6], [0.15, 0.85], [0.6, 0.45]].map(([x, y], i) => `<circle cx="${x * q.b * 2}" cy="${y * q.b * 2}" r="${10 + (i % 3) * 5}" fill="${s}" fill-opacity=".5"/>`).join(""));
}
/** Elementerne som SVG-figurer i modelkoordinater (y vendt), til plan og situationsplan. */
export function sitePartsSVG(m, { Y = (y) => -y, fs = 300, stroke = 25, sel = null, tekst = true, halo = true } = {}) {
  return siteParts(m).map((e) => {
    const x = e.x0, y = Y(e.y1), w = e.x1 - e.x0, h = e.y1 - e.y0, lines = [], pid = `um-${e.id}-${Math.round(fs)}`, mat = UDEMAT[e.mat];
    if (!mat && e.type === "terrasse") for (let k = 1; k * 300 < (w > h ? h : w); k++) lines.push(w > h ? `M${x} ${y + k * 300}h${w}` : `M${x + k * 300} ${y}v${h}`);
    const lodret = h > w * 1.6 && w < fs * 9, T = [`${e.navn} ${dk(e.areal)} m²`, ...(mat ? [mat.navn] : [])], bord = e.type === "terrasse" && mat && Math.min(w, h) >= 2800 && Math.max(w, h) >= 3600, tx = x + w * (bord && (e.side === "s" || e.side === "n") ? 0.7 : 0.5), ty = y + h * (bord ? (e.side === "e" || e.side === "w" ? 0.25 : e.side === "s" ? 0.2 : 0.8) : 0.5), tt = tekst && (lodret ? w > fs * 1.3 : w > fs * 5) ? `<g${lodret ? ` transform="rotate(-90 ${tx} ${ty})"` : ""}>${T.map((t, i) => `<text x="${tx}" y="${ty + fs * (0.35 + (i - (T.length - 1) / 2) * 1.15)}" font-size="${fs * (i ? 0.8 : 1)}" text-anchor="middle" fill="currentColor" ${mat && halo ? `paint-order="stroke" stroke="#fff" stroke-opacity=".85" stroke-width="${fs * 0.22}" ` : ""}font-family="Inter, system-ui, sans-serif">${t}</text>`).join("")}</g>` : "";
    return `<g class="site-el site-${e.type}${sel === e.id ? " sel" : ""}" data-site="${e.id}">${mat ? `<defs>${udePattern(pid, e.mat, w >= h)}</defs>` : ""}<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${mat ? `url(#${pid})` : e.color}"${mat ? "" : ` fill-opacity="${e.type === "terrasse" ? 0.35 : 0.28}"`} stroke="${mat ? "#4a4640" : e.color}" stroke-width="${stroke}"/>${lines.length ? `<path d="${lines.join("")}" stroke="${e.color}" stroke-opacity=".55" stroke-width="${stroke * 0.5}" fill="none"/>` : ""}${tt}</g>`;
  }).join("");
}
