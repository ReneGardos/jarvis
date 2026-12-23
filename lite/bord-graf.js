// Tegner Bordets grafer på et canvas (1000 × 620): søjler, linje, lagkage og tabel. light = hvid baggrund (til PDF).
import { COLORS, fmtNum } from "./bord.js";
export const GW = 1000, GH = 620;
const nice = (max) => { const p = 10 ** Math.floor(Math.log10(max || 1)); for (const k of [1, 1.5, 2, 2.5, 3, 4, 5, 7.5, 10]) if (k * p >= max * 0.9999) return k * p; return max; };
/** k = 0–1: hvor langt grafen er groet frem. */
export function drawChart(c, chart, { k = 1, light = false } = {}) {
  const ink = light ? "#1c2733" : "#e3f2fd", soft = light ? "rgba(20,40,60,.16)" : "rgba(130,190,255,.16)", mute = light ? "#5a6b7b" : "#8fb3cf", items = chart.items, e = 1 - (1 - k) ** 3;
  c.save(); c.clearRect(0, 0, GW, GH); if (light) { c.fillStyle = "#ffffff"; c.fillRect(0, 0, GW, GH); }
  c.textBaseline = "alphabetic"; c.fillStyle = ink; c.font = "700 34px system-ui, sans-serif"; c.textAlign = "left"; if (chart.title) c.fillText(chart.title, 34, 52, 930);
  if (chart.from) { c.font = "500 19px system-ui, sans-serif"; c.fillStyle = mute; c.textAlign = "right"; c.fillText(chart.from === "ai" ? "Tal fra AI – tjek dem" : "Fra dine egne tal", 966, 605); }
  if (!items.length) { c.fillStyle = mute; c.font = "500 28px system-ui, sans-serif"; c.textAlign = "center"; c.fillText("Sig fx “tilføj januar 10”", GW / 2, GH / 2); c.restore(); return; }
  if (chart.type === "pie") pie(); else if (chart.type === "table") table(); else axes();
  c.restore();
  function pie() {
    const sum = items.reduce((a, x) => a + Math.max(0, x.value), 0) || 1, cx = 300, cy = 335, r = 225; let a = -Math.PI / 2;
    items.forEach((x, i) => { const d = (Math.max(0, x.value) / sum) * Math.PI * 2 * e; c.beginPath(); c.moveTo(cx, cy); c.arc(cx, cy, r, a, a + d); c.closePath(); c.fillStyle = COLORS[i % COLORS.length]; c.fill(); c.strokeStyle = light ? "#fff" : "#0b1220"; c.lineWidth = 4; c.stroke(); a += d; });
    c.beginPath(); c.arc(cx, cy, r * 0.5, 0, 7); c.fillStyle = light ? "#fff" : "#0b1220"; c.fill();
    const h = Math.min(46, 440 / items.length); items.forEach((x, i) => { const y = 130 + i * h; c.fillStyle = COLORS[i % COLORS.length]; c.fillRect(590, y - h * 0.45, h * 0.5, h * 0.5); c.fillStyle = ink; c.textAlign = "left"; c.font = `500 ${Math.min(26, h * 0.6)}px system-ui, sans-serif`; c.fillText(x.label, 590 + h * 0.75, y, 200); c.textAlign = "right"; c.fillStyle = mute; c.fillText(`${fmtNum(x.value, chart.unit)} · ${Math.round((Math.max(0, x.value) / sum) * 100)} %`, 966, y); });
  }
  function table() {
    const h = Math.min(54, 520 / (items.length + 1)), fs = Math.min(27, h * 0.52); let y = 84;
    c.fillStyle = soft; c.fillRect(34, y, 932, h); c.font = `700 ${fs}px system-ui, sans-serif`; c.fillStyle = ink; c.textAlign = "left"; c.fillText("Navn", 52, y + h * 0.66); c.textAlign = "right"; c.fillText(chart.unit || "Værdi", 948, y + h * 0.66); y += h;
    c.font = `500 ${fs}px system-ui, sans-serif`; items.forEach((x, i) => { if (i / items.length > e) return; c.strokeStyle = soft; c.lineWidth = 2; c.beginPath(); c.moveTo(34, y + h); c.lineTo(966, y + h); c.stroke(); c.fillStyle = ink; c.textAlign = "left"; c.fillText(x.label, 52, y + h * 0.66, 560); c.textAlign = "right"; c.fillText(fmtNum(x.value), 948, y + h * 0.66); y += h; });
  }
  function axes() {
    const max = nice(Math.max(...items.map((x) => x.value), 0) || 1), low = Math.min(...items.map((x) => x.value), 0), min = low < 0 ? -nice(-low) : 0, L = 110, R = 966, T = 96, B = 530, Y = (v) => B - ((v - min) / (max - min)) * (B - T);
    c.font = "500 20px system-ui, sans-serif"; for (let i = 0; i <= 4; i++) { const v = min + ((max - min) * i) / 4, y = Y(v); c.strokeStyle = soft; c.lineWidth = 2; c.beginPath(); c.moveTo(L, y); c.lineTo(R, y); c.stroke(); c.fillStyle = mute; c.textAlign = "right"; c.fillText(fmtNum(v), L - 12, y + 7); }
    if (chart.unit) { c.textAlign = "left"; c.fillStyle = mute; c.fillText(chart.unit, L - 60, T - 14); }
    const step = (R - L) / items.length, w = Math.min(110, step * 0.64), every = Math.ceil(items.length / 14), fs = Math.max(15, Math.min(23, step * 0.24));
    const X = (i) => L + step * (i + 0.5);
    if (chart.type === "line") {
      const p = items.map((x, i) => [X(i), Y(x.value)]); c.save(); c.beginPath(); c.rect(0, 0, L + (R - L) * e + 8, GH); c.clip();
      const g = c.createLinearGradient(0, T, 0, B); g.addColorStop(0, light ? "rgba(2,136,209,.28)" : "rgba(79,195,247,.38)"); g.addColorStop(1, "rgba(79,195,247,0)");
      c.beginPath(); p.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); c.lineTo(p.at(-1)[0], Y(0)); c.lineTo(p[0][0], Y(0)); c.closePath(); c.fillStyle = g; c.fill();
      c.beginPath(); p.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); c.strokeStyle = light ? "#0288d1" : COLORS[0]; c.lineWidth = 6; c.lineJoin = "round"; c.stroke(); for (const [x, y] of p) { c.beginPath(); c.arc(x, y, 8, 0, 7); c.fillStyle = light ? "#0288d1" : "#e1f5fe"; c.fill(); } c.restore();
    } else items.forEach((x, i) => { const kk = Math.max(0, Math.min(1, e * 1.6 - (i / items.length) * 0.6)), y = Y(x.value * kk), z = Y(0), g = c.createLinearGradient(0, Math.min(y, z), 0, Math.max(y, z)); g.addColorStop(0, light ? "#0288d1" : COLORS[0]); g.addColorStop(1, light ? "#4fb3e8" : "#2a6fdb"); c.fillStyle = g; c.beginPath(); c.roundRect ? c.roundRect(X(i) - w / 2, Math.min(y, z), w, Math.max(2, Math.abs(z - y)), 8) : c.rect(X(i) - w / 2, Math.min(y, z), w, Math.max(2, Math.abs(z - y))); c.fill(); });
    c.globalAlpha = Math.max(0, e * 2 - 1);
    items.forEach((x, i) => { if (items.length <= 14) { c.fillStyle = ink; c.textAlign = "center"; c.font = `700 ${fs}px system-ui, sans-serif`; c.fillText(fmtNum(x.value), X(i), Math.min(Y(x.value), Y(0)) - 14); } }); c.globalAlpha = 1;
    items.forEach((x, i) => { if (i % every) return; c.fillStyle = mute; c.textAlign = "center"; c.font = `500 ${fs}px system-ui, sans-serif`; c.fillText(x.label, X(i), B + 34, step * every * 0.95); });
  }
}
