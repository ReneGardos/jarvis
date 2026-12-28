// Health & Performance: beregninger, madplan, program, tilskud og genkenderen. Rene funktioner.
import test from "node:test";
import assert from "node:assert/strict";
import * as R from "../sundhed-regn.js";
import * as M from "../sundhed-mad.js";
import * as K from "../sundhed-kostplan.js";
import * as T from "../sundhed-program.js";
import * as TS from "../sundhed-tilskud.js";
import { OEVELSER, alternativerTil, harUdstyr, figur } from "../sundhed-oevelser.js";
import { BYT, OPSKRIFTER } from "../sundhed-opskrifter.js";
import { vilSundhed } from "../sundhed-vil.js";
import { vilForretning } from "../biz-vil.js";
import { hasIcon } from "../icons.js";
const P = { id: "profil", slags: "profil", alder: 33, koen: "m", hoejde: 175, vaegt: 70, maal: "byg", arbejde: "let", traeningsdage: [0, 1, 3, 4], haardeDage: [1], tid: 60, maaltider: 4, udstyr: "center", erfaring: 2 };
const I = "2026-12-27", krop = (l) => l.map(([d, v]) => ({ id: `k:${R.plusDage(I, -d)}`, slags: "krop", dato: R.plusDage(I, -d), vaegt: v }));

test("hvilestofskifte og dagens mål følger formlen, dagens type og målet", () => {
  assert.equal(R.bmr(P), Math.round(10 * 70 + 6.25 * 175 - 5 * 33 + 5));
  assert.equal(R.bmr({ ...P, fedt: 15 }), Math.round(370 + 21.6 * 59.5));
  const hvile = R.dagsmaal(P, 2), traen = R.dagsmaal(P, 0), haard = R.dagsmaal(P, 1); assert.ok(hvile.kcal < traen.kcal && traen.kcal < haard.kcal);
  assert.ok(Math.abs(traen.protein * 4 + traen.kulhydrat * 4 + traen.fedt * 9 - traen.kcal) < 10); assert.equal(traen.protein, 126);
  const ned = R.dagsmaal({ ...P, vaegt: 90, maal: "fedttab" }); assert.ok(ned.delta < 0 && ned.kcal >= ned.bmr && -ned.delta * 7 / 7700 <= 90 * 0.0075);
});
test("sikkerhed: ingen tal til dem, der ikke skal have dem", () => {
  for (const x of [{ saerligt: ["spis"] }, { saerligt: ["gravid"] }, { alder: 16 }]) { const p = { ...P, ...x }; assert.equal(R.dagsmaal(p), null); assert.equal(K.lavUge(p, [], { uge: "2026-12-28" }), null); assert.equal(T.lavProgram(p), null); }
  assert.deepEqual(R.indsigter(krop([[25, 70], [15, 70], [8, 70], [1, 70]]), { ...P, saerligt: ["spis"] }, { idag: I }), []);
  assert.ok(Math.abs(R.dagsmaal({ ...P, vaegt: 55, maal: "fedttab" }).delta) < 10);                 // BMI 18: aldrig et underskud
  assert.match(R.kontekst([{ ...P, ai: true, saerligt: ["spis"] }], I), /ingen tal/); assert.equal(R.kontekst([{ ...P, ai: false }], I), "");
  const gravid = R.kontekst([{ ...P, ai: true, saerligt: ["gravid"] }], I); assert.match(gravid, /ingen tal/); assert.doesNotMatch(gravid, /70 kg|175 cm|33 år/);
  const h = [{ ...P, ai: true }]; assert.match(R.chatKontekst(h, "Analyser mit træningsprogram", { privat: true }), /Health & Performance/);
  for (const flags of [{ privat: false }, { privat: true, small: true }, { privat: true, vedhaeftning: true }]) assert.equal(R.chatKontekst(h, "Analyser min træning", flags), "");
  assert.equal(R.chatKontekst(h, "Hej, hvordan går det?", { privat: true }), "");
});
test("vægtens retning, målt forbrug og forslag, der skal godkendes", () => {
  assert.equal(R.vaegtTrend(krop([[3, 70], [1, 71]]), I).nok, false);
  const op = krop([[21, 70], [14, 70.5], [7, 71], [0, 71.5]]); assert.equal(R.vaegtTrend(op, I).kgUge, 0.5);
  const mad = Array.from({ length: 14 }, (_, i) => ({ id: `m:${i}`, slags: "mad", dato: R.plusDage(I, -i - 1), n: [3000, 130, 350, 90, 30] })); assert.equal(R.maaltForbrug([...op, ...mad], P, I).kcal, 2450);
  const still = R.indsigter(krop([[24, 70], [16, 70], [8, 70.1], [0, 70]]), P, { idag: I }).find((x) => x.id === "vaegt"); assert.equal(still.titel, "Vægten står stille"); assert.deepEqual([still.forslag.felt, still.forslag.vaerdi], ["justering", 150]);
});
test("styrke: 1RM, rekorder, stilstand og sæt pr. muskel", () => {
  assert.equal(R.e1rm(100, 1), 100); assert.equal(R.e1rm(100, 10), 133.3); assert.equal(R.e1rm(50, 20), null);
  const pas = (d, kg, reps = 8) => ({ id: `t:${d}`, slags: "traening", dato: R.plusDage(I, -d), min: 60, rpe: 7, oevelser: [{ id: "baenkpres", saet: [{ kg, reps, ok: true }, { kg, reps, ok: true }, { kg, reps: 0, ok: false }] }] });
  const h = [pas(35, 60), pas(28, 62.5), pas(21, 65), pas(14, 65), pas(7, 65), pas(1, 65)]; assert.deepEqual(R.staarStille(h, I), ["baenkpres"]); assert.deepEqual(R.staarStille([...h.slice(0, 5), pas(1, 70)], I), []);
  assert.equal(R.rekorder(h).baenkpres.kg, 65); assert.equal(R.nyeRekorder(h, pas(0, 70)).length, 1); assert.equal(R.nyeRekorder(h, pas(0, 50)).length, 0);
  assert.deepEqual(R.saetPrMuskel([pas(1, 60)], OEVELSER, R.plusDage(I, -7), I), { bryst: 2, triceps: 1, skuldre: 1 });
  const o = { id: "baenkpres", saet: 2, lo: 6, hi: 8, slags: "stor" }; assert.equal(T.naeste(h, o).kg, 67.5); assert.equal(T.naeste(h, { ...o, hi: 10 }).reps, 9); assert.equal(T.naeste([], o).kg, null);
});
test("restitution kræver data, og sammenhænge kræver mindst 8 dage", () => {
  assert.equal(R.restitution([], I), null); const s = (d, timer, energi) => ({ id: `s:${d}`, slags: "soevn", dato: R.plusDage(I, -d), timer, energi, traethed: 6 - energi });
  assert.ok(R.restitution([s(0, 8, 5), s(1, 8, 4)], I).score > 80); assert.ok(R.restitution([s(0, 5, 1), s(1, 5, 2)], I).score < 45);
  assert.equal(R.sammenhaeng([[1, 2], [2, 3]]).r, null); assert.equal(R.sammenhaeng(Array.from({ length: 9 }, (_, i) => [i, 2 * i])).r, 1);
});
test("fødevarer: energien passer med næringsstofferne, og alle henvisninger findes", () => {
  for (const f of Object.values(M.MAD)) { const [k, p, c, fe, fi] = f.n; assert.ok(Math.abs(4 * p + 4 * c + 9 * fe + 2 * fi - k) <= Math.max(12, k * 0.09), f.navn); }
  for (const o of OPSKRIFTER) { for (const [k, g] of o.dele) assert.ok(M.MAD[k] && g > 0, `${o.id}: ${k}`); assert.ok(o.trin.length); } for (const [a, l] of Object.entries(BYT)) for (const b of [a, ...l]) assert.ok(M.MAD[b], b);
});
test("det, man skriver, bliver til mad", () => {
  assert.deepEqual(M.laesMad("Jeg har spist 200 g kylling, 1 dl havregryn, to æg og en banan").fund.map((x) => [x.f.key, x.g]), [["kylling", 200], ["havregryn", 35], ["aeg", 116], ["banan", 120]]);
  assert.deepEqual(M.laesMad("100 g dragefrugt").ukendt, ["dragefrugt"]); assert.equal(M.laesMad("0,5 kg skyr").fund[0].g, 500);
});
test("stregkode og billede: umulige tal afvises", () => {
  const f = M.fraOFF({ status: 1, product: { product_name: "Skyr", brands: "X", nutriments: { "energy-kcal_100g": 62, proteins_100g: 11 }, allergens_tags: ["en:milk"] } }, "5700000000000"); assert.deepEqual([f.n[1], f.m, f.ufuldstaendig], [11, ["maelk"], true]);
  assert.equal(M.fraOFF({ status: 0 }, "1"), null); assert.equal(M.laesBillede('{"type":"mad","dele":[{"navn":"ris","gram":150,"pr100":{"kcal":130,"protein":2.7},"sikker":0.8},{"navn":"fejl","gram":50,"pr100":{"kcal":5000}}]}').dele.length, 1);
  assert.throws(() => M.laesBillede("intet json")); assert.equal(M.laesBillede('{"type":"intet"}').type, "intet");
});
test("madplan: rammer målet og bryder aldrig allergi, kost eller fravalg", () => {
  const V = { alm: {}, vegan: { kost: "vegan" }, vegetar: { kost: "vegetar", maaltider: 3 }, fri: { allergier: ["gluten", "maelk"], maaltider: 5 }, noed: { allergier: ["noedder", "jordnoed", "aeg", "soja"] }, valg: { undgaa: ["fisk", "laks", "hytteost", "søde kartofler"] }, svin: { kost: "udensvin" } };
  for (const [navn, x] of Object.entries(V)) for (const frø of [1, 77]) { const p = { ...P, ...x }, k = K.lavUge(p, [], { uge: "2026-12-28", frø }); assert.equal(k.dage?.length, 7, navn);
    for (const d of k.dage) { const n = K.dagN(d, M.MAD); assert.ok(Math.abs(n[0] / d.maal.kcal - 1) < 0.12, `${navn} ${d.dag}: ${n[0]} af ${d.maal.kcal}`); assert.ok(n[1] > d.maal.protein * 0.9, `${navn} ${d.dag} protein`); for (const m of d.maaltider) for (const [v] of m.dele) assert.equal(M.afvist(M.MAD[v], p), "", `${navn}: ${v}`); } }
});
test("madplan: skift, flyt, kan ikke lide, budget og indkøb", () => {
  const k = K.lavUge(P, [], { uge: "2026-12-28", frø: 5 }), q = k.dage[0].maaltider.findIndex((m) => m.type === "a"), o = k.dage[0].maaltider[q].opskrift, s = K.skift(k, 0, q, P); assert.notEqual(s.dage[0].maaltider[q].opskrift, o); assert.deepEqual(s.dage[1], k.dage[1]);
  const f = K.flyt(k, 0, q, 4, P); assert.equal(f.dage[4].maaltider.find((m) => m.type === "a").opskrift, o);
  const H = [{ id: "v", slags: "vurdering", opskrift: o, svar: "daarlig" }]; for (const frø of [1, 2, 3]) assert.ok(!K.lavUge(P, H, { uge: "2026-12-28", frø }).dage.some((d) => d.maaltider.some((m) => m.opskrift === o)));
  const l = K.indkoeb(k), sum = k.dage.flatMap((d) => d.maaltider.flatMap((m) => m.dele)).filter(([v]) => v === l[0].key).reduce((a, [, g]) => a + g, 0); assert.ok(l[0].g >= sum && l[0].g <= sum + 10);
  assert.ok(K.lavUge({ ...P, budget: 200 }, [], { uge: "2026-12-28" }).note.includes("over dit budget"));
});
test("program: passer til tid, udstyr og skader og dækker hele kroppen", () => {
  for (const e of Object.values(OEVELSER)) assert.ok(e.trin.length >= 2 && e.fejl.length && e.sikker && e.prim.length, e.navn);
  for (const x of [{}, { tid: 30 }, { udstyr: "hjemme", traeningsdage: [0, 2, 4] }, { udstyr: "krop", erfaring: 1, traeningsdage: [0, 3] }, { skader: ["skulder", "laend", "knae"] }, { maal: "styrke" }, { fokus: ["bryst", "biceps"], tid: 45 }, { traeningsdage: [0, 1, 2, 3, 4, 5] }]) { const p = { ...P, ...x }, r = T.lavProgram(p, { start: I }), s = T.programSaet(r); assert.equal(r.pas.length, p.traeningsdage.length);
    for (const y of r.pas) { assert.ok(y.o.length >= 2 && y.min <= p.tid + 8, `${JSON.stringify(x)} ${y.navn} ${y.min}`); assert.equal(new Set(y.o.map((o) => o.id)).size, y.o.length); for (const o of y.o) { assert.ok(harUdstyr(OEVELSER[o.id], p.udstyr), o.id); assert.ok(!OEVELSER[o.id].b.some((b) => (p.skader || []).includes(b)), o.id); } }
    for (const m of ["bryst", "ryg", "baglaar"]) assert.ok(s[m] >= 3, `${JSON.stringify(x)}: ${m} ${s[m]}`); }
  for (const m of Object.keys(T.TMAAL)) assert.ok(T.lavProgram({ ...P, tmaal: m }, { start: I }).pas.every((y) => y.o.length), m);
  const r = T.lavProgram(P, { start: I }), k = T.kortPas(r.pas[0], 30); assert.ok(k.min <= 32 && k.o[0].id === r.pas[0].o[0].id); assert.equal(T.letUge(r, R.plusDage(I, 22)), true); assert.equal(T.letUge(r, I), false);
  assert.ok(alternativerTil("squat", { udstyr: "hjemme", skader: ["knae"] }).every((e) => !e.b.includes("knae"))); assert.match(figur({ bryst: 1 }), /sf-m/);
});
test("tilskud: overlap, for høje doser, medicin og forbud", () => {
  for (const t of Object.values(TS.TILSKUD)) { assert.ok(TS.EVIDENS[t.evidens] && t.kilder.length && t.kilder.every((k) => /^https:\/\/\S+$/.test(k.url)), t.navn); for (const f of ["hvad", "virker", "forskning", "dosis", "bivirk", "undgaa", "inter"]) assert.ok(t[f], `${t.navn}: ${f}`); }
  const a = TS.analyser([{ navn: "PWO", key: "koffein", dosis: 300 }, { navn: "Piller", key: "koffein", dosis: 200 }, { navn: "Multi", key: "multi" }, { navn: "Zink", key: "zink", dosis: 22 }, { navn: "Asw", key: "ashwagandha", dosis: 300 }], { saerligt: ["medicin"] }).fund.map((x) => x.titel);
  assert.ok(a.includes("For meget koffein") && a.includes("For meget zink") && a.includes("Asw: lad være") && a.some((x) => /medicin/.test(x)));
  assert.ok(!JSON.stringify(TS.analyser([{ navn: "Kreatin", key: "kreatin", dosis: 1 }]).fund).match(/øg|mere kreatin/i)); assert.equal(TS.findTilskud("pre-workout"), "koffein"); assert.equal(TS.vurderProdukt(TS.laesTekst("Creatine 1 g"), { pris: 300, portioner: 30 }).prPortion, 10);
});
test("genkenderen: opgavens egne eksempler og det, den skal lade være", () => {
  const f = (s) => vilSundhed(s)?.tool || null, J = { "Lav en kostplan, hvor jeg tager på i muskelmasse uden at øge fedtprocenten unødigt.": "health_plan", "Analyser min træning fra den sidste måned.": "health_analyse", "Jeg har kun 30 minutter til træning i dag. Tilpas mit program.": "health_kort", "Undersøg, om min nuværende kost indeholder nok protein.": "health_analyse", "Find den nyeste forskning om hypertrofi.": "health_research", "Analyser mine kosttilskud.": "health_analyse", "Lav en indkøbsliste til de næste syv dage.": "health_indkoeb", "Jeg har taget to kilo på. Undersøg, om vi skal ændre noget.": "health_analyse", "Hvad er det nyeste inden for muskelopbygning?": "health_research", "Er der nye studier om restitution og søvn?": "health_research", "Jeg vejer 65,4 kg": "health_log", "Jeg har spist to æg og en banan": "health_log" };
  for (const [s, t] of Object.entries(J)) { assert.equal(f(s), t, s); assert.equal(vilForretning(s, { tom: true }), null, s); }
  for (const s of ["Jeg har spist for meget", "Hvad er en kostplan?", "Lav en madplan til festen", "Start træning af modellen", "Lav en hjemmeside om kostplaner", "Lav en kostplan til min hund", "undersøg prisen på guld pr. kilo", "Hvad vejer en elefant?", "Lav et tilbud på rengøring", "Lav en forretningsplan for et fitnesscenter"]) assert.equal(f(s), null, s);
  assert.equal(vilSundhed("Lav en kostplan, hvor jeg tager på i muskelmasse uden at øge fedtprocenten").maal, "byg"); assert.ok(hasIcon("heart"));
});
test("profilen kan udfyldes fra det, Jarvis allerede ved", () => { assert.deepEqual(R.profilFraTekst("Træner (ca. 180 cm, senest ~80 kg; mål: muskelopbygning). Spiser ikke fisk eller hytteost."), { hoejde: 180, vaegt: 80, maal: "byg", undgaa: ["fisk", "hytteost"] }); });
