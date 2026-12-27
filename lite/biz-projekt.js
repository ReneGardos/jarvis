// Forretningsmotoren – projekterne i state.biz (synkroniseres som samlingen "biz"): versioner, kilder, beslutninger, milepæle, log,
// kvalitetskontrol, sammenhænge på tværs og porteføljen. Rene funktioner; biz-run.js gemmer.
import { FELT, FELTER, regn, rens } from "./biz-regn.js";
import { bevisScore, norm, samlKilder, vurderFund } from "./biz-score.js";
import { TRIN } from "./biz-labs.js";
import { allFirmsSummary, firmStats, scope } from "./firms.js";
const L = (v) => (Array.isArray(v) ? v : []), tx = (v, n = 300) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n), DAG = 864e5;
export const STATUS = { ide: "Idé", undersoeges: "Undersøges", udvikles: "Udvikles", drift: "I drift", pause: "På pause", afvist: "Afvist" };
export const BESLUT = { foreslaaet: "Foreslået", bekraeftet: "Bekræftet", afvist: "Afvist" };
const id = (p) => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

export function nytProjekt({ navn, ide = "", firma = "main", fra = {}, nu = Date.now() } = {}) {
  return { id: id("b"), slags: "projekt", navn: tx(navn || ide, 90) || "Forretningsprojekt", ide: tx(ide || fra.beskrivelse, 1500), firma, status: "ide", trin: {}, kilder: [], fund: L(fra.fund).slice(0, 20), konkurrenter: [], antagelser: null, grundlag: {}, ver: [], beslutninger: [], risici: [], forsoeg: [], milepaele: [], rapporter: [], log: [{ t: nu, tekst: "Oprettet" }],
    ...(fra.score ? { score: fra.score.total } : {}), ...(fra.kunde ? { kunde: tx(fra.kunde, 160) } : {}), ...(fra.model ? { model: tx(fra.model, 80) } : {}), ...(fra.startpris ? { startpris: fra.startpris } : {}), createdAt: nu, updatedAt: nu };
}
export const notér = (p, tekst, nu = Date.now()) => { p.log = [{ t: nu, tekst: tx(tekst, 300) }, ...L(p.log)].slice(0, 150); p.updatedAt = nu; return p; };
/** Projektet, der arbejdes på: det nævnte navn, ellers det aktive, ellers det nyeste. */
export function findProjekt(liste, navn = "", aktiv = null) {
  const P = L(liste).filter((x) => x?.slags === "projekt"), n = norm(navn);
  if (n) { const o = n.split(" ").filter((w) => w.length > 2 && !/^(projekt|projektet|startup|virksomhed|forretning)/.test(w)); return P.find((x) => norm(x.navn) === n) || P.find((x) => norm(x.navn).includes(n) || (norm(x.navn).length > 3 && n.includes(norm(x.navn)))) || (o.length ? P.find((x) => o.every((w) => norm(`${x.navn} ${x.ide}`).includes(w))) : null) || null; }
  return P.find((x) => x.id === aktiv) || [...P].sort((a, b) => b.updatedAt - a.updatedAt)[0] || null;
}
/** Nye antagelser = ny version. grundlag fortæller for hvert felt, hvor tallet kommer fra; brugerens egne tal overskrives aldrig af et skøn. */
export function saetAntagelser(p, patch, { slags = "bruger", note = "", url = "", tekst = "", nul = false, nu = Date.now() } = {}) {
  const foer = p.antagelser, ny = { ...(foer || {}) }, g = { ...(p.grundlag || {}) }, aendret = [];
  for (const [k, v] of Object.entries(patch || {})) { if (v == null || v === "") continue; if (slags === "skoen" && ["bruger", "kilde", "forsoeg"].includes(g[k]?.slags)) continue; if (JSON.stringify(ny[k]) !== JSON.stringify(v)) aendret.push(k); ny[k] = v; if (FELT[k]) g[k] = { slags, ...(note ? { note: tx(note, 160) } : {}), ...(url ? { url } : {}), t: nu }; }
  if (foer && !aendret.length) { p.grundlag = g; return p; }
  const a = rens(ny, { nul: nul && !foer }); for (const k of FELTER) if (!g[k]) g[k] = { slags: nul && !foer && !["loebetid_md", "skat_pct", "max_nye_kunder_md"].includes(k) ? "nul" : "standard", t: nu };
  p.antagelser = a; p.grundlag = g; p.ver = [...L(p.ver), { t: nu, a, tekst: tx(tekst || (foer ? `Ændret: ${aendret.map((k) => FELT[k]?.navn || k).join(", ")}` : "Første budget"), 200) }].slice(-30);
  return notér(p, tekst || (foer ? `Budgettet er ændret (${aendret.map((k) => FELT[k]?.navn || k).join(", ")})` : "Første budget"), nu);
}
export function fortryd(p, nu = Date.now()) { if (L(p.ver).length < 2) return false; p.ver = p.ver.slice(0, -1); p.antagelser = p.ver.at(-1).a; notér(p, "Gik tilbage til forrige budget", nu); return true; }
export function laegKilder(p, kilder) { const foer = p.kilder.length; p.kilder = samlKilder(p.kilder, kilder, 40); return p.kilder.length - foer; }
/** Numrene i nye fund peger på den liste, AI'en så. Her flyttes de til projektets egen liste. */
export function flytNumre(liste, fra, til) { const k = (s) => s.url || s.title, m = new Map(fra.map((s, i) => [i + 1, til.findIndex((x) => k(x) === k(s)) + 1])); return L(liste).map((f) => ({ ...f, kilde: L(f.kilde).map((n) => m.get(n)).filter(Boolean) })); }
export function laegFund(p, fund) { const har = new Set(p.fund.map((f) => norm(f.tekst))); p.fund = [...p.fund, ...L(fund).filter((f) => f?.tekst && !har.has(norm(f.tekst)))].slice(-60); }
export function beslut(p, tekst, status = "foreslaaet", nu = Date.now()) { const n = norm(tekst), x = p.beslutninger.find((b) => norm(b.tekst) === n) || null; if (x) { x.status = status; x.t = nu; } else p.beslutninger = [{ id: id("d"), tekst: tx(tekst, 400), status, t: nu }, ...p.beslutninger].slice(0, 60); notér(p, `${BESLUT[status]}: ${tekst}`, nu); return p.beslutninger[0]; }
export const naesteTrin = (p) => TRIN.find((t) => p.trin?.[t.id]?.status !== "klar") || null;
export const fremdrift = (p) => TRIN.filter((t) => p.trin?.[t.id]?.status === "klar").length;

/** Det, en AI eller et dokument får at vide om projektet. Kort – og tallene er regnet af koden. */
export function resume(p, max = 1800) {
  const R = p.antagelser ? regn(p.antagelser).resume : null, kr = (n) => `${Math.round(n || 0).toLocaleString("da-DK")} kr`, d = Object.entries(p.trin || {}).filter(([, t]) => t.data).map(([k, t]) => `${TRIN.find((x) => x.id === k)?.navn}: ${Object.entries(t.data).map(([a, v]) => `${a}: ${[v].flat().join("; ")}`).join(" | ")}`).join("\n");
  return [`Projekt: ${p.navn}. ${p.ide}`, p.kunde && `Kunde: ${p.kunde}`, R && `Regnet budget (36 md., ekskl. moms): omsætning ${kr(R.omsaetning)}, resultat efter skat ${kr(R.resultat)}, break-even ${R.break_even_maaned ? `md. ${R.break_even_maaned}` : "ikke nået"}, laveste likviditet ${kr(R.laveste_likviditet)}.`, L(p.beslutninger).filter((b) => b.status === "bekraeftet").length && `Besluttet: ${p.beslutninger.filter((b) => b.status === "bekraeftet").map((b) => b.tekst).join("; ")}`, L(p.beslutninger).some((b) => b.status === "afvist") && `Afvist: ${p.beslutninger.filter((b) => b.status === "afvist").map((b) => b.tekst).join("; ")}`, d].filter(Boolean).join("\n").slice(0, max);
}

// ---------------- Kvalitetskontrol ----------------
/** Kontrollen er kode, ikke en AI, der roser sig selv. → { score, punkter: [{ niveau: "fejl"|"advarsel"|"ok", tekst }] } */
export function kontrol(p, nu = Date.now()) {
  const ud = [], ad = (niveau, tekst, minus = 0) => ud.push({ niveau, tekst, minus }), F = L(p.fund), K = L(p.kilder), belagt = F.filter((f) => ["fakta", "rapporteret"].includes(f.slags)), g = p.grundlag || {};
  if (!K.length) ad("fejl", "Der er ingen kilder endnu.", 30); else if (new Set(K.map((k) => k.kilde)).size < 3) ad("advarsel", "Alt bygger på færre end tre forskellige kilder.", 12);
  const gamle = K.filter((k) => k.gammel || nu - Date.parse(k.hentet) > 180 * DAG).length; if (K.length && gamle / K.length > 0.5) ad("advarsel", `${gamle} af ${K.length} kilder er gamle.`, 10);
  if (F.length && belagt.length / F.length < 0.4) ad("advarsel", `Kun ${belagt.length} af ${F.length} påstande har en kilde, der holder.`, 15);
  if (!p.antagelser) ad("advarsel", "Der er ikke regnet på økonomien.", 15);
  else {
    const vigtig = ["pris", "nye_kunder_md", "vareforbrug_pct", "cac", "faste_md"].filter((k) => !["bruger", "kilde", "forsoeg"].includes(g[k]?.slags)); if (vigtig.length) ad(vigtig.length > 3 ? "fejl" : "advarsel", `Gæt, ikke viden: ${vigtig.map((k) => FELT[k].navn.toLowerCase()).join(", ")}.`, vigtig.length * 4);
    const gl = Object.keys(g).filter((k) => FELT[k] && ["kilde", "bruger", "forsoeg"].includes(g[k].slags) && g[k].t && nu - g[k].t > 365 * DAG && p.antagelser[k]); if (gl.length) ad("advarsel", `Over et år gamle tal: ${gl.slice(0, 4).map((k) => FELT[k].navn.toLowerCase()).join(", ")}. Passer de stadig?`, 5);
    const R = regn(p.antagelser).resume, a = p.antagelser; if (R.ltv_cac != null && R.ltv_cac < 1) ad("fejl", "En kunde koster mere at få, end den tjener ind.", 15); if (R.kapitalbehov > 0) ad("advarsel", `Pengene slipper op i måned ${R.laveste_likviditet_maaned}. Der mangler ${R.kapitalbehov.toLocaleString("da-DK")} kr.`, 8);
    if (a.vaekst_pct_md > 15) ad("advarsel", `${String(a.vaekst_pct_md).replace(".", ",")} % vækst hver måned er meget optimistisk.`, 8); if (a.model === "abonnement" && !a.churn_pct_md) ad("advarsel", "Budgettet regner med, at ingen kunder stopper.", 10); if (!a.loen_md && !a.loen_efter_md?.length) ad("advarsel", "Der er ingen løn i budgettet – heller ikke til dig.", 6);
    const modstrid = p.model && ((/engang|produktsalg|webshop/i.test(p.model) && a.model === "abonnement") || (/abonnement|saas|serviceaftale/i.test(p.model) && a.model === "engangs")); if (modstrid) ad("fejl", `Forretningsmodellen er “${p.model}”, men budgettet regner med ${a.model === "abonnement" ? "abonnement" : "engangssalg"}.`, 15);
  }
  const typer = new Set(L(p.risici).map((r) => r.type)); if (!typer.size) ad("advarsel", "Ingen risici er vurderet.", 10); else { const m = ["oekonomi", "marked", "drift"].filter((t) => !typer.has(t)); if (m.length) ad("advarsel", `Risici inden for ${m.map((x) => ({ oekonomi: "økonomi", marked: "marked", drift: "drift" })[x]).join(" og ")} er ikke vurderet.`, 5); }
  if (p.maalt?.n >= 2 && Math.abs(p.maalt.omsPct ?? 0) >= 25) ad("advarsel", `Budgettet passer ikke med virkeligheden: omsætningen i Firma er ${Math.abs(p.maalt.omsPct)} % ${p.maalt.omsPct < 0 ? "lavere" : "højere"} end budgettet.`, 10);
  if (!L(p.forsoeg).some((f) => f.resultat?.dom === "bestået")) ad("advarsel", "Efterspørgslen er ikke bevist hos rigtige kunder.", 8);
  if (!ud.length) ad("ok", "Ingen huller fundet."); return { score: Math.max(0, 100 - ud.reduce((s, x) => s + x.minus, 0)), bevis: bevisScore(F), punkter: ud.map(({ minus, ...x }) => x), t: nu };
}

/** Kør kontrollen, og husk pointene, når de ændrer sig, så man kan se, om analysen bliver bedre. */
export function vurder(p, nu = Date.now()) { const k = kontrol(p, nu), v = L(p.vurderinger); if (v.at(-1)?.score !== k.score) p.vurderinger = [...v, { t: nu, score: k.score }].slice(-30); p.kvalitet = k; return k; }

/** Hvad er vigtigst at gøre nu i hvert projekt? Koden prioriterer efter faste regler. → [{ id, navn, tekst, hvorfor, spoerg, vaegt }], vigtigste først */
export function naeste(biz, nu = Date.now()) {
  const i = new Date(nu).toISOString().slice(0, 10), ud = [];
  for (const p of L(biz).filter((x) => x?.slags === "projekt" && !["afvist", "pause"].includes(x.status))) {
    const l = [], ad = (vaegt, tekst, hvorfor, spoerg) => l.push({ vaegt, tekst, hvorfor, spoerg }), R = p.antagelser ? regn(p.antagelser).resume : null, m = L(p.milepaele).filter((x) => !x.klar && x.dato).sort((a, b) => a.dato.localeCompare(b.dato))[0], t = naesteTrin(p), f = L(p.forsoeg);
    const slut = f.find((x) => !x.resultat && x.t && x.t + (x.dage || 14) * DAG < nu); if (slut) ad(95, "Skriv resultatet af forsøget", slut.hypotese, `Vis forretningsprojektet ${p.navn}`);
    if (m && m.dato < i) ad(90, `Nå milepælen: ${m.tekst}`, `Skulle være nået ${m.dato}`, `Vis forretningsprojektet ${p.navn}`); if (R && R.ltv_cac != null && R.ltv_cac < 1) ad(85, "Ret prisen eller få kunderne billigere", "En kunde koster mere at få, end den tjener ind", "Beregn budgettet over 36 måneder");
    if (p.maalt?.n >= 2 && p.maalt.omsPct <= -25) ad(80, "Ret budgettet til virkeligheden", `Omsætningen i Firma er ${-p.maalt.omsPct} % under budgettet`, "Hvordan går det i forhold til budgettet i projektet?"); if (R?.kapitalbehov > 0) ad(70, `Skaf ${R.kapitalbehov.toLocaleString("da-DK")} kr, eller start mindre`, `Pengene slipper op i måned ${R.laveste_likviditet_maaned}`, "Beregn budgettet over 36 måneder");
    if (t) ad(60, `Lav trin ${TRIN.indexOf(t) + 1} af ${TRIN.length}: ${t.navn.toLowerCase()}`, `${fremdrift(p)} trin er færdige`, `Fortsæt projektet ${p.navn}`); if (!f.length && fremdrift(p) > 2) ad(65, "Bevis efterspørgslen hos rigtige kunder", "Der er ikke planlagt et forsøg", "Lav et forretningseksperiment for projektet"); if (m && m.dato >= i) ad(40, `Næste milepæl: ${m.tekst}`, m.dato, `Vis forretningsprojektet ${p.navn}`);
    if (!l.length) ad(10, "Intet haster", "Alle trin er færdige", `Vis forretningsprojektet ${p.navn}`); l.sort((a, b) => b.vaegt - a.vaegt); ud.push({ id: p.id, navn: p.navn, ...l[0], flere: l.slice(1, 3).map((x) => x.tekst) });
  }
  return ud.sort((a, b) => b.vaegt - a.vaegt);
}

// ---------------- Sammenhænge (vidensgraf over egne data) ----------------
const ord = (t) => new Set(norm(t).split(" ").filter((w) => w.length > 4 && !/^(eller|deres|virksomhed|kunde|kunder|firma|firmaer|private|mindre|danske|danmark|service|løsning|hjælper|system)$/.test(w)));
const lig = (a, b) => { const x = ord(a), y = ord(b); let n = 0; for (const w of x) if (y.has(w)) n++; return n; };
/** Knuder og kanter ud fra det, der allerede er gemt. Hver kant har "hvorfra", så den kan spores. */
export function graf(s) {
  const n = new Map(), e = [], k = (type, navn, ref = "") => { const i = `${type}:${ref || norm(navn)}`; if (!n.has(i)) n.set(i, { id: i, type, navn: tx(navn, 100), ...(ref ? { ref } : {}) }); return i; }, kant = (a, b, rel, hvorfra) => e.push({ a, b, rel, hvorfra });
  for (const c of L(s.business?.companies)) k("firma", c.navn, c.id);
  for (const p of L(s.biz).filter((x) => x?.slags === "projekt")) {
    const i = k("projekt", p.navn, p.id); if (p.firma && n.has(`firma:${p.firma}`)) kant(i, `firma:${p.firma}`, "hører til", "projektet");
    if (p.kunde) kant(i, k("maalgruppe", p.kunde), "målgruppe", "projektet"); for (const m of L(p.trin?.ide?.data?.maalgruppe)) kant(i, k("maalgruppe", m), "målgruppe", "trin 1"); if (p.model) kant(i, k("model", p.model), "model", "projektet");
    for (const c of L(p.konkurrenter)) kant(i, k("konkurrent", c.navn), "konkurrent", c.url || "research"); for (const l of L(p.trin?.drift?.data?.leverandoerer)) kant(i, k("leverandoer", l), "leverandør", "trin 7"); for (const t of L(p.trin?.produkt?.data?.teknologi)) kant(i, k("teknologi", t), "teknologi", "trin 5");
    for (const r of L(p.risici).slice(0, 6)) kant(i, k("risiko", r.tekst), "risiko", "risikovurdering"); for (const b of L(p.beslutninger)) kant(i, k("beslutning", b.tekst, b.id), BESLUT[b.status].toLowerCase(), "beslutning"); for (const f of L(p.forsoeg)) kant(i, k("forsoeg", f.hypotese, f.id), "testet af", "forsøg");
  }
  for (const l of L(s.settings?.leads?.list).slice(0, 300)) k("lead", l.navn, String(l.cvr || norm(l.navn)));
  for (const x of L(s.lab).slice(0, 200)) { const i = k("konstruktion", x.navn, x.id); for (const p of L(s.biz)) if (p?.slags === "projekt" && lig(x.navn, `${p.navn} ${p.ide}`)) kant(`projekt:${p.id}`, i, "kan bruge", "Jarvis Labs"); }
  return { knuder: [...n.values()], kanter: e };
}
export function lignende(s, p, max = 5) { return L(s.biz).filter((x) => x?.slags === "projekt" && x.id !== p.id).map((x) => { const g = []; if (p.model && norm(x.model) === norm(p.model)) g.push(`samme model (${p.model})`); const m = lig([p.kunde, L(p.trin?.ide?.data?.maalgruppe).join(" ")].join(" "), [x.kunde, L(x.trin?.ide?.data?.maalgruppe).join(" ")].join(" ")); if (m) g.push("samme slags kunder"); const k = L(p.konkurrenter).filter((c) => L(x.konkurrenter).some((d) => norm(d.navn) === norm(c.navn))); if (k.length) g.push(`samme konkurrent (${k[0].navn})`); const o = lig(`${p.navn} ${p.ide}`, `${x.navn} ${x.ide}`); if (o > 1) g.push("samme emne"); return { p: x, grunde: g, n: g.length * 3 + m + o }; }).filter((x) => x.grunde.length).sort((a, b) => b.n - a.n).slice(0, max); }
/** Antagelser, der viste sig forkerte: dumpede forsøg, og tal, hvor en måling afløste et skøn. */
export function forkerte(s) { const ud = []; for (const p of L(s.biz).filter((x) => x?.slags === "projekt")) { for (const f of L(p.forsoeg)) if (f.resultat?.dom === "dumpet") ud.push({ projekt: p.navn, tekst: f.hypotese, hvorfor: `Forsøget gav ${String(f.resultat.pct).replace(".", ",")} % mod målet ${f.maal_pct} %.`, t: f.resultat.t || f.t }); if (p.maalt?.n >= 2 && Math.abs(p.maalt.omsPct ?? 0) >= 25) ud.push({ projekt: p.navn, tekst: `Omsætning: budget ${p.maalt.bOms.toLocaleString("da-DK")} kr, rigtigt ${p.maalt.oms.toLocaleString("da-DK")} kr`, hvorfor: `${p.maalt.n} hele måneder målt mod Firma`, t: p.maalt.t }); const v = L(p.ver); for (const [k, g] of Object.entries(p.grundlag || {})) if (g.slags === "forsoeg" && v.length > 1) { const gl = v.find((x) => x.t < g.t)?.a?.[k]; if (gl != null && gl !== p.antagelser[k]) ud.push({ projekt: p.navn, tekst: `${FELT[k].navn}: gættet ${gl}, målt ${p.antagelser[k]}`, hvorfor: g.note || "Målt i forsøg", t: g.t }); } } return ud.sort((a, b) => b.t - a.t).slice(0, 20); }
/** Svar på spørgsmål om det, der allerede er undersøgt. → { overskrift, punkter: [{ tekst, note, projekt }] } */
export function spoerg(s, q) {
  const t = String(q), P = L(s.biz).filter((x) => x?.slags === "projekt"), G = graf(s), fra = (p) => ({ projekt: p.id });
  if (/forkert|tog fejl|ikke holdt|incorrect|wrong/i.test(t)) return { overskrift: "Antagelser, der ikke holdt", punkter: forkerte(s).map((x) => ({ tekst: x.tekst, note: `${x.projekt}: ${x.hvorfor}` })) };
  if (/samme (?:kunder|målgruppe|marked)|same (?:target|market|customers)/i.test(t)) { const m = new Map(); for (const k of G.kanter.filter((x) => x.rel === "målgruppe")) for (const w of ord(G.knuder.find((n) => n.id === k.b).navn)) m.set(w, new Set([...(m.get(w) || []), k.a])); const set = new Set(); return { overskrift: "Projekter med samme slags kunder", punkter: [...m].filter(([, v]) => v.size > 1).filter(([, v]) => { const n = [...v].sort().join(); return !set.has(n) && set.add(n); }).map(([w, v]) => ({ tekst: [...v].map((i) => G.knuder.find((n) => n.id === i).navn).join(" og "), note: `Begge sælger til: ${w}` })) }; }
  if (/lignende|samme (?:forretnings)?model|ligner|similar/i.test(t)) { const p = findProjekt(s.biz, "", s.settings?.bizAktiv); return { overskrift: p ? `Ligner ${p.navn}` : "Lignende projekter", punkter: p ? lignende(s, p).map((x) => ({ tekst: x.p.navn, note: x.grunde.join(", "), ...fra(x.p) })) : [] }; }
  if (/leverandør|supplier/i.test(t)) return { overskrift: "Leverandører i dine projekter", punkter: G.kanter.filter((k) => k.rel === "leverandør").map((k) => ({ tekst: G.knuder.find((n) => n.id === k.b).navn, note: G.knuder.find((n) => n.id === k.a).navn })) };
  if (/(?:vores|egen|eksisterende|existing).{0,20}(?:teknologi|teknik|technology)/i.test(t)) return { overskrift: "Det, du allerede har, og hvor det kan bruges", punkter: G.kanter.filter((k) => ["kan bruge", "teknologi"].includes(k.rel)).map((k) => ({ tekst: G.knuder.find((n) => n.id === k.b).navn, note: `${G.knuder.find((n) => n.id === k.a).navn} (${k.hvorfra})` })) };
  if (/beslut|decision/i.test(t)) return { overskrift: "Beslutninger", punkter: P.flatMap((p) => L(p.beslutninger).map((b) => ({ tekst: b.tekst, note: `${p.navn} · ${BESLUT[b.status]} · ${new Date(b.t).toLocaleDateString("da-DK")}`, ...fra(p) }))) };
  const o = [...ord(t.replace(/hvilke|muligheder|undersøgt|tidligere|projekter|forretning\w*|previously|researched|opportunities|which|business/gi, " "))], ide = L(s.biz).filter((x) => x?.slags === "ideer").flatMap((b) => b.ideer.map((i) => ({ tekst: i.navn, note: `Idé · ${i.score.total}/100 · ${new Date(b.createdAt).toLocaleDateString("da-DK")}`, soeg: `${i.navn} ${i.beskrivelse} ${b.emne}` })));
  const und = L(s.biz).filter((x) => x?.slags === "research").map((x) => ({ tekst: x.emne, note: `Undersøgt ${new Date(x.createdAt).toLocaleDateString("da-DK")} · ${L(x.kilder).length} kilder`, soeg: `${x.emne} ${x.kort || ""}` }));
  const alle = [...P.map((p) => ({ tekst: p.navn, note: `${STATUS[p.status]} · trin ${fremdrift(p)}/9 · ${p.kilder.length} kilder`, soeg: `${p.navn} ${p.ide} ${L(p.fund).map((f) => f.tekst).join(" ")}`, ...fra(p) })), ...ide, ...und];
  return { overskrift: "Det har vi undersøgt", punkter: alle.filter((x) => !o.length || o.some((w) => norm(x.soeg).includes(w))).map(({ soeg, ...x }) => x).slice(0, 20) };
}

// ---------------- Portefølje ----------------
export function portefoelje(s, nu = new Date()) {
  const b = s.business || {}, firmaer = L(b.companies).length ? allFirmsSummary(b, nu) : [], P = L(s.biz).filter((x) => x?.slags === "projekt" && x.status !== "afvist"), fund = [], ad = (slags, tekst) => fund.push({ slags, tekst });
  const oms = firmaer.map((f) => ({ id: f.id, navn: f.navn, oms: f.revenue.reduce((x, y) => x + y.value, 0), udg: f.costs.reduce((x, y) => x + y, 0), top: f.top })), ialt = oms.reduce((x, y) => x + y.oms, 0);
  for (const f of oms) if (ialt > 0 && oms.length > 1 && f.oms / ialt > 0.7) ad("Afhængighed", `${f.navn} står for ${Math.round(f.oms / ialt * 100)} % af omsætningen de seneste seks måneder.`);
  for (const f of oms) { const t = f.top?.[0]; const sum = f.top?.reduce((x, y) => x + y.beloeb, 0); if (t && sum > 0 && t.beloeb / sum > 0.5 && f.top.length > 1) ad("Afhængighed", `${f.navn}: kunden ${t.navn} fylder ${Math.round(t.beloeb / sum * 100)} % af de fem største kunders køb.`); }
  const paa = (key, slags, tekst) => { const m = new Map(); for (const c of L(b.companies)) for (const x of L(scope(b, c.id)[key])) { const n = norm(key === "expenses" ? x.tekst : x.navn); if (n.length > 2) m.set(n, { navn: x.navn || x.tekst, f: new Set([...(m.get(n)?.f || []), c.navn]) }); } for (const v of m.values()) if (v.f.size > 1) ad(slags, `${v.navn} ${tekst} ${[...v.f].join(" og ")}.`); };
  paa("customers", "Fælles kunde", "er kunde i"); paa("employees", "Fælles medarbejder", "arbejder i"); paa("expenses", "Fælles udgift", "købes i");
  const kunder = firmaer.map((f) => [f.navn, f.kunder]).filter(([, n]) => n > 0); if (kunder.length > 1) ad("Mersalg", `${kunder.map(([n, k]) => `${n} har ${k} kunder`).join(", ")}. Spørg dem om det andet firmas ydelser – men kun som loven tillader.`);
  const projekter = P.map((p) => { const R = p.antagelser ? regn(p.antagelser).resume : null, k = p.kvalitet || kontrol(p, +nu); return { id: p.id, navn: p.navn, status: p.status, fremdrift: fremdrift(p), firma: p.firma, score: p.score ?? null, resultat: R?.resultat ?? null, kapitalbehov: R ? Math.max(0, R.kapitalbehov) + p.antagelser.egenkapital : null, kvalitet: k.score }; });
  const kap = projekter.reduce((x, y) => x + (y.kapitalbehov || 0), 0); if (projekter.length > 1 && kap) ad("Penge", `Projekterne kræver tilsammen ca. ${Math.round(kap).toLocaleString("da-DK")} kr, hvis alle startes.`);
  for (let i = 0; i < P.length; i++) for (const x of lignende({ biz: P.slice(i) }, P[i], 2)) ad("Overlap", `${P[i].navn} og ${x.p.navn}: ${x.grunde.join(", ")}.`);
  const typer = new Map(); for (const p of P) for (const t of new Set(L(p.risici).filter((r) => r.score >= 12).map((r) => r.type))) typer.set(t, (typer.get(t) || 0) + 1); for (const [t, n] of typer) if (n > 1) ad("Risiko samlet ét sted", `${n} projekter har samme slags store risiko (${t}).`);
  return { firmaer: oms.map(({ top, ...f }) => ({ ...f, resultat: f.oms - f.udg })), projekter: projekter.sort((a, b2) => (b2.score ?? 0) - (a.score ?? 0)), fund, ialt };
}
/** Er tallene i firmaet nok til at sige, om det tjener penge? Seneste seks måneder, ekskl. moms, fra fakturaer og udgifter i Firma. */
export function firmaTal(s, firmaId, nu = new Date()) { const b = s.business || {}, f = L(b.companies).length ? allFirmsSummary(b, nu).find((x) => x.id === (firmaId || s.settings?.activeFirm)) || allFirmsSummary(b, nu)[0] : null; if (!f) return null; const oms = f.revenue.reduce((x, y) => x + y.value, 0), udg = f.costs.reduce((x, y) => x + y, 0); return { navn: f.navn, id: f.id, oms, udg, resultat: oms - udg, margin_pct: oms ? Math.round((oms - udg) / oms * 1000) / 10 : null, maaneder: f.revenue.map((r, i) => ({ navn: r.label, oms: r.value, udg: f.costs[i] })), kunder: f.kunder, udestaaende: f.udestaaende, overForfald: f.overForfaldBeloeb, tilbud: f.tilbudVaerdi, top: f.top, udgifterMangler: oms > 0 && !udg }; }
/** Firmaets omsætning og udgifter pr. måned (ekskl. moms) op til to år tilbage, regnet af firms.js. foerste = måneden med det første bilag. */
export function firmaMaaneder(s, firmaId, nu = new Date()) {
  const b = s.business || {}, C = L(b.companies), c = C.find((x) => x.id === firmaId) || C.find((x) => x.id === s.settings?.activeFirm) || C[0]; if (!c) return null; const v = scope(b, c.id), m = {};
  for (let k = 3; k >= 0; k--) { const d = new Date(Date.UTC(nu.getUTCFullYear(), nu.getUTCMonth() - k * 6, 15)), f = firmStats(v, d, c.frist || 8); f.revenue.forEach((r, i) => { m[new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 5 + i, 1)).toISOString().slice(0, 7)] = { oms: r.value, udg: f.costs[i] }; }); }
  return { id: c.id, navn: c.navn, antal: C.length, maaneder: m, foerste: Object.keys(m).sort().find((k) => m[k].oms || m[k].udg) || "" };
}
/** En forretningsplan fra business_plan bliver til et projekt, så man kan regne og bygge videre på den. */
export function fraPlan(plan, nu = Date.now()) { const pl = plan.plan || {}, p = nytProjekt({ navn: pl.navn || plan.navn, ide: pl.idé || pl.resume || plan.navn, nu }); p.planId = plan.id; p.score = plan.idetest?.total ?? null; p.status = "undersoeges"; p.kilder = L(pl._kilder).map((k) => ({ title: tx(k.title, 180), url: k.url, text: tx(k.snippet, 600), kilde: (() => { try { return new URL(k.url).hostname.replace(/^www\./, ""); } catch { return ""; } })(), udgivet: "", hentet: new Date(nu).toISOString().slice(0, 10), tillid: "enkelt kilde", gammel: false })); p.risici = L(pl.risici).map((r) => ({ tekst: tx(r, 260), type: "marked", alvor: 3, sands: 3, score: 9, modtraek: "" })).slice(0, 10); if (plan.antagelser) saetAntagelser(p, plan.antagelser, { slags: "skoen", tekst: "Budget fra forretningsplanen", nu }); return p; }
export { vurderFund };
