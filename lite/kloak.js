// Kloak: forslag til afløb ud fra husets sanitet, det rigtige omrids og grunden + en afløbsplan (kloakplan) i 1:100.
// Spildevand: hvert afløb føres under gulvet til en samleledning, ud gennem fundamentet, rundt om huset til rensebrønd og skelbrønd.
// Regnvand: tagnedløb i husets hjørner → tagbrønde med sandfang → faskine i haven (LAR) eller regnvandsstik ved vejen.
// Alle ledninger har dimension, fald, længde og bundkoter (gulv = 0,00). Bruges når kommunens kloaktegning ikke er hentet.
// Rene funktioner. Mål i mm, lokale koordinater som planen.
import { outerBox } from "./cad-plan.js";
import { terraen } from "./terraen.js";
import { fag, kloakTjek } from "./fag.js";
import { floorsOf } from "./cad.js";
import { levelName, levelView } from "./levels.js";
import { antalRet, anvendRet, instRet, laegRet, maerke } from "./inst-ret.js";
import { iRum, dk, esc, forskyd, iPoly, laengde, naermestKant, omrids, polyAreal, ringSti, rumAf, sanitet, streg, underlag } from "./inst-grund.js";

const r10 = (v) => Math.round(v / 10) * 10, pt = (x, y) => [r10(x), r10(y)], r2 = (v) => Math.round(v * 100) / 100;
export const FALD = { spildevand: 20, regnvand: 10 };   // ‰ – mindste fald for Ø110 i jord
export const KOTE = { gulv: 0, terraen: -0.15, start: -0.45, daekning: 0.75 };   // m. Ledning under terrændæk begynder i -0,45; i jord mindst 0,75 m dækning (frostfri)

/** Hvilken side af huset vender mod vejen? Ud fra adressepunktet (lokalt), ellers skellet nærmest, ellers syd. */
export function streetSide(m, ob = outerBox(m)) {
  const c = [(ob.minX + ob.maxX) / 2, (ob.minY + ob.maxY) / 2], a = m.site?.addrPt;
  if (a && Math.hypot(a[0] - c[0], a[1] - c[1]) > 500) {
    const dx = a[0] - c[0], dy = a[1] - c[1];
    return Math.abs(dx) / ob.w > Math.abs(dy) / ob.d ? (dx > 0 ? "E" : "W") : dy > 0 ? "N" : "S";
  }
  const g = m.site?.grundPts;
  if (g?.length >= 3) {
    const d = { S: ob.minY - Math.min(...g.map((p) => p[1])), N: Math.max(...g.map((p) => p[1])) - ob.maxY, W: ob.minX - Math.min(...g.map((p) => p[0])), E: Math.max(...g.map((p) => p[0])) - ob.maxX };
    return Object.entries(d).sort((p, q) => p[1] - q[1])[0][0];
  }
  return "S";
}

/** Skæring mellem en stråle (fra p i retning d) og skel-polygonen – afstand i mm, eller null. */
function rayToPoly(p, d, poly) {
  let best = null;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length], ex = b[0] - a[0], ey = b[1] - a[1], den = d[0] * ey - d[1] * ex;
    if (Math.abs(den) < 1e-9) continue;
    const t = ((a[0] - p[0]) * ey - (a[1] - p[1]) * ex) / den, u = ((a[0] - p[0]) * d[1] - (a[1] - p[1]) * d[0]) / den;
    if (t > 0 && u >= 0 && u <= 1 && (best == null || t < best)) best = t;
  }
  return best;
}
const RET = { S: [0, -1], N: [0, 1], E: [1, 0], W: [-1, 0] };

/** Faskinens størrelse: rummer 30 mm regn fra tagfladen i plastkassetter (95 % hulrum). Skøn – den endelige størrelse kræver en nedsivningstest. */
export function faskineMaal(tag_m2) {
  const vol = Math.max(1.5, Math.ceil(((tag_m2 * 0.03) / 0.95) * 2) / 2), h = 0.8, b = vol > 4 ? 2 : 1, l = Math.ceil((vol / (b * h)) * 2) / 2;
  return { vol, l, b, h, tag_m2: Math.round(tag_m2) };
}

/**
 * Kloakforslag (separatsystem). opts.regn = "faskine" | "vej".
 * → { ledninger: [{ type, pts, dim, fald, note, inde, bk: [opstrøms, nedstrøms] }], broende: [{ x, y, type, nr, dk, bk }], gennem: [{ x, y, bk, rum }],
 *     udluft: [{ x, y }], sanitet, stik, side, faskine, sum_qs, tag_m2, koter, advarsler[], forslag: true, note }
 */
export function sewerProposal(m, { regn = "faskine", draen = false, faskinePos = null, rbPos = null, skPos = null, tag = null } = {}) {
  if (!m?.walls?.length) return null;
  const ob = outerBox(m), O = omrids(m), side = streetSide(m, ob), g = m.site?.grundPts, n = RET[side], mid = [(ob.minX + ob.maxX) / 2, (ob.minY + ob.maxY) / 2], advarsler = [], FP = fag(m).kloak;
  const ring = ringSti(forskyd(O, 1000)), f = FALD.spildevand / 1000, ledninger = [], broende = [], gennem = [], udluft = [];
  // Rensebrønd ud for husets vejside (lidt forskudt fra midten, så den ikke står foran hoveddøren)
  const langt = side === "S" || side === "N" ? [mid[0] + ob.w * 0.18, mid[1] + n[1] * (ob.d / 2 + 1000)] : [mid[0] + n[0] * (ob.w / 2 + 1000), mid[1] + ob.d * 0.18], tR = ring.tOf(rbPos || langt), rb = pt(...ring.at(tR));
  let toSkel = g?.length >= 3 ? rayToPoly(rb, n, g) : null; if (toSkel == null || toSkel > 40000) toSkel = 6000;
  let ud = Math.max(600, toSkel - 1000), sk = pt(rb[0] + n[0] * ud, rb[1] + n[1] * ud), stik = { x: r10(rb[0] + n[0] * toSkel), y: r10(rb[1] + n[1] * toSkel) };
  // Skelbrønden sat med hånden (der, hvor forsyningens stik ligger): stikket går det korteste stykke videre til skel
  if (skPos) { sk = pt(...skPos); ud = Math.max(1, Math.hypot(sk[0] - rb[0], sk[1] - rb[1])); const inde = g?.length >= 3 && iPoly(g, sk), p = inde ? naermestKant(g, sk).p : [sk[0] + n[0] * 1000, sk[1] + n[1] * 1000]; stik = { x: r10(p[0]), y: r10(p[1]) }; toSkel = ud + Math.hypot(stik.x - sk[0], stik.y - sk[1]); if (g?.length >= 3 && !inde) advarsler.push("Skelbrønden står uden for grunden. Den skal stå på egen grund, tæt på skel."); if (naermestKant(O, sk).d < 1000 || iPoly(O, sk)) advarsler.push("Skelbrønden står for tæt på huset."); }
  // Afløb i bygningen: sanitet pr. vådt rum → grenledninger til en stamme, der går vinkelret ud gennem nærmeste ydervæg
  const san = sanitet(m).filter((q) => q.afl), rum = rumAf(m), grupper = [], faldst = [];
  // Etagerne over stuen: afløbene i hvert vådt rum samles i en faldstamme, der går ned gennem stueplanet og føres op over tag som udluftning
  for (let e = 1; e < floorsOf(m); e++) { let mv; try { mv = levelView(m, e); } catch { continue; } if (!mv?.walls?.length) continue; const S2 = sanitet(mv).filter((q) => q.afl);
    for (const r of rumAf(mv)) { const her = S2.filter((q) => q.rum === r.name && iRum(r, q.x, q.y, 50)); if (!her.length) continue; const a = her.find((q) => q.type === "wc") || her[0], gr = rum.find((x) => iRum(x, a.x, a.y)); if (!gr) continue;
      san.push({ type: "fs", kort: "FS", navn: `Faldstamme fra ${levelName(e)} (${r.name})`, x: a.x, y: a.y, rum: gr.name, afl: 110, qs: r2(her.reduce((p, q) => p + q.qs, 0)), antal: her.length, etage: e }); faldst.push({ x: a.x, y: a.y }); } }
  const saet = [];
  for (const r of rum) { const S = san.filter((q) => q.rum === r.name && q.x >= r.bbox.x0 - 50 && q.x <= r.bbox.x1 + 50 && q.y >= r.bbox.y0 - 50 && q.y <= r.bbox.y1 + 50); if (!S.length) continue; const anker = S.find((q) => q.type === "wc") || S[0], k = naermestKant(O, [anker.x, anker.y]); saet.push({ navn: r.name, S, k, wc: anker.type === "wc" }); }
  // våde rum, der går ud samme sted i samme væg, deler stamme
  for (let i = 0; i < saet.length; i++) for (let j = saet.length - 1; j > i; j--) { const a = saet[i], c = saet[j]; if (a.k.i === c.k.i && Math.hypot(a.k.p[0] - c.k.p[0], a.k.p[1] - c.k.p[1]) < 1500) { if (c.wc && !a.wc) { a.k = c.k; a.wc = true; } a.S.push(...c.S); a.navn += " + " + c.navn; saet.splice(j, 1); } }
  for (const { navn, S, k } of saet) {
    const nn = k.n, E = k.p, dyb = (q) => (E[0] - q.x) * nn[0] + (E[1] - q.y) * nn[1], D = Math.max(...S.map(dyb)), ende = [E[0] - nn[0] * D, E[1] - nn[1] * D], C = pt(E[0] + nn[0] * 1000, E[1] + nn[1] * 1000);
    let gren = 0; for (const q of S) { const fod = [E[0] - nn[0] * dyb(q), E[1] - nn[1] * dyb(q)], L = Math.hypot(q.x - fod[0], q.y - fod[1]); gren = Math.max(gren, L); if (L > 60) ledninger.push({ type: "spildevand", pts: [pt(q.x, q.y), pt(...fod)], dim: `Ø${q.afl}`, fald: `${FALD.spildevand} ‰`, inde: true, note: q.navn }); }
    grupper.push({ navn, S, E: pt(...E), ende: pt(...ende), C, inde: D + gren, t: ring.tOf(C), qs: S.reduce((a, q) => a + q.qs, 0) });
  }
  if (!grupper.length) { const k = naermestKant(O, [mid[0], mid[1] + ob.d * 0.25]), E = k.p, C = pt(E[0] + k.n[0] * 1000, E[1] + k.n[1] * 1000); grupper.push({ navn: "Bad", S: [], E: pt(...E), ende: pt(E[0] - k.n[0] * 1500, E[1] - k.n[1] * 1500), C, inde: 1500, t: ring.tOf(C), qs: 0 }); }
  // Samleledninger rundt om huset: de to veje rundt til rensebrønden – én ledning pr. vej, fra den fjerneste gennemføring
  for (const G of grupper) { const b = ring.between(G.t, tR); G.len = b.len; G.dir = b.dir; }
  let maksRens = 0; const knaek = [];
  for (const dir of [1, -1]) {
    const arm = grupper.filter((G) => G.dir === dir).sort((a, b) => b.len - a.len); if (!arm.length) continue;
    ledninger.push({ type: "spildevand", pts: ring.between(arm[0].t, tR, dir).pts.map(([a, b]) => pt(a, b)), dim: "Ø110", fald: `${FALD.spildevand} ‰`, arm: dir, len0: arm[0].len });
    // Rense-/spulebrønde: hvor ledningen begynder, ved hvert knæk på 90° og så tæt, at der højst er 20 m mellem renseadgangene
    const vej = ring.between(arm[0].t, tR, dir).pts, L = arm[0].len, S = L > 3000 ? [L] : []; let c = 0; for (let i = 1; i < vej.length - 1; i++) { c += Math.hypot(vej[i][0] - vej[i - 1][0], vej[i][1] - vej[i - 1][1]); const u = [vej[i][0] - vej[i - 1][0], vej[i][1] - vej[i - 1][1]], w = [vej[i + 1][0] - vej[i][0], vej[i + 1][1] - vej[i][1]], cos = (u[0] * w[0] + u[1] * w[1]) / ((Math.hypot(...u) || 1) * (Math.hypot(...w) || 1)); if (cos < 0.35) { if (L - c > 1200 && c > 1200) S.push(L - c); knaek.push(vej[i]); } }
    S.sort((a, b) => b - a); const maks = FP.renseafstand * 1000; for (let i = 0; i < S.length; i++) { const naeste = S[i + 1] ?? 0, n = Math.ceil((S[i] - naeste) / maks); for (let j = 1; j < n; j++) S.splice(i + j, 0, S[i] - ((S[i] - naeste) * j) / n); i += Math.max(0, n - 1); }
    for (let i = 0; i < S.length; i++) maksRens = Math.max(maksRens, S[i] - (S[i + 1] ?? 0)); if (!S.length) maksRens = Math.max(maksRens, L);
    for (const s of S) { const p = s === L ? arm[0].C : pt(...ring.at(tR - dir * s)); broende.push({ x: p[0], y: p[1], type: "spulebroend", nr: "", s, len: Math.round(s), arm: dir }); }
  }
  // Koter: rensebrøndens bundkote bestemmes af den gennemføring, der kræver mest; alt andet regnes derfra med 20 ‰
  const TR = terraen(m), dkv = (x, y) => r2(TR.z(x, y) / 1000), minUd = (p) => dkv(...p) - KOTE.daekning - 0.11;   // dækslerne følger terrænet
  const bkR = Math.min(minUd(rb), minUd(sk) + (ud / 1000) * f, ...grupper.map((G) => Math.min(minUd(G.C), KOTE.start - (G.inde / 1000) * f) - ((G.len + 1000) / 1000) * f)), ved = (s) => r2(bkR + (s / 1000) * f);
  for (const G of grupper) { const bkE = ved(G.len + 1000); ledninger.push({ type: "spildevand", pts: [G.ende, G.E, G.C], dim: "Ø110", fald: `${FALD.spildevand} ‰`, inde: true, note: G.navn, stamme: true, bk: [r2(Math.min(KOTE.start, bkE + (G.inde / 1000) * f)), ved(G.len)] }); gennem.push({ x: G.E[0], y: G.E[1], bk: bkE, rum: G.navn }); }
  for (const l of ledninger) if (l.arm) l.bk = [ved(l.len0), r2(bkR)];
  for (const b of broende) if (b.type === "spulebroend") { b.dk = dkv(b.x, b.y); b.bk = ved(b.s); delete b.s; }
  broende.forEach((b, i) => (b.nr = `RB${i + 1}`));
  const bkS = r2(bkR - (ud / 1000) * f), bkStik = r2(bkS - ((toSkel - ud) / 1000) * f);
  broende.unshift({ x: rb[0], y: rb[1], type: "rensebroend", nr: "R1", dk: dkv(...rb), bk: r2(bkR) }, { x: sk[0], y: sk[1], type: "skelbroend", nr: "S1", dk: dkv(...sk), bk: bkS });
  ledninger.push({ type: "spildevand", pts: [rb, sk, [stik.x, stik.y]], dim: "Ø110", fald: `${FALD.spildevand} ‰`, note: "Stikledning", bk: [r2(bkR), bkStik] });
  let gi = 0; for (const q of san.filter((x) => x.type === "ga")) broende.push({ x: q.x, y: q.y, type: "gulvafloeb", nr: `G${++gi}`, sid: q.id });
  // Udluftning over tag: ved den stamme, der ligger længst fra rensebrønden
  const oeverst = [...grupper].sort((a, b) => b.len + b.inde - (a.len + a.inde))[0]; if (faldst.length) udluft.push(...faldst); else if (oeverst) udluft.push({ x: oeverst.ende[0], y: oeverst.ende[1] });
  // Toiletter højst 10 m fra udluftet ledning eller brønd – ellers får stammen sin egen udluftning over tag
  for (const G of grupper) if (G.S.some((q) => q.type === "wc" || q.type === "fs") && G.inde + Math.min(1000 + G.len, ...broende.filter((b) => ["spulebroend", "rensebroend"].includes(b.type)).map((b) => 1000 + Math.hypot(b.x - G.C[0], b.y - G.C[1]))) > 10000 && !udluft.some((u) => Math.hypot(u.x - G.ende[0], u.y - G.ende[1]) < 500)) udluft.push({ x: G.ende[0], y: G.ende[1] });
  if (dkv(...sk) - bkS > 2.2) advarsler.push(`Skelbrønden bliver ${dk(dkv(...sk) - bkS, 2)} m dyb. Tjek stikkets kote hos forsyningen – måske skal rensebrønden flyttes tættere på de våde rum.`);

  // Regnvand: tagnedløb i husets udadvendte hjørner → tagbrønde → faskine i haven eller regnvandsstik ved vejen
  const tag_m2 = polyAreal(forskyd(O, Math.max(0, Math.min(1200, m.roof?.overhang ?? 400)))) / 1e6;   // tagets vandrette flade (det er den, regnen rammer)
  const O4 = forskyd(O, 400), hj = O.map((v, i) => ({ v, i })).filter(({ v, i }) => { const a = O[(i - 1 + O.length) % O.length], b = O[(i + 1) % O.length]; return (v[0] - a[0]) * (b[1] - v[1]) - (v[1] - a[1]) * (b[0] - v[0]) > 0; }).slice(0, 8), fr = FALD.regnvand / 1000;
  const RR = forskyd(O, 2100), rr = ringSti(RR), T0 = hj.map(({ i }, k) => { const p = pt(...O4[i]); return { id: `t${k}`, x: p[0], y: p[1], t: rr.tOf(RR[i]) }; });
  // Tagnedløb og tagbrønde kan flyttes, fjernes og sættes ind (valg.tag); mindst ét bliver stående
  const T1 = laegRet(T0.map((q) => ({ ...q })), tag, { flyttet: (q) => { q.t = rr.tOf([q.x, q.y]); }, ny: (q) => { const p = pt(q.x, q.y); return { x: p[0], y: p[1], t: rr.tOf(p) }; } });
  const tb = (T1.length ? T1 : T0).map((q, k) => { broende.push({ x: q.x, y: q.y, type: "tagbroend", nr: `T${k + 1}`, dk: dkv(q.x, q.y), tid: q.id }); return { p: [q.x, q.y], t: q.t, b: broende.at(-1) }; });
  // Dimensionsgivende regn: 140 l/s pr. hektar på hele tagfladen (normal forudsætning for afløb fra tage)
  const regn_ls = r2(tag_m2 * 0.014), regnDim = regn_ls <= 4 ? "Ø110" : "Ø160";
  const back = { S: "N", N: "S", E: "W", W: "E" }[side], fas = faskineMaal(tag_m2); let maal, mType, faskine = null;
  if (regn === "vej") { maal = pt(sk[0] + (side === "S" || side === "N" ? -1200 : 0), sk[1] + (side === "E" || side === "W" ? -1200 : 0)); mType = "skelbroend"; }
  else {
    // 5 m fra huset og 2 m fra skel: prøv bagsiden først, så siderne
    const halv = (ret) => (ret[0] ? fas.b : fas.b) * 500, ok = (c) => naermestKant(O, c).d >= 5000 + fas.b * 500 - 1 && (!(g?.length >= 3) || (iPoly(g, c) && naermestKant(g, c).d >= 2000 + fas.b * 500 - 1));
    const kand = [back, ...["S", "N", "E", "W"].filter((s) => s !== back && s !== side), side].flatMap((s) => { const d = RET[s], base = [mid[0] + d[0] * (ob.w / 2), mid[1] + d[1] * (ob.d / 2)]; return [0, -0.3, 0.3].flatMap((sk2) => [5600, 7000, 9000].map((a) => ({ s, c: pt(base[0] + d[0] * (a + halv(d)) + (d[0] ? 0 : ob.w * sk2), base[1] + d[1] * (a + halv(d)) + (d[1] ? 0 : ob.d * sk2)) }))); });
    const egen = faskinePos ? { c: pt(...faskinePos), s: Math.abs(faskinePos[0] - mid[0]) / ob.w > Math.abs(faskinePos[1] - mid[1]) / ob.d ? (faskinePos[0] > mid[0] ? "E" : "W") : faskinePos[1] > mid[1] ? "N" : "S" } : null, valgt = egen || kand.find((k) => ok(k.c)) || kand[0];
    if (egen && !ok(egen.c)) { const dh = naermestKant(O, egen.c).d - fas.b * 500, ds = g?.length >= 3 ? (iPoly(g, egen.c) ? naermestKant(g, egen.c).d - fas.b * 500 : -1) : null; advarsler.push(`Faskinen står ${dk(Math.max(0, dh) / 1000)} m fra huset${ds != null ? (ds < 0 ? " og uden for grunden" : ` og ${dk(ds / 1000)} m fra skel`) : ""}. Den skal stå mindst 5 m fra huset og 2 m fra skel.`); }
    else if (!ok(valgt.c)) advarsler.push("Der er ikke plads til en faskine 5 m fra huset og 2 m fra skel. Vælg regnvand til vejen, eller en anden løsning efter aftale med kommunen.");
    maal = valgt.c; mType = "faskine"; const langs = RET[valgt.s][0] ? "y" : "x"; faskine = { ...fas, x: maal[0], y: maal[1], langs, afstandHus: Math.round(naermestKant(O, maal).d - fas.b * 500), afstandSkel: g?.length >= 3 ? Math.round(naermestKant(g, maal).d - fas.b * 500) : null };
  }
  const tUd = rr.tOf(maal), udP = pt(...rr.at(tUd));
  for (const T of tb) { const b = rr.between(T.t, tUd); T.len = b.len; T.dir = b.dir; const q = pt(...rr.at(T.t)); if (Math.hypot(q[0] - T.p[0], q[1] - T.p[1]) > 60) ledninger.push({ type: "regnvand", pts: [T.p, q], dim: "Ø110", fald: `${FALD.regnvand} ‰` }); }
  const slut = Math.hypot(udP[0] - maal[0], udP[1] - maal[1]), bkM = Math.min(dkv(...maal) - KOTE.daekning, ...tb.map((T) => dkv(...T.p) - KOTE.daekning - ((T.len + slut + 1300) / 1000) * fr));
  for (const dir of [1, -1]) { const arm = tb.filter((T) => T.dir === dir).sort((a, b) => b.len - a.len); if (!arm.length) continue; ledninger.push({ type: "regnvand", pts: rr.between(arm[0].t, tUd, dir).pts.map(([a, b]) => pt(a, b)), dim: regnDim, fald: `${FALD.regnvand} ‰`, bk: [r2(bkM + ((arm[0].len + slut) / 1000) * fr), r2(bkM + (slut / 1000) * fr)] }); }
  for (const T of tb) { T.b.vsp = r2(bkM + ((T.len + slut + 1300) / 1000) * fr); T.b.bk = r2(T.b.vsp - FP.sandfang); }   // vandspejlet står i udløbets højde; under det ligger sandfanget
  ledninger.push({ type: "regnvand", pts: [udP, maal], dim: regnDim, fald: `${FALD.regnvand} ‰`, note: regn === "vej" ? "Til regnvandsstik" : "Til faskine", bk: [r2(bkM + (slut / 1000) * fr), r2(bkM)] });
  broende.push({ x: maal[0], y: maal[1], type: mType, nr: mType === "faskine" ? "F1" : "S2", dk: dkv(...maal), bk: r2(bkM) });
  // Omfangsdræn (valgfrit): drænrør langs fundamentet med fald mod en drænbrønd med sandfang, der kobles på regnvandet
  if (draen) { const D = forskyd(O, 500), ds = ringSti(D), t0 = ds.tOf(maal), halv = ds.tot / 2, db = pt(...ds.at(t0)); for (const dir of [1, -1]) ledninger.push({ type: "draen", pts: ds.between(t0 + dir * halv * 0.999, t0, -dir).pts.map(([a, b]) => pt(a, b)), dim: "Ø80", fald: "3 ‰", note: "Omfangsdræn" });
    broende.push({ x: db[0], y: db[1], type: "draenbroend", nr: "D1", dk: dkv(...db) }); ledninger.push({ type: "regnvand", pts: [db, pt(...rr.at(rr.tOf(db)))], dim: "Ø110", fald: `${FALD.regnvand} ‰`, note: "Fra drænbrønd" }); }
  const ud2 = { maksRens: Math.round(Math.max(maksRens, ud) / 100) / 10, // tæl efter på det færdige forslag: knæk uden brønd inden for 1,5 m, og toiletter med over 10 m til udluftning eller brønd
    knaekUden: knaek.filter((p) => !broende.some((b) => ["spulebroend", "rensebroend"].includes(b.type) && Math.hypot(b.x - p[0], b.y - p[1]) < 1500)).length,
    wcLangt: grupper.filter((G) => G.S.some((q) => q.type === "wc" || q.type === "fs") && G.inde + Math.min(1000 + G.len, ...broende.filter((b) => ["spulebroend", "rensebroend"].includes(b.type)).map((b) => 1000 + Math.hypot(b.x - G.C[0], b.y - G.C[1]))) > 10000 && !udluft.some((u) => Math.hypot(u.x - G.ende[0], u.y - G.ende[1]) < 500)).length,
     materiale: FP.materiale, valg: { regn, draen: !!draen, faskinePos: regn === "vej" ? null : faskinePos, rbPos, skPos, tag }, regn_ls, draen: !!draen, ledninger: dedupe(ledninger), broende, gennem, udluft, sanitet: san.map((q) => ({ id: q.id, type: q.type, kort: q.kort, navn: q.navn, x: q.x, y: q.y, rum: q.rum, afl: q.afl, qs: q.qs })), stik, side, faskine, tag_m2: Math.round(tag_m2), sum_qs: r2(san.reduce((a, q) => a + q.qs, 0)), paaTerraen: JSON.stringify(m.site?.terraen || null), koter: { ...KOTE, terraen: dkv(...rb), stik: bkStik }, advarsler, forslag: true,
    note: "Forslag (separatsystem) – ikke kommunens registrerede kloak. Skal projekteres og udføres af autoriseret kloakmester." };
  ud2.tjek = kloakTjek(ud2); return ud2;
}
/** Afløb og brønde, man selv kan sætte ind på kloakplanen. */
export const KLOAK_NYE = [["tag", "Tagbrønd"], ["ga", "Gulvafløb"], ["wc", "WC"], ["hv", "Håndvask"], ["br", "Bruser"], ["bk", "Badekar"], ["kv", "Køkkenvask"], ["vm", "Vaskemaskine"], ["uv", "Udslagsvask"]];
const valgAf = (k) => k.valg || { regn: k.faskine ? "faskine" : "vej", draen: !!k.draen };
/** Regn kloakforslaget igen med de samme valg (efter at et afløb er flyttet). Kommunens aflæste kloak røres ikke. */
export const kloakIgen = (m, valg) => { const k = m.site?.kloak; return k?.forslag ? { ...m, site: { ...m.site, kloak: sewerProposal(m, valg || valgAf(k)) } } : m; };
/** Hvor meget er rettet med hånden på kloakplanen? */
export const kloakRettet = (m) => { const v = m.site?.kloak?.valg || {}; return (v.faskinePos ? 1 : 0) + (v.rbPos ? 1 : 0) + (v.skPos ? 1 : 0) + antalRet(v.tag) + antalRet(m.inst?.vand); };
/**
 * Ret kloakken med hånden. id: "faskine" | "rb" (rensebrønd) | "sk" (skelbrønd) | "t:<id>" (tagbrønd) | "s:<id>" (afløb i huset – det samme som på vandplanen).
 * Koter, længder og faskine regnes om hver gang. → ny model
 */
export function kloakRet(m, h) {
  const k = m.site?.kloak; if (!k?.forslag) return m; const v = { ...valgAf(k) }, id = String(h.id || ""), pos = [Math.round(h.x), Math.round(h.y)];
  if (h.type === "nulstil") return kloakIgen({ ...m, inst: { ...(m.inst || {}), vand: undefined } }, { regn: v.regn, draen: v.draen });
  if (h.type === "ny") return h.punkt.type === "tag" ? kloakIgen(m, { ...v, tag: anvendRet(v.tag, { ...h, punkt: { ...h.punkt } }) }) : kloakIgen(instRet(m, "vand", h));
  if (id.startsWith("s:")) return kloakIgen(instRet(m, "vand", { ...h, id: id.slice(2) }));
  if (id.startsWith("t:")) { if (h.type === "slet" && k.broende.filter((b) => b.type === "tagbroend").length < 2) return m; return kloakIgen(m, { ...v, tag: anvendRet(v.tag, { ...h, id: id.slice(2) }) }); }
  if (h.type === "slet") return id === "faskine" ? kloakIgen(m, { ...v, regn: "vej", faskinePos: null }) : m;
  const felt = { faskine: "faskinePos", rb: "rbPos", sk: "skPos" }[id]; return felt ? kloakIgen(m, { ...v, [felt]: pos }) : m;
}
const dedupe = (ls) => ls.filter((l) => l.pts.length >= 2 && laengde(l.pts) > 50);

export const STYLE = { spildevand: { c: "#8a5a2b", dash: "", navn: "Spildevand" }, regnvand: { c: "#1f6fb2", dash: "10 6", navn: "Regnvand" }, faelles: { c: "#6b3fa0", dash: "", navn: "Fællesledning" }, draen: { c: "#2e8b57", dash: "3 5", navn: "Dræn" } };
export const WELLS = { rensebroend: "Rensebrønd Ø315", spulebroend: "Rense-/spulebrønd Ø315", skelbroend: "Skelbrønd Ø425", tagbroend: "Tagbrønd m. sandfang", sandfang: "Sandfang", faskine: "Faskine", gulvafloeb: "Gulvafløb", draenbroend: "Drænbrønd m. sandfang", broend: "Brønd" };
const PRICE = { spildevand: 1250, regnvand: 950, faelles: 1250, draen: 600, rensebroend: 9500, spulebroend: 7500, skelbroend: 11500, tagbroend: 4500, sandfang: 5500, faskine: 14000, gulvafloeb: 2500, draenbroend: 6500, broend: 6000 };

/** Mængder og pris (vejledende, inkl. gravearbejde, ekskl. moms). Ledninger opgøres pr. type og dimension. */
export function sewerQuantities(k) {
  const len = {}, pr = {}, wells = {};
  for (const l of k?.ledninger || []) { const L = laengde(l.pts) / 1000, key = `${l.type}|${l.dim || "Ø110"}|${l.inde ? "i" : "u"}`; len[l.type] = (len[l.type] || 0) + L; pr[key] = (pr[key] || 0) + L; }
  for (const b of k?.broende || []) wells[b.type] = (wells[b.type] || 0) + 1;
  const rows = [...Object.entries(pr).map(([key, v]) => { const [t, dim, hvor] = key.split("|"); return { post: `${STYLE[t]?.navn || t} ${dim}${hvor === "i" ? " under gulv" : " i jord"}`, mængde: Math.round(v * 10) / 10, enhed: "m", beløb: Math.round(v * (PRICE[t] || 1000) * (hvor === "i" && dim !== "Ø110" ? 0.6 : 1)) }; }),
    ...Object.entries(wells).map(([t, n]) => ({ post: t === "faskine" && k.faskine ? `Faskine ${dk(k.faskine.vol)} m³` : WELLS[t] || t, mængde: n, enhed: "stk", beløb: t === "faskine" && k.faskine ? Math.round(6000 + k.faskine.vol * 3500) : n * (PRICE[t] || 5000) }))];
  return { rows, total: rows.reduce((s, r) => s + r.beløb, 0), len, wells };
}

const kt = (v) => (v == null ? "–" : (v > 0 ? "+" : v < 0 ? "−" : "±") + Math.abs(v).toFixed(2).replace(".", ","));
/**
 * Afløbsplan/kloakplan som tegningsark: planen som underlag, skel, alle ledninger med dimension, fald, længde og bundkoter,
 * nummererede brønde med dæksel- og bundkote, gennemføringer i fundamentet, sanitet, faskine i rigtig størrelse med afstande,
 * signaturforklaring, brøndliste og noter. opts.felt = false udelader titelblokken (når arket lægges i tegningssættet).
 */
const FP0 = (k) => { const b = k.broende.find((x) => x.type === "tagbroend" && x.vsp != null); return b ? b.vsp - b.bk : 0.6; };
export function kloakPlanSVG(m, { title = "Kloakplan", project = "", felt = true } = {}) {
  const k = m.site?.kloak; if (!m.walls?.length) return "";
  const g = m.site?.grundPts || [], ob = outerBox(m), Y = (y) => -y;
  const allP = [[ob.minX, ob.minY], [ob.maxX, ob.maxY], ...g, ...(k?.ledninger || []).flatMap((l) => l.pts), ...(k?.broende || []).map((b) => [b.x, b.y])];
  const minX = Math.min(...allP.map((p) => p[0])), maxX = Math.max(...allP.map((p) => p[0])), minY = Math.min(...allP.map((p) => p[1])), maxY = Math.max(...allP.map((p) => p[1]));
  const span = Math.max(maxX - minX, maxY - minY), fs = Math.max(240, span / (felt ? 60 : 54)), lq = felt ? 1 : 1.2 /* på arket er signaturer og brøndliste større, så de kan læses på A3 */, lw = fs / 9, pad = fs * 3.2, P = [], lab = [];
  const hvid = ` paint-order="stroke" stroke="#fff" stroke-width="${lw * 3}"`;
  if (g.length >= 3) P.push(`<polygon points="${g.map(([x, y]) => `${x},${Y(y)}`).join(" ")}" fill="#f6faf2" stroke="#c2410c" stroke-width="${lw * 1.4}" stroke-dasharray="${lw * 14} ${lw * 5} ${lw * 3} ${lw * 5}"/>`);
  P.push(underlag(m, { fs: fs * 0.9, farve: "#7f868e", fyld: "#dfe3e7" }));
  // Ledninger
  for (const l of k?.ledninger || []) {
    const st = STYLE[l.type] || STYLE.spildevand, tynd = l.inde && !l.stamme;
    P.push(streg(l.pts, st.c, lw * (tynd ? 1.5 : 2.6), st.dash ? st.dash.split(" ").map((v) => +v * lw).join(" ") : ""));
    let bi = 1, bl = 0; for (let i = 1; i < l.pts.length; i++) { const L = Math.hypot(l.pts[i][0] - l.pts[i - 1][0], l.pts[i][1] - l.pts[i - 1][1]); if (L > bl) { bl = L; bi = i; } }
    const a = l.pts[bi - 1], b = l.pts[bi], mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2, ang = (Math.atan2(-(b[1] - a[1]), b[0] - a[0]) * 180) / Math.PI, rot = ang > 90 || ang < -90 ? ang + 180 : ang;
    if (bl > fs * 7 && !tynd) P.push(`<path d="M${-fs * 0.5} ${-fs * 0.3} L0 0 L${-fs * 0.5} ${fs * 0.3}" transform="translate(${mx + ((b[0] - a[0]) / bl) * fs * 3.6} ${Y(my + ((b[1] - a[1]) / bl) * fs * 3.6)}) rotate(${ang})" fill="none" stroke="${st.c}" stroke-width="${lw * 1.6}"/>`);
    if (tynd) { if (bl > fs * 2.4) lab.push(`<text x="${mx}" y="${Y(my)}" dy="${-fs * 0.3}" font-size="${fs * 0.5}" text-anchor="middle" fill="${st.c}" transform="rotate(${rot} ${mx} ${Y(my)})"${hvid}>${esc(l.dim)}</text>`); }
    else if (bl > fs * 6) lab.push(`<text x="${mx}" y="${Y(my)}" dy="${l.type === "regnvand" ? fs * 1.05 : -fs * 0.5}" font-size="${fs * 0.62}" text-anchor="middle" fill="${st.c}" font-weight="600" transform="rotate(${rot} ${mx} ${Y(my)})"${hvid}>${esc(l.dim || "Ø110")}${k.materiale ? ` ${esc(k.materiale)}` : ""} · ${esc(l.fald || "")} · ${dk(laengde(l.pts) / 1000)} m</text>`);
  }
  // Sanitet og gennemføringer
  for (const q of k?.sanitet || []) if (q.type !== "ga") { P.push(`<circle${q.id ? maerke(`s:${q.id}`, q.x, q.y) : ""} cx="${q.x}" cy="${Y(q.y)}" r="${fs * 0.22}" fill="#8a5a2b"/>`); lab.push(`<text x="${q.x + fs * 0.35}" y="${Y(q.y) - fs * 0.25}" font-size="${fs * 0.52}" fill="#5b3a1a" font-weight="600"${hvid}>${esc(q.kort)}</text>`); }
  for (const q of k?.gennem || []) { P.push(`<rect x="${q.x - fs * 0.3}" y="${Y(q.y) - fs * 0.3}" width="${fs * 0.6}" height="${fs * 0.6}" fill="#fff" stroke="#8a5a2b" stroke-width="${lw * 1.4}" transform="rotate(45 ${q.x} ${Y(q.y)})"/>`); lab.push(`<text x="${q.x + fs * 0.55}" y="${Y(q.y) + fs * 0.75}" font-size="${fs * 0.5}" fill="#5b3a1a"${hvid}>BK ${kt(q.bk)}</text>`); }
  for (const u of k?.udluft || []) { P.push(`<circle cx="${u.x}" cy="${Y(u.y)}" r="${fs * 0.42}" fill="#fff" stroke="#8a5a2b" stroke-width="${lw * 1.4}"/><text x="${u.x}" y="${Y(u.y) + fs * 0.2}" font-size="${fs * 0.55}" text-anchor="middle" font-weight="700" fill="#5b3a1a">U</text>`); }
  // Brønde
  for (const b of k?.broende || []) {
    const r = b.type === "skelbroend" ? fs * 0.75 : b.type === "rensebroend" || b.type === "spulebroend" ? fs * 0.58 : b.type === "gulvafloeb" ? fs * 0.3 : fs * 0.45; let rx = r; const pid = !k.forslag ? "" : b.type === "faskine" ? "faskine" : b.type === "rensebroend" ? "rb" : b.nr === "S1" ? "sk" : b.tid ? `t:${b.tid}` : b.sid ? `s:${b.sid}` : "", G0 = `<g${pid ? maerke(pid, b.x, b.y) : ""}>`;
    if (b.type === "faskine") { const F = k.faskine, w = (F ? (F.langs === "x" ? F.l : F.b) : 4) * 1000, h = (F ? (F.langs === "x" ? F.b : F.l) : 2.4) * 1000; rx = w / 2; P.push(`${G0}<rect x="${b.x - w / 2}" y="${Y(b.y) - h / 2}" width="${w}" height="${h}" fill="#dbeafe" stroke="#1f6fb2" stroke-width="${lw * 1.6}" stroke-dasharray="${lw * 4} ${lw * 3}"/></g>`); }
    else P.push(`${G0}<circle cx="${b.x}" cy="${Y(b.y)}" r="${r}" fill="#fff" stroke="#222" stroke-width="${lw * 1.6}"/>${b.type === "gulvafloeb" ? `<path d="M${b.x - r} ${Y(b.y)}H${b.x + r}M${b.x} ${Y(b.y) - r}V${Y(b.y) + r}" stroke="#222" stroke-width="${lw}"/>` : b.type === "tagbroend" ? `<circle cx="${b.x}" cy="${Y(b.y)}" r="${r * 0.4}" fill="#1f6fb2"/>` : ""}</g>`);
    if (b.nr) lab.push(`<text x="${b.x + rx + fs * 0.25}" y="${Y(b.y) - r * 0.3}" font-size="${fs * 0.7}" font-weight="700" fill="#111"${hvid}>${esc(b.nr)}</text>`);
  }
  if (k?.faskine) { const F = k.faskine, b = k.broende.find((x) => x.type === "faskine"); if (b) lab.push(`<text x="${b.x}" y="${Y(b.y) + (F.langs === "x" ? F.b : F.l) * 500 + fs * 0.9}" font-size="${fs * 0.55}" text-anchor="middle" fill="#1f6fb2"${hvid}>${dk(F.l)} × ${dk(F.b)} × ${dk(F.h)} m · ${dk(F.vol)} m³ · ${dk(F.afstandHus / 1000)} m fra hus${F.afstandSkel != null ? ` · ${dk(F.afstandSkel / 1000)} m fra skel` : ""}</text>`); }
  if (k?.stik) P.push(`<path d="M${k.stik.x - fs * 0.6} ${Y(k.stik.y) - fs * 0.6}L${k.stik.x + fs * 0.6} ${Y(k.stik.y) + fs * 0.6}M${k.stik.x + fs * 0.6} ${Y(k.stik.y) - fs * 0.6}L${k.stik.x - fs * 0.6} ${Y(k.stik.y) + fs * 0.6}" stroke="#111" stroke-width="${lw * 2}"/>`, `<text x="${k.stik.x + fs * 0.9}" y="${Y(k.stik.y) - fs * 0.5}" font-size="${fs * 0.7}" font-weight="700" fill="#111"${hvid}>Stik${k.koter?.stik != null ? ` · BK ${kt(k.koter.stik)}` : ""}</text>`);
  // Signaturer, brøndliste og mængder til højre
  const lx = maxX + pad * 0.7, kolB = fs * 19; let ly = Y(maxY) + fs * 0.3; const leg = [], H = (t) => { ly += fs * 1.7; leg.push(`<text x="${lx}" y="${ly}" font-size="${fs * 0.8}" font-weight="700" fill="#111">${esc(t)}</text>`); }, R = (t, o = {}) => { ly += fs * (o.h || 1.0); leg.push(`<text x="${lx + (o.x || 0)}" y="${ly}" font-size="${fs * 0.56}" fill="#222"${o.b ? ' font-weight="700"' : ""}>${esc(t)}</text>`); };
  ly -= fs * 0.9; H("Signaturer");
  for (const t of [...new Set((k?.ledninger || []).map((l) => l.type))]) { ly += fs * 1.15; const st = STYLE[t] || STYLE.spildevand; leg.push(`<line x1="${lx}" y1="${ly - fs * 0.22}" x2="${lx + fs * 2}" y2="${ly - fs * 0.22}" stroke="${st.c}" stroke-width="${lw * 2.6}"${st.dash ? ` stroke-dasharray="${st.dash.split(" ").map((v) => +v * lw).join(" ")}"` : ""}/><text x="${lx + fs * 2.5}" y="${ly}" font-size="${fs * 0.58}" fill="#222">${st.navn}${t === "spildevand" && k?.gennem ? " (tynd = gren under gulv)" : ""}</text>`); }
  if (k?.gennem?.length) { R("Rude = gennemføring i fundament. U = udluftning over tag", { h: 1.25 }); R("Punkt = afløb: WC, HV håndvask, BK badekar, KV køkkenvask,"); R("OM opvask, VM vaskemaskine. G = gulvafløb"); if (k.sanitet?.some((q) => q.type === "fs")) R("FS = faldstamme fra etagen over"); R("DK = dækselkote, VSP = vandspejl, BK = bundkote"); R("Gulv i stuen = ±0,00"); }
  H("Brønde");
  const kol = [0, fs * 2.2, fs * 9.6, fs * 11.9, fs * 14.2, fs * 16.5]; ly += fs * 1.0; ["Nr.", "Type", "DK", "VSP", "BK", "Dybde"].forEach((t, i) => leg.push(`<text x="${lx + kol[i]}" y="${ly}" font-size="${fs * 0.52}" font-weight="700" fill="#444">${t}</text>`));
  for (const b of (k?.broende || []).filter((x) => x.type !== "gulvafloeb").slice(0, 16)) { ly += fs * 0.95; [b.nr || "", b.type === "faskine" && k.faskine ? `Faskine ${dk(k.faskine.vol)} m³` : WELLS[b.type] || b.type, kt(b.dk), b.vsp != null ? kt(b.vsp) : "–", kt(b.bk), b.dk != null && b.bk != null ? dk(b.dk - b.bk, 2) : "–"].forEach((t, i) => leg.push(`<text x="${lx + kol[i]}" y="${ly}" font-size="${fs * 0.54}" fill="#222"${i ? "" : ' font-weight="700"'}>${esc(t)}</text>`)); }
  const q = sewerQuantities(k); H("Ledninger");
  for (const r of q.rows.filter((x) => x.enhed === "m")) R(`${r.post}: ${dk(r.mængde)} m`);
  if (k?.sum_qs) { H("Forudsætninger"); R(`Spildevand fra ${k.sanitet.length} afløb, i alt ${dk(k.sum_qs)} l/s forudsat`); R(`Tagflade ${k.tag_m2} m²${k.faskine ? ` → faskine ${dk(k.faskine.vol)} m³ (30 mm regn)` : ""}`); if (k.regn_ls) R(`Regn: 140 l/s pr. ha × ${k.tag_m2} m² = ${dk(k.regn_ls)} l/s`); if (k.draen) R("Omfangsdræn Ø80 i filtergrus, fald mindst 3 ‰"); R(`Fald: spildevand ${FALD.spildevand} ‰, regnvand ${FALD.regnvand} ‰. Rør: PVC/PP, glatte`); R("Jorddækning mindst 0,75 m uden for huset"); if (k.forslag) { H("Generelle noter"); for (const t of [`Ubenævnte ledninger er Ø110 ${k.materiale || "PP"}, fald mindst 20 ‰`, `Tagbrønde har ${dk(FP0(k), 2)} m sandfang`, "Skelbrøndens kote kontrolleres hos forsyningen, før der graves", "Udføres efter DS 432 af autoriseret kloakmester", "Rørene renses og TV-inspiceres før aflevering"]) R(t); }
    for (const a of k.advarsler || []) for (const d of a.match(/.{1,62}(\s|$)/g) || [a]) leg.push((ly += fs * 0.95, `<text x="${lx}" y="${ly}" font-size="${fs * 0.54}" fill="#b3261e">${esc(d.trim())}</text>`)); }
  const ly0 = Y(maxY); ly = ly0 + (ly - ly0) * lq;
  const tbH = felt ? fs * 5.4 : 0, vx = minX - pad, vy = Y(maxY) - pad, vw = lx + kolB * lq - vx, vh = Math.max(maxY - minY + pad * 2, ly - vy + fs * 1.5) + tbH, tbY = vy + vh - tbH + fs * 0.4, tbX = vx + fs;
  const tb = felt ? `<rect x="${tbX}" y="${tbY}" width="${vw - fs * 2}" height="${tbH - fs * 1.0}" fill="#fff" stroke="#111" stroke-width="${lw * 1.2}"/>
    <text x="${tbX + fs * 0.6}" y="${tbY + fs * 1.3}" font-size="${fs * 1.1}" font-weight="800" fill="#111">${esc(title)}${k?.forslag ? " – forslag" : ""}</text>
    <text x="${tbX + fs * 0.6}" y="${tbY + fs * 2.6}" font-size="${fs * 0.62}" fill="#333">${esc(project || m.site?.adresse || "")} · Mål 1:100 (A3) · Separatsystem · Fald spildevand min. ${FALD.spildevand} ‰, regnvand min. ${FALD.regnvand} ‰</text>
    <text x="${tbX + fs * 0.6}" y="${tbY + fs * 3.7}" font-size="${fs * 0.55}" fill="#9a3412">${esc(k?.note || "Kloak fra kommunens kloaktegning")}</text>` : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" class="kloak-sheet" viewBox="${vx} ${vy} ${vw} ${vh}" font-family="Helvetica,Arial,sans-serif" role="img" aria-label="${esc(title)}">
    <rect x="${vx}" y="${vy}" width="${vw}" height="${vh}" fill="#fff"/>${P.join("")}${lab.join("")}${lq === 1 ? leg.join("") : `<g transform="translate(${lx} ${ly0}) scale(${lq}) translate(${-lx} ${-ly0})">${leg.join("")}</g>`}${tb}
    ${k ? "" : `<text x="${(minX + maxX) / 2}" y="${Y((minY + maxY) / 2) + fs * 3}" font-size="${fs}" text-anchor="middle" fill="#9a3412">Ingen kloak endnu – tryk "Lav kloakforslag" eller hent kommunens kloaktegning</text>`}</svg>`;
}
