// Jarvis' "neurale kerne" på forsiden: et roterende 3D-netværk (canvas, ingen biblioteker) med statusringe.
// Den reagerer på tilstand: rolig når Jarvis venter, hurtigere og lysere når den tænker eller lytter.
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

const MODES = { idle: { speed: 0.0016, glow: 0.55 }, busy: { speed: 0.006, glow: 1 }, listening: { speed: 0.004, glow: 0.85 } };

/** Monterer kernen i `el`. rings: [{label, value 0..1}]. Returnerer { setMode, setRings, destroy }. */
export function mountHud(el, { rings = [], mode = "idle" } = {}) {
  const canvas = document.createElement("canvas");
  canvas.className = "hud-canvas";
  canvas.setAttribute("role", "img");
  canvas.setAttribute("aria-label", "Jarvis' kerne – " + rings.map((r) => `${r.label} ${Math.round(r.value * 100)} %`).join(", "));
  el.appendChild(canvas);
  const ctx = canvas.getContext("2d");
  const pts = sphere(150), lines = edges(pts, 0.42, 3);
  const accent = getComputedStyle(document.documentElement).getPropertyValue("--accent").trim() || "#52c2e8";
  const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  let ry = 0.6, rx = 0.35, raf = 0, visible = true, t0 = performance.now(), cur = MODES[mode] || MODES.idle;
  let shown = rings.map(() => 0);

  const size = () => {
    const px = Math.min(el.clientWidth || 260, 320), dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = canvas.height = px * dpr; canvas.style.width = canvas.style.height = px + "px";
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return px;
  };
  let S = size();

  function frame(now) {
    const t = (now - t0) / 1000;
    ctx.clearRect(0, 0, S, S);
    // glødende midte
    const g = ctx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S * 0.32);
    g.addColorStop(0, `rgba(255,255,255,${0.18 * cur.glow})`);
    g.addColorStop(0.35, hexA(accent, 0.22 * cur.glow));
    g.addColorStop(1, hexA(accent, 0));
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(S / 2, S / 2, S * 0.32, 0, Math.PI * 2); ctx.fill();
    // netværket
    const P = pts.map((p) => project(p, ry, rx, S));
    ctx.lineWidth = 0.6;
    for (const [i, j] of lines) {
      const d = (P[i][2] + P[j][2]) / 2;
      ctx.strokeStyle = hexA(accent, 0.08 + d * 0.32 * cur.glow);
      ctx.beginPath(); ctx.moveTo(P[i][0], P[i][1]); ctx.lineTo(P[j][0], P[j][1]); ctx.stroke();
    }
    P.forEach(([x, y, d], i) => {
      const pulse = cur === MODES.idle ? 0 : Math.max(0, Math.sin(t * 3 + i * 0.7)) * 0.6;
      ctx.fillStyle = hexA(accent, 0.25 + d * 0.65);
      ctx.beginPath(); ctx.arc(x, y, 0.6 + d * 1.6 + pulse, 0, Math.PI * 2); ctx.fill();
    });
    // statusringe (blød animation mod målværdien)
    rings.forEach((r, i) => {
      shown[i] += (r.value - shown[i]) * 0.06;
      const rad = S * (0.4 + i * 0.045);
      ctx.lineWidth = 2.2; ctx.lineCap = "round";
      ctx.strokeStyle = "rgba(255,255,255,0.07)";
      ctx.beginPath(); ctx.arc(S / 2, S / 2, rad, 0, Math.PI * 2); ctx.stroke();
      if (shown[i] > 0.002) {
        ctx.strokeStyle = hexA(accent, 0.55 + 0.35 * cur.glow - i * 0.12);
        ctx.beginPath(); ctx.arc(S / 2, S / 2, rad, -Math.PI / 2, -Math.PI / 2 + shown[i] * Math.PI * 2); ctx.stroke();
      }
    });
    ry += cur.speed * 16; rx = 0.35 + Math.sin(t * 0.2) * 0.12;
    if (!reduce && visible) raf = requestAnimationFrame(frame);
  }

  const io = "IntersectionObserver" in window ? new IntersectionObserver(([e]) => {
    visible = e.isIntersecting; cancelAnimationFrame(raf);
    if (visible && !reduce) raf = requestAnimationFrame(frame);
  }) : null;
  io?.observe(canvas);
  const onVis = () => { cancelAnimationFrame(raf); if (!document.hidden && visible && !reduce) raf = requestAnimationFrame(frame); };
  document.addEventListener("visibilitychange", onVis);
  const onResize = () => { S = size(); if (reduce) frame(performance.now()); };
  window.addEventListener("resize", onResize);
  if (reduce) { shown = rings.map((r) => r.value); frame(performance.now()); } else raf = requestAnimationFrame(frame);

  return {
    setMode(m) { cur = MODES[m] || MODES.idle; },
    setRings(next) { rings = next; shown = next.map((r, i) => shown[i] ?? 0); if (reduce) frame(performance.now()); },
    destroy() { cancelAnimationFrame(raf); io?.disconnect(); document.removeEventListener("visibilitychange", onVis); window.removeEventListener("resize", onResize); canvas.remove(); },
  };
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
