import { test } from "node:test";
import assert from "node:assert/strict";
import { state } from "../core.js";
import { buildPlan, pickWork, machineChoice, parseOffers, matchOffers, mergeOffers, planHtml, renoPlanAction, shoppingCsv, sourceLinks } from "../reno-plan.js";
import { runControl, describe as describeAction } from "../chat-actions.js";

test("gammelt hus med dårligt energimærke → klimaskærm, installationer, bad/køkken og overflader i rigtig rækkefølge", () => {
  const p = buildPlan({ boligareal: 128, opfoert: 1965, energimaerke: "F" });
  assert.ok(p.ok);
  const ids = p.arbejder.map((a) => a.id);
  for (const id of ["affald", "tag", "loft", "vinduer", "el", "varme", "bad", "koekken", "maling"]) assert.ok(ids.includes(id), id);
  const faser = p.arbejder.map((a) => a.fase);
  assert.deepEqual(faser, [...faser].sort((a, b) => a - b));
  assert.ok(p.budget.selv_brugt < p.budget.selv_ny && p.budget.selv_ny < p.budget.haandvaerker);
  assert.equal(p.budget.buffer_pct, 15);
});

test("buffer 15 % efter 1960 og 20 % før", () => {
  assert.equal(buildPlan({ boligareal: 100, opfoert: 1975 }).budget.buffer_pct, 15);
  assert.equal(buildPlan({ boligareal: 100, opfoert: 1950 }).budget.buffer_pct, 20);
});

test("brugerens projekter vinder over forslaget; autoriserede dele tælles med", () => {
  assert.deepEqual(pickWork({ boligareal: 90 }, "bad og køkken"), ["affald", "bad", "koekken"]);
  assert.deepEqual(pickWork({ boligareal: 90 }, ["nye vinduer", "male vægge"]), ["affald", "vinduer", "maling"]);
  const p = buildPlan({ boligareal: 90, projekter: ["bad"] });
  const bad = p.arbejder.find((a) => a.id === "bad");
  assert.ok(bad.autoriseret > 0 && bad.materialer.length >= 5);
  assert.match(bad.note, /VVS/);
});

test("uden boligareal: siger hvad der mangler", () => {
  const p = buildPlan({});
  assert.equal(p.ok, false);
  assert.deepEqual(p.mangler, ["boligareal (m²)"]);
});

test("maskiner: kort brug → lej, længere brug → køb brugt og sælg igen", () => {
  assert.equal(machineChoice("gulvsliber", 2).valg, "leje");                // kan ikke købes brugt i tabellen
  const kap = machineChoice("kapsav", 8);
  assert.equal(kap.valg, "koeb");
  assert.ok(kap.koeb_net < kap.leje);
  assert.equal(machineChoice("rullestillads", 3).valg, "leje");
  assert.equal(machineChoice("container", 2).pris, 7600);
});

const FB = `https://www.facebook.com/marketplace/viborg/search?query=vindue
Marketplace
1.200 kr
1.800 kr
Dannebrogsvindue 3-lag 120x120
Viborg, DK
Gratis
Rockwool isolering 200 mm rester
Skive, DK
Sponsoreret
DKK2,500
Rullestillads 6 m alu
Herning, DK
18.000 kr.
Køkken komplet med hvidevarer
Silkeborg, DK`;

test("Facebook Marketplace-side → annoncer med pris, titel og sted (gammel pris springes over)", () => {
  const o = parseOffers(FB);
  assert.equal(o.length, 4);
  assert.deepEqual(o[0], { titel: "Dannebrogsvindue 3-lag 120x120", pris: 1200, sted: "Viborg", kilde: "Facebook Marketplace" });
  assert.equal(o[1].pris, 0);
  assert.equal(o[2].pris, 2500);
});

test("DBA og linjer med titel og pris på samme linje", () => {
  const o = parseOffers("https://www.dba.dk/recommerce/forsale/search?q=toilet\nGå til annoncen\n2.589 kr.\n\nPlast Udhusdør\n\nHaarby1 min.\nToilet væghængt Ifø - 800 kr - Aarhus");
  assert.equal(o[0].kilde, "DBA");
  assert.deepEqual(o.map((x) => [x.titel, x.pris]), [["Plast Udhusdør", 2589], ["Toilet væghængt Ifø", 800]]);
});

test("annoncer kobles til planens materialer/maskiner med besparelse", () => {
  const p = buildPlan({ boligareal: 128, opfoert: 1972, energimaerke: "E" });
  const m = matchOffers(p, parseOffers(FB));
  const vindue = m.find((t) => /Vindue/.test(t.navn));
  assert.equal(vindue.fund[0].spar, 5800);
  assert.ok(m.find((t) => /Rullestillads/.test(t.navn)));
  const html = planHtml(p, { fund: parseOffers(FB), postnr: "8800" });
  assert.match(html, /Billigste fund/);
  assert.match(html, /facebook\.com\/marketplace\/search/);
  assert.match(html, /dba\.dk\/recommerce\/forsale\/search/);
  assert.doesNotMatch(html, /<script/);
});

test("links og indkøbsliste", () => {
  const l = sourceLinks(["rullestillads"], { postnr: "8800", maskine: true });
  assert.ok(l.some((x) => /leje%20rullestillads%208800/.test(x.url)));
  const csv = shoppingCsv(buildPlan({ boligareal: 80, projekter: "gulv" }));
  assert.match(csv.split("\n")[0], /Arbejde/);
  assert.match(csv, /Trægulv/);
});

test("mergeOffers: nyeste først, ingen dubletter", () => {
  const a = mergeOffers([{ titel: "Vindue", pris: 100 }], [{ titel: "vindue", pris: 100 }, { titel: "Bordplade", pris: 500 }]);
  assert.equal(a.length, 2);
  assert.equal(a[0].titel, "vindue");
});

test("renoPlanAction bruger den aktive sag og sætter renoveringen i købscasen", () => {
  const s = { case: { adresse: "Vestergade 12, 8800 Viborg", boligareal: 128, opfoert: 1972, energimaerke: "D", koebspris: 1895000 } };
  const r = renoPlanAction({ projekter: ["køkken", "gulv"] }, s);
  assert.ok(r.ok);
  assert.ok(r.gem.renovering > 0);
  assert.match(r.text, /købscasen/);
  // En anden bolig (andet areal) rører ikke sagen
  const r2 = renoPlanAction({ boligareal: 60, projekter: "maling" }, s);
  assert.equal(r2.gem.renovering, undefined);
});

test("chat-værktøjet reno_plan gemmer planen og opdaterer købscasen", async () => {
  state.settings.bolig = { case: { adresse: "Testvej 1, 8800 Viborg", boligareal: 100, opfoert: 1970 } };
  const r = await runControl({ tool: "reno_plan", projekter: ["bad"] }, { isConnected: () => false });
  assert.ok(r.ok, r.text);
  assert.match(r.html, /Handlingsplan/);
  assert.ok(state.settings.bolig.case.renovering > 0);
  assert.equal(state.settings.bolig.kilder.renovering, "handlingsplanen");
  assert.match(describeAction({ tool: "reno_plan", boligareal: 100 }), /100 m²/);
});
