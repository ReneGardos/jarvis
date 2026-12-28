// En tegning fra Jarvis (SVG i mm) til DXF-streger: linjer, polylinjer, cirkler og rigtige tekster, der kan rettes i AutoCAD og BricsCAD.
// Bruges til fagplanerne. Flader uden streg (papir, farver og gulvmønstre) tages ikke med. Rene funktioner.
import { parseSVG, shape, transformOf } from "./svg-pdf.js";

const mul = (A, B) => [A[0] * B[0] + A[2] * B[1], A[1] * B[0] + A[3] * B[1], A[0] * B[2] + A[2] * B[3], A[1] * B[2] + A[3] * B[3], A[0] * B[4] + A[2] * B[5] + A[4], A[1] * B[4] + A[3] * B[5] + A[5]];
const r = (v) => Math.round(v * 100) / 100, uni = (s) => s.replace(/[^\x20-\x7e]/gu, (c) => "\\U+" + c.codePointAt(0).toString(16).toUpperCase().padStart(4, "0"));
/** Stregens farve som AutoCAD-farvenummer. 7 er sort på hvidt papir og hvid på sort skærm. */
export function aci(c) { const m = /^#([0-9a-f]{6})/i.exec(/^#[0-9a-f]{3}$/i.test(c || "") ? "#" + [...c.slice(1)].map((h) => h + h).join("") : c || ""); if (!m) return 7; const [R, G, B] = [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16)), hi = Math.max(R, G, B), lo = Math.min(R, G, B); if (hi - lo < 45) return hi < 90 ? 7 : 8; if (hi === R) return G > B + 25 ? 30 : 1; return hi === G ? 3 : 5; }
/** → [{ t: "P", pts, luk, c } | { t: "C", x, y, r, c } | { t: "T", x, y, h, v, a, s, c }] i mm, y opad. */
export function svgStreger(svg) {
  const ud = [], gaa = (e, M0, st0) => {
    if (e.text != null || /^(defs|pattern|clipPath|title|desc|style)$/.test(e.tag)) return; const a = e.a, M = a.transform ? mul(M0, transformOf(a.transform)) : M0, st = { ...st0 }; for (const k of ["stroke", "fill", "font-size", "text-anchor"]) if (a[k] != null) st[k] = a[k]; const p = (x, y) => [r(M[0] * x + M[2] * y + M[4]), r(-(M[1] * x + M[3] * y + M[5]))];
    if (e.tag === "text") { let x = parseFloat(a.x) || 0, y = parseFloat(a.y) || 0; const sk = Math.hypot(M[0], M[1]), saet = (t, fs, an, f) => { if (t.trim()) { const [X, Y] = p(x, y); ud.push({ t: "T", x: X, y: Y, h: r((parseFloat(fs) || 100) * sk * 0.72), v: r((-Math.atan2(M[1], M[0]) * 180) / Math.PI), a: an || "start", s: t.trim(), c: aci(f) }); } };
      if (e.kids.some((k) => k.tag === "tspan" && (k.a.dy != null || k.a.x != null || k.a.y != null))) for (const k of e.kids) { if (k.tag !== "tspan") { saet(k.text || "", st["font-size"], st["text-anchor"], st.fill); continue; } if (k.a.x != null) x = parseFloat(k.a.x); if (k.a.y != null) y = parseFloat(k.a.y); if (k.a.dy != null) y += parseFloat(k.a.dy) || 0; saet(k.kids.map((q) => q.text || "").join(""), k.a["font-size"] ?? st["font-size"], k.a["text-anchor"] ?? st["text-anchor"], k.a.fill ?? st.fill); }
      else saet(e.kids.map((k) => k.text ?? k.kids?.map((q) => q.text || "").join("") ?? "").join(""), st["font-size"], st["text-anchor"], st.fill); return; }
    if (st.stroke && st.stroke !== "none" && e.tag !== "svg" && e.tag !== "g" && e.tag !== "#root") { const c = aci(st.stroke);
      if (e.tag === "circle" && Math.abs(Math.hypot(M[0], M[1]) - Math.hypot(M[2], M[3])) < 1e-6) { const [x, y] = p(+a.cx || 0, +a.cy || 0); if (+a.r > 0) ud.push({ t: "C", x, y, r: r(+a.r * Math.hypot(M[0], M[1])), c }); }
      else { const T = (shape(e) || "").split(/\s+/); let S = [], L = null, akt = [0, 0]; const slut = (luk) => { if (L?.length > 1) ud.push({ t: "P", pts: L.map((q) => p(...q)), luk, c }); L = null; };
        for (const o of T) { if (!/^[a-z]+$/i.test(o)) { S.push(+o); continue; } if (o === "m") { slut(false); L = [[S[0], S[1]]]; akt = [S[0], S[1]]; } else if (o === "l") { L?.push([S[0], S[1]]); akt = [S[0], S[1]]; } else if (o === "c") { const [x1, y1, x2, y2, x3, y3] = S; for (let i = 1; i <= 8; i++) { const t = i / 8, u = 1 - t; L?.push([u ** 3 * akt[0] + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t ** 3 * x3, u ** 3 * akt[1] + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t ** 3 * y3]); } akt = [x3, y3]; } else if (o === "h") slut(true); else if (o === "re") { const [x, y, w, h] = S; L = [[x, y], [x + w, y], [x + w, y + h], [x, y + h]]; slut(true); } S = []; } slut(false); } }
    for (const k of e.kids) gaa(k, M, st);
  }; gaa(parseSVG(svg), [1, 0, 0, 1, 0, 0], { "font-size": 100 }); return ud;
}
/** Stregerne som DXF-krop på ét lag, flyttet til (dx, dy). Teksten ligger på laget <lag>-TEKST. */
export function stregerDXF(S, lag, dx = 0, dy = 0) {
  let s = ""; for (const q of S) { const f = q.c === 7 ? "" : `62\n${q.c}\n`; if (q.t === "C") s += `0\nCIRCLE\n8\n${lag}\n${f}10\n${r(q.x + dx)}\n20\n${r(q.y + dy)}\n40\n${q.r}\n`; else if (q.t === "T") { const x = r(q.x + dx), y = r(q.y + dy), j = { middle: 1, end: 2 }[q.a]; s += `0\nTEXT\n8\n${lag}-TEKST\n${f}10\n${x}\n20\n${y}\n40\n${q.h}\n1\n${uni(q.s)}\n${q.v ? `50\n${q.v}\n` : ""}${j ? `72\n${j}\n11\n${x}\n21\n${y}\n` : ""}`; }
    else if (q.pts.length === 2) s += `0\nLINE\n8\n${lag}\n${f}10\n${r(q.pts[0][0] + dx)}\n20\n${r(q.pts[0][1] + dy)}\n11\n${r(q.pts[1][0] + dx)}\n21\n${r(q.pts[1][1] + dy)}\n`; else s += `0\nPOLYLINE\n8\n${lag}\n${f}66\n1\n10\n0\n20\n0\n70\n${q.luk ? 1 : 0}\n${q.pts.map(([x, y]) => `0\nVERTEX\n8\n${lag}\n10\n${r(x + dx)}\n20\n${r(y + dy)}\n`).join("")}0\nSEQEND\n8\n${lag}\n`; } return s;
}
/** Grænserne for stregerne. */
export function boks(S) { const b = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity }, g = (x, y) => { b.x0 = Math.min(b.x0, x); b.x1 = Math.max(b.x1, x); b.y0 = Math.min(b.y0, y); b.y1 = Math.max(b.y1, y); }; for (const q of S) { if (q.t === "P") q.pts.forEach((p) => g(...p)); else if (q.t === "C") { g(q.x - q.r, q.y - q.r); g(q.x + q.r, q.y + q.r); } else { const l = q.s.length * q.h * 0.75; g(q.x - (q.a === "start" ? 0 : l), q.y); g(q.x + (q.a === "end" ? 0 : l), q.y + q.h); } } return b; }
