// Engineering Lab – genkender en opgave til laboratoriet i chat og tale. Lille og uden 3D, fordi appen henter den ved opstart.
export const O = (r) => new RegExp(`(?<![\\p{L}\\p{N}])(?:${r})(?![\\p{L}\\p{N}])`, "iu");
const TYPER = [
  ["planetgear", O("planetgear\\w*|planet(?:ar|ary)? ?gear(?:box|s)?|epicyclic gear\\w*")],
  ["flange", O("flange\\w*|rørsamling\\w*|rørflange\\w*|pipe (?:flange|joint)s?|flanged (?:joint|connection)")],
  ["konsol", O("konsol\\w*|vægkonsol\\w*|hyldeknægt\\w*|vinkelbeslag\\w*|vægbeslag\\w*|(?:wall |shelf |mounting )bracket\\w*")],
  ["loeftebuk", O("løftebuk\\w*|portalkran\\w*|løftesystem\\w*|løfteudstyr|mekanisk løft\\w*|lifting (?:system|gantry|frame)|(?:mechanical )?lifting system|gantry(?: crane)?|a-frame hoist")],
  ["gearkasse", O("gearkasse\\w*|gearkassen|gearbox(?:es)?|tandhjulsgear\\w*|gear ?reducer|reduktionsgear\\w*|udvekslingsgear\\w*|gear")],
  ["spaer", O("gitterspær\\w*|tagspær\\w*|spærkonstruktion\\w*|spær|w-spær|roof truss(?:es)?|timber (?:roof(?: structure)?|truss(?:es)?)|wooden roof truss")],
  ["bjaelke", O("stålbjælke\\w*|ståldrager\\w*|jernbjælke\\w*|(?:ipe|heb)[ -]?\\d{2,3}|(?:ipe|heb)-(?:bjælke|profil|drager)\\w*|steel (?:beam|girder)|i-beam|h-beam")],
  ["kabinet", O("kabinet\\w*|elektronikboks\\w*|elektronikkasse\\w*|printkasse\\w*|enclosure|electronics (?:box|case|enclosure)|project box")],
];
const VERBUM = /^\s*(?:(?:hey |hej |ok )?jarvis[,:]?\s*)?(?:(?:kan|vil) du |jeg (?:vil|skal|ønsker)(?: gerne)? (?:have )?|i (?:want|need|would like) (?:to |you to )?|please |can you )?(?:lav|tegn|byg|design|konstru|udvikl|opret|beregn|dimension|engineer|build|create|draw|make|calculate|en |et |a |an |have )/i;
export const typeI = (t) => TYPER.find(([, r]) => r.test(t))?.[0] || null;
/** Skal chatten sende opgaven til Engineering Lab? Kun ved et tydeligt ønske om at konstruere noget, laboratoriet kan regne på. */
export function vilLab(text) {
  const t = String(text || "").trim(); if (!t || t.length > 600) return null; if (/^(?:åbn|gå til|vis|open|go to|show)\s+(?:mit |my |the )?(?:engineering[ -]?lab|ingeniør(?:laboratori\w*|lab))\b/i.test(t) || /^engineering lab$/i.test(t)) return { aabn: true };
  const type = typeI(t); if (!type || !VERBUM.test(t)) return null; if (/\?\s*$/.test(t) && !/^(?:kan|vil|can|could|would)\b/i.test(t)) return null;
  if (/billede|logo|plakat|tekst om|artikel|video|picture|poster|på (?:huset|tegningen|taget)|i tegningen|bil(?:en|ens)?\b|cykel|car\b|bike/i.test(t)) return null;
  if (type === "gearkasse" && !/gear(?:kasse|box|\s?reducer)|tandhjulsgear|reduktionsgear/i.test(t)) return null; if (type === "spaer" && /\bhus\b|house/i.test(t) && !/gitterspær|truss/i.test(t)) return null;
  return { type, param: tal(t, type) };
}
export const N = "(\\d+(?:[.,]\\d+)?)", num = (s) => Number(String(s).replace(",", "."));
export const EN = { mm: 1, cm: 10, m: 1000, meter: 1000, metre: 1000, metres: 1000, meters: 1000 };
/** Profilerne i lab-dele.js (testen holder øje med, at listerne er ens). */
export const PROFILNAVNE = /^(?:IPE(?:80|1[02468]0|2[0247]0|3[036]0|400)|HEB(?:1[02468]0|200))$/;
/** De tal, der altid skal kendes, i den rækkefølge man bliver spurgt. */
export const KRAEVES = { planetgear: { P: "effekt", n1: "omdrejninger ind", i: "udveksling" }, flange: { p: "tryk" }, konsol: { F: "last", a: "udhæng" }, gearkasse: { P: "effekt", n1: "omdrejninger ind", i: "udveksling" }, bjaelke: { L: "længde", g: "fast last", p: "nyttelast" }, spaer: { L: "spændvidde", v: "taghældning" }, loeftebuk: { last: "løftekapacitet", B: "fri bredde", H: "højde" }, kabinet: { L: "længde", B: "bredde", H: "højde" } };
export const manglerNavne = (type, param) => Object.entries(KRAEVES[type]).filter(([k]) => param[k] == null).map(([, n]) => n);
/** Finder parametre i teksten til en bestemt konstruktion. Kun det, der faktisk står der. */
export function tal(text, type) {
  const t = ` ${String(text).toLowerCase().replace(/(\d)\.(\d{3})(?!\d)/g, "$1$2")} `, ud = {}, g = (r) => { const m = t.match(new RegExp(r, "iu")); return m ? m.slice(1) : null; }, laengde = (navn) => { const adj = navn.match(/bred|høj|lang|wide|high|tall|long/g), m = (adj && g(`${N}\\s*(mm|cm|meters?|metres?|m)\\s*(?:${adj.join("|")})(?!\\p{L})`)) || g(`(?:${navn})[^\\d]{0,18}${N}\\s*(mm|cm|meters?|metres?|m)(?!\\p{L})`) || g(`${N}\\s*(mm|cm|meters?|metres?|m)(?!\\p{L})\\s*(?:i |in )?(?:${navn})`); return m ? num(m[0]) * EN[m[1]] : null; }, saet = (k, v) => { if (v != null && Number.isFinite(v)) ud[k] = v; };
  const foerste = () => { const m = g(`${N}\\s*(mm|cm|meters?|metres?|m)(?!\\p{L}|²|2)`); return m ? num(m[0]) * EN[m[1]] : null; }, tre = g(`${N}\\s*(?:mm|cm)?\\s*[x×*]\\s*${N}\\s*(?:mm|cm)?\\s*[x×*]\\s*${N}\\s*(mm|cm|m)?`);
  if (type === "gearkasse" || type === "planetgear") {
    const kw = g(`${N}\\s*kw`), w = g(`${N}\\s*(?:w|watt)(?!\\p{L})`), hk = g(`${N}\\s*(?:hk|hp|hestekræfter)`); saet("P", kw ? num(kw[0]) : hk ? num(hk[0]) * 0.7355 : w ? num(w[0]) / 1000 : null); const n = g(`${N}\\s*(?:o\\/min|omdr\\w*(?:\\/min| pr\\.? min\\w*)?|rpm|o\\.?p\\.?m|r\\/min)`); saet("n1", n ? num(n[0]) : null);
    const i = g(`${N}\\s*(?::|til|to)\\s*1(?!\\d)`) || g(`(?:udveksling|ratio|gearing)[^\\d]{0,12}${N}`); if (i) saet("i", num(i[0])); else { const o = g(`1\\s*:\\s*${N}`); saet("i", o ? num(o[0]) : null); } const h = g(`${N}\\s*(?:driftstimer|timer|hours|h)(?!\\p{L})`); saet("Lh", h ? num(h[0]) : null); const m = g(`modul(?:e|et)?[^\\d]{0,10}${N}`); saet("m", m ? num(m[0]) : null); const z = g(`${N}\\s*(?:tænder|teeth)`); saet("z1", z ? num(z[0]) : null); const b = laengde("tandbredde|face width"); saet("b", b);
    if (/indsats|18crni|case.?harden/.test(t)) ud.hjul = "18crnimo"; else if (/c45/.test(t)) ud.hjul = "c45"; if (/støbejern|cast iron/.test(t)) ud.hus = "gjl250"; else if (/(?:hus|housing)[^.]{0,20}(?:stål|steel)|(?:stål|steel)(?:hus| housing)/.test(t)) ud.hus = "s235"; else if (/alumin/.test(t)) ud.hus = "alu";
  } else if (type === "bjaelke" || type === "loeftebuk") {
    const p = g("(ipe|heb)[ -]?(\\d{2,3})"); if (p) { const k = `${p[0].toUpperCase()}${p[1]}`; if (PROFILNAVNE.test(k)) ud.profil = k; }
    if (type === "bjaelke") { saet("L", laengde("lang|længde|length|long|spænd(?:er|vidde)?|span(?:s|ning)?") ?? foerste()); const pn = g(`(?:nyttelast|live load|variabel last)[^\\d]{0,14}${N}\\s*kn\\/m`), gn = g(`(?:egenlast|fast last|dead load|permanent)[^\\d]{0,20}${N}\\s*kn\\/m`), ln = g(`${N}\\s*kn\\/m`), F = g(`${N}\\s*(kn|kg|ton|t)(?!\\p{L}|\\/)`); saet("p", pn ? num(pn[0]) : ln && !gn ? num(ln[0]) : null); saet("g", gn ? num(gn[0]) : null); if (F) saet("F", num(F[0]) * ({ kn: 1, kg: 0.00981, ton: 9.81, t: 9.81 })[F[1]]); const h = g(`${N}\\s*(?:huller|holes)`); saet("huller", h ? num(h[0]) : null); if (/s355/.test(t)) ud.mat = "s355"; if (/s235/.test(t)) ud.mat = "s235"; if (/holdt mod kipning|sidestøttet|laterally (?:restrained|supported)/.test(t)) ud.stoettet = 1; }
    else { const l = g(`${N}\\s*(kg|tons?|t)(?!\\p{L})`); saet("last", l ? num(l[0]) * (l[1] === "kg" ? 1 : 1000) : null); saet("B", laengde("bred(?:de)?|wide|width|fri bredde|span")); saet("H", laengde("høj(?:de)?|high|height|tall")); }
  } else if (type === "spaer") { saet("L", laengde("spænd(?:er|vidde)?|span(?:s|ning)?|bred(?:de)?|wide|width") ?? foerste()); const v = g(`${N}\\s*(?:°|grader|degrees?|deg)`); saet("v", v ? num(v[0]) : null); saet("cc", laengde("spærafstand|c\\/c|cc|center(?:afstand)?|spacing")); saet("ud", laengde("udhæng|overhang")); const m = g("\\b(c18|c24|c30)\\b"); if (m) ud.mat = m[0]; }
  else if (type === "flange") { const dn = g("dn ?(\\d{2,3})"), pb = g(`${N}\\s*(bar|mpa)`); if (dn && [25, 40, 50, 80, 100, 150, 200].includes(num(dn[0]))) ud.DN = num(dn[0]); if (pb) saet("p", num(pb[0]) * (pb[1] === "mpa" ? 10 : 1)); if (/rustfri|stainless/.test(t)) ud.mat = "rustfri"; else if (/s355/.test(t)) ud.mat = "s355"; }
  else if (type === "konsol") { const f = g(`${N}\\s*(kn|n|kg|ton)(?!\\p{L}|\\/)`); if (f) saet("F", num(f[0]) * ({ kn: 1000, n: 1, kg: 9.81, ton: 9810 })[f[1]]); saet("a", laengde("udhæng|dybde|dyb|ud fra væggen|depth|deep|reach|lang|længde") ?? foerste()); saet("h", laengde("høj(?:de)?|high|height")); saet("b", laengde("bred(?:de)?|wide|width")); saet("t", laengde("tyk(?:kelse)?|gods(?:tykkelse)?|thick(?:ness)?")); if (/rustfri|stainless/.test(t)) ud.mat = "rustfri"; else if (/s355/.test(t)) ud.mat = "s355"; else if (/stål|steel/.test(t)) ud.mat = "s235"; else if (/alu/.test(t)) ud.mat = "alu"; }
  else if (type === "kabinet") { if (tre) { const e = EN[tre[3]] || (Math.max(num(tre[0]), num(tre[1])) < 30 ? 10 : 1); saet("L", num(tre[0]) * e); saet("B", num(tre[1]) * e); saet("H", num(tre[2]) * e); } else { saet("L", laengde("lang|længde|length|long")); saet("B", laengde("bred(?:de)?|wide|width")); saet("H", laengde("høj(?:de)?|high|height")); } saet("t", laengde("væg(?:tykkelse)?|wall(?: thickness)?")); if (/alumin/.test(t)) ud.mat = "alu"; if (/uden ventilation|no vent/.test(t)) ud.vent = 0; }
  return ud;
}
