// "Reaktor": en blå, holografisk kerne i 3D – en lysende sekskant-krystal med skrå ringe, der kredser,
// lyspunkter på ringene, stigende datastrømme og en stemmebølge. Lever med Jarvis' puls som den neurale kerne:
// stemmen (pulse.amp) får den til at vokse og bølge, tænkning sætter tempoet op, agenter og tokens sender lyn ud,
// og succes/fejl/ny side sender en chokbølge. Samme API som mountHud, så den kan bruges i stedet.

const TAU = Math.PI * 2;

/** Tempo/energi pr. tilstand. Ren funktion. */
export const REACTOR_STYLE = {
  idle: { energy: 0.1, tone: "accent" },
  thinking: { energy: 0.75, tone: "accent2" },
  streaming: { energy: 0.6, tone: "accent" },
  listening: { energy: 0.35, tone: "accent" },
  speaking: { energy: 0.55, tone: "accent" },
  acting: { energy: 0.6, tone: "accent2" },
  waiting: { energy: 0.3, tone: "warn" },
};
export function reactorStyle(state) { return REACTOR_STYLE[state === "busy" ? "thinking" : state] || REACTOR_STYLE.idle; }

/** Punkter på en skrå ring i 3D, projiceret til 2D. Returnerer [x, y, z]. Ren funktion. */
export function orbitPoint(t, r, tilt, yaw) {
  const X = Math.cos(t) * r, Z = Math.sin(t) * r;
  const y2 = -Z * Math.sin(tilt), z2 = Z * Math.cos(tilt);
  const f = 900 / (900 + z2);
  return [(X * Math.cos(yaw) - y2 * Math.sin(yaw)) * f, (X * Math.sin(yaw) + y2 * Math.cos(yaw)) * f, z2];
}

const ORBITS = [
  { r: 0.30, tilt: 0.6, spin: 1.2, yaw: 0.9, dash: 12, c: "ice", w: 1.3 },
  { r: 0.36, tilt: 2.1, spin: -1, yaw: -0.7, dash: 0, c: "accent", w: 1 },
  { r: 0.55, tilt: 1.15, spin: 0.35, yaw: 0.2, dash: 40, c: "accent", w: 2 },
  { r: 0.68, tilt: 1.35, spin: -0.25, yaw: -0.15, dash: 0, c: "ice", w: 1.1 },
  { r: 0.80, tilt: 0.9, spin: 0.18, yaw: 0.1, dash: 6, c: "accent", w: 2.6 },
  { r: 0.92, tilt: 1.45, spin: -0.12, yaw: 0.05, dash: 90, c: "accent2", w: 1.4 },
];

/** Standard-knuder: dele af Jarvis, som man kan trykke på i kernen. */
export const REACTOR_NODES = [
  { label: "Chat", go: "chat" }, { label: "Tal", go: "voice" }, { label: "Opgaver", go: "tasks" },
  { label: "Mail", go: "mail" }, { label: "Agenter", go: "agents" }, { label: "Sider", go: "pages" },
  { label: "Møde", go: "meeting" }, { label: "Rutiner", go: "routines" },
];

/** Placering af knude i af n på knude-ringen (3D, projiceret). Ren funktion. */
export function nodePos(i, n, R, yaw, tilt = 1.18) {
  return orbitPoint((i / Math.max(1, n)) * TAU + yaw, R, tilt, 0.12);
}

/** Nærmeste forreste knude inden for `hit` pixels af (x, y) i forhold til centrum. Ren funktion. */
export function hitNode(pts, x, y, hit = 26) {
  let best = -1, bd = hit;
  pts.forEach((p, i) => { if (p[2] > 0) return; const d = Math.hypot(p[0] - x, p[1] - y); if (d < bd) { bd = d; best = i; } });
  return best;
}

export function mountReactor(el, { rings = [], mode = "idle", onPulse = null, getPulse = null, onHold = null, size: maxSize = 340, nodes = [], onNode = null } = {}) {
  const canvas = document.createElement("canvas");
  canvas.className = "hud-canvas reactor-canvas";
  canvas.setAttribute("role", "img");
  canvas.setAttribute("aria-label", "Jarvis' kerne – " + rings.map((r) => `${r.label} ${Math.round(r.value * 100)} %`).join(", "));
  el.appendChild(canvas);
  const ctx = canvas.getContext("2d");
  const css = () => { const g = getComputedStyle(document.documentElement); const v = (k, d) => g.getPropertyValue(k).trim() || d;
    return { accent: v("--accent", "#4fc3ff"), accent2: v("--accent2", "#9678ff"), warn: v("--warn", "#e7b85c"), bad: v("--bad", "#f06b7e"), ok: v("--ok", "#4fd1a1"), ice: v("--core-ice", "#dcf5ff") }; };
  let C = css();
  const col = (k, a) => hexA(C[k] || C.accent, a);
  const reduce = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  const calm = () => document.documentElement.dataset.motion === "calm";
  let state = mode, cur = reactorStyle(state), energy = cur.energy, amp = 0, boot = reduce() ? 1 : 0;
  let raf = 0, visible = true, t0 = performance.now(), last = t0, shown = rings.map(() => 0), waves = [], bolts = 0;
  const streams = Array.from({ length: 34 }, () => ({ a: Math.random() * TAU, y: Math.random(), s: 0.3 + Math.random(), l: 0.05 + Math.random() * 0.15 }));
  const sats = ORBITS.slice(2).map((o, i) => ({ o, a: i * 1.7 }));

  let S = 0, yawN = 0, vyaw = 0, nodePts = [], focus = -1, focusT = 0;
  const size = () => {
    const px = Math.min(el.clientWidth || 260, maxSize), dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = canvas.height = px * dpr; canvas.style.width = canvas.style.height = px + "px";
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); S = px;
  };
  size();

  function bolt(x1, y1, x2, y2, a, R) {
    ctx.beginPath(); ctx.moveTo(x1, y1);
    for (let k = 1; k < 7; k++) { const t = k / 7, j = (Math.random() - 0.5) * R * 0.08; ctx.lineTo(x1 + (x2 - x1) * t + j, y1 + (y2 - y1) * t + j); }
    ctx.lineTo(x2, y2); ctx.strokeStyle = col("ice", a); ctx.lineWidth = 1.1; ctx.stroke();
  }

  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    const s = (now - t0) / 1000;
    boot = Math.min(1, boot + 0.015);
    const live = getPulse?.();
    // Uden mikrofon-lydstyrke (fx talegenkendelse i iPhone-appen) bølger kernen selv, mens der tales.
    let a = (live?.amp) || 0;
    if (a < 0.02 && (state === "listening" || state === "speaking")) a = (state === "speaking" ? 0.35 : 0.2) * (0.5 + 0.5 * Math.abs(Math.sin(s * 7) * Math.sin(s * 2.3 + 1)));
    amp += (a - amp) * 0.3;
    const target = Math.min(1, cur.energy + amp * 0.9);
    energy += (target - energy) * 0.08;
    const spd = (calm() ? 0.5 : 1) * (1 + energy * 2.2);
    const cx = S / 2, cy = S / 2, R = S * 0.44 * (0.6 + 0.4 * boot);
    ctx.clearRect(0, 0, S, S);
    ctx.save(); ctx.globalCompositeOperation = "lighter";
    // glød og dybde
    for (let k = 3; k > 0; k--) {
      const g = ctx.createRadialGradient(cx, cy, R * 0.1, cx, cy, R * (0.4 + k * 0.22));
      g.addColorStop(0, col("accent", 0.06 * k * (1 + energy))); g.addColorStop(1, col("accent", 0));
      ctx.fillStyle = g; ctx.fillRect(0, 0, S, S);
    }
    // datastrømme
    if (!calm()) for (const p of streams) {
      p.y -= dt * p.s * 0.25 * spd; if (p.y < 0) { p.y = 1; p.a = Math.random() * TAU; }
      p.a += dt * 0.1 * spd;
      const rr = R * (0.98 + 0.08 * Math.sin(p.a * 3)), z = Math.sin(p.a) * rr, f = 900 / (900 + z);
      const px = cx + Math.cos(p.a) * rr * f, py = cy - R + 2 * R * p.y;
      const g = ctx.createLinearGradient(0, py, 0, py + R * p.l);
      g.addColorStop(0, col("ice", 0.6 * f * boot)); g.addColorStop(1, col("accent", 0));
      ctx.strokeStyle = g; ctx.lineWidth = 1.1 * f; ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(px, py + R * p.l); ctx.stroke();
    }
    // ringe: bagerste halvdel, krystal, forreste halvdel
    const all = ORBITS.map((o) => {
      const yaw = o.yaw * s * spd + o.spin, pts = [];
      for (let k = 0; k <= 96; k++) pts.push(orbitPoint((k / 96) * TAU, R * o.r, o.tilt, yaw));
      return { o, pts };
    });
    const stroke = ({ o, pts }, front) => {
      ctx.lineWidth = o.w; ctx.setLineDash(o.dash ? [o.dash * S / 600, o.dash * S / 1200] : []); ctx.lineDashOffset = -s * 30 * spd;
      ctx.strokeStyle = col(o.c, (front ? 0.9 : 0.28) * boot); ctx.beginPath(); let on = false;
      for (const p of pts) { if ((p[2] < 0) === front) { on ? ctx.lineTo(cx + p[0], cy + p[1]) : ctx.moveTo(cx + p[0], cy + p[1]); on = true; } else on = false; }
      ctx.stroke(); ctx.setLineDash([]);
    };
    all.forEach((r) => stroke(r, false));
    // stemmebølge
    const base = R * 0.34; ctx.beginPath();
    for (let k = 0; k <= 96; k++) {
      const a = (k / 96) * TAU;
      const w = (1.2 + (energy * 0.5 + amp * 1.4) * R * 0.1) * Math.abs(Math.sin(a * 5 + s * 6) * Math.sin(a * 11 - s * 9 + Math.sin(s * 2)));
      const x = cx + Math.cos(a) * (base + w), y = cy + Math.sin(a) * (base + w); k ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
    }
    ctx.closePath(); ctx.lineWidth = 1.6; ctx.strokeStyle = col(amp > 0.25 ? "accent2" : cur.tone, 0.85 * boot); ctx.stroke();
    // tikmærker
    ctx.strokeStyle = col("accent", 0.4 * boot); ctx.lineWidth = 1;
    const tr = R * 0.44, tro = -s * 0.15 * spd;
    for (let k = 0; k < 72; k++) { const a = tro + (k / 72) * TAU, L = k % 6 === 0 ? 6 : 2.5;
      ctx.beginPath(); ctx.moveTo(cx + Math.cos(a) * tr, cy + Math.sin(a) * tr); ctx.lineTo(cx + Math.cos(a) * (tr + L), cy + Math.sin(a) * (tr + L)); ctx.stroke(); }
    // krystal
    const pulseR = 1 + 0.05 * Math.sin(s * 3 * spd) + amp * 0.18, cr = R * 0.2 * pulseR, rot = s * 0.6 * spd;
    for (let layer = 0; layer < 3; layer++) {
      const r2 = cr * (1 - layer * 0.28), ro = rot * (layer % 2 ? -1 : 1) + layer * 0.5;
      ctx.beginPath(); for (let k = 0; k < 6; k++) { const a = ro + (k / 6) * TAU; const x = cx + Math.cos(a) * r2, y = cy + Math.sin(a) * r2; k ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }
      ctx.closePath(); ctx.fillStyle = col("accent", 0.06 + layer * 0.05); ctx.fill();
      ctx.strokeStyle = layer === 0 ? col("ice", 0.9 * boot) : col("accent", 0.8 * boot); ctx.lineWidth = layer === 0 ? 1.8 : 1.1; ctx.stroke();
    }
    const cg = ctx.createRadialGradient(cx, cy, 0, cx, cy, cr * 0.85);
    cg.addColorStop(0, "rgba(255,255,255,1)"); cg.addColorStop(0.3, col(cur.tone, 0.9)); cg.addColorStop(1, col(cur.tone, 0));
    ctx.fillStyle = cg; ctx.beginPath(); ctx.arc(cx, cy, cr * 0.85, 0, TAU); ctx.fill();
    all.forEach((r) => stroke(r, true));
    // knuder man kan trykke på
    if (nodes.length) {
      yawN += vyaw + (calm() ? 0.02 : 0.06) * dt * spd * 0.5; vyaw *= 0.93;
      nodePts = nodes.map((_, i) => nodePos(i, nodes.length, R * 0.92, yawN));
      const order = nodePts.map((p, i) => i).sort((a, b) => nodePts[b][2] - nodePts[a][2]);
      ctx.font = `600 ${Math.max(11, Math.round(S * 0.034))}px Rajdhani, system-ui, sans-serif`; ctx.textAlign = "center";
      for (const i of order) {
        const p = nodePts[i], front = p[2] < 0, x = cx + p[0], y = cy + p[1], f = front ? 1 : 0.45;
        const hot = i === focus ? focusT : 0, hs = (S * 0.022 + hot * 6) * (front ? 1 : 0.7);
        ctx.beginPath(); for (let k = 0; k < 6; k++) { const a = (k / 6) * TAU + s * 0.4; const hx = x + Math.cos(a) * hs, hy = y + Math.sin(a) * hs; k ? ctx.lineTo(hx, hy) : ctx.moveTo(hx, hy); }
        ctx.closePath(); ctx.fillStyle = col("accent", (0.12 + hot * 0.4) * f * boot); ctx.fill();
        ctx.strokeStyle = col(hot ? "ice" : "accent", (0.85 * f + hot * 0.15) * boot); ctx.lineWidth = 1.3; ctx.stroke();
        ctx.fillStyle = col("ice", f * boot); ctx.beginPath(); ctx.arc(x, y, 2, 0, TAU); ctx.fill();
        if (front) { const tw = ctx.measureText(nodes[i].label).width / 2 + 4; ctx.fillStyle = col("ice", (0.75 + hot * 0.25) * boot); ctx.fillText(nodes[i].label, Math.max(tw, Math.min(S - tw, x)), Math.max(14, y - hs - 6)); }
      }
      focusT = Math.max(0, focusT - dt * 1.5);
    }
    // lyspunkter på ringene + lyn
    for (const st of sats) {
      st.a += dt * 0.8 * spd * (st.o.spin > 0 ? 1 : -1);
      const p = orbitPoint(st.a, R * st.o.r, st.o.tilt, st.o.yaw * s * spd + st.o.spin), front = p[2] < 0;
      ctx.fillStyle = col("ice", front ? 1 : 0.4); ctx.beginPath(); ctx.arc(cx + p[0], cy + p[1], front ? 3 : 2, 0, TAU); ctx.fill();
      if (front && (bolts > 0 || (energy > 0.45 && Math.random() < 0.35 * energy))) bolt(cx, cy, cx + p[0], cy + p[1], 0.65, R);
    }
    bolts = Math.max(0, bolts - dt);
    // lysstribe
    const fl = ctx.createLinearGradient(cx - R * 1.1, 0, cx + R * 1.1, 0);
    fl.addColorStop(0, col("accent", 0)); fl.addColorStop(0.5, col("ice", (0.3 + energy * 0.3) * boot)); fl.addColorStop(1, col("accent", 0));
    ctx.fillStyle = fl; ctx.fillRect(cx - R * 1.1, cy - 1, R * 2.2, 2);
    ctx.restore();
    // statusringe
    rings.forEach((r, i) => {
      shown[i] += (r.value - shown[i]) * 0.06;
      const rad = S * (0.465 + i * 0.012); ctx.lineWidth = 1.6; ctx.lineCap = "round";
      ctx.strokeStyle = "rgba(255,255,255,0.05)"; ctx.beginPath(); ctx.arc(cx, cy, rad, 0, TAU); ctx.stroke();
      if (shown[i] > 0.002) { ctx.strokeStyle = col(i === 0 ? "accent" : i === 1 ? "accent2" : "ok", 0.7 - i * 0.1);
        ctx.beginPath(); ctx.arc(cx, cy, rad, -Math.PI / 2, -Math.PI / 2 + shown[i] * TAU); ctx.stroke(); }
    });
    // chokbølger
    waves = waves.filter((w) => (w.r += dt * S * 0.55) < S * 0.6);
    for (const w of waves) { const a = 1 - w.r / (S * 0.6); ctx.strokeStyle = col(w.tone, 0.7 * a); ctx.lineWidth = 2.5 * a + 0.5;
      ctx.beginPath(); ctx.arc(cx, cy, w.r, 0, TAU); ctx.stroke(); }
    if (!reduce() && visible) raf = requestAnimationFrame(frame);
  }

  // træk = drej knuderne · tryk på en knude = åbn den · langt tryk = onHold (fx start stemme)
  let holdT = 0, down = null;
  const local = (e) => { const b = canvas.getBoundingClientRect(); return [e.clientX - b.left - S / 2, e.clientY - b.top - S / 2]; };
  canvas.addEventListener("pointerdown", (e) => { down = { x: e.clientX, y: e.clientY, moved: false };
    try { canvas.setPointerCapture(e.pointerId); } catch {}
    if (onHold) holdT = setTimeout(() => { if (down && !down.moved) { waves.push({ r: 0, tone: "accent" }); onHold(); } down = null; }, 550); });
  canvas.addEventListener("pointermove", (e) => { if (!down) return; const dx = e.clientX - down.x;
    if (Math.abs(dx) + Math.abs(e.clientY - down.y) > 6) { down.moved = true; clearTimeout(holdT); }
    if (down.moved && nodes.length) { vyaw = -dx * 0.004; down.x = e.clientX; down.y = e.clientY; } });
  const up = (e) => { clearTimeout(holdT);
    if (down && !down.moved && nodes.length && e?.type === "pointerup") {
      const [x, y] = local(e), i = hitNode(nodePts, x, y, Math.max(22, S * 0.06));
      if (i >= 0) { focus = i; focusT = 1; bolts = 0.3; waves.push({ r: 0, tone: "accent" }); const n = nodes[i]; setTimeout(() => onNode?.(n), 180); }
    }
    down = null; };
  canvas.addEventListener("pointerup", up); canvas.addEventListener("pointercancel", up);
  if (nodes.length) canvas.style.touchAction = "pan-y";

  const start = () => { cancelAnimationFrame(raf); if (!document.hidden && visible && !reduce()) { last = performance.now(); raf = requestAnimationFrame(frame); } };
  const io = "IntersectionObserver" in window ? new IntersectionObserver(([e]) => { visible = e.isIntersecting; start(); }) : null;
  io?.observe(canvas);
  document.addEventListener("visibilitychange", start);
  const onResize = () => { size(); if (reduce()) frame(performance.now()); };
  window.addEventListener("resize", onResize);
  const onTheme = () => { C = css(); if (reduce()) frame(performance.now()); };
  document.addEventListener("theme-changed", onTheme);

  function setMode(m) { state = m; cur = reactorStyle(state); if (reduce()) frame(performance.now()); }
  const off = onPulse ? onPulse((p, ev) => {
    if (!canvas.isConnected) { api.destroy(); return; }
    if (p.state !== state) setMode(p.state);
    if (!ev) return;
    if (ev.type === "token" && Math.random() < 0.15) bolts = 0.08;
    else if (ev.type === "agent" && ev.name) bolts = 0.5;
    else if (ev.type === "success") waves.push({ r: 0, tone: "ok" });
    else if (ev.type === "error") waves.push({ r: 0, tone: "bad" });
    else if (ev.type === "page") { waves.push({ r: 0, tone: "accent" }); bolts = 0.4; }
    else if (ev.type === "waiting" && ev.value) waves.push({ r: 0, tone: "warn" });
  }) : null;

  if (reduce()) { shown = rings.map((r) => r.value); frame(performance.now()); } else raf = requestAnimationFrame(frame);

  const api = {
    setMode,
    setRings(next) { rings = next; shown = next.map((r, i) => shown[i] ?? 0); if (reduce()) frame(performance.now()); },
    wave(tone = "accent") { waves.push({ r: 0, tone }); },
    destroy() { off?.(); cancelAnimationFrame(raf); clearTimeout(holdT); io?.disconnect(); document.removeEventListener("visibilitychange", start); window.removeEventListener("resize", onResize); document.removeEventListener("theme-changed", onTheme); canvas.remove(); },
  };
  return api;
}

function hexA(color, a) {
  const c = String(color).trim(), al = Math.max(0, Math.min(1, a)).toFixed(3);
  if (c.startsWith("#") && (c.length === 7 || c.length === 4)) {
    const h = c.length === 4 ? c.slice(1).split("").map((x) => x + x).join("") : c.slice(1);
    const n = parseInt(h, 16);
    return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${al})`;
  }
  const m = c.match(/rgba?\(([^)]+)\)/);
  if (m) { const [r, g, b] = m[1].split(",").map((x) => parseFloat(x)); return `rgba(${r},${g},${b},${al})`; }
  return `rgba(79,195,255,${al})`;
}
