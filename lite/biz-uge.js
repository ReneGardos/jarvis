// Forretningsmotoren: en ny forretningsidé hver uge, når brugeren selv har bedt om det. Kører højst én gang om ugen, mens appen er åben, med den
// gratis AI, og lægger resultatet under "Venter på dig". Intet sendes, og det stopper, når brugeren siger til.
import { save, state } from "./core.js";
import * as H from "./biz-kort.js";
const tx = (v, n = 300) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n), UGE = 6.5 * 864e5, IGEN = 6 * 36e5;
const saet = (x) => { state.settings.bizUge = x; save("settings"); };
export async function uge(a, deps, { ideer, seneste }) {
  const u = state.settings.bizUge;
  if (a.handling === "stop") { if (!u) return { ok: true, text: "Der kommer ikke nogen ugentlige idéer." }; saet(null); return { ok: true, text: "Jeg kommer ikke længere med en ny idé hver uge." }; }
  if (a.handling === "vis") { const b = seneste(); if (u?.ny) saet({ ...u, ny: null }); return b ? { ok: true, lead: "", text: b.ideer.slice(0, 3).map((i, n) => `${n + 1}. ${i.navn} (${i.score.total}/100)`).join("; "), html: H.ideerHtml(b) } : { ok: false, text: u ? "Der er ikke en ny idé endnu." : "Skriv “giv mig en ny forretningsidé hver uge”, så går jeg i gang." }; }
  const krav = tx(a.krav, 300); saet({ krav, t: Date.now(), sidst: 0, ny: null });
  const r = await ideer({ krav: krav || "en forretning, én person kan starte for få penge", uge: true }, deps); if (r.ok) saet({ ...state.settings.bizUge, sidst: Date.now() });
  return { ...r, ok: true, text: `Du får nye idéer én gang om ugen, når appen er åben. De ligger under “Venter på dig”. Stop det med “stop de ugentlige idéer”. ${r.ok ? `De første: ${r.text}` : `Den første kom ikke i dag: ${r.text}`}` };
}
let igang = false;
/** Ved opstart. → navnet på den bedste nye idé, eller "" */
export async function tjek(deps, { ideer }, nu = Date.now()) {
  const u = state.settings.bizUge; if (igang || !u || nu - (u.sidst || 0) < UGE || nu - (u.proevet || 0) < IGEN || !deps.isConnected?.()) return ""; igang = true; saet({ ...u, proevet: nu });
  try { const r = await ideer({ krav: u.krav || "en forretning, én person kan starte for få penge", uge: true }, { ...deps, progress: () => {} }); if (!r.ok || !state.settings.bizUge) return ""; const b = state.biz.find((x) => x?.slags === "ideer" && x.uge), i = b?.ideer[0]; saet({ ...state.settings.bizUge, sidst: nu, ny: i ? { navn: i.navn, point: i.score.total } : null }); return i?.navn || ""; } catch { return ""; } finally { igang = false; }
}
