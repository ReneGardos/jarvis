// Gør 3D let at tegne: mange små kasser med samme materiale bliver til ét tegnekald, og delene i et møbel eller et træ lægges sammen pr. materiale.
// Billedet er det samme. Kaldes én gang, når scenen er bygget.

const enkel = (o) => o.isMesh && !o.isInstancedMesh && !o.isSkinnedMesh && !Array.isArray(o.material) && !o.children.length && !Object.keys(o.userData).length && o.visible && !o.renderOrder && o.material.visible !== false;
const noegle = (o) => `${o.material.uuid}|${+o.castShadow}|${+o.receiveShadow}`;

/** Kasser direkte i scenen → én InstancedMesh pr. materiale. fri = dele, andre har fat i (de røres ikke). Returnerer antal sparede tegnekald. */
export function samlKasser(THREE, scene, fri = new Set()) {
  const G = new Map(); for (const o of scene.children) if (enkel(o) && !fri.has(o) && o.geometry.type === "BoxGeometry") { const k = noegle(o); (G.get(k) || G.set(k, []).get(k)).push(o); }
  let sparet = 0; const S = new THREE.Vector3(), M = new THREE.Matrix4();
  for (const L of G.values()) { if (L.length < 3) continue; const I = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), L[0].material, L.length); I.castShadow = L[0].castShadow; I.receiveShadow = L[0].receiveShadow;
    L.forEach((o, i) => { const p = o.geometry.parameters; o.updateMatrix(); M.copy(o.matrix).scale(S.set(p.width, p.height, p.depth)); I.setMatrixAt(i, M); scene.remove(o); o.geometry.dispose(); }); I.instanceMatrix.needsUpdate = true; I.computeBoundingSphere?.(); I.computeBoundingBox?.(); I.userData.samlet = L.length; scene.add(I); sparet += L.length - 1; }
  return sparet;
}
/** Delene i en gruppe → én geometri pr. materiale (i gruppens egne koordinater). */
export function samlGruppe(THREE, g) {
  g.updateMatrixWorld(true); const inv = new THREE.Matrix4().copy(g.matrixWorld).invert(), G = new Map(); let sparet = 0;
  g.traverse((o) => { if (!enkel(o)) return; for (let p = o.parent; p && p !== g; p = p.parent) if (!p.visible || Object.keys(p.userData).length) return; const A = Object.keys(o.geometry.attributes); if (!A.includes("position") || !A.includes("normal") || A.some((k) => !["position", "normal", "uv"].includes(k)) || Object.keys(o.geometry.morphAttributes || {}).length || o.geometry.drawRange.start || o.geometry.drawRange.count !== Infinity) return; const k = noegle(o) + A.includes("uv"); (G.get(k) || G.set(k, []).get(k)).push(o); });
  for (const L of G.values()) { if (L.length < 2) continue; const uv = !!L[0].geometry.attributes.uv; let n = 0, m = 0; for (const o of L) { n += o.geometry.attributes.position.count; m += o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count; }
    const P = new Float32Array(n * 3), N = new Float32Array(n * 3), U = uv ? new Float32Array(n * 2) : null, X = n > 65535 ? new Uint32Array(m) : new Uint16Array(m), v = new THREE.Vector3(), M = new THREE.Matrix4(), Q = new THREE.Matrix3(); let a = 0, b = 0;
    for (const o of L) { const q = o.geometry, p = q.attributes.position, r = q.attributes.normal; M.multiplyMatrices(inv, o.matrixWorld); Q.getNormalMatrix(M); const spejl = M.determinant() < 0;
      for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).applyMatrix4(M); P.set([v.x, v.y, v.z], (a + i) * 3); v.fromBufferAttribute(r, i).applyMatrix3(Q).normalize(); N.set([v.x, v.y, v.z], (a + i) * 3); if (uv) U.set([q.attributes.uv.getX(i), q.attributes.uv.getY(i)], (a + i) * 2); }
      const c = q.index ? q.index.count : p.count, id = (i) => (q.index ? q.index.getX(i) : i); for (let i = 0; i < c; i += 3) { X[b + i] = a + id(i); X[b + i + 1] = a + id(i + (spejl ? 2 : 1)); X[b + i + 2] = a + id(i + (spejl ? 1 : 2)); } a += p.count; b += c; }
    const B = new THREE.BufferGeometry(); B.setAttribute("position", new THREE.BufferAttribute(P, 3)); B.setAttribute("normal", new THREE.BufferAttribute(N, 3)); if (uv) B.setAttribute("uv", new THREE.BufferAttribute(U, 2)); B.setIndex(new THREE.BufferAttribute(X, 1)); const o = new THREE.Mesh(B, L[0].material); o.castShadow = L[0].castShadow; o.receiveShadow = L[0].receiveShadow; g.add(o); for (const q of L) { q.parent.remove(q); q.geometry.dispose(); } sparet += L.length - 1; }
  return sparet;
}
/** Hele scenen: grupper uden særlige roller lægges sammen, og løse kasser samles. */
export function samlScene(THREE, scene, fri = new Set()) { let n = 0; for (const o of [...scene.children]) if (o.isGroup && o.visible) n += samlGruppe(THREE, o); return n + samlKasser(THREE, scene, fri); }
/** Oversæt scenens grafikprogrammer uden at vente på dem i hovedtråden. → true, når de er klar (eller efter højst 6 s); false, hvis visningen er lukket imens. */
export function varmOp(renderer, scene, cam, signal, max = 6000) {
  let M; try { M = [...renderer.compile(scene, cam)]; } catch { return Promise.resolve(!signal?.aborted); }
  const t0 = performance.now(), faerdig = (x) => { const p = renderer.properties?.get(x)?.currentProgram; return !p?.isReady || p.isReady(); };
  return new Promise((ud) => { const se = () => { if (signal?.aborted) return ud(false); M = M.filter((x) => !faerdig(x)); if (!M.length || performance.now() - t0 > max) return ud(true); setTimeout(se, 16); }; setTimeout(se, 0); });
}
