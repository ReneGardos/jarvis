// Vægtyper på tegningen: sæt en type på vægge, tegn med en type, forstå en væg beskrevet med ord, og lad Jarvis vælge typer ud fra rummene.
// Rene funktioner – hver ændring giver en ny tegning. Skærmen ligger i vaegtype-ui.js.
import { bounds, wallGeom } from "./cad.js";
import * as E from "./cad-edit.js";
import { layersOf, outwardSign, thicknessOf } from "./cad-build.js";
import { detectRooms } from "./cad-plan.js";
import { FACADES, facadeOf } from "./design.js";
import { godkendType, lagAf, lagU, lille, MAT, MATORDEN, typeAf, typeTal, typeTykkelse, TYPER, variant } from "./vaegtyper.js";

const clone = (x) => JSON.parse(JSON.stringify(x));
const vandret = (w) => Math.abs(w.y1 - w.y2) < 5, lodret = (w) => Math.abs(w.x1 - w.x2) < 5;
const naer = (a, b, t = 2) => Math.abs(a - b) <= t;

/** Husets fælles opbygning vist som en type (til vægge uden egen type). */
export function standardType(m, del) {
  const lag = layersOf(m.build, del); return { id: "", navn: del === "ext" ? "Husets ydervæg" : "Husets indervæg", gruppe: "Fælles", type: del, faelles: true, lagFaerdig: lag };
}
export function vaegensType(m, w) { return typeAf(m, w?.vt) || standardType(m, w?.type === "int" ? "int" : "ext"); }
/** Tal for en væg, uanset om den har egen type eller følger huset. */
export function tal(t) { if (!t.faelles) return typeTal(t); const L = t.lagFaerdig; return { tyk: thicknessOf(L), iso: L.filter((l) => l.kind === "insulation").reduce((s, l) => s + l.d, 0), U: lagU(L), krav: t.type === "ext" ? 0.3 : null, ok: t.type === "ext" ? lagU(L) <= 0.3 : null, kg: null, pris: null }; }
export const lag = (t) => (t.faelles ? t.lagFaerdig : lagAf(t));

function gemType(n, t) { if (TYPER[t.id] === t || TYPER[t.id] && !t.base && JSON.stringify(TYPER[t.id].lag) === JSON.stringify(t.lag)) return t.id; const id = t.id || "egen-" + Math.random().toString(36).slice(2, 8), i = (n.vtyper ||= []).findIndex((q) => q.id === id); if (i < 0) n.vtyper.push({ ...clone(t), id }); else n.vtyper[i] = { ...clone(t), id }; return id; }

/**
 * Sæt en type på væggene i ids. hold: "ude" (ydersiden bliver stående), "inde" eller "midte".
 * Ændres tykkelsen, flyttes væggens midte, og alt, der støder op til den, følger med – også skillevægge, der ender midt på den.
 */
export function saetType(m, ids, t, { hold = "midte" } = {}) {
  ids = [...new Set(ids)].filter((i) => m.walls?.[i]); if (!ids.length) throw new Error("Vælg en væg først.");
  if (m._level && ids.some((i) => m.walls[i].type !== "int")) throw new Error("Ydervæggene er fælles for alle etager. Ret dem i stueplanet.");
  const n = clone(m), id = t ? gemType(n, t) : null, gl = m.walls, ryk = new Map(); delete n._removed;
  for (const i of ids) {
    const w = n.walls[i], nyT = t ? typeTykkelse(t) : thicknessOf(layersOf(m.build, w.type === "int" ? "int" : "ext")), d = (nyT - (w.thickness || nyT)) / 2;
    if (id) w.vt = id; else delete w.vt; w.thickness = nyT;
    if (hold !== "midte" && w.type !== "int" && Math.abs(d) > 0.4 && (vandret(w) || lodret(w))) { const g = wallGeom(gl[i]), s = outwardSign(gl[i], m) * (hold === "ude" ? -1 : 1) * d; ryk.set(i, [g.nx * s, g.ny * s]); }
  }
  // En nabo på samme linje, som ikke ændres, ville blive skæv: så holdes midten på den væg
  let igen = true; while (igen) { igen = false; for (const i of [...ryk.keys()]) { const a = gl[i], v = lodret(a); const nabo = gl.some((b, k) => k !== i && (v ? lodret(b) && naer(a.x1, b.x1) : vandret(b) && naer(a.y1, b.y1)) && [[b.x1, b.y1], [b.x2, b.y2]].some(([x, y]) => (naer(x, a.x1) && naer(y, a.y1)) || (naer(x, a.x2) && naer(y, a.y2))) && (!ryk.has(k) || Math.hypot(ryk.get(k)[0] - ryk.get(i)[0], ryk.get(k)[1] - ryk.get(i)[1]) > 0.5)); if (nabo) { ryk.delete(i); igen = true; } } }
  if (ryk.size) n.walls.forEach((w, k) => {
    const flyt = (x, y) => { let dx = 0, dy = 0; if (ryk.has(k)) [dx, dy] = ryk.get(k); for (const [i, [rx, ry]] of ryk) { if (i === k) continue; const a = gl[i], v = lodret(a); if (v ? naer(x, a.x1) && y >= Math.min(a.y1, a.y2) - 2 && y <= Math.max(a.y1, a.y2) + 2 && !lodret(gl[k]) : naer(y, a.y1) && x >= Math.min(a.x1, a.x2) - 2 && x <= Math.max(a.x1, a.x2) + 2 && !vandret(gl[k])) { if (v) dx = rx; else dy = ry; } } return [dx, dy]; };
    const g = wallGeom(gl[k]), p = flyt(gl[k].x1, gl[k].y1), q = flyt(gl[k].x2, gl[k].y2), langs = p[0] * g.ux + p[1] * g.uy;
    w.x1 = E_r(w.x1 + p[0]); w.y1 = E_r(w.y1 + p[1]); w.x2 = E_r(w.x2 + q[0]); w.y2 = E_r(w.y2 + q[1]);
    if (Math.abs(langs) > 0.1) for (const o of w.openings || []) o.pos = E_r(o.pos - langs);   // døre og vinduer bliver, hvor de er
  });
  for (const [i, w] of n.walls.entries()) { let L; try { L = wallGeom(w).len; } catch { L = 0; } if (L < E.MIN_WALL) throw new Error(`Væg ${i + 1} ville blive for kort.`); if ((w.openings || []).some((o) => o.pos - o.width / 2 < -1 || o.pos + o.width / 2 > L + 1)) throw new Error(`Der er ikke plads til åbningen i væg ${i + 1} med den tykkelse.`); }
  return ryddet(n);
}
const E_r = (v) => Math.round(v * 1000) / 1000;
/** Fjern egne typer, som ingen væg bruger mere (øvre etager tæller med). */
function ryddet(n) { if (!n.vtyper) return n; const brugt = new Set([...(n.walls || []), ...Object.values(n.levels || {}).flatMap((l) => l?.walls || [])].map((w) => w.vt)); if (!n._level) n.vtyper = n.vtyper.filter((t) => brugt.has(t.id) || t.behold); if (!n.vtyper.length) delete n.vtyper; return n; }

/** Alle ydervægge (del = "ext") eller indervægge ("int"). Bliver husets standard for den del, så Design → Konstruktion kan overtage igen. */
export function saetAlle(m, del, t, o = {}) {
  const ids = (m.walls || []).flatMap((w, i) => ((w.type === "int") === (del === "int") && !w.naht && !w.facade ? [i] : [])); if (!ids.length) throw new Error(del === "int" ? "Der er ingen indervægge." : "Der er ingen ydervægge.");
  const n = saetType(m, ids, t, o); n.vstd = { ...(m.vstd || {}), [del]: t ? n.walls[ids[0]].vt : "" };
  // Hele huset får ny ydervæg: facaden i 3D, facadetegninger og fotobilleder skal være samme slags materiale
  if (del === "ext" && t) { const y = facadeFor(t), nu = facadeOf(n); if (y && FACADES[y].group !== nu.group) n.design = { ...(n.design || {}), facade: y }; }
  return n;
}
const yderst = (t) => (t.lag || []).find((l) => l.d >= 1 && MAT[l.mat].kind !== "air")?.mat;
/** Det facademateriale i Design, der svarer til væggens yderste lag. */
export const facadeFor = (t) => ({ tegl: "tegl_roed", bagtegl: "tegl_roed", kalksand: "puds_hvid", puds: "puds_hvid", traebeklaed: "trae_natur", tømmer: "trae_natur", clt: "trae_natur", fibercement: "fibercement", skifer: "skifer", stalplade: "zink" })[yderst(t)] || null;
/** Har væggen et andet facademateriale end resten af huset? Så skal den vises i sin egen farve. */
export const egenFacade = (m, w) => { const t = typeAf(m, w?.vt), f = t && facadeFor(t); return !!f && FACADES[f].group !== facadeOf(m).group; };
/** Skriver man en tykkelse på en væg med type, findes en passende isolering. Kan det ikke lade sig gøre, slipper væggen sin type. */
export function saetTykkelse(m, i, mm, o) { const w = m.walls[i], t = typeAf(m, w.vt); if (t?.lag.some((l) => l.ins)) try { return saetType(m, [i], variant(t, { tyk: Math.round(mm) }), o); } catch {} return E.updateWall(m, i, { thickness: Math.round(mm) }); }
/** Vend en indervæg, så dens "udvendige" side (fx uden fliser) vender den anden vej. */
export function vendVaeg(m, i) { const n = clone(m), w = n.walls[i]; if (w.vende) delete w.vende; else w.vende = true; return n; }
/** Ny type ud fra den valgte, med ét ændret sæt lag. Samme id, så alle vægge med typen følger med. */
export function retType(m, id, t) {
  const n = clone(m), ny = godkendType({ ...t, id }, t.type), ids = n.walls.flatMap((w, i) => (w.vt === id ? [i] : [])), T = typeTykkelse(ny); const i = (n.vtyper || []).findIndex((q) => q.id === id); if (i < 0) throw new Error("En færdig type kan ikke rettes. Lav en kopi først.");
  n.vtyper[i] = { ...ny, id }; for (const l of Object.values(n.levels || {})) for (const w of l?.walls || []) if (w.vt === id) w.thickness = T; return ids.length ? saetType(n, ids, n.vtyper[i], { hold: "midte" }) : n;
}

// ---------------- Tegn med en type ----------------
export function tegnVaeg(m, p0, p1, type, t, fri = false) { const n = E.addWall(m, p0, p1, type, t ? typeTykkelse(t) : undefined, fri); if (t) n.walls[n.walls.length - 1].vt = gemType(n, t); return n; }
/** Fire vægge. linje: hvad målene gælder – "midte", "ude" (udvendige mål) eller "inde" (indvendige mål). */
export function tegnFirkant(m, a, b, type, t, linje = "midte", tyk) {
  const T = t ? typeTykkelse(t) : tyk || (type === "int" ? 108 : 300), k = linje === "ude" ? -T / 2 : linje === "inde" ? T / 2 : 0; const x0 = Math.min(a[0], b[0]) - k, x1 = Math.max(a[0], b[0]) + k, y0 = Math.min(a[1], b[1]) - k, y1 = Math.max(a[1], b[1]) + k;
  const n = E.addRect(m, [x0, y0], [x1, y1], type, T); if (t) { const id = gemType(n, t); for (const w of n.walls.slice(-4)) w.vt = id; } return n;
}
/**
 * Ny væg tværs gennem et rum. fra: side, afstanden måles fra (n/s/e/w), mm: fri afstand fra den væg til den nye.
 * Går helt ud til væggene i begge ender.
 */
export function nyVaegIRum(m, r, { fra = "w", mm, type = null, doer = true, navn = "" } = {}) {
  const b = r.bbox, lod = fra === "w" || fra === "e", T = type ? typeTykkelse(type) : thicknessOf(layersOf(m.build, "int")), fri = lod ? b.x1 - b.x0 : b.y1 - b.y0; mm = Math.round(mm ?? (fri - T) / 2);
  if (mm < 500 || fri - mm - T < 500) throw new Error(`${r.navn || r.name} er ${Math.round(fri / 10)} cm på den led. Der skal være mindst 50 cm på begge sider af væggen.`);
  const c = E_r(fra === "w" ? b.x0 + mm + T / 2 : fra === "e" ? b.x1 - mm - T / 2 : fra === "s" ? b.y0 + mm + T / 2 : b.y1 - mm - T / 2);
  const ende = (op) => { const k = lod ? (op ? b.y1 : b.y0) : op ? b.x1 : b.x0; let bedst = null; for (const w of m.walls) { if (lod ? !vandret(w) : !lodret(w)) continue; const q = lod ? w.y1 : w.x1, lo = lod ? Math.min(w.x1, w.x2) : Math.min(w.y1, w.y2), hi = lod ? Math.max(w.x1, w.x2) : Math.max(w.y1, w.y2); if (c < lo - 5 || c > hi + 5) continue; const d = Math.abs(q - k); if (d < (w.thickness || 300) / 2 + 120 && (!bedst || d < bedst.d)) bedst = { d, q, w, pos: c }; } return bedst; };
  const A = ende(false), B = ende(true); if (!A || !B) throw new Error(`Jeg kan ikke finde en væg i begge ender i ${r.navn || r.name}. Tegn den i Plan i stedet.`);
  for (const x of [A, B]) { const g = wallGeom(x.w), pos = lod ? (c - x.w.x1) * g.ux : (c - x.w.y1) * g.uy; if ((x.w.openings || []).some((o) => Math.abs(o.pos - pos) < o.width / 2 + T / 2)) throw new Error("Væggen ville ramme midt i en dør eller et vindue. Vælg en anden afstand."); }
  const i = m.walls.length, p = lod ? [[c, A.q], [c, B.q]] : [[A.q, c], [B.q, c]]; let n = tegnVaeg(m, p[0], p[1], "int", type), note = "";
  const vaad = type?.vaad === 1 && /bad|toilet|wc|bryggers/i.test(navn); if (vaad) { const g = wallGeom(n.walls[i]), s = (lod ? g.nx : g.ny) * (fra === "w" || fra === "s" ? -1 : 1); if (s > 0) n.walls[i].vende = true; }   // den våde side ind mod det nye rum
  if (doer) { let ok = false; for (const f of [0.5, 0.3, 0.7, 0.2, 0.8]) try { n = E.addOpening(n, i, wallGeom(n.walls[i]).len * f, "door", { width: 900 }); ok = true; break; } catch {} if (!ok) note = " Der var ikke plads til en dør."; }
  if (navn) { const d = lod ? [fra === "w" ? b.x0 + mm / 2 : b.x1 - mm / 2, (b.y0 + b.y1) / 2] : [(b.x0 + b.x1) / 2, fra === "s" ? b.y0 + mm / 2 : b.y1 - mm / 2]; for (const l of n.labels || []) if (l.x > b.x0 && l.x < b.x1 && l.y > b.y0 && l.y < b.y1) { if (lod) l.x = fra === "w" ? (c + T / 2 + b.x1) / 2 : (b.x0 + c - T / 2) / 2; else l.y = fra === "s" ? (c + T / 2 + b.y1) / 2 : (b.y0 + c - T / 2) / 2; } n = E.addLabel(n, d, navn); }
  return { m: n, i, mm, note };
}

// ---------------- Jarvis vælger typer ud fra rummene ----------------
const VAAD = /\bbad|toilet|\bwc\b|bryggers|vaskerum|vådrum/i, SOVE = /værelse|soveværelse|sove|kammer|kontor|gæste/i, KOLD = /garage|carport|udhus|skur|depot(?!rum)/i;
/** Hvilke rum ligger på hver side af en væg? Flere punkter, for en lang væg kan dele flere rum. */
export function rumVedVaeg(rooms, w) {
  const g = wallGeom(w), a = (w.thickness || 100) / 2 + 160, ud = [new Set(), new Set()];
  for (const f of [0.08, 0.25, 0.5, 0.75, 0.92]) for (const [k, s] of [[0, 1], [1, -1]]) { const x = w.x1 + g.ux * g.len * f + g.nx * a * s, y = w.y1 + g.uy * g.len * f + g.ny * a * s, r = rooms.find((q) => (q.rects?.length ? q.rects : [q.bbox]).some((z) => x > z.x0 - 30 && x < z.x1 + 30 && y > z.y0 - 30 && y < z.y1 + 30)); if (r) ud[k].add(r.navn || r.name || "Rum"); }
  return ud.map((s) => [...s]);
}
/** Forslag til en type for hver indervæg, med begrundelse. Vægge med en type, man selv har valgt, røres ikke. */
export function foreslaa(m) {
  const rooms = detectRooms(m), ud = [];
  (m.walls || []).forEach((w, i) => {
    if (w.type !== "int" || w.vt || w.facade || w.naht) return; let s; try { s = rumVedVaeg(rooms, w); } catch { return; } const [A, B] = s; if (!A.length || !B.length) return;
    const h = (R, re) => R.some((x) => re.test(x)), navn = `${A.join("/")} og ${B.join("/")}`; let id = null, hvorfor = "", vende = false;
    if (h(A, KOLD) !== h(B, KOLD)) { id = "garage_skel"; hvorfor = `skiller bolig fra uopvarmet rum (${navn})`; }
    else if (w.baerende === "ja") { id = "letbeton100"; hvorfor = "er bærende"; if (h(A, VAAD) || h(B, VAAD)) { id = "vaadrum_tung"; vende = h(A, VAAD); hvorfor = "er bærende og mod vådrum"; } }
    else if (h(A, VAAD) && h(B, VAAD)) { id = "vaadrum2"; hvorfor = `vådrum på begge sider (${navn})`; }
    else if (h(A, VAAD) || h(B, VAAD)) { id = "vaadrum"; vende = h(A, VAAD); hvorfor = `vådrum mod ${vende ? B.join("/") : A.join("/")}`; }
    else if (h(A, SOVE) && h(B, SOVE)) { id = "let70d"; hvorfor = `dæmper lyd mellem ${navn}`; }
    if (id) ud.push({ i, id, vende, hvorfor });
  });
  return ud;
}
/** Udfør forslagene. Returnerer { m, tekst[] }. */
export function vaelgSelv(m) {
  const F = foreslaa(m); if (!F.length) return { m, tekst: [] }; let n = m; const grp = {};
  for (const f of F) { try { n = saetType(n, [f.i], TYPER[f.id], { hold: "midte" }); } catch { continue; } if (f.vende) n.walls[f.i].vende = true; (grp[f.id] ||= []).push(f); }
  return { m: n, tekst: Object.entries(grp).map(([id, l]) => `${l.length} ${l.length > 1 ? "vægge" : "væg"} → ${TYPER[id].navn}: ${[...new Set(l.map((f) => f.hvorfor))].slice(0, 3).join("; ")}`) };
}

// ---------------- Forstå en væg beskrevet med ord ----------------
const tal1 = (s) => Number(String(s).replace(",", "."));
// Det mest præcise ord skal vinde: "letbeton" før "beton", "træfiberisolering" før "isolering"
const matAf = (s) => { let b = null; for (const k of MATORDEN) { const r = MAT[k].ord.exec(s); if (r && (!b || r[0].length > b.n || (r[0].length === b.n && r.index < b.i))) b = { k, n: r[0].length, i: r.index }; } return b?.k || null; };
/** "108 tegl, 190 isolering, 100 letbeton" → lag udefra og ind. null, når der ikke er mindst to lag. */
export function lagFraTekst(tekst) {
  const lag = [], ukendt = [], dele = String(tekst).split(/(?<!\d),|,(?!\d)|[;+\n]|\s+og\s+|\s+samt\s+/i);
  for (const d of dele) {
    let mm = 0, trae = 0, r;
    if ((r = /(\d)\s*(?:x|×|\*|lag)\s*(\d{1,2}(?:[.,]\d)?)(?!\d)/i.exec(d)) && /gips|osb|finer|plade/i.test(d)) mm = +r[1] * tal1(r[2]);
    else if ((r = /4[5-8]\s*[x×]\s*(\d{2,3})/i.exec(d))) { mm = +r[1]; trae = 12; }
    else if ((r = /(\d+(?:[.,]\d+)?)\s*(mm|cm)?/i.exec(d))) mm = tal1(r[1]) * (/cm/i.test(r[2] || "") ? 10 : 1);
    if (!mm) continue; const skelet = /skelet|stolpe|regle|lægte/i.test(d), mat = matAf(d) || (skelet || trae ? "uld37" : null); if (!mat) { ukendt.push(d.trim()); continue; }
    lag.push({ mat, d: mm, ...((trae || skelet) && MAT[mat].kind === "insulation" ? { trae: 12 } : {}) });
  }
  return lag.length >= 2 ? { lag, ukendt } : null;
}
const ORD = [   // [ord, type for ydervæg, type for indervæg]
  [/lejlighedsskel/i, null, "lejlighed"], [/rækkehus/i, null, "raekkehus"], [/installationsvæg/i, null, "installation"], [/vådrum|badevæg|flisevæg/i, null, "vaadrum"], [/lydvæg|lyddæmp|lydisoler|støj/i, null, "lyd"], [/brandvæg|brandskel|ei\s*60/i, null, "let70d"],
  [/skydedør/i, null, "glat_skydedoer"], [/\bosb/i, null, "let_osb"], [/fibergips/i, null, "fibergips"], [/kælder/i, "kaelder", null], [/bjælkehus/i, "bjaelke", null], [/\bclt\b|massivtræ/i, "clt", null], [/sandwich/i, "sandwich", null], [/skifer/i, "skelet_skifer", null], [/fibercement|eternit/i, "skelet_cement", null],
  [/tegl\w*\s+(?:foran|på|med)\s+(?:træ)?skelet/i, "tegl_skelet", null], [/træskelet|trævæg|let ydervæg|skeletvæg|træfacade|træbeklæd/i, "skelet195", "let_bær"], [/hulmur/i, "hulmur", null], [/kalksandsten/i, null, "kalksand"], [/porebeton|gasbeton/i, "pore_puds", "pore100"], [/letbeton|\bleca/i, "letbeton_puds", "letbeton100"], [/helsten/i, null, "helsten"], [/halvsten|muret|murværk|teglvæg|mursten/i, "hulmur_tegl", "halvsten"],
  [/beton/i, "beton_puds", "beton150"], [/skurvæg/i, "skur", null], [/stålplade/i, "staal", null], [/pudset/i, "letbeton_puds", null], [/dobbelt\w*\s+(?:lag\s+)?gips|2\s*lag\s+gips/i, null, "let70d"], [/let(?:te)?\s+(?:skille|inder)?væg|gipsvæg|let gips/i, null, "let70"],
];
export const egetNavn = (lag) => "Egen væg · " + lag.map((l) => `${String(l.d).replace(".", ",")} ${lille(MAT[l.mat].navn).split(/[ ,(]/)[0]}`).slice(0, 4).join(" / ");
/** Find en type ud fra ord. del = "ext"/"int". → { t, tekst } eller null. nu = væggens type nu (til "mere isolering"). */
export function typeFraTekst(tekst, del = "ext", nu = null) {
  const s = String(tekst), L = lagFraTekst(s); if (L) { if (L.ukendt.length) throw new Error(`Jeg forstod ikke "${L.ukendt[0]}". Skriv tykkelse og materiale, fx "108 tegl".`); return godkendType({ navn: egetNavn(L.lag), lag: L.lag }, del); }
  let t = null; const navnet = Object.values(TYPER).filter((q) => q.type === del && s.toLowerCase().includes(q.navn.toLowerCase())).sort((a, b) => b.navn.length - a.navn.length)[0]; if (navnet) t = navnet;
  if (!t) for (const [re, y, i] of ORD) if (re.test(s)) { const id = del === "int" ? i : y; if (id) { t = TYPER[id]; break; } }
  const iso = /(\d{2,3})\s*(mm|cm)?\s*(?:tyk\s+)?(?:\w*isolering|mineraluld|stenuld|glasuld|batts|træfiber\w*|papiruld|pir\b|eps\b|hamp)/i.exec(s) || /(?:\w*isolering\w*|mineraluld|træfiber|papiruld)\s*(?:til|på|er|=|:)?\s*(\d{2,3})\s*(mm|cm)?/i.exec(s);
  const tyk = /(\d{2,3})\s*(mm|cm)\s*(?:tyk|bred|i alt)/i.exec(s) || /tykkelse\w*\s*(?:til|på|er|=|:)?\s*(\d{2,3})\s*(mm|cm)?/i.exec(s), v = (r) => (r ? +r[1] * (/cm/i.test(r[2] || "") ? 10 : 1) : 0), insMat = /træfiber/i.test(s) ? "traefiber" : /papiruld/i.test(s) ? "papiruld" : /\bpir\b/i.test(s) ? "pir" : /\beps\b/i.test(s) ? "eps" : /\bhamp/i.test(s) ? "hamp" : null;
  // "træskelet 245", "letbeton 150": tallet hører til det bærende lag
  const bar = !iso && !tyk && t ? /(?:skelet|letbeton|porebeton|beton|clt|kalksandsten)\w*\s*(?:på\s*)?(\d{2,3})(?!\s*(?:m\b|cm|°))/i.exec(s) || /(\d{2,3})\s*(?:mm\s*)?(?:træskelet|skelet|letbeton|porebeton|beton|clt)/i.exec(s) : null;
  const b = t || (iso || tyk || insMat ? nu : null); if (!b || !b.lag) return null; let ud = b;
  if (iso || insMat) ud = variant(b, { ...(iso ? { ins: v(iso) } : {}), ...(insMat ? { insMat } : {}) }); else if (tyk) ud = variant(b, { tyk: v(tyk) });
  else if (bar) { const k = b.lag.findIndex((l) => (l.trae && l.ins) || ["letbeton", "porebeton", "beton", "clt", "kalksand"].includes(l.mat)), d = +bar[1]; if (k >= 0 && d !== b.lag[k].d) ud = b.lag[k].ins ? variant(b, { ins: d }) : TYPER[Object.keys(TYPER).find((q) => TYPER[q].type === del && TYPER[q].gruppe === b.gruppe && TYPER[q].lag.length === b.lag.length && TYPER[q].lag.some((l) => l.mat === b.lag[k].mat && l.d === d))] || godkendType({ ...b, id: `${b.id}-${d}`, base: b.id, navn: `${b.navn.replace(/\s\d+$/, "")} ${d} mm`, gruppe: null, lag: b.lag.map((l, q) => (q === k ? { ...l, d } : l)) }, del); }
  return ud;
}

const SIDER = "nord|syd|øst|vest", TYPEORD = /vægtype|isolering|mineraluld|hulmur|skelet|letbeton|porebeton|beton|lydvæg|lyddæmp|vådrumsvæg|brandvæg|lejlighedsskel|sandwich|clt|massivtræ|gipsvæg|let væg|lette vægge|muret|halvsten|kalksandsten|installationsvæg|\d\s*(?:mm|cm)\s*tyk|træfacade|træbeklæd|bjælkehus/i;
/**
 * Læs en sætning om vægge uden AI. Returnerer ændringer til applyOps eller [].
 * "skift alle ydervægge til træskelet med 245 mm isolering" · "giv ydervæggene 250 mm isolering" · "gør væggen mellem værelse 1 og bad til vådrumsvæg"
 * "byg en lydvæg i stuen 3 m fra vest" · "vælg selv vægtyper". rum = rummenes navne, valgt = indeks på markerede vægge.
 */
export function vaegOps(tekst, { rum = [], valgt = [] } = {}) {
  const s = String(tekst || "").trim(); if (s.length < 5 || s.length > 300 || (/\?\s*$/.test(s) && !/^(?:kan|vil) du\b/i.test(s)) || /tagisolering|loftisolering|\bloft|gulv|\btag(?:et|isol)|terrændæk/i.test(s)) return [];
  if (/(?:vælg|find|sæt|giv)\s+(?:selv\s+)?(?:de\s+rigtige\s+|automatisk\s+)?vægtyper|vægtyper\s+(?:selv|automatisk)/i.test(s) && !/\d/.test(s)) return [{ op: "auto_vaegtyper" }];
  const low = s.toLowerCase(), navne = [...rum].sort((a, b) => b.length - a.length); let rest = low; const fundet = [];
  for (const n of navne) { const k = n.toLowerCase(), st = k.replace(/e$/, ""), re = new RegExp(`(^|[^a-zæøå])(${k.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")}|${st.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")})(?:et|en|n|t|s|ets|ens|erne)?(?![a-zæøå0-9])`), r = re.exec(rest); if (r) { fundet.push([r.index, n]); rest = rest.slice(0, r.index) + " ".repeat(r[0].length) + rest.slice(r.index + r[0].length); } } fundet.sort((a, b) => a[0] - b[0]); const R = fundet.map((f) => f[1]);
  const sd = new RegExp(`\\b(${SIDER})(?:væg|vendt|lige|en)?`, "i").exec(rest)?.[1];
  // Ny væg i et rum
  if (/^(?:kan du\s+|vil du\s+)?(?:byg|sæt|lav|tegn|opfør|indsæt|tilføj|del)\b/i.test(s) && R.length === 1 && /(?:\ben|\bny)\s+(?:ny\s+)?[a-zæøå ]*væg|^del\b[^,]*\bmed\b[^,]*væg/i.test(s)) {
    const a = /(\d+(?:[.,]\d+)?)\s*(m|cm|mm|meter)\s+(?:inde?\s+)?fra\s+(?:væggen\s+(?:mod|i)\s+)?(nord|syd|øst|vest)/i.exec(low); const retning = /nord\s*[-–]\s*syd|fra nord til syd/i.test(low) ? "nord-syd" : /øst\s*[-–]\s*vest|fra (?:øst til vest|vest til øst)/i.test(low) ? "øst-vest" : null;
    const op = { op: "ny_vaeg", rum: R[0], beskrivelse: s.replace(a?.[0] || "\0", "") }; if (a) { op.fra = a[3]; op.mm = Math.round(tal1(a[1]) * (a[2][0] === "m" && a[2] !== "mm" ? 1000 : a[2] === "cm" ? 10 : 1)); } else if (retning) op.retning = retning; else if (!TYPEORD.test(s)) return [];
    if (/uden dør|ingen dør/i.test(s)) op.doer = false; return [op];
  }
  if (!/væg|mur/i.test(s) || !/(^|\s)(skift|gør|giv|sæt|lav|ændr|ændre|udskift|isolér|isoler|efterisoler|brug|byg|vælg|skal)/i.test(s) || !(TYPEORD.test(s) || lagFraTekst(s))) return [];
  if (/\b(?:flyt|slet|fjern|mal)\b/i.test(s)) return [];
  const o = { op: "vaegtype", beskrivelse: s.slice(Math.max(0, (/\stil\s/i.exec(s)?.index ?? 0))) || s }; if (!TYPEORD.test(o.beskrivelse) && !lagFraTekst(o.beskrivelse)) o.beskrivelse = s;
  if (R.length >= 2 && /mellem/i.test(s)) o.mellem = R.slice(0, 2); else if (R.length) { o.rum = R[0]; if (sd) o.side = sd; if (/indervæg|skillevæg/i.test(s)) o.del = "int"; else if (/ydervæg|ydermur/i.test(s)) o.del = "ext"; }
  else if (valgt.length && !/\b(?:alle|ydervæggene|indervæggene|skillevæggene)\b/i.test(s)) o.vaegge = [...valgt];
  else if (/ydervæg|ydermur|facademur/i.test(s)) { o.del = "ext"; if (sd) o.side = sd; } else if (/indervæg|skillevæg/i.test(s)) o.del = "int"; else return [];
  return [o];
}
export const lignerVaeg = (tekst, rum) => { try { return vaegOps(tekst, { rum }).length > 0; } catch { return false; } };

/** Til AI'en: hvilke vægtyper og materialer findes der? Kort, så det kan være i beskeden. */
export const vaegPrompt = () => `{"op":"vaegtype","del":"ext|int","rum":"Bad","side":"nord","mellem":["Bad","Gang"],"type":"skelet245","isolering":245}   // skift opbygning på vægge. Brug KUN de felter, der passer: "del" = alle yder- eller indervægge, "rum" (evt. med "side"), eller "mellem". I stedet for "type" kan du selv sammensætte væggen udefra og ind: "lag":[{"mat":"tegl","mm":108},{"mat":"uld34","mm":190},{"mat":"letbeton","mm":100}]
{"op":"ny_vaeg","rum":"Stue","fra":"vest","mm":3000,"type":"lyd","doer":true,"navn":"Kontor"}   // ny væg tværs gennem rummet, mm fra væggen i den side. "navn" = det nye rum på den side
{"op":"auto_vaegtyper"}   // vælg selv passende vægtyper efter rummene
Ydervægge: ${Object.values(TYPER).filter((t) => t.type === "ext").map((t) => `${t.id} (${t.navn})`).join(", ")}
Indervægge: ${Object.values(TYPER).filter((t) => t.type === "int").map((t) => `${t.id} (${t.navn})`).join(", ")}
Materialer til "lag": ${MATORDEN.join(", ")}`;

/** Udfør en vægændring fra tekst eller AI. H = hjælpere fra cad-ops.js. Returnerer { m, tekst }. */
export function udfoerVaeg(m, op, H) {
  const k = op.op.replace(/_/g, ""), navnS = { n: "nord", s: "syd", e: "øst", w: "vest" };
  if (k === "autovaegtyper") { const r = vaelgSelv(m); if (!r.tekst.length) throw new Error("Jeg fandt ingen indervægge, der trænger til en anden type. Vægge, du selv har valgt type til, rører jeg ikke."); return { m: r.m, tekst: `Vægtyper valgt efter rummene:\n${r.tekst.map((t) => "  · " + t).join("\n")}` }; }
  const find = (del, nu) => { let t = null; if (Array.isArray(op.lag) && op.lag.length) t = godkendType({ navn: op.navn && k !== "nyvaeg" ? op.navn : "Egen væg · " + op.lag.slice(0, 4).map((l) => l.mm ?? l.d).join(" / "), lag: op.lag }, del); else if (op.type && typeAf(m, op.type)) t = typeAf(m, op.type); else if (op.beskrivelse || op.type) t = typeFraTekst(`${op.type || ""} ${op.beskrivelse || ""}`, del, nu); else if (op.isolering) t = nu; if (t && op.isolering && t.lag?.find((l) => l.ins)?.d !== +op.isolering) t = variant(t, { ins: +op.isolering }); return t; };
  if (k === "nyvaeg") {
    const r = H.need(op.rum), b = r.bbox; let fra = H.sideOf(op.fra); if (!fra) { const lod = op.retning ? /nord/i.test(op.retning) : b.x1 - b.x0 >= b.y1 - b.y0; fra = lod ? "w" : "s"; } let t = find("int", null); if (t && t.type !== "int") throw new Error(`${t.navn} er en ydervæg. Vælg en indervæg.`);
    const q = nyVaegIRum(m, r, { fra, mm: op.fra && op.mm ? +op.mm : undefined, type: t, doer: op.doer !== false, navn: op.navn || "" });
    return { m: q.m, tekst: `${t?.navn || "Indervæg"} bygget i ${r.navn}, ${(q.mm / 1000).toFixed(2).replace(".", ",")} m fra ${navnS[fra]}${op.doer === false ? "" : q.note ? "" : ", med dør"}.${q.note}` };
  }
  let ids = [], hvor = "";
  if (Array.isArray(op.vaegge) && op.vaegge.length) { ids = op.vaegge.filter((i) => m.walls[i]); hvor = ids.length > 1 ? `${ids.length} valgte vægge` : "Den valgte væg"; }
  else if (Array.isArray(op.mellem) && op.mellem.length === 2) { const a = H.need(op.mellem[0]), b = H.need(op.mellem[1]); for (const s of ["n", "s", "e", "w"]) for (const { w, i } of H.wallsOnSide(m, a, s)) if (["n", "s", "e", "w"].some((z) => z === { n: "s", s: "n", e: "w", w: "e" }[s] && H.wallsOnSide(m, b, z).some((q) => q.i === i)) && w.type === "int") ids.push(i); if (!ids.length) throw new Error(`${a.navn} og ${b.navn} deler ikke en væg.`); hvor = `Væggen mellem ${a.navn} og ${b.navn}`; }
  else if (op.rum) { const r = H.need(op.rum), s = H.sideOf(op.side); for (const z of s ? [s] : ["n", "s", "e", "w"]) for (const { w, i } of H.wallsOnSide(m, r, z)) if (!op.del || (w.type === "int") === (op.del === "int")) ids.push(i); ids = [...new Set(ids)]; if (!s && !op.del && find("int", null)?.type === "int") ids = ids.filter((i) => m.walls[i].type === "int"); if (!ids.length) throw new Error(`Jeg fandt ingen væg at ændre i ${r.navn}.`); hvor = `${r.navn}: ${s ? "væggen mod " + navnS[s] : `${ids.length} vægge`}`; }
  else if (op.del) { const s = H.sideOf(op.side); ids = m.walls.flatMap((w, i) => ((w.type === "int") === (op.del === "int") && !w.naht && !w.facade ? [i] : [])); if (s) { const b = bounds(m); ids = ids.filter((i) => { const w = m.walls[i]; return s === "n" ? vandret(w) && naer(w.y1, b.maxY, 400) : s === "s" ? vandret(w) && naer(w.y1, b.minY, 400) : s === "e" ? lodret(w) && naer(w.x1, b.maxX, 400) : lodret(w) && naer(w.x1, b.minX, 400); }); } if (!ids.length) throw new Error("Jeg fandt ingen vægge at ændre."); hvor = `${s ? "" : "Alle "}${op.del === "int" ? "indervægge" : "ydervægge"}${s ? " mod " + navnS[s] : ""}`; hvor = hvor[0].toUpperCase() + hvor.slice(1); }
  else throw new Error("Hvilke vægge? Sig fx alle ydervægge, eller væggen mellem to rum.");
  // Yder- og indervægge kan ikke have samme type. Hver del får sin egen, og det, der ikke passer, siges
  let n = m, brugt = [], fejl = ""; const nuAf = (i, del) => { const t = typeAf(m, m.walls[i].vt); if (t) return t; const b = m.build?.[del], f = { ext: { hulmur: "hulmur", traeskelet: "skelet195", betonsandwich: "sandwich", clt: "clt", letbeton: "letbeton_puds", skurvaeg: "skur" }, int: { let: "let70", vaadrum: "vaadrum", letbetonv: "letbeton100", murvaeg: "halvsten" } }[del][b || (del === "ext" ? "hulmur" : "let")]; return TYPER[f] || null; };
  for (const del of ["ext", "int"]) { const I = ids.filter((i) => (m.walls[i].type === "int") === (del === "int")); if (!I.length) continue; let t; try { t = find(del, nuAf(I[0], del)); } catch (e) { fejl = e.message; continue; } if (!t) continue; if (t.type !== del) { fejl = `${t.navn} er en ${t.type === "int" ? "indervæg" : "ydervæg"} og kan ikke bruges her.`; continue; } n = op.del && !op.side && !op.rum ? saetAlle(n, del, t, { hold: del === "ext" ? "ude" : "midte" }) : saetType(n, I, t, { hold: del === "ext" ? "ude" : "midte" }); if (del === "int" && t.vaad === 1) vendMod(n, I, op.rum ? H.need(op.rum).navn : null); brugt.push(t); }
  if (!brugt.length) throw new Error(fejl || forkert(op, ids, m) || "Hvilken væg skal det være? Sig fx \"træskelet med 245 mm isolering\" eller \"108 tegl, 190 isolering, 100 letbeton\".");
  const q = typeTal(brugt[0]); return { m: n, tekst: `${hvor}: ${brugt.map((t) => t.navn).join(" / ")} (${q.tyk} mm${brugt[0].type === "ext" ? `, U ${String(q.U.toFixed(2)).replace(".", ",")}${q.ok ? "" : ` – over BR18's mindstekrav på ${String(q.krav.toFixed(2)).replace(".", ",")}`}` : ""}).` };
}
/** Passer beskrivelsen kun til den anden slags væg, siges det. */
function forkert(op, ids, m) { const del = m.walls[ids[0]]?.type === "int" ? "ext" : "int"; let t = null; try { t = typeFraTekst(`${op.type || ""} ${op.beskrivelse || ""}`, del, null); } catch {} return t ? `${t.navn} er en ${del === "ext" ? "ydervæg" : "indervæg"} og kan ikke bruges her.` : ""; }
/** Den våde side af en vådrumsvæg skal vende ind mod vådrummet. */
function vendMod(n, ids, navn) { let R; try { R = detectRooms(n); } catch { return; } for (const i of ids) { const w = n.walls[i], [A, B] = rumVedVaeg(R, w), er = (L) => L.some((x) => VAAD.test(x) || (navn && x === navn)); if (er(A) && !er(B)) w.vende = true; else if (er(B)) delete w.vende; } }

// ---------------- Oversigt, mærker og tegning ----------------
/** Alle vægtyper i tegningen med mærke (Y1, I1 …), antal, længde, areal, U. Også husets fælles vægge. */
export function oversigt(m) {
  const G = new Map(), H = m.wallHeight || 2600; const tilfoej = (w, i, hoved) => { if (w.naht || w.facade) return; let g; try { g = wallGeom(w); } catch { return; } const del = w.type === "int" ? "int" : "ext", key = `${del}:${typeAf(m, w.vt) ? w.vt : ""}`; if (!G.has(key)) G.set(key, { key, del, id: typeAf(m, w.vt) ? w.vt : "", t: vaegensType(m, w), antal: 0, laengde: 0, areal: 0, vaegge: [] }); const r = G.get(key); r.antal++; r.laengde += g.len / 1000; r.areal += (g.len * (w.h || H)) / 1e6 - (w.openings || []).reduce((s, o) => s + (o.width * o.height) / 1e6, 0); if (hoved) r.vaegge.push(i); };
  (m.walls || []).forEach((w, i) => tilfoej(w, i, true)); if (!m._level) for (const l of Object.values(m.levels || {})) (l?.walls || []).forEach((w, i) => tilfoej(w, i, false));
  const nr = { ext: 0, int: 0 }; return [...G.values()].sort((a, b) => (a.del === b.del ? b.laengde - a.laengde : a.del === "ext" ? -1 : 1)).map((r) => ({ ...r, kode: `${r.del === "ext" ? "Y" : "I"}${++nr[r.del]}`, ...tal(r.t), laengde: Math.round(r.laengde * 10) / 10, areal: Math.round(r.areal * 10) / 10 }));
}
/** Mærker til planen: ét pr. væg, midt på det længste hele stykke. */
export function maerker(m) {
  const O = oversigt(m), k = new Map(O.map((r) => [r.key, r.kode])); return (m.walls || []).flatMap((w, i) => { if (w.naht || w.facade) return []; let g; try { g = wallGeom(w); } catch { return []; } if (g.len < 900) return []; let fra = 0, b = [0, 0]; for (const o of [...(w.openings || [])].sort((p, q) => p.pos - q.pos)) { if (o.pos - o.width / 2 - fra > b[1] - b[0]) b = [fra, o.pos - o.width / 2]; fra = o.pos + o.width / 2; } if (g.len - fra > b[1] - b[0]) b = [fra, g.len]; const d = (b[0] + b[1]) / 2; return [{ i, x: w.x1 + g.ux * d, y: w.y1 + g.uy * d, kode: k.get(`${w.type === "int" ? "int" : "ext"}:${typeAf(m, w.vt) ? w.vt : ""}`) }]; });
}
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const farve = (l) => MAT[l.mat]?.farve || { masonry: "#a9553f", concrete: "#c9c7bf", insulation: "#f4d97a", board: "#f3f3f1", wood: "#dcbd8c", clad: "#b98a55", membrane: "#3c78b4", air: "#ffffff", tile: "#9c4a36" }[l.kind] || "#ddd";
/** Lagene i rigtigt forhold: et vandret snit i væggen, ydersiden til venstre. bredde/hoejde i brugerens enheder. */
export function snitGruppe(L, x, y, W, H, sw = 0.6) {
  const tot = L.reduce((s, l) => s + l.d, 0) || 1; let px = x, ud = "", linjer = "";
  for (const l of L) {
    const w = (l.d / tot) * W, b = Math.max(w, sw); ud += `<rect x="${px.toFixed(2)}" y="${y}" width="${b.toFixed(2)}" height="${H}" fill="${farve(l)}"/>`;
    if (l.kind === "insulation" && w > sw * 5) { const n = Math.max(2, Math.round(H / Math.max(w * 0.35, sw * 6))), st = H / n; let p = `M${px.toFixed(2)} ${y}`; for (let i = 0; i < n; i++) p += `L${(px + (i % 2 ? 0 : w)).toFixed(2)} ${(y + st * (i + 1)).toFixed(2)}`; ud += `<path d="${p}" fill="none" stroke="#7a6420" stroke-width="${sw * 0.6}"/>`; }
    if ((l.kind === "masonry" || l.kind === "concrete") && w > sw * 4) { const st = l.kind === "masonry" ? sw * 7 : sw * 11; for (let q = y + st; q < y + H + w; q += st) { const x1 = px + Math.max(0, q - y - H), y1 = Math.min(q, y + H), x2 = px + Math.min(w, q - y), y2 = Math.max(y, q - w); if (x2 > x1) ud += `<line x1="${x1.toFixed(2)}" y1="${y1.toFixed(2)}" x2="${x2.toFixed(2)}" y2="${y2.toFixed(2)}" stroke="rgba(30,20,10,.35)" stroke-width="${sw * 0.5}"/>`; } }
    if (l.traeandel && w > sw * 4) { const h = Math.min(H * 0.16, w * 0.4); ud += `<rect x="${px.toFixed(2)}" y="${(y + H * 0.42).toFixed(2)}" width="${w.toFixed(2)}" height="${h.toFixed(2)}" fill="#dcbd8c" stroke="#6b4c22" stroke-width="${sw * 0.6}"/>`; }
    linjer += `<line x1="${px.toFixed(2)}" y1="${y}" x2="${px.toFixed(2)}" y2="${y + H}" stroke="#23272e" stroke-width="${sw}"/>`; px += w;
  }
  return ud + linjer + `<rect x="${x}" y="${y}" width="${W}" height="${H}" fill="none" stroke="#23272e" stroke-width="${sw * 1.6}"/>`;
}
export const stribeSVG = (t, w = 132, h = 40) => `<svg viewBox="-1 -1 ${w + 2} ${h + 2}" width="${w}" height="${h}" aria-hidden="true">${snitGruppe(lag(t), 0, 0, w, h, 0.8)}</svg>`;
/** Ark med alle vægtyper: vandrette snit i samme målestok, lag, U-værdi og mængder. mm på papiret. */
export function typeArk(m, { title = "Vægtyper", bredde = 394, medTitel = true, fra = 0, antal = 99 } = {}) {
  const alle = oversigt(m), O = alle.slice(fra, fra + antal), K = Math.max(1, Math.floor(bredde / 125)), kw = bredde / K, maks = Math.max(...alle.map((r) => r.tyk), 1), sk = maks > 450 ? 20 : maks > 225 ? 10 : 5, ud = []; let y = medTitel ? 14 : 2; const T = (x, yy, s, z = 3, b = 0, f = "#1b1d21", a = "") => `<text x="${x.toFixed(1)}" y="${yy.toFixed(1)}" font-size="${z}"${b ? ' font-weight="700"' : ""}${a ? ` text-anchor="${a}"` : ""} fill="${f}">${esc(s)}</text>`, n2 = (v, d = 2) => (Math.round(v * 10 ** d) / 10 ** d).toFixed(d).replace(".", ",");
  if (medTitel) ud.push(T(0, 7, title, 6, 1));
  for (let r = 0; r < O.length; r += K) { let hr = 0; O.slice(r, r + K).forEach((q, c) => { const x = c * kw, L = lag(q.t), W = q.tyk / sk, H = 34, rk = Math.max(H, L.length * 4.6 + 1); ud.push(`<circle cx="${x + 5}" cy="${y + 4}" r="4.6" fill="none" stroke="#1b1d21" stroke-width=".4"/>` + T(x + 5, y + 5.2, q.kode, 3.2, 1, "#1b1d21", "middle") + T(x + 12, y + 3.6, q.t.navn.length > 52 ? q.t.navn.slice(0, 51) + "…" : q.t.navn, 4, 1) + T(x + 12, y + 8.4, `${q.tyk} mm · U ${n2(q.U)} W/m²K${q.krav ? (q.ok ? "" : ` (over kravet ${n2(q.krav)})`) : ""} · ${n2(q.areal, 1)} m² · ${n2(q.laengde, 1)} m`, 3, 0, q.ok === false ? "#a33" : "#445"));
    const y0 = y + 14; ud.push(T(x + 5, y0 - 1.6, q.del === "ext" ? "ude" : "A", 2.3, 0, "#667") + T(x + 5 + W, y0 - 1.6, q.del === "ext" ? "inde" : "B", 2.3, 0, "#667", "end") + snitGruppe(L, x + 5, y0, W, H, 0.2)); let px = x + 5, tx = x + 5 + maks / sk + 10; L.forEach((l, i) => { const w = l.d / sk, cx = px + w / 2, ty = y0 + 3.4 + i * 4.6; px += w; ud.push(`<path d="M${cx.toFixed(2)} ${(y0 + 2.4 + (i * (H - 5)) / Math.max(1, L.length - 1)).toFixed(2)}L${(tx - 3).toFixed(2)} ${(ty - 1).toFixed(2)}H${(tx - 1).toFixed(2)}" fill="none" stroke="#1b1d21" stroke-width=".13"/><circle cx="${cx.toFixed(2)}" cy="${(y0 + 2.4 + (i * (H - 5)) / Math.max(1, L.length - 1)).toFixed(2)}" r=".45" fill="#1b1d21"/>` + T(tx, ty, /\d/.test(l.navn) ? l.navn : `${l.navn} ${String(l.d).replace(".", ",")} mm`, 3)); });
    const eks = [q.t.brand && `Brand: typisk ${q.t.brand}`, q.t.lyd && `Lyd: ${q.t.lyd}`, q.kg && `${q.kg} kg/m²`].filter(Boolean).join(" · "); ud.push(T(x + 5, y0 + rk + 5, eks, 2.7, 0, "#556")); hr = Math.max(hr, 14 + rk + 12); }); y += hr; }
  const fod = `Snit i 1:${sk}. U-værdier er regnet efter DS/EN ISO 6946 med typiske materialetal. Brand og lyd er typiske for vægtypen og skal dokumenteres af producenten.`.split(" ").reduce((l, o) => { const s = `${l.at(-1)} ${o}`.trim(); if (s.length * 1.35 > bredde) l.push(o); else l[l.length - 1] = s; return l; }, [""]); fod.forEach((s, i) => ud.push(T(0, y + 1 + i * 3.8, s, 2.6, 0, "#556")));
  const h = y + 2 + fod.length * 3.8; return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-3 -1 ${bredde + 6} ${h.toFixed(1)}" font-family="Inter, Arial, sans-serif">${ud.join("")}</svg>`;
}
export function csv(m) { const O = oversigt(m), k = (v) => String(v ?? "").replace(".", ","); return [["Mærke", "Vægtype", "Tykkelse mm", "Isolering mm", "U-værdi", "Længde m", "Areal m2", "Lag (udefra og ind)"], ...O.map((r) => [r.kode, r.t.navn, r.tyk, k(r.iso), k(r.U), k(r.laengde), k(r.areal), lag(r.t).map((l) => (/\d/.test(l.navn) ? l.navn : `${l.navn} ${k(l.d)} mm`)).join(" / ")])].map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(";")).join("\n"); }
