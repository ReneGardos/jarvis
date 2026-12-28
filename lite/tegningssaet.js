// Tegningssæt: hele projektet på A3-ark i rigtig målestok med titelfelt, tegningsnumre og revisioner.
// Hvert ark er en SVG i mm (viewBox 0 0 420 297) og kommer fra den samme model – så plan, facader, snit, skemaer og 3D altid passer sammen.
import { dagslys, dagslysSVG, klimaSVG, solplan, solSVG } from "./analyse.js";
import { udeplan } from "./udeareal.js";
import { bounds, estimate, floorsOf, section, stacked, wallGeom } from "./cad.js";
import { buildSummary, detailSectionSVG } from "./cad-build.js";
import { detectRooms, facadeProSVG, outerBox, sheetSVG } from "./cad-plan.js";
import { openingSchedule } from "./cad-annot.js";
import { designOf, facadeOf, coverOf, FRAMES, GLASS } from "./design.js";
import { beregn, planBaerende } from "./ingenioer.js";
import { antalPlaner, levelName, levelView, planNavn } from "./levels.js";
import { erSkunk, loftRum } from "./loft.js";
import { bebygget, calcAll, foundation, FORBEHOLD, materials, rafters, truss } from "./konstruktion.js";
import { finishOf, GULVE, VAEGGE } from "./finishes.js";
import { oversigt, typeArk } from "./vaegtype-ret.js";
import { kloakPlanSVG, sewerProposal } from "./kloak.js";
import { situationsplanSVG } from "./situationsplan.js";
import { anbefalinger, elBelastning, elStykliste, kloakDetaljeDele, profilSVG, tavleSVG, vandTryk, ventetid, ventTryk, vvsStykliste } from "./inst-beregn.js";
import { elPlan, installSVG, ventPlan } from "./install.js";
import { instEtagen, vvsPlan, vvsSVG } from "./vvs.js";
import { vaelgSnit } from "./snitvalg.js";
import { facadeProjekt } from "./projekttegning.js";
import { arealer, hoejdeprofilSVG, hoejdeTjek, REGLER, rumTjek } from "./myndighed.js";
import { roofModels, roofReport, roofReportSVG } from "./roof3d.js";
import { northOf } from "./sun.js";
import { ark as instArk, rumAf, underlag } from "./inst-grund.js";
import { kantbaand, opskaering, pladeSVG, stykliste } from "./komponent-stykliste.js";
import { arbejdstegning } from "./komponent-tegning.js";
import { ansoegningsData, ansoegningsStatus, ansoegningsTjek, KAPITLER } from "./ansoegning.js";
import { koteTekst } from "./terraen.js";
import { iBrug, MAAL as TMAAL, tagdele, tagetage, tagetageSVG } from "./tagetage.js";

export const ARK = { w: 420, h: 297 }, RAMME = { x: 18, y: 8, w: 394, h: 281 }, FELT = 25;
const FLADE = { x: RAMME.x + 5, y: RAMME.y + 5, w: RAMME.w - 10, h: RAMME.h - FELT - 9 };
const SKALA = [5, 10, 20, 50, 100, 200, 500, 1000];
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const dk = (v, d = 1) => (v == null || !Number.isFinite(+v) ? "–" : (Math.round(v * 10 ** d) / 10 ** d).toLocaleString("da-DK"));
const T = (x, y, s, { size = 3, bold, anchor, fill = "#1b1d21" } = {}) => `<text x="${x}" y="${y}" font-size="${size}"${bold ? ' font-weight="700"' : ""}${anchor ? ` text-anchor="${anchor}"` : ""} fill="${fill}">${esc(s)}</text>`;
const L = (x1, y1, x2, y2, w = 0.25, c = "#1b1d21", dash) => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${c}" stroke-width="${w}"${dash ? ` stroke-dasharray="${dash}"` : ""}/>`;

/** Projektets oplysninger. Ligger på modellen, så de følger med, når projektet gemmes, kopieres eller eksporteres. */
export function projektOf(m) {
  const p = m?.projekt || {};
  return { nr: p.nr || "", navn: p.navn || "", bygherre: p.bygherre || "", adresse: p.adresse || m?.site?.adresse || "", beskrivelse: p.beskrivelse || "", tegner: p.tegner || "", fase: p.fase || "Skitseprojekt", revisioner: p.revisioner || [], eksport: p.eksport || [],
    matrikel: p.matrikel || "", konstruktionsklasse: p.konstruktionsklasse || "", brandklasse: p.brandklasse || "" };
}
export const setProjekt = (m, patch) => ({ ...m, projekt: { ...projektOf(m), ...patch } });
/** Ny revision: A, B, C … med dato og tekst. */
export function addRevision(m, tekst, date = new Date()) {
  const r = projektOf(m).revisioner, n = r.length, bog = n < 26 ? String.fromCharCode(65 + n) : `A${n - 25}`;
  return setProjekt(m, { revisioner: [...r, { rev: bog, dato: date.toISOString().slice(0, 10), tekst: String(tekst || "Ændringer").slice(0, 80) }] });
}
/** Notér en eksport i projektets historik (de seneste 40). */
export const logEksport = (m, fil, date = new Date()) => setProjekt(m, { eksport: [...projektOf(m).eksport, { t: date.toISOString(), fil, rev: projektOf(m).revisioner.at(-1)?.rev || "" }].slice(-40) });

// ---------------- Placering af tegninger på arket ----------------
const vb = (svg) => /viewBox="([^"]+)"/.exec(svg)[1].trim().split(/[\s,]+/).map(Number);
const inner = (svg) => svg.replace(/^[\s\S]*?<svg[^>]*>/, "").replace(/<\/svg>\s*$/, "");
/**
 * Læg tegninger (viewBox i mm i virkeligheden) på arket i den største målestok, hvor alt er plads.
 * Returnerer { svg, skala }. Er der ikke plads i 1:1000, fordeles der ikke – så skal arket deles.
 */
export function placer(views, { box = FLADE, skalaer = SKALA, gap = 6, tekst = 7 } = {}) {
  const V = views.map((v) => ({ ...v, b: vb(v.svg) }));
  for (const s of skalaer) {
    const rows = [[]]; let x = 0, ok = true;
    for (const v of V) { const w = v.b[2] / s; if (w > box.w) { ok = false; break; } if (x + w > box.w + 0.01) { rows.push([]); x = 0; } rows[rows.length - 1].push(v); x += w + gap; }
    if (!ok) continue;
    const hs = rows.map((r) => Math.max(...r.map((v) => v.b[3] / s)) + tekst), H = hs.reduce((a, h) => a + h, 0) + gap * (rows.length - 1); if (H > box.h) continue;
    let y = box.y + Math.max(0, (box.h - H) / 2), out = "";
    rows.forEach((r, i) => {
      const W = r.reduce((a, v) => a + v.b[2] / s, 0) + gap * (r.length - 1); let px = box.x + (box.w - W) / 2;
      for (const v of r) { const w = v.b[2] / s, h = v.b[3] / s; out += `<g transform="translate(${px.toFixed(3)} ${y.toFixed(3)}) scale(${1 / s}) translate(${-v.b[0]} ${-v.b[1]})">${inner(v.svg)}</g>`; if (v.titel) out += T((px + 1).toFixed(2), (y + h + 4).toFixed(2), `${v.titel} · 1:${s}`, { size: 3.2, bold: true }) + L(px + 1, y + h + 5.2, px + 1 + Math.min(w - 2, 60), y + h + 5.2, 0.35); px += w + gap; }
      y += hs[i] + gap;
    });
    return { svg: out, skala: s };
  }
  return null;
}

// ---------------- Titelfelt ----------------
/** Arkformater. Titelfeltet er altid lige stort og ligger nederst til højre. */
export const FORMAT = { A3: [420, 297], A2: [594, 420], A1: [841, 594] };
/** Tegnefladen på et format: { x, y, w, h } i mm. */
export const fladeAf = (f = "A3") => { const [w, h] = FORMAT[f]; return { x: RAMME.x + 5, y: RAMME.y + 5, w: w - 36, h: h - 16 - FELT - 9 }; };
function titelfelt(P, a, i, n, date) {
  if (a.format && a.format !== "A3") { const [w, h] = FORMAT[a.format]; return `<rect x="${RAMME.x}" y="${RAMME.y}" width="${w - 26}" height="${h - 16}" fill="none" stroke="#1b1d21" stroke-width="0.7"/>${L(RAMME.x, h - 8 - FELT, w - 8, h - 8 - FELT, 0.5)}<g transform="translate(${w - 420} ${h - 297})">${titelfelt(P, { ...a, format: "", fm: a.format }, i, n, date).replace(/<rect [^>]*height="281"[^>]*\/>/, "")}</g>`; }
  const y = RAMME.y + RAMME.h - FELT, x = RAMME.x, w = RAMME.w, rev = P.revisioner.at(-1), c = [0, 112, 200, 290, 330, 362], X = c.map((v) => x + v), lab = (cx, t) => T(cx + 2, y + 4, t, { size: 2, fill: "#667" });
  return `<rect x="${x}" y="${RAMME.y}" width="${w}" height="${RAMME.h}" fill="none" stroke="#1b1d21" stroke-width="0.5"/>${L(x, y, x + w, y, 0.5)}${X.slice(1).map((cx) => L(cx, y, cx, y + FELT, 0.25)).join("")}<rect x="${x}" y="${y}" width="1.6" height="${FELT}" fill="#D4AF37"/>
    ${T(x + 5, y + 4, "Projekt", { size: 2, fill: "#667" })}${T(x + 5, y + 9.5, kort(P.navn || P.adresse || "Unavngivet projekt", 48), { size: 4.2, bold: true })}${T(x + 5, y + 14.5, kort(P.navn ? P.adresse || "Adresse ikke angivet" : "", 60), { size: 2.8 })}${T(x + 5, y + 21.5, P.fase === "Myndighedsprojekt" ? "MYNDIGHEDSTEGNING – ikke til udførelse. Mål kontrolleres på stedet." : "FORELØBIG TEGNING – ikke til udførelse. Mål kontrolleres på stedet.", { size: 2.3, fill: "#a33" })}
    ${lab(X[1], "Bygherre")}${T(X[1] + 2, y + 9.5, kort(P.bygherre || "–", 34), { size: 3 })}${lab2(X[1], y, "Fase")}${T(X[1] + 2, y + 21.5, P.fase, { size: 3 })}
    ${lab(X[2], "Tegning")}${T(X[2] + 2, y + 9.5, kort(a.titel, 32), { size: 3.6, bold: true })}${lab2(X[2], y, "Sag nr.")}${T(X[2] + 2, y + 21.5, P.nr || "–", { size: 3 })}${T(X[3] - 2, y + 21.5, `Tegnet: ${P.tegner || "Jarvis"}`, { size: 2.4, anchor: "end", fill: "#667" })}
    ${lab(X[3], `Målestok (${a.fm || "A3"})`)}${T(X[3] + 2, y + 9.5, a.skala ? `1:${a.skala}` : "–", { size: 3.6, bold: true })}${lab2(X[3], y, "Dato")}${T(X[3] + 2, y + 21.5, date.toLocaleDateString("da-DK"), { size: 3 })}
    ${lab(X[4], "Rev.")}${T(X[4] + 2, y + 9.5, rev?.rev || "–", { size: 3.6, bold: true })}${lab2(X[4], y, "Rev. dato")}${T(X[4] + 2, y + 21.5, rev?.dato || "–", { size: 2.8 })}
    ${lab(X[5], "Tegning nr.")}${T(X[5] + 2, y + 10.5, a.nr, { size: 5.2, bold: true })}${lab2(X[5], y, "Ark")}${T(X[5] + 2, y + 21.5, `${i + 1} af ${n}`, { size: 3 })}`;
}
const ombryd = (t, n = 118) => { const ud = []; let l = ""; for (const o of String(t).split(" ")) { if ((l + " " + o).length > n) { ud.push(l); l = o; } else l = l ? l + " " + o : o; } if (l) ud.push(l); return ud; };
const lab2 = (cx, y, t) => T(cx + 2, y + 16.5, t, { size: 2, fill: "#667" });
const kort = (s, n) => (String(s).length > n ? String(s).slice(0, n - 1).trimEnd() + "…" : String(s));

// ---------------- Tabeller ----------------
/** Tabel i mm. cols: [{ t, w, r }]. Returnerer { svg, h }. */
function tabel(x, y, cols, rows, { titel = "", rk = 5.4, size = 2.7 } = {}) {
  const W = cols.reduce((a, c) => a + c.w, 0); let s = "", yy = y; if (titel) { s += T(x, yy + 3.6, titel, { size: 3.6, bold: true }); yy += 6; }
  const row = (cells, head, fill) => { let cx = x; if (fill) s += `<rect x="${x}" y="${yy}" width="${W}" height="${rk}" fill="${fill}"/>`; cells.forEach((c, i) => { const q = cols[i]; s += T(q.r ? cx + q.w - 1.5 : cx + 1.5, yy + rk * 0.68, kort(c ?? "–", Math.floor(q.w / (size * 0.47))), { size, bold: head, anchor: q.r ? "end" : undefined }); cx += q.w; }); s += L(x, yy + rk, x + W, yy + rk, head ? 0.35 : 0.12, head ? "#1b1d21" : "#9aa"); yy += rk; };
  row(cols.map((c) => c.t), true, "#eceff2"); for (const r of rows) row(r.c || r, !!r.bold); return { svg: s, h: yy - y, w: W };
}

// ---------------- Nye tegninger: fundament, spær, opbygninger ----------------
const SV = (x0, y0, x1, y1, body) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${x0} ${y0} ${x1 - x0} ${y1 - y0}" font-family="Helvetica,Arial,sans-serif">${body}</svg>`;
const bar = (a, b, t) => { const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, ux = (b[0] - a[0]) / l, uy = (b[1] - a[1]) / l, h = t / 2; return [[a[0] - ux * h - uy * h, a[1] - uy * h + ux * h], [b[0] + ux * h - uy * h, b[1] + uy * h + ux * h], [b[0] + ux * h + uy * h, b[1] + uy * h - ux * h], [a[0] - ux * h + uy * h, a[1] - uy * h - ux * h]]; };
const poly = (P, at) => `<polygon points="${P.map((p) => `${p[0].toFixed(0)},${(-p[1]).toFixed(0)}`).join(" ")}" ${at}/>`;
function maal(a, b, off, txt, fs) {   // mållinje mellem to punkter i planen, forskudt off på tværs
  const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = -(b[1] - a[1]) / l, ny = (b[0] - a[0]) / l, A = [a[0] + nx * off, a[1] + ny * off], B = [b[0] + nx * off, b[1] + ny * off], v = Math.abs(a[0] - b[0]) < 1, mx = (A[0] + B[0]) / 2, my = -(A[1] + B[1]) / 2, k = fs * 0.35;
  const ln = (p, q, w) => `<line x1="${p[0].toFixed(0)}" y1="${(-p[1]).toFixed(0)}" x2="${q[0].toFixed(0)}" y2="${(-q[1]).toFixed(0)}" stroke="#333" stroke-width="${w}"/>`;
  return ln(A, B, 12) + [A, B].map((p) => ln([p[0] - k, p[1] - k], [p[0] + k, p[1] + k], 20)).join("") + (v ? `<text x="${mx - fs * 0.35}" y="${my}" font-size="${fs}" text-anchor="middle" fill="#222" transform="rotate(-90 ${mx - fs * 0.35} ${my})">${txt}</text>` : `<text x="${mx}" y="${my - fs * 0.35}" font-size="${fs}" text-anchor="middle" fill="#222">${txt}</text>`);
}
/** Fundamentsplan: stribefundamenter, sokkel, bredder og koter. */
export function foundationSVG(m) {
  const F = foundation(m), b = outerBox(m), fs = 250, F0 = F[0]; let s = "";
  for (const f of F) s += poly(bar([f.x1, f.y1], [f.x2, f.y2], f.bredde), `fill="#e4e4e0" stroke="#444" stroke-width="18" stroke-dasharray="150 80"`);
  for (const f of F) s += poly(bar([f.x1, f.y1], [f.x2, f.y2], f.sokkel), `fill="#bdbdb8" stroke="none"`);
  for (const f of F) { const g = wallGeom(f), h = f.sokkel / 2; for (const q of [1, -1]) s += `<line x1="${(f.x1 + g.nx * h * q - g.ux * h * 0).toFixed(0)}" y1="${(-(f.y1 + g.ny * h * q)).toFixed(0)}" x2="${(f.x2 + g.nx * h * q).toFixed(0)}" y2="${(-(f.y2 + g.ny * h * q)).toFixed(0)}" stroke="#1b1d21" stroke-width="16"/>`; }
  for (const r of detectRooms(m, 100).slice(0, 14)) if (r.area > 4) s += `<text x="${r.lx.toFixed(0)}" y="${(-r.ly).toFixed(0)}" font-size="${fs * 0.72}" text-anchor="middle" fill="#8a8f96">${esc(r.name)}</text>`;
  s += maal([b.minX, b.maxY], [b.maxX, b.maxY], 1100, Math.round(b.w), fs) + maal([b.minX, b.minY], [b.minX, b.maxY], 1100, Math.round(b.d), fs);
  // Gennemføringer til afløb: udsparinger, der skal med i støbningen
  const gf = m.site?.kloak?.gennem || []; gf.forEach((q, i) => (s += `<rect x="${q.x - 170}" y="${-q.y - 170}" width="340" height="340" fill="#fff" stroke="#8a5a2b" stroke-width="30" transform="rotate(45 ${q.x} ${-q.y})"/><text x="${q.x + 330}" y="${-q.y + 80}" font-size="${fs * 0.8}" fill="#5b3a1a" font-weight="700">G${i + 1}</text>`));
  const n = [`Stribefundament ${F0.bredde} × ${F0.top - F0.bund} mm, beton`, `Sokkel ${F0.sokkel} mm letklinkerblokke`, ...(Math.max(...F.map((f) => f.bund)) - Math.min(...F.map((f) => f.bund)) > 5 ? [`Underkant fundament kote ${dk(Math.max(...F.map((f) => f.bund)) / 1000, 2)} til ${dk(Math.min(...F.map((f) => f.bund)) / 1000, 2)} m (gulv = 0,00)`, "Grunden falder: fundamentet føres trinvist ned, mindst 0,9 m under terræn"] : [`Underkant fundament kote ${dk(F0.bund / 1000, 2)} m (gulv = 0,00)`]), "Bærende indervægge: fundament vurderes af ingeniør", ...gf.map((q, i) => `G${i + 1}: gennemføring Ø110 til afløb (${q.rum}), bundkote ${dk(q.bk, 2)} – føringsrør støbes i`)];
  n.forEach((t, i) => (s += `<text x="${b.minX}" y="${-b.minY + 1000 + i * fs * 1.5}" font-size="${fs}" fill="#222">${esc(t)}</text>`));
  return SV(b.minX - 1900, -b.maxY - 1900, b.maxX + 900, -b.minY + 1000 + n.length * fs * 1.5, s);
}
/** Spærplan: spær, rygning, udhæng og længder. */
export function rafterSVG(m) {
  const R = rafters(m); if (!R) return null; const o = R.dele.reduce((q, d) => ({ x0: Math.min(q.x0, d.omrids.x0), x1: Math.max(q.x1, d.omrids.x1), y0: Math.min(q.y0, d.omrids.y0), y1: Math.max(q.y1, d.omrids.y1) }), { x0: 1e9, x1: -1e9, y0: 1e9, y1: -1e9 }), fs = 250; let s = "";
  const TR = roofModels(m).map((x) => { try { return roofReport(x); } catch { return null; } }).filter(Boolean), flader = TR.flatMap((q) => q.flader), kant = TR.flatMap((q) => q.linjer);   // tagets egne flader: også dér, hvor en fløj støder til
  if (flader.length) s += flader.map((f) => `<polygon points="${f.pts.map((p) => `${p[0].toFixed(0)},${(-p[1]).toFixed(0)}`).join(" ")}" fill="#faf7f0" stroke="none"/>`).join("");
  for (const d of R.dele) { const q = d.omrids; if (!flader.length) s += `<rect x="${q.x0}" y="${-q.y1}" width="${q.x1 - q.x0}" height="${q.y1 - q.y0}" fill="#faf7f0" stroke="#1b1d21" stroke-width="24"/>`; for (const [a, b] of d.linjer) s += `<line x1="${a[0].toFixed(0)}" y1="${(-a[1]).toFixed(0)}" x2="${b[0].toFixed(0)}" y2="${(-b[1]).toFixed(0)}" stroke="#a8783a" stroke-width="45"/>`; for (const [a, b] of d.rygge) s += `<line x1="${a[0].toFixed(0)}" y1="${(-a[1]).toFixed(0)}" x2="${b[0].toFixed(0)}" y2="${(-b[1]).toFixed(0)}" stroke="#b3261e" stroke-width="60"/>`; }
  for (const l of kant) if (l.type !== "ridge") s += `<line x1="${l.a[0].toFixed(0)}" y1="${(-l.a[1]).toFixed(0)}" x2="${l.b[0].toFixed(0)}" y2="${(-l.b[1]).toFixed(0)}" stroke="${l.type === "valley" ? "#1d6fd6" : l.type === "hip" ? "#b3261e" : "#1b1d21"}" stroke-width="${l.type === "valley" || l.type === "hip" ? 50 : 26}"${l.type === "valley" ? ' stroke-dasharray="180 100"' : ""}/>`;
  for (const w of m.walls || []) if (w.type !== "int") s += `<line x1="${w.x1}" y1="${-w.y1}" x2="${w.x2}" y2="${-w.y2}" stroke="#445" stroke-width="16" stroke-dasharray="180 90"/>`;
  for (const d of R.dele) { const q = d.omrids, cx = (q.x0 + q.x1) / 2, cy = (q.y0 + q.y1) / 2, y = d.akse === "x" ? cy + (q.y1 - q.y0) / 4 : cy, x = d.akse === "x" ? cx : cx + (q.x1 - q.x0) / 4, t = `${d.fag} fag c/c ${d.cc} · ${d.haeldning}°`; s += `<rect x="${(x - t.length * fs * 0.27).toFixed(0)}" y="${(-y - fs * 0.95).toFixed(0)}" width="${(t.length * fs * 0.54).toFixed(0)}" height="${fs * 1.35}" fill="#fff" stroke="#a8783a" stroke-width="8"/><text x="${x.toFixed(0)}" y="${(-y).toFixed(0)}" font-size="${fs}" text-anchor="middle" fill="#222">${esc(t)}</text>`; }
  s += maal([o.x0, o.y1], [o.x1, o.y1], 700, Math.round(o.x1 - o.x0), fs) + maal([o.x0, o.y0], [o.x0, o.y1], 700, Math.round(o.y1 - o.y0), fs);
  [`Spær ${R.dim.join(" × ")} mm efter valgt opbygning – dimensioneres af leverandør eller ingeniør`, `Udhæng ${R.udhaeng} mm · rygning vist rødt · murens midterlinje stiplet${kant.some((l) => l.type === "valley") ? " · skotrende blå: skifterspær tilpasses på stedet eller leveres efter spærfabrikkens tegning" : ""}`].forEach((t, i) => (s += `<text x="${o.x0}" y="${-o.y0 + 700 + i * fs * 1.5}" font-size="${fs}" fill="#222">${esc(t)}</text>`));
  return SV(o.x0 - 1500, -o.y1 - 1500, o.x1 + 500, -o.y0 + 700 + 2 * fs * 1.5, s);
}
/** Gitterspær med knudepunkter og stanglængder. */
export function trussSVG(m) {
  const R = rafters(m), d = R?.dele[0], t = truss(d, { udhaeng: R?.udhaeng }); if (!t) return null; const N = t.knuder, fs = 170; let s = "";
  for (const q of t.staenger) { const a = N[q.a], b = N[q.b], mx = (a[0] + b[0]) / 2, my = -(a[1] + b[1]) / 2, ang = (Math.atan2(-(b[1] - a[1]), b[0] - a[0]) * 180) / Math.PI, r = ang > 90 ? ang - 180 : ang < -90 ? ang + 180 : ang; s += `<line x1="${a[0]}" y1="${-a[1]}" x2="${b[0]}" y2="${-b[1]}" stroke="#a8783a" stroke-width="${/hoved|fod/.test(q.navn) ? 120 : 80}"/><text x="${mx}" y="${my - 110}" font-size="${fs}" text-anchor="middle" fill="#222" transform="rotate(${r.toFixed(1)} ${mx} ${my})">${q.L}</text>`; }
  s += maal([N.A[0], 0], [N.B[0], 0], -650, `Spænd ${d.spaend}`, fs) + `<text x="0" y="${-t.hoejde - 260}" font-size="${fs}" text-anchor="middle" fill="#222">Højde ${t.hoejde} · ${d.haeldning}°</text>`;
  return SV(N.U1[0] - 500, -t.hoejde - 700, N.U2[0] + 500, 950, s);
}
const FARVE = { masonry: "#d9a78f", insulation: "#f5e9a8", concrete: "#cfcfcb", wood: "#e2c08c", clad: "#c9a26a", board: "#eef0f2", tile: "#8d8f93", air: "#ffffff", membrane: "#2563eb" };
/** Opbygning i 1:10: lagene i rigtig tykkelse med navn, mål og U-værdi. Væg skæres vandret, tag og gulv lodret. */
export function opbygningSVG(part) {
  const lod = part.part === "roof" || part.part === "floor", LEN = 700, fs = 32, lag = part.layers; let pos = 0, s = "", id = "o" + part.part;
  s += `<defs><pattern id="${id}" width="70" height="70" patternUnits="userSpaceOnUse"><path d="M0 0L35 70L70 0" fill="none" stroke="#9a8a2a" stroke-width="4"/></pattern></defs>`;
  const tot = lag.reduce((a, l) => a + Math.max(l.d, 3), 0), rows = lag.length, H = lod ? Math.max(tot, rows * 52) : Math.max(LEN, rows * 52), off = lod ? (H - tot) / 2 : 0;
  lag.forEach((l, i) => {
    const d = Math.max(l.d, 3), x = lod ? 0 : pos, y = lod ? off + pos : (H - LEN) / 2, w = lod ? LEN : d, h = lod ? d : LEN, c = lod ? [LEN, y + d / 2] : [pos + d / 2, y + (LEN * (i + 0.5)) / rows], ty = (H * (i + 0.5)) / rows, tx = (lod ? LEN : tot) + 190;
    s += `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${FARVE[l.kind] || "#eee"}" stroke="#1b1d21" stroke-width="3"/>`; if (l.kind === "insulation") s += `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="url(#${id})"/>`;
    s += `<circle cx="${c[0]}" cy="${c[1]}" r="6" fill="#111"/><polyline points="${c[0]},${c[1]} ${tx - 60},${ty} ${tx - 12},${ty}" fill="none" stroke="#555" stroke-width="2.5"/><text x="${tx}" y="${ty + fs * 0.35}" font-size="${fs}" fill="#1b1d21">${esc(`${dk(l.d, 1)} mm · ${l.navn}`)}</text>`; pos += d;
  });
  s += `<text x="0" y="-48" font-size="${fs * 1.15}" font-weight="700" fill="#1b1d21">${esc(part.titel)}</text><text x="0" y="${H + 58}" font-size="${fs}" fill="#1b1d21">${esc(`I alt ${dk(part.tykkelse)} mm · U = ${dk(part.U, 2)} W/m²K${part.krav ? ` (mindstekrav ${dk(part.krav, 2)})` : ""}`)}</text>`;
  return SV(-20, -100, 1750, H + 90, s);
}

const cuts = vaelgSnit;
/** Rummenes navne, hvor snittet går igennem dem: [{ u, z, navn }]. */
export function snitRum(m, q) {
  const sek = section(stacked(m), q.axis, q.frac), hus = m.annex ? section(stacked({ ...m, annex: undefined, walls: m.walls.filter((w) => w.phase !== "ny") }), q.axis, 0.5) : sek /* med tilbygning måles snittet fra husets egen væg */, fh = m.wallHeight || 2600, ud = []; for (let k = 0; k < floorsOf(m); k++) for (const r of rumAf(k ? levelView(m, k) : m)) for (const B of (r.dele || [r.bbox]).slice(0, 3)) { const [a0, a1, b0, b1] = sek.axis === "x" ? [B.x0, B.x1, B.y0, B.y1] : [B.y0, B.y1, B.x0, B.x1]; if (sek.pos <= a0 || sek.pos >= a1) continue; const navn = r.name || ""; if (b1 - b0 < 500 + navn.length * 85) continue; ud.push({ u: (b0 + b1) / 2 - hus.h0, z: k * (fh + 300) + fh * 0.68, navn }); break; }
  if (m.levels?.tag?.walls?.length && antalPlaner(m) > floorsOf(m)) for (const r of rumAf(levelView(m, floorsOf(m)))) { const B = r.bbox, [a0, a1, b0, b1] = sek.axis === "x" ? [B.x0, B.x1, B.y0, B.y1] : [B.y0, B.y1, B.x0, B.x1], navn = r.name || ""; if (sek.pos <= a0 || sek.pos >= a1 || b1 - b0 < 500 + navn.length * 85) continue; ud.push({ u: (b0 + b1) / 2 - hus.h0, z: floorsOf(m) * (fh + 300) + 700, navn }); }
  return ud;
}
/** Snittet til arket i den største målestok, der kan være på A3. */
function snitArket(m, q, titel) { for (const mst of [50, 100, 200]) { const p = placer([{ svg: detailSectionSVG(m, { title: titel, axis: q.axis, frac: q.frac, mst, ark: true, rum: snitRum(m, q) }), titel }], { skalaer: [mst] }); if (p) return p; } return null; }
const billede = (navn, x, y, w, h, t) => `<image data-img="${navn}" x="${x}" y="${y}" width="${w}" height="${h}"/>${t ? T(x + 2, y + h + 4, t, { size: 3.2, bold: true }) : ""}`;

/** Læg ramme og titelfelt om færdige arktegninger: [{ nr, titel, skala, body }] → ark til skærm og PDF. */
export function arkSaet(m, A, date = new Date()) { const P = projektOf(m); return A.map((a, i) => ({ nr: a.nr, titel: a.titel, skala: a.skala, w: (FORMAT[a.format] || FORMAT.A3)[0], h: (FORMAT[a.format] || FORMAT.A3)[1], format: a.format || "A3", title: `${a.nr} ${a.titel}`, svg: `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${(FORMAT[a.format] || FORMAT.A3)[0]}mm" height="${(FORMAT[a.format] || FORMAT.A3)[1]}mm" viewBox="0 0 ${(FORMAT[a.format] || FORMAT.A3).join(" ")}" font-family="Helvetica,Arial,sans-serif" role="img" aria-label="${esc(a.nr)} ${esc(a.titel)}"><rect width="${(FORMAT[a.format] || FORMAT.A3)[0]}" height="${(FORMAT[a.format] || FORMAT.A3)[1]}" fill="#fff"/>${a.body}${titelfelt(P, a, i, A.length, date)}</svg>` })); }
/**
 * Alle ark. foto: [{ navn, titel }] er billeder fra 3D-visningen, som sendes med i images.
 * Returnerer { ark: [{ nr, titel, skala, svg, w, h }], mangler: [tekst] }. "iso", "eks", "iso2" er tegnet af render-soft.js.
 */
/** Oplysningsarket til byggeansøgningen: ejendom, arealer og byggeret, bygningen, teknisk erklæring og tjekliste. */
function ansoegningsArk(m) {
  const D = ansoegningsData(m), tj = ansoegningsTjek(m, D), st = ansoegningsStatus(tj), F = FLADE, IK = { ok: "OK", bad: "RET", warn: "MANGLER", info: "TJEK SELV" }, ja = (b) => (b ? "OK" : "RET");
  const t1 = tabel(F.x, F.y + 2, [{ t: "Ejendom og projekt", w: 46 }, { t: "", w: 118 }], [["Adresse", D.adresse || "–"], ["Matrikel", D.matrikel || "–"], ["Ejer/bygherre", D.bygherre || "–"], ["Arbejdet", D.arbejde], ["Benyttelse", D.anvendelse], ["Beskrivelse", D.beskrivelse || "–"], ["Konstruktionsklasse", D.klasse.konstruktion || "oplyses af ansøger"], ["Brandklasse", D.klasse.brand || "oplyses af ansøger"]], { titel: "Oplysninger til byggeansøgning" });
  const t2 = tabel(F.x, F.y + t1.h + 12, [{ t: "Arealer og byggeret", w: 62 }, { t: "Projektet", w: 40, r: 1 }, { t: "Grænse", w: 40, r: 1 }, { t: "", w: 22, r: 1 }], [
    ["Grundareal", D.grund ? `${dk(D.grund, 0)} m²` : "ikke hentet", "", ""], ["Bebygget areal, hus", `${dk(D.hus)} m²`, "", ""], ["Garage, carport, udhuse", `${dk(D.udhuse)} m²`, "50 m² regnes ikke med", ""], ["Etageareal, der regnes med", `${dk(D.medregnet)} m²`, "", ""],
    ["Bebyggelsesprocent", D.pct != null ? `${dk(D.pct)} %` : "–", `${D.maksPct} %`, D.pct != null ? ja(D.pctOk) : "–"], ["Etager", String(D.etager), `højst ${D.graense.etager}`, ja(D.etager <= D.graense.etager)], ["Højde over terræn", D.hoejde != null ? `${dk(D.hoejde, 2)} m` : "–", `højst ${dk(D.graense.hoejde)} m`, D.hoejde != null ? ja(D.hoejdeOk) : "–"],
    ["Mindste afstand til skel", D.skel != null ? `${dk(D.skel, 2)} m` : "–", `mindst ${dk(D.graense.skel)} m`, D.skel != null ? ja(D.skelOk) : "–"], ...(D.graense.byggelinje ? [["Afstand til vejskel", D.vejskel != null ? `${dk(D.vejskel, 2)} m` : "–", `byggelinje ${dk(D.graense.byggelinje)} m`, D.vejskel != null ? ja(D.linjeOk) : "–"]] : []), ["Skråt højdegrænseplan", D.margin != null ? `${dk(Math.abs(D.margin), 2)} m ${D.margin >= 0 ? "fri" : "over"}` : "–", "1,4 × afst. til nabo/sti", D.margin != null ? ja(D.margin >= 0) : "–"], ["Ydermål", `${dk(D.laengde, 2)} × ${dk(D.bredde, 2)} m`, "", ""]], { titel: D.graense.egne.length ? `Byggeret (BR18 kapitel 8 og ${D.graense.navn.slice(0, 40)})` : "Byggeret (BR18 kapitel 8, når lokalplanen ikke siger andet)" });
  const x2 = F.x + 176, t3 = tabel(x2, F.y + 2, [{ t: "", w: 26 }, { t: "Punkt", w: 52 }, { t: "Status", w: 130 }], tj.map((t) => [IK[t.level], t.title, t.text.split(/(?<=[.!?]) /).reduce((a, x) => (a && (a + " " + x).length > 112 ? a : a ? a + " " + x : x), "")]), { titel: `Tjekliste – ${st.tekst.toLowerCase()}`, rk: 5.0, size: 2.35 });
  const t4 = tabel(x2, F.y + t3.h + 12, [{ t: "Kap.", w: 14 }, { t: "Teknisk erklæring: kapitler i BR18, som et enfamiliehus normalt er omfattet af", w: 194 }], KAPITLER.map(([k, n]) => [k, n]), { titel: "Teknisk erklæring (krydses af i Byg og Miljø)", rk: 4.4, size: 2.4 });
  return t1.svg + t2.svg + t3.svg + t4.svg + T(F.x, F.y + F.h - 3, "Tallene er regnet ud fra tegningen og er vejledende. Kommunen afgør sagen. Lokalplan og servitutter kan stille andre krav.", { size: 2.6, fill: "#a33" });
}

/** Tagrapporter for hus og tilbygning lagt sammen til én tagplan. */
function samlTag(R) { const kanter = {}; for (const q of R) for (const [k, v] of Object.entries(q.kanter)) { const e = (kanter[k] ||= { navn: v.navn, m: 0, antal: 0 }); e.m = Math.round((e.m + v.m) * 10) / 10; e.antal += v.antal; } let nr = 0; return { ...R[0], areal: Math.round(R.reduce((a, q) => a + q.areal, 0) * 10) / 10, flader: R.flatMap((q) => q.flader).map((f) => ({ ...f, nr: ++nr })), linjer: R.flatMap((q) => q.linjer), kanter }; }
/** Tagplanen – hus og tilbygning sammen. */
export function tagplan(m) { const R = roofModels(m).map((x) => roofReport(x, { north: northOf(m) })).filter(Boolean); return R.length ? roofReportSVG(R.length > 1 ? samlTag(R) : R[0], { title: "Tagplan" }) : null; }
/** A-02: silhuet mod skel og højdegrænse i to retninger, arealer før og efter, og regnestykket for bebyggelsesprocenten. */
function byggeretArk(m) {
  const D = ansoegningsData(m), AR = arealer(m), H = hoejdeTjek(m), F = FLADE, bw = 146, V = [["south", "Set fra syd"], ["east", "Set fra øst"]]; let p = null; for (const mst of [100, 200, 500]) { p = placer(V.map(([x, t]) => ({ svg: hoejdeprofilSVG(m, x, { mst, titel: t }), titel: t })), { box: { x: F.x, y: F.y, w: F.w - bw - 6, h: F.h }, skalaer: [mst] }); if (p) break; } if (!p) return null;
  const x = F.x + F.w - bw, q = (v) => (v == null ? "–" : `${dk(v)} m²`), m2 = (v) => `${dk(v / 1000, 2)} m`, bl = AR.foer > 0 && AR.nyt > 0;
  const t1 = tabel(x, F.y + 2, bl ? [{ t: "Etageareal, brutto", w: 50 }, { t: "Før", w: 32, r: 1 }, { t: "Nyt", w: 32, r: 1 }, { t: "Efter", w: 32, r: 1 }] : [{ t: "Etageareal, brutto", w: 82 }, { t: "Areal", w: 64, r: 1 }], [...AR.raekker.map((z) => (bl ? [z.navn, q(z.foer), q(z.nyt), q(z.efter)] : [z.navn, q(z.efter)])), { bold: true, c: bl ? ["Bolig i alt", q(AR.foer), q(AR.nyt), q(AR.efter)] : ["Bolig i alt", q(AR.efter)] }, bl ? ["Garage, carport, udhuse", "", "", q(AR.udhuse)] : ["Garage, carport, udhuse", q(AR.udhuse)]], { titel: "Arealer" });
  const t2 = tabel(x, F.y + t1.h + 12, [{ t: "Bebyggelsesprocent", w: 96 }, { t: "", w: 50, r: 1 }], [["Etageareal, bolig", q(AR.efter)], ["+ garage, carport og udhuse over 50 m²", q(Math.max(0, AR.udhuse - 50))], ["= regnes med", q(D.medregnet)], ["Grundens areal", D.grund ? q(D.grund) : "ikke hentet"], { bold: true, c: [`Procent (højst ${D.maksPct} %)`, D.pct != null ? `${dk(D.pct)} %` : "–"] }], { titel: "Regnestykket" });
  const t3 = tabel(x, F.y + t1.h + t2.h + 22, [{ t: "Over terræn", w: 96 }, { t: "", w: 50, r: 1 }], [["Facadehøjde", m2(H.facade)], [`Totalhøjde (højst ${dk(D.graense.hoejde)} m)`, m2(H.maks)], ...(H.punkt ? [["Punkt tættest på det skrå plan: højde", m2(H.punkt.h)], ["Dets afstand til naboskel eller sti", m2(H.punkt.d)], ["Tilladt der: 1,4 × afstanden", m2(H.punkt.graense)], { bold: true, c: [H.margin >= 0 ? "Fri til grænsen" : "OVER GRÆNSEN MED", m2(Math.abs(H.margin))] }] : [["Skråt højdegrænseplan", "skel er ikke hentet"]])], { titel: "Højder" });
  const n = [H.terraen.maalt ? `Højder er målt lodret fra terrænet, som ligger mellem ${koteTekst(m, H.terraen.min)} og ${koteTekst(m, H.terraen.maks)} ved husets hjørner${Number.isFinite(m.site?.gulvkote) ? " (DVR90)" : " i forhold til gulvet"}. Mellem hjørnerne er terrænet regnet med jævnt fald. Kommunen kan fastsætte et niveauplan (BR18 § 456).` : "Højder er målt fra terræn ved huset (0,15 m under gulv). Er grunden skrå, skrives terrænets koter ind i fanen Byggeansøgning.", "Afstande på profilerne er vandrette i facadens retning. Kontrollen til højre bruger den korteste afstand til skel for hvert punkt på taget, også udhænget.", "Det skrå højdegrænseplan gælder mod nabo og sti, ikke mod vej (BR18 § 177). Mindste afstand til alle skel er 2,5 m. Lokalplan og servitutter går forud."].flatMap((t) => ombryd(t, 84));
  return { skala: p.skala, body: p.svg + t1.svg + t2.svg + t3.svg + n.map((t, i) => T(x, F.y + t1.h + t2.h + t3.h + 31 + i * 4.2, t, { size: 2.5, fill: "#444" })).join("") };
}
/** A-18: tagetagen med det areal, der regnes med, og hvor der kan stås op. */
function tagetageArk(m) {
  const TE = tagetage(m); if (!TE) return null; const RL = m.levels?.tag?.walls?.length ? loftRum(m) : [], F = FLADE, bw = 128, p = placer([{ svg: RL.length ? sheetSVG(levelView(m, floorsOf(m)), { sections: cuts(m), ark: true, mst: 100 }) : tagetageSVG(m, TE), titel: "Tagetage" }], { box: { x: F.x, y: F.y, w: F.w - bw - 6, h: F.h }, skalaer: [50, 100, 200] }); if (!p) return null; const x = F.x + F.w - bw, m2 = (v) => `${dk(v)} m²`;
  const t = tabel(x, F.y + 2, [{ t: "Tagetage", w: 86 }, { t: "", w: 42, r: 1 }], [["Gulvets kote over gulv i stuen", `${dk(TE.gulv / 1000, 2)} m`], ["Areal, der regnes med (1,5 m-planet)", m2(TE.areal)], ["Gulv med mindst 2,3 m under skråvæggen", m2(TE.staa)], ["Største højde indvendigt", `${dk(TE.top / 1000, 2)} m`], ["Brug", TE.brug === "findes" ? "Eksisterende" : "Indrettes nu"]], { titel: "Arealer og højder" });
  const t9 = RL.length ? tabel(x, F.y + t.h + 12, [{ t: "Rum", w: 58 }, { t: "Gulv m²", w: 34, r: 1 }, { t: "Heraf 2,3 m", w: 36, r: 1 }], RL.map((r) => [r.navn, dk(r.areal), dk(r.staa)]), { titel: "Rum i tagetagen" }) : null; if (t9) t.h += t9.h + 12;
  const leg = RL.length ? [["#1f5fa8", "1,5 m til tagets yderside: arealet indenfor regnes med"], ["#1a7f37", "2,3 m under skråvæggen"]].map(([c, q], i) => `<line x1="${x}" y1="${F.y + t.h + 10 + i * 6}" x2="${x + 7}" y2="${F.y + t.h + 10 + i * 6}" stroke="${c}" stroke-width="0.4" stroke-dasharray="1.6 0.8"/>` + T(x + 10, F.y + t.h + 11 + i * 6, q, { size: 2.7 })).join("") : [["#dcebf7", "Regnes med: mindst 1,5 m fra gulv til tagets yderside"], ["#a9d3b4", "Heraf mindst 2,3 m under skråvæggen"], ["#fff", "Under 1,5 m: regnes ikke med"]].map(([c, q], i) => `<rect x="${x}" y="${F.y + t.h + 8 + i * 6}" width="7" height="4" fill="${c}" stroke="#555" stroke-width="0.25"/>` + T(x + 10, F.y + t.h + 11.3 + i * 6, q, { size: 2.7 })).join("");
  const n = ["Arealet er målt efter BR18 § 455: et vandret plan 1,5 m over færdigt gulv, afgrænset af tagbeklædningens udvendige side.", `Hvert opholdsrum skal have mindst ${dk(TMAAL.staaAreal)} m² gulv med 2,3 m fri højde og en redningsåbning. ${RL.length ? "Skunkvægge står, hvor der er 1,0 m under skråvæggen." : "Rum, trappe og vinduer er ikke tegnet her."}`, "Indvendig højde er regnet med tagets tykkelse fra Design. Kviste, der er tegnet, er regnet med."].flatMap((q) => ombryd(q, 76));
  return { skala: p.skala, body: p.svg + t.svg + (t9?.svg || "") + leg + n.map((q, i) => T(x, F.y + t.h + 32 + i * 4.2, q, { size: 2.5, fill: "#444" })).join("") };
}
/** A-5x: planen med redningsåbninger, udgange og røgalarmer, og et skema med dagslys for hvert rum. */
function rumArk(m, k) {
  const R = rumTjek(m, k), F = FLADE, fs = 250, bw = 150, el = (() => { try { return elPlan(R.model); } catch { return null; } })(), G = "#1a7f37"; let s = underlag(R.model, { fs });
  const symR = `<circle r="260" fill="${G}"/><text y="110" font-size="330" font-weight="700" text-anchor="middle" fill="#fff">R</text>`, symU = `<rect x="-330" y="-230" width="660" height="460" rx="60" fill="${G}"/><path d="M-190 0H150M20 -130L160 0L20 130" fill="none" stroke="#fff" stroke-width="60"/>`, symA = `<circle r="190" fill="#fff" stroke="#c0392b" stroke-width="36"/><text y="70" font-size="200" font-weight="700" text-anchor="middle" fill="#c0392b">RA</text>`;
  for (const a of R.aabninger) { if (a.dor) { if (a.fri >= 600) s += `<g transform="translate(${(a.x + a.nx * 750).toFixed(0)} ${(-(a.y + a.ny * 750)).toFixed(0)})">${symU.replace("<path", `<path transform="rotate(${((-Math.atan2(a.ny, a.nx) * 180) / Math.PI).toFixed(0)})"`)}</g>`; } else if (a.red) s += `<g transform="translate(${(a.x + a.nx * 620).toFixed(0)} ${(-(a.y + a.ny * 620)).toFixed(0)})">${symR}</g>`; }
  for (const q of (el?.punkter || []).filter((z) => z.t === "roeg" || z.type === "roeg")) s += `<g transform="translate(${q.x} ${-q.y})">${symA}</g>`;
  const ob = outerBox(R.model), svg = instArk(R.model, s, { titel: "", fs, ekstra: [[ob.minX - 700, ob.minY - 700], [ob.maxX + 700, ob.maxY + 700]] });
  const p = placer([{ svg, titel: "Redning og adgang" }], { box: { x: F.x, y: F.y, w: F.w - bw - 6, h: F.h }, skalaer: [50, 100, 200] }); if (!p) return null; const x = F.x + F.w - bw, ja = (r) => (r.redning ? (r.udgang ? "Dør" : "Vindue") : r.aabent ? `Åben mod ${r.aabent}` : "MANGLER");
  const t = tabel(x, F.y + 2, [{ t: "Rum", w: 38 }, { t: "Areal m²", w: 20, r: 1 }, { t: "Glas m²", w: 20, r: 1 }, { t: "Glas/gulv", w: 22, r: 1 }, { t: "Redning", w: 50 }], R.rum.filter((r) => !erSkunk(r.navn)).slice(0, 26).map((r) => [r.navn, dk(r.areal), dk(r.glas, 2), r.ophold ? `${dk(r.pct)} %` : "–", r.ophold ? ja(r) : "–"]), { titel: "Dagslys og redningsåbninger" });
  const D = R.aabninger.filter((a) => a.dor), bred = D.some((a) => a.fri >= REGLER.doer), leg = [[symR, 0.0085, "Redningsåbning"], [symU, 0.0075, "Udgang til det fri"], [symA, 0.0105, "Røgalarm, 230 V med batteri"]].map(([g, f, q], i) => `<g transform="translate(${x + 4 + i * 48} ${F.y + t.h + 9}) scale(${f})">${g}</g>` + T(x + 9 + i * 48, F.y + t.h + 10, q, { size: 2.7 })).join(""), n = ["Redningsåbning: fri bredde mindst 0,5 m, fri højde mindst 0,6 m, tilsammen mindst 1,5 m, og underkant højst 1,2 m over gulv. Rammens fri mål er et skøn, som producenten skal bekræfte.", "Dagslys: glasareal på mindst 10 % af gulvet i opholdsrum. Skygger, dybe rum og mørkt glas kræver mere.", ...(k ? [] : [`Adgang: ${bred ? "en yderdør har mindst 0,77 m fri bredde" : "INGEN yderdør har 0,77 m fri bredde"}. Ved nybyggeri skal der være niveaufri adgang; terrænet hæves ved døren eller føres op ad en rampe.`]), "Brandklasse og brandforhold skal bekræftes af ansøger eller rådgiver. Ydervægge nærmere skel end 2,5 m kræver særlig brandsikring."].flatMap((q) => ombryd(q, 88));
  return { skala: p.skala, body: p.svg + t.svg + leg + n.map((q, i) => T(x, F.y + t.h + 19 + i * 4.2, q, { size: 2.5, fill: "#444" })).join("") };
}

/** kun: "ansoegning" giver kun de ark, kommunen skal have med en ansøgning om byggetilladelse (oplysninger, situationsplan, planer, facader, snit, afløbsplan). */
export function drawingSet(m, { date = new Date(), foto = [], images = true, kun = "" } = {}) {
  if (!m?.walls?.length) throw new Error("Der er ingen tegning endnu – tegn eller beskriv et hus først");
  const P = kun === "ansoegning" ? { ...projektOf(m), fase: "Myndighedsprojekt" } : projektOf(m), K = calcAll(m), q = K.q, A = [], mangler = [], n = floorsOf(m), sec = cuts(m), add = (nr, titel, body, skala = null) => A.push({ nr, titel, body, skala }), F = FLADE;
  const sikker = (navn, f) => { try { return f(); } catch (e) { mangler.push(`${navn}: ${e.message}`); return null; } };
  // Situationsplan
  const site = sikker("Situationsplan", () => placer([{ svg: situationsplanSVG(m), titel: "Situationsplan" }], { skalaer: [100, 200, 250, 500, 1000] }));
  if (site) { const skel = !!m.site?.grundPts?.length; if (!skel) mangler.push("Situationsplan: skel er ikke hentet – sæt adressen på tegningen"); add("A-01", "Situationsplan", site.svg + (skel ? "" : `<rect x="${F.x}" y="${F.y}" width="150" height="9" fill="#fff4e5" stroke="#b45309" stroke-width="0.3"/>${T(F.x + 3, F.y + 6, "Skel og terræn er ikke hentet. Sæt adressen på tegningen, før arket bruges.", { size: 3, fill: "#7a3b00" })}`), site.skala); }
  // Planer pr. etage
  for (let k = 0; k < n; k++) { const v = sikker(`Plan ${levelName(k)}`, () => [50, 100, 200].reduce((ud, mst) => ud || placer([{ svg: sheetSVG(levelView(m, k), { sections: k ? [] : sec, ark: true, date, mst }), titel: `Plan, ${k ? levelName(k) : "stueplan"}` }], { skalaer: [mst] }), null)); if (v) add(`A-1${k}`, k ? `Plan ${levelName(k)}` : "Stueplan", v.svg, v.skala); else mangler.push(`Plan ${levelName(k)}: for stor til A3`); }
  if (iBrug(m)) { const c = sikker("Tagetage", () => tagetageArk(m)); if (c) add("A-18", "Tagetage", c.body, c.skala); }
  // Facader, snit
  const FN = { south: "Facade mod syd", east: "Facade mod øst", north: "Facade mod nord", west: "Facade mod vest" }, SD = Object.keys(FN), fac = (mst) => SD.map((x) => ({ svg: facadeProjekt(m, x, { mst }), titel: FN[x] }));
  { const F50 = sikker("Facader", () => fac(50).map((q) => placer([q], { skalaer: [50] }))); if (F50?.every(Boolean)) F50.forEach((p, i) => add(`A-2${i}`, FN[SD[i]], p.svg, 50));
    else { const F1 = sikker("Facader", () => fac(100)) || []; for (let i = 0; i < F1.length; i += 2) { const p = placer(F1.slice(i, i + 2), { skalaer: [100] }); if (p) add(`A-2${i / 2}`, i ? "Facader nord og vest" : "Facader syd og øst", p.svg, 100); else for (const q of F1.slice(i, i + 2)) { const e = placer([q], { skalaer: [100, 200] }); if (e) add(`A-2${SD.findIndex((x) => FN[x] === q.titel)}`, q.titel, e.svg, e.skala); else mangler.push(`${q.titel}: for stor til A3`); } } } }
  const tag = m.roof?.ingen ? null : sikker("Tagplan", () => tagplan(m)), tp0 = tag && placer([{ svg: tag, titel: "Tagplan" }], { skalaer: [100, 200] }); if (tp0) add("A-19", "Tagplan", tp0.svg, tp0.skala);
  sec.forEach((q, i) => { const t = i ? "Snit B-B" : "Snit A-A", p = sikker(t, () => snitArket(m, q, t)); if (p) add(`A-3${i}`, t, p.svg, p.skala); });
  { const c = sikker("Byggeret", () => byggeretArk(m)); if (c) add("A-02", "Højder, skel og arealer", c.body, c.skala); }
  const nl = m.levels?.tag?.walls?.length ? antalPlaner(m) : n;   // med tagetagen, når den er tegnet
  for (let k = 0; k < nl; k++) { const c = sikker("Brand og dagslys", () => rumArk(m, k)); if (c) add(`A-5${k}`, `Redning og dagslys${nl > 1 ? `, ${k ? planNavn(m, k) : "stueplan"}` : ""}`, c.body, c.skala); }
  // Afløbsplan (kloak) og installationer
  const mk = m.site?.kloak ? m : sikker("Afløbsplan", () => ({ ...m, site: { ...(m.site || {}), kloak: sewerProposal(m) } }));
  if (mk?.site?.kloak) { const p = sikker("Afløbsplan", () => placer([{ svg: kloakPlanSVG(mk, { felt: false }), titel: mk.site.kloak.forslag ? "Afløbsplan – forslag" : "Afløbsplan" }], { skalaer: [100, 200, 500] })); if (p) add("A-40", "Afløbsplan", p.svg, p.skala); if (mk.site.kloak.forslag) mangler.push("Afløbsplan: Jarvis' forslag – kloakmesteren står for den endelige plan");
    const pr = sikker("Længdeprofil", () => profilSVG(mk.site.kloak)), pp = pr && placer([{ svg: pr }], { skalaer: [1, 1.25, 1.5, 2, 3], tekst: 0 }); if (pp) add("A-41", "Kloak, længdeprofil", pp.svg + T(F.x, F.y + 4, "Længdeprofil af hovedledningen", { size: 3.6, bold: true }));
    const kd = sikker("Kloakdetaljer", () => kloakDetaljeDele(mk.site.kloak)), kp = kd?.length && placer(kd.map((svg, i) => ({ svg, titel: i ? "" : "Normaldetaljer, kloak" })), { skalaer: [20, 25, 40, 50], tekst: 4 }); if (kp) add("A-42", "Kloak, normaldetaljer", kp.svg, kp.skala); }
  if (!kun) {
    const el = sikker("El-plan", () => elPlan(m)), aar = m.meta?.opfoert || (m.meta?.eksisterende ? 1975 : date.getFullYear()), ve = sikker("Ventilation", () => ventPlan(m, { year: aar })), V = sikker("VVS", () => vvsPlan(m, { year: aar }));
    const bx = { x: F.x, y: F.y, w: F.w - 122, h: F.h }, tx = F.x + F.w - 116, lt = (rows, y) => rows.flatMap((t) => ombryd(t, 84)).map((t, i) => T(tx, y + i * 4.2, t, { size: 2.5, fill: "#444" })).join("");
    const vt = V ? sikker("Ventetid", () => ventetid(V)) || [] : [];
    const inst = [
      ["I-01", "El-plan", el && (() => installSVG(m, el, null, { lag: { el: true }, title: "" })), () => { const t = tabel(tx, F.y + 2, [{ t: "Nr.", w: 10 }, { t: "Gruppe", w: 50 }, { t: "Sikring", w: 30 }, { t: "Rum", w: 26 }], [...el.grupper.slice(0, 26).map((g) => [String(g.nr), g.navn, g.sikring, g.art === "fast" ? g.rum[0] : `${new Set(g.rum).size} rum`]), ["", "Fejlstrømsafbryder (HPFI type A, 30 mA)", `${el.total.hpfi} stk.`, ""]], { titel: `Gruppeskema – tavle i ${el.tavle?.rum || "–"}`, rk: 4.8, size: 2.5 }); return t.svg + lt(el.noter, F.y + t.h + 10); }],
      ["I-02", "Vand", V && (() => vvsSVG(m, V, { lag: { vand: true }, title: "" })), () => { const t = tabel(tx, F.y + 2, [{ t: "Tapsted", w: 34 }, { t: "Rum", w: 28 }, { t: "Koldt l/s", w: 14, r: 1 }, { t: "Varmt l/s", w: 14, r: 1 }, { t: "Vente s", w: 14, r: 1 }, { t: "Afløb", w: 12, r: 1 }], [...V.vand.tapsteder.slice(0, 30).map((q) => { const v = vt.find((x) => x.navn === q.navn && x.rum === q.rum); return [q.navn, q.rum, dk(q.kv), q.vv ? dk(q.vv) : "–", v ? dk(v.sek) : "–", q.afl ? `Ø${q.afl}` : "–"]; }), { bold: true, c: ["I alt forudsat", "", dk(V.vand.sum.kv), dk(V.vand.sum.vv), "", ""] }], { titel: "Tapsteder", rk: 4.8, size: 2.5 }); return t.svg + lt([...V.noter.slice(0, 2), "Vente s = tiden, før det varme vand når frem (rørets indhold ÷ vandstrøm). Over 10 s kræver cirkulation.", ...(() => { const vt2 = sikker("Vandtryk", () => vandTryk(V)); return vt2?.maks ? [`Rørene er valgt, så vandet løber højst 2 m/s (${[...new Set(vt2.rows.map((r) => r.dim))].join(" og ")}).`, `Største trykfald i rørene: ${dk(vt2.maks.kPa)} kPa til ${vt2.maks.navn} (${vt2.maks.rum}).`] : []; })()], F.y + t.h + 10); }],
      ["I-03", "Varme", V && (() => vvsSVG(m, V, { lag: { varme: true }, title: "" })), () => { const g = V.varme.system === "gulv", t = tabel(tx, F.y + 2, [{ t: "Rum", w: 44 }, { t: "Areal m²", w: 18, r: 1 }, { t: "Varmetab W", w: 20, r: 1 }, { t: "W/m²", w: 14, r: 1 }, { t: g ? "Kredse" : "Radiatorer", w: 20, r: 1 }], [...V.varme.rum.slice(0, 30).map((r) => [r.navn, dk(r.areal), String(r.W), String(r.wm2), r.afgivere]), { bold: true, c: ["I alt", "", String(V.varme.total_W), String(V.varme.wm2), ""] }], { titel: `Varme – ${g ? "gulvvarme" : "radiatorer"}, ${V.varme.kilde}`, rk: 4.8, size: 2.5 }); return t.svg + lt(V.noter.slice(2), F.y + t.h + 10); }],
      ["I-04", "Ventilation", ve && (() => installSVG(m, null, ve, { lag: { vent: true }, title: "" })), () => { const t = tabel(tx, F.y + 2, [{ t: "Nr.", w: 10 }, { t: "Sted", w: 34 }, { t: "Type", w: 24 }, { t: "l/s", w: 10, r: 1 }, { t: "m³/h", w: 12, r: 1 }, { t: "Ø", w: 10, r: 1 }, { t: "Målt", w: 16, r: 1 }], [...ve.punkter.slice(0, 30).map((p) => [p.nr, p.navn, p.type === "udsug" ? (ve.naturlig ? "Aftræk" : "Udsugning") : ve.naturlig ? "Frisk luft" : "Indblæsning", String(p.ls), String(Math.round(p.ls * 3.6)), String(p.dim), ""]), { bold: true, c: ["", "Krav i alt", "", dk(ve.krav_ls), String(ve.m3h), "", ""] }], { titel: "Indreguleringsskema", rk: 4.8, size: 2.5 }); return t.svg + lt([ve.system, `Grundluftskifte 0,3 l/s pr. m² · ${dk(ve.areal)} m² = ${dk(ve.grund_ls)} l/s`, ...(Object.keys(ve.kanalliste || {}).length ? [`Kanaler: ${Object.entries(ve.kanalliste).map(([d, l]) => `Ø${d} ${dk(l)} m`).join(" · ")}`, "Kanalerne føres på loftet og isoleres. Højst ca. 3 m/s i hovedkanaler, 2,5 m/s i stikkanaler.", "Lyddæmper på hver hovedkanal ved aggregatet. Emhætten har egen kanal til det fri.", ...(ve.afstand_ia ? [`Indtag og afkast sidder ${dk(ve.afstand_ia)} m fra hinanden (mindst 3 m).`] : []), "Spalte eller rist på mindst 100 cm² ved døre med grøn pil. Mindst 60 cm frit foran aggregatet.", `Anlægget må højst bruge ca. ${ve.maksEffekt} W ved ${dk(ve.krav_ls)} l/s (1.000 J/m³). Kolonnen Målt udfyldes ved indreguleringen.`, ...(() => { const t2 = sikker("Tryktab", () => ventTryk(ve)); return t2?.indbl || t2?.udsug ? [`Tryktab i kanalerne: ${t2.indbl ? `indblæsning ${t2.indbl.Pa} Pa (til ${t2.indbl.til})` : ""}${t2.indbl && t2.udsug ? ", " : ""}${t2.udsug ? `udsugning ${t2.udsug.Pa} Pa (fra ${t2.udsug.til})` : ""}.`] : []; })()] : [])], F.y + t.h + 10); }]];
    // Øvre etager: el, vand og varme tegnes på hver etages egen plan
    for (let k = 1; k < n; k++) { const mv = sikker(`Installationer ${levelName(k)}`, () => instEtagen(m, k)); if (!mv?.walls?.length) continue; const e2 = sikker(`El ${levelName(k)}`, () => elPlan(mv)), V2 = sikker(`VVS ${levelName(k)}`, () => vvsPlan(mv, { year: aar }));
      if (e2?.rum.length) inst.push([`I-${k}1`, `El-plan ${levelName(k)}`, () => installSVG(mv, e2, null, { lag: { el: true }, title: "" }), () => lt([`${e2.total.stik} stik · ${e2.total.lamper} lampeudtag · ${e2.total.afbrydere} afbrydere`, "Grupperne føres til tavlen i stueplan (se I-01)."], F.y + 6)]);
      if (V2 && V2.vand.tapsteder.length > 1) inst.push([`I-${k}2`, `Vand ${levelName(k)}`, () => vvsSVG(mv, V2, { lag: { vand: true }, title: "" }), () => lt(["Vandet føres op i en skakt fra teknikrummet i stueplan.", "Afløb samles i en faldstamme (Ø110) ned til stueplan."], F.y + 6)]);
      if (V2) inst.push([`I-${k}3`, `Varme ${levelName(k)}`, () => vvsSVG(mv, V2, { lag: { varme: true }, title: "" }), () => lt([`Ca. ${dk(V2.varme.total_W / 1000)} kW på etagen (skøn ${V2.varme.wm2} W/m²)`], F.y + 6)]); }
    inst.sort((a, b) => a[0].localeCompare(b[0]));
    for (const [nr, titel, f, tab] of inst) { const svg = f && sikker(titel, f), p = svg && placer([{ svg, titel }], { box: bx, skalaer: [50, 100, 200] }); if (p) add(nr, titel, p.svg + (sikker(titel, tab) || ""), p.skala); }
    // Tavleskema og de anbefalede løsninger
    const B = el && sikker("Tavleskema", () => elBelastning(el)), ts = B && sikker("Tavleskema", () => tavleSVG(el, B)), tp = ts && placer([{ svg: ts }], { skalaer: [1, 1.25, 1.5, 2], tekst: 0 }); if (tp) add("I-05", "Tavleskema", tp.svg + T(F.x, F.y + 4, `Tavleskema – tavle i ${el.tavle?.rum || "–"}`, { size: 3.6, bold: true }));
    const raad = sikker("Løsninger", () => anbefalinger(m, { VT: V?.varme.VT, V, vente: vt, kloak: mk?.site?.kloak, belastning: B }));
    if (raad?.length) { let y = F.y + 6, sv = T(F.x, y, "Valgte løsninger og begrundelse", { size: 4.2, bold: true }); y += 5;
      for (const a of raad) { y += 7; sv += T(F.x, y, `${a.fag}: ${a.valg}`, { size: 3.4, bold: true }); for (const l of ombryd(a.hvorfor, 150)) { y += 4.6; sv += T(F.x + 2, y, l, { size: 2.8 }); } if (a.alternativ) for (const [i, l] of ombryd("Alternativ: " + a.alternativ, 150).entries()) { y += 4.6; sv += T(F.x + 2, y, l, { size: 2.8, fill: "#555" }); void i; } }
      if (V?.varme.VT) { y += 9; sv += T(F.x, y, "Forudsætninger for varmetabet", { size: 3.4, bold: true }); for (const l of V.varme.VT.forudsaetninger) { y += 4.6; sv += T(F.x + 2, y, l, { size: 2.8 }); } }
      const kol = [{ t: "Post", w: 96 }, { t: "Mængde", w: 20, r: 1 }, { t: "", w: 12 }, { t: "Kr./enhed", w: 24, r: 1 }, { t: "Beløb kr.", w: 28, r: 1 }], rk = (L) => [...L.rows.map((r) => [r.post, dk(r.mængde, 0), r.enhed, dk(r.pris, 0), dk(r.beløb, 0)]), { bold: true, c: ["I alt ekskl. moms (overslag)", "", "", "", dk(L.total, 0)] }];
      const s1 = B && sikker("Stykliste el", () => elStykliste(el, B)), s2 = V && sikker("Stykliste VVS", () => vvsStykliste(V));
      if (s1 || s2) { const a = s1 ? tabel(F.x, F.y + 2, kol, rk(s1), { titel: "Stykliste – el", rk: 5 }) : null, b2 = s2 ? tabel(F.x + 196, F.y + 2, kol, rk(s2), { titel: "Stykliste – vand og varme", rk: 5 }) : null; add("I-06", "Styklister, el og VVS", (a?.svg || "") + (b2?.svg || "") + T(F.x, F.y + F.h - 3, "Overslag med materialer og montage ud fra erfaringstal, ekskl. moms. Kloak står på afløbsplanen. Få altid tilbud fra autoriserede installatører.", { size: 2.6, fill: "#a33" })); }
      sv += T(F.x, F.y + F.h - 3, "Løsningerne er valgt ud fra tegningen og er et forslag. Den endelige projektering og dimensionering laver de autoriserede fagfolk.", { size: 2.6, fill: "#a33" }); add("I-07", "Løsninger og forudsætninger", sv); }
    // Faglig kontrol: hvert punkt med svar og kilde
    { const TJ = [["El", el?.tjek], ["Ventilation", ve?.tjek], ["Kloak", mk?.site?.kloak?.tjek]].filter(([, t]) => t?.length); if (TJ.length) { let y = F.y + 2, sv2 = ""; for (const [navn, T2] of TJ) { const t = tabel(F.x, y, [{ t: "Punkt", w: 78 }, { t: "Svar", w: 22 }, { t: "Bemærkning", w: 178 }, { t: "Kilde", w: 104 }], T2.map((q) => [q.krav, q.ok === null ? "Afklares" : q.ok ? "I orden" : "Ret", q.tekst.slice(0, 125), q.kilde.navn.slice(0, 74)]), { titel: `Faglig kontrol – ${navn}`, rk: 5.4, size: 2.6 }); sv2 += t.svg; y += t.h + 9; } add("I-08", "Faglig kontrol, installationer", sv2 + T(F.x, F.y + F.h - 3, "Jarvis' egen kontrol mod de nævnte kilder. Den erstatter ikke fagfolkenes projektering og kontrol.", { size: 2.6, fill: "#a33" })); } }
  }
  // Konstruktion
  const fu = placer([{ svg: foundationSVG(mk || m), titel: "Fundamentsplan" }]); if (fu) add("K-10", "Fundamentsplan", fu.svg, fu.skala);
  const sp = sikker("Spærplan", () => rafterSVG(m)); if (sp) { const p = placer([{ svg: sp, titel: "Tag- og spærplan" }]); if (p) { const d = K.spaer.dele.flatMap((x) => x.laengder.map((l) => [`Del ${x.del + 1}`, x.type === "flat" ? "Bjælke" : "Spær", `${dk(l.L / 1000, 2)} m`, l.antal])); add("K-20", "Tag- og spærplan", p.svg, p.skala); A.at(-1).spaer = d; } } else mangler.push("Spærplan: tagets omrids kan ikke læses (skrå eller åbne ydervægge)");
  const tr = trussSVG(m), sl = (K.spaer?.dele || []).flatMap((x) => x.laengder.map((l) => [`Del ${x.del + 1}`, { gable: "Sadeltag", hip: "Valm", mono: "Ensidigt", flat: "Fladt" }[x.type], `${dk(l.L / 1000, 2)} m`, `${x.haeldning}°`, l.antal]));
  if (sl.length) { const p = tr && placer([{ svg: tr, titel: "Gitterspær, princip" }], { box: { x: F.x + 150, y: F.y, w: F.w - 150, h: F.h } }), t1 = tabel(F.x, F.y + 4, [{ t: "Del", w: 24 }, { t: "Type", w: 32 }, { t: "Længde", w: 28, r: 1 }, { t: "Hældning", w: 26, r: 1 }, { t: "Antal", w: 20, r: 1 }], sl.slice(0, 26), { titel: "Spærliste" }), l = K.last, y2 = F.y + t1.h + 14;
    const t2 = tabel(F.x, y2, [{ t: "Last-input (foreløbigt)", w: 88 }, { t: "Værdi", w: 42, r: 1 }], [["Snelast sk × μ", `${dk(l.sne.sk, 1)} × ${dk(l.sne.mu, 2)} = ${dk(l.sne.s, 2)} kN/m²`], [`Basisvindtryk (${l.vind.vb} m/s)`, `${dk(l.vind.qb, 2)} kN/m²`], ["Egenlast tag", `${dk(l.tag.egenlast, 2)} kN/m²`], ["Linjelast pr. spær", `${dk(l.spaer.linjelast, 2)} kN/m`], ["Linjelast på ydervæg", `${dk(l.vaeg.linjelast, 1)} kN/m`]]);
    add("K-21", "Spær og laster", t1.svg + t2.svg + T(F.x, y2 + t2.h + 6, l.note, { size: 2.6, fill: "#a33" }) + (p?.svg || ""), p?.skala || null); }
  // Ingeniørens overslag: bærende dele med last, dimension og udnyttelse, og hvilke vægge der bærer
  const I = sikker("Ingeniørens overslag", () => beregn(m)); if (I) {
    const st = { ok: "I orden", stram: "På grænsen", for: "Skal løses", info: "Til orientering" }, rk = I.dele.map((d) => [d.titel, d.svar, d.util == null ? "–" : d.util > 9 ? "–" : `${Math.round(d.util * 100)} %`, st[d.status]]), t1 = tabel(F.x, F.y + 2, [{ t: "Del", w: 66 }, { t: "Resultat", w: 238 }, { t: "Udnyttelse", w: 30, r: 1 }, { t: "Status", w: 40, r: 1 }], rk, { titel: "Statisk og energimæssigt overslag", rk: 6.4 }), y2 = F.y + t1.h + 10, w2 = I.vaegge.filter((w) => w.baerer).slice(0, 5).flatMap((w) => w.aabninger.map((q) => [w.mellem, `${dk(q.L)} m`, q.bjaelke, `${Math.ceil(q.tryk)} kN`])), t2 = w2.length ? tabel(F.x, y2, [{ t: "Bærende indervæg mellem", w: 90 }, { t: "Åbning", w: 24, r: 1 }, { t: "Bjælke, cirka", w: 104 }, { t: "Tryk i hver ende", w: 40, r: 1 }], w2, { titel: "Hvis en bærende væg skal åbnes" }) : { svg: "", h: 0 };
    add("K-30", "Ingeniørens overslag", t1.svg + t2.svg + [I.forbehold, `Forudsætninger: vind ${I.valg.vb} m/s, terræn ${I.valg.terraen}, jordbund ${I.valg.jord}. ${I.antagelser[0]}`].map((t, i) => T(F.x, y2 + t2.h + 8 + i * 5, t, { size: 2.7, fill: i ? "#444" : "#a33" })).join(""));
    const pl = placer(Array.from({ length: n }, (_, k) => ({ svg: planBaerende(m, I, k), titel: n > 1 ? `Bærende vægge, ${levelName(k).toLowerCase()}` : "Bærende vægge" }))); if (pl) add("K-31", "Bærende vægge", pl.svg, pl.skala); }
  // Detaljer
  const op = buildSummary(m.build, m).map((x) => ({ ...x, titel: { ext: "Ydervæg", int: "Indervæg", roof: "Tag og loft", floor: "Terrændæk" }[x.part] + " – " + x.navn })), v1 = placer(op.filter((x) => x.part === "ext" || x.part === "int" || x.part === "floor").map((x) => ({ svg: opbygningSVG(x) })), { skalaer: [10, 20], tekst: 0 }), v2 = placer(op.filter((x) => x.part === "roof").map((x) => ({ svg: opbygningSVG(x) })), { skalaer: [5, 10, 20], tekst: 0 });
  if (v1) add("D-01", "Væg- og gulvopbygning", v1.svg, v1.skala); if (v2) add("D-02", "Tagopbygning", v2.svg, v2.skala);
  for (const d of [1, 2]) { const s = sikker(`Detalje ${d}`, () => detailSectionSVG(m, { title: "Snit A-A", axis: sec[0].axis, frac: sec[0].frac, detail: d })); if (s) { const p = placer([{ svg: s, titel: d === 1 ? "Fundament og sokkel" : "Tagfod" }], { skalaer: [20, 50] }); if (p) add(`D-1${d}`, d === 1 ? "Detalje, fundament" : "Detalje, tagfod", p.svg, p.skala); } }
  // Vægtyper: ni på hvert ark
  { const VT = oversigt(m); for (let i = 0; i < VT.length; i += 9) { const s = sikker("Vægtyper", () => typeArk(m, { bredde: F.w - 4, medTitel: false, fra: i, antal: 9 })); if (s) add(`D-03${VT.length > 9 ? String.fromCharCode(97 + i / 9) : ""}`, "Vægtyper", `<g transform="translate(${F.x + 1} ${F.y + 1})">${inner(s)}</g>`); } }
  // Skemaer
  const etager = Array.from({ length: nl }, (_, k) => ({ k, mv: k ? levelView(m, k) : m })), OS = etager.map(({ k, mv }) => ({ k, o: openingSchedule(mv) })), D = designOf(m);
  const oRows = OS.flatMap(({ k, o }) => o.schedule.map((r) => [nl > 1 ? planNavn(m, k) : "", r.code, r.type, `${r.w} × ${r.h}`, r.type === "Dør" ? "–" : String(r.sill), dk((r.w * r.h) / 1e6, 2), String(r.count)]));
  for (const [navn, L] of [["Tagvindue", "tagvindue"], ["Kvist", "kvist"]]) { const D2 = nl > n ? tagdele(m).filter((d) => d.type === L && !d.fejl) : []; for (const b of new Set(D2.map((d) => `${Math.round(d.br / 10) * 10} × ${Math.round((d.laengde || d.top - d.front) / 10) * 10}`))) { const A2 = D2.filter((d) => `${Math.round(d.br / 10) * 10} × ${Math.round((d.laengde || d.top - d.front) / 10) * 10}` === b); oRows.push(["Tagetage", "", navn, b, L === "kvist" ? "–" : String(Math.round(A2[0].under)), dk(b.split(" × ").reduce((p, q) => p * q, 1) / 1e6, 2), String(A2.length)]); } }
  const to = tabel(F.x, F.y + 2, [{ t: nl > 1 ? "Etage" : "", w: nl > 1 ? 24 : 4 }, { t: "Mærke", w: 24 }, { t: "Type", w: 40 }, { t: "B × H (mm)", w: 44 }, { t: "Brystning", w: 32, r: 1 }, { t: "m² pr. stk.", w: 32, r: 1 }, { t: "Antal", w: 24, r: 1 }], oRows.slice(0, 36), { titel: "Vinduer og døre" });
  add("S-01", "Vindues- og dørskema", to.svg + [`Ramme: ${FRAMES[D.window.frame]?.navn || "–"}`, `Glas: ${GLASS[D.window.glass]?.navn || "–"}`, `Vinduer i alt: ${q.windows} stk. · ${dk(q.windowArea)} m²`, `Døre i alt: ${q.doors} stk.`, "Mærkerne V1, D1 … står på planen. Mål er murhul og kontrolleres på stedet."].map((t, i) => T(F.x + to.w + 14, F.y + 12 + i * 6, t, { size: 3 })).join(""));
  const rum = etager.flatMap(({ k, mv }) => detectRooms(mv).sort((a, b) => a.name.localeCompare(b.name, "da")).map((r) => ({ k, r }))), net = rum.reduce((a, x) => a + x.r.area, 0), fin = (r, w) => sikker("Overflader", () => (w === "gulv" ? GULVE : VAEGGE)[finishOf(m, r.name)?.[w]]?.navn) || "–";
  const tr2 = tabel(F.x, F.y + 2, [{ t: "Nr.", w: 14 }, { t: "Rum", w: 50 }, { t: nl > 1 ? "Etage" : "", w: nl > 1 ? 22 : 4 }, { t: "Areal m²", w: 26, r: 1 }, { t: "Rumhøjde", w: 28, r: 1 }, { t: "Gulv", w: 56 }, { t: "Vægge", w: 56 }], [...rum.slice(0, 34).map((x, i) => [String(i + 1).padStart(2, "0"), x.r.name, nl > 1 ? planNavn(m, x.k) : "", dk(x.r.area), x.mv?._loft || x.k >= n ? "skråvæg" : dk((m.wallHeight || 2600) / 1000, 2), fin(x.r, "gulv"), fin(x.r, "vaeg")]), { bold: true, c: ["", "Nettoareal i alt", "", dk(net), "", "", ""] }], { titel: "Rum og arealer" });
  const ob = outerBox(m), nt = [["Bebygget areal", `${dk(bebygget(m))} m²`], ["Ydermål", `${dk(ob.w / 1000, 2)} × ${dk(ob.d / 1000, 2)} m`], ["Etager", String(n)], ["Tagflade", `${dk(q.roofArea)} m²`], ["Ydervæg, netto", `${dk(q.extWallArea)} m²`], ["Rumfang, etager", `${dk(K.rum.etager)} m³`], ["Rumfang, tagrum", `${dk(K.rum.tagrum)} m³`], ["Beton, fundament", `${dk(K.beton.fundament, 1)} m³`], ["Beton, terrændæk", `${dk(K.beton.terraendaek, 1)} m³`]];
  add("S-02", "Rum- og arealskema", tr2.svg + tabel(F.x + tr2.w + 10, F.y + 2, [{ t: "Nøgletal", w: 52 }, { t: "", w: 62, r: 1 }], nt, { titel: "Bygningen" }).svg);
  // Materialer (flere ark, hvis listen er lang)
  const M = materials(m), pr = 38, rk = M.rows.map((r) => [r.gruppe, r.post, dk(r.mængde, 1), r.enhed, r.pris == null ? "–" : dk(r.pris, 0), r.beløb == null ? "–" : dk(r.beløb, 0), r.kilde + (r.egenPris ? " · egen pris" : "")]);
  for (let i = 0; i < rk.length; i += pr) { const last = i + pr >= rk.length, t = tabel(F.x, F.y + 2, [{ t: "Gruppe", w: 52 }, { t: "Materiale", w: 120 }, { t: "Mængde", w: 28, r: 1 }, { t: "Enhed", w: 18 }, { t: "Kr./enhed", w: 26, r: 1 }, { t: "Beløb kr.", w: 32, r: 1 }, { t: "Grundlag", w: 88 }], [...rk.slice(i, i + pr), ...(last ? [{ bold: true, c: ["", "Materialer i alt ekskl. moms (vejledende)", "", "", "", dk(M.total, 0), ""] }, { bold: true, c: ["", "Materialer i alt inkl. moms (vejledende)", "", "", "", dk(M.moms, 0), ""] }] : [])], { titel: "Materialeoversigt", rk: 5.1 }); add(`S-${String(3 + i / pr).padStart(2, "0")}`, "Materialeoversigt", t.svg); }
  // Komponenter: et ark pr. type med arbejdstegning og skæreliste, og til sidst opskæringsplan og beslag
  if (!kun) sikker("Komponenter", () => {
    const S = stykliste(m); S.typer.slice(0, 30).forEach((t, i) => {
      const bw = 148, x = F.x + F.w - bw, p = [5, 10, 20, 25, 50, 100].reduce((ud, mst) => ud || placer([{ svg: arbejdstegning(t.t, { mst }) }], { box: { x: F.x, y: F.y, w: F.w - bw - 6, h: F.h }, skalaer: [mst], tekst: 0 }), null), rk = Math.min(5.4, (F.h - 40) / (t.emner.length + t.dele.length + 6));
      const a = t.emner.length ? tabel(x, F.y + 2, [{ t: "Nr.", w: 9 }, { t: "Del", w: 46 }, { t: "Stk.", w: 11, r: 1 }, { t: "Længde", w: 18, r: 1 }, { t: "Bredde", w: 18, r: 1 }, { t: "Tyk.", w: 13, r: 1 }, { t: "Materiale", w: 33 }], t.emner.map((q, k) => [k + 1, q.navn, q.antal, q.l, q.b, q.t, q.mat]), { titel: "Skæreliste pr. stk., mm", rk }) : { svg: "", h: -8 };
      const b = t.dele.length ? tabel(x, F.y + a.h + 10, [{ t: "Beslag og færdige dele", w: 74 }, { t: "Stk.", w: 14, r: 1 }, { t: "Mål", w: 60 }], t.dele.map((q) => [q.navn, q.antal, q.maal || "–"]), { titel: "Beslag pr. stk.", rk }) : { svg: "", h: 0 };
      if (p) add(`M-${String(i + 1).padStart(2, "0")}`, kort(`${t.antal > 1 ? `${t.antal} × ` : ""}${t.navn}`, 30), p.svg + a.svg + b.svg + ombryd(`Antal i huset: ${t.antal}. ${t.note || ""}`, 88).map((q, k) => T(x, F.y + a.h + b.h + 18 + k * 4.2, q, { size: 2.6, fill: "#444" })).join(""), p.skala);
    });
    const O = opskaering(S.emner), PL = O.flatMap((g) => g.plader.map((q, i) => ({ svg: pladeSVG(q, `${g.mat} ${g.t} mm – ${i + 1} af ${g.plader.length}`) }))), pr = 12; for (let i = 0; i < PL.length; i += pr) { const p = placer(PL.slice(i, i + pr), { skalaer: [10, 20, 25, 50], tekst: 0, gap: 4 }); if (p) add(`M-${90 + Math.min(8, i / pr)}`, `Opskæringsplan${PL.length > pr ? ` ${i / pr + 1}` : ""}`, p.svg, p.skala); if (i / pr >= 8) { mangler.push("Opskæringsplan: kun de første plader er med på arkene – resten står i styklisten"); break; } }
    if (S.dele.length) { const L2 = S.dele.map((q) => [q.navn, q.maal || "–", q.antal]), kb = kantbaand(S.emner); if (kb) L2.push(["Kantbånd", "", `${dk(kb)} m`]); const h = 42; add("M-99", "Beslag og færdige dele", [0, 1].map((k) => { const r = L2.slice(k * h, (k + 1) * h); return r.length ? tabel(F.x + k * 194, F.y + 2, [{ t: "Del", w: 84 }, { t: "Mål", w: 72 }, { t: "Antal", w: 30, r: 1 }], r, { titel: k ? "" : "Beslag og færdige dele i hele huset" }).svg : ""; }).join("")); }
  });
  // 3D
  // Analyse: dagslys, sol og klima
  if (!kun) { const lys = sikker("Dagslys", () => placer(Array.from({ length: n }, (_, k) => ({ svg: dagslysSVG(dagslys(m, k)), titel: `Dagslys, ${levelName(k).toLowerCase()} (procent af gulvet med nok lys)` })))), so = sikker("Sol", () => placer([[80, "21. marts"], [172, "21. juni"]].map(([d, t]) => ({ svg: solSVG(solplan(m, d)), titel: `Soltimer ${t}` })))), kli = sikker("Klima", () => placer([{ svg: klimaSVG(m), titel: "Klimaaftryk" }], { skalaer: [1, 1.25, 1.5] })); if (lys) add("E-01", "Dagslys", lys.svg, lys.skala); if (so) add("E-02", "Soltimer", so.svg, so.skala); if (kli) add("E-03", "Klimaaftryk", kli.svg); }
  // Facaderne med have, træer og en person – til at vise huset frem. Målene står på A-2x
  if (!kun && udeplan(m).have) { const p = placer(["south", "east", "north", "west"].map((s) => ({ svg: facadeProSVG(m, s), titel: { south: "Mod syd", east: "Mod øst", north: "Mod nord", west: "Mod vest" }[s] }))); if (p) add("V-02", "Facader med omgivelser", p.svg, p.skala); }
  if (images && !kun) add("V-01", "3D-visninger", billede("iso", F.x, F.y, F.w / 2 - 4, 112, "Fra syd") + billede("iso2", F.x + F.w / 2 + 4, F.y, F.w / 2 - 4, 112, "Fra nord") + billede("eks", F.x, F.y + 122, F.w / 2 - 4, F.h - 130, "Eksploderet: fundament, gulv, vægge, spær, tag") + `<g>${[`Facade: ${facadeOf(m)?.navn || "–"}`, `Tag: ${coverOf(m)?.navn || "–"}${m.roof?.type === "flat" ? "" : `, ${m.roof?.pitch ?? "–"}°`}`, `Bebygget areal: ${dk(bebygget(m))} m² (ydermål ${dk(ob.w / 1000, 2)} × ${dk(ob.d / 1000, 2)} m)`, "Billederne er tegnet direkte ud fra modellen – samme mål som på arkene."].map((t, i) => T(F.x + F.w / 2 + 6, F.y + 136 + i * 7, t, { size: 3.4 })).join("")}</g>`);
  foto.forEach((f, i) => add(`V-1${i}`, kort(f.titel || "Visualisering", 30), `<image ${f.href ? `href="${f.href}"` : `data-img="${f.navn}"`} x="${F.x}" y="${F.y}" width="${F.w}" height="${F.h}"/>`));
  { const ORD = "BAIKDMSEV", o = (a) => ORD.indexOf(a.nr[0]) * 1000 + parseInt(a.nr.slice(2), 10); A.sort((a, b) => o(a) - o(b) || a.nr.localeCompare(b.nr)); }
  if (kun === "ansoegning") { const med = A.filter((a) => /^A-/.test(a.nr)); A.length = 0; A.push({ nr: "B-01", titel: "Oplysninger og tjekliste", body: sikker("Oplysninger", () => ansoegningsArk(m)) || "", skala: null }, ...med); }
  // Forside sidst – så tegningslisten er komplet
  const liste = A.map((a) => [a.nr, a.titel, a.skala ? `1:${a.skala}` : "–", P.revisioner.at(-1)?.rev || "–"]), hx = F.x + 6;
  const fors = `<rect x="${RAMME.x}" y="${RAMME.y}" width="${RAMME.w}" height="46" fill="#0e2a3b"/><rect x="${RAMME.x}" y="${RAMME.y + 46}" width="${RAMME.w}" height="1.4" fill="#D4AF37"/>${T(hx, RAMME.y + 22, kort(P.navn || P.adresse || "Unavngivet projekt", 46), { size: 12, bold: true, fill: "#fff" })}${T(hx, RAMME.y + 33, [P.navn && P.adresse, P.bygherre && `Bygherre: ${P.bygherre}`, P.nr && `Sag ${P.nr}`, date.toLocaleDateString("da-DK", { day: "numeric", month: "long", year: "numeric" })].filter(Boolean).join("  ·  "), { size: 4.2, fill: "#cfe3ee" })}
    ${images ? `<image data-img="iso" x="${F.x}" y="${F.y + 52}" width="212" height="134"/>` : ""}${[...(P.beskrivelse ? [kort(P.beskrivelse, 105)] : []), `${dk(bebygget(m))} m² bebygget · ${rum.length} rum · ${n} ${n > 1 ? "etager" : "etage"} · ${facadeOf(m)?.navn || ""}`, ...FORBEHOLD.split(/(?<=modellens geometri\.) /)].map((t, i) => T(F.x + 2, F.y + 194 + i * 6, t, { size: 3.3, fill: i ? "#444" : "#1b1d21" })).join("")}`;
  const tl = tabel(F.x + 222, F.y + 48, [{ t: "Nr.", w: 20 }, { t: "Tegning", w: 88 }, { t: "Mål", w: 24, r: 1 }, { t: "Rev.", w: 20, r: 1 }], liste, { titel: "Tegningsliste", rk: Math.min(5.8, 118 / (liste.length + 1)) }), rv = P.revisioner.slice(-6);
  const rt = tabel(F.x + 222, F.y + 48 + tl.h + 8, [{ t: "Rev.", w: 14 }, { t: "Dato", w: 28 }, { t: "Ændring", w: 110 }], rv.length ? rv.map((r) => [r.rev, r.dato, r.tekst]) : [["–", "–", "Ingen revisioner endnu"]], { titel: "Revisioner" });
  A.unshift({ nr: "A-00", titel: "Forside", skala: null, body: fors + tl.svg + rt.svg });
  const ark = arkSaet({ ...m, projekt: P }, A, date);
  return { ark, mangler };
}

/** Billederne til arkene: Map(navn → { w, h, rgb }). */
export async function setImages(m, { w = 1500 } = {}) {
  const { renderSoft } = await import("./render-soft.js"), h = Math.round(w * 0.62), S = (o) => renderSoft(m, { w, h, ...o });
  return new Map([["iso", S({ az: -38, el: 24 })], ["iso2", S({ az: 142, el: 24 })], ["eks", S({ az: -38, el: 24, eksploder: true })]]);
}
/** Hele sættet som PDF. foto: [{ navn, titel, w, h, rgb }]. → { pdf, ark, mangler } */
export async function setPdf(m, { date = new Date(), foto = [], kun = "" } = {}) {
  const [{ sheetsToPdf }, images] = [await import("./svg-pdf.js"), await setImages(m)]; for (const f of foto) if (f.rgb) images.set(f.navn, f);
  const { ark, mangler } = drawingSet(m, { date, foto: kun ? [] : foto, kun }), P = projektOf(m);
  return { pdf: await sheetsToPdf(ark, { title: `${kun === "ansoegning" ? "Byggeansøgning" : "Tegningssæt"} – ${P.navn || P.adresse || "projekt"}`, author: P.tegner || "Jarvis", images, date }), ark, mangler };
}
