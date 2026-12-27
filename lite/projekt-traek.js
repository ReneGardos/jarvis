// Træk ting rundt i projektet: mus trækker med det samme, finger og pen holder et øjeblik først (så siden stadig kan rulle).
// Mens man trækker, ligger alle mapper klar i en bakke nederst. Slip på en mappe på siden eller i bakken.
/** traekbar(rod, { kan(), noegler(el) → [nøgler], tekst(nøgler), bakke() → html, slip(nøgler, mål) }) */
export function traekbar(rod, D) {
  let st = null, ur = 0, spaerKlik = 0; const HOLD = 260;
  const start = () => {
    const n = D.noegler(st.el); if (!n.length) return stop(); st.i = true; st.n = n; getSelection?.()?.removeAllRanges?.();
    st.g = document.createElement("div"); st.g.className = "pj-spoeg"; st.g.innerHTML = D.tekst(n); st.b = document.createElement("div"); st.b.className = "pj-bakke"; st.b.innerHTML = D.bakke(n);
    document.body.append(st.b, st.g); document.body.classList.add("pj-traekker"); for (const el of rod.querySelectorAll("[data-traek]")) if (n.includes(el.dataset.traek)) el.classList.add("pj-loeft");
    try { navigator.vibrate?.(8); } catch {} flyt(); st.r = requestAnimationFrame(rul);
  };
  const flyt = () => {
    st.g.style.transform = `translate(${Math.min(st.x + 14, innerWidth - st.g.offsetWidth - 8)}px, ${st.y - (st.fing ? 70 : 56)}px)`;
    const m = document.elementFromPoint(st.x, st.y)?.closest?.("[data-slip]") || null, ok = m && (st.b.contains(m) || rod.contains(m)) && D.maa(st.n, m.dataset.slip) ? m : null;
    if (ok !== st.m) { st.m?.classList.remove("pj-her"); ok?.classList.add("pj-her"); st.m = ok; }
    // Over en anden ting: vis stregen, hvor den lander
    const li = ok && !st.b.contains(ok) && !st.n[0].startsWith("mappe:") ? document.elementFromPoint(st.x, st.y).closest("li[data-traek]") : null, r = li && !st.n.includes(li.dataset.traek) ? li.getBoundingClientRect() : null, kort = r && r.height > 110, efter = r && (kort ? st.x > r.left + r.width / 2 : st.y > r.top + r.height / 2);
    streg(r ? li : null, efter, kort); st.ved = r ? { key: li.dataset.traek, efter } : null;
  };
  const streg = (li, efter, kort) => { rod.querySelectorAll(".pj-foer, .pj-efter").forEach((x) => x !== li && x.classList.remove("pj-foer", "pj-efter", "pj-lodret")); if (li) { li.classList.toggle("pj-efter", efter); li.classList.toggle("pj-foer", !efter); li.classList.toggle("pj-lodret", !!kort); } st.m?.classList.toggle("pj-her", !li); };
  const rul = () => { if (!st?.i) return; const bund = innerHeight - st.b.offsetHeight, v = st.y < 90 ? st.y - 90 : st.y > bund - 50 && st.y < bund ? st.y - bund + 50 : 0; if (v) { scrollBy(0, v / 6); flyt(); } st.r = requestAnimationFrame(rul); };
  const stop = () => { clearTimeout(ur); if (st?.i) { cancelAnimationFrame(st.r); st.g.remove(); st.b.remove(); streg(null); st.m?.classList.remove("pj-her"); document.body.classList.remove("pj-traekker"); rod.querySelectorAll(".pj-loeft").forEach((x) => x.classList.remove("pj-loeft")); spaerKlik = Date.now() + 350; } st = null; af(); };
  const move = (e) => { if (!st || e.pointerId !== st.id) return; const d = Math.hypot(e.clientX - st.x0, e.clientY - st.y0); st.x = e.clientX; st.y = e.clientY; if (st.i) { e.preventDefault(); return flyt(); } if (st.fing) { if (d > 9) stop(); } else if (d > 6) start(); };
  const op = (e) => { if (!st || e.pointerId !== st.id) return; const m = st.i ? st.m?.dataset.slip : undefined, n = st.n, ved = st.ved; stop(); if (m !== undefined) D.slip(n, m, ved); };
  const afbryd = (e) => { if (st && (e.type !== "pointercancel" || e.pointerId === st.id)) stop(); }, esc = (e) => { if (e.key === "Escape" && st?.i) { e.stopPropagation(); stop(); } };
  const touch = (e) => { if (st?.i && e.cancelable) e.preventDefault(); }, menu = (e) => { if (st?.fing) e.preventDefault(); };
  const T = [["pointermove", move, { passive: false }], ["pointerup", op], ["pointercancel", afbryd], ["blur", afbryd], ["keydown", esc, true], ["contextmenu", menu, true]];
  const af = () => T.forEach(([n, fn, o]) => removeEventListener(n, fn, o));
  rod.addEventListener("pointerdown", (e) => {
    spaerKlik = 0;
    const el = e.target.closest("[data-traek]"); if (st || !el || e.button > 0 || !e.isPrimary || e.target.closest(".dw-more, input, a") || !D.kan()) return;
    st = { el, id: e.pointerId, x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, fing: e.pointerType !== "mouse" }; T.forEach(([n, fn, o]) => addEventListener(n, fn, o)); if (st.fing) ur = setTimeout(() => st && start(), HOLD);
  });
  rod.addEventListener("touchmove", touch, { passive: false }); rod.addEventListener("dragstart", (e) => { if (e.target.closest?.("[data-traek]")) e.preventDefault(); });
  rod.addEventListener("click", (e) => { if (Date.now() < spaerKlik) { e.preventDefault(); e.stopImmediatePropagation(); spaerKlik = 0; } }, true);
}
