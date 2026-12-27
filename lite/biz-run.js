// Forretningsmotoren i chatten: udfører biz_-værktøjerne, gemmer projekterne i state.biz og giver opgaver videre til resten af Jarvis.
// Research går gennem Intelligence Engine (/api/intel/search) og ellers websøgning eller Wikipedia. Alt, der sendes videre, kræver et tryk på Udfør.
import { save, serverAccess, state, uid } from "./core.js";
import { estTokens } from "./budget.js";
import * as R from "./biz-regn.js";
import * as S from "./biz-score.js";
import { AGENTER, LABS, labAf, raad, TRIN } from "./biz-labs.js";
import * as P from "./biz-projekt.js";
import * as M from "./biz-motor.js";
import * as H from "./biz-kort.js";
import { faktisk, startMaaned } from "./biz-opfoelg.js";
const L = (v) => (Array.isArray(v) ? v : []), tx = (v, n = 300) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n);
const alle = () => (state.biz ||= []), projekter = () => alle().filter((x) => x?.slags === "projekt");
export const MAKS = 200;
function gem() { if (alle().length > MAKS) { const p = projekter(), a = alle().filter((x) => x.slags !== "projekt").sort((x, y) => y.createdAt - x.createdAt); state.biz = [...p, ...a.slice(0, Math.max(20, MAKS - p.length))]; } save("biz"); }
function aktiver(p) { if (state.settings.bizAktiv !== p.id) { state.settings.bizAktiv = p.id; save("settings"); } }
const seneste = (slags) => alle().filter((x) => x?.slags === slags).sort((a, b) => b.createdAt - a.createdAt)[0] || null;
/** Det aktive projekt; en forretningsplan fra business_plan bliver til et projekt første gang, der regnes videre på den. */
function projekt(navn = "", { fraPlan = true } = {}) {
  const p = P.findProjekt(alle(), navn, state.settings.bizAktiv), pl = L(state.settings.bizPlans).find((x) => x.id === state.settings.bizActive) || L(state.settings.bizPlans).at(-1);
  if (navn || !fraPlan || !pl || projekter().some((x) => x.planId === pl.id) || (p && p.updatedAt > (pl.created || 0))) return p; const ny = P.fraPlan(pl); alle().unshift(ny); aktiver(ny); gem(); return ny;
}

// ---------------- Kørsel: tæl kald, vis fremdrift, stop ----------------
let stop = false; export const stopNu = () => { stop = true; };
const cache = new Map(), TID = 6 * 36e5;
function vaerk(deps) {
  const k = { t: Date.now(), kald: 0, tokens: 0, trin: {} }; stop = false;
  const ai = async (m, o) => { if (!deps.generate) throw new Error("Ingen AI-model er klar"); if (stop) throw new Error("Stoppet"); k.kald++; const r = await deps.generate(m, o); k.tokens += estTokens(m) + Math.ceil(String(r || "").length / 3); return r; };
  const soeg = async (q, { kategorier = null } = {}) => {
    const n = S.norm(q), h = cache.get(n); if (h && Date.now() - h.t < TID) return h.k; let ud = [];
    if (deps.isConnected?.()) {
      try { const r = await deps.api.post("/api/intel/search", { query: tx(q, 300), depth: "quick", ...(kategorier ? { categories: kategorier } : {}) }, { timeoutMs: 60000 }); ud = S.rensKilder(r?.results); } catch { /* næste kilde */ }
      if (ud.length < 3) try { const r = await deps.api.search(q); ud = S.samlKilder(ud, S.rensKilder(L(r?.sources))); } catch { /* næste kilde */ }
    }
    if (ud.length < 2) try { const G = await import("./research.js"); ud = S.samlKilder(ud, S.rensKilder((await G.gatherSources(q)).filter((x) => !x.error))); } catch { /* uden kilder siger kortet det */ }
    if (ud.length) { cache.set(n, { t: Date.now(), k: ud }); if (cache.size > 60) cache.delete(cache.keys().next().value); } return ud;
  };
  return { ...deps, generate: ai, soeg, k };
}
/** Kør trin med fremdrift i kortet, og husk, hvordan det gik (de 30 seneste). */
async function arbejd(navn, trin, ctx, d, opt = {}) {
  const r = await M.koer(trin, ctx, { ...opt, afbrudt: () => stop, onTrin: (id, s, alt) => { const i = trin.filter((t) => alt[t.id].status === "kører").map((t) => t.navn); if (i.length) d.progress?.(`${i.join(" · ")} … (${trin.filter((t) => ["klar", "sprunget", "fejl"].includes(alt[t.id].status)).length} af ${trin.length})`, { stop: true }); } });
  d.k.ms = Date.now() - d.k.t; d.k.status = r.status; d.k.navn = navn; d.k.kilder = L(ctx.kilder).length; for (const t of trin) { const s = r.trin[t.id]; if (!s.genbrugt) d.k.trin[t.id] = { navn: t.navn, status: s.status, ms: s.ms || 0, forsoeg: s.forsoeg || 0, ...(s.fejl ? { fejl: s.fejl } : {}) }; }
  state.settings.bizKoer = [{ ...d.k }, ...L(state.settings.bizKoer)].slice(0, 30); save("settings"); return r;
}
const foersteFejl = (r) => Object.values(r.trin).find((s) => s.fejl)?.fejl || "ukendt fejl";
const soegTrin = (qs) => qs.map((q, i) => ({ id: `soeg${i}`, navn: `Søger: ${tx(q, 50)}`, valgfri: true, forsoeg: 0, tid: 75000, run: async (c) => { const f = await c.d.soeg(q); c.kilder = S.samlKilder(c.kilder || [], f, 24); return f.length; } }));
const land = (a) => tx(a.land, 40) || "Danmark";

// ---------------- Idéer ----------------
export async function ideer(a, deps) {
  const gl = seneste("ideer");
  if (gl && !a.emne && !a.krav && (a.vaegte_tekst || a.vaegte || a.kapital)) {      // kun vægte eller beløb er ændret: regnes om uden AI
    const w = a.vaegte_tekst ? S.vaegteFra(a.vaegte_tekst, gl.vaegte) : a.vaegte ? S.vaegte({ ...gl.vaegte, ...a.vaegte }) : gl.vaegte; if (!w && !a.kapital) return { ok: false, text: "Hvad skal vægte mest? Fx “vægt automatisering dobbelt og konkurrence mindre”." };
    const b = { ...gl, id: uid(), vaegte: w || gl.vaegte, kapital: R.laesTal(a.kapital) || gl.kapital, createdAt: Date.now() }; b.ideer = S.rangliste(gl.ideer, { kilder: gl.kilder, kapital: b.kapital, egneVaegte: b.vaegte }); state.biz = [b, ...alle().filter((x) => x.id !== gl.id)]; gem();
    const over = b.ideer.filter((i) => i.score.overBudget).length; return { ok: true, lead: "", text: `Regnet om: ${b.ideer.slice(0, 3).map((i, n) => `${n + 1}. ${i.navn} ${i.score.total}/100`).join(", ")}.${over ? ` ${over} koster mere, end du har.` : ""}`, html: H.ideerHtml(b) };
  }
  const d = vaerk(deps), krav = tx(a.krav || deps.userText, 700), kapital = R.laesTal(a.kapital) || 0, emne = tx(a.emne, 120), pr = state.settings.profile || {}, om = emne || "små virksomheder", ctx = { d, kilder: [] };
  const kendte = [...projekter().filter((p) => p.status === "afvist").map((p) => p.navn), ...L(gl?.ideer).map((i) => i.navn)].slice(0, 12), punkt = Object.entries(S.KRITERIER).filter(([, k]) => !k.kode);
  const r = await arbejd("Idéer", [...soegTrin([`${om} efterspørgsel tendenser ${land(a)}`, `${om} problemer kunder klager mangler`, `${om} forretningsidé priser marked`]),
    { id: "ideer", navn: "Finder og vurderer muligheder", efter: ["soeg0", "soeg1", "soeg2"], run: async (c) => {
      const j = await M.spoergJson(d, "Du finder forretningsmuligheder og vurderer dem nøgternt. Vælg konkrete idéer, som én person kan starte, ikke brede kategorier.", `Ønske: ${krav || emne || "en god forretningsidé"}${emne ? `\nEmne: ${emne}` : ""}\nLand: ${land(a)}${kapital ? `\nPenge til start: højst ${kapital} kr` : ""}\nOm personen: ${tx(`${pr.firma || ""} ${pr.om || ""}`, 500) || "ukendt"}${kendte.length ? `\nForeslå ikke igen: ${kendte.join("; ")}` : ""}${radarTekst()}\n\n${M.VAERKTOEJ.kilder(c)}\n\nGiv 5 idéer. Point 0-10, hvor 10 altid er bedst for ejeren (konkurrence 10 = god plads, regler 10 = få regler).\nForm: {"ideer":[{"navn":"…","beskrivelse":"2 sætninger","kunde":"hvem betaler","problem":"…","model":"fx abonnement","indtaegt":"pris og hvordan","startpris":0,"foerste_skridt":"…","hvorfor_nu":"hvad har ændret sig, så det er en god idé lige nu","risiko":"…","point":{${punkt.map(([k]) => `"${k}":0`).join(",")}},"fund":[{"tekst":"…","kilde":[1],"citat":"…"}]}]}`, 3200);
      const l = S.rangliste(j.ideer, { kilder: c.kilder, kapital }); if (!l.length) throw new Error("AI'en gav ingen brugbare idéer"); return l; } }], ctx, d);
  if (r.trin.ideer.status !== "klar") return { ok: false, text: `Jeg fik ikke idéerne færdige: ${foersteFejl({ trin: { x: r.trin.ideer } })}` };
  const b = { id: uid(), slags: "ideer", ...(a.uge ? { uge: true } : {}), emne: emne || krav.slice(0, 80), kapital, krav, vaegte: S.vaegte(), ideer: r.trin.ideer.res, kilder: ctx.kilder, createdAt: Date.now() }; alle().unshift(b); gem();
  return { ok: true, lead: "", text: `${b.ideer.map((i, n) => `${n + 1}. ${i.navn} (${i.score.total}/100, start ca. ${H.kr(i.startpris)})`).join("; ")}. Point er en vurdering. ${ctx.kilder.length} kilder.`, html: H.ideerHtml(b) + H.koerselHtml(d.k) };
}
export async function sammenlign(a) {
  if (a.modeller || L(a.kun).length) { const p = projekt("", { fraPlan: false }), r = S.sammenlignModeller(`${a.tekst || ""} ${a.oenske || ""}`, { kun: L(a.kun).length ? a.kun.flatMap((k) => (S.MODELLER[k] ? [k] : S.modelAf(k))) : S.modelAf(a.tekst || "").length > 1 ? S.modelAf(a.tekst) : null, kapital: R.laesTal(a.kapital) ?? p?.antagelser?.egenkapital ?? null }); return { ok: true, lead: "", text: `Passer bedst: ${r.raekker.slice(0, 3).map((m) => `${m.navn} (${m.total}/100)`).join(", ")}. Tommelfingerregler, ikke målte tal.`, html: H.modellerHtml(r) }; }
  const b = seneste("ideer"), n = L(a.numre).map(Number).filter((x) => b?.ideer[x - 1]).slice(0, 5); if (!b) return { ok: false, text: "Der er ingen idéer at sammenligne endnu. Bed mig finde nogle først." }; if (n.length < 2) return { ok: false, text: `Vælg mindst to numre mellem 1 og ${b.ideer.length}.` };
  return { ok: true, lead: "", text: n.map((x) => `${x}. ${b.ideer[x - 1].navn}: ${b.ideer[x - 1].score.total}/100`).join("; "), html: H.sammenlignHtml(b, n) };
}

// ---------------- Undersøgelse ----------------
export async function undersoeg(a, deps) {
  const p = projekt(a.projekt || "", { fraPlan: false }), emne = tx(a.emne || (p ? `${p.navn}: ${p.ide}` : ""), 160), type = ["konkurrenter", "leverandoerer"].includes(a.type) ? a.type : "marked"; if (emne.length < 3) return { ok: false, text: "Hvilket marked eller produkt skal jeg undersøge?" };
  const d = vaerk(deps), ctx = { d, kilder: [] }, q = { marked: [`${emne} marked størrelse ${land(a)}`, `${emne} efterspørgsel udvikling tendenser`, `${emne} konkurrenter priser`], konkurrenter: [`${emne} konkurrenter ${land(a)}`, `${emne} priser firmaer`, `${emne} anmeldelser`], leverandoerer: [`${emne} leverandør engros ${land(a)}`, `${emne} producent grossist priser`] }[type];
  const r = await arbejd("Undersøgelse", [...soegTrin(q), { id: "svar", navn: "Læser kilderne", efter: q.map((_, i) => `soeg${i}`), run: async (c) => {
    if (!c.kilder.length) throw new Error("Jeg fandt ingen kilder. Prøv et bredere emne, eller log ind, så jeg kan søge på nettet");
    const j = await M.spoergJson(d, `Du er ${AGENTER[type === "leverandoerer" ? "indkoeb" : "marked"].navn}. Brug kun kilderne.`, `Undersøg: ${emne} (${type}), ${land(a)}.\n\n${M.VAERKTOEJ.kilder(c)}\n\nForm: {"kort":"2-3 sætninger","paastande":[{"tekst":"tal eller fakta","kilde":[1],"citat":"…"}],"konkurrenter":[{"navn":"${type === "leverandoerer" ? "leverandør" : "firma"}, der står i kilderne","pris":"som i kilden","styrker":"…","svagheder":"…"}],"segmenter":["kundegruppe"],"tendenser":["…"],"huller":["hul i markedet"],"mangler":["det, kilderne ikke svarer på"]}`, 2200);
    const fund = S.vurderAlle(j.paastande, c.kilder), l = (k) => M.rensSvar(j, { [k]: ["x"] })[k] || []; return { kort: tx(j.kort, 600), fund, konkurrenter: S.rensKonkurrenter(j.konkurrenter, c.kilder), segmenter: l("segmenter"), tendenser: l("tendenser"), huller: l("huller"), mangler: l("mangler"), bevis: S.bevisScore(fund) }; } }], ctx, d);
  if (r.trin.svar.status !== "klar") return { ok: false, text: `Undersøgelsen blev ikke færdig: ${foersteFejl({ trin: { x: r.trin.svar } })}.` };
  const x = { id: uid(), slags: "research", type, emne: a.emne ? emne : p?.navn || emne, interesse: type === "marked" ? await interesse(emne) : null, ...r.trin.svar.res, kilder: ctx.kilder, createdAt: Date.now() }; alle().unshift(x);
  if (p && !a.emne) { P.laegKilder(p, x.kilder); P.laegFund(p, P.flytNumre(x.fund, x.kilder, p.kilder)); laegKonk(p, P.flytNumre(x.konkurrenter, x.kilder, p.kilder)); P.notér(p, `Undersøgt: ${type}`); } gem();
  return { ok: true, lead: "", text: `${x.kort} ${x.konkurrenter.length ? `Fundet: ${x.konkurrenter.map((k) => `${k.navn}${k.pris ? ` (${k.pris})` : ""}`).join(", ")}.` : ""} Beviser: ${S.sikkerhed(x.bevis)}, ${x.kilder.length} kilder.`, html: H.researchHtml({ ...x, koersel: d.k }) };
}
const laegKonk = (p, l) => { const har = new Set(p.konkurrenter.map((k) => S.norm(k.navn))); p.konkurrenter = [...p.konkurrenter, ...l.filter((k) => !har.has(S.norm(k.navn)))].slice(0, 15); };

// ---------------- Startup-byggeren ----------------
const uger = (n, nu = Date.now()) => new Date(nu + n * 7 * 864e5).toISOString().slice(0, 10);
function trinKoersel(t, p, d, foerste) {
  return { id: t.id, navn: t.navn, efter: foerste ? [foerste] : [], tid: 150000, run: async () => {
    if (t.kode) {
      if (!p.antagelser) P.saetAntagelser(p, p.kapital ? { egenkapital: p.kapital } : {}, { slags: "bruger", tekst: "Budget med standardtal" });
      const r = R.regn(p.antagelser).resume, f = R.foelsomhed(p.antagelser)[0], st = R.stempel({ kilder: p.grundlag, antagelser: p.antagelser });
      return { resultat: `Efter 36 måneder: ${H.kr(r.omsaetning)} i omsætning og ${H.kr(r.resultat)} efter skat.`, start: `Startinvestering ${H.kr(p.antagelser.startinvestering)}. ${r.kapitalbehov ? `Der mangler ${H.kr(r.kapitalbehov)} i måned ${r.laveste_likviditet_maaned}.` : "Pengene rækker i hele perioden."}`, overskud: r.break_even_maaned ? `Første måned med overskud er måned ${r.break_even_maaned}.` : "Der kommer ikke overskud i perioden.", vigtigst: f ? `Resultatet afhænger mest af ${f.navn.toLowerCase()}.` : "", usikkerhed: `${st.kendt} tal er oplyst eller fundet, resten er skøn.` };
    }
    let K = p.kilder;
    if (t.soeg) { const e = tx(`${p.navn} ${p.ide}`, 110); for (const q of [`${e} konkurrenter priser`, `${e} marked efterspørgsel Danmark`]) P.laegKilder(p, await d.soeg(q)); K = p.kilder; }
    const ag = AGENTER[t.agent], ekstra = [t.soeg && `"paastande":[{"tekst":"…","kilde":[1],"citat":"…"}]`, t.konkurrenter && `"konkurrenter":[{"navn":"firma fra kilderne","pris":"som i kilden","styrker":"…","svagheder":"…"}]`, t.antagelser && `"model":"abonnement|engangs","antagelser":{"pris":0,"nye_kunder_md":0,"vaekst_pct_md":0,"churn_pct_md":0,"vareforbrug_pct":0,"cac":0,"marketing_fast_md":0,"loen_md":0,"faste_md":0,"startinvestering":0}`, t.milepaele && `"milepaele":[{"tekst":"…","uge":1}]`, `"risici":[{"tekst":"…","type":"${Object.keys(S.RISIKOTYPER).join("|")}","alvor":3,"sands":3,"modtraek":"…"}]`, `"beslutning":"det vigtigste valg, ejeren skal tage i dette trin, eller tom"`].filter(Boolean).join(",");
    const j = await M.spoergJson(d, `Du er ${ag.navn}. Ansvar: ${ag.ansvar}. Du udvikler ét trin af en ny virksomhed. Byg videre på det, der er besluttet, og gentag det ikke.`, `Trin: ${t.navn}\n\n${P.resume(p)}\n\n${ag.maa.filter((v) => ["kilder", "regn"].includes(v)).map((v) => M.brug(t.agent, v, { kilder: t.soeg ? K : K.slice(0, 5), antagelser: p.antagelser })).filter(Boolean).join("\n\n")}${t.antagelser ? "\n\nAntagelserne er forsigtige, danske tal ekskl. moms." : ""}\n\nForm: ${M.formAf(t.felter).slice(0, -1)},${ekstra}}`, 1700);
    const data = M.rensSvar(j, t.felter); if (!Object.keys(data).length) throw new Error("AI'en udfyldte ikke trinnet");
    if (t.soeg) P.laegFund(p, S.vurderAlle(j.paastande, K)); if (t.konkurrenter) laegKonk(p, S.rensKonkurrenter(j.konkurrenter, K));
    if (t.antagelser && j.antagelser && typeof j.antagelser === "object") { P.saetAntagelser(p, { ...Object.fromEntries(Object.entries(j.antagelser).filter(([k, v]) => R.FELT[k] && R.laesTal(v) != null)), model: /eng/i.test(j.model || "") ? "engangs" : "abonnement" }, { slags: "skoen", note: "Foreslået af AI'en i trin 3", tekst: "Budget fra forretningsmodellen" }); if (p.kapital && p.grundlag.egenkapital?.slags !== "bruger") P.saetAntagelser(p, { egenkapital: p.kapital }, { slags: "bruger", tekst: "Dine egne penge" }); }
    if (t.milepaele) p.milepaele = L(j.milepaele).map((m) => ({ id: uid(), tekst: tx(m?.tekst || m, 160), dato: uger(Math.max(1, Math.min(104, Math.round(Number(m?.uge) || 4)))), klar: false })).filter((m) => m.tekst).slice(0, 10);
    p.risici = S.rensRisici([...p.risici, ...S.rensRisici(j.risici, 4)], 20); if (tx(j.beslutning, 300).length > 8) P.beslut(p, tx(j.beslutning, 300)); return data;
  } };
}
export async function startup(a, deps) {
  let p = null; const nr = Number(a.nr) || 0, ide = tx(a.ide || a.idé, 1500);
  if (nr) { const b = seneste("ideer"), i = b?.ideer[nr - 1]; if (!i) return { ok: false, text: b ? `Der er kun ${b.ideer.length} idéer på listen.` : "Der er ingen idéliste endnu." }; p = projekter().find((x) => x.fraIde === `${b.id}:${S.norm(i.navn)}`) || null; if (!p) { p = P.nytProjekt({ navn: i.navn, ide: `${i.beskrivelse} ${i.problem}`, firma: "main", fra: i }); p.fraIde = `${b.id}:${S.norm(i.navn)}`; p.kapital = b.kapital || 0; const br = new Set(i.fund.flatMap((f) => f.kilde)); P.laegKilder(p, b.kilder.filter((_, n) => br.has(n + 1))); p.fund = P.flytNumre(i.fund, b.kilder, p.kilder); if (i.risiko) p.risici = S.rensRisici([{ tekst: i.risiko }]); alle().unshift(p); } }
  else if (ide.length > 5) { const navn = tx(a.navn, 90) || tx(ide.split(/[.,:;]/)[0], 60); p = P.findProjekt(alle(), a.navn || "__", null) || projekter().find((x) => S.norm(x.ide) === S.norm(ide)); if (!p) { p = P.nytProjekt({ navn, ide }); p.kapital = R.laesTal(a.kapital) || 0; alle().unshift(p); } }
  else p = projekt(a.projekt || "");
  if (!p) return { ok: false, text: a.projekt ? `Jeg kender ikke projektet “${a.projekt}”. Skriv “vis mine forretningsprojekter”.` : "Hvilken idé skal jeg udvikle? Skriv den i en sætning, eller bed mig finde nogle." };
  aktiver(p); gem(); if (a.kun_gem) return { ok: true, lead: "", text: `${p.navn} er gemt som projekt.`, html: H.projektHtml(p) };
  const oensk = L(a.trin).map(String), mangler = TRIN.filter((t) => (oensk.length ? oensk.includes(t.id) : p.trin[t.id]?.status !== "klar")), nu = mangler.slice(0, a.alt ? 9 : Object.values(p.trin).some((t) => t.status === "klar") ? 3 : 4);
  if (!nu.length) { P.vurder(p); gem(); return { ok: true, lead: "", text: `Alle ni trin er færdige i ${p.navn}.`, html: H.projektHtml(p) }; }
  const d = vaerk(deps), ctx = { d, kilder: p.kilder };
  const r = await arbejd(`Startup: ${p.navn}`, nu.map((t, i) => trinKoersel(t, p, d, nu[i - 1]?.id)), ctx, d, { max: 1, gem: (id, s) => { p.trin[id] = s.status === "klar" ? { status: "klar", data: s.res, t: Date.now() } : { status: s.status, fejl: s.fejl || "", t: Date.now() }; P.notér(p, `Trin ${TRIN.find((t) => t.id === id).navn}: ${s.status === "klar" ? "færdigt" : s.fejl || s.status}`); gem(); } });
  if (p.trin.model?.status === "klar" && ["ide", "undersoeges"].includes(p.status)) p.status = "udvikles"; else if (p.trin.ide?.status === "klar" && p.status === "ide") p.status = "undersoeges";
  P.vurder(p); gem(); const f = nu.filter((t) => r.trin[t.id].status === "klar");
  if (!f.length) return { ok: false, text: `Projektet er gemt, men trinnet blev ikke færdigt: ${foersteFejl(r)}.`, html: H.projektHtml(p, { koersel: d.k }) };
  const n = P.naesteTrin(p); return { ok: true, lead: r.status === "klar" ? "" : `${f.length} af ${nu.length} trin blev færdige. Skriv “fortsæt projektet” for at prøve resten igen.`, text: `${p.navn}: ${f.map((t) => t.navn.toLowerCase()).join(", ")} er færdige (${P.fremdrift(p)} af 9).${n ? ` Næste er ${n.navn.toLowerCase()}.` : ""} ${P.resume(p, 900)}`, html: H.projektHtml(p, { koersel: d.k, nye: f.map((t) => t.id) }) };
}

// ---------------- Økonomi ----------------
const EKS = "Skriv fx “regn på en virksomhed med pris 499 kr, 20 nye kunder om måneden, faste omkostninger 6.000 kr og løn 30.000 kr”.";
export async function beregn(a, deps = {}) {
  if (a.firma) { const f = P.firmaTal(state, a.firma === true ? null : a.firma); if (!f || (!f.oms && !f.udg)) return { ok: false, text: `Der er ingen fakturaer eller udgifter i Firma for de seneste seks måneder, så jeg kan ikke se, om ${f?.navn || "firmaet"} tjener penge. Skriv tallene her, eller læg dem ind i Firma.` }; return { ok: true, lead: "", text: `${f.navn}, seks måneder: omsætning ${H.kr(f.oms)}, udgifter ${H.kr(f.udg)}, ${f.resultat >= 0 ? "overskud" : "underskud"} ${H.kr(Math.abs(f.resultat))}. Kun det, der står i Firma, er talt med.`, html: H.firmaHtml(f) }; }
  const kv = await kroner(String(a.tekst || ""), deps); if (kv.fejl) return { ok: false, text: kv.fejl };
  const t = kv.tekst, md = R.PERIODER.includes(Number(a.maaneder)) ? Number(a.maaneder) : R.periode(t) || 36; let p = projekt(a.projekt || "");
  const nul = R.rens({}, { nul: true }), l = R.aendringer(t, nul), egne = { ...l.patch, ...(a.antagelser && typeof a.antagelser === "object" ? Object.fromEntries(Object.entries(a.antagelser).filter(([k, v]) => v !== "" && v != null && (R.FELT[k] || ["model", "loen_efter_md", "produkter"].includes(k)))) : {}) };
  if (!Object.keys(egne).length) { if (!p?.antagelser) return { ok: false, text: `Jeg mangler tal at regne på. ${EKS}` }; aktiver(p); return { ok: true, lead: "", text: tekst(p, md), html: H.simHtml(p, md) }; }
  if (egne.pris == null && !p?.antagelser) return { ok: false, text: `Hvad skal kunden betale? ${EKS}` };
  if (!p || (p.antagelser && !a.projekt)) { p = P.nytProjekt({ navn: tx(a.navn, 80) || `Budget ${new Date().toLocaleDateString("da-DK")}`, ide: t }); alle().unshift(p); }
  P.saetAntagelser(p, egne, { slags: "bruger", nul: true }); aktiver(p); gem(); return { ok: true, lead: kv.linjer.join(". "), text: `${kv.linjer.length ? `${kv.linjer.join(". ")}. ` : ""}${tekst(p, md)}`, html: H.simHtml(p, md) };
}
function tekst(p, md) { const r = R.regn(p.antagelser, { maaneder: md }).resume, s = R.stempel({ maaneder: md, kilder: p.grundlag, antagelser: p.antagelser }); return `${p.navn}, ${md} måneder ekskl. moms: omsætning ${H.kr(r.omsaetning)}, resultat efter skat ${H.kr(r.resultat)}, overskud fra ${r.break_even_maaned ? `måned ${r.break_even_maaned}` : "ingen måned i perioden"}, ${r.kapitalbehov ? `der mangler ${H.kr(r.kapitalbehov)}` : "pengene rækker"}. Usikkerhed: ${s.usikkerhed}. Regnet af kode.`; }
export async function hvadHvis(a, deps = {}) {
  const p = projekt(a.projekt || ""), kv = p?.antagelser ? await kroner(String(a.tekst || ""), deps) : { tekst: "", linjer: [] }; if (kv.fejl) return { ok: false, text: kv.fejl }; const t = kv.tekst; if (!p?.antagelser) return { ok: false, text: `Der er ikke noget budget at ændre endnu. ${EKS}` };
  if (/kvalitetskontrol/i.test(t)) return vis(p);
  const l = R.aendringer(t, p.antagelser), patch = { ...l.patch, ...(a.aendringer && typeof a.aendringer === "object" ? Object.fromEntries(Object.entries(a.aendringer).filter(([k, v]) => (R.FELT[k] || k === "model" || k === "laantype") && v != null && v !== "")) : {}) }, md = [12, 36, 60].includes(Number(a.maaneder)) ? Number(a.maaneder) : l.maaneder || 36, linjer = [...kv.linjer, ...l.linjer];
  if (a.produkt && R.laesTal(a.produkt.pris) && R.laesTal(a.produkt.nye_md)) { patch.produkter = [...L(p.antagelser.produkter), a.produkt]; linjer.push(`Nyt salg: ${tx(a.produkt.navn, 60) || "nyt produkt"}`); }
  for (const [k, v] of Object.entries(patch)) if (R.FELT[k] && l.patch[k] == null) linjer.push(`${R.FELT[k].navn}: ${R.talTekst(p.antagelser[k])} → ${R.talTekst(R.laesTal(v))} ${R.FELT[k].enhed}`);
  aktiver(p); if (!Object.keys(patch).length) { if (l.maaneder || /beregn|regn|prognose|forecast/i.test(t)) return { ok: true, lead: "", text: tekst(p, md), html: H.simHtml(p, md) }; return { ok: false, text: /udland|international|expand|nyt produkt|new product/i.test(t) ? "Det kan jeg regne med, når jeg kender tallene: pris, nye kunder om måneden, direkte omkostninger i procent, hvilken måned det starter, og hvad det koster at komme i gang. Fx “nyt marked: pris 599, 10 nye kunder om måneden fra måned 7, investering 80.000”." : "Hvad skal ændres? Fx “hvad hvis prisen stiger med 10 %” eller “sæt lønnen til 35.000”." }; }
  const gemt = a.gem === true || (!/hvad hvis|what if|hvad sker/i.test(t) && /\b(?:sæt|skift|ret|ændr|brug|regn med|tag|medregn|change|set|målt)/i.test(t)), foer = R.regn(p.antagelser, { maaneder: md }).resume, ny = R.regn({ ...p.antagelser, ...patch }, { maaneder: md }).resume, html = gemt ? null : H.whatifHtml(p, { patch, linjer, antaget: l.antaget, maaneder: md });
  if (gemt) { P.saetAntagelser(p, patch, { slags: /målt|measured/i.test(t) ? "forsoeg" : "bruger" }); P.vurder(p); gem(); }
  return { ok: true, lead: "", text: `${linjer.join(". ")}. Resultat på ${md} måneder: ${H.kr(foer.resultat)} → ${H.kr(ny.resultat)}. ${ny.kapitalbehov ? `Der mangler ${H.kr(ny.kapitalbehov)}.` : "Pengene rækker."}${gemt ? " Gemt i budgettet." : " Ikke gemt."}`, html: html || H.simHtml(p, md) };
}

// ---------------- Krigsrummet ----------------
export async function krigsrum(a, deps) {
  let p = projekt(a.projekt || "", { fraPlan: false }); const b = tx(a.beslutning || a.opgave || deps.userText, 600); if (b.length < 6) return { ok: false, text: "Hvilken beslutning skal vi tage stilling til?" };
  const omP = p && (a.projekt || S.norm(b).includes(S.norm(p.navn)) || /projektet|idéen|gå videre/i.test(b)); if (!omP) p = null;
  const d = vaerk(deps), hvem = L(a.agenter).filter((k) => AGENTER[k]).slice(0, 5), folk = hvem.length ? hvem : raad(`${b} ${p?.ide || ""}`), fT = P.firmaTal(state), lab = L(state.lab).slice(0, 8).map((x) => x.navn).join(", ");
  const ctx = { d, kilder: p?.kilder?.slice(0, 12) || [], antagelser: p?.antagelser || null, projekt: p ? P.resume(p, 1200) : "", firma: fT?.oms ? fT : null, labs: lab, portefoelje: projekter().filter((x) => x !== p).slice(0, 5).map((x) => x.navn).join(", "), crm: L(state.settings.leads?.list).length ? `${state.settings.leads.list.length} firmaer på listen` : "", ingenEkstra: true };
  const emne = tx(p ? `${p.navn} ${p.ide}` : b.replace(/^(?:skal|bør|should)\s+(?:vi|jeg|we|i)\s+/i, ""), 110), qs = ctx.kilder.length >= 8 ? [] : [`${emne} marked konkurrenter Danmark`, `${emne} risici erfaringer krav`], sId = qs.map((_, i) => `soeg${i}`);
  const r = await arbejd("Krigsrum", [...soegTrin(qs), ...folk.map((k) => ({ id: k, navn: AGENTER[k].navn, efter: sId, valgfri: true, tid: 120000, run: (c) => M.specialist(k, `Tag stilling til: ${b}`, { ...c, kilder: c.kilder }, d) })),
    { id: "samlet", navn: "Samler svarene", efter: folk, valgfri: true, naar: (c) => folk.filter((k) => c.res[k]).length > 1, run: async (c) => { const R0 = folk.map((k) => c.res[k]).filter(Boolean), s = M.saml(R0);
      const j = await M.spoergJson(d, "Du er CEO. Du vejer rådgivernes svar. Skjul ikke uenighed, og udfordr den antagelse, som svaret hviler på.", `Beslutning: ${b}\n\n${R0.map((x) => `${x.navn} (${x.holdning}, beviser ${x.sikkerhed}): ${x.vurdering}`).join("\n")}\n\nUenighed: ${s.stemning}. Største risici: ${s.risici.map((x) => x.tekst).join("; ") || "ingen nævnt"}. Mangler: ${s.mangler.join("; ") || "intet nævnt"}.\n${ctx.antagelser ? M.VAERKTOEJ.regn(c) : ""}\n\nForm: {"svar":"Ja|Ja, hvis|Vent|Nej","begrundelse":"3-4 sætninger om beviser og hvorfor","betingelser":["…"],"alternativer":["en anden strategi"],"skridt":["næste skridt"]}`, 900);
      const v = M.rensSvar(j, { svar: "", begrundelse: "", betingelser: ["x"], alternativer: ["x"], skridt: ["x"] }); v.svar = ["Ja", "Ja, hvis", "Vent", "Nej"].find((x) => x.toLowerCase() === String(v.svar || "").toLowerCase()) || "Vent"; if (v.svar === "Ja" && (s.bevis < 35 || s.uenige)) { v.svar = "Ja, hvis"; v.nedsat = s.uenige ? "Rådgiverne er uenige, så et klart ja er ændret til et ja med betingelser." : "Beviserne er for svage til et klart ja."; } return v; } }], ctx, d, { max: 2 });
  const rap = folk.map((k) => r.trin[k].res).filter(Boolean); if (!rap.length) return { ok: false, text: `Ingen af rådgiverne fik svaret: ${foersteFejl(r)}.` };
  if (!p) { p = P.nytProjekt({ navn: b.replace(/^(?:skal|bør|should)\s+(?:vi|jeg|we|i)\s+/i, "").replace(/\?+$/, "").replace(/^./, (c) => c.toUpperCase()).slice(0, 80), ide: b }); alle().unshift(p); }
  P.laegKilder(p, ctx.kilder); for (const x of rap) P.laegFund(p, P.flytNumre(x.fund, x.kilder, p.kilder)); const samlet = M.saml(rap), an = r.trin.samlet?.res || null; p.risici = S.rensRisici([...p.risici, ...samlet.risici], 20); if (an) P.beslut(p, `${b.replace(/\?*$/, "?")} ${an.svar}`);
  p.rapporter = [{ t: Date.now(), slags: "krigsrum", emne: b, svar: an?.svar || "", stemning: samlet.stemning, folk: rap.map((x) => ({ navn: x.navn, holdning: x.holdning, vurdering: x.vurdering, sikkerhed: x.sikkerhed })) }, ...p.rapporter].slice(0, 12); P.vurder(p); aktiver(p); gem();
  return { ok: true, lead: "", text: `${an ? `${an.svar}. ${an.begrundelse}` : "Ingen samlet anbefaling."} ${samlet.stemning}. ${samlet.risici[0] ? `Største risiko: ${samlet.risici[0].tekst}.` : ""} Beviser: ${samlet.sikkerhed}. Beslutningen er foreslået, ikke bekræftet.`, html: H.raadHtml({ beslutning: b, samlet, anbefaling: an, rapporter: rap.map((x) => ({ ...x, fund: P.flytNumre(x.fund, x.kilder, ctx.kilder) })), kilder: ctx.kilder, koersel: d.k }) };
}

// ---------------- Laboratorierne ----------------
const find = (t, r) => { const m = String(t).match(r); return m ? R.laesTal(m[1]) : null; }, TAL = "(\\d[\\d.,]*(?:\\s\\d{3})*\\s*(?:mio\\.?|k\\b|tusind)?)";
/** Tal til de tre regnestykker læst ud af sætningen. */
export function talFra(t) {
  const e = (o) => new RegExp(`(?:${o})\\w*\\s*(?:på|er|:|=|ca\\.?|of|is)*\\s*${TAL}`, "i"), b = (o) => new RegExp(`${TAL}\\s*(?:kr\\.?|dkk)?\\s*(?:i |om |pr\\.? )?(?:${o})`, "i"), f = (o) => find(t, e(o)) ?? find(t, b(o)), ren = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v != null));
  return ren({ ebitda: f("ebitda|overskud|indtjening"), omsaetning: f("omsætning|revenue"), pris: f("prisen?|koster|price|købspris"), gaeld: f("gæld|debt"), egenkapital: f("egenkapital|equity"), timer_uge: find(t, new RegExp(`${TAL}\\s*(?:timer|hours)\\s*(?:om|pr\\.?|per|a|i)\\s*(?:ugen|uge|week)`, "i")), timeloen: f("timeløn|timepris"), drift_md: find(t, new RegExp(`${TAL}\\s*(?:kr\\.?\\s*)?(?:om måneden|pr\\.? måned|per month)`, "i")), materialer: f("materialer"), minutter: find(t, new RegExp(`${TAL}\\s*(?:minutter|min\\b)`, "i")), vaerktoej: f("værktøj|forme"), udvikling: f("udvikling") });
}
export async function lab(a, deps) {
  const opg = tx(a.opgave || deps.userText, 900), k = LABS[a.lab] ? a.lab : labAf(opg), l = LABS[k];
  if (l.vaerktoej) return { biz_ideas: ideer, biz_start: startup, biz_research: undersoeg, biz_calc: beregn, biz_experiment: forsoeg }[l.vaerktoej]({ ...a, krav: opg, tekst: opg, ide: a.ide || "", emne: a.emne || "" }, deps);
  if (opg.length < 6) return { ok: false, text: "Hvad skal jeg arbejde på?" };
  let p = projekt(a.projekt || "", { fraPlan: false }); if (p && !a.projekt && !(/projektet|idéen|produktet|det her|virksomheden/i.test(opg) && Date.now() - p.updatedAt < 6 * 36e5) && !S.norm(opg).includes(S.norm(p.navn))) p = null;
  const d = vaerk(deps), T = { ...talFra(opg), ...(a.tal && typeof a.tal === "object" ? a.tal : {}) }, fT = ["omsaetning", "strategi", "vaekst", "automatisering", "indkoeb", "risiko"].includes(k) && !p ? P.firmaTal(state) : null, tal = {};
  if (k === "opkoeb" && T.ebitda) tal.vaerdi = R.vaerdi(T); if (k === "automatisering" && T.timer_uge) tal.auto = R.autoRoi(T); if (k === "produkt" && (T.materialer || T.minutter) && T.pris) tal.produkt = R.produktkalkule(T);
  const ag = AGENTER[l.agent], pr = state.settings.profile || {}, ctx = { d, kilder: p?.kilder?.slice(0, 8) || [], antagelser: p?.antagelser || null, firma: fT?.oms ? fT : null, opgave: opg, portefoelje: projekter().slice(0, 5).map((x) => x.navn).join(", "), labs: L(state.lab).slice(0, 8).map((x) => x.navn).join(", "), crm: "" }, emne = tx(p ? `${p.navn} ${p.ide}` : `${opg.replace(/^(?:hvordan|how|kan|can|find|lav|udvikl|develop|create)\s+/i, "")} ${/firma|virksomhed|company|business/i.test(opg) ? tx(pr.firma, 60) : ""}`, 120), qs = l.soeg ? [emne, `${emne} erfaringer priser Danmark`] : [];
  const r = await arbejd(l.navn, [...soegTrin(qs), { id: "svar", navn: ag.navn, efter: qs.map((_, i) => `soeg${i}`), tid: 150000, run: async (c) => {
    const j = await M.spoergJson(d, `Du er ${ag.navn}. Ansvar: ${ag.ansvar}.`, `${l.spoerg}\nOpgave: ${opg}\n${p ? P.resume(p, 1200) : `Virksomheden: ${tx(pr.firma, 200) || "ukendt"}`}\n\n${ag.maa.map((v) => M.brug(l.agent, v, c)).filter(Boolean).join("\n\n")}${Object.keys(tal).length ? `\n\nBEREGNET AF JARVIS: ${JSON.stringify(tal)}` : ""}\n\nForm: ${M.formAf(l.svar).slice(0, -1)},"vurdering":"2-3 sætninger","paastande":[{"tekst":"…","kilde":[1],"citat":"…"}],"risici":[{"tekst":"…","type":"${Object.keys(S.RISIKOTYPER).join("|")}","alvor":3,"sands":3,"modtraek":"…"}],"mangler":["…"]}`, 1900);
    const data = M.rensSvar(j, l.svar); if (!Object.keys(data).length) throw new Error("AI'en gav ikke et brugbart svar"); return { data, vurdering: tx(j.vurdering, 700), fund: S.vurderAlle(j.paastande, c.kilder, 8), risici: S.rensRisici(j.risici, k === "risiko" ? 12 : 5), mangler: M.rensSvar(j, { mangler: ["x"] }).mangler || [] }; } }], ctx, d);
  if (r.trin.svar.status !== "klar") { if (!Object.keys(tal).length) return { ok: false, text: `Jeg blev ikke færdig: ${foersteFejl({ trin: { x: r.trin.svar } })}.` }; return { ok: true, lead: "Regnestykket er færdigt, men vurderingen fejlede.", text: `Beregnet: ${JSON.stringify(tal)}`, html: H.labHtml({ lab: k, data: {}, tal, kilder: ctx.kilder, koersel: d.k }) }; }
  const x = { lab: k, projekt: p?.navn || fT?.navn || "", ...r.trin.svar.res, tal, kilder: ctx.kilder };
  if (k === "produkt" && !p) { p = P.nytProjekt({ navn: tx(opg.replace(/^.*?(?:produkt|product)\s*[:–-]?\s*/i, ""), 60) || "Nyt produkt", ide: opg }); alle().unshift(p); }
  if (p) { P.laegKilder(p, x.kilder); P.laegFund(p, P.flytNumre(x.fund, x.kilder, p.kilder)); p.risici = S.rensRisici([...p.risici, ...x.risici], 20); p.rapporter = [{ t: Date.now(), slags: k, emne: opg, vurdering: x.vurdering, data: x.data }, ...p.rapporter].slice(0, 12); P.notér(p, `${l.navn}: ${opg}`); P.vurder(p); aktiver(p); }
  else alle().unshift({ id: uid(), slags: "analyse", emne: `${l.navn}: ${opg.slice(0, 100)}`, lab: k, data: x.data, vurdering: x.vurdering, tal, fund: x.fund, kilder: x.kilder, createdAt: Date.now() }); gem();
  return { ok: true, lead: "", text: `${x.vurdering} ${Object.entries(x.data).slice(0, 3).map(([q, v]) => `${q}: ${[v].flat().slice(0, 3).join("; ")}`).join(". ")}${tal.vaerdi ? ` Værdi efter multipel: ${tal.vaerdi.multipel.map(H.kr).join(" / ")}.` : ""}${tal.auto ? ` Sparer ${H.kr(tal.auto.netto_aar)} om året.` : ""}`, html: H.labHtml({ ...x, koersel: d.k }) };
}

/** Kostprisen på en konstruktion fra Jarvis Labs. Vægte og antal kommer fra styklisten, priserne fra brugeren. */
export async function kostpris(a, deps = {}) {
  const t = tx(a.tekst || deps.userText, 600), l = L(state.lab), n = S.norm(a.navn || ""), p0 = projekt(a.projekt || "", { fraPlan: false }), ligner = (x, y) => y && (S.norm(x.navn).includes(y) || y.includes(S.norm(x.navn))), k = (n && l.find((x) => ligner(x, n))) || l.find((x) => S.norm(x.navn).length > 3 && S.norm(t).includes(S.norm(x.navn))) || (!n && p0 && (l.find((x) => x.id === p0.labId) || l.find((x) => ligner(x, S.norm(p0.navn))))) || (!n && [...l].sort((x, y) => y.updatedAt - x.updatedAt)[0]) || null;
  if (!k) return { ok: false, text: n ? `Jeg kender ikke konstruktionen “${tx(a.navn, 60)}” i Jarvis Labs.` : "Der er ingen konstruktion i Jarvis Labs endnu. Skriv “lav det tekniske design”, så laver jeg den først." };
  const [{ byg }, { param }] = await Promise.all([import("./lab-modeller.js"), import("./lab-projekt.js")]), s = byg(k.type, param(k)), T = { ...talFra(t), ...(a.tal && typeof a.tal === "object" ? a.tal : {}) }, foer = p0?.labId === k.id ? p0.kalkule?.ind || {} : {};
  const kg = R.kiloPriser(t), priser = kg.length ? kg : L(foer.priser), kb = t.match(/(?:indkøbte dele|indkøb|købedele|lejer og skruer|skruer)\D{0,12}(\d[\d.,]*)\s*kr/i), sp = t.match(/spild\D{0,8}(\d+)\s*%|(\d+)\s*%\s*spild/i), salg = t.match(/(?:salgspris\w*|sælges? (?:den |det |dem )?(?:for|til))\D{0,10}(\d[\d.,]*)/i);
  const ind = { ...foer, priser, koeb: kb ? R.laesTal(kb[1]) : R.laesTal(T.koeb) ?? foer.koeb ?? null, spild_pct: sp ? +(sp[1] || sp[2]) : foer.spild_pct ?? 10, minutter: T.minutter ?? foer.minutter ?? null, timeloen: T.timeloen ?? foer.timeloen ?? null, pris: salg ? R.laesTal(salg[1]) : R.laesTal(T.salgspris) ?? foer.pris ?? null, vaerktoej: T.vaerktoej ?? foer.vaerktoej ?? 0 };
  const m = R.fraStykliste(s.stykliste, priser, ind), mangler = [...m.mangler]; if (ind.minutter == null) mangler.push("arbejdstiden i minutter pr. stk."); if (ind.pris == null) mangler.push("salgsprisen"); const u = R.produktkalkule({ materialer: m.materialer, minutter: ind.minutter || 0, ...(ind.timeloen ? { timeloen: ind.timeloen } : {}), pris: ind.pris || 0, vaerktoej: ind.vaerktoej || 0 });
  if (p0 && (p0.labId === k.id || ligner(k, S.norm(p0.navn)) || a.projekt)) { p0.labId = k.id; p0.kalkule = { t: Date.now(), ind, kostpris: u.kostpris, mangler }; P.notér(p0, `Kostpris fra Labs (${k.navn}, rev. ${k.ver[k.cur].rev}): ${H.kr(u.kostpris)}${mangler.length ? ", ikke komplet" : ""}`); gem(); }
  return { ok: true, lead: "", text: `${k.navn}: ${mangler.length ? "foreløbig " : ""}kostpris ${H.kr(u.kostpris)} pr. stk.${ind.pris ? `, ${H.kr(u.bidrag)} tilbage pr. salg` : ""}.${mangler.length ? ` Mangler: ${mangler.join(", ")}.` : ""}`, html: H.kostprisHtml({ navn: k.navn, rev: k.ver[k.cur].rev, m, u, ind, mangler }) };
}

// ---------------- Forsøg ----------------
/** "14 tilmeldinger af 200 besøgende" → { ja, besoeg }, også med udgave B. */
export function resultatFra(t) { const m = [...String(t).matchAll(/(\d[\d.]*)\s*(?:\p{L}+\s*){0,3}(?:af|ud af|of|out of)\s*(\d[\d.]*)/giu)].map((x) => [R.laesTal(x[1]), R.laesTal(x[2])]); return m.length ? { ja: m[0][0], besoeg: m[0][1], ...(m[1] ? { ja_b: m[1][0], besoeg_b: m[1][1] } : {}) } : null; }
export async function forsoeg(a, deps) {
  let p = projekt(a.projekt || ""); const t = tx(a.tekst || deps.userText, 700), res = a.resultat && typeof a.resultat === "object" ? a.resultat : resultatFra(t);
  if (res) { const f = p?.forsoeg.find((x) => !x.resultat) || p?.forsoeg[0]; if (!f) return { ok: false, text: "Der er ikke planlagt et forsøg i projektet endnu." }; const u = R.forsoegResultat({ ...res, maal_pct: f.maal_pct }); if (!u) return { ok: false, text: "Tallene passer ikke. Skriv fx “14 tilmeldinger af 200 besøgende”." }; f.resultat = { ...u, t: Date.now() }; P.notér(p, `Forsøg: ${u.ja} af ${u.n}, ${u.dom || "målt"}`); P.vurder(p); gem(); return { ok: true, lead: "", text: `${u.ja} af ${u.n} er ${String(u.pct).replace(".", ",")} % (mellem ${u.lav} og ${u.hoej} %). ${u.dom ? `Dom: ${u.dom}.` : ""}${u.ab ? ` ${u.ab}.` : ""}`, html: H.forsoegHtml(f) }; }
  if (!p) { if (t.length < 25) return { ok: false, text: "Hvad skal testes? Skriv idéen eller antagelsen." }; p = P.nytProjekt({ navn: tx(t, 60), ide: t }); alle().unshift(p); }
  const d = vaerk(deps), svag = p.antagelser ? R.foelsomhed(p.antagelser).find((x) => !["bruger", "kilde", "forsoeg"].includes(p.grundlag[x.k]?.slags)) : null;
  const r = await arbejd("Forsøg", [{ id: "plan", navn: "Planlægger forsøget", run: async () => { const j = await M.spoergJson(d, "Du planlægger billige forsøg, der kan vise, at en idé IKKE holder. Målet skal være rigtig adfærd (køb, tilmelding, aftale), ikke meninger.", `Ønske: ${t}\n${P.resume(p, 1200)}${svag ? `\nDet mest usikre tal, der betyder mest: ${svag.navn}` : ""}\n\nForm: {"hypotese":"Vi tror, at …","maalgruppe":"…","metode":"landingsside|interview|forsalg|pristest|prototype|spørgeskema: hvordan","budget":0,"dage":7,"maal_pct":5,"basis_pct":2,"succes":"målbart","fiasko":"målbart","data":["det, der skrives ned"]}`, 800);
    const v = M.rensSvar(j, { hypotese: "", maalgruppe: "", metode: "", succes: "", fiasko: "", data: ["x"] }); if (!v.hypotese || !v.metode) throw new Error("AI'en gav ikke et brugbart forsøg"); const m = Math.max(0, Math.min(100, R.laesTal(j.maal_pct) || 0)) || null; return { id: uid(), ...v, budget: Math.max(0, R.laesTal(j.budget) || 0), dage: Math.max(1, Math.min(180, Math.round(R.laesTal(j.dage) || 14))), maal_pct: m, stikproeve: m ? R.stikproeve(Math.max(0.1, Math.min(m * 0.9, R.laesTal(j.basis_pct) || m / 2)), m) : null, t: Date.now(), resultat: null }; } }], { d }, d);
  if (r.trin.plan.status !== "klar") return { ok: false, text: `Jeg fik ikke lavet forsøget: ${foersteFejl(r)}.` }; const f = r.trin.plan.res; p.forsoeg = [f, ...p.forsoeg].slice(0, 20); P.notér(p, `Forsøg planlagt: ${f.hypotese}`); aktiver(p); gem();
  return { ok: true, lead: "", text: `${f.hypotese} ${f.metode}. Lykkes, hvis ${f.succes || `${f.maal_pct} %`}.`, html: H.forsoegHtml(f) };
}

// ---------------- Projekt, viden og videre ----------------
const vis = (p) => { P.vurder(p); aktiver(p); gem(); return { ok: true, lead: "", text: `${p.navn}: ${P.STATUS[p.status]}, ${P.fremdrift(p)} af 9 trin. ${P.resume(p, 900)}`, html: H.projektHtml(p) }; };
export async function projektTool(a) {
  if (a.handling === "liste") { const l = projekter().sort((x, y) => y.updatedAt - x.updatedAt); return l.length ? { ok: true, lead: "", text: l.map((p) => `${p.navn} (${P.STATUS[p.status]}, ${P.fremdrift(p)}/9)`).join("; "), html: H.listeHtml(l, state.settings.bizAktiv) } : { ok: true, text: "Der er ingen forretningsprojekter endnu. Bed mig finde idéer, eller skriv, hvad du vil starte." }; }
  const p = projekt(a.projekt || ""); if (!p) return { ok: false, text: a.projekt ? `Jeg kender ikke projektet “${a.projekt}”.` : "Der er ikke noget projekt endnu." };
  if (a.handling === "note" && a.tekst) P.notér(p, a.tekst); if (a.handling === "milepael" && a.tekst) { const n = S.norm(a.tekst), m = p.milepaele.find((x) => S.norm(x.tekst) === n) || (a.klar === true ? p.milepaele.find((x) => !x.klar && S.norm(x.tekst).includes(n)) : null); if (!m && a.klar === true) return { ok: false, text: `Jeg kan ikke finde milepælen “${tx(a.tekst, 100)}” i ${p.navn}.` }; if (m) m.klar = a.klar !== false; else p.milepaele.push({ id: uid(), tekst: tx(a.tekst, 160), dato: /^\d{4}-\d{2}-\d{2}$/.test(a.dato || "") ? a.dato : "", klar: false }); P.notér(p, `Milepæl: ${a.tekst}`); }
  if (a.handling === "status" && P.STATUS[a.status] && a.status !== "afvist") { p.status = a.status; P.notér(p, `Status: ${P.STATUS[a.status]}`); } if (a.handling === "fortryd" && !P.fortryd(p)) return { ok: false, text: "Der er ikke en tidligere udgave af budgettet." };
  if (a.navn) p.navn = tx(a.navn, 90); return vis(p);
}
/** Kræver et tryk på Udfør: bekræft eller afvis en beslutning, afvis et projekt, eller slet det. */
export async function besluttet(a) {
  if (a.handling === "slettefrist") { const m = Math.max(0, Math.min(120, Math.round(Number(a.maaneder) || 0))); state.settings.bizSlet = m; save("settings"); const n = ryd(); return { ok: true, text: m ? `Undersøgelser, idélister, analyser og afviste projekter slettes nu selv efter ${m} måneder.${n ? ` ${n} gamle er slettet.` : ""} Aktive projekter bliver.` : "Forretningsdata slettes ikke længere af sig selv." }; }
  if (a.handling === "slet_alt") { for (const q of projekter().filter((x) => x.testside)) try { await (await import("./biz-side.js")).lukSide(q); } catch (e) { if (e?.status !== 404) return { ok: false, text: `Intet er slettet endnu: testsiden for ${q.navn} kunne ikke lukkes, og den har tilmeldinger liggende. Prøv igen, når der er forbindelse.` }; }
    const n = alle().length + L(state.settings.bizPlans).length; state.biz = []; Object.assign(state.settings, { bizPlans: [], bizActive: null, bizAktiv: null, bizVagt: [], bizUge: null, bizKoer: [] }); save("biz"); save("settings"); return { ok: true, text: `Alle forretningsdata er slettet (${n} ting): projekter, idéer, undersøgelser, analyser, forretningsplaner og udbudsvagten. Firma, Dokumenter og samtalerne er ikke rørt; kort i gamle samtaler sletter du ved at slette samtalen.` }; }
  const p = projekt(a.projekt || "", { fraPlan: false }); if (!p) return { ok: false, text: "Hvilket projekt gælder det?" };
  if (a.handling === "slet" && p.testside) try { await (await import("./biz-side.js")).lukSide(p); } catch (e) { if (e?.status !== 404) return { ok: false, text: `${p.navn} er ikke slettet: testsiden på nettet kunne ikke lukkes. Prøv igen, når der er forbindelse.` }; }
  if (a.handling === "slet") { state.biz = alle().filter((x) => x.id !== p.id && x.id !== p.fraIde?.split(":")[0]); if (state.settings.bizAktiv === p.id) { state.settings.bizAktiv = null; save("settings"); } gem(); return { ok: true, text: `${p.navn} er slettet med kilder, tal og beslutninger. Dokumenter, du har lavet ud fra projektet, ligger stadig under Dokumenter.` }; }
  if (a.handling === "afvis_projekt") { p.status = "afvist"; P.notér(p, `Projektet er afvist${a.tekst ? `: ${tx(a.tekst, 200)}` : ""}`); gem(); return { ok: true, text: `${p.navn} er afvist og foreslås ikke igen.` }; }
  const n = S.norm(a.tekst || ""), b = (n && p.beslutninger.find((x) => S.norm(x.tekst).includes(n))) || (!n && p.beslutninger.find((x) => x.status === "foreslaaet")), st = a.handling === "afvis" ? "afvist" : "bekraeftet"; if (!b && !n) return { ok: false, text: "Der er ingen beslutning, der venter." };
  P.beslut(p, b?.tekst || a.tekst, st); gem(); return { ok: true, text: `${P.BESLUT[st]}: ${b?.tekst || tx(a.tekst, 300)}` };
}
const fakta = (p) => { const r = p.antagelser ? R.regn(p.antagelser).resume : null; return [P.resume(p, 6000), r && `Tal pr. år (regnet af kode, må ikke ændres): ${r.aar.map((y) => `år ${y.aar}: omsætning ${H.kr(y.omsaetning)}, EBITDA ${H.kr(y.ebitda)}, efter skat ${H.kr(y.resultat_efter_skat)}`).join("; ")}. Alle beløb er ekskl. moms og bygger på antagelser.`, p.fund.length && `Fund: ${p.fund.slice(-12).map((f) => `${S.KLASSE[f.slags]}: ${f.tekst}`).join("; ")}`, p.konkurrenter.length && `Konkurrenter: ${p.konkurrenter.map((k) => `${k.navn}${k.pris ? ` (${k.pris})` : ""}`).join(", ")}`, p.risici.length && `Risici: ${p.risici.slice(0, 8).map((x) => `${x.tekst}${x.modtraek ? ` (modtræk: ${x.modtraek})` : ""}`).join("; ")}`].filter(Boolean).join("\n"); };
export const MAAL = { labs: "Jarvis Labs", software: "Webstudiet", marketing: "SUCCESS MARKETING", crm: "Salgslisten", dokument: "Dokumenter", opgaver: "Opgaver" };
/** Kræver et tryk på Udfør. Udgivelse, mails og betaling har stadig deres egen godkendelse dér, hvor opgaven lander. */
export async function send(a, deps) {
  const p = projekt(a.projekt || ""), til = MAAL[a.til] ? a.til : ""; if (!til) return { ok: false, text: `Hvor skal det hen? ${Object.values(MAAL).join(", ")}.` }; if (!p) return { ok: false, text: "Der er ikke noget projekt at sende videre endnu." };
  const log = (t) => { P.notér(p, `Sendt til ${MAAL[til]}: ${t}`); gem(); }, pd = p.trin.produkt?.data || {}, opg = tx(a.opgave, 400);
  if (til === "labs") { if (serverAccess("lab") === false) return { ok: false, text: "Du har ikke adgang til Jarvis Labs." }; const t = tx(`Konstruér ${p.navn}. ${p.ide} ${L(pd.krav).length ? `Krav: ${pd.krav.join("; ")}` : ""}`, 580); deps.go._lab = { fri: true, param: {}, tekst: t }; log("konstruktion"); deps.go("lab"); return { ok: true, text: `Jarvis Labs konstruerer ${p.navn} med 3D-model, tegninger og stykliste. Styrken skal kontrolleres af en fagperson.` }; }
  if (til === "software") { const K = await import("./web-ui.js"); K.prefillCode(/teste? idéen/i.test(opg) ? (await import("./biz-test.js")).sideOpgave(p) : tx(`${opg && !/^(lav|byg|create|build)\s+\S+$/i.test(opg) ? opg : `Byg første version af ${p.navn}`}. ${p.ide} ${L(pd.krav).length ? `Krav: ${pd.krav.join("; ")}` : ""}`, 1500)); log("software"); deps.go("code"); return { ok: true, text: "Opgaven ligger klar i Webstudiet." }; }
  if (til === "marketing") { if (serverAccess("marketing") === false) return { ok: false, text: "Du har ikke adgang til SUCCESS MARKETING." }; if (!deps.isConnected?.()) return { ok: false, text: "Log ind under Konto for at bruge SUCCESS MARKETING." }; const s = p.trin.salg?.data || {}, m = await import("./marketing-ui.js"), r = await m.askFromChat(tx(`Forbered lanceringen af ${p.navn}: ${p.ide} ${p.kunde ? `Målgruppe: ${p.kunde}.` : ""} ${s.position ? `Position: ${s.position}.` : ""} ${L(s.strategi).join("; ")}. Lav kladder; intet må udgives uden godkendelse.`, 1800), a.virksomhed || null); log("lancering"); return { ok: true, text: `${r.text || "Marketing Director er i gang."}${r.choices?.length ? `\nVælg virksomheden i SUCCESS MARKETING: ${r.choices.map((c) => c.name).join(", ")}` : ""}`, openPage: "marketing" }; }
  if (til === "crm") { const Ld = await import("./leads.js"), navn = tx(a.navn, 120), r = navn ? await Ld.leadAdd({ navn, tilbud: p.ide }, deps) : a.branche ? await Ld.leadFind({ branche: tx(a.branche, 60), omraade: tx(a.omraade, 60), antal: 10, tilbud: tx(p.ide, 200) }, deps) : { ok: false, text: "Hvilken slags kunder skal på salgslisten? Skriv branchen og området." }; if (r.ok) log(navn || a.branche); return r; }
  if (til === "opgaver") { let n = 0; for (const m of p.milepaele.filter((x) => !x.klar)) { const t = `${p.navn}: ${m.tekst}`; if (L(state.tasks).some((x) => !x.done && x.title === t)) continue; deps.applyAction({ tool: "task_create", title: t, ...(m.dato ? { due: `${m.dato}T09:00` } : {}) }); n++; } if (n) log(`${n} opgaver`); return { ok: true, text: n ? `${n} milepæle ligger nu i Opgaver.` : "Der var ingen nye milepæle at lægge i Opgaver." }; }
  const D = await import("./docs-ui.js"), type = a.type === "investor" || /præsentation|investor|pitch/i.test(`${a.type} ${opg}`) ? "oplaeg" : /marked|analyse/i.test(a.type || "") ? "analyse" : "rapport", titel = tx(a.titel, 120) || `${{ oplaeg: "Præsentation", analyse: "Markedsanalyse", rapport: "Forretningsplan" }[type]}: ${p.navn}`;
  const doc = await D.createDoc({ type, titel, brief: `Skriv ${titel}. Brug kun oplysningerne i fakta. Marker skøn som skøn, og nævn, hvad der mangler at blive undersøgt. Slut med risici og næste skridt. ${opg}`, mappe: "Forretning", billeder: false, facts: fakta(p), sources: p.kilder.filter((k) => k.url).map((k) => ({ title: k.title, url: k.url })) });
  p.dokumenter = [...new Set([...(p.dokumenter || []), doc.id])].slice(-20); log(doc.title); return { ok: true, doc: doc.id, text: `${doc.title} ligger i mappen Forretning.` };
}
export async function portefoelje(a, deps = {}) { if (deps.isOwner && !deps.isOwner()) return { ok: false, text: "Kun ejeren kan se alle firmaer samlet." }; const r = P.portefoelje(state); return { ok: true, lead: "", text: `${r.firmaer.map((f) => `${f.navn}: ${H.kr(f.oms)} i omsætning, ${H.kr(f.resultat)} tilbage`).join("; ") || "Ingen firmaer"}. ${r.projekter.length} projekter. ${r.fund.slice(0, 5).map((f) => f.tekst).join(" ")}`, html: H.portefoeljeHtml(r) }; }
export async function soegViden(a) { const r = P.spoerg(state, a.q || ""); return { ok: true, lead: "", text: `${r.overskrift}: ${r.punkter.slice(0, 10).map((p) => `${p.tekst} (${p.note})`).join("; ") || "intet gemt endnu"}`, html: H.svarHtml(r) }; }

/** Slettefristen, brugeren selv har valgt (0 = aldrig). Aktive projekter røres ikke. → antal slettede */
export function ryd(nu = Date.now()) { const m = Number(state.settings.bizSlet) || 0; if (!m) return 0; const g = nu - m * 30.44 * 864e5, foer = alle().length; state.biz = alle().filter((x) => (x.slags === "projekt" ? !(x.status === "afvist" && x.updatedAt < g) : !(x.createdAt < g))); if (state.biz.length < foer) save("biz"); return foer - state.biz.length; }
// ---------------- Valuta, udbud, interesse og n8n ----------------
const KURS = { EUR: "EURDKK=X", USD: "DKK=X", GBP: "GBPDKK=X", SEK: "SEKDKK=X", NOK: "NOKDKK=X" };
/** Beløb i fremmed valuta regnes om med dagens kurs fra Jarvis' kurstjeneste. Kan kursen ikke hentes, spørges der – der gættes aldrig. */
async function kroner(t, deps) {
  const v = R.valutaer(t); if (!v.length) return { tekst: t, linjer: [] }; const egen = String(t).match(/kurs\D{0,6}(\d+[.,]?\d*)/i), k = {}; let ren = t;
  if (egen && v.length === 1) { k[v[0]] = R.laesTal(egen[1]) / (R.laesTal(egen[1]) > 50 ? 100 : 1); ren = t.replace(egen[0], ""); }
  else if (deps.isConnected?.()) try { const q = await deps.api.get(`/api/markets/quotes?symbols=${encodeURIComponent(v.map((x) => KURS[x]).join(","))}`); const F = (await import("./invest.js")).fxRates(L(q?.kurser)); for (const x of v) k[x] = F[x]; } catch { /* spørg i stedet */ }
  return R.tilKroner(ren, (x) => k[x]) || { fejl: `Jeg kunne ikke hente kursen på ${v.filter((x) => !(k[x] > 0)).join(" og ")}. Skriv den med, fx “kurs 7,46”.` };
}
/** Åbne offentlige udbud fra TED. Ingen AI: titel, køber og frist vises, som de står. */
export async function udbud(a, deps) {
  const emne = tx(a.emne, 120); if (emne.length < 3) return { ok: false, text: "Hvad skal udbuddene handle om? Fx “find offentlige udbud om rengøring”." }; if (!deps.isConnected?.()) return { ok: false, text: "Log ind under Konto, så søger jeg i EU's udbudsdatabase." };
  const { l, fejl } = await (await import("./biz-vagt.js")).hentUdbud(emne, deps); if (fejl) return { ok: false, text: `Udbudsdatabasen svarede ikke: ${fejl}` };
  if (l.length) { alle().unshift({ id: uid(), slags: "research", type: "udbud", emne: `Udbud: ${emne}`, kort: `${l.length} åbne udbud`, fund: [], konkurrenter: [], kilder: S.rensKilder(l.map((x) => ({ title: x.titel, url: x.url, snippet: `${x.koeber} ${x.frist}`, published: x.udgivet, verification: "primary" }))), createdAt: Date.now() }); gem(); }
  return { ok: true, lead: "", text: l.length ? `${l.length} åbne udbud: ${l.slice(0, 5).map((x) => `${x.titel} (${x.koeber || "ukendt køber"}${x.frist ? `, frist ${x.frist}` : ""})`).join("; ")}.` : `Der er ingen åbne udbud om ${emne} i TED lige nu.`, html: H.udbudHtml(emne, l) };
}
/** Hold øje med udbud: start, stop, liste og de nye (biz-vagt.js). */
const udbudsvagt = async (a, deps) => (await import("./biz-vagt.js")).vagt(a, deps);
/** Projektets budget mod firmaets fakturaer og udgifter i Firma, måned for måned. Koden regner; intet gættes. */
export async function modBudget(a, deps = {}) {
  const p = projekt(a.projekt || ""); if (!p) return { ok: false, text: a.projekt ? `Jeg kender ikke projektet “${a.projekt}”.` : "Der er ikke noget forretningsprojekt med et budget endnu." }; if (!p.antagelser) return { ok: false, text: `${p.navn} har ikke et budget endnu. Skriv prisen, antal kunder om måneden og de faste udgifter, så laver jeg det.` };
  const sagt = /^20\d\d-(0[1-9]|1[0-2])$/.test(a.start || "") ? a.start : startMaaned(a.tekst || deps.userText); if (sagt) { p.startet = sagt; P.notér(p, `Startet ${sagt}`); gem(); }
  const f = P.firmaMaaneder(state, a.firma || p.firma); if (!f || !f.foerste) return { ok: false, text: `Der er ingen fakturaer eller udgifter i Firma${f ? ` for ${f.navn}` : ""}, så der er ikke noget at sammenligne med endnu.` };
  const start = p.startet || f.foerste, r = faktisk(R.regn(p.antagelser, { maaneder: 60 }).maaneder, f.maaneder, start); if (!r.maaneder.length) return { ok: false, text: `Budgettet begynder først ${start}.` };
  const x = { ...r, navn: p.navn, firma: f.navn, flere: f.antal > 1, start, antaget: !p.startet, udgMangler: r.oms > 0 && !r.udg, nyeKunder: r.omsPct != null && Math.abs(r.omsPct) >= 10 && r.oms > 0 ? Math.max(1, Math.round(p.antagelser.nye_kunder_md * r.oms / r.bOms)) : null };
  if (r.n) { p.maalt = { t: Date.now(), n: r.n, start, oms: r.oms, bOms: r.bOms, udg: r.udg, bUdg: r.bUdg, omsPct: r.omsPct }; P.vurder(p); gem(); }
  return { ok: true, lead: "", text: r.n ? `${p.navn} mod ${f.navn}s tal, ${r.n} hele måneder fra ${start}: omsætning ${H.kr(r.oms)} mod budget ${H.kr(r.bOms)}${r.omsPct == null ? "" : ` (${r.omsPct > 0 ? "+" : ""}${r.omsPct} %)`}, udgifter ${H.kr(r.udg)} mod ${H.kr(r.bUdg)}, tilbage ${H.kr(r.res)} mod ${H.kr(r.bRes)}.${x.antaget ? ` Startmåneden er antaget ud fra det første bilag i Firma.` : ""}${x.udgMangler ? " Der er ingen udgifter i Firma, så resultatet er for højt." : ""}` : `Der er ikke gået en hel måned siden ${start} endnu.`, html: H.modBudgetHtml(x) };
}
/** Luk hullerne i analysen: kontrollen finder dem, der søges målrettet, og tal med citat foreslås til budgettet. */
export async function lukHuller(a, deps) {
  const p = projekt(a.projekt || ""); if (!p) return { ok: false, text: a.projekt ? `Jeg kender ikke projektet “${a.projekt}”.` : "Der er ikke noget forretningsprojekt at gøre bedre endnu." };
  const Hu = await import("./biz-huller.js"), h = Hu.huller(p), foer = P.vurder(p).score, d = vaerk(deps); if (!h.soeg.length && !h.risici.length) { gem(); return { ok: true, lead: "", text: `${p.navn} har ${foer} af 100 point. Resten kan nettet ikke svare på: ${p.kvalitet.punkter.map((x) => x.tekst).join(" ")}`, html: H.hullerHtml(p, { foer, efter: foer, forslag: [], nye: [], mangler: [], selv: h.selv }) }; }
  const ctx = { d, kilder: [] }, r = await arbejd("Lukker huller", [...soegTrin(h.soeg), { id: "svar", navn: "Læser kilderne", efter: h.soeg.map((_, i) => `soeg${i}`), run: async (c) => {
    if (!c.kilder.length && !h.risici.length) throw new Error("Jeg fandt ingen nye kilder"); const j = await M.spoergJson(d, ...Hu.opgave(p, h, M.VAERKTOEJ.kilder(c)), 1900);
    return { fund: S.vurderAlle(j.paastande, c.kilder), forslag: Hu.rensForslag(j.tal, c.kilder, h.felter), konkurrenter: S.rensKonkurrenter(j.konkurrenter, c.kilder), risici: S.rensRisici(j.risici, 4).filter((x) => h.risici.includes(x.type)), mangler: M.rensSvar(j, { mangler: ["x"] }).mangler || [] }; } }], ctx, d);
  if (r.trin.svar.status !== "klar") return { ok: false, text: `Jeg fik ikke lukket hullerne: ${foersteFejl({ trin: { x: r.trin.svar } })}.` };
  const x = r.trin.svar.res, nyK = P.laegKilder(p, ctx.kilder), bel = x.fund.filter((f) => ["fakta", "rapporteret"].includes(f.slags)), nye = P.flytNumre(bel, ctx.kilder, p.kilder); P.laegFund(p, nye); laegKonk(p, P.flytNumre(x.konkurrenter, ctx.kilder, p.kilder)); p.risici = S.rensRisici([...p.risici, ...x.risici], 20);
  P.notér(p, `Lukkede huller: ${nyK} nye kilder, ${bel.length} nye fund`); const efter = P.vurder(p).score; aktiver(p); gem();
  return { ok: true, lead: "", text: `${p.navn}: fra ${foer} til ${efter} af 100 point. ${nyK} nye kilder og ${bel.length} fund med citat.${x.forslag.length ? ` Tal, du kan bruge: ${x.forslag.map((f) => `${R.FELT[f.k].navn} ${R.talTekst(f.tal)} ${R.FELT[f.k].enhed}`).join("; ")}. De er ikke sat ind endnu.` : ""}${h.selv.length ? " Resten kan kun du svare på." : ""}`, html: H.hullerHtml(p, { foer, efter, forslag: x.forslag, nye, mangler: x.mangler, selv: h.selv, koersel: d.k }) };
}
/** Det vigtigste næste skridt i hvert projekt. Regler i koden, ingen AI. */
const naesteSkridt = async () => { const l = P.naeste(alle()); return l.length ? { ok: true, lead: "", text: l.slice(0, 5).map((x) => `${x.navn}: ${x.tekst} (${x.hvorfor})`).join(". ") + ".", html: H.naesteHtml(l) } : { ok: false, text: "Der er ingen aktive forretningsprojekter. Bed mig finde idéer, eller skriv, hvad du vil starte." }; };
/** Hvad vokser? Emnerne findes i friske kilder, og væksten MÅLES bagefter: hvor mange læser om emnet på Wikipedia nu mod for et år siden (biz-radar.js). */
export async function radar(a, deps) {
  const Ra = await import("./biz-radar.js"), d = vaerk(deps), emne = tx(a.emne, 80), om = emne || "små virksomheder", aar = new Date().getFullYear(), ctx = { d, kilder: [] };
  const r = await arbejd("Markedsradar", [...soegTrin([`${om} vokser hurtigt efterspørgsel ${land(a)} ${aar}`, `${om} nye forbrugertrends ${aar}`, `${om} fastest growing small business niches ${aar}`]),
    { id: "emner", navn: "Finder det, der vokser", efter: ["soeg0", "soeg1", "soeg2"], run: async (c) => { if (!c.kilder.length) throw new Error("Jeg fandt ingen kilder. Log ind, så jeg kan søge på nettet"); const j = await M.spoergJson(d, "Du finder emner, som kunder køber mere af, og som en lille virksomhed kan leve af. Brug kun kilderne. Ingen aktier, ingen kendte personer og ingen nyheder.", `Område: ${emne || "alle"}. Land: ${land(a)}.\n\n${M.VAERKTOEJ.kilder(c)}\n\nGiv op til 8 konkrete emner, bredest mulig spredning. "opslag" er ét almindeligt navneord, der findes i et leksikon.\nForm: {"emner":[{"navn":"kort navn","opslag":"navneord","hvorfor":"hvad har ændret sig","kunde":"hvem betaler","tekst":"påstanden fra kilden","kilde":[1],"citat":"ordret fra kilden"}]}`, 2400); const l = Ra.rensEmner(j.emner, (f) => S.vurderFund(f, c.kilder)); if (!l.length) throw new Error("AI'en fandt ingen emner i kilderne"); return l; } },
    { id: "maal", navn: "Måler, om interessen stiger", efter: ["emner"], valgfri: true, tid: 60000, run: async (c) => Promise.all(c.svar_emner.map((x) => interesse(x.opslag || x.navn))) }].map((t) => (t.id === "emner" ? { ...t, run: async (c) => (c.svar_emner = await t.run(c)) } : t)), ctx, d);
  if (r.trin.emner.status !== "klar") return { ok: false, text: `Radaren blev ikke færdig: ${foersteFejl({ trin: { x: r.trin.emner } })}.` };
  const maalt = r.trin.maal.status === "klar" ? r.trin.maal.res : [], l = Ra.rangér(r.trin.emner.res.map((x, i) => ({ ...x, maal: Ra.vaekst(maalt[i]) }))), x = { id: uid(), slags: "research", type: "radar", emne: emne ? `Radar: ${emne}` : "Markedsradar", kort: l.map((e) => e.navn).join(", "), emner: l, fund: [], konkurrenter: [], kilder: ctx.kilder, createdAt: Date.now() }; alle().unshift(x); gem();
  return { ok: true, lead: "", text: `${l.slice(0, 5).map((e) => `${e.navn}: ${Ra.STATUS[e.maal.s].navn.toLowerCase()}${e.maal.pct != null ? ` (${e.maal.pct > 0 ? "+" : ""}${e.maal.pct} % på et år)` : ""}`).join("; ")}. Målt på Wikipedia-besøg, som viser interesse og ikke salg.`, html: H.radarHtml(x, Ra) + H.koerselHtml(d.k) };
}
/** Det, radaren har målt inden for en måned, gives med, når der findes idéer. */
const radarTekst = () => { const x = alle().filter((q) => q?.type === "radar" && Date.now() - q.createdAt < 30 * 864e5).sort((p, q) => q.createdAt - p.createdAt)[0], l = L(x?.emner).filter((e) => ["hurtig", "vokser"].includes(e.maal?.s)).slice(0, 5); return l.length ? `\nMålt vækst i interesse lige nu: ${l.map((e) => `${e.navn} (+${e.maal.pct} %)`).join(", ")}. Brug det kun, hvis det passer til ønsket.` : ""; };
/** Prøv en idé i tre trin (biz-test.js). Tager en idé fra listen, det aktive projekt eller en ny idé, og gemmer resultaterne. */
export async function proev(a, deps) {
  if (a.ny) return { ok: true, lead: "", text: "Skriv idéen i én sætning, fx “test idéen hos kunder: vask af skraldespande på abonnement”." };
  const T = await import("./biz-test.js"), b = seneste("ideer"), i = a.nr ? b?.ideer[Number(a.nr) - 1] : null; if (a.nr && !i) return { ok: false, text: "Den idé er ikke på listen." }; let p;
  if (i) { const fra = `${b.id}:${a.nr}`; p = projekter().find((x) => x.fraIde === fra || S.norm(x.navn) === S.norm(i.navn)); if (!p) { p = P.nytProjekt({ navn: i.navn, ide: i.beskrivelse, fra: { ...i } }); p.fraIde = fra; p.problem = i.problem; alle().unshift(p); } }
  else if (tx(a.ide).length > 8) { const n = tx(a.ide, 90); p = projekter().find((x) => S.norm(x.navn) === S.norm(n)); if (!p) { p = P.nytProjekt({ navn: n, ide: tx(a.ide, 1500) }); alle().unshift(p); } } else p = projekt(a.projekt || "");
  if (!p) return { ok: false, text: "Hvilken idé skal vi prøve? Skriv den, fx “test idéen hos kunder: vask af skraldespande på abonnement”." };
  const r = a.resultat && typeof a.resultat === "object" ? a.resultat : T.resultat(a.tekst || ""); if (r && T.dom(r.id, r)) gemTest(p, r); if (p.testside && deps.isConnected?.()) try { await (await import("./biz-side.js")).hentTal(p, deps.api.get ? (u) => deps.api.get(u) : undefined); } catch { /* de gamle tal står der stadig */ } aktiver(p); gem(); const s = T.samlet(p.test), d = r && T.dom(r.id, r);
  return { ok: true, lead: "", text: `${p.navn}: ${s.t}. ${d ? d.t : s.h}`, html: H.testHtml(p, T) };
}
const gemTest = (p, { id, n, ja }) => { p.test = { ...(p.test || {}), [id]: { n: R.laesTal(n), ja: R.laesTal(ja), t: Date.now() } }; P.notér(p, `Test: ${ja} af ${n} (${id})`); P.vurder(p); };
/** En ny idé hver uge, når brugeren har bedt om det (biz-uge.js). */
const ugens = async (a, deps) => (await import("./biz-uge.js")).uge(a, deps, { ideer, seneste: () => alle().filter((x) => x?.slags === "ideer" && x.uge).sort((x, y) => y.createdAt - x.createdAt)[0] || null });
export const lavUgens = (deps) => import("./biz-uge.js").then((U) => U.tjek(deps, { ideer }));
const guide = async () => ({ ok: true, lead: "", text: "Vælg, hvor du vil begynde: find en idé, test din egen, regn på den, eller se, hvad du bør gøre nu.", html: H.guideHtml(projekter().length > 0) });
/** Hvad ligger der gemt? Filen hentes med knappen i kortet. */
const mineForretningsdata = async () => { const { antal } = (await import("./biz-huller.js")).mineData(state); return { ok: true, lead: "", text: antal.length ? `Gemt: ${antal.map(([k, n]) => `${k.toLowerCase()}: ${n}`).join(", ")}.` : "Der er ikke gemt noget i forretningsmotoren.", html: H.dataHtml(antal) }; };
/** Besøg på Wikipedia-artiklen om emnet, måned for måned. Et svagt tegn på interesse – ikke søgninger og ikke salg. null, hvis der ingen passende artikel er. */
export async function interesse(emne, nu = new Date()) {
  try {
    const ord = S.norm(emne).split(" ").filter((w) => w.length > 4), G = await import("./research.js"), w = (await G.wikipedia(emne)).find((x) => ord.some((o) => S.norm(x.title).includes(o.slice(0, Math.max(5, o.length - 2))))); if (!w) return null;
    // Slutdatoen skal være månedens sidste dag: med den første tæller den sidste måned kun ét døgn (set mod det rigtige API)
    const sprog = w.url.match(/\/\/(\w+)\.wikipedia/)?.[1] || "da", d = (n, dag = 1) => { const x = new Date(Date.UTC(nu.getUTCFullYear(), nu.getUTCMonth() - n, dag)); return `${x.getUTCFullYear()}${String(x.getUTCMonth() + 1).padStart(2, "0")}${String(x.getUTCDate()).padStart(2, "0")}00`; };
    const r = await fetch(`https://wikimedia.org/api/rest_v1/metrics/pageviews/per-article/${sprog}.wikipedia.org/all-access/user/${encodeURIComponent(w.title.replace(/ /g, "_"))}/monthly/${d(24)}/${d(0, 0)}`); if (!r.ok) return null;
    const m = L((await r.json()).items).map((x) => ({ md: String(x.timestamp).slice(0, 6), n: Number(x.views) || 0 })); if (m.length < 24) return null; const s = (q) => q.reduce((x, y) => x + y.n, 0), foer = s(m.slice(-24, -12)), nyt = s(m.slice(-12)); if (foer < 600) return null;      // for få besøg til at sige noget
    return { titel: w.title, url: w.url, sprog, m, aendring_pct: Math.round((nyt / foer - 1) * 100), pr_md: Math.round(nyt / 12) };
  } catch { return null; }
}
/** Et forløb til n8n som fil. AI'en vælger trinene, koden bygger filen, og intet startes. */
export async function n8nForloeb(a, deps) {
  const opg = tx(a.opgave || deps.userText, 900); if (opg.length < 10) return { ok: false, text: "Hvad skal forløbet gøre?" }; const N = await import("./biz-n8n.js"), d = vaerk(deps);
  const r = await arbejd("n8n-forløb", [{ id: "plan", navn: "Bygger forløbet", tid: 90000, run: async () => { const j = await M.spoergJson(d, "Du omsætter en arbejdsgang til et enkelt n8n-forløb. Brug kun trin fra listen. Skriv {feltnavn}, hvor data skal ind. Opfind aldrig webadresser eller mailadresser; lad feltet stå tomt.", `Arbejdsgang: ${opg}\n\nStart: ${Object.entries(N.START).map(([k, v]) => `${k} (${v})`).join(", ")}\nTrin: ${Object.entries(N.TRINTYPER).map(([k, v]) => `${k} (${v})`).join(", ")}\n\nForm: {"navn":"…","formaal":"én sætning","start":"webhook|dagligt|ugentligt","kl":7,"trin":[{"type":"hent|send|hvis|saet|mail|vent","navn":"kort","url":"","felt":"","vaerdi":"","til":"","emne":"","tekst":"","timer":24}]}`, 1400), f = N.rensForloeb(j); if (!f.trin.length) throw new Error("AI'en gav ingen brugbare trin"); return f; } }], { d }, d);
  if (r.trin.plan.status !== "klar") return { ok: false, text: `Forløbet blev ikke færdigt: ${foersteFejl(r)}.` }; const f = r.trin.plan.res, x = { id: uid(), slags: "forloeb", emne: f.navn, forloeb: f, createdAt: Date.now() }; alle().unshift(x); gem();
  return { ok: true, lead: "", text: `${f.navn}: ${N.START[f.start]}, derefter ${f.trin.map((t) => t.navn.toLowerCase()).join(", ")}. Filen er klar til n8n, og intet er startet.`, html: H.forloebHtml(x, N) };
}
const RUN = { biz_ideas: ideer, biz_compare: sammenlign, biz_research: undersoeg, biz_start: startup, biz_calc: beregn, biz_whatif: hvadHvis, biz_warroom: krigsrum, biz_lab: lab, biz_experiment: forsoeg, biz_unit: kostpris, biz_tenders: udbud, biz_watch: udbudsvagt, biz_actual: modBudget, biz_improve: lukHuller, biz_next: naesteSkridt, biz_test: proev, biz_radar: radar, biz_weekly: ugens, biz_guide: guide, biz_data: mineForretningsdata, biz_flow: n8nForloeb, biz_project: projektTool, biz_decide: besluttet, biz_send: send, biz_portfolio: portefoelje, biz_search: soegViden };
export async function runBiz(a, deps) { if (serverAccess("firma") === false) return { ok: false, text: "Du har ikke adgang til forretningsdelen. Spørg ejeren." }; ryd(); return RUN[a.tool](a, deps); }

// ---------------- Knapper, skydere og graf i kortene ----------------
const kortet = (el) => { const k = el.closest("[data-bzsim]"); return k ? { k, p: projekter().find((x) => x.id === k.dataset.bzsim), md: +k.dataset.md || 36 } : {}; };
const skydere = (k) => Object.fromEntries([...k.querySelectorAll("[data-bzk]")].map((i) => [i.dataset.bzk, +i.value]));
export function traek(inp) { const { k, p, md } = kortet(inp); if (!p) return; const f = R.FELT[inp.dataset.bzk]; inp.previousElementSibling.textContent = `${R.talTekst(+inp.value)} ${f.enhed}`; const patch = Object.fromEntries(Object.entries(skydere(k)).filter(([q, v]) => v !== p.antagelser[q])); cancelAnimationFrame(k._raf); k._raf = requestAnimationFrame(() => { const ud = k.querySelector("[data-bzud]"), aab = [...ud.querySelectorAll("details")].map((x) => x.open); ud.innerHTML = H.oekonomiHtml(p, { maaneder: md, antagelser: R.rens({ ...p.antagelser, ...patch }), patch: Object.keys(patch).length ? patch : null, foer: Object.keys(patch).length ? R.regn(p.antagelser, { maaneder: md }).resume : null }); [...ud.querySelectorAll("details")].forEach((x, i) => { x.open = !!aab[i]; }); }); }
export async function klik(b) {
  const [h, v = ""] = b.dataset.bz.split(":"), { k, p, md } = kortet(b); if (h === "stop") { stopNu(); b.disabled = true; b.textContent = "Stopper …"; return; }
  if (h === "n8n") { const x = alle().find((q) => q.id === v); if (!x) return void (b.textContent = "Forløbet er slettet"); const [N, C] = await Promise.all([import("./biz-n8n.js"), import("./core.js")]); return C.download(`${x.emne.replace(/[^\p{L}\p{N} _-]/gu, "").trim() || "forloeb"}.json`, JSON.stringify(N.tilN8n(x.forloeb), null, 2), "application/json"); }
  if (h === "data") { const [D, C] = await Promise.all([import("./biz-huller.js"), import("./core.js")]); return C.download("Jarvis forretningsdata.json", JSON.stringify(D.mineData(state).data, null, 2), "application/json"); }
  if (h === "kopi") { const x = b.closest(".ec-sec, details")?.querySelector("[data-kopi]"); try { await navigator.clipboard.writeText(x.innerText); b.textContent = "Kopieret"; } catch { b.textContent = "Markér teksten, og kopiér den"; } return; }
  if (/^side(?:form|lav|tal|luk|kopi|slet)$/.test(h)) { const [Sd, T] = await Promise.all([import("./biz-side.js"), import("./biz-test.js")]), q = projekter().find((x) => x.id === v); if (!q) return void (b.textContent = "Projektet er slettet"); const kort = b.closest(".ec.bz"); return Sd.sideKlik(h, b, { p: q, gem: (t) => { if (t) P.notér(q, t); P.vurder(q); aktiver(q); gem(); }, tegn: () => { const w = document.createElement("div"); w.innerHTML = H.testHtml(q, T); const ny = w.firstElementChild; kort.replaceWith(ny); const s = ny.querySelector("[data-trin=side]"); if (s) s.open = true; return ny; } }); }
  if (h === "test") { const T = await import("./biz-test.js"), q = projekter().find((x) => x.id === v), boks = b.closest("[data-trin]"), [n, ja] = [...boks.querySelectorAll("input")].map((x) => R.laesTal(x.value)); if (!q) return void (b.textContent = "Projektet er slettet"); const r = { id: boks.dataset.trin, n, ja }; if (!T.dom(r.id, r)) { boks.querySelector("[data-svar]").textContent = "Skriv to tal. Det sidste må ikke være størst."; return; } gemTest(q, r); aktiver(q); gem(); b.closest(".ec.bz").outerHTML = H.testHtml(q, T); return; }
  if (h === "tal") { const q = projekter().find((x) => x.id === v), f = JSON.parse(b.dataset.tal || "{}"); if (!q || !R.FELT[f.k]) return void (b.textContent = "Projektet er slettet"); P.saetAntagelser(q, { [f.k]: f.tal }, { slags: "bruger", note: "Valgt af dig fra en kilde", url: f.url }); P.vurder(q); aktiver(q); gem(); b.disabled = true; b.textContent = "Sat ind"; return; }
  if (h === "aabn") { const x = projekter().find((q) => q.id === v); if (!x) return void (b.textContent = "Slettet"); return void dispatchEvent(new CustomEvent("jarvis:ask", { detail: `Vis forretningsprojektet ${x.navn}` })); }
  if (!p) { b.textContent = "Projektet er slettet"; b.disabled = true; return; }
  const tegn = (m = md) => { k.outerHTML = H.simHtml(p, m); };
  if (h === "md") return tegn(+v); if (h === "nulstil") return tegn();
  if (h === "gem" || h === "brug") { const patch = h === "brug" ? JSON.parse(b.dataset.patch || "{}") : Object.fromEntries(Object.entries(skydere(k)).filter(([q, x]) => x !== p.antagelser[q])); if (!Object.keys(patch).length) return void (b.textContent = "Intet er ændret"); P.saetAntagelser(p, patch, { slags: "bruger" }); P.vurder(p); aktiver(p); gem(); return tegn(); }
  if (h === "excel") { const [{ makeXlsx }, { download }] = await Promise.all([import("./xlsx.js"), import("./core.js")]); download(`${p.navn.replace(/[^\p{L}\p{N} _-]/gu, "").trim() || "Budget"}.xlsx`, new Blob([makeXlsx(R.regneark(p.navn, p.antagelser, p.grundlag, { maaneder: md }))], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" })); }
}
export function peg(fig, x) { const g = JSON.parse(fig.dataset.bzgraf), svg = fig.querySelector("svg"), r = svg.getBoundingClientRect(), i = Math.max(0, Math.min(g.m - 1, Math.round(((x - r.left) / r.width * g.W - g.X) / (g.W - g.X - 6) * (g.m - 1)))), px = g.X + i / (g.m - 1) * (g.W - g.X - 6), s = svg.querySelector(".sigte"); s.setAttribute("x1", px); s.setAttribute("x2", px); fig.querySelector(".bz-tip").textContent = `Måned ${i + 1}: forsigtig ${H.kr(g.d[0][i])}, forventet ${H.kr(g.d[1][i])}, optimistisk ${H.kr(g.d[2][i])}`; }
