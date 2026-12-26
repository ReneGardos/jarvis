// Lav et rum af et felt, man har markeret cirka: kanterne retter sig ind efter husets vægge, der sættes vægge, dør og evt. vindue, rummet får navn, og det møbleres.
// Rene funktioner – testes i node.
import { validateModel } from "./cad.js";
import { klem, lodret, vandret, tyk, rumI, udfyld, heleRummet, gulvI, tilpasFelt } from "./omraade.js";

/** Rumtyper: min = mindste side og areal; vaeg = lukket rum; vindue = skal have dagslys; ind = opstillinger, der prøves i rækkefølge. */
export const RUM = [
  { id: "stue", navn: "Stue", kat: "Stue og salon", side: 3000, areal: 14, vaeg: false, vindue: true, ind: ["s-stor", "s-hjtv", "s-sofa", "s-hjoerne", "s-chaise"] },
  { id: "sove", navn: "Soveværelse", kat: "Soveværelse", side: 2600, areal: 9, vaeg: true, vindue: true, ind: ["r-master", "r-seng"] },
  { id: "vaer", navn: "Værelse", kat: "Soveværelse", side: 2300, areal: 7, vaeg: true, vindue: true, ind: ["r-barn", "r-seng", "o-bord"] },
  { id: "koek", navn: "Køkken", kat: "Køkken", side: 1800, areal: 6, vaeg: false, vindue: true, ind: ["k-vinkel-oe", "k-hoej-oe", "k-oe", "k-vinkel", "k-hoej", "k-lige"] },
  { id: "alrum", navn: "Køkken-alrum", kat: "Køkken", side: 3000, areal: 18, vaeg: false, vindue: true, ind: ["k-spis", "k-oe", "k-vinkel"] },
  { id: "spis", navn: "Spisestue", kat: "Spiseplads", side: 2300, areal: 7, vaeg: false, vindue: true, ind: ["b-bord"] },
  { id: "bad", navn: "Bad", kat: "Bad", side: 1600, areal: 4, vaeg: true, ind: ["w-kar", "w-lille", "w-smal", "w-wc", "w-vask"] },
  { id: "wc", navn: "Wc", kat: "Bad", side: 1000, areal: 1.5, vaeg: true, ind: ["w-wc", "w-vask"] },
  { id: "kontor", navn: "Kontor", kat: "Kontor", side: 2000, areal: 5, vaeg: true, vindue: true, ind: ["o-reol", "o-to", "o-bord"] },
  { id: "bryg", navn: "Bryggers", kat: "Skabe og reoler", side: 1700, areal: 4, vaeg: true, ind: ["c-bryg", "c-vaeg"] },
  { id: "walk", navn: "Walk-in", kat: "Skabe og reoler", side: 1500, areal: 3, vaeg: true, ind: ["c-walk", "c-skyde", "c-vaeg"] },
  { id: "entre", navn: "Entré", kat: "Skabe og reoler", side: 1500, areal: 3, vaeg: false, ind: ["c-entre", "c-vaeg"] },
  { id: "gang", navn: "Gang", kat: "Skabe og reoler", side: 1000, areal: 2, vaeg: true, ind: [] }];
const typ = (id) => RUM.find((r) => r.id === id), clone = (m) => JSON.parse(JSON.stringify(m)), m2 = (f) => ((f.x1 - f.x0) * (f.y1 - f.y0)) / 1e6;

/** Gæt, hvad feltet skal være: det, huset mangler, og som passer til størrelsen. */
export function gaetRum(m, f) { const a = m2(f), s = Math.min(f.x1 - f.x0, f.y1 - f.y0), har = (re) => (m.labels || []).some((l) => re.test(l.text || ""));
  if (a >= 14 && s >= 3000 && !har(/stue|ophold/i)) return "stue"; if (a >= 9 && a < 14 && s >= 2600 && !har(/sove/i)) return "sove"; if (a >= 7 && s >= 1800 && !har(/køkken|alrum/i)) return a >= 20 ? "alrum" : "koek"; if (a >= 9 && s >= 2600 && !har(/sove/i)) return "sove"; if (a <= 9 && a >= 3 && s >= 1500 && !har(/bad/i)) return "bad";
  if (a < 3) return har(/\bwc|toilet/i) ? "walk" : "wc"; if (s < 1500) return "gang"; if (a < 5) return har(/bryggers/i) ? "walk" : "bryg"; return a >= 7 && s >= 2300 ? "vaer" : "kontor"; }

/** Parallelle vægge: { k (midterlinje), a, b, t, i } */
const linjer = (m, lod) => (m.walls || []).map((w, i) => ({ w, i })).filter(({ w }) => !w.floor && (lod ? lodret(w) : vandret(w))).map(({ w, i }) => ({ i, k: lod ? (w.x1 + w.x2) / 2 : (w.y1 + w.y2) / 2, a: Math.min(lod ? w.y1 : w.x1, lod ? w.y2 : w.x2), b: Math.max(lod ? w.y1 : w.x1, lod ? w.y2 : w.x2), t: tyk(w), w }));
const spring = (v, n) => Math.round(v / n) * n;

/**
 * Ret et cirka-felt ind. → { x0, y0, x1, y1 } i vægmidter + ude (feltet ligger uden for huset). Kanter griber fat i husets vægge (op til 60 cm, eller når der kun ville
 * blive en smal sprække tilbage), derefter i linjer fra andre vægge (30 cm). Er feltet for lille til rumtypen, vokser det. En ny væg havner aldrig midt i en dør eller et vindue.
 */
export function retInd(m, f0, id, luk = true, slaek = 700) {
  const R = typ(id), f = { x0: Math.min(f0.x0, f0.x1), x1: Math.max(f0.x0, f0.x1), y0: Math.min(f0.y0, f0.y1), y1: Math.max(f0.y0, f0.y1) }, c = [(f.x0 + f.x1) / 2, (f.y0 + f.y1) / 2];
  let q = heleRummet(m, c); if (!q) { let s = 0; for (const r of rumI(m)) for (const b of r.rects?.length ? r.rects : [r.bbox]) { const w = Math.min(f.x1, b.x1) - Math.max(f.x0, b.x0), h = Math.min(f.y1, b.y1) - Math.max(f.y0, b.y0); if (w > 0 && h > 0 && w * h > s && w * h > (f.x1 - f.x0) * (f.y1 - f.y0) * 0.3) { s = w * h; q = b; } } }
  const ud = { ...f, ude: !q };
  for (const lod of [true, false, true, false]) { const [lo, hi, p, r] = lod ? ["x0", "x1", "y0", "y1"] : ["y0", "y1", "x0", "x1"], L = linjer(m, lod);
    // Nærmeste væg til hver side, set fra feltets midte (den skal stå ud for en god del af feltet)
    const mid = (Math.max(ud[lo], q ? q[lo] : -1e9) + Math.min(ud[hi], q ? q[hi] : 1e9)) / 2, krav = Math.min(1200, (ud[r] - ud[p]) * 0.35), mur = (ret) => { const v = L.filter((l) => (ret > 0 ? l.k < mid : l.k > mid) && Math.min(l.b, ud[r]) - Math.max(l.a, ud[p]) > krav).map((l) => l.k); return v.length ? (ret > 0 ? Math.max(...v) : Math.min(...v)) : ret > 0 ? ud[lo] : ud[hi]; };
    if (q) { const A = mur(1), B = mur(-1); ud[lo] = klem(ud[lo], A, B); ud[hi] = klem(ud[hi], A, B); let gA = ud[lo] - A < 900, gB = B - ud[hi] < 900; if (gA) ud[lo] = A; if (gB) ud[hi] = B;
      const mindst = R.side + 150; if (ud[hi] - ud[lo] < mindst) { if (gB && !gA) ud[lo] = Math.max(A, ud[hi] - mindst); else ud[hi] = Math.min(B, ud[lo] + mindst); if (ud[hi] - ud[lo] < mindst) ud[lo] = Math.max(A, ud[hi] - mindst); if (ud[lo] - A < 900) ud[lo] = A; if (B - ud[hi] < 900) ud[hi] = B; gA = ud[lo] === A; gB = ud[hi] === B; }
      for (const [k, laast, ret] of [[lo, gA, 1], [hi, gB, -1]]) { if (laast) continue; const l = L.filter((v) => Math.abs(v.k - ud[k]) <= 300 && v.k > A + 850 && v.k < B - 850).sort((a, b) => Math.abs(a.k - ud[k]) - Math.abs(b.k - ud[k]))[0]; let v = l ? l.k : spring(ud[k], 50);
        // Ingen ny væg midt i en dør eller et vindue: ryk den til siden – helst så rummet bliver større
        const hul = !luk ? [] : linjer(m, !lod).filter((w) => [ud[p], ud[r]].some((e) => Math.abs(w.k - e) < 60)).flatMap(({ w }) => { const len = Math.hypot(w.x2 - w.x1, w.y2 - w.y1) || 1, u = (lod ? w.x2 - w.x1 : w.y2 - w.y1) / len, o0 = lod ? w.x1 : w.y1; return (w.openings || []).map((o) => { const s = o0 + u * o.pos; return [s - o.width / 2 - 120, s + o.width / 2 + 120, o.type === "door"]; }); });
        for (let n = 0; n < 4; n++) { const h = hul.find(([a, b]) => v > a && v < b); if (!h) break; const stoerre = ret > 0 ? h[0] : h[1], mindre = ret > 0 ? h[1] : h[0]; if (h[2] && Math.abs(mindre - (k === lo ? ud[hi] : ud[lo])) >= mindst) { v = mindre; continue; }   /* naborummets dør skal ikke ende inde i det nye rum */ v = Math.abs(stoerre - v) <= Math.abs(mindre - v) + slaek && stoerre > A + 850 && stoerre < B - 850 ? stoerre : mindre; }
        ud[k] = Math.round(v); } }
    else { const mindst = R.side + 300; if (ud[hi] - ud[lo] < mindst) ud[hi] = ud[lo] + mindst; for (const k of [lo, hi]) { const l = L.filter((v) => Math.abs(v.k - ud[k]) <= 700 && Math.min(v.b, ud[r]) - Math.max(v.a, ud[p]) > -600).sort((a, b) => Math.abs(a.k - ud[k]) - Math.abs(b.k - ud[k]))[0]; ud[k] = l ? l.k : spring(ud[k], 50); } } }
  return { x0: ud.x0, y0: ud.y0, x1: ud.x1, y1: ud.y1, ude: ud.ude };
}

const nytNavn = (m, navn, uden = null) => { const har = new Set((m.labels || []).filter((l) => l !== uden).map((l) => String(l.text || "").trim().toLowerCase())); if (!har.has(navn.toLowerCase())) return navn; for (let n = 2; ; n++) if (!har.has(`${navn} ${n}`.toLowerCase())) return `${navn} ${n}`; };
const midt = (q) => [(q.x0 + q.x1) / 2, (q.y0 + q.y1) / 2], iRum = (r, [x, y]) => (r.rects?.length ? r.rects : [r.bbox]).some((q) => x > q.x0 - 45 && x < q.x1 + 45 && y > q.y0 - 45 && y < q.y1 + 45), rumVed = (R, p) => R.find((r) => iRum(r, p)) || null;
const punkt = (w, pos) => { const L = Math.hypot(w.x2 - w.x1, w.y2 - w.y1) || 1; return [w.x1 + ((w.x2 - w.x1) / L) * pos, w.y1 + ((w.y2 - w.y1) / L) * pos]; };
/** Hvilke rum ligger der på hver side af væggen dér? */
const sider = (R, w, pos) => { const p = punkt(w, pos), d = tyk(w) / 2 + 160, n = lodret(w) ? [d, 0] : [0, d]; return [rumVed(R, [p[0] + n[0], p[1] + n[1]]), rumVed(R, [p[0] - n[0], p[1] - n[1]])]; };
const ledig = (w, pos, b) => { const L = Math.hypot(w.x2 - w.x1, w.y2 - w.y1); return pos - b / 2 >= 120 && pos + b / 2 <= L - 120 && !(w.openings || []).some((o) => Math.abs(o.pos - pos) < (o.width + b) / 2 + 80); };

const PRIVAT = /bad|wc|toilet|sove|værelse|walk|kontor/i;
/** Sæt en dør, så rummet omkring p kan nås: helst ud til en gang eller entré, så til resten af det rum, det blev taget fra. */
function saetDoer(m, p, kunHvisIngen = false) { const R = rumI({ ...m, walls: [...m.walls] }), her = rumVed(R, p); if (!her) return false; const bud = [];
  const nabo = (w, pos) => { const [a, b] = sider(R, w, pos); return a === her && b !== her ? { andet: b } : b === her && a !== her ? { andet: a } : null; };
  for (const w of m.walls) { if (w.floor || (!lodret(w) && !vandret(w))) continue; const L = Math.hypot(w.x2 - w.x1, w.y2 - w.y1); for (const o of w.openings || []) if (o.type === "door" && nabo(w, o.pos) && (kunHvisIngen || (nabo(w, o.pos).andet && !PRIVAT.test(nabo(w, o.pos).andet.name)))) return false;
    for (let pos = 570; pos <= L - 570; pos += 50) { const n = nabo(w, pos); if (!n?.andet || !ledig(w, pos, 900) || ![-480, 480].every((d) => nabo(w, pos + d)?.andet === n.andet)) continue; const q = punkt(w, pos), hj = Math.min(...[pos - 450, L - 450 - pos]); bud.push({ w, pos, s: (/gang|entr|fordeling|hall/i.test(n.andet.name) ? 3000 : PRIVAT.test(n.andet.name) ? -2500 : 0) + (w.type === "int" ? 500 : 0) - Math.hypot(q[0] - p[0], q[1] - p[1]) * 0.02 - Math.abs(hj - 150) * 0.2 }); } }
  const b = bud.sort((x, y) => y.s - x.s)[0]; if (!b) return false; b.w.openings = [...(b.w.openings || []), { type: "door", pos: b.pos, width: 900, height: 2100, sill: 0, auto: true }].sort((x, y) => x.pos - y.pos); return true; }
/** Et vindue i ydervæggen, hvis rummet ingen har. Bredden følger gulvarealet. */
function saetVindue(m, p) { const R = rumI({ ...m, walls: [...m.walls] }), her = rumVed(R, p); if (!her) return false; const bud = [];
  for (const w of m.walls) { if (w.type === "int" || w.floor || (!lodret(w) && !vandret(w))) continue; const L = Math.hypot(w.x2 - w.x1, w.y2 - w.y1), ud = (pos) => { const [a, b] = sider(R, w, pos); return (a === her && !b) || (b === her && !a); };
    if ((w.openings || []).some((o) => o.type !== "door" && ud(o.pos))) return false; let fra = null; for (let pos = 100; pos <= L; pos += 100) { const ok = pos < L - 50 && ud(pos) && ledig(w, pos, 200); if (ok && fra == null) fra = pos; if (!ok && fra != null) { bud.push({ w, a: fra, b: pos - 100 }); fra = null; } } }
  const b = bud.sort((x, y) => y.b - y.a - (x.b - x.a))[0]; if (!b || b.b - b.a < 800) return false; const width = spring(klem((her.area || 10) * 100, 900, Math.min(2400, b.b - b.a - 300)), 100); b.w.openings = [...(b.w.openings || []), { type: "window", pos: Math.round((b.a + b.b) / 2), width, height: 1200, sill: 900, auto: true }].sort((x, y) => x.pos - y.pos); return true; }

/**
 * Lav rummet. → { m, tekst, navn, felt (gulvet, væg til væg), ids, vaegge, doer, vindue, areal } eller { fejl }.
 * vaegge: null = Jarvis vælger (soveværelse, bad … lukkes; stue og køkken må være åbne ind mod resten), true/false = brugerens valg. moebler: false = tomt rum.
 */
export function lavRum(m0, f, id, { slaek = 700, vaegge = null, moebler = true, udseende = "hvid", gid = "r" + Math.random().toString(36).slice(2, 7) } = {}) {
  const T = typ(id); if (!T) return { fejl: "Den slags rum findes ikke." }; const e = retInd(m0, f, id, vaegge ?? T.vaeg, slaek), m = clone(m0); m.walls ||= []; m.items ||= []; m.labels ||= [];
  if (e.x1 - e.x0 < 900 || e.y1 - e.y0 < 900) return { fejl: "Feltet er for lille til et rum." };
  const luk = e.ude || (vaegge ?? T.vaeg), type = e.ude ? "ext" : "int", t = m.walls.find((w) => (type === "int" ? w.type === "int" : w.type !== "int"))?.thickness || (type === "int" ? 108 : 350); let nye = 0;
  if (luk) for (const [lod, k, a, b] of [[true, e.x0, e.y0, e.y1], [true, e.x1, e.y0, e.y1], [false, e.y0, e.x0, e.x1], [false, e.y1, e.x0, e.x1]]) {
    // Kun de stykker, hvor der ikke står en væg i forvejen
    const har = linjer(m, lod).filter((l) => Math.abs(l.k - k) < 80 && l.b > a && l.a < b).sort((p, q) => p.a - q.a); let u = a; const nyt = (p, q) => { if (q - p < 200) return; m.walls.push({ x1: lod ? k : p, y1: lod ? p : k, x2: lod ? k : q, y2: lod ? q : k, thickness: t, type, openings: [] }); nye++; };
    for (const l of har) { if (l.a > u) nyt(u, l.a); u = Math.max(u, l.b); } if (u < b) nyt(u, b); }
  const p = midt(e), foer = heleRummet(m0, p), R0 = rumI(m0), gl = rumVed(R0, p);
  let R = rumI(m), her = rumVed(R, p); if (!her) return { fejl: "Rummet kan ikke lukkes dér. Træk feltet hen til husets vægge." };
  // Navnet: rummets gamle navn flyttes over i det, der er tilbage – eller skiftes ud, når hele rummet er valgt
  const gulv = luk || !foer ? { ...(gulvI(her) || her.bbox) } : { ...tilpasFelt(m, e, null, { greb: 100 }) }, heltRum = !luk && foer && m2(gulv) > (gl?.area || 1e9) * 0.85;
  for (const l of [...m.labels]) { if (!(l.x > gulv.x0 && l.x < gulv.x1 && l.y > gulv.y0 && l.y < gulv.y1)) continue; const rest = luk && gl ? R.filter((r) => r !== her && r.area > 1 && (r.rects?.length ? r.rects : [r.bbox]).some((q) => iRum(gl, midt(q)))).filter((r) => !m.labels.some((o) => o !== l && iRum(r, [o.x, o.y]))).sort((a, b) => b.area - a.area)[0] : null;
    const aaben = !luk && !heltRum && gl ? [[gulv.x0 - 700, l.y], [gulv.x1 + 700, l.y], [l.x, gulv.y0 - 700], [l.x, gulv.y1 + 700]].find((q) => iRum(gl, q)) : null;
    if (rest) { const q = [...(rest.rects?.length ? rest.rects : [rest.bbox])].sort((a, b) => m2(b) - m2(a))[0]; [l.x, l.y] = midt(q).map(Math.round); } else if (aaben && !new RegExp("^" + T.navn, "i").test(l.text || "")) [l.x, l.y] = aaben.map(Math.round); else m.labels.splice(m.labels.indexOf(l), 1); }
  const navn = nytNavn(m, T.navn), c = midt(gulv); m.labels.push({ x: Math.round(c[0]), y: Math.round(c[1]), text: navn });
  // Møbler, som en ny væg går igennem, tages væk
  if (nye) { const W = m.walls.slice(-nye).map((w) => { const h = tyk(w) / 2; return { x0: Math.min(w.x1, w.x2) - h, x1: Math.max(w.x1, w.x2) + h, y0: Math.min(w.y1, w.y2) - h, y1: Math.max(w.y1, w.y2) + h }; }); m.items = m.items.filter((i) => { const q = (i.rot || 0) % 180 === 90, w = (q ? i.d : i.w) / 2 || 300, d = (q ? i.w : i.d) / 2 || 300; return i.type === "trappe" || !W.some((k) => i.x - w < k.x1 - 20 && i.x + w > k.x0 + 20 && i.y - d < k.y1 - 20 && i.y + d > k.y0 + 20); }); }
  let doer = false, vindue = false;
  if (luk) { doer = saetDoer(m, p); // Ingen rum må blive lukket inde
    for (const r of rumI({ ...m, walls: [...m.walls] })) if (gl && (r.rects?.length ? r.rects : [r.bbox]).some((q) => iRum(gl, midt(q)))) { const q = midt([...(r.rects?.length ? r.rects : [r.bbox])].sort((a, b) => m2(b) - m2(a))[0]); if (Math.hypot(q[0] - p[0], q[1] - p[1]) > 300) saetDoer(m, q, true); } }
  if (T.vindue || e.ude) vindue = saetVindue(m, p);
  try { const v = validateModel(m); if (!v.ok) return { fejl: "Rummet kan ikke være dér. Prøv et lidt andet felt." }; } catch { return { fejl: "Rummet kan ikke være dér. Prøv et lidt andet felt." }; }
  let ud = m, ids = [], opst = ""; const V = T.ind.map((i) => udfyld(m, i, gulv, { udseende, gid })).filter((r) => !r.fejl), bed = V.find((r) => !r.udeladt) || V.sort((a, b) => a.udeladt - b.udeladt)[0]; if (moebler && bed) { ud = bed.m; ids = bed.ids; opst = bed.navn; }
  const areal = luk ? her.area : m2(gulv), a = `${areal.toFixed(1).replace(".", ",")} m²`; return { m: ud, navn, felt: gulv, ids, opst, vaegge: nye, doer, vindue, areal, ude: e.ude, tekst: `${navn} på ${a}${nye ? ` – ${nye === 1 ? "en væg" : nye + " vægge"}${doer ? ", dør" : ""}${vindue ? " og vindue" : ""} sat` : vindue ? " – vindue sat" : ""}${opst ? `, indrettet med: ${opst.toLowerCase()}` : ""}.` };
}
/** Den opstilling, Jarvis selv ville vælge i en kategori: den første fra rummets egen liste, der kan være der helt – ellers den, der passer bedst. */
export function bedste(forslag, kat) { const L = RUM.filter((r) => r.kat === kat).flatMap((r) => r.ind), F = forslag.filter((q) => q.passer); return L.map((id) => F.find((q) => q.id === id && !q.udeladt)).find(Boolean) || F[0] || null; }
