// Find rummene på en plantegning ud fra selve billedet – uden AI.
// Væggene er de tykke, mørke streger. Dør- og vinduesåbninger lukkes, alt uden for huset fyldes ud fra billedkanten,
// og det der er tilbage er rum. AI'en skal bagefter kun sætte NAVNE på (et punkt pr. rum) – det er den god til;
// at tegne firkanter om rummene er den dårlig til.
// Rene funktioner (ingen DOM): gray = lysstyrke 0-255 pr. pixel, række for række.

/** Rum fundet i billedet: { regions: [{ id, area, rects: [{x0,y0,x1,y1}] (pixels), cx, cy }], T (vægtykkelse i px), label(x,y) → region-id eller -1 }. */
export function roomsFromPixels(gray, W, H, { dark = 115 } = {}) {
  const N = W * H; if (!gray || gray.length < N || W < 40 || H < 40) return null;
  const D = new Uint8Array(N); for (let i = 0; i < N; i++) D[i] = gray[i] < dark ? 1 : 0;
  // Løbelængder vandret og lodret → kun streger der er tykke i begge retninger er vægge (tekst, møbler og målstreger er tynde)
  const hr = new Uint16Array(N), vr = new Uint16Array(N);
  for (let y = 0; y < H; y++) { let x = 0; while (x < W) { if (!D[y * W + x]) { x++; continue; } let e = x; while (e < W && D[y * W + e]) e++; for (let k = x; k < e; k++) hr[y * W + k] = Math.min(65535, e - x); x = e; } }
  for (let x = 0; x < W; x++) { let y = 0; while (y < H) { if (!D[y * W + x]) { y++; continue; } let e = y; while (e < H && D[e * W + x]) e++; for (let k = y; k < e; k++) vr[k * W + x] = Math.min(65535, e - y); y = e; } }
  const thin = []; for (let i = 0; i < N; i++) if (D[i]) { const t = Math.min(hr[i], vr[i]); if (t >= 3) thin.push(t); }
  if (thin.length < 200) return null;
  thin.sort((a, b) => a - b); const T = Math.max(3, thin[Math.floor(thin.length * 0.35)]), tmin = Math.max(3, Math.round(T * 0.45));
  const B = new Uint8Array(N); for (let i = 0; i < N; i++) if (D[i] && hr[i] >= tmin && vr[i] >= tmin) B[i] = 1;   // B = spærring (vægge)
  const Lmin = Math.max(14, Math.round(T * 2.2)), big = Math.max(W, H), Gdoor = Math.round(big * 0.1), Gcorner = Math.round(big * 0.066), Gwin = Math.round(big * 0.42);
  // Luk åbninger langs en linje: dør = hul mellem to vægstykker i forlængelse af hinanden; vindue = tynd streg hele vejen mellem to vægender
  const K = new Uint8Array(N);   // 1 = dørhul, 2 = vindue (til at aflæse åbningernes plads bagefter)
  // cross(k) = hvor langt det mørke rækker PÅ TVÆRS af linjen i punkt k. Et kort stykke tæller kun som tværvæg, hvis det er langt på tværs –
  // ellers er det fed tekst ("VÆRELSE") eller et dørblad, og så er hullet ikke en dør.
  const closeLine = (len, at, set, light, anyInk, cross) => {
    let runs = [], x = 0;
    while (x < len) { if (!at(x)) { x++; continue; } let e = x; while (e < len && at(e)) e++; runs.push([x, e - 1]); x = e; }
    for (let i = 0; i + 1 < runs.length; i++) {
      const [a0, a1] = runs[i], [b0, b1] = runs[i + 1], gap = b0 - a1 - 1, la = a1 - a0 + 1, lb = b1 - b0 + 1; if (gap <= 0) continue;
      // dør: hul mellem to vægstykker i forlængelse – eller mellem et vægstykke og en tværvæg (dør helt ude i hjørnet), hvis hullet er dør-stort
      // dørbladet sidder ofte fast på vægenden, så der ses et par vægtykkelser ind i stykket (dir = retningen ind i det)
      const tvaer = (l, k, dir) => { if (l >= Lmin || !cross) return true; for (let q = 0; q < Math.min(l, T * 2); q++) if (cross(k + q * dir) >= Lmin) return true; return false; };
      let ok = (gap <= Gdoor && la >= Lmin && lb >= Lmin) || (gap <= Gcorner && gap >= T * 3 && ((la >= Lmin * 2 && tvaer(lb, b0, 1)) || (lb >= Lmin * 2 && tvaer(la, a1, -1)))), kind = 1;
      { let c = 0; for (let k = a1 + 1; k < b0; k++) if (light(k)) c++; const win = c / gap >= 0.94; if (win && gap <= Gwin) { ok = true; kind = 2; }
        // et dørhul er tomt (dørbladet er tegnet ved siden af); er hullet fyldt med streger, er det et vindue
        else if (ok && anyInk) { let c2 = 0; for (let k = a1 + 1; k < b0; k++) if (anyInk(k)) c2++; if (c2 / gap >= 0.5) kind = 2; } }
      if (ok) for (let k = a1 + 1; k < b0; k++) set(k, kind);
    }
  };
  // En vinduesstreg er en TYND streg: mørkere end det, der ligger en vægtykkelse til begge sider. Et farvet gulv (blåt bad, gråt udhus) er lige mørkt hele vejen og tæller ikke.
  const Bw = B.slice(), g = (x, y) => (x < 0 || y < 0 || x >= W || y >= H ? 255 : gray[y * W + x]);
  // tynd = lysere på BEGGE sider tre pixels væk (en gulvkant er kun lysere på den ene side)
  const lineH = (x, y) => { for (let d = -1; d <= 1; d++) { const v = g(x, y + d); if (v < 200 && Math.max(g(x, y + d - 3), g(x, y + d - 5), g(x, y + d - 7)) - v >= 20 && Math.max(g(x, y + d + 3), g(x, y + d + 5), g(x, y + d + 7)) - v >= 20) return true; } return false; };
  const lineV = (x, y) => { for (let d = -1; d <= 1; d++) { const v = g(x + d, y); if (v < 200 && Math.max(g(x + d - 3, y), g(x + d - 5, y), g(x + d - 7, y)) - v >= 20 && Math.max(g(x + d + 3, y), g(x + d + 5, y), g(x + d + 7, y)) - v >= 20) return true; } return false; };
  for (let y = 0; y < H; y++) { const o = y * W; closeLine(W, (x) => B[o + x], (x, k) => { Bw[o + x] = 1; if (!K[o + x]) K[o + x] = k; }, (x) => lineH(x, y), (x) => lineH(x, y) || lineV(x, y), (x) => vr[o + x]); }
  for (let x = 0; x < W; x++) closeLine(H, (y) => B[y * W + x], (y, k) => { Bw[y * W + x] = 1; if (!K[y * W + x]) K[y * W + x] = k; }, (y) => lineV(x, y), (y) => lineV(x, y) || lineH(x, y), (y) => hr[y * W + x]);
  // Åbningerne selv: sammenhængende lukkede stykker = én dør eller ét vindue, med plads og længde
  const openings = []; { const seenK = new Uint8Array(N);
    for (let i = 0; i < N; i++) { if (!K[i] || seenK[i]) continue; const kind = K[i], st = [i]; seenK[i] = 1; let x0 = W, x1 = 0, y0 = H, y1 = 0, n = 0;
      while (st.length) { const j = st.pop(), x = j % W, y = (j / W) | 0; n++; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; for (const q of [j - 1, j + 1, j - W, j + W]) if (q >= 0 && q < N && K[q] === kind && !seenK[q] && Math.abs((q % W) - x) <= 1) { seenK[q] = 1; st.push(q); } }
      const w = x1 - x0 + 1, h = y1 - y0 + 1, len = Math.max(w, h), thick = Math.min(w, h); if (thick < Math.max(2, T * 0.4) || len < T * 2.5 || n < len * thick * 0.5) continue;
      // en dør er 60-110 cm bred; kortere huller er tegnefejl i vægsamlinger, længere er åbne overgange mellem rum
      if (kind === 1 && (len < big * 0.04 || len > big * 0.085)) continue; if (kind === 2 && len < big * 0.035) continue;
      openings.push({ kind: kind === 1 ? "door" : "window", x: (x0 + x1 + 1) / 2, y: (y0 + y1 + 1) / 2, len, vertical: h > w }); } }
  // Dørblad ved åbningen? Et dørblad er en tyk, skrå streg, der går ud fra væggen ved hullets ene ende (buen er tynd og tæller ikke).
  // Tekst er for lille, møbler og mål er for tynde, og vægge er lange og lige – så kun dørblade bliver fundet.
  const leafAt = (o) => {
    const R = Math.round(o.len * 1.15), a0 = Math.round((o.vertical ? o.y : o.x) - o.len / 2 - T * 2), a1 = Math.round((o.vertical ? o.y : o.x) + o.len / 2 + T * 2), c = Math.round(o.vertical ? o.x : o.y), tk = Math.max(2, tmin - 1);
    const X0 = Math.max(0, o.vertical ? c - R : a0), X1 = Math.min(W - 1, o.vertical ? c + R : a1), Y0 = Math.max(0, o.vertical ? a0 : c - R), Y1 = Math.min(H - 1, o.vertical ? a1 : c + R), w = X1 - X0 + 1, h = Y1 - Y0 + 1; if (w < 4 || h < 4) return false;
    const cand = new Uint8Array(w * h);
    for (let y = Y0; y <= Y1; y++) for (let x = X0; x <= X1; x++) { const i = y * W + x; if (!D[i] || Math.abs((o.vertical ? x : y) - c) <= T) continue; const lo = Math.min(hr[i], vr[i]), hi = Math.max(hr[i], vr[i]); if (lo >= tk && hi <= o.len * 0.7) cand[(y - Y0) * w + (x - X0)] = 1; }
    for (let s0 = 0; s0 < cand.length; s0++) { if (cand[s0] !== 1) continue; const st = [s0]; cand[s0] = 2; let bx0 = w, bx1 = 0, by0 = h, by1 = 0, n = 0;
      while (st.length) { const j = st.pop(), x = j % w, y = (j / w) | 0; n++; if (x < bx0) bx0 = x; if (x > bx1) bx1 = x; if (y < by0) by0 = y; if (y > by1) by1 = y;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue; const q = yy * w + xx; if (cand[q] === 1) { cand[q] = 2; st.push(q); } } }
      const bw = bx1 - bx0 + 1, bh = by1 - by0 + 1; if (bw >= o.len * 0.35 && bh >= o.len * 0.35 && n >= o.len * 0.6 && n <= bw * bh * 0.5) return true; }
    return false;
  };
  // Samme åbning aflæst flere gange (et vindue tegnet som et bånd giver både "vindue" i kanterne og et tomt "dørhul" i midten):
  // slå dem sammen til én. Den er en dør, hvis der står et dørblad ved den – ellers et vindue.
  { const same = (a, b) => a.vertical === b.vertical && Math.abs(a.vertical ? a.x - b.x : a.y - b.y) <= T * 2.5 && Math.min((a.vertical ? a.y : a.x) + a.len / 2, (b.vertical ? b.y : b.x) + b.len / 2) - Math.max((a.vertical ? a.y : a.x) - a.len / 2, (b.vertical ? b.y : b.x) - b.len / 2) >= Math.min(a.len, b.len) * 0.6;
    const out = [];
    for (const o of openings.sort((p, q) => q.len - p.len)) { const m = out.find((q) => same(q, o)); if (m) { m.kinds.add(o.kind); m.x = (m.x + o.x) / 2 * (m.vertical ? 1 : 0) + (m.vertical ? 0 : m.x); m.y = (m.y + o.y) / 2 * (m.vertical ? 0 : 1) + (m.vertical ? m.y : 0); } else out.push({ ...o, kinds: new Set([o.kind]) }); }
    openings.length = 0;
    for (const o of out) { const leaf = leafAt(o), { kinds, ...rest } = o;
      // dør med tærskel-streger aflæses som "vindue" – dørbladet afgør det. Et "vindue" på dørstørrelse med dørblad er en dør.
      const kind = kinds.has("window") ? (leaf && o.len <= big * 0.12 ? "door" : "window") : "door";
      openings.push({ ...rest, kind, leaf }); } }
  // Ude: fyld fra billedkanten gennem alt, der ikke er spærring
  const L = new Int32Array(N).fill(-2), stack = [];   // -2 = ikke besøgt, -1 = ude/spærring, ≥0 = rum
  const push = (i) => { if (L[i] === -2 && !Bw[i]) { L[i] = -1; stack.push(i); } };
  for (let x = 0; x < W; x++) { push(x); push((H - 1) * W + x); } for (let y = 0; y < H; y++) { push(y * W); push(y * W + W - 1); }
  const flood = (id) => { while (stack.length) { const i = stack.pop(), x = i % W; if (x > 0 && L[i - 1] === -2 && !Bw[i - 1]) { L[i - 1] = id; stack.push(i - 1); } if (x < W - 1 && L[i + 1] === -2 && !Bw[i + 1]) { L[i + 1] = id; stack.push(i + 1); } if (i >= W && L[i - W] === -2 && !Bw[i - W]) { L[i - W] = id; stack.push(i - W); } if (i < N - W && L[i + W] === -2 && !Bw[i + W]) { L[i + W] = id; stack.push(i + W); } } };
  flood(-1);
  const regions = []; const minArea = N * 0.0012;
  for (let i = 0; i < N; i++) {
    if (L[i] !== -2 || Bw[i]) continue; const id = regions.length; L[i] = id; stack.push(i); let before = 0; flood(id);
    let area = 0, sx = 0, sy = 0, x0 = W, x1 = 0, y0 = H, y1 = 0;
    // (tælles i ét gennemløb nedenfor – billigt nok for et par håndfulde rum)
    regions.push({ id, area, sx, sy, x0, x1, y0, y1, before });
  }
  for (let i = 0; i < N; i++) { const id = L[i]; if (id < 0) continue; const r = regions[id], x = i % W, y = (i / W) | 0; r.area++; r.sx += x; r.sy += y; if (x < r.x0) r.x0 = x; if (x > r.x1) r.x1 = x; if (y < r.y0) r.y0 = y; if (y > r.y1) r.y1 = y; }
  const keep = regions.filter((r) => r.area >= minArea && r.x1 - r.x0 > T * 3 && r.y1 - r.y0 > T * 3);
  // Hvert rum som en eller flere firkanter (L- og T-formede rum deles i bånd, hvor bredden skifter)
  const tolB = Math.max(4, Math.round(T * 1.6));
  for (const r of keep) {
    const rows = []; for (let y = r.y0; y <= r.y1; y++) { let a = -1, b = -1; for (let x = r.x0; x <= r.x1; x++) if (L[y * W + x] === r.id) { if (a < 0) a = x; b = x; } if (a >= 0) rows.push([y, a, b]); }
    const bands = []; let cur = null;
    for (const [y, a, b] of rows) { if (cur && Math.abs(a - cur.a) <= tolB && Math.abs(b - cur.b) <= tolB) { cur.y1 = y; cur.as.push(a); cur.bs.push(b); } else { cur = { y0: y, y1: y, a, b, as: [a], bs: [b] }; bands.push(cur); } }
    const med = (v) => { const s = [...v].sort((p, q) => p - q); return s[s.length >> 1]; };
    let rects = bands.filter((bd) => bd.y1 - bd.y0 + 1 >= Math.max(6, T * 2)).map((bd) => ({ x0: med(bd.as), x1: med(bd.bs) + 1, y0: bd.y0, y1: bd.y1 + 1 }));
    if (!rects.length) rects = [{ x0: r.x0, x1: r.x1 + 1, y0: r.y0, y1: r.y1 + 1 }];
    // bånd der ligger lige over hinanden med et smalt overgangsstykke imellem strækkes, så de mødes
    rects.sort((p, q) => p.y0 - q.y0); for (let i = 0; i + 1 < rects.length; i++) { const g = rects[i + 1].y0 - rects[i].y1; if (g > 0 && g <= T * 4) { const m = Math.round((rects[i].y1 + rects[i + 1].y0) / 2); rects[i].y1 = m; rects[i + 1].y0 = m; } }
    r.rects = rects; r.cx = r.sx / r.area; r.cy = r.sy / r.area;
  }
  const idOf = new Map(keep.map((r, n) => [r.id, n]));
  const label = (x, y) => { x = Math.round(x); y = Math.round(y); if (x < 0 || y < 0 || x >= W || y >= H) return -1; for (let rad = 0; rad <= T * 3; rad += 2) for (const [dx, dy] of rad ? [[rad, 0], [-rad, 0], [0, rad], [0, -rad]] : [[0, 0]]) { const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue; const id = L[yy * W + xx]; if (id >= 0 && idOf.has(id)) return idOf.get(id); } return -1; };
  // Lette rum (udestue, udhus, vinterhave): ingen tykke vægge, kun glas og stolper – så de er "åbne" ovenfor.
  // Her tæller de tynde streger (glas) også som afgrænsning, og der fyldes ud fra navnets plads. Rammer det billedkanten, er det ikke et rum.
  let B2 = null, B2src = null;
  const openRegion = (px0, py0) => {
    if (!B2) { B2 = Bw.slice(); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = y * W + x; if (!B2[i] && gray[i] < 200 && (lineH(x, y) || lineV(x, y))) B2[i] = 1; }
      const src = (B2src = B2.slice()), near = (la, lb, gap) => gap <= Gdoor && (la >= Lmin || lb >= Lmin) && la >= 2 && lb >= 2;
      const closeAny = (len, at, set) => { let runs = [], x = 0; while (x < len) { if (!at(x)) { x++; continue; } let e = x; while (e < len && at(e)) e++; runs.push([x, e - 1]); x = e; } for (let i = 0; i + 1 < runs.length; i++) { const gap = runs[i + 1][0] - runs[i][1] - 1; if (gap > 0 && near(runs[i][1] - runs[i][0] + 1, runs[i + 1][1] - runs[i + 1][0] + 1, gap)) for (let k = runs[i][1] + 1; k < runs[i + 1][0]; k++) set(k); } };
      for (let y = 0; y < H; y++) { const o = y * W; closeAny(W, (x) => src[o + x], (x) => (B2[o + x] = 1)); }
      for (let x = 0; x < W; x++) closeAny(H, (y) => src[y * W + x], (y) => (B2[y * W + x] = 1)); }
    let sx = Math.round(px0), sy = Math.round(py0); if (sx < 1 || sy < 1 || sx >= W - 1 || sy >= H - 1) return null;
    if (B2[sy * W + sx]) { let found = false; for (let r = 2; r <= T * 4 && !found; r += 2) for (const [dx, dy] of [[r, 0], [-r, 0], [0, r], [0, -r], [r, r], [-r, -r], [r, -r], [-r, r]]) { const xx = sx + dx, yy = sy + dy; if (xx > 0 && yy > 0 && xx < W - 1 && yy < H - 1 && !B2[yy * W + xx] && L[yy * W + xx] < 0) { sx = xx; sy = yy; found = true; break; } } if (!found) return null; }
    const seen = new Uint8Array(N), st = [sy * W + sx]; seen[st[0]] = 1; let area = 0, x0 = W, x1 = 0, y0 = H, y1 = 0; const maxA = N * 0.14;
    while (st.length) { const i = st.pop(), x = i % W, y = (i / W) | 0; if (x === 0 || y === 0 || x === W - 1 || y === H - 1) return null; if (++area > maxA) return null;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      for (const j of [i - 1, i + 1, i - W, i + W]) if (!seen[j] && !B2[j] && L[j] < 0) { seen[j] = 1; st.push(j); } }
    if (area < minArea || x1 - x0 < T * 3 || y1 - y0 < T * 3 || area < (x1 - x0) * (y1 - y0) * 0.55) return null;
    // Hvor stor en del af kanten er en rigtig streg (før hullerne blev lukket)? En stiplet linje om et overdækket areal er kun halvt tegnet.
    let on = 0, tot = 0; const hasInk = (x, y, vert) => { for (let d = -5; d <= 5; d++) { const xx = vert ? x + d : x, yy = vert ? y : y + d; if (xx >= 0 && yy >= 0 && xx < W && yy < H && B2src[yy * W + xx]) return true; } return false; };
    for (let x = x0; x <= x1; x += 2) { tot += 2; if (hasInk(x, y0 - 2, false)) on++; if (hasInk(x, y1 + 2, false)) on++; }
    for (let y = y0; y <= y1; y += 2) { tot += 2; if (hasInk(x0 - 2, y, true)) on++; if (hasInk(x1 + 2, y, true)) on++; }
    const solid = tot ? on / tot : 0; if (solid < 0.72) return null;
    return { x0, y0, x1: x1 + 1, y1: y1 + 1, area, solid: Math.round(solid * 100) / 100 };
  };
  // Find selv lette rum (glas og stolper) op ad huset – også når ingen har peget på dem
  const lightRooms = () => {
    let hx0 = W, hx1 = 0, hy0 = H, hy1 = 0; for (const r of keep) { hx0 = Math.min(hx0, r.x0); hx1 = Math.max(hx1, r.x1); hy0 = Math.min(hy0, r.y0); hy1 = Math.max(hy1, r.y1); }
    if (hx1 <= hx0) return []; const step = Math.max(10, T * 5), found = [];
    for (let y = hy0 + step; y < hy1; y += step) for (let x = hx0 + step; x < hx1; x += step) {
      if (L[y * W + x] >= 0 || found.some((q) => x >= q.x0 && x <= q.x1 && y >= q.y0 && y <= q.y1)) continue;
      const q = openRegion(x, y); if (q && q.area >= N * 0.004 && !found.some((o) => Math.min(o.x1, q.x1) - Math.max(o.x0, q.x0) > 0 && Math.min(o.y1, q.y1) - Math.max(o.y0, q.y0) > 0)) found.push(q); }
    return found;
  };
  return { openings, openRegion, lightRooms, regions: keep.map((r, n) => ({ id: n, area: r.area, rects: r.rects, cx: r.cx, cy: r.cy, bbox: { x0: r.x0, y0: r.y0, x1: r.x1 + 1, y1: r.y1 + 1 } })), T, W, H, label };
}

// AI'en skal kun pege på hvert rumnavn og læse målene – ikke tegne firkanter
export const LABEL_PROMPT = `Du aflæser en plantegning. Svar KUN med JSON – ingen forklaring:
{"rum":[{"navn":"Stue","x":0,"y":0,"maal":["4,00m"]}],"inventar":[{"type":"badekar","x":0,"y":0,"lodret":true}],"ude":["Overdækket"]}
Regler:
- Koordinater er heltal 0-1000: x er promille af billedets BREDDE fra venstre, y er promille af billedets HØJDE fra toppen.
- "rum": ét punkt for HVERT rumnavn, der står på tegningen – punktet er midt på selve navnet. Står "Værelse" tre steder, skal der være tre punkter. Tag alt med: gang, entré, wc, bryggers, udhus, depot.
- "maal": de mål der står trykt i samme rum, præcis som de står (fx "3,46m"). Højdeangivelser som "H:2,25m" skal IKKE med.
- "inventar": det faste inventar der er TEGNET, med midtpunkt. type er én af: badekar, bruser, toilet, haandvask, koekken, koeleskab, komfur, vask, vaskemaskine, garderobe (skab, ofte mærket "S"), seng, sofa, spisebord. "lodret": true hvis tingen er længst i billedets højde.
- Udhus, udestue, vinterhave, garage og depot ER rum og skal med i "rum" – også selv om de har glasvægge.
- "ude": kun åbne arealer uden vægge (terrasse, overdækket, carport) – de skal IKKE med i "rum".`;

const cap = (s) => { const t = String(s || "Rum").trim().toLowerCase(); return t.charAt(0).toUpperCase() + t.slice(1); };

/**
 * Sæt AI'ens navne på de fundne rum → en aflæsning, traceToModel kan bygge hus af.
 * Et åbent rum med flere navne (køkken + spisestue uden væg imellem) deles efter, hvilket navn hver firkant ligger nærmest – uden væg imellem.
 */
export function labelRegions(px, labels) {
  const pts = (labels?.rum || []).map((l) => ({ navn: cap(l.navn), x: (+l.x / 1000) * px.W, y: (+l.y / 1000) * px.H, maal: Array.isArray(l.maal) ? l.maal : [] })).filter((l) => Number.isFinite(l.x) && Number.isFinite(l.y));
  const by = px.regions.map(() => []), tabt = [];
  const lette = [];
  for (const p of pts) { const id = px.label(p.x, p.y); if (id >= 0) { by[id].push(p); continue; }
    const q = px.openRegion ? px.openRegion(p.x, p.y) : null; if (q) lette.push({ ...p, q }); else tabt.push(p.navn); }
  // Flader uden navn, der ligger helt op ad et navngivet rum uden væg imellem (køkkenbord, skab, badekar), hører til det rum
  const extra = px.regions.map(() => []), gone = new Set(), near = px.T * 0.9;
  const sideGap = (a, b) => { const ox = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0), oy = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0); if (oy > 0 && ox <= 0) return { gap: -ox, len: oy }; if (ox > 0 && oy <= 0) return { gap: -oy, len: ox }; return ox > 0 && oy > 0 ? { gap: 0, len: Math.max(ox, oy) } : null; };
  for (let pass = 0; pass < 2; pass++) px.regions.forEach((r, id) => {
    if (by[id].length || gone.has(id)) return; let best = null;
    px.regions.forEach((o, oid) => { if (oid === id || gone.has(oid) || (!by[oid].length && !extra[oid].length)) return; for (const q of r.rects) for (const k of [...o.rects, ...extra[oid]]) { const g = sideGap(q, k); if (g && g.gap <= near && g.len > px.T * 2 && (!best || g.len > best.len)) best = { oid, len: g.len }; } });
    if (best && by[best.oid].length) { extra[best.oid].push(...r.rects); gone.add(id); }
  });
  const rum = [], unavngivne = [];
  px.regions.forEach((r0, id) => {
    if (gone.has(id)) return; const r = { ...r0, rects: [...r0.rects, ...extra[id]] };
    const names = by[id]; if (!names.length) { if (r.area < px.W * px.H * 0.012) return; unavngivne.push(id); }
    const used = new Set();
    for (const q of r.rects) {
      const cx = (q.x0 + q.x1) / 2, cy = (q.y0 + q.y1) / 2;
      const inside = names.filter((p) => p.x >= q.x0 && p.x <= q.x1 && p.y >= q.y0 && p.y <= q.y1), pool = inside.length ? inside : names;
      const best = pool.length ? pool.reduce((a, b) => (Math.hypot(b.x - cx, b.y - cy) < Math.hypot(a.x - cx, a.y - cy) ? b : a)) : null;
      // mål hører til den firkant, navnet står i – ellers til den første firkant med det navn
      const mine = best && !used.has(best) && (inside.includes(best) || !names.some((p) => p === best && r.rects.some((o) => o !== q && best.x >= o.x0 && best.x <= o.x1 && best.y >= o.y0 && best.y <= o.y1)));
      if (best && mine) used.add(best);
      rum.push({ navn: best ? best.navn : "Rum", x0: (q.x0 / px.W) * 1000, y0: (q.y0 / px.H) * 1000, x1: (q.x1 / px.W) * 1000, y1: (q.y1 / px.H) * 1000, maal: best && mine ? best.maal : [], gruppe: id, vaeg: [true, true, true, true] });
    }
  });
  // Lette rum, ingen pegede på: find dem selv. Navnet tages fra AI'ens "ude"-liste, hvis den nævner et udhus/en udestue – ellers "Udestue".
  if (px.lightRooms) { const udeNavn = (labels?.ude || []).map((u) => cap(typeof u === "string" ? u : u?.navn)).find((n) => /udhus|udestue|vinterhave|garage|skur|depot|orangeri/i.test(n));
    for (const q of px.lightRooms()) { if (lette.some((p) => Math.min(p.q.x1, q.x1) - Math.max(p.q.x0, q.x0) > 0 && Math.min(p.q.y1, q.y1) - Math.max(p.q.y0, q.y0) > 0)) continue;
      const lost = tabt.findIndex((n) => /udhus|udestue|vinterhave|garage|skur|depot/i.test(n)), navn = lost >= 0 ? tabt.splice(lost, 1)[0] : udeNavn || "Udestue"; lette.push({ navn, maal: [], q }); } }
  // lette rum (glas/stolper) kommer med som egne rum og markeres, så de kan behandles som tilbygning
  lette.forEach((p, n) => rum.push({ navn: p.navn, x0: (p.q.x0 / px.W) * 1000, y0: (p.q.y0 / px.H) * 1000, x1: (p.q.x1 / px.W) * 1000, y1: (p.q.y1 / px.H) * 1000, maal: p.maal, gruppe: 1000 + n, vaeg: [true, true, true, true], let: true }));
  // Døre og vinduer dér, hvor de er tegnet: hullerne i væggene, som blev lukket for at finde rummene
  const doere = (px.openings || []).filter((o) => o.kind === "door").map((o) => ({ x: (o.x / px.W) * 1000, y: (o.y / px.H) * 1000, b: o.vertical ? (o.len / px.H) * 1000 : (o.len / px.W) * 1000, ...(o.leaf === false ? { blad: false } : {}) }));
  const vinduer = (px.openings || []).filter((o) => o.kind === "window").map((o) => ({ x: (o.x / px.W) * 1000, y: (o.y / px.H) * 1000, b: o.vertical ? (o.len / px.H) * 1000 : (o.len / px.W) * 1000 }));
  return { rum, doere, vinduer, inventar: labels?.inventar || [], ude: labels?.ude || [], fundet: px.regions.length, tabt, lette: lette.map((p) => p.navn), unavngivne: unavngivne.length, pixel: true };
}

/**
 * Ligner billedet en plantegning? Lys baggrund og mindst fire lukkede rum mellem tykke, mørke vægge.
 * Bruges til at tilbyde "Tegn den op" uden at spørge AI'en først. Fotos og tekstsider giver false.
 */
export function planLikeness(gray, W, H) {
  const N = W * H; if (!gray || gray.length < N || W < 60 || H < 60) return { plan: false, lys: 0, rum: 0 };
  let lyse = 0; for (let i = 0; i < N; i++) if (gray[i] > 185) lyse++;
  const lys = lyse / N; if (lys < 0.4) return { plan: false, lys: Math.round(lys * 100) / 100, rum: 0 };
  let px = null; try { px = roomsFromPixels(gray, W, H); } catch {}
  const rum = (px?.regions || []).filter((r) => r.area >= N * 0.004 && r.area <= N * 0.45).length;
  const huller = (px?.openings || []).length;   // døre og vinduer i væggene – det har indrammede kort og skemaer ikke
  return { plan: rum >= 4 || (rum >= 3 && huller >= 3), sikker: rum >= 4 && huller >= 4, lys: Math.round(lys * 100) / 100, rum, huller };
}
