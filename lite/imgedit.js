// Billedredigering uden server: en ren, deterministisk motor der arbejder på pixels ({width, height, data}).
// Inspireret af ComfyUI/Open Generative AI's idé om en "graf af trin", men her som én fast, hurtig pipeline:
//   geometri (beskær → drej → spejl) → toner (auto, eksponering, lys, kontrast, varme) → farve (mætning, filter)
//   → detaljer (slør, skarphed) → vignet.
// Redigeringen er ikke-destruktiv: brugerfladen gemmer kun indstillingerne (EDIT) og kører pipelinen på en lille
// forhåndsvisning mens man justerer, og på det fulde billede først når der gemmes. Ingen kode er kopieret fra andre projekter.

export const DEFAULTS = Object.freeze({
  crop: null,          // null | { aspect: "1:1" } | { x, y, w, h } (brøkdele 0–1 af billedet)
  rotate: 0,           // 0 | 90 | 180 | 270
  flipH: false, flipV: false,
  auto: false,         // automatisk niveau-strækning og gamma
  exposure: 0, brightness: 0, contrast: 0, saturation: 0, warmth: 0,   // -100 … 100
  sharpen: 0,          // 0 … 100
  blur: 0,             // 0 … 20 (pixels på det fulde billede)
  vignette: 0,         // 0 … 100
  filter: "none",      // none | vivid | film | bw | sepia
  text: null,          // null | { text, pos, color, size }
  maxSide: 0,          // 0 = original
  format: "jpeg", quality: 0.9, targetKB: 0,
});

export const ASPECTS = { "1:1": 1, "4:5": 4 / 5, "5:4": 5 / 4, "3:2": 3 / 2, "2:3": 2 / 3, "4:3": 4 / 3, "3:4": 3 / 4, "16:9": 16 / 9, "9:16": 9 / 16, "a4": 1 / Math.SQRT2 };
export const FILTERS = { none: "Ingen", vivid: "Levende", film: "Film", bw: "Sort-hvid", sepia: "Sepia" };
export const TEXT_POS = ["nederst-højre", "nederst-venstre", "øverst-højre", "øverst-venstre", "midt"];
const FORMATS = ["jpeg", "webp", "png"];

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const num = (v, lo, hi, d = 0) => { const x = Number(v); return Number.isFinite(x) ? clamp(x, lo, hi) : d; };

/** Gør vilkårlige (fx AI-foreslåede) indstillinger sikre og komplette. */
export function normalize(e = {}) {
  const o = { ...DEFAULTS };
  if (e.crop) {
    if (typeof e.crop === "string" || e.crop.aspect) { const a = String(e.crop.aspect || e.crop).toLowerCase(); if (ASPECTS[a]) o.crop = { aspect: a }; }
    else if (["x", "y", "w", "h"].every((k) => Number.isFinite(+e.crop[k]))) {
      const x = num(e.crop.x, 0, 0.99), y = num(e.crop.y, 0, 0.99);
      const w = num(e.crop.w, 0.01, 1 - x, 1 - x), h = num(e.crop.h, 0.01, 1 - y, 1 - y);
      o.crop = { x, y, w, h };
    }
  }
  o.rotate = ((Math.round(num(e.rotate, -720, 720) / 90) * 90) % 360 + 360) % 360;
  o.flipH = !!e.flipH; o.flipV = !!e.flipV; o.auto = !!e.auto;
  for (const k of ["exposure", "brightness", "contrast", "saturation", "warmth"]) o[k] = Math.round(num(e[k], -100, 100));
  o.sharpen = Math.round(num(e.sharpen, 0, 100));
  o.blur = Math.round(num(e.blur, 0, 20));
  o.vignette = Math.round(num(e.vignette, 0, 100));
  o.filter = FILTERS[e.filter] ? e.filter : "none";
  if (e.text && String(e.text.text || "").trim()) {
    o.text = { text: String(e.text.text).trim().slice(0, 120), pos: TEXT_POS.includes(e.text.pos) ? e.text.pos : "nederst-højre",
      color: /^#[0-9a-f]{6}$/i.test(e.text.color) ? e.text.color : "#ffffff", size: Math.round(num(e.text.size, 2, 20, 5)) };
  }
  o.maxSide = Math.round(num(e.maxSide, 0, 8192));
  o.format = FORMATS.includes(e.format) ? e.format : "jpeg";
  o.quality = num(e.quality, 0.3, 1, 0.9);
  o.targetKB = Math.round(num(e.targetKB, 0, 50_000));
  return o;
}

/** Lægger en ændring (patch) oven i indstillingerne. Tal med `delta: true` lægges til i stedet for at erstatte. */
export function applyPatch(edit, patch = {}) {
  const e = patch.reset ? {} : { ...edit };
  for (const [k, v] of Object.entries(patch)) {
    if (k === "reset") continue;
    if (k === "add") { for (const [kk, dv] of Object.entries(v || {})) e[kk] = (Number(e[kk]) || 0) + Number(dv || 0); continue; }
    if (k === "toggle") { for (const kk of [].concat(v)) e[kk] = !e[kk]; continue; }
    e[k] = v;
  }
  return normalize(e);
}

export const isIdentity = (e) => JSON.stringify(normalize({ ...e, maxSide: 0, format: "jpeg", quality: 0.9, targetKB: 0 })) === JSON.stringify(normalize({}));

// ------------------------------------------------------------------ geometri
/** Beskæringsrektangel i pixels for et billede w×h. */
export function cropRect(w, h, crop) {
  if (!crop) return { x: 0, y: 0, w, h };
  if (crop.aspect) {
    const a = ASPECTS[crop.aspect]; if (!a) return { x: 0, y: 0, w, h };
    let cw = w, ch = Math.round(w / a);
    if (ch > h) { ch = h; cw = Math.round(h * a); }
    return { x: Math.floor((w - cw) / 2), y: Math.floor((h - ch) / 2), w: Math.max(1, cw), h: Math.max(1, ch) };
  }
  const x = Math.round(crop.x * w), y = Math.round(crop.y * h);
  return { x, y, w: Math.max(1, Math.min(w - x, Math.round(crop.w * w))), h: Math.max(1, Math.min(h - y, Math.round(crop.h * h))) };
}

const blank = (w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) });

export function crop(img, r) {
  if (r.x === 0 && r.y === 0 && r.w === img.width && r.h === img.height) return img;
  const out = blank(r.w, r.h), s = img.data, d = out.data;
  for (let y = 0; y < r.h; y++) d.set(s.subarray(((y + r.y) * img.width + r.x) * 4, ((y + r.y) * img.width + r.x + r.w) * 4), y * r.w * 4);
  return out;
}

/** Drejer med uret (90/180/270) og spejler. Én gennemgang af pixels. */
export function orient(img, rotate = 0, flipH = false, flipV = false) {
  if (!rotate && !flipH && !flipV) return img;
  const W = img.width, H = img.height, swap = rotate === 90 || rotate === 270;
  const w = swap ? H : W, h = swap ? W : H;
  const out = blank(w, h), s = new Uint32Array(img.data.buffer, img.data.byteOffset, W * H), d = new Uint32Array(out.data.buffer);
  for (let y = 0; y < h; y++) {
    const yy = flipV ? h - 1 - y : y;
    for (let x = 0; x < w; x++) {
      const xx = flipH ? w - 1 - x : x;
      let sx, sy;
      if (rotate === 90) { sx = yy; sy = H - 1 - xx; }
      else if (rotate === 180) { sx = W - 1 - xx; sy = H - 1 - yy; }
      else if (rotate === 270) { sx = W - 1 - yy; sy = xx; }
      else { sx = xx; sy = yy; }
      d[y * w + x] = s[sy * W + sx];
    }
  }
  return out;
}

/** Skalering: gennemsnit over arealet ved nedskalering (skarpt og uden moiré), bilineær ved opskalering. */
export function resize(img, w, h) {
  w = Math.max(1, Math.round(w)); h = Math.max(1, Math.round(h));
  if (w === img.width && h === img.height) return img;
  const W = img.width, H = img.height, s = img.data, out = blank(w, h), d = out.data;
  const sx = W / w, sy = H / h;
  if (sx >= 1 && sy >= 1) {
    for (let y = 0; y < h; y++) {
      const y0 = y * sy, y1 = y0 + sy;
      for (let x = 0; x < w; x++) {
        const x0 = x * sx, x1 = x0 + sx;
        let r = 0, g = 0, b = 0, a = 0, wt = 0;
        for (let yy = Math.floor(y0); yy < Math.min(H, Math.ceil(y1)); yy++) {
          const fy = Math.min(yy + 1, y1) - Math.max(yy, y0);
          for (let xx = Math.floor(x0); xx < Math.min(W, Math.ceil(x1)); xx++) {
            const f = fy * (Math.min(xx + 1, x1) - Math.max(xx, x0)), i = (yy * W + xx) * 4;
            r += s[i] * f; g += s[i + 1] * f; b += s[i + 2] * f; a += s[i + 3] * f; wt += f;
          }
        }
        const o = (y * w + x) * 4; d[o] = r / wt; d[o + 1] = g / wt; d[o + 2] = b / wt; d[o + 3] = a / wt;
      }
    }
    return out;
  }
  for (let y = 0; y < h; y++) {
    const fy = Math.max(0, Math.min(H - 1, (y + 0.5) * sy - 0.5)), y0 = Math.floor(fy), y1 = Math.min(H - 1, y0 + 1), ty = fy - y0;
    for (let x = 0; x < w; x++) {
      const fx = Math.max(0, Math.min(W - 1, (x + 0.5) * sx - 0.5)), x0 = Math.floor(fx), x1 = Math.min(W - 1, x0 + 1), tx = fx - x0;
      const o = (y * w + x) * 4, a = (y0 * W + x0) * 4, b = (y0 * W + x1) * 4, c = (y1 * W + x0) * 4, e = (y1 * W + x1) * 4;
      for (let k = 0; k < 4; k++) d[o + k] = (s[a + k] * (1 - tx) + s[b + k] * tx) * (1 - ty) + (s[c + k] * (1 - tx) + s[e + k] * tx) * ty;
    }
  }
  return out;
}

/** Størrelse efter "maks side" (forstørrer aldrig). */
export function fitSize(w, h, maxSide) {
  if (!maxSide || Math.max(w, h) <= maxSide) return { w, h };
  const s = maxSide / Math.max(w, h);
  return { w: Math.max(1, Math.round(w * s)), h: Math.max(1, Math.round(h * s)) };
}

// ------------------------------------------------------------------ toner og farve
const luma = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

/** Auto-forbedring: find 0,5 %- og 99,5 %-percentilen af lysstyrken og stræk; ret mellemtonerne med en mild gamma. */
export function autoLevels(img) {
  const hist = new Uint32Array(256), d = img.data, n = img.width * img.height;
  const step = Math.max(1, Math.floor(n / 250_000)); let cnt = 0;
  for (let p = 0; p < n; p += step) { const i = p * 4; hist[Math.round(luma(d[i], d[i + 1], d[i + 2]))]++; cnt++; }
  const clip = cnt * 0.005; let lo = 0, hi = 255, acc = 0;
  for (; lo < 255; lo++) { acc += hist[lo]; if (acc > clip) break; }
  acc = 0; for (; hi > 0; hi--) { acc += hist[hi]; if (acc > clip) break; }
  if (hi - lo < 10) return { lo: 0, hi: 255, gamma: 1 };
  let sum = 0; for (let v = 0; v < 256; v++) sum += hist[v] * clamp((v - lo) / (hi - lo), 0, 1);
  const mean = clamp(sum / cnt, 0.05, 0.95);
  const gamma = clamp(Math.log(0.5) / Math.log(mean), 0.75, 1.35);
  // Højst 2,5× forstærkning, så flade motiver (tåge, sne) ikke bliver grimme; gamma halvvejs mod 1
  const minSpan = 255 / 2.5;
  if (hi - lo < minSpan) { const mid = (lo + hi) / 2; lo = clamp(mid - minSpan / 2, 0, 255 - minSpan); hi = lo + minSpan; }
  return { lo, hi, gamma: 1 + (gamma - 1) * 0.5 };
}

/** Én opslagstabel pr. kanal for alle tone-justeringer (hurtigt: én læsning pr. pixel). */
export function toneLUT(e, levels = { lo: 0, hi: 255, gamma: 1 }) {
  const luts = [new Uint8ClampedArray(256), new Uint8ClampedArray(256), new Uint8ClampedArray(256)];
  const ex = Math.pow(2, e.exposure / 50);                       // ±2 blændetrin
  const br = e.brightness / 100 * 0.35;
  const ct = e.contrast >= 0 ? 1 + e.contrast / 100 * 1.2 : 1 + e.contrast / 100 * 0.8;
  const wm = e.warmth / 100 * 0.12;
  const film = e.filter === "film";
  for (let v = 0; v < 256; v++) {
    let x = clamp((v - levels.lo) / (levels.hi - levels.lo), 0, 1);
    x = Math.pow(x, 1 / levels.gamma);
    x = x * ex;
    x = x + br * (br > 0 ? 1 - x : x);                           // løft/sænk mellemtoner mere end yderpunkter
    x = (x - 0.5) * ct + 0.5;
    if (film) x = 0.06 + x * 0.88;                               // løftede sorte, dæmpede højlys
    for (let c = 0; c < 3; c++) {
      const shift = c === 0 ? wm : c === 2 ? -wm : wm * 0.15;
      luts[c][v] = Math.round(clamp(x + shift * (1 - Math.abs(x - 0.5)), 0, 1) * 255);
    }
  }
  return luts;
}

export function colorPass(img, e, levels) {
  const [lr, lg, lb] = toneLUT(e, levels), d = img.data;
  let sat = 1 + e.saturation / 100;
  if (e.filter === "vivid") sat *= 1.3; else if (e.filter === "film") sat *= 0.85;
  const bw = e.filter === "bw", sepia = e.filter === "sepia";
  for (let i = 0; i < d.length; i += 4) {
    let r = lr[d[i]], g = lg[d[i + 1]], b = lb[d[i + 2]];
    if (bw || sepia) {
      const y = luma(r, g, b);
      if (sepia) { r = y * 1.07 + 18; g = y * 0.95 + 6; b = y * 0.78; } else { r = g = b = y; }
    } else if (sat !== 1) {
      const y = luma(r, g, b);
      r = y + (r - y) * sat; g = y + (g - y) * sat; b = y + (b - y) * sat;
    }
    d[i] = r; d[i + 1] = g; d[i + 2] = b;
  }
  return img;
}

// ------------------------------------------------------------------ detaljer
/** Box-slør i to retninger (tre gange ≈ gaussisk). Returnerer et nyt billede. */
export function boxBlur(img, radius, passes = 3) {
  const r = Math.max(1, Math.round(radius)), W = img.width, H = img.height;
  let src = new Float32Array(img.data), tmp = new Float32Array(src.length);
  const pass = (a, b, horiz) => {
    const len = horiz ? W : H, lines = horiz ? H : W, stride = horiz ? 4 : W * 4, lineStep = horiz ? W * 4 : 4, norm = 1 / (2 * r + 1);
    for (let l = 0; l < lines; l++) {
      const base = l * lineStep;
      for (let c = 0; c < 3; c++) {
        let acc = 0;
        for (let k = -r; k <= r; k++) acc += a[base + clamp(k, 0, len - 1) * stride + c];
        for (let p = 0; p < len; p++) {
          b[base + p * stride + c] = acc * norm;
          acc += a[base + Math.min(len - 1, p + r + 1) * stride + c] - a[base + Math.max(0, p - r) * stride + c];
        }
      }
      for (let p = 0; p < len; p++) b[base + p * stride + 3] = a[base + p * stride + 3];
    }
  };
  for (let i = 0; i < passes; i++) { pass(src, tmp, true); pass(tmp, src, false); }
  return { width: W, height: H, data: Uint8ClampedArray.from(src) };
}

/** Uskarp maske: original + styrke × (original − sløret). Radius følger billedstørrelsen. */
export function sharpen(img, amount) {
  if (!amount) return img;
  const radius = Math.max(1, Math.round(Math.max(img.width, img.height) / 1500));
  const bl = boxBlur(img, radius, 1), d = img.data, s = bl.data, k = amount / 100 * 1.6;
  for (let i = 0; i < d.length; i += 4) for (let c = 0; c < 3; c++) d[i + c] = d[i + c] + (d[i + c] - s[i + c]) * k;
  return img;
}

export function vignette(img, amount) {
  if (!amount) return img;
  const W = img.width, H = img.height, d = img.data, k = amount / 100 * 0.75, cx = W / 2, cy = H / 2, inv = 1 / (cx * cx + cy * cy);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const f = 1 - k * Math.pow(((x - cx) ** 2 + (y - cy) ** 2) * inv, 1.4), i = (y * W + x) * 4;
    d[i] *= f; d[i + 1] *= f; d[i + 2] *= f;
  }
  return img;
}

// ------------------------------------------------------------------ hele pipelinen
/**
 * Kører alle trin. `scale` = hvor stort billedet er i forhold til originalen (forhåndsvisning < 1), så slør
 * og skarphed ser ens ud i forhåndsvisning og gemt fil. `levels` kan gives med (beregnet på originalen).
 */
export function render(src, edit, { scale = 1, levels = null, resizeTo = true } = {}) {
  const e = normalize(edit);
  let img = { width: src.width, height: src.height, data: new Uint8ClampedArray(src.data) };
  img = crop(img, cropRect(img.width, img.height, e.crop));
  img = orient(img, e.rotate, e.flipH, e.flipV);
  if (resizeTo && e.maxSide) { const f = fitSize(img.width, img.height, e.maxSide); img = resize(img, f.w, f.h); }
  const lv = e.auto ? (levels || autoLevels(img)) : undefined;
  colorPass(img, e, lv);
  if (e.blur) img = boxBlur(img, Math.max(1, e.blur * scale));
  if (e.sharpen) sharpen(img, e.sharpen);
  if (e.vignette) vignette(img, e.vignette);
  img.levels = lv;
  return img;
}

/** Hvor stort bliver resultatet (før eventuel komprimering til målstørrelse)? */
export function outputSize(w, h, edit) {
  const e = normalize(edit), r = cropRect(w, h, e.crop);
  const swap = e.rotate === 90 || e.rotate === 270;
  return fitSize(swap ? r.h : r.w, swap ? r.w : r.h, e.maxSide);
}

/**
 * Finder den bedste kvalitet (og om nødvendigt mindre størrelse), så filen holder sig under målet.
 * `encode(quality, scale)` → Promise<{ size }>. Binær søgning: højst ~7 forsøg pr. størrelse.
 */
export async function fitToTarget(encode, targetBytes, { minQ = 0.4, maxQ = 0.95, minScale = 0.25 } = {}) {
  let scale = 1, best = null, tries = 0;
  while (scale >= minScale) {
    let lo = minQ, hi = maxQ, found = null;
    const top = await encode(hi, scale); tries++;
    if (top.size <= targetBytes) return { ...top, quality: hi, scale, tries };
    for (let i = 0; i < 6; i++) {
      const q = (lo + hi) / 2, r = await encode(q, scale); tries++;
      if (r.size <= targetBytes) { found = { ...r, quality: q, scale }; lo = q; } else hi = q;
    }
    if (found) return { ...found, tries };
    const floor = await encode(minQ, scale); tries++;
    if (floor.size <= targetBytes) return { ...floor, quality: minQ, scale, tries };
    best = { ...floor, quality: minQ, scale };
    scale = Math.round(scale * 0.8 * 1000) / 1000;
  }
  return { ...best, tries, over: true };
}

// ------------------------------------------------------------------ "ret med ord" (uden AI)
const W = (s) => new RegExp(`(^|[^a-zæøå])(?:${s})(?=$|[^a-zæøå])`, "i");
const amountOf = (t, base) => (/\b(meget|markant|kraftig\w*|rigtig|endnu mere)\b/i.test(t) ? base * 2 : /\b(lidt|en anelse|smule|let)\b/i.test(t) ? Math.round(base / 2) : base);

/**
 * Oversætter en dansk sætning til en ændring. Returnerer { patch, done: [hvad der blev forstået], rest: tekst der ikke blev forstået }.
 * Dækker de almindelige ønsker, så de virker øjeblikkeligt og offline; resten kan sendes til AI'en.
 */
export function parseEdit(text) {
  const t = String(text || "").toLowerCase().replace(/[“”„]/g, '"');
  const add = {}, patch = {}, done = [];
  let rest = " " + t + " ";
  const hit = (re, fn) => { const m = rest.match(re); if (!m) return false; rest = rest.replace(m[0], " "); fn(m); return true; };
  const a = (k, v, label) => { add[k] = (add[k] || 0) + amountOf(t, v); done.push(label); };

  hit(W("nulstil|start forfra|fortryd alt|original(?:en)?"), () => { patch.reset = true; done.push("nulstillet"); });
  const orig = String(text || "").replace(/[“”„]/g, '"').match(/(?:tekst|vandmærke|skriv)\s*[:=]?\s*"([^"]{1,120})"/i);
  hit(/(?:tekst|vandmærke|skriv)\s*[:=]?\s*"([^"]{1,120})"/i, (m) => { patch.text = { text: orig ? orig[1] : m[1], pos: "nederst-højre", color: /guld/.test(t) ? "#D4AF37" : /sort/.test(t) && !/sort.?hvid/.test(t) ? "#0A0A0A" : "#ffffff", size: 5 }; done.push(`tekst "${orig ? orig[1] : m[1]}"`); });
  hit(W("fjern (?:tekst|vandmærke)"), () => { patch.text = null; done.push("tekst fjernet"); });
  hit(W("auto(?:matisk)?(?:-?forbedr\\w*)?|forbedr\\w*|gør (?:det |den |billedet )?pænere|optimer billedet|fiks det"), () => { patch.auto = true; add.sharpen = (add.sharpen || 0) + 15; done.push("auto-forbedret"); });
  hit(W("lysere|lys(?:e)? op|mere lys"), () => a("brightness", 15, "lysere"));
  hit(W("mørkere|mindre lys"), () => a("brightness", -15, "mørkere"));
  hit(W("overeksponer\\w*|for lyst"), () => a("exposure", -15, "mindre eksponering"));
  hit(W("undereksponer\\w*|for mørkt"), () => a("exposure", 20, "mere eksponering"));
  hit(W("mere kontrast|kontrast op|mere punch"), () => a("contrast", 15, "mere kontrast"));
  hit(W("mindre kontrast|kontrast ned|blødere kontrast"), () => a("contrast", -15, "mindre kontrast"));
  hit(W("sort[- ]?hvid|gråtone\\w*|grå"), () => { patch.filter = "bw"; done.push("sort-hvid"); });
  hit(W("sepia|gammeldags|retro"), () => { patch.filter = "sepia"; done.push("sepia"); });
  hit(W("film(?:-?look)?|analog"), () => { patch.filter = "film"; done.push("film-look"); });
  hit(W("levende|knald på farverne"), () => { patch.filter = "vivid"; done.push("levende farver"); });
  hit(W("ingen filter|fjern filter(?:et)?|i farver igen"), () => { patch.filter = "none"; done.push("filter fjernet"); });
  hit(W("mere farve(?:r)?|kraftigere farver|mættet|farverig\\w*|stærkere farver"), () => a("saturation", 20, "kraftigere farver"));
  hit(W("mindre farve(?:r)?|afdæmpe\\w*|blegere|svagere farver"), () => a("saturation", -20, "afdæmpede farver"));
  hit(W("varmere|varm tone|gyldn\\w*"), () => a("warmth", 15, "varmere"));
  hit(W("koldere|køligere|kold tone|blålig\\w*"), () => a("warmth", -15, "køligere"));
  hit(W("skarpere|skarp|mere skarphed|tydeligere"), () => a("sharpen", 30, "skarpere"));
  hit(W("slør\\w*|blødere|uskarp\\w*|blur"), () => a("blur", 3, "sløret"));
  hit(W("vignet\\w*|mørke hjørner"), () => a("vignette", 35, "vignet"));
  hit(/(?:under|max(?:imum)?|maks(?:imalt)?|højst|mindre end)\s*(\d+(?:[.,]\d+)?)\s*(kb|mb)\b/i, (m) => { const v = parseFloat(m[1].replace(",", ".")); patch.targetKB = Math.round(m[2].toLowerCase() === "mb" ? v * 1024 : v); done.push(`under ${m[1]} ${m[2].toUpperCase()}`); });
  hit(/(\d{3,4})\s*(?:px|pixels?)(?:\s*(?:bred|bredde|på den lange led|lang side))?/i, (m) => { patch.maxSide = +m[1]; done.push(`maks ${m[1]} px`); });
  hit(W("4k"), () => { patch.maxSide = 3840; done.push("maks 3840 px"); });
  hit(W("full ?hd|1080p"), () => { patch.maxSide = 1920; done.push("maks 1920 px"); });
  hit(W("kvadrat\\w*|firkant\\w*|1:1|instagram(?:-?opslag)?"), () => { patch.crop = { aspect: "1:1" }; done.push("beskåret 1:1"); });
  hit(W("4:5|portræt(?:format)?"), () => { patch.crop = { aspect: "4:5" }; done.push("beskåret 4:5"); });
  hit(W("16:9|bredformat|widescreen|youtube|bred"), () => { patch.crop = { aspect: "16:9" }; done.push("beskåret 16:9"); });
  hit(W("9:16|story|reel|tiktok|højformat"), () => { patch.crop = { aspect: "9:16" }; done.push("beskåret 9:16"); });
  hit(W("3:2"), () => { patch.crop = { aspect: "3:2" }; done.push("beskåret 3:2"); });
  hit(W("4:3"), () => { patch.crop = { aspect: "4:3" }; done.push("beskåret 4:3"); });
  hit(W("a4"), () => { patch.crop = { aspect: "a4" }; done.push("beskåret A4"); });
  hit(W("fjern beskæring|ingen beskæring|hele billedet"), () => { patch.crop = null; done.push("beskæring fjernet"); });
  hit(W("(?:vend(?: det| billedet)? )?på hovedet|180 grader"), () => { add.rotate = (add.rotate || 0) + 180; done.push("drejet 180°"); });
  hit(W("drej(?: det| billedet)?(?: til)? venstre|mod uret"), () => { add.rotate = (add.rotate || 0) - 90; done.push("drejet til venstre"); });
  hit(W("drej(?: det| billedet)?(?: til)? højre|med uret|drej|roter"), () => { add.rotate = (add.rotate || 0) + 90; done.push("drejet til højre"); });
  hit(W("vend lodret|spejl lodret"), () => { patch.toggle = [...(patch.toggle || []), "flipV"]; done.push("vendt lodret"); });
  hit(W("spejl\\w*|vend(?: vandret)?"), () => { patch.toggle = [...(patch.toggle || []), "flipH"]; done.push("spejlvendt"); });
  hit(W("komprimer\\w*|til web(?:bed)?|til hjemmesiden?|mindre fil(?:størrelse)?|let(?:tere)? fil"), () => {
    if (patch.maxSide == null) patch.maxSide = 1920; if (patch.format == null) patch.format = "webp"; patch.quality = 0.82; done.push("komprimeret til web"); });
  hit(W("webp"), () => { patch.format = "webp"; done.push("WebP"); });
  hit(W("png|gennemsigtig"), () => { patch.format = "png"; done.push("PNG"); });
  hit(W("jpe?g"), () => { patch.format = "jpeg"; done.push("JPEG"); });

  if (Object.keys(add).length) patch.add = add;
  const STOP = new Set(["og", "så", "gør", "det", "den", "billedet", "billede", "lav", "meget", "lidt", "anelse", "smule", "let", "mere", "please", "tak", "også", "til", "på", "i", "med", "et", "en", "kan", "du", "jeg", "vil", "gerne", "have", "som", "guld", "hvid", "hvidt", "+", "-"]);
  rest = rest.replace(/[.,!?;:]+/g, " ").split(/\s+/).filter((w) => w && !STOP.has(w)).join(" ");
  return { patch, done, rest };
}

/** Instruktion til AI'en, når den lokale parser ikke forstod det hele. AI'en må kun vælge indstillinger – aldrig skrive kode. */
export const AI_SCHEMA = `Du styrer en billedredigering. Svar KUN med ét JSON-objekt med de felter, der skal ændres (absolutte værdier):
crop: null | {"aspect": "1:1|4:5|5:4|3:2|2:3|4:3|3:4|16:9|9:16|a4"} | {"x":0-1,"y":0-1,"w":0-1,"h":0-1} (brøkdele af billedet; brug det du ser på billedet, hvis du kan se det)
rotate: 0|90|180|270 · flipH, flipV, auto: true/false
exposure, brightness, contrast, saturation, warmth: -100…100 · sharpen: 0…100 · blur: 0…20 · vignette: 0…100
filter: "none"|"vivid"|"film"|"bw"|"sepia"
text: null | {"text":"…","pos":"nederst-højre|nederst-venstre|øverst-højre|øverst-venstre|midt","color":"#rrggbb","size":2-20}
maxSide: pixels (0 = original) · format: "jpeg"|"webp"|"png" · quality: 0.3-1 · targetKB: 0 = ingen grænse
Hvis ønsket kræver generativ AI (fjerne/tilføje ting, skifte baggrund, ændre ansigter), så svar {"unsupported":"kort forklaring"}.`;

/** Læser AI'ens svar sikkert. Returnerer { patch } eller { unsupported } eller null. */
export function parseAIReply(text) {
  const m = String(text || "").match(/\{[\s\S]*\}/);
  if (!m) return null;
  let j; try { j = JSON.parse(m[0]); } catch { return null; }
  if (!j || typeof j !== "object" || Array.isArray(j)) return null;
  if (j.unsupported) return { unsupported: String(j.unsupported).slice(0, 300) };
  const allowed = Object.keys(DEFAULTS), patch = {};
  for (const k of allowed) if (k in j) patch[k] = j[k];
  return Object.keys(patch).length ? { patch } : null;
}

/** Kort, dansk beskrivelse af de aktive ændringer (til historik og knapper). */
export function describe(edit) {
  const e = normalize(edit), out = [];
  if (e.crop) out.push(e.crop.aspect ? `beskåret ${e.crop.aspect.toUpperCase()}` : "beskåret");
  if (e.rotate) out.push(`drejet ${e.rotate}°`);
  if (e.flipH) out.push("spejlet"); if (e.flipV) out.push("vendt");
  if (e.auto) out.push("auto");
  const lbl = { exposure: "eksponering", brightness: "lys", contrast: "kontrast", saturation: "farve", warmth: "varme", sharpen: "skarphed", blur: "slør", vignette: "vignet" };
  for (const [k, l] of Object.entries(lbl)) if (e[k]) out.push(`${l} ${e[k] > 0 && k !== "sharpen" && k !== "blur" && k !== "vignette" ? "+" : ""}${e[k]}`);
  if (e.filter !== "none") out.push(FILTERS[e.filter].toLowerCase());
  if (e.text) out.push(`tekst "${e.text.text}"`);
  return out.join(" · ") || "ingen ændringer";
}
