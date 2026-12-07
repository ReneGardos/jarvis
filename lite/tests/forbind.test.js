import { test } from "node:test";
import assert from "node:assert/strict";
import { agenda, buildThreadPrompt, classifyMail, guessMe, identityCards, identityLookups, mailSignals, mergeIdentity, myLines,
  parseThread, parseThreadAnswer, progress, statusCards, statusLine, stepDone, threadFromMac } from "../forbind.js";

const NOW = new Date("2026-12-07T09:30:00+01:00");

test("progress: intet forbundet → 0, næste er Dig", () => {
  const p = progress({ settings: {} });
  assert.equal(p.done, 0); assert.equal(p.total, 8); assert.equal(p.next.id, "dig"); assert.equal(p.complete, false);
});

test("progress: sprunget over flytter 'næste', men tæller ikke som klaret", () => {
  const p = progress({ settings: { forbind: { skipped: { dig: true } } } });
  assert.equal(p.next.id, "mail"); assert.equal(p.done, 0);
});

test("stepDone: hvert trin kræver det rigtige", () => {
  const s = { profile: { navn: "René Nielsen" }, forbind: { identity: { at: 1 }, post: "mail", bank: "regninger" }, replyExamples: ["a", "b", "c"] };
  assert.ok(stepDone("dig", { settings: s }));
  assert.ok(!stepDone("dig", { settings: { profile: { navn: "René" } } }), "navn uden bekræftet opslag er ikke nok");
  assert.ok(!stepDone("post", { settings: s }), "besked på mail kræver forbundet mail");
  assert.ok(stepDone("post", { settings: s, mail: { connected: true } }));
  assert.ok(stepDone("bank", { settings: s }));
  assert.ok(stepDone("beskeder", { settings: s }));
  assert.ok(stepDone("beskeder", { settings: {}, mac: { sms: true } }));
  assert.ok(!stepDone("telefon", { settings: {}, phone: { standalone: true } }), "hjemmeskærm uden notifikationer");
  assert.ok(stepDone("telefon", { settings: {}, phone: { native: true } }));
  assert.ok(stepDone("kalender", { settings: { forbind: { kalender: "jarvis" } } }));
});

test("identityLookups: CVR-nummer går før firmanavn; navn alene kun med for- og efternavn", () => {
  assert.deepEqual(identityLookups({ navn: "A B", cvr: "12 34 56 78", firma: "X" }), [{ kind: "cvr", q: "12345678" }]);
  assert.deepEqual(identityLookups({ navn: "A B", firma: "Success Cleaning", adresse: "Vestergade 1, 8000" }),
    [{ kind: "cvr", q: "Success Cleaning" }, { kind: "adresse", q: "Vestergade 1, 8000" }]);
  assert.deepEqual(identityLookups({ navn: "René Nielsen" }), [{ kind: "cvr", q: "René Nielsen" }]);
  assert.deepEqual(identityLookups({ navn: "René" }), []);
});

test("identityCards + mergeIdentity: kun bekræftede kort, overskriver ikke det brugeren selv skrev", () => {
  const cards = identityCards({ navn: "René Nielsen" }, {
    cvr: { navn: "René Nielsen Rengøring", cvr: 12345678, adresse: "Gade 1, 8000 Aarhus C", branche: "Rengøring", url: "https://x" },
    adresse: { tekst: "Gade 1, 8000 Aarhus C", by: "Aarhus C", postnr: "8000", kommune: "Aarhus", lat: 56.1, lon: 10.2 },
  });
  assert.equal(cards.length, 2);
  assert.equal(cards[0].hint, "Navnet ligner dit");
  const p = mergeIdentity({ firma: "Mit eget navn" }, { navn: "René Nielsen" }, [cards[0], cards[1]]);
  assert.equal(p.navn, "René Nielsen");
  assert.equal(p.firma, "Mit eget navn");
  assert.equal(p.cvr, "12345678");
  assert.equal(p.adresse, "Gade 1, 8000 Aarhus C");
  assert.equal(p.by, "Aarhus C");
  const none = mergeIdentity({}, { navn: "René Nielsen" }, []);
  assert.equal(none.cvr, undefined);
});

test("classifyMail: Digital Post, e-Boks, mit.dk, regning, bank", () => {
  assert.equal(classifyMail({ from: "noreply@digitalpost.dk", subject: "Du har modtaget ny Digital Post" }), "digitalpost");
  assert.equal(classifyMail({ from: "notifikation@e-boks.dk", subject: "Ny post" }), "eboks");
  assert.equal(classifyMail({ from: "noreply@mit.dk", subject: "Du har ny post på mit.dk" }), "mitdk");
  assert.equal(classifyMail({ from: "x@ewii.dk", subject: "Din faktura for november" }), "regning");
  assert.equal(classifyMail({ from_name: "Danske Bank", from: "info@danskebank.dk", subject: "Nyt fra os" }), "bank");
  assert.equal(classifyMail({ from: "ven@gmail.com", subject: "Fredagsbar?" }), "");
  const s = mailSignals([{ from: "noreply@digitalpost.dk", subject: "Du har modtaget ny Digital Post", unread: true }, { subject: "Rykker", unread: false }]);
  assert.equal(s.post.length, 1); assert.equal(s.regning.length, 1); assert.equal(s.unread, 1);
});

test("agenda: kun i dag og i morgen, igangværende markeres, sorteret", () => {
  const a = agenda([
    { title: "I går", start: "2026-12-06T10:00:00+01:00", end: "2026-12-06T11:00:00+01:00" },
    { title: "Kunde", start: "2026-12-07T13:00:00+01:00", end: "2026-12-07T14:00:00+01:00", location: "Aarhus" },
    { title: "Møde nu", start: "2026-12-07T09:00:00+01:00", end: "2026-12-07T10:00:00+01:00" },
    { title: "I morgen", start: "2026-12-08T08:00:00+01:00" },
    { title: "Om tre dage", start: "2026-12-10T08:00:00+01:00" },
  ], NOW);
  assert.deepEqual(a.map((x) => x.title), ["Møde nu", "Kunde", "I morgen"]);
  assert.equal(a[0].now, true); assert.equal(a[2].tomorrow, true);
});

test("statusCards + statusLine: opgaver, regninger, post og mail i én sætning", () => {
  const cards = statusCards({
    now: NOW,
    tasks: [{ title: "Ring til Ole", due: "2026-12-07T08:00:00+01:00" }, { title: "Tilbud", due: "2026-12-07T16:00:00+01:00" }, { title: "Færdig", done: true }],
    bills: [{ kreditor: "EWII", beloeb: 500, forfald: "2026-12-01" }, { kreditor: "TDC", beloeb: 299, forfald: "2026-12-10" }, { kreditor: "Gl.", status: "betalt" }],
    mail: { connected: true, list: [{ from: "noreply@digitalpost.dk", subject: "Du har modtaget ny Digital Post", unread: true }] },
    events: [{ title: "Kunde", start: "2026-12-07T13:00:00+01:00", end: "2026-12-07T14:00:00+01:00" }],
  });
  const by = Object.fromEntries(cards.map((c) => [c.id, c]));
  assert.equal(by.opgaver.value, 2); assert.equal(by.opgaver.tone, "warn");
  assert.equal(by.regninger.value, 2); assert.match(by.regninger.items[0], /Forfalden: EWII/);
  assert.equal(by.post.value, 1); assert.equal(by.kalender.value, 1);
  assert.equal(statusLine(cards), "Du har 1 aftale i dag, 2 opgaver, 1 ny Digital Post, forfaldne regninger og 1 ulæste mails.");
});

test("statusCards: mail ikke forbundet → slået fra; mail på vej → '…' (null)", () => {
  assert.equal(statusCards({ now: NOW }).find((c) => c.id === "mail").off, true);
  assert.equal(statusCards({ now: NOW, mail: { connected: true, list: null } }).find((c) => c.id === "mail").value, null);
  assert.equal(statusLine(statusCards({ now: NOW })), "Alt er roligt – intet der kræver dig lige nu.");
});

test("parseThread: almindelig, WhatsApp iOS/Android og linjer der fortsætter", () => {
  const t = parseThread("Anne: Hej! Kan du torsdag?\nog fredag?\nMig: Ja, efter 14\nAnne: Super");
  assert.deepEqual(t.people, ["Anne", "Mig"]);
  assert.equal(t.msgs[0].text, "Hej! Kan du torsdag?\nog fredag?");
  const w = parseThread("[07.12.26 10:14:02] Ole Hansen: Tilbuddet ser fint ud\n[07.12.26 10:15:10] René: Tak! <billede udeladt>\n[07.12.26 10:16:00] René: Billede udeladt");
  assert.deepEqual(w.people, ["René", "Ole Hansen"]);
  assert.equal(w.msgs.length, 2, "medie-pladsholdere fjernes");
  const a = parseThread("07/12/2026, 10:14 - Ole: Hej\n07/12/2026, 10:15 - Mig: Hej Ole");
  assert.deepEqual(a.msgs.map((m) => m.who), ["Ole", "Mig"]);
  assert.equal(parseThread("se https://x.dk: link").msgs[0].who, "", "URL er ikke en afsender");
});

test("guessMe + myLines + threadFromMac", () => {
  assert.equal(guessMe(["Anne", "Mig"], ""), "Mig");
  assert.equal(guessMe(["Ole Hansen", "René N"], "René Nielsen"), "René N");
  assert.equal(guessMe(["Ole", "Anne"], "René"), "");
  const t = threadFromMac([{ text: "Svar", from_me: true, at: "2026-12-07 10:02" }, { text: "Spørgsmål", from_me: false, contact: "+4511", at: "2026-12-07 10:01" }], "Ole");
  assert.deepEqual(t.msgs, [{ who: "Ole", text: "Spørgsmål" }, { who: "Mig", text: "Svar" }]);
  assert.deepEqual(myLines(t, "Mig"), ["Svar"]);
});

test("buildThreadPrompt: MIG-markering, stil fra egne beskeder, lange samtaler forkortes", () => {
  const msgs = Array.from({ length: 60 }, (_, i) => ({ who: i % 2 ? "Mig" : "Ole", text: `besked ${i}` }));
  const [sys, user] = buildThreadPrompt({ thread: { msgs }, me: "Mig", intent: "sig ja", tone: "kort", examples: ["Fint 👍"] });
  assert.match(sys.content, /MIG er brugerens egne/);
  assert.match(sys.content, /Fint 👍/);
  assert.match(sys.content, /besked 59/, "egne beskeder bruges som stil-eksempler");
  assert.match(user.content, /20 ældre beskeder, forkortet/);
  assert.match(user.content, /MIG: besked 59/);
  assert.match(user.content, /sig ja/);
});

test("parseThreadAnswer: JSON, ellers hele teksten som ét forslag", () => {
  const a = parseThreadAnswer('Her: {"resume":"Aftale torsdag","aabent":["Hvor mødes I?"],"stemning":"glad","replies":["Ja!","Ja, kl. 14","Ja – hvor?"]}');
  assert.equal(a.resume, "Aftale torsdag"); assert.equal(a.replies.length, 3); assert.deepEqual(a.aabent, ["Hvor mødes I?"]);
  assert.deepEqual(parseThreadAnswer("Bare svar ja").replies, ["Bare svar ja"]);
});

import { catalogView, returnNote, stepOfKind } from "../forbind.js";
import { connectCtx } from "../chat-more.js";

test("forbindelser: Gmail/Google Kalender/bank klarer trinnene; Flere kræver noget andet end de tre", () => {
  const conns = [{ kind: "gmail", status: "ok" }, { kind: "gcal", status: "ok" }, { kind: "bank", status: "ok" }];
  assert.ok(stepDone("mail", { settings: {}, conns }));
  assert.ok(stepDone("kalender", { settings: {}, conns }));
  assert.ok(stepDone("bank", { settings: {}, conns }));
  assert.ok(stepDone("post", { settings: { forbind: { post: "mail" } }, conns }), "Digital Post på mail virker også med Gmail");
  assert.ok(!stepDone("flere", { settings: {}, conns }));
  assert.ok(stepDone("flere", { settings: {}, conns: [...conns, { kind: "custom", status: "ok" }] }));
  assert.ok(!stepDone("mail", { settings: {}, conns: [{ kind: "gmail", status: "error" }] }), "fejlet forbindelse tæller ikke");
  assert.ok(!stepDone("bank", { settings: { forbind: { bank: "psd2" } } }), "gammelt valg uden forbindelse tæller ikke");
});

test("catalogView grupperer og markerer forbundne; returnNote læser login-svaret", () => {
  const v = catalogView([{ kind: "gmail", group: "Mail" }, { kind: "gcal", group: "Mail" }, { kind: "custom", group: "Andet" }],
    [{ kind: "gmail", id: "g1" }, { kind: "custom", id: "c1" }]);
  assert.deepEqual(v.map((g) => g.group), ["Mail", "Andet"]);
  assert.equal(v[0].list[0].connected, true); assert.equal(v[0].list[1].connected, false);
  assert.equal(v[1].list[0].connected, false, "egen server kan tilføjes flere gange");
  assert.deepEqual(returnNote("?forbundet=gmail", { gmail: "Gmail" }), { ok: true, text: "Gmail er forbundet", kind: "gmail" });
  assert.equal(returnNote("?forbind_fejl=access_denied").ok, false);
  assert.equal(returnNote(""), null);
  assert.equal(stepOfKind("bank"), "bank"); assert.equal(stepOfKind("gdrive"), "flere");
});

test("connectCtx: kort værktøjsliste til AI'en med påkrævede argumenter og skrive-markering", () => {
  const t = connectCtx([{ name: "Gmail", tools: [{ name: "search_threads", args: { query: "*string", max: "integer" }, read: true }, { name: "create_draft", args: {}, read: false }] }, { name: "Tom", tools: [] }]);
  assert.match(t, /Gmail: search_threads\(query\*,max\), create_draft\(\)!/);
  assert.doesNotMatch(t, /Tom/);
  assert.match(connectCtx([]), /Ingen tjenester er forbundet/);
});
