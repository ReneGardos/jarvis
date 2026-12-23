// Tegner en design-side på et canvas. Bruges af editoren, miniaturerne og PDF/PNG-eksporten, så alt ser ens ud.
// ctx skal være skaleret, så 1 enhed = 1 design-pixel. images: Map src → indlæst billede (HTMLImageElement/ImageBitmap).
import { FONTS, wrapText } from "./grafik.js";

export const fontCss = (e) => `${e.italic ? "italic " : ""}${e.weight || 400} ${e.size}px ${(FONTS[e.font] || FONTS.sans).css}`;

function roundRect(c, x, y, w, h, r) {
  r = Math.max(0, Math.min(r || 0, w / 2, h / 2));
  c.beginPath();
  if (!r) { c.rect(x, y, w, h); return; }
  c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath();
}

/** Baggrund: ensfarvet eller forløb. */
export function drawBg(c, page, W, H) {
  if (page.gradient) {
    const a = ((page.gradient.angle ?? 160) - 90) * Math.PI / 180, r = Math.hypot(W, H) / 2, cx = W / 2, cy = H / 2;
    const g = c.createLinearGradient(cx - Math.cos(a) * r, cy - Math.sin(a) * r, cx + Math.cos(a) * r, cy + Math.sin(a) * r);
    g.addColorStop(0, page.gradient.from); g.addColorStop(1, page.gradient.to); c.fillStyle = g;
  } else c.fillStyle = page.bg && page.bg !== "none" ? page.bg : "#ffffff";
  c.fillRect(0, 0, W, H);
}

/** Skriftstørrelse der passer: et enkelt ord, der er bredere end boksen, gør skriften mindre (så ord aldrig knækkes midt over). */
export function fitSize(c, e) {
  c.font = fontCss(e);
  if ("letterSpacing" in c) c.letterSpacing = `${e.spacing || 0}px`;
  const txt = e.upper ? e.text.toUpperCase() : e.text;
  let widest = 0; for (const w of txt.split(/\s+/)) if (w) widest = Math.max(widest, c.measureText(w).width);
  return widest > e.w && widest > 0 ? Math.max(6, Math.floor(e.size * (e.w / widest) * 0.98)) : e.size;
}
/** Hvor høj teksten fylder med sin bredde (til at lade boksen vokse med teksten). */
export function textHeight(c, e) { const f = { ...e, size: fitSize(c, e) }; return textLines(c, f).length * f.size * (f.lineHeight || 1.25); }

/** Tekstens linjer (til tegning og til at måle, hvor høj boksen skal være). */
export function textLines(c, e) {
  c.font = fontCss(e);
  if ("letterSpacing" in c) c.letterSpacing = `${e.spacing || 0}px`;
  const txt = e.upper ? e.text.toUpperCase() : e.text;
  const extra = !("letterSpacing" in c) && e.spacing ? (s) => s.length * e.spacing : () => 0;
  return wrapText(txt, Math.max(4, e.w), (s) => c.measureText(s).width + extra(s));
}

/** Ét element. */
export function drawEl(c, e, images) {
  c.save();
  c.globalAlpha *= e.opacity ?? 1;
  const cx = e.x + e.w / 2, cy = e.y + e.h / 2;
  if (e.rot) { c.translate(cx, cy); c.rotate((e.rot * Math.PI) / 180); c.translate(-cx, -cy); }
  if (e.shadow) { c.shadowColor = "rgba(0,0,0,0.28)"; c.shadowBlur = Math.max(8, Math.min(e.w, e.h) * 0.06); c.shadowOffsetY = Math.max(3, Math.min(e.w, e.h) * 0.02); }
  if (e.type === "text") {
    e = { ...e, size: fitSize(c, e) };
    const lines = textLines(c, e), lh = e.size * (e.lineHeight || 1.25);
    if (e.bg && e.bg !== "none") { c.save(); c.shadowColor = "transparent"; c.fillStyle = e.bg; roundRect(c, e.x - e.size * 0.3, e.y - e.size * 0.15, e.w + e.size * 0.6, Math.max(e.h, lines.length * lh) + e.size * 0.3, e.size * 0.25); c.fill(); c.restore(); }
    c.fillStyle = e.color; c.textBaseline = "alphabetic";
    c.textAlign = e.align === "center" ? "center" : e.align === "right" ? "right" : "left";
    const x = e.align === "center" ? e.x + e.w / 2 : e.align === "right" ? e.x + e.w : e.x;
    lines.forEach((ln, i) => c.fillText(ln, x, e.y + i * lh + e.size * 0.92 + (lh - e.size) / 2));
  } else if (e.type === "image") {
    const img = e.src && images?.get(e.src);
    roundRect(c, e.x, e.y, e.w, e.h, e.radius); c.save(); c.clip();
    if (img && (img.naturalWidth || img.width)) {
      const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
      const k = e.fit === "contain" ? Math.min(e.w / iw, e.h / ih) : Math.max(e.w / iw, e.h / ih);
      const dw = iw * k, dh = ih * k;
      c.drawImage(img, e.x + (e.w - dw) / 2, e.y + (e.h - dh) / 2, dw, dh);
    } else {
      c.fillStyle = "#d9dde3"; c.fillRect(e.x, e.y, e.w, e.h);
      c.fillStyle = "#8a93a0"; c.font = `600 ${Math.max(12, Math.min(e.w, e.h) * 0.08)}px -apple-system, Segoe UI, Arial, sans-serif`; c.textAlign = "center"; c.textBaseline = "middle";
      c.fillText(e.src ? "Henter billede …" : e.query ? `Foto: ${e.query}` : "Billede", e.x + e.w / 2, e.y + e.h / 2, e.w * 0.9);
    }
    c.restore();
  } else {
    c.beginPath();
    if (e.type === "rect") roundRect(c, e.x, e.y, e.w, e.h, e.radius);
    else if (e.type === "ellipse") c.ellipse(cx, cy, e.w / 2, e.h / 2, 0, 0, Math.PI * 2);
    else if (e.type === "triangle") { c.moveTo(cx, e.y); c.lineTo(e.x + e.w, e.y + e.h); c.lineTo(e.x, e.y + e.h); c.closePath(); }
    else if (e.type === "line") { c.moveTo(e.x, cy); c.lineTo(e.x + e.w, cy); }
    if (e.type !== "line" && e.fill && e.fill !== "none") { c.fillStyle = e.fill; c.fill(); }
    if (e.stroke && e.stroke !== "none" && (e.strokeW || e.type === "line")) { c.shadowColor = "transparent"; c.strokeStyle = e.stroke; c.lineWidth = e.strokeW || 2; c.lineCap = "round"; c.stroke(); }
  }
  c.restore();
}

/** Hele siden. */
export function drawPage(c, page, W, H, images) {
  c.save(); drawBg(c, page, W, H);
  for (const e of page.els) drawEl(c, e, images);
  c.restore();
}
