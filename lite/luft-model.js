// Fra valgte bygninger på luftfotoet til tegningen: hvilke er huset, hvilke er udhuse, og hvor ligger grunden. Rene funktioner (ingen DOM).
// Alle omrids er i UTM32 (meter), som kortet og luftfotoet. Tegningen er i mm med huset lagt lige.
import { frameOf, orthogonalize } from "./footprint.js";
import { unionRings, splitWings, dimsOf } from "./aerial-measure.js";
import { inRing, ringArea, ringMid } from "./luft-snap.js";
import { buildingName } from "./site-attach.js";

export const TYPER = ["Hus", "Garage", "Carport", "Udhus", "Skur", "Drivhus", "Anneks", "Overdækning"];
const r1 = (v) => Math.round(v * 10) / 10;
export const m2 = (ring) => r1(ringArea(ring));
/** "14,2 × 8,1 m" */
export function maal(ring) { try { const d = dimsOf(ring); return `${String(r1(d.l)).replace(".", ",")} × ${String(r1(d.b)).replace(".", ",")} m`; } catch { return ""; } }

const segDist = (p, a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L)); return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy); };
/** Korteste afstand mellem to omrids (0, når de overlapper). */
export function afstand(a, b) { if (a.some((p) => inRing(p, b)) || b.some((p) => inRing(p, a))) return 0; let d = Infinity; for (const [P, Q] of [[a, b], [b, a]]) for (const p of P) for (let i = 0; i < Q.length; i++) d = Math.min(d, segDist(p, Q[i], Q[(i + 1) % Q.length])); return d; }

/** Bygningerne, kortet kender: { ring, type, hus, egen (på grunden/tæt på huset) } – til at trykke på. */
export function kortBygninger(d) {
  const plot = d?.matrikel?.omrids?.length > 2 ? d.matrikel.omrids : null, h = d?.fodaftryk?.hus?.ring, ud = d?.fodaftryk?.udhuse || [], adr = d?.adresse?.x ? [d.adresse.x, d.adresse.y] : null;
  const egen = (ring) => (plot ? inRing(ringMid(ring), plot) : h ? afstand(ring, h) <= 10 : adr ? Math.hypot(ringMid(ring)[0] - adr[0], ringMid(ring)[1] - adr[1]) < 25 : false);
  const navn = (u) => { const f = frameOf(u.ring), n = buildingName({ type: d.deleTyper?.[ud.indexOf(u)] || u.type, areal: u.areal, pts: u.ring.map(f.fwd) }); return TYPER.find((t) => n.toLowerCase().includes(t.toLowerCase())) || "Udhus"; };
  return [...(h?.length > 2 ? [{ ring: h, type: "Hus", hus: true, egen: true }] : []), ...ud.filter((u) => u.ring?.length > 2).map((u) => ({ ring: u.ring, type: navn(u), hus: false, egen: egen(u.ring) }))];
}

/** Bygninger på kortet, der hverken er valgt som husets egne eller ligger på grunden (ringe i UTM). */
export function andreBygninger(d, valgte = [], grund = null) {
  return kortBygninger(d).map((b) => b.ring).filter((r) => { const c = ringMid(r); return !(grund?.length > 2 && inRing(c, grund)) && !valgte.some((v) => v.ring?.length > 2 && (inRing(c, v.ring) || inRing(ringMid(v.ring), r))); });
}

/** "Find selv": huset (kortets omrids uden sammenbyggede skure, når arealet kendes – ellers målingen på fotoet) og bygningerne på grunden. */
export function autoValg(d) {
  const b = (d.bygninger || []).find((x) => x.bolig_m2 > 0) || d.bygninger?.[0] || {}, bs = d.salg?.adresse || {}, etager = Math.max(1, Math.round(b.etager || 1)), kendt = b.bebygget_m2 || ((b.bolig_m2 || bs.boligareal || 0) / etager) || 0;
  const out = []; let hus = d.omrids_manuelt?.length > 2 ? d.omrids_manuelt : d.fodaftryk?.hus?.ring;
  if (hus) {
    const maalt = d.omrids_manuelt?.length > 2;
    if (!maalt) { try { const sp = splitWings(hus, kendt, d.floeje || {}); hus = sp.ring; for (const s of sp.skure) out.push({ ring: s.ring, type: s.areal >= 25 ? "Garage" : "Skur", kilde: "kort" }); } catch {} }
    out.unshift({ ring: hus, type: "Hus", kilde: maalt ? "foto" : "kort" });
  }
  for (const u of kortBygninger(d)) if (!u.hus && u.egen) out.push({ ring: u.ring, type: u.type, kilde: "kort" });
  return out;
}

/** Fordel de valgte bygninger: huset (sammenbyggede "Hus" lægges sammen, det største vinder) og resten som udhuse. */
export function fordel(valgte) {
  const L = (valgte || []).filter((v) => v.ring?.length > 2), huse = L.filter((v) => v.type === "Hus").sort((p, q) => ringArea(q.ring) - ringArea(p.ring)), noter = [];
  if (!huse.length) return { hus: null, udhuse: L.map((v) => ({ ring: v.ring, type: v.type, areal: Math.round(ringArea(v.ring)) })), noter };
  const med = [huse[0]], fra = huse.slice(1); for (let i = 0; i < fra.length;) { if (med.some((k) => afstand(k.ring, fra[i].ring) < 0.8)) { med.push(...fra.splice(i, 1)); i = 0; } else i++; }
  let ring = huse[0].ring;
  if (med.length > 1) { const u = unionRings(med.map((k) => k.ring)), sum = med.reduce((s, k) => s + ringArea(k.ring), 0); if (ringArea(u) > sum * 0.75) { ring = u; noter.push(`${med.length} sammenbyggede dele er lagt sammen til ét hus.`); } else fra.push(...med.slice(1)); }
  if (fra.length) noter.push(`${fra.length === 1 ? "Et hus, der ligger for sig selv, er" : `${fra.length} huse, der ligger for sig selv, er`} tegnet som anneks på grunden.`);
  return { hus: ring, udhuse: [...fra.map((v) => ({ ...v, type: "Anneks" })), ...L.filter((v) => v.type !== "Hus")].map((v) => ({ ring: v.ring, type: v.type, areal: Math.round(ringArea(v.ring)) })), noter };
}

/** Adresseopslaget med brugerens valg lagt ind, klar til houseFromDossier/attachSite. grund = skellet (UTM) eller null. */
export function dossierMed(d, valgte, grund) {
  const f = fordel(valgte), n = { ...d, tagMaal: null, tagValg: null, floeje: {}, husHelt: true };
  if (f.hus) { n.omrids_manuelt = f.hus; n.omrids_kilde = "manuelt"; n.omrids_valg = { valgt: "manuelt", grund: "Valgt på luftfotoet" }; }
  n.fodaftryk = { ...(d.fodaftryk || {}), udhuse: f.udhuse }; n.deleTyper = Object.fromEntries(f.udhuse.map((u, i) => [i, u.type]));
  n.matrikel = grund?.length > 2 ? { ...(d.matrikel || {}), omrids: grund, grundareal: d.matrikel?.omrids?.length > 2 && d.matrikel.grundareal ? d.matrikel.grundareal : Math.round(ringArea(grund)) } : d.matrikel ? { ...d.matrikel, omrids: null } : null;
  return { d: n, noter: f.noter };
}

/** En tom tegning på den rigtige grund: skel, de valgte bygninger som omrids og adressepunktet. Tegningen lægges på linje med huset (ellers skellet). */
export function grundModel(d, valgte, grund, base = {}) {
  const L = (valgte || []).filter((v) => v.ring?.length > 2), stor = [...L].sort((p, q) => (q.type === "Hus") - (p.type === "Hus") || ringArea(q.ring) - ringArea(p.ring))[0], ref = stor?.ring || (grund?.length > 2 ? grund : null);
  if (!ref) return null;
  const f = frameOf(ref), alle = [...(grund || []), ...L.flatMap((v) => v.ring)].map(f.fwd), sx = Math.floor(Math.min(...alle.map((p) => p[0])) / 100) * 100, sy = Math.floor(Math.min(...alle.map((p) => p[1])) / 100) * 100;
  const T = (p) => { const q = f.fwd(p); return [Math.round(q[0] - sx), Math.round(q[1] - sy)]; };
  const site = { adresse: d.adresse?.adresse || "", grund: grund?.length > 2 ? (d.matrikel?.omrids?.length > 2 && d.matrikel.grundareal) || Math.round(ringArea(grund)) : null, byggeret: d.byggeret || null, frame: { cx: f.cx, cy: f.cy, theta: f.theta, sx, sy },
    udhuse: L.map((v) => ({ type: v.type === "Hus" ? "Eksisterende hus" : v.type, areal: Math.round(ringArea(v.ring)), pts: orthogonalize(v.ring.map(f.fwd), 400).map(([x, y]) => [Math.round(x - sx), Math.round(y - sy)]) })) };
  if (grund?.length > 2) site.grundPts = grund.map(T); if (d.adresse?.x) site.addrPt = T([d.adresse.x, d.adresse.y]);
  return { units: "mm", wallHeight: 2600, slab: true, roof: { type: "gable", pitch: 30, overhang: 500 }, walls: [], labels: [], items: [], ...(base.build ? { build: base.build } : {}), site, meta: { kilde: "Grunden fra luftfoto", adresse: site.adresse } };
}

/** Grundens ramme i tegningen (mm) – "arket", når der tegnes på grunden. null uden skel. */
export function arkRamme(m) { const g = m?.site?.grundPts; if (!(g?.length > 2)) return null; const xs = g.map((p) => p[0]), ys = g.map((p) => p[1]), x0 = Math.min(...xs), y0 = Math.min(...ys); return { minX: x0, minY: y0, w: Math.max(...xs) - x0, d: Math.max(...ys) - y0 }; }
/** Hold udsnittet (SVG: y nedad) på arket: man kan ikke zoome længere ud end grunden med lidt luft, og ikke panorere væk fra den. */
export function holdPaaArk(vb, ark, luft = 1.35) {
  const asp = vb.h / vb.w, maxW = Math.max(ark.w, ark.d / asp) * luft, w = Math.min(vb.w, maxW), h = w * asp, cx0 = vb.x + vb.w / 2, cy0 = vb.y + vb.h / 2;
  const cx = Math.max(ark.minX, Math.min(ark.minX + ark.w, cx0)), cy = Math.max(-(ark.minY + ark.d), Math.min(-ark.minY, cy0));
  return w === vb.w && cx === cx0 && cy === cy0 ? vb : { x: cx - w / 2, y: cy - h / 2, w, h };
}
/** Hvor lægges luftfotoet i tegningen? SVG-matrix for et billede på size×size pixels, der dækker bbox (UTM). f = site.frame. */
export function fotoMatrix(f, bbox, size) {
  const [x0, , x1, y1] = bbox, k = (x1 - x0) / size, c = Math.cos(-f.theta), s = Math.sin(-f.theta);
  return [1000 * k * c, -1000 * k * s, 1000 * k * s, 1000 * k * c, 1000 * (c * (x0 - f.cx) - s * (y1 - f.cy)) - (f.sx || 0), -1000 * (s * (x0 - f.cx) + c * (y1 - f.cy)) + (f.sy || 0)];
}
/** Hvilket udsnit skal hentes? Hele grunden (eller 40 m om adressen), højst 120 m til hver side. */
export function udsnit(d) {
  const g = d?.matrikel?.omrids?.length > 2 ? d.matrikel.omrids : null; if (!g) return { x: d.adresse.x, y: d.adresse.y, r: 40 };
  const xs = g.map((p) => p[0]), ys = g.map((p) => p[1]), w = Math.max(...xs) - Math.min(...xs), h = Math.max(...ys) - Math.min(...ys);
  if (Math.max(w, h) > 230) return { x: d.adresse.x, y: d.adresse.y, r: 60 };   // en mark eller gård: vis området om adressen
  return { x: r1((Math.min(...xs) + Math.max(...xs)) / 2), y: r1((Math.min(...ys) + Math.max(...ys)) / 2), r: Math.round(Math.max(28, Math.max(w, h) / 2 + 6)) };
}
