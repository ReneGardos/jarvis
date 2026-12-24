import test from "node:test";
import assert from "node:assert/strict";
import { helpPrompt, helpQuery, imageIntent, parseIdentity, riskOf, seenText } from "../image-help.js";

test("imageIntent: hvad vil brugeren med billedet", () => {
  assert.equal(imageIntent(""), "auto");
  assert.equal(imageIntent("hvad er det her?"), "what");
  assert.equal(imageIntent("hvordan bruger jeg den"), "use");
  assert.equal(imageIntent("den er gået i stykker, hvordan fikser jeg den"), "fix");
  assert.equal(imageIntent("opvaskeren blinker E24"), "fix");
  assert.equal(imageIntent("vandhanen drypper"), "fix");
  assert.equal(imageIntent("lav en salgsopstilling med det her billede"), null);
  assert.equal(imageIntent("tegn en plantegning ud fra fotoet"), null);
  assert.equal(imageIntent("læs teksten på skiltet"), null);
});
test("parseIdentity læser JSON og afviser tomt", () => {
  const id = parseIdentity('Her: {"ting":"opvaskemaskine","maerke":"Bosch","model":"SMS4","tilstand":"skadet","skade":"vand i bunden","tekst":"E24","sikker":1.4,"soeg":"bosch e24"}');
  assert.equal(id.ting, "opvaskemaskine"); assert.equal(id.sikker, 1); assert.equal(id.tilstand, "skadet");
  assert.equal(parseIdentity('{"tilstand":"ok"}'), null); assert.equal(parseIdentity("ingen json"), null);
  assert.equal(parseIdentity('{"ting":"x","tilstand":"mærkelig"}').tilstand, "uklart");
});
test("helpQuery søger på mærke/model og fejl", () => {
  const id = { ting: "opvaskemaskine", maerke: "Bosch", model: "SMS4", tekst: "E24", tilstand: "skadet", skade: "vand i bunden" };
  assert.match(helpQuery(id, "fix"), /Bosch SMS4 .*E24.*reparation/);
  assert.match(helpQuery({ ...id, tilstand: "ok" }, "use"), /Bosch SMS4 brugsanvisning/);
  assert.equal(helpQuery({ ting: "sten", maerke: "", model: "", tilstand: "ok" }, "what"), "");
  assert.equal(helpQuery(null, "fix"), "");
});
test("riskOf finder el, gas og bærende dele", () => {
  assert.deepEqual(riskOf({ kategori: "el", ting: "stikkontakt", skade: "sort og smeltet" }), ["el"]);
  assert.ok(riskOf({ ting: "gasfyr" }).includes("gas"));
  assert.ok(riskOf({ ting: "spær", skade: "revnet" }).includes("bærende"));
  assert.deepEqual(riskOf({ kategori: "møbel", ting: "stol", skade: "løst ben" }), []);
});
test("helpPrompt: reparation, fagmand og ingen opfundne tal", () => {
  const p = helpPrompt({ ting: "stikkontakt", maerke: "", model: "", tilstand: "skadet", skade: "smeltet", tekst: "", sikker: 0.8 }, "fix", { risks: ["el"], hasSources: false });
  assert.match(p, /Sådan fikser du det/); assert.match(p, /autoriseret elinstallatør/); assert.match(p, /opfind ikke/i); assert.match(p, /Lav det som en guide/);
  const u = helpPrompt(null, "use", { hasSources: true });
  assert.match(u, /Sådan bruger du den/); assert.match(u, /kilderne/); assert.doesNotMatch(u, /elinstallatør/);
});
test("seenText husker hvad billedet viste til opfølgende spørgsmål", () => {
  assert.equal(seenText({ ting: "blandingsbatteri", maerke: "Grohe", model: "", tilstand: "skadet", skade: "drypper", tekst: "" }), "[Billedet viste: blandingsbatteri – Grohe; skade: drypper]");
  assert.equal(seenText(null), "");
});

import { isPlanImage, planReply, wantsPlanDrawn } from "../image-help.js";
test("plantegning på et billede: genkendes, og ønsket om at få den tegnet forstås", () => {
  assert.ok(isPlanImage({ ting: "Plantegning af et enfamiliehus" })); assert.ok(isPlanImage({ ting: "bolig", soeg: "house floor plan" })); assert.ok(!isPlanImage({ ting: "opvaskemaskine" })); assert.ok(!isPlanImage(null));
  for (const t of ["tegn den", "Tegn den op i CAD", "lav den til en 3D model", "kan du gentegne? tegn den", "importer den som tegning"]) assert.ok(wantsPlanDrawn(t), t);
  for (const t of ["", "hvad er det?", "hvor stor er stuen på tegningen", "tjek tegningen", "er der fejl i tegningen", "lav et tilbud"]) assert.ok(!wantsPlanDrawn(t), t);
  assert.match(planReply({ ting: "plantegning", tekst: "STUE 4,00 m" }), /STUE 4,00 m/);
});

test("plantegning genkendes på flere navne – og en tydelig ting er ikke en plantegning", async () => {
  const IH = await import("../image-help.js"); const { default: a } = await import("node:assert/strict");
  for (const ting of ["plantegning af parcelhus", "grundrids", "tegning af et hus", "arkitekttegning", "skitse over lejlighed", "planløsning"]) a.ok(IH.isPlanImage({ ting }), ting);
  a.ok(!IH.isPlanImage({ ting: "opvaskemaskine" })); a.ok(IH.clearlyOther({ ting: "opvaskemaskine", kategori: "el" }));
  a.ok(!IH.clearlyOther({ ting: "tegning", kategori: "andet" })); a.ok(!IH.clearlyOther(null)); a.ok(!IH.clearlyOther({ ting: "husplan", kategori: "byg" }));
  a.match(IH.planReply(null), /Det ligner en \*\*plantegning\*\*/); a.match(IH.planReply({ tekst: "Stue 27 m²" }), /Det er en/);
});

test("plantegning sendt tidligere i samtalen: opfølgninger gælder billedet", async () => {
  const IH = await import("../image-help.js"); const { default: a } = await import("node:assert/strict");
  const adr = [{ role: "user", content: "tegn huset Danmarksgade 31, 7430 Ikast" }, { role: "assistant", content: "" }];
  const m = [...adr, { role: "user", content: "", image: "IMG", isPlan: true }, { role: "assistant", content: "x", plan: "ny" }];
  for (const t of ["tegn den", "ja tak", "ja", "gerne", "lav plantegningen", "tegn plantegningen", "kan du tegne den i 3D?", "tegn den op", "brug den her plantegning", "lav den i 3D", "vil du tegne den op?"]) a.equal(IH.planFromEarlier(m, t), "IMG", t);
  for (const t of ["hvor stor er stuen?", "tegn huset Skovvej 4, 8800 Viborg", "tak for hjælpen", "tegn en raket", "hvad er klokken?", ""]) a.equal(IH.planFromEarlier(m, t), null, t);
  const klar = [...m, { role: "user", content: "tegn den" }, { role: "assistant", content: "✓", plan: "klar" }];
  a.equal(IH.planFromEarlier(klar, "ja tak"), null); a.equal(IH.planFromEarlier(klar, "tegn en terrasse til huset"), null); a.equal(IH.planFromEarlier(klar, "tegn den igen"), "IMG");
  // et almindeligt foto er ikke en plantegning
  a.equal(IH.planFromEarlier([{ role: "user", image: "FOTO" }, { role: "assistant", content: "En kat" }], "tegn den"), null);
  a.ok(IH.planOnly("") && IH.planOnly("her er min plantegning") && IH.planOnly("Danmarksgade 31, 7430 Ikast")); a.ok(!IH.planOnly("hvor stor er stuen?") && !IH.planOnly("beskriv huset"));
  a.ok(IH.wantsPlanUsed("brug den her plantegning") && IH.wantsPlanUsed("tegn den op")); a.ok(!IH.wantsPlanUsed("hvad er det for en tegning"));
});
