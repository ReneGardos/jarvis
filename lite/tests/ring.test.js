import { afterEach, beforeEach, mock, test } from "node:test";
import assert from "node:assert/strict";
import { state } from "../core.js";
import * as R from "../ring.js";
import { needsActions } from "../budget.js";
import { controlHelpFor, isAuto } from "../chat-actions.js";

globalThis.localStorage ||= { getItem: () => "t", setItem() {}, removeItem() {} };

const steder = [{ class: "amenity", name: "Pizzeria Napoli", extratags: { phone: "+45 86 11 22 33" }, address: { road: "Gade", house_number: "1", postcode: "8800", city: "Viborg" } }];
let kald, svar;
const net = (hits = steder) => async (url) => ({ ok: true, json: async () => (/overpass/.test(url) ? { elements: [
  { tags: { name: "Roma Pizza", phone: "86223344", cuisine: "pizza" } }, { tags: { name: "Milano Pizza", phone: "86223355" } }, { tags: { name: "Dyr Pizza", phone: "90123456" } }] } : /limit=1&/.test(url) ? [{ boundingbox: ["56", "56.1", "9", "9.1"] }] : hits) });
const O = { sted: "Pizzeria Napoli", by: "Viborg", opgave: "Bestil to pizzaer nr. 7 til afhentning i dag kl. 18 i navnet René" };

afterEach(() => mock.timers.reset());
beforeEach(() => {
  globalThis.document = { querySelector: () => ({ classList: { add() {}, remove() {} } }) };
  mock.timers.enable({ apis: ["setTimeout"] });     // opfølgningen på opkaldet spørger hvert 10. sekund
  R.nulstil(); kald = []; svar = null; state.business = { customers: [] }; state.settings.leads = undefined; state.settings.jobsoeg = undefined; state.settings.ringSidst = null;
  globalThis.fetch = async (url, o) => {
    const b = JSON.parse(o?.body || "{}"); kald.push(b);
    if (svar) return { ok: false, status: 400, json: async () => ({ detail: svar }), text: async () => JSON.stringify({ detail: svar }), headers: new Map() };
    const j = { call_id: "c1", done: true, result: "løst", summary: "To pizzaer er klar kl. 18. 170 kr.", preview: { to: "+4586112233", first_sentence: "Hej, det er Renés AI-assistent", max_minutes: 10 } };
    return { ok: true, status: 200, json: async () => j, text: async () => JSON.stringify(j), headers: new Map() };
  };
});
const ringet = () => kald.filter((b) => b.confirmed === true).length;

test("nummeret findes, og der ringes først efter brugerens ja – og kun én gang", async () => {
  const r = await R.forbered(O, {}, net());
  assert.ok(r.ok, r.text); assert.match(r.text, /Pizzeria Napoli, Gade 1, 8800 Viborg: \+45 86 11 22 33[\s\S]*Skal jeg ringe\?$/);
  assert.equal(ringet(), 0);
  assert.match((await R.besked("Ja, gør det")).text, /Jeg ringer til Pizzeria Napoli/); assert.equal(ringet(), 1);
  assert.equal(await R.besked("ja"), null); assert.equal(ringet(), 1);
});

test("svaret kommer tilbage, når opkaldet er slut", async () => {
  const hoert = []; await R.forbered(O, {}, net()); await R.besked("ja", (t) => hoert.push(t));
  mock.timers.tick(10_000); await new Promise((r) => setImmediate(r));
  assert.deepEqual(hoert, ["Jeg har talt med Pizzeria Napoli. To pizzaer er klar kl. 18. 170 kr."]);
  assert.equal(state.settings.callLog[0].to, "+4586112233");
});

test("nej, rettelser, andre emner og for sent svar ringer aldrig op", async () => {
  await R.forbered(O, {}, net()); assert.match((await R.besked("nej tak")).text, /ringer ikke/);
  await R.forbered(O, {}, net()); assert.equal(await R.besked("ja, men gør det til kl. 20"), null); assert.equal(await R.besked("ja"), null);
  await R.forbered(O, {}, net()); assert.equal(await R.besked("ja", null, Date.now() + R.FRIST + 1), null);
  assert.equal(ringet(), 0);
  for (const t of ["ja", "Ja tak!", "ring op", "okay, ring til dem", "Ja, det må du gerne"]) assert.equal(R.svar(t), "ja", t);
  for (const t of ["ja hvad koster det", "ring til Bo i stedet", "måske", ""]) assert.equal(R.svar(t), "", t);
});

test("ved brugeren ikke hvor, vælger han på en liste – uden 90-numre", async () => {
  const r = await R.forbered({ slags: "pizzeria", by: "Viborg", opgave: O.opgave }, {}, net());
  assert.match(r.text, /1\. Roma Pizza\n2\. Milano Pizza/); assert.ok(!/Dyr/.test(r.text)); assert.equal(await R.besked("ja"), null);
  await R.forbered({ slags: "pizzeria", by: "Viborg", opgave: O.opgave }, {}, net());
  assert.match((await R.besked("den anden")).text, /Milano Pizza: 86223355[\s\S]*Skal jeg ringe/); await R.besked("ja"); assert.equal(ringet(), 1);
});

const SAGT = "Bestil to pizzaer hos Napoli i Viborg til kl. 18, navn René";
const vent = async (ms) => { mock.timers.tick(ms); await new Promise((r) => setImmediate(r)); };
test("fuldautomatisk: nævner man selv stedet, ringer Jarvis uden at spørge – én gang", async () => {
  const d = { sagt: SAGT, friskt: true, sig() {} };
  const r = await R.forbered(O, d, net());
  assert.match(r.text, /^Jeg ringer til Pizzeria Napoli.*Sig stop/); assert.ok(!/Skal jeg/.test(r.text)); assert.equal(ringet(), 0);
  await vent(R.STOP_MS); assert.equal(ringet(), 1);
  assert.match((await R.forbered(O, d, net())).text, /allerede sat i gang/);      // chatten tegnet om, eller samme svar kørt i både tale og chat
  await vent(R.STOP_MS * 3); assert.equal(ringet(), 1);
});
test("fuldautomatisk: stop, en rettelse og et tryk på Stop standser opkaldet", async () => {
  const d = { sagt: SAGT, friskt: true };
  for (const stop of [() => R.besked("stop"), () => R.besked("nej, gør det til kl. 19"), async (r) => R.knap(r.html.match(/"(nej:[^"]+)"/)[1])]) {
    const r = await R.forbered(O, d, net()); assert.match(r.text, /^Jeg ringer/); await stop(r); await vent(R.STOP_MS * 2);
  }
  assert.equal(ringet(), 0);
});
test("der spørges først, hvis AI'en selv fandt på stedet, beskeden er gammel, eller der er flere at vælge imellem", async () => {
  const to = [steder[0], { ...steder[0], extratags: { phone: "86 99 88 77" }, address: { postcode: "8800", city: "Viborg", road: "Vej" } }];
  for (const [d, n] of [[{ sagt: "Jeg er sulten", friskt: true }, net()], [{ sagt: SAGT, friskt: false }, net()], [{ sagt: "Bestil en pizza", friskt: true }, net()], [{ sagt: SAGT, friskt: true }, net(to)]]) {
    const r = await R.forbered(O, d, n); assert.match(r.text, /Skal jeg ringe\?|Hvem skal jeg ringe til/); await vent(R.STOP_MS * 2);
  }
  assert.equal(ringet(), 0);
  assert.ok(R.egenOrdre("Ring til 86 11 22 33 og flyt min tid", { nummer: "+4586112233" })); assert.ok(!R.egenOrdre("Ring til Bo", { nummer: "86112233" }));
});
test("står stedet ikke på kortet, findes nummeret på nettet – kun på en side om det rigtige sted", async () => {
  const api = { search: async () => ({ sources: [{ title: "Napoli Biler", url: "https://biler.dk/" }, { title: "Pizzeria Napoli – Viborg", url: "https://napoli.dk/" }] }),
    side: async (u) => ({ text: /napoli/.test(u) ? "Pizzeria Napoli, Viborg. Tlf. 86 55 44 33" : "Tlf. 11 11 11 11" }) };
  const r = await R.forbered(O, { api, sagt: SAGT, friskt: true }, net([])); assert.match(r.text, /på 86554433/); R.nulstil();
});

test("intet nummer, forkert sted og overtakseret nummer: Jarvis spørger i stedet for at gætte", async () => {
  assert.match((await R.forbered(O, {}, net([]))).text, /kunne ikke finde et telefonnummer/);
  assert.match((await R.forbered(O, {}, net([{ ...steder[0], name: "Napoli Biler" , address: { postcode: "2100" } }]))).text, /kunne ikke finde/);
  assert.match((await R.forbered({ ...O, nummer: "90 12 34 56" }, {}, net())).text, /overtakseret/);
  assert.match((await R.forbered({ slags: "frisør", opgave: O.opgave }, {}, net())).text, /Hvilken by/);
});

test("er Bland ikke forbundet, får man nummeret og kan ringe selv", async () => {
  svar = "Forbind Bland først";
  const r = await R.forbered(O, {}, net());
  assert.equal(r.ok, false); assert.match(r.html, /tel:\+4586112233/); assert.equal(await R.besked("ja"), null);
});

test("knapper: gammel eller brugt knap ringer ikke", async () => {
  const r = await R.forbered(O, {}, net()), k = r.html.match(/data-ring="(ja:[^"]+)"/)[1];
  await R.knap(k); const igen = await R.knap(k);
  assert.equal(igen.ok, false); assert.equal(ringet(), 1);
});

test("almindelige sætninger får opkaldsværktøjet med", () => {
  for (const t of ["Bestil en pizza til mig", "Book en tid hos frisøren på fredag", "Ring til tandlægen og flyt min tid", "Bestil noget mad", "Bestil bord til fire i aften", "Afbestil min tid på værkstedet"]) {
    assert.ok(needsActions(t), t); assert.match(controlHelpFor(t), /"tool":"phone_call"/, t);
  }
  assert.ok(isAuto({ tool: "phone_call" }));   // forbereder kun – selve opkaldet kræver ja
});
