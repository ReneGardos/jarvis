import { test } from "node:test";
import assert from "node:assert/strict";
import { dayBriefing, shortBriefing, wantsBriefing, sttVocabulary, kroner } from "../day-brief.js";

const now = new Date(2026, 11, 7, 7, 30);   // mandag 7. december kl. 7.30 (lokal tid)
const state = () => ({
  settings: { profile: { navn: "René Nielsen", firma: "Success Cleaning ApS" } },
  tasks: [
    { title: "Ring til kommunen", due: "2026-12-05T10:00:00.000Z", done: false },
    { title: "Bestil gips", due: "2026-12-07T12:00:00.000Z", done: false },
    { title: "Gammel", due: "2026-12-01T10:00:00.000Z", done: true },
  ],
  business: {
    customers: [{ id: "c1", navn: "Byg ApS" }, { id: "c2", navn: "Fru Hansen" }],
    employees: [{ id: "e1", navn: "Mette Holm" }],
    jobs: [
      { id: 1, dato: "2026-12-07", tid: "10:00", kunde: "c2", medarbejder: "e1", status: "planlagt" },
      { id: 2, dato: "2026-12-07", tid: "08:30", kunde: "c1", medarbejder: "e1", status: "planlagt" },
      { id: 3, dato: "2026-12-08", tid: "09:00", kunde: "c1", medarbejder: "", status: "planlagt" },
      { id: 4, dato: "2026-12-04", kunde: "c1", medarbejder: "e1", status: "udført" },
      { id: 5, dato: "2026-12-07", kunde: "c1", status: "aflyst" },
    ],
    invoices: [
      { nr: 1001, kunde: "c1", dato: "2026-11-20", status: "sendt", linjer: [{ antal: 4, pris: 500 }] },
      { nr: 1002, kunde: "c2", dato: "2026-12-05", status: "sendt", linjer: [{ antal: 1, pris: 100 }] },
      { nr: 1003, kunde: "c2", dato: "2026-12-06", status: "betalt", linjer: [{ antal: 1, pris: 100 }] },
    ],
  },
  bills: [{ kreditor: "Ørsted", beloeb: 1234.5, forfald: "2026-12-07", status: "ny" }, { kreditor: "TDC", beloeb: 300, forfald: "2026-12-30", status: "ny" }],
});

test("dagens overblik: alt der kræver noget i dag, med rigtige tal og navne", () => {
  const b = dayBriefing(state(), now, { waiting: 2, active: 1 });
  assert.equal(b.greeting, "Godmorgen René. Det er mandag den 7. december.");
  const s = b.speech;
  assert.match(s, /Du har 2 besøg i dag\. Det første er kl\. 8\.30 hos Byg ApS\. Mette er på\./);
  assert.match(s, /1 besøg mangler en medarbejder i morgen: Byg ApS\./);
  assert.match(s, /1 udført opgave er ikke faktureret/);
  assert.match(s, /1 opgave er over tid: "Ring til kommunen"/);
  assert.match(s, /I dag skal du nå "Bestil gips"/);
  assert.match(s, /1 faktura er over forfald, i alt 2\.500 kroner\. Det er Byg ApS\./);   // 4×500 + moms
  assert.match(s, /1 regning skal betales inden for tre dage, i alt 1\.235 kroner, heraf 1 i dag: Ørsted\./);
  assert.match(s, /2 agent-opgaver venter på din godkendelse/);
  assert.match(s, /I morgen har du 1 besøg, det første kl\. 9\./);
  assert.match(s, /Hvad vil du starte med\?$/);
  assert.doesNotMatch(s, /TDC|1003|Gammel|aflyst/);          // betalt, langt ude, færdigt og aflyst nævnes ikke
  assert.ok(b.items.length >= 8);
  assert.ok(b.items.every((i) => ["warn", "acc", "ok"].includes(i.t) && i.txt));
});

test("dagens overblik: tom dag siger det ærligt, og kort velkomst bruger tallene", () => {
  const b = dayBriefing({ settings: {}, tasks: [], business: {}, bills: [] }, new Date(2026, 11, 6, 20, 0));
  assert.equal(b.count, 0);
  assert.match(b.speech, /^Godaften\. Det er søndag den 6\. december\. Der er ingen besøg, opgaver eller betalinger/);
  assert.match(shortBriefing(b), /intet, der haster/);
  const full = dayBriefing(state(), now);
  assert.match(shortBriefing(full), /^Hej igen\. Du har stadig \d+ ting i dag, og \d+ af dem haster\. Sig "dagens overblik"/);
});

test("genkender når man beder om dagens overblik – men ikke almindelige spørgsmål", () => {
  for (const t of ["Hvad skal jeg i dag?", "dagens overblik", "Giv mig dagens plan", "hvad sker der i dag", "Overblik"]) assert.ok(wantsBriefing(t), t);
  for (const t of ["Hvad skal jeg i dag lave til aftensmad med børnene og min kone?", "Lav et overblik over mine kunder", "tegn et hus"]) assert.ok(!wantsBriefing(t), t);
});

test("ordliste til talegenkendelsen: navne fra appen, uden dubletter og kort", () => {
  const v = sttVocabulary(state());
  assert.equal(v, "René Nielsen, Success Cleaning ApS, Mette Holm, Byg ApS, Fru Hansen");
  const many = { settings: {}, business: { customers: Array.from({ length: 200 }, (_, i) => ({ navn: "Kunde nummer " + i })) } };
  assert.ok(sttVocabulary(many).length <= 400);
  assert.equal(kroner(1234.5), "1.235 kroner");
});

test("lytning: grænsen for tale følger baggrundsstøjen inden for faste rammer", async () => {
  globalThis.document ||= undefined;
  const src = (await import("node:fs")).readFileSync(new URL("../voice.js", import.meta.url), "utf8");
  const LISTEN = Function(`return ${src.match(/export const LISTEN = (\{[^}]*\})/)[1]}`)();
  const speechLevel = (floor) => Math.max(LISTEN.minLevel, Math.min(0.12, floor * LISTEN.floorFactor));
  assert.ok(LISTEN.pauseMs >= 1400 && LISTEN.maxMs >= 30000);   // dansk tale har pauser; lange beskeder klippes ikke
  assert.equal(speechLevel(0), LISTEN.minLevel);
  assert.ok(speechLevel(0.03) > speechLevel(0.01));
  assert.equal(speechLevel(1), 0.12);
});
