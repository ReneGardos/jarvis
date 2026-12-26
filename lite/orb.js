// Jarvis' kerne: en reaktor i 3D. En glaskugle med ringe, der hver ligger i sin egen vinkel og drejer om en lysende kerne
// (som et gyroskop) – bagsiden af en ring går bag kernen, forsiden foran. Træk med fingeren for at dreje den.
// Hver del har en grund: ringene åbner sig, når Jarvis lytter, løber hurtigere, når den tænker, og kernen sender
// bølger ud, når den taler. Farven følger dagen (--rx) eller tilstanden. Lever med Jarvis' puls (stemmens lydstyrke, tænker, svarer). Partiklerne kan glide over
// i andre former (setShape), så kernen kan forme sig efter den side, man er på.
// Samme API som de tidligere kerner: { setMode, setRings, setShape, wave, destroy }.

const TAU = Math.PI * 2;

/** Jævnt fordelte punkter på en kugle (Fibonacci). Ren funktion. */
export function spherePoints(n) {
  const out = [], g = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < n; i++) {
    const y = 1 - (i / Math.max(1, n - 1)) * 2, r = Math.sqrt(1 - y * y), t = g * i;
    out.push([Math.cos(t) * r, y, Math.sin(t) * r]);
  }
  return out;
}

/** Punkter fordelt langs en lukket 2D-kontur (liste af [x,y] i -1..1), med lidt dybde. Ren funktion. */
export function outlinePoints(n, poly, depth = 0.18) {
  const segs = [], out = [];
  let total = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    segs.push([a, b, l]); total += l;
  }
  for (let k = 0; k < n; k++) {
    let d = ((k * 0.618034) % 1) * total;
    let s = segs[0];
    for (const g of segs) { if (d <= g[2]) { s = g; break; } d -= g[2]; }
    const t = s[2] ? d / s[2] : 0, z = (((k * 0.7548777) % 1) - 0.5) * depth;
    out.push([s[0][0] + (s[1][0] - s[0][0]) * t, s[0][1] + (s[1][1] - s[0][1]) * t, z]);
  }
  return out;
}

const circle = (m = 40, r = 1, cx = 0, cy = 0) => Array.from({ length: m }, (_, i) => [cx + Math.cos((i / m) * TAU) * r, cy + Math.sin((i / m) * TAU) * r]);

/** Former partiklerne kan tage. Ren funktion: navn → n punkter. */
export function shapePoints(name, n) {
  switch (name) {
    case "ring": return Array.from({ length: n }, (_, i) => {
      const a = (i / n) * TAU * 7.0, b = ((i * 0.618034) % 1) * TAU;
      return [Math.cos(a) * (0.8 + Math.cos(b) * 0.18), Math.sin(b) * 0.18, Math.sin(a) * (0.8 + Math.cos(b) * 0.18)];
    });
    case "chat": return outlinePoints(n, [[-0.9, -0.6], [0.9, -0.6], [0.9, 0.35], [-0.1, 0.35], [-0.45, 0.75], [-0.4, 0.35], [-0.9, 0.35]]);
    case "tasks": return outlinePoints(n, [[-0.75, 0.05], [-0.25, 0.55], [0.8, -0.55], [0.65, -0.7], [-0.25, 0.25], [-0.6, -0.1]]);
    case "mail": return outlinePoints(n, [[-0.9, -0.6], [0.9, -0.6], [0, 0.1], [-0.9, -0.6], [-0.9, 0.6], [0.9, 0.6], [0.9, -0.6]]);
    case "pages": return outlinePoints(n, [[-0.6, -0.8], [0.35, -0.8], [0.6, -0.55], [0.6, 0.8], [-0.6, 0.8]]);
    case "agents": return outlinePoints(n, [...circle(30, 0.38, -0.5, 0.25), ...circle(30, 0.38, 0.5, 0.25), ...circle(30, 0.38, 0, -0.45)]);
    default: return spherePoints(n);
  }
}

/**
 * En ring i rummet set forfra. n = ringens normal (enhedsvektor). → { phi, minor, front } til ctx.ellipse:
 * phi er ellipsens drejning, minor dens korte akse (0..1), og front siger, om vinklerne 0..π er den halvdel, der vender mod os.
 * Ren funktion.
 */
export function ringView(n) {
  const [x, y, z] = n, l = Math.hypot(x, y);
  if (l < 1e-6) return { phi: 0, minor: 1, front: true };           // ser lige ned på ringen: en hel cirkel
  const ux = -y / l, uy = x / l;                                     // ringens lange akse i billedet
  const vx = -z * uy, vy = z * ux, vz = x * uy - y * ux;             // v = n × u: den korte akse og dens dybde
  const s = vx * -uy + vy * ux >= 0 ? 1 : -1;
  return { phi: Math.atan2(uy, ux), minor: Math.abs(z), front: s * vz > 0 };
}
/** Del en bue [a, b] ved 0 og π (hvor ringen krydser fra forside til bagside). → [[fra, til, førsteHalvdel]]. Ren funktion. */
export function splitArc(a, b) {
  const out = []; let c = a;
  while (c < b - 1e-9) { const k = Math.floor(c / Math.PI + 1e-9), e = Math.min(b, (k + 1) * Math.PI); out.push([c, e, ((k % 2) + 2) % 2 === 0]); c = e; }
  return out;
}
const rotX = (v, a) => { const c = Math.cos(a), s = Math.sin(a); return [v[0], v[1] * c - v[2] * s, v[1] * s + v[2] * c]; };
const rotY = (v, a) => { const c = Math.cos(a), s = Math.sin(a); return [v[0] * c + v[2] * s, v[1], -v[0] * s + v[2] * c]; };
const rotZ = (v, a) => { const c = Math.cos(a), s = Math.sin(a); return [v[0] * c - v[1] * s, v[0] * s + v[1] * c, v[2]]; };

/** Formen der passer til en side i appen. Ren funktion. */
export function shapeForRoute(route) {
  return { chat: "chat", tasks: "tasks", mail: "mail", pages: "pages", agents: "agents", meeting: "ring", routines: "ring" }[route] || "sphere";
}

/** Tempo og glød pr. tilstand. Ren funktion. */
export const ORB_STYLE = {
  idle: { spin: 0.12, glow: 0.55, tone: "accent" },
  thinking: { spin: 0.45, glow: 0.9, tone: "accent2" },
  streaming: { spin: 0.3, glow: 0.85, tone: "accent" },
  listening: { spin: 0.2, glow: 0.8, tone: "accent" },
  speaking: { spin: 0.25, glow: 1, tone: "accent" },
  acting: { spin: 0.35, glow: 0.85, tone: "accent2" },
  waiting: { spin: 0.15, glow: 0.7, tone: "warn" },
};
export function orbStyle(state) { return ORB_STYLE[state === "busy" ? "thinking" : state] || ORB_STYLE.idle; }

export function mountOrb(el, { rings = [], mode = "idle", onPulse = null, getPulse = null, onHold = null, onTap = null, size: maxSize = 340, shape = "sphere", count = 1600 } = {}) {
  const canvas = document.createElement("canvas");
  canvas.className = "hud-canvas orb-canvas";
  canvas.setAttribute("role", "img");
  canvas.setAttribute("aria-label", "Jarvis' kerne");
  el.appendChild(canvas);
  const ctx = canvas.getContext("2d");
  const css = () => { const g = getComputedStyle(el.isConnected ? el : document.documentElement); const v = (k, d) => g.getPropertyValue(k).trim() || d;
    return { accent: v("--accent", "#4fc3ff"), accent2: v("--accent2", "#9678ff"), rx: v("--rx", ""), warn: v("--warn", "#e7b85c"), ok: v("--ok", "#4fd1a1"), bad: v("--bad", "#f06b7e"), ice: v("--core-ice", "#dcf5ff") }; };
  let C = css(), RGB = {};
  const rgb = (k) => RGB[k] || (RGB[k] = toRgb(C[k] || C.accent));
  const reduce = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  const calm = () => document.documentElement.dataset.motion === "calm";

  const N = count;
  const seed = Array.from({ length: N }, (_, i) => ({ ph: (i * 2.399963) % TAU, sz: 0.6 + ((i * 0.7548777) % 1) * 1.1, tw: (i * 0.618034) % 1 }));
  let cur = spherePoints(N).map((p) => p.slice()), target = shapePoints(shape, N), curShape = shape;
  let state = mode, st = orbStyle(state), glow = st.glow, spin = st.spin, amp = 0, rot = 0, waves = [];
  let iris = 0, tc = null, tiltX = 0, tiltY = 0, velX = 0, velY = 0, grab = false;   // tilt: din finger drejer kernen, og den glider videre af sig selv
  let raf = 0, visible = true, last = performance.now(), t0 = last, S = 0, flat = shape === "sphere" || shape === "ring" ? 0 : 1;

  const size = () => {
    const px = Math.min(el.clientWidth || 260, maxSize), dpr = Math.min(2, window.devicePixelRatio || 1);
    if (px === S && canvas.width === Math.floor(px * dpr)) return;   // iPhone melder "ny størrelse", hver gang adresselinjen glider væk
    canvas.width = canvas.height = px * dpr; canvas.style.width = canvas.style.height = px + "px";
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); S = px;
  };
  size();

  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    const t = (now - t0) / 1000, still = reduce();   // uden bevægelse tegnes ét billede, så alt skal stå rigtigt med det samme
    if (still) glow = st.glow;
    glow += (st.glow - glow) * 0.05; spin += (st.spin - spin) * 0.04;
    // stemmen: rigtig lydstyrke, eller en blød bølge når der tales uden mikrofon-niveau (iPhone-appen)
    let a = (getPulse?.()?.amp) || 0;
    if (a < 0.02 && (state === "speaking" || state === "listening")) a = (state === "speaking" ? 0.4 : 0.22) * (0.5 + 0.5 * Math.abs(Math.sin(t * 6.5) * Math.sin(t * 2.1 + 1)));
    amp += (a - amp) * (a > amp ? 0.35 : 0.12);
    rot += dt * spin * (calm() ? 0.5 : 1);
    // kugle/ring drejer frit; flade former (ikoner) vugger blidt, så de kan læses
    flat += ((curShape === "sphere" || curShape === "ring" ? 0 : 1) - flat) * Math.min(1, dt * 2);
    const ry = rot * (1 - flat) + Math.sin(t * 0.5) * 0.35 * flat, rx = (0.35 + Math.sin(t * 0.23) * 0.18) * (1 - flat) + Math.sin(t * 0.37) * 0.12 * flat, rz = Math.sin(t * 0.17) * 0.08;
    const cy_ = Math.cos(ry), sy_ = Math.sin(ry), cx_ = Math.cos(rx), sx_ = Math.sin(rx), cz_ = Math.cos(rz), sz_ = Math.sin(rz);
    const cx = S / 2, cy = S / 2, lens = 1 - flat, RL = S * 0.37, R = S * 0.33 + (RL * 0.97 - S * 0.33) * lens;
    const breathe = 1 + Math.sin(t * 1.4) * 0.015;
    ctx.clearRect(0, 0, S, S);
    // farven glider blødt mod dagens eller tilstandens tone
    const want = rgb(state === "idle" && C.rx ? "rx" : st.tone).split(",").map(Number);
    tc = tc && !still ? tc.map((v, i) => v + (want[i] - v) * Math.min(1, dt * 4)) : want;
    const A = tc.map(Math.round).join(","), ice = rgb("ice"), k = Math.min(1, dt * 3.2);
    iris += ((state === "listening" ? 1 : state === "speaking" ? 0.45 : 0) - iris) * Math.min(1, dt * 5);
    if (still) iris = state === "listening" ? 1 : state === "speaking" ? 0.45 : 0;
    if (!grab) { tiltX += velX * dt; tiltY += velY * dt; const f = Math.exp(-dt * 1.6); velX *= f; velY *= f; tiltX *= Math.exp(-dt * 0.5); tiltY *= Math.exp(-dt * 0.5); }   // glider ud og finder hjem igen
    if (lens > 0.02) (S < 64 ? drawLens : drawCore)(t, A, ice, cx, cy, RL, lens, false);
    else { const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, R * (1.25 + amp * 0.5));
      g.addColorStop(0, `rgba(${A},${(0.32 + amp * 0.35) * glow})`); g.addColorStop(0.5, `rgba(${A},${0.1 * glow})`); g.addColorStop(1, `rgba(${A},0)`); ctx.fillStyle = g; ctx.fillRect(0, 0, S, S); }
    ctx.save(); ctx.globalCompositeOperation = "lighter";
    // på kuglen er partiklerne fint støv på forsiden (viser, at den drejer); som ikon er de hele formen
    const stride = lens > 0.9 ? (S < 200 ? 6 : 3) : 1, dust = 1 - 0.55 * lens;
    for (let i = 0; i < N; i++) {
      const c = cur[i], tg = target[i], sd = seed[i];
      c[0] += (tg[0] - c[0]) * k; c[1] += (tg[1] - c[1]) * k; c[2] += (tg[2] - c[2]) * k;
      if (i % stride) continue;
      const wob = 1 + amp * (0.18 + 0.14 * Math.sin(sd.ph + t * 9)) * flat + Math.sin(c[1] * 5 - t * 4 + sd.ph * 0.3) * (0.012 + amp * 0.05) * (0.3 + 0.7 * flat);
      const f = breathe * wob;
      let x = c[0] * f, y = c[1] * f, z = c[2] * f;
      let x1 = x * cy_ + z * sy_, z1 = -x * sy_ + z * cy_;
      let y2 = y * cx_ - z1 * sx_, z2 = y * sx_ + z1 * cx_;
      if (lens > 0.5 && z2 < 0.12) continue;                 // bagsiden er skjult af glasset
      const edge = lens > 0.5 ? Math.min(1, (z2 - 0.12) / 0.5) : 1;   // støvet toner ud mod kanten
      const x3 = x1 * cz_ - y2 * sz_, y3 = x1 * sz_ + y2 * cz_;
      const p = 1 + (3 / (3 - z2) - 1) * flat, px = cx + x3 * R * p, py = cy + y3 * R * p, depth = (z2 + 1) / 2;
      const al = Math.min(1, (0.25 + depth * 0.85) * (0.75 + 0.25 * Math.sin(t * 2 + sd.tw * TAU)) * (0.75 + 0.45 * glow)) * dust * edge;
      const sz = sd.sz * (0.7 + depth * 1.1) * (1 + amp * 0.4 * flat) * (S < 64 ? 0.7 : 1);
      ctx.fillStyle = `rgba(${depth > 0.62 ? ice : A},${al.toFixed(3)})`;
      if (sz < 1.5) ctx.fillRect(px - sz / 2, py - sz / 2, sz, sz); else { ctx.beginPath(); ctx.arc(px, py, sz / 2, 0, TAU); ctx.fill(); }
    }
    ctx.restore();
    if (lens > 0.02 && S >= 64) drawCore(t, A, ice, cx, cy, RL, lens, true);
    if (lens > 0.02) drawGlass(t, A, ice, cx, cy, RL, lens);
    // statusringe (diskret, uden tal)
    rings.forEach((r, i) => {
      const rad = S * (0.47 - i * 0.018);
      ctx.lineWidth = 1.4; ctx.lineCap = "round"; ctx.strokeStyle = `rgba(${rgb("accent")},0.08)`;
      ctx.beginPath(); ctx.arc(cx, cy, rad, 0, TAU); ctx.stroke();
      if (r.value > 0.002) { ctx.strokeStyle = `rgba(${rgb(i ? "accent2" : "accent")},0.55)`; ctx.beginPath(); ctx.arc(cx, cy, rad, -Math.PI / 2, -Math.PI / 2 + Math.min(1, r.value) * TAU); ctx.stroke(); }
    });
    // chokbølger ved succes/fejl/ny side
    waves = waves.filter((w) => (w.r += dt * S * 0.5) < S * 0.55);
    for (const w of waves) { const al = 1 - w.r / (S * 0.55); ctx.strokeStyle = `rgba(${rgb(w.tone)},${(0.6 * al).toFixed(3)})`; ctx.lineWidth = 2 * al + 0.5; ctx.beginPath(); ctx.arc(cx, cy, w.r, 0, TAU); ctx.stroke(); }
    if (!reduce() && visible) raf = requestAnimationFrame(frame);
  }

  // Linsens indre: glød, glaskrop, blænderinge i fire dybder, måleskala og kerne. w = hvor meget kugle (0..1).
  const LAYERS = [   // radius, bredde (‰ af R), styrke, fart, antal stykker, fyldt andel, dybde (-1 bag … 1 foran), hvid
    [0.86, 14, 0.5, 0.5, 3, 0.8, -1, 0], [0.7, 62, 0.2, -0.32, 5, 0.86, -0.4, 0], [0.7, 10, 0.75, -0.32, 5, 0.16, -0.4, 1],
    [0.52, 12, 0.8, 0.9, 2, 0.7, 0.3, 0], [0.37, 40, 0.34, -0.7, 7, 0.7, 1, 0]];
  function drawLens(t, A, ice, cx, cy, R, w) {
    const small = S < 64, gx = Math.sin(t * 0.31) * R * 0.035, gy = Math.cos(t * 0.23) * R * 0.03, lit = 0.65 + 0.45 * glow;
    let g = ctx.createRadialGradient(cx, cy, R * 0.7, cx, cy, Math.min(S / 2, R * (1.3 + amp * 0.2)));
    g.addColorStop(0, `rgba(${A},${0.34 * glow * w})`); g.addColorStop(1, `rgba(${A},0)`); ctx.fillStyle = g; ctx.fillRect(0, 0, S, S);
    ctx.save(); ctx.beginPath(); ctx.arc(cx, cy, R, 0, TAU); ctx.fillStyle = `rgba(6,10,14,${0.92 * w})`; ctx.fill();
    g = ctx.createRadialGradient(cx - R * 0.25, cy - R * 0.3, R * 0.05, cx, cy, R);
    g.addColorStop(0, `rgba(${A},${0.3 * w})`); g.addColorStop(0.62, `rgba(${A},${0.07 * w})`); g.addColorStop(0.9, `rgba(${A},${0.16 * w})`); g.addColorStop(1, `rgba(${A},${0.42 * w})`);
    ctx.fillStyle = g; ctx.fill(); ctx.clip(); ctx.lineCap = "butt";
    for (const [r0, lw, al, sp, n, fill, z, white] of small ? [LAYERS[3]] : LAYERS) {
      const rr = R * r0 * (1 + iris * 0.13 * (z + 1.4) / 2.4), ox = cx + gx * z * 2.2, oy = cy + gy * z * 2.2, a0 = rot * sp * 5 + r0 * 9;
      ctx.lineWidth = Math.max(1, (lw * R) / 1000); ctx.strokeStyle = `rgba(${white ? ice : A},${Math.min(1, (al * lit + amp * 0.25) * w).toFixed(3)})`;
      for (let j = 0; j < n; j++) { ctx.beginPath(); ctx.arc(ox, oy, rr, a0 + (j * TAU) / n, a0 + ((j + fill) * TAU) / n); ctx.stroke(); }
    }
    if (!small) { ctx.lineWidth = 1; ctx.strokeStyle = `rgba(${A},${0.42 * w})`; ctx.beginPath();   // måleskala: 60 streger, hver femte længere
      for (let j = 0; j < 60; j++) { const a = (j / 60) * TAU + t * 0.015, r1 = R * (j % 5 ? 0.955 : 0.93); ctx.moveTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1); ctx.lineTo(cx + Math.cos(a) * R * 0.985, cy + Math.sin(a) * R * 0.985); }
      ctx.stroke(); }
    ctx.globalCompositeOperation = "lighter";
    const nx = cx + gx * 3, ny = cy + gy * 3, nr = R * (0.24 + amp * 0.22 + 0.02 * Math.sin(t * 1.4));
    g = ctx.createRadialGradient(nx, ny, 0, nx, ny, nr * 1.9);
    g.addColorStop(0, `rgba(${ice},${0.98 * w})`); g.addColorStop(0.16, `rgba(${ice},${0.7 * w * lit})`); g.addColorStop(0.36, `rgba(${A},${0.62 * w * lit})`); g.addColorStop(1, `rgba(${A},0)`);
    ctx.fillStyle = g; ctx.fillRect(cx - R, cy - R, R * 2, R * 2);
    ctx.restore();
  }
  // Reaktoren i 3D. Ringe: radius, bredde (‰ af R), styrke, fart om egen akse, antal stykker, fyldt andel, hældning (x, y i grader), hvor hurtigt aksen vandrer, hvid.
  const GYRO = [
    [0.93, 20, 0.8, 0.5, 3, 0.82, 64, 0, 0.11, 0], [0.8, 58, 0.3, -0.34, 6, 0.8, -52, 38, -0.08, 0], [0.8, 14, 1, -0.34, 6, 0.14, -52, 38, -0.08, 1],
    [0.64, 20, 0.95, 0.95, 2, 0.74, 28, -62, 0.16, 0], [0.49, 38, 0.5, -0.75, 9, 0.62, -74, -20, -0.21, 0]];
  const RAD = Math.PI / 180;
  // front = false: glød, glaskrop, ringenes bagsider og selve kernen. front = true: ringenes forsider (tegnes oven på støvet).
  function drawCore(t, A, ice, cx, cy, R, w, front) {
    const lit = 0.65 + 0.45 * glow, gx = tiltY + Math.sin(t * 0.21) * 0.1, gy = tiltX + Math.cos(t * 0.17) * 0.08;
    if (!front) {
      let g = ctx.createRadialGradient(cx, cy, R * 0.7, cx, cy, Math.min(S / 2, R * (1.3 + amp * 0.2)));
      g.addColorStop(0, `rgba(${A},${0.34 * glow * w})`); g.addColorStop(1, `rgba(${A},0)`); ctx.fillStyle = g; ctx.fillRect(0, 0, S, S);
      ctx.beginPath(); ctx.arc(cx, cy, R, 0, TAU); ctx.fillStyle = `rgba(5,9,13,${0.94 * w})`; ctx.fill();
      g = ctx.createRadialGradient(cx - R * 0.25, cy - R * 0.3, R * 0.05, cx, cy, R);
      g.addColorStop(0, `rgba(${A},${0.26 * w})`); g.addColorStop(0.62, `rgba(${A},${0.05 * w})`); g.addColorStop(0.9, `rgba(${A},${0.14 * w})`); g.addColorStop(1, `rgba(${A},${0.4 * w})`);
      ctx.fillStyle = g; ctx.fill();
      ctx.lineWidth = 1; ctx.strokeStyle = `rgba(${A},${0.42 * w})`; ctx.beginPath();   // måleskala i kanten: 60 streger, hver femte længere
      for (let j = 0; j < 60; j++) { const a = (j / 60) * TAU + t * 0.015 + tiltX * 0.5, r1 = R * (j % 5 ? 0.965 : 0.94); ctx.moveTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1); ctx.lineTo(cx + Math.cos(a) * R * 0.988, cy + Math.sin(a) * R * 0.988); }
      ctx.stroke();
    }
    ctx.save(); ctx.beginPath(); ctx.arc(cx, cy, R * 0.99, 0, TAU); ctx.clip(); ctx.lineCap = "butt";
    for (const [r0, lw, al, sp, n, fill, ax, ay, pre, white] of GYRO) {
      let nrm = rotZ(rotY(rotX([0, 0, 1], ax * RAD), ay * RAD), t * pre);          // ringens egen akse vandrer langsomt
      nrm = rotX(rotY(nrm, gx), gy);                                                // hele kernen følger fingeren
      const v = ringView(nrm), rr = R * r0 * (1 + iris * 0.09), a0 = rot * sp * 5 + r0 * 9;
      const base = Math.min(1, (al * lit + amp * 0.25) * w);
      ctx.lineWidth = Math.max(1, (lw * R) / 1000) * (front ? 1 : 0.8);
      ctx.strokeStyle = `rgba(${white ? ice : A},${(front ? base : base * 0.3).toFixed(3)})`; ctx.shadowColor = `rgba(${A},${front ? 0.9 : 0})`; ctx.shadowBlur = front ? R * 0.05 : 0;
      ctx.beginPath();
      for (let j = 0; j < n; j++) for (const [a, b, first] of splitArc(a0 + (j * TAU) / n, a0 + ((j + fill) * TAU) / n)) {
        if ((first === v.front) !== front) continue;
        ctx.moveTo(cx + rr * Math.cos(a) * Math.cos(v.phi) - rr * v.minor * Math.sin(a) * Math.sin(v.phi), cy + rr * Math.cos(a) * Math.sin(v.phi) + rr * v.minor * Math.sin(a) * Math.cos(v.phi));
        ctx.ellipse(cx, cy, rr, Math.max(0.001, rr * v.minor), v.phi, a, b);
      }
      ctx.stroke();
    }
    ctx.shadowBlur = 0;
    if (!front) { ctx.globalCompositeOperation = "lighter";                       // kernen: hvid midte, farvet glød – vokser med stemmen
      const nr = R * (0.26 + amp * 0.24 + 0.02 * Math.sin(t * 1.4));
      let g = ctx.createRadialGradient(cx, cy, 0, cx, cy, nr * 2);
      g.addColorStop(0, `rgba(${ice},${0.98 * w})`); g.addColorStop(0.14, `rgba(${ice},${0.72 * w * lit})`); g.addColorStop(0.34, `rgba(${A},${0.62 * w * lit})`); g.addColorStop(1, `rgba(${A},0)`);
      ctx.fillStyle = g; ctx.fillRect(cx - R, cy - R, R * 2, R * 2);
      for (let j = 0; j < 3; j++) { const a = t * (0.5 + j * 0.23) + j * 2.1 + gx * 2; ctx.strokeStyle = `rgba(${ice},${(0.5 * w * lit).toFixed(3)})`; ctx.lineWidth = 1;   // tre små lysbuer tæt om midten
        ctx.beginPath(); ctx.ellipse(cx, cy, nr * 0.95, nr * (0.3 + 0.1 * j), a, 0.2, 2.2); ctx.stroke(); }
    }
    ctx.restore();
  }
  // Glasset yderst: lys kant, genskin og de bølger, der sendes ud, når Jarvis taler.
  function drawGlass(t, A, ice, cx, cy, R, w) {
    let g = ctx.createLinearGradient(cx - R, cy - R, cx + R, cy + R);
    g.addColorStop(0, `rgba(${ice},${0.95 * w})`); g.addColorStop(0.45, `rgba(${A},${0.6 * w})`); g.addColorStop(1, `rgba(${A},${0.16 * w})`);
    ctx.lineWidth = Math.max(1, R * 0.016); ctx.strokeStyle = g; ctx.beginPath(); ctx.arc(cx, cy, R - ctx.lineWidth / 2, 0, TAU); ctx.stroke();
    if (S >= 64) { ctx.save(); ctx.translate(cx - R * 0.4, cy - R * 0.52); ctx.rotate(-0.66); ctx.scale(1, 0.42);
      g = ctx.createRadialGradient(0, 0, 0, 0, 0, R * 0.36); g.addColorStop(0, `rgba(255,255,255,${0.2 * w})`); g.addColorStop(1, "rgba(255,255,255,0)"); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, R * 0.36, 0, TAU); ctx.fill(); ctx.restore(); }
    if (amp > 0.03) for (let j = 0; j < 2; j++) { const ph = (t * 0.8 + j * 0.5) % 1;
      ctx.lineWidth = 1.5; ctx.strokeStyle = `rgba(${A},${(Math.min(1, amp * 1.6) * (1 - ph) * 0.7 * w).toFixed(3)})`; ctx.beginPath(); ctx.arc(cx, cy, Math.min(S / 2 - 1, R * (1.04 + ph * 0.3)), 0, TAU); ctx.stroke(); }
  }

  // langt tryk = onHold (åbn stemmesiden) · kort tryk = onTap (tal med Jarvis her) · træk til siden = drej kernen
  let holdT = 0, down = null;
  canvas.style.touchAction = "pan-y";                 // lodret træk ruller stadig siden
  canvas.addEventListener("pointerdown", (e) => { down = { x: e.clientX, y: e.clientY, lx: e.clientX, ly: e.clientY, t: performance.now(), moved: false };
    if (onHold) holdT = setTimeout(() => { if (down && !down.moved) { waves.push({ r: 0, tone: "accent" }); onHold(); down = null; grab = false; } }, 550); });
  canvas.addEventListener("pointermove", (e) => { if (!down) return;
    if (!down.moved && Math.abs(e.clientX - down.x) + Math.abs(e.clientY - down.y) > 8) { down.moved = true; clearTimeout(holdT); grab = S >= 64; try { canvas.setPointerCapture(e.pointerId); } catch {} }
    if (!grab) return;
    const k = 3.2 / Math.max(80, S), dx = (e.clientX - down.lx) * k, dy = (e.clientY - down.ly) * k, now = performance.now(), dt = Math.max(0.008, (now - (down.lt || down.t)) / 1000);
    tiltX = Math.max(-1.3, Math.min(1.3, tiltX + dx)); tiltY = Math.max(-1.3, Math.min(1.3, tiltY + dy)); velX = Math.max(-6, Math.min(6, dx / dt)); velY = Math.max(-6, Math.min(6, dy / dt));
    down.lx = e.clientX; down.ly = e.clientY; down.lt = now; if (reduce()) frame(now); });
  const up = (e) => { clearTimeout(holdT); const d = down; down = null; grab = false;
    if (e.type === "pointerup" && d && !d.moved && performance.now() - d.t < 500 && onTap) { waves.push({ r: 0, tone: "accent" }); onTap(); } };
  canvas.addEventListener("pointerup", up); canvas.addEventListener("pointercancel", up);

  const start = () => { cancelAnimationFrame(raf); if (!document.hidden && visible && !reduce()) { last = performance.now(); raf = requestAnimationFrame(frame); } };
  const io = "IntersectionObserver" in window ? new IntersectionObserver(([e]) => { visible = e.isIntersecting; start(); }) : null;
  io?.observe(canvas);
  document.addEventListener("visibilitychange", start);
  const onResize = () => { size(); if (reduce()) frame(performance.now()); };
  window.addEventListener("resize", onResize);
  const onTheme = () => { C = css(); RGB = {}; if (reduce()) frame(performance.now()); };
  document.addEventListener("theme-changed", onTheme);
  el.addEventListener("orb-tint", onTheme);   // dagens tone er skiftet (--rx på en forælder)

  function setMode(m) { state = m; st = orbStyle(state); if (reduce()) frame(performance.now()); }
  const off = onPulse ? onPulse((p, ev) => {
    if (!canvas.isConnected) { api.destroy(); return; }
    if (p.state !== state) setMode(p.state);
    if (ev?.type === "success") waves.push({ r: 0, tone: "ok" });
    else if (ev?.type === "error") waves.push({ r: 0, tone: "bad" });
    else if (ev?.type === "page") waves.push({ r: 0, tone: "accent" });
  }) : null;

  if (reduce()) { cur = target.map((p) => p.slice()); frame(performance.now()); } else raf = requestAnimationFrame(frame);

  const api = {
    setMode,
    setRings(next) { rings = next; if (reduce()) frame(performance.now()); },
    setShape(name) { if (name === curShape) return; curShape = name; target = shapePoints(name, N); if (reduce()) { cur = target.map((p) => p.slice()); frame(performance.now()); } },
    wave(tone = "accent") { waves.push({ r: 0, tone }); },
    destroy() { off?.(); cancelAnimationFrame(raf); clearTimeout(holdT); io?.disconnect(); document.removeEventListener("visibilitychange", start); window.removeEventListener("resize", onResize); document.removeEventListener("theme-changed", onTheme); canvas.remove(); },
  };
  return api;
}

function toRgb(color) {
  const c = String(color).trim();
  if (c.startsWith("#") && (c.length === 7 || c.length === 4)) {
    const h = c.length === 4 ? c.slice(1).split("").map((x) => x + x).join("") : c.slice(1), n = parseInt(h, 16);
    return `${(n >> 16) & 255},${(n >> 8) & 255},${n & 255}`;
  }
  const m = c.match(/rgba?\(([^)]+)\)/);
  if (m) return m[1].split(",").slice(0, 3).map((x) => parseFloat(x)).join(",");
  return "79,195,255";
}
export const _toRgb = toRgb;
