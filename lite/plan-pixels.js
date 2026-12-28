// Find rummene på en plantegning ud fra selve billedet – uden AI.
// Væggene er de tykke, mørke streger. Dør- og vinduesåbninger lukkes, alt uden for huset fyldes ud fra billedkanten,
// og det der er tilbage er rum. AI'en skal bagefter kun sætte NAVNE på (et punkt pr. rum) – det er den god til;
// at tegne firkanter om rummene er den dårlig til.
// Rene funktioner (ingen DOM): gray = lysstyrke 0-255 pr. pixel, række for række.

/** Rum fundet i billedet: { regions: [{ id, area, rects: [{x0,y0,x1,y1}] (pixels), cx, cy }], T (vægtykkelse i px), label(x,y) → region-id eller -1 }. */
export function roomsFromPixels(gray, W, H, { dark = 0 } = {}) {
  if (dark) return laesVaegge(gray, W, H, dark);
  // Vægge tegnet som to tynde streger (byggesagstegninger) fyldes først ud, så de kan måles som de fyldte vægge.
  const hul = fyldDobbelt(gray, W, H); if (hul) { const r = laesVaegge(hul.gray, W, H, 115); if (r && r.regions.length >= 3) return { ...r, dobbeltstreg: hul.tyk }; }
  // Sorte vægge er det almindelige. Giver det ikke et hus, er væggene måske grå (mange tegneprogrammer fylder dem lysere): så prøves en lysere grænse.
  const sort = laesVaegge(gray, W, H, 115); if (sort && sort.regions.length >= 4) return sort;
  const graa = laesVaegge(gray, W, H, 185); return graa && graa.regions.length > (sort?.regions.length || 0) ? graa : sort;
}
/**
 * Vægge tegnet som to parallelle tynde streger (evt. med skravering imellem) → fyldte vægge. null, når tegningen har fyldte vægge i forvejen.
 * Husets vægtykkelser er de afstande mellem to lange streger, der går igen flest løbende meter. En tredje streg midt imellem er et vindue og fyldes ikke.
 */
export function fyldDobbelt(gray, W, H) {
  const N = W * H, big = Math.max(W, H); if (!gray || gray.length < N || W < 60 || H < 60) return null;
  const Lk = Math.max(9, Math.round(big * 0.009)), Ll = Math.round(big * 0.05), gmax = Math.round(big * 0.035), tyk = Math.max(4, Math.round(big * 0.0035));
  const D = new Uint8Array(N); for (let i = 0; i < N; i++) D[i] = gray[i] < 180 ? 1 : 0;   // tynde streger bliver grå, når billedet er lille
  // run[0] = længden af det lodrette mørke løb gennem punktet, run[1] = det vandrette
  const run = [new Uint16Array(N), new Uint16Array(N)];
  const maal = (r, n, m, idx) => { for (let j = 0; j < n; j++) { let k = 0; while (k < m) { if (!D[idx(j, k)]) { k++; continue; } let e = k; while (e < m && D[idx(j, e)]) e++; for (let q = k; q < e; q++) r[idx(j, q)] = Math.min(65535, e - k); k = e; } } };
  maal(run[0], W, H, (x, y) => y * W + x); maal(run[1], H, W, (y, x) => y * W + x);
  let fyldt = 0; for (let i = 0; i < N; i++) if (D[i]) { const t = Math.min(run[0][i], run[1][i]); if (t >= tyk && t <= gmax && Math.max(run[0][i], run[1][i]) >= Ll) fyldt += 1 / t; }   // løbende meter fyldt væg
  // Stregerne på tværs af retning r i linje j: [første, sidste] pixel for hver streg, der er mindst "min" lang
  const streger = (r, j, m, idx, min) => { const ud = []; let k = 0; while (k < m) { if (!D[idx(j, k)] || run[r][idx(j, k)] < min) { k++; continue; } let e = k; while (e < m && D[idx(j, e)] && run[r][idx(j, e)] >= min) e++; if (e - k <= tyk + 1) ud.push([k, e - 1]); k = e; } return ud; };
  const led = [[0, H, W, (y, x) => y * W + x], [1, W, H, (x, y) => y * W + x]], hist = new Float64Array(gmax + 4);
  // Kun streger, der er hinandens nærmeste, tæller (en målkæde langs facaden har facaden som nærmeste, men ikke omvendt). Tre streger med samme afstand er et vindue eller en trappe.
  for (const [r, n, m, idx] of led) for (let j = 0; j < n; j++) { const s = streger(r, j, m, idx, Ll), g = (i) => (i >= 0 && i + 1 < s.length ? s[i + 1][1] - s[i][0] + 1 : Infinity);
    for (let i = 0; i + 1 < s.length; i++) { const v = g(i), l = g(i - 1), h = g(i + 1); if (v < 4 || v > gmax || v >= l - 2 || v >= h - 2) continue; hist[v]++; } }
  const sum = hist.reduce((a, b) => a + b, 0); if (sum < big || sum < fyldt * 1.5) return null;
  const glat = (g) => (hist[g - 1] || 0) + hist[g] + (hist[g + 1] || 0), top = []; for (let g = 4; g <= gmax; g++) if (glat(g) >= sum * 0.1 && hist[g] >= (hist[g - 1] || 0) && hist[g] >= (hist[g + 1] || 0)) top.push(g);
  if (!top.length) return null;
  const vaeg = (g) => top.some((t) => Math.abs(g - t) <= 2), stoerst = top[top.length - 1], bro = stoerst + 3, F = new Uint8Array(N), alleStk = [];
  for (const [r, n, m, idx] of led) {
    // Følg hvert par streger langs væggen. Et stykke er kun væg, hvis det er LUKKET i begge ender (karm, hjørne, en anden væg eller et vindue) –
    // to tilfældige streger ved siden af hinanden (seng og væg, dørblad og skab) er åbne i enderne.
    const lukket = (j, dir, a, b) => { for (let q = -3; q <= bro; q++) { const y = j + dir * q; if (y < 0 || y >= n) return false; let c = 0; for (let k = a; k <= b; k++) if (D[idx(y, k)]) c++; if (c >= (b - a + 1) * 0.85) return true; } return false; };
    let aktive = [], glas = []; const slut = (v) => { if (v.j1 - v.j0 < 3 || !(v.vs || lukket(v.j0, -1, v.a0, v.b0)) || !(v.ve || lukket(v.j1, 1, v.a, v.b))) return; alleStk.push({ ...v, r0: r, idx, n, m, lang: v.j1 - v.j0 >= stoerst * 2 }); };
    for (let j = 0; j <= n; j++) { const s = j < n ? streger(r, j, m, idx, Lk) : [], vin = [];
      const midt = (p, q, w) => p && w && vaeg(w[1] - p[0] + 1) && Math.abs(q[0] + q[1] - p[0] - w[1]) <= 4;   // q ligger midt mellem p og w: et vindue
      for (let i = 1; i + 1 < s.length; i++) if (midt(s[i - 1], s[i], s[i + 1])) vin.push([s[i - 1][0], s[i + 1][1]]);
      const nyt = (a, b) => aktive.find((v) => Math.abs(v.a - a) <= 2 && Math.abs(v.b - b) <= 2);
      for (const [a, b] of vin) { const v = nyt(a, b); if (v) v.ve = true; const g = glas.find((q) => Math.abs(q[0] - a) <= 2 && Math.abs(q[1] - b) <= 2); if (g) g[2] = j; else glas.push([a, b, j]); }
      for (let i = 0; i + 1 < s.length; i++) { const a = s[i][0], b = s[i + 1][1]; if (!vaeg(b - a + 1) || midt(s[i], s[i + 1], s[i + 2]) || midt(s[i - 1], s[i], s[i + 1])) continue;
        const v = nyt(a, b); if (v && !v.ve) { for (let y = v.j1 + 1; y < j; y++) v.r.push([y, a, b]); v.r.push([j, a, b]); v.j1 = j; v.a = a; v.b = b; }
        else { if (v) { slut(v); aktive = aktive.filter((q) => q !== v); } aktive.push({ j0: j, j1: j, a, b, a0: a, b0: b, r: [[j, a, b]], vs: glas.some((q) => Math.abs(q[0] - a) <= 2 && Math.abs(q[1] - b) <= 2 && j - q[2] <= 6), ve: false }); } }
      aktive = aktive.filter((v) => { if (j < n && j - v.j1 <= bro) return true; slut(v); return false; }); }
    for (const v of aktive) slut(v); }
  // Korte stykker (bogstaver i et rumnavn kan ligne) tæller kun ved et vindue, på linje med en rigtig væg eller op ad en.
  const mal = (v) => { for (const [y, a, b] of v.r) for (let k = a; k <= b; k++) F[v.idx(y, k)] = 1; }, lange = alleStk.filter((v) => v.lang); lange.forEach(mal);
  const rest = alleStk.filter((v) => !v.lang), roer = (v) => { for (let y = Math.max(0, v.j0 - 4); y <= Math.min(v.n - 1, v.j1 + 4); y++) for (let k = Math.max(0, v.a - 4); k <= Math.min(v.m - 1, v.b + 4); k++) if (F[v.idx(y, k)]) return true; return false; };
  for (let gang = 0; gang < 2; gang++) for (const v of rest) if (!v.sat && (v.vs || v.ve || lange.some((q) => q.r0 === v.r0 && Math.abs(q.a - v.a) <= 2 && Math.abs(q.b - v.b) <= 2) || roer(v))) { mal(v); v.sat = true; }
  // Hjørner og samlinger: små lukkede felter op ad en fyldt væg hører til væggen
  const set = new Uint8Array(N); for (let i0 = 0; i0 < N; i0++) { if (D[i0] || F[i0] || set[i0]) continue; const st = [i0], alle = []; set[i0] = 1; let x0 = W, x1 = 0, y0 = H, y1 = 0, op = false, lille = true;
    while (st.length) { const i = st.pop(), x = i % W, y = (i / W) | 0; if (lille) alle.push(i); if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; if (x1 - x0 > stoerst + 4 || y1 - y0 > stoerst + 4) lille = false;
      for (const q of [x ? i - 1 : -1, x < W - 1 ? i + 1 : -1, i - W, i + W]) { if (q < 0 || q >= N) continue; if (F[q]) op = true; else if (!D[q] && !set[q]) { set[q] = 1; st.push(q); } } }
    if (lille && op) for (const i of alle) F[i] = 1; }
  const ud = new Uint8Array(gray); for (let i = 0; i < N; i++) if (F[i]) ud[i] = 20;
  return { gray: ud, tyk: top };
}
function laesVaegge(gray, W, H, dark) {
  const N = W * H; if (!gray || gray.length < N || W < 40 || H < 40) return null;
  const D = new Uint8Array(N); for (let i = 0; i < N; i++) D[i] = gray[i] < dark ? 1 : 0;
  // Løbelængder vandret og lodret → kun streger der er tykke i begge retninger er vægge (tekst, møbler og målstreger er tynde)
  const hr = new Uint16Array(N), vr = new Uint16Array(N);
  for (let y = 0; y < H; y++) { let x = 0; while (x < W) { if (!D[y * W + x]) { x++; continue; } let e = x; while (e < W && D[y * W + e]) e++; for (let k = x; k < e; k++) hr[y * W + k] = Math.min(65535, e - x); x = e; } }
  for (let x = 0; x < W; x++) { let y = 0; while (y < H) { if (!D[y * W + x]) { y++; continue; } let e = y; while (e < H && D[e * W + x]) e++; for (let k = y; k < e; k++) vr[k * W + x] = Math.min(65535, e - y); y = e; } }
  const thin = []; for (let i = 0; i < N; i++) if (D[i]) { const t = Math.min(hr[i], vr[i]); if (t >= 3) thin.push(t); }
  if (thin.length < 200) return null;
  thin.sort((a, b) => a - b); const T = Math.max(3, thin[Math.floor(thin.length * 0.35)]);
  // Huse tegnes ofte med tykke ydervægge og tynde indervægge (3:1). Den tyndeste vægtype findes for sig: lange, lige streger, målt i løbende meter pr. tykkelse.
  // Uden det blev indervæggene smidt væk som "tynde streger", og hele huset blev til ét rum.
  let tmin = Math.max(3, Math.round(T * 0.45)), Tint = T;
  { const langt = Math.max(20, Math.round(Math.max(W, H) * 0.03)), gulv = Math.max(3, Math.round(Math.max(W, H) * 0.003)), len = new Float64Array(T + 2);
    for (let i = 0; i < N; i++) if (D[i]) { const t = Math.min(hr[i], vr[i]); if (t >= gulv && t <= T && Math.max(hr[i], vr[i]) >= langt) len[t] += 1 / t; }
    let top = 0; for (let t = gulv; t <= T; t++) top = Math.max(top, len[t]);
    // den tyndeste tykkelse med mindst en tredjedel så mange løbende meter som den mest almindelige; ligger den mellem to pixel-trin, tages midten
    if (top > 0) for (let t = gulv; t <= T; t++) if (len[t] >= top * 0.3) { const n = t < T && len[t + 1] >= len[t] * 0.5 ? len[t + 1] : 0; Tint = Math.round((t * len[t] + (t + 1) * n) / (len[t] + n)); break; }
    tmin = Math.max(3, Math.round(Tint * 0.7)); }
  // B = spærring (vægge): alt det mørke, der kan dækkes af en helt mørk firkant på tmin × tmin. Det er tykt på begge led.
  // (Kun at kræve et langt løb vandret OG lodret gjorde krydset mellem to tynde streger – et sengehjørne, en dørbue mod et dørblad – til en lille "væg".)
  const B = new Uint8Array(N); { const k = tmin, W1 = W + 1, S = new Int32Array(W1 * (H + 1)), M = new Int32Array(W1 * (H + 1));
    for (let y = 0; y < H; y++) { let r = 0; for (let x = 0; x < W; x++) { r += D[y * W + x]; S[(y + 1) * W1 + x + 1] = S[y * W1 + x + 1] + r; } }
    for (let y = 0; y + k <= H; y++) for (let x = 0; x + k <= W; x++) if (S[(y + k) * W1 + x + k] - S[y * W1 + x + k] - S[(y + k) * W1 + x] + S[y * W1 + x] === k * k) { M[y * W1 + x]++; M[y * W1 + x + k]--; M[(y + k) * W1 + x]--; M[(y + k) * W1 + x + k]++; }
    for (let y = 0; y < H; y++) { let r = 0; for (let x = 0; x < W; x++) { r += M[y * W1 + x]; const v = r + (y ? S[(y - 1) * W1 + x] : 0); S[y * W1 + x] = v; if (v > 0) B[y * W + x] = 1; } } }
  // Husets tykkeste vægtype: den største tykkelse, der står for mindst en tiendedel af alle løbende meter væg (hjørner og samlinger er "tykke" på begge led og tæller ikke)
  let Tmax = T; { const capT = Math.max(T, Math.round(Math.max(W, H) * 0.06)), lenT = new Float64Array(capT + 2); let sum = 0;
    for (let i = 0; i < N; i++) if (D[i]) { const t = Math.min(hr[i], vr[i]); if (t >= tmin && t <= capT) { lenT[t] += 1 / t; sum += 1 / t; } }
    for (let t = capT; t > T; t--) if (lenT[t - 1] + lenT[t] + lenT[t + 1] >= sum * 0.1) { Tmax = t; break; } }
  const Ltvaer = Math.max(Math.max(14, Math.round(T * 2.2)), Math.round(Tmax * 1.8));   // en tværvæg er længere på tværs, end husets tykkeste væg er tyk
  const Lmin = Math.max(14, Math.round(T * 2.2)), big = Math.max(W, H), Gdoor = Math.max(Math.round(big * 0.1), Tint * 14), Lw = Math.max(14, Math.round(Math.min(T, Tint * 1.6) * 2.2)), Gcorner = Math.max(Math.round(big * 0.066), Tint * 14), Gwin = Math.round(big * 0.42);
  // Luk åbninger langs en linje: dør = hul mellem to vægstykker i forlængelse af hinanden; vindue = tynd streg hele vejen mellem to vægender
  const K = new Uint8Array(N);   // 1 = dørhul, 2 = vindue (til at aflæse åbningernes plads bagefter)
  // cross(k) = hvor langt det mørke rækker PÅ TVÆRS af linjen i punkt k. Et kort stykke tæller kun som tværvæg, hvis det er langt på tværs –
  // ellers er det fed tekst ("VÆRELSE") eller et dørblad, og så er hullet ikke en dør.
  const closeLine = (len, at, set, light, anyInk, cross) => {
    let runs = [], x = 0;
    while (x < len) { if (!at(x)) { x++; continue; } let e = x; while (e < len && at(e)) e++; runs.push([x, e - 1]); x = e; }
    for (let i = 0; i + 1 < runs.length; i++) {
      const [a0, a1] = runs[i], [b0, b1] = runs[i + 1], gap = b0 - a1 - 1, la = a1 - a0 + 1, lb = b1 - b0 + 1; if (gap <= 0) continue;
      // dørbladet sidder ofte fast på vægenden, så der ses et par vægtykkelser ind i stykket (dir = retningen ind i det)
      const tvaer = (l, k, dir) => { if (l >= Lmin || !cross) return true; for (let q = 0; q < Math.min(l, T * 2); q++) if (cross(k + q * dir) >= Lmin) return true; return false; };
      // "Inde i" = væggen ender i en samling: dér er den tydeligt bredere på tværs end sin egen tykkelse lidt længere inde (også når tværvæggen kun er et kort stykke mellem to døre).
      const inde = (k, dir, l) => { if (!cross) return false; let w0 = Infinity; for (let q = tmin; q < Math.min(l, Tmax * 2 + tmin); q++) w0 = Math.min(w0, cross(k - q * dir));
        const graense = Number.isFinite(w0) ? Math.min(Ltvaer, Math.max(w0 * 1.8, w0 + tmin)) : Ltvaer; for (let q = 0; q < tmin; q++) if (cross(k - q * dir) < graense) return false; return true; };
      const ia = inde(a1, 1, la), ib = inde(b0, -1, lb);
      // et rigtigt stykke væg: langt, en tværvæg – eller en kort, massiv pille (som mellem to vinduer), mindst en vægtykkelse på begge led
      const pille = (l, k, dir) => { if (l < Tint || !cross) return false; for (let q = 0; q < l; q++) if (cross(k + q * dir) < Tint) return false; return true; };
      const vaeg = (l, k, dir) => l >= Lmin || tvaer(l, k, dir) || pille(l, k, dir);
      // dør: hul mellem to vægstykker i forlængelse – eller mellem et vægstykke og en tværvæg (dør helt ude i hjørnet), hvis hullet er dør-stort.
      // Længden måles mod den TYNDE vægtype (Lw): ved en dør er der ofte kun et kort stykke væg, og tykke ydervægge må ikke gøre kravet større.
      // Ender væggen i en samling, kan "hullet" lige så godt være gangen, der krydser forbi. Det kan kun dørens tegn afgøre: hullet lukkes på prøve (3)
      // og bliver kun stående, hvis der står et dørblad eller en bue ved det.
      let ok = false, kind = 1;
      if (gap <= Gdoor && la >= Lw && lb >= Lw) { ok = true; if (ia && ib) kind = 3; }
      else if (gap <= Gcorner && gap >= Math.min(T * 3, Tint * 3.5)) { if (la >= Lw && tvaer(lb, b0, 1)) { ok = true; if (ia) kind = 3; } else if (lb >= Lw && tvaer(la, a1, -1)) { ok = true; if (ib) kind = 3; } }
      { let c = 0; for (let k = a1 + 1; k < b0; k++) if (light(k)) c++; const win = c / gap >= 0.94; if (win && gap <= Gwin && vaeg(la, a1, -1) && vaeg(lb, b0, 1)) { ok = true; kind = 2; }   // stregen skal gå fra væg til væg – et dørblad ender i det fri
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
  // Kanten af en væg ligner en tynd streg (mørkere end det, der ligger lidt væk til begge sider) – men den har væg lige ved siden af sig. En vinduesstreg har ikke.
  const nearB = (x, y, dx, dy) => { for (let d = 1; d <= 3; d++) { const x1 = x + dx * d, y1 = y + dy * d, x2 = x - dx * d, y2 = y - dy * d; if ((x1 >= 0 && y1 >= 0 && x1 < W && y1 < H && B[y1 * W + x1]) || (x2 >= 0 && y2 >= 0 && x2 < W && y2 < H && B[y2 * W + x2])) return true; } return false; };
  for (let y = 0; y < H; y++) { const o = y * W; closeLine(W, (x) => B[o + x], (x, k) => { Bw[o + x] = 1; if (!K[o + x] || (K[o + x] === 3 && k !== 3)) K[o + x] = k; }, (x) => lineH(x, y) && !nearB(x, y, 0, 1), (x) => lineH(x, y) || lineV(x, y), (x) => vr[o + x]); }
  for (let x = 0; x < W; x++) closeLine(H, (y) => B[y * W + x], (y, k) => { Bw[y * W + x] = 1; if (!K[y * W + x] || (K[y * W + x] === 3 && k !== 3)) K[y * W + x] = k; }, (y) => lineV(x, y) && !nearB(x, y, 1, 0), (y) => lineV(x, y) || lineH(x, y), (y) => hr[y * W + x]);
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
      const bw = bx1 - bx0 + 1, bh = by1 - by0 + 1; if (bw >= o.len * 0.35 && bh >= o.len * 0.35 && n >= o.len * 0.6 && n <= bw * bh * 0.5) {
        // Hvor sidder bladet? side = hvilken side af væggen det slår ud til; hinge = hvilken ende af hullet det hænger i (dér rører det væggen).
        let sp = 0, sa = 0, na = 0; const naer = T * 1.2 + o.len * 0.25;
        for (let j = 0; j < cand.length; j++) if (cand[j] === 2) { const x = X0 + (j % w), y = Y0 + ((j / w) | 0), per = (o.vertical ? x : y) - c, al = o.vertical ? y : x; sp += per; if (Math.abs(per) <= naer) { sa += al; na++; } }
        return { side: sp >= 0 ? 1 : -1, hinge: na ? (sa / na >= (o.vertical ? o.y : o.x) ? 1 : -1) : 0 }; }
      for (let j = 0; j < cand.length; j++) if (cand[j] === 2) cand[j] = 3; }
    return false;
  };
  // Dørens bue: en kvart cirkel fra hængslet med hullets bredde som radius. Den findes også, når blad og bue er tegnet med tynde streger
  // (som i de fleste tegneprogrammer), og den siger præcis, hvilken vej døren slår, og hvor hængslet sidder.
  // (også en svag, tynd streg tæller: lysere på begge sider – men ikke et farvet gulv, som er lige mørkt hele vejen)
  const svag = (x, y) => { const v = g(x, y); if (v >= 236) return false; const op = (dx, dy) => Math.max(g(x + 3 * dx, y + 3 * dy), g(x + 5 * dx, y + 5 * dy)) - v >= 14 && Math.max(g(x - 3 * dx, y - 3 * dy), g(x - 5 * dx, y - 5 * dy)) - v >= 14; return op(1, 0) || op(0, 1) || op(1, 1) || op(1, -1); };
  const blaek = (x, y) => x >= 0 && y >= 0 && x < W && y < H && !B[y * W + x] && (gray[y * W + x] < 175 ? true : svag(x, y));
  const bueAt = (o) => {
    const c = o.vertical ? o.x : o.y, mid = o.vertical ? o.y : o.x, pt = (al, per) => (o.vertical ? [Math.round(c + per), Math.round(al)] : [Math.round(al), Math.round(c + per)]);
    const score = (h, s, R) => { const tol = Math.max(3, Math.round(R * 0.12 + Tint * 0.5)), hx = mid + h * (o.len / 2); let hit = 0, tot = 0;
      for (let d = 14; d <= 80; d += 4) { const a = (d * Math.PI) / 180; if (R * Math.sin(a) < T * 0.6 + 3) continue; tot++;
        for (let r = R - tol; r <= R + tol; r++) { const [x, y] = pt(hx - h * r * Math.cos(a), s * r * Math.sin(a)); if (blaek(x, y)) { hit++; break; } } }
      if (tot < 8 || hit / tot < 0.8) return 0;
      // …og selve dørbladet: en lige streg fra hængslet vinkelret ud til buens ende. Uden det er "buen" et badekar eller et bord med runde hjørner.
      let bh = 0, bt = 0; const side = Math.max(2, Math.round(Tint * 0.5));
      for (let r = Math.round(T * 0.6 + 3); r <= R * 0.9; r++) { bt++; for (let d = -side; d <= side; d++) { const [x, y] = pt(hx + d, s * r); if (blaek(x, y)) { bh++; break; } } }
      return bt >= 4 && bh / bt >= 0.7 ? hit / tot : 0; };
    let best = null;
    for (const s of [-1, 1]) { for (const h of [-1, 1]) { const v = score(h, s, o.len); if (v >= 0.8 && (!best || v > best.v)) best = { v, side: s, hinge: h }; }
      const d1 = score(-1, s, o.len / 2), d2 = score(1, s, o.len / 2); if (o.len >= big * 0.06 && d1 >= 0.85 && d2 >= 0.85 && (!best || Math.min(d1, d2) > best.v)) best = { v: Math.min(d1, d2), side: s, hinge: 0, dobbelt: true }; }
    return best;
  };
  // Lukket på prøve (3): står der et dørblad eller en bue, er det en dør (1). Ellers åbnes hullet igen – det var gangen eller rummet, der gik forbi en vægende.
  { const seen3 = new Uint8Array(N);
    for (let i = 0; i < N; i++) { if (K[i] !== 3 || seen3[i]) continue; const st = [i], alle = []; seen3[i] = 1; let x0 = W, x1 = 0, y0 = H, y1 = 0;
      while (st.length) { const j = st.pop(), x = j % W, y = (j / W) | 0; alle.push(j); if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; for (const q of [j - 1, j + 1, j - W, j + W]) if (q >= 0 && q < N && K[q] === 3 && !seen3[q] && Math.abs((q % W) - x) <= 1) { seen3[q] = 1; st.push(q); } }
      const w = x1 - x0 + 1, h = y1 - y0 + 1, o = { x: (x0 + x1 + 1) / 2, y: (y0 + y1 + 1) / 2, len: Math.max(w, h), vertical: h > w }, doer = Math.min(w, h) >= 2 && !!(bueAt(o) || leafAt(o));
      for (const j of alle) { if (doer) K[j] = 1; else { K[j] = 0; Bw[j] = 0; } } } }
  // Åbningerne selv: sammenhængende lukkede stykker = én dør eller ét vindue, med plads og længde
  const openings = []; { const seenK = new Uint8Array(N);
    for (let i = 0; i < N; i++) { if (!K[i] || seenK[i]) continue; const kind = K[i], st = [i]; seenK[i] = 1; let x0 = W, x1 = 0, y0 = H, y1 = 0, n = 0;
      while (st.length) { const j = st.pop(), x = j % W, y = (j / W) | 0; n++; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; for (const q of [j - 1, j + 1, j - W, j + W]) if (q >= 0 && q < N && K[q] === kind && !seenK[q] && Math.abs((q % W) - x) <= 1) { seenK[q] = 1; st.push(q); } }
      const w = x1 - x0 + 1, h = y1 - y0 + 1, len = Math.max(w, h), thick = Math.min(w, h); // et vindue tegnet som to-tre tynde streger i væggen giver én tynd stribe pr. streg – de samles nedenfor
      if ((kind === 1 && thick < Math.max(2, Math.min(T, Tint * 1.5) * 0.4)) || len < Math.min(T, Tint * 1.5) * 2.5 || n < len * thick * 0.5) continue;
      // en dør er 60-110 cm bred; kortere huller er tegnefejl i vægsamlinger, længere er åbne overgange mellem rum
      // (målt mod den tynde væg og ikke mod billedets størrelse: på et langt hus fylder en dør under 4 % af billedet. Brede huller uden dørblad er åbne overgange og kommer med som sådan.)
      if (kind === 1 && len < Math.max(Tint * 3.5, Math.min(big * 0.04, Tint * 5))) continue; if (kind === 2 && len < Math.max(big * 0.018, Tint * 2.5)) continue;
      openings.push({ kind: kind === 1 ? "door" : "window", x: (x0 + x1 + 1) / 2, y: (y0 + y1 + 1) / 2, len, vertical: h > w }); } }
  // Samme åbning aflæst flere gange (et vindue tegnet som et bånd giver både "vindue" i kanterne og et tomt "dørhul" i midten):
  // slå dem sammen til én. Den er en dør, hvis der står et dørblad ved den – ellers et vindue.
  { const same = (a, b) => a.vertical === b.vertical && Math.abs(a.vertical ? a.x - b.x : a.y - b.y) <= T * 2.5 && Math.min((a.vertical ? a.y : a.x) + a.len / 2, (b.vertical ? b.y : b.x) + b.len / 2) - Math.max((a.vertical ? a.y : a.x) - a.len / 2, (b.vertical ? b.y : b.x) - b.len / 2) >= Math.min(a.len, b.len) * 0.6;
    const out = [];
    for (const o of openings.sort((p, q) => q.len - p.len)) { const m = out.find((q) => same(q, o)); if (m) { m.kinds.add(o.kind); m.x = (m.x + o.x) / 2 * (m.vertical ? 1 : 0) + (m.vertical ? 0 : m.x); m.y = (m.y + o.y) / 2 * (m.vertical ? 0 : 1) + (m.vertical ? m.y : 0); } else out.push({ ...o, kinds: new Set([o.kind]) }); }
    openings.length = 0;
    for (const o of out) { const bue = o.len <= big * 0.13 ? bueAt(o) : null, blad = bue || leafAt(o), leaf = !!blad, { kinds, ...rest } = o;
      // dør med tærskel-streger aflæses som "vindue" – dørbladet afgør det. Et "vindue" på dørstørrelse med dørblad er en dør.
      const kind = kinds.has("window") ? (leaf && o.len <= big * 0.12 ? "door" : "window") : "door";
      openings.push({ ...rest, kind, leaf, ...(blad && blad.side ? { side: blad.side, hinge: blad.hinge || 0 } : {}), ...(bue?.dobbelt ? { dobbelt: true } : {}) }); } }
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
    // Vægtykkelsen målt uden for hver af firkantens fire sider (venstre, top, højre, bund). 0 = ingen væg dér (rummet fortsætter).
    const capT = T * 6, medi = (v) => { if (!v.length) return 0; v.sort((p, q) => p - q); return v[v.length >> 1]; };
    // Langs et vindue er "væggen" kun vinduets streger, og ved en tværvæg er den alt for tyk. Den rigtige tykkelse er den tykkeste, som mindst hver sjette måling er enig om.
    const tykkest = (alle) => { const v = alle.filter((k) => k >= 0); if (v.length < Math.max(2, alle.length * 0.1)) return alle.length ? -1 : 0; const nul = v.filter((k) => !k).length; if (nul > v.length * 0.6) return 0; let best = 0; for (const k of new Set(v)) { if (!k || k <= best) continue; const n = v.filter((q) => Math.abs(q - k) <= 1).length; if (n >= Math.max(2, v.length / 6)) best = k; }
      if (!best) return medi(v); const naer = v.filter((q) => Math.abs(q - best) <= 1); return medi(naer); };
    const run = (x, y, dx, dy) => { let k = -3; for (; k <= 3; k++) { const xx = x + dx * k, yy = y + dy * k; if (xx < 0 || yy < 0 || xx >= W || yy >= H) return 0; if (Bw[yy * W + xx]) { if (K[yy * W + xx]) return -1; break; } } if (k > 3) return 0;   // -1: her er en dør eller et vindue – ingen fuld væg at måle
      let n = 0; for (;;) { const xx = x + dx * (k + n), yy = y + dy * (k + n); if (xx < 0 || yy < 0 || xx >= W || yy >= H || !Bw[yy * W + xx] || n >= capT) break; n++; } return n; };
    for (const q of rects) { const hgt = q.y1 - q.y0, wid = q.x1 - q.x0, py = Math.min(Math.max(1, Math.round(hgt * 0.15)), 2), pxm = Math.min(Math.max(1, Math.round(wid * 0.15)), 2), sy = Math.max(1, Math.round(hgt / 40)), sx2 = Math.max(1, Math.round(wid / 40)), l = [], t = [], rr = [], b = [];
      for (let y = q.y0 + py; y < q.y1 - py; y += sy) { l.push(run(q.x0 - 1, y, -1, 0)); rr.push(run(q.x1, y, 1, 0)); }
      for (let x = q.x0 + pxm; x < q.x1 - pxm; x += sx2) { t.push(run(x, q.y0 - 1, 0, -1)); b.push(run(x, q.y1, 0, 1)); }
      q.tyk = [tykkest(l), tykkest(t), tykkest(rr), tykkest(b)]; }
    r.rects = rects; r.cx = r.sx / r.area; r.cy = r.sy / r.area;
  }
  // En side, der er glas i hele rummets bredde, har ingen fuld vægtykkelse at måle: den får tykkelsen fra den samme væglinje ved et andet rum – ellers husets almindelige.
  { const alle = keep.flatMap((r) => r.rects), tynd = Tint * 0.6, kant = (q, i) => [q.x0, q.y0, q.x1, q.y1][i];
    // (det samme gælder en side, der er dør i hele bredden: -1. Uden nabo på samme linje: tynd væg, hvis der ligger et rum på den anden side – ellers husets tykkeste.)
    const bagved = (q, i) => { const d = Math.round(Tmax * 1.5) + 2, x = i === 0 ? q.x0 - d : i === 2 ? q.x1 + d : (q.x0 + q.x1) >> 1, y = i === 1 ? q.y0 - d : i === 3 ? q.y1 + d : (q.y0 + q.y1) >> 1; return x >= 0 && y >= 0 && x < W && y < H && L[y * W + x] >= 0; };
    for (const q of alle) q.tyk.forEach((v, i) => { if (!v || v >= tynd) return; let best = 0; for (const o of alle) if (o !== q && o.tyk[i] >= tynd && Math.abs(kant(o, i) - kant(q, i)) <= T) best = Math.max(best, o.tyk[i]); q.tyk[i] = best || (v < 0 ? (bagved(q, i) ? Tint : Tmax) : T); }); }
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
  return { openings, openRegion, lightRooms, regions: keep.map((r, n) => ({ id: n, area: r.area, rects: r.rects, cx: r.cx, cy: r.cy, bbox: { x0: r.x0, y0: r.y0, x1: r.x1 + 1, y1: r.y1 + 1 } })), T, Tint, W, H, label };
}

/**
 * Ret et skævt billede op (en scanning eller et foto af et papir ligger sjældent helt lige). Væggene skal være vandrette og lodrette, før de kan måles.
 * Vinklen findes dér, hvor de mørke streger samler sig skarpest i rækker og kolonner. Returnerer { gray, vinkel (grader, 0 = lå lige), punkt(x, y) → samme sted i det rettede billede }.
 */
export function retOp(gray, W, H, { maks = 8 } = {}) {
  const ens = { gray, vinkel: 0, punkt: (x, y) => [x, y] }, N = W * H; if (!gray || gray.length < N || W < 60 || H < 60) return ens;
  const f = Math.max(1, Math.ceil(Math.max(W, H) / 600)), xs = [], ys = [], cx = W / 2, cy = H / 2;
  for (let y = 0; y < H; y += f) for (let x = 0; x < W; x += f) if (gray[y * W + x] < 115) { xs.push((x - cx) / f); ys.push((y - cy) / f); }
  if (xs.length < 200) return ens;
  const R = Math.ceil(Math.hypot(W, H) / f / 2) + 2, hr = new Int32Array(2 * R + 1), hc = new Int32Array(2 * R + 1);
  const score = (deg) => { const a = (deg * Math.PI) / 180, c = Math.cos(a), sn = Math.sin(a); hr.fill(0); hc.fill(0);
    for (let i = 0; i < xs.length; i++) { hr[Math.round(xs[i] * sn + ys[i] * c) + R]++; hc[Math.round(xs[i] * c - ys[i] * sn) + R]++; }
    let v = 0; for (let i = 0; i <= 2 * R; i++) v += hr[i] * hr[i] + hc[i] * hc[i]; return v; };
  let best = 0, bs = score(0); const s0 = bs;
  for (let d = -maks; d <= maks; d += 0.5) { const v = score(d); if (v > bs) { bs = v; best = d; } }
  for (let d = best - 0.45, e = best + 0.45; d <= e; d += 0.05) { const v = score(d); if (v > bs) { bs = v; best = d; } }
  best = Math.round(best * 100) / 100;
  if (Math.abs(best) < 0.2 || bs < s0 * 1.08) return ens;   // ligger lige nok – eller der er ingen tydelig retning
  const a = (best * Math.PI) / 180, c = Math.cos(a), sn = Math.sin(a), out = new Uint8Array(N).fill(255);
  for (let Y = 0; Y < H; Y++) { const dy = Y - cy; for (let X = 0; X < W; X++) { const dx = X - cx, x = dx * c + dy * sn + cx, y = -dx * sn + dy * c + cy, x0 = Math.floor(x), y0 = Math.floor(y);
      if (x0 < 0 || y0 < 0 || x0 >= W - 1 || y0 >= H - 1) continue; const fx = x - x0, fy = y - y0, i = y0 * W + x0;
      out[Y * W + X] = (gray[i] * (1 - fx) + gray[i + 1] * fx) * (1 - fy) + (gray[i + W] * (1 - fx) + gray[i + W + 1] * fx) * fy + 0.5; } }
  return { gray: out, vinkel: best, punkt: (x, y) => [(x - cx) * c - (y - cy) * sn + cx, (x - cx) * sn + (y - cy) * c + cy] };
}
/** AI'ens punkter (promille af det oprindelige billede) flyttet med over i det rettede billede. */
export function drejNavne(lab, ret, W, H) {
  if (!lab || !ret?.vinkel) return lab; const flyt = (p) => { if (!p || !Number.isFinite(+p.x) || !Number.isFinite(+p.y)) return p; const [x, y] = ret.punkt((+p.x / 1000) * W, (+p.y / 1000) * H); return { ...p, x: (x / W) * 1000, y: (y / H) * 1000 }; };
  return { ...lab, rum: (lab.rum || []).map(flyt), inventar: (lab.inventar || []).map(flyt) };
}

// AI'en skal kun pege på hvert rumnavn og læse målene – ikke tegne firkanter
export const LABEL_PROMPT = `Du aflæser en plantegning. Svar KUN med JSON – ingen forklaring:
{"rum":[{"navn":"Stue","x":0,"y":0,"maal":["4,00m"],"m2":"27,8"}],"inventar":[{"type":"badekar","x":0,"y":0,"lodret":true}],"ude":["Overdækket"]}
Regler:
- Koordinater er heltal 0-1000: x er promille af billedets BREDDE fra venstre, y er promille af billedets HØJDE fra toppen.
- "rum": ét punkt for HVERT rumnavn, der står på tegningen – punktet er midt på selve navnet. Står "Værelse" tre steder, skal der være tre punkter. Tag alt med: gang, entré, wc, bryggers, udhus, depot.
- "maal": de mål der står trykt i samme rum, præcis som de står (fx "3,46m"). Højdeangivelser som "H:2,25m" skal IKKE med.
- "m2": rummets areal, hvis det står trykt ved navnet (fx "27,8 m²" → "27,8"). Står det ikke, udelades feltet. Gæt aldrig.
- "inventar": det faste inventar der er TEGNET, med midtpunkt. type er én af: badekar, bruser, toilet, haandvask, koekken, koeleskab, komfur, vask, vaskemaskine, garderobe (skab, ofte mærket "S"), seng, sofa, spisebord. "lodret": true hvis tingen er længst i billedets højde.
- Udhus, udestue, vinterhave, garage og depot ER rum og skal med i "rum" – også selv om de har glasvægge.
- "ude": kun åbne arealer uden vægge (terrasse, overdækket, carport) – de skal IKKE med i "rum".`;

const cap = (s) => { const t = String(s || "Rum").trim().toLowerCase(); return t.charAt(0).toUpperCase() + t.slice(1); };

/**
 * Sæt AI'ens navne på de fundne rum → en aflæsning, traceToModel kan bygge hus af.
 * Et åbent rum med flere navne (køkken + spisestue uden væg imellem) deles efter, hvilket navn hver firkant ligger nærmest – uden væg imellem.
 */
export function labelRegions(px, labels) {
  const tal = (v) => { const n = parseFloat(String(v ?? "").replace(/\s/g, "").replace(",", ".")); return Number.isFinite(n) && n > 0.5 && n < 2000 ? n : 0; };
  const pts = (labels?.rum || []).map((l) => ({ navn: cap(l.navn), x: (+l.x / 1000) * px.W, y: (+l.y / 1000) * px.H, maal: Array.isArray(l.maal) ? l.maal : [], m2: tal(l.m2 ?? l.areal) })).filter((l) => Number.isFinite(l.x) && Number.isFinite(l.y));
  const by = px.regions.map(() => []), tabt = [];
  const lette = [];
  for (const p of pts) { const id = px.label(p.x, p.y); if (id >= 0) { by[id].push(p); continue; }
    const q = px.openRegion ? px.openRegion(p.x, p.y) : null; if (q) lette.push({ ...p, q }); else tabt.push(p.navn); }
  // Flader uden navn, der ligger helt op ad et navngivet rum uden væg imellem (køkkenbord, skab, badekar), hører til det rum
  const extra = px.regions.map(() => []), extraA = px.regions.map(() => 0), gone = new Set(), near = px.T * 0.9;
  const sideGap = (a, b) => { const ox = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0), oy = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0); if (oy > 0 && ox <= 0) return { gap: -ox, len: oy }; if (ox > 0 && oy <= 0) return { gap: -oy, len: ox }; return ox > 0 && oy > 0 ? { gap: 0, len: Math.max(ox, oy) } : null; };
  for (let pass = 0; pass < 2; pass++) px.regions.forEach((r, id) => {
    if (by[id].length || gone.has(id)) return; let best = null;
    px.regions.forEach((o, oid) => { if (oid === id || gone.has(oid) || (!by[oid].length && !extra[oid].length)) return; for (const q of r.rects) for (const k of [...o.rects, ...extra[oid]]) { const g = sideGap(q, k); if (g && g.gap <= near && g.len > px.T * 2 && (!best || g.len > best.len)) best = { oid, len: g.len }; } });
    if (best && by[best.oid].length) { extra[best.oid].push(...r.rects); extraA[best.oid] += r.area; gone.add(id); }
  });
  const rum = [], unavngivne = [];
  px.regions.forEach((r0, id) => {
    if (gone.has(id)) return; const r = { ...r0, rects: [...r0.rects, ...extra[id]] };
    // Et lukket rum uden navn (skab, depot, teknik) er stadig et rum, når det er stort nok til at stå i: mindst et par dørbredder på hver led.
    // Smalle sprækker (hulrum i en dobbeltvæg, en skorsten) er det ikke.
    const names = by[id]; if (!names.length) { const bb = r0.bbox || r0.rects[0], smal = Math.min(bb.x1 - bb.x0, bb.y1 - bb.y0) < (px.Tint || px.T) * 6;
      if (r.area < px.W * px.H * 0.012 && (smal || r.area < px.W * px.H * 0.002 || !pts.length)) return; unavngivne.push(id); }
    const used = new Set(), hu = 1000 / px.H;   // hu: pixels → promille af billedets højde (den enhed, modellen regnes i)
    // Det trykte areal gælder hele rummet. Står der areal ved alle navnene i et åbent rum, er det summen.
    const m2 = names.length && names.every((p) => p.m2) ? names.reduce((a, p) => a + p.m2, 0) : 0; let m2sat = false;
    for (const q of r.rects) {
      const cx = (q.x0 + q.x1) / 2, cy = (q.y0 + q.y1) / 2;
      const inside = names.filter((p) => p.x >= q.x0 && p.x <= q.x1 && p.y >= q.y0 && p.y <= q.y1), pool = inside.length ? inside : names;
      const best = pool.length ? pool.reduce((a, b) => (Math.hypot(b.x - cx, b.y - cy) < Math.hypot(a.x - cx, a.y - cy) ? b : a)) : null;
      // mål hører til den firkant, navnet står i – ellers til den første firkant med det navn
      const mine = best && !used.has(best) && (inside.includes(best) || !names.some((p) => p === best && r.rects.some((o) => o !== q && best.x >= o.x0 && best.x <= o.x1 && best.y >= o.y0 && best.y <= o.y1)));
      if (best && mine) used.add(best);
      // Kanterne lægges MIDT i væggene (den målte tykkelse), så naborum mødes præcist, og ydervæggen står, hvor den er tegnet.
      // De indvendige mål (iw × ih, væg til væg) og arealet gemmes for sig – det er dem, de trykte mål passer til.
      const k = q.tyk || [0, 0, 0, 0], bb = r0.bbox || q;
      rum.push({ navn: best ? best.navn : "Rum", x0: ((q.x0 - k[0] / 2) / px.W) * 1000, y0: ((q.y0 - k[1] / 2) / px.H) * 1000, x1: ((q.x1 + k[2] / 2) / px.W) * 1000, y1: ((q.y1 + k[3] / 2) / px.H) * 1000, maal: best && mine ? best.maal : [], gruppe: id, vaeg: [true, true, true, true],
        ...(q.tyk ? { tyk: k.map((v) => v * hu), iw: (bb.x1 - bb.x0) * hu, ih: (bb.y1 - bb.y0) * hu } : {}), ...(m2 && !m2sat ? { m2, ia: (r0.area + extraA[id]) * hu * hu } : {}) }); m2sat = true;
    }
  });
  // Lette rum, ingen pegede på: find dem selv. Navnet tages fra AI'ens "ude"-liste, hvis den nævner et udhus/en udestue – ellers "Udestue".
  if (px.lightRooms) { const udeNavn = (labels?.ude || []).map((u) => cap(typeof u === "string" ? u : u?.navn)).find((n) => /udhus|udestue|vinterhave|garage|skur|depot|orangeri/i.test(n));
    for (const q of px.lightRooms()) { if (lette.some((p) => Math.min(p.q.x1, q.x1) - Math.max(p.q.x0, q.x0) > 0 && Math.min(p.q.y1, q.y1) - Math.max(p.q.y0, q.y0) > 0)) continue;
      const lost = tabt.findIndex((n) => /udhus|udestue|vinterhave|garage|skur|depot/i.test(n)), navn = lost >= 0 ? tabt.splice(lost, 1)[0] : udeNavn || "Udestue"; lette.push({ navn, maal: [], q }); } }
  // lette rum (glas/stolper) kommer med som egne rum og markeres, så de kan behandles som tilbygning
  lette.forEach((p, n) => rum.push({ navn: p.navn, x0: (p.q.x0 / px.W) * 1000, y0: (p.q.y0 / px.H) * 1000, x1: (p.q.x1 / px.W) * 1000, y1: (p.q.y1 / px.H) * 1000, maal: p.maal, gruppe: 1000 + n, vaeg: [true, true, true, true], let: true }));
  // Døre og vinduer dér, hvor de er tegnet: hullerne i væggene, som blev lukket for at finde rummene
  const doere = (px.openings || []).filter((o) => o.kind === "door").map((o) => ({ x: (o.x / px.W) * 1000, y: (o.y / px.H) * 1000, b: o.vertical ? (o.len / px.H) * 1000 : (o.len / px.W) * 1000, lodret: !!o.vertical, ...(o.leaf === false ? { blad: false } : {}), ...(o.side ? { s: o.side, h: o.hinge || 0 } : {}), ...(o.dobbelt ? { dobbelt: true } : {}) }));
  // Bredden på en almindelig dør (medianen af hullerne med dørblad) – bruges som målestok, når der ingen mål står på tegningen
  const dl = (px.openings || []).filter((o) => o.kind === "door" && o.leaf && !o.dobbelt).map((o) => o.len).sort((a, b) => a - b), doerB = dl.length >= 3 ? (dl[dl.length >> 1] * 1000) / px.H : 0;
  const vinduer = (px.openings || []).filter((o) => o.kind === "window").map((o) => ({ x: (o.x / px.W) * 1000, y: (o.y / px.H) * 1000, b: o.vertical ? (o.len / px.H) * 1000 : (o.len / px.W) * 1000, lodret: !!o.vertical }));
  return { rum, doere, vinduer, inventar: labels?.inventar || [], ude: labels?.ude || [], fundet: px.regions.length, tabt, lette: lette.map((p) => p.navn), unavngivne: unavngivne.length, pixel: true, px1: 1000 / px.H, snap: ((px.Tint || px.T) * 0.5 * 1000) / px.H, ...(doerB ? { doerB } : {}) };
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
