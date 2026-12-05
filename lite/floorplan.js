// Plan-motor: beskrivelse → rumprogram → deterministisk planløsning (vægge, døre, vinduer, møbler) → arkitekt-SVG.
// Sprogmodellen bestemmer aldrig geometrien; den kan højst hjælpe med at forstå rumprogrammet. Alle mål i mm, y opad (syd = y 0).
// Rene funktioner uden DOM, så alt kan testes i node.

const T_EXT = 300, T_INT = 100, CORRIDOR = 1200, SNAP = 100;
const snap = (v) => Math.round(v / SNAP) * SNAP;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const dk = (n, d = 1) => Number(n).toFixed(d).replace(".", ",");

// ---------------- Rumtyper ----------------
// band: living = opholdsbånd mod syd, private = privat bånd mod nord. area = typisk nettoareal i m². minW = mindste bredde i mm.
export const ROOM_TYPES = {
  alrum:    { name: "Køkken-alrum", band: "living", area: 32, minW: 4200, glass: true },
  stue:     { name: "Stue", band: "living", area: 24, minW: 3600, glass: true },
  spis:     { name: "Spisestue", band: "living", area: 12, minW: 3000, glass: true },
  koekken:  { name: "Køkken", band: "living", area: 12, minW: 2700, glass: true },
  kontor:   { name: "Kontor", band: "private", area: 9, minW: 2400, glass: true },
  sove:     { name: "Soveværelse", band: "private", area: 14, minW: 3000, glass: true },
  vaerelse: { name: "Værelse", band: "private", area: 10.5, minW: 2700, glass: true },
  bad:      { name: "Bad", band: "private", area: 6, minW: 1800, wet: true },
  toilet:   { name: "Toilet", band: "private", area: 2.6, minW: 1400, wet: true },
  bryggers: { name: "Bryggers", band: "private", area: 7, minW: 2000, wet: true },
  entre:    { name: "Entré", band: "private", area: 5, minW: 1800 },
  walkin:   { name: "Walk-in", band: "private", area: 4, minW: 1500 },
  teknik:   { name: "Teknik", band: "private", area: 3, minW: 1300 },
  garage:   { name: "Garage", band: "living", area: 20, minW: 3200 },
};

const NUM = { en: 1, et: 1, "ét": 1, to: 2, tre: 3, fire: 4, fem: 5, seks: 6, syv: 7 };
const N = "(\\d+|en|et|ét|to|tre|fire|fem|seks|syv)";
const L = "(?<![a-zæøå])"; // ordstart (danske bogstaver)
const PATTERNS = [
  ["alrum", `${L}(?:køkken|koekken)[- ]?alrum|${L}alrum`],
  ["spis", `${L}spisestue|${L}spiseplads|${L}spisekøkken`],
  ["stue", `${L}(?:daglig|opholds|tv-?)?stue(?:n|r)?(?![a-zæøå])`],
  ["koekken", `${L}(?:køkken|koekken)(?!-? ?alrum)`],
  ["sove", `${L}(?:sovev(?:æ|ae)relse|master ?bedroom|forældresoveværelse)(?:r)?`],
  ["vaerelse", `${L}(?:børne)?v(?:æ|ae)relse(?:r|t)?`],
  ["bad", `${L}badev(?:æ|ae)relse(?:r)?|${L}bad(?:e)?(?![a-zæøå])`],
  ["toilet", `${L}(?:gæste)?toilet(?:ter)?|${L}wc(?![a-zæøå])`],
  ["bryggers", `${L}bryggers|${L}vaskerum`],
  ["entre", `${L}entr(?:é|e)(?:en)?|${L}indgang|${L}vindfang|${L}hall(?![a-zæøå])`],
  ["kontor", `${L}kontor|${L}arbejdsv(?:æ|ae)relse|${L}hjemmekontor`],
  ["walkin", `${L}walk[- ]?in|${L}garderobe(?:rum)?`],
  ["teknik", `${L}teknikrum|${L}depot|${L}opbevaring`],
  ["garage", `${L}garage`],
];

const num = (s) => Number(String(s).replace(",", "."));
const toMM = (v, unit = "m") => (unit === "mm" ? v : unit === "cm" ? v * 10 : v * 1000);

/** Læs rumprogram og mål ud af en dansk beskrivelse. Returnerer { width, depth, area, rooms[], roof, wallHeight, notes[] }. */
export function parseProgram(text) {
  const s = " " + String(text || "").toLowerCase().replace(/\s+/g, " ") + " ";
  const prog = { rooms: [], notes: [] };
  // Ydermål "10×8 m", "10 x 8", "12,5 m x 9 m", "1000x800 cm"
  const dm = s.match(/(\d+(?:[.,]\d+)?)\s*(m|meter|cm|mm)?\s*[x×*]\s*(\d+(?:[.,]\d+)?)\s*(m|meter|cm|mm)?(?![a-zæøå²2])/);
  if (dm) {
    const u = (dm[4] || dm[2] || "m").replace("meter", "m");
    let a = toMM(num(dm[1]), u), b = toMM(num(dm[3]), u);
    if (a > 0 && b > 0 && a < 1000) { a *= 1000; b *= 1000; } // "10x8" uden enhed tolket som meter
    if (a >= 3000 && b >= 3000 && a <= 60000 && b <= 60000) { prog.width = snap(Math.max(a, b)); prog.depth = snap(Math.min(a, b)); }
  }
  const am = s.match(/(\d+(?:[.,]\d+)?)\s*(?:m2|m²|kvm|kvadratmeter)/);
  if (am) { const a = num(am[1]); if (a >= 15 && a <= 1500) prog.area = a; }
  // Rum med antal
  const taken = [];
  for (const [type, pat] of PATTERNS) {
    const re = new RegExp(`(?:${N}\\s+(?:stk\\.?\\s+)?(?:små |store |lille |stort? |ekstra )?)?(?:${pat})`, "g");
    let mm;
    while ((mm = re.exec(s))) {
      const start = mm.index, end = start + mm[0].length;
      if (taken.some(([a, b]) => start < b && end > a)) continue; // allerede brugt af et mere specifikt mønster
      taken.push([start, end]);
      const count = mm[1] ? (NUM[mm[1]] ?? (parseInt(mm[1], 10) || 1)) : 1;
      const after = s.slice(end, end + 30).match(/^\s*(?:på|af|ca\.?)?\s*(\d+(?:[.,]\d+)?)\s*(?:m2|m²|kvm)/);
      for (let i = 0; i < clamp(count, 1, 8); i++) prog.rooms.push({ type, area: after ? num(after[1]) : undefined });
    }
  }
  // Tag
  if (/valm/.test(s)) prog.roof = { type: "hip" };
  else if (/fladt|flad tag|built-?up/.test(s)) prog.roof = { type: "flat" };
  else if (/pult|ensidig|halvtag/.test(s)) prog.roof = { type: "mono" };
  else if (/saddel|gavl|sadel/.test(s)) prog.roof = { type: "gable" };
  const pm = s.match(/(\d{1,2})\s*(?:°|grader)/);
  if (pm) (prog.roof ||= { type: "gable" }).pitch = clamp(+pm[1], 2, 60);
  const hm = s.match(/(\d(?:[.,]\d+)?)\s*m\s*(?:til loft|loftshøjde|i loftshøjde|højt til loftet)/) || s.match(/loftshøjde (?:på )?(\d(?:[.,]\d+)?)/);
  if (hm) prog.wallHeight = snap(clamp(num(hm[1]) * 1000, 2300, 4000));
  if (/1[½,.]5 plan|halvanden|2 plan|to plan|to etager|2 etager|1\. sal|første sal/.test(s)) prog.notes.push("Tegningen viser stueplanet; flere etager tegnes ikke endnu.");
  return prog;
}

/** Standardprogram ud fra et areal, når beskrivelsen ikke nævner rum. */
export function defaultRooms(area = 130) {
  if (area < 45) return ["alrum", "sove", "bad"].map((type) => ({ type }));
  if (area < 75) return ["entre", "alrum", "sove", "vaerelse", "bad"].map((type) => ({ type }));
  if (area < 120) return ["entre", "stue", "koekken", "sove", "vaerelse", "vaerelse", "bad", "bryggers"].map((type) => ({ type }));
  return ["entre", "stue", "alrum", "sove", "vaerelse", "vaerelse", "vaerelse", "bad", "toilet", "bryggers"].map((type) => ({ type }));
}

/** Fuldstændiggør programmet: rum, mål og tag. */
export function completeProgram(p) {
  const prog = { ...p, rooms: [...(p.rooms || [])], notes: [...(p.notes || [])] };
  // Undgå både "køkken" og "køkken-alrum"
  if (prog.rooms.some((r) => r.type === "alrum")) prog.rooms = prog.rooms.filter((r) => r.type !== "koekken");
  const sumArea = (rs) => rs.reduce((s, r) => s + (r.area || ROOM_TYPES[r.type].area), 0);
  if (!prog.rooms.length) {
    const a = prog.area || (prog.width && prog.depth ? (prog.width * prog.depth) / 1e6 : 130);
    prog.rooms = defaultRooms(a);
    prog.notes.push("Rumprogrammet er et forslag, fordi beskrivelsen ikke nævnte rum.");
  }
  // Et hus med værelser skal have et bad
  if (!prog.rooms.some((r) => r.type === "bad") && prog.rooms.some((r) => ["sove", "vaerelse"].includes(r.type))) {
    prog.rooms.push({ type: "bad" }); prog.notes.push("Bad tilføjet (et hus med værelser skal have et).");
  }
  // Første "værelse" bliver soveværelse, hvis der ikke er nævnt et
  if (!prog.rooms.some((r) => r.type === "sove")) { const v = prog.rooms.find((r) => r.type === "vaerelse"); if (v) v.type = "sove"; }
  if (!prog.width || !prog.depth) {
    const net = sumArea(prog.rooms);
    const gross = prog.area || net * 1.22 + 6; // vægge og gang
    const depth = snap(clamp(Math.sqrt(gross / 1.55) * 1000, 6000, 11000));
    prog.depth = depth; prog.width = snap(clamp((gross * 1e6) / depth, 6000, 40000)); prog.autoSize = true;
  }
  prog.roof = { type: "gable", pitch: 30, overhang: 500, ...(prog.roof || {}) };
  if (prog.roof.type === "flat") prog.roof.pitch = 2;
  prog.wallHeight ||= 2500;
  // Nummerér gentagne rum: Værelse 1, Værelse 2
  const counts = {}, seen = {};
  for (const r of prog.rooms) counts[r.type] = (counts[r.type] || 0) + 1;
  for (const r of prog.rooms) { seen[r.type] = (seen[r.type] || 0) + 1; r.name ||= ROOM_TYPES[r.type].name + (counts[r.type] > 1 ? " " + seen[r.type] : ""); }
  return prog;
}

// ---------------- Planløsning ----------------
const ORDER_LIVING = ["garage", "vaerelse", "kontor", "stue", "spis", "alrum", "koekken", "toilet", "bryggers", "teknik"];
const ORDER_PRIVATE = ["entre", "toilet", "kontor", "vaerelse", "bad", "walkin", "sove", "teknik", "bryggers"];

/** Fordel bredde mellem rum i et bånd efter ønsket areal og mindstebredde. */
export function splitWidths(rooms, total) {
  if (!rooms.length) return [];
  const want = rooms.map((r) => r.area || ROOM_TYPES[r.type].area);
  let mins = rooms.map((r) => ROOM_TYPES[r.type].minW);
  const minSum = mins.reduce((a, b) => a + b, 0);
  if (minSum > total) mins = mins.map((x) => (x * total * 0.97) / minSum);
  const sumW = want.reduce((a, b) => a + b, 0);
  let w = want.map((a) => (total * a) / sumW);
  // Løft rum under mindstebredde og tag pladsen fra de andre forholdsmæssigt
  for (let k = 0; k < 4; k++) {
    const short = w.map((x, i) => Math.max(0, mins[i] - x)).reduce((a, b) => a + b, 0);
    if (short < 1) break;
    const spare = w.map((x, i) => Math.max(0, x - mins[i]));
    const spareSum = spare.reduce((a, b) => a + b, 0);
    if (spareSum < 1) break;
    w = w.map((x, i) => (x < mins[i] ? mins[i] : x - (spare[i] / spareSum) * Math.min(short, spareSum)));
  }
  const out = w.map(snap);
  out[out.length - 1] += total - out.reduce((a, b) => a + b, 0);
  return out;
}

const WIN = [600, 900, 1200, 1500, 1800, 2100, 2400];
const winFor = (need) => WIN.find((w) => w >= need) || WIN[WIN.length - 1];

/** Lav hele bygningsmodellen ud fra et (fuldstændigt) program. Kompatibel med cad.js (vægge, åbninger, tag, labels). */
export function layoutPlan(p) {
  const prog = completeProgram(p);
  let W = prog.width, D = prog.depth;
  const h = T_EXT / 2;
  const living = prog.rooms.filter((r) => ROOM_TYPES[r.type].band === "living");
  const priv = prog.rooms.filter((r) => ROOM_TYPES[r.type].band === "private");
  // Balancér: flyt fleksible rum til opholdsbåndet, hvis der ikke er plads i det private bånd
  const need = (rs) => rs.reduce((s, r) => s + ROOM_TYPES[r.type].minW, 0);
  for (const type of ["bryggers", "kontor", "toilet", "teknik", "vaerelse"]) {
    let i;
    while (need(priv) > W - T_EXT && (i = priv.findIndex((r) => r.type === type)) >= 0 && need(living) + ROOM_TYPES[type].minW <= W - T_EXT) living.push(priv.splice(i, 1)[0]);
  }
  const longest = Math.max(need(priv), need(living)) + T_EXT;
  if (longest > W) {
    if (prog.autoSize) { const area = W * D; W = snap(longest + 300); D = snap(clamp(area / W, 6000, 12000)); }
    else prog.notes.push(`Huset er for smalt til alle rum (kræver ca. ${dk(longest / 1000)} m) – rummene er gjort mindre end anbefalet.`);
  }
  living.sort((a, b) => ORDER_LIVING.indexOf(a.type) - ORDER_LIVING.indexOf(b.type));
  priv.sort((a, b) => ORDER_PRIVATE.indexOf(a.type) - ORDER_PRIVATE.indexOf(b.type));
  const X0 = h, X1 = W - h, Y0 = h, Y1 = D - h; // centerlinjer for ydervægge
  const single = !living.length || !priv.length;
  const corridor = !single && priv.filter((r) => r.type !== "entre").length >= 3 && D >= 8000;
  const inner = Y1 - Y0;
  const sumA = (rs) => rs.reduce((s, r) => s + (r.area || ROOM_TYPES[r.type].area), 0);
  let yL, yC;
  if (single) { yL = Y1; yC = Y1; }
  else {
    const cd = corridor ? CORRIDOR : 0;
    const share = sumA(living) / (sumA(living) + sumA(priv));
    const maxL = inner - cd - (inner - cd >= 6400 ? 2900 : 2700);
    yL = Y0 + snap(clamp((inner - cd) * share, Math.min(3300, maxL), maxL));
    yC = yL + cd;
  }
  const bands = single
    ? [{ key: "living", rooms: living.length ? living : priv, y0: Y0, y1: Y1 }]
    : [{ key: "living", rooms: living, y0: Y0, y1: yL }, { key: "private", rooms: priv, y0: yC, y1: Y1 }];

  const rooms = [];
  for (const b of bands) {
    const widths = splitWidths(b.rooms, X1 - X0);
    let x = X0;
    b.rooms.forEach((r, i) => { rooms.push({ ...r, band: b.key, x0: x, x1: x + widths[i], y0: b.y0, y1: b.y1 }); x += widths[i]; });
  }
  if (corridor) rooms.push({ type: "gang", name: "Gang", band: "corridor", x0: X0, x1: X1, y0: yL, y1: yC });

  // Vægge
  const walls = [
    { x1: X0, y1: Y0, x2: X1, y2: Y0, thickness: T_EXT, type: "ext", openings: [], side: "south" },
    { x1: X1, y1: Y0, x2: X1, y2: Y1, thickness: T_EXT, type: "ext", openings: [], side: "east" },
    { x1: X1, y1: Y1, x2: X0, y2: Y1, thickness: T_EXT, type: "ext", openings: [], side: "north" },
    { x1: X0, y1: Y1, x2: X0, y2: Y0, thickness: T_EXT, type: "ext", openings: [], side: "west" },
  ];
  const S = walls[0], E = walls[1], Nw = walls[2], Ww = walls[3];
  const hLines = {};
  const hWall = (y) => (hLines[y] ||= (walls.push({ x1: X0, y1: y, x2: X1, y2: y, thickness: T_INT, type: "int", openings: [] }), walls[walls.length - 1]));
  if (!single) { hWall(yL); if (corridor) hWall(yC); }
  const vWalls = [];
  for (const b of bands) {
    const rs = rooms.filter((r) => r.band === b.key);
    for (let i = 1; i < rs.length; i++) {
      const w = { x1: rs[i].x0, y1: b.y0, x2: rs[i].x0, y2: b.y1, thickness: T_INT, type: "int", openings: [] };
      walls.push(w); vWalls.push({ w, left: rs[i - 1], right: rs[i] });
    }
  }

  // Åbninger – hjælpere (pos = afstand fra vægstart til midten)
  const posOn = (w, x, y) => Math.abs(w.y1 - w.y2) < 1 ? Math.abs(x - w.x1) : Math.abs(y - w.y1);
  const free = (w, pos, width) => (w.openings || []).every((o) => Math.abs(o.pos - pos) > (o.width + width) / 2 + 150);
  const addOp = (w, pos, o) => { if (free(w, pos, o.width)) { w.openings.push({ pos: Math.round(pos), sill: 0, ...o }); return true; } return false; };
  const door = (width = 900) => ({ width, height: 2100, sill: 0, type: "door" });
  const window_ = (width, height = 1300, sill = 900) => ({ width, height, sill, type: "window" });
  /** Dør på en vandret væg inden for et x-interval, helst tæt på venstre side (hængsel ved væggen). */
  const doorOnH = (w, xa, xb, width = 900, prefer = "left") => {
    const lo = xa + T_INT / 2 + 150 + width / 2, hi = xb - T_INT / 2 - 150 - width / 2;
    if (hi < lo) return false;
    const tries = prefer === "center" ? [(lo + hi) / 2, lo, hi] : prefer === "right" ? [hi, (lo + hi) / 2, lo] : [lo, (lo + hi) / 2, hi];
    return tries.some((x) => addOp(w, posOn(w, x, w.y1), door(width)));
  };

  // Hoveddør
  const entre = rooms.find((r) => r.type === "entre");
  let front = null;
  if (entre) { const x = (entre.x0 + entre.x1) / 2; if (addOp(Nw, posOn(Nw, x, Y1), door(1000))) front = entre; }
  else if (corridor) { addOp(Ww, posOn(Ww, X0, (yL + yC) / 2), door(1000)); front = rooms.find((r) => r.type === "gang"); }
  else { const r0 = rooms.find((r) => r.band === "living") || rooms[0]; addOp(Ww, posOn(Ww, X0, (r0.y0 + r0.y1) / 2), door(1000)); front = r0; }

  // Indvendige døre
  for (const r of rooms) {
    if (r.band === "private") {
      if (corridor) doorOnH(hLines[yC], r.x0, r.x1, r.type === "entre" ? 1000 : 900, r.type === "entre" ? "center" : "left");
      else if (!single) {
        // dør ned i det opholdsrum der overlapper mest
        const below = rooms.filter((q) => q.band === "living").map((q) => ({ q, ov: Math.min(q.x1, r.x1) - Math.max(q.x0, r.x0) })).sort((a, b) => b.ov - a.ov)[0];
        if (below) doorOnH(hLines[yL], Math.max(r.x0, below.q.x0), Math.min(r.x1, below.q.x1), 900, "center");
      }
    } else if (r.band === "living" && corridor) {
      doorOnH(hLines[yL], r.x0, r.x1, ["stue", "alrum", "spis"].includes(r.type) ? 1200 : 900, "center");
    }
  }
  // Mellem naborum i opholdsbåndet (køkken ↔ stue osv.) og i det private bånd kun walk-in ↔ soveværelse
  for (const { w, left, right } of vWalls) {
    const pair = [left.type, right.type];
    const OPEN = ["stue", "spis", "alrum", "koekken"];
    const openLiving = (OPEN.includes(left.type) && OPEN.includes(right.type)) || (pair.includes("bryggers") && (pair.includes("koekken") || pair.includes("alrum")));
    const walk = pair.includes("walkin") && pair.includes("sove");
    const intoGarage = pair.includes("garage");
    if (openLiving || walk || (intoGarage && !corridor)) {
      const len = Math.abs(w.y2 - w.y1);
      addOp(w, clamp(len * 0.35, 750, len - 750), door(walk ? 800 : 1000));
    }
  }
  // Et rum uden dør (fx en lukket ende) får en dør til naboen
  const hasDoor = (r) => walls.some((w) => w.openings.some((o) => {
    if (o.type !== "door") return false;
    const horiz = Math.abs(w.y1 - w.y2) < 1;
    const x = horiz ? Math.min(w.x1, w.x2) + o.pos : w.x1, y = horiz ? w.y1 : Math.min(w.y1, w.y2) + o.pos;
    return x >= r.x0 - 1 && x <= r.x1 + 1 && y >= r.y0 - 1 && y <= r.y1 + 1;
  }));
  for (const r of rooms) if (!hasDoor(r)) {
    const v = vWalls.find((x) => x.left === r || x.right === r);
    if (v) { const len = Math.abs(v.w.y2 - v.w.y1); addOp(v.w, len / 2, door(800)); }
  }

  // Vinduer – BR18 10 %-reglen (glasareal ≥ 10 % af gulvareal; ca. 75 % af vindueshullet er glas)
  for (const r of rooms) {
    const t = ROOM_TYPES[r.type] || {};
    const net = ((r.x1 - r.x0 - T_INT) * (r.y1 - r.y0 - T_INT)) / 1e6;
    const sides = [];
    if (Math.abs(r.y0 - Y0) < 1) sides.push(["S", S, r.x0, r.x1]);
    if (Math.abs(r.y1 - Y1) < 1) sides.push(["N", Nw, r.x0, r.x1]);
    if (Math.abs(r.x1 - X1) < 1) sides.push(["E", E, r.y0, r.y1]);
    if (Math.abs(r.x0 - X0) < 1) sides.push(["W", Ww, r.y0, r.y1]);
    if (!sides.length || r.type === "gang") continue;
    if (t.wet || r.type === "teknik" || r.type === "walkin") {
      if (r.type === "teknik" || r.type === "walkin") continue;
      const [, w, a, b] = sides[0], c = (a + b) / 2;
      addOp(w, posOn(w, sides[0][0] === "E" || sides[0][0] === "W" ? w.x1 : c, sides[0][0] === "E" || sides[0][0] === "W" ? c : w.y1), window_(r.type === "toilet" ? 500 : 600, 700, 1300));
      continue;
    }
    if (r.type === "entre") continue;
    if (r.type === "garage") {
      const [, w, a, b] = sides[0];
      addOp(w, posOn(w, (a + b) / 2, w.y1), { width: 2500, height: 2100, sill: 0, type: "door" });
      continue;
    }
    let needGlass = net * 0.1 / 0.75 * 1e6; // mm² hul
    // Ophold mod syd: terrassedør først
    const main = sides.find((s) => s[0] === "S") || sides.find((s) => s[0] === "N") || sides[0];
    const ordered = [main, ...sides.filter((s) => s !== main)];
    if (["stue", "alrum", "spis"].includes(r.type) && main[0] === "S") {
      const span = main[3] - main[2];
      if (addOp(main[1], posOn(main[1], main[2] + span * 0.68, Y0), door(1000))) needGlass -= 1000 * 2100 * 0.9;
    }
    for (const [side, w, a, b] of ordered) {
      if (needGlass <= 0) break;
      const span = b - a - T_INT - 600;
      if (span < 600) continue;
      const vert = side === "E" || side === "W";
      const count = span > 3800 && needGlass > 2400 * 1300 ? 2 : 1;
      const width = Math.min(winFor(needGlass / 1300 / count), snap(span / count - 300));
      if (width < 500) continue;
      for (let k = 0; k < count; k++) {
        const c = a + ((k + 1) * (b - a)) / (count + 1);
        if (addOp(w, posOn(w, vert ? w.x1 : c, vert ? c : w.y1), window_(width))) needGlass -= width * 1300;
        else {
          // prøv lidt forskudt, hvis en dør står i vejen
          for (const off of [-900, 900, -1500, 1500]) if (addOp(w, posOn(w, vert ? w.x1 : c + off, vert ? c + off : w.y1), window_(width))) { needGlass -= width * 1300; break; }
        }
      }
    }
  }
  // Sorter åbninger og hold dem inden for væggen
  for (const w of walls) {
    const len = Math.hypot(w.x2 - w.x1, w.y2 - w.y1);
    w.openings = w.openings.filter((o) => o.pos - o.width / 2 >= 0 && o.pos + o.width / 2 <= len).sort((a, b) => a.pos - b.pos);
  }

  const furniture = [];
  for (const r of rooms) furniture.push(...furnish(r, walls, { X0, X1, Y0, Y1, front }));
  const labels = rooms.map((r) => ({ x: Math.round((r.x0 + r.x1) / 2), y: Math.round((r.y0 + r.y1) / 2), text: r.name }));
  return {
    units: "mm", wallHeight: prog.wallHeight, slab: true,
    roof: { ...prog.roof, ridgeAxis: W >= D ? "x" : "y" },
    walls: walls.map(({ side, ...w }) => w),
    labels, furniture,
    rooms: rooms.map(({ type, name, x0, x1, y0, y1 }) => ({ type, name, x0, x1, y0, y1 })),
    meta: { width: W, depth: D, program: prog.rooms.map((r) => r.type), notes: prog.notes, generator: "floorplan",
      spec: { width: p.width, depth: p.depth, area: p.area, autoSize: !p.width, roof: prog.roof, wallHeight: prog.wallHeight, rooms: prog.rooms.map(({ type, area }) => ({ type, area })) } },
  };
}

// ---------------- Møblering ----------------
// Primitiver: {k:"rect",x,y,w,h,r?} {k:"circle",x,y,r} {k:"line",x1,y1,x2,y2}. Alt i modelkoordinater.
function furnish(r, walls, ctx) {
  const t = T_INT / 2 + 50; // afstand fra vægcenterlinje til møbel
  const x0 = r.x0 + t, x1 = r.x1 - t, y0 = r.y0 + t, y1 = r.y1 - t, w = x1 - x0, d = y1 - y0;
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  const out = [];
  const rect = (x, y, ww, hh, rr = 0) => out.push({ k: "rect", x, y, w: ww, h: hh, r: rr });
  const circ = (x, y, rr) => out.push({ k: "circle", x, y, r: rr });
  const line = (a, b, c, e) => out.push({ k: "line", x1: a, y1: b, x2: c, y2: e });
  const bed = (bx, by, bw, bl, headNorth = true) => {
    rect(bx, by, bw, bl, 60);
    const py = headNorth ? by + bl - 450 : by + 100;
    if (bw > 1200) { rect(bx + 100, py, bw / 2 - 150, 350, 80); rect(bx + bw / 2 + 50, py, bw / 2 - 150, 350, 80); }
    else rect(bx + 100, py, bw - 200, 350, 80);
    line(bx, headNorth ? by + bl - 700 : by + 700, bx + bw, headNorth ? by + bl - 700 : by + 700);
  };
  const headNorth = r.band !== "living"; // private rum: sengen står mod ydervæggen mod nord
  switch (r.type) {
    case "sove": {
      const bw = 1800, bl = 2000;
      if (d < bl + 700 && w >= bl + 1000 && d >= bw + 500) { // smalt rum: sengen på tværs med hovedgærdet mod gavlen
        rect(x1 - bl, headNorth ? y1 - bw : y0, bl, bw, 60); rect(x1 - 450, (headNorth ? y1 - bw : y0) + 100, 350, bw / 2 - 150, 80); rect(x1 - 450, (headNorth ? y1 - bw : y0) + bw / 2 + 50, 350, bw / 2 - 150, 80);
        if (w >= bl + 1800) rect(x0, headNorth ? y1 - 600 : y0, 1200, 600);
      } else if (w >= bw + 800 && d >= bl + 700) {
        bed(cx - bw / 2, headNorth ? y1 - bl : y0, bw, bl, headNorth);
        rect(cx - bw / 2 - 500, headNorth ? y1 - 450 : y0, 450, 450, 40); rect(cx + bw / 2 + 50, headNorth ? y1 - 450 : y0, 450, 450, 40);
        if (w >= 3400) rect(x1 - 600, y0 + 1000, 600, Math.min(2400, d - 1500)); // garderobe
      }
      break;
    }
    case "vaerelse": {
      if (d >= 2700) { bed(x1 - 900, headNorth ? y1 - 2000 : y0, 900, 2000, headNorth); }
      else if (w >= 2900) { rect(x1 - 2000, headNorth ? y1 - 900 : y0, 2000, 900, 60); rect(x1 - 450, (headNorth ? y1 - 900 : y0) + 100, 350, 700, 80); }
      if (w >= 2400) { rect(x0, headNorth ? y1 - 700 : y0, 1200, 700); circ(x0 + 600, headNorth ? y1 - 950 : y0 + 950, 220); }
      if (d >= 3200) rect(x0, y0 + 1100, 600, 1200);
      break;
    }
    case "stue": {
      const sw = Math.min(2400, w - 800);
      if (sw >= 1600 && d >= 3000) {
        rect(cx - sw / 2, y1 - 950, sw, 900, 120); rect(cx - sw / 2 + 100, y1 - 950, sw - 200, 250, 60);
        rect(cx - 600, y1 - 950 - 900, 1200, 600, 60);
        rect(cx - 900, y0 + 150, 1800, 400); // tv-møbel mod syd
        circ(x0 + 500, y1 - 500, 300);
      }
      break;
    }
    case "spis": case "alrum": case "koekken": {
      // Køkkenbord langs gavlvæg hvis rummet ligger i en ende, ellers langs bagvæggen
      const atEnd = Math.abs(r.x1 - ctx.X1) < 1 ? "E" : Math.abs(r.x0 - ctx.X0) < 1 ? "W" : null;
      if (r.type !== "spis") {
        if (atEnd && d >= 2600) {
          const kx = atEnd === "E" ? x1 - 600 : x0, len = Math.min(d - 300, 4200);
          rect(kx, y1 - len, 600, len);
          rect(kx + 80, y1 - len + 500, 440, 600, 40); // vask
          for (const [dx, dy] of [[150, 150], [450, 150], [150, 450], [450, 450]]) circ(kx + dx, y1 - len + 1500 + dy, 110); // kogeplade
          rect(kx, y1 - 650, 600, 650); line(kx, y1 - 650, kx + 600, y1); // køleskab
        } else if (w >= 2400) {
          const len = Math.min(w - 300, 3600);
          rect(cx - len / 2, y1 - 600, len, 600);
          rect(cx - len / 2 + 300, y1 - 520, 600, 440, 40);
          for (const [dx, dy] of [[150, 150], [450, 150], [150, 450], [450, 450]]) circ(cx + len / 2 - 900 + dx, y1 - 600 + dy, 110);
        }
        if (r.type === "alrum" && w >= 4000 && d >= 3600) { // køkkenø
          const ix = atEnd === "E" ? x1 - 600 - 1100 - 2000 : atEnd === "W" ? x0 + 600 + 1100 : cx - 1000;
          rect(ix, cy - 450, 2000, 900);
        }
      }
      if ((r.type === "spis" || (r.type === "alrum" && w >= 5200)) && d >= 3000) {
        const tx = r.type === "spis" ? cx : atEnd === "E" ? x0 + 1500 : atEnd === "W" ? x1 - 1500 : x0 + 1500;
        rect(tx - 900, y0 + 900, 1800, 900, 60);
        for (const dx of [-600, 0, 600]) { circ(tx + dx, y0 + 650, 200); circ(tx + dx, y0 + 2050, 200); }
      }
      break;
    }
    case "bad": {
      if (w >= 1600 && d >= 1800) {
        rect(x1 - 900, y1 - 900, 900, 900); line(x1 - 900, y1 - 900, x1, y1); line(x1, y1 - 900, x1 - 900, y1); // bruseniche
        rect(x0 + 100, y1 - 450, 600, 450, 60); // håndvask
        rect(x0 + 150, y0 + 300, 400, 250, 40); out.push({ k: "ellipse", x: x0 + 350, y: y0 + 750, rx: 190, ry: 250 }); // wc
      }
      break;
    }
    case "toilet": {
      if (w >= 900 && d >= 1200) { rect(cx - 200, y1 - 250, 400, 250, 40); out.push({ k: "ellipse", x: cx, y: y1 - 500, rx: 180, ry: 240 }); rect(x0, y0 + 200, 450, 350, 40); }
      break;
    }
    case "bryggers": {
      if (w >= 1300 && d >= 1500) {
        rect(x0, y1 - 600, 600, 600); circ(x0 + 300, y1 - 300, 220);
        rect(x0 + 650, y1 - 600, 600, 600); circ(x0 + 950, y1 - 300, 220);
        if (w >= 2200) rect(x0 + 1300, y1 - 600, Math.min(w - 1300, 1800), 600);
      }
      break;
    }
    case "entre": { if (d >= 1800) rect(x0, y0 + 300, Math.min(w - 900, 1800), 600); break; }
    case "kontor": { if (w >= 1800) { rect(x0, y1 - 750, Math.min(1600, w - 200), 750); circ(x0 + 700, y1 - 1050, 250); } break; }
    case "walkin": { rect(x0, y0, 550, d); if (w >= 1600) rect(x1 - 550, y0, 550, d); break; }
    case "garage": { rect(cx - 900, cy - 2300, 1800, 4600, 300); break; }
  }
  // Hold møbler inde i rummet
  return out.filter((f) => f.k === "line" || f.k === "circle" || f.k === "ellipse" || (f.x >= r.x0 && f.y >= r.y0 && f.x + f.w <= r.x1 && f.y + f.h <= r.y1));
}

// ---------------- Rum-genkendelse (virker på alle modeller, også AI-tegnede og redigerede) ----------------
/** Finder rum som lukkede områder mellem vægge (raster 50 mm). Returnerer [{ name, area (m²), x, y, cells, bbox }]. */
export function detectRooms(m, cell = 50) {
  const ws = (m.walls || []).filter((w) => Math.hypot(w.x2 - w.x1, w.y2 - w.y1) > 1);
  if (!ws.length) return [];
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const w of ws) { minX = Math.min(minX, w.x1, w.x2); minY = Math.min(minY, w.y1, w.y2); maxX = Math.max(maxX, w.x1, w.x2); maxY = Math.max(maxY, w.y1, w.y2); }
  const pad = 600; minX -= pad; minY -= pad; maxX += pad; maxY += pad;
  let c = cell; while (((maxX - minX) / c) * ((maxY - minY) / c) > 600000) c *= 2;
  const nx = Math.ceil((maxX - minX) / c), ny = Math.ceil((maxY - minY) / c);
  const grid = new Uint8Array(nx * ny); // 0 fri, 1 væg, 2 ude, 3+ rum
  for (const w of ws) {
    const t = (w.thickness || (w.type === "ext" ? 300 : 108)) / 2;
    const len = Math.hypot(w.x2 - w.x1, w.y2 - w.y1), ux = (w.x2 - w.x1) / len, uy = (w.y2 - w.y1) / len;
    const ax = Math.min(w.x1, w.x2) - t, bx = Math.max(w.x1, w.x2) + t, ay = Math.min(w.y1, w.y2) - t, by = Math.max(w.y1, w.y2) + t;
    for (let j = Math.max(0, Math.floor((ay - minY) / c)); j <= Math.min(ny - 1, Math.ceil((by - minY) / c)); j++)
      for (let i = Math.max(0, Math.floor((ax - minX) / c)); i <= Math.min(nx - 1, Math.ceil((bx - minX) / c)); i++) {
        const px = minX + (i + 0.5) * c - w.x1, py = minY + (j + 0.5) * c - w.y1;
        const along = px * ux + py * uy, across = -px * uy + py * ux;
        if (along >= -t && along <= len + t && Math.abs(across) <= t + c * 0.5) grid[j * nx + i] = 1;
      }
  }
  const fill = (start, val) => {
    const stack = [start]; let n = 0, sx = 0, sy = 0, bx0 = nx, by0 = ny, bx1 = 0, by1 = 0;
    grid[start] = val;
    while (stack.length) {
      const k = stack.pop(), i = k % nx, j = (k - i) / nx; n++; sx += i; sy += j;
      if (i < bx0) bx0 = i; if (i > bx1) bx1 = i; if (j < by0) by0 = j; if (j > by1) by1 = j;
      for (const q of [i > 0 ? k - 1 : -1, i < nx - 1 ? k + 1 : -1, j > 0 ? k - nx : -1, j < ny - 1 ? k + nx : -1])
        if (q >= 0 && grid[q] === 0) { grid[q] = val; stack.push(q); }
    }
    return { n, sx, sy, bx0, by0, bx1, by1 };
  };
  fill(0, 2);
  const rooms = [];
  let id = 3;
  for (let k = 0; k < grid.length; k++) if (grid[k] === 0) {
    const f = fill(k, Math.min(255, id++));
    const area = (f.n * c * c) / 1e6;
    if (area < 0.6) continue;
    const toX = (i) => minX + (i + 0.5) * c, toY = (j) => minY + (j + 0.5) * c;
    rooms.push({ area: Math.round(area * 10) / 10, x: toX(f.sx / f.n), y: toY(f.sy / f.n), cells: f.n, val: grid[k],
      bbox: { x0: toX(f.bx0), y0: toY(f.by0), x1: toX(f.bx1), y1: toY(f.by1) }, _at: (x, y) => { const i = Math.floor((x - minX) / c), j = Math.floor((y - minY) / c); return i >= 0 && j >= 0 && i < nx && j < ny && grid[j * nx + i] === grid[k]; } });
  }
  // Navngiv rum ud fra tekster/rum i modellen
  const named = [...(m.labels || []).map((l) => ({ x: l.x, y: l.y, text: l.text })), ...(m.rooms || []).map((r) => ({ x: (r.x0 + r.x1) / 2, y: (r.y0 + r.y1) / 2, text: r.name, type: r.type }))];
  for (const r of rooms) {
    const hit = named.find((l) => r._at(l.x, l.y));
    r.name = hit?.text || "Rum";
    r.type = hit?.type || (m.rooms || []).find((q) => q.name === r.name)?.type || null;
    if (hit) { r.lx = hit.x; r.ly = hit.y; }
    else if (r._at(r.x, r.y)) { r.lx = r.x; r.ly = r.y; }
    else { r.lx = (r.bbox.x0 + r.bbox.x1) / 2; r.ly = (r.bbox.y0 + r.bbox.y1) / 2; }
    delete r._at; delete r.val;
  }
  return rooms.sort((a, b) => b.area - a.area);
}

// ---------------- Arkitekt-SVG ----------------
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[ch]);
const FILL = { living: "#fbf5e6", private: "#f3f1ec", wet: "#e8f1f8", corridor: "#f6f6f4", garage: "#eeeeee" };
const fillFor = (type) => {
  if (!type) return FILL.private;
  if (type === "gang" || type === "entre") return FILL.corridor;
  if (type === "garage") return FILL.garage;
  if (ROOM_TYPES[type]?.wet) return FILL.wet;
  return ROOM_TYPES[type]?.band === "living" ? FILL.living : FILL.private;
};

/** Ydermål ud fra ydervæggene (til ydersiden af muren). */
export function outerBox(m) {
  const ext = (m.walls || []).filter((w) => w.type !== "int");
  const ws = ext.length ? ext : m.walls || [];
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const w of ws) {
    const t = (w.thickness || 300) / 2;
    minX = Math.min(minX, Math.min(w.x1, w.x2) - t); maxX = Math.max(maxX, Math.max(w.x1, w.x2) + t);
    minY = Math.min(minY, Math.min(w.y1, w.y2) - t); maxY = Math.max(maxY, Math.max(w.y1, w.y2) + t);
  }
  return { minX, minY, maxX, maxY, w: maxX - minX, d: maxY - minY };
}

/** Nøgletal for planen: bebygget areal, nettoareal, rumliste. */
export function planSummary(m) {
  const ob = outerBox(m), rooms = detectRooms(m);
  const net = rooms.reduce((s, r) => s + r.area, 0);
  return { width: ob.w, depth: ob.d, gross: Math.round((ob.w * ob.d) / 1e5) / 10, net: Math.round(net * 10) / 10, rooms };
}

/** Komplet plantegning som SVG (lys "papir"-stil): vægge med udfyldning, døre med slag, vinduer, rum med navn og m², møbler, målkæder, nordpil, målestok og titelfelt. */
export function planSVG(m, { title = "Plantegning", furniture = true, dims = true, maxWidth = "100%" } = {}) {
  const ob = outerBox(m);
  const rooms = detectRooms(m);
  const S = Math.max(ob.w, ob.d);
  const k = S / 12000; // skalering af tekst/streger, så små og store huse ser ens ud
  const fs = Math.round(210 * Math.max(0.75, k)), lw = Math.max(10, Math.round(14 * k));
  const mL = 1900 * Math.max(0.8, k), mB = 2600 * Math.max(0.8, k), mT = 900 * Math.max(0.8, k), mR = 1100 * Math.max(0.8, k);
  const vx = ob.minX - mL, vy = -(ob.maxY + mT), vw = ob.w + mL + mR, vh = ob.d + mT + mB + (ob.w < 11500 ? fs * 2.2 : 0);
  const Y = (y) => -y;
  const p = [];
  p.push(`<rect x="${vx}" y="${vy}" width="${vw}" height="${vh}" fill="#ffffff"/>`);
  // Rum
  for (const r of rooms) {
    const bb = r.bbox;
    p.push(`<rect x="${bb.x0 - 30}" y="${Y(bb.y1 + 30)}" width="${bb.x1 - bb.x0 + 60}" height="${bb.y1 - bb.y0 + 60}" fill="${fillFor(r.type)}"/>`);
  }
  // Møbler
  if (furniture) {
    const st = `fill="none" stroke="#9aa0a8" stroke-width="${lw * 0.8}"`;
    for (const f of m.furniture || []) {
      if (f.k === "rect") p.push(`<rect x="${f.x}" y="${Y(f.y + f.h)}" width="${f.w}" height="${f.h}" rx="${f.r || 0}" ${st}/>`);
      else if (f.k === "circle") p.push(`<circle cx="${f.x}" cy="${Y(f.y)}" r="${f.r}" ${st}/>`);
      else if (f.k === "ellipse") p.push(`<ellipse cx="${f.x}" cy="${Y(f.y)}" rx="${f.rx}" ry="${f.ry}" ${st}/>`);
      else if (f.k === "line") p.push(`<line x1="${f.x1}" y1="${Y(f.y1)}" x2="${f.x2}" y2="${Y(f.y2)}" ${st}/>`);
    }
  }
  // Vægge: massive stykker mellem åbninger (forlænget ½ tykkelse i enderne, så hjørner lukkes)
  const segs = [], ops = [];
  for (const w of m.walls || []) {
    const len = Math.hypot(w.x2 - w.x1, w.y2 - w.y1); if (len < 1) continue;
    const ux = (w.x2 - w.x1) / len, uy = (w.y2 - w.y1) / len, nx = -uy, ny = ux;
    const t = w.thickness || (w.type === "ext" ? 300 : 108), h = t / 2;
    const pt = (d, s) => [w.x1 + ux * d + nx * s, w.y1 + uy * d + ny * s];
    const poly = (a, b) => { const q = [pt(a, h), pt(b, h), pt(b, -h), pt(a, -h)]; return q.map(([x, y]) => `${Math.round(x)},${Math.round(Y(y))}`).join(" "); };
    const sorted = [...(w.openings || [])].sort((a, b) => a.pos - b.pos);
    let cur = -h;
    for (const o of sorted) { const a = o.pos - o.width / 2; if (a > cur) segs.push({ pts: poly(cur, a), ext: w.type !== "int" }); cur = o.pos + o.width / 2; }
    if (len + h > cur) segs.push({ pts: poly(cur, len + h), ext: w.type !== "int" });
    for (const o of sorted) ops.push({ w, o, ux, uy, nx, ny, h, pt, len });
  }
  for (const s of segs.filter((x) => !x.ext)) p.push(`<polygon points="${s.pts}" fill="#4a4a4a"/>`);
  for (const s of segs.filter((x) => x.ext)) p.push(`<polygon points="${s.pts}" fill="#141414"/>`);
  // Åbninger
  for (const { w, o, ux, uy, nx, ny, h, pt } of ops) {
    const a = o.pos - o.width / 2, b = o.pos + o.width / 2;
    const P = ([x, y]) => `${Math.round(x)},${Math.round(Y(y))}`;
    if (o.type === "door") {
      // Hængsel ved a; døren slår ind i rummet (mod bygningens midte for ydervægge, ellers mod +normal)
      let side = 1;
      if (w.type !== "int") { const c = pt(o.pos, 0), mid = [(ob.minX + ob.maxX) / 2, (ob.minY + ob.maxY) / 2]; side = (mid[0] - c[0]) * nx + (mid[1] - c[1]) * ny > 0 ? 1 : -1; }
      const hinge = pt(a, side * h), tip = [hinge[0] + nx * side * o.width, hinge[1] + ny * side * o.width], end = pt(b, side * h);
      const sweep = (side > 0) === ((ux * ny - uy * nx) > 0) ? 0 : 1;
      const r = o.width;
      if (o.width >= 2200) { // port
        p.push(`<line x1="${P(pt(a, 0)).split(",")[0]}" y1="${P(pt(a, 0)).split(",")[1]}" x2="${P(pt(b, 0)).split(",")[0]}" y2="${P(pt(b, 0)).split(",")[1]}" stroke="#444" stroke-width="${lw}" stroke-dasharray="${lw * 6} ${lw * 4}"/>`);
      } else {
        p.push(`<line x1="${P(hinge).split(",")[0]}" y1="${P(hinge).split(",")[1]}" x2="${P(tip).split(",")[0]}" y2="${P(tip).split(",")[1]}" stroke="#222" stroke-width="${lw * 1.4}"/>`);
        p.push(`<path d="M ${P(tip).replace(",", " ")} A ${r} ${r} 0 0 ${sweep} ${P(end).replace(",", " ")}" fill="none" stroke="#777" stroke-width="${lw * 0.8}" stroke-dasharray="${lw * 3} ${lw * 3}"/>`);
      }
    } else {
      const q = [pt(a, h), pt(b, h), pt(b, -h), pt(a, -h)].map(P).join(" ");
      p.push(`<polygon points="${q}" fill="#ffffff" stroke="#141414" stroke-width="${lw}"/>`);
      for (const s of [0.25, -0.25]) { const l0 = P(pt(a, h * s * 2 * 0.6)), l1 = P(pt(b, h * s * 2 * 0.6)); p.push(`<line x1="${l0.split(",")[0]}" y1="${l0.split(",")[1]}" x2="${l1.split(",")[0]}" y2="${l1.split(",")[1]}" stroke="#2f6fb0" stroke-width="${lw}"/>`); }
    }
  }
  // Rumtekster
  for (const r of rooms) {
    const small = r.area < 4;
    p.push(`<text x="${Math.round(r.lx)}" y="${Math.round(Y(r.ly))}" text-anchor="middle" font-size="${small ? fs * 0.8 : fs}" font-weight="600" fill="#1a1a1a">${esc(r.name)}</text>`);
    p.push(`<text x="${Math.round(r.lx)}" y="${Math.round(Y(r.ly) + fs * 1.15)}" text-anchor="middle" font-size="${fs * 0.8}" fill="#666">${dk(r.area)} m²</text>`);
  }
  // Målkæder
  if (dims) {
    const dimC = "#555", tick = 120 * Math.max(0.8, k);
    const hDim = (xs, y, label = true) => {
      const out = [];
      out.push(`<line x1="${xs[0]}" y1="${Y(y)}" x2="${xs[xs.length - 1]}" y2="${Y(y)}" stroke="${dimC}" stroke-width="${lw * 0.7}"/>`);
      for (const x of xs) out.push(`<line x1="${x - tick}" y1="${Y(y) + tick}" x2="${x + tick}" y2="${Y(y) - tick}" stroke="${dimC}" stroke-width="${lw}"/>`, `<line x1="${x}" y1="${Y(y) - tick * 1.6}" x2="${x}" y2="${Y(y) + tick * 1.6}" stroke="${dimC}" stroke-width="${lw * 0.5}"/>`);
      if (label) for (let i = 1; i < xs.length; i++) { const len = xs[i] - xs[i - 1]; if (len < 500) continue; out.push(`<text x="${(xs[i] + xs[i - 1]) / 2}" y="${Y(y) - tick * 0.9}" text-anchor="middle" font-size="${fs * 0.72}" fill="${dimC}">${Math.round(len)}</text>`); }
      return out.join("");
    };
    const vDim = (ys, x) => {
      const out = [];
      out.push(`<line x1="${x}" y1="${Y(ys[0])}" x2="${x}" y2="${Y(ys[ys.length - 1])}" stroke="${dimC}" stroke-width="${lw * 0.7}"/>`);
      for (const y of ys) out.push(`<line x1="${x - tick}" y1="${Y(y) + tick}" x2="${x + tick}" y2="${Y(y) - tick}" stroke="${dimC}" stroke-width="${lw}"/>`, `<line x1="${x - tick * 1.6}" y1="${Y(y)}" x2="${x + tick * 1.6}" y2="${Y(y)}" stroke="${dimC}" stroke-width="${lw * 0.5}"/>`);
      for (let i = 1; i < ys.length; i++) { const len = ys[i] - ys[i - 1]; if (len < 500) continue; const cy = Y((ys[i] + ys[i - 1]) / 2); out.push(`<text x="${x - tick * 0.9}" y="${cy}" text-anchor="middle" font-size="${fs * 0.72}" fill="${dimC}" transform="rotate(-90 ${x - tick * 0.9} ${cy})">${Math.round(len)}</text>`); }
      return out.join("");
    };
    // Indervægge der rammer syd- og vestfacaden → kæde af rummål
    const ints = (m.walls || []).filter((w) => w.type === "int");
    const xsS = [ob.minX, ...ints.filter((w) => Math.abs(w.x1 - w.x2) < 1 && Math.min(w.y1, w.y2) <= ob.minY + 400).map((w) => w.x1), ob.maxX].sort((a, b) => a - b);
    const ysW = [ob.minY, ...ints.filter((w) => Math.abs(w.y1 - w.y2) < 1 && Math.min(w.x1, w.x2) <= ob.minX + 400).map((w) => w.y1), ob.maxY].sort((a, b) => a - b);
    const off1 = 700 * Math.max(0.8, k), off2 = 1350 * Math.max(0.8, k);
    if (xsS.length > 2) p.push(hDim(xsS, ob.minY - off1));
    p.push(hDim([ob.minX, ob.maxX], ob.minY - off2));
    if (ysW.length > 2) p.push(vDim(ysW, ob.minX - off1));
    p.push(vDim([ob.minY, ob.maxY], ob.minX - off2));
    // Nord-kæde (rum mod nord)
    const xsN = [ob.minX, ...ints.filter((w) => Math.abs(w.x1 - w.x2) < 1 && Math.max(w.y1, w.y2) >= ob.maxY - 400).map((w) => w.x1), ob.maxX].sort((a, b) => a - b);
    if (xsN.length > 2) p.push(hDim(xsN, ob.maxY + off1 * 0.75));
  }
  // Nordpil
  const na = 380 * Math.max(0.8, k), nxp = ob.maxX + mR * 0.55, nyp = ob.maxY - na;
  p.push(`<g transform="translate(${nxp} ${Y(nyp)})"><circle r="${na}" fill="none" stroke="#333" stroke-width="${lw}"/><path d="M0 ${-na * 0.85} L${na * 0.38} ${na * 0.55} L0 ${na * 0.25} L${-na * 0.38} ${na * 0.55} Z" fill="#141414"/><text y="${-na * 1.15}" text-anchor="middle" font-size="${fs * 0.85}" font-weight="700" fill="#141414">N</text></g>`);
  // Målestok 0–5 m
  const stack = ob.w < 11500; // smalle huse: titel under målestokken
  const sbY = ob.minY - mB * (stack ? 0.62 : 0.78), sb0 = ob.minX;
  for (let i = 0; i < 5; i++) p.push(`<rect x="${sb0 + i * 1000}" y="${Y(sbY) - 60}" width="1000" height="120" fill="${i % 2 ? "#ffffff" : "#141414"}" stroke="#141414" stroke-width="${lw * 0.6}"/>`);
  p.push(`<text x="${sb0}" y="${Y(sbY) + fs * 1.2}" font-size="${fs * 0.7}" fill="#555">0</text><text x="${sb0 + 5000}" y="${Y(sbY) + fs * 1.2}" text-anchor="middle" font-size="${fs * 0.7}" fill="#555">5 m</text>`);
  // Titelfelt
  const net = rooms.reduce((s, r) => s + r.area, 0);
  const tx = ob.maxX, ty = stack ? sbY - fs * 2.6 : sbY;
  p.push(`<text x="${tx}" y="${Y(ty) - fs * 0.3}" text-anchor="end" font-size="${fs * 1.1}" font-weight="700" fill="#141414">${esc(title)}</text>`);
  p.push(`<text x="${tx}" y="${Y(ty) + fs * 0.95}" text-anchor="end" font-size="${fs * 0.75}" fill="#555">Ydermål ${dk(ob.w / 1000, 2)} × ${dk(ob.d / 1000, 2)} m · bebygget ${dk((ob.w * ob.d) / 1e6)} m² · netto ${dk(net)} m²</text>`);
  p.push(`<line x1="${tx - Math.min(ob.w * 0.42, 5200 * Math.max(0.8, k))}" y1="${Y(ty) + fs * 0.25}" x2="${tx}" y2="${Y(ty) + fs * 0.25}" stroke="#D4AF37" stroke-width="${lw * 1.6}"/>`);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${Math.round(vx)} ${Math.round(vy)} ${Math.round(vw)} ${Math.round(vh)}" style="width:${maxWidth};height:auto;display:block;background:#fff;border-radius:10px" font-family="system-ui,-apple-system,Segoe UI,Helvetica,Arial,sans-serif" role="img" aria-label="${esc(title)}">${p.join("")}</svg>`;
}

/** Rumskema som HTML-tabel. */
export function roomTableHTML(m) {
  const s = planSummary(m);
  const rows = s.rooms.map((r) => `<tr><td>${esc(r.name)}</td><td style="text-align:right">${dk(r.area)} m²</td></tr>`).join("");
  return `<table class="room-table"><thead><tr><th>Rum</th><th style="text-align:right">Netto</th></tr></thead><tbody>${rows}</tbody><tfoot><tr><td><b>I alt netto</b></td><td style="text-align:right"><b>${dk(s.net)} m²</b></td></tr><tr><td>Bebygget (ydermål)</td><td style="text-align:right">${dk(s.gross)} m²</td></tr></tfoot></table>`;
}

/** Find rumtype ud fra et ord i en sætning ("stuen", "køkkenet", "værelse 2"). */
export function roomTypeIn(text) {
  const s = " " + String(text || "").toLowerCase() + " ";
  for (const [type, pat] of PATTERNS) if (new RegExp(pat.replace(/\(\?:n\|r\)\?/, "(?:n|r|t|et|en)?")).test(s)) return type;
  if (/køkkenet/.test(s)) return "koekken";
  if (/badet/.test(s)) return "bad";
  return null;
}

/** Ret et eksisterende program med ord: "gør stuen større", "tilføj et kontor", "fjern toilettet", "huset skal være 14×9 m". */
export function applyEdit(program, text) {
  const s = String(text || "").toLowerCase();
  const prog = { ...program, rooms: (program.rooms || []).map((r) => ({ ...r })), notes: [] };
  const changes = [];
  const dims = parseProgram(s);
  if (dims.width) { prog.width = dims.width; prog.depth = dims.depth; prog.autoSize = false; changes.push(`ydermål ${dk(dims.width / 1000)} × ${dk(dims.depth / 1000)} m`); }
  if (dims.roof) { prog.roof = { ...(prog.roof || {}), ...dims.roof }; changes.push("tag"); }
  const type = roomTypeIn(s.replace(/\d+(?:[.,]\d+)?\s*[x×]\s*\d+(?:[.,]\d+)?/, ""));
  const nr = +(s.match(/(?:værelse|bad|toilet)\s*(\d)/)?.[1] || 0);
  const pick = () => { const list = prog.rooms.filter((r) => r.type === type); return nr ? list[nr - 1] || list[list.length - 1] : list[0]; };
  if (/tilføj|tilfoej|ekstra|et til|en til|plads til/.test(s) && type) {
    const n = NUM[s.match(new RegExp(`(?:tilføj|ekstra)\\s+${N}`))?.[1]] || +(s.match(/tilføj\s+(\d)/)?.[1] || 1);
    for (let i = 0; i < n; i++) prog.rooms.push({ type });
    changes.push(`${n > 1 ? n + " × " : ""}${ROOM_TYPES[type].name.toLowerCase()} tilføjet`);
    if (!dims.width && prog.autoSize !== false) { prog.width = undefined; prog.depth = undefined; }
  } else if (/fjern|slet|uden|drop/.test(s) && type) {
    const r = pick(); if (r) { prog.rooms.splice(prog.rooms.indexOf(r), 1); changes.push(`${r.name || ROOM_TYPES[type].name} fjernet`); }
  } else if (/større|bredere|længere|mere plads|udvid/.test(s) && type) {
    const r = pick(); if (r) { const pct = +(s.match(/(\d+)\s*%/)?.[1] || 0); const m2 = +(s.match(/(\d+(?:[.,]\d+)?)\s*(?:m2|m²|kvm)/)?.[1]?.replace(",", ".") || 0);
      r.area = m2 > 1 && !/større med|\+/.test(s) ? m2 : (r.area || ROOM_TYPES[type].area) * (pct ? 1 + pct / 100 : m2 ? 1 : 1.35) + (/større med|\+/.test(s) ? m2 : 0); changes.push(`${r.name || ROOM_TYPES[type].name} større`); }
  } else if (/mindre|smallere|kortere/.test(s) && type) {
    const r = pick(); if (r) { const pct = +(s.match(/(\d+)\s*%/)?.[1] || 0); r.area = (r.area || ROOM_TYPES[type].area) * (pct ? 1 - pct / 100 : 0.75); changes.push(`${r.name || ROOM_TYPES[type].name} mindre`); }
  }
  // Navne genberegnes
  for (const r of prog.rooms) delete r.name;
  return { program: prog, changes };
}

/** Fra tekst til model: program (regex, evt. hjulpet af AI) → planløsning. */
export function planFromText(text, aiProgram = null) {
  const base = parseProgram(text);
  const merged = { ...base };
  if (aiProgram) {
    if (!merged.width && aiProgram.width) { merged.width = aiProgram.width; merged.depth = aiProgram.depth; }
    if (!merged.area && aiProgram.area) merged.area = aiProgram.area;
    if (!merged.rooms.length && aiProgram.rooms?.length) merged.rooms = aiProgram.rooms;
    merged.roof ||= aiProgram.roof;
  }
  return layoutPlan(merged);
}

/** Prompt til sprogmodellen: kun rumprogram, aldrig geometri. */
export const PROGRAM_PROMPT = `Du læser en beskrivelse af en bolig og svarer KUN med JSON:
{"bredde_m":12,"dybde_m":9,"areal_m2":null,"tag":"gable|hip|flat|mono","rum":[{"type":"stue|alrum|koekken|spis|sove|vaerelse|bad|toilet|bryggers|entre|kontor|walkin|teknik|garage","areal_m2":null}]}
Brug null når noget ikke er nævnt. Gæt ikke mål. Én linje pr. rum (2 værelser = 2 linjer). "Familie med 2 børn" betyder soveværelse + 2 værelser.`;

export function programFromAI(json) {
  try {
    const j = typeof json === "string" ? JSON.parse(json.match(/\{[\s\S]*\}/)?.[0] || "{}") : json || {};
    const out = { rooms: [] };
    if (+j.bredde_m > 3 && +j.dybde_m > 3) { out.width = snap(Math.max(+j.bredde_m, +j.dybde_m) * 1000); out.depth = snap(Math.min(+j.bredde_m, +j.dybde_m) * 1000); }
    if (+j.areal_m2 > 15) out.area = +j.areal_m2;
    if (["gable", "hip", "flat", "mono"].includes(j.tag)) out.roof = { type: j.tag };
    for (const r of Array.isArray(j.rum) ? j.rum.slice(0, 16) : []) if (ROOM_TYPES[r?.type]) out.rooms.push({ type: r.type, area: +r.areal_m2 > 1 ? +r.areal_m2 : undefined });
    return out;
  } catch { return null; }
}
