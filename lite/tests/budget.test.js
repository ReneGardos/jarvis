import { test } from "node:test";
import assert from "node:assert/strict";
import { isSmallTalk, needsActions, pickMaxTokens, trimHistory, clip, estTokens, docBudget } from "../budget.js";

test("småsnak genkendes – men ikke noget, der kræver værktøjer eller er et svar på et forslag", () => {
  for (const t of ["Hej", "Hej Jarvis", "Tak", "Godmorgen", "Hvad så?", "Kan du høre mig?", "Super"]) assert.ok(isSmallTalk(t), t);
  for (const t of ["Lav en faktura", "Find Byg ApS", "Hvad koster en carport?", "Hvad er 25 gange 48?", "Tegn et hus", "Hvem er Danmarks statsminister og hvad mener han om boligskatten?"]) assert.ok(!isSmallTalk(t), t);
  assert.ok(!isSmallTalk("Ja", [{ role: "assistant", content: "Skal jeg lægge den i kalenderen?" }]));
  assert.ok(isSmallTalk("Hvem er bygherre?") && !isSmallTalk("Hvem er bygherre?", [], { strict: true }));   // med dokument: et rigtigt spørgsmål
  assert.ok(isSmallTalk("Tak", [], { strict: true }));   // svar på et forslag → værktøjer med
});

test("svar-budget: lille til snak og tale, stort kun til skriveopgaver", () => {
  assert.equal(pickMaxTokens("Hej"), 500);
  assert.equal(pickMaxTokens("Hvad er forskellen på BR18 og BR15?"), 1600);
  assert.equal(pickMaxTokens("Skriv et tilbud på en tilbygning"), 4096);
  assert.equal(pickMaxTokens("Skriv et tilbud på en tilbygning", { voice: true }), 700);
  assert.equal(pickMaxTokens("Hvad står der?", { files: 1 }), 2400);
  assert.equal(pickMaxTokens("Analysér grundigt", { files: 1, deep: true }), 4096);
  assert.equal(pickMaxTokens("Hvorfor?", { deep: true }), 4096);
});

test("historik: seneste beskeder fuldt ud, ældre forkortet, samlet loft", () => {
  const long = "x".repeat(5000);
  const h = Array.from({ length: 20 }, (_, i) => ({ role: i % 2 ? "assistant" : "user", content: i === 19 ? "sidste svar" : long, ts: i }));
  const t = trimHistory(h);
  assert.ok(t.length <= 10 && t.length >= 2);
  assert.equal(t[t.length - 1].content, "sidste svar");
  assert.ok(t.reduce((n, m) => n + m.content.length, 0) <= 7000 + 3100);
  assert.deepEqual(Object.keys(t[0]), ["role", "content"]);          // ingen ekstra felter sendes med
  assert.equal(clip("kort"), "kort"); assert.ok(clip(long).length < 1000 && clip(long).includes("[…]"));
  assert.deepEqual(trimHistory([{ role: "user", content: "hej" }]), [{ role: "user", content: "hej" }]);
  assert.equal(estTokens([{ role: "user", content: "x".repeat(300) }]), 100);
});

test("handlinger beskrives kun, når beskeden eller samtalen lægger op til det", () => {
  assert.ok(needsActions("Opret en opgave til i morgen"));
  assert.ok(needsActions("Find fakturaen til Byg ApS"));
  assert.ok(!needsActions("Hvad er forskellen på en hanebåndsspær og en gitterspær?"));
  assert.ok(needsActions("Ja, gør det", [{ role: "assistant", content: "Skal jeg oprette opgaven til i morgen?" }]));
  assert.ok(needsActions("Hvad med den anden?", [{ role: "assistant", content: 'Her:\n```json\n{"tool":"task_create"}\n```' }]));
});

test("dokument-budget: holder hele beskeden under minut-loftet, men aldrig absurd lille", () => {
  assert.equal(docBudget({ used: 1500, maxTokens: 2400, fresh: true }), (7600 - 1500 - 2400) * 3);   // 11.100 tegn
  assert.equal(docBudget({ used: 1500, maxTokens: 2400 }), 9000);                                       // opfølgning: mindre
  assert.equal(docBudget({ used: 5000, maxTokens: 4096, fresh: true }), 4500);                         // altid lidt plads
  assert.equal(docBudget({ used: 0, maxTokens: 0, fresh: true }), 22800);
  assert.equal(docBudget({ local: true }), 3000);
});

test("selvudvikling: Jarvis får sine værktøjer, når man beder den ændre sig selv (også med æ/ø/å forrest)", async () => {
  const { needsActions, isSmallTalk } = await import("../budget.js");
  for (const q of ["rediger dig selv", "Kan du redigere dig selv?", "ændr dig selv så knapperne bliver guld", "kan du opdatere dig selv",
    "du skal selv kunne redigere dig selv", "Byg https://github.com/a/b ind i dig", "åbn kalenderen", "ønsker en ny funktion"]) {
    assert.equal(needsActions(q, []), true, q);
    assert.equal(isSmallTalk(q), false, q);
  }
  for (const q of ["hej", "tak", "godmorgen Jarvis", "hvordan går det"]) assert.equal(isSmallTalk(q), true, q);
});

test("spørgsmål om dagen, mail og kalender får værktøjerne med (samlet indbakke/kalender)", async () => {
  const { needsActions } = await import("../budget.js");
  for (const t of ["Hvad skal jeg i dag?", "hvad står der i min indbakke", "er jeg ledig i morgen eftermiddag", "giv mig et overblik over dagen", "påmind mig om tandlægen"]) assert.ok(needsActions(t), t);
});

test("7.0 fuld styring: Mac-ord får værktøjerne med", () => {
  for (const t of ["log ind på e-Boks og hent min post", "åbn Terminal på min mac", "udfyld formularen på siden", "brug browseren"]) {
    assert.equal(needsActions(t), true, t);
  }
});
