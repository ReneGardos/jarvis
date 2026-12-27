// Det, der står på grunden, i Plan: træer, buske, hæk og hegn (m.omg.ting), udhuse (m.site.udhuse) og belægning (m.site.elementer).
// Tegning, valg, flytning og ændring. Rene funktioner uden DOM; lærredet i cad-editor-ui.js kalder dem.
import { TING, grundOf, iFlade, omgOf, saetOmg, sletTing } from "./omgivelser.js";
import { traeSVG } from "./udeareal.js";
import { SITE_TYPES, UDEMAT } from "./site-elements.js";
import { TYPER } from "./luft-model.js";

const VIS = ["trae", "naal", "busk", "haek", "hegn", "baenk", "bil", "sten"], esc = (s) => String(s).replace(/[<&>"]/g, "");
const LAGS = ["haek", "hegn", "bil", "baenk"];
/** Tingene, der hører til grunden (ikke en hel skov omkring den). */
export function tingIPlan(m) { const L = omgOf(m).ting.filter((t) => VIS.includes(t.t)); if (!L.length) return []; const P = grundOf(m), c = P.reduce((q, p) => [q[0] + p[0] / P.length, q[1] + p[1] / P.length], [0, 0]), G = P.map((p) => [c[0] + (p[0] - c[0]) * 1.12, c[1] + (p[1] - c[1]) * 1.12]); return L.filter((t) => iFlade([t.x, t.y], G)); }
/** Radius i mm for runde ting. */
export const tingR = (t) => (t.t === "busk" ? 900 : t.t === "naal" ? 2000 : t.t === "trae" ? 2600 : 600) * (t.s || 1);
export function tingSVG(m, s, valgt) {
  return tingIPlan(m).map((t) => { const on = valgt === t.id, r = tingR(t), T = TING[t.t]; let k;
    if (LAGS.includes(t.t)) { const w = (t.w || T.w) * (t.s || 1), d = Math.max(t.t === "hegn" ? 120 : 400, (t.d || T.d) * (t.s || 1)); k = `<g transform="translate(${t.x} ${-t.y}) rotate(${-(t.r || 0)})"><rect x="${-w / 2}" y="${-d / 2}" width="${w}" height="${d}" rx="${t.t === "haek" ? d / 2.4 : 60}" class="pe-ting-${t.t}" stroke-width="${1.2 * s}"/>${on ? `<rect x="${-w / 2 - 6 * s}" y="${-d / 2 - 6 * s}" width="${w + 12 * s}" height="${d + 12 * s}" class="pe-ude-valgt" stroke-width="${2 * s}"/>` : ""}</g>`; }
    else k = (t.t === "trae" || t.t === "naal" ? traeSVG({ x: t.x, y: t.y, d: r * 2 }, (y) => -y, 1.1 * s) : `<circle cx="${t.x}" cy="${-t.y}" r="${r}" class="pe-ting-${t.t}" stroke-width="${1.2 * s}"/>`) + (on ? `<circle cx="${t.x}" cy="${-t.y}" r="${r + 5 * s}" class="pe-ude-valgt" stroke-width="${2 * s}"/>` : "");
    return `<g data-ting="${t.id}">${k}<circle cx="${t.x}" cy="${-t.y}" r="${LAGS.includes(t.t) ? 0 : Math.max(r, 14 * s)}" fill="transparent"/></g>`; }).join("");
}
export const udhusMidt = (u) => [u.pts.reduce((a, p) => a + p[0], 0) / u.pts.length, u.pts.reduce((a, p) => a + p[1], 0) / u.pts.length];
const medUdhus = (m, i, f) => { const u = m.site?.udhuse?.[i]; return u ? { ...m, site: { ...m.site, udhuse: m.site.udhuse.map((q, k) => (k === i ? f(q) : q)) } } : m; };
/** Hvor står det valgte? { x, y } eller null. sel = { ting } | { udhus } */
export function stedAf(m, sel) { if (sel?.ting) { const t = omgOf(m).ting.find((q) => q.id === sel.ting); return t ? [t.x, t.y] : null; } const u = m.site?.udhuse?.[sel?.udhus]; return u ? udhusMidt(u) : null; }
export function flytUde(m, sel, [x, y]) {
  if (sel.ting) return saetOmg(m, { ting: omgOf(m).ting.map((t) => (t.id === sel.ting ? { ...t, x: Math.round(x), y: Math.round(y) } : t)) });
  return medUdhus(m, sel.udhus, (u) => { const c = udhusMidt(u), dx = Math.round(x - c[0]), dy = Math.round(y - c[1]); return { ...u, pts: u.pts.map(([a, b]) => [a + dx, b + dy]) }; });
}
export function sletUde(m, sel) { if (sel.ting) return sletTing(m, sel.ting).m; return { ...m, site: { ...m.site, udhuse: m.site.udhuse.filter((_, i) => i !== sel.udhus) } }; }
const skaler = (pts, k) => { const c = pts.reduce((q, p) => [q[0] + p[0] / pts.length, q[1] + p[1] / pts.length], [0, 0]); return pts.map(([x, y]) => [Math.round(c[0] + (x - c[0]) * k), Math.round(c[1] + (y - c[1]) * k)]); };
/** Ændr det valgte. felt: type, stoerre, mindre, drej, tag, mat. Returnerer modellen. */
export function retUde(m, sel, felt, v) {
  if (sel.ting) return saetOmg(m, { ting: omgOf(m).ting.map((t) => { if (t.id !== sel.ting) return t; if (felt === "type") return TING[v] ? { id: t.id, t: v, x: t.x, y: t.y, r: t.r || 0, s: 1, ...(TING[v].w ? { w: t.w || TING[v].w, d: LAGS.includes(t.t) ? TING[v].d : TING[v].d } : {}) } : t; if (felt === "drej") return { ...t, r: ((t.r || 0) + v + 360) % 360 }; const k = felt === "stoerre" ? 1.15 : 1 / 1.15; return LAGS.includes(t.t) && t.w ? { ...t, w: Math.round(t.w * k) } : { ...t, s: Math.max(0.4, Math.min(3, Math.round((t.s || 1) * k * 100) / 100)) }; }) });
  if (sel.site) return { ...m, site: { ...m.site, elementer: m.site.elementer.map((e) => { if (e.id !== sel.site) return e; const { auto, ...n } = e; void auto; if (felt === "mat") return { ...n, mat: v }; if (felt === "type") return { ...n, type: v, mat: UDEMAT[n.mat]?.til.includes(v) ? n.mat : undefined }; const w = n.x1 - n.x0, d = n.y1 - n.y0, cx = (n.x0 + n.x1) / 2, cy = (n.y0 + n.y1) / 2; let a = w, b = d; if (felt === "drej") [a, b] = [d, w]; if (felt === "bredde") a = v; if (felt === "dybde") b = v; return { ...n, x0: Math.round(cx - a / 2), x1: Math.round(cx + a / 2), y0: Math.round(cy - b / 2), y1: Math.round(cy + b / 2) }; }) } };
  return medUdhus(m, sel.udhus, (u) => { if (felt === "type") return { ...u, type: v }; if (felt === "tag") return { ...u, tag: v }; if (felt === "drej") { const c = udhusMidt(u); return { ...u, pts: u.pts.map(([x, y]) => [Math.round(c[0] - (y - c[1])), Math.round(c[1] + (x - c[0]))]) }; } const pts = skaler(u.pts, felt === "stoerre" ? 1.05 : 1 / 1.05), a = Math.abs(pts.reduce((q, p, i) => { const z = pts[(i + 1) % pts.length]; return q + p[0] * z[1] - z[0] * p[1]; }, 0)) / 2e6; return { ...u, pts, areal: Math.round(a) }; });
}
const vaelger = (navn, felt, o, v) => `<label>${navn}<select data-ude="${felt}">${Object.entries(o).map(([k, n]) => `<option value="${k}"${k === v ? " selected" : ""}>${n}</option>`).join("")}</select></label>`, knap = (f, n, l) => `<button type="button" class="btn ghost sm" data-udek="${f}" aria-label="${l}">${n}</button>`;
/** Panelet for det valgte: navn, slet, type, størrelse og materiale. Tom streng, når det ikke findes. */
export function udePanel(m, sel) {
  const ramme = (navn, knapper, felter) => `<div class="pe-panel"><button type="button" class="pe-x" data-close aria-label="Luk">✕</button><div class="row"><b class="grow">${esc(navn)}</b>${knapper}<button class="btn danger sm" data-udek="slet" type="button">Slet</button></div><div class="pe-fields">${felter}</div></div>`, stb = knap("mindre", "−", "Mindre") + knap("stoerre", "＋", "Større");
  if (sel?.ting) { const t = omgOf(m).ting.find((q) => q.id === sel.ting); return t ? ramme(TING[t.t].navn, stb + (LAGS.includes(t.t) ? knap("drej", "Drej", "Drej 15 grader") : ""), vaelger("Type", "type", Object.fromEntries((LAGS.includes(t.t) ? ["haek", "hegn"] : ["trae", "naal", "busk"]).map((k) => [k, TING[k].navn])), t.t)) : ""; }
  if (sel?.site) { const e = (m.site?.elementer || []).find((q) => q.id === sel.site); return e && SITE_TYPES[e.type] ? ramme(SITE_TYPES[e.type].navn, knap("drej", "Drej", "Drej en kvart omgang"), vaelger("Type", "type", Object.fromEntries(Object.entries(SITE_TYPES).map(([k, q]) => [k, q.navn])), e.type) + vaelger("Belægning", "mat", Object.fromEntries(Object.entries(UDEMAT).filter(([, q]) => q.til.includes(e.type)).map(([k, q]) => [k, q.navn])), e.mat) + `<label>Bredde<input data-ude="bredde" type="number" inputmode="numeric" step="100" value="${e.x1 - e.x0}"></label><label>Dybde<input data-ude="dybde" type="number" inputmode="numeric" step="100" value="${e.y1 - e.y0}"></label>`) : ""; }
  const u = m.site?.udhuse?.[sel?.udhus]; if (!u) return "";
  return ramme(u.type, stb + knap("drej", "Drej", "Drej en kvart omgang"), vaelger("Type", "type", Object.fromEntries([...new Set([u.type, ...TYPER.filter((t) => t !== "Hus")])].map((t) => [t, t])), u.type) + (/carport|overdækning|drivhus/i.test(u.type) ? "" : vaelger("Tag", "tag", { "": "Jarvis vælger", gable: "Sadeltag", hip: "Valmet tag", flat: "Fladt tag" }, u.tag || "")));
}
