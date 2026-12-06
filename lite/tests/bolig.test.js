import { test } from "node:test";
import assert from "node:assert/strict";
import { dealCalc, compsFromText, num, SATSER } from "../bolig.js";
import { runControl } from "../chat-actions.js";

test("tal: danske og engelske decimaler og tusindtal", () => {
  assert.equal(num("2.450.000"), 2450000);
  assert.equal(num("4,5"), 4.5);
  assert.equal(num("4.5"), 4.5);
  assert.equal(num("1,05"), 1.05);
  assert.equal(num("2.450.000 kr"), 2450000);
  assert.equal(num(""), 0);
});

test("købscase: tinglysning, salgspris og fortjeneste regnes rigtigt", () => {
  const d = dealCalc({ koebspris: 2000000, boligareal: 120, m2pris: 21000, tilbyg_m2: 30, tilbyg_pris_m2: 25000, renovering: 100000,
    maaneder: 12, rente_pct: 4, udbetaling_pct: 20, ejerudgift_md: 3000, raadgivning: 15000, maegler: 60000, markedsfoering: 15000 });
  assert.equal(d.tingSkoede, 1850 + 12000);                     // 0,6 % af 2 mio.
  assert.equal(d.laan, 1600000);
  assert.equal(d.tingPant, 1825 + 20000);                       // 1,25 % af 1,6 mio.
  assert.equal(d.byggeri, 30 * 25000 + 100000);
  assert.equal(d.salgspris, 150 * 21000);
  assert.equal(d.kapital, Math.round((2000000 + 425000) * 0.04));
  const total = 2000000 + d.koebOmk + d.byggeri + d.kapital + 36000 + 75000;
  assert.equal(d.total, Math.round(total));
  assert.equal(d.fortjeneste, d.salgspris - d.total);
  assert.equal(d.vaerdiNu, 120 * 21000);
  assert.ok(d.rabat_pct > 20);                                  // købt langt under områdets pris
  assert.equal(d.scenarier.length, 9);
  assert.equal(d.tilbygning.vaerdi, 30 * 21000);
  assert.equal(d.tilbygning.giver_mening, false);              // 25.000 kr/m² at bygge, 21.000 kr/m² værd
  assert.match(d.skat, /beskattes/);
  assert.ok(d.breakEvenM2 > 0);
});

test("købscase: dårlig case og manglende tal", () => {
  const d = dealCalc({ koebspris: 3000000, boligareal: 120, m2pris: 21000 });
  assert.equal(d.dom, "Dårlig case");
  assert.throws(() => dealCalc({ koebspris: 1 }), /Mangler/);
  assert.match(dealCalc({ koebspris: 1500000, boligareal: 120, m2pris: 21000, beboer: true }).skat, /skattefri/);
  assert.equal(SATSER.skoede_pct, 0.6);
});

test("naboernes salgspriser: median kr/m² og afvigere fjernes", () => {
  const r = compsFromText(`Hjallesevej 98 · 2.450.000 kr · 132 m² · solgt 03-2026
Hjallesevej 102, 2.100.000 kr., 118 m2
Hjallesevej 110 – 1.950.000 kr – 110 m²
Familiehandel 300.000 kr 140 m²
Ingen tal her`);
  assert.equal(r.antal, 3);
  assert.equal(r.median_kr_m2, Math.round(2100000 / 118));
  assert.equal(compsFromText("").antal, 0);
});

test("chatten regner en købscase uden server", async () => {
  const r = await runControl({ tool: "deal_calc", koebspris: 1800000, boligareal: 130, m2pris: 21000, renovering: 150000 }, { isConnected: () => false });
  assert.ok(r.ok);
  assert.match(r.text, /case/);
  assert.match(r.html, /Samlede udgifter/);
});

import { listingRegex, maxBid, mergeCase, analyzeProperty, dealCalc as dc } from "../bolig.js";
import { state } from "../core.js";
import { controlHelpFor } from "../chat-actions.js";

const ANNONCE = `Villa · Hjallesevej 100, 5230 Odense M
Kontantpris 2.495.000 kr.
Boligareal 132 m²  Grund 812 m²  5 værelser
Opført 1972 · Energimærke D
Ejerudgift 2.450 kr./md`;

test("annonce: nøgletal læses med regler (ingen AI)", () => {
  const l = listingRegex(ANNONCE);
  assert.equal(l.adresse, "Hjallesevej 100, 5230 Odense M");
  assert.equal(l.pris, 2495000); assert.equal(l.boligareal, 132); assert.equal(l.grund, 812);
  assert.equal(l.opfoert, 1972); assert.equal(l.ejerudgift_md, 2450); assert.equal(l.energimaerke, "D");
  const f = listingRegex("Vestergade 12, 8800 Viborg, 1,9 mio, 128 m², vil bygge 30 m² til");
  assert.equal(f.pris, 1900000); assert.equal(f.boligareal, 128); assert.equal(f.tilbyg_m2, 30);
  assert.equal(listingRegex("Hus 1,9 mio, 128 m², området ligger på 19.500 kr/m²").m2pris_omraade, 19500);
  assert.equal(l.m2pris_omraade, 0);
});

test("maks. bud giver præcis målmarginen", () => {
  const inp = { boligareal: 130, m2pris: 22000, renovering: 150000 };
  const bud = maxBid(inp, 15);
  assert.ok(bud > 1000000 && bud < 130 * 22000);
  assert.ok(dc({ ...inp, koebspris: bud }).margin >= 15);
  assert.ok(dc({ ...inp, koebspris: bud + 20000 }).margin < 15);
});

test("boligsag: prioritet for m²-pris og ny adresse nulstiller sagen", () => {
  const lookup = { marked: { m2_pris: 20000, omraade: "Odense", kvartal: "2026K3" }, byggeret: { rest_m2: 52 } };
  const m = mergeCase({ listing: listingRegex(ANNONCE), lookup });
  assert.equal(m.sag.m2pris, 20000); assert.equal(m.sag.tilbyg_m2, 40);         // forslag, maks. 40 m²
  assert.deepEqual(m.mangler, []);
  const comps = { antal: 4, median_kr_m2: 23500 };
  assert.equal(mergeCase({ listing: listingRegex(ANNONCE), lookup, comps }).sag.m2pris, 23500);
  assert.equal(mergeCase({ input: { m2pris: 25000 }, lookup, comps }).sag.m2pris, 25000);   // brugerens tal vinder
  const prev = { ...m.sag, kilder: m.kilder };
  const opf = mergeCase({ prev, input: { tilbyg_m2: 0 } });
  assert.equal(opf.sag.tilbyg_m2, 0); assert.equal(opf.sag.koebspris, 2495000);          // opfølgning beholder resten
  const ny = mergeCase({ prev, input: { adresse: "Vestergade 12, 8800 Viborg" } });
  assert.equal(ny.sag.koebspris, undefined); assert.ok(ny.mangler.length >= 2);
});

test("chatten: annonce → analyse med opslag, opfølgning husker sagen", async () => {
  state.settings.bolig = {};
  const calls = [];
  const api = { get: async (p) => { calls.push(p); return { adresse: { adresse: "Hjallesevej 100, 5230 Odense M", postnr: "5230" }, byggeret: { bebygpct: 30, kilde: "BR18", rest_m2: 30 }, plan: null, marked: { ok: true, m2_pris: 21000, omraade: "Odense", kvartal: "2026K3", historik: [] }, links: {} }; } };
  const deps = { api, isConnected: () => true, userText: ANNONCE };
  const r = await runControl({ tool: "property_analyze", annonce: "brugerens besked" }, deps);
  assert.ok(r.ok, r.text);
  assert.match(calls[0], /lookup\?adresse=Hjallesevej/);
  assert.match(r.text, /Maks\. bud/);
  assert.match(r.html, /Maks\. bud/);
  assert.equal(state.settings.bolig.case.tilbyg_m2, 30);
  assert.match(controlHelpFor("hvad hvis jeg byder lavere på huset"), /Aktiv boligsag.*Hjallesevej/);
  const r2 = await runControl({ tool: "property_analyze", tilbyg_m2: 0, uden_opslag: true }, deps);
  assert.equal(state.settings.bolig.case.koebspris, 2495000);
  assert.doesNotMatch(r2.text, /Uden tilbygning/);
  const r3 = await runControl({ tool: "property_analyze", ny: true }, { isConnected: () => false });
  assert.match(r3.text, /Mangler/);
});

test("chatten: naboernes salgspriser sættes ind i sagen", async () => {
  state.settings.bolig = { case: { koebspris: 1800000, boligareal: 120 } };
  const r = await runControl({ tool: "property_comps", solgte: "brugerens besked" }, { isConnected: () => false, userText: `Vej 1 · 2.450.000 kr · 132 m²\nVej 2, 2.100.000 kr., 118 m2\nVej 3 – 1.950.000 kr – 110 m²` });
  assert.ok(r.ok); assert.equal(state.settings.bolig.case.m2pris, Math.round(2100000 / 118));
  assert.match(r.text, /fortjeneste/);
});

import { bookmarklet, shortcutJs } from "../bolig.js";

test("ét tryk fra boligportalen: bogmærket sender sidens tekst til ?bolig=", () => {
  const b = bookmarklet("https://x.io/jarvis/");
  let opened = "";
  const fn = new Function("document", "location", "window", b.replace(/^javascript:/, ""));
  fn({ querySelector: () => ({ innerText: "Kontantpris 2.495.000 kr\n\n\n\nBoligareal 132 m²" }), body: {} }, { href: "https://www.boligsiden.dk/adresse/x" }, { open: (u) => { opened = u; } });
  assert.match(opened, /^https:\/\/x\.io\/jarvis\/\?bolig=/);
  const txt = decodeURIComponent(opened.split("?bolig=")[1]);
  assert.match(txt, /boligsiden\.dk[\s\S]*Kontantpris 2\.495\.000 kr\n\nBoligareal/);
  assert.match(shortcutJs("https://x.io/"), /completion\('https:\/\/x\.io\/\?bolig='/);
});

test("boliganalyse bruger naboernes handler fra Datafordeleren", async () => {
  state.settings.bolig = {};
  const api = { get: async (p) => p.startsWith("/api/property/comps") ? { antal: 4, median_kr_m2: 24000, radius_m: 300, aar: 3, handler: [{ dato: "2026-05-01", pris: 2900000, m2: 120, kr_m2: 24167 }], kilde: "EJF" }
    : { adresse: { adresse: "Hjallesevej 100, 5230 Odense M" }, byggeret: {}, marked: { ok: true, m2_pris: 21000, omraade: "Odense", kvartal: "2026K3", historik: [] }, links: {} } };
  const r = await runControl({ tool: "property_analyze", annonce: "brugerens besked" }, { api, isConnected: () => true, userText: ANNONCE });
  assert.equal(state.settings.bolig.case.m2pris, 24000);
  assert.equal(state.settings.bolig.kilder.m2pris, "naboernes handler");
  assert.match(r.text, /Naboernes handler \(300 m/);
  assert.match(r.html, /handler i nærheden/);
  const api409 = { get: async (p) => { if (p.startsWith("/api/property/comps")) throw new Error("Naboernes salgspriser kræver adgang til Datafordeleren"); return api.get("/x"); } };
  state.settings.bolig = {};
  const r2 = await runControl({ tool: "property_analyze", annonce: "brugerens besked" }, { api: api409, isConnected: () => true, userText: ANNONCE });
  assert.match(r2.text, /Datafordeler-adgang mangler/);
  assert.equal(state.settings.bolig.case.m2pris, 21000);
});
