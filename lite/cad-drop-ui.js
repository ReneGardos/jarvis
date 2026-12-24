// Træk og slip i Plan (2D) og 3D: knappen "＋ Indsæt" åbner en menu med møbler, inventar, døre og vinduer.
// Træk et element ud på tegningen og slip det – eller tryk på det og tryk så dér, hvor det skal stå. Regnearbejdet ligger i cad-drop.js.
import * as D from "./cad-drop.js";
import { CATALOG, symbolSVG } from "./cad-items.js";

const esc = (t) => String(t ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const CSS = `
.cd-btn { position: absolute; left: 10px; top: 10px; z-index: 13; display: inline-flex; align-items: center; gap: 6px; min-height: 44px; padding: 0 14px 0 11px; border-radius: 999px; border: 1px solid rgba(64, 224, 255, .55); background: rgba(13, 22, 32, .92); color: #e9eef5; font: 650 14px Inter, system-ui, sans-serif; cursor: pointer; box-shadow: 0 8px 24px rgba(0, 0, 0, .35); -webkit-backdrop-filter: blur(8px); backdrop-filter: blur(8px); }
.cd-btn b { display: grid; place-items: center; width: 24px; height: 24px; border-radius: 50%; background: #40e0ff; color: #04121a; font-size: 18px; line-height: 1; } .cd-btn[aria-expanded="true"] { background: #40e0ff; color: #04121a; } .cd-btn[aria-expanded="true"] b { background: #04121a; color: #40e0ff; }
.cd-menu { position: absolute; left: 10px; top: 62px; z-index: 14; width: min(350px, calc(100% - 20px)); max-height: min(62vh, calc(100% - 150px)); display: none; flex-direction: column; border-radius: 16px; border: 1px solid rgba(255, 255, 255, .16); background: rgba(16, 21, 29, .97); box-shadow: 0 16px 44px rgba(0, 0, 0, .5); color: #e9eef5; font: 400 13.5px Inter, system-ui, sans-serif; overflow: hidden; }
.cd-menu.on { display: flex; } .cd-menu header { padding: 10px 10px 8px; display: grid; gap: 6px; border-bottom: 1px solid rgba(255, 255, 255, .1); } .cd-menu header small { color: #9aa7b8; font-size: 12px; line-height: 1.35; }
.cd-menu select { width: 100%; min-height: 44px; padding: 0 10px; border-radius: 10px; border: 1px solid rgba(255, 255, 255, .2); background: #10151d; color: #e9eef5; font: 650 15px Inter, system-ui, sans-serif; }
.cd-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; padding: 8px; overflow-y: auto; overscroll-behavior: contain; }
.cd-it { display: grid; justify-items: center; align-content: start; gap: 4px; min-height: 84px; padding: 6px 4px; border-radius: 10px; border: 1px solid rgba(255, 255, 255, .12); background: rgba(255, 255, 255, .04); color: inherit; font: inherit; font-size: 11.5px; line-height: 1.2; text-align: center; cursor: grab; touch-action: pan-y !important; -webkit-user-select: none; user-select: none; -webkit-touch-callout: none; }
.cd-it svg { width: 100%; height: 44px; pointer-events: none; } .cd-it .pal-sym { stroke: #cfd8e3; fill: none; } .cd-it small { color: #9aa7b8; font-size: 10.5px; } .cd-it.on { border-color: #40e0ff; background: rgba(64, 224, 255, .14); }
.cd-ghost { position: fixed; left: 0; top: 0; z-index: 9999; pointer-events: none; margin: -30px 0 0 -30px; padding: 6px 10px; border-radius: 10px; background: #40e0ff; color: #04121a; font: 650 12.5px Inter, system-ui, sans-serif; box-shadow: 0 8px 22px rgba(0, 0, 0, .45); white-space: nowrap; } .cd-ghost.nej { background: #ff8b8b; }
.cd-hint, .cd-bar { position: absolute; left: 50%; transform: translateX(-50%); z-index: 13; display: flex; align-items: center; gap: 6px; max-width: calc(100% - 20px); padding: 6px 6px 6px 14px; border-radius: 999px; background: rgba(13, 22, 32, .95); border: 1px solid #40e0ff; color: #e9eef5; font: 600 13px Inter, system-ui, sans-serif; box-shadow: 0 8px 24px rgba(0, 0, 0, .4); }
.cd-hint { top: 62px; } .cd-bar { bottom: 92px; } .cd-hint span, .cd-bar span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
.cd-hint button, .cd-bar button { flex: 0 0 auto; min-height: 40px; min-width: 40px; padding: 0 12px; border-radius: 999px; border: 1px solid rgba(255, 255, 255, .25); background: none; color: inherit; font: inherit; cursor: pointer; } .cd-bar button.ok { background: #40e0ff; color: #04121a; border-color: #40e0ff; } .cd-bar button.slet { color: #ffb3b3; }
.cd-hint[hidden], .cd-bar[hidden] { display: none; }
@container ws (max-width: 700px) { .cd-btn.k3d { top: 66px; } .cd-menu.k3d, .cd-hint.k3d { top: 118px; } }
@media (max-width: 700px) { body:has(#plProeve) .cd-btn { top: 64px; } body:has(#plProeve) .cd-btn.k3d { top: 120px; } body:has(#plProeve) .cd-menu, body:has(#plProeve) .cd-hint { top: 116px; } .cd-btn span { display: none; } .cd-btn { padding: 0 10px; } }`;

// Fælles tilstand for Plan og 3D: hvad der er valgt i menuen, og hvilket møbel der sidst blev sat ind i 3D
const S = { kat: 0, armed: null, sel3d: null, selOp: null, roots: new Map() };
const thumb = (t) => (t.slags === "vaeg" ? `<svg viewBox="0 0 100 44" aria-hidden="true"><rect x="8" y="6" width="84" height="32" fill="none" stroke="#9aa7b8" stroke-width="3"/><line x1="50" y1="6" x2="50" y2="${t.type === "kortvaeg" ? 24 : 38}" stroke="#4ade80" stroke-width="5"/></svg>` : t.slags === "aabning"
  ? `<svg viewBox="0 0 100 44" aria-hidden="true"><line x1="6" y1="30" x2="94" y2="30" stroke="#9aa7b8" stroke-width="7"/><line x1="${50 - Math.min(38, t.w / 60)}" y1="30" x2="${50 + Math.min(38, t.w / 60)}" y2="30" stroke="${D.AABNINGER[t.type].o.type === "door" ? "#fbbf24" : "#40c8ff"}" stroke-width="7"/>${D.AABNINGER[t.type].o.type === "door" ? `<path d="M${50 - Math.min(38, t.w / 60)} 30 A 22 22 0 0 1 ${50 - Math.min(38, t.w / 60) + 22} 8" fill="none" stroke="#cfd8e3" stroke-width="1.5"/>` : ""}</svg>`
  : `<svg viewBox="${-t.w / 2 - 80} ${-t.d / 2 - 80} ${t.w + 160} ${t.d + 160}" aria-hidden="true">${symbolSVG({ id: "p", type: t.type, x: 0, y: 0, w: t.w, d: t.d, rot: 0 }, { sw: Math.max(t.w, t.d) / 40, cls: "pal-sym" })}</svg>`);
const maal = (t) => (t.type === "kortvaeg" ? "150 cm" : t.slags === "vaeg" ? "væg til væg" : t.slags === "aabning" ? `${t.w / 10} cm` : `${t.w / 10} × ${t.d / 10}`);

/** Sæt elementet ind, og fortæl hvad der skete. Returnerer møblets id (eller null). */
function placer(ctx, type, pt) {
  const r = D.slip(ctx.get(), type, pt); if (r.fejl) { ctx.toast("⚠️ " + r.fejl); return null; }
  ctx.set(r.m); ctx.toast(`✓ ${r.tekst}${r.id ? " Træk det for at flytte det." : ""}`); ctx.placed?.(r.id); return r.id;
}
const disarm = () => { S.armed = null; for (const r of S.roots.values()) r.paint(); };

/**
 * Sæt knappen og menuen ind i en tegneflade.
 * ctx: { kind: "plan" | "3d", get(), set(m), toast(tekst), pointAt(clientX, clientY) → [x, y] | null, surface (elementet, man trykker på), placed(id), before() }
 */
export function mountDrop(box, ctx) {
  if (!box) return null;
  if (!document.getElementById("cdCss")) { const s = document.createElement("style"); s.id = "cdCss"; s.textContent = CSS; document.head.appendChild(s); }
  S.roots.get(ctx.kind)?.off(); if (getComputedStyle(box).position === "static") box.style.position = "relative";
  const M = D.dropMenu(), ac = new AbortController(), sig = { signal: ac.signal }, mk = (cls, tag = "div") => { const e = document.createElement(tag); e.className = cls + (ctx.kind === "3d" ? " k3d" : ""); box.appendChild(e); return e; };
  const btn = mk("cd-btn", "button"); btn.type = "button"; btn.setAttribute("aria-expanded", "false"); btn.setAttribute("aria-label", "Indsæt møbler, døre og vinduer"); btn.innerHTML = `<b>+</b><span>Indsæt</span>`;
  const menu = mk("cd-menu"), hint = mk("cd-hint"), bar = mk("cd-bar"); hint.hidden = bar.hidden = true;
  const open = (on) => { menu.classList.toggle("on", on); btn.setAttribute("aria-expanded", String(on)); if (on) fill(); };
  const fill = () => { const g = M[S.kat] || M[0];
    menu.innerHTML = `<header><select aria-label="Vælg slags">${M.map((x, i) => `<option value="${i}"${i === S.kat ? " selected" : ""}>${esc(x.navn)} (${x.ting.length})</option>`).join("")}</select><small>Træk et element ud på tegningen og slip det (med finger: hold et øjeblik, og træk så) – eller tryk på det, og tryk dér, hvor det skal stå.</small></header>
      <div class="cd-grid">${g.ting.map((t) => `<button type="button" class="cd-it${S.armed === t.type ? " on" : ""}" data-t="${t.type}">${thumb(t)}<span>${esc(t.navn)}</span><small>${maal(t)}</small></button>`).join("")}</div>`;
    menu.querySelector("select").onchange = (e) => { S.kat = +e.target.value; fill(); };
    menu.querySelectorAll(".cd-it").forEach((b) => { b.addEventListener("pointerdown", (e) => pick(e, b.dataset.t), sig);
      // Finger: lodret strøg ruller listen. Holder man et øjeblik først – eller trækker til siden – trækkes elementet ud i stedet.
      let t0 = 0, p0 = null, ud = null; b.addEventListener("touchstart", (e) => { t0 = Date.now(); p0 = [e.touches[0].clientX, e.touches[0].clientY]; ud = null; }, { ...sig, passive: true });
      b.addEventListener("touchmove", (e) => { if (!p0) return; if (ud == null) { const dx = Math.abs(e.touches[0].clientX - p0[0]), dy = Math.abs(e.touches[0].clientY - p0[1]); ud = Date.now() - t0 >= 180 || dx > dy; } if (ud && e.cancelable) e.preventDefault(); }, { ...sig, passive: false });
      b.addEventListener("contextmenu", (e) => e.preventDefault(), sig); }); };
  // Træk ud af menuen (spøgelset følger fingeren) – eller et tryk, som gør elementet klar til at blive sat med næste tryk
  const pick = (e, type) => { if (e.button > 0) return; e.preventDefault(); const x0 = e.clientX, y0 = e.clientY; let ghost = null;
    const move = (ev) => { if (!ghost && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 8) return;
      if (!ghost) { ghost = document.createElement("div"); ghost.className = "cd-ghost"; ghost.textContent = D.navnAf(type); document.body.appendChild(ghost); open(false); ctx.before?.(); }
      ev.preventDefault(); ghost.style.transform = `translate(${ev.clientX}px, ${ev.clientY}px)`; ghost.classList.toggle("nej", !ctx.pointAt(ev.clientX, ev.clientY)); };
    const up = (ev) => { removeEventListener("pointermove", move); removeEventListener("pointerup", up); removeEventListener("pointercancel", up);
      if (!ghost && ev.type === "pointercancel") return;   // listen blev rullet – intet er valgt
      if (!ghost) { S.armed = type; open(false); ctx.before?.(); for (const r of S.roots.values()) r.paint();
        // Menuen lukker under fingeren: det klik, der følger efter et tryk, må ikke ramme knappen nedenunder
        const sluk = (c) => { c.stopPropagation(); c.preventDefault(); }; document.addEventListener("click", sluk, { capture: true, once: true }); setTimeout(() => document.removeEventListener("click", sluk, { capture: true }), 450); return; }
      ghost.remove(); if (ev.type === "pointercancel") return; const pt = ctx.pointAt(ev.clientX, ev.clientY); if (!pt) return ctx.toast("Slip det inde på tegningen."); placer(ctx, type, pt); };
    addEventListener("pointermove", move, { passive: false }); addEventListener("pointerup", up); addEventListener("pointercancel", up); };
  btn.onclick = () => { if (S.armed) disarm(); open(!menu.classList.contains("on")); };
  document.addEventListener("pointerdown", (e) => { if (menu.classList.contains("on") && !menu.contains(e.target) && !btn.contains(e.target)) open(false); }, { ...sig, capture: true });
  // Klar til at sætte: næste tryk på tegningen sætter elementet ind
  if (ctx.surface) { let down = null;
    ctx.surface.addEventListener("pointerdown", (e) => { if (!S.armed || e.button > 0) return; down = [e.clientX, e.clientY]; if (ctx.kind === "plan") { e.stopImmediatePropagation(); e.preventDefault(); } }, { ...sig, capture: true });
    ctx.surface.addEventListener("pointerup", (e) => { if (!S.armed || !down) return; const still = Math.hypot(e.clientX - down[0], e.clientY - down[1]) < 8; down = null; if (ctx.kind === "plan") e.stopImmediatePropagation(); if (!still) return;
      const type = S.armed, pt = ctx.pointAt(e.clientX, e.clientY); if (!pt) return ctx.toast("Tryk på gulvet i huset eller på grunden tæt ved."); S.armed = null; placer(ctx, type, pt); for (const r of S.roots.values()) r.paint(); }, { ...sig, capture: true }); }
  const paint = () => { if (!box.isConnected) return;
    hint.hidden = !S.armed; if (S.armed) { hint.innerHTML = `<span>Tryk dér, hvor ${esc(D.navnAf(S.armed).toLowerCase())} skal ${D.erAabning(S.armed) ? "sidde" : "stå"}</span><button type="button" aria-label="Annullér">✕</button>`; hint.querySelector("button").onclick = disarm; }
    const op = ctx.kind === "3d" && S.selOp ? ctx.get().walls?.[S.selOp.i]?.openings?.[S.selOp.j] : null; ctx.mark?.();
    if (op) { bar.hidden = false; bar.innerHTML = `<span>${op.type === "door" ? "Dør" : "Vindue"} ${Math.round(op.width / 10)} cm · træk for at flytte</span><button type="button" class="slet" data-a="slet">Slet</button><button type="button" class="ok" data-a="ok" aria-label="Færdig">✓</button>`;
      bar.querySelector('[data-a="slet"]').onclick = () => { const r = D.sletAabning(ctx.get(), S.selOp.i, S.selOp.j); S.selOp = null; if (r.m) { ctx.set(r.m); ctx.toast(r.tekst + " Fortryd i Plan med ↶."); } paint(); };
      bar.querySelector('[data-a="ok"]').onclick = () => { S.selOp = null; paint(); }; return; }
    const t = ctx.kind === "3d" && S.sel3d ? (ctx.get().items || []).find((x) => x.id === S.sel3d) : null; bar.hidden = !t;
    if (t) { bar.innerHTML = `<span>${esc(CATALOG[t.type]?.navn || t.type)}</span><button type="button" data-a="drej">Drej</button><button type="button" class="slet" data-a="slet">Slet</button><button type="button" class="ok" data-a="ok" aria-label="Færdig">✓</button>`;
      bar.querySelector('[data-a="drej"]').onclick = () => { const r = D.drej(ctx.get(), t.id); if (r.m) ctx.set(r.m); };
      bar.querySelector('[data-a="slet"]').onclick = () => { const r = D.slet(ctx.get(), t.id); S.sel3d = null; if (r.m) { ctx.set(r.m); ctx.toast("Slettet. Fortryd i Plan med ↶."); } paint(); };
      bar.querySelector('[data-a="ok"]').onclick = () => { S.sel3d = null; paint(); }; } };
  const root = { paint, off: () => { ac.abort(); for (const e of [btn, menu, hint, bar]) e.remove(); S.roots.delete(ctx.kind); } }; S.roots.set(ctx.kind, root); paint();
  return root;
}

/**
 * 3D: sæt ind med træk og slip, og flyt møbler ved at trække i dem.
 * v: { THREE, cv (lærredet), cam, box (hvor knappen sættes), itemObjs (møblernes 3D-objekter med userData.itemId), render(), busy() (måler / går rundt), signal }
 * ctx: { get(), set(m), toast(tekst) }
 */
export function attach3d(v, ctx) {
  const { THREE, cv, cam } = v, ray = new THREE.Raycaster(), plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -8), hit = new THREE.Vector3(), sig = { signal: v.signal };
  const aim = (cx, cy) => { const r = cv.getBoundingClientRect(); if (cx < r.left || cx > r.right || cy < r.top || cy > r.bottom) return false; ray.setFromCamera(new THREE.Vector2(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1), cam); return true; };
  /** Punktet på gulvet under fingeren, i tegningens mål [x, y] (mm) – eller null uden for huset og grunden. */
  const pointAt = (cx, cy) => { if (!aim(cx, cy) || !ray.ray.intersectPlane(plane, hit)) return null; const W = ctx.get().walls || [], xs = W.flatMap((w) => [w.x1, w.x2]), ys = W.flatMap((w) => [w.y1, w.y2]), far = 15000; if (!W.length || hit.x < Math.min(...xs) - far || hit.x > Math.max(...xs) + far || -hit.z < Math.min(...ys) - far || -hit.z > Math.max(...ys) + far) return null; return [Math.round(hit.x), Math.round(-hit.z)]; };
  const itemAt = (cx, cy) => { if (!aim(cx, cy)) return null; const h = ray.intersectObjects(v.itemObjs.filter((o) => o.visible && o.userData.itemId), true)[0]; if (!h) return null; let o = h.object; while (o && !o.userData.itemId) o = o.parent; return o || null; };
  // Uden tag ser man, hvor tingene lander
  const tagAf = () => { try { document.querySelector('.v3d-laymenu [data-v="roof"][aria-pressed="true"]')?.click(); } catch {} };
  // Den valgte dør eller det valgte vindue lyser op – og markeringen følger med, mens den trækkes langs væggen
  let mark = null;
  const skjul = () => { if (mark?.visible) { mark.visible = false; v.render(); } };
  const visMark = (i, j, pos = null) => { const w = ctx.get().walls?.[i], o = w?.openings?.[j]; if (!v.scene || !o) return skjul(); const L = Math.hypot(w.x2 - w.x1, w.y2 - w.y1) || 1, ux = (w.x2 - w.x1) / L, uy = (w.y2 - w.y1) / L, p = pos ?? o.pos, h = o.height || 2100;
    if (!mark) { mark = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: 0x40e0ff, transparent: true, opacity: 0.42, depthTest: false })); mark.renderOrder = 30; mark.userData.deco = true; v.scene.add(mark); }
    mark.scale.set(o.width + 80, h + 80, (w.thickness || 300) + 140); mark.position.set(w.x1 + ux * p, (o.sill || 0) + h / 2, -(w.y1 + uy * p)); mark.rotation.y = Math.atan2(uy, ux); mark.visible = true; v.render(); };
  const root = mountDrop(v.box, { kind: "3d", get: ctx.get, set: ctx.set, toast: ctx.toast, pointAt, surface: cv, before: tagAf, placed: (id) => { S.sel3d = id; S.selOp = null; }, mark: () => (S.selOp ? visMark(S.selOp.i, S.selOp.j) : skjul()) });
  // Til afprøvning: hvor på skærmen ligger et punkt i tegningen (x, y, højde)?
  v.box.__cd = { skaerm: (x, y, h = 0) => { const p = new THREE.Vector3(x, h, -y).project(cam), r = cv.getBoundingClientRect(); return [r.left + ((p.x + 1) / 2) * r.width, r.top + ((1 - p.y) / 2) * r.height]; } };
  const sigte = () => [[ray.ray.origin.x, -ray.ray.origin.z, ray.ray.origin.y], [ray.ray.direction.x, -ray.ray.direction.z, ray.ray.direction.y]];
  // Træk i et møbel for at flytte det; et tryk vælger det (Drej / Slet)
  cv.addEventListener("pointerdown", (e) => {
    if (S.armed || v.busy() || e.button > 0 || !e.isPrimary) return; const o = itemAt(e.clientX, e.clientY);
    if (!o) { // Dør eller vindue: træk den langs væggen; et tryk vælger den (Slet)
      if (!aim(e.clientX, e.clientY)) return; const tagPaa = document.querySelector('.v3d-laymenu [data-v="roof"]')?.getAttribute("aria-pressed") === "true", a = D.aabningISigte(ctx.get(), ...sigte(), { tag: tagPaa }); if (!a) return;
      // Først et tryk for at vælge den (så huset stadig kan drejes med fingeren på et vindue) – derefter kan den trækkes
      if (!(S.selOp && S.selOp.i === a.i && S.selOp.j === a.j)) { const sx = e.clientX, sy = e.clientY, op1 = (ev) => { removeEventListener("pointerup", op1); if (Math.hypot(ev.clientX - sx, ev.clientY - sy) < 6) { S.selOp = { i: a.i, j: a.j }; S.sel3d = null; root.paint(); } }; addEventListener("pointerup", op1); return; }
      e.stopImmediatePropagation(); e.preventDefault();
      const x0 = e.clientX, y0 = e.clientY, navn = a.o.type === "door" ? "Dør" : "Vindue"; let ghost = null;
      const move = (ev) => { if (!ghost && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 6) return; if (!ghost) { ghost = document.createElement("div"); ghost.className = "cd-ghost"; ghost.textContent = `${navn} – slip på væggen`; document.body.appendChild(ghost); } ev.preventDefault(); ghost.style.transform = `translate(${ev.clientX}px, ${ev.clientY}px)`;
        if (aim(ev.clientX, ev.clientY)) { const p = D.punktPaaVaeg(ctx.get(), a.i, ...sigte()), pos = p && D.pladsLangsVaeg(ctx.get(), a.i, a.j, p); ghost.classList.toggle("nej", pos == null); if (pos != null) visMark(a.i, a.j, pos); } };
      const up = (ev) => { removeEventListener("pointermove", move); removeEventListener("pointerup", up); removeEventListener("pointercancel", up);
        if (!ghost) { S.selOp = { i: a.i, j: a.j }; S.sel3d = null; root.paint(); return; } ghost.remove(); if (ev.type === "pointercancel" || !aim(ev.clientX, ev.clientY)) return root.paint();
        const p = D.punktPaaVaeg(ctx.get(), a.i, ...sigte()); if (!p) return; const r = D.flytAabning(ctx.get(), a.i, a.j, p); if (r.fejl) return ctx.toast("⚠️ " + r.fejl); S.selOp = null; ctx.set(r.m); ctx.toast("✓ " + r.tekst); };
      addEventListener("pointermove", move, { passive: false }); addEventListener("pointerup", up); addEventListener("pointercancel", up); return; }
    const p0 = pointAt(e.clientX, e.clientY); if (!p0) return; e.stopImmediatePropagation(); e.preventDefault();
    const id = o.userData.itemId, off = [o.position.x - p0[0], -o.position.z - p0[1]], x0 = e.clientX, y0 = e.clientY, start = [o.position.x, o.position.z]; let moved = false;
    const move = (ev) => { if (!moved && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 6) return; moved = true; ev.preventDefault(); const p = pointAt(ev.clientX, ev.clientY); if (!p) return; o.position.x = p[0] + off[0]; o.position.z = -(p[1] + off[1]); v.render(); };
    const up = (ev) => { removeEventListener("pointermove", move); removeEventListener("pointerup", up); removeEventListener("pointercancel", up);
      if (!moved) { S.sel3d = id; S.selOp = null; root.paint(); return; }
      if (ev.type === "pointercancel") { o.position.x = start[0]; o.position.z = start[1]; v.render(); return; }
      const r = D.flyt(ctx.get(), id, [o.position.x, -o.position.z]); if (r.fejl) { o.position.x = start[0]; o.position.z = start[1]; v.render(); return ctx.toast("⚠️ " + r.fejl); } S.sel3d = id; if (/rykket/.test(r.tekst)) ctx.toast(r.tekst); ctx.set(r.m); };
    addEventListener("pointermove", move, { passive: false }); addEventListener("pointerup", up); addEventListener("pointercancel", up);
  }, { ...sig, capture: true });
  v.signal.addEventListener("abort", () => root?.off());
  return { pointAt, itemAt };
}
