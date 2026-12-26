// Tegningstjek: find og ret de fejl, der sniger sig ind i en tegning (som fejlfindingen i de store CAD-programmer):
import { friLoop, harSkraa } from "./fri-form.js";
// vægge uden længde, dobbelte vægge, hjørner der ikke mødes, næsten-lige vægge, åbninger uden for væggen eller oven i
// hinanden – og en ændringslog, der viser hvad der er sket mellem to versioner. Rene funktioner.

const len = (w) => Math.hypot(w.x2 - w.x1, w.y2 - w.y1);
const clone = (m) => JSON.parse(JSON.stringify(m));
const horiz = (w) => Math.abs(w.y2 - w.y1) <= Math.abs(w.x2 - w.x1);

/** Gennemgå tegningen. Returnerer { issues: [{ kode, tekst, kan_rettes }], model (rettet kopi), rettet (antal) }. */
export function auditModel(m0) {
  const m = clone(m0), issues = [], add = (kode, tekst, fix = true) => issues.push({ kode, tekst, kan_rettes: fix });
  m.walls ||= [];
  // 1) vægge uden længde
  const n0 = m.walls.length; m.walls = m.walls.filter((w) => len(w) >= 50); if (n0 - m.walls.length) add("nul", `${n0 - m.walls.length} væg(ge) uden længde er fjernet`);
  // 2) næsten vandrette/lodrette vægge rettes helt op (under 2°)
  let lige = 0;
  for (const w of m.walls) { const dx = Math.abs(w.x2 - w.x1), dy = Math.abs(w.y2 - w.y1), L = len(w); if (dy && dx && dy / L < 0.035) { const y = Math.round((w.y1 + w.y2) / 2); w.y1 = w.y2 = y; lige++; } else if (dx && dy && dx / L < 0.035) { const x = Math.round((w.x1 + w.x2) / 2); w.x1 = w.x2 = x; lige++; } }
  if (lige) add("skaev", `${lige} væg(ge) var en anelse skæve og er rettet op`);
  // 3) hjørner der næsten mødes (under 15 cm) samles
  const pts = m.walls.flatMap((w, i) => [[w.x1, w.y1, i, 1], [w.x2, w.y2, i, 2]]); let snap = 0;
  for (let a = 0; a < pts.length; a++) for (let b = a + 1; b < pts.length; b++) {
    const d = Math.hypot(pts[a][0] - pts[b][0], pts[a][1] - pts[b][1]); if (d < 1 || d > 150 || pts[a][2] === pts[b][2]) continue;
    const w = m.walls[pts[b][2]], k = pts[b][3]; w["x" + k] = pts[a][0]; w["y" + k] = pts[a][1]; pts[b][0] = pts[a][0]; pts[b][1] = pts[a][1]; snap++;
  }
  if (snap) add("hjoerne", `${snap} hjørne(r) mødtes ikke helt og er samlet`);
  // 4) dobbelte vægge (samme linje, overlapper) – den korteste fjernes
  let dob = 0; const dead = new Set();
  for (let a = 0; a < m.walls.length; a++) for (let b = a + 1; b < m.walls.length; b++) {
    if (dead.has(a) || dead.has(b)) continue; const A = m.walls[a], B = m.walls[b]; if (horiz(A) !== horiz(B)) continue;
    const h = horiz(A), ca = h ? (A.y1 + A.y2) / 2 : (A.x1 + A.x2) / 2, cb = h ? (B.y1 + B.y2) / 2 : (B.x1 + B.x2) / 2; if (Math.abs(ca - cb) > 60) continue;
    const [a0, a1] = (h ? [A.x1, A.x2] : [A.y1, A.y2]).sort((p, q) => p - q), [b0, b1] = (h ? [B.x1, B.x2] : [B.y1, B.y2]).sort((p, q) => p - q), ov = Math.min(a1, b1) - Math.max(a0, b0);
    if (ov > 0.9 * Math.min(a1 - a0, b1 - b0) && ov > 200) { const kill = a1 - a0 >= b1 - b0 ? b : a, keep = kill === a ? b : a; if ((m.walls[kill].openings || []).length && !(m.walls[keep].openings || []).length) continue; dead.add(kill); dob++; }
  }
  if (dob) { m.walls = m.walls.filter((_, i) => !dead.has(i)); add("dobbelt", `${dob} dobbelt(e) væg(ge) oven i hinanden er fjernet`); }
  // 5) åbninger
  let ude = 0, over = 0, hoej = 0; const H = m.wallHeight || 2600;
  for (const w of m.walls) {
    const L = len(w); w.openings = (w.openings || []).filter((o) => { if (o.width > L - 100) { ude++; return false; } return true; });
    for (const o of w.openings) { const p = Math.max(o.width / 2 + 50, Math.min(L - o.width / 2 - 50, o.pos)); if (Math.abs(p - o.pos) > 1) { o.pos = Math.round(p); ude++; } if ((o.sill || 0) + o.height > H) { o.height = Math.max(300, H - (o.sill || 0)); hoej++; } }
    w.openings.sort((a, b) => a.pos - b.pos);
    for (let i = 1; i < w.openings.length; i++) { const a = w.openings[i - 1], b = w.openings[i]; if (b.pos - b.width / 2 < a.pos + a.width / 2 + 20) { const drop = a.type === "door" && b.type !== "door" ? i : b.width <= a.width ? i : i - 1; w.openings.splice(drop, 1); over++; i--; } }
  }
  if (ude) add("aabning_ude", `${ude} åbning(er) lå helt eller delvist uden for væggen og er flyttet ind eller fjernet`);
  if (over) add("aabning_overlap", `${over} åbning(er) lå oven i en anden og er fjernet`);
  if (hoej) add("aabning_hoej", `${hoej} åbning(er) var højere end væggen og er afkortet`);
  // 6) ting der ikke kan rettes automatisk
  const ext = m.walls.filter((w) => w.type !== "int");
  if (ext.length >= 3) { const cnt = new Map(); for (const w of ext) for (const [x, y] of [[w.x1, w.y1], [w.x2, w.y2]]) { const k = `${Math.round(x / 20)},${Math.round(y / 20)}`; cnt.set(k, (cnt.get(k) || 0) + 1); } const aabne = [...cnt.values()].filter((v) => v === 1).length; if (aabne) add("aaben", `Ydervæggene er ikke lukket hele vejen rundt (${aabne} løse ender) – tag, areal og facader kan blive forkerte`, false); }
  if (ext.length && !ext.some((w) => (w.openings || []).some((o) => o.type === "door"))) add("ingen_doer", "Huset har ingen yderdør", false);
  const skraa = harSkraa(m) && !friLoop(m) && m.walls.filter((w) => Math.abs(w.x2 - w.x1) > 5 && Math.abs(w.y2 - w.y1) > 5).length; if (skraa) add("skraa", `${skraa} skrå væg(ge), men ydervæggene danner ikke et lukket omrids – tag og gulv kan ikke regnes, før hjørnerne mødes`, false);
  const rettet = issues.filter((i) => i.kan_rettes).length;
  return { issues, model: m, rettet, ok: !issues.length };
}

/** Kort nøgle-opsummering af en model – til ændringsloggen. */
export function modelFacts(m) {
  const ws = m?.walls || [], ext = ws.filter((w) => w.type !== "int"), ops = ws.flatMap((w) => w.openings || []);
  const xs = ext.flatMap((w) => [w.x1, w.x2]), ys = ext.flatMap((w) => [w.y1, w.y2]);
  return { ydre: ext.length, indre: ws.length - ext.length, vinduer: ops.filter((o) => o.type !== "door").length, doere: ops.filter((o) => o.type === "door").length, moebler: (m?.items || []).length,
    bredde: xs.length ? Math.round((Math.max(...xs) - Math.min(...xs)) / 100) / 10 : 0, dybde: ys.length ? Math.round((Math.max(...ys) - Math.min(...ys)) / 100) / 10 : 0,
    vaegm: Math.round(ws.reduce((q, w) => q + len(w), 0) / 100) / 10, tag: `${m?.roof?.type || "flat"} ${m?.roof?.pitch ?? ""}°`, mur: m?.wallHeight || 0, tilbyg: m?.annex ? 1 : 0, rum: (m?.labels || []).length };
}
/** Hvad er ændret fra a til b? Liste af korte sætninger. */
export function diffFacts(a, b) {
  const out = [], n = (k, ental, flertal) => { const d = b[k] - a[k]; if (d) out.push(`${d > 0 ? "+" : "−"}${Math.abs(d)} ${Math.abs(d) === 1 ? ental : flertal}`); };
  n("ydre", "ydervæg", "ydervægge"); n("indre", "indervæg", "indervægge"); n("vinduer", "vindue", "vinduer"); n("doere", "dør", "døre"); n("rum", "rum", "rum"); n("moebler", "stk. inventar", "stk. inventar");
  if (a.bredde !== b.bredde || a.dybde !== b.dybde) out.push(`ydermål ${String(a.bredde).replace(".", ",")} × ${String(a.dybde).replace(".", ",")} → ${String(b.bredde).replace(".", ",")} × ${String(b.dybde).replace(".", ",")} m`);
  else if (Math.abs(a.vaegm - b.vaegm) >= 0.2) out.push("vægge flyttet");
  if (a.tag !== b.tag) out.push(`tag ${a.tag} → ${b.tag}`); if (a.mur !== b.mur) out.push(`murhøjde ${a.mur} → ${b.mur} mm`);
  if (a.tilbyg !== b.tilbyg) out.push(b.tilbyg ? "tilbygning tilføjet" : "tilbygning fjernet");
  return out;
}
/** Gem en version, hvis tegningen er ændret siden sidst. hist = [{ t, f (facts), m (model) }], nyeste først, højst max. */
export function pushVersion(hist, m, now = Date.now(), max = 10) {
  const h = hist || [], f = modelFacts(m); if (!(m?.walls || []).length) return h;
  const last = h[0]; if (last && !diffFacts(last.f, f).length) return h;
  if (last && now - last.t < 120000) return [{ t: now, f, m, aendret: diffFacts((h[1] || last).f, f) }, ...h.slice(1)].slice(0, max); // samme arbejdsgang: erstat den seneste
  return [{ t: now, f, m, aendret: last ? diffFacts(last.f, f) : ["første version"] }, ...h].slice(0, max);
}
