// "Find den bedste løsning": Jarvis prøver husets retning, vinduernes størrelse og materialerne mod hinanden, sorterer efter det, man vægter,
// og regner de bedste helt igennem. Planløsningen og arealet ændres ikke. Rene funktioner (ingen DOM); ingen AI.
import { klima, klimaForslag, noegle, retninger } from "./analyse.js";
import { validateModel, wallGeom } from "./cad.js";

export const MAAL = {
  balance: { navn: "Bedst samlet", v: { lys: 1, sol: 0.7, klima: 1, pris: 0.8 } },
  lys: { navn: "Mest lys og sol", v: { lys: 1.6, sol: 1.2, klima: 0.3, pris: 0.2 } },
  klima: { navn: "Mindst klimaaftryk", v: { lys: 0.3, sol: 0.2, klima: 2, pris: 0.2 } },
  pris: { navn: "Lavest pris", v: { lys: 0.25, sol: 0.2, klima: 0.3, pris: 2 } },
};
const klon = (x) => JSON.parse(JSON.stringify(x)), VINDUER = [[1, ""], [1.25, "Bredere vinduer, hvor der er plads"], [1.5, "Meget bredere vinduer, hvor der er plads"]];

/** Gør vinduerne bredere, uden at de rammer hjørner, indervægge eller hinanden. → { m, antal } */
export function bredereVinduer(m0, faktor) {
  const m = klon(m0), ext = m.walls.filter((w) => w.type !== "int"); let antal = 0;
  const lag = (O, w, ints) => {
    if (!Array.isArray(O) || w.bue) return; const g = wallGeom(w), pos = (x, y) => (x - w.x1) * g.ux + (y - w.y1) * g.uy, fra = (x, y) => Math.abs((x - w.x1) * g.nx + (y - w.y1) * g.ny);
    const stop = ints.flatMap((i) => [[i.x1, i.y1], [i.x2, i.y2]].filter(([x, y]) => fra(x, y) < (w.thickness || 300) / 2 + (i.thickness || 100) + 20).map(([x, y]) => [pos(x, y), (i.thickness || 100) / 2 + 150]));
    for (const o of O) { if (o.type !== "window" || o.width < 800) continue;
      let plads = Math.min(o.pos - 500, g.len - o.pos - 500); for (const [p, fri] of stop) plads = Math.min(plads, Math.abs(p - o.pos) - fri); for (const q of O) if (q !== o) plads = Math.min(plads, Math.abs(q.pos - o.pos) - q.width / 2 - 250);
      const b = Math.min(3600, Math.floor(Math.min(o.width * faktor, 2 * plads) / 100) * 100); if (b >= o.width + 100) { o.width = b; antal++; } }
  };
  const ints = m.walls.filter((w) => w.type === "int"); for (const w of ext) lag(w.openings, w, ints);
  for (const l of Object.values(m.levels || {})) (l.ext || []).forEach((O, i) => ext[i] && lag(O, ext[i], l.walls || ints));
  return { m, antal };
}
/** Den samlede karakter. nu = tallene for tegningen, som den er. Højere er bedre. */
export function karakter(t, nu, v) {
  const p0 = nu.pris || t.pris || 1; return v.lys * (t.dagslys / 100) + v.sol * Math.min(1, (t.sol ?? t.have ?? 0) / 8) + v.klima * ((nu.klima - t.klima) / 1.5) + v.pris * (t.pris ? ((p0 - t.pris) / p0) * 4 : 0) - 0.6 * Math.max(0, t.fejl - nu.fejl);
}
/**
 * Søg. En generator, så siden kan vise, hvor langt den er: yield { gjort, ialt }, og til sidst returneres { nu, proevet, punkter, bedste }.
 * maa: hvad der må ændres. punkter er hurtige overslag; tallene i bedste er regnet på det færdige hus. bedste = én pr. mål, uden gengangere.
 */
export function* findBedste(m0, maa = { retning: true, vinduer: true, materialer: true }) {
  const { varianter: _v, ...m } = m0; void _v; const nu = noegle(m), T = [], b0 = klima(m).total;
  // 1. Retninger, der kan lade sig gøre – også dem, der ikke giver mere sol, for naboerne kan tage lyset
  const R = (maa.retning ? retninger(m).alle : [{ v: 0 }]).filter((q) => q.v === 0 || q.model).map((q) => ({ v: q.v, m: q.model || m }));
  // 2. Materialer: byg op ét valg ad gangen. Fjernvarme er ikke med, for den afhænger af vejen
  const K = [{ id: [], navn: [], klima: 0, pris: 0, adv: [] }]; if (maa.materialer) { let x = m; for (let i = 0; i < 4; i++) { const f = klimaForslag(x).forslag.find((q) => q.id !== "fjv" && !K.at(-1).id.includes(q.id) && !(q.id.startsWith("ext") && K.at(-1).id.some((z) => z.startsWith("ext")))); if (!f) break; const p = K.at(-1); x = f.model; K.push({ id: [...p.id, f.id], navn: [...p.navn, f.navn], klima: f.total - b0, pris: p.pris + (f.pris || 0), adv: [...p.adv, ...(f.advarsel ? [f.advarsel] : [])] }); } }
  const VD = maa.vinduer ? VINDUER : VINDUER.slice(0, 1), ialt = R.length * VD.length; let gjort = 0; yield { gjort, ialt };
  for (const r of R) for (const [f, navn] of VD) {
    const w = f === 1 ? { m: r.m, antal: 1 } : bredereVinduer(r.m, f); gjort++;
    if (w.antal && !validateModel(w.m).errors.length) { const t = !r.v && f === 1 ? nu : noegle(w.m); for (const k of K) T.push({ r: r.v, f, k, base: w.m, valg: [...(r.v ? [`Huset drejet ${r.v}°`] : []), ...(navn ? [navn] : []), ...k.navn], tal: { ...t, klima: Math.round((t.klima + k.klima) * 100) / 100, pris: t.pris == null ? null : t.pris + k.pris } }); }
    yield { gjort, ialt };
  }
  const lavet = new Map(), byg = (q) => { const id = `${q.r}|${q.f}|${q.k.id.join()}`; if (lavet.has(id)) return lavet.get(id); let x = q.base; for (const n of q.k.id) { const f = klimaForslag(x).forslag.find((z) => z.id === n); if (f) x = f.model; } const u = validateModel(x).errors.length ? null : { id, valg: q.valg, advarsler: q.k.adv, model: x, tal: noegle(x) }; lavet.set(id, u); return u; };
  const bedste = []; for (const [maal, M] of Object.entries(MAAL)) {
    // De tre bedste overslag regnes igennem, og den bedste af dem vinder
    const s = [...T].sort((a, b) => karakter(b.tal, nu, M.v) - karakter(a.tal, nu, M.v)).slice(0, 3).map((q) => (q.valg.length ? byg(q) : { id: "nu", valg: [], advarsler: [], model: m, tal: nu })).filter(Boolean).sort((a, b) => karakter(b.tal, nu, M.v) - karakter(a.tal, nu, M.v))[0]; yield { gjort, ialt };
    if (!s) continue; const har = bedste.find((q) => q.id === s.id); if (har) har.maal.push(maal); else bedste.push({ ...s, maal: [maal] });
  }
  return { nu, proevet: T.length, punkter: T.map((q) => ({ klima: q.tal.klima, dagslys: q.tal.dagslys, sol: q.tal.sol, pris: q.tal.pris, nu: !q.valg.length })), bedste };
}
/** Alle løsninger i ét billede: klimaaftryk vandret, dagslys lodret. Øverst til venstre er bedst. */
export function punktSVG(S) {
  const P = [...S.punkter, ...S.bedste.map((q) => q.tal)], X = P.map((p) => p.klima), Y = P.map((p) => p.dagslys), x0 = Math.floor(Math.min(...X) * 2) / 2, x1 = Math.max(x0 + 1, Math.ceil(Math.max(...X) * 2) / 2), y0 = Math.max(0, Math.floor(Math.min(...Y) / 10) * 10 - 5), y1 = Math.max(y0 + 15, Math.min(105, Math.ceil(Math.max(...Y) / 10) * 10 + 5)), W = 340, H = 230, L = 42, B = 40, sx = (v) => L + ((v - x0) / (x1 - x0)) * (W - L - 14), sy = (v) => 14 + ((y1 - v) / (y1 - y0)) * (H - B - 14), t = (x, y, s, a = "middle", o = "") => `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" text-anchor="${a}" ${o}>${s}</text>`, dk = (v) => String(Math.round(v * 10) / 10).replace(".", ",");
  let g = ""; const trin = (x1 - x0) > 3 ? 1 : 0.5; for (let v = x0; v <= x1 + 0.01; v += trin) g += `<path d="M${sx(v).toFixed(1)} 14V${H - B}" stroke="currentColor" opacity=".12"/>${t(sx(v), H - B + 14, dk(v))}`; for (let v = Math.ceil(y0 / 10) * 10; v <= Math.min(100, y1); v += y1 - y0 > 50 ? 20 : 10) g += `<path d="M${L} ${sy(v).toFixed(1)}H${W - 14}" stroke="currentColor" opacity=".12"/>${t(L - 5, sy(v) + 3.5, `${v} %`, "end")}`;
  const krav = 6; if (krav > x0 && krav < x1) g += `<path d="M${sx(krav).toFixed(1)} 14V${H - B}" stroke="#d9534a" stroke-dasharray="4 3"/>`;
  g += S.punkter.map((p) => `<circle cx="${sx(p.klima).toFixed(1)}" cy="${sy(p.dagslys).toFixed(1)}" r="3.5" fill="currentColor" opacity=".32"/>`).join("") + `<circle cx="${sx(S.nu.klima).toFixed(1)}" cy="${sy(S.nu.dagslys).toFixed(1)}" r="6" fill="none" stroke="currentColor" stroke-width="2"/>`;
  g += S.bedste.filter((q) => q.id !== "nu").map((q) => `<circle cx="${sx(q.tal.klima).toFixed(1)}" cy="${sy(q.tal.dagslys).toFixed(1)}" r="9" fill="#23894f"/>${t(sx(q.tal.klima), sy(q.tal.dagslys) + 3.8, S.bedste.indexOf(q) + 1, "middle", 'style="fill:#fff;font-weight:700"')}`).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" class="fb-svg" role="img" aria-label="Klimaaftryk og dagslys for alle prøvede løsninger" font-size="10.5" font-family="inherit"><g fill="currentColor">${g}${t((L + W - 14) / 2, H - 6, "Klimaaftryk (kg CO₂ pr. m² pr. år)")}</g></svg>`;
}
