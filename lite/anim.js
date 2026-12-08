// Animationer: 30 korte, lodrette (9:16) animationsskabeloner tegnet på et canvas ud fra DIN tekst og DINE tal.
// Egne udgaver i velkendte genrer (rute, klaptavle, graf, hologram …) – ingen fremmede designs er kopieret.
// Alt herinde er rent: draw(ctx, p, data) tegner ét billede ved fremdrift p (0..1). Afspilning og video ligger i anim-ui.js.

export const W = 540, H = 960;
const BG = "#070b12", INK = "#eaf2ff", DIM = "#7d8ba3", CY = "#5ad7ff", LIME = "#b6f24a", OR = "#ff6a3d", PAPER = "#f4efe6", NAVY = "#1746d1";

const cl = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const seg = (p, a, b) => cl((p - a) / (b - a));
const out = (x) => 1 - (1 - x) ** 3;                       // blød opbremsning
const back = (x) => 1 + 2.7 * (x - 1) ** 3 + 1.7 * (x - 1) ** 2;   // lille overskydning
const lerp = (a, b, t) => a + (b - a) * t;
const rnd = (i) => { const x = Math.sin(i * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };   // fast "tilfældighed" pr. indeks
const da = (n, d = 0) => Number(n).toLocaleString("da-DK", { maximumFractionDigits: d });

function bg(c, col = BG) { c.globalAlpha = 1; c.fillStyle = col; c.fillRect(0, 0, W, H); }
function txt(c, s, x, y, size, o = {}) {
  s = String(s ?? ""); if (!s) return 0;
  let px = size; c.textAlign = o.align || "center"; c.textBaseline = o.base || "middle";
  const font = (n) => `${o.weight || 700} ${n}px ${o.mono ? "ui-monospace, Menlo, monospace" : "system-ui, -apple-system, Segoe UI, sans-serif"}`;
  c.font = font(px);
  const max = o.max ?? W - 60;
  for (let i = 0; i < 12 && c.measureText(s).width > max && px > 10; i++) { px *= 0.9; c.font = font(px); }
  c.globalAlpha = cl(o.alpha ?? 1); c.fillStyle = o.color || INK; c.fillText(s, x, y); c.globalAlpha = 1;
  return px;
}
function line(c, pts, col, w = 3, t = 1) {                  // tegn en polylinje delvist (t = 0..1)
  if (pts.length < 2 || t <= 0) return pts[0];
  const len = pts.slice(1).map((p, i) => Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1])), tot = len.reduce((a, b) => a + b, 0);
  let left = tot * cl(t), end = pts[0];
  c.beginPath(); c.moveTo(pts[0][0], pts[0][1]);
  for (let i = 0; i < len.length && left > 0; i++) {
    const f = Math.min(1, left / (len[i] || 1)); end = [lerp(pts[i][0], pts[i + 1][0], f), lerp(pts[i][1], pts[i + 1][1], f)];
    c.lineTo(end[0], end[1]); left -= len[i];
  }
  c.strokeStyle = col; c.lineWidth = w; c.lineJoin = "round"; c.lineCap = "round"; c.stroke();
  return end;
}
const dot = (c, x, y, r, col, a = 1) => { c.globalAlpha = cl(a); c.fillStyle = col; c.beginPath(); c.arc(x, y, Math.max(0, r), 0, 6.2832); c.fill(); c.globalAlpha = 1; };
const box = (c, x, y, w, h, col, a = 1, r = 0) => { c.globalAlpha = cl(a); c.fillStyle = col; c.beginPath(); if (r && c.roundRect) c.roundRect(x, y, w, h, r); else c.rect(x, y, w, h); c.fill(); c.globalAlpha = 1; };
const grid = (c, step, col, a) => { c.globalAlpha = a; c.strokeStyle = col; c.lineWidth = 1; c.beginPath(); for (let x = 0; x <= W; x += step) { c.moveTo(x, 0); c.lineTo(x, H); } for (let y = 0; y <= H; y += step) { c.moveTo(0, y); c.lineTo(W, y); } c.stroke(); c.globalAlpha = 1; };
const head = (c, d, p, col = INK, y = 120) => { txt(c, d.titel, W / 2, y, 40, { color: col, alpha: seg(p, 0, 0.15) }); if (d.under) txt(c, d.under, W / 2, y + 44, 20, { color: col === INK ? DIM : col, weight: 500, alpha: seg(p, 0.05, 0.2) * 0.8 }); };
const iso = (x, y, z) => [W / 2 + (x - y) * 34, 560 + (x + y) * 17 - z];   // skrå "isometrisk" projektion

/** Gør brugerens input pænt: tekster klippes, tal tvinges til tal, og tomme felter får skabelonens eksempel. */
export function norm(raw = {}, eks = {}) {
  raw = raw || {}; eks = eks || {};
  const arr = (v) => (Array.isArray(v) ? v : String(v ?? "").split(/[\n;|]+|,(?!\d)/)).map((s) => String(s).trim()).filter(Boolean);
  const nums = (Array.isArray(raw.tal) ? raw.tal : String(raw.tal ?? "").split(/[\s;|]+|,(?!\d)/)).filter((s) => String(s).trim() !== "").map((s) => (typeof s === "number" ? s : Number(String(s).replace(/\.(?=\d{3})/g, "").replace(",", ".")))).filter(Number.isFinite);
  const punkter = arr(raw.punkter).map((s) => s.slice(0, 40)).slice(0, 6);
  return { titel: String(raw.titel || eks.titel || "").slice(0, 60), under: String(raw.under || raw.tekst || (raw.titel ? "" : eks.under) || "").slice(0, 80),
    punkter: punkter.length ? punkter : (eks.punkter || []), tal: nums.length ? nums.slice(0, 8) : (eks.tal || []) };
}

// ---------------- De 30 skabeloner ----------------
export const ANIMS = [
  { id: "rute", navn: "Rute på kort", sek: 6, eks: { titel: "Fra A til B", punkter: ["Ikast", "Herning", "Viborg"] },
    draw(c, p, d) { bg(c, "#0b1420"); grid(c, 45, "#1d2c40", 0.7); head(c, d, p);
      const n = Math.max(2, d.punkter.length), P = d.punkter.map((_, i) => [90 + (i % 2 ? 300 : 40) + rnd(i) * 60, 300 + i * (460 / (n - 1 || 1))]);
      c.setLineDash([10, 10]); const e = line(c, P, CY, 4, out(seg(p, 0.12, 0.85))); c.setLineDash([]);
      P.forEach((q, i) => { const a = seg(p, 0.12 + (i / n) * 0.7, 0.2 + (i / n) * 0.7); dot(c, q[0], q[1], 9 * back(a), LIME, a); txt(c, d.punkter[i], q[0] + 18, q[1] - 2, 22, { align: "left", alpha: a, max: 220 }); });
      if (e) dot(c, e[0], e[1], 7, "#fff"); } },
  { id: "overskrift", navn: "Overskrift", sek: 4, eks: { titel: "Det her ændrer alt", under: "Ét ord ad gangen" },
    draw(c, p, d) { bg(c); const w = d.titel.split(/\s+/); w.forEach((s, i) => { const a = seg(p, 0.05 + i * 0.6 / w.length, 0.2 + i * 0.6 / w.length); txt(c, s, W / 2, 400 + i * 78 - (w.length - 1) * 39 + (1 - out(a)) * 30, 68, { alpha: a, color: i === w.length - 1 ? LIME : INK, weight: 800 }); });
      txt(c, d.under, W / 2, 760, 22, { color: DIM, weight: 500, alpha: seg(p, 0.75, 0.95) }); } },
  { id: "lag", navn: "Skilt ad i lag", sek: 6, eks: { titel: "Sådan er det bygget", punkter: ["Tag", "Isolering", "Væg", "Fundament"] },
    draw(c, p, d) { bg(c); head(c, d, p); const n = d.punkter.length || 1, sp = out(seg(p, 0.2, 0.7));
      d.punkter.forEach((s, i) => { const y = 520 + (i - (n - 1) / 2) * lerp(26, 110, sp); c.globalAlpha = 0.9; c.fillStyle = ["#2a3a52", "#34506e", "#3f6689", "#4b7da6", "#5795c3", "#63add0"][i % 6];
        c.beginPath(); c.moveTo(W / 2, y - 34); c.lineTo(W / 2 + 150, y); c.lineTo(W / 2, y + 34); c.lineTo(W / 2 - 150, y); c.closePath(); c.fill(); c.globalAlpha = 1;
        txt(c, s, W / 2 + 165, y, 20, { align: "left", alpha: seg(p, 0.5 + i * 0.05, 0.75 + i * 0.05), max: 110, color: CY }); }); } },
  { id: "klaptavle", navn: "Klaptavle", sek: 5, eks: { titel: "AFGANG 08:15", under: "Klaptavle som i lufthavnen" },
    draw(c, p, d) { bg(c, "#0c0c0e"); const s = d.titel.toUpperCase().slice(0, 14), per = Math.min(7, Math.ceil(s.length / 2) || 1), rows = [s.slice(0, per), s.slice(per)].filter(Boolean), cw = Math.min(64, (W - 60) / per);
      rows.forEach((r, ri) => [...r.padEnd(per)].forEach((ch, i) => { const k = ri * per + i, t = seg(p, 0.1 + k * 0.04, 0.45 + k * 0.04), x = W / 2 + (i - (per - 1) / 2) * cw, y = 440 + ri * (cw * 1.5);
        box(c, x - cw / 2 + 3, y - cw * 0.65, cw - 6, cw * 1.3, "#1b1b20", 1, 6); const show = t >= 1 ? ch : "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"[Math.floor(rnd(k + Math.floor(p * 40)) * 36)];
        txt(c, show, x, y + 2, cw * 0.8, { color: t >= 1 ? "#ffe9a8" : "#6b6b76", mono: true, max: cw }); box(c, x - cw / 2 + 3, y - 1, cw - 6, 2, "#000", 0.7); }));
      txt(c, d.under, W / 2, 760, 20, { color: DIM, weight: 500, alpha: seg(p, 0.8, 1) }); } },
  { id: "soejleby", navn: "Søjleby", sek: 6, eks: { titel: "Året der gik", tal: [3, 7, 5, 9, 12, 8, 14, 11] },
    draw(c, p, d) { bg(c, "#06121a"); head(c, d, p); const v = d.tal.length ? d.tal : [1], mx = Math.max(...v.map(Math.abs), 1), n = v.length, cols = Math.ceil(Math.sqrt(n));
      v.map((x, i) => ({ x, i, gx: i % cols, gy: Math.floor(i / cols) })).sort((a, b) => (a.gx + a.gy) - (b.gx + b.gy)).forEach(({ x, i, gx, gy }) => { const hgt = 230 * (Math.abs(x) / mx) * out(seg(p, 0.15 + i * 0.05, 0.6 + i * 0.05)), a = gx - (cols - 1) / 2, b = gy - (cols - 1) / 2;
        const [x0, y0] = iso(a * 1.6, b * 1.6, 0), s = 24; c.fillStyle = "#1fae8f"; c.beginPath(); c.moveTo(x0 - s, y0); c.lineTo(x0, y0 + s / 2); c.lineTo(x0, y0 + s / 2 - hgt); c.lineTo(x0 - s, y0 - hgt); c.closePath(); c.fill();
        c.fillStyle = "#147a66"; c.beginPath(); c.moveTo(x0 + s, y0); c.lineTo(x0, y0 + s / 2); c.lineTo(x0, y0 + s / 2 - hgt); c.lineTo(x0 + s, y0 - hgt); c.closePath(); c.fill();
        c.fillStyle = "#5ff0cf"; c.beginPath(); c.moveTo(x0, y0 - s / 2 - hgt); c.lineTo(x0 + s, y0 - hgt); c.lineTo(x0, y0 + s / 2 - hgt); c.lineTo(x0 - s, y0 - hgt); c.closePath(); c.fill(); }); } },
  { id: "graf", navn: "Graf der tegner sig", sek: 5, eks: { titel: "Omsætning", under: "kr. pr. måned", tal: [12, 18, 15, 24, 31, 28, 42] },
    draw(c, p, d) { bg(c); const v = d.tal.length > 1 ? d.tal : [0, 1], mn = Math.min(...v), mx = Math.max(...v), t = out(seg(p, 0.1, 0.8));
      const P = v.map((x, i) => [70 + i * (W - 140) / (v.length - 1), 720 - ((x - mn) / (mx - mn || 1)) * 330]); grid(c, 54, "#182234", 0.6);
      const e = line(c, P, LIME, 5, t); if (e) { dot(c, e[0], e[1], 16, LIME, 0.25); dot(c, e[0], e[1], 7, LIME); }
      txt(c, da(lerp(v[0], v.at(-1), t), Math.abs(v.at(-1)) < 100 ? 1 : 0), W / 2, 230, 96, { weight: 800 }); txt(c, d.titel, W / 2, 130, 26, { color: DIM, weight: 600 }); txt(c, d.under, W / 2, 800, 20, { color: DIM, weight: 500 }); } },
  { id: "globus", navn: "Globus med buer", sek: 6, eks: { titel: "Kunder i hele verden", punkter: ["København", "Berlin", "New York", "Tokyo"] },
    draw(c, p, d) { bg(c, "#050912"); head(c, d, p); const cx = W / 2, cy = 520, R = 190, rot = p * 1.2; dot(c, cx, cy, R, "#0c1a33");
      c.strokeStyle = "#274a86"; c.lineWidth = 1; for (let i = 0; i < 9; i++) { const k = Math.cos(rot + i * 0.35); c.globalAlpha = 0.6; c.beginPath(); c.ellipse(cx, cy, Math.abs(R * k), R, 0, 0, 6.2832); c.stroke(); c.beginPath(); c.ellipse(cx, cy, R, R * Math.abs(Math.cos(i * 0.35)), 0, 0, 6.2832); c.stroke(); } c.globalAlpha = 1;
      const pts = d.punkter.map((_, i) => [cx + Math.cos(i * 2.1 + 0.6) * R * 0.7, cy + Math.sin(i * 1.7 + 0.3) * R * 0.6]);
      pts.forEach((q, i) => { const a = seg(p, 0.15 + i * 0.12, 0.3 + i * 0.12); dot(c, q[0], q[1], 6 * back(a), CY, a); txt(c, d.punkter[i], q[0], q[1] - 18, 16, { alpha: a, max: 150 });
        if (i) { const o = pts[0], t = out(seg(p, 0.25 + i * 0.12, 0.6 + i * 0.12)), mid = [(o[0] + q[0]) / 2, Math.min(o[1], q[1]) - 90]; line(c, Array.from({ length: 21 }, (_, k) => { const u = k / 20; return [(1 - u) ** 2 * o[0] + 2 * u * (1 - u) * mid[0] + u * u * q[0], (1 - u) ** 2 * o[1] + 2 * u * (1 - u) * mid[1] + u * u * q[1]]; }), CY, 2, t); } }); } },
  { id: "svaerm", navn: "Sværm der samler sig", sek: 5, eks: { titel: "Mange små hjælpere", under: "Én fælles opgave" },
    draw(c, p, d) { bg(c); const t = out(seg(p, 0.1, 0.75)); for (let i = 0; i < 90; i++) { const a = (i / 90) * 6.2832, sx = rnd(i) * W, sy = rnd(i + 99) * H, tx = W / 2 + Math.cos(a) * 150, ty = 470 + Math.sin(a) * 150; dot(c, lerp(sx, tx, t) + Math.sin(p * 20 + i) * 4 * (1 - t), lerp(sy, ty, t), 4, i % 5 ? CY : LIME, 0.9); }
      txt(c, d.titel, W / 2, 460, 34, { alpha: seg(p, 0.65, 0.85), max: 250 }); txt(c, d.under, W / 2, 760, 22, { color: DIM, weight: 500, alpha: seg(p, 0.75, 0.95) }); } },
  { id: "foer_efter", navn: "Før og efter", sek: 5, eks: { titel: "Før og efter", punkter: ["Gammelt tag", "Nyt tag"] },
    draw(c, p, d) { const x = lerp(W * 0.92, W * 0.12, out(seg(p, 0.15, 0.85))); bg(c, "#e9e4da"); txt(c, d.punkter[1] || "Efter", W / 2, 480, 54, { color: "#14301f", weight: 800 }); txt(c, "EFTER", W / 2, 400, 18, { color: "#2f7d4f" });
      c.save(); c.beginPath(); c.rect(0, 0, x, H); c.clip(); bg(c, "#2b2a2f"); txt(c, d.punkter[0] || "Før", W / 2, 480, 54, { color: "#b9b4ab", weight: 800 }); txt(c, "FØR", W / 2, 400, 18, { color: "#8a857c" }); c.restore();
      box(c, x - 2, 0, 4, H, "#fff"); dot(c, x, H / 2 + 120, 22, "#fff"); txt(c, "‹ ›", x, H / 2 + 119, 18, { color: "#222" }); txt(c, d.titel, W / 2, 120, 30, { color: "#fff", alpha: seg(p, 0, 0.15) * (x > W / 2 ? 1 : 0) }); } },
  { id: "gitter", navn: "Plakat i gitter", sek: 5, eks: { titel: "Åbent hus", under: "Lørdag kl. 10-14", punkter: ["Gratis kaffe", "Rundvisning", "Tilbud"] },
    draw(c, p, d) { bg(c, PAPER); const a = out(seg(p, 0.05, 0.35)); box(c, 0, 0, W * a, 300, "#e0301e"); txt(c, d.titel, 40, 190, 64, { align: "left", color: "#fff", weight: 800, alpha: seg(p, 0.2, 0.4), max: W - 80 });
      box(c, 40, 340, (W - 80) * out(seg(p, 0.3, 0.55)), 4, "#111"); txt(c, d.under, 40, 390, 28, { align: "left", color: "#111", alpha: seg(p, 0.4, 0.6) });
      d.punkter.forEach((s, i) => { const t = seg(p, 0.5 + i * 0.1, 0.7 + i * 0.1); txt(c, String(i + 1).padStart(2, "0"), 40, 520 + i * 100, 22, { align: "left", color: "#e0301e", alpha: t, mono: true }); txt(c, s, 110 + (1 - out(t)) * 40, 520 + i * 100, 34, { align: "left", color: "#111", alpha: t, max: W - 150 }); }); } },
  { id: "blaatryk", navn: "Tegning på blåtryk", sek: 6, eks: { titel: "Tilbygning 24 m²", under: "Mål 1:100" },
    draw(c, p, d) { bg(c, NAVY); grid(c, 30, "#fff", 0.12); const t = out(seg(p, 0.1, 0.8)), x = 110, y = 620, w = 320, h = 230;
      line(c, [[x, y], [x, y - h], [x + w / 2, y - h - 130], [x + w, y - h], [x + w, y], [x, y]], "#fff", 4, t); line(c, [[x + 40, y], [x + 40, y - 110], [x + 110, y - 110], [x + 110, y]], "#ffd34d", 3, seg(p, 0.5, 0.8));
      line(c, [[x + 180, y - 60], [x + 280, y - 60], [x + 280, y - 150], [x + 180, y - 150], [x + 180, y - 60]], "#ffd34d", 3, seg(p, 0.6, 0.9)); line(c, [[x, y + 40], [x + w, y + 40]], "#fff", 1.5, seg(p, 0.75, 0.95));
      txt(c, d.under, W / 2, y + 70, 18, { color: "#fff", mono: true, weight: 500, alpha: seg(p, 0.85, 1) }); txt(c, d.titel, W / 2, 150, 36, { color: "#fff", alpha: seg(p, 0, 0.15) }); } },
  { id: "papir", navn: "Kort på bordet", sek: 5, eks: { titel: "Dagens plan", punkter: ["Ring til kunden", "Send tilbud", "Bestil materialer"] },
    draw(c, p, d) { bg(c, "#3a2d22"); txt(c, d.titel, W / 2, 130, 36, { color: "#f3e7d3", alpha: seg(p, 0, 0.15) });
      d.punkter.forEach((s, i) => { const t = seg(p, 0.12 + i * 0.16, 0.34 + i * 0.16), e = out(t); c.save(); c.translate(W / 2 + (rnd(i) - 0.5) * 60, lerp(-200, 330 + i * 150, e)); c.rotate((rnd(i + 5) - 0.5) * 0.22 * e);
        box(c, -190 + 6, -55 + 8, 380, 110, "#000", 0.25 * t, 6); box(c, -190, -55, 380, 110, PAPER, t, 6); txt(c, s, 0, 0, 28, { color: "#222", alpha: t, max: 340 }); c.restore(); }); } },
  { id: "lancering", navn: "Lancering", sek: 4, eks: { titel: "Vi åbner mandag", under: "Sæt kryds i kalenderen" },
    draw(c, p, d) { bg(c, "#efe7da"); const a = back(seg(p, 0.1, 0.45)); c.save(); c.translate(W / 2, 440); c.scale(a, a); txt(c, d.titel, 0, 0, 62, { color: "#17251c", weight: 800, max: W - 70 }); c.restore();
      const b = seg(p, 0.5, 0.7); box(c, W / 2 - 130 * out(b), 560, 260 * out(b), 52, "#d6452c", b, 26); txt(c, d.under, W / 2, 587, 20, { color: "#fff", alpha: seg(p, 0.6, 0.8), max: 230 });
      for (let i = 0; i < 14; i++) { const t = seg(p, 0.45, 1); dot(c, W / 2 + Math.cos(i * 0.9) * 260 * t, 440 + Math.sin(i * 0.9) * 330 * t, 6, ["#d6452c", "#2f7d4f", "#e0a82e"][i % 3], (1 - t) * 0.9); } } },
  { id: "notifikationer", navn: "Notifikationer", sek: 5, eks: { titel: "Mens du sov", punkter: ["Ny ordre: 12.500 kr.", "Tilbud accepteret", "3 nye henvendelser", "Faktura betalt"] },
    draw(c, p, d) { bg(c, "#10131c"); head(c, d, p); d.punkter.forEach((s, i) => { const t = seg(p, 0.15 + i * 0.15, 0.3 + i * 0.15), y = 260 + i * 105 + (1 - out(t)) * -40;
      box(c, 40, y, W - 80, 88, "#232838", t, 20); dot(c, 84, y + 44, 20, [CY, LIME, OR, "#c58cff"][i % 4], t); txt(c, s, 120, y + 44, 22, { align: "left", alpha: t, max: W - 190, weight: 600 }); txt(c, "nu", W - 62, y + 26, 13, { color: DIM, align: "right", alpha: t, weight: 500 }); }); } },
  { id: "flow", navn: "Trin for trin", sek: 6, eks: { titel: "Sådan foregår det", punkter: ["Du skriver", "Vi måler op", "Du får tilbud", "Vi bygger"] },
    draw(c, p, d) { bg(c, "#eef2f7"); txt(c, d.titel, W / 2, 130, 36, { color: "#152033", alpha: seg(p, 0, 0.15) }); const n = d.punkter.length || 1, P = d.punkter.map((_, i) => [i % 2 ? 380 : 160, 290 + i * (520 / Math.max(1, n - 1))]);
      const e = line(c, P, "#3a7bff", 6, out(seg(p, 0.15, 0.85)));
      P.forEach((q, i) => { const t = seg(p, 0.15 + (i / n) * 0.7, 0.28 + (i / n) * 0.7); box(c, q[0] - 60 * back(t), q[1] - 34 * back(t), 120 * back(t), 68 * back(t), "#fff", t, 14); txt(c, String(i + 1), q[0], q[1] - 8, 26, { color: "#3a7bff", alpha: t }); txt(c, d.punkter[i], q[0], q[1] + 56, 20, { color: "#152033", alpha: t, max: 230, weight: 600 }); });
      if (e) dot(c, e[0], e[1], 9, "#ff8a3d"); } },
  { id: "blaek", navn: "Blæk der breder sig", sek: 5, eks: { titel: "Ro", under: "Tag en pause" },
    draw(c, p, d) { bg(c, "#f3efe8"); const t = out(seg(p, 0.05, 0.8)); for (let i = 0; i < 26; i++) dot(c, W / 2 + (rnd(i) - 0.5) * 300 * t, 470 + (rnd(i + 40) - 0.5) * 360 * t, (40 + rnd(i + 7) * 110) * t, "#14181f", 0.16);
      txt(c, d.titel, W / 2, 470, 80, { color: "#fff", alpha: seg(p, 0.45, 0.75), weight: 800 }); txt(c, d.under, W / 2, 800, 22, { color: "#14181f", weight: 500, alpha: seg(p, 0.7, 0.95) }); } },
  { id: "slag", navn: "Ord der slår ned", sek: 3, eks: { titel: "HØJERE", under: "Sig det, så det kan mærkes" },
    draw(c, p, d) { const t = seg(p, 0.08, 0.3), k = lerp(3.2, 1, out(t)), shake = t >= 1 ? Math.sin(p * 90) * 8 * (1 - seg(p, 0.3, 0.5)) : 0; bg(c, OR);
      c.save(); c.translate(W / 2 + shake, 470); c.scale(k, k * 1.5); txt(c, d.titel.toUpperCase(), 0, 0, 120, { color: "#120a06", weight: 900, alpha: t, max: W - 40 }); c.restore(); txt(c, d.under, W / 2, 800, 22, { color: "#120a06", weight: 600, alpha: seg(p, 0.55, 0.8) }); } },
  { id: "taeller", navn: "Tæller", sek: 4, eks: { titel: "dage uden uheld", tal: [365] },
    draw(c, p, d) { bg(c); const mål = d.tal[0] ?? 100, t = out(seg(p, 0.08, 0.8)); txt(c, da(Math.round(mål * t)), W / 2, 440, 170, { weight: 800, color: t >= 1 ? LIME : INK }); txt(c, d.titel, W / 2, 570, 28, { color: DIM, weight: 600 });
      box(c, 90, 660, W - 180, 8, "#182234", 1, 4); box(c, 90, 660, (W - 180) * t, 8, LIME, 1, 4); txt(c, d.under, W / 2, 760, 20, { color: DIM, weight: 500, alpha: seg(p, 0.8, 1) }); } },
  { id: "hologram", navn: "Hologram", sek: 6, eks: { titel: "Projekt X", under: "Scanner …" },
    draw(c, p, d) { bg(c, "#020a10"); const a = p * 3, cx = W / 2, cy = 470, V = [[-1, -1, -1], [1, -1, -1], [1, 1, -1], [-1, 1, -1], [-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]].map(([x, y, z]) => { const X = x * Math.cos(a) - z * Math.sin(a), Z = x * Math.sin(a) + z * Math.cos(a); return [cx + X * 110, cy + y * 110 + Z * 30]; });
      c.globalAlpha = seg(p, 0, 0.2); [[0, 1], [1, 2], [2, 3], [3, 0], [4, 5], [5, 6], [6, 7], [7, 4], [0, 4], [1, 5], [2, 6], [3, 7]].forEach(([i, j]) => line(c, [V[i], V[j]], "#39e6ff", 2)); c.globalAlpha = 1;
      c.fillStyle = "#39e6ff"; c.globalAlpha = 0.12; c.beginPath(); c.moveTo(cx - 60, 760); c.lineTo(cx + 60, 760); c.lineTo(cx + 190, 300); c.lineTo(cx - 190, 300); c.closePath(); c.fill(); c.globalAlpha = 1;
      for (let y = 280; y < 780; y += 6) box(c, 60, y, W - 120, 1, "#39e6ff", 0.07); box(c, 60, 300 + ((p * 3) % 1) * 460, W - 120, 3, "#39e6ff", 0.5); c.strokeStyle = "#39e6ff"; c.lineWidth = 3; c.beginPath(); c.ellipse(cx, 765, 90, 16, 0, 0, 6.2832); c.stroke();
      txt(c, d.titel, W / 2, 150, 38, { color: "#bff6ff", alpha: seg(p, 0.1, 0.3) }); txt(c, d.under, W / 2, 850, 18, { color: "#39e6ff", mono: true, weight: 500, alpha: 0.5 + 0.5 * Math.sin(p * 40) }); } },
  { id: "streg", navn: "Tusch-fremhævning", sek: 4, eks: { titel: "Husk det vigtigste", under: "Ring i dag" },
    draw(c, p, d) { bg(c, "#fbfaf6"); txt(c, d.titel, W / 2, 380, 46, { color: "#1b1b1b", alpha: seg(p, 0, 0.2) }); txt(c, d.under, W / 2, 520, 58, { color: "#1b1b1b", weight: 800, alpha: seg(p, 0.15, 0.35) });
      const t = out(seg(p, 0.35, 0.8)), n = 40, P = Array.from({ length: n + 1 }, (_, i) => { const u = (i / n) * 6.9 - 0.3; return [W / 2 + Math.cos(u) * (210 + rnd(i) * 8), 520 + Math.sin(u) * (62 + rnd(i + 3) * 6)]; });
      line(c, P, "#e23b2e", 5, t); line(c, [[150, 430], [260, 437], [390, 428]], "#e23b2e", 4, seg(p, 0.8, 1)); } },
  { id: "tid", navn: "Tidsringe", sek: 6, eks: { titel: "40 år", under: "siden vi startede", tal: [40] },
    draw(c, p, d) { bg(c, "#0a0604"); const t = out(seg(p, 0.05, 0.85)); for (let i = 0; i < 9; i++) { c.strokeStyle = i % 3 ? "#7a3a12" : "#ffb057"; c.globalAlpha = 0.25 + 0.6 * seg(t, i / 9, (i + 1) / 9); c.lineWidth = 2 + i * 0.6; c.beginPath(); c.ellipse(W / 2, 480, (40 + i * 26) * (0.4 + t * 0.6), (16 + i * 10) * (0.4 + t * 0.6), p * 0.6, 0, 6.2832); c.stroke(); } c.globalAlpha = 1;
      dot(c, W / 2, 480, 34, "#000"); dot(c, W / 2, 480, 60, "#ff8a1f", 0.12); txt(c, d.titel, W / 2, 200, 64, { color: "#ffd9a8", weight: 800, alpha: seg(p, 0.1, 0.3) }); txt(c, d.under, W / 2, 780, 24, { color: "#c98a4b", weight: 500, alpha: seg(p, 0.6, 0.85) }); } },
  { id: "hoejdekort", navn: "Højdekurver", sek: 5, eks: { titel: "Grunden", under: "Fald mod syd: 1,2 m" },
    draw(c, p, d) { bg(c, "#0f1a14"); for (let k = 0; k < 9; k++) { const P = Array.from({ length: 49 }, (_, i) => { const a = (i / 48) * 6.2832, r = (40 + k * 26) * (1 + 0.25 * Math.sin(a * 3 + k * 0.7) + 0.12 * Math.cos(a * 5 - k)); return [W / 2 + Math.cos(a) * r * 1.05, 500 + Math.sin(a) * r * 1.3]; }); line(c, P, k % 3 ? "#3e7d5a" : "#9be3b4", k % 3 ? 1.5 : 2.5, seg(p, 0.05 + k * 0.07, 0.4 + k * 0.07)); }
      txt(c, d.titel, W / 2, 140, 40, { color: "#d9f7e3", alpha: seg(p, 0, 0.2) }); txt(c, d.under, W / 2, 860, 20, { color: "#9be3b4", mono: true, weight: 500, alpha: seg(p, 0.75, 1) }); } },
  { id: "neon", navn: "Neonskilt", sek: 4, eks: { titel: "ÅBENT", under: "hver dag 7-17" },
    draw(c, p, d) { bg(c, "#0a0410"); const on = p > 0.15 && !(p > 0.22 && p < 0.26) && !(p > 0.34 && p < 0.36), col = on ? "#ff4fd8" : "#3a1a33"; c.shadowColor = "#ff4fd8"; c.shadowBlur = on ? 40 : 0; txt(c, d.titel, W / 2, 440, 110, { color: col, weight: 800 });
      c.strokeStyle = on ? "#5cf2ff" : "#16323a"; c.shadowColor = "#5cf2ff"; c.lineWidth = 5; c.beginPath(); if (c.roundRect) c.roundRect(50, 320, W - 100, 240, 30); else c.rect(50, 320, W - 100, 240); c.stroke(); c.shadowBlur = 0; txt(c, d.under, W / 2, 660, 26, { color: "#5cf2ff", weight: 500, alpha: seg(p, 0.4, 0.6) }); } },
  { id: "partikler", navn: "Partikler samler ord", sek: 6, eks: { titel: "JARVIS", under: "samler trådene" },
    draw(c, p, d) { bg(c, "#05070c"); const s = d.titel.toUpperCase().slice(0, 9) || "A", t = out(seg(p, 0.1, 0.75)), n = 140, cw = Math.min(54, (W - 80) / s.length);
      for (let i = 0; i < n; i++) { const li = i % s.length, tx = W / 2 + (li - (s.length - 1) / 2) * cw + (rnd(i) - 0.5) * cw * 0.7, ty = 470 + (rnd(i + 50) - 0.5) * cw * 1.2, a = rnd(i + 9) * 6.28, r = 200 + rnd(i + 3) * 260; dot(c, lerp(W / 2 + Math.cos(a + p * 2) * r, tx, t), lerp(470 + Math.sin(a + p * 2) * r, ty, t), 2.2, i % 4 ? "#9fb4ff" : "#fff", 0.35 + 0.5 * (1 - t)); }
      txt(c, s, W / 2, 470, cw * 1.25, { alpha: seg(p, 0.6, 0.85), weight: 800, max: W - 60 }); txt(c, d.under, W / 2, 620, 22, { color: DIM, weight: 500, alpha: seg(p, 0.8, 1) }); } },
  { id: "drejeskive", navn: "Drejeskive", sek: 6, eks: { titel: "Nyhed", under: "Se den fra alle sider", punkter: ["Massivt egetræ"] },
    draw(c, p, d) { bg(c, "#e9e9ee"); c.fillStyle = "#cfcfd8"; c.beginPath(); c.ellipse(W / 2, 640, 190, 44, 0, 0, 6.2832); c.fill(); const a = p * 6.2832, w = 150 * Math.abs(Math.cos(a)) + 40;
      box(c, W / 2 - w / 2, 360, w, 270, "#2c2f3a", 1, 14); box(c, W / 2 - w / 2, 360, w * 0.35, 270, "#444a5c", 1, 14); for (let i = 0; i < 12; i++) { const u = a + i * 0.5236; dot(c, W / 2 + Math.cos(u) * 175, 640 + Math.sin(u) * 38, 3, "#8d8fa0", Math.sin(u) > 0 ? 0.9 : 0.25); }
      txt(c, d.titel, W / 2, 160, 44, { color: "#16181f", alpha: seg(p, 0, 0.15) }); txt(c, d.punkter[0] || d.under, W / 2, 770, 24, { color: "#555a6b", weight: 600, alpha: seg(p, 0.3, 0.5) }); } },
  { id: "pengestak", navn: "Pengestak", sek: 5, eks: { titel: "Sparet i år", tal: [48000], under: "kr." },
    draw(c, p, d) { bg(c, "#f6f7f4"); const mål = d.tal[0] ?? 1000, t = out(seg(p, 0.1, 0.8)), n = Math.round(14 * t); txt(c, da(Math.round(mål * t)) + (d.under ? " " + d.under : ""), W / 2, 240, 72, { color: "#12251a", weight: 800 }); txt(c, d.titel, W / 2, 150, 26, { color: "#5c6b62", weight: 600 });
      for (let s = 0; s < 3; s++) for (let i = 0; i < Math.max(0, n - s * 3); i++) { const x = W / 2 + (s - 1) * 130, y = 760 - i * 22; box(c, x - 55, y - 9, 110, 20, i % 2 ? "#3f9b68" : "#2f7d4f", 1, 3); box(c, x - 12, y - 9, 24, 20, "#e9e2c8", 1); } box(c, 60, 772, W - 120, 4, "#c9cec9"); } },
  { id: "kvittering", navn: "Kvittering", sek: 6, eks: { titel: "Det får du", punkter: ["Opmåling", "Materialer", "Arbejdsløn", "Oprydning"], tal: [0, 18500, 24000, 1500] },
    draw(c, p, d) { bg(c, "#2a2d36"); const n = d.punkter.length, hgt = (190 + n * 62) * out(seg(p, 0.05, 0.75)); c.save(); c.beginPath(); c.rect(70, 150, W - 140, hgt); c.clip(); box(c, 70, 150, W - 140, 190 + n * 62, "#fbfaf5");
      txt(c, d.titel.toUpperCase(), W / 2, 200, 24, { color: "#222", mono: true }); box(c, 100, 232, W - 200, 2, "#bbb");
      let sum = 0; d.punkter.forEach((s, i) => { const v = d.tal[i]; if (Number.isFinite(v)) sum += v; txt(c, s, 100, 280 + i * 62, 20, { align: "left", color: "#222", mono: true, weight: 500, max: 210 }); txt(c, Number.isFinite(v) ? (v ? da(v) : "gratis") : "", W - 100, 280 + i * 62, 20, { align: "right", color: "#222", mono: true, weight: 500 }); });
      box(c, 100, 250 + n * 62, W - 200, 2, "#222"); txt(c, "I ALT", 100, 295 + n * 62, 24, { align: "left", color: "#222", mono: true }); txt(c, sum ? da(sum) : "", W - 100, 295 + n * 62, 24, { align: "right", color: "#222", mono: true }); c.restore(); } },
  { id: "isbjerg", navn: "Isbjerg", sek: 6, eks: { titel: "Det kunden ser", under: "Det der faktisk ligger bag", punkter: ["Planlægning", "Tilladelser", "Indkøb", "Koordinering"] },
    draw(c, p, d) { bg(c, "#cfe6f5"); const lift = 140 * (1 - out(seg(p, 0.25, 0.7))), wy = 330; box(c, 0, wy, W, H - wy, "#0f3b63"); c.fillStyle = "#fff"; c.beginPath(); c.moveTo(W / 2 - 90, wy); c.lineTo(W / 2 - 20, wy - 150); c.lineTo(W / 2 + 40, wy - 90); c.lineTo(W / 2 + 100, wy); c.closePath(); c.fill();
      c.fillStyle = "#7fb6dc"; c.globalAlpha = 0.85; c.beginPath(); c.moveTo(W / 2 - 150, wy); c.lineTo(W / 2 + 160, wy); c.lineTo(W / 2 + 200, wy + 250 - lift); c.lineTo(W / 2 + 40, wy + 520 - lift * 2); c.lineTo(W / 2 - 170, wy + 300 - lift); c.closePath(); c.fill(); c.globalAlpha = 1;
      txt(c, d.titel, W / 2, 110, 30, { color: "#0f3b63", alpha: seg(p, 0, 0.2) }); txt(c, d.under, W / 2, wy + 40, 18, { color: "#cfe6f5", weight: 500, alpha: seg(p, 0.4, 0.6) });
      d.punkter.forEach((s, i) => txt(c, s, W / 2 + 5, wy + 120 + i * 62, 24, { color: "#06243e", alpha: seg(p, 0.5 + i * 0.1, 0.65 + i * 0.1), max: 250, weight: 800 })); } },
  { id: "tjekliste", navn: "Tjekliste der krydses af", sek: 5, eks: { titel: "Klar til aflevering", punkter: ["Fuger", "Maling", "El-attest", "Rengøring"] },
    draw(c, p, d) { bg(c, "#fffdf5"); txt(c, d.titel, 60, 170, 38, { align: "left", color: "#1b1b1b", max: W - 100 }); line(c, [[60, 205], [W - 60, 208]], "#1b1b1b", 3, seg(p, 0.05, 0.2));
      d.punkter.forEach((s, i) => { const y = 300 + i * 96, t = seg(p, 0.2 + i * 0.16, 0.34 + i * 0.16); line(c, [[60, y - 20], [100, y - 19], [101, y + 20], [61, y + 21], [60, y - 20]], "#1b1b1b", 3, 1); line(c, [[66, y], [78, y + 13], [104, y - 26]], "#2f9e5b", 6, out(t));
        txt(c, s, 130, y, 30, { align: "left", color: t >= 1 ? "#8a8a8a" : "#1b1b1b", max: W - 190, weight: 600 }); if (t > 0) line(c, [[128, y + 2], [128 + Math.min(W - 190, s.length * 16), y + 1]], "#8a8a8a", 2, seg(t, 0.6, 1)); }); } },
  { id: "terminal", navn: "Terminal", sek: 6, eks: { titel: "jarvis", punkter: ["henter data …", "analyserer 128 linjer", "skriver rapport", "færdig ✓"] },
    draw(c, p, d) { bg(c, "#0b0d12"); box(c, 30, 200, W - 60, 560, "#12151d", 1, 16); [OR, "#f2c14e", "#4ad37d"].forEach((col, i) => dot(c, 62 + i * 24, 232, 7, col)); txt(c, d.titel, W / 2, 232, 15, { color: DIM, mono: true, weight: 500 });
      const L = d.punkter, tot = L.reduce((s, x) => s + x.length, 0) || 1; let used = Math.floor(tot * seg(p, 0.08, 0.9));
      L.forEach((s, i) => { const k = Math.max(0, Math.min(s.length, used)); used -= s.length; if (k > 0 || i === 0) txt(c, "› " + s.slice(0, k) + (k < s.length && k >= 0 && Math.floor(p * 12) % 2 ? "▌" : ""), 56, 300 + i * 54, 20, { align: "left", mono: true, weight: 500, color: i === L.length - 1 && k === s.length ? "#4ad37d" : "#c9d4e5", max: W - 110 }); }); } },
];

export const byId = (id) => ANIMS.find((a) => a.id === id) || null;

/** Find den skabelon, brugeren mener ("lav en klaptavle", "graf over omsætning", "tæl op til 365"). */
export function pick(text) {
  const t = String(text || "").toLowerCase();
  const KEYS = { rute: /rute|kort|fra .* til/, klaptavle: /klaptavle|split.?flap|lufthavn/, graf: /graf|kurve|udvikling|stat/, soejleby: /søjle|by af|git.?city/, globus: /globus|verden|globe/, svaerm: /sværm|swarm/, foer_efter: /før.*efter|before/,
    gitter: /plakat|gitter|swiss/, blaatryk: /blåtryk|blueprint|tegning/, papir: /bord|kort på|paper/, lancering: /lancer|åbner|launch/, notifikationer: /notifikation|besked/, flow: /trin|flow|proces/, blaek: /blæk|ink wash/, slag: /slag|slam|råb/,
    taeller: /tæl|counter|dage/, hologram: /hologram|holo/, streg: /tusch|fremhæv|understreg|doodle/, tid: /ringe|år siden|tidsrejse/, hoejdekort: /højdekurve|contour|terræn/, neon: /neon/, partikler: /partik/, drejeskive: /drej|turntable|produkt/, pengestak: /penge|sparet|money/,
    kvittering: /kvittering|receipt|pris/, isbjerg: /isbjerg|iceberg/, tjekliste: /tjekliste|kryds|checklist/, terminal: /terminal|kode/, lag: /lag|skil|teardown/, overskrift: /overskrift|headline|titel/ };
  for (const [id, re] of Object.entries(KEYS)) if (re.test(t)) return id;
  return ANIMS.find((a) => t.includes(a.navn.toLowerCase()))?.id || null;
}

/** Tegn ét billede. Kaster aldrig: en fejl i en skabelon giver bare baggrunden + titlen. */
export function drawFrame(c, id, p, data) {
  const a = byId(id) || ANIMS[0], d = norm(data, a.eks);
  c.save();
  try { c.globalAlpha = 1; c.shadowBlur = 0; c.setLineDash?.([]); a.draw(c, Number.isFinite(p) ? cl(p) : 1, d); } catch { bg(c); txt(c, d.titel, W / 2, H / 2, 40); }
  c.restore();
  return a;
}
