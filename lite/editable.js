// Gør appen redigerbar: træk-og-slip af kort, knapper og menupunkter (mus og touch), skjul/vis, egne genveje.
// Opsætningen gemmes pr. område i state.settings.layout[område] = { order: [...], hidden: [...] } og synkroniseres
// som de øvrige indstillinger. Den rene logik øverst testes i node; DOM-delen bruges i appen.

// ---------------- ren logik ----------------
/** Sortér nøgler efter gemt rækkefølge; nye nøgler beholder deres plads til sidst. */
export function ordered(keys, saved = []) {
  const known = new Set(keys);
  const out = saved.filter((k) => known.has(k));
  for (const k of keys) if (!out.includes(k)) out.push(k);
  return out;
}
export function moveKey(order, key, toIndex) {
  const o = order.filter((k) => k !== key);
  o.splice(Math.max(0, Math.min(o.length, toIndex)), 0, key);
  return o;
}
export const toggle = (list = [], key) => (list.includes(key) ? list.filter((k) => k !== key) : [...list, key]);

/** Egne genveje: { id, label, kind: "page"|"prompt", value }. */
export function addShortcut(list = [], { label, kind, value }, id = Math.random().toString(36).slice(2, 9)) {
  const l = String(label || "").trim().slice(0, 40), v = String(value || "").trim().slice(0, 400);
  if (!l || !v || !["page", "prompt"].includes(kind)) throw new Error("Genvejen mangler navn eller indhold");
  return [...list, { id, label: l, kind, value: v }];
}

// ---------------- DOM ----------------
let editing = false;
const listeners = new Set();
export const isEditing = () => editing;
export function setEditing(on) { editing = !!on; document.body.classList.toggle("editing", editing); listeners.forEach((f) => f(editing)); }
export function onEditChange(f) { listeners.add(f); return () => listeners.delete(f); }

function layoutOf(state, area) { const L = (state.settings.layout ||= {}); return (L[area] ||= { order: [], hidden: [] }); }

/**
 * Gør en beholders børn sortérbare og skjulbare.
 * itemSel: hvilke børn; keyOf(el): stabil nøgle. Rækkefølge og skjulte gemmes i state.settings.layout[area].
 * Træk: hold musen nede / hold fingeren 300 ms på et element i redigeringstilstand, og træk det.
 */
export function editable(container, { area, itemSel = ":scope > *", keyOf = (el) => el.dataset.ed, state, save, alwaysDrag = false, canHide = true }) {
  if (!container) return;
  container._edAbort?.abort();                      // ny opsætning af samme beholder: fjern gamle lyttere
  const ac = new AbortController(), sig = { signal: ac.signal };
  container._edAbort = ac;
  const lay = layoutOf(state, area);
  const items = () => [...container.querySelectorAll(itemSel)].filter((el) => keyOf(el));
  // Anvend gemt rækkefølge og skjulte
  const byKey = new Map(items().map((el) => [keyOf(el), el]));
  for (const k of ordered([...byKey.keys()], lay.order)) container.appendChild(byKey.get(k));
  const paint = () => items().forEach((el) => {
    const hidden = (lay.hidden || []).includes(keyOf(el));
    el.classList.toggle("ed-hidden", hidden);
    el.hidden = hidden && !editing;
    let x = el.querySelector(":scope > .ed-x");
    if (editing && canHide && !x) {
      x = document.createElement("span"); x.className = "ed-x"; x.setAttribute("role", "button"); x.setAttribute("aria-label", "Skjul/vis");
      el.appendChild(x);
    }
    if (x) { x.textContent = hidden ? "＋" : "−"; x.style.display = editing ? "" : "none"; }
  });
  paint();
  const off = onEditChange(paint);
  ac.signal.addEventListener("abort", off);
  const persist = () => { lay.order = items().map(keyOf); save("settings"); };

  container.addEventListener("click", (e) => {
    if (!editing) return;
    const x = e.target.closest(".ed-x");
    const el = e.target.closest(itemSel);
    if (x && el) { e.preventDefault(); e.stopPropagation(); lay.hidden = toggle(lay.hidden, keyOf(el)); save("settings"); paint(); return; }
    if (el && container.contains(el)) { e.preventDefault(); e.stopPropagation(); } // i redigering åbner klik ikke
  }, { capture: true, ...sig });

  let drag = null, timer = null;
  const start = (e) => {
    const el = e.target.closest(itemSel);
    if (!el || !container.contains(el) || e.target.closest(".ed-x") || (!editing && !alwaysDrag)) return;
    if (e.button > 0) return;
    const begin = () => {
      drag = { el, id: e.pointerId, ghost: el.cloneNode(true), r: el.getBoundingClientRect(), ox: e.clientX, oy: e.clientY };
      drag.ghost.classList.add("ed-ghost");
      Object.assign(drag.ghost.style, { width: drag.r.width + "px", height: drag.r.height + "px", left: drag.r.left + "px", top: drag.r.top + "px" });
      document.body.appendChild(drag.ghost);
      el.classList.add("ed-dragging");
      navigator.vibrate?.(10);
    };
    if (e.pointerType === "mouse") begin(); else timer = setTimeout(begin, 300);
    container.setPointerCapture?.(e.pointerId);
  };
  const move = (e) => {
    if (!drag) { if (timer && (Math.abs(e.movementX) + Math.abs(e.movementY) > 6)) { clearTimeout(timer); timer = null; } return; }
    e.preventDefault();
    drag.ghost.style.transform = `translate(${e.clientX - drag.ox}px, ${e.clientY - drag.oy}px)`;
    const over = document.elementFromPoint(e.clientX, e.clientY)?.closest(itemSel);
    if (over && over !== drag.el && container.contains(over)) {
      const r = over.getBoundingClientRect();
      const horizontal = r.width < container.clientWidth * 0.8; // gitter → venstre/højre, liste → over/under
      const after = horizontal ? e.clientX > r.left + r.width / 2 : e.clientY > r.top + r.height / 2;
      over.parentNode.insertBefore(drag.el, after ? over.nextSibling : over);
    }
  };
  const end = () => {
    clearTimeout(timer); timer = null;
    if (!drag) return;
    drag.ghost.remove(); drag.el.classList.remove("ed-dragging"); drag = null;
    persist();
  };
  container.addEventListener("pointerdown", start, sig);
  container.addEventListener("pointermove", move, { passive: false, ...sig });
  container.addEventListener("pointerup", end, sig);
  container.addEventListener("pointercancel", end, sig);
  container.addEventListener("touchmove", (e) => { if (drag) e.preventDefault(); }, { passive: false, ...sig });
  return { destroy: () => ac.abort(), refresh: paint };
}

/** Lille redigeringsbjælke med "Færdig"/"Nulstil". */
export function editBar({ onReset } = {}) {
  let bar = document.getElementById("edBar");
  if (!bar) {
    bar = document.createElement("div"); bar.id = "edBar"; bar.className = "ed-bar";
    bar.innerHTML = `<span>Træk for at flytte · − skjuler · ＋ viser igen</span><button class="btn sm sub" data-ed-reset>Nulstil</button><button class="btn sm" data-ed-done>Færdig</button>`;
    document.body.appendChild(bar);
    bar.addEventListener("click", (e) => {
      if (e.target.closest("[data-ed-done]")) setEditing(false);
      if (e.target.closest("[data-ed-reset]") && confirm("Nulstil opsætningen her?")) onReset?.();
    });
    onEditChange((on) => { bar.hidden = !on; });
  }
  bar.hidden = !editing;
  return bar;
}
