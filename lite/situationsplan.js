// Situationsplan til byggeansøgningen: grund med skel og skelmål, vej, hus (eksisterende gråt, nyt rødt), udhuse, terrasse og indkørsel,
// husets ydermål, afstande til skel, kloak, nordpil, målestok og en boks med arealer og byggeret. Tegnes i modellens mål (mm), så arket
// kan lægges i 1:200 eller 1:500. Ren funktion.
import { outerBox, skelDistances } from "./cad-plan.js";
import { annexRects } from "./cad.js";
import { sitePartsSVG, siteParts, UDEMAT, udePattern } from "./site-elements.js";
import { bedSVG, moebelSVG, traeSVG, udeplan } from "./udeareal.js";
import { dk, esc, omrids, polyAreal } from "./inst-grund.js";
import { ansoegningsData, BYGGERET } from "./ansoegning.js";
import { klip } from "./naboer.js";
import { nytOgGammelt } from "./myndighed.js";

const Y = (y) => -y, P = (p) => `${p[0].toFixed(0)},${Y(p[1]).toFixed(0)}`;
const KL = { spildevand: ["#8a5a2b", ""], regnvand: ["#1f6fb2", "10 6"], faelles: ["#6b3fa0", ""], draen: ["#2e8b57", "3 5"] };
/** Mållinje fra a til b med skråstreger og tekst langs linjen. */
function maal(a, b, txt, fs, c = "#222", off = 0) {
  const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, ux = (b[0] - a[0]) / l, uy = (b[1] - a[1]) / l, nx = -uy, ny = ux, A = [a[0] + nx * off, a[1] + ny * off], B = [b[0] + nx * off, b[1] + ny * off], k = fs * 0.3, mx = (A[0] + B[0]) / 2, my = (A[1] + B[1]) / 2;
  let ang = (Math.atan2(-(B[1] - A[1]), B[0] - A[0]) * 180) / Math.PI; if (ang > 90 || ang <= -90) ang += 180;
  const ln = (p, q, w) => `<line x1="${p[0].toFixed(0)}" y1="${Y(p[1]).toFixed(0)}" x2="${q[0].toFixed(0)}" y2="${Y(q[1]).toFixed(0)}" stroke="${c}" stroke-width="${w}"/>`;
  return ln(A, B, fs * 0.045) + [A, B].map((p) => ln([p[0] - (ux + nx) * k, p[1] - (uy + ny) * k], [p[0] + (ux + nx) * k, p[1] + (uy + ny) * k], fs * 0.08)).join("") + (off ? ln(a, A, fs * 0.03) + ln(b, B, fs * 0.03) : "")
    + `<text x="${mx.toFixed(0)}" y="${Y(my).toFixed(0)}" dy="${-fs * 0.3}" font-size="${fs * 0.8}" text-anchor="middle" fill="${c}" font-weight="600" transform="rotate(${ang.toFixed(1)} ${mx.toFixed(0)} ${Y(my).toFixed(0)})" paint-order="stroke" stroke="#fff" stroke-width="${fs * 0.22}">${esc(txt)}</text>`;
}

/** opts.boks = false udelader boksen med arealer (fx til en miniature). */
export function situationsplanSVG(m, { boks = true } = {}) {
  if (!m.walls?.length) return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 40"><text x="4" y="20" font-size="6">Ingen vægge</text></svg>`;
  const g = m.site?.grundPts || [], ud = m.site?.udhuse || [], ob = outerBox(m), O = omrids(m), kl = m.site?.kloak, D = ansoegningsData(m), har = g.length >= 3;
  const U = udeplan(m), HV = U.have ? U : { traeer: [], bede: [], dele: [] };   // haven: træer, bede og belægning
  const alle = [...g, ...HV.traeer.flatMap((t) => [[t.x - t.d / 2, t.y - t.d / 2], [t.x + t.d / 2, t.y + t.d / 2]]), ...ud.flatMap((u) => u.pts || []), ...siteParts(m).flatMap((e) => [[e.x0, e.y0], [e.x1, e.y1]]), [ob.minX - 2500, ob.minY - 2500], [ob.maxX + 2500, ob.maxY + 2500], ...(kl?.broende || []).map((b) => [b.x, b.y])];
  let minX = Math.min(...alle.map((p) => p[0])), maxX = Math.max(...alle.map((p) => p[0])), minY = Math.min(...alle.map((p) => p[1])), maxY = Math.max(...alle.map((p) => p[1]));
  if (har && m.site?.naboer?.length) { minX -= 5000; maxX += 5000; minY -= 5000; maxY += 5000; }   // så meget, at man ser, hvor tæt naboerne ligger
  const span = Math.max(maxX - minX, maxY - minY), fs = Math.max(510, span / 68), lw = fs / 14, S = [];
  // Nabohuse fra kortet: tynde omrids, klippet til arket
  const NB = () => (m.site?.naboer || []).map((n) => klip(n.pts || [], { x0: minX, x1: maxX, y0: minY, y1: maxY })).filter((p) => p.length > 2), nabo = () => NB().map((p) => `<polygon points="${p.map(P).join(" ")}" fill="#efefec" stroke="#8d9299" stroke-width="${lw}"/>`).join("");
  // Vej: uden for det skel, adressepunktet ligger ved
  const a = m.site?.addrPt, vejnavn = String(D.adresse || "").split(",")[0].replace(/\s+\d+\s*\w?$/, "").trim();
  if (har) {
    let vi = -1, bd = Infinity; const c = [(ob.minX + ob.maxX) / 2, (ob.minY + ob.maxY) / 2], ref = a && Math.hypot(a[0] - c[0], a[1] - c[1]) > 500 ? a : null;
    if (ref) g.forEach((p, i) => { const q = g[(i + 1) % g.length], l2 = (q[0] - p[0]) ** 2 + (q[1] - p[1]) ** 2 || 1, t = Math.max(0, Math.min(1, ((ref[0] - p[0]) * (q[0] - p[0]) + (ref[1] - p[1]) * (q[1] - p[1])) / l2)), d = Math.hypot(ref[0] - p[0] - (q[0] - p[0]) * t, ref[1] - p[1] - (q[1] - p[1]) * t); if (d < bd) { bd = d; vi = i; } });
    if (vi >= 0) { const p = g[vi], q = g[(vi + 1) % g.length], l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1, gc = [g.reduce((s, v) => s + v[0], 0) / g.length, g.reduce((s, v) => s + v[1], 0) / g.length]; let nx = (q[1] - p[1]) / l, ny = -(q[0] - p[0]) / l; if ((gc[0] - p[0]) * nx + (gc[1] - p[1]) * ny > 0) { nx = -nx; ny = -ny; }
      const b = 4500, V = [p, q, [q[0] + nx * b, q[1] + ny * b], [p[0] + nx * b, p[1] + ny * b]], mx = (p[0] + q[0]) / 2 + nx * b * 0.55, my = (p[1] + q[1]) / 2 + ny * b * 0.55; let ang = (Math.atan2(-(q[1] - p[1]), q[0] - p[0]) * 180) / Math.PI; if (ang > 90 || ang <= -90) ang += 180;
      S.push(`<polygon points="${V.map(P).join(" ")}" fill="#e6e6e3" stroke="none"/><text x="${mx.toFixed(0)}" y="${Y(my).toFixed(0)}" font-size="${fs}" text-anchor="middle" fill="#555" font-weight="700" letter-spacing="${fs * 0.15}" transform="rotate(${ang.toFixed(1)} ${mx.toFixed(0)} ${Y(my).toFixed(0)})">${esc((vejnavn || "Vej").toUpperCase())}</text>`);
      for (const v of V) { minX = Math.min(minX, v[0]); maxX = Math.max(maxX, v[0]); minY = Math.min(minY, v[1]); maxY = Math.max(maxY, v[1]); } }
    S.push(nabo());
    // Grund, skel, skelpunkter og skellængder
    S.push(`<polygon points="${g.map(P).join(" ")}" fill="#f3f8ee" stroke="#c0392b" stroke-width="${lw * 1.5}" stroke-dasharray="${lw * 16} ${lw * 5} ${lw * 2} ${lw * 5}"/>`);
    g.forEach((p, i) => { const q = g[(i + 1) % g.length], l = Math.hypot(q[0] - p[0], q[1] - p[1]), mx = (p[0] + q[0]) / 2, my = (p[1] + q[1]) / 2, gc = [g.reduce((s, v) => s + v[0], 0) / g.length, g.reduce((s, v) => s + v[1], 0) / g.length]; let nx = (q[1] - p[1]) / (l || 1), ny = -(q[0] - p[0]) / (l || 1); if ((gc[0] - mx) * nx + (gc[1] - my) * ny < 0) { nx = -nx; ny = -ny; } let ang = (Math.atan2(-(q[1] - p[1]), q[0] - p[0]) * 180) / Math.PI; if (ang > 90 || ang <= -90) ang += 180;
      S.push(`<circle cx="${p[0]}" cy="${Y(p[1])}" r="${fs * 0.22}" fill="#fff" stroke="#c0392b" stroke-width="${lw}"/>`); if (l > fs * 8) S.push(`<text x="${(mx + nx * fs * 0.9).toFixed(0)}" y="${Y(my + ny * fs * 0.9).toFixed(0)}" dy="${fs * 0.25}" font-size="${fs * 0.7}" text-anchor="middle" fill="#a93226" transform="rotate(${ang.toFixed(1)} ${(mx + nx * fs * 0.9).toFixed(0)} ${Y(my + ny * fs * 0.9).toFixed(0)})">skel ${dk(l / 1000, 2)} m</text>`); });
  }
  if (HV.traeer.length && !har) S.push(`<rect x="${minX - 800}" y="${Y(maxY) - 800}" width="${maxX - minX + 1600}" height="${maxY - minY + 1600}" fill="#f3f8ee"/>`);
  S.push(`<g color="#555">${sitePartsSVG(m, { Y, fs: fs * 0.7, stroke: lw })}</g>`);
  for (const u of ud) { if (!u.pts?.length) continue; const c = [u.pts.reduce((s, p) => s + p[0], 0) / u.pts.length, u.pts.reduce((s, p) => s + p[1], 0) / u.pts.length]; S.push(`<polygon points="${u.pts.map(P).join(" ")}" fill="#e5e2dc" stroke="#444" stroke-width="${lw * 1.2}"/><text x="${c[0].toFixed(0)}" y="${Y(c[1]).toFixed(0)}" font-size="${fs * 0.68}" text-anchor="middle" fill="#333">${esc(u.type || "Udhus")}</text><text x="${c[0].toFixed(0)}" y="${(Y(c[1]) + fs * 0.85).toFixed(0)}" font-size="${fs * 0.6}" text-anchor="middle" fill="#555">${dk(u.areal || polyAreal(u.pts) / 1e6, 0)} m²</text>`); }
  // Kloak (tyndt): ledninger uden for huset, brønde og stik
  if (kl) { for (const l of (kl.ledninger || []).filter((x) => !x.inde || x.stamme)) { const [c, dash] = KL[l.type] || KL.spildevand; S.push(`<polyline points="${l.pts.map(P).join(" ")}" fill="none" stroke="${c}" stroke-width="${lw * 1.3}"${dash ? ` stroke-dasharray="${dash.split(" ").map((v) => +v * lw).join(" ")}"` : ""}/>`); }
    for (const b of (kl.broende || []).filter((x) => x.type !== "gulvafloeb")) S.push(b.type === "faskine" ? `<rect x="${b.x - (kl.faskine ? (kl.faskine.langs === "x" ? kl.faskine.l : kl.faskine.b) * 500 : 1500)}" y="${Y(b.y) - (kl.faskine ? (kl.faskine.langs === "x" ? kl.faskine.b : kl.faskine.l) * 500 : 900)}" width="${kl.faskine ? (kl.faskine.langs === "x" ? kl.faskine.l : kl.faskine.b) * 1000 : 3000}" height="${kl.faskine ? (kl.faskine.langs === "x" ? kl.faskine.b : kl.faskine.l) * 1000 : 1800}" fill="#dbeafe" stroke="#1f6fb2" stroke-width="${lw}" stroke-dasharray="${lw * 4} ${lw * 3}"/>` : `<circle cx="${b.x}" cy="${Y(b.y)}" r="${fs * (b.type === "skelbroend" ? 0.42 : 0.3)}" fill="#fff" stroke="#222" stroke-width="${lw}"/>`);
    if (kl.stik) S.push(`<path d="M${kl.stik.x - fs * 0.4} ${Y(kl.stik.y) - fs * 0.4}L${kl.stik.x + fs * 0.4} ${Y(kl.stik.y) + fs * 0.4}M${kl.stik.x + fs * 0.4} ${Y(kl.stik.y) - fs * 0.4}L${kl.stik.x - fs * 0.4} ${Y(kl.stik.y) + fs * 0.4}" stroke="#222" stroke-width="${lw * 1.4}"/>`); }
  S.push(HV.dele.map((e) => moebelSVG(e, Y, lw)).join(""), HV.bede.map((b) => bedSVG(b, Y, lw * 0.8)).join(""), HV.traeer.map((t) => traeSVG(t, Y, lw * 0.8)).join(""));
  // Huset: eksisterende gråt, nyt rødt
  S.push(`<defs><pattern id="sp-hus" width="${fs * 0.7}" height="${fs * 0.7}" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="${fs * 0.7}" stroke="#8b9199" stroke-width="${lw * 0.7}"/></pattern></defs><polygon points="${O.map(P).join(" ")}" fill="#eceef0"/><polygon points="${O.map(P).join(" ")}" fill="url(#sp-hus)" stroke="#1d2026" stroke-width="${lw * 2.6}" stroke-linejoin="miter"/>`);
  const NG = nytOgGammelt(m), a0 = m.annex, ny = [...annexRects(m).filter(() => !!m.meta?.eksisterende), ...(a0 ? [a0] : [])], tA = (m.walls?.find((w) => w.type !== "int")?.thickness || 0) / 2;
  if (a0) { const V = a0.side === "E" || a0.side === "W"; ny[ny.length - 1] = { x0: a0.x0 - (V && a0.side === "E" ? -tA : tA), x1: a0.x1 + (V && a0.side === "W" ? -tA : tA), y0: a0.y0 - (!V && a0.side === "N" ? -tA : tA), y1: a0.y1 + (!V && a0.side === "S" ? -tA : tA) }; }
  for (const r of ny) S.push(`<rect x="${r.x0}" y="${Y(r.y1)}" width="${r.x1 - r.x0}" height="${r.y1 - r.y0}" fill="#f6cdc8" stroke="#d0352b" stroke-width="${lw * 2.6}"/>`);
  const oh = a0 ? outerBox({ ...m, walls: m.walls.filter((w) => w.phase !== "ny") }) : ob, cx = (oh.minX + oh.maxX) / 2, cy = oh.minY + Math.min(oh.d * 0.3, 2600), navn = m.meta?.objekt?.navn || (D.etager > 1 ? `Bolig, ${D.etager} etager` : "Bolig");
  S.push(`<g paint-order="stroke" stroke="#eceef0" stroke-width="${fs * 0.3}" text-anchor="middle" fill="#111"><text x="${cx.toFixed(0)}" y="${Y(cy).toFixed(0)}" font-size="${fs}" font-weight="700">${esc(navn)}</text><text x="${cx.toFixed(0)}" y="${(Y(cy) + fs * 1.15).toFixed(0)}" font-size="${fs * 0.75}">${dk(D.hus)} m² · gulv ±0,00 · terræn −0,15</text>${ny.length ? `<text x="${cx.toFixed(0)}" y="${(Y(cy) + fs * 2.15).toFixed(0)}" font-size="${fs * 0.7}" fill="#b3261e">rødt = nyt</text>` : ""}</g>`);
  // Ydermål og afstande til skel
  S.push(maal([ob.minX, ob.maxY], [ob.maxX, ob.maxY], dk(ob.w / 1000, 2), fs, "#222", fs * 1.5), maal([ob.maxX, ob.minY], [ob.maxX, ob.maxY], dk(ob.d / 1000, 2), fs, "#222", -fs * 1.5));
  const dist = skelDistances(m).slice(0, 4); for (const d of dist) S.push(maal(d.p, d.f, dk(d.d / 1000, 2), fs, d.d < BYGGERET.skel * 1000 ? "#d0352b" : "#1f5fa8"));
  // Nordpil og målestok
  const pad = fs * 2.2, th = m.site?.frame?.theta, na = fs * 1.5, nx0 = maxX - na * 0.2, ny0 = maxY + pad * 0.2 + na;
  S.push(`<g transform="translate(${nx0.toFixed(0)} ${Y(ny0).toFixed(0)}) rotate(${(((th || 0) * 180) / Math.PI).toFixed(1)})"><circle r="${na}" fill="#fff" stroke="#222" stroke-width="${lw}"/><path d="M0 ${-na * 0.85}L${na * 0.4} ${na * 0.55}L0 ${na * 0.2}L${-na * 0.4} ${na * 0.55}Z" fill="#222"/><text y="${-na * 1.2}" text-anchor="middle" font-size="${fs}" font-weight="700" fill="#111">N</text></g>`);
  const sx = minX, sy = minY - pad * 0.9, seg = span > 60000 ? 10000 : 5000;
  S.push([0, 1].map((i) => `<rect x="${sx + i * seg}" y="${Y(sy)}" width="${seg}" height="${fs * 0.3}" fill="${i ? "#fff" : "#222"}" stroke="#222" stroke-width="${lw * 0.6}"/>`).join("") + [0, 1, 2].map((i) => `<text x="${sx + i * seg}" y="${Y(sy) + fs * 1.15}" font-size="${fs * 0.65}" text-anchor="middle" fill="#222">${(i * seg) / 1000}${i === 2 ? " m" : ""}</text>`).join(""));
  // Boks med arealer, byggeret og signaturer
  const bx = maxX + pad * 1.2, R = []; let by = Y(maxY) + fs * 0.2; const bw = fs * 21;
  if (boks) {
    const H = (t) => { by += fs * 1.9; R.push(`<text x="${bx}" y="${by}" font-size="${fs * 0.95}" font-weight="700" fill="#111">${esc(t)}</text><line x1="${bx}" y1="${by + fs * 0.35}" x2="${bx + bw}" y2="${by + fs * 0.35}" stroke="#111" stroke-width="${lw * 0.8}"/>`); by += fs * 0.3; }, L = (k, v, c = "#222") => { by += fs * 1.2; R.push(`<text x="${bx}" y="${by}" font-size="${fs * 0.72}" fill="#333">${esc(k)}</text><text x="${bx + bw}" y="${by}" font-size="${fs * 0.72}" text-anchor="end" font-weight="600" fill="${c}">${esc(v)}</text>`); }, rd = (ok) => (ok ? "#1a7f37" : "#d0352b");
    by -= fs * 1.5; H("Ejendom"); L("Adresse", D.adresse || "–"); L("Matrikel", D.matrikel || "–"); L("Grundareal", D.grund ? `${dk(D.grund, 0)} m²` : "ikke hentet");
    H("Bebyggelse"); L("Bolig, bebygget", `${dk(D.hus)} m²`); L("Udhuse, garage, carport", `${dk(D.udhuse)} m²`); L("Etageareal, der regnes med", `${dk(D.medregnet)} m²`); if (D.pct != null) L(`Bebyggelsesprocent (højst ${D.maksPct} %)`, `${dk(D.pct)} %`, rd(D.pct <= D.maksPct));
    L(`Etager (højst ${BYGGERET.etager})`, String(D.etager), rd(D.etager <= BYGGERET.etager)); if (D.hoejde != null) L(`Højde (højst ${dk(BYGGERET.hoejde)} m)`, `${dk(D.hoejde)} m`, rd(D.hoejde <= BYGGERET.hoejde)); if (D.skel != null) L(`Nærmeste skel (mindst ${dk(BYGGERET.skel)} m)`, `${dk(D.skel, 2)} m`, rd(D.skel >= BYGGERET.skel));
    H("Signaturer"); const sg = (svg, t) => { by += fs * 1.3; R.push(`<g transform="translate(${bx} ${by - fs * 0.25})">${svg}</g><text x="${bx + fs * 3.2}" y="${by}" font-size="${fs * 0.72}" fill="#333">${esc(t)}</text>`); }, ln = (c, w, d = "") => `<line x1="0" y1="0" x2="${fs * 2.6}" y2="0" stroke="${c}" stroke-width="${w}"${d ? ` stroke-dasharray="${d}"` : ""}/>`;
    sg(ln("#c0392b", lw * 1.5, `${lw * 16} ${lw * 5} ${lw * 2} ${lw * 5}`), "Skel med skelpunkt"); sg(`<rect x="0" y="${-fs * 0.4}" width="${fs * 2.6}" height="${fs * 0.8}" fill="#dfe2e5" stroke="#1d2026" stroke-width="${lw * 2}"/>`, NG.eksisterende ? "Eksisterende bygning" : "Ny bygning"); if (ny.length) sg(`<rect x="0" y="${-fs * 0.4}" width="${fs * 2.6}" height="${fs * 0.8}" fill="#f6cdc8" stroke="#d0352b" stroke-width="${lw * 2}"/>`, "Ny tilbygning");
    sg(ln("#1f5fa8", lw), "Afstand til skel (m)"); if (kl) { sg(ln("#8a5a2b", lw * 1.3), "Spildevand"); sg(ln("#1f6fb2", lw * 1.3, `${lw * 10} ${lw * 6}`), "Regnvand"); sg(`<circle cx="${fs * 1.3}" cy="0" r="${fs * 0.32}" fill="#fff" stroke="#222" stroke-width="${lw}"/>`, "Brønd (se afløbsplan)"); }
    if (har && NB().length) sg(`<rect x="0" y="${-fs * 0.4}" width="${fs * 2.6}" height="${fs * 0.8}" fill="#efefec" stroke="#8d9299" stroke-width="${lw}"/>`, "Nabobygning fra kortet");
    HV.dele.forEach((e, i) => { const M = UDEMAT[e.mat]; sg(`${M ? `<defs>${udePattern("spu" + i, e.mat)}</defs>` : ""}<rect x="0" y="${-fs * 0.4}" width="${fs * 2.6}" height="${fs * 0.8}" fill="${M ? `url(#spu${i})` : "#ddd"}" stroke="#333" stroke-width="${lw * 0.6}"/>`, `${e.navn}${M ? `, ${M.navn.toLowerCase()}` : ""}: ${dk(e.areal)} m²`); });
    if (HV.bede.length) sg(bedSVG({ x0: 0, x1: fs * 2.6, y0: -fs * 0.4, y1: fs * 0.4 }, Y, lw * 0.6), "Bed med stauder"); if (HV.traeer.length) sg(`<circle cx="${fs * 1.3}" cy="0" r="${fs * 0.45}" fill="#9db985" stroke="#5f7a45" stroke-width="${lw}"/><circle cx="${fs * 1.3}" cy="0" r="${fs * 0.09}" fill="#6b4a32"/>`, `${HV.traeer.length} ${HV.traeer.length === 1 ? "træ" : "træer"}: ${[...new Set(HV.traeer.map((t) => t.navn.toLowerCase()))].join(", ")}`);
    by += fs * 1.6; for (const t of [har ? (th != null ? "Skel og nord er hentet fra matrikelkortet." : "Nord er ikke kendt – tjek nordpilen.") : "Skel er ikke hentet. Sæt adressen på tegningen.", "Mål i meter. Koter i forhold til gulv i stuen.", "Skel afsættes af landinspektør, hvis der bygges tæt på."]) { by += fs * 1.0; R.push(`<text x="${bx}" y="${by}" font-size="${fs * 0.62}" fill="${har ? "#555" : "#b3261e"}">${esc(t)}</text>`); }
  }
  const x0 = minX - pad, y0 = Y(maxY) - pad - na * 2.6, w = (boks ? bx + bw + pad * 0.5 : maxX + pad) - x0, h = Math.max(Y(minY) + pad * 1.9, by + fs) - y0;
  return `<svg xmlns="http://www.w3.org/2000/svg" class="cad-sheet-svg" viewBox="${x0.toFixed(0)} ${y0.toFixed(0)} ${w.toFixed(0)} ${h.toFixed(0)}" font-family="Helvetica,Arial,sans-serif" role="img" aria-label="Situationsplan"><rect x="${x0.toFixed(0)}" y="${y0.toFixed(0)}" width="${w.toFixed(0)}" height="${h.toFixed(0)}" fill="#fff"/>${S.join("")}${R.join("")}</svg>`;
}
