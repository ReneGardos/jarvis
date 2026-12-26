// Webstudie – forhåndsvisning uden build: projektets filer samles til ÉT dokument, der kører i en sandbox-iframe
// (uden allow-same-origin → ingen adgang til Jarvis' login/data).
//  - <link rel=stylesheet> og klassiske <script src> indlejres; billeder (gemt som data:-URL'er) sættes ind.
//  - JavaScript-moduler: alle projektets moduler lægges i et import map som data:-URL'er; relative imports omskrives til
//    "@jarvis-app/sti", npm-pakker ("react", "chart.js") hentes fra esm.sh, CSS/JSON kan importeres.
//  - JSX/TypeScript oversættes af `transform` (Babel, hentes kun når projektet har .jsx/.ts).
//  - En lille "probe" sender konsol, fejl, klik på interne links og localStorage tilbage til Jarvis.
// Rene funktioner – kan testes i node (tests/web-preview.test.js).
import { dirOf, normPath, resolvePath } from "./web-core.js";
import { annotate } from "./web-edit.js";

export const APP_PREFIX = "@jarvis-app/";
const JS_EXT = /\.(m?js|cjs|jsx|tsx?)$/i;
export const needsTransform = (files) => Object.keys(files).some((p) => /\.(jsx|tsx?)$/i.test(p) && !/\.d\.ts$/.test(p));

const isData = (v) => typeof v === "string" && v.startsWith("data:");
/** Filen som data-URL: billeder er det allerede; en tegning (.svg) ligger som tekst og pakkes ind. */
const asData = (files, p) => (!p ? null : isData(files[p]) ? files[p] : /\.svg$/i.test(p) && files[p] != null ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(files[p]).replace(/'/g, "%27")}` : null);
const escScript = (s) => String(s).replace(/<\/script/gi, "<\\/script").replace(/<!--/g, "<\\!--");
const dataUrl = (code, type = "text/javascript") => `data:${type};charset=utf-8,${encodeURIComponent(code)}`;

/** Finder en importeret fil (med/uden endelse, index-fil). */
export function findModule(files, from, spec) {
  const base = resolvePath(from, spec);
  if (!base) return null;
  for (const c of [base, base + ".js", base + ".jsx", base + ".ts", base + ".tsx", base + ".mjs", base + "/index.js", base + "/index.jsx", base + "/index.ts", base + "/index.tsx"])
    if (files[c] != null) return c;
  return null;
}

const SPEC = /(\bimport\s*(?:[\w*${}\s,]+?\s*from\s*)?|\bexport\s*(?:\*(?:\s*as\s+\w+)?|\{[^}]*\})\s*from\s*|\bimport\s*\(\s*)(["'])([^"'\n]+)\2/g;

/** Omskriver import-stier i et modul. Ukendte relative stier bevares (giver en tydelig fejl i konsollen). */
export function rewriteImports(code, from, files) {
  return String(code).replace(SPEC, (all, pre, q, spec) => {
    if (/^(https?:|data:|blob:)/i.test(spec)) return all;
    if (/^(\.{1,2}\/|\/)/.test(spec)) {
      const hit = findModule(files, from, spec);
      return hit ? `${pre}${q}${APP_PREFIX}${hit}${q}` : all;
    }
    if (spec.startsWith(APP_PREFIX)) return all;
    return `${pre}${q}https://esm.sh/${spec}${q}`;
  });
}

/** CSS: url(…) og @import af projektets filer løses. */
export function inlineCss(css, from, files, seen = new Set()) {
  seen.add(from);
  return String(css)
    .replace(/@import\s+(?:url\()?\s*["']([^"']+)["']\s*\)?\s*;?/g, (all, href) => {
      const p = resolvePath(from, href);
      return p && files[p] != null && !seen.has(p) ? inlineCss(files[p], p, files, seen) : all;
    })
    .replace(/url\(\s*(["']?)([^"')]+)\1\s*\)/g, (all, q, href) => {
      const p = resolvePath(from, href);
      const d = asData(files, p); return d ? `url("${d}")` : all;
    });
}

/** Modulets JavaScript som data:-URL (CSS → indsætter et <style>, JSON → export default). */
export function moduleSource(path, files, transform) {
  const src = files[path];
  if (/\.css$/i.test(path)) {
    return `const s=document.createElement("style");s.dataset.file=${JSON.stringify(path)};s.textContent=${JSON.stringify(inlineCss(src, path, files))};document.head.appendChild(s);export default s.textContent;`;
  }
  if (/\.json$/i.test(path)) return `export default ${String(src).trim() || "null"};`;
  if (isData(src)) return `export default ${JSON.stringify(src)};`;
  let code = String(src);
  if (/\.(jsx|tsx?)$/i.test(path)) {
    if (!transform) throw new Error(`${path} kræver JSX/TypeScript-oversættelse`);
    code = transform(code, path);
  }
  return rewriteImports(code, path, files);
}

const PROBE = `(function(){
var P=function(m){try{parent.postMessage(Object.assign({jarvisWeb:1},m),"*")}catch(e){}};
var fmt=function(a){return Array.prototype.map.call(a,function(v){if(typeof v==="string")return v;if(v instanceof Error)return v.name+": "+v.message;try{return JSON.stringify(v)}catch(e){return String(v)}}).join(" ").slice(0,2000)};
["log","info","warn","error","debug"].forEach(function(k){var o=console[k];console[k]=function(){P({kind:"log",level:k,text:fmt(arguments)});return o.apply(console,arguments)}});
addEventListener("error",function(e){if(e.target&&e.target!==window&&(e.target.src||e.target.href)){P({kind:"log",level:"error",text:"Kunne ikke hente "+(e.target.src||e.target.href)});return}P({kind:"log",level:"error",text:(e.message||"Fejl")+(e.lineno?" (linje "+e.lineno+")":""),uncaught:1})},true);
addEventListener("unhandledrejection",function(e){var r=e.reason;P({kind:"log",level:"error",text:"Promise: "+(r&&r.message||r),uncaught:1})});
var S=window.__JARVIS_STORE||{};var mk=function(d,sync){return{getItem:function(k){return Object.prototype.hasOwnProperty.call(d,k)?d[k]:null},setItem:function(k,v){d[k]=String(v);sync&&P({kind:"store",data:d})},removeItem:function(k){delete d[k];sync&&P({kind:"store",data:d})},clear:function(){for(var k in d)delete d[k];sync&&P({kind:"store",data:d})},key:function(i){return Object.keys(d)[i]||null},get length(){return Object.keys(d).length}}};
try{window.localStorage.length}catch(e){try{Object.defineProperty(window,"localStorage",{value:mk(S,1),configurable:true});Object.defineProperty(window,"sessionStorage",{value:mk({},0),configurable:true})}catch(x){}}
document.addEventListener("click",function(e){var a=e.target.closest&&e.target.closest("a[href]");if(!a)return;var h=a.getAttribute("href");if(!h||h.charAt(0)==="#"||/^(mailto|tel|javascript):/i.test(h))return;e.preventDefault();
if(/^[a-z][\\w+.-]*:|^\\/\\//i.test(h))P({kind:"external",url:a.href});else P({kind:"nav",href:h})},true);
document.addEventListener("submit",function(e){var f=e.target;var act=f.getAttribute&&f.getAttribute("action");if(act&&!/^#/.test(act)&&!e.defaultPrevented){e.preventDefault();P({kind:"log",level:"info",text:"Formular sendt til "+act+" (sendes ikke i forhåndsvisningen)"})}});
var M=function(){var d=document.documentElement,w=d.clientWidth,n=0;Array.prototype.forEach.call(document.querySelectorAll("a[href],button,input,select,textarea"),function(e){var r=e.getBoundingClientRect();if(r.width&&r.height&&r.height<32&&getComputedStyle(e).display!=="inline")n++});var cl=/hidden|clip/.test(getComputedStyle(d).overflowX+(document.body?getComputedStyle(document.body).overflowX:""));return{width:w,overflow:cl?0:Math.max(0,d.scrollWidth-w),small:n}};
addEventListener("load",function(){P({kind:"ready",title:document.title,m:M()});if(window.__JARVIS_SCROLL)scrollTo({top:window.__JARVIS_SCROLL,behavior:"instant"})});
var st=0;addEventListener("scroll",function(){clearTimeout(st);st=setTimeout(function(){P({kind:"scroll",y:scrollY})},120)},{passive:true});
var on=0,box=null,hit=function(e){var t=e.target;return t&&t.closest?t.closest("[data-jw]"):null};
var mark=function(el){if(!box){box=document.createElement("div");box.style.cssText="position:fixed;z-index:2147483647;pointer-events:none;border:2px solid #4f8cff;background:rgba(79,140,255,.14);border-radius:6px;transition:all .12s ease-out;display:none";document.documentElement.appendChild(box)}if(!el){box.style.display="none";return}var r=el.getBoundingClientRect();box.style.display="block";box.style.left=r.left-3+"px";box.style.top=r.top-3+"px";box.style.width=r.width+"px";box.style.height=r.height+"px"};
var pick=function(el){mark(el);var c=getComputedStyle(el);P({kind:"pick",off:+el.getAttribute("data-jw"),css:{color:c.color,background:c.backgroundColor,size:c.fontSize}})};
addEventListener("message",function(e){var d=e.data;if(e.source!==parent||!d||!d.jarvisCmd)return;if(d.jarvisCmd==="inspect"){on=d.on?1:0;document.documentElement.style.cursor=on?"crosshair":"";if(!on)mark(null)}
if(d.jarvisCmd==="select"){var el=document.querySelector('[data-jw="'+(+d.off)+'"]');if(el&&d.show)el.scrollIntoView({block:"start",behavior:"instant"});if(el)pick(el);else mark(null)}});
["pointerdown","mousedown","pointerup","mouseup","touchstart","touchend"].forEach(function(k){addEventListener(k,function(e){if(on)e.stopImmediatePropagation()},{capture:true,passive:true})});
addEventListener("pointermove",function(e){if(on&&e.pointerType==="mouse"){var el=hit(e);if(el&&on!==2)mark(el)}},true);
addEventListener("click",function(e){if(!on)return;e.preventDefault();e.stopImmediatePropagation();var el=hit(e);if(el)pick(el)},true);
})();`;

/**
 * Bygger forhåndsvisningen.
 * @returns {{ html: string, entry: string, warnings: string[] }}
 */
export function buildDoc(files, entry = "index.html", { transform = null, store = {}, inspect = false, scroll = 0 } = {}) {
  const warnings = [];
  const htmls = Object.keys(files).filter((p) => /\.html?$/i.test(p));
  let page = normPath(entry);
  if (!page || files[page] == null) page = files["index.html"] != null ? "index.html" : htmls.sort()[0];
  let html = page ? (inspect ? annotate(files[page]) : String(files[page])) : "";
  if (!page) {
    const main = Object.keys(files).find((p) => /(^|\/)(main|index|app)\.(jsx?|tsx?)$/i.test(p));
    if (!main) return { html: `<!doctype html><meta charset="utf-8"><body style="font:16px system-ui;padding:24px;color:#555">Projektet har ingen HTML-fil endnu.</body>`, entry: "", warnings: ["Ingen HTML-fil"] };
    page = "index.html";
    html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div><div id="app"></div><script type="module" src="${main}"></script></body></html>`;
  }

  // Stylesheets
  html = html.replace(/<link\b[^>]*>/gi, (tag) => {
    if (!/rel=["']?stylesheet/i.test(tag)) {
      const m = tag.match(/href=["']([^"']+)["']/i), p = m && resolvePath(page, m[1]);
      const d = asData(files, p); return d ? tag.replace(m[0], () => `href="${d}"`) : tag;   // ikoner o.l.
    }
    const m = tag.match(/href=["']([^"']+)["']/i);
    const p = m && resolvePath(page, m[1]);
    if (!p) return tag;
    if (files[p] == null) { warnings.push(`Mangler ${p}`); return tag; }
    return `<style data-file="${p}">\n${inlineCss(files[p], p, files)}\n</style>`;
  });
  // Billeder/medier i HTML
  html = html.replace(/\b(src|poster|href)=(["'])([^"']+)\2/gi, (all, attr, q, v) => {
    if (attr.toLowerCase() === "href" && !/\.(png|jpe?g|gif|webp|svg|ico|mp4|webm|mp3|pdf)$/i.test(v)) return all;
    const p = resolvePath(page, v);
    const d = asData(files, p); return d ? `${attr}=${q}${d}${q}` : all;
  });
  html = html.replace(/style=(["'])([^"']*url\([^"']*)\1/gi, (all, q, css) => `style=${q}${inlineCss(css, page, files)}${q}`);
  html = html.replace(/(<style\b[^>]*>)([\s\S]*?)(<\/style>)/gi, (all, a, css, b) => a + inlineCss(css, page, files) + b);

  // Scripts
  let modules = false;
  html = html.replace(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi, (all, attrs, body) => {
    const isModule = /type=["']?module/i.test(attrs);
    const srcM = attrs.match(/\ssrc=["']([^"']+)["']/i);
    if (/type=["']?(importmap|application\/(ld\+)?json|text\/template)/i.test(attrs)) return all;
    if (srcM) {
      if (/^(https?:)?\/\//i.test(srcM[1])) return all;              // CDN-scripts hentes som normalt
      const p = findModule(files, page, srcM[1].startsWith(".") || srcM[1].startsWith("/") ? srcM[1] : "./" + srcM[1]);
      if (!p) { warnings.push(`Mangler ${srcM[1]}`); return all; }
      if (isModule || /\.(jsx|tsx?)$/i.test(p)) { modules = true; return `<script type="module">import "${APP_PREFIX}${p}";</script>`; }
      return `<script data-file="${p}"${attrs.replace(srcM[0], "")}>\n${escScript(files[p])}\n</script>`;
    }
    if (isModule || /type=["']?text\/babel/i.test(attrs)) {
      modules = true;
      let code = body;
      if (/text\/babel/i.test(attrs)) { if (!transform) return all; code = transform(code, page + ".inline.jsx"); }
      return `<script type="module">${escScript(rewriteImports(code, page, files))}</script>`;
    }
    return all;
  });

  // Import map med alle projektets moduler (kun når der er moduler)
  let importMap = "";
  if (modules) {
    const imports = {};
    for (const p of Object.keys(files)) {
      if (!JS_EXT.test(p) && !/\.(css|json)$/i.test(p)) continue;
      if (/^(api|node_modules)\//.test(p) || /\.d\.ts$/.test(p)) continue;
      try { imports[APP_PREFIX + p] = dataUrl(moduleSource(p, files, transform)); }
      catch (e) { warnings.push(`${p}: ${e.message}`); imports[APP_PREFIX + p] = dataUrl(`throw new Error(${JSON.stringify(`${p}: ${e.message}`)});`); }
    }
    importMap = `<script type="importmap">${escScript(JSON.stringify({ imports }))}</script>`;
  }

  const head = `<meta charset="utf-8"><script>window.__JARVIS_STORE=${escScript(JSON.stringify(store || {}))};window.__JARVIS_SCROLL=${Math.max(0, Math.round(+scroll || 0))};${PROBE}</script>${importMap}`;
  if (/<head[^>]*>/i.test(html)) html = html.replace(/<head[^>]*>/i, (h) => h + head);
  else if (/<html[^>]*>/i.test(html)) html = html.replace(/<html[^>]*>/i, (h) => `${h}<head>${head}</head>`);
  else html = `<!doctype html><html><head>${head}</head><body>${html}</body></html>`;
  return { html, entry: page, warnings };
}

/** Filerne, som de skal ligge på nettet. Forhåndsvisningen finder selv pakker som "three"; en rigtig browser skal have en
 *  liste over dem (import map), ellers starter spil og apps med pakker aldrig. Projekter med package.json bygges af Vercel og røres ikke. */
export function publishFiles(files) {
  if (files["package.json"] != null) return files;
  const bare = (code) => [...String(code).matchAll(/(?:\bfrom\s*|\bimport\s*\(?\s*)(["'])([@a-z][\w.@/-]*)\1/g)].map((m) => m[2]).filter((s) => !/^(https?|data|blob):/.test(s) && !s.startsWith(APP_PREFIX));
  const names = new Set(Object.keys(files).filter((k) => /\.m?js$/i.test(k) && !/^(api|node_modules)\//.test(k) && !/(^|\/)sw\.js$/.test(k)).flatMap((k) => bare(files[k]))), out = { ...files };
  for (const k of Object.keys(files).filter((x) => /\.html?$/i.test(x))) {
    const h = String(files[k]), inline = [...h.matchAll(/<script\b[^>]*type=["']?module[^>]*>([\s\S]*?)<\/script>/gi)].flatMap((m) => bare(m[1])), all = [...new Set([...names, ...inline])].sort();
    if (!all.length || !/<script\b[^>]*type=["']?module/i.test(h) || /type=["']?importmap/i.test(h)) continue;
    const map = `<script type="importmap">${JSON.stringify({ imports: Object.fromEntries(all.map((n) => [n, `https://esm.sh/${n}`])) })}</script>`, at = /<head\b[^>]*>/i.exec(h);
    out[k] = at ? h.slice(0, at.index + at[0].length) + "\n  " + map + h.slice(at.index + at[0].length) : map + h;
  }
  return out;
}
/** Filer, en almindelig browser ikke kan læse direkte (React/TypeScript). */
export const needsBuild = (files) => Object.keys(files).filter((k) => /\.(jsx|tsx|ts)$/i.test(k) && !/\.d\.ts$/.test(k));

/** Hvilken side skal et internt link åbne? (relativt til den viste side) */
export function navTarget(files, from, href) {
  const clean = String(href).split("#")[0].split("?")[0];
  if (!clean) return null;
  let p = resolvePath(from, clean);
  if (p && files[p] == null && files[p + ".html"] != null) p += ".html";
  if (p && files[p] == null && files[(p ? p + "/" : "") + "index.html"] != null) p = (p ? p + "/" : "") + "index.html";
  if (!p && (clean === "/" || clean === "./")) p = "index.html";
  return p && files[p] != null && /\.html?$/i.test(p) ? p : null;
}

export { dirOf };
