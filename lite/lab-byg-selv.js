// Jarvis Labs – byg selv i træ: terrasse, carport, pergola, hegn, højbed og arbejdsbord som rigtige konstruktioner.
// Hvert stykke træ er sin egen del med tværsnit og kaplængde (del.trae), så 3D, eksploderet tegning, delark, skæreliste,
// opskæringsplan og samletrin kommer af den samme model. Skabelonerne flettes ind i SKABELONER i lab-modeller.js.
// Tal: styrke og stivhed fra lab-mat.js (EN 338), k_mod og γ_M fra DS/EN 1995-1-1. Skruer og beslag er forslag uden beregning.
import { cirkel, flade, klip, lagLegeme, poly, rekt, RETNING, ID } from "./lab-geo.js";
import { GAMMA, ind, kort, tal } from "./lab-calc.js";
import { mat } from "./lab-mat.js";
const { max, min, ceil, floor, round, hypot, atan, cos, sin, SQRT2 } = Math;

const P = (k, navn, enhed, std, mi, ma, extra = {}) => ({ k, navn, enhed, std, min: mi, max: ma, ...extra });
const V = (k, navn, std, valg, extra = {}) => ({ k, navn, std, valg, ...extra });
const samling = (type, navn, param) => { const s = { type, navn, param, dele: {}, komp: [], regn: [], sim: null, advarsler: [], info: [], beslag: [], trin: [], bygSelv: true }; let n = 0; s.ny = (del, at, Mt = ID, navnK = "", gruppe = "") => { s.dele[del.id] ||= del; s.komp.push({ id: `k${++n}`, del: del.id, navn: navnK || del.navn, M: Mt, at, gruppe }); return s.komp.at(-1).id; }; return s; };

export const LAGER = [2400, 3000, 3600, 4200, 4800, 5400];   // typiske lagerlængder i dansk trælast – ret efter egen leverandør
const MAKS = LAGER.at(-1), TR = "c24", mm = (v) => tal(v, 0);

/** Et stykke træ med rektangulært tværsnit. b er målet på tværs (vandret), h det andet mål; længden går langs delens z. */
const stav = (navn, b, h, L, o = {}) => ({ id: `${o.id || navn.toLowerCase().replace(/æ/g, "ae").replace(/ø/g, "oe").replace(/å/g, "aa").replace(/[^a-z0-9]+/g, "-")}-${min(b, h)}x${max(b, h)}-${round(L)}`, navn: `${navn} ${min(b, h)}×${max(b, h)}`, mat: o.mat || TR, trae: { b: min(b, h), h: max(b, h), L: round(L), snit: o.snit || "" }, legemer: [lagLegeme([{ h: L, ydre: rekt(b, h) }])], note: [`Kaplængde ${mm(L)} mm`, o.note].filter(Boolean).join(". ") });
/** Et stykke træ skåret efter en profil (skrå ender, hak). F er profilen i mm, t er tykkelsen. */
/** Det længste mål langs profilens længste kant – så langt et stykke skal der bruges. */
const udstraek = (F) => { let l = 0, r = [1, 0]; F.forEach((a, i) => { const b = F[(i + 1) % F.length], q = hypot(b[0] - a[0], b[1] - a[1]); if (q > l) { l = q; r = [(b[0] - a[0]) / q, (b[1] - a[1]) / q]; } }); const u = F.map((p) => p[0] * r[0] + p[1] * r[1]); return max(...u) - min(...u); };
const profil = (navn, id, F, t, [b, h, L], o = {}) => { if (flade(poly(F)).A < 0) F = [...F].reverse(); L ??= udstraek(F); return { id, navn: `${navn} ${b}×${h}`, mat: o.mat || TR, trae: { b, h, L: round(L), snit: o.snit || "" }, legemer: [lagLegeme([{ h: t, ydre: poly(F) }])], note: [`Kaplængde ${mm(L)} mm`, o.snit, o.note].filter(Boolean).join(". ") }; };
/** Deler [a, b] ved understøtningerne, så intet stykke er længere end lagerlængden. */
export function stykker(a, b, stoetter, maks = MAKS) {
  const n0 = ceil((b - a - 1e-6) / maks);
  naeste: for (let n = n0; n <= n0 + 6; n++) { // del så ligeligt som muligt: den understøtning, der ligger nærmest det ideelle snit. Går det ikke op, så ét stykke mere
    const ud = []; let fra = a;
    for (let i = 1; i < n; i++) { const maal = a + ((b - a) * i) / n, S = stoetter.filter((x) => x > fra + 1 && x < b - 1 && x - fra <= maks + 1e-6 && b - x <= maks * (n - i) + 1e-6).sort((p, q) => Math.abs(p - maal) - Math.abs(q - maal))[0]; if (S == null) continue naeste; ud.push([fra, S]); fra = S; }
    if (b - fra > maks + 1e-6) continue; ud.push([fra, b]); return ud;
  }
  throw new Error("Der er for langt mellem understøtningerne til at samle træet. Vælg mindre afstand.");
}
const jaevnt = (a, b, n) => Array.from({ length: n }, (_, i) => (n === 1 ? (a + b) / 2 : a + ((b - a) * i) / (n - 1)));
const egen = (b, h, m) => b * h * m.rho * 9.81e-9;   // kN/m
/** Bjælke på to understøtninger med jævn last: bøjning og nedbøjning. Laster i kN/m, mål i mm. */
export function boejKort({ id, navn, L, gk, qk, b, h, m, kmod, klasse, lastnavn, krav = 300 }) {
  const qd = gk + 1.5 * qk, M = (qd * L * L) / 8, W = (b * h * h) / 6, I = (b * h ** 3) / 12, fmd = (kmod * m.fm) / GAMMA.trae, sig = M / W, w = (5 * (gk + qk) * L ** 4) / (384 * m.E * I), u = max(sig / fmd, w / (L / krav));
  return kort({ id, navn, ind: [ind("Tværsnit", `${b}×${h}`, "mm"), ind("Spænd", mm(L), "mm"), ind("Egenlast", tal(gk), "kN/m"), ind(lastnavn, tal(qk), "kN/m"), ind("Styrkeklasse", m.navn)], antag: ["Simpelt understøttet med jævnt fordelt last", `k_mod = ${tal(kmod)} (${klasse})`, "Lastkombination 1,0·G + 1,5·Q", "Forskydning, vederlagstryk, krybning og samlinger er ikke kontrolleret"], formel: `σ_m = (q·L²/8)/W ≤ k_mod·f_m,k/γ_M  og  w = 5·q·L⁴/(384·E·I) ≤ L/${krav}`, trin: [`σ_m = ${tal(sig)} MPa (f_m,d = ${tal(fmd)} MPa)`, `w = ${tal(w)} mm (grænse ${tal(L / krav)} mm, øjebliksværdi)`], res: `Udnyttelse ${tal(u * 100, 0)} %`, krav: "≤ 100 %", udnyt: u, kilder: ["DS/EN 1995-1-1 6.1.6 og 7.2", "DS/EN 1995-1-1 tabel 3.1 (k_mod)", `DS/EN 1995-1-1 DK NA (γ_M = ${tal(GAMMA.trae)})`] });
}
const FUND = (top) => ({ id: `fundament-${round(900 + top)}`, navn: "Punktfundament Ø300", mat: "beton", koeb: true, legemer: [lagLegeme([{ h: 900 + top, ydre: cirkel(150) }])], note: `Støbes på stedet, ${mm(900 + top)} mm højt, heraf 900 mm i jorden. Dybden skal passe til jordbunden (frostfri dybde)` });
const slut = (s) => { if (s.regn.some((k) => k.ok === false)) s.advarsler.push("Mindst ét krav er ikke opfyldt med de valgte mål – se Beregninger."); s.advarsler.push("Skruer, beslag og fundamenter er forslag og er ikke beregnet. Bærende konstruktioner skal kontrolleres af en fagperson, før de bygges."); return s; };

// ================= Træterrasse på stolper =================
const BRAET = { "28x120": [28, 120], "28x145": [28, 145] };
function terrasse(p) {
  const { L, B, H } = p, [bt, bb] = BRAET[p.braet], m = mat(TR), bs = 45, hs = 145, hb = 195, st = 95, s = samling("terrasse", `Træterrasse ${tal(L / 1000)} × ${tal(B / 1000)} m`, p);
  const nr = max(1, floor((B + 5) / (bb + 5))), fuge = nr > 1 ? (B - nr * bb) / (nr - 1) : 0, nj = ceil((L - bs) / p.cc) + 1, xs = jaevnt(bs / 2, L - bs / 2, nj), cc = nj > 1 ? xs[1] - xs[0] : L, flade2 = (bt * m.rho * 9.81e-6), last = p.q;
  // strøer: så få rækker dragere som muligt, uden at strøen bliver overbelastet
  const udk = min(300, round(B * 0.1)); let rk = 2, strk; for (; rk <= 8; rk++) { strk = boejKort({ id: "stroe", navn: "Strø mellem dragerne", L: (B - 2 * udk) / (rk - 1), gk: (flade2 * cc) / 1000 + egen(bs, hs, m), qk: (last * cc) / 1000, b: bs, h: hs, m, kmod: 0.65, klasse: "nyttelast, udendørs – anvendelsesklasse 3", lastnavn: "Nyttelast" }); if (strk.ok) break; }
  rk = min(rk, 8); const ys = jaevnt(udk, B - udk, rk), sp = ys[1] - ys[0];
  // dragere: så få stolper som muligt
  const e = 150, bred = rk > 2 ? sp : sp / 2 + udk; let np = 2, drk; for (; np <= 14; np++) { drk = boejKort({ id: "drager", navn: "Drager mellem stolperne", L: (L - 2 * e) / (np - 1), gk: (flade2 * bred) / 1000 + egen(bs, hs, m) * (bred / cc) + egen(bs, hb, m), qk: (last * bred) / 1000, b: bs, h: hb, m, kmod: 0.65, klasse: "nyttelast, udendørs – anvendelsesklasse 3", lastnavn: "Nyttelast" }); if (drk.ok && (L - 2 * e) / (np - 1) <= 2400) break; }
  np = min(np, 14); const px = jaevnt(e, L - e, np), zb = H - bt - hs - hb, medStolpe = zb - 50 >= 150, zt = medStolpe ? 50 : zb, fd = FUND(zt);
  for (const y of ys) for (const x of px) { s.ny(fd, [x, y, -900], ID, "", "fundament"); if (medStolpe) s.ny(stav("Stolpe", st, st, zb - zt, { note: "Sættes i stolpesko på fundamentet" }), [x, y, zt], ID, "", "stolper"); }
  for (const y of ys) for (const [a, b] of stykker(0, L, px)) s.ny(stav("Drager", bs, hb, b - a, { note: "Stødes midt over en stolpe" }), [a, y, zb + hb / 2], RETNING.x, "", "dragere");
  for (const x of xs) s.ny(stav("Strø", bs, hs, B), [x, 0, zb + hb + hs / 2], RETNING.y, "", "stroeer");
  const del = stykker(0, L, xs), spejl = del.map(([a, b]) => [L - b, L - a]).reverse();
  for (let i = 0; i < nr; i++) for (const [a, b] of i % 2 ? spejl : del) s.ny(stav("Terrassebræt", bb, bt, b - a, { note: "Trykimprægneret eller hårdttræ. Stødes midt over en strø" }), [a, bb / 2 + i * (bb + fuge), H - bt / 2], RETNING.x, "", "braedder");
  s.regn = [strk, drk]; s.afsaet = { x: px, y: ys, navn: "Fundamenter" }; s.kaeder = [{ art: "x", pos: xs, navn: "Strøer" }]; s.koter = [[0, "Terræn"], ...(medStolpe ? [[zt, "Overkant fundament"], [zb, "Underkant drager"]] : [[zb, "Overkant fundament og underkant drager"]]), [H, "Overkant terrasse"]]; s.planSkjul = ["braedder"];
  s.beslag = [["Terrasseskruer 4,5 × 60 mm, rustfri A2 eller A4", nr * nj * 2 + del.length * nr * 2, "2 pr. bræt pr. strø"], ["Vinkelbeslag 90 × 90 mm, varmgalvaniseret", nj * rk, "1 pr. kryds mellem strø og drager"], ["Beslagskruer 5 × 40 mm", nj * rk * 8, "8 pr. vinkelbeslag"], ...(medStolpe ? [["Stolpesko til 95 × 95 mm, til indstøbning", np * rk, "1 pr. stolpe"], ["Bræddebolte M10 × 130 mm med skive og møtrik", np * rk * 2, "2 pr. stolpe gennem drager og stolpe"]] : [["Murpap eller fundamentspap", np * rk, "Mellem beton og træ"]]), ["Beton til fundamenter", `${tal(np * rk * Math.PI * 0.15 ** 2 * (0.9 + zt / 1000), 2)} m³`, `${np * rk} fundamenter Ø300`]];
  s.trin = [["fundament", "Sæt fundamenterne af", `Afsæt ${np * rk} fundamenter efter målplanen. Kontrollér, at de to krydsmål er ens, før der støbes.`], ...(medStolpe ? [["stolper", "Rejs stolperne", "Sæt stolperne i lod i stolpeskoene og kap dem i samme højde efter en snor eller laser."]] : []), ["dragere", "Læg dragerne", `Læg dragerne med ${mm(sp)} mm fra midte til midte og bolt dem til stolperne. Giv terrassen et lille fald væk fra huset.`], ["stroeer", "Læg strøerne", `Læg ${nj} strøer med ${mm(cc)} mm fra midte til midte og fastgør dem med vinkelbeslag.`], ["braedder", "Skru brædderne på", `Begynd ved huset. Hold ${tal(fuge, 1)} mm fuge og sæt to skruer i hvert kryds. Forbor ved enderne.`]];
  s.info = [["Areal", `${tal((L * B) / 1e6, 1)} m²`], ["Brædder", `${nr} rækker ${bt}×${bb}, fuge ${tal(fuge, 1)} mm`], ["Strøer", `${nj} stk. pr. ${mm(cc)} mm`], ["Dragere", `${rk} rækker, spænd ${mm((L - 2 * e) / (np - 1))} mm`], ["Fundamenter", `${np * rk} stk.`], ["Nyttelast", `${tal(last)} kN/m²`]];
  s.advarsler.push("Nyttelasten skal vælges efter brugen (DS/EN 1991-1-1 med dansk anneks). Værn er påkrævet, hvor der er fare for fald – se bygningsreglementet."); if (H > 600) s.advarsler.push("Høje terrasser skal afstives mod at vælte sidelæns, fx med skråbånd mellem stolper og dragere."); return slut(s);
}

// ================= Carport og pergola: stolper, remme, spær og skråbånd =================
function overdaekning(p, tag) {
  const { B, L, H } = p, m = mat(TR), st = tag ? 120 : 95, br = 45, fald = tag ? 1 / 40 : 0, a = atan(fald), udy = tag ? 200 : 300, ud = p.ud, s = samling(tag ? "carport" : "pergola", `${tag ? "Carport" : "Pergola"} ${tal(B / 1000)} × ${tal(L / 1000)} m`, p);
  const ny = max(2, ceil((L - st) / 3000) + 1), ys = jaevnt(st / 2, L - st / 2, ny), afst = ys[1] - ys[0], xr = [st / 2, B - st / 2], spaend = B - st, sne = tag ? 0.8 * 1.0 : 0, gt = tag ? p.g : 0;
  const nsp = ceil((L + 2 * udy - br) / p.cc) + 1, sy = jaevnt(-udy + br / 2, L + udy - br / 2, nsp), cc = sy[1] - sy[0];
  // spær og rem: mindste tværsnit, der holder
  let hsp = 145, spk = null, hr = tag ? 195 : 145, rmk = null;
  if (tag) { for (hsp of [145, 170, 195, 220, 245]) { spk = boejKort({ id: "spaer", navn: "Spær mellem remmene", L: spaend, gk: (gt * cc) / 1000 + egen(br, hsp, m), qk: (sne * cc) / 1000, b: br, h: hsp, m, kmod: 0.9, klasse: "sne er korttidslast, overdækket – anvendelsesklasse 2", lastnavn: "Sne" }); if (spk.ok) break; }
    const bred = B / 2 + ud; for (hr of [195, 220, 245]) { rmk = boejKort({ id: "rem", navn: "Rem mellem stolperne", L: afst, gk: (gt * bred) / 1000 + egen(br, hsp, m) * (bred / cc) + egen(br, hr, m), qk: (sne * bred) / 1000, b: br, h: hr, m, kmod: 0.9, klasse: "sne er korttidslast, overdækket – anvendelsesklasse 2", lastnavn: "Sne" }); if (rmk.ok) break; } s.regn = [spk, rmk]; }
  const zu = [H, H + fald * spaend], z1 = H + hr, fd = FUND(50), remme = stykker(-udy, L + udy, ys), hw = 47.5, ben = min(700, (afst - st) / 2 - hw * SQRT2 - 25);   // to skråbånd må ikke mødes midt i faget
  // skråbånd: 45 × 95 med 45° i begge ender, mellem stolpens side og remmens underside
  const d = [1 / SQRT2, 1 / SQRT2], n = [-1 / SQRT2, 1 / SQRT2], A = [0, -ben], Bq = [ben, 0], ee = 3 * hw; let F = [[A[0] - d[0] * ee - n[0] * hw, A[1] - d[1] * ee - n[1] * hw], [Bq[0] + d[0] * ee - n[0] * hw, Bq[1] + d[1] * ee - n[1] * hw], [Bq[0] + d[0] * ee + n[0] * hw, Bq[1] + d[1] * ee + n[1] * hw], [A[0] - d[0] * ee + n[0] * hw, A[1] - d[1] * ee + n[1] * hw]]; F = klip(klip(F, [-1, 0], 0), [0, 1], 0);
  const baand = ben >= 300 ? profil("Skråbånd", `skraabaand-${round(ben)}`, F, br, [br, 95], { snit: "Begge ender skæres i 45°" }) : null;
  xr.forEach((x, i) => { for (const [j, y] of ys.entries()) { s.ny(fd, [x, y, -900], ID, "", "fundament"); s.ny(stav("Stolpe", st, st, zu[i] - 50, { note: "Sættes i stolpesko på fundamentet" }), [x, y, 50], ID, i && fald ? "Stolpe, høj side" : "", "stolper");
      if (baand) { if (j < ny - 1) s.ny(baand, [x - br / 2, y + st / 2, zu[i]], RETNING.x, "", "skraabaand"); if (j > 0) s.ny(baand, [x + br / 2, y - st / 2, zu[i]], RETNING["-x"], "", "skraabaand"); } }
    for (const [y0, y1] of remme) s.ny(stav("Rem", br, hr, y1 - y0, { note: "Stødes midt over en stolpe" }), [x, y0, zu[i] + hr / 2], RETNING.y, "", "remme"); });
  // spær med hak over hver rem, så det hviler fladt
  const xa = xr.map((x) => x - br / 2), xb = xr.map((x) => x + br / 2), zl = (x) => z1 + fald * (x - xb[0]), hv = hsp / cos(a), x0 = -ud, x1 = B + ud, SP = fald ? [[x0, zl(x0)], [xa[0], zl(xa[0])], [xa[0], z1], [xb[0], z1], [xa[1], zl(xa[1])], [xa[1], zl(xb[1])], [xb[1], zl(xb[1])], [x1, zl(x1)], [x1, zl(x1) + hv], [x0, zl(x0) + hv]] : [[x0, z1], [x1, z1], [x1, z1 + hv], [x0, z1 + hv]];
  const spaer = profil(tag ? "Spær" : "Tværbjælke", "spaer", SP, br, [br, hsp], { snit: fald ? `Hak ${br} mm bredt og ${tal(br * fald, 1)} mm dybt over hver rem (fald 1:40)` : "" }); for (const y of sy) s.ny(spaer, [0, y + br / 2, 0], RETNING["-y"], "", "spaer");
  let nl = 0; if (tag) { // lægter fladt på spærene, parallelt med remmene
    const lb = 73, lh = 38, t = [cos(a), sin(a)], no = [-sin(a), cos(a)], R = [[-lb / 2 * t[0], -lb / 2 * t[1]], [lb / 2 * t[0], lb / 2 * t[1]], [lb / 2 * t[0] + lh * no[0], lb / 2 * t[1] + lh * no[1]], [-lb / 2 * t[0] + lh * no[0], -lb / 2 * t[1] + lh * no[1]]], lx = jaevnt(x0 + 60, x1 - 60, ceil((x1 - x0 - 120) / 600) + 1); nl = lx.length;
    for (const x of lx) for (const [y0, y1] of stykker(-udy, L + udy, sy)) s.ny(profil("Taglægte", `laegte-${round(y1 - y0)}`, R, y1 - y0, [lh, lb, y1 - y0], { note: "Stødes midt over et spær" }), [x, y1, zl(x) + hv], RETNING["-y"], "", "laegter"); }
  s.afsaet = { x: xr, y: ys, navn: "Fundamenter" }; s.kaeder = [{ art: "y", pos: sy, navn: tag ? "Spær" : "Tværbjælker" }]; s.koter = [[0, "Terræn"], [50, "Overkant fundament"], [H, "Underkant rem, lav side"], ...(fald ? [[zu[1], "Underkant rem, høj side"]] : []), [zl(x1) + hv + (tag ? 38 : 0), "Øverste punkt"]];
  const areal = ((x1 - x0) * (L + 2 * udy)) / 1e6;
  s.beslag = [["Stolpesko til " + st + " × " + st + " mm, til indstøbning", 2 * ny, "1 pr. stolpe"], ["Bræddebolte M12 × " + (st + 60) + " mm med skive og møtrik", 2 * ny * 2, "2 pr. samling mellem stolpe og rem (rem på laske eller i udskæring)"], ["Vinkelbeslag 90 × 90 mm, varmgalvaniseret", nsp * 2, "1 pr. spær pr. rem"], ["Beslagskruer 5 × 40 mm", nsp * 2 * 8, "8 pr. vinkelbeslag"], ...(baand ? [["Konstruktionsskruer 6 × 120 mm", s.komp.filter((k) => k.gruppe === "skraabaand").length * 4, "2 i hver ende af skråbåndet"]] : []), ...(tag ? [["Skruer 5 × 80 mm til lægter", nl * nsp * 2, "2 pr. kryds mellem lægte og spær"], ["Tagplader (fx trapezplader af stål eller plast)", `${tal(areal, 1)} m²`, "Er ikke tegnet. Læg efter leverandørens anvisning"]] : []), ["Beton til fundamenter", `${tal(2 * ny * Math.PI * 0.15 ** 2 * 0.95, 2)} m³`, `${2 * ny} fundamenter Ø300`]];
  s.trin = [["fundament", "Sæt fundamenterne af", `Afsæt ${2 * ny} fundamenter efter målplanen og kontrollér krydsmålene, før der støbes. Støb stolpeskoene i.`], ["stolper", "Rejs stolperne", fald ? `Stolperne i den høje side er ${mm(zu[1] - zu[0])} mm længere, så taget får fald 1:40. Stil dem i lod og støt dem af.` : "Stil stolperne i lod og støt dem af med midlertidige skråstivere."], ["remme", "Læg remmene", "Læg en rem oven på hver række stolper og bolt den fast."], ...(baand ? [["skraabaand", "Sæt skråbånd i", "Skru et skråbånd mellem hver stolpe og remmen. De holder konstruktionen stiv på langs."]] : []), ["spaer", tag ? "Læg spærene" : "Læg tværbjælkerne", `Fordel ${nsp} stk. med ${mm(cc)} mm fra midte til midte og fastgør dem med vinkelbeslag.`], ...(tag ? [["laegter", "Læg lægter og tag", `Skru ${nl} rækker lægter på spærene og læg tagpladerne.`]] : [])];
  s.info = [["Stolper", `${2 * ny} stk. ${st}×${st}`], ["Remme", `${br}×${hr}`], [tag ? "Spær" : "Tværbjælker", `${nsp} stk. ${br}×${hsp} pr. ${mm(cc)} mm`], ["Fri højde", `${mm(H)} mm`], ...(tag ? [["Tagflade", `${tal(areal, 1)} m², fald 1:40`], ["Sne på taget", `${tal(sne)} kN/m² (karakteristisk)`]] : [])];
  s.advarsler.push(tag ? "Vindlast, sug og forankring er ikke regnet. En fritstående carport skal afstives på tværs og forankres mod at løfte sig." : "En pergola er ikke regnet for tag, sne eller sejl. Den skal afstives på tværs."); if (tag) s.advarsler.push("Tjek bygningsreglementets regler for carporte og småbygninger og lokalplanen, før du bygger.");
  return slut(s);
}

// ================= Plankehegn =================
function hegn(p) {
  const { L, H } = p, st = 95, s = samling("hegn", `Hegn ${tal(L / 1000)} m, ${tal(H / 1000)} m højt`, p), nf = max(1, ceil((L - st) / p.felt)), xs = jaevnt(st / 2, L - st / 2, nf + 1), bb = 100, bt = 19, nb = max(2, floor((L + 10) / (bb + 10))), gab = (L - nb * bb) / (nb - 1), zr = H >= 1500 ? [250, H / 2, H - 200] : [250, H - 200];
  for (const x of xs) s.ny(stav("Hegnsstolpe", st, st, H + 900, { note: "900 mm i jorden, støbt i beton eller i stolpebærer. Trykimprægneret til jordkontakt" }), [x, 0, -900], ID, "", "stolper");
  for (const z of zr) for (const [a, b] of stykker(0, L, xs)) s.ny(stav("Løsholt", 45, 95, b - a, { note: "Stødes midt på en stolpe" }), [a, -st / 2 - 22.5, z], RETNING.x, "", "loesholter");
  const br = stav("Hegnsbræt", bb, bt, H - 50); for (let i = 0; i < nb; i++) s.ny(br, [bb / 2 + i * (bb + gab), -st / 2 - 45 - bt / 2, 50], ID, "", "braedder");
  s.afsaet = { x: xs, y: [], navn: "Stolper" }; s.koter = [[-900, "Underkant stolpe"], [0, "Terræn"], [50, "Underkant brædder"], [H, "Overkant hegn"]];
  s.beslag = [["Konstruktionsskruer 6 × 100 mm, varmgalvaniseret", zr.length * (nf + 1) * 2, "2 pr. kryds mellem løsholt og stolpe"], ["Skruer 4,5 × 50 mm, rustfri", nb * zr.length * 2, "2 pr. bræt pr. løsholt"], ["Beton til stolper", `${tal((nf + 1) * (Math.PI * 0.125 ** 2 - 0.095 ** 2) * 0.9, 2)} m³`, `${nf + 1} huller Ø250`]];
  s.trin = [["stolper", "Sæt stolperne", `Grav ${nf + 1} huller på 900 mm og sæt stolperne efter en snor med ${mm(xs[1] - xs[0])} mm fra midte til midte. Stil dem i lod.`], ["loesholter", "Skru løsholterne på", `Sæt ${zr.length} løsholter vandret på stolpernes forside.`], ["braedder", "Sæt brædderne på", `Sæt ${nb} brædder i lod med ${tal(gab, 1)} mm mellemrum og 50 mm fri af jorden.`]];
  s.info = [["Stolper", `${nf + 1} stk. pr. ${mm(xs[1] - xs[0])} mm`], ["Løsholter", `${zr.length} rækker`], ["Brædder", `${nb} stk. ${bt}×${bb}, mellemrum ${tal(gab, 1)} mm`]];
  s.advarsler.push("Vindlast er ikke regnet. Tætte hegn fanger meget vind – sæt stolperne tættere på udsatte steder.", "Tjek reglerne for hegn i skel (hegnsloven) og lokalplanen."); return slut(s);
}

// ================= Højbed =================
function hoejbed(p) {
  const { L, B } = p, t = 28, hb = 145, st = 70, n = max(1, round(p.H / hb)), H = n * hb, s = samling("hoejbed", `Højbed ${mm(L)} × ${mm(B)} × ${mm(H)} mm`, p), c = t + st / 2, mx = L > 1500 ? jaevnt(c, L - c, ceil((L - 2 * c) / 1200) + 1).slice(1, -1) : [];
  const stolpe = stav("Hjørnestolpe", st, st, H); for (const x of [c, ...mx, L - c]) for (const y of [c, B - c]) s.ny(stolpe, [x, y, 0], ID, "", "stolper");
  const lang = stav("Langside", t, hb, L), kort2 = stav("Endestykke", t, hb, B - 2 * t); for (let i = 0; i < n; i++) { const z = hb / 2 + i * hb; for (const y of [t / 2, B - t / 2]) s.ny(lang, [0, y, z], RETNING.x, "", "sider"); for (const x of [t / 2, L - t / 2]) s.ny(kort2, [x, t, z], RETNING.y, "", "ender"); }
  const ns = 4 + mx.length * 2; s.beslag = [["Skruer 5 × 60 mm, rustfri", n * (ns * 2 + 4 * 2), "2 pr. bræt pr. stolpe"], ["Fiberdug eller dampspærre på indersiden", `${tal((2 * (L + B) * H) / 1e6, 1)} m²`, "Beskytter træet mod den fugtige jord"]];
  s.trin = [["stolper", "Læg stolperne klar", `Kap ${ns} stolper på ${mm(H)} mm.`], ["sider", "Skru langsiderne på", `Skru ${n} brædder over hinanden på stolperne, så stolperne sidder indvendigt.`], ["ender", "Luk enderne", "Skru endestykkerne ind mellem langsiderne og fast i hjørnestolperne."]];
  s.info = [["Udvendigt", `${mm(L)} × ${mm(B)} × ${mm(H)} mm`], ["Jord", `ca. ${tal(((L - 2 * t) * (B - 2 * t) * H) / 1e9, 2)} m³`], ["Brædder", `${n} lag ${t}×${hb}`]]; if (H !== p.H) s.advarsler.push(`Højden er rettet til ${mm(H)} mm, så den passer med hele brædder.`); return slut(s);
}

// ================= Arbejdsbord =================
function arbejdsbord(p) {
  const { L, H } = p, pb = 145, pt = 45, n = max(3, round(p.B / pb)), B = n * pb, st = 95, s = samling("arbejdsbord", `Arbejdsbord ${mm(L)} × ${mm(B)} × ${mm(H)} mm`, p), bx = [147.5, L - 147.5], by = [67.5, B - 67.5], zo = H - pt - 47.5, zn = 200;
  const ben = stav("Ben", st, st, H - pt); for (const x of bx) for (const y of by) s.ny(ben, [x, y, 0], ID, "", "ben");
  const tv = stav("Tværsarg", 45, 95, B - 230), ls = stav("Langsarg", 45, 95, L - 390), fs = stav("Fodstræk", 45, 95, L - 340);
  for (const x of bx) for (const z of [zn, zo]) s.ny(tv, [x, 115, z], RETNING.y, "", "stel"); for (const y of by) s.ny(ls, [195, y, zo], RETNING.x, "", "stel"); s.ny(fs, [170, B / 2, zn], RETNING.x, "", "stel");
  if (L > 1600) s.ny(stav("Midtersarg", 45, 95, B - 180, { id: "midtersarg" }), [L / 2, 90, zo], RETNING.y, "", "stel");
  const plade = stav("Bordplanke", pb, pt, L); for (let i = 0; i < n; i++) s.ny(plade, [0, pb / 2 + i * pb, H - pt / 2], RETNING.x, "", "plade");
  s.beslag = [["Konstruktionsskruer 6 × 120 mm", (s.komp.filter((k) => k.gruppe === "stel").length) * 4, "2 i hver ende af sarger og fodstræk"], ["Skruer 5 × 80 mm", n * (L > 1600 ? 3 : 2) * 2, "Bordplanker skrues ned i sargerne"], ["Trælim, vandfast (D3)", "1 flaske", "I alle samlinger"]];
  s.trin = [["ben", "Kap benene", `Kap 4 ben på ${mm(H - pt)} mm.`], ["stel", "Saml stellet", "Saml de to gavle først (to ben og to tværsarger), og forbind dem med langsarger og fodstræk. Mål krydsmålene, før limen hærder."], ["plade", "Læg bordpladen", `Læg ${n} planker tæt og skru dem ned i sargerne. Høvl eller slib samlingerne plane.`]];
  s.info = [["Bordplade", `${mm(L)} × ${mm(B)} mm, ${pt} mm tyk`], ["Højde", `${mm(H)} mm`]]; if (B !== p.B) s.advarsler.push(`Dybden er rettet til ${mm(B)} mm, så bordpladen går op i hele planker.`); s.advarsler.push("Bordets bæreevne er ikke beregnet."); return slut(s);
}

export const BYG_SELV = {
  terrasse: { navn: "Træterrasse", studie: "Byg selv", tekst: "Hævet terrasse på punktfundamenter: stolper, dragere, strøer og brædder med skæreliste", byg: terrasse, param: [P("L", "Længde", "mm", 5000, 1500, 12000, { kraeves: true, trin: 50 }), P("B", "Dybde", "mm", 3000, 1200, 8000, { kraeves: true, trin: 50 }), P("H", "Højde over terræn", "mm", 500, 420, 1500, { trin: 10 }), V("braet", "Terrassebræt", "28x120", { "28x120": "28 × 120 mm", "28x145": "28 × 145 mm" }), P("cc", "Strøafstand, højst", "mm", 600, 300, 600, { trin: 10, avanceret: true }), P("q", "Nyttelast", "kN/m²", 2.5, 1.5, 5, { trin: 0.5, avanceret: true })] },
  carport: { navn: "Carport", studie: "Byg selv", tekst: "Fritstående carport med stolper, remme, skråbånd, spær og lægter – regnet med sne", byg: (p) => overdaekning(p, true), param: [P("B", "Bredde", "mm", 3600, 2700, 7000, { kraeves: true, trin: 50 }), P("L", "Længde", "mm", 6000, 3000, 12000, { kraeves: true, trin: 50 }), P("H", "Fri højde", "mm", 2300, 2000, 3200, { trin: 10 }), P("cc", "Spærafstand, højst", "mm", 800, 400, 1000, { trin: 10 }), P("ud", "Udhæng i siderne", "mm", 300, 100, 600, { trin: 10 }), P("g", "Tagets vægt", "kN/m²", 0.25, 0.1, 1, { trin: 0.05, avanceret: true })] },
  pergola: { navn: "Pergola", studie: "Byg selv", tekst: "Åben pergola med stolper, remme, skråbånd og tværbjælker", byg: (p) => overdaekning(p, false), param: [P("B", "Bredde", "mm", 3000, 1500, 5000, { kraeves: true, trin: 50 }), P("L", "Længde", "mm", 4000, 1500, 9000, { kraeves: true, trin: 50 }), P("H", "Fri højde", "mm", 2200, 1900, 3000, { trin: 10 }), P("cc", "Afstand mellem tværbjælker, højst", "mm", 500, 300, 900, { trin: 10 }), P("ud", "Udhæng", "mm", 300, 100, 600, { trin: 10 })] },
  hegn: { navn: "Plankehegn", studie: "Byg selv", tekst: "Hegn med nedgravede stolper, løsholter og lodrette brædder", byg: hegn, param: [P("L", "Længde", "mm", 9000, 1200, 30000, { kraeves: true, trin: 50 }), P("H", "Højde", "mm", 1800, 800, 2000, { trin: 10 }), P("felt", "Stolpeafstand, højst", "mm", 1800, 900, 2400, { trin: 10 })] },
  hoejbed: { navn: "Højbed", studie: "Byg selv", tekst: "Plantekasse af brædder med indvendige stolper", byg: hoejbed, param: [P("L", "Længde", "mm", 2000, 600, 5000, { kraeves: true, trin: 10 }), P("B", "Bredde", "mm", 1000, 500, 2000, { kraeves: true, trin: 10 }), P("H", "Højde", "mm", 435, 145, 1015, { trin: 145 })] },
  arbejdsbord: { navn: "Arbejdsbord", studie: "Byg selv", tekst: "Solidt værkstedsbord af konstruktionstræ med planker som bordplade", byg: arbejdsbord, param: [P("L", "Længde", "mm", 1800, 1000, 3000, { kraeves: true, trin: 10 }), P("B", "Dybde", "mm", 725, 435, 1015, { trin: 145 }), P("H", "Højde", "mm", 900, 700, 1100, { trin: 10 })] },
};
