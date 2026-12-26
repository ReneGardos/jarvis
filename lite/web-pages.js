// Webstudie – sider, søgning, forskelle og eget domæne (rene funktioner; tests/web-pro.test.js).
import { elementAt, escHtml, tags, unescHtml } from "./web-edit.js";
import { slug } from "./web-core.js";

const isPage = (p) => /\.html?$/i.test(p);
const LIB = new Set(["fx.css", "fx.js", "form.js"]);
const first = (html, name) => { const t = tags(html).find((x) => x.name === name && !x.close); return t ? elementAt(html, t.start) : null; };

export function pageInfo(html) {
  const title = unescHtml((String(html).match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || "").trim();
  const m = (String(html).match(/<meta\b[^>]*name=["']description["'][^>]*>/i) || [""])[0];
  return { title, desc: unescHtml((m.match(/content="([^"]*)"/i) || m.match(/content='([^']*)'/i) || [])[1] || "") };
}
/** Titel og beskrivelse (Google) – og de samme tekster, når siden deles. */
export function setPageInfo(html, { title, desc }) {
  let h = String(html); const q = (s) => escHtml(s).replace(/"/g, "&quot;");
  const head = (x) => { h = /<\/head>/i.test(h) ? h.replace(/<\/head>/i, () => `  ${x}\n</head>`) : h; };
  const meta = (attr, name, value) => {
    const rx = new RegExp(`<meta\\b[^>]*${attr}=["']${name}["'][^>]*>`, "i"), tag = `<meta ${attr}="${name}" content="${q(value)}">`;
    if (rx.test(h)) h = h.replace(rx, () => tag); else head(tag);
  };
  if (title != null) { if (/<title[^>]*>[\s\S]*?<\/title>/i.test(h)) h = h.replace(/<title[^>]*>[\s\S]*?<\/title>/i, () => `<title>${escHtml(title)}</title>`); else head(`<title>${escHtml(title)}</title>`); meta("property", "og:title", title); }
  if (desc != null) { meta("name", "description", desc); meta("property", "og:description", desc); }
  return h;
}

/** Ny side med samme top, bund og udseende som en anden – og et link i menuen på alle sider i roden. */
export function addPage(files, name, from = "index.html") {
  const label = String(name || "").trim().slice(0, 40), path = slug(label) + ".html";
  if (!label || files[path] != null || files[from] == null) return null;
  let h = files[from]; const site = pageInfo(h).title.split(/\s[–|-]\s/)[0];
  const body = `\n    <section class="jx">\n      <h1>${escHtml(label)}</h1>\n      <p>Skriv teksten her, eller bed Jarvis om at udfylde siden.</p>\n    </section>\n  `;
  const main = first(h, "main");
  if (main) h = h.slice(0, main.openEnd) + body + h.slice(main.innerEnd);
  else {
    const b = first(h, "body"); if (!b) return null;
    const keep = (n) => { const e = first(h, n); return e ? h.slice(e.start, e.end) : ""; };
    h = h.slice(0, b.openEnd) + `\n  ${keep("header") || keep("nav")}\n  <main>${body}</main>\n  ${keep("footer")}\n` + (b.inner.match(/<script\b[^>]*\ssrc=[^>]*><\/script>/gi) || []).map((s) => "  " + s + "\n").join("") + h.slice(b.innerEnd);
  }
  // Et script, der leder efter noget, som kun findes på forsiden (fx formularen), ville fejle her
  h = h.replace(/[ \t]*<script\b[^>]*\ssrc=["']([^"']+)["'][^>]*>\s*<\/script>\n?/gi, (tag, src) => {
    const code = LIB.has(src) ? null : files[src.replace(/^\.\//, "")];
    const ids = code ? [...code.matchAll(/getElementById\(\s*["']([\w-]+)["']|["'`]#([\w-]+)["'`]/g)].map((m) => m[1] || m[2]).filter((x) => !/^([0-9a-f]{3}|[0-9a-f]{6})$/i.test(x)) : [];
    return ids.some((id) => !new RegExp(`\\sid=["']?${id}["'\\s>]`).test(h)) ? "" : tag;
  });
  h = setPageInfo(h, { title: site ? `${label} – ${site}` : label, desc: label });
  h = h.replace(/(<a\b[^>]*\shref=["'])#([\w-]+)/gi, (all, a, id) => (new RegExp(`\\sid=["']${id}["']`).test(h) ? all : `${a}${from}#${id}`));   // menuens ankre peger tilbage på forsiden
  files[path] = h;
  for (const p of Object.keys(files).filter((k) => isPage(k) && !k.includes("/"))) files[p] = navAdd(files[p], path, label);
  return path;
}
function navAdd(html, path, label) {
  const nav = first(html, "nav"); if (!nav || nav.inner.includes(`"${path}"`)) return html;
  const links = tags(nav.inner).filter((t) => t.name === "a" && !t.close).map((t) => elementAt(html, nav.openEnd + t.start)).filter(Boolean);
  const e = links.filter((x) => !/\b(btn|button|cta)\b/i.test(x.attrs.class || "")).at(-1); if (!e) return html;
  const li = tags(nav.inner).filter((t) => t.name === "li" && !t.close).map((t) => elementAt(html, nav.openEnd + t.start)).filter(Boolean).find((x) => x.start < e.start && x.end >= e.end);
  const cls = (e.attrs.class || "").replace(/\b(active|current|on)\b/g, "").trim(), a = `<a${cls ? ` class="${cls}"` : ""} href="${path}">${escHtml(label)}</a>`;
  const at = li ? li.end : e.end;
  return html.slice(0, at) + (li ? `<li>${a}</li>` : a) + html.slice(at);
}
/** Sletter en side og de menulinks, der pegede på den. Forsiden kan ikke slettes. */
export function deletePage(files, path) {
  if (path === "index.html" || files[path] == null || !isPage(path)) return false;
  delete files[path];
  const q = path.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), a = `<a\\b[^>]*\\shref=["'](?:\\./)?${q}["'][^>]*>[^<]*</a>`;
  for (const p of Object.keys(files).filter((k) => isPage(k) && !k.includes("/"))) {
    const nav = first(files[p], "nav"); if (!nav) continue;
    const inner = nav.inner.replace(new RegExp(`\\s*<li\\b[^>]*>\\s*${a}\\s*</li>|${a}`, "gi"), "");
    files[p] = files[p].slice(0, nav.openEnd) + inner + files[p].slice(nav.innerEnd);
  }
  return true;
}

// ---------------- Søg i alle filer ----------------
export function searchFiles(files, q, { max = 200 } = {}) {
  const needle = String(q || "").toLowerCase(), out = []; if (!needle) return out;
  for (const p of Object.keys(files).sort()) {
    if (LIB.has(p) || String(files[p]).startsWith("data:")) continue;
    for (const [i, line] of files[p].split("\n").entries()) if (line.toLowerCase().includes(needle)) { out.push({ path: p, line: i + 1, text: line.trim().slice(0, 160) }); if (out.length >= max) return out; }
  }
  return out;
}
/** Erstatter alle steder (præcis samme store/små bogstaver). Returnerer antal erstatninger. */
export function replaceAll(files, q, to) {
  let n = 0; if (!q) return 0;
  for (const p of Object.keys(files)) { if (LIB.has(p) || String(files[p]).startsWith("data:")) continue; const parts = files[p].split(q); if (parts.length > 1) { n += parts.length - 1; files[p] = parts.join(to); } }
  return n;
}

// ---------------- Forskelle linje for linje ----------------
/** [{ t: " " | "+" | "-" | "…", s }] med to linjers sammenhæng omkring hver ændring. */
export function lineDiff(a = "", b = "", ctx = 2) {
  const x = String(a).split("\n"), y = String(b).split("\n"); let s = 0, e = 0;
  while (s < x.length && s < y.length && x[s] === y[s]) s++;
  while (e < x.length - s && e < y.length - s && x[x.length - 1 - e] === y[y.length - 1 - e]) e++;
  const A = x.slice(s, x.length - e), B = y.slice(s, y.length - e), mid = [];
  if (A.length * B.length > 1_500_000) mid.push(...A.map((l) => ({ t: "-", s: l })), ...B.map((l) => ({ t: "+", s: l })));
  else {
    const W = B.length + 1, d = new Uint32Array((A.length + 1) * W);
    for (let i = A.length - 1; i >= 0; i--) for (let j = B.length - 1; j >= 0; j--) d[i * W + j] = A[i] === B[j] ? d[(i + 1) * W + j + 1] + 1 : Math.max(d[(i + 1) * W + j], d[i * W + j + 1]);
    let i = 0, j = 0;
    while (i < A.length || j < B.length) {
      if (i < A.length && j < B.length && A[i] === B[j]) { mid.push({ t: " ", s: A[i] }); i++; j++; }
      else if (i < A.length && (j >= B.length || d[(i + 1) * W + j] >= d[i * W + j + 1])) mid.push({ t: "-", s: A[i++] });
      else mid.push({ t: "+", s: B[j++] });
    }
  }
  const all = [...x.slice(0, s).map((l) => ({ t: " ", s: l })), ...mid, ...(e ? x.slice(-e).map((l) => ({ t: " ", s: l })) : [])];
  const near = new Uint8Array(all.length);
  all.forEach((r, i) => { if (r.t !== " ") near.fill(1, Math.max(0, i - ctx), i + ctx + 1); });
  const out = []; let gap = false;
  all.forEach((r, i) => { if (near[i]) { if (gap && out.length) out.push({ t: "…", s: "" }); gap = false; out.push(r); } else gap = true; });
  return out;
}

// ---------------- Eget domæne (GitHub Pages) ----------------
export function cleanDomain(v) {
  const d = String(v || "").trim().toLowerCase().replace(/^https?:\/\//, "").replace(/[/?#].*$/, "").replace(/\.$/, "");
  return /^(?=.{4,190}$)([a-z0-9æøå](?:[a-z0-9æøå-]{0,61}[a-z0-9æøå])?\.)+[a-z]{2,}$/.test(d) && !/github\.io$|vercel\.app$/.test(d) ? d : "";
}
/** Det, der skal skrives ind hos domæneudbyderen. */
export function dnsFor(domain, login = "") {
  const parts = domain.split("."), host = `${(login || "dit-brugernavn").toLowerCase()}.github.io`;
  if (parts.length > 2) return [{ type: "CNAME", name: parts.slice(0, -2).join("."), value: host }];
  return [...["185.199.108.153", "185.199.109.153", "185.199.110.153", "185.199.111.153"].map((value) => ({ type: "A", name: "@", value })), { type: "CNAME", name: "www", value: host }];
}
