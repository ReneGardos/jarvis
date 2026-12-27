// Kameraet i 3D: drej, flyt, zoom og vrid med fingre, pen, mus og pegefelt.
// Regnestykkerne er rene funktioner (testes i node). Kameraet er { az, el, dist, tx, ty, tz }: vinkel rundt, vinkel op, afstand og det punkt, der kigges på (mm).
// Det punkt, man rører ved, bliver under fingeren – ved zoom, flytning og vrid, og også ved drejning, når man er tæt på.

const klem = (v, a, b) => Math.max(a, Math.min(b, v)), plus = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k], minus = (a, b) => plus(a, b, -1), prik = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const EL_MIN = 0.03, EL_MAX = Math.PI / 2 - 0.001;

/** Kameraets akser: hoejre, op og bag (fra målet mod kameraet). */
export function akser(az, el) {
  const bag = [Math.cos(az) * Math.cos(el), Math.sin(el), Math.sin(az) * Math.cos(el)], hoejre = [Math.sin(az), 0, -Math.cos(az)];
  return { bag, hoejre, op: [bag[1] * hoejre[2] - bag[2] * hoejre[1], bag[2] * hoejre[0] - bag[0] * hoejre[2], bag[0] * hoejre[1] - bag[1] * hoejre[0]] };
}
const maal = (s) => [s.tx, s.ty, s.tz], med = (s, T, x = {}) => ({ ...s, tx: T[0], ty: T[1], tz: T[2], ...x });
export const kameraSted = (s) => plus(maal(s), akser(s.az, s.el).bag, s.dist);
/** Hvor på billedet ligger punktet? [x, y] i brøkdele af halvdelen af billedhøjden, og dybden i mm. */
export function paaBillede(s, P, fov) { const A = akser(s.az, s.el), v = minus(P, kameraSted(s)), dyb = -prik(v, A.bag), h = Math.tan(fov / 2) * dyb; return [prik(v, A.hoejre) / h, prik(v, A.op) / h, dyb]; }

/** Drej om punktet P (null = om målet). P bliver på samme sted på skærmen. */
export function drej(s, daz, del, P = null) {
  const az = s.az + daz, el = klem(s.el + del, EL_MIN, EL_MAX); if (!P) return { ...s, az, el };
  const A = akser(s.az, s.el), v = minus(P, maal(s)), l = [prik(v, A.hoejre), prik(v, A.op), prik(v, A.bag)], B = akser(az, el);
  return med(s, minus(P, plus(plus(plus([0, 0, 0], B.hoejre, l[0]), B.op, l[1]), B.bag, l[2])), { az, el });
}
/** Zoom ind mod punktet P: f < 1 er tættere på. */
export function zoom(s, f, P = null, min = 1200, max = 1e6) { const dist = klem(s.dist * f, min, max), k = dist / s.dist; return P ? med(s, plus(P, minus(maal(s), P), k), { dist }) : { ...s, dist }; }
/** Flyt med fingeren (dx, dy i skærmpunkter). mm = hvor mange mm ét punkt er ved det, man rører. langsJorden: op og ned glider hen over jorden i stedet for op i luften. */
export function flyt(s, dx, dy, mm, langsJorden) {
  const A = akser(s.az, s.el), T = plus(maal(s), A.hoejre, -dx * mm);
  return med(s, langsJorden ? plus(T, [Math.cos(s.az), 0, Math.sin(s.az)], (-dy * mm) / Math.max(0.35, Math.sin(s.el))) : plus(T, [0, 1, 0], (dy * mm) / Math.max(0.35, Math.cos(s.el))));
}
/** Hold huset i nærheden og kameraet over jorden. g = { x0, x1, z0, z1, hoej }. */
export function hold(s, g) {
  const T = [klem(s.tx, g.x0, g.x1), klem(s.ty, -400, g.hoej), klem(s.tz, g.z0, g.z1)], y = T[1] + Math.sin(s.el) * s.dist; if (y < 250) T[1] += 250 - y; return med(s, T);
}
/** Forskellen mellem to vinkler, altid den korte vej rundt. */
export const vinkel = (a, b) => { let d = a - b; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d; };

/**
 * Styringen på lærredet.
 * v: { cv, cam, signal, rolig, hent(), saet(s, i bevægelse), greb(x, y) → [x, y, z] | null, graenser, min, max(), hele() = afstanden, hvor hele huset ses, stop(), busy(), laast(), walk(), kig(dyaw, dpitch), gaa(frem, side), gaaTil(x, y), naermere(x, y), rolige(on) }
 */
export function mountKamera(v) {
  const { cv } = v, on = { signal: v.signal }, F = new Map(), alle = new Map(); let raf = 0, G = null, spor = [], glid = 0, tryk = null, ned = null, hjul = null;
  Object.assign(cv.style, { touchAction: "none", userSelect: "none", webkitUserSelect: "none", webkitTouchCallout: "none" });
  const stop = () => { cancelAnimationFrame(glid); glid = 0; }, nu = () => performance.now(), H = () => cv.clientHeight || 1;
  const midte = (l) => [l.reduce((n, p) => n + p.x, 0) / l.length, l.reduce((n, p) => n + p.y, 0) / l.length];
  const mmPr = (s, P) => (2 * Math.tan((v.cam.fov * Math.PI) / 360) * (P ? Math.max(500, paaBillede(s, P, (v.cam.fov * Math.PI) / 180)[2]) : s.dist)) / H();
  /** Fingrene er lige sat, løftet eller skiftet: mål alt herfra, så intet hopper. */
  const start = (gem) => {
    cancelAnimationFrame(raf); raf = 0; spor = []; const l = [...F.values()].slice(0, 2); if (!l.length) { G = null; return; }
    const [x, y] = midte(l), s = v.hent(), to = l.length === 2, naer = s.dist < v.hele() * 0.72, flytter = l[0].b === 2 || l[0].b === 1 || l[0].shift, P = gem !== undefined ? gem : v.walk() || (!to && !naer && !flytter) ? null : v.greb(x, y);
    G = { n: l.length, x, y, s, P, d: to ? Math.hypot(l[0].x - l[1].x, l[0].y - l[1].y) : 0, v: to ? Math.atan2(l[1].y - l[0].y, l[1].x - l[0].x) : 0, vrid: 0, vrider: false, jord: s.el > 0.3, mus: l[0].t === "mouse", flytter, naer };
  };
  const billede = () => {
    raf = 0; if (!G || v.laast()) return; const l = [...F.values()].slice(0, 2); if (l.length !== G.n) return start();
    const [x, y] = midte(l), dx = x - G.x, dy = y - G.y; if (!dx && !dy && G.n === 1) return; G.x = x; G.y = y; let s = v.hent(); const t = nu();
    if (G.n === 1) {
      if (v.walk()) { const k = 1.15 / Math.min(560, H()); v.kig(-dx * k, dy * k); spor.push([t, dx, dy]); return; }   // man tager fat i billedet, som i et gadebillede
      if (G.flytter) s = flyt(s, dx, dy, mmPr(s, G.P), G.jord);
      else { const k = Math.PI / klem(cv.clientWidth, 340, 560); s = drej(s, dx * k, dy * k * 0.85, G.naer ? G.P : null); }
      spor.push([t, dx, dy]);
    } else {
      const d = Math.max(24, Math.hypot(l[0].x - l[1].x, l[0].y - l[1].y)), w = Math.atan2(l[1].y - l[0].y, l[1].x - l[0].x), dv = vinkel(w, G.v), f = Math.max(24, G.d) / d; G.d = d; G.v = w;
      if (v.walk()) { v.gaa((1 / f - 1) * 5200 - dy * 9, -dx * 5); spor.push([t, 0, 0]); return; }
      s = flyt(s, dx, dy, mmPr(s, G.P), G.jord); s = zoom(s, f, G.P, v.min, v.max());
      // Vrid virker først efter et tydeligt vrid, så et almindeligt knib ikke drejer huset
      G.vrid += dv; if (!G.vrider && Math.abs(G.vrid) > 0.16) G.vrider = true; else if (G.vrider) s = drej(s, -dv, 0, G.P);
      spor.push([t, dx, dy]);
    }
    if (spor.length > 12) spor.shift(); v.saet(hold(s, v.graenser), true);
  };
  const tegn = () => { if (!raf) raf = requestAnimationFrame(billede); };
  /** Slipper man i fart, løber bevægelsen blødt ud. Holdt man fingeren stille først, står billedet. */
  const loeb = (g) => {
    const t = nu(), l = spor.filter((p) => t - p[0] < 90); if (v.rolig || !g || l.length < 2) return v.rolige(true); const T = Math.max(16, t - l[0][0]); let vx = l.reduce((n, p) => n + p[1], 0) / T, vy = l.reduce((n, p) => n + p[2], 0) / T, f0 = t; if (Math.hypot(vx, vy) < 0.12 || t - l[l.length - 1][0] > 60) return v.rolige(true);
    const q = Math.min(1, 2.4 / Math.hypot(vx, vy)); vx *= q; vy *= q;
    const tick = () => { const n = nu(), dt = Math.min(40, n - f0); f0 = n; const e = Math.exp(-dt / 190); vx *= e; vy *= e; if (Math.hypot(vx, vy) < 0.012) { glid = 0; return v.rolige(true); }
      const dx = vx * dt, dy = vy * dt; if (v.walk()) { const k = 1.15 / Math.min(560, H()); v.kig(-dx * k, dy * k); } else { let s = v.hent(); if (g.n === 2 || g.flytter) s = flyt(s, dx, dy, mmPr(s, g.P), g.jord); else { const k = Math.PI / klem(cv.clientWidth, 340, 560); s = drej(s, dx * k, dy * k * 0.85, g.naer ? g.P : null); } v.saet(hold(s, v.graenser), true); }
      glid = requestAnimationFrame(tick); }; glid = requestAnimationFrame(tick);
  };
  const punkt = (e) => ({ x: e.clientX, y: e.clientY, b: e.button, shift: e.shiftKey, t: e.pointerType });
  // Alle fingre følges fra starten, også når et møbel er grebet: sættes en finger mere, kan zoom tage over
  cv.addEventListener("pointerdown", (e) => { alle.set(e.pointerId, punkt(e)); }, { ...on, capture: true });
  const slip = (e) => { alle.delete(e.pointerId); if (!F.delete(e.pointerId)) return; const g = G; if (raf) { cancelAnimationFrame(raf); raf = 0; }
    if (F.size) { start(); if (g?.n === 2 && G) G.vent = true; return; }   // to fingre slippes sjældent helt samtidig: den sidste må ikke rykke huset
    G = null; const kort = ned && ned.n === 1 && e.timeStamp - ned.t < 260 && Math.hypot(e.clientX - ned.x, e.clientY - ned.y) < 9 && e.type === "pointerup"; if (!kort) { tryk = null; return g?.vent ? v.rolige(true) : loeb(g); }
    v.rolige(true); if (v.busy() && !v.walk()) return;
    if (tryk && ned.t - tryk.t < 330 && Math.hypot(e.clientX - tryk.x, e.clientY - tryk.y) < 30) { tryk = null; return v.walk() ? null : v.naermere(e.clientX, e.clientY); }
    tryk = { t: e.timeStamp, x: e.clientX, y: e.clientY }; if (v.walk() && !v.busy(true)) v.gaaTil(e.clientX, e.clientY); };
  cv.addEventListener("contextmenu", (e) => e.preventDefault(), on);
  cv.addEventListener("pointerdown", (e) => { if (v.laast()) return; try { cv.setPointerCapture(e.pointerId); } catch {} stop(); v.stop(); F.set(e.pointerId, punkt(e)); ned = { t: e.timeStamp, x: e.clientX, y: e.clientY, n: F.size }; start(); }, on);   // hændelsens egen tid (timeStamp), så en langsom enhed også kan dobbelttrykke
  addEventListener("pointermove", (e) => { const a = alle.get(e.pointerId); if (a) { a.x = e.clientX; a.y = e.clientY; } const p = F.get(e.pointerId); if (!p) return; p.x = e.clientX; p.y = e.clientY;
    if (G?.vent) { if (Math.hypot(p.x - G.x, p.y - G.y) < 14) return; start(); G.vent = false; return; }
    if (G && !G.igang && G.n === 2) { G.igang = true; v.rolige(false); }
    if (G && !G.igang) { if (Math.hypot(p.x - G.x, p.y - G.y) < (G.mus ? 2 : 5)) return; start(G.P); G.igang = true; v.rolige(false); return; }   // lidt rystende hånd er stadig et tryk, og starten rykker ikke
    tegn(); }, on);
  addEventListener("pointerup", slip, on); addEventListener("pointercancel", slip, on);
  cv.addEventListener("wheel", (e) => { e.preventDefault(); stop(); v.stop(); if (v.walk()) return v.gaa(-e.deltaY * 4, 0); const k = e.deltaMode === 1 ? 16 : 1, s = v.hent(); if (!hjul || nu() - hjul.t > 220 || Math.hypot(e.clientX - hjul.x, e.clientY - hjul.y) > 12) hjul = { x: e.clientX, y: e.clientY, P: v.greb(e.clientX, e.clientY) }; hjul.t = nu(); v.rolige(false); v.saet(hold(zoom(s, Math.exp(klem(e.deltaY * k, -120, 120) * (e.ctrlKey ? 0.011 : 0.0016)), hjul.P, v.min, v.max()), v.graenser), true); clearTimeout(hjul.ur); hjul.ur = setTimeout(() => v.rolige(true), 160); }, { ...on, passive: false });
  // Safari må ikke selv zoome siden, rulle den eller trække den ned, mens man arbejder i 3D
  for (const n of ["gesturestart", "gesturechange", "touchstart", "touchmove"]) cv.addEventListener(n, (e) => { if (e.cancelable && (n !== "touchstart" || e.touches.length > 1)) e.preventDefault(); }, { ...on, passive: false });
  v.signal.addEventListener("abort", () => { stop(); cancelAnimationFrame(raf); });
  return { stop, /** Et greb i et møbel er sluppet, fordi der kom en finger til: kør videre som zoom. */ overtag() { stop(); F.clear(); for (const [i, p] of alle) F.set(i, { ...p }); start(); }, /** Er dette andet tryk i et dobbelttryk? Så skal det ikke gribe det, det første tryk valgte. */ dobbelt: (e) => !!tryk && e.timeStamp - tryk.t < 330 && Math.hypot(e.clientX - tryk.x, e.clientY - tryk.y) < 30 };
}
