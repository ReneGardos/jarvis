// Webstudie – ret direkte i kildekoden (rene funktioner, ingen DOM; tests/web-edit.test.js).
//  - annotate: hvert element i forhåndsvisningen får data-jw="<position i filen>", så et tryk på siden kan føres tilbage til koden.
//  - elementAt/setText/setAttr/setStyle/removeEl/duplicateEl/moveEl: små, sikre ændringer uden AI.
//  - applyPatch: AI'en kan rette store filer med små udskiftninger i stedet for at skrive hele filen igen.
//  - auditSite/autoFix: kvalitetstjek (søgemaskiner, tilgængelighed, mobil, fart) og de rettelser, der kan laves uden AI.
//  - animatePage: sætter animationer på hele siden ud fra dens opbygning.
import { toggleFx, cleanFx } from "./web-fx.js";

const VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"]);
const SKIP = new Set(["html", "head", "meta", "link", "title", "script", "style", "base", "noscript", "template"]);
const RAW = /^(script|style|textarea|title)$/;

export const escHtml = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const escAttr = (s) => String(s).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
export const unescHtml = (s) => String(s).replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;/g, "\u00a0").replace(/&amp;/g, "&");

/** Alle tags i rækkefølge: { name, start, end, close, self }. Kommentarer, scripts og styles springes over. */
export function tags(html) {
  const s = String(html), out = [];
  const rx = /<!--[\s\S]*?-->|<!doctype[^>]*>|<(\/?)([a-zA-Z][\w:-]*)((?:"[^"]*"|'[^']*'|[^"'>])*)>/gi;
  for (let m; (m = rx.exec(s));) {
    if (!m[2]) continue;
    const name = m[2].toLowerCase();
    out.push({ name, start: m.index, end: rx.lastIndex, close: !!m[1], self: VOID.has(name) || /\/\s*$/.test(m[3]) });
    if (!m[1] && RAW.test(name)) {
      const e = s.toLowerCase().indexOf("</" + name, rx.lastIndex);
      if (e < 0) break;
      rx.lastIndex = e;
    }
  }
  return out;
}

export function annotate(html) {
  const s = String(html); let out = "", at = 0;
  for (const t of tags(s)) {
    if (t.close || SKIP.has(t.name)) continue;
    const i = t.start + 1 + t.name.length;
    out += s.slice(at, i) + ` data-jw="${t.start}"`; at = i;
  }
  return out + s.slice(at);
}

/** Elementet, der starter på position off: { name, start, end, openEnd, inner, attrs, text, simple } */
export function elementAt(html, off) {
  const list = tags(html), i = list.findIndex((t) => t.start === Number(off) && !t.close);
  if (i < 0) return null;
  const t = list[i]; let end = t.end, innerEnd = t.end;
  if (!t.self) {
    let depth = 1, hit = null;
    for (let k = i + 1; k < list.length; k++) {
      if (list[k].name !== t.name || (list[k].self && !list[k].close)) continue;
      depth += list[k].close ? -1 : 1;
      if (!depth) { hit = list[k]; break; }
    }
    if (hit) { innerEnd = hit.start; end = hit.end; }
    else return null;                                  // ulukket tag: ret det i koden i stedet
  }
  const inner = html.slice(t.end, innerEnd), attrs = {};
  for (const m of html.slice(t.start + 1 + t.name.length, t.end - 1).matchAll(/([^\s=/"'>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g)) attrs[m[1].toLowerCase()] ??= unescHtml(m[2] ?? m[3] ?? m[4] ?? "");
  return { name: t.name, start: t.start, openEnd: t.end, innerEnd, end, inner, attrs, simple: !t.self && !/<[a-z!/]/i.test(inner), text: unescHtml(inner.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim() };
}

export function setText(html, off, text) {
  const e = elementAt(html, off); if (!e || !e.simple) return html;
  return html.slice(0, e.openEnd) + escHtml(text) + html.slice(e.innerEnd);
}
/** Sætter (eller fjerner med null) en attribut på elementets åbne-tag. */
export function setAttr(html, off, name, value) {
  const e = elementAt(html, off); if (!e || !/^[a-z][\w-]*$/i.test(name)) return html;
  const open = html.slice(e.start, e.openEnd);
  const rx = new RegExp(`(\\s)${name}(?:\\s*=\\s*(?:"[^"]*"|'[^']*'|[^\\s"'>]+))?(?=[\\s/>])`, "i");
  // Søg uden for andre attributters værdier: maskér dem først, så "name=" inde i en tekst ikke rammes
  const mask = open.replace(/"[^"]*"|'[^']*'/g, (q) => q[0] + "\u0001".repeat(q.length - 2) + q[0]);
  const m = mask.match(rx), attr = value == null || value === "" && name !== "alt" ? "" : ` ${name}="${escAttr(value)}"`;
  const next = m ? open.slice(0, m.index) + attr + open.slice(m.index + m[0].length)
    : attr ? open.slice(0, 1 + e.name.length) + attr + open.slice(1 + e.name.length) : open;
  return html.slice(0, e.start) + next + html.slice(e.openEnd);
}
export function setStyle(html, off, prop, value) {
  const e = elementAt(html, off); if (!e) return html;
  const map = new Map(String(e.attrs.style || "").split(/;(?![^(]*\))/).map((d) => { const i = d.indexOf(":"); return i > 0 ? [d.slice(0, i).trim().toLowerCase(), d.slice(i + 1).trim()] : null; }).filter(Boolean));
  if (value == null || value === "") map.delete(prop); else map.set(prop, String(value).replace(/[;{}<>]/g, ""));
  return setAttr(html, off, "style", [...map].map(([k, v]) => `${k}: ${v}`).join("; ") || null);
}
export function setFx(html, off, id) {
  const e = elementAt(html, off); if (!e) return html;
  return setAttr(html, off, "data-fx", toggleFx(e.attrs["data-fx"], id) || null);
}
export function removeEl(html, off) {
  const e = elementAt(html, off); if (!e || e.name === "body") return html;
  return html.slice(0, e.start).replace(/[ \t]+$/, "") + html.slice(e.end).replace(/^[ \t]*\n/, "");
}
export function duplicateEl(html, off) {
  const e = elementAt(html, off); if (!e || e.name === "body") return html;
  const copy = html.slice(e.start, e.end).replace(/\sid="[^"]*"/g, "");
  return html.slice(0, e.end) + "\n" + copy + html.slice(e.end);
}
/** Nabo-element på samme niveau (dir −1/+1) – returnerer startpositionen. */
function sibling(html, e, dir) {
  const parent = parentOf(html, e.start); if (parent == null) return null;
  const p = elementAt(html, parent), kids = [];
  for (let i = p.openEnd; i < p.innerEnd;) {
    const t = tags(html.slice(i, p.innerEnd)).find((x) => !x.close); if (!t) break;
    const c = elementAt(html, i + t.start); if (!c) break;
    if (!SKIP.has(c.name)) kids.push(c);
    i = c.end;
  }
  const k = kids.findIndex((x) => x.start === e.start);
  return kids[k + dir] || null;
}
export function parentOf(html, off) {
  const st = [];
  for (const t of tags(html)) {
    if (t.start === Number(off)) { for (let k = st.length - 1; k >= 0; k--) if (!["html", "head"].includes(st[k].name)) return st[k].start; return null; }
    if (t.self) continue;
    if (!t.close) st.push(t); else { const k = st.map((x) => x.name).lastIndexOf(t.name); if (k >= 0) st.length = k; }
  }
  return null;
}
/** Bytter plads med naboen. Returnerer { html, off } (off = elementets nye position). */
export function moveEl(html, off, dir) {
  const e = elementAt(html, off); if (!e || e.name === "body") return { html, off };
  const n = sibling(html, e, dir); if (!n) return { html, off };
  const [a, b] = dir < 0 ? [n, e] : [e, n];
  const A = html.slice(a.start, a.end), B = html.slice(b.start, b.end), mid = html.slice(a.end, b.start);
  return { html: html.slice(0, a.start) + B + mid + A + html.slice(b.end), off: dir < 0 ? a.start : a.start + B.length + mid.length };
}

// ---------------- AI: små rettelser i store filer ----------------
export const PATCH_MIN = 3500;
export const PATCH_RULES = `Filen er stor, så skriv KUN det, der ændres, som én eller flere udskiftninger i præcis dette format:
@@FIND
(linjer kopieret nøjagtigt fra filen – nok til at være entydige, helst 1-6 linjer)
@@NY
(de nye linjer, der skal stå i stedet)
@@SLUT
For at tilføje noget: FIND en linje, og gentag den i NY sammen med det nye. Ingen forklaring.`;

export function parsePatch(text) {
  return [...String(text || "").matchAll(/@@FIND[^\n]*\n([\s\S]*?)\n?@@NY[^\n]*\n([\s\S]*?)\n?@@SLUT/g)].map((m) => ({ find: m[1], put: m[2] })).filter((x) => x.find.trim());
}
/** Udfører udskiftningerne. Tåler forskelle i indrykning, men aldrig en flertydig placering. */
export function applyPatch(code, text) {
  let out = String(code); const list = parsePatch(text); let applied = 0; const failed = [];
  for (const { find, put } of list) {
    const i = out.indexOf(find);
    if (i >= 0) {
      if (out.indexOf(find, i + 1) >= 0) { failed.push(find); continue; }
      out = out.slice(0, i) + put + out.slice(i + find.length); applied++; continue;
    }
    const L = out.split("\n"), F = find.split("\n").map((x) => x.trim()); while (F.length && !F[0]) F.shift(); while (F.length && !F.at(-1)) F.pop();
    const hits = []; for (let k = 0; k + F.length <= L.length; k++) if (F.every((f, j) => L[k + j].trim() === f)) hits.push(k);
    if (hits.length !== 1) { failed.push(find); continue; }
    L.splice(hits[0], F.length, ...put.split("\n")); out = L.join("\n"); applied++;
  }
  return { code: out, applied, failed, total: list.length };
}

// ---------------- Kvalitetstjek ----------------
const attrOf = (tag, a) => { const m = tag.match(new RegExp(`\\s${a}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "i")); return m ? unescHtml(m[1] ?? m[2]) : null; };
/** Gennemgår siderne. rt = målinger fra browseren ({ overflow, small }) for den viste side. */
export function auditSite(files, { page = "index.html", rt = null } = {}) {
  const out = []; const add = (area, id, text, p, auto = false, weight = 6) => out.push({ area, id, text, page: p, auto, weight });
  const pages = Object.keys(files).filter((p) => /\.html?$/i.test(p));
  for (const p of pages) {
    const h = String(files[p]).replace(/<!--[\s\S]*?-->/g, ""), body = h.replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, "");
    const app = /<div id=["'](root|app)["']>\s*<\/div>/i.test(h);
    if (!/<html[^>]*\slang=/i.test(h)) add("Tilgængelighed", "lang", "Sproget er ikke angivet", p, true, 4);
    if (!/<meta[^>]+name=["']viewport/i.test(h)) add("Mobil", "viewport", "Siden er ikke gjort klar til mobil", p, true, 15);
    const title = (h.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1]?.trim();
    if (!title || /^(ny side|document|untitled)$/i.test(title)) add("Søgemaskiner", "title", "Mangler en rigtig titel", p, false, 10);
    if (!/<meta[^>]+name=["']description/i.test(h)) add("Søgemaskiner", "desc", "Mangler en beskrivelse til Google", p, true, 8);
    if (!/<meta[^>]+property=["']og:title/i.test(h)) add("Søgemaskiner", "og", "Mangler titel og tekst, når siden deles", p, true, 4);
    if (!/<link[^>]+rel=["'][^"']*icon/i.test(h)) add("Søgemaskiner", "icon", "Mangler et ikon i fanen", p, true, 3);
    const h1 = (body.match(/<h1\b/gi) || []).length;
    if (!app && h1 !== 1) add("Søgemaskiner", "h1", h1 ? `Har ${h1} hovedoverskrifter – der bør være én` : "Mangler en hovedoverskrift", p, false, 6);
    const imgs = body.match(/<img\b[^>]*>/gi) || [];
    const noalt = imgs.filter((t) => attrOf(t, "alt") == null).length;
    if (noalt) add("Tilgængelighed", "alt", `${noalt} ${noalt === 1 ? "billede mangler" : "billeder mangler"} en beskrivelse`, p, false, 7);
    if (imgs.slice(1).some((t) => !/\sloading=/i.test(t))) add("Fart", "lazy", "Billeder længere nede hentes med det samme", p, true, 3);
    const labelled = new Set([...body.matchAll(/<label[^>]*\sfor=["']([^"']+)/gi)].map((m) => m[1]));
    const inputs = [...body.replace(/<label\b[\s\S]*?<\/label>/gi, "").matchAll(/<(input|select|textarea)\b[^>]*>/gi)].map((m) => m[0])
      .filter((t) => !/type=["']?(hidden|submit|button)/i.test(t) && !/aria-label/i.test(t) && !labelled.has(attrOf(t, "id")));
    if (inputs.length) add("Tilgængelighed", "label", `${inputs.length} felt${inputs.length > 1 ? "er" : ""} i en formular mangler en etiket`, p, false, 6);
    if (/lorem ipsum/i.test(body)) add("Indhold", "lorem", "Der står stadig fyldtekst (lorem ipsum)", p, false, 10);
    for (const m of body.matchAll(/<a\b[^>]*\shref=["']([^"'#?]+)[^"']*["']/gi)) {
      if (/^[a-z][\w+.-]*:|^\/\//i.test(m[1])) continue;
      const parts = (m[1].startsWith("/") ? m[1].slice(1) : p.slice(0, p.lastIndexOf("/") + 1) + m[1]).split("/"), st = [];
      for (const x of parts) { if (x === "..") st.pop(); else if (x && x !== ".") st.push(x); }
      const t = st.join("/");
      if (![t, t + ".html", (t ? t + "/" : "") + "index.html"].some((x) => files[x] != null)) add("Indhold", "link", `Linket til “${m[1]}” virker ikke`, p, false, 10);
    }
    if (/<form\b(?![^>]*\saction=)[^>]*>/i.test(body) && !Object.keys(files).some((k) => /\.(m?js|jsx|tsx?)$/i.test(k) && k !== "fx.js" && /submit/i.test(files[k])) && !/submit/i.test(h.match(/<script\b[\s\S]*/i)?.[0] || "")) add("Indhold", "form", "Formularen sender ikke beskeden nogen steder hen", p, false, 10);
  }
  const big = Object.entries(files).filter(([, v]) => String(v).startsWith("data:") && v.length > 400_000).length;
  if (big) add("Fart", "big", `${big} ${big === 1 ? "billede er" : "billeder er"} meget store`, page, false, 5);
  if (rt?.overflow > 4) add("Mobil", "overflow", `Siden er ${Math.round(rt.overflow)} px for bred på en telefon`, page, false, 15);
  if (rt?.small > 3) add("Mobil", "small", `${rt.small} knapper eller links er små at ramme med en finger`, page, false, 5);
  const seen = new Set(), list = out.filter((x) => { const k = x.id + x.page + x.text; return seen.has(k) ? false : seen.add(k); });
  // Samme mangel på mange sider må ikke trække karakteren i bund: fuld vægt første gang, derefter en fjerdedel
  const n = {}; const minus = list.reduce((a, x) => a + (n[x.id] = (n[x.id] || 0) + 1, n[x.id] === 1 ? x.weight : x.weight / 4), 0);
  return { score: pages.length ? Math.max(0, Math.round(100 - minus)) : 0, issues: list.sort((a, b) => b.weight - a.weight) };
}

const ICON = (c) => `<link rel="icon" href="data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="16" fill="#1f2937"/><text x="32" y="45" font-family="system-ui,sans-serif" font-size="36" font-weight="700" text-anchor="middle" fill="#fff">${escHtml(c)}</text></svg>`)}">`;
/** Retter det, der kan rettes sikkert uden AI. Ændrer files; returnerer antal ændrede sider. */
export function autoFix(files, { name = "" } = {}) {
  let n = 0;
  for (const p of Object.keys(files).filter((k) => /\.html?$/i.test(k))) {
    let h = files[p]; const ids = new Set(auditSite({ ...files }, {}).issues.filter((x) => x.page === p && x.auto).map((x) => x.id));
    if (!ids.size) continue;
    if (ids.has("lang")) h = /<html/i.test(h) ? h.replace(/<html/i, '<html lang="da"') : h;
    const title = unescHtml((h.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || name).trim();
    const para = [...h.replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, "").matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi)].map((m) => unescHtml(m[1].replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim()).find((t) => t.length > 40);
    const desc = attrOf((h.match(/<meta[^>]+name=["']description["'][^>]*>/i) || [""])[0], "content") || (para || title).slice(0, 155);
    const head = [];
    if (ids.has("viewport")) head.push('<meta name="viewport" content="width=device-width, initial-scale=1">');
    if (ids.has("desc") && desc) head.push(`<meta name="description" content="${escAttr(desc)}">`);
    if (ids.has("og") && title) head.push(`<meta property="og:title" content="${escAttr(title)}">`, `<meta property="og:description" content="${escAttr(desc)}">`, '<meta property="og:type" content="website">');
    if (ids.has("icon")) head.push(ICON((title || name || "J")[0].toUpperCase()));
    if (head.length && /<\/head>/i.test(h)) h = h.replace(/<\/head>/i, () => head.map((x) => "  " + x + "\n").join("") + "</head>");
    if (ids.has("lazy")) { let i = 0; h = h.replace(/<img\b(?![^>]*\sloading=)/gi, (t) => (i++ ? t + ' loading="lazy"' : t)); }
    if (h !== files[p]) { files[p] = h; n++; }
  }
  return n;
}

// ---------------- Giv hele siden liv ----------------
/** Sætter passende animationer ud fra sidens opbygning. Rører ikke elementer, der allerede har data-fx. */
export function animatePage(html, style = "elegant") {
  let h = String(html), n = 0;
  const wild = style === "vild";
  const put = (off, fx) => { const e = elementAt(h, off); if (!e || e.attrs["data-fx"] != null || !cleanFx(fx).length) return; h = setAttr(h, off, "data-fx", fx); n++; };
  const list = tags(h).filter((t) => !t.close && !SKIP.has(t.name)).map((t) => t.start).reverse();   // bagfra, så positionerne holder
  const first = tags(h).filter((t) => !t.close && t.name === "section").map((t) => t.start)[0];
  let last = null;
  for (const off of list) {
    const e = elementAt(h, off); if (!e) continue;
    const cls = e.attrs.class || "", kids = tags(e.inner).filter((t) => !t.close).length;
    if (e.name === "h1") put(off, "words");
    else if (e.name === "h2") put(off, wild ? "words" : "reveal");
    else if (/\b(grid|cards?|items|list|features|kpis|steps|gallery|cols?)\b/i.test(cls) && !/\bcard\b/i.test(cls) && kids >= 3 && /^(div|section|ul|ol)$/.test(e.name)) put(off, "stagger");
    else if (wild && /\b(card|item|tile)\b/i.test(cls)) put(off, "tilt spot");
    else if (/\bbtn\b|\bbutton\b|\bcta\b/i.test(cls) && /^(a|button)$/.test(e.name)) put(off, "magnetic");
    else if (/^(b|strong|span|div)$/.test(e.name) && e.simple && /^[+<>~]?\s*\d[\d.,]*\s*(%|\+|kr\.?|t|år|m²)?$/.test(e.text) && !/^(19|20)\d\d$/.test(e.text)) put(off, "count");
    else if (e.name === "img" || e.name === "figure") put(off, "zoom");
    else if (off === first && /hero/i.test(cls)) put(off, wild ? "aurora particles" : "aurora");
    last = off;
  }
  if (/<body\b(?![^>]*data-fx-progress)/i.test(h)) h = h.replace(/<body\b/i, "<body data-fx-progress");
  return { html: h, count: n };
}
