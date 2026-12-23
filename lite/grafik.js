// Design-studie (i stil med Canva): flyers, plakater, opslag, invitationer, CV, præsentationer m.m.
// Et design er sider med elementer, der ligger frit (x, y, bredde, højde, drej). Samme model bruges af editoren,
// af AI'en (der bygger og retter designet sætning for sætning) og af PDF/PNG-eksporten.
// Rene funktioner – ingen DOM (tests/grafik.test.js). Tegning: grafik-render.js. Editor: grafik-ui.js.

/** Formater: bredde/højde i design-pixels og papirstørrelse i mm (til PDF). */
export const FORMATS = {
  a4: { label: "A4 stående", w: 794, h: 1123, mm: [210, 297] },
  a4l: { label: "A4 liggende", w: 1123, h: 794, mm: [297, 210] },
  a5: { label: "A5 flyer", w: 559, h: 794, mm: [148, 210] },
  a3: { label: "Plakat A3", w: 1123, h: 1587, mm: [297, 420] },
  ig: { label: "Instagram-opslag", w: 1080, h: 1080, mm: [190.5, 190.5] },
  story: { label: "Story / Reels", w: 1080, h: 1920, mm: [190.5, 338.7] },
  fb: { label: "Facebook-cover", w: 1640, h: 624, mm: [289.3, 110.1] },
  slide: { label: "Præsentation 16:9", w: 1920, h: 1080, mm: [338.7, 190.5] },
  kort: { label: "Visitkort", w: 1004, h: 591, mm: [85, 50] },
  invitation: { label: "Invitation (A5 liggende)", w: 794, h: 559, mm: [210, 148] },
  a6: { label: "Postkort A6", w: 559, h: 397, mm: [148, 105] },
  yt: { label: "YouTube-miniature", w: 1280, h: 720, mm: [225.8, 127] },
  li: { label: "LinkedIn-opslag", w: 1200, h: 627, mm: [211.7, 110.6] },
  pin: { label: "Pinterest-pin", w: 1000, h: 1500, mm: [176.4, 264.6] },
};

/** Figurer (type "shape") – tegnes som en polygon ud fra boksen. */
export const SHAPES = { star: "Stjerne", heart: "Hjerte", arrow: "Pil", bubble: "Taleboble", hexagon: "Sekskant", badge: "Mærke", diamond: "Rombe", cross: "Plus" };
/** Ikoner (emoji som tekst – findes på alle enheder og kommer med i PDF'en som billede). */
export const ICONS = ["⭐", "❤️", "✅", "📍", "📞", "✉️", "🌐", "🕒", "📅", "🎉", "🎄", "🎁", "☕", "🍽️", "🏠", "🚗", "🧹", "💡", "🔥", "⚡", "🌿", "☀️", "❄️", "🎵", "📸", "🛒", "💰", "🏆", "👍", "👉"];

/** Skrifttyper (kun dem, alle telefoner og computere har – så designet ser ens ud overalt og i PDF'en). */
export const FONTS = {
  sans: { label: "Moderne", css: '-apple-system, "Segoe UI", Helvetica, Arial, sans-serif' },
  serif: { label: "Klassisk", css: 'Georgia, "Times New Roman", serif' },
  display: { label: "Fed overskrift", css: 'Impact, "Arial Black", "Helvetica Neue", sans-serif' },
  rounded: { label: "Rund", css: 'ui-rounded, "SF Pro Rounded", "Arial Rounded MT Bold", "Trebuchet MS", sans-serif' },
  hand: { label: "Håndskrift", css: '"Segoe Script", "Bradley Hand", "Snell Roundhand", cursive' },
  mono: { label: "Skrivemaskine", css: '"Courier New", Courier, monospace' },
};

export const TYPES = ["text", "rect", "ellipse", "triangle", "line", "image", "shape", "qr"];
const COLOR = /^#(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
const NAMED = { hvid: "#ffffff", sort: "#111111", rød: "#e53935", blå: "#1e66f5", grøn: "#2e7d32", gul: "#fbc02d", orange: "#fb8c00", lilla: "#7b1fa2", pink: "#ec407a", grå: "#9e9e9e", guld: "#c9a227", brun: "#6d4c41", turkis: "#00acc1", none: "none", ingen: "none", transparent: "none" };
/** Gyldig farve eller reserve. Ren funktion. */
export const color = (c, d = "#111111") => { const s = String(c ?? "").trim().toLowerCase(); return COLOR.test(s) ? s : NAMED[s] || d; };
const num = (v, lo, hi, d) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };
const cleanId = (id) => String(id ?? "").replace(/[^\p{L}\p{N}_-]+/gu, "").slice(0, 32);
/** Kun billeder fra https eller indlejrede billeder. */
export const safeSrc = (u) => (/^(https:\/\/|data:image\/(png|jpe?g|webp|gif);base64,)/i.test(String(u || "")) ? String(u) : "");
/** Et link, der må stå i et design: kun http(s), mailto og tel. Et domæne uden https får det på. Ren funktion. */
export function safeLink(u) {
  let s = String(u ?? "").trim().slice(0, 500);
  if (!s) return "";
  if (/^(www\.)?[a-z0-9-]+(\.[a-z0-9-]+)+(\/\S*)?$/i.test(s)) s = "https://" + s;
  if (/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(s)) s = "mailto:" + s;
  if (/^\+?[\d ]{8,}$/.test(s)) s = "tel:" + s.replace(/ /g, "");
  return /^(https?:\/\/[^\s"<>]+|mailto:[^\s"<>]+|tel:\+?\d{6,})$/i.test(s) ? s : "";
}
let _n = 0;
export const newId = (p = "e") => p + Date.now().toString(36).slice(-4) + (++_n).toString(36);

/** Gør ét element sikkert: kendt type, tal inden for siden (lidt udenfor er ok), gyldige farver og skrift. Ren funktion. */
export function cleanEl(e, fmt = FORMATS.a4, id) {
  if (!e || typeof e !== "object") return null;
  const type = String(e.type || e.kind || "").toLowerCase();
  if (!TYPES.includes(type)) return null;
  const W = fmt.w, H = fmt.h;
  const o = { id: cleanId(e.id) || id || newId(), type,
    x: num(e.x, -W, 2 * W, 0), y: num(e.y, -H, 2 * H, 0), w: num(e.w, 2, 3 * W, type === "text" ? W * 0.6 : 200), h: num(e.h, 1, 3 * H, type === "text" ? 80 : 200),
    rot: num(e.rot, -360, 360, 0), opacity: num(e.opacity, 0, 1, 1) };
  if (e.name) o.name = String(e.name).slice(0, 30);
  if (e.lock) o.lock = true;
  if (e.hidden) o.hidden = true;
  if (e.group) o.group = cleanId(e.group);
  const link = safeLink(e.link); if (link) o.link = link;
  if (type === "text") {
    o.text = String(e.text ?? "").replace(/\r/g, "").slice(0, 2000);
    if (!o.text.trim()) return null;
    o.font = FONTS[e.font] ? e.font : "sans";
    o.size = num(e.size, 6, 400, 32);
    o.weight = [300, 400, 600, 700, 800, 900].includes(+e.weight) ? +e.weight : e.bold ? 700 : 400;
    o.italic = !!e.italic;
    o.align = ["left", "center", "right"].includes(e.align) ? e.align : "left";
    o.color = color(e.color, "#111111");
    o.lineHeight = num(e.lineHeight, 0.8, 2.5, 1.25);
    o.spacing = num(e.spacing ?? e.letterSpacing, -5, 40, 0);
    o.upper = !!e.upper;
    if (e.bg) o.bg = color(e.bg, "none");
    if (e.shadow) o.shadow = true;
    if (e.outline && color(e.outline, "none") !== "none") { o.outline = color(e.outline, "#000000"); o.outlineW = num(e.outlineW, 0.5, 40, Math.max(1, o.size * 0.06)); }
  } else if (type === "image") {
    o.src = safeSrc(e.src ?? e.url);
    if (e.query) o.query = String(e.query).slice(0, 80);
    if (!o.src && !o.query) return null;
    o.fit = e.fit === "contain" ? "contain" : "cover";
    o.radius = num(e.radius, 0, 2000, 0);
    if (e.credit) o.credit = String(e.credit).slice(0, 160);
    const f = cleanFilter(e.filter); if (f) o.filter = f;
  } else if (type === "qr") {
    o.data = String(e.data ?? e.text ?? "").slice(0, 600);
    if (!o.data.trim()) return null;
    o.fill = color(e.fill ?? e.color, "#000000"); o.bg = color(e.bg, "#ffffff");
    o.h = o.w = Math.max(o.w, o.h);
  } else if (type === "shape") {
    o.shape = SHAPES[e.shape] ? e.shape : "star";
    o.fill = color(e.fill, "#fbc02d"); o.stroke = color(e.stroke, "none"); o.strokeW = num(e.strokeW ?? e.strokeWidth, 0, 80, 0);
  } else {
    o.fill = color(e.fill, type === "line" ? "none" : "#1e66f5");
    o.stroke = color(e.stroke, type === "line" ? "#111111" : "none");
    o.strokeW = num(e.strokeW ?? e.strokeWidth ?? e.width, 0, 80, type === "line" ? 4 : 0);
    if (type === "rect") o.radius = num(e.radius, 0, 2000, 0);
    if (type === "line" && o.stroke === "none") o.stroke = "#111111";
  }
  if (e.shadow && type !== "text") o.shadow = true;
  return o;
}

/** Billedfiltre: lysstyrke, kontrast, mætning (-100..100), sort/hvid, varme (-100..100). Null hvis intet er ændret. Ren funktion. */
export function cleanFilter(f) {
  if (!f || typeof f !== "object") return null;
  const o = { bright: num(f.bright, -100, 100, 0), contrast: num(f.contrast, -100, 100, 0), sat: num(f.sat, -100, 100, 0), warm: num(f.warm, -100, 100, 0), gray: !!f.gray };
  return o.bright || o.contrast || o.sat || o.warm || o.gray ? o : null;
}

/** Filtrér ét RGBA-billede (Uint8ClampedArray) på stedet. Ren funktion (ændrer kun data). */
export function applyFilter(data, f) {
  if (!f) return data;
  const b = (f.bright || 0) * 2.55, c = 1 + (f.contrast || 0) / 100, s = 1 + (f.sat || 0) / 100, w = (f.warm || 0) * 0.5;
  for (let i = 0; i < data.length; i += 4) {
    let r = data[i], g = data[i + 1], bl = data[i + 2];
    r = (r - 128) * c + 128 + b; g = (g - 128) * c + 128 + b; bl = (bl - 128) * c + 128 + b;
    const l = 0.299 * r + 0.587 * g + 0.114 * bl;
    if (f.gray) { r = g = bl = l; } else { r = l + (r - l) * s; g = l + (g - l) * s; bl = l + (bl - l) * s; }
    data[i] = r + w; data[i + 1] = g; data[i + 2] = bl - w;
  }
  return data;
}

/** Omridset af en figur som punkter i boksen (x, y, w, h). Ren funktion. */
export function shapePoints(kind, x, y, w, h) {
  const cx = x + w / 2, cy = y + h / 2, P = [];
  const ring = (n, rOut, rIn, rot = -Math.PI / 2) => { for (let i = 0; i < n * (rIn ? 2 : 1); i++) { const a = rot + (i * Math.PI * 2) / (n * (rIn ? 2 : 1)); const k = rIn && i % 2 ? rIn : rOut; P.push([cx + Math.cos(a) * (w / 2) * k, cy + Math.sin(a) * (h / 2) * k]); } };
  if (kind === "star") ring(5, 1, 0.45);
  else if (kind === "badge") ring(14, 1, 0.82);
  else if (kind === "hexagon") ring(6, 1, 0, 0);
  else if (kind === "diamond") P.push([cx, y], [x + w, cy], [cx, y + h], [x, cy]);
  else if (kind === "cross") { const t = 0.33; P.push([x + w * t, y], [x + w * (1 - t), y], [x + w * (1 - t), y + h * t], [x + w, y + h * t], [x + w, y + h * (1 - t)], [x + w * (1 - t), y + h * (1 - t)], [x + w * (1 - t), y + h], [x + w * t, y + h], [x + w * t, y + h * (1 - t)], [x, y + h * (1 - t)], [x, y + h * t], [x + w * t, y + h * t]); }
  else if (kind === "arrow") P.push([x, y + h * 0.3], [x + w * 0.62, y + h * 0.3], [x + w * 0.62, y], [x + w, cy], [x + w * 0.62, y + h], [x + w * 0.62, y + h * 0.7], [x, y + h * 0.7]);
  else if (kind === "bubble") {
    const bh = h * 0.78, r = Math.min(w, bh) * 0.18;
    const arc = (ax, ay, a0) => { for (let i = 0; i <= 6; i++) { const a = a0 + (i * Math.PI) / 12; P.push([ax + Math.cos(a) * r, ay + Math.sin(a) * r]); } };
    arc(x + w - r, y + r, -Math.PI / 2); arc(x + w - r, y + bh - r, 0);
    P.push([x + w * 0.42, y + bh], [x + w * 0.2, y + h], [x + w * 0.26, y + bh]);
    arc(x + r, y + bh - r, Math.PI / 2); arc(x + r, y + r, Math.PI);
  } else if (kind === "heart") {
    for (let i = 0; i < 48; i++) { const t = (i / 48) * Math.PI * 2; const hx = 16 * Math.sin(t) ** 3, hy = -(13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)); P.push([cx + (hx / 34) * w, y + h * 0.42 + (hy / 32) * h]); }
  }
  return P;
}

// ---------- Flere elementer: justér, fordel, gruppér, lag ----------
/** Rammen om flere elementer (uden drej). Ren funktion. */
export function boundsOf(els) {
  if (!els.length) return null;
  const xs = els.flatMap((e) => corners(e).map((p) => p[0])), ys = els.flatMap((e) => corners(e).map((p) => p[1]));
  const x = Math.min(...xs), y = Math.min(...ys); return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}
/**
 * Justér elementer: how = left|center|right|top|middle|bottom. Ét element justeres efter siden, flere efter hinanden.
 * Returnerer [{ id, x, y }]. Ren funktion.
 */
export function alignEls(els, how, page) {
  const b = els.length > 1 ? boundsOf(els) : { x: 0, y: 0, w: page.w, h: page.h };
  return els.map((e) => {
    const o = { id: e.id, x: e.x, y: e.y };
    if (how === "left") o.x = b.x; if (how === "right") o.x = b.x + b.w - e.w; if (how === "center") o.x = b.x + (b.w - e.w) / 2;
    if (how === "top") o.y = b.y; if (how === "bottom") o.y = b.y + b.h - e.h; if (how === "middle") o.y = b.y + (b.h - e.h) / 2;
    return o;
  });
}
/** Fordel elementer med lige stor afstand (axis "x" eller "y"). Ren funktion. */
export function distributeEls(els, axis = "x") {
  if (els.length < 3) return els.map((e) => ({ id: e.id, x: e.x, y: e.y }));
  const k = axis === "x" ? "x" : "y", s = axis === "x" ? "w" : "h";
  const sorted = [...els].sort((a, b) => a[k] - b[k]);
  const first = sorted[0], last = sorted.at(-1), total = sorted.reduce((a, e) => a + e[s], 0);
  const gap = (last[k] + last[s] - first[k] - total) / (sorted.length - 1);
  let pos = first[k];
  return sorted.map((e) => { const o = { id: e.id, x: e.x, y: e.y }; o[k] = pos; pos += e[s] + gap; return o; });
}
/** Alle id'er i samme gruppe som elementet (eller kun det selv). Ren funktion. */
export function groupIds(page, id) {
  const e = page.els.find((x) => x.id === id); if (!e) return [];
  return e.group ? page.els.filter((x) => x.group === e.group).map((x) => x.id) : [id];
}
/** Flyt et element ét lag op/ned eller helt frem/tilbage. dir: up|down|front|back. Returnerer ny rækkefølge af elementer. Ren funktion. */
export function moveLayer(els, id, dir) {
  const a = [...els], i = a.findIndex((e) => e.id === id); if (i < 0) return a;
  const [x] = a.splice(i, 1);
  const j = dir === "front" ? a.length : dir === "back" ? 0 : dir === "up" ? Math.min(a.length, i + 1) : Math.max(0, i - 1);
  a.splice(j, 0, x); return a;
}

/** Brug et brandkit på et design: farver (i rækkefølge) erstatter designets mest brugte farver, og overskrifter/brødtekst får brandets skrifter. Ren funktion. */
export function applyBrand(design, brand) {
  const cols = (brand?.colors || []).map((c) => color(c, "")).filter(Boolean);
  const count = new Map();
  for (const p of design.pages) for (const e of p.els) for (const c of [e.fill, e.color, e.stroke]) if (c && c !== "none" && !/^#(fff(fff)?|000(000)?|111111)$/i.test(c)) count.set(c, (count.get(c) || 0) + 1);
  const top = [...count.entries()].sort((a, b) => b[1] - a[1]).map(([c]) => c).slice(0, cols.length);
  const map = new Map(top.map((c, i) => [c, cols[i]]));
  const sw = (c) => (c && map.has(c) ? map.get(c) : c);
  const head = FONTS[brand?.head] ? brand.head : null, body = FONTS[brand?.body] ? brand.body : null;
  // Bagved-farven for et element: den øverste figur under dets midte, ellers sidens baggrund.
  const under = (els, i, bg) => { const e = els[i], cx = e.x + e.w / 2, cy = e.y + e.h / 2;
    for (let j = i - 1; j >= 0; j--) { const b = els[j]; if (!b.hidden && b.fill && b.fill !== "none" && b.type !== "text" && b.type !== "image" && cx >= b.x && cx <= b.x + b.w && cy >= b.y && cy <= b.y + b.h) return b.fill; }
    return bg; };
  // Vælg den brandfarve (eller sort/hvid), der står klarest mod baggrunden.
  const best = (bg, extra) => [...cols, ...extra].reduce((a, c) => (contrast(c, bg) > contrast(a, bg) ? c : a));
  return { ...design, updatedAt: Date.now(), pages: design.pages.map((p) => {
    const bg = p.gradient ? p.gradient.from : p.bg;
    const els = p.els.map((e) => {
      const o = { ...e };
      for (const k of ["fill", "color", "stroke"]) if (o[k]) o[k] = sw(o[k]);
      if (e.type === "text") { if (head && e.size >= 40) o.font = head; else if (body && e.size < 40) o.font = body; }
      return o;
    });
    // Sørg for at intet forsvinder i baggrunden: figurer skal kunne ses, tekst skal kunne læses.
    els.forEach((o, i) => {
      const b = under(els, i, bg);
      if (o.type === "text" && cols.length && contrast(o.color, b) < 3) o.color = best(b, ["#111111", "#ffffff"]);
      else if (o.type !== "text" && o.type !== "image" && o.type !== "qr" && o.fill && o.fill !== "none" && cols.length && contrast(o.fill, b) < 1.4) o.fill = best(b, []);
    });
    return { ...p, els };
  }) };
}

/** Kontrastforhold (1–21) mellem to farver, som i WCAG. Ren funktion. */
export function contrast(a, b) {
  const L = (c) => { let h = color(c, "#000000").slice(1); if (h.length === 3) h = [...h].map((x) => x + x).join(""); const v = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; };
  const x = L(a), y = L(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

/** Gør en hel side sikker. Ren funktion. */
export function cleanPage(p, fmt) {
  const els = (Array.isArray(p?.els) ? p.els : Array.isArray(p?.elements) ? p.elements : []).slice(0, 120);
  const seen = new Set(), out = [];
  for (const e of els) { const c = cleanEl(e, fmt); if (!c) continue; while (seen.has(c.id)) c.id = newId(); seen.add(c.id); out.push(c); }
  const g = p?.gradient && typeof p.gradient === "object" ? { from: color(p.gradient.from, "#ffffff"), to: color(p.gradient.to, "#eeeeee"), angle: num(p.gradient.angle, 0, 360, 160) } : null;
  const anim = ANIMS[p?.anim] && p.anim !== "none" ? p.anim : null;
  return { id: cleanId(p?.id) || newId("p"), bg: color(p?.bg, "#ffffff"), ...(g ? { gradient: g } : {}), ...(anim ? { anim } : {}), ...(anim ? { dur: num(p?.dur, 1.5, 15, 4) } : {}), els: out };
}

/** Gør et helt design sikkert (fra AI'en, fra lager eller fra en skabelon). Ren funktion. */
export function cleanDesign(raw, now = Date.now()) {
  const r = raw && typeof raw === "object" ? raw : {};
  const format = FORMATS[r.format] ? r.format : "a4";
  const fmt = FORMATS[format];
  const pages = (Array.isArray(r.pages) ? r.pages : []).slice(0, 30).map((p) => cleanPage(p, fmt));
  return { id: cleanId(r.id) || newId("d"), title: String(r.title || "Uden titel").slice(0, 80), format, pages: pages.length ? pages : [cleanPage({}, fmt)],
    brand: { colors: (Array.isArray(r.brand?.colors) ? r.brand.colors : []).map((c) => color(c, "")).filter(Boolean).slice(0, 6), font: FONTS[r.brand?.font] ? r.brand.font : "" },
    createdAt: +r.createdAt || now, updatedAt: now };
}

// ---------- Tekst ----------
/**
 * Bryd tekst i linjer, så de passer i bredden. measure(text) → bredde i px med elementets skrift. Ren funktion.
 * Linjeskift i teksten bevares. Et ord, der er for langt, deles.
 */
export function wrapText(text, width, measure) {
  const out = [];
  for (const para of String(text || "").split("\n")) {
    const words = para.split(/\s+/).filter(Boolean);
    if (!words.length) { out.push(""); continue; }
    let line = "";
    for (let w of words) {
      while (measure(w) > width && w.length > 1) {          // ord der er bredere end boksen
        let k = w.length - 1; while (k > 1 && measure(w.slice(0, k)) > width) k--;
        if (line) { out.push(line); line = ""; }
        out.push(w.slice(0, k)); w = w.slice(k);
      }
      const test = line ? line + " " + w : w;
      if (line && measure(test) > width) { out.push(line); line = w; } else line = test;
    }
    out.push(line);
  }
  return out;
}

// ---------- Ramme, hit-test og flyt/skalér ----------
/** Hjørnerne af et (drejet) element. Ren funktion. */
export function corners(e) {
  const cx = e.x + e.w / 2, cy = e.y + e.h / 2, a = ((e.rot || 0) * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([dx, dy]) => { const x = (dx * e.w) / 2, y = (dy * e.h) / 2; return [cx + x * c - y * s, cy + x * s + y * c]; });
}
/** Ligger punktet inden i elementet (også når det er drejet)? Ren funktion. */
export function hit(e, px, py, pad = 0) {
  const cx = e.x + e.w / 2, cy = e.y + e.h / 2, a = (-(e.rot || 0) * Math.PI) / 180;
  const dx = px - cx, dy = py - cy, x = dx * Math.cos(a) - dy * Math.sin(a), y = dx * Math.sin(a) + dy * Math.cos(a);
  return Math.abs(x) <= e.w / 2 + pad && Math.abs(y) <= e.h / 2 + pad;
}
/** Øverste element under punktet (sidst tegnet = øverst). Låste springes over. Ren funktion. */
export function pick(page, px, py, pad = 0) {
  for (let i = page.els.length - 1; i >= 0; i--) { const e = page.els[i]; if (!e.lock && hit(e, px, py, pad)) return e; }
  return null;
}
/**
 * Træk i et håndtag. handle: "move" | "se" | "e" | "s" | "rot". d = [dx, dy] i design-pixels fra start. Ren funktion.
 * keep = bevar forholdet (billeder og hjørne-håndtaget).
 */
export function dragEl(start, handle, d, { keep = false, snap = 0, page = null } = {}) {
  const e = { ...start };
  if (handle === "move") {
    e.x = start.x + d[0]; e.y = start.y + d[1];
    if (snap && page) { const s = snapTo(e, page, snap); e.x += s[0]; e.y += s[1]; }
  } else if (handle === "rot") {
    e.rot = Math.round(start.rot + d[0] * 0.5) % 360;
    const near = Math.round(e.rot / 90) * 90; if (Math.abs(e.rot - near) < 4) e.rot = near % 360;   // klik på 0°, 90°, 180° …
  } else {
    let w = start.w + (handle === "s" ? 0 : d[0]), h = start.h + (handle === "e" ? 0 : d[1]);
    if (keep && handle === "se") { const k = Math.max(w / start.w, h / start.h); w = start.w * k; h = start.h * k; }
    e.w = Math.max(8, w); e.h = Math.max(8, h);
    if (start.type === "text" && handle === "se" && keep) e.size = Math.max(6, Math.round(start.size * (e.w / start.w)));
  }
  return e;
}
/** Hjælpelinjer: træk til sidens midte og kanter (inden for tol px). Returnerer forskydningen. Ren funktion. */
export function snapTo(e, page, tol) {
  const W = page.w, H = page.h; if (!W || !H) return [0, 0];
  const xs = [[e.x, 0], [e.x + e.w / 2, W / 2], [e.x + e.w, W]], ys = [[e.y, 0], [e.y + e.h / 2, H / 2], [e.y + e.h, H]];
  const best = (list) => { let b = 0, bd = tol + 1; for (const [v, t] of list) { const dd = Math.abs(t - v); if (dd < bd) { bd = dd; b = t - v; } } return bd <= tol ? b : 0; };
  return [best(xs), best(ys)];
}

// ---------- Ændringer (fra AI'en og editoren) ----------
/**
 * Læg ændringer oven på designet. ops: { title?, format?, pages?: [...] (hele nyt design), page?: nr (1-baseret),
 * bg?, gradient?, add?: [el], update?: [{ id, ...felter }], remove?: [id], newPage?: { bg, els } | true, deletePage?: nr, brand? }
 * Returnerer { design, page: index der blev ændret, added: [id], changed: [id] }. Ren funktion.
 */
export function applyOps(design, ops, now = Date.now()) {
  const d = { ...design, pages: design.pages.map((p) => ({ ...p, els: p.els.map((e) => ({ ...e })) })), updatedAt: now };
  const res = { design: d, page: 0, added: [], changed: [] };
  if (!ops || typeof ops !== "object") return res;
  if (typeof ops.title === "string" && ops.title.trim()) d.title = ops.title.trim().slice(0, 80);
  if (ops.format && FORMATS[ops.format] && ops.format !== d.format) d.format = ops.format;
  const fmt = FORMATS[d.format];
  if (Array.isArray(ops.pages) && ops.pages.length) {                        // helt nyt design (første gang)
    d.pages = ops.pages.slice(0, 30).map((p) => cleanPage(p, fmt));
    res.added = d.pages.flatMap((p) => p.els.map((e) => e.id));
    return res;
  }
  if (ops.brand) d.brand = cleanDesign({ brand: ops.brand }).brand;
  if (ops.deletePage != null && d.pages.length > 1) { const k = num(ops.deletePage, 1, d.pages.length, 0) - 1; if (k >= 0) d.pages.splice(k, 1); }
  let pi = ops.page != null ? num(ops.page, 1, d.pages.length, 1) - 1 : 0;
  if (ops.newPage) { const np = cleanPage(ops.newPage === true ? { bg: d.pages[pi]?.bg } : ops.newPage, fmt); d.pages.splice(pi + 1, 0, np); pi = pi + 1; res.added.push(...np.els.map((e) => e.id)); }
  const p = d.pages[pi] || d.pages[0]; res.page = d.pages.indexOf(p);
  if (ops.bg) { p.bg = color(ops.bg, p.bg); if (!ops.gradient) delete p.gradient; }
  if (ops.gradient) { const g = cleanPage({ gradient: ops.gradient }, fmt).gradient; if (g) p.gradient = g; }
  if (ops.gradient === null || ops.gradient === false) delete p.gradient;
  if (ops.anim !== undefined) { if (ANIMS[ops.anim] && ops.anim !== "none") { p.anim = ops.anim; p.dur = num(ops.dur ?? p.dur, 1.5, 15, 4); } else { delete p.anim; delete p.dur; } }
  const rm = new Set((Array.isArray(ops.remove) ? ops.remove : []).map(cleanId));
  if (rm.size) p.els = p.els.filter((e) => !rm.has(e.id));
  for (const u of Array.isArray(ops.update) ? ops.update : []) {
    const id = cleanId(u?.id); let found = false;
    for (const pg of d.pages) {
      const i = pg.els.findIndex((e) => e.id === id); if (i < 0) continue;
      const merged = cleanEl({ ...pg.els[i], ...u, type: pg.els[i].type, id }, fmt, id);
      if (merged) { pg.els[i] = merged; res.changed.push(id); }
      if (u.front) { const [x] = pg.els.splice(i, 1); pg.els.push(x); }
      if (u.back) { const [x] = pg.els.splice(pg.els.findIndex((e) => e.id === id), 1); pg.els.unshift(x); }
      found = true; break;
    }
    if (!found) continue;
  }
  const ids = new Set(d.pages.flatMap((pg) => pg.els.map((e) => e.id)));
  for (const a of Array.isArray(ops.add) ? ops.add : []) {
    if (p.els.length >= 120) break;
    const e = cleanEl(a, fmt); if (!e) continue;
    while (ids.has(e.id)) e.id = newId(); ids.add(e.id);
    if (a.back) p.els.unshift(e); else p.els.push(e);
    res.added.push(e.id);
  }
  return res;
}

/** Find elementet med id (og dets side). Ren funktion. */
export function findEl(design, id) {
  for (let i = 0; i < design.pages.length; i++) { const e = design.pages[i].els.find((x) => x.id === id); if (e) return { el: e, page: i }; }
  return null;
}

// ---------- AI ----------
/** Siden kort beskrevet til AI'en: hvert element med id, type, plads og indhold. Ren funktion. */
export function describe(design, pageIdx = 0) {
  const r = Math.round, fmt = FORMATS[design.format];
  const pages = design.pages.map((p, i) => {
    const els = p.els.map((e) => `  ${e.id} ${e.type} x${r(e.x)} y${r(e.y)} w${r(e.w)} h${r(e.h)}${e.rot ? ` rot${r(e.rot)}` : ""}` +
      (e.type === "text" ? ` "${e.text.replace(/\s+/g, " ").slice(0, 80)}" ${e.font} ${r(e.size)}px ${e.weight} ${e.color} ${e.align}` : e.type === "image" ? ` billede${e.query ? ` (${e.query})` : ""}` : ` fill ${e.fill}${e.stroke !== "none" ? ` stroke ${e.stroke}` : ""}`));
    return `Side ${i + 1}${i === pageIdx ? " (den brugeren ser)" : ""}: baggrund ${p.gradient ? `forløb ${p.gradient.from}→${p.gradient.to}` : p.bg}\n${els.join("\n") || "  (tom)"}`;
  });
  return `Design: "${design.title}", format ${design.format} (${fmt.label}, ${fmt.w}×${fmt.h} px), ${design.pages.length} side(r)\n${pages.join("\n")}`.slice(0, 12000);
}

/** Beskeder til AI'en. Første gang: et helt design. Siden: små ændringer. Ren funktion. */
export function designPrompt(design, said, { pageIdx = 0, fresh = false } = {}) {
  const fmt = FORMATS[design.format];
  const schema = `Elementer (x,y = øverste venstre hjørne i px; siden er ${fmt.w}×${fmt.h}):
{"id":"titel","type":"text","x":0,"y":0,"w":0,"h":0,"text":"…","font":"${Object.keys(FONTS).join("|")}","size":64,"weight":400|700|900,"italic":false,"align":"left|center|right","color":"#rrggbb","lineHeight":1.2,"spacing":0,"upper":false,"bg":"#rrggbb (valgfri baggrund bag teksten)","shadow":false}
{"id":"…","type":"rect","x":…,"y":…,"w":…,"h":…,"fill":"#rrggbb","stroke":"#rrggbb","strokeW":0,"radius":0,"opacity":1,"rot":0}
{"type":"ellipse"|"triangle", samme felter som rect} · {"type":"line","x":…,"y":…,"w":længde,"h":1,"stroke":"#…","strokeW":4}
{"id":"foto","type":"image","x":…,"y":…,"w":…,"h":…,"query":"engelske søgeord til et gratis foto","radius":0,"filter":{"bright":0,"contrast":0,"sat":0,"warm":0,"gray":false},"link":"valgfrit https-link"}
{"type":"shape","shape":"${Object.keys(SHAPES).join("|")}","x":…,"y":…,"w":…,"h":…,"fill":"#…"} · {"type":"qr","data":"https://…","x":…,"y":…,"w":200,"h":200}
Ikoner er tekst med en emoji, fx {"type":"text","text":"📍","size":48}. Tekst kan have "outline":"#rrggbb" og "outlineW":4 (kontur). Elementer med samme "group" flyttes sammen.
Sider: {"bg":"#rrggbb","gradient":{"from":"#…","to":"#…","angle":160} (valgfri),"anim":"${Object.keys(ANIMS).join("|")}" (valgfri – kun hvis brugeren vil have video/animation),"els":[…]} – rækkefølgen er lagene (først = bagerst).`;
  const sys = fresh
    ? `Du er en dygtig grafisk designer (som i Canva). Lav et flot, professionelt design ud fra brugerens ønske. Tekst på dansk.
Svar KUN med JSON: {"title":"kort titel","format":"${Object.keys(FORMATS).join("|")}","pages":[{…}]}
${schema}
Regler: tydeligt hierarki (én stor overskrift, mindre undertekst, små detaljer), god luft og ens margener (mindst 6 % af bredden), højst 2 skrifttyper,
2-4 farver der passer sammen og god kontrast, 8-25 elementer pr. side, intet uden for siden (medmindre det er en bevidst dekoration),
rigtig tekst (ingen pladsholdere som [Navn] – brug det brugeren siger, ellers troværdige eksempler). Vælg det format, der passer, hvis brugeren ikke siger det.`
    : `Du retter et design, mens brugeren taler dansk. Én sætning ad gangen.
Svar KUN med JSON med det, der skal ændres: {"title":"…","page":nr,"bg":"#…","gradient":{…}|null,"anim":"fade|rise|pop|wipe|type|none","add":[elementer],"update":[{"id":"…", felter}],"remove":["id"],"newPage":{"bg":"#…","els":[…]},"deletePage":nr,"format":"…"}
${schema}
Regler: ret de elementer, der findes (brug deres id) – lav aldrig hele designet om, medmindre brugeren beder om det (så brug "pages":[…]).
"page" er den side, ændringen gælder (standard: den brugeren ser). Hold designet pænt: margener, justering, kontrast.`;
  return [{ role: "system", content: sys }, { role: "user", content: `${describe(design, pageIdx)}\n\nBrugeren siger: "${String(said || "").slice(0, 800)}"` }];
}

/** Læs AI'ens JSON. Ren funktion. */
export function parseJson(raw) {
  const s = String(raw || ""), a = s.indexOf("{"), b = s.lastIndexOf("}");
  if (a < 0 || b <= a) return null;
  try { const j = JSON.parse(s.slice(a, b + 1)); return j && typeof j === "object" ? j : null; } catch { return null; }
}

/**
 * Elementer, der er skrevet færdige i et svar, som stadig er på vej (både "add":[…] og "els":[…]).
 * Så kan designet bygge sig op, mens AI'en skriver. Ren funktion.
 */
export function partialEls(raw) {
  const s = String(raw || ""), out = [];
  const re = /"(?:add|els)"\s*:\s*\[/g; let m;
  while ((m = re.exec(s))) {
    let i = m.index + m[0].length, depth = 0, start = -1, str = false, esc = false;
    for (; i < s.length; i++) {
      const ch = s[i];
      if (str) { if (esc) esc = false; else if (ch === "\\") esc = true; else if (ch === '"') str = false; continue; }
      if (ch === '"') { str = true; continue; }
      if (ch === "{") { if (depth === 0) start = i; depth++; }
      else if (ch === "}") { depth--; if (depth === 0 && start >= 0) { try { out.push(JSON.parse(s.slice(start, i + 1))); } catch {} start = -1; } }
      else if (ch === "]" && depth === 0) break;
    }
  }
  return out;
}

// ---------- Hvad vil René? ----------
const norm = (s) => String(s || "").toLowerCase().replace(/[.!?,;:"'“”]+/g, " ").replace(/\s+/g, " ").trim();
const W1 = "(?![\\p{L}\\p{N}])";
const WHAT = "(?:en |et |mig en |mig et |lige en |lige et )?(?:flyer|plakat|poster|opslag|instagram(?:-| )?opslag|facebook(?:-| )?opslag|story|invitation|indbydelse|visitkort|menukort|menu|brochure|folder|banner|cover|forside|diplom|certifikat|gavekort|kupon|skilt|logo|præsentation|slides|design|grafik|annonce|nyhedsbrev|cv|kort|julekort|fødselsdagskort|takkekort|etiket|label)";
const OPEN = new RegExp("^(?:jarvis[, ]+)?(?:kan du |vil du |gider du |lad os |jeg vil gerne |prøv at )?(?:lige |også )?(?:lav(?:e)?|design(?:e)?|opret(?:te)?|lav mig|byg(?:ge)?|tegn(?:e)?|sæt op) " + WHAT + W1, "iu");
const OPEN2 = new RegExp("^(?:jarvis[, ]+)?(?:åbn|start) (?:design(?:studiet|-studiet)?|canva|designeren)" + W1, "iu");
/** Skal sætningen åbne Design-studiet? Ren funktion. */
export function wantsDesign(text) { const t = norm(text); return OPEN.test(t) || OPEN2.test(t); }

/** Hvad betyder sætningen, når studiet er åbent? Lokale kommandoer uden AI. Ren funktion. */
export function designIntent(text) {
  const t = norm(text);
  if (!t) return { mode: "none" };
  if (/^(?:jarvis )?(?:stop|stop med at lytte|det var det|hold op)$/.test(t)) return { mode: "stop" };
  if (/^(?:jarvis )?(?:fortryd|fortryd det|tilbage)$/.test(t)) return { mode: "undo" };
  if (/^(?:jarvis )?(?:gentag|gør det igen|fortryd fortryd)$/.test(t)) return { mode: "redo" };
  if (/(?:^|\s)(?:gem|lav|eksportér|eksporter|hent|download|send)(?: den| det| designet)?(?: som| til| i)? (?:en )?pdf(?:\s|$)/.test(t) || /^(?:jarvis )?(?:pdf|gem som pdf)$/.test(t)) return { mode: "pdf" };
  if (/(?:^|\s)(?:gem|lav|eksportér|eksporter|hent|download)(?: den| det| designet)?(?: som| til| i)? (?:et )?(?:billede|png)(?:\s|$)/.test(t)) return { mode: "png" };
  if (/(?:^|\s)(?:gem|eksportér|eksporter|hent|download|send)(?: den| det| designet)?(?: som| til| i)? (?:en )?(?:video|film|mp4)(?:\s|$)/.test(t) || /^(?:jarvis )?(?:video|gem video)$/.test(t)) return { mode: "video" };
  if (/^(?:jarvis )?(?:print|udskriv|udskriv det)$/.test(t)) return { mode: "print" };
  if (/^(?:jarvis )?(?:næste side|gå til næste side)$/.test(t)) return { mode: "next" };
  if (/^(?:jarvis )?(?:forrige side|gå tilbage en side)$/.test(t)) return { mode: "prev" };
  if (/^(?:jarvis )?(?:nyt design|start forfra|tomt design)$/.test(t)) return { mode: "new" };
  const f = Object.entries(FORMATS).find(([, v]) => t.includes(v.label.toLowerCase()));
  if (f && /(?:skift|lav det|gør det|format|til)/.test(t) && t.split(" ").length <= 7) return { mode: "format", format: f[0] };
  return { mode: "ai" };
}

/** Skift format: elementerne flyttes og skaleres med, så designet bevarer udtrykket. Ren funktion. */
export function reformat(design, format, now = Date.now()) {
  const a = FORMATS[design.format], b = FORMATS[format]; if (!a || !b || a === b) return design;
  const sx = b.w / a.w, sy = b.h / a.h, s = Math.min(sx, sy);
  return { ...design, format, updatedAt: now, pages: design.pages.map((p) => ({ ...p, els: p.els.map((e) => {
    const o = { ...e, x: e.x * sx, y: e.y * sy, w: e.w * sx, h: e.h * sy };
    if (e.type === "text") { o.size = Math.max(6, Math.round(e.size * s)); o.w = e.w * sx; }
    if (e.type === "ellipse" || e.type === "image") { const k = Math.min(sx, sy); if (e.type === "ellipse" && Math.abs(e.w - e.h) < 2) { o.w = e.w * k; o.h = e.h * k; o.x = (e.x + e.w / 2) * sx - o.w / 2; o.y = (e.y + e.h / 2) * sy - o.h / 2; } }
    return o;
  }) })) };
}

/** Et nyt element af en slags, midt på siden. Ren funktion. */
export function newEl(kind, format, brand = {}) {
  const f = FORMATS[format] || FORMATS.a4, u = Math.min(f.w, f.h), c = (brand.colors || [])[0] || "#1e66f5";
  const mid = (w, h) => ({ x: (f.w - w) / 2, y: (f.h - h) / 2, w, h });
  const ki = String(kind), ci = ki.indexOf(":"), k = ci < 0 ? ki : ki.slice(0, ci), arg = ci < 0 ? "" : ki.slice(ci + 1);
  if (k === "shape" && SHAPES[arg]) return cleanEl({ type: "shape", shape: arg, fill: arg === "heart" ? "#e53935" : arg === "star" || arg === "badge" ? "#fbc02d" : c, ...mid(u * 0.3, arg === "arrow" ? u * 0.18 : u * 0.3) }, f);
  if (k === "icon") return cleanEl({ type: "text", text: arg || "⭐", size: Math.round(u * 0.1), align: "center", ...mid(u * 0.14, u * 0.14) }, f);
  if (k === "qr") return cleanEl({ type: "qr", data: arg || "https://", ...mid(u * 0.25, u * 0.25) }, f);
  if (kind === "heading") return cleanEl({ type: "text", text: "Overskrift", font: brand.font || "display", size: Math.round(u * 0.1), weight: 700, color: "#111111", ...mid(u * 0.8, u * 0.13) }, f);
  if (kind === "text") return cleanEl({ type: "text", text: "Skriv din tekst her", size: Math.round(u * 0.035), color: "#333333", lineHeight: 1.45, ...mid(u * 0.7, u * 0.1) }, f);
  if (kind === "rect") return cleanEl({ type: "rect", fill: c, radius: Math.round(u * 0.02), ...mid(u * 0.4, u * 0.25) }, f);
  if (kind === "ellipse") return cleanEl({ type: "ellipse", fill: c, ...mid(u * 0.3, u * 0.3) }, f);
  if (kind === "triangle") return cleanEl({ type: "triangle", fill: c, ...mid(u * 0.3, u * 0.26) }, f);
  if (kind === "line") return cleanEl({ type: "line", stroke: "#111111", strokeW: Math.max(2, Math.round(u * 0.006)), ...mid(u * 0.5, 4) }, f);
  return null;
}


// ---------- Animation (video) ----------
/** Animationer pr. side, som i Canva. */
export const ANIMS = { none: "Ingen", fade: "Tone frem", rise: "Glid op", pop: "Pop", wipe: "Skub ind", type: "Skrivemaskine" };
const ease = (t) => 1 - (1 - t) ** 3;
const clamp01 = (x) => Math.max(0, Math.min(1, x));
/**
 * Hvordan element nr. i (af n) ser ud t sekunder inde i siden: { a (gennemsigtighed), dx, dy, s (skala), chars (andel af teksten) }.
 * Elementerne kommer ind efter hinanden (0,12 s imellem), og hvert bruger 0,6 s. Ren funktion.
 */
export function animAt(anim, t, i, n, e = {}) {
  const none = { a: 1, dx: 0, dy: 0, s: 1, chars: 1 };
  if (!ANIMS[anim] || anim === "none") return none;
  const gap = Math.min(0.12, 1.6 / Math.max(1, n)), k = clamp01((t - i * gap) / 0.6), q = ease(k);
  if (anim === "fade") return { ...none, a: q };
  if (anim === "rise") return { ...none, a: q, dy: (1 - q) * 40 };
  if (anim === "pop") { const b = k < 1 ? q + Math.sin(k * Math.PI) * 0.12 : 1; return { ...none, a: clamp01(k * 2), s: 0.6 + 0.4 * b }; }
  if (anim === "wipe") return { ...none, a: clamp01(k * 3), dx: (q - 1) * 60 };
  if (anim === "type") return e.type === "text" ? { ...none, a: k > 0 ? 1 : 0, chars: clamp01((t - i * gap) / Math.max(0.6, (e.text?.length || 10) * 0.035)) } : { ...none, a: q };
  return none;
}
/** Hvor lang en side er i videoen (sek.). Sider uden animation står 3 s. Ren funktion. */
export const pageDur = (p) => (p?.anim ? p.dur || 4 : 3);

// ---------- Fjern baggrund ----------
/**
 * Fjern en ensfarvet baggrund fra et foto (fx en ting på et bord eller en person foran en væg) – helt på enheden.
 * Baggrundsfarven findes langs kanten; alt, der hænger sammen med kanten og ligner den, bliver gennemsigtigt, med blød kant.
 * data: RGBA (ændres direkte), tol: 0–100. Returnerer andelen, der blev fjernet. Ren funktion.
 */
export function removeBg(data, w, h, tol = 30) {
  const N = w * h, idx = (x, y) => y * w + x;
  // gennemsnit af kantens farver (de mest almindelige), så et enkelt objekt ved kanten ikke ødelægger det
  const edge = [];
  for (let x = 0; x < w; x++) edge.push(idx(x, 0), idx(x, h - 1));
  for (let y = 1; y < h - 1; y++) edge.push(idx(0, y), idx(w - 1, y));
  const bins = new Map();
  for (const i of edge) { const k = ((data[i * 4] >> 4) << 8) | ((data[i * 4 + 1] >> 4) << 4) | (data[i * 4 + 2] >> 4); bins.set(k, (bins.get(k) || 0) + 1); }
  const keep = [...bins.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).filter(([, c], j, arr) => c >= arr[0][1] * 0.25).map(([k]) => k);
  const refs = keep.map((k) => { let r = 0, g = 0, b = 0, c = 0; for (const i of edge) { const kk = ((data[i * 4] >> 4) << 8) | ((data[i * 4 + 1] >> 4) << 4) | (data[i * 4 + 2] >> 4); if (kk === k) { r += data[i * 4]; g += data[i * 4 + 1]; b += data[i * 4 + 2]; c++; } } return [r / c, g / c, b / c]; });
  const lim = 12 + tol * 1.6;   // farveafstand
  const dist = (i) => { let m = 1e9; for (const [r, g, b] of refs) { const d = Math.hypot(data[i * 4] - r, data[i * 4 + 1] - g, data[i * 4 + 2] - b); if (d < m) m = d; } return m; };
  // kanten skal for det meste være én (eller få) farve(r) – ellers er der ingen baggrund at fjerne
  if (edge.filter((i) => dist(i) < lim).length < edge.length * 0.35) return 0;
  const bg = new Uint8Array(N), stack = [];
  for (const i of edge) if (!bg[i] && dist(i) < lim) { bg[i] = 1; stack.push(i); }
  while (stack.length) {
    const i = stack.pop(), x = i % w, y = (i / w) | 0;
    for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1]) if (j >= 0 && !bg[j] && dist(j) < lim) { bg[j] = 1; stack.push(j); }
  }
  let removed = 0;
  for (let i = 0; i < N; i++) {
    if (bg[i]) { data[i * 4 + 3] = 0; removed++; continue; }
    // blød kant: pixels lige op ad baggrunden bliver halvt gennemsigtige, hvis de ligner den
    const x = i % w, y = (i / w) | 0;
    const nb = (x > 0 && bg[i - 1]) || (x < w - 1 && bg[i + 1]) || (y > 0 && bg[i - w]) || (y < h - 1 && bg[i + w]);
    if (nb) { const d = dist(i); data[i * 4 + 3] = Math.round(data[i * 4 + 3] * clamp01((d - lim * 0.6) / (lim * 1.2))); }
  }
  return removed / N;
}
