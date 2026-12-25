// Webstudie – stil på hele siden (rene funktioner). Temaet ligger i én fil, tema.css, og kan skiftes eller fjernes igen:
//  - sidens egne farvevariabler (--bg, --brand …) genkendes på navnet og får temaets værdier
//  - faste lyse flader og mørke tekstfarver i CSS'en bliver til var(--jx-…, <den gamle værdi>), så mørke temaer også kan læses
// Skrifterne er telefonens/computerens egne: hurtigt, og der sendes ingen data om besøgende til andre.
export const THEME_FILE = "tema.css";

export const THEMES = [
  { id: "skov", label: "Skov", bg: "#f4f6f1", card: "#ffffff", soft: "#e6ece0", ink: "#17231c", muted: "#55635a", line: "#d3dccd", brand: "#1f6b45", hot: "#f0a35e" },
  { id: "hav", label: "Hav", bg: "#f2f8fb", card: "#ffffff", soft: "#dfeff6", ink: "#0d2433", muted: "#4c6473", line: "#cbe0ea", brand: "#0a6a93", hot: "#ffb86b" },
  { id: "teglsten", label: "Teglsten", bg: "#fbf6f2", card: "#ffffff", soft: "#f3e4da", ink: "#2b1a14", muted: "#6d574d", line: "#e6d3c7", brand: "#a8401f", hot: "#f2b33d" },
  { id: "blomme", label: "Blomme", bg: "#faf5fa", card: "#ffffff", soft: "#f0e2ef", ink: "#2a1329", muted: "#684f67", line: "#e2cde0", brand: "#7d2a78", hot: "#ff9d7a" },
  { id: "kontor", label: "Kontor", bg: "#ffffff", card: "#ffffff", soft: "#f0f3f7", ink: "#121820", muted: "#525d6b", line: "#dbe1e9", brand: "#1a56c4", hot: "#ffb020" },
  { id: "sorthvid", label: "Sort og hvid", bg: "#ffffff", card: "#ffffff", soft: "#efefef", ink: "#0a0a0a", muted: "#555555", line: "#d6d6d6", brand: "#0a0a0a", hot: "#ffd400" },
  { id: "guld", label: "Sort og guld", dark: true, bg: "#0f0e0b", card: "#1b1914", soft: "#24211a", ink: "#f6f1e4", muted: "#b5ac97", line: "#3a3528", brand: "#8c6a1d", hot: "#e3bd5b" },
  { id: "nat", label: "Nat", dark: true, bg: "#0e1424", card: "#182138", soft: "#1f2a46", ink: "#edf1fb", muted: "#a6b1cc", line: "#2e3b5c", brand: "#3f5fe0", hot: "#6fe0c8" },
  { id: "neon", label: "Neon", dark: true, bg: "#130b1f", card: "#20132f", soft: "#2a1a3d", ink: "#f7efff", muted: "#bda9d3", line: "#43305c", brand: "#a42fd6", hot: "#4df0b4" },
  { id: "graafit", label: "Grafit", dark: true, bg: "#17191b", card: "#212427", soft: "#2a2e32", ink: "#f0f2f3", muted: "#a9b0b6", line: "#3b4146", brand: "#c2410c", hot: "#fdba74" },
];
export const FONTS = [
  { id: "egen", label: "Sidens egen" },
  { id: "ren", label: "Ren", body: '"Helvetica Neue", Helvetica, Arial, sans-serif' },
  { id: "venlig", label: "Venlig", body: '"Avenir Next", Avenir, "Segoe UI", system-ui, sans-serif' },
  { id: "rund", label: "Rund", body: 'ui-rounded, "SF Pro Rounded", "Arial Rounded MT Bold", "Nunito", system-ui, sans-serif' },
  { id: "klassisk", label: "Klassisk", body: '"Avenir Next", Avenir, "Segoe UI", system-ui, sans-serif', head: '"Iowan Old Style", Palatino, "Book Antiqua", Georgia, serif' },
  { id: "avis", label: "Avis", body: 'Charter, "Bitstream Charter", Cambria, Georgia, serif', head: 'Didot, "Bodoni MT", "Playfair Display", Georgia, serif' },
  { id: "teknisk", label: "Teknisk", body: '"Helvetica Neue", Helvetica, Arial, sans-serif', head: 'ui-monospace, "SF Mono", Menlo, Consolas, monospace' },
];
export const RADII = [{ id: "egen", label: "Sidens egne" }, { id: "0", label: "Skarpe", px: 0 }, { id: "10", label: "Bløde", px: 10 }, { id: "26", label: "Runde", px: 26 }];

const rgb = (h) => { let x = h.replace("#", ""); if (x.length < 6) x = [...x.slice(0, 3)].map((c) => c + c).join(""); return [0, 2, 4].map((i) => parseInt(x.slice(i, i + 2), 16)); };
export const lum = (h) => { const [r, g, b] = rgb(h).map((v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
export const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

const ROLES = [
  ["brandInk", /^(brand|primary|accent|btn|button)-?(ink|text|fg|contrast)$|^on-(brand|primary|accent)$/], ["muted", /muted|dim|subtle|secondary-text|text-(2|light|soft|secondary)|gr[ae]y$/],
  ["line", /line|border|divider|stroke/], ["card", /card|panel|surface/], ["soft", /soft|bg-?(2|alt|soft|light)|section|track/], ["hot", /hot|accent-?2|secondary|highlight|gold/],
  ["bg", /^(color-)?(bg|background|paper|page|base)$/], ["ink", /^(color-)?(ink|text|fg|foreground|body|heading|dark)$/], ["brand", /brand|primary|accent|main|theme/], ["radius", /^(r|radius|rounded|border-radius)(-\w+)?$/],
];
/** "--color-primary" → "brand". border-radius skal ikke tolkes som en streg-farve. */
export function roleOf(name, value = "") {
  const n = String(name).replace(/^--/, "").toLowerCase();
  if (/radius|rounded|^r(-|$)/.test(n)) return "radius";
  if (!/^\s*(#|rgb|hsl|oklch|white|black)/i.test(value)) return null;
  return ROLES.find(([, rx]) => rx.test(n))?.[0] || null;
}
const own = (p) => p === THEME_FILE || p === "fx.css" || p === "sektioner.css";
/** Alle farvevariabler i projektets CSS (også i <style>). */
export function cssVars(files) {
  const out = new Map();
  for (const [p, v] of Object.entries(files)) {
    if (own(p) || !/\.(css|scss|html?)$/i.test(p)) continue;
    for (const m of String(v).matchAll(/(--[\w-]+)\s*:\s*([^;}{]+)/g)) if (!/^--(fx|jx)-/.test(m[1]) && !out.has(m[1])) out.set(m[1], m[2].trim());
  }
  return out;
}
const HEX = /#(?:[0-9a-f]{6}|[0-9a-f]{3})\b|\bwhite\b/gi, toHex = (c) => (/white/i.test(c) ? "#ffffff" : c);
/** Gør faste farver klar til tema. Uden tema ser siden ud præcis som før (den gamle værdi står som reserve). */
export function tokenize(css) {
  return String(css).replace(/([{;]\s*|^\s*)(background(?:-color)?|color)(\s*:\s*)([^;{}]+)/gim, (all, a, prop, c, val) => {
    if (/--jx-|url\(/.test(val)) return all;
    if (prop.toLowerCase() === "color") { const v = val.trim(); return /^#[0-9a-f]{3,6}$/i.test(v) && lum(v) < 0.06 ? `${a}${prop}${c}var(--jx-ink, ${v})` : all; }
    return a + prop + c + val.replace(HEX, (h) => { const L = lum(toHex(h)); return L > 0.93 ? `var(--jx-card, ${h})` : L > 0.7 ? `var(--jx-soft, ${h})` : h; });
  });
}
/** En regel med både sin egen mørke tekst og sin egen farvede baggrund er et par, der skal følges ad. */
function tokenizeSafe(css) {
  return String(css).replace(/\{([^{}]*)\}/g, (all, body) => {
    if (/--[\w-]+\s*:/.test(body)) return all;                                   // :root m.m. styres via variablerne
    const fixedText = /(?:^|[;\s])color\s*:\s*(#[0-9a-f]{3,6}|white|black)/i.exec(body)?.[1], bg = /background(?:-color)?\s*:\s*([^;]+)/i.exec(body)?.[1] || "";
    const lit = bg.match(HEX)?.[0];
    if (fixedText && bg && !(lit && lum(toHex(lit)) > 0.7 && fixedText[0] === "#" && lum(fixedText) < 0.06)) return all;
    return "{" + tokenize(";" + body).slice(1) + "}";
  });
}

export function themeState(files) {
  const m = String(files[THEME_FILE] || "").match(/^\/\* tema: ([\w-]*);([\w-]*);([\w-]*) \*\//);
  return { theme: m?.[1] || "egen", font: m?.[2] || "egen", radius: m?.[3] || "egen" };
}
/** Kan farverne skiftes? Kræver, at siden bruger mindst en baggrunds- eller mærkefarve som variabel. */
export const canTheme = (files) => [...cssVars(files)].some(([k, v]) => ["bg", "brand"].includes(roleOf(k, v)));

/** Lægger stilen på. Ændrer files; returnerer true, hvis noget blev ændret. */
export function applyTheme(files, state) {
  const s = { ...themeState(files), ...state }, before = JSON.stringify(files);
  const t = THEMES.find((x) => x.id === s.theme), f = FONTS.find((x) => x.id === s.font), r = RADII.find((x) => x.id === s.radius);
  if (!t && !f?.body && r?.px == null) {
    delete files[THEME_FILE];
    for (const p of Object.keys(files)) if (/\.html?$/i.test(p)) files[p] = files[p].replace(/[ \t]*<link[^>]*tema\.css[^>]*>\n?/g, "");
    return JSON.stringify(files) !== before;
  }
  const vars = [];
  for (const [k, v] of cssVars(files)) {
    const role = roleOf(k, v);
    if (role === "radius") { if (r?.px != null && /^[\d.]+(px|rem|em)?$/.test(v)) vars.push(`${k}: ${r.px}px`); } else if (t && role) vars.push(`${k}: ${role === "brandInk" ? "#ffffff" : t[role]}`);
  }
  if (t) vars.push(`--jx-card: ${t.card}`, `--jx-soft: ${t.soft}`, `--jx-ink: ${t.ink}`, `--jx-bg: ${t.bg}`, `--jx-muted: ${t.muted}`, `--jx-line: ${t.line}`, `--jx-brand: ${t.brand}`, `--jx-hot: ${t.hot}`, `--fx-a: ${t.brand}`, `--fx-b: ${t.hot}`, `--fx-c: ${t.soft}`, `--fx-bar: ${t.hot}`, `color-scheme: ${t.dark ? "dark" : "light"}`);
  if (r?.px != null) vars.push(`--jx-r: ${r.px}px`);
  files[THEME_FILE] = `/* tema: ${t?.id || "egen"};${f?.id || "egen"};${r?.id || "egen"} */\n:root:root {\n${vars.map((x) => `  ${x};`).join("\n")}\n}\n`
    + (t ? `html, body { background-color: ${t.bg}; color: ${t.ink}; }\n` : "")
    + (f?.body ? `body, button, input, select, textarea { font-family: ${f.body}; }\n${f.head ? `h1, h2, h3, .logo { font-family: ${f.head}; }\n` : "h1, h2, h3 { font-family: inherit; }\n"}` : "");
  if (t) for (const p of Object.keys(files)) {
    if (own(p)) continue;
    if (/\.css$/i.test(p)) files[p] = tokenizeSafe(files[p]);
    else if (/\.html?$/i.test(p)) files[p] = files[p].replace(/(<style\b[^>]*>)([\s\S]*?)(<\/style>)/gi, (m, a, c, b) => a + tokenizeSafe(c) + b);
  }
  for (const p of Object.keys(files).filter((k) => /\.html?$/i.test(k))) {
    const link = `<link rel="stylesheet" href="${"../".repeat(p.split("/").length - 1)}${THEME_FILE}">`;
    let h = files[p].replace(/[ \t]*<link[^>]*tema\.css[^>]*>\n?/g, "");
    h = /<\/head>/i.test(h) ? h.replace(/<\/head>/i, () => `  ${link}\n</head>`) : link + "\n" + h;   // sidst i <head>, så temaet vinder
    files[p] = h;
  }
  return JSON.stringify(files) !== before;
}
