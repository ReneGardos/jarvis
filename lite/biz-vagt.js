// Forretningsmotoren holder øje med offentlige udbud, når brugeren selv har bedt om det. Højst én søgning pr. emne om dagen, mens appen er åben.
// Ingen AI, intet sendes nogen steder hen, og det stopper, når brugeren siger til.
import { save, state } from "./core.js";
import * as H from "./biz-kort.js";
const L = (v) => (Array.isArray(v) ? v : []), tx = (v, n = 300) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n), norm = (t) => tx(t, 200).toLowerCase();
export const MAKS = 5, PAUSE = 20 * 36e5;
const vagter = () => L(state.settings.bizVagt), gem = (l) => { state.settings.bizVagt = l.slice(0, MAKS); save("settings"); };
/** Åbne udbud fra TED, tidligste frist først. → { l } eller { fejl } */
export async function hentUdbud(emne, deps) {
  let r; try { r = await deps.api.post("/api/intel/search", { query: `offentlige udbud ${emne}`, depth: "quick", providers: ["ted"], categories: ["osint"] }, { timeoutMs: 45000 }); } catch (e) { return { fejl: tx(e.message, 160) || "intet svar" }; }
  const nu = new Date().toISOString().slice(0, 10), l = L(r?.results).filter((x) => x.provider === "ted").map((x) => ({ titel: tx(x.title, 200), url: tx(x.url, 300), koeber: tx(x.meta?.buyer || (x.snippet || "").match(/Køber: ([^.]+)/)?.[1], 120), frist: x.meta?.deadline || (x.snippet || "").match(/tilbud: (\d{4}-\d\d-\d\d)/)?.[1] || "", udgivet: x.published || "" })).filter((x) => !x.frist || x.frist >= nu).sort((x, y) => (x.frist || "9").localeCompare(y.frist || "9"));
  const nede = L(r?.providers).find((p) => p.id === "ted" && (p.error || p.state === "error")); return !l.length && nede ? { fejl: tx(nede.error || nede.info, 160) || "intet svar" } : { l };
}
const find = (emne) => { const n = norm(emne); return n ? vagter().find((x) => norm(x.emne) === n) || vagter().find((x) => norm(x.emne).includes(n) || n.includes(norm(x.emne))) : vagter().length === 1 ? vagter()[0] : null; };
export async function vagt(a, deps) {
  const emne = tx(a.emne, 90), l = vagter(), navne = () => l.map((x) => x.emne).join(", ");
  if (a.handling === "liste") return { ok: true, lead: "", text: l.length ? `Jeg holder øje med udbud om ${navne()}.` : "Jeg holder ikke øje med nogen udbud. Skriv fx “hold øje med udbud om rengøring”.", ...(l.length ? { html: H.vagtHtml(l) } : {}) };
  if (a.handling === "stop") { const v = find(emne); if (!v && !(!emne && l.length)) return { ok: false, text: l.length ? `Jeg holder ikke øje med udbud om ${emne}. Jeg holder øje med ${navne()}.` : "Jeg holder ikke øje med nogen udbud." }; if (!v) { gem([]); return { ok: true, text: "Jeg holder ikke længere øje med udbud." }; } gem(l.filter((x) => x !== v)); return { ok: true, text: `Jeg holder ikke længere øje med udbud om ${v.emne}.` }; }
  if (a.handling === "nye") { const v = find(emne); if (!v) return { ok: false, text: l.length ? `Hvilke? Jeg holder øje med ${navne()}.` : "Jeg holder ikke øje med nogen udbud endnu." }; const nye = L(v.nye); if (!nye.length) return { ok: true, lead: "", text: `Der er ikke kommet nye udbud om ${v.emne}${v.sidst ? ` siden ${new Date(v.sidst).toLocaleDateString("da-DK")}` : ""}.` }; v.nye = []; gem(l); return { ok: true, lead: "", text: `${nye.length} nye udbud om ${v.emne}: ${nye.slice(0, 5).map((x) => `${x.titel}${x.frist ? ` (frist ${x.frist})` : ""}`).join("; ")}.`, html: H.udbudHtml(`${v.emne} – nye`, nye) }; }
  if (emne.length < 3) return { ok: false, text: "Hvad skal udbuddene handle om? Fx “hold øje med udbud om rengøring”." }; if (!deps.isConnected?.()) return { ok: false, text: "Log ind under Konto, så kan jeg holde øje." };
  if (l.some((x) => norm(x.emne) === norm(emne))) return { ok: true, text: `Jeg holder allerede øje med udbud om ${emne}.` }; if (l.length >= MAKS) return { ok: false, text: `Jeg kan holde øje med ${MAKS} emner. Stop et af dem først: ${navne()}.` };
  const r = await hentUdbud(emne, deps); if (r.fejl) return { ok: false, text: `Udbudsdatabasen svarede ikke, så jeg er ikke gået i gang: ${r.fejl}` };
  gem([...l, { emne, kendt: r.l.map((x) => x.url), nye: [], t: Date.now(), sidst: Date.now() }]);
  return { ok: true, lead: "", text: `Jeg holder øje med udbud om ${emne} og kigger én gang om dagen, når appen er åben. Nye udbud står under “Venter på dig”. ${r.l.length ? `Lige nu er der ${r.l.length} åbne.` : "Lige nu er der ingen åbne."} Stop det med “stop med at holde øje med udbud om ${emne}”.`, html: H.udbudHtml(emne, r.l) };
}
let igang = false;
/** Kaldes ved opstart, og når appen åbnes igen. Fejler stille: næste forsøg er tidligst om en time. → antal nye udbud */
export async function tjek(deps, nu = Date.now()) {
  if (igang || !deps.isConnected?.()) return 0; igang = true; let antal = 0;
  try {
    for (const v of vagter().filter((x) => nu - (x.sidst || 0) > PAUSE && nu - (x.proevet || 0) > 36e5)) {
      const r = await hentUdbud(v.emne, deps), nuv = vagter().find((x) => x.emne === v.emne); if (!nuv) continue;      // stoppet imens
      nuv.proevet = nu; if (!r.fejl) { const k = new Set(L(nuv.kendt)), ny = r.l.filter((x) => !k.has(x.url)); antal += ny.length; nuv.nye = [...ny, ...L(nuv.nye)].slice(0, 20); nuv.kendt = [...ny.map((x) => x.url), ...L(nuv.kendt)].slice(0, 200); nuv.sidst = nu; }
      gem(vagter());
    }
  } finally { igang = false; } return antal;
}
