// Vægtyper (som "Wall Types" i Revit): hver væg kan have sin egen opbygning lag for lag – materiale, tykkelse, isolering.
// Her ligger biblioteket af materialer og færdige vægge samt opslag og beregning (tykkelse, U-værdi, vægt). Ingen DOM og ingen
// afhængighed af resten af CAD-delen, så cad-build.js kan bruge den. Ændringer på tegningen ligger i vaegtype-ret.js.
// En væg uden w.vt følger husets fælles opbygning (m.build), som før.
import { uValue, BR18_U } from "./calc.js";

// λ i W/mK (typiske regneværdier), rho i kg/m³, kr = vejledende materialepris pr. m³ (m3) eller m² (m2) ekskl. moms.
const M = (navn, kind, lambda, rho, farve, pris, ord, x = {}) => ({ navn, kind, lambda, rho, farve, pris, ord, ...x });
export const MAT = {
  tegl: M("Tegl", "masonry", 0.6, 1800, "#a9553f", { m2: 690 }, /formur|facadetegl|mursten|tegl|murværk/i),
  bagtegl: M("Bagmurstegl", "masonry", 0.55, 1700, "#b8705a", { m2: 520 }, /bagmur\w*tegl|teglbagmur/i),
  kalksand: M("Kalksandsten", "masonry", 0.95, 1900, "#d9d6cc", { m2: 480 }, /kalksandsten/i),
  letbeton: M("Letbeton", "concrete", 0.2, 650, "#c9c7bf", { m2: 320 }, /letbeton|leca|letklinker/i),
  porebeton: M("Porebeton", "concrete", 0.13, 535, "#dcdad2", { m2: 340 }, /porebeton|gasbeton|ytong/i),
  beton: M("Beton", "concrete", 1.7, 2400, "#b5b3ad", { m3: 3200 }, /beton/i),
  fundablok: M("Letklinkerblok, fundament", "concrete", 0.25, 900, "#bdb8ab", { m3: 2100 }, /fundablok|fundamentsblok/i),
  uld34: M("Mineraluld kl. 34", "insulation", 0.034, 40, "#f2d15c", { m3: 700 }, /kl(?:asse)?\.?\s*34|hulmursbatts/i),
  uld37: M("Mineraluld kl. 37", "insulation", 0.037, 30, "#f4d97a", { m3: 600 }, /mineraluld|stenuld|glasuld|batts|rockwool|isover|uld|isolering/i),
  eps: M("EPS", "insulation", 0.031, 18, "#eef1f4", { m3: 900 }, /eps|polystyren|flamingo/i),
  xps: M("XPS (tåler fugt)", "insulation", 0.035, 33, "#bcd9ee", { m3: 2200 }, /xps/i),
  pir: M("PIR", "insulation", 0.022, 32, "#ecd9a0", { m3: 3200 }, /pir|pur\b|kingspan/i),
  traefiber: M("Træfiberisolering", "insulation", 0.038, 50, "#cfa979", { m3: 1100 }, /træfiber/i),
  papiruld: M("Papiruld", "insulation", 0.039, 50, "#b9bcc0", { m3: 550 }, /papiruld|papirisolering|cellulose/i),
  hamp: M("Hamp", "insulation", 0.04, 38, "#c9c08a", { m3: 1300 }, /hamp/i),
  gips: M("Gipsplade", "board", 0.25, 750, "#f3f3f1", { m2: 55 }, /gips/i, { plade: 13 }),
  fibergips: M("Fibergips", "board", 0.32, 1150, "#e6e4de", { m2: 95 }, /fibergips|fermacell/i, { plade: 12.5 }),
  vaadrumsplade: M("Vådrumsplade", "board", 0.25, 1000, "#cfe3e6", { m2: 140 }, /vådrumsplade/i, { plade: 13 }),
  vindgips: M("Vindspærreplade", "board", 0.25, 850, "#dfe3dd", { m2: 75 }, /vindspærre|vindgips/i, { plade: 9 }),
  fibercement: M("Fibercementplade", "board", 0.35, 1500, "#9fa6ab", { m2: 310 }, /fibercement|eternit|cembrit/i, { plade: 8 }),
  puds: M("Puds", "board", 0.9, 1800, "#e8e2d5", { m2: 180 }, /puds|filts/i),
  spartel: M("Spartel", "board", 0.5, 1200, "#f5f5f3", { m2: 45 }, /spartel/i),
  klinke: M("Fliser i klæb", "board", 1.2, 2100, "#dfe8ec", { m2: 380 }, /flise|klinke/i),
  osb: M("OSB-plade", "wood", 0.13, 620, "#d8b27a", { m2: 85 }, /osb/i, { plade: 12 }),
  finer: M("Krydsfiner", "wood", 0.13, 520, "#dcbd8c", { m2: 140 }, /krydsfiner|finer/i, { plade: 12 }),
  clt: M("CLT (massivtræ)", "wood", 0.13, 480, "#e0bd86", { m3: 7500 }, /clt|krydslamineret|massivtræ/i),
  tømmer: M("Bjælker, massivt træ", "wood", 0.13, 480, "#d1a468", { m3: 6500 }, /bjælkehus|bulvæg|massive bjælker/i),
  traebeklaed: M("Træbeklædning", "clad", 0.13, 500, "#b98a55", { m2: 260 }, /træbeklædning|brædde|klink|listebeklædning|træfacade|beklædning/i),
  stalplade: M("Stålplade", "clad", 50, 7800, "#7d868e", { m2: 190 }, /stålplade|trapezplade|metalplade/i),
  skifer: M("Skiferbeklædning", "clad", 2, 2700, "#565c63", { m2: 620 }, /skifer/i),
  luftv: M("Ventileret hulrum", "air", 0, 1, "#ffffff", { m2: 25 }, /ventileret|ventilation\w*|afstandsliste/i, { vent: true }),
  luft: M("Hulrum uden luftskifte", "air", 0, 1, "#ffffff", { m2: 0 }, /hulrum|luft/i, { R: 0.18 }),
  damp: M("Dampspærre", "membrane", 0, 1000, "#3c78b4", { m2: 12 }, /dampspærre|dampbremse/i, { plade: 0.2 }),
  vindfolie: M("Vindspærrefolie", "membrane", 0, 300, "#5b8f6a", { m2: 18 }, /vindfolie/i, { plade: 0.2 }),
  vaadmembran: M("Vådrumsmembran", "membrane", 0, 1300, "#2b9fb0", { m2: 110 }, /vådrumsmembran|smøremembran|membran/i, { plade: 1 }),
  fugtmembran: M("Fugtspærre (kælder)", "membrane", 0, 1000, "#333a42", { m2: 85 }, /fugtspærre|asfalt|grundmursplade/i, { plade: 2 }),
};
export const MATORDEN = Object.keys(MAT);

/** "tegl 108|uld34 190 *|letbeton 100" → lag. * = hovedisolering, sNN = træandel i % (skelet), v = ventileret (tæller ikke i U-værdien). */
export function laesLag(s) {
  return s.split("|").map((x) => { const [mat, d, ...f] = x.trim().split(/\s+/), l = { mat, d: +d }; for (const q of f) { if (q === "*") l.ins = true; else if (q === "v") l.vent = true; else if (q[0] === "s") l.trae = +q.slice(1); } return l; });
}
const YDER = "traebeklaed 22 v|luftv 25 v|vindgips 9";
// [id, navn, gruppe, type, lag udefra og ind, ekstra]. brand/lyd er typiske værdier for vægtypen – den rigtige klasse står i producentens dokumentation.
const RAA = [
  ["hulmur", "Hulmur, tegl og letbeton", "Hulmur og tegl", "ext", "tegl 108|uld34 190 *|letbeton 100", { baerende: 1 }],
  ["hulmur_kraftig", "Hulmur, lavenergi", "Hulmur og tegl", "ext", "tegl 108|uld34 250 *|letbeton 100", { baerende: 1 }],
  ["hulmur_tegl", "Hulmur, tegl på begge sider", "Hulmur og tegl", "ext", "tegl 108|uld34 190 *|bagtegl 108|puds 5", { baerende: 1 }],
  ["hulmur_pore", "Hulmur, tegl og porebeton", "Hulmur og tegl", "ext", "tegl 108|uld34 190 *|porebeton 125|spartel 3", { baerende: 1 }],
  ["hulmur_beton", "Tegl foran betonbagvæg", "Hulmur og tegl", "ext", "tegl 108|uld34 250 *|beton 150", { baerende: 1 }],
  ["tegl_skelet", "Tegl foran træskelet", "Hulmur og tegl", "ext", "tegl 108|luftv 30 v|vindgips 9|uld37 195 * s12|damp 0.2|uld37 45 s12|gips 26", { baerende: 1 }],
  ["skelet195", "Træskelet 195 med træfacade", "Træskelet", "ext", `${YDER}|uld37 195 * s12|damp 0.2|uld37 45 s12|gips 26`, { baerende: 1 }],
  ["skelet245", "Træskelet 245 med træfacade", "Træskelet", "ext", `${YDER}|uld37 245 * s12|damp 0.2|uld37 45 s12|gips 26`, { baerende: 1 }],
  ["skelet295", "Træskelet 295 med træfacade", "Træskelet", "ext", `${YDER}|uld37 295 * s10|damp 0.2|uld37 45 s12|gips 26`, { baerende: 1 }],
  ["skelet_cement", "Træskelet med fibercement", "Træskelet", "ext", "fibercement 8 v|luftv 25 v|vindgips 9|uld37 195 * s12|damp 0.2|uld37 45 s12|gips 26", { baerende: 1 }],
  ["skelet_skifer", "Træskelet med skifer", "Træskelet", "ext", "skifer 10 v|luftv 45 v|vindgips 9|uld37 245 * s12|damp 0.2|uld37 45 s12|gips 26", { baerende: 1 }],
  ["skelet_papir", "Træskelet med papiruld", "Træskelet", "ext", "traebeklaed 22 v|luftv 25 v|traefiber 60|papiruld 245 * s10|osb 15|papiruld 45 s12|gips 13", { baerende: 1 }],
  ["clt", "Massivtræ (CLT) med træfiber", "Træskelet", "ext", "traebeklaed 22 v|luftv 25 v|traefiber 60|traefiber 200 *|clt 100", { baerende: 1 }],
  ["bjaelke", "Bjælkehus", "Træskelet", "ext", "tømmer 145", { baerende: 1 }],
  ["sandwich", "Betonsandwich", "Beton og blok", "ext", "beton 70|uld34 250 *|beton 150", { baerende: 1 }],
  ["letbeton_puds", "Letbeton, isoleret og pudset", "Beton og blok", "ext", "puds 10|eps 200 *|letbeton 150|spartel 5", { baerende: 1 }],
  ["pore_puds", "Porebeton, isoleret og pudset", "Beton og blok", "ext", "puds 10|eps 200 *|porebeton 150|spartel 5", { baerende: 1 }],
  ["pore_massiv", "Porebeton, massiv", "Beton og blok", "ext", "puds 10|porebeton 500|spartel 5", { baerende: 1 }],
  ["beton_puds", "Beton, isoleret og pudset", "Beton og blok", "ext", "puds 10|eps 250 *|beton 150", { baerende: 1 }],
  ["kaelder", "Kælderydervæg i beton", "Kælder", "ext", "xps 200 *|fugtmembran 2|beton 250", { baerende: 1 }],
  ["kaelder_blok", "Kælderydervæg i letklinkerblok", "Kælder", "ext", "xps 200 *|fugtmembran 2|puds 10|fundablok 330", { baerende: 1 }],
  ["skur", "Skurvæg, uisoleret", "Skur og garage", "ext", "traebeklaed 22|vindfolie 0.2|luft 95", {}],
  ["garage_mur", "Halvstensmur til garage", "Skur og garage", "ext", "tegl 108", {}],
  ["garage_let", "Letbetonvæg til garage", "Skur og garage", "ext", "puds 8|letbeton 150", { baerende: 1 }],
  ["staal", "Stålplade på skelet, isoleret", "Skur og garage", "ext", "stalplade 1 v|luftv 25 v|vindgips 9|uld37 145 * s10|damp 0.2|osb 12", {}],
  ["gl_massiv", "Ældre massiv teglmur, 1½ sten", "Ældre huse og renovering", "ext", "tegl 348|puds 10", { baerende: 1 }],
  ["gl_hulmur", "Ældre hulmur uden isolering", "Ældre huse og renovering", "ext", "tegl 108|luft 75|tegl 108|puds 10", { baerende: 1 }],
  ["gl_hulmur_ind", "Ældre hulmur, hulmursisoleret", "Ældre huse og renovering", "ext", "tegl 108|uld37 75 *|tegl 108|puds 10", { baerende: 1 }],
  ["reno_ude", "Ældre hulmur, isoleret udefra", "Ældre huse og renovering", "ext", "puds 10|uld37 150 *|tegl 108|uld37 75|tegl 108|puds 10", { baerende: 1 }],
  ["reno_inde", "Ældre mur, isoleret indefra", "Ældre huse og renovering", "ext", "tegl 348|puds 10|uld37 95 * s12|damp 0.2|gips 26", { baerende: 1, note: "Isolering indefra kan give fugt i muren. Få fugten vurderet først." }],
  ["let70", "Let skillevæg", "Lette skillevægge", "int", "gips 13|uld37 70 * s10|gips 13", { brand: "EI 30", lyd: "ca. 35–38 dB" }],
  ["let95", "Let skillevæg, 95 skelet", "Lette skillevægge", "int", "gips 13|uld37 95 * s10|gips 13", { brand: "EI 30", lyd: "ca. 37–40 dB" }],
  ["let70d", "Let skillevæg, dobbelt gips", "Lette skillevægge", "int", "gips 26|uld37 70 * s10|gips 26", { brand: "EI 60", lyd: "ca. 42–45 dB" }],
  ["let_osb", "Skillevæg til ophæng (OSB og gips)", "Lette skillevægge", "int", "gips 13|osb 12|uld37 70 * s10|osb 12|gips 13", { note: "Kan bære skabe og TV i hele fladen." }],
  ["fibergips", "Skillevæg i fibergips", "Lette skillevægge", "int", "fibergips 12.5|uld37 70 * s10|fibergips 12.5", {}],
  ["glat_skydedoer", "Væg med plads til skydedør", "Lette skillevægge", "int", "gips 13|uld37 45 s10|luft 60|gips 13", {}],
  ["vaadrum", "Vådrumsvæg med fliser", "Vådrum", "int", "gips 13|uld37 95 * s10|vaadrumsplade 13|vaadmembran 1|klinke 12", { vaad: 1 }],
  ["vaadrum2", "Vådrumsvæg, våd på begge sider", "Vådrum", "int", "klinke 12|vaadmembran 1|vaadrumsplade 13|uld37 95 * s10|vaadrumsplade 13|vaadmembran 1|klinke 12", { vaad: 2 }],
  ["vaadrum_tung", "Vådrumsvæg i porebeton", "Vådrum", "int", "spartel 5|porebeton 100|vaadmembran 1|klinke 12", { vaad: 1 }],
  ["installation", "Installationsvæg med plads til rør", "Vådrum", "int", "gips 13|uld37 70 * s10|luft 100|uld37 70 s10|vaadrumsplade 13|vaadmembran 1|klinke 12", { vaad: 1 }],
  ["lyd", "Lydvæg, to adskilte skeletter", "Lyd og brand", "int", "gips 26|uld37 70 * s10|luft 20|uld37 70 s10|gips 26", { brand: "EI 60", lyd: "ca. 55–60 dB" }],
  ["lejlighed", "Lejlighedsskel, tung", "Lyd og brand", "int", "spartel 3|beton 200|spartel 3", { baerende: 1, brand: "REI 60 eller bedre", lyd: "ca. 55 dB" }],
  ["raekkehus", "Skel mellem rækkehuse", "Lyd og brand", "int", "spartel 3|letbeton 150|uld37 50 *|letbeton 150|spartel 3", { baerende: 1, brand: "REI 60 eller bedre", lyd: "ca. 55–60 dB" }],
  ["garage_skel", "Væg mellem bolig og garage", "Lyd og brand", "int", "gips 26|uld37 195 * s12|damp 0.2|uld37 45 s12|gips 26", { brand: "EI 60" }],
  ["let_bær", "Bærende træskeletvæg", "Bærende indervægge", "int", "gips 13|uld37 95 * s15|gips 13", { baerende: 1 }],
  ["letbeton100", "Letbeton 100", "Bærende indervægge", "int", "spartel 5|letbeton 100|spartel 5", { baerende: 1 }],
  ["letbeton150", "Letbeton 150", "Bærende indervægge", "int", "spartel 5|letbeton 150|spartel 5", { baerende: 1 }],
  ["pore100", "Porebeton 100", "Bærende indervægge", "int", "spartel 5|porebeton 100|spartel 5", { baerende: 1 }],
  ["halvsten", "Halvstensvæg i tegl", "Bærende indervægge", "int", "puds 5|bagtegl 108|puds 5", { baerende: 1 }],
  ["helsten", "Helstensvæg i tegl", "Bærende indervægge", "int", "puds 10|bagtegl 228|puds 10", { baerende: 1 }],
  ["kalksand", "Kalksandsten 120", "Bærende indervægge", "int", "spartel 3|kalksand 120|spartel 3", { baerende: 1 }],
  ["beton150", "Beton 150", "Bærende indervægge", "int", "spartel 3|beton 150|spartel 3", { baerende: 1 }],
];
export const TYPER = Object.fromEntries(RAA.map(([id, navn, gruppe, type, lag, x]) => [id, { id, navn, gruppe, type, lag: laesLag(lag), ...x }]));

/** Slå en type op: først projektets egne, så biblioteket. */
export const typeAf = (m, id) => (!id ? null : (m?.vtyper || []).find((t) => t.id === id) || TYPER[id] || null);
/** Lille begyndelsesbogstav, men PIR, EPS og CLT bliver stående. */
export const lille = (s) => (/^[A-ZÆØÅ]{2}/.test(s) ? s : s[0].toLowerCase() + s.slice(1));
const dk = (v) => String(Math.round(v * 10) / 10).replace(".", ",");
/** Lagene i samme form som i cad-build.js: { navn, d, lambda, kind, vent, ins, traeandel, mat }. */
export function lagAf(t) {
  return (t?.lag || []).filter((l) => MAT[l.mat]).map((l) => {
    const q = MAT[l.mat], lambda = q.R ? l.d / 1000 / q.R : q.lambda, trae = l.trae || 0;
    const navn = trae ? `Skelet ${dk(l.d)} mm + ${lille(q.navn)}` : l.mat === "gips" && Math.abs(l.d - 26) < 0.1 ? "Gips 2×13 mm" : `${q.navn} ${dk(l.d)} mm`;
    return { navn, d: l.d, lambda, kind: q.kind, mat: l.mat, ...(l.vent || q.vent ? { vent: true } : {}), ...(l.ins ? { ins: true } : {}), ...(trae ? { traeandel: trae } : {}) };
  });
}
export const typeTykkelse = (t) => Math.round((t?.lag || []).reduce((s, l) => s + l.d, 0));
/** U-værdi for lag. Lag uden for et ventileret hulrum tæller ikke med (DS/EN ISO 6946). */
export function lagU(lag) { const r = uValue(lag.filter((l) => !l.vent && l.lambda > 0).map((l) => ({ navn: l.navn, d_mm: l.d, lambda: l.lambda, traeandel: l.traeandel || 0 })), "vaeg"); return Math.round(r.U * 1000) / 1000; }
/** Nøgletal for en type: tykkelse, isolering, U, krav, vægt (kg/m²), pris (kr/m², vejledende). */
export function typeTal(t) {
  const lag = lagAf(t), iso = (t.lag || []).filter((l) => MAT[l.mat]?.kind === "insulation").reduce((s, l) => s + l.d, 0), U = lag.length ? lagU(lag) : 0, krav = t.type === "ext" ? BR18_U.nybyggeri.vaeg : null;
  const kg = (t.lag || []).reduce((s, l) => { const q = MAT[l.mat]; if (!q || q.kind === "air") return s; const f = (l.trae || 0) / 100; return s + (l.d / 1000) * ((1 - f) * q.rho + f * 480); }, 0);
  return { tyk: typeTykkelse(t), iso, U, krav, ok: krav ? U <= krav : null, kg: Math.round(kg), pris: Math.round(typePris(t)) };
}
const antalPlader = (l) => { const p = MAT[l.mat].plade; return p && p >= 5 ? Math.max(1, Math.round(l.d / p)) : 1; };
/** Materialer pr. m² væg: [{ mat, navn, maengde, enhed, pris }]. Skelettets træ står for sig. */
export function typeMaterialer(t) {
  const ud = [];
  for (const l of t.lag || []) {
    const q = MAT[l.mat]; if (!q || l.mat === "luft") continue; const f = (l.trae || 0) / 100;
    if (q.pris.m3) ud.push({ mat: l.mat, navn: q.navn, maengde: (l.d / 1000) * (1 - f), enhed: "m³", pris: q.pris.m3 });
    else ud.push({ mat: `${l.mat}${["gips", "fibergips", "osb", "finer"].includes(l.mat) ? "" : "_" + l.d}`, navn: antalPlader(l) > 1 || MAT[l.mat].plade ? q.navn : `${q.navn} ${dk(l.d)} mm`, maengde: antalPlader(l), enhed: "m²", pris: q.pris.m2 * (["letbeton", "porebeton", "kalksand", "bagtegl", "tegl"].includes(l.mat) ? Math.max(1, l.d / 108) : 1) });
    if (f) ud.push({ mat: `stolpe${l.d}`, navn: `Stolper og remme 45×${dk(l.d)} mm`, maengde: (f * 1000) / 45, enhed: "lbm", pris: 12 + l.d * 0.13 });
  }
  return ud;
}
export const typePris = (t) => typeMaterialer(t).reduce((s, r) => s + r.maengde * r.pris, 0);

/** Kontrollér og ret en type, der kommer udefra (bruger, AI eller fil). Kaster en dansk fejl. */
export function godkendType(t, type = "ext") {
  const lag = (Array.isArray(t?.lag) ? t.lag : []).slice(0, 14).map((l) => { const mat = String(l?.mat || ""); if (!MAT[mat]) throw new Error(`Materialet "${mat || "?"}" kender jeg ikke.`); const d = Math.round(Number(l.d ?? l.mm) * 10) / 10; if (!(d > 0 && d <= 800)) throw new Error(`${MAT[mat].navn}: tykkelsen skal være mellem 0,1 og 800 mm.`); return { mat, d, ...(l.ins ? { ins: true } : {}), ...(l.vent ? { vent: true } : {}), ...(l.trae > 0 ? { trae: Math.min(40, Math.round(l.trae)) } : {}) }; });
  if (!lag.length) throw new Error("Væggen skal have mindst ét lag.");
  const sum = lag.reduce((s, l) => s + l.d, 0); if (sum < 40 || sum > 1200) throw new Error(`Væggen bliver ${dk(sum)} mm. Den skal være mellem 40 og 1200 mm.`);
  // Alt uden på et ventileret hulrum er regnskærm og tæller ikke i U-værdien
  const v = lag.findIndex((l) => l.mat === "luftv"); if (v >= 0) for (let i = 0; i <= v; i++) lag[i].vent = true;
  if (!lag.some((l) => l.ins)) { const i = lag.reduce((b, l, k) => (MAT[l.mat].kind === "insulation" && (b < 0 || l.d > lag[b].d) ? k : b), -1); if (i >= 0) lag[i].ins = true; }
  return { ...(t.id ? { id: String(t.id) } : {}), navn: String(t.navn || "Egen væg").trim().slice(0, 60) || "Egen væg", gruppe: t.gruppe || "Projektets egne", type: t.type === "int" || t.type === "ext" ? t.type : type, lag, ...(t.base ? { base: t.base } : {}), ...(t.vaad ? { vaad: t.vaad } : {}), ...(t.baerende ? { baerende: 1 } : {}), ...(t.note ? { note: String(t.note).slice(0, 160) } : {}) };
}
/** Samme væg med en anden isoleringstykkelse, et andet isoleringsmateriale eller en bestemt samlet tykkelse. */
export function variant(t, { ins, insMat, tyk } = {}) {
  const i = t.lag.findIndex((l) => l.ins); if (i < 0) throw new Error(`${t.navn} har intet isoleringslag at ændre.`);
  const lag = t.lag.map((l) => ({ ...l })); if (insMat) { if (MAT[insMat]?.kind !== "insulation") throw new Error("Det er ikke et isoleringsmateriale."); lag[i].mat = insMat; }
  if (tyk) ins = tyk - lag.reduce((s, l, k) => s + (k === i ? 0 : l.d), 0);
  if (ins != null) { ins = Math.round(ins); if (!(ins >= 20 && ins <= 600)) throw new Error(tyk ? `${t.navn} kan ikke blive ${tyk} mm tyk – der bliver ${ins} mm til isolering.` : "Isoleringen skal være mellem 20 og 600 mm."); lag[i].d = ins; }
  const base = t.base || t.id, org = TYPER[base], ens = Object.values(TYPER).find((q) => q.type === t.type && JSON.stringify(q.lag) === JSON.stringify(lag)); if (ens) return ens;
  // brand- og lydtal gælder kun den oprindelige opbygning
  return { id: `${base}-${lag[i].mat}-${lag[i].d}`, base, navn: `${(org?.navn || t.navn).replace(/ · .*$/, "").replace(/ \d{2,3}(?= med|$)/, "")} · ${lag[i].d} mm ${lille(MAT[lag[i].mat].navn)}`.slice(0, 60), gruppe: "Projektets egne", type: t.type, lag, ...(t.vaad ? { vaad: t.vaad } : {}), ...(t.baerende ? { baerende: 1 } : {}), ...(t.note ? { note: t.note } : {}) };
}
