// Engineering Lab – numerisk simulering: 2D-ramme (Euler-Bernoulli-bjælkeelementer) løst med stivhedsmetoden. Enheder: N, mm, MPa.
// Lineær elastisk statik med små flytninger. Ingen 2. ordens effekter, kontakt eller plasticitet – det står på resultatet.
/**
 * noder: [{ x, y, fast?: [ux, uy, rot], P?: [Fx, Fy, M] }]; elementer: [{ a, b, E, A, I, q?: [qx, qy] pr. mm i globale akser, led?: [bool, bool] }].
 * Hvert element deles i `del` stykker, så udbøjningen mellem knuderne kommer med. Led = momentfri ende.
 */
export function ramme({ noder, elementer }, { del = 8 } = {}) {
  const N = noder.map((n) => ({ ...n })), S = [];
  elementer.forEach((e, ei) => { const a = N[e.a], b = N[e.b], ids = [e.a]; for (let i = 1; i < del; i++) ids.push(N.push({ x: a.x + ((b.x - a.x) * i) / del, y: a.y + ((b.y - a.y) * i) / del }) - 1); ids.push(e.b); for (let i = 0; i < del; i++) S.push({ ...e, a: ids[i], b: ids[i + 1], ei, i, led: [i === 0 && !!e.led?.[0], i === del - 1 && !!e.led?.[1]] }); });
  const n = N.length * 3, K = Array.from({ length: n }, () => new Float64Array(n)), F = new Float64Array(n), u = new Float64Array(n);
  N.forEach((k, i) => (k.P || []).forEach((p, j) => { F[i * 3 + j] += p || 0; }));
  for (const s of S) {
    const a = N[s.a], b = N[s.b], dx = b.x - a.x, dy = b.y - a.y, L = Math.hypot(dx, dy), c = dx / L, d = dy / L, EA = (s.E * s.A) / L, EI = s.E * s.I, k = [[EA, 0, 0, -EA, 0, 0], [0, (12 * EI) / L ** 3, (6 * EI) / L ** 2, 0, (-12 * EI) / L ** 3, (6 * EI) / L ** 2], [0, (6 * EI) / L ** 2, (4 * EI) / L, 0, (-6 * EI) / L ** 2, (2 * EI) / L], [-EA, 0, 0, EA, 0, 0], [0, (-12 * EI) / L ** 3, (-6 * EI) / L ** 2, 0, (12 * EI) / L ** 3, (-6 * EI) / L ** 2], [0, (6 * EI) / L ** 2, (2 * EI) / L, 0, (-6 * EI) / L ** 2, (4 * EI) / L]];
    const [qx, qy] = s.q || [0, 0], ql = qx * c + qy * d, qt = -qx * d + qy * c, f = [(ql * L) / 2, (qt * L) / 2, (qt * L * L) / 12, (ql * L) / 2, (qt * L) / 2, (-qt * L * L) / 12];
    for (const j of [s.led[0] ? 2 : -1, s.led[1] ? 5 : -1]) if (j >= 0) { const p = k[j][j], r = [...k[j]], fj = f[j]; for (let i = 0; i < 6; i++) { const w = k[i][j] / p; for (let m = 0; m < 6; m++) k[i][m] -= w * r[m]; f[i] -= w * fj; } for (let i = 0; i < 6; i++) k[i][j] = k[j][i] = 0; f[j] = 0; }
    const T = [[c, d, 0, 0, 0, 0], [-d, c, 0, 0, 0, 0], [0, 0, 1, 0, 0, 0], [0, 0, 0, c, d, 0], [0, 0, 0, -d, c, 0], [0, 0, 0, 0, 0, 1]], g = [0, 1, 2].map((i) => s.a * 3 + i).concat([0, 1, 2].map((i) => s.b * 3 + i));
    const kT = k.map((r) => T[0].map((_, j) => r.reduce((v, x, i) => v + x * T[i][j], 0))); for (let i = 0; i < 6; i++) { for (let j = 0; j < 6; j++) { let v = 0; for (let m = 0; m < 6; m++) v += T[m][i] * kT[m][j]; K[g[i]][g[j]] += v; } let v = 0; for (let m = 0; m < 6; m++) v += T[m][i] * f[m]; F[g[i]] += v; }
    Object.assign(s, { L, k, f, T, g, qt });
  }
  const fast = new Uint8Array(n); N.forEach((k, i) => (k.fast || []).forEach((x, j) => { if (x) fast[i * 3 + j] = 1; }));
  const skala = Math.max(...K.map((r, i) => r[i])); for (let i = 2; i < n; i += 3) if (!fast[i] && K[i][i] < skala * 1e-14) fast[i] = 1;   // knude, hvor alle ender er led: drejningen har ingen betydning
  const fri = [...fast.keys()].filter((i) => !fast[i]), m = fri.length, A = fri.map((i) => { const r = new Float64Array(m + 1); fri.forEach((j, q) => { r[q] = K[i][j]; }); r[m] = F[i]; return r; });
  for (let i = 0; i < m; i++) {
    let p = i; for (let j = i + 1; j < m; j++) if (Math.abs(A[j][i]) > Math.abs(A[p][i])) p = j; if (Math.abs(A[p][i]) < 1e-9 * Math.max(1, K[fri[i]][fri[i]])) throw new Error("Konstruktionen er ikke stabil – den kan bevæge sig frit."); [A[i], A[p]] = [A[p], A[i]];
    for (let j = i + 1; j < m; j++) { const w = A[j][i] / A[i][i]; if (w) for (let q = i; q <= m; q++) A[j][q] -= w * A[i][q]; }
  }
  for (let i = m - 1; i >= 0; i--) { let v = A[i][m]; for (let j = i + 1; j < m; j++) v -= A[i][j] * u[fri[j]]; u[fri[i]] = v / A[i][i]; }
  const R = N.map((k, i) => (k.fast?.some(Boolean) ? [0, 1, 2].map((j) => K[i * 3 + j].reduce((v, x, q) => v + x * u[q], 0) - F[i * 3 + j]) : null));
  const stk = S.map((s) => { const ul = s.T.map((r) => r.reduce((v, x, i) => v + x * u[s.g[i]], 0)), q = s.k.map((r, i) => r.reduce((v, x, j) => v + x * ul[j], 0) - s.f[i]); return { ei: s.ei, i: s.i, a: s.a, b: s.b, N: [-q[0], q[3]], V: [q[1], -q[4]], M: [-q[2], q[5]], L: s.L, qt: s.qt }; });
  const elem = elementer.map((e, i) => { const q = stk.filter((s) => s.ei === i), st = (k) => q.flatMap((s) => s[k]).reduce((a, b) => (Math.abs(b) > Math.abs(a) ? b : a), 0); return { N: st("N"), Nmin: Math.min(...q.flatMap((s) => s.N)), Nmax: Math.max(...q.flatMap((s) => s.N)), V: st("V"), M: st("M"), stk: q }; });
  const flyt = N.map((_, i) => [u[i * 3], u[i * 3 + 1], u[i * 3 + 2]]); return { noder: N, flyt, reaktion: R, elem, maksFlyt: Math.max(...flyt.map((f) => Math.hypot(f[0], f[1]))), antal: { noder: N.length, elementer: S.length } };
}
