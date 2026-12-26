// Webstudie – flere spil som udgangspunkt (bruger spilmotoren fra web-play.js). Egne figurer og navne. Kilderne er String.raw: ingen
// skabelonstrenge indeni, så koden, brugeren ser, er præcis den, der står her.
export const moreGames = ({ HTML, CSS, ENGINE, ICON }) => ({
  rumskib: {
    name: "Rumskib", sub: "Skyd dig gennem bølger og en boss", icon: "bolt", kind: "spil",
    files: () => ({
      "index.html": HTML("Stjernevagt", "Et rumspil: undgå skuddene, saml forstærkninger, og slå bossen.", "Før fingeren rundt. Skibet skyder selv. Hver femte bølge kommer der en stor.", "#07131f"),
      "engine.js": ENGINE,
      "game.js": String.raw`import { beep, buzz, calm, loop, ui } from './engine.js';

// ---- Skru på spillet her ----
const LIV = 3, SKUD_PR_SEK = 6, FJENDE_FART = 70, BOSS_HVER = 5;
const FARVE = { skib: "#ffe8a3", skud: "#ffd23f", fjende: ["#ff6b57", "#4fd1c5", "#c58bff"], boss: "#ff4d8d", liv: "#7dff9b" };

const cv = document.getElementById("game"), x = cv.getContext("2d");
let W, H, D, L, stars = [], ship, shots = [], foes = [], fire = [], gifts = [], bits = [], wave = 0, points = 0, cool = 0, power = 0, shake = 0, pause = 0;
function size() {
  const d = Math.min(2, devicePixelRatio || 1); W = innerWidth; H = innerHeight; cv.width = W * d; cv.height = H * d; x.setTransform(d, 0, 0, d, 0, 0);
  D = Math.min(W, 640); L = (W - D) / 2; stars = Array.from({ length: 90 }, () => ({ x: Math.random() * W, y: Math.random() * H, z: .3 + Math.random() }));
}
addEventListener("resize", size); size();
const reset = () => { ship = { x: D / 2, y: H * .8, tx: D / 2, ty: H * .8, liv: LIV, safe: 1.5 }; shots = []; foes = []; fire = []; gifts = []; bits = []; wave = points = power = 0; pause = .6; };
reset(); const game = ui({ start: reset });

const clampShip = () => { ship.tx = Math.max(24, Math.min(D - 24, ship.tx)); ship.ty = Math.max(H * .3, Math.min(H - 40, ship.ty)); };
let grab = null;
addEventListener("pointerdown", (e) => { grab = { x: e.clientX, y: e.clientY, sx: ship.tx, sy: ship.ty }; });
addEventListener("pointermove", (e) => { if (e.pointerType === "mouse" && !grab) { ship.tx = e.clientX - L; ship.ty = e.clientY; } else if (grab) { ship.tx = grab.sx + (e.clientX - grab.x) * 1.25; ship.ty = grab.sy + (e.clientY - grab.y) * 1.25; } clampShip(); });
addEventListener("pointerup", () => { grab = null; }); addEventListener("pointercancel", () => { grab = null; });
const keys = new Set(); addEventListener("keydown", (e) => keys.add(e.key)); addEventListener("keyup", (e) => keys.delete(e.key));

function nextWave() {
  wave++; beep(330, .3, "triangle", 660);
  if (wave % BOSS_HVER === 0) { const hp = 40 + wave * 6; foes.push({ boss: true, x: D / 2, y: -90, hp, max: hp, r: 58, t: 0, c: FARVE.boss }); return; }
  const n = Math.min(5, 3 + Math.floor(wave / 2)), rows = Math.min(4, 1 + Math.ceil(wave / 2)), gap = D / (n + 1), form = wave % 3;
  for (let r = 0; r < rows; r++) for (let i = 0; i < n; i++) foes.push({ x0: gap * (i + 1), x: 0, y: -50 - r * 62 - (form === 1 ? Math.abs(i - (n - 1) / 2) * 34 : 0), hp: 1 + Math.floor(wave / 4), r: 19, t: i * .5 + r, c: FARVE.fjende[r % 3], form });
}
function pop(px, py, c, n) { for (let i = 0; i < (calm ? 3 : n); i++) { const a = Math.random() * 6.28, v = 60 + Math.random() * 260; bits.push({ x: px, y: py, vx: Math.cos(a) * v, vy: Math.sin(a) * v, t: .6, c }); } }
function hurt() {
  if (ship.safe > 0) return; ship.liv--; ship.safe = 2; power = 0; shake = 14; buzz(80); pop(ship.x, ship.y, FARVE.skib, 26); beep(200, .4, "sawtooth", 50);
  if (ship.liv <= 0) game.over(points);
}

loop((dt, t) => {
  const on = game.playing();
  for (const s of stars) { s.y += s.z * (on ? 120 : 40) * dt; if (s.y > H) { s.y = 0; s.x = Math.random() * W; } }
  if (on) {
    const kx = (keys.has("ArrowRight") ? 1 : 0) - (keys.has("ArrowLeft") ? 1 : 0), ky = (keys.has("ArrowDown") ? 1 : 0) - (keys.has("ArrowUp") ? 1 : 0);
    ship.tx += kx * 520 * dt; ship.ty += ky * 520 * dt; clampShip();
    ship.x += (ship.tx - ship.x) * Math.min(1, dt * 16); ship.y += (ship.ty - ship.y) * Math.min(1, dt * 16); ship.safe -= dt; power = Math.max(0, power - dt); cool -= dt;
    if (cool <= 0) { cool = 1 / SKUD_PR_SEK; for (const a of power ? [-.16, 0, .16] : [0]) shots.push({ x: ship.x, y: ship.y - 24, vx: a * 620, vy: -720 }); beep(760, .05, "square", 420, .025); }
    if (!foes.length) { pause -= dt; if (pause <= 0) { nextWave(); pause = 1; } }
  }
  for (const f of foes) {
    f.t += dt; f.hit = Math.max(0, (f.hit || 0) - dt);
    if (f.boss) { f.y += (130 - f.y) * dt * .9; f.x = D / 2 + Math.sin(f.t * .8) * (D / 2 - 76); if (on && f.y > 60 && (f.w = (f.w || 0) - dt) <= 0) { f.w = 1.25; for (let i = -2; i <= 2; i++) fire.push({ x: f.x, y: f.y + 50, vx: i * 62, vy: 210 }); beep(150, .15, "sawtooth", 90, .06); } }
    else { f.y += (FJENDE_FART + wave * 4) * dt * (f.y < 40 ? 2.2 : 1); f.x = f.x0 + Math.sin(f.t * 1.7) * (f.form === 2 ? 46 : 18); if (on && f.y > 0 && Math.random() < dt * (.06 + wave * .008)) { const a = Math.atan2(ship.y - f.y, ship.x - f.x); fire.push({ x: f.x, y: f.y, vx: Math.cos(a) * 190, vy: Math.sin(a) * 190 }); } if (f.y > H + 40) f.y = -60; }
    if (on && Math.hypot(f.x - ship.x, f.y - ship.y) < f.r + 15) hurt();
  }
  for (const s of shots) {
    s.x += s.vx * dt; s.y += s.vy * dt; const f = foes.find((q) => q.hp > 0 && Math.hypot(q.x - s.x, q.y - s.y) < q.r + 6); if (!f) continue;
    s.y = -99; f.hp--; f.hit = .07;
    if (f.hp <= 0) { points += f.boss ? 250 : 10; game.score(points); pop(f.x, f.y, f.c, f.boss ? 80 : 16); beep(f.boss ? 120 : 300, f.boss ? .7 : .16, "sawtooth", 50, .09); shake = f.boss ? 18 : 4; if (f.boss || Math.random() < .09) gifts.push({ x: f.x, y: f.y, liv: f.boss || Math.random() < .3 }); }
  }
  if (on) for (const s of fire) if (Math.hypot(s.x - ship.x, s.y - ship.y) < 16) { s.y = H + 99; hurt(); }
  for (const s of fire) { s.x += s.vx * dt; s.y += s.vy * dt; }
  gifts = gifts.filter((g) => { g.y += 130 * dt; if (on && Math.hypot(g.x - ship.x, g.y - ship.y) < 38) { if (g.liv) ship.liv = Math.min(5, ship.liv + 1); else power = 9; beep(520, .3, "sine", 1040); pop(g.x, g.y, FARVE.liv, 14); return false; } return g.y < H + 30; });
  foes = foes.filter((f) => f.hp > 0); shots = shots.filter((s) => s.y > -20); fire = fire.filter((s) => s.y < H + 20 && s.x > -20 && s.x < D + 20);
  bits = bits.filter((p) => { p.t -= dt; p.x += p.vx * dt; p.y += p.vy * dt; return p.t > 0; }); shake *= Math.exp(-dt * 9);

  // Tegn
  x.fillStyle = "#07131f"; x.fillRect(0, 0, W, H); for (const s of stars) { x.globalAlpha = .25 + s.z * .4; x.fillStyle = "#cfe6ff"; x.fillRect(s.x, s.y, 2, 2 + s.z * 5); } x.globalAlpha = 1;
  x.save(); x.translate(L + (calm ? 0 : (Math.random() - .5) * shake), calm ? 0 : (Math.random() - .5) * shake);
  const poly = (px, py, k, pts, c) => { x.fillStyle = c; x.beginPath(); pts.forEach(([a, b], i) => x[i ? "lineTo" : "moveTo"](px + a * k, py + b * k)); x.closePath(); x.fill(); };
  for (const s of shots) { x.fillStyle = FARVE.skud; x.beginPath(); x.roundRect(s.x - 2.5, s.y - 10, 5, 18, 3); x.fill(); }
  for (const s of fire) { x.fillStyle = "#ff8f7a"; x.beginPath(); x.arc(s.x, s.y, 6, 0, 7); x.fill(); x.fillStyle = "#fff"; x.beginPath(); x.arc(s.x, s.y, 2.5, 0, 7); x.fill(); }
  for (const f of foes) {
    const c = f.hit ? "#ffffff" : f.c, k = f.r;
    poly(f.x, f.y, k, [[0, 1], [.55, .2], [1, .55], [.85, -.5], [.3, -.75], [-.3, -.75], [-.85, -.5], [-1, .55], [-.55, .2]], c); x.fillStyle = "#07131f"; for (const q of [-.3, .3]) { x.beginPath(); x.arc(f.x + q * k, f.y - .2 * k, .13 * k, 0, 7); x.fill(); }
    if (f.boss) { x.fillStyle = "rgba(255,255,255,.2)"; x.fillRect(f.x - 60, f.y - 74, 120, 7); x.fillStyle = f.c; x.fillRect(f.x - 60, f.y - 74, 120 * f.hp / f.max, 7); }
  }
  for (const g of gifts) { x.fillStyle = g.liv ? FARVE.liv : FARVE.skud; x.beginPath(); x.arc(g.x, g.y, 15 + Math.sin(t * 7) * 2, 0, 7); x.fill(); x.fillStyle = "#07131f"; if (g.liv) { x.fillRect(g.x - 7, g.y - 2, 14, 4); x.fillRect(g.x - 2, g.y - 7, 4, 14); } else for (const q of [-6, 0, 6]) x.fillRect(g.x + q - 1.5, g.y - 6, 3, 12); }
  if (ship.liv > 0 && (ship.safe <= 0 || Math.floor(t * 12) % 2)) { poly(ship.x, ship.y, 22, [[-.35, .7], [0, 1.1 + Math.random() * .7], [.35, .7]], "#ff8a3d"); poly(ship.x, ship.y, 22, [[0, -1.2], [.4, 0], [1, .8], [.3, .6], [-.3, .6], [-1, .8], [-.4, 0]], power ? "#ffffff" : FARVE.skib); x.fillStyle = "#1f6f8b"; x.beginPath(); x.ellipse(ship.x, ship.y - 5, 4, 8, 0, 0, 7); x.fill(); }
  for (const p of bits) { x.globalAlpha = Math.min(1, p.t * 2); x.fillStyle = p.c; x.fillRect(p.x - 3, p.y - 3, 6, 6); } x.globalAlpha = 1; x.restore();
  if (on) { x.font = "700 16px system-ui"; x.fillStyle = "#cfe6ff"; x.fillText("Bølge " + Math.max(1, wave), 18, 34); for (let i = 0; i < ship.liv; i++) { x.fillStyle = FARVE.liv; x.beginPath(); x.arc(25 + i * 20, 54, 6, 0, 7); x.fill(); } }
});
`,
      "style.css": CSS("--bg: #07131f; --ink: #eaf4ff; --brand: #ffd23f;"),
      "icon.svg": ICON('<path d="M32 8 40 32 54 50 39 45H25L10 50 24 32z" fill="#ffd23f"/>', "#07131f"),
    }),
  },

  platform: {
    name: "Platformspil", sub: "Hop gennem baner, du selv kan tegne", icon: "layers", kind: "spil",
    files: () => ({
      "index.html": HTML("Grubegraver", "Et platformspil med baner, du selv kan tegne i baner.js.", "Løb og hop. Saml alle krystallerne, og find lågen.", "#ffe3c2").replace('<script type="module"', '<div id="knapper"><button data-k="v" type="button" aria-label="Til venstre">‹</button><button data-k="h" type="button" aria-label="Til højre">›</button><button data-k="op" type="button" aria-label="Hop">Hop</button></div>\n  <script type="module"'),
      "engine.js": ENGINE,
      "baner.js": String.raw`// Tegn dine egne baner. Hvert tegn er et felt:
//   #  jord        =  bro (kan hoppes op igennem)      S  start        L  låge (åbner, når alle krystaller er samlet)
//   o  krystal     ^  pigge                            m  bille, der går frem og tilbage        T  fjeder
export const BANER = [
  [
    "                                                ",
    "                                                ",
    "                    o  o                        ",
    "                   =======              o       ",
    "         o                       o     ####     ",
    "       =====      o            =====            ",
    "                 ###                         L  ",
    "  S          o  ####   m   o         m      ### ",
    "###############################  ###############",
    "###############################^^###############",
  ],
  [
    "                                                    ",
    "              o                      o  o           ",
    "            =====                   ======          ",
    "                     o                          o   ",
    "       ===          ###        T            ======  ",
    "                             ####                   ",
    "  o          m        o              m              ",
    " ===   ############  ====  ###  ############      L ",
    "  S    ############        ###  ############    ####",
    "#####  ############^^^^^^^^###^^############^^^^####",
    "#####^^############################################ ",
  ],
  [
    "                                                       ",
    "                             o                         ",
    "                           =====           o           ",
    "              o      ===            ===   ####         ",
    "            =====           o                      L   ",
    "      ===             ====     ====              ##### ",
    "  o                                    m    o          ",
    " ====    T    m    o      m      o  ##########         ",
    "  S    ######################   ##############  T      ",
    "#####^^######################^^^##############^^###### ",
  ],
];
`,
      "game.js": String.raw`import { beep, buzz, calm, loop, ui } from './engine.js';
import { BANER } from './baner.js';

// ---- Skru på spillet her ----
const LØB = 7.4, HOP = 17, TYNGDE = 44, FJEDER = 23;   // felter pr. sekund

const cv = document.getElementById("game"), x = cv.getContext("2d");
let W, H, F, map, p, gems, bugs, gate, cam = 0, bane = 0, points = 0, bits = [], win = 0, time = 0;
function size() { const d = Math.min(2, devicePixelRatio || 1); W = innerWidth; H = innerHeight; cv.width = W * d; cv.height = H * d; x.setTransform(d, 0, 0, d, 0, 0); F = Math.max(34, Math.min(64, H / 13)); }
addEventListener("resize", size); size();
const at = (a, b) => map[b]?.[a] ?? " ", solid = (a, b) => at(Math.floor(a), Math.floor(b)) === "#";
function load(n) {
  bane = n; map = BANER[n % BANER.length].map((r) => [...r]); gems = []; bugs = []; win = 0;
  map.forEach((r, b) => r.forEach((c, a) => { if (c === "o") gems.push({ x: a + .5, y: b + .5 }); if (c === "m") bugs.push({ x: a + .5, y: b + 1, d: -1 }); if (c === "L") gate = { x: a + .5, y: b + 1 }; if (c === "S") p = { x: a + .5, y: b + 1, vx: 0, vy: 0, sx: a + .5, sy: b + 1, coyote: 0, want: 0, face: 1, squash: 0 }; }));
  cam = p.x;
}
load(0); const game = ui({ start() { points = 0; time = 0; liv = 3; load(0); } }); let liv = 3;
const held = new Set(), wantJump = () => { p.want = .12; };
addEventListener("keydown", (e) => { if (e.repeat) return; if (e.key === "ArrowLeft" || e.key === "a") held.add("v"); if (e.key === "ArrowRight" || e.key === "d") held.add("h"); if (e.key === " " || e.key === "ArrowUp" || e.key === "w") { held.add("op"); wantJump(); } });
addEventListener("keyup", (e) => { if (e.key === "ArrowLeft" || e.key === "a") held.delete("v"); if (e.key === "ArrowRight" || e.key === "d") held.delete("h"); if (e.key === " " || e.key === "ArrowUp" || e.key === "w") held.delete("op"); });
for (const b of document.querySelectorAll("[data-k]")) { const k = b.dataset.k, off = () => held.delete(k); b.addEventListener("pointerdown", (e) => { e.preventDefault(); b.setPointerCapture(e.pointerId); held.add(k); if (k === "op") wantJump(); }); b.addEventListener("pointerup", off); b.addEventListener("pointercancel", off); }
function pop(a, b, c, n = 12) { for (let i = 0; i < (calm ? 3 : n); i++) bits.push({ x: a, y: b, vx: (Math.random() - .5) * 9, vy: -Math.random() * 8, t: .6, c }); }
function die() { pop(p.x, p.y - .5, "#c8452d", 24); buzz(70); beep(260, .35, "sawtooth", 60); if (--liv <= 0) return game.over(points); Object.assign(p, { x: p.sx, y: p.sy, vx: 0, vy: 0 }); }

function move(dt) {
  const dir = (held.has("h") ? 1 : 0) - (held.has("v") ? 1 : 0); p.vx += (dir * LØB - p.vx) * Math.min(1, dt * 14); if (dir) p.face = dir;
  p.coyote -= dt; p.want -= dt; p.squash *= Math.exp(-dt * 12);
  if (p.want > 0 && p.coyote > 0) { p.vy = -HOP; p.want = p.coyote = 0; p.squash = -.25; beep(300, .14, "sine", 620); }
  p.vy = Math.min(24, p.vy + TYNGDE * dt * (p.vy < 0 && !held.has("op") ? 2 : 1));
  const w = .32, h = .82; let nx = p.x + p.vx * dt; const s = Math.sign(p.vx);
  if (s && [.05, h / 2, h].some((q) => solid(nx + s * w, p.y - q))) { nx = s > 0 ? Math.floor(nx + w) - w - .001 : Math.floor(nx - w) + 1 + w + .001; p.vx = 0; } p.x = Math.max(w, Math.min(map[0].length - w, nx));
  const ny = p.y + p.vy * dt, feet = [p.x - w + .04, p.x + w - .04];
  if (p.vy >= 0) {
    const land = feet.some((a) => solid(a, ny) || (at(Math.floor(a), Math.floor(ny)) === "=" && p.y <= Math.floor(ny) + .02));
    if (land) { if (p.vy > 9) p.squash = .25; p.y = Math.floor(ny); p.vy = 0; p.coyote = .09; } else p.y = ny;
    if (at(Math.floor(p.x), Math.floor(p.y - .1)) === "T" ) { p.vy = -FJEDER; p.coyote = 0; p.squash = -.4; beep(220, .3, "triangle", 900); }
  } else if (feet.some((a) => solid(a, ny - h))) { p.y = Math.floor(ny - h) + 1 + h; p.vy = 0; } else p.y = ny;
  if (p.y > map.length + 1 || at(Math.floor(p.x), Math.floor(p.y - .15)) === "^") die();
}

loop((dt, t) => {
  const on = game.playing();
  if (on && !win) {
    time += dt; for (let i = 0; i < 2; i++) move(dt / 2);
    gems = gems.filter((g) => { if (Math.hypot(g.x - p.x, g.y - p.y + .45) > .7) return true; points += 10; game.score(points); pop(g.x, g.y, "#1c8f86"); beep(700, .12, "triangle", 1300); return false; });
    for (const b of bugs) { b.x += b.d * 1.8 * dt; if (solid(b.x + b.d * .4, b.y - .3) || !"#=".includes(at(Math.floor(b.x + b.d * .4), Math.floor(b.y + .1)))) b.d *= -1; if (!b.dead && Math.abs(b.x - p.x) < .62 && Math.abs(b.y - p.y) < .72) { if (p.vy > 1 && p.y < b.y - .1) { b.dead = true; p.vy = -HOP * .7; points += 20; game.score(points); pop(b.x, b.y - .3, "#6a3fa0"); beep(200, .15, "square", 90); } else { die(); break; } } } bugs = bugs.filter((b) => !b.dead);
    if (!gems.length && Math.hypot(gate.x - p.x, gate.y - p.y) < .8) { win = 1.1; points += 50; game.score(points); beep(440, .6, "triangle", 1320); pop(gate.x, gate.y - 1, "#f2a33a", 40); }
  } else if (win) { win -= dt; if (win <= 0) { if (bane + 1 < BANER.length) load(bane + 1); else { win = 0; points += Math.max(0, 200 - Math.floor(time)); game.over(points); load(0); } } }
  bits = bits.filter((b) => { b.t -= dt; b.vy += 22 * dt; b.x += b.vx * dt; b.y += b.vy * dt; return b.t > 0; });

  // Tegn
  const rows = map.length, wide = map[0].length, half = W / F / 2; cam += (Math.max(Math.min(half, wide / 2), Math.min(Math.max(wide - half, wide / 2), p.x + p.face * 1.2)) - cam) * Math.min(1, dt * 5);
  const ox = W / 2 - cam * F, oy = H - rows * F - Math.max(0, Math.min(110, H - rows * F - 60));
  x.fillStyle = "#ffe3c2"; x.fillRect(0, 0, W, H); [["#ffd09e", .2, .5], ["#f7b685", .4, .36]].forEach(([c, k, q]) => { x.fillStyle = c; x.beginPath(); x.moveTo(0, H); for (let a = 0; a <= W + 40; a += 40) x.lineTo(a, H * (1 - q) + Math.sin((a + cam * F * k) / 130) * 38 + Math.sin((a + cam * F * k) / 57) * 14); x.lineTo(W, H); x.fill(); });
  x.save(); x.translate(ox, oy);
  map.forEach((r, b) => r.forEach((c, a) => {
    if (a * F + ox < -F || a * F + ox > W) return;
    if (c === "#") { x.fillStyle = "#6b3b2a"; x.fillRect(a * F, b * F, F + 1, F + 1); if (at(a, b - 1) !== "#") { x.fillStyle = "#3d9a5f"; x.fillRect(a * F, b * F, F + 1, F * .24); } else if ((a * 7 + b * 3) % 5 === 0) { x.fillStyle = "#7f4a35"; x.fillRect(a * F + F * .3, b * F + F * .4, F * .3, F * .2); } }
    if (c === "=") { x.fillStyle = "#a8642f"; x.fillRect(a * F, b * F, F + 1, F * .28); }
    if (c === "^") { x.fillStyle = "#4b2a4f"; for (let i = 0; i < 3; i++) { x.beginPath(); x.moveTo((a + i / 3) * F, (b + 1) * F); x.lineTo((a + i / 3 + 1 / 6) * F, (b + .35) * F); x.lineTo((a + (i + 1) / 3) * F, (b + 1) * F); x.fill(); } }
    if (c === "T") { x.fillStyle = "#4b2a4f"; x.fillRect((a + .2) * F, (b + .6) * F, F * .6, F * .4); x.fillStyle = "#e0475b"; x.fillRect((a + .1) * F, (b + .45) * F, F * .8, F * .18); }
  }));
  if (gate) { const open = !gems.length; x.fillStyle = "#4b2a4f"; x.beginPath(); x.roundRect((gate.x - .5) * F, (gate.y - 1.5) * F, F, F * 1.5, [F * .5, F * .5, 0, 0]); x.fill(); x.fillStyle = open ? "#f2a33a" : "#7b5a80"; x.beginPath(); x.roundRect((gate.x - .36) * F, (gate.y - 1.34) * F, F * .72, F * 1.34, [F * .36, F * .36, 0, 0]); x.fill(); }
  for (const g of gems) { const y = g.y + Math.sin(t * 3 + g.x) * .08, k = .3; x.fillStyle = "#1c8f86"; x.beginPath(); x.moveTo(g.x * F, (y - k) * F); x.lineTo((g.x + k * .8) * F, y * F); x.lineTo(g.x * F, (y + k) * F); x.lineTo((g.x - k * .8) * F, y * F); x.fill(); x.fillStyle = "#8be0d6"; x.beginPath(); x.moveTo(g.x * F, (y - k) * F); x.lineTo(g.x * F, y * F); x.lineTo((g.x - k * .8) * F, y * F); x.fill(); }
  for (const b of bugs) { x.fillStyle = "#6a3fa0"; x.beginPath(); x.ellipse(b.x * F, (b.y - .26) * F, F * .38, F * (.28 + Math.sin(t * 12) * .02), 0, Math.PI, 0); x.fill(); x.fillRect((b.x - .38) * F, (b.y - .28) * F, F * .76, F * .14); x.fillStyle = "#fff"; x.beginPath(); x.arc((b.x + b.d * .18) * F, (b.y - .32) * F, F * .08, 0, 7); x.fill(); }
  if (!win || win > .6) { const sq = p.squash, w = F * (.66 + sq * .3), h = F * (.84 - sq * .4), a = p.x * F, b = p.y * F, run = Math.abs(p.vx) > 1 && p.coyote > 0 ? Math.sin(t * 22) * F * .1 : 0; x.fillStyle = "#3b2417"; x.fillRect(a - w * .34, b - F * .12 + Math.min(0, run), w * .26, F * .12); x.fillRect(a + w * .08, b - F * .12 - Math.max(0, run), w * .26, F * .12); x.fillStyle = "#c8452d"; x.beginPath(); x.roundRect(a - w / 2, b - h - F * .06, w, h, F * .18); x.fill(); x.fillStyle = "#f2a33a"; x.beginPath(); x.roundRect(a - w * .58, b - h - F * .12, w * 1.16, F * .26, F * .13); x.fill(); x.fillStyle = "#fff6d8"; x.beginPath(); x.arc(a + p.face * w * .3, b - h + F * .01, F * .09, 0, 7); x.fill(); x.fillStyle = "#fff"; x.beginPath(); x.arc(a + p.face * w * .2, b - h * .62, F * .1, 0, 7); x.fill(); x.fillStyle = "#3b2417"; x.beginPath(); x.arc(a + p.face * w * .26, b - h * .62, F * .05, 0, 7); x.fill(); }
  for (const b of bits) { x.globalAlpha = Math.min(1, b.t * 2); x.fillStyle = b.c; x.fillRect(b.x * F - 3, b.y * F - 3, 7, 7); } x.globalAlpha = 1; x.restore();
  if (on) { x.font = "700 16px system-ui"; x.fillStyle = "#3b2417"; x.fillText("Bane " + (bane + 1) + " af " + BANER.length, 18, 34); for (let i = 0; i < liv; i++) { x.fillStyle = "#c8452d"; x.beginPath(); x.arc(25 + i * 20, 54, 6, 0, 7); x.fill(); } }
});
`,
      "style.css": CSS("--bg: #ffe3c2; --ink: #3b2417; --brand: #c8452d;") + `#knapper { position: fixed; inset: auto 0 calc(18px + env(safe-area-inset-bottom)); display: flex; gap: 12px; padding: 0 18px; pointer-events: none; } #knapper button { pointer-events: auto; width: 76px; height: 76px; border: 0; border-radius: 50%; background: rgba(59, 36, 23, .78); color: #fff6d8; font: inherit; font-size: 34px; touch-action: none; } #knapper button:active { background: #c8452d; } #knapper [data-k="op"] { margin-left: auto; font-size: 20px; } #menu:not([hidden]) ~ #knapper { display: none; }
@media (hover: hover) and (pointer: fine) { #knapper { display: none; } }
`,
      "icon.svg": ICON('<rect x="8" y="46" width="48" height="12" fill="#6b3b2a"/><rect x="8" y="44" width="48" height="5" fill="#3d9a5f"/><rect x="22" y="20" width="20" height="24" rx="6" fill="#c8452d"/><rect x="18" y="16" width="28" height="9" rx="4" fill="#f2a33a"/>', "#ffe3c2"),
    }),
  },

  vendespil: {
    name: "Vendespil", sub: "Find to ens. Også for de små", icon: "grid", kind: "spil",
    files: () => ({
      "index.html": HTML("To ens", "Et vendespil med figurer, som bliver sværere for hver runde.", "Vend to brikker ad gangen, og husk, hvor de ligger.", "#123f3a").replace('<canvas id="game" aria-label="To ens"></canvas>', '<main id="bord" aria-label="Brikker"></main>'),
      "engine.js": ENGINE,
      "game.js": String.raw`import { beep, buzz, calm, ui } from './engine.js';

// ---- Skru på spillet her ----
const RUNDER = [4, 6, 8, 10, 12];            // antal par i hver runde
const FARVER = ["#ff7a59", "#ffc83d", "#4fb3ff", "#ff6fae", "#8ad14f", "#b48bff"];
// Figurerne er tegnet her. Skift dem ud med dine egne: <image href="billede.webp" width="100" height="100"/> virker også.
const FIGURER = {
  hus: '<path d="M50 14 88 48H76v38H24V48H12z"/>', sol: '<circle cx="50" cy="50" r="22"/><path d="M50 6v14M50 80v14M6 50h14M80 50h14M19 19l10 10M71 71l10 10M81 19 71 29M29 71 19 81" stroke="currentColor" stroke-width="8" stroke-linecap="round"/>',
  fisk: '<path d="M10 50C26 22 58 22 72 44L92 28V72L72 56C58 78 26 78 10 50z"/>', blad: '<path d="M18 84C10 38 40 12 86 14 88 60 62 92 18 84z"/>', stjerne: '<path d="m50 8 13 28 31 4-23 21 6 31-27-15-27 15 6-31L6 40l31-4z"/>',
  bil: '<path d="M8 62V48l14-4 10-16h32l14 16 14 4v14z"/><circle cx="28" cy="66" r="11"/><circle cx="72" cy="66" r="11"/>', hjerte: '<path d="M50 88C-6 48 22 8 50 34 78 8 106 48 50 88z"/>', dråbe: '<path d="M50 8C70 38 80 50 80 64a30 30 0 0 1-60 0C20 50 30 38 50 8z"/>',
  sky: '<path d="M26 76a19 19 0 0 1 0-38 26 26 0 0 1 49-5 22 22 0 0 1 1 43z"/>', lyn: '<path d="M58 6 20 56h24l-6 38 42-54H54z"/>', måne: '<path d="M62 8a43 43 0 1 0 30 62A36 36 0 0 1 62 8z"/>', nøgle: '<path fill-rule="evenodd" d="M34 26a24 24 0 1 0 22 32h10v14h14V58h12V44H56A24 24 0 0 0 34 26zm0 16a8 8 0 1 1 0 16 8 8 0 0 1 0-16z"/>',
};
const bord = document.getElementById("bord"), score = document.getElementById("score"); let open = [], left = 0, points = 0, round = 0, busy = false, streak = 0;
const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
function deal() {
  const n = RUNDER[Math.min(round, RUNDER.length - 1)], names = shuffle(Object.keys(FIGURER)).slice(0, n); left = n; open = []; busy = false;
  bord.style.setProperty("--n", n * 2); bord.style.setProperty("--k", n <= 6 ? 3 : 4); bord.style.setProperty("--kb", n <= 4 ? 4 : n <= 8 ? 5 : 6);
  bord.innerHTML = shuffle([...names, ...names]).map((f, i) => '<button type="button" class="brik" data-f="' + f + '" aria-label="Brik ' + (i + 1) + '" style="--i:' + i + ';--c:' + FARVER[names.indexOf(f) % FARVER.length] + '"><span class="ryg"></span><span class="for"><svg viewBox="0 0 100 100" fill="currentColor">' + FIGURER[f] + "</svg></span></button>").join("");
}
const game = ui({ start() { points = 0; round = 0; streak = 0; tries = 0; deal(); } }); let tries = 0; deal();
bord.addEventListener("click", (e) => {
  const b = e.target.closest(".brik"); if (!b || busy || !game.playing() || b.classList.contains("op")) return;
  b.classList.add("op"); b.setAttribute("aria-label", b.dataset.f); open.push(b); beep(420, .08, "triangle", 560); buzz(6); if (open.length < 2) return;
  const [a, c] = open; open = []; tries++;
  if (a.dataset.f === c.dataset.f) {
    streak++; points += 10 * streak; game.score(points); left--; setTimeout(() => { a.classList.add("par"); c.classList.add("par"); beep(520 + streak * 60, .25, "sine", 1040); }, calm ? 0 : 260);
    if (!left) { round++; busy = true; setTimeout(() => { if (round >= RUNDER.length) { game.over(points); round = 0; } else { beep(440, .5, "triangle", 1320); deal(); } }, 1000); }
  } else { streak = 0; busy = true; setTimeout(() => { for (const q of [a, c]) { q.classList.remove("op"); q.setAttribute("aria-label", "Brik"); } busy = false; if (tries > 14 + round * 10 + 40) { game.over(points); } }, 850); }
});
`,
      "style.css": CSS("--bg: #123f3a; --ink: #f6f1dc; --brand: #ffc83d;") + `#bord { position: fixed; inset: calc(92px + env(safe-area-inset-top)) 0 calc(20px + env(safe-area-inset-bottom)); display: grid; grid-template-columns: repeat(var(--k), minmax(0, 1fr)); grid-auto-rows: minmax(0, 1fr); gap: 10px; padding: 0 16px; max-width: 760px; margin: auto; perspective: 1000px; }
.brik { position: relative; border: 0; padding: 0; background: none; transform-style: preserve-3d; transition: transform .45s cubic-bezier(.3,1.4,.5,1); cursor: pointer; animation: del .4s cubic-bezier(.16,1,.3,1) backwards; animation-delay: calc(var(--i) * 25ms); } @keyframes del { from { transform: translateY(60px) rotate(8deg); opacity: 0; } } .brik span { position: absolute; inset: 0; border-radius: 18px; backface-visibility: hidden; -webkit-backface-visibility: hidden; display: grid; place-items: center; } .ryg { background: repeating-linear-gradient(45deg, #1d5f57 0 12px, #1a554e 12px 24px); box-shadow: inset 0 0 0 3px #2b7a70; } .for { background: #f6f1dc; color: var(--c); transform: rotateY(180deg); } .for svg { width: min(64%, 110px); max-height: 76%; } .op { transform: rotateY(180deg); } .par { transform: rotateY(180deg) scale(.9); } .par .for { background: color-mix(in srgb, var(--c) 22%, #f6f1dc); } .brik:focus-visible { outline: 4px solid var(--brand); outline-offset: 3px; border-radius: 18px; }
@media (min-width: 700px) { #bord { grid-template-columns: repeat(var(--kb), minmax(0, 1fr)); gap: 14px; } } @media (prefers-reduced-motion: reduce) { .brik { transition: none; animation: none; } }
`,
      "icon.svg": ICON('<rect x="8" y="16" width="22" height="32" rx="5" fill="#f6f1dc"/><rect x="34" y="16" width="22" height="32" rx="5" fill="#f6f1dc"/><circle cx="19" cy="32" r="6" fill="#ff7a59"/><circle cx="45" cy="32" r="6" fill="#ff7a59"/>', "#123f3a"),
    }),
  },

  quiz: {
    name: "Quiz", sub: "Dine egne spørgsmål på tid", icon: "bulb", kind: "spil",
    files: () => ({
      "index.html": HTML("Hvad ved du?", "En quiz på tid. Skriv dine egne spørgsmål i spoergsmaal.js.", "Svar hurtigt. Jo mere tid du har tilbage, jo flere point.", "#f7d23e").replace('<canvas id="game" aria-label="Hvad ved du?"></canvas>', '<main id="quiz"><div id="tid"><i></i></div><p id="nr"></p><h2 id="sp"></h2><div id="svar"></div><p id="hvorfor" role="status"></p></main>'),
      "engine.js": ENGINE,
      "spoergsmaal.js": String.raw`// Dine spørgsmål. Det FØRSTE svar er det rigtige – spillet blander dem selv. "fordi" vises bagefter.
export const SEKUNDER = 15, ANTAL = 8;
export const SPOERGSMAAL = [
  { q: "Hvor mange millimeter er en meter?", svar: ["1.000", "100", "10.000", "10"], fordi: "En meter er 100 cm, og hver cm er 10 mm." },
  { q: "Hvilken planet er tættest på Solen?", svar: ["Merkur", "Venus", "Mars", "Jorden"], fordi: "Merkur ligger inderst, derefter kommer Venus." },
  { q: "Hvor mange sider har en sekskant?", svar: ["6", "5", "8", "7"], fordi: "Navnet siger det: seks kanter." },
  { q: "Hvad er 15 % af 200?", svar: ["30", "15", "20", "35"], fordi: "10 % er 20, og 5 % er 10." },
  { q: "Hvilket hav ligger vest for Jylland?", svar: ["Nordsøen", "Østersøen", "Kattegat", "Atlanterhavet"], fordi: "Kattegat ligger øst for Jylland." },
  { q: "Hvad bliver vand til, når det fryser?", svar: ["Is", "Damp", "Salt", "Sand"], fordi: "Rent vand fryser ved 0 grader." },
  { q: "Hvor mange minutter er halvanden time?", svar: ["90", "75", "100", "120"], fordi: "60 minutter plus 30 minutter." },
  { q: "Hvilken by er Danmarks hovedstad?", svar: ["København", "Aarhus", "Odense", "Aalborg"], fordi: "København har været hovedstad siden 1400-tallet." },
  { q: "Hvad er arealet af et rum på 4 × 5 meter?", svar: ["20 m²", "18 m²", "9 m²", "45 m²"], fordi: "Længde gange bredde: 4 × 5 = 20." },
  { q: "Hvor mange ben har en edderkop?", svar: ["8", "6", "10", "4"], fordi: "Insekter har 6 ben. Edderkopper har 8." },
];
`,
      "game.js": String.raw`import { beep, buzz, ui } from './engine.js';
import { ANTAL, SEKUNDER, SPOERGSMAAL } from './spoergsmaal.js';

const q = (s) => document.querySelector(s), mix = (a) => a.map((v) => [Math.random(), v]).sort((m, n) => m[0] - n[0]).map((v) => v[1]);
let list = [], nr = 0, points = 0, end = 0, timer = 0, done = true;
const game = ui({ start() { list = mix(SPOERGSMAAL).slice(0, ANTAL); nr = 0; points = 0; show(); } });
function show() {
  const s = list[nr]; done = false; q("#nr").textContent = "Spørgsmål " + (nr + 1) + " af " + list.length; q("#sp").textContent = s.q; q("#hvorfor").textContent = ""; q("#svar").replaceChildren(...mix(s.svar).map((t) => { const b = document.createElement("button"); b.type = "button"; b.textContent = t; b.onclick = () => answer(t); return b; }));
  q("#quiz").animate([{ transform: "translateX(40px)", opacity: 0 }, { transform: "none", opacity: 1 }], { duration: 300, easing: "cubic-bezier(.16,1,.3,1)" }); end = performance.now() + SEKUNDER * 1000; cancelAnimationFrame(timer); tick();
}
function tick() { const left = Math.max(0, (end - performance.now()) / 1000 / SEKUNDER); q("#tid i").style.transform = "scaleX(" + left + ")"; if (done) return; if (!left) return answer(null); timer = requestAnimationFrame(tick); }
function answer(t) {
  if (done) return; done = true; const s = list[nr], ok = t === s.svar[0], left = Math.max(0, (end - performance.now()) / 1000 / SEKUNDER);
  for (const b of q("#svar").children) { b.disabled = true; if (b.textContent === s.svar[0]) b.className = "ret"; else if (b.textContent === t) b.className = "fejl"; }
  if (ok) { points += 50 + Math.round(left * 50); game.score(points); beep(520, .25, "triangle", 1040); } else { beep(220, .3, "sawtooth", 90); buzz(60); }
  q("#hvorfor").textContent = (ok ? "Rigtigt. " : t === null ? "Tiden gik. " : "Ikke helt. ") + (s.fordi || "");
  setTimeout(() => { if (++nr < list.length) show(); else game.over(points); }, ok ? 1500 : 2600);
}
`,
      "style.css": CSS("--bg: #f7d23e; --ink: #1b1a3a; --brand: #1b1a3a;").replace("overflow: hidden;", "overflow: hidden auto;") + `#quiz { min-height: 100%; display: grid; align-content: center; gap: 18px; max-width: 760px; margin: auto; padding: calc(96px + env(safe-area-inset-top)) 20px calc(24px + env(safe-area-inset-bottom)); } #quiz p { max-width: none; } #quiz h2 { margin: 0; font-size: clamp(32px, 6.4vw, 60px); line-height: 1.02; letter-spacing: -.035em; text-wrap: balance; } #tid { height: 14px; border-radius: 9px; background: rgba(27, 26, 58, .16); overflow: hidden; } #tid i { display: block; height: 100%; background: #1b1a3a; transform-origin: left; }
#svar { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; } #svar button { min-height: 84px; padding: 12px 16px; border: 0; border-radius: 20px; background: #fffbe8; color: #1b1a3a; font: inherit; font-size: clamp(18px, 3vw, 24px); cursor: pointer; transition: transform .15s; } #svar button:active { transform: scale(.97); } #svar button:disabled { cursor: default; opacity: .55; } #svar .ret, #svar .ret:disabled { background: #14694a; color: #fff; opacity: 1; } #svar .fejl, #svar .fejl:disabled { background: #b3261e; color: #fff; opacity: 1; } html, body { touch-action: manipulation; } #hvorfor { min-height: 3em; } #menu { background: var(--bg) !important; } #spil { color: #fff !important; } :focus-visible { outline: 4px solid #1b1a3a; outline-offset: 3px; }
`,
      "icon.svg": ICON('<text x="32" y="48" font-family="system-ui,sans-serif" font-weight="800" font-size="46" text-anchor="middle" fill="#1b1a3a">?</text>', "#f7d23e"),
    }),
  },
});
