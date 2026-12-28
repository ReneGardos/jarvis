import { test } from "node:test";
import assert from "node:assert/strict";
import { adrKey, ejendomEfterSag, ejendomFraCase, gemCase, laaneluft, m2prisFor, naesteSkridt, regnCase, sagFraCase, samlede, sammeEjd } from "../ejd.js";
import { ARBEJDER, budgetStatus, kraeverTilladelse, kravFor, normSag, saetDato, saetKrav, sagStatus, sagTekst, startBudget, tidsplan, vaerdiAf } from "../byggesag.js";
import { normalizeEstate } from "../estates.js";

const CASE = { adresse: "Søndermarken 31, 8800 Viborg", koebspris: 1450000, boligareal: 118, grund: 812, m2pris: 17800, tilbyg_m2: 30, renovering: 280000 };

test("samme ejendom genkendes på tværs af skrivemåder", () => {
  assert.equal(adrKey("Skovvej 4, st. tv, 8800 Viborg"), adrKey("skovvej 4 8800 viborg"));
  assert.ok(sammeEjd("Skovvej 4", "Skovvej 4, 8800 Viborg")); assert.ok(!sammeEjd("Skovvej 4, 8800 Viborg", "Skovvej 4, 9000 Aalborg")); assert.ok(!sammeEjd("Skovvej 4", "Skovvej 41")); assert.ok(!sammeEjd("Skovvej 4", "Skovvej 4B"));
  assert.equal(adrKey("Sommerhuset"), null); assert.ok(!sammeEjd("Sommerhuset", "Sommerhuset"));
});

test("købscases gemmes én pr. adresse, og en ny sletter ikke den gamle", () => {
  let L = gemCase([], { case: CASE, kilder: { m2pris: "dig" } }, 1); assert.equal(L.length, 1);
  assert.equal(gemCase(L, { case: CASE, kilder: { m2pris: "dig" } }, 2), L);                      // uændret → samme liste
  L = gemCase(L, { case: { ...CASE, koebspris: 1200000 }, kilder: {} }, 3); assert.equal(L.length, 1); assert.equal(L[0].case.koebspris, 1200000); assert.equal(L[0].created, 1);
  L = gemCase(L, { case: { ...CASE, adresse: "Ringvejen 88, 8800 Viborg" } }, 4); assert.equal(L.length, 2);
  assert.equal(gemCase(L, { case: { adresse: "Ringvejen 88" } }, 5), L); assert.equal(gemCase([], { case: { koebspris: 1 } }).length, 0);
  assert.deepEqual(regnCase({ koebspris: 1 }).mangler, ["boligareal", "områdets kr/m²"]);
});

test("ét billede på tværs: case, sag og ejendom på samme adresse bliver til én", () => {
  const s = { estates: [normalizeEstate({ id: "e1", navn: "Skovvej 4", adresse: "Skovvej 4, 8800 Viborg", vaerdi: 2e6, boligareal: 100 }), normalizeEstate({ id: "e2", navn: "Sommerhuset", type: "sommerhus" })], byggesager: [normSag({ id: "s1", adresse: "skovvej 4 8800 Viborg", arbejde: "tilbyg", m2: 20 })],
    boligcases: gemCase([], { case: CASE }), settings: { cadModel: { walls: [{}], site: { adresse: "Skovvej 4, 8800 Viborg" } } }, cadProjects: [] };
  const L = samlede(s); assert.deepEqual(L.map((p) => [p.navn, p.fase]), [["Skovvej 4", "byg"], ["Søndermarken 31", "koeb"], ["Sommerhuset", "ejer"]]);
  assert.ok(L[0].tegning.aktiv && L[0].ejendom && L[0].sager.length === 1);
  assert.equal(naesteSkridt(L[0]).side, "byggesag"); assert.match(naesteSkridt(L[1]).tekst, /Byd højst/); assert.equal(naesteSkridt(L[2]).side, "ejendomme");
  assert.equal(m2prisFor(L[0]).m2pris, 20000); assert.deepEqual(samlede({}), []);
});

test("byggetilladelse: 50 m²-reglen tæller det, der står i forvejen", () => {
  const f = (o) => kraeverTilladelse(o).svar;
  assert.equal(f({ arbejde: "tilbyg", m2: 10 }), "ja"); assert.equal(f({ arbejde: "smaabyg", m2: 30, sekundaer_m2: 20 }), "nej"); assert.equal(f({ arbejde: "smaabyg", m2: 31, sekundaer_m2: 20 }), "ja");
  assert.equal(f({ arbejde: "smaabyg", m2: 30 }), "tjek"); assert.equal(f({ arbejde: "smaabyg", m2: 60 }), "ja"); assert.equal(f({ arbejde: "smaabyg", m2: 30, sekundaer_m2: "0" }), "nej"); assert.equal(f({ arbejde: "ombyg" }), "nej"); assert.equal(f({ arbejde: "ombyg", baerende: true }), "tjek");
  for (const a of Object.keys(ARBEJDER)) assert.ok(kraeverTilladelse({ arbejde: a, m2: 10 }).hvorfor.length > 20, a);
});

test("faserne følger datoer og krav, og en fejl i tegningen kan ikke krydses væk", () => {
  let s = normSag({ adresse: "Skovvej 4", arbejde: "tilbyg", m2: 20 }), st = sagStatus(s); assert.equal(st.fase, "grundlag"); assert.equal(st.naeste.id, "mappe");
  const tjek = [{ id: "pct", gruppe: "Byggeret", level: "bad", title: "Bebyggelsesprocent", text: "34 %" }, { id: "matrikel", gruppe: "Oplysninger", level: "warn", title: "Matrikelnummer", text: "Mangler" }, { id: "dok", gruppe: "Teknik", level: "info", title: "x", text: "y" }], c = { dossier: {}, tjek };
  for (const k of ["lokalplan", "servitutter"]) s = saetKrav(s, k, true); st = sagStatus(s, c); assert.equal(st.fase, "tegning"); assert.equal(st.naeste.id, "t:pct");
  s = saetKrav({ ...s, snap: { tjek } }, "t:pct", true); assert.equal(sagStatus(s, c).naeste.id, "t:pct"); s = saetKrav(s, "t:matrikel", true); assert.equal(kravFor(s, c).find((x) => x.id === "t:matrikel").status, "ok"); assert.ok(!kravFor(s, c).some((x) => x.id === "t:dok"));
  s = saetDato(s, "indsendt", "2026-12-01"); assert.equal(sagStatus(s, c).fase, "kommune"); assert.ok(sagStatus(s, c).sprunget.some((x) => x.id === "t:pct"));      // hullet glemmes ikke, selv om sagen er videre
  assert.throws(() => saetDato(s, "tilladelse", "2026-11-01"), /kan ikke være før/); assert.throws(() => saetDato(s, "tilladelse", "i går"), /ÅÅÅÅ/); assert.throws(() => saetDato(s, "x", "2026-12-01"));
  const u = normSag({ adresse: "A 1", arbejde: "ombyg" }); assert.deepEqual(sagStatus(u).faser.map((f) => f.id), ["grundlag", "tegning", "byg", "faerdig"]); assert.ok(!kravFor(u).some((x) => ["ibrug", "meld", "indsendt"].includes(x.id)));
  assert.match(sagTekst(s, c), /Hos kommunen/);
});

test("tidsplan og frister: servicemål, 1 år til at begynde, og sager oprettet bagefter", () => {
  let s = normSag({ adresse: "A 1", arbejde: "tilbyg", m2: 20, created: Date.parse("2026-12-27") }); s = saetDato(s, "indsendt", "2026-12-01"); let p = tidsplan(s, {}, "2026-12-27");
  assert.deepEqual(p.frister.map((f) => [f.dato, f.dage]), [["2027-01-10", 14]]); assert.ok(p.trin.every((t) => t.til >= t.fra) && p.trin[0].fra < "2026-12-01");
  s = saetDato(s, "tilladelse", "2026-12-20"); p = tidsplan(s, {}, "2026-12-27"); assert.equal(p.frister[0].dato, "2027-12-20"); assert.equal(p.frister[0].slags, "vigtig");
  s = saetDato(s, "paabegyndt", "2027-01-04"); assert.ok(!tidsplan(s, {}, "2027-01-05").frister.some((f) => f.slags === "vigtig")); assert.equal(tidsplan({ ...s, byg_uger: 4 }, {}, "2027-01-05").trin.find((t) => t.id === "byg").til, "2027-02-01");
});

test("budget: overskridelser spiser det uforudsete, før sagen bliver dyrere", () => {
  const s = normSag({ adresse: "A 1", arbejde: "tilbyg", m2: 20 }); s.budget = startBudget(s); let b = budgetStatus(s); assert.equal(b.budget, 575000); assert.equal(b.ventet, 575000); assert.deepEqual(b.mangler, ["Tegninger, statik og rådgivning", "Kommunens gebyr"]);
  s.budget[0].brugt = 550000; b = budgetStatus(s); assert.equal(b.over, 50000); assert.equal(b.ventet, 575000); assert.equal(b.buffer_tilbage, 25000);
  s.budget[0].brugt = 600000; b = budgetStatus(s); assert.equal(b.ventet, 600000); assert.equal(b.afvigelse, 25000);
  assert.deepEqual(vaerdiAf(s, 20000), { vaerdi: 400000, pris: 600000, forskel: -200000, m2pris: 20000 }); assert.equal(vaerdiAf({ arbejde: "ombyg", m2: 20 }, 20000), null); assert.equal(startBudget({ arbejde: "tag", m2: 100 })[0].budget, 0);
});

test("overgange: case → sag → ejendom, og det sker kun én gang", () => {
  const x = gemCase([], { case: CASE })[0], s = sagFraCase(x); assert.equal(s.arbejde, "tilbyg"); assert.equal(s.m2, 30);
  const e = ejendomFraCase(x, "2026-12-27"); assert.equal(e.koebspris, 1450000); assert.equal(e.laan[0].restgaeld, 1160000); assert.equal(e.type, "projekt");
  s.budget = [{ id: "a", tekst: "Byggeri", budget: 7e5, brugt: 6.5e5 }]; const r = ejendomEfterSag(e, s, { m2pris: 17800, dato: "2027-06-01" });
  assert.equal(r.ejendom.boligareal, 148); assert.equal(r.ejendom.vaerdi, 1450000 + 534000); assert.equal(r.ejendom.udgifter.at(-1).beloeb, 650000); assert.equal(r.ejendom.udgifter.at(-1).frekvens, "engang"); assert.equal(r.aendringer.length, 4); assert.equal(e.boligareal, 118);
  assert.deepEqual(ejendomEfterSag(r.ejendom, s, { m2pris: 17800 }).aendringer, []);
  assert.equal(laaneluft([{ navn: "A", type: "bolig", vaerdi: 2e6, laan: [{ restgaeld: 1e6 }] }, { navn: "B", type: "sommerhus", vaerdi: 1e6, laan: [{ restgaeld: 9e5 }] }]).ialt, 600000);
});

test("chatten: opret, opdater og status på en byggesag", async () => {
  const { runControl, controlHelpFor } = await import("../chat-actions.js"), { state } = await import("../core.js"); state.byggesager = []; state.estates = []; state.boligcases = [];
  const k = (a) => runControl(a, { api: {}, isConnected: () => false });
  assert.equal((await k({ tool: "byggesag_opdater", handling: "opret", adresse: "hjemme" })).ok, false);
  let r = await k({ tool: "byggesag_opdater", handling: "opret", adresse: "Skovvej 4, 8800 Viborg", arbejde: "tilbyg", m2: 25 }); assert.ok(r.ok, r.text); assert.equal(state.byggesager.length, 1);
  await k({ tool: "byggesag_opdater", handling: "opret", adresse: "Skovvej 4" }); assert.equal(state.byggesager.length, 1);
  r = await k({ tool: "byggesag_opdater", adresse: "skovvej 4", handling: "indsendt", dato: "2026-12-10" }); assert.match(r.text, /Hos kommunen/); r = await k({ tool: "byggesag_opdater", adresse: "skovvej 4", handling: "tilladelse", dato: "2026-12-01" }); assert.equal(r.ok, false);
  await k({ tool: "byggesag_opdater", handling: "udgift", beloeb: "12.500", tekst: "Ingeniør" }); await k({ tool: "byggesag_opdater", handling: "udgift", beloeb: 500, tekst: "ingeniør" }); assert.equal(state.byggesager[0].budget.find((x) => x.tekst === "Ingeniør").brugt, 13000);
  r = await k({ tool: "byggesag_status" }); assert.match(r.html, /data-ejd-chat="sag:/); assert.match(r.text, /Næste skridt/); r = await k({ tool: "ejendom_overblik" }); assert.match(r.text, /Skovvej 4/); assert.match(r.text, /Vigtigst nu/); assert.equal((await k({ tool: "ejendom_plan" })).ok, false); state.boligcases = gemCase([], { case: CASE }); r = await k({ tool: "ejendom_plan", adresse: "søndermarken" }); assert.match(r.text, /Drop tilbygningen/); assert.match(r.html, /data-ejd-chat="case:/); assert.match(controlHelpFor("hvordan går det med min byggesag på ejendommen"), /byggesag_status/);
});
