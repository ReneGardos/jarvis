// Haven omkring et hus uden kortdata: hæk, træer, bede langs murene, sti og terrasse, så huset står et sted og ikke på en tom mark. Kun pynt i 3D – aldrig med i tegninger, mængder eller solstudie.
const rnd = (n) => { const x = Math.sin(n * 91.7 + 3.1) * 43758.5453; return x - Math.floor(x); };

/** Bedene langs ydermurene: lige stykker, hvor der er plads mellem dørene. mure = [{ x1, y1, x2, y2, ud: [nx, ny], t, aabn: [{ pos, width, sill, type }] }] → [{ x1, y1, x2, y2, ud, h }] */
export function bede(mure, { luft = 500, min = 900 } = {}) {
  const ud = [];
  for (const w of mure) {
    const L = Math.hypot(w.x2 - w.x1, w.y2 - w.y1); if (L < 1500) continue; const ux = (w.x2 - w.x1) / L, uy = (w.y2 - w.y1) / L;
    const lukket = w.aabn.filter((o) => (o.sill || 0) < 300).map((o) => [o.pos - o.width / 2 - luft, o.pos + o.width / 2 + luft]).sort((a, b) => a[0] - b[0]);
    let fra = 250; for (const [a, b] of [...lukket, [L - 250, L]]) { if (a - fra >= min) ud.push({ x1: w.x1 + ux * fra, y1: w.y1 + uy * fra, x2: w.x1 + ux * a, y2: w.y1 + uy * a, ud: w.ud, t: w.t }); fra = Math.max(fra, b); }
  }
  return ud;
}

/** Returnerer grupperne, der skal i scenen. b = husets omrids, y0 = terrænets højde, foran = retning mod vejen (uden hæk). */
export function have(THREE, { b, mure, R, y0 = -160, loev, tree, kant = null }) {
  const ud = [], cx = (b.minX + b.maxX) / 2, cy = (b.minY + b.maxY) / 2, lille = R < 7000;
  const gruppe = (navn) => { const g = new THREE.Group(); g.userData.deco = true; g.userData.have = navn; ud.push(g); return g; }, pynt = (o) => { o.traverse((x) => { x.userData.deco = true; }); return o; };
  // Hæk på tre sider; siden mod vejen (syd) er åben
  const px = Math.max(7000, R * 0.62), py = Math.max(7500, R * 0.66), x0 = b.minX - px, x1 = b.maxX + px, y1 = b.maxY + py, ys = b.minY - py;
  if (!lille) for (const [ax, ay, bx, by] of [[x0, y1, x1, y1], [x0, ys, x0, y1], [x1, ys, x1, y1]]) {
    const L = Math.hypot(bx - ax, by - ay), n = Math.round(L / 520), g = gruppe("haek"), K = [], mx = (ax + bx) / 2, my = (ay + by) / 2;
    for (let i = 0; i <= n; i++) for (const h of [380, 860, 1280]) K.push([ax + ((bx - ax) * i) / n - mx + (rnd(i + h) - 0.5) * 120, h + (rnd(i * 3 + h) - 0.5) * 110, -(ay + ((by - ay) * i) / n - my) + (rnd(i * 5 + h) - 0.5) * 120, 400]);
    g.add(loev(THREE, K, { pr: 34, str: 0.85, farve: 0x5b7a3c, seed: ax * 0.001 + 3 })); const kerne = new THREE.Mesh(new THREE.BoxGeometry(Math.abs(bx - ax) + 260, 1200, Math.abs(by - ay) + 260), new THREE.MeshStandardMaterial({ color: 0x25331a, roughness: 1 })); kerne.position.y = 600; kerne.castShadow = true; g.add(kerne);
    pynt(g).position.set(mx, y0, -my);
  }
  // Træer: enkelte i haven og flere bag hækken
  const s = lille ? 0.62 : 1, P = [[x0 + 2600, y1 - 3200, 6200], [x1 - 3000, y1 - 2600, 5200], [x0 - 5200, y1 + 5200, 9000], [cx - R * 0.35, y1 + 7800, 10500], [cx + R * 0.4, y1 + 5600, 8200], [x1 + 4600, y1 + 7000, 9800], [x1 + 6400, cy, 8600], [x0 - 7400, cy - 1500, 9400], [cx + R * 1.5, y1 + 13000, 11500], [cx - R * 1.3, y1 + 15000, 12000], [cx, y1 + 17000, 11800], [x0 - 1500, ys + 1500, 8200], [x0 - 4500, ys - 5200, 9600]];   // de to sidste står mod sydvest og kaster løvskygge ind over plænen
  P.forEach(([x, y, h], i) => { const t = tree(THREE, h * s, i * 1.7 + 1); t.position.set(x, y0, -y); t.userData.have = "trae"; ud.push(t); });
  // Drænkant af rullesten hele vejen rundt (bedene ligger ovenpå)
  if (kant) for (const w of mure) { const L = Math.hypot(w.x2 - w.x1, w.y2 - w.y1); if (L < 300) continue; const ux = (w.x2 - w.x1) / L, uy = (w.y2 - w.y1) / L, B = 380, of = w.t / 2 + B / 2 + 10, g = gruppe("kant"), o = new THREE.Mesh(new THREE.BoxGeometry(L + w.t + 2 * B, 30, B), kant), bk = new THREE.Mesh(new THREE.BoxGeometry(L + w.t + 2 * B + 100, 46, 50), new THREE.MeshStandardMaterial({ color: 0x8d887e, roughness: 1 })); o.position.y = 12; bk.position.set(0, 14, 0); const N = B / 2 + 25; bk.position.x = 0; g.add(o); pynt(g).position.set((w.x1 + w.x2) / 2 + w.ud[0] * of, y0, -((w.y1 + w.y2) / 2 + w.ud[1] * of)); g.rotation.y = Math.atan2(uy, ux); bk.position.z = (-uy * w.ud[0] + ux * w.ud[1]) > 0 ? -N : N; bk.userData.deco = true; bk.receiveShadow = true; g.add(bk); }
  // Bede langs murene: muld med stauder og græsser
  const muld = new THREE.MeshStandardMaterial({ color: 0x4a3b2d, roughness: 1 }), FARVER = [0x6f8f4a, 0x8a9a5c, 0x57753f, 0x9aa87c, 0x7c8f63];
  if (!lille) for (const [k, q] of bede(mure).entries()) {
    const L = Math.hypot(q.x2 - q.x1, q.y2 - q.y1), ux = (q.x2 - q.x1) / L, uy = (q.y2 - q.y1) / L, D = 850, of = q.t / 2 + D / 2 + 60, g = gruppe("bed"), mx = (q.x1 + q.x2) / 2 + q.ud[0] * of, my = (q.y1 + q.y2) / 2 + q.ud[1] * of;
    const jord = new THREE.Mesh(new THREE.BoxGeometry(L, 60, D), muld); jord.receiveShadow = true; jord.position.y = 25; g.add(jord);
    const n = Math.round(L / 420), lag = [[], [], []]; for (let i = 0; i < n; i++) for (const r of [0, 1]) { const a = rnd(k * 31 + i * 7 + r), h = r ? 130 + a * 90 : 210 + a * 190; lag[Math.floor(rnd(k + i * 13 + r) * 3)].push([-L / 2 + (L * (i + 0.5)) / n + (a - 0.5) * 220, h * 0.95, (r ? 1 : -1) * D * 0.21, h]); }
    lag.forEach((K, j) => { if (K.length) g.add(loev(THREE, K, { pr: 36, str: 0.6, farve: FARVER[(k + j) % 5], seed: k * 5 + j })); });
    pynt(g).position.set(mx, y0, -my); g.rotation.y = Math.atan2(uy, ux);
  }
  // Solitære buske ved terrænet omkring huset
  if (!lille) for (const [i, [x, y, r]] of [[x0 + 1900, cy, 700], [x1 - 2100, cy + R * 0.2, 820], [x0 + 2400, ys + 2600, 620], [x1 - 1900, ys + 2200, 760]].entries()) { const g = gruppe("busk"); g.add(loev(THREE, [[0, r * 0.75, 0, r], [r * 0.6, r * 0.5, r * 0.3, r * 0.7], [-r * 0.5, r * 0.55, -r * 0.4, r * 0.75]], { pr: 60, str: 0.6, farve: FARVER[i % 5], seed: i + 40 })); pynt(g).position.set(x, y0, -y); }
  return ud;
}
