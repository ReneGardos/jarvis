// Hukommelsens klassificering. Kør: node --test tests/memkind.test.js
import { test } from "node:test";
import assert from "node:assert/strict";
import { badgeText, classify, contextLine, fromExtracted, isExpired, prune, TEMP_DAYS } from "../memkind.js";

const NOW = Date.parse("2026-12-11T12:00:00Z"), DAY = 86_400_000;

test("udtrukne minder: gamle strenge og nye objekter; modellen kan aldrig selv bekræfte", () => {
  assert.deepEqual(fromExtracted("René bor i Midtjylland"), { content: "René bor i Midtjylland", kind: "person", certainty: "sagt" });
  assert.deepEqual(fromExtracted({ text: "Firmaet har 6 ansatte", type: "firma", sikkerhed: "sagt" }), { content: "Firmaet har 6 ansatte", kind: "firma", certainty: "sagt" });
  assert.deepEqual(fromExtracted({ text: "Bruger foretrækker korte svar", type: "præference", sikkerhed: "antaget" }).certainty, "antaget");
  assert.equal(fromExtracted({ text: "Har fri på fredag", type: "midlertidig", sikkerhed: "bekræftet" }).certainty, "sagt");
  assert.equal(fromExtracted({ text: "x", type: "firma" }), null); assert.equal(fromExtracted(null), null); assert.equal(fromExtracted("kort"), null);
  assert.equal(fromExtracted({ text: "Noget uden type her", type: "ukendt" }).kind, "person");
});

test("ældre minder får fornuftige standardværdier", () => {
  const manual = classify({ id: "a", content: "Søn: Phillip", createdAt: NOW });
  assert.equal(manual.certainty, "bekraeftet"); assert.equal(manual.source, "manuel"); assert.equal(manual.kind, "person"); assert.equal(manual.expiresAt, null);
  const auto = classify({ id: "b", content: "Laver tagarbejde", auto: true, createdAt: NOW });
  assert.equal(auto.certainty, "sagt"); assert.equal(auto.source, "samtale");
});

test("midlertidige minder udløber efter 7 dage; fastgjorte bliver", () => {
  const t = { id: "t", content: "Er på ferie i næste uge", kind: "midlertidig", createdAt: NOW };
  assert.equal(classify(t).expiresAt, NOW + TEMP_DAYS * DAY);
  assert.equal(isExpired(t, NOW + 6 * DAY), false); assert.equal(isExpired(t, NOW + 8 * DAY), true);
  const { kept, removed } = prune([t, { ...t, id: "p", pinned: true }, { id: "f", content: "Fast" }], NOW + 8 * DAY);
  assert.deepEqual(kept.map((m) => m.id), ["p", "f"]); assert.deepEqual(removed.map((m) => m.id), ["t"]);
});

test("i systemteksten mærkes antagelser og midlertidige oplysninger", () => {
  assert.equal(contextLine({ content: "Søn: Phillip" }), "- Søn: Phillip");
  assert.equal(contextLine({ content: "Foretrækker korte svar", certainty: "antaget", auto: true }), "- Foretrækker korte svar (antagelse – ikke bekræftet)");
  assert.equal(contextLine({ content: "Ferie i uge 52", kind: "midlertidig", certainty: "sagt", createdAt: NOW }), "- Ferie i uge 52 (midlertidigt)");
});

test("linjen i listen fortæller type, sikkerhed, kilde og udløb", () => {
  assert.equal(badgeText({ content: "x", kind: "firma", certainty: "antaget", auto: true }), "Firma · Antagelse · lært i en samtale");
  assert.equal(badgeText({ content: "x" }), "Om dig · Bekræftet · tilføjet af dig");
  assert.match(badgeText({ content: "x", kind: "midlertidig", createdAt: NOW }, NOW), /^Midlertidig · Bekræftet · tilføjet af dig · udløber /);
  assert.match(badgeText({ content: "x", kind: "midlertidig", createdAt: NOW }, NOW + 9 * DAY), /udløbet$/);
  assert.match(badgeText({ content: "x", source: "værktøj" }), /gemt af en agent/);
});
