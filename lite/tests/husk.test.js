import test from "node:test";
import assert from "node:assert/strict";
import * as H from "../husk.js";

const now = new Date("2026-12-26T12:00"), at = (d) => new Date(d).getTime();
const conv = (id, title, day, q, a, o = {}) => ({ id, title, createdAt: at(day), messages: [{ role: "user", content: q, ts: at(day) }, { role: "assistant", content: a, ts: at(day) + 1000 }], ...o });
const all = [
  conv("tag", "Tagrenovering", "2026-12-25T10:00", "Hvad koster et nyt tag?", "Et tagpaptag koster ca. 1.200 kr. pr. m²."),
  conv("web", "Hjemmeside", "2026-12-16T10:00", "Lav en forside", "Forsiden er lavet med kontaktformular og aktive knapper."),
  conv("akt", "Aktier", "2026-12-08T10:00", "Er Novo en god aktie?", "Novo er faldet meget, men aktien er stadig dyr."),
  conv("hus", "Danmarksgade 31", "2026-12-20T10:00", "Hvor stort er huset?", "Huset er på 171 m² med 13 rum.", { folder: "p" }),
  conv("hem", "Midlertidig", "2026-12-25T10:00", "tag", "tag tag tag", { temp: true }),
];

test("genkender spørgsmål til fortiden – og kun dem", () => {
  for (const t of ["Hvad sagde du om taget sidst?", "Hvad talte vi om i går?", "Har vi talt om aktier før?", "Find samtalen om hjemmesiden", "Hvad blev vi enige om med prisen?", "Kan du huske hvad taget kostede?", "Hvad foreslog du i mandags?", "Søg i tidligere samtaler efter tagpap"]) assert.ok(H.wantsPast(t), t);
  for (const t of ["Hvad koster et nyt tag?", "Tegn et hus på 120 m²", "Find 5 tømrere i Viborg", "Hvad talte statsministeren om?", "Skriv en mail til Hansen", "Hej"]) assert.ok(!H.wantsPast(t), t);
});
test("perioder", () => {
  assert.deepEqual(H.period("i går", now), { from: at("2026-12-25T00:00"), to: at("2026-12-26T00:00") });
  assert.deepEqual(H.period("sidste uge", now), { from: at("2026-12-14T00:00"), to: at("2026-12-21T00:00") });
  assert.equal(H.period("i lørdags", now).from, at("2026-12-19T00:00")); assert.equal(H.period("taget", now), null);
});
test("finder det rigtige svar, aldrig midlertidige samtaler, og 'aktier' rammer ikke 'aktive'", () => {
  const r = H.recall(all, "Hvad sagde du om prisen på tagpap sidst?", { now }); assert.ok(r.asked); assert.equal(r.hits[0].conv, "tag"); assert.match(H.recallPrompt(r), /1\.200 kr/);
  assert.ok(!r.hits.some((h) => h.conv === "hem"));
  assert.deepEqual([...new Set(H.recall(all, "Har vi talt om aktier før?", { now }).hits.map((h) => h.conv))], ["akt"]);
  assert.deepEqual([...new Set(H.recall(all, "Hvad talte vi om i går?", { now }).hits.map((h) => h.conv))], ["tag"]);
});
test("intet fund: Jarvis får besked på ikke at gætte", () => {
  const r = H.recall(all, "Hvad sagde du om vandmænd tidligere?", { now }); assert.equal(r.hits.length, 0); assert.match(H.recallPrompt(r), /gæt ikke/);
  assert.equal(H.recallPrompt({ asked: false, hits: [] }), "");
});
test("af sig selv: kun i samme projekt eller om samme adresse", () => {
  const ny = { id: "ny", title: "Ny samtale", folder: "p", messages: [] };
  assert.equal(H.recall([...all, ny], "Hvor mange rum og m² er huset på?", { cur: "ny", now }).hits[0]?.conv, "hus");
  assert.equal(H.recall([...all, { ...ny, folder: null }], "Hvor mange rum og m² er huset på?", { cur: "ny", now }).hits.length, 0);
});
test("den store søgning: beskeder, projekter, opgaver, filer – også begyndelsen af et ord", () => {
  const s = { conversations: all, folders: [{ id: "p", name: "Tagprojekt" }], tasks: [{ title: "Bestil tagpap" }, { title: "tagpap færdig", done: true }], knowledge: [{ title: "Aftale", text: "tagpap leveres mandag" }], memories: [], docs: [] };
  const r = H.searchEverything(s, "tagp");
  assert.equal(r.messages[0].conv, "tag"); assert.equal(r.tasks.length, 1); assert.equal(r.files.length, 1); assert.equal(r.folders.length, 1);
  assert.equal(H.searchEverything(s, "x"), null);
});
