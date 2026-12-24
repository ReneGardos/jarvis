// Maler Lærredets scener på et canvas (1000 × 700). Bruges af Lærredet og af Bordet, så en tegning ser ens ud begge steder.
import { H, W, center, curve, frameAt, outline, view } from "./sketch.js";
import { paintBack } from "./sketch-back.js";
import { moveScene } from "./sketch-move.js";

const tone = (h, k) => { const c = [1, 3, 5].map((i) => parseInt((h.length === 4 ? "#" + [...h.slice(1)].map((x) => x + x).join("") : h).slice(i, i + 2), 16)); return `rgb(${c.map((v) => Math.round(k > 0 ? v + (255 - v) * k : v * (1 + k))).join(",")})`; };
/** Lyset falder oppe fra venstre: større flader bliver lidt lysere foroven og mørkere forneden, så tegningen ikke er flad. */
function light(c, p, fill) {
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (const [x, y] of p) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if ((x1 - x0) * (y1 - y0) < 260 || !/^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(fill)) return fill; const g = c.createLinearGradient(x0 + (x1 - x0) * 0.3, y0, x0 + (x1 - x0) * 0.7, y1); g.addColorStop(0, tone(fill, 0.13)); g.addColorStop(0.45, fill); g.addColorStop(1, tone(fill, -0.15)); return g;
}
/** Én figur. k < 1 = på vej ind (toner og vokser frem). */
export function paintShape(c, sh, k = 1) {
  if (k <= 0) return;
  c.save();
  c.globalAlpha *= Math.min(1, k) * (sh.opacity ?? 1);
  if (k < 1) { const [cx, cy] = center(sh); const z = 0.6 + 0.4 * k; c.translate(cx, cy); c.scale(z, z); c.translate(-cx, -cy); }
  c.lineJoin = "round"; c.lineCap = "round";
  if (sh.kind === "text") {
    c.font = `600 ${sh.size}px system-ui, sans-serif`; c.textAlign = "center"; c.textBaseline = "alphabetic"; c.fillStyle = sh.fill; c.fillText(sh.text, sh.x, sh.y);
  } else if (sh.kind === "line") {
    c.beginPath(); (sh.smooth ? curve(sh.points) : sh.points).forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
    c.strokeStyle = sh.stroke !== "none" ? sh.stroke : sh.fill !== "none" ? sh.fill : "#fff"; c.lineWidth = sh.width; c.stroke();
  } else {
    const p = outline(sh, 64); c.beginPath(); p.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); c.closePath();
    if (sh.fill !== "none") { c.fillStyle = sh.flat || sh.opacity < 1 ? sh.fill : light(c, p, sh.fill); c.fill(); }
    if (sh.stroke !== "none" && sh.width > 0) { c.strokeStyle = sh.stroke; c.lineWidth = sh.width; c.stroke(); }
  }
  c.restore();
}

/** Baggrunden: landskab eller farve med svagt gitter. */
export function background(c, scene) {
  if (paintBack(c, scene.back)) return;
  c.fillStyle = scene.bg || "#0b1220"; c.fillRect(0, 0, W, H);
  c.strokeStyle = "rgba(255,255,255,0.05)"; c.lineWidth = 1;
  for (let x = 50; x < W; x += 50) { c.beginPath(); c.moveTo(x, 0); c.lineTo(x, H); c.stroke(); }
  for (let y = 50; y < H; y += 50) { c.beginPath(); c.moveTo(0, y); c.lineTo(W, y); c.stroke(); }
}

/** Et billede af filmen til tiden t (sekunder). */
export function drawFrame(c, raw, t) {
  const scene = view(moveScene(raw, t));
  background(c, scene);
  const f = frameAt(scene, t);
  const back = (sh) => !!sh.group && !!scene.behind?.includes(sh.group);
  const paint = (sh) => {
    const m = f.get(sh.id); if (!m || m.alpha <= 0) return;
    const [cx, cy] = center(sh);
    c.save(); c.globalAlpha = m.alpha;
    c.translate(cx + m.dx, cy + m.dy); c.rotate((m.rot * Math.PI) / 180); c.scale(m.scale, m.scale); c.translate(-cx, -cy);
    paintShape(c, sh, 1); c.restore();
  };
  if (scene.behind?.length) { c.save(); c.beginPath(); c.rect(0, 0, W, scene.horizon); c.clip(); scene.shapes.filter(back).forEach(paint); c.restore(); }   // solen står op bag græsset
  scene.shapes.filter((sh) => !back(sh)).forEach(paint);
}
/** Hele tegningen, stående stille. */
export function drawScene(c, scene) { background(c, scene); view(scene).shapes.forEach((sh) => paintShape(c, sh, 1)); }

// ---------- Film ----------
/** Hvilket videoformat kan browseren optage? Ren funktion (til test). */
export function pickMime(isSupported) {
  return ["video/mp4;codecs=avc1", "video/mp4", "video/webm;codecs=vp9", "video/webm"].find((m) => { try { return isSupported(m); } catch { return false; } }) || "";
}
const recMime = () => pickMime((m) => globalThis.MediaRecorder?.isTypeSupported?.(m));
export const canRecord = (cv) => !!recMime() && !!cv.captureStream;
/** Optag et canvas i len sekunder → Blob. frame(t) tegner billedet (udelades, når canvas selv tegner). left(sek.) til nedtælling. */
export async function recordCanvas(cv, len, frame, left) {
  const mime = recMime(), stream = cv.captureStream(30), chunks = [], rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 5_000_000 });
  rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  const done = new Promise((r) => (rec.onstop = r)); rec.start(250);
  const t0 = performance.now(); let shown = -1;
  await new Promise((r) => { const tick = (now) => { const t = Math.max(0, (now - t0) / 1000), l = Math.ceil(len - t); frame?.(t); if (l !== shown && l > 0) { shown = l; left?.(l); } if (t < len) requestAnimationFrame(tick); else r(); }; requestAnimationFrame(tick); });
  rec.stop(); await done; stream.getTracks().forEach((x) => x.stop());
  return new Blob(chunks, { type: mime.split(";")[0] });
}
