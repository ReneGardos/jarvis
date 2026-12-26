// Engineering Lab – parametriske konstruktioner. Hver skabelon har parametre med grænser og bygger rigtig geometri, styklistedata,
// beregninger og simulering ud fra de samme tal. Ny skabelon = ny post i SKABELONER.
// Et samlet emne: { type, navn, param, dele: { id: del }, komp: [{ id, del, navn, M, at }], regn: [kort], sim, advarsler, info }
import { add, cirkel, flade, flyt, ID, klip, lagLegeme, poly, rekt, RETNING, ret, rund, gange, drejOm } from "./lab-geo.js";
import { akselLag, bolt, kileMaal, leje, LEJER, M as GEV, moetrik, naesteLaengde, notKontur, pasfeder, PROFILER, profilKontur, roerKontur, skive, skrue, taetning, TAETNING, tandKontur } from "./lab-dele.js";
import { aksel, akselKort, bjaelkeKort, iSnit, ind, kileKort, kort, lejeKort, lejeLiv, soejleKort, tal, tandKort, tandpar, traeKort } from "./lab-calc.js";
import { mat, MATERIALER } from "./lab-mat.js";
import { ramme } from "./lab-fem.js";
import { BYG_SELV } from "./lab-byg-selv.js";
const { PI, max, min, tan, cos, sin, ceil, round, hypot, atan2 } = Math, rad = (g) => (g * PI) / 180;

const P = (k, navn, enhed, std, mi, ma, extra = {}) => ({ k, navn, enhed, std, min: mi, max: ma, ...extra });
const V = (k, navn, std, valg, extra = {}) => ({ k, navn, std, valg, ...extra });
const samling = (type, navn, param) => { const s = { type, navn, param, dele: {}, komp: [], regn: [], sim: null, advarsler: [], info: [] }; let n = 0; s.ny = (del, at, Mt = ID, navnK = "", gruppe = "") => { s.dele[del.id] ||= del; s.komp.push({ id: `k${++n}`, del: del.id, navn: navnK || del.navn, M: Mt, at, gruppe }); return s.komp.at(-1).id; }; return s; };
/** Plade med trappede boringer langs z: hvert hul { cx, cy, trin: [[z0, z1, r]] }. Laver lagene ved alle z, hvor noget skifter. */
export function borLag(T, ydre, huller) { const z = [...new Set([0, T, ...huller.flatMap((h) => h.trin.flatMap(([a, b]) => [a, b]))].map((v) => +v.toFixed(4)))].filter((v) => v >= 0 && v <= T).sort((a, b) => a - b); return z.slice(1).map((b, i) => ({ h: b - z[i], ydre, huller: huller.flatMap((h) => { const m = (z[i] + b) / 2, t = h.trin.find(([p, q]) => m > p && m < q); return t ? [cirkel(t[2], h.cx, h.cy)] : []; }) })); }
const HJUL = { c45: "C45E+N", "42crmo4": "42CrMo4+QT", "18crnimo": "18CrNiMo7-6 (indsatshærdet)" }, STAAL = { s235: "S235JR", s355: "S355J2" };

// ================= Gearkasse =================
const MODULER = [1, 1.25, 1.5, 2, 2.5, 3, 4, 5, 6], BORE = [17, 20, 25, 30, 35, 40, 50];
const lejeValg = (d) => [`60${String(d / 5).padStart(2, "0")}`, `62${String(d / 5).padStart(2, "0")}`, `63${String(d / 5).padStart(2, "0")}`].map((k) => (d === 17 ? k.slice(0, 2) + "03" : k)).filter((k) => LEJER[k]);
/** Finder mindste modul, aksler og lejer, der holder kravene. Et valgt modul (p.m > 0) respekteres, og så meldes der, hvis det er for lille. */
export function gearDesign(p, c = 8) {
  const m0 = mat(p.hjul), ma = mat("42crmo4"), z1 = p.z1, z2 = round(p.z1 * p.i), n2 = (p.n1 * z1) / z2, valg = p.m > 0 ? [p.m] : MODULER; let sidst = null;
  for (const m of valg) {
    const b = p.b > 0 ? max(10, p.b) : ceil((12 * m) / 2) * 2, t = tandpar({ P: p.P, n1: p.n1, m, z1, z2, b, KA: p.KA, mat: m0 }), a = (m * (z1 + z2)) / 2, l0 = b / 2 + 1 + c, ak = [];
    for (const [nr, T, n, z] of [[1, t.T1, p.n1, z1], [2, t.T2, n2, z2]]) {
      let fund = null;
      for (const d of BORE) { const dg = d + 3, k = kileMaal(dg), rod = (m * z) / 2 - 1.25 * m, gods = rod - dg / 2 - k.t2; for (const nr2 of lejeValg(d)) { const L = { nr: nr2, d, D: LEJER[nr2][1], B: LEJER[nr2][2], C: LEJER[nr2][3], C0: LEJER[nr2][4] }, x = l0 + L.B / 2, r = aksel({ F: t.F, T, a: x, c: x, d, dn: dg - k.t1, KA: p.KA, fy: ma.fy }), kl = b - 2, kp = (2 * T * p.KA) / (dg * (k.h - k.t1) * kl), ok = r.S >= 3 && lejeLiv(L.C, r.R1, n) >= p.Lh && kp <= mat("c45").fy / 1.5 && gods >= 1.5 * m; const q = { nr, d, dg, k, T, n, z, L, r, x, kl, kp, gods, ok, F: t.F }; if (ok) { fund = q; break; } if (gods >= 1.2 && (!sidst || true)) fund ||= null, (ak.nød ||= {})[nr] = q; } if (fund) break; }
      ak.push(fund || ak.nød?.[nr] || null);
    }
    const plads = ak.every(Boolean) && a - (ak[0].L.D + ak[1].L.D) / 2 >= 6, ok = ak.every((q) => q?.ok) && t.SH >= 1.1 && t.SF >= 1.6 && plads; sidst = ak.every(Boolean) ? { m, z1, z2, b, t, a, ak, plads, ok, n2 } : sidst; if (ok) return sidst;
  }
  if (!sidst) throw new Error("Lillehjulet er for småt til en aksel med kile. Vælg flere tænder eller et større modul."); if (!sidst.plads) throw new Error("Lejerne støder sammen ved den akselafstand. Vælg flere tænder eller et større modul."); return sidst;
}
function gearkasse(p) {
  // skruerne fra for- og bagdæksel må ikke nå hinanden: er hjulene smalle, gøres huset bredere
  let c = 8, D = gearDesign(p); const dybde2 = (q) => { const Bm = max(q.ak[0].L.B, q.ak[1].L.B), bo = q.a > 130 ? 8 : 6, ts = max(TAETNING[q.ak[0].d][1], TAETNING[q.ak[1].d][1]); return [Bm + 6, Bm + 4 + ts].reduce((v, T) => v + naesteLaengde(T + 1.5 * bo) - T + 3, 0); };
  if (dybde2(D) > D.b + 16) { c = ceil((dybde2(D) - D.b) / 2) + 2; D = gearDesign(p, c); }
  const { m, z1, z2, b, t, a, ak } = D, s = samling("gearkasse", `Gearkasse ${tal(z2 / z1)}:1`, p), W = RETNING["-y"], bo = a > 130 ? 8 : 6, g = GEV[bo], [A1, A2] = ak, ma = mat("42crmo4"), mh = mat(p.hjul), hus = p.hus;
  const b1 = b + 2, li = b1 + 2 * c, ra1 = (m * z1) / 2 + m, ra2 = (m * z2) / 2 + m, tv = max(14, ceil(2.4 * bo)), sl = 8, Bm = max(A1.L.B, A2.L.B), Tr = Bm + 6, ts = max(TAETNING[A1.d][1], TAETNING[A2.d][1]), Tf = Bm + 4 + ts;
  const x0 = -max(ra1, A1.L.D / 2 - tv + 4) - sl, x1 = a + max(ra2, A2.L.D / 2) + sl, hy = max(ra2, ra1, A2.L.D / 2 - tv + 6) + sl, cw = x1 - x0, cx = (x0 + x1) / 2, w = cw + 2 * tv, h = 2 * hy + 2 * tv, r = tv * 0.9, yb = -h / 2, at = (x, y, z) => ret(W, [x, y, z - (Tr + li + Tf) / 2]).map((v, i) => v + [0, 0, h / 2][i]);
  // bolte rundt i godset, højst ca. 90 mm imellem
  const bx = cw / 2 + tv / 2, by = hy + tv / 2, nx = max(1, ceil((2 * bx) / 95)), ny = max(1, ceil((2 * by) / 95)), sk = []; for (let i = 0; i <= nx; i++) for (const y of [-by, by]) sk.push([cx - bx + (2 * bx * i) / nx, y]); for (let i = 1; i < ny; i++) for (const x of [-bx, bx]) sk.push([cx + x, -by + (2 * by * i) / ny]);
  const lsk = [naesteLaengde(Tr + 1.5 * bo), naesteLaengde(Tf + 1.5 * bo)];
  // hus: ramme med fødder. Omridset er ét stykke; fodhullerne bores på tværs.
  const ft = 14, fb = 34, yt = yb + ft, X0 = cx - w / 2, X1 = cx + w / 2, husY = rund([[X0 - fb, yb], [X1 + fb, yb], [X1 + fb, yt], [X1, yt, 5], [X1, -yb, r], [X0, -yb, r], [X0, yt, 5], [X0 - fb, yt]]), hul = rekt(cw, 2 * hy, 8, cx, 0), fod = GEV[bo + 2].fri, fz = li > 3.2 * fod + 8 ? [fod * 1.1 + 2, li - fod * 1.1 - 2] : [li / 2];
  s.ny({ id: "hus", navn: "Gearhus", mat: hus, legemer: [lagLegeme([{ h: li, ydre: husY, huller: [hul, ...sk.map(([x, y]) => cirkel(bo / 2, x, y))] }], { tvaer: fz.flatMap((z) => [X0 - fb / 2 - 2, X1 + fb / 2 + 2].map((x) => ({ p: [x, yt + 5], dir: [0, -1], z, d: fod }))) })], note: `${sk.length} × M${bo}, gennemgående gevind. Olieprop og udluftning er ikke tegnet` }, at(0, 0, Tr), W);
  const daekY = rund([[X0, yb, 3], [X1, yb, 3], [X1, -yb, r], [X0, -yb, r]]), skh = sk.map(([x, y]) => ({ cx: x, cy: y, trin: [[0, 99, g.fri / 2]] }));
  const pos = [0, a], H7 = (q) => ({ d: q.L.D, z: "H7" });
  s.ny({ id: "bagdaeksel", navn: "Bagdæksel", mat: hus, tol: ak.map(H7), legemer: [lagLegeme(borLag(Tr, daekY, [...skh, ...ak.map((q, i) => ({ cx: pos[i], cy: 0, trin: [[Tr - q.L.B, Tr, q.L.D / 2]] }))]))] }, at(0, 0, 0), W);
  s.ny({ id: "fordaeksel", navn: "Fordæksel", mat: hus, tol: ak.map(H7), legemer: [lagLegeme(borLag(Tf, daekY, [...skh, ...ak.map((q, i) => ({ cx: pos[i], cy: 0, trin: [[0, q.L.B, q.L.D / 2], [q.L.B, Tf - TAETNING[q.d][1], q.d / 2 + 3], [Tf - TAETNING[q.d][1], Tf, TAETNING[q.d][0] / 2]] }))]))] }, at(0, 0, Tr + li), W);
  for (const [i, l] of lsk.entries()) for (const [x, y] of sk) s.ny(skrue(bo, l), i ? at(x, y, Tr + li + Tf) : at(x, y, 0), i ? gange(W, RETNING["-z"]) : W, "", i ? "Skruer for" : "Skruer bag");
  ak.forEach((q, i) => {
    const X = pos[i], bh = i ? b : b1, g0 = Tr + (li - bh) / 2, g1 = g0 + bh, ud = i ? 50 : 40, k0 = kileMaal(q.d), navn = i ? "Udgangsaksel" : "Indgangsaksel", lk = ud - 8, dc = q.dg + 4, kn = q.k;
    const S = [{ d: q.d, l: q.L.B + 1.5, fas0: 1 }, { d: q.dg, l: g0 + 1 - Tr - 1.5 }, { d: q.dg, l: 0.5 }, { d: q.dg, l: bh - 2.5, not: kn.b, t1: kn.t1 }, { d: q.dg, l: 1 }, { d: dc, l: Tr + li - g1 }, { d: q.d, l: Tf + 4 }, { d: q.d, l: 0.5 }, { d: q.d, l: lk - 2, not: k0.b, t1: k0.t1 }, { d: q.d, l: 0.5 }, { d: q.d, l: ud - 4 - lk + 1, fas1: 1 }];
    s.ny({ id: `aksel${i + 1}`, navn, mat: "42crmo4", tol: [{ d: q.d, z: "k6" }, { d: q.dg, z: "k6" }], legemer: [lagLegeme(akselLag(S))], note: "Kilenoter er åbne fræsede noter" }, at(X, 0, Tr - q.L.B), W);
    const let_ = i === 1 && ra2 - 2.25 * m - dc / 2 > 26 && b >= 14, rf = (m * q.z) / 2 - 1.25 * m, dybde = let_ ? b * 0.28 : 0, y2 = rf - 2.2 * m, y1 = q.dg / 2 + kn.t2 + max(5, q.dg * 0.22), tk = tandKontur(m, q.z, { fase: i ? PI - PI / q.z : 0 }), nav = notKontur(q.dg / 2, kn.b, kn.t2), rm = (y1 + y2) / 2, rh = min((y2 - y1) * 0.32, rm * 0.42), hl = let_ && rh > 4 ? Array.from({ length: 6 }, (_, j) => cirkel(rh, rm * cos((j * PI) / 3), rm * sin((j * PI) / 3))) : [];
    s.ny({ id: `hjul${i + 1}`, navn: i ? "Storhjul" : "Lillehjul (drev)", mat: p.hjul, tol: [{ d: q.dg, z: "H7" }], tand: { m, z: q.z, b: bh, d: m * q.z }, legemer: [lagLegeme(let_ ? [{ h: dybde, ydre: tk, huller: [cirkel(y2), nav], oeer: [cirkel(y1)] }, { h: bh - 2 * dybde, ydre: tk, huller: [nav, ...hl] }, { h: dybde, ydre: tk, huller: [cirkel(y2), nav], oeer: [cirkel(y1)] }] : [{ h: bh, ydre: tk, huller: [nav] }])], note: `Modul ${tal(m)}, z = ${q.z}, 20°, evolvente` }, at(X, 0, g0), W);
    s.ny(pasfeder(q.dg, bh - 2.5), at(X, 0, g0 + 1.5), W);
    s.ny({ id: `boesning${i + 1}`, navn: "Afstandsbøsning", mat: "s235", legemer: [lagLegeme([{ h: g0 - Tr, ydre: cirkel(dc / 2), huller: [cirkel(q.dg / 2)] }])] }, at(X, 0, Tr), W);
    s.komp.slice(-4).forEach((k) => { k.rot = i; });   // aksel, hjul, kile og bøsning drejer sammen
    s.ny(leje(q.L.nr), at(X, 0, Tr - q.L.B), W); s.ny(leje(q.L.nr), at(X, 0, Tr + li), W); s.ny(taetning(q.d), at(X, 0, Tr + li + Tf - TAETNING[q.d][1]), W);
  });
  const par = { ...p, m, b, z1, z2 }; s.regn = [...tandKort(t, par, mh), ...ak.map((q) => akselKort(q.nr === 1 ? "Indgangsaksel" : "Udgangsaksel", q.r, { nr: q.nr, F: q.F, T: q.T, a: q.x, c: q.x, d: q.d, dn: q.dg - q.k.t1 }, ma)), ...ak.map((q) => lejeKort(`Lejer på ${q.nr === 1 ? "indgangsaksel" : "udgangsaksel"}`, q.L, q.r.R1, q.n, p.Lh, q.nr)), ...ak.map((q) => kileKort(`Kile på ${q.nr === 1 ? "indgangsaksel" : "udgangsaksel"}`, { T: q.T, d: q.dg, k: q.k, l: q.kl, KA: p.KA, fy: mat("c45").fy, nr: q.nr }))];
  // simulering: udgangsakslen som bjælke på to lejer (rigtig diameter ved hjulsædet) med tandkraften
  const q = A2, d4 = (d) => (PI * d ** 4) / 64, E = 210000, L = 2 * q.x, F = ramme({ noder: [{ x: 0, y: 0, fast: [1, 1, 0] }, { x: q.L.B / 2, y: 0 }, { x: q.x, y: 0, P: [0, -q.F] }, { x: L - q.L.B / 2, y: 0 }, { x: L, y: 0, fast: [0, 1, 0] }], elementer: [0, 1, 2, 3].map((e) => { const d = e === 1 || e === 2 ? q.dg : q.d; return { a: e, b: e + 1, E, A: (PI * d * d) / 4, I: d4(d) }; }) });
  s.sim = { navn: "Udgangsaksel under tandkraft", ...F, retning: "Set fra siden, tandkraften peger nedad", udn: F.elem.map((e, j) => { const d = j === 1 || j === 2 ? q.dg - q.k.t1 : q.d; return abs(e.M) / ((PI * d ** 3) / 32) / (ma.fy / 3); }) };
  s.regn.push(kort({ id: "akselflyt", navn: "Akslens udbøjning ved tandindgrebet", status: "simuleret", ind: [ind("Kraft", tal(q.F), "N"), ind("Lejeafstand", tal(L), "mm")], antag: ["Lejerne er stive og uden slør"], formel: "Bjælkeelementer (FEM), lineært elastisk", trin: [`${F.antal.elementer} elementer, største flytning ${tal(F.maksFlyt * 1000)} µm`], res: `${tal(F.maksFlyt * 1000)} µm`, krav: `≤ ${tal(10 * m)} µm (0,01·m)`, udnyt: F.maksFlyt / (0.01 * m), kilder: ["Rammeberegning i Jarvis (lab-fem.js)", "Tommelfingerregel for ligefortandede hjul"] }));
  s.info = [["Udveksling", `${tal(z2 / z1, 3)} : 1`], ["Akselafstand", `${tal(a)} mm`], ["Modul", tal(m)], ["Tænder", `${z1} / ${z2}`], ["Moment ud", `${tal(t.T2 / 1000)} Nm`], ["Omdrejninger ud", `${tal(D.n2, 0)} o/min`], ["Lejer", `${A1.L.nr} og ${A2.L.nr}`]];
  if (abs(z2 / z1 - p.i) > 0.01) s.advarsler.push(`Udvekslingen bliver ${tal(z2 / z1, 3)}, fordi tandtallet skal være helt.`);
  if (!D.ok) s.advarsler.push("Mindst ét krav er ikke opfyldt med de valgte mål – se Beregninger."); s.snit = { syn: "top", p: at(0, 0, 0) }; s.akser = [at(0, 0, 0), at(a, 0, 0)]; s.drev = { a: `hjul1`, b: `hjul2`, forhold: z1 / z2 };
  return s;
}
const abs = Math.abs;

// ================= Stålbjælke med endeplader =================
function staalbjaelke(p) {
  const pr = PROFILER[p.profil], [h, bb, tw, tf, r] = pr, m = mat(p.mat), L = p.L, fl = flade(profilKontur(p.profil)), sn = iSnit(fl, pr), s = samling("bjaelke", `Bjælke ${p.profil}`, p), X = RETNING.x, tp = p.tp, sys = L + 2 * tp;
  const n = round(p.huller), krop = Array.from({ length: n }, (_, i) => ({ p: [-bb, p.hulY], dir: [1, 0], z: n === 1 ? L / 2 : p.hulKant + ((L - 2 * p.hulKant) * i) / (n - 1), d: p.hulD }));
  if (n && abs(p.hulY) + p.hulD / 2 > h / 2 - tf - r - 1) throw new Error("Hullerne går ud i flangens runding. Gør dem mindre eller flyt dem mod midten.");
  // hullet i kroppen skal ramme kroppen, ikke flangekanten: start tæt på kroppen
  krop.forEach((q) => { q.p = [-(tw / 2 + 0.5), p.hulY]; });
  s.ny({ id: "bjaelke", navn: `${p.profil}, ${tal(L)} mm`, mat: p.mat, norm: `EN 10365 ${p.profil}`, legemer: [lagLegeme([{ h: L, ydre: profilKontur(p.profil) }], { tvaer: krop })] }, [0, 0, h / 2], X);
  if (tp > 0) {
    const g = GEV[p.bolt], bw = max(bb, 100) + 20, bh = h + 2 * (p.bolt * 3 + 10), e = p.bolt * 1.5 + 5, hx = bw / 2 - e, hy = bh / 2 - e, rk = max(2, ceil((2 * hy) / 200) + 1), H = Array.from({ length: rk }, (_, i) => -hy + (2 * hy * i) / (rk - 1)).flatMap((y) => [-hx, hx].map((x) => cirkel(g.fri / 2, x, y)));
    const pl = { id: "endeplade", navn: `Endeplade ${bw}×${tal(bh)}×${tp}`, mat: p.mat, legemer: [lagLegeme([{ h: tp, ydre: rekt(bw, bh, 5), huller: H }])], note: `${H.length} × Ø${tal(g.fri)} til M${p.bolt}. Svejses på bjælken, sømmen er ikke tegnet eller beregnet` };
    s.ny(pl, [-tp, 0, h / 2], X, "Endeplade venstre"); s.ny(pl, [L, 0, h / 2], X, "Endeplade højre");
  }
  const eg = (fl.A * 1e-6 * m.rho * 9.81) / 1000, g = eg + p.g, sv = krop.length ? ((p.hulD * tw) / 4) * (4 * p.hulY ** 2 + p.hulD ** 2 / 3) : 0, sn2 = { ...sn, I: sn.I - sv, W: (sn.I - sv) / (h / 2), Av: sn.Av - (n ? p.hulD * tw : 0) };
  s.regn = bjaelkeKort({ L: sys, g, p: p.p, F: p.F * 1000, sn: sn2, m, krav: p.krav, profil: p.profil }); if (n) s.regn[0].antag.push("Hullerne i kroppen er trukket fra tværsnittet overalt (på den sikre side)"); if (p.stoettet) s.regn = s.regn.filter((k) => k.id !== "kip");
  const F = ramme({ noder: [{ x: 0, y: 0, fast: [1, 1, 0] }, { x: sys / 2, y: 0, P: [0, -p.F * 1000] }, { x: sys, y: 0, fast: [0, 1, 0] }], elementer: [0, 1].map((i) => ({ a: i, b: i + 1, E: m.E, A: fl.A, I: sn2.I, q: [0, -(g + p.p)] })) }, { del: 12 }), wa = s.regn.find((k) => k.id === "nedboej");
  s.sim = { navn: "Bjælke med karakteristisk last", ...F, udn: F.elem.map((e) => abs(e.M) / sn2.W / (m.fy / 1.1)) };
  s.regn.push(kort({ id: "simflyt", navn: "Nedbøjning i simuleringen", status: "simuleret", ind: [ind("Elementer", F.antal.elementer)], antag: ["Lineært elastisk, små flytninger"], formel: "Bjælkeelementer (FEM)", trin: [`Håndformlen giver ${wa.res}`], res: `${tal(F.maksFlyt)} mm`, krav: `≤ ${tal(sys / p.krav)} mm`, udnyt: F.maksFlyt / (sys / p.krav), kilder: ["Rammeberegning i Jarvis (lab-fem.js)"] }));
  s.snit = { syn: "venstre", p: [L / 2, 0, 0] }; s.info = [["Profil", p.profil], ["Egenvægt", `${tal(fl.A * 1e-6 * m.rho)} kg/m`], ["I_y", `${tal(sn.I / 1e4, 0)} cm⁴`], ["W_el", `${tal(sn.W / 1e3, 0)} cm³`], ["Stål", m.navn]]; return s;
}

// ================= Gitterspær i træ =================
function spaer(p) {
  const s = Object.assign(samling("spaer", `Gitterspær ${tal(p.L / 1000)} m`, p), { bund: "spaerfod" }), m = mat(p.mat), L = p.L, v = rad(p.v), t = tan(v), b = p.b, ho = p.ho, hu = p.hu, hd = p.hd, W = RETNING["-y"], at = (y) => [-L / 2, y, 0], ov = p.ud, lod = ho / cos(v);
  const plade = (id, navn, F, T, mt, note) => ({ id, navn, mat: mt, note, legemer: [lagLegeme([{ h: T, ydre: poly(F) }])] }), ccw = (F) => (flade(poly(F)).A > 0 ? F : [...F].reverse()), spejl = (F) => F.map(([x, y]) => [L - x, y]).reverse();
  const top = [[-ov, -ov * t], [L / 2, (L / 2) * t], [L / 2, (L / 2) * t + lod], [-ov, -ov * t + lod]], bund = [[0, 0], [L, 0], [L - hu / t, hu], [hu / t, hu]];
  const N1 = [L / 3, hu], Q = [L / 4, (L / 4) * t], R = [L / 2, (L / 2) * t], gitter = (A, B, side) => { const l = hypot(B[0] - A[0], B[1] - A[1]), u = [(B[0] - A[0]) / l, (B[1] - A[1]) / l], n = [-u[1], u[0]], e = hd * 3; let F = [[A[0] - u[0] * e - n[0] * hd / 2, A[1] - u[1] * e - n[1] * hd / 2], [B[0] + u[0] * e - n[0] * hd / 2, B[1] + u[1] * e - n[1] * hd / 2], [B[0] + u[0] * e + n[0] * hd / 2, B[1] + u[1] * e + n[1] * hd / 2], [A[0] - u[0] * e + n[0] * hd / 2, A[1] - u[1] * e + n[1] * hd / 2]]; F = klip(F, [0, -1], -hu); F = klip(F, [-t, 1], 0); F = klip(F, [side, 0], side * N1[0]); return klip(F, [1, 0], L / 2); };
  const g1 = ccw(gitter(N1, Q, 1)), g2 = ccw(gitter(N1, R, -1)), lgd = (F) => max(...F.map((a) => max(...F.map((q) => hypot(a[0] - q[0], a[1] - q[1])))));
  for (const [id, navn, F, sp] of [["spaerfod", "Spærfod", bund], ["spaerhoved-v", "Spærhoved venstre", top], ["spaerhoved-h", "Spærhoved højre", top, 1], ["gitter1-v", "Kort gitterstang venstre", g1], ["gitter1-h", "Kort gitterstang højre", g1, 1], ["gitter2-v", "Lang gitterstang venstre", g2], ["gitter2-h", "Lang gitterstang højre", g2, 1]]) { const l = lgd(F); s.ny(plade(id, navn, sp ? spejl(F) : F, b, p.mat, `Længste mål ${tal(l, 0)} mm`), at(b / 2), W); if (l > 6000 && !sp) s.advarsler.push(`${navn} er ${tal(l / 1000)} m lang og skal samles af flere stykker.`); }
  // tandplader på begge sider – størrelsen er vejledende og dimensioneres af spærfabrikken
  const tp = 1.5, sk0 = min(1, L / 6500), box = (cx, cy, w, h, a = 0) => [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]].map(([x, y]) => [cx + x * cos(a) - y * sin(a), cy + x * sin(a) + y * cos(a)]), hx = hu / t; let hael = klip(klip(box(hx * 0.55 + 60, hu * 0.62, min(420, hx * 0.8 + 180) * sk0, hu * 0.98 + lod * 0.5), [0, -1], -4), [-t, 1], lod - 5);
  const PL = [["Tandplade hæl", hael, 1], ["Tandplade spærhoved", box(Q[0] + 10, Q[1] - 6, 200 * sk0, 110 * sk0, v), 1], ["Tandplade spærfod", box(N1[0], hu - 6, 260 * sk0, 125 * sk0), 1], ["Tandplade kip", klip(klip(box(L / 2, R[1] + lod * 0.42, 220, 160), [-t, 1], lod - 5), [t, 1], L * t + lod - 5), 0]];
  PL.forEach(([navn, F, begge], i) => { const id = `tandplade${i + 1}`; for (const [k, G] of (begge ? [["v", F], ["h", spejl(F)]] : [["m", F]])) { const d = { ...plade(`${id}-${k}`, navn, G, tp, "forzinket", "Vejledende størrelse – dimensioneres af spærproducenten"), koeb: true, fast: true }; s.ny(d, at(-b / 2), W, `${navn} for`); s.ny(d, at(b / 2 + tp), W, `${navn} bag`); } });
  // laster pr. spær
  const mu = p.v <= 30 ? 0.8 : max(0, (0.8 * (60 - p.v)) / 30), cc = p.cc / 1000, gk = p.g * cc, sk = mu * 1.0 * cc, qd = 1.0 * gk / cos(v) + 1.5 * sk, qk = gk / cos(v) + sk, gu = p.gl * cc, E = m.E, sn = (h) => ({ A: b * h, I: (b * h ** 3) / 12 }), zo = lod / 2, zu = hu / 2;
  const X = [[0, zu], [L / 3, zu], [(2 * L) / 3, zu], [L, zu], [L / 4, Q[1] + zo], [L / 2, R[1] + zo], [(3 * L) / 4, Q[1] + zo]], EL = [["Spærfod", 0, 1, hu], ["Spærfod", 1, 2, hu], ["Spærfod", 2, 3, hu], ["Spærhoved", 0, 4, ho], ["Spærhoved", 4, 5, ho], ["Spærhoved", 5, 6, ho], ["Spærhoved", 6, 3, ho], ["Kort gitterstang", 1, 4, hd], ["Lang gitterstang", 1, 5, hd], ["Lang gitterstang", 2, 5, hd], ["Kort gitterstang", 2, 6, hd]];
  const loes = (q, u) => ramme({ noder: X.map(([x, y], i) => ({ x, y, P: i === 0 || i === 3 ? [0, -q * ov] : undefined, fast: i === 0 ? [1, 1, 0] : i === 3 ? [0, 1, 0] : undefined })), elementer: EL.map(([n, a, c, h], i) => ({ a, b: c, E, ...sn(h), q: n === "Spærhoved" ? [0, -q * cos(atan2(abs(X[c][1] - X[a][1]), abs(X[c][0] - X[a][0])))] : n === "Spærfod" ? [0, -u] : undefined, led: n.includes("gitter") ? [1, 1] : [i === 0 || i === 3 || i === 5, i === 2 || i === 4 || i === 6] })) });
  const D = loes(qd, gu), Kk = loes(qk, gu), LG = EL.map(([, a, c]) => hypot(X[a][0] - X[c][0], X[a][1] - X[c][1])), kortf = EL.map(([navn, , , h], i) => { const e = D.elem[i]; return { i, ...traeKort({ id: `stang${i}`, navn, N: e.N, M: abs(e.M), b, h, Lk: LG[i], m }) }; });
  for (const navn of ["Spærfod", "Spærhoved", "Kort gitterstang", "Lang gitterstang"]) s.regn.push(kortf.filter((k) => k.navn === navn).sort((a, c) => c.udnyt - a.udnyt)[0]);
  s.regn.push(kort({ id: "spaernedboej", navn: "Spærets nedbøjning", status: "simuleret", ind: [ind("Sne + egenlast på taget", tal(qk), "kN/m"), ind("Loft", tal(gu), "kN/m")], antag: ["Øjebliksnedbøjning – krybning kommer oveni", "Samlingerne regnes uden glidning"], formel: "Rammeberegning (FEM)", trin: [`Største flytning ${tal(Kk.maksFlyt)} mm`], res: `${tal(Kk.maksFlyt)} mm`, krav: `≤ ${tal(L / 300)} mm (L/300)`, udnyt: Kk.maksFlyt / (L / 300), kilder: ["DS/EN 1995-1-1 7.2", "Rammeberegning i Jarvis (lab-fem.js)"] }));
  s.sim = { navn: "Spær med sne og egenlast (brudgrænse)", ...D, udn: kortf.map((k) => k.udnyt) }; s.regn[0].antag.unshift(`Laster: tag ${tal(p.g)} kN/m², loft ${tal(p.gl)} kN/m², sne 1,0·${tal(mu)} kN/m², spærafstand ${tal(p.cc)} mm`);
  s.info = [["Spændvidde", `${tal(L / 1000)} m`], ["Kiphøjde", `${tal(R[1] + lod, 0)} mm`], ["Reaktion pr. ende", `${tal(D.reaktion[0][1] / 1000)} kN (regningsmæssig)`], ["Træ", m.navn]]; s.advarsler.push("Vindlast og sug er ikke regnet med. Forankring og tandplader skal dimensioneres særskilt."); return s;
}

// ================= Løftebuk (portal til kædetalje) =================
function loeftebuk(p) {
  const pr = PROFILER[p.profil], [h, bb, tw, tf, r] = pr, m = mat("s235"), B = p.B, H = p.H, rb = p.rb, rt = 5, s = Object.assign(samling("loeftebuk", `Løftebuk ${tal(p.last, 0)} kg`, p), { bund: "fodroer" }), bo = 12, g = GEV[bo], pt = 12, fod = p.fod, zt = H - h, lp = rb + 90, wx = (tw / 2 + r + bb / 2) / 2 + 1, ho = lp / 2 - 20, L = B + rb + 2 * (ho + 40);
  if (wx + g.skive[1] / 2 > bb / 2 + 2 || wx - g.fri / 2 < tw / 2 + r + 0.3) throw new Error(`Flangen på ${p.profil} er for smal til M${bo}. Vælg et bredere profil.`);
  const xs = [-(B / 2 + rb / 2), B / 2 + rb / 2], X = RETNING.x, hz = xs.flatMap((x) => [-ho, ho].map((d) => x + d + L / 2));
  s.ny({ id: "bjaelke", navn: `Tværbjælke ${p.profil}`, mat: "s235", norm: `EN 10365 ${p.profil}`, legemer: [lagLegeme([{ h: L, ydre: profilKontur(p.profil) }], { tvaer: hz.flatMap((z) => [-wx, wx].map((x) => ({ p: [x, -h / 2 - 5], dir: [0, 1], z, d: g.fri }))) })], note: "Endestop til løbekat skal monteres" }, [-L / 2, 0, zt + h / 2], X);
  const roer = (id, navn, l) => ({ id, navn: `${navn} ${rb}×${rb}×${rt}, ${tal(l)} mm`, mat: "s235", norm: `EN 10219 ${rb}×${rb}×${rt}`, legemer: [lagLegeme([{ h: l, ...roerKontur(rb, rt) }])] }), pw = max(bb, rb) + 20, hl = zt - pt - rb - 10, stolpe = roer("stolpe", "Stolpe", hl), fr = roer("fodroer", "Fodrør", fod);
  const topp = { id: "topplade", navn: `Topplade ${lp}×${pw}×${pt}`, mat: "s235", legemer: [lagLegeme([{ h: pt, ydre: rekt(lp, pw, 6), huller: [-ho, ho].flatMap((x) => [-wx, wx].map((y) => cirkel(g.fri / 2, x, y))) }])], note: "Svejses på stolpen" };
  const fp = { id: "fodplade", navn: "Fodplade 150×150×10", mat: "s235", legemer: [lagLegeme([{ h: 10, ydre: rekt(150, 150, 8), huller: [[-55, -55], [55, -55], [55, 55], [-55, 55]].map(([x, y]) => cirkel(7, x, y)) }])], note: "4 × Ø14 til hjul eller forankring. Svejses på fodrøret" }, ab = min(350, fod / 2 - rb / 2 - 80), afst = { id: "afstiver", navn: `Trekantplade ${tal(ab)}×${tal(ab)}×8`, mat: "s235", legemer: [lagLegeme([{ h: 8, ydre: poly([[0, 0], [ab, 0], [ab, 25], [25, ab], [0, ab]]) }])], note: "Svejses til stolpe og fodrør" };
  const lb = naesteLaengde(pt + tf + g.skive[2] * 2 + g.moet + 3), z0 = zt - pt;
  xs.forEach((x, i) => { const sd = i ? "højre" : "venstre"; for (const y of [-(fod / 2 - 75), fod / 2 - 75]) s.ny(fp, [x, y, 0], ID, `Fodplade ${sd}`); s.ny(fr, [x, -fod / 2, 10 + rb / 2], RETNING.y, `Fodrør ${sd}`); s.ny(stolpe, [x, 0, 10 + rb], ID, `Stolpe ${sd}`); s.ny(topp, [x, 0, z0], ID, `Topplade ${sd}`);
    s.ny(afst, [x - 4, rb / 2, 10 + rb], [[0, 1, 0], [0, 0, 1], [1, 0, 0]], `Trekantplade ${sd}`); s.ny(afst, [x + 4, -rb / 2, 10 + rb], [[0, -1, 0], [0, 0, 1], [-1, 0, 0]], `Trekantplade ${sd}`);
    for (const dx of [-ho, ho]) for (const y of [-wx, wx]) { const q = [x + dx, y]; s.ny(skive(bo), [...q, z0 - g.skive[2]], ID, "", "Bolte"); s.ny(bolt(bo, lb), [...q, z0 - g.skive[2]], ID, "", "Bolte"); s.ny(skive(bo), [...q, zt + tf], ID, "", "Bolte"); s.ny(moetrik(bo), [...q, zt + tf + g.skive[2]], ID, "", "Bolte"); } });
  const fl = flade(profilKontur(p.profil)), sn = iSnit(fl, pr), eg = (fl.A * 1e-6 * m.rho * 9.81) / 1000, F = (p.last + p.talje) * 9.81 * p.dyn, sp = B + rb; s.regn = bjaelkeKort({ L: sp, g: eg, p: 0, F, sn, m, krav: 500, profil: p.profil }).map((k) => ({ ...k, antag: [`Last ${tal(p.last, 0)} kg + talje ${tal(p.talje, 0)} kg med stødtillæg ${tal(p.dyn)}`, ...k.antag] }));
  const rf = flade(roerKontur(rb, rt).ydre), ri = flade(roerKontur(rb, rt).huller[0]), Ar = rf.A - ri.A, Ir = rf.Ix - ri.Ix, Fd = 1.5 * F, HF = 0.05 * Fd; s.regn.push(soejleKort({ navn: "Stolpe (last helt ude ved den ene side)", id: "stolpe", N: Fd + 1.2 * eg * L / 2, L: zt, K: 2, A: Ar, I: Ir, m, M: HF * zt, W: Ir / (rb / 2) })); s.regn.at(-1).antag.push("Vandret kraft på 5 % af lasten i toppen (skub og skævt træk)");
  const e = fod / 2 - 75, vip = HF * H / (Fd * e); s.regn.push(kort({ id: "vaelt", navn: "Væltning på tværs", ind: [ind("Fodlængde", tal(fod), "mm"), ind("Højde", tal(H), "mm")], antag: ["Lasten hænger lodret midt i bukken", "Plant og bæredygtigt gulv"], formel: "H·h / (F·e) ≤ 1/1,5", trin: [`e = ${tal(e)} mm, vandret kraft 5 %`], res: `Sikkerhed ${tal(1 / vip)}`, krav: "≥ 1,5", udnyt: 1.5 * vip, kilder: ["Ligevægt (statik)"] }));
  const S = ramme({ noder: [{ x: -sp / 2, y: 0, fast: [1, 1, 0] }, { x: sp / 2, y: 0, fast: [0, 1, 0] }, { x: -sp / 2, y: zt + h / 2 }, { x: 0, y: zt + h / 2, P: [0, -F] }, { x: sp / 2, y: zt + h / 2 }], elementer: [[0, 2, Ar, Ir], [1, 4, Ar, Ir], [2, 3, fl.A, sn.I], [3, 4, fl.A, sn.I]].map(([a, b, A, I]) => ({ a, b, E: m.E, A, I, q: a > 1 ? [0, -eg] : undefined })) });
  s.sim = { navn: "Portalramme med fuld last midt på", ...S, udn: S.elem.map((q, i) => (abs(q.N) / (i < 2 ? Ar : fl.A) + abs(q.M) / (i < 2 ? Ir / (rb / 2) : sn.W)) / (m.fy / 1.1)) };
  s.info = [["Løftehøjde under bjælke", `${tal(zt)} mm`], ["Fri bredde", `${tal(B)} mm`], ["Regningsmæssig last", `${tal(Fd / 1000)} kN`]]; s.advarsler.push("Løftegrej er omfattet af Maskindirektivet/Maskinforordningen: risikovurdering, prøvebelastning, mærkning og CE-mærkning skal udføres, før bukken bruges.", "Svejsninger, bolte og løbekat er ikke beregnet."); return s;
}

// ================= Kabinet (produkt til 3D-print eller fræsning) =================
function kabinet(p) {
  const s = samling("kabinet", `Kabinet ${tal(p.L)}×${tal(p.B)}×${tal(p.H)}`, p), t = p.t, L = p.L, B = p.B, H = p.H, d = 4, ps = d / 2 + 2.4, hx = L / 2 - t - ps + 0.4, hy = B / 2 - t - ps + 0.4, hj = [[-hx, -hy], [hx, -hy], [hx, hy], [-hx, hy]], r = min(p.r, L / 4, B / 4, ((t + ps - 0.4) * 1.414 - d / 2 - 1.2) / 0.4142), lt = max(3, t), yd = rekt(L, B, r), X = L / 2 - t, Y = B / 2 - t, q = 2 * ps;
  if (min(X, Y) < q + 4) throw new Error("Kabinettet er for smalt til skruetårnene."); const hyl = H - t - lt, hu = min(hyl - 2, 16);
  if (naesteLaengde(lt + 7) > lt + hu - 1) throw new Error("Kabinettet er for lavt til skruerne. Gør det højere eller væggen tyndere.");
  // hulrummet med fire massive hjørner til skruerne (gevind i nominel diameter, samme forenkling som skruen)
  const inder = rund([[-X + q, -Y, 1], [X - q, -Y, 1], [X - q, -Y + q, ps * 0.8], [X, -Y + q, 1], [X, Y - q, 1], [X - q, Y - q, ps * 0.8], [X - q, Y, 1], [-X + q, Y, 1], [-X + q, Y - q, ps * 0.8], [-X, Y - q, 1], [-X, -Y + q, 1], [-X + q, -Y + q, ps * 0.8]]);
  const lag = (h, b) => ({ h, ydre: yd, huller: [inder, ...(b ? hj.map(([x, y]) => cirkel(d / 2, x, y)) : [])] }), net = p.vent && 2 * Y > 40 && L * 0.3 < 2 * (X - q) ? Array.from({ length: 5 }, (_, i) => rekt(L * 0.3, 2.4, 1.1, 0, (i - 2) * 6)) : [];
  s.ny({ id: "bund", navn: "Kabinetbund", mat: p.mat, legemer: [lagLegeme([{ h: t, ydre: yd, huller: net }, lag(hyl - hu, false), lag(hu, true)])], note: `4 skruehuller M${d}, ${tal(hu)} mm dybe` }, [0, 0, 0]);
  s.ny({ id: "laag", navn: "Låg", mat: p.mat, legemer: [lagLegeme([{ h: lt, ydre: yd, huller: hj.map(([x, y]) => cirkel(GEV[d].fri / 2, x, y)) }])] }, [0, 0, H - lt]); for (const [x, y] of hj) s.ny(skrue(d, naesteLaengde(lt + 7)), [x, y, H], RETNING["-z"]);
  s.snit = { syn: "front", p: [0, -hy, H / 2] }; s.info = [["Indvendigt", `${tal(L - 2 * t)}×${tal(B - 2 * t)}×${tal(hyl)} mm`]]; s.advarsler.push("Tæthedsklasse (IP) er ikke eftervist."); return s;
}

// ================= Fri model: dele beskrevet som kasser, cylindre, rør og profiler =================
const tl = (v, std, mi, ma) => { const x = Number(v); return Number.isFinite(x) ? min(ma, max(mi, x)) : std; }, tx = (v, n = 60) => String(v ?? "").replace(/[<>]/g, "").slice(0, n);
/** Renser en beskrivelse (fx fra AI'en): kun kendte former, tal i rimelige grænser, højst 60 dele. */
export function rensFri(o) {
  o = o || {};
  const dele = (Array.isArray(o.dele) ? o.dele : []).slice(0, 60).map((d) => { const f = ["kasse", "cylinder", "roer", "profil", "plade"].includes(d?.form) ? d.form : null; if (!f) return null; const at = [0, 1, 2].map((i) => tl(d.at?.[i], 0, -50000, 50000)), g = { navn: tx(d.navn, 40) || "Del", form: f, mat: MATERIALER[d.mat] ? d.mat : "s235", at, akse: ["x", "y", "z"].includes(d.akse) ? d.akse : "z", drej: tl(d.drej, 0, -360, 360), antal: round(tl(d.antal, 1, 1, 30)), trin: [0, 1, 2].map((i) => tl(d.trin?.[i], 0, -50000, 50000)) };
    if (f === "kasse") g.maal = [0, 1, 2].map((i) => tl(d.maal?.[i], 100, 0.5, 30000)); else if (f === "plade") { g.punkter = (d.punkter || []).slice(0, 60).map((q) => [tl(q?.[0], 0, -30000, 30000), tl(q?.[1], 0, -30000, 30000)]); g.h = tl(d.h, 10, 0.5, 5000); if (g.punkter.length < 3) return null; } else if (f === "profil") { g.profil = PROFILER[d.profil] ? d.profil : "IPE200"; g.h = tl(d.h, 1000, 1, 30000); } else { g.d = tl(d.d, 50, 0.5, 10000); g.h = tl(d.h, 100, 0.5, 30000); if (f === "roer") g.t = tl(d.t, 5, 0.2, g.d / 2 - 0.1); }
    if (f !== "roer" && f !== "profil") g.huller = (d.huller || []).slice(0, 60).map((q) => ({ x: tl(q.x, 0, -30000, 30000), y: tl(q.y, 0, -30000, 30000), d: tl(q.d, 10, 0.5, 5000) })); return g; }).filter(Boolean);
  return { navn: tx(o.navn) || "Egen konstruktion", svar: tx(o.svar, 300), dele };
}
function fri(p) {
  const o = rensFri(p.model || {}), s = samling("fri", o.navn, { model: o }); if (!o.dele.length) throw new Error("Der er ingen dele at vise.");
  o.dele.forEach((d, i) => {
    const hul = (d.huller || []).map((q) => cirkel(q.d / 2, q.x, q.y)); let l;
    if (d.form === "kasse") l = { h: d.maal[2], ydre: rekt(d.maal[0], d.maal[1]), huller: hul }; else if (d.form === "plade") { let L = poly(d.punkter); if (flade(L).A < 0) L = poly([...d.punkter].reverse()); l = { h: d.h, ydre: L, huller: hul }; } else if (d.form === "profil") l = { h: d.h, ydre: profilKontur(d.profil) }; else l = { h: d.h, ydre: cirkel(d.d / 2), huller: d.form === "roer" ? [cirkel(d.d / 2 - d.t)] : hul };
    const del = { id: `fri${i + 1}`, navn: d.navn, mat: d.mat, legemer: [lagLegeme([l])] }, R = RETNING[d.akse], Md = d.drej ? gange(R, drejOm([0, 0, 1], rad(d.drej))) : R; for (let k = 0; k < d.antal; k++) s.ny(del, add(d.at, d.trin, k), Md);
  });
  s.advarsler.push("Fri model: kun geometri og vægt er regnet. Styrke er ikke eftervist."); return s;
}

export const SKABELONER = {
  gearkasse: { navn: "Gearkasse", studie: "Maskin", tekst: "Ligefortandet gear med hus, aksler, lejer, kiler, tætninger og skruer", byg: gearkasse, param: [P("P", "Effekt", "kW", 1.5, 0.05, 30, { kraeves: true }), P("n1", "Omdrejninger ind", "o/min", 1450, 50, 3000, { kraeves: true }), P("i", "Udveksling", ":1", 4, 1, 6, { kraeves: true, trin: 0.1 }), P("Lh", "Levetid", "timer", 10000, 500, 60000), P("KA", "Stødfaktor K_A", "", 1.25, 1, 2.25, { trin: 0.05 }), V("hjul", "Tandhjul", "42crmo4", HJUL), V("hus", "Hus", "alu", { alu: "Aluminium 6082", s235: "Stål S235", gjl250: "Støbejern GJL-250" }), P("z1", "Tænder på drevet", "", 21, 17, 40, { hel: true, avanceret: true }), P("m", "Modul (0 = Jarvis vælger)", "mm", 0, 0, 6, { trin: 0.25, avanceret: true }), P("b", "Tandbredde (0 = Jarvis vælger)", "mm", 0, 0, 100, { avanceret: true })] },
  bjaelke: { navn: "Stålbjælke", studie: "Konstruktion", tekst: "IPE- eller HEB-profil med endeplader, boltehuller og huller i kroppen", byg: staalbjaelke, param: [V("profil", "Profil", "IPE200", Object.fromEntries(Object.keys(PROFILER).map((k) => [k, k]))), P("L", "Længde", "mm", 4000, 300, 15000, { kraeves: true, trin: 10 }), V("mat", "Stål", "s235", STAAL), P("g", "Fast last ud over egenvægt", "kN/m", 2, 0, 100, { kraeves: true, trin: 0.1 }), P("p", "Nyttelast", "kN/m", 4, 0, 100, { kraeves: true, trin: 0.1 }), P("F", "Enkeltkraft midt på", "kN", 0, 0, 500, { trin: 0.5 }), P("krav", "Nedbøjningskrav L/…", "", 300, 100, 1000, { hel: true }), P("stoettet", "Holdt mod kipning (1 = ja)", "", 0, 0, 1, { hel: true }), P("tp", "Endeplade", "mm", 12, 0, 40), V("bolt", "Bolte i endeplade", 16, { 12: "M12", 16: "M16", 20: "M20" }), P("huller", "Huller i kroppen", "stk", 0, 0, 20, { hel: true }), P("hulD", "Huldiameter", "mm", 40, 5, 250), P("hulKant", "Første hul fra enden", "mm", 400, 30, 5000), P("hulY", "Hullernes højde fra midten", "mm", 0, -150, 150)] },
  spaer: { navn: "Gitterspær i træ", studie: "Konstruktion", tekst: "W-spær med spærfod, spærhoved, gitter og tandplader, regnet med sne", byg: spaer, param: [P("L", "Spændvidde", "mm", 8000, 3000, 14000, { kraeves: true, trin: 50 }), P("v", "Taghældning", "°", 25, 15, 50, { kraeves: true }), P("cc", "Spærafstand", "mm", 1000, 400, 1200, { trin: 10 }), P("g", "Tagets vægt", "kN/m²", 0.6, 0.1, 2, { trin: 0.05 }), P("gl", "Loftets vægt", "kN/m²", 0.3, 0, 1, { trin: 0.05 }), P("ud", "Udhæng", "mm", 400, 0, 1000, { trin: 10 }), V("mat", "Træ", "c24", { c18: "C18", c24: "C24", c30: "C30" }), P("b", "Bredde", "mm", 45, 35, 100), P("ho", "Spærhoved, højde", "mm", 170, 95, 300), P("hu", "Spærfod, højde", "mm", 145, 95, 300), P("hd", "Gitter, højde", "mm", 95, 70, 200)] },
  loeftebuk: { navn: "Løftebuk", studie: "Maskin", tekst: "Portal til kædetalje: bjælke, stolper, fødder, bolte og stabilitet", byg: loeftebuk, param: [P("last", "Løftekapacitet", "kg", 500, 50, 3000, { kraeves: true, trin: 10 }), P("B", "Fri bredde", "mm", 2500, 800, 6000, { kraeves: true, trin: 10 }), P("H", "Højde til overkant", "mm", 2600, 1200, 5000, { kraeves: true, trin: 10 }), V("profil", "Bjælke", "HEB140", Object.fromEntries(Object.keys(PROFILER).filter((k) => /HEB(1[2468]0|200)|IPE(2[0247]0|3\d0|400)/.test(k)).map((k) => [k, k]))), P("rb", "Stolpe, rørbredde", "mm", 100, 60, 160, { trin: 10 }), P("fod", "Fodlængde", "mm", 1400, 600, 3000, { trin: 10 }), P("talje", "Taljens vægt", "kg", 25, 0, 300), P("dyn", "Stødtillæg", "", 1.25, 1.1, 2, { trin: 0.05 })] },
  kabinet: { navn: "Kabinet til elektronik", studie: "Produkt", tekst: "Boks med låg, skruetårne og ventilation – til 3D-print eller fræsning", byg: kabinet, param: [P("L", "Længde", "mm", 120, 40, 400, { kraeves: true }), P("B", "Bredde", "mm", 80, 40, 300, { kraeves: true }), P("H", "Højde", "mm", 45, 20, 200, { kraeves: true }), P("t", "Vægtykkelse", "mm", 2.4, 1.2, 8, { trin: 0.1 }), P("r", "Hjørnerunding", "mm", 6, 1, 30), P("vent", "Ventilation (1 = ja)", "", 1, 0, 1, { hel: true }), V("mat", "Materiale", "pla", { pla: "PLA (3D-print)", alu: "Aluminium" })] },
  ...BYG_SELV,
  fri: { navn: "Fri konstruktion", studie: "Produkt", tekst: "Beskriv delene, så bygger Jarvis dem af rigtige legemer", byg: fri, param: [] },
};
/** Parametre med standardværdier, grænser og hele tal. Ukendte navne smides væk. */
export function rensParam(type, p = {}) { const ud = {}; if (type === "fri") return { model: rensFri(p.model) }; for (const q of SKABELONER[type].param) { let v = p[q.k]; if (q.valg) v = q.valg[v] ? (typeof q.std === "number" ? Number(v) : v) : q.std; else { v = v === "" || v == null || !Number.isFinite(Number(v)) ? q.std : min(q.max, max(q.min, Number(v))); if (q.hel) v = round(v); } ud[q.k] = v; } return ud; }
export function byg(type, param) {
  const sk = SKABELONER[type]; if (!sk) throw new Error("Ukendt konstruktion."); const s = sk.byg(rensParam(type, param)); delete s.ny;
  for (const d of Object.values(s.dele)) { d.volumen = d.legemer.reduce((v, l) => v + l.volumen, 0); d.masse = mat(d.mat)?.rho ? (d.volumen * mat(d.mat).rho) / 1e9 : null; d.lo = [0, 1, 2].map((i) => min(...d.legemer.map((l) => l.lo[i]))); d.hi = [0, 1, 2].map((i) => max(...d.legemer.map((l) => l.hi[i]))); }
  let ms = 0, T = [0, 0, 0]; s.lo = [1e9, 1e9, 1e9]; s.hi = [-1e9, -1e9, -1e9]; s.udenVaegt = 0;
  for (const k of s.komp) { const d = s.dele[k.del]; if (d.masse == null) s.udenVaegt++; else for (const l of d.legemer) { const w = (l.volumen * mat(d.mat).rho) / 1e9; ms += w; T = add(T, flyt(k.M, k.at, l.tyngde), w); } const [a, b] = [d.lo, d.hi]; k.lo = [1e9, 1e9, 1e9]; k.hi = [-1e9, -1e9, -1e9]; for (let i = 0; i < 8; i++) { const q = flyt(k.M, k.at, [i & 1 ? b[0] : a[0], i & 2 ? b[1] : a[1], i & 4 ? b[2] : a[2]]); for (const j of [0, 1, 2]) { k.lo[j] = min(k.lo[j], q[j]); k.hi[j] = max(k.hi[j], q[j]); } } for (const j of [0, 1, 2]) { s.lo[j] = min(s.lo[j], k.lo[j]); s.hi[j] = max(s.hi[j], k.hi[j]); } }
  s.masse = ms; s.tyngde = ms ? T.map((v) => v / ms) : null; s.stykliste = stykliste(s); s.komp.forEach((k) => { k.pos = s.stykliste.find((r) => r.del === k.del).pos; }); return s;
}
/** Stykliste: ens dele på én linje. Fremstillede dele først, så indkøb, til sidst befæstelse. */
export function stykliste(s) {
  const n = new Map(); for (const k of s.komp) n.set(k.del, (n.get(k.del) || 0) + 1); const orden = (d) => (d.fast ? 2 : d.koeb ? 1 : 0);
  return [...n].map(([id, antal]) => ({ d: s.dele[id], id, antal })).sort((a, b) => orden(a.d) - orden(b.d)).map(({ d, id, antal }, i) => ({ pos: i + 1, del: id, antal, navn: d.navn, norm: d.norm || "", mat: mat(d.mat)?.navn || d.mat, slags: d.fast ? "Befæstelse" : d.koeb ? "Indkøb" : "Fremstilles", maal: d.lo.map((v, j) => tal(d.hi[j] - v, 1)).join(" × "), masse: d.masse, samlet: d.masse == null ? null : d.masse * antal, note: d.note || "" }));
}
