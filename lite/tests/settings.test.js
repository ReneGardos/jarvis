import test from "node:test";
import assert from "node:assert/strict";
import { SECTIONS, sectionGroups, sectionSummary, matchSections, pickSection } from "../settings.js";

test("emner og grupper", () => {
  assert.equal(SECTIONS.length, 8);
  assert.deepEqual(sectionGroups().map((g) => [g.group, g.items.length]), [["Dig og dine konti", 2], ["Jarvis", 4], ["System", 2]]);
});

test("kort status pr. emne", () => {
  assert.equal(sectionSummary("konti", {}), "Log ind for at forbinde Google, Microsoft og GitHub");
  assert.equal(sectionSummary("konti", { loggedIn: true, accounts: null }), "Henter…");
  assert.equal(sectionSummary("konti", { loggedIn: true, accounts: [] }), "Ingen konti forbundet endnu");
  assert.equal(sectionSummary("konti", { loggedIn: true, accounts: ["Google", "GitHub"] }), "Forbundet: Google, GitHub");
  assert.equal(sectionSummary("mig", { settings: { profile: { navn: "René", firma: "Success Cleaning" } }, memories: [1], knowledge: [{ kind: "seed" }, { kind: "fact" }] }),
    "René · Success Cleaning · 1 minde · 1 egne fakta");
  assert.equal(sectionSummary("mig", {}), "Fortæl Jarvis hvem du er · 0 minder");
  assert.equal(sectionSummary("ai", { mode: "local" }), "Lokal model på enheden – privat og offline");
  assert.equal(sectionSummary("ai", { mode: "server" }), "Server – klar med det samme");
  assert.equal(sectionSummary("stemme", { settings: { lang: "en", whisper: "Xenova/whisper-small" } }), "English · Whisper small");
  assert.equal(sectionSummary("data", {}), "Ingen backup endnu – tag en nu");
  assert.match(sectionSummary("data", { settings: { lastBackup: Date.UTC(2026, 11, 3, 12) } }), /^Seneste backup: 3\. dec/);
  assert.equal(sectionSummary("avanceret", { version: 184 }), "Version v184 · selvredigering · CVR-opslag");
  assert.equal(sectionSummary("avanceret", { version: null }), "selvredigering · CVR-opslag");
});

test("søgning finder emner på søgeord og sidens tekst", () => {
  assert.equal(matchSections("").length, 8);
  assert.deepEqual(matchSections("personlighed"), ["assistent"]);
  assert.deepEqual(matchSections("gmail"), ["konti"]);
  assert.deepEqual(matchSections("Backup"), ["data"]);
  assert.deepEqual(matchSections("tema guld"), ["udseende"]);
  assert.deepEqual(matchSections("kloakplan", { avanceret: "… kloakplan …" }), ["avanceret"]);
  assert.deepEqual(matchSections("findesikke"), []);
});

test("hvilket emne åbnes", () => {
  assert.equal(pickSection("ai"), "ai");
  assert.equal(pickSection("pjat"), "");
  assert.equal(pickSection("", { wide: true }), "konti");
});
