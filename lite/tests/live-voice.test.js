import { test } from "node:test";
import assert from "node:assert/strict";
import { active, names, queue, register } from "../live-voice.js";
import { animVoicePrompt, applyAnimVoice, quickAnim } from "../anim-voice.js";
import { cleanParts, describeParts, parseWords, wordsPrompt } from "../print3d-words.js";

test("sider, der lytter med: den åbne side får sætningerne, og samme navn erstatter", () => {
  let open = "";
  const got = [];
  register({ name: "a", live: () => open === "a", hear: (t) => got.push("a:" + t) });
  register({ name: "b", live: () => open === "b", hear: (t) => got.push("b:" + t) });
  register({ name: "c", live: () => { throw new Error("x"); }, hear: () => {} });
  assert.equal(active(), null);
  open = "b"; active().hear("hej"); assert.deepEqual(got, ["b:hej"]);
  register({ name: "b", live: () => open === "b", hear: (t) => got.push("B2:" + t) });
  active().hear("igen"); assert.equal(got.at(-1), "B2:igen");
  assert.equal(names().filter((n) => n === "b").length, 1);
});

test("kø: sætninger behandles i rækkefølge, og en fejl stopper ikke køen", async () => {
  const q = queue(), out = [];
  q(async () => { await new Promise((r) => setTimeout(r, 30)); out.push(1); });
  q(() => { throw new Error("boom"); });
  await q(() => out.push(3));
  assert.deepEqual(out, [1, 3]);
});

test("animationer: hurtige kommandoer uden AI", () => {
  assert.deepEqual(quickAnim("gem videoen"), { kind: "save" });
  assert.deepEqual(quickAnim("gem billede"), { kind: "png" });
  assert.deepEqual(quickAnim("afspil igen"), { kind: "play" });
  assert.deepEqual(quickAnim("skift til klaptavle"), { kind: "template", id: "klaptavle" });
  assert.deepEqual(quickAnim("brug neon"), { kind: "template", id: "neon" });
  assert.equal(quickAnim("titlen skal være Sommerudsalg"), null);
});

test("animationer: AI'ens ændringer lægges oven på – kun det nævnte ændres", () => {
  const d = { titel: "Gammel", under: "x", punkter: ["a"], tal: "1 2" };
  let r = applyAnimVoice("overskrift", d, { titel: " Sommerudsalg ", punkter: ["Gratis fragt", "", "30 % rabat"] });
  assert.equal(r.data.titel, "Sommerudsalg"); assert.equal(r.data.under, "x"); assert.deepEqual(r.data.punkter, ["Gratis fragt", "30 % rabat"]);
  assert.deepEqual(r.changed, ["titel", "punkter"]); assert.equal(r.id, "overskrift");
  r = applyAnimVoice("overskrift", d, { id: "klaptavle", tal: ["3,5", "x", 7] });
  assert.equal(r.id, "klaptavle"); assert.equal(r.data.tal, "3.5 7");
  assert.equal(applyAnimVoice("overskrift", d, { id: "findes-ikke" }).id, "overskrift");
  assert.deepEqual(applyAnimVoice("overskrift", d, null).changed, []);
  const [sys, user] = animVoicePrompt("klaptavle", d, "skriv Sommerudsalg");
  assert.match(sys.content, /klaptavle: /); assert.match(user.content, /Titel: Gammel/); assert.match(user.content, /Sommerudsalg/);
});

test("3D-print med ord: dele gøres sikre og beskrives, svaret læses", () => {
  const p = cleanParts([{ type: "box", size: [60, "20", 9e9], at: [0, 0, 0] }, { type: "tube", r: 5, hole: 9, h: 10 }, { type: "cone", r: 4, h: 8 }, { type: "pyramid" }, { type: "sphere", r: -1 }]);
  assert.equal(p.length, 4);
  assert.deepEqual(p[0].size, [60, 20, 400]); assert.ok(p[1].hole < p[1].r); assert.equal(p[2].r2, 0); assert.equal(p[3].r, 0.2);
  assert.match(describeParts(p), /1\. box size 60×20×400 at 0,0,0/);
  const r = parseWords('Her:\n{"navn":"Knage","parts":[{"type":"box","size":[18,5,60]},{"type":"cylinder","r":3,"h":25,"at":[0,0,50],"rot":[90,0,0]}],"svar":"Lavet en knage"}');
  assert.equal(r.name, "Knage"); assert.equal(r.parts.length, 2); assert.equal(r.reply, "Lavet en knage"); assert.deepEqual(r.parts[1].rot, [90, 0, 0]);
  assert.equal(parseWords('{"parts":[]}'), null); assert.equal(parseWords("nej"), null);
  const [sys, user] = wordsPrompt(r.parts, "Knage", "gør den højere");
  assert.match(sys.content, /byg VIDERE/i); assert.match(user.content, /\("Knage"\)/); assert.match(user.content, /gør den højere/);
  assert.match(wordsPrompt([], "", "en knage")[1].content, /ingen model endnu/);
});

test("halve sætninger: vent på resten, og sæt dem sammen", async () => {
  const L = await import("../live-voice.js");
  for (const t of ["Tegn en raket med", "Tegn en raket med.", "og så", "Tegn et hus,", "Lav en", "øh"]) assert.ok(L.unfinished(t), t);
  for (const t of ["Tegn en raket.", "gør den større", "Gem den.", "Slet det.", "flyt den til venstre", "Hvad er klokken?"]) assert.ok(!L.unfinished(t), t);
  assert.equal(L.joinParts("Tegn en raket med.", "Røde finner."), "Tegn en raket med røde finner.");
  assert.equal(L.joinParts("", "Hej"), "Hej");
});
