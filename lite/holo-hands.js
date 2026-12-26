// Håndstyring foran kameraet (MediaPipe Hand Landmarker, kører på enheden – billedet forlader aldrig telefonen/computeren).
// Bevægelser:  knib + flyt hånden = drej/vip  ·  to hænder der kniber = zoom  ·  hurtigt knib = vælg det forreste kort
//              åben hånd der svipper opad = kast det forreste kort væk.
// gestureStep er en ren funktion (testes med kunstige håndpunkter); startHands står for kamera og model.

const TASKS = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14";
const MODEL = "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task";

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

/** Beskriv én hånd: størrelse, knib, åben hånd og punkter (21 landmarks, normaliseret 0..1). Ren funktion. */
export function handInfo(lm) {
  const size = Math.max(1e-6, dist(lm[0], lm[9]));
  const pinch = dist(lm[4], lm[8]) / size < 0.38;
  const extended = [8, 12, 16, 20].filter((i) => dist(lm[i], lm[0]) > size * 1.55).length;
  return { size, pinch, open: !pinch && extended >= 4, pinchAt: mid(lm[4], lm[8]), palm: mid(lm[0], lm[9]) };
}

/** Ét billede videre i gestus-maskinen. hands: liste af landmark-lister. Spejlvendt x (selfie-kamera). Ren funktion.
 *  Returnerer { st, events: [{ type: "rotate", dx, dy } | { type: "zoom", d } | { type: "release", v } | { type: "select" } | { type: "flick" }] }. */
export function gestureStep(st = {}, hands = [], t = 0) {
  const ev = [], s = { ...st };
  const info = hands.map(handInfo);
  const pinching = info.filter((h) => h.pinch);
  // to hænder kniber: zoom efter afstanden mellem dem
  if (pinching.length >= 2) {
    const d = dist(pinching[0].pinchAt, pinching[1].pinchAt);
    if (s.mode === "zoom") ev.push({ type: "zoom", d: d - s.zoomD });
    s.mode = "zoom"; s.zoomD = d; s.last = null;
    return { st: s, events: ev };
  }
  if (pinching.length === 1) {
    const p = pinching[0].pinchAt;
    if (s.mode !== "pinch") { s.mode = "pinch"; s.pinchStart = { ...p, t }; s.moved = 0; s.vel = 0; }
    else if (s.last) {
      const dx = -(p.x - s.last.x), dy = p.y - s.last.y;   // spejlvendt: hånd til højre = drej til højre
      s.moved += Math.hypot(dx, dy); s.vel = dx;
      if (Math.abs(dx) + Math.abs(dy) > 0.002) ev.push({ type: "rotate", dx, dy });
    }
    s.last = p;
    return { st: s, events: ev };
  }
  // ingen knib: afslut et igangværende greb
  if (s.mode === "pinch") {
    if (s.moved < 0.03 && t - s.pinchStart.t < 350) ev.push({ type: "select" });
    else ev.push({ type: "release", v: s.vel || 0 });
  }
  if (s.mode === "zoom") ev.push({ type: "release", v: 0 });
  s.mode = null; s.last = null;
  // åben hånd der svipper opad
  const open = info.find((h) => h.open);
  if (open) {
    const trail = [...(s.trail || []).filter((p) => t - p.t < 320), { y: open.palm.y, t }];
    s.trail = trail;
    if (trail.length >= 2 && trail[0].y - open.palm.y > 0.22 && (!s.cool || t > s.cool)) { ev.push({ type: "flick" }); s.cool = t + 900; s.trail = []; }
  } else s.trail = [];
  return { st: s, events: ev };
}

let lib = null;
async function loadLandmarker() {
  if (lib) return lib;
  const { FilesetResolver, HandLandmarker } = await import(/* @vite-ignore */ `${TASKS}/vision_bundle.mjs`);
  const vision = await FilesetResolver.forVisionTasks(`${TASKS}/wasm`);
  const make = (delegate) => HandLandmarker.createFromOptions(vision, { baseOptions: { modelAssetPath: MODEL, delegate }, runningMode: "VIDEO", numHands: 2 });
  lib = await make("GPU").catch(() => make("CPU"));
  return lib;
}

/** Start kamera + håndgenkendelse. on: { rotate, zoom, release, flick, select, status }. Returnerer { stop }. */
export async function startHands(host, on = {}, facing = "user") {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error("Denne enhed giver ikke adgang til kameraet");
  on.status?.("Henter håndgenkendelse (første gang ca. 8 MB) …");
  const [landmarker, stream] = await Promise.all([
    loadLandmarker().catch(() => { throw new Error("Håndgenkendelsen kunne ikke hentes – kræver internet første gang"); }),
    navigator.mediaDevices.getUserMedia({ video: { facingMode: facing, width: 640, height: 480 }, audio: false }).catch(() => { throw new Error("Giv adgang til kameraet for at styre med hænderne"); }),
  ]);
  const box = document.createElement("div");
  box.className = "hr-cam"; box.setAttribute("aria-hidden", "true");
  box.innerHTML = `<video playsinline muted autoplay></video><canvas width="160" height="120"></canvas>`;
  host.appendChild(box);
  const video = box.querySelector("video"), cv = box.querySelector("canvas"), ctx = cv.getContext("2d");
  video.srcObject = stream; await video.play().catch(() => {});
  let st = {}, raf = 0, lastT = -1, lastRun = 0, alive = true;
  const loop = (now) => {
    if (!alive) return;
    raf = requestAnimationFrame(loop);
    if (now - lastRun < 55 || video.readyState < 2 || video.currentTime === lastT) return;   // ~18 billeder/s er nok og sparer batteri
    lastRun = now; lastT = video.currentTime;
    let res;
    try { res = landmarker.detectForVideo(video, now); } catch { return; }
    const hands = res?.landmarks || [];
    ctx.clearRect(0, 0, cv.width, cv.height);
    ctx.fillStyle = "#3ee8ff";
    for (const h of hands) for (const p of h) { ctx.beginPath(); ctx.arc((1 - p.x) * cv.width, p.y * cv.height, 2.2, 0, 6.3); ctx.fill(); }
    if (on.hands) { box.classList.toggle("grab", !!on.hands(hands, now)); return; }   // egen fortolkning af hænderne (fjernsynets markør)
    const out = gestureStep(st, hands, now); st = out.st;
    box.classList.toggle("grab", st.mode === "pinch" || st.mode === "zoom");
    for (const e of out.events) {
      if (e.type === "rotate") on.rotate?.(e.dx, e.dy);
      else if (e.type === "zoom") on.zoom?.(e.d);
      else if (e.type === "release") on.release?.(e.v);
      else if (e.type === "select") on.select?.();
      else if (e.type === "flick") on.flick?.();
    }
  };
  raf = requestAnimationFrame(loop);
  on.status?.("Håndstyring er klar");
  return { stop() { alive = false; cancelAnimationFrame(raf); stream.getTracks().forEach((t) => t.stop()); box.remove(); } };
}
