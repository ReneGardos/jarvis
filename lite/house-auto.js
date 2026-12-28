// Limen mellem måling og læring: kør den automatiske husmåling med det, Jarvis har lært, og lær af resultatet bagefter.
import { state, save, esc } from "./core.js";
import { autoHouse, bbrHouseArea } from "./aerial.js";
import { measureDossier, localToUtm } from "./aerial-measure.js";
import { decodeHeights, roofOfRect, houseFromHeights } from "./dsm.js";
import { calibration, truthOf, learn, crossCheck, crossCheckHTML } from "./house-learn.js";

const area = (r) => Math.abs(r.reduce((s, a, i) => { const b = r[(i + 1) % r.length]; return s + a[0] * b[1] - b[0] * a[1]; }, 0)) / 2;
export const learned = () => calibration(state.settings.husLaering);

function remember(d, truth) {
  const m = d.omrids_maalt; if (!truth || !m || !d.adresse?.adresse) return;
  state.settings.husLaering = learn(state.settings.husLaering, { adr: d.adresse.adresse.toLowerCase(), truth: Math.round(truth.m2 * 10) / 10, kilde: truth.kilde, vaegt: truth.vaegt, seg: m.seg, kort: m.kort, bbr: m.bbr, key: m.key, forsoeg: m.forsoeg });
  save("settings");
}
/** Find huset selv – med lært korrektion – og lær af det, hvis to uafhængige kilder er enige. */
/** Hent Danmarks Højdemodel om huset (én gang pr. adresse). Fejler stille – så bruges luftfotoet alene. */
export async function fetchHeights(d, api) {
  if (d._dhm?.dm || d.dhmFejl || !d?.adresse?.x) return d._dhm || null;
  const r0 = d.omrids_manuelt?.length >= 3 ? d.omrids_manuelt : d.fodaftryk?.hus?.ring, c = r0 ? r0.reduce((q, p) => [q[0] + p[0] / r0.length, q[1] + p[1] / r0.length], [0, 0]) : [d.adresse.x, d.adresse.y];
  try { d._dhm = await api(`/api/property/hoejder?x=${c[0].toFixed(1)}&y=${c[1].toFixed(1)}&r=32`, { timeoutMs: 25000 }); } catch (e) { d.dhmFejl = String(e.message || e).slice(0, 160); }
  return d._dhm || null;
}
/** Højderne 60 m ud til alle sider, til nabohusene. Grovere end målingen af husets eget tag. */
export const naboHoejder = (d, api) => (d?.adresse?.x ? api(`/api/property/hoejder?x=${d.adresse.x.toFixed(1)}&y=${d.adresse.y.toFixed(1)}&r=60`, { timeoutMs: 12000 }) : null);
/** Tagmåling: først luftfotoet (farver, bygningernes udseende), så højdemodellen, som vinder for tagform, rygning, hældning og murhøjde. */
export async function measureAll(d, houseFn) {
  try { await measureDossier(d, houseFn); } catch (e) { console.warn("tagmåling (foto):", e); }
  const g = decodeHeights(d._dhm); if (!g) return d.tagMaal;
  try {
    const tmp = houseFn({ ...d, tagMaal: null, tagValg: null }).model, f = tmp?.site?.frame; if (!f) return d.tagMaal;
    const ext = (tmp.walls || []).filter((w) => w.type !== "int"), xs = ext.flatMap((w) => [w.x1, w.x2]), ys = ext.flatMap((w) => [w.y1, w.y2]);
    const parts = tmp.roofParts?.length ? tmp.roofParts : [{ x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) }];
    const res = parts.map((r) => roofOfRect(g, (u, v) => localToUtm(f, [r.x0 + (r.x1 - r.x0) * u, r.y0 + (r.y1 - r.y0) * v]), (r.x1 - r.x0) / 1000, (r.y1 - r.y0) / 1000));
    if (!res[0]) return d.tagMaal;
    const old = d.tagMaal?.tag || [];
    d.tagMaal = { ...(d.tagMaal || { look: [], lines: [] }), tag: res.map((r, i) => (r ? { ...r, kilde: "højdemodel" } : old[i] || { ridge: null, type: res[0].type, conf: 0 })), kilde: "Danmarks Højdemodel", eave: res[0].eave, top: res[0].top, maalt: new Date().toISOString() };
  } catch (e) { console.warn("tagmåling (højdemodel):", e); }
  return d.tagMaal;
}
export async function autoHouseSmart(d, { api }) {
  await fetchHeights(d, api);
  // Intet omrids på kortet: find huset i højdemodellen (plane flader over 2 m ved adressen) – sikrere end farver på et foto
  if (!d.fodaftryk?.hus && !(d.omrids_kilde === "manuelt" && d.omrids_manuelt?.length >= 3)) {
    try {
      const g = decodeHeights(d._dhm), A = bbrHouseArea(d), h = g && houseFromHeights(g, [d.adresse.x, d.adresse.y], { bbrArea: A, searchM: d.adresse.praecis === false ? 28 : 18 });
      if (h && h.conf >= 0.5 && (!A || (h.area / A > 0.6 && h.area / A < 1.6))) {
        d.omrids_manuelt = h.ring; d.omrids_kilde = "Højdemodel (målt)"; d.omrids_maalt = { bbr: A, kort: null, seg: null, luftfoto: null, dhm: h.area, conf: h.conf, forsoeg: {}, overlap: 0 };
        return (d.omrids_valg = { valgt: "højdemodel", grund: `Fundet i Danmarks Højdemodel: ${h.area} m²${A ? ` (BBR ${A} m²)` : ""}` });
      }
    } catch (e) { console.warn("omrids (højdemodel):", e); }
  }
  const r = await autoHouse(d, { api, cal: learned() });
  try { const m = d.omrids_maalt; if (m?.seg && (m.overlap >= 0.5 || !m.kort)) remember(d, truthOf({ bbr: m.bbr, kort: m.overlap >= 0.5 ? m.kort : null })); } catch (e) { console.warn("læring:", e); }
  return r;
}
/** Du har selv målt/rettet omridset → det er facit. Jarvis måler igen på luftfotoet og lærer af forskellen. */
export async function learnFromManual(d, ring, { api }) {
  try {
    if (!d.omrids_maalt?.seg) { const keep = { m: d.omrids_manuelt, k: d.omrids_kilde }; d.omrids_kilde = null; d.omrids_manuelt = null; await autoHouse(d, { api, cal: learned() }); d.omrids_manuelt = keep.m; d.omrids_kilde = keep.k; }
    remember(d, truthOf({ manuel: area(ring) }));
  } catch (e) { console.warn("læring:", e); }
}
/** Sæt alle kilder op mod hinanden for ejendommen. */
export function checkOf(d) {
  const b = (d?.bygninger || [])[0] || {}, m = d?.omrids_maalt || {}, s = { ...(d?.salg?.adresse || {}), ...(d?.salgFakta || {}) }, p = d?.planFakta || {};
  const man = d?.omrids_kilde === "manuelt" && d.omrids_manuelt?.length >= 3 ? Math.round(area(d.omrids_manuelt) * 10) / 10 : null;
  return crossCheck({
    bebygget: { BBR: m.bbr || b.bebygget_m2, [d?.fodaftryk_kilde === "GeoDanmark" ? "GeoDanmark" : "Kortet"]: m.kort || d?.fodaftryk?.hus?.areal, Luftfotoet: m.luftfoto, Højdemodellen: m.dhm, Salgsopstillingen: s.bebygget, "Dit omrids": man },
    bolig: { BBR: b.bolig_m2, Salgsopstillingen: s.boligareal, Plantegningen: p.areal },
    vaerelser: { Salgsopstillingen: s.vaerelser, Plantegningen: p.vaerelser },
    etager: { BBR: b.etager, Salgsopstillingen: s.etager },
    byggeaar: { BBR: b.opfoert, Salgsopstillingen: s.byggeaar },
  });
}
export function checkHTML(d) {
  const docs = (d?.salgDok || []).slice(0, 4).map((u, i) => `<a href="${esc(u)}" target="_blank" rel="noopener">📄 ${/salgsopstilling/i.test(u) ? "Salgsopstilling" : /tilstand/i.test(u) ? "Tilstandsrapport" : /energi/i.test(u) ? "Energimærke" : "Dokument " + (i + 1)}</a>`).join(" ");
  const kil = (d?.salgKilder || []).slice(0, 2).map((u) => `<a href="${esc(u)}" target="_blank" rel="noopener">🏷 Salgsannonce</a>`).join(" ");
  const h = crossCheckHTML(checkOf(d), learned(), esc);
  return h ? h.replace(/<\/div>$/, `${docs || kil ? `<p class="kx-docs">${kil} ${docs}</p>` : ""}</div>`) : "";
}
