// Planmotor: rumprogram (navn + m²) → planløsning → CAD-model (vægge, døre, vinduer) + rum, mål og møbler → SVG.
// AI'en beskriver kun rummene; geometrien laves her deterministisk, så tegningen altid hænger sammen
// (lukkede ydervægge, døre der fører ind i rummene, vinduer på ydervægge, rigtige mål og m²).
// Alle mål i millimeter. Rene funktioner, så det kan testes eksakt (node --test).

const EXT = 300, INT = 108, H = 2600;

// Rumtyper: standard-m², zone (A = privat side mod nord, B = fælles side mod syd), sortering i zonen.
export const ROOM_TYPES = {
  entre:        { navn: "Entré", m2: 6, zone: "B", order: 0, beboelse: false },
  bryggers:     { navn: "Bryggers", m2: 7, zone: "B", order: 1, beboelse: false },
  toilet:       { navn: "Toilet", m2: 3, zone: "B", order: 2, beboelse: false },
  koekken:      { navn: "Køkken", m2: 15, zone: "B", order: 3, beboelse: true },
  alrum:        { navn: "Køkken-alrum", m2: 40, zone: "B", order: 4, beboelse: true },
  spisestue:    { navn: "Spisestue", m2: 14, zone: "B", order: 5, beboelse: true },
  stue:         { navn: "Stue", m2: 30, zone: "B", order: 6, beboelse: true },
  udestue:      { navn: "Udestue", m2: 14, zone: "B", order: 7, beboelse: true },
  bad:          { navn: "Bad", m2: 7, zone: "A", order: 0, beboelse: false },
  depot:        { navn: "Depot", m2: 4, zone: "A", order: 1, beboelse: false },
  kontor:       { navn: "Kontor", m2: 9, zone: "A", order: 2, beboelse: true },
  vaerelse:     { navn: "Værelse", m2: 11, zone: "A", order: 3, beboelse: true },
  sovevaerelse: { navn: "Soveværelse", m2: 14, zone: "A", order: 4, beboelse: true },
  gang:         { navn: "Gang", m2: 0, zone: "C", order: 0, beboelse: false },
};

/** Gæt rumtype ud fra et dansk navn. */
export function roomType(name = "") {
  const n = String(name).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/æ/g, "ae").replace(/ø/g, "oe").replace(/å/g, "aa");
  const t = [
    [/alrum|koekken.?alrum|kokken.?alrum|familierum/, "alrum"], [/koekken|kokken|kitchen/, "koekken"],
    [/badevaer|^bad|bad\b|bath/, "bad"], [/sove|master|foraeldre/, "sovevaerelse"], [/vaerelse|varelse|boerne|borne|room/, "vaerelse"], [/toilet|gaeste.?wc|^wc/, "toilet"], [/bryggers|vaskerum|grovkoekken/, "bryggers"],
    [/entre|indgang|hall/, "entre"], [/kontor|arbejds|office/, "kontor"], [/depot|opbevaring|skab/, "depot"],
    [/spise/, "spisestue"], [/udestue|orangeri|vinterhave/, "udestue"], [/stue|opholds|living/, "stue"], [/gang|korridor/, "gang"],
  ].find(([re]) => re.test(n));
  return t ? t[1] : "vaerelse";
}

const r10 = (v) => Math.round(v / 10) * 10;          // afrund til cm
const dk = (v, d = 1) => Number(v).toFixed(d).replace(".", ",");

/** Normalisér et rumprogram fra AI'en/brugeren: [{navn, m2?, type?}] → rum med type og m². */
export function normalizeProgram(p = {}) {
  const rum = (Array.isArray(p) ? p : p.rum || p.rooms || [])
    .map((r) => (typeof r === "string" ? { navn: r } : r))
    .filter((r) => r && (r.navn || r.name || r.type))
    .flatMap((r) => {
      const type = ROOM_TYPES[r.type] ? r.type : roomType(r.navn || r.name || r.type);
      const n = Math.max(1, Math.min(8, parseInt(r.antal || r.count || 1, 10) || 1));
      const m2 = Math.max(2, Math.min(120, Number(String(r.m2 ?? r.areal ?? "").replace(",", ".")) || ROOM_TYPES[type].m2));
      return Array.from({ length: n }, (_, i) => ({ navn: (r.navn || r.name || ROOM_TYPES[type].navn) + (n > 1 ? ` ${i + 1}` : ""), type, m2 }));
    })
    .filter((r) => r.type !== "gang")
    .slice(0, 16);
  if (!rum.length) throw new Error("Rumprogrammet er tomt – skriv hvilke rum huset skal have");
  return { _norm: true, keepOrder: !!p.keepOrder, rum, bredde: num(p.bredde), dybde: num(p.dybde), tag: p.tag || p.roof || "gable", haeldning: num(p.haeldning) || 25, navn: p.navn || p.titel || "", indgang: p.indgang === "midt" ? "midt" : "" };
}
const num = (v) => { const n = Number(String(v ?? "").replace(",", ".")); return Number.isFinite(n) && n > 0 ? n : 0; };

/** Prompt til AI'en: beskrivelse → rumprogram (geometrien laves af motoren, ikke af AI'en). */
export const PROGRAM_PROMPT = `Du laver rumprogrammer til plantegninger. Svar KUN med JSON:
{"navn":"…","rum":[{"navn":"Stue","m2":28},{"navn":"Værelse","antal":2}],"bredde":0,"dybde":0,"tag":"gable","haeldning":25}
Brug danske rumnavne (Entré, Køkken, Køkken-alrum, Stue, Spisestue, Soveværelse, Værelse, Bad, Toilet, Bryggers, Kontor, Depot, Udestue). m2 er valgfri. bredde/dybde i meter kun hvis brugeren nævner husets mål. tag: gable (saddeltag), hip (valm), mono (ensidig), flat.
Hvis det IKKE er en bygning med rum (fx carport, skur, garage, overdækning), svar {"rum":[]}.
Får du et eksisterende rumprogram og en ændring, så returnér HELE det nye rumprogram.`;

/** Placér rummene: privat bånd mod nord, gang i midten, fælles bånd mod syd. Returnerer rektangler i mm. */
export function layoutProgram(prog) {
  const p = prog._norm ? prog : normalizeProgram(prog);
  const byType = (a, b) => (p.keepOrder ? 0 : ROOM_TYPES[a.type].order - ROOM_TYPES[b.type].order);   // brugerens rækkefølge ved træk og slip
  // Plantype "midt": entréen ligger midt på langsiden i soverumsbåndet (indgang fra den modsatte side af stue og terrasse)
  const midt = p.indgang === "midt" && p.rum.some((r) => r.type === "entre") && p.rum.filter((r) => ROOM_TYPES[r.type].zone === "A").length >= 2;
  const A = p.rum.filter((r) => ROOM_TYPES[r.type].zone === "A").sort(byType);
  const B = p.rum.filter((r) => ROOM_TYPES[r.type].zone === "B" && !(midt && r.type === "entre")).sort(byType);
  if (midt) { const e = p.rum.find((r) => r.type === "entre"); A.splice(Math.ceil(A.length / 2), 0, { ...e, m2: Math.max(e.m2, 6), zone: "A" }); }
  const sum = (xs) => xs.reduce((s, r) => s + r.m2, 0);
  const two = A.length && B.length;
  const corridor = two && A.length >= 2 ? 1400 : 0;   // 1,30 m fri bredde mellem væggene: gang med døre i siden (BR18 § 210)
  let dA = A.some((r) => r.type === "sovevaerelse") ? 4000 : 3700;
  let dB = B.some((r) => r.type === "alrum") ? 5200 : 4600;
  if (!two) { dA = dB = Math.max(3600, Math.min(9000, Math.sqrt(sum(two ? [] : A.length ? A : B) * 1e6 / 2.2))); }
  // Små servicerum (entré, toilet, bryggers) stables i en søjle ved gavlen, så de ikke bliver smalle "rør"
  const SERVICE = ["entre", "toilet", "bryggers"];
  const svc = two && corridor ? B.filter((r) => SERVICE.includes(r.type)) : [];
  const useCol = svc.length >= 2;
  const Bmain = useCol ? B.filter((r) => !SERVICE.includes(r.type)) : B;
  const colW = useCol ? r10(Math.max(2200, Math.min(3400, sum(svc) * 1e6 / dB))) : 0;
  // Længden styres af det bånd der kræver mest plads
  let L = r10(Math.max(A.length ? sum(A) * 1e6 / dA : 0, B.length ? (sum(Bmain) * 1e6 / dB) + colW : 0, 5000));
  if (p.bredde) L = r10(p.bredde * (p.bredde < 100 ? 1000 : 1));       // bredde i m eller mm
  if (p.dybde && two) {                                                   // fordel ønsket dybde på båndene
    const D0 = (p.dybde < 100 ? p.dybde * 1000 : p.dybde) - corridor;
    const f = D0 / (dA + dB); dA = r10(dA * f); dB = r10(dB * f);
  } else if (two) {
    // Det "lette" bånd gøres mindre dybt, så rummene kommer tæt på de ønskede m² (men aldrig under 3 m)
    dA = r10(Math.max(3000, Math.min(dA, sum(A) * 1e6 / L)));
    const bLen = L - colW; if (Bmain.length) dB = r10(Math.max(svc.length > 2 && useCol ? 4300 : 3600, Math.min(dB, sum(Bmain) * 1e6 / bLen)));
  }
  const rooms = [];
  const band = (list, y0, d, x0 = 0) => {
    const tot = sum(list); let x = x0; const len = L - x0;
    // Entréen skal være mindst 1,0 m bred indvendig (BR18 § 209); det, den mangler, tages fra det største rum
    const W = list.map((r) => len * r.m2 / tot), ie = list.findIndex((r) => r.type === "entre"), st = W.indexOf(Math.max(...W)); if (ie >= 0 && list.length > 1 && ie !== st && W[ie] < 1400 && W[st] > 3000) { W[st] -= 1400 - W[ie]; W[ie] = 1400; }
    list.forEach((r, i) => {
      const w = i === list.length - 1 ? L - x : r10(W[i]);
      rooms.push({ ...r, x, y: y0, w, d });
      x += w;
    });
  };
  if (two) {
    band(A, 0, dA);
    if (corridor) rooms.push({ navn: "Gang", type: "gang", m2: 0, x: 0, y: dA, w: L, d: corridor });
    const yB = dA + corridor;
    if (useCol) {
      // entré øverst (mod gangen), derefter toilet, bryggers nederst; mindst 1,4 m dybe
      const order = ["entre", "toilet", "bryggers"];
      const col = [...svc].sort((a, b) => order.indexOf(a.type) - order.indexOf(b.type));
      let raw = col.map((r) => Math.max(1400, r.m2 * 1e6 / colW)); const f = dB / raw.reduce((a, b) => a + b, 0);
      raw = raw.map((v) => r10(v * f)); const ei = col.findIndex((r) => r.type === "entre"); if (ei >= 0 && raw[ei] < 1500 && raw.length > 1) { const rest = dB - raw[ei], ny = dB - 1500; raw = raw.map((v, i) => (i === ei ? 1500 : r10((v * ny) / rest))); }   // plads til 1,30 m i entréen, når der er døre i siden (BR18 § 210)
      let y = yB;
      col.forEach((r, i) => { const d = i === col.length - 1 ? yB + dB - y : raw[i]; rooms.push({ ...r, x: 0, y, w: colW, d, col: true }); y += d; });
      if (Bmain.length) band(Bmain, yB, dB, colW);
    } else band(B, yB, dB);
  } else band(A.length ? A : B, 0, dA);
  const D = two ? dA + corridor + dB : dA;
  return { L, D, dA, dB, corridor, rooms, two: !!two, tag: p.tag, haeldning: p.haeldning, navn: p.navn };
}

/** Nettoareal: rektanglet minus halvdelen af væggene rundt om. */
function netArea(r, L, D) {
  const side = (onEdge) => (onEdge ? EXT / 2 : INT / 2);
  const w = r.w - side(r.x === 0) - side(r.x + r.w === L), d = r.d - side(r.y === 0) - side(r.y + r.d === D);
  return Math.round((w * d) / 1e4) / 100;
}

/** Rumprogram → komplet CAD-model (samme format som resten af Tegning: vægge med åbninger, tag, labels) + rum. */
export function programToModel(prog) {
  const lay = layoutProgram(prog._norm ? prog : normalizeProgram(prog));
  const { L, D, rooms } = lay;
  const walls = [
    { x1: 0, y1: 0, x2: L, y2: 0, thickness: EXT, type: "ext", side: "N", openings: [] },
    { x1: L, y1: 0, x2: L, y2: D, thickness: EXT, type: "ext", side: "E", openings: [] },
    { x1: L, y1: D, x2: 0, y2: D, thickness: EXT, type: "ext", side: "S", openings: [] },
    { x1: 0, y1: D, x2: 0, y2: 0, thickness: EXT, type: "ext", side: "W", openings: [] },
  ];
  // Indervægge: rummenes øvre og venstre kanter, samlet til sammenhængende vægge
  const merge = (segs) => {
    const out = []; segs.sort((a, b) => a.k - b.k || a.a - b.a);
    for (const sg of segs) { const last = out[out.length - 1]; if (last && last.k === sg.k && sg.a <= last.b + 1) last.b = Math.max(last.b, sg.b); else out.push({ ...sg }); }
    return out;
  };
  const hs = merge(rooms.filter((r) => r.y > 0).map((r) => ({ k: r.y, a: r.x, b: r.x + r.w })));
  const vs = merge(rooms.filter((r) => r.x > 0 && r.type !== "gang").map((r) => ({ k: r.x, a: r.y, b: r.y + r.d })));
  for (const h of hs) walls.push({ x1: h.a, y1: h.k, x2: h.b, y2: h.k, thickness: INT, type: "int", openings: [] });
  for (const v of vs) walls.push({ x1: v.k, y1: v.a, x2: v.k, y2: v.b, thickness: INT, type: "int", openings: [] });
  // Hjælpere: find væggen der ligger på en given linje og omregn x/y til "pos" langs væggen
  const hWall = (y, x = null) => walls.find((w) => w.y1 === y && w.y2 === y && (x === null || (Math.min(w.x1, w.x2) <= x && Math.max(w.x1, w.x2) >= x)));
  const vWall = (x, y0, y1) => walls.find((w) => w.x1 === x && w.x2 === x && Math.min(w.y1, w.y2) <= y0 && Math.max(w.y1, w.y2) >= y1);
  const posOn = (w, x, y) => (w.y1 === w.y2 ? Math.abs(x - w.x1) : Math.abs(y - w.y1));
  const free = (w, pos, width) => (w.openings || []).every((o) => Math.abs(o.pos - pos) >= (o.width + width) / 2 + 150);
  const add = (w, pos, o) => { if (w && free(w, pos, o.width)) { w.openings.push({ pos: Math.round(pos), ...o }); return true; } return false; };

  // Døre fra hvert rum til gangen (eller til fællesrummet når der ikke er gang)
  for (const r of rooms) {
    if (r.type === "gang") continue;
    const zoneA = (r.zone || ROOM_TYPES[r.type].zone) === "A";
    let w = null, y = 0;
    if (r.col && r.type !== "entre") {
      // Søjlerum: toilet → entré (væggen ovenover), bryggers → nabo-rummet mod øst
      if (r.type === "toilet" || !rooms.some((x) => x.x === r.x + r.w && x.y <= r.y + r.d / 2 && x.y + x.d >= r.y + r.d / 2)) {
        const wt = hWall(r.y, r.x + r.w / 2); if (wt) add(wt, posOn(wt, r.x + Math.min(r.w / 2, 900), r.y), { width: 900, height: 2100, sill: 0, type: "door", into: [0, 1], room: r.navn });
      } else {
        const wv = vWall(r.x + r.w, r.y + 100, r.y + r.d - 100); if (wv) add(wv, posOn(wv, r.x + r.w, r.y + r.d / 2), { width: 900, height: 2100, sill: 0, type: "door", into: [-1, 0], room: r.navn });
      }
      continue;
    }
    if (lay.two) { y = zoneA ? r.y + r.d : r.y; w = hWall(y, r.x + r.w / 2); }
    const open = ["stue", "alrum", "spisestue"].includes(r.type) && lay.corridor;
    const width = open ? 1200 : r.type === "depot" ? 800 : 900;   // 900 mm murhul giver 0,77 m fri passage (BR18 § 208)
    if (w) {
      let xs = [r.x + Math.min(r.w / 2, width / 2 + 450), r.x + r.w / 2, r.x + r.w - width / 2 - 450];
      if (r.x === 0 && !rooms.some((q) => q.type === "entre")) xs = xs.reverse();      // hold fri af hoveddøren for enden af gangen
      // into = retningen døren slår ind i rummet (rum i den nordlige zone ligger ved mindre y).
      for (const x of xs) if (x - width / 2 >= r.x + 100 && x + width / 2 <= r.x + r.w - 100 && add(w, posOn(w, x, y), { width, height: 2100, sill: 0, type: "door", into: [0, zoneA ? -1 : 1], ...(open ? { open: true } : {}), room: r.navn })) break;
    } else if (r.x > 0) {                                                   // ét bånd: dør i skillevæggen til naboen
      const wv = vWall(r.x, r.y, r.y + r.d);
      if (wv) add(wv, posOn(wv, r.x, r.y + r.d / 2), { width, height: 2100, sill: 0, type: "door", into: [1, 0], room: r.navn });
    }
  }
  // Hoveddør: i entréen mod syd – ellers for enden af gangen mod vest – ellers i første rum mod syd
  const entre = rooms.find((r) => r.type === "entre"), gang = rooms.find((r) => r.type === "gang");
  const S = walls[2], W = walls[3];
  if (entre && entre.zone === "A" && entre.y === 0) add(walls[0], posOn(walls[0], entre.x + entre.w / 2, 0), { width: 1000, height: 2100, sill: 0, type: "door", front: true, into: [0, 1], room: entre.navn });
  else if (entre && entre.col) add(W, posOn(W, 0, entre.y + entre.d / 2), { width: 1000, height: 2100, sill: 0, type: "door", front: true, into: [1, 0], room: entre.navn });
  else if (entre && entre.y + entre.d === D) add(S, posOn(S, entre.x + entre.w / 2, D), { width: 1000, height: 2100, sill: 0, type: "door", front: true, into: [0, -1], room: entre.navn });
  else if (gang) add(W, posOn(W, 0, gang.y + gang.d / 2), { width: 1000, height: 2100, sill: 0, type: "door", front: true, into: [1, 0], room: "Gang" });
  else { const f = rooms.find((r) => r.y + r.d === D) || rooms[0]; add(S, posOn(S, f.x + f.w / 2, D), { width: 1000, height: 2100, sill: 0, type: "door", front: true, into: [0, -1], room: f.navn }); }

  // Vinduer: ca. 10 % af gulvarealet som glas i beboelsesrum (BR18-tommelfingerregel for dagslys), på ydervæggene
  for (const r of rooms) {
    const t = ROOM_TYPES[r.type];
    const edges = [];
    if (r.y === 0) edges.push({ w: walls[0], a: r.x, b: r.x + r.w, fixed: 0, horiz: true });
    if (r.y + r.d === D) edges.push({ w: S, a: r.x, b: r.x + r.w, fixed: D, horiz: true });
    if (r.x === 0) edges.push({ w: W, a: r.y, b: r.y + r.d, fixed: 0, horiz: false });
    if (r.x + r.w === L) edges.push({ w: walls[1], a: r.y, b: r.y + r.d, fixed: L, horiz: false });
    if (!edges.length || r.type === "gang") continue;
    edges.sort((e1, e2) => (e2.b - e2.a) - (e1.b - e1.a));
    // Stuer og alrum får terrassedør (glasdør) mod syd – så bred, at den og ét vindue giver dagslys nok i store rum
    const lys = netArea(r, L, D) * 0.107; let doerglas = 0;
    if (["stue", "alrum", "udestue"].includes(r.type)) {
      const e = edges.find((x) => x.w === S);
      const bred = Math.max(1800, Math.min(3600, Math.floor((e ? e.b - e.a - 1200 : 0) / 100) * 100, Math.ceil((((lys - 0.88) * 1e6) / 1900 + 310) / 100) * 100));
      if (e && add(S, posOn(S, (e.a + e.b) / 2, D), { width: bred, height: 2100, sill: 0, type: "window", terrasse: true, room: r.navn })) doerglas = (bred - 310) * 1900 / 1e6;
    }
    if (["bad", "toilet"].includes(r.type)) { const e = edges[0]; const c = (e.a + e.b) / 2; add(e.w, e.horiz ? posOn(e.w, c, e.fixed) : posOn(e.w, e.fixed, c), { width: 600, height: 600, sill: 1500, type: "window", room: r.navn }); continue; }
    if (!t.beboelse && r.type !== "entre") continue;
    const need = Math.max(1, Math.ceil((lys - doerglas) / (1.2 * 1.2 * 0.61)));   // rent glas ≥ 10 % af gulvet (BR18 § 379): karm og ramme er trukket fra
    let placed = 0;
    for (const e of edges) {
      const len = e.b - e.a, k = Math.max(0, Math.min(need - placed, Math.max(len >= 1100 ? 1 : 0, Math.min(Math.floor((len - 300) / 1800), Math.floor(len / 1350) - 1)))), mangler = placed + k < need && k ? Math.ceil((((lys - doerglas - placed * 0.88) / k) * 1000 + 310) / 100) * 100 : 1200, vb = Math.min(Math.max(1200, Math.min(2400, mangler)), Math.floor((len / Math.max(1, k) - 500) / 100) * 100);   // ét bredere vindue, når der ikke er plads til to
      for (let i = 1; i <= k; i++) {
        const c = e.a + (len * i) / (k + 1);
        for (const f of [0, 1600, -1600, 2000, -2000, 2400, -2400, 2800, -2800]) { const c1 = c + f; if (c1 < e.a + vb / 2 + 150 || c1 > e.b - vb / 2 - 150) continue; if (add(e.w, e.horiz ? posOn(e.w, c1, e.fixed) : posOn(e.w, e.fixed, c1), { width: vb, height: 1200, sill: 900, type: "window", room: r.navn })) { placed += vb > 1200 ? (vb - 310) / 890 : 1; break; } }   // ved siden af terrassedøren, når midten er optaget
      }
      if (placed >= need || placed * 0.88 + doerglas >= lys) break;
    }
  }
  for (const w of walls) w.openings.sort((a, b) => a.pos - b.pos);
  const out = rooms.map((r) => ({ navn: r.navn, type: r.type, x: r.x, y: r.y, w: r.w, d: r.d, m2: netArea(r, L, D) }));
  return {
    units: "mm", wallHeight: H, walls,
    roof: { type: ["gable", "hip", "mono", "flat"].includes(lay.tag) ? lay.tag : "gable", pitch: lay.haeldning || 25, overhang: 400, ridgeAxis: "x" },
    slab: true,
    labels: out.filter((r) => r.type !== "gang").map((r) => ({ x: r.x + r.w / 2, y: r.y + r.d / 2, text: r.navn })),
    rooms: out, plan: { L, D, navn: lay.navn || "" },
    program: leanProgram(prog),
  };
}

/**
 * Rumprogram → hus til Tegning. programToModel regner med y nedad (nord øverst på papiret); i Tegning går y opad. Uden at vende den lå stue og terrasse mod nord.
 * plan.vendt fortæller planSVG, at den skal vende tilbage.
 */
export const husModel = (prog) => vendNS(programToModel(prog));
/** Byt nord og syd om, på alle etager. Vægge, tekster, møbler, trappe og rum følger med; dørene slår stadig ind i samme rum. */
export function vendNS(m) {
  const D = m.plan?.D ?? Math.max(...m.walls.flatMap((w) => [w.y1, w.y2])), Y = (y) => D - y, len = (w) => Math.hypot(w.x2 - w.x1, w.y2 - w.y1);
  const hul = (O, l) => (O || []).map((o) => ({ ...o, pos: Math.round(l - o.pos), ...(o.into ? { into: [o.into[0], -o.into[1] || 0] } : {}) })).sort((a, b) => a.pos - b.pos);
  const vaeg = (w) => ({ ...w, x1: w.x2, y1: Y(w.y2), x2: w.x1, y2: Y(w.y1), openings: hul(w.openings, len(w)) });   // væggen løber den anden vej, så dørene stadig slår ind i rummet
  const tekst = (l) => ({ ...l, y: Y(l.y) }), ting = (t) => ({ ...t, y: Y(t.y), rot: (540 - (t.rot || 0)) % 360 }), ext = m.walls.filter((w) => w.type !== "int");
  const n = { ...m, walls: m.walls.map(vaeg), labels: (m.labels || []).map(tekst), items: m.items?.map(ting) ?? m.items, rooms: (m.rooms || []).map((r) => (r.d != null ? { ...r, y: D - r.y - r.d } : r)), plan: m.plan ? { ...m.plan, vendt: !m.plan.vendt } : m.plan };
  { const g = m.meta?.retning || { k: 0, s: m.plan?.vendt ? 1 : 0 }; n.meta = { ...(m.meta || {}), retning: { k: (4 - g.k) % 4, s: 1 - g.s } }; }   // så garage og 1. sal ved, hvordan huset vender
  if (m.levels) n.levels = Object.fromEntries(Object.entries(m.levels).map(([k, v]) => [k, { ...v, ...(v.ext ? { ext: v.ext.map((O, i) => hul(O, len(ext[i]))) } : {}), ...(v.walls ? { walls: v.walls.map(vaeg) } : {}), ...(v.labels ? { labels: v.labels.map(tekst) } : {}), ...(v.items ? { items: v.items.map(ting) } : {}) }]));
  return n;
}
/** Tegn et ændret rumprogram, så huset vender samme vej som før (også huse, der er tegnet, før stuen kom mod syd). */
export function husSomFoer(prog, foer) {
  const L = foer?.labels || [], op = L.filter((l) => /stue|alrum|køkken/i.test(l.text || "")), mid = (q) => q.reduce((s, l) => s + l.y, 0) / q.length, raa = op.length && op.length < L.length && mid(op) > mid(L) + 300; return raa ? programToModel(prog) : husModel(prog);
}

/** Programmet uden interne felter – gemmes i modellen så rummene kan rettes bagefter. */
export function leanProgram(prog) {
  const p = prog._norm ? prog : normalizeProgram(prog);
  return { navn: p.navn || "", rum: p.rum.map((r) => ({ navn: r.navn, type: r.type, m2: r.m2 })), bredde: p.bredde || 0, dybde: p.dybde || 0, tag: p.tag, haeldning: p.haeldning, ...(p.keepOrder ? { keepOrder: true } : {}) };
}

/** Nøgletal til chatten. */
export function planSummary(m) {
  const L = m.plan?.L || 0, D = m.plan?.D || 0;
  const brutto = Math.round((L * D) / 1e4) / 100;
  const netto = Math.round(m.rooms.reduce((s, r) => s + r.m2, 0) * 10) / 10;
  const all = m.walls.flatMap((w) => w.openings);
  return { L, D, brutto, netto, doors: all.filter((o) => o.type === "door" && !o.open).length,
    windows: all.filter((o) => o.type === "window").length, rooms: m.rooms.filter((r) => r.type !== "gang").length };
}

// ---------------- SVG ----------------
const pt = (x, y) => `${Math.round(x)},${Math.round(y)}`;
function wallGeom(w) { const dx = w.x2 - w.x1, dy = w.y2 - w.y1, len = Math.hypot(dx, dy); return { len, ux: dx / len, uy: dy / len, nx: -dy / len, ny: dx / len }; }

/** Massive vægstykker (uden åbninger) som udfyldte polygoner – som en rigtig plantegning. */
function wallPolys(w) {
  const g = wallGeom(w), t = w.thickness / 2, ext = w.type === "ext" ? t : 0;
  const ops = [...(w.openings || [])].sort((a, b) => a.pos - b.pos);
  const segs = []; let cur = -ext;
  for (const o of ops) { segs.push([cur, o.pos - o.width / 2]); cur = o.pos + o.width / 2; }
  segs.push([cur, g.len + ext]);
  return segs.filter(([a, b]) => b - a > 1).map(([a, b]) => {
    const p = (d, s) => [w.x1 + g.ux * d + g.nx * s * t, w.y1 + g.uy * d + g.ny * s * t];
    return [p(a, 1), p(b, 1), p(b, -1), p(a, -1)].map(([x, y]) => pt(x, y)).join(" ");
  });
}

function furniture(r, doorSide) {
  // Indvendigt rektangel med lidt luft; "bag" = væggen modsat døren
  const pad = 200, x0 = r.x + pad, y0 = r.y + pad, x1 = r.x + r.w - pad, y1 = r.y + r.d - pad;
  const iw = x1 - x0, id = y1 - y0, cx = (x0 + x1) / 2;
  const backY = doorSide === "S" ? y0 : y1 - 0;            // bagvæggen
  const dirIn = doorSide === "S" ? 1 : -1;                 // retning væk fra bagvæggen
  const R = (x, y, w, h, extra = "") => `<rect x="${Math.round(x)}" y="${Math.round(y)}" width="${Math.round(w)}" height="${Math.round(h)}" ${extra}/>`;
  const C = (x, y, rr) => `<circle cx="${Math.round(x)}" cy="${Math.round(y)}" r="${Math.round(rr)}"/>`;
  const at = (dy, h) => (dirIn > 0 ? backY + dy : backY - dy - h);   // y for et møbel dy fra bagvæggen
  const s = [];
  switch (r.type) {
    case "sovevaerelse": case "vaerelse": {
      const bw = r.type === "sovevaerelse" ? 1800 : 900, bl = 2000;
      if (iw > bw + 200 && id > bl + 600) {
        const bx = r.type === "sovevaerelse" ? cx - bw / 2 : x0 + 100;
        s.push(R(bx, at(0, bl), bw, bl)); s.push(R(bx + 100, at(80, 450), bw - 200, 450, 'class="soft"'));
        if (iw > bw + 900) s.push(R(x1 - 600, at(0, Math.min(id - 900, 2400)), 600, Math.min(id - 900, 2400), 'class="soft"'));
      }
      break;
    }
    case "stue": case "udestue": case "spisestue": {
      if (r.type === "spisestue" || r.type === "udestue") { const tw = Math.min(1800, iw - 1200), td = 900; if (tw > 600) { s.push(R(cx - tw / 2, (y0 + y1) / 2 - td / 2, tw, td)); for (let i = 0; i < 3; i++) { const x = cx - tw / 2 + tw * (i + 0.5) / 3; s.push(C(x, (y0 + y1) / 2 - td / 2 - 250, 200), C(x, (y0 + y1) / 2 + td / 2 + 250, 200)); } } break; }
      const sw = Math.min(2400, iw - 600); if (sw < 1200 || id < 2600) break;
      s.push(R(cx - sw / 2, at(300, 900), sw, 900)); s.push(R(cx - 600, at(1600, 600), 1200, 600, 'class="soft"'));
      break;
    }
    case "alrum": case "koekken": {
      const kl = Math.min(r.type === "alrum" ? 4200 : iw - 200, iw - 200); if (kl < 1200) break;
      const kx = r.type === "alrum" ? x0 : cx - kl / 2;
      s.push(R(kx, at(0, 600), kl, 600, 'class="soft"'));
      s.push(R(kx + kl * 0.25 - 250, at(100, 400), 500, 400));                      // vask
      for (const [dx, dy] of [[0, 0], [300, 0], [0, 250], [300, 250]]) s.push(C(kx + kl * 0.7 + dx, at(150 + dy, 0) + (dirIn > 0 ? 0 : 0), 90)); // kogeplade
      if (r.type === "alrum" && iw > 6000) { const tx = x1 - 2600, ty = (y0 + y1) / 2 - 450; s.push(R(tx, ty, 1800, 900)); for (let i = 0; i < 3; i++) s.push(C(tx + 300 + i * 600, ty - 250, 200), C(tx + 300 + i * 600, ty + 1150, 200)); }
      break;
    }
    case "bad": {
      if (iw < 1400 || id < 1400) break;
      s.push(R(x1 - 900, at(0, 900), 900, 900, 'class="soft"'), `<line x1="${x1 - 900}" y1="${at(0, 900)}" x2="${x1}" y2="${at(0, 900) + 900}"/>`);
      s.push(`<ellipse cx="${x0 + 250}" cy="${at(0, 650) + 325}" rx="200" ry="300"/>`);
      s.push(R(x0 + 650, at(0, 450), 600, 450));
      break;
    }
    case "toilet": if (iw > 800 && id > 900) { s.push(`<ellipse cx="${cx}" cy="${at(0, 650) + 325}" rx="200" ry="300"/>`); } break;
    case "bryggers": if (iw > 1400) s.push(R(x0, at(0, 600), 600, 600), R(x0 + 650, at(0, 600), 600, 600), C(x0 + 300, at(0, 600) + 300, 220), C(x0 + 950, at(0, 600) + 300, 220)); break;
    case "kontor": if (iw > 1600 && id > 1600) { s.push(R(cx - 700, at(0, 700), 1400, 700), C(cx, at(950, 0), 250)); } break;
    case "entre": if (iw > 1200) s.push(R(x1 - 600, y1 - Math.min(1800, id - 200), 600, Math.min(1800, id - 200), 'class="soft"')); break;
  }
  return s.join("");
}

/** Hele plantegningen som SVG (mål i mm; skaleres frit). opts.compact = til chatten. */
export function planSVG(m, opts = {}) {
  if (m.plan?.vendt) m = vendNS(m);   // her tegnes med y nedad
  const L = m.plan?.L || Math.max(...m.walls.map((w) => Math.max(w.x1, w.x2))), D = m.plan?.D || Math.max(...m.walls.map((w) => Math.max(w.y1, w.y2)));
  const M = 2200, vbW = L + 2 * M, vbH = D + 2 * M + 1000;
  const out = [];
  out.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-M} ${-M} ${vbW} ${vbH}" class="plan-svg" role="img" aria-label="Plantegning ${dk(L / 1000)} × ${dk(D / 1000)} m" font-family="system-ui, -apple-system, Segoe UI, sans-serif">`);
  out.push(`<style>.plan-svg{color:var(--text,#1d2330);width:100%;height:auto;max-height:${opts.compact ? "520px" : "none"}}.plan-svg .w{fill:currentColor}.plan-svg .room{fill:currentColor;fill-opacity:.035;stroke:none}.plan-svg .fur{fill:none;stroke:currentColor;stroke-opacity:.45;stroke-width:22}.plan-svg .fur .soft{fill:currentColor;fill-opacity:.05}.plan-svg .ln{stroke:currentColor;fill:none}.plan-svg text{fill:currentColor}.plan-svg .gl{stroke:currentColor;stroke-width:18;fill:none}</style>`);
  // Rumflader
  for (const r of m.rooms || []) out.push(`<rect class="room" x="${r.x}" y="${r.y}" width="${r.w}" height="${r.d}"/>`);
  // Møbler (døren ligger mod gangen: rum i den nordlige zone har døren mod syd)
  out.push(`<g class="fur">`);
  for (const r of m.rooms || []) if (r.type !== "gang") out.push(furniture(r, ROOM_TYPES[r.type]?.zone === "A" ? "S" : "N"));
  out.push(`</g>`);
  // Vægge
  for (const w of m.walls) for (const poly of wallPolys(w)) out.push(`<polygon class="w" points="${poly}"/>`);
  // Åbninger
  for (const w of m.walls) {
    const g = wallGeom(w), t = w.thickness / 2;
    for (const o of w.openings || []) {
      const a = o.pos - o.width / 2, b = o.pos + o.width / 2;
      const P = (d, s = 0) => [w.x1 + g.ux * d + g.nx * s, w.y1 + g.uy * d + g.ny * s];
      if (o.type === "window") {
        for (const s of [t, -t]) out.push(`<line class="ln" stroke-width="20" x1="${P(a, s)[0]}" y1="${P(a, s)[1]}" x2="${P(b, s)[0]}" y2="${P(b, s)[1]}"/>`);
        out.push(`<line class="gl" x1="${P(a)[0]}" y1="${P(a)[1]}" x2="${P(b)[0]}" y2="${P(b)[1]}"/>`);
        for (const d of [a, b]) out.push(`<line class="ln" stroke-width="20" x1="${P(d, t)[0]}" y1="${P(d, t)[1]}" x2="${P(d, -t)[0]}" y2="${P(d, -t)[1]}"/>`);
      } else if (o.open) {
        out.push(`<line class="ln" stroke-width="14" stroke-dasharray="80 60" x1="${P(a)[0]}" y1="${P(a)[1]}" x2="${P(b)[0]}" y2="${P(b)[1]}"/>`);
      } else {
        // Dørblad (90° åben) + slagbue: hængslet sidder på vægfladen ind mod rummet (o.into).
        const [ix, iy] = o.into || [g.nx, g.ny];
        const face = (d) => [w.x1 + g.ux * d + ix * t, w.y1 + g.uy * d + iy * t];
        const hinge = face(a), end = face(b), tip = [hinge[0] + ix * o.width, hinge[1] + iy * o.width];
        const cross = (tip[0] - hinge[0]) * (end[1] - hinge[1]) - (tip[1] - hinge[1]) * (end[0] - hinge[0]);
        const sweep = cross > 0 ? 1 : 0;
        out.push(`<line class="ln" stroke-width="30" x1="${Math.round(hinge[0])}" y1="${Math.round(hinge[1])}" x2="${Math.round(tip[0])}" y2="${Math.round(tip[1])}"/>`);
        out.push(`<path class="ln" stroke-width="12" stroke-dasharray="60 40" d="M${pt(...tip)} A${o.width} ${o.width} 0 0 ${sweep} ${pt(...end)}"/>`);
      }
    }
  }
  // Rumtekster
  for (const r of m.rooms || []) {
    if (r.type === "gang" && r.w < 3000) continue;
    const fs = Math.max(220, Math.min(340, Math.min(r.w, r.d) / 9));
    const ly = r.type === "gang" ? r.y + r.d / 2 : r.y + r.d * (["bad", "toilet"].includes(r.type) ? 0.58 : ROOM_TYPES[r.type]?.zone === "A" ? 0.42 : 0.3);
    out.push(`<text x="${r.x + r.w / 2}" y="${ly}" text-anchor="middle" font-size="${fs}" font-weight="600">${esc(r.navn)}</text>`);
    out.push(`<text x="${r.x + r.w / 2}" y="${ly + fs * 1.25}" text-anchor="middle" font-size="${fs * 0.82}" opacity=".7">${dk(r.m2)} m²</text>`);
  }
  // Målsætning: kædemål langs nord og syd (rumgrænser) + totalmål
  const dimH = (y, xs, total) => {
    const s = [];
    s.push(`<line class="ln" stroke-width="12" x1="${xs[0]}" y1="${y}" x2="${xs[xs.length - 1]}" y2="${y}"/>`);
    xs.forEach((x, i) => {
      s.push(`<line class="ln" stroke-width="12" x1="${x}" y1="${y - 180}" x2="${x}" y2="${y + 180}"/><line class="ln" stroke-width="22" x1="${x - 90}" y1="${y + 90}" x2="${x + 90}" y2="${y - 90}"/>`);
      if (i) { const mid = (xs[i - 1] + x) / 2, len = x - xs[i - 1]; if (len > 700) s.push(`<text x="${mid}" y="${y - 90}" text-anchor="middle" font-size="${total ? 260 : 200}">${dk(len / 1000, 2)}</text>`); }
    });
    return s.join("");
  };
  const dimV = (x, ys) => {
    const s = [`<line class="ln" stroke-width="12" x1="${x}" y1="${ys[0]}" x2="${x}" y2="${ys[ys.length - 1]}"/>`];
    ys.forEach((y, i) => {
      s.push(`<line class="ln" stroke-width="12" x1="${x - 180}" y1="${y}" x2="${x + 180}" y2="${y}"/><line class="ln" stroke-width="22" x1="${x - 90}" y1="${y + 90}" x2="${x + 90}" y2="${y - 90}"/>`);
      if (i) { const mid = (ys[i - 1] + y) / 2, len = y - ys[i - 1]; if (len > 700) s.push(`<text x="${x - 110}" y="${mid}" text-anchor="middle" font-size="200" transform="rotate(-90 ${x - 110} ${mid})">${dk(len / 1000, 2)}</text>`); }
    });
    return s.join("");
  };
  const off = EXT / 2;
  const northXs = [...new Set([-off, ...(m.rooms || []).filter((r) => r.y === 0).map((r) => r.x).filter((x) => x > 0), L + off])].sort((a, b) => a - b);
  const southXs = [...new Set([-off, ...(m.rooms || []).filter((r) => r.y + r.d === D).map((r) => r.x).filter((x) => x > 0), L + off])].sort((a, b) => a - b);
  const ys = [...new Set([-off, ...(m.rooms || []).map((r) => r.y).filter((y) => y > 0), D + off])].sort((a, b) => a - b);
  out.push(dimH(-900, northXs), dimH(-1600, [-off, L + off], true), dimH(D + 900, southXs), dimV(-900, ys), dimV(-1600, [-off, D + off]));
  // Nordpil og målestok
  const nx = L + 1300, ny = -1500;
  out.push(`<g transform="translate(${nx} ${ny})"><path d="M0 -420 L200 250 L0 120 L-200 250 Z" fill="currentColor"/><text y="560" text-anchor="middle" font-size="260" font-weight="700">N</text></g>`);
  const sy = D + 1700;
  out.push(`<g><rect x="0" y="${sy}" width="1000" height="120" fill="currentColor"/><rect x="1000" y="${sy}" width="1000" height="120" fill="none" stroke="currentColor" stroke-width="20"/><rect x="2000" y="${sy}" width="1000" height="120" fill="currentColor"/><text x="0" y="${sy + 400}" font-size="200">0</text><text x="3000" y="${sy + 400}" font-size="200" text-anchor="middle">3 m</text>`);
  const sum = planSummary(m);
  out.push(`<text x="0" y="${sy + 900}" font-size="260" font-weight="600">${esc(m.plan?.navn || "Plantegning")} · ${dk(sum.brutto)} m² brutto · ${dk(sum.netto)} m² netto</text></g>`);
  out.push(`</svg>`);
  return out.join("");
}

function esc(s) { return String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]); }

/** Kort tekst om planen til chatten (bliver også en del af samtalen, så "gør stuen større" kan bygge videre). */
export function planText(m, prog) {
  const s = planSummary(m);
  const rum = m.rooms.filter((r) => r.type !== "gang").map((r) => `${r.navn} ${dk(r.m2)} m²`).join(", ");
  return `Plantegning ${dk(s.L / 1000, 2)} × ${dk(s.D / 1000, 2)} m · ${dk(s.brutto)} m² brutto / ${dk(s.netto)} m² netto · ${s.rooms} rum, ${s.doors} døre, ${s.windows} vinduer/glasdøre.\nRum: ${rum}.`;
}
