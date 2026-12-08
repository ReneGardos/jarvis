// Webstudie – kode-editor: <textarea> oven på farvekodet kode (<pre>), linjenumre, Tab/Shift+Tab, auto-indrykning,
// Cmd/Ctrl+S = gem, Cmd/Ctrl+F = søg. Ingen afhængigheder → virker offline og på iPhone.
// `highlight` er en ren funktion (tests/web-editor.test.js).
const ESC = { "&": "&amp;", "<": "&lt;", ">": "&gt;" };
const e = (s) => String(s).replace(/[&<>]/g, (c) => ESC[c]);
const span = (cls, s) => `<span class="tk-${cls}">${e(s)}</span>`;

const JS_KW = new Set("break case catch class const continue debugger default delete do else export extends finally for from function if import in instanceof let new of return static super switch this throw try typeof var void while with yield async await true false null undefined".split(" "));

function hlJs(src) {
  const rx = /(\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$))|(`(?:\\[\s\S]|\$\{[^}]*\}|[^`\\])*`?|"(?:\\.|[^"\\\n])*"?|'(?:\\.|[^'\\\n])*'?)|(\b\d[\d_]*(?:\.\d+)?(?:e[+-]?\d+)?\b|\b0x[\da-f]+\b)|(<\/?[A-Z][\w.]*|<\/?[a-z][\w-]*(?=[\s>/]))|([A-Za-z_$][\w$]*)(?=\s*\()|([A-Za-z_$][\w$]*)/gi;
  let out = "", last = 0, m;
  while ((m = rx.exec(src))) {
    out += e(src.slice(last, m.index));
    if (m[1]) out += span("com", m[1]);
    else if (m[2]) out += span("str", m[2]);
    else if (m[3]) out += span("num", m[3]);
    else if (m[4]) out += span("tag", m[4]);
    else if (m[5]) out += JS_KW.has(m[5]) ? span("kw", m[5]) : span("fn", m[5]);
    else if (m[6]) out += JS_KW.has(m[6]) ? span("kw", m[6]) : e(m[6]);
    last = rx.lastIndex;
  }
  return out + e(src.slice(last));
}

function hlCss(src) {
  const rx = /(\/\*[\s\S]*?(?:\*\/|$))|("(?:\\.|[^"\\\n])*"?|'(?:\\.|[^'\\\n])*'?)|(@[\w-]+)|(#[\da-f]{3,8}\b|-?\b\d+(?:\.\d+)?(?:px|rem|em|vh|vw|%|s|ms|deg|fr|ch)?\b)|([\w-]+)(?=\s*:[^{};]*[;}\n])|([^{};\s][^{};]*?)(?=\s*\{)/gi;
  let out = "", last = 0, m;
  while ((m = rx.exec(src))) {
    out += e(src.slice(last, m.index));
    if (m[1]) out += span("com", m[1]);
    else if (m[2]) out += span("str", m[2]);
    else if (m[3]) out += span("kw", m[3]);
    else if (m[4]) out += span("num", m[4]);
    else if (m[5]) out += span("attr", m[5]);
    else if (m[6]) out += span("tag", m[6]);
    last = rx.lastIndex;
  }
  return out + e(src.slice(last));
}

function hlHtml(src) {
  const rx = /(<!--[\s\S]*?(?:-->|$))|(<(script|style)\b[^>]*>)([\s\S]*?)(<\/\3>|$)|(<\/?[\w-]+)((?:\s+[\w:@.-]+(?:\s*=\s*(?:"[^"]*"?|'[^']*'?|[^\s>]+))?)*)\s*(\/?>)?|(<!doctype[^>]*>)/gi;
  let out = "", last = 0, m;
  const attrs = (s) => s.replace(/([\w:@.-]+)(\s*=\s*)?("[^"]*"?|'[^']*'?|[^\s>]+)?/g, (a, n, eq, v) => span("attr", n) + (eq ? e(eq) : "") + (v ? span("str", v) : ""));
  const tag = (s) => { const t = s.match(/^(<\/?[\w-]+)([\s\S]*?)(\/?>)?$/); return t ? span("tag", t[1]) + attrs(t[2] || "") + (t[3] ? span("tag", t[3]) : "") : e(s); };
  while ((m = rx.exec(src))) {
    out += e(src.slice(last, m.index));
    if (m[1]) out += span("com", m[1]);
    else if (m[2]) out += tag(m[2]) + (m[3].toLowerCase() === "style" ? hlCss(m[4]) : hlJs(m[4])) + (m[5] ? span("tag", m[5]) : "");
    else if (m[6]) out += span("tag", m[6]) + attrs(m[7] || "") + (m[8] ? span("tag", m[8]) : "");
    else if (m[9]) out += span("kw", m[9]);
    last = rx.lastIndex;
  }
  return out + e(src.slice(last));
}

function hlJson(src) {
  return e(src).replace(/(&quot;|")((?:\\.|[^"\\])*)"(\s*:)?|\b(true|false|null)\b|(-?\b\d+(?:\.\d+)?\b)/g, (a, q, s, colon, kw, n) =>
    kw ? `<span class="tk-kw">${kw}</span>` : n ? `<span class="tk-num">${n}</span>` : `<span class="tk-${colon ? "attr" : "str"}">"${s}"</span>${colon || ""}`);
}

/** Farvekodet HTML for koden (sproget fra filendelsen). Ren funktion. */
export function highlight(code, lang) {
  const s = String(code ?? "");
  if (s.length > 250_000) return e(s);
  switch (lang) {
    case "html": case "xml": return hlHtml(s);
    case "css": return hlCss(s);
    case "javascript": case "jsx": case "typescript": case "tsx": return hlJs(s);
    case "json": return hlJson(s);
    default: return e(s);
  }
}

/** Indrykning for næste linje efter Enter (behold + ekstra efter { [ ( eller åbent tag). Ren funktion. */
export function nextIndent(lineBefore) {
  const base = (lineBefore.match(/^[ \t]*/) || [""])[0];
  return /[{[(]\s*$|<(?!\/)(?!.*\/>)[\w-][^>]*>\s*$/.test(lineBefore) && !/<(br|img|input|meta|link|hr|area|source)\b/i.test(lineBefore) ? base + "  " : base;
}

/** Monterer editoren. Returnerer { setValue, getValue, focus, setLang, goToLine }. */
export function mountEditor(host, { value = "", lang = "text", onChange, onSave, readOnly = false } = {}) {
  host.classList.add("wed");
  host.innerHTML = `<div class="wed-gutter" aria-hidden="true"></div><div class="wed-main"><pre class="wed-hl" aria-hidden="true"><code></code></pre>
    <textarea class="wed-ta" spellcheck="false" autocapitalize="off" autocomplete="off" autocorrect="off" wrap="off" aria-label="Kode"${readOnly ? " readonly" : ""}></textarea></div>`;
  const ta = host.querySelector(".wed-ta"), code = host.querySelector(".wed-hl code"), pre = host.querySelector(".wed-hl"), gut = host.querySelector(".wed-gutter");
  let cur = lang, raf = 0;
  const paint = () => {
    raf = 0;
    code.innerHTML = highlight(ta.value, cur) + "\n";
    const n = ta.value.split("\n").length;
    if (gut.childElementCount !== n) gut.innerHTML = Array.from({ length: n }, (_, i) => `<span>${i + 1}</span>`).join("");
  };
  const schedule = () => { if (!raf) raf = requestAnimationFrame(paint); };
  const sync = () => { pre.scrollTop = ta.scrollTop; pre.scrollLeft = ta.scrollLeft; gut.scrollTop = ta.scrollTop; };
  ta.value = value; paint();
  ta.addEventListener("input", () => { schedule(); onChange?.(ta.value); });
  ta.addEventListener("scroll", sync);
  ta.addEventListener("keydown", (ev) => {
    const { selectionStart: s, selectionEnd: en, value: v } = ta;
    if ((ev.metaKey || ev.ctrlKey) && ev.key.toLowerCase() === "s") { ev.preventDefault(); onSave?.(); return; }
    if (readOnly) return;
    if (ev.key === "Tab") {
      ev.preventDefault();
      const ls = v.lastIndexOf("\n", s - 1) + 1;
      if (s === en && !ev.shiftKey) { ta.setRangeText("  ", s, en, "end"); }
      else {
        const block = v.slice(ls, en);
        const next = ev.shiftKey ? block.replace(/^ {1,2}/gm, "") : block.replace(/^/gm, "  ");
        ta.setRangeText(next, ls, en, "select");
      }
      ta.dispatchEvent(new Event("input"));
    } else if (ev.key === "Enter" && !ev.isComposing) {
      ev.preventDefault();
      const ls = v.lastIndexOf("\n", s - 1) + 1;
      const ind = nextIndent(v.slice(ls, s));
      const closing = /^\s*[}\])]/.test(v.slice(en)) || /^<\//.test(v.slice(en));
      const extra = closing && ind.length > (v.slice(ls, s).match(/^[ \t]*/) || [""])[0].length ? "\n" + ind.slice(2) : "";
      ta.setRangeText("\n" + ind + extra, s, en, "end");
      if (extra) ta.selectionStart = ta.selectionEnd = s + 1 + ind.length;
      ta.dispatchEvent(new Event("input"));
    }
  });
  return {
    el: ta,
    getValue: () => ta.value,
    setValue: (v, { keepScroll = true } = {}) => {
      if (ta.value === v) return;
      const top = ta.scrollTop; ta.value = v; paint(); if (keepScroll) { ta.scrollTop = top; sync(); }
    },
    setLang: (l) => { cur = l; paint(); },
    focus: () => ta.focus({ preventScroll: true }),
    scrollToEnd: () => { ta.scrollTop = ta.scrollHeight; sync(); },
    goToLine: (n) => {
      const lines = ta.value.split("\n"); let pos = 0;
      for (let i = 0; i < Math.min(n - 1, lines.length); i++) pos += lines[i].length + 1;
      ta.focus(); ta.setSelectionRange(pos, pos); ta.scrollTop = Math.max(0, (n - 5) * 19.5); sync();
    },
  };
}
