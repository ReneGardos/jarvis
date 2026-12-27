// Ejendomsmotoren: finder selv den bedste plan for en case, hvor stor risikoen er, og hvad alle ejendomme betyder for pengene det næste år.
// Kun rene funktioner (testes i node). Tallene er regnestykker på det, der er tastet, ikke rådgivning.
import { estateSummary, insights, nextDue, normalizeEstate, num, saleCalc, FREQ } from "./estates.js";
import { SATSER, dealCalc, maxBid } from "./bolig.js";
import { budgetStatus, dageTil, iDag, normSag, plusDage, sagStatus, tidsplan } from "./byggesag.js";
import { kortNavn, laaneluft, m2prisFor, naesteSkridt, regnCase } from "./ejd.js";

const kr = (n) => `${Math.round(n).toLocaleString("da-DK")} kr`, ren = (c) => Object.fromEntries(Object.entries(c || {}).filter(([, v]) => v !== "" && v != null));
const prov = (c) => { try { return dealCalc(c); } catch { return null; } };
export const MAAL = 15;

// ---------------- Den bedste plan for en købscase ----------------
/** Så mange m² må der højst bygges til i regnestykket: byggeretten, hvis den er kendt, ellers casens eget tal. */
export const maksTilbyg = (c = {}) => (c.byggeret_rest_m2 != null && c.byggeret_rest_m2 !== "" ? Math.max(0, Math.floor(num(c.byggeret_rest_m2))) : num(c.tilbyg_m2));
/** Veje at gå med samme hus. "Sælg uden at sætte i stand" er med vilje ikke med: m²-prisen gælder boliger i almindelig stand, så et slidt hus ville se alt for godt ud. Hver vej: { id, navn, hvad, deal, bud, aendring }. Bedste gevinst først. */
export function strategier(c0 = {}) {
  const c = ren(c0), nu = prov(c); if (!nu) return []; const m = num(c.tilbyg_m2), maks = maksTilbyg(c), reno = num(c.renovering), L = [];
  const add = (id, navn, hvad, aendring) => { const n = { ...c, ...aendring }, deal = prov(n); if (deal) L.push({ id, navn, hvad, aendring, deal, bud: maxBid(n, MAAL) }); };
  add("nu", "Som du har skrevet", [m && `${Math.round(m)} m² til`, reno && (m ? "sat i stand" : "Sat i stand")].filter(Boolean).join(", ") || "Uden byggeri", {});
  if (m) add("uden", "Uden tilbygning", reno ? "Kun sat i stand" : "Som huset står", { tilbyg_m2: 0 });
  if (maks > m) add("fuld", "Brug hele byggeretten", `${maks} m² til`, { tilbyg_m2: maks });
  return L.sort((a, b) => b.deal.fortjeneste - a.deal.fortjeneste);
}
/** Hvad flytter casen mest? Hvert greb er regnet for sig: { id, tekst, detalje, kr, aendring, selv }. selv = noget, du bestemmer. */
export function greb(c0 = {}) {
  const c = ren(c0), nu = prov(c); if (!nu) return []; const i = nu.input, L = [];
  const add = (id, tekst, detalje, aendring, selv = true) => { const d = prov({ ...c, ...aendring }); if (d) { const v = d.fortjeneste - nu.fortjeneste; if (v > 999) L.push({ id, tekst, detalje, kr: v, aendring, selv }); } };
  const maks = maksTilbyg(c), m2v = i.m2pris * i.standard;
  if (i.tilbyg_m2 && m2v < i.tilbyg_pris_m2) add("uden", "Drop tilbygningen", `En m² koster ${kr(i.tilbyg_pris_m2)} at bygge og sælges for ${kr(m2v)}`, { tilbyg_m2: 0 });
  if (maks > i.tilbyg_m2) add("mere", `Byg ${maks} m² til`, `Byggeretten tillader det, og en m² er mere værd, end den koster`, { tilbyg_m2: maks });
  add("pris", "Køb 5 % billigere", `${kr(i.koebspris * 0.95)} i stedet for ${kr(i.koebspris)}`, { koebspris: Math.round(i.koebspris * 0.95) });
  if (nu.byggeri) add("bygge", "Byg 10 % billigere", "Flere tilbud, brugte materialer eller mere eget arbejde", { renovering: Math.round(i.renovering * 0.9), tilbyg_pris_m2: Math.round(i.tilbyg_pris_m2 * 0.9) });
  if (i.maaneder > 6) add("tid", "Sælg tre måneder før", "Færre renter og mindre drift", { maaneder: i.maaneder - 3 });
  if (i.rente_pct >= 2) add("rente", "Lån 1 procentpoint billigere", "Indhent tilbud fra flere banker", { rente_pct: Math.round((i.rente_pct - 1) * 10) / 10 }, false);
  return L.sort((a, b) => b.kr - a.kr);
}
/** Planen: den bedste vej plus den pris, der skal til for at nå målet. → { vej, gevinst, forbedring, bud, naar, tekst } */
export function bedstePlan(c0 = {}) {
  const V = strategier(c0); if (!V.length) return null; const vej = V[0], nu = V.find((x) => x.id === "nu"), pris = num(c0.koebspris), forbedring = vej.deal.fortjeneste - nu.deal.fortjeneste, naar = vej.deal.margin >= MAAL;
  const gør = vej.id === "nu" ? "Behold planen" : { uden: "Drop tilbygningen", fuld: vej.navn }[vej.id], bud = vej.bud;
  const tekst = naar ? `${gør}. Så er marginen ${String(vej.deal.margin).replace(".", ",")} % til den pris, du regner med.` : bud ? `${gør}, og giv højst ${kr(bud)}. Så når casen ${MAAL} % margin.` : `Ingen af vejene når ${MAAL} % margin, selv om huset var gratis.`;
  return { vej, nu, gevinst: vej.deal.fortjeneste, forbedring, bud, naar, afslag: bud && pris > bud ? pris - bud : 0, tekst };
}
/** Løfter istandsættelsen prisen nok? Regnestykket kender kun faktoren "standard"; er den 1, tæller renoveringen kun som udgift. */
export function renoTjek(c0 = {}) {
  const d = prov(ren(c0)); if (!d || !d.input.renovering) return null; const i = d.input, areal = i.boligareal + i.tilbyg_m2, noedvendig = Math.ceil((i.renovering / (areal * i.m2pris)) * 1000) / 10, regnet = Math.round((i.standard - 1) * 1000) / 10;
  return { noedvendig, regnet, daekket: regnet >= noedvendig };
}

// ---------------- Risiko ----------------
const terning = (a) => () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
/** Trekantfordeling: mindst, mest sandsynlig, højest. */
const trekant = (r, a, m, b) => { const u = r(), f = (m - a) / (b - a); return u < f ? a + Math.sqrt(u * (b - a) * (m - a)) : b - Math.sqrt((1 - u) * (b - a) * (b - m)); };
export const UDSVING = { salg: [-0.12, 0, 0.1], byg: [-0.1, 0.05, 0.35], md: [-1, 1, 8] };
/** 2.000 forløb af samme case, hvor salgspris, byggepris og tid svinger. Samme tal ind giver samme svar ud. */
export function risiko(c0 = {}, { n = 2000 } = {}) {
  const d = prov(ren(c0)); if (!d) return null; const i = d.input, r = terning(Math.round(i.koebspris + i.m2pris * 7 + d.byggeri * 3 + i.maaneder)), ud = new Float64Array(n);
  const fast = i.koebspris + d.koebOmk + d.salgOmk, salg = (i.boligareal + i.tilbyg_m2) * i.m2pris * i.standard; let tab = 0, maal = 0;
  for (let k = 0; k < n; k++) {
    const by = d.byggeri * (1 + (d.byggeri ? trekant(r, ...UDSVING.byg) : 0)), md = Math.max(1, i.maaneder + trekant(r, ...UDSVING.md)), kost = fast + by + (i.koebspris + by / 2) * (i.rente_pct / 100) * (md / 12) + i.ejerudgift_md * md, f = salg * (1 + trekant(r, ...UDSVING.salg)) - kost;
    ud[k] = f; if (f < 0) tab++; if (f / kost >= MAAL / 100) maal++;
  }
  ud.sort(); const p = (q) => Math.round(ud[Math.min(n - 1, Math.floor(q * n))]), lo = p(0.01), hi = p(0.99), N = 22, trin = (hi - lo) / N || 1, soejler = Array.from({ length: N }, (_, k) => ({ fra: Math.round(lo + k * trin), til: Math.round(lo + (k + 1) * trin), n: 0 }));
  for (const v of ud) if (v >= lo && v <= hi) soejler[Math.min(N - 1, Math.floor((v - lo) / trin))].n++;
  return { tab_pct: Math.round((tab / n) * 100), maal_pct: Math.round((maal / n) * 100), daarlig: p(0.1), midt: p(0.5), god: p(0.9), soejler };
}

// ---------------- Lej ud i stedet ----------------
/** Køb og lej ud: hvad er der tilbage om måneden, og hvilken leje går det lige op ved? Renter regnes af lånet, afdrag er ikke med. */
export function lejUd(c0 = {}, leje_md = 0) {
  const d = prov({ ...ren(c0), tilbyg_m2: 0 }); if (!d) return null; const i = d.input, egen = d.egenkapital, renter = (d.laan * i.rente_pct) / 1200, leje = num(leje_md), netto = leje - i.ejerudgift_md - renter;
  return { leje, renter: Math.round(renter), drift: i.ejerudgift_md, netto_md: Math.round(netto), nul: Math.ceil((renter + i.ejerudgift_md) / 50) * 50, afkast_pct: egen > 0 && leje ? Math.round(((netto * 12) / egen) * 1000) / 10 : null, brutto_pct: leje ? Math.round(((leje * 12) / (i.koebspris + d.koebOmk + d.byggeri)) * 1000) / 10 : null, egenkapital: egen };
}

// ---------------- En ejendom, du ejer ----------------
/** Tre veje for en ejendom, du ejer: behold, byg til, sælg. Kun det, der kan regnes. */
export function ejerplan(p) {
  if (!p?.ejendom || p.ejendom.status === "solgt") return null; const e = normalizeEstate(p.ejendom), r = estateSummary(e), s = r.vaerdi ? saleCalc(e) : null, m = m2prisFor(p), rest = p.mappe?.byggeret?.rest_m2 ?? null, pris = SATSER.tilbyg_m2;
  return { egen: r.egen, behold: { md: r.egen ? -r.udgiftMd : r.cashflowMd, opsparing_md: r.maaned.afdrag, afkast_pct: r.egen ? null : r.afkast_pct, friv: r.friv }, saelg: s ? { provenu: s.provenu, avance: s.avance, skat: s.skat } : null,
    byg: m ? { m2pris: m.m2pris, koster: pris, pr_m2: m.m2pris - pris, rest_m2: rest, gevinst: rest > 0 ? Math.round(rest * (m.m2pris - pris)) : null } : null };
}

// ---------------- På tværs ----------------
const md = (iso) => String(iso).slice(0, 7), naesteMd = (m, k = 1) => { const [y, q] = m.split("-").map(Number), d = new Date(Date.UTC(y, q - 1 + k, 1)); return d.toISOString().slice(0, 7); };
/** Pengestrømmen, hvis casen købes: egne penge ved overtagelsen, byggeriet i første halvdel, renter og drift undervejs, resten efter lånet ved salget. */
export function koebsstroem(c0 = {}, today = iDag(), start = 2) {
  const d = prov(ren(c0)); if (!d) return null; const i = d.input, n = Math.max(1, Math.round(i.maaneder)), byg = Math.max(1, Math.ceil(n / 2)), m0 = naesteMd(md(today), start), ud = [];
  ud.push({ md: m0, kr: -(i.koebspris - d.laan + d.koebOmk), tekst: "Udbetaling og handel" });
  for (let k = 0; k < n; k++) { const m = naesteMd(m0, k); if (k < byg && d.byggeri) ud.push({ md: m, kr: -d.byggeri / byg, tekst: "Byggeri" }); ud.push({ md: m, kr: -((d.laan * i.rente_pct) / 1200 + i.ejerudgift_md), tekst: "Renter og drift" }); }
  ud.push({ md: naesteMd(m0, n), kr: d.salgspris - d.salgOmk - d.laan, tekst: "Salg, efter lånet er indfriet" }); return ud;
}
/** Penge ind og ud pr. måned det næste år: leje, drift, ydelser og det, byggesagerne mangler at koste. */
export function likviditet(L = [], ctxFor = () => ({}), today = iDag(), { antal: a0 = 12, kapital = 0, koeb = [] } = {}) {
  const stroem = koeb.map((x) => ({ x, s: koebsstroem(x.case, today) })).filter((q) => q.s), sidst = stroem.map((q) => q.s.at(-1).md).sort().at(-1); let antal = a0; while (sidst && antal < 24 && naesteMd(md(today), antal - 1) < sidst) antal++;
  const M = Array.from({ length: antal }, (_, k) => ({ md: naesteMd(md(today), k), ind: 0, drift: 0, laan: 0, byg: 0, koeb: 0, salg: 0, poster: [] })), find = (m) => M.find((x) => x.md === m);
  const laeg = (m, felt, v, tekst) => { const x = find(m); if (!x || !v) return; x[felt] += v; if (tekst) x.poster.push({ tekst, kr: Math.round(v), felt }); };
  const fast = (post, felt, belob, navn, til) => {      // kendt dato og sjælden betaling lægges i sin måned; ellers fordeles den
    const n = FREQ[post.frekvens] ?? 12, v = num(belob); if (!v) return;
    if (!n) { if (post.dato >= today) laeg(md(post.dato), felt, v, navn); return; }
    const d = n < 12 ? nextDue(post, today) : null;
    if (d) { for (let m = md(d); m <= M.at(-1).md; m = naesteMd(m, 12 / n)) laeg(m, felt, v, navn); return; }
    for (const x of M) if (!til || x.md <= md(til)) x[felt] += (v * n) / 12;
  };
  for (const p of L) {
    if (p.ejendom && p.ejendom.status !== "solgt" && p.ejendom.status !== "koeb") {
      const e = normalizeEstate(p.ejendom);
      for (const u of e.udgifter) fast(u, "drift", u.beloeb, `${u.navn || "Udgift"}, ${p.navn}`); for (const l of e.laan) fast(l, "laan", l.ydelse, `${l.navn}, ${p.navn}`); for (const i of e.indtaegter) if (!i.til || i.til >= today) fast(i, "ind", i.beloeb, `${i.navn || "Leje"}, ${p.navn}`, i.til);
      for (const o of e.opgaver) if (o.status !== "faerdig" && num(o.pris)) laeg(o.forfald && o.forfald >= today ? md(o.forfald) : md(today), "byg", num(o.pris), `${o.tekst}, ${p.navn}`);
    }
    for (const s0 of p.sager) {
      const s = normSag(s0); if (s.afsluttet) continue; const b = budgetStatus(s), rest = Math.max(0, b.ventet - b.brugt); if (!rest) continue;
      const t = tidsplan(s, ctxFor(p, s), today).trin.find((x) => x.id === "byg"), fra = md(t.fra > today ? t.fra : today), til = md(t.til > today ? t.til : today), mdr = []; for (let m = fra; m <= til; m = naesteMd(m)) mdr.push(m);
      for (const m of mdr) laeg(m, "byg", rest / mdr.length, `Byggeri, ${p.navn}`);
    }
  }
  for (const { x, s } of stroem) for (const q of s) laeg(q.md, q.kr < 0 ? "koeb" : "salg", Math.abs(q.kr), `${q.tekst}, ${kortNavn(x.adresse)}`);
  let sum = Math.round(num(kapital)); for (const x of M) { x.netto = Math.round(x.ind + x.salg - x.drift - x.laan - x.byg - x.koeb); sum += x.netto; x.sum = sum; for (const k of ["ind", "drift", "laan", "byg", "koeb", "salg"]) x[k] = Math.round(x[k]); }
  const lav = M.reduce((a, x) => (x.sum < a.sum ? x : a), M[0]), tot = (k) => M.reduce((a, x) => a + x[k], 0);
  return { mdr: M, lavest: lav && lav.sum < 0 ? { md: lav.md, kr: lav.sum } : null, bund: lav ? { md: lav.md, kr: lav.sum } : null, kapital: Math.round(num(kapital)), slut: sum, ind: tot("ind") + tot("salg"), ud: tot("drift") + tot("laan") + tot("byg") + tot("koeb"), byg: tot("byg"), tom: !M.some((x) => x.ind || x.drift || x.laan || x.byg || x.koeb) };
}
/** Alle datoer det næste år, på tværs: { dato, dage, tekst, p, slags }. */
export function kalender(L = [], ctxFor = () => ({}), today = iDag(), dage = 365) {
  const slut = plusDage(today, dage), ud = [], add = (p, dato, tekst, slags, maal) => { if (dato && dato <= slut && (dato >= today || slags === "vigtig" || slags === "opgave")) ud.push({ p, dato, dage: dageTil(dato, today), tekst, slags, maal }); };
  for (const p of L) {
    if (p.ejendom && p.ejendom.status !== "solgt") { const e = normalizeEstate(p.ejendom), g = (fane) => ({ side: "ejendomme", id: e.id, fane });
      for (const l of e.laan) if (l.rentetilpasning) add(p, l.rentetilpasning, `Rentetilpasning på ${l.navn}`, "laan", g("laan")); for (const i of e.indtaegter) if (i.til) add(p, i.til, `Lejekontrakten med ${i.lejer || "lejeren"} udløber`, "leje", g("indtaegter")); for (const o of e.opgaver) if (o.status !== "faerdig" && o.forfald) add(p, o.forfald, o.tekst, "opgave", g("opgaver")); }
    for (const s0 of p.sager) { const s = normSag(s0); if (s.afsluttet) continue; const t = tidsplan(s, ctxFor(p, s), today), g = { side: "byggesag", id: s.id }; for (const f of t.frister) add(p, f.dato, f.tekst, f.slags === "vigtig" ? "vigtig" : "sag", g); add(p, t.slut, "Byggesagen ventes færdig", "slut", g); }
  }
  return ud.sort((a, b) => a.dato.localeCompare(b.dato));
}
/** Vigtigst nu på tværs. Pointene: fejl og overskredne frister først, så store beløb, så resten. */
export function vigtigst(L = [], ctxFor = () => ({}), today = iDag()) {
  const ud = [], add = (p, x) => ud.push({ p, ...x });
  for (const p of L) {
    if (p.fase === "ude") continue; const n = naesteSkridt(p, ctxFor), basis = { fare: 60, varsel: 40, ok: 26, info: 22 }[n.tone] ?? 20;
    const c = p.bolig && !p.ejendom && p.bolig.status !== "droppet" && regnCase(p.bolig.case).deal ? bedstePlan(p.bolig.case) : null;
    if (c && c.vej.id !== "nu" && c.forbedring > 25000) add(p, { tekst: c.vej.id === "uden" ? "Drop tilbygningen" : c.vej.navn, detalje: `Gør casen ${kr(c.forbedring)} bedre`, kr: c.forbedring, point: 48 + Math.min(12, c.forbedring / 50000), side: "bolig", id: p.bolig.id, tone: "varsel", ikon: "bulb" });
    else if (n.tekst !== "Alt er i orden") add(p, { tekst: n.tekst, detalje: n.detalje === "Mine ejendomme" ? "" : n.detalje, point: basis + (p.fase === "byg" ? 8 : 0), side: n.side, id: n.id, fane: n.fane, tone: n.tone, ikon: { byggesag: "layers", bolig: "search", ejendomme: "building" }[n.side] });
    for (const s0 of p.sager) { const s = normSag(s0); if (s.afsluttet) continue; const b = budgetStatus(s); if (b.afvigelse > 0) add(p, { tekst: "Byggeriet er dyrere end planlagt", detalje: `Ender ${kr(b.afvigelse)} over budgettet`, kr: b.afvigelse, point: 66, side: "byggesag", id: s.id, fane: "okonomi", tone: "fare", ikon: "trend" }); const st = sagStatus(s, ctxFor(p, s)); if (st.sprunget.length) add(p, { tekst: `${st.sprunget.length} ${st.sprunget.length === 1 ? "punkt er sprunget" : "punkter er sprunget"} over`, detalje: st.sprunget.slice(0, 2).map((x) => x.titel).join(", "), point: 38, side: "byggesag", id: s.id, tone: "varsel", ikon: "layers" }); }
    if (p.ejendom && p.ejendom.status !== "solgt") for (const m of insights(p.ejendom, today).filter((x) => !/^(Rentetilpasning|Lejekontrakt)/.test(x.tekst)).slice(0, 1)) add(p, { tekst: m.tekst, detalje: m.detalje, point: 34, side: "ejendomme", id: p.ejendom.id, fane: "laan", tone: "ok", ikon: "bulb" });
  }
  for (const f of kalender(L, ctxFor, today, 75)) if (f.slags !== "slut") add(f.p, { tekst: f.tekst, detalje: f.dage < 0 ? `${-f.dage} dage over tiden` : f.dage === 0 ? "I dag" : `Om ${f.dage} ${f.dage === 1 ? "dag" : "dage"}`, point: f.dage < 0 ? 80 : (f.slags === "sag" ? 40 : 58) - f.dage * 0.35 + (f.slags === "vigtig" ? 12 : 0), ...f.maal, tone: f.dage < 0 ? "fare" : f.slags !== "sag" && f.dage <= 21 ? "varsel" : "info", ikon: "calendar" });
  const set = new Set(); return ud.sort((a, b) => b.point - a.point).filter((x) => { const k = `${x.p.key}|${x.tekst}`; return set.has(k) ? false : set.add(k); });
}
/** Cases side om side: { raekker: [{ navn, vaerdier, bedst }] }. bedst = kolonnen, der vinder rækken. */
export function sammenlign(cases = []) {
  const K = cases.map((x) => ({ x, r: regnCase(x.case) })).filter((q) => q.r.deal).map((q) => ({ ...q, d: q.r.deal, ris: risiko(q.x.case) })); if (K.length < 2) return null;
  const R = (navn, f, hoej = true, enhed = "kr") => { const v = K.map(f), g = v.filter((x) => x != null), top = g.length ? (hoej ? Math.max(...g) : Math.min(...g)) : null; return { navn, enhed, vaerdier: v, bedst: new Set(g).size > 1 ? v.indexOf(top) : -1 }; };
  return { cases: K.map((q) => q.x), raekker: [R("Gevinst", (q) => q.d.fortjeneste), R("Margin", (q) => q.d.margin, true, "%"), R("Gevinst pr. måned", (q) => Math.round(q.d.fortjeneste / q.d.input.maaneder)), R("Af egne penge", (q) => q.d.afkast_egenkapital, true, "%"), R("Egne penge", (q) => q.d.egenkapital, false), R("Risiko for tab", (q) => q.ris.tab_pct, false, "%"), { ...R("Byd højst", (q) => q.r.bud || null), bedst: -1 }, R("Under udbudspris", (q) => (q.r.bud == null ? null : Math.max(0, Math.round((1 - q.r.bud / q.d.input.koebspris) * 1000) / 10)), false, "%")] };
}
/** Til "Din dag": det, der ikke allerede ligger som opgave. */
export function tilDagen(L = [], ctxFor, tasks = [], today = iDag()) {
  const har = new Set(tasks.map((t) => String(t.title || "").toLowerCase()));
  return vigtigst(L, ctxFor, today).filter((x) => x.point >= 48 && !har.has(`${x.p.navn}: ${x.tekst}`.toLowerCase()) && !har.has(`${kortNavn(x.p.adresse)}: ${x.tekst}`.toLowerCase())).slice(0, 4).map((x) => ({ id: `${x.p.key}:${x.tekst}`.slice(0, 120), navn: x.p.navn, tekst: x.tekst, detalje: x.detalje || "", score: x.point >= 80 ? 86 : x.point >= 60 ? 66 : 42, sent: x.tone === "fare" && x.point >= 80, key: x.p.key, side: x.side, maal: x.id, fane: x.fane }));
}
/** De store tal øverst. */
export function noegletal(L = []) {
  const ejet = L.filter((p) => p.ejendom && p.ejendom.status !== "solgt" && p.ejendom.status !== "koeb").map((p) => estateSummary(p.ejendom)), sum = (F, k) => F.reduce((a, x) => a + (x[k] || 0), 0), S = L.flatMap((p) => p.sager).map((s) => normSag(s)).filter((s) => !s.afsluttet).map(budgetStatus);
  const C = L.filter((p) => p.bolig && !p.ejendom && ["overvejer", "budt"].includes(p.bolig.status)).map((p) => regnCase(p.bolig.case).deal).filter(Boolean);
  return { vaerdi: sum(ejet, "vaerdi"), gaeld: sum(ejet, "gaeld"), friv: sum(ejet, "friv"), antal: ejet.length, luft: laaneluft(L.map((p) => p.ejendom).filter(Boolean)).ialt, byg_rest: S.reduce((a, b) => a + Math.max(0, b.ventet - b.brugt), 0), sager: S.length, cases: C.length, case_bedst: C.length ? Math.max(...C.map((x) => x.fortjeneste)) : null };
}
/** Til chatten: planen for en case i ord. */
export function planTekst(x) {
  const P = bedstePlan(x.case); if (!P) return `${kortNavn(x.adresse)}: mangler ${regnCase(x.case).mangler.join(", ")}.`; const g = greb(x.case).slice(0, 3), r = risiko({ ...x.case, ...P.vej.aendring });
  return `${kortNavn(x.adresse)}: ${P.tekst} Gevinst ${kr(P.gevinst)}${P.forbedring > 0 ? ` (${kr(P.forbedring)} bedre end nu)` : ""}. ${g.length ? `Det flytter mest: ${g.map((q) => `${q.tekst.toLowerCase()} (+${kr(q.kr)})`).join(", ")}. ` : ""}Risiko: tab i ${r.tab_pct} % af 2.000 regnede forløb; de fleste ender mellem ${kr(r.daarlig)} og ${kr(r.god)}. Skøn, ikke rådgivning.`;
}
