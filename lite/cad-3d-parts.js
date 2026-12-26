// 3D-byggeklodser til Tegning: himmel, spejlinger, græs, gulve, træer og møbler. Alt i mm. THREE gives med, så filen kan testes uden WebGL.

/** Bløde spejlinger i glas, zink og tegl (ellers bliver metal sort). Laves én gang pr. renderer. */
export function envFor(THREE, renderer) {
  if (renderer.userEnv) return renderer.userEnv;
  const s = new THREE.Scene();
  const dome = skyDome(THREE, 50); dome.material.uniforms.low.value.set(0xb9b2a6); s.add(dome);   // neutral jord, ellers får hvide lofter et grønt skær
  const lamp = new THREE.Mesh(new THREE.SphereGeometry(5, 16, 12), new THREE.MeshBasicMaterial({ color: 0xffffff })); lamp.material.color.multiplyScalar(9); lamp.position.set(18, 26, 14); s.add(lamp);
  const p = new THREE.PMREMGenerator(renderer); renderer.userEnv = p.fromScene(s, 0.02).texture; p.dispose();
  return renderer.userEnv;
}

/** Himmel med overgang fra horisont til zenit, drivende skyer, dis og trærække i horisonten, jord under horisonten og sol med skær. */
export function skyDome(THREE, r) {
  const m = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { top: { value: new THREE.Color(0x3f7fc8) }, hor: { value: new THREE.Color(0xd3e3f0) }, low: { value: new THREE.Color(0x9fb089) }, sunD: { value: new THREE.Vector3(0.5, 0.6, 0.4) }, sunC: { value: new THREE.Color(0xfff1d0) }, sky: { value: 0.5 }, papir: { value: new THREE.Color(1, 1, 1) }, paP: { value: 0 } },
    vertexShader: "varying vec3 vD; void main(){ vD = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: `uniform vec3 top, hor, low, sunD, sunC; uniform float sky, paP; uniform vec3 papir; varying vec3 vD;
      float sh(vec2 p){ p = fract(p * vec2(0.1031, 0.1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
      float sn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(sh(i), sh(i + vec2(1, 0)), f.x), mix(sh(i + vec2(0, 1)), sh(i + vec2(1, 1)), f.x), f.y); }
      float fb(vec2 p){ float a = 0.5, s = 0.0; for (int i = 0; i < 5; i++) { s += a * sn(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p; a *= 0.5; } return s; }
      void main(){ vec3 d = normalize(vD), S = normalize(sunD); float h = d.y, s = max(dot(d, S), 0.0);
        vec3 c = h > 0.0 ? mix(hor, top, pow(smoothstep(0.0, 0.75, h), 0.55)) : mix(hor, low, smoothstep(0.0, -0.06, h));
        if (h > 0.015) {
          vec2 q = d.xz / (h + 0.12) * 1.15 + vec2(3.7, 1.9); float w = fb(q + 0.6 * fb(q * 0.7)), k = smoothstep(0.62 - 0.26 * sky, 0.92 - 0.26 * sky, w) * smoothstep(0.015, 0.16, h);
          float t = clamp((w - fb(q + S.xz * 0.16)) * 3.2 + 0.62, 0.0, 1.0);   // den side, der vender mod solen, er lysest
          c = mix(c, mix(hor * 0.74, hor * 1.12 + sunC * 0.30, t), k * 0.86); }
        c += sunC * (pow(s, 1800.0) * 7.0 + pow(s, 90.0) * 0.22 + pow(s, 8.0) * 0.13) * step(-0.02, h);
        float bak = 0.010 + 0.020 * fb(d.xz * 7.0) + 0.006 * sn(d.xz * 120.0);   // fjern trærække i dis
        c = mix(c, hor * vec3(0.40, 0.50, 0.38), 0.93 * smoothstep(bak + 0.0015, bak - 0.0015, h) * smoothstep(-0.05, -0.02, h));
        c = mix(c, papir * (0.90 + 0.10 * smoothstep(-0.5, 0.5, h)), paP);   // arkitektens papir i stedet for himmel
        gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const o = new THREE.Mesh(new THREE.SphereGeometry(r, 48, 32), m); o.raycast = () => {}; o.userData.deco = true; o.frustumCulled = false; o.renderOrder = -10;
  return o;
}

const NOISE = `varying vec3 vWP;
float h2(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float n2(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h2(i), h2(i + vec2(1, 0)), f.x), mix(h2(i + vec2(0, 1)), h2(i + vec2(1, 1)), f.x), f.y); }
`;
/** Relief: shaderen sætter gH (højde i mm) og gR (mere eller mindre ru), og lyset falder derefter. Fugerne ligger dybt, og brædderne har kant. */
export const RELIEF = `float gH = 0.0, gR = 0.0;
float rl(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); vec4 h = fract(sin(vec4(dot(i, vec2(127.1, 311.7)), dot(i + vec2(1, 0), vec2(127.1, 311.7)), dot(i + vec2(0, 1), vec2(127.1, 311.7)), dot(i + vec2(1, 1), vec2(127.1, 311.7)))) * 43758.5453); return mix(mix(h.x, h.y, f.x), mix(h.z, h.w, f.x), f.y); }
vec3 relief(vec3 p, vec3 n){ vec3 sx = dFdx(p), sy = dFdy(p), a = cross(sy, n), b = cross(n, sx); float e = dot(sx, a); vec3 g = sign(e) * (dFdx(gH) * a + dFdy(gH) * b); return normalize(abs(e) * n - clamp(g, -1.6 * abs(e), 1.6 * abs(e))); }
`;
export const medRelief = (frag) => RELIEF + frag.replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\n roughnessFactor = clamp(roughnessFactor + gR, 0.05, 1.0);").replace("#include <normal_fragment_maps>", "#include <normal_fragment_maps>\n normal = relief(-vViewPosition, normal);");

/** Et materiale, hvis farve males i shaderen ud fra verdenskoordinater. */
export function painted(THREE, key, color, code, o = {}, pexpr = "vWP.xz") {
  const m = new THREE.MeshStandardMaterial({ color, roughness: 0.9, ...o });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = "varying vec3 vWP;\n" + sh.vertexShader.replace("#include <worldpos_vertex>", "#include <worldpos_vertex>\n vWP = (modelMatrix * vec4(transformed, 1.0)).xyz;");
    sh.fragmentShader = NOISE + medRelief(sh.fragmentShader).replace("#include <color_fragment>", `#include <color_fragment>\n{ vec2 p = ${pexpr}; vec3 c = diffuseColor.rgb; ${code} diffuseColor.rgb = c; }`);
  };
  m.customProgramCacheKey = () => "cad-" + key;
  return m;
}
/** Græs: strå, tuer og slidte pletter. disC = farven på disen (deles med himlen), så plænen går i ét med horisonten. */
export function grass(THREE, disC = null, farve = 0x71903f) {
  const m = painted(THREE, "graes" + (disC ? "D" : ""), farve, `float w = fwidth(p.x) + fwidth(p.y), n = 1.0 - smoothstep(14.0, 70.0, w), f = 1.0 - smoothstep(260.0, 1500.0, w);
  float a = rl(p / 5200.0) * 0.6 + rl(p / 1300.0) * 0.4, t = rl(p / 240.0), u = rl(p / 75.0 + 9.0), s1 = rl(vec2(p.x + p.y * 0.35, p.y * 0.22 - p.x * 0.1) / 11.0), s2 = rl(vec2(p.x * 0.2, p.y) / 13.0 + 40.0);
  c *= 0.82 + 0.34 * mix(0.5, a, f); c *= 1.0 + (t - 0.5) * 0.30 * f + (u - 0.5) * 0.34 * (1.0 - smoothstep(60.0, 260.0, w)) + (max(s1, s2) - 0.6) * 0.75 * n;
  c = mix(c, c * vec3(1.32, 1.08, 0.72), smoothstep(0.52, 0.86, a) * 0.45 * f); gH = ((max(s1, s2) * 16.0 + u * 18.0) * n + t * 26.0 * (1.0 - smoothstep(50.0, 200.0, w)));`, { roughness: 1, envMapIntensity: 0.3 });
  return medDis(m, disC);
}
/** Lad en stor flade gå i ét med horisonten. Disen lægges på før farvekurven, så hurtig og fin tegning er ens. */
export function medDis(m, disC, noegle = "") {
  if (!disC) return m; const foer = m.onBeforeCompile, k = m.customProgramCacheKey.call(m);
  m.onBeforeCompile = (sh) => { foer(sh); sh.uniforms.disC = { value: disC }; sh.fragmentShader = "uniform vec3 disC;\n" + sh.fragmentShader.replace("#include <fog_fragment>", "").replace("#include <tonemapping_fragment>", "#ifdef USE_FOG\n gl_FragColor.rgb = mix(gl_FragColor.rgb, disC * vec3(0.44, 0.54, 0.42), smoothstep(fogNear * 1.4, fogFar * 1.5, vFogDepth));\n#endif\n#include <tonemapping_fragment>"); };
  m.customProgramCacheKey = () => k + "|dis" + noegle; return m;
}
/** Hæk: tætte små blade med dybde. */
export const hedge = (THREE) => painted(THREE, "haek", 0x46662f, `vec2 q = vec2(vWP.x + vWP.z, vWP.y * 1.1 + (vWP.x - vWP.z) * 0.12); float w = fwidth(q.x) + fwidth(q.y), f = 1.0 - smoothstep(40.0, 180.0, w), a = rl(q / 52.0), b = rl(q / 23.0 + 7.0), k = rl(q / 420.0);
  c *= 0.62 + 0.5 * k + ((a - 0.5) * 0.9 + (b - 0.5) * 0.6) * f; gH = (a * 46.0 + b * 16.0) * f + k * 60.0;`, { roughness: 0.95, envMapIntensity: 0.3 });
/** Havefliser af beton, 40 × 40 cm. */
export const paving = (THREE, farve) => painted(THREE, "havefliser", farve, `vec2 q = mod(p, 400.0), e = min(q, 400.0 - q); float aw = max(fwidth(p.x) + fwidth(p.y), 0.5), f = 1.0 - smoothstep(30.0, 130.0, aw), g = 1.0 - smoothstep(4.0, 6.0 + aw, min(e.x, e.y));
  c *= 0.86 + 0.2 * h2(floor(p / 400.0)) + 0.14 * (rl(p / 34.0) - 0.5) + 0.12 * (rl(p / 260.0) - 0.5); c *= 1.0 - 0.62 * g * f; gH = (-9.0 * g + rl(p / 9.0) * 0.8) * f;`, { roughness: 0.92 });
export const wood = (THREE, o) => painted(THREE, "traegulv", 0xc9a274, `float w = 140.0, i = floor(p.y / w), x = p.x + h2(vec2(i, 7.0)) * 2100.0, j = floor(x / 2100.0), aw = max(fwidth(p.y), 0.4);
  float g = max(1.0 - smoothstep(2.0, 2.0 + aw, mod(p.y, w)), 1.0 - smoothstep(2.0, 2.0 + aw, mod(x, 2100.0)));
  c *= 0.86 + 0.24 * h2(vec2(i, j)) + 0.07 * (n2(vec2(x / 260.0, p.y / 11.0)) - 0.5); c *= 1.0 - 0.45 * g * (1.0 - smoothstep(6.0, 30.0, aw)); gH = (-3.0 * g + rl(vec2(x / 190.0, p.y / 6.0)) * 0.5) * (1.0 - smoothstep(4.0, 20.0, aw)); gR = rl(vec2(x / 300.0, p.y / 14.0)) * 0.16 - 0.08;`, { roughness: 0.5, ...o });
export const tiles = (THREE, o) => painted(THREE, "fliser", 0xd5dade, `vec2 q = mod(p, 300.0); float aw = max(fwidth(p.x) + fwidth(p.y), 0.5), g = max(1.0 - smoothstep(4.0, 4.0 + aw, q.x), 1.0 - smoothstep(4.0, 4.0 + aw, q.y));
  c *= 0.95 + 0.08 * h2(floor(p / 300.0)); c = mix(c, vec3(0.42, 0.44, 0.46), g * 0.6 * (1.0 - smoothstep(20.0, 90.0, aw)));`, { roughness: 0.35, ...o });

const v3 = (THREE, hex) => { const c = new THREE.Color(hex); return `vec3(${c.r.toFixed(4)}, ${c.g.toFixed(4)}, ${c.b.toFixed(4)})`; };
const fl = (n) => Number(n).toFixed(1);
/**
 * Gulv i rigtigt mål ud fra en beskrivelse fra finishes.js ({ art, b, l, farve, fuge, farve2, forbandt }):
 * planker, sildeben, klinker, tern, terrazzo, beton og plane gulve. Mønsteret males i shaderen i mm.
 */
export function floorMat(THREE, s, o = {}) {
  const key = "gulv-" + [s.art, s.b, s.l, s.farve, s.fuge || 0, s.farve2 || 0, s.forbandt ? 1 : 0].join("-");
  if (s.art === "planke") return painted(THREE, key, s.farve, `float w = ${fl(s.b)}, L = ${fl(s.l)}, i = floor(p.y / w), x = p.x + h2(vec2(i, 7.0)) * L, j = floor(x / L), aw = max(fwidth(p.y), 0.4);
  float g = max(1.0 - smoothstep(1.5, 1.5 + aw, mod(p.y, w)), 1.0 - smoothstep(1.5, 1.5 + aw, mod(x, L)));
  c *= 0.88 + 0.2 * h2(vec2(i, j)) + 0.07 * (n2(vec2(x / 260.0, p.y / 11.0)) - 0.5); c *= 1.0 - 0.42 * g * (1.0 - smoothstep(6.0, 30.0, aw)); c *= 1.0 + 0.10 * (rl(vec2(x / 620.0, p.y / 24.0 + i * 3.0)) - 0.5); gH = (-2.6 * g + rl(vec2(x / 190.0, p.y / 6.0)) * 0.45) * (1.0 - smoothstep(4.0, 20.0, aw)); gR = rl(vec2(x / 300.0, p.y / 14.0)) * 0.16 - 0.08;`, { roughness: 0.55, ...o });
  if (s.art === "sildeben") return painted(THREE, key, s.farve, `float B = ${fl(s.b)}, L = ${fl(Math.round(s.l / s.b))}; vec2 q = vec2(p.x + p.y, p.y - p.x) * 0.70710678 / B, ci = floor(q), f = fract(q);
  float t = mod(ci.x - ci.y, 2.0 * L), aw = max(fwidth(q.x), fwidth(q.y)), e = 1.2 / B, g; vec2 id;
  if (t < L) { id = vec2(ci.x - t, ci.y); g = 1.0 - smoothstep(e, e + aw, min(f.y, 1.0 - f.y)); if (t < 0.5) g = max(g, 1.0 - smoothstep(e, e + aw, f.x)); if (t > L - 1.5) g = max(g, 1.0 - smoothstep(e, e + aw, 1.0 - f.x)); }
  else { float u = t - L; id = vec2(ci.x + 31.0, ci.y - (L - 1.0 - u)); g = 1.0 - smoothstep(e, e + aw, min(f.x, 1.0 - f.x)); if (u > L - 1.5) g = max(g, 1.0 - smoothstep(e, e + aw, f.y)); if (u < 0.5) g = max(g, 1.0 - smoothstep(e, e + aw, 1.0 - f.y)); c *= 0.94; }
  c *= 0.88 + 0.22 * h2(id) + 0.05 * (n2(p / vec2(9.0, 140.0)) - 0.5); c *= 1.0 - 0.45 * g * (1.0 - smoothstep(0.08, 0.5, aw));`, { roughness: 0.5, ...o });
  if (s.art === "klinke") return painted(THREE, key, s.farve, `vec2 sz = vec2(${fl(s.l)}, ${fl(s.b)}); float row = floor(p.y / sz.y); vec2 pp = vec2(p.x + ${s.forbandt ? "mod(row, 2.0) * sz.x * 0.5" : "0.0"}, p.y), q = mod(pp, sz);
  float aw = max(fwidth(p.x) + fwidth(p.y), 0.5), g = max(1.0 - smoothstep(3.0, 3.0 + aw, min(q.x, sz.x - q.x)), 1.0 - smoothstep(3.0, 3.0 + aw, min(q.y, sz.y - q.y)));
  c *= 0.95 + 0.08 * h2(floor(pp / sz)) + 0.05 * (n2(p / 170.0) - 0.5); c = mix(c, ${v3(THREE, s.fuge || 0x8f9499)}, g * 0.8 * (1.0 - smoothstep(20.0, 120.0, aw))); gH = -2.2 * g * (1.0 - smoothstep(8.0, 40.0, aw)); gR = g * 0.5;`, { roughness: 0.32, ...o });
  if (s.art === "tern") return painted(THREE, key, s.farve, `vec2 ci = floor(p / ${fl(s.b)}), q = mod(p, ${fl(s.b)}); float aw = max(fwidth(p.x) + fwidth(p.y), 0.5), g = max(1.0 - smoothstep(1.5, 1.5 + aw, q.x), 1.0 - smoothstep(1.5, 1.5 + aw, q.y));
  float far = smoothstep(60.0, 220.0, aw); c = mix(mix(c, ${v3(THREE, s.farve2 || 0x24272b)}, mod(ci.x + ci.y, 2.0)), mix(c, ${v3(THREE, s.farve2 || 0x24272b)}, 0.5), far); c = mix(c, ${v3(THREE, s.fuge || 0x777b7f)}, g * 0.7 * (1.0 - far));`, { roughness: 0.3, ...o });
  if (s.art === "terrazzo") return painted(THREE, key, s.farve, `float a = n2(p / 26.0), b2 = n2(p / 41.0 + 17.0), d2 = n2(p / 15.0 + 51.0), far = smoothstep(8.0, 40.0, fwidth(p.x) + fwidth(p.y));
  vec3 k = c; k = mix(k, vec3(0.16, 0.15, 0.14), smoothstep(0.72, 0.78, a)); k = mix(k, vec3(0.55, 0.36, 0.26), smoothstep(0.74, 0.8, b2)); k = mix(k, vec3(0.93, 0.92, 0.88), smoothstep(0.76, 0.82, d2)); c = mix(k, c * 0.94, far);`, { roughness: 0.28, ...o });
  if (s.art === "beton") return painted(THREE, key, s.farve, `c *= 0.9 + 0.16 * n2(p / 900.0) + 0.06 * n2(p / 70.0);`, { roughness: 0.4, ...o });
  return painted(THREE, key, s.farve, `c *= 0.96 + 0.07 * n2(p / ${s.ru ? "6.0" : "400.0"});`, { roughness: s.ru ? 1 : 0.6, ...o });
}
/**
 * Vægbeklædning på en lodret flade: maling, fliser (b × h mm) eller lameller. langsX = fladen løber langs x (nord/syd-vægge), ellers langs z.
 */
export function wallMat(THREE, s, o = {}, langsX = true) {
  const pe = langsX ? "vec2(vWP.x, vWP.y)" : "vec2(vWP.z, vWP.y)", key = "vaeg-" + [s.art, s.b || 0, s.h || 0, s.farve, s.fuge || 0, s.forbandt ? 1 : 0, langsX ? "x" : "z"].join("-");
  if (s.art === "flise") return painted(THREE, key, s.farve, `vec2 sz = vec2(${fl(s.b)}, ${fl(s.h)}); float row = floor(p.y / sz.y); vec2 pp = vec2(p.x + ${s.forbandt ? "mod(row, 2.0) * sz.x * 0.5" : "0.0"}, p.y), q = mod(pp, sz);
  float aw = max(fwidth(p.x) + fwidth(p.y), 0.5), g = max(1.0 - smoothstep(1.5, 1.5 + aw, min(q.x, sz.x - q.x)), 1.0 - smoothstep(1.5, 1.5 + aw, min(q.y, sz.y - q.y)));
  c *= 0.96 + 0.06 * h2(floor(pp / sz)); c = mix(c, ${v3(THREE, s.fuge || 0xb9bcbe)}, g * 0.75 * (1.0 - smoothstep(12.0, 70.0, aw))); gH = -1.6 * g * (1.0 - smoothstep(6.0, 30.0, aw)); gR = g * 0.5;`, { roughness: s.blank ? 0.16 : 0.4, side: THREE.DoubleSide, ...o }, pe);
  if (s.art === "lamel") return painted(THREE, key, s.farve, `float q = mod(p.x, ${fl(s.b)}), aw = max(fwidth(p.x), 0.5), g = 1.0 - smoothstep(${fl(s.b * 0.3)}, ${fl(s.b * 0.3)} + aw, q); c *= 0.9 + 0.16 * h2(vec2(floor(p.x / ${fl(s.b)}), 3.0)); c = mix(c, vec3(0.03), g * (1.0 - smoothstep(8.0, 40.0, aw)) * 0.9);`, { roughness: 0.7, side: THREE.DoubleSide, ...o }, pe);
  return new THREE.MeshStandardMaterial({ color: s.farve, roughness: 0.92, side: THREE.DoubleSide, ...o });
}

const rnd = (n) => { const x = Math.sin(n * 127.1 + 11.7) * 43758.5453; return x - Math.floor(x); };
/** Et løvtræ med stamme, grene og blade. Bladene er ét samlet objekt, så det er hurtigt. Pynt: tæller aldrig med i solstudiet (userData.deco). */
export function tree(THREE, h, seed, blade = 5200, storBlad = 1) {
  const g = new THREE.Group(), V = (x, y, z) => new THREE.Vector3(x, y, z), up = V(0, 1, 0), bark = painted(THREE, "bark", 0x6a5a4a, `vec2 q = vec2(atan(vWP.x, vWP.z) * 60.0 + vWP.x + vWP.z, vWP.y * 0.25); float a = rl(q / 26.0); c *= 0.6 + 0.7 * a; gH = a * 16.0 * (1.0 - smoothstep(20.0, 80.0, fwidth(vWP.y)));`, { roughness: 1 });
  const gren = (a, b, r0, r1) => { const d = b.clone().sub(a), L = d.length(), o = new THREE.Mesh(new THREE.CylinderGeometry(r1, r0, L, 9), bark); o.position.copy(a).addScaledVector(d, 0.5); o.quaternion.setFromUnitVectors(up, d.normalize()); g.add(o); };
  const midt = V(h * 0.02 * (rnd(seed) - 0.5), h * 0.36, h * 0.02 * (rnd(seed + 2) - 0.5)); gren(V(0, -40, 0), midt, h * 0.032, h * 0.021);
  const klumper = []; for (let i = 0; i < 9; i++) { const a = i * 2.4 + seed, ud = i ? h * (0.13 + rnd(seed + i * 5) * 0.09) : 0, c = V(Math.cos(a) * ud, h * (i ? 0.5 + rnd(seed + i * 7) * 0.26 : 0.82), Math.sin(a) * ud); klumper.push([c, h * (0.13 + rnd(seed + i * 3) * 0.06)]); gren(midt, c, h * 0.012, h * 0.003); }
  // Blade på klumpernes overflade. Normalen peger ud fra kronen, så træet får blød lys- og skyggeside
  const N = blade, bl = new THREE.BufferGeometry(), hue = 0.235 + rnd(seed) * 0.045;
  bl.setAttribute("position", new THREE.Float32BufferAttribute([0, -1, 0, 0.55, 0, 0.12, 0, 1, 0, 0, -1, 0, 0, 1, 0, -0.55, 0, 0.12], 3)); bl.setAttribute("normal", new THREE.Float32BufferAttribute(Array(6).fill([0, 0, 1]).flat(), 3));
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.75, side: THREE.DoubleSide, envMapIntensity: 0.3 }), I = new THREE.InstancedMesh(bl, mat, N), aN = new Float32Array(N * 3), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), col = new THREE.Color(), kron = V(0, h * 0.6, 0);
  for (let i = 0; i < N; i++) { const s = seed * 91 + i, [c, r] = klumper[i % klumper.length], z = 2 * rnd(s) - 1, a = rnd(s + 0.31) * 6.2832, q = Math.sqrt(1 - z * z), d = V(q * Math.cos(a), z, q * Math.sin(a)), dyb = 0.62 + 0.46 * Math.sqrt(rnd(s + 0.57)), p = c.clone().addScaledVector(d, r * dyb);
    const n = p.clone().sub(kron).normalize().multiplyScalar(0.55).addScaledVector(d, 0.6); n.y += 0.18; n.normalize(); aN.set([n.x, n.y, n.z], i * 3);
    const k = storBlad * h * (0.013 + rnd(s + 0.77) * 0.011); E.set(rnd(s + 0.11) * 6.28, rnd(s + 0.22) * 6.28, rnd(s + 0.33) * 6.28); M.compose(p, Q.setFromEuler(E), V(k * 1.3, k, k)); I.setMatrixAt(i, M);
    I.setColorAt(i, col.setHSL(hue + (rnd(s + 0.44) - 0.5) * 0.05, 0.46 + rnd(s + 0.55) * 0.18, (0.115 + rnd(s + 0.66) * 0.10) * (0.5 + 0.6 * (dyb - 0.62) / 0.46 + 0.25 * Math.max(0, d.y)))); }
  bl.setAttribute("aN", new THREE.InstancedBufferAttribute(aN, 3)); g.add(I);
  mat.onBeforeCompile = (sh) => { sh.vertexShader = "attribute vec3 aN;\n" + sh.vertexShader.replace("#include <defaultnormal_vertex>", "vec3 transformedNormal = normalMatrix * aN;"); sh.fragmentShader = sh.fragmentShader.replace("#include <normal_fragment_maps>", "normal = normalize(vNormal);"); };
  mat.customProgramCacheKey = () => "cad-blade";
  const kerne = new THREE.MeshStandardMaterial({ color: 0x2c3f1a, roughness: 1, envMapIntensity: 0.2 }); for (const [c, r] of klumper) { const o = new THREE.Mesh(new THREE.IcosahedronGeometry(r * 0.6, 1), kerne); o.position.copy(c); g.add(o); }
  // Stamme og grene samles til ét objekt og de mørke kerner til ét: tre tegninger pr. træ i stedet for tyve
  for (const [mt, stamme] of [[bark, true], [kerne, false]]) { const pos = [], nor = [], v = new THREE.Vector3(), L = g.children.filter((o) => o.material === mt); for (const o of L) { o.updateMatrix(); const q = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry, A = q.attributes.position, B = q.attributes.normal; for (let i = 0; i < A.count; i++) { v.fromBufferAttribute(A, i).applyMatrix4(o.matrix); pos.push(v.x, v.y, v.z); v.fromBufferAttribute(B, i).applyQuaternion(o.quaternion); nor.push(v.x, v.y, v.z); } g.remove(o); o.geometry.dispose(); }
    const geo = new THREE.BufferGeometry(); geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3)); const o = new THREE.Mesh(geo, mt); o.userData.stamme = stamme; o.userData.udenStreg = true; g.add(o); }
  g.traverse((o) => { o.castShadow = true; o.receiveShadow = true; o.userData.deco = true; });
  return g;
}

/** Møbler bygget af rigtige dele. Lokale mål: x = bredde, z = dybde (ryggen mod −z), y = op. Ukendte typer bliver en klods. */
export function furniture(THREE, t, c, mat, pal = {}) {
  const g = new THREE.Group(), w = t.w, d = t.d, H = c.h, M = {};
  const m = (hex, o = {}) => (M[hex + JSON.stringify(o)] ||= mat(hex, o));
  const b = (ww, hh, dd, x, y, z, mm) => { const o = new THREE.Mesh(new THREE.BoxGeometry(ww, hh, dd), mm); o.position.set(x, y + hh / 2, z); o.castShadow = o.receiveShadow = true; g.add(o); return o; };
  const cyl = (r, hh, x, y, z, mm, r2 = r) => { const o = new THREE.Mesh(new THREE.CylinderGeometry(r2, r, hh, 24), mm); o.position.set(x, y + hh / 2, z); o.castShadow = o.receiveShadow = true; g.add(o); return o; };
  const legs = (hh, mm, k = 50) => { for (const sx of [-1, 1]) for (const sz of [-1, 1]) b(k, hh, k, sx * (w / 2 - k), 0, sz * (d / 2 - k), mm); };
  const oak = m(pal.trae ?? 0xb98f62, { roughness: 0.6 }), dark = m(pal.metal ?? 0x2e3238, { roughness: 0.6 }), white = m(0xf3f3f0, { roughness: 0.5 }), steel = m(0xc3c8cc, { roughness: 0.3, metalness: 0.6 }), stone = m(pal.plade ?? 0x4b4f55, { roughness: 0.35 });
  const stof = m(pal.stof ?? 0x7a8590, { roughness: 0.95 }), stof2 = m(pal.stof2 ?? 0x8b97a2, { roughness: 0.95 }), front = m(pal.front ?? 0xe9e7e1, { roughness: 0.6 }), linned = m(pal.tekstil ?? 0xf3f3f0, { roughness: 0.9 });
  const fronts = (n, h0, h1, mm) => { const s = w / n; for (let i = 0; i < n; i++) { b(s - 8, h1 - h0 - 8, 18, -w / 2 + s * (i + 0.5), h0 + 4, d / 2, mm); b(s * 0.4, 10, 14, -w / 2 + s * (i + 0.5), h1 - 50, d / 2 + 14, dark); } };
  switch (t.type) {
    case "seng1": case "seng2": case "seng160": case "seng140": {
      b(w, 260, d, 0, 60, 0, oak); b(w - 40, 190, d - 60, 0, 320, 10, white); b(w + 60, 1000, 60, 0, 0, -d / 2, m(0x8d8478));
      b(w + 10, 90, d * 0.62, 0, 450, d * 0.18, m(0x7f93a3));
      const n = t.type === "seng1" ? 1 : 2; for (let i = 0; i < n; i++) b(w / n - 180, 120, 380, n === 1 ? 0 : (i ? 1 : -1) * w / 4, 500, -d / 2 + 290, white); break; }
    case "sofa": case "sofa2": case "lænestol": { const f = stof, f2 = stof2; b(w, 200, d, 0, 100, 0, f); b(w, H - 100, 200, 0, 100, -d / 2 + 100, f); for (const s of [-1, 1]) b(150, 460, d, s * (w / 2 - 75), 100, 0, f); const n = t.type === "sofa" ? 3 : t.type === "sofa2" ? 2 : 1, s = (w - 300) / n; for (let i = 0; i < n; i++) { b(s - 12, 150, d - 220, -w / 2 + 150 + s * (i + 0.5), 300, 100, f2); b(s - 30, 330, 130, -w / 2 + 150 + s * (i + 0.5), 440, -d / 2 + 260, f2); } legs(100, dark); break; }
    case "hjoernesofa": { const a = 950; b(w, 200, a, 0, 100, -d / 2 + a / 2, stof); b(a, 200, d - a, w / 2 - a / 2, 100, a / 2, stof); b(w, 680, 200, 0, 100, -d / 2 + 100, stof); b(200, 680, d, w / 2 - 100, 100, 0, stof); b(150, 460, a, -w / 2 + 75, 100, -d / 2 + a / 2, stof);
      for (let i = 0; i < 3; i++) { const s = (w - 350) / 3; b(s - 12, 150, a - 230, -w / 2 + 150 + s * (i + 0.5), 300, -d / 2 + a / 2 + 100, stof2); b(s - 30, 330, 130, -w / 2 + 150 + s * (i + 0.5), 440, -d / 2 + 260, stof2); } b(a - 230, 150, d - a - 20, w / 2 - a / 2 - 100, 300, a / 2, stof2); break; }
    case "rundbord": { cyl(w / 2, 40, 0, H - 40, 0, oak); cyl(60, H - 60, 0, 20, 0, dark, 45); cyl(w * 0.28, 20, 0, 0, 0, dark); for (let i = 0; i < 4; i++) { const a = (i * Math.PI) / 2 + Math.PI / 4, x = Math.cos(a) * (w / 2 + 150), z = Math.sin(a) * (w / 2 + 150); b(430, 40, 420, x, 430, z, oak); b(40, 430, 40, x, 0, z, dark); } break; }
    case "skaenk": case "kommode": { b(w, H - 160, d, 0, 160, 0, oak); legs(160, dark, 30); const n = t.type === "skaenk" ? 4 : 3; if (t.type === "skaenk") for (let i = 1; i < n; i++) b(6, H - 190, 6, -w / 2 + (w * i) / n, 175, d / 2, dark); else for (let i = 1; i < n; i++) b(w - 30, 6, 6, 0, 160 + ((H - 160) * i) / n, d / 2, dark); break; }
    case "taeppe": b(w, 12, d, 0, 0, 0, m(pal.taeppe ?? 0xcfc8ba, { roughness: 1 })); b(w - 240, 14, d - 240, 0, 0, 0, m(pal.tekstil ?? 0xe9e4da, { roughness: 1 })); break;
    case "gulvlampe": cyl(150, 20, 0, 0, 0, dark); cyl(12, H - 260, 0, 20, 0, dark); cyl(190, 240, 0, H - 240, 0, m(0xf6ead0, { emissive: 0x4a3a1c, roughness: 0.9 }), 130); break;
    case "pendel": { const y = 1500 - 0; cyl(4, 2500 - y - 300, 0, y + 300, 0, dark); cyl(w / 2, 300, 0, y, 0, dark, 60); cyl(w / 2 - 30, 12, 0, y - 4, 0, m(0xfff0c8, { emissive: 0x6a5220, roughness: 0.6 })); break; }
    case "plante": { cyl(170, 380, 0, 0, 0, m(0xb9b2a6, { roughness: 0.9 }), 210); cyl(14, 500, 0, 380, 0, m(0x5b4a38, { roughness: 1 })); const lf = m(0x4f7a4a, { roughness: 0.9 }); for (let i = 0; i < 7; i++) { const a = i * 2.4, o = new THREE.Mesh(new THREE.IcosahedronGeometry(150 + (i % 3) * 45, 1), lf); o.position.set(Math.cos(a) * 130, 800 + (i % 4) * 130, Math.sin(a) * 130); o.castShadow = true; g.add(o); } break; }
    case "hoejskab": b(w, H, d - 20, 0, 0, -10, front); b(w - 80, 420, 14, 0, 950, d / 2 - 8, m(0x15171a, { roughness: 0.15 })); b(w - 80, 300, 14, 0, 1430, d / 2 - 8, m(0x15171a, { roughness: 0.2 })); b(w * 0.5, 10, 14, 0, 900, d / 2 + 8, dark); break;
    case "vaskeskab": b(w, 480, d - 30, 0, 330, -15, oak); b(w, 50, d, 0, 810, 0, white); for (const sx of [-1, 1]) { b(w / 2 - 160, 8, d - 160, sx * w / 4, 852, 10, m(0xdfe6ea, { roughness: 0.15 })); cyl(12, 170, sx * w / 4, 860, -d / 2 + 70, steel); } b(w, 750, 20, 0, 1150, -d / 2 + 12, m(0xcfe0ea, { roughness: 0.05, metalness: 0.6 })); break;
    case "badekarfrit": { const k = cyl(d / 2, H, 0, 0, 0, white, d / 2 - 60); k.scale.x = w / d; const v = cyl(d / 2 - 70, 12, 0, H - 30, 0, m(0xbcd6e2, { roughness: 0.1 })); v.scale.x = (w - 140) / (d - 140); cyl(14, 900, w / 2 + 60, 0, 0, steel); break; }
    case "haandklaede": for (let i = 0; i < 6; i++) b(w, 22, 22, 0, 500 + i * 130, -d / 2 + 40, steel); for (const sx of [-1, 1]) b(22, 700, 22, sx * (w / 2 - 11), 480, -d / 2 + 40, steel); b(w - 60, 380, 30, 0, 700, -d / 2 + 70, linned); break;
    case "sofabord": b(w, 40, d, 0, H - 40, 0, oak); b(w - 160, 20, d - 160, 0, 140, 0, oak); legs(H - 40, dark, 40); break;
    case "skrivebord": b(w, 30, d, 0, H - 30, 0, oak); legs(H - 30, dark, 45); b(560, 340, 30, 0, H + 110, -d / 2 + 160, dark); b(60, 120, 60, 0, H, -d / 2 + 160, dark); break;
    case "spisebord": case "spisebord4": case "spisebord8": { b(w, 40, d, 0, H - 40, 0, oak); legs(H - 40, oak, 70); const nc = t.type === "spisebord4" ? 2 : t.type === "spisebord8" ? 4 : 3; for (let i = 0; i < nc; i++) for (const s of [-1, 1]) { const x = -w / 2 + (w * (i + 0.5)) / nc, z = s * (d / 2 + 180); b(440, 40, 420, x, 430, z, dark); b(440, 380, 30, x, 470, z + s * 200, dark); for (const a of [-1, 1]) for (const e of [-1, 1]) b(28, 430, 28, x + a * 190, 0, z + e * 180, oak); } break; }
    case "koekken": { b(w, 760, d - 60, 0, 100, -20, white); b(w, 100, d - 120, 0, 0, -40, dark); fronts(Math.max(2, Math.round(w / 600)), 100, 860, front); b(w, 40, d + 20, 0, 860, 0, stone); b(500, 6, 400, -w / 2 + w * 0.18 + 260, 899, -20, steel); b(580, 8, 510, w / 2 - w * 0.25, 900, 0, m(0x111315, { roughness: 0.15 })); b(w, 700, 340, 0, 1450, -d / 2 + 170, white); break; }
    case "koekkenoe": b(w - 60, 860, d - 200, 0, 0, -60, pal.front !== undefined ? front : m(0x5b6a63, { roughness: 0.7 })); b(w, 40, d, 0, 860, 0, stone); break;
    case "komfur": case "opvask": case "vask": case "tumbler": { const dk = t.type === "komfur"; b(w, H, d, 0, 0, 0, dk ? steel : white); if (dk) { b(w - 80, 420, 14, 0, 200, d / 2, m(0x15171a, { roughness: 0.15 })); b(w, 8, d, 0, H, 0, m(0x111315, { roughness: 0.15 })); } else if (t.type !== "opvask") { const o = cyl(w * 0.3, 30, 0, H * 0.45, d / 2, m(0x3c4248, { roughness: 0.2 })); o.rotation.x = Math.PI / 2; } b(w - 20, 90, 16, 0, H - 110, d / 2, steel); break; }
    case "koeleskab": b(w, H, d - 20, 0, 0, -10, steel); b(w - 10, H * 0.62, 20, 0, H * 0.37, d / 2 - 10, steel); b(24, H * 0.4, 30, w / 2 - 60, H * 0.45, d / 2 + 12, dark); break;
    case "garderobe": b(w, H, d - 20, 0, 0, -10, white); fronts(Math.max(2, Math.round(w / 500)), 60, H - 10, m(0xe6e2da, { roughness: 0.6 })); break;
    case "natbord": b(w, H - 150, d, 0, 150, 0, oak); legs(150, dark, 35); cyl(60, 30, 0, H, 0, dark); cyl(110, 200, 0, H + 160, 0, m(0xf6ead0, { emissive: 0x3a2c14 }), 80); cyl(12, 140, 0, H + 30, 0, dark); break;
    case "tvbord": b(w, H - 120, d, 0, 120, 0, oak); legs(120, dark, 40); b(Math.min(w - 200, 1450), 820, 40, 0, H + 70, -40, m(0x0d0f12, { roughness: 0.12 })); b(400, 70, 200, 0, H, -40, dark); break;
    case "reol": { for (const s of [-1, 1]) b(25, H, d, s * (w / 2 - 12), 0, 0, oak); b(w, H, 12, 0, 0, -d / 2 + 6, oak); for (let i = 0; i < 6; i++) { const y = (i * (H - 25)) / 5; b(w - 50, 25, d, 0, y, 0, oak); if (i < 5) { let x = -w / 2 + 60; for (let k = 0; x < w / 2 - 160 - rnd(i) * 200; k++) { const bw = 24 + rnd(i * 9 + k) * 30, bh = 190 + rnd(i * 7 + k) * 80; b(bw, bh, 200, x, y + 25, -20, m([0x8c4a3a, 0x3f5a70, 0xd8c9a8, 0x5d6b52, 0x2f3238][k % 5])); x += bw + 3; } } } break; }
    case "toilet": b(w - 40, 420, 170, 0, 380, -d / 2 + 85, white); cyl(130, 380, 0, 0, d * 0.1, white, 175); { const s = cyl(190, 40, 0, 390, d * 0.12, white); s.scale.z = 1.2; } break;
    case "haandvask": b(w, 480, d - 40, 0, 300, -20, oak); b(w, 90, d, 0, 780, 0, white); cyl(12, 160, 0, 870, -d / 2 + 70, steel); b(20, 14, 140, 0, 1015, -d / 2 + 130, steel); b(w, 700, 20, 0, 1150, -d / 2 + 12, m(0xcfe0ea, { roughness: 0.03, metalness: 0.9 })); break;
    case "badekar": b(w, H, d, 0, 0, 0, white); b(w - 160, 20, d - 160, 0, H - 18, 0, m(0xbcd6e2, { roughness: 0.1 })); break;
    case "bruser": b(w, 30, d, 0, 0, 0, white); { const gl = m(0xbfe0ee, { transparent: true, opacity: 0.25, roughness: 0.05 }); b(12, 2000, d, w / 2, 30, 0, gl); b(w, 2000, 12, 0, 30, d / 2, gl); } cyl(10, 1900, 0, 200, -d / 2 + 40, steel); cyl(110, 14, 0, 2090, -d / 2 + 180, steel); break;
    case "radiator": b(w, H - 120, 60, 0, 120, 0, white); for (let x = -w / 2 + 50; x < w / 2; x += 60) b(24, H - 150, 14, x, 135, 34, white); break;
    default: b(w, H, d, 0, 0, 0, m(c.color, { roughness: 0.8 }));
  }
  return g;
}
