// Webstudie – spil og programmer som rigtige udgangspunkter: AI'en retter i noget, der allerede virker og føles godt.
// (Enkelt-anførselstegn i skabelonernes imports: sw.test.js læser linjer, der starter med import … from "./…".)
import { moreGames } from "./web-spil.js";
import { morePrograms } from "./web-prog.js";
const HEAD = (t, d, c = "#0d1020") => `<!doctype html>
<html lang="da">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover, user-scalable=no">
  <meta name="theme-color" content="${c}">
  <meta name="apple-mobile-web-app-capable" content="yes">
  <title>${t}</title>
  <meta name="description" content="${d}">
  <meta property="og:title" content="${t}">
  <link rel="icon" href="icon.svg" type="image/svg+xml">
  <link rel="stylesheet" href="style.css">
</head>`;
const ICON = (p, bg) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="15" fill="${bg}"/>${p}</svg>\n`;

/** Fælles spilmotor: lyd uden filer, rystelser, partikler, rekord, pause og ens tid på alle skærme. */
const ENGINE = `// Spilmotor: lyd, partikler, rekord, pause og jævn tid. Bruges af game.js.
export const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
let ac = null, muted = localStorage.getItem("lyd") === "fra";
/** Lyd uden lydfiler: beep(tone i Hz, sekunder, "sine|square|triangle|sawtooth", slut-tone) */
export function beep(f = 440, t = 0.1, type = "sine", to = f, vol = 0.12) {
  if (muted) return;
  try {
    ac ||= new (window.AudioContext || window.webkitAudioContext)(); if (ac.state === "suspended") ac.resume();
    const o = ac.createOscillator(), g = ac.createGain(), n = ac.currentTime;
    o.type = type; o.frequency.setValueAtTime(f, n); o.frequency.exponentialRampToValueAtTime(Math.max(30, to), n + t);
    g.gain.setValueAtTime(vol, n); g.gain.exponentialRampToValueAtTime(0.0001, n + t); o.connect(g).connect(ac.destination); o.start(n); o.stop(n + t);
  } catch { /* ingen lyd */ }
}
export const toggleSound = () => { muted = !muted; localStorage.setItem("lyd", muted ? "fra" : "til"); return !muted; };
export const soundOn = () => !muted;
export const best = (k = "rekord") => Number(localStorage.getItem(k) || 0);
export const saveBest = (v, k = "rekord") => { const ny = v > best(k); if (ny) localStorage.setItem(k, String(v)); return ny; };
export const buzz = (ms = 15) => navigator.vibrate?.(ms);
/** loop((dt, tid) => …): dt er sekunder siden sidst (højst 1/30). Holder selv pause, når siden er skjult. */
export function loop(step) {
  let last = 0, on = true;
  const tick = (t) => { if (!on) return; const dt = Math.min(1 / 30, (t - last) / 1000 || 0); last = t; step(dt, t / 1000); requestAnimationFrame(tick); };
  document.addEventListener("visibilitychange", () => { on = !document.hidden; if (on) { last = performance.now(); requestAnimationFrame(tick); } });
  requestAnimationFrame(tick);
}
/** Startskærm, score og slut. ui({ start }) → { score(n), over(n), playing() } */
export function ui({ start }) {
  const q = (s) => document.querySelector(s), menu = q("#menu"), s = q("#score"), snd = q("#lyd"); let play = false;
  const label = () => { snd.textContent = soundOn() ? "Lyd til" : "Lyd fra"; }; label();
  q("#rekord").textContent = best() ? "Rekord " + best() : ""; snd.onclick = () => { toggleSound(); label(); };
  const go = () => { menu.hidden = true; play = true; s.textContent = "0"; beep(330, 0.12, "triangle", 660); start(); };
  q("#spil").onclick = go; addEventListener("keydown", (e) => { if (!play && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); go(); } });
  return { playing: () => play, score: (n) => { s.textContent = n; if (!calm) s.animate([{ transform: "scale(1.35)" }, { transform: "none" }], 180); },
    over: (n) => { play = false; const ny = saveBest(n); q("#titel").textContent = ny ? "Ny rekord!" : "Godt forsøgt"; q("#hjaelp").textContent = "Du fik " + n; q("#rekord").textContent = "Rekord " + best(); q("#spil").textContent = "Spil igen"; beep(300, 0.5, "sawtooth", 60); buzz(120); setTimeout(() => { menu.hidden = false; q("#spil").focus(); }, 550); } };
}
`;
const GAME_HTML = (t, d, help, bg) => `${HEAD(t, d, bg)}
<body>
  <canvas id="game" aria-label="${t}"></canvas>
  <div id="score" aria-live="polite">0</div>
  <button id="lyd" type="button">Lyd til</button>
  <div id="menu"><h1 id="titel">${t}</h1><p id="hjaelp">${help}</p><button id="spil" type="button">Spil</button><p id="rekord"></p></div>
  <script type="module" src="game.js"></script>
</body>
</html>
`;
const GAME_CSS = (v) => `:root { ${v} }
* { box-sizing: border-box; -webkit-tap-highlight-color: transparent; } html, body { margin: 0; height: 100%; overflow: hidden; background: var(--bg); color: var(--ink); font: 700 18px/1.4 ui-rounded, "SF Pro Rounded", "Arial Rounded MT Bold", system-ui, sans-serif; touch-action: none; user-select: none; -webkit-user-select: none; }
#game { position: fixed; inset: 0; width: 100%; height: 100%; display: block; } #score { position: fixed; top: calc(14px + env(safe-area-inset-top)); left: 0; right: 0; text-align: center; font-size: 56px; line-height: 1; letter-spacing: -.04em; pointer-events: none; font-variant-numeric: tabular-nums; }
#lyd { position: fixed; top: calc(14px + env(safe-area-inset-top)); right: 14px; min-height: 44px; padding: 0 14px; border: 0; border-radius: 14px; background: color-mix(in srgb, var(--ink) 14%, transparent); color: inherit; font: inherit; font-size: 14px; }
#menu { position: fixed; inset: 0; display: grid; place-content: center; justify-items: center; gap: 16px; padding: 24px; text-align: center; background: color-mix(in srgb, var(--bg) 62%, transparent); backdrop-filter: blur(9px); -webkit-backdrop-filter: blur(9px); animation: ind .5s cubic-bezier(.16,1,.3,1); } #menu[hidden] { display: none; } @keyframes ind { from { opacity: 0; transform: scale(1.06); } }
h1 { margin: 0; font-size: clamp(58px, 15vw, 132px); line-height: .88; letter-spacing: -.06em; } p { margin: 0; max-width: 26ch; opacity: .85; font-weight: 600; } #spil { min-height: 68px; padding: 0 48px; border: 0; border-radius: 999px; background: var(--brand); color: var(--bg); font: inherit; font-size: 25px; cursor: pointer; transition: transform .2s cubic-bezier(.3,1.8,.5,1); } #spil:hover { transform: scale(1.06); } #spil:active { transform: scale(.94); } #rekord { min-height: 1.4em; color: var(--brand); } :focus-visible { outline: 3px solid var(--ink); outline-offset: 4px; }
@media (prefers-reduced-motion: reduce) { #menu, #spil { animation: none; transition: none; } }
`;

export const PLAY_TEMPLATES = {
  loeb3d: {
    name: "3D-løber", sub: "Løb, hop og saml mønter i 3D", icon: "bolt", kind: "spil",
    files: () => ({
      "index.html": GAME_HTML("Neonløb", "Et 3D-spil: skift bane, hop over murene og saml mønter.", "Stryg til siden for at skifte bane, og op for at hoppe.", "#0c0a1d"),
      "engine.js": ENGINE,
      "game.js": `import * as THREE from 'three';
import { beep, buzz, calm, loop, ui } from './engine.js';

// ---- Skru på spillet her ----
const FART = 15, FART_MAX = 42, HOP = 11.5, TYNGDE = 30, BANER = [-2.3, 0, 2.3];

const canvas = document.getElementById("game");
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
const scene = new THREE.Scene(); scene.background = new THREE.Color("#0c0a1d"); scene.fog = new THREE.Fog("#0c0a1d", 26, 92);
const cam = new THREE.PerspectiveCamera(62, 1, 0.1, 140);
scene.add(new THREE.HemisphereLight("#b9a8ff", "#1a1036", 1.6)); const sun = new THREE.DirectionalLight("#ffffff", 2); sun.position.set(4, 9, 6); scene.add(sun);
const mat = (c, glow = 0) => new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: glow, roughness: .45 });

// Vejen: et mørkt gulv og lysende striber, der flytter sig
const floor = new THREE.Mesh(new THREE.PlaneGeometry(9, 200), mat("#1c1540")); floor.rotation.x = -Math.PI / 2; floor.position.z = -80; scene.add(floor);
const lines = Array.from({ length: 34 }, (_, i) => { const m = new THREE.Mesh(new THREE.BoxGeometry(9, .03, .1), mat("#7a4dff", .9)); m.position.set(0, .01, -i * 5); scene.add(m); return m; });
const towers = Array.from({ length: 46 }, (_, i) => { const h = 3 + Math.random() * 16, m = new THREE.Mesh(new THREE.BoxGeometry(3, h, 3), mat(["#2a1f63", "#1d2a6b", "#3d1a5c"][i % 3], .22)); m.position.set((i % 2 ? 1 : -1) * (8 + Math.random() * 10), h / 2 - 1, -i * 3.6); scene.add(m); return m; });

// Løberen
const hero = new THREE.Group(), body = new THREE.Mesh(new THREE.CapsuleGeometry(.42, .55, 8, 20), mat("#4df0c8", .35)), visor = new THREE.Mesh(new THREE.BoxGeometry(.6, .2, .2), mat("#ffffff", .8));
body.position.y = .75; visor.position.set(0, 1, -.36); hero.add(body, visor);
const feet = [-1, 1].map((x) => { const f = new THREE.Mesh(new THREE.SphereGeometry(.17, 12, 10), mat("#ffffff", .3)); f.position.set(x * .22, .15, 0); hero.add(f); return f; }); scene.add(hero);

let things = [], sparks = [], lane = 1, vy = 0, speed = FART, dist = 0, coins = 0, next = 0, shake = 0, points = 0;
const wall = new THREE.BoxGeometry(1.9, 1, .7), high = new THREE.BoxGeometry(1.9, 3, .7), coin = new THREE.TorusGeometry(.33, .11, 10, 24);
function add(type, l, z, y = 0) { const m = new THREE.Mesh(type === "coin" ? coin : type === "high" ? high : wall, type === "coin" ? mat("#ffd23f", .7) : mat(type === "high" ? "#ff3d81" : "#ff8a3d", .5)); m.position.set(BANER[l], type === "coin" ? 1 + y : type === "high" ? 1.5 : .5, z); scene.add(m); things.push({ m, type, l }); }
function row() {
  const free = Math.floor(Math.random() * 3);                     // én bane er altid fri
  for (let l = 0; l < 3; l++) if (l !== free && Math.random() < .75) add(Math.random() < .45 ? "high" : "low", l, -95);
  const arc = things.some((t) => t.m.position.z === -95 && t.l === free) ? 1 : 0; for (let i = 0; i < 4; i++) add("coin", free, -95 - i * 2, arc);
}
function burst(p, c, n = 14) { if (calm) n = 4; for (let i = 0; i < n; i++) { const m = new THREE.Mesh(new THREE.BoxGeometry(.13, .13, .13), mat(c, 1)); m.position.copy(p); scene.add(m); sparks.push({ m, v: new THREE.Vector3((Math.random() - .5) * 9, Math.random() * 8, (Math.random() - .5) * 9), t: .7 }); } }

const game = ui({ start() { things.forEach((t) => scene.remove(t.m)); things = []; lane = 1; vy = 0; hero.position.set(0, 0, 0); hero.visible = true; speed = FART; dist = coins = points = 0; next = 0; } });
const move = (d) => { if (!game.playing()) return; const n = Math.max(0, Math.min(2, lane + d)); if (n !== lane) { lane = n; beep(520, .07, "triangle", 700, .07); } };
const jump = () => { if (game.playing() && hero.position.y <= .01) { vy = HOP; beep(300, .2, "sine", 760); buzz(8); } };
addEventListener("keydown", (e) => { if (e.key === "ArrowLeft" || e.key === "a") move(-1); if (e.key === "ArrowRight" || e.key === "d") move(1); if (["ArrowUp", "w", " "].includes(e.key)) jump(); });
let p0 = null;
addEventListener("pointerdown", (e) => { p0 = [e.clientX, e.clientY]; });
addEventListener("pointermove", (e) => { if (!p0) return; const x = e.clientX - p0[0], y = e.clientY - p0[1]; if (Math.abs(x) > 34 && Math.abs(x) > Math.abs(y)) { move(Math.sign(x)); p0 = null; } else if (y < -34) { jump(); p0 = null; } });
addEventListener("pointerup", () => { p0 = null; });

function size() { renderer.setSize(innerWidth, innerHeight, false); cam.aspect = innerWidth / innerHeight; cam.fov = cam.aspect < 1 ? 74 : 58; cam.updateProjectionMatrix(); }
addEventListener("resize", size); size();

loop((dt, t) => {
  const on = game.playing(), v = on ? speed : 6, dz = v * dt;
  if (on) { speed = Math.min(FART_MAX, speed + dt * .45); dist += dz; next -= dz; if (next <= 0) { row(); next = 13 + speed * .32; } const s = Math.floor(dist / 10) + coins * 5; if (s !== points && (s % 10 === 0 || s - points >= 5)) game.score(s); points = s; document.getElementById("score").textContent = s; }
  for (const l of lines) { l.position.z += dz; if (l.position.z > 8) l.position.z -= 170; }
  for (const o of towers) { o.position.z += dz; if (o.position.z > 12) o.position.z -= 165; }
  vy -= TYNGDE * dt; hero.position.y = Math.max(0, hero.position.y + vy * dt); if (hero.position.y === 0) vy = 0;
  hero.position.x += (BANER[lane] - hero.position.x) * Math.min(1, dt * 13); hero.rotation.z = (hero.position.x - BANER[lane]) * .22;
  const air = hero.position.y > .02; feet.forEach((f, i) => { const a = t * 16 + i * Math.PI; f.position.z = air ? .1 : Math.sin(a) * .34; f.position.y = air ? .25 : .15 + Math.max(0, Math.cos(a)) * .2; }); body.position.y = .75 + (air ? 0 : Math.abs(Math.sin(t * 16)) * .07);
  for (const o of things) {
    o.m.position.z += dz; if (o.type === "coin") o.m.rotation.y = t * 4;
    if (!on || o.gone || Math.abs(o.m.position.x - hero.position.x) > 1 || Math.abs(o.m.position.z) > .75) continue;
    if (o.type === "coin") { if (Math.abs(o.m.position.y - hero.position.y - .8) < 1.2) { o.gone = true; scene.remove(o.m); coins++; beep(880, .09, "square", 1320, .05); burst(o.m.position, "#ffd23f", 7); } }
    else if (hero.position.y < (o.type === "high" ? 2.9 : .85)) { burst(hero.position.clone().setY(1), "#4df0c8", 34); hero.visible = false; shake = .6; game.over(points); }
  }
  things = things.filter((o) => { if (o.gone) return false; if (o.m.position.z > 9) { scene.remove(o.m); return false; } return true; });
  sparks = sparks.filter((s) => { s.t -= dt; s.v.y -= 16 * dt; s.m.position.addScaledVector(s.v, dt); s.m.scale.setScalar(Math.max(.01, s.t / .7)); if (s.t <= 0) scene.remove(s.m); return s.t > 0; });
  shake = Math.max(0, shake - dt); const q = calm ? 0 : shake;
  cam.position.set(hero.position.x * .45 + (Math.random() - .5) * q, 4.1 + (Math.random() - .5) * q, 7.4); cam.lookAt(hero.position.x * .3, 1.4, -8);
  renderer.render(scene, cam);
});
`,
      "style.css": GAME_CSS("--bg: #0c0a1d; --ink: #f5f1ff; --brand: #4df0c8;"),
      "icon.svg": ICON('<path d="M14 46 26 14h12l12 32H38l-6-18-6 18z" fill="#4df0c8"/>', "#0c0a1d"),
    }),
  },
  murbryder: {
    name: "Murbryder", sub: "Bold, plade og farvede sten", icon: "grid", kind: "spil",
    files: () => ({
      "index.html": GAME_HTML("Murbryder", "Slå alle stenene ned med bolden.", "Før fingeren fra side til side. Bolden må ikke falde ned.", "#fff4e0"),
      "engine.js": ENGINE,
      "game.js": `import { beep, buzz, calm, loop, ui } from './engine.js';

// ---- Skru på spillet her ----
const FARVER = ["#e4572e", "#f3a712", "#2e86ab", "#3bb273", "#7768ae"], KOLONNER = 7, FART = .72;

const cv = document.getElementById("game"), x = cv.getContext("2d");
let W, H, D, pad, balls, bricks, drops, bits, points, level, wide, shake = 0, combo = 0;
function size() { const d = Math.min(2, devicePixelRatio || 1); W = innerWidth; H = innerHeight; cv.width = W * d; cv.height = H * d; x.setTransform(d, 0, 0, d, 0, 0); D = Math.min(W, 620); }
addEventListener("resize", size); size();
const left = () => (W - D) / 2;
function build() {
  const g = 7, w = (D - 32 - g * (KOLONNER - 1)) / KOLONNER, h = Math.min(30, H * .034); bricks = [];
  for (let r = 0; r < Math.min(9, 4 + level); r++) for (let c = 0; c < KOLONNER; c++) if (level === 1 || (r * 3 + c * level) % 5) bricks.push({ x: 16 + c * (w + g), y: H * .15 + r * (h + g), w, h, c: FARVER[r % 5], hp: r === 0 && level > 1 ? 2 : 1, in: r * .05 + c * .02 });
}
const newBall = (stuck = true) => ({ x: pad.x, y: H - 118, vx: (Math.random() < .5 ? -1 : 1) * .5, vy: -1, r: 10, stuck, trail: [] });
const game = ui({ start() { points = 0; level = 1; wide = 0; drops = []; bits = []; pad = { x: D / 2, w: 104, h: 18 }; build(); balls = [newBall()]; } });
pad = { x: D / 2, w: 104, h: 18 }; level = 1; drops = []; bits = []; balls = []; build();
const aim = (e) => { pad.x = Math.max(pad.w / 2, Math.min(D - pad.w / 2, e.clientX - left())); };
addEventListener("pointermove", aim); addEventListener("pointerdown", (e) => { aim(e); });
addEventListener("pointerup", () => { if (game.playing()) balls.forEach((b) => { if (b.stuck) { b.stuck = false; beep(420, .1, "triangle", 640); } }); });
const keys = new Set(); addEventListener("keydown", (e) => { keys.add(e.key); if (e.key === " " || e.key === "ArrowUp") balls.forEach((b) => { b.stuck = false; }); }); addEventListener("keyup", (e) => keys.delete(e.key));
function pop(bx, by, c, n = 12) { for (let i = 0; i < (calm ? 3 : n); i++) bits.push({ x: bx, y: by, vx: (Math.random() - .5) * 420, vy: (Math.random() - .8) * 380, t: .7, c, s: 4 + Math.random() * 7 }); }

loop((dt) => {
  const on = game.playing(); if (keys.has("ArrowLeft")) pad.x -= 620 * dt; if (keys.has("ArrowRight")) pad.x += 620 * dt; wide = Math.max(0, wide - dt); pad.w += ((wide ? 170 : 104) - pad.w) * dt * 8; pad.x = Math.max(pad.w / 2, Math.min(D - pad.w / 2, pad.x));
  const top = H - 96, sp = H * FART * (1 + level * .05);
  if (on) for (const b of balls) {
    if (b.stuck) { b.x = pad.x; b.y = top - b.r - 1; continue; }
    const n = Math.hypot(b.vx, b.vy) || 1; b.vx /= n; b.vy /= n; if (Math.abs(b.vy) < .22) b.vy = .22 * Math.sign(b.vy || 1);
    b.trail.unshift([b.x, b.y]); b.trail.length = Math.min(b.trail.length, calm ? 0 : 9);
    const steps = Math.ceil(sp * dt / 6);
    for (let i = 0; i < steps; i++) {
      b.x += b.vx * sp * dt / steps; b.y += b.vy * sp * dt / steps;
      if (b.x < b.r) { b.x = b.r; b.vx = Math.abs(b.vx); beep(220, .04, "square", 220, .04); } if (b.x > D - b.r) { b.x = D - b.r; b.vx = -Math.abs(b.vx); beep(220, .04, "square", 220, .04); } if (b.y < b.r) { b.y = b.r; b.vy = Math.abs(b.vy); }
      if (b.vy > 0 && b.y + b.r > top && b.y < top + pad.h && Math.abs(b.x - pad.x) < pad.w / 2 + b.r) { b.vx = (b.x - pad.x) / (pad.w / 2) * 1.1; b.vy = -1; b.y = top - b.r; combo = 0; beep(260, .08, "triangle", 390); buzz(6); }
      const k = bricks.find((k) => b.x + b.r > k.x && b.x - b.r < k.x + k.w && b.y + b.r > k.y && b.y - b.r < k.y + k.h);
      if (k) {
        const ox = Math.min(b.x + b.r - k.x, k.x + k.w - b.x + b.r), oy = Math.min(b.y + b.r - k.y, k.y + k.h - b.y + b.r); if (ox < oy) b.vx = (b.x < k.x + k.w / 2 ? -1 : 1) * Math.abs(b.vx); else b.vy = (b.y < k.y + k.h / 2 ? -1 : 1) * Math.abs(b.vy);
        if (--k.hp <= 0) { bricks.splice(bricks.indexOf(k), 1); combo++; points += 10 * Math.min(combo, 5); game.score(points); pop(k.x + k.w / 2, k.y + k.h / 2, k.c); shake = Math.min(9, 3 + combo); beep(340 * 1.122 ** Math.min(combo, 14), .12, "triangle"); if (Math.random() < .13) drops.push({ x: k.x + k.w / 2, y: k.y, t: Math.random() < .5 ? "bred" : "bold" }); } else beep(180, .06, "square", 140, .05);
        break;
      }
    }
  }
  if (on) {
    balls = balls.filter((b) => b.y < H + 40); if (!balls.length) game.over(points);
    drops = drops.filter((d) => { d.y += 210 * dt; if (d.y > top - 12 && d.y < top + 30 && Math.abs(d.x - pad.x) < pad.w / 2 + 18) { if (d.t === "bred") wide = 12; else { const b = newBall(false); balls.push({ ...b, y: top - 20 }, { ...b, y: top - 20, vx: -b.vx, trail: [] }); } beep(520, .3, "sine", 1040); pop(d.x, d.y, "#2b2118", 10); return false; } return d.y < H + 30; });
    if (!bricks.length) { level++; build(); balls = [newBall()]; drops = []; beep(440, .5, "triangle", 1320); }
  }
  bits = bits.filter((p) => { p.t -= dt; p.vy += 1000 * dt; p.x += p.vx * dt; p.y += p.vy * dt; return p.t > 0; }); shake *= Math.exp(-dt * 12);
  // Tegn
  x.fillStyle = "#fff4e0"; x.fillRect(0, 0, W, H); x.save(); x.translate(left() + (calm ? 0 : (Math.random() - .5) * shake), calm ? 0 : (Math.random() - .5) * shake);
  const box = (a, b, w, h, r, c) => { x.fillStyle = c; x.beginPath(); x.roundRect(a, b, w, h, r); x.fill(); };
  for (const k of bricks) { k.in = Math.max(0, k.in - dt); const s = 1 - Math.min(1, k.in * 6); box(k.x + k.w * (1 - s) / 2, k.y, k.w * s, k.h, 7, k.c); box(k.x + 5, k.y + 4, Math.max(0, k.w * s - 10), 4, 2, "rgba(255,255,255,.38)"); if (k.hp > 1) { x.strokeStyle = "#2b2118"; x.lineWidth = 3; x.beginPath(); x.roundRect(k.x + 1.5, k.y + 1.5, k.w - 3, k.h - 3, 6); x.stroke(); } }
  for (const d of drops) { box(d.x - 22, d.y - 12, 44, 24, 12, "#2b2118"); x.fillStyle = "#fff4e0"; if (d.t === "bred") x.fillRect(d.x - 12, d.y - 2.5, 24, 5); else { for (const q of [-7, 7]) { x.beginPath(); x.arc(d.x + q, d.y, 5, 0, 7); x.fill(); } } }
  box(pad.x - pad.w / 2, top, pad.w, pad.h, 9, "#2b2118");
  for (const b of balls) { b.trail.forEach(([a, c], i) => { x.globalAlpha = .28 * (1 - i / 9); x.fillStyle = "#e4572e"; x.beginPath(); x.arc(a, c, b.r * (1 - i / 11), 0, 7); x.fill(); }); x.globalAlpha = 1; x.fillStyle = "#e4572e"; x.beginPath(); x.arc(b.x, b.y, b.r, 0, 7); x.fill(); }
  for (const p of bits) { x.globalAlpha = Math.min(1, p.t * 2); x.fillStyle = p.c; x.fillRect(p.x - p.s / 2, p.y - p.s / 2, p.s, p.s); } x.globalAlpha = 1; x.restore();
});
`,
      "style.css": GAME_CSS("--bg: #fff4e0; --ink: #2b2118; --brand: #e4572e;"),
      "icon.svg": ICON('<rect x="10" y="14" width="20" height="10" rx="3" fill="#f3a712"/><rect x="34" y="14" width="20" height="10" rx="3" fill="#3bb273"/><circle cx="32" cy="36" r="6" fill="#fff"/><rect x="18" y="48" width="28" height="6" rx="3" fill="#2b2118"/>', "#e4572e"),
    }),
  },
  tilbud: {
    name: "Tilbudsprogram", sub: "Lav, gem og print tilbud med moms", icon: "file", kind: "program",
    files: () => ({
      "index.html": `${HEAD("Tilbud", "Lav tilbud med linjer, rabat og moms. Gem dem, og print som PDF.", "#f4f2ec").replace(", user-scalable=no", "")}
<body>
  <aside><header><h1>Tilbud</h1><button id="ny" type="button">Nyt</button></header><div id="liste"></div></aside>
  <main><div class="bar"><button id="tilbage" type="button">Alle tilbud</button><select id="status" aria-label="Status"><option>Kladde</option><option>Sendt</option><option>Accepteret</option><option>Afvist</option></select><button id="kopi" type="button">Kopiér</button><button id="slet" type="button">Slet</button><button id="print" class="hoved" type="button">Print eller PDF</button></div>
    <article id="ark"></article></main>
  <script type="module" src="app.js"></script>
</body>
</html>
`,
      "app.js": `const KEY = "tilbud.v1", $ = (s, r = document) => r.querySelector(s);
const kr = (n) => n.toLocaleString("da-DK", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " kr.";
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const tal = (s) => { const n = parseFloat(String(s).replace(/\\.(?=\\d{3})/g, "").replace(",", ".")); return Number.isFinite(n) ? n : 0; };
let db = JSON.parse(localStorage.getItem(KEY) || "null") || { firma: { navn: "Dit firma", info: "Adresse, CVR og telefon" }, tilbud: [] }, cur = null;
const save = () => localStorage.setItem(KEY, JSON.stringify(db));
const dato = (d = 0) => new Date(Date.now() + d * 864e5).toISOString().slice(0, 10);
const blank = () => ({ id: Date.now(), nr: Math.max(1000, ...db.tilbud.map((t) => t.nr)) + 1, dato: dato(), gyldig: dato(30), status: "Kladde", kunde: "", titel: "", linjer: [{ tekst: "", antal: 1, enhed: "stk.", pris: 0 }], rabat: 0, moms: true, note: "Tilbuddet omfatter det, der står ovenfor." });
/** Al udregning ét sted: linjer → rabat → moms → i alt. */
export function regn(t) { const sum = t.linjer.reduce((a, l) => a + l.antal * l.pris, 0), rabat = sum * t.rabat / 100, netto = sum - rabat, moms = t.moms ? netto * .25 : 0; return { sum, rabat, netto, moms, total: netto + moms }; }

function liste() {
  $("#liste").innerHTML = db.tilbud.map((t) => \`<button type="button" data-id="\${t.id}" aria-current="\${t === cur}"><b>\${esc(t.titel || "Uden titel")}</b><span>\${esc(t.kunde.split("\\n")[0] || "Ingen kunde")}</span><strong>\${kr(regn(t).total)}</strong><i data-s="\${t.status}">\${t.status}</i></button>\`).join("") || "<p>Dine tilbud samles her. Tryk Nyt for at lave det første.</p>";
}
function sum() {
  const r = regn(cur);
  $("#sum").innerHTML = \`<div><span>Sum</span><b>\${kr(r.sum)}</b></div>\${cur.rabat ? \`<div><span>Rabat \${cur.rabat} %</span><b>−\${kr(r.rabat)}</b></div>\` : ""}\${cur.moms ? \`<div><span>Moms 25 %</span><b>\${kr(r.moms)}</b></div>\` : ""}<div class="ialt"><span>I alt</span><b>\${kr(r.total)}</b></div>\`;
  document.querySelectorAll("[data-lsum]").forEach((e, i) => { const l = cur.linjer[i]; if (l) e.textContent = kr(l.antal * l.pris); });
  save(); liste();
}
function ark() {
  document.body.classList.toggle("aaben", !!cur); if (!cur) { $("#ark").innerHTML = '<p class="tom">Vælg et tilbud, eller lav et nyt.</p>'; $(".bar").hidden = true; return liste(); }
  $(".bar").hidden = false; $("#status").value = cur.status;
  $("#ark").innerHTML = \`<div class="top"><div><input class="stor" data-f="navn" value="\${esc(db.firma.navn)}" aria-label="Firmanavn"><textarea data-f="info" rows="2" aria-label="Firmaoplysninger">\${esc(db.firma.info)}</textarea></div>
      <dl><div><dt>Tilbud nr.</dt><dd>\${cur.nr}</dd></div><div><dt>Dato</dt><dd><input type="date" data-k="dato" value="\${cur.dato}" aria-label="Dato"></dd></div><div><dt>Gælder til</dt><dd><input type="date" data-k="gyldig" value="\${cur.gyldig}" aria-label="Gælder til"></dd></div></dl></div>
    <label class="til">Til<textarea data-k="kunde" rows="3" placeholder="Kundens navn og adresse">\${esc(cur.kunde)}</textarea></label>
    <input class="titel" data-k="titel" value="\${esc(cur.titel)}" placeholder="Hvad gælder tilbuddet?" aria-label="Titel">
    <div class="linjer"><div class="hd"><span>Beskrivelse</span><span>Antal</span><span>Enhed</span><span>Pris</span><span>I alt</span></div>\${cur.linjer.map((l, i) => \`<div class="l" data-i="\${i}"><input data-l="tekst" value="\${esc(l.tekst)}" placeholder="Beskrivelse" aria-label="Beskrivelse"><input data-l="antal" inputmode="decimal" value="\${String(l.antal).replace(".", ",")}" aria-label="Antal"><input data-l="enhed" value="\${esc(l.enhed)}" aria-label="Enhed"><input data-l="pris" inputmode="decimal" value="\${l.pris ? String(l.pris).replace(".", ",") : ""}" placeholder="0" aria-label="Pris"><b data-lsum></b><button type="button" data-x aria-label="Fjern linjen">×</button></div>\`).join("")}</div>
    <button id="plus" type="button">Tilføj linje</button>
    <div class="valg"><label>Rabat i procent <input data-k="rabat" inputmode="decimal" value="\${cur.rabat}"></label><label class="tjek"><input type="checkbox" data-moms \${cur.moms ? "checked" : ""}> Læg 25 % moms til</label></div>
    <div id="sum"></div><textarea class="note" data-k="note" rows="3" aria-label="Bemærkninger">\${esc(cur.note)}</textarea>\`;
  sum();
}
$("#ny").onclick = () => { cur = blank(); db.tilbud.unshift(cur); ark(); $(".til textarea").focus(); };
$("#liste").onclick = (e) => { const b = e.target.closest("[data-id]"); if (b) { cur = db.tilbud.find((t) => t.id === +b.dataset.id); ark(); scrollTo(0, 0); } };
$("#tilbage").onclick = () => { cur = null; ark(); }; $("#print").onclick = () => print(); $("#status").onchange = (e) => { cur.status = e.target.value; sum(); };
$("#kopi").onclick = () => { cur = { ...structuredClone(cur), id: Date.now(), nr: blank().nr, status: "Kladde", dato: dato(), gyldig: dato(30) }; db.tilbud.unshift(cur); ark(); };
$("#slet").onclick = () => { if (confirm("Slet tilbuddet?")) { db.tilbud = db.tilbud.filter((t) => t !== cur); cur = null; save(); ark(); } };
$("#ark").addEventListener("input", (e) => {
  const t = e.target, l = t.closest("[data-i]");
  if (t.dataset.f) db.firma[t.dataset.f] = t.value; if (t.dataset.k) cur[t.dataset.k] = t.dataset.k === "rabat" ? Math.min(100, Math.max(0, tal(t.value))) : t.value; if ("moms" in t.dataset) cur.moms = t.checked;
  if (l) cur.linjer[+l.dataset.i][t.dataset.l] = ["antal", "pris"].includes(t.dataset.l) ? tal(t.value) : t.value; sum();
});
$("#ark").addEventListener("click", (e) => { if (e.target.id === "plus") { cur.linjer.push({ tekst: "", antal: 1, enhed: "stk.", pris: 0 }); ark(); [...document.querySelectorAll("[data-l=tekst]")].at(-1).focus(); } if ("x" in e.target.dataset) { cur.linjer.splice(+e.target.closest("[data-i]").dataset.i, 1); ark(); } });
ark();
`,
      "style.css": `:root { --bg: #f4f2ec; --card: #ffffff; --soft: #e8e4d8; --ink: #1d1c18; --muted: #615d51; --line: #d6d1c2; --brand: #24513f; --hot: #e9a23b; --r: 12px; }
* { box-sizing: border-box; } body { margin: 0; min-height: 100vh; display: grid; grid-template-columns: 330px 1fr; background: var(--bg); color: var(--ink); font: 16px/1.5 "Avenir Next", Avenir, "Segoe UI", system-ui, sans-serif; } button, input, textarea, select { font: inherit; color: inherit; } button { cursor: pointer; }
aside { border-right: 1px solid var(--line); padding: 22px 16px; height: 100vh; position: sticky; top: 0; overflow: auto; } aside header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 16px; } h1 { margin: 0; font-size: 30px; letter-spacing: -.02em; } #ny, .hoved { background: var(--brand) !important; color: #fff; border: 0 !important; } button, select { min-height: 44px; padding: 0 16px; border: 1px solid var(--line); border-radius: var(--r); background: var(--card); font-weight: 600; }
#liste { display: grid; gap: 6px; } #liste button { display: grid; grid-template-columns: 1fr auto; gap: 0 12px; text-align: left; padding: 12px 14px; font-weight: 400; background: transparent; border-color: transparent; } #liste button:hover { background: var(--soft); } #liste button[aria-current="true"] { background: var(--card); border-color: var(--line); } #liste span { color: var(--muted); grid-row: 2; } #liste strong { font-variant-numeric: tabular-nums; } #liste i { font-style: normal; font-size: 14px; text-align: right; color: var(--muted); } #liste i[data-s="Accepteret"] { color: #1c7a4d; } #liste i[data-s="Afvist"] { color: #a83a24; } #liste p, .tom { color: var(--muted); }
main { padding: 22px clamp(16px, 4vw, 56px) 80px; } .bar { display: flex; flex-wrap: wrap; gap: 8px; max-width: 860px; margin: 0 auto 18px; } .bar[hidden] { display: none; } .hoved { margin-left: auto; } #tilbage { display: none; } #ark { max-width: 860px; margin: auto; background: var(--card); border-radius: 4px; padding: clamp(20px, 5vw, 64px); box-shadow: 0 1px 2px rgba(0,0,0,.08), 0 22px 60px rgba(50,44,25,.1); }
#ark input, #ark textarea { width: 100%; border: 1px solid transparent; background: transparent; border-radius: 8px; padding: 7px 8px; margin-left: -8px; resize: vertical; } #ark input:hover, #ark textarea:hover { border-color: var(--line); } #ark input:focus, #ark textarea:focus { outline: 2px solid var(--brand); } .top { display: grid; grid-template-columns: 1.5fr 1fr; gap: 28px; } .stor { font-size: 26px; font-weight: 700; } dl { margin: 0; } dl div { display: grid; grid-template-columns: 1fr 1.3fr; align-items: center; } dt, .til, .hd, .valg { color: var(--muted); } dd { margin: 0; font-variant-numeric: tabular-nums; }
.til { display: block; margin: 34px 0 20px; } .til textarea { color: var(--ink); } #ark .titel { font-size: 30px; font-weight: 700; letter-spacing: -.02em; margin-bottom: 22px; } .hd, .l { display: grid; grid-template-columns: 1fr 74px 78px 104px 128px 32px; gap: 6px; align-items: center; } .hd { border-bottom: 2px solid var(--ink); padding-bottom: 8px; } .l { border-bottom: 1px solid var(--line); padding: 6px 0; } .l b, .hd span:nth-child(5) { text-align: right; font-weight: 500; font-variant-numeric: tabular-nums; } .l button { min-height: 32px; padding: 0; border: 0; background: none; color: var(--muted); font-size: 21px; }
#plus { margin: 14px 0 22px; } .valg { display: flex; flex-wrap: wrap; gap: 10px 30px; align-items: center; } #ark .valg input:not([type=checkbox]) { width: 74px; border-color: var(--line); margin: 0; } #ark .tjek input { width: auto; margin: 0; } #sum { margin: 22px 0 34px auto; width: min(350px, 100%); } #sum div { display: flex; justify-content: space-between; padding: 7px 0; font-variant-numeric: tabular-nums; } #sum b { font-weight: 500; } #sum .ialt { border-top: 2px solid var(--ink); font-size: 24px; margin-top: 6px; padding-top: 12px; } #sum .ialt b { font-weight: 700; }
@media (max-width: 860px) { body { display: block; } aside { height: auto; position: static; border: 0; } main { display: none; padding: 12px 10px 60px; } .aaben aside { display: none; } .aaben main { display: block; } #tilbage { display: block; } .top { grid-template-columns: 1fr; } .hd { display: none; } .l { grid-template-columns: 64px 70px 1fr 1.2fr 30px; } .l input[data-l="tekst"] { grid-column: 1 / -1; font-weight: 600; } }
@media print { @page { margin: 16mm; } body { display: block; background: #fff; } aside, .bar, #plus, .valg, .l button { display: none !important; } main { display: block; padding: 0; } #ark { box-shadow: none; padding: 0; max-width: none; } .hd, .l { display: grid; grid-template-columns: 1fr 60px 60px 90px 120px; } .l input[data-l="tekst"] { grid-column: auto; } .top { grid-template-columns: 1.5fr 1fr; } }
`,
      "icon.svg": ICON('<path d="M18 12h20l10 10v30H18z" fill="#fff"/><path d="M24 30h18M24 38h18M24 46h10" stroke="#24513f" stroke-width="3"/>', "#24513f"),
    }),
  },
  tavle: {
    name: "Opgavetavle", sub: "Træk kort mellem kolonner", icon: "check", kind: "program",
    files: () => ({
      "index.html": `${HEAD("Tavlen", "En opgavetavle, hvor kortene trækkes fra kolonne til kolonne.", "#e9edf2").replace(", user-scalable=no", "")}
<body>
  <header><h1 contenteditable="true" spellcheck="false" id="navn">Tavlen</h1><input id="q" type="search" placeholder="Søg i kort" aria-label="Søg i kort"><button id="kol" type="button">Ny kolonne</button></header>
  <main id="tavle"></main>
  <dialog id="d"><form method="dialog"><label>Opgave<textarea name="t" rows="2" required></textarea></label><label>Noter<textarea name="n" rows="4"></textarea></label><div class="to"><label>Hvem<input name="h" list="folk"></label><label>Senest<input name="s" type="date"></label></div><datalist id="folk"></datalist><fieldset><legend>Farve</legend><div id="farver"></div></fieldset><div class="ned"><button value="slet" class="slet" formnovalidate>Slet</button><button value="luk" formnovalidate>Annullér</button><button value="gem" class="hoved">Gem</button></div></form></dialog>
  <script type="module" src="app.js"></script>
</body>
</html>
`,
      "app.js": `const KEY = "tavle.v1", $ = (s) => document.querySelector(s), FARVER = ["#ffffff", "#ffe08a", "#b8ecc9", "#bfe0ff", "#ffc9c2", "#dccbff"];
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]), uid = () => Math.random().toString(36).slice(2, 9);
let db = JSON.parse(localStorage.getItem(KEY) || "null") || { navn: "Tavlen", kol: [{ id: uid(), navn: "Skal laves", kort: [{ id: uid(), t: "Hold fingeren på et kort, og træk det", f: 1 }, { id: uid(), t: "Tryk på et kort for at rette det", f: 3 }] }, { id: uid(), navn: "I gang", kort: [] }, { id: uid(), navn: "Færdig", kort: [] }] };
const save = () => localStorage.setItem(KEY, JSON.stringify(db)), calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
const find = (id) => { for (const k of db.kol) { const i = k.kort.findIndex((c) => c.id === id); if (i >= 0) return { k, i, c: k.kort[i] }; } };

/** Tegner tavlen. Kort, der flyttede sig, glider på plads. */
function draw() {
  const old = new Map([...document.querySelectorAll("[data-kort]")].map((e) => [e.dataset.kort, e.getBoundingClientRect()])), q = $("#q").value.toLowerCase(), i = new Date().toISOString().slice(0, 10);
  $("#tavle").innerHTML = db.kol.map((k) => \`<section data-kol="\${k.id}"><div class="hd"><h2 contenteditable="true" spellcheck="false">\${esc(k.navn)}</h2><span>\${k.kort.length}</span>\${k.kort.length ? "" : '<button data-xkol aria-label="Fjern kolonnen">×</button>'}</div><div class="kort">\${k.kort.filter((c) => !q || (c.t + c.n + c.h).toLowerCase().includes(q)).map((c) => \`<article data-kort="\${c.id}" tabindex="0" style="background:\${FARVER[c.f || 0]}"><p>\${esc(c.t)}</p>\${c.h || c.s ? \`<footer>\${c.h ? \`<b>\${esc(c.h)}</b>\` : ""}\${c.s ? \`<time class="\${c.s < i ? "sen" : ""}">\${new Date(c.s).toLocaleDateString("da-DK", { day: "numeric", month: "short" })}</time>\` : ""}</footer>\` : ""}</article>\`).join("")}</div><button data-ny type="button">Tilføj kort</button></section>\`).join("");
  if (!calm) document.querySelectorAll("[data-kort]").forEach((e) => { const o = old.get(e.dataset.kort), r = e.getBoundingClientRect(); if (o && (o.x !== r.x || o.y !== r.y)) e.animate([{ transform: \`translate(\${o.x - r.x}px,\${o.y - r.y}px)\` }, { transform: "none" }], { duration: 320, easing: "cubic-bezier(.2,1.2,.4,1)" }); });
  $("#folk").innerHTML = [...new Set(db.kol.flatMap((k) => k.kort.map((c) => c.h)).filter(Boolean))].map((h) => \`<option value="\${esc(h)}">\`).join(""); save();
}
function edit(id) {
  const { k, i, c } = find(id), d = $("#d"), f = d.querySelector("form"); f.t.value = c.t; f.n.value = c.n || ""; f.h.value = c.h || ""; f.s.value = c.s || "";
  $("#farver").innerHTML = FARVER.map((x, n) => \`<label><input type="radio" name="f" value="\${n}" \${n === (c.f || 0) ? "checked" : ""}><span style="background:\${x}"></span></label>\`).join("");
  d.returnValue = "luk"; d.onclose = () => { if (d.returnValue === "gem") Object.assign(c, { t: f.t.value.trim() || c.t, n: f.n.value.trim(), h: f.h.value.trim(), s: f.s.value, f: +f.f.value }); if (d.returnValue === "slet" || !c.t) k.kort.splice(k.kort.indexOf(c), 1); draw(); }; d.showModal(); if (!c.t) f.t.focus();
}
$("#tavle").addEventListener("click", (e) => { const s = e.target.closest("[data-kol]"), k = db.kol.find((x) => x.id === s?.dataset.kol); if (e.target.closest("[data-ny]")) { const c = { id: uid(), t: "", f: 0 }; k.kort.push(c); draw(); edit(c.id); } if (e.target.closest("[data-xkol]")) { db.kol.splice(db.kol.indexOf(k), 1); draw(); } });
$("#tavle").addEventListener("focusout", (e) => { if (e.target.tagName === "H2") { db.kol.find((x) => x.id === e.target.closest("[data-kol]").dataset.kol).navn = e.target.textContent.trim() || "Kolonne"; save(); } });
$("#tavle").addEventListener("keydown", (e) => { const a = e.target.closest?.("[data-kort]"); if (e.target.tagName === "H2" && e.key === "Enter") { e.preventDefault(); e.target.blur(); } if (!a) return; if (e.key === "Enter") edit(a.dataset.kort); const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (d) { const { k, i, c } = find(a.dataset.kort), t = db.kol[db.kol.indexOf(k) + d]; if (t) { k.kort.splice(i, 1); t.kort.push(c); draw(); document.querySelector(\`[data-kort="\${c.id}"]\`).focus(); } } });
$("#navn").textContent = db.navn; $("#navn").onblur = () => { db.navn = $("#navn").textContent.trim() || "Tavlen"; save(); }; $("#q").oninput = draw; $("#kol").onclick = () => { db.kol.push({ id: uid(), navn: "Ny kolonne", kort: [] }); draw(); };

// Træk med mus eller finger (hold et øjeblik på telefon, så man stadig kan rulle)
let g = null;
$("#tavle").addEventListener("pointerdown", (e) => { const a = e.target.closest("[data-kort]"); if (!a || e.button) return; g = { a, id: a.dataset.kort, x: e.clientX, y: e.clientY, p: e.pointerId, touch: e.pointerType === "touch" }; if (g.touch) g.t = setTimeout(lift, 220); });
function lift() { if (!g || g.f) return; const r = g.a.getBoundingClientRect(); g.dx = g.x - r.x; g.dy = g.y - r.y; g.f = g.a.cloneNode(true); g.f.className = "fly"; g.f.style.cssText += \`;width:\${r.width}px;left:\${r.x}px;top:\${r.y}px\`; document.body.append(g.f); g.a.classList.add("skygge"); navigator.vibrate?.(12); }
addEventListener("pointermove", (e) => {
  if (!g) return; const far = Math.hypot(e.clientX - g.x, e.clientY - g.y); if (!g.f) { if (g.touch) { if (far > 9) { clearTimeout(g.t); g = null; } return; } if (far < 6) return; lift(); }
  g.f.style.left = e.clientX - g.dx + "px"; g.f.style.top = e.clientY - g.dy + "px"; const s = document.elementFromPoint(e.clientX, e.clientY)?.closest("[data-kol]");
  const m = $("#tavle"), b = m.getBoundingClientRect(); if (e.clientX > b.right - 44) m.scrollLeft += 14; if (e.clientX < b.left + 44) m.scrollLeft -= 14;
  if (s) { const l = s.querySelector(".kort"), n = [...l.children].find((c) => c !== g.a && e.clientY < c.getBoundingClientRect().y + c.offsetHeight / 2); if (n) l.insertBefore(g.a, n); else l.append(g.a); }
});
document.addEventListener("touchmove", (e) => { if (g?.f) e.preventDefault(); }, { passive: false });
function drop(ok) { if (!g) return; clearTimeout(g.t); const { a, id, f } = g; g = null; if (!f) { if (ok) edit(id); return; } f.remove(); const { k, i, c } = find(id), to = db.kol.find((x) => x.id === a.closest("[data-kol]").dataset.kol), next = a.nextElementSibling?.dataset.kort; k.kort.splice(i, 1); const at = next ? to.kort.findIndex((x) => x.id === next) : to.kort.length; to.kort.splice(at < 0 ? to.kort.length : at, 0, c); draw(); }
addEventListener("pointerup", () => drop(true)); addEventListener("pointercancel", () => drop(false));
draw();
`,
      "style.css": `:root { --bg: #e9edf2; --card: #ffffff; --soft: #dbe2ea; --ink: #18212c; --muted: #56636f; --line: #c5d0db; --brand: #1f4e8c; --hot: #ffb545; --r: 14px; }
* { box-sizing: border-box; } body { margin: 0; height: 100dvh; display: grid; grid-template-rows: auto 1fr; background: var(--bg); color: var(--ink); font: 16px/1.45 "Avenir Next", Avenir, "Segoe UI", system-ui, sans-serif; } button, input, textarea { font: inherit; color: inherit; } button { min-height: 44px; padding: 0 16px; border: 0; border-radius: var(--r); background: var(--card); font-weight: 600; cursor: pointer; } :focus-visible { outline: 3px solid var(--brand); outline-offset: 2px; }
header { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; padding: calc(16px + env(safe-area-inset-top)) 20px 12px; } h1 { margin: 0 auto 0 0; font-size: 34px; letter-spacing: -.03em; } #q { min-height: 44px; border: 0; border-radius: var(--r); padding: 0 14px; background: var(--card); min-width: 0; }
main { display: flex; gap: 14px; overflow-x: auto; padding: 6px 20px 24px; align-items: flex-start; } section { flex: 0 0 min(320px, 84vw); max-height: 100%; display: flex; flex-direction: column; background: var(--soft); border-radius: 20px; padding: 12px; } .hd { display: flex; align-items: center; gap: 8px; padding: 4px 6px 10px; } h2 { margin: 0; font-size: 18px; flex: 1; } .hd span { color: var(--muted); font-variant-numeric: tabular-nums; } .hd button { min-height: 32px; padding: 0 10px; background: none; }
.kort { overflow-y: auto; display: grid; gap: 8px; min-height: 60px; align-content: start; padding: 2px; } article { border-radius: var(--r); padding: 14px; cursor: grab; color: #18212c; box-shadow: 0 1px 2px rgba(20,35,55,.14); -webkit-touch-callout: none; user-select: none; -webkit-user-select: none; } article p { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; } article footer { display: flex; justify-content: space-between; margin-top: 10px; font-size: 14px; color: #3f4a56; } .sen { color: #b3261e; font-weight: 700; } .skygge { opacity: .3; } .fly { position: fixed; z-index: 9; pointer-events: none; rotate: 3deg; scale: 1.03; box-shadow: 0 24px 50px rgba(20,35,55,.32); } [data-ny] { margin-top: 8px; background: transparent; color: var(--muted); } [data-ny]:hover { background: var(--card); }
dialog { border: 0; border-radius: 24px; padding: 24px; width: min(480px, 100% - 24px); background: var(--card); color: var(--ink); } dialog::backdrop { background: rgba(20,30,45,.5); } dialog[open] { animation: op .3s cubic-bezier(.16,1,.3,1); } @keyframes op { from { transform: translateY(30px); opacity: 0; } } form, label { display: grid; gap: 6px; } form { gap: 16px; } label, legend { color: var(--muted); font-size: 15px; } dialog textarea, dialog input:not([type=radio]) { width: 100%; min-height: 46px; padding: 10px 12px; border: 1px solid var(--line); border-radius: 12px; background: transparent; color: var(--ink); font-size: 16px; } .to { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; } fieldset { border: 0; padding: 0; margin: 0; } #farver { display: flex; gap: 10px; margin-top: 8px; } #farver input { position: absolute; opacity: 0; } #farver span { display: block; width: 40px; height: 40px; border-radius: 12px; border: 1px solid var(--line); } #farver :checked + span { outline: 3px solid var(--brand); outline-offset: 2px; }
.ned { display: flex; gap: 8px; justify-content: flex-end; } .ned button { background: var(--soft); } .ned .slet { margin-right: auto; background: none; color: #b3261e; } .ned .hoved { background: var(--brand); color: #fff; } @media (prefers-reduced-motion: reduce) { dialog[open] { animation: none; } }
`,
      "icon.svg": ICON('<rect x="11" y="14" width="12" height="36" rx="4" fill="#fff"/><rect x="26" y="14" width="12" height="24" rx="4" fill="#ffb545"/><rect x="41" y="14" width="12" height="16" rx="4" fill="#b8ecc9"/>', "#1f4e8c"),
    }),
  },
  ...moreGames({ HTML: GAME_HTML, CSS: GAME_CSS, ENGINE, ICON }),
  ...morePrograms({ HEAD, ICON }),
};

export const KINDS = { side: { label: "Hjemmeside", ex: "Fx: Vi gør rent i Viborg og omegn, både hos private og firmaer" }, app: { label: "App", ex: "Fx: En app, hvor jeg kan holde styr på mine kørsler" }, spil: { label: "Spil", ex: "Fx: Et spil, hvor en gravemaskine samler sten" }, program: { label: "Program", ex: "Fx: Et program, der regner ud, hvor meget maling jeg skal bruge" } };
/** Bedste udgangspunkt for en idé – det er lettere at lave noget godt om end at starte fra en tom side. */
export function startFor(kind, idea = "") {
  const t = idea.toLowerCase();
  if (kind === "spil") return /quiz|sp[øo]rgsm|gæt|paratviden/.test(t) ? "quiz" : /vendespil|huske|memory|to ens|par\b/.test(t) ? "vendespil" : /rum(skib|v[æa]sen|met)|space|skyd|stjerne|fjende/.test(t) ? "rumskib" : /platform|bane|grav|hoppe/.test(t) ? "platform" : /bold|sten|mur|plade|bryd/.test(t) ? "murbryder" : /3d|l[øo]b|bil|k[øo]r|flyv|ræs|race|hop/.test(t) ? "loeb3d" : "spil";
  if (kind === "program") return /timese|timer|arbejdstid|stopur|m[øo]detid/.test(t) ? "timer" : /kunde|kontakt|kartotek|crm|medlem/.test(t) && !/tilbud|faktura/.test(t) ? "kunder" : /maling|flise|beton|gips|br[æa]d|materiale|terrasse/.test(t) ? "materialer" : /tilbud|faktura|pris|regning|beregn/.test(t) ? "tilbud" : /opgave|tavle|plan|projekt|todo|huskeliste/.test(t) ? "tavle" : /graf|n[øo]gletal|overblik|statistik/.test(t) ? "dashboard" : "tom";
  if (kind === "app") return /budget|penge|udgift|forbrug|[øo]konomi/.test(t) ? "budget" : /timer|tid/.test(t) ? "pwa" : /shop|k[øo]b|kurv/.test(t) ? "shop" : "mobilapp";
  return "tom";
}
/** Ekstra vejledning til AI-udvikleren efter type (kort – koster tokens). */
export const KIND_GUIDE = {
  spil: "Det er et SPIL. Behold engine.js (lyd med beep, loop med dt, ui med score/rekord) og byg spillet i game.js. Krav: virker med finger OG tastatur, svarer med det samme (lyd, partikler, rystelse), bliver gradvist sværere, og kan startes igen. Regn altid med dt, aldrig faste skridt pr. billede. Egne figurer og navne – aldrig kendte spilfigurer.",
  program: "Det er et PROGRAM til daglig brug. Krav: al udregning i små funktioner ét sted, data gemmes i localStorage med det samme, tomme tilstande forklarer næste skridt, tal i dansk format (1.234,50), virker på telefon og computer, og kan printes, hvis det giver mening.",
  app: "Det er en MOBILAPP. Krav: bundmenu, store trykflader, lyst og mørkt tema, bløde overgange, data i localStorage, manifest.webmanifest og sw.js, så den kan installeres.",
};
