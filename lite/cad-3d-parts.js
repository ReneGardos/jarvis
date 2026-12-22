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

/** Himmel med overgang fra horisont til zenit, jord under horisonten og en blød solskive. */
export function skyDome(THREE, r) {
  const m = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { top: { value: new THREE.Color(0x4f8fd0) }, hor: { value: new THREE.Color(0xdbe8f2) }, low: { value: new THREE.Color(0x9fb089) }, sunD: { value: new THREE.Vector3(0.5, 0.6, 0.4) }, sunC: { value: new THREE.Color(0xfff1d0) } },
    vertexShader: "varying vec3 vD; void main(){ vD = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: `uniform vec3 top, hor, low, sunD, sunC; varying vec3 vD;
      void main(){ vec3 d = normalize(vD); float h = d.y; vec3 c = h > 0.0 ? mix(hor, top, pow(smoothstep(0.0, 0.75, h), 0.65)) : mix(hor, low, smoothstep(0.0, -0.06, h));
        float s = max(dot(d, normalize(sunD)), 0.0); c += sunC * (pow(s, 900.0) * 1.2 + pow(s, 14.0) * 0.16) * step(-0.02, h);
        gl_FragColor = vec4(c, 1.0); #include <colorspace_fragment>
      }`.replace("; #include", ";\n#include"),
  });
  const o = new THREE.Mesh(new THREE.SphereGeometry(r, 32, 20), m); o.raycast = () => {}; o.userData.deco = true; o.frustumCulled = false; o.renderOrder = -10;
  return o;
}

const NOISE = `varying vec3 vWP;
float h2(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float n2(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h2(i), h2(i + vec2(1, 0)), f.x), mix(h2(i + vec2(0, 1)), h2(i + vec2(1, 1)), f.x), f.y); }
`;
/** Et materiale, hvis farve males i shaderen ud fra verdenskoordinater. */
function painted(THREE, key, color, code, o = {}) {
  const m = new THREE.MeshStandardMaterial({ color, roughness: 0.9, ...o });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = "varying vec3 vWP;\n" + sh.vertexShader.replace("#include <worldpos_vertex>", "#include <worldpos_vertex>\n vWP = (modelMatrix * vec4(transformed, 1.0)).xyz;");
    sh.fragmentShader = NOISE + sh.fragmentShader.replace("#include <color_fragment>", `#include <color_fragment>\n{ vec2 p = vWP.xz; vec3 c = diffuseColor.rgb; ${code} diffuseColor.rgb = c; }`);
  };
  m.customProgramCacheKey = () => "cad-" + key;
  return m;
}
export const grass = (THREE) => painted(THREE, "graes", 0x9db873, `float w = fwidth(p.x) + fwidth(p.y), a = mix(n2(p / 5200.0) * 0.6 + n2(p / 1300.0) * 0.4, 0.5, smoothstep(150.0, 900.0, w)), b = n2(p / 90.0), far = smoothstep(20.0, 120.0, w); c *= 0.90 + 0.18 * a + (b - 0.5) * 0.26 * (1.0 - far); c.r *= 0.94 + 0.12 * a;`, { roughness: 1 });
export const wood = (THREE, o) => painted(THREE, "traegulv", 0xc9a274, `float w = 140.0, i = floor(p.y / w), x = p.x + h2(vec2(i, 7.0)) * 2100.0, j = floor(x / 2100.0), aw = max(fwidth(p.y), 0.4);
  float g = max(1.0 - smoothstep(2.0, 2.0 + aw, mod(p.y, w)), 1.0 - smoothstep(2.0, 2.0 + aw, mod(x, 2100.0)));
  c *= 0.86 + 0.24 * h2(vec2(i, j)) + 0.07 * (n2(vec2(x / 260.0, p.y / 11.0)) - 0.5); c *= 1.0 - 0.45 * g * (1.0 - smoothstep(6.0, 30.0, aw));`, { roughness: 0.55, ...o });
export const tiles = (THREE, o) => painted(THREE, "fliser", 0xd5dade, `vec2 q = mod(p, 300.0); float aw = max(fwidth(p.x) + fwidth(p.y), 0.5), g = max(1.0 - smoothstep(4.0, 4.0 + aw, q.x), 1.0 - smoothstep(4.0, 4.0 + aw, q.y));
  c *= 0.95 + 0.08 * h2(floor(p / 300.0)); c = mix(c, vec3(0.42, 0.44, 0.46), g * 0.6 * (1.0 - smoothstep(20.0, 90.0, aw)));`, { roughness: 0.35, ...o });

const rnd = (n) => { const x = Math.sin(n * 127.1 + 11.7) * 43758.5453; return x - Math.floor(x); };
/** Et enkelt løvtræ. Pynt: tæller aldrig med i solstudiet (userData.deco). */
export function tree(THREE, h, seed) {
  const g = new THREE.Group(), leaf = new THREE.MeshStandardMaterial({ color: new THREE.Color().setHSL(0.25 + rnd(seed) * 0.05, 0.36, 0.34 + rnd(seed + 1) * 0.08), roughness: 1, flatShading: true });
  const tr = new THREE.Mesh(new THREE.CylinderGeometry(h * 0.018, h * 0.03, h * 0.45, 7), new THREE.MeshStandardMaterial({ color: 0x6b5644, roughness: 1 })); tr.position.y = h * 0.22; g.add(tr);
  for (let i = 0; i < 6; i++) { const r = h * (0.17 + rnd(seed + i * 3) * 0.09), a = i * 2.4 + seed, o = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 1), leaf); o.position.set(Math.cos(a) * h * 0.13, h * (0.5 + rnd(seed + i * 5) * 0.32), Math.sin(a) * h * 0.13); o.rotation.set(seed + i, i, 0); g.add(o); }
  g.traverse((o) => { o.castShadow = true; o.receiveShadow = true; o.userData.deco = true; });
  return g;
}

/** Møbler bygget af rigtige dele. Lokale mål: x = bredde, z = dybde (ryggen mod −z), y = op. Ukendte typer bliver en klods. */
export function furniture(THREE, t, c, mat) {
  const g = new THREE.Group(), w = t.w, d = t.d, H = c.h, M = {};
  const m = (hex, o = {}) => (M[hex + JSON.stringify(o)] ||= mat(hex, o));
  const b = (ww, hh, dd, x, y, z, mm) => { const o = new THREE.Mesh(new THREE.BoxGeometry(ww, hh, dd), mm); o.position.set(x, y + hh / 2, z); o.castShadow = o.receiveShadow = true; g.add(o); return o; };
  const cyl = (r, hh, x, y, z, mm, r2 = r) => { const o = new THREE.Mesh(new THREE.CylinderGeometry(r2, r, hh, 24), mm); o.position.set(x, y + hh / 2, z); o.castShadow = o.receiveShadow = true; g.add(o); return o; };
  const legs = (hh, mm, k = 50) => { for (const sx of [-1, 1]) for (const sz of [-1, 1]) b(k, hh, k, sx * (w / 2 - k), 0, sz * (d / 2 - k), mm); };
  const oak = m(0xb98f62, { roughness: 0.6 }), dark = m(0x2e3238, { roughness: 0.6 }), white = m(0xf3f3f0, { roughness: 0.5 }), steel = m(0xc3c8cc, { roughness: 0.3, metalness: 0.6 }), stone = m(0x4b4f55, { roughness: 0.35 });
  const fronts = (n, h0, h1, mm) => { const s = w / n; for (let i = 0; i < n; i++) { b(s - 8, h1 - h0 - 8, 18, -w / 2 + s * (i + 0.5), h0 + 4, d / 2, mm); b(s * 0.4, 10, 14, -w / 2 + s * (i + 0.5), h1 - 50, d / 2 + 14, dark); } };
  switch (t.type) {
    case "seng1": case "seng2": {
      b(w, 260, d, 0, 60, 0, oak); b(w - 40, 190, d - 60, 0, 320, 10, white); b(w + 60, 1000, 60, 0, 0, -d / 2, m(0x8d8478));
      b(w + 10, 90, d * 0.62, 0, 450, d * 0.18, m(0x7f93a3));
      const n = t.type === "seng2" ? 2 : 1; for (let i = 0; i < n; i++) b(w / n - 180, 120, 380, n === 1 ? 0 : (i ? 1 : -1) * w / 4, 500, -d / 2 + 290, white); break; }
    case "sofa": case "lænestol": { const f = m(0x7a8590), f2 = m(0x8b97a2); b(w, 200, d, 0, 100, 0, f); b(w, H - 100, 200, 0, 100, -d / 2 + 100, f); for (const s of [-1, 1]) b(150, 460, d, s * (w / 2 - 75), 100, 0, f); const n = t.type === "sofa" ? 3 : 1, s = (w - 300) / n; for (let i = 0; i < n; i++) { b(s - 12, 150, d - 220, -w / 2 + 150 + s * (i + 0.5), 300, 100, f2); b(s - 30, 330, 130, -w / 2 + 150 + s * (i + 0.5), 440, -d / 2 + 260, f2); } legs(100, dark); break; }
    case "sofabord": b(w, 40, d, 0, H - 40, 0, oak); b(w - 160, 20, d - 160, 0, 140, 0, oak); legs(H - 40, dark, 40); break;
    case "skrivebord": b(w, 30, d, 0, H - 30, 0, oak); legs(H - 30, dark, 45); b(560, 340, 30, 0, H + 110, -d / 2 + 160, dark); b(60, 120, 60, 0, H, -d / 2 + 160, dark); break;
    case "spisebord": { b(w, 40, d, 0, H - 40, 0, oak); legs(H - 40, oak, 70); for (let i = 0; i < 3; i++) for (const s of [-1, 1]) { const x = -w / 2 + (w * (i + 0.5)) / 3, z = s * (d / 2 + 180); b(440, 40, 420, x, 430, z, dark); b(440, 380, 30, x, 470, z + s * 200, dark); for (const a of [-1, 1]) for (const e of [-1, 1]) b(28, 430, 28, x + a * 190, 0, z + e * 180, oak); } break; }
    case "koekken": { b(w, 760, d - 60, 0, 100, -20, white); b(w, 100, d - 120, 0, 0, -40, dark); fronts(Math.max(2, Math.round(w / 600)), 100, 860, m(0xe9e7e1, { roughness: 0.6 })); b(w, 40, d + 20, 0, 860, 0, stone); b(500, 6, 400, -w / 2 + w * 0.18 + 260, 899, -20, steel); b(580, 8, 510, w / 2 - w * 0.25, 900, 0, m(0x111315, { roughness: 0.15 })); b(w, 700, 340, 0, 1450, -d / 2 + 170, white); break; }
    case "koekkenoe": b(w - 60, 860, d - 200, 0, 0, -60, m(0x5b6a63, { roughness: 0.7 })); b(w, 40, d, 0, 860, 0, stone); break;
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
