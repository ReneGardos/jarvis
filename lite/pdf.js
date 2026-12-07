// Lille PDF-generator uden biblioteker (virker offline). Standardskrifterne Helvetica/Helvetica-Bold med
// WinAnsi-tegnsæt, så æ, ø, å, é, – og € vises korrekt. Bruges til fakturaer.

const WIN = { "€": 0x80, "‚": 0x82, "„": 0x84, "…": 0x85, "‘": 0x91, "’": 0x92, "“": 0x93, "”": 0x94, "•": 0x95, "–": 0x96, "—": 0x97 };

/** Tekst → PDF-streng i WinAnsi med escaping. Tegn uden for tegnsættet bliver "?". Ren funktion. */
export function pdfString(s) {
  let out = "";
  for (const ch of String(s)) {
    let c = WIN[ch] ?? ch.codePointAt(0);
    if (c > 255 || (c > 126 && c < 160 && !Object.values(WIN).includes(c))) c = 63;
    if (c === 40 || c === 41 || c === 92) out += "\\" + String.fromCharCode(c);
    else if (c < 32 || c > 126) out += "\\" + c.toString(8).padStart(3, "0");
    else out += String.fromCharCode(c);
  }
  return `(${out})`;
}

// Helvetica-bredder (1/1000 em) for de almindeligste tegn – nok til højrestilling af beløb.
const W_DIGIT = 556, W_SPACE = 278, W_DOT = 278, W_DEFAULT = 520;
export function textWidth(s, size) {
  let w = 0;
  for (const ch of String(s)) w += /[0-9]/.test(ch) ? W_DIGIT : ch === " " ? W_SPACE : /[.,:]/.test(ch) ? W_DOT : ch === "-" ? 333
    : /[ilj]/.test(ch) ? 222 : /[ft]/.test(ch) ? 278 : /[mw]/.test(ch) ? 833 : /[A-ZÆØÅ]/.test(ch) ? 667 : /[a-zæøå]/.test(ch) ? 530 : W_DEFAULT;
  return (w / 1000) * size;
}

/** Bygger en enkeltsidet A4-PDF ud fra en liste tegnekommandoer:
 *  { t:"text", x, y, s, size, bold, right } · { t:"line", x1, y1, x2, y2 } · { t:"rect", x, y, w, h, fill }  (y fra toppen, i pt) */
export function buildPdf(ops) {
  const H = 842;
  const content = ops.map((o) => {
    if (o.t === "text") {
      const size = o.size || 10, x = o.right ? o.x - textWidth(o.s, size) : o.x;
      return `BT /${o.bold ? "F2" : "F1"} ${size} Tf ${x.toFixed(2)} ${(H - o.y).toFixed(2)} Td ${pdfString(o.s)} Tj ET`;
    }
    if (o.t === "line") return `0.6 w 0.75 G ${o.x1} ${H - o.y1} m ${o.x2} ${H - o.y2} l S`;
    if (o.t === "rect") return `${o.fill || "0.95"} g ${o.x} ${H - o.y - o.h} ${o.w} ${o.h} re f 0 g`;
    return "";
  }).join("\n");
  const objs = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>",
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
  ];
  let pdf = "%PDF-1.4\n%\xE2\xE3\xCF\xD3\n";
  const offsets = [];
  objs.forEach((o, i) => { offsets.push(pdf.length); pdf += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = pdf.length;
  pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + offsets.map((n) => String(n).padStart(10, "0") + " 00000 n \n").join("");
  pdf += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  const bytes = new Uint8Array(pdf.length);
  for (let i = 0; i < pdf.length; i++) bytes[i] = pdf.charCodeAt(i) & 0xff;
  return bytes;
}

const kr = (n) => (Math.round(n * 100) / 100).toLocaleString("da-DK", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " kr.";
const dkDate = (iso) => { const d = new Date(iso + "T12:00:00"); return isNaN(d) ? iso : d.toLocaleDateString("da-DK", { day: "numeric", month: "long", year: "numeric" }); };

/** Faktura (eller tilbud med opts.kind = "tilbud") som PDF. company: { navn, adresse, cvr, tlf, email, bank, frist } – manglende felter udelades. */
export function invoicePdf(inv, customer = {}, company = {}, opts = {}) {
  const quote = opts.kind === "tilbud";
  const ops = [], L = 56, R = 539;
  const T = (x, y, s, o = {}) => s != null && s !== "" && ops.push({ t: "text", x, y, s: String(s), ...o });
  T(L, 70, company.navn || "Success Cleaning ApS", { size: 18, bold: true });
  let y = 88;
  for (const s of [company.adresse, company.cvr && `CVR ${company.cvr}`, company.tlf && `Tlf. ${company.tlf}`, company.email]) if (s) { T(L, y, s, { size: 9 }); y += 12; }
  T(R, 70, quote ? "TILBUD" : "FAKTURA", { size: 18, bold: true, right: true });
  T(R, 90, `Nr. ${inv.nr}`, { size: 10, right: true });
  T(R, 103, `Dato: ${dkDate(inv.dato)}`, { size: 10, right: true });
  const frist = +company.frist || 8;
  const due = new Date(new Date(inv.dato + "T12:00:00").getTime() + frist * 86400000).toISOString().slice(0, 10);
  T(R, 116, quote ? `Gyldigt til: ${dkDate(inv.gyldig || due)}` : `Betales senest: ${dkDate(due)}`, { size: 10, right: true });
  y = Math.max(y, 130) + 20;
  if (quote && inv.titel) { T(L, y, inv.titel, { size: 12, bold: true }); y += 20; }
  T(L, y, quote ? "Tilbud til" : "Faktureres til", { size: 8, bold: true }); y += 14;
  for (const s of [customer.navn, customer.kontakt && `Att. ${customer.kontakt}`, customer.adresse, customer.email]) if (s) { T(L, y, s, { size: 10 }); y += 13; }
  y += 18;
  ops.push({ t: "rect", x: L - 6, y: y - 12, w: R - L + 12, h: 18, fill: "0.94" });
  const hide = !!(opts.hideLines ?? inv.skjulTal);     // "skjul tal": kunden ser kun hvad der er med – og den samlede pris
  T(L, y, "Beskrivelse", { size: 9, bold: true });
  if (!hide) { T(370, y, "Antal", { size: 9, bold: true, right: true }); T(450, y, "Pris", { size: 9, bold: true, right: true }); T(R, y, "Beløb", { size: 9, bold: true, right: true }); }
  y += 20;
  let ex = 0;
  for (const l of inv.linjer || []) {
    const amount = (+l.antal || 0) * (+l.pris || 0); ex += amount;
    const text = String(l.tekst || ""), cut = text.length > 58 ? text.slice(0, 57) + "…" : text;
    T(L, y, cut, { size: 10 });
    if (!hide) { T(370, y, String(l.antal).replace(".", ","), { size: 10, right: true }); T(450, y, kr(+l.pris || 0), { size: 10, right: true }); T(R, y, kr(amount), { size: 10, right: true }); }
    y += 16;
    if (y > 700) { T(L, y, "(flere linjer – se vedhæftet specifikation)", { size: 9 }); break; }
  }
  ops.push({ t: "line", x1: 330, y1: y, x2: R, y2: y }); y += 16;
  T(450, y, "Subtotal", { size: 10, right: true }); T(R, y, kr(ex), { size: 10, right: true }); y += 15;
  T(450, y, "Moms 25 %", { size: 10, right: true }); T(R, y, kr(ex * 0.25), { size: 10, right: true }); y += 18;
  T(450, y, "I alt", { size: 12, bold: true, right: true }); T(R, y, kr(ex * 1.25), { size: 12, bold: true, right: true });
  y += 40;
  if (quote) { T(L, y, "Alle priser er ekskl. moms, medmindre andet er angivet. Tilbuddet accepteres ved skriftlig bekræftelse.", { size: 9 }); y += 13; }
  else T(L, y, `Betalingsbetingelser: netto ${frist} dage.`, { size: 9 }); y += 13;
  if (company.bank && !quote) { T(L, y, `Betales til ${company.bank}. Angiv fakturanr. ${inv.nr}.`, { size: 9 }); y += 13; }
  T(L, 800, `${company.navn || "Success Cleaning ApS"}${company.cvr ? " · CVR " + company.cvr : ""}`, { size: 8 });
  return buildPdf(ops);
}

export function toBase64(bytes) {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return typeof btoa === "function" ? btoa(s) : Buffer.from(s, "binary").toString("base64");
}
