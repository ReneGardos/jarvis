import { segmentHouse } from "./roof-segment.js";
import { PARAMS, scaleRing } from "./house-learn.js";
// Husets omrids fra luftfotoet: først måling på pixelsene (roof-segment.js), ellers AI (bruges når kortet ikke har bygningsomridset). Browser (canvas).
// Luftfotoet er centreret om adressepunktet; AI'en får et rødt sigtekorn på midten og svarer med hjørnerne i pixels.

export const TRACE_PROMPT = `Du er landinspektør og ser på et lodret luftfoto (ortofoto) af en dansk ejendom. Nord er op. Billedet er {S}×{S} pixels ({R} m pr. pixel).
Det røde sigtekorn i midten markerer adressen. Find HUSET (beboelsen) ved eller tættest på sigtekornet – ikke vejen, ikke naboens hus.
Følg TAGETS yderkant (tagfladen set oppefra, inkl. udhæng). Husets vægge er næsten altid vinkelrette: giv kun de rigtige hjørner (4 for et rektangel, 6 for et L-hus, 8 for et T/U-hus).
Svar KUN med JSON:
{"omrids_px":[[x,y],…] (husets hjørner med uret, i pixels),
 "tag":{"type":"saddeltag|valm|fladt|ensidigt","ryg":"langs|tværs","materiale":"kort"},
 "andre":[{"type":"garage|carport|udhus|drivhus|anneks","omrids_px":[[x,y],…]}],
 "sikkerhed":"høj|middel|lav"}`;

const shoelace = (p) => Math.abs(p.reduce((s, a, i) => { const b = p[(i + 1) % p.length]; return s + a[0] * b[1] - b[0] * a[1]; }, 0)) / 2;

/** Pixels → UTM; skalér omridset om tyngdepunktet, så arealet passer med BBR (± 35 %), hvis BBR kendes. Ren funktion. */
export function pxRingToUtm(px, bbox, S, bbrArea = null) {
  const [x0, , x1, y1] = bbox, k = (x1 - x0) / S;
  let ring = px.map(([a, b]) => [x0 + a * k, y1 - b * k]);
  const A = shoelace(ring);
  if (bbrArea && A > 0) {
    const f = bbrArea / A;
    if (f < 0.65 || f > 1.35) {
      const s = Math.sqrt(Math.min(Math.max(f, 0.4), 2.5)), c = ring.reduce((q, p) => [q[0] + p[0] / ring.length, q[1] + p[1] / ring.length], [0, 0]);
      ring = ring.map(([x, y]) => [c[0] + (x - c[0]) * s, c[1] + (y - c[1]) * s]);
    }
  }
  return ring.map(([x, y]) => [Math.round(x * 100) / 100, Math.round(y * 100) / 100]);
}

/** BBR's eget punkt for hovedhuset (UTM32) – ligger på selve huset, i modsætning til adressepunktet ved vejen. Ren funktion. */
export function mainHousePoint(d) {
  const bol = (d?.bygninger || []).filter((b) => Array.isArray(b.punkt) && !String(b.anvendelse_kode || "").startsWith("9") && !String(b.anvendelse_kode || "").startsWith("585"));
  if (!bol.length) return null;
  return bol.sort((a, b) => ((b.bolig_m2 || 0) * 10 + (b.bebygget_m2 || 0)) - ((a.bolig_m2 || 0) * 10 + (a.bebygget_m2 || 0)))[0].punkt;
}
export function pointInRing([x, y], ring) {
  let ins = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) ins = !ins;
  }
  return ins;
}
/** Ligger omridsets midte på ejendommens egen grund? (Uden kendt grund: ja.) Ren funktion. */
export function onOwnPlot(ring, d) {
  const plot = d?.matrikel?.omrids;
  if (!Array.isArray(plot) || plot.length < 3 || !ring?.length) return true;
  const c = ring.reduce((q, p) => [q[0] + p[0] / ring.length, q[1] + p[1] / ring.length], [0, 0]);
  return pointInRing(c, plot);
}

/** Fornuftstjek af AI'ens omrids: mindst 4 hjørner, inden for billedet, 20–1500 m² og nær midten. Ren funktion. */
export function plausibleRing(px, S, mPerPx) {
  if (!Array.isArray(px) || px.length < 4 || px.some((p) => !Array.isArray(p) || p.length < 2 || !p.every(Number.isFinite))) return false;
  if (px.some(([x, y]) => x < -5 || y < -5 || x > S + 5 || y > S + 5)) return false;
  const a = shoelace(px) * mPerPx * mPerPx; if (a < 20 || a > 1500) return false;
  const c = px.reduce((q, p) => [q[0] + p[0] / px.length, q[1] + p[1] / px.length], [0, 0]);
  return Math.hypot(c[0] - S / 2, c[1] - S / 2) * mPerPx < 35;
}

/**
 * Hent luftfoto, lad vision-AI'en tegne husets omrids og gem det på dossieret (d.omrids_manuelt, d.omrids_kilde = "AI-luftfoto").
 * Returnerer { ok, ring, ai, air } eller kaster en forklarende fejl.
 */
export async function traceFromAerial(d, { api, generate, aiOk = true, seedPx = null }) {
  if (!d?.adresse?.x) throw new Error("Adressen mangler koordinater");
  const air = d._air?.bbox ? d._air : await api(`/api/property/luftfoto?x=${d.adresse.x}&y=${d.adresse.y}&r=40`);
  d._air = air;
  const S = air.size || 768, c = document.createElement("canvas"); c.width = S; c.height = S; const g = c.getContext("2d");
  const im = new Image(); await new Promise((ok, no) => { im.onload = ok; im.onerror = () => no(new Error("Luftfotoet kunne ikke vises")); im.src = air.data; }); g.drawImage(im, 0, 0, S, S);
  const mpp0 = air.m_pr_px || (air.bbox[2] - air.bbox[0]) / S, bbr0 = (d.bygninger || []).find((b) => b.bolig_m2) || d.bygninger?.[0];
  const pt = mainHousePoint(d);
  if (!seedPx && pt) seedPx = [(pt[0] - air.bbox[0]) / mpp0, (air.bbox[3] - pt[1]) / mpp0];   // BBR's punkt ligger på huset
  // 1) Mål omridset direkte på pixelsene (ingen AI): taget ved adressen findes og gøres retvinklet
  try {
    const seg = segmentHouse(g.getImageData(0, 0, S, S).data, S, mpp0, seedPx || [S / 2, S / 2], { bbrArea: bbr0?.bebygget_m2 || null, searchM: seedPx ? 5 : 14 });
    const ratio = seg && bbr0?.bebygget_m2 ? seg.area / bbr0.bebygget_m2 : 1;
    if (seg && onOwnPlot(pxRingToUtm(seg.ringPx, air.bbox, S, null), d) && (seedPx ? seg.conf >= 0.25 && ratio > 0.35 && ratio < 3 : seg.conf >= 0.45 && ratio > 0.55 && ratio < 1.9)) {
      const ring = pxRingToUtm(seg.ringPx, air.bbox, S, null);
      d.omrids_manuelt = ring; d.omrids_kilde = "Luftfoto (målt)"; d.omrids_maal = { conf: seg.conf, area: seg.area, why: seg.why };
      return { ok: true, ring, seg, air };
    }
  } catch (e) { console.warn("segmentering:", e); }
  if (!aiOk) throw new Error("Taget kunne ikke måles sikkert på luftfotoet – tegn omridset i Ejendomsmappen");
  g.strokeStyle = "#ff2a2a"; g.lineWidth = 3; g.beginPath(); g.moveTo(S / 2 - 14, S / 2); g.lineTo(S / 2 + 14, S / 2); g.moveTo(S / 2, S / 2 - 14); g.lineTo(S / 2, S / 2 + 14); g.stroke();
  const mpp = air.m_pr_px || (air.bbox[2] - air.bbox[0]) / S;
  const bbr = (d.bygninger || []).find((b) => b.bolig_m2) || d.bygninger?.[0];
  const sys = TRACE_PROMPT.replace("{S}", S).replace("{S}", S).replace("{R}", String(Math.round(mpp * 100) / 100).replace(".", ","));
  const hint = `Adresse: ${d.adresse?.adresse || ""}.${bbr?.bebygget_m2 ? ` BBR: bebygget areal ${bbr.bebygget_m2} m² (≈ ${Math.round(bbr.bebygget_m2 / (mpp * mpp))} pixels²).` : ""}`;
  let ai = null, lastErr = "";
  for (let attempt = 0; attempt < 2 && !ai; attempt++) {
    try {
      const raw = await generate([{ role: "system", content: sys }, { role: "user", content: [{ type: "text", text: hint + (attempt ? " Sidste svar var ikke brugbart – giv kun hjørnerne af huset ved sigtekornet." : "") }, { type: "image_url", image_url: { url: c.toDataURL("image/jpeg", 0.9) } }] }], { temperature: 0.1, max_tokens: 1200, background: true });
      const a = JSON.parse(String(raw).match(/\{[\s\S]*\}/)?.[0] || "{}");
      if (plausibleRing(a.omrids_px, S, mpp)) ai = a; else lastErr = "omridset var ikke troværdigt";
    } catch (e) { lastErr = e.message; }
  }
  if (!ai) throw new Error(`AI'en kunne ikke finde huset på luftfotoet (${lastErr}) – tegn omridset selv i Ejendomsmappen`);
  const ring = pxRingToUtm(ai.omrids_px, air.bbox, S, bbr?.bebygget_m2 || null);
  if (!onOwnPlot(ring, d)) throw new Error("AI'en tegnede en bygning uden for grunden (formentlig naboens hus) – tryk på taget af dit eget hus, eller tegn omridset selv");
  d.omrids_manuelt = ring; d.omrids_kilde = "AI-luftfoto";
  const tagMap = { saddeltag: "saddeltag", valm: "valm", fladt: "fladt", ensidigt: "ensidigt" };
  if (ai.tag?.type && !d.luftfotoAI) d.luftfotoAI = { tag: { ...ai.tag, type: tagMap[ai.tag.type] || ai.tag.type }, noter: [`Omridset er tegnet af AI ud fra luftfotoet (sikkerhed: ${ai.sikkerhed || "?"}) – tjek det`] };
  // Udhuse fra AI'en, hvis kortet ikke havde nogen
  if (!(d.fodaftryk?.udhuse || []).length && Array.isArray(ai.andre)) {
    d.fodaftryk = { ...(d.fodaftryk || {}), udhuse: ai.andre.filter((u) => Array.isArray(u.omrids_px) && u.omrids_px.length >= 4).slice(0, 4).map((u) => { const r = pxRingToUtm(u.omrids_px, air.bbox, S); return { type: u.type || "Udhus", ring: r, areal: Math.round(shoelace(r)) }; }) };
  }
  return { ok: true, ring, ai, air };
}

// ---------------- Helt automatisk: vælg selv det rigtige omrids ----------------
const pip = (x, y, p) => { let c = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) { const [xi, yi] = p[i], [xj, yj] = p[j]; if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c; } return c; };
/** Overlap (IoU) mellem to polygoner ved prøvetagning på et gitter. Ren funktion. */
export function iou(a, b, n = 48) {
  const xs = [...a, ...b].map((p) => p[0]), ys = [...a, ...b].map((p) => p[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  let i = 0, u = 0;
  for (let j = 0; j < n; j++) for (let k = 0; k < n; k++) { const x = x0 + ((k + 0.5) * (x1 - x0)) / n, y = y0 + ((j + 0.5) * (y1 - y0)) / n, ia = pip(x, y, a), ib = pip(x, y, b); if (ia && ib) i++; if (ia || ib) u++; }
  return u ? i / u : 0;
}
/** Beboelsens bebyggede areal i BBR (største boligbygning). Ren funktion. */
export function bbrHouseArea(d) {
  const bol = (d?.bygninger || []).filter((b) => b.bebygget_m2 && !/garage|carport|udhus|drivhus|skur|overdæk/i.test(b.anvendelse || ""));
  return bol.length ? Math.max(...bol.map((b) => b.bebygget_m2)) : null;
}
const fitOf = (A, B) => (A && B ? Math.exp(-Math.abs(Math.log(A / B)) * 2.2) : 0.4);

/**
 * Find husets omrids selv: luftfoto hentes, taget måles på pixelsene og sammenlignes med kortets bygningsomrids og BBR.
 * Det bedste vælges automatisk og begrundes (d.omrids_valg). Kaster ikke – returnerer { valgt, grund }.
 */
export async function autoHouse(d, { api, cal = null }) {
  if (!d?.adresse?.x) return { valgt: null, grund: "Ingen koordinat" };
  const A = bbrHouseArea(d), osm = d.fodaftryk?.hus?.ring || null, osmA = d.fodaftryk?.hus?.areal || (osm ? shoelace(osm) : null);
  if (d.omrids_kilde === "manuelt" && d.omrids_manuelt?.length >= 3) return { valgt: "manuelt", grund: "Dit eget omrids bruges" };
  if (!d._air?.bbox) { try { d._air = await api(`/api/property/luftfoto?x=${d.adresse.x}&y=${d.adresse.y}&r=40`); } catch (e) { return { valgt: osm ? "kort" : null, grund: `Luftfoto: ${e.message}` }; } }
  const air = d._air, S = air.size || 768, mpp = air.m_pr_px || (air.bbox[2] - air.bbox[0]) / S;
  let seg = null; const forsoeg = {};
  try {
    const c = document.createElement("canvas"); c.width = S; c.height = S; const g = c.getContext("2d", { willReadFrequently: true });
    const im = new Image(); await new Promise((ok, no) => { im.onload = ok; im.onerror = no; im.src = air.data; }); g.drawImage(im, 0, 0, S, S);
    const data = g.getImageData(0, 0, S, S).data, imprecise = d.adresse?.praecis === false;
    // Flere forsøg: to startpunkter (adressepunktet og kortets hus) × de indstillinger, Jarvis har lært rammer bedst.
    // Den måling, der passer bedst med BBR og er mest sikker, vinder. Alle forsøg gemmes, så Jarvis kan lære af dem.
    const k = cal?.segScale || 1, order = (cal?.order || PARAMS.map((p) => p.key)).map((key) => PARAMS.find((p) => p.key === key)).filter(Boolean);
    const run = (U, searchM, P) => { const r = segmentHouse(data, S, mpp, [(U[0] - air.bbox[0]) / mpp, (air.bbox[3] - U[1]) / mpp], { bbrArea: A, searchM, tol: P.tol, step: P.step }); if (!r) return null; const raw = r.area, ring = scaleRing(pxRingToUtm(r.ringPx, air.bbox, S, null), k); return { ...r, raw, area: Math.round(raw * k * 10) / 10, ring, key: P.key }; };
    const pt = mainHousePoint(d);
    const seeds = pt ? [[pt, 6]] : [];                         // BBR's punkt ligger på huset – adressepunktet ofte ved vejen
    seeds.push([[d.adresse.x, d.adresse.y], imprecise ? 30 : 16]);
    if (osm) seeds.push([osm.reduce((q, p) => [q[0] + p[0] / osm.length, q[1] + p[1] / osm.length], [0, 0]), 6]);
    const cand = [], score = (c) => fitOf(c.area, A) * c.conf * (pt && pointInRing(pt, c.ring) ? 1.4 : 1);
    const t0 = Date.now();
    for (const [n, P] of order.entries()) {
      if (n >= 1 && Date.now() - t0 > 6000) break; // langsom telefon: brug det vi har
      for (const [U, sm] of seeds) { const c = run(U, sm, P); if (c && !onOwnPlot(c.ring, d)) continue; if (c) { cand.push(c); if (!(forsoeg[P.key] && score({ ...c, area: forsoeg[P.key] * k }) < score(c))) forsoeg[P.key] = c.raw; } }
      const best = cand.sort((a, b) => score(b) - score(a))[0];
      if (n >= 1 && best && A && fitOf(best.area, A) > 0.9 && best.conf >= 0.6) break; // godt nok – spar tid
      await new Promise((r) => setTimeout(r, 0));
    }
    seg = cand.sort((a, b) => score(b) - score(a))[0] || null;
  } catch (e) { console.warn("autoHouse:", e); }
  const segFit = seg ? fitOf(seg.area, A) : 0, osmFit = osm ? fitOf(osmA, A) : 0, overlap = seg && osm ? iou(seg.ring, osm) : 0;
  let valgt = null, grund = "";
  const segOk = seg && seg.conf >= 0.4 && (segFit >= 0.45 || !A);
  if (osm && osmFit >= 0.55) { valgt = "kort"; grund = `Kortets bygningsomrids passer med BBR (${Math.round(osmA)} / ${A ?? "?"} m²)${seg && overlap >= 0.5 ? ` og luftfotoet bekræfter det` : ""}`; }
  else if (segOk && (!osm || segFit >= osmFit + 0.2 || (overlap >= 0.5 && segFit >= osmFit))) { valgt = "luftfoto"; d.omrids_manuelt = seg.ring; d.omrids_kilde = "Luftfoto (målt)"; d.omrids_maal = { conf: seg.conf, area: seg.area, why: seg.why }; grund = `Målt på luftfotoet: ${seg.area} m²${A ? ` (BBR ${A} m²)` : ""}${osm && overlap < 0.5 ? ` – kortets bygning (${Math.round(osmA)} m²) var ikke huset` : ""}`; }
  else if (osm) { valgt = "kort"; grund = `Kortets bygningsomrids (${Math.round(osmA)} m²${A ? `, BBR ${A} m²` : ""}) – luftfotoet gav ikke en bedre måling`; }
  else grund = seg ? `Taget kunne ikke måles sikkert (${seg.area} m², sikkerhed ${Math.round(seg.conf * 100)} %)` : "Taget blev ikke fundet på luftfotoet";
  if (valgt === "kort" && d.omrids_kilde !== "manuelt") { delete d.omrids_manuelt; delete d.omrids_kilde; }
  d.omrids_maalt = { bbr: A, kort: osmA ? Math.round(osmA * 10) / 10 : null, seg: seg?.raw ?? null, luftfoto: seg?.area ?? null, conf: seg?.conf ?? null, key: seg?.key || null, forsoeg, overlap: Math.round(overlap * 100) / 100 };
  d.omrids_valg = { valgt, grund, osmFit: Math.round(osmFit * 100) / 100, segFit: Math.round(segFit * 100) / 100, overlap: Math.round(overlap * 100) / 100 };
  return d.omrids_valg;
}
