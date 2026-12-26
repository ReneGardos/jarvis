import test from "node:test";
import assert from "node:assert/strict";
import * as M from "../meld.js";
import { parse } from "../commands.js";

const x = (id, text, o = {}) => ({ id, text, kind: "ide", page: "chat", page_name: "Chat", status: "ny", name: "Anna", ts: `2026-12-26T1${id}:00:00`, ...o });
test("typen gættes ud fra teksten", () => {
  assert.equal(M.guessKind("Chatten starter blankt på iPad"), "fejl"); assert.equal(M.guessKind("Flot side"), "ros"); assert.equal(M.guessKind("Jeg savner mørke farver"), "ide");
});
test("fra chatten: 'feedback: …' og 'meld en fejl: …' – men ikke almindelige sætninger", () => {
  assert.deepEqual(parse("Feedback: menuen er svær at finde"), { type: "feedback", text: "menuen er svær at finde", kind: "ide" });
  assert.equal(parse("Meld en fejl: knappen er væk").kind, "fejl"); assert.equal(parse("meld fejl").text, "");
  for (const t of ["Meld mig til kurset", "Hvad er feedback?", "Skriv en feedback-mail til Anna om opgaven"]) assert.notEqual(parse(t)?.type, "feedback", t);
});
test("arbejdslisten: ens meldinger lægges sammen, fejl og det flest melder står øverst, ros og løste er ikke med", () => {
  const list = M.workList([x(0, "Knapperne er for små"), x(1, "Chatten starter helt blankt på iPad", { kind: "fejl" }), x(2, "Chatten er blank når den starter på min iPad", { kind: "fejl", name: "Bo" }), x(3, "Flot", { kind: "ros" }), x(4, "Kortet er langsomt", { page: "bolig", page_name: "Bolig" }), x(5, "Gammel", { status: "loest" })]);
  assert.deepEqual(list.map((a) => [a.name, a.count]), [["Chat", 2], ["Bolig", 1]]);
  assert.equal(list[0].jobs[0].more.length, 1); assert.equal(list[0].jobs[0].people, 2); assert.equal(list[0].jobs[1].main.id, 0);
});
test("forskellige meldinger på samme side holdes adskilt", () => {
  assert.equal(M.workList([x(0, "Knappen til at sende er for lille"), x(1, "Søgningen finder ikke gamle samtaler")])[0].count, 2);
});
test("listen som tekst og bygge-teksten har det, der skal til for at rette", () => {
  const a = M.workList([x(1, "Chatten er blank", { kind: "fejl", device: "iPad Safari 26.2, 820×1180", version: "451", errors: "chat: TypeError x", note: "Vigtig" })]);
  const t = M.listText(a, new Date("2026-12-26")); for (const s of ["Chat\n1. [Fejl] Chatten er blank", "iPad Safari", "version 451", "TypeError", "Vigtig"]) assert.ok(t.includes(s), s);
  assert.match(M.buildText(a[0].jobs[0]), /^Ret fejlen på siden "Chat": Chatten er blank/);
});
