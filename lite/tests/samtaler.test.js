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
