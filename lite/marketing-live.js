// SUCCESS MARKETING: det levende i fladen. Opdaterer kun det, der har ændret sig, tæller tal op og lader ting blive trukket.

/** Nøglen, der gør, at det samme kort bliver ved med at være det samme element, når listen ændrer sig. */
const keyOf = (e) => (e.nodeType !== 1 ? "" : e.id || e.dataset.key || (e.dataset.form ? `form:${e.dataset.form}:${e.dataset.id || ""}` : ""));
const FIELD = /^(INPUT|TEXTAREA|SELECT)$/;

function sync(old, neu) {
  for (const a of [...old.attributes]) if (!neu.hasAttribute(a.name) && !(a.name === "src" && old.dataset.asset) && !(a.name === "open" && old.tagName === "DETAILS")) old.removeAttribute(a.name);
  for (const a of neu.attributes) if (old.getAttribute(a.name) !== a.value) old.setAttribute(a.name, a.value);
  if (old.tagName === "INPUT") { if (/^(checkbox|radio)$/.test(old.type)) old.checked = neu.hasAttribute("checked"); else if (old.type !== "file" && old.value !== (neu.getAttribute("value") || "")) old.value = neu.getAttribute("value") || ""; }
  if (old.tagName === "TEXTAREA" && old.value !== neu.textContent) old.value = neu.textContent;
}

/** Gør old magen til neu. Felter, man er i gang med, og formularer med ændringer bliver ikke rørt. Nye elementer får klassen mk-in. */
export function morph(old, neu, { fresh = false } = {}) {
  if (old === document.activeElement && FIELD.test(old.tagName)) return;
  if (old.dataset?.dirty && old.tagName === "FORM") { if (neu.dataset.id) old.dataset.id = neu.dataset.id; return; }
  if (old.dataset?.keep !== undefined) return;
  sync(old, neu);
  if (old.tagName === "TEXTAREA") return;
  const keyed = new Map(); for (const c of old.children) if (keyOf(c)) keyed.set(keyOf(c), c);
  let cur = old.firstChild;
  for (const n of [...neu.childNodes]) {
    const k = keyOf(n); let hit = null;
    if (k) hit = keyed.get(k)?.tagName === n.tagName ? keyed.get(k) : null;
    else if (cur && cur.nodeType === n.nodeType && cur.nodeName === n.nodeName && !keyOf(cur)) hit = cur;
    if (!hit) { if (n.nodeType === 1 && !fresh) n.classList.add("mk-in"); old.insertBefore(n, cur); continue; }
    if (hit === cur) cur = cur.nextSibling; else old.insertBefore(hit, cur);
    keyed.delete(k);
    if (hit.nodeType === 1) morph(hit, n, { fresh }); else if (hit.nodeValue !== n.nodeValue) hit.nodeValue = n.nodeValue;
  }
  while (cur) { const next = cur.nextSibling; cur.remove(); cur = next; }
  if (old.tagName === "SELECT") { const v = neu.querySelector("option[selected]")?.value ?? old.options[0]?.value; if (v !== undefined && old.value !== v) old.value = v; }
}

const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches || document.documentElement.dataset.motion === "calm";

/** Tal, der er ændret, tæller op til den nye værdi. seen husker, hvad der sidst stod. */
export function countUp(root, seen, fmt) {
  for (const el of root.querySelectorAll("[data-n]")) {
    const to = +el.dataset.n, from = seen.get(el.dataset.nk) ?? 0; seen.set(el.dataset.nk, to);
    if (from === to || calm()) continue;
    const t0 = performance.now(), end = el.textContent;
    const step = (t) => { const p = Math.min(1, (t - t0) / 650); if (!el.isConnected || +el.dataset.n !== to) return; el.textContent = p === 1 ? end : fmt(from + (to - from) * (1 - (1 - p) ** 3), el.dataset.u); if (p < 1) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  }
}

/**
 * Træk et kort ([data-drag]) til et felt ([data-drop]). Mus: træk. Finger: hold kortet et øjeblik, og træk så, så siden stadig kan rulles.
 * Kun felter med samme data-kind som kortet lyser op. onDrop(kort, felt).
 */
export function dragging(root, onDrop) {
  let d = null;
  const zone = (x, y) => { const z = document.elementFromPoint(x, y)?.closest("[data-drop]"); return z && z.dataset.kind === d.el.dataset.kind ? z : null; };
  const begin = () => {
    const r = d.el.getBoundingClientRect(); d.on = true;
    d.ghost = d.el.cloneNode(true); d.ghost.classList.add("mk-ghost"); d.ghost.removeAttribute("id"); d.ghost.style.width = `${r.width}px`;
    d.dx = d.x - r.left; d.dy = d.y - r.top;
    root.append(d.ghost); d.el.classList.add("mk-lift"); root.classList.add("mk-dragging"); root.dataset.dragkind = d.el.dataset.kind; navigator.vibrate?.(12); place(d.x, d.y);
    const edge = () => { if (!d?.on) return; roll(); requestAnimationFrame(edge); }; requestAnimationFrame(edge);
  };
  /** Hold kortet ved kanten, så ruller siden (eller tavlen) videre af sig selv. */
  const roll = () => {
    const { px: x, py: y } = d; if (Math.hypot(x - d.x, y - d.y) < 14) return; let moved = y > innerHeight - 80 ? 9 : y < 80 ? -9 : 0; if (moved) scrollBy(0, moved);
    const b = document.elementFromPoint(x, y)?.closest(".mk-board"); if (b) { const r = b.getBoundingClientRect(), h = x > Math.min(r.right, innerWidth) - 44 ? 9 : x < Math.max(r.left, 0) + 44 ? -9 : 0; if (h) { b.scrollLeft += h; moved = h; } }
    if (moved) place(x, y);
  };
  const place = (x, y) => {
    d.px = x; d.py = y;
    d.ghost.style.transform = `translate(${x - d.dx}px, ${y - d.dy}px)`;
    const z = zone(x, y); if (z !== d.zone) { d.zone?.classList.remove("mk-over"); z?.classList.add("mk-over"); d.zone = z; }
  };
  const stop = (drop) => {
    if (!d) return; clearTimeout(d.hold); const { el, zone: z, on, from, px, py } = d; d.ghost?.remove(); el.classList.remove("mk-lift"); z?.classList.remove("mk-over"); root.classList.remove("mk-dragging"); d = null;
    if (!on) return;
    // Kun klikket, der hører til selve slippet, skal væk. Et klik et andet sted lige efter er et rigtigt klik.
    const eat = (e) => { if (Math.hypot(e.clientX - px, e.clientY - py) > 8) return; e.stopPropagation(); e.preventDefault(); }; root.addEventListener("click", eat, { capture: true, once: true }); setTimeout(() => root.removeEventListener("click", eat, { capture: true }), 60);
    if (drop && z && z !== from) onDrop(el, z);
  };
  root.addEventListener("pointerdown", (e) => {
    const el = e.target.closest("[data-drag]"); if (!el || e.button || d) return;
    d = { el, x: e.clientX, y: e.clientY, touch: e.pointerType === "touch", from: el.closest("[data-drop]") };
    if (d.touch) d.hold = setTimeout(() => d && begin(), 320);
  });
  root.addEventListener("pointermove", (e) => {
    if (!d) return;
    if (!d.on) { if (Math.hypot(e.clientX - d.x, e.clientY - d.y) < 7) return; if (d.touch) return stop(false); begin(); }
    e.preventDefault(); place(e.clientX, e.clientY);
  });
  root.addEventListener("touchmove", (e) => { if (d?.on) e.preventDefault(); }, { passive: false });
  const up = () => stop(true), cancel = () => stop(false);
  addEventListener("pointerup", up); addEventListener("pointercancel", cancel);
  const esc = (e) => { if (e.key === "Escape") stop(false); }; addEventListener("keydown", esc);
  root.addEventListener("dragstart", (e) => e.preventDefault()); root.addEventListener("contextmenu", (e) => { if (d) e.preventDefault(); });
  return { busy: () => !!d?.on, off: () => { stop(false); removeEventListener("pointerup", up); removeEventListener("pointercancel", cancel); removeEventListener("keydown", esc); } };
}
