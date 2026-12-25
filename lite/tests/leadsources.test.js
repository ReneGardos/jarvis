import { test } from "node:test";
import assert from "node:assert/strict";
import { state } from "../core.js";
import { runControl } from "../chat-actions.js";
import * as S from "../leadsources.js";
import * as L from "../leads.js";
import { maaRinge } from "../callcenter.js";

const firma = (i, o = {}) => ({ navn: `Klinik ${i} ApS`, cvr: 1000 + i, adresse: "Gade 1, 8800 Viborg", branche: "Tandlægepraksis", telefon: "861122" + String(i).padStart(2, "0"), email: "", web: "", ansatte: "5-9", startdato: "2015-01-01", reklamebeskyttet: false, ...o });
const deps = (o = {}) => { const log = { cvr: [], sig: [], api: 0, soeg: 0 }; return { log, isConnected: () => true, confirm: () => true, sig: (t) => log.sig.push(t), vent: async () => {}, postnumre: async () => [[8800, 8800]], places: async () => ({ places: [] }),
  research: { cvr: async () => { log.api++; throw new Error("x"); } }, generate: async () => '{"firmaer":[]}',
  api: { search: async () => { log.soeg++; return { sources: [{ title: "Klinik søger assistent | Job" }] }; }, side: async () => ({ text: "", emails: [] }), post: async (p, b) => { if (!/cvr$/.test(p)) throw new Error("nede"); log.cvr.push(b); return { sat_op: true, firmaer: Array.from({ length: 60 }, (_, i) => firma(i)) }; } }, ...o }; };

test("område: postnummer, interval og landsdel – uden opslag", () => {
  assert.deepEqual(S.postnumreAf("8800 Viborg"), [[8800, 8800]]); assert.deepEqual(S.postnumreAf("8000-8270"), [[8000, 8270]]);
  assert.deepEqual(S.postnumreAf("hele landet"), [[1000, 9990]]); assert.ok(S.postnumreAf("Midtjylland").some(([a, b]) => a <= 8800 && b >= 8800)); assert.deepEqual(S.postnumreAf("Viborg"), []);
});

test("by + omkreds slås op; er adressetjenesten nede, bruges byens eget postnummer", async () => {
  const f = (ok) => async (u) => (/nominatim/.test(u) ? { json: async () => [{ lat: "56.4", lon: "9.4", address: { postcode: "8800" } }] } : { ok, json: async () => [{ nr: "8800" }, { nr: "8840" }] });
  assert.deepEqual(await S.postnumre("Viborg", 10, f(true)), [[8800, 8800], [8840, 8840]]); assert.deepEqual(await S.postnumre("Viborg", 10, f(false)), [[8800, 8800]]);
  assert.deepEqual(await S.postnumre("Viborg", 10, async () => { throw new Error("nede"); }), []);
});

test("CVR og kort slås sammen: ét firma, huller fyldes ud, forskellige CVR-numre holdes adskilt", () => {
  const u = S.saml([firma(1), firma(2, { navn: "Klinik 1 ApS" })], [{ navn: "Klinik 1", web: "https://k1.dk", telefon: "" }, { navn: "Ny", telefon: "+45 86 11 22 02" }]);
  assert.equal(u.length, 2); assert.equal(u[0].web, "https://k1.dk"); assert.equal(u[0].telefon, "86112201");
});

test("find 50: hentes direkte fra CVR uden enkeltopslag, og næste søgning giver kun nye", async () => {
  state.settings.leads = undefined; const d = deps();
  const r = await runControl({ tool: "lead_find", branche: "tandlæger", omraade: "Viborg", antal: 50, max_ansatte: 9 }, d);
  assert.ok(r.ok, r.text); assert.equal(state.settings.leads.list.length, 50); assert.equal(d.log.api, 0); assert.equal(d.log.soeg, 0); assert.match(r.text, /direkte fra CVR/);
  assert.deepEqual(d.log.cvr[0].postnumre, [[8800, 8800]]); assert.equal(d.log.cvr[0].max_ansatte, 9);
  await runControl({ tool: "lead_find", branche: "tandlæger", omraade: "Viborg", antal: 50 }, d); assert.equal(state.settings.leads.list.length, 60);
});

test("uden CVR-login: ansatte og nystartede siger, hvad der mangler; overskrifter fra jobopslag bliver ikke til firmaer", async () => {
  state.settings.leads = undefined; const d = deps(); d.api.post = async () => ({ sat_op: false, firmaer: [] });
  assert.match((await runControl({ tool: "lead_find", branche: "tandlæger", omraade: "Viborg", nye_dage: 30 }, d)).text, /Loginnet til CVR mangler/);
  const r = await runControl({ tool: "lead_find", branche: "tandlæger", omraade: "Viborg" }, d); assert.equal(r.ok, false); assert.equal(state.settings.leads.list.length, 0);
});

test("det åbne CVR-opslags loft: resten kommer med som utjekkede i stedet for at gå tabt", async () => {
  state.settings.leads = undefined; let n = 0;
  const d = deps({ places: async () => ({ places: Array.from({ length: 12 }, (_, i) => ({ navn: `Sted ${"abcdefghijkl"[i]}${i}`, telefon: `8600000${i % 10}${i}`.slice(0, 8), adresse: "8800 Viborg" })) }), research: { cvr: async () => { n++; throw new Error("QUOTA_EXCEEDED"); } } });
  d.api.post = async () => ({ sat_op: false, firmaer: [] });
  const r = await runControl({ tool: "lead_find", branche: "tandlæger", omraade: "Viborg", antal: 10 }, d);
  assert.ok(r.ok, r.text); assert.ok(n <= 3); assert.ok(state.settings.leads.list.length >= 8 && state.settings.leads.list.every((l) => l.ikke_i_cvr));
});

test("daglig søgning: kører højst én gang i døgnet, siger til om nye og kan stoppes", async () => {
  state.settings.leads = undefined; const d = deps();
  await runControl({ tool: "lead_find", branche: "tandlæger", omraade: "Viborg", antal: 5, dagligt: true }, d);
  assert.equal(L.jagter().length, 1); assert.equal(await L.koerJagter(d), 0);
  const nye = await L.koerJagter(d, Date.now() + 21 * 3600_000); assert.equal(nye, 5); assert.match(d.log.sig[0], /fandt 5 nye firmaer/); assert.equal(state.settings.leads.list.length, 10);
  assert.match((await runControl({ tool: "lead_hunt" }, d)).text, /tandlæger i Viborg/); assert.match((await runControl({ tool: "lead_hunt", stop: "tandlæger" }, d)).text, /Stoppet/); assert.equal(L.jagter().length, 0);
});

test("liste, filtre og CSV – uden formler, der kan køre i Excel", () => {
  const l = [firma(1, { status: "ny", score: 3 }), firma(2, { status: "svar", score: 9, note: "=HYPERLINK(1)" }), firma(3, { status: "ny", reklamebeskyttet: true })];
  assert.deepEqual(S.filtrer(l, { filter: "ring" }, maaRinge).map((x) => x.cvr), [1002, 1001]); assert.deepEqual(S.filtrer(l, { filter: "ikke" }, maaRinge).map((x) => x.cvr), [1003]); assert.equal(S.filtrer(l, { q: "klinik 2" }).length, 1);
  const c = S.csv(l, L.STATUS_TXT); assert.ok(c.startsWith("\ufeffFirma;Score")); assert.match(c, /;'=HYPERLINK/); assert.match(c, /Har svaret/);
});

test("listen fyldes aldrig med urørte på bekostning af dem, du arbejder med", () => {
  const l = [firma(0, { status: "svar", score: 0 }), ...Array.from({ length: 1005 }, (_, i) => firma(i + 1, { status: "ny", score: i % 10 }))];
  const p = L.plads(l); assert.equal(p.length, L.MAKS); assert.equal(p[0].status, "svar");
});
