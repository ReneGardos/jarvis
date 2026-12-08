// Kloak: forslag til spildevand og regnvand ud fra huset, rummene og grunden + en rigtig kloakplan (SVG, 1:100).
// Bruges når kommunens kloaktegning ikke er hentet. Rene funktioner. Mål i mm, lokale koordinater som planen.
import { outerBox, detectRooms } from "./cad-plan.js";

const WET = /bad|toilet|wc|køkken|koekken|bryggers|vaskerum|grovkøkken/i;
const r10 = (v) => Math.round(v / 10) * 10;
const pt = (x, y) => [r10(x), r10(y)];

/** Hvilken side af huset vender mod vejen? Ud fra adressepunktet (lokalt), ellers skellet nærmest, ellers syd. */
export function streetSide(m, ob = outerBox(m)) {
  const c = [(ob.minX + ob.maxX) / 2, (ob.minY + ob.maxY) / 2], a = m.site?.addrPt;
  if (a && Math.hypot(a[0] - c[0], a[1] - c[1]) > 500) {
    const dx = a[0] - c[0], dy = a[1] - c[1];
    return Math.abs(dx) / ob.w > Math.abs(dy) / ob.d ? (dx > 0 ? "E" : "W") : dy > 0 ? "N" : "S";
  }
  const g = m.site?.grundPts;
  if (g?.length >= 3) {
    const d = { S: ob.minY - Math.min(...g.map((p) => p[1])), N: Math.max(...g.map((p) => p[1])) - ob.maxY, W: ob.minX - Math.min(...g.map((p) => p[0])), E: Math.max(...g.map((p) => p[0])) - ob.maxX };
    return Object.entries(d).sort((p, q) => p[1] - q[1])[0][0];
  }
  return "S";
}

// Rektanglets omkreds som parameter t (0..P) – til at føre ledninger rundt om huset
function rectPath(r) {
  const P = [[r.x0, r.y0], [r.x1, r.y0], [r.x1, r.y1], [r.x0, r.y1]], L = [r.x1 - r.x0, r.y1 - r.y0, r.x1 - r.x0, r.y1 - r.y0], tot = L.reduce((a, b) => a + b, 0);
  const tOf = ([x, y]) => {
    const d = [Math.abs(y - r.y0), Math.abs(x - r.x1), Math.abs(y - r.y1), Math.abs(x - r.x0)], k = d.indexOf(Math.min(...d));
    const before = L.slice(0, k).reduce((a, b) => a + b, 0);
    return before + [x - r.x0, y - r.y0, r.x1 - x, r.y1 - y][k];
  };
  const at = (t) => { t = ((t % tot) + tot) % tot; let k = 0; while (t > L[k]) { t -= L[k]; k = (k + 1) % 4; } const a = P[k], b = P[(k + 1) % 4], f = L[k] ? t / L[k] : 0; return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]; };
  const corners = [0, L[0], L[0] + L[1], L[0] + L[1] + L[2]];
  /** Korteste vej langs omkredsen fra t0 til t1 (med hjørner). */
  const between = (t0, t1) => {
    const fw = ((t1 - t0) % tot + tot) % tot, bw = tot - fw, dir = fw <= bw ? 1 : -1, len = Math.min(fw, bw), out = [at(t0)];
    const cs = corners.map((c) => ((dir > 0 ? c - t0 : t0 - c) % tot + tot) % tot).map((d, i) => [d, corners[i]]).filter(([d]) => d > 1 && d < len - 1).sort((p, q) => p[0] - q[0]);
    for (const [, c] of cs) out.push(at(c));
    out.push(at(t1)); return out;
  };
  return { tOf, at, between, tot };
}

/** Skæring mellem en stråle (fra p i retning d) og skel-polygonen – afstand i mm, eller null. */
function rayToPoly(p, d, poly) {
  let best = null;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length], ex = b[0] - a[0], ey = b[1] - a[1], den = d[0] * ey - d[1] * ex;
    if (Math.abs(den) < 1e-9) continue;
    const t = ((a[0] - p[0]) * ey - (a[1] - p[1]) * ex) / den, u = ((a[0] - p[0]) * d[1] - (a[1] - p[1]) * d[0]) / den;
    if (t > 0 && u >= 0 && u <= 1 && (best == null || t < best)) best = t;
  }
  return best;
}

/**
 * Kloakforslag: separatsystem med spildevand (Ø110, fald 20 ‰) fra de våde rum rundt om huset til en rensebrønd
 * og skelbrønd mod vejen, og regnvand fra fire tagnedløb til faskine i haven (LAR) eller til vejen.
 * opts.regn = "faskine" | "vej". Returnerer { ledninger, broende, stik, forslag: true, note, side }.
 */
export function sewerProposal(m, { regn = "faskine" } = {}) {
  if (!m?.walls?.length) return null;
  const ob = outerBox(m), side = streetSide(m, ob), off = 1000, g = m.site?.grundPts;
  const R = { x0: ob.minX - off, y0: ob.minY - off, x1: ob.maxX + off, y1: ob.maxY + off }, path = rectPath(R);
  const n = { S: [0, -1], N: [0, 1], E: [1, 0], W: [-1, 0] }[side];
  const mid = [(ob.minX + ob.maxX) / 2, (ob.minY + ob.maxY) / 2];
  // Rensebrønd ud for husets vejside (lidt forskudt fra midten, så den ikke står foran hoveddøren)
  const rb = side === "S" || side === "N" ? pt(mid[0] + ob.w * 0.18, side === "S" ? R.y0 : R.y1) : pt(side === "W" ? R.x0 : R.x1, mid[1] + ob.d * 0.18);
  // Afstand til skel mod vejen → skelbrønd 1 m inden for skel
  let toSkel = g?.length >= 3 ? rayToPoly(rb, n, g) : null;
  if (toSkel == null || toSkel > 40000) toSkel = 6000;
  const sk = pt(rb[0] + n[0] * Math.max(600, toSkel - 1000), rb[1] + n[1] * Math.max(600, toSkel - 1000)), stik = { x: r10(rb[0] + n[0] * toSkel), y: r10(rb[1] + n[1] * toSkel) };
  // Våde rum → tilslutninger (ud gennem nærmeste ydervæg)
  let rooms = []; try { rooms = detectRooms(m).filter((r) => WET.test(r.name)); } catch {}
  if (!rooms.length) rooms = [{ name: "Bad", lx: ob.minX + ob.w * 0.25, ly: ob.maxY - ob.d * 0.25 }, { name: "Køkken", lx: ob.maxX - ob.w * 0.25, ly: ob.maxY - ob.d * 0.25 }];
  const ledninger = [], broende = [{ ...xy(rb), type: "rensebroend", nr: "R1" }, { ...xy(sk), type: "skelbroend", nr: "S1" }];
  const tR = path.tOf(rb), spPts = new Map();
  for (const r of rooms) {
    const dists = { S: r.ly - ob.minY, N: ob.maxY - r.ly, W: r.lx - ob.minX, E: ob.maxX - r.lx }, s = Object.entries(dists).sort((p, q) => p[1] - q[1])[0][0];
    const c = s === "S" ? pt(r.lx, R.y0) : s === "N" ? pt(r.lx, R.y1) : s === "W" ? pt(R.x0, r.ly) : pt(R.x1, r.ly);
    const wall = s === "S" ? pt(r.lx, ob.minY) : s === "N" ? pt(r.lx, ob.maxY) : s === "W" ? pt(ob.minX, r.ly) : pt(ob.maxX, r.ly);
    ledninger.push({ type: "spildevand", pts: [wall, c], dim: "Ø110", fald: "20 ‰", note: r.name });
    spPts.set(r.name + c.join(","), c);
    if (/bad|bryggers|vask/i.test(r.name)) broende.push({ x: r10(r.lx), y: r10(r.ly), type: "gulvafloeb", nr: "G" + (broende.filter((b) => b.type === "gulvafloeb").length + 1) });
  }
  // Samleledning langs huset: fra den fjerneste tilslutning forbi de andre til rensebrønden
  const ts = [...spPts.values()].map((c) => ({ c, t: path.tOf(c), d: Math.min(((path.tOf(c) - tR) % path.tot + path.tot) % path.tot, ((tR - path.tOf(c)) % path.tot + path.tot) % path.tot) })).sort((p, q) => q.d - p.d);
  const done = [];
  for (const x of ts) {
    if (done.some((t) => Math.abs(t - x.t) < 50)) continue;
    const seg = path.between(x.t, tR).map(([a, b]) => pt(a, b));
    ledninger.push({ type: "spildevand", pts: seg, dim: "Ø110", fald: "20 ‰" });
    done.push(x.t);
  }
  ledninger.push({ type: "spildevand", pts: [rb, sk, [stik.x, stik.y]], dim: "Ø110", fald: "20 ‰", note: "Stikledning" });
  // Regnvand: tagnedløb i husets fire hjørner → tagbrønde → faskine i haven (min. 5 m fra huset, 2 m fra skel) eller til vejen
  const corners = [[ob.minX, ob.minY], [ob.maxX, ob.minY], [ob.maxX, ob.maxY], [ob.minX, ob.maxY]];
  const RR = { x0: ob.minX - 1600, y0: ob.minY - 1600, x1: ob.maxX + 1600, y1: ob.maxY + 1600 }, rp = rectPath(RR);
  const tb = corners.map(([x, y], i) => { const p = pt(x + (x === ob.minX ? -300 : 300), y + (y === ob.minY ? -300 : 300)); broende.push({ ...xy(p), type: "tagbroend", nr: "T" + (i + 1) }); return p; });
  const back = { S: "N", N: "S", E: "W", W: "E" }[side], nb = { S: [0, -1], N: [0, 1], E: [1, 0], W: [-1, 0] }[back];
  let target, tType;
  if (regn === "vej") { target = pt(sk[0] + (side === "S" || side === "N" ? -1200 : 0), sk[1] + (side === "E" || side === "W" ? -1200 : 0)); tType = "skelbroend"; }
  else {
    let room = g?.length >= 3 ? rayToPoly([mid[0] + nb[0] * (ob.w / 2), mid[1] + nb[1] * (ob.d / 2)], nb, g) : null;
    if (room == null) room = 9000;
    const dist = Math.max(5000, Math.min(room - 2000, 8000));
    const base = back === "S" ? [mid[0], ob.minY] : back === "N" ? [mid[0], ob.maxY] : back === "W" ? [ob.minX, mid[1]] : [ob.maxX, mid[1]];
    target = pt(base[0] + nb[0] * dist, base[1] + nb[1] * dist); tType = "faskine";
  }
  broende.push({ ...xy(target), type: tType, nr: tType === "faskine" ? "F1" : "S2" });
  const cl = (v, a, b) => Math.max(a, Math.min(b, v)), exit = pt(cl(target[0], RR.x0, RR.x1), cl(target[1], RR.y0, RR.y1)), tExit = rp.tOf(exit);
  for (const p of tb) {
    const q = rp.at(rp.tOf(p)), seg = [p, pt(...q), ...rp.between(rp.tOf(q), tExit).slice(1).map(([a, b]) => pt(a, b))];
    ledninger.push({ type: "regnvand", pts: seg, dim: "Ø110", fald: "10 ‰" });
  }
  ledninger.push({ type: "regnvand", pts: [pt(...rp.at(tExit)), target], dim: "Ø110", fald: "10 ‰", note: regn === "vej" ? "Til regnvandsstik" : "Til faskine" });
  return { ledninger: dedupe(ledninger), broende, stik, side, forslag: true, note: `Forslag (separatsystem) – ikke kommunens registrerede kloak. Skal projekteres af autoriseret kloakmester.` };
}
const xy = ([x, y]) => ({ x, y });
const dedupe = (ls) => ls.filter((l) => l.pts.length >= 2 && l.pts.some((p, i) => i && Math.hypot(p[0] - l.pts[i - 1][0], p[1] - l.pts[i - 1][1]) > 50));

export const STYLE = { spildevand: { c: "#8a5a2b", dash: "", navn: "Spildevand" }, regnvand: { c: "#1f6fb2", dash: "10 6", navn: "Regnvand" }, faelles: { c: "#6b3fa0", dash: "", navn: "Fællesledning" }, draen: { c: "#2e8b57", dash: "3 5", navn: "Dræn" } };
export const WELLS = { rensebroend: "Rensebrønd Ø315", skelbroend: "Skelbrønd Ø425", tagbroend: "Tagbrønd m. sandfang", sandfang: "Sandfang", faskine: "Faskine", gulvafloeb: "Gulvafløb", broend: "Brønd" };
const PRICE = { spildevand: 1250, regnvand: 950, faelles: 1250, draen: 600, rensebroend: 9500, skelbroend: 11500, tagbroend: 4500, sandfang: 5500, faskine: 14000, gulvafloeb: 2500, broend: 6000 };

const segLen = (pts) => pts.reduce((s, p, i) => (i ? s + Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) : 0), 0);
/** Mængder og pris (vejledende, inkl. gravearbejde, ekskl. moms). */
export function sewerQuantities(k) {
  const len = {}, wells = {};
  for (const l of k?.ledninger || []) len[l.type] = (len[l.type] || 0) + segLen(l.pts) / 1000;
  for (const b of k?.broende || []) wells[b.type] = (wells[b.type] || 0) + 1;
  const rows = [...Object.entries(len).map(([t, v]) => ({ post: `${STYLE[t]?.navn || t} Ø110`, mængde: Math.round(v * 10) / 10, enhed: "m", beløb: Math.round(v * (PRICE[t] || 1000)) })),
    ...Object.entries(wells).map(([t, n]) => ({ post: WELLS[t] || t, mængde: n, enhed: "stk", beløb: n * (PRICE[t] || 5000) }))];
  return { rows, total: rows.reduce((s, r) => s + r.beløb, 0), len, wells };
}

/**
 * Kloakplan 1:100 som tegningsark: huset (vægge og rum), skel, alle ledninger med dimension, fald og længde,
 * nummererede brønde, stik, signaturforklaring og titelblok.
 */
export function kloakPlanSVG(m, { title = "Kloakplan", project = "" } = {}) {
  const k = m.site?.kloak; if (!m.walls?.length) return "";
  const ob = outerBox(m), g = m.site?.grundPts || [];
  const allP = [...m.walls.flatMap((w) => [[w.x1, w.y1], [w.x2, w.y2]]), ...g, ...(k?.ledninger || []).flatMap((l) => l.pts), ...(k?.broende || []).map((b) => [b.x, b.y])];
  let minX = Math.min(...allP.map((p) => p[0])), maxX = Math.max(...allP.map((p) => p[0])), minY = Math.min(...allP.map((p) => p[1])), maxY = Math.max(...allP.map((p) => p[1]));
  const span = Math.max(maxX - minX, maxY - minY), fs = Math.max(260, span / 52), lw = fs / 9, pad = fs * 4, Y = (y) => -y, tbH = fs * 6;
  const P = [], esc = (s) => String(s).replace(/[<&>"]/g, "");
  if (g.length >= 3) P.push(`<polygon points="${g.map(([x, y]) => `${x},${Y(y)}`).join(" ")}" fill="#f6faf2" stroke="#c2410c" stroke-width="${lw * 1.4}" stroke-dasharray="${lw * 14} ${lw * 5} ${lw * 3} ${lw * 5}"/>`);
  // Huset
  for (const w of m.walls) P.push(`<line x1="${w.x1}" y1="${Y(w.y1)}" x2="${w.x2}" y2="${Y(w.y2)}" stroke="${w.phase === "ny" ? "#d9483b" : w.type === "int" ? "#9aa0a6" : "#2b2f36"}" stroke-width="${w.type === "int" ? (w.thickness || 100) : (w.thickness || 300)}" stroke-linecap="square"/>`);
  try { for (const r of detectRooms(m)) P.push(`<text x="${r.lx}" y="${Y(r.ly)}" font-size="${fs * 0.75}" text-anchor="middle" fill="#6b7280">${esc(r.name)}</text>`); } catch {}
  // Ledninger
  const lab = [];
  for (const l of k?.ledninger || []) {
    const st = STYLE[l.type] || STYLE.spildevand;
    P.push(`<polyline points="${l.pts.map(([x, y]) => `${x},${Y(y)}`).join(" ")}" fill="none" stroke="${st.c}" stroke-width="${lw * 2.6}" stroke-linejoin="round" stroke-linecap="round"${st.dash ? ` stroke-dasharray="${st.dash.split(" ").map((v) => +v * lw).join(" ")}"` : ""}/>`);
    // pil for faldretning + tekst på længste stykke
    let bi = 1, bl = 0; for (let i = 1; i < l.pts.length; i++) { const L = Math.hypot(l.pts[i][0] - l.pts[i - 1][0], l.pts[i][1] - l.pts[i - 1][1]); if (L > bl) { bl = L; bi = i; } }
    if (bl > fs * 6) {
      const a = l.pts[bi - 1], b = l.pts[bi], mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2, ang = Math.atan2(-(b[1] - a[1]), b[0] - a[0]) * 180 / Math.PI, rot = ang > 90 || ang < -90 ? ang + 180 : ang;
      P.push(`<path d="M${-fs * 0.5} ${-fs * 0.3} L0 0 L${-fs * 0.5} ${fs * 0.3}" transform="translate(${mx + (b[0] - a[0]) / bl * fs} ${Y(my + (b[1] - a[1]) / bl * fs)}) rotate(${ang})" fill="none" stroke="${st.c}" stroke-width="${lw * 1.6}"/>`);
      lab.push(`<text x="${mx}" y="${Y(my)}" dy="${-fs * 0.55}" font-size="${fs * 0.62}" text-anchor="middle" fill="${st.c}" font-weight="600" transform="rotate(${rot} ${mx} ${Y(my)})" paint-order="stroke" stroke="#fff" stroke-width="${lw * 3}">${l.dim || "Ø110"} · ${l.fald || ""} · ${(segLen(l.pts) / 1000).toFixed(1).replace(".", ",")} m</text>`);
    }
  }
  // Brønde
  for (const b of k?.broende || []) {
    const r = b.type === "skelbroend" ? fs * 0.75 : b.type === "rensebroend" ? fs * 0.6 : b.type === "gulvafloeb" ? fs * 0.3 : fs * 0.45;
    if (b.type === "faskine") P.push(`<rect x="${b.x - fs * 2}" y="${Y(b.y) - fs * 1.2}" width="${fs * 4}" height="${fs * 2.4}" fill="#dbeafe" stroke="#1f6fb2" stroke-width="${lw * 1.6}" stroke-dasharray="${lw * 4} ${lw * 3}"/>`);
    else P.push(`<circle cx="${b.x}" cy="${Y(b.y)}" r="${r}" fill="#fff" stroke="#222" stroke-width="${lw * 1.6}"/>${b.type === "gulvafloeb" ? `<path d="M${b.x - r} ${Y(b.y)}H${b.x + r}M${b.x} ${Y(b.y) - r}V${Y(b.y) + r}" stroke="#222" stroke-width="${lw}"/>` : ""}`);
    if (b.nr) lab.push(`<text x="${b.x + r + fs * 0.25}" y="${Y(b.y) - r * 0.3}" font-size="${fs * 0.7}" font-weight="700" fill="#111" paint-order="stroke" stroke="#fff" stroke-width="${lw * 3}">${esc(b.nr)}</text>`);
  }
  if (k?.stik) P.push(`<path d="M${k.stik.x - fs * 0.6} ${Y(k.stik.y) - fs * 0.6}L${k.stik.x + fs * 0.6} ${Y(k.stik.y) + fs * 0.6}M${k.stik.x + fs * 0.6} ${Y(k.stik.y) - fs * 0.6}L${k.stik.x - fs * 0.6} ${Y(k.stik.y) + fs * 0.6}" stroke="#111" stroke-width="${lw * 2}"/>`, `<text x="${k.stik.x + fs * 0.9}" y="${Y(k.stik.y) + fs * 0.25}" font-size="${fs * 0.7}" font-weight="700" fill="#111">Stik</text>`);
  // Rammer, signaturer, brøndliste og titelblok
  const vx = minX - pad, vy = Y(maxY) - pad, vw = maxX - minX + pad * 2 + fs * 16, vh = maxY - minY + pad * 2 + tbH;
  const lx = maxX + pad * 0.6; let ly = Y(maxY);
  const leg = [`<text x="${lx}" y="${ly}" font-size="${fs * 0.8}" font-weight="700" fill="#111">Signaturer</text>`];
  for (const t of [...new Set((k?.ledninger || []).map((l) => l.type))]) { ly += fs * 1.2; const st = STYLE[t] || STYLE.spildevand; leg.push(`<line x1="${lx}" y1="${ly - fs * 0.25}" x2="${lx + fs * 2}" y2="${ly - fs * 0.25}" stroke="${st.c}" stroke-width="${lw * 2.6}"${st.dash ? ` stroke-dasharray="${st.dash.split(" ").map((v) => +v * lw).join(" ")}"` : ""}/><text x="${lx + fs * 2.5}" y="${ly}" font-size="${fs * 0.62}" fill="#222">${st.navn}</text>`); }
  ly += fs * 1.6; leg.push(`<text x="${lx}" y="${ly}" font-size="${fs * 0.8}" font-weight="700" fill="#111">Brønde</text>`);
  for (const b of (k?.broende || []).slice(0, 14)) { ly += fs * 1.0; leg.push(`<text x="${lx}" y="${ly}" font-size="${fs * 0.58}" fill="#222"><tspan font-weight="700">${esc(b.nr || "")}</tspan> ${esc(WELLS[b.type] || b.type)}</text>`); }
  const q = sewerQuantities(k);
  ly += fs * 1.6; leg.push(`<text x="${lx}" y="${ly}" font-size="${fs * 0.8}" font-weight="700" fill="#111">Mængder</text>`);
  for (const [t, v] of Object.entries(q.len)) { ly += fs * 1.0; leg.push(`<text x="${lx}" y="${ly}" font-size="${fs * 0.58}" fill="#222">${STYLE[t]?.navn || t}: ${v.toFixed(1).replace(".", ",")} m</text>`); }
  const tbY = vy + vh - tbH + fs * 0.6, tbX = vx + fs;
  const tb = `<rect x="${tbX}" y="${tbY}" width="${vw - fs * 2}" height="${tbH - fs * 1.2}" fill="#fff" stroke="#111" stroke-width="${lw * 1.2}"/>
    <text x="${tbX + fs * 0.6}" y="${tbY + fs * 1.3}" font-size="${fs * 1.1}" font-weight="800" fill="#111">${esc(title)}${k?.forslag ? " – forslag" : ""}</text>
    <text x="${tbX + fs * 0.6}" y="${tbY + fs * 2.6}" font-size="${fs * 0.62}" fill="#333">${esc(project || m.site?.adresse || "")} · Mål 1:100 (A3) · Separatsystem · Fald spildevand min. 20 ‰, regnvand min. 10 ‰</text>
    <text x="${tbX + fs * 0.6}" y="${tbY + fs * 3.7}" font-size="${fs * 0.55}" fill="#9a3412">${esc(k?.note || "Kloak fra kommunens kloaktegning")}</text>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" class="kloak-sheet" viewBox="${vx} ${vy} ${vw} ${vh}" font-family="Inter,system-ui,Helvetica,Arial,sans-serif" role="img" aria-label="${esc(title)}">
    <rect x="${vx}" y="${vy}" width="${vw}" height="${vh}" fill="#fff"/>${P.join("")}${lab.join("")}${leg.join("")}${tb}
    ${k ? "" : `<text x="${(minX + maxX) / 2}" y="${Y((minY + maxY) / 2) + fs * 3}" font-size="${fs}" text-anchor="middle" fill="#9a3412">Ingen kloak endnu – tryk "Lav kloakforslag" eller hent kommunens kloaktegning</text>`}</svg>`;
}
