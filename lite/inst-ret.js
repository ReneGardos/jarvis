// Ret installationer og kloak med hånden: ét fælles format og ét fælles værktøj til alle fag.
// Rettelserne ligger på tegningen og lægges oven på Jarvis' forslag, hver gang planen regnes:
//   m.inst[fag] = { slet: [id], flyt: { id: [x, y] }, ekstra: [{ id, type, x, y }], ls: { id: l/s } }   fag = el | vand | varme | vent
//   m.inst.etager[k][fag] = det samme for etagerne over stuen. Aggregatet ligger i vent.aggregat, teknikken i vvs.teknik.
// Ingen import, så alle moduler kan bruge den.
const r = Math.round, tom = (o) => !o || !Object.keys(o).length;
/** Er der rettet noget med hånden? */
export const antalRet = (e) => (e?.slet?.length || 0) + Object.keys(e?.flyt || {}).length + (e?.ekstra?.length || 0) + Object.keys(e?.ls || {}).length;
/** Én rettelse på et sæt: { type: "flyt", id, x, y } | { type: "slet", id } | { type: "ny", punkt: { type, x, y } } | { type: "ls", id, v } | { type: "nulstil" } */
export function anvendRet(e0, h) {
  if (h.type === "nulstil") return undefined;
  const e = { ...(e0 || {}), slet: [...(e0?.slet || [])], flyt: { ...(e0?.flyt || {}) }, ekstra: [...(e0?.ekstra || [])] }, egen = String(h.id || "").startsWith("x-") ? +String(h.id).slice(2) : null;
  if (h.type === "ny") e.ekstra.push({ id: e.ekstra.reduce((a, q) => Math.max(a, q.id), 0) + 1, type: h.punkt.type, x: r(h.punkt.x), y: r(h.punkt.y) });
  else if (h.type === "ls") e.ls = { ...(e.ls || {}), [h.id]: Math.max(0, r(h.v)) };
  else if (egen != null) e.ekstra = h.type === "slet" ? e.ekstra.filter((q) => q.id !== egen) : e.ekstra.map((q) => (q.id === egen ? { ...q, x: r(h.x), y: r(h.y) } : q));
  else if (h.type === "slet") { if (!e.slet.includes(h.id)) e.slet.push(h.id); delete e.flyt[h.id]; }
  else if (h.type === "flyt") e.flyt[h.id] = [r(h.x), r(h.y)];
  if (h.type === "slet" && e.ls) { e.ls = { ...e.ls }; delete e.ls[h.id]; }
  return e;
}
/** Ret ét fag på tegningen. etage 0 = stueplan. → ny model */
export function instRet(m, fag, h, etage = 0) {
  const rod = { ...((etage ? m.inst?.etager?.[etage] : m.inst) || {}) };
  if (h.type === "flyt" && fag === "vent" && h.id === "agg") rod.vent = { ...(rod.vent || {}), aggregat: [r(h.x), r(h.y)] };
  else if (h.type === "flyt" && fag === "vand" && h.id === "tek") rod.vvs = { teknik: [r(h.x), r(h.y)] };
  else { rod[fag] = anvendRet(rod[fag], h); if (h.type === "nulstil" && fag === "vand") rod.vvs = undefined; }
  return { ...m, inst: etage ? { ...(m.inst || {}), etager: { ...(m.inst?.etager || {}), [etage]: rod } } : rod };
}
/** Læg rettelserne på en liste punkter med id. ny(e) laver et eget punkt (eller null). flyttet(p) kaldes, når et punkt er flyttet. */
export function laegRet(punkter, e, { ny, flyttet = () => {} } = {}) {
  if (tom(e)) return punkter; const ud = punkter.filter((p) => !(e.slet || []).includes(p.id));
  for (const p of ud) { const f = e.flyt?.[p.id]; if (f) { const foer = [p.x, p.y]; p.x = f[0]; p.y = f[1]; p.flyttet = true; if (flyttet(p) === false) { [p.x, p.y] = foer; p.flyttet = false; } } }
  for (const q of e.ekstra || []) { const p = ny?.(q); if (p) ud.push(Object.assign(p, { id: `x-${q.id}`, egen: true })); }
  return ud;
}

// ---------------- Værktøjet på skærmen ----------------
/** Mærke på et symbol, så det kan vælges: data-pid og stedet i tegningens mål (y vendt). */
export const maerke = (id, x, y) => ` data-pid="${id}" data-px="${r(x)}" data-py="${r(-y)}"`;
/**
 * Gør en tegning retbar. Tryk på et symbol vælger det (nærmeste tæller, så små symboler kan rammes med en finger).
 * Det valgte får en ring, der kan trækkes. o: { valgt, ny (type | "flyt" | ""), vaelg(id), flyt(id, x, y), saet(x, y) }
 */
export function bindRet(svg, o) {
  const NS = "http://www.w3.org/2000/svg", sted = (e) => { const c = svg.getScreenCTM(); if (!c) return null; const q = new DOMPoint(e.clientX, e.clientY).matrixTransform(c.inverse()); return { x: q.x, y: q.y, mm: 1 / (Math.abs(c.a) || 1) }; };
  let stille = 0; const g = o.valgt ? [...svg.querySelectorAll("[data-pid]")].find((e) => e.dataset.pid === o.valgt) : null;
  svg.style.cursor = o.ny ? "crosshair" : "pointer"; svg.style.touchAction = o.ny ? "manipulation" : "";
  if (g) {
    const x0 = +g.dataset.px, y0 = +g.dataset.py, c = svg.getScreenCTM(), rad = Math.max(330, 24 / (Math.abs(c?.a) || 1)), ring = document.createElementNS(NS, "circle"), egen = g.getAttribute("transform") || "";
    for (const [k, v] of Object.entries({ cx: x0, cy: y0, r: rad, fill: "rgba(47,129,247,.18)", stroke: "#2f81f7", "stroke-width": rad / 9, class: "in-ring" })) ring.setAttribute(k, v); ring.style.cursor = "grab"; ring.style.touchAction = "none"; svg.appendChild(ring);
    let fra = null, ny = null; ring.addEventListener("touchstart", (e) => e.preventDefault(), { passive: false });
    ring.onpointerdown = (e) => { fra = sted(e); ny = null; ring.setPointerCapture?.(e.pointerId); e.stopPropagation(); };
    ring.onpointermove = (e) => { if (!fra) return; const q = sted(e); if (!q) return; const dx = q.x - fra.x, dy = q.y - fra.y; if (!ny && Math.hypot(dx, dy) < 8 * q.mm) return; ny = [x0 + dx, y0 + dy]; ring.setAttribute("cx", ny[0]); ring.setAttribute("cy", ny[1]); g.setAttribute("transform", `translate(${dx} ${dy}) ${egen}`); };
    ring.onpointerup = () => { if (!fra) return; fra = null; stille = Date.now(); if (ny) o.flyt(o.valgt, ny[0], -ny[1]); else if (o.ny !== "flyt") o.vaelg(""); };
    ring.onpointercancel = () => { fra = null; ny = null; ring.setAttribute("cx", x0); ring.setAttribute("cy", y0); g.setAttribute("transform", egen); };
  }
  svg.onclick = (e) => {
    if (Date.now() - stille < 400) return; const q = sted(e); if (!q) return; if (o.ny === "flyt" && o.valgt) return o.flyt(o.valgt, q.x, -q.y); if (o.ny) return o.saet(q.x, -q.y);
    let id = "", bd = Math.max(450, 26 * q.mm); for (const el of svg.querySelectorAll("[data-pid]")) { const d = Math.hypot(+el.dataset.px - q.x, +el.dataset.py - q.y); if (d < bd) { bd = d; id = el.dataset.pid; } }
    if (!id) id = e.target.closest?.("[data-pid]")?.dataset.pid || ""; o.vaelg(id === o.valgt ? "" : id);
  };
}
