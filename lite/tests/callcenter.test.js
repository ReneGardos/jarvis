import { test } from "node:test";
import assert from "node:assert/strict";
import { state } from "../core.js";
import { runControl } from "../chat-actions.js";
import * as C from "../callcenter.js";
import { fraSide, mergeLeads, parseRank, sammeFirma, scoreLead } from "../leads.js";
import { osmTags, udvid } from "../osm.js";
import { COLLECTIONS, combineLeadprofil } from "../sync.js";
import { waitingItems } from "../waiting.js";

const NU = new Date(2026, 11, 25, 9, 30);   // fredag
const f = (o = {}) => ({ id: o.navn || "a", navn: "Holm Tandklinik ApS", telefon: "86 11 22 33", status: "ny", score: 6, ...o });

test("ringelisten: beskyttede, nej tak og uden nummer er aldrig med; aftalte opringninger kommer først", () => {
  const l = [f({ navn: "lav", score: 3 }), f({ navn: "høj", score: 9 }), f({ navn: "beskyttet", reklamebeskyttet: true }), f({ navn: "nej", status: "nej" }), f({ navn: "uden", telefon: "" }),
    f({ navn: "aldrig", ring_aldrig: true }), f({ navn: "aftalt", score: 1, ring_igen: "2026-12-25T09:00" }), f({ navn: "senere", ring_igen: "2026-12-28T10:00" }), f({ navn: "møde", status: "moede" })];
  assert.deepEqual(C.koe(l, NU).map((x) => x.navn), ["aftalt", "høj", "lav"]);
  assert.match(C.maaRinge(f({ ikke_i_cvr: true })).tjek, /reklamebeskyttede/);
});

test("udfald: intet svar prøves næste hverdag på et andet tidspunkt og stopper efter fire; nej og aldrig fjerner firmaet", () => {
  const l = f();
  C.noter(l, "ikke_hjemme", { now: NU });
  assert.equal(l.ring_igen, "2026-12-28T14:00");                       // fredag formiddag → mandag eftermiddag
  assert.equal(C.koe([l], NU).length, 0);
  for (let i = 0; i < 3; i++) C.noter(l, "ikke_hjemme", { now: NU });
  assert.equal(l.ring_igen, undefined); assert.equal(C.koe([l], NU).length, 0);
  const n = C.noter(f(), "aldrig", { now: NU }); assert.equal(C.maaRinge(n).ok, false);
  const i = C.noter(f(), "interesseret", { now: NU, note: "Vil have pris på vinduer", igen: "2026-12-29T11:00" });
  assert.equal(i.status, "svar"); assert.equal(i.ring_igen, "2026-12-29T11:00"); assert.equal(i.note, "Vil have pris på vinduer");
  assert.throws(() => C.noter(f(), "vrøvl"));
  assert.deepEqual(C.tal([l, i], NU).idag, { ringet: 5, fat_i: 1, moeder: 0 });
});

test("AI-stemmen må kun ringe med noteret samtykke", () => {
  assert.equal(C.aiMaaRinge(f()), false); assert.equal(C.aiMaaRinge(f({ samtykke: "ja" })), false);
  assert.equal(C.aiMaaRinge(f({ samtykke: "20/12: sagde ja i telefonen" })), true);
  assert.equal(C.aiMaaRinge(f({ samtykke: "20/12: sagde ja i telefonen", reklamebeskyttet: true })), false);
});

test("bordbestilling: alt er med, og Jarvis siger ikke ja til en anden tid uden lov", () => {
  const b = { type: "bord", nummer: "86 12 34 56", sted: "Restaurant Latin", dato: "2026-12-31", tid: "18:30", antal: "4", navn: "René" };
  assert.deepEqual(C.mangler(b), []); assert.deepEqual(C.mangler({ type: "bord", nummer: "12" }), ["telefonnummer", "dato", "klokkeslæt", "antal personer", "navn"]);
  const t = C.opgave(b);
  assert.match(t, /4 personer torsdag den 31\. december 2026 kl\. 18:30 i navnet René/); assert.match(t, /sig ikke ja til en anden tid/); assert.match(t, /kortoplysninger/);
  assert.match(C.opgave({ ...b, spil: 30 }), /højst 30 minutter/);
  assert.deepEqual(C.viderestil("+45 22 33 44 55"), { ubesvaret: "**004*+4522334455#", fra: "##004#", tjek: "*#004#" }); assert.equal(C.viderestil(""), null);
});

test("manus: AI-svaret renses, og der er altid et at falde tilbage på", () => {
  assert.equal(C.parseManus("vrøvl"), null); assert.equal(C.parseManus('{"spoergsmaal":[]}'), null);
  const m = C.parseManus('{"aabning":"Hej","spoergsmaal":["a","b","c","d"],"indvendinger":[{"de":"x"},{"de":"y","dig":"z"}]}');
  assert.equal(m.spoergsmaal.length, 3); assert.deepEqual(m.indvendinger, [{ de: "y", dig: "z" }]);
  assert.match(C.fastManus(f(), "vinduespolering", "René").aabning, /vinduespolering/);
});

test("CVR-svaret skal være det samme firma", () => {
  const c = (navn, adresse = "Gade 1, 8800 Viborg") => ({ navn, adresse });
  assert.ok(sammeFirma("Holm Tandklinik", c("HOLM TANDKLINIK ApS"), "Gade 1, 8800 Viborg"));
  assert.ok(!sammeFirma("Holm Tandklinik", c("Holm Transport A/S"), "8800 Viborg"));
  assert.ok(!sammeFirma("Café Smag", c("Café Smag", "Torvet 2, 2100 København Ø"), "8800 Viborg"));   // samme navn, anden landsdel
  assert.ok(!sammeFirma("Fitness World Viborg", c("Fitness ApS"), ""));
  assert.ok(sammeFirma("12345678", c("Hvad Som Helst")));
});

test("score: det, du sælger, giver ikke point; AI-vurderingen vejer mest; beskyttede ligger i bund", () => {
  assert.ok(!scoreLead({ navn: "Ren Rengøring", branche: "Rengøring" }, { tilbud: "rengøring", branche: "tandlæge" }).why.some((w) => /Branchen/.test(w)));
  assert.ok(scoreLead(f({ fit: 9 }), {}).score > scoreLead(f({ fit: 1 }), {}).score);
  assert.ok(scoreLead(f({ fit: 10, reklamebeskyttet: true }), {}).score <= 2);
  assert.deepEqual(parseRank('{"firmaer":[{"nr":1,"fit":12,"krog":"k"},{"nr":9,"fit":5},{"nr":2}]}', 2), [{ i: 0, fit: 10, hvorfor: "", krog: "k" }]);
});

test("hjemmesiden giver telefon, og kortet kan søge på flere slags firmaer i større omkreds", () => {
  assert.equal(fraSide("Kontakt os. Tlf.: +45 86 11 22 33. CVR 12345678").telefon, "86112233"); assert.equal(fraSide("CVR 12345678").telefon, "");
  assert.ok(osmTags("tandlæger, frisører og revisorer").length >= 4); assert.deepEqual(osmTags("rumraketter"), []);
  const [s, , n] = udvid([56, 9, 56.1, 9.2], 11.12); assert.ok(Math.abs(s - 55.9) < 1e-6 && Math.abs(n - 56.2) < 1e-6);
});

test("find: forkert CVR-svar bruges ikke, hjemmesiden læses, og et fjernet firma kommer ikke igen", async () => {
  state.settings.leads = undefined;
  const deps = { isConnected: () => true, confirm: () => true,
    places: async () => ({ places: [{ navn: "Holm Tandklinik", adresse: "Gade 1, 8800 Viborg", web: "https://holm.dk/", telefon: "", email: "" }, { navn: "Bo Tand", adresse: "Vej 2, 8800 Viborg", telefon: "86000000" }] }),
    research: { cvr: async (q) => (/Holm/.test(q) ? { navn: "Holm Tandklinik ApS", cvr: 11, adresse: "Gade 1, 8800 Viborg", branche: "Tandlæge" } : { navn: "Bo Transport", cvr: 22, telefon: "99999999", reklamebeskyttet: true }) },
    generate: async (m) => `{"firmaer":[{"nr":${m[1].content.match(/(\d)\. Holm/)[1]},"fit":9,"hvorfor":"Klinik med venteværelse","krog":"Jeg kan se, I har klinik i Viborg."}]}`,
    api: { side: async () => ({ text: "Velkommen. Telefon 86 11 22 33", emails: ["info@holm.dk"] }), search: async () => ({}) } };
  const r = await runControl({ tool: "lead_find", branche: "tandlæge", omraade: "Viborg", tilbud: "rengøring" }, deps);
  assert.ok(r.ok, r.text);
  const L = state.settings.leads, h = L.list.find((x) => /Holm/.test(x.navn)), b = L.list.find((x) => x.navn === "Bo Tand");
  assert.equal(h.telefon, "86112233"); assert.equal(h.email, "info@holm.dk"); assert.equal(h.krog, "Jeg kan se, I har klinik i Viborg.");
  assert.equal(b.telefon, "86000000"); assert.equal(b.ikke_i_cvr, true); assert.ok(!b.reklamebeskyttet);
  await runControl({ tool: "lead_status", lead: "Holm", slet: true }, deps);
  const r2 = await runControl({ tool: "lead_find", branche: "tandlæge", omraade: "Viborg" }, deps);
  assert.equal(r2.ok, false); assert.match(r2.text, /allerede på listen eller har fjernet/); assert.equal(L.list.length, 1);
  assert.equal(mergeLeads([], [{ navn: "X" }], ["x"]).added, 0);
});

test("synk: ringelisten følger med til de andre enheder, og fjernede firmaer lægges sammen", () => {
  const s = { settings: { leads: { list: [f()], profil: { tilbud: "rengøring" }, afvist: ["11"], jagter: [] } } }, t = { settings: {} };
  for (const k of ["leads", "leadprofil"]) COLLECTIONS[k].set(t, COLLECTIONS[k].get(s));
  assert.deepEqual(t.settings.leads, s.settings.leads);
  assert.deepEqual(combineLeadprofil({ afvist: ["1"] }, { afvist: ["2"], tilbud: "x" }), { afvist: ["1", "2"], tilbud: "x" });
});

test("venter på dig: aftalt opringning i dag", () => {
  const w = waitingItems({ leads: { list: [f({ ring_igen: "2026-12-25T14:00" })] } }, new Date("2026-12-25T10:00:00Z"));
  assert.match(w[0].titel, /Ring til Holm/);
});
