// Bevægelse på Lærredet uden AI: "få bilen til at køre", "lad raketten lette", "solen står op og fuglene flyver".
// En bevægelse hører til en TING (scene.acts), og det er tingens ramme, der flytter sig – så delene altid hænger sammen.
// Alle bevægelser går op i videoens længde, så videoen kan køre i ring uden hop. Rene funktioner.
import { W, H, findObject } from "./sketch.js";
import { horizonOf } from "./sketch-back.js";
import { libFind, libFindPlural, quickDraw } from "./sketch-lib.js";

/** De ord, René kan bruge (navnemåde og nutid), og hvad der siges, når det er sat i gang. */
export const MOVES = {
  kør: { words: ["køre", "kører", "rulle", "ruller", "køre afsted", "kører afsted"], say: "kører" },
  gå: { words: ["gå", "går", "løbe", "løber", "spadsere", "spadserer"], say: "går" },
  flyv: { words: ["flyve", "flyver", "flyve afsted", "flyver afsted", "flyve rundt", "flyver rundt"], say: "flyver" },
  svøm: { words: ["svømme", "svømmer"], say: "svømmer" },
  sejl: { words: ["sejle", "sejler"], say: "sejler" },
  let: { words: ["lette", "letter", "flyve op", "flyver op", "skyde op", "skyder op", "stige til vejrs", "stiger til vejrs"], say: "letter" },
  land: { words: ["lande", "lander"], say: "lander" },
  op: { words: ["stå op", "står op", "stige op", "stiger op"], say: "står op" },
  ned: { words: ["gå ned", "går ned", "synke", "synker"], say: "går ned" },
  fald: { words: ["falde", "falder", "falde ned", "falder ned", "dumpe ned", "dumper ned"], say: "falder" },
  svæv: { words: ["svæve", "svæver"], say: "svæver" },
  hop: { words: ["hoppe", "hopper", "hoppe op og ned", "hopper op og ned"], say: "hopper" },
  dans: { words: ["danse", "danser", "vugge", "vugger", "svaje", "svajer", "gynge", "gynger"], say: "danser" },
  snur: { words: ["snurre", "snurrer", "snurre rundt", "snurrer rundt", "dreje rundt", "drejer rundt", "rotere", "roterer"], say: "snurrer" },
  ryst: { words: ["ryste", "ryster", "sitre", "sitrer"], say: "ryster" },
  puls: { words: ["banke", "banker", "pulsere", "pulserer", "slå", "slår"], say: "banker" },
  blink: { words: ["blinke", "blinker", "funkle", "funkler", "glimte", "glimter"], say: "blinker" },
};
const WORD = new Map(Object.entries(MOVES).flatMap(([k, v]) => v.words.map((w) => [w, k])));
const VERBS = [...WORD.keys()].sort((a, b) => b.length - a.length).join("|");
const TAIL = "(?: (?:til|mod|hen mod) (venstre|højre))?(?: (?:hen )?(?:over|på) (?:hele )?(?:himlen|lærredet|billedet|vejen|skærmen|vandet|havet))?(?: (hurtigt|hurtigere|stærkt|langsomt|langsommere|roligt))?";
const ACT = new RegExp(`^(${VERBS})${TAIL}$`, "u");
const PRON = /^(den|det|den her|det her)$/;
const tidy = (x) => String(x || "").toLowerCase().replace(/[.!?,;:"'“”]+/g, " ").replace(/\s+/g, " ").trim().replace(/^(?:jarvis )?(?:kan du |vil du |prøv at |og |så )?(?:lige )?/, "");

/** Hvilke ting menes der ("bilen", "fuglene", "dem", "det hele")? Ren funktion. */
export function whoMoves(word, scene) {
  const names = Object.keys(scene.objects || {}), w = String(word || "").trim(), sel = (scene.sel || []).filter((n) => names.includes(n));
  if (/^(det hele|alt|alting|alle|alt sammen|alle sammen|alle tingene)$/.test(w)) return names;
  if (w === "dem" || w === "de") return sel.length ? sel : names;
  if (PRON.test(w)) return sel.length > 1 ? sel : scene.last && names.includes(scene.last) ? [scene.last] : names.length === 1 ? names : [];
  const many = libFindPlural(w.replace(/ne$/, "")) && w.endsWith("ne") ? libFindPlural(w.replace(/ne$/, "")) : "";
  if (many) { const hit = names.filter((n) => n.replace(/\d+$/, "") === many); if (hit.length) return hit; }
  const one = findObject(scene, w) || (libFind(w) ? findObject(scene, libFind(w)) : "");
  return one ? [one] : [];
}
/** "køre hurtigt mod venstre" → { act, dir, laps, slow } eller null. Ren funktion. */
export function parseMove(text) {
  const m = ACT.exec(String(text || "").trim()); if (!m) return null;
  return { act: WORD.get(m[1]), dir: m[2] === "venstre" ? -1 : m[2] === "højre" ? 1 : 0, laps: /hurtig|stærkt/.test(m[3] || "") ? 2 : 1, slow: /langsom|roligt/.test(m[3] || "") };
}
const clause = (t, scene) => {
  const m = /^(?:få|lad) (.+?) (?:til at )?(\S.*)$/u.exec(t);
  const tries = [];
  if (m) for (let i = t.indexOf(" ") + 1, words = t.slice(i).split(" "), n = 1; n < words.length; n++) tries.push([words.slice(0, n).join(" "), words.slice(n).join(" ").replace(/^til at /, "")]);
  else for (let words = t.split(" "), n = 1; n < words.length; n++) tries.push([words.slice(0, n).join(" "), words.slice(n).join(" ").replace(/^skal /, "")]);
  for (const [w, v] of tries) {
    if (w.split(" ").length > 2) break;
    const stop = /^(?:stoppe|stopper|stå stille|står stille|holde stille|holder stille|holde op|holder op)$/.test(v), mv = stop ? null : parseMove(v); if (!stop && !mv) continue;
    const who = whoMoves(w, scene); if (!who.length) continue;
    return { who, ...(stop ? { act: "" } : mv) };
  }
  return null;
};
/**
 * Hele sætninger om bevægelse → { ops, say, names } – eller null, hvis bare én del ikke forstås (så tager AI'en det hele).
 * "få bilen til at køre", "bilen kører mod venstre", "solen står op og fuglene flyver", "stop bilen", "stop bevægelserne". Ren funktion.
 */
export function quickMove(text, scene) {
  const names = Object.keys(scene.objects || {}); if (!names.length) return null;
  const t = tidy(text);
  if (/^(?:stop|fjern|slet) (?:alle )?(?:bevægelsen|bevægelserne|bevægelser|animationen|animationerne)$|^(?:stå|hold) stille(?: allesammen)?$/.test(t)) return scene.acts?.length ? { ops: { acts: scene.acts.map((a) => ({ name: a.name, act: "" })) }, say: "Alt står stille", names: [] } : null;
  let m = /^stop (.+)$/.exec(t);
  if (m) { const who = whoMoves(m[1], scene).filter((n) => scene.acts?.some((a) => a.name === n)); return who.length ? { ops: { acts: who.map((name) => ({ name, act: "" })) }, say: who.length > 1 ? `${who.length} ting står stille` : `${cap(who[0])} står stille`, names: who } : null; }
  const parts = t.split(/ (?:og|mens|samtidig med at) (?:så )?/), list = [];
  for (let i = 0; i < parts.length; i++) {
    // "få fuglen til at hoppe op og ned": "og" hører til verbet
    let c = clause(parts[i], scene);
    if (i + 1 < parts.length) { const joined = clause(`${parts[i]} og ${parts[i + 1]}`, scene); if (joined) { c = joined; i++; } }
    if (!c && i > 0 && list.length) { const mv = parseMove(parts[i]); if (mv) c = { who: list.at(-1).who, ...mv }; }
    if (!c) return null;
    list.push(c);
  }
  const acts = list.flatMap((c) => c.who.map((name) => ({ name, act: c.act === "flyv" && name.replace(/\d+$/, "") === "raket" ? "let" : c.act, dir: c.dir || 0, laps: c.laps || 1 })));
  return { ops: { acts, seconds: list.some((c) => c.slow) ? 12 : 6 }, names: [...new Set(acts.map((a) => a.name))], name: acts.at(-1).name,
    say: list.map((c) => `${c.who.length > 1 ? `${c.who.length} ting` : cap(c.who[0])} ${c.act ? MOVES[c.act].say : "står stille"}`).join(" og ") };
}
const cap = (s) => s[0].toUpperCase() + s.slice(1);
/** "tegn en blå bil der kører", "tegn tre fugle der flyver mod venstre" → tegn og sæt i gang, uden AI. Ren funktion. */
export function quickDrawMove(text, scene) {
  const m = /^(.+?) (?:der|som) (.+)$/.exec(tidy(text)); if (!m) return null;
  const mv = parseMove(m[2]); if (!mv) return null;
  const d = quickDraw(m[1], scene); if (!d) return null;
  const q = d.ops.objects.map((o) => ({ name: o.name, act: mv.act === "flyv" && /^raket/.test(o.name) ? "let" : mv.act, dir: mv.dir, laps: mv.laps }));
  return { ...d, ops: { ...d.ops, acts: q, seconds: mv.slow ? 12 : 6 }, say: `${d.say} – ${MOVES[mv.act].say}` };
}

// ---------- Bevægelsen til tidspunkt t ----------
const LEFT = new Set(["hund", "fisk"]);           // de ting i biblioteket, der kigger mod venstre
const TAU = Math.PI * 2, smooth = (k) => k * k * (3 - 2 * k);
/** Hvilken vej kører tingen? Den vej, den peger, medmindre René har sagt en retning. */
const facing = (name, f) => (LEFT.has(name.replace(/\d+$/, "")) ? -1 : 1) * (f.flip ? -1 : 1);
/** Rammen for én ting på tidspunkt k (0–1 gennem videoen). k = 0 og k = 1 er samme sted for alt, der kører i ring. Ren funktion. */
export function moveFrame(f, a, k, name = "", i = 0, horizon = H) {
  const o = { ...f }, laps = a.laps || 1, p = (k * laps) % 1, dir = a.dir || facing(name, f), wave = (n) => Math.sin(TAU * n * laps * k + i);
  if (["kør", "gå", "flyv", "svøm", "sejl"].includes(a.act)) {
    if (dir !== facing(name, f)) o.flip = !f.flip;                     // vend den, så den ikke kører baglæns
    const span = W + f.w + 40, x0 = f.x + f.w + 20;                   // ud i den ene side, ind i den anden, tilbage til start
    o.x = (((x0 + dir * span * p) % span) + span) % span - f.w - 20;
    if (a.act === "kør") o.y += Math.sin(TAU * 12 * laps * k) * 1.5;
    if (a.act === "gå") { o.y -= Math.abs(Math.sin(TAU * 6 * laps * k)) * Math.min(18, f.h * 0.08); o.rot = (f.rot || 0) + Math.sin(TAU * 6 * laps * k) * 3; }
    if (a.act === "flyv") o.y += (wave(2) - Math.sin(i)) * Math.min(35, f.h * 0.3);
    if (a.act === "svøm") o.y += (wave(3) - Math.sin(i)) * Math.min(16, f.h * 0.15);
    if (a.act === "sejl") { o.y += (wave(3) - Math.sin(i)) * 5; o.rot = (f.rot || 0) + (wave(3) - Math.sin(i)) * 3; }
  }
  if (a.act === "let") { const q = Math.max(0, (p - 0.15) / 0.85); if (p < 0.2) o.x += Math.sin(p * 400) * 4; o.y = f.y - (f.y + f.h + 60) * q * q; }
  if (a.act === "land") { const q = 1 - Math.min(1, p / 0.8); o.y = f.y - (f.y + f.h + 60) * q * q; }
  if (a.act === "op") o.y = f.y + (horizon + 20 - f.y) * (1 - smooth(Math.min(1, p / 0.8)));
  if (a.act === "ned") o.y = f.y + (horizon + 20 - f.y) * smooth(Math.min(1, p / 0.85));
  if (a.act === "fald") {
    const q = p / 0.45, up = f.y + f.h + 40;
    if (q < 1) o.y = f.y - up * (1 - q * q);
    else if (p < 0.8) { const b = (p - 0.45) / 0.35; o.y = f.y - Math.abs(Math.sin(b * Math.PI * 2)) * f.h * 0.35 * (1 - b); }
  }
  if (a.act === "svæv") { o.y += (wave(2) - Math.sin(i)) * 22; o.x += (Math.sin(TAU * laps * k + i) - Math.sin(i)) * 14; }
  if (a.act === "hop") o.y -= Math.abs(Math.sin(TAU * 3 * laps * k)) * Math.max(50, Math.min(140, f.h * 0.5));
  if (a.act === "dans") { o.rot = (f.rot || 0) + Math.sin(TAU * 4 * laps * k) * 11; o.y -= Math.abs(Math.sin(TAU * 4 * laps * k)) * 14; }
  if (a.act === "snur") o.rot = (f.rot || 0) + 360 * 2 * laps * k * (a.dir || 1);
  if (a.act === "ryst") { o.x += Math.sin(TAU * 40 * laps * k) * 6; o.y += Math.sin(TAU * 33 * laps * k) * 3; }
  if (a.act === "puls") { const s = 1 + 0.16 * Math.abs(Math.sin(TAU * 4 * laps * k)); o.w = f.w * s; o.h = f.h * s; o.x -= (o.w - f.w) / 2; o.y -= (o.h - f.h) / 2; }
  return o;
}
// ---------- Dele, der lever: hjul, vinger og ben ----------
const kindOf = (name) => name.replace(/\d+$/, "");
/** Delene af en ting i bevægelse: hjulene drejer (eger), vingerne slår, og benene går. Koordinater er 0–100 inde i tingen. Ren funktion. */
export function liveParts(parts, a, f, k) {
  const laps = a.laps || 1, kind = kindOf(a.name), base = (id) => id.replace(/\d+$/, "");
  if (a.act === "kør") {
    const turn = TAU * 5 * laps * k, out = [];
    for (const s of parts) {
      out.push(s);
      if (s.kind !== "circle" || !s.id.startsWith("fælg")) continue;
      for (let j = 0; j < 2; j++) {   // to eger på tværs af fælgen; radius i højden regnes om, så hjulet er rundt
        const v = turn + (j * Math.PI) / 2, dx = Math.cos(v) * s.r * 0.9, dy = (Math.sin(v) * s.r * 0.9 * f.w) / f.h;
        out.push({ id: `${s.id}_ege${j}`, group: s.group, kind: "line", points: [[s.cx - dx, s.cy - dy], [s.cx + dx, s.cy + dy]], stroke: "#455a64", fill: "none", width: 1.2 });
      }
    }
    return out;
  }
  if (["flyv", "svæv"].includes(a.act) && (kind === "fugl" || kind === "sommerfugl")) {
    const beat = Math.cos(TAU * 12 * laps * k);
    if (kind === "fugl") return parts.map((s) => (s.id.startsWith("vinge") && s.points ? { ...s, points: s.points.map(([x, y]) => [x, 54 + (y - 54) * beat]) } : s));   // op og ned om skulderen
    const q = 0.6 + 0.4 * beat;                                                       // sommerfuglen folder vingerne ind mod kroppen
    return parts.map((s) => (/^(vinge|prik)/.test(s.id) && s.cx != null ? { ...s, cx: 50 + (s.cx - 50) * q, ...(s.rx ? { rx: s.rx * q } : { r: s.r * q }) } : s));
  }
  if (a.act === "gå") return parts.map((s) => {
    if (s.kind !== "rect" || base(s.id) !== "ben") return s;
    const d = Math.sin(TAU * 6 * laps * k) * 9 * (/2$/.test(s.id) ? -1 : 1) * Math.min(1.6, f.h / f.w);   // hoften står fast, foden svinger
    return { ...s, kind: "polygon", points: [[s.x, s.y], [s.x + s.w, s.y], [s.x + s.w + d, s.y + s.h], [s.x + d, s.y + s.h]] };
  });
  return parts;
}
/** Hele scenen på tidspunkt t (sekunder): rammerne er flyttet, og det, der blinker, har en gennemsigtighed i "fades". Ren funktion. */
export function moveScene(scene, t) {
  if (!scene.acts?.length) return scene;
  const T = scene.seconds || 6, k = Math.max(0, Math.min(1, t / T)), objects = { ...scene.objects }, fades = {}, behind = [], horizon = horizonOf(scene);
  scene.acts.forEach((a, i) => {
    const f = scene.objects?.[a.name]; if (!f) return;
    if (a.act === "blink") fades[a.name] = 0.35 + 0.65 * (0.5 + 0.5 * Math.cos(TAU * 4 * (a.laps || 1) * k + i * 1.7));
    else objects[a.name] = moveFrame(f, a, k, a.name, i, horizon);
    if (a.act === "op" || a.act === "ned") behind.push(a.name);
  });
  const live = new Map(scene.acts.map((a) => [a.name, a]));
  const shapes = scene.shapes.flatMap((s) => {
    const a = s.group && live.get(s.group); if (!a || !["kør", "flyv", "svæv", "gå"].includes(a.act) || !objects[s.group]) return [s];
    return liveParts([s], a, objects[s.group], k);
  });
  return { ...scene, shapes, objects, fades, behind, horizon };   // behind: tegnes først og kun over horisonten
}
