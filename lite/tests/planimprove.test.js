import test from "node:test";
import assert from "node:assert/strict";
import { traceToModel } from "../plan-trace.js";
import { HUS } from "./plantrace.test.js";
import { improvements, miniPlan, modernScore, applyAll, KATEGORIER } from "../plan-improve.js";
import { validateModel } from "../cad.js";
import { detectRooms } from "../cad-plan.js";

const hus = () => traceToModel(HUS, { aspect: 1300 / 1390 });

test("moderne-tjek: Renés hus mangler åbent køkken, forældresuite og kontor – og får point for to toiletter", () => {
  const s = modernScore(hus()), by = Object.fromEntries(s.punkter.map((p) => [p.id, p.ok]));
  assert.equal(s.punkter.length, 8); assert.equal(by.alrum, false); assert.equal(by.kontor, false); assert.equal(by.bade, true);
  assert.ok(s.score >= 0 && s.score <= 60, "score " + s.score); assert.ok(s.punkter.every((p) => p.navn && p.tekst)); assert.equal(modernScore(null).score, 0);
});
test("forslagene er hele indretningsgreb med princip, og hvert af dem hæver eller holder moderne-tjekket", () => {
  const m = hus(), f = improvements(m), ids = f.map((x) => x.id);
  assert.ok(f.length >= 5, "mindst fem forslag: " + ids.join(", ")); for (const id of ["alrum", "kontor", "bryggers"]) assert.ok(ids.includes(id), id + " mangler i " + ids.join(", "));
  for (const p of f) { assert.ok(validateModel(p.m).ok, p.titel); assert.ok(p.princip.length > 30 && p.hvorfor && p.gevinst.length >= 2 && p.gjort.length, p.id); assert.ok(KATEGORIER[p.kategori], p.kategori); assert.ok(p.score.efter >= p.score.foer, p.titel + " " + JSON.stringify(p.score)); }
  const al = f.find((x) => x.id === "alrum"); assert.ok(al.score.efter > al.score.foer); assert.equal(detectRooms(al.m).length, detectRooms(m).length - 1); assert.equal(modernScore(al.m).punkter.find((p) => p.id === "alrum").ok, true);
  assert.equal(detectRooms(m).length, 13, "det oprindelige hus er urørt");
});
test("alle forslag kan lægges sammen til ét moderniseret hus", () => {
  const m = hus(), f = improvements(m), all = applyAll(m, f);
  assert.ok(all.brugt.length >= 4, all.brugt.join(" | ")); assert.ok(validateModel(all.m).ok); assert.ok(all.score >= modernScore(m).score + 37, "score " + modernScore(m).score + " → " + all.score);
});
test("tomt hus giver ingen forslag, og miniplanen tegner vægge, vinduer og navne", () => {
  assert.deepEqual(improvements({ walls: [] }), []); assert.deepEqual(improvements(null), []);
  const svg = miniPlan(hus(), { mark: ["Bad"] }); assert.match(svg, /^<svg viewBox/); assert.ok((svg.match(/<line/g) || []).length > 30); assert.match(svg, />Bad</); assert.equal(miniPlan(null), "");
});

test("forskellen mellem nu og forslag kan ses: hvert forslag har mindst én markeret ændring på tegningen", async () => {
  const { diffModel } = await import("../plan-improve.js"); const m = hus();
  assert.deepEqual(Object.values(diffModel(m, m)).map((v) => v.length), [0, 0, 0, 0, 0, 0], "samme hus = ingen forskel");
  for (const p of improvements(m)) { const d = diffModel(m, p.m), n = Object.values(d).reduce((a, v) => a + v.length, 0); assert.ok(n > 0, p.titel + " har ingen synlig ændring");
    const svg = miniPlan(p.m, { diff: d }); assert.ok(/#4ade80|#ff6b6b|#fbbf24|#40c8ff|#c084fc/.test(svg.split("</text>").pop() + svg), p.titel); assert.ok(svg.length > miniPlan(p.m).length, p.titel + " tegner markeringer"); }
  const al = improvements(m).find((x) => x.id === "alrum"), d = diffModel(m, al.m); assert.ok(d.vaekVaegge.length >= 1, "køkken-alrum fjerner en væg");
});
