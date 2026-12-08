// Limen mellem måling og læring: kør den automatiske husmåling med det, Jarvis har lært, og lær af resultatet bagefter.
import { state, save, esc } from "./core.js";
import { autoHouse } from "./aerial.js";
import { calibration, truthOf, learn, crossCheck, crossCheckHTML } from "./house-learn.js";

const area = (r) => Math.abs(r.reduce((s, a, i) => { const b = r[(i + 1) % r.length]; return s + a[0] * b[1] - b[0] * a[1]; }, 0)) / 2;
export const learned = () => calibration(state.settings.husLaering);

function remember(d, truth) {
  const m = d.omrids_maalt; if (!truth || !m || !d.adresse?.adresse) return;
  state.settings.husLaering = learn(state.settings.husLaering, { adr: d.adresse.adresse.toLowerCase(), truth: Math.round(truth.m2 * 10) / 10, kilde: truth.kilde, vaegt: truth.vaegt, seg: m.seg, kort: m.kort, bbr: m.bbr, key: m.key, forsoeg: m.forsoeg });
  save("settings");
}
/** Find huset selv – med lært korrektion – og lær af det, hvis to uafhængige kilder er enige. */
export async function autoHouseSmart(d, { api }) {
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
    bebygget: { BBR: m.bbr || b.bebygget_m2, Kortet: m.kort, Luftfotoet: m.luftfoto, Salgsopstillingen: s.bebygget, "Dit omrids": man },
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
