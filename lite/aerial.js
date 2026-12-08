import { segmentHouse } from "./roof-segment.js";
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
  // 1) Mål omridset direkte på pixelsene (ingen AI): taget ved adressen findes og gøres retvinklet
  try {
    const seg = segmentHouse(g.getImageData(0, 0, S, S).data, S, mpp0, seedPx || [S / 2, S / 2], { bbrArea: bbr0?.bebygget_m2 || null, searchM: seedPx ? 5 : 14 });
    const ratio = seg && bbr0?.bebygget_m2 ? seg.area / bbr0.bebygget_m2 : 1;
    if (seg && (seedPx ? seg.conf >= 0.25 && ratio > 0.35 && ratio < 3 : seg.conf >= 0.45 && ratio > 0.55 && ratio < 1.9)) {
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
  d.omrids_manuelt = ring; d.omrids_kilde = "AI-luftfoto";
  const tagMap = { saddeltag: "saddeltag", valm: "valm", fladt: "fladt", ensidigt: "ensidigt" };
  if (ai.tag?.type && !d.luftfotoAI) d.luftfotoAI = { tag: { ...ai.tag, type: tagMap[ai.tag.type] || ai.tag.type }, noter: [`Omridset er tegnet af AI ud fra luftfotoet (sikkerhed: ${ai.sikkerhed || "?"}) – tjek det`] };
  // Udhuse fra AI'en, hvis kortet ikke havde nogen
  if (!(d.fodaftryk?.udhuse || []).length && Array.isArray(ai.andre)) {
    d.fodaftryk = { ...(d.fodaftryk || {}), udhuse: ai.andre.filter((u) => Array.isArray(u.omrids_px) && u.omrids_px.length >= 4).slice(0, 4).map((u) => { const r = pxRingToUtm(u.omrids_px, air.bbox, S); return { type: u.type || "Udhus", ring: r, areal: Math.round(shoelace(r)) }; }) };
  }
  return { ok: true, ring, ai, air };
}
