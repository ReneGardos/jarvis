// Dokumentredigering: Jarvis ændrer teksten i et dokument og giver en ny fil tilbage.
// - isEditRequest: genkender "ret stavefejlene", "skriv det om", "oversæt til engelsk" …
// - splitForEdit: deler lange dokumenter i bidder, så hver AI-tur holder sig under den gratis AI's minut-loft
// - docxFromText: bygger en rigtig Word-fil (.docx) fra Jarvis' tekst (overskrifter, punkter, tabeller, fed)
// Alt er rene funktioner uden browser-afhængigheder (testes i node).

/** Beder brugeren Jarvis om at ÆNDRE dokumentet (ikke bare spørge til det)? */
const EDIT_VERB = /^(?:(?:kan|vil|gider|må) (?:du|jeg få dig til at) |(?:jeg vil (?:gerne )?have(?: at)? du |prøv at |venligst |så )?)?(?:ret|rette|omskriv|skriv\b.*\b(?:om|igen|pænere|bedre|kortere|længere|mere|enklere|formelt|uformelt)|forbedr|korrektur|korrekturlæs|oversæt|forkort|kort\b.*\bned|udvid|ændr|redig|omformul|tilpas|opdater|gør\b.*\b(?:kortere|længere|pænere|bedre|klarere|enklere|mere|mindre)|fjern|tilføj|indsæt|erstat|bytt?|skift|lav\b.*\b(?:om|kortere|længere|ny version|mere|mindre))/i;
export function isEditRequest(text) {
  const t = String(text || "").trim().replace(/^(hej|ok|okay|super|godt|fint)[,!.]?\s+/i, "");
  if (!t || t.length > 800) return false;
  if (/^(hvad|hvorfor|hvordan|hvor|hvem|hvilke?|er der|står der|giver det|bør jeg|skal jeg)\b/i.test(t)) return false;   // spørgsmål om dokumentet
  return EDIT_VERB.test(t);
}

/** Deler teksten i bidder på afsnitsgrænser (helst ved sider/overskrifter). */
export function splitForEdit(text, size = 6000) {
  const paras = String(text || "").split(/\n{2,}/);
  const out = []; let buf = "";
  for (const p of paras) {
    const head = /^(#{1,4} |\[(Side|Dias) \d+\]|## Ark:)/.test(p);
    if (buf && (buf.length + p.length + 2 > size || (head && buf.length > size * 0.6))) { out.push(buf); buf = ""; }
    if (p.length > size) {                       // ét kæmpe afsnit: del ved sætninger
      for (const s of p.match(new RegExp(`[\\s\\S]{1,${size}}(?=\\s|$)`, "g")) || [p]) { if (buf) { out.push(buf); buf = ""; } out.push(s.trim()); }
      continue;
    }
    buf += (buf ? "\n\n" : "") + p;
  }
  if (buf.trim()) out.push(buf);
  return out;
}

/** Instruks til AI'en for én bid af dokumentet. */
export function editPrompt(instruction, part, total) {
  return [
    { role: "system", content: `Du redigerer et dokument for brugeren${total > 1 ? ` – dette er del ${part.i + 1} af ${total}` : ""}. Følg brugerens instruks præcist.
- Svar KUN med den færdige tekst for denne del – ingen indledning, forklaring eller kodeblok.
- Behold opbygningen: "# " overskrifter, "- " punkter, tabeller som "| a | b |" og markeringer som [Side 3] præcis hvor de står.
- Ændr kun det, instruksen beder om. Opfind ikke nye fakta, tal, navne eller beløb.
- Er der intet at ændre i denne del, så gentag den uændret.` },
    { role: "user", content: `Instruks: ${instruction}\n\n<<<DEL\n${part.text}\nDEL>>>` },
  ];
}
/** Fjerner det, sprogmodeller nogle gange pakker svaret ind i. */
export function cleanEdited(s) {
  return String(s || "").trim()
    .replace(/^```[a-z]*\n([\s\S]*?)\n```$/i, "$1")
    .replace(/^<<<DEL\n?|\n?DEL>>>$/g, "")
    .replace(/^(her er (den )?(redigerede|rettede|nye|oversatte) (tekst|version|del)[^:\n]*:)\s*/i, "")
    .trim();
}

/** Kort oversigt over ændringerne: hvor mange afsnit er ændret, tilføjet og fjernet. */
export function changeSummary(before, after) {
  const a = String(before || "").split(/\n{2,}/).map((s) => s.trim()).filter(Boolean);
  const b = String(after || "").split(/\n{2,}/).map((s) => s.trim()).filter(Boolean);
  const setA = new Set(a), setB = new Set(b);
  const kept = b.filter((p) => setA.has(p)).length;
  const words = (s) => (String(s).match(/\S+/g) || []).length;
  return { paragraphs: b.length, unchanged: kept, changed: b.length - kept, removed: a.filter((p) => !setB.has(p)).length, wordsBefore: words(before), wordsAfter: words(after) };
}

/** Nyt filnavn til den redigerede version: "kontrakt.pdf" → "kontrakt (redigeret).docx". */
export function editedName(name) {
  const base = String(name || "dokument").replace(/\.[a-z0-9]{1,5}$/i, "").replace(/ \(redigeret(?: \d+)?\)$/, "");
  return `${base} (redigeret).docx`;
}

// ---------------- Word-fil (.docx) ----------------
const xmlEsc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "");
/** Tekst med **fed** og *kursiv* → Word-tekstkørsler. */
function runs(text) {
  const out = [];
  for (const m of String(text).matchAll(/\*\*([^*]+)\*\*|\*([^*\s][^*]*)\*|([^*]+|\*)/g)) {
    const [, bold, it, plain] = m, t = bold ?? it ?? plain;
    const pr = bold ? "<w:rPr><w:b/></w:rPr>" : it ? "<w:rPr><w:i/></w:rPr>" : "";
    out.push(t.split("\t").map((part, i) => (i ? "<w:r><w:tab/></w:r>" : "") + (part ? `<w:r>${pr}<w:t xml:space="preserve">${xmlEsc(part)}</w:t></w:r>` : "")).join(""));
  }
  return out.join("");
}
const para = (text, style) => `<w:p>${style ? `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>` : ""}${runs(text)}</w:p>`;
function table(rows) {
  const width = Math.max(...rows.map((r) => r.length));
  const b = ["top", "left", "bottom", "right", "insideH", "insideV"].map((k) => `<w:${k} w:val="single" w:sz="4" w:space="0" w:color="999999"/>`).join("");
  return `<w:tbl><w:tblPr><w:tblStyle w:val="TableGrid"/><w:tblW w:w="5000" w:type="pct"/><w:tblBorders>${b}</w:tblBorders></w:tblPr>`
    + rows.map((r, ri) => `<w:tr>${Array.from({ length: width }, (_, i) => `<w:tc><w:tcPr><w:tcW w:w="0" w:type="auto"/></w:tcPr>${para(ri === 0 && rows.length > 1 && !/\*\*/.test(r[i] || "") ? `**${r[i] || ""}**`.replace(/^\*\*\*\*$/, "") : r[i] || "")}</w:tc>`).join("")}</w:tr>`).join("") + "</w:tbl>";
}
/** Jarvis' tekst (markdown-agtig) → document.xml-kroppen. */
export function bodyXml(text) {
  const lines = String(text || "").replace(/\r/g, "").split("\n");
  const out = []; let tbl = [];
  const flush = () => { if (tbl.length) { out.push(table(tbl)); tbl = []; } };
  for (const raw of lines) {
    const line = raw.replace(/\s+$/, "");
    if (/^\s*\|.*\|\s*$/.test(line)) {
      if (/^\s*\|[\s:|-]+\|\s*$/.test(line) && /-/.test(line)) continue;      // |---|---| skillelinje
      tbl.push(line.trim().slice(1, -1).split("|").map((c) => c.trim()));
      continue;
    }
    flush();
    let m;
    if (!line.trim()) continue;
    if ((m = line.match(/^(#{1,4})\s+(.*)$/))) out.push(para(m[2], m[1].length === 1 ? "Heading1" : m[1].length === 2 ? "Heading2" : "Heading3"));
    else if ((m = line.match(/^\s*[-*•]\s+(.*)$/))) out.push(para(m[1], "ListBullet"));
    else if ((m = line.match(/^\s*(\d+)[.)]\s+(.*)$/))) out.push(para(`${m[1]}.\t${m[2]}`, "ListNumber"));
    else if ((m = line.match(/^\[(Side|Dias) (\d+)\]$/))) out.push(para(`${m[1]} ${m[2]}`, "PageMark"));
    else out.push(para(line));
  }
  flush();
  return out.join("") || "<w:p/>";
}
const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/><w:sz w:val="22"/><w:lang w:val="da-DK"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>
<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="240" w:after="120"/><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:b/><w:sz w:val="32"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="200" w:after="80"/><w:outlineLvl w:val="1"/></w:pPr><w:rPr><w:b/><w:sz w:val="26"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading3"><w:name w:val="heading 3"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:outlineLvl w:val="2"/></w:pPr><w:rPr><w:b/><w:sz w:val="23"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="ListBullet"><w:name w:val="List Bullet"/><w:basedOn w:val="Normal"/><w:pPr><w:ind w:left="360" w:hanging="360"/></w:pPr></w:style>
<w:style w:type="paragraph" w:styleId="ListNumber"><w:name w:val="List Number"/><w:basedOn w:val="Normal"/><w:pPr><w:tabs><w:tab w:val="left" w:pos="360"/></w:tabs><w:ind w:left="360" w:hanging="360"/></w:pPr></w:style>
<w:style w:type="paragraph" w:styleId="PageMark"><w:name w:val="Sidemarkering"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:before="240"/></w:pPr><w:rPr><w:color w:val="888888"/><w:sz w:val="18"/></w:rPr></w:style>
<w:style w:type="table" w:styleId="TableGrid"><w:name w:val="Table Grid"/><w:tblPr><w:tblCellMar><w:left w:w="80" w:type="dxa"/><w:right w:w="80" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style>
</w:styles>`;
/** Punkter vises med "•" foran (ListBullet-stilen har ingen nummerering) – sæt tegnet ind i teksten. */
const bulletize = (xml) => xml.replace(/(<w:pStyle w:val="ListBullet"\/><\/w:pPr>)/g, '$1<w:r><w:t xml:space="preserve">•</w:t></w:r><w:r><w:tab/></w:r>');
export function docxFiles(text, { title = "Dokument" } = {}) {
  const W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
  const now = new Date().toISOString().replace(/\.\d+Z$/, "Z");
  return {
    "[Content_Types].xml": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>`,
    "_rels/.rels": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`,
    "word/_rels/document.xml.rels": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
    "word/styles.xml": STYLES,
    "word/document.xml": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="${W}"><w:body>${bulletize(bodyXml(text))}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1418" w:right="1134" w:bottom="1418" w:left="1134" w:header="709" w:footer="709" w:gutter="0"/></w:sectPr></w:body></w:document>`,
    "docProps/core.xml": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${xmlEsc(title)}</dc:title><dc:creator>Jarvis</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">${now}</dcterms:created></cp:coreProperties>`,
  };
}

// ---------------- ZIP (ukomprimeret – Word åbner det fint) ----------------
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
export function crc32(u8) { let c = 0xffffffff; for (let i = 0; i < u8.length; i++) c = CRC[(c ^ u8[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
export function zipStore(files) {
  const enc = new TextEncoder(), parts = [], central = [];
  let off = 0;
  for (const [name, content] of Object.entries(files)) {
    const data = typeof content === "string" ? enc.encode(content) : content, n = enc.encode(name), crc = crc32(data);
    const h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint32(14, crc, true); h.setUint32(18, data.length, true); h.setUint32(22, data.length, true); h.setUint16(26, n.length, true);
    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint32(16, crc, true); c.setUint32(20, data.length, true); c.setUint32(24, data.length, true); c.setUint16(28, n.length, true); c.setUint32(42, off, true);
    parts.push(new Uint8Array(h.buffer), n, data); central.push(new Uint8Array(c.buffer), n);
    off += 30 + n.length + data.length;
  }
  const size = central.reduce((s, x) => s + x.length, 0), count = central.length / 2;
  const e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, count, true); e.setUint16(10, count, true); e.setUint32(12, size, true); e.setUint32(16, off, true);
  const all = [...parts, ...central, new Uint8Array(e.buffer)], out = new Uint8Array(all.reduce((s, x) => s + x.length, 0));
  let p = 0; for (const x of all) { out.set(x, p); p += x.length; }
  return out;
}
/** Færdig .docx som bytes. */
export const docxFromText = (text, opts) => zipStore(docxFiles(text, opts));
export const DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
