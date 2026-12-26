import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "../vendor/three.module.min.js";
import { samlGruppe, samlKasser, samlScene } from "../scene-saml.js";
const kasse = (m, x, w = 100) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, 50, 20), m); o.position.set(x, 10, 0); o.rotation.y = 0.4; o.castShadow = true; return o; }, bx = (o) => new THREE.Box3().setFromObject(o, true);

test("løse kasser samles pr. materiale, står samme sted, og dem andre har fat i, røres ikke", () => {
  const s = new THREE.Scene(), a = new THREE.MeshStandardMaterial(), b = new THREE.MeshStandardMaterial(), fri = kasse(a, 9000); for (let i = 0; i < 5; i++) s.add(kasse(a, i * 200, 100 + i)); for (let i = 0; i < 2; i++) s.add(kasse(b, i * 200)); s.add(fri); s.updateMatrixWorld(true); const foer = bx(s);
  assert.equal(samlKasser(THREE, s, new Set([fri])), 4); assert.equal(s.children.length, 4); assert.ok(s.children.includes(fri)); s.updateMatrixWorld(true); const e = bx(s); for (const k of ["min", "max"]) assert.ok(foer[k].distanceTo(e[k]) < 1, k); const I = s.children.find((o) => o.isInstancedMesh); assert.equal(I.count, 5); assert.ok(I.castShadow);
});
test("et møbels dele lægges sammen uden at flytte sig, og skjulte dele bliver, hvor de er", () => {
  const g = new THREE.Group(), a = new THREE.MeshStandardMaterial(), b = new THREE.MeshStandardMaterial(), ind = new THREE.Group(); g.position.set(500, 0, 300); g.rotation.y = 1; ind.position.set(40, 5, 0); ind.add(kasse(a, 300)); g.add(kasse(a, 0), kasse(a, 200), kasse(b, 0), ind); const skjult = kasse(a, 5000); skjult.visible = false; g.add(skjult); g.updateMatrixWorld(true); const tri = () => { let n = 0; g.traverse((o) => { if (o.isMesh) n += o.geometry.index.count; }); return n; }, t0 = tri(), foer = bx(g);
  assert.equal(samlGruppe(THREE, g), 2); g.updateMatrixWorld(true); const e = bx(g); assert.equal(tri(), t0); for (const k of ["min", "max"]) assert.ok(foer[k].distanceTo(e[k]) < 1); assert.ok(g.children.includes(skjult)); const s = new THREE.Scene(); s.add(g); assert.equal(samlScene(THREE, s), 0);
});

test("varmOp venter til programmerne er klar, stopper når visningen lukkes, og hænger aldrig", async () => {
  const { varmOp } = await import("../scene-saml.js"); let klar = false; const R = (f) => ({ compile: () => new Set([1]), properties: { get: () => ({ currentProgram: { isReady: f } }) } }); setTimeout(() => (klar = true), 60);
  const t0 = performance.now(); assert.equal(await varmOp(R(() => klar), 0, 0), true); assert.ok(performance.now() - t0 > 45); const a = new AbortController(); setTimeout(() => a.abort(), 30); assert.equal(await varmOp(R(() => false), 0, 0, a.signal), false);
  assert.equal(await varmOp(R(() => false), 0, 0, undefined, 40), true); assert.equal(await varmOp({ compile() { throw new Error("x"); } }, 0, 0), true);
});
