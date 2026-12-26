import test from "node:test";
import assert from "node:assert/strict";
import * as T from "../tjek-smart.js";
import { isSmallTalk, needsActions, answersQuestion } from "../budget.js";
import { guidedPrompt, guidedLabel } from "../functions.js";

const guided = [{ role: "user", content: guidedPrompt("firmatjek") }, { role: "assistant", content: "Hvad er firmaets navn eller CVR-nummer?" }];

test("et kort svar på Jarvis' spørgsmål er ikke småsnak – værktøjerne kommer med (fejlen med “1-2-3 rent”)", () => {
  assert.equal(answersQuestion(guided), true);
  assert.equal(isSmallTalk("1-2-3 rent", guided), false);
  assert.equal(needsActions("1-2-3 rent", guided), true);
  assert.equal(isSmallTalk("hej", []), true, "en hilsen er stadig småsnak");
  assert.equal(isSmallTalk("tak", guided), true, "tak er stadig småsnak");
  assert.equal(needsActions("fint", [{ role: "user", content: "hej" }, { role: "assistant", content: "Hej! Hvordan går det?" }]), false, "kun i guidede hjælpere");
});

test("den guidede firmatjek-besked siger, at Jarvis selv finder CVR-nummeret, og vises kort med et rigtigt ikon", () => {
  assert.match(guidedPrompt("firmatjek"), /find selv CVR-nummeret/);
  assert.equal(guidedLabel(guidedPrompt("firmatjek")), "🏢 Firmatjek");
  assert.equal(guidedLabel(guidedPrompt("svindel")), "🛡️ Svindeltjek");
  assert.equal(guidedLabel(guidedPrompt("beton")), "🧮 Betonberegning");
});

test("stavemåder, CVR-numre i tekst og navnematch", () => {
  const v = T.nameVariants("1-2-3 rent");
  assert.equal(v[0], "1-2-3 rent"); assert.ok(v.includes("123rent")); assert.ok(v.includes("1 2 3 rent")); assert.ok(v.some((x) => /ApS$/.test(x)));
  assert.deepEqual(T.nameVariants("Holm Byg ApS").slice(0, 2), ["Holm Byg ApS", "Holm Byg"]);
  assert.deepEqual(T.cvrInText("1-2-3 Rent ApS – CVR-nr. 35 12 34 56. Ring 22334455"), ["35123456", "22334455"]);
  assert.equal(T.nameMatch("1-2-3 rent", "1-2-3 Rent ApS"), 1);
  assert.ok(T.nameMatch("1-2-3 rent", "Rentokil A/S") < 0.5);
});

test("tillidsscore med grunde", () => {
  const now = new Date("2026-12-26");
  const gammel = T.trustScore({ status: "aktiv", startdato: "01/03 - 2012", form: "Anpartsselskab", ansatte: "5-9" }, { now });
  assert.equal(gammel.niveau, "høj"); assert.equal(gammel.alder, 14);
  const ny = T.trustScore({ status: "aktiv", startdato: "01/09 - 2026", form: "Enkeltmandsvirksomhed" }, { now, klager: 3 });
  assert.ok(ny.score < 55, ny.score); assert.ok(ny.grunde.some((g) => /Under ét år/.test(g.tekst)));
  assert.ok(T.trustScore({ status: "ophørt", konkurs: true, startdato: "2010" }, { now }).score < 20);
  assert.equal(T.trustScore(null).niveau, "ukendt");
  assert.equal(T.complaintCount([{ title: "Advarsel mod firmaet", snippet: "" }, { title: "Flot arbejde", snippet: "5 stjerner" }]), 1);
});

test("svindelsignaler fundet uden AI", () => {
  const s = T.scamSignals("Din pakke er tilbageholdt. Betal toldgebyr inden for 24 timer: https://postnord-dk.top/betal");
  assert.equal(s.risiko, "høj"); assert.deepEqual(s.domains, ["postnord-dk.top"]);
  assert.ok(s.flags.some((f) => /ligner postnord\.dk/.test(f.tekst)));
  assert.equal(T.scamSignals("Hej, ses vi kl. 12 på postnord.dk-kontoret?").flags.some((f) => /ligner/.test(f.tekst)), false, "det rigtige domæne er ikke et faresignal");
  assert.equal(T.scamSignals("Hej mor, jeg har fået nyt nummer. Kan du overføre 2000 kr?").risiko, "høj");
  assert.equal(T.scamSignals("Vi ses i morgen").risiko, "ingen");
  const c = T.scamSignals("Webshop ApS, CVR 35123456, bit.ly/abc");
  assert.deepEqual(c.cvrs, ["35123456"]); assert.ok(c.flags.some((f) => /Forkortet link/.test(f.tekst)));
});

test("næste skridt som knapper (escapet)", () => {
  const f = T.nextAsks("firma", { navn: "Holm <Byg>", cvr: "12345678", lav: true });
  assert.ok(f.length >= 2 && f.length <= 3);
  const html = T.asksHtml(f);
  assert.match(html, /data-mk="ask:/); assert.ok(!html.includes("<Byg>"));
  assert.ok(T.nextAsks("svindel", { hoej: true, cvr: "1" }).length === 3);
  assert.match(T.nextAsks("jura", { brev: "klagen" })[0][0], /Skriv klagen/);
  assert.deepEqual(T.nextAsks("ukendt"), []);
  assert.match(T.trustHtml(T.trustScore({ status: "aktiv", startdato: "2000" })), /Tillid \d+\/100/);
});

test("den rigtige sag findes til et brev: ordmatch, ellers den nyeste ved \"sagen\"", () => {
  const now = Date.parse("2026-12-26T12:00:00Z");
  const cases = [
    { id: "a", title: "Depositum fra udlejer", omraade: "Lejeret", situation: "Udlejer vil ikke betale depositum tilbage efter fraflytning", status: "åben", updatedAt: now - 5 * 864e5 },
    { id: "b", title: "Mangler ved bil", omraade: "Køberet", situation: "Bilen har rust og forhandleren afviser reklamation", status: "åben", updatedAt: now - 1 * 864e5 },
    { id: "c", title: "Gammel sag", situation: "Parkeringsafgift", status: "lukket", updatedAt: now },
  ];
  assert.equal(T.relevantCase(cases, "Skriv en klage til udlejer om mit depositum", now).id, "a");
  assert.equal(T.relevantCase(cases, "Skriv klagen i sagen", now).id, "b", "nyeste åbne sag");
  assert.equal(T.relevantCase(cases, "Skriv et brev til kommunen om vejarbejde", now), null, "intet match → ingen sag");
  assert.equal(T.relevantCase([], "sagen"), null);
});

test("firmanavne, egen hjemmeside, CVR fra serveren og anmeldelsesscore findes i søgeresultater", () => {
  assert.deepEqual(T.namesInText("1-2-3 Rent ApS – Erhvervsrengøring i Silkeborg | Kontakt 1-2-3 Rent ApS"), ["1-2-3 Rent ApS"]);
  assert.equal(T.officialSite([{ url: "https://www.krak.dk/x" }, { url: "https://www.123rent.dk/kontakt" }, { url: "https://dk.trustpilot.com/review/123rent.dk" }], "1-2-3 rent"), "123rent.dk");
  assert.equal(T.officialSite([{ url: "https://www.facebook.com/x" }], "1-2-3 rent"), "");
  const r = T.ratingFromHits([{ title: "123 Rent anmeldelser", snippet: "TrustScore 4,6 af 5 · 212 anmeldelser", url: "https://dk.trustpilot.com/x" }]);
  assert.deepEqual([r.score, r.antal, r.kilde], [4.6, 212, "Trustpilot"]);
  assert.equal(T.ratingFromHits([{ title: "Intet her", snippet: "" }]), null);
  const c = T.cvrFromIntel([{ provider: "cvr", title: "1-2-3 Rent ApS (CVR 12345678)", snippet: "Anpartsselskab · Rengøring · Vej 1, 8600 Silkeborg · start 01/02 - 2004", url: "u", meta: { cvr: 12345678, owners: ["A"] } }, { provider: "web", title: "x" }]);
  assert.equal(c.length, 1); assert.equal(c[0].navn, "1-2-3 Rent ApS"); assert.equal(c[0].startdato, "01/02 - 2004"); assert.equal(c[0].status, "aktiv");
  assert.ok(T.nameVariants("1-2-3 rent").includes("123 rent"));
  const t = T.trustScore({ status: "aktiv", startdato: "2004" }, { now: new Date("2026-12-26"), rating: { score: 4.6, antal: 212, kilde: "Trustpilot" } });
  assert.ok(t.grunde.some((g) => /Trustpilot 4,6\/5/.test(g.tekst)));
});

test("overvågning: hvornår der tjekkes, og hvad der har ændret sig", () => {
  const now = Date.parse("2026-12-26T12:00:00Z");
  assert.deepEqual(T.watchDue([{ cvr: "1", tjekket: now - 3600e3 }, { cvr: "2", tjekket: now - 25 * 3600e3 }, { cvr: "3" }], now).map((w) => w.cvr), ["2", "3"]);
  const old = T.watchSnap({ navn: "A ApS", status: "aktiv", adresse: "Vej 1", ejere: ["Ole"] });
  assert.deepEqual(T.watchChanges(old, old), []);
  const ch = T.watchChanges(old, T.watchSnap({ navn: "A ApS", status: "aktiv", konkurs: true, adresse: "Vej 2", ejere: ["Ole"] }));
  assert.deepEqual(ch.map((c) => c.felt), ["Status", "Adresse"]);
  assert.equal(ch[0].alvorlig, true); assert.equal(ch[0].nu, "konkurs");
  assert.match(T.nextAsks("firma", { navn: "A", cvr: "1" })[0][0], /Overvåg A/);
  assert.ok(!T.nextAsks("firma", { navn: "A", cvr: "1", overvaaget: true }).some(([l]) => /Overvåg/.test(l)));
});

test("faresignaler på selve siden, linket fører til", () => {
  const f = T.pageSignals({ title: "PostNord – Spor din pakke", text: "Betal toldgebyr kr. 19,00. Indtast kortnummer og CVV" }, "postnord-dk.top");
  assert.ok(f.some((x) => /kortoplysninger/.test(x.tekst)));
  assert.ok(f.some((x) => /udgiver sig for at være postnord/.test(x.tekst)));
  assert.deepEqual(T.pageSignals({ title: "PostNord – Spor din pakke", text: "Følg din forsendelse" }, "postnord.dk"), [], "den rigtige side er ikke et faresignal");
});


test("firmarapport: beløb, økonomi-afsnit, graf og samlet vurdering", () => {
  assert.equal(T.kr(2400000), "2,4 mio. kr"); assert.equal(T.kr(-150000), "−150.000 kr"); assert.equal(T.kr(null), "–");
  const oek = { aar: [{ aar: "2025", bruttofortjeneste: 2400000, resultat: -150000, egenkapital: 300000, ansatte: 7, pdf: "http://x/a.pdf" }, { aar: "2024", bruttofortjeneste: 2000000, resultat: 50000, egenkapital: 450000 }],
    analyse: { flag: ["Underskud i seneste regnskab"], plus: ["Vækst på 20 % på et år"], solvens: 20, vaekst: 20, noegle: "bruttofortjeneste" } };
  const h = T.econHtml(oek);
  assert.match(h, /2,4 mio\. kr/); assert.match(h, /−150\.000 kr/); assert.match(h, /<svg class="tjek-econ"/); assert.match(h, /årsrapporten for 2025/); assert.match(h, /Underskud/);
  assert.match(T.econHtml({ aar: [], analyse: { flag: ["Ingen offentliggjorte regnskabstal fundet"] } }), /Enkeltmandsvirksomheder/);
  assert.equal(T.econHtml(null), "");
  const t = T.trustScore({ status: "aktiv", startdato: "2004" }, { now: new Date("2026-12-26"), oekonomi: { flag: ["Negativ egenkapital – firmaet skylder mere, end det ejer"], plus: [] } });
  assert.ok(t.grunde.some((g) => /Negativ egenkapital/.test(g.tekst) && g.effekt < 0));
  const m = T.verdictMessages({ navn: "A ApS", cvr: { navn: "A ApS", cvr: "1" }, oekonomi: oek, rating: { score: 4.5, kilde: "Trustpilot" }, hits: [{ title: "x", snippet: "y" }] });
  assert.match(m[0].content, /due diligence/); assert.match(m[1].content, /Årsrapporter/); assert.match(m[1].content, /4\.5\/5/);
  const v = T.normalizeVerdict({ konklusion: "Ser solidt ud.", dom: "trygt", styrker: ["Overskud"], svagheder: [], raad: ["Betal efter levering"], laver: "Rengøring i Silkeborg" });
  assert.match(T.verdictHtml(v), /Trygt at handle med/); assert.equal(T.normalizeVerdict({ dom: "hmm" }).dom, "uklar"); assert.equal(T.verdictHtml(T.normalizeVerdict({})), "");
});
