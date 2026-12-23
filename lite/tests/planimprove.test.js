import test from "node:test";
import assert from "node:assert/strict";
import { traceToModel } from "../plan-trace.js";
import { HUS } from "./plantrace.test.js";
import { improvements, miniPlan } from "../plan-improve.js";
import { validateModel } from "../cad.js";
import { detectRooms } from "../cad-plan.js";

const hus = () => traceToModel(HUS, { aspect: 1300 / 1390 });

test("forslag til Renés hus: åbent køkken, og hvert forslag er et gyldigt hus med før/efter-tal", () => {
  const m = hus(), f = improvements(m), ids = f.map((x) => x.id).join(" | ");
  assert.ok(f.length >= 3, "mindst tre forslag: " + ids); assert.ok(f.some((x) => x.id.startsWith("aabent-")), ids);
  for (const p of f) { assert.ok(validateModel(p.m).ok, p.titel); assert.ok(p.titel && p.hvorfor && p.gevinst.length && p.ops.length, p.id); assert.notDeepEqual(p.m.walls, m.walls); }
  const aab = f.find((x) => x.id.startsWith("aabent-")); assert.equal(detectRooms(aab.m).length, detectRooms(m).length - 1); assert.match(aab.gevinst.join(" "), /bærende/);
  assert.equal(detectRooms(m).length, 13, "det oprindelige hus er urørt");
});
test("større værelse/bad tager kun plads, naboen kan undvære; dagslys sætter vinduer i ydervægge", () => {
  const f = improvements(hus());
  for (const p of f.filter((x) => /^(bad|lille)-/.test(x.id))) { const [a, b] = p.tal; assert.ok(a.efter > a.foer, p.titel); assert.ok(b.efter < b.foer && b.efter >= 2.5, p.titel + " nabo " + b.efter); }
  const lys = f.find((x) => x.id === "dagslys"); if (lys) assert.ok(lys.ops.every((o) => o.op === "vindue" && o.bredde >= 900 && o.bredde <= 2400));
});
test("tomt hus giver ingen forslag, og miniplanen tegner vægge, vinduer og navne", () => {
  assert.deepEqual(improvements({ walls: [] }), []); assert.deepEqual(improvements(null), []);
  const svg = miniPlan(hus(), { mark: ["Bad"] }); assert.match(svg, /^<svg viewBox/); assert.ok((svg.match(/<line/g) || []).length > 30); assert.match(svg, />Bad</); assert.match(svg, /rgba\(64,224,255/); assert.equal(miniPlan(null), "");
});
