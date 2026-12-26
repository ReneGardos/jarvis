// Kører PÅ fjernsynet (eller computeren ved fjernsynet), når det er forbundet med en kode: hele appen vises som normalt,
// og telefonen er mus, tastatur og stemme. Her omsættes telefonens beskeder til rigtige hændelser på siden.
import { $, toast } from "./core.js";
import { api, forget, token } from "./account.js";
import { TV_KEY, camError, cleanMsg, editText, movePointer, takePart } from "./skaerm-core.js";
import { Link } from "./skaerm-link.js";

const PID = 4242;                                              // vores egen "mus" (den rigtige mus har id 1)
const ls = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch {} }, del: (k) => { try { localStorage.removeItem(k); } catch {} } };

export function tvInfo() { try { const t = JSON.parse(ls.get(TV_KEY) || "null"); return t && t.id ? t : null; } catch { return null; } }
export const isTv = () => !!tvInfo();
/** Tilbage til siden med koden (fjernsynet er logget af eller afbrudt). */
let leaving = false;
export function leaveTv(why = "") { if (leaving) return; leaving = true; ls.del(TV_KEY); try { if (why) sessionStorage.setItem("jarvis_tv_why", why); } catch {} location.replace("tv.html"); }

let T = null;

/** Punktet på skærmen → elementet dér, også inde i en forhåndsvisning (iframe fra samme sted). */
function deepAt(x, y) {
  let doc = document, el = null, ox = 0, oy = 0;
  for (let i = 0; i < 4; i++) {
    el = doc.elementFromPoint(x - ox, y - oy);
    if (el?.tagName !== "IFRAME") break;
    let inner = null; try { inner = el.contentDocument; } catch {}
    if (!inner?.body) break;
    const r = el.getBoundingClientRect(); ox += r.left + el.clientLeft; oy += r.top + el.clientTop; doc = inner;
  }
  return { el: el || doc.body, x: x - ox, y: y - oy, win: doc.defaultView || window, doc };
}
function deepActive() {
  let el = document.activeElement;
  for (let i = 0; i < 4 && el?.tagName === "IFRAME"; i++) { let d = null; try { d = el.contentDocument; } catch {} if (!d?.activeElement) break; el = d.activeElement; }
  return el || document.body;
}
const winOf = (el) => el?.ownerDocument?.defaultView || window;
const isField = (el) => !!el && ((el.tagName === "TEXTAREA" || (el.tagName === "INPUT" && !/^(checkbox|radio|button|submit|range|file|color|image|reset)$/.test(el.type))) && !el.readOnly && !el.disabled);
const isRich = (el) => !!el?.isContentEditable;

function fire(p, type, extra = {}) {
  const W = p.win, base = { bubbles: true, cancelable: true, composed: true, view: W, clientX: p.x, clientY: p.y, screenX: p.x, screenY: p.y, button: 0, buttons: 0, ...extra };
  const E = type.startsWith("pointer") ? W.PointerEvent : type === "wheel" ? W.WheelEvent : W.MouseEvent;
  const ev = new E(type, type.startsWith("pointer") ? { pointerId: PID, pointerType: "mouse", isPrimary: true, width: 1, height: 1, ...base } : base);
  return { ok: p.el.dispatchEvent(ev), ev };
}

/** Sider, der "holder fast" i musen under træk (setPointerCapture), skal også virke med vores mus. */
function patchCapture(W) {
  const P = W.Element.prototype;
  if (P.__jarvisTv) return; P.__jarvisTv = true;
  const set = P.setPointerCapture, rel = P.releasePointerCapture, has = P.hasPointerCapture;
  P.setPointerCapture = function (id) { if (id === PID) { if (T) T.cap = this; return; } return set.call(this, id); };
  P.releasePointerCapture = function (id) { if (id === PID) { if (T?.cap === this) T.cap = null; return; } return rel.call(this, id); };
  P.hasPointerCapture = function (id) { return id === PID ? T?.cap === this : has.call(this, id); };
}

function target(x, y) {
  const p = deepAt(x, y);
  try { patchCapture(p.win); } catch {}
  if (T.cap?.isConnected) { const d = T.cap.ownerDocument, f = d.defaultView?.frameElement, r = f ? f.getBoundingClientRect() : { left: 0, top: 0 }; return { ...p, el: T.cap, x: x - r.left, y: y - r.top, win: d.defaultView, doc: d }; }
  return p;
}

function place() {
  const z = T.zoom || 1;
  T.cur.style.transform = `translate(${T.pos.x / z}px,${T.pos.y / z}px)`;
  T.cur.classList.add("on"); clearTimeout(T.hideT); T.hideT = setTimeout(() => T.cur.classList.remove("on"), 6000);
}

function move(nx, ny) {
  T.pos = { x: nx, y: ny }; place();
  const p = target(nx, ny);
  if (p.el !== T.over) {
    if (T.over?.isConnected) { const o = { ...p, el: T.over }; fire(o, "pointerout"); fire(o, "mouseout"); }
    fire(p, "pointerover"); fire(p, "mouseover"); T.over = p.el;
  }
  const b = T.down ? { buttons: 1 } : {};
  fire(p, "pointermove", b); fire(p, "mousemove", b);
}

function caretTo(p) {
  const el = p.el;
  try {
    const cp = p.doc.caretPositionFromPoint?.(p.x, p.y), cr = !cp && p.doc.caretRangeFromPoint?.(p.x, p.y);
    if (isField(el) && cp && (cp.offsetNode === el || el.contains(cp.offsetNode))) return el.setSelectionRange(cp.offset, cp.offset);
    if (isField(el)) return;
    const node = cp?.offsetNode || cr?.startContainer, off = cp ? cp.offset : cr?.startOffset;
    if (node && el.closest?.("[contenteditable]")) { const s = p.win.getSelection(), r = p.doc.createRange(); r.setStart(node, off); r.collapse(true); s.removeAllRanges(); s.addRange(r); }
  } catch {}
}

function press(btn = "left") {
  const p = target(T.pos.x, T.pos.y), right = btn === "right", o = { button: right ? 2 : 0, buttons: right ? 2 : 1 };
  T.down = { el: p.el, right };
  fire(p, "pointerdown", o);
  const md = fire(p, "mousedown", o);
  if (!md.ok || right) return;
  const f = p.el.closest?.('input,textarea,select,button,a[href],summary,[tabindex],[contenteditable=""],[contenteditable="true"]');
  if (f && !f.disabled) {
    if (f.ownerDocument !== document) { let w = f.ownerDocument.defaultView; while (w?.frameElement) { try { w.frameElement.focus({ preventScroll: true }); } catch {} w = w.parent === w ? null : w.parent; } }
    f.focus({ preventScroll: true }); caretTo(p);
  } else if (deepActive() !== document.body) { try { deepActive().blur(); } catch {} }
}

function release() {
  if (!T.down) return;
  const p = target(T.pos.x, T.pos.y), was = T.down; T.down = null;
  const o = { button: was.right ? 2 : 0 };
  fire(p, "pointerup", o); fire(p, "mouseup", o); T.cap = null;
  const hit = deepAt(T.pos.x, T.pos.y);
  return { p: hit, same: was.el === hit.el || was.el.contains?.(hit.el) || hit.el.contains?.(was.el), was };
}

function click(btn = "left", n = 1) {
  press(btn);
  const r = release(); if (!r) return;
  if (btn === "right") { fire(r.p, "contextmenu", { button: 2 }); return; }
  if (!r.same) return;
  if (r.p.el.tagName === "SELECT" && !r.p.el.disabled && !r.p.el.multiple) return pick(r.p.el);
  fire(r.p, "click", { detail: n });
  if (n === 2) fire(r.p, "dblclick", { detail: 2 });
  ring(T.pos);
}

/** En lille ring, så man kan se på fjernsynet, at trykket blev taget. */
function ring({ x, y }) { const z = T.zoom || 1, d = document.createElement("i"); d.className = "tv-ring"; d.style.left = x / z + "px"; d.style.top = y / z + "px"; T.layer.append(d); setTimeout(() => d.remove(), 450); }

/** En valgliste (select) åbner ikke af et kunstigt klik – vis mulighederne selv. */
function pick(sel) {
  $(".tv-pick")?.remove();
  const box = document.createElement("div"); box.className = "tv-pick"; box.setAttribute("role", "listbox");
  const r = sel.getBoundingClientRect(), f = sel.ownerDocument.defaultView.frameElement?.getBoundingClientRect() || { left: 0, top: 0 }, z = T.zoom || 1;
  for (const o of sel.options) {
    const b = document.createElement("button"); b.type = "button"; b.textContent = o.textContent; b.disabled = o.disabled; if (o.selected) b.className = "on";
    b.onclick = () => { sel.value = o.value; sel.dispatchEvent(new Event("input", { bubbles: true })); sel.dispatchEvent(new Event("change", { bubbles: true })); box.remove(); };
    box.append(b);
  }
  box.style.left = Math.max(8, (r.left + f.left) / z) + "px"; box.style.minWidth = r.width / z + "px";
  const below = innerHeight - (r.bottom + f.top) > 220 || r.top + f.top < 220;
  if (below) box.style.top = (r.bottom + f.top) / z + 4 + "px"; else box.style.bottom = (innerHeight - r.top - f.top) / z + 4 + "px";
  T.layer.append(box);
  setTimeout(() => { const away = (e) => { if (!box.contains(e.target)) { box.remove(); document.removeEventListener("pointerdown", away, true); } }; document.addEventListener("pointerdown", away, true); }, 0);
}

function scroll(dx, dy) {
  const p = target(T.pos.x, T.pos.y);
  if (!fire(p, "wheel", { deltaX: dx, deltaY: dy, deltaMode: 0 }).ok) return;         // siden brugte selv hjulet (fx zoom i en tegning)
  for (let el = p.el; el && el.nodeType === 1; el = el.parentElement || el.ownerDocument.defaultView.frameElement) {
    const cs = winOf(el).getComputedStyle(el), yOk = /(auto|scroll)/.test(cs.overflowY) && el.scrollHeight > el.clientHeight + 1, xOk = /(auto|scroll)/.test(cs.overflowX) && el.scrollWidth > el.clientWidth + 1;
    if ((dy && yOk) || (dx && xOk)) { const t = el.scrollTop, l = el.scrollLeft; el.scrollBy(dx, dy); if (el.scrollTop !== t || el.scrollLeft !== l) return; }
  }
  (p.win || window).scrollBy(dx, dy); if (p.win !== window) window.scrollBy(dx, dy);
}

function setField(el, next, data, type = "insertText") {
  const W = winOf(el), proto = el.tagName === "TEXTAREA" ? W.HTMLTextAreaElement.prototype : W.HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, "value").set.call(el, next.value);
  try { el.setSelectionRange(next.start, next.end); } catch {}
  el.dispatchEvent(new W.InputEvent("input", { bubbles: true, composed: true, data: data ?? null, inputType: type }));
}
const sel = (el) => { try { return { value: el.value, start: el.selectionStart ?? el.value.length, end: el.selectionEnd ?? el.value.length }; } catch { return { value: el.value, start: el.value.length, end: el.value.length }; } };

const CODE = { Enter: 13, Backspace: 8, Delete: 46, Tab: 9, Escape: 27, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40, Home: 36, End: 35, PageUp: 33, PageDown: 34, " ": 32 };
function keyEv(el, type, key, mod = {}) {
  const W = winOf(el), kc = CODE[key] ?? (key.length === 1 ? key.toUpperCase().charCodeAt(0) : 0);
  const ev = new W.KeyboardEvent(type, { key, code: key.length === 1 ? (/[a-z]/i.test(key) ? "Key" + key.toUpperCase() : /\d/.test(key) ? "Digit" + key : key === " " ? "Space" : "") : key, bubbles: true, cancelable: true, composed: true,
    shiftKey: !!mod.shift, ctrlKey: !!mod.ctrl, view: W });
  try { Object.defineProperty(ev, "keyCode", { get: () => kc }); Object.defineProperty(ev, "which", { get: () => kc }); } catch {}
  return el.dispatchEvent(ev);
}

function text(v) {
  const el = deepActive();
  if (isField(el)) return setField(el, editText(sel(el), { text: el.tagName === "INPUT" ? v.replace(/\n/g, " ") : v }), v);
  if (isRich(el)) { el.ownerDocument.execCommand("insertText", false, v); return; }
  for (const ch of Array.from(v).slice(0, 200)) { if (keyEv(el, "keydown", ch)) keyEv(el, "keypress", ch); keyEv(el, "keyup", ch); }   // intet felt: som tastaturgenveje til siden
}

function nextFocus(el, back) {
  const all = [...el.ownerDocument.querySelectorAll('input,textarea,select,button,a[href],[tabindex]:not([tabindex="-1"]),[contenteditable="true"]')].filter((e) => !e.disabled && e.getClientRects().length);
  const i = all.indexOf(el); (all[(i + (back ? -1 : 1) + all.length) % all.length] || all[0])?.focus();
}

function key(m) {
  const el = deepActive(), k = m.v;
  const go = keyEv(el, "keydown", k, m);
  if (go && !m.ctrl) {
    const W = winOf(el), D = el.ownerDocument;
    if (k === "Enter") {
      if (el.tagName === "TEXTAREA") setField(el, editText(sel(el), { text: "\n" }), null, "insertLineBreak");
      else if (isField(el)) { keyEv(el, "keypress", k, m); if (el.form) { if (el.form.requestSubmit) el.form.requestSubmit(); else el.form.submit(); } else el.dispatchEvent(new W.Event("change", { bubbles: true })); }
      else if (isRich(el)) D.execCommand(m.shift ? "insertLineBreak" : "insertParagraph");
      else if (el !== D.body && el.click) el.click();
    } else if (k === "Tab") nextFocus(el, m.shift);
    else if (isField(el)) {
      if (k.length === 1) setField(el, editText(sel(el), { text: k }), k);
      else { const n = editText(sel(el), { key: k }); if (n.value !== el.value) setField(el, n, null, k === "Delete" ? "deleteContentForward" : "deleteContentBackward"); else { try { el.setSelectionRange(n.start, n.end); } catch {} } }
    } else if (isRich(el)) {
      const s = W.getSelection();
      if (k === "Backspace") D.execCommand("delete"); else if (k === "Delete") D.execCommand("forwardDelete");
      else if (k.length === 1) D.execCommand("insertText", false, k);
      else if (/^Arrow|Home|End/.test(k)) s.modify("move", /Left|Up|Home/.test(k) ? "backward" : "forward", /Left|Right/.test(k) ? "character" : /Up|Down/.test(k) ? "line" : "lineboundary");
    } else if (k === " " || k === "PageDown" || k === "PageUp") scroll(0, (k === "PageUp" ? -0.8 : 0.8) * innerHeight);
    else if (k === "ArrowDown" || k === "ArrowUp") scroll(0, k === "ArrowUp" ? -80 : 80);
  }
  keyEv(el, "keyup", k, m);
}

// ---------- kameraet ved fjernsynet
async function cam(on) {
  if (!on) { T.stream?.getTracks().forEach((t) => t.stop()); T.stream = null; $(".tv-cam")?.remove(); T.camErr = ""; return report(); }
  if (T.stream) return;
  try {
    if (!navigator.mediaDevices?.getUserMedia) throw Object.assign(new Error("ingen"), { name: "Ingen" });
    T.stream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: "user" }, audio: false });
    const box = document.createElement("div"); box.className = "tv-cam"; box.innerHTML = `<video autoplay muted playsinline></video><span>Kamera</span>`;
    box.firstChild.srcObject = T.stream; T.layer.append(box); T.camErr = "";
  } catch (e) { T.stream = null; T.camErr = camError(e.name); toast(T.camErr, 6000); }
  report();
}

async function snap() {
  if (!T.stream) await cam(true);
  const v = $(".tv-cam video");
  if (!T.stream || !v) return;
  if (!v.videoWidth) await new Promise((ok) => { v.onloadeddata = ok; setTimeout(ok, 2500); });
  if (!v.videoWidth) return report("Kameraet gav ikke noget billede");
  const k = Math.min(1, 1280 / v.videoWidth), c = document.createElement("canvas"); c.width = Math.round(v.videoWidth * k); c.height = Math.round(v.videoHeight * k);
  c.getContext("2d").drawImage(v, 0, 0, c.width, c.height);
  T.deps.attach?.(c.toDataURL("image/jpeg", 0.85));
  setTimeout(() => { $("#input")?.focus(); report("Billedet ligger klar i chatten. Skriv, hvad Jarvis skal kigge efter."); }, 400);
}

// ---------- tavlen: noget, der er kastet op fra telefonen eller tabletten, vist på hele skærmen
function board(m) {
  $(".tv-board")?.remove();
  if (m.kind === "clear") return report();
  const img = m.kind === "img" ? T.imgs.get(m.id) : null;
  if (m.kind === "img") { T.imgs.delete(m.id); if (!img) return report("Billedet kom ikke helt frem. Prøv igen."); }
  if (img && m.to === "chat") { T.deps.attach?.(img); setTimeout(() => { $("#input")?.focus(); report("Billedet ligger klar i chatten. Skriv eller sig, hvad Jarvis skal kigge efter."); }, 400); return; }
  const b = document.createElement("div"); b.className = "tv-board";
  if (img) { const i = new Image(); i.alt = "Vist fra telefonen"; i.src = img; b.append(i); }
  else { const d = document.createElement("div"); d.className = "tv-board-text" + (m.v.length < 80 ? " big" : ""); d.textContent = m.v; b.append(d); }
  const x = document.createElement("button"); x.type = "button"; x.textContent = "Luk"; x.onclick = () => { b.remove(); report(); }; b.append(x);
  T.layer.append(b); report();
}

// ---------- hvad fjernsynet viser lige nu (til telefonen)
function report(note = "") {
  if (!T) return;
  clearTimeout(T.repT);
  T.repT = setTimeout(() => {
    const el = deepActive(), edit = isField(el) || isRich(el);
    const label = edit ? (el.getAttribute("aria-label") || el.placeholder || el.name || "") : "";
    const voice = !!document.body.dataset.voice && document.body.dataset.voice !== "off";
    T.link.send({ k: "state", page: document.body.dataset.tab || "", w: innerWidth, h: innerHeight, edit, label: String(label).slice(0, 80), cam: !!T.stream, camErr: T.camErr || "", voice, zoom: T.zoom || 1, note, board: !!$(".tv-board") });
  }, note ? 0 : 150);
}

function zoom(v) {
  T.zoom = v; ls.set("jarvis_tv_zoom", String(v));
  document.documentElement.style.zoom = v === 1 ? "" : String(v);
  T.pos = { x: Math.min(innerWidth - 1, T.pos.x), y: Math.min(innerHeight - 1, T.pos.y) }; place(); report();
}

function handle(raw) {
  const m = cleanMsg(raw); if (!m) return;
  switch (m.k) {
    case "hello": T.who = m.name || "telefonen"; badge(); report(); break;
    case "ping": report(); break;
    case "move": { const n = movePointer(T.pos, m.dx, m.dy, { w: innerWidth, h: innerHeight }); move(n.x, n.y); break; }
    case "at": move(m.x * (innerWidth - 1), m.y * (innerHeight - 1)); break;
    case "tap": click(m.b, m.n); break;
    case "down": press(); break;
    case "up": { const r = release(); if (m.click && r?.same && !r.was.right) { if (r.p.el.tagName === "SELECT" && !r.p.el.disabled && !r.p.el.multiple) pick(r.p.el); else { fire(r.p, "click", { detail: m.n }); if (m.n === 2) fire(r.p, "dblclick", { detail: 2 }); } } break; }   // en rigtig mus: slip = klik
    case "scroll": scroll(m.dx, m.dy); break;
    case "text": text(m.v); break;
    case "key": key(m); break;
    case "go": try { T.deps.go?.(m.page); } catch (e) { console.warn(e); } report(); break;
    case "zoom": zoom(m.v); break;
    case "cam": cam(m.on); break;
    case "snap": snap(); break;
    case "mic": try { T.deps.voiceTap?.(); } catch (e) { console.warn(e); } setTimeout(report, 600); break;
    case "part": { const d = takePart(T.parts, m); if (d) T.imgs.set(m.id, d); break; }
    case "show": board(m); break;
    case "bye": leaveTv("Forbindelsen blev afbrudt fra telefonen."); forget(); break;
  }
}

function badge() {
  const b = $(".tv-badge"); if (!b) return;
  const st = { direct: "direkte", relay: "via serveren", offline: "ingen forbindelse", connecting: "forbinder" }[T.link.state] || "";
  b.querySelector("span").textContent = `Fjernsyn${T.who ? " · styres fra " + T.who : ""}${st ? " · " + st : ""}`;
}

/** Start skærm-tilstanden. deps: { go, voiceTap, attach(dataUrl) }. Gør intet, hvis denne enhed ikke er et forbundet fjernsyn. */
export function startTv(deps = {}) {
  const info = tvInfo();
  if (!info || T) return false;
  if (!token()) { leaveTv(); return false; }
  document.body.classList.add("tv");
  const layer = document.createElement("div"); layer.className = "tv-layer";
  layer.innerHTML = `<div class="tv-cur"><svg viewBox="0 0 24 24" width="30" height="30"><path d="M4 2l15 9.5-6.6 1.4L16 20.5l-3 1.4-3.6-7.6L5 18.6z" fill="#fff" stroke="#0b0d12" stroke-width="1.6" stroke-linejoin="round"/></svg></div>
    <div class="tv-badge"><span>Fjernsyn</span><button type="button" id="tvOff">Log fjernsynet af</button></div>`;
  document.body.append(layer);
  T = { deps, info, layer, cur: layer.firstElementChild, pos: { x: innerWidth / 2, y: innerHeight / 2 }, who: info.phone || "", zoom: 1, cap: null, down: null, over: null, stream: null, camErr: "", parts: new Map(), imgs: new Map() };
  try { patchCapture(window); } catch {}
  const z = +ls.get("jarvis_tv_zoom"); if (z && z !== 1 && z >= 0.8 && z <= 2) { T.zoom = z; document.documentElement.style.zoom = String(z); }
  T.link = new Link({ id: info.id, role: "tv", on: handle, status: () => { badge(); if (T.link.state === "direct" || T.link.state === "relay") report(); } }).start();
  $("#tvOff").onclick = async () => { try { await api(`/api/tv/${info.id}`, { method: "DELETE" }); } catch {} T.link.stop(); forget(); leaveTv("Fjernsynet er logget af."); };
  addEventListener("jarvis:loggedout", () => leaveTv("Fjernsynet blev logget af. Hent en ny kode for at forbinde igen."));
  document.addEventListener("focusin", () => report(), true); document.addEventListener("focusout", () => report(), true);
  addEventListener("resize", () => report());
  new MutationObserver(() => report()).observe(document.body, { attributes: true, attributeFilter: ["data-tab", "data-voice"] });
  setInterval(() => report(), 8000);
  badge(); report();
  return true;
}
