// Fra adresse til færdige tal: ét opslag i offentlige data bliver til en købscase eller en ejendom. Kun tal, kilderne har; resten står tomt.
import { state, save } from "./core.js";
import { normalizeEstate, num } from "./estates.js";
import { adrKey, kortNavn, sammeEjd } from "./ejd.js";
import { buildPlan, renoQuick } from "./reno-plan.js";

const N = (v) => (num(v) > 0 ? num(v) : null);
/** Dossieret fra serveren → de felter, ejendomssiderne bruger, hver med sin kilde. Ren funktion. */
export function felterFraData(d = {}) {
  const b = (d.bygninger || []).filter((x) => !String(x.anvendelse_kode || "").startsWith("9")).sort((x, y) => (N(y.bolig_m2) || 0) - (N(x.bolig_m2) || 0))[0] || {}, a = d.salg?.adresse || {}, m = d.salg?.marked || {}, f = {}, kilder = {};
  const set = (k, v, kilde) => { if (v != null && v !== "" && f[k] == null) { f[k] = v; kilder[k] = kilde; } };
  set("adresse", d.adresse?.adresse, "adresseregistret");
  set("boligareal", N(b.bolig_m2), "BBR"); set("boligareal", N(a.boligareal), "Boligsiden"); set("grund", N(d.matrikel?.grundareal), "Matriklen"); set("grund", N(a.grundareal), "Boligsiden");
  set("opfoert", N(b.opfoert), "BBR"); set("opfoert", N(a.byggeaar), "Boligsiden"); set("energimaerke", a.energimaerke, "Boligsiden");
  set("koebspris", N(a.til_salg?.pris), "Boligsiden"); if (N(m.median_kvm_pris) && (m.antal || 0) >= 3) set("m2pris", N(m.median_kvm_pris), `${m.antal} solgte villaer i postnummeret`);
  if (d.byggeret?.rest_m2 != null) set("byggeret_rest_m2", Math.max(0, Math.round(d.byggeret.rest_m2)), "lokalplan og grund");
  const h = (a.handler || []).filter((x) => N(x.pris) && x.dato && !/famil/i.test(x.type || "")).sort((x, y) => String(y.dato).localeCompare(String(x.dato)))[0];
  return { felter: f, kilder, sidst_solgt: h ? { pris: N(h.pris), dato: String(h.dato).slice(0, 10) } : null, til_salg: !!N(a.til_salg?.pris), adresse: f.adresse || "" };
}
/** Købscase ud fra data. Renoveringen er handlingsplanens overslag efter alder og energimærke. Tilbygning foreslås ikke, før den kan betale sig. */
export function caseFraData(x, { selv = true } = {}) {
  const c = { ...x.felter }, kilder = { ...x.kilder };
  if (c.boligareal && c.opfoert && c.opfoert < 2005) { const r = renoQuick({ boligareal: c.boligareal, opfoert: c.opfoert, energimaerke: c.energimaerke }, selv ? "selv" : "haandvaerker"); if (r?.renovering) { c.renovering = r.renovering; c.standard = r.standard; kilder.renovering = kilder.standard = "handlingsplanen"; } }
  c.tilbyg_m2 = 0; return { case: c, kilder };
}
export function ejendomFraData(x) {
  const f = x.felter, s = x.sidst_solgt;
  return normalizeEstate({ navn: kortNavn(x.adresse), adresse: x.adresse, type: "bolig", status: "ejet", boligareal: f.boligareal, grund: f.grund, ...(s ? { koebspris: s.pris, koebsdato: s.dato } : {}), ...(f.m2pris && f.boligareal ? { vaerdi: Math.round((f.m2pris * f.boligareal) / 1000) * 1000, vaerdi_dato: new Date().toISOString().slice(0, 10) } : {}) });
}
/** Hent data for adressen. Mangler m²-prisen, bruges kommunens gennemsnit. Kaster en læselig fejl. */
export async function hentData(adresse, api) {
  const d = await api(`/api/property/dossier?adresse=${encodeURIComponent(adresse)}`, { timeoutMs: 60000 }), x = felterFraData(d); if (!x.adresse) x.adresse = x.felter.adresse = adresse;
  const st = (state.settings.ejendom ||= {}); st.adresse = x.adresse; st.last = d; save("settings");
  if (!x.felter.m2pris) try { const m = await api(`/api/property/lookup?${new URLSearchParams({ adresse })}`, { timeoutMs: 30000 }); if (N(m.marked?.m2_pris)) { x.felter.m2pris = N(m.marked.m2_pris); x.kilder.m2pris = `gennemsnit i ${m.marked.omraade}`; } } catch (e) { console.warn("m²-pris:", e); }
  return x;
}
/** Udfyld det, der mangler i en case. Brugerens egne tal røres ikke. → { case, kilder, nye: [felt] } */
export function udfyld(c = {}, kilder = {}, x) { const ny = caseFraData(x), ud = { ...c }, k = { ...kilder }, nye = []; for (const [f, v] of Object.entries(ny.case)) if (f !== "adresse" && f !== "tilbyg_m2" && !(num(ud[f]) > 0) && !(k[f] === "dig" && ud[f] != null)) { ud[f] = v; k[f] = ny.kilder[f]; nye.push(f); } if (ud.adresse == null) ud.adresse = x.adresse; return { case: ud, kilder: k, nye }; }

/** Hvad skriver brugeren i feltet? → { slags: "kendt"|"adresse"|"annonce"|"spoerg", p?, side? }. Ren funktion. */
export function tolk(tekst, L = []) {
  const t = String(tekst || "").trim(), lav = t.toLowerCase(); if (!t) return { slags: "tom" };
  const side = /byggesag|byggetilladelse|kommunen/.test(lav) ? "byggesag" : /tegning|plantegning/.test(lav) ? "tegning" : /købscase|bud|byde/.test(lav) ? "bolig" : /drift|lån|leje|udgift/.test(lav) ? "ejendomme" : null, spm = /\?|^(hvad|hvordan|hvor|hvornår|hvilken|hvilke|kan|skal|bør|er|find|vis|lav|giv|regn|sammenlign)\b/.test(lav);
  if (t.length > 60 && /\d{3}\.\d{3}|\bmio\b/.test(lav) && /m²|m2|kvm/.test(lav)) return { slags: "annonce" };
  const p = L.find((x) => sammeEjd(x.adresse, t)) || L.find((x) => x.navn && lav.includes(x.navn.toLowerCase()));
  if (p && !spm && t.length < 90) return { slags: "kendt", p, side };
  if (adrKey(t) && !spm && t.length < 90) return { slags: "adresse" };
  return { slags: "spoerg" };
}

/** Handlingsplanen → budgetposter til en byggesag: én post pr. arbejde, maskiner og uforudset. Ren funktion. */
export function budgetFraPlan(p) {
  if (!p?.ok) return []; const L = p.arbejder.map((a) => ({ id: "rp-" + a.id, tekst: a.navn, budget: Math.round(p.selv ? (a.kun_autoriseret ? a.haandvaerker : a.mat_brugt + a.autoriseret) : a.haandvaerker), brugt: 0 })).filter((x) => x.budget > 0), m = p.selv ? p.maskiner.reduce((s, x) => s + x.pris, 0) : p.maskiner.find((x) => x.id === "container")?.pris || 0;
  if (m) L.push({ id: "rp-maskiner", tekst: p.selv ? "Maskiner og container" : "Container", budget: Math.round(m), brugt: 0 }); L.push({ id: "rp-buffer", tekst: `Uforudsete udgifter (${p.budget.buffer_pct} %)`, budget: p.budget.buffer, brugt: 0, buffer: true }); return L;
}
/** Planen for sagens hus: brugerens gemte valg, hvis de findes, ellers efter arbejdets art. */
export function planTil(sag, post) {
  const c = post?.bolig?.case || {}, e = post?.ejendom, areal = num(e?.boligareal) || num(c.boligareal); if (!areal) return null;
  const gemt = Object.entries(state.settings.bolig?.planer || {}).find(([k]) => sammeEjd(k, sag.adresse))?.[1]; if (!gemt && !["tag", "ombyg", "anvendelse"].includes(sag.arbejde)) return null;
  return { gemt: !!gemt, plan: buildPlan({ boligareal: areal, opfoert: c.opfoert || post?.mappe?.bygninger?.[0]?.opfoert, energimaerke: c.energimaerke, projekter: sag.arbejde === "tag" ? "tag" : "", ...(gemt || {}) }) };
}

