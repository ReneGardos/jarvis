import { test } from "node:test";
import assert from "node:assert/strict";
import { bedstePlan, ejerplan, greb, kalender, lejUd, likviditet, noegletal, planTekst, renoTjek, risiko, strategier, vigtigst } from "../ejd-plan.js";
import { gemCase, samlede } from "../ejd.js";
import { normSag, tilbudStatus, vaelgTilbud } from "../byggesag.js";
import { dealCalc } from "../bolig.js";

const C = { adresse: "Søndermarken 31, 8800 Viborg", koebspris: 1450000, boligareal: 118, m2pris: 17800, tilbyg_m2: 30, renovering: 280000, standard: 1.04 };
const T = "2026-12-27";

test("den bedste plan finder selv ud af, at tilbygningen koster mere, end den giver", () => {
  const V = strategier(C); assert.ok(V.every((x, i) => !i || V[i - 1].deal.fortjeneste >= x.deal.fortjeneste)); assert.deepEqual(V.map((x) => x.id), ["uden", "nu"]); assert.ok(!strategier({ ...C, tilbyg_m2: 0 }).some((x) => x.id !== "nu"), "et slidt hus må ikke regnes til fuld områdepris");
  const P = bedstePlan(C); assert.notEqual(P.vej.id, "nu"); assert.equal(P.forbedring, P.gevinst - dealCalc(C).fortjeneste); assert.ok(P.bud > 0);
  assert.ok(dealCalc({ ...C, ...P.vej.aendring, koebspris: P.bud }).margin >= 15);      // buddet holder faktisk målet
  const dyrt = { ...C, m2pris: 42000, byggeret_rest_m2: 60 }; assert.equal(bedstePlan(dyrt).vej.id, "fuld"); assert.ok(!greb(dyrt).some((g) => g.id === "uden")); assert.equal(greb(dyrt)[0].id, "mere");
  assert.deepEqual(strategier({}), []); assert.equal(bedstePlan({ koebspris: 1 }), null); assert.match(planTekst({ adresse: "A 1", case: {} }), /mangler/);
});
test("grebene regner hver ændring for sig, og ændringen giver det, der loves", () => {
  const G = greb(C), f = dealCalc(C).fortjeneste; assert.ok(G.length >= 4 && G[0].id === "uden"); for (const g of G) assert.equal(dealCalc({ ...C, ...g.aendring }).fortjeneste - f, g.kr);
  assert.deepEqual(renoTjek({ ...C, standard: 1 }), { noedvendig: 10.7, regnet: 0, daekket: false }); assert.equal(renoTjek({ ...C, renovering: 0 }), null);
});
test("risikoen er den samme hver gang, og falder når huset købes billigere", () => {
  const a = risiko(C), b = risiko(C), c = risiko({ ...C, koebspris: 900000 }); assert.deepEqual(a, b); assert.ok(a.daarlig < a.midt && a.midt < a.god); assert.ok(c.tab_pct < a.tab_pct && c.maal_pct > a.maal_pct);
  assert.ok(a.midt < dealCalc(C).fortjeneste);      // byggeri og tid skrider oftere op end ned
  assert.ok(Math.abs(a.soejler.reduce((s, x) => s + x.n, 0) - 1960) <= 21); assert.equal(risiko({}), null);
});
test("lej ud: nulpunktet går lige op", () => { const n = lejUd(C, 0).nul, x = lejUd(C, n); assert.ok(x.netto_md >= 0 && x.netto_md < 50); assert.equal(lejUd(C, 0).afkast_pct, null); assert.ok(lejUd(C, 12000).afkast_pct > 0); });

const state = () => ({ estates: [{ id: "e1", navn: "Vestergade 12", adresse: "Vestergade 12, 8800 Viborg", type: "udlejning", status: "ejet", koebspris: 1.8e6, vaerdi: 2.45e6, vaerdi_dato: "2026-09-01", boligareal: 142,
  udgifter: [{ id: "u", navn: "Grundskyld", kategori: "skat", beloeb: 9800, frekvens: "halvaar", dato: "2027-01-02" }, { id: "u2", navn: "Vand", kategori: "vand", beloeb: 500, frekvens: "md" }], laan: [{ id: "l", navn: "Totalkredit", restgaeld: 1.32e6, rente_pct: 3.8, ydelse: 7900, frekvens: "md", rentetilpasning: "2027-03-01" }], indtaegter: [{ id: "i", navn: "Husleje", lejer: "Mette", beloeb: 9500, frekvens: "md", til: "2027-06-30" }], opgaver: [{ id: "o", tekst: "Nyt tag", pris: 210000, forfald: "2027-02-10", status: "aaben" }] }],
  byggesager: [normSag({ id: "s", adresse: "Vestergade 12, 8800 Viborg", arbejde: "tilbyg", m2: 20, datoer: { indsendt: "2026-12-01" }, budget: [{ id: "b", tekst: "Byggeri", budget: 6e5, brugt: 1e5 }] })], boligcases: gemCase([], { case: C }, 1), settings: {} });
test("likviditet: hver post i sin måned, og byggeriet fordeles over byggetiden", () => {
  const L = samlede(state()), q = likviditet(L, () => ({}), T), m = Object.fromEntries(q.mdr.map((x) => [x.md, x])); assert.equal(q.mdr.length, 12); assert.equal(q.mdr[0].md, "2026-12"); assert.equal(q.mdr[11].md, "2027-11");
  assert.equal(m["2027-01"].drift, 10300); assert.equal(m["2027-02"].drift, 500); assert.equal(m["2027-07"].drift, 10300);
  assert.equal(m["2027-06"].ind, 9500); assert.equal(m["2027-07"].ind, 0);      // kontrakten udløber
  assert.ok(m["2027-02"].byg >= 210000); assert.ok(Math.abs(q.byg - 710000) < 6); assert.equal(q.mdr.at(-1).sum, q.slut); assert.ok(q.lavest.kr <= q.slut); assert.ok(likviditet([]).tom);
});
test("vigtigst nu: samler på tværs, uden dubletter, og det overskredne først", () => {
  const s = state(); s.estates[0].opgaver.push({ id: "x", tekst: "Skift gasfyr", forfald: "2026-12-01", status: "aaben" }); const L = samlede(s), V = vigtigst(L, () => ({}), T);
  assert.equal(V[0].tekst, "Skift gasfyr"); assert.equal(V[0].tone, "fare"); assert.ok(V.some((x) => x.side === "bolig" && x.kr > 0)); assert.equal(new Set(V.map((x) => x.p.key + x.tekst)).size, V.length); assert.ok(V.every((x) => x.side && x.id));
  const K = kalender(L, () => ({}), T); assert.ok(K.some((x) => /Rentetilpasning/.test(x.tekst)) && K.some((x) => /udløber/.test(x.tekst)) && K.some((x) => x.slags === "slut"));
  const n = noegletal(L); assert.equal(n.friv, 1130000); assert.equal(n.byg_rest, 5e5); assert.equal(n.cases, 1); assert.deepEqual(vigtigst([]), []);
  const e = ejerplan(L.find((p) => p.ejendom)); assert.ok(e.byg.pr_m2 < 0 && e.saelg.provenu > 0); assert.equal(ejerplan({}), null);
});
test("tilbud: sammenlignes pr. post, og det valgte bliver budgettet", () => {
  const s = normSag({ adresse: "A 1", budget: [{ id: "b", tekst: "Byggeri", budget: 5e5, brugt: 0 }], tilbud: [{ id: "1", firma: "Holm", post: "b", pris: 540000 }, { id: "2", firma: "Lund", post: "b", pris: 465000 }, { id: "3", firma: "Elmo", post: "x", pris: 40000 }] });
  const t = tilbudStatus(s); assert.equal(t.length, 2); assert.equal(t[0].tilbud[0].firma, "Lund"); assert.equal(t[0].spar, 75000); assert.equal(t[0].mod_budget, -35000);
  const n = vaelgTilbud(s, "2"); assert.equal(n.budget[0].budget, 465000); assert.deepEqual(n.tilbud.map((x) => !!x.valgt), [false, true, false]); assert.match(n.log.at(-1).tekst, /Lund/); assert.equal(vaelgTilbud(s, "nej"), s);
});
