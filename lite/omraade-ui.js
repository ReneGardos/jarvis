// Vælg et område med finger, Pencil eller mus – i Plan og 3D – og få det fyldt ud: et køkken, en stue, skabe … eller et helt nyt rum.
// Regnearbejdet ligger i omraade.js og omraade-rum.js. Her er kun markeringen, hologram-feltet og panelet med forslag.
import { MATERIALER } from "./familier.js";
import * as O from "./omraade.js";
import * as R from "./omraade-rum.js";
import { symbolSVG } from "./cad-items.js";
import { STOFFER } from "./siddemoebler.js";
import { indretHus } from "./omraade-ord.js";
import { STILE, stilOf } from "./finishes.js";

const esc = (t) => String(t ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]), m1 = (mm) => (mm / 1000).toFixed(2).replace(".", ","), FARVE = Object.fromEntries(Object.entries(MATERIALER).map(([k, q]) => [k, "#" + q[1].toString(16).padStart(6, "0")]));
const CSS = `
.om-lag { position: fixed; z-index: 9990; cursor: crosshair; touch-action: none !important; -webkit-user-select: none; user-select: none; -webkit-touch-callout: none; overflow: hidden; }
.om-lag svg { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }
.om-felt { fill: rgba(64, 224, 255, .10); stroke: #40e0ff; stroke-width: 2; stroke-dasharray: 10 6; animation: om-gaa 1s linear infinite; filter: drop-shadow(0 0 6px rgba(64, 224, 255, .8)); } .om-hj { fill: none; stroke: #bff5ff; stroke-width: 4; stroke-linecap: round; stroke-linejoin: round; filter: drop-shadow(0 0 5px #40e0ff); }
.om-spor { fill: none; stroke: #40e0ff; stroke-width: 3; stroke-linecap: round; stroke-linejoin: round; opacity: .55; filter: drop-shadow(0 0 5px #40e0ff); } .om-t { font: 700 13px Inter, system-ui, sans-serif; text-anchor: middle; dominant-baseline: central; fill: #04121a; }
@keyframes om-gaa { to { stroke-dashoffset: -16; } } @media (prefers-reduced-motion: reduce) { .om-felt { animation: none; } .om-pan { transition: none; } }
.om-greb { position: absolute; width: 44px; height: 44px; margin: -22px 0 0 -22px; display: grid; place-items: center; cursor: grab; touch-action: none !important; } .om-greb i { width: 16px; height: 16px; border-radius: 50%; background: #fff; border: 3px solid #40e0ff; box-shadow: 0 0 10px #40e0ff; }
.om-pan { position: fixed; z-index: 9999; box-sizing: border-box; display: grid; gap: 8px; padding: 10px; border-radius: 18px; border: 1px solid rgba(64, 224, 255, .45); background: rgba(9, 16, 24, .95); color: #e9eef5; font: 400 13.5px Inter, system-ui, sans-serif; box-shadow: 0 16px 44px rgba(0, 0, 0, .55), 0 0 24px rgba(64, 224, 255, .15); }
.om-pan > * { min-width: 0; } .om-top { display: flex; align-items: center; gap: 6px; } .om-top .om-txt { flex: 1; min-width: 0; line-height: 1.35; max-height: 2.8em; overflow: hidden; }
.om-pan button { min-height: 44px; padding: 0 13px; border-radius: 999px; border: 1px solid rgba(255, 255, 255, .22); background: rgba(255, 255, 255, .05); color: inherit; font: 600 13.5px Inter, system-ui, sans-serif; cursor: pointer; white-space: nowrap; flex: 0 0 auto; } .om-pan button[aria-pressed="true"] { background: #40e0ff; border-color: #40e0ff; color: #04121a; } .om-pan button.ok { background: #40e0ff; border-color: #40e0ff; color: #04121a; }
.om-skriv { display: flex; gap: 6px; } .om-skriv input { flex: 1; min-width: 0; min-height: 44px; box-sizing: border-box; padding: 0 14px; border-radius: 999px; border: 1px solid #40e0ff; background: #0d1620; color: #e9eef5; font: 500 16px Inter, system-ui, sans-serif; }
.om-rul { display: flex; gap: 6px; overflow-x: auto; overscroll-behavior-x: contain; scrollbar-width: none; } .om-rul::-webkit-scrollbar { display: none; }
.om-pan .om-kort { width: 112px; min-height: 96px; padding: 6px; border-radius: 12px; display: grid; justify-items: center; align-content: start; gap: 3px; white-space: normal; font-size: 12px; line-height: 1.2; text-align: center; } .om-kort svg { width: 100%; height: 50px; } .om-kort .pal-sym { stroke: #cfd8e3; fill: none; } .om-kort[aria-pressed="true"] .pal-sym { stroke: #04121a; } .om-kort small { font-weight: 400; font-size: 11px; opacity: .85; } .om-kort:disabled { opacity: .5; cursor: default; }
@media (max-width: 560px) { .om-pan [data-a="side"] span, .om-pan [data-a="vend"] span { display: none; } }
.om-lb { align-self: center; padding: 0 6px; color: #9aa7b8; }
.om-pan .om-farve { display: inline-flex; align-items: center; gap: 7px; padding: 0 !important; width: 44px; justify-content: center; } .om-farve i { width: 22px; height: 22px; border-radius: 50%; border: 2px solid rgba(255, 255, 255, .6); }`;

let Z = null;   // den aktive markering
/** Er der en markering i gang? */
export const aktiv = () => !!Z;
export function stop() { if (!Z) return; const z = Z; Z = null; cancelAnimationFrame(z.raf); z.ac.abort(); try { if (z.vist) z.ctx().proev(null); } catch { /* tegnefladen er lukket */ } z.lag.remove(); z.pan.remove(); z.slut?.(); }

/**
 * Begynd at vælge. rod() → { box, ctx } for den tegneflade, der er brugt (3D bygges om undervejs, så den hentes hver gang).
 * maade: "indret" (fyld feltet med møbler) eller "rum" (lav et nyt rum).
 */
export function start(rod, maade = "indret", slut = null) {
  stop(); if (!document.getElementById("omCss")) { const s = document.createElement("style"); s.id = "omCss"; s.textContent = CSS; document.head.appendChild(s); }
  const lag = document.createElement("div"), pan = document.createElement("div"), ac = new AbortController(), sig = { signal: ac.signal }; lag.className = "om-lag"; pan.className = "om-pan"; pan.setAttribute("role", "group"); pan.setAttribute("aria-label", "Vælg et område");
  document.body.append(lag, pan); lag.innerHTML = `<svg aria-hidden="true"></svg>`;
  const z = (Z = { ac, lag, pan, slut, ctx: () => rod().ctx, maade, m0: null, f: null, id: null, kat: null, udseende: "hvid", stof: null, vend: false, side: null, vaegge: null, moebler: true, tekst: "", spor: null, vist: false, gid: null, raf: 0 });
  z.ctx().before?.();

  // ---------------- Tegn feltet (følger med, når planen eller kameraet flytter sig) ----------------
  let foer = ""; const svg = lag.querySelector("svg");
  const hj = (f) => [[f.x0, f.y1], [f.x1, f.y1], [f.x1, f.y0], [f.x0, f.y0]];
  const tegn = () => { if (Z !== z) return; const r = rod(); if (!r?.box?.isConnected || !r.box.getBoundingClientRect().width) return stop(); const b = r.box.getBoundingClientRect(), top = Math.max(0, b.top), h = Math.min(innerHeight, b.bottom) - top;
    const P = z.f ? hj(z.f).map(([x, y]) => r.ctx.skaerm(x, y)) : null, spor = z.spor ? z.spor.map(([x, y]) => r.ctx.skaerm(x, y)) : null, n = JSON.stringify([b.left, top, b.width, h, P, spor, z.navn, z.traek]); z.raf = requestAnimationFrame(tegn); if (n === foer) return; foer = n;
    Object.assign(lag.style, { left: b.left + "px", top: top + "px", width: b.width + "px", height: h + "px" }); const L = (p) => [Math.round((p[0] - b.left) * 10) / 10, Math.round((p[1] - top) * 10) / 10]; let s = "";
    if (spor?.length > 1) s += `<polyline class="om-spor" points="${spor.map(L).map((p) => p.join()).join(" ")}"/>`;
    if (P) { const Q = P.map(L), mid = [(Q[0][0] + Q[2][0]) / 2, (Q[0][1] + Q[2][1]) / 2]; s += `<polygon class="om-felt" points="${Q.map((p) => p.join()).join(" ")}"/>`;
      Q.forEach((p, i) => { const a = Q[(i + 3) % 4], c = Q[(i + 1) % 4], ben = (q) => { const l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1, k = Math.min(22, l / 3) / l; return [p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k]; }; s += `<polyline class="om-hj" points="${ben(a)} ${p} ${ben(c)}"/>`; });
      if (z.traek || z.maade === "rum") { const t = `${z.navn ? z.navn + " · " : ""}${m1(z.f.x1 - z.f.x0)} × ${m1(z.f.y1 - z.f.y0)} m · ${(((z.f.x1 - z.f.x0) * (z.f.y1 - z.f.y0)) / 1e6).toFixed(1).replace(".", ",")} m²`, w = t.length * 7.5 + 20, x = Math.max(w / 2 + 4, Math.min(b.width - w / 2 - 4, mid[0])), y = Math.max(16, Math.min(...Q.map((p) => p[1])) - 20); s += `<rect x="${x - w / 2}" y="${y - 13}" width="${w}" height="26" rx="13" fill="#40e0ff"/><text class="om-t" x="${x}" y="${y}">${esc(t)}</text>`; }
      lag.querySelectorAll(".om-greb").forEach((g, i) => { g.style.left = Q[i][0] + "px"; g.style.top = Q[i][1] + "px"; }); }
    svg.innerHTML = s; stil(b, top, h, P); };
  // Panelet ligger dér, hvor det dækker mindst af feltet
  const stil = (b, top, h, P) => { if (z.traek) { pan.style.visibility = "hidden"; return; } pan.style.visibility = ""; const w = Math.min(760, b.width - 16), ph = pan.offsetHeight, my = P ? (Math.min(...P.map((p) => p[1])) + Math.max(...P.map((p) => p[1]))) / 2 : 0, oppe = P && my > top + h * 0.55; Object.assign(pan.style, { width: w + "px", left: b.left + (b.width - w) / 2 + "px", top: (oppe ? top + 8 : Math.max(top + 8, Math.min(innerHeight, top + h) - ph - 8)) + "px" }); };

  // ---------------- Regn ud og sæt ind ----------------
  const regn = (f) => (z.maade === "hus" ? indretHus(z.m0, { stil: z.stil || stilOf(z.m0), udseende: z.husU || null, stof: z.stof, variant: z.variant || 0 }) : z.maade === "rum" ? R.lavRum(z.m0, f, z.id, { vaegge: z.vaegge, moebler: z.moebler, udseende: z.udseende, gid: z.gid }) : O.udfyld(z.m0, z.id, f, { udseende: z.udseende, stof: z.stof, vend: z.vend, side: z.side, gid: z.gid }));
  const maerke = (m) => `${(m.walls || []).length}|${(m.items || []).map((t) => t.id).join()}`;
  /** Har andre rettet tegningen imens (Fortryd, tale …), begynder vi forfra derfra. */
  const frisk = () => { const nu = z.ctx().get(); if (!z.m0 || (z.sat && maerke(nu) !== z.sat)) { z.m0 = nu; z.sat = null; z.gid = "o" + Math.random().toString(36).slice(2, 7); } };
  /** Tag det forrige forslag af igen, før det næste lægges: så er hele valget ét tryk på Fortryd, uanset hvor mange forslag man har set. */
  const tilbage = () => { if (!z.sat) return; const c = z.ctx(); if (c.undo) { c.undo(true); if (maerke(c.get()) === maerke(z.m0)) { z.sat = null; return; } } c.set(z.m0); z.sat = null; };
  const brug = () => { frisk(); const c = z.ctx(), r = z.id || z.maade === "hus" ? regn(z.raa) : { fejl: "Vælg, hvad der skal ind." }; if (z.vist) { c.proev(null); z.vist = false; }
    if (r.fejl) { z.tekst = r.fejl; tilbage(); } else { tilbage(); c.set(r.m); z.sat = maerke(z.ctx().get()); z.tekst = r.tekst; z.valgt = { ...r, ting: r.ting || r.m.items.filter((t) => t.omr) }; if (z.maade === "rum") { z.f = r.felt; z.navn = r.navn; } }
    panel(); };
  /** Jarvis vælger selv: hvad passer til rummet og størrelsen? */
  const taenk = () => { frisk(); const hel = O.rumI(z.m0).length;
    const ude = O.tilpasFelt(z.m0, z.raa).rum === null; if (ude && hel && z.maade === "indret") z.kat ||= "Terrasse";
    if (z.maade === "indret" && !hel) { z.maade = "rum"; z.id = null; }
    if (z.maade === "rum") { z.id ||= R.gaetRum(z.m0, z.raa); return; }
    z.f = z.raa = O.tilpasFelt(z.m0, z.raa); if (!z.kat) z.kat = z.f.rum && !/^rum\b/i.test(z.f.rum) ? O.katFor(z.f.rum) : R.RUM.find((q) => q.id === R.gaetRum(z.m0, z.f)).kat;
    if (!z.id) { const F = O.forslag(z.m0, z.f, z.kat), v = R.bedste(F, z.kat) || O.KATS.flatMap((k) => O.forslag(z.m0, z.f, k)).find((q) => q.passer); if (v) { z.id = v.id; z.kat = O.OPSTILLINGER.find((q) => q.id === v.id).kat; } } };

  // ---------------- Panelet ----------------
  const kort = (o) => { const f = z.f, pad = 100; return `<button type="button" class="om-kort" data-o="${o.id}" aria-pressed="${o.id === z.id}"${o.passer ? "" : " disabled"}>${o.ting ? `<svg viewBox="${f.x0 - pad} ${-f.y1 - pad} ${f.x1 - f.x0 + 2 * pad} ${f.y1 - f.y0 + 2 * pad}" aria-hidden="true"><rect x="${f.x0}" y="${-f.y1}" width="${f.x1 - f.x0}" height="${f.y1 - f.y0}" fill="none" stroke="currentColor" stroke-opacity=".35" stroke-width="30"/>${o.ting.map((t) => symbolSVG(t, { sw: Math.max(f.x1 - f.x0, f.y1 - f.y0) / 90, cls: "pal-sym" })).join("")}</svg>` : `<svg viewBox="0 0 1 1" aria-hidden="true"></svg>`}<span>${esc(o.navn)}</span>${o.passer ? "" : `<small>kræver ${o.kraever}</small>`}</button>`; };
  const chip = (d, v, t, on) => `<button type="button" data-${d}="${v}" aria-pressed="${on}">${esc(t)}</button>`;
  // Hele huset: samme panel, bare uden felt – betræk og udseende hver for sig
  const husPanel = () => { const rl = [...pan.querySelectorAll(".om-rul")].map((q) => q.scrollLeft); pan.innerHTML = `<div class="om-top"><span class="om-txt" aria-live="polite">${esc(z.tekst)}</span><button type="button" data-a="fjern">Fjern</button><button type="button" class="ok" data-a="ok">✓ Færdig</button></div>
      <div class="om-rul"><button type="button" data-a="husnyt">✦ Andet forslag</button>${O.UDSEENDER.map((u) => `<button type="button" class="om-farve" data-u="${u.id}" aria-pressed="${u.id === z.husU}" aria-label="${esc(u.navn)}" title="${esc(u.navn)}"><i style="background:${FARVE[u.id]}"></i></button>`).join("")}</div>
      <div class="om-rul"><span class="om-lb">Stil</span>${Object.entries(STILE).map(([k, q]) => chip("stil", k, q.navn, k === (z.stil || stilOf(z.m0)))).join("")}</div>
      <div class="om-rul"><span class="om-lb">Betræk</span>${STOFFER.map((q, i) => `<button type="button" class="om-farve" data-s="${i}" aria-pressed="${i === z.stof}" aria-label="${esc(q[0])}" title="${esc(q[0])}"><i style="background:#${q[1].toString(16).padStart(6, "0")}"></i></button>`).join("")}</div>`; pan.querySelectorAll(".om-rul").forEach((q, i) => (q.scrollLeft = rl[i] || 0)); };
  function panel() { if (Z !== z) return; if (z.maade === "hus") return husPanel(); const rum = z.maade === "rum", valgt = !!z.raa, rul = pan.querySelector(".om-kat")?.scrollLeft || 0, maader = chip("m", "indret", "Indret et område", !rum) + chip("m", "rum", "Lav et rum", rum);
    pan.innerHTML = `<div class="om-top"><span class="om-txt" aria-live="polite">${esc(z.tekst || (rum ? "Træk cirka, hvor rummet skal være – eller tegn rundt om det. Jarvis retter det ind." : "Træk et felt, tegn rundt om et sted, eller tryk i et rum."))}</span>${valgt ? `<button type="button" data-a="skriv" aria-label="Skriv, hvad der skal ind" aria-pressed="${!!z.skriv}">✎</button><button type="button" data-a="fjern">Fjern</button><button type="button" class="ok" data-a="ok">✓ Færdig</button>` : `<button type="button" data-a="luk" aria-label="Luk">✕</button>`}</div>
      ${z.skriv ? `<form class="om-skriv"><input type="text" enterkeyhint="done" autocomplete="off" aria-label="Skriv, hvad der skal ind" placeholder="${rum ? "fx soveværelse" : "fx U-sofa i petrol"}"><button class="ok">Sæt ind</button></form>` : ""}
      ${valgt ? "" : `<div class="om-rul">${maader}</div>`}
      <div class="om-rul om-kat">${rum ? R.RUM.map((q) => chip("r", q.id, q.navn, q.id === z.id)).join("") : O.KATS.map((k) => chip("k", esc(k), k, k === z.kat)).join("")}</div>
      ${valgt && !rum ? `<div class="om-rul om-liste">${O.forslag(z.m0, z.f, z.kat, { udseende: z.udseende }).map(kort).join("")}</div>` : ""}
      ${valgt ? `<div class="om-rul">${rum ? chip("a", "vaegge", "Med vægge", !!(z.vaegge ?? R.RUM.find((q) => q.id === z.id)?.vaeg)) + chip("a", "moebler", "Med møbler", z.moebler) : `<button type="button" data-a="nyt" aria-label="Nyt forslag">✦<span> Nyt forslag</span></button><button type="button" data-a="side" aria-label="Anden væg">↻<span> Anden væg</span></button><button type="button" data-a="vend" aria-label="Spejl">⇄<span> Spejl</span></button>`}${(!rum && z.valgt?.ting?.some((t) => t.p?.stof !== undefined) && /Stue|Terrasse/.test(z.kat) ? STOFFER.map((q, i) => ({ id: i, navn: q[0], hex: "#" + q[1].toString(16).padStart(6, "0"), betraek: true, on: i === (z.valgt.ting.find((t) => t.p?.stof !== undefined).p.stof) })) : O.UDSEENDER.map((u) => ({ ...u, hex: FARVE[u.id], on: u.id === z.udseende }))).map((u) => `<button type="button" class="om-farve" data-${u.betraek ? "s" : "u"}="${u.id}" aria-pressed="${u.on}" aria-label="${esc(u.navn)}" title="${esc(u.navn)}"><i style="background:${u.hex}"></i></button>`).join("")}${chip("m", rum ? "indret" : "rum", rum ? "Kun indretning" : "Lav til et rum", false)}</div>` : ""}`;
    const k = pan.querySelector(".om-kat"), l = pan.querySelector(".om-liste"); if (k) k.scrollLeft = rul; for (const q of [k, l]) { const on = q?.querySelector('[aria-pressed="true"]'); if (!on) continue; const a = on.getBoundingClientRect(), b = q.getBoundingClientRect(); if (a.left < b.left || a.right > b.right) q.scrollLeft += a.left - b.left - 8; }
    lag.querySelectorAll(".om-greb").forEach((g) => g.remove()); if (valgt) for (let i = 0; i < 4; i++) { const g = document.createElement("div"); g.className = "om-greb"; g.dataset.g = i; g.innerHTML = "<i></i>"; lag.appendChild(g); } foer = ""; }
  pan.addEventListener("click", (e) => { const b = e.target.closest("button"); if (!b || b.disabled) return; const d = b.dataset;
    if (d.a === "ok" || d.a === "luk") return stop(); if (d.a === "fjern") { frisk(); tilbage(); return z.maade === "hus" ? stop() : nyt(); }
    if (d.a === "husnyt") { z.variant = (z.variant || 0) + 1; return brug(); }
    if (d.m) { if (d.m === z.maade) return; z.maade = d.m; z.id = null; z.kat = null; z.navn = ""; z.tekst = ""; if (!z.raa) return panel(); frisk(); if (z.sat) { tilbage(); z.m0 = z.ctx().get(); } if (d.m === "rum") z.f = z.raa; taenk(); return brug(); }
    if (d.r) { z.id = d.r; z.vaegge = null; return z.raa ? brug() : panel(); }
    if (d.k) { z.kat = d.k; z.side = null; if (!z.raa) return panel(); z.id = null; const v = R.bedste(O.forslag(z.m0, z.f, z.kat), z.kat); if (!v) { z.tekst = "Feltet er for lille til det. Træk i hjørnerne for at gøre det større."; return panel(); } z.id = v.id; return brug(); }
    if (d.o) { z.id = d.o; z.side = null; return brug(); } if (d.stil) { z.stil = d.stil; z.husU = null; z.stof = null; return brug(); } if (d.u) { z.udseende = z.husU = d.u; z.stof = null; return brug(); } if (d.s) { z.stof = +d.s; return brug(); }
    if (d.a === "skriv") { z.skriv = !z.skriv; panel(); return pan.querySelector(".om-skriv input")?.focus(); }
    if (d.a === "nyt") { const F = O.forslag(z.m0, z.f, z.kat).filter((q) => q.passer && !q.udeladt); if (F.length < 2) { z.tekst = "Det er det eneste, der passer i feltet."; return panel(); } z.id = F[(F.findIndex((q) => q.id === z.id) + 1) % F.length].id; z.side = null; return brug(); }
    if (d.a === "side") { z.side = (z.side ?? 0) + 1; return brug(); } if (d.a === "vend") { z.vend = !z.vend; return brug(); }
    if (d.a === "vaegge") { z.vaegge = !(z.vaegge ?? R.RUM.find((q) => q.id === z.id)?.vaeg); return brug(); } if (d.a === "moebler") { z.moebler = !z.moebler; return brug(); } }, sig);
  // Med ord: "U-sofa i petrol". Diktat på tastaturet virker også, for det er et almindeligt felt.
  pan.addEventListener("submit", (e) => { e.preventDefault(); const t = pan.querySelector(".om-skriv input").value; z.skriv = false;
    if (z.maade === "rum") { const q = R.RUM.find((r) => t.toLowerCase().includes(r.navn.toLowerCase())); if (q) { z.id = q.id; z.vaegge = null; return z.raa ? brug() : panel(); } }
    const x = O.forstaa(t); if (!x) { z.tekst = "Det kender jeg ikke. Prøv fx “hjørnesofa i sand” eller “køkken med ø i eg”."; return panel(); }
    if (x.id) { z.id = x.id; z.kat = O.OPSTILLINGER.find((q) => q.id === x.id).kat; z.side = null; if (z.maade === "rum") { z.maade = "indret"; if (z.sat) { z.m0 = z.ctx().get(); z.sat = null; z.raa = z.f = O.tilpasFelt(z.m0, z.f); } } } if (x.udseende) { z.udseende = x.udseende; z.stof = null; } if (x.stof !== undefined) z.stof = x.stof;
    if (!z.raa) { z.tekst = `${O.OPSTILLINGER.find((q) => q.id === z.id)?.navn || "Klar"}: træk nu feltet, hvor det skal være.`; return panel(); } brug(); }, sig);
  const nyt = () => { Object.assign(z, { raa: null, f: null, m0: null, sat: null, valgt: null, navn: "", tekst: "", side: null, vend: false, vaegge: null, id: null, kat: null }); panel(); };

  // ---------------- Fingeren, pennen eller musen ----------------
  let g = null, vent = 0;
  const vis = () => { vent = 0; if (!g || !g.b) return; const c = z.ctx(); let f = g.k === "ny" ? O.stroeg(g.P) : g.k === "flyt" ? { x0: g.f.x0 + g.b[0] - g.a[0], x1: g.f.x1 + g.b[0] - g.a[0], y0: g.f.y0 + g.b[1] - g.a[1], y1: g.f.y1 + g.b[1] - g.a[1] } : null;
    if (g.k === "hj") { const x = [0, 3].includes(g.i) ? "x0" : "x1", y = g.i < 2 ? "y1" : "y0"; f = { ...g.f, [x]: g.b[0], [y]: g.b[1] }; f = { x0: Math.min(f.x0, f.x1), x1: Math.max(f.x0, f.x1), y0: Math.min(f.y0, f.y1), y1: Math.max(f.y0, f.y1) }; }
    g.felt = f; if (f.x1 - f.x0 < 150 || f.y1 - f.y0 < 150) { z.f = null; return; }
    if (z.maade === "rum") { const id = z.valgtType || z.id || R.gaetRum(z.m0, f); z.navn = R.RUM.find((q) => q.id === id).navn; z.f = R.retInd(z.m0, f, id, z.vaegge ?? R.RUM.find((q) => q.id === id).vaeg); }
    else { const t = O.tilpasFelt(z.m0, f); z.f = t; z.navn = ""; if (z.id) { const r = O.udfyld(z.m0, z.id, t, { udseende: z.udseende, stof: z.stof, vend: z.vend, side: z.side, gid: z.gid }); c.proev(r.fejl ? z.m0 : r.m); z.vist = true; } } };
  lag.addEventListener("pointerdown", (e) => { if (g || e.button > 0) return; e.preventDefault(); const c = z.ctx(), p = c.pointAt(e.clientX, e.clientY); if (!p) return; frisk(); const inde = z.f && p[0] > z.f.x0 && p[0] < z.f.x1 && p[1] > z.f.y0 && p[1] < z.f.y1; let gr = e.target.closest(".om-greb");
    // Tegner man et nyt felt lige ved siden af, må hjørnets store trykflade ikke tage det
    if (gr && !inde) { const b = gr.getBoundingClientRect(); if (Math.hypot(b.left + 22 - e.clientX, b.top + 22 - e.clientY) > 13) gr = null; }
    if (!gr && !inde && z.raa) nyt(); frisk();   // et nyt sted: det forrige er sat ind, og vi begynder på et nyt
    g = { id: e.pointerId, k: gr ? "hj" : inde ? "flyt" : "ny", i: gr ? +gr.dataset.g : 0, a: p, P: [p], f: z.f && { ...z.f }, sx: e.clientX, sy: e.clientY, langt: false }; try { lag.setPointerCapture(e.pointerId); } catch { /* ikke vigtigt */ } }, sig);
  lag.addEventListener("pointermove", (e) => { if (!g || e.pointerId !== g.id) return; e.preventDefault(); if (!g.langt && Math.hypot(e.clientX - g.sx, e.clientY - g.sy) < 8) return; g.langt = true; z.traek = true; const c = z.ctx(); for (const q of e.getCoalescedEvents?.().length ? e.getCoalescedEvents() : [e]) { const p = c.pointAt(q.clientX, q.clientY); if (p) { g.b = p; if (g.k === "ny") g.P.push(p); } } if (g.k === "ny") z.spor = g.P; vent ||= requestAnimationFrame(vis); }, { ...sig, passive: false });
  const op = (e) => { if (!g || e.pointerId !== g.id) return; cancelAnimationFrame(vent); vent = 0; if (e.type === "pointerup") vis(); const q = g; g = null; z.traek = false; z.spor = null; foer = ""; const c = z.ctx(), foerRaa = z.raa;
    if (z.vist) { c.proev(null); z.vist = false; }
    if (e.type === "pointercancel") { z.f = q.f; return; }
    if (!q.langt) { if (q.k !== "ny") return; const h = O.heleRummet(z.m0, q.a); if (!h) { z.tekst = "Tryk inde i et rum, eller træk et felt."; return panel(); } z.raa = h; z.f = h; }
    else { const f = q.felt; if (!f || f.x1 - f.x0 < 400 || f.y1 - f.y0 < 300) { z.f = q.f; z.tekst = "Feltet blev for lille. Prøv igen."; if (!foerRaa) z.f = null; return panel(); } z.raa = f; }
    taenk(); brug(); };
  lag.addEventListener("pointerup", op, sig); lag.addEventListener("pointercancel", op, sig); lag.addEventListener("contextmenu", (e) => e.preventDefault(), sig); lag.addEventListener("wheel", (e) => e.preventDefault(), { ...sig, passive: false });
  document.addEventListener("keydown", (e) => { if (e.target.closest?.(".om-skriv") && e.key !== "Escape") return; if (e.key === "Escape" || (e.key === "Enter" && z.raa && !e.target.closest?.("button"))) { e.preventDefault(); e.stopPropagation(); stop(); } }, { ...sig, capture: true });
  // Hele huset skal ikke markeres: tegningen kan stadig drejes og zoomes, mens man vælger
  if (z.maade === "hus") { lag.style.pointerEvents = "none"; brug(); } else panel();
  tegn(); return z;
}
