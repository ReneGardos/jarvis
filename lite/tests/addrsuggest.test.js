import test from "node:test";
import assert from "node:assert/strict";
import { parseDawa, parsePhoton } from "../addr-suggest.js";

test("adresseforslag: DAWA og Photon", () => {
  const d = parseDawa([{ tekst: "Danmarksgade 31, 7430 Ikast", type: "adresse" }, { tekst: "Danmarksgade ", type: "vejnavn", caretpos: 13 }]);
  assert.equal(d.length, 2); assert.equal(d[0].komplet, true); assert.equal(d[1].komplet, false); assert.equal(d[1].caret, 13);
  const p = parsePhoton({ features: [{ properties: { countrycode: "DK", street: "Danmarksgade", housenumber: "31", postcode: "7430", city: "Ikast" } }, { properties: { countrycode: "DE", name: "Flensburg" } }] });
  assert.deepEqual(p.map((x) => x.tekst), ["Danmarksgade 31, 7430 Ikast"]);
});

test("vejnavn sidst i chatteksten", async () => {
  const { trailingStreet } = await import("../addr-suggest.js");
  assert.equal(trailingStreet("find plantegning for Danmarksgade 3")?.q, "Danmarksgade 3");
  assert.equal(trailingStreet("byg huset på Skovvej")?.q, "Skovvej");
  assert.equal(trailingStreet("hej med dig"), null);
});
