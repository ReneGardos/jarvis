// Drej hele huset 90, 180 eller 270 grader om sit eget midtpunkt: vægge, rum, møbler, etager, tag og det, der ligger på grunden.
// Grunden og nordpilen bliver, hvor de er. Haven, Jarvis selv har lagt, tegnes på ny, så terrasse og indkørsel passer til den nye retning.
import { lavUdearealer, yderdoere } from "./udeareal.js";
import { skelDistances } from "./cad-plan.js";

const SIDER = ["n", "w", "s", "e"], klon = (x) => JSON.parse(JSON.stringify(x));
/** Hvordan huset er vendt i forhold til skabelonen: spejlet nord-syd (s), derefter drejet k · 90°. Huse fra før mærket kendes på plan.vendt. */
export const retningAf = (m) => m.meta?.retning || { k: 0, s: m.plan?.vendt ? 1 : 0 };
/** Hvorfor kan huset ikke drejes? Tom tekst = det kan det. */
export function kanDrejes(m) {
  if (!m?.walls?.length) return "Der er intet hus at dreje."; if (m.meta?.objekt) return "Kun huse kan drejes.";
  if (m.meta?.opfoert || m.meta?.eksisterende) return "Huset er bygget og kan ikke drejes."; if (m.annex) return "Fjern tilbygningen, før huset drejes.";
  if (m.detalje?.length || Object.values(m.levels || {}).some((l) => l?.detalje?.length || l?.floeje)) return "Der er tegnet frit på planen. De streger kan ikke drejes med."; if (m.site?.kloak) return "Der er tegnet kloak. Fjern kloakforslaget, før huset drejes."; return "";
}
/** grader mod uret set ovenfra. spejl: vend også planen om, så nord og syd bytter plads, mens øst og vest bliver. → { m, tekst } eller { fejl }. */
export function drejHus(m0, grader = 180, { spejl = false, om = null } = {}) {
  const k = ((Math.round(grader / 90) % 4) + 4) % 4, nej = om ? "" : kanDrejes(m0); if (nej) return { fejl: nej }; if (!k && !spejl) return { m: m0, tekst: "Huset er ikke drejet." };
  const m = klon(m0), X = m.walls.flatMap((w) => [w.x1, w.x2]), Y = m.walls.flatMap((w) => [w.y1, w.y2]), x0 = Math.min(...X), x1 = Math.max(...X), y0 = Math.min(...Y), y1 = Math.max(...Y), cx = om ? om[0] : (x0 + x1) / 2, cy = om ? om[1] : (y0 + y1) / 2;
  // Uden grund flyttes huset, så hjørnet igen ligger i samme punkt – så passer alle hele mål stadig
  const D = ([x, y]) => { let a = x - cx, b = y - cy; for (let i = 0; i < k; i++) [a, b] = [-b, a]; return [a + cx, (spejl ? -b : b) + cy]; }, fri = !om && !(m.site?.grundPts?.length > 2), h = [D([x0, y0]), D([x1, y1])], ox = fri ? x0 - Math.min(h[0][0], h[1][0]) : om ? 0 : Math.round(cx) - cx, oy = fri ? y0 - Math.min(h[0][1], h[1][1]) : om ? 0 : Math.round(cy) - cy;
  const T = (x, y) => D([x, y]).map((v, i) => { const q = v + (i ? oy : ox); return Math.round(q * 100) / 100; }), akse = (v) => (k % 2 ? (v === "x" ? "y" : v === "y" ? "x" : v) : v), side = (s) => { const i = SIDER.indexOf(String(s).toLowerCase()); if (i < 0) return s; let r = SIDER[(i + k) % 4]; if (spejl) r = { n: "s", s: "n" }[r] || r; return s === String(s).toUpperCase() ? r.toUpperCase() : r; };
  // Spejlet løber en væg den anden vej, så dørene stadig slår ind i det samme rum. En bue består af stykker i rækkefølge og vendes ikke
  const ind = ([a, b]) => { for (let i = 0; i < k; i++) [a, b] = [-b, a]; return [a || 0, (spejl ? -b : b) || 0]; }, bagfra = (O, L) => O.map((q) => ({ ...q, pos: Math.round((L - q.pos) * 100) / 100 })).reverse();
  const drej = (o) => { if (!o || typeof o !== "object") return; if (Array.isArray(o)) { o.forEach(drej); return; }
    if ("x2" in o && "y2" in o) { [o.x1, o.y1] = T(o.x1, o.y1); [o.x2, o.y2] = T(o.x2, o.y2); if (Array.isArray(o.openings)) { for (const q of o.openings) if (q.into) q.into = ind(q.into); if (spejl && !o.bue) { const L = Math.hypot(o.x2 - o.x1, o.y2 - o.y1); [o.x1, o.y1, o.x2, o.y2] = [o.x2, o.y2, o.x1, o.y1]; o.openings = bagfra(o.openings, L); } } } else if ("x0" in o && "y1" in o) { const a = T(o.x0, o.y0), b = T(o.x1, o.y1); o.x0 = Math.min(a[0], b[0]); o.x1 = Math.max(a[0], b[0]); o.y0 = Math.min(a[1], b[1]); o.y1 = Math.max(a[1], b[1]); } else if (Number.isFinite(o.x) && Number.isFinite(o.y)) { [o.x, o.y] = T(o.x, o.y); if ("type" in o) { const v = (o.rot || 0) + 90 * k; o.rot = (((spejl ? 180 - v : v) % 360) + 360) % 360; } }
    if (Array.isArray(o.pts) && Array.isArray(o.pts[0])) o.pts = o.pts.map((p) => T(p[0], p[1])); if (typeof o.side === "string") o.side = side(o.side); for (const a of ["axis", "ridgeAxis"]) if (o[a]) o[a] = akse(o[a]); if (o.orig) drej(o.orig); if (o.bbox) drej(o.bbox); if (o.rects) drej(o.rects); };
  drej(m.walls); drej(m.labels); drej(m.items); drej(m.roofParts); if (m.roof) { if (m.roof.ridgeAxis) m.roof.ridgeAxis = akse(m.roof.ridgeAxis); if (typeof m.roof.side === "string") m.roof.side = side(m.roof.side); } drej(m.meta?.rum); if (m.meta?.haveside) m.meta.haveside = side(m.meta.haveside); delete m.sections; delete m.noter;
  const Y0 = m.walls.filter((w) => w.type !== "int");
  for (const l of Object.values(m.levels || {})) { if (spejl && Array.isArray(l.ext)) l.ext = l.ext.map((O, i) => { const w = Y0[i]; return w && !w.bue && Array.isArray(O) ? bagfra(O, Math.hypot(w.x2 - w.x1, w.y2 - w.y1)) : O; }); drej(l.walls); drej(l.labels); drej(l.items); if (l.trappe) drej(l.trappe); }
  if (om) { if (m.annex) drej(m.annex); return { m }; }
  // Husk, hvordan huset er vendt i forhold til skabelonen (først spejlet, så drejet)
  { const g = retningAf(m), n = spejl ? { k: (4 - ((g.k + k) % 4)) % 4, s: 1 - g.s } : { k: (g.k + k) % 4, s: g.s }; m.meta = { ...(m.meta || {}) }; if (n.k || n.s || m.plan?.vendt) m.meta.retning = n; else delete m.meta.retning; if (!Object.keys(m.meta).length) delete m.meta; }
  if (m.site) { drej((m.site.elementer || []).filter((e) => !e.auto)); }
  let ud = m; if (m.site?.have) { const r = lavUdearealer(m, { traeer: m.site.have.traeer?.length || 5, bede: m.site.have.bede }); if (r.m) ud = r.m; }
  if (!fri) { const foer = skelDistances(m0)[0]?.d ?? 1e9, nu = skelDistances(ud)[0]?.d ?? 1e9, P = ud.site.grundPts, inde = (x, y) => { let c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const [a, b] = P[i], [p, q] = P[j]; if ((b > y) !== (q > y) && x < ((p - a) * (y - b)) / (q - b) + a) c = !c; } return c; }; if (!ud.walls.every((w) => inde(w.x1, w.y1) && inde(w.x2, w.y2))) return { fejl: "Huset ville komme ud over skellet, hvis det blev drejet her. Flyt det først." }; if (nu < 2500 && foer >= 2500) return { fejl: `Huset ville komme ${(nu / 1000).toFixed(1).replace(".", ",")} m fra skel. Der skal være mindst 2,5 m.` }; }
  return { m: ud, tekst: `Huset er ${spejl ? "spejlvendt, så nord og syd er byttet om" : `drejet ${k * 90}°`}.${m0.site?.have ? " Haven er tegnet om." : ""}` };
}

/** "drej huset 90 grader", "vend huset om", "spejlvend huset", "vend stuen mod syd" → { grader, spejl } | { mod } | null */
export function drejFraTekst(t) {
  const s = String(t).toLowerCase(); if (!/\b(?:huset|hele huset|stuen|terrassen|haven|bygningen)\b/.test(s) || !/^(?:\p{L}+ )?(?:drej|vend|roter|rotér|spejl)/u.test(s)) return null;
  const mod = s.match(/mod (syd|nord|øst|vest)/); if (mod) return { mod: { syd: "s", nord: "n", øst: "e", vest: "w" }[mod[1]] }; if (!/huset|bygningen/.test(s)) return null; if (/spejl/.test(s)) return { grader: 0, spejl: true };
  const g = s.match(/(\d+)\s*(?:°|grader)?/), v = g ? +g[1] : /kvart/.test(s) ? 90 : 180; return v % 90 ? null : { grader: /med uret|til højre/.test(s) && !/mod uret/.test(s) ? 360 - (v % 360) : v, spejl: false };
}
/** Vend huset, så stuens haveside peger mod n, s, e eller w. */
export function vendMod(m, mod) { const D = yderdoere(m).filter((d) => d.slags === "have").sort((a, b) => b.bredde - a.bredde)[0]; if (!D) return { fejl: "Huset har ingen havedør eller et stort vindue at vende efter." }; if (D.side === mod) return { m, tekst: "Havesiden vender allerede den vej." }; return drejHus(m, 90 * ((SIDER.indexOf(mod) - SIDER.indexOf(D.side) + 4) % 4)); }

const KOMPAS = { nord: "n", syd: "s", øst: "e", vest: "w" }, DANSK = { n: "nord", s: "syd", e: "øst", w: "vest" };
/**
 * Garage og 1. sal er skrevet til huse, der vender som skabelonerne. Er huset drejet, vendes det tilbage, ændringen laves, og det vendes igen.
 * f(m, vend) → { m, tekst } | { fejl }. vend("E") oversætter en side på tegningen til skabelonens side.
 */
export function iSkabelon(m, f) {
  const g = retningAf(m); if (!(g.k || g.s) || !m.walls?.length) return f(m, (s) => s);
  const X = m.walls.flatMap((w) => [w.x1, w.x2]), Y = m.walls.flatMap((w) => [w.y1, w.y2]), om = [Math.round((Math.min(...X) + Math.max(...X)) / 2), Math.round((Math.min(...Y) + Math.max(...Y)) / 2)], { site, detalje, sections, noter, ...rest } = m;
  // Tilbage: R(−k) og så spejling. Frem: spejling og så R(k), som er det samme som R(−k) og spejling, når huset er spejlet
  const til = drejHus(rest, -90 * g.k, { spejl: !!g.s, om }).m, frem = g.s ? -90 * g.k : 90 * g.k, side = (s, k, sp) => { const i = SIDER.indexOf(String(s).toLowerCase()); if (i < 0) return s; let q = SIDER[(i + k + 4) % 4]; if (sp) q = { n: "s", s: "n" }[q] || q; return s === String(s).toUpperCase() ? q.toUpperCase() : q; };
  til.meta = { ...(til.meta || {}), retning: { k: 0, s: 0 } };   // så et kald inde i ændringen ikke vender huset én gang til
  const r = f(til, (s) => side(s, -g.k, g.s)); if (!r?.m) return r; const u = drejHus(r.m, frem, { spejl: !!g.s, om }).m, k2 = ((frem / 90) % 4 + 4) % 4;
  return { ...r, m: { ...u, meta: { ...(u.meta || {}), retning: g }, ...(site ? { site } : {}), ...(detalje ? { detalje } : {}), ...(sections ? { sections } : {}), ...(noter ? { noter } : {}) }, ...(typeof r.tekst === "string" ? { tekst: r.tekst.replace(/(^|[^\p{L}])(nord|syd|øst|vest)(?!\p{L})/gu, (_, a, d) => a + DANSK[side(KOMPAS[d], k2, g.s)]) } : {}) };
}
