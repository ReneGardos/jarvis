// Fint lys i 3D-visningen: når huset står stille, tegnes det mange gange med solen og himlen lidt forskudt, og billederne lægges sammen.
// Det giver bløde skygger, mørke kroge under udhæng og møbler og helt glatte kanter – uden ekstra biblioteker.
// Mens man drejer, bruges den hurtige tegning. Er enheden for langsom, springes det fine lys over.

const OMGANGE = 96, VIS_FRA = 24, FOR_LANGSOM = 140;

/** Jævnt spredte tal i 0–1 (R2-følgen): dækker fladen bedre end tilfældige tal. */
export const spredt = (i) => [(0.5 + i * 0.7548776662466927) % 1, (0.5 + i * 0.5698402909980532) % 1];

/** Retning på himlen, tættest omkring zenit, og hvor stærkt lyset herfra skal være, så en vandret flade i alt får styrken 1. */
export function himmelRetning(i) {
  const [u, v] = spredt(i), y = Math.max(0.22, Math.sqrt(1 - u)), r = Math.sqrt(1 - y * y), a = 2 * Math.PI * v;
  return { d: [r * Math.cos(a), y, r * Math.sin(a)], k: 1 / y };
}

/**
 * o: { THREE, renderer, scene, cam, sun, hemi, R, maa(), inde() } →
 * inde() giver { tag, lys }, når man går rundt indenfor: så lyser rummet blødt oppefra (taget skygger ikke), og hjørner og møbler får skygge.
 * { snart(), stop(), fri() }
 * snart() kaldes efter hver hurtig tegning. stop() stiller lyset tilbage og skal kaldes før næste tegning.
 */
export function fintLys({ THREE, renderer, scene, cam, sun, hemi, R, maa = () => true, inde = () => null, himmel = 0xcfe0f5 }) {
  let ur = 0, raf = 0, n = 0, gem = null, langsom = false, A = null, B = null, slut = false;
  const flade = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), rum = new THREE.Scene(), blaa = new THREE.Color(himmel), str = new THREE.Vector2();
  const kvad = (frag, o = {}) => new THREE.ShaderMaterial({
    uniforms: { t: { value: null }, a: { value: 1 } }, depthTest: false, depthWrite: false, transparent: true, ...o,
    vertexShader: "varying vec2 vU; void main(){ vU = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }",
    fragmentShader: `uniform sampler2D t; uniform float a; varying vec2 vU;\nvoid main(){ gl_FragColor = vec4(${frag}, 1.0);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\ngl_FragColor.a = a; }`,
  });
  // Læg til gennemsnittet (loft på meget lyse prikker), og vis det med samme farvekurve som den hurtige tegning
  const laeg = kvad("min(texture2D(t, vU).rgb, vec3(24.0))", { toneMapped: false }), vis = kvad("texture2D(t, vU).rgb");
  const plade = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), laeg); plade.frustumCulled = false; rum.add(plade);
  const tilbage = () => {
    if (!gem) return;
    if (gem.rum) { gem.rum.lys.intensity = gem.rumlys; gem.tag.forEach((o) => (o.castShadow = true)); }
    sun.position.copy(gem.pos); sun.color.copy(gem.farve); sun.intensity = gem.sol; hemi.intensity = gem.hemi;
    cam.clearViewOffset(); renderer.setRenderTarget(null); renderer.autoClear = true; gem = null;
  };
  const stop = () => { clearTimeout(ur); cancelAnimationFrame(raf); ur = raf = 0; tilbage(); };
  const maal = () => {
    renderer.getDrawingBufferSize(str); if (A && A.width === str.x && A.height === str.y) return;
    A?.dispose(); B?.dispose(); const o = { type: THREE.HalfFloatType, generateMipmaps: false };
    A = new THREE.WebGLRenderTarget(str.x, str.y, o); B = new THREE.WebGLRenderTarget(str.x, str.y, { ...o, depthBuffer: false });
  };
  const paa = (m, t, a, maalet) => { m.uniforms.t.value = t.texture; m.uniforms.a.value = a; plade.material = m; renderer.setRenderTarget(maalet); renderer.autoClear = false; renderer.render(rum, flade); renderer.autoClear = true; };
  /** Én omgang: hver tredje gang solen (en lille skive, ikke et punkt), ellers et stykke af himlen. */
  const omgang = () => {
    const [jx, jy] = spredt(n + 1), til = sun.target.position, sol = n % 3 === 0, i = Math.floor(n / 3);
    if (sol) {
      const [u, v] = spredt(i), r = Math.sqrt(u) * 0.016, a = 2 * Math.PI * v, d = gem.pos.clone().sub(til), L = d.length(), x = new THREE.Vector3(0, 1, 0).cross(d).normalize(), y = d.clone().cross(x).normalize();
      sun.position.copy(gem.pos).addScaledVector(x, Math.cos(a) * r * L).addScaledVector(y, Math.sin(a) * r * L); sun.color.copy(gem.farve); sun.intensity = gem.sol * 3;
    } else {
      const h = himmelRetning(n - i - 1); sun.position.set(til.x + h.d[0] * R * 3, h.d[1] * R * 3, til.z + h.d[2] * R * 3); sun.color.copy(blaa); sun.intensity = gem.hemi * 0.86 * 1.5 * h.k;
      if (gem.rum) { sun.color.set(0xfff6ea); sun.intensity = gem.rumlys * 0.62 * 1.5 * h.k; }
    }
    if (gem.rum) { gem.rum.lys.intensity = gem.rumlys * 0.6; gem.tag.forEach((o) => (o.castShadow = sol)); }
    hemi.intensity = gem.hemi * 0.16;
    cam.setViewOffset(str.x, str.y, jx - 0.5, jy - 0.5, str.x, str.y);
    renderer.setRenderTarget(A); renderer.render(scene, cam); paa(laeg, A, 1 / (n + 1), B); renderer.setRenderTarget(null); n++;
  };
  const gang = () => {
    raf = 0; if (slut || !maa()) return stop();
    const t0 = performance.now();
    if (!gem) { maal(); gem = { pos: sun.position.clone(), farve: sun.color.clone(), sol: sun.intensity, hemi: hemi.intensity, rum: inde() }; if (gem.rum) { gem.rumlys = gem.rum.lys.intensity; gem.tag = gem.rum.tag.filter((o) => o.castShadow); } n = 0; }
    omgang();
    if (n === 1) {   // mål, hvor lang tid én omgang tager på denne enhed
      const p = new Uint16Array(4); try { renderer.readRenderTargetPixels(B, 0, 0, 1, 1, p); } catch {}
      if (performance.now() - t0 > FOR_LANGSOM * 3) { langsom = true; return stop(); }
    }
    if (n >= VIS_FRA && n % 3 === 0) { const ny = Math.min(1, 0.3 + (n - VIS_FRA) / 60); paa(vis, B, n >= OMGANGE ? 1 : ny, null); }   // toner ind over den hurtige tegning
    if (n >= OMGANGE) return stop();
    raf = requestAnimationFrame(gang);
  };
  return {
    snart() { clearTimeout(ur); if (langsom || slut) return; ur = setTimeout(() => { ur = 0; raf = requestAnimationFrame(gang); }, 220); },
    stop,
    fri() { slut = true; stop(); A?.dispose(); B?.dispose(); laeg.dispose(); vis.dispose(); plade.geometry.dispose(); },
    get faerdig() { return n >= OMGANGE; },
  };
}
