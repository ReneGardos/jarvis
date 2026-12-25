import { test } from "node:test";
import assert from "node:assert/strict";
import { state } from "../core.js";
import { runControl, controlHelpFor } from "../chat-actions.js";
import { needsActions } from "../budget.js";
import * as K from "../leadcheck.js";
import { draftPrompt } from "../leads.js";
import { manusPrompt } from "../callcenter.js";

const SIDE = { url: "https://holm.dk/", score: 48, titel: "Holm", ms: 2400, emails: ["info@holm.dk"], mangler: [{ key: "viewport" }, { key: "speed" }],
  teknik: { cms: "WordPress", copyright: 2016, ring_link: false, formular: false, booking: false, maaling: true, gammel_teknik: [] },
  sider: [{ slags: "forside", url: "https://holm.dk/", tekst: "Velkommen til Holm Tandklinik i Viborg. Vi har seks behandlingsrum og åbent mandag til fredag 8-16." }, { slags: "kontakt", url: "https://holm.dk/kontakt", tekst: "Telefon 86 11 22 33. Klinikchef Mette Holm." }], billede: "data:image/png;base64,AA" };
const SVAR = (x = {}) => JSON.stringify({ fit: 8, hvorfor: "Seks behandlingsrum", behov: "De har mange rum, der skal gøres rent hver dag.", person: "Mette Holm, klinikchef", tilbyd: "Prøverengøring", krog: "Jeg kan se, I har seks behandlingsrum.", ukendt: ["Hvem gør rent i dag?"],
  fund: [{ tekst: "Seks behandlingsrum", kilde: 1, citat: "seks behandlingsrum" }, { tekst: "Har 40 ansatte", kilde: 1, citat: "vi er 40 ansatte" }, { tekst: "Uden citat", kilde: 1 }], ...x });
const lead = (o = {}) => ({ id: o.navn || "h", navn: "Holm Tandklinik ApS", adresse: "Gade 1, 8800 Viborg", web: "https://holm.dk", status: "ny", score: 5, telefon: "", ...o });

test("det, du sælger, bestemmer, hvad der undersøges", () => {
  for (const [t, s] of [["Hjemmesider til små firmaer", "web"], ["webshop og SEO", "web"], ["Erhvervsrengøring og vinduespolering", "rengoering"], ["tømrerarbejde", "haandvaerk"], ["kaffeautomater", "andet"]]) assert.equal(K.slagsAf(t), s, t);
});

test("hjemmesiden findes ud fra mail eller søgning – aldrig en portal eller et andet firma", () => {
  assert.equal(K.findSide(lead({ web: "", email: "a@holm.dk" })), "https://holm.dk"); assert.equal(K.findSide(lead({ web: "", email: "holm@gmail.com" })), "");
  const k = [{ url: "https://www.krak.dk/holm-tandklinik" }, { url: "https://www.facebook.com/holmtandklinik" }, { url: "https://holmbiler.dk/" }, { url: "https://www.holm-tandklinik.dk/om" }];
  assert.equal(K.findSide(lead({ web: "" }), k), "https://www.holm-tandklinik.dk"); assert.equal(K.findSide(lead({ web: "" }), k.slice(0, 3)), "");
});

test("målinger bliver til klart sprog, det vigtigste først", () => {
  const m = K.maalt(SIDE, 2026).map((x) => x.tekst);
  assert.equal(m[0], "Siden er ikke lavet til mobil"); assert.ok(m.some((x) => /2016/.test(x)) && m.some((x) => /2,4 sekunder/.test(x)));
  assert.ok(!m.some((x) => /måling af besøgende/.test(x)));
});

test("påstande uden et citat, der står i kilden, smides ud – også opdigtede personer", () => {
  const k = K.kildeliste(SIDE, null), r = K.parseRapport(SVAR(), k);
  assert.deepEqual(r.fund.map((f) => f.tekst), ["Seks behandlingsrum"]); assert.equal(r.fund[0].url, "https://holm.dk/"); assert.equal(r.person, "Mette Holm, klinikchef");
  assert.equal(K.parseRapport(SVAR({ person: "Bo Opdigtet" }), k).person, ""); assert.equal(K.parseRapport("vrøvl", k), null); assert.equal(K.parseRapport('{"fund":[]}', k), null);
});

const deps = (o = {}) => { const log = { post: [], sig: [], gen: [] }; return { log, isConnected: () => true, confirm: () => true, vent: async () => {}, sig: (t) => log.sig.push(t),
  places: async () => ({ places: [{ navn: "Holm Tandklinik", adresse: "Gade 1, 8800 Viborg", web: "https://holm.dk", telefon: "" }, { navn: "Beskyttet Klinik", adresse: "Vej 2, 8800 Viborg", telefon: "86000000" }] }),
  research: { cvr: async (q) => ({ navn: q, cvr: q.length, adresse: "Gade 1, 8800 Viborg", branche: "Tandlæge", reklamebeskyttet: /Besk/.test(q) }) },
  generate: async (m) => { log.gen.push(m); return /undersøger ét dansk firma/.test(m[0].content) ? SVAR() : /webdesigner/.test(m[0].content) ? "Siden ser gammel ud." : '{"firmaer":[]}'; },
  api: { search: async () => ({ sources: [{ title: "Holm Transport søger chauffør", url: "https://job.dk/1", snippet: "Holm Transport i Viborg søger chauffør til kørsel" }] }), side: async () => ({ text: "", emails: [] }), post: async (p, b) => { log.post.push([p, b]); return SIDE; } }, ...o }; };

test("find: firmaerne undersøges af sig selv bagefter, beskyttede springes over, og Jarvis siger til", async () => {
  state.settings.leads = undefined; const d = deps();
  const r = await runControl({ tool: "lead_find", branche: "tandlæge", omraade: "Viborg", tilbud: "erhvervsrengøring" }, d);
  assert.match(r.text, /Nu undersøger jeg dem grundigt/); await K.koerKoe(d, () => {}); await new Promise((x) => setImmediate(x));
  const l = state.settings.leads.list.find((x) => /Holm/.test(x.navn)), b = state.settings.leads.list.find((x) => /Besk/.test(x.navn));
  assert.equal(l.rapport.fit, 8); assert.equal(l.telefon, "86112233"); assert.equal(l.email, "info@holm.dk"); assert.equal(l.undersoeg, undefined); assert.ok(l.score >= 6);
  assert.equal(b.rapport, undefined); assert.equal(b.undersoeg, undefined); assert.equal(d.log.post.length, 1); assert.equal(d.log.post[0][1].billede, false);
  assert.equal(d.log.sig.length, 1); assert.match(d.log.sig[0], /undersøgt 1 firma[\s\S]*Holm Tandklinik/);
  assert.ok(!d.log.gen.filter((m) => /undersøger ét dansk firma/.test(m[0].content)).some((m) => /chauffør/.test(m[1].content)), "et andet firma med lignende navn må ikke være kilde");
  assert.match(draftPrompt(l, { tilbud: "rengøring" })[1].content, /Seks behandlingsrum/); assert.match(manusPrompt(l, "rengøring", "René")[1].content, /Seks behandlingsrum/);
});

test("hjemmesidesalg: siden måles og ses på skærmbillede; ingen hjemmeside er i sig selv et fund", async () => {
  const d = deps(), r = await K.undersoeg(lead(), "hjemmesider", d);
  assert.equal(d.log.post[0][1].billede, true); assert.equal(r.rapport.score, 48); assert.equal(r.rapport.syn, "Siden ser gammel ud."); assert.ok(r.rapport.maalt.length > 3);
  const g = await K.undersoeg(lead(), "hjemmesider", deps({ generate: async () => "" })); assert.equal(g.rapport.fit, 7); assert.equal(g.rapport.hvorfor, "Siden er ikke lavet til mobil");
  const u = await K.undersoeg(lead({ web: "" }), "hjemmesider", deps()); assert.match(u.rapport.maalt[0].tekst, /ingen hjemmeside/);
  const n = await K.undersoeg(lead(), "hjemmesider", deps({ api: { ...deps().api, post: async () => { throw new Error("nede"); } } })); assert.match(n.rapport.maalt[0].tekst, /kunne ikke åbnes \(nede\)/);
});

test("undersøg ét firma eller alle; tre fejl i træk stopper køen, så resten kan fortsætte senere", async () => {
  state.settings.leads = { list: [lead()], profil: {}, afvist: [] };
  assert.match((await runControl({ tool: "lead_research", lead: "Holm" }, deps())).text, /Hvad vil du sælge/);
  const r = await runControl({ tool: "lead_research", lead: "Holm", tilbud: "rengøring" }, deps());
  assert.ok(r.ok, r.text); assert.match(r.html, /Det har jeg fundet/); assert.match(r.html, /https:\/\/holm\.dk\//);
  assert.match((await runControl({ tool: "lead_research", lead: "alle" }, deps())).text, /Alle dine leads er undersøgt/);
  state.settings.leads.list = ["a", "b", "c", "d"].map((x) => lead({ navn: x + x + x + " firma" }));
  K.saetIKoe(state.settings.leads.list.map((l) => l.id)); await K.koerKoe(deps({ generate: async () => "" }), () => {});
  assert.equal(K.venter(), 1); assert.equal(K.iGang(), false);
});

test("teksten fra fremmede sider kan ikke blive til kode i rapporten", () => {
  const h = K.rapportHtml({ rapport: { behov: "<img src=x onerror=1>", fund: [{ tekst: "<b>x</b>", navn: "<i>", url: "https://x.dk/\"onclick=1" }] } });
  assert.ok(!/<img|<b>x|<i>|" ?onclick/.test(h));
});

test("almindelige sætninger når værktøjet", () => {
  for (const t of ["Find ti virksomheder i Viborg, der mangler en ny hjemmeside, og undersøg dem", "Undersøg alle mine leads", "Undersøg firmaet Holm Tandklinik som kunde til rengøring", "Find kunder til min rengøring i Silkeborg"]) {
    assert.ok(needsActions(t), t); assert.match(controlHelpFor(t), /"tool":"lead_research"/, t);
  }
});
