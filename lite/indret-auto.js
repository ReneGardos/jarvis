// Automatisk indretning: Jarvis ser på hvert rum (størrelse, døre, vinduer, hvem der bor der), prøver opstillinger, vægge og spejlinger, kontrollerer at man kan komme
// igennem rummet, og vælger den bedste med en begrundelse. Store rum deles i zoner (køkken, spiseplads, stue). Rene funktioner – testes i node.
import { laast } from "./moebel-lag.js";
import { MERE_UDTRYK } from "./stilarter.js";
import { CATALOG } from "./cad-items.js";
import { FAM, nyFam, traeAf } from "./familier.js";
import { STILE, roomKind, roomsOf, setStil, stilOf } from "./finishes.js";
import { OPSTILLINGER, gulvI, kasser, klem, lodret, tyk, udfyld, vandret } from "./omraade.js";

const LOEST = /^(taeppe|pendel|loftslem|gulvlampe|trappe)$/, opst = (id) => OPSTILLINGER.find((o) => o.id === id), m2 = (q) => ((q.x1 - q.x0) * (q.y1 - q.y0)) / 1e6;
/** Fronter og betræk (nr. i siddemoebler.STOFFER) for hver stil. to = køkken og skabe, traemoebler = resten. */
export const UDTRYK = { dansk: { koek: "hvid", rest: "eg", stof: 1 }, lys: { koek: "hvid", rest: "eg", stof: 0 }, trae: { koek: "eg", rest: "eg", stof: 1 }, japandi: { koek: "valnoed", rest: "valnoed", stof: 0 }, kyst: { koek: "hvid", rest: "eg", stof: 7 }, retro: { koek: "valnoed", rest: "valnoed", stof: 5 }, moerk: { koek: "sort", rest: "valnoed", stof: 2 }, klassisk: { koek: "groen", rest: "eg", stof: 5 }, ...MERE_UDTRYK };
/** Stilens farver med det, man selv har blandet (m.finish.bland = { koek, rest, stof }). */
export const udtrykAf = (m, stil = stilOf(m)) => { const U = UDTRYK[stil] || UDTRYK.dansk, b = m?.finish?.bland; return b && Object.keys(b).length ? { ...U, ...b } : U; };
export const medBland = (m, x) => { const b = { ...(m.finish?.bland || {}), ...x }; for (const k of Object.keys(b)) if (b[k] === null || b[k] === undefined) delete b[k]; const f = { ...(m.finish || {}) }; if (x && Object.keys(b).length) f.bland = b; else delete f.bland; return { ...m, finish: f }; };
export const HJEM = { voksne: 2, baby: 0, barn: 0, teen: 0, kontor: false, motion: false, dyr: false };
export const hjemOf = (m) => { const h = m?.meta?.hjem || {}; return { ...HJEM, ...Object.fromEntries(["baby", "barn", "teen"].map((k) => [k, klem(Math.round(+h[k] || 0), 0, 4)])), kontor: !!h.kontor, motion: !!h.motion, dyr: !!h.dyr }; };
export const medHjem = (m, x) => ({ ...m, meta: { ...(m.meta || {}), hjem: { ...hjemOf(m), ...x } } });

/** Hvad er det for et rum? */
export function slagsAf(navn) { const n = String(navn).toLowerCase(); return /alrum|køkken.?stue|stue.?køkken/.test(n) ? "alrum" : /køkken/.test(n) ? "koekken" : /spise/.test(n) ? "spise" : /stue|ophold|salon/.test(n) ? "stue" : /sove|master/.test(n) ? "sove" : /værelse|vaerelse|kammer|børn/.test(n) ? "vaer" : /kontor|arbejd/.test(n) ? "kontor" : /gæst/.test(n) ? "gaest" : /motion|træning|fitness/.test(n) ? "motion" : /bad/.test(n) ? "bad" : /wc|toilet/.test(n) ? "wc" : /bryggers|vask/.test(n) ? "bryg" : /entr|forstue|vindfang/.test(n) ? "entre" : /walk|garderobe/.test(n) ? "walk" : /terrasse|udestue|orangeri|vinterhave/.test(n) ? "ude" : /gang|hall|fordeling|repos/.test(n) ? "gang" : ""; }
/** Opstillinger pr. slags, bedste først. Jarvis måler dem alle og kan vælge en senere, hvis den passer bedre. */
const VALG = {
  stue: ["s-familie", "s-lamel", "s-hjtv", "s-stor", "s-sofa", "s-32", "s-21", "s-hjoerne", "s-chaise", "s-laesenord", "s-day", "s-galleri", "s-kamin", "s-lavt", "s-retro", "s-bibl", "s-u", "s-bio", "s-musik", "h-poker", "h-spil", "h-billard"], koekken: ["k-vinkel-oe", "k-amerikansk", "k-to-oe", "k-hoej-oe", "k-oe", "k-spis", "k-u", "k-vinkel", "k-par", "k-hoej", "k-land", "k-lige", "k-retro", "k-te", "k-hoejvaeg"],
  spise: ["b-oval", "b-lys", "b-vitrine", "b-rattan", "b-stole", "b-bord", "b-krog", "b-rundt", "b-baenk", "b-bistro", "b-lampe"], sove: ["r-nord", "r-master", "r-seng", "r-hotel", "r-himmel", "r-platform", "r-smink", "r-arbejd"], kontor: ["o-nord", "o-reol", "o-bord", "o-hjoerne", "o-moede", "o-kreativ"], gaest: ["o-gaest", "r-seng", "s-day"], motion: ["o-motion", "o-nord", "f-fitness"],
  spil: ["h-billard", "h-spil", "h-poker", "h-tennis"], bio: ["f-bio"], musik: ["f-musik", "s-flygel", "s-musik"], garage: ["g-bil2", "g-bil", "g-vaerk", "g-cykler"],
  baby: ["r-baby", "r-seng"], barn: ["r-koeje", "r-hoej", "r-barn", "r-seng", "r-leg"], teen: ["r-teen", "r-hoej", "r-barn", "r-seng"], bad: ["w-kar", "w-spa", "w-aaben", "w-sauna", "w-lille", "w-smal", "w-wc", "w-vask", "w-walkin"], wc: ["w-wc", "w-smal", "w-lille", "w-vask"], bryg: ["c-taarn", "c-bryg", "c-vaeg", "c-kom", "e-vask"], entre: ["c-nordentre", "c-entre", "c-kom", "c-konsol", "c-sko", "e-fuld"], walk: ["c-walk", "c-oe", "c-skyde", "c-vaeg"], ude: ["u-lounge", "u-spis", "u-pergola", "u-solseng", "u-sol", "u-spa", "u-haenge", "b-bistro", "u-hjoerne"],
};
/** Det, rummet skal kunne. Mangler det, falder buddet langt ned. */
const SKAL = { stue: [/sofa/, "sofa"], sove: [/seng/, "seng"], baby: [/tremmeseng/, "tremmeseng"], barn: [/seng/, "seng"], teen: [/seng/, "seng"], gaest: [/seng|sofa/, "sovepladsen"], bad: [/toilet/, "toilet"], wc: [/toilet/, "toilet"], spise: [/bord/, "spisebord"], kontor: [/bord/, "skrivebord"] };

// ---------------- Kan man komme igennem rummet? ----------------
const boks = (t) => kasser({ ...t, w: t.w || CATALOG[t.type]?.w || 500, d: t.d || CATALOG[t.type]?.d || 500 });
const iR = (r, x, y) => (r.rects?.length ? r.rects : [r.bbox]).some((q) => x > q.x0 - 5 && x < q.x1 + 5 && y > q.y0 - 5 && y < q.y1 + 5);
/** Dørene ind til rummet: [{ x, y }] – et punkt 35 cm inde på gulvet. */
export function doereTil(m, r) { const ud = []; for (const w of m.walls || []) { if (w.floor) continue; const L = Math.hypot(w.x2 - w.x1, w.y2 - w.y1) || 1, ux = (w.x2 - w.x1) / L, uy = (w.y2 - w.y1) / L, k = tyk(w) / 2 + 350; for (const o of w.openings || []) { if (o.type !== "door") continue; for (const s of [1, -1]) { const x = w.x1 + ux * o.pos - uy * k * s, y = w.y1 + uy * o.pos + ux * k * s; if (iR(r, x, y)) ud.push({ x, y, bred: o.width }); } } } return ud; }
/** Går gennem rummet i et net på 15 cm med 60 cm fri bredde. → { doere, naaet (døre, der hænger sammen), frit (andel af det frie gulv, der kan nås) } */
export function gang(m, r, ting = (m.items || []).filter((t) => iR(r, t.x, t.y))) {
  const c = 150, B = r.bbox, nx = Math.ceil((B.x1 - B.x0) / c), ny = Math.ceil((B.y1 - B.y0) / c), K = ting.filter((t) => !LOEST.test(t.type) && !/^(gardin|tvvaeg_)$/.test(t.fam || "")).flatMap(boks), G = new Uint8Array(nx * ny), P = 270; let frit = 0;
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const x = B.x0 + (i + 0.5) * c, y = B.y0 + (j + 0.5) * c; if (!iR(r, x, y)) continue; if (K.some((q) => x > q.x0 - P && x < q.x1 + P && y > q.y0 - P && y < q.y1 + P)) continue; if (![[P, 0], [-P, 0], [0, P], [0, -P]].every(([a, b]) => iR(r, x + a, y + b)) && !D0(m, r, x, y)) continue; G[j * nx + i] = 1; frit++; }
  const D = doereTil(m, r), naer = (d) => { let b = null; for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) if (G[j * nx + i]) { const a = Math.hypot(B.x0 + (i + 0.5) * c - d.x, B.y0 + (j + 0.5) * c - d.y); if (a < 480 && (!b || a < b.a)) b = { a, k: j * nx + i }; } return b?.k ?? -1; }, S = D.map(naer);
  const flod = (s) => { const set = new Set([s]), Q = [s]; while (Q.length) { const k = Q.pop(), i = k % nx, j = (k / nx) | 0; for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const p = i + a, q = j + b, n = q * nx + p; if (p >= 0 && q >= 0 && p < nx && q < ny && G[n] && !set.has(n)) { set.add(n); Q.push(n); } } } return set; };
  if (!D.length || S.every((k) => k < 0)) return { doere: D.length, naaet: 0, frit: D.length ? 0 : 1 }; let bedst = { n: -1 }; for (const s of new Set(S.filter((k) => k >= 0))) { const f = flod(s), n = S.filter((k) => f.has(k)).length; if (n > bedst.n) bedst = { n, f }; }
  return { doere: D.length, naaet: bedst.n, frit: frit ? bedst.f.size / frit : 0 }; }
const D0 = (m, r, x, y) => { let D = cacheD.get(r); if (!D) cacheD.set(r, (D = doereTil(m, r))); return D.some((d) => Math.hypot(d.x - x, d.y - y) < 300); }, cacheD = new WeakMap();

// ---------------- Vinduer og lys ----------------
/** Vinduer i rummet: [{ x, y, side, bred, sill }] med punktet på rummets inderside. */
export function vinduerI(m, r) { const ud = [], B = r.bbox; for (const w of m.walls || []) { if (w.floor || w.type === "int" || (!lodret(w) && !vandret(w))) continue; const L = Math.hypot(w.x2 - w.x1, w.y2 - w.y1) || 1, ux = (w.x2 - w.x1) / L, uy = (w.y2 - w.y1) / L, k = tyk(w) / 2 + 80; for (const o of w.openings || []) { if (o.type === "door" && (o.width || 0) < 1300) continue; for (const s of [1, -1]) { const x = w.x1 + ux * o.pos - uy * k * s, y = w.y1 + uy * o.pos + ux * k * s; if (iR(r, x, y)) ud.push({ x, y, side: lodret(w) ? (x < (B.x0 + B.x1) / 2 ? "w" : "e") : y < (B.y0 + B.y1) / 2 ? "s" : "n", bred: o.width, sill: o.type === "door" ? 0 : o.sill ?? 900, hoej: o.height, doer: o.type === "door" }); } } } return ud; }
const FREM = { 0: [0, -1], 90: [1, 0], 180: [0, 1], 270: [-1, 0] }, rot4 = (t) => (((Math.round((t.rot || 0) / 90) * 90) % 360) + 360) % 360, er = (t, re) => re.test(t.fam || t.type);

const mangler = (sl, ting) => (SKAL[sl] && !ting.some((t) => SKAL[sl][0].test(`${t.fam || ""} ${t.type}`)) ? `Der er ikke plads til ${SKAL[sl][1]}.` : "");
/** Mål en opstilling i rummet. → { p, hvorfor: [tekst], fejl: [tekst] } */
function maal(m, r, f, ting, nr, udeladt, vin) {
  const g = gang(m, r), fordi = [], fejl = [], kontor = ting.some((t) => t.fam === "stol" && t.p?.type === 2); let p = 100 - nr * 7 - udeladt * 22;
  if (g.doere && g.naaet < g.doere) { p -= 60 * (g.doere - g.naaet); fejl.push("man kan ikke komme frit til alle døre"); } else if (g.doere > 1) fordi.push("fri vej mellem alle døre"); if (g.frit < 0.75) { p -= (0.75 - g.frit) * 90; fejl.push("noget af gulvet er svært at komme til"); }
  const T = ting.filter((t) => !LOEST.test(t.type)), fylde = T.flatMap(boks).reduce((s, q) => s + m2(q), 0) / m2(f); if (fylde > 0.55) { p -= (fylde - 0.55) * 160; fejl.push("rummet er fyldt godt op"); } if (fylde < 0.12) p -= 12;
  const sofa = T.find((t) => er(t, /^(loungesofa|sofa|sofa2|hjoernesofa)$/)), seng = T.find((t) => er(t, /^(seng|seng1|seng2|seng160|seng140)$/)), bord = T.find((t) => er(t, /^(haevebord|bord|skrivebord)$/) && !er(t, /spise/));
  const mod = (t, v) => { const [a, b] = FREM[rot4(t)]; return (v.x - t.x) * a + (v.y - t.y) * b; }, vedVindue = (t, d = 1500) => vin.some((v) => Math.hypot(v.x - t.x, v.y - t.y) < d);
  if (sofa && vin.length) { if (vin.some((v) => mod(sofa, v) > 800)) { p += 9; fordi.push("udsyn fra sofaen til vinduet"); } const bag = vin.filter((v) => mod(sofa, v) < -100 && v.sill < 600); if (bag.length) { p -= 14; fejl.push("sofaen står foran et lavt vindue eller en havedør"); } }
  if (seng) { const D = doereTil(m, r); if (D.some((d) => { const [a, b] = FREM[rot4(seng)]; return Math.abs((d.x - seng.x) * b - (d.y - seng.y) * a) < 450 && mod(seng, d) > 0; })) p -= 6; else if (D.length) { p += 5; fordi.push("sengen står ikke lige ud for døren"); } if (vin.some((v) => mod(seng, v) < -700 && v.sill < 700)) p -= 8; }
  if (bord && kontor && vedVindue(bord)) { p += 8; fordi.push("dagslys ved skrivebordet"); }
  const hoej = T.filter((t) => (t.h || CATALOG[t.type]?.h || 0) > 1300 && !/^(gardin|lampe|loftlampe|groent)$/.test(t.fam || "") && !/plante|lampe|pendel/.test(t.type)); if (hoej.some((t) => boks(t).some((q) => vin.some((v) => v.x > q.x0 - 200 && v.x < q.x1 + 200 && v.y > q.y0 - 200 && v.y < q.y1 + 200)))) { p -= 35; fejl.push("noget højt står foran et vindue"); }
  return { p: Math.round(p), hvorfor: fordi, fejl, gang: g }; }

/** Hvor godt virker det, der står i rummet nu? Samme mål som buddene: udsyn, dagslys, fri vej, fyld. → { p, hvorfor, fejl } */
export const vurder = (m, r) => maal(m, r, flader(r), (m.items || []).filter((t) => !t.floor && t.type !== "trappe" && iR(r, t.x, t.y)), 0, 0, vinduerI(m, r));

let nr0 = 0; const nytGid = () => `a${(nr0++).toString(36)}${Math.random().toString(36).slice(2, 5)}`;
const uden = (m, f) => ({ ...m, items: (m.items || []).filter((t) => t.type === "trappe" || t.floor || laast(m, t) || !(t.x > f.x0 - 30 && t.x < f.x1 + 30 && t.y > f.y0 - 30 && t.y < f.y1 + 30)) });
/** Alle gode bud på ét felt, bedste først – højst ét pr. opstilling. m må ikke have noget i feltet. */
function bud(m, r, f, ids, U, { antal = 4, vin = vinduerI(m, r), sl = "" } = {}) {
  const ud = []; ids.forEach((id, nr) => { const o = opst(id); if (!o) return; let b = null; const set = new Set();
    for (const vend of [false, true]) for (let side = 0; side < 4; side++) { const q = udfyld(m, id, f, { udseende: /^(k-|c-)/.test(id) ? U.koek : U.rest, stof: U.stof, side, vend, gid: "x" }); if (q.fejl || side >= q.sider) break; const k = q.ting.map((t) => `${t.x},${t.y},${t.rot}`).join("|"); if (set.has(k)) continue; set.add(k); const s = maal({ ...m, items: q.m.items }, r, f, q.ting, nr, q.udeladt, vin); if (mangler(sl, q.ting)) s.p -= 70; const lyst = (m.meta?.oensker || []).find((w) => LYST[w]?.includes(id)); if (lyst) { s.p += 22; s.hvorfor.unshift(LYSTORD[lyst]); } if (!b || s.p > b.p) b = { id, navn: o.navn, side, vend, ting: q.ting, ...s }; }
    if (b) ud.push(b); }); return ud.sort((a, b) => b.p - a.p).slice(0, antal); }

/** Små bade og toiletter, hvor ingen opstilling passer: toilet og håndvask hver for sig, dér hvor døren kan gå op (60 cm fri foran døren). */
function lilleBad(m, r) { const B = r.bbox, D = doereTil(m, r).map((d) => ({ x0: d.x - 330, x1: d.x + 330, y0: d.y - 330, y1: d.y + 330 })), ting = [], ind = 20; for (const T of [{ type: "toilet", w: 400, d: 650 }, nyFam("vaskemoebel", { w: 450, d: 350, h: 850, p: { vaske: 1, skuffer: 1 } })]) { let b = null; for (const rot of [0, 90, 180, 270]) { const lod = rot % 180 === 90, [lo, hi] = lod ? [B.y0, B.y1] : [B.x0, B.x1]; for (let u = lo + T.w / 2 + ind; u <= hi - T.w / 2 - ind; u += 50) { const t = { ...T, rot, x: Math.round(rot === 90 ? B.x0 + T.d / 2 : rot === 270 ? B.x1 - T.d / 2 : u), y: Math.round(rot === 0 ? B.y1 - T.d / 2 : rot === 180 ? B.y0 + T.d / 2 : u) }, k = boks(t)[0], [a, c] = FREM[rot], fr = { x0: k.x0 + Math.min(0, a) * 450, x1: k.x1 + Math.max(0, a) * 450, y0: k.y0 + Math.min(0, c) * 450, y1: k.y1 + Math.max(0, c) * 450 }, ov = (p, q) => p.x0 < q.x1 && p.x1 > q.x0 && p.y0 < q.y1 && p.y1 > q.y0; if (!iR(r, k.x0 + 5, k.y0 + 5) || !iR(r, k.x1 - 5, k.y1 - 5) || D.some((d) => ov(k, d)) || ting.some((q) => ov(fr, boks(q)[0]) || ov(k, { ...q.fr }))) continue; if (fr.x0 < B.x0 - 1 || fr.x1 > B.x1 + 1 || fr.y0 < B.y0 - 1 || fr.y1 > B.y1 + 1) continue; const s = Math.min(9e9, ...D.map((d) => Math.hypot((d.x0 + d.x1) / 2 - t.x, (d.y0 + d.y1) / 2 - t.y))); if (!b || s > b.s) b = { s, t: { ...t, fr } }; } } if (b) ting.push(b.t); }
  return ting.map(({ fr, ...t }) => (void fr, t)); }

/** Del et stort rum i zoner. → [[{ slags, felt }]] – flere måder at dele på; [] når rummet er til én ting. */
export function zoner(slags, f, { harSpise = false, harStue = false } = {}) {
  const w = f.x1 - f.x0, d = f.y1 - f.y0, lx = w >= d, L = Math.max(w, d), K = Math.min(w, d), del = (a, b) => (lx ? { ...f, x0: Math.round(f.x0 + a), x1: Math.round(f.x0 + b) } : { ...f, y0: Math.round(f.y0 + a), y1: Math.round(f.y0 + b) }), spejl = (Z) => Z.map((z) => ({ ...z, a: L - z.b, b: L - z.a })), til = (Z) => Z.map((z) => ({ slags: z.slags, felt: del(z.a, z.b) })); const P = [];
  if (slags === "alrum") { if (L >= 8600 && K >= 3300) { const k = Math.min(3900, L * 0.33), s = Math.min(3000, L * 0.28); P.push([{ slags: "koekken", a: 0, b: k }, { slags: "spise", a: k, b: k + s }, { slags: harStue ? "laese" : "stue", a: k + s, b: L }]); } if (L >= 5600 && K >= 2500) { const k = klem(L * 0.52, 2700, 4300); P.push([{ slags: "koekken", a: 0, b: k }, { slags: "spise", a: k, b: L }]); } }
  if (slags === "stue" && L >= 6600 && K >= 3000) { const s = klem(L * 0.36, 2500, 3400); P.push(harSpise ? [{ slags: "stue", a: 0, b: L - 2300 }, { slags: "laese", a: L - 2300, b: L }] : [{ slags: "stue", a: 0, b: L - s }, { slags: "spise", a: L - s, b: L }]); }
  if (slags === "koekken" && L >= 5200 && K >= 2500) { const k = klem(L * 0.52, 2600, 3900); P.push([{ slags: "koekken", a: 0, b: k }, { slags: "spise", a: k, b: L }]); }
  return P.flatMap((Z) => [til(Z), til(spejl(Z))]); }

/** Det, man har fortalt Jarvis, at man holder af (m.meta.oensker), giver de opstillinger forrang. */
const LYST = { mad: ["k-vinkel-oe", "k-hoej-oe", "k-to-oe", "k-amerikansk", "k-land"], gaester: ["b-lys", "b-oval", "b-stole", "s-32", "s-u", "s-kamin", "k-hoej-oe", "o-gaest"], film: ["s-hjtv", "s-lamel", "s-bio"], laese: ["s-laesenord", "s-laese", "s-familie", "s-hvile", "o-reol"], musik: ["s-musik"], spil: ["h-spil", "h-poker", "h-billard"], opbevaring: ["r-master", "k-hoej", "k-hoej-oe", "c-walk", "c-vaeg", "o-reol", "c-taarn", "s-familie", "b-vitrine"], ro: ["r-platform", "s-lavt", "s-laesenord", "w-kar", "w-spa"], arbejde: ["o-hjoerne", "o-nord", "o-reol"], ude: ["u-pergola", "u-lounge", "u-spis"] };
const LYSTORD = { mad: "god til at lave mad", gaester: "plads til gæster", film: "god til film", laese: "god til at læse", musik: "plads til musik", spil: "god til spil", opbevaring: "meget opbevaring", ro: "rolig", arbejde: "god at arbejde i", ude: "til livet ude" };
const udvalg = (slags) => (slags === "laese" ? ["s-laesenord", "s-hvile", "s-laese", "s-fire"] : VALG[slags] || []);
/** Pynt, der får rummet til at ligne et hjem: gardiner, plante, lampe. Sættes kun, hvor der er frit gulv og fri vej. */
export function pynt(m, r, slags, U, gid, { dyr = false } = {}) {
  if (!["stue", "alrum", "sove", "baby", "barn", "teen", "gaest", "kontor", "spise"].includes(slags)) return m; let n = m; const vin = vinduerI(m, r), B = r.bbox, foer = gang(m, r), farve = traeAf(U.rest) === "sort" ? "eg" : traeAf(U.rest), D = doereTil(m, r);
  const frit = (t, krav = true) => { const K = boks(t); if (!K.every((q) => [[q.x0, q.y0], [q.x1, q.y0], [q.x0, q.y1], [q.x1, q.y1]].every(([x, y]) => iR(r, x, y)))) return false; const A = (n.items || []).filter((q) => q.fam !== "gardin" && !/^(taeppe|pendel|loftslem)$/.test(q.type) && !q.floor && iR(r, q.x, q.y) && (t.fam !== "gardin" || (q.h || CATALOG[q.type]?.h || 0) > 1100)).flatMap(boks); if (K.some((k) => A.some((q) => k.x0 < q.x1 + 30 && k.x1 > q.x0 - 30 && k.y0 < q.y1 + 30 && k.y1 > q.y0 - 30))) return false; if (D.some((d) => K.some((k) => d.x > k.x0 - 550 && d.x < k.x1 + 550 && d.y > k.y0 - 550 && d.y < k.y1 + 550))) return false; if (!krav) return true; const g = gang({ ...n, items: [...(n.items || []), t] }, r); return g.naaet >= foer.naaet && g.frit >= Math.min(foer.frit, 0.9) - 0.06; }, saet = (t) => { n = { ...n, items: [...(n.items || []), { ...t, id: `${gid}-p${n.items?.length || 0}`, omr: gid, auto: 1 }] }; };
  // Gardiner ved vinduer (ikke havedøre), så brede at de kan trækkes fra glasset. De må gerne hænge bag en sofa eller et skrivebord
  for (const v of vin) { if (v.doer || slags === "spise") continue; const lod = v.side === "w" || v.side === "e", w = Math.round(Math.min(v.bred + 500, (lod ? B.y1 - B.y0 : B.x1 - B.x0) - 100)), h = Math.min(2350, (m.wallHeight || 2500) - 80), rot = { n: 0, w: 90, s: 180, e: 270 }[v.side], t = nyFam("gardin", { w: Math.max(700, w), d: 100, h, p: { farve } }), k = { ...t, rot, x: Math.round(lod ? (v.side === "w" ? B.x0 + 60 : B.x1 - 60) : klem(v.x, B.x0 + w / 2 + 40, B.x1 - w / 2 - 40)), y: Math.round(lod ? klem(v.y, B.y0 + w / 2 + 40, B.y1 - w / 2 - 40) : v.side === "n" ? B.y1 - 60 : B.y0 + 60) }; if (frit(k, false)) saet(k); }
  const hj = [[B.x0 + 330, B.y0 + 330], [B.x1 - 330, B.y0 + 330], [B.x0 + 330, B.y1 - 330], [B.x1 - 330, B.y1 - 330]].sort((a, b) => Math.min(9e9, ...vin.map((v) => Math.hypot(v.x - a[0], v.y - a[1]))) - Math.min(9e9, ...vin.map((v) => Math.hypot(v.x - b[0], v.y - b[1])))), i = (t) => hj.some(([x, y]) => { const q = { ...t, x: Math.round(x), y: Math.round(y) }; if (!frit(q)) return false; saet(q); return true; });
  if (["stue", "alrum", "sove", "kontor"].includes(slags) && !(n.items || []).some((t) => t.type === "plante" && iR(r, t.x, t.y))) i({ type: "plante", w: 500, d: 500, rot: 0 });
  if (slags === "stue" && !(n.items || []).some((t) => (t.fam === "lampe" || t.type === "gulvlampe") && iR(r, t.x, t.y))) i({ ...nyFam("lampe", { w: 500, d: 500, h: 1450, p: { type: U === UDTRYK.japandi || U.lampe === 2 ? 2 : 1, farve: "sort" } }), rot: 0 });
  // Billeder over sofaen eller sengen, når den står mod en væg uden vindue
  if (U.billeder !== false && ["stue", "alrum", "sove", "gaest", "teen"].includes(slags) && !(n.items || []).some((t) => t.fam === "vaegpynt" && iR(r, t.x, t.y))) { const s = (n.items || []).filter((t) => iR(r, t.x, t.y) && /^(loungesofa|sofa|seng|saerseng)$/.test(t.fam || "") && !(t.fam === "saerseng" && !t.p?.type)).sort((a, b) => b.w - a.w)[0];
    if (s && !((s.rot || 0) % 90)) { const v = ((s.rot || 0) * Math.PI) / 180, bx = Math.sin(v), by = -Math.cos(v), F = flader(r), ax = Math.abs(bx) > 0.5, væg = ax ? (bx > 0 ? F.x0 : F.x1) : by < 0 ? F.y1 : F.y0, ryg = ax ? s.x - bx * s.d / 2 : s.y - by * s.d / 2, w = klem(s.w * 0.62, 900, 1900);
      if (Math.abs(væg - ryg) < 160 && !vin.some((q) => Math.abs((ax ? q.x : q.y) - væg) < 500 && Math.abs((ax ? q.y : q.x) - (ax ? s.y : s.x)) < (w + q.bred) / 2)) saet({ ...nyFam("vaegpynt", { w: Math.round(w), d: 40, h: 750, p: { type: slags === "sove" ? 0 : 1, farve } }), rot: s.rot || 0, x: Math.round(ax ? væg + Math.sign(bx) * 25 : s.x), y: Math.round(ax ? s.y : væg + Math.sign(by) * 25) }); } }
  if (dyr && slags === "stue") i({ ...nyFam("dyr", { w: 600, d: 480, h: 200, p: { type: 0, farve } }), rot: 0 }); return n; }

/** Hvem får hvilket værelse? Største værelse til teenageren, så børn, så baby; resten bliver kontor, motion og gæst. → Map(rumnavn → slags) */
export function fordelRum(rum, hjem, brug = {}) { const ud = new Map(Object.entries(brug).filter(([, s]) => VALG[s])), V = rum.filter((r) => slagsAf(r.name) === "vaer" && !ud.has(r.name)).sort((a, b) => b.area - a.area), koe = [...Array(hjem.teen).fill("teen"), ...Array(hjem.barn).fill("barn"), ...Array(hjem.baby).fill("baby")]; for (const s of ud.values()) { const i = koe.indexOf(s); if (i >= 0) koe.splice(i, 1); } if (hjem.kontor && !rum.some((r) => slagsAf(r.name) === "kontor")) koe.push("kontor"); if (hjem.motion) koe.push("motion"); for (const [i, r] of V.entries()) ud.set(r.name, koe[i] || (hjem.teen + hjem.barn + hjem.baby ? "gaest" : i ? "gaest" : "barn")); ud.mangler = koe.slice(V.length); return ud; }
export const SLAGSNAVN = { sove: "soveværelse", baby: "babyværelse", barn: "børneværelse", teen: "teenageværelse", gaest: "gæsteværelse", kontor: "kontor", motion: "motionsrum", spil: "spillerum", bio: "hjemmebiograf", musik: "musikrum", garage: "garage", walk: "walk-in", stue: "stue", spise: "spisestue", koekken: "køkken" };
/** Vælg selv, hvad et rum bruges til (tom = Jarvis afgør det). */
export const medBrug = (m, navn, slags) => { const b = { ...(m.meta?.rumbrug || {}) }; if (VALG[slags]) b[navn] = slags; else delete b[navn]; return { ...m, meta: { ...(m.meta || {}), rumbrug: b } }; };

const flader = (r) => { const f = gulvI(r) || r.bbox; return { x0: Math.round(f.x0), y0: Math.round(f.y0), x1: Math.round(f.x1), y1: Math.round(f.y1), rum: r.name }; };
/**
 * Bud på ét rum: [{ id, navn, p, hvorfor, fejl, ting }], bedste først. Rummets nuværende møbler tælles ikke med. ting har allerede rigtige koordinater og pynt.
 */
export function rumForslag(m0, navn, { stil = stilOf(m0), hjem = hjemOf(m0), antal = 4, rum = roomsOf(m0), slags = null, U = udtrykAf(m0, stil) } = {}) {
  const r = rum.find((x) => x.name === navn); if (!r) return []; const sl = slags || fordelRum(rum, hjem, m0.meta?.rumbrug).get(navn) || slagsAf(navn), f = flader(r), m = uden(m0, r.bbox), vin = vinduerI(m, r); if (!sl || sl === "gang") return [];
  const ud = bud(m, r, f, udvalg(sl === "alrum" ? "koekken" : sl), U, { antal, vin, sl }).map((b) => ({ ...b, slags: sl }));
  if ((sl === "bad" || sl === "wc") && !ud.some((b) => !mangler(sl, b.ting))) { const ting = lilleBad(m, r); if (ting.length) ud.push({ id: "lille-bad", navn: ting.length > 1 ? "Toilet og lille håndvask" : "Toilet", ting, ...maal(m, r, f, ting, 0, 0, vin), slags: sl }); }
  // Store rum: zoner, hvor hver zone får sit bedste bud, så de tilsammen fylder rummet
  for (const Z of zoner(sl, f, { harSpise: rum.some((x) => slagsAf(x.name) === "spise"), harStue: rum.some((x) => x !== r && slagsAf(x.name) === "stue") })) { let n = m; const D = []; for (const z of [...Z].sort((a, b) => (a.slags === "koekken" ? -1 : b.slags === "koekken" ? 1 : 0))) { const b = bud(n, r, z.felt, udvalg(z.slags), U, { antal: 1, vin, sl: z.slags })[0]; if (!b) { D.length = 0; break; } D.push(b); n = { ...n, items: [...(n.items || []), ...b.ting.map((t, i) => ({ ...t, id: `x${D.length}-${i}` }))] }; }
    if (!D.length) continue; const ting = D.flatMap((b) => b.ting), s = maal(n, r, f, ting, 0, 0, vin); ud.push({ id: D.map((b) => b.id).join("+"), navn: D.map((b, i) => (i ? b.navn.toLowerCase() : b.navn)).join(" + "), ting, ...s, p: Math.round(s.p + 14 - D.reduce((q, b) => q + Math.max(0, 80 - b.p) * 0.25, 0)), hvorfor: [`rummet er delt i ${Z.length} zoner`, ...s.hvorfor], slags: sl, zoner: Z.length }); }
  const set = new Set(); return ud.sort((a, b) => b.p - a.p).filter((b) => !set.has(b.id) && set.add(b.id)).slice(0, antal).map((b) => ({ ...b, advarsel: mangler(sl, b.ting) })); }
/** Sæt et bud ind i rummet (erstatter det, der stod der). */
export function brugBud(m0, navn, b, { stil = stilOf(m0), hjem = hjemOf(m0), rum = roomsOf(m0), U = udtrykAf(m0, stil) } = {}) { const r = rum.find((x) => x.name === navn); if (!r) return m0; const gid = nytGid(), m = uden(m0, r.bbox); const n = { ...m, items: [...(m.items || []), ...b.ting.map((t, i) => ({ ...t, id: `${gid}-${i}`, omr: gid, auto: 1, bud: b.id }))] }; return pynt(n, r, b.slags, U, gid, { dyr: hjem.dyr && r === rum.find((x) => /stue|alrum/i.test(x.name)) }); }
/** Hvilket bud står der nu i rummet? (id eller null, når nogen selv har møbleret) */
export const nuI = (m, r) => (m.items || []).find((t) => t.bud && iR(r, t.x, t.y))?.bud || null;
/** Har nogen selv sat møbler i rummet? */
export const egneI = (m, r) => (m.items || []).some((t) => !t.auto && t.type !== "trappe" && !t.floor && iR(r, t.x, t.y));

/**
 * Indret hele huset. behold = rum, der ikke røres. → { m, rum: [{ navn, slags, opst, hvorfor, fejl, tom }], ting }
 */
export function indretHus(m0, { stil = stilOf(m0), hjem = hjemOf(m0), behold = [], nulstil = false } = {}) {
  let m = setStil(medHjem(m0, hjem), STILE[stil] ? stil : stilOf(m0), nulstil); const rum = roomsOf(m), ud = [];
  for (const r of rum) { if (behold.includes(r.name)) { ud.push({ navn: r.name, beholdt: true }); continue; } const F = rumForslag(m, r.name, { stil, hjem, rum, antal: 1 }), b = F[0]; if (!b) { ud.push({ navn: r.name, slags: slagsAf(r.name), tom: true }); continue; } m = brugBud(m, r.name, b, { stil, hjem, rum }); ud.push({ navn: r.name, slags: b.slags, opst: b.navn, hvorfor: b.hvorfor, fejl: b.fejl }); }
  return { m, rum: ud, mangler: fordelRum(rum, hjem, m.meta?.rumbrug).mangler, ting: (m.items || []).length }; }
export { roomKind, FAM };
