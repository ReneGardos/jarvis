// Eksport fra Design-studiet: en rigtig PDF-fil (én PDF-side pr. design-side, i rigtig papirstørrelse) og PNG-billeder.
// PDF'en laves med pdf-lib (MIT), der ligger i appen (vendor/) – så det virker uden net og uden udskriftsvindue.
import { FORMATS, pageDur } from "./grafik.js";
import { drawPage, textRuns } from "./grafik-render.js";

const PDFLIB = "./vendor/pdf-lib.esm.min.js";
const MM = 72 / 25.4;   // punkter pr. mm

/** Hvor mange pixels pr. design-pixel, så siden får ca. dpi punkter pr. tomme (loft 4800 px på den lange led). Ren funktion. */
export function scaleFor(format, dpi = 200) {
  const f = FORMATS[format] || FORMATS.a4;
  const px = (f.mm[0] / 25.4) * dpi;
  return Math.min(px / f.w, 4800 / Math.max(f.w, f.h));
}

/** Én side som canvas i høj opløsning. */
export function pageCanvas(design, i, images, scale) {
  const f = FORMATS[design.format] || FORMATS.a4;
  const cv = document.createElement("canvas");
  cv.width = Math.round(f.w * scale); cv.height = Math.round(f.h * scale);
  const c = cv.getContext("2d");
  c.scale(scale, scale);
  drawPage(c, design.pages[i], f.w, f.h, images);
  return cv;
}

const blobOf = (cv, type, q) => new Promise((res, rej) => { try { cv.toBlob((b) => (b ? res(b) : rej(new Error("Billedet kunne ikke laves"))), type, q); } catch (e) { rej(e); } });

/** Kun de tegn, PDF'ens standardskrift kan gemme (æ, ø, å, é … er med – emoji ikke). Ren funktion. */
export function pdfSafe(text, font) {
  let out = "";
  for (const ch of String(text)) { try { font.encodeText(ch); out += ch; } catch { out += ch === "–" || ch === "—" ? "-" : ch.trim() ? "" : " "; } }
  return out.replace(/\s+/g, " ").trim();
}

/**
 * Hele designet som PDF (Uint8Array). onPage(i, n) til fremskridt.
 * Hver side er et skarpt billede af designet – plus al teksten som usynlig, rigtig tekst ovenpå, så PDF'en kan søges i og kopieres fra,
 * og links (fra elementer med link og fra QR-koder) kan klikkes.
 */
export async function toPdf(design, images, { dpi = 200, onPage } = {}) {
  const lib = await import(PDFLIB);
  const { PDFDocument, StandardFonts, PDFName, PDFString, degrees } = lib;
  const pdf = await PDFDocument.create();
  pdf.setTitle(design.title || "Design"); pdf.setCreator("Jarvis Design-studie"); pdf.setProducer("Jarvis"); pdf.setCreationDate(new Date());
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const f = FORMATS[design.format] || FORMATS.a4, scale = scaleFor(design.format, dpi);
  const PW = f.mm[0] * MM, PH = f.mm[1] * MM, k = PW / f.w;   // design-px → PDF-punkter
  const mctx = document.createElement("canvas").getContext("2d");
  for (let i = 0; i < design.pages.length; i++) {
    onPage?.(i, design.pages.length);
    let blob;
    try { blob = await blobOf(pageCanvas(design, i, images, scale), "image/jpeg", 0.92); }
    catch (e) { throw new Error("Et billede i designet må ikke gemmes (det kommer fra en side, der ikke tillader det) – udskift det og prøv igen"); }
    const img = await pdf.embedJpg(new Uint8Array(await blob.arrayBuffer()));
    const page = pdf.addPage([PW, PH]);
    page.drawImage(img, { x: 0, y: 0, width: PW, height: PH });
    // usynlig tekst: samme sted og bredde som på billedet
    for (const r of textRuns(mctx, design.pages[i])) {
      const txt = pdfSafe(r.text, font); if (!txt) continue;
      const w0 = font.widthOfTextAtSize(txt, r.size * k) || 1, size = Math.max(1, r.size * k * Math.min(3, Math.max(0.3, (r.w * k) / w0)));
      let x = r.x * k, y = PH - r.y * k;
      if (r.rot) { const a = (-r.rot * Math.PI) / 180, cx = r.cx * k, cy = PH - r.cy * k, dx = x - cx, dy = y - cy; x = cx + dx * Math.cos(a) - dy * Math.sin(a); y = cy + dx * Math.sin(a) + dy * Math.cos(a); }
      page.drawText(txt, { x, y, size, font, opacity: 0, ...(r.rot ? { rotate: degrees(-r.rot) } : {}) });
    }
    // klikbare links
    const annots = [];
    for (const e of design.pages[i].els) {
      if (e.hidden) continue;
      const url = e.link || (e.type === "qr" && /^(https?:|mailto:|tel:)/i.test(e.data) ? e.data : "");
      if (!url) continue;
      annots.push(pdf.context.register(pdf.context.obj({ Type: "Annot", Subtype: "Link", Rect: [e.x * k, PH - (e.y + e.h) * k, (e.x + e.w) * k, PH - e.y * k], Border: [0, 0, 0],
        A: { Type: "Action", S: "URI", URI: PDFString.of(url) } })));
    }
    if (annots.length) page.node.set(PDFName.of("Annots"), pdf.context.obj(annots));
  }
  return pdf.save();
}

/** Bedste videoformat, browseren kan optage (MP4 på iPhone, ellers WebM). */
export function videoType() {
  const R = globalThis.MediaRecorder; if (!R) return "";
  return ["video/mp4;codecs=avc1", "video/mp4", "video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"].find((t) => { try { return R.isTypeSupported(t); } catch { return false; } }) || "";
}

/**
 * Hele designet som video (Blob): siderne efter hinanden med deres animation, i realtid via MediaRecorder.
 * onProgress(brøkdel). Lange sider afkortes ikke; højst 30 sider.
 */
export async function toVideo(design, images, { fps = 30, height = 1080, onProgress } = {}) {
  const type = videoType(); if (!type) throw new Error("Denne browser kan ikke lave video – prøv i Chrome, Edge eller Safari");
  const f = FORMATS[design.format] || FORMATS.a4, s = Math.min(height / Math.min(f.w, f.h), 1920 / Math.max(f.w, f.h));
  const cv = document.createElement("canvas"); cv.width = Math.round(f.w * s / 2) * 2; cv.height = Math.round(f.h * s / 2) * 2;
  const c = cv.getContext("2d");
  const pages = design.pages.slice(0, 30), durs = pages.map(pageDur), total = durs.reduce((a, b) => a + b, 0);
  const draw = (pi, t) => { c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, cv.width, cv.height); c.scale(cv.width / f.w, cv.height / f.h); drawPage(c, pages[pi], f.w, f.h, images, t); };
  draw(0, 0);
  const stream = cv.captureStream(fps), rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 6_000_000 }), parts = [];
  rec.ondataavailable = (e) => e.data.size && parts.push(e.data);
  const done = new Promise((res) => (rec.onstop = res));
  rec.start(250);
  const t0 = performance.now();
  await new Promise((res) => {
    const tick = () => {
      let t = (performance.now() - t0) / 1000; onProgress?.(Math.min(1, t / total));
      if (t >= total) return res();
      let pi = 0; while (pi < pages.length - 1 && t >= durs[pi]) { t -= durs[pi]; pi++; }
      draw(pi, t); requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  rec.stop(); await done; stream.getTracks().forEach((x) => x.stop());
  return new Blob(parts, { type: type.split(";")[0] });
}

/** Én side som PNG (Blob). */
export async function toPng(design, i, images, { dpi = 200 } = {}) {
  return blobOf(pageCanvas(design, i, images, scaleFor(design.format, dpi)), "image/png");
}

/** Filnavn uden mærkelige tegn. Ren funktion. */
export const fileBase = (design) => String(design.title || "design").replace(/[^\p{L}\p{N} ._-]+/gu, "").trim().slice(0, 80) || "design";

/** Gem en fil: Del-arket på telefonen (så den kan lægges i Filer eller sendes), ellers almindelig download. */
export async function saveFile(blob, name) {
  try {
    const file = new File([blob], name, { type: blob.type });
    if (navigator.canShare?.({ files: [file] }) && /iP(hone|ad|od)|Android/.test(navigator.userAgent)) { await navigator.share({ files: [file], title: name }); return "shared"; }
  } catch (e) { if (e?.name === "AbortError") return "cancelled"; }
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 8000);
  return "downloaded";
}
