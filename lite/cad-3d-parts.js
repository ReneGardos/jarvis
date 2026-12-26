// 3D-byggeklodser til Tegning: himmel, spejlinger, græs, gulve, træer og møbler. Alt i mm. THREE gives med, så filen kan testes uden WebGL.
import { dele, farveAf, overflade } from "./familier.js";

/** Bløde spejlinger i glas, zink og tegl (ellers bliver metal sort). Laves én gang pr. renderer. */
export function envFor(THREE, renderer) {
  if (renderer.userEnv) return renderer.userEnv;
  const s = new THREE.Scene();
  const dome = skyDome(THREE, 50); dome.material.uniforms.low.value.set(0xb9b2a6); s.add(dome);   // neutral jord, ellers får hvide lofter et grønt skær
  const lamp = new THREE.Mesh(new THREE.SphereGeometry(5, 16, 12), new THREE.MeshBasicMaterial({ color: 0xffffff })); lamp.material.color.multiplyScalar(9); lamp.position.set(18, 26, 14); s.add(lamp);
  const p = new THREE.PMREMGenerator(renderer); renderer.userEnv = p.fromScene(s, 0.02).texture; p.dispose();
  return renderer.userEnv;
}

/** Himmel med overgang fra horisont til zenit, jord under horisonten og en blød solskive. */
export function skyDome(THREE, r) {
  const m = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { top: { value: new THREE.Color(0x4f8fd0) }, hor: { value: new THREE.Color(0xdbe8f2) }, low: { value: new THREE.Color(0x9fb089) }, sunD: { value: new THREE.Vector3(0.5, 0.6, 0.4) }, sunC: { value: new THREE.Color(0xfff1d0) }, fjern: { value: 1 }, papir: { value: new THREE.Color(1, 1, 1) }, paP: { value: 0 } },
    vertexShader: "varying vec3 vD; void main(){ vD = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: `uniform vec3 top, hor, low, sunD, sunC; varying vec3 vD;
      float h2(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float n2(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h2(i), h2(i + vec2(1, 0)), f.x), mix(h2(i + vec2(0, 1)), h2(i + vec2(1, 1)), f.x), f.y); }
      float fb(vec2 p){ return n2(p) * 0.5 + n2(p * 2.1 + 7.0) * 0.27 + n2(p * 4.3 + 3.0) * 0.15 + n2(p * 9.1) * 0.08; }
      void main(){ vec3 d = normalize(vD); float h = d.y; vec3 c = h > 0.0 ? mix(hor, top, pow(smoothstep(0.0, 0.75, h), 0.65)) : mix(hor, low, smoothstep(0.0, -0.06, h));
        float s = max(dot(d, normalize(sunD)), 0.0), lum = dot(hor, vec3(0.3, 0.6, 0.1));
        if (h > 0.02) { vec2 q = d.xz / (h + 0.22) * 1.5; float k = smoothstep(0.47, 0.78, fb(q + vec2(fb(q * 0.7 + 4.0) * 0.9, 0.0))) * smoothstep(0.03, 0.22, h); c = mix(c, (vec3(0.98, 0.98, 1.0) + sunC * 0.12) * min(1.0, lum * 1.25) * (0.86 + 0.14 * fb(q * 2.0)), k * 0.62); }
        c += sunC * (pow(s, 900.0) * 1.2 + pow(s, 14.0) * 0.16) * step(-0.02, h);
        vec2 az = normalize(d.xz); float bak = 0.006 + 0.016 * n2(az * 3.0 + 9.0) + 0.006 * n2(az * 40.0) + 0.0035 * n2(az * 130.0), nr = 0.001 + 0.013 * n2(az * 7.0 + 2.0) + 0.006 * n2(az * 60.0 + 5.0) + 0.003 * n2(az * 210.0);
        c = mix(c, mix(low * 0.62, hor, 0.62), smoothstep(bak + 0.0012, bak, h) * fjern); c = mix(c, mix(low * (0.42 + 0.16 * n2(az * 160.0)), hor, 0.3), smoothstep(nr + 0.0012, nr, h) * fjern);
        c = mix(c * 1.5, papir * (0.90 + 0.10 * smoothstep(-0.5, 0.5, h)), paP);   // arkitektens papir i stedet for himmel (Sted → udtryk)
        gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`.replace("uniform vec3 top", "uniform float fjern, paP; uniform vec3 papir; uniform vec3 top"),
  });
  const o = new THREE.Mesh(new THREE.SphereGeometry(r, 32, 20), m); o.raycast = () => {}; o.userData.deco = true; o.frustumCulled = false; o.renderOrder = -10;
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
export const grass = (THREE) => painted(THREE, "graes3", 0x758a55, `float w = fwidth(p.x) + fwidth(p.y), far = smoothstep(30.0, 260.0, w), vf = smoothstep(150.0, 900.0, w);
  float a = mix(n2(p / 5200.0) * 0.55 + n2(p / 1300.0) * 0.45, 0.5, vf), t = n2(p / 340.0 + 31.0), b = n2(p / vec2(16.0, 46.0)) * 0.6 + n2(p / vec2(38.0, 13.0) + 9.0) * 0.4;
  c *= 0.84 + 0.30 * a; c *= 1.0 + (b - 0.5) * 0.95 * (1.0 - far) + (t - 0.5) * 0.22 * (1.0 - vf); c = mix(c, c * vec3(1.22, 1.08, 0.72), smoothstep(0.5, 0.95, t * 0.6 + a * 0.4) * 0.55); gH = (b * 22.0) * (1.0 - far) + t * 26.0 * (1.0 - vf);`, { roughness: 1 });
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
/** Løv som små billedflader med rigtige blade og huller imellem. Tegnes én gang i et lærred og bruges af alle træer og buske. */
let loevKort = null;
function loevTex(THREE) {
  if (loevKort) return loevKort; const c = document.createElement("canvas"); c.width = c.height = 256; const g = c.getContext("2d"); g.clearRect(0, 0, 256, 256);
  for (let i = 0; i < 95; i++) { const a = rnd(i * 1.7) * 6.283, r = 112 * Math.sqrt(rnd(i * 2.3 + 1)), x = 128 + Math.cos(a) * r, y = 128 + Math.sin(a) * r, l = 13 + rnd(i * 3.1) * 11, v = Math.round(150 + rnd(i * 4.9) * 105); g.save(); g.translate(x, y); g.rotate(rnd(i * 5.3) * 6.283); g.fillStyle = `rgb(${v},${v},${v})`; g.beginPath(); g.moveTo(-l, 0); g.quadraticCurveTo(0, -l * 0.62, l, 0); g.quadraticCurveTo(0, l * 0.62, -l, 0); g.fill(); g.strokeStyle = `rgba(90,90,90,.35)`; g.lineWidth = 1; g.beginPath(); g.moveTo(-l, 0); g.lineTo(l, 0); g.stroke(); g.restore(); }
  loevKort = new THREE.CanvasTexture(c); loevKort.anisotropy = 4; return loevKort;
}
/** Løvklynger samlet i ét net. klumper = [[x, y, z, radius]]. Normalerne peger ud fra klyngen, så kronen får blød form i lyset. */
export function loev(THREE, klumper, { pr = 26, str = 0.9, farve = 0x6f8f4a, seed = 1 } = {}) {
  const P = [], N = [], U = [], I = [], C = []; let k = seed * 13.7; const R = () => rnd((k += 1.37)), f = new THREE.Color(farve), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3();
  const my = klumper.reduce((s, m) => s + m[1], 0) / klumper.length;
  for (const [x, y, z, r] of klumper) for (let i = 0; i < pr; i++) { const a = R() * 6.283, u = R() * 2 - 1, d = r * (0.45 + 0.6 * Math.cbrt(R())), w = Math.sqrt(1 - u * u), n = [w * Math.cos(a), u, w * Math.sin(a)], c = [x + n[0] * d, y + n[1] * d * 0.85, z + n[2] * d], s = r * str * (0.7 + R() * 0.6) / 2, b = P.length / 3, lys = (0.72 + 0.4 * R()) * (0.8 + 0.2 * Math.max(-1, Math.min(1, (c[1] - my) / (r * 2.5) + n[1] * 0.6))); q.setFromEuler(e.set(R() * 6.283, R() * 6.283, R() * 6.283));
    for (const [X, Y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { v.set(X * s, Y * s, 0).applyQuaternion(q); P.push(c[0] + v.x, c[1] + v.y, c[2] + v.z); N.push(n[0], n[1] * 0.8 + 0.35, n[2]); U.push((X + 1) / 2, (Y + 1) / 2); C.push(f.r * lys, f.g * lys, f.b * lys); } I.push(b, b + 1, b + 2, b, b + 2, b + 3); }
  const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(P, 3)); g.setAttribute("normal", new THREE.Float32BufferAttribute(N, 3)); g.setAttribute("uv", new THREE.Float32BufferAttribute(U, 2)); g.setAttribute("color", new THREE.Float32BufferAttribute(C, 3)); g.setIndex(I);
  const mt = new THREE.MeshStandardMaterial({ map: loevTex(THREE), alphaTest: 0.45, vertexColors: true, side: THREE.DoubleSide, roughness: 1 });
  // Begge sider af et blad får kronens normal, ellers bliver halvdelen af bladene sorte
  mt.onBeforeCompile = (s) => { s.fragmentShader = s.fragmentShader.replace("#include <normal_fragment_begin>", "vec3 normal = normalize( vNormal ); vec3 nonPerturbedNormal = normal;").replace("#include <opaque_fragment>", "outgoingLight += diffuseColor.rgb * 0.16 * clamp( dot( outgoingLight, vec3( 2.0 ) ), 0.0, 1.0 );\n#include <opaque_fragment>"); };
  const o = new THREE.Mesh(g, mt); o.castShadow = o.receiveShadow = true; o.userData.deco = true; return o;
}
/** Et løvtræ i højden h (mm) med stamme, grene og rigtigt løv. */
export function tree(THREE, h, seed) {
  const g = new THREE.Group(), bark = new THREE.MeshStandardMaterial({ color: 0x6b5a4a, roughness: 1 }), K = [], op = new THREE.Vector3(0, 1, 0), pind = (a, b, r0, r1) => { const d = b.clone().sub(a), o = new THREE.Mesh(new THREE.CylinderGeometry(r1, r0, d.length(), 7), bark); o.position.copy(a).add(b).multiplyScalar(0.5); o.quaternion.setFromUnitVectors(op, d.normalize()); g.add(o); };
  const top = new THREE.Vector3((rnd(seed) - 0.5) * h * 0.05, h * 0.55, (rnd(seed + 9) - 0.5) * h * 0.05); pind(new THREE.Vector3(0, 0, 0), top, h * 0.022, h * 0.011);
  for (let i = 0; i < 15; i++) { const t = (i + 0.5) / 15, a = i * 2.4 + seed, r = h * 0.27 * Math.sin(Math.PI * Math.min(1, 0.2 + t * 0.8)) ** 0.7 * (0.55 + 0.45 * rnd(seed + i * 7)), c = new THREE.Vector3(top.x + Math.cos(a) * r, h * (0.3 + 0.62 * t), top.z + Math.sin(a) * r); K.push([c.x, c.y, c.z, h * (0.115 + rnd(seed + i * 3) * 0.05)]); if (i < 9) pind(new THREE.Vector3(top.x * 0.7, h * (0.24 + 0.24 * t), top.z * 0.7), c, h * 0.007, h * 0.003); }
  g.add(loev(THREE, K, { pr: 30, str: 0.95, farve: new THREE.Color().setHSL(0.225 + rnd(seed) * 0.045, 0.46, 0.36 + rnd(seed + 1) * 0.07), seed }));
  g.traverse((o) => { if (!o.isMesh) return; o.castShadow = o.receiveShadow = true; o.userData.deco = true; }); g.userData.deco = true;
  return g;
}

/** Sofapude: tyk på midten, tynd i sømmen og med let udtrukne hjørner. */
function pudeform(THREE, s, t) {
  const n = 16, P = [], I = []; for (const k of [1, -1]) for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) { const u = (i / n) * 2 - 1, v = (j / n) * 2 - 1, h = Math.pow(Math.max(0, (1 - u ** 4) * (1 - v ** 4)), 0.42), ind = 0.055; P.push((s / 2) * u * (1 - ind * (1 - v * v) * u * u), (s / 2) * v * (1 - ind * (1 - u * u) * v * v), k * ((t / 2) * h + 1)); }
  for (const k of [0, 1]) for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const a = k * (n + 1) ** 2 + j * (n + 1) + i, b = a + 1, c = a + n + 1, d = c + 1; I.push(...(k ? [a, c, b, b, c, d] : [a, b, c, b, d, c])); }
  const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(P, 3)); g.setIndex(I); g.computeVertexNormals(); return g;
}
/** Vævet stof (art 1) eller årer i træ (art 2), tegnet i møblets egne mål, så mønstret følger møblet. */
export function struktur(mt, art) {
  if (!mt?.isMaterial) return mt;   // fotostudiet bruger sine egne materialer
  mt.onBeforeCompile = (sh) => {
    sh.vertexShader = "varying vec3 vLP;\n" + sh.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\n vLP = position;");
    sh.fragmentShader = "varying vec3 vLP;\n" + NOISE.replace("varying vec3 vWP;", "") + medRelief(sh.fragmentShader).replace("#include <color_fragment>", `#include <color_fragment>
{ vec3 q = vLP; float aw = max(length(fwidth(q)), 0.05); ` + (art === 1
      ? `float near = 1.0 - smoothstep(1.2, 5.0, aw); vec3 k = q / 5.0; float v = sin(k.x * 3.14159) * sin(k.y * 3.14159 + 0.6) + sin(k.z * 3.14159) * sin(k.y * 3.14159) * 0.5 + sin(k.x * 3.14159) * sin(k.z * 3.14159);
  diffuseColor.rgb *= 0.93 + 0.12 * n2(q.xz / 130.0 + q.y / 90.0) + 0.10 * (n2(q.xy / 6.0 + q.z / 6.0) - 0.5) * (1.0 - smoothstep(3.0, 14.0, aw)); gH = 0.35 * v * near;`
      : `vec2 g = vec2((q.x + q.z * 0.13) / 240.0, (q.y + q.z) / 9.0); float a = n2(g) * 0.6 + n2(g * vec2(2.3, 3.1) + 5.0) * 0.4, f = 1.0 - smoothstep(6.0, 26.0, aw); diffuseColor.rgb *= 0.90 + 0.13 * n2(vec2(q.x / 600.0, (q.y + q.z) / 60.0)) + 0.22 * (a - 0.45) * f; gH = 0.12 * a * (1.0 - smoothstep(1.0, 5.0, aw));`) + ` }`);
  };
  mt.customProgramCacheKey = () => "cad-struk" + art; return mt;
}
/** Kasse med runde kanter: r = 4–12 mm på træ og låger, op til 70 mm på hynder. pude = blød bue på fladerne. */
export function rundKasse(THREE, w, h, d, r, k = 2, pude = 0) {
  r = Math.min(r, w / 2 - 0.5, h / 2 - 0.5, d / 2 - 0.5); if (!(r > 1)) return new THREE.BoxGeometry(w, h, d);
  const s = 2 * k + 1, g = new THREE.BoxGeometry(2, 2, 2, s, s, s), P = g.attributes.position, N = g.attributes.normal, H = [w / 2, h / 2, d / 2], del = (t) => { const i = Math.round(((t + 1) / 2) * s); return i <= k ? [-1, -(k - i) / k] : [1, (i - k - 1) / k]; };
  for (let i = 0; i < P.count; i++) { const D = [], C = [], q = [P.getX(i), P.getY(i), P.getZ(i)]; for (let a = 0; a < 3; a++) { const [sg, v] = del(q[a]); C.push(sg * (H[a] - r)); D.push(v); } const L = Math.hypot(...D) || 1, n = D.map((v) => v / L), fl = Math.max(...n.map(Math.abs)) > 0.999; P.setXYZ(i, ...C.map((c, a) => c + n[a] * (r + (fl ? pude : 0)))); N.setXYZ(i, ...n); }
  return g;
}
/** Møbler bygget af rigtige dele. Lokale mål: x = bredde, z = dybde (ryggen mod −z), y = op. Ukendte typer bliver en klods. */
export function furniture(THREE, t, c, mat, pal = {}) {
  if (t.fam) { const g = new THREE.Group(), M = {}; for (const q of dele(t)) { const hex = farveAf(t, q.m), o0 = overflade(t, q), mm = (M[hex + q.m + o0.glas] ||= mat(hex, { roughness: o0.glas ? 0.05 : o0.roughness, metalness: o0.metalness, ...(o0.glas ? { transparent: true, opacity: 0.28 } : {}) })), o = new THREE.Mesh(q.s === "stang" ? new THREE.CylinderGeometry(q.h / 2, q.h / 2, q.w, 14) : q.s === "roer" || q.rund ? new THREE.CylinderGeometry(q.w / 2, q.w / 2, q.h, 24) : ["pude", "stof"].includes(q.m) ? rundKasse(THREE, q.w, q.h, q.d, Math.min(40, Math.min(q.w, q.h, q.d) * 0.4), 3, 0) : new THREE.BoxGeometry(q.w, q.h, q.d), mm); if (q.s === "stang") o.rotation.z = Math.PI / 2; o.position.set(q.x, q.z + q.h / 2, q.y); o.castShadow = o.receiveShadow = !o0.glas; g.add(o); } return g; }
  const g = new THREE.Group(), w = t.w, d = t.d, H = t.type === "egen" ? t.h || c.h : c.h, M = {};
  const m = (hex, o = {}) => (M[hex + JSON.stringify(o)] ||= mat(hex, o));
  const b = (ww, hh, dd, x, y, z, mm) => { const bloed = mm === stof || mm === stof2 || mm === linned || mm === senge, mn = Math.min(ww, hh, dd), o = new THREE.Mesh(mn < 16 ? new THREE.BoxGeometry(ww, hh, dd) : bloed ? rundKasse(THREE, ww, hh, dd, Math.min(62, mn * 0.42), 4, mm === stof ? 0 : Math.min(14, mn * 0.08)) : rundKasse(THREE, ww, hh, dd, Math.min(7, mn * 0.2), 1), mm); o.position.set(x, y + hh / 2, z); o.castShadow = o.receiveShadow = true; g.add(o); return o; };
  const cyl = (r, hh, x, y, z, mm, r2 = r) => { const o = new THREE.Mesh(new THREE.CylinderGeometry(r2, r, hh, 24), mm); o.position.set(x, y + hh / 2, z); o.castShadow = o.receiveShadow = true; g.add(o); return o; };
  const legs = (hh, mm, k = 50) => { for (const sx of [-1, 1]) for (const sz of [-1, 1]) b(k, hh, k, sx * (w / 2 - k), 0, sz * (d / 2 - k), mm); };
  const oak = struktur(m(pal.trae ?? 0xb98f62, { roughness: 0.6 }), 2), dark = m(pal.metal ?? 0x2e3238, { roughness: 0.6 }), white = m(0xf3f3f0, { roughness: 0.5 }), steel = m(0xc3c8cc, { roughness: 0.3, metalness: 0.6 }), stone = m(pal.plade ?? 0x4b4f55, { roughness: 0.35 });
  const stof = struktur(m(pal.stof ?? 0x7a8590, { roughness: 0.95 }), 1), stof2 = struktur(m(pal.stof2 ?? 0x8b97a2, { roughness: 0.95 }), 1), front = m(pal.front ?? 0xe9e7e1, { roughness: 0.6 }), linned = struktur(m(pal.tekstil ?? 0xf3f3f0, { roughness: 0.9 }), 1), senge = struktur(m(0xf4f2ec, { roughness: 0.96 }), 1);
  const fronts = (n, h0, h1, mm) => { const s = w / n; for (let i = 0; i < n; i++) { b(s - 8, h1 - h0 - 8, 18, -w / 2 + s * (i + 0.5), h0 + 4, d / 2, mm); b(s * 0.4, 10, 14, -w / 2 + s * (i + 0.5), h1 - 50, d / 2 + 14, dark); } };
  // Småting, der giver liv: skåle, bøger, puder, haner. Kun pynt – mål og plads er stadig møblets.
  const skaal = (r, x, y, z, mm) => { const o = new THREE.Mesh(new THREE.LatheGeometry([[0.35, 0], [0.45, 0.02], [0.85, 0.25], [1, 0.5], [0.96, 0.5], [0.8, 0.28], [0.4, 0.08], [0, 0.07]].map(([a, h]) => new THREE.Vector2(a * r, h * r)), 28), mm); o.position.set(x, y, z); o.castShadow = o.receiveShadow = true; g.add(o); return o; };
  const vase = (h, x, y, z, mm) => { const o = new THREE.Mesh(new THREE.LatheGeometry([[0, 0], [0.2, 0], [0.32, 0.18], [0.34, 0.38], [0.22, 0.7], [0.13, 0.86], [0.17, 1], [0.13, 1], [0.09, 0.86]].map(([a, k]) => new THREE.Vector2(a * h, k * h)), 28), mm); o.position.set(x, y, z); o.castShadow = o.receiveShadow = true; g.add(o); return o; };
  const boeger = (x, y, z, n = 3, bw = 240) => { let h = 0; for (let i = 0; i < n; i++) { const hh = 18 + rnd(i + x) * 16, o = b(bw - i * 26, hh, (bw - i * 26) * 0.72, x, y + h, z, m([0xd9cfbd, 0x4d6672, 0x8c5a45, 0x3a4148][(i + n) % 4], { roughness: 0.85 })); o.rotation.y = (rnd(i * 3 + z) - 0.5) * 0.5; h += hh; } return h; };
  const pude = (x, y, z, s, mm, rx = -0.32, ry = 0) => { const o = new THREE.Mesh(pudeform(THREE, s, 150), mm); o.position.set(x, y + s / 2, z); o.rotation.set(rx, ry, 0); o.castShadow = o.receiveShadow = true; g.add(o); return o; };
  const hane = (x, y, z, h, ud) => { cyl(24, 8, x, y, z, steel); cyl(12, h, x, y, z, steel); const o = new THREE.Mesh(new THREE.TorusGeometry(ud / 2, 11, 10, 20, Math.PI), steel); o.rotation.y = Math.PI / 2; o.position.set(x, y + h, z + ud / 2); o.castShadow = true; g.add(o); cyl(10, 40, x, y + h - 40, z + ud, steel); const k = cyl(8, 70, x + 45, y + h * 0.35, z, steel); k.rotation.z = Math.PI / 2; };
  const blade = (x, y, z, n, L, farve) => { const P = [], I = []; for (let i = 0; i < n; i++) { const a = i * 2.39996, op = 0.25 + 0.75 * ((i % 5) / 4), l = L * (0.65 + 0.35 * rnd(i + 3)), br = l * 0.2, ca = Math.cos(a), sa = Math.sin(a), o = P.length / 3, S = 6; for (let j = 0; j <= S; j++) { const u = j / S, r = l * u * (1.08 - op * 0.5), yy = l * (u * op * 1.15 - u * u * 0.55 * (1.25 - op)), w2 = br * Math.sin(Math.PI * Math.min(1, u * 0.93 + 0.05)) ** 0.75; for (const k of [-1, 0, 1]) P.push(x + ca * r - sa * w2 * k, y + yy + (k ? w2 * 0.28 : 0), z + sa * r + ca * w2 * k); } for (let j = 0; j < S; j++) for (const k of [0, 1]) { const q = o + j * 3 + k; I.push(q, q + 3, q + 1, q + 1, q + 3, q + 4); } } const ge = new THREE.BufferGeometry(); ge.setAttribute("position", new THREE.Float32BufferAttribute(P, 3)); ge.setIndex(I); ge.computeVertexNormals(); const o = new THREE.Mesh(ge, m(farve, { roughness: 0.6, side: 2 })); o.castShadow = o.receiveShadow = true; g.add(o); return o; };
  const stol = (x, z, ry) => { const s = new THREE.Group(), g0 = [...g.children]; b(430, 45, 420, 0, 430, 0, stof2); b(420, 18, 410, 0, 415, 0, oak); b(410, 200, 22, 0, 640, -205, oak); for (const a of [-1, 1]) { b(30, 440, 30, a * 188, 0, 180, oak); b(30, 850, 30, a * 188, 0, -200, oak); b(20, 24, 360, a * 188, 300, -10, oak); } for (const o of g.children.filter((q) => !g0.includes(q))) s.add(o); s.position.set(x, 0, z); s.rotation.y = ry; g.add(s); };
  const ler = m(0xcdb79e, { roughness: 0.9 }), hvidt = m(0xf5f4f0, { roughness: 0.35 }), karry = struktur(m(0xb88746, { roughness: 1 }), 1), sand = struktur(m(0xd9cdb8, { roughness: 1 }), 1), sort = m(0x15171a, { roughness: 0.15 });
  switch (t.type) {
    case "seng1": case "seng2": case "seng160": case "seng140": {
      b(w, 220, d, 0, 100, 0, oak); b(w - 40, 210, d - 60, 0, 300, 10, senge); b(w + 60, 950, 60, 0, 0, -d / 2, stof); legs(100, dark, 80);
      b(w + 40, 130, d * 0.66, 0, 430, d * 0.17, stof2); b(w + 30, 60, 330, 0, 515, -d * 0.12, senge);
      const n = t.type === "seng1" ? 1 : 2; for (let i = 0; i < n; i++) b(w / n - 170, 150, 420, n === 1 ? 0 : (i ? 1 : -1) * w / 4, 500, -d / 2 + 290, senge); break; }
    case "sofa": case "sofa2": case "lænestol": { const f = stof, f2 = stof2; b(w, 200, d, 0, 100, 0, f); b(w, H - 100, 200, 0, 100, -d / 2 + 100, f); for (const s of [-1, 1]) b(150, 460, d, s * (w / 2 - 75), 100, 0, f); const n = t.type === "sofa" ? 3 : t.type === "sofa2" ? 2 : 1, s = (w - 300) / n; for (let i = 0; i < n; i++) { b(s - 12, 150, d - 220, -w / 2 + 150 + s * (i + 0.5), 300, 100, f2); b(s - 30, 330, 130, -w / 2 + 150 + s * (i + 0.5), 440, -d / 2 + 260, f2); } legs(100, dark); if (n > 1) { pude(-w / 2 + 330, 440, 40, 430, karry, -0.35, 0.35); pude(w / 2 - 330, 440, 40, 430, sand, -0.35, -0.3); if (n > 2) pude(w / 2 - 620, 440, 70, 380, stof, -0.4, -0.1); } break; }
    case "hjoernesofa": { const a = 950; b(w, 200, a, 0, 100, -d / 2 + a / 2, stof); b(a, 200, d - a, w / 2 - a / 2, 100, a / 2, stof); b(w, 680, 200, 0, 100, -d / 2 + 100, stof); b(200, 680, d, w / 2 - 100, 100, 0, stof); b(150, 460, a, -w / 2 + 75, 100, -d / 2 + a / 2, stof);
      for (let i = 0; i < 3; i++) { const s = (w - 350) / 3; b(s - 12, 150, a - 230, -w / 2 + 150 + s * (i + 0.5), 300, -d / 2 + a / 2 + 100, stof2); b(s - 30, 330, 130, -w / 2 + 150 + s * (i + 0.5), 440, -d / 2 + 260, stof2); } b(a - 230, 150, d - a - 20, w / 2 - a / 2 - 100, 300, a / 2, stof2); pude(-w / 2 + 360, 440, -d / 2 + 470, 430, karry, -0.35, 0.3); pude(-w / 2 + 720, 440, -d / 2 + 480, 400, sand, -0.38, -0.1); legs(100, dark); break; }
    case "rundbord": { cyl(w / 2, 34, 0, H - 34, 0, oak); cyl(55, H - 50, 0, 20, 0, dark, 40); cyl(w * 0.28, 20, 0, 0, 0, dark); for (let i = 0; i < 4; i++) { const a = (i * Math.PI) / 2 + Math.PI / 4, x = Math.cos(a) * (w / 2 + 150), z = Math.sin(a) * (w / 2 + 150); stol(x, z, Math.atan2(-x, -z)); } vase(230, 0, H, 0, ler); blade(0, H + 190, 0, 9, 260, 0x6f8a5a); break; }
    case "skaenk": case "kommode": { b(w, H - 160, d, 0, 160, 0, oak); legs(160, dark, 30); const n = t.type === "skaenk" ? 4 : 3; if (t.type === "skaenk") for (let i = 1; i < n; i++) b(6, H - 190, 6, -w / 2 + (w * i) / n, 175, d / 2, dark); else for (let i = 1; i < n; i++) b(w - 30, 6, 6, 0, 160 + ((H - 160) * i) / n, d / 2, dark); boeger(-w * 0.3, H, 0, 3); vase(260, w * 0.28, H, 0, ler); skaal(130, w * 0.05, H, 20, hvidt); break; }
    case "taeppe": b(w, 12, d, 0, 0, 0, m(pal.taeppe ?? 0xcfc8ba, { roughness: 1 })); b(w - 240, 14, d - 240, 0, 0, 0, m(pal.tekstil ?? 0xe9e4da, { roughness: 1 })); break;
    case "gulvlampe": cyl(150, 20, 0, 0, 0, dark); cyl(12, H - 260, 0, 20, 0, dark); cyl(190, 240, 0, H - 240, 0, m(0xf6ead0, { emissive: 0x4a3a1c, roughness: 0.9 }), 130); break;
    case "pendel": { const y = 1500 - 0; cyl(4, 2500 - y - 300, 0, y + 300, 0, dark); cyl(w / 2, 300, 0, y, 0, dark, 60); cyl(w / 2 - 30, 12, 0, y - 4, 0, m(0xfff0c8, { emissive: 0x6a5220, roughness: 0.6 })); break; }
    case "plante": { cyl(165, 330, 0, 0, 0, m(0xb9b2a6, { roughness: 0.9 }), 200); cyl(185, 12, 0, 318, 0, m(0x3b2f25, { roughness: 1 })); for (let i = 0; i < 3; i++) { const o = cyl(9, 620 + i * 130, (i - 1) * 40, 320, (i % 2) * 30, m(0x5b4a38, { roughness: 1 }), 6); o.rotation.z = (i - 1) * -0.1; } blade(0, 640, 0, 14, 480, 0x4f7a4a); blade(-20, 880, 10, 12, 420, 0x5b8850); blade(20, 1080, 0, 9, 330, 0x68965a); break; }
    case "hoejskab": b(w, H, d - 20, 0, 0, -10, front); b(w - 80, 420, 14, 0, 950, d / 2 - 8, m(0x15171a, { roughness: 0.15 })); b(w - 80, 300, 14, 0, 1430, d / 2 - 8, m(0x15171a, { roughness: 0.2 })); b(w * 0.5, 10, 14, 0, 900, d / 2 + 8, dark); for (const y of [1335, 1690]) b(w - 120, 14, 26, 0, y, d / 2 + 14, steel); for (let i = 0; i < 3; i++) cyl(14, 14, -60 + i * 60, 1395, d / 2, steel).rotation.x = Math.PI / 2; b(w - 6, 6, 4, 0, 905, d / 2 - 8, dark); b(w - 6, 6, 4, 0, 1800, d / 2 - 8, dark); break;
    case "vaskeskab": b(w, 480, d - 30, 0, 330, -15, oak); b(w, 50, d, 0, 810, 0, white); for (const sx of [-1, 1]) { b(w / 2 - 160, 8, d - 160, sx * w / 4, 852, 10, m(0xdfe6ea, { roughness: 0.15 })); cyl(12, 170, sx * w / 4, 860, -d / 2 + 70, steel); } b(w, 750, 20, 0, 1150, -d / 2 + 12, m(0xcfe0ea, { roughness: 0.05, metalness: 0.6 })); break;
    case "badekarfrit": { const k = cyl(d / 2, H, 0, 0, 0, white, d / 2 - 60); k.scale.x = w / d; const v = cyl(d / 2 - 70, 12, 0, H - 30, 0, m(0xbcd6e2, { roughness: 0.1 })); v.scale.x = (w - 140) / (d - 140); cyl(14, 900, w / 2 + 60, 0, 0, steel); break; }
    case "haandklaede": for (let i = 0; i < 6; i++) b(w, 22, 22, 0, 500 + i * 130, -d / 2 + 40, steel); for (const sx of [-1, 1]) b(22, 700, 22, sx * (w / 2 - 11), 480, -d / 2 + 40, steel); b(w - 60, 380, 30, 0, 700, -d / 2 + 70, linned); break;
    case "sofabord": b(w, 36, d, 0, H - 36, 0, oak); b(w - 160, 18, d - 160, 0, 140, 0, oak); legs(H - 36, dark, 40); { const h = boeger(-w * 0.24, H, d * 0.08, 3, 260); skaal(60, -w * 0.24, H + h, d * 0.08, ler); skaal(130, w * 0.2, H, -d * 0.1, hvidt); boeger(w * 0.15, 158, 0, 4, 280); } break;
    case "skrivebord": b(w, 28, d, 0, H - 28, 0, oak); legs(H - 28, dark, 45); b(w * 0.3, 120, d - 120, w * 0.3, H - 150, 0, oak); b(60, 10, 14, w * 0.3, H - 95, d / 2 - 52, dark);
      b(600, 350, 22, 0, H + 120, -d / 2 + 160, dark); b(584, 332, 3, 0, H + 129, -d / 2 + 172, sort); b(46, 130, 30, 0, H, -d / 2 + 150, steel); b(220, 10, 160, 0, H, -d / 2 + 160, steel); b(430, 14, 130, 0, H, 30, hvidt); b(62, 24, 104, 290, H, 40, hvidt); boeger(-w / 2 + 190, H, -d / 2 + 180, 4, 230);
      cyl(75, 16, w / 2 - 170, H, -d / 2 + 150, dark); { const a = cyl(8, 380, w / 2 - 170, H, -d / 2 + 150, dark); a.rotation.z = 0.25; const k = cyl(85, 120, w / 2 - 250, H + 350, -d / 2 + 150, dark, 35); k.rotation.z = 0.3; } stol(0, d / 2 + 190, Math.PI); break;
    case "spisebord": case "spisebord4": case "spisebord8": { b(w, 36, d, 0, H - 36, 0, oak); b(w - 240, 70, 24, 0, H - 106, -d / 2 + 90, oak); b(w - 240, 70, 24, 0, H - 106, d / 2 - 90, oak); legs(H - 36, oak, 70); const nc = t.type === "spisebord4" ? 2 : t.type === "spisebord8" ? 4 : 3;
      for (let i = 0; i < nc; i++) for (const s of [-1, 1]) stol(-w / 2 + (w * (i + 0.5)) / nc, s * (d / 2 + 150), s > 0 ? Math.PI : 0); b(w * 0.62, 3, 330, 0, H, 0, sand); vase(250, -w * 0.08, H, 0, ler); blade(-w * 0.08, H + 210, 0, 10, 300, 0x7d9068); skaal(140, w * 0.16, H, 0, hvidt); for (let i = 0; i < 4; i++) { const o = new THREE.Mesh(new THREE.SphereGeometry(38, 14, 10), m([0xb9502f, 0xc98a2e, 0x8aa24a, 0xb9502f][i], { roughness: 0.55 })); o.position.set(w * 0.16 + Math.cos(i * 1.7) * 48, H + 62 + (i % 2) * 14, Math.sin(i * 1.7) * 48); o.castShadow = true; g.add(o); } break; }
    case "koekken": { const n = Math.max(2, Math.round(w / 600)), s = w / n, sx = -w / 2 + s * Math.min(n - 1, Math.floor(n * 0.3)) + s / 2, kx = w / 2 - s * (n > 3 ? 1.5 : 0.5); b(w - 4, 760, d - 60, 0, 100, -20, white); b(w, 100, d - 120, 0, 0, -40, dark);
      for (let i = 0; i < n; i++) { const x = -w / 2 + s * (i + 0.5), ovn = Math.abs(x - kx) < 5, sk = !ovn && i % 2 === 1; if (ovn) { b(s - 6, 590, 20, x, 190, d / 2, sort); b(s - 6, 92, 20, x, 784, d / 2, steel); b(s - 110, 14, 22, x, 742, d / 2 + 26, steel); for (const q of [-1, 0, 1]) cyl(15, 16, x + q * 90, 822, d / 2 + 14, dark).rotation.x = Math.PI / 2; b(s - 6, 80, 20, x, 104, d / 2, front); }
        else if (sk) for (const [y, h] of [[104, 300], [410, 240], [656, 220]]) { b(s - 6, h, 20, x, y, d / 2, front); b(s * 0.42, 9, 20, x, y + h - 34, d / 2 + 16, dark); } else { b(s - 6, 772, 20, x, 104, d / 2, front); b(s * 0.42, 9, 20, x, 836, d / 2 + 16, dark); } }
      b(w + 10, 30, d + 24, 0, 880, 4, stone); b(w, 520, 12, 0, 910, -d / 2 + 6, m(0xf0eee8, { roughness: 0.25 }));
      b(480, 5, 400, sx, 910, 10, steel); b(430, 4, 350, sx, 913, 10, m(0x8e9498, { roughness: 0.35, metalness: 0.7 })); cyl(26, 5, sx, 916, 10, dark); hane(sx, 912, -d / 2 + 90, 240, 170);
      b(570, 6, 500, kx, 911, 0, sort); for (const [a, q, r] of [[-140, -110, 95], [140, -110, 75], [-140, 120, 75], [140, 120, 105]]) { const o = new THREE.Mesh(new THREE.RingGeometry(r - 4, r, 36), m(0x6d7277, { roughness: 0.5 })); o.rotation.x = -Math.PI / 2; o.position.set(kx + a, 918, q); g.add(o); }
      for (let i = 0; i < n; i++) { const x = -w / 2 + s * (i + 0.5); if (Math.abs(x - kx) < 5) { b(s - 6, 60, 480, x, 1450, -d / 2 + 240, steel); b(300, 800, 280, x, 1510, -d / 2 + 140, steel); continue; } b(s - 2, 760, 320, x, 1450, -d / 2 + 160, white); b(s - 6, 754, 18, x, 1453, -d / 2 + 329, front); b(s * 0.42, 9, 18, x, 1470, -d / 2 + 344, dark); }
      { const fx = -w / 2 + (sx > 0 ? 260 : w * 0.52); b(300, 22, 210, fx, 910, -60, oak); skaal(85, fx + 20, 932, -60, ler); b(26, 380, 260, fx - 190, 910, -d / 2 + 60, oak).rotation.set(0.12, 1.4, 0); for (let i = 0; i < 3; i++) cyl(34, 100 + i * 24, -w / 2 + 90 + i * 85, 910, -d / 2 + 80, i % 2 ? hvidt : ler); } break; }
    case "koekkenoe": b(w - 60, 860, d - 200, 0, 0, -60, pal.front !== undefined ? front : m(0x5b6a63, { roughness: 0.7 })); b(w, 40, d, 0, 860, 0, stone); { const n = Math.max(2, Math.round((w - 60) / 600)), s = (w - 60) / n; for (let i = 0; i < n; i++) for (const [y, h] of i % 2 ? [[60, 380], [446, 380]] : [[60, 766]]) { b(s - 6, h, 18, -w / 2 + 30 + s * (i + 0.5), y, -d / 2 + 30, front); b(s * 0.42, 9, 18, -w / 2 + 30 + s * (i + 0.5), y + h - 36, -d / 2 + 14, dark); } skaal(150, w * 0.22, 900, 0, hvidt); vase(230, -w * 0.28, 900, 60, ler); blade(-w * 0.28, 1090, 60, 9, 270, 0x6f8a5a); for (let i = 0; i < Math.floor(w / 700); i++) { const x = -w / 2 + (w * (i + 0.5)) / Math.floor(w / 700); cyl(170, 40, x, 640, d / 2 + 60, oak); for (const a of [-1, 1]) for (const e of [-1, 1]) cyl(11, 640, x + a * 120, 0, d / 2 + 60 + e * 120, dark, 9); } } break;
    case "komfur": case "opvask": case "vask": case "tumbler": { const dk = t.type === "komfur"; b(w, H, d, 0, 0, 0, dk ? steel : white); if (dk) { b(w - 80, 420, 14, 0, 200, d / 2, m(0x15171a, { roughness: 0.15 })); b(w, 8, d, 0, H, 0, m(0x111315, { roughness: 0.15 })); } else if (t.type !== "opvask") { const o = cyl(w * 0.3, 30, 0, H * 0.45, d / 2, m(0x3c4248, { roughness: 0.2 })); o.rotation.x = Math.PI / 2; } b(w - 20, 90, 16, 0, H - 110, d / 2, steel); if (!dk) { b(w - 60, 26, 12, 0, H - 72, d / 2 + 6, sort); if (t.type !== "opvask") { const r = new THREE.Mesh(new THREE.TorusGeometry(w * 0.31, 16, 12, 40), steel); r.position.set(0, H * 0.45 + 15, d / 2 + 14); g.add(r); cyl(22, 22, w * 0.3, H - 66, d / 2 + 10, steel).rotation.x = Math.PI / 2; } else b(w * 0.6, 12, 26, 0, H - 135, d / 2 + 16, steel); b(w, 60, 6, 0, 0, d / 2 - 20, dark); } else for (let i = 0; i < 4; i++) cyl(17, 22, -w * 0.3 + i * w * 0.2, H - 66, d / 2 + 12, dark).rotation.x = Math.PI / 2; break; }
    case "koeleskab": b(w, H, d - 20, 0, 0, -10, steel); b(w - 10, H * 0.62, 20, 0, H * 0.37, d / 2 - 10, steel); b(24, H * 0.4, 30, w / 2 - 60, H * 0.45, d / 2 + 12, dark); b(w - 10, H * 0.355, 20, 0, 8, d / 2 - 10, steel); b(24, H * 0.2, 30, w / 2 - 60, H * 0.14, d / 2 + 12, dark); break;
    case "garderobe": b(w, H, d - 20, 0, 0, -10, white); fronts(Math.max(2, Math.round(w / 500)), 60, H - 10, m(0xe6e2da, { roughness: 0.6 })); break;
    case "natbord": b(w, H - 150, d, 0, 150, 0, oak); legs(150, dark, 35); cyl(60, 30, 0, H, 0, dark); cyl(110, 200, 0, H + 160, 0, m(0xf6ead0, { emissive: 0x3a2c14 }), 80); cyl(12, 140, 0, H + 30, 0, dark); b(w - 10, (H - 160) / 2 - 6, 14, 0, 155, d / 2, oak); b(w - 10, (H - 160) / 2 - 6, 14, 0, 155 + (H - 160) / 2, d / 2, oak); for (const q of [0.25, 0.75]) cyl(12, 18, 0, 155 + (H - 160) * q, d / 2 + 14, dark).rotation.x = Math.PI / 2; boeger(-w * 0.22, H, d * 0.2, 2, 150); break;
    case "tvbord": b(w, H - 120, d, 0, 120, 0, oak); legs(120, dark, 40); b(Math.min(w - 200, 1450), 820, 40, 0, H + 70, -40, m(0x0d0f12, { roughness: 0.12 })); b(400, 70, 200, 0, H, -40, dark); { const n = Math.max(2, Math.round(w / 500)), s = w / n; for (let i = 0; i < n; i++) { b(s - 6, H - 134, 16, -w / 2 + s * (i + 0.5), 127, d / 2, oak); b(90, 7, 14, -w / 2 + s * (i + 0.5), H - 34, d / 2 + 12, dark); } b(700, 60, 80, 0, H, 60, dark); boeger(-w / 2 + 130, H, 20, 3, 200); vase(210, w / 2 - 110, H, 10, ler); } break;
    case "reol": { for (const s of [-1, 1]) b(25, H, d, s * (w / 2 - 12), 0, 0, oak); b(w, H, 12, 0, 0, -d / 2 + 6, oak); for (let i = 0; i < 6; i++) { const y = (i * (H - 25)) / 5; b(w - 50, 25, d, 0, y, 0, oak); if (i < 5) { let x = -w / 2 + 60; for (let k = 0; x < w / 2 - 160 - rnd(i) * 200; k++) { const bw = 24 + rnd(i * 9 + k) * 30, bh = 190 + rnd(i * 7 + k) * 80; b(bw, bh, 200, x, y + 25, -20, m([0x8c4a3a, 0x3f5a70, 0xd8c9a8, 0x5d6b52, 0x2f3238][k % 5])); x += bw + 3; } } } break; }
    case "toilet": { b(w - 60, 800, 130, 0, 0, -d / 2 + 65, white); b(150, 90, 6, 0, 690, -d / 2 + 132, steel); const e = (r, h, y, z, mm, r2 = r, q = 1.28) => { const o = cyl(r, h, 0, y, z, mm, r2); o.scale.z = q; return o; }, zc = -d / 2 + 130 + 235; e(120, 330, 40, zc - 30, hvidt, 175, 1.3); e(180, 36, 368, zc, hvidt, 186); e(184, 20, 408, zc, hvidt, 180); b(300, 30, 60, 0, 400, -d / 2 + 160, hvidt); cyl(52, 100, w / 2 + 90, 640, -d / 2 + 90, hvidt).rotation.z = Math.PI / 2; break; }
    case "haandvask": b(w, 480, d - 40, 0, 300, -20, oak); b(w - 8, 232, 14, 0, 304, d / 2 - 38, oak); b(w - 8, 232, 14, 0, 542, d / 2 - 38, oak); for (const y of [500, 738]) b(w * 0.4, 8, 16, 0, y, d / 2 - 24, dark); b(w, 70, d, 0, 780, 0, hvidt); { const o = cyl(w * 0.34, 6, 0, 849, 24, m(0xdfe4e6, { roughness: 0.2 }), w * 0.36); o.scale.z = (d - 170) / (w * 0.7); cyl(18, 4, 0, 856, 24, steel); } hane(0, 850, -d / 2 + 60, 110, 110); cyl(30, 120, w / 2 - 70, 850, -d / 2 + 80, ler); cyl(9, 40, w / 2 - 70, 970, -d / 2 + 80, steel);
      b(w, 760, 16, 0, 1120, -d / 2 + 10, m(0xcfe0ea, { roughness: 0.03, metalness: 0.9 })); b(w * 0.8, 24, 50, 0, 1910, -d / 2 + 35, m(0xfff4dc, { emissive: 0x6a5a30, roughness: 0.4 })); break;
    case "badekar": b(w, H, d, 0, 0, 0, white); b(w - 160, 20, d - 160, 0, H - 18, 0, m(0xbcd6e2, { roughness: 0.1 })); break;
    case "bruser": b(w, 26, d, 0, 0, 0, hvidt); b(w - 200, 4, 60, 0, 26, -d / 2 + 90, steel); { const gl = m(0xbfe0ee, { transparent: true, opacity: 0.22, roughness: 0.05 }); b(9, 2000, d - 20, w / 2 - 6, 26, 0, gl); b(w * 0.55, 2000, 9, -w * 0.22, 26, d / 2 - 6, gl); for (const [x, z, ww, dd] of [[w / 2 - 6, 0, 22, d - 10], [-w * 0.22, d / 2 - 6, w * 0.55, 22]]) { b(ww, 18, dd, x, 26, z, steel); b(ww, 18, dd, x, 2018, z, steel); } b(20, 260, 26, w * 0.02, 950, d / 2 + 16, steel); }
      cyl(10, 1050, 0, 1050, -d / 2 + 50, steel); b(280, 46, 60, 0, 1030, -d / 2 + 60, steel); { const a = cyl(9, 330, 0, 2100, -d / 2 + 210, steel); a.rotation.x = Math.PI / 2; a.position.y = 2100; } cyl(125, 12, 0, 2080, -d / 2 + 370, steel); { const h = cyl(48, 22, 70, 1500, -d / 2 + 110, steel); h.rotation.x = 1.1; } b(280, 12, 110, -w / 2 + 170, 1150, -d / 2 + 70, steel); cyl(26, 170, -w / 2 + 110, 1162, -d / 2 + 70, hvidt); cyl(26, 140, -w / 2 + 190, 1162, -d / 2 + 70, ler); break;
    case "radiator": b(w, H - 120, 60, 0, 120, 0, white); for (let x = -w / 2 + 50; x < w / 2; x += 60) b(24, H - 150, 14, x, 135, 34, white); break;
    default: b(w, H, d, 0, 0, 0, m(c.color, { roughness: 0.8 }));
  }
  return g;
}
