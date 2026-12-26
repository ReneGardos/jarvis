// Sikker markdown → HTML. Al tekst escapes først, så modellens output aldrig kan indsætte HTML/script.
// Understøtter: overskrifter, lister (også opgavelister), tabeller, citater, skillelinjer, kodeblokke med sprog,
// farvekodning og kopiér-knap, `kode`, **fed**, *kursiv*, ~~overstreget~~, [links](https://…) og rå https-links.
export function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

// ---------------- Inline ----------------
function inline(s) {
  // Kode-stykker tages ud først, så ** og links inde i `kode` ikke bliver formateret.
  const codes = [];
  s = s.replace(/`([^`]+)`/g, (_, c) => { codes.push(c); return `\u0000${codes.length - 1}\u0000`; });
  s = s
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/__([^_]+)__/g, "<strong>$1</strong>")
    .replace(/(^|[\s(])\*([^*\n]+)\*(?=[\s).,!?:;]|$)/g, "$1<em>$2</em>")
    .replace(/~~([^~]+)~~/g, "<del>$1</del>")
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>')
    .replace(/(^|[\s(])(https?:\/\/[^\s<)]+[^\s<).,!?:;])/g, '$1<a href="$2" target="_blank" rel="noopener noreferrer">$2</a>');
  s = contacts(s);
  return s.replace(/\u0000(\d+)\u0000/g, (_, i) => `<code>${codes[+i]}</code>`);
}
/** Telefonnumre (+45 … eller skrevet i par: 97 12 01 23) og mailadresser bliver til tryk-for-at-ringe/skrive.
 *  Rører ikke tekst inde i links eller tags. */
function contacts(html) {
  return html.split(/(<a [^>]*>[\s\S]*?<\/a>|<[^>]+>)/).map((part, i) => i % 2 ? part : part
    .replace(/(^|[^\w@.+-])([\w.+-]+@[\w-]+(?:\.[\w-]+)+)(?![\w-])/g, (_, a, m) => `${a}<a href="mailto:${m}">${m}</a>`)
    .replace(/(^|[^\d\w+,.-])(?<!\d[ \u00a0])((?:\+45[ \u00a0]?|0045[ \u00a0]?)(?:\d{8}|\d{2}(?:[ \u00a0]\d{2}){3})|\d{2}(?:[ \u00a0]\d{2}){3})(?![\d\u0000]|[ \u00a0]\d|[.,]\d)/g,
      (_, a, n) => `${a}<a class="tel" href="tel:+45${n.replace(/\D/g, "").slice(-8)}">${n}</a>`)
  ).join("");
}
/** "Adresse: Østergade 45, 7430 Ikast" → adressen åbner i Kort. Kun korte linjer med et husnummer og uden link i forvejen. */
function mapLine(line) {
  const m = /^(\s*(?:[-*•]\s+)?(?:\*\*)?Adresse:?(?:\*\*)?:?\s+)([^\[\]()<>|`]{6,90})$/i.exec(line);
  if (!m || !/\d/.test(m[2]) || /https?:/i.test(m[2])) return line;
  const adr = m[2].trim().replace(/[.;]$/, ""), plain = adr.replace(/&amp;/g, "&").replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/\*/g, "");
  return `${m[1]}[${adr}](https://maps.apple.com/?q=${encodeURIComponent(plain).replace(/[()']/g, (c) => "%" + c.charCodeAt(0).toString(16))})`;
}

// ---------------- Kodeblokke med farver ----------------
const KW = {
  js: "const let var function return if else for while do switch case break continue new class extends import export from default async await try catch finally throw typeof instanceof in of null undefined true false this yield",
  py: "def return if elif else for while in not and or import from as class try except finally raise with lambda None True False self pass break continue yield async await global",
  sql: "select from where and or insert into values update set delete create table index join left right inner on group by order limit as null not primary key references",
  sh: "if then else fi for do done case esac function export echo cd sudo npm git",
};
const LANG = { javascript: "js", ts: "js", typescript: "js", jsx: "js", tsx: "js", json: "js", mjs: "js", python: "py", py: "py", sql: "sql", bash: "sh", sh: "sh", shell: "sh", zsh: "sh", css: "css", html: "html", xml: "html", svg: "html" };
const LABEL = { js: "JavaScript", ts: "TypeScript", tsx: "TSX", jsx: "JSX", json: "JSON", py: "Python", python: "Python", html: "HTML", css: "CSS", sql: "SQL", sh: "Shell", bash: "Bash", javascript: "JavaScript", typescript: "TypeScript", svg: "SVG", xml: "XML", yaml: "YAML", yml: "YAML", md: "Markdown", markdown: "Markdown" };

export function highlight(code, lang = "") {
  const kind = LANG[lang.toLowerCase()] || lang.toLowerCase();
  if (kind === "html") {
    return esc(code)
      .replace(/(&lt;!--[\s\S]*?--&gt;)/g, '<span class="hl-c">$1</span>')
      .replace(/(&lt;\/?)([a-zA-Z][\w-]*)/g, '$1<span class="hl-k">$2</span>')
      .replace(/([\w-]+)=(&quot;.*?&quot;)/g, '<span class="hl-a">$1</span>=<span class="hl-s">$2</span>');
  }
  if (kind === "css") {
    return esc(code)
      .replace(/(\/\*[\s\S]*?\*\/)/g, '<span class="hl-c">$1</span>')
      .replace(/([\w-]+)(\s*:)(?=[^;{}]*;)/g, '<span class="hl-a">$1</span>$2')
      .replace(/(#[0-9a-fA-F]{3,8}\b|\b\d+(\.\d+)?(px|rem|em|%|vh|vw|s|ms)?\b)/g, '<span class="hl-n">$1</span>');
  }
  const words = KW[kind];
  if (!words) return esc(code);
  const kw = new Set(words.split(" "));
  const comment = kind === "py" || kind === "sh" ? "#[^\\n]*" : kind === "sql" ? "--[^\\n]*" : "\\/\\/[^\\n]*|\\/\\*[\\s\\S]*?\\*\\/";
  const re = new RegExp(`(${comment})|("(?:\\\\.|[^"\\\\])*"|'(?:\\\\.|[^'\\\\])*'|\`(?:\\\\.|[^\`\\\\])*\`)|(\\b\\d+(?:\\.\\d+)?\\b)|([A-Za-z_$][\\w$]*)`, "g");
  let out = "", last = 0, m;
  while ((m = re.exec(code))) {
    out += esc(code.slice(last, m.index)); last = re.lastIndex;
    const [t] = m;
    if (m[1]) out += `<span class="hl-c">${esc(t)}</span>`;
    else if (m[2]) out += `<span class="hl-s">${esc(t)}</span>`;
    else if (m[3]) out += `<span class="hl-n">${esc(t)}</span>`;
    else if (kw.has(kind === "sql" ? t.toLowerCase() : t)) out += `<span class="hl-k">${esc(t)}</span>`;
    else if (code[re.lastIndex] === "(") out += `<span class="hl-f">${esc(t)}</span>`;
    else out += esc(t);
  }
  return out + esc(code.slice(last));
}

function codeBlock(lang, body, open) {
  const label = LABEL[lang.toLowerCase()] || lang || "Kode";
  return `<div class="codeblock${open ? " streaming" : ""}"><div class="cb-head"><span>${esc(label)}</span>` +
    `<button type="button" class="cb-copy" data-copycode aria-label="Kopiér kode">Kopiér</button></div>` +
    `<pre><code>${highlight(body.replace(/\n$/, ""), lang)}</code></pre></div>`;
}

// ---------------- Tabeller ----------------
const cells = (line) => line.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
function table(rows) {
  const [head, , ...body] = rows;
  const align = cells(rows[1]).map((c) => (/^:-+:$/.test(c) ? "center" : /-+:$/.test(c) ? "right" : ""));
  const td = (tag, c, i) => `<${tag}${align[i] ? ` style="text-align:${align[i]}"` : ""}>${inline(c)}</${tag}>`;
  return `<div class="tablewrap"><table><thead><tr>${cells(head).map((c, i) => td("th", c, i)).join("")}</tr></thead>` +
    `<tbody>${body.map((r) => `<tr>${cells(r).map((c, i) => td("td", c, i)).join("")}</tr>`).join("")}</tbody></table></div>`;
}

// ---------------- Blokke ----------------
function blocks(text) {
  const lines = esc(text).replace(/\]\s*\n\s*\((https?:\/\/[^\s)]+)\)/g, "]($1)").split("\n").map(mapLine);
  let html = "", quote = [];
  // Lister kan ligge inde i hinanden: indrykning bestemmer niveauet. stack = åbne lister, yderst først.
  const stack = [], tagOf = (k) => (k === "ol" ? "ol" : "ul");
  const close = (to = 0) => { while (stack.length > to) html += `</li></${tagOf(stack.pop().kind)}>`; };
  const item = (kind, indent, open, body) => {
    while (stack.length && stack.at(-1).indent > indent + 1) html += `</li></${tagOf(stack.pop().kind)}>`;
    const top = stack.at(-1);
    if (top && Math.abs(top.indent - indent) <= 1) {
      if (top.kind === kind) html += "</li>";
      else { html += `</li></${tagOf(stack.pop().kind)}>${open}`; stack.push({ kind, indent }); }
    } else { html += open; stack.push({ kind, indent }); }
    html += `<li>${body}`;
  };
  const indentOf = (line) => line.match(/^\s*/)[0].replace(/\t/g, "    ").length;
  const flushQuote = () => { if (quote.length) { html += `<blockquote>${quote.map((q) => `<p>${inline(q)}</p>`).join("")}</blockquote>`; quote = []; } };
  for (let k = 0; k < lines.length; k++) {
    const line = lines[k];
    let m;
    if ((m = line.match(/^\s*&gt;\s?(.*)/))) { close(); quote.push(m[1]); continue; }
    flushQuote();
    const t = line.trim();
    // Tabel: en |…|-linje efterfulgt af en skillelinje |---|---|
    if (/^\|.*\|$/.test(t) && /^\|[\s:|-]+\|$/.test((lines[k + 1] || "").trim()) && /-/.test(lines[k + 1])) {
      close();
      const rows = [line, lines[k + 1]]; k += 2;
      while (k < lines.length && /^\|.*\|$/.test(lines[k].trim())) rows.push(lines[k++]);
      k--; html += table(rows); continue;
    }
    if ((m = line.match(/^(#{1,4})\s+(.*)/))) { close(); html += `<h${m[1].length + 2}>${inline(m[2])}</h${m[1].length + 2}>`; }
    else if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) { close(); html += "<hr>"; }
    else if ((m = line.match(/^\s*[-*•]\s+\[( |x|X)\]\s+(.*)/))) item("tasks", indentOf(line), '<ul class="tasks">', `<span class="tick${m[1] === " " ? "" : " on"}"></span>${inline(m[2])}`);
    else if ((m = line.match(/^\s*[-*•]\s+(.*)/))) item("ul", indentOf(line), "<ul>", inline(m[1]));
    else if ((m = line.match(/^\s*(\d+)[.)]\s+(.*)/))) item("ol", indentOf(line), `<ol${m[1] !== "1" ? ` start="${+m[1]}"` : ""}>`, inline(m[2]));
    else if (/^\|.*\|$/.test(t)) { close(); if (!/^\|[\s:|-]+\|$/.test(t)) html += "<div class='tr'>" + cells(line).map((c) => `<span>${inline(c)}</span>`).join("") + "</div>"; }
    else if (t === "") {
      // En tom linje midt i en liste afslutter den ikke, hvis listen fortsætter lige efter
      let n = k + 1; while (n < lines.length && lines[n].trim() === "") n++;
      if (!(stack.length && n < lines.length && /^\s*(?:[-*•]|\d+[.)])\s+/.test(lines[n]) && !/^\s*([-*_])(\s*\1){2,}\s*$/.test(lines[n]))) close();
    }
    else if (stack.length && /^\s{2,}\S/.test(line)) html += `<br>${inline(t)}`;   // indrykket fortsættelse hører til punktet
    else { close(); html += `<p>${inline(line)}</p>`; }
  }
  close(); flushQuote();
  return html;
}

/** Fjerner modellens interne kildemærker (【6†L8-L15】, 【4†kilde】, [2†L1-L4]) og rydder op i mellemrum. Ren funktion. */
export function cleanCites(src) {
  return String(src || "")
    .replace(/[ \t]*【[^【】\n]{0,80}】/g, "")
    .replace(/[ \t]*\[\d+†[^\]\n]{0,60}\]/g, "")
    .replace(/[ \t]+([.,;:!?])/g, "$1")
    .replace(/[ \t]+$/gm, "");
}
/** Domænet uden www – til kildekort. Ren funktion. */
export function hostOf(url) {
  try { return new URL(String(url)).hostname.replace(/^www\./, ""); } catch { return ""; }
}

export function md(src) {
  const s = cleanCites(src);
  const re = /```([\w+#.-]*)[^\n]*\n?([\s\S]*?)(```|$)/g;
  let html = "", last = 0, m;
  while ((m = re.exec(s))) {
    if (m.index === re.lastIndex) { re.lastIndex++; continue; }
    html += blocks(s.slice(last, m.index));
    html += codeBlock(m[1], m[2], m[3] !== "```");   // åben blok = svaret streamer stadig
    last = re.lastIndex;
  }
  return html + blocks(s.slice(last));
}

// ---------------- Til live-visning af svar ----------------
/** Under streaming: vis ikke en tabel, før dens skillelinje (|---|) er kommet, og ikke en halv tabelrække. */
export function hidePartialTable(t) {
  const lines = String(t || "").split("\n");
  if (lines.length && /^\s*\|/.test(lines.at(-1)) && !/\|\s*$/.test(lines.at(-1))) lines.pop();   // halv række
  let k = lines.length;
  while (k > 0 && /^\s*\|.*\|\s*$/.test(lines[k - 1])) k--;
  const block = lines.slice(k);
  if (block.length && !block.some((l) => /^\s*\|[\s:|-]+\|\s*$/.test(l) && /-/.test(l))) lines.length = k;   // kun overskrift endnu
  return lines.join("\n");
}
/** Hvor meget af svaret der vises nu. Tidsbaseret (samme tempo på 60 og 120 Hz-skærme): ca. 55 tegn/s
 *  – et roligt læsetempo – og kun hurtigere, når der er meget at indhente (højst ~8 sek. bagud). Slutter ved et helt ord. */
export function nextReveal(shown, full, dtMs = 16.7, carry = { v: 0 }) {
  if (shown >= full.length) return full.length;
  const backlog = full.length - shown;
  const rate = Math.max(55, backlog / 8);                  // tegn pr. sekund
  carry.v += rate * Math.min(dtMs, 100) / 1000;
  if (carry.v < 1) return shown;
  let n = Math.min(full.length, shown + Math.floor(carry.v));
  carry.v -= Math.floor(carry.v);
  const sp = full.slice(n).search(/\s/);                   // vis hele ord
  if (sp > 0 && sp < 20) { n += sp; carry.v -= sp; }       // ordet "lånes" af de næste billeder, så tempoet holdes
  return Math.min(full.length, n);
}

/** Overskrift mellem dage i en samtale: "I dag", "I går", ellers "tirsdag 23. december" (med år, hvis det ikke er i år). Ren funktion. */
export function dayLabel(ts, now = Date.now()) {
  const d = new Date(ts), n = new Date(now), day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(n) - day(d)) / 864e5);
  if (diff === 0) return "I dag"; if (diff === 1) return "I går";
  return d.toLocaleDateString("da-DK", { weekday: "long", day: "numeric", month: "long", ...(d.getFullYear() !== n.getFullYear() ? { year: "numeric" } : {}) });
}
/** Hvor skal der stå en dag-overskrift? → Map(indeks → tekst). Kun når samtalen strækker sig over flere dage
 *  eller ikke er fra i dag – en frisk samtale får ingen. Ren funktion. */
export function daySeps(messages = [], now = Date.now()) {
  const out = new Map(), key = (ts) => new Date(ts).toDateString(); let prev = null;
  messages.forEach((m, i) => { if (!m?.ts) return; const k = key(m.ts); if (k !== prev) out.set(i, dayLabel(m.ts, now)); prev = k; });
  if (out.size === 1 && [...out.values()][0] === "I dag") out.clear();
  return out;
}
