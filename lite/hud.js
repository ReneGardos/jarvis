// Jarvis' "neurale kerne" på forsiden: et roterende 3D-netværk (canvas, ingen biblioteker) med statusringe.
// Den lever med Jarvis' puls: impulser løber gennem netværket når den tænker og skriver, kernen bølger
// med stemmen, agenter lyser op som knuder, og succes/fejl/nye sider sender en chokbølge ud.
// Pauser når den ikke er synlig, og står stille hvis du har valgt "reducer bevægelse".

/** Jævnt fordelte punkter på en kugle (Fibonacci-spiral). Ren funktion. */
export function sphere(n, r = 1) {
  const pts = [], g = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < n; i++) {
    const y = 1 - (i / Math.max(1, n - 1)) * 2, rad = Math.sqrt(1 - y * y), t = g * i;
    pts.push([Math.cos(t) * rad * r, y * r, Math.sin(t) * rad * r]);
  }
  return pts;
}

/** Kanter mellem nære punkter (hvert punkt forbindes til højst `k` naboer). Ren funktion. */
export function edges(pts, maxDist, k = 3) {
  const out = [], seen = new Set();
  pts.forEach((a, i) => {
    const near = pts.map((b, j) => [j, Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])])
      .filter(([j, d]) => j !== i && d <= maxDist).sort((x, y) => x[1] - y[1]).slice(0, k);
    for (const [j] of near) { const key = i < j ? `${i}-${j}` : `${j}-${i}`; if (!seen.has(key)) { seen.add(key); out.push([i, j]); } }
  });
  return out;
}

/** Roter om y og x og projicér til 2D med perspektiv. Returnerer [x, y, dybde 0..1]. Ren funktion. */
export function project([x, y, z], ry, rx, size, dist = 3.2) {
  const cy = Math.cos(ry), sy = Math.sin(ry), cx = Math.cos(rx), sx = Math.sin(rx);
  const x1 = x * cy + z * sy, z1 = -x * sy + z * cy;
  const y2 = y * cx - z1 * sx, z2 = y * sx + z1 * cx;
  const s = dist / (dist - z2);
  return [size / 2 + x1 * s * size * 0.3, size / 2 + y2 * s * size * 0.3, (z2 + 1) / 2];
}

/** Ringenes udfyldning 0..1 ud fra tal (fx 3 af 10 opgaver løst). Ren funktion. */
export function ringFill(done, total) { return total > 0 ? Math.max(0, Math.min(1, done / total)) : 0; }

/** Udseende pr. tilstand. speed = rotation, glow = lysstyrke, spawn = impulser pr. sekund, tone = farve. Ren funktion. */
export const STYLE = {
  idle: { speed: 0.0014, glow: 0.55, spawn: 1.2, tone: "accent" },
  thinking: { speed: 0.005, glow: 0.95, spawn: 9, tone: "accent2" },
  streaming: { speed: 0.0045, glow: 1, spawn: 4, tone: "accent" },
  listening: { speed: 0.0032, glow: 0.85, spawn: 3, tone: "accent" },
  speaking: { speed: 0.004, glow: 1, spawn: 5, tone: "accent" },
  acting: { speed: 0.0038, glow: 0.9, spawn: 6, tone: "accent2" },
  waiting: { speed: 0.0018, glow: 0.8, spawn: 1.5, tone: "warn" },
};
export function styleFor(state) { return STYLE[state] || STYLE.idle; }
// Bagudkompatibelt: de gamle tilstandsnavne
const ALIAS = { busy: "thinking" };

/** Flyt impulser langs kanterne; fjern dem der er nået frem. Ren funktion. dt i sekunder. */
export function advanceImpulses(list, dt) {
  const out = [];
  for (const m of list) { const p = m.p + m.v * dt; if (p < 1) out.push({ ...m, p }); }
  return out;
}

/** Fast knude i netværket for et agentnavn (samme navn = samme sted). Ren funktion. */
export function nodeFor(name, n) {
  let h = 2166136261;
  for (const ch of String(name)) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619); }
  return Math.abs(h) % Math.max(1, n);
}

/**
 * Monterer kernen i `el`. rings: [{label, value 0..1}].
 * Valgfrit: pulse-modul (onPulse) så kernen lever med appen, og onHold() ved langt tryk.
 * Returnerer { setMode, setRings, destroy }.
 */
export function mountHud(el, { rings = [], mode = "idle", onPulse = null, getPulse = null, onHold = null, size: maxSize = 340, nodes = 170 } = {}) {
  const canvas = document.createElement("canvas");
  canvas.className = "hud-canvas";
  canvas.setAttribute("role", "img");
  canvas.setAttribute("aria-label", "Jarvis' kerne – " + rings.map((r) => `${r.label} ${Math.round(r.value * 100)} %`).join(", "));
  el.appendChild(canvas);
  const ctx = canvas.getContext("2d");
  const pts = sphere(nodes), lines = edges(pts, 0.4, 3);
  const byNode = pts.map(() => []);
  lines.forEach(([i, j], k) => { byNode[i].push(k); byNode[j].push(k); });
  const css = () => { const g = getComputedStyle(document.documentElement); const v = (k, d) => g.getPropertyValue(k).trim() || d;
    return { accent: v("--accent", "#52c2e8"), accent2: v("--accent2", "#6d8bf5"), warn: v("--warn", "#e7b85c"), bad: v("--bad", "#f06b7e"), ok: v("--ok", "#4fd1a1") }; };
  let C = css();
  const motion = () => document.documentElement.dataset.motion || "standard";
  const reduce = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  let ry = 0.6, rx = 0.35, vy = 0, vx = 0, raf = 0, visible = true, t0 = performance.now(), last = t0;
  let state = ALIAS[mode] || mode, cur = styleFor(state), glow = cur.glow, speed = cur.speed;
  let shown = rings.map(() => 0), impulses = [], waves = [], spawnAcc = 0, amp = 0, hot = new Map();

  const size = () => {
    const px = Math.min(el.clientWidth || 260, maxSize), dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = canvas.height = px * dpr; canvas.style.width = canvas.style.height = px + "px";
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return px;
  };
  let S = size();

  function spawn(from = null, tone = null) {
    if (!lines.length) return;
    let k;
    if (from != null && byNode[from]?.length) k = byNode[from][Math.floor(Math.random() * byNode[from].length)];
    else k = Math.floor(Math.random() * lines.length);
    const fwd = from == null ? Math.random() < 0.5 : lines[k][0] === from;
    if (impulses.length < 90) impulses.push({ k, p: 0, v: 0.9 + Math.random() * 1.4, fwd, tone: tone || cur.tone });
  }
  const col = (tone, a) => hexA(C[tone] || C.accent, a);

  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    const t = (now - t0) / 1000;
    const calm = motion() === "calm";
    // glid blødt mellem tilstande
    glow += (cur.glow - glow) * 0.06; speed += (cur.speed - speed) * 0.05;
    const live = getPulse?.();
    amp += (((live?.amp) || 0) - amp) * 0.25;
    const R = 1 + amp * 0.16 + (state === "thinking" ? Math.sin(t * 6) * 0.012 : 0);
    ctx.clearRect(0, 0, S, S);
    const cx = S / 2, cy = S / 2;
    // glødende midte
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, S * 0.34 * R);
    g.addColorStop(0, `rgba(255,255,255,${(0.16 + amp * 0.25) * glow})`);
    g.addColorStop(0.35, col(cur.tone, (0.2 + amp * 0.2) * glow));
    g.addColorStop(1, col(cur.tone, 0));
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx, cy, S * 0.34 * R, 0, Math.PI * 2); ctx.fill();
    // netværket
    const P = pts.map((p) => project([p[0] * R, p[1] * R, p[2] * R], ry, rx, S));
    ctx.lineWidth = 0.6;
    for (const [i, j] of lines) {
      const d = (P[i][2] + P[j][2]) / 2;
      ctx.strokeStyle = col("accent", 0.06 + d * 0.28 * glow);
      ctx.beginPath(); ctx.moveTo(P[i][0], P[i][1]); ctx.lineTo(P[j][0], P[j][1]); ctx.stroke();
    }
    P.forEach(([x, y, d], i) => {
      const h = hot.get(i) || 0;
      ctx.fillStyle = h ? col("accent2", 0.5 + h * 0.5) : col("accent", 0.22 + d * 0.62);
      ctx.beginPath(); ctx.arc(x, y, 0.6 + d * 1.5 + h * 3.2, 0, Math.PI * 2); ctx.fill();
    });
    // impulser (additiv glød)
    if (!calm) {
      spawnAcc += dt * cur.spawn * (1 + amp * 3);
      while (spawnAcc >= 1) { spawnAcc -= 1; spawn(); }
      impulses = advanceImpulses(impulses, dt);
      ctx.save(); ctx.globalCompositeOperation = "lighter";
      for (const m of impulses) {
        const [i, j] = lines[m.k]; const a = m.fwd ? P[i] : P[j], b = m.fwd ? P[j] : P[i];
        const x = a[0] + (b[0] - a[0]) * m.p, y = a[1] + (b[1] - a[1]) * m.p;
        const tp = Math.max(0, m.p - 0.35), tx = a[0] + (b[0] - a[0]) * tp, ty = a[1] + (b[1] - a[1]) * tp;
        const depth = (a[2] + b[2]) / 2, fade = Math.sin(m.p * Math.PI);
        const grad = ctx.createLinearGradient(tx, ty, x, y);
        grad.addColorStop(0, col(m.tone, 0)); grad.addColorStop(1, col(m.tone, 0.85 * fade * (0.4 + depth)));
        ctx.strokeStyle = grad; ctx.lineWidth = 1.6; ctx.beginPath(); ctx.moveTo(tx, ty); ctx.lineTo(x, y); ctx.stroke();
        ctx.fillStyle = `rgba(255,255,255,${(0.7 * fade * (0.3 + depth)).toFixed(3)})`;
        ctx.beginPath(); ctx.arc(x, y, 1.3 + depth, 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();
    }
    hot.forEach((v, k) => { const n = v - dt * 0.6; if (n <= 0) hot.delete(k); else hot.set(k, n); });
    // HUD-skala: roterende tikmærker og en fejende bue
    const rot = t * (0.05 + speed * 20);
    ctx.save(); ctx.translate(cx, cy);
    ctx.rotate(-rot * 0.5);
    for (let i = 0; i < 72; i++) {
      const long = i % 6 === 0, r1 = S * 0.465, r2 = r1 - (long ? 7 : 3);
      const a = (i / 72) * Math.PI * 2;
      ctx.strokeStyle = col("accent", long ? 0.38 : 0.16); ctx.lineWidth = long ? 1.2 : 0.8;
      ctx.beginPath(); ctx.moveTo(Math.cos(a) * r1, Math.sin(a) * r1); ctx.lineTo(Math.cos(a) * r2, Math.sin(a) * r2); ctx.stroke();
    }
    ctx.rotate(rot * 1.5);
    if (state !== "idle") {
      const r = S * 0.485; ctx.lineWidth = 2; ctx.lineCap = "round";
      const sw = ctx.createConicGradient ? ctx.createConicGradient(0, 0, 0) : null;
      if (sw) { sw.addColorStop(0, col(cur.tone, 0)); sw.addColorStop(0.22, col(cur.tone, 0.9 * glow)); sw.addColorStop(0.23, col(cur.tone, 0)); sw.addColorStop(1, col(cur.tone, 0)); ctx.strokeStyle = sw; }
      else ctx.strokeStyle = col(cur.tone, 0.7);
      ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 0.46); ctx.stroke();
    }
    ctx.restore();
    // statusringe (blød animation mod målværdien)
    rings.forEach((r, i) => {
      shown[i] += (r.value - shown[i]) * 0.06;
      const rad = S * (0.39 + i * 0.03);
      ctx.lineWidth = 2; ctx.lineCap = "round";
      ctx.strokeStyle = "rgba(255,255,255,0.06)";
      ctx.beginPath(); ctx.arc(cx, cy, rad, 0, Math.PI * 2); ctx.stroke();
      if (shown[i] > 0.002) {
        ctx.strokeStyle = col(i === 0 ? "accent" : i === 1 ? "accent2" : "ok", 0.55 + 0.35 * glow - i * 0.08);
        ctx.beginPath(); ctx.arc(cx, cy, rad, -Math.PI / 2, -Math.PI / 2 + shown[i] * Math.PI * 2); ctx.stroke();
      }
    });
    // chokbølger (succes, fejl, ny side)
    waves = waves.filter((w) => (w.r += dt * S * 0.55) < S * 0.6);
    for (const w of waves) {
      const a = 1 - w.r / (S * 0.6);
      ctx.strokeStyle = col(w.tone, 0.7 * a); ctx.lineWidth = 2.5 * a + 0.5;
      ctx.beginPath(); ctx.arc(cx, cy, w.r, 0, Math.PI * 2); ctx.stroke();
    }
    // rotation med inerti (træk med fingeren for at dreje)
    ry += speed * 16 + vy; rx = Math.max(-1.1, Math.min(1.1, rx + vx));
    vy *= 0.94; vx *= 0.9; rx += (0.35 + Math.sin(t * 0.2) * 0.12 - rx) * 0.01;
    if (!reduce() && visible) raf = requestAnimationFrame(frame);
  }

  // Træk for at dreje · langt tryk = onHold (fx start stemme)
  let drag = null, holdT = 0;
  canvas.addEventListener("pointerdown", (e) => {
    drag = { x: e.clientX, y: e.clientY, moved: false };
    try { canvas.setPointerCapture(e.pointerId); } catch {}
    if (onHold) holdT = setTimeout(() => { if (drag && !drag.moved) { waves.push({ r: 0, tone: "accent" }); onHold(); } drag = null; }, 550);
  });
  canvas.addEventListener("pointermove", (e) => {
    if (!drag) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (Math.abs(dx) + Math.abs(dy) > 4) { drag.moved = true; clearTimeout(holdT); }
    vy = dx * 0.004; vx = dy * 0.003; drag.x = e.clientX; drag.y = e.clientY;
  });
  const up = () => { clearTimeout(holdT); drag = null; };
  canvas.addEventListener("pointerup", up); canvas.addEventListener("pointercancel", up);
  canvas.style.touchAction = "none";

  const io = "IntersectionObserver" in window ? new IntersectionObserver(([e]) => {
    visible = e.isIntersecting; cancelAnimationFrame(raf);
    if (visible && !reduce()) { last = performance.now(); raf = requestAnimationFrame(frame); }
  }) : null;
  io?.observe(canvas);
  const onVis = () => { cancelAnimationFrame(raf); if (!document.hidden && visible && !reduce()) { last = performance.now(); raf = requestAnimationFrame(frame); } };
  document.addEventListener("visibilitychange", onVis);
  const onResize = () => { S = size(); if (reduce()) frame(performance.now()); };
  window.addEventListener("resize", onResize);
  const onTheme = () => { C = css(); if (reduce()) frame(performance.now()); };
  document.addEventListener("theme-changed", onTheme);

  function setMode(m) { state = ALIAS[m] || m; cur = styleFor(state); if (reduce()) frame(performance.now()); }
  // Lyt på Jarvis' puls
  const off = onPulse ? onPulse((p, ev) => {
    if (!canvas.isConnected) { api.destroy(); return; }
    if (p.state !== state) setMode(p.state);
    if (!ev) return;
    if (ev.type === "token" && Math.random() < 0.5) spawn();
    else if (ev.type === "agent" && ev.name) { const n = nodeFor(ev.name, pts.length); hot.set(n, 1.6); for (let i = 0; i < 6; i++) spawn(n, "accent2"); }
    else if (ev.type === "success") waves.push({ r: 0, tone: "ok" });
    else if (ev.type === "error") waves.push({ r: 0, tone: "bad" });
    else if (ev.type === "page") { waves.push({ r: 0, tone: "accent" }); for (let i = 0; i < 14; i++) spawn(); }
    else if (ev.type === "waiting" && ev.value) waves.push({ r: 0, tone: "warn" });
  }) : null;

  if (reduce()) { shown = rings.map((r) => r.value); frame(performance.now()); } else raf = requestAnimationFrame(frame);

  const api = {
    setMode,
    setRings(next) { rings = next; shown = next.map((r, i) => shown[i] ?? 0); if (reduce()) frame(performance.now()); },
    wave(tone = "accent") { waves.push({ r: 0, tone }); },
    destroy() { off?.(); cancelAnimationFrame(raf); clearTimeout(holdT); io?.disconnect(); document.removeEventListener("visibilitychange", onVis); window.removeEventListener("resize", onResize); document.removeEventListener("theme-changed", onTheme); canvas.remove(); },
  };
  return api;
}

function hexA(color, a) {
  const c = color.trim();
  if (c.startsWith("#") && (c.length === 7 || c.length === 4)) {
    const h = c.length === 4 ? c.slice(1).split("").map((x) => x + x).join("") : c.slice(1);
    const n = parseInt(h, 16);
    return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${Math.max(0, Math.min(1, a)).toFixed(3)})`;
  }
  const m = c.match(/rgba?\(([^)]+)\)/);
  if (m) { const [r, g, b] = m[1].split(",").map((x) => parseFloat(x)); return `rgba(${r},${g},${b},${a.toFixed(3)})`; }
  return `rgba(82,194,232,${a.toFixed(3)})`;
}
export const _hexA = hexA;
