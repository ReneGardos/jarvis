import test from "node:test"; import assert from "node:assert/strict";
import { husFraTekst } from "../arkitekt-ord.js"; import { fotoScene } from "../foto-blender.js"; import { indretningsstil, STIL_MAT, stueplante } from "../foto-stil.js"; import { applyOps } from "../cad-ops.js"; import { sitePlanSVG } from "../cad-plan.js"; import { detailSectionSVG } from "../cad-build.js";
const hus = () => applyOps(husFraTekst("Tegn et moderne hus på 160 m² med tre værelser").m, [{ op: "indret" }]).m;
test("pynten på fotobillederne har kendte materialer og gyldige flader og ændrer ikke huset", async () => {
  const m = hus(), foer = JSON.stringify(m), S = await fotoScene(m, { billeder: ["stue"] }); assert.equal(JSON.stringify(m), foer);
  assert.ok(S.dele.some((d) => d.mat === "s_taeppe"), "tæppe under sofaen"); assert.ok(S.dele.some((d) => d.mat === "s_vase"));
  for (const d of S.dele.filter((q) => q.mat.startsWith("s_"))) { assert.ok(STIL_MAT[d.mat], d.mat); assert.ok(d.v.every(Number.isFinite)); assert.ok(d.f.flat().every((i) => i >= 0 && i < d.v.length / 3)); }
});
test("et hus uden møbler får ingen pynt", () => assert.deepEqual(indretningsstil({ ...hus(), items: [] }, 1, 2900, []), []));
test("planten står på gulvet og er ikke højere end aftalt", () => { const z = stueplante([0, 0, 0], 1500).flatMap(([, s]) => s.pts.map((p) => p[2])); assert.ok(Math.min(...z) > -1 && Math.max(...z) < 1900); });
test("situationsplanen har signaturer og målestok, og snittet har en person", () => { const m = hus(), s = sitePlanSVG(m); assert.match(s, /Signaturer/); assert.match(s, /class="maalstok"/); assert.match(s, /Terrasse, .* m²/); assert.match(detailSectionSVG(m), /ude-person/); assert.doesNotMatch(detailSectionSVG(m, { detail: 1 }), /ude-person/); });
