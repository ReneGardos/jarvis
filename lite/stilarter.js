// Flere stilarter og de overflader, de bygger på. Kun data (ingen imports), så finishes.js, lofte.js og indret-auto.js kan flette det ind i deres egne lister.
// Rum: bo = ophold og soverum, vaad = bad, brygg = bryggers, gang, ude, tek = teknik. pal = møblernes farver i 3D og på fotobilleder.

export const MERE_GULVE = {
  valnoed:    { navn: "Valnøddeplanker", art: "planke", b: 185, l: 2200, farve: 0x7d5839, ord: /valnødde?(?:planker|gulv)|valnød på gulv/ },
  eg_graa:    { navn: "Grå eg, vejrbidt", art: "planke", b: 185, l: 2200, farve: 0xb3a895, ord: /grå (?:eg|trægulv|planker)|vejrbidt/ },
  fyrgulv:    { navn: "Fyrreplanker, sæbebehandlet", art: "planke", b: 210, l: 4200, farve: 0xe8d3aa, ord: /fyrre?(?:gulv|planker på gulv)|sæbebehandlet/ },
  sildeben_moerk: { navn: "Sildeben, røget eg", art: "sildeben", b: 90, l: 540, farve: 0x7a5a3c, ord: /mørkt? sildeben|røget sildeben/ },
  sildeben_lys: { navn: "Sildeben, lys eg", art: "sildeben", b: 90, l: 540, farve: 0xdfc9a3, ord: /lyst? sildeben/ },
  klinke_tegl:{ navn: "Teglklinker 20 × 20", art: "klinke", b: 200, l: 200, farve: 0xb8724f, fuge: 0xcdb8a2, ord: /teglklinker|terrakotta ?klinker|røde klinker/ },
  marmor:     { navn: "Marmor 60 × 60, lys", art: "klinke", b: 600, l: 600, farve: 0xeceae5, fuge: 0xcfccc6, ord: /marmor(?:gulv| på gulv)?/ },
  tern_groen: { navn: "Tern 20 × 20, grøn/hvid", art: "tern", b: 200, l: 200, farve: 0xf1efe9, farve2: 0x5f7f6a, fuge: 0x9aa39b, ord: /grønne? tern|grøn.?hvid/ },
  skifer:     { navn: "Skifer 30 × 60, mørk", art: "klinke", b: 300, l: 600, farve: 0x4b5055, fuge: 0x33373b, forbandt: true, ord: /skifer/ },
};
export const MERE_VAEGGE = {
  tegl:      { navn: "Røde mursten", art: "flise", b: 240, h: 67, farve: 0xa5573f, fuge: 0xc9bfb2, forbandt: true, ord: /murstensvæg|røde mursten|rå mursten|teglvæg/ },
  tegl_hvid: { navn: "Hvidmalede mursten", art: "flise", b: 240, h: 67, farve: 0xefede8, fuge: 0xd8d4cc, forbandt: true, ord: /hvide mursten|hvidmalede? mursten/ },
  salvie:    { navn: "Salviegrøn", art: "maling", farve: 0xb4bfa9, ord: /salvie/ },
  skov:      { navn: "Mørkegrøn", art: "maling", farve: 0x3f5547, ord: /mørkegrøn|flaskegrønne? vægge|skovgrøn/ },
  marine:    { navn: "Marineblå", art: "maling", farve: 0x2f425a, ord: /marine(?:blå)?/ },
  okker:     { navn: "Okker", art: "maling", farve: 0xcfa257, ord: /okker|sennepsgul|gule? vægge/ },
  blomme:    { navn: "Blomme", art: "maling", farve: 0x6d4453, ord: /blomme|aubergine|bordeaux|vinrød/ },
  moka:      { navn: "Mokka", art: "maling", farve: 0x9a8270, ord: /mokka|mocca|lysebrun/ },
  himmel:    { navn: "Himmelblå", art: "maling", farve: 0xbfd3de, ord: /himmelblå|lyseblå/ },
  kalk:      { navn: "Kalkpuds, råhvid", art: "maling", farve: 0xe7dfd0, ord: /kalk(?:puds|maling|væg)?|lerpuds/ },
  sort:      { navn: "Dyb sort", art: "maling", farve: 0x26282b, ord: /sorte? vægge|mal .*sort/ },
  flise_blaa:{ navn: "Fliser 10 × 10, dybblå", art: "flise", b: 100, h: 100, farve: 0x35587a, fuge: 0xd8d8d2, blank: true, ord: /blå fliser/ },
  flise_rosa:{ navn: "Fliser 10 × 10, rosa", art: "flise", b: 100, h: 100, farve: 0xdcb3a8, fuge: 0xf0ebe6, blank: true, ord: /rosa fliser|lyserøde fliser/ },
  flise_sort:{ navn: "Fliser 10 × 20, sorte", art: "flise", b: 200, h: 100, farve: 0x2b2e32, fuge: 0x4b4f54, forbandt: true, blank: true, ord: /sorte fliser/ },
  flise_marmor: { navn: "Fliser 60 × 120, marmor", art: "flise", b: 600, h: 1200, farve: 0xedebe6, fuge: 0xd2cfc9, blank: true, ord: /marmorfliser|marmor på væg/ },
  panel_valnoed: { navn: "Valnøddelameller", art: "lamel", b: 40, farve: 0x6b4a32, ord: /valnøddelameller|lameller i valnød|mørke lameller/ },
  panel_hvid:{ navn: "Hvide paneler", art: "lamel", b: 120, farve: 0xf1efe9, ord: /hvide paneler|brystpanel|panelvæg/ },
};
export const MERE_LOFTE = {
  lameller_valnoed: { navn: "Valnøddelameller på filt", art: "lamel", b: 40, l: 2400, farve: 0x6b4a32, fald: 45, akustik: 2, ord: /valnødde?(?:lamel)?loft|valnøddelameller (?:i|på) loftet/ },
  sort_loft:  { navn: "Mørkt loft, koksgråt", art: "plan", farve: 0x3a3d41, fald: 0, akustik: 0, ord: /sort loft|mørkt loft|koksgråt loft/ },
  bjaelker_moerk: { navn: "Mørke bjælker, hvidt loft", art: "bjaelker", b: 950, l: 0, farve: 0xf1ede4, farve2: 0x5c4330, fald: 0, akustik: 0, ord: /mørke bjælker/ },
};

const G = (bo, vaad = "klinke_sand", x = {}) => ({ bo, vaad, brygg: vaad, gang: bo, ude: "klinke_sand", tek: "beton", ...x }), V = (bo, vaad = "flise_hvid", x = {}) => ({ bo, vaad, brygg: bo, gang: bo, ude: "varmhvid", tek: "hvid", ...x });
const P = (trae, stof, stof2, front, plade, metal, tekstil, taeppe) => ({ trae, stof, stof2, front, plade, metal, tekstil, taeppe });
export const MERE_STILE = {
  industri:   { navn: "Rå industri", tekst: "Røde mursten, poleret beton, sort stål og cognacfarvet læder.", gulv: G("beton", "klinke_sort"), vaeg: V("tegl", "flise_sort", { gang: "graa", brygg: "graa" }), loft: { bo: "sort_loft" }, pal: P(0x8a6440, 0x9a5b32, 0xb0744a, 0x2a2d31, 0x3b3e42, 0x1a1c1e, 0xcfcac0, 0x77736b) },
  newyork:    { navn: "New Yorker-lejlighed", tekst: "Mørkt sildeben, hvide mursten, marineblå velour og messing.", gulv: G("sildeben_moerk", "tern"), vaeg: V("tegl_hvid", "flise_hvid", { gang: "varmhvid" }), pal: P(0x6b4a32, 0x2c3a55, 0x42527a, 0x33475b, 0xe8e6e1, 0xb8934a, 0xefeae0, 0xb9ad9a) },
  land:       { navn: "Landkøkken", tekst: "Fyrreplanker, salviegrønne fronter, hvide paneler og linned.", gulv: G("fyrgulv", "tern_groen"), vaeg: V("varmhvid", "panel_hvid"), loft: { bo: "bjaelker" }, pal: P(0xd9b985, 0xc7bba0, 0xd8cfba, 0xb4bfa9, 0xb98f62, 0x8d7a52, 0xf2ecdf, 0xd6c8ac) },
  middelhav:  { navn: "Middelhav", tekst: "Kalkpuds, teglklinker, oliven og dybblå fliser. Køligt og solrigt.", gulv: G("klinke_tegl", "klinke_tegl"), vaeg: V("kalk", "flise_blaa"), loft: { bo: "bjaelker_moerk" }, pal: P(0x9c6f45, 0xe3d9c5, 0xefe7d8, 0xf0ece2, 0xb8724f, 0x3a3a38, 0xf4eee0, 0xc58a5f) },
  boho:       { navn: "Boheme", tekst: "Terrakotta, rust og okker, rattan, planter og mange tæpper.", gulv: G("eg", "klinke_tegl"), vaeg: V("varmhvid", "flise_rosa", { gang: "terrakotta" }), pal: P(0xb98f62, 0xa65a3a, 0xc07a55, 0xd9cbb3, 0xb98f62, 0x9a8f7c, 0xf0e3cb, 0xb9683f) },
  minimal:    { navn: "Minimalistisk", tekst: "Hvidt på hvidt, lys beton og skjult opbevaring. Næsten ingen ting fremme.", gulv: G("beton", "mikro"), vaeg: V("hvid", "mikrocement"), pal: P(0xe2d6c2, 0xe6e4df, 0xf0eeea, 0xf6f5f2, 0xf1f1ee, 0xc3c8cc, 0xf6f4ef, 0xdeddd8) },
  artdeco:    { navn: "Art deco", tekst: "Mørkegrønne vægge, flaskegrøn velour, marmor, valnød og messing.", gulv: G("sildeben_moerk", "marmor"), vaeg: V("skov", "flise_marmor", { brygg: "varmhvid", gang: "varmhvid" }), pal: P(0x5c3f2a, 0x1f4a3d, 0x2f6352, 0x26282b, 0xf0eeea, 0xb8934a, 0xe9dfc8, 0x2f3b36) },
  herregaard: { navn: "Engelsk herregård", tekst: "Marineblå, vinrødt læder, paneler og varmt mahognitræ.", gulv: G("sildeben", "tern"), vaeg: V("marine", "panel_hvid", { brygg: "varmhvid", gang: "varmhvid" }), pal: P(0x6e3f2a, 0x6b2b35, 0x874450, 0x33475b, 0x5c3f2a, 0xa8874a, 0xefe6d2, 0x7b2f35) },
  wabi:       { navn: "Wabi-sabi", tekst: "Kalkpuds, vejrbidt eg, hør og rå keramik. Stille og uperfekt.", gulv: G("eg_graa", "mikro"), vaeg: V("kalk", "mikrocement"), pal: P(0x9d8a70, 0xcbbfa9, 0xd9cfbc, 0xb5a78f, 0x8d8574, 0x4a453d, 0xe9e0cf, 0xb9ac95) },
  hytte:      { navn: "Alpehytte", tekst: "Fyr overalt, skifer i badet, uld, skind og ild i pejsen.", gulv: G("fyrgulv", "skifer"), vaeg: V("varmhvid", "flise60"), loft: { bo: "fyr", gang: "fyr" }, pal: P(0xc9955c, 0x6b6259, 0x857b70, 0xc9955c, 0x4b5055, 0x2b2a27, 0xefe5d2, 0xa03f34) },
  farver:     { navn: "Farveglad", tekst: "Hvide vægge, lyst gulv og møbler i koral, sennep og blå.", gulv: G("ask", "terrazzo"), vaeg: V("hvid", "flise_rosa", { gang: "okker" }), pal: P(0xe0c79d, 0xd66b52, 0x2f6f9a, 0xcfa257, 0xf1f1ee, 0x2f6f9a, 0xfaf5ea, 0xe5b44c) },
  hotel:      { navn: "Roligt hotel", tekst: "Mokka, kashmir og valnød, marmor i badet og bløde lamper.", gulv: G("eg_roeget", "marmor"), vaeg: V("moka", "flise_marmor", { brygg: "varmhvid", gang: "varmhvid" }), loft: { bo: "lameller_valnoed" }, pal: P(0x6b4a32, 0xcbb9a3, 0xdccdb9, 0xb8a692, 0xeceae5, 0xa8874a, 0xf2ebdf, 0xbba88f) },
  skovhus:    { navn: "Skovhus", tekst: "Mørkegrønt, røget eg og bregner. Som at bo midt i skoven.", gulv: G("eg_roeget", "skifer"), vaeg: V("salvie", "flise_groen"), loft: { bo: "trold_natur" }, pal: P(0x7a5a3c, 0x3f5547, 0x57705f, 0x3f5547, 0x3b3e42, 0x23262a, 0xe5dfcf, 0x8a8a6a) },
  pastel:     { navn: "Blød pastel", tekst: "Støvet rosa, himmelblå og lyst sildeben. Venligt og let.", gulv: G("sildeben_lys", "terrazzo"), vaeg: V("rosa", "flise_rosa", { brygg: "himmel", gang: "varmhvid" }), pal: P(0xe0c79d, 0xb98a86, 0xcfa6a1, 0xbfd3de, 0xf1f1ee, 0xb8934a, 0xfaf3ec, 0xe6cfc6) },
};
for (const s of Object.values(MERE_STILE)) for (const k of ["vaad", "brygg"]) if (s.gulv[k] === "mikro") s.gulv[k] = "beton";

/** Hvad Jarvis vælger af køkkenfront, træ og betræk i hver stil. lampe = gulvlampens type, loft = loftlampens, billeder = kunst over sofa og seng. */
export const MERE_UDTRYK = {
  industri: { koek: "sort", rest: "roeget", stof: 12, lampe: 1, loft: 3 }, newyork: { koek: "blaa", rest: "valnoed", stof: 7, lampe: 0, loft: 0 }, land: { koek: "salvie", rest: "lyseg", stof: 16, lampe: 1, loft: 2 }, middelhav: { koek: "hvid", rest: "eg", stof: 17, lampe: 2, loft: 1 },
  boho: { koek: "sand", rest: "teak", stof: 8, lampe: 2, loft: 2 }, minimal: { koek: "hvid", rest: "lyseg", stof: 4, lampe: 0, loft: 3, billeder: false }, artdeco: { koek: "sort", rest: "valnoed", stof: 19, lampe: 0, loft: 0 }, herregaard: { koek: "blaa", rest: "mahogni", stof: 11, lampe: 1, loft: 0 },
  wabi: { koek: "sand", rest: "roeget", stof: 16, lampe: 2, loft: 1, billeder: false }, hytte: { koek: "fyr", rest: "fyr", stof: 26, lampe: 1, loft: 2 }, farver: { koek: "okker", rest: "lyseg", stof: 24, lampe: 0, loft: 1 }, hotel: { koek: "kashmir", rest: "valnoed", stof: 25, lampe: 1, loft: 0 },
  skovhus: { koek: "skov", rest: "roeget", stof: 5, lampe: 1, loft: 1 }, pastel: { koek: "lyseblaa", rest: "lyseg", stof: 10, lampe: 2, loft: 1 },
};
/** Grupper til at finde en stil hurtigt. */
export const STILGRUPPER = {
  nordisk: ["Nordisk", ["dansk", "lys", "trae", "kyst", "retro", "japandi", "skovhus"]], lyst: ["Lyst", ["lys", "kyst", "minimal", "farver", "pastel", "land", "dansk", "middelhav"]], moerkt: ["Mørkt", ["moerk", "industri", "artdeco", "herregaard", "hotel", "newyork"]],
  roligt: ["Roligt", ["japandi", "wabi", "minimal", "hotel", "trae", "skovhus"]], farver: ["Farver", ["farver", "boho", "pastel", "middelhav", "retro", "artdeco"]], klassisk: ["Klassisk", ["klassisk", "herregaard", "artdeco", "land", "newyork"]], raat: ["Råt og varmt", ["industri", "hytte", "wabi", "middelhav", "boho", "trae"]],
};
const ORD = [["industri", /industri(?:el|elt|elle)?|fabriksstil|loftslejlighed/], ["newyork", /new ?york(?:er)?/], ["land", /landkøkken|landstil|landlig|fransk land/], ["middelhav", /middelhav|italiensk|spansk stil|græsk stil|toscansk/], ["boho", /boheme|boho/], ["minimal", /minimal/], ["artdeco", /art ?deco/], ["herregaard", /herregård|engelsk/], ["wabi", /wabi/], ["hytte", /alpehytte|hyttestil|bjælkehytte|skihytte/], ["farver", /farveglad|farverig/], ["hotel", /hotel/], ["skovhus", /skovhus/], ["pastel", /pastel/]];
export const stilOrd = (t) => ORD.find(([, r]) => r.test(String(t || "").toLowerCase()))?.[0] || null;
