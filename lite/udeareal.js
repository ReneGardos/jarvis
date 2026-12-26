// Udearealerne tegnet, som en arkitekt gør: terrasse ud for stuen, indkørsel til garagen, sti til hoveddøren, bede langs huset, træer og hæk.
// Alt ligger på modellen (m.site.elementer og m.site.have) og bruges af situationsplan, stueplan, facader, 3D og fotobilleder.
// Kender Jarvis ikke skellet, bruges et antaget udsnit om huset, og det står på tegningen. Rene funktioner, mål i mm.
import { wallGeom } from "./cad.js";
import { outwardSign } from "./cad-build.js";
import { detectRooms } from "./cad-plan.js";
import { designOf, DOORS } from "./design.js";
import { bede } from "./foto-detaljer.js";
import { addSiteElement, houseBox, plotBox, siteParts, UDEMAT } from "./site-elements.js";

const lod = (s) => () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const over = (a, b, e = 0) => a.x0 < b.x1 + e && a.x1 > b.x0 - e && a.y0 < b.y1 + e && a.y1 > b.y0 - e;
const indeni = (P, x, y) => { let c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) if ((P[i][1] > y) !== (P[j][1] > y) && x < ((P[j][0] - P[i][0]) * (y - P[i][1])) / (P[j][1] - P[i][1]) + P[i][0]) c = !c; return c; };
const SIDE = { s: "syd", n: "nord", e: "øst", w: "vest" }, MODSAT = { s: "n", n: "s", e: "w", w: "e" }, RET = { s: [0, -1], n: [0, 1], e: [1, 0], w: [-1, 0] };
export const TRAEER = ["Birk", "Paradisæble", "Røn", "Kirsebær", "Naur"];

/** Yderdørene med sted og retning: [{ x, y (murens yderside), side, bredde, slags: "port" | "hoved" | "have" }]. */
export function yderdoere(m) {
  const D = designOf(m), ud = []; for (const w of m.walls || []) { if (w.type === "int") continue; let g; try { g = wallGeom(w); } catch { continue; } const s = outwardSign(w, m) || 1, nx = g.nx * s, ny = g.ny * s, t = (w.thickness || 300) / 2, side = Math.abs(nx) > Math.abs(ny) ? (nx > 0 ? "e" : "w") : ny > 0 ? "n" : "s";
    for (const o of w.openings || []) { const glas = (DOORS[o.style || D.door] || {}).glass || 0, slags = o.style === "garage" ? "port" : o.type === "door" ? (glas >= 0.6 || o.width >= 1500 ? "have" : "hoved") : (o.sill || 0) < 200 && o.width >= 1500 ? "have" : null; if (slags) ud.push({ doer: o.type === "door",  x: w.x1 + g.ux * o.pos + nx * t, y: w.y1 + g.uy * o.pos + ny * t, side, bredde: o.width, slags }); } }
  // En dør ind til en tilbygning er ikke en yderdør mere
  if (m.annex) { const a = m.annex; for (let i = ud.length - 1; i >= 0; i--) { const [nx, ny] = RET[ud[i].side], x = ud[i].x + nx * 400, y = ud[i].y + ny * 400; if (x > a.x0 && x < a.x1 && y > a.y0 && y < a.y1) ud.splice(i, 1); } }
  // Er der ingen massiv hoveddør, er den smalleste glasdør indgangen
  if (!ud.some((d) => d.slags === "hoved")) { const d = ud.filter((q) => q.doer && q.slags === "have" && q.bredde < 1300).sort((a, b) => a.bredde - b.bredde)[0]; if (d) d.slags = "hoved"; }
  return ud;
}
/** Området, der tegnes: grunden fra kortet, ellers et antaget udsnit med have og forareal. */
export function udsnit(m, forside = "s") {
  const pb = plotBox(m); if (pb) return { ...pb, antaget: false }; const h = houseBox(m), bag = MODSAT[forside], a = (s) => (s === forside ? 8000 : s === bag ? 13000 : 6000);
  return { x0: h.x0 - a("w"), x1: h.x1 + a("e"), y0: h.y0 - a("s"), y1: h.y1 + a("n"), antaget: true };
}

/** Tegn udearealerne. valg: { terrasse, indkoersel, sti (materiale-nøgler), traeer }. Det, der allerede ligger på grunden, bliver stående. → { m, tekst } eller { fejl }. */
export function lavUdearealer(m0, valg = {}) {
  if (!m0?.walls?.length) return { fejl: "Der er intet hus at lægge haven om." }; if (m0.meta?.objekt) return { fejl: "Udearealer kan kun tegnes om et hus." };
  let m = JSON.parse(JSON.stringify(m0));
  // Det, Jarvis selv har lagt før, laves om. Valgte materialer og det, du selv har tegnet eller flyttet, bliver
  { const auto = (m.site?.elementer || []).filter((e) => e.auto); valg = { ...Object.fromEntries(auto.map((e) => [e.type, e.mat])), ...valg }; if (auto.length) m.site.elementer = m.site.elementer.filter((e) => !e.auto); }
  const doere = yderdoere(m), hb = houseBox(m), port = doere.find((d) => d.slags === "port"), hoved = doere.find((d) => d.slags === "hoved") || doere.find((d) => d.slags === "have"), forside = port?.side || hoved?.side || "s", U = udsnit(m, forside), nyt = [], id = () => `u${nyt.length}${Math.random().toString(36).slice(2, 6)}`;
  const har = (t) => siteParts(m).some((e) => e.type === t), klem = (r) => ({ x0: Math.round(Math.max(r.x0, U.x0)), y0: Math.round(Math.max(r.y0, U.y0)), x1: Math.round(Math.min(r.x1, U.x1)), y1: Math.round(Math.min(r.y1, U.y1)) }), laeg = (type, side, mat, r) => { const q = klem(r); if (m.annex && over(q, m.annex)) return false; if (q.x1 - q.x0 < 900 || q.y1 - q.y0 < 900) return false; const e = { id: id(), type, side, mat, auto: true, ...q }; m.site = { ...(m.site || {}), elementer: [...(m.site?.elementer || []), e] }; nyt.push(e); return true; };
  // Fra et punkt på facaden og ud: et felt med bredde og længde
  const felt = (d, b, l) => { const [nx, ny] = RET[d.side]; return nx ? { x0: nx > 0 ? d.x : d.x - l, x1: nx > 0 ? d.x + l : d.x, y0: d.y - b / 2, y1: d.y + b / 2 } : { y0: ny > 0 ? d.y : d.y - l, y1: ny > 0 ? d.y + l : d.y, x0: d.x - b / 2, x1: d.x + b / 2 }; }, tilKant = (d) => (d.side === "s" ? d.y - U.y0 : d.side === "n" ? U.y1 - d.y : d.side === "e" ? U.x1 - d.x : d.x - U.x0);
  // Terrassen ligger ud for stuen på havesiden, aldrig foran garagen eller hoveddøren
  if (!har("terrasse")) {
    let R = []; try { R = detectRooms(m, 100); } catch {} const stue = [/stue|opholds/i, /alrum/i].map((re) => R.filter((r) => re.test(r.name) && !/udestue/i.test(r.name)).sort((a, b) => b.area - a.area)[0]).find(Boolean), hv = { n: "n", s: "s", e: "e", w: "w" }[m.meta?.haveside], have = doere.filter((d) => d.slags === "have" && (!stue || (d.x > stue.bbox.x0 - 900 && d.x < stue.bbox.x1 + 900 && d.y > stue.bbox.y0 - 900 && d.y < stue.bbox.y1 + 900))).sort((a, b) => (b.side === hv) - (a.side === hv) || (a.side === forside) - (b.side === forside) || b.bredde - a.bredde)[0];
    const sider = [...new Set([have?.side, hv, MODSAT[forside], "s", "w", "e", "n"].filter(Boolean))].filter((s) => !(s === forside && (port || hoved)) || s === have?.side); let lagt = false;
    for (const s of sider) { const bb = stue?.bbox || { x0: hb.x0, y0: hb.y0, x1: hb.x1, y1: hb.y1 }, vandret = s === "n" || s === "s", rum = vandret ? bb.x1 - bb.x0 : bb.y1 - bb.y0, B = Math.round(Math.min(8000, Math.max(4000, rum + 600)) / 100) * 100;
      const ved = have?.side === s ? { x0: have.x - 1, x1: have.x + 1, y0: have.y - 1, y1: have.y + 1 } : bb, r = addSiteElement(m, "terrasse", { side: SIDE[s], bredde: B, dybde: 4000, ved, mat: valg.terrasse || "laerk" }); if (r.fejl) continue;
      // Et vinklet hus: læg terrassen ind til den mur, rummet ligger ved, og ikke ud for husets yderste kant
      const e = r.m.site.elementer.at(-1); e.auto = true; if (have?.side === s) { const [nx, ny] = RET[s], dx = nx > 0 ? have.x - e.x0 : nx < 0 ? have.x - e.x1 : 0, dy = ny > 0 ? have.y - e.y0 : ny < 0 ? have.y - e.y1 : 0; e.x0 += dx; e.x1 += dx; e.y0 += dy; e.y1 += dy; for (const k of ["x0", "x1", "y0", "y1"]) e[k] = Math.round(e[k]); }
      if (m.annex && over(e, m.annex, 300)) { const v = s === "n" || s === "s", a = v ? "x0" : "y0", b = v ? "x1" : "y1", t1 = m.annex[a] - 400 - e[a], t2 = e[b] - m.annex[b] - 400; if (Math.max(t1, t2) < 3000) continue; if (t1 >= t2) e[b] = Math.round(m.annex[a] - 400); else e[a] = Math.round(m.annex[b] + 400); if (over(e, m.annex)) continue; }
      if (doere.some((d) => d !== have && d.slags !== "have" && over(felt(d, d.bredde + 400, 1500), e)) || (m.site?.udhuse || []).some((u) => u.pts?.length > 2 && over({ x0: Math.min(...u.pts.map((p) => p[0])), x1: Math.max(...u.pts.map((p) => p[0])), y0: Math.min(...u.pts.map((p) => p[1])), y1: Math.max(...u.pts.map((p) => p[1])) }, e))) continue;
      m = r.m; nyt.push(e); lagt = true; break; } void lagt;
  }
  // Indkørsel fra porten ud mod vejen, ellers fra carporten (kortet), ellers to p-pladser ved siden af stien
  if (!har("indkoersel")) { const mat = valg.indkoersel || "sten"; if (port) laeg("indkoersel", port.side, mat, felt(port, port.bredde + 700, Math.min(tilKant(port), 14000))); else if ((m.site?.udhuse || []).some((u) => /garage|carport/i.test(u.type || "") && u.pts?.length > 2)) { const r = addSiteElement(m, "indkoersel", { mat }); if (!r.fejl) { m = r.m; r.el.auto = true; nyt.push(r.el); } } else if (hoved) { const [nx] = RET[hoved.side], dyb = Math.min(tilKant(hoved), 14000), b = 5000, dir = [1, -1].map((s) => ({ s, plads: nx ? (s > 0 ? U.y1 - hoved.y : hoved.y - U.y0) : s > 0 ? U.x1 - hoved.x : hoved.x - U.x0 })).sort((p, q) => q.plads - p.plads)[0].s, d = nx ? { ...hoved, y: hoved.y + dir * (700 + 300 + b / 2) } : { ...hoved, x: hoved.x + dir * (700 + 300 + b / 2) }, f = felt(d, b, dyb), yder = Math.min(5500, dyb - 1500); if (yder >= 4500) { if (hoved.side === "s") f.y1 = f.y0 + yder; if (hoved.side === "n") f.y0 = f.y1 - yder; if (hoved.side === "e") f.x0 = f.x1 - yder; if (hoved.side === "w") f.x1 = f.x0 + yder; laeg("indkoersel", hoved.side, mat, f); } } }
  if (!har("sti") && hoved && hoved.slags === "hoved") laeg("sti", hoved.side, valg.sti || "fliser", felt(hoved, 1400, Math.min(tilKant(hoved), 14000)));
  // Planter: træer med god plads til huset, belægning og hinanden. Hæk i skel, hvor grunden kendes
  const E = siteParts(m), r = lod(Math.round(hb.x1 - hb.x0 + hb.y1 * 3)), traeer = [], P = m.site?.grundPts, udh = (m.site?.udhuse || []).filter((u) => u.pts?.length > 2).map((u) => ({ x0: Math.min(...u.pts.map((p) => p[0])), x1: Math.max(...u.pts.map((p) => p[0])), y0: Math.min(...u.pts.map((p) => p[1])), y1: Math.max(...u.pts.map((p) => p[1])) })), antal = valg.traeer ?? 5;
  for (let i = 0; i < 500 && traeer.length < antal; i++) { const d = 3200 + Math.round(r() * 5) * 400, x = U.x0 + d / 2 + r() * (U.x1 - U.x0 - d), y = U.y0 + d / 2 + r() * (U.y1 - U.y0 - d), q = { x0: x - d / 2, x1: x + d / 2, y0: y - d / 2, y1: y + d / 2 }; if (over(q, hb, 1200) || (m.annex && over(q, m.annex, 1200)) || [...E, ...udh].some((e) => over(q, e, 500)) || traeer.some((t) => Math.hypot(t.x - x, t.y - y) < (t.d + d) / 2 + 900) || (P?.length > 2 && ![[q.x0, q.y0], [q.x1, q.y0], [q.x1, q.y1], [q.x0, q.y1]].every(([a, b]) => indeni(P, a, b)))) continue; traeer.push({ x: Math.round(x), y: Math.round(y), d, h: Math.round(d * 1.35 + 900), navn: TRAEER[Math.floor(r() * TRAEER.length)] }); }
  m.site = { ...(m.site || {}), have: { traeer, haek: !!plotBox(m), bede: valg.bede !== false } };
  const t = nyt.map((e) => { const q = siteParts({ site: { elementer: [e] } })[0]; return q ? `${q.navn.toLowerCase()} i ${q.belaegning.toLowerCase()} (${String(q.areal).replace(".", ",")} m²)` : ""; }).filter(Boolean);
  return { m, nyt, tekst: `Udearealerne er tegnet${t.length ? `: ${t.join(", ")}` : ""}, bede langs huset og ${traeer.length} træer.${U.antaget ? " Skellet kendes ikke, så haven er vist i et antaget udsnit." : ""}` };
}
/** Er huset ændret, så haven ikke passer mere, tegnes Jarvis' egne udearealer om. */
export function foelgHuset(foer, efter) {
  if (!efter?.site?.have || efter === foer) return efter; const sig = (m) => JSON.stringify((m.walls || []).filter((w) => w.type !== "int").map((w) => [w.x1, w.y1, w.x2, w.y2, (w.openings || []).filter((o) => o.type === "door" || (o.sill || 0) < 200).map((o) => [o.pos, o.width])]));
  if (sig(foer) === sig(efter)) return efter; const r = lavUdearealer(efter, { traeer: efter.site.have.traeer?.length || 5, bede: efter.site.have.bede }); return r.m || efter;
}
/** Skift materiale på det, der ligger på grunden. → { m, tekst } eller { fejl }. */
export function skiftUdemat(m, type, mat) {
  const M = UDEMAT[mat]; if (!M) return { fejl: `Det materiale kender jeg ikke. Vælg ${Object.values(UDEMAT).map((q) => q.navn.toLowerCase()).join(", ")}.` }; if (!M.til.includes(type)) return { fejl: `${M.navn} bruges ikke til ${type === "indkoersel" ? "en indkørsel" : type === "sti" ? "en sti" : "en terrasse"}.` };
  const E = m.site?.elementer || []; if (!E.some((e) => e.type === type)) return { fejl: `Der er ingen ${type === "indkoersel" ? "indkørsel" : type} på tegningen endnu.` }; const n = JSON.parse(JSON.stringify(m)); for (const e of n.site.elementer) if (e.type === type) e.mat = mat; return { m: n, tekst: `${{ terrasse: "Terrassen", indkoersel: "Indkørslen", sti: "Stien" }[type]} er nu i ${M.navn.toLowerCase()}.` };
}
export const fjernUdearealer = (m) => { const n = JSON.parse(JSON.stringify(m)); if (n.site) { delete n.site.have; n.site.elementer = []; } return n; };

/** Alt om huset samlet til tegningerne: { have, dele, bede, traeer, haek: [[a, b]], ramme }. have = false, når udearealerne ikke er tegnet. */
export function udeplan(m) {
  const H = m?.site?.have; if (!H || !m.walls?.length) return { have: false, dele: siteParts(m), bede: [], traeer: [], haek: [] };
  const dele = siteParts(m), D = yderdoere(m), hb = houseBox(m), t = 600, optaget = [...dele, ...(m.site.udhuse || []).filter((u) => u.pts?.length > 2).map((u) => ({ x0: Math.min(...u.pts.map((p) => p[0])), x1: Math.max(...u.pts.map((p) => p[0])), y0: Math.min(...u.pts.map((p) => p[1])), y1: Math.max(...u.pts.map((p) => p[1])) })), ...D.map((d) => { const [nx, ny] = RET[d.side], b = d.bredde / 2 + 300; return nx ? { x0: Math.min(d.x, d.x + nx * 2000), x1: Math.max(d.x, d.x + nx * 2000), y0: d.y - b, y1: d.y + b } : { y0: Math.min(d.y, d.y + ny * 2000), y1: Math.max(d.y, d.y + ny * 2000), x0: d.x - b, x1: d.x + b }; }),
    ...m.walls.filter((w) => w.type !== "int").map((w) => { const h = (w.thickness || 300) / 2 + t; return { x0: Math.min(w.x1, w.x2) - h, x1: Math.max(w.x1, w.x2) + h, y0: Math.min(w.y1, w.y2) - h, y1: Math.max(w.y1, w.y2) + h }; })];
  // Skel med hæk, undtagen dér hvor indkørsel og sti går ud
  const P = m.site.grundPts || [], haek = []; if (H.haek && P.length > 2) P.forEach((a, i) => { const b = P[(i + 1) % P.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.round(L / 500)); let fra = null; for (let k = 0; k <= n; k++) { const p = [a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n], fri = k < n && !dele.some((e) => e.type !== "terrasse" && p[0] > e.x0 - 500 && p[0] < e.x1 + 500 && p[1] > e.y0 - 500 && p[1] < e.y1 + 500); if (fri && !fra) fra = p; if (!fri && fra) { haek.push([fra, p]); fra = null; } } });
  let B = []; if (H.bede !== false) try { B = bede(m, optaget).felter; } catch {}
  const f = D.find((d) => d.slags === "port")?.side || D.find((d) => d.slags === "hoved")?.side || "s"; void hb; return { have: true, dele, bede: B, traeer: H.traeer || [], haek, ramme: udsnit(m, f), doere: D };
}

// ---------------- Tegninger ----------------
/** Et træ set oppefra: krone med uregelmæssig kant, grene og skygge. */
export function traeSVG(t, Y, lw = 20) {
  const n = 22, r = t.d / 2, P = Array.from({ length: n }, (_, i) => { const v = (i * 2 * Math.PI) / n, q = r * (0.9 + 0.1 * Math.sin(i * 2.7 + t.x) + (i % 2 ? 0.04 : -0.05)); return [t.x + Math.cos(v) * q, Y(t.y) + Math.sin(v) * q]; }), d = `M${P.map((p) => p.map((v) => v.toFixed(0)).join(" ")).join("L")}Z`;
  return `<g class="ude-trae"><path d="${d}" transform="translate(${(r * 0.32).toFixed(0)} ${(-r * 0.32).toFixed(0)})" fill="#2c3a22" fill-opacity=".2"/><path d="${d}" fill="#7f9f5b" fill-opacity=".62" stroke="#46602f" stroke-width="${lw}"/>${[0, 1, 2, 3, 4, 5, 6].map((i) => { const v = (i * 2 * Math.PI) / 7 + t.x; return `<path d="M${t.x} ${Y(t.y)}L${(t.x + Math.cos(v) * r * 0.72).toFixed(0)} ${(Y(t.y) + Math.sin(v) * r * 0.72).toFixed(0)}" stroke="#46602f" stroke-opacity=".55" stroke-width="${lw * 0.6}"/>`; }).join("")}<circle cx="${t.x}" cy="${Y(t.y)}" r="${lw * 4}" fill="#5b4632"/></g>`;
}
/** Bede set oppefra: jord med planter i grupper. */
export function bedSVG(b, Y, lw = 20) {
  const r = lod(Math.round(b.x0 + b.y1)), A = ((b.x1 - b.x0) * (b.y1 - b.y0)) / 1e6, F = ["#8a7bb0", "#7f9f5b", "#5e7d3e", "#a8b77c"]; let s = `<rect x="${b.x0}" y="${Y(b.y1)}" width="${b.x1 - b.x0}" height="${b.y1 - b.y0}" fill="#d9cdb6" stroke="#8a7a5c" stroke-width="${lw * 0.6}"/>`;
  for (let i = 0; i < Math.min(60, A * 6); i++) s += `<circle cx="${(b.x0 + 120 + r() * (b.x1 - b.x0 - 240)).toFixed(0)}" cy="${(Y(b.y1) + 120 + r() * (b.y1 - b.y0 - 240)).toFixed(0)}" r="${(90 + r() * 130).toFixed(0)}" fill="${F[Math.floor(r() * 4)]}" fill-opacity=".75"/>`; return `<g class="ude-bed">${s}</g>`;
}
/** Havemøbler på terrassen (bord og fire stole) i plan. */
export function moebelSVG(e, Y, lw = 20) { const b = havebord(e); if (!b) return ""; const v = b.langs, w = v ? 1800 : 900, h = v ? 900 : 1800, S = [[-0.45, -1], [0.45, -1], [-0.45, 1], [0.45, 1]].map(([a, c]) => (v ? [b.x + a * 1000, b.y + c * 760] : [b.x + c * 760, b.y + a * 1000])); return `<g class="ude-bord" fill="#fff" stroke="#4a4640" stroke-width="${lw * 0.6}">${S.map(([x, y]) => `<rect x="${x - 230}" y="${Y(y) - 230}" width="460" height="460" rx="60"/>`).join("")}<rect x="${b.x - w / 2}" y="${Y(b.y) - h / 2}" width="${w}" height="${h}" rx="40"/></g>`; }
/** Hvor havebordet står: midt på terrassens yderste halvdel, hvis der er plads. */
export function havebord(e) { const w = e.x1 - e.x0, d = e.y1 - e.y0; if (e.type !== "terrasse" || Math.min(w, d) < 2800 || Math.max(w, d) < 3600) return null; const k = { s: [0, -1], n: [0, 1], e: [1, 0], w: [-1, 0] }[e.side] || [0, -1]; return { x: Math.round((e.x0 + e.x1) / 2 + (k[0] ? k[0] * (w / 2 - 1500) : -w * 0.25)), y: Math.round((e.y0 + e.y1) / 2 + (k[1] ? k[1] * (d / 2 - 1500) : -d * 0.25)), langs: !k[0] }; }

/** Et træ set forfra til facader: stamme og krone. u = vandret, z = op (tegnes med Y). */
export function traeOpstalt(u, t, z0, Y, { svag = false } = {}) {
  const h = t.h, r = t.d / 2, n = 26, c = z0 + h - r * 0.95, P = Array.from({ length: n }, (_, i) => { const v = (i * 2 * Math.PI) / n, q = 0.92 + 0.08 * Math.sin(i * 3.1 + t.x) + (i % 2 ? 0.04 : -0.04); return [u + Math.cos(v) * r * q, Y(c + Math.sin(v) * r * 0.98 * q)].map((k) => k.toFixed(0)).join(" "); });
  return `<g class="ude-trae" opacity="${svag ? 0.5 : 0.9}"><path d="M${u - 90} ${Y(z0)}L${u - 45} ${Y(c)}H${u + 45}L${u + 90} ${Y(z0)}Z" fill="#8b7a66" stroke="#5b4b3a" stroke-width="8"/><path d="M${P.join("L")}Z" fill="#a9c08c" fill-opacity=".8" stroke="#5f7a45" stroke-width="12"/>${[-0.5, 0, 0.5].map((k) => `<path d="M${u} ${Y(c - r * 0.7)}L${(u + k * r).toFixed(0)} ${Y(c + r * 0.45)}" stroke="#5f7a45" stroke-opacity=".6" stroke-width="10"/>`).join("")}</g>`;
}
/** En person på 1,75 m, så man kan se husets størrelse. */
export const personSVG = (u, z0, Y) => `<g class="ude-person" fill="#5a6068" fill-opacity=".8"><circle cx="${u}" cy="${Y(z0 + 1635)}" r="105"/><path d="M${u - 190} ${Y(z0 + 1440)}Q${u} ${Y(z0 + 1560)} ${u + 190} ${Y(z0 + 1440)}L${u + 165} ${Y(z0 + 850)}H${u + 105}L${u + 125} ${Y(z0)}H${u + 25}L${u} ${Y(z0 + 720)}L${u - 45} ${Y(z0)}H${u - 145}L${u - 105} ${Y(z0 + 850)}H${u - 165}Z"/></g>`;
/** Havebord og fire stole som kasser [x0, y0, z0, x1, y1, z1] i mm. z = 0 er husets gulv; terrassen ligger 2 cm under. */
export function havemoebler(b) {
  const L = b.langs, ud = [], k = (a0, c0, z0, a1, c1, z1) => ud.push(L ? [b.x + a0, b.y + c0, z0 - 20, b.x + a1, b.y + c1, z1 - 20] : [b.x + c0, b.y + a0, z0 - 20, b.x + c1, b.y + a1, z1 - 20]);
  for (let i = 0; i < 6; i++) k(-900, -450 + i * 151, 715, 900, -450 + i * 151 + 143, 740); for (const a of [-800, 730]) for (const c of [-380, 310]) k(a, c, 1, a + 70, c + 70, 714);
  for (const a of [-450, 450]) for (const s of [-1, 1]) { const c = s * 760; k(a - 225, c - 225, 420, a + 225, c + 225, 450); for (const p of [-1, 1]) for (const q of [-1, 1]) k(a + p * 200 - 20, c + q * 200 - 20, 1, a + p * 200 + 20, c + q * 200 + 20, 419); const r = c + s * 205; k(a - 225, Math.min(r, r + s * 20), 451, a + 225, Math.max(r, r + s * 20), 850); }
  return ud;
}
