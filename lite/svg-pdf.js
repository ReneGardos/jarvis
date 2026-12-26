// SVG → vektor-PDF i rigtig målestok. Virker uden net, uden udskriftsvindue og uden DOM (kan testes i node).
// Dækker det, Jarvis' tegninger bruger: rect, line, polyline, polygon, circle, ellipse, path, text/tspan, g, pattern, clipPath,
// image (JPEG/rå RGB), stiplede linjer, gennemsigtighed og transform. Ark angives i mm; 1 mm på arket er 1 mm på papiret.

const MM = 72 / 25.4;

// ---------------- Lille XML-læser ----------------
const ENT = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
const unent = (s) => s.replace(/&(#x?[0-9a-f]+|\w+);/gi, (a, e) => (e[0] === "#" ? String.fromCodePoint(e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : +e.slice(1)) : ENT[e] ?? a));
/** SVG-tekst → træ af { tag, a, kids } og tekstnoder { text }. */
export function parseSVG(src) {
  const root = { tag: "#root", a: {}, kids: [] }, stack = [root], re = /<!--[\s\S]*?-->|<\/([\w:-]+)\s*>|<([\w:-]+)((?:\s+[\w:-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g;
  let m;
  while ((m = re.exec(src))) {
    const top = stack[stack.length - 1];
    if (m[5] != null) { if (m[5].trim() || top.tag === "text" || top.tag === "tspan") top.kids.push({ text: unent(m[5]) }); continue; }
    if (m[1]) { if (stack.length > 1) stack.pop(); continue; }
    if (!m[2]) continue;
    const a = {}; for (const q of m[3].matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) a[q[1]] = unent(q[2] ?? q[3] ?? "");
    if (a.style) for (const d of a.style.split(";")) { const [k, v] = d.split(":"); if (v) a[k.trim()] ??= v.trim(); }
    const n = { tag: m[2], a, kids: [] }; top.kids.push(n); if (!m[4]) stack.push(n);
  }
  return root;
}

// ---------------- Matricer, farver, tal ----------------
const mul = (A, B) => [A[0] * B[0] + A[2] * B[1], A[1] * B[0] + A[3] * B[1], A[0] * B[2] + A[2] * B[3], A[1] * B[2] + A[3] * B[3], A[0] * B[4] + A[2] * B[5] + A[4], A[1] * B[4] + A[3] * B[5] + A[5]];
const n = (v) => { const s = (Math.abs(v) < 1e-7 ? 0 : v).toFixed(Math.abs(v) < 1 ? 6 : 3); return s.includes(".") ? s.replace(/\.?0+$/, "") || "0" : s; };
const nums = (s) => (String(s || "").match(/-?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/gi) || []).map(Number);
export function transformOf(s) {
  let M = [1, 0, 0, 1, 0, 0];
  for (const [, f, args] of String(s || "").matchAll(/(\w+)\s*\(([^)]*)\)/g)) {
    const v = nums(args); let T = null;
    if (f === "translate") T = [1, 0, 0, 1, v[0] || 0, v[1] || 0];
    else if (f === "scale") T = [v[0], 0, 0, v[1] ?? v[0], 0, 0];
    else if (f === "matrix") T = v;
    else if (f === "rotate") { const r = (v[0] * Math.PI) / 180, c = Math.cos(r), q = Math.sin(r); T = [c, q, -q, c, 0, 0]; if (v.length > 2) T = mul(mul([1, 0, 0, 1, v[1], v[2]], T), [1, 0, 0, 1, -v[1], -v[2]]); }
    if (T) M = mul(M, T);
  }
  return M;
}
const NAMED = { white: "#ffffff", black: "#000000", red: "#ff0000", gray: "#808080", grey: "#808080", currentColor: "#1b1d21" };
function rgb(c) {
  c = NAMED[c] || c; let m;
  if ((m = /^#([0-9a-f]{3})$/i.exec(c))) return [...m[1]].map((h) => parseInt(h + h, 16) / 255);
  if ((m = /^#([0-9a-f]{6})/i.exec(c))) return [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16) / 255);
  if (/^rgb/.test(c || "")) { const v = nums(c); return v.slice(0, 3).map((x) => x / 255); }
  return null;
}

// ---------------- Tekst: Helvetica (WinAnsi) + Symbol til græske tegn og pile ----------------
const WIN = { "‰": 0x89, "€": 0x80, "‚": 0x82, "„": 0x84, "…": 0x85, "‘": 0x91, "’": 0x92, "“": 0x93, "”": 0x94, "•": 0x95, "–": 0x96, "—": 0x97 };
const SYM = { "λ": [0x6c, 549], "Ψ": [0x59, 795], "Σ": [0x53, 592], "α": [0x61, 631], "μ": [0x6d, 576], "≥": [0xb3, 549], "≤": [0xa3, 549], "→": [0xae, 987], "←": [0xac, 987], "↑": [0xad, 603], "↓": [0xaf, 603], "≈": [0xbb, 549], "−": [0x2d, 549], "∑": [0xe5, 713], "σ": [0x73, 603], "τ": [0x74, 439], "√": [0xd6, 549], "χ": [0x63, 549], "β": [0x62, 549], "ε": [0x65, 439], "ζ": [0x7a, 494], "Φ": [0x46, 763], "η": [0x68, 603], "ρ": [0x72, 549], "π": [0x70, 549], "γ": [0x67, 411], "θ": [0x71, 521], "ω": [0x77, 686], "Δ": [0x44, 612], "Ω": [0x57, 768] };
const SUBST = { "①": "1", "②": "2", "③": "3", "✓": "OK", "✕": "x", "⌀": "Ø", "\u00a0": " ", "\u202f": " ", "\u2009": " ", "₂": "2" };
// Helvetica-bredder (AFM) for 32–126; æøå m.fl. nedenfor
const HW = [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584];
const HX = { "æ": 889, "ø": 611, "å": 556, "Æ": 1000, "Ø": 778, "Å": 667, "²": 333, "³": 333, "°": 400, "·": 278, "×": 584, "±": 584, "½": 834, "§": 556, "–": 556, "—": 1000, "…": 1000, "•": 350, "é": 556, "ü": 556, "ö": 556, "ä": 556 };
const chars = (s) => [...[...String(s)].map((c) => SUBST[c] ?? c).join("")];
export function textWidth(s, size, bold = false) {
  let w = 0; for (const c of chars(s)) { const k = c.codePointAt(0); w += SYM[c] && !HX[c] ? SYM[c][1] : k >= 32 && k <= 126 ? HW[k - 32] : HX[c] ?? 556; }
  return (w / 1000) * size * (bold ? 1.06 : 1);
}
const hex = (b) => b.toString(16).padStart(2, "0");
/** Tekst → stykker [{ font, hex, w }], så λ og → kan stå midt i en dansk sætning. */
function runs(s, bold) {
  const out = [];
  for (const c of chars(s)) {
    const k = c.codePointAt(0), sym = SYM[c], f = sym ? "F3" : bold ? "F2" : "F1", b = sym ? sym[0] : WIN[c] ?? (k >= 32 && k <= 255 && !(k > 126 && k < 160) ? k : 63);
    const last = out[out.length - 1]; if (last && last.f === f) { last.h += hex(b); last.s += c; } else out.push({ f, h: hex(b), s: c });
  }
  return out;
}

// ---------------- Stier ----------------
function pathOps(d) {
  const t = String(d || "").match(/[a-z]|-?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/gi) || []; let i = 0, c = "", x = 0, y = 0, sx = 0, sy = 0; const out = [], num = () => +t[i++], cub = (a, b, e, f, g, h) => { out.push(`${n(a)} ${n(b)} ${n(e)} ${n(f)} ${n(g)} ${n(h)} c`); x = g; y = h; };
  while (i < t.length) {
    if (/[a-z]/i.test(t[i])) c = t[i++]; const r = c === c.toLowerCase(), C = c.toUpperCase(), ox = r ? x : 0, oy = r ? y : 0;
    if (C === "Z") { out.push("h"); x = sx; y = sy; if (i < t.length && !/[a-z]/i.test(t[i])) i++; continue; }
    if (C === "M") { x = ox + num(); y = oy + num(); sx = x; sy = y; out.push(`${n(x)} ${n(y)} m`); c = r ? "l" : "L"; }
    else if (C === "L") { x = ox + num(); y = oy + num(); out.push(`${n(x)} ${n(y)} l`); }
    else if (C === "H") { x = ox + num(); out.push(`${n(x)} ${n(y)} l`); }
    else if (C === "V") { y = oy + num(); out.push(`${n(x)} ${n(y)} l`); }
    else if (C === "C") cub(ox + num(), oy + num(), ox + num(), oy + num(), ox + num(), oy + num());
    else if (C === "Q") { const x0 = x, y0 = y, qx = ox + num(), qy = oy + num(), ex = ox + num(), ey = oy + num(); cub(x0 + (2 / 3) * (qx - x0), y0 + (2 / 3) * (qy - y0), ex + (2 / 3) * (qx - ex), ey + (2 / 3) * (qy - ey), ex, ey); }
    else if (C === "A") arc(x, y, num(), num(), num(), num(), num(), ox + num(), oy + num(), cub);
    else i++;
  }
  return out.join("\n");
}
function arc(x1, y1, rx, ry, phi, fa, fs, x2, y2, cub) {   // SVG 1.1, F.6: endepunkter → centrum → bezier
  if (!rx || !ry) return cub(x1, y1, x2, y2, x2, y2);
  const p = (phi * Math.PI) / 180, co = Math.cos(p), si = Math.sin(p), dx = (x1 - x2) / 2, dy = (y1 - y2) / 2, xp = co * dx + si * dy, yp = -si * dx + co * dy;
  rx = Math.abs(rx); ry = Math.abs(ry); const L = (xp / rx) ** 2 + (yp / ry) ** 2; if (L > 1) { rx *= Math.sqrt(L); ry *= Math.sqrt(L); }
  const q = Math.max(0, (rx * rx * ry * ry - rx * rx * yp * yp - ry * ry * xp * xp) / (rx * rx * yp * yp + ry * ry * xp * xp || 1)), k = (fa === fs ? -1 : 1) * Math.sqrt(q), cxp = (k * rx * yp) / ry, cyp = (-k * ry * xp) / rx;
  const cx = co * cxp - si * cyp + (x1 + x2) / 2, cy = si * cxp + co * cyp + (y1 + y2) / 2, a0 = Math.atan2((yp - cyp) / ry, (xp - cxp) / rx); let da = Math.atan2((-yp - cyp) / ry, (-xp - cxp) / rx) - a0;
  if (fs && da < 0) da += 2 * Math.PI; if (!fs && da > 0) da -= 2 * Math.PI;
  const N = Math.max(1, Math.ceil(Math.abs(da) / (Math.PI / 2))), st = da / N, h = (4 / 3) * Math.tan(st / 4), P = (u, v) => [cx + co * rx * u - si * ry * v, cy + si * rx * u + co * ry * v];
  for (let i = 0; i < N; i++) { const a = a0 + i * st, b = a + st, A = P(Math.cos(a) - h * Math.sin(a), Math.sin(a) + h * Math.cos(a)), B = P(Math.cos(b) + h * Math.sin(b), Math.sin(b) - h * Math.cos(b)), E = P(Math.cos(b), Math.sin(b)); cub(...A, ...B, ...E); }
}
const K = 0.5522847498;
const ellipse = (cx, cy, rx, ry) => `${n(cx + rx)} ${n(cy)} m ${n(cx + rx)} ${n(cy + K * ry)} ${n(cx + K * rx)} ${n(cy + ry)} ${n(cx)} ${n(cy + ry)} c ${n(cx - K * rx)} ${n(cy + ry)} ${n(cx - rx)} ${n(cy + K * ry)} ${n(cx - rx)} ${n(cy)} c ${n(cx - rx)} ${n(cy - K * ry)} ${n(cx - K * rx)} ${n(cy - ry)} ${n(cx)} ${n(cy - ry)} c ${n(cx + K * rx)} ${n(cy - ry)} ${n(cx + rx)} ${n(cy - K * ry)} ${n(cx + rx)} ${n(cy)} c h`;

/** Geometrien for én figur som PDF-stioperatorer – eller null. */
export function shape(e) {
  const a = e.a, v = (k, d = 0) => { const x = parseFloat(a[k]); return Number.isFinite(x) ? x : d; };
  if (e.tag === "rect") {
    const x = v("x"), y = v("y"), w = v("width"), h = v("height"), r = Math.min(v("rx", v("ry")), w / 2, h / 2); if (!(w > 0 && h > 0)) return null;
    if (!(r > 0)) return `${n(x)} ${n(y)} ${n(w)} ${n(h)} re`;
    const q = r * (1 - K); return `${n(x + r)} ${n(y)} m ${n(x + w - r)} ${n(y)} l ${n(x + w - q)} ${n(y)} ${n(x + w)} ${n(y + q)} ${n(x + w)} ${n(y + r)} c ${n(x + w)} ${n(y + h - r)} l ${n(x + w)} ${n(y + h - q)} ${n(x + w - q)} ${n(y + h)} ${n(x + w - r)} ${n(y + h)} c ${n(x + r)} ${n(y + h)} l ${n(x + q)} ${n(y + h)} ${n(x)} ${n(y + h - q)} ${n(x)} ${n(y + h - r)} c ${n(x)} ${n(y + r)} l ${n(x)} ${n(y + q)} ${n(x + q)} ${n(y)} ${n(x + r)} ${n(y)} c h`;
  }
  if (e.tag === "line") return `${n(v("x1"))} ${n(v("y1"))} m ${n(v("x2"))} ${n(v("y2"))} l`;
  if (e.tag === "polygon" || e.tag === "polyline") { const p = nums(a.points); if (p.length < 4) return null; let s = `${n(p[0])} ${n(p[1])} m`; for (let i = 2; i + 1 < p.length; i += 2) s += `\n${n(p[i])} ${n(p[i + 1])} l`; return e.tag === "polygon" ? s + " h" : s; }
  if (e.tag === "circle") return v("r") > 0 ? ellipse(v("cx"), v("cy"), v("r"), v("r")) : null;
  if (e.tag === "ellipse") return ellipse(v("cx"), v("cy"), v("rx"), v("ry"));
  if (e.tag === "path") return pathOps(a.d) || null;
  return null;
}
const INHERIT = ["fill", "stroke", "stroke-width", "stroke-dasharray", "stroke-linecap", "stroke-linejoin", "font-size", "font-weight", "text-anchor", "fill-opacity", "stroke-opacity"];
const urlId = (s) => /url\(#([^)]+)\)/.exec(s || "")?.[1];

/** Fælles ressourcer for hele dokumentet: mønstre, gennemsigtigheder og billeder. */
class Res { constructor() { this.pat = new Map(); this.gs = new Map(); this.img = new Map(); } gsOf(ca, CA) { const k = `${n(ca)}/${n(CA)}`; if (!this.gs.has(k)) this.gs.set(k, { name: `G${this.gs.size + 1}`, ca, CA }); return this.gs.get(k).name; } }

/** Ét ark (SVG-træ) → indholdsstrøm. M0 afbilder arkets enheder til PDF-punkter. */
function draw(root, M0, res) {
  const out = [], ids = new Map();
  (function idx(e) { for (const k of e.kids || []) { if (k.a?.id) ids.set(k.a.id, k); if (k.kids) idx(k); } })(root);
  const paint = (kind, val, M) => {                       // fyld/streg: farve eller mønster
    const id = urlId(val), op = kind === "f" ? ["rg", "/Pattern cs", "scn"] : ["RG", "/Pattern CS", "SCN"];
    if (id) {
      const p = ids.get(id); if (!p) return false;
      const T = mul(mul(M, transformOf(p.a.patternTransform)), [1, 0, 0, 1, parseFloat(p.a.x) || 0, parseFloat(p.a.y) || 0]), key = id + "|" + T.map(n).join(",") + "|" + JSON.stringify(p.kids).length;
      if (!res.pat.has(key)) { const o = { name: `P${res.pat.size + 1}`, w: parseFloat(p.a.width), h: parseFloat(p.a.height), M: T, body: "" }; res.pat.set(key, o); const save = out.splice(0), bg = p.kids.find((k) => k.tag === "rect"), u = Math.max(o.w, o.h) * 0.01; if (bg && rgb(bg.a.fill)) out.push(`${rgb(bg.a.fill).map(n).join(" ")} rg ${n(-u)} ${n(-u)} ${n(o.w + 2 * u)} ${n(o.h + 2 * u)} re f`), (o.u = u); for (const k of p.kids) if (k !== bg || !o.u) walk(k, {}, T); o.body = out.splice(0).join("\n"); out.push(...save); }
      out.push(`${op[1]} /${res.pat.get(key).name} ${op[2]}`); return true;
    }
    const c = rgb(val); if (!c) return false; out.push(`${c.map(n).join(" ")} ${op[0]}`); return true;
  };
  function text(e, st, M) {
    // stykker med egen placering (tspan x/dy) – ankeret gælder pr. stykke
    const chunks = [], base = { x: parseFloat(e.a.x) || 0, y: parseFloat(e.a.y) || 0 }; let y = base.y, cur = null;
    const add = (s, s2, x) => { s = s.replace(/\s+/g, " "); if (!s.trim() && !cur) return; if (x != null || !cur) { cur = { x: x ?? base.x, y, parts: [] }; chunks.push(cur); } cur.parts.push([s, s2]); };
    const visit = (k, s) => { for (const q of k.kids) { if (q.text != null) { add(q.text, s); continue; } const s2 = { ...s }; for (const a of INHERIT) if (q.a[a] != null) s2[a] = q.a[a]; if (q.a.y != null) y = parseFloat(q.a.y); if (q.a.dy != null) y += /em$/.test(q.a.dy) ? parseFloat(q.a.dy) * (parseFloat(s2["font-size"]) || 16) : parseFloat(q.a.dy) || 0; if (q.a.x != null || q.a.dy != null) cur = null; const x = q.a.x != null ? parseFloat(q.a.x) : null; if (x != null) { cur = { x, y, parts: [] }; chunks.push(cur); } visit(q, s2); } };
    visit(e, st);
    for (const c of chunks) {
      if (!c.parts.length) continue; c.parts[0][0] = c.parts[0][0].trimStart(); c.parts[c.parts.length - 1][0] = c.parts[c.parts.length - 1][0].trimEnd();
      const S = (s) => parseFloat(s["font-size"]) || 16, B = (s) => /bold|[6-9]00/.test(s["font-weight"] || ""), w = c.parts.reduce((a, [s, s2]) => a + textWidth(s, S(s2), B(s2)), 0), an = c.parts[0][1]["text-anchor"];
      let x = c.x - (an === "middle" ? w / 2 : an === "end" ? w : 0);
      for (const [s, s2] of c.parts) for (const r of runs(s, B(s2))) { const fill = s2.fill ?? "#000"; if (fill !== "none" && paint("f", fill, M)) out.push(`BT /${r.f} ${n(S(s2))} Tf 1 0 0 -1 ${n(x)} ${n(c.y)} Tm <${r.h}> Tj ET`); x += textWidth(r.s, S(s2), B(s2)); }
    }
  }
  function walk(e, st0, M0) {
    if (e.text != null || /^(defs|pattern|clipPath|title|desc|style|metadata|marker|linearGradient)$/.test(e.tag)) return;
    const a = e.a, st = { ...st0 }; for (const k of INHERIT) if (a[k] != null) st[k] = a[k];
    if (a.display === "none" || a.visibility === "hidden") return;
    const T = a.transform ? transformOf(a.transform) : null, M = T ? mul(M0, T) : M0, clip = ids.get(urlId(a["clip-path"])), op = parseFloat(a.opacity ?? 1), ca = op * parseFloat(st["fill-opacity"] ?? 1), CA = op * parseFloat(st["stroke-opacity"] ?? 1);
    out.push("q"); if (T) out.push(`${T.map(n).join(" ")} cm`);
    if (clip) { const s = clip.kids.map((k) => (k.a ? shape(k) : null)).filter(Boolean).join("\n"); if (s) out.push(`${s} W n`); }
    if (ca < 0.999 || CA < 0.999) out.push(`/${res.gsOf(ca, CA)} gs`);
    if (e.tag === "g" || e.tag === "svg" || e.tag === "a" || e.tag === "#root") for (const k of e.kids) walk(k, st, M);
    else if (e.tag === "text") text(e, st, M);
    else if (e.tag === "image") {
      const im = res.imgSrc?.get(a["data-img"]) || jpegOf(a.href || a["xlink:href"]);
      if (im) { const key = a["data-img"] || a.href; if (!res.img.has(key)) res.img.set(key, { name: `I${res.img.size + 1}`, ...im }); const w = +a.width, h = +a.height, f = a.preserveAspectRatio === "none" ? null : Math.min(w / im.w, h / im.h), W = f ? im.w * f : w, H = f ? im.h * f : h, x = (+a.x || 0) + (w - W) / 2, y = (+a.y || 0) + (h - H) / 2; out.push(`q ${n(W)} 0 0 ${n(-H)} ${n(x)} ${n(y + H)} cm /${res.img.get(key).name} Do Q`); }
    } else {
      const s = shape(e);
      if (s) {
        const f = st.fill ?? "#000", k = st.stroke ?? "none", F = e.tag !== "line" && f !== "none" && paint("f", f, M), S = k !== "none" && paint("s", k, M), sw = parseFloat(st["stroke-width"] ?? 1);
        if (S) { out.push(`${n(sw)} w ${{ round: 1, square: 2 }[st["stroke-linecap"]] || 0} J ${{ round: 1, bevel: 2 }[st["stroke-linejoin"]] || 0} j`); const d = nums(st["stroke-dasharray"]); if (d.length && d.some((x) => x > 0)) out.push(`[${d.map(n).join(" ")}] 0 d`); }
        if (F || S) out.push(`${s}\n${F && S ? "B" : F ? "f" : "S"}`);
      }
    }
    out.push("Q");
  }
  walk(root, {}, M0);
  return `${M0.map(n).join(" ")} cm\n${out.join("\n")}`;
}

function jpegOf(url) {
  const m = /^data:image\/jpe?g;base64,(.+)$/i.exec(url || ""); if (!m) return null;
  const s = atob(m[1]), b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i);
  for (let i = 2; i < b.length - 9;) { if (b[i] !== 0xff) { i++; continue; } const k = b[i + 1]; if (k >= 0xc0 && k <= 0xc3) return { w: (b[i + 7] << 8) | b[i + 8], h: (b[i + 5] << 8) | b[i + 6], data: b, filter: "/DCTDecode", ch: b[i + 9] }; i += 2 + ((b[i + 2] << 8) | b[i + 3]); }
  return null;
}
export async function deflate(bytes) {
  if (typeof CompressionStream !== "function") return null;
  const cs = new CompressionStream("deflate"), w = cs.writable.getWriter(); w.write(bytes); w.close();
  return new Uint8Array(await new Response(cs.readable).arrayBuffer());
}

/**
 * Ark → PDF. sheets: [{ svg, w, h, title }] hvor svg har viewBox "0 0 w h" i mm. images: Map(navn → { w, h, rgb }) til <image data-img="navn">.
 * Returnerer Uint8Array. Hvert ark får sin rigtige papirstørrelse og et bogmærke med arkets navn.
 */
export async function sheetsToPdf(sheets, { title = "Tegningssæt", author = "Jarvis", images = new Map(), date = new Date() } = {}) {
  const res = new Res(); res.imgSrc = new Map(); for (const [k, v] of images) res.imgSrc.set(k, { w: v.w, h: v.h, data: v.rgb, ch: 3 });
  const enc = (s) => { const b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i) & 255; return b; };
  const pages = sheets.map((s) => ({ ...s, body: draw(parseSVG(s.svg), [MM, 0, 0, -MM, 0, s.h * MM], res) }));
  const objs = [], add = (o) => { objs.push(o); return objs.length; }, stream = async (dict, bytes, raw = false) => { const z = raw ? null : await deflate(bytes); return add({ dict: `${dict}${z ? " /Filter /FlateDecode" : ""}`, data: z || bytes }); };
  const u16 = (s) => "<FEFF" + [...String(s)].flatMap((c) => { const k = c.codePointAt(0); return k > 0xffff ? [] : [k.toString(16).padStart(4, "0")]; }).join("") + ">";
  const cat = add(""), tree = add(""), f1 = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>"), f2 = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>"), f3 = add("<< /Type /Font /Subtype /Type1 /BaseFont /Symbol >>"), resId = add("");
  const gs = [...res.gs.values()].map((g) => `/${g.name} << /ca ${n(g.ca)} /CA ${n(g.CA)} >>`).join(" "), img = [], pat = [];
  for (const im of res.img.values()) img.push(`/${im.name} ${await stream(`/Type /XObject /Subtype /Image /Width ${im.w} /Height ${im.h} /ColorSpace ${im.ch === 1 ? "/DeviceGray" : "/DeviceRGB"} /BitsPerComponent 8${im.filter ? ` /Filter ${im.filter}` : ""}`, im.data, !!im.filter)} 0 R`);
  for (const p of res.pat.values()) pat.push(`/${p.name} ${await stream(`/Type /Pattern /PatternType 1 /PaintType 1 /TilingType 1 /BBox [${n(-(p.u || 0))} ${n(-(p.u || 0))} ${n(p.w + (p.u || 0))} ${n(p.h + (p.u || 0))}] /XStep ${n(p.w)} /YStep ${n(p.h)} /Matrix [${p.M.map(n).join(" ")}] /Resources ${resId} 0 R`, enc(p.body))} 0 R`);
  objs[resId - 1] = `<< /Font << /F1 ${f1} 0 R /F2 ${f2} 0 R /F3 ${f3} 0 R >> /ExtGState << ${gs} >> /XObject << ${img.join(" ")} >> /Pattern << ${pat.join(" ")} >> >>`;
  const pid = [];
  for (const p of pages) { const c = await stream("", enc(p.body)); pid.push(add(`<< /Type /Page /Parent ${tree} 0 R /MediaBox [0 0 ${n(p.w * MM)} ${n(p.h * MM)}] /Resources ${resId} 0 R /Contents ${c} 0 R >>`)); }
  objs[tree - 1] = `<< /Type /Pages /Kids [${pid.map((i) => `${i} 0 R`).join(" ")}] /Count ${pid.length} >>`;
  const out0 = objs.length + 1, items = pages.map((p, i) => `<< /Title ${u16(p.title || `Ark ${i + 1}`)} /Parent ${out0} 0 R /Dest [${pid[i]} 0 R /Fit]${i ? ` /Prev ${out0 + i} 0 R` : ""}${i < pages.length - 1 ? ` /Next ${out0 + i + 2} 0 R` : ""} >>`);
  add(`<< /Type /Outlines /First ${out0 + 1} 0 R /Last ${out0 + pages.length} 0 R /Count ${pages.length} >>`); items.forEach(add);
  const stamp = date.toISOString().replace(/[-:T]/g, "").slice(0, 14), info = add(`<< /Title ${u16(title)} /Author ${u16(author)} /Producer (Jarvis) /CreationDate (D:${stamp}Z) >>`);
  objs[cat - 1] = `<< /Type /Catalog /Pages ${tree} 0 R /Outlines ${out0} 0 R /ViewerPreferences << /PrintScaling /None >> >>`;
  const parts = [], offs = []; let pos = 0; const put = (b) => { const x = typeof b === "string" ? enc(b) : b; parts.push(x); pos += x.length; };
  put("%PDF-1.5\n%\xE2\xE3\xCF\xD3\n");
  objs.forEach((o, i) => { offs.push(pos); put(`${i + 1} 0 obj\n`); if (typeof o === "string") put(o); else { put(`<< ${o.dict} /Length ${o.data.length} >>\nstream\n`); put(o.data); put("\nendstream"); } put("\nendobj\n"); });
  const xref = pos; put(`xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offs.map((o) => String(o).padStart(10, "0") + " 00000 n \n").join("")}trailer\n<< /Size ${objs.length + 1} /Root ${cat} 0 R /Info ${info} 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  const all = new Uint8Array(pos); let o = 0; for (const p of parts) { all.set(p, o); o += p.length; }
  return all;
}
