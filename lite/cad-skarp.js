// Levende 3D → arkitektbillede. Når kameraet står stille, lægges mange billeder oven i hinanden: solen flyttes en anelse hver gang (bløde skygger),
// og lyset kommer skiftevis fra tilfældige steder på himlen (rigtig dybde i hjørner, under tagudhæng og under møbler). Lagene lægges sammen i lineært lys.

/** Jævnt fordelte tal i [0, 1) – samme billede hver gang, uden pletter. */
export const halton = (i, b) => { let f = 1, r = 0; while (i > 0) { f /= b; r += f * (i % b); i = Math.floor(i / b); } return r; };
/** Prøve nr. i: hvert tredje lag er sol, resten himmel. Vægtene passer, så summen af mange lag giver sol = 1 og himmel = 1. */
export function lysproeve(i) {
  const sol = i % 3 === 0, k = Math.floor(i / 3) + 1;
  if (sol) { const r = Math.sqrt(halton(k, 2)), a = 2 * Math.PI * halton(k, 3); return { sol, vaegt: 3, x: r * Math.cos(a), y: r * Math.sin(a) }; }
  const n = i - Math.floor(i / 3), h = 0.06 + 0.94 * halton(n, 2), a = 2 * Math.PI * halton(n, 3), w = Math.sqrt(1 - h * h);
  return { sol, vaegt: 1.5, d: [w * Math.cos(a), h, w * Math.sin(a)] };
}

let langsomTil = 0;   // huskes på tværs af tegninger, så en langsom enhed ikke prøver igen ved hver ændring; efter et minut prøves der igen

import { varmOp } from "./scene-saml.js";
export function skarp(THREE, renderer, scene, cam, { sun, hemi, optaget = () => false, inde = () => false, lofter = [], rum = null, efter = () => {}, lag = 72, kraft = 1 }) {
  const Q = new THREE.PlaneGeometry(2, 2), qs = new THREE.Scene(), qc = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const V = "varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }";
  const laeg = new THREE.ShaderMaterial({ uniforms: { t: { value: null }, a: { value: 1 }, d: { value: null }, P: { value: new THREE.Matrix4() }, Pi: { value: new THREE.Matrix4() }, px: { value: new THREE.Vector2() }, nr: { value: 0 }, R: { value: 1200 }, st: { value: 1 } }, vertexShader: V, fragmentShader: `
    uniform sampler2D t; uniform highp sampler2D d; uniform float a, nr, R, st; uniform mat4 P, Pi; uniform vec2 px; varying vec2 vUv;
    vec3 pos(vec2 u){ vec4 q = Pi * vec4(vec3(u, texture2D(d, u).r) * 2.0 - 1.0, 1.0); return q.xyz / q.w; }
    vec3 h3(vec3 p){ p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.xxy + p.yxx) * p.zyx); }
    // Skygge i kroge og under ting: få tilfældige prøver pr. lag, og lagene lægges sammen til et jævnt billede
    float krog(){ vec3 p = pos(vUv); if (-p.z > 150000.0) return 1.0; vec3 l = p - pos(vUv - vec2(px.x, 0.0)), r = pos(vUv + vec2(px.x, 0.0)) - p, u = pos(vUv + vec2(0.0, px.y)) - p, n = p - pos(vUv - vec2(0.0, px.y));
      vec3 N = normalize(cross(abs(l.z) < abs(r.z) ? l : r, abs(n.z) < abs(u.z) ? n : u)); float s = 0.0;
      for (int i = 0; i < 6; i++) { vec3 h = h3(vec3(gl_FragCoord.xy, nr * 7.0 + float(i) * 13.0 + 1.0)); float f = h.x * 6.2831853, z = h.y * 2.0 - 1.0, w = sqrt(max(0.0, 1.0 - z * z)); vec3 q = p + N * (3.0 - p.z * 0.0006) + normalize(N * 1.001 + vec3(w * cos(f), w * sin(f), z)) * R * h.z * h.z;
        vec4 k = P * vec4(q, 1.0); vec2 v = k.xy / k.w * 0.5 + 0.5; if (v.x < 0.0 || v.y < 0.0 || v.x > 1.0 || v.y > 1.0) continue; float dz = pos(v).z - q.z; s += smoothstep(0.0, 6.0 - p.z * 0.0006, dz) * (1.0 - smoothstep(R * 0.5, R * 1.3, dz)); }
      return 1.0 - st * s / 6.0; }
    void main(){ vec3 c = min(texture2D(t, vUv).rgb, vec3(12.0)); if (st > 0.0) c *= pow(vec3(krog()), vec3(0.92, 1.0, 1.06)); gl_FragColor = vec4(c, a); }`, transparent: true, depthTest: false, depthWrite: false, toneMapped: false });
  const vis = new THREE.ShaderMaterial({ uniforms: { t: { value: null }, l: { value: null }, k: { value: 1 }, kraft: { value: kraft } }, vertexShader: V, fragmentShader: "uniform sampler2D t, l; uniform float k, kraft; varying vec2 vUv; void main(){ gl_FragColor = vec4(mix(texture2D(l, vUv).rgb, texture2D(t, vUv).rgb, k), 1.0);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n vec3 c = gl_FragColor.rgb; c = mix(c, c * c * (3.0 - 2.0 * c), 0.38 * kraft); float g = dot(c, vec3(0.3, 0.59, 0.11)); c = mix(vec3(g), c, 1.0 + 0.05 * kraft); c *= mix(vec3(0.985, 1.0, 1.02), vec3(1.02, 1.0, 0.975), smoothstep(0.15, 0.8, g)); vec2 q = vUv - 0.5; c *= 1.0 - 0.22 * kraft * dot(q, q); gl_FragColor.rgb = mix(gl_FragColor.rgb, c, k);\n}", depthTest: false, depthWrite: false });
  const quad = new THREE.Mesh(Q, laeg); quad.frustumCulled = false; qs.add(quad);
  const hvidt = new THREE.Color(0xfffaf2);   // himmellyset er kun svagt blåt, ellers bliver alt gråt blåligt
  let maal = null, uret = 0, raf = 0, n = 0, doed = false, flyttet = false, W = 0, H = 0;
  const stop = () => { clearTimeout(uret); cancelAnimationFrame(raf); uret = raf = 0; n = 0; };
  const tegnQuad = (m, til) => { const ac = renderer.autoClear; renderer.autoClear = false; quad.material = m; renderer.setRenderTarget(til); renderer.render(qs, qc); renderer.setRenderTarget(null); renderer.autoClear = ac; };
  const klar = () => {
    const c = renderer.domElement, f = Math.min(1, Math.sqrt(4.2e6 / Math.max(1, c.width * c.height))), w = Math.max(2, Math.round(c.width * f)), h = Math.max(2, Math.round(c.height * f));
    if (maal && w === W && h === H) return; maal?.forEach((t) => t.dispose()); W = w; H = h;
    const o = { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false };
    maal = [new THREE.WebGLRenderTarget(w, h, { ...o, samples: 4 }), new THREE.WebGLRenderTarget(w, h, { ...o, depthBuffer: false }), new THREE.WebGLRenderTarget(w, h, o)]; maal[2].depthTexture = new THREE.DepthTexture(w, h, THREE.UnsignedIntType);
  };
  /** Ét lag med sit eget lys. Alt sættes tilbage bagefter, så det levende billede er uændret. */
  const etLag = (i) => {
    const p = lysproeve(i), pos = sun.position.clone(), farve = sun.color.clone(), si = sun.intensity, hi = hemi.intensity, m = sun.target.position, r = pos.distanceTo(m), I = inde(), ri = rum?.intensity || 0, dag = i % 3 === 1;   // indenfor: hvert andet himmellag er dagslys, der kun kan komme ind ad vinduerne
     let skjult = [];
    if (p.sol) { const ud = pos.clone().sub(m).normalize(), s1 = new THREE.Vector3(-ud.z, 0, ud.x).normalize(), s2 = ud.clone().cross(s1); sun.position.addScaledVector(s1, p.x * r * 0.022).addScaledVector(s2, p.y * r * 0.022); sun.intensity = si * p.vaegt; }
    else { const y = I ? (dag ? 0.05 + 0.5 * p.d[1] : 0.28 + 0.72 * p.d[1]) : p.d[1], f = Math.sqrt((1 - y * y) / Math.max(1e-6, 1 - p.d[1] ** 2)); sun.position.set(m.x + p.d[0] * f * r, m.y + y * r, m.z + p.d[2] * f * r); sun.color.copy(hemi.color).lerp(hvidt, 0.55); sun.intensity = hi * (I ? (dag ? 15 : 3.4) : 1.5) * p.vaegt;
      if (I && !dag) { skjult = lofter.filter((o) => o.castShadow); skjult.forEach((o) => (o.castShadow = false)); sun.color.set(0xfff6ea); } }   // indenfor falder det bløde lys fra hele loftet, så møbler og hjørner får dybde
    if (I) rum.intensity = ri * 0.46;
    hemi.intensity = hi * (I ? 0.24 : 0.30);
    cam.setViewOffset(W, H, halton(i + 1, 2) - 0.5, halton(i + 1, 3) - 0.5, W, H);
    renderer.shadowMap.needsUpdate = flyttet = true;   // lyset står et nyt sted i hvert lag, så skyggerne skal regnes om (det levende billede gemmer dem ellers)
    renderer.setRenderTarget(maal[2]); renderer.render(scene, cam); renderer.setRenderTarget(null);
    const U = laeg.uniforms; U.P.value.copy(cam.projectionMatrix); U.Pi.value.copy(cam.projectionMatrixInverse); U.px.value.set(1 / W, 1 / H); U.nr.value = i; U.d.value = maal[2].depthTexture; U.R.value = I ? 1100 : 1500; U.st.value = I ? 1 : 0.8;
    cam.clearViewOffset(); sun.position.copy(pos); sun.color.copy(farve); sun.intensity = si; hemi.intensity = hi; if (I) { rum.intensity = ri; skjult.forEach((o) => (o.castShadow = true)); }
    laeg.uniforms.t.value = maal[2].texture; laeg.uniforms.a.value = 1 / (i + 1); tegnQuad(laeg, maal[1]);
  };
  const levende = () => { renderer.shadowMap.needsUpdate = true; renderer.setRenderTarget(maal[0]); renderer.render(scene, cam); renderer.setRenderTarget(null); };
  const frem = (k) => { vis.uniforms.t.value = maal[1].texture; vis.uniforms.l.value = maal[0].texture; vis.uniforms.k.value = k; vis.uniforms.kraft.value = inde() ? kraft * 0.6 : kraft;   // indenfor uden ekstra kontrast
    tegnQuad(vis, null); };
  /* Det skarpe billede tegnes i et andet format og skal have sine egne grafikprogrammer: de gøres klar i baggrunden første gang */
  let varmer = null; const ro2 = () => { uret = setTimeout(() => { uret = 0; raf = requestAnimationFrame(videre); }, 60); };
  const varm = () => (varmer ||= (() => { klar(); renderer.setRenderTarget(maal[0]); const p = varmOp(renderer, scene, cam); renderer.setRenderTarget(null); return p.then(() => { renderer.varmSkarp = true; varmer = null; }); })());
  let sidst = 0, tid = 0, tunge = 0;
  const videre = (nu) => {
    raf = 0; if (doed || optaget() || document.hidden) return stop();
    if (n === 0) { klar(); levende(); tid = tunge = 0; } else { tid += nu - sidst; tunge = nu - sidst > 400 ? tunge + 1 : 0; }
    sidst = nu;
    if (n > 0 && ((n <= 6 && tid > 700) || tunge > 1)) { langsomTil = performance.now() + 60000; return stop(); }   // en langsom maskine beholder det billede, den har. Grafikken kan først sætte sig i kø efter de første lag, så farten måles hele vejen
    etLag(n++); if (n >= 8) frem(Math.min(1, (n - 7) / 22));
    if (n < (inde() ? lag * 2 : lag)) raf = requestAnimationFrame(videre); else efter();
  };
  return {
    stop,
    /** Har lagene flyttet lyset siden sidst? Så skal det næste almindelige billede have friske skygger. */
    nyeSkygger() { const f = flyttet; flyttet = false; return f; },
    /** Kald efter hvert almindeligt billede: begynder forfra, når der har været ro et øjeblik. */
    ro(ms = 260) { stop(); if (performance.now() > langsomTil && !doed) uret = setTimeout(() => { uret = 0; if (doed || renderer.varmSkarp) { raf = requestAnimationFrame(videre); return; } varm().then(() => { if (!doed && !uret && !raf) ro2(); }); }, ms); },
    /** Færdigt billede med det samme (til gemte billeder og fremvisning). */
    fuld(antal = 48) { stop(); if (!antal) return; klar(); for (let i = 0; i < antal; i++) etLag(i); frem(1); },
    /** Hvor mange lag kan nås på ms millisekunder? 0 lag, hvis maskinen er for langsom. */
    proev(ms) { klar(); const t0 = performance.now(); etLag(0); renderer.readRenderTargetPixels(maal[2], 0, 0, 1, 1, new Uint16Array(4)); const t = performance.now() - t0; return t > ms ? 0 : Math.max(12, Math.min(48, Math.round((ms * 9) / Math.max(1, t)))); },
    get langsom() { return performance.now() < langsomTil; }, get lag() { return n; },
    luk() { stop(); doed = true; maal?.forEach((t) => t.dispose()); maal = null; Q.dispose(); laeg.dispose(); vis.dispose(); },
  };
}

/**
 * Lys og farver som i et fotografi: AgX (samme slags som i Blender) holder farven i stærk sol, og bagefter lægges kontrast og mætning på, så billedet ikke bliver mælket.
 * Kun det virkelige udtryk bruger det – papir og streg skal være helt hvidt.
 */
export function fotoLys(THREE, renderer, on = true) {
  const K = THREE.ShaderChunk, tom = "vec3 CustomToneMapping( vec3 color ) { return color; }";
  if (K.tonemapping_pars_fragment.includes(tom)) K.tonemapping_pars_fragment = K.tonemapping_pars_fragment.replace(tom, `vec3 CustomToneMapping( vec3 color ) {
    // AgX, kontrast og mætning regnet sammen: én log2 og ingen pow, fordi det køres for hvert eneste punkt på skærmen
    vec3 c = mat3( vec3( 0.544812, 0.140419, 0.088817 ), vec3( 0.373797, 0.754108, 0.178860 ), vec3( 0.081381, 0.105397, 0.732315 ) ) * ( color * toneMappingExposure );
    c = clamp( log2( max( c, 1e-10 ) ) * 0.060606 + 0.755996, 0.0, 1.0 );
    vec3 q = c * c; c = ( ( 15.5 * q - 40.14 * c + 31.96 ) * q - 6.868 * c + 0.4298 ) * q + 0.1191 * c - 0.00232;
    c = mat3( vec3( 1.46668, -0.23302, -0.23302 ), vec3( -0.41905, 1.28065, -0.41905 ), vec3( -0.04763, -0.04763, 1.65206 ) ) * c;
    c = clamp( ( c - 0.045 ) * 1.13, 0.0, 1.0 ); c = c * ( 0.58 + c * ( 1.26 - 0.84 * c ) );
    c = c * c * ( 0.74 + 0.26 * c );   // = c^2,2
    return max( mat3( vec3( 1.6605, -0.1246, -0.0182 ), vec3( -0.5876, 1.1329, -0.1006 ), vec3( -0.0728, -0.0083, 1.1187 ) ) * c, 0.0 ); }`);
  const kan = on && !K.tonemapping_pars_fragment.includes(tom);
  renderer.toneMapping = kan ? THREE.CustomToneMapping : THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = kan ? 1.5 : 0.92;
}
