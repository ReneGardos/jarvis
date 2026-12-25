// Bibliotek med færdige ting til Lærredet: "tegn en rød bil til venstre" tegnes med det samme og pænt – uden AI.
// Hver ting har en standardstørrelse (w × h på lærredet) og dele i 0–100-koordinater inde i tingen (se sketch.js).
// "main" er de dele, der skifter farve, når René siger en farve ("en rød bil", "gør huset blåt"). Rene funktioner.
import { W, H, applyOps, findObject, objName, resolve, bounds } from "./sketch.js";

const R = (id, x, y, w, h, fill, o = {}) => ({ id, kind: "rect", x, y, w, h, fill, ...o });
const C = (id, cx, cy, r, fill, o = {}) => ({ id, kind: "circle", cx, cy, r, fill, ...o });
const E = (id, cx, cy, rx, ry, fill, o = {}) => ({ id, kind: "ellipse", cx, cy, rx, ry, fill, ...o });
const P = (id, points, fill, o = {}) => ({ id, kind: "polygon", points, fill, ...o });
const L = (id, points, stroke, width = 2, o = {}) => ({ id, kind: "line", points, stroke, width, fill: "none", ...o });
const ring = (n, cx, cy, ro, ri, sx = 1, sy = 1, rot = -90) => Array.from({ length: n * 2 }, (_, i) => {
  const a = ((rot + (180 * i) / n) * Math.PI) / 180, r = i % 2 ? ri : ro; return [cx + r * Math.cos(a) * sx, cy + r * Math.sin(a) * sy];
});
const heart = () => Array.from({ length: 40 }, (_, i) => {
  const t = (2 * Math.PI * i) / 40, x = 16 * Math.sin(t) ** 3, y = 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t);
  return [50 + x * 2.9, 42 - y * 3.1];
});

const V = (id, points, fill, o = {}) => P(id, points, fill, { smooth: true, ...o });                       // blød form
const SK = (id, points, a = 0.14) => V(id, points, "#000000", { opacity: a }), LY = (id, points, a = 0.28) => V(id, points, "#ffffff", { opacity: a });   // skygge og lys
/** Tingene. words: de ord, René kan bruge (ubestemt og bestemt form). */
export const LIB = {
  raket: { words: ["raket", "raketten", "rumraket"], size: [200, 520], main: ["krop"], parts: [
    P("flamme", [[38, 80], [50, 100], [62, 80]], "#ff9800"), P("flamme_inde", [[44, 80], [50, 93], [56, 80]], "#ffeb3b"),
    P("finne1", [[30, 58], [8, 86], [30, 80]], "#e53935"), P("finne2", [[70, 58], [92, 86], [70, 80]], "#e53935"),
    R("krop", 30, 20, 40, 62, "#eceff1", { r: 8 }), P("spids", [[30, 21], [50, 0], [70, 21]], "#e53935"),
    C("vindue", 50, 36, 11, "#4fc3f7", { stroke: "#263238", width: 1.5 }), R("stribe", 30, 60, 40, 4, "#e53935"),
    SK("skygge", [[58, 23], [69, 25], [69, 80], [57, 80], [62, 50]], 0.13), LY("lys", [[33, 26], [38, 24], [37, 56], [33, 57]], 0.5), LY("spidslys", [[37, 18], [48, 5], [46, 12], [41, 19]], 0.35),
    R("samling", 30, 26, 40, 1, "#90a4ae"), R("samling2", 30, 74, 40, 1.4, "#90a4ae"), C("glas", 46, 34.6, 3.4, "#e1f5fe"), C("vindue2", 50, 50, 6, "#4fc3f7", { stroke: "#263238", width: 1.2 }), ...[34, 42, 50, 58, 66].map((x, i) => C(`nitte${i + 1}`, x, 77.6, 0.9, "#78909c")),
    P("finne3", [[47, 62], [53, 62], [53, 86], [50, 90], [47, 86]], "#c62828"), R("dyse", 38, 80.4, 24, 2.6, "#546e7a")] },
  hus: { words: ["hus", "huset"], size: [300, 280], main: ["mur"], parts: [
    R("skorsten", 68, 6, 10, 26, "#5d4037"), R("mur", 10, 42, 80, 58, "#f4a261"), P("tag", [[0, 44], [50, 2], [100, 44]], "#8d2c2c"),
    R("dør", 42, 66, 16, 34, "#6d4c41", { r: 2 }), C("dørhåndtag", 55, 84, 1.3, "#ffd54f"),
    R("vindue1", 17, 54, 18, 16, "#bbdefb", { stroke: "#ffffff", width: 1 }), R("vindue2", 65, 54, 18, 16, "#bbdefb", { stroke: "#ffffff", width: 1 }),
    R("skorstenstop", 66, 5, 14, 3.4, "#4e342e"), P("tagskygge", [[10, 44], [90, 44], [90, 49], [10, 49]], "#000000", { opacity: 0.18 }), ...[[14, 34], [28, 22.4], [40, 12]].flatMap(([x, y], i) => [L(`tagsten${i + 1}`, [[x, y], [100 - x, y]], "#6d1f1f", 0.7)]),
    ...[17, 65].flatMap((x, i) => [L(`sprosse${i * 2 + 1}`, [[x + 9, 54], [x + 9, 70]], "#ffffff", 1), L(`sprosse${i * 2 + 2}`, [[x, 62], [x + 18, 62]], "#ffffff", 1), P(`genskin${i + 1}`, [[x + 1.5, 61], [x + 7, 55], [x + 8, 55], [x + 8, 57], [x + 3, 61]], "#ffffff", { opacity: 0.6 }), R(`karm${i + 1}`, x - 1.6, 70, 21.2, 2.6, "#ffffff"), R(`kasse${i + 1}`, x, 72.6, 18, 4, "#6d4c41"), ...[2, 6, 10, 14, 17].map((d, j) => C(`blomst${i * 5 + j + 1}`, x + d, 72.4, 1.7, ["#e53935", "#fdd835", "#ec407a"][j % 3]))]),
    R("dørrude", 45.4, 69.6, 9.2, 8, "#ffe0b2", { r: 1 }), L("dørfylding", [[45.4, 82], [54.6, 82], [54.6, 96], [45.4, 96], [45.4, 82]], "#4e342e", 0.7), R("trin", 39, 97.4, 22, 2.6, "#b0bec5"), C("gavlvindue", 50, 27, 4.6, "#bbdefb", { stroke: "#ffffff", width: 1 }), C("lampe", 38, 68, 1.5, "#fff176")] },
  træ: { words: ["træ", "træet"], size: [180, 300], main: ["krone1", "krone2", "krone3"], parts: [
    R("stamme", 42, 55, 16, 45, "#6d4c41"), C("krone2", 28, 42, 26, "#388e3c"), C("krone3", 72, 42, 26, "#388e3c"), C("krone1", 50, 30, 36, "#43a047"),
    V("lys", [[24, 22], [38, 10], [56, 9], [46, 16], [34, 24], [27, 32]], "#aed581", { opacity: 0.45 }), SK("skygge", [[14, 48], [36, 53], [60, 51], [88, 46], [80, 56], [50, 60], [20, 57]], 0.16), P("gren1", [[48, 62], [30, 46], [33, 45], [50, 57]], "#5d4037"), P("gren2", [[52, 60], [68, 44], [71, 45], [54, 64]], "#5d4037"),
    ...[[38, 26], [58, 20], [66, 34], [44, 42], [24, 40], [76, 44], [54, 36], [32, 50]].map(([x, y], i) => E(`løv${i + 1}`, x, y, 3.8, 2, i % 2 ? "#66bb6a" : "#2e7d32")), ...[[30, 34], [62, 44], [72, 28], [46, 18]].map(([x, y], i) => C(`æble${i + 1}`, x, y, 3, "#e53935")), L("bark1", [[47, 66], [46.4, 84]], "#4e342e", 1), L("bark2", [[53, 72], [53.6, 94]], "#4e342e", 1), V("rod", [[34, 100], [42, 93], [58, 93], [66, 100]], "#6d4c41")] },
  juletræ: { words: ["juletræ", "juletræet"], size: [220, 320], main: ["gren1", "gren2", "gren3"], parts: [
    R("stamme", 42, 86, 16, 14, "#6d4c41"), P("gren3", [[2, 88], [50, 44], [98, 88]], "#2e7d32"), P("gren2", [[12, 64], [50, 24], [88, 64]], "#388e3c"),
    P("gren1", [[22, 40], [50, 8], [78, 40]], "#43a047"), P("stjerne", ring(5, 50, 7, 11, 4.5, 1, 0.69), "#ffd54f"),
    C("kugle1", 35, 56, 4, "#e53935"), C("kugle2", 62, 72, 4, "#ffd54f"), C("kugle3", 48, 33, 3.5, "#42a5f5"), C("kugle4", 25, 80, 4, "#ffd54f"), C("kugle5", 74, 50, 3.5, "#e53935")] },
  sol: { spot: [0.85, 0.17], words: ["sol", "solen"], size: [200, 200], main: ["kerne"], parts: [
    ...Array.from({ length: 12 }, (_, i) => { const a = (i * 30 * Math.PI) / 180; return L(`stråle${i + 1}`, [[50 + 34 * Math.cos(a), 50 + 34 * Math.sin(a)], [50 + 48 * Math.cos(a), 50 + 48 * Math.sin(a)]], "#fbc02d", 3); }),
    C("kerne", 50, 50, 28, "#fdd835")] },
  måne: { spot: [0.85, 0.17], words: ["måne", "månen"], size: [160, 160], main: ["måne"], parts: [
    P("måne", Array.from({ length: 41 }, (_, i) => { const a = Math.PI / 2 + (Math.PI * i) / 40; return [50 + 45 * Math.cos(a), 50 + 45 * Math.sin(a)]; })
      .concat(Array.from({ length: 41 }, (_, i) => { const a = (3 * Math.PI) / 2 - (Math.PI * i) / 40; return [62 + 30 * Math.cos(a), 50 + 45 * Math.sin(a)]; })), "#fff59d")] },
  sky: { spot: [null, 0.17], words: ["sky", "skyen"], size: [260, 140], main: ["sky1", "sky2", "sky3", "bund"], parts: [
    C("sky1", 28, 60, 17, "#ffffff", { flat: true }), C("sky2", 52, 46, 24, "#ffffff", { flat: true }), C("sky3", 76, 62, 16, "#ffffff", { flat: true }), R("bund", 14, 60, 72, 30, "#ffffff", { r: 12, flat: true }), V("skygge", [[18, 76], [34, 82], [52, 78], [70, 83], [86, 74], [82, 88], [50, 91], [20, 89]], "#5b7fa6", { opacity: 0.16 })] },
  bil: { words: ["bil", "bilen"], size: [360, 170], main: ["krop", "kabine"], parts: [
    P("kabine", [[20, 42], [32, 8], [70, 8], [84, 42]], "#e53935"), R("krop", 0, 40, 100, 36, "#e53935", { r: 4 }),
    P("rude1", [[27, 40], [36, 14], [50, 14], [50, 40]], "#bbdefb"), P("rude2", [[54, 40], [54, 14], [67, 14], [77, 40]], "#bbdefb"),
    C("hjul1", 22, 76, 10, "#263238"), C("hjul2", 78, 76, 10, "#263238"), C("fælg1", 22, 76, 4, "#b0bec5"), C("fælg2", 78, 76, 4, "#b0bec5"),
    R("lygte", 95, 48, 5, 10, "#fff59d"), R("baglygte", 0, 48, 3, 10, "#ff8a80"),
    P("genskin1", [[30, 38], [38, 16], [42, 16], [34, 38]], "#ffffff", { opacity: 0.5 }), P("genskin2", [[57, 38], [57, 18], [60, 16], [61, 38]], "#ffffff", { opacity: 0.4 }), P("skygge", [[0, 64], [100, 64], [100, 72], [96, 76], [4, 76], [0, 72]], "#000000", { opacity: 0.2 }), R("lyslinje", 2, 45, 92, 1.6, "#ffffff", { opacity: 0.45 }), L("dør1", [[52, 41], [52, 73]], "#7f1d1d", 0.4), L("dør2", [[30, 41], [30, 60], [33, 72]], "#7f1d1d", 0.4), L("dør3", [[76, 41], [74, 60], [70, 72]], "#7f1d1d", 0.4), R("håndtag1", 44, 49, 5, 2, "#eceff1", { r: 1 }), R("håndtag2", 67, 49, 5, 2, "#eceff1", { r: 1 }), P("spejl", [[76, 42], [82, 34], [85, 36], [84, 42]], "#b71c1c"), R("kofanger1", 0, 66, 7, 7, "#90a4ae", { r: 2 }), R("kofanger2", 93, 66, 8, 7, "#90a4ae", { r: 2 }), C("nav1", 22, 76, 1.4, "#37474f"), C("nav2", 78, 76, 1.4, "#37474f")] },
  båd: { words: ["båd", "båden", "skib", "skibet", "sejlbåd", "sejlbåden"], size: [340, 240], main: ["skrog"], parts: [
    R("mast", 48, 4, 3, 60, "#5d4037"), P("sejl", [[52, 6], [52, 58], [90, 58]], "#fafafa"), P("sejl2", [[47, 14], [47, 58], [16, 58]], "#e3f2fd"),
    P("skrog", [[0, 62], [100, 62], [86, 90], [14, 90]], "#6d4c41"), P("flag", [[51, 4], [51, 0], [62, 2]], "#e53935"),
    L("bølge", [[0, 95], [12, 91], [25, 95], [37, 91], [50, 95], [62, 91], [75, 95], [87, 91], [100, 95]], "#4fc3f7", 2)] },
  fly: { spot: [null, 0.2], words: ["fly", "flyet", "flyvemaskine", "flyvemaskinen"], size: [420, 170], main: ["krop"], parts: [
    P("vinge_bag", [[42, 48], [58, 48], [46, 4], [38, 4]], "#90a4ae"), P("hale", [[6, 48], [2, 10], [16, 48]], "#e53935"),
    E("krop", 50, 52, 46, 14, "#eceff1"), P("vinge", [[40, 54], [60, 54], [48, 98], [38, 98]], "#b0bec5"),
    ...[60, 66, 72, 78].map((x, i) => C(`rude${i + 1}`, x, 47, 1.4, "#4fc3f7")), P("cockpit", [[86, 44], [95, 50], [86, 52]], "#4fc3f7")] },
  stjerne: { spot: [null, 0.17], words: ["stjerne", "stjernen"], size: [180, 180], main: ["stjerne"], parts: [P("stjerne", ring(5, 50, 53, 48, 20), "#ffd54f")] },
  hjerte: { words: ["hjerte", "hjertet"], size: [180, 170], main: ["hjerte"], parts: [P("hjerte", heart(), "#e53935")] },
  blomst: { words: ["blomst", "blomsten"], size: [130, 280], main: ["blad1", "blad2", "blad3", "blad4", "blad5", "blad6"], parts: [
    R("stilk", 47, 32, 6, 68, "#43a047"), E("løv", 40, 85, 9, 2, "#66bb6a"),
    ...Array.from({ length: 6 }, (_, i) => { const a = (i * 60 * Math.PI) / 180; return C(`blad${i + 1}`, 50 + 18 * Math.cos(a), 20 + 8.4 * Math.sin(a), 14, "#ec407a"); }),
    ...Array.from({ length: 6 }, (_, i) => { const a = (i * 60 * Math.PI) / 180; return L(`åre${i + 1}`, [[50 + 9 * Math.cos(a), 20 + 4.2 * Math.sin(a)], [50 + 25 * Math.cos(a), 20 + 11.6 * Math.sin(a)]], "#ad1457", 0.8); }), C("midte", 50, 20, 11, "#fdd835"), ...[[46, 18.6], [53, 18], [50, 21], [46, 22.2], [54, 22]].map(([x, y], i) => C(`frø${i + 1}`, x, y, 1.6, "#f57f17")), V("løv2", [[52, 56], [66, 47], [84, 48], [70, 56], [54, 60]], "#66bb6a"), V("løv3", [[48, 70], [34, 60], [14, 61], [30, 70], [46, 74]], "#66bb6a"), L("løvåre", [[52, 58], [78, 49]], "#2e7d32", 0.8)] },
  kat: { words: ["kat", "katten", "mis"], size: [220, 240], main: ["krop", "hoved", "øre1", "øre2", "hale"], parts: [
    L("hale", [[74, 88], [92, 84], [97, 66], [90, 50], [95, 42]], "#ff9800", 6, { smooth: true }), V("krop", [[50, 46], [66, 54], [76, 74], [78, 92], [66, 98], [34, 98], [22, 92], [24, 74], [34, 54]], "#ff9800"), V("mave", [[50, 56], [60, 68], [61, 86], [50, 92], [39, 86], [40, 68]], "#ffe0b2"), ...[60, 68, 76].flatMap((y, i) => [V(`stribe${i * 2 + 1}`, [[25 - i, y + 6], [34 - i, y + 3], [36 - i, y + 5], [26 - i, y + 10]], "#e65100"), V(`stribe${i * 2 + 2}`, [[75 + i, y + 6], [66 + i, y + 3], [64 + i, y + 5], [74 + i, y + 10]], "#e65100")]),
    P("øre1", [[28, 26], [30, 4], [44, 18]], "#ff9800"), P("øre2", [[72, 26], [70, 4], [56, 18]], "#ff9800"), P("inderøre1", [[32, 20], [32, 9], [40, 17]], "#f8bbd0"), P("inderøre2", [[68, 20], [68, 9], [60, 17]], "#f8bbd0"), V("hoved", [[50, 7], [66, 10], [77, 24], [76, 38], [66, 49], [50, 53], [34, 49], [24, 38], [23, 24], [34, 10]], "#ff9800"), V("pande1", [[48, 8], [52, 8], [51, 18], [49, 18]], "#e65100"), V("pande2", [[40, 9.6], [44, 8.6], [45, 16], [43, 16]], "#e65100"), V("pande3", [[56, 8.6], [60, 9.6], [57, 16], [55, 16]], "#e65100"), V("kind", [[50, 34], [60, 36], [62, 43], [55, 48], [50, 46], [45, 48], [38, 43], [40, 36]], "#fff3e0"),
    E("øjehvid1", 39, 27, 6.4, 5.8, "#ffffff"), E("øjehvid2", 61, 27, 6.4, 5.8, "#ffffff"), C("øje1", 39.6, 27, 4.6, "#43a047"), C("øje2", 60.4, 27, 4.6, "#43a047"), E("pupil1", 39.8, 27, 1.7, 3.4, "#1b1b1b"), E("pupil2", 60.2, 27, 1.7, 3.4, "#1b1b1b"), C("glimt1", 38, 25.2, 1.3, "#ffffff"), C("glimt2", 58.6, 25.2, 1.3, "#ffffff"), V("næse", [[46, 35], [54, 35], [50, 39]], "#f06292"), L("mund", [[43, 41], [47, 43.4], [50, 40.6], [53, 43.4], [57, 41]], "#5d4037", 0.8, { smooth: true }), V("pote1", [[33, 92], [46, 91], [48, 97], [40, 100], [31, 98]], "#fff3e0"), V("pote2", [[54, 91], [67, 92], [69, 98], [60, 100], [52, 97]], "#fff3e0"), L("knurhår3", [[26, 44], [42, 42]], "#3e2723", 0.6), L("knurhår4", [[74, 44], [58, 42]], "#3e2723", 0.6),
    L("knurhår1", [[30, 38], [44, 36]], "#3e2723", 0.6), L("knurhår2", [[70, 38], [56, 36]], "#3e2723", 0.6)] },
  hund: { words: ["hund", "hunden", "hundehvalp", "hvalp", "hvalpen"], size: [260, 220], main: ["krop", "hoved"], parts: [
    L("hale", [[82, 50], [91, 45], [95, 34], [92, 25]], "#a1694a", 5, { smooth: true }), V("benbag1", [[37, 64], [46, 64], [45, 94], [47, 98], [36, 98]], "#7b4c33"), V("benbag2", [[76, 60], [86, 62], [83, 82], [86, 98], [75, 98], [76, 82]], "#7b4c33"), R("ben1", 26, 66, 9, 32, "#a1694a", { r: 4 }), R("ben2", 66, 66, 9, 32, "#a1694a", { r: 4 }),
    V("krop", [[26, 44], [42, 42], [66, 41], [82, 45], [88, 56], [83, 70], [66, 73], [48, 74], [32, 74], [24, 62]], "#a1694a"), V("mave", [[32, 70], [50, 69], [66, 69], [62, 74], [48, 75.4], [35, 75]], "#e6c7a1"), V("plet", [[58, 42.4], [72, 42], [78, 50], [68, 57], [57, 53]], "#6d4230"), V("lår", [[64, 56], [76, 54], [82, 64], [77, 76], [67, 74]], "#a1694a"), SK("skygge", [[34, 66], [58, 67], [82, 62], [80, 71], [58, 74], [34, 74]], 0.12),
    V("hoved", [[12, 22], [22, 14], [34, 18], [40, 30], [37, 46], [27, 54], [16, 52], [9, 40]], "#a1694a"), V("snude", [[1, 38], [12, 35], [20, 40], [21, 50], [12, 54], [3, 51], [-1, 45]], "#e6c7a1"), V("næse", [[-2, 37], [4, 35.4], [7, 39], [3, 43], [-2, 41]], "#212121"), C("næselys", 1.4, 37.6, 0.8, "#ffffff"), L("mund", [[4, 43], [5, 48], [11, 50], [16, 48]], "#3e2723", 0.8, { smooth: true }), V("tunge", [[7, 49.4], [12, 49.6], [11.4, 56], [8, 55.6]], "#f06292"),
    C("øjehvid", 18, 30, 3.4, "#ffffff"), C("øje", 17.4, 30.4, 2.4, "#3e2723"), C("glimt", 16.6, 29.2, 0.9, "#ffffff"), L("bryn", [[14, 24], [18, 22.6], [22, 24]], "#6d4230", 1, { smooth: true }), V("øre", [[29, 18], [38, 20], [43, 34], [41, 49], [34, 52], [30, 40], [27, 28]], "#6d4230"),
    V("halsbånd", [[26, 53], [38, 45], [40, 50], [28, 58]], "#e53935"), C("tegn", 29, 60, 2.4, "#fdd835"), V("pote1", [[24, 94], [36, 93], [37, 99], [23, 99]], "#e6c7a1"), V("pote2", [[63, 94], [76, 93], [77, 99], [62, 99]], "#e6c7a1")] },
  fisk: { words: ["fisk", "fisken"], size: [260, 150], main: ["krop", "hale"], parts: [
    V("finne", [[28, 24], [42, 2], [56, 6], [66, 28], [50, 24]], "#0288d1"), V("finne2", [[40, 78], [50, 97], [60, 90], [62, 74]], "#0288d1"), V("hale", [[72, 50], [88, 24], [100, 8], [95, 50], [100, 92], [88, 76]], "#29b6f6"), ...[[84, 34, 96, 20], [82, 50, 93, 50], [84, 66, 96, 80]].map(([a, b, c, d], i) => L(`halestreg${i + 1}`, [[a, b], [c, d]], "#0277bd", 0.8)), V("krop", [[4, 50], [16, 28], [38, 17], [60, 24], [78, 46], [78, 54], [60, 76], [38, 83], [16, 72]], "#29b6f6"), V("bug", [[12, 62], [30, 70], [52, 68], [66, 62], [52, 78], [34, 81], [18, 73]], "#e1f5fe", { opacity: 0.7 }), ...[[42, 36], [52, 40], [62, 44], [44, 50], [54, 53], [64, 55], [46, 63], [55, 65]].map(([x, y], i) => L(`skæl${i + 1}`, [[x, y - 4], [x + 4, y], [x, y + 4]], "#0288d1", 0.8, { smooth: true })), LY("lys", [[22, 28], [38, 21], [56, 26], [38, 26]], 0.4), V("sidefinne", [[36, 56], [50, 60], [46, 70], [36, 64]], "#0288d1"), L("mund", [[5, 56], [10, 58], [14, 56]], "#01579b", 1.2, { smooth: true }), C("øje", 22, 42, 5, "#ffffff"), C("pupil", 21, 42, 2.8, "#212121"), C("glimt", 20, 40, 1, "#ffffff"),
    L("gælle", [[32, 32], [36, 50], [32, 68]], "#0277bd", 1)] },
  menneske: { words: ["menneske", "mennesket", "mand", "manden", "dame", "damen", "person", "personen", "pige", "pigen", "dreng", "drengen"], size: [140, 330],
    main: ["krop"], parts: [
    R("ben1", 32, 58, 14, 42, "#37474f", { r: 2 }), R("ben2", 54, 58, 14, 42, "#37474f", { r: 2 }),
    L("arm1", [[30, 25], [17, 36], [12, 49]], "#f1c27d", 7, { smooth: true }), L("arm2", [[70, 25], [83, 36], [88, 49]], "#f1c27d", 7, { smooth: true }), L("ærme1", [[32, 24], [21, 33]], "#1565c0", 9), L("ærme2", [[68, 24], [79, 33]], "#1565c0", 9), R("sko1", 27, 97, 21, 3.6, "#212121", { r: 3 }), R("sko2", 53, 97, 21, 3.6, "#212121", { r: 3 }),
    R("krop", 28, 20, 44, 40, "#1e88e5", { r: 6 }), R("bælte", 28, 57, 44, 2.4, "#263238"), R("spænde", 46, 56.8, 8, 2.8, "#fdd835"), P("krave", [[40, 20], [50, 25], [60, 20], [57, 19], [43, 19]], "#0d47a1"), L("lynlås", [[50, 25], [50, 57]], "#0d47a1", 0.6), R("hals", 43, 16, 14, 5, "#e0ac69"), C("øre1", 30, 11.6, 3.6, "#e0ac69"), C("øre2", 70, 11.6, 3.6, "#e0ac69"), C("hoved", 50, 11, 20, "#f1c27d"), V("hår", [[30, 9], [31, 3], [42, -1], [58, -1], [69, 3], [70, 9], [64, 5.4], [50, 6], [38, 4.6]], "#5d4037"), L("bryn1", [[39, 8.6], [46, 8.4]], "#4e342e", 1), L("bryn2", [[54, 8.4], [61, 8.6]], "#4e342e", 1), L("næse", [[50, 11], [51.6, 13.2], [49.6, 13.4]], "#c68642", 0.9),
    C("øje1", 43, 11, 2.2, "#212121"), C("øje2", 57, 11, 2.2, "#212121"), L("mund", [[44, 15], [50, 16.5], [56, 15]], "#8d4b3a", 1)] },
  snemand: { words: ["snemand", "snemanden"], size: [200, 320], main: ["bund", "mave", "hoved"], parts: [
    C("bund", 50, 78, 40, "#ffffff"), C("mave", 50, 46, 30, "#ffffff"), C("hoved", 50, 20, 21, "#ffffff"),
    R("hat", 32, 0, 36, 9, "#212121"), R("hatskygge", 24, 8, 52, 3, "#212121"),
    C("øje1", 43, 18, 2.5, "#212121"), C("øje2", 57, 18, 2.5, "#212121"), P("næse", [[50, 21], [50, 25], [70, 23]], "#ff7043"),
    C("knap1", 50, 42, 3, "#212121"), C("knap2", 50, 50, 3, "#212121"), R("halstørklæde", 30, 31, 40, 5, "#e53935", { r: 2 })] },
  bjerg: { words: ["bjerg", "bjerget", "bjerge"], size: [440, 280], main: ["bjerg1", "bjerg2"], parts: [
    P("bjerg2", [[40, 100], [72, 30], [100, 100]], "#78909c"), P("bjerg1", [[0, 100], [38, 4], [76, 100]], "#90a4ae"),
    P("sne", [[29, 26], [38, 4], [47, 26], [41, 22], [35, 28]], "#ffffff"), P("sne2", [[66, 44], [72, 30], [78, 44], [73, 41]], "#ffffff"), P("side1", [[38, 4], [76, 100], [48, 100], [44, 62], [50, 46]], "#000000", { opacity: 0.16 }), P("side2", [[72, 30], [100, 100], [82, 100], [76, 60]], "#000000", { opacity: 0.16 }), ...[6, 13, 20, 58, 66, 88].flatMap((x, i) => [P(`gran${i + 1}`, [[x - 2.6, 100], [x, 86], [x + 2.6, 100]], i % 2 ? "#2e7d32" : "#1b5e20")])] },
  regnbue: { spot: [0.5, 0.3], words: ["regnbue", "regnbuen"], size: [400, 220], main: [], parts: ["#e53935", "#fb8c00", "#fdd835", "#43a047", "#1e88e5", "#8e24aa"].map((c, i) =>
    P(`bue${i + 1}`, [...Array.from({ length: 25 }, (_, k) => { const a = Math.PI + (Math.PI * k) / 24, r = 48 - i * 5; return [50 + r * Math.cos(a), 98 + r * 1.8 * Math.sin(a)]; }),
      ...Array.from({ length: 25 }, (_, k) => { const a = 2 * Math.PI - (Math.PI * k) / 24, r = 43 - i * 5; return [50 + r * Math.cos(a), 98 + r * 1.8 * Math.sin(a)]; })], c)) },
  gave: { words: ["gave", "gaven", "pakke", "pakken", "julegave", "julegaven"], size: [180, 180], main: ["kasse", "låg"], parts: [
    R("kasse", 8, 34, 84, 66, "#e53935"), R("låg", 2, 22, 96, 16, "#c62828"), R("bånd", 44, 22, 12, 78, "#ffd54f"),
    E("sløjfe1", 38, 14, 12, 8, "#ffd54f"), E("sløjfe2", 62, 14, 12, 8, "#ffd54f")] },
  fugl: { spot: [null, 0.25], words: ["fugl", "fuglen"], size: [180, 130], main: ["krop", "hoved", "vinge"], parts: [
    V("hale", [[18, 52], [0, 30], [-2, 42], [4, 54], [2, 64], [18, 62]], "#1e88e5"), V("krop", [[12, 56], [26, 38], [50, 32], [68, 40], [74, 58], [62, 78], [42, 84], [22, 74]], "#42a5f5"), V("mave", [[36, 72], [54, 66], [70, 54], [66, 72], [50, 82], [40, 82]], "#ffe0b2"), V("hoved", [[62, 22], [74, 15], [86, 22], [90, 36], [84, 50], [70, 54], [60, 42]], "#42a5f5"), V("kind", [[76, 38], [86, 38], [84, 48], [74, 48]], "#ffffff", { opacity: 0.55 }), V("top", [[70, 17], [62, 6], [74, 11], [76, 4], [80, 16]], "#1e88e5"),
    P("næb", [[86, 34], [100, 40], [86, 44]], "#ffa000"), P("næb2", [[86, 41], [96, 42], [86, 46]], "#f57c00"), C("øjehvid", 78, 31, 3.8, "#ffffff"), C("øje", 79, 31.4, 2.5, "#212121"), C("glimt", 80, 29.8, 0.9, "#ffffff"), V("vinge", [[26, 50], [38, 34], [52, 38], [62, 54], [54, 68], [36, 70], [18, 72], [28, 62]], "#1e88e5"), ...[[34, 56, 50, 60], [30, 63, 46, 66], [38, 49, 54, 53]].map(([a, b, c, d], i) => L(`fjer${i + 1}`, [[a, b], [c, d]], "#0d47a1", 0.9)),
    L("ben1", [[38, 82], [36, 100]], "#ffa000", 1.5), L("ben2", [[50, 82], [50, 100]], "#ffa000", 1.5)] },
  sommerfugl: { spot: [null, 0.35], words: ["sommerfugl", "sommerfuglen"], size: [200, 160], main: ["vinge1", "vinge2", "vinge3", "vinge4"], parts: [
    E("vinge1", 30, 34, 26, 30, "#ab47bc"), E("vinge2", 70, 34, 26, 30, "#ab47bc"), E("vinge3", 33, 74, 18, 22, "#ce93d8"), E("vinge4", 67, 74, 18, 22, "#ce93d8"),
    C("prik1", 28, 32, 6, "#fdd835"), C("prik2", 72, 32, 6, "#fdd835"), E("krop", 50, 55, 4, 38, "#3e2723"),
    L("følehorn1", [[49, 18], [40, 2]], "#3e2723", 1), L("følehorn2", [[51, 18], [60, 2]], "#3e2723", 1)] },
  ballon: { spot: [null, 0.3], words: ["ballon", "ballonen"], size: [140, 300], main: ["ballon"], parts: [
    L("snor", [[50, 50], [45, 66], [55, 82], [50, 100]], "#eeeeee", 1.2), P("knude", [[45, 50], [55, 50], [50, 45]], "#e53935"),
    E("ballon", 50, 25, 42, 24, "#e53935"), E("glans", 34, 15, 7, 5, "#ffffff", { opacity: 0.6 })] },
  slot: { words: ["slot", "slottet", "borg", "borgen"], size: [420, 360], main: ["mur", "tårn1", "tårn2", "tårn3"], parts: [
    R("tårn1", 0, 22, 18, 78, "#bdbdbd"), R("tårn2", 82, 22, 18, 78, "#bdbdbd"), R("tårn3", 41, 6, 18, 40, "#bdbdbd"),
    R("mur", 14, 40, 72, 60, "#9e9e9e"),
    P("tag1", [[-2, 23], [9, 0], [20, 23]], "#1565c0"), P("tag2", [[80, 23], [91, 0], [102, 23]], "#1565c0"), P("tag3", [[39, 7], [50, -10], [61, 7]], "#1565c0"),
    ...[16, 26, 36, 46, 56, 66, 76].map((x, i) => R(`tind${i + 1}`, x, 34, 6, 7, "#9e9e9e")),
    P("port", [[40, 100], [40, 74], [50, 66], [60, 74], [60, 100]], "#5d4037"), R("vindue1", 5, 40, 8, 12, "#263238"), R("vindue2", 87, 40, 8, 12, "#263238"),
    P("flag", [[50, -10], [50, -22], [62, -16]], "#e53935"), ...[[20, 50], [30, 58], [64, 52], [72, 64], [24, 74], [68, 82], [30, 88], [74, 92], [18, 92]].map(([x, y], i) => R(`sten${i + 1}`, x, y, 6, 2.6, "#757575", { r: 0.6 })), ...[44, 48, 52, 56].map((x, i) => L(`gitter${i + 1}`, [[x, 73], [x, 100]], "#3e2723", 0.5)), R("vindue3", 46.4, 16, 7, 9, "#263238", { r: 3 }), P("skygge1", [[12, 24], [18, 24], [18, 100], [12, 100]], "#000000", { opacity: 0.14 }), P("skygge2", [[94, 24], [100, 24], [100, 100], [94, 100]], "#000000", { opacity: 0.14 })] },
  lastbil: { words: ["lastbil", "lastbilen"], size: [440, 200], main: ["lad", "førerhus"], parts: [
    R("lad", 0, 10, 68, 62, "#fb8c00", { r: 2 }), R("førerhus", 70, 30, 28, 42, "#e53935", { r: 3 }), R("rude", 78, 36, 16, 14, "#bbdefb"),
    R("kofanger", 70, 70, 30, 6, "#616161"), C("hjul1", 16, 78, 7.5, "#263238"), C("hjul2", 46, 78, 7.5, "#263238"), C("hjul3", 84, 78, 7.5, "#263238"),
    C("fælg1", 16, 78, 3, "#b0bec5"), C("fælg2", 46, 78, 3, "#b0bec5"), C("fælg3", 84, 78, 3, "#b0bec5"), R("lygte", 97, 56, 3, 8, "#fff59d")] },
  bus: { words: ["bus", "bussen"], size: [460, 200], main: ["krop"], parts: [
    R("krop", 0, 8, 100, 64, "#fdd835", { r: 3 }), ...[4, 20, 36, 52, 68].map((x, i) => R(`vindue${i + 1}`, x, 16, 13, 20, "#bbdefb")),
    R("forrude", 86, 16, 12, 28, "#bbdefb"), R("dør", 86, 46, 10, 26, "#f9a825"), R("stribe", 0, 42, 84, 4, "#e53935"),
    C("hjul1", 18, 76, 7, "#263238"), C("hjul2", 78, 76, 7, "#263238"), C("fælg1", 18, 76, 2.8, "#b0bec5"), C("fælg2", 78, 76, 2.8, "#b0bec5")] },
  palme: { words: ["palme", "palmen", "palmetræ", "palmetræet"], size: [240, 360], main: ["blad1", "blad2", "blad3", "blad4", "blad5"], parts: [
    P("stamme", [[44, 100], [56, 100], [56, 30], [50, 22], [46, 30]], "#8d6e63"),
    ...[38, 48, 58, 68, 78, 88].map((y, i) => L(`ring${i + 1}`, [[45 - i * 0.2, y], [56, y + 1]], "#6d4c41", 1)), V("blad1", [[50, 22], [30, 14], [10, 22], [2, 38], [16, 28], [34, 25]], "#2e7d32"), V("blad2", [[50, 22], [70, 14], [90, 22], [98, 38], [84, 28], [66, 25]], "#2e7d32"), V("blad3", [[50, 22], [38, 6], [20, 2], [6, 8], [24, 11], [40, 18]], "#388e3c"),
    V("blad4", [[50, 22], [62, 6], [80, 2], [94, 8], [76, 11], [60, 18]], "#388e3c"), V("blad5", [[50, 22], [44, 10], [50, -3], [58, 8]], "#43a047"), V("blad6", [[50, 22], [36, 30], [28, 46], [42, 36]], "#1b5e20"), V("blad7", [[50, 22], [64, 30], [72, 46], [58, 36]], "#1b5e20"),
    C("kokos1", 46, 26, 4, "#5d4037"), C("kokos2", 55, 26, 4, "#5d4037")] },
  busk: { words: ["busk", "busken", "hæk", "hækken"], size: [220, 130], main: ["busk1", "busk2", "busk3"], parts: [
    V("bund", [[4, 78], [14, 66], [50, 62], [86, 66], [96, 78], [92, 98], [50, 100], [8, 98]], "#2e7d32"), C("busk1", 26, 62, 22, "#388e3c"), C("busk3", 74, 62, 22, "#388e3c"), C("busk2", 50, 50, 28, "#43a047"), ...[[36, 34], [52, 24], [64, 40], [44, 56], [22, 50], [78, 54], [58, 66], [32, 74], [70, 78]].map(([x, y], i) => E(`løv${i + 1}`, x, y, 3.4, 3.6, i % 2 ? "#66bb6a" : "#2e7d32"))] },
  hegn: { words: ["hegn", "hegnet", "stakit", "stakittet"], size: [440, 130], main: [], parts: [
    R("lægte1", 0, 34, 100, 8, "#d7ccc8"), R("lægte2", 0, 70, 100, 8, "#d7ccc8"),
    ...Array.from({ length: 9 }, (_, i) => P(`stolpe${i + 1}`, [[i * 11.5, 100], [i * 11.5, 14], [i * 11.5 + 4, 0], [i * 11.5 + 8, 14], [i * 11.5 + 8, 100]], "#efebe9"))] },
  stol: { words: ["stol", "stolen"], size: [140, 240], main: ["sæde", "ryg"], parts: [
    R("ryg", 10, 0, 14, 60, "#8d6e63", { r: 2 }), R("sæde", 10, 52, 80, 10, "#a1887f", { r: 2 }),
    R("ben1", 12, 60, 8, 40, "#6d4c41"), R("ben2", 80, 60, 8, 40, "#6d4c41")] },
};

// Ting, hvis dele stikker uden for 0–100 (fx slottets flag), skaleres ind, så rammen passer til det, man ser.
for (const t of Object.values(LIB)) {
  let y0 = 0, y1 = 100;
  for (const p of t.parts) for (const [, y] of p.points || (p.kind === "rect" ? [[0, p.y], [0, p.y + p.h]] : [])) { y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  if (y0 >= 0 && y1 <= 100) continue;
  const k = 100 / (y1 - y0), Y = (y) => (y - y0) * k;
  t.size = [t.size[0], Math.round(t.size[1] / k)];
  for (const p of t.parts) {
    if (p.points) p.points = p.points.map(([x, y]) => [x, Y(y)]);
    if (p.kind === "rect") { p.y = Y(p.y); p.h *= k; }
    if (p.kind === "circle") { p.cy = Y(p.cy); }
    if (p.kind === "ellipse") { p.cy = Y(p.cy); p.ry *= k; }
  }
}

/** Flertal ("tre træer", "to røde biler"). */
export const PLURAL = { raket: ["raketter"], hus: ["huse"], træ: ["træer"], juletræ: ["juletræer"], sol: ["sole", "sole"], måne: ["måner"], sky: ["skyer"],
  bil: ["biler"], båd: ["både", "skibe", "sejlbåde"], fly: ["fly", "flyvemaskiner"], stjerne: ["stjerner"], hjerte: ["hjerter"], blomst: ["blomster"],
  kat: ["katte", "killinger"], hund: ["hunde", "hvalpe"], fisk: ["fisk"], menneske: ["mennesker", "personer", "mænd", "damer", "piger", "drenge", "børn"],
  snemand: ["snemænd"], bjerg: ["bjerge"], regnbue: ["regnbuer"], gave: ["gaver", "pakker", "julegaver"],
  fugl: ["fugle"], sommerfugl: ["sommerfugle"], ballon: ["balloner"], slot: ["slotte", "borge"], lastbil: ["lastbiler"], bus: ["busser"],
  palme: ["palmer", "palmetræer"], busk: ["buske", "hække"], hegn: ["hegn"], stol: ["stole"] };
const COUNT = { to: 2, tre: 3, fire: 4, fem: 5, seks: 6, syv: 7, otte: 8, ni: 9, ti: 10, nogle: 3, "et par": 2, par: 2, mange: 6 };
/** Hvilken ting i flertal? Ren funktion. */
export function libFindPlural(word) {
  const w = String(word || "").toLowerCase();
  for (const [k, v] of Object.entries(PLURAL)) if (v.includes(w)) return k;
  return "";
}

// ---------- Farver i det, René siger ----------
const COLORS = { rød: "#e53935", blå: "#1e88e5", grøn: "#43a047", gul: "#fdd835", sort: "#212121", hvid: "#fafafa", lilla: "#8e24aa", orange: "#fb8c00",
  pink: "#ec407a", lyserød: "#f48fb1", brun: "#6d4c41", grå: "#9e9e9e", guld: "#d4af37", sølv: "#c0c0c0", turkis: "#26c6da", lyseblå: "#81d4fa", mørkeblå: "#1a237e",
  lysegrøn: "#9ccc65", mørkegrøn: "#1b5e20", mørkerød: "#b71c1c", beige: "#d7ccc8" };
/** "røde", "blåt", "grønne", "lyseblå" → farve, ellers "". Ren funktion. */
export function colorWord(w) {
  const s = String(w || "").toLowerCase();
  if (COLORS[s]) return COLORS[s];
  for (const end of ["e", "t", "ne"]) if (s.endsWith(end) && COLORS[s.slice(0, -end.length)]) return COLORS[s.slice(0, -end.length)];
  if (/^(?:gyldne?|gyldent)$/.test(s)) return COLORS.guld;
  return "";
}
/** Hvilken ting i biblioteket menes ("bilen", "en sejlbåd")? Ren funktion. */
export function libFind(word) {
  const w = String(word || "").toLowerCase();
  for (const [k, v] of Object.entries(LIB)) if (v.words.includes(w)) return k;
  return "";
}
/** Delene af en ting med farven skiftet (kun "main"-delene; ting uden "main" beholder farverne). Ren funktion. */
export function libParts(kind, colour = "") {
  const t = LIB[kind]; if (!t) return [];
  return t.parts.map((p) => ({ ...p, points: p.points?.map((q) => [...q]), ...(colour && t.main.includes(p.id) ? { fill: colour } : {}) }));
}

// ---------- Hvor skal den stå? ----------
const boxOf = (f) => ({ x: f.x, y: f.y, w: f.w, h: f.h });
const overlap = (a, b) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
const clampBox = (b) => ({ ...b, x: Math.max(0, Math.min(W - b.w, b.x)), y: Math.max(0, Math.min(H - b.h, b.y)) });
/** Fri plads til en boks af størrelse w × h: den plads på lærredet, der overlapper mindst med de andre ting. Ren funktion. */
export function freeSpot(scene, w, h, prefer = null, ow = 0.05) {
  const others = Object.values(scene.objects || {}).map(boxOf);
  const looseB = scene.shapes.some((s) => !s.group) ? bounds({ ...scene, shapes: resolve(scene).filter((s) => !s.group) }) : null;
  if (looseB) others.push({ x: looseB.x0, y: looseB.y0, w: looseB.w, h: looseB.h });
  const ground = Math.max(0, Math.min(H - h, H * 0.9 - h));
  // prefer: [x, y] – null = "ligegyldigt". Uden y står tingen på jorden; uden x vælges den friese plads.
  const px = prefer?.[0] ?? null, py = prefer ? prefer[1] : null;
  // uden sted står tingen altid på jorden (også når der er fyldt), og det, der hører til på himlen, bliver oppe
  const ys = py == null ? [ground] : Array.from({ length: 6 }, (_, i) => (i / 5) * (H - h)).filter((y, i) => !i || py > H * 0.4 || y + h / 2 < H * 0.5);
  const xs = Array.from({ length: 11 }, (_, i) => (i / 10) * (W - w));
  let best = null;
  for (const y0 of ys) for (const x0 of xs) {
    const b = clampBox({ x: x0, y: y0, w, h });
    const near = (px == null ? 0 : Math.abs(b.x + w / 2 - px)) + (py == null ? (prefer ? 0 : Math.abs(b.y - ground) * 1.5) : Math.abs(b.y + h / 2 - py));
    const cost = others.reduce((a, o) => a + overlap(b, o), 0) * ow + near + (!prefer ? Math.abs(b.x + w / 2 - W / 2) * 0.3 : 0);
    if (!best || cost < best.cost) best = { ...b, cost };
  }
  return { x: best.x, y: best.y, w, h };
}
const SPOT = { "til venstre": [0.2, null], "i venstre side": [0.2, null], "til højre": [0.8, null], "i højre side": [0.8, null], "i midten": [0.5, 0.5], "midt på": [0.5, 0.5],
  "øverst": [0.5, 0.18], "foroven": [0.5, 0.18], "på himlen": [null, 0.16], "oppe i himlen": [null, 0.16], "nederst": [0.5, 0.85], "forneden": [0.5, 0.85],
  "øverst til venstre": [0.15, 0.17], "øverst til højre": [0.85, 0.17], "nederst til venstre": [0.15, 0.85], "nederst til højre": [0.85, 0.85] };
/** Placér en boks efter et sted ("til venstre", "ved siden af huset", "over træet", "på bordet"). Ren funktion. */
export function place(scene, w, h, where = "", kind = "") {
  const ws = String(where || "").trim().toLowerCase();
  let m;
  if ((m = /^(ved siden af|til venstre for|til højre for|over|under|på|foran|bag|bagved|oven på|ovenpå|i) (?:den |det )?(\p{L}+)$/u.exec(ws))) {
    const name = findObject(scene, m[2]), f = name && scene.objects[name];
    if (f) {
      const ground = f.y + f.h, gap = 20;
      if (m[1] === "ved siden af" || m[1] === "til højre for") { const right = { x: f.x + f.w + gap, y: ground - h, w, h }; if (m[1] === "til højre for" || right.x + w <= W) return clampBox(right); }
      if (m[1] === "ved siden af" || m[1] === "til venstre for") return clampBox({ x: f.x - gap - w, y: ground - h, w, h });
      if (m[1] === "over") return clampBox({ x: f.x + f.w / 2 - w / 2, y: f.y - gap - h, w, h });
      if (m[1] === "under") return clampBox({ x: f.x + f.w / 2 - w / 2, y: ground + gap, w, h });
      if (m[1] === "på" || m[1] === "oven på" || m[1] === "ovenpå") return clampBox({ x: f.x + f.w / 2 - w / 2, y: f.y - h, w, h });
      if (m[1] === "foran" || m[1] === "bag" || m[1] === "bagved") return clampBox({ x: f.x + f.w / 2 - w / 2 + (m[1] === "foran" ? f.w * 0.15 : -f.w * 0.15), y: ground - h + (m[1] === "foran" ? 12 : -12), w, h });
      if (m[1] === "i") return { x: f.x + f.w / 2 - w / 2, y: f.y + f.h / 2 - h / 2, w, h };
    }
  }
  const s = SPOT[ws];
  // et sted René har sagt, vejer mere end at undgå andre ting
  const air = kind && LIB[kind].spot ? LIB[kind].spot[1] * H : null;   // "en fugl til venstre" er stadig i luften
  if (s) return freeSpot(scene, w, h, [s[0] == null ? null : s[0] * W, s[1] == null ? air : s[1] * H], s[0] != null && s[1] != null ? 0.004 : 0.05);
  return freeSpot(scene, w, h, kind && LIB[kind].spot ? [LIB[kind].spot[0] == null ? null : LIB[kind].spot[0] * W, LIB[kind].spot[1] * H] : null);
}

const SIZE = { lille: 0.6, "lille bitte": 0.4, lillebitte: 0.4, mini: 0.4, stor: 1.4, stort: 1.4, store: 1.4, kæmpe: 2, kæmpestor: 2, kæmpestort: 2, gigantisk: 2.4, kæmpe_stor: 2 };
const NUM = { en: 1, et: 1, én: 1, ét: 1 };
/**
 * "tegn en rød bil til venstre", "tilføj en lille sol på himlen", "sæt et træ ved siden af huset" → { ops, say, name } – uden AI.
 * Kun hvis HELE sætningen er sådan en; alt andet ("tegn en bil der kører", "en rød bil med striber") går til AI'en. Ren funktion.
 */
export function quickDraw(text, scene) {
  const t = String(text || "").toLowerCase().replace(/[.!?,;:"'“”]+/g, " ").replace(/\s+/g, " ").trim()
    .replace(/^(?:jarvis )?(?:kan du |vil du |prøv at |og |så )?(?:også )?(?:lige )?/, "");
  const m = /^(?:tegn|tegne|lav|lave|tilføj|tilføje|sæt|sætte|indsæt|læg|kom med)(?: mig)? (en|et|én|ét|to|tre|fire|fem|seks|syv|otte|ni|ti|nogle|et par|mange|\d{1,2}) (.+)$/u.exec(t);
  if (!m) return null;
  const count = NUM[m[1]] ? 1 : COUNT[m[1]] || Math.min(10, Math.max(1, parseInt(m[1], 10) || 0));
  if (!count) return null;
  if (count > 1) return quickMany(count, m[2], scene);
  // [størrelse] [farve] ting [hvor]
  let words = m[2].split(" "), size = 1, colour = "", colourWord = "";
  for (const two of ["lille bitte"]) if (words.slice(0, 2).join(" ") === two) { size = SIZE[two]; words = words.slice(2); }
  if (SIZE[words[0]] && words.length > 1) { size = SIZE[words[0]]; words = words.slice(1); }
  if (colorWord(words[0]) && words.length > 1) { colour = colorWord(words[0]); colourWord = words[0]; words = words.slice(1); }
  if (SIZE[words[0]] && words.length > 1) { size = SIZE[words[0]]; words = words.slice(1); }
  const kind = libFind(words[0]);
  if (!kind) return null;
  m[4] = words[0]; m[3] = colourWord; m[5] = words.slice(1).join(" ");
  const where = (m[5] || "").trim();
  if (where && !/^(?:til venstre|i venstre side|til højre|i højre side|i midten|midt på|øverst|foroven|på himlen|oppe i himlen|nederst|forneden|øverst til venstre|øverst til højre|nederst til venstre|nederst til højre|(?:ved siden af|til venstre for|til højre for|over|under|på|foran|bag|bagved|oven på|ovenpå|i) (?:den |det )?\p{L}+)$/u.test(where)) return null;
  if (where && !SPOT[where] && !findObject(scene, where.split(" ").at(-1))) return null;
  const [w0, h0] = LIB[kind].size, w = Math.round(w0 * size), h = Math.round(h0 * size);
  const box = place(scene, w, h, where, kind);
  let name = kind, n = 1; while (scene.objects?.[name]) name = `${kind}${++n}`;
  const parts = libParts(kind, colour).map((p) => ({ ...p, id: n > 1 ? `${p.id}${n}` : p.id, group: name }));
  return { ops: { objects: [{ name, box: [Math.round(box.x), Math.round(box.y), w, h] }], add: parts, ...(scene.shapes.length ? {} : { title: kind[0].toUpperCase() + kind.slice(1) }) },
    say: `${colour ? m[3][0].toUpperCase() + m[3].slice(1) + " " : ""}${m[4]} tegnet`, name };
}

/** "tre røde biler til venstre" → flere ting på række. Ren funktion. */
function quickMany(count, rest, scene) {
  let words = rest.split(" "), size = 1, colour = "", colourWord = "";
  if (SIZE[words[0]] && words.length > 1) { size = SIZE[words[0]]; words = words.slice(1); }
  if (colorWord(words[0]) && words.length > 1) { colour = colorWord(words[0]); colourWord = words[0]; words = words.slice(1); }
  if (SIZE[words[0]] && words.length > 1) { size = SIZE[words[0]]; words = words.slice(1); }
  const kind = libFindPlural(words[0]); if (!kind) return null;
  const where = words.slice(1).join(" ");
  if (where && !SPOT[where] && !findObject(scene, where.split(" ").at(-1))) return null;
  const [w0, h0] = LIB[kind].size, gap = 24;
  // hele rækken skal kunne være der
  const k = Math.min(size, (W * 0.92 - gap * (count - 1)) / (w0 * count), (H * 0.9) / h0);
  const w = Math.round(w0 * k), h = Math.round(h0 * k), total = count * w + (count - 1) * gap;
  const row = place(scene, total, h, where, kind);
  const objects = [], add = [], taken = new Set(Object.keys(scene.objects || {}));
  for (let i = 0; i < count; i++) {
    let name = kind, n = 1; while (taken.has(name)) name = `${kind}${++n}`; taken.add(name);
    // lidt liv: ting på himlen står ikke på en snor
    const dy = LIB[kind].spot ? Math.round(Math.sin(i * 2.1) * h * 0.25) : 0;
    objects.push({ name, box: [Math.round(row.x + i * (w + gap)), Math.round(Math.max(0, Math.min(H - h, row.y + dy))), w, h] });
    add.push(...libParts(kind, colour).map((p) => ({ ...p, id: n > 1 ? `${p.id}${n}` : p.id, group: name })));
  }
  return { ops: { objects, add, ...(scene.shapes.length ? {} : { title: words[0][0].toUpperCase() + words[0].slice(1) }) },
    say: `${count} ${colourWord ? colourWord + " " : ""}${words[0]} tegnet`, name: objects.at(-1).name };
}

/** "lav en til", "kopiér den", "en mere", "kopiér huset" → en kopi ved siden af. Ren funktion. */
export function quickCopy(text, scene) {
  const t = String(text || "").toLowerCase().replace(/[.!?,;:"'“”]+/g, " ").replace(/\s+/g, " ").trim().replace(/^(?:jarvis )?(?:kan du |vil du |og )?(?:lige )?/, "");
  const m = /^(?:(?:lav|tegn|tilføj) )?(?:en|et) (?:til|mere)(?: magen til)?$|^(?:kopiér|kopier|dupliker|duplikér|kopi af) ?(den her|det her|den|det|\p{L}+)?$/u.exec(t);
  if (!m) return null;
  const w = m[1];
  const name = !w || /^(den|det|den her|det her)$/.test(w) ? (scene.last && scene.objects?.[scene.last] ? scene.last : "") : findObject(scene, w);
  if (!name) return null;
  const f = scene.objects[name], parts = scene.shapes.filter((x) => x.group === name);
  const base = name.replace(/\d+$/, "");
  let nn = base, n = 1; while (scene.objects[nn]) nn = `${base}${++n}`;
  // nærmeste ledige plads til højre eller venstre, på samme jord
  const others = Object.values(scene.objects).map(boxOf);
  let x = null;
  for (let step = 1; step <= 10 && x == null; step++) for (const dir of [1, -1]) {
    const cx = f.x + dir * step * (f.w + 24) * (step > 1 ? 0.5 + step * 0.25 : 1);
    if (cx < 0 || cx + f.w > W) continue;
    const b = { x: cx, y: f.y, w: f.w, h: f.h };
    if (others.every((o) => overlap(b, o) < f.w * f.h * 0.08)) { x = cx; break; }
  }
  if (x == null) x = freeSpot(scene, f.w, f.h, [null, null]).x;
  return { ops: { objects: [{ name: nn, box: [Math.round(x), Math.round(f.y), Math.round(f.w), Math.round(f.h)], rot: f.rot, flip: f.flip }],
    add: parts.map((p) => ({ ...p, points: p.points?.map((q) => [...q]), id: `${p.id.replace(/\d+$/, "")}${n}`, group: nn })) }, say: "Kopi lavet", name: nn };
}

/** "læg den forrest", "læg træet bagved", "send den bagerst" → { ops } uden AI. Ren funktion. */
export function quickOrder(text, scene) {
  const t = String(text || "").toLowerCase().replace(/[.!?,;:"'“”]+/g, " ").replace(/\s+/g, " ").trim().replace(/^(?:jarvis )?(?:kan du |vil du )?(?:lige )?/, "");
  const m = /^(?:læg|sæt|flyt|send|ryk|bring) (den her|det her|den|det|\p{L}+) (?:helt )?(?:i |til |om )?(forrest|foran|forgrunden|øverst|frem|bagerst|bagved|bag|baggrunden|bagud|nederst)(?: alt| det hele| alle)?$/u.exec(t);
  if (!m) return null;
  const name = /^(den|det|den her|det her)$/.test(m[1]) ? (scene.last && scene.objects?.[scene.last] ? scene.last : "") : findObject(scene, m[1]);
  if (!name) return null;
  const back = /bag|nederst/.test(m[2]);
  return { ops: { order: [{ name, to: back ? "back" : "front" }] }, say: back ? "Lagt bagerst" : "Lagt forrest", name };
}

/** Hvilke dele er tingens "hovedfarve"? Bibliotekets main-dele, ellers delene med samme farve som den største del. Ren funktion. */
export function mainParts(scene, name) {
  const parts = scene.shapes.filter((s) => s.group === name); if (!parts.length) return [];
  const kind = Object.keys(LIB).find((k) => name === k || new RegExp(`^${k}\\d+$`).test(name));
  if (kind && LIB[kind].main.length) { const ids = new Set(LIB[kind].main); const hit = parts.filter((p) => ids.has(p.id.replace(/\d+$/, "")) || ids.has(p.id)); if (hit.length) return hit.map((p) => p.id); }
  const area = (s) => (s.kind === "rect" ? s.w * s.h : s.kind === "circle" ? Math.PI * s.r * s.r : s.kind === "ellipse" ? Math.PI * s.rx * s.ry
    : s.kind === "polygon" ? Math.abs(s.points.reduce((a, p, i) => { const q = s.points[(i + 1) % s.points.length]; return a + p[0] * q[1] - q[0] * p[1]; }, 0)) / 2 : 0);
  const big = [...parts].filter((p) => p.fill !== "none").sort((a, b) => area(b) - area(a))[0]; if (!big) return [];
  return parts.filter((p) => p.fill === big.fill).map((p) => p.id);
}
/** "gør huset blåt", "farv bilen grøn", "mal den rød" → { ops, say, name } – uden AI. Ren funktion. */
export function quickColor(text, scene) {
  const t = String(text || "").toLowerCase().replace(/[.!?,;:"'“”]+/g, " ").replace(/\s+/g, " ").trim().replace(/^(?:jarvis )?(?:kan du |vil du |prøv at )?(?:lige )?/, "")
    .replace(/ (?:det hele|alt sammen|alle sammen|alle tingene)(?= )/, " hele");
  const m = /^(?:gør|lav|farv|mal|male|farve)(?: (den her|det her|den|det|\p{L}+))? (?:helt )?(\p{L}+)$/u.exec(t);
  if (!m) return null;
  const colour = colorWord(m[2]); if (!colour) return null;
  const w = m[1], sel = (scene.sel || []).filter((n) => scene.objects?.[n]);
  // flere: "gør dem røde" (de valgte), "farv det hele blåt" (alt)
  const many = w === "dem" ? sel : w === "hele" || w === "alt" || w === "alle" ? Object.keys(scene.objects || {}) : !w || /^(den|det|den her|det her)$/.test(w) ? (sel.length > 1 ? sel : null) : null;
  if (many?.length) {
    const ids = many.flatMap((n) => mainParts(scene, n)); if (!ids.length) return null;
    return { ops: { update: ids.map((id) => ({ id, fill: colour })) }, say: `${many.length} ting er nu ${m[2]}`, name: many.at(-1), names: many };
  }
  const name = !w || /^(den|det|den her|det her)$/.test(w) ? (scene.last && scene.objects?.[scene.last] ? scene.last : Object.keys(scene.objects || {}).length === 1 ? Object.keys(scene.objects)[0] : "") : findObject(scene, w);
  if (!name) return null;
  const ids = mainParts(scene, name); if (!ids.length) return null;
  return { ops: { update: ids.map((id) => ({ id, fill: colour })) }, say: `${name[0].toUpperCase() + name.slice(1)} er nu ${m[2]}`, name };
}

export { objName };

/** AI'ens "lib": [{ kind, name, box, color }] → almindelige "objects" + "add". Ren funktion. */
export function expandLib(ops, scene) {
  if (!ops || !Array.isArray(ops.lib) || !ops.lib.length) return ops;
  const out = { ...ops, objects: [...(ops.objects || [])], add: [...(ops.add || [])] };
  const taken = new Set(Object.keys(scene.objects || {}));
  for (const l of ops.lib.slice(0, 12)) {
    const kind = LIB[l?.kind] ? l.kind : libFind(l?.kind); if (!kind) continue;
    let name = objName(l.name) || kind, n = 1; const base = name; while (taken.has(name)) name = `${base}${++n}`; taken.add(name);
    const [w0, h0] = LIB[kind].size;
    const box = Array.isArray(l.box) && l.box.length === 4 ? l.box : (() => { const b = place(scene, w0, h0, "", kind); return [b.x, b.y, w0, h0]; })();
    const colour = /^#[0-9a-f]{6}$/i.test(l.color || "") ? l.color : colorWord(l.color);
    out.objects.push({ name, box });
    out.add.push(...libParts(kind, colour).map((p) => ({ ...p, id: n > 1 ? `${p.id}${n}` : p.id, group: name })));
  }
  delete out.lib;
  return out;
}
/** Navnene på de færdige ting (til AI'en). */
export const LIB_NAMES = Object.keys(LIB);
