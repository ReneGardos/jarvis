// Tegnet luftfoto til tests (ikke et rigtigt foto): græs med støj, grusvej, træer og bygninger med to tagflader, rygning og skygge.
// Bygninger angives i meter fra billedets øverste venstre hjørne: { x, y (midte), l, b, deg, farve, type }.
export function luftbillede({ S = 768, m = 80, huse = [], traeer = [], vej = null, felter = [], seed = 7 } = {}) {
  const mpp = m / S, data = new Uint8ClampedArray(S * S * 4); let r = seed; const rnd = () => ((r = (r * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  const H = huse.map((h) => ({ ...h, c: Math.cos((h.deg * Math.PI) / 180), s: Math.sin((h.deg * Math.PI) / 180) })), A = felter.map((h) => ({ ...h, c: Math.cos((h.deg * Math.PI) / 180), s: Math.sin((h.deg * Math.PI) / 180) }));
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const X = x * mpp, Y = y * mpp, st = (rnd() - 0.5) * 16, blob = Math.sin(X * 0.7) * Math.cos(Y * 0.5) * 7; let c = [92 + st + blob, 118 + st + blob, 70 + st + blob];
    if (vej && Y > vej[0] && Y < vej[1]) c = [150 + st, 148 + st, 144 + st];
    for (const h of A) { const dx = X - h.x, dy = Y - h.y; if (Math.abs(dx * h.c + dy * h.s) < h.l / 2 && Math.abs(-dx * h.s + dy * h.c) < h.b / 2) c = h.farve.map((q) => q + st * (h.uro || 0.6)); }
    for (const h of H) { const dx = X - h.x - 1.3, dy = Y - h.y + 1.3, u = dx * h.c + dy * h.s, v = -dx * h.s + dy * h.c; if (Math.abs(u) < h.l / 2 && Math.abs(v) < h.b / 2) c = c.map((q) => q * 0.5); }
    for (const h of H) { const dx = X - h.x, dy = Y - h.y, u = dx * h.c + dy * h.s, v = -dx * h.s + dy * h.c;
      const inde = Math.abs(u) < h.l / 2 && Math.abs(v) < h.b / 2 && !(h.hak && u > h.l / 2 - h.hak[0] && v > h.b / 2 - h.hak[1]);
      if (inde) { const f = h.flad ? 1 : v < 0 ? 1.12 : 0.86, n = (rnd() - 0.5) * 10 + (Math.floor(v / 0.35) % 2) * 3; c = h.farve.map((q) => q * f + n); if (!h.flad && Math.abs(v) < 0.12) c = c.map((q) => q * 0.7); } }
    for (const t of traeer) if (Math.hypot(X - t[0], Y - t[1]) < t[2]) c = [48 + st * 1.6, 74 + st * 1.6, 42 + st];
    const k = (y * S + x) * 4; data[k] = c[0]; data[k + 1] = c[1]; data[k + 2] = c[2]; data[k + 3] = 255;
  }
  const facit = (i) => { const h = H[i]; return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => { const u = (a * h.l) / 2, v = (b * h.b) / 2; return [(h.x + u * h.c - v * h.s) / mpp, (h.y + u * h.s + v * h.c) / mpp]; }); };
  return { data, S, mpp, facit };
}
export const TEGL = [168, 92, 70], GRAA = [112, 114, 120], LYS = [190, 188, 180];
export const EKSEMPEL = { huse: [{ x: 40, y: 36, l: 16, b: 9, deg: 23, farve: TEGL }, { x: 58, y: 52, l: 7, b: 6, deg: 23, farve: GRAA, flad: true }, { x: 20, y: 60, l: 4, b: 3, deg: 23, farve: LYS, flad: true }], traeer: [[14, 18, 4], [66, 22, 5], [27, 47, 2.5]], vej: [72, 78] };

/** Som EKSEMPEL, men med terrasse op ad huset, indkørsel fra garagen til vejen og en hæk langs grundens vestside (7 m fra billedets kant). */
export const HAVEN = { ...EKSEMPEL, felter: [{ x: 36.4, y: 44.3, l: 6, b: 9, deg: 23, farve: [168, 166, 160] }, { x: 56, y: 62.5, l: 4, b: 21, deg: 0, farve: [128, 128, 130] }, { x: 7.6, y: 36, l: 1.4, b: 50, deg: 0, farve: [50, 72, 40], uro: 1.2 }] };
