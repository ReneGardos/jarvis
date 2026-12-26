import { test } from "node:test";
import assert from "node:assert/strict";
import { state } from "../core.js";
import { runControl, controlHelpFor, describe, rerouteProperty } from "../chat-actions.js";
import { caseHtml, parseListings, pickCandidates, resultsHtml, scanNotes, scoreColor, splitCases } from "../bolig-kort.js";

const SOEGESIDE = `Boliger til salg i 8800 Viborg
Sortér efter: Nyeste
Vestergade 12
8800 Viborg
Villa
1.895.000 kr.
128 m²
Grund 812 m²
Opført 1972
Energimærke D
143 dage
Prisfald
Søndersøvej 4, 1. th
8800 Viborg
Ejerlejlighed
1.250.000 kr.
74 m²
Energimærke C
12 dage
Gl. Århusvej 210, 8800 Viborg
Villa · 2.795.000 kr · 165 m² · Grund 1.050 m² · Bygget 1968 · energimærke E
Annonce: Få et lån hos os – 3.000.000 kr`;

test("søgeside → mange boliger med pris, areal, grund, år, energimærke, dage og prisfald", () => {
  const l = parseListings(SOEGESIDE);
  assert.equal(l.length, 3);
  assert.deepEqual(l[0], { adresse: "Vestergade 12, 8800 Viborg", pris: 1895000, boligareal: 128, grund: 812, opfoert: 1972, energimaerke: "D", dage_til_salg: 143, prisfald: 1 });
  assert.equal(l[1].adresse, "Søndersøvej 4, 1. th, 8800 Viborg");
  assert.equal(l[1].boligareal, 74); assert.equal(l[1].grund, 0);
  assert.equal(l[2].adresse, "Gl. Århusvej 210, 8800 Viborg");
  assert.equal(l[2].grund, 1050); assert.equal(l[2].opfoert, 1968); assert.equal(l[2].energimaerke, "E");
  assert.equal(parseListings("ingen boliger her").length, 0);
});

test("chatten: område + søgeside → serveren rangerer, kort og liste i svaret, området huskes", async () => {
  state.settings.bolig = {};
  let sent;
  const R = { kommune: "Viborg", m2pris: 19500, marked: { aendring_1aar_pct: 3.1, salgstid_dage: 110 }, omraade: { type: "cirkel", lat: 56.45, lon: 9.4, radius_m: 3000 },
    boliger: [{ adresse: "Vestergade 12, 8800 Viborg", pris: 1895000, boligareal: 128, grund: 812, lat: 56.45, lon: 9.4, lokalplan: "123",
      vurdering: { score: 78, margin_pct: 21.4, fortjeneste: 420000, maks_bud: 1950000, tilbyg_m2: 0, hvorfor: ["under områdets m²-pris (24 %)", "143 dage til salg"] } }],
    ikke_fundet: [], uden_for: 1, kilde: "Plandata.dk" };
  const api = { post: async (p, body, o) => { sent = [p, body, o]; return R; } };
  const r = await runControl({ tool: "property_area", omraade: "8800 Viborg", radius_km: 3, annoncer: "brugerens besked" }, { api, isConnected: () => true, userText: SOEGESIDE });
  assert.ok(r.ok, r.text);
  assert.equal(sent[0], "/api/property/area-scan");
  assert.equal(sent[1].boliger.length, 3); assert.equal(sent[1].omraade.radius_m, 3000);
  // samme renoveringstal som handlingsplanen sendes med til scoren; første gang kendes ingen koordinater
  assert.ok(sent[1].boliger[0].renovering > 50000 && sent[1].boliger[0].standard >= 1 && sent[1].boliger[0].reno_mode === "selv");
  assert.equal(sent[1].boliger[0].lat, undefined);
  assert.match(r.text, /Bedste cases: 1\) Vestergade 12/);
  assert.match(r.html, /class="bl-map bk-map"/);
  assert.match(r.html, /Maks\. bud/);
  assert.match(r.html, /1 bolig\(er\) lå uden for området/);
  assert.equal(state.settings.bolig.boliger.length, 3);
  // opfølgning uden nye data genbruger område og boliger
  await runControl({ tool: "property_area", max_pris: 2000000 }, { api, isConnected: () => true, userText: "kun under 2 mio" });
  assert.equal(sent[1].boliger.length, 3); assert.equal(sent[1].max_pris, 2000000);
  assert.equal(sent[1].boliger[0].lat, 56.45);                 // koordinaten fra første gennemgang genbruges → intet nyt adresseopslag
  await runControl({ tool: "property_area", reno_mode: "haandvaerker" }, { api, isConnected: () => true, userText: "regn med håndværkere" });
  assert.equal(sent[1].boliger[0].reno_mode, "haandvaerker");
  assert.match(controlHelpFor("find de bedste cases i området på kortet"), /property_area/);
  assert.equal(describe({ tool: "property_area", omraade: "8800 Viborg", annoncer: "brugerens besked" }), "8800 Viborg · boliger fra søgesiden");
  assert.equal(scoreColor(80), "#2fb67c"); assert.equal(scoreColor(null), "#8a8f98");
  assert.match(resultsHtml({ boliger: [] }), /Send en søgeside/);
});

test("chatten: søgeside fra bogmærket uden område bruger søgesidens postnummer", async () => {
  state.settings.bolig = { boliger: [{ adresse: "Vej 1, 7500 Holstebro", pris: 1e6, boligareal: 100 }] };
  let sent;
  const api = { post: async (p, body) => { sent = body; return { boliger: [], kilde: "" }; } };
  await runControl({ tool: "property_area" }, { api, isConnected: () => true, userText: "Gennemgå boligerne" });
  assert.deepEqual(sent.omraade, { omraade: "7500 Holstebro", radius_m: 8000 });
});

// Rigtig opbygning fra boliga.dk (set 20/12-2026): prisen står FØR adressen, liggetid som "dg."/"md.", grunde blandet ind
const BOLIGA = `Villaer til salg i 8800 Viborg
1.295.000 kr.
Klintevej 3
8800 Viborg
Se, hvad boligen vil koste dig
Beregn boliglån hos Nordea
Villa
V
3
60 m²
0 dg.
3.245.000 kr.
Møgeltoft 7
8800 Viborg
Se, hvad boligen vil koste dig
Beregn lån hos Jyske Bank
Villa
V
6
154 m²
0 dg.
Annonce
Vil du bygge på grunden?
Se dit næste drømmehjem her
400.000 kr.
Mosegårdsvej 25 - 31, Sparkær
8800 Viborg
Se, hvad boligen vil koste dig
Helårsgrund
G
3521 m²
8 md.
1.395.000 kr.
Østervang 19, Sparkær
8800 Viborg
Se, hvad boligen vil koste dig
Villa
V
4
142 m²
5 dg.
Åbent hus:
21. dec.
1.495.000 kr.
Klovenhøjvej 9
8800 Viborg
Villa
V
6
186 m²
8 md.
5.895.000 kr.
Nørresøvej 16A
8800 Viborg
Villa
V
7
188 m²
17 dg.`;

test("Boliga-søgeside: pris før adresse, stednavn i adressen, liggetid og grunde sorteret fra", () => {
  const l = parseListings(BOLIGA);
  assert.deepEqual(l.map((b) => [b.adresse, b.pris, b.boligareal]), [
    ["Klintevej 3, 8800 Viborg", 1295000, 60], ["Møgeltoft 7, 8800 Viborg", 3245000, 154], ["Østervang 19, 8800 Viborg", 1395000, 142],
    ["Klovenhøjvej 9, 8800 Viborg", 1495000, 186], ["Nørresøvej 16A, 8800 Viborg", 5895000, 188]]);
  assert.equal(l[3].dage_til_salg, 240);          // 8 md.
  assert.equal(l[4].dage_til_salg, 17);
});

test("chatten: uden søgeside henter Jarvis selv annoncerne for området (serverbrowseren) – kun første gang", async () => {
  state.settings.bolig = {};
  const sent = [], got = [];
  const api = { post: async (p, body) => { sent.push(body); return { boliger: [], kilde: "" }; },
                get: async (p) => { got.push(p); return { postnr: "8800", kilde: "Boligsiden", url: "https://www.boligsiden.dk/postnummer/8800/tilsalg", tekst: SOEGESIDE }; } };
  const r = await runControl({ tool: "property_area", omraade: "8800 Viborg" }, { api, isConnected: () => true, userText: "find de bedste cases i 8800 Viborg" });
  assert.ok(r.ok, r.text);
  assert.equal(got.length, 1); assert.match(got[0], /^\/api\/property\/annoncer\?omraade=8800\+Viborg&kategori=hus$/);
  assert.equal(sent[0].boliger.length, 3);
  assert.equal(state.settings.bolig.boligerOmraade, "8800 Viborg");
  // opfølgning i samme område: ingen ny hentning
  await runControl({ tool: "property_area", max_pris: 2000000 }, { api, isConnected: () => true, userText: "kun under 2 mio" });
  assert.equal(got.length, 1); assert.equal(sent[1].boliger.length, 3);
  // nyt område: henter igen; fejler hentningen, siger Jarvis det ærligt og beder om bogmærket
  api.get = async () => { throw new Error("Boligsiden: siden viste ingen annoncer"); };
  const r2 = await runControl({ tool: "property_area", omraade: "7500 Holstebro" }, { api, isConnected: () => true, userText: "og i Holstebro" });
  assert.match(r2.text, /kunne ikke hente annoncerne selv \(Boligsiden: siden viste ingen annoncer\)/);
  assert.equal(sent[2].boliger.length, 0);                    // Viborg-boligerne bruges ikke til Holstebro
});

test("\"find bedste bolig købs cases i Silkeborg 8600\" gennemgår boligerne – også hvis AI'en valgte markedstal", async () => {
  const t = "Find bedste bolig købs cases i Silkeborg 8600";
  assert.deepEqual(rerouteProperty({ tool: "property_market", omraade: "8600 Silkeborg", kategori: "hus" }, t),
    { tool: "property_area", omraade: "8600 Silkeborg", kategori: "hus" });
  assert.deepEqual(rerouteProperty({ tool: "property_screen", region: "Midtjylland" }, t), { tool: "property_area", omraade: "Silkeborg 8600" });
  assert.equal(rerouteProperty({ tool: "property_market", omraade: "Odense" }, "hvad koster huse i Odense").tool, "property_market");
  assert.equal(rerouteProperty({ tool: "property_screen" }, "hvilke kommuner har gode cases").tool, "property_screen");
  state.settings.bolig = {};
  const got = [];
  const api = { post: async () => ({ boliger: [], kilde: "" }), get: async (p) => { got.push(p); return { kilde: "Boligsiden", tekst: SOEGESIDE }; } };
  const r = await runControl({ tool: "property_market", omraade: "8600 Silkeborg", kategori: "hus" }, { api, isConnected: () => true, userText: t });
  assert.ok(r.ok, r.text); assert.match(got[0], /annoncer\?omraade=8600\+Silkeborg/);
  assert.match(controlHelpFor(t), /ALTID property_area/);
});

test("en gammel boligliste fra et andet område (uden kendt område) stopper ikke den selv-hentning", async () => {
  state.settings.bolig = { boliger: [{ adresse: "Vestergade 12, 8800 Viborg", pris: 1895000, boligareal: 128 }] };
  const got = [], sent = [];
  const api = { post: async (p, body) => { sent.push(body); return { boliger: [], kilde: "" }; },
                get: async (p) => { got.push(p); throw new Error("Boligsiden: siden viste ingen annoncer"); } };
  await runControl({ tool: "property_area", omraade: "8600 Silkeborg" }, { api, isConnected: () => true, userText: "Bedste købs case Silkeborg?" });
  assert.equal(got.length, 1);                                   // prøvede selv
  assert.equal(sent[0].boliger.length, 0);                       // Viborg-boligen bruges ikke i Silkeborg
});

test("boliger fra Boligas data bruges direkte – de billigste pr. m² gennemgås, med koordinater (intet adresseopslag)", async () => {
  state.settings.bolig = {};
  const mange = Array.from({ length: 90 }, (_, i) => ({ adresse: `Vej ${i}, 8600 Silkeborg`, pris: 2e6 + i * 1e4, boligareal: 100, kvm_pris: 20000 + i * 100, lat: 56.1, lon: 9.5 }));
  assert.equal(pickCandidates(mange).length, 60);
  assert.equal(pickCandidates(mange)[0].adresse, "Vej 0, 8600 Silkeborg");
  assert.equal(pickCandidates(mange, 2050000).length, 6);
  const sent = [];
  const api = { post: async (p, body, o) => { sent.push([body, o]); return { boliger: [{ adresse: "Vej 0, 8600 Silkeborg", vurdering: { score: 70, margin_pct: 12, maks_bud: 1900000, hvorfor: ["under områdets m²-pris"] } }], kommune: "Silkeborg", m2pris: 19500, m2pris_kilde: "udbud", omraade: { type: "cirkel", lat: 56.17, lon: 9.55, radius_m: 8000 } }; },
                get: async () => ({ kilde: "Boliga", boliger: mange }) };
  const r = await runControl({ tool: "property_area", omraade: "8600 Silkeborg" }, { api, isConnected: () => true, userText: "Bedste købs case Silkeborg?" });
  assert.equal(sent[0][0].boliger.length, 60); assert.equal(sent[0][0].boliger[0].lat, 56.1);
  assert.ok(sent[0][1].timeoutMs >= 240000);
  assert.match(r.text, /hentet selv fra Boliga: 90 til salg, de 60 billigste pr\. m² gennemgået/);
  assert.match(r.html, /udbudspriser −4 %/);
  assert.equal(sent[0][0].omraade.radius_m, 12000);            // hele postnummeret
  assert.deepEqual(scanNotes({ m2pris_kilde: "udbud", fejl: ["markedstal: ", "lokalplaner: Plandata svarede ikke (TimeoutError) – byggeretten er regnet efter BR18's standard"] }),
    ["Danmarks Statistik svarede ikke – områdets m²-pris er beregnet ud fra boligerne til salg (−4 %).", "Plandata svarede ikke – byggeretten er regnet efter BR18's standard"]);
  assert.match(resultsHtml({ boliger: [], fejl: ["lokalplaner: Plandata svarede ikke (TimeoutError) – x"] }), /bk-note/);
  assert.equal(state.settings.bolig.kortOmraade.lat, 56.17);   // kortet husker det fundne sted (ellers blev det centreret over Kiel)
});

const CASE = (adresse, fortjeneste, extra = {}) => ({ adresse, pris: 2000000, boligareal: 120, grund: 800, opfoert: 1972, energimaerke: "D", dage_til_salg: 143, url: "https://www.boliga.dk/bolig/1",
  byggeret: { bebygpct: 30, kilde: "BR18-standard", rest_m2: 120 },
  vurdering: { score: fortjeneste > 0 ? 72 : 31, fortjeneste, margin_pct: fortjeneste > 0 ? 14.2 : -6.1, maks_bud: 1850000, afslag_pct: fortjeneste > 0 ? 0 : 7.5, renovering: 240000,
    vaerdi_nu: 2300000, rabat_pct: 13, salgspris: 2500000, handelsomk: 135000, tilbyg_m2: 0, hvorfor: ["under områdets m²-pris (13 %)"], ...extra } });

test("cases med fortjeneste står øverst; tabscases samles for sig med det afslag, de kræver", () => {
  const list = [CASE("Tabvej 1, 8600 Silkeborg", -150000), CASE("Plusvej 2, 8600 Silkeborg", 320000), CASE("Tabvej 3, 8600 Silkeborg", -40000, { afslag_pct: 3 })];
  const { plus, minus } = splitCases(list);
  assert.deepEqual(plus.map((b) => b.adresse), ["Plusvej 2, 8600 Silkeborg"]);
  assert.deepEqual(minus.map((b) => b.adresse), ["Tabvej 3, 8600 Silkeborg", "Tabvej 1, 8600 Silkeborg"]);      // mindst afslag først
  state.settings.bolig = {};
  const html = resultsHtml({ boliger: list, m2pris: 19000, maal_margin: 15, detalje: "hurtig" });
  assert.match(html, /1 med fortjeneste · 2 kræver afslag · hurtig søgning/);
  assert.ok(html.indexOf("Plusvej 2") < html.indexOf("bk-minus") && html.indexOf("bk-minus") < html.indexOf("Tabvej 3"));
  assert.match(html, /2 boliger uden fortjeneste ved udbudsprisen/);
  assert.doesNotMatch(html, /<details class="bk-item bk-case[^"]*" open/);              // kort visning som standard
  state.settings.bolig = { caseVisning: "detaljeret" };
  assert.match(resultsHtml({ boliger: list, m2pris: 19000 }), /<details class="bk-item bk-case" open/);
  // ingen med fortjeneste → tabslisten er åben og siger det ærligt
  assert.match(resultsHtml({ boliger: [list[0]], m2pris: 19000 }), /Ingen af boligerne giver fortjeneste[\s\S]*<details class="bk-minus" open/);
});

test("en case kan foldes ud: hele regnestykket, fakta, link til annoncen og knapper", () => {
  const h = caseHtml(CASE("Plusvej 2, 8600 Silkeborg", 320000), 4, { maal: 15 });
  for (const t of ["Udbudspris", "Værdi i dag", "Renovering", "Handelsomkostninger", "Salgspris efter renovering", "Fortjeneste", "Maks. bud (mål 15 % margin)", "opført 1972", "143 dage til salg", "Byggeret: 30 %"])
    assert.ok(h.includes(t), t);
  assert.match(h, /href="https:\/\/www\.boliga\.dk\/bolig\/1"[^>]*rel="noopener">Se annoncen/);
  assert.match(h, /data-bkcase="4"/); assert.match(h, /Ejendomsdata/); assert.match(h, /Handlingsplan/);
  const tab = caseHtml(CASE("Tabvej 1, 8600 Silkeborg", -150000), 0);
  assert.match(tab, /bk-tab/); assert.match(tab, /Hænger først sammen med ca\. 7,5 % i afslag/); assert.match(tab, /class="bk-neg"/);
  assert.doesNotMatch(caseHtml({ ...CASE("X 1, 8600 Y", 1), url: "javascript:alert(1)" }, 0), /Se annoncen/);
});

test("hurtig søgning: 30 billigste og ingen lokalplaner; detaljeret er standard", async () => {
  state.settings.bolig = {};
  const mange = Array.from({ length: 90 }, (_, i) => ({ adresse: `Vej ${i}, 8600 Silkeborg`, pris: 2e6, boligareal: 100, kvm_pris: 20000 + i, lat: 56.1, lon: 9.5 }));
  const sent = [];
  const api = { post: async (p, body) => { sent.push(body); return { boliger: [CASE("Vej 0, 8600 Silkeborg", -50000)], m2pris: 19000, detalje: body.detalje }; }, get: async () => ({ kilde: "Boliga", boliger: mange }) };
  const r = await runControl({ tool: "property_area", omraade: "8600 Silkeborg", detalje: "hurtig" }, { api, isConnected: () => true, userText: "hurtigt overblik over cases i 8600 Silkeborg" });
  assert.equal(sent[0].detalje, "hurtig"); assert.equal(sent[0].boliger.length, 30);
  assert.match(r.text, /Ingen giver fortjeneste ved udbudsprisen – tættest på: 1\) Vej 0/);
  await runControl({ tool: "property_area", omraade: "8700 Horsens" }, { api, isConnected: () => true, userText: "cases i 8700 Horsens" });
  assert.equal(sent[1].detalje, "detaljeret"); assert.equal(sent[1].boliger.length, 60);
  assert.match(controlHelpFor("find cases i 8600 Silkeborg"), /"detalje":"hurtig\|detaljeret/);
});

