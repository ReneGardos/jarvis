// Artefakter – som hos Claude: når Jarvis skriver en hel webside, et spil, et værktøj, en SVG-tegning eller et diagram,
// vises det live i et panel ved siden af chatten (computer) eller i fuld skærm (telefon) i stedet for som en stor kodeblok.
// Retter man noget ("gør knappen grøn"), skriver Jarvis hele filen igen med samme titel → ny version (‹ v1 · v2 ›).
// Alt her er rene funktioner uden DOM, så de kan testes i node. Visningen ligger i artifacts-ui.js.

const KIND_OF = { html: "html", htm: "html", xhtml: "html", svg: "svg", mermaid: "mermaid", mmd: "mermaid", jsx: "react", tsx: "react", react: "react" };
export const KIND_LABEL = { html: "HTML", svg: "SVG", mermaid: "Diagram", react: "React" };
const DEFAULT_TITLE = { html: "Webside", svg: "Tegning", mermaid: "Diagram", react: "App" };

// Samme kodeblok-mønster som md.js, så blok nr. n her er kodeblok nr. n i den viste boble.
const FENCE = /```([\w+#.-]*)([^\n]*)\n?([\s\S]*?)(```|$)/g;

const clean = (s) => String(s || "").replace(/[`*_#<>[\]{}"]/g, "").replace(/\s+/g, " ").trim().slice(0, 60);

function titleOf(kind, info, code) {
  const t = clean(info.replace(/^[:\s-]+/, "").replace(/^title\s*=\s*/i, ""));
  if (t) return t;
  if (kind === "html" || kind === "svg") {
    const m = code.match(/<title[^>]*>([^<]{1,80})<\/title>/i) || code.match(/<h1[^>]*>([^<]{1,80})<\/h1>/i);
    if (m && clean(m[1])) return clean(m[1]);
  }
  const c = code.match(/^\s*(?:<!--|%%)\s*(?:titel|title)\s*:\s*([^\n]+?)\s*(?:-->)?\s*$/im);
  if (c && clean(c[1])) return clean(c[1]);
  return DEFAULT_TITLE[kind];
}

function kindOf(lang, code) {
  const l = String(lang || "").toLowerCase();
  if (KIND_OF[l]) return KIND_OF[l];
  if (!l || l === "xml") {
    if (/^\s*<!doctype html|^\s*<html[\s>]/i.test(code)) return "html";
    if (/^\s*(<\?xml[^>]*>\s*)?<svg[\s>]/i.test(code)) return "svg";
  }
  return null;
}

/** Er kodeblokken et rigtigt artefakt (og ikke bare et lille kodeeksempel)? */
function qualifies(kind, code, open) {
  const c = String(code || "").trim();
  if (!c) return false;
  if (kind === "mermaid") return /^\s*(%%.*\n\s*)*(flowchart|graph|sequenceDiagram|classDiagram|stateDiagram|erDiagram|gantt|pie|journey|mindmap|timeline|gitGraph|quadrantChart|xychart|sankey|block)/i.test(c) || open;
  if (kind === "svg") return /<svg[\s>]/i.test(c);
  if (kind === "react") return /export\s+default|function\s+App\b|const\s+App\s*=/.test(c) && /<[A-Za-z]/.test(c);
  // HTML: en hel side eller et brugbart stykke – ikke "<b>fed</b>" i en forklaring
  if (/^\s*<!doctype html|<html[\s>]|<body[\s>]/i.test(c)) return true;
  return c.length >= 160 && /<(div|canvas|svg|script|style|main|section|button|table|form|header|input)\b/i.test(c);
}

/** Finder artefakter i et svar. `block` = kodebloknummeret (0, 1, 2 …) i den viste tekst. */
export function findArtifacts(text) {
  const s = String(text || ""), out = [];
  let m, n = 0;
  FENCE.lastIndex = 0;
  while ((m = FENCE.exec(s))) {
    if (m.index === FENCE.lastIndex) { FENCE.lastIndex++; continue; }
    const open = m[4] !== "```", code = m[3].replace(/\n$/, "");
    const kind = kindOf(m[1], code);
    if (kind && qualifies(kind, code, open)) {
      const title = titleOf(kind, m[2] || "", code);
      out.push({ block: n, kind, title, key: keyOf(title), code, done: !open, lines: code ? code.split("\n").length : 0 });
    }
    n++;
  }
  return out;
}

export const keyOf = (title) => String(title || "").toLowerCase().normalize("NFKD").replace(/[^\p{L}\p{N}]+/gu, " ").trim() || "artefakt";

/** Alle versioner af alle artefakter i en samtale, grupperet efter titel. Ældste version først. */
export function collectVersions(messages = [], strip = (t) => t) {
  const map = new Map();
  messages.forEach((m, i) => {
    if (m?.role !== "assistant" || !m.content) return;
    for (const a of findArtifacts(strip(m.content))) {
      if (!a.done) continue;
      const list = map.get(a.key) || [];
      const prev = list[list.length - 1];
      if (prev && prev.code === a.code) continue;           // samme kode igen = ikke en ny version
      list.push({ ...a, msg: i });
      map.set(a.key, list);
    }
  });
  return map;
}

/** Versionsnummer (1, 2 …) for et bestemt artefakt i en bestemt besked. */
export function versionOf(versions, key, msg, block) {
  const list = versions.get(key) || [];
  const k = list.findIndex((v) => v.msg === msg && v.block === block);
  return { n: k >= 0 ? k + 1 : list.length, total: list.length };
}

// ---------------- Dokumentet, der vises i den sandboxede iframe ----------------
// Fejl i siden sendes til Jarvis (postMessage), så man kan trykke "Bed Jarvis rette fejlen".
// localStorage/sessionStorage findes ikke i en sandbox uden allow-same-origin → erstattes af en midlertidig udgave i hukommelsen,
// så sider, der gemmer highscore/indstillinger, stadig virker (data forsvinder, når forhåndsvisningen lukkes).
const STORE = `try{window.localStorage.length}catch(e){var mk=function(){var d={};return{getItem:function(k){return k in d?d[k]:null},setItem:function(k,v){d[k]=String(v)},` +
  `removeItem:function(k){delete d[k]},clear:function(){d={}},key:function(i){return Object.keys(d)[i]||null},get length(){return Object.keys(d).length}}};` +
  `try{Object.defineProperty(window,"localStorage",{value:mk(),configurable:true});Object.defineProperty(window,"sessionStorage",{value:mk(),configurable:true})}catch(e){}}`;
const HOOK = `<script>${STORE};(function(){var s=function(m){try{parent.postMessage({jarvisArt:1,err:String(m).slice(0,400)},"*")}catch(e){}};` +
  `addEventListener("error",function(e){s((e.message||"Fejl")+(e.lineno?" (linje "+e.lineno+")":""))});` +
  `addEventListener("unhandledrejection",function(e){s((e.reason&&e.reason.message)||e.reason||"Fejl i promise")});` +
  `var ce=console.error;console.error=function(){try{s([].slice.call(arguments).join(" "))}catch(e){}return ce.apply(console,arguments)}})();<\/script>`;
const BASE_META = `<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">`;
const escHtml = (s) => String(s).replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]));

export function artifactDoc(a, { dark = false } = {}) {
  const code = String(a?.code || "");
  if (a?.kind === "svg") {
    return `<!doctype html><html><head>${BASE_META}${HOOK}<style>html,body{margin:0;height:100%}body{display:grid;place-items:center;background:${dark ? "#0f1218" : "#fff"}}svg{max-width:100%;max-height:100vh;height:auto}</style></head><body>${code.replace(/^\s*<\?xml[^>]*>/i, "")}</body></html>`;
  }
  if (a?.kind === "mermaid") {
    return `<!doctype html><html><head>${BASE_META}${HOOK}<style>html,body{margin:0;min-height:100%;background:${dark ? "#0f1218" : "#fff"};color:${dark ? "#e9ecf2" : "#111"};font-family:system-ui,sans-serif}` +
      `.wrap{padding:16px;display:grid;place-items:center;min-height:100vh;box-sizing:border-box}.mermaid svg{max-width:100%;height:auto}</style></head>` +
      `<body><div class="wrap"><pre class="mermaid">${escHtml(code.replace(/^\s*%%\s*(titel|title)\s*:.*\n/i, ""))}</pre></div>` +
      `<script type="module">import mermaid from "https://cdn.jsdelivr.net/npm/mermaid@11/dist/mermaid.esm.min.mjs";` +
      `mermaid.initialize({startOnLoad:false,securityLevel:"strict",theme:${dark ? '"dark"' : '"default"'}});` +
      `try{await mermaid.run()}catch(e){parent.postMessage({jarvisArt:1,err:"Diagrammet kunne ikke tegnes: "+String(e&&e.message||e).slice(0,300)},"*")}<\/script></body></html>`;
  }
  if (a?.kind === "react") {
    const body = reactBody(code);
    return `<!doctype html><html><head>${BASE_META}${HOOK}<script src="https://cdn.tailwindcss.com"><\/script>` +
      `<script src="https://unpkg.com/react@18/umd/react.production.min.js" crossorigin><\/script>` +
      `<script src="https://unpkg.com/react-dom@18/umd/react-dom.production.min.js" crossorigin><\/script>` +
      `<script src="https://unpkg.com/@babel/standalone@7/babel.min.js" crossorigin><\/script>` +
      `<style>body{margin:0;font-family:system-ui,-apple-system,sans-serif}</style></head><body><div id="root"></div><script>(function(){` +
      `if(!window.React||!window.Babel){parent.postMessage({jarvisArt:1,err:"React kunne ikke hentes (kræver internet)"},"*");return}` +
      `try{var out=Babel.transform(${JSON.stringify(body).replace(/<\//g, "<\\/")},{presets:[["react",{runtime:"classic"}],["typescript",{isTSX:true,allExtensions:true}]],filename:"app.tsx"}).code;` +
      `var App=new Function("React","ReactDOM",out+"\\n;return __App;")(React,ReactDOM);` +
      `if(typeof App!=="function"&&typeof App!=="object")throw new Error("Fandt ingen komponent – brug export default");` +
      `ReactDOM.createRoot(document.getElementById("root")).render(React.createElement(App))}` +
      `catch(e){parent.postMessage({jarvisArt:1,err:String(e&&e.message||e).slice(0,400)},"*")}})();<\/script></body></html>`;
  }
  // HTML: læg fejl-krogen ind så tidligt som muligt
  if (/<head[^>]*>/i.test(code)) return code.replace(/<head[^>]*>/i, (h) => h + HOOK);
  if (/<html[^>]*>/i.test(code)) return code.replace(/<html[^>]*>/i, (h) => `${h}<head>${HOOK}</head>`);
  return `<!doctype html><html><head>${BASE_META}${HOOK}<style>body{font-family:system-ui,-apple-system,sans-serif;margin:16px}</style></head><body>${code}</body></html>`;
}

// React-hooks og -hjælpere, der kan bruges uden import (de fleste komponenter skriver `import { useState } from "react"`)
const REACT_NAMES = "useState,useEffect,useRef,useMemo,useCallback,useReducer,useContext,useLayoutEffect,useId,useTransition,useDeferredValue,createContext,Fragment,memo,forwardRef,lazy,Suspense";
/** Gør en React-komponent (ES-modul) klar til at køre med React fra CDN: imports væk, export default → __App. */
export function reactBody(code) {
  let c = String(code || "").replace(/^\s*import\s+[^;\n]*?from\s+["'][^"']+["'];?\s*$/gm, "").replace(/^\s*import\s+["'][^"']+["'];?\s*$/gm, "");
  let name = null;
  c = c.replace(/export\s+default\s+function\s*\(/, () => { name = "__Default"; return "function __Default("; })
    .replace(/export\s+default\s+(async\s+)?function\s+([A-Za-z_$][\w$]*)/, (_, as, n) => { name = n; return `${as || ""}function ${n}`; })
    .replace(/export\s+default\s+class\s+([A-Za-z_$][\w$]*)/, (_, n) => { name = n; return `class ${n}`; })
    .replace(/export\s+default\s+(?=\(|async\s*\()/, () => { name = "__Default"; return "const __Default = "; })
    .replace(/^\s*export\s+default\s+([A-Za-z_$][\w$]*)\s*;?\s*$/m, (_, n) => { name = n; return ""; })
    .replace(/^(\s*)export\s+(?=const|let|var|function|class|async)/gm, "$1");
  if (!name) name = /\b(function|const|let|class)\s+App\b/.test(c) ? "App" : (c.match(/\bfunction\s+([A-Z][\w$]*)\s*\(/) || [])[1] || "App";
  return `var {${REACT_NAMES}} = React;\nvar __App;\n{\n${c}\n__App = ${name};\n}`;
}

export function fileName(a) {
  const base = String(a?.title || "artefakt").toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "")
    .replace(/æ/g, "ae").replace(/ø/g, "oe").replace(/å/g, "aa").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 50) || "artefakt";
  return base + (a?.kind === "svg" ? ".svg" : a?.kind === "mermaid" ? ".mmd" : a?.kind === "react" ? ".jsx" : ".html");
}
export const mimeOf = (a) => (a?.kind === "svg" ? "image/svg+xml" : a?.kind === "html" ? "text/html" : "text/plain");

/** Beskeden, der sendes, når man trykker "Bed Jarvis rette fejlen". */
export function fixPrompt(a, err) {
  return `Artefaktet “${a.title}” giver en fejl i forhåndsvisningen:\n${String(err || "").slice(0, 400)}\n\nRet fejlen og skriv hele filen igen med samme titel.`;
}

// ---------------- Hvornår skal modellen have artefakt-reglen? ----------------
// Unicode-ordgrænse (ikke \b), så ord, der starter med æ/ø/å, også genkendes.
const B = "(?<![\\p{L}\\p{N}])";
const MAKE = new RegExp(`${B}(lav|lave|byg|bygge|kod|kode|programm[eé]r|design|designe|tegn|tegne|visualis[eé]r|skriv|lav mig|giv mig|opret|build|make|create|draw)`, "iu");
// Danske sammensatte ord ("klikspil", "tagberegner", "salgsdashboard") → lange ord må stå sidst i et ord; korte kræver ordgrænse.
const THING = new RegExp(`(spil|game|lommeregner|beregner|regner|værktøj|dashboard|diagram|flowchart|graf|animation|formular|widget|timer|stopur|quiz|kalender|tjekliste|illustration|tidslinje|mindmap|prototype|mockup|skabelon|hjemmeside|webside|landingsside|website|calculator)|${B}(side|app|webapp|svg|html|ur|todo|to-do|logo|ikon|page|chart|tool)(?![\\p{L}\\p{N}])`, "iu");
const EDIT = new RegExp(`${B}(ret|rette|ændr|ændre|tilføj|fjern|gør|lav den|lav det|farve|farven|knap|knappen|større|mindre|flyt|skift|opdatér|opdater|fix|mørk|lys|animer|responsiv|mobil|fejl|virker ikke|change|add|make it)`, "iu");

export function wantsArtifact(text, recent = []) {
  const t = String(text || "");
  if (!t.trim()) return false;
  if (/```(html|svg|mermaid|jsx|tsx)/i.test(t)) return true;
  if (MAKE.test(t) && THING.test(t)) return true;
  // Opfølgning på et artefakt, der lige er lavet: "gør baggrunden mørk", "tilføj en nulstil-knap"
  const lastArt = recent.slice(-4).some((m) => m?.role === "assistant" && findArtifacts(m.content || "").some((a) => a.done));
  return lastArt && EDIT.test(t);
}

export const ARTIFACT_RULE = `ARTEFAKTER: Når du laver en hel webside, app, spil, lommeregner/værktøj, SVG-tegning eller et diagram, så skriv det som ÉN komplet kodeblok, som brugeren ser live ved siden af chatten:
- \`\`\`html Kort titel  → én selvstændig fil: CSS i <style>, JavaScript i <script>, ingen andre filer. Biblioteker kun fra https://cdn.jsdelivr.net eller https://unpkg.com. Pænt, moderne og mobilvenligt design. Data i localStorage gemmes kun, mens forhåndsvisningen er åben.
- \`\`\`jsx Kort titel  → React-komponent med \`export default\` (hooks fra "react" er ok, Tailwind-klasser virker). Ingen andre biblioteker. Godt til interaktive værktøjer med tilstand.
- \`\`\`svg Kort titel  → ren SVG med viewBox.
- \`\`\`mermaid Kort titel  → flowchart, sekvens, gantt, mindmap osv.
Skriv titlen lige efter sproget på samme linje. Ved rettelser: skriv HELE filen igen med PRÆCIS samme titel (så bliver det en ny version). Skriv højst 2-3 korte sætninger uden for kodeblokken – ikke koden forklaret linje for linje.`;

// ---------------- Svarversioner ("Nyt svar" gemmer det gamle, ‹ 1/2 ›) ----------------
const VFIELDS = ["after", "afterPriv", "afterErr", "kan", "content", "think", "model", "ts", "sources", "forslag", "finish", "stopped", "error", "ctl", "done"];
const copy = (v) => (v && typeof v === "object" ? JSON.parse(JSON.stringify(v)) : v);
export const MAX_VERSIONS = 8;

export function snapVersion(m) {
  const o = {};
  for (const f of VFIELDS) if (m?.[f] !== undefined) o[f] = copy(m[f]);
  return o;
}
/** Versionslisten til et nyt svar: de tidligere versioner + det nye svar selv (nyeste sidst). */
export function addVersion(newBot, prior = []) {
  const list = [...prior, snapVersion(newBot)].slice(-MAX_VERSIONS);
  newBot.versions = list; newBot.vi = list.length - 1;
  return newBot;
}
/** De versioner, der skal bæres videre, når man beder om et nyt svar til `m`. */
export function priorVersions(m) {
  if (!m) return [];
  if (Array.isArray(m.versions) && m.versions.length) {
    const list = m.versions.slice();
    list[Math.min(m.vi ?? list.length - 1, list.length - 1)] = snapVersion(m);
    return list;
  }
  return m.content || m.error ? [snapVersion(m)] : [];
}
/** Skift den viste version (k = 0 …). Den nuværende gemmes først, så intet går tabt. */
export function showVersion(m, k) {
  if (!Array.isArray(m?.versions) || !m.versions.length) return m;
  const cur = Math.min(m.vi ?? m.versions.length - 1, m.versions.length - 1);
  k = Math.max(0, Math.min(m.versions.length - 1, k));
  if (k === cur) return m;
  m.versions[cur] = snapVersion(m);
  for (const f of VFIELDS) delete m[f];
  Object.assign(m, copy(m.versions[k]));
  m.vi = k;
  return m;
}

// ---------------- Tokens: artefakt-kode i historikken ----------------
// Gamle svar klippes til 900-3000 tegn i historikken – en halv HTML-fil forvirrer modellen og koster tokens.
// Derfor erstattes færdige artefakter i historikken med en kort pladsholder, og den NYESTE version sendes helt med,
// når brugeren arbejder videre på den.
export function compactArtifacts(text) {
  const s = String(text || "");
  const arts = findArtifacts(s).filter((a) => a.done);
  if (!arts.length) return s;
  const keep = new Set(arts.map((a) => a.block));
  let n = 0;
  FENCE.lastIndex = 0;
  return s.replace(FENCE, (all, lang, info) => {
    const i = n++;
    if (!keep.has(i)) return all;
    const a = arts.find((x) => x.block === i);
    return "```" + lang + (info || "") + `\n(${a.lines} linjer – vises i artefakt-panelet)\n` + "```";
  });
}

const ABOUT = new RegExp(`${B}(kode|koden|side|siden|app|appen|spil|spillet|diagram|diagrammet|tegning|tegningen|artefakt|fil|filen|værktøj|lommeregner|den|det)`, "iu");
/** Den nyeste version af det seneste artefakt som ekstra kontekst (højst `max` tegn), eller "". */
export function latestArtifactCtx(messages = [], text = "", { max = 9000, force = false } = {}) {
  if (!force && !ABOUT.test(String(text || ""))) return "";
  for (let i = messages.length - 1; i >= Math.max(0, messages.length - 8); i--) {
    const m = messages[i];
    if (m?.role !== "assistant" || !m.content) continue;
    const arts = findArtifacts(m.content).filter((a) => a.done);
    if (!arts.length) continue;
    const a = arts[arts.length - 1];
    const code = a.code.length > max ? a.code.slice(0, max) + "\n… (afkortet)" : a.code;
    return `NUVÆRENDE VERSION af artefaktet “${a.title}” (ret i denne – skriv hele filen igen med samme titel, hvis den skal ændres):\n` + "```" + a.kind + " " + a.title + "\n" + code + "\n```";
  }
  return "";
}
