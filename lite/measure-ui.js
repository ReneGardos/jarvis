// Mål huset på luftfotoet – som målestokken i Google Earth eller et BIM-program med et referencebillede:
// zoom ind, tryk på hjørnerne, se længden af hver side i meter, areal og omkreds; vinkler rettes til 90°.
// Omridset kan gemmes som husets form eller som et udhus/garage. Starter med det omrids Jarvis selv har fundet.
import { esc, toast } from "./core.js";
import { segmentHouse } from "./roof-segment.js";

const dk = (v, d = 2) => Number(v).toFixed(d).replace(".", ",");
const area = (p) => Math.abs(p.reduce((s, a, i) => { const b = p[(i + 1) % p.length]; return s + a[0] * b[1] - b[0] * a[1]; }, 0)) / 2;

/** Ret et punkt, så siden fra prev bliver vinkelret/parallel med referenceretningen (hvis inden for tol grader). Ren funktion. */
export function snapPoint(prev, p, refAngle, tol = 12) {
  const dx = p[0] - prev[0], dy = p[1] - prev[1], L = Math.hypot(dx, dy); if (L < 1e-9) return p;
  const a = Math.atan2(dy, dx), q = Math.PI / 2, rel = a - refAngle, k = Math.round(rel / q), off = rel - k * q;
  if (Math.abs(off) > (tol * Math.PI) / 180) return p;
  const s = refAngle + k * q; return [prev[0] + Math.cos(s) * L, prev[1] + Math.sin(s) * L];
}

/** Sidelængder (m), areal (m²), omkreds (m) og længde × bredde for et omrids i billedpixels. Ren funktion. */
export function measureStats(pts, mpp, closed = true) {
  const n = pts.length, sides = [];
  for (let i = 0; i < n - (closed ? 0 : 1); i++) { const a = pts[i], b = pts[(i + 1) % n]; sides.push(Math.hypot(b[0] - a[0], b[1] - a[1]) * mpp); }
  let lb = null;
  if (closed && n >= 3) {
    let best = null;
    for (let i = 0; i < n; i++) {
      const a = pts[i], b = pts[(i + 1) % n], ang = Math.atan2(b[1] - a[1], b[0] - a[0]), c = Math.cos(ang), s = Math.sin(ang);
      const us = pts.map((p) => p[0] * c + p[1] * s), vs = pts.map((p) => -p[0] * s + p[1] * c);
      const w = (Math.max(...us) - Math.min(...us)) * mpp, h = (Math.max(...vs) - Math.min(...vs)) * mpp;
      if (!best || w * h < best.w * best.h) best = { w, h };
    }
    lb = { l: Math.max(best.w, best.h), b: Math.min(best.w, best.h) };
  }
  return { sides, area: closed && n >= 3 ? area(pts) * mpp * mpp : 0, perim: sides.reduce((s, v) => s + v, 0), lb };
}

/**
 * Åbn måleværktøjet. opts: { air (luftfoto med bbox, size, data), ring (UTM-omrids at starte med eller null), title,
 *   bbrArea, onSave(ringUtm, as) } – as = "hus" | "Garage" | "Carport" | "Udhus/skur" | "Anneks".
 */
export function openMeasure({ air, ring = null, title = "Mål huset", bbrArea = null, onSave }) {
  const S = air.size || 768, [x0, , x1, y1] = air.bbox, mpp = (x1 - x0) / S;
  const toPx = ([X, Y]) => [(X - x0) / mpp, (y1 - Y) / mpp], toUtm = ([px, py]) => [x0 + px * mpp, y1 - py * mpp];
  let pts = ring?.length >= 3 ? ring.map(toPx) : [], closed = pts.length >= 3, snap = true, hist = [], drag = null;
  let zoom = 1, pan = [0, 0];
  const el = document.createElement("div");
  el.className = "mz"; el.setAttribute("role", "dialog"); el.setAttribute("aria-label", title);
  el.innerHTML = `<div class="mz-top"><b>📏 ${esc(title)}</b><span class="mz-hint" id="mzHint"></span><button class="mz-x" type="button" aria-label="Luk">✕</button></div>
    <div class="mz-stage" id="mzStage"><div class="mz-world" id="mzWorld"><img src="${air.data}" alt="Luftfoto" draggable="false"><svg id="mzSvg" viewBox="0 0 ${S} ${S}"></svg></div>
      <div class="mz-zoom"><button type="button" data-z="in" aria-label="Zoom ind">＋</button><button type="button" data-z="out" aria-label="Zoom ud">－</button><button type="button" data-z="fit" aria-label="Hele billedet">⤢</button></div></div>
    <div class="mz-panel"><div class="mz-stats" id="mzStats"></div>
      <div class="mz-btns"><button class="btn ghost sm" type="button" data-a="undo">↶ Fortryd</button><button class="btn ghost sm" type="button" data-a="clear">Ryd</button>
        <button class="btn ghost sm${snap ? " on" : ""}" type="button" data-a="snap" aria-pressed="true">∟ Ret vinkler</button><button class="btn sub sm" type="button" data-a="auto">📐 Find taget (tryk på det)</button></div>
      <div class="mz-btns"><button class="btn sm" type="button" data-a="save">✓ Brug som husets omrids</button>
        <select data-a="as" aria-label="Gem som bygning"><option value="">… eller gem som:</option><option>Garage</option><option>Carport</option><option>Udhus/skur</option><option>Anneks</option></select></div></div>`;
  document.body.appendChild(el);
  const stage = el.querySelector("#mzStage"), world = el.querySelector("#mzWorld"), svg = el.querySelector("#mzSvg"), hint = el.querySelector("#mzHint");
  let autoMode = false;
  const scale = () => stage.clientWidth / S * zoom; // skærm-px pr. billed-px
  const apply = () => { world.style.transform = `translate(${pan[0]}px, ${pan[1]}px) scale(${zoom})`; draw(); };
  const fit = () => { const w = stage.clientWidth, h = stage.clientHeight, base = Math.min(w, h); world.style.width = world.style.height = base + "px"; zoom = 1; pan = [(w - base) / 2, (h - base) / 2]; apply(); };
  const toImg = (cx, cy) => { const r = stage.getBoundingClientRect(), base = parseFloat(world.style.width) || stage.clientWidth; return [((cx - r.left - pan[0]) / zoom) * (S / base), ((cy - r.top - pan[1]) / zoom) * (S / base)]; };
  const zoomAt = (f, cx, cy) => { const r = stage.getBoundingClientRect(), px = cx - r.left, py = cy - r.top, nz = Math.max(1, Math.min(14, zoom * f)); pan = [px - ((px - pan[0]) * nz) / zoom, py - ((py - pan[1]) * nz) / zoom]; zoom = nz; apply(); };
  // centrer på omridset/huset og zoom ind fra start
  const focus = () => { fit(); if (pts.length) { const c = pts.reduce((a, p) => [a[0] + p[0] / pts.length, a[1] + p[1] / pts.length], [0, 0]), base = parseFloat(world.style.width), r = stage.getBoundingClientRect(); zoom = 2.6; pan = [r.width / 2 - (c[0] * base / S) * zoom, r.height / 2 - (c[1] * base / S) * zoom]; apply(); } };

  function draw() {
    const k = 1 / (scale() || 1), st = measureStats(pts, mpp, closed), fs = 13 * k * (S / (stage.clientWidth || S));
    const kk = S / (parseFloat(world.style.width) || S) / zoom; // billed-px pr. skærm-px
    let h = "";
    if (pts.length) h += `<${closed ? "polygon" : "polyline"} class="mz-poly" points="${pts.map((p) => p.join(",")).join(" ")}" stroke-width="${2.2 * kk}"/>`;
    pts.forEach((a, i) => {
      if (!closed && i === pts.length - 1) return;
      const b = pts[(i + 1) % pts.length], mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2, L = st.sides[i]; if (L == null) return;
      let ang = (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI; if (ang > 90) ang -= 180; if (ang < -90) ang += 180;
      h += `<g transform="translate(${mx} ${my}) rotate(${ang})"><rect x="${-24 * kk}" y="${-19 * kk}" width="${48 * kk}" height="${15 * kk}" rx="${4 * kk}" class="mz-lab-bg"/><text y="${-8 * kk}" font-size="${11 * kk}" text-anchor="middle" class="mz-lab">${dk(L)} m</text></g>`;
    });
    pts.forEach((p, i) => { h += `<circle class="mz-pt${i === 0 ? " first" : ""}" cx="${p[0]}" cy="${p[1]}" r="${(i === 0 && !closed ? 8 : 6) * kk}" stroke-width="${2 * kk}" data-i="${i}"/>`; });
    if (closed && pts.length >= 3) { const c = pts.reduce((a, p) => [a[0] + p[0] / pts.length, a[1] + p[1] / pts.length], [0, 0]); h += `<text x="${c[0]}" y="${c[1]}" font-size="${15 * kk}" text-anchor="middle" class="mz-area">${dk(st.area, 1)} m²</text>`; }
    svg.innerHTML = h; void fs;
    el.querySelector("#mzStats").innerHTML = pts.length < 2 ? `<span class="muted">Tryk på husets hjørner én efter én (zoom ind med ＋ eller to fingre). Tryk på det første hjørne for at lukke.</span>`
      : `<div><b>${closed ? dk(st.area, 1) + " m²" : "Åbent omrids"}</b>${st.lb ? ` · ${dk(st.lb.l, 1)} × ${dk(st.lb.b, 1)} m` : ""} · omkreds ${dk(st.perim, 1)} m · ${pts.length} hjørner${bbrArea && closed ? ` · BBR ${bbrArea} m² (${Math.round((st.area / bbrArea) * 100)} %)` : ""}</div>
         <div class="mz-sides">${st.sides.map((L, i) => `<span>${String.fromCharCode(65 + (i % 26))} ${dk(L)} m</span>`).join("")}</div>`;
    hint.textContent = autoMode ? "Tryk på taget" : closed ? "Træk i hjørnerne for at rette" : pts.length ? "Næste hjørne …" : "";
  }
  const push = () => { hist.push(JSON.stringify({ pts, closed })); if (hist.length > 60) hist.shift(); };
  const addPoint = (p) => {
    if (closed) return;
    if (pts.length >= 3) { const f = pts[0], kk = S / (parseFloat(world.style.width) || S) / zoom; if (Math.hypot(p[0] - f[0], p[1] - f[1]) < 16 * kk) { push(); closed = true; draw(); return; } }
    push();
    if (snap && pts.length >= 2) p = snapPoint(pts[pts.length - 1], p, Math.atan2(pts[1][1] - pts[0][1], pts[1][0] - pts[0][0]));
    pts.push(p); draw();
  };

  // Pegeredskaber: tryk = hjørne, træk = flyt hjørne eller panorer, to fingre = zoom
  const ptrs = new Map(); let downAt = null, moved = false, pinch = null;
  stage.addEventListener("pointerdown", (e) => {
    if (e.target.closest(".mz-zoom")) return;
    stage.setPointerCapture(e.pointerId); ptrs.set(e.pointerId, [e.clientX, e.clientY]); downAt = [e.clientX, e.clientY]; moved = false;
    if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), z: zoom }; drag = null; return; }
    const hit = e.target.closest(".mz-pt"); drag = hit ? { i: +hit.dataset.i, saved: false } : { pan: [...pan], at: [e.clientX, e.clientY] };
  });
  stage.addEventListener("pointermove", (e) => {
    if (!ptrs.has(e.pointerId)) return; ptrs.set(e.pointerId, [e.clientX, e.clientY]);
    if (pinch && ptrs.size === 2) { const [a, b] = [...ptrs.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); zoomAt((pinch.z * d) / pinch.d / zoom, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2); return; }
    if (!drag || Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]) < 5) return; moved = true;
    if (drag.i != null) { if (!drag.saved) { push(); drag.saved = true; } pts[drag.i] = toImg(e.clientX, e.clientY); draw(); }
    else { pan = [drag.pan[0] + e.clientX - drag.at[0], drag.pan[1] + e.clientY - drag.at[1]]; apply(); }
  });
  const up = (e) => {
    ptrs.delete(e.pointerId); if (ptrs.size < 2) pinch = null;
    if (!moved && drag && downAt && ptrs.size === 0) {
      const p = toImg(e.clientX, e.clientY);
      if (autoMode) { autoMode = false; runAuto(p); }
      else if (drag.i === 0 && !closed && pts.length >= 3) { push(); closed = true; draw(); }
      else if (drag.i == null) addPoint(p);
    }
    if (ptrs.size === 0) drag = null;
  };
  stage.addEventListener("pointerup", up); stage.addEventListener("pointercancel", up);
  stage.addEventListener("wheel", (e) => { e.preventDefault(); zoomAt(e.deltaY < 0 ? 1.18 : 1 / 1.18, e.clientX, e.clientY); }, { passive: false });
  el.querySelector(".mz-zoom").onclick = (e) => { const z = e.target.closest("[data-z]")?.dataset.z, r = stage.getBoundingClientRect(); if (z === "fit") return fit(); zoomAt(z === "in" ? 1.5 : 1 / 1.5, r.left + r.width / 2, r.top + r.height / 2); };

  async function runAuto(seed) {
    try {
      const img = new Image(); await new Promise((ok, no) => { img.onload = ok; img.onerror = no; img.src = air.data; });
      const c = document.createElement("canvas"); c.width = S; c.height = S; const g = c.getContext("2d", { willReadFrequently: true }); g.drawImage(img, 0, 0, S, S);
      const r = segmentHouse(g.getImageData(0, 0, S, S).data, S, mpp, seed, { bbrArea, searchM: 4 });
      if (!r) throw new Error("Fandt ikke et tag der");
      push(); pts = r.ringPx; closed = true; draw(); toast(`Taget fundet: ${r.area} m² – ret hjørnerne, hvis de ikke sidder rigtigt`);
    } catch (e) { toast("⚠️ " + e.message); }
  }
  el.querySelector(".mz-panel").onclick = (e) => {
    const a = e.target.closest("[data-a]")?.dataset.a; if (!a || a === "as") return;
    if (a === "undo") { const h = hist.pop(); if (h) ({ pts, closed } = JSON.parse(h)); draw(); }
    if (a === "clear") { push(); pts = []; closed = false; draw(); }
    if (a === "snap") { snap = !snap; e.target.classList.toggle("on", snap); e.target.setAttribute("aria-pressed", String(snap)); }
    if (a === "auto") { autoMode = true; draw(); toast("Tryk midt på taget"); }
    if (a === "save") { if (!closed || pts.length < 3) return toast("Luk omridset først (tryk på første hjørne)"); onSave?.(pts.map(toUtm), "hus"); close(); }
  };
  el.querySelector('[data-a="as"]').onchange = (e) => { const v = e.target.value; if (!v) return; if (!closed || pts.length < 3) { e.target.value = ""; return toast("Luk omridset først"); } onSave?.(pts.map(toUtm), v); close(); };
  const close = () => { el.remove(); removeEventListener("keydown", key); };
  const key = (e) => { if (e.key === "Escape") close(); if ((e.ctrlKey || e.metaKey) && e.key === "z") { const h = hist.pop(); if (h) ({ pts, closed } = JSON.parse(h)); draw(); } };
  addEventListener("keydown", key);
  el.querySelector(".mz-x").onclick = close;
  requestAnimationFrame(focus);
  return { close };
}
