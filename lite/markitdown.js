// MarkItDown til browseren – JavaScript-port af idéen i microsoft/markitdown (Python):
// læg et dokument i chatten, og Jarvis får det som Markdown, den kan læse og handle på.
// Understøtter .docx, .xlsx, .pptx, .csv/.tsv, .html, .json og ren tekst. PDF håndteres af pdf.js (sendes ind som pdf-hook).
// Ingen biblioteker: Office-filer er zip + XML, og zip pakkes ud med browserens egen DecompressionStream.

const MAX_OUT = 60_000;

/** Pakker en zip ud (kun de filer filter() vælger). Returnerer { sti: Uint8Array }. */
export async function unzip(buf, filter = () => true) {
  const u8 = new Uint8Array(buf), dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  let eocd = -1;
  for (let i = u8.length - 22; i >= Math.max(0, u8.length - 66000); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error("filen er ikke et gyldigt Office-dokument (zip)");
  const count = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const out = {}, dec = new TextDecoder();
  for (let n = 0; n < count && p + 46 <= u8.length; n++) {
    if (dv.getUint32(p, true) !== 0x02014b50) break;
    const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true);
    const nlen = dv.getUint16(p + 28, true), elen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true);
    const local = dv.getUint32(p + 42, true);
    const name = dec.decode(u8.subarray(p + 46, p + 46 + nlen));
    p += 46 + nlen + elen + clen;
    if (!filter(name)) continue;
    const start = local + 30 + dv.getUint16(local + 26, true) + dv.getUint16(local + 28, true);
    const data = u8.subarray(start, start + csize);
    if (method === 0) out[name] = data;
    else if (method === 8) out[name] = new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).arrayBuffer());
  }
  return out;
}

const txt = (u8) => new TextDecoder().decode(u8);
const ent = (s) => String(s).replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'")
  .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d)).replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&amp;/g, "&");
const cell = (s) => String(s ?? "").replace(/\|/g, "\\|").replace(/\s*\n\s*/g, " ").trim();

/** Markdown-tabel fra rækker (første række = overskrift). */
export function mdTable(rows) {
  rows = rows.filter((r) => r.some((c) => String(c ?? "").trim()));
  if (!rows.length) return "";
  const w = Math.max(...rows.map((r) => r.length));
  const norm = rows.map((r) => Array.from({ length: w }, (_, i) => cell(r[i])));
  return [`| ${norm[0].join(" | ")} |`, `| ${norm[0].map(() => "---").join(" | ")} |`, ...norm.slice(1).map((r) => `| ${r.join(" | ")} |`)].join("\n");
}

/** CSV/TSV → rækker (håndterer citationstegn og ; som dansk Excel bruger). */
export function parseCSV(s) {
  s = String(s).replace(/^﻿/, "");
  const first = s.split("\n")[0] || "";
  const sep = first.includes("\t") ? "\t" : (first.split(";").length > first.split(",").length ? ";" : ",");
  const rows = []; let row = [], f = "", q = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (q) { if (ch === '"' && s[i + 1] === '"') { f += '"'; i++; } else if (ch === '"') q = false; else f += ch; }
    else if (ch === '"') q = true;
    else if (ch === sep) { row.push(f); f = ""; }
    else if (ch === "\n" || ch === "\r") { if (ch === "\r" && s[i + 1] === "\n") i++; row.push(f); rows.push(row); row = []; f = ""; }
    else f += ch;
  }
  if (f || row.length) { row.push(f); rows.push(row); }
  return rows;
}

/** Word (.docx): overskrifter, lister, fed/kursiv og tabeller. */
export function docxToMd(xml) {
  const body = xml.match(/<w:body>([\s\S]*)<\/w:body>/)?.[1] || xml;
  const para = (p) => {
    const style = p.match(/<w:pStyle w:val="([^"]+)"/)?.[1] || "";
    let t = "";
    for (const r of p.match(/<w:r[ >][\s\S]*?<\/w:r>|<w:hyperlink[\s\S]*?<\/w:hyperlink>/g) || []) {
      if (r.startsWith("<w:hyperlink")) { t += para(r).text; continue; }
      let s = (r.match(/<w:t[^>]*>([\s\S]*?)<\/w:t>/g) || []).map((x) => ent(x.replace(/<[^>]+>/g, ""))).join("");
      if (/<w:tab\/>/.test(r)) s = "\t" + s;
      if (/<w:br\/>/.test(r)) s += "\n";
      if (s.trim() && /<w:b\/>|<w:b w:val="(1|true)"/.test(r)) s = `**${s.trim()}** `;
      else if (s.trim() && /<w:i\/>/.test(r)) s = `*${s.trim()}* `;
      t += s;
    }
    return { style, text: t.replace(/\*\* +/g, "** ").replace(/ {2,}/g, " ").trim(), list: /<w:numPr>/.test(p) };
  };
  const out = [];
  for (const blk of body.match(/<w:tbl>[\s\S]*?<\/w:tbl>|<w:p[ >][\s\S]*?<\/w:p>|<w:p\/>/g) || []) {
    if (blk.startsWith("<w:tbl>")) {
      const rows = (blk.match(/<w:tr[ >][\s\S]*?<\/w:tr>/g) || []).map((tr) => (tr.match(/<w:tc>[\s\S]*?<\/w:tc>/g) || [])
        .map((tc) => (tc.match(/<w:p[ >][\s\S]*?<\/w:p>/g) || []).map((p) => para(p).text).join(" ")));
      out.push(mdTable(rows)); continue;
    }
    const p = para(blk);
    if (!p.text) continue;
    const h = p.style.match(/^(?:Heading|Overskrift)(\d)$/i)?.[1] || (/^Title$/i.test(p.style) ? 1 : 0);
    out.push(h ? `${"#".repeat(+h)} ${p.text.replace(/\*\*/g, "")}` : p.list ? `- ${p.text}` : p.text);
  }
  return out.join("\n\n").replace(/(\n\n- [^\n]+)(?=\n\n- )/g, "$1\n").replace(/\n{3,}/g, "\n\n");
}

/** Excel (.xlsx): hvert ark som en Markdown-tabel. */
export function xlsxToMd(files) {
  const shared = (txt(files["xl/sharedStrings.xml"] || new Uint8Array()).match(/<si>[\s\S]*?<\/si>/g) || [])
    .map((si) => ent((si.match(/<t[^>]*>([\s\S]*?)<\/t>/g) || []).map((t) => t.replace(/<[^>]+>/g, "")).join("")));
  const wb = txt(files["xl/workbook.xml"] || new Uint8Array());
  const names = [...wb.matchAll(/<sheet [^>]*name="([^"]+)"/g)].map((m) => ent(m[1]));
  const sheets = Object.keys(files).filter((k) => /^xl\/worksheets\/sheet\d+\.xml$/.test(k)).sort((a, b) => +a.match(/(\d+)\.xml/)[1] - +b.match(/(\d+)\.xml/)[1]);
  const col = (ref) => [...ref.replace(/\d+/g, "")].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;
  return sheets.map((k, i) => {
    const rows = [];
    for (const r of txt(files[k]).match(/<row[ >][\s\S]*?<\/row>/g) || []) {
      const row = [];
      for (const c of r.match(/<c [^>]*\/>|<c [^>]*>[\s\S]*?<\/c>/g) || []) {
        const ref = c.match(/ r="([A-Z]+\d+)"/)?.[1], type = c.match(/ t="(\w+)"/)?.[1];
        let v = c.match(/<v>([\s\S]*?)<\/v>/)?.[1] ?? c.match(/<t[^>]*>([\s\S]*?)<\/t>/)?.[1] ?? "";
        if (type === "s") v = shared[+v] ?? ""; else v = ent(v);
        row[ref ? col(ref) : row.length] = v;
      }
      rows.push(Array.from(row, (x) => x ?? ""));
    }
    return `## ${names[i] || "Ark " + (i + 1)}\n\n${mdTable(rows.slice(0, 500))}`;
  }).join("\n\n");
}

/** PowerPoint (.pptx): tekst pr. dias. */
export function pptxToMd(files) {
  const slides = Object.keys(files).filter((k) => /^ppt\/slides\/slide\d+\.xml$/.test(k)).sort((a, b) => +a.match(/(\d+)\.xml/)[1] - +b.match(/(\d+)\.xml/)[1]);
  return slides.map((k, i) => {
    const paras = (txt(files[k]).match(/<a:p>[\s\S]*?<\/a:p>/g) || []).map((p) => ent((p.match(/<a:t>([\s\S]*?)<\/a:t>/g) || []).map((t) => t.replace(/<[^>]+>/g, "")).join(""))).filter((s) => s.trim());
    return `## Dias ${i + 1}${paras[0] ? ": " + paras[0] : ""}\n\n${paras.slice(1).map((p) => "- " + p).join("\n")}`;
  }).join("\n\n");
}

/** HTML → Markdown (overskrifter, links, lister, tabeller; scripts og styles fjernes). */
export function htmlToMd(html) {
  let s = String(html).replace(/<(script|style|noscript|svg|head)[\s\S]*?<\/\1>/gi, "");
  s = s.replace(/<table[\s\S]*?<\/table>/gi, (t) => "\n\n" + mdTable((t.match(/<tr[\s\S]*?<\/tr>/gi) || []).map((tr) => (tr.match(/<t[hd][^>]*>[\s\S]*?<\/t[hd]>/gi) || []).map((c) => ent(c.replace(/<[^>]+>/g, " ")).trim()))) + "\n\n");
  s = s.replace(/<h([1-6])[^>]*>([\s\S]*?)<\/h\1>/gi, (_, n, t) => `\n\n${"#".repeat(+n)} ${t.replace(/<[^>]+>/g, "").trim()}\n\n`)
    .replace(/<a [^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi, (_, h, t) => `[${t.replace(/<[^>]+>/g, "").trim()}](${h})`)
    .replace(/<(b|strong)>([\s\S]*?)<\/\1>/gi, "**$2**").replace(/<(i|em)>([\s\S]*?)<\/\1>/gi, "*$2*")
    .replace(/<li[^>]*>/gi, "\n- ").replace(/<br\s*\/?>/gi, "\n").replace(/<\/(p|div|section|article|ul|ol)>/gi, "\n\n")
    .replace(/<[^>]+>/g, "");
  return ent(s).replace(/[ \t]+/g, " ").replace(/\n[ \t]+/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

/** Konverterer en fil til Markdown. file: { name, type?, arrayBuffer(), text() }. opts.pdf: async (file) => tekst. */
export async function convert(file, { pdf } = {}) {
  const name = String(file.name || ""), ext = (name.match(/\.(\w+)$/)?.[1] || "").toLowerCase();
  let md;
  if (ext === "docx") { const f = await unzip(await file.arrayBuffer(), (n) => n === "word/document.xml"); md = docxToMd(txt(f["word/document.xml"] || new Uint8Array())); }
  else if (ext === "xlsx") md = xlsxToMd(await unzip(await file.arrayBuffer(), (n) => /^xl\/(sharedStrings|workbook)\.xml$|^xl\/worksheets\/sheet\d+\.xml$/.test(n)));
  else if (ext === "pptx") md = pptxToMd(await unzip(await file.arrayBuffer(), (n) => /^ppt\/slides\/slide\d+\.xml$/.test(n)));
  else if (ext === "csv" || ext === "tsv") md = mdTable(parseCSV(await file.text()).slice(0, 500));
  else if (ext === "html" || ext === "htm") md = htmlToMd(await file.text());
  else if (ext === "json") { const t = await file.text(); try { md = "```json\n" + JSON.stringify(JSON.parse(t), null, 2) + "\n```"; } catch { md = t; } }
  else if (ext === "pdf" || file.type === "application/pdf") { if (!pdf) throw new Error("PDF kræver pdf-læseren"); md = await pdf(file); }
  else if (/^text\//.test(file.type || "") || ["txt", "md", "xml", "log", "ics", "vcf"].includes(ext)) md = await file.text();
  else throw new Error(`${name}: filtypen kan ikke læses endnu`);
  md = String(md || "").trim();
  if (!md) throw new Error(`${name}: fandt ingen tekst`);
  return md.length > MAX_OUT ? md.slice(0, MAX_OUT) + "\n\n…(afkortet)" : md;
}

export const ACCEPT = ".docx,.xlsx,.pptx,.csv,.tsv,.html,.htm,.json,.txt,.md,.pdf,.ics,.vcf";
export const isDocument = (name) => /\.(docx|xlsx|pptx|csv|tsv|html?|json|txt|md|pdf|ics|vcf|xml|log)$/i.test(String(name || ""));
