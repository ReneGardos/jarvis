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
      const S = skjul().filter((o) => o.visible), ck = new THREE.WebGLCubeRenderTarget(matchMedia("(pointer: coarse)").matches ? 256 : 512, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter }), k = new THREE.CubeCamera(200, 900000, ck); k.position.set(x, y, z); scene.add(k); S.forEach((o) => (o.visible = false)); const gl = renderer.shadowMap.needsUpdate, env = mt.envMap;
      try { renderer.shadowMap.needsUpdate = true; k.update(renderer, scene); pm ||= new THREE.PMREMGenerator(renderer); const ny = pm.fromCubemap(ck.texture); mt.envMap = ny.texture; rt?.dispose(); rt = ny; } catch (e) { mt.envMap = env; console.warn("spejling i ruder", e); } finally { S.forEach((o) => (o.visible = true)); scene.remove(k); ck.dispose(); renderer.shadowMap.needsUpdate = true; void gl; }
      mt.needsUpdate = !env; },
    luk() { rt?.dispose(); pm?.dispose(); rt = pm = null; },
  };
}

/** Klip en mangekant (a, b, …) til halvplanet, hvor f(p) >= 0. Alle tal i punktet følger med. */
const halv = (P, f) => { const ud = []; P.forEach((p, i) => { const q = P[(i + 1) % P.length], a = f(p), c = f(q); if (a >= 0) ud.push(p); if (a >= 0 !== c >= 0) { const t = a / (a - c); ud.push(p.map((v, k) => v + (q[k] - v) * t)); } }); return ud; };
/** Hvor ligger hver tagsten? tri = tagfladens trekanter [x, y, z …] (y = op). Returnerer pr. plan { u, s, n, D, W, L: [[a, b, længde]] hele sten, S: [[a, b, længde]] sten, der skal skæres til, Z: [{ P: 3 hjørner, f: [halvplaner] }] }: a langs rækken, b op ad taget.
 *  Ved skotrender, grater og skrå gavle skæres stenene langs kanten; ved tagfoden stikker de ud. Ren funktion. */
export function stenPladser(tri, { W = 300, C = 340, ud = 45, max = 9000 } = {}) {
  const pl = new Map(), sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], kr = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], alle = [];
  for (let i = 0; i + 8 < tri.length; i += 9) { const p = [0, 3, 6].map((k) => Array.from(tri.slice(i + k, i + k + 3))); let n = kr(sub(p[1], p[0]), sub(p[2], p[0])); const l = Math.hypot(...n); if (l < 1000) continue; n = n.map((v) => v / l); if (n[1] < 0) n = n.map((v) => -v); const D = dot(n, p[0]); const q = [...pl.values()].find((z) => dot(z.n, n) > 0.99995 && p.every((v) => Math.abs(dot(z.n, v) - z.D) < 12)) || { n, D, T: [] }; if (!q.T.length) pl.set(pl.size, q); q.T.push(p); alle.push({ p, q }); }
  /* hvad ligger der på den anden side af kanten? 0 = samme flade, 1 = skotrende, 2 = grat eller rygning, 3 = fri kant */
  const paa = (m, a, b) => { const e = sub(b, a), l2 = dot(e, e); if (l2 < 25) return false; const t = Math.max(0, Math.min(1, dot(sub(m, a), e) / l2)); return Math.hypot(...sub(m, a.map((v, k) => v + e[k] * t))) < 14; };
  const nabo = (t, q, a, b) => { const m = a.map((v, k) => (v + b[k]) / 2); let ud = 3; for (const z of alle) if (z.p !== t && z.p.some((c, k) => paa(m, c, z.p[(k + 1) % 3]))) { if (z.q === q) return 0; const mid = z.p[0].map((v, k) => (v + z.p[1][k] + z.p[2][k]) / 3); ud = dot(q.n, mid) - q.D > 2 ? 1 : 2; } return ud; };
  const ud2 = []; let antal = 0;
  for (const pq of pl.values()) {
    const { n, D, T } = pq; if (n[1] < 0.25 || n[1] > 0.985) continue;
    const h = Math.hypot(n[0], n[2]), u = [n[2] / h, 0, -n[0] / h], s = kr(n, u).map((v, _, q) => (q[1] < 0 ? -v : v)), L0 = C + 85, L = [], S = [], Z = [];
    for (const t of T) { const P = t.map((p) => [dot(p, u), dot(p, s)]), vend = Math.sign((P[1][0] - P[0][0]) * (P[2][1] - P[0][1]) - (P[1][1] - P[0][1]) * (P[2][0] - P[0][0])) || 1;
      Z.push({ P, f: P.map((a, k) => { const b = P[(k + 1) % 3], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, slags = nabo(t, pq, t[k], t[(k + 1) % 3]), foden = slags === 3 && Math.abs(b[1] - a[1]) < l * 0.03, d = slags === 0 ? 0.5 : slags === 1 ? -55 : slags === 2 ? 0 : foden ? ud + 25 : 12, x = (-(b[1] - a[1]) / l) * vend, y = ((b[0] - a[0]) / l) * vend; return { g: (p) => (p[0] - a[0]) * x + (p[1] - a[1]) * y + d, slags }; }) }); }
    const A = Z.flatMap((z) => z.P.map((p) => p[0])), B = Z.flatMap((z) => z.P.map((p) => p[1])), a0 = Math.min(...A), a1 = Math.max(...A), b0 = Math.min(...B), b1 = Math.max(...B), nk = Math.max(1, Math.round((a1 - a0) / W)), w = (a1 - a0) / nk;
    const areal = (P) => Math.abs(P.reduce((q, p, i) => { const r = P[(i + 1) % P.length]; return q + p[0] * r[1] - r[0] * p[1]; }, 0)) / 2;
    for (let j = 0; b0 - ud + j * C < b1 - 40 && antal < max; j++) for (let i = 0; i < nk && antal < max; i++) {
      const a = a0 + (i + 0.5) * w, b = b0 - ud + j * C, f = Math.min(1, (b1 - b) / L0), R = [[a - w / 2, b], [a + w / 2, b], [a + w / 2, b + L0 * f], [a - w / 2, b + L0 * f]], inde = Z.reduce((q, z) => { let P = R; for (const { g } of z.f) if (P.length) P = halv(P, g); return q + (P.length > 2 ? areal(P) : 0); }, 0), hel = w * L0 * f;
      if (inde < hel * 0.02) continue; (inde > hel * 0.985 ? L : S).push([a, b, f]); antal++;
    }
    ud2.push({ n, D, u, s, W: w, L, S, Z });
  }
  return ud2;
}
/** Rigtige tagsten oven på tagfladen: buede sten, der overlapper, med tykkelse og skygge. slags: vinge (tegl), beton (dobbelt bølge) eller skifer (flad). */
export function tagsten(THREE, tri, { farve, slags = "beton", clips = [], blank = false, fin = true }) {
  const PL = stenPladser(tri, { skifer: { W: 300, C: 250 }, boelge: { W: 354, C: 1000 } }[slags] || {}), n = PL.reduce((s, p) => s + p.L.length, 0); if (!n && !PL.some((p) => p.S.length)) return null;
  const S = slags === "skifer" ? 2 : fin ? 10 : 6, bo = slags === "boelge", C = slags === "skifer" ? 250 : bo ? 1000 : 340, L0 = C + 85, t = slags === "skifer" ? 9 : bo ? 7 : 24, loeft = slags === "skifer" || bo ? 14 : 34, f = (x) => (slags === "vinge" ? 25 * Math.sin((x - 0.12) * 6.2832) + 9 * Math.cos(x * 12.566) : bo ? 24 * Math.cos((x + 0.25) * 12.566) : slags === "beton" ? 15 * Math.cos((x + 0.25) * 12.566) : 0) + 30, P = [], q = (a, b, c, d) => P.push(...a, ...c, ...b, ...a, ...d, ...c);
  for (let i = 0; i < S; i++) { const x0 = i / S - 0.5, x1 = (i + 1) / S - 0.5, X = (x) => x * 1.03, y0 = f(x0), y1 = f(x1); q([X(x0), y0 + loeft, 0], [X(x1), y1 + loeft, 0], [X(x1), y1 + 2, L0], [X(x0), y0 + 2, L0]); q([X(x0), y0 + loeft - t, 0], [X(x1), y1 + loeft - t, 0], [X(x1), y1 + loeft, 0], [X(x0), y0 + loeft, 0]); }
  const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(P, 3));
  const mt = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: blank ? 0.28 : 0.88, side: THREE.DoubleSide, clippingPlanes: clips }), I = new THREE.InstancedMesh(g, mt, Math.max(1, n)), M = new THREE.Matrix4(), c = new THREE.Color(), F = new THREE.Color(farve), F2 = F.lerp(new THREE.Color(1.06, 1, 0.92).multiplyScalar(F.r * 0.3 + F.g * 0.59 + F.b * 0.11), slags === "vinge" ? 0.34 : 0.6), graa = new THREE.Color().setRGB(F2.r * 0.86, F.g * 0.98, F.b * 0.72); let k = 0;
  for (const { n: N, D, u: u0, s, W, L } of PL) { const hs = u0[0] * (N[1] * s[2] - N[2] * s[1]) + u0[1] * (N[2] * s[0] - N[0] * s[2]) + u0[2] * (N[0] * s[1] - N[1] * s[0]) < 0 ? -1 : 1, u = u0.map((v) => v * hs); for (const [a1, b, sk1] of L) { const a = a1 * hs;   // højrehåndet, ellers vender stenene lyset forkert
    const r = rnd(k * 0.731 + 0.2), r2 = rnd(k * 1.37 + 0.6), sk = (r2 - 0.5) * 7; M.set(u[0] * W, N[0], s[0] * sk1, u[0] * a + s[0] * (b + sk) + N[0] * D, u[1] * W, N[1], s[1] * sk1, u[1] * a + s[1] * (b + sk) + N[1] * D, u[2] * W, N[2], s[2] * sk1, u[2] * a + s[2] * (b + sk) + N[2] * D, 0, 0, 0, 1); I.setMatrixAt(k, M);
    const pl = 0.5 + 0.5 * Math.sin(a / 1400 + Math.sin(b / 900) * 2) * Math.cos(b / 1700 + a / 5000); c.copy(F).lerp(graa, 0.55 * pl * r2).multiplyScalar((slags === "vinge" ? 0.46 : 0.82) + (slags === "vinge" ? 0.50 : 0.30) * r); I.setColorAt(k++, c); } }
  // Sten ved skotrender, grater og skrå gavle skæres langs kanten
  const UD = [I], Q = [], QC = []; for (const { n: N, D, u, s, W, S: SK, Z } of PL) { const spejl = u[0] * (N[1] * s[2] - N[2] * s[1]) + u[1] * (N[2] * s[0] - N[0] * s[2]) + u[2] * (N[0] * s[1] - N[1] * s[0]) < 0; for (const [a, b, sk1] of SK) { const r = rnd(a * 0.013 + b * 0.007), r2 = rnd(a * 0.021 + 0.6); c.copy(F).lerp(graa, 0.25 * r2).multiplyScalar(((slags === "vinge" ? 0.46 : 0.82) + (slags === "vinge" ? 0.50 : 0.30) * r) * 0.92);
    for (let i = 0; i < P.length; i += 9) for (const z of Z) { let T3 = [0, 3, 6].map((k) => [a + P[i + k] * W, b + P[i + k + 2] * sk1, P[i + k + 1]]); for (const { g: hp } of z.f) if (T3.length) T3 = halv(T3, hp); for (let k = 1; k + 1 < T3.length; k++) for (const p of spejl ? [T3[0], T3[k + 1], T3[k]] : [T3[0], T3[k], T3[k + 1]]) { Q.push(u[0] * p[0] + s[0] * p[1] + N[0] * (D + p[2]), u[1] * p[0] + s[1] * p[1] + N[1] * (D + p[2]), u[2] * p[0] + s[2] * p[1] + N[2] * (D + p[2])); QC.push(c.r, c.g, c.b); } } } }
  if (Q.length) { const q = new THREE.BufferGeometry(); q.setAttribute("position", new THREE.Float32BufferAttribute(Q, 3)); q.setAttribute("color", new THREE.Float32BufferAttribute(QC, 3)); q.computeVertexNormals(); const o = new THREE.Mesh(q, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: blank ? 0.28 : 0.88, clippingPlanes: clips })); o.castShadow = fin; o.receiveShadow = true; o.userData.udenStreg = true; o.material.side = THREE.DoubleSide; o.frustumCulled = false; UD.push(o); }
  g.computeVertexNormals(); I.castShadow = fin; I.receiveShadow = true; I.frustumCulled = false; I.userData.natur = "tagsten"; I.userData.udenStreg = true;
  mt.onBeforeCompile = (sh) => { sh.vertexShader = "varying vec3 vL; varying float vK;\n" + sh.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\n vK = step(0.5, -normal.z); vL = vec3(position.x * 300.0, position.z, instanceMatrix[3].x + instanceMatrix[3].z);"); sh.fragmentShader = "varying vec3 vL; varying float vK;\nfloat th(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); vec4 h = fract(sin(vec4(dot(i, vec2(127.1, 311.7)), dot(i + vec2(1, 0), vec2(127.1, 311.7)), dot(i + vec2(0, 1), vec2(127.1, 311.7)), dot(i + vec2(1, 1), vec2(127.1, 311.7)))) * 43758.5453); return mix(mix(h.x, h.y, f.x), mix(h.z, h.w, f.x), f.y); }\n" + sh.fragmentShader.replace("#include <color_fragment>", "#include <color_fragment>\n { vec2 q = vL.xy + vL.z; diffuseColor.rgb *= 1.0 + 1.3 * vK; diffuseColor.rgb *= 0.80 + 0.26 * th(q / 34.0) + 0.16 * th(q / 7.0); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.20, 0.21, 0.13), smoothstep(0.80, 0.95, th(q / 21.0 + 4.0)) * 0.35 * smoothstep(60.0, 0.0, vL.y)); }"); };
  mt.customProgramCacheKey = () => "tagsten"; I.count = n; return UD;
}

/** Små blomster i plænen: bellis og mælkebøtter i klynger. */
export function plaeneblomster(THREE, { cx, cz, r, optaget, n = 420 }) {
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), op = new THREE.Vector3(0, 1, 0), V = new THREE.Vector3(), S = new THREE.Vector3(), L = []; for (let i = 0; L.length < n && i < n * 4; i++) { const k = Math.floor(rnd(i * 0.21) * 14), a = rnd(k + 0.3) * 6.283, d = r * 0.85 * Math.sqrt(rnd(k * 1.7 + 0.1)), x = Math.cos(a) * d + (rnd(i) + rnd(i + 3) - 1) * 1900, z = Math.sin(a) * d + (rnd(i + 1) + rnd(i + 4) - 1) * 1900; if (!optaget(x, z)) L.push([x, z, k % 3 === 0]); }
  return [false, true].map((gul) => { const T = L.filter((q) => q[2] === gul), I = new THREE.InstancedMesh(new THREE.CircleGeometry(gul ? 17 : 13, 9).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: gul ? 0xf2c21c : 0xfaf8f2, roughness: 0.8, side: THREE.DoubleSide }), Math.max(1, T.length)); T.forEach(([x, z], i) => I.setMatrixAt(i, M.compose(V.set(cx + x, JORD + 74 + 26 * rnd(i), cz + z), Q.setFromAxisAngle(new THREE.Vector3(rnd(i) - 0.5, 0, rnd(i + 2) - 0.5).normalize(), 0.35), S.set(1, 1, 1)))); void op; I.count = T.length; I.receiveShadow = true; I.frustumCulled = false; I.raycast = () => {}; I.userData.deco = I.userData.udenStreg = true; I.userData.natur = "blomster"; return I; });
}

/** En liste (bræt) langs A→B: bredde w vandret, højde h vinkelret på taget, forskudt ud (vandret retning) og op. */
export function braet(THREE, A, B, w, h, mt, { ud = null, ds = 0, op = 0 } = {}) {
  const d = B.clone().sub(A), L = d.length(); d.normalize(); const sd = new THREE.Vector3(0, 1, 0).cross(d).normalize(); if (ud && sd.dot(ud) < 0) sd.negate(); const n = d.clone().cross(sd).normalize(); if (n.y < 0) n.negate(); const z = sd.clone().cross(n), o = new THREE.Mesh(new THREE.BoxGeometry(w, h, L), mt);
  o.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(sd, n, z)); o.position.copy(A).add(B).multiplyScalar(0.5).addScaledVector(sd, ds).addScaledVector(n, op); o.castShadow = o.receiveShadow = true; return o;
}
/** Åben halvrund tagrende langs A→B; ud = retning væk fra huset. */
export function rende(THREE, A, B, ud, r, mt) {
  const P = [], q = (i, R) => { const v = Math.PI * i / 12; return [-Math.cos(v) * R, -Math.sin(v) * R]; }, pt = (E, [x, y]) => [E.x + ud.x * x, E.y + y, E.z + ud.z * x], f = (a, b) => { const [a0, a1, b0, b1] = [pt(A, a), pt(B, a), pt(A, b), pt(B, b)]; P.push(...a0, ...a1, ...b1, ...a0, ...b1, ...b0); };
  for (let i = 0; i < 12; i++) { f(q(i, r), q(i + 1, r)); for (const E of [A, B]) P.push(...pt(E, q(i, r)), ...pt(E, q(i + 1, r)), ...pt(E, [0, 0])); } for (const s of [0, 12]) { const [x] = q(s, r), m = [[x - 9, 4], [x + 9, 4], [x + 9, -12], [x - 9, -12]]; m.forEach((a, i) => f(a, m[(i + 1) % 4])); }   // vulst
  const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(P, 3)); g.computeVertexNormals(); const o = new THREE.Mesh(g, mt); o.castShadow = o.receiveShadow = true; return o;
}
/** Rygningssten lagt i forlængelse af hinanden, hver med et lille overlæg. */
export function rygning(THREE, A, B, farve, clips) {
  const d = B.clone().sub(A), L = d.length(), n = Math.max(1, Math.round(L / 380)), l = L / n, I = new THREE.InstancedMesh(new THREE.CylinderGeometry(98, 116, l + 45, 14), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.88, clippingPlanes: clips }), n), Q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize()), M = new THREE.Matrix4(), S = new THREE.Vector3(1, 1, 1), c = new THREE.Color(), F = new THREE.Color(farve);
  for (let i = 0; i < n; i++) { I.setMatrixAt(i, M.compose(A.clone().addScaledVector(d, (i + 0.5) / n), Q, S)); I.setColorAt(i, c.copy(F).multiplyScalar(0.8 + 0.3 * rnd(i * 0.7))); } I.castShadow = I.receiveShadow = true; I.frustumCulled = false; I.userData.udenStreg = true; return I;
}

/** Dørmåtte og en krukke ved hoveddøren. maatte og krukke = [x, y, z] på trinnet. */
export function indgang(THREE, loev, { maatte, krukke, ang }) {
  const g = new THREE.Group(), m = new THREE.Mesh(new THREE.BoxGeometry(820, 22, 480), new THREE.MeshStandardMaterial({ color: 0x4d4437, roughness: 1 })); m.position.set(maatte[0], maatte[1] + 11, maatte[2]); m.rotation.y = ang; g.add(m);
  const pr = [[0, 0], [120, 0], [128, 30], [165, 330], [178, 335], [178, 372], [150, 372], [145, 340], [0, 340]].map(([x, y]) => new THREE.Vector2(x, y)), k = new THREE.Mesh(new THREE.LatheGeometry(pr, 32), new THREE.MeshStandardMaterial({ color: 0x5f6061, roughness: 0.8, side: THREE.DoubleSide })); k.position.set(...krukke); g.add(k);
  const l = loev(THREE, [[0, 520, 0, 210], [70, 640, 40, 170], [-60, 690, -30, 150]], { pr: 70, str: 0.62, farve: 0x4c6a3a, seed: 91 }); l.position.set(...krukke); g.add(l);
  g.traverse((o) => { o.userData.deco = true; o.castShadow = o.receiveShadow = true; }); g.userData.noer = true; return g;
}
