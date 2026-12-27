// Indretning og overflader: gulve (planker, sildeben, klinker …), vægge (maling, fliser), stil (dansk design m.fl.),
// møblering i en stil, fri plads omkring møblerne (hvor trangt bliver det?) og mængder af gulv og fliser.
// Alt i mm og i rigtige mål. Gemmes i m.finish = { stil, rum: { "<rumnavn>": { gulv, vaeg } } }. Rene funktioner – testes i node.
import { forskyd } from "./fri-form.js";
import { CATALOG, addItem, autoFurnish, itemBox } from "./cad-items.js";
import { detectRooms } from "./cad-plan.js";
import { LOFTE, friHoejde, loftMaengde, loftOrd } from "./lofte.js";

/** Gulve. b × l = ét bræts/én klinkes mål i mm (typiske handelsmål – ret dem, hvis du har valgt et bestemt produkt). */
export const GULVE = {
  eg:        { navn: "Egeplanker", art: "planke", b: 185, l: 2200, farve: 0xc9a274, ord: /ege?(planker|gulv)|plankegulv|planker|trægulv|traegulv|træ på gulv/ },
  eg_lys:    { navn: "Lys eg, hvidolieret", art: "planke", b: 185, l: 2200, farve: 0xe2cda9, ord: /lys(t)? (eg|træ|trægulv)|hvidolieret|hvid ?olie/ },
  eg_roeget: { navn: "Røget eg, mørk", art: "planke", b: 185, l: 2200, farve: 0x7a5a3c, ord: /røget|mørk(t)? (eg|træ|trægulv|gulv)/ },
  douglas:   { navn: "Douglasplanker, brede", art: "planke", b: 300, l: 4500, farve: 0xe8d2a8, ord: /douglas|brede planker/ },
  ask:       { navn: "Ask, lys", art: "planke", b: 140, l: 2000, farve: 0xe9d9b8, ord: /\bask\b|askegulv/ },
  sildeben:  { navn: "Sildebensparket, eg", art: "sildeben", b: 70, l: 350, farve: 0xc39a68, ord: /sildeben|stavparket/ },
  parket:    { navn: "Parket, 3-stav eg", art: "planke", b: 65, l: 730, farve: 0xc9a274, ord: /parket/ },
  klinke60:  { navn: "Klinker 60 × 60, lysegrå", art: "klinke", b: 600, l: 600, farve: 0xc9cdd0, fuge: 0x8f9499, ord: /60 ?[x×] ?60|klinker|klinkegulv|fliser på gulv|flisegulv/ },
  klinke3060:{ navn: "Klinker 30 × 60, grå", art: "klinke", b: 300, l: 600, farve: 0xb4b8bb, fuge: 0x7f8488, forbandt: true, ord: /30 ?[x×] ?60/ },
  klinke_sand:{ navn: "Klinker 60 × 60, sand", art: "klinke", b: 600, l: 600, farve: 0xd9cdb8, fuge: 0xa99e8c, ord: /sand(farvede)? klinker|beige klinker/ },
  klinke_sort:{ navn: "Klinker 60 × 60, antracit", art: "klinke", b: 600, l: 600, farve: 0x45494e, fuge: 0x2b2e32, ord: /sorte? klinker|mørke klinker|antracit/ },
  klinke120: { navn: "Storformat 120 × 60, grå", art: "klinke", b: 600, l: 1200, farve: 0xbfc3c6, fuge: 0x8d9296, ord: /storformat|120 ?[x×] ?60|60 ?[x×] ?120|store klinker/ },
  tern:      { navn: "Tern 20 × 20, sort/hvid", art: "tern", b: 200, l: 200, farve: 0xf1efe9, farve2: 0x24272b, fuge: 0x777b7f, ord: /tern|skakternet|sort.?hvid/ },
  terrazzo:  { navn: "Terrazzo", art: "terrazzo", b: 0, l: 0, farve: 0xd8d4cb, ord: /terrazzo/ },
  beton:     { navn: "Poleret beton", art: "beton", b: 0, l: 0, farve: 0xa9abac, ord: /beton/ },
  linoleum:  { navn: "Linoleum, grågrøn", art: "plan", b: 0, l: 0, farve: 0x9aa79b, ord: /linoleum|vinyl/ },
  chevron:   { navn: "Franske sildeben, lys eg", art: "sildeben", b: 90, l: 600, farve: 0xdcc39d, ord: /franske? sildeben|chevron/ },
  valnoed:   { navn: "Valnøddeplanker", art: "planke", b: 160, l: 1900, farve: 0x6f4b33, ord: /valnødde?(?:planker|gulv|parket)?/ },
  hvidmalet: { navn: "Hvidmalede brædder", art: "planke", b: 120, l: 3600, farve: 0xf1efe9, ord: /hvidmalede? (?:gulv|brædder|planker)/ },
  tegl:      { navn: "Gule tegl i forbandt", art: "klinke", b: 108, l: 228, farve: 0xc9a56b, fuge: 0xb7a58c, forbandt: true, ord: /tegl(?:gulv|sten)|murstensgulv/ },
  marmor:    { navn: "Marmor 60 × 60, hvid", art: "klinke", b: 600, l: 600, farve: 0xe9e7e2, fuge: 0xc9c6c0, ord: /marmor/ },
  skifer:    { navn: "Skifer 30 × 60, sort", art: "klinke", b: 300, l: 600, farve: 0x3a3e43, fuge: 0x24272b, ord: /skifer/ },
  taeppe:    { navn: "Tæppe, uld", art: "plan", b: 0, l: 0, farve: 0xb9b2a6, ru: 1, ord: /væg.til.væg|gulvtæppe|tæppe på gulv/ },
};

/** Vægge: maling (farve) eller fliser (b × h i mm). */
export const VAEGGE = {
  hvid:      { navn: "Hvid", art: "maling", farve: 0xf4f2ed, ord: /hvide? vægge|hvidmal|mal(e|es)? .*hvid|\bhvid\b/ },
  varmhvid:  { navn: "Varm hvid", art: "maling", farve: 0xefe8da, ord: /varm hvid|knækket hvid|råhvid/ },
  sand:      { navn: "Sand", art: "maling", farve: 0xd9cbb3, ord: /sand(farve[td]?)?\b|beige/ },
  groen:     { navn: "Støvet grøn", art: "maling", farve: 0x9aa890, ord: /grøn/ },
  blaa:      { navn: "Dueblå", art: "maling", farve: 0x8fa3b3, ord: /blå/ },
  graa:      { navn: "Varm grå", art: "maling", farve: 0xb7b3ab, ord: /grå vægge|\bgrå\b/ },
  rosa:      { navn: "Støvet rosa", art: "maling", farve: 0xd6b7ad, ord: /rosa|lyserød/ },
  terrakotta:{ navn: "Terrakotta", art: "maling", farve: 0xb9775a, ord: /terrakotta|rødbrun|brændt orange/ },
  moerk:     { navn: "Mørk blågrå", art: "maling", farve: 0x4a545d, ord: /mørke? vægge|mørkeblå|blågrå|koksgrå/ },
  flise_hvid:{ navn: "Fliser 10 × 20, hvide blanke", art: "flise", b: 200, h: 100, farve: 0xf5f5f2, fuge: 0xb9bcbe, forbandt: true, blank: true, ord: /metrofliser|hvide fliser|10 ?[x×] ?20|fliser på væg|vægfliser/ },
  flise60:   { navn: "Fliser 60 × 60, lysegrå", art: "flise", b: 600, h: 600, farve: 0xcfd2d4, fuge: 0x979b9f, ord: /store vægfliser|grå fliser|grå vægfliser/ },
  flise3060: { navn: "Fliser 30 × 60, sand", art: "flise", b: 600, h: 300, farve: 0xdccfb9, fuge: 0xa99e8c, ord: /sandfarvede fliser|beige fliser/ },
  flise_groen:{ navn: "Fliser 10 × 10, flaskegrøn", art: "flise", b: 100, h: 100, farve: 0x4f7663, fuge: 0xd8d8d2, blank: true, ord: /grønne fliser|flaskegrøn/ },
  mikrocement:{ navn: "Mikrocement, grå", art: "maling", farve: 0xa6a5a1, ord: /mikrocement|betonlook/ },
  okker:     { navn: "Okker", art: "maling", farve: 0xc9a051, ord: /okker|karry/ },
  salvie:    { navn: "Lys salvie", art: "maling", farve: 0xc3ccb8, ord: /salvie/ },
  skovgroen: { navn: "Dyb skovgrøn", art: "maling", farve: 0x3f5548, ord: /skovgrøn|mørkegrøn|flaskegrønne vægge/ },
  bordeaux:  { navn: "Bordeaux", art: "maling", farve: 0x6d3239, ord: /bordeaux|vinrød/ },
  himmel:    { navn: "Lyseblå", art: "maling", farve: 0xc7d8e2, ord: /lyseblå|himmelblå/ },
  sortm:     { navn: "Sort", art: "maling", farve: 0x2a2c2f, ord: /sorte? vægge/ },
  flise_sort:{ navn: "Fliser 10 × 20, sorte", art: "flise", b: 200, h: 100, farve: 0x2e3135, fuge: 0x6b6f73, forbandt: true, blank: true, ord: /sorte fliser/ },
  flise_blaa:{ navn: "Fliser 10 × 10, blå", art: "flise", b: 100, h: 100, farve: 0x4b6f8f, fuge: 0xd8d8d2, blank: true, ord: /blå fliser/ },
  flise_rosa:{ navn: "Fliser 10 × 10, rosa", art: "flise", b: 100, h: 100, farve: 0xd9b3a8, fuge: 0xe9e4dc, blank: true, ord: /rosa fliser/ },
  panelhvid: { navn: "Hvidt brædderpanel", art: "lamel", b: 95, farve: 0xf1efe9, ord: /brædde(?:r)?panel|hvidt panel|brystpanel/ },
  panelvalnoed:{ navn: "Valnøddelameller", art: "lamel", b: 40, farve: 0x6b4a32, ord: /valnøddelameller|mørke lameller/ },
  panel:     { navn: "Egelameller", art: "lamel", b: 40, farve: 0xb98f62, ord: /lameller|træpanel|akustikpanel/ },
};

/** Stilarter: standardgulv og -væg pr. rumtype + farver til møblerne. */
export const STILE = {
  dansk:   { navn: "Dansk design", tekst: "Lys eg, hvide vægge, uld i grå og blå toner, sort stål og få, gode møbler.",
    gulv: { bo: "eg_lys", vaad: "klinke60", brygg: "klinke60", gang: "eg_lys", ude: "klinke_sand", tek: "beton" }, vaeg: { bo: "hvid", vaad: "flise_hvid", brygg: "hvid", gang: "hvid", ude: "hvid", tek: "hvid" },
    pal: { trae: 0xc9a77a, stof: 0x7d8a94, stof2: 0x93a0aa, front: 0xf1efea, plade: 0x4b4f55, metal: 0x23262a, tekstil: 0xe9e4da, taeppe: 0xcfc8ba } },
  lys:     { navn: "Nordisk lys", tekst: "Hvidolieret gulv, varme hvide vægge, lyst træ og sandfarvet stof.",
    gulv: { bo: "ask", vaad: "klinke_sand", brygg: "klinke_sand", gang: "ask", ude: "klinke_sand", tek: "beton" }, vaeg: { bo: "varmhvid", vaad: "flise3060", brygg: "varmhvid", gang: "varmhvid", ude: "varmhvid", tek: "hvid" },
    pal: { trae: 0xdcc39a, stof: 0xc9bca6, stof2: 0xd8cdb9, front: 0xf4f1ea, plade: 0xe6e1d6, metal: 0x9a8f7c, tekstil: 0xf1ece2, taeppe: 0xe2d9c8 } },
  moerk:   { navn: "Mørk og moderne", tekst: "Røget eg, antracit klinker, mørke fronter og stenbordplade.",
    gulv: { bo: "eg_roeget", vaad: "klinke_sort", brygg: "klinke_sort", gang: "eg_roeget", ude: "klinke_sort", tek: "beton" }, vaeg: { bo: "varmhvid", vaad: "flise60", brygg: "graa", gang: "varmhvid", ude: "varmhvid", tek: "hvid" },
    pal: { trae: 0x6b4f36, stof: 0x3f464d, stof2: 0x555d65, front: 0x2f3338, plade: 0x1d1f22, metal: 0x15171a, tekstil: 0xcfcac0, taeppe: 0x8c8880 } },
  klassisk:{ navn: "Klassisk", tekst: "Sildebensparket, sort-hvide tern i badet, støvede farver og varmt træ.",
    gulv: { bo: "sildeben", vaad: "tern", brygg: "tern", gang: "sildeben", ude: "klinke_sand", tek: "beton" }, vaeg: { bo: "varmhvid", vaad: "flise_hvid", brygg: "varmhvid", gang: "sand", ude: "varmhvid", tek: "hvid" },
    loft: { gang: "gips" }, pal: { trae: 0x9c6f45, stof: 0x6f7d6a, stof2: 0x869482, front: 0xe9e4d8, plade: 0x8a6a48, metal: 0x8d7a52, tekstil: 0xefe7d6, taeppe: 0xb7a58c } },
  trae:    { navn: "Nordisk træ og Troldtekt", tekst: "Troldtekt i loftet, egeplanker, lamelvæg, uld og grønne planter. Varmt og stille.", tags: ["nordisk"],
    gulv: { bo: "eg", vaad: "klinke60", brygg: "klinke3060", gang: "eg", ude: "klinke_sand", tek: "beton" }, vaeg: { bo: "varmhvid", vaad: "flise60", brygg: "varmhvid", gang: "varmhvid", ude: "varmhvid", tek: "hvid" }, loft: { bo: "trold_natur", vaad: "gips", brygg: "trold_hvid", gang: "trold_natur" },
    pal: { trae: 0xc39a68, stof: 0x8d8f86, stof2: 0xa3a59b, front: 0xb98f62, plade: 0xe8e6e1, metal: 0x23262a, tekstil: 0xece6da, taeppe: 0xc9bfa9 } },
  japandi: { navn: "Japandi", tekst: "Nordisk ro møder Japan: lave møbler, røget eg, rispapir, sand og sort.", tags: ["nordisk"],
    gulv: { bo: "eg_roeget", vaad: "klinke_sand", brygg: "klinke_sand", gang: "eg_roeget", ude: "klinke_sand", tek: "beton" }, vaeg: { bo: "sand", vaad: "mikrocement", brygg: "varmhvid", gang: "varmhvid", ude: "varmhvid", tek: "hvid" }, loft: { bo: "lameller", gang: "lameller" },
    pal: { trae: 0x8a6440, stof: 0xcdc1ab, stof2: 0xdbd1be, front: 0x6b4a32, plade: 0x3b3e42, metal: 0x1b1c1e, tekstil: 0xe7dfcf, taeppe: 0xbdb09a } },
  kyst:    { navn: "Nordisk sommerhus", tekst: "Hvide brædder, douglas, blå og sandfarvet hør. Let, lyst og nemt at holde.", tags: ["nordisk"],
    gulv: { bo: "douglas", vaad: "klinke_sand", brygg: "klinke_sand", gang: "douglas", ude: "klinke_sand", tek: "beton" }, vaeg: { bo: "hvid", vaad: "flise_hvid", brygg: "hvid", gang: "hvid", ude: "hvid", tek: "hvid" }, loft: { bo: "braedder", brygg: "braedder", gang: "braedder" },
    pal: { trae: 0xe0c79d, stof: 0x8fa3b3, stof2: 0xa8b8c4, front: 0xf4f2ec, plade: 0xb98f62, metal: 0x8f9499, tekstil: 0xf4f0e6, taeppe: 0xd8d2c2 } },
  retro:   { navn: "Dansk 60'er", tekst: "Teaktoner, sildeben, okker og mosgrøn med hvide vægge. Som arkitekternes egne huse.", tags: ["nordisk"],
    gulv: { bo: "sildeben", vaad: "klinke3060", brygg: "klinke3060", gang: "sildeben", ude: "klinke_sand", tek: "beton" }, vaeg: { bo: "hvid", vaad: "flise_groen", brygg: "hvid", gang: "hvid", ude: "hvid", tek: "hvid" }, loft: { bo: "fyr", gang: "fyr" },
    pal: { trae: 0x9a6236, stof: 0x7c7f4e, stof2: 0x91945f, front: 0x9a6236, plade: 0xf1f1ee, metal: 0x2b2a27, tekstil: 0xe9dfc8, taeppe: 0xb98a3c } },
  industri: { navn: "Industriel", tekst: "Poleret beton, sort stål, cognacfarvet læder og rå træ.",
    gulv: { bo: "beton", vaad: "klinke_sort", brygg: "beton", gang: "beton", ude: "klinke_sort", tek: "beton" }, vaeg: { bo: "graa", vaad: "flise_sort", brygg: "graa", gang: "graa", ude: "graa", tek: "hvid" }, loft: { bo: "bjaelker" },
    pal: { trae: 0x8a6440, stof: 0x8a5a3a, stof2: 0x9c6b48, front: 0x2f3338, plade: 0x55595e, metal: 0x17191c, tekstil: 0xcfc8ba, taeppe: 0x77736c } },
  landlig: { navn: "Landlig", tekst: "Hvidmalede brædder, brædderpanel, salviegrøn og hør. Hyggeligt og robust.",
    gulv: { bo: "hvidmalet", vaad: "tern", brygg: "tegl", gang: "tegl", ude: "tegl", tek: "beton" }, vaeg: { bo: "varmhvid", vaad: "panelhvid", brygg: "panelhvid", gang: "salvie", ude: "varmhvid", tek: "hvid" }, loft: { bo: "bjaelker", gang: "braedder" },
    pal: { trae: 0xb98f62, stof: 0x9aa890, stof2: 0xb0bca6, front: 0xe9e6da, plade: 0x9a7048, metal: 0x6d675c, tekstil: 0xf1ebdd, taeppe: 0xcdbf9f } },
  hotel:   { navn: "Hotel", tekst: "Franske sildeben, skovgrøn velour, marmor, valnød og messing.",
    gulv: { bo: "chevron", vaad: "marmor", brygg: "marmor", gang: "marmor", ude: "klinke_sand", tek: "beton" }, vaeg: { bo: "varmhvid", vaad: "flise_hvid", brygg: "varmhvid", gang: "skovgroen", ude: "varmhvid", tek: "hvid" },
    pal: { trae: 0x6b4a32, stof: 0x3f5548, stof2: 0x55705f, front: 0x3f5548, plade: 0xeceae5, metal: 0xb08d4a, tekstil: 0xeae2d2, taeppe: 0xbfb39c } },
  farver:  { navn: "Farverig", tekst: "Lys eg med okker, rosa og blå. Til dem, der er trætte af hvidt.",
    gulv: { bo: "eg_lys", vaad: "terrazzo", brygg: "terrazzo", gang: "terrazzo", ude: "klinke_sand", tek: "beton" }, vaeg: { bo: "himmel", vaad: "flise_rosa", brygg: "okker", gang: "okker", ude: "varmhvid", tek: "hvid" },
    pal: { trae: 0xd2ad78, stof: 0xc4923a, stof2: 0xd6ac62, front: 0x7fa0b5, plade: 0xf1efea, metal: 0x2b2a27, tekstil: 0xe9b9ab, taeppe: 0xd98f6a } },
};
export const STD_STIL = "dansk";

const lc = (s) => String(s || "").toLowerCase().trim();
/** Rumtype til valg af standardoverflade. */
export function roomKind(name) {
  const n = lc(name);
  if (/bad|wc|toilet/.test(n)) return "vaad";
  if (/bryggers|vask|entr|forstue|vindfang/.test(n)) return "brygg";
  if (/udestue|vinterhave|orangeri|terrasse/.test(n)) return "ude";
  if (/udhus|skur|garage|carport|teknik|depot|fyr/.test(n)) return "tek";
  if (/gang|hall|fordeling|trappe/.test(n)) return "gang";
  return "bo";
}
export const stilOf = (m) => (STILE[m?.finish?.stil] ? m.finish.stil : STD_STIL);
export const palOf = (m) => STILE[stilOf(m)].pal;

/** Overfladerne i et rum: det valgte, ellers stilens standard. { gulv, vaeg, G, V, valgt } */
export function finishOf(m, name) {
  const st = STILE[stilOf(m)], k = roomKind(name), own = m?.finish?.rum?.[name] || {};
  const gulv = GULVE[own.gulv] ? own.gulv : st.gulv[k], vaeg = VAEGGE[own.vaeg] ? own.vaeg : st.vaeg[k];
  const loft = LOFTE[own.loft] ? own.loft : LOFTE[st.loft?.[k]] ? st.loft[k] : "gips";
  return { gulv, vaeg, loft, G: GULVE[gulv], V: VAEGGE[vaeg], L: LOFTE[loft], valgt: !!(own.gulv || own.vaeg), type: k };
}
const clone = (m) => JSON.parse(JSON.stringify(m));
/** Sæt gulv og/eller væg i ét rum (navn) eller i flere. */
export function setFinish(m, names, patch) {
  const n = clone(m); n.finish = { stil: stilOf(m), ...(n.finish || {}), rum: { ...(n.finish?.rum || {}) } };
  for (const name of [].concat(names)) {
    const cur = { ...(n.finish.rum[name] || {}) };
    if (patch.gulv !== undefined) { if (GULVE[patch.gulv]) cur.gulv = patch.gulv; else delete cur.gulv; }
    if (patch.vaeg !== undefined) { if (VAEGGE[patch.vaeg]) cur.vaeg = patch.vaeg; else delete cur.vaeg; }
    if (patch.loft !== undefined) { if (LOFTE[patch.loft]) cur.loft = patch.loft; else delete cur.loft; }
    if (Object.keys(cur).length) n.finish.rum[name] = cur; else delete n.finish.rum[name];
  }
  return n;
}
/** Skift stil. Egne valg pr. rum bliver stående, medmindre nulstil = true. */
export function setStil(m, stil, nulstil = false) {
  if (!STILE[stil]) throw new Error("Den stil kender jeg ikke.");
  const n = clone(m); n.finish = { ...(n.finish || {}), stil, rum: nulstil ? {} : { ...(n.finish?.rum || {}) } }; return n;
}
/** Når et rum skifter navn, følger overfladerne med. */
export function renameFinish(m, fra, til) { const f = m.finish?.rum; if (f?.[fra] && fra !== til) { f[til] = f[fra]; delete f[fra]; } return m; }

const m2 = (r) => (r.area > 500 ? r.area / 1e6 : r.area);
/** Rum med samme navn får nummer (Værelse 1, 2, 3) – i samme rækkefølge som resten af Tegning bruger: nordligst først, så fra vest. */
export function numbered(rooms) {
  const by = {}; for (const r of rooms) (by[r.name || "Rum"] ||= []).push(r);
  const out = [];
  for (const [name, list] of Object.entries(by)) { list.sort((a, b) => b.bbox.y1 - a.bbox.y1 || a.bbox.x0 - b.bbox.x0); list.forEach((r, i) => out.push({ ...r, name: list.length > 1 ? `${name} ${i + 1}` : name })); }
  return out;
}
export const roomsOf = (m) => { try { return numbered(detectRooms(m)); } catch { return []; } };

// ---------------- Vægflader pr. rum (til maling/fliser i 3D og til mængder) ----------------
const isV = (w) => Math.abs(w.x2 - w.x1) < Math.abs(w.y2 - w.y1);
/**
 * Vægfladerne i et rum som rektangler med huller til døre og vinduer skåret fra.
 * Returnerer [{ side: "n|s|e|w", fast (mm, fladens x eller y), a, b (langs væggen), z0, z1 }].
 */
export function wallSkins(m, r, H = m.wallHeight || 2600) {
  if (r.poly) return polySkins(m, r.poly, H);
  const out = [];
  for (const { x0, y0, x1, y1 } of r.rects?.length ? r.rects : [r.bbox]) for (const side of ["n", "s", "e", "w"]) {
    const vert = side === "e" || side === "w", edge = side === "n" ? y1 : side === "s" ? y0 : side === "e" ? x1 : x0, lo = vert ? y0 : x0, hi = vert ? y1 : x1;
    for (const w of m.walls || []) {
      if (isV(w) !== vert) continue;
      const t = (w.thickness || (w.type === "int" ? 108 : 300)) / 2, c = vert ? (w.x1 + w.x2) / 2 : (w.y1 + w.y2) / 2;
      if (Math.abs(c - edge) > t + 160) continue;
      const w0 = vert ? w.y1 : w.x1, w1 = vert ? w.y2 : w.x2, a = Math.max(lo, Math.min(w0, w1)), b = Math.min(hi, Math.max(w0, w1)); if (b - a < 150) continue;
      const inward = side === "n" || side === "e" ? -1 : 1, fast = c + inward * (t + 6), dir = Math.sign(w1 - w0) || 1;
      const holes = (w.openings || []).map((o) => { const mid = w0 + dir * o.pos, z0 = o.type === "door" ? 0 : (o.sill ?? 900); return { a: mid - o.width / 2, b: mid + o.width / 2, z0, z1: Math.min(H, z0 + (o.height || (o.type === "door" ? 2100 : 1200))) }; })
        .filter((h) => h.b > a && h.a < b).sort((p, q) => p.a - q.a);
      let cur = a;
      for (const h of holes) {
        const ha = Math.max(a, h.a), hb = Math.min(b, h.b);
        if (ha - cur > 20) out.push({ side, fast, a: cur, b: ha, z0: 0, z1: H });
        if (h.z0 > 20) out.push({ side, fast, a: ha, b: hb, z0: 0, z1: h.z0 });
        if (H - h.z1 > 20) out.push({ side, fast, a: ha, b: hb, z0: h.z1, z1: H });
        cur = Math.max(cur, hb);
      }
      if (b - cur > 20) out.push({ side, fast, a: cur, b, z0: 0, z1: H });
    }
  }
  return out;
}
export const skinArea = (skins) => skins.reduce((s, k) => s + ((k.b - k.a) * (k.z1 - k.z0)) / 1e6, 0);

// ---------------- Mængder ----------------
const r1 = (v) => Math.round(v * 10) / 10;
/** Spild ved lægning: planker/klinker lige 8 %, sildeben og forbandt 12 % (tommelfingerregel – læggeren kender sit eget tal). */
export const spildOf = (s) => (s.art === "sildeben" ? 0.12 : s.art === "plan" || s.art === "beton" || s.art === "terrazzo" || s.art === "maling" ? 0 : s.forbandt ? 0.1 : 0.08);
/** Gulv og vægbeklædning lagt sammen pr. materiale: [{ slags: "gulv|vaeg", key, navn, m2, spild, koeb, stk, format, rum: [navne] }] */
export function materialList(m, rooms = roomsOf(m)) {
  const acc = new Map();
  const add = (slags, key, spec, areal, rum) => { const k = slags + ":" + key, e = acc.get(k) || { slags, key, navn: spec.navn, spec, m2: 0, rum: [] }; e.m2 += areal; if (!e.rum.includes(rum)) e.rum.push(rum); acc.set(k, e); };
  for (const r of rooms) {
    const f = finishOf(m, r.name); add("gulv", f.gulv, f.G, m2(r), r.name);
    add("vaeg", f.vaeg, f.V, skinArea(wallSkins(m, r)), r.name); if (f.loft !== "gips") add("loft", f.loft, f.L, m2(r), r.name);
  }
  return [...acc.values()].map((e) => {
    if (e.slags === "loft") { const q = loftMaengde(e.key, e.m2); return { slags: "loft", key: e.key, navn: e.navn, art: e.spec.art, m2: r1(e.m2), spild: q.koeb > e.m2 + 0.05 ? 10 : 0, koeb: q.koeb, stk: q.stk, laegter: q.laegter, format: e.spec.b && e.spec.l ? `${e.spec.b / 10} × ${e.spec.l / 10} cm` : "", rum: e.rum }; }
    const sp = spildOf(e.spec), koeb = e.m2 * (1 + sp), l = e.spec.l || e.spec.h, enhed = e.spec.b && l ? (e.spec.b * l) / 1e6 : 0;
    return { slags: e.slags, key: e.key, navn: e.navn, art: e.spec.art, m2: r1(e.m2), spild: Math.round(sp * 100), koeb: r1(koeb), stk: enhed && e.spec.art !== "planke" ? Math.ceil(koeb / enhed) : 0,
      format: e.spec.b && l ? `${e.spec.b / 10} × ${l / 10} cm` : "", rum: e.rum };
  }).sort((a, b) => (a.slags === b.slags ? b.m2 - a.m2 : ["gulv", "vaeg", "loft"].indexOf(a.slags) - ["gulv", "vaeg", "loft"].indexOf(b.slags)));
}
/** Rum, hvor det valgte loft gør rummet for lavt: [{ rum, mm }]. */
export function lavtLoft(m, rooms = roomsOf(m)) { const H = m.floorHeight || m.wallHeight || 2600; return rooms.map((r) => ({ rum: r.name, ...friHoejde(H, finishOf(m, r.name).loft) })).filter((x) => !x.ok);
}

// ---------------- Fri plads: hvor trangt bliver det? ----------------
/** Tommelfingerregler for fri plads foran/omkring et møbel (mm). Ikke lovkrav – almindelige indretningsmål. */
export const PLADS = {
  spisebord: { alle: 800, tekst: "plads til at trække stolen ud og gå bagom" }, spisebord4: { alle: 800 }, spisebord8: { alle: 800 }, rundbord: { alle: 800 },
  koekken: { foran: 1100, tekst: "arbejdsplads foran køkkenet" }, koekkenoe: { alle: 1000, tekst: "gang omkring køkkenøen" }, hoejskab: { foran: 900 }, koeleskab: { foran: 900 }, komfur: { foran: 1000 }, opvask: { foran: 1000 },
  seng2: { sider: 600, tekst: "plads til at komme ud af sengen" }, seng160: { sider: 600 }, seng140: { sider: 550 }, seng1: { foran: 600 },
  sofa: { foran: 300, tekst: "benplads foran sofaen" }, sofa2: { foran: 300 }, hjoernesofa: { foran: 300 }, "lænestol": { foran: 300 },
  garderobe: { foran: 800, tekst: "plads til at åbne skabet" }, kommode: { foran: 700 }, skaenk: { foran: 700 }, skrivebord: { foran: 800, tekst: "plads til stolen" },
  toilet: { foran: 600, tekst: "fri plads foran toilettet" }, haandvask: { foran: 700 }, vaskeskab: { foran: 700 }, bruser: { foran: 600 }, badekar: { foran: 600 }, vask: { foran: 800 }, tumbler: { foran: 800 },
};
/** De samme regler for komponenter med frie mål. */
const PLADS_FAM = { koekken: PLADS.koekken, vinkelkoekken: { foran: 1000, tekst: "arbejdsplads foran køkkenet" }, koekkenoe: PLADS.koekkenoe, seng: PLADS.seng2, skab: PLADS.garderobe, skydeskab: { foran: 700 }, loungesofa: PLADS.sofa, vaskemoebel: { foran: 700 }, entremoebel: { foran: 800 }, vasketaarn: { foran: 800 }, puslebord: { foran: 700 } };
const SMAAT_FAM = /^(stol|puf|lampe|loungebord|laenestol|dyr|vaegreol|spejl|boernehjoerne|klaver|vinkelkoekken|hjoernebaenk|baenk|bord|ovalbord|skuffer|tvvaeg|rumdeler|reol|haevebord|tremmeseng|udemoebel|motion|ovn)$/;
const navnAf = (t) => t.navn || CATALOG[t.type].navn, smaat = (t) => SMAAT.test(t.type) || SMAAT_FAM.test(t.fam || "");
const GANG = 700;   // en almindelig gennemgang; under 600 mm skal man gå sidelæns
const rot = (t) => (((Math.round((t.rot || 0) / 90) * 90) % 360) + 360) % 360;
/** Hvilken side af møblet er "foran" (i modellen: nord = +y). rot 0 → ryggen mod nord (større y), forsiden mod syd. */
export function frontSide(t) { return { 0: "s", 90: "e", 180: "n", 270: "w" }[rot(t)]; }
const SIDER = { n: [0, 1], s: [0, -1], e: [1, 0], w: [-1, 0] };
const DK = { n: "nord", s: "syd", e: "øst", w: "vest" };
const LOEST = /^(taeppe|pendel|loftslem)$/;   // ligger på gulvet eller hænger – spærrer ikke
const SMAAT = /^(sofabord|natbord|gulvlampe|plante|radiator|haandklaede|toilet|haandvask|vaskeskab|bruser|badekar|badekarfrit|teknik|reol)$/;   // små ting og fast inventar: en sprække ved siden af er ikke en gang
/**
 * Fri afstand fra hvert møbels sider til nærmeste væg eller møbel.
 * Returnerer [{ rum, ting, type, side, mm, krav, status: "ok|smal|trang", a:[x,y], b:[x,y], mod }] – kun sider, der betyder noget.
 */
export function clearances(m, rooms = roomsOf(m)) {
  const out = [], items = (m.items || []).filter((t) => CATALOG[t.type] && !LOEST.test(t.type) && t.fam !== "gardin").map((t) => ({ t, b: itemBox(t) }));
  for (const r of rooms) {
    const B = r.bbox, mine = items.filter(({ t }) => t.x > B.x0 && t.x < B.x1 && t.y > B.y0 && t.y < B.y1);
    for (const { t, b } of mine) {
      const rule = (t.fam ? PLADS_FAM[t.fam] : PLADS[t.type]) || {}, front = frontSide(t), navn = navnAf(t);
      for (const side of ["n", "s", "e", "w"]) {
        const [dx, dy] = SIDER[side], vert = dy !== 0;
        const isFront = side === front, isBack = SIDER[front][0] === -dx && SIDER[front][1] === -dy;
        const krav = rule.alle || (isFront ? rule.foran : 0) || (!isFront && !isBack ? rule.sider : 0) || 0;
        // afstand til væggen (rummets kant) og til andre møbler i samme retning
        const edge = vert ? (dy > 0 ? b.y1 : b.y0) : dx > 0 ? b.x1 : b.x0, wall = vert ? (dy > 0 ? B.y1 : B.y0) : dx > 0 ? B.x1 : B.x0;
        let best = Math.abs(wall - edge), mod = "væggen";
        for (const o of mine) {
          if (o.t === t) continue; const q = o.b;
          const overlap = vert ? Math.min(b.x1, q.x1) - Math.max(b.x0, q.x0) : Math.min(b.y1, q.y1) - Math.max(b.y0, q.y0); if (overlap < 150) continue;
          const d = vert ? (dy > 0 ? q.y0 - edge : edge - q.y1) : dx > 0 ? q.x0 - edge : edge - q.x1;
          if (d > -50 && d < best) { best = Math.max(0, d); mod = lc(navnAf(o.t)); }
        }
        if (best < 150) continue;                         // står op ad væggen eller et andet møbel – det er meningen
        // uden særligt krav: en sprække på 30-70 cm ved et større møbel er en smal gang – mindre er bare en sprække, mere er fint
        if (!krav && (smaat(t) || best < 300 || best >= GANG)) continue;
        const need = krav || GANG;
        const status = best >= need ? "ok" : !krav || best >= Math.max(need - 200, need * 0.72) ? "smal" : "trang";
        const cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2, a = vert ? [cx, edge] : [edge, cy], e2 = vert ? [cx, edge + dy * best] : [edge + dx * best, cy];
        out.push({ rum: r.name, ting: navn, type: t.type, id: t.id, side, retning: DK[side], mm: Math.round(best), krav: need, status, a, b: e2, mod, hvorfor: rule.tekst || (krav ? "" : "gennemgang") });
      }
    }
  }
  return out.sort((p, q) => (p.mm - p.krav) - (q.mm - q.krav));
}
/** Kort dom pr. rum: trangeste sted. { rum → { status, tekst, mm } } */
export function roomFit(m, rooms = roomsOf(m), cl = clearances(m, rooms)) {
  const res = {};
  for (const r of rooms) {
    const mine = cl.filter((c) => c.rum === r.name), bad = mine.filter((c) => c.status !== "ok");
    const antal = (m.items || []).filter((t) => t.x > r.bbox.x0 && t.x < r.bbox.x1 && t.y > r.bbox.y0 && t.y < r.bbox.y1 && !LOEST.test(t.type)).length;
    res[r.name] = !antal ? { status: "tom", tekst: "Ingen møbler endnu", mm: 0 }
      : !bad.length ? (() => { const g = mine.filter((c) => c.krav >= 600)[0]; return { status: "ok", tekst: g ? `God plads – smalleste sted er ${cm(g.mm)} (${lc(g.ting)} mod ${g.mod})` : "God plads omkring møblerne", mm: g?.mm || 0 }; })()
      : { status: bad[0].status, tekst: `${bad[0].status === "trang" ? "Trangt" : "Smalt"}: ${cm(bad[0].mm)} mellem ${lc(bad[0].ting)} og ${bad[0].mod} – sigt efter ${cm(bad[0].krav)}`, mm: bad[0].mm, antal: bad.length };
  }
  return res;
}
export const cm = (mm) => `${Math.round(mm / 10)} cm`;
export const meter = (mm) => `${(mm / 1000).toFixed(2).replace(".", ",")} m`;

// ---------------- Møblering i en stil ----------------
/** Dørenes plads i planen: [{ x, y, bredde, vert }] – her må der ikke stå noget. */
export function doorPts(m) {
  const out = [];
  for (const w of m.walls || []) { const len = Math.hypot(w.x2 - w.x1, w.y2 - w.y1) || 1, ux = (w.x2 - w.x1) / len, uy = (w.y2 - w.y1) / len;
    for (const o of w.openings || []) if (o.type === "door") out.push({ x: w.x1 + ux * o.pos, y: w.y1 + uy * o.pos, bredde: o.width, vert: isV(w) }); }
  return out;
}
const boxOf = (type, x, y, r) => itemBox({ type, x, y, rot: r, w: CATALOG[type].w, d: CATALOG[type].d });
/** Er der frit dér? (inde i rummet, ikke oven i andre møbler, ikke foran en dør) */
function freeAt(m, r, type, x, y, rt, doors, pad = 60) {
  const b = boxOf(type, x, y, rt), B = r.bbox;
  if (b.x0 < B.x0 + 40 || b.x1 > B.x1 - 40 || b.y0 < B.y0 + 40 || b.y1 > B.y1 - 40) return false;
  for (const t of m.items || []) { if (LOEST.test(t.type) || LOEST.test(type)) continue; const q = itemBox(t); if (b.x0 < q.x1 + pad && b.x1 > q.x0 - pad && b.y0 < q.y1 + pad && b.y1 > q.y0 - pad) return false; }
  for (const d of doors) { const hw = d.bredde / 2 + 100, dep = 950; const dx0 = d.vert ? d.x - dep : d.x - hw, dx1 = d.vert ? d.x + dep : d.x + hw, dy0 = d.vert ? d.y - hw : d.y - dep, dy1 = d.vert ? d.y + hw : d.y + dep;
    if (b.x0 < dx1 && b.x1 > dx0 && b.y0 < dy1 && b.y1 > dy0 && !LOEST.test(type)) return false; }
  return true;
}
/**
 * Indret rum efter deres type – med det ekstra, der får et hus til at ligne et hjem: tæppe, lamper, skænk, planter, pendler.
 * Intet stilles oven i andet eller foran en dør. rooms = de rum, der skal indrettes (ellers alle). Returnerer { m, antal }.
 */
export function furnish(m, { rooms, stil, ryd = false } = {}) {
  const all = roomsOf(m), list = rooms || all; let n = clone(m); n.items ||= [];
  if (stil && STILE[stil]) n.finish = { ...(n.finish || {}), stil, rum: n.finish?.rum || {} };
  const inside = (t, r) => t.x > r.bbox.x0 && t.x < r.bbox.x1 && t.y > r.bbox.y0 && t.y < r.bbox.y1;
  if (ryd) n.items = n.items.filter((t) => !list.some((r) => inside(t, r)) || t.type === "trappe");
  const before = n.items.length; n = autoFurnish(n, list);
  const doors = doorPts(n), put = (r, type, x, y, rt = 0) => { if (!CATALOG[type] || !freeAt(n, r, type, x, y, rt, doors)) return false; n = addItem(n, type, [Math.round(x), Math.round(y)], { rot: rt }); return true; };
  for (const r of list) {
    const B = r.bbox, mine = () => n.items.filter((t) => inside(t, r)), has = (ty) => mine().find((t) => t.type === ty), w = B.x1 - B.x0, d = B.y1 - B.y0, p = 140;
    const corners = [[B.x0 + p + 250, B.y0 + p + 250], [B.x1 - p - 250, B.y0 + p + 250], [B.x0 + p + 250, B.y1 - p - 250], [B.x1 - p - 250, B.y1 - p - 250]];
    const corner = (type) => corners.some(([x, y]) => put(r, type, x, y));
    const sofa = has("sofa") || has("sofa2") || has("hjoernesofa"), bord = has("spisebord") || has("spisebord4") || has("spisebord8") || has("rundbord"), seng = has("seng2") || has("seng160") || has("seng140") || has("seng1");
    if (sofa) {
      const sb = has("sofabord"); if (sb && !has("taeppe")) put(r, "taeppe", sb.x, sb.y, rot(sofa) % 180 === 90 ? 90 : 0);
      if (!has("gulvlampe")) { const q = itemBox(sofa), v = rot(sofa) % 180 === 90; put(r, "gulvlampe", v ? sofa.x : q.x1 + 300, v ? q.y1 + 300 : sofa.y) || put(r, "gulvlampe", v ? sofa.x : q.x0 - 300, v ? q.y0 - 300 : sofa.y); }
      if (!has("lænestol") && Math.min(w, d) > 3600) { const f = SIDER[frontSide(sofa)]; put(r, "lænestol", sofa.x + f[0] * 2300 + (f[0] ? 0 : 1500), sofa.y + f[1] * 2300 + (f[1] ? 0 : 1500), (rot(sofa) + 180) % 360) || put(r, "lænestol", sofa.x + f[0] * 1600 + (f[0] ? 0 : -1700), sofa.y + f[1] * 1600 + (f[1] ? 0 : -1700), (rot(sofa) + 90) % 360); }
      if (!has("plante")) corner("plante");
    }
    if (bord) {
      if (!has("pendel")) put(r, "pendel", bord.x, bord.y, rot(bord));
      if (!has("skaenk") && Math.max(w, d) > 3800) {   // skænken langs den frie væg nærmest bordet
        const c = [[bord.x, B.y1 - p - 225, 0], [bord.x, B.y0 + p + 225, 180], [B.x0 + p + 225, bord.y, 90], [B.x1 - p - 225, bord.y, 270]].sort((a, b2) => Math.hypot(a[0] - bord.x, a[1] - bord.y) - Math.hypot(b2[0] - bord.x, b2[1] - bord.y));
        c.some(([x, y, rt]) => { const bb = boxOf("skaenk", x, y, rt), tb = itemBox(bord); const gap = Math.max(tb.x0 - bb.x1, bb.x0 - tb.x1, tb.y0 - bb.y1, bb.y0 - tb.y1); return gap >= 900 && put(r, "skaenk", x, y, rt); });
      }
    }
    if (seng && /sove/i.test(r.name)) { if (!has("kommode") && Math.max(w, d) > 3800) [[B.x0 + p + 225, B.y0 + p + 500, 90], [B.x1 - p - 225, B.y0 + p + 500, 270], [(B.x0 + B.x1) / 2, B.y0 + p + 225, 180]].some(([x, y, rt]) => put(r, "kommode", x, y, rt)); if (!has("plante") && Math.min(w, d) > 3200) corner("plante"); }
    if (roomKind(r.name) === "vaad" && has("haandvask") && !has("haandklaede")) [[B.x0 + 60, (B.y0 + B.y1) / 2, 90], [B.x1 - 60, (B.y0 + B.y1) / 2, 270], [(B.x0 + B.x1) / 2, B.y0 + 60, 180], [(B.x0 + B.x1) / 2, B.y1 - 60, 0]].some(([x, y, rt]) => put(r, "haandklaede", x, y, rt));
    if (/kontor/i.test(r.name) && has("skrivebord") && !has("reol")) [[B.x0 + p + 175, (B.y0 + B.y1) / 2, 90], [B.x1 - p - 175, (B.y0 + B.y1) / 2, 270]].some(([x, y, rt]) => put(r, "reol", x, y, rt));
  }
  return { m: n, antal: n.items.length - before };
}

// ---------------- Ord → ændringer (virker uden AI) ----------------
const find = (table, t) => { let best = null; for (const [k, s] of Object.entries(table)) { const mm = t.match(s.ord); if (mm && (!best || mm[0].length > best.len)) best = { k, len: mm[0].length }; } return best?.k || null; };
/** Hvilke rum taler sætningen om? Rumnavne, "badeværelset", "alle værelser", "hele huset". [] = ikke sagt. */
export function roomsInText(text, names) {
  let t = lc(text); const hit = [];
  for (const n of [...names].sort((p, q) => q.length - p.length)) { const k = lc(n); if (k.length > 2 && t.includes(k)) { hit.push(n); t = t.split(k).join(" · "); } }   // længste navn først: "spisestue" er ikke også "stue"
  if (hit.length) return names.filter((n) => hit.includes(n));
  const by = (re) => names.filter((n) => re.test(lc(n)));
  if (/hele huset|alle rum|overalt|i huset|hele boligen/.test(t)) return ["*"];
  if (/badeværelse|\bbad(et)?\b|toilet|vådrum/.test(t)) return by(/bad|wc|toilet/);
  if (/alle værelser|værelserne|soverum/.test(t)) return by(/værelse|sove/);
  if (/køkken/.test(t)) return by(/køkken|alrum/);
  if (/stue[rn]?/.test(t)) return by(/stue|alrum/);
  if (/gang|entr/.test(t)) return by(/gang|entr|hall/);
  if (/bryggers/.test(t)) return by(/bryggers/);
  return [];
}
/**
 * Oversæt en sætning om indretning til ændringer – uden AI. "klinker i badet", "sildeben i stuen", "mal værelse 1 grøn",
 * "indret huset i dansk design". Returnerer [] hvis sætningen ikke handler om overflader/indretning.
 */
export function finishOps(text, m) {
  const t = lc(text), names = roomsOf(m).map((r) => r.name), ops = [];
  const stil = /japandi|japansk/.test(t) ? "japandi" : /industri(?:el|elt|stil)|loftstil|råt look/.test(t) ? "industri" : /landlig|landstil|bondehus|country/.test(t) ? "landlig" : /hotel(?:stil|agtig|let)?/.test(t) ? "hotel" : /farverig|farveglad/.test(t) ? "farver" : /sommerhusstil|nordisk sommerhus|kyststil|strandhus/.test(t) ? "kyst" : /retro|60.?er|tres(?:ser|er)/.test(t) ? "retro" : /nordisk.{0,14}(?:træ|trold)|(?:trold ?t[eæ]?[kg]t?|træ).{0,24}(?:nordisk|stil|design)|nordisk (?:stil|design)/.test(t) ? "trae" : /dansk design|dansk stil|skandinavisk/.test(t) ? "dansk" : /nordisk|lys stil|lyst og/.test(t) ? "lys" : /mørk (og|stil)|moderne og mørk|mørkt og/.test(t) ? "moerk" : /klassisk/.test(t) ? "klassisk" : null;
  const rum = roomsInText(t, names), where = rum.length ? rum : ["*"];
  const vilIndret = /indret|møbl[eé]r|sæt møbler/.test(t);
  if (stil) ops.push({ op: "stil", stil });
  for (const del of t.split(/\s+og\s+|,|\.\s/)) {
    const dr = roomsInText(del, names), w = dr.length ? dr : where, lo = loftOrd(del); if (lo) { for (const r of w) ops.push({ op: "loft", rum: r, materiale: lo }); continue; }
    const paaVaeg = /væg|mal(e|et|es)?\b|farve/.test(del) && !/gulv/.test(del);
    const g = paaVaeg ? null : find(GULVE, del), v = paaVaeg || /fliser/.test(del) ? find(VAEGGE, del) : null;
    if (g && !(paaVaeg && v)) for (const r of w) ops.push({ op: "gulv", rum: r, materiale: g });
    if (v && (paaVaeg || !g)) for (const r of w) ops.push({ op: "vaeg", rum: r, materiale: v });
  }
  if (vilIndret) for (const r of rum.length ? rum : ["*"]) ops.push({ op: "indret", ...(r === "*" ? {} : { rum: r }), ...(stil ? { stil } : {}), plus: true });
  return ops;
}

// ---------------- Plantegning: gulve i rigtigt mål + fri plads ----------------
const hex = (n) => "#" + n.toString(16).padStart(6, "0");
const mix = (a, b, f) => { const c = (i) => Math.round(((a >> i) & 255) * (1 - f) + ((b >> i) & 255) * f); return (c(16) << 16) | (c(8) << 8) | c(0); };
/** SVG-mønster for et gulv i mm (1 enhed = 1 mm). px = mm pr. skærmpixel; er mønsteret for fint til at ses, tegnes kun farven. */
export function floorPattern(id, s, px = 10) {
  const line = mix(s.farve, 0x000000, 0.42), sw = Math.max(px * 0.55, 3), fine = (s.b || 0) / px < 3.2;
  const st = `fill="none" stroke="${hex(s.fuge || line)}" stroke-width="${sw}" stroke-opacity=".55"`;
  if (!s.b || fine) return `<pattern id="${id}" width="1000" height="1000" patternUnits="userSpaceOnUse"><rect width="1000" height="1000" fill="${hex(s.farve)}"/>${s.art === "terrazzo" && !fine ? [[150, 200], [520, 120], [820, 420], [300, 620], [640, 780], [90, 880], [900, 880]].map(([x, y], i) => `<circle cx="${x}" cy="${y}" r="${22 + (i % 3) * 9}" fill="${hex(mix(s.farve, i % 2 ? 0x6b5a4a : 0x2e2e2e, 0.45))}"/>`).join("") : ""}</pattern>`;
  if (s.art === "planke") { const W = s.l, H = s.b * 2; return `<pattern id="${id}" width="${W}" height="${H}" patternUnits="userSpaceOnUse"><rect width="${W}" height="${H}" fill="${hex(s.farve)}"/><rect y="${s.b}" width="${W}" height="${s.b}" fill="${hex(mix(s.farve, 0x000000, 0.05))}"/><path d="M0 0H${W}M0 ${s.b}H${W}M${W * 0.3} 0V${s.b}M${W * 0.8} ${s.b}V${H}" ${st}/></pattern>`; }
  if (s.art === "sildeben") {
    const L = Math.round(s.l / s.b), P = 2 * L, u = s.b, parts = [];
    for (let y = -L; y < P + L; y++) for (let x = -L; x < P + L; x++) { const tt = (((x - y) % P) + P) % P; if (tt === 0) parts.push(`<rect x="${x * u}" y="${y * u}" width="${L * u}" height="${u}"/>`); else if (tt === P - 1) parts.push(`<rect x="${x * u}" y="${y * u}" width="${u}" height="${L * u}" fill="${hex(mix(s.farve, 0x000000, 0.07))}"/>`); }
    return `<pattern id="${id}" width="${P * u}" height="${P * u}" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><g fill="${hex(s.farve)}" stroke="${hex(line)}" stroke-width="${sw}" stroke-opacity=".55">${parts.join("")}</g></pattern>`;
  }
  if (s.art === "tern") return `<pattern id="${id}" width="${s.b * 2}" height="${s.b * 2}" patternUnits="userSpaceOnUse"><rect width="${s.b * 2}" height="${s.b * 2}" fill="${hex(s.farve)}"/><rect width="${s.b}" height="${s.b}" fill="${hex(s.farve2)}"/><rect x="${s.b}" y="${s.b}" width="${s.b}" height="${s.b}" fill="${hex(s.farve2)}"/></pattern>`;
  const W = s.l, H = s.forbandt ? s.b * 2 : s.b;   // klinker
  return `<pattern id="${id}" width="${W}" height="${H}" patternUnits="userSpaceOnUse"><rect width="${W}" height="${H}" fill="${hex(s.farve)}"/><path d="M0 0H${W}M0 0V${s.b}${s.forbandt ? `M0 ${s.b}H${W}M${W / 2} ${s.b}V${H}` : ""}" ${st}/></pattern>`;
}
/** Rumflader med gulvmønster til plantegningen (y vendt som i editoren). Returnerer { defs, rects }. */
export function floorsSVG(m, rooms, { px = 10, cls = "pe-floor", uid = "gf" } = {}) {
  const used = new Map(), rects = [];
  for (const r of rooms) {
    const f = finishOf(m, r.name); if (!used.has(f.gulv)) used.set(f.gulv, floorPattern(`${uid}-${f.gulv}`, f.G, px));
    if (r.poly) { rects.push(`<polygon class="${cls}" data-gulv="${f.gulv}" points="${forskyd(r.poly, 40).map((p) => `${p[0].toFixed(0)},${(-p[1]).toFixed(0)}`).join(" ")}" fill="url(#${uid}-${f.gulv})"/>`); continue; }
    for (const q of r.rects?.length ? r.rects : [{ x0: r.bbox.x0 - 25, y0: r.bbox.y0 - 25, x1: r.bbox.x1 + 25, y1: r.bbox.y1 + 25 }])
      rects.push(`<rect class="${cls}" data-gulv="${f.gulv}" x="${q.x0 - 40}" y="${-(q.y1 + 40)}" width="${q.x1 - q.x0 + 80}" height="${q.y1 - q.y0 + 80}" fill="url(#${uid}-${f.gulv})"/>`);
  }
  return { defs: `<defs>${[...used.values()].join("")}</defs>`, rects: rects.join("") };
}
/** Mållinjer dér, hvor der er smalt eller trangt (y vendt). px = mm pr. skærmpixel. */
export function clearanceSVG(cl, { px = 10, alle = false } = {}) {
  const fs = 11 * px, show = cl.filter((c) => alle || c.status !== "ok");
  return show.map((c) => {
    const col = c.status === "trang" ? "#ff5d5d" : c.status === "smal" ? "#ffb020" : "#3ecf8e", mx = (c.a[0] + c.b[0]) / 2, my = -(c.a[1] + c.b[1]) / 2, v = c.side === "n" || c.side === "s", t = cm(c.mm), tw = t.length * fs * 0.6 + fs * 0.7;
    return `<g class="pe-fit ${c.status}"><line x1="${c.a[0]}" y1="${-c.a[1]}" x2="${c.b[0]}" y2="${-c.b[1]}" stroke="${col}" stroke-width="${1.6 * px}" stroke-dasharray="${4 * px} ${3 * px}"/>${[c.a, c.b].map((p) => `<line x1="${p[0] - (v ? 5 * px : 0)}" y1="${-p[1] - (v ? 0 : 5 * px)}" x2="${p[0] + (v ? 5 * px : 0)}" y2="${-p[1] + (v ? 0 : 5 * px)}" stroke="${col}" stroke-width="${1.6 * px}"/>`).join("")}<rect x="${mx - tw / 2}" y="${my - fs * 0.75}" width="${tw}" height="${fs * 1.5}" rx="${fs * 0.4}" fill="#0e1116" fill-opacity=".88"/><text x="${mx}" y="${my + fs * 0.36}" font-size="${fs}" font-weight="700" text-anchor="middle" fill="${col}">${t}</text></g>`;
  }).join("");
}

/** Kort tekst til AI'en og til oplæsning: stil, gulve og hvor der er trangt. */
export function describeFinish(m, rooms = roomsOf(m)) {
  if (!rooms.length) return "";
  const fit = roomFit(m, rooms);
  return `Indretning (stil: ${STILE[stilOf(m)].navn}): ` + rooms.map((r) => { const f = finishOf(m, r.name), q = fit[r.name]; return `${r.name}: gulv ${lc(f.G.navn)}, væg ${lc(f.V.navn)}${q && q.status !== "ok" && q.status !== "tom" ? `, ${lc(q.tekst)}` : ""}`; }).join("; ") + ".";
}
/** Vægfladerne i et rum med skrå vægge. Lige vægge gives som altid (side n/s/e/w); skrå gives som { side: "skraa", p, u, n, a, b, z0, z1 } – punkt, retning og normal ind i rummet. */
function polySkins(m, P, H) {
  const out = [], n = P.length;
  for (let i = 0; i < n; i++) {
    const A = P[i], B = P[(i + 1) % n], l = Math.hypot(B[0] - A[0], B[1] - A[1]); if (l < 150) continue; const u = [(B[0] - A[0]) / l, (B[1] - A[1]) / l], ind = [-u[1], u[0]], huller = [];
    for (const w of m.walls || []) { const L = Math.hypot(w.x2 - w.x1, w.y2 - w.y1); if (L < 1) continue; const v = [(w.x2 - w.x1) / L, (w.y2 - w.y1) / L], t = (w.thickness || (w.type === "int" ? 108 : 300)) / 2; if (Math.abs(u[0] * v[1] - u[1] * v[0]) > 0.02) continue; const d = (w.x1 - A[0]) * ind[0] + (w.y1 - A[1]) * ind[1]; if (d > 20 || d < -t - 40) continue; for (const o of w.openings || []) { const s = (w.x1 + v[0] * o.pos - A[0]) * u[0] + (w.y1 + v[1] * o.pos - A[1]) * u[1], z0 = o.type === "door" ? 0 : (o.sill ?? 900); if (s + o.width / 2 > 0 && s - o.width / 2 < l) huller.push({ a: s - o.width / 2, b: s + o.width / 2, z0, z1: Math.min(H, z0 + (o.height || (o.type === "door" ? 2100 : 1200))) }); } }
    const lige = Math.abs(u[0]) > 0.9999 || Math.abs(u[1]) > 0.9999, add = (a, b, z0, z1) => { if (b - a < 20 || z1 - z0 < 20) return; if (!lige) return out.push({ side: "skraa", p: [A[0] + ind[0] * 6, A[1] + ind[1] * 6], u, n: ind, a, b, z0, z1 }); const v = Math.abs(u[1]) > 0.5, k = v ? 1 : 0, s = Math.sign(u[k]), e = [A[k] + s * a, A[k] + s * b]; out.push({ side: v ? (ind[0] < 0 ? "e" : "w") : ind[1] < 0 ? "n" : "s", fast: A[1 - k] + ind[1 - k] * 6, a: Math.min(...e), b: Math.max(...e), z0, z1 }); };
    let cur = 0; for (const h of huller.sort((p, q) => p.a - q.a)) { const a = Math.max(cur, h.a), b = Math.min(l, h.b); if (b <= a) continue; add(cur, a, 0, H); add(a, b, 0, h.z0); add(a, b, h.z1, H); cur = b; } add(cur, l, 0, H);
  }
  return out;
}
