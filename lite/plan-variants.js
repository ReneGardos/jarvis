// Planforslag: samme hus og samme rum – lagt ud på flere måder – og en vurdering af hver:
// stuen mod sol (syd/vest), indgang mod vejen, terrasse mod haven, soverum mod den kølige side, køkken med vindue.
// Det er det, de AI-baserede plantegningsværktøjer gør: generér flere, mål dem, og lad brugeren vælge. Rene funktioner.
import { houseFromDossier } from "./ejendom.js";
import { roomFacades } from "./interior.js";
import { northOf } from "./sun.js";

export const VALG = [["a", false, false], ["b", true, false], ["c", false, true], ["d", true, true]].flatMap(([id, flipX, flipY]) => [{ id, flipX, flipY, indgang: "" }, { id: id + "m", flipX, flipY, indgang: "midt" }]);
const RET = (n, f) => { const s = -(f.nx * n[0] + f.ny * n[1]), e = f.nx * n[1] - f.ny * n[0]; return { syd: s, vest: -e, navn: Math.abs(s) >= Math.abs(e) ? (s > 0 ? "syd" : "nord") : e > 0 ? "øst" : "vest" }; };

/** Vurder en færdig model. Returnerer { score (0-100), grunde: [tekst], fakta }. */
export function scorePlan(m) {
  const n = northOf(m), rooms = roomFacades(m), grunde = [], ap = m.site?.addrPt || null; let pts = 0, max = 0;
  const best = (r, key) => r.facader.reduce((q, f) => Math.max(q, RET(n, f)[key] * Math.min(1, f.len / 3000) * (f.vindue || f.bredDoer ? 1 : 0.4)), -1);
  const stue = rooms.filter((r) => /stue|alrum/i.test(r.navn)).sort((a, b) => b.areal - a.areal)[0];
  if (stue) { max += 35; const s = best(stue, "syd"), v = best(stue, "vest"), val = Math.max(s, v * 0.75, 0); pts += 35 * val;
    const f = [...stue.facader].sort((a, b) => b.len - a.len)[0]; grunde.push(val > 0.6 ? (s >= v * 0.75 ? "Stuen vender mod syd – sol det meste af dagen" : "Stuen har vinduer mod vest – eftermiddags- og aftensol") : val > 0.25 ? "Stuen får nogen sol" : `Stuen vender mod ${f ? RET(n, f).navn : "nord"} – lidt direkte sol`); }
  const terr = rooms.flatMap((r) => r.facader.filter((f) => f.bredDoer))[0];
  if (terr) { max += 15; const t = RET(n, terr), val = Math.max(t.syd, t.vest * 0.8, 0); pts += 15 * val; if (val > 0.6) grunde.push(`Terrassedør mod ${t.navn}`); }
  const ind = rooms.filter((r) => /entr|gang/i.test(r.navn)).flatMap((r) => r.facader.filter((f) => f.doer))[0] || rooms.flatMap((r) => r.facader.filter((f) => f.doer))[0];
  if (ind && ap) { max += 25; const xs = m.walls.flatMap((w) => [w.x1, w.x2]), ys = m.walls.flatMap((w) => [w.y1, w.y2]), c = [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
    const dv = [ap[0] - c[0], ap[1] - c[1]], L = Math.hypot(...dv) || 1, mod = (ind.nx * dv[0] + ind.ny * dv[1]) / L, val = mod > 0.6 ? mod : mod > -0.35 ? 0.45 : 0; pts += 25 * val;
    grunde.push(mod > 0.6 ? "Indgangen vender mod vejen" : mod > -0.35 ? "Indgangen ligger i gavlen, på siden af huset" : "Indgangen vender væk fra vejen");
    if (terr) { max += 10; const tv = -(terr.nx * dv[0] + terr.ny * dv[1]) / L; pts += 10 * Math.max(0, tv); if (tv > 0.6) grunde.push("Terrassen ligger mod haven, væk fra vejen"); } }
  const sov = rooms.filter((r) => /værelse|vaerelse|sove/i.test(r.navn));
  if (sov.length) { max += 10; const koel = sov.reduce((q, r) => q + Math.max(0, -best(r, "syd"), 0.3 * (1 - Math.max(0, best(r, "syd")))), 0) / sov.length; pts += 10 * Math.min(1, koel); if (koel > 0.6) grunde.push("Soverummene ligger mod den kølige side"); }
  const fejl = (m.meta?.rumtjek || []).filter((c) => c.ophold && !c.ok); max += 5; pts += Math.max(0, 5 - 2.5 * fejl.length); if (fejl.length) grunde.push(`${fejl.length} bemærkning${fejl.length > 1 ? "er" : ""} i rumtjekket`);
  return { score: Math.round((pts / (max || 1)) * 100), grunde };
}

/** Alle planforslag for ejendommen, bedste først. */
export function planVariants(d) {
  const out = [];
  for (const v of VALG) { try { const m = houseFromDossier({ ...d, planValg: v }).model, s = scorePlan(m); out.push({ id: v.id, valg: { flipX: v.flipX, flipY: v.flipY, indgang: v.indgang }, type: v.indgang === "midt" ? "Indgang midt på langsiden" : "Indgang i gavlen", model: m, ...s }); } catch (e) { console.warn("planforslag:", e); } }
  out.sort((a, b) => b.score - a.score);
  // ens resultater (symmetrisk hus) slås sammen
  return out.filter((x, i) => !out.slice(0, i).some((y) => y.score === x.score && y.grunde.join() === x.grunde.join() && y.type === x.type) || i === 0).slice(0, 6);
}
/** Vælg selv det bedste forslag, medmindre brugeren har valgt. Returnerer det valgte forslag eller null. */
export function pickBestPlan(d) {
  if (d.planValg?.bruger) return null;
  const vs = planVariants(d); if (!vs.length) return null;
  d.planValg = { ...vs[0].valg, auto: true, score: vs[0].score }; return vs[0];
}
