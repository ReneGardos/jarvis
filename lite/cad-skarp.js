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
  const laeg = new THREE.ShaderMaterial({ uniforms: { t: { value: null }, a: { value: 1 } }, vertexShader: V, fragmentShader: "uniform sampler2D t; uniform float a; varying vec2 vUv; void main(){ gl_FragColor = vec4(min(texture2D(t, vUv).rgb, vec3(12.0)), a); }", transparent: true, depthTest: false, depthWrite: false, toneMapped: false });
  const vis = new THREE.ShaderMaterial({ uniforms: { t: { value: null }, l: { value: null }, k: { value: 1 }, kraft: { value: kraft } }, vertexShader: V, fragmentShader: "uniform sampler2D t, l; uniform float k, kraft; varying vec2 vUv; void main(){ gl_FragColor = vec4(mix(texture2D(l, vUv).rgb, texture2D(t, vUv).rgb, k), 1.0);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n vec3 c = gl_FragColor.rgb; c = mix(c, c * c * (3.0 - 2.0 * c), 0.30 * kraft); float g = dot(c, vec3(0.3, 0.59, 0.11)); c = mix(vec3(g), c, 1.0 + 0.05 * kraft); c *= mix(vec3(0.985, 1.0, 1.02), vec3(1.02, 1.0, 0.975), smoothstep(0.15, 0.8, g)); vec2 q = vUv - 0.5; c *= 1.0 - 0.22 * kraft * dot(q, q); gl_FragColor.rgb = mix(gl_FragColor.rgb, c, k);\n}", depthTest: false, depthWrite: false });
  const quad = new THREE.Mesh(Q, laeg); quad.frustumCulled = false; qs.add(quad);
  const hvidt = new THREE.Color(0xfffaf2);   // himmellyset er kun svagt blåt, ellers bliver alt gråt blåligt
  let maal = null, uret = 0, raf = 0, n = 0, doed = false, flyttet = false, W = 0, H = 0;
  const stop = () => { clearTimeout(uret); cancelAnimationFrame(raf); uret = raf = 0; n = 0; };
  const tegnQuad = (m, til) => { const ac = renderer.autoClear; renderer.autoClear = false; quad.material = m; renderer.setRenderTarget(til); renderer.render(qs, qc); renderer.setRenderTarget(null); renderer.autoClear = ac; };
  const klar = () => {
    const c = renderer.domElement, f = Math.min(1, Math.sqrt(4.2e6 / Math.max(1, c.width * c.height))), w = Math.max(2, Math.round(c.width * f)), h = Math.max(2, Math.round(c.height * f));
    if (maal && w === W && h === H) return; maal?.forEach((t) => t.dispose()); W = w; H = h;
    const o = { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false };
    maal = [new THREE.WebGLRenderTarget(w, h, { ...o, samples: 4 }), new THREE.WebGLRenderTarget(w, h, { ...o, depthBuffer: false }), new THREE.WebGLRenderTarget(w, h, o)];
  };
  /** Ét lag med sit eget lys. Alt sættes tilbage bagefter, så det levende billede er uændret. */
  const etLag = (i) => {
    const p = lysproeve(i), pos = sun.position.clone(), farve = sun.color.clone(), si = sun.intensity, hi = hemi.intensity, m = sun.target.position, r = pos.distanceTo(m), I = inde(), ri = rum?.intensity || 0; let skjult = [];
    if (p.sol) { const ud = pos.clone().sub(m).normalize(), s1 = new THREE.Vector3(-ud.z, 0, ud.x).normalize(), s2 = ud.clone().cross(s1); sun.position.addScaledVector(s1, p.x * r * 0.022).addScaledVector(s2, p.y * r * 0.022); sun.intensity = si * p.vaegt; }
    else { const y = I ? 0.28 + 0.72 * p.d[1] : p.d[1], f = Math.sqrt((1 - y * y) / Math.max(1e-6, 1 - p.d[1] ** 2)); sun.position.set(m.x + p.d[0] * f * r, m.y + y * r, m.z + p.d[2] * f * r); sun.color.copy(hemi.color).lerp(hvidt, 0.55); sun.intensity = hi * (I ? 7 : 1.62) * p.vaegt;
      if (I) { skjult = lofter.filter((o) => o.castShadow); skjult.forEach((o) => (o.castShadow = false)); sun.color.set(0xfff6ea); } }   // indenfor falder det bløde lys fra hele loftet, så møbler og hjørner får dybde
    if (I) rum.intensity = ri * 0.46;
    hemi.intensity = hi * (I ? 0.42 : 0.15);
    cam.setViewOffset(W, H, halton(i + 1, 2) - 0.5, halton(i + 1, 3) - 0.5, W, H);
    renderer.shadowMap.needsUpdate = flyttet = true;   // lyset står et nyt sted i hvert lag, så skyggerne skal regnes om (det levende billede gemmer dem ellers)
    renderer.setRenderTarget(maal[2]); renderer.render(scene, cam); renderer.setRenderTarget(null);
    cam.clearViewOffset(); sun.position.copy(pos); sun.color.copy(farve); sun.intensity = si; hemi.intensity = hi; if (I) { rum.intensity = ri; skjult.forEach((o) => (o.castShadow = true)); }
    laeg.uniforms.t.value = maal[2].texture; laeg.uniforms.a.value = 1 / (i + 1); tegnQuad(laeg, maal[1]);
  };
  const levende = () => { renderer.shadowMap.needsUpdate = true; renderer.setRenderTarget(maal[0]); renderer.render(scene, cam); renderer.setRenderTarget(null); };
  const frem = (k) => { vis.uniforms.t.value = maal[1].texture; vis.uniforms.l.value = maal[0].texture; vis.uniforms.k.value = k; vis.uniforms.kraft.value = inde() ? kraft * 0.15 : kraft;   // indenfor uden ekstra kontrast
    tegnQuad(vis, null); };
  /* Det skarpe billede tegnes i et andet format og skal have sine egne grafikprogrammer: de gøres klar i baggrunden første gang */
  let varmer = null; const ro2 = () => { uret = setTimeout(() => { uret = 0; raf = requestAnimationFrame(videre); }, 60); };
  const varm = () => (varmer ||= (() => { klar(); renderer.setRenderTarget(maal[0]); const p = varmOp(renderer, scene, cam); renderer.setRenderTarget(null); return p.then(() => { renderer.varmSkarp = true; varmer = null; }); })());
  let sidst = 0, tid = 0;
  const videre = (nu) => {
    raf = 0; if (doed || optaget() || document.hidden) return stop();
    if (n === 0) { klar(); levende(); tid = 0; } else tid += nu - sidst;
    sidst = nu;
    if (n > 0 && n <= 6 && tid > 700) { langsomTil = performance.now() + 60000; return stop(); }   // en langsom maskine beholder det almindelige billede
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
