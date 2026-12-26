// Det, der får 3D-huset til at stå i virkeligheden: rigtige græsstrå, marker og levende hegn ud mod horisonten, og ruder, der spejler haven.
// Kun pynt (userData.deco): aldrig med i tegninger, mængder eller soltimer. Mål i mm, y = op.
const rnd = (n) => { const x = Math.sin(n * 91.7 + 3.1) * 43758.5453; return x - Math.floor(x); };
export const JORD = -160;

/** Hvor mange græstuer kan enheden klare? Små og svage enheder får færre. */
export function antalTuer({ touch = false, kerner = 8, bredde = 1200 } = {}) { return kerner <= 4 || (touch && bredde < 500) ? 14000 : touch ? 24000 : 42000; }

/** Pladser til tuerne: tæt ved huset og tyndere ud mod radius. optaget(x, z) = der ligger noget på jorden. Returnerer [x, z, størrelse, frø …]. Ren funktion. */
export function tuePladser(n, r, optaget = () => false) {
  const ud = []; for (let i = 0; i < n; i++) { const u = (i * 0.7548776662466927) % 1, v = (i * 0.5698402909980532) % 1, d = r * Math.sqrt(u) , a = v * Math.PI * 2, x = Math.cos(a) * d + (rnd(i) - 0.5) * 130, z = Math.sin(a) * d + (rnd(i + 0.5) - 0.5) * 130, kant = 1 - Math.max(0, (d / r - 0.62) / 0.38); if (kant < 0.12 || optaget(x, z)) continue; ud.push(x, z, 0.35 + 0.65 * kant, rnd(i + 0.25)); }
  return ud;
}

/**
 * Set lige oppefra: hvor ligger der noget på jorden (hus, fliser, bede, veje)? Tegnes én gang af grafikkortet, så alt kommer med uden særregler.
 * skjul = objekter, der ikke tæller (jord, himmel). Returnerer optaget(x, z) i forhold til midten.
 */
export function jordMaske(THREE, renderer, scene, { cx, cz, r, skjul = [] }) {
  const N = 512, rt = new THREE.WebGLRenderTarget(N, N, { generateMipmaps: false }), cam = new THREE.OrthographicCamera(-r, r, r, -r, 0, 520), bag = scene.background, fog = scene.fog, var0 = skjul.map((o) => o.visible), om = scene.overrideMaterial;
  cam.position.set(cx, JORD + 460, cz); cam.up.set(0, 0, -1); cam.lookAt(cx, JORD, cz); cam.updateMatrixWorld(); skjul.forEach((o) => (o.visible = false)); scene.background = new THREE.Color(0); scene.fog = null; const hvid = new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide }); scene.overrideMaterial = hvid;
  const auto = renderer.shadowMap.autoUpdate, ny = renderer.shadowMap.needsUpdate; renderer.shadowMap.autoUpdate = false; renderer.shadowMap.needsUpdate = false; const px = new Uint8Array(N * N * 4);
  try { renderer.setRenderTarget(rt); renderer.clear(); renderer.render(scene, cam); renderer.readRenderTargetPixels(rt, 0, 0, N, N, px); } finally { renderer.setRenderTarget(null); renderer.shadowMap.autoUpdate = auto; renderer.shadowMap.needsUpdate = ny; scene.overrideMaterial = om; scene.background = bag; scene.fog = fog; skjul.forEach((o, i) => (o.visible = var0[i])); rt.dispose(); hvid.dispose(); }
  return (x, z) => { const i = Math.round((x / r / 2 + 0.5) * N), j = Math.round((0.5 - z / r / 2) * N); return i < 0 || j < 0 || i >= N || j >= N || px[(j * N + i) * 4] > 40; };
}

/** Græsstrå omkring huset som ét samlet tegnekald. Farven følger plænens, spidserne er lysere, og strået er halvt gennemsigtigt for solen. */
export function graesstraa(THREE, { cx, cz, r, n, optaget, farve = 0x636b3f }) {
  const P = [], C = [], B = 11; for (let b = 0; b < B; b++) { const a = rnd(b + 1) * 6.283, d = 95 * Math.sqrt(rnd(b + 2)), x = Math.cos(a) * d, z = Math.sin(a) * d, v = rnd(b + 3) * 6.283, w = 6.2, h = 58 + rnd(b + 4) * 58, lx = (rnd(b + 5) - 0.5) * 62, lz = (rnd(b + 6) - 0.5) * 62, dx = Math.cos(v) * w, dz = Math.sin(v) * w;
for (const [p, l] of [[[x - dx, -8, z - dz], 0.45], [[x + dx, -8, z + dz], 0.45], [[x + lx, h, z + lz], 1.3]]) { P.push(...p); C.push(l, l, l); } }
  const L = tuePladser(n, r, optaget), N = L.length / 4; if (!N) return null; const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(P, 3)); g.setAttribute("color", new THREE.Float32BufferAttribute(C, 3)); g.setAttribute("normal", new THREE.Float32BufferAttribute(P.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  const mt = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.9, envMapIntensity: 0.3 }), I = new THREE.InstancedMesh(g, mt, N), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), op = new THREE.Vector3(0, 1, 0), S = new THREE.Vector3(), V = new THREE.Vector3(), c = new THREE.Color(), f = new THREE.Color(farve), hsl = f.getHSL({});
  for (let i = 0; i < N; i++) { const [x, z, s, k] = L.slice(i * 4, i * 4 + 4), stor = 0.5 + 0.5 * Math.sin(x / 1700 + Math.sin(z / 2300) * 1.7) * Math.cos(z / 1900); M.compose(V.set(cx + x, JORD, cz + z), Q.setFromAxisAngle(op, k * 6.283), S.set(1.05, s * (0.72 + 0.6 * rnd(i + 0.7)), 1.05)); I.setMatrixAt(i, M); I.setColorAt(i, c.setHSL(hsl.h + (rnd(i + 0.3) - 0.5) * 0.06 - 0.018 * stor, hsl.s * (0.85 + 0.3 * rnd(i + 0.9)), hsl.l * (0.66 + 0.56 * rnd(i + 0.1) + 0.14 * stor))); }
  // Normalen peger op som plænens, så strå og jord får samme lys; lidt sol slipper igennem strået
  mt.onBeforeCompile = (s) => { s.fragmentShader = s.fragmentShader.replace("#include <normal_fragment_begin>", "vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;").replace("#include <opaque_fragment>", "outgoingLight *= 1.0 + 0.22 * vColor.g;\n#include <opaque_fragment>"); s.vertexShader = s.vertexShader.replace("#include <defaultnormal_vertex>", "vec3 transformedNormal = normalMatrix * vec3(0.0, 1.0, 0.0);"); };
  mt.customProgramCacheKey = () => "graesstraa"; I.receiveShadow = true; I.castShadow = false; I.userData.deco = I.userData.udenStreg = true; I.userData.natur = "graes"; I.frustumCulled = false; I.raycast = () => {}; return I;
}

/** Levende hegn og trægrupper ude i landskabet: ét tegnekald pr. træslags. fra/til = afstand fra huset i mm. */
export function hegnILandskabet(THREE, loev, { cx, cz, fra = 62000, til = 330000, n = 420 }) {
  const ud = []; for (let k = 0; k < 2; k++) {
    const K = []; for (let i = 0; i < 9; i++) { const a = i * 2.4 + k, d = 1500 * Math.sqrt((i + 0.4) / 9); K.push([Math.cos(a) * d, 900 + 4700 * rnd(i + k * 7), Math.sin(a) * d, 1250 + 600 * rnd(i * 3 + k)]); } const b = loev(THREE, K, { pr: 9, str: 1.25, farve: k ? 0x4c6034 : 0x5a6d3a, seed: 21 + k }), L = [];
    for (let i = 0; L.length < n / 2 && i < n * 3; i++) { const h = Math.floor(rnd(i * 0.37 + k) * 16), s = rnd(i * 1.13 + k * 3), a0 = h * 0.3927 + 0.2 * rnd(h + 0.5), R0 = fra + (til - fra) * rnd(h * 3.3 + 0.2) ** 1.25, retn = a0 + Math.PI / 2 + (rnd(h * 7.1) - 0.5) * 1.5, l = (s - 0.5) * (70000 + 120000 * rnd(h * 2.2)), x = Math.cos(a0) * R0 + Math.cos(retn) * l, z = Math.sin(a0) * R0 + Math.sin(retn) * l; if (Math.hypot(x, z) < fra || Math.hypot(x, z) > til * 1.2) continue; L.push([x + (rnd(i) - 0.5) * 2600, z + (rnd(i + 5) - 0.5) * 2600, 0.55 + 0.85 * rnd(i + 9)]); }
    const I = new THREE.InstancedMesh(b.geometry, b.material, L.length), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), op = new THREE.Vector3(0, 1, 0), S = new THREE.Vector3(), V = new THREE.Vector3(); L.forEach(([x, z, s], i) => I.setMatrixAt(i, M.compose(V.set(cx + x, JORD - 300, cz + z), Q.setFromAxisAngle(op, i * 1.9), S.set(s * 1.25, s, s * 1.25)))); I.userData.deco = I.userData.udenStreg = true; I.userData.natur = "hegn"; I.castShadow = false; I.receiveShadow = false; I.frustumCulled = false; I.raycast = () => {}; ud.push(I);
  }
  return ud;
}

/** Marker i den store jordflade: felter i græs, korn, stub og muld, der begynder fra-mm fra huset og toner ind. Koden sættes ind i græssets shader. */
export const markKode = (cx, cz, fra) => `
  { vec2 o = p - vec2(${cx.toFixed(1)}, ${cz.toFixed(1)}); float D = length(o), ude = smoothstep(${fra.toFixed(1)}, ${(fra * 1.35).toFixed(1)}, D + (rl(p / 9000.0) - 0.5) * 9000.0);
    if (ude > 0.0) { vec2 q = mat2(0.93, 0.37, -0.37, 0.93) * (p + 9000.0 * vec2(rl(p / 60000.0), rl(p / 60000.0 + 7.0))) / vec2(118000.0, 86000.0), id = floor(q), f = fract(q); float k = h2(id), sk = min(min(f.x, 1.0 - f.x) * 118.0, min(f.y, 1.0 - f.y) * 86.0), v = k * 6.283, w2 = fwidth(p.x) + fwidth(p.y);
      vec3 m = k < 0.34 ? vec3(0.150, 0.205, 0.070) : k < 0.56 ? vec3(0.420, 0.340, 0.150) : k < 0.72 ? vec3(0.235, 0.270, 0.095) : k < 0.86 ? vec3(0.330, 0.285, 0.165) : vec3(0.165, 0.120, 0.080);
      m *= 0.86 + 0.28 * rl(p / 7000.0) + 0.12 * (rl(p / 1500.0) - 0.5); float spor = abs(fract(dot(p, vec2(cos(v), sin(v))) / 12000.0) - 0.5); m *= 1.0 - 0.20 * smoothstep(0.035, 0.0, spor) * (1.0 - smoothstep(600.0, 3500.0, w2)); m = mix(m, vec3(0.105, 0.135, 0.055), smoothstep(2.4, 0.8, sk) * 0.75);
      c = mix(c, m * 1.12, ude); gH *= 1.0 - ude; } }`;

/** Ruderne spejler det, der faktisk står omkring huset. skjul() = husets egne dele. Kaldes igen, når solen er flyttet. */
export function spejling(THREE, renderer, scene, { x, y, z, skjul }) {
  let rt = null, pm = null;
  return {
    ny(mt) {
      const S = skjul().filter((o) => o.visible), ck = new THREE.WebGLCubeRenderTarget(192, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter }), k = new THREE.CubeCamera(200, 900000, ck); k.position.set(x, y, z); scene.add(k); S.forEach((o) => (o.visible = false)); const gl = renderer.shadowMap.needsUpdate, env = mt.envMap;
      try { renderer.shadowMap.needsUpdate = true; k.update(renderer, scene); pm ||= new THREE.PMREMGenerator(renderer); const ny = pm.fromCubemap(ck.texture); mt.envMap = ny.texture; rt?.dispose(); rt = ny; } catch (e) { mt.envMap = env; console.warn("spejling i ruder", e); } finally { S.forEach((o) => (o.visible = true)); scene.remove(k); ck.dispose(); renderer.shadowMap.needsUpdate = true; void gl; }
      mt.needsUpdate = !env; },
    luk() { rt?.dispose(); pm?.dispose(); rt = pm = null; },
  };
}
