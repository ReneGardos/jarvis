// Vælg flere i 3D: markér væg, dør, vindue og møbel, træk det hele, og kopiér, drej eller slet samlet. Regler og flytning er de samme som i Plan (flere.js).
import * as FL from "./flere.js";
import { itemBox } from "./cad-items.js";
import { wallGeom } from "./cad.js";

/** v: { THREE, scene, cv, itemObjs, render, stop, signal }. x: { S, get, set, toast, noegleVed(e), pointAt, laas(on), tag(), foelg, hud, paint }. S.flere er null eller et Set. */
export function flere3d(v, x) {
  const { THREE } = v, S = x.S; let G = null;
  const blaa = new THREE.MeshBasicMaterial({ color: 0x40e0ff, transparent: true, opacity: 0.38, depthTest: false }), roed = 0xff5a4e;
  const ryd = () => { if (!G) return; v.scene.remove(G); G.traverse((o) => o.geometry?.dispose?.()); G = null; };
  const kasse = (w, h, d, px, py, z, rot = 0) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), blaa); o.position.set(px, z + h / 2, -py); o.rotation.y = rot; o.renderOrder = 30; o.userData.deco = true; G.add(o); };
  /** Tegn markeringen om alt det valgte. */
  function mark() {
    ryd(); const m = x.get(); if (!S.flere) return v.render(); S.flere = new Set([...S.flere].filter((k) => FL.findes(m, k))); G = new THREE.Group(); G.userData.deco = true; blaa.color.setHex(0x40e0ff);
    for (const k of S.flere) { if (k[0] === "i") { const t = m.items.find((q) => "i:" + q.id === k), b = itemBox(t); kasse(b.x1 - b.x0 + 30, (t.h || 700) + 30, b.y1 - b.y0 + 30, t.x, t.y, t.z || 0); continue; } if (k[0] === "d") continue;
      const [i, j] = k.slice(1).split(":").map(Number), w = m.walls[i], g = wallGeom(w), o = k[0] === "o" ? w.openings[j] : null, p = o ? o.pos : g.len / 2, th = w.thickness || 300; kasse(o ? o.width + 60 : g.len, o ? (o.height || 2100) + 60 : (w.h || m.wallHeight || 2600) + 20, th + (o ? 140 : 30), w.x1 + g.ux * p, w.y1 + g.uy * p, o ? Math.max(0, (o.sill || 0) - 30) : 0, Math.atan2(g.uy, g.ux)); }
    v.scene.add(G); v.render();
  }
  const skift = (k) => { const n = new Set(S.flere); n.has(k) ? n.delete(k) : n.add(k); const m = x.get(), g = k[0] === "i" ? m.items.find((q) => "i:" + q.id === k)?.grp : null; if (g) for (const t of m.items) if (t.grp === g) n.has(k) ? n.add("i:" + t.id) : n.delete("i:" + t.id); S.flere = n; x.paint(); };
  const start = (k) => { S.flere = new Set(k ? [k] : []); x.tag(); x.paint(); };
  const slut = () => { S.flere = null; ryd(); x.paint(); };
  const goer = (fn, tekst) => { try { const r = fn(x.get(), S.flere); if (r.valgt) S.flere = r.valgt; x.set(r.m || r); if (tekst) x.toast("✓ " + tekst); } catch (e) { x.toast("⚠️ " + e.message); } x.paint(); };
  const traek = (e) => {   // hele flokken følger fingeren hen over gulvet
    const p0 = x.pointAt(e.clientX, e.clientY); if (!p0) return; x.laas(true); const valgt = S.flere, obj = v.itemObjs.filter((o) => valgt.has("i:" + o.userData.itemId)).map((o) => [o, o.position.x, o.position.z]); let d = null, fejl = "";
    x.foelg(e, (cx, cy) => { if (!d && Math.hypot(cx - e.clientX, cy - e.clientY) < 6) return; const p = x.pointAt(cx, cy); if (!p) return; let dx = Math.round((p[0] - p0[0]) / 50) * 50, dy = Math.round((p[1] - p0[1]) / 50) * 50; if (Math.abs(dx) > 4 * Math.abs(dy)) dy = 0; else if (Math.abs(dy) > 4 * Math.abs(dx)) dx = 0; if (d && d[0] === dx && d[1] === dy) return; d = [dx, dy];
      try { FL.flyt(x.get(), valgt, dx, dy); fejl = ""; } catch (er) { fejl = er.message; } if (G) { G.position.set(dx, 0, -dy); blaa.color.setHex(fejl ? roed : 0x40e0ff); } for (const [o, ox, oz] of obj) o.position.set(ox + dx, o.position.y, oz - dy); v.render(); x.hud(null, null, { x: cx, y: cy, t: fejl ? fejl.split(" – ")[0].replace(/\.$/, "") : `${(Math.hypot(dx, dy) / 1000).toFixed(2).replace(".", ",")} m`, nej: !!fejl }); },
    (_x, _y, afbrudt) => { x.laas(false); const tilbage = () => { for (const [o, ox, oz] of obj) o.position.set(ox, o.position.y, oz); mark(); }; if (!d) { if (!afbrudt) { const k = x.noegleVed(e); if (k) skift(k); } return; } if (afbrudt || fejl || (!d[0] && !d[1])) { tilbage(); if (fejl) x.toast("⚠️ " + fejl); return; } goer((m, s) => FL.flyt(m, s, d[0], d[1]), "Flyttet"); });
  };
  v.cv.addEventListener("pointerdown", (e) => {
    if (S.armed || e.button > 0 || !e.isPrimary || x.optaget()) return;
    if (!S.flere) { if (!(e.pointerType === "mouse" && (e.shiftKey || e.ctrlKey || e.metaKey))) return; const k = x.valgtNoegle(); start(k); }
    const k = x.noegleVed(e); if (k && S.flere.has(k)) { e.stopImmediatePropagation(); e.preventDefault(); return traek(e); }
    // Et kort tryk vælger. Et strøg drejer stadig huset.
    const op = (ev) => { if (ev.pointerId !== e.pointerId) return; removeEventListener("pointerup", op); removeEventListener("pointercancel", op); if (k && ev.type === "pointerup" && S.flere && Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) < 8) skift(k); }; addEventListener("pointerup", op); addEventListener("pointercancel", op);
  }, { signal: v.signal, capture: true });
  const bar = (el) => { const n = S.flere.size; el.hidden = false; el.innerHTML = `<span>${n ? `${n} valgt` : "Tryk på det, du vil vælge"}</span>${n ? `<button type="button" data-f="kopi">Kopi</button><button type="button" data-f="drej">Drej</button><button type="button" data-f="ens">Ens</button><button type="button" class="slet" data-f="slet">Slet</button>` : ""}<button type="button" class="ok" data-f="ok" aria-label="Færdig">✓</button>`;
    const H = { ok: slut, kopi: () => goer((m, s) => FL.flyt(m, s, 500, -500, { kopi: true }), "Kopieret – træk kopien på plads"), drej: () => goer((m, s) => ({ m: FL.drej(m, s) })), ens: () => { S.flere = FL.ligner(x.get(), S.flere); x.paint(); }, slet: () => goer((m, s) => ({ m: FL.slet(m, s), valgt: new Set() }), "Slettet. Fortryd med ↶.") }; el.querySelectorAll("[data-f]").forEach((b) => (b.onclick = H[b.dataset.f])); };
  v.signal.addEventListener("abort", ryd); return { mark, start, slut, bar };
}
