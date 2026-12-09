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
export function buildPdf(ops) { return buildPdfPages([ops]); }

/** Som buildPdf, men med flere A4-sider: pages = [ops for side 1, ops for side 2, …]. */
export function buildPdfPages(pages) {
  const H = 842;
  const list = pages.length ? pages : [[]];
  const streams = list.map((ops) => ops.map((o) => {
    if (o.t === "text") {
      const size = o.size || 10, x = o.right ? o.x - textWidth(o.s, size) : o.x;
      return `BT /${o.bold ? "F2" : "F1"} ${size} Tf ${x.toFixed(2)} ${(H - o.y).toFixed(2)} Td ${pdfString(o.s)} Tj ET`;
    }
    if (o.t === "line") return `0.6 w 0.75 G ${o.x1} ${H - o.y1} m ${o.x2} ${H - o.y2} l S`;
    if (o.t === "rect") return `${o.fill || "0.95"} g ${o.x} ${H - o.y - o.h} ${o.w} ${o.h} re f 0 g`;
    return "";
  }).join("\n"));
  // 1 katalog, 2 sider, 3-4 skrifter, derefter (side, indhold) pr. side
  const pageIds = streams.map((_, i) => 5 + i * 2);
  const objs = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Kids [${pageIds.map((n) => `${n} 0 R`).join(" ")}] /Count ${streams.length} >>`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>",
  ];
  streams.forEach((content, i) => {
    objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${pageIds[i] + 1} 0 R >>`);
    objs.push(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
  });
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

/** Bryd tekst til linjer, der passer i bredden (pt). Bevarer tomme linjer som afsnit. Ren funktion. */
export function wrapText(text, size, width) {
  const out = [];
  for (const para of String(text || "").replace(/\r/g, "").split("\n")) {
    if (!para.trim()) { out.push(""); continue; }
    let line = "";
    for (const word of para.split(/\s+/)) {
      const next = line ? line + " " + word : word;
      if (textWidth(next, size) <= width || !line) line = next;
      else { out.push(line); line = word; }
    }
    out.push(line);
  }
  return out;
}

/** Brev/CV som PDF: overskrift, evt. kontaktlinje, brødtekst over så mange sider, der skal til. Linjer, der starter
 *  med "# ", bliver fede mellemoverskrifter. */
export function textPdf({ title = "", sub = "", body = "", footer = "" } = {}) {
  const L = 62, W = 595 - 2 * L, size = 10.5, lh = 15, top = 70, bottom = 790;
  const pages = [[]];
  let y = top, ops = pages[0];
  const newPage = () => { ops = []; pages.push(ops); y = top; };
  if (title) { ops.push({ t: "text", x: L, y, s: title, size: 16, bold: true }); y += 20; }
  if (sub) { for (const l of wrapText(sub, 9, W)) { ops.push({ t: "text", x: L, y, s: l, size: 9 }); y += 12; } }
  if (title || sub) { y += 4; ops.push({ t: "line", x1: L, y1: y, x2: L + W, y2: y }); y += 22; }
  for (const raw of String(body || "").replace(/\r/g, "").split("\n")) {
    const head = /^#{1,3}\s+/.test(raw);
    const txt = raw.replace(/^#{1,3}\s+/, "").replace(/\*\*/g, "");
    const lines = txt.trim() ? wrapText(txt, head ? 11.5 : size, W) : [""];
    if (head && y > top) y += 6;
    for (const l of lines) {
      if (y > bottom) newPage();
      if (l) ops.push({ t: "text", x: L, y, s: l, size: head ? 11.5 : size, bold: head });
      y += l ? lh : lh * 0.6;
    }
  }
  if (footer) pages.forEach((p, i) => p.push({ t: "text", x: L, y: 815, s: `${footer}${pages.length > 1 ? ` · side ${i + 1} af ${pages.length}` : ""}`, size: 8 }));
  return buildPdfPages(pages);
}
