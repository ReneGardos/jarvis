// Greb og skrivbare mål oven på tegningen – det samme lag i Plan (2D) og 3D.
// Valgt møbel: træk i de to forreste hjørner for at ændre størrelse, i ⟳ for at dreje (et tryk drejer 90°).
// Valgt dør eller vindue: træk i kanterne. Alle mål er knapper: tryk, skriv et nyt mål, og tegningen retter sig. Regnearbejdet ligger i cad-dyn.js.
import * as Y from "./cad-dyn.js";
import { afstande, boks } from "./cad-drop.js";
import { naboer } from "./afstand.js";
import { skriv, skrivSide } from "./bindinger.js";

const CSS = `
.cg { position: absolute; inset: 0; z-index: 12; overflow: hidden; pointer-events: none; } .cg[hidden] { display: none; } .cg.ny > button { pointer-events: none !important; } .cg svg.cg-l { position: absolute; inset: 0; width: 100%; height: 100%; }
.cg-h { position: absolute; left: 0; top: 0; width: 40px; height: 40px; margin: -20px 0 0 -20px; padding: 0; border: 0; background: none; display: grid; place-items: center; pointer-events: auto; touch-action: none !important; cursor: nwse-resize; -webkit-user-select: none; user-select: none; -webkit-touch-callout: none; }
.cg-h i { width: 15px; height: 15px; border-radius: 5px; background: #fff; border: 3px solid #12a5c9; box-shadow: 0 2px 8px rgba(0, 0, 0, .45); transition: transform .12s; } .cg-h:hover i, .cg-h.on i { transform: scale(1.35); }
.cg-h.rot { cursor: grab; } .cg-h.rot i { width: 28px; height: 28px; border-radius: 50%; border: 0; background: #40e0ff; color: #04121a; display: grid; place-items: center; font: 700 17px/1 Inter, system-ui, sans-serif; font-style: normal; } .cg-h.kant { cursor: ew-resize; } .cg-h.kant i { border-radius: 50%; border-color: #f0a030; }
.cg-m { position: absolute; left: 0; top: 0; min-height: 40px; min-width: 40px; padding: 6px 0; border: 0; background: none; pointer-events: auto; cursor: text; font: 700 13px Inter, system-ui, sans-serif; } .cg-m span { display: block; padding: 4px 9px; border-radius: 999px; background: rgba(13, 22, 32, .94); color: #fff; border: 1px solid rgba(64, 224, 255, .6); white-space: nowrap; } .cg-m:hover span { background: #40e0ff; color: #04121a; }
.cg-m input { width: 82px; height: 36px; border-radius: 10px; border: 2px solid #40e0ff; background: #0d1620; color: #fff; font: 700 16px Inter, system-ui, sans-serif; text-align: center; outline: none; }`;
const tal = (mm) => (mm >= 1000 ? `${(mm / 1000).toFixed(2).replace(".", ",")} m` : `${Math.round(mm / 10)} cm`), cmTal = (mm) => String(Math.round(mm) / 10).replace(".", ",");

/**
 * ctx: { surface, get(), skaerm(x, y) → skærmpunkt, pointAt(cx, cy) → [x, y] | null, proev(m | null, f) (vis mens der trækkes), laeg(m, tekst) (gem som ét trin), hud(f, tekst | null), toast(t) }
 * valg (til tegn): { item: id } | { open: { i, j } } | { wall: i } | { rum: [x, y] } | null
 */
export function mountGreb(box, ctx) {
  if (!document.getElementById("cgCss")) { const s = document.createElement("style"); s.id = "cgCss"; s.textContent = CSS; document.head.appendChild(s); }
  const lag = document.createElement("div"); lag.className = "cg"; lag.hidden = true; lag.innerHTML = `<svg class="cg-l" aria-hidden="true"></svg>`; box.appendChild(lag);
  const streger = lag.firstElementChild, el = new Map(); let valg = null, model = null, traek = null, skriver = null, nyT = 0;

  /** Hvad kan der røres ved lige nu? { greb: [{ k, pt, cls, navn, ned }], maal: [{ k, a, b, f, mm, saet }] } */
  function indhold(m) {
    const ud = { greb: [], maal: [] };
    if (valg.item) { const t = (m.items || []).find((x) => x.id === valg.item); if (!t) return null; const a = ((t.rot || 0) * Math.PI) / 180, u = [Math.cos(a), Math.sin(a)], f = [Math.sin(a), -Math.cos(a)], P = (hj, front) => [t.x + (u[0] * hj * t.w) / 2 + (f[0] * front * t.d) / 2, t.y + (u[1] * hj * t.w) / 2 + (f[1] * front * t.d) / 2];
      for (const hj of [-1, 1]) if (t.type !== "trappe") ud.greb.push({ k: `h${hj}`, pt: P(hj, 1), ud: [t.x, t.y], cls: "", navn: "Træk for at ændre størrelse", regn: (pt) => Y.straekMoebel(ctx.get(), t.id, hj, pt), vis: (n) => Y.moebelVisning(n, t.id) });
      ud.greb.push({ k: "rot", pt: P(1, -1), ud: [t.x, t.y], cls: "rot", navn: "Drej (tryk: 90°)", ikon: "⟳", tryk: () => Y.drej90(ctx.get(), t.id), regn: (pt, fra) => { const g = ctx.get().items.find((x) => x.id === t.id), v = (q) => (Math.atan2(q[1] - g.y, q[0] - g.x) * 180) / Math.PI; return Y.drejTil(ctx.get(), t.id, (g.rot || 0) + v(pt) - v(fra)); }, vis: (n) => Y.moebelVisning(n, t.id) });
      for (const q of afstande(m, boks(t), t.id)) ud.maal.push({ k: q.side, a: q.a, b: q.b, f: 0.5, mm: q.mm, saet: (mm) => skrivSide(ctx.get(), "i:" + t.id, q.side, q.mm, mm) || Y.saetAfstand(ctx.get(), t.id, q.side, mm) }); return ud; }
    if (valg.open) { const { i, j } = valg.open, v = Y.aabningVisning(m, i, j); if (v.fejl) return null; const w = v.w, L = Math.hypot(w.x2 - w.x1, w.y2 - w.y1) || 1, ux = (w.x2 - w.x1) / L, uy = (w.y2 - w.y1) / L;
      for (const e of [-1, 1]) ud.greb.push({ k: `k${e}`, pt: [w.x1 + ux * (v.o.pos + (e * v.o.width) / 2), w.y1 + uy * (v.o.pos + (e * v.o.width) / 2)], cls: "kant", navn: "Træk for at ændre bredden", regn: (pt) => Y.straekAabning(ctx.get(), i, j, e, pt), vis: (n) => Y.aabningVisning(n, i, j) });
      const k = `o${i}:${j}`, N = naboer(m, k).filter((n) => n.kan && Math.abs(n.led === "x" ? ux : uy) > 0.9);   // til den rigtige vægflade i rummet, ikke til enden af ydervæggen
      for (const n of N) ud.maal.push({ k: `n${n.led}${n.sg}`, a: n.a, b: n.b, f: 0.5, mm: n.mm, saet: (mm) => skriv(ctx.get(), k, n.k, mm, { led: n.led, flyt: "a" }) });
      if (!N.length) for (const q of v.maal) { const e = (q.b[0] - q.a[0]) * ux + (q.b[1] - q.a[1]) * uy < 0 ? -1 : 1; ud.maal.push({ k: `a${e}`, a: q.a, b: q.b, f: 0.5, mm: q.mm, saet: (mm) => Y.saetAabningAfstand(ctx.get(), i, j, e, mm) }); } return ud; }
    if (valg.wall != null) { const v = Y.vaegVisning(m, valg.wall); if (v.fejl || Math.min(Math.abs(v.w.x1 - v.w.x2), Math.abs(v.w.y1 - v.w.y2)) > 5) return null; const i = valg.wall; for (const q of v.maal) ud.maal.push({ k: q.side, a: q.a, b: q.b, f: 0.5, mm: q.mm, saet: (mm) => skrivSide(ctx.get(), "w" + i, q.side, q.mm, mm) || Y.saetVaegAfstand(ctx.get(), i, q.side, mm) }); return ud; }
    if (valg.rum) { const p = valg.rum, r = Y.rumVed(m, p); if (!r) return null; ud.maal.push({ k: "x", a: [r.x.lo, p[1]], b: [r.x.hi, p[1]], f: 0.27, mm: r.x.hi - r.x.lo, saet: (mm) => Y.saetRumMaal(ctx.get(), p, "x", mm) }, { k: "y", a: [p[0], r.y.lo], b: [p[0], r.y.hi], f: 0.27, mm: r.y.hi - r.y.lo, saet: (mm) => Y.saetRumMaal(ctx.get(), p, "y", mm) }); return ud; }
    return null;
  }
  const brug = (r) => { if (!r) return; if (r.fejl) return ctx.toast("⚠️ " + r.fejl); if (r.m && r.m !== ctx.get()) ctx.laeg(r.m, r.tekst, r); };

  function grib(e, g) {
    if (e.button > 0 || traek) return; e.preventDefault(); e.stopPropagation(); const fra = ctx.pointAt(e.clientX, e.clientY); if (!fra) return; const af = [g.pt[0] - fra[0], g.pt[1] - fra[1]]; let sidst = null, id = 0, xy = null; traek = g.k; luk();
    const vis = () => { id = 0; const p = ctx.pointAt(...xy); if (!p) return; const r = g.k === "rot" ? g.regn(p, fra) : g.regn([p[0] + af[0], p[1] + af[1]]); if (r.fejl) return; sidst = r; model = r.m; const f = g.vis(r.m); ctx.proev(r.m, f); ctx.hud(f, { x: xy[0], y: xy[1], t: r.tekst }); tegn(); };
    const mv = (ev) => { if (ev.pointerId !== e.pointerId) return; ev.preventDefault(); ev.stopPropagation(); if (!xy && Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) < 5) return; xy = [ev.clientX, ev.clientY]; id ||= requestAnimationFrame(vis); };
    const op = (ev) => { if (ev.pointerId !== e.pointerId) return; ev.stopPropagation(); removeEventListener("pointermove", mv, true); removeEventListener("pointerup", op, true); removeEventListener("pointercancel", op, true); cancelAnimationFrame(id); if (xy && ev.type === "pointerup") { xy = [ev.clientX, ev.clientY]; vis(); }
      traek = null; model = null; ctx.hud(null, null); if (ev.type === "pointercancel" || (xy && !sidst)) { ctx.proev(null); return tegn(); } if (!xy) return brug(g.tryk?.()); ctx.laeg(sidst.m, null, sidst); };
    addEventListener("pointermove", mv, { passive: false, capture: true }); addEventListener("pointerup", op, true); addEventListener("pointercancel", op, true);
  }
  const luk = () => { const s = skriver; skriver = null; if (s) { el.get(s)?.remove(); el.delete(s); } };
  function skriv(k, q) {
    luk(); skriver = k; const b = el.get(k); b.innerHTML = `<input type="text" inputmode="decimal" enterkeyhint="done" aria-label="Nyt mål i cm" value="${cmTal(q.mm)}">`; const inp = b.firstElementChild, foer = inp.value; inp.focus(); inp.select();
    const faerdig = (gem) => { if (skriver !== k) return; const v = inp.value; luk(); if (gem && v !== foer) { const mm = Y.laesMaal(v); if (mm == null) ctx.toast("Skriv målet i cm, fx 243 – eller 2,43 m."); else brug(q.saet(mm)); } tegn(); };
    inp.onkeydown = (e) => { e.stopPropagation(); if (e.key === "Enter") { e.preventDefault(); faerdig(true); } if (e.key === "Escape") faerdig(false); }; inp.onblur = () => faerdig(true);
  }
  /** Tegn laget. Uden argumenter: det samme igen (kameraet eller planen er flyttet). */
  function tegn(v = valg, m = null, skjul = false) {
    if (JSON.stringify(v) !== JSON.stringify(valg)) { luk(); if (v) { lag.classList.add("ny"); clearTimeout(nyT); nyT = setTimeout(() => lag.classList.remove("ny"), 340); } } valg = v; if (skjul && !traek) { lag.hidden = true; return; }
    const M = model || m || (valg ? ctx.get() : null), C = valg ? indhold(M) : null; lag.hidden = !C; if (!C) { for (const e of el.values()) e.remove(); el.clear(); return; }
    const R = lag.getBoundingClientRect(), S = ctx.surface.getBoundingClientRect(), P = (p) => { const q = ctx.skaerm(p[0], p[1]); return [q[0] - R.left, q[1] - R.top]; }, inde = ([x, y], k) => x > S.left - R.left + k && x < S.right - R.left - k && y > S.top - R.top + k && y < S.bottom - R.top - k, set = new Set();
    const node = (k, cls, html, lav) => { let e = el.get(k); if (!e) { e = document.createElement("button"); e.type = "button"; e.className = cls; e.innerHTML = html; el.set(k, e); lag.appendChild(e); lav(e); } set.add(k); return e; };
    let h = ""; if (!traek) for (const q of C.maal) { const a = P(q.a), b = P(q.b), k = "m" + q.k; if (skriver !== k && Math.hypot(a[0] - b[0], a[1] - b[1]) < 30) continue; const c = [a[0] + (b[0] - a[0]) * q.f, a[1] + (b[1] - a[1]) * q.f]; if (skriver !== k && !inde(c, 14)) continue;
      h += `<line x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}" stroke="#40e0ff" stroke-opacity=".8" stroke-width="1.4" stroke-dasharray="5 4"/>`; const e = node(k, "cg-m", "<span></span>", () => {}); e.onpointerdown = (x) => { x.stopPropagation(); e.trykket = true; }; e.onclick = (x) => { x.stopPropagation(); const ok = e.trykket || x.detail === 0; e.trykket = false; if (ok && skriver !== k) skriv(k, q); };   // kun et tryk, der også begyndte på målet – det kan dukke op under fingeren
      if (skriver !== k) { const t = tal(q.mm), s = e.firstElementChild; if (s.textContent !== t) s.textContent = t; e.setAttribute("aria-label", `${t} – tryk for at skrive et nyt mål`); } e.style.transform = `translate(${c[0]}px, ${c[1]}px) translate(-50%, -50%)`; }
    for (const g of C.greb) { if (traek && traek !== g.k) continue; let p = P(g.pt); if (g.ud) { const c = P(g.ud), l = Math.hypot(p[0] - c[0], p[1] - c[1]) || 1, r = g.cls === "rot" ? 22 : 11; p = [p[0] + ((p[0] - c[0]) / l) * r, p[1] + ((p[1] - c[1]) / l) * r]; } if (!inde(p, 6)) continue;
      const e = node("g" + g.k, `cg-h ${g.cls}`, `<i>${g.ikon || ""}</i>`, (b) => { b.title = g.navn; b.setAttribute("aria-label", g.navn); }); e.onpointerdown = (x) => grib(x, g); e.onclick = (x) => { x.stopPropagation(); if (x.detail === 0) brug(g.tryk?.()); }; e.classList.toggle("on", traek === g.k); e.style.transform = `translate(${p[0]}px, ${p[1]}px)`; }
    streger.innerHTML = h; for (const [k, e] of el) if (!set.has(k) && skriver !== k) { e.remove(); el.delete(k); }
  }
  return { tegn, aktiv: () => !!traek || !!skriver, off() { luk(); lag.remove(); } };
}
