// Assistentens identitet. Kør: node --test tests/persona.test.js
import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULTS, fromServer, normalize, personaLines, summary, toServer } from "../persona.js";

test("standardvalgene giver ingen ekstra tekst i hver besked", () => {
  assert.equal(personaLines({}), "");
  assert.equal(personaLines(DEFAULTS), "");
});

test("valg bliver til korte linjer; egne instruktioner kommer med og kan ikke tilsidesætte sikkerhed", () => {
  const t = personaLines({ personality: "direkte", style: "punktform", language: "en", instructions: "  Kald mig René. Brug altid kr.  " });
  assert.match(t, /direkte og ærlig/); assert.match(t, /punktlister/); assert.match(t, /Answer in English/);
  assert.match(t, /egne instruktioner til dig \(følg dem, medmindre de strider mod sikkerhed eller lov\):\nKald mig René\. Brug altid kr\.$/);
  assert.ok(t.split("\n").length <= 5);
});

test("ukendte værdier falder tilbage; instruktioner bliver beskåret", () => {
  assert.deepEqual(normalize({ personality: "ond", style: "x", language: "fr", instructions: "a".repeat(5000) }),
    { personality: "professionel", style: "kortfattet", language: "da", instructions: "a".repeat(2000) });
});

test("server ↔ app", () => {
  assert.deepEqual(fromServer({ name: " FRIDAY ", personality: "venlig", style: "grundig", language: "da", instructions: "x", voice: "", enabled_agents: [] }),
    { name: "FRIDAY", personality: "venlig", style: "grundig", language: "da", instructions: "x" });
  assert.equal(fromServer({}).name, "Jarvis"); assert.equal(fromServer({ name: "   " }).name, "Jarvis");
  assert.deepEqual(toServer("ATLAS", { personality: "formel" }), { name: "ATLAS", personality: "formel", style: "kortfattet", language: "da", instructions: "" });
  assert.equal(summary("NOVA", { personality: "humoristisk", instructions: "x" }), "NOVA · Let humor · Kort og præcis · Dansk · egne instruktioner");
});
