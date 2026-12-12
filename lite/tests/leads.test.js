import { test } from "node:test";
import assert from "node:assert/strict";
import { state } from "../core.js";
import { runControl, controlHelpFor } from "../chat-actions.js";
import { needsActions } from "../budget.js";
import { scoreLead, trimWords, wordCount, parseNames, mergeLeads, findLead, canMail, followUps, stats, draftPrompt, parseDraft, MAX_ORD } from "../leads.js";

const firma = (o = {}) => ({ navn: "Viborg Tømrer ApS", cvr: 12345678, adresse: "Håndværkervej 1, 8800 Viborg", branche: "Tømrer- og bygningssnedkervirksomhed", ansatte: "5-9", telefon: "86000000", email: "info@viborgtomrer.dk", startdato: "01/03 - 2015", status: "aktiv", ...o });

test("score: branche, område, kontakt og størrelse tæller – ophørt giver 0, og reklamebeskyttelse nævnes", () => {
  const p = { branche: "tømrer", omraade: "Viborg", tilbud: "hjemmesider til håndværkere" };
  const s = scoreLead({ ...firma(), status_cvr: "aktiv" }, p);
  assert.ok(s.score >= 8, String(s.score)); assert.ok(s.why.some((w) => /Branchen passer/.test(w)) && s.why.some((w) => /dit område/.test(w)));
  assert.ok(scoreLead({ navn: "Frisør Hansen", branche: "Frisørsaloner", adresse: "Aarhus" }, p).score <= 2);
  assert.equal(scoreLead({ ...firma(), status_cvr: "ophørt" }, p).score, 0);
  assert.ok(scoreLead({ ...firma(), reklamebeskyttet: true }, p).why.some((w) => /Reklamebeskyttet/.test(w)));
  assert.ok(scoreLead(firma(), { omraade: "8800" }).why.some((w) => /dit område/.test(w)));
});

test("udkast holdes under 75 ord og klippes ved en sætning", () => {
  const lang = Array.from({ length: 30 }, (_, i) => `Dette er sætning nummer ${i}.`).join(" ");
  const t = trimWords(lang);
  assert.ok(wordCount(t) <= MAX_ORD); assert.ok(t.endsWith("."));
  assert.equal(trimWords("Hej med dig"), "Hej med dig");
  const d = parseDraft('```json\n{"emne":"Hjemmeside til jer","tekst":"Hej\\n\\nJeg så I laver tage i Viborg. Må jeg sende to eksempler?\\n\\nRené"}\n```');
  assert.equal(d.subject, "Hjemmeside til jer"); assert.match(d.text, /René$/);
  assert.match(parseDraft("Bare tekst uden JSON").text, /Bare tekst/);
});

test("firmanavne: fra AI-JSON, ellers fra titler – portaler og lister sorteres fra", () => {
  assert.deepEqual(parseNames('{"firmaer":["A ApS",{"navn":"B A/S"},"A ApS",""]}'), ["A ApS", "B A/S"]);
  assert.deepEqual(parseNames("vrøvl", [{ title: "Viborg Tømrer ApS | Tømrer i Viborg" }, { title: "De 10 bedste tømrere i Viborg" }, { title: "Trustpilot – anmeldelser" }, { title: "Hansen Byg – kontakt" }]), ["Viborg Tømrer ApS", "Hansen Byg"]);
});

test("liste: ingen dubletter, opslag på navn/CVR, opfølgning efter 5 dage og svarprocent", () => {
  let { list, added } = mergeLeads([], [firma(), firma({ navn: "viborg tømrer aps", cvr: 999 }), firma({ navn: "Andet", cvr: 12345678 }), firma({ navn: "Hansen Byg", cvr: 2 })]);
  assert.equal(added, 2); assert.equal(findLead(list, "hansen").cvr, 2); assert.equal(findLead(list, "12345678").navn, "Viborg Tømrer ApS"); assert.equal(findLead(list, "findes ikke"), null);
  list[0].status = "sendt"; list[0].sendt = "2026-12-01"; list[1].status = "svar"; list[1].sendt = "2026-12-01";
  assert.deepEqual(followUps(list, "2026-12-07").map((l) => l.navn), ["Viborg Tømrer ApS"]);
  assert.equal(followUps(list, "2026-12-03").length, 0);
  const st = stats(list); assert.equal(st.sendt_i_alt, 2); assert.equal(st.svar_pct, 50);
});

test("mail må kun sendes, når der er mail, udkast og ingen reklamebeskyttelse", () => {
  const u = { udkast: { text: "Hej" } };
  assert.equal(canMail({ ...firma(), ...u }).ok, true);
  assert.match(canMail({ ...firma(), ...u, reklamebeskyttet: true }).grund, /reklamebeskyttet/);
  assert.match(canMail({ ...firma(), ...u, email: "" }).grund, /ingen mail/);
  assert.match(canMail(firma()).grund, /ikke noget udkast/);
  assert.match(canMail({ ...firma(), ...u, status: "nej" }).grund, /nej tak/);
  assert.equal(canMail(null).ok, false);
});

test("prompten forbyder opdigtede fakta og bruger brugerens stil", () => {
  const m = draftPrompt(firma(), { tilbud: "hjemmesider" }, { examples: ["Hej du, lige et hurtigt spørgsmål"], name: "René" });
  assert.match(m[0].content, /opfind ALDRIG/); assert.match(m[0].content, /Højst 75 ord/); assert.match(m[0].content, /lige et hurtigt spørgsmål/);
  assert.match(m[1].content, /René/); assert.match(m[1].content, /Viborg Tømrer ApS/);
});

test("fra chatten: find → udkast → send kræver ja → status; beskyttede firmaer kan ikke få mail", async () => {
  state.settings.leads = undefined; state.settings.userName = "René"; state.settings.replyExamples = [];
  const cvr = { "viborg tømrer aps": firma(), "hansen byg": firma({ navn: "Hansen Byg", cvr: 2, email: "h@hansenbyg.dk", reklamebeskyttet: true }), "lukket a/s": firma({ navn: "Lukket A/S", cvr: 3, status: "ophørt" }) };
  const sent = [], gen = [];
  let ja = false;
  const deps = { isConnected: () => true, confirm: () => ja,
    research: { cvr: async (q) => { const c = cvr[q.toLowerCase()]; if (!c) throw new Error("ikke fundet"); return c; } },
    generate: async (msgs) => { gen.push(msgs); return /Uddrag navnene/.test(msgs[0].content) ? '{"firmaer":["Viborg Tømrer ApS","Hansen Byg","Lukket A/S","Findes Ikke ApS"]}' : '{"emne":"Ny hjemmeside","tekst":"Hej\\n\\nJeg kan se, I er tømrere i Viborg. Må jeg sende to eksempler på sider, jeg har lavet?\\n\\nRené"}'; },
    api: { search: async () => ({ answer: "Tømrere i Viborg …", sources: [{ title: "x" }] }), mail: { send: async (m) => sent.push(m) } } };
  const f = await runControl({ tool: "lead_find", branche: "tømrer", omraade: "Viborg" }, deps);
  assert.ok(f.ok, f.text); assert.equal(state.settings.leads.list.length, 2);                    // ophørt og ukendt er ikke med
  assert.match(f.text, /1 er reklamebeskyttede/); assert.match(f.html, /Reklamebeskyttet/);
  assert.equal((await runControl({ tool: "lead_draft", lead: "viborg" }, deps)).ok, false);       // mangler "hvad sælger du"
  const d = await runControl({ tool: "lead_draft", lead: "viborg", tilbud: "hjemmesider til håndværkere" }, deps);
  assert.ok(d.ok, d.text); assert.match(d.text, /Intet er sendt/); assert.equal(findLead(state.settings.leads.list, "viborg").status, "udkast");
  assert.equal((await runControl({ tool: "lead_draft", lead: "hansen" }, deps)).ok, false);       // beskyttet → intet udkast
  assert.equal((await runControl({ tool: "lead_send", lead: "viborg" }, deps)).text, "Ikke sendt"); assert.equal(sent.length, 0);
  ja = true;
  const s = await runControl({ tool: "lead_send", lead: "viborg" }, deps);
  assert.ok(s.ok, s.text); assert.equal(sent.length, 1); assert.deepEqual(sent[0].to, ["info@viborgtomrer.dk"]); assert.equal(sent[0].subject, "Ny hjemmeside");
  assert.equal((await runControl({ tool: "lead_send", lead: "hansen" }, deps)).ok, false); assert.equal(sent.length, 1);
  assert.match((await runControl({ tool: "lead_status", lead: "viborg", status: "møde", note: "tirsdag kl. 10" }, deps)).text, /Møde aftalt – tirsdag/);
  assert.match((await runControl({ tool: "lead_list" }, deps)).text, /2 leads/);
  assert.match((await runControl({ tool: "lead_status", lead: "hansen", slet: true }, deps)).text, /fjernet/);
});

test("chatten får lead-værktøjerne ved de rigtige ord, og send kræver Udfør", async () => {
  for (const t of ["find kunder til mit firma", "vis mine leads", "skriv en salgsmail til Hansen Byg", "hvem skal jeg følge op på"]) { assert.ok(needsActions(t), t); assert.match(controlHelpFor(t), /lead_find/, t); }
  assert.doesNotMatch(controlHelpFor("hvordan bliver vejret"), /lead_find/);
  const { ACTIONS } = await import("../chat-actions.js");
  assert.equal(ACTIONS.lead_send.auto, false); assert.equal(ACTIONS.mail_send.auto, false);
});

test("uden hovedkonto bliver mail til en kladde i Gmail – chatten siger det i stedet for 'sendt'", async () => {
  const deps = { isConnected: () => true, confirm: () => true,
    api: { mail: { send: async () => ({ ok: true, draft: true, url: "https://mail.google.com/mail/#drafts/d1", subject: "Sv: Tilbud" }) } } };
  const r = await runControl({ tool: "mail_send", to: "kunde@x.dk", text: "Tak for tilbuddet", reply_to_uid: "gmail-1|t9" }, deps);
  assert.ok(r.ok, r.text); assert.match(r.text, /kladde i Gmail/); assert.match(r.text, /drafts\/d1/); assert.doesNotMatch(r.text, /er sendt/);
  const s = await runControl({ tool: "mail_send", to: "kunde@x.dk", text: "Hej" }, { ...deps, api: { mail: { send: async () => ({ ok: true, draft: false }) } } });
  assert.equal(s.text, "Mailen er sendt");
});
