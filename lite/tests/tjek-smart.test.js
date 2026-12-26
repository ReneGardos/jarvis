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
