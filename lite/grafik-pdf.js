// Eksport fra Design-studiet: en rigtig PDF-fil (én PDF-side pr. design-side, i rigtig papirstørrelse) og PNG-billeder.
// PDF'en laves med pdf-lib (MIT), der ligger i appen (vendor/) – så det virker uden net og uden udskriftsvindue.
import { FORMATS } from "./grafik.js";
import { drawPage } from "./grafik-render.js";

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

/** Hele designet som PDF (Uint8Array). onPage(i, n) til fremskridt. */
export async function toPdf(design, images, { dpi = 200, onPage } = {}) {
  const { PDFDocument } = await import(PDFLIB);
  const pdf = await PDFDocument.create();
  pdf.setTitle(design.title || "Design"); pdf.setCreator("Jarvis Design-studie"); pdf.setProducer("Jarvis"); pdf.setCreationDate(new Date());
  const f = FORMATS[design.format] || FORMATS.a4, scale = scaleFor(design.format, dpi);
  for (let i = 0; i < design.pages.length; i++) {
    onPage?.(i, design.pages.length);
    let blob;
    try { blob = await blobOf(pageCanvas(design, i, images, scale), "image/jpeg", 0.92); }
    catch (e) { throw new Error("Et billede i designet må ikke gemmes (det kommer fra en side, der ikke tillader det) – udskift det og prøv igen"); }
    const img = await pdf.embedJpg(new Uint8Array(await blob.arrayBuffer()));
    const page = pdf.addPage([f.mm[0] * MM, f.mm[1] * MM]);
    page.drawImage(img, { x: 0, y: 0, width: f.mm[0] * MM, height: f.mm[1] * MM });
  }
  return pdf.save();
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
