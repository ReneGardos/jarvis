import { test } from "node:test";
import assert from "node:assert/strict";
import { budgetFraPlan, caseFraData, ejendomFraData, felterFraData, hentData, tolk, udfyld } from "../ejd-hent.js";
import { bankmappe } from "../ejd-bank.js";
import { koebsstroem, likviditet, sammenlign, tilDagen } from "../ejd-plan.js";
import { regnCase, samlede } from "../ejd.js";
import { dealCalc } from "../bolig.js";
import { buildPlan } from "../reno-plan.js";
import { docHtml, normalizeDoc } from "../docs.js";
import { buildDay } from "../day.js";
import { budgetStatus, normSag, startBudget } from "../byggesag.js";

const D = { adresse: { adresse: "Elmevej 7, 8800 Viborg" }, byggeret: { rest_m2: 96.4 }, matrikel: { grundareal: 820 }, bygninger: [{ anvendelse_kode: "910", bolig_m2: 0 }, { anvendelse_kode: "120", bolig_m2: 126, opfoert: 1968 }],
  salg: { adresse: { boligareal: 130, energimaerke: "D", handler: [{ dato: "2009-04-01", pris: 1150000, type: "normal" }, { dato: "2015-01-01", pris: 400000, type: "familiehandel" }], til_salg: { pris: 1295000 } }, marked: { antal: 22, median_kvm_pris: 15400 } } };
const C = { adresse: "Søndermarken 31, 8800 Viborg", koebspris: 1450000, boligareal: 118, m2pris: 17800, tilbyg_m2: 30, renovering: 280000 };
const T = "2026-12-27";

test("offentlige data bliver til felter med kilde, og BBR går forud for Boligsiden", () => {
  const x = felterFraData(D); assert.equal(x.felter.boligareal, 126); assert.equal(x.kilder.boligareal, "BBR"); assert.equal(x.felter.byggeret_rest_m2, 96); assert.equal(x.sidst_solgt.pris, 1150000);      // familiehandlen er ikke en markedspris
  const { case: c, kilder } = caseFraData(x); assert.ok(regnCase(c).deal); assert.equal(c.tilbyg_m2, 0); assert.ok(c.renovering > 1e5); assert.equal(kilder.renovering, "handlingsplanen");
  const e = ejendomFraData(x); assert.equal(e.koebsdato, "2009-04-01"); assert.equal(e.vaerdi, 1940000);
  const tom = felterFraData({}); assert.deepEqual(tom.felter, {}); assert.equal(ejendomFraData({ adresse: "A 1", felter: {}, kilder: {} }).vaerdi, 0); assert.equal(felterFraData({ salg: { marked: { antal: 2, median_kvm_pris: 9000 } } }).felter.m2pris, undefined);      // to handler er for lidt
  assert.equal(caseFraData({ felter: { boligareal: 100 }, kilder: {} }).case.renovering, undefined);      // ukendt byggeår: intet gæt
});
test("det, brugeren selv har skrevet, bliver ikke overskrevet", () => {
  const u = udfyld({ adresse: "Elmevej 7", koebspris: 1000000, renovering: 0 }, { koebspris: "dig", renovering: "dig" }, felterFraData(D)); assert.equal(u.case.koebspris, 1000000); assert.equal(u.case.renovering, 0); assert.equal(u.case.boligareal, 126); assert.ok(u.nye.includes("m2pris") && !u.nye.includes("koebspris"));
});
test("mangler naboernes priser, bruges kommunens gennemsnit", async () => {
  const kald = [], api = async (u) => { kald.push(u); return /dossier/.test(u) ? { ...D, salg: {} } : { marked: { m2_pris: 13900, omraade: "Viborg" } }; }; const x = await hentData("Elmevej 7", api); assert.equal(x.felter.m2pris, 13900); assert.match(x.kilder.m2pris, /Viborg/); assert.equal(kald.length, 2);
  await assert.rejects(hentData("x", async () => { throw new Error("nede"); }), /nede/);
});
test("søgefeltet forstår adresse, kendt ejendom, annonce og spørgsmål", () => {
  const L = samlede({ boligcases: [{ id: "b", adresse: C.adresse, status: "overvejer", case: C }], settings: {} }), s = (t) => tolk(t, L).slags;
  assert.equal(s("Elmevej 7, 8800 Viborg"), "adresse"); assert.equal(s("søndermarken 31"), "kendt"); assert.equal(tolk("byggesag søndermarken 31", L).side, "byggesag"); assert.equal(s("Hvad er Søndermarken 31 værd?"), "spoerg"); assert.equal(s("hvor finder jeg billige vinduer"), "spoerg"); assert.equal(s(""), "tom");
  assert.equal(s("Dejlig villa på Birkevej 3, 8800 Viborg. Kontantpris 1.895.000 kr. Boligareal 142 m², grund 901 m²"), "annonce");
});
test("hvad hvis du køber: pengestrømmen ender på casens gevinst, bortset fra renter af egne penge", () => {
  const d = dealCalc(C), S = koebsstroem(C, T), sum = S.reduce((a, x) => a + x.kr, 0); assert.equal(S[0].md, "2027-02"); assert.equal(S.at(-1).md, "2028-02");
  const egenrente = d.kapital - (d.laan * d.input.rente_pct) / 100; assert.ok(Math.abs(sum - (d.fortjeneste + egenrente)) < 5, `${sum} mod ${d.fortjeneste + egenrente}`);
  const q = likviditet([], () => ({}), T, { kapital: 600000, koeb: [{ adresse: C.adresse, case: C }] }); assert.equal(q.mdr.length, 15); assert.ok(q.lavest && !q.tom); assert.ok(Math.abs(q.slut - 600000 - sum) < 20); assert.equal(likviditet([], () => ({}), T, { kapital: 5e6, koeb: [{ adresse: C.adresse, case: C }] }).lavest, null);
});
test("sammenlign: den rigtige vinder i hver række", () => {
  const S = sammenlign([{ adresse: "A 1", case: C }, { adresse: "B 2", case: { ...C, koebspris: 900000 } }, { adresse: "C 3", case: {} }]); assert.equal(S.cases.length, 2); const r = Object.fromEntries(S.raekker.map((x) => [x.navn, x.bedst])); assert.equal(r.Gevinst, 1); assert.equal(r["Egne penge"], 1); assert.equal(r["Risiko for tab"], 1); assert.equal(sammenlign([{ adresse: "A 1", case: C }]), null);
});
test("handlingsplanen bliver til budgetposter, der giver samme total", () => {
  for (const selv of [true, false]) { const p = buildPlan({ boligareal: 120, opfoert: 1968, selv }), B = budgetFraPlan(p); assert.ok(B.length > 4 && B.at(-1).buffer); assert.ok(Math.abs(B.reduce((a, x) => a + x.budget, 0) - p.budget.total) <= B.length + 2, `selv=${selv}`); }
  assert.deepEqual(budgetFraPlan(null), []);
});
test("mappen til banken har tallene med, både for køb og byggeri", () => {
  const e = { id: "e", navn: "Skovvej 4", adresse: "Skovvej 4, 8800 Viborg", type: "bolig", vaerdi: 2e6, boligareal: 100, laan: [{ restgaeld: 1e6 }] }, s = normSag({ adresse: e.adresse, arbejde: "tilbyg", m2: 20 }); s.budget = startBudget(s);
  const L = samlede({ estates: [e], byggesager: [s], boligcases: [{ id: "b", adresse: C.adresse, status: "overvejer", case: C, kilder: { m2pris: "dig" } }], settings: {} });
  const k = normalizeDoc(bankmappe(L.find((p) => p.bolig), { estates: [e], dato: T })), h = docHtml(k); for (const t of ["1.450.000", "Hvis tallene skrider", "Oplyst af ansøger", "600.000"]) assert.ok(h.includes(t), t); assert.ok(!/undefined|NaN/.test(h));
  const b = docHtml(normalizeDoc(bankmappe(L.find((p) => p.ejendom), { estates: [e], dato: T }))); assert.ok(b.includes("Byggebudget") && b.includes(Math.round(budgetStatus(s).budget).toLocaleString("da-DK")) && !/undefined|NaN/.test(b));
});
test("Din dag får det vigtigste fra ejendommene, men ikke det, der allerede er en opgave", () => {
  const L = samlede({ estates: [{ id: "e", navn: "Skovvej 4", adresse: "Skovvej 4, 8800 Viborg", type: "bolig", vaerdi: 2e6, opgaver: [{ id: "o", tekst: "Skift gasfyr", forfald: "2026-12-01", status: "aaben" }] }], settings: {} }), x = tilDagen(L, () => ({}), [], T); assert.equal(x[0].tekst, "Skift gasfyr"); assert.ok(x[0].sent);
  assert.ok(!tilDagen(L, () => ({}), [{ title: "Skovvej 4: Skift gasfyr" }], T).some((y) => y.tekst === "Skift gasfyr"));
  const d = buildDay({ tasks: [] }, new Date(`${T}T10:00`), { ejendom: x }); assert.match(d.nu[0].title, /Skovvej 4/); assert.equal(d.nu[0].act.go, "ejendomscenter");
});
