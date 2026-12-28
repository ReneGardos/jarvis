// Dokumentlæser: PDF, Word, Excel, PowerPoint, OpenDocument og RTF → ren tekst med side-/afsnitsmærker,
// så Jarvis kan læse og analysere dem i chatten. Office-filer pakkes ud direkte i browseren (ingen ekstra biblioteker);
// kun PDF henter pdf.js første gang. Tal i regneark regnes ud i kode (præcist) – ikke af sprogmodellen.
// Lange dokumenter: pickExcerpts vælger de dele, der passer til spørgsmålet, så beskeden holder sig under den gratis AI's loft.

/** Filer, der kræver dokumentlæseren (tekstfiler læses som de er). */
export const DOC_FILE = /\.(pdf|docx|docm|xlsx|xlsm|pptx|odt|ods|odp|rtf)$/i;
/** Gamle binære Office-formater, som ikke kan læses i browseren. */
export const OLD_OFFICE = /\.(doc|xls|ppt|pages|numbers|key)$/i;
export const isDocument = (file) => DOC_FILE.test(file?.name || "") || file?.type === "application/pdf";
/** Så meget tekst gemmes pr. dokument i samtalen (ca. 50–60 tætte sider). */
export const STORE_MAX = 150000;

// ---------------- ZIP (Office-filer er zip-arkiver med XML) ----------------
async function inflate(data) {
  const s = new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(s).arrayBuffer());
}
/** Pakker de ønskede filer ud af et zip-arkiv. Returnerer Map navn → tekst (UTF-8). */
export async function unzip(buf, want = () => true) {
  const u8 = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  if (u8.length >= 8 && dv.getUint32(0, false) === 0xd0cf11e0) throw new Error("filen er kodeordsbeskyttet eller i et gammelt format – gem den som almindelig .docx/.xlsx eller PDF");
  let eocd = -1;
  for (let i = u8.length - 22; i >= Math.max(0, u8.length - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error("filen kunne ikke åbnes (ikke en gyldig Office-fil)");
  const n = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const dec = new TextDecoder(), out = new Map();
  for (let k = 0; k < n && p + 46 <= u8.length; k++) {
    if (dv.getUint32(p, true) !== 0x02014b50) break;
    const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true);
    const nlen = dv.getUint16(p + 28, true), xlen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true), lho = dv.getUint32(p + 42, true);
    const name = dec.decode(u8.subarray(p + 46, p + 46 + nlen));
    p += 46 + nlen + xlen + clen;
    if (name.endsWith("/") || !want(name)) continue;
    const start = lho + 30 + dv.getUint16(lho + 26, true) + dv.getUint16(lho + 28, true);
    const data = u8.subarray(start, start + csize);
    const raw = method === 0 ? data : method === 8 ? await inflate(data) : null;
    if (raw) out.set(name, dec.decode(raw));
  }
  return out;
}

// ---------------- XML-hjælpere ----------------
export const unxml = (s) => String(s || "").replace(/&(lt|gt|amp|quot|apos|#\d+|#x[0-9a-f]+);/gi, (m, e) =>
  e === "lt" ? "<" : e === "gt" ? ">" : e === "amp" ? "&" : e === "quot" ? '"' : e === "apos" ? "'"
    : String.fromCodePoint(e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)));
const attr = (tag, name) => (tag.match(new RegExp(`\\b${name}="([^"]*)"`)) || [])[1];
const tidy = (s) => s.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();

// ---------------- Word (.docx) ----------------
function wordRuns(xml) {
  let t = "";
  for (const m of xml.matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<w:tab\/>|<w:br\b[^>]*\/>|<w:cr\/>|<w:noBreakHyphen\/>/g))
    t += m[1] !== undefined ? unxml(m[1]) : m[0].startsWith("<w:tab") ? "\t" : m[0].startsWith("<w:noBreak") ? "-" : "\n";
  return t;
}
function wordPara(xml) {
  const text = wordRuns(xml).trim();
  if (!text) return "";
  const style = attr((xml.match(/<w:pStyle\b[^>]*>/) || [""])[0], "w:val") || "";
  const h = style.match(/^(?:Heading|Overskrift|berschrift)\s?(\d)/i);
  if (h) return "#".repeat(Math.min(+h[1], 4)) + " " + text;
  if (/^(Title|Titel)$/i.test(style)) return "# " + text;
  if (style === "PageMark" && /^(Side|Dias) \d+$/.test(text)) return `[${text}]`;          // Jarvis' egne sidemærker
  if (/<w:numPr>/.test(xml) || /^List/i.test(style)) return /^\d+[.)]\s/.test(text) ? text.replace(/^(\d+[.)])\s+/, "$1 ") : "- " + text.replace(/^[•▪◦–-]\s*/, "");
  return text;
}
export function docxText(xml) {
  const body = (xml.match(/<w:body>([\s\S]*)<\/w:body>/) || [, xml])[1];
  const out = [];
  for (const m of body.matchAll(/<w:tbl>[\s\S]*?<\/w:tbl>|<w:p\b[^>]*\/>|<w:p\b(?!r)[^>]*>[\s\S]*?<\/w:p>/g)) {
    const b = m[0];
    if (b.startsWith("<w:tbl>")) {
      const rows = [...b.matchAll(/<w:tr\b[^>]*>([\s\S]*?)<\/w:tr>/g)].map((r) =>
        [...r[1].matchAll(/<w:tc>([\s\S]*?)<\/w:tc>/g)].map((c) => [...c[1].matchAll(/<w:p\b[^>]*>[\s\S]*?<\/w:p>/g)].map((p) => wordRuns(p[0]).trim()).filter(Boolean).join(" ").replace(/\|/g, "/")));
      if (rows.length) out.push(rows.map((r) => "| " + r.join(" | ") + " |").join("\n"));
    } else { const p = wordPara(b); if (p) out.push(p); }
  }
  return tidy(out.join("\n\n"));
}

// ---------------- Excel (.xlsx) ----------------
const colIndex = (ref) => { let n = 0; for (const ch of String(ref).replace(/\d+/g, "")) n = n * 26 + ch.charCodeAt(0) - 64; return n - 1; };
const DATE_FMT_IDS = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 45, 46, 47]);
/** Excel-dato (serienummer) → ÅÅÅÅ-MM-DD. */
export const excelDate = (n) => { const d = new Date(Math.round((n - 25569) * 864e5)); return isNaN(d) ? String(n) : d.toISOString().slice(0, n % 1 ? 16 : 10).replace("T", " "); };
function dateStyles(styles = "") {
  const custom = new Map([...styles.matchAll(/<numFmt\b[^>]*>/g)].map((m) => [+attr(m[0], "numFmtId"), attr(m[0], "formatCode") || ""]));
  const xfs = (styles.match(/<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/) || [, ""])[1];
  return [...xfs.matchAll(/<xf\b[^>]*>/g)].map((m) => {
    const id = +attr(m[0], "numFmtId");
    const code = (custom.get(id) || "").replace(/"[^"]*"|\[[^\]]*\]/g, "");
    return DATE_FMT_IDS.has(id) || (/[dy]/i.test(code) && /[dmy]/i.test(code) && !/^[#0.,\s%]*$/.test(code));
  });
}
/** Ét ark → rækker af celletekster. */
export function sheetRows(xml, shared = [], isDate = []) {
  const rows = [];
  for (const r of xml.matchAll(/<row\b([^>]*)>([\s\S]*?)<\/row>/g)) {
    const ri = (+attr(r[1], "r") || rows.length + 1) - 1, row = [];
    for (const c of r[2].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const a = c[1], inner = c[2] || "", t = attr(a, "t"), ci = attr(a, "r") ? colIndex(attr(a, "r")) : row.length;
      const v = (inner.match(/<v>([\s\S]*?)<\/v>/) || [])[1];
      let val = "";
      if (t === "s") val = shared[+v] ?? "";
      else if (t === "inlineStr") val = [...inner.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map((m) => unxml(m[1])).join("");
      else if (t === "b") val = v === "1" ? "SAND" : "FALSK";
      else if (v !== undefined) {
        val = unxml(v);
        if (t !== "str" && t !== "e" && isFinite(+val)) val = isDate[+attr(a, "s")] ? excelDate(+val) : /^-?\d+\.\d+$/.test(val) ? String(+(+val).toFixed(10)).replace(".", ",") : val;
      }
      row[ci] = val;
    }
    rows[ri] = Array.from(row, (x) => x ?? "");
  }
  return Array.from(rows, (x) => x || []);
}
export async function xlsxText(files) {
  const shared = [...(files.get("xl/sharedStrings.xml") || "").matchAll(/<si>([\s\S]*?)<\/si>/g)]
    .map((m) => [...m[1].matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map((t) => unxml(t[1])).join(""));
  const isDate = dateStyles(files.get("xl/styles.xml"));
  const rels = new Map([...(files.get("xl/_rels/workbook.xml.rels") || "").matchAll(/<Relationship\b[^>]*>/g)].map((m) => [attr(m[0], "Id"), attr(m[0], "Target")]));
  const sheets = [...(files.get("xl/workbook.xml") || "").matchAll(/<sheet\b[^>]*>/g)].map((m) => {
    const target = (rels.get(attr(m[0], "r:id")) || "").replace(/^\/?(xl\/)?/, "");
    return { name: unxml(attr(m[0], "name") || "Ark"), path: "xl/" + target, hidden: /state="(hidden|veryHidden)"/.test(m[0]) };
  });
  const list = sheets.length ? sheets : [...files.keys()].filter((k) => /^xl\/worksheets\/sheet\d+\.xml$/.test(k)).sort().map((path, i) => ({ name: "Ark " + (i + 1), path }));
  return list.filter((s) => !s.hidden && files.has(s.path)).map((s) => tableBlock(s.name, sheetRows(files.get(s.path), shared, isDate))).filter(Boolean).join("\n\n");
}

/** Rækkerne i første synlige ark af en .xlsx (fx et bankudtog fra netbanken). */
export async function xlsxRows(buf) {
  const files = await unzip(buf, ZIP_PARTS.xlsx);
  const shared = [...(files.get("xl/sharedStrings.xml") || "").matchAll(/<si>([\s\S]*?)<\/si>/g)]
    .map((m) => [...m[1].matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map((t) => unxml(t[1])).join(""));
  const path = [...files.keys()].filter((k) => /^xl\/worksheets\/sheet\d+\.xml$/.test(k)).sort((a, b) => parseInt(a.match(/\d+/)) - parseInt(b.match(/\d+/)))[0];
  return path ? sheetRows(files.get(path), shared, dateStyles(files.get("xl/styles.xml"))) : [];
}
/** Rækker → semikolon-CSV (så samme CSV-læser kan bruges). */
export const rowsToCsv = (rows) => rows.filter((r) => r.some((c) => String(c).trim())).map((r) => r.map((c) => /[;"\n]/.test(String(c)) ? `"${String(c).replace(/"/g, '""')}"` : String(c)).join(";")).join("\n");

// ---------------- Tabeller: tekst + præcise nøgletal ----------------
/** "1.234,50", "1234.5", "kr. 1.200", "12 %" → tal (eller null). */
export function parseNum(s) {
  let t = String(s ?? "").trim().replace(/^(kr\.?|dkk|€|\$)\s*/i, "").replace(/\s*(kr\.?|dkk|,-|%|€)$/i, "").replace(/[\s ]/g, "");
  if (!t || !/^[-+]?[\d.,]+$/.test(t) || !/\d/.test(t)) return null;
  const lc = t.lastIndexOf(","), ld = t.lastIndexOf(".");
  if (lc > -1 && ld > -1) t = lc > ld ? t.replace(/\./g, "").replace(",", ".") : t.replace(/,/g, "");
  else if (lc > -1) t = t.match(/,/g).length > 1 ? t.replace(/,/g, "") : t.replace(",", ".");          // dansk: komma = decimal
  else if (ld > -1 && (t.match(/\./g).length > 1 || /^\d{1,3}\.\d{3}$/.test(t))) t = t.replace(/\./g, "");
  const n = Number(t);
  return isFinite(n) ? n : null;
}
const fmt = (n) => (Math.round(n * 100) / 100).toLocaleString("da-DK", { maximumFractionDigits: 2 });
/** Beregner sum, gennemsnit, min og maks for talkolonner – præcist, så AI'en ikke skal regne. */
export function tableStats(rows) {
  rows = rows.filter((r) => r.some((c) => String(c).trim()));
  if (rows.length < 2) return "";
  const head = rows[0], headIsText = head.filter((c) => String(c).trim()).every((c) => parseNum(c) === null);
  const data = headIsText ? rows.slice(1) : rows;
  const width = Math.max(...rows.map((r) => r.length));
  const lines = [];
  for (let c = 0; c < width; c++) {
    const cells = data.map((r) => r[c]).filter((x) => String(x ?? "").trim());
    const nums = cells.map(parseNum).filter((x) => x !== null);
    if (nums.length < 2 || nums.length < cells.length * 0.6) continue;
    const name = headIsText && String(head[c] || "").trim() ? `"${String(head[c]).trim()}"` : `kolonne ${c + 1}`;
    const sum = nums.reduce((a, b) => a + b, 0);
    lines.push(`- ${name}: ${nums.length} tal · sum ${fmt(sum)} · gennemsnit ${fmt(sum / nums.length)} · min ${fmt(Math.min(...nums))} · maks ${fmt(Math.max(...nums))}`);
    if (lines.length >= 12) break;
  }
  return lines.length ? `Nøgletal (beregnet præcist af Jarvis – brug disse tal i stedet for selv at regne):\n${lines.join("\n")}` : "";
}
const MAX_TABLE_ROWS = 400;
function tableBlock(name, rows) {
  rows = rows.filter((r) => r.some((c) => String(c).trim()));
  if (!rows.length) return "";
  const width = Math.max(...rows.map((r) => r.length));
  const shown = rows.slice(0, MAX_TABLE_ROWS).map((r) => Array.from({ length: width }, (_, i) => String(r[i] ?? "").replace(/\s+/g, " ").trim()).join(" | "));
  const stats = tableStats(rows);
  return [`## Ark: ${name} (${rows.length} rækker × ${width} kolonner)`, stats, shown.join("\n"),
    rows.length > MAX_TABLE_ROWS ? `[… ${rows.length - MAX_TABLE_ROWS} rækker mere – nøgletallene ovenfor dækker alle rækker]` : ""].filter(Boolean).join("\n");
}
/** CSV/TSV → rækker (gætter skilletegn: ; , eller tab). */
export function parseCsv(text) {
  const first = String(text).split(/\r?\n/, 1)[0] || "";
  const sep = ["\t", ";", ","].map((s) => [s, first.split(s).length]).sort((a, b) => b[1] - a[1])[0][0];
  const rows = []; let row = [], cell = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') q = false; else cell += ch; }
    else if (ch === '"' && !cell) q = true;
    else if (ch === sep) { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") { if (ch === "\r" && text[i + 1] === "\n") i++; row.push(cell); rows.push(row); row = []; cell = ""; }
    else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows;
}
/** Tekstfil-CSV: original tekst + nøgletal foran. */
export function csvWithStats(name, text) {
  const stats = tableStats(parseCsv(text));
  return stats ? `${stats}\n\n${text}` : text;
}

// ---------------- PowerPoint (.pptx) ----------------
export function pptxText(files) {
  const num = (k) => +(k.match(/(\d+)\.xml$/) || [, 0])[1];
  const slides = [...files.keys()].filter((k) => /^ppt\/slides\/slide\d+\.xml$/.test(k)).sort((a, b) => num(a) - num(b));
  return slides.map((k) => {
    const paras = [...files.get(k).matchAll(/<a:p>([\s\S]*?)<\/a:p>/g)].map((p) => [...p[1].matchAll(/<a:t>([\s\S]*?)<\/a:t>/g)].map((t) => unxml(t[1])).join("").trim()).filter(Boolean);
    const notes = files.get(`ppt/notesSlides/notesSlide${num(k)}.xml`);
    const nt = notes ? [...notes.matchAll(/<a:t>([\s\S]*?)<\/a:t>/g)].map((t) => unxml(t[1])).join(" ").replace(/\s+/g, " ").trim() : "";
    return `[Dias ${num(k)}]\n${paras.join("\n")}${nt && !/^\d+$/.test(nt) ? `\n(Noter: ${nt})` : ""}`;
  }).join("\n\n");
}

// ---------------- OpenDocument (.odt/.ods/.odp) ----------------
export function odfText(xml) {
  const body = (xml.match(/<office:body>([\s\S]*)<\/office:body>/) || [, xml])[1];
  return tidy(unxml(body
    .replace(/<text:tab\/>/g, "\t").replace(/<text:s(?: text:c="(\d+)")?\/>/g, (m, n) => " ".repeat(+n || 1)).replace(/<text:line-break\/>/g, "\n")
    .replace(/<table:table-cell\b[^>]*?(?:\/>|>([\s\S]*?)<\/table:table-cell>)/g, (m, inner) => (inner || "").replace(/<\/text:p>\s*(?=<text:p)/g, " ").replace(/<\/?text:p\b[^>]*>/g, "") + " | ")
    .replace(/<\/table:table-row>/g, "\n").replace(/<draw:page\b[^>]*draw:name="([^"]*)"[^>]*>/g, "\n[Dias $1]\n")
    .replace(/<\/text:(p|h)>/g, "\n").replace(/<[^>]+>/g, "")).replace(/( \| )+\n/g, "\n"));
}

// ---------------- RTF ----------------
const CP1252 = { 0x80: "€", 0x91: "‘", 0x92: "’", 0x93: "“", 0x94: "”", 0x96: "–", 0x97: "—" };
const RTF_SKIP = /^(fonttbl|colortbl|stylesheet|info|pict|themedata|colorschememapping|latentstyles|datastore|xmlnstbl|listtable|listoverridetable|rsidtbl|generator|header[lrf]?|footer[lrf]?|object|fldinst|filetbl|revtbl|pgdsctbl)$/;
export function rtfText(rtf) {
  const s = String(rtf), stack = [];
  let out = "", i = 0, uc = 1, skipN = 0, skip = false;
  const put = (t) => { if (skipN) { skipN--; return; } if (!skip) out += t; };
  while (i < s.length) {
    const ch = s[i];
    if (ch === "{") { stack.push({ skip, uc }); i++; continue; }
    if (ch === "}") { ({ skip, uc } = stack.pop() || { skip: false, uc: 1 }); skipN = 0; i++; continue; }
    if (ch === "\r" || ch === "\n") { i++; continue; }
    if (ch !== "\\") { put(ch); i++; continue; }
    const nx = s[i + 1];
    if (nx === "'") { const c = parseInt(s.substr(i + 2, 2), 16); put(CP1252[c] || String.fromCharCode(c)); i += 4; continue; }
    if (nx === "*") { skip = true; i += 2; continue; }
    if (nx === "{" || nx === "}" || nx === "\\") { put(nx); i += 2; continue; }
    if (nx === "~") { put(" "); i += 2; continue; }
    if (nx === "\n" || nx === "\r") { if (!skip) out += "\n"; i += 2; continue; }
    const m = /^\\([a-z]+)(-?\d+)? ?/i.exec(s.slice(i, i + 40));
    if (!m) { i += 2; continue; }
    i += m[0].length;
    const w = m[1], n = m[2];
    if (RTF_SKIP.test(w)) { skip = true; continue; }
    if (skip) continue;
    if (w === "par" || w === "line" || w === "row") out += "\n";
    else if (w === "tab") out += "\t";
    else if (w === "cell") out += " | ";
    else if (w === "uc") uc = +n || 0;
    else if (w === "u") { out += String.fromCharCode(+n < 0 ? +n + 65536 : +n); skipN = uc; }
    else if (w === "emdash") out += "—"; else if (w === "endash") out += "–"; else if (w === "bullet") out += "•";
  }
  return tidy(out.replace(/( \| )+\n/g, "\n"));
}

// ---------------- PDF (pdf.js hentes første gang) ----------------
const PDFJS = "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/";
let _pdfjs = null;
async function pdfjs() {
  if (!_pdfjs) { _pdfjs = await import(PDFJS + "pdf.min.mjs"); _pdfjs.GlobalWorkerOptions.workerSrc = PDFJS + "pdf.worker.min.mjs"; }
  return _pdfjs;
}
/** Vis en PDF som billeder, side for side. vis(lærred, nr, antal) kaldes, når en side er klar. bredde i pixels. */
export async function pdfSider(buf, vis, { bredde = 900, fra = 1, til = 8 } = {}) {
  const job = (await pdfjs()).getDocument({ data: buf }), doc = await job.promise;
  try { for (let p = fra; p <= Math.min(til, doc.numPages); p++) { const side = await doc.getPage(p), v = side.getViewport({ scale: 1 }), vp = side.getViewport({ scale: Math.min(3, bredde / v.width) }), c = document.createElement("canvas"); c.width = vp.width; c.height = vp.height; await side.render({ canvasContext: c.getContext("2d"), viewport: vp }).promise; if (vis(c, p, doc.numPages) === false) break; } return doc.numPages; } finally { job.destroy?.()?.catch?.(() => {}); }
}
/** PDF → tekst med [Side N]. Scannede sider (uden tekst) læses af vision-AI'en via ocr(dataUrl, side), hvis den er givet. */
async function pdfText(buf, { ocr, onProgress, maxPages = 300, ocrPages = 4 } = {}) {
  const lib = await pdfjs();
  const doc = await lib.getDocument({ data: buf }).promise;
  const n = Math.min(doc.numPages, maxPages), parts = [];
  let chars = 0;   // stop i tide ved meget lange PDF'er
  for (let p = 1; p <= n; p++) {
    const tc = await (await doc.getPage(p)).getTextContent();
    const t = tc.items.map((i) => (i.str || "") + (i.hasEOL ? "\n" : " ")).join("").replace(/[ \t]+/g, " ").trim();
    parts.push(t); chars += t.length;
    onProgress?.(`side ${p}/${doc.numPages}`);
    if (chars > STORE_MAX * 1.2) break;
  }
  let note = doc.numPages > parts.length ? `kun de første ${parts.length} af ${doc.numPages} sider er læst` : "";
  // Sider uden tekst er scannede billeder → læses af billed-AI'en (højst ocrPages sider, det koster AI-kvote)
  const empty = parts.map((t, i) => t.length < 12 ? i : -1).filter((i) => i > -1);
  if (empty.length && ocr && typeof document !== "undefined") {
    const todo = empty.slice(0, ocrPages);
    for (const [k, i] of todo.entries()) {
      onProgress?.(`læser scannet side ${i + 1} (${k + 1}/${todo.length})`);
      const page = await doc.getPage(i + 1), vp = page.getViewport({ scale: 1.6 });
      const c = document.createElement("canvas"); c.width = vp.width; c.height = vp.height;
      await page.render({ canvasContext: c.getContext("2d"), viewport: vp }).promise;
      try { parts[i] = String(await ocr(c.toDataURL("image/jpeg", 0.8), i + 1) || "").trim(); } catch (e) { parts[i] = `(siden kunne ikke læses: ${e.message || e})`; }
    }
    note = [note, `${todo.length === 1 ? "1 scannet side" : todo.length + " scannede sider"} er læst af billed-AI'en (kan indeholde læsefejl)${empty.length > todo.length ? ` – ${empty.length - todo.length} scannede sider mere er ikke læst; tag et foto af dem` : ""}`].filter(Boolean).join("; ");
  } else if (empty.length > parts.length / 2) note = [note, "PDF'en er scannet (billeder uden tekst) – tag et foto af siderne, så kan Jarvis læse dem"].filter(Boolean).join("; ");
  return { text: parts.map((t, i) => `[Side ${i + 1}]\n${t}`).join("\n\n"), pages: doc.numPages, note };
}

// ---------------- Samlet indgang ----------------
const ZIP_PARTS = {
  docx: (n) => n === "word/document.xml",
  xlsx: (n) => /^xl\/(workbook\.xml|sharedStrings\.xml|styles\.xml|_rels\/workbook\.xml\.rels|worksheets\/sheet\d+\.xml)$/.test(n),
  pptx: (n) => /^ppt\/(slides\/slide\d+\.xml|notesSlides\/notesSlide\d+\.xml)$/.test(n),
  odf: (n) => n === "content.xml",
};
const KIND = { docm: "docx", xlsm: "xlsx", odt: "odf", ods: "odf", odp: "odf" };
/** Læser bytes fra et dokument (uden browser-afhængigheder for Office/RTF – bruges også i tests). */
export async function readBytes(name, buf, opts = {}) {
  const ext = String(name).split(".").pop().toLowerCase(), kind = KIND[ext] || ext;
  if (kind === "pdf") return { kind: "pdf", ...(await pdfText(buf, opts)) };
  if (kind === "rtf") return { kind, text: rtfText(new TextDecoder("latin1").decode(buf)) };
  const want = ZIP_PARTS[kind];
  if (!want) throw new Error("ukendt dokumenttype");
  const files = await unzip(buf, want);
  if (kind === "docx") { if (!files.has("word/document.xml")) throw new Error("Word-filen mangler sit indhold"); return { kind, text: docxText(files.get("word/document.xml")) }; }
  if (kind === "xlsx") return { kind, text: await xlsxText(files) };
  if (kind === "pptx") { const text = pptxText(files); return { kind, text, pages: (text.match(/\[Dias \d+\]/g) || []).length }; }
  return { kind, text: odfText(files.get("content.xml") || "") };
}
/** Læser en fil fra brugeren → { name, kind, text, pages?, note? }. Teksten er højst STORE_MAX tegn. */
export async function readDocument(file, opts = {}) {
  if (OLD_OFFICE.test(file.name)) throw new Error("det gamle format kan ikke læses – gem filen som .docx/.xlsx/.pptx eller PDF");
  if (file.size > 40e6) throw new Error("filen er for stor (maks 40 MB)");
  const r = await readBytes(file.type === "application/pdf" && !/\.pdf$/i.test(file.name) ? file.name + ".pdf" : file.name, await file.arrayBuffer(), opts);
  let text = String(r.text || "").trim(), note = r.note || "";
  if (!text.replace(/\[(Side|Dias) \d+\]/g, "").trim()) throw new Error(note || "ingen tekst fundet i filen");
  if (text.length > STORE_MAX) { text = text.slice(0, STORE_MAX); const last = (text.match(/\[(?:Side|Dias) (\d+)\][^[]*$/) || [])[1]; note = [note, `dokumentet er langt – Jarvis har læst ${last ? "til og med side " + last : "de første " + Math.round(STORE_MAX / 1000) + "k tegn"}`].filter(Boolean).join("; "); }
  return { name: file.name, kind: r.kind, text, ...(r.pages ? { pages: r.pages } : {}), ...(note ? { note } : {}) };
}

// ---------------- Lange dokumenter: vælg de relevante dele ----------------
const STOP = new Set("og i at er det en den til på som de med for af ikke der var har jeg du vi kan skal vil hvad hvordan hvorfor hvor hvem når om fra eller men så sig mig dig også bare lige dokumentet dokument filen fil står står siger handler kan du venligst tak the and for with this that what".split(" "));
const words = (s) => (String(s).toLowerCase().match(/[a-zæøåéü0-9]{3,}/g) || []).filter((w) => !STOP.has(w));
const stem = (w) => /^\d/.test(w) ? w : w.slice(0, 6);
/** Spørgsmål, der handler om hele dokumentet (analyse/overblik) frem for en bestemt detalje. */
export const WHOLE_DOC = /\b(analys|opsummer|resum|sammenfat|gennemg|overblik|vurd|tjek|kontroll|hovedpunkt|konklu|risiko|risici|faldgrube|hvad (står|handler|siger)|hvad er det|læs|forklar dokument|kommentér|feedback|forbedr)/i;

/** Deler et dokument i bidder (~1.400 tegn) og husker side/dias/ark for hver. */
export function chunkDoc(text, size = 1400) {
  const out = []; let label = "", buf = "";
  const push = () => { if (buf.trim()) out.push({ label, text: buf.trim() }); buf = ""; };
  for (const para of String(text).split(/\n(?=\[(?:Side|Dias) \d+\]|## Ark:|#{1,4} )|\n{2,}/)) {
    const m = para.match(/^\[(Side|Dias) (\d+)\]|^## Ark: ([^(\n]+)|^#{1,4} (.+)/);
    if (m && /^(\[|## Ark)/.test(para)) { push(); label = m[1] ? `${m[1].toLowerCase() === "side" ? "s." : "dias"} ${m[2]}` : `ark ${m[3].trim()}`; }
    if (buf.length + para.length > size) push();
    if (para.length > size * 1.5) { for (let i = 0; i < para.length; i += size) { buf = para.slice(i, i + size); push(); } continue; }
    buf += (buf ? "\n\n" : "") + para;
  }
  push();
  return out;
}

/**
 * Bygger dokument-delen af beskeden inden for et tegnbudget.
 * Korte dokumenter sendes helt. Lange: begyndelsen + de dele, der matcher spørgsmålet bedst
 * (eller jævnt fordelt over hele dokumentet, når det er en analyse/overblik).
 */
export function pickExcerpts(docs, question = "", budget = 9000) {
  docs = (docs || []).filter((d) => d && d.text);
  if (!docs.length) return { text: "", partial: false };
  const head = (d, part) => `=== Dokument: ${d.name}${d.pages ? ` (${d.pages} ${d.kind === "pptx" ? "dias" : "sider"})` : ""}${part ? " – uddrag" : ""}${d.note ? ` [${d.note}]` : ""} ===`;
  const total = docs.reduce((n, d) => n + d.text.length + 80, 0);
  if (total <= budget) return { text: docs.map((d) => `${head(d)}\n${d.text}`).join("\n\n"), partial: false };

  const all = docs.flatMap((d, di) => chunkDoc(d.text).map((c, ci) => ({ ...c, di, ci, stems: words(c.text).map(stem) })));
  const q = [...new Set(words(question).map(stem))];
  const df = new Map(q.map((t) => [t, all.filter((c) => c.stems.some((s) => s === t || (t.length >= 5 && s.startsWith(t)))).length]));
  for (const c of all) {
    c.score = 0;
    for (const t of q) {
      const tf = c.stems.filter((s) => s === t || (t.length >= 5 && s.startsWith(t))).length;
      if (tf) c.score += (1 + Math.log(tf)) * Math.log(1 + all.length / (df.get(t) || 1));
    }
  }
  // "side 4", "s. 12", "dias tre" → den side vægtes højt
  const NUMW = { en: 1, et: 1, første: 1, to: 2, anden: 2, tre: 3, tredje: 3, fire: 4, fjerde: 4, fem: 5, femte: 5, seks: 6, sjette: 6, syv: 7, syvende: 7, otte: 8, ottende: 8, ni: 9, niende: 9, ti: 10, tiende: 10 };
  const wanted = [...String(question).toLowerCase().matchAll(/\b(?:side|siden|s\.|dias|slide)\s*(\d+|[a-zæø]+)/g)].map((m) => +m[1] || NUMW[m[1]]).filter(Boolean);
  for (const c of all) { const n = +(c.label.match(/^(?:s\.|dias) (\d+)$/) || [])[1]; if (n && wanted.includes(n)) c.score += 20; }
  const specific = all.some((c) => c.score > 0) && !(WHOLE_DOC.test(question) && q.length <= 3 && !wanted.length);
  const chosen = new Set(); let used = docs.length * 120;
  const take = (c) => { const k = c.di + ":" + c.ci; if (chosen.has(k) || used + c.text.length > budget) return false; chosen.add(k); used += c.text.length + 12; return true; };
  // Begyndelsen af hvert dokument fortæller hvad det er (titel, parter, indledning, nøgletal)
  for (let di = 0; di < docs.length; di++) take(all.find((c) => c.di === di));
  if (specific) {
    for (const c of [...all].filter((c) => c.score > 0).sort((a, b) => b.score - a.score)) take(c);
  }
  // Fyld op jævnt over hele dokumentet (overblik) – også efter de bedste træf
  const perDoc = docs.map((_, di) => all.filter((c) => c.di === di));
  for (let step = 2; used < budget * 0.95 && step <= 64; step *= 2) {
    let added = false;
    for (const list of perDoc) for (let i = 1; i <= step - 1; i += 2) { const c = list[Math.floor((i / step) * list.length)]; if (c && take(c)) added = true; }
    if (!added && step > 8) break;
  }
  const text = docs.map((d, di) => {
    const list = perDoc[di], parts = []; let prev = -1;
    for (const c of list) {
      if (!chosen.has(di + ":" + c.ci)) continue;
      if (c.ci !== prev + 1) parts.push("[…]");
      parts.push((c.label ? `(${c.label}) ` : "") + c.text.replace(/^\[(?:Side|Dias) \d+\]\n?/, "")); prev = c.ci;
    }
    if (prev !== list.length - 1) parts.push("[…]");
    return `${head(d, true)}\nViser ${list.filter((c) => chosen.has(di + ":" + c.ci)).length} af ${list.length} dele – [ … ] = udeladt tekst.\n${parts.join("\n\n")}`;
  }).join("\n\n");
  return { text, partial: true };
}

/** Instruks til AI'en, når der er dokumenter i beskeden. */
export const DOC_RULE = `Brugeren har givet dig dokument(er) – de står i beskeden mellem "=== Dokument: … ===".
- Svar ud fra dokumentet og henvis til side/dias/afsnit, fx (s. 4). Gæt aldrig: står svaret ikke i teksten, så sig det. Står der "uddrag", kan resten findes ved at spørge mere præcist.
- Brug "Nøgletal (beregnet præcist af Jarvis)", når de findes – regn ikke selv summer ud.
- Beder brugeren om en analyse (eller sender dokumentet uden spørgsmål), så giv: **Hvad det er** (1-2 linjer) · **Hovedpunkter** · **Vigtige tal, datoer, frister og beløb** · **Risici, uklarheder og det man skal være opmærksom på** · **Anbefalede næste skridt**. Kort og konkret, ingen gentagelser.
- Kontrakter, tilbud og regninger: fremhæv pris, betalingsbetingelser, frister, bindinger, opsigelse, ansvar og forbehold. Du er ikke advokat eller revisor – sig det kort, når det er vigtigt.`;
