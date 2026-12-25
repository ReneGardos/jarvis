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
  const sv = /^(?:jarvis )?(?:kan du )?(?:gem|gemme|download|hent)(?: (den|det|tegningen|billedet|videoen|filmen|et billede|en video|en film))?(?: (?:som|i) (?:en |et )?(video|film|mp4|billede|foto|png|fotos))?$/i.exec(t);
  if (sv) return { mode: "save", text: t, as: /video|film|mp4/.test(`${sv[1]} ${sv[2]}`) ? "video" : /billede|foto|png/.test(`${sv[1]} ${sv[2]}`) ? "image" : "" };
  const to = "(?:lav|gør|lave|gøre|lav den|lav det|gør den|gør det|lav tegningen|vis|vis den|vis det|skift|hop|gå|lav om|om)";
  if (rx("3d|3-d|tre d|tredimensionel|tredimensionelt|i 3d|i rummet|model").test(t) && new RegExp(to, "i").test(t)) return { mode: "3d", text: t };
  if (/^(?:3d|3-d|tre d)$/i.test(t)) return { mode: "3d", text: t };
  if (rx("video|film|animation|animér|animer|animeret|filmen|videoen").test(t) && new RegExp(to + "|til|en", "i").test(t)) return { mode: "video", text: t };
  if (rx("2d|todimensionel|tilbage til tegningen|flad igen|tilbage til 2d").test(t)) return { mode: "2d", text: t };
  return { mode: "draw", text: t };
}

// ---------- Scene ----------
export const emptyScene = (title = "") => ({ title, bg: "#0b1220", shapes: [], objects: {}, motion: [], seconds: 6, v: 2 });

/** De bevægelser, en ting kan have (tegnes af sketch-move.js). */
export const ACT_NAMES = ["kør", "gå", "flyv", "svøm", "sejl", "let", "land", "op", "ned", "fald", "svæv", "hop", "dans", "snur", "ryst", "puls", "blink"];

// ---------- Ting (objekter) ----------
// En ting (raket, hus, træ …) er en ramme på lærredet { x, y, w, h, rot, flip }. Dens dele har koordinater 0–100
// INDE i rammen, så delene altid passer sammen, og hele tingen kan flyttes, skaleres, drejes og spejlvendes præcist
// ved kun at ændre rammen. Figurer uden ting (gamle tegninger, frihåndsstreger) står direkte i lærredets koordinater.
/** Et pænt, kort navn til en ting. Ren funktion. */
export function objName(v) { return String(v ?? "").toLowerCase().normalize("NFC").replace(/[^\p{L}\p{N}_-]+/gu, "").slice(0, 24); }
/** Gør en ramme sikker. Ren funktion. */
export function cleanFrame(f, old = null) {
  if (!f || typeof f !== "object") return old;
  const b = Array.isArray(f.box) ? { x: f.box[0], y: f.box[1], w: f.box[2], h: f.box[3] } : f;
  return { x: num(b.x, -W, 2 * W, old?.x ?? W / 2 - 150), y: num(b.y, -H, 2 * H, old?.y ?? H / 2 - 150), w: num(b.w, 4, 3 * W, old?.w ?? 300), h: num(b.h, 4, 3 * H, old?.h ?? 300),
    rot: num(f.rot ?? f.rotate, -3600, 3600, old?.rot ?? 0) % 360, flip: f.flip === undefined ? !!old?.flip : !!f.flip };
}
/** Punkt fra tingens 0–100-koordinater til lærredet. Ren funktion. */
export function toCanvas(f, u, v) {
  let x = f.x + (u / 100) * f.w, y = f.y + (v / 100) * f.h;
  const cx = f.x + f.w / 2, cy = f.y + f.h / 2;
  if (f.flip) x = 2 * cx - x;
  if (f.rot) { const a = (f.rot * Math.PI) / 180, dx = x - cx, dy = y - cy; x = cx + dx * Math.cos(a) - dy * Math.sin(a); y = cy + dx * Math.sin(a) + dy * Math.cos(a); }
  return [x, y];
}
/**
 * Alle figurer i lærredets koordinater (det, der tegnes, bliver til 3D og bliver til video). Ren funktion.
 * Rektangler og ellipser i en drejet ting bliver til polygoner.
 */
export function resolve(scene) {
  const objs = scene.objects || {};
  return scene.shapes.map((s) => {
    const f = s.group && objs[s.group]; if (!f) return s;
    const sx = f.w / 100, sy = f.h / 100, k = Math.sqrt(sx * sy), turned = !!f.rot;
    const o = { ...s };
    if (s.kind === "text") { [o.x, o.y] = toCanvas(f, s.x, s.y); o.size = Math.max(6, s.size * sy); return o; }
    if (s.kind === "line") { o.points = s.points.map(([u, v]) => toCanvas(f, u, v)); o.width = Math.max(1, s.width * k); return o; }
    if (s.kind === "polygon") { o.points = s.points.map(([u, v]) => toCanvas(f, u, v)); if (f.flip) o.points.reverse(); return o; }
    if (!turned) {
      if (s.kind === "rect") { const [x0, y0] = toCanvas(f, s.x, s.y), [x1, y1] = toCanvas(f, s.x + s.w, s.y + s.h); return { ...o, x: Math.min(x0, x1), y: Math.min(y0, y1), w: Math.abs(x1 - x0), h: Math.abs(y1 - y0), r: (s.r || 0) * k }; }
      // en cirkel forbliver rund: radius regnes i % af tingens bredde
      const [cx, cy] = toCanvas(f, s.cx, s.cy);
      if (s.kind === "circle") return { ...o, cx, cy, r: s.r * sx };
      return { ...o, cx, cy, rx: s.rx * sx, ry: s.ry * sy };
    }
    const loc = s.kind === "circle" ? { ...s, kind: "ellipse", rx: s.r, ry: (s.r * sx) / sy } : s;
    return { ...o, kind: "polygon", points: outline(loc, 48).map(([u, v]) => toCanvas(f, u, v)) };
  });
}
/** Scenen med alle figurer på lærredet – klar til at tegne, 3D og video. Ren funktion. */
export const view = (scene) => ({ ...scene, shapes: resolve(scene) });
/** Find en ting ud fra det, René siger ("raketten", "det røde hus", "træet"). Ren funktion. */
export function findObject(scene, word) {
  const names = Object.keys(scene.objects || {}); if (!names.length) return "";
  const w = objName(word); if (!w) return "";
  if (names.includes(w)) return w;
  for (const suf of ["erne", "ene", "en", "et", "ne", "n", "t", "e"]) if (w.endsWith(suf) && names.includes(w.slice(0, -suf.length))) return w.slice(0, -suf.length);
  return names.find((n) => w.startsWith(n) && w.length - n.length <= 4) || names.find((n) => n.startsWith(w) && n.length - w.length <= 3) || "";
}
/** Flyt, skalér, drej eller spejlvend en hel ting – kun rammen ændres. Ren funktion. */
export function transformFrame(f, t) {
  const o = { ...f }, cx = f.x + f.w / 2, cy = f.y + f.h / 2;
  const sc = num(t.scale, 0.05, 20, 1), sw = num(t.sw ?? t.scaleX, 0.05, 20, 1) * sc, sh = num(t.sh ?? t.scaleY, 0.05, 20, 1) * sc;
  o.w = Math.max(4, f.w * sw); o.h = Math.max(4, f.h * sh);
  // Større/mindre: tingen bliver stående, hvor den står (bunden bliver på jorden), medmindre den også flyttes.
  // anchor "corner" = øverste venstre hjørne står fast (når man trækker i hjørnet), "center" = vokser fra midten.
  const anchor = t.anchor === "corner" || t.anchor === "center" ? t.anchor : "bottom";
  let ncx = cx + num(t.dx, -3 * W, 3 * W, 0), ncy = cy + num(t.dy, -3 * H, 3 * H, 0);
  if ((sw !== 1 || sh !== 1) && !Array.isArray(t.to)) {
    if (anchor === "bottom") ncy += f.h / 2 - o.h / 2;
    if (anchor === "corner") { ncx += o.w / 2 - f.w / 2; ncy += o.h / 2 - f.h / 2; }
  }
  if (Array.isArray(t.to)) { ncx = num(t.to[0], -W, 2 * W, ncx); ncy = num(t.to[1], -H, 2 * H, ncy); }
  o.x = ncx - o.w / 2; o.y = ncy - o.h / 2;
  if (t.rotate) o.rot = ((f.rot || 0) + num(t.rotate, -3600, 3600, 0)) % 360;
  if (t.flip) o.flip = !f.flip;
  return o;
}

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
  const g = objName(s.group ?? s.object); if (g) o.group = g;
  if (Array.isArray(s.from) && s.from.length) o.from = s.from.map(objName).filter(Boolean).slice(-6);   // hvilke ting delen kom fra (så en gruppe kan deles op)
  if (kind === "rect") Object.assign(o, { x: num(s.x, -200, W + 200, 0), y: num(s.y, -200, H + 200, 0), w: num(s.w, 1, W * 2, 100), h: num(s.h, 1, H * 2, 100), r: num(s.r, 0, 200, 0) });
  if (kind === "circle") Object.assign(o, { cx: num(s.cx, -200, W + 200, W / 2), cy: num(s.cy, -200, H + 200, H / 2), r: num(s.r, 1, 800, 50) });
  if (kind === "ellipse") Object.assign(o, { cx: num(s.cx, -200, W + 200, W / 2), cy: num(s.cy, -200, H + 200, H / 2), rx: num(s.rx, 1, 800, 80), ry: num(s.ry, 1, 800, 50) });
  if (kind === "polygon" || kind === "line") { o.points = pts(s.points); if (o.points.length < (kind === "polygon" ? 3 : 2)) return null; if (s.smooth === true && o.points.length > 2) o.smooth = true; }
  if (kind === "text") { o.text = String(s.text || "").slice(0, 80); if (!o.text) return null; Object.assign(o, { x: num(s.x, -200, W + 200, W / 2), y: num(s.y, -200, H + 200, H / 2), size: num(s.size, 8, 200, 40) }); if (o.fill === "none") o.fill = "#ffffff"; }
  const op = num(s.opacity, 0.04, 1, 1); if (op < 1) o.opacity = op; if (s.flat === true) o.flat = true;
  if (kind === "polygon" || kind === "rect" || kind === "circle" || kind === "ellipse") if (o.fill === "none" && o.stroke === "none") o.stroke = "#e3f2fd";
  return o;
}

/** Blød kurve gennem punkterne (Catmull-Rom). Ren funktion. */
export function curve(P, closed = false, k = 7) {
  const n = P.length; if (n < 3) return P.map((p) => [p[0], p[1]]); const at = (i) => (closed ? P[(i + n) % n] : P[Math.max(0, Math.min(n - 1, i))]), out = [];
  for (let i = 0; i < (closed ? n : n - 1); i++) { const a = at(i - 1), b = at(i), c = at(i + 1), d = at(i + 2); for (let j = 0; j < k; j++) { const t = j / k; out.push([0, 1].map((m) => 0.5 * (2 * b[m] + (c[m] - a[m]) * t + (2 * a[m] - 5 * b[m] + 4 * c[m] - d[m]) * t * t + (3 * b[m] - a[m] - 3 * c[m] + d[m]) * t ** 3))); } }
  if (!closed) out.push([P[n - 1][0], P[n - 1][1]]); return out;
}
/** Bad han selv om bogstaver eller tal på tegningen? Ren funktion. */
export const wantsLetters = (t) => /(?<!\p{L})(?:skriv\p{L}*|tekst\p{L}*|bogstav\p{L}*|ord|ordet|ordene|navn|navne\p{L}*|navnet|\p{L}*skilt\p{L}*|initial\p{L}*|årstal\p{L}*|nummer\p{L}*|tallet|tallene|logo\p{L}*|overskrift\p{L}*|titel|taleboble\p{L}*|der står|hvor der står|ur|uret)(?!\p{L})|["“”]/iu.test(String(t || ""));
/** AI'en skriver gerne navne på det, den tegner. Har ingen bedt om det, ryger teksten ud. Ren funktion. */
export function noLetters(ops, said, scene = null) {
  if (!ops || wantsLetters(said)) return ops; const old = new Set((scene?.shapes || []).filter((s) => s.kind === "text").map((s) => s.id));
  return { ...ops, ...(Array.isArray(ops.add) ? { add: ops.add.filter((s) => String(s?.kind || s?.type).toLowerCase() !== "text") } : {}), ...(Array.isArray(ops.update) ? { update: ops.update.filter((u) => u?.kind !== "text" && (u?.text === undefined || old.has(String(u.id)))) } : {}) };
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
  const out = { ...scene, shapes: ops?.clear ? [] : scene.shapes.map((s) => ({ ...s })), objects: ops?.clear ? {} : { ...(scene.objects || {}) }, motion: [...(scene.motion || [])] };
  const res = { added: [], changed: [], removed: [] };
  if (!ops || typeof ops !== "object") return { scene: out, ...res };
  if (typeof ops.title === "string" && ops.title.trim()) out.title = ops.title.trim().slice(0, 60);
  if (ops.bg) { out.bg = color(ops.bg, out.bg); if (ops.back === undefined) delete out.back; }   // en ren farve afløser et landskab
  if (ops.back !== undefined) { const b = cleanId(ops.back).toLowerCase(); if (b && b !== "ingen" && b !== "none") out.back = b; else delete out.back; }
  const ids = new Set(out.shapes.map((s) => s.id));
  let n = out.shapes.length;
  const fresh = (base) => { let id = base; while (ids.has(id)) id = `${base}${++n}`; ids.add(id); return id; };
  // nye ting og nye rammer (før delene, så delene kan lægges ind i dem)
  for (const o of Array.isArray(ops.objects) ? ops.objects : []) {
    const name = objName(o?.name ?? o?.object ?? o?.group); if (!name) continue;
    if (!out.objects[name] && Object.keys(out.objects).length >= 40) continue;
    out.objects[name] = cleanFrame(o, out.objects[name] || null); res.objects = [...(res.objects || []), name];
  }
  // hele ting flyttes/skaleres/drejes/spejlvendes præcist
  for (const t of Array.isArray(ops.transform) ? ops.transform : []) {
    const name = findObject(out, t?.name ?? t?.object ?? t?.group);
    if (name) { out.objects[name] = transformFrame(out.objects[name], t); res.moved = [...(res.moved || []), name]; continue; }
    // løse figurer (uden ting): flyt dem direkte
    const ids = new Set((Array.isArray(t?.ids) ? t.ids : []).map(cleanId));
    const dx = num(t?.dx, -3 * W, 3 * W, 0), dy = num(t?.dy, -3 * H, 3 * H, 0);
    out.shapes = out.shapes.map((s) => (ids.has(s.id) && !s.group ? shiftShape(s, dx, dy) : s));
  }
  for (const id of Array.isArray(ops.remove) ? ops.remove : []) {
    const obj = findObject(out, id);
    if (obj && !out.shapes.some((s) => s.id === cleanId(id))) {
      for (const s of out.shapes.filter((x) => x.group === obj)) { res.removed.push(s.id); ids.delete(s.id); }
      out.shapes = out.shapes.filter((x) => x.group !== obj); delete out.objects[obj]; continue;
    }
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
    if (s.group && !out.objects[s.group]) { const g = findObject(out, s.group); if (g) s.group = g; else delete s.group; }
    s.id = want && !ids.has(want) ? (ids.add(want), want) : fresh(want || `${s.kind[0]}${out.shapes.length + 1}`);
    out.shapes.push(s); res.added.push(s.id);
  }
  // forrest / bagerst: hele tingens dele flyttes i tegnerækkefølgen
  for (const o of Array.isArray(ops.order) ? ops.order : []) {
    const name = findObject(out, o?.name); if (!name) continue;
    const mine = out.shapes.filter((x) => x.group === name), rest = out.shapes.filter((x) => x.group !== name);
    out.shapes = o.to === "back" ? [...mine, ...rest] : [...rest, ...mine]; res.moved = [...(res.moved || []), name];
  }
  if (ops.split) { const n = findObject(out, ops.split); if (n && canSplit(out, n)) { const g = splitObject(out, n); out.shapes = g.shapes; out.objects = g.objects; out.sel = g.sel; res.objects = [...(res.objects || []), ...g.sel]; } }
  // saml flere ting til én
  if (ops.merge && Array.isArray(ops.merge.names)) {
    const names = ops.merge.names.map((n) => findObject(out, n)).filter(Boolean);
    if (names.length >= 2) { const g = mergeObjects(out, names, ops.merge.name); out.shapes = g.shapes; out.objects = g.objects; res.objects = [...(res.objects || []), g.last]; }
  }
  if (Array.isArray(ops.motion)) out.motion = cleanMotion(ops.motion, out.shapes);
  if (ops.seconds != null) out.seconds = num(ops.seconds, 2, 20, out.seconds || 6);
  // ting uden dele forsvinder igen
  for (const n of Object.keys(out.objects)) if (!out.shapes.some((s) => s.group === n)) delete out.objects[n];
  // bevægelser pr. ting (se sketch-move.js): en ny afløser den gamle, act "" stopper, og de forsvinder sammen med tingen
  let acts = ops.clear ? [] : [...(scene.acts || [])];
  for (const a of Array.isArray(ops.acts) ? ops.acts.slice(0, 40) : []) {
    const name = findObject(out, a?.name); if (!name) continue;
    acts = acts.filter((x) => x.name !== name);
    const act = objName(a.act); if (ACT_NAMES.includes(act)) acts.push({ name, act, dir: Math.sign(num(a.dir, -1, 1, 0)), laps: Math.round(num(a.laps, 1, 4, 1)) });
  }
  acts = acts.filter((a) => out.objects[a.name]);
  if (acts.length) out.acts = acts; else delete out.acts;
  const touched = [...(res.moved || []), ...(res.objects || [])].filter((n) => out.objects[n]);
  if (touched.length) out.last = touched.at(-1);
  else if (res.added.length) { const g = out.shapes.find((s) => s.id === res.added.at(-1))?.group; if (g) out.last = g; }
  if (out.last && !out.objects[out.last]) delete out.last;
  return { scene: out, ...res };
}

/** Flyt en løs figur. Ren funktion. */
export function shiftShape(s, dx, dy) {
  const o = { ...s };
  if (s.kind === "rect" || s.kind === "text") { o.x += dx; o.y += dy; }
  else if (s.kind === "circle" || s.kind === "ellipse") { o.cx += dx; o.cy += dy; }
  else o.points = s.points.map(([x, y]) => [x + dx, y + dy]);
  return o;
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

/** Scenen kort beskrevet til AI'en: tingene med deres rammer og dele (0–100 inde i tingen) – så den kan bygge videre. Ren funktion. */
export function describe(scene) {
  const r = (v) => Math.round(v);
  const one = (s) => {
    const where = s.kind === "rect" ? `x${r(s.x)} y${r(s.y)} w${r(s.w)} h${r(s.h)}` : s.kind === "circle" ? `cx${r(s.cx)} cy${r(s.cy)} r${r(s.r)}`
      : s.kind === "ellipse" ? `cx${r(s.cx)} cy${r(s.cy)} rx${r(s.rx)} ry${r(s.ry)}` : s.kind === "text" ? `"${s.text}" x${r(s.x)} y${r(s.y)}`
      : `pts ${s.points.map((p) => r(p[0]) + "," + r(p[1])).join(" ")}`;
    return `  ${s.id} ${s.kind}${s.label ? " (" + s.label + ")" : ""} ${where} fill ${s.fill}`;
  };
  const out = [];
  for (const [n, f] of Object.entries(scene.objects || {})) {
    out.push(`TING ${n}: box [${r(f.x)},${r(f.y)},${r(f.w)},${r(f.h)}]${f.rot ? ` drejet ${r(f.rot)}°` : ""}${f.flip ? " spejlvendt" : ""}${scene.last === n ? " ← den sidste René talte om" : ""}${scene.sel?.includes(n) && scene.sel.length > 1 ? " [VALGT]" : ""} – dele (0-100 inde i tingen):`);
    out.push(...scene.shapes.filter((s) => s.group === n).map(one));
  }
  const loose = scene.shapes.filter((s) => !s.group || !scene.objects?.[s.group]);
  if (loose.length) { out.push("LØSE FIGURER (lærredets koordinater):"); out.push(...loose.map(one)); }
  return out.join("\n").slice(0, 6000);
}

/** Beskeder til AI'en: én sætning ad gangen → små ændringer i JSON. Ren funktion. */
export function sketchPrompt(scene, said, { video = false, lib = [], backs = [] } = {}) {
  const sys = `Du tegner på et lærred, mens brugeren taler dansk. Lærredet er ${W} bredt og ${H} højt, (0,0) er øverst til venstre.
Tegningen består af TING (en raket, et hus, et træ, en sol …). Hver ting har en ramme "box":[x,y,w,h] på lærredet, og dens dele
tegnes i tingens EGNE koordinater fra 0 til 100 (0,0 = rammens øverste venstre hjørne, 100,100 = nederste højre). Så passer delene altid sammen.
Svar KUN med JSON:
{"title":"kort titel",
 "objects":[{"name":"raket","box":[x,y,w,h]}],          ← nye ting (eller ny ramme til en ting)
 "add":[{"group":"raket","id":"krop","kind":"rect","x":35,"y":20,"w":30,"h":60}, …],   ← dele, i tingens 0-100-koordinater
 "update":[{"id":"…", felter}],                          ← ret en del (samme koordinater som den har)
 "transform":[{"name":"raket","dx":0,"dy":0,"scale":1,"rotate":0,"flip":false,"to":[x,y]}],  ← flyt/skalér/drej/spejlvend HELE tingen
 "order":[{"name":"træ","to":"front"|"back"}],             ← læg en ting forrest/bagerst
 "merge":{"names":["hus","træ"],"name":"hjem"},              ← saml flere ting til én
 "remove":["id eller ting-navn"], "bg":"#rrggbb"${backs.length ? `, "back":"${backs.join("|")}"   ← færdigt landskab bag tegningen ("" = intet)
` : ""}${video ? ',"acts":[{"name":"bil","act":"kør","dir":1}],"motion":[…],"seconds":6' : ""}${lib.length ? `,
 "lib":[{"kind":"bil","name":"bil","box":[x,y,w,h],"color":"#rrggbb"}]   ← FÆRDIGE ting, tegnet pænt: ${lib.join(", ")}` : ""}}
Dele: {"kind":"rect","x","y","w","h","r"} · {"kind":"circle","cx","cy","r"} · {"kind":"ellipse","cx","cy","rx","ry"} · {"kind":"polygon","points":[[x,y],…]}
· {"kind":"line","points":[[x,y],…],"width":2} · polygon og line kan have "smooth":true = bløde kurver gennem punkterne (brug det til dyr, planter, tøj, skyer, karosserier) · {"kind":"text","text":"…","x","y","size":10}.
En cirkels "r" er i % af tingens BREDDE (så den altid er rund); tekststørrelse i % af højden. Alle kan have "fill"/"stroke" (#rrggbb), "opacity" (0.1-1: læg skygge med fill "#000000" opacity 0.15 og lys med "#ffffff" opacity 0.25 oven på formen), "label" og "depth" (3D-tykkelse 5-200).
Eksempel – "tegn en raket": objects [{"name":"raket","box":[400,80,200,520]}], add: krop rect x30 y22 w40 h56 · spids polygon [[30,22],[50,0],[70,22]] ·
vindue circle cx50 cy40 r9 · finne1 polygon [[30,60],[10,85],[30,78]] · finne2 polygon [[70,60],[90,85],[70,78]] · flamme polygon [[38,78],[50,100],[62,78]].
Regler:
- Beder brugeren om noget, der slet IKKE er en tegning (et dokument, en pdf, en graf, et brev, en liste, en mail, et svar), så tegn det ikke. Svar kun {"andet":true}.
- Gør PRÆCIS det, brugeren siger – hverken mere eller mindre. Byg VIDERE på det, der er tegnet; start kun forfra, hvis brugeren beder om det.
- Ny ting: vælg en box med rigtige proportioner (et træ er højt, en bil er bred), læg den hvor brugeren siger – ellers på fri plads.
  "ved siden af/under/over/på/i" en anden ting: beregn box ud fra den anden tings box, så de ikke overlapper forkert og står på samme jord.
- Noget på en ting (dør på huset, vindue på raketten): "add" med tingens "group" og 0-100-koordinater inde i tingen.
- Flyt, større, mindre, drej, spejlvend, læg et andet sted: brug "transform" på tingen – ALDRIG update på hver del. scale 1.3 = større, 0.75 = mindre.
  "den/det" = den ting, René sidst talte om (markeret ← i listen). "dem" = de ting, der er [VALGT] (lav en transform pr. ting).
- Farve, form eller størrelse på én del: "update" på den del. Farv hele tingen: update på alle dens dele.
${lib.length ? `- Findes tingen blandt de færdige (lib), så brug "lib" (med "color" hvis der er sagt en farve) og byg evt. videre på den med "add"/"update"
  (delene hedder fx krop, tag, mur, dør, vindue1, hjul1 …; se dem i listen næste gang). Tegn selv med "objects"+"add", når tingen ikke findes.
` : ""}- Første tegning af en ting: 18-40 dele. Tænk først: hvordan ser den ud i virkeligheden, hvad gør den genkendelig, og hvordan er proportionerne?
  Tegn så 1) de store former med rigtige omrids (smooth polygon frem for kasser, når den er rund), 2) de dele, den består af, 3) skygge i en mørkere tone på undersiden og lys i en lysere tone øverst,
  4) små detaljer: øjne med lysglimt, kanter, vinduer, samlinger, mønster. Farver, der passer sammen – ikke kun én. Sigende id'er (krop, spids, vindue1 …).
- INGEN bogstaver, ord, navne eller tal på tegningen, medmindre brugeren udtrykkeligt beder om tekst. Sæt ikke navne på delene: brug "label" til det.
- Dele bagved tegnes først (rækkefølgen i "add"). Rammen skal være på lærredet.${video ? `
- VIDEO: brug helst "acts" – en færdig bevægelse for en hel ting: ${ACT_NAMES.join(", ")} (let = letter, op/ned = solen står op/går ned; dir 1 = højre, -1 = venstre).
  Kun hvis ingen af dem passer: "motion" er bevægelser: {"ids":["krop","spids"] eller ["*"] for alt,"dx":0,"dy":-900,"rotate":0,"scale":1,"from":0,"to":5,"wiggle":0,"fade":""}.
  ids er dele-id'er. dx/dy er hvor langt det flytter sig i alt (lærredets pixels), rotate i grader, wiggle = rysten, fade "in"/"out". "seconds" = længde (3-12).
  Lav en bevægelse der passer til tingen (raket letter, bil kører, sol går op). Tilføj gerne dele der kun er med i videoen (røg, stjerner).` : ""}`;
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
  if (s.kind === "polygon") return s.smooth ? curve(s.points, true) : s.points.map((p) => [p[0], p[1]]);
  if (s.kind === "line") return ribbon(s.smooth ? curve(s.points) : s.points, Math.max(2, s.width || 6));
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
    if (s.kind === "text" || s.opacity < 1) return;   // skygge og lys er kun til den flade tegning
    const pts = outline(s, 48).map(([x, y]) => [x - b.cx, b.cy - y]);
    if (pts.length < 3) return;
    const depth = s.depth || 40;
    // Store, bagerste figurer bliver tykke og står i midten; små detaljer lægges lidt foran det, de ligger på.
    const z = s.z ? s.z : i === 0 ? -depth / 2 : Math.min(front, 0) + i * 0.6 - depth / 2 + depth * 0.15;
    front = Math.max(front, z + depth);
    parts.push({ id: s.id, group: s.group || "", points: pts, depth, z, color: s.fill !== "none" ? s.fill : s.stroke !== "none" ? s.stroke : "#90caf9", round: s.kind === "circle" || s.kind === "ellipse" });
  });
  return { parts, size: Math.max(b.w, b.h, 1), cx: b.cx, cy: b.cy };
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
    if (scene.acts?.length) { map.set(s.id, { dx: 0, dy: 0, rot: 0, scale: 1, alpha: scene.fades?.[s.group] ?? 1 }); return; }   // ting i bevægelse er der fra start (videoen kører i ring)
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
export const partialAdds = (raw) => partialList(raw, "add");
/** Færdigskrevne elementer i en liste ("add", "objects" …) i et svar, der stadig er på vej. Ren funktion. */
export function partialList(raw, key) {
  const s = String(raw || ""), k = s.search(new RegExp(`"${key}"\\s*:\\s*\\[`));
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

// ---------- Hurtige kommandoer uden AI (præcise og med det samme) ----------
const AMOUNT = { "en lille smule": 0.4, "en smule": 0.5, "lidt": 0.5, "lidt mere": 0.6, "meget": 2.2, "rigtig meget": 3, "helt": 4 };
const DIRS = { venstre: [-1, 0], højre: [1, 0], op: [0, -1], opad: [0, -1], ned: [0, 1], nedad: [0, 1] };
const NUMS = { en: 1, et: 1, to: 2, tre: 3, fire: 4, halv: 0.5, halvt: 0.5, dobbelt: 2 };
/**
 * "flyt raketten til venstre", "gør den større", "lidt mindre", "drej huset 45 grader", "spejlvend den", "slet træet",
 * "læg solen øverst til højre", "flyt den til midten" → { ops, say } – eller null (så må AI'en tage den). Ren funktion.
 */
function quickOne(text, scene) {
  const t = norm(text).replace(/^(?:jarvis )?(?:kan du |vil du |prøv at )?(?:lige )?/, "");
  if (!Object.keys(scene.objects || {}).length) return null;
  const P = "(den her|det her|den|det|dem|\\p{L}+)";
  const who = (w) => {
    if (!w || /^(den|det|dem|den her|det her)$/.test(w)) return scene.last && scene.objects[scene.last] ? scene.last : Object.keys(scene.objects).length === 1 ? Object.keys(scene.objects)[0] : "";
    const ws = w.split(" "); return findObject(scene, ws.at(-1)) || findObject(scene, ws[0]);
  };
  const amt = (m) => AMOUNT[(m || "").trim()] ?? 1;
  let m;
  const SPOTS = { midten: [0.5, 0.5], "i midten": [0.5, 0.5], "øverst til venstre": [0.2, 0.2], "øverst til højre": [0.8, 0.2], "nederst til venstre": [0.2, 0.8], "nederst til højre": [0.8, 0.8], øverst: [0.5, 0.2], nederst: [0.5, 0.8], "til venstre": [0.2, 0.5], "til højre": [0.8, 0.5] };
  if ((m = new RegExp(`^(?:flyt|ryk|læg|sæt|placer)(?: ${P})? (?:ind |hen |over )?(?:til |i |på )?(midten|i midten|øverst til venstre|øverst til højre|nederst til venstre|nederst til højre|øverst|nederst)(?: (?:af|på|i) (?:lærredet|billedet|tegningen|siden))?$`, "u").exec(t))) {
    const name = who(m[1]); if (!name) return null;
    const f = scene.objects[name], [px, py] = SPOTS[m[2]];
    const cx = Math.min(W - f.w / 2, Math.max(f.w / 2, px * W)), cy = Math.min(H - f.h / 2, Math.max(f.h / 2, py * H));
    return { ops: { transform: [{ name, to: [cx, cy] }] }, say: `Lagt ${m[2].replace(/^i /, "i ")}`, name };
  }
  // flyt
  if ((m = new RegExp(`^(?:flyt|ryk|skub|træk)(?: ${P})?(?: (en lille smule|en smule|lidt mere|lidt|rigtig meget|meget|helt))?(?: (?:til|mod|over til))? ?(venstre|højre|op|opad|ned|nedad)(?: (?:på|i) (?:lærredet|billedet|tegningen|siden))?$`, "u").exec(t))) {
    const name = who(m[1]); if (!name) return null;
    const [ux, uy] = DIRS[m[3]], step = 90 * amt(m[2]);
    return { ops: { transform: [{ name, dx: ux * step, dy: uy * step }] }, say: `Flyttet ${m[3].replace(/ad$/, "")}`, name };
  }
  // større / mindre
  if ((m = new RegExp(`^(?:gør|lav|gøre|lave)(?: ${P})?(?: (en lille smule|en smule|lidt mere|lidt|rigtig meget|meget|dobbelt så|halvt så|tre gange så|to gange så))? (større|mindre|stor|lille|bredere|smallere|højere|lavere)$`, "u").exec(t))) {
    const name = who(m[1]); if (!name) return null;
    const how = m[2] || "", up = /større|stor|bredere|højere/.test(m[3]);
    let k = /dobbelt|to gange/.test(how) ? 2 : /tre gange/.test(how) ? 3 : /halvt/.test(how) ? 2 : 1 + 0.3 * amt(how);
    if (!up) k = 1 / k;
    const op = /bredere|smallere/.test(m[3]) ? { sw: k } : /højere|lavere/.test(m[3]) ? { sh: k } : { scale: k };
    return { ops: { transform: [{ name, ...op }] }, say: up ? "Større" : "Mindre", name };
  }
  // drej
  if ((m = new RegExp(`^(?:drej|vip|rotér|roter)(?: ${P})?(?: (\\d+|en|to|tre|halv) ?(?:grader|°))?(?: (?:til|mod) (venstre|højre))?$`, "u").exec(t))) {
    const name = who(m[1]); if (!name) return null;
    let deg = m[2] ? (/^\d+$/.test(m[2]) ? +m[2] : (NUMS[m[2]] || 1) * 90) : 15;
    if (m[3] === "venstre") deg = -deg;
    return { ops: { transform: [{ name, rotate: deg }] }, say: `Drejet ${Math.abs(deg)}°`, name };
  }
  if ((m = new RegExp(`^(?:spejlvend|vend|spejl)(?: ${P})?(?: om)?$`, "u").exec(t))) {
    const name = who(m[1]); if (!name) return null;
    return { ops: { transform: [{ name, flip: true }] }, say: "Spejlvendt", name };
  }
  // slet en ting
  if ((m = new RegExp(`^(?:slet|fjern|tag)(?: ${P})(?: væk)?$`, "u").exec(t))) {
    const name = who(m[1]); if (!name) return null;
    return { ops: { remove: [name] }, say: `${name[0].toUpperCase() + name.slice(1)} er fjernet`, name };
  }
  return null;
}

// ---------- Tryk og træk ----------
const inside = (pts, x, y) => { let c = false; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) { const [xi, yi] = pts[i], [xj, yj] = pts[j]; if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c; } return c; };
/** Hvilken ting ligger øverst under punktet (lærredets koordinater)? "" hvis ingen. Ren funktion. */
export function objectAt(scene, x, y) {
  const shapes = resolve(scene);
  for (let i = shapes.length - 1; i >= 0; i--) {
    const s = shapes[i]; if (!s.group || !scene.objects?.[s.group]) continue;
    if (s.kind === "text") { if (Math.abs(x - s.x) < s.size * s.text.length * 0.3 && y < s.y + 4 && y > s.y - s.size) return s.group; continue; }
    const pts = outline(s, 32); if (pts.length >= 3 && inside(pts, x, y)) return s.group;
    if (s.kind === "line" && s.points.some(([px, py]) => Math.hypot(px - x, py - y) < Math.max(10, s.width))) return s.group;
  }
  return "";
}
/** Rammen om en ting, som den ses (efter drej/spejl). Ren funktion. */
export function objectBounds(scene, name) {
  return bounds({ ...scene, shapes: resolve(scene).filter((s) => s.group === name) });
}

// ---------- Flere ting på én gang ----------
/** Den samlede ramme om flere ting (som de ses). Ren funktion. */
export function groupFrame(scene, names) {
  const bs = names.map((n) => objectBounds(scene, n));
  const x0 = Math.min(...bs.map((b) => b.x0)), y0 = Math.min(...bs.map((b) => b.y0)), x1 = Math.max(...bs.map((b) => b.x1)), y1 = Math.max(...bs.map((b) => b.y1));
  return { x: x0, y: y0, w: Math.max(4, x1 - x0), h: Math.max(4, y1 - y0), rot: 0, flip: false };
}
/** Én flytning/skalering/drejning af en hel gruppe → én transform pr. ting, så de bevarer deres indbyrdes placering. Ren funktion. */
export function spreadTransform(scene, names, t) {
  const G = groupFrame(scene, names), G2 = transformFrame(G, t);
  const gc = [G.x + G.w / 2, G.y + G.h / 2], gc2 = [G2.x + G2.w / 2, G2.y + G2.h / 2];
  const sx = G2.w / G.w, sy = G2.h / G.h, rot = (G2.rot || 0) - (G.rot || 0), a = (rot * Math.PI) / 180;
  return names.map((name) => {
    const f = scene.objects[name];
    let dx = f.x + f.w / 2 - gc[0], dy = f.y + f.h / 2 - gc[1];
    if (G2.flip) dx = -dx;
    dx *= sx; dy *= sy;
    const rx = dx * Math.cos(a) - dy * Math.sin(a), ry = dx * Math.sin(a) + dy * Math.cos(a);
    return { name, to: [gc2[0] + rx, gc2[1] + ry], ...(sx !== 1 ? { sw: sx } : {}), ...(sy !== 1 ? { sh: sy } : {}), ...(rot ? { rotate: rot } : {}), ...(G2.flip ? { flip: true } : {}), anchor: "center" };
  });
}
const ALL = /(?:^| )(det hele|hele tegningen|alt sammen|alting|alt|alle sammen|alle tingene|alle|dem alle|dem allesammen|dem)(?= |$)/;
/**
 * Hurtige kommandoer (se quickOne) – også for flere ting: "flyt det hele til venstre", "gør dem større",
 * "slet alt", hvor "dem" er de ting, René har valgt (scene.sel), og "det hele"/"alt" er alle ting. Ren funktion.
 */
export function quickOps(text, scene) {
  const t = norm(text);
  const m = ALL.exec(t), names = Object.keys(scene.objects || {});
  if (!m) {
    // "den" med flere valgt = de valgte
    if (scene.sel?.length > 1 && /(?:^| )(den|det|den her|det her)(?= |$)/.test(t) && !/\b(?:tegn|lav en|tilføj)\b/.test(t)) return quickMany_(t.replace(/(?:^| )(den her|det her|den|det)(?= |$)/, " den"), scene, scene.sel.filter((n) => scene.objects[n]));
    return quickOne(text, scene);
  }
  const who = m[1] === "dem" && scene.sel?.length ? scene.sel.filter((n) => scene.objects[n]) : names;
  if (!who.length) return null;
  if (who.length === 1) return quickOne(t.replace(ALL, " den"), { ...scene, last: who[0] });
  return quickMany_(t.replace(ALL, " den"), scene, who);
}
function quickMany_(t, scene, who) {
  const G = groupFrame(scene, who), tmp = { ...scene, objects: { ...scene.objects, __alle: G }, last: "__alle" };
  const q = quickOne(t, tmp); if (!q) return null;
  if (q.ops.remove) return { ops: { remove: who }, say: `${who.length} ting fjernet`, name: "", names: who };
  const tr = q.ops.transform?.[0]; if (!tr) return null;
  const { name: _n, ...rest } = tr;
  return { ops: { transform: spreadTransform(scene, who, rest) }, say: q.say, name: who.at(-1), names: who };
}

/** En figur i lærredets koordinater → 0–100 inde i rammen G (modsat af resolve). Ren funktion. */
function toLocal(r, G) {
  const sx = G.w / 100, sy = G.h / 100, k = Math.sqrt(sx * sy), U = (x) => ((x - G.x) / G.w) * 100, V = (y) => ((y - G.y) / G.h) * 100;
  if (r.kind === "rect") return { ...r, x: U(r.x), y: V(r.y), w: r.w / sx, h: r.h / sy, r: (r.r || 0) / k };
  if (r.kind === "circle") return { ...r, cx: U(r.cx), cy: V(r.cy), r: r.r / sx };
  if (r.kind === "ellipse") return { ...r, cx: U(r.cx), cy: V(r.cy), rx: r.rx / sx, ry: r.ry / sy };
  if (r.kind === "text") return { ...r, x: U(r.x), y: V(r.y), size: r.size / sy };
  return { ...r, points: r.points.map(([x, y]) => [U(x), V(y)]), ...(r.kind === "line" ? { width: r.width / k } : {}) };
}
/** Kan tingen deles op (er den lavet af "gruppér")? Ren funktion. */
export const canSplit = (scene, name) => scene.shapes.some((s) => s.group === name && s.from?.length);
/** Del en gruppe op i de ting, den blev lavet af – hvor de står nu, også efter flyt, skalér og drej. Ren funktion. */
export function splitObject(scene, group) {
  if (!scene.objects?.[group] || !canSplit(scene, group)) return scene;
  const flat = resolve(scene), objects = { ...scene.objects }, names = new Map(); delete objects[group];
  for (const s of scene.shapes) if (s.group === group) {
    const was = s.from?.at(-1) || group; if (names.has(was)) continue;
    let nn = was, n = 1; const base = was.replace(/\d+$/, "") || was; while (objects[nn]) nn = `${base}${++n}`;
    const b = bounds({ shapes: flat.filter((_, i) => scene.shapes[i].group === group && (scene.shapes[i].from?.at(-1) || group) === was) });
    objects[nn] = { x: b.x0, y: b.y0, w: Math.max(4, b.w), h: Math.max(4, b.h), rot: 0, flip: false }; names.set(was, nn);
  }
  const shapes = scene.shapes.map((s, i) => {
    if (s.group !== group) return s;
    const nn = names.get(s.from?.at(-1) || group), o = { ...toLocal(flat[i], objects[nn]), group: nn }, rest = (s.from || []).slice(0, -1);
    if (rest.length) o.from = rest; else delete o.from;
    return o;
  });
  const made = [...names.values()];
  return { ...scene, shapes, objects, last: made.at(-1), sel: made };
}
/** "del gruppen op", "opløs gruppen", "skil dem ad" → { ops } uden AI. Ren funktion. */
export function quickSplit(text, scene) {
  const t = norm(text).replace(/^(?:jarvis )?(?:kan du |vil du )?(?:lige )?/, "");
  const m = /^(?:del|skil|split|opløs|opdel|afgruppér|afgrupper)(?: (den her|det her|den|det|dem|\p{L}+\d*))?(?: (?:op|ad))?(?: igen)?$/u.exec(t);
  if (!m) return null;
  const groups = Object.keys(scene.objects || {}).filter((n) => canSplit(scene, n));
  const name = !m[1] || /^(den|det|dem|den her|det her)$/.test(m[1]) ? (groups.includes(scene.last) ? scene.last : groups.length === 1 ? groups[0] : "") : findObject(scene, m[1]);
  if (!name || !groups.includes(name)) return null;
  const sel = splitObject(scene, name).sel;
  return { ops: { split: name }, say: `Delt op i ${sel.length} ting`, name: sel.at(-1), names: sel };
}

/** Saml flere ting til én ting (fx "gruppér huset og træet"): delene regnes om til den nye rammes 0–100. Ren funktion. */
export function mergeObjects(scene, names, newName = "") {
  const list = names.filter((n) => scene.objects?.[n]); if (list.length < 2) return scene;
  const G = groupFrame(scene, list);
  let name = objName(newName) || "gruppe", n = 1; const base = name;
  while (scene.objects[name] && !list.includes(name)) name = `${base}${++n}`;
  const flat = resolve(scene), mine = new Set(list);
  const shapes = scene.shapes.map((s, i) => (mine.has(s.group) ? { ...toLocal(flat[i], G), group: name, from: [...(s.from || []), s.group].slice(-6) } : s));
  const objects = { ...scene.objects }; for (const n of list) delete objects[n];
  objects[name] = G;
  return { ...scene, shapes, objects, last: name, sel: [] };
}

/** "gruppér huset og træet", "gruppér dem", "saml det hele til én" → { ops } uden AI. Ren funktion. */
export function quickGroup(text, scene) {
  const t = norm(text).replace(/^(?:jarvis )?(?:kan du |vil du )?(?:lige )?/, "");
  const m = /^(?:gruppér|grupper|saml|sæt sammen)(?: (.+?))?(?: (?:til|i) (?:en|én|et|ét)(?: ting| gruppe)?| sammen)?$/u.exec(t);
  if (!m) return null;
  const w = (m[1] || "").trim();
  let names;
  if (!w || /^(dem|de valgte|dem her)$/.test(w)) names = (scene.sel || []).filter((n) => scene.objects?.[n]);
  else if (/^(det hele|alt|alle|alt sammen|alle sammen|alle tingene)$/.test(w)) names = Object.keys(scene.objects || {});
  else names = w.split(/,| og /).map((x) => findObject(scene, x.trim().split(" ").at(-1))).filter(Boolean);
  names = [...new Set(names)];
  if (names.length < 2) return null;
  let name = "gruppe", n = 1; while (scene.objects[name]) name = `gruppe${++n}`;
  return { ops: { merge: { names, name } }, say: `${names.length} ting samlet til én – sig “gruppen”`, name };
}
