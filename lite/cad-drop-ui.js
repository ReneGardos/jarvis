// Træk og slip i Plan (2D) og 3D: knappen "＋ Indsæt" åbner en menu med møbler, inventar, døre og vinduer.
// Træk et element ud på tegningen og slip det – eller tryk på det og tryk så dér, hvor det skal stå. Regnearbejdet ligger i cad-drop.js.
import * as D from "./cad-drop.js";
import * as Y from "./cad-dyn.js";
import { mountGreb } from "./cad-greb-ui.js";
import { flere3d } from "./flere3d.js";
import { CATALOG, symbolSVG } from "./cad-items.js";
import * as OM from "./omraade-ui.js";
import { IKON as CHATIKON, iVaeg, saet as saetAabning } from "./tegning-chat.js";
import { erFam, soeg, tingAf } from "./moebel-katalog.js";

const esc = (t) => String(t ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const CSS = `
.cd-btn { position: absolute; left: 10px; top: 10px; z-index: 13; display: inline-flex; align-items: center; gap: 6px; min-height: 44px; padding: 0 14px 0 11px; border-radius: 999px; border: 1px solid rgba(64, 224, 255, .55); background: rgba(13, 22, 32, .92); color: #e9eef5; font: 650 14px Inter, system-ui, sans-serif; cursor: pointer; box-shadow: 0 8px 24px rgba(0, 0, 0, .35); -webkit-backdrop-filter: blur(8px); backdrop-filter: blur(8px); }
.cd-btn b { display: grid; place-items: center; width: 24px; height: 24px; border-radius: 50%; background: #40e0ff; color: #04121a; font-size: 18px; line-height: 1; } .cd-btn[aria-expanded="true"] { background: #40e0ff; color: #04121a; } .cd-btn[aria-expanded="true"] b { background: #04121a; color: #40e0ff; }
.cd-menu { position: absolute; left: 10px; top: 62px; z-index: 24; width: min(460px, calc(100% - 20px)); max-height: min(720px, calc(100% - 76px)); display: none; flex-direction: column; border-radius: 18px; border: 1px solid rgba(255, 255, 255, .16); background: rgba(16, 21, 29, .98); box-shadow: 0 16px 44px rgba(0, 0, 0, .5); color: #e9eef5; font: 400 13.5px Inter, system-ui, sans-serif; overflow: hidden; }
.cd-menu.on { display: flex; } .cd-menu header { flex: none; padding: 10px 10px 8px; display: grid; gap: 8px; border-bottom: 1px solid rgba(255, 255, 255, .1); }
.cd-top { display: grid; grid-template-columns: minmax(0, 1fr) 44px; gap: 6px; } .cd-luk { width: 44px; height: 44px; border: 0; border-radius: 12px; background: none; color: inherit; font-size: 18px; cursor: pointer; }
.cd-soeg { width: 100%; min-width: 0; min-height: 44px; padding: 0 12px; border-radius: 12px; border: 1px solid rgba(255, 255, 255, .2); background: #10151d; color: #e9eef5; font: 500 16px Inter, system-ui, sans-serif; } .cd-tom { grid-column: 1 / -1; margin: 0; padding: 14px 8px; color: #c3ccd8; }
.cd-rk { display: flex; gap: 6px; margin: 0 -10px; padding: 0 10px; overflow-x: auto; overscroll-behavior-x: contain; scrollbar-width: none; } .cd-rk::-webkit-scrollbar { display: none; }
.cd-rk button { flex: none; min-height: 44px; padding: 0 14px; border-radius: 999px; border: 1px solid rgba(255, 255, 255, .18); background: none; color: inherit; font: 600 13.5px Inter, system-ui, sans-serif; white-space: nowrap; cursor: pointer; } .cd-rk button[aria-selected="true"] { background: #e9eef5; border-color: #e9eef5; color: #0c1016; }
.cd-omr button { border-color: rgba(64, 224, 255, .6); background: rgba(64, 224, 255, .12); } .cd-hj { margin: 0; color: #9aa7b8; font-size: 12.5px; line-height: 1.35; }
.cd-grid { flex: 1 1 auto; min-height: 0; display: grid; grid-auto-rows: max-content; grid-template-columns: repeat(auto-fill, minmax(100px, 1fr)); gap: 6px; padding: 8px 10px calc(10px + env(safe-area-inset-bottom, 0px)); overflow-y: auto; overscroll-behavior: contain; }
.cd-it { display: grid; justify-items: center; align-content: start; gap: 4px; min-width: 0; min-height: 92px; padding: 8px 4px; border-radius: 12px; border: 1px solid rgba(255, 255, 255, .12); background: rgba(255, 255, 255, .04); color: inherit; font: inherit; font-size: 12.5px; line-height: 1.2; text-align: center; overflow-wrap: anywhere; cursor: grab; touch-action: pan-y !important; -webkit-user-select: none; user-select: none; -webkit-touch-callout: none; }
.cd-it svg { width: 100%; height: 46px; pointer-events: none; } .cd-it .pal-sym { stroke: #cfd8e3; fill: none; } .cd-it small { color: #9aa7b8; font-size: 11.5px; } .cd-it.on { border-color: #40e0ff; background: rgba(64, 224, 255, .14); }
/* Telefon: menuen er et ark over hele bredden, så der er plads til listen. Liggende: et ark i højre side i fuld højde */
.cd-menu.ark { position: fixed; z-index: 60; left: 0; right: 0; top: auto; bottom: 0; width: auto; height: min(86vh, 760px); height: min(86dvh, 760px); max-height: none; border-width: 1px 0 0; border-radius: 20px 20px 0 0; box-shadow: 0 0 0 100vmax rgba(0, 0, 0, .45); }
.cd-menu.ark.side { left: auto; top: 0; width: min(560px, 72vw); height: auto; border-width: 0 0 0 1px; border-radius: 20px 0 0 20px; } .cd-menu.ark.side header { padding: 8px 10px 6px; gap: 6px; } .cd-menu.ark.side .cd-hj { display: none; }
.cd-hint, .cd-bar { position: absolute; left: 50%; transform: translateX(-50%); z-index: 13; display: flex; align-items: center; gap: 6px; max-width: calc(100% - 20px); padding: 6px 6px 6px 14px; border-radius: 999px; background: rgba(13, 22, 32, .95); border: 1px solid #40e0ff; color: #e9eef5; font: 600 13px Inter, system-ui, sans-serif; box-shadow: 0 8px 24px rgba(0, 0, 0, .4); }
.cd-hint { top: 62px; } .cd-bar { bottom: 92px; } .cd-hint span, .cd-bar span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
.cd-hint button[aria-pressed="true"] { background: #40e0ff !important; color: #04121a !important; } .cd-hint button, .cd-bar button { flex: 0 0 auto; min-height: 40px; min-width: 40px; padding: 0 12px; border-radius: 999px; border: 1px solid rgba(255, 255, 255, .25); background: none; color: inherit; font: inherit; cursor: pointer; } .cd-bar button.ok { background: #40e0ff; color: #04121a; border-color: #40e0ff; } .cd-bar button.slet { color: #ffb3b3; }
.cd-bar .cd-spoerg { display: grid; place-items: center; padding: 0; width: 42px; border-color: transparent; background: rgba(64,224,255,.16); } .cd-spoerg svg { width: 21px; height: 21px; }
.cd-hint[hidden], .cd-bar[hidden], .cd-undo[hidden] { display: none; }
.cd-undo { position: absolute; left: 124px; top: 10px; z-index: 13; width: 44px; height: 44px; border-radius: 50%; border: 1px solid rgba(255, 255, 255, .25); background: rgba(13, 22, 32, .92); color: #e9eef5; font-size: 20px; line-height: 1; cursor: pointer; }
.cd-hud { position: fixed; inset: 0; width: 100vw; height: 100vh; z-index: 9998; pointer-events: none; } .cd-hud text { font: 700 13px Inter, system-ui, sans-serif; text-anchor: middle; dominant-baseline: central; fill: #fff; } .cd-hud .b { font-size: 13.5px; fill: #04121a; }
@container ws (max-width: 700px) { .cd-btn:not(.k3d) { left: 72px; top: 14px; } .cd-hint:not(.k3d) { top: 72px; } .cd-btn.k3d { top: 66px; } .cd-undo { left: 66px; top: 66px; } .cd-hint.k3d { top: 118px; } }
@media (max-width: 700px) { body:has(#plProeve) .cd-btn { top: 64px; } body:has(#plProeve) .cd-btn.k3d, body:has(#plProeve) .cd-undo { top: 120px; } body:has(#plProeve) .cd-hint { top: 116px; } .cd-btn span { display: none; } .cd-btn { padding: 0 10px; } }`;

// Fælles tilstand for Plan og 3D: hvad der er valgt i menuen, og hvilket møbel der sidst blev sat ind i 3D
const S = { kat: "", q: "", mange: false, rot: 0, armed: null, sel3d: null, selOp: null, selV: null, selRum: null, selTag: false, flere: null, roots: new Map() };
const thumb = (t) => (t.slags === "vaeg" ? `<svg viewBox="0 0 100 44" aria-hidden="true"><rect x="8" y="6" width="84" height="32" fill="none" stroke="#9aa7b8" stroke-width="3"/><line x1="50" y1="6" x2="50" y2="${t.type === "kortvaeg" ? 24 : 38}" stroke="#4ade80" stroke-width="5"/></svg>` : t.slags === "aabning"
  ? `<svg viewBox="0 0 100 44" aria-hidden="true"><line x1="6" y1="30" x2="94" y2="30" stroke="#9aa7b8" stroke-width="7"/><line x1="${50 - Math.min(38, t.w / 60)}" y1="30" x2="${50 + Math.min(38, t.w / 60)}" y2="30" stroke="${D.AABNINGER[t.type].o.type === "door" ? "#fbbf24" : "#40c8ff"}" stroke-width="7"/>${D.AABNINGER[t.type].o.type === "door" ? `<path d="M${50 - Math.min(38, t.w / 60)} 30 A 22 22 0 0 1 ${50 - Math.min(38, t.w / 60) + 22} 8" fill="none" stroke="#cfd8e3" stroke-width="1.5"/>` : ""}</svg>`
  : `<svg viewBox="${-t.w / 2 - 80} ${-t.d / 2 - 80} ${t.w + 160} ${t.d + 160}" aria-hidden="true">${symbolSVG({ id: "p", type: t.type, w: t.w, d: t.d, ...(erFam(t.type) ? tingAf(t.type) : {}), x: 0, y: 0, rot: 0 }, { sw: Math.max(t.w, t.d) / 40, cls: "pal-sym" })}</svg>`);
const maal = (t) => (t.type === "kortvaeg" ? "150 cm" : t.slags === "vaeg" ? "væg til væg" : t.slags === "aabning" ? `${t.w / 10} cm` : `${t.w / 10} × ${t.d / 10}`);

/** Det valgte i 3D, som chatten forstår det – og omvendt. */
export const valgt3d = () => { const m = S.roots.get("3d")?.ctx.get(); return !m ? null : S.selTag ? { tag: true } : S.selOp ? { aabning: [S.selOp.i, S.selOp.j] } : S.selV != null ? { vaeg: S.selV } : S.sel3d ? { moebel: S.sel3d } : S.selRum ? ((r) => (r ? { rum: r.navn } : null))(Y.rumVed(m, S.selRum)) : null; };
export function vaelg3d(v) { S.selTag = !!v?.tag; S.selOp = v?.aabning ? { i: v.aabning[0], j: v.aabning[1] } : null; S.selV = v?.vaeg ?? null; S.sel3d = v?.moebel || null; S.selRum = null; S.roots.get("3d")?.paint(); }
const spoerg = () => dispatchEvent(new CustomEvent("jarvis:tegning-chat"));

// ---------------- Det, der følger med fingeren: aftryk på gulvet, mål til vægge og møbler, og en kort tekst ----------------
const cm = (mm) => (mm >= 1000 ? `${(mm / 1000).toFixed(2).replace(".", ",")} m` : `${Math.round(mm / 10)} cm`), m2 = (v) => `${v.toFixed(1).replace(".", ",")} m²`;
const FARVE = { ok: "#40e0ff", optaget: "#ffb020", nej: "#ff5d5d" };
let hudEl = null;
/** Tegn f (fra D.forhaandsvis m.fl.) oven på skærmen. skaerm(x, y) → skærmpunkt. tekst: { x, y, t } ved fingeren. null rydder. */
function hud(f, skaerm = null, tekst = null) {
  if (!f && !tekst) { hudEl?.remove(); hudEl = null; return; }
  if (!hudEl?.isConnected) { hudEl = document.createElementNS("http://www.w3.org/2000/svg", "svg"); hudEl.setAttribute("class", "cd-hud"); document.body.appendChild(hudEl); }
  const pille = (x, y, t, bg, c = "") => { const w = t.length * 7.6 + 16; return `<rect x="${x - w / 2}" y="${y - 12}" width="${w}" height="24" rx="12" fill="${bg}"/><text x="${x}" y="${y}"${c ? ` class="${c}"` : ""}>${esc(t)}</text>`; };
  let h = ""; if (f && !f.fejl && skaerm) { const col = FARVE[f.status] || FARVE.ok, P = f.hjoerner.map(([x, y]) => skaerm(x, y).map((v) => Math.round(v * 10) / 10));
    h += `<polygon points="${P.map((p) => p.join()).join(" ")}" fill="${col}" fill-opacity=".22" stroke="${col}" stroke-width="2.5" stroke-linejoin="round"/>`;
    for (const l of f.linjer || []) { const a = skaerm(...l.a), b = skaerm(...l.b); h += `<line x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}" stroke="#ff5fd2" stroke-width="2"/>`; }
    for (const q of f.maal || []) { const a = skaerm(...q.a), b = skaerm(...q.b); if (Math.hypot(a[0] - b[0], a[1] - b[1]) < 26) continue; h += `<line x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}" stroke="#fff" stroke-width="1.6" stroke-dasharray="5 4"/>` + pille((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, cm(q.mm), q.mm < 600 && f.slags === "moebel" ? "rgba(190,70,20,.95)" : "rgba(13,22,32,.9)"); } }
  if (tekst?.t) { const x = Math.max(tekst.t.length * 3.8 + 14, Math.min(innerWidth - tekst.t.length * 3.8 - 14, tekst.x)); h += pille(x, Math.max(20, tekst.y - 56), tekst.t, tekst.nej ? "#ff8b8b" : f?.status === "optaget" ? "#ffb020" : "#40e0ff", "b"); }
  hudEl.innerHTML = h; }
/** Plan-editoren melder ind, mens et møbel trækkes på planen. */
export function planHud(f, tekst = null) { const r = S.roots.get("plan"); if (f && r) hud(f, r.ctx.skaerm, tekst); else hud(null); }
/** Plan-editoren melder ind, hver gang planen er tegnet: det valgte får greb og skrivbare mål. */
export function planTegnet(valg, m, traekkes) { S.roots.get("plan")?.greb?.tegn(valg, m, traekkes); }
const kortTekst = (navn, f) => (f.fejl ? f.fejl.split(/ – |\. /)[0].replace(/\.$/, "") : f.status === "optaget" ? `${navn} – her står noget` : f.note ? `${navn} – ${f.note}` : f.vedVaeg ? `${navn} – op ad væggen` : navn);
/** Kald højst fn én gang pr. billede, med de nyeste værdier. */
const pr = (fn) => { let id = 0, a = null; const g = (...x) => { a = x; id ||= requestAnimationFrame(() => { id = 0; fn(...a); }); }; g.stop = () => { cancelAnimationFrame(id); id = 0; }; return g; };
const flade = (x, y) => { for (const r of S.roots.values()) { if (!r.box.isConnected || !r.box.getBoundingClientRect().width) continue; const pt = r.ctx.pointAt(x, y); if (pt) return { r, pt }; } return null; };

/** Sæt elementet ind, og fortæl hvad der skete. Returnerer møblets id (eller null). */
function placer(ctx, type, pt) {
  const r = D.slip(ctx.get(), type, pt, { rot: S.rot }); if (!r.fejl) husk(type); if (r.fejl) { ctx.toast("⚠️ " + r.fejl); return null; }
  ctx.set(r.m); ctx.toast(`✓ ${r.tekst}${r.id ? " Træk det for at flytte det." : ""}`); if (!S.mange) ctx.placed?.(r.id); return r.id;
}
/** Sidst brugte ting, nyeste først. Kun en bekvemmelighed: uden lager er listen bare tom. */
const senest = () => { try { return JSON.parse(localStorage.getItem("jarvis_cad_senest") || "[]").filter((t) => D.opslagT(t)).slice(0, 12); } catch { return []; } };
const husk = (type) => { try { if (D.opslagT(type)) localStorage.setItem("jarvis_cad_senest", JSON.stringify([type, ...senest().filter((t) => t !== type)].slice(0, 12))); } catch { /* uden lager */ } };
const drej = () => { S.rot = (S.rot + 90) % 360; for (const r of S.roots.values()) r.paint(); };
if (typeof document !== "undefined") document.addEventListener("keydown", (e) => { if (S.armed && /^r$/i.test(e.key) && !e.ctrlKey && !e.metaKey && !e.target.closest?.("input, textarea, select")) { e.preventDefault(); e.stopPropagation(); drej(); } }, true);
/** Åbn møbelvælgeren udefra (værktøjet Møbler og søgefeltet), så der kun er én liste. */
export function aabnMenu(kind = "plan") { S.roots.get(kind)?.aabn(); }
/** Gør et element klar: næste tryk på tegningen sætter det ind (bruges af søgefeltet). */
export function goerKlar(type) { S.armed = type; S.rot = 0; for (const r of S.roots.values()) { if (r.box.getBoundingClientRect().width > 320) r.ctx.before?.(); r.paint(); } }
let SMART = null;   // forslag og byt hentes først, når man har fat i en ting
const disarm = () => { S.armed = null; S.rot = 0; for (const r of S.roots.values()) r.paint(); };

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
  const menu = mk("cd-menu"), hint = mk("cd-hint"), bar = mk("cd-bar"), fortryd = ctx.kind === "3d" && ctx.undo ? mk("cd-undo", "button") : null; hint.hidden = bar.hidden = true;
  if (fortryd) { fortryd.type = "button"; fortryd.textContent = "↶"; fortryd.setAttribute("aria-label", "Fortryd"); fortryd.onclick = () => { S.sel3d = S.selOp = S.selV = S.selRum = null; S.selTag = false; ctx.undo(); paint(); }; }
  /** Telefon (smal eller lav skærm): menuen ligger som et ark uden på hele appen. Ellers står den ved knappen. */
  const ark = () => { const smal = innerWidth <= 700, lav = innerHeight <= 540; menu.classList.toggle("ark", smal || lav); menu.classList.toggle("side", lav && innerWidth > innerHeight); const hjem = smal || lav ? document.body : box; if (menu.parentNode !== hjem) hjem.appendChild(menu); };
  const open = (on) => { const felt = document.activeElement; if (!on && menu.contains(felt)) { felt.blur(); document.body.classList.remove("kb-open"); }   // menulinjen i bunden kommer igen med det samme, så linjen "Sæt … ind" ikke hopper under fingeren
    if (on) { ark(); fill(); ctx.aabnet?.(); } menu.classList.toggle("on", on); btn.setAttribute("aria-expanded", String(on)); if (on) menu.querySelector('.cd-kat [aria-selected="true"]')?.scrollIntoView({ inline: "center", block: "nearest" }); };
  const forladt = new MutationObserver(() => { if (menu.classList.contains("on")) open(false); }); forladt.observe(document.body, { attributes: true, attributeFilter: ["data-tab"] }); ac.signal.addEventListener("abort", () => forladt.disconnect());   // arket ligger uden for Tegning og skal væk, når man går videre
  addEventListener("resize", () => { if (menu.classList.contains("on")) ark(); }, sig); document.addEventListener("keydown", (e) => { if (e.key === "Escape" && menu.classList.contains("on")) { e.stopPropagation(); open(false); } }, { ...sig, capture: true });
  const alt = M.flatMap((x) => x.ting), find = () => { const F = soeg(S.q), set = new Set(F.map((x) => x.type)), q = S.q.toLowerCase().trim(); return [...F, ...alt.filter((t) => !set.has(t.type) && !erFam(t.type) && t.navn.toLowerCase().includes(q))]; };
  const kort = (t) => `<button type="button" class="cd-it${S.armed === t.type ? " on" : ""}" data-t="${esc(t.type)}">${thumb(t)}<span>${esc(t.navn)}</span><small>${esc(t.str || maal(t))}</small></button>`;
  /** Kategorierne: sidst brugte først, og på tagetagen kommer dens egne ting forrest. */
  const kats = () => { const T = new Map(alt.map((t) => [t.type, t])), nyl = senest().map((k) => T.get(k)).filter(Boolean), L = ctx.get()._loft ? [...M].sort((a, b) => (b.navn === "Tagetage") - (a.navn === "Tagetage")) : M; return [...(nyl.length ? [{ navn: "Sidst brugte", ting: nyl }] : []), ...L]; };
  const fill = () => { const K = kats(), g = K.find((x) => x.navn === S.kat) || K.find((x) => x.navn !== "Sidst brugte") || K[0]; S.kat = g.navn;
    menu.setAttribute("role", "dialog"); menu.setAttribute("aria-label", "Indsæt møbler, døre og vinduer");
    menu.innerHTML = `<header><div class="cd-top"><input type="search" class="cd-soeg" enterkeyhint="search" placeholder="Søg i ${alt.length} ting" aria-label="Søg efter møbler" value="${esc(S.q)}"><button type="button" class="cd-luk" aria-label="Luk">✕</button></div>
      <div class="cd-rk cd-omr">${ctx.get()._loft && ctx.loft ? `<button type="button" data-loft>✦ Møblér tagetagen</button>` : `<button type="button" data-om="hus">✦ Indret hele huset</button>`}<button type="button" data-om="indret">Fyld et område</button><button type="button" data-om="rum">Lav et rum</button>${ctx.egne ? `<button type="button" data-egne>Egne komponenter</button>` : ""}</div>
      <div class="cd-rk cd-kat" role="tablist" aria-label="Vælg slags">${K.map((x) => `<button type="button" role="tab" data-kat="${esc(x.navn)}" aria-selected="${x.navn === g.navn && !S.q.trim()}">${esc(x.navn)}</button>`).join("")}</div><p class="cd-hj">Tryk på en ting, og så dér, hvor den skal stå.</p></header>
      <div class="cd-grid"></div>`; liste(S.q.trim() ? find() : g.ting);
    menu.querySelector(".cd-luk").onclick = () => open(false); const lo = menu.querySelector("[data-loft]"); if (lo) lo.onclick = () => { open(false); ctx.loft(); }; const eg = menu.querySelector("[data-egne]"); if (eg) eg.onclick = () => { open(false); if (S.armed) disarm(); ctx.egne(); };
    menu.querySelectorAll("[data-om]").forEach((b) => (b.onclick = () => { open(false); if (S.armed) disarm(); OM.start(() => S.roots.get(ctx.kind), b.dataset.om); }));
    const vaelg = (navn) => menu.querySelectorAll("[data-kat]").forEach((q) => q.setAttribute("aria-selected", String(q.dataset.kat === navn)));
    menu.querySelectorAll("[data-kat]").forEach((b) => (b.onclick = () => { S.kat = b.dataset.kat; S.q = ""; menu.querySelector(".cd-soeg").value = ""; vaelg(S.kat); b.scrollIntoView({ inline: "center", block: "nearest", behavior: "smooth" }); liste(K.find((x) => x.navn === S.kat).ting); }));
    menu.querySelector(".cd-soeg").oninput = (e) => { S.q = e.target.value; const q = S.q.trim(); vaelg(q ? null : S.kat); liste(q ? find() : K.find((x) => x.navn === S.kat).ting); }; };
  const liste = (L) => { const gitter = menu.querySelector(".cd-grid"); gitter.scrollTop = 0; gitter.innerHTML = L.length ? L.map(kort).join("") : `<p class="cd-tom">Ingen ting hedder "${esc(S.q.trim())}". Prøv et andet ord, eller lav din egen under Egne komponenter.</p>`;
    gitter.querySelectorAll(".cd-it").forEach((b) => { b.addEventListener("pointerdown", (e) => pick(e, b.dataset.t), sig);
      // Finger: lodret strøg ruller listen. Holder man et øjeblik først – eller trækker til siden – trækkes elementet ud i stedet.
      let t0 = 0, p0 = null, ud = null; b.addEventListener("touchstart", (e) => { t0 = Date.now(); p0 = [e.touches[0].clientX, e.touches[0].clientY]; ud = null; }, { ...sig, passive: true });
      b.addEventListener("touchmove", (e) => { if (!p0) return; if (ud == null) { const dx = Math.abs(e.touches[0].clientX - p0[0]), dy = Math.abs(e.touches[0].clientY - p0[1]); ud = Date.now() - t0 >= 180 || dx > dy; } if (ud && e.cancelable) e.preventDefault(); }, { ...sig, passive: false });
      b.addEventListener("contextmenu", (e) => e.preventDefault(), sig); }); };
  // Træk ud af menuen (spøgelset følger fingeren) – eller et tryk, som gør elementet klar til at blive sat med næste tryk
  const pick = (e, type) => { if (e.button > 0) return; e.preventDefault(); const x0 = e.clientX, y0 = e.clientY; let ghost = null;
    let sidst = null; const vis = pr((x, y) => { const h = flade(x, y), navn = D.navnAf(type); if (sidst && sidst !== h?.r) sidst.ctx.vis?.(null); sidst = h?.r || null;
      if (!h) return hud(null, null, { x, y, t: `${navn} – træk ind på tegningen`, nej: true }); const f = D.forhaandsvis(h.r.ctx.get(), type, h.pt); h.r.ctx.vis?.(f.fejl ? null : f, type); hud(f, h.r.ctx.skaerm, { x, y, t: kortTekst(navn, f), nej: !!f.fejl }); });
    const move = (ev) => { if (!ghost && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 8) return; if (!ghost) { ghost = true; open(false); for (const r of S.roots.values()) if (r.box.getBoundingClientRect().width > 320) r.ctx.before?.(); } ev.preventDefault(); vis(ev.clientX, ev.clientY); };
    const up = (ev) => { removeEventListener("pointermove", move); removeEventListener("pointerup", up); removeEventListener("pointercancel", up);
      if (!ghost && ev.type === "pointercancel") return;   // listen blev rullet – intet er valgt
      if (!ghost) { S.armed = type; S.rot = 0; open(false); ctx.before?.(); for (const r of S.roots.values()) r.paint();
        // Menuen lukker under fingeren: det klik, der følger efter et tryk, må ikke ramme knappen nedenunder
        // Kun klikket på samme sted: et hurtigt tryk på ⟳ lige bagefter skal virke, og en langsom telefon sender klikket sent
        const sluk = (c) => { if (Math.hypot(c.clientX - x0, c.clientY - y0) > 12) return; c.stopPropagation(); c.preventDefault(); vaek(); }, vaek = () => document.removeEventListener("click", sluk, true); document.addEventListener("click", sluk, true); setTimeout(vaek, 1500); return; }
      vis.stop(); hud(null); sidst?.ctx.vis?.(null); if (ev.type === "pointercancel") return; const h = flade(ev.clientX, ev.clientY); if (!h) return ctx.toast("Slip det inde på tegningen."); placer(h.r.ctx, type, h.pt); };
    addEventListener("pointermove", move, { passive: false }); addEventListener("pointerup", up); addEventListener("pointercancel", up); };
  btn.onclick = () => { if (S.armed) disarm(); open(!menu.classList.contains("on")); };
  document.addEventListener("pointerdown", (e) => { if (menu.classList.contains("on") && !menu.contains(e.target) && !btn.contains(e.target)) open(false); }, { ...sig, capture: true });
  // Klar til at sætte: næste tryk på tegningen sætter elementet ind
  if (ctx.surface) { let down = null;
    ctx.surface.addEventListener("pointerdown", (e) => { if (!S.armed || e.button > 0) return; down = [e.clientX, e.clientY]; if (ctx.kind === "plan") { e.stopImmediatePropagation(); e.preventDefault(); } }, { ...sig, capture: true });
    ctx.surface.addEventListener("pointerup", (e) => { if (!S.armed || !down) return; const still = Math.hypot(e.clientX - down[0], e.clientY - down[1]) < 8; down = null; if (ctx.kind === "plan") e.stopImmediatePropagation(); if (!still) return;
      const type = S.armed, pt = ctx.pointAt(e.clientX, e.clientY); if (!pt) return ctx.toast("Tryk på gulvet i huset eller på grunden tæt ved."); if (!S.mange) S.armed = null; placer(ctx, type, pt); for (const r of S.roots.values()) r.paint(); }, { ...sig, capture: true }); }
  if (ctx.surface) { const sv = pr((x, y) => { if (!S.armed) return; const pt = ctx.pointAt(x, y), f = pt ? D.forhaandsvis(ctx.get(), S.armed, pt, { rot: S.rot }) : null; ctx.vis?.(f && !f.fejl ? f : null, S.armed); hud(f, ctx.skaerm, f ? { x, y, t: kortTekst(D.navnAf(S.armed), f), nej: !!f.fejl } : null); }), ryd = () => { sv.stop(); hud(null); ctx.vis?.(null); };
    ctx.surface.addEventListener("pointermove", (e) => { if (S.armed && e.pointerType === "mouse" && !e.buttons) sv(e.clientX, e.clientY); }, sig); ctx.surface.addEventListener("pointerleave", () => { if (S.armed) ryd(); }, sig); ctx.surface.addEventListener("pointerdown", () => { if (S.armed) ryd(); }, { ...sig, capture: true }); }
  // "＋" på det valgte i 3D: vælg flere
  const paint = () => { if (ctx.kind === "3d" && S.flere && box.isConnected) { if (fortryd) fortryd.hidden = !ctx.canUndo(); hint.hidden = true; S.sel3d = S.selOp = S.selV = S.selRum = null; ctx.mark?.(); ctx.flere?.bar(bar); ctx.flere?.mark(); return; } paint1();
    if (ctx.kind === "3d" && !bar.hidden && box.isConnected) { const c = document.createElement("button"); c.type = "button"; c.className = "cd-spoerg"; c.innerHTML = CHATIKON; c.setAttribute("aria-label", "Skriv til Jarvis om det valgte"); c.dataset.a = "chat"; c.onclick = spoerg; bar.insertBefore(c, bar.lastElementChild); }
    if (ctx.kind === "3d" && ctx.flere && !bar.hidden && !S.selRum && !S.selTag && box.isConnected) { const b = document.createElement("button"); b.type = "button"; b.textContent = "＋"; b.setAttribute("aria-label", "Vælg flere"); b.dataset.a = "flere"; b.onclick = () => ctx.flere.start(ctx.valgtNoegle()); bar.insertBefore(b, bar.querySelector(".slet") || bar.lastElementChild); } };
  const paint1 = () => { if (!box.isConnected) return; if (fortryd) fortryd.hidden = !ctx.canUndo();
    box.querySelectorAll(".sm-fri").forEach((e) => e.remove()); hint.hidden = !S.armed; if (S.armed) { hint.innerHTML = `<span title="Tryk på tegningen dér, hvor det skal være">Sæt ${esc(D.navnAf(S.armed).toLowerCase())} ind</span>${D.erAabning(S.armed) || !D.opslagT(S.armed) ? "" : `<button type="button" data-h="rot" aria-label="Drej 90 grader">⟳${S.rot ? ` ${S.rot}°` : ""}</button>`}<button type="button" data-h="mange" aria-pressed="${S.mange}">Sæt flere</button><button type="button" data-h="luk" aria-label="Annullér">✕</button>`;
      hint.querySelector('[data-h="luk"]').onclick = disarm; hint.querySelector('[data-h="mange"]').onclick = () => { S.mange = !S.mange; for (const r of S.roots.values()) r.paint(); }; const rt = hint.querySelector('[data-h="rot"]'); if (rt) rt.onclick = drej; }
    const vg = ctx.kind === "3d" && S.selV != null ? ctx.get().walls?.[S.selV] : null;
    if (S.selTag && ctx.kind === "3d") { ctx.mark?.(); const r = ctx.get().roof || {}, T = ["gable", "hip", "mono", "flat"], N = { gable: "Saddeltag", hip: "Valmtag", mono: "Ensidigt", flat: "Fladt tag" }, nu = N[r.type] ? r.type : "gable", p = Math.round(r.pitch ?? 25), flad = nu === "flat"; bar.hidden = false;
      bar.innerHTML = `<span>${flad ? "Taget" : `Tag ${p}°`}</span>${flad ? "" : `<button type="button" data-a="ned" aria-label="Lavere tag">−</button><button type="button" data-a="op" aria-label="Stejlere tag">+</button>`}<button type="button" data-a="form" aria-label="Skift tagform">${N[nu]}</button><button type="button" class="ok" data-a="ok" aria-label="Færdig">✓</button>`;
      const saet = (d) => { const m = ctx.get(); ctx.set({ ...m, roof: { ...m.roof, ...d } }); paint(); }, k = (a, f) => { const b = bar.querySelector(`[data-a="${a}"]`); if (b) b.onclick = f; };
      k("ned", () => saet({ pitch: Math.max(5, p - 5) })); k("op", () => saet({ pitch: Math.min(60, p + 5) })); k("form", () => { const t = T[(T.indexOf(nu) + 1) % T.length]; saet({ type: t, pitch: t === "flat" ? r.pitch : t === "mono" ? Math.min(p, 15) : Math.max(p, 20) }); }); k("ok", () => { S.selTag = false; paint(); }); return; }
    if (vg && vg.type !== "int") { ctx.mark?.(); bar.hidden = false; const saet = (type) => { const r = iVaeg(ctx.get(), S.selV, type, S.selVp); if (r.fejl) return ctx.toast("⚠️ " + r.fejl); S.selV = null; S.selOp = { i: r.valg.aabning[0], j: r.valg.aabning[1] }; ctx.set(r.m); ctx.toast("✓ " + r.tekst); paint(); };
      bar.innerHTML = `<span>Ydervæg ${cm(Math.hypot(vg.x2 - vg.x1, vg.y2 - vg.y1))}</span><button type="button" data-a="vindue">+ Vindue</button><button type="button" data-a="doer">+ Dør</button><button type="button" class="ok" data-a="ok" aria-label="Færdig">✓</button>`;
      bar.querySelector('[data-a="vindue"]').onclick = () => saet("vindue"); bar.querySelector('[data-a="doer"]').onclick = () => saet("terrassedoer"); bar.querySelector('[data-a="ok"]').onclick = () => { S.selV = null; paint(); }; return; }
    if (vg) { ctx.mark?.(); bar.hidden = false; bar.innerHTML = `<span>Væg ${cm(Math.hypot(vg.x2 - vg.x1, vg.y2 - vg.y1))} · træk den</span><button type="button" class="slet" data-a="slet">Slet</button><button type="button" class="ok" data-a="ok" aria-label="Færdig">✓</button>`;
      bar.querySelector('[data-a="slet"]').onclick = () => { const r = D.sletVaeg(ctx.get(), S.selV); S.selV = null; if (r.m) { ctx.set(r.m); ctx.toast(r.tekst); } paint(); };
      bar.querySelector('[data-a="ok"]').onclick = () => { S.selV = null; paint(); }; return; }
    const rum = ctx.kind === "3d" && S.selRum ? Y.rumVed(ctx.get(), S.selRum) : null;
    if (rum) { ctx.mark?.(); bar.hidden = false; bar.innerHTML = `<span>${esc(rum.navn)} ${m2(rum.areal)} · tryk på et mål</span><button type="button" class="ok" data-a="ok" aria-label="Færdig">✓</button>`; bar.querySelector('[data-a="ok"]').onclick = () => { S.selRum = null; paint(); }; return; }
    const op = ctx.kind === "3d" && S.selOp ? ctx.get().walls?.[S.selOp.i]?.openings?.[S.selOp.j] : null; ctx.mark?.();
    if (op) { bar.hidden = false; bar.innerHTML = `<span>${op.type === "door" ? "Dør" : "Vindue"} ${Math.round(op.width / 10)} cm</span><button type="button" data-a="smal" aria-label="Smallere">−</button><button type="button" data-a="bred" aria-label="Bredere">+</button><button type="button" class="slet" data-a="slet">Slet</button><button type="button" class="ok" data-a="ok" aria-label="Færdig">✓</button>`;
      for (const [a, d] of [["smal", -100], ["bred", 100]]) bar.querySelector(`[data-a="${a}"]`).onclick = () => { const r = saetAabning(ctx.get(), { aabning: [S.selOp.i, S.selOp.j] }, { width: op.width + d }, ""); if (r.fejl) return ctx.toast("⚠️ " + r.fejl); ctx.set(r.m); paint(); };
      bar.querySelector('[data-a="slet"]').onclick = () => { const r = D.sletAabning(ctx.get(), S.selOp.i, S.selOp.j); S.selOp = null; if (r.m) { ctx.set(r.m); ctx.toast(r.tekst); } paint(); };
      bar.querySelector('[data-a="ok"]').onclick = () => { S.selOp = null; paint(); }; return; }
    const t = ctx.kind === "3d" && S.sel3d ? (ctx.get().items || []).find((x) => x.id === S.sel3d) : null; bar.hidden = !t;
    if (t) { const id = t.id; SMART ||= import("./indret-smart-ui.js"); SMART.then((Q) => { if (S.sel3d !== id || !box.isConnected) return; box.querySelectorAll(".sm-fri").forEach((e) => e.remove()); const el = Q.raekke(ctx, id, { fri: true, efter: () => paint() }); if (el) box.appendChild(el); }).catch((e) => console.warn("forslag", e)); }
    if (t) { bar.innerHTML = `<span>${esc(t.navn || CATALOG[t.type]?.navn || t.type)}</span><button type="button" data-a="drej">Drej</button><button type="button" data-a="kopi">Kopi</button><button type="button" class="slet" data-a="slet">Slet</button><button type="button" class="ok" data-a="ok" aria-label="Færdig">✓</button>`;
      bar.querySelector('[data-a="drej"]').onclick = () => { const r = Y.drej90(ctx.get(), t.id); if (r.m) ctx.set(r.m); };
      bar.querySelector('[data-a="kopi"]').onclick = () => { const r = Y.kopier(ctx.get(), t.id); if (r.fejl) return ctx.toast("⚠️ " + r.fejl); S.sel3d = r.id; ctx.set(r.m); ctx.toast("✓ " + r.tekst); paint(); };
      bar.querySelector('[data-a="slet"]').onclick = () => { const r = D.slet(ctx.get(), t.id); S.sel3d = null; if (r.m) { ctx.set(r.m); ctx.toast("Slettet. Fortryd med ↶."); } paint(); };
      bar.querySelector('[data-a="ok"]').onclick = () => { S.sel3d = null; paint(); }; } };
  // Greb og skrivbare mål på det valgte
  const greb = ctx.proev && ctx.surface ? mountGreb(box, { surface: ctx.surface, get: ctx.get, skaerm: ctx.skaerm, pointAt: ctx.pointAt, proev: ctx.proev, laeg: ctx.laeg, toast: ctx.toast, hud: (f, t) => hud(f, ctx.skaerm, t) }) : null;
  const root = { paint, box, ctx, greb, aabn: () => { if (S.armed) disarm(); open(true); }, off: () => { ac.abort(); greb?.off(); for (const e of [btn, menu, hint, bar, fortryd]) e?.remove(); box.querySelectorAll(".sm-fri").forEach((e) => e.remove()); if (S.roots.get(ctx.kind) === root) S.roots.delete(ctx.kind); } }; S.roots.set(ctx.kind, root); paint();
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
  const itemAt = (cx, cy) => { if (!aim(cx, cy)) return null; const h = ray.intersectObjects(v.itemObjs.filter((o) => o.visible && o.userData.itemId && !o.userData.laast), true)[0]; if (!h) return null;
    const foran = ray.intersectObjects((v.wallObjs || []).filter((o) => o.isMesh && o.visible && (o.material?.opacity ?? 1) > 0.5), false)[0]; if (foran && foran.distance < h.distance - 60) return null;   // en væg står foran
    let o = h.object; while (o && !o.userData.itemId) o = o.parent; return o || null; };
  // Uden tag ser man, hvor tingene lander
  const tagAf = () => { try { document.querySelector('.v3d-laymenu [data-v="roof"][aria-pressed="true"]')?.click(); } catch {} };
  const skaerm = (x, y, h = 0) => { const p = new THREE.Vector3(x, h, -y).project(cam), r = cv.getBoundingClientRect(); return [r.left + ((p.x + 1) / 2) * r.width, r.top + ((1 - p.y) / 2) * r.height]; };
  // Den valgte dør, det valgte vindue eller den valgte væg lyser op – og kassen følger med, mens den trækkes
  let mark = null; const H = () => ctx.get().wallHeight || 2600;
  const skjul = () => { if (mark?.visible) { mark.visible = false; v.render(); } };
  const kasse = (w, l, h, z, p, ekstra) => { const L = Math.hypot(w.x2 - w.x1, w.y2 - w.y1) || 1, ux = (w.x2 - w.x1) / L, uy = (w.y2 - w.y1) / L;
    if (!mark) { mark = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: 0x40e0ff, transparent: true, opacity: 0.42, depthTest: false })); mark.renderOrder = 30; mark.userData.deco = true; v.scene.add(mark); }
    mark.scale.set(l, h, (w.thickness || (w.type === "int" ? 108 : 300)) + ekstra); mark.position.set(w.x1 + ux * p, z + h / 2, -(w.y1 + uy * p)); mark.rotation.y = Math.atan2(uy, ux); mark.visible = true; v.render(); };
  const visOp = (w, o) => kasse(w, o.width + 80, (o.height || 2100) + 80, (o.sill || 0) - 40, o.pos, 140), visV = (w) => { const L = Math.hypot(w.x2 - w.x1, w.y2 - w.y1); kasse(w, L, H() + 20, 0, L / 2, 30); };
  const valgt = () => { if (!laast) root?.greb?.tegn(S.sel3d ? { item: S.sel3d } : S.selOp ? { open: S.selOp } : S.selV != null ? { wall: S.selV } : S.selRum ? { rum: S.selRum } : null); const W = ctx.get().walls || []; if (S.selV != null && W[S.selV]) return visV(W[S.selV]); const w = S.selOp && W[S.selOp.i], o = w?.openings?.[S.selOp.j]; if (o) visOp(w, o); else skjul(); };
  // Det møbel, der er på vej ind fra menuen, står i rummet i rigtig størrelse, før det slippes
  let gaest = null; const vaekGaest = () => { if (!gaest) return; v.scene.remove(gaest.o); gaest.o.traverse((x) => x.geometry?.dispose?.()); gaest = null; v.render(); };
  const vis = (f, type) => { if (!f) { vaekGaest(); return valgt(); } if (f.slags === "aabning") return visOp(f.w, f.o); if (f.slags === "vaeg") return visV(f.w);
    if (gaest?.type !== type) { vaekGaest(); const o = v.lavMoebel({ type, w: f.w, d: f.d, id: "gaest" }); v.scene.add(o); gaest = { type, o }; } gaest.o.position.set(f.x, 8, -f.y); gaest.o.rotation.y = (f.rot * Math.PI) / 180; v.render(); };
  const proev = (m, f) => { if (m && f?.slags === "aabning") return visOp(f.w, f.o); v.proev(m || ctx.get()); if (!m) valgt(); };
  const laeg = (m, tekst, r) => { if (S.selV != null && r?.i != null) S.selV = r.i; ctx.set(m); if (tekst) ctx.toast("✓ " + tekst); root.paint(); };
  let laast = false, root = null; const laas = () => { laast = true; root?.greb?.tegn(null); };   // mens noget trækkes, viser kun hud-laget mål
  const valgtNoegle = () => (S.sel3d ? "i:" + S.sel3d : S.selOp ? `o${S.selOp.i}:${S.selOp.j}` : S.selV != null ? "w" + S.selV : "");
  /** Huset set udefra med tag på: er det taget eller en ydervæg, man trykker på? → { tag } | { i, pos } | null */
  const udefra = (cx, cy) => { if (!aim(cx, cy)) return null; const syn = (L) => ray.intersectObjects((L || []).filter((o) => o.visible), true).find((h) => h.object.visible)?.distance ?? Infinity, t = syn(v.tagObjs?.()), w = syn((v.wallObjs || []).filter((o) => o.isMesh)); if (t === Infinity && w === Infinity) return null; if (t < w) return { tag: true };
    const q = ray.ray.at(w, hit), n = D.naermesteVaeg(ctx.get(), [q.x, -q.z], { kun: "ext", max: 700 }); if (!n) return null; const i = n.i ?? ctx.get().walls.indexOf(n.w), W = ctx.get().walls[i]; if (!W) return null; const L = Math.hypot(W.x2 - W.x1, W.y2 - W.y1) || 1; return { i, pos: ((q.x - W.x1) * (W.x2 - W.x1) + (-q.z - W.y1) * (W.y2 - W.y1)) / L }; };
  const taget = () => document.querySelector('.v3d-laymenu [data-v="roof"]')?.getAttribute("aria-pressed") === "true";
  const noegleVed = (e) => { const o = itemAt(e.clientX, e.clientY); if (o) return "i:" + o.userData.itemId; if (!aim(e.clientX, e.clientY)) return ""; const tag = { tag: taget() }, a = D.aabningISigte(ctx.get(), ...sigte(), tag); if (a) return `o${a.i}:${a.j}`; const i = D.vaegISigte(ctx.get(), ...sigte(), tag); return i == null ? "" : "w" + i; };
  const flere = flere3d(v, { S, get: ctx.get, set: ctx.set, toast: ctx.toast, noegleVed, valgtNoegle, pointAt, laas: (on) => { if (on) { laas(); v.stop?.(); } else laast = false; }, optaget: () => v.busy() || laast, tag: tagAf, foelg: (...a) => foelg(...a), hud: (...a) => hud(...a), paint: () => root?.paint() });
  root = mountDrop(v.box, { flere, valgtNoegle, proev, laeg, kind: "3d", get: ctx.get, set: ctx.set, toast: ctx.toast, undo: ctx.undo, canUndo: ctx.canUndo, pointAt, skaerm, vis, surface: cv, before: tagAf, aabnet: () => { tagAf(); v.sePaaGulvet?.(); }, placed: (id) => { S.sel3d = id; S.selOp = S.selV = S.selRum = null; root?.paint(); }, mark: valgt });
  // Til afprøvning: hvor på skærmen ligger et punkt i tegningen (x, y, højde)?
  v.box.__cd = { skaerm };
  const sigte = () => [[ray.ray.origin.x, -ray.ray.origin.z, ray.ray.origin.y], [ray.ray.direction.x, -ray.ray.direction.z, ray.ray.direction.y]];
  /** Følg fingeren, til den slippes. flyt(x, y) højst én gang pr. billede; slut(x, y, afbrudt). */
  const foelg = (e, flyt, slut) => { const g = pr(flyt); const mv = (ev) => { if (ev.pointerId !== e.pointerId) return; ev.preventDefault(); g(ev.clientX, ev.clientY); }, op = (ev) => { if (ev.pointerId !== e.pointerId) return; removeEventListener("pointermove", mv, true); removeEventListener("pointerup", op); removeEventListener("pointercancel", op); removeEventListener("pointerdown", to, true); g.stop(); hud(null); slut(ev.clientX, ev.clientY, ev.type === "pointercancel"); };
    // En finger mere: slip det grebne uden at flytte det, og lad to fingre zoome
    const to = (ev) => { if (ev.pointerId === e.pointerId || ev.pointerType !== "touch" || ev.target !== cv) return; op({ pointerId: e.pointerId, clientX: 0, clientY: 0, type: "pointercancel" }); ev.stopImmediatePropagation(); setTimeout(() => v.overtag?.(), 0); }; addEventListener("pointerdown", to, true);
    addEventListener("pointermove", mv, { passive: false, capture: true }); addEventListener("pointerup", op); addEventListener("pointercancel", op); };   // capture: før spærringen herunder
  // Mens noget trækkes, må kameraet ikke dreje med
  cv.addEventListener("pointermove", (e) => { if (laast) e.stopImmediatePropagation(); }, { ...sig, capture: true });
  const vaelg = (d) => { S.sel3d = S.selOp = S.selV = S.selRum = null; S.selTag = false; Object.assign(S, d); root.paint(); };
  const traekAabning = (e, a) => { laas(); const navn = a.o.type === "door" ? "Dør" : "Vindue"; let sidst = null, roert = false; vaelg({ selOp: { i: a.i, j: a.j } });
    foelg(e, (x, y) => { if (!roert && Math.hypot(x - e.clientX, y - e.clientY) < 5) return; roert = true; if (!aim(x, y)) return; const p = D.punktPaaVaeg(ctx.get(), a.i, ...sigte()); if (!p) return; const f = D.forhaandsvisAabning(ctx.get(), a.i, a.j, p); if (!f.fejl) { sidst = p; visOp(f.w, f.o); } hud(f, skaerm, { x, y, t: kortTekst(navn, f), nej: !!f.fejl }); },
      (x, y, afbrudt) => { laast = false; if (afbrudt || !sidst) return root.paint(); const r = D.flytAabning(ctx.get(), a.i, a.j, sidst); if (r.fejl) { ctx.toast("⚠️ " + r.fejl); return root.paint(); } S.selOp = null; ctx.set(r.m); ctx.toast("✓ " + r.tekst); }); };
  const traekVaeg = (e, i) => { laas(); const p0 = pointAt(e.clientX, e.clientY), w = ctx.get().walls[i], lod = Math.abs(w.x1 - w.x2) <= 5; let sidst = null, rum = [], t0 = 0, roert = false; vaelg({ selV: i }); if (!p0) { laast = false; return; }
    foelg(e, (x, y) => { if (!roert && Math.hypot(x - e.clientX, y - e.clientY) < 5) return; roert = true; const p = pointAt(x, y); if (!p) return; const til = [w.x1 + (lod ? p[0] - p0[0] : 0), w.y1 + (lod ? 0 : p[1] - p0[1])], nu = performance.now(), tung = nu - t0 > 140, r = D.flytVaeg(ctx.get(), i, til, { rum: tung }); if (r.fejl) return hud(null, null, { x, y, t: kortTekst("Væg", r), nej: true });
        if (tung) { rum = r.rum; t0 = performance.now(); } sidst = til; visV(r.m.walls[r.i ?? i]); if (r.moebler) v.proev(r.m);
        hud(Y.vaegVisning(r.m, r.i ?? i), skaerm, { x, y, t: rum.length ? rum.slice(0, 2).map((q) => `${q.navn} ${m2(q.efter)}`).join(" · ") : r.d ? `${r.d > 0 ? "+" : "−"}${cm(Math.abs(r.d))}` : "Væg" }); },
      (x, y, afbrudt) => { laast = false; if (afbrudt || !sidst) { v.proev(ctx.get()); return root.paint(); } const r = D.flytVaeg(ctx.get(), i, sidst); if (r.fejl) { ctx.toast("⚠️ " + r.fejl); return root.paint(); } if (!r.d) return root.paint(); S.selV = r.i; ctx.set(r.m); ctx.toast(`✓ ${r.tekst}${r.rum.length ? " " + r.rum.slice(0, 2).map((q) => `${q.navn}: ${m2(q.foer)} → ${m2(q.efter)}`).join(" · ") : ""}`); }); };
  const fingre = new Set(); for (const [n, f] of [["pointerdown", (e) => fingre.add(e.pointerId)], ["pointerup", (e) => fingre.delete(e.pointerId)], ["pointercancel", (e) => fingre.delete(e.pointerId)]]) addEventListener(n, f, { ...sig, capture: true }); const alleFingre = () => fingre.size;
  /** Hold 260 ms: start(e). Kort tryk: tryk(). Et strøg gør ingen af delene. */
  const holdFoerst = (e, start, tryk) => { const x0 = e.clientX, y0 = e.clientY; let xy = e, bil = 0; const mv = (ev) => { if (ev.pointerId !== e.pointerId) return; xy = ev; if (Math.hypot(ev.clientX - x0, ev.clientY - y0) > 8) slip(); }, op = (ev) => { if (ev.pointerId !== e.pointerId) return; slip(); if (ev.type === "pointerup") tryk(); }, slip = () => { cancelAnimationFrame(bil); removeEventListener("pointermove", mv); removeEventListener("pointerup", op); removeEventListener("pointercancel", op); };
      addEventListener("pointermove", mv); addEventListener("pointerup", op); addEventListener("pointercancel", op);
      // Tiden tælles i tegnede billeder, højst 65 ms for hvert. Hakker telefonen, ligger et strøg i kø imens, og så må uret ikke løbe fra det
      let holdt = 0, sidst = performance.now(); const tik = () => { const nu = performance.now(); holdt += Math.min(65, nu - sidst); sidst = nu; if (holdt < 260) { bil = requestAnimationFrame(tik); return; } slip(); if (alleFingre() > 1) return; v.stop?.(); try { navigator.vibrate?.(12); } catch {} start(xy); }; bil = requestAnimationFrame(tik); };
  // Træk i et møbel, en dør, et vindue eller en indervæg. Et tryk vælger (Drej / Slet).
  cv.addEventListener("pointerdown", (e) => {
    if (e.omgTing || v.dobbelt?.(e) || S.armed || S.flere || v.busy() || laast || e.button > 0 || !e.isPrimary || !aim(e.clientX, e.clientY)) return; const o = itemAt(e.clientX, e.clientY);
    if (!o) { const tag = { tag: document.querySelector('.v3d-laymenu [data-v="roof"]')?.getAttribute("aria-pressed") === "true" }; aim(e.clientX, e.clientY); const a = D.aabningISigte(ctx.get(), ...sigte(), tag), i = a ? null : D.vaegISigte(ctx.get(), ...sigte(), tag); if (!a && i == null) { // et tryk på gulvet i et rum viser rummets mål
        if (tag.tag) { const u = udefra(e.clientX, e.clientY); if (!u) return; const op = (ev) => { if (ev.pointerId !== e.pointerId) return; removeEventListener("pointerup", op); removeEventListener("pointercancel", op); if (ev.type !== "pointerup" || Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) > 8 || v.busy() || ctx.optaget3d?.()) return; S.selVp = u.pos ?? null; vaelg(u.tag ? { selTag: true } : { selV: u.i }); }; addEventListener("pointerup", op); addEventListener("pointercancel", op); return; }
        const p = pointAt(e.clientX, e.clientY); if (!p) return; const op = (ev) => { if (ev.pointerId !== e.pointerId) return; removeEventListener("pointerup", op); removeEventListener("pointercancel", op); if (ev.type !== "pointerup" || Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) > 8) return; const r = Y.rumVed(ctx.get(), p); if (r || S.sel3d || S.selOp || S.selV != null || S.selRum) vaelg(r ? { selRum: p } : {}); }; addEventListener("pointerup", op); addEventListener("pointercancel", op); return; }
      const er = !a && ctx.get().walls[i].type !== "int" ? false : a ? S.selOp?.i === a.i && S.selOp?.j === a.j : S.selV === i, start = (ev) => (a ? traekAabning(ev, a) : traekVaeg(ev, i));
      if (er || (a && e.pointerType === "mouse")) { e.stopImmediatePropagation(); e.preventDefault(); return start(e); }
      // Ellers: hold et øjeblik, så griber man fat. Et strøg drejer stadig huset, og et kort tryk vælger.
      return holdFoerst(e, start, () => vaelg(a ? { selOp: { i: a.i, j: a.j } } : { selV: i })); }
    const id = o.userData.itemId;
    // Med en finger drejer et strøg altid kameraet, også når det starter på et møbel. Hold et øjeblik, eller tryk først på møblet, så kan det trækkes
    if (e.pointerType === "touch" && S.sel3d !== id) return holdFoerst(e, (ev) => traekMoebel(ev, o), () => vaelg({ sel3d: id }));
    e.stopImmediatePropagation(); e.preventDefault(); traekMoebel(e, o);
  }, { ...sig, capture: true });
  const traekMoebel = (e, o) => {
    const p0 = pointAt(e.clientX, e.clientY); if (!p0) return; const id = o.userData.itemId, t = (ctx.get().items || []).find((q) => q.id === id); if (!t) return; const off = [t.x - p0[0], t.y - p0[1]], navn = D.navnAf(t.type); let sidst = null; laas();
    foelg(e, (x, y) => { if (!sidst && Math.hypot(x - e.clientX, y - e.clientY) < 6) return; const p = pointAt(x, y); if (!p) return; const f = D.forhaandsvis(ctx.get(), t.type, [p[0] + off[0], p[1] + off[1]], { id }); if (f.fejl) return; sidst = [p[0] + off[0], p[1] + off[1]]; o.position.set(f.x, o.position.y, -f.y); o.rotation.y = (f.rot * Math.PI) / 180; v.render(); hud(f, skaerm, { x, y, t: kortTekst(navn, f) }); },
      (x, y, afbrudt) => { laast = false; if (!sidst) { if (!afbrudt) vaelg({ sel3d: id }); return; } const tilbage = () => { o.position.set(t.x, o.position.y, -t.y); o.rotation.y = ((t.rot || 0) * Math.PI) / 180; v.render(); }; if (afbrudt) return tilbage();
        const r = D.flyt(ctx.get(), id, sidst); if (r.fejl) { tilbage(); return ctx.toast("⚠️ " + r.fejl); } if (/rykket/.test(r.tekst)) ctx.toast(r.tekst); S.selOp = S.selV = S.selRum = null; S.sel3d = id; ctx.set(r.m); root.paint(); });
  };
  v.signal.addEventListener("abort", () => { hud(null); root?.off(); });
  return { pointAt, itemAt, laast: () => laast, optaget: () => !!(S.armed || S.flere), paint: () => root?.paint(), fulgt: () => { if (!laast) root?.greb?.tegn(); } };
}
/** Til afprøvning: hvor på skærmen ligger et punkt i tegningen? */
export const tilSkaerm = (kind, x, y) => S.roots.get(kind)?.ctx.skaerm(x, y);
