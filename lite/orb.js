// Jarvis' kerne: en rund sky af mange små partikler, der drejer roligt i et naturligt flow og pulserer,
// når der tales. Lever med Jarvis' puls (stemmens lydstyrke, tænker, svarer). Partiklerne kan glide over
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

export function mountOrb(el, { rings = [], mode = "idle", onPulse = null, getPulse = null, onHold = null, size: maxSize = 340, shape = "sphere", count = 1600 } = {}) {
  const canvas = document.createElement("canvas");
  canvas.className = "hud-canvas orb-canvas";
  canvas.setAttribute("role", "img");
  canvas.setAttribute("aria-label", "Jarvis' kerne");
  el.appendChild(canvas);
  const ctx = canvas.getContext("2d");
  const css = () => { const g = getComputedStyle(document.documentElement); const v = (k, d) => g.getPropertyValue(k).trim() || d;
    return { accent: v("--accent", "#4fc3ff"), accent2: v("--accent2", "#9678ff"), warn: v("--warn", "#e7b85c"), ok: v("--ok", "#4fd1a1"), bad: v("--bad", "#f06b7e"), ice: v("--core-ice", "#dcf5ff") }; };
  let C = css(), RGB = {};
  const rgb = (k) => RGB[k] || (RGB[k] = toRgb(C[k] || C.accent));
  const reduce = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  const calm = () => document.documentElement.dataset.motion === "calm";

  const N = count;
  const seed = Array.from({ length: N }, (_, i) => ({ ph: (i * 2.399963) % TAU, sz: 0.6 + ((i * 0.7548777) % 1) * 1.1, tw: (i * 0.618034) % 1 }));
  let cur = spherePoints(N).map((p) => p.slice()), target = shapePoints(shape, N), curShape = shape;
  let state = mode, st = orbStyle(state), glow = st.glow, spin = st.spin, amp = 0, rot = 0, waves = [];
  let raf = 0, visible = true, last = performance.now(), t0 = last, S = 0, flat = shape === "sphere" || shape === "ring" ? 0 : 1;

  const size = () => {
    const px = Math.min(el.clientWidth || 260, maxSize), dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = canvas.height = px * dpr; canvas.style.width = canvas.style.height = px + "px";
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); S = px;
  };
  size();

  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    const t = (now - t0) / 1000;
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
    const cx = S / 2, cy = S / 2, R = S * 0.33;
    const breathe = 1 + Math.sin(t * 1.4) * 0.015;
    ctx.clearRect(0, 0, S, S);
    // blød glød i midten, større når der tales
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, R * (1.25 + amp * 0.5));
    const A = rgb(st.tone);
    g.addColorStop(0, `rgba(${A},${(0.32 + amp * 0.35) * glow})`); g.addColorStop(0.5, `rgba(${A},${0.1 * glow})`); g.addColorStop(1, `rgba(${A},0)`);
    ctx.fillStyle = g; ctx.fillRect(0, 0, S, S);
    ctx.save(); ctx.globalCompositeOperation = "lighter";
    const ice = rgb("ice"), k = Math.min(1, dt * 3.2);
    for (let i = 0; i < N; i++) {
      const c = cur[i], tg = target[i], sd = seed[i];
      c[0] += (tg[0] - c[0]) * k; c[1] += (tg[1] - c[1]) * k; c[2] += (tg[2] - c[2]) * k;
      // pulsering: hver partikel skubbes udad med stemmen + en lille bølge hen over kuglen
      const wob = 1 + amp * (0.18 + 0.14 * Math.sin(sd.ph + t * 9)) + Math.sin(c[1] * 5 - t * 4 + sd.ph * 0.3) * (0.012 + amp * 0.05);
      const f = breathe * wob;
      let x = c[0] * f, y = c[1] * f, z = c[2] * f;
      let x1 = x * cy_ + z * sy_, z1 = -x * sy_ + z * cy_;
      let y2 = y * cx_ - z1 * sx_, z2 = y * sx_ + z1 * cx_;
      const x3 = x1 * cz_ - y2 * sz_, y3 = x1 * sz_ + y2 * cz_;
      const p = 3 / (3 - z2), px = cx + x3 * R * p, py = cy + y3 * R * p, depth = (z2 + 1) / 2;
      const al = Math.min(1, (0.25 + depth * 0.85) * (0.75 + 0.25 * Math.sin(t * 2 + sd.tw * TAU)) * (0.75 + 0.45 * glow));
      const s = sd.sz * (0.7 + depth * 1.1) * (1 + amp * 0.4);
      ctx.fillStyle = `rgba(${depth > 0.62 ? ice : A},${al.toFixed(3)})`;
      ctx.fillRect(px - s / 2, py - s / 2, s, s);
    }
    ctx.restore();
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

  // langt tryk = onHold (fx start stemme)
  let holdT = 0, down = null;
  canvas.addEventListener("pointerdown", (e) => { down = { x: e.clientX, y: e.clientY };
    if (onHold) holdT = setTimeout(() => { if (down) { waves.push({ r: 0, tone: "accent" }); onHold(); } down = null; }, 550); });
  canvas.addEventListener("pointermove", (e) => { if (down && Math.abs(e.clientX - down.x) + Math.abs(e.clientY - down.y) > 8) { clearTimeout(holdT); down = null; } });
  const up = () => { clearTimeout(holdT); down = null; };
  canvas.addEventListener("pointerup", up); canvas.addEventListener("pointercancel", up);

  const start = () => { cancelAnimationFrame(raf); if (!document.hidden && visible && !reduce()) { last = performance.now(); raf = requestAnimationFrame(frame); } };
  const io = "IntersectionObserver" in window ? new IntersectionObserver(([e]) => { visible = e.isIntersecting; start(); }) : null;
  io?.observe(canvas);
  document.addEventListener("visibilitychange", start);
  const onResize = () => { size(); if (reduce()) frame(performance.now()); };
  window.addEventListener("resize", onResize);
  const onTheme = () => { C = css(); RGB = {}; if (reduce()) frame(performance.now()); };
  document.addEventListener("theme-changed", onTheme);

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
