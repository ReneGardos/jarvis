// Træk og slip til lister og gitre – virker med mus, finger og pen (pointer events), uden biblioteker.
// Elementet følger fingeren, de andre glider til side, og rækkefølgen gemmes når du slipper.

/** Hvilken plads (0..n) ligger punktet (x, y) tættest på, givet de andre elementers rektangler? Ren funktion. */
export function indexAt(rects, x, y) {
  if (!rects.length) return 0;
  let best = 0, bestD = Infinity;
  rects.forEach((r, i) => {
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    const d = Math.hypot((x - cx) * 0.6, y - cy);
    if (d < bestD) { bestD = d; best = i; }
  });
  const r = rects[best];
  const after = r.width < 9999 && Math.abs(y - (r.top + r.height / 2)) < r.height / 2 ? x > r.left + r.width / 2 : y > r.top + r.height / 2;
  return best + (after ? 1 : 0);
}

/** Flyt elementet på plads `from`, så det ender på plads `to` i den nye liste. Ren funktion. */
export function moveItem(list, from, to) {
  const next = [...list];
  const [x] = next.splice(from, 1);
  next.splice(Math.max(0, Math.min(next.length, to)), 0, x);
  return next;
}

/**
 * Gør børnene i `root` (der matcher `item`) sorterbare via et håndtag (`handle`).
 * onDrop(fra, til) kaldes når rækkefølgen ændres (til = elementets nye plads). Returnerer afmeld.
 */
export function sortable(root, { item, handle, onDrop }) {
  let st = null;
  const items = () => [...root.querySelectorAll(":scope > " + item)];
  function down(e) {
    const h = e.target.closest(handle);
    if (!h || !root.contains(h) || e.button > 0) return;
    const el = h.closest(item); if (!el) return;
    e.preventDefault();
    const list = items(), from = list.indexOf(el), r = el.getBoundingClientRect();
    const ghost = document.createElement("div");
    ghost.className = "dnd-slot " + [...el.classList].filter((c) => /^w-/.test(c)).join(" ");
    ghost.style.height = r.height + "px";
    st = { el, from, ghost, dx: e.clientX - r.left, dy: e.clientY - r.top, w: r.width, id: e.pointerId };
    el.after(ghost);
    Object.assign(el.style, { position: "fixed", left: r.left + "px", top: r.top + "px", width: r.width + "px", zIndex: 80, pointerEvents: "none" });
    el.classList.add("dragging");
    document.body.classList.add("is-dragging");
    try { navigator.vibrate?.(8); } catch {}
    window.addEventListener("pointermove", move, { passive: false });
    window.addEventListener("pointerup", up); window.addEventListener("pointercancel", up);
  }
  function move(e) {
    if (!st || e.pointerId !== st.id) return;
    e.preventDefault();
    st.el.style.left = e.clientX - st.dx + "px"; st.el.style.top = e.clientY - st.dy + "px";
    const others = items().filter((x) => x !== st.el);
    const to = indexAt(others.map((x) => x.getBoundingClientRect()), e.clientX, e.clientY);
    const ref = others[to];
    if (ref) { if (ref.previousElementSibling !== st.ghost) ref.before(st.ghost); } else root.appendChild(st.ghost);
    // rul med når man trækker mod kanten
    const sc = root.closest(".studio-body") || document.scrollingElement;
    const edge = 70, rr = sc === document.scrollingElement ? { top: 0, bottom: innerHeight } : sc.getBoundingClientRect();
    if (e.clientY < rr.top + edge) sc.scrollTop -= 12; else if (e.clientY > rr.bottom - edge) sc.scrollTop += 12;
  }
  function up() {
    if (!st) return;
    const { el, ghost, from } = st; st = null;
    window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); window.removeEventListener("pointercancel", up);
    const list = [...root.children].filter((x) => x !== el && (x.matches(item) || x === ghost));
    const to = list.indexOf(ghost);
    ghost.replaceWith(el);
    el.removeAttribute("style"); el.classList.remove("dragging"); el.classList.add("dropped");
    setTimeout(() => el.classList.remove("dropped"), 400);
    document.body.classList.remove("is-dragging");
    if (to >= 0 && to !== from) onDrop(from, to);
  }
  root.addEventListener("pointerdown", down);
  return () => root.removeEventListener("pointerdown", down);
}

/**
 * Træk nye elementer ind fra en palet. Et kort tryk kalder onTap(tile); træk over `target()` viser en plads,
 * og slip kalder onDrop(tile, plads). Virker med mus, finger og pen. Returnerer afmeld.
 */
export function paletteDrag(palette, { tile, target, item, onDrop, onTap }) {
  let st = null;
  const tg = () => target();
  function down(e) {
    const t = e.target.closest(tile);
    if (!t || !palette.contains(t) || e.button > 0) return;
    st = { t, x: e.clientX, y: e.clientY, id: e.pointerId, drag: false };
    window.addEventListener("pointermove", move, { passive: false });
    window.addEventListener("pointerup", up); window.addEventListener("pointercancel", cancel);
  }
  function begin(e) {
    const r = st.t.getBoundingClientRect();
    const g = st.t.cloneNode(true);
    g.classList.add("pal-ghost"); g.removeAttribute("id");
    Object.assign(g.style, { position: "fixed", left: r.left + "px", top: r.top + "px", width: Math.min(r.width, 240) + "px", zIndex: 90, pointerEvents: "none" });
    document.body.appendChild(g);
    const slot = document.createElement("div"); slot.className = "dnd-slot pal-slot"; slot.style.height = "72px";
    Object.assign(st, { drag: true, ghost: g, slot, dx: Math.min(e.clientX - r.left, 60), dy: e.clientY - r.top });
    document.body.classList.add("is-dragging");
    try { navigator.vibrate?.(8); } catch {}
  }
  function move(e) {
    if (!st || e.pointerId !== st.id) return;
    if (!st.drag) { if (Math.hypot(e.clientX - st.x, e.clientY - st.y) < 7) return; begin(e); }
    e.preventDefault();
    st.ghost.style.left = e.clientX - st.dx + "px"; st.ghost.style.top = e.clientY - st.dy + "px";
    const grid = tg(); if (!grid) return;
    const area = grid.closest(".studio-body") || grid, rr = area.getBoundingClientRect();
    const inside = e.clientX >= rr.left && e.clientX <= rr.right && e.clientY >= rr.top && e.clientY <= rr.bottom;
    if (inside) {
      const others = [...grid.querySelectorAll(":scope > " + item)];
      const to = indexAt(others.map((x) => x.getBoundingClientRect()), e.clientX, e.clientY);
      const ref = others[to];
      if (ref) { if (ref.previousElementSibling !== st.slot) ref.before(st.slot); } else if (grid.lastElementChild !== st.slot) grid.appendChild(st.slot);
      grid.classList.add("pal-over"); st.ghost.classList.add("over");
      if (e.clientY < rr.top + 60) area.scrollTop -= 12; else if (e.clientY > rr.bottom - 60) area.scrollTop += 12;
    } else { st.slot.remove(); grid.classList.remove("pal-over"); st.ghost.classList.remove("over"); }
  }
  function off() { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); window.removeEventListener("pointercancel", cancel); }
  function cleanup() { st?.ghost?.remove(); st?.slot?.remove(); tg()?.classList.remove("pal-over"); document.body.classList.remove("is-dragging"); }
  function cancel() { off(); cleanup(); st = null; }
  function up(e) {
    if (!st) return;
    off();
    const s = st; st = null;
    if (!s.drag) { if (e.type === "pointerup") onTap?.(s.t); return; }
    const grid = tg(); let at = -1;
    if (grid && s.slot.isConnected) at = [...grid.children].filter((x) => x.matches(item) || x === s.slot).indexOf(s.slot);
    st = s; cleanup(); st = null;
    if (at >= 0) onDrop(s.t, at);
  }
  palette.addEventListener("pointerdown", down);
  return () => palette.removeEventListener("pointerdown", down);
}
