import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "../vendor/three.module.min.js";
import { demoHouse, wallGeom } from "../cad.js";
import { CATALOG, symbolSVG } from "../cad-items.js";
import { aabninger, billeder, gardinTil, samler, vaegramme } from "../cad-detaljer.js";
import { samlGruppe } from "../scene-saml.js";
import { furniture } from "../cad-3d-parts.js";

const mat = (color, o = {}) => new THREE.MeshStandardMaterial({ color, ...o });
test("dele med samme materiale bliver ét net, også når rammen er spejlet", () => {
  const K = samler(THREE), a = mat(1), b = mat(2), M = new THREE.Matrix4();
  for (let i = 0; i < 20; i++) K.kasse(M, 10, 10, 10, i % 2 ? a : b, i * 20, 0, 0); K.kasse(new THREE.Matrix4().makeScale(-1, 1, 1), 10, 10, 10, a, 0, 0, 0);
  const r = K.meshes(); assert.equal(r.length, 2); assert.equal(r.reduce((n, o) => n + o.geometry.index.count / 3, 0), 21 * 12);
});
test("væggens ramme peger ud af huset og er højrehåndet", () => {
  const w = { x1: 0, y1: 0, x2: 4000, y2: 0 }, g = wallGeom(w); for (const s of [1, -1]) { const M = vaegramme(THREE, w, g, 1000, s), z = new THREE.Vector3(0, 0, 1).transformDirection(M); assert.ok(M.determinant() > 0); assert.equal(Math.round(z.z), -g.ny * s); }
});
test("alle åbninger får dele, og intet stikker mere end en halv meter ud fra huset", () => {
  const m = demoHouse(), ude = (w) => { const g = wallGeom(w), x = (w.x1 + w.x2) / 2 + g.nx * 500, y = (w.y1 + w.y2) / 2 + g.ny * 500; return x > 0 && x < 10000 && y > 0 && y < 8000 ? -1 : 1; };
  const { K } = aabninger(THREE, m, { mat, design: { window: { style: "fag2" }, door: "glas" }, facade: 0xb8705a, ramme: 0xffffff, glas: mat(3), mur: () => true, rumVed: () => "Stue", ude });
  const r = K.meshes(), B = new THREE.Box3(); assert.ok(r.length < 26, String(r.length)); for (const o of r) { o.geometry.computeBoundingBox(); B.union(o.geometry.boundingBox); for (const v of o.geometry.attributes.position.array) assert.ok(Number.isFinite(v)); }
  assert.ok(B.min.x > -650 && B.max.x < 10650 && B.min.z > -8650 && B.max.z < 650 && B.min.y > -200, JSON.stringify(B));
});
test("gardiner i stue og værelser, rullegardin i bad, intet i køkken og udhus", () => { assert.deepEqual(["Stue", "Værelse 2", "Bad", "Køkken", "Udhus", ""].map(gardinTil), ["stof", "stof", "rulle", "", "", ""]); });
test("billeder hænger kun på fri væg bag møblet", () => {
  const m = { walls: [{ x1: 0, y1: 4000, x2: 6000, y2: 4000, thickness: 100, type: "int", openings: [] }], items: [{ type: "sofa", x: 3000, y: 3480, rot: 0, w: 2400, d: 900 }] };
  const r = billeder(m); assert.equal(r.length, 2); assert.ok(r.every((q) => Math.round(q.y) === 3950 && q.ud[1] === -1)); m.walls[0].openings.push({ type: "window", pos: 3000, width: 1200, height: 1200, sill: 900 }); assert.equal(billeder(m).length, 0);
});
test("alle møbler kan bygges, holder sig nær deres mål og samles", () => {
  for (const [type, c] of Object.entries(CATALOG)) { if (type === "trappe" || type === "egen") continue; const o = furniture(THREE, { type, w: c.w, d: c.d }, { ...c }, mat), foer = new THREE.Box3().setFromObject(o); samlGruppe(THREE, o); const efter = new THREE.Box3().setFromObject(o);
    assert.ok(Math.abs(foer.max.x - efter.max.x) < 25 && Math.abs(foer.max.y - efter.max.y) < 25, type); assert.ok(efter.max.x < c.w / 2 + 500 && efter.min.y > -30, `${type} ${JSON.stringify(efter)}`); assert.ok(!/NaN|undefined/.test(symbolSVG({ id: "a", type, x: 0, y: 0, w: c.w, d: c.d })), type); }
});
