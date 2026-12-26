// Panelet "Sted" i 3D: vælg omgivelser (have, luftfoto, frit), kun grunden, og tegningens udtryk. Og sæt ting ind, flyt og slet dem med fingeren.
import { SKABELONER, STEDER, STILE, TING, UNDER, indsaetTing, omgOf, retTing, saetOmg, skabelon, sletTing } from "./omgivelser.js";

const FORKLAR = { have: "Græs, hæk og træer om huset.", luft: "Det rigtige luftfoto lægges på jorden, i rigtig størrelse og drejet rigtigt.", frit: "Vælg et færdigt sted, eller sæt selv ting ind." };
const IKON = { have: '<path d="M12 21v-7M12 14a5 5 0 1 0-4.600-7A4 4 0 0 0 8 14z"/><path d="M4 21h16"/>', luft: '<path d="M4 6l5-2 6 2 5-2v14l-5 2-6-2-5 2z"/><path d="M9 4v14M15 6v14"/>', frit: '<path d="M4 20l4-1L19 8l-3-3L5 16z"/><path d="M14 7l3 3"/>', virkelig: '<circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.600 5.600l1.400 1.400M17 17l1.400 1.400M18.400 5.600L17 7M7 17l-1.400 1.400"/>', model: '<path d="M12 3l8 4.500v9L12 21l-8-4.500v-9z"/><path d="M4 7.500l8 4.500 8-4.500M12 12v9"/>', streg: '<path d="M3 20h19M5 20V11l7-6 8 6.500V20"/><path d="M3.500 12.200L13 4"/>' };
const ic = (k) => `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${IKON[k]}</svg>`;
const seg = (navn, o, valgt, attr) => `<div class="omg-seg" role="group" aria-label="${navn}">${Object.entries(o).map(([k, n]) => `<button type="button" ${attr}="${k}" aria-pressed="${k === valgt}">${ic(k)}<span>${n}</span></button>`).join("")}</div>`;
const chips = (o, valgt, attr) => `<div class="omg-chips">${Object.entries(o).map(([k, n]) => `<button type="button" ${attr}="${k}"${valgt == null ? "" : ` aria-pressed="${k === valgt}"`}>${n}</button>`).join("")}</div>`;

const NOTE = { henter: "Henter nabohuse …", fejl: "Kortet med nabohuse svarede ikke. Prøv igen om lidt.", tom: "Kortet har ingen nabohuse her.", klar: "Omrids fra kortet. Højde og tag er et skøn. © OpenStreetMap-bidragydere" };
/** Indholdet i panelet. Ren funktion af tegningen. */
export function menuHTML(m, status = "", nabo = "") {
  const O = omgOf(m), skel = m?.site?.grundPts?.length > 2, kort = !!m?.site?.frame?.cx;
  const luft = O.v !== "luft" ? "" : !kort ? `<div class="omg-info"><p>Tegningen har ingen adresse endnu. Find adressen, så lægges luftfoto og skel om dit hus.</p><button type="button" class="omg-stor" data-omg-adr>Find adresse og luftfoto</button></div>`
    : `<button type="button" class="tg" data-omg-traer aria-pressed="${O.traer}">Træer ud fra fotoet (skøn)</button>${O.grund ? "" : `<button type="button" class="tg" data-omg-naboer aria-pressed="${O.naboer}">Nabohuse i 3D</button><p class="omg-note" data-omg-nabo>${O.naboer ? NOTE[nabo] || "" : ""}</p>`}<p class="omg-note" data-omg-status>${status === "henter" ? "Henter luftfoto …" : status === "fejl" ? "Luftfotoet kunne ikke hentes. Tjek nettet, og vælg Luftfoto igen." : ""}</p>`;
  const frit = O.v !== "frit" ? "" : `<b class="omg-h">Færdigt sted</b>${chips(SKABELONER, null, "data-omg-sted")}<b class="omg-h">Jorden</b>${chips(UNDER, O.under, "data-omg-under")}`;
  return `<b class="omg-h">Omgivelser</b>${seg("Omgivelser", STEDER, O.v, "data-omg-v")}<p class="omg-note">${FORKLAR[O.v]}</p>${luft}${frit}
    <button type="button" class="tg" data-omg-grund aria-pressed="${O.grund}">Kun grunden</button><p class="omg-note">${skel ? "Skåret ud efter skellet." : "Skellet kendes ikke, så grunden er 9 m til hver side af huset."}</p>
    <b class="omg-h">Tegningens udtryk</b>${seg("Udtryk", STILE, O.stil, "data-omg-stil")}
    <b class="omg-h">Sæt ind</b>${chips(Object.fromEntries(Object.entries(TING).filter(([k]) => k !== "hav").map(([k, t]) => [k, t.navn])), null, "data-omg-ting")}
    ${O.ting.length ? `<button type="button" class="omg-ryd" data-omg-ryd>Fjern alle ${O.ting.length} ting</button>` : ""}`;
}

/**
 * Panelets knapper. ctx: { get, set(m) (tegner om), toast, adresse(), vaelgTing(type) }
 * Panelet tegnes om, når tegningen ændres (paint).
 */
export function mountMenu(host, ctx) {
  let status = "", nabo = "", tegnet = "";
  const paint = () => { const h = menuHTML(ctx.get(), status, nabo); if (h !== tegnet) { const y = host.scrollTop; host.innerHTML = tegnet = h; tegnet = h; host.scrollTop = y; } };
  const saet = (p) => { const r = Promise.resolve(ctx.set(saetOmg(ctx.get(), p))); paint(); return r; };
  host.addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b) return; const d = b.dataset, O = omgOf(ctx.get());
    if (d.omgV) { status = ""; saet({ v: d.omgV }).then(ctx.visSted); }
    else if (d.omgStil) saet({ stil: d.omgStil });
    else if ("omgGrund" in d) saet({ grund: !O.grund }).then(ctx.visSted);
    else if ("omgTraer" in d) saet({ traer: !O.traer });
    else if ("omgNaboer" in d) saet({ naboer: !O.naboer });
    else if (d.omgUnder) saet({ under: d.omgUnder });
    else if (d.omgSted) { const r = skabelon(ctx.get(), d.omgSted, 1 + Math.floor(Math.random() * 999)); if (r.fejl) return ctx.toast("⚠️ " + r.fejl); Promise.resolve(ctx.set(r.m)).then(ctx.visSted); paint(); ctx.toast("✓ " + r.tekst + " Fortryd med ↶."); }
    else if ("omgRyd" in d) { saet({ ting: [] }); ctx.toast("Fjernet. Fortryd med ↶."); }
    else if ("omgAdr" in d) ctx.adresse();
    else if (d.omgTing) ctx.vaelgTing(d.omgTing);
  });
  paint(); return { paint, status: (s) => { status = s; paint(); }, nabo: (s) => { nabo = s; paint(); } };
}

/**
 * Sæt ind, vælg, flyt, drej og slet ting direkte i 3D.
 * v: { THREE, cv, cam, scene, box, omg (fra bygOmgivelser), foran() (hus og tag, der kan stå i vejen), render, busy(), stop(), signal }; ctx: { get, set, toast }
 */
export function mountTing(v, ctx, S) {
  const { THREE, cv, cam } = v, ray = new THREE.Raycaster(), plan = new THREE.Plane(new THREE.Vector3(0, 1, 0), 150), hit = new THREE.Vector3(), sig = { signal: v.signal };
  const bar = document.createElement("div"); bar.className = "cd-bar omg-bar"; bar.hidden = true; v.box.appendChild(bar);
  const ringe = new THREE.Mesh(new THREE.RingGeometry(0.92, 1, 64).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x40e0ff, depthTest: false, transparent: true, side: THREE.DoubleSide })); ringe.visible = false; ringe.renderOrder = 29; ringe.userData.deco = true; v.scene.add(ringe);
  const sigt = (x, y) => { const r = cv.getBoundingClientRect(); ray.setFromCamera(new THREE.Vector2(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1), cam); };
  const jord = (x, y) => { sigt(x, y); return ray.ray.intersectPlane(plan, hit) && ray.ray.origin.distanceTo(hit) < 400000 ? [hit.x, -hit.z] : null; };
  const under = (x, y) => { sigt(x, y); const L = [...v.omg.ting.values()].filter((o) => o.visible), T = ray.intersectObjects(L, true).find((h) => h.object.isMesh); if (!T) return null; const f = ray.intersectObjects(v.foran().filter((o) => o.isMesh && o.visible), false)[0]; if (f && f.distance < T.distance) return null; let o = T.object; while (o && !o.userData.tingId) o = o.parent; return o?.userData.tingId || null; };
  const ting = () => omgOf(ctx.get()).ting.find((t) => t.id === S.id);
  const paint = () => {
    const t = S.type ? null : ting(), T = t && TING[t.t]; if (!t) S.id = null; bar.hidden = !S.type && !t; ringe.visible = !!t;
    if (S.type) { bar.innerHTML = `<span>Tryk på jorden: ${TING[S.type].navn}</span><button type="button" class="ok" data-a="faerdig">Færdig</button>`; }
    else if (t) { const r = (T.w ? Math.max(t.w || T.w, t.d || T.d) / 2 : T.r + 300) * (t.s || 1); ringe.position.set(t.x, -140, -t.y); ringe.scale.setScalar(Math.min(r, 20000)); bar.innerHTML = `<span>${T.navn}</span><button type="button" data-a="drej" aria-label="Drej 15 grader">Drej</button><button type="button" data-a="mindre" aria-label="Mindre">−</button><button type="button" data-a="stoerre" aria-label="Større">+</button><button type="button" data-a="kopi">Kopi</button><button type="button" class="slet" data-a="slet">Slet</button><button type="button" class="ok" data-a="faerdig" aria-label="Færdig">✓</button>`; }
  };
  const brug = (r) => { if (r.fejl) { ctx.toast("⚠️ " + r.fejl); return false; } ctx.set(r.m); paint(); v.render(); return true; };
  bar.addEventListener("click", (e) => { const a = e.target.closest("button")?.dataset.a, t = ting(); if (!a) return;
    if (a === "faerdig") { S.type = S.id = null; paint(); return v.render(); } if (!t) return;
    if (a === "drej") brug(retTing(ctx.get(), t.id, { r: (t.r || 0) + 15 })); if (a === "mindre") brug(retTing(ctx.get(), t.id, { s: (t.s || 1) / 1.15 })); if (a === "stoerre") brug(retTing(ctx.get(), t.id, { s: (t.s || 1) * 1.15 }));
    if (a === "slet") { S.id = null; brug(sletTing(ctx.get(), t.id)); ctx.toast("Slettet. Fortryd med ↶."); }
    if (a === "kopi") { const { id, t: type, x, y, ...o } = t; void id; const r = indsaetTing(ctx.get(), type, [x + (TING[type].r + 900) * 1.6, y], o); if (brug(r)) { S.id = r.id; paint(); v.render(); } } });
  cv.addEventListener("pointerdown", (e) => {
    if (v.busy() || v.dobbelt?.(e) || e.button > 0 || !e.isPrimary) return; const x0 = e.clientX, y0 = e.clientY, id = S.type ? null : under(x0, y0), traek = id && id === S.id; let sidst = null;
    if (id && !traek) e.omgTing = true;   // et strøg hen over et træ drejer stadig kameraet
    if (traek) { e.stopImmediatePropagation(); e.preventDefault(); v.stop(); }
    const t0 = traek ? ting() : null, p0 = traek ? jord(x0, y0) : null, o = traek ? v.omg.ting.get(id) : null;
    const flyt = (ev) => { if (ev.pointerId !== e.pointerId || !traek || !p0) return; const p = jord(ev.clientX, ev.clientY); if (!p || (!sidst && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 6)) return; sidst = [t0.x + p[0] - p0[0], t0.y + p[1] - p0[1]]; o.position.x = ringe.position.x = sidst[0]; o.position.z = ringe.position.z = -sidst[1]; v.render(); };
    const slut = (ev) => { if (ev.pointerId !== e.pointerId) return; removeEventListener("pointermove", flyt); removeEventListener("pointerup", slut); removeEventListener("pointercancel", slut); if (v.signal.aborted) return;
      if (traek) { if (!sidst) return; const r = ev.type === "pointerup" ? retTing(ctx.get(), id, { x: sidst[0], y: sidst[1] }) : { fejl: "" }; if (r.fejl != null) { if (r.fejl) ctx.toast("⚠️ " + r.fejl); o.position.x = t0.x; o.position.z = -t0.y; paint(); return v.render(); } return brug(r); }
      if (ev.type !== "pointerup" || Math.hypot(ev.clientX - x0, ev.clientY - y0) > 8) return;
      if (S.type) { const p = jord(ev.clientX, ev.clientY); if (!p) return ctx.toast("Tryk på jorden."); const T = TING[S.type]; return void brug(indsaetTing(ctx.get(), S.type, p, T.w ? { w: T.w, d: T.d } : { r: Math.round(p[0]) % 360, s: 0.9 + (Math.abs(Math.round(p[1])) % 30) / 100 })); }
      if (id || S.id) { S.id = id; paint(); v.render(); } };
    addEventListener("pointermove", flyt); addEventListener("pointerup", slut); addEventListener("pointercancel", slut);
  }, { ...sig, capture: true });
  v.signal.addEventListener("abort", () => bar.remove()); paint();
  return { paint };
}
