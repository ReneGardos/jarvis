// Webstudie – kernen (rene funktioner, ingen DOM; tests/web-core.test.js).
// Jarvis bygger hjemmesider, apps og spil som et rigtigt udviklingsværktøj: projekt med mange filer, AI-udvikler der
// planlægger → skriver fil for fil → tester selv i forhåndsvisningen → retter fejl, versioner (checkpoints) og udgivelse
// til GitHub (Pages eller Vercel).

import { FX_FILES, FX_GUIDE, ensureFx } from "./web-fx.js";
import { PATCH_MIN, PATCH_RULES } from "./web-edit.js";
import { MORE_TEMPLATES } from "./web-templates.js";
import { KIND_GUIDE, PLAY_TEMPLATES } from "./web-play.js";

export const MAX_CHECKPOINTS = 20;
export const TEXT_EXT = /\.(html?|css|scss|m?js|cjs|jsx|tsx?|json|md|txt|svg|xml|ya?ml|toml|webmanifest|csv|gitignore|nojekyll|env\.example|py|sh)$/i;

// ---------------- Stier ----------------
/** Normaliserer en sti i projektet ("./a/../b.js" → "b.js"). Afviser stier ud af projektet. */
export function normPath(p) {
  const parts = [];
  for (const s of String(p || "").replace(/\\/g, "/").split("/")) {
    if (!s || s === ".") continue;
    if (s === "..") { if (!parts.length) return null; parts.pop(); continue; }
    parts.push(s);
  }
  const out = parts.join("/");
  if (!out || /[\0<>:"|?*]/.test(out) || out.startsWith(".git/") || out.length > 200) return null;
  return out;
}
export const dirOf = (p) => (p.includes("/") ? p.slice(0, p.lastIndexOf("/") + 1) : "");
/** Løser en relativ sti fra en fil ("css/a.css" + "../img/b.png" → "img/b.png"). */
export function resolvePath(from, rel) {
  if (/^[a-z][\w+.-]*:|^\/\//i.test(rel)) return null;           // http:, data:, //cdn …
  const clean = String(rel).split(/[?#]/)[0];
  return normPath(clean.startsWith("/") ? clean : dirOf(from) + clean);
}

export function slug(name) {
  return String(name || "").toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "")
    .replace(/æ/g, "ae").replace(/ø/g, "oe").replace(/å/g, "aa").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "min-side";
}

export function langOf(path) {
  const e = String(path).split(".").pop().toLowerCase();
  return { htm: "html", html: "html", css: "css", scss: "css", js: "javascript", mjs: "javascript", cjs: "javascript", jsx: "jsx", ts: "typescript",
    tsx: "tsx", json: "json", md: "markdown", svg: "xml", xml: "xml", webmanifest: "json", py: "python", sh: "shell", yml: "yaml", yaml: "yaml" }[e] || "text";
}

/** Kræver projektet et build-trin (npm), så det ikke kan ligge på GitHub Pages som det er? */
export function needsBuild(files) {
  const pkg = files["package.json"];
  if (!pkg) return false;
  try { const j = JSON.parse(pkg); return !!(j.scripts?.build || j.dependencies?.next || j.devDependencies?.vite); } catch { return true; }
}
/** Hvor skal det udgives? Vercel kan alt (også /api-serverfunktioner og build); GitHub Pages kun statiske filer. */
export function deployTarget(files, { vercel = false } = {}) {
  const server = Object.keys(files).some((p) => /^api\//.test(p));
  if (needsBuild(files) || server) return vercel ? "vercel" : "needs-vercel";
  return vercel ? "vercel" : "pages";
}

// ---------------- Ændringer (versioner/diff) ----------------
/** Linjeforskel: { added, removed } (LCS på linjer, med loft så store filer ikke fryser appen). */
export function diffStat(a = "", b = "") {
  const x = String(a).split("\n"), y = String(b).split("\n");
  if (a === b) return { added: 0, removed: 0 };
  if (!a) return { added: y.length, removed: 0 };
  if (!b) return { added: 0, removed: x.length };
  let s = 0; while (s < x.length && s < y.length && x[s] === y[s]) s++;
  let ex = x.length, ey = y.length; while (ex > s && ey > s && x[ex - 1] === y[ey - 1]) { ex--; ey--; }
  const X = x.slice(s, ex), Y = y.slice(s, ey);
  if (X.length * Y.length > 4_000_000) return { added: Y.length, removed: X.length };
  const prev = new Uint32Array(Y.length + 1), cur = new Uint32Array(Y.length + 1);
  for (let i = 1; i <= X.length; i++) {
    for (let j = 1; j <= Y.length; j++) cur[j] = X[i - 1] === Y[j - 1] ? prev[j - 1] + 1 : Math.max(prev[j], cur[j - 1]);
    prev.set(cur);
  }
  const common = prev[Y.length];
  return { added: Y.length - common, removed: X.length - common };
}

/** Hvad er ændret mellem to filsæt? → [{ path, kind: "ny"|"ændret"|"slettet", added, removed }] */
export function changesBetween(before = {}, after = {}) {
  const out = [];
  for (const p of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (!(p in after)) out.push({ path: p, kind: "slettet", ...diffStat(before[p], "") });
    else if (!(p in before)) out.push({ path: p, kind: "ny", ...diffStat("", after[p]) });
    else if (before[p] !== after[p]) out.push({ path: p, kind: "ændret", ...diffStat(before[p], after[p]) });
  }
  return out.sort((a, b) => a.path.localeCompare(b.path));
}

/** Gem et checkpoint (filerne FØR en ændring), nyeste sidst. */
export function addCheckpoint(p, label) {
  p.redo = [];
  p.checkpoints = [...(p.checkpoints || []), { id: "c" + Date.now().toString(36) + Math.random().toString(36).slice(2, 7), ts: Date.now(), label: String(label || "Ændring").slice(0, 120), files: { ...p.files } }].slice(-MAX_CHECKPOINTS);
  return p;
}
/** Gå tilbage til et checkpoint. Den nuværende tilstand gemmes først, så man også kan fortryde fortrydelsen. */
export function restoreCheckpoint(p, i) {
  const c = p.checkpoints?.[i];
  if (!c) return false;
  addCheckpoint(p, "Før gendannelse");
  p.files = { ...c.files };
  return true;
}

/** Fortryd/gentag ét trin. Returnerer navnet på det, der blev fortrudt eller gentaget – eller "". */
export function undo(p) {
  const c = p.checkpoints?.at(-1); if (!c) return "";
  p.checkpoints = p.checkpoints.slice(0, -1);
  p.redo = [...(p.redo || []), { ...c, files: { ...p.files } }].slice(-MAX_CHECKPOINTS);
  p.files = { ...c.files }; return c.label;
}
export function redo(p) {
  const c = p.redo?.at(-1); if (!c) return "";
  const rest = p.redo.slice(0, -1);
  p.checkpoints = [...(p.checkpoints || []), { ...c, files: { ...p.files } }].slice(-MAX_CHECKPOINTS);
  p.redo = rest; p.files = { ...c.files }; return c.label;
}

// ---------------- AI-udvikleren ----------------
const DESIGN = `Design: moderne, roligt og professionelt (luft, tydelig typografi, system-ui eller én Google Font, afrundede hjørner, bløde skygger),
mobil først (responsivt, min. 44 px trykflader), tilgængeligt (labels, alt-tekster, kontrast, :focus-visible), dansk tekst medmindre andet ønskes.
Farver og hjørner ALTID som variabler i :root (--bg, --card, --soft, --ink, --muted, --line, --brand, --hot, --r) og brugt med var(). Rigtigt indhold – aldrig "Lorem ipsum" og aldrig opdigtede kunder, udtalelser, priser eller tal. Ingen hemmeligheder/nøgler i koden.`;

const STACK = `Teknik (kører direkte i browseren uden build – forhåndsvisningen og GitHub Pages kan det):
- Statisk: index.html + css/js-filer med relative stier (style.css, js/app.js). Flere sider = flere .html-filer med fælles menu.
- JavaScript-moduler: <script type="module" src="main.js">, import mellem filer med relative stier ("./utils.js").
- npm-pakker importeres med bare navne ("react", "chart.js", "three") – de hentes automatisk fra esm.sh.
- React: .jsx-filer er tilladt (JSX oversættes automatisk). Brug import React from "react" og createRoot fra "react-dom/client".
- Data gemmes i localStorage. Serverfunktioner (kun hvis brugeren beder om en server/database/login) i /api/*.js som Vercel-funktioner.`;

export function systemPrompt(p) {
  return `Du er Jarvis' webudvikler – en erfaren full-stack-udvikler og designer, der bygger færdige, fungerende hjemmesider, webapps og spil.
Projekt: "${p?.name || "Projekt"}". ${DESIGN}
${STACK}
${p?.type && KIND_GUIDE[p.type] ? KIND_GUIDE[p.type] : FX_GUIDE}`;
}
/** Hvad er projektet? (bruges til vejledning, visning og om man retter ved at pege) */
const KIND_OF = { landing: "side", firma: "side", premium: "side", tred: "side", shop: "side", react: "app", pwa: "app", mobilapp: "app", spil: "spil", dashboard: "program" };
export const kindOf = (key) => TEMPLATES[key]?.kind || KIND_OF[key] || "";
const hidden = (k) => FX_FILES.includes(k) || k === "form.js" || k === "sektioner.css" || k === "engine.js";      // animationsbiblioteket er færdigt og skal ikke fylde i prompten

/** Kort overblik over projektets filer til prompten (sti + størrelse + starten af små filer). */
export function filesOverview(files, { maxChars = 6000, full = [] } = {}) {
  const paths = Object.keys(files).filter((k) => !hidden(k)).sort();
  let out = `Filer i projektet (${paths.length}):\n` + paths.map((p) => `- ${p} (${String(files[p]).split("\n").length} linjer)`).join("\n");
  for (const p of full) if (files[p] != null) out += `\n\n=== ${p} ===\n${files[p]}`;
  return out.slice(0, maxChars + full.reduce((n, p) => n + String(files[p] || "").length, 0));
}

export function planMessages(p, request, { errors = [] } = {}) {
  const small = Object.keys(p.files).filter((k) => !hidden(k) && String(p.files[k]).length < 2500).slice(0, 6);
  return [
    { role: "system", content: systemPrompt(p) + `

Du PLANLÆGGER nu – du skriver ikke kode endnu. Svar KUN med JSON:
{"summary": "1-2 sætninger på dansk om hvad du gør", "files": [{"path": "sti/fil.ext", "action": "create|edit|delete", "why": "kort"}]}
Regler: medtag kun filer der skal ændres/oprettes/slettes (højst 8). Små rettelser = typisk én fil. Et nyt projekt = index.html + style.css + script(s).
Behold eksisterende filer og funktioner, medmindre brugeren beder om andet.` },
    { role: "user", content: `${filesOverview(p.files, { full: small })}

${errors.length ? `FEJL fundet i forhåndsvisningen:\n${errors.slice(0, 8).join("\n")}\n\n` : ""}Ønske: ${request}` },
  ];
}

/** Læser planen (tåler kodeblokke og tekst omkring JSON). */
export function parsePlan(text, files = {}) {
  const s = String(text || "");
  let j = null;
  const m = s.match(/\{[\s\S]*\}/);
  try { j = JSON.parse(m ? m[0] : s); } catch { /* falder igennem */ }
  if (!j || !Array.isArray(j.files)) return null;
  const seen = new Set();
  const list = j.files.map((f) => {
    const path = normPath(f?.path);
    if (!path || seen.has(path) || hidden(path)) return null;
    seen.add(path);
    let action = String(f.action || "").toLowerCase();
    if (!["create", "edit", "delete"].includes(action)) action = path in files ? "edit" : "create";
    if (action === "edit" && !(path in files)) action = "create";
    if (action === "delete" && !(path in files)) return null;
    return { path, action, why: String(f.why || "").slice(0, 200) };
  }).filter(Boolean).slice(0, 10);
  return { summary: String(j.summary || "").slice(0, 400), files: list };
}

/** Store filer rettes med små udskiftninger (hurtigere, og intet andet går tabt). */
export const canPatch = (p, item) => item.action === "edit" && String(p.files[item.path] || "").length > PATCH_MIN;

/** Prompt til at skrive ÉN fil (hele filen). Andre filer vises forkortet, så vi holder os under modellens grænser. */
export function fileMessages(p, plan, item, request, { written = {}, errors = [], patch = canPatch(p, item) } = {}) {
  const cur = p.files[item.path];
  const others = Object.keys({ ...p.files, ...written }).filter((k) => k !== item.path && !hidden(k) && !String(p.files[k]).startsWith("data:")).sort();
  const peek = others.map((k) => {
    const c = String(written[k] ?? p.files[k] ?? "");
    const lim = /\.(html?)$/i.test(k) ? 1800 : /\.(css|s?css)$/i.test(k) ? 900 : 1400;
    return `=== ${k}${written[k] != null ? " (lige skrevet)" : ""} ===\n${c.length > lim ? c.slice(0, lim) + `\n… (${c.length - lim} tegn mere)` : c}`;
  }).join("\n\n").slice(0, 9000);
  const planTxt = plan.files.map((f) => `- ${f.action} ${f.path}${f.why ? ": " + f.why : ""}`).join("\n");
  return [
    { role: "system", content: systemPrompt(p) + `

${patch ? `Ret filen ${item.path}. ${PATCH_RULES}` : `Skriv HELE filen ${item.path} – komplet og fungerende, aldrig "…" eller "resten uændret". Svar KUN med én kodeblok (\`\`\`${langOf(item.path)}), ingen forklaring.`}
Sørg for at stier, id'er, klasser og funktioner passer med de andre filer i planen.` },
    { role: "user", content: `Ønske: ${request}

Plan: ${plan.summary}
${planTxt}

${peek ? "Andre filer:\n" + peek + "\n\n" : ""}${errors.length ? "Fejl der skal rettes:\n" + errors.slice(0, 8).join("\n") + "\n\n" : ""}${cur != null ? `Nuværende ${item.path} (ret i den):\n\`\`\`${langOf(item.path)}\n${cur}\n\`\`\`` : `${item.path} findes ikke endnu – opret den.`}` },
  ];
}

/** Koden fra modellens svar til én fil (største kodeblok; uden blok = hele svaret, hvis det ligner kode). */
export function extractCode(text, path = "") {
  const s = String(text || "");
  const blocks = [...s.matchAll(/```[^\n]*\n([\s\S]*?)(?:```|$)/g)].map((m) => m[1]);
  if (blocks.length) return blocks.sort((a, b) => b.length - a.length)[0].replace(/\s+$/, "") + "\n";
  const t = s.trim();
  if (/^(<!doctype|<html|<svg|import |export |const |let |function |\/\/|\/\*|\{|[.#@:a-z-]+\s*\{)/i.test(t)) return t + "\n";
  return path.endsWith(".md") || path.endsWith(".txt") ? t + "\n" : "";
}

/** Gammelt format (### FILE: sti + kodeblok) – bruges stadig af chatten og ældre svar. */
export function parseFileBlocks(text) {
  const out = [];
  const rx = /(?:^|\n)#{0,4}\s*(?:FILE|FIL|Fil|File):\s*`?([\w./\-]+)`?\s*\n```[\w+-]*\n([\s\S]*?)\n```/g;
  for (const m of String(text || "").matchAll(rx)) { const p = normPath(m[1]); if (p) out.push({ path: p, content: m[2] + "\n" }); }
  return out;
}

/** Er ønsket stort nok til planlægning, eller er det én fil? (bruges til at spare et AI-kald) */
export function quickTarget(p, request) {
  const paths = Object.keys(p.files).filter((k) => !hidden(k));
  if (paths.length === 1) return paths[0];
  const named = paths.filter((k) => new RegExp(`(?<![\\w.-])${k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\w.-])`, "i").test(request));
  return named.length === 1 && String(request).length < 300 ? named[0] : null;
}

export function fixRequest(errors) {
  return `Siden giver disse fejl i browseren – find årsagen og ret den uden at ødelægge andet:\n${errors.slice(0, 8).join("\n")}`;
}

// ---------------- GitHub-opsætning ----------------
export function githubTokenUrl(owner = "") {
  const q = new URLSearchParams({ name: "Jarvis Webstudie", description: "Jarvis opretter repos, skriver kode og udgiver hjemmesider",
    ...(owner ? { target_name: owner } : {}), expires_in: "366", administration: "write", contents: "write", pages: "write", workflows: "write" });
  return `https://github.com/settings/personal-access-tokens/new?${q}`;
}
export const VERCEL_TOKEN_URL = "https://vercel.com/account/settings/tokens";

// ---------------- Skabeloner ----------------
const BASE_CSS = `:root { --bg: #ffffff; --ink: #14181f; --muted: #5b6472; --brand: #1f6feb; --brand-ink: #ffffff; --soft: #f3f5f8; --line: #e3e7ee; --r: 16px; }
* { box-sizing: border-box; }
html { scroll-behavior: smooth; }
body { margin: 0; font: 16px/1.6 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; color: var(--ink); background: var(--bg); }
img { max-width: 100%; display: block; }
a { color: var(--brand); }
:focus-visible { outline: 3px solid color-mix(in srgb, var(--brand) 55%, transparent); outline-offset: 2px; }
.wrap { width: min(1120px, 100% - 40px); margin-inline: auto; }
.btn { display: inline-flex; align-items: center; justify-content: center; gap: 8px; min-height: 46px; padding: 0 22px; border-radius: 999px; border: 0;
  background: var(--brand); color: var(--brand-ink); font: 600 16px/1 inherit; text-decoration: none; cursor: pointer; transition: transform .15s, box-shadow .15s; }
.btn:hover { transform: translateY(-1px); box-shadow: 0 8px 24px color-mix(in srgb, var(--brand) 35%, transparent); }
.btn.ghost { background: transparent; color: var(--ink); border: 1px solid var(--line); }
`;

export const TEMPLATES = {
  ...PLAY_TEMPLATES,
  ...MORE_TEMPLATES,
  landing: {
    name: "Landingsside", sub: "Hero, fordele, priser, FAQ og kontakt", icon: "home",
    files: () => ({
      "index.html": `<!doctype html>
<html lang="da">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Klar Rengøring – erhvervsrengøring i Midtjylland</title>
  <meta name="description" content="Fast, grundig erhvervsrengøring med faste teams og ingen binding.">
  <link rel="stylesheet" href="style.css">
</head>
<body>
  <header class="top">
    <div class="wrap bar">
      <a class="logo" href="#">Klar<span>.</span></a>
      <nav aria-label="Hovedmenu"><a href="#ydelser">Ydelser</a><a href="#priser">Priser</a><a href="#faq">FAQ</a><a class="btn" href="#kontakt">Få tilbud</a></nav>
    </div>
  </header>
  <main>
    <section class="hero">
      <div class="wrap">
        <p class="eyebrow">Erhvervsrengøring · Midtjylland</p>
        <h1>Rene kontorer.<br>Ingen bøvl.</h1>
        <p class="lead">Faste teams, fast tid og fast pris. Vi gør rent, mens I passer forretningen.</p>
        <div class="cta"><a class="btn" href="#kontakt">Få et tilbud på 24 timer</a><a class="btn ghost" href="#ydelser">Se ydelser</a></div>
      </div>
    </section>
    <section id="ydelser" class="wrap grid3">
      <article class="card"><h3>Kontorrengøring</h3><p>Ugentlig eller daglig rengøring efter jeres behov og kvalitetstjekliste.</p></article>
      <article class="card"><h3>Vinduespolering</h3><p>Ind- og udvendigt – også i højden med rent vand-system.</p></article>
      <article class="card"><h3>Hovedrengøring</h3><p>Grundig rengøring ved flytning, før indflytning eller én gang om året.</p></article>
    </section>
    <section id="priser" class="wrap">
      <h2>Priser</h2>
      <div class="grid3">
        <article class="card price"><h3>Lille kontor</h3><p class="amount">fra 1.495 kr.<small>/md.</small></p><p>Op til 150 m², 1 gang om ugen.</p></article>
        <article class="card price hot"><h3>Mellem</h3><p class="amount">fra 2.995 kr.<small>/md.</small></p><p>150–400 m², 2 gange om ugen.</p></article>
        <article class="card price"><h3>Stor</h3><p class="amount">Tilbud</p><p>Over 400 m² eller daglig rengøring.</p></article>
      </div>
    </section>
    <section id="faq" class="wrap narrow">
      <h2>Ofte stillede spørgsmål</h2>
      <details><summary>Er der binding?</summary><p>Nej, I kan opsige med en måneds varsel.</p></details>
      <details><summary>Har I forsikring?</summary><p>Ja, fuld erhvervs- og ansvarsforsikring.</p></details>
      <details><summary>Hvem har nøglerne?</summary><p>Kun jeres faste team – nøgler registreres og opbevares sikkert.</p></details>
    </section>
    <section id="kontakt" class="wrap narrow">
      <h2>Få et tilbud</h2>
      <form id="form" class="card">
        <label>Navn<input name="navn" required autocomplete="name"></label>
        <label>E-mail<input name="email" type="email" required autocomplete="email"></label>
        <label>Kvadratmeter<input name="m2" type="number" min="10" inputmode="numeric"></label>
        <button class="btn" type="submit">Send</button>
        <p id="ok" class="ok" hidden>Tak! Vi vender tilbage inden for 24 timer.</p>
      </form>
    </section>
  </main>
  <footer class="wrap foot">© <span id="year"></span> Klar Rengøring ApS · CVR 00000000</footer>
  <script src="script.js"></script>
</body>
</html>
`,
      "style.css": BASE_CSS + `
.top { position: sticky; top: 0; z-index: 10; background: color-mix(in srgb, #fff 85%, transparent); backdrop-filter: blur(10px); border-bottom: 1px solid var(--line); }
.bar { display: flex; align-items: center; justify-content: space-between; min-height: 64px; gap: 16px; }
.logo { font-weight: 800; font-size: 22px; color: var(--ink); text-decoration: none; } .logo span { color: var(--brand); }
nav { display: flex; align-items: center; gap: 18px; } nav a:not(.btn) { color: var(--ink); text-decoration: none; }
@media (max-width: 640px) { nav a:not(.btn) { display: none; } }
.hero { padding: clamp(64px, 12vw, 140px) 0; background: radial-gradient(1200px 400px at 70% 0%, #e8f0ff, transparent), var(--soft); }
.eyebrow { color: var(--brand); font-weight: 700; letter-spacing: .04em; text-transform: uppercase; font-size: 13px; }
h1 { font-size: clamp(40px, 8vw, 76px); line-height: 1.02; margin: 8px 0 16px; letter-spacing: -.02em; }
.lead { font-size: clamp(18px, 2.4vw, 22px); color: var(--muted); max-width: 560px; }
.cta { display: flex; flex-wrap: wrap; gap: 12px; margin-top: 24px; }
section { padding: 56px 0; } h2 { font-size: clamp(28px, 4vw, 40px); margin: 0 0 20px; }
.grid3 { display: grid; gap: 18px; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); }
.card { background: #fff; border: 1px solid var(--line); border-radius: var(--r); padding: 24px; box-shadow: 0 1px 2px rgba(0,0,0,.04); }
.price .amount { font-size: 30px; font-weight: 800; margin: 0; } .price small { font-size: 14px; color: var(--muted); font-weight: 500; }
.price.hot { border: 2px solid var(--brand); }
.narrow { max-width: 720px; }
details { border-bottom: 1px solid var(--line); padding: 14px 0; } summary { font-weight: 600; cursor: pointer; }
form { display: grid; gap: 14px; } label { display: grid; gap: 6px; font-weight: 600; }
input { min-height: 46px; border: 1px solid var(--line); border-radius: 12px; padding: 0 14px; font: inherit; }
.ok { color: #137333; font-weight: 600; } .foot { color: var(--muted); padding: 32px 0 48px; font-size: 14px; }
`,
      "script.js": `document.getElementById("year").textContent = new Date().getFullYear();
document.getElementById("form").addEventListener("submit", (e) => {
  e.preventDefault();
  const data = Object.fromEntries(new FormData(e.target));
  console.log("Henvendelse:", data);
  e.target.reset();
  document.getElementById("ok").hidden = false;
});
`,
    }),
  },
  firma: {
    name: "Firmaside med flere sider", sub: "Forside, ydelser, om os og kontakt", icon: "building",
    files: () => {
      const page = (title, file, body) => `<!doctype html>
<html lang="da">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${title} – Nielsen Tømrer</title>
  <link rel="stylesheet" href="css/style.css">
</head>
<body>
  <header class="top"><div class="wrap bar"><a class="logo" href="index.html">Nielsen <b>Tømrer</b></a>
    <nav aria-label="Hovedmenu">${[["index.html", "Forside"], ["ydelser.html", "Ydelser"], ["om.html", "Om os"], ["kontakt.html", "Kontakt"]].map(([h, t]) => `<a href="${h}"${h === file ? ' aria-current="page"' : ""}>${t}</a>`).join("")}</nav></div></header>
  <main class="wrap">
${body}
  </main>
  <footer class="foot"><div class="wrap">Nielsen Tømrer · Midtjylland · Tlf. 00 00 00 00</div></footer>
  <script src="js/main.js"></script>
</body>
</html>
`;
      return {
        "index.html": page("Forside", "index.html", `    <section class="hero"><h1>Solidt håndværk – til tiden</h1><p>Tilbygninger, tag, vinduer og terrasser udført efter BR18.</p><a class="btn" href="kontakt.html">Book en gratis besigtigelse</a></section>
    <section class="grid3"><article class="card"><h3>15 års erfaring</h3><p>Fra carport til hel tilbygning.</p></article><article class="card"><h3>Fast pris</h3><p>Skriftligt tilbud uden overraskelser.</p></article><article class="card"><h3>Garanti</h3><p>Medlem af byggeriets garantiordning.</p></article></section>`),
        "ydelser.html": page("Ydelser", "ydelser.html", `    <h1>Ydelser</h1>
    <div class="grid3"><article class="card"><h3>Tilbygning</h3><p>Fra tegning og byggetilladelse til nøglefærdig.</p></article><article class="card"><h3>Tag</h3><p>Nyt tag, efterisolering og ovenlys.</p></article><article class="card"><h3>Vinduer og døre</h3><p>Udskiftning med korrekt fugning og lysning.</p></article><article class="card"><h3>Terrasser</h3><p>Hårdttræ, komposit og overdækning.</p></article></div>`),
        "om.html": page("Om os", "om.html", `    <h1>Om os</h1><p>Vi er et lille, lokalt tømrerfirma med faste folk. Vi rydder op efter os og holder, hvad vi lover.</p>`),
        "kontakt.html": page("Kontakt", "kontakt.html", `    <h1>Kontakt</h1>
    <form id="kontakt" class="card form"><label>Navn<input name="navn" required></label><label>Telefon<input name="tlf" type="tel" required></label><label>Opgave<textarea name="opgave" rows="4"></textarea></label><button class="btn">Send</button><p class="ok" hidden>Tak – vi ringer inden for to hverdage.</p></form>`),
        "css/style.css": BASE_CSS.replace("--brand: #1f6feb", "--brand: #2f5d3a") + `
.top { border-bottom: 1px solid var(--line); } .bar { display: flex; align-items: center; justify-content: space-between; min-height: 64px; gap: 12px; flex-wrap: wrap; }
.logo { color: var(--ink); text-decoration: none; font-size: 20px; } nav { display: flex; gap: 16px; flex-wrap: wrap; }
nav a { color: var(--ink); text-decoration: none; padding: 6px 2px; } nav a[aria-current] { color: var(--brand); font-weight: 700; border-bottom: 2px solid var(--brand); }
main { padding: 40px 0 64px; } h1 { font-size: clamp(32px, 6vw, 56px); line-height: 1.05; }
.hero { padding: 48px 0 32px; } .hero p { font-size: 20px; color: var(--muted); }
.grid3 { display: grid; gap: 18px; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); margin-top: 24px; }
.card { border: 1px solid var(--line); border-radius: var(--r); padding: 22px; background: #fff; }
.form { display: grid; gap: 14px; max-width: 560px; } label { display: grid; gap: 6px; font-weight: 600; }
input, textarea { border: 1px solid var(--line); border-radius: 12px; padding: 12px 14px; font: inherit; } .ok { color: #137333; font-weight: 600; }
.foot { background: var(--soft); padding: 28px 0; color: var(--muted); }
`,
        "js/main.js": `const form = document.getElementById("kontakt");
form?.addEventListener("submit", (e) => { e.preventDefault(); form.reset(); form.querySelector(".ok").hidden = false; });
`,
      };
    },
  },
  react: {
    name: "React-app", sub: "Komponenter, tilstand, npm-pakker – uden build", icon: "code",
    files: () => ({
      "index.html": `<!doctype html>
<html lang="da">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Opgaver</title>
  <link rel="stylesheet" href="styles.css">
</head>
<body>
  <div id="root"></div>
  <script type="module" src="src/main.jsx"></script>
</body>
</html>
`,
      "src/main.jsx": `import React from "react";
import { createRoot } from "react-dom/client";
import App from './App.jsx';

createRoot(document.getElementById("root")).render(<App />);
`,
      "src/App.jsx": `import React, { useEffect, useState } from "react";
import TaskItem from './TaskItem.jsx';

const KEY = "opgaver";
const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch { return []; } };

export default function App() {
  const [tasks, setTasks] = useState(load);
  const [text, setText] = useState("");
  const [filter, setFilter] = useState("alle");
  useEffect(() => { localStorage.setItem(KEY, JSON.stringify(tasks)); }, [tasks]);

  const add = (e) => {
    e.preventDefault();
    if (!text.trim()) return;
    setTasks([{ id: Date.now().toString(36) + Math.random().toString(36).slice(2), text: text.trim(), done: false }, ...tasks]);
    setText("");
  };
  const shown = tasks.filter((t) => filter === "alle" || (filter === "aktive" ? !t.done : t.done));
  const left = tasks.filter((t) => !t.done).length;

  return (
    <main className="app">
      <h1>Opgaver</h1>
      <form onSubmit={add} className="add">
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Ny opgave…" aria-label="Ny opgave" />
        <button>Tilføj</button>
      </form>
      <div className="filters" role="tablist">
        {["alle", "aktive", "færdige"].map((f) => (
          <button key={f} role="tab" aria-selected={filter === f} onClick={() => setFilter(f)}>{f}</button>
        ))}
      </div>
      <ul className="list">
        {shown.map((t) => (
          <TaskItem key={t.id} task={t}
            onToggle={() => setTasks(tasks.map((x) => (x.id === t.id ? { ...x, done: !x.done } : x)))}
            onDelete={() => setTasks(tasks.filter((x) => x.id !== t.id))} />
        ))}
      </ul>
      <p className="muted">{left} tilbage</p>
    </main>
  );
}
`,
      "src/TaskItem.jsx": `import React from "react";

export default function TaskItem({ task, onToggle, onDelete }) {
  return (
    <li className={task.done ? "done" : ""}>
      <label><input type="checkbox" checked={task.done} onChange={onToggle} /> {task.text}</label>
      <button onClick={onDelete} aria-label={"Slet " + task.text}>×</button>
    </li>
  );
}
`,
      "styles.css": `* { box-sizing: border-box; }
body { margin: 0; font: 16px/1.5 system-ui, -apple-system, sans-serif; background: #f4f6fb; color: #151a23; }
.app { max-width: 560px; margin: 0 auto; padding: 32px 20px; }
h1 { font-size: 36px; margin: 0 0 16px; }
.add { display: flex; gap: 8px; } .add input { flex: 1; min-height: 48px; border: 1px solid #d9deea; border-radius: 12px; padding: 0 14px; font: inherit; }
button { min-height: 44px; border: 0; border-radius: 12px; padding: 0 16px; background: #4f46e5; color: #fff; font: 600 15px/1 inherit; cursor: pointer; }
.filters { display: flex; gap: 6px; margin: 16px 0; } .filters button { background: #e6e9f2; color: #151a23; text-transform: capitalize; }
.filters button[aria-selected="true"] { background: #151a23; color: #fff; }
.list { list-style: none; padding: 0; margin: 0; display: grid; gap: 8px; }
.list li { display: flex; align-items: center; justify-content: space-between; background: #fff; border-radius: 12px; padding: 10px 12px; box-shadow: 0 1px 2px rgba(0,0,0,.06); }
.list li.done label { text-decoration: line-through; color: #8a93a6; } .list li button { background: transparent; color: #8a93a6; font-size: 22px; }
.muted { color: #6b7385; }
`,
    }),
  },
  spil: {
    name: "Spil", sub: "Canvas-spil med point, niveauer og touch", icon: "spark",
    files: () => ({
      "index.html": `<!doctype html>
<html lang="da">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, user-scalable=no">
  <title>Stjernefanger</title>
  <link rel="stylesheet" href="style.css">
</head>
<body>
  <canvas id="game" aria-label="Spil: fang de faldende stjerner"></canvas>
  <div class="hud"><span id="score">0</span><span id="best"></span></div>
  <div id="menu" class="menu"><h1>Stjernefanger</h1><p>Fang stjernerne – undgå bomberne.<br>Træk med fingeren eller brug ← →.</p><button id="start">Start</button></div>
  <script type="module" src="game.js"></script>
</body>
</html>
`,
      "style.css": `html, body { margin: 0; height: 100%; overflow: hidden; background: #0b1020; color: #fff; font-family: system-ui, sans-serif; touch-action: none; }
canvas { display: block; width: 100vw; height: 100vh; }
.hud { position: fixed; top: 12px; left: 16px; right: 16px; display: flex; justify-content: space-between; font: 700 22px/1 system-ui; text-shadow: 0 2px 8px #000; pointer-events: none; }
.menu { position: fixed; inset: 0; display: grid; place-content: center; text-align: center; background: rgba(5, 8, 20, .72); gap: 8px; }
.menu h1 { font-size: 44px; margin: 0; } .menu button { margin-top: 12px; font: 700 20px/1 system-ui; padding: 16px 36px; border: 0; border-radius: 999px; background: #ffd34d; color: #111; cursor: pointer; }
`,
      "game.js": `const cv = document.getElementById("game"), ctx = cv.getContext("2d");
const $score = document.getElementById("score"), $best = document.getElementById("best"), menu = document.getElementById("menu");
let W, H, player, items, score, lives, speed, running = false, last = 0, spawn = 0;
const best = () => Number(localStorage.getItem("best") || 0);

function resize() { const d = devicePixelRatio || 1; W = innerWidth; H = innerHeight; cv.width = W * d; cv.height = H * d; ctx.setTransform(d, 0, 0, d, 0, 0); }
addEventListener("resize", resize); resize();

function start() {
  player = { x: W / 2, w: 90, h: 16 }; items = []; score = 0; lives = 3; speed = 160; running = true; menu.hidden = true; last = performance.now();
  requestAnimationFrame(loop);
}
function end() {
  running = false; if (score > best()) localStorage.setItem("best", score);
  menu.hidden = false; menu.querySelector("h1").textContent = "Spillet er slut – " + score + " point"; document.getElementById("start").textContent = "Spil igen";
}
function loop(t) {
  if (!running) return;
  const dt = Math.min(0.05, (t - last) / 1000); last = t;
  spawn -= dt; if (spawn <= 0) { spawn = Math.max(0.25, 0.9 - score / 120); items.push({ x: 20 + Math.random() * (W - 40), y: -20, bomb: Math.random() < 0.18, r: 14 }); }
  speed += dt * 4;
  for (const it of items) it.y += speed * dt * (it.bomb ? 1.15 : 1);
  const py = H - 60;
  items = items.filter((it) => {
    if (it.y > py - it.r && it.y < py + 20 && Math.abs(it.x - player.x) < player.w / 2 + it.r) {
      if (it.bomb) { lives--; if (lives <= 0) end(); } else score++;
      return false;
    }
    if (it.y > H + 30) { if (!it.bomb) { lives--; if (lives <= 0) end(); } return false; }
    return true;
  });
  draw(py);
  requestAnimationFrame(loop);
}
function draw(py) {
  ctx.clearRect(0, 0, W, H);
  for (let i = 0; i < 60; i++) { ctx.fillStyle = "rgba(255,255,255," + ((i * 37) % 10) / 30 + ")"; ctx.fillRect((i * 97) % W, (i * 53 + performance.now() / 40) % H, 2, 2); }
  for (const it of items) {
    ctx.beginPath(); ctx.arc(it.x, it.y, it.r, 0, Math.PI * 2);
    ctx.fillStyle = it.bomb ? "#ff4d6d" : "#ffd34d"; ctx.shadowColor = ctx.fillStyle; ctx.shadowBlur = 18; ctx.fill(); ctx.shadowBlur = 0;
  }
  ctx.fillStyle = "#7cc4ff"; ctx.beginPath(); ctx.roundRect(player.x - player.w / 2, py, player.w, player.h, 8); ctx.fill();
  $score.textContent = score + " ★"; $best.textContent = "❤".repeat(Math.max(0, lives)) + "  Bedst: " + Math.max(best(), score);
}
const move = (x) => { if (player) player.x = Math.max(player.w / 2, Math.min(W - player.w / 2, x)); };
addEventListener("pointermove", (e) => move(e.clientX));
addEventListener("pointerdown", (e) => move(e.clientX));
addEventListener("keydown", (e) => { if (e.key === "ArrowLeft") move(player.x - 40); if (e.key === "ArrowRight") move(player.x + 40); });
document.getElementById("start").onclick = start;
$best.textContent = "Bedst: " + best();
`,
    }),
  },
  pwa: {
    name: "App (PWA)", sub: "Installérbar app med offline og data", icon: "box",
    files: () => ({
      "index.html": `<!doctype html>
<html lang="da">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <meta name="theme-color" content="#0f766e">
  <title>Timer – tidsregistrering</title>
  <link rel="manifest" href="manifest.webmanifest">
  <link rel="stylesheet" href="app.css">
</head>
<body>
  <header class="head"><h1>Timer</h1><span id="sum" class="sum"></span></header>
  <main>
    <form id="add" class="card">
      <label>Kunde<input name="kunde" required list="kunder" autocomplete="off"></label>
      <datalist id="kunder"></datalist>
      <div class="row"><label>Timer<input name="timer" type="number" step="0.25" min="0.25" required inputmode="decimal"></label>
        <label>Dato<input name="dato" type="date" required></label></div>
      <label>Note<input name="note"></label>
      <button>Registrér</button>
    </form>
    <ul id="list" class="list"></ul>
  </main>
  <script type="module" src="app.js"></script>
</body>
</html>
`,
      "app.js": `const KEY = "timer.v1";
const $ = (s) => document.querySelector(s);
let rows = JSON.parse(localStorage.getItem(KEY) || "[]");
const form = $("#add");
form.dato.valueAsDate = new Date();

function save() { localStorage.setItem(KEY, JSON.stringify(rows)); render(); }
function render() {
  const fmt = new Intl.NumberFormat("da-DK", { maximumFractionDigits: 2 });
  $("#sum").textContent = fmt.format(rows.reduce((n, r) => n + r.timer, 0)) + " t i alt";
  $("#kunder").innerHTML = [...new Set(rows.map((r) => r.kunde))].map((k) => \`<option value="\${k}">\`).join("");
  $("#list").innerHTML = rows.map((r, i) => \`<li><div><b>\${r.kunde}</b><small>\${new Date(r.dato).toLocaleDateString("da-DK")} \${r.note ? "· " + r.note : ""}</small></div>
    <span>\${fmt.format(r.timer)} t</span><button data-i="\${i}" aria-label="Slet">×</button></li>\`).join("") || "<li class='empty'>Ingen registreringer endnu</li>";
}
form.addEventListener("submit", (e) => {
  e.preventDefault();
  const d = Object.fromEntries(new FormData(form));
  rows.unshift({ kunde: d.kunde.trim(), timer: Number(d.timer), dato: d.dato, note: d.note.trim() });
  form.reset(); form.dato.valueAsDate = new Date(); save();
});
$("#list").addEventListener("click", (e) => { const b = e.target.closest("[data-i]"); if (b) { rows.splice(+b.dataset.i, 1); save(); } });
render();
if ("serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("sw.js").catch(() => {});
`,
      "app.css": `* { box-sizing: border-box; }
body { margin: 0; font: 16px/1.5 system-ui, -apple-system, sans-serif; background: #f1f5f4; color: #10201d; padding-bottom: env(safe-area-inset-bottom); }
.head { position: sticky; top: 0; display: flex; justify-content: space-between; align-items: center; padding: calc(12px + env(safe-area-inset-top)) 18px 12px; background: #0f766e; color: #fff; }
.head h1 { margin: 0; font-size: 22px; } .sum { font-weight: 700; }
main { max-width: 640px; margin: 0 auto; padding: 16px; }
.card { background: #fff; border-radius: 18px; padding: 16px; display: grid; gap: 12px; box-shadow: 0 1px 3px rgba(0,0,0,.08); }
label { display: grid; gap: 4px; font-weight: 600; font-size: 14px; } .row { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
input { min-height: 46px; border: 1px solid #cfdcd9; border-radius: 12px; padding: 0 12px; font: inherit; }
button { min-height: 48px; border: 0; border-radius: 12px; background: #0f766e; color: #fff; font: 700 16px/1 inherit; }
.list { list-style: none; padding: 0; margin: 16px 0; display: grid; gap: 8px; }
.list li { display: flex; align-items: center; gap: 12px; background: #fff; border-radius: 14px; padding: 12px 14px; }
.list li div { flex: 1; display: grid; } .list small { color: #5d6f6b; } .list li button { min-height: 36px; width: 36px; background: #e8efed; color: #10201d; }
.empty { justify-content: center; color: #5d6f6b; }
`,
      "manifest.webmanifest": `{
  "name": "Timer – tidsregistrering",
  "short_name": "Timer",
  "start_url": "./",
  "display": "standalone",
  "background_color": "#f1f5f4",
  "theme_color": "#0f766e",
  "icons": [{ "src": "icon.svg", "sizes": "any", "type": "image/svg+xml" }]
}
`,
      "icon.svg": `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" rx="112" fill="#0f766e"/><circle cx="256" cy="272" r="150" fill="none" stroke="#fff" stroke-width="36"/><path d="M256 272V180M256 272l64 40" stroke="#fff" stroke-width="36" stroke-linecap="round"/></svg>
`,
      "sw.js": `const CACHE = "timer-v1";
const FILES = ["./", "index.html", "app.js", "app.css", "manifest.webmanifest", "icon.svg"];
self.addEventListener("install", (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES))));
self.addEventListener("fetch", (e) => e.respondWith(caches.match(e.request).then((r) => r || fetch(e.request))));
`,
    }),
  },
  dashboard: {
    name: "Dashboard", sub: "Nøgletal og grafer (Chart.js)", icon: "chart",
    files: () => ({
      "index.html": `<!doctype html>
<html lang="da">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Salgsoverblik</title>
  <link rel="stylesheet" href="style.css">
</head>
<body>
  <main class="wrap">
    <h1>Salgsoverblik</h1>
    <section class="kpis" id="kpis"></section>
    <section class="card"><h2>Omsætning pr. måned</h2><canvas id="chart" height="120"></canvas></section>
  </main>
  <script type="module" src="main.js"></script>
</body>
</html>
`,
      "main.js": `import Chart from "chart.js/auto";

const months = ["Jan", "Feb", "Mar", "Apr", "Maj", "Jun", "Jul", "Aug", "Sep", "Okt", "Nov", "Dec"];
const sales = [182, 195, 210, 240, 236, 268, 250, 281, 302, 318, 340, 365].map((x) => x * 1000);
const kr = new Intl.NumberFormat("da-DK", { style: "currency", currency: "DKK", maximumFractionDigits: 0 });
const total = sales.reduce((a, b) => a + b, 0);
const growth = ((sales.at(-1) - sales[0]) / sales[0]) * 100;

document.getElementById("kpis").innerHTML = [
  ["Omsætning i år", kr.format(total)],
  ["Bedste måned", months[sales.indexOf(Math.max(...sales))]],
  ["Vækst jan → dec", growth.toFixed(0) + " %"],
].map(([l, v]) => \`<div class="card kpi"><small>\${l}</small><b>\${v}</b></div>\`).join("");

new Chart(document.getElementById("chart"), {
  type: "line",
  data: { labels: months, datasets: [{ label: "Omsætning", data: sales, borderColor: "#2563eb", backgroundColor: "rgba(37,99,235,.12)", fill: true, tension: 0.35 }] },
  options: { plugins: { legend: { display: false } }, scales: { y: { ticks: { callback: (v) => kr.format(v) } } } },
});
`,
      "style.css": `body { margin: 0; font: 15px/1.5 system-ui, sans-serif; background: #f5f7fb; color: #121826; }
.wrap { max-width: 1100px; margin: 0 auto; padding: 28px 18px; } h1 { margin: 0 0 18px; }
.kpis { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 14px; margin-bottom: 14px; }
.card { background: #fff; border-radius: 16px; padding: 18px; box-shadow: 0 1px 3px rgba(16,24,40,.08); }
.kpi small { color: #667085; } .kpi b { display: block; font-size: 26px; margin-top: 4px; } h2 { font-size: 16px; margin: 0 0 12px; }
`,
    }),
  },
  shop: {
    name: "Webshop", sub: "Produkter, kurv og bestilling", icon: "tag",
    files: () => ({
      "index.html": `<!doctype html>
<html lang="da">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Værkstedet – værktøj og materialer</title>
  <link rel="stylesheet" href="style.css">
</head>
<body>
  <header class="top"><div class="wrap bar"><b class="logo">Værkstedet</b><button id="cartBtn" class="cartbtn" aria-label="Kurv">Kurv <span id="count">0</span></button></div></header>
  <main class="wrap"><h1>Udvalgte varer</h1><div id="grid" class="grid"></div></main>
  <aside id="cart" class="cart" hidden aria-label="Kurv"><div class="cart-head"><h2>Kurv</h2><button id="close" aria-label="Luk">×</button></div>
    <ul id="lines"></ul><p class="total">I alt: <b id="total">0 kr.</b></p><button id="checkout" class="buy">Bestil</button><p id="thanks" hidden>Tak for bestillingen!</p></aside>
  <script type="module" src="shop.js"></script>
</body>
</html>
`,
      "products.js": `export const products = [
  { id: "hammer", name: "Tømrerhammer 600 g", price: 249, color: "#e8b04b" },
  { id: "vinkel", name: "Vinkel 300 mm", price: 129, color: "#7aa5d8" },
  { id: "skruer", name: "Terrasseskruer 250 stk.", price: 199, color: "#9bc59d" },
  { id: "saeg", name: "Japansk sav", price: 339, color: "#d88f7a" },
  { id: "lim", name: "Trælim D3 750 ml", price: 89, color: "#c7a6e0" },
  { id: "tommestok", name: "Tommestok 2 m", price: 69, color: "#f0d36b" },
];
`,
      "shop.js": `import { products } from "./products.js";
const kr = (n) => n.toLocaleString("da-DK") + " kr.";
let cart = JSON.parse(localStorage.getItem("kurv") || "{}");
const $ = (s) => document.querySelector(s);

$("#grid").innerHTML = products.map((p) => \`<article class="item"><div class="img" style="background:\${p.color}"></div>
  <h3>\${p.name}</h3><p>\${kr(p.price)}</p><button data-add="\${p.id}">Læg i kurv</button></article>\`).join("");

function render() {
  localStorage.setItem("kurv", JSON.stringify(cart));
  const lines = Object.entries(cart).map(([id, n]) => ({ ...products.find((p) => p.id === id), n }));
  $("#count").textContent = lines.reduce((a, l) => a + l.n, 0);
  $("#lines").innerHTML = lines.map((l) => \`<li><span>\${l.name} × \${l.n}</span><span>\${kr(l.price * l.n)}</span><button data-del="\${l.id}" aria-label="Fjern">−</button></li>\`).join("") || "<li>Kurven er tom</li>";
  $("#total").textContent = kr(lines.reduce((a, l) => a + l.price * l.n, 0));
}
document.addEventListener("click", (e) => {
  const a = e.target.closest("[data-add]"), d = e.target.closest("[data-del]");
  if (a) { cart[a.dataset.add] = (cart[a.dataset.add] || 0) + 1; render(); }
  if (d) { if (--cart[d.dataset.del] <= 0) delete cart[d.dataset.del]; render(); }
});
$("#cartBtn").onclick = () => ($("#cart").hidden = false);
$("#close").onclick = () => ($("#cart").hidden = true);
$("#checkout").onclick = () => { if (!Object.keys(cart).length) return; cart = {}; render(); $("#thanks").hidden = false; };
render();
`,
      "style.css": `* { box-sizing: border-box; } body { margin: 0; font: 16px/1.5 system-ui, sans-serif; color: #1a1d23; background: #faf8f5; }
.wrap { width: min(1100px, 100% - 32px); margin: 0 auto; } .top { background: #1a1d23; color: #fff; }
.bar { display: flex; justify-content: space-between; align-items: center; min-height: 60px; } .logo { font-size: 20px; }
.cartbtn { background: #f0b429; border: 0; border-radius: 999px; padding: 10px 16px; font-weight: 700; cursor: pointer; }
.grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); gap: 16px; margin-bottom: 48px; }
.item { background: #fff; border-radius: 16px; padding: 14px; box-shadow: 0 1px 3px rgba(0,0,0,.07); } .img { aspect-ratio: 4/3; border-radius: 12px; }
.item h3 { font-size: 16px; margin: 10px 0 0; } .item button, .buy { width: 100%; min-height: 44px; border: 0; border-radius: 12px; background: #1a1d23; color: #fff; font-weight: 700; cursor: pointer; }
.cart { position: fixed; top: 0; right: 0; bottom: 0; width: min(380px, 100%); background: #fff; padding: 18px; box-shadow: -10px 0 40px rgba(0,0,0,.2); display: flex; flex-direction: column; }
.cart[hidden] { display: none; }
.cart-head { display: flex; justify-content: space-between; align-items: center; } .cart-head button { font-size: 28px; background: none; border: 0; cursor: pointer; }
#lines { list-style: none; padding: 0; flex: 1; overflow: auto; } #lines li { display: flex; justify-content: space-between; gap: 8px; padding: 8px 0; border-bottom: 1px solid #eee; }
#lines button { border: 0; background: #eee; border-radius: 8px; width: 30px; } .total { font-size: 18px; }
`,
    }),
  },
  tom: {
    name: "Tom side", sub: "Start helt fra bunden", icon: "file",
    files: () => ({
      "index.html": `<!doctype html>
<html lang="da">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Ny side</title>
  <link rel="stylesheet" href="style.css">
</head>
<body>
  <main>
    <h1>Hej verden</h1>
    <p>Beskriv i chatten, hvad siden skal være – så bygger Jarvis den.</p>
  </main>
  <script src="script.js"></script>
</body>
</html>
`,
      "style.css": `body { margin: 0; min-height: 100vh; display: grid; place-items: center; font: 18px/1.6 system-ui, sans-serif; background: #f6f7fb; color: #111827; text-align: center; padding: 24px; }\n`,
      "script.js": `console.log("Klar");\n`,
    }),
  },
};

export function newProject(name, template = "tom") {
  const t = TEMPLATES[template] || TEMPLATES.tom, files = t.files();
  ensureFx(files);
  return { id: "w" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), name: String(name || t.name).slice(0, 80), kind: "web",
    type: kindOf(template), template, files, versions: [], checkpoints: [], chat: [], createdAt: Date.now(), updatedAt: Date.now() };
}
