// Lærredets 3D-visning som en selvstændig del: mount3d(box, () => scene) → { build(), stop(), renderer … }.
// Bruges af Lærredet og af Bordet. three.js hentes først, når der er brug for den.
import { H, W, to3d, toCanvas, view } from "./sketch.js";
import { backColor } from "./sketch-back.js";
import { easier, glows, groundLine, hazeOf, landscape, moveBody, partLife, partTurn } from "./sketch-3d.js";

const THREE_URL = "./vendor/three.module.min.js";
/** Tekst i rummet: et skilt, der altid vender mod én. */
function sign(T, sh, model) {
  const cv = document.createElement("canvas"), c = cv.getContext("2d"), px = 64; c.font = `600 ${px}px system-ui, sans-serif`;
  cv.width = Math.ceil(c.measureText(sh.text).width) + 20; cv.height = px * 1.4; c.font = `600 ${px}px system-ui, sans-serif`; c.fillStyle = sh.fill === "none" ? "#ffffff" : sh.fill; c.textBaseline = "middle"; c.textAlign = "center"; c.fillText(sh.text, cv.width / 2, cv.height / 2);
  const tex = new T.CanvasTexture(cv); tex.colorSpace = T.SRGBColorSpace;
  const m = new T.Sprite(new T.SpriteMaterial({ map: tex, transparent: true, depthWrite: false })), h = sh.size * 1.4; m.scale.set((h * cv.width) / cv.height, h, 1);
  m.position.set(sh.x - model.cx, model.cy - sh.y + sh.size * 0.35, (sh.depth || 8) + 40); return m;
}
export async function mount3d(box, getScene) {
  const T = await import(/* @vite-ignore */ THREE_URL);
  let drag = null;
  box.innerHTML = "";
  const renderer = new T.WebGLRenderer({ antialias: true, alpha: false, preserveDrawingBuffer: true });
  renderer.setPixelRatio(Math.min(2, devicePixelRatio || 1));
  box.appendChild(renderer.domElement);
  const scene = new T.Scene(); scene.background = new T.Color(backColor(getScene()));
  const camera = new T.PerspectiveCamera(40, 1, 1, 20000);
  scene.add(new T.HemisphereLight(0xffffff, 0x223344, 1.1));
  const sun = new T.DirectionalLight(0xffffff, 1.4); sun.position.set(400, 700, 900); scene.add(sun);
  renderer.shadowMap.enabled = true; sun.castShadow = true; sun.shadow.mapSize.set(1024, 1024); Object.assign(sun.shadow.camera, { left: -1400, right: 1400, top: 1400, bottom: -1400, near: 10, far: 4500 }); sun.shadow.bias = -0.002;
  const group = new T.Group(), world = new T.Group(); scene.add(group, world);
  const three = { T, renderer, scene, camera, group, world, bodies: [], t0: performance.now(), yaw: -0.5, pitch: 0.18, spin: true, raf: 0 };
  renderer.domElement.addEventListener("pointerdown", (e) => { drag = [e.clientX, e.clientY, three.yaw, three.pitch]; three.spin = false; renderer.domElement.setPointerCapture?.(e.pointerId); });
  renderer.domElement.addEventListener("pointermove", (e) => { if (!drag) return; three.yaw = drag[2] + (e.clientX - drag[0]) * 0.01; three.pitch = Math.max(-1.2, Math.min(1.2, drag[3] + (e.clientY - drag[1]) * 0.01)); });
  for (const ev of ["pointerup", "pointercancel"]) renderer.domElement.addEventListener(ev, () => { drag = null; });
  const fit = () => { const w = box.clientWidth || 600, h = Math.round(w * (H / W)); renderer.setSize(w, h, false); renderer.domElement.style.width = "100%"; renderer.domElement.style.height = "auto"; camera.aspect = w / h; camera.updateProjectionMatrix(); };
  three.ro = new ResizeObserver(fit); three.ro.observe(box); fit();
  three.fit = fit;
  const quality = (lv) => {
    renderer.setPixelRatio(lv >= 1 ? 1 : Math.min(2, devicePixelRatio || 1)); fit();
    const sh = lv < 2; if (renderer.shadowMap.enabled !== sh) { renderer.shadowMap.enabled = sh; sun.castShadow = sh; scene.traverse((x) => { if (x.material) x.material.needsUpdate = true; }); }
  };
  const loop = () => {
    if (three.dead || !box.isConnected) return three.stop();
    const now = performance.now(), dt = now - (three.lastT || now); three.lastT = now;
    if (!three.recording && dt > 0 && dt < 1000) {                            // hakker det, skruer 3D selv ned
      three.ms = (three.ms || 0) + dt; three.n = (three.n || 0) + 1;
      if (three.n >= 40) { const lv = easier(three.ms / three.n, three.level || 0); three.ms = three.n = 0; if (lv !== (three.level || 0)) { three.level = lv; quality(lv); } }
    }
    if (three.orbit) three.yaw = three.orbit.yaw + Math.PI * 2 * Math.min(1, (now - three.t0) / three.orbit.len);   // film uden bevægelser: én omgang rundt om tegningen
    else if (three.spin) three.yaw += Math.min(0.02, 0.00036 * dt);
    const d = three.dist || 1500, S3 = three.scene3;
    if (three.floor) three.pitch = Math.max(0.03, three.pitch);        // ikke ned under jorden
    if (S3?.acts?.length) {                                            // tingene bevæger sig også i 3D
      const k = (((performance.now() - three.t0) / 1000) % (S3.seconds || 6)) / (S3.seconds || 6);
      S3.acts.forEach((a, i) => {
        const m = three.bodies[a.name], f = S3.objects?.[a.name]; if (!m || !f) return;
        if (a.act === "blink") { const o = 0.35 + 0.65 * (0.5 + 0.5 * Math.cos(Math.PI * 8 * (a.laps || 1) * k)); m.traverse((x) => { if (x.material) { x.material.transparent = true; x.material.opacity = o; } }); return; }
        const b = moveBody(f, a, k, a.name, i), h = m.userData.home;
        m.position.set(h[0] + b.dx, h[1] + b.dy, b.dz); m.rotation.set(0, b.yaw, b.roll, "YXZ"); m.scale.set(b.sx, b.sy, 1);
        for (const x of m.userData.alive || []) x.rotation.set(...partTurn(x.userData.how, k, a.laps, x.userData.side));
      });
    }
    camera.position.set(Math.sin(three.yaw) * Math.cos(three.pitch) * d, Math.sin(three.pitch) * d, Math.cos(three.yaw) * Math.cos(three.pitch) * d);
    camera.lookAt(0, 0, 0); renderer.render(scene, camera); three.raf = requestAnimationFrame(loop);
  };
  three.loop = loop;
  three.stop = () => { three.dead = true; cancelAnimationFrame(three.raf); try { renderer.dispose(); renderer.forceContextLoss?.(); } catch {} three.ro?.disconnect(); };
  three.build = () => {
    // Byg modellen (igen) af den nuværende tegning
    const { group, world } = three, s3 = getScene(), model = to3d(view(s3));
    for (const g of [group, world]) { g.traverse((m) => { m.geometry?.dispose(); m.material?.map?.dispose(); m.material?.dispose(); }); g.clear(); }
    // hver ting er sin egen gruppe med midten i nul, så hele tingen kan flytte sig, dreje og vende
    const bodies = {}; three.bodies = bodies; three.scene3 = s3;
    const bodyOf = (name) => {
      const f = name && s3.objects?.[name]; if (!f) return group;
      if (!bodies[name]) { const g = new T.Group(), h = [f.x + f.w / 2 - model.cx, model.cy - f.y - f.h / 2]; g.userData.home = h; g.position.set(h[0], h[1], 0); group.add(g); bodies[name] = g; }
      return bodies[name];
    };
    for (const p of model.parts) {
      const act = s3.acts?.find((a) => a.name === p.group), life = act && partLife(p.group, act.act, p.id), xs = p.points.map((q) => q[0]), ys = p.points.map((q) => q[1]);
      // omdrejningspunktet: hjulets midte, benets hofte, fuglens skulder, sommerfuglens krop
      const mid = (Math.min(...xs) + Math.max(...xs)) / 2, piv = !life ? [0, 0] : life.at ? (([x, y]) => [x - model.cx, model.cy - y])(toCanvas(s3.objects[p.group], ...life.at)) : [mid, life.how === "ben" ? Math.max(...ys) : (Math.min(...ys) + Math.max(...ys)) / 2];
      const shape = new T.Shape(p.points.map(([x, y]) => new T.Vector2(x - piv[0], y - piv[1])));
      const bev = Math.min(6, p.depth * 0.15);
      const geo = new T.ExtrudeGeometry(shape, { depth: p.depth, bevelEnabled: p.depth > 12, bevelThickness: bev, bevelSize: bev * 0.8, bevelSegments: 2, curveSegments: 8 });
      const lit = glows(p.group), mat = lit ? new T.MeshBasicMaterial({ color: p.color }) : new T.MeshStandardMaterial({ color: p.color, roughness: 0.6, metalness: 0.05 });
      const mesh = new T.Mesh(geo, mat), body = bodyOf(p.group), home = body.userData.home || [0, 0];
      mesh.position.set(piv[0] - home[0], piv[1] - home[1], p.z); mesh.castShadow = !lit; mesh.receiveShadow = !lit; body.add(mesh);
      if (life) {
        const live = (body.userData.alive ||= []), add = (m, side) => { m.userData.how = life.how; m.userData.side = side; live.push(m); };
        add(mesh, life.how === "ben" ? (/2$/.test(p.id) ? -1 : 1) : life.how === "fold" ? (mid < piv[0] ? 1 : -1) : 1);
        if (life.how === "vinge") { const w2 = mesh.clone(); w2.material = mat.clone(); w2.geometry = geo.clone(); w2.position.z = -p.z - p.depth; body.add(w2); add(w2, -1); }   // en vinge på hver side
        if (life.how === "hjul") { const r = (Math.max(...xs) - Math.min(...xs)) / 2; for (const a of [0, Math.PI / 2]) { const bar = new T.Mesh(new T.BoxGeometry(r * 1.8, r * 0.28, p.depth + 6), new T.MeshStandardMaterial({ color: "#455a64" })); bar.rotation.z = a; bar.position.z = p.depth / 2 + 2; mesh.add(bar); } }
      }
    }
    for (const sh of view(s3).shapes) if (sh.kind === "text") group.add(sign(T, sh, model));   // tekst bliver til skilte
    three.scene.background = new T.Color(backColor(s3));
    const line = groundLine(view(s3)); three.floor = line != null;
    world.add(landscape(T, s3.back, line == null ? 0 : model.cy - line));
    three.scene.fog = line == null ? null : new T.Fog(hazeOf(s3.back), 3200, 8800);
    three.dist = Math.max(model.size * 1.35 + 300, s3.back || s3.acts?.length ? 1150 : 0);
    box.dataset.ready = String(model.parts.length);
    return model.parts.length;
  };
  three.build(); loop();
  return three;
}
