// Vægopslag (interior elevations): hver væg i et rum set lige på indefra, i mål – med fliser, døre, vinduer, inventar og målkæder.
// Rene funktioner. u løber mod højre på tegningen, som man ser væggen, når man står inde i rummet.
import { frontDele } from "./familier.js";
import { CATALOG } from "./cad-items.js";
import { finishOf } from "./finishes.js";

const esc = (t) => String(t ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const hex = (n) => "#" + (n ?? 0xffffff).toString(16).padStart(6, "0");
export const SIDER = [["n", "nord"], ["e", "øst"], ["s", "syd"], ["w", "vest"]];
const VEND = { n: "s", s: "n", e: "w", w: "e" }, RYG = { 0: "n", 90: "w", 180: "s", 270: "e" };
/** Data for én væg: { side, bredde, hoejde, aabninger[{u0,u1,z0,z1,type}], ting[{u0,u1,z0,z1,type,navn}] }. */
export function opslag(m, r, side) {
  const B = r.bbox, v = side === "e" || side === "w", W = v ? B.y1 - B.y0 : B.x1 - B.x0, H = m.wallHeight || 2600, kant = side === "n" ? B.y1 : side === "s" ? B.y0 : side === "e" ? B.x1 : B.x0;
  const U = (x, y) => (side === "n" ? x - B.x0 : side === "s" ? B.x1 - x : side === "e" ? B.y1 - y : y - B.y0), aabninger = [], ting = []; let hoejde = 0;
  for (const w of m.walls || []) {
    const lod = Math.abs(w.x1 - w.x2) < 5; if (lod !== v) continue; const c = lod ? w.x1 : w.y1, t = (w.thickness || 100) / 2; if (Math.abs(Math.abs(c - kant) - t) > 120) continue;
    const a = lod ? Math.min(w.y1, w.y2) : Math.min(w.x1, w.x2), b = lod ? Math.max(w.y1, w.y2) : Math.max(w.x1, w.x2), lo = v ? B.y0 : B.x0, hi = v ? B.y1 : B.x1; if (Math.min(b, hi) - Math.max(a, lo) < 100) continue; hoejde = Math.max(hoejde, w.h || H);
    const L = Math.hypot(w.x2 - w.x1, w.y2 - w.y1) || 1, ux = (w.x2 - w.x1) / L, uy = (w.y2 - w.y1) / L;
    for (const o of w.openings || []) { const p = [o.pos - o.width / 2, o.pos + o.width / 2].map((d) => U(w.x1 + ux * d, w.y1 + uy * d)).sort((x, y) => x - y); if (p[1] < 50 || p[0] > W - 50) continue; aabninger.push({ u0: Math.max(0, p[0]), u1: Math.min(W, p[1]), z0: o.sill || 0, z1: (o.sill || 0) + o.height, type: o.type, open: !!o.open }); }
  }
  for (const t of m.items || []) {
    if (t.x < B.x0 || t.x > B.x1 || t.y < B.y0 || t.y > B.y1 || /taeppe|pendel|loftslem/.test(t.type)) continue; const c = CATALOG[t.type]; if (!c) continue;
    const q = (t.rot || 0) % 180 === 90, w = q ? t.d : t.w, d = q ? t.w : t.d, x0 = t.x - w / 2, x1 = t.x + w / 2, y0 = t.y - d / 2, y1 = t.y + d / 2, afs = side === "n" ? B.y1 - y1 : side === "s" ? y0 - B.y0 : side === "e" ? B.x1 - x1 : x0 - B.x0; if (afs > 200) continue;
    const u = [U(x0, y0), U(x1, y1)].sort((a, b) => a - b), z0 = t.z || 0; ting.push({ fam: t.fam ? t : null, id: t.id, u0: u[0], u1: u[1], z0, z1: z0 + (t.h || c.h), type: t.type, navn: t.navn || c.navn, front: RYG[(((t.rot || 0) % 360) + 360) % 360] === side });
  }
  return { side, bredde: Math.round(W), hoejde: hoejde || H, aabninger: aabninger.sort((a, b) => a.u0 - b.u0), ting: ting.sort((a, b) => a.u0 - b.u0), mod: VEND[side] };
}
/** Fliser på væggen: hele fliser, tilskæringer i siderne og i højden, når de lægges fra midten. null når væggen er malet. */
export function flisePlan(o, V) {
  if (V.art !== "flise") return null; const n = Math.floor(o.bredde / V.b), rest = o.bredde - n * V.b, midtFlise = (o.bredde - (n % 2 ? V.b : 0)) / 2; void midtFlise;
  // to måder: fuge i midten eller flise i midten – vælg den med de bredeste kantstykker
  const kantA = (o.bredde / 2) % V.b, kantB = (o.bredde / 2 + V.b / 2) % V.b, k = (v) => (v < 1 ? V.b : v), start = k(kantA) >= k(kantB) ? kantA : kantB, kant = Math.round(k(start)), raek = Math.ceil(o.hoejde / V.h), top = Math.round(o.hoejde - (raek - 1) * V.h);
  return { start: start - V.b, kant, raekker: raek, top, rest };
}
const FRONT = {
  toilet: (x, y, w, h) => `<rect x="${x + w * 0.12}" y="${y}" width="${w * 0.76}" height="${h * 0.18}" rx="12"/><path d="M${x + w * 0.08} ${y + h * 0.22}H${x + w * 0.92}Q${x + w * 0.95} ${y + h * 0.62} ${x + w * 0.66} ${y + h * 0.72}V${y + h}H${x + w * 0.34}V${y + h * 0.72}Q${x + w * 0.05} ${y + h * 0.62} ${x + w * 0.08} ${y + h * 0.22}Z"/>`,
  haandvask: (x, y, w, h) => `<rect x="${x}" y="${y}" width="${w}" height="${h * 0.14}" rx="10"/><rect x="${x + 20}" y="${y + h * 0.14}" width="${w - 40}" height="${h * 0.5}"/><line x1="${x + w / 2}" y1="${y - 140}" x2="${x + w / 2}" y2="${y}"/><rect x="${x}" y="${y - 1000}" width="${w}" height="700" class="spejl"/>`,
  badekar: (x, y, w, h) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="30"/><line x1="${x}" y1="${y + 50}" x2="${x + w}" y2="${y + 50}"/>`,
  bruser: (x, y, w, h, bund) => `<rect x="${x}" y="${bund - 2000}" width="${w}" height="2000" class="glas"/><line x1="${x + w / 2}" y1="${bund - 2100}" x2="${x + w / 2}" y2="${bund - 1050}"/><circle cx="${x + w / 2}" cy="${bund - 2100}" r="90"/><rect x="${x + w / 2 - 130}" y="${bund - 1080}" width="260" height="50" rx="20"/>`,
  haandklaede: (x, y, w, h) => Array.from({ length: 6 }, (_, i) => `<line x1="${x}" y1="${y + (h * 0.6 * i) / 5}" x2="${x + w}" y2="${y + (h * 0.6 * i) / 5}"/>`).join("") + `<line x1="${x}" y1="${y}" x2="${x}" y2="${y + h * 0.6}"/><line x1="${x + w}" y1="${y}" x2="${x + w}" y2="${y + h * 0.6}"/>`,
};
FRONT.vaskeskab = (x, y, w, h) => FRONT.haandvask(x, y, w, h) + `<line x1="${x + w / 2}" y1="${y + h * 0.14}" x2="${x + w / 2}" y2="${y + h * 0.64}"/>`;
const skab = (n) => (x, y, w, h) => `<rect x="${x}" y="${y}" width="${w}" height="${h}"/>` + Array.from({ length: Math.max(1, Math.round(w / n)) - 1 }, (_, i, a) => { void a; const u = x + (w * (i + 1)) / Math.max(1, Math.round(w / n)); return `<line x1="${u}" y1="${y}" x2="${u}" y2="${y + h}"/>`; }).join("");
FRONT.garderobe = skab(500); FRONT.koekken = (x, y, w, h) => skab(600)(x, y + 40, w, h - 40) + `<rect x="${x - 10}" y="${y}" width="${w + 20}" height="40"/>`;
FRONT.reol = (x, y, w, h) => `<rect x="${x}" y="${y}" width="${w}" height="${h}"/>` + [1, 2, 3, 4].map((i) => `<line x1="${x}" y1="${y + (h * i) / 5}" x2="${x + w}" y2="${y + (h * i) / 5}"/>`).join("");
/** Én væg som SVG i mm med mål. fliser = vis flisefuger. */
export function opslagSVG(m, r, side, { titel = "" } = {}) {
  const o = opslag(m, r, side), V = finishOf(m, r.name).V, W = o.bredde, H = o.hoejde, P = [], fp = flisePlan(o, V), pl = 620, pb = 760, pt = 330, pr = 200, id = `vo-${side}-${Math.round(W)}`;
  P.push(`<rect x="0" y="0" width="${W}" height="${H}" fill="${hex(V.farve)}"/>`);
  if (fp) { const l = []; for (let k = 0; k < fp.raekker; k++) l.push(`M0 ${H - k * V.h}H${W}`); for (let k = 0; k < fp.raekker; k++) { const f = V.forbandt && k % 2 ? V.b / 2 : 0, y1 = H - k * V.h, y0 = Math.max(0, y1 - V.h); for (let u = fp.start + f; u < W; u += V.b) if (u > 1) l.push(`M${u.toFixed(0)} ${y0}V${y1}`); } P.push(`<path d="${l.join("")}" stroke="${hex(V.fuge)}" stroke-width="5" fill="none"/>`); }
  for (const a of o.aabninger) { const y = H - a.z1, w = a.u1 - a.u0, h = a.z1 - a.z0; P.push(a.open ? `<rect x="${a.u0}" y="${y}" width="${w}" height="${h}" fill="#fff" stroke="#1b1d21" stroke-width="10" stroke-dasharray="60 40"/>` : a.type === "door" ? `<rect x="${a.u0}" y="${y}" width="${w}" height="${h}" fill="#ece8df" stroke="#1b1d21" stroke-width="14"/><circle cx="${a.u1 - 90}" cy="${H - 1000}" r="22" fill="#1b1d21"/>` : `<rect x="${a.u0}" y="${y}" width="${w}" height="${h}" fill="#d5e8f5" stroke="#1b1d21" stroke-width="14"/><path d="M${a.u0 + 45} ${y + 45}h${w - 90}v${h - 90}h${90 - w}z" fill="none" stroke="#1b1d21" stroke-width="7"/>`); }
  for (const t of o.ting) { const x = t.u0, w = t.u1 - t.u0, y = H - t.z1, h = t.z1 - t.z0, f = t.front && FRONT[t.type]; P.push(`<g fill="#fff" fill-opacity=".92" stroke="#1b1d21" stroke-width="9">${t.front && t.fam ? frontDele(t.fam).map((q) => `<rect x="${x + q.x}" y="${H - t.z0 - q.z - q.h}" width="${q.w}" height="${q.h}"/>`).join("") : f ? f(x, y, w, h, H - t.z0) : `<rect x="${x}" y="${y}" width="${w}" height="${h}"${t.front ? "" : ' stroke-dasharray="40 25"'}/>`}</g>`); }
  P.push(`<rect x="0" y="0" width="${W}" height="${H}" fill="none" stroke="#111" stroke-width="22"/><line x1="-120" y1="${H}" x2="${W + 120}" y2="${H}" stroke="#111" stroke-width="34"/>`);
  // målkæder: nederst åbninger + inventar, derunder hele væggen; til venstre højder
  const fs = 105, dim = (a, b, y) => (b - a < 15 ? "" : `<path d="M${a} ${y}H${b}M${a} ${y - 45}v90M${b} ${y - 45}v90" stroke="#333" stroke-width="7"/><text x="${(a + b) / 2}" y="${y - 32}" font-size="${b - a < 260 ? fs * 0.72 : fs}" text-anchor="middle" fill="#111">${Math.round(b - a)}</text>`);
  const kant = [...new Set([0, W, ...o.aabninger.flatMap((a) => [a.u0, a.u1]), ...o.ting.filter((t) => t.front).flatMap((t) => [t.u0, t.u1])].map((v) => Math.round(Math.max(0, Math.min(W, v)))))].sort((a, b) => a - b).filter((v, i, l) => !i || v - l[i - 1] > 14);
  if (kant.length > 2) for (let i = 1; i < kant.length; i++) P.push(dim(kant[i - 1], kant[i], H + 260)); P.push(dim(0, W, H + (kant.length > 2 ? 500 : 300)));
  const zs = [...new Set([0, H, ...o.aabninger.flatMap((a) => [a.z0, a.z1])])].sort((a, b) => a - b), lod = (a, b, x) => (b - a < 40 ? "" : `<path d="M${x} ${H - a}V${H - b}M${x - 45} ${H - a}h90M${x - 45} ${H - b}h90" stroke="#333" stroke-width="7"/><text transform="translate(${x - 32} ${H - (a + b) / 2}) rotate(-90)" font-size="${fs}" text-anchor="middle" fill="#111">${Math.round(b - a)}</text>`);
  if (zs.length > 2) for (let i = 1; i < zs.length; i++) P.push(lod(zs[i - 1], zs[i], -190)); P.push(lod(0, H, zs.length > 2 ? -430 : -220));
  const navn = SIDER.find((s) => s[0] === side)[1];
  return `<svg xmlns="http://www.w3.org/2000/svg" id="${id}" viewBox="${-pl} ${-pt} ${W + pl + pr} ${H + pt + pb}" font-family="Inter, Arial, sans-serif" role="img" aria-label="Vægopslag mod ${navn}"><style>#${id} .spejl{fill:#dcebf3;fill-opacity:.8}#${id} .glas{fill:#cfe6ef;fill-opacity:.4}</style><rect x="${-pl}" y="${-pt}" width="${W + pl + pr}" height="${H + pt + pb}" fill="#fff"/><text x="0" y="-130" font-size="135" font-weight="700" fill="#111">${esc(titel || r.name)} – væg mod ${navn}</text>${P.join("")}</svg>`;
}
/** Kort tekst om fliserne på en væg – det, fliselæggeren spørger om. */
export function fliseTekst(m, r, side) { const V = finishOf(m, r.name).V, o = opslag(m, r, side), f = flisePlan(o, V); return f ? `Lagt fra midten: kantfliser ca. ${Math.round(f.kant / 10)} cm i hver side, ${f.raekker} rækker, øverste række ${Math.round(f.top / 10)} cm.` : ""; }
