import { test } from "node:test";
import assert from "node:assert/strict";
import * as M from "../marketing.js";

test("chatten kender marketingopgaver og lader resten være", () => {
  for (const t of ["lad SUCCESS MARKETING analysere konkurrenterne", "få Marketing Director til at analysere vores vækstmuligheder", "Tilføj denne virksomhed til SUCCESS MARKETING"]) assert.equal(M.marketingIntent(t), "sure", t);
  for (const t of ["JARVIS, start en kampagne", "find 100 relevante B2B-virksomheder", "lav en ny marketingstrategi", "vis marketingresultaterne for alle mine virksomheder", "lav en forårskampagne for rengøring"]) assert.equal(M.marketingIntent(t), "maybe", t);
  for (const t of ["hej", "tegn en carport", "find en håndværker", "lav en faktura til Success Cleaning", "", null]) assert.equal(M.marketingIntent(t), "", String(t));
  assert.ok(M.opensMarketing("Jarvis, åbn SUCCESS MARKETING"));
  assert.ok(!M.opensMarketing("lad SUCCESS MARKETING lave et opslag"));
});

test("svaret på 'hvilken virksomhed?' genkendes, men en ny besked bliver ikke slugt", () => {
  const ask = { text: "start en kampagne", names: ["Success Cleaning ApS", "Nordical Media"] };
  assert.ok(M.answersChoice("Nordical", ask));
  assert.ok(M.answersChoice("det er success cleaning", ask));
  assert.ok(!M.answersChoice("hvad er klokken", ask));
  assert.ok(!M.answersChoice("Nordical", null));
  assert.ok(!M.answersChoice("", ask));
});

test("manglende tal vises som manglende, aldrig som nul", () => {
  assert.equal(M.fmt(null, "kr"), "Ingen data");
  assert.equal(M.fmt(undefined), "Ingen data");
  assert.equal(M.fmt(0, "kr"), "0 kr.");
  assert.equal(M.fmt(12500, "kr"), "12.500 kr.");
  assert.equal(M.delta({ value: 5, change_pct: null }).text, "");
  assert.equal(M.delta({ value: 80, previous: 100, change_pct: -20, lower_is_better: true }).good, true);
  assert.equal(M.delta({ value: 80, previous: 100, change_pct: -20 }).good, false);
});

test("modtagere læses uden dubletter", () => {
  assert.deepEqual(M.parseRecipients("Eva Holm; eva@x.dk\nbo@y.dk\nEVA@x.dk\nikke en mail\n\"Ib, K\" <ib@z.dk>").map((x) => x.email), ["eva@x.dk", "bo@y.dk", "ib@z.dk"]);
  assert.equal(M.parseRecipients("Eva Holm; eva@x.dk")[0].name, "Eva Holm");
});

test("kalenderen begynder om mandagen og har hele måneden", () => {
  const g = M.monthGrid(2026, 11, []).flat();
  assert.equal(g.length % 7, 0);
  assert.ok(g.length >= 31);
});

test("grafen lader huller være huller og kører ikke kode fra navnet", () => {
  const h = M.lineChart({ points: [{ day: "2026-12-01", value: 1 }, { day: "2026-12-02", value: 2 }, { day: "2026-12-10", value: 3 }, { day: "2026-12-11", value: 4 }], label: "<img src=x>", unit: "kr" });
  assert.equal((h.match(/class="line"/g) || []).length, 2);
  assert.ok(!h.includes("<img"));
  assert.ok(h.includes("Vis som tabel"));
});

test("det, der venter, siges i rigtigt dansk", () => {
  assert.deepEqual(M.waitingLine({ waiting: 1, content: { reviewed: 1 }, pipeline: { due: 3 } }), ["1 ting venter på din godkendelse", "1 kontrolleret tekst er klar til at blive planlagt", "3 leads skal følges op i dag"]);
  assert.deepEqual(M.waitingLine({}), []);
});

test("17 sektioner i kendte grupper", () => {
  assert.equal(M.SECTIONS.length, 17);
  assert.ok(M.SECTIONS.every((s) => M.GROUPS.includes(s.group) && s.name && s.about));
});
