// Holo-rummet: forsidens kort svæver i en 3D-ring rundt om dig, som på en film-HUD.
// Drej med fingeren (eller hånden foran kameraet), zoom med to fingre, tryk for at hente et kort frem,
// kast det væk med et swipe opad, og tal/skriv: "vis fakturaer", "fjern vejret", "læg elpris på", "vis huset i 3D".
// Rene funktioner øverst (testes i node); DOM nederst. CSS 3D, så kortene er rigtige, skarpe og læsbare.
import { $, esc, state, STT_API } from "./core.js";
import { widgetAsk } from "./widget-lib.js";

// ---------------- rene funktioner ----------------

/** Vinkler (grader) for n kort på en ring. Kortene fylder højst ~300° så man kan se, hvor ringen starter. Ren funktion. */
export function ringLayout(n, { maxArc = 300, minStep = 24, maxStep = 42 } = {}) {
  if (n <= 0) return { step: 0, angles: [] };
  const step = n === 1 ? 0 : Math.max(minStep, Math.min(maxStep, maxArc / (n - 1)));
  return { step, angles: Array.from({ length: n }, (_, i) => i * step) };
}

/** Radius så kort af en given bredde ikke overlapper. Ren funktion. */
export function ringRadius(cardW, step) {
  if (!step) return 0;
  return Math.round((cardW * 1.08) / (2 * Math.tan((step * Math.PI) / 360)));
}

/** Hvilket kort står forrest ved en given drejning? Ren funktion. */
export function frontIndex(rot, angles) {
  if (!angles.length) return -1;
  let best = 0, bestD = Infinity;
  angles.forEach((a, i) => {
    const d = Math.abs((((a + rot) % 360) + 540) % 360 - 180);
    if (d < bestD) { bestD = d; best = i; }
  });
  return best;
}

/** Drejning der sætter kort i forrest (korteste vej fra nuværende). Ren funktion. */
export function rotationFor(i, angles, cur = 0) {
  const target = -angles[i];
  const k = Math.round((cur - target) / 360);
  return target + k * 360;
}

/** Er en bevægelse et "kast væk"? Opad, hurtigt og langt nok. Ren funktion. */
export const isFlickAway = (dx, dy, ms) => dy < -70 && Math.abs(dy) > Math.abs(dx) * 1.4 && ms < 450 && (-dy / Math.max(ms, 1)) > 0.35;

/** Talt/skrevet kommando i rummet → handling. Ren funktion. */
export function roomCommand(text) {
  const raw = String(text || "").trim().replace(/[.!?]+$/, "");
  const t = raw.toLowerCase();
  if (!t) return null;
  if (/^(luk|afslut|tilbage|stop)\b/.test(t)) return { action: "close" };
  if (/hologram|i 3d|3d-tegning|vis (huset|tegningen|bygningen)|tegning i 3d/.test(t)) return { action: "hologram" };
  if (/^(drej|næste|videre)\b/.test(t)) return { action: /venstre|forrige|tilbage/.test(t) ? "prev" : "next" };
  if (/^(forrige)\b/.test(t)) return { action: "prev" };
  const w = widgetAsk(raw);
  if (w?.action === "remove") return { action: "remove", subject: w.subject };
  if (w?.action === "add") return { action: "add", subject: w.subject, ask: w };
  const m = t.match(/^(?:vis|find|åbn|hent|gå til|zoom (?:ind )?på)\s+(?:mig\s+)?(?:kortet\s+|mine\s+|min\s+|mit\s+)?(.+)$/);
  if (m) return { action: "focus", subject: m[1] };
  const r = t.match(/^(?:fjern|kast|skjul|slet)\s+(?:kortet\s+)?(.+?)(?:\s+væk)?$/);
  if (r) return { action: "remove", subject: r[1] };
  return { action: "chat", text: raw };
}

/** Find det kort, en tekst peger på (titel, stamme af ord). Ren funktion. */
export function matchCard(subject, cards) {
  const t = String(subject || "").toLowerCase().replace(/[^\p{L}\p{N} ]/gu, " ").trim();
  if (!t) return -1;
  const words = t.split(/\s+/).filter((w) => w.length > 2).map((w) => w.slice(0, Math.max(4, w.length - 2)));
  let best = -1, score = 0;
  cards.forEach((c, i) => {
    const title = String(c.title || "").toLowerCase();
    let s = title.includes(t) ? 10 : 0;
    for (const w of words) if (title.includes(w)) s += 3;
    if (s > score) { score = s; best = i; }
  });
  return best;
}

// ---------------- DOM ----------------
let R = null;   // rummets tilstand, mens det er åbent

/** Åbn rummet. cards: [{ key, title, html }], deps: { onRemove(key), onOpen(key), onAdd(ask), onChat(text), onHologram() }. */
export function openHoloRoom(cards, deps = {}) {
  closeHoloRoom();
  const el = document.createElement("div");
  el.id = "holoRoom"; el.className = "holo-room"; el.setAttribute("role", "dialog"); el.setAttribute("aria-label", "Holo-rum");
  el.innerHTML = `
    <div class="hr-floor" aria-hidden="true"></div>
    <div class="hr-stage" id="hrStage"><div class="hr-ring" id="hrRing"></div></div>
    <div class="hr-top"><span class="hr-title">HOLO-RUM</span><span class="hr-hint" id="hrHint">Træk for at dreje · knib for at zoome · tryk for at hente frem · swipe op for at fjerne</span>
      <button type="button" class="hr-btn" id="hrHands" aria-pressed="false" title="Styr med hænderne foran kameraet">✋ Hænder</button>
      <button type="button" class="hr-btn" id="hrClose" aria-label="Luk Holo-rummet">✕</button></div>
    <div class="hr-dots" id="hrDots" aria-hidden="true"></div>
    <form class="hr-cmd" id="hrCmd" role="search">
      <button type="button" class="hr-mic" id="hrMic" aria-label="Hold for at tale">🎙</button>
      <input id="hrIn" autocomplete="off" enterkeyhint="send" placeholder="Sig eller skriv: vis fakturaer · fjern vejret · vis huset i 3D" aria-label="Kommando til Jarvis"/>
    </form>
    <div class="hr-say" id="hrSay" aria-live="polite"></div>`;
  document.body.appendChild(el);
  document.documentElement.classList.add("holo-open");
  R = { el, cards: cards.slice(), rot: 0, tilt: -6, zoom: 0, vel: 0, focus: -1, deps, raf: 0, hands: null };
  build();
  wire();
  requestAnimationFrame(() => el.classList.add("on"));
  say(`${R.cards.length} kort i rummet`);
  return R;
}

export function closeHoloRoom() {
  if (!R) return;
  cancelAnimationFrame(R.raf);
  try { R.hands?.stop(); } catch {}
  R.el.remove(); document.documentElement.classList.remove("holo-open");
  removeEventListener("keydown", onKey);
  R = null;
}

export const holoRoomOpen = () => !!R;

function build() {
  const ring = $("#hrRing", R.el);
  const W = Math.min(320, Math.max(240, innerWidth * 0.72));
  R.layout = ringLayout(R.cards.length);
  R.radius = Math.max(ringRadius(W, R.layout.step), 360);
  ring.style.setProperty("--w", W + "px");
  ring.innerHTML = R.cards.map((c, i) => `<section class="hr-card" data-i="${i}" style="--a:${R.layout.angles[i]}deg;--r:${R.radius}px" tabindex="0" aria-label="${esc(c.title)}">
    <header><span class="hr-no">${String(i + 1).padStart(2, "0")}</span><b>${esc(c.title)}</b></header><div class="hr-body">${c.html}</div></section>`).join("");
  $("#hrDots", R.el).innerHTML = R.cards.map((_, i) => `<i data-i="${i}"></i>`).join("");
  R.focus = -1;
  apply();
}

function apply() {
  const ring = $("#hrRing", R.el);
  ring.style.transform = `translateZ(${-R.radius + R.zoom}px) rotateX(${R.tilt}deg) rotateY(${R.rot}deg)`;
  const front = frontIndex(R.rot, R.layout.angles);
  R.el.querySelectorAll(".hr-card").forEach((c, i) => { c.classList.toggle("front", i === front); c.classList.toggle("focus", i === R.focus); });
  R.el.querySelectorAll("#hrDots i").forEach((d, i) => d.classList.toggle("on", i === front));
  R.front = front;
}

function animateTo(rot, then) {
  cancelAnimationFrame(R.raf);
  const from = R.rot, t0 = performance.now(), dur = 520;
  const step = (now) => {
    if (!R) return;
    const p = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - p, 3);
    R.rot = from + (rot - from) * e; apply();
    if (p < 1) R.raf = requestAnimationFrame(step); else then?.();
  };
  R.raf = requestAnimationFrame(step);
}

/** Drej med inerti efter et træk. */
function coast() {
  cancelAnimationFrame(R.raf);
  const step = () => {
    if (!R) return;
    R.vel *= 0.92; R.rot += R.vel; apply();
    if (Math.abs(R.vel) > 0.05) R.raf = requestAnimationFrame(step);
    else if (R.layout.angles.length) animateTo(rotationFor(R.front, R.layout.angles, R.rot));   // fang det nærmeste kort
  };
  R.raf = requestAnimationFrame(step);
}

export function focusCard(i) {
  if (!R || i < 0 || i >= R.cards.length) return;
  R.focus = i;
  animateTo(rotationFor(i, R.layout.angles, R.rot), apply);
  say(R.cards[i].title);
}

export function removeCard(i) {
  if (!R || i < 0) return;
  const c = R.cards[i], node = R.el.querySelector(`.hr-card[data-i="${i}"]`);
  node?.classList.add("flying");
  setTimeout(() => {
    if (!R) return;
    R.cards.splice(i, 1); build();
    R.deps.onRemove?.(c.key);
    say(`${c.title} fjernet`);
  }, 380);
}

/** Drej rummet med en vinkel (fra fingre, mus eller hånd). */
export function nudge(dRot, dTilt = 0, dZoom = 0) {
  if (!R) return;
  cancelAnimationFrame(R.raf);
  R.rot += dRot; R.tilt = Math.max(-28, Math.min(18, R.tilt + dTilt)); R.zoom = Math.max(-500, Math.min(R.radius * 0.7, R.zoom + dZoom));
  apply();
}
export function release(vel = 0) { if (!R) return; R.vel = vel; coast(); }
export function flickFront() { if (R) removeCard(R.focus >= 0 ? R.focus : R.front); }

function say(t) { const s = R && $("#hrSay", R.el); if (!s) return; s.textContent = t; s.classList.remove("show"); void s.offsetWidth; s.classList.add("show"); }

async function runCommand(text) {
  const c = roomCommand(text);
  if (!c) return;
  const d = R.deps;
  if (c.action === "close") return closeHoloRoom();
  if (c.action === "next" || c.action === "prev") return focusCard(((R.front + (c.action === "next" ? 1 : -1)) + R.cards.length) % R.cards.length);
  if (c.action === "hologram") { closeHoloRoom(); return d.onHologram?.(); }
  if (c.action === "focus" || c.action === "remove") {
    const i = matchCard(c.subject, R.cards);
    if (i < 0) { if (c.action === "focus") { say(`Finder “${c.subject}” …`); return d.onChat?.(text); } return say(`Kan ikke finde “${c.subject}”`); }
    return c.action === "focus" ? focusCard(i) : removeCard(i);
  }
  if (c.action === "add") {
    say("Lægger det på …");
    const card = await d.onAdd?.(c.ask);
    if (card && R) { R.cards.unshift(card); build(); focusCard(0); }
    return;
  }
  closeHoloRoom(); d.onChat?.(c.text);
}

function onKey(e) {
  if (!R) return;
  if (e.target.closest?.("#hrIn")) return;
  if (e.key === "Escape") closeHoloRoom();
  else if (e.key === "ArrowLeft") focusCard((R.front - 1 + R.cards.length) % R.cards.length);
  else if (e.key === "ArrowRight") focusCard((R.front + 1) % R.cards.length);
  else if (e.key === "Delete" || e.key === "Backspace") flickFront();
}

function wire() {
  const el = R.el, stage = $("#hrStage", el);
  $("#hrClose", el).onclick = closeHoloRoom;
  addEventListener("keydown", onKey);
  $("#hrDots", el).onclick = (e) => { const i = e.target.dataset?.i; if (i != null) focusCard(+i); };
  $("#hrCmd", el).onsubmit = (e) => { e.preventDefault(); const v = $("#hrIn", el).value.trim(); $("#hrIn", el).value = ""; runCommand(v); };
  wireMic($("#hrMic", el));
  $("#hrHands", el).onclick = toggleHands;

  // Fingre/mus: én finger drejer (og vipper), to fingre zoomer, et hurtigt swipe op på et kort kaster det væk.
  const pts = new Map(); let start = null, lastX = 0, lastY = 0, lastT = 0, vel = 0, pinch0 = 0, moved = false;
  stage.addEventListener("pointerdown", (e) => {
    stage.setPointerCapture?.(e.pointerId);
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pts.size === 1) { start = { x: e.clientX, y: e.clientY, t: performance.now(), card: e.target.closest(".hr-card") }; lastX = e.clientX; lastY = e.clientY; lastT = start.t; vel = 0; moved = false; }
    if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch0 = Math.hypot(a.x - b.x, a.y - b.y); }
  });
  stage.addEventListener("pointermove", (e) => {
    if (!pts.has(e.pointerId)) return;
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pts.size === 2) { const [a, b] = [...pts.values()], d = Math.hypot(a.x - b.x, a.y - b.y); nudge(0, 0, (d - pinch0) * 1.6); pinch0 = d; moved = true; return; }
    const now = performance.now(), dx = e.clientX - lastX, dy = e.clientY - lastY;
    if (Math.hypot(e.clientX - start.x, e.clientY - start.y) > 6) moved = true;
    // lodret træk på et kort er måske et "kast væk" – drej kun ved vandret bevægelse
    const vertical = start.card && Math.abs(e.clientY - start.y) > Math.abs(e.clientX - start.x);
    if (!vertical) { nudge(dx * 0.28, -dy * 0.05); vel = (dx * 0.28) / Math.max(1, (now - lastT) / 16); }
    else if (start.card) start.card.style.translate = `0 ${Math.min(0, e.clientY - start.y)}px`;
    lastX = e.clientX; lastY = e.clientY; lastT = now;
  });
  const up = (e) => {
    if (!pts.has(e.pointerId)) return;
    pts.delete(e.pointerId);
    if (pts.size) return;
    const dx = e.clientX - start.x, dy = e.clientY - start.y, ms = performance.now() - start.t;
    if (start.card) start.card.style.translate = "";
    if (start.card && isFlickAway(dx, dy, ms)) return removeCard(+start.card.dataset.i);
    if (!moved && start.card) {
      const i = +start.card.dataset.i;
      if (R.focus === i) { const key = R.cards[i].key, deps = R.deps; closeHoloRoom(); return deps.onOpen?.(key); }
      return focusCard(i);
    }
    release(Math.max(-14, Math.min(14, vel)));
  };
  stage.addEventListener("pointerup", up);
  stage.addEventListener("pointercancel", up);
  stage.addEventListener("wheel", (e) => { e.preventDefault(); if (e.ctrlKey || Math.abs(e.deltaY) > Math.abs(e.deltaX)) nudge(0, 0, -e.deltaY * 1.2); else nudge(-e.deltaX * 0.2); }, { passive: false });
}

// ---------------- tale: hold mikrofonen ----------------
function wireMic(btn) {
  let rec = null, chunks = [];
  const stop = () => { try { rec?.state === "recording" && rec.stop(); } catch {} };
  btn.addEventListener("pointerdown", async (e) => {
    e.preventDefault();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      chunks = []; rec = new MediaRecorder(stream);
      rec.ondataavailable = (ev) => ev.data.size && chunks.push(ev.data);
      rec.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop()); btn.classList.remove("rec");
        const blob = new Blob(chunks, { type: rec.mimeType || "audio/webm" });
        if (blob.size < 2000) return say("Hold knappen nede, mens du taler");
        say("Lytter …");
        try {
          const r = await fetch(STT_API + "?lang=da", { method: "POST", headers: { "Content-Type": (blob.type || "audio/webm").split(";")[0] }, body: blob });
          const j = await r.json().catch(() => ({}));
          const text = String(j.text || "").trim();
          if (!text) return say("Jeg hørte ikke noget");
          $("#hrIn", R?.el)?.setAttribute("placeholder", text);
          say(`“${text}”`); runCommand(text);
        } catch { say("Tale kræver internet"); }
      };
      rec.start(); btn.classList.add("rec"); say("Taler … slip når du er færdig");
    } catch { say("Giv adgang til mikrofonen for at tale"); }
  });
  ["pointerup", "pointerleave", "pointercancel"].forEach((ev) => btn.addEventListener(ev, stop));
}

// ---------------- hænder foran kameraet (trin 3) ----------------
async function toggleHands() {
  const b = $("#hrHands", R.el);
  if (R.hands) { R.hands.stop(); R.hands = null; b.setAttribute("aria-pressed", "false"); b.classList.remove("on"); return say("Håndstyring slået fra"); }
  b.textContent = "✋ Starter …";
  try {
    const { startHands } = await import("./holo-hands.js");
    R.hands = await startHands(R.el, {
      rotate: (dx, dy) => nudge(dx * 220, -dy * 40), zoom: (d) => nudge(0, 0, d * 900), release: (v) => release(v * 220),
      flick: () => flickFront(), select: () => { if (R.front >= 0) focusCard(R.front); }, status: say,
    });
    b.setAttribute("aria-pressed", "true"); b.classList.add("on"); say("Knib og flyt hånden for at dreje · åben hånd op = fjern · to hænder = zoom");
  } catch (e) { say(e.message || "Kameraet kunne ikke startes"); }
  finally { b.textContent = "✋ Hænder"; }
}
