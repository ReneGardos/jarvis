import { test } from "node:test";
import assert from "node:assert/strict";
import { detectCaseIntent, annexFromIntent } from "../case-ui.js";
import { demoHouse } from "../cad.js";

test("chat: adresse + ønske bliver til en sag", () => {
  const a = detectCaseIntent("Lav en byggesag for Skovvej 4, 8800 Viborg");
  assert.equal(a.adresse, "Skovvej 4, 8800 Viborg"); assert.equal(a.purpose, "projekt"); assert.equal(a.annex, null);
  const b = detectCaseIntent("Jeg skal søge byggetilladelse til en tilbygning på 25 m² mod syd på H.C. Andersens Vej 12, 5000 Odense C");
  assert.equal(b.purpose, "ansoegning"); assert.deepEqual(b.annex, { m2: 25, side: "S" }); assert.match(b.adresse, /Vej 12, 5000 Odense C/);
  assert.equal(detectCaseIntent("lav et tilbud på Nørregade 7 2100 København Ø").purpose, "tilbud");
  assert.ok(detectCaseIntent("Skovvej 4, 8800 Viborg"), "bare en adresse");
  assert.equal(detectCaseIntent("hvad er U-værdien for en væg?"), null);
  assert.equal(detectCaseIntent("Jeg mødte Peter 4 gange i 2020 og vi talte om mange forskellige ting i lang tid"), null);
});

test("chat: tilbygning ud fra m² og retning", () => {
  const r = annexFromIntent(demoHouse(), { m2: 25, side: "E" });
  assert.equal(r.model.annex.side, "E"); const a = (r.model.annex.width * r.model.annex.depth) / 1e6; assert.ok(a > 20 && a < 30, String(a));
});

test("adresse uden postnummer + plantegning/hus giver en byggesag", async () => {
  const { detectCaseIntent } = await import("../case-ui.js");
  const r = detectCaseIntent("Find plantegning over et hus. Danmarksgade 31 i ikast. Og så ude for de plantegninger, der skal du bygge hele huset.");
  assert.equal(r?.adresse, "Danmarksgade 31, Ikast");
  assert.equal(detectCaseIntent("Byg huset efter tegningerne for Skovvej 4, Viborg")?.adresse, "Skovvej 4, Viborg");
  assert.equal(detectCaseIntent("Jeg kom hjem kl 17 i dag"), null);
});

test("adressen findes også i fri tekst med små bogstaver og uden komma", async () => {
  const { detectCaseIntent, findAddress } = await import("../case-ui.js");
  assert.equal(detectCaseIntent("lav plantegning af danmarksgade 31 ikast")?.adresse, "Danmarksgade 31, Ikast");
  assert.equal(detectCaseIntent("Kan du lave en plantegning over Danmarksgade 31 Ikast?")?.adresse, "Danmarksgade 31, Ikast");
  assert.equal(detectCaseIntent("Tegn huset på Danmarksgade 31, 7430 Ikast")?.adresse, "Danmarksgade 31, 7430 Ikast");
  assert.equal(detectCaseIntent("danmarksgade 31 7430 ikast plantegning")?.adresse, "Danmarksgade 31, 7430 Ikast");
  assert.equal(detectCaseIntent("Kan du lave en tilbygning på 25 m2"), null);
  assert.equal(detectCaseIntent("Hvordan tegner man en plantegning til 3 værelser"), null);
  assert.equal(findAddress("jeg kom kl 17 i dag"), null);
});

test("house_draw starter sagskortet", async () => {
  const { runControl } = await import("../chat-actions.js");
  const r = await runControl({ tool: "house_draw", adresse: "Danmarksgade 31, Ikast" }, { api: {}, isConnected: () => true });
  assert.equal(r.startCase.adresse, "Danmarksgade 31, Ikast");
});

test("sikkerhedsnet: afslag om Google Earth-mål fanges, adressen huskes fra samtalen", async () => {
  const C = await import("../case-ui.js");
  assert.ok(C.refusesHouseDrawing("Jeg kan desværre ikke udføre en direkte måling i Google Earth fra denne chat."));
  assert.ok(C.refusesHouseDrawing("Der findes **ingen** automatisk metode til at generere en korrekt plantegning af huset"));
  assert.ok(!C.refusesHouseDrawing("Her er plantegningen af huset."));
  assert.ok(C.wantsHouseDrawing("lav plantegningen")); assert.ok(!C.wantsHouseDrawing("hvad er en plantegning?"));
  assert.equal(C.lastAddress(["Find plantegning over Danmarksgade 31 i ikast", "ok"]), "Danmarksgade 31, Ikast");
});

test("diagnose: kompakt rapport uden billeder", async () => {
  const { diagnose } = await import("../case-ui.js");
  const d = { adresse: { adresse: "Testvej 1", x: 100, y: 200 }, bygninger: [{ anvendelse: "Hus", bebygget_m2: 120 }], fodaftryk: { hus: { areal: 120, ring: [[100, 200], [110, 200], [110, 212], [100, 212]] } }, _air: { bbox: [1, 2, 3, 4], data: "x".repeat(5000) } };
  const r = diagnose({ omrids: "kort" }, d, { walls: [{ x1: 0, y1: 0, x2: 1000, y2: 0, type: "ext" }], roof: { type: "gable" } });
  assert.deepEqual(r.osm.ring[2], [10, 12]); assert.equal(r.model.ydre, 1);
  assert.ok(JSON.stringify(r).length < 2500 && !JSON.stringify(r).includes("xxxx"));
});

test("rum-guide: dit valg styrer rumlisten og huset tegnes om", async () => {
  const { roomChoice, roomList, houseFromDossier } = await import("../ejendom.js");
  const d = { adresse: { adresse: "Testvej 1" }, bygninger: [{ bebygget_m2: 140, bolig_m2: 140, etager: 1, opfoert: 1972 }] };
  const g = roomChoice(d); assert.ok(g.gaet && g.sov >= 3 && g.bryggers && !g.alrum);
  d.rumValg = { sov: 2, bad: 2, bryggers: false, toilet: false, kontor: true, alrum: true };
  const navne = roomList(roomChoice(d)).map((r) => r.navn);
  assert.deepEqual(navne, ["Entré", "Køkken-alrum", "Stue", "Bad", "Soveværelse", "Værelse", "Bad", "Kontor"]);
  const lab = (houseFromDossier(d).model.labels || []).map((l) => String(l.text || l.navn || "")).join("|");
  assert.match(lab, /Kontor/); assert.ok(!/Bryggers/.test(lab));
});

test("rettelser til den åbne sag fanger ikke handlingsplaner, cases eller andre adresser", async () => {
  const { isCaseFollowUp } = await import("../case-ui.js");
  const sag = "Danmarksgade 31, 7430 Ikast";
  assert.equal(isCaseFollowUp("lav en tilbygning på 25 m² mod syd", sag), true);
  assert.equal(isCaseFollowUp("Gør stuen 1 meter længere", sag), true);
  assert.equal(isCaseFollowUp("Lav en tilbygning på Danmarksgade 31, 7430 Ikast", sag), true);
  // knappen "Handlingsplan" på en bolig-case (set 26/12: blev til "Kunne ikke rette sagen")
  assert.equal(isCaseFollowUp("Lav en komplet handlingsplan for renoveringen af Brorsonsvej 9, 8600 Silkeborg (reno_plan): 250 m², opført 1967, energimærke D.", sag), false);
  assert.equal(isCaseFollowUp("Lav en tilbygning på Brorsonsvej 9, 8600 Silkeborg", sag), false);       // en anden adresse
  assert.equal(isCaseFollowUp("Lav en ejendomsmappe", sag), false);
  assert.equal(isCaseFollowUp("lav en tilbygning mod syd?", sag), false);
  assert.equal(isCaseFollowUp("lav en tilbygning mod syd", ""), false);                                  // ingen åben sag
});


test("rettelse uden tegnet sag går til AI'en i stedet for en fejl", async () => {
  const { hasOpenCase, isCaseFollowUp } = await import("../case-ui.js"), { state } = await import("../core.js");
  const før = { e: state.settings.ejendom, m: state.settings.cadModel };
  state.settings.ejendom = null; state.settings.cadModel = null;
  assert.equal(hasOpenCase(), false);
  state.settings.cadModel = { walls: [{}] };
  assert.equal(hasOpenCase(), true);
  state.settings.ejendom = før.e; state.settings.cadModel = før.m;
  assert.equal(isCaseFollowUp("Lav en komplet handlingsplan for renoveringen af Brorsonsvej 9, 8600 Silkeborg (reno_plan): 250 m², opført 1967, energimærke D.", "Brorsonsvej 9, 8600 Silkeborg"), false);
});
