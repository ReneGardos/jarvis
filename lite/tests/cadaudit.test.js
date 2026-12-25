import test from "node:test";
import assert from "node:assert/strict";
import { auditModel, modelFacts, diffFacts, pushVersion } from "../cad-audit.js";

const W = (x1, y1, x2, y2, type = "ext", openings = []) => ({ x1, y1, x2, y2, type, thickness: type === "ext" ? 300 : 100, openings });
const hus = () => ({ wallHeight: 2600, roof: { type: "gable", pitch: 30 }, walls: [W(0, 0, 10000, 0, "ext", [{ pos: 5000, width: 1000, height: 2100, sill: 0, type: "door" }]), W(10000, 0, 10000, 8000), W(10000, 8000, 0, 8000), W(0, 8000, 0, 0)], labels: [] });

test("tegningstjek: en ren tegning har ingen fejl", () => { const r = auditModel(hus()); assert.ok(r.ok, JSON.stringify(r.issues)); });

test("tegningstjek finder og retter de typiske fejl", () => {
  const m = hus();
  m.walls.push(W(3000, 3000, 3000, 3000, "int"));                                     // uden længde
  m.walls.push(W(0, 4000, 10000, 4040, "int"));                                       // en anelse skæv
  m.walls[1].y1 = 90;                                                                // hjørne der ikke mødes
  m.walls.push(W(2000, 0, 8000, 0));                                                 // dobbelt ydervæg
  m.walls[2].openings.push({ pos: 9900, width: 1200, height: 3000, sill: 900, type: "window" }, { pos: 5000, width: 1200, height: 1200, sill: 900, type: "window" }, { pos: 5300, width: 900, height: 1200, sill: 900, type: "window" });
  const r = auditModel(m), k = r.issues.map((i) => i.kode);
  for (const c of ["nul", "skaev", "hjoerne", "dobbelt", "aabning_ude", "aabning_overlap", "aabning_hoej"]) assert.ok(k.includes(c), `mangler ${c}: ${k}`);
  assert.equal(r.model.walls.filter((w) => w.type !== "int").length, 4);
  assert.ok(auditModel(r.model).ok, "den rettede tegning er ren: " + JSON.stringify(auditModel(r.model).issues));
  assert.equal(m.walls.length, 7, "originalen røres ikke");
  const aaben = hus(); aaben.walls.pop(); assert.ok(auditModel(aaben).issues.some((i) => i.kode === "aaben" && !i.kan_rettes));
});

test("versioner: ændringslog og sammenlægning af hurtige ændringer", () => {
  const a = hus(), b = hus(); b.walls[2].openings.push({ pos: 3000, width: 1200, height: 1200, sill: 900, type: "window" }); b.roof.pitch = 40;
  assert.deepEqual(diffFacts(modelFacts(a), modelFacts(b)), ["+1 vindue", "tag gable 30° → gable 40°"]);
  let h = pushVersion(null, a, 1000); assert.equal(h.length, 1); assert.equal(pushVersion(h, a, 999999).length, 1, "ingen ændring → ingen ny version");
  h = pushVersion(h, b, 1000 + 600000); assert.equal(h.length, 2); assert.deepEqual(h[0].aendret, ["+1 vindue", "tag gable 30° → gable 40°"]);
  const c = hus(); c.walls.push(W(5000, 0, 5000, 8000, "int")); h = pushVersion(h, c, 1000 + 600000 + 5000); assert.equal(h.length, 2, "inden for 2 min erstattes den seneste");
});
