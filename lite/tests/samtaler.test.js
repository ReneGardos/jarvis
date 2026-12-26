import test from "node:test";
import assert from "node:assert/strict";
import * as S from "../samtaler.js";

const c = (id, title, texts, o = {}) => ({ id, title, createdAt: 1, messages: texts.map((t, i) => ({ role: i % 2 ? "assistant" : "user", content: t, ts: 10 + i })), ...o });

test("uddrag: værktøjskald og tabelstreger springes over", () => {
  assert.equal(S.snippet(c("a", "x", ["Hej med dig", "Ydervægge skal have **0,15**", '{"tool":"x"}'])), "Ydervægge skal have 0,15");
  assert.equal(S.snippet({ messages: [] }), "");
});
test("søgning: titel, indhold og intet fund", () => {
  const x = c("a", "Tagrenovering", ["Pris?", "Ca. 1.200 kr. pr. m²"]);
  assert.equal(S.findIn(x, "tagren").where, "title");
  assert.equal(S.findIn(x, "1.200").where, "body");
  assert.equal(S.findIn(x, "carport"), null);
});
test("forslag til projektet: rammer titel eller flere ord, aldrig arkiverede eller optagne", () => {
  const all = [c("a", "Byggesag Danmarksgade 31", ["tegn"]), c("b", "Ugeplan", ["mandag"]), c("d", "Danmarksgade", ["x"], { folder: "f" }), c("e", "Danmarksgade tag", ["x"], { archived: true })];
  assert.deepEqual(S.suggest("Tilbygning Danmarksgade", all).map((x) => x.id), ["a"]);
  assert.deepEqual(S.suggest("", all), []);
});
test("skabelonens tomme linjer gemmes ikke, udfyldte gør", () => {
  assert.equal(S.cleanBrief("Adresse: Danmarksgade 31\nBygherre: \nBudget: \nHusk lågen"), "Adresse: Danmarksgade 31\nHusk lågen");
});
test("projektets filer: det afsnit, der passer til spørgsmålet, kommer med – inden for loftet", () => {
  const files = [{ title: "tilbud.pdf", text: "Indledning ".repeat(200) + " Betaling sker i tre rater. " + "slut ".repeat(200) }];
  const t = S.projectFileContext(files, "Hvornår skal betaling ske?", 1500);
  assert.match(t, /tre rater/); assert.ok(t.length < 1800);
  assert.match(S.projectFileContext(files, "", 800), /Indledning/);
  assert.equal(S.projectFileContext([], "x"), "");
  assert.match(S.projectContext({ name: "Sag", type: "byggesag", instructions: "Adresse: A" }, [], ""), /"Sag":\ntype: Byggesag\nAdresse: A/);
});
test("tal: samtale og projekt; gamle projekter uden type og farve virker", () => {
  const x = c("a", "x", ["et to", "tre fire fem"], { folder: "f" });
  assert.deepEqual([S.stats(x).mine, S.stats(x).svar, S.stats(x).words], [1, 1, 5]);
  const p = S.projectStats({ id: "f", createdAt: 5 }, [x, c("b", "y", ["z"], { folder: "f", archived: true })], [{ folder: "f", createdAt: 3 }]);
  assert.deepEqual([p.chats.length, p.files.length, p.last], [1, 1, 11]);
  assert.equal(S.typeOf({}).id, "andet"); assert.match(S.colorOf({}), /^#/);
});

test("søgning med flere ord: ordene må stå hver for sig, men skal alle være der", () => {
  const x = c("a", "Tagrenovering", ["Hvad koster det?", "Ca. 1.200 kr. pr. m² med tagpap"]);
  assert.equal(S.findIn(x, "tagrenovering tagpap", true).word, "tagpap");
  assert.equal(S.findIn(x, "tagpap carport", true), null);
  const y = c("b", "Andet", ["koster noget, hvad det"]);
  assert.deepEqual(S.searchAll([x, y], "hvad koster det").map(([z]) => z.id), ["a"], "præcise træf skjuler løse");
  assert.deepEqual(S.searchAll([x, y], "tagrenovering tagpap").map(([z]) => z.id), ["a"]);
});
test("forslag: spredte samtaler om samme adresse samles; nej tak huskes; findes projektet, lægges de derind", () => {
  const all = [c("a", "Byggesag – Danmarksgade 31", ["x"]), c("b", "Plan", ["Tegn Danmarksgade 31, 7430 Ikast"]), c("d", "Uge 31", ["Hej"]), c("e", "Vej", ["Besøg på Østergade 4"])];
  const t = S.insight(all); assert.deepEqual([t.name, t.ids], ["Danmarksgade 31", ["a", "b"]]);
  assert.equal(S.insight(all, [], ["a", "b"]), null);
  const f = { id: "f", name: "Østergade", instructions: "Adresse: Østergade 4, Viborg" };
  assert.equal(S.insight([all[3]], [f]).folder, f);
  assert.equal(S.insight([c("z", "Aktier", ["Køb 31 aktier"])]), null);
});
test("udfyldning: kun tomme felter fyldes, dit eget ændres aldrig, 'ukendt' springes over", () => {
  const r = S.mergeBrief("Adresse: Min egen\nBudget: \nFrist: ", "Her er det:\n- **Adresse**: En anden\nBudget: 400.000 kr.\nFrist: Ikke oplyst\nAreal: 171 m²");
  assert.equal(r.text, "Adresse: Min egen\nBudget: 400.000 kr.\nFrist: \nAreal: 171 m²"); assert.equal(r.added, 2);
});
test("projektets åbne opgaver kommer med i det, Jarvis ved", () => {
  const f = { id: "f", name: "Sag" }, ts = [{ folder: "f", title: "Bestil vinduer" }, { folder: "f", title: "Gammel", done: true }];
  const t = S.projectContext(f, [], "", ts); assert.match(t, /Bestil vinduer/); assert.doesNotMatch(t, /Gammel/);
  assert.equal(S.projectStats(f, [], [], ts).open, 1);
});
