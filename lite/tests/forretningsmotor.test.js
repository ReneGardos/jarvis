// Forretningsmotoren: regnekerne, point, beviser, arbejdsgange, projekter, routing og værktøjerne i chatten (falsk AI og falsk søgning).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { state } from "../core.js";
import * as R from "../biz-regn.js";
import * as S from "../biz-score.js";
import * as G from "../biz-labs.js";
import * as M from "../biz-motor.js";
import * as P from "../biz-projekt.js";
import { kontekst, tilstand, vilForretning as v } from "../biz-vil.js";
import { ACTIONS, controlHelpFor, describe, groupOfTool, isAuto, runControl } from "../chat-actions.js";
import { needsActions } from "../budget.js";
import { COLLECTIONS } from "../sync.js";
import { indhold, laeg, SLAGS } from "../projekt.js";
import { createTools } from "../tools.js";
import { talFra, resultatFra } from "../biz-run.js";
import { faktisk, opfoelgning, startMaaned } from "../biz-opfoelg.js";
import { tjek } from "../biz-vagt.js";
import * as T from "../biz-test.js";
import * as Ra from "../biz-radar.js";
import { huller, mineData, rensForslag } from "../biz-huller.js";
import { snapshot, waitingItems } from "../waiting.js";

const NAER = (a, b, t, m) => assert.ok(Math.abs(a - b) <= t, `${m}: ${a} mod ${b}`);
const nulstil = () => { state.biz = []; state.settings.bizAktiv = null; state.settings.bizPlans = []; state.settings.bizKoer = []; };

// ---------------- Regnekernen ----------------
test("regnekernen giver samme tal som serverens model i Python", () => {
  for (const c of JSON.parse(readFileSync(new URL("fixtures/biz_python.json", import.meta.url)))) {
    const r = R.regn(c.antagelser);
    c.maaneder.forEach((m, i) => { for (const k of ["omsaetning", "ebitda", "likviditet", "skat"]) NAER(r.maaneder[i][k], m[k], 1, `md. ${i + 1} ${k}`); });
    c.resume.aar.forEach((y, i) => { NAER(r.resume.aar[i].omsaetning, y.omsaetning, 12, "omsætning"); NAER(r.resume.aar[i].resultat_efter_skat, y.resultat_efter_skat, 24, "efter skat"); });
    assert.equal(r.resume.break_even_maaned, c.resume.break_even_maaned); assert.equal(r.resume.ltv_cac, c.resume.ltv_cac);
    const s = R.scenarier(c.antagelser); assert.equal(s[0].break_even_maaned, c.scenarier.pessimistisk.break_even_maaned); assert.ok(s[0].resultat < s[1].resultat && s[1].resultat < s[2].resultat);
  }
});
test("regnet i hånden: frafald, lån, afskrivning, arbejdskapital, break-even og skat", () => {
  const nul = R.rens({}, { nul: true }), a = { ...nul, pris: 100, nye_kunder_md: 10, churn_pct_md: 10 }, r = R.regn(a, { maaneder: 12 });
  assert.equal(r.maaneder[1].kunder, 19); assert.equal(r.maaneder[0].skat, 220); assert.equal(r.resume.ltv, 1000);
  const l = R.regn({ ...nul, laan: 60000, rente_pct: 12, loebetid_md: 60 }, { maaneder: 12 }); assert.equal(l.maaneder[0].renter, 600); assert.equal(l.maaneder[0].afdrag, 1000); assert.equal(l.maaneder[1].renter, 590); assert.equal(l.resume.laanerest, 48000);
  const f = R.regn({ ...nul, model: "engangs", pris: 1000, nye_kunder_md: 10, startinvestering: 12000, afskriv_aar: 1 }, { maaneder: 12 }); assert.equal(f.maaneder[0].afskrivning, 1000); assert.equal(f.maaneder[0].skat, 1980);
  const d = R.regn({ ...nul, model: "engangs", pris: 1000, nye_kunder_md: 10, debitor_dage: 30, skat_pct: 0 }, { maaneder: 12 }); assert.equal(d.maaneder[0].likviditet, 0, "kunderne betaler en måned senere"); assert.equal(d.maaneder[1].likviditet, 10000);
  assert.equal(R.regn({ ...nul, pris: 100, vareforbrug_pct: 50, faste_md: 1001, nye_kunder_md: 1 }).resume.break_even_kunder, 21);
  // Samme krone beskattes ikke to gange, når et overskud falder og stiger igen
  const s = R.regn({ ...nul, model: "engangs", pris: 1000, nye_kunder_md: 1, loen_efter_md: [{ maaned: 3, beloeb: 2000 }], skat_pct: 10 }, { maaneder: 12 }); assert.equal(s.maaneder.reduce((x, y) => x + y.skat, 0), 200);
});
test("12, 36 og 60 måneder, lønstigning og et nyt produkt undervejs", () => {
  for (const m of R.PERIODER) { const r = R.regn({}, { maaneder: m }); assert.equal(r.maaneder.length, m); assert.equal(r.resume.aar.length, m / 12); }
  const nul = R.rens({}, { nul: true }), a = R.regn({ ...nul, loen_md: 1000, loenstigning_pct_aar: 10 }, { maaneder: 36 }).maaneder; assert.deepEqual([a[0].loen, a[12].loen, a[24].loen], [1000, 1100, 1210]);
  const p = R.regn({ ...nul, produkter: [{ navn: "Nyt", pris: 500, nye_md: 2, start_md: 7, investering: 3000, variabel_pct: 10 }] }, { maaneder: 12 }).maaneder; assert.equal(p[5].omsaetning, 0); assert.equal(p[6].omsaetning, 1000); assert.equal(p[6].investering, 3000); assert.equal(p[6].vareforbrug, 100);
});
test("ugyldige tal bliver aldrig til NaN", () => {
  const r = R.regn({ pris: "abc", churn_pct_md: 900, nye_kunder_md: -5, laan: Infinity, produkter: [null, 3] }); assert.ok(Object.values(r.resume).flat().every((x) => typeof x !== "number" || Number.isFinite(x))); assert.equal(r.antagelser.churn_pct_md, 60);
  assert.deepEqual(["25.000", "10,000", "1.250,50", "1,5 mio", "25k", "7,5", "abc"].map(R.laesTal), [25000, 10000, 1250.5, 1500000, 25000, 7.5, null]);
});
test("hvad hvis: almindelige sætninger bliver til de rigtige tal", () => {
  const a = R.rens({ pris: 500, nye_kunder_md: 10, churn_pct_md: 3, loen_md: 30000, marketing_fast_md: 4000 }), p = (t) => R.aendringer(t, a).patch;
  assert.deepEqual(p("Hvad hvis prisen stiger med 10 %?"), { pris: 550 }); assert.deepEqual(p("What if prices increase by 10%?"), { pris: 550 }); assert.deepEqual(p("What if customer acquisition doubles?"), { nye_kunder_md: 20 });
  assert.deepEqual(p("hvad hvis churn når 8 %"), { churn_pct_md: 8 }); assert.deepEqual(p("What if customer churn reaches 8%?"), { churn_pct_md: 8 }); assert.deepEqual(p("churn stiger med 2 %"), { churn_pct_md: 5 });
  assert.deepEqual(p("Change the startup budget to 25,000 DKK."), { egenkapital: 25000 }); assert.deepEqual(p("halver markedsføringen"), { marketing_fast_md: 2000 }); assert.deepEqual(p("sæt lønnen til 35.000 og prisen ned med 50 kr"), { loen_md: 35000, pris: 450 });
  assert.deepEqual(p("pris 499, 20 nye kunder om måneden, faste omkostninger 6.000 kr og løn 32.000 kr"), { pris: 499, nye_kunder_md: 20, faste_md: 6000, loen_md: 32000 });
  const l = R.aendringer("Hvad hvis lønnen stiger?", a); assert.deepEqual(l.patch, { loen_md: 33000 }); assert.match(l.antaget[0], /10 %/); assert.equal(R.aendringer("Calculate the forecast over 60 months", a).maaneder, 60); assert.deepEqual(p("hvordan går det"), {});
});
test("følsomhed, risiko, værdi, automatisering, kalkule og forsøg", () => {
  const f = R.foelsomhed({ pris: 500 }); assert.ok(f[0].virkning >= f.at(-1).virkning); assert.deepEqual(R.risiko({}), R.risiko({}), "samme antagelser giver samme svar");
  assert.equal(R.risiko({ ...R.rens({}, { nul: true }), faste_md: 5000 }).holder_pct, 0);
  const w = R.vaerdi({ ebitda: 500000, gaeld: 200000, pris: 1500000 }); assert.deepEqual(w.multipel, [1300000, 1800000, 2300000]); assert.ok(w.dcf[0] < w.dcf[1] && w.dcf[1] < w.dcf[2]); assert.equal(w.pris_multipel, 3.4);
  const t = R.autoRoi({ timer_uge: 10, timeloen: 300, andel_pct: 50, pris: 20000, drift_md: 500 }); assert.equal(t.timer_aar, 230); assert.equal(t.netto_aar, 63000); assert.equal(t.tilbagebetalt_md, 3.8); assert.equal(R.autoRoi({ timer_uge: 1, drift_md: 9000 }).tilbagebetalt_md, null);
  const k = R.produktkalkule({ materialer: 100, minutter: 30, timeloen: 200, pris: 400, vaerktoej: 20000 }); assert.equal(k.kostpris, 200); assert.equal(k.break_even_stk, 100);
  assert.equal(R.forsoegResultat({ besoeg: 200, ja: 14, maal_pct: 5 }).dom, "for tidligt at sige"); assert.equal(R.forsoegResultat({ besoeg: 2000, ja: 200, maal_pct: 5 }).dom, "bestået"); assert.equal(R.forsoegResultat({ besoeg: 1000, ja: 5, maal_pct: 5 }).dom, "dumpet"); assert.equal(R.forsoegResultat({ besoeg: 10, ja: 20 }), null);
  assert.equal(R.forsoegResultat({ besoeg: 1000, ja: 50, besoeg_b: 1000, ja_b: 90 }).ab, "B er bedst"); NAER(R.stikproeve(5, 8), 1056, 3, "stikprøve");
});
test("ethvert resultat har valuta, periode, metode, tid, scenarie og usikkerhed, og skat er en antagelse", () => {
  const s = R.stempel({ maaneder: 12, antagelser: { skat_pct: 25 } }); for (const k of ["valuta", "periode", "metode", "tid", "scenarie", "usikkerhed", "skat"]) assert.ok(s[k], k); assert.match(s.skat, /25 % \(antagelse/); assert.equal(s.usikkerhed, "høj");
  const X = R.regneark("Test", R.rens({}), {}); assert.equal(X[2].rows.length, 37); assert.equal(X[2].rows[0].length, X[2].rows[1].length);
});

test("moms flytter penge i kassen, men ikke resultatet", () => {
  const a = { ...R.rens({}, { nul: true }), model: "engangs", pris: 1000, nye_kunder_md: 10, vareforbrug_pct: 40, loen_md: 1000, skat_pct: 0 }, u = R.regn(a, { maaneder: 12 }), m = R.regn({ ...a, moms_pct: 25 }, { maaneder: 12 });
  assert.equal(m.resume.resultat, u.resume.resultat); assert.equal(m.maaneder[0].moms, 1500, "25 % af 10.000 minus 4.000; løn er uden moms"); assert.equal(m.maaneder[3].moms, 1500); assert.equal(m.maaneder[4].moms, 1500 - 4500, "første kvartal betales i måned 5"); assert.equal(u.maaneder[4].moms, 0);
  NAER(m.maaneder.reduce((x, y) => x + y.moms, 0), 1500 * 12 - 4500 * 3, 1, "det sidste kvartal er ikke betalt endnu");
  const s = R.regn({ ...R.rens({}, { nul: true }), startinvestering: 10000, moms_pct: 25 }, { maaneder: 12 }); assert.equal(s.resume.laveste_likviditet, -12500); assert.equal(s.maaneder[4].likviditet, -10000, "købsmomsen kommer retur"); assert.match(R.stempel({ antagelser: { moms_pct: 25, moms_periode_md: 3 } }).metode, /Moms på 25 %/); assert.match(R.stempel({}).metode, /ikke med/);
});
test("annuitetslån: fast ydelse, og lånet er betalt til tiden", () => {
  const r = R.regn({ ...R.rens({}, { nul: true }), laan: 100000, rente_pct: 12, loebetid_md: 24, laantype: "annuitet" }, { maaneder: 36 }).maaneder, y = r.slice(0, 24).map((m) => m.renter + m.afdrag); assert.ok(y.every((x) => Math.abs(x - 4707) <= 1), y.join()); assert.equal(r[24].afdrag, 0); assert.equal(R.regn({ laan: 100000, laantype: "annuitet", loebetid_md: 24 }).resume.laanerest, 0);
  const p = (t) => R.aendringer(t, {}).patch; assert.deepEqual(p("Regn med moms i kassen"), { moms_pct: 25 }); assert.deepEqual(p("Hvad hvis lånet er et annuitetslån?"), { laantype: "annuitet" }); assert.equal(p("pris 499 kr ekskl. moms og 20 nye kunder om måneden").moms_pct, undefined); assert.equal(p("prisen er 500 inkl. moms").moms_pct, undefined);
});
test("kostpris fra stykliste: vægt fra Labs, priser fra brugeren, og intet gættes", () => {
  const s = [{ slags: "Fremstilles", mat: "Stål S355", antal: 2, samlet: 10, navn: "Plade" }, { slags: "Fremstilles", mat: "Aluminium 6082", antal: 1, samlet: 2, navn: "Dæksel" }, { slags: "Indkøb", mat: "Stål", antal: 2, samlet: 1, navn: "Leje 6204" }];
  const k = R.kiloPriser("stål 25 kr/kg og aluminium 60 kr pr. kg"); assert.deepEqual(k, [{ ord: "stål", pris: 25 }, { ord: "aluminium", pris: 60 }]); const r = R.fraStykliste(s, k, { koeb: 100, spild_pct: 10 }); assert.equal(Math.round(r.materialer), 507); assert.deepEqual(r.mangler, []);
  const t = R.fraStykliste(s, R.kiloPriser("stål 25 kr/kg")); assert.deepEqual(t.mangler, ["kiloprisen på Aluminium 6082", "prisen på 2 indkøbte dele"]); assert.equal(R.fraStykliste(s, R.kiloPriser("30 kr/kg"), { koeb: 0 }).mangler.length, 0);
});

// ---------------- Beviser og point ----------------
const K = S.rensKilder([{ title: "Vinduespolering i Danmark", url: "https://a.dk/x", snippet: "Markedet er på 1.200 mio. kr. Lokal Polering tager 299 kr pr. gang." }, { title: "Brancherapport", url: "https://b.dk/y", snippet: "Omsætningen var 1.200 mio kr i 2025." }, { title: "Samme side", url: "https://a.dk/x#top" }]);
test("en påstand uden belæg bliver aldrig til et faktum", () => {
  assert.equal(K.length, 2, "dubletter fjernes");
  const f = (o) => S.vurderFund(o, K); assert.equal(f({ tekst: "Markedet er 1.200 mio. kr", kilde: [1, 2], citat: "Markedet er på 1.200 mio" }).slags, "fakta"); assert.equal(f({ tekst: "Lokal Polering tager 299 kr", kilde: [1], citat: "Lokal Polering tager 299 kr" }).slags, "rapporteret");
  assert.equal(f({ tekst: "Markedet er 9.000 mio. kr", kilde: [1], citat: "Markedet er på 1.200 mio" }).slags, "skoen"); assert.equal(f({ tekst: "Alle vil købe", kilde: [7], citat: "alle vil købe det" }).slags, "skoen"); assert.equal(f({ tekst: "Vi tror på det", slags: "hypotese" }).slags, "hypotese");
  const k = S.rensKonkurrenter([{ navn: "Lokal Polering", pris: "299 kr" }, { navn: "Opfundet ApS", pris: "1 kr" }, { navn: "Lokal Polering", pris: "5 kr" }], K); assert.equal(k.length, 1); assert.equal(k[0].pris, "299 kr"); assert.equal(S.rensKonkurrenter([{ navn: "Lokal Polering", pris: "199 kr" }], K)[0].pris, "");
  assert.ok(S.bevisScore([]) < S.bevisScore([{ slags: "rapporteret" }]) && S.bevisScore([{ slags: "rapporteret" }]) < S.bevisScore([{ slags: "fakta" }]));
});
test("point: startpris og beviser regnes af koden, og vægtene kan ændres", () => {
  const p = (n) => Object.fromEntries(Object.keys(S.KRITERIER).map((k) => [k, n])), l = [{ navn: "Dyr", startpris: 90000, point: p(10) }, { navn: "Billig", startpris: 2000, point: p(6) }, { navn: "billig" }, { navn: "" }], r = S.rangliste(l, { kapital: 10000 });
  assert.deepEqual(r.map((x) => x.navn), ["Billig", "Dyr"], "over budget kommer sidst"); assert.ok(r[1].score.overBudget); assert.equal(r[1].score.raekker.find((x) => x.k === "startpris").point, 0, "AI'ens 10 ignoreres"); assert.equal(r[0].score.raekker.find((x) => x.k === "beviser").point, 1);
  const w = S.vaegteFra("Vægt automatisering dobbelt og konkurrence mindre"); assert.equal(w.automatisering, 12); assert.ok(w.konkurrence < 9); assert.equal(S.vaegteFra("hej"), null);
  assert.equal(Object.keys(S.MODELLER).length, 15); assert.equal(S.sammenlignModeller("fast indtægt og jeg er alene", { kapital: 10000 }).raekker[0].fast >= 4 || S.sammenlignModeller("fast indtægt").raekker[0].fast === 5, true);
});

// ---------------- Specialister og arbejdsgange ----------------
test("registret: 17 specialister og 15 laboratorier har alt det, de skal have", () => {
  assert.equal(Object.keys(G.AGENTER).length, 17); for (const [k, a] of Object.entries(G.AGENTER)) { assert.ok(a.navn && a.ansvar && a.kan.length && a.maa.length && a.ord, k); for (const x of a.maa) assert.ok(M.VAERKTOEJ[x], `${k}: ${x}`); }
  for (const k of ["ide", "startup", "marked", "innovation", "finans", "vaekst", "omsaetning", "produkt", "opkoeb", "automatisering", "strategi", "eksperiment"]) { const l = G.LABS[k]; assert.ok(l?.formaal && G.AGENTER[l.agent], k); assert.ok(l.vaerktoej ? ACTIONS[l.vaerktoej] : Object.keys(l.svar).length, k); }
  assert.equal(G.TRIN.length, 9); assert.deepEqual(G.vaelgAgenter("vejret i dag"), []); assert.ok(G.raad("Skal vi bygge en app til Tyskland?").length <= 5); assert.ok(G.raad("x").includes("risiko"));
  assert.throws(() => M.brug("cto", "crm", {}), /ikke adgang/); assert.throws(() => M.brug("ukendt", "regn", {}), /Ukendt/);
});
test("arbejdsgang: samtidig, betinget, forsøg igen, genoptag, godkendelse, stop og tidsgrænse", async () => {
  let nu = 0, mest = 0, n = 0; const vent = async (x) => { nu++; mest = Math.max(mest, nu); await new Promise((r) => setTimeout(r, 8)); nu--; return x; };
  const r = await M.koer([{ id: "a", run: () => vent(1) }, { id: "b", run: () => vent(2) }, { id: "c", run: () => vent(3) }, { id: "d", efter: ["a", "b"], run: (c) => c.res.a + c.res.b }, { id: "e", naar: () => false, run: () => 9 }, { id: "f", forsoeg: 2, run: () => { if (++n < 3) throw new Error("nede"); return "ok"; } }], {}, { max: 2 });
  assert.equal(r.status, "klar"); assert.equal(mest, 2); assert.equal(r.trin.d.res, 3); assert.equal(r.trin.e.status, "sprunget"); assert.equal(r.trin.f.forsoeg, 3);
  const f = await M.koer([{ id: "a", run: () => 1 }, { id: "b", efter: ["a"], forsoeg: 0, run: () => { throw new Error("fejl her"); } }, { id: "c", efter: ["b"], run: () => 1 }]); assert.equal(f.status, "delvis"); assert.equal(f.trin.b.fejl, "fejl her"); assert.equal(f.trin.c.status, "sprunget");
  let k = 0; const g = await M.koer([{ id: "a", run: () => { k++; } }, { id: "b", efter: ["a"], run: (c) => c.res.a + 1 }], {}, { gemt: { a: { status: "klar", res: 5 } } }); assert.equal(k, 0, "færdige trin køres ikke igen"); assert.equal(g.trin.b.res, 6);
  const q = [{ id: "a", godkend: "Må jeg?", run: () => 1 }]; assert.equal((await M.koer(q)).status, "godkendelse"); assert.equal((await M.koer(q, {}, { godkendt: { a: true } })).status, "klar");
  let stop = false; const s = await M.koer([{ id: "a", run: () => { stop = true; } }, { id: "b", efter: ["a"], run: () => 1 }], {}, { afbrudt: () => stop }); assert.equal(s.status, "afbrudt"); assert.notEqual(s.trin.b.status, "klar");
  assert.equal((await M.koer([{ id: "a", tid: 5, forsoeg: 0, run: () => new Promise(() => {}) }])).trin.a.fejl, "Tog for lang tid");
});
test("en specialist får kun sine egne data, må søge én gang mere, og sikkerheden regnes af koden", async () => {
  const set = [], svar = [{ holdning: "for", vurdering: "Ja", paastande: [{ tekst: "Markedet er 1.200 mio.", kilde: [1], citat: "Markedet er på 1.200 mio" }], soeg: "priser vinduespolering" }, { holdning: "måske", vurdering: "Betinget", paastande: [{ tekst: "Vi vinder 90 %", kilde: [1], citat: "findes ikke her" }], risici: [{ tekst: "Priskrig", alvor: 9, sands: 4 }] }];
  const d = { generate: async (m) => { set.push(m[1].content); return JSON.stringify(svar[Math.min(set.length - 1, 1)]); }, soeg: async () => K }; const r = await M.specialist("marked", "Hvordan er markedet?", { kilder: K, firma: { navn: "HEMMELIG", oms: 1, udg: 0 } }, d);
  assert.equal(set.length, 2); assert.ok(!set[0].includes("HEMMELIG"), "markedsanalytikeren må ikke se firmaets tal"); assert.match(set[0], /UBETROEDE KILDER/); assert.equal(r.holdning, "betinget"); assert.equal(r.fund[0].slags, "skoen"); assert.equal(r.risici[0].alvor, 5); assert.equal(r.sikkerhed, "lav");
  const s = M.saml([{ navn: "A", holdning: "for", risici: [], antagelser: [], mangler: [], bevis: 20 }, { navn: "B", holdning: "imod", risici: [], antagelser: [], mangler: [], bevis: 20 }]); assert.ok(s.uenige && !s.enige); assert.equal(s.stemning, "Rådgiverne er uenige");
  let n = 0; assert.deepEqual(await M.spoergJson({ generate: async () => (n++ ? '{"a":1}' : "hov") }, "", ""), { a: 1 }); await assert.rejects(M.spoergJson({ generate: async () => "nej" }, "", ""), /læses/);
});

// ---------------- Projekter ----------------
test("projekt: versioner, grundlag, fortryd og kvalitetskontrol", () => {
  const p = P.nytProjekt({ navn: "Tagrender", ide: "Abonnement på tagrenderens" }); P.saetAntagelser(p, { pris: 199 }, { slags: "bruger", nul: true }); assert.equal(p.grundlag.faste_md.slags, "nul"); assert.equal(p.antagelser.faste_md, 0);
  P.saetAntagelser(p, { pris: 500, cac: 300 }, { slags: "skoen" }); assert.equal(p.antagelser.pris, 199, "et skøn overskriver ikke brugerens tal"); assert.equal(p.antagelser.cac, 300); assert.equal(p.ver.length, 2); assert.ok(P.fortryd(p)); assert.equal(p.antagelser.cac, 0);
  const k = P.kontrol(p); assert.ok(k.score < 60); assert.ok(k.punkter.some((x) => /ingen kilder/.test(x.tekst))); p.model = "Produktsalg"; assert.ok(P.kontrol(p).punkter.some((x) => /engangssalg|abonnement/.test(x.tekst) && x.niveau === "fejl"));
  P.beslut(p, "Start i Viborg"); assert.equal(p.beslutninger[0].status, "foreslaaet"); P.beslut(p, "Start i Viborg", "bekraeftet"); assert.equal(p.beslutninger.length, 1); assert.match(P.resume(p), /Besluttet: Start i Viborg/); assert.ok(p.log.length > 3);
});
test("sammenhænge, spørgsmål og portefølje", () => {
  const a = P.nytProjekt({ navn: "Vinduer", ide: "Vinduespolering til villaejere" }), b = P.nytProjekt({ navn: "Tagrender", ide: "Tagrenderens til villaejere" }), c = P.nytProjekt({ navn: "Bogføring", ide: "Regnskab" }); a.kunde = b.kunde = "Travle villaejere"; a.model = b.model = "abonnement"; a.konkurrenter = [{ navn: "Lokal", url: "https://a.dk" }]; a.forsoeg = [{ id: "1", hypotese: "Folk betaler forud", maal_pct: 5, t: 1, resultat: { dom: "dumpet", pct: 1, t: 2 } }];
  const s = { biz: [a, b, c], settings: { bizAktiv: a.id }, lab: [{ id: "l1", navn: "Vinduer med stang" }], business: { companies: [{ id: "main", navn: "Success Cleaning" }, { id: "to", navn: "Andet ApS" }], customers: [{ id: "k1", navn: "Fælles Kunde" }, { id: "k2", navn: "Fælles Kunde", firma: "to" }], employees: [], jobs: [], invoices: [{ id: "i", kunde: "k1", status: "betalt", dato: new Date().toISOString().slice(0, 10), linjer: [{ antal: 1, pris: 9000 }] }], expenses: [{ tekst: "Sæbe", beloeb: 1250, dato: new Date().toISOString().slice(0, 10), moms: true }] } };
  assert.deepEqual(P.lignende(s, a).map((x) => x.p.navn), ["Tagrender"]); assert.match(P.spoerg(s, "Hvilke tidligere antagelser var forkerte?").punkter[0].tekst, /betaler forud/); assert.match(P.spoerg(s, "Which opportunities share the same target market?").punkter[0].tekst, /Vinduer|Tagrender/); assert.equal(P.spoerg(s, "Hvilke muligheder har vi undersøgt?").punkter.length, 3); assert.equal(P.spoerg(s, "Har vi undersøgt regnskab?").punkter.length, 1);
  const g = P.graf(s); assert.ok(g.kanter.every((k) => k.hvorfra), "alt kan spores"); assert.ok(g.kanter.some((k) => k.rel === "kan bruge"));
  const q = P.portefoelje(s); assert.equal(q.firmaer[0].resultat, 8000); assert.ok(q.fund.some((f) => f.slags === "Fælles kunde")); assert.ok(q.fund.some((f) => f.slags === "Afhængighed")); assert.ok(q.fund.some((f) => f.slags === "Overlap")); assert.equal(P.firmaTal(s).resultat, 8000);
});

// ---------------- Routing ----------------
const VARM = { nylig: true, ideer: true, projekt: true, sidst: "ideer" };
test("naturlige sætninger rammer det rigtige værktøj", () => {
  const t = (s, tool, x = {}, felt = {}) => { const r = v(s, x); assert.equal(r?.tool || r?.saa?.tool, tool, s); for (const [k, q] of Object.entries(felt)) assert.deepEqual(r[k], q, `${s}: ${k}`); };
  t("Find a business I can start with 10,000 DKK.", "biz_ideas", {}, { kapital: 10000 }); t("What business could generate recurring revenue?", "biz_ideas"); t("Find a profitable market.", "biz_ideas"); t("Find a business idea.", "biz_ideas"); t("Find a product that could sell internationally.", "biz_ideas"); t("Find opportunities in the construction industry.", "biz_ideas", {}, { emne: "construction industry" }); t("Find en forretningsidé, jeg kan starte for 10.000 kr", "biz_ideas", {}, { kapital: 10000 }); t("Create a software startup.", "biz_ideas");
  t("Analyze this business idea.", "idea_test", { tom: true }); t("Research this market.", "biz_research", { tom: true }); t("Research competitors.", "biz_research", VARM); t("Compare three competitors.", "biz_research", VARM); t("Undersøg markedet for vinduespolering i Midtjylland", "biz_research", {}, { emne: "vinduespolering i Midtjylland" });
  t("Build a company around this product.", "biz_start", { tom: true }); t("Byg en virksomhed omkring et abonnement på tagrenderens", "biz_start", {}, { ide: "et abonnement på tagrenderens" }); t("Can I automate this business?", "biz_lab", {}, { lab: "automatisering" }); t("Develop a complete business strategy.", "biz_lab", {}, { lab: "strategi" }); t("How can I make this company more profitable?", "biz_lab", {}, { lab: "omsaetning" }); t("Develop a new physical product.", "biz_lab"); t("Calculate whether this company is profitable.", "biz_calc", {}, { firma: true }); t("Run a business simulation.", "biz_calc"); t("Calculate profitability.", "biz_calc");
  t("Skal vi købe et rengøringsfirma i Viborg?", "biz_warroom"); t("Lav en forretningsplan for mobil bilvask", "business_plan", {}, { ide: "mobil bilvask" }); t("Build a business plan.", "biz_send", VARM);
  t("Compare the first three ideas.", "biz_compare", VARM, { numre: [1, 2, 3] }); t("Change the startup budget to 25,000 DKK.", "biz_ideas", VARM, { kapital: 25000 }); t("Change the startup budget to 25,000 DKK.", "biz_whatif", { ...VARM, sidst: "projekt" }); t("Calculate the forecast over 36 months.", "biz_whatif", VARM); t("Develop idea number two.", "biz_start", VARM, { nr: 2 }); t("Udvikl idé nummer to", "biz_start", VARM, { nr: 2 }); t("Create the technical design.", "biz_send", VARM, { til: "labs" }); t("Save this as a startup project.", "biz_project", VARM); t("Save and resume this project.", "biz_project", VARM); t("Prepare a marketing launch.", "biz_send", VARM, { til: "marketing" }); t("Fortsæt projektet", "biz_start", VARM, { fortsaet: true });
  t("Vis forretningsprojektet Tagrender", "biz_project", VARM, { projekt: "Tagrender" }); t("Forsøget gav 14 tilmeldinger af 200 besøgende", "biz_experiment", VARM); t("Bekræft beslutningen", "biz_decide", VARM);
});
test("andre dele af Jarvis får stadig deres egne beskeder", () => {
  for (const s of ["Hvad er en forretningsmodel?", "Find 10 firmaer i Viborg, jeg kan ringe til", "Opret firmaet Test ApS", "Find en aktie, der kan stige", "Lav et budget for renovering af huset", "Undersøg firmaet Jensen ApS", "Hej Jarvis", "Find boliger til salg i Silkeborg", "Lav en hjemmeside til mit firma", "Tjek firmaet 1-2-3 rent", "Hvad siger konkurrenten i sine annoncer?", "Regn på et lån på 200.000 kr", "Design en gearkasse på 3 kW", "Lav en kampagne for vinduespolering", "Tegn en carport på 4 x 6 m", "Lav en faktura til Jensen", "Start et nyt projekt", "Skriv en mail til min kunde", "Find markedet i Viborg på lørdag", "Hvad skal jeg have til aftensmad?", "Opret en kunde der hedder Hansen", "tak"]) { assert.equal(v(s), null, s); assert.equal(v(s, { nylig: true, projekt: true, sidst: "projekt" }), null, `varm: ${s}`); }
});
test("opgaver i flere trin går stadig til planlæggeren", () => {
  for (const s of ["Undersøg hvad mine konkurrenter i Viborg tager for vinduespolering, og skriv derefter et prisnotat til min kunde Viborg Tandklinik", "Undersøg markedet for tagrenderens og lav en præsentation", "Research competitors for window cleaning and write a report", "Find en forretningsidé, og send den til Peter"]) { assert.equal(v(s), null, s); assert.equal(v(s, VARM), null, `varm: ${s}`); }
  assert.equal(v("Hvad hvis prisen stiger 10 % og lønnen falder?", VARM).tool, "biz_whatif"); assert.equal(v("Undersøg markedet for design og byggeri").tool, "biz_research");
});
test("rådgiverne og navngivne personer hører til Rådgivere", () => {
  for (const s of ["Spørg rådgiverne om jeg skal starte en virksomhed", "Hvad ville Warren Buffett sige til at købe et rengøringsfirma?", "Skal vi udvide firmaet? Spørg rådet"]) assert.equal(v(s), null, s);
  for (const s of ["Skal jeg låne penge til at udvide firmaet?", "Skal vi udvide firmaet til Aarhus?"]) assert.equal(v(s), null, s);
  assert.equal(v("Krigsrum: Skal vi udvide firmaet til Aarhus?").tool, "biz_warroom");
});
test("AI'en får værktøjerne og projektet, og kun afsendelse og beslutninger kræver et tryk", () => {
  nulstil(); const p = P.nytProjekt({ navn: "Tagrenderens", ide: "Abonnement" }); state.biz = [p]; const h = controlHelpFor("Hvordan går det med min startup?"); assert.match(h, /"tool":"biz_ideas"/); assert.match(h, /Aktivt forretningsprojekt: Tagrenderens/); assert.equal(groupOfTool("biz_warroom"), "forretning"); assert.ok(!/biz_ideas/.test(controlHelpFor("Tænd lyset")));
  for (const k of Object.keys(ACTIONS).filter((x) => x.startsWith("biz_"))) { assert.equal(isAuto({ tool: k }), !["biz_send", "biz_decide"].includes(k), k); assert.ok(typeof describe({ tool: k }) === "string"); } assert.ok(needsActions("udvid virksomheden")); assert.match(kontekst(state), /0 af 9/);
  assert.deepEqual(tilstand(state, [{ role: "user", content: "x" }, { role: "assistant", content: '```json\n{"tool":"biz_calc"}\n```' }]), { nylig: true, ideer: false, projekt: true, sidst: "projekt", tom: false }); assert.equal(COLLECTIONS.biz.get(state), state.biz);
  const f = { id: "m", ting: [] }; assert.ok(laeg(state, f, "forretning", p.id)); assert.equal(indhold(state, f)[0].titel, "Tagrenderens"); state.biz.push({ id: "i", slags: "ideer" }); SLAGS.forretning.saet(state, []); assert.deepEqual(state.biz.map((x) => x.id), ["i"], "idélister bliver, når projekter flyttes");
});

// ---------------- Fra ende til anden med falsk AI ----------------
const point = Object.fromEntries(Object.keys(S.KRITERIER).map((k) => [k, 7]));
function falsk({ net = true, ai = null } = {}) {
  const log = { ai: [], net: [], go: [] }, go = (x) => log.go.push(x);
  const generate = async (m) => { const s = m[0].content, b = m[1].content; log.ai.push(b); if (ai) { const r = ai(s, b, log.ai.length); if (r !== undefined) { if (r instanceof Error) throw r; return typeof r === "string" ? r : JSON.stringify(r); } }
    if (/"ideer":\[/.test(b)) return JSON.stringify({ ideer: [{ navn: "Tagrenderens på abonnement", beskrivelse: "Fast rens to gange om året.", kunde: "Villaejere", problem: "Folk glemmer det", model: "abonnement", startpris: 6000, point, fund: [{ tekst: "Lokal Polering tager 299 kr", kilde: [1], citat: "Lokal Polering tager 299 kr" }] }, { navn: "Bilvask", startpris: 40000, point: { ...point, efterspoergsel: 9 } }, { navn: "Havehjælp", startpris: 3000, point: { ...point, automatisering: 1 } }] });
    if (/"svar":"Ja\|/.test(b)) return JSON.stringify({ svar: "Ja", begrundelse: "Det kan betale sig.", skridt: ["Ring til fem"] });
    if (/"holdning"/.test(b)) return JSON.stringify({ holdning: /Risikoansvarlig/.test(s) ? "imod" : "for", vurdering: "Min vurdering", paastande: [{ tekst: "Markedet er 1.200 mio.", kilde: [1], citat: "Markedet er på 1.200 mio" }], risici: [{ tekst: "Vinter", type: "drift", alvor: 4, sands: 4 }], mangler: ["Pris hos kunderne"] });
    if (/"konkurrenter":\[\{"navn":"(?:firma|leverandør), der/.test(b)) return JSON.stringify({ kort: "Et stort marked.", paastande: [{ tekst: "Markedet er 1.200 mio.", kilde: [1, 2], citat: "Markedet er på 1.200 mio" }], konkurrenter: [{ navn: "Lokal Polering", pris: "299 kr" }, { navn: "Fantasi ApS" }] });
    if (/"hypotese"/.test(b)) return JSON.stringify({ hypotese: "Vi tror, at villaejere betaler", metode: "landingsside", maal_pct: 5, basis_pct: 2, succes: "5 % tilmelder sig", budget: 500, dage: 7 });
    if (/Trin: /.test(b)) { const f = JSON.parse(b.slice(b.indexOf("Form: ") + 6).replace(/:0-9|1-5/g, ":1")), ud = {}; for (const [k, x] of Object.entries(f)) if (!["paastande", "konkurrenter", "antagelser", "milepaele", "risici", "model", "beslutning"].includes(k)) ud[k] = Array.isArray(x) ? ["Punkt et", "Punkt to"] : "En sætning."; return JSON.stringify({ ...ud, ...(f.antagelser ? { model: "abonnement", antagelser: { pris: 249, nye_kunder_md: 12, churn_pct_md: 2, cac: 200, faste_md: 2000, startinvestering: 6000 } } : {}), ...(f.milepaele ? { milepaele: [{ tekst: "Ti kunder", uge: 4 }] } : {}), ...(f.konkurrenter ? { konkurrenter: [{ navn: "Lokal Polering" }] } : {}), risici: [{ tekst: "Få henvendelser", type: "marked", alvor: 3, sands: 3 }], beslutning: "Vælg område" }); }
    const f = JSON.parse(b.slice(b.indexOf("Form: ") + 6)); return JSON.stringify(Object.fromEntries(Object.entries(f).filter(([k]) => !["paastande", "risici", "mangler"].includes(k)).map(([k, x]) => [k, Array.isArray(x) ? ["Punkt"] : "Tekst"]))); };
  return { log, deps: { go, generate, isConnected: () => net, isOwner: () => true, userText: "", progress: () => {}, applyAction: (a) => { state.tasks.push({ id: String(state.tasks.length), title: a.title, due: a.due }); }, api: { post: async (p, body) => { log.net.push([p, body]); return { results: K.map((k) => ({ title: k.title, url: k.url, snippet: k.text })) }; }, search: async () => ({ sources: [] }), get: async () => ({}) } } };
}
test("fra idé til projekt: find, sammenlign, ændr budget, udvikl, regn, fortsæt og genoptag", async () => {
  nulstil(); state.tasks = []; const { deps, log } = falsk();
  let r = await runControl({ tool: "biz_ideas", krav: "noget med hus", emne: "tagrender test1", kapital: 10000 }, deps); assert.ok(r.ok, r.text); assert.match(r.html, /over|Koster mere/); assert.equal(log.net[0][0], "/api/intel/search"); const b = state.biz[0]; assert.equal(b.ideer.at(-1).navn, "Bilvask");
  const foer = log.ai.length; r = await runControl({ tool: "biz_ideas", kapital: 60000 }, deps); assert.equal(log.ai.length, foer, "ændret beløb koster ikke et AI-kald"); assert.ok(!state.biz[0].ideer.some((i) => i.score.overBudget));
  r = await runControl({ tool: "biz_ideas", vaegte_tekst: "vægt automatisering dobbelt" }, deps); assert.equal(state.biz[0].vaegte.automatisering, 12); r = await runControl({ tool: "biz_compare", numre: [1, 2, 3] }, deps); assert.match(r.html, /<table/); assert.equal((await runControl({ tool: "biz_compare", numre: [1, 9] }, deps)).ok, false);
  const nr = state.biz.find((x) => x.slags === "ideer").ideer.findIndex((i) => /Tagrender/.test(i.navn)) + 1; r = await runControl({ tool: "biz_start", nr }, deps); assert.ok(r.ok, r.text); const p = state.biz.find((x) => x.slags === "projekt"); assert.equal(P.fremdrift(p), 4); assert.equal(p.status, "udvikles"); assert.equal(p.antagelser.pris, 249); assert.equal(p.grundlag.pris.slags, "skoen"); assert.equal(p.antagelser.egenkapital, 60000); assert.equal(p.konkurrenter.length, 1); assert.ok(p.trin.oekonomi.data.resultat); assert.ok(p.kvalitet.score < 100);
  await runControl({ tool: "biz_start", nr }, deps); assert.equal(state.biz.filter((x) => x.slags === "projekt").length, 1, "samme idé giver ikke to projekter"); assert.equal(P.fremdrift(p), 7);
  state.biz = JSON.parse(JSON.stringify(state.biz)); await runControl({ tool: "biz_start", fortsaet: true }, deps); const q = state.biz.find((x) => x.slags === "projekt"); assert.equal(P.fremdrift(q), 9, "fortsætter efter genstart"); assert.equal(q.milepaele[0].tekst, "Ti kunder");
  r = await runControl({ tool: "biz_whatif", tekst: "Hvad hvis prisen stiger med 10 %?" }, deps); assert.match(r.text, /Ikke gemt/); assert.equal(q.antagelser.pris, 249); r = await runControl({ tool: "biz_whatif", tekst: "Sæt prisen til 299 kr" }, deps); assert.equal(q.antagelser.pris, 299); assert.equal(q.grundlag.pris.slags, "bruger"); assert.match(r.html, /data-bzgraf/);
  assert.equal((await runControl({ tool: "biz_whatif", tekst: "What if the company expands internationally?" }, deps)).ok, false, "spørger efter tal i stedet for at gætte"); r = await runControl({ tool: "biz_send", til: "opgaver" }, deps); assert.equal(state.tasks.length, 1); await runControl({ tool: "biz_send", til: "opgaver" }, deps); assert.equal(state.tasks.length, 1);
  r = await runControl({ tool: "biz_send", til: "labs" }, deps); assert.deepEqual(log.go, ["lab"]); assert.ok(deps.go._lab.fri && /Tagrenderens/.test(deps.go._lab.tekst)); assert.match(q.log[0].tekst, /Jarvis Labs/);
  await runControl({ tool: "biz_decide", handling: "bekraeft" }, deps); assert.equal(q.beslutninger[0].status, "bekraeftet"); r = await runControl({ tool: "biz_search", q: "Hvilke muligheder har vi undersøgt?" }, deps); assert.match(r.text, /Tagrenderens/); assert.ok(state.settings.bizKoer.length >= 3 && state.settings.bizKoer[0].kald > 0);
  await runControl({ tool: "biz_decide", handling: "slet" }, deps); assert.equal(state.biz.filter((x) => x.slags === "projekt").length, 0);
});
test("et trin, der fejler, ødelægger ikke de andre, og det kan prøves igen", async () => {
  nulstil(); let nede = true; const { deps } = falsk({ ai: (s, b) => (/Trin: Forretningsmodel/.test(b) && nede ? new Error("AI'en er optaget") : undefined) });
  let r = await runControl({ tool: "biz_start", ide: "Et firma der renser solceller for landmænd", kapital: 30000 }, deps); const p = state.biz[0]; assert.ok(r.ok); assert.equal(p.trin.research.status, "klar"); assert.equal(p.trin.model.status, "fejl"); assert.match(r.html, /AI&#39;en er optaget|AI'en er optaget/); assert.ok(!p.trin.oekonomi || p.trin.oekonomi.status !== "klar");
  nede = false; r = await runControl({ tool: "biz_start", fortsaet: true }, deps); assert.equal(p.trin.model.status, "klar"); assert.equal(p.trin.oekonomi.status, "klar");
});
test("krigsrum: uenighed skjules ikke, og et klart ja kræver beviser", async () => {
  nulstil(); const { deps } = falsk(), r = await runControl({ tool: "biz_warroom", beslutning: "Skal vi starte tagrenderens i Viborg?" }, deps); assert.ok(r.ok, r.text); assert.match(r.html, /Rådgiverne er uenige/); assert.match(r.text, /^Ja, hvis/); assert.match(r.html, /ændret til et ja med betingelser/); const p = state.biz[0]; assert.equal(p.beslutninger[0].status, "foreslaaet"); assert.ok(p.rapporter[0].folk.length >= 3); assert.ok(p.risici.length);
  const h = falsk({ ai: (s) => (/Økonomichef/.test(s) ? new Error("nede") : undefined) }), q = await runControl({ tool: "biz_warroom", beslutning: "Skal vi åbne en ny afdeling?" }, h.deps); assert.ok(q.ok, "de andre svarer stadig"); assert.match(q.html, /noget fejlede/);
});
test("produkt → Labs → kostpris hænger sammen, og priserne huskes", async () => {
  nulstil(); const { nyt } = await import("../lab-projekt.js"), { SKABELONER } = await import("../lab-modeller.js"), { deps } = falsk(), p = P.nytProjekt({ navn: "Beslag til tagrender", ide: "Et beslag" }); state.biz = [p]; const lab0 = state.lab; state.lab = [];
  assert.equal((await runControl({ tool: "biz_unit", tekst: "hvad koster det at lave" }, deps)).ok, false); const type = Object.keys(SKABELONER).find((k) => k !== "fri"); state.lab = [nyt(type, {}, { navn: "Beslag til tagrender" })];
  let r = await runControl({ tool: "biz_unit", tekst: "Hvad koster det at lave?" }, deps); assert.ok(r.ok, r.text); assert.match(r.text, /foreløbig kostpris.*Mangler: .*kiloprisen/); assert.equal(p.labId, state.lab[0].id);
  r = await runControl({ tool: "biz_unit", tekst: "kostpris med 30 kr/kg, indkøbte dele 200 kr, 60 minutter og salgspris 90.000 kr" }, deps); assert.ok(!/Mangler/.test(r.text), r.text); const foer = p.kalkule.kostpris; assert.ok(foer > 450); r = await runControl({ tool: "biz_unit", tekst: "kostpris hvis arbejdet tager 120 minutter" }, deps); assert.equal(p.kalkule.kostpris - foer, 250, "de andre priser huskes"); state.lab = lab0;
});
test("slettefrist: gamle undersøgelser ryger, aktive projekter bliver", async () => {
  nulstil(); const g = Date.now() - 400 * 864e5, p = { ...P.nytProjekt({ navn: "Aktiv" }), updatedAt: g }, q = { ...P.nytProjekt({ navn: "Nej tak" }), status: "afvist", updatedAt: g }; state.biz = [p, q, { id: "gl", slags: "research", createdAt: g }, { id: "ny", slags: "research", createdAt: Date.now() }]; const { deps } = falsk();
  assert.equal(isAuto({ tool: "biz_decide", handling: "slettefrist" }), false); const a = v("Slet forretningsdata automatisk efter 12 måneder"); assert.deepEqual(a, { tool: "biz_decide", handling: "slettefrist", maaneder: 12 }); const r = await runControl(a, deps); assert.match(r.text, /2 gamle er slettet/); assert.deepEqual(state.biz.map((x) => x.navn || x.id), ["Aktiv", "ny"]); await runControl({ ...a, maaneder: 0 }, deps); assert.equal(state.settings.bizSlet, 0);
});
test("nye sætninger: moms, annuitet og kostpris", () => {
  const w = { nylig: true, projekt: true, sidst: "projekt" }; for (const [s, k] of [["Regn med moms i kassen", "biz_whatif"], ["Hvad hvis vi tager moms med?", "biz_whatif"], ["Skift til annuitetslån", "biz_whatif"], ["Hvad koster den at lave?", "biz_unit"], ["Kostpris med stål 25 kr/kg", "biz_unit"]]) assert.equal(v(s, w)?.tool, k, s);
  for (const s of ["Hvad koster det?", "Hvad koster en liter mælk?", "Regn moms på 500 kr", "Hvad koster det at lave en hjemmeside?"]) assert.equal(v(s), null, s);
});
test("fremmed valuta regnes om med rigtig kurs, og uden kurs spørges der", async () => {
  assert.deepEqual(R.tilKroner("Sæt prisen til 50 euro", () => 7.46), { tekst: "Sæt prisen til 373 kr", linjer: ["50 EUR = 373 kr (kurs 7,46)"] }); assert.equal(R.tilKroner("løn på $1,000", () => 7).tekst, "løn på 7000 kr"); assert.equal(R.tilKroner("100 dollars", () => null), null); assert.deepEqual(R.valutaer("pris 499 kr og 20 nye kunder"), []); assert.deepEqual(R.valutaer("vi sælger i europa og har 5 europæiske kunder"), []);
  nulstil(); const p = P.nytProjekt({ navn: "Eksport" }); P.saetAntagelser(p, { pris: 300, nye_kunder_md: 5 }, { nul: true }); state.biz = [p]; const { deps } = falsk(); deps.api.get = async (u) => { assert.match(u, /EURDKK/); return { kurser: [{ symbol: "EURDKK=X", kurs: 7.5 }] }; };
  let r = await runControl({ tool: "biz_whatif", tekst: "Sæt prisen til 50 euro" }, deps); assert.ok(r.ok, r.text); assert.equal(p.antagelser.pris, 375); assert.match(r.text, /50 EUR = 375 kr/); deps.api.get = async () => { throw new Error("nede"); };
  r = await runControl({ tool: "biz_whatif", tekst: "Sæt prisen til 60 euro" }, deps); assert.equal(r.ok, false); assert.match(r.text, /kurs/); assert.equal(p.antagelser.pris, 375, "intet gættes"); r = await runControl({ tool: "biz_whatif", tekst: "Sæt prisen til 60 euro, kurs 7,40" }, deps); assert.equal(p.antagelser.pris, 444, r.text);
});
test("momsfri andel trækkes ud af købsmomsen", () => {
  const a = { ...R.rens({}, { nul: true }), faste_md: 1000, moms_pct: 25 }; assert.equal(R.regn(a, { maaneder: 12 }).maaneder[0].moms, -250); assert.equal(R.regn({ ...a, momsfri_pct: 40 }, { maaneder: 12 }).maaneder[0].moms, -150); assert.deepEqual(R.aendringer("40 % af de faste omkostninger er momsfri", {}).patch, { momsfri_pct: 40 });
});
test("offentlige udbud: kun åbne, tidligste frist først, og fejl siges højt", async () => {
  nulstil(); const { deps } = falsk(); let sendt; deps.api.post = async (u, b) => { sendt = b; return { providers: [], results: [{ provider: "ted", title: "Rengøring af skoler", url: "https://ted.europa.eu/da/notice/-/detail/2-2026", meta: { buyer: "Viborg Kommune", deadline: "2999-02-01" } }, { provider: "ted", title: "<img src=x>", url: "javascript:alert(1)", snippet: "Køber: Silkeborg. Frist for tilbud: 2999-01-01" }, { provider: "ted", title: "For sent", url: "https://x.dk", meta: { deadline: "2020-01-01" } }, { provider: "web", title: "Andet" }] }; };
  const r = await runControl({ tool: "biz_tenders", emne: "rengøring" }, deps); assert.deepEqual(sendt.providers, ["ted"]); assert.ok(r.text.indexOf("Silkeborg") < r.text.indexOf("Viborg")); assert.ok(!/For sent|Andet/.test(r.html)); assert.ok(!/<img|javascript:/.test(r.html)); assert.match(r.html, /udbud\.dk/); assert.equal(state.biz[0].type, "udbud");
  deps.api.post = async () => { throw new Error("502"); }; assert.match((await runControl({ tool: "biz_tenders", emne: "rengøring" }, deps)).text, /svarede ikke/); assert.equal((await runControl({ tool: "biz_tenders", emne: "rengøring" }, { ...deps, isConnected: () => false })).ok, false);
});
test("interesse: passende artikel, 24 måneder, ellers ingenting", async () => {
  const { interesse } = await import("../biz-run.js"), f0 = globalThis.fetch, svar = (o) => ({ ok: true, json: async () => o }); let titel = "Vinduespudser", n = 100, url = "";
  globalThis.fetch = async (u) => { u = String(u); if (u.includes("list=search")) return svar({ query: { search: [{ title: titel }] } }); if (u.includes("extracts")) return svar({ query: { pages: { 1: { title: titel, extract: "x", fullurl: `https://da.wikipedia.org/wiki/${titel}` } } } }); url = u; return svar({ items: Array.from({ length: 24 }, (_, i) => ({ timestamp: `2025${String(i % 12 + 1).padStart(2, "0")}0100`, views: i < 12 ? n : n * 1.5 })) }); };
  try { const r = await interesse("vinduespudser til private", new Date(Date.UTC(2026, 11, 27))); assert.equal(r.aendring_pct, 50); assert.match(url, /da\.wikipedia\.org\/all-access\/user\/Vinduespudser\/monthly\/2024120100\/2026113000/); n = 10; assert.equal(await interesse("vinduespudser"), null, "for få besøg"); n = 100; titel = "Danmark"; assert.equal(await interesse("vinduespudser"), null, "forkert artikel"); } finally { globalThis.fetch = f0; }
});
test("n8n: filen hænger sammen, er slået fra og kan ikke indeholde AI'ens egne udtryk", async () => {
  const N = await import("../biz-n8n.js"), f = N.rensForloeb({ navn: "Ny kunde", start: "webhook", trin: [{ type: "hvis", navn: "Er det erhverv?", felt: "type kunde", vaerdi: "erhverv" }, { type: "mail", navn: "Velkomst", til: "{email}", emne: "Hej {navn}", tekst: "{{ $env.HEMMELIG }} Velkommen {navn}" }, { type: "send", navn: "Velkomst", url: "http://ond.dk" }, { type: "kode", navn: "rm -rf" }] }), j = N.tilN8n(f);
  assert.equal(j.active, false); assert.equal(f.trin.length, 3); const navne = j.nodes.map((n) => n.name); assert.equal(new Set(navne).size, navne.length); for (const [k, c] of Object.entries(j.connections)) { assert.ok(navne.includes(k)); assert.ok(navne.includes(c.main[0][0].node)); } assert.equal(Object.keys(j.connections).length, 3);
  const mail = j.nodes.find((n) => /emailSend/.test(n.type)).parameters; assert.equal(mail.toEmail, "={{ $json.email }}"); assert.equal(mail.subject, "=Hej {{ $json.navn }}"); assert.ok(!/\{\{\s*\$env/.test(mail.text)); assert.match(j.nodes.find((n) => /httpRequest/.test(n.type)).parameters.url, /example\.com/); assert.equal(N.mangler(f).length, 2);
  nulstil(); const { deps } = falsk({ ai: (s, b) => (/Arbejdsgang:/.test(b) ? { navn: "Rykker", start: "dagligt", kl: 8, trin: [{ type: "hent", navn: "Hent fakturaer" }, { type: "mail", navn: "Send rykker" }] } : undefined) }), r = await runControl({ tool: "biz_flow", opgave: "send en rykker, når en faktura er forfalden" }, deps); assert.ok(r.ok, r.text); assert.match(r.html, /data-bz="n8n:/); assert.match(r.text, /intet er startet/); assert.equal(state.biz[0].slags, "forloeb");
});
test("nye sætninger: udbud og n8n", () => {
  for (const [s, k, f] of [["Find offentlige udbud om rengøring i Tyskland", "biz_tenders", "rengøring i Tyskland"], ["Er der udbud på vinduespolering?", "biz_tenders", "vinduespolering"], ["Lav et n8n-forløb, der sender en velkomstmail til nye kunder", "biz_flow"]]) { const r = v(s); assert.equal(r?.tool, k, s); if (f) assert.equal(r.emne, f); }
  for (const s of ["Start n8n-workflowet Ny kunde", "Hvad er udbud og efterspørgsel?", "Find udbud af boliger i Viborg", "Hvad koster 50 euro?"]) assert.equal(v(s), null, s);
});
test("undersøgelse, laboratorier, forsøg, budget og portefølje", async () => {
  nulstil(); state.business = { companies: [], customers: [], employees: [], jobs: [], invoices: [] }; const { deps } = falsk();
  let r = await runControl({ tool: "biz_research", emne: "vinduespolering test2", type: "konkurrenter" }, deps); assert.ok(r.ok, r.text); assert.match(r.html, /Lokal Polering/); assert.ok(!/Fantasi/.test(r.html), "opfundne firmaer vises ikke");
  r = await runControl({ tool: "biz_lab", lab: "opkoeb", opgave: "Vurdér et rengøringsfirma med overskud på 500.000 kr og prisen 2 mio" }, deps); assert.ok(r.ok, r.text); assert.match(r.html, /2\.000\.000 kr/); assert.match(r.html, /Regnskaber for tre år/); r = await runControl({ tool: "biz_lab", lab: "automatisering", opgave: "Vi bruger 10 timer om ugen på fakturaer, og løsningen koster 20.000 kr" }, deps); assert.match(r.html, /Sparet pr\. år/);
  for (const lab of ["innovation", "vaekst", "omsaetning", "produkt", "strategi", "risiko", "indkoeb", "eksport"]) { r = await runControl({ tool: "biz_lab", lab, opgave: `Arbejd med ${lab} for et lille firma` }, deps); assert.ok(r.ok, `${lab}: ${r.text}`); assert.match(r.html, /class="ec bz"/); }
  r = await runControl({ tool: "biz_calc", tekst: "Regn på en virksomhed med pris 499 kr, 20 nye kunder om måneden og løn 30.000 kr" }, deps); assert.ok(r.ok, r.text); assert.match(r.html, /Ikke oplyst og sat til 0/); assert.match(r.html, /data-bzk="pris"/);
  r = await runControl({ tool: "biz_experiment", tekst: "test om folk vil betale" }, deps); assert.match(r.html, /landingsside/); r = await runControl({ tool: "biz_experiment", tekst: "Forsøget gav 14 tilmeldinger af 200 besøgende" }, deps); assert.match(r.text, /for tidligt/);
  assert.equal((await runControl({ tool: "biz_calc", firma: true }, deps)).ok, false); r = await runControl({ tool: "biz_portfolio" }, deps); assert.ok(r.ok); assert.equal((await runControl({ tool: "biz_portfolio" }, { ...deps, isOwner: () => false })).ok, false);
  assert.deepEqual(talFra("Overskud 500.000 kr, omsætning 3 mio og prisen er 2 mio"), { ebitda: 500000, omsaetning: 3000000, pris: 2000000 }); assert.deepEqual(resultatFra("A gav 10 af 100 og B gav 20 af 100"), { ja: 10, besoeg: 100, ja_b: 20, besoeg_b: 100 });
});
test("uden login og uden kilder siger Jarvis det, og en forretningsplan kan regnes videre på", async () => {
  nulstil(); const f0 = globalThis.fetch; globalThis.fetch = async () => { throw new Error("intet net"); };
  try { const { deps } = falsk({ net: false }), r = await runControl({ tool: "biz_ideas", emne: "helt andet emne test3" }, deps); assert.ok(r.ok, r.text); assert.match(r.html, /Ingen kilder/); assert.ok(state.biz[0].ideer.every((i) => i.score.sikkerhed === "lav")); assert.equal((await runControl({ tool: "biz_research", emne: "ukendt emne test4" }, deps)).ok, false); } finally { globalThis.fetch = f0; }
  nulstil(); state.settings.bizPlans = [{ id: "pl", navn: "Plan A", plan: { navn: "Plan A", risici: ["Vinter"] }, antagelser: { pris: 199, nye_kunder_md: 20 }, created: Date.now() }]; const r = await runControl({ tool: "biz_whatif", tekst: "hvad hvis prisen stiger 10 %" }, falsk().deps); assert.ok(r.ok, r.text); assert.equal(state.biz[0].planId, "pl"); assert.equal(state.biz[0].grundlag.pris.slags, "skoen");
});
test("tekst fra AI og kilder kan ikke køre kode i kortet", async () => {
  nulstil(); const ond = '<img src=x onerror=alert(1)>', { deps } = falsk({ ai: (s, b) => (/"ideer":\[/.test(b) ? { ideer: [{ navn: ond, beskrivelse: ond, startpris: 1, point, kunde: ond }] } : undefined) }); const r = await runControl({ tool: "biz_ideas", emne: "xss test5" }, deps); assert.ok(r.ok); assert.ok(!r.html.includes("<img")); const q = await runControl({ tool: "biz_start", nr: 1, kun_gem: true }, deps); assert.ok(!q.html.includes("<img")); const w = await runControl({ tool: "biz_calc", tekst: "pris 100 og 5 nye kunder om måneden", navn: ond }, deps); assert.ok(!w.html.includes("<img"));
});
test("manageren har budget og projekter som værktøjer til virksomhedsagenten", async () => {
  const T = createTools({ backendUrl: () => "" }), b = T.find((t) => t.name === "business_budget"); assert.deepEqual(b.agents, ["business"]); const r = await b.run({ antagelser: '{"pris":100,"nye_kunder_md":10}', maaneder: 12 }); assert.equal(r.valuta, "DKK"); assert.equal(r.resultat.aar.length, 1); await assert.rejects(b.run({ antagelser: {} }), /pris/); assert.ok(T.some((t) => t.name === "business_projects"));
});
// ---------------- Opfølgning (v480) ----------------
const NU = new Date(Date.UTC(2026, 11, 27));
test("budget mod virkelighed: hele måneder tæller, den igangværende står for sig", () => {
  const rk = R.regn({ ...R.rens({}, { nul: true }), model: "engangs", pris: 1000, nye_kunder_md: 10, faste_md: 2000 }, { maaneder: 60 }).maaneder;
  const r = faktisk(rk, { "2026-10": { oms: 5000, udg: 1000 }, "2026-11": { oms: 9000, udg: 3000 }, "2026-12": { oms: 100000, udg: 0 } }, "2026-10", NU);
  assert.equal(r.n, 2); assert.equal(r.oms, 14000); assert.equal(r.bOms, 20000); assert.equal(r.omsPct, -30); assert.equal(r.udg, 4000); assert.equal(r.bUdg, 4000); assert.equal(r.res, 10000); assert.equal(r.bRes, 16000);
  assert.equal(r.maaneder[2].igang, true); assert.deepEqual(r.aar, { budget: 120000, tempo: 84000 }); assert.equal(faktisk(rk, {}, "2027-02", NU).maaneder.length, 0); const ny = faktisk(rk, {}, "2026-12", NU); assert.equal(ny.n, 0); assert.equal(ny.omsPct, null); assert.equal(ny.aar, null);
  assert.equal(startMaaned("vi startede i maj", NU), "2026-05"); assert.equal(startMaaned("Vi begyndte den 1. september 2025", NU), "2025-09"); assert.equal(startMaaned("startede i maj", new Date(Date.UTC(2027, 1, 1))), "2026-05"); assert.equal(startMaaned("budgettet for maj"), "");
});
test("budget mod virkelighed i chatten henter tallene fra det rigtige firma og siger, hvad der mangler", async () => {
  nulstil(); const nu = new Date(), dag = (k) => new Date(Date.UTC(nu.getUTCFullYear(), nu.getUTCMonth() - k, 10)).toISOString().slice(0, 10), { deps } = falsk();
  state.business = { companies: [{ id: "a", navn: "Rent Glas" }, { id: "b", navn: "Andet Firma" }], customers: [], employees: [], jobs: [], expenses: [], invoices: [{ id: "1", nr: 1, firma: "a", dato: dag(8), status: "betalt", linjer: [{ tekst: "x", antal: 1, pris: 4000 }] }, { id: "2", nr: 2, firma: "a", dato: dag(1), status: "sendt", linjer: [{ tekst: "x", antal: 1, pris: 6000 }] }, { id: "3", nr: 3, firma: "a", dato: dag(1), status: "kladde", linjer: [{ tekst: "x", antal: 1, pris: 50000 }] }, { id: "4", nr: 4, firma: "b", dato: dag(1), status: "sendt", linjer: [{ tekst: "x", antal: 1, pris: 90000 }] }] };
  const p = P.nytProjekt({ navn: "Glas", firma: "a" }); state.biz = [p]; assert.match((await runControl({ tool: "biz_actual" }, deps)).text, /ikke et budget/); P.saetAntagelser(p, { model: "engangs", pris: 1000, nye_kunder_md: 10 }, { nul: true });
  const m = P.firmaMaaneder(state, "a"); assert.equal(m.foerste, dag(8).slice(0, 7)); assert.equal(m.maaneder[dag(1).slice(0, 7)].oms, 6000, "kladder og andre firmaer tæller ikke");
  let r = await runControl({ tool: "biz_actual" }, deps); assert.ok(r.ok, r.text); assert.match(r.text, /10\.000 kr mod budget 80\.000 kr/); assert.match(r.text, /antaget/); assert.match(r.text, /ingen udgifter/); assert.match(r.html, /Regn videre med 1 nye/); assert.ok(!/90\.000/.test(r.html));
  r = await runControl({ tool: "biz_actual", start: dag(1).slice(0, 7) }, deps); assert.match(r.text, /6\.000 kr mod budget 10\.000 kr/); assert.ok(!/antaget/.test(r.text)); assert.equal(p.startet, dag(1).slice(0, 7)); state.business = { companies: [{ id: "a", navn: "Rent Glas" }], invoices: [] }; assert.equal((await runControl({ tool: "biz_actual" }, deps)).ok, false);
});
test("hold øje med udbud: kun nye meldes, højst en gang om dagen, fejl mister intet, og stop virker", async () => {
  nulstil(); state.settings.bizVagt = []; const { deps } = falsk(); let l = [1], kald = 0; const res = () => ({ providers: [], results: l.map((n) => ({ provider: "ted", title: `Opgave ${n}`, url: `https://ted.europa.eu/${n}`, meta: { deadline: "2999-01-01" } })) }); deps.api.post = async () => { kald++; if (!l) throw new Error("502"); return res(); };
  let r = await runControl({ tool: "biz_watch", handling: "start", emne: "rengøring" }, deps); assert.ok(r.ok, r.text); assert.match(r.text, /én gang om dagen/); assert.equal(await tjek(deps), 0); assert.equal(kald, 1, "samme dag spørges der ikke igen");
  const T = Date.now(), D = 864e5; l = [1, 2]; assert.equal(await tjek(deps, T + D), 1); l = null; assert.equal(await tjek(deps, T + 2 * D), 0); assert.equal(state.settings.bizVagt[0].nye.length, 1); assert.equal(await tjek(deps, T + 2 * D + 6e4), 0); assert.equal(kald, 3, "efter en fejl ventes en time"); l = [1, 2, 3]; assert.equal(await tjek(deps, T + 2 * D + 2 * 36e5), 1);
  const w = waitingItems(snapshot(state)).find((x) => /udbud/.test(x.titel)); assert.equal(w.titel, "2 nye udbud om rengøring"); assert.deepEqual(v(w.sig), { tool: "biz_watch", handling: "nye", emne: "rengøring" });
  r = await runControl(v(w.sig), deps); assert.match(r.html, /Opgave 3/); assert.ok(!/Opgave 1/.test(r.html)); assert.ok(!waitingItems(snapshot(state)).some((x) => /udbud/.test(x.titel))); assert.match((await runControl({ tool: "biz_watch", handling: "liste" }, deps)).html, /rengøring/);
  assert.equal((await runControl({ tool: "biz_watch", handling: "stop", emne: "maling" }, deps)).ok, false); assert.ok((await runControl({ tool: "biz_watch", handling: "stop", emne: "rengøring" }, deps)).ok); assert.equal(state.settings.bizVagt.length, 0); assert.equal(await tjek(deps, T + 9 * D), 0); assert.equal((await runControl({ tool: "biz_watch", handling: "start", emne: "maling" }, { ...deps, isConnected: () => false })).ok, false); state.settings.bizVagt = [];
});
test("venter på dig: overskredne milepæle, slutte forsøg og ubesvarede beslutninger", async () => {
  const t = +NU - 30 * 864e5, p = { slags: "projekt", navn: "Glas", status: "udvikles", milepaele: [{ tekst: "Første kunde", dato: "2026-12-01" }, { tekst: "Klar", dato: "2026-11-01", klar: true }, { tekst: "Senere", dato: "2027-05-01" }], forsoeg: [{ t, dage: 7, resultat: null }], beslutninger: [{ tekst: "Start i Viborg", status: "foreslaaet", t }, { tekst: "Ny", status: "foreslaaet", t: +NU }] };
  const l = opfoelgning([p, { ...p, status: "afvist" }, { ...p, status: "pause" }, { slags: "ideer" }], null, NU); assert.equal(l.length, 3); assert.match(l[0].titel, /Første kunde/); assert.match(l[1].titel, /Forsøget i Glas/); assert.match(l[2].titel, /Start i Viborg/); assert.equal(v(l[0].sig).tool, "biz_project"); assert.deepEqual(opfoelgning(undefined, undefined, NU), []);
  nulstil(); const { deps } = falsk(), q = P.nytProjekt({ navn: "Glas" }); q.milepaele = [{ id: "1", tekst: "Den første kunde har betalt", dato: "2026-01-01", klar: false }]; state.biz = [q]; const a = v("Milepælen første kunde er nået", { projekt: true }); assert.equal(a.klar, true); assert.equal((await runControl({ ...a, tekst: "noget helt andet" }, deps)).ok, false); assert.equal(q.milepaele.length, 1); await runControl(a, deps); assert.equal(q.milepaele[0].klar, true);
});
test("nye sætninger: opfølgning", () => {
  const P1 = { projekt: true, nylig: true };
  for (const [s, k, h, c] of [["Hold øje med udbud om rengøring", "biz_watch", "start"], ["Giv mig besked når der kommer nye udbud på vinduespolering", "biz_watch", "start"], ["Stop med at holde øje med udbud om rengøring", "biz_watch", "stop"], ["Hvilke udbud holder du øje med?", "biz_watch", "liste"], ["Find offentlige udbud om rengøring", "biz_tenders"], ["Hvordan går det i forhold til budgettet?", "biz_actual", undefined, P1], ["Følger vi budgettet i firmaet?", "biz_actual", undefined, { projekt: true }], ["Sammenlign budgettet med virkeligheden, vi startede i maj", "biz_actual", undefined, P1]]) { const r = v(s, c); assert.equal(r?.tool, k, s); if (h) assert.equal(r.handling, h, s); }
  for (const [s, c] of [["Hold øje med prisen på Novo", {}], ["Hold øje med udbud af boliger i Viborg", {}], ["Hvordan går det i forhold til budgettet?", { projekt: true }], ["Hvordan går det med renoveringen i forhold til budgettet?", P1], ["Holder vi vores private budget?", P1], ["Hold øje med udbud om rengøring, og skriv en mail til chefen", {}]]) assert.ok(!["biz_watch", "biz_actual"].includes(v(s, c)?.tool), s);
  for (const t of ["biz_watch", "biz_actual"]) { assert.equal(isAuto({ tool: t }), true, t); assert.ok(controlHelpFor("Hvordan går det med min startup?").includes(t), t); }
});
test("luk hullerne: tal kræver ordret citat, sættes ikke ind af sig selv, og pointene huskes", async () => {
  const K0 = [{ title: "Priser", url: "https://a.dk", text: "En fast aftale koster 249 kr om måneden. Vi har 1.200 kunder.", kilde: "a.dk" }], F = ["pris", "cac"];
  assert.equal(rensForslag([{ felt: "pris", tal: 249, kilde: 1, citat: "koster 249 kr om måneden" }], K0, F)[0].tal, 249);
  for (const x of [{ felt: "pris", tal: 249, kilde: 1, citat: "koster 249 kr i alt" }, { felt: "pris", tal: 299, kilde: 1, citat: "koster 249 kr om måneden" }, { felt: "loen_md", tal: 249, kilde: 1, citat: "koster 249 kr om måneden" }, { felt: "pris", tal: 249, kilde: 9, citat: "koster 249 kr om måneden" }]) assert.equal(rensForslag([x], K0, F).length, 0, JSON.stringify(x));
  nulstil(); const p = P.nytProjekt({ navn: "Tagrens huller1", ide: "Fast rens" }); P.saetAntagelser(p, { pris: 100, nye_kunder_md: 5 }, { slags: "skoen" }); P.saetAntagelser(p, { cac: 150 }, { slags: "bruger" }); state.biz = [p];
  const h = huller(p); assert.ok(h.felter.includes("pris") && !h.felter.includes("cac"), "brugerens egne tal søges der ikke efter"); assert.ok(h.soeg.length <= 4); assert.deepEqual(h.risici, ["oekonomi", "marked", "drift"]);
  const { deps } = falsk({ ai: (s, b) => (/Du lukker huller/.test(s) ? { paastande: [{ tekst: "Lokal Polering tager 299 kr", kilde: [1, 2, 3, 4, 5], citat: "Lokal Polering tager 299 kr" }], tal: K.map((_, i) => ({ felt: "pris", tal: 299, kilde: i + 1, citat: "Lokal Polering tager 299 kr pr" })), risici: [{ tekst: "For få kunder", type: "marked", alvor: 3, sands: 3 }, { tekst: "Uden for opgaven", type: "teknik" }], mangler: ["Frafald"] } : undefined) });
  const r = await runControl({ tool: "biz_improve" }, deps); assert.ok(r.ok, r.text); assert.equal(p.antagelser.pris, 100, "tallet sættes ikke ind af sig selv"); assert.match(r.html, /data-bz="tal:/); assert.match(r.html, /299/); assert.ok(!p.risici.some((x) => /Uden for/.test(x.tekst))); assert.ok(p.vurderinger.length >= 2 && p.vurderinger.at(-1).score > p.vurderinger[0].score); assert.match(r.text, /fra \d+ til \d+ af 100/);
  const { klik } = await import("../biz-run.js"), knap = { dataset: { bz: `tal:${p.id}`, tal: JSON.stringify({ k: "pris", tal: 299, url: "https://a.dk" }) }, closest: () => null }; await klik(knap); assert.equal(p.antagelser.pris, 299); assert.equal(p.grundlag.pris.slags, "bruger"); assert.equal(knap.disabled, true);
  const tom = falsk({ ai: () => new Error("nede") }); assert.equal((await runControl({ tool: "biz_improve" }, tom.deps)).ok, false); state.biz = []; assert.equal((await runControl({ tool: "biz_improve" }, deps)).ok, false);
});
test("budgettets træfsikkerhed tæller med i kontrollen og i det, der viste sig forkert", () => {
  const p = P.nytProjekt({ navn: "Glas" }); P.saetAntagelser(p, { pris: 100, nye_kunder_md: 5 }); const foer = P.kontrol(p).score; p.maalt = { t: 1, n: 3, oms: 12000, bOms: 24000, omsPct: -50 }; assert.equal(P.kontrol(p).score, foer - 10); assert.match(P.forkerte({ biz: [p] })[0].tekst, /24\.000 kr, rigtigt 12\.000/); p.maalt.n = 1; assert.equal(P.kontrol(p).score, foer, "én måned er for lidt til en dom");
});
test("forretningsdata kan hentes og slettes, og sletning kræver et tryk", async () => {
  nulstil(); state.settings.bizVagt = [{ emne: "x" }]; state.settings.bizPlans = [{ id: "pl", navn: "Plan" }]; state.business = { companies: [{ id: "a", navn: "Firma" }], invoices: [{ id: "1" }] }; state.biz = [P.nytProjekt({ navn: "Hemmeligt" }), { slags: "research", emne: "y", createdAt: 1 }]; const { deps } = falsk();
  const m = mineData(state); assert.equal(m.data.biz.length, 2); assert.ok(!JSON.stringify(m.data).includes("invoices")); assert.match((await runControl({ tool: "biz_data" }, deps)).html, /data-bz="data"/);
  const s = { tool: "biz_decide", handling: "slet_alt" }; assert.deepEqual(v("Slet alle mine forretningsdata"), s); assert.equal(isAuto(s), false); assert.match(describe(s), /ALLE/); const r = await runControl(s, deps); assert.ok(r.ok); assert.deepEqual([state.biz, state.settings.bizPlans, state.settings.bizVagt], [[], [], []]); assert.equal(state.business.invoices.length, 1, "Firma røres ikke");
});
test("nye sætninger: huller og data", () => {
  const c = { projekt: true, nylig: true };
  for (const [s, k] of [["Luk hullerne i analysen", "biz_improve"], ["Undersøg hullerne i projektet", "biz_improve"], ["Gør analysen bedre", "biz_improve"], ["Hent alle mine forretningsdata", "biz_data"], ["Hvilke forretningsdata har du gemt?", "biz_data"], ["Slet forretningsdata automatisk efter 12 måneder", "biz_decide"]]) assert.equal(v(s, c)?.tool, k, s);
  assert.equal(v("Slet forretningsdata automatisk efter 12 måneder", c).handling, "slettefrist"); for (const s of ["Luk hullerne i væggen", "Slet projektet", "Slet forretningsdata om vinduespolering"]) assert.ok(!["biz_improve", "biz_data"].includes(v(s, c)?.tool) && v(s, c)?.handling !== "slet_alt", s); assert.equal(v("Luk hullerne i analysen", {}), null);
});
test("et rigtigt tal må ikke foreslås til det forkerte felt, den forkerte enhed eller den forkerte periode", () => {
  const t = "Tagrens tager 995 kr. Annoncer koster 180 kr pr. ny kunde. Vareforbruget er 35 % af omsætningen, og materialer koster 35 kr. Forsikring koster 6.000 kr om året. Kontorleje er 2.500 kr om måneden.", K1 = [{ title: "x", url: "https://a.dk", text: t, kilde: "a.dk" }], F = ["cac", "vareforbrug_pct", "faste_md"], f = (felt, tal, citat) => rensForslag([{ felt, tal, kilde: 1, citat }], K1, F).length;
  assert.equal(f("cac", 995, "Tagrens tager 995 kr"), 0); assert.equal(f("cac", 180, "Annoncer koster 180 kr pr. ny kunde"), 1); assert.equal(f("vareforbrug_pct", 35, "Vareforbruget er 35 % af omsætningen"), 1); assert.equal(f("vareforbrug_pct", 35, "materialer koster 35 kr"), 0); assert.equal(f("faste_md", 6000, "Forsikring koster 6.000 kr om året"), 0); assert.equal(f("faste_md", 2500, "Kontorleje er 2.500 kr om måneden"), 1);
});
test("næste skridt: det vigtigste først, ét pr. projekt, og gamle tal nævnes", async () => {
  const nu = +NU, p = P.nytProjekt({ navn: "Glas", nu }), q = P.nytProjekt({ navn: "Have", nu }); assert.match(P.naeste([p], nu)[0].tekst, /trin 1 af 9/); q.milepaele = [{ tekst: "Ti kunder", dato: "2026-12-01" }]; const l = P.naeste([p, q, { ...p, status: "afvist" }], nu); assert.deepEqual(l.map((x) => x.navn), ["Have", "Glas"]); assert.match(l[0].tekst, /Ti kunder/);
  q.forsoeg = [{ t: nu - 30 * 864e5, dage: 7, hypotese: "H" }]; assert.match(P.naeste([q], nu)[0].tekst, /resultatet/); P.saetAntagelser(p, { pris: 100, nye_kunder_md: 5, cac: 9000, churn_pct_md: 50 }, { nul: true, nu: nu - 400 * 864e5 }); assert.match(P.naeste([p], nu)[0].tekst, /Ret prisen/); assert.ok(P.kontrol(p, nu).punkter.some((x) => /Over et år gamle tal/.test(x.tekst)));
  for (const x of l) assert.ok(v(x.spoerg, { projekt: true, nylig: true }), x.spoerg); const c = { projekt: true };
  for (const [s, k] of [["Hvad er det vigtigste i mine forretningsprojekter?", c], ["Hvad er næste skridt i projektet?", { projekt: true, nylig: true }]]) assert.equal(v(s, k)?.tool, "biz_next", s); for (const s of ["Hvad er det vigtigste i dag?", "Hvad er næste skridt med tegningen af huset i projektet?", "Hvad er det vigtigste?"]) assert.notEqual(v(s, c)?.tool, "biz_next", s);
  nulstil(); const { deps, log } = falsk(); assert.equal((await runControl({ tool: "biz_next" }, deps)).ok, false); state.biz = [P.nytProjekt({ navn: "Glas" })]; assert.match((await runControl({ tool: "biz_next" }, deps)).html, /Det vigtigste nu/); assert.equal(log.ai.length, 0);
});
test("hverdagssætninger starter ikke forretningsmotoren, heller ikke lige efter en forretningsopgave", () => {
  const ude = ["Hvad skal jeg gøre nu?", "Hvad er det vigtigste ved et godt tilbud?", "Vis det vigtigste fra min mail", "Hvad er det vigtigste i projektet Badeværelset?", "Hvad er det næste skridt i min byggesag?", "Er badeværelsesprojektet foran budgettet?", "Lav et budget for ferien i forhold til sidste år", "Hold øje med tilbud på maling", "Luk hullerne i lagen på tegningen", "Slet ikke alle mine forretningsdata", "Hvordan sletter jeg alle mine forretningsdata?", "Hvilke forretningsdata skal jeg bruge til banken?", "Regn moms af 1000 kr", "Fortsæt med historien", "Skal jeg sælge min bil til en virksomhed?", "Skal vi sælge vores gamle støvsugere til et firma?", "Slet alle mine data"];
  for (const s of ude) for (const c of [{}, { projekt: true }, { projekt: true, nylig: true, sidst: "projekt" }]) assert.equal(v(s, c), null, `${s} ${JSON.stringify(c)}`); assert.equal(v("Hvad hvis kunden ikke betaler regningen?", { projekt: true }), null);
  const P1 = { projekt: true, nylig: true, sidst: "projekt" }; for (const [s, k] of [["Fortsæt", "biz_start"], ["Fortsæt med projektet", "biz_start"], ["Fortsæt projektet Glas", "biz_start"], ["Hvad er næste skridt?", "biz_next"], ["Regn med moms i kassen", "biz_whatif"], ["Gør analysen bedre", "biz_improve"], ["Slet alle mine forretningsdata", "biz_decide"], ["Hvilke forretningsdata har du gemt?", "biz_data"], ["Skal vi købe et rengøringsfirma?", "biz_warroom"], ["Skal vi sælge firmaet?", "biz_warroom"], ["Hvad hvis prisen stiger med 10 %?", "biz_whatif"], ["Lav et budget for et rengøringsfirma", "biz_calc"]]) assert.equal(v(s, P1)?.tool, k, s);
});
// ---------------- Nemt at prøve idéer (trin 5) ----------------
test("testen af en idé: penge vejer tungere end ord, og for få svar giver ingen dom", () => {
  const d = (id, n, ja) => T.dom(id, { n, ja })?.d;
  assert.equal(d("samtaler", 5, 5), "bestået"); assert.equal(d("samtaler", 4, 4), "for tidligt"); assert.equal(d("samtaler", 10, 2), "dumpet"); assert.equal(d("side", 50, 20), "for tidligt"); assert.equal(d("side", 400, 40), "bestået"); assert.equal(d("side", 400, 4), "dumpet"); assert.equal(d("forsalg", 5, 3), "bestået"); assert.equal(d("forsalg", 20, 0), "dumpet"); assert.equal(d("forsalg", 5, 0), "for tidligt"); assert.equal(d("side", 5, 9), undefined); assert.equal(d("side", 0, 0), undefined);
  assert.equal(T.samlet({}).naeste, "samtaler"); assert.equal(T.samlet({ samtaler: { n: 8, ja: 6 } }).naeste, "side"); assert.equal(T.samlet({ samtaler: { n: 10, ja: 1 }, forsalg: { n: 5, ja: 3 } }).d, "ok", "betaling slår samtaler"); assert.equal(T.samlet({ samtaler: { n: 8, ja: 8 }, forsalg: { n: 25, ja: 0 } }).d, "bad", "pæne ord hjælper ikke, når ingen betaler");
  assert.deepEqual(T.resultat("Jeg har talt med 8, og 5 havde problemet"), { id: "samtaler", n: 8, ja: 5 }); assert.deepEqual(T.resultat("3 af 12 betalte"), { id: "forsalg", n: 12, ja: 3 }); assert.deepEqual(T.resultat("1.200 besøgte siden og 84 skrev sig op"), { id: "side", n: 1200, ja: 84 }); assert.equal(T.resultat("det gik godt"), null);
  const p = { navn: "Rene Spande", ide: "Vask af skraldespande.", problem: "Spanden lugter.", pris: 99 }; assert.match(T.spoergsmaal(p)[0], /spanden lugter\?$/); assert.ok(!T.spoergsmaal(p).some((q) => /Rene Spande/.test(q)), "spørgsmålene sælger ikke idéen"); assert.match(T.forsalgTekst(p), /99 kr/); assert.match(T.forsalgTekst(p), /pengene tilbage/); assert.match(T.sideOpgave(p), /ikke er klar endnu/);
});
test("fra idéliste til test i chatten, og resultatet gemmes på projektet", async () => {
  nulstil(); const { deps, log } = falsk(); await runControl({ tool: "biz_ideas", krav: "noget med hus", emne: "tagrender test5" }, deps); const foer = log.ai.length;
  let r = await runControl({ tool: "biz_test", nr: 1 }, deps); assert.ok(r.ok, r.text); assert.match(r.html, /Tal med kunder/); const n = () => state.biz.filter((x) => x.slags === "projekt"); assert.equal(n().length, 1); await runControl({ tool: "biz_test", nr: 1 }, deps); assert.equal(n().length, 1, "samme idé giver ikke to projekter");
  r = await runControl({ tool: "biz_test", tekst: "Jeg har talt med 8, og 6 havde problemet" }, deps); assert.deepEqual([n()[0].test.samtaler.n, n()[0].test.samtaler.ja], [8, 6]); assert.match(r.text, /vis en side/); assert.equal(log.ai.length, foer, "testen bruger ikke AI"); assert.equal((await runControl({ tool: "biz_test", nr: 9 }, deps)).ok, false);
  r = await runControl({ tool: "biz_test", ide: "<img src=x onerror=alert(1)> vask af spande" }, deps); assert.ok(!/<img/.test(r.html)); assert.match((await runControl({ tool: "biz_guide" }, deps)).html, /Test min egen idé/);
});
test("en ny idé hver uge: kun når der er bedt om det, højst én gang om ugen, og den kan stoppes", async () => {
  nulstil(); state.settings.bizUge = null; const U = await import("../biz-uge.js"), B = await import("../biz-run.js"), { deps, log } = falsk(), D = 864e5; assert.equal(await B.lavUgens(deps), ""); assert.equal(log.ai.length, 0);
  let r = await runControl({ tool: "biz_weekly", handling: "start", krav: "rengøring test6" }, deps); assert.ok(r.ok, r.text); const T0 = Date.now(), k = log.ai.length; assert.equal(await U.tjek(deps, { ideer: B.ideer }, T0 + D), ""); assert.equal(log.ai.length, k);
  assert.equal(await U.tjek({ ...deps, isConnected: () => false }, { ideer: B.ideer }, T0 + 8 * D), ""); const navn = await U.tjek(deps, { ideer: B.ideer }, T0 + 8 * D); assert.match(navn, /Tagrenderens/); const w = waitingItems(snapshot(state)).find((x) => /Ny forretningsidé/.test(x.titel)); assert.equal(v(w.sig).handling, "vis");
  assert.match((await runControl(v(w.sig), deps)).html, /Tagrenderens/); assert.ok(!waitingItems(snapshot(state)).some((x) => /Ny forretningsidé/.test(x.titel))); await runControl({ tool: "biz_weekly", handling: "stop" }, deps); assert.equal(await U.tjek(deps, { ideer: B.ideer }, T0 + 30 * D), "");
});
test("nye sætninger: test, ugens idé og start", () => {
  const I = { ideer: true, nylig: true }, P1 = { projekt: true, nylig: true };
  for (const [s, k, c] of [["Test idé nummer 2", "biz_test", I], ["Test idéen hos kunder", "biz_test", P1], ["Test idéen hos kunder: vask af skraldespande på abonnement", "biz_test", {}], ["Test idéen: vask af skraldespande på abonnement", "idea_test", {}], ["Test en ny forretningsidé", "biz_test", {}], ["Jeg har talt med 8, og 6 havde problemet", "biz_test", P1], ["3 af 12 betalte", "biz_test", P1], ["Giv mig en ny forretningsidé hver uge", "biz_weekly", {}], ["Stop de ugentlige idéer", "biz_weekly", {}], ["Hjælp mig i gang med en forretning", "biz_guide", {}], ["Hvor begynder jeg med eget firma?", "biz_guide", {}], ["Lav en landingsside til at teste idéen", "biz_send", P1], ["Undersøg markedet for tagrenderens", "biz_research", {}]]) assert.equal(v(s, c)?.tool, k, s);
  for (const s of ["Giv mig idéer til aftensmad hver uge", "Jeg har talt med 2 kunder i dag", "Test min mikrofon", "Test idéen om en ny farve i stuen", "3 af 12 fakturaer er betalt"]) for (const c of [{}, P1]) assert.ok(!["biz_test", "biz_weekly", "biz_guide"].includes(v(s, c)?.tool), `${s} → ${v(s, c)?.tool}`);
});
test("radaren: vækst måles mod samme måneder året før, og en enkelt nyhed er ikke en tendens", () => {
  const r = (f) => Ra.vaekst({ m: Array.from({ length: 24 }, (_, i) => ({ md: String(i), n: f(i) })) });
  assert.deepEqual([r((i) => (i < 12 ? 100 : 150)).s, r((i) => (i < 12 ? 100 : 112)).s, r(() => 100).s, r((i) => (i < 12 ? 100 : 60)).s], ["hurtig", "vokser", "stabil", "falder"]); assert.equal(r((i) => (i < 12 ? 100 : 150)).pct, 50); assert.equal(r((i) => (i < 12 ? 100 : i < 20 ? 200 : 60)).s, "top");
  const n = r((i) => (i === 16 ? 5000 : 100)); assert.equal(n.s, "stabil"); assert.equal(n.enkelt, true); assert.equal(r((i) => (i % 12 === 6 ? 300 : 100)).saeson, true); assert.equal(Ra.vaekst(null).s, "ukendt"); assert.equal(Ra.vaekst({ m: [{ n: 1 }] }).s, "ukendt");
  const e = (navn, s, slags, pct) => ({ navn, maal: { s, pct }, fund: { slags } }); assert.deepEqual(Ra.rangér([e("a", "falder", "fakta"), e("b", "ukendt", "fakta"), e("c", "vokser", "skoen", 10), e("d", "hurtig", "skoen", 40), e("e", "vokser", "fakta", 9)]).map((x) => x.navn), ["d", "e", "c", "b", "a"]);
});
test("radaren i chatten: emner med belæg, målt vækst, og idéerne bygger videre på den", async () => {
  nulstil(); const f0 = globalThis.fetch, svar = (o) => ({ ok: true, json: async () => o }); globalThis.fetch = async (u) => { u = String(u); if (u.includes("list=search")) return svar({ query: { search: [{ title: "Vinduespudser" }] } }); if (u.includes("extracts")) return svar({ query: { pages: { 1: { title: "Vinduespudser", extract: "x", fullurl: "https://da.wikipedia.org/wiki/Vinduespudser" } } } }); return svar({ items: Array.from({ length: 24 }, (_, i) => ({ timestamp: "2025010100", views: i < 12 ? 100 : 160 })) }); };
  try { const { deps, log } = falsk({ ai: (s, b) => (/som kunder køber mere af/.test(s) ? { emner: [{ navn: "Vinduespolering", opslag: "vinduespudser", hvorfor: "Flere vil have det gjort", tekst: "Lokal Polering tager 299 kr", kilde: [1], citat: "Lokal Polering tager 299 kr" }, { navn: "<b>Drager</b>", opslag: "drage", tekst: "Opfundet 900 %", kilde: [1], citat: "står der ikke" }] } : undefined) });
    const r = await runControl({ tool: "biz_radar", emne: "rengøring test8" }, deps); assert.ok(r.ok, r.text); assert.match(r.text, /Vinduespolering: vokser hurtigt \(\+60 %/); assert.match(r.html, /Ikke målt/); assert.ok(!/<b>Drager/.test(r.html)); assert.equal(state.biz[0].type, "radar"); assert.equal(state.biz[0].emner[1].fund.slags, "skoen", "opfundne tal er kun et skøn");
    await runControl({ tool: "biz_ideas", krav: "noget med hus", emne: "tagrender test8" }, deps); assert.match(log.ai.at(-1), /Målt vækst i interesse lige nu: Vinduespolering \(\+60 %\)/); } finally { globalThis.fetch = f0; }
  for (const [s, e] of [["Hvad boomer i markedet lige nu?"], ["Hvilke brancher vokser i Danmark?"], ["Hvad vokser i markedet lige nu inden for sundhed?", "sundhed"], ["Vis markedsradar"]]) { const x = v(s); assert.equal(x?.tool, "biz_radar", s); assert.equal(x.emne, e, s); }
  for (const s of ["Hvilke aktier boomer lige nu?", "Hvad vokser i min have?", "Hvad er hot på TikTok lige nu?", "Hvor hurtigt vokser børn?"]) assert.notEqual(v(s)?.tool, "biz_radar", s);
});
test("testsiden: forslag fra projektet, kun antal gemmes, og sletning lukker siden først", async () => {
  const Sd = await import("../biz-side.js"), p = P.nytProjekt({ navn: "Rene Spande", ide: "Vask af skraldespande." }); P.saetAntagelser(p, { model: "abonnement", pris: 99, nye_kunder_md: 5 }); const f = Sd.forslag(p, { firma: "Mit Firma", email: "r@firma.dk" }); assert.equal(f.pris, "99 kr om måneden"); assert.equal(f.afsender, "Mit Firma"); assert.deepEqual(f.fordele, []);
  p.testside = { id: "abc", url: "https://s.dk/t/abc" }; assert.match(Sd.sideHtml(p), /s\.dk\/t\/abc/); assert.ok(!/javascript:/.test(Sd.sideHtml({ ...p, testside: { id: "x", url: "javascript:alert(1)" } }).match(/href="([^"]*)"/)[1]));
  await Sd.hentTal(p, async () => ({ besoeg: 400, tilmeldte: 40, mails: ["anna@x.dk"] })); assert.deepEqual([p.test.side.n, p.test.side.ja, p.test.side.auto], [400, 40, true]); assert.ok(!JSON.stringify(p).includes("anna@x.dk"), "mails gemmes ikke i projektet"); assert.equal(T.samlet(p.test).naeste, "samtaler"); assert.ok(!P.resume(p).includes("anna"));
  await assert.rejects(Sd.hentTal(p, async () => { throw Object.assign(new Error("nede"), { status: 502 }); })); assert.ok(p.testside); assert.equal(await Sd.hentTal(p, async () => { throw Object.assign(new Error("væk"), { status: 404 }); }), null); assert.equal(p.testside, undefined);
  nulstil(); p.testside = { id: "abc", url: "https://s.dk/t/abc" }; state.biz = [p]; const { deps } = falsk(), f0 = globalThis.fetch; globalThis.fetch = async () => { throw new Error("intet net"); }; try { const r = await runControl({ tool: "biz_decide", handling: "slet_alt" }, deps); assert.equal(r.ok, false); assert.equal(state.biz.length, 1, "intet slettes, når siden ikke kan lukkes"); } finally { globalThis.fetch = f0; state.biz = []; }
});
