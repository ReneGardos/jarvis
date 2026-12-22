import { test } from "node:test";
import assert from "node:assert/strict";
import { state } from "../core.js";
import { autoSearch, dbaQueries, applyPlan, renoQuick, standardFor, buildPlan, pickWork, machineChoice, parseOffers, matchOffers, mergeOffers, planHtml, renoPlanAction, shoppingCsv, sourceLinks } from "../reno-plan.js";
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
  assert.equal(vindue.fund[0].pris, 1200);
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

// Rigtig opbygning fra dba.dk (set 20/12-2026): titel før pris, sted og tid på hver sin linje eller sat sammen, betalte placeringer blandet ind
const DBA = `https://www.dba.dk/recommerce/forsale/search?q=vinduer
16.082 resultater
AEG kondenstørretumbler
2.500 kr.
AEG
Valby
6 dage
Betalt placering
Føj til favoritter
Gå til annoncen
Nor48 kitfals topstyrede vinduer, hvid og sort, 975 × 585 mm
500 kr.
Silkeborg
54 min.
Føj til favoritter
Gå til annoncen
Vinduer/facadevinduer mål 87 x 219 cm
300 kr.
Langå59 min.
Bygbrugt
Føj til favoritter
Gå til annoncen
+6000 vinduer/døre på lager, bevaringsværdige
1 kr.
Roskilde
22 t.
Klassiske Vinduer
Føj til favoritter
Gå til annoncen
Lundby dukkehus, Reservedele: vinduer
12 kr.
Lundby
Hvidovre
1 t.
Føj til favoritter
Gå til annoncen`;

test("DBA-søgeside: titel før pris, sted, betalt placering springes over", () => {
  const o = parseOffers(DBA);
  assert.deepEqual(o.map((x) => [x.titel.slice(0, 22), x.pris, x.sted]), [["Nor48 kitfals topstyred", 500, "Silkeborg"].map((v, i) => (i ? v : "Nor48 kitfals topstyred".slice(0, 22))),
    ["Vinduer/facadevinduer m", 300, "Langå"].map((v, i) => (i ? v : "Vinduer/facadevinduer m".slice(0, 22))), ["+6000 vinduer/døre på l".slice(0, 22), 1, "Roskilde"], ["Lundby dukkehus, Reser".slice(0, 22), 12, "Hvidovre"]]);
  assert.ok(o.every((x) => x.kilde === "DBA"));
});

test("billigste fund: 1 kr.-annoncer, dukkehuse og reservedele tæller ikke", () => {
  const p = buildPlan({ boligareal: 128, opfoert: 1972, energimaerke: "E" });
  const m = matchOffers(p, parseOffers(DBA));
  assert.deepEqual(m[0].fund.map((f) => f.pris), [300, 500]);
});

test("planen kan rettes: fravalg, mængder og håndværkere – og nulstilles", () => {
  const base = buildPlan({ boligareal: 128, opfoert: 1972, energimaerke: "E" });
  const p = buildPlan({ ...base.input, fravalg: ["bad", "el"], maengder: { vinduer: 6 } });
  assert.ok(!p.arbejder.some((a) => a.id === "bad" || a.id === "el"));
  assert.deepEqual(p.fravalgt.map((a) => a.id), ["el", "bad"]);
  assert.equal(p.arbejder.find((a) => a.id === "vinduer").maengde, 6);
  assert.ok(p.budget.total < base.budget.total);
  assert.ok(buildPlan({ ...base.input, selv: false }).budget.total > base.budget.total * 2);
  assert.equal(buildPlan({ ...p.input, fravalg: [], maengder: {} }).budget.total, base.budget.total);
  const html = planHtml(p);
  assert.match(html, /data-rp-work="bad"(?! checked)/);
  assert.match(html, /data-rp-qty="vinduer" value="6"/);
  assert.match(html, /data-rp-csv/);
  assert.deepEqual(JSON.parse(html.match(/data-rp="([^"]+)"/)[1].replace(/&quot;/g, '"')).fravalg, ["bad", "el"]);
  // alt valgt fra → ingen container alene
  assert.equal(buildPlan({ boligareal: 80, projekter: "maling", fravalg: ["maling"] }).arbejder.length, 0);
});

test("nyrenoveret løfter salgsprisen forsigtigt (højst 8 %) – og kortets score bruger planens tal", () => {
  assert.equal(standardFor(buildPlan({ boligareal: 100, projekter: "maling" })), 1.01);
  assert.equal(standardFor(buildPlan({ boligareal: 100, projekter: ["bad", "køkken", "gulv", "maling", "vinduer", "loft"] })), 1.08);
  const b = { boligareal: 128, opfoert: 1972, energimaerke: "E" };
  const q = renoQuick(b, "selv"), h = renoQuick(b, "haandvaerker");
  assert.equal(q.renovering, buildPlan(b).budget.total);
  assert.ok(h.renovering > q.renovering && h.reno_mode === "haandvaerker");
  assert.equal(renoQuick({}, "selv"), null);
});

test("applyPlan gemmer rettelserne på adressen og lægger tallene i købscasen (din egen standard vinder)", () => {
  const s = { case: { adresse: "Vestergade 12, 8800 Viborg", boligareal: 128, opfoert: 1972 }, kilder: {} };
  const r = renoPlanAction({}, s); applyPlan(s, r.plan);
  assert.equal(s.case.renovering, r.plan.budget.total);
  assert.equal(s.case.standard, r.plan.standard);
  const p2 = buildPlan({ ...r.plan.input, fravalg: ["koekken"] }); applyPlan(s, p2);
  assert.deepEqual(s.planer["vestergade 12, 8800 viborg"].fravalg, ["koekken"]);
  // næste gang huskes fravalget
  assert.ok(!renoPlanAction({}, s).plan.arbejder.some((a) => a.id === "koekken"));
  // nye projekter fra brugeren nulstiller rettelserne
  assert.ok(renoPlanAction({ projekter: ["køkken"] }, s).plan.arbejder.some((a) => a.id === "koekken"));
  s.kilder.standard = "dig"; s.case.standard = 1.2; applyPlan(s, p2);
  assert.equal(s.case.standard, 1.2);
});

// Det serveren sender tilbage: DBA's søgeside som tekstlinjer, med annoncens adresse før titlen
const DBA_SERVER = `https://www.dba.dk/recommerce/forsale/search?q=vindue
16.082 resultater
https://www.dba.dk/recommerce/forsale/item/27797906
Nor48 kitfals topstyrede vinduer, hvid og sort
500 kr.
Silkeborg
54 min.
Føj til favoritter
Gå til annoncen
https://www.dba.dk/recommerce/forsale/item/111
Sidste chance - vindue gives væk
Gives væk
Fredericia
6 dage
Føj til favoritter
Gå til annoncen`;

test("Jarvis søger selv på DBA: de ting hvor brugt sparer mest, højst 6 søgeord, 6 timers hukommelse", async () => {
  const p = buildPlan({ boligareal: 128, opfoert: 1972, energimaerke: "E" });
  const q = dbaQueries(p);
  assert.ok(q.length <= 6 && q.includes("vindue") && q.includes("køkken") && new Set(q).size === q.length, q.join());
  const sent = [], api = { post: async (path, body) => { sent.push([path, body]); return { resultater: body.soeg.map((x) => (x === "vindue" ? { q: x, tekst: DBA_SERVER } : { q: x, fejl: "HTTPStatusError" })) }; } };
  const s = {};
  const r = await autoSearch(p, s, api, { now: 1e12 });
  assert.equal(sent[0][0], "/api/property/market-search");
  assert.deepEqual(r.soegt, ["vindue"]); assert.equal(r.nye, 2); assert.equal(r.fejl, q.length - 1);
  assert.deepEqual(s.fund.map((o) => [o.pris, o.kilde, o.url]), [[500, "DBA", "https://www.dba.dk/recommerce/forsale/item/27797906"], [0, "DBA", "https://www.dba.dk/recommerce/forsale/item/111"]]);
  await autoSearch(p, s, api, { now: 1e12 + 3600e3 });
  assert.ok(!sent[1][1].soeg.includes("vindue"), "slået op for nylig → ikke igen");
  await autoSearch(p, s, api, { now: 1e12 + 3600e3, force: true });
  assert.ok(sent[2][1].soeg.includes("vindue"));
  const html = planHtml(p, { fund: s.fund });
  assert.match(html, /href="https:\/\/www\.dba\.dk\/recommerce\/forsale\/item\/27797906"/);
  assert.match(html, /data-rp-dba/);
});

test("chatten: reno_plan søger selv og fortæller det", async () => {
  state.settings.bolig = { case: { adresse: "Testvej 1, 8800 Viborg", boligareal: 100, opfoert: 1970 } };
  const api = { post: async (_p, body) => ({ resultater: body.soeg.map((x) => ({ q: x, tekst: DBA_SERVER })) }) };
  const r = await runControl({ tool: "reno_plan", projekter: ["vinduer"] }, { api, isConnected: () => true });
  assert.match(r.text, /søgte selv på DBA efter vindue/);
  assert.match(r.html, /Billigste fund/);
  const off = await runControl({ tool: "reno_plan", projekter: ["vinduer"] }, { api: { post: async () => { throw new Error("net"); } }, isConnected: () => true });
  assert.ok(off.ok);                                   // planen kommer stadig, selv om DBA ikke svarer
});
