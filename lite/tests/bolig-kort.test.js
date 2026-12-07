import { test } from "node:test";
import assert from "node:assert/strict";
import { state } from "../core.js";
import { runControl, controlHelpFor, describe } from "../chat-actions.js";
import { parseListings, resultsHtml, scoreColor } from "../bolig-kort.js";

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
  assert.match(r.text, /Bedste cases: 1\) Vestergade 12/);
  assert.match(r.html, /class="bl-map bk-map"/);
  assert.match(r.html, /Maks\. bud/);
  assert.match(r.html, /1 bolig\(er\) lå uden for området/);
  assert.equal(state.settings.bolig.boliger.length, 3);
  // opfølgning uden nye data genbruger område og boliger
  await runControl({ tool: "property_area", max_pris: 2000000 }, { api, isConnected: () => true, userText: "kun under 2 mio" });
  assert.equal(sent[1].boliger.length, 3); assert.equal(sent[1].max_pris, 2000000);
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
