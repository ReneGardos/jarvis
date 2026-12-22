// Lærred: Jarvis tegner, mens du taler. Rene funktioner (ingen DOM) – tegning, 3D og video bygger alle på samme scene.
//
// Scene: { title, bg, shapes: [...], motion: [...] } i et koordinatsystem på W × H (1000 × 700).
// Figurer: rect, circle, ellipse, polygon, line (med punkter) og text. Hver har id, farver og en "dybde" til 3D.
// AI'en svarer med små ændringer (tilføj / ret / fjern), så tegningen vokser sætning for sætning i stedet for at starte forfra.

export const W = 1000, H = 700;
export const MAX_SHAPES = 300;
const KINDS = new Set(["rect", "circle", "ellipse", "polygon", "line", "text"]);

// ---------- Hvad vil René? (uden AI, så det sker med det samme) ----------
const norm = (s) => String(s || "").toLowerCase().replace(/[.!?,;:"'“”]+/g, " ").replace(/\s+/g, " ").trim();
const W0 = "(?<![\\p{L}\\p{N}])", W1 = "(?![\\p{L}\\p{N}])";
const rx = (s) => new RegExp(W0 + "(?:" + s + ")" + W1, "iu");
// Byggetegninger hører til CAD-siden (Tegning), ikke til lærredet.
const CAD = rx("plantegning|plantegningen|grundplan|snit|facade|facadetegning|carport|tilbygning|kvist|byggesag|m2|kvadratmeter|værelser|matrikel|huset|boligen|bygningen|grunden|projektet|sagen");
// "Tegn det" / "tegn den igen" henviser til noget i samtalen – det skal chatten tage sig af.
const ONLY_PRONOUN = /^(?:det|den|dem|det her|den her|dem her|det op|den op|det igen|den igen|det for mig|den for mig|det lige|den lige)$/i;
const START = new RegExp("^(?:jarvis[, ]+)?(?:kan du |vil du |gider du |prøv at |lad os |jeg vil have dig til at |jeg vil gerne have at du )?(?:lige |også )?(?:tegne?|tegn mig|mal(?:e)?|skitsér|skitser|skitse af|lav (?:en |et )?(?:tegning|skitse|maleri|billede) af|åbn (?:lærredet|paint|tegneprogrammet|tegneprogram)|start (?:lærredet|tegneprogrammet))" + W1, "iu");

/** Skal "tegn …" åbne lærredet? Ja, medmindre det lyder som en byggetegning. Ren funktion. */
export function wantsSketch(text) {
  const t = norm(text), m = START.exec(t);
  if (!m || CAD.test(t)) return false;
  const rest = t.slice(m[0].length).trim();
  return !ONLY_PRONOUN.test(rest) && !/^(?:det|den|dem)\s+(?:i|som|ind|om)\b/i.test(rest);
}

/** "Tegn" / "åbn paint" uden at sige hvad: åbn bare lærredet og vent. Ren funktion. */
export function bareOpen(text) {
  const t = norm(text), m = START.exec(t);
  return !!m && !t.slice(m[0].length).replace(/\b(?:noget|for mig|lige|tak|jarvis)\b/gi, "").trim();
}

/**
 * Hvad betyder sætningen, når lærredet er åbent? Ren funktion.
 * → { mode: "3d" | "video" | "2d" | "undo" | "clear" | "save" | "stop" | "draw", text }
 */
export function sketchIntent(text) {
  const t = norm(text);
  if (!t) return { mode: "none", text: "" };
  if (/^(?:jarvis )?(?:stop|stop med at lytte|hold op|det var det|tak det var det|slut|færdig nu|luk lærredet)$/i.test(t)) return { mode: "stop", text: t };
  if (/^(?:jarvis )?(?:fortryd|fortryd det|tilbage|nej fortryd|tag det sidste væk|slet det sidste|fjern det sidste)$/i.test(t)) return { mode: "undo", text: t };
  if (/^(?:jarvis )?(?:start forfra|ryd lærredet|ryd det hele|slet det hele|ny tegning|tomt lærred|blankt lærred)$/i.test(t)) return { mode: "clear", text: t };
  if (/^(?:jarvis )?(?:gem|gem (?:den|det|tegningen|billedet|videoen)|download (?:den|det)|hent (?:den|det))$/i.test(t)) return { mode: "save", text: t };
  const to = "(?:lav|gør|lave|gøre|lav den|lav det|gør den|gør det|lav tegningen|vis|vis den|vis det|skift|hop|gå|lav om|om)";
  if (rx("3d|3-d|tre d|tredimensionel|tredimensionelt|i 3d|i rummet|model").test(t) && new RegExp(to, "i").test(t)) return { mode: "3d", text: t };
  if (/^(?:3d|3-d|tre d)$/i.test(t)) return { mode: "3d", text: t };
  if (rx("video|film|animation|animér|animer|animeret|filmen|videoen").test(t) && new RegExp(to + "|til|en", "i").test(t)) return { mode: "video", text: t };
  if (rx("2d|todimensionel|tilbage til tegningen|flad igen|tilbage til 2d").test(t)) return { mode: "2d", text: t };
  return { mode: "draw", text: t };
}

// ---------- Scene ----------
export const emptyScene = (title = "") => ({ title, bg: "#0b1220", shapes: [], motion: [], seconds: 6, v: 1 });

const COLOR = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;
const NAMED = { rød: "#e53935", red: "#e53935", blå: "#1e88e5", blue: "#1e88e5", grøn: "#43a047", green: "#43a047", gul: "#fdd835", yellow: "#fdd835",
  orange: "#fb8c00", lilla: "#8e24aa", purple: "#8e24aa", sort: "#111111", black: "#111111", hvid: "#ffffff", white: "#ffffff", grå: "#9e9e9e", gray: "#9e9e9e",
  grey: "#9e9e9e", brun: "#6d4c41", brown: "#6d4c41", pink: "#ec407a", lyserød: "#f48fb1", sølv: "#c0c0c0", silver: "#c0c0c0", guld: "#d4af37", gold: "#d4af37",
  turkis: "#26c6da", cyan: "#26c6da", none: "none", ingen: "none", transparent: "none" };
/** Gyldig farve eller reserve. Ren funktion. */
export function color(c, fallback = "#90caf9") {
  const s = String(c ?? "").trim().toLowerCase();
  if (COLOR.test(s)) return s;
  return NAMED[s] || fallback;
}
const num = (v, lo, hi, d) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };
const pts = (list) => (Array.isArray(list) ? list : []).slice(0, 80).map((p) => (Array.isArray(p) ? [num(p[0], -200, W + 200, 0), num(p[1], -200, H + 200, 0)] : null)).filter(Boolean);
const cleanId = (id) => String(id ?? "").replace(/[^\p{L}\p{N}_-]+/gu, "").slice(0, 32);

/** Gør én figur sikker: kendt type, tal inden for rammen, gyldige farver. Returnerer null, hvis den ikke kan bruges. Ren funktion. */
export function cleanShape(s, id) {
  if (!s || typeof s !== "object") return null;
  const kind = String(s.kind || s.type || "").toLowerCase();
  if (!KINDS.has(kind)) return null;
  const o = { id: cleanId(s.id) || id, kind, fill: color(s.fill, kind === "line" || kind === "text" ? "none" : "#90caf9"),
    stroke: color(s.stroke, kind === "line" ? "#e3f2fd" : "none"), width: num(s.width ?? s.lineWidth, 0, 40, kind === "line" ? 6 : 3),
    depth: num(s.depth, 0, 400, kind === "line" || kind === "text" ? 8 : 40), z: num(s.z, -50, 50, 0), label: String(s.label || "").slice(0, 40) };
  if (kind === "rect") Object.assign(o, { x: num(s.x, -200, W + 200, 0), y: num(s.y, -200, H + 200, 0), w: num(s.w, 1, W * 2, 100), h: num(s.h, 1, H * 2, 100), r: num(s.r, 0, 200, 0) });
  if (kind === "circle") Object.assign(o, { cx: num(s.cx, -200, W + 200, W / 2), cy: num(s.cy, -200, H + 200, H / 2), r: num(s.r, 1, 800, 50) });
  if (kind === "ellipse") Object.assign(o, { cx: num(s.cx, -200, W + 200, W / 2), cy: num(s.cy, -200, H + 200, H / 2), rx: num(s.rx, 1, 800, 80), ry: num(s.ry, 1, 800, 50) });
  if (kind === "polygon" || kind === "line") { o.points = pts(s.points); if (o.points.length < (kind === "polygon" ? 3 : 2)) return null; }
  if (kind === "text") { o.text = String(s.text || "").slice(0, 80); if (!o.text) return null; Object.assign(o, { x: num(s.x, -200, W + 200, W / 2), y: num(s.y, -200, H + 200, H / 2), size: num(s.size, 8, 200, 40) }); if (o.fill === "none") o.fill = "#ffffff"; }
  if (kind === "polygon" || kind === "rect" || kind === "circle" || kind === "ellipse") if (o.fill === "none" && o.stroke === "none") o.stroke = "#e3f2fd";
  return o;
}

/** Læs AI'ens JSON (tåler kodeblokke og tekst før/efter). Ren funktion. */
export function parseOps(raw) {
  const s = String(raw || "");
  const a = s.indexOf("{"), b = s.lastIndexOf("}");
  if (a < 0 || b <= a) return null;
  try { const j = JSON.parse(s.slice(a, b + 1)); return j && typeof j === "object" ? j : null; } catch { return null; }
}

/**
 * Læg AI'ens ændringer oven på scenen. Returnerer { scene, added, changed, removed } – scenen er en ny kopi. Ren funktion.
 * ops: { title?, bg?, add?: [figur], update?: [{ id, ...felter }], remove?: [id], clear?: true, motion?: [...], seconds? }
 */
export function applyOps(scene, ops) {
  const out = { ...scene, shapes: ops?.clear ? [] : scene.shapes.map((s) => ({ ...s })), motion: [...(scene.motion || [])] };
  const res = { added: [], changed: [], removed: [] };
  if (!ops || typeof ops !== "object") return { scene: out, ...res };
  if (typeof ops.title === "string" && ops.title.trim()) out.title = ops.title.trim().slice(0, 60);
  if (ops.bg) out.bg = color(ops.bg, out.bg);
  const ids = new Set(out.shapes.map((s) => s.id));
  let n = out.shapes.length;
  const fresh = (base) => { let id = base; while (ids.has(id)) id = `${base}${++n}`; ids.add(id); return id; };
  for (const id of Array.isArray(ops.remove) ? ops.remove : []) {
    const i = out.shapes.findIndex((s) => s.id === cleanId(id));
    if (i >= 0) { res.removed.push(out.shapes[i].id); ids.delete(out.shapes[i].id); out.shapes.splice(i, 1); }
  }
  for (const u of Array.isArray(ops.update) ? ops.update : []) {
    const i = out.shapes.findIndex((s) => s.id === cleanId(u?.id));
    if (i < 0) continue;
    const merged = cleanShape({ ...out.shapes[i], ...u, kind: u.kind || out.shapes[i].kind, id: out.shapes[i].id }, out.shapes[i].id);
    if (merged) { out.shapes[i] = merged; res.changed.push(merged.id); }
  }
  for (const a of Array.isArray(ops.add) ? ops.add : []) {
    if (out.shapes.length >= MAX_SHAPES) break;
    const want = cleanId(a?.id);
    const s = cleanShape(a, "f");
    if (!s) continue;
    s.id = want && !ids.has(want) ? (ids.add(want), want) : fresh(want || `${s.kind[0]}${out.shapes.length + 1}`);
    out.shapes.push(s); res.added.push(s.id);
  }
  if (Array.isArray(ops.motion)) out.motion = cleanMotion(ops.motion, out.shapes);
  if (ops.seconds != null) out.seconds = num(ops.seconds, 2, 20, out.seconds || 6);
  return { scene: out, ...res };
}

/** Bevægelser til videoen: hvilke figurer, hvor langt, drej, skalér, fra–til i sekunder. Ren funktion. */
export function cleanMotion(list, shapes) {
  const known = new Set((shapes || []).map((s) => s.id));
  return (Array.isArray(list) ? list : []).slice(0, 20).map((m) => {
    const ids = (Array.isArray(m?.ids) ? m.ids : m?.id ? [m.id] : []).map((id) => (String(id).trim() === "*" ? "*" : cleanId(id))).filter((id) => id === "*" || known.has(id));
    if (!ids.length) return null;
    return { ids, dx: num(m.dx ?? m.move?.[0], -3000, 3000, 0), dy: num(m.dy ?? m.move?.[1], -3000, 3000, 0), rotate: num(m.rotate, -3600, 3600, 0),
      scale: num(m.scale, 0.05, 10, 1), from: num(m.from, 0, 30, 0), to: num(m.to, 0, 30, 6), ease: m.ease === "linear" ? "linear" : "inout",
      wiggle: num(m.wiggle, 0, 60, 0), fade: m.fade === "in" || m.fade === "out" ? m.fade : "" };
  }).filter(Boolean).map((m) => (m.to <= m.from ? { ...m, to: m.from + 1 } : m));
}

/** Scenen kort beskrevet til AI'en (id, type, plads, farve) – så den kan bygge videre i stedet for at starte forfra. Ren funktion. */
export function describe(scene) {
  const r = (v) => Math.round(v);
  return scene.shapes.map((s) => {
    const where = s.kind === "rect" ? `x${r(s.x)} y${r(s.y)} w${r(s.w)} h${r(s.h)}` : s.kind === "circle" ? `cx${r(s.cx)} cy${r(s.cy)} r${r(s.r)}`
      : s.kind === "ellipse" ? `cx${r(s.cx)} cy${r(s.cy)} rx${r(s.rx)} ry${r(s.ry)}` : s.kind === "text" ? `"${s.text}" x${r(s.x)} y${r(s.y)}`
      : `pts ${s.points.map((p) => r(p[0]) + "," + r(p[1])).join(" ")}`;
    return `${s.id} ${s.kind}${s.label ? " (" + s.label + ")" : ""} ${where} fill ${s.fill}`;
  }).join("\n").slice(0, 5000);
}

/** Beskeder til AI'en: én sætning ad gangen → små ændringer i JSON. Ren funktion. */
export function sketchPrompt(scene, said, { video = false } = {}) {
  const sys = `Du tegner på et lærred, mens brugeren taler dansk. Lærredet er ${W} bredt og ${H} højt, (0,0) er øverst til venstre.
Svar KUN med JSON: {"title":"kort titel","add":[figurer],"update":[{"id":"…", felter}],"remove":["id"],"bg":"#rrggbb"${video ? ',"motion":[…],"seconds":6' : ""}}
Figurer: {"id":"kort-navn","kind":"rect","x":0,"y":0,"w":0,"h":0,"r":0} · {"kind":"circle","cx":0,"cy":0,"r":0} · {"kind":"ellipse","cx":0,"cy":0,"rx":0,"ry":0}
· {"kind":"polygon","points":[[x,y],…]} · {"kind":"line","points":[[x,y],…],"width":6} · {"kind":"text","text":"…","x":0,"y":0,"size":40}
Alle figurer kan have "fill" og "stroke" (#rrggbb), "label" (hvad delen er, fx "vindue") og "depth" (tykkelse i 3D, 5-200).
Regler:
- Byg VIDERE på det, der allerede er tegnet. Start aldrig forfra, medmindre brugeren beder om det. Ret eksisterende dele med "update" (brug deres id).
- Første tegning af en ting: 6-25 figurer, så den ligner noget med det samme (fx en raket: krop, spids, vinduer, finner, flammer).
- Brug klare farver, læg tingen midt på lærredet og stort, og giv hver figur et sigende id (krop, spids, vindue1 …).
- Ting bagved tegnes først (rækkefølgen i "add" er tegnerækkefølgen).${video ? `
- VIDEO: "motion" er bevægelser: {"ids":["krop","spids"] eller ["*"] for alt,"dx":0,"dy":-900,"rotate":0,"scale":1,"from":0,"to":5,"wiggle":0,"fade":""}.
  dx/dy er hvor langt det flytter sig i alt, rotate i grader, wiggle = rysten i pixels, fade "in"/"out". "seconds" er videoens længde (3-12).
  Lav en bevægelse der passer til tingen (raket letter, bil kører, sol går op). Tilføj gerne figurer der kun er med i videoen (røg, stjerner).` : ""}`;
  const now = scene.shapes.length ? `Tegnet indtil nu${scene.title ? ` ("${scene.title}")` : ""}:\n${describe(scene)}` : "Lærredet er tomt.";
  return [{ role: "system", content: sys }, { role: "user", content: `${now}\n\nBrugeren siger: "${String(said || "").slice(0, 600)}"` }];
}

// ---------- Geometri: omrids til 2D-tegning og 3D ----------
/** Omrids af en figur som punkter (cirkler og ellipser med n hjørner). Tekst har intet omrids. Ren funktion. */
export function outline(s, n = 40) {
  if (s.kind === "rect") {
    const { x, y, w, h } = s, r = Math.min(s.r || 0, w / 2, h / 2);
    if (!r) return [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
    const out = [], k = 6;
    for (const [cx, cy, a0] of [[x + w - r, y + r, -90], [x + w - r, y + h - r, 0], [x + r, y + h - r, 90], [x + r, y + r, 180]])
      for (let i = 0; i <= k; i++) { const a = ((a0 + (90 * i) / k) * Math.PI) / 180; out.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]); }
    return out;
  }
  if (s.kind === "circle" || s.kind === "ellipse") {
    const rx = s.kind === "circle" ? s.r : s.rx, ry = s.kind === "circle" ? s.r : s.ry;
    return Array.from({ length: n }, (_, i) => { const a = (2 * Math.PI * i) / n; return [s.cx + rx * Math.cos(a), s.cy + ry * Math.sin(a)]; });
  }
  if (s.kind === "polygon") return s.points.map((p) => [p[0], p[1]]);
  if (s.kind === "line") return ribbon(s.points, Math.max(2, s.width || 6));
  return [];
}

/** En streg som et smalt bånd (til 3D, hvor en streg skal have bredde). Ren funktion. */
export function ribbon(points, width) {
  if (points.length < 2) return [];
  const half = width / 2, left = [], right = [];
  for (let i = 0; i < points.length; i++) {
    const a = points[Math.max(0, i - 1)], b = points[Math.min(points.length - 1, i + 1)];
    let dx = b[0] - a[0], dy = b[1] - a[1]; const len = Math.hypot(dx, dy) || 1; dx /= len; dy /= len;
    left.push([points[i][0] - dy * half, points[i][1] + dx * half]); right.push([points[i][0] + dy * half, points[i][1] - dx * half]);
  }
  return [...left, ...right.reverse()];
}

/** Rammen om hele tegningen (til at centrere i 3D og til gem). Ren funktion. */
export function bounds(scene) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const s of scene.shapes) {
    const p = s.kind === "text" ? [[s.x - s.size * s.text.length * 0.3, s.y - s.size], [s.x + s.size * s.text.length * 0.3, s.y]] : outline(s, 16);
    for (const [x, y] of p) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  }
  return Number.isFinite(x0) ? { x0, y0, x1, y1, w: x1 - x0, h: y1 - y0, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2 } : { x0: 0, y0: 0, x1: W, y1: H, w: W, h: H, cx: W / 2, cy: H / 2 };
}

/**
 * Fra tegning til 3D: hver figur bliver en klods med sin dybde, lagt lag på lag forfra (senere figurer lidt foran),
 * centreret om (0,0) med y opad. Ren funktion – three.js-delen laver bare geometrien af det her.
 */
export function to3d(scene) {
  const b = bounds(scene), parts = [];
  let front = 0;
  scene.shapes.forEach((s, i) => {
    if (s.kind === "text") return;
    const pts = outline(s, 48).map(([x, y]) => [x - b.cx, b.cy - y]);
    if (pts.length < 3) return;
    const depth = s.depth || 40;
    // Store, bagerste figurer bliver tykke og står i midten; små detaljer lægges lidt foran det, de ligger på.
    const z = s.z ? s.z : i === 0 ? -depth / 2 : Math.min(front, 0) + i * 0.6 - depth / 2 + depth * 0.15;
    front = Math.max(front, z + depth);
    parts.push({ id: s.id, points: pts, depth, z, color: s.fill !== "none" ? s.fill : s.stroke !== "none" ? s.stroke : "#90caf9", round: s.kind === "circle" || s.kind === "ellipse" });
  });
  return { parts, size: Math.max(b.w, b.h, 1) };
}

// ---------- Video: hvor er hver figur på tidspunkt t? ----------
const ease = (k, how) => (how === "linear" ? k : k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2);
/** Midtpunkt af en figur (til drej og skalér). Ren funktion. */
export function center(s) {
  if (s.kind === "circle" || s.kind === "ellipse") return [s.cx, s.cy];
  if (s.kind === "rect") return [s.x + s.w / 2, s.y + s.h / 2];
  if (s.kind === "text") return [s.x, s.y];
  const p = s.points; return [p.reduce((a, q) => a + q[0], 0) / p.length, p.reduce((a, q) => a + q[1], 0) / p.length];
}

/**
 * Forskydning, drej, skalering og gennemsigtighed for hver figur på tidspunkt t (sekunder). Ren funktion.
 * Uden bevægelser tegnes figurerne frem én efter én (så selv en stillestående tegning bliver en lille film).
 */
export function frameAt(scene, t) {
  const motion = scene.motion || [], n = scene.shapes.length, map = new Map();
  const intro = motion.length ? Math.min(1.5, (scene.seconds || 6) * 0.25) : Math.min((scene.seconds || 6) * 0.8, 0.12 * n + 0.6);
  scene.shapes.forEach((s, i) => {
    const appear = n > 1 ? (intro * i) / n : 0;
    map.set(s.id, { dx: 0, dy: 0, rot: 0, scale: 1, alpha: Math.max(0, Math.min(1, (t - appear) / 0.35)) });
  });
  for (const m of motion) {
    const k = Math.max(0, Math.min(1, (t - m.from) / Math.max(0.01, m.to - m.from))), e = ease(k, m.ease);
    const ids = m.ids.includes("*") ? scene.shapes.map((s) => s.id) : m.ids;
    for (const id of ids) {
      const f = map.get(id); if (!f) continue;
      f.dx += m.dx * e; f.dy += m.dy * e; f.rot += m.rotate * e; f.scale *= 1 + (m.scale - 1) * e;
      if (m.wiggle && t >= m.from && t <= m.to) { f.dx += Math.sin(t * 37 + id.length) * m.wiggle; f.dy += Math.cos(t * 29 + id.length) * m.wiggle * 0.6; }
      if (m.fade === "in") f.alpha *= k; if (m.fade === "out") f.alpha *= 1 - k;
    }
  }
  return map;
}

/** Filnavn uden mærkelige tegn. Ren funktion. */
export const fileName = (scene, ext) => `${(scene.title || "tegning").toLowerCase().replace(/[^a-z0-9æøå]+/g, "-").replace(/^-|-$/g, "") || "tegning"}.${ext}`;

/** Fortryd-stak: højst 30 trin. Ren funktion. */
export function pushUndo(stack, scene) { return [...stack, scene].slice(-30); }

/**
 * De figurer i "add", der allerede er skrevet færdige i et svar, som stadig er på vej (streaming).
 * Så kan tegningen vokse frem, mens AI'en skriver. Ren funktion.
 */
export function partialAdds(raw) {
  const s = String(raw || ""), k = s.search(/"add"\s*:\s*\[/);
  if (k < 0) return [];
  let i = s.indexOf("[", k) + 1, depth = 0, start = -1, str = false, esc = false;
  const out = [];
  for (; i < s.length; i++) {
    const ch = s[i];
    if (str) { if (esc) esc = false; else if (ch === "\\") esc = true; else if (ch === '"') str = false; continue; }
    if (ch === '"') { str = true; continue; }
    if (ch === "{") { if (depth === 0) start = i; depth++; }
    else if (ch === "}") { depth--; if (depth === 0 && start >= 0) { try { out.push(JSON.parse(s.slice(start, i + 1))); } catch {} start = -1; } }
    else if (ch === "]" && depth === 0) break;
  }
  return out;
}
