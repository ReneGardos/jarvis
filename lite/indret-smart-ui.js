// Det levende i indretningen: "Byt" og "Passer til" ved den ting, man har fat i (Plan og 3D), og smagen, Jarvis husker. Regnearbejdet ligger i indret-smart.js.
import { state, save } from "./core.js";
import { byt, dinSmag, goerBedre, laer, passerTil, rumTjek, tilfoej } from "./indret-smart.js";
import { bedstePlads, rumVedTing } from "./indret-levende.js";

const esc = (t) => String(t ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const CSS = `.sm-r { display: flex; gap: 6px; overflow-x: auto; scrollbar-width: none; max-width: 100%; } .sm-r::-webkit-scrollbar { display: none; }
.sm-r button { flex: 0 0 auto; min-height: 44px; min-width: 44px; padding: 0 13px; border-radius: 999px; border: 1px solid rgba(64, 224, 255, .55); background: rgba(13, 22, 32, .95); color: #e9eef5; font: 600 13px Inter, system-ui, sans-serif; cursor: pointer; white-space: nowrap; animation: sm-ind .22s ease-out both; } .sm-r button:nth-child(3) { animation-delay: .04s; } .sm-r button:nth-child(4) { animation-delay: .08s; } .sm-r button:nth-child(5) { animation-delay: .12s; } .sm-r button:nth-child(6) { animation-delay: .16s; }
.sm-r .sm-kar { border-color: #3ecf8e; line-height: 1.15; } .sm-r .sm-kar.mid { border-color: #ffb547; } .sm-r .sm-kar.lav { border-color: #ff6b6b; } .sm-r .sm-kar small { display: block; font: 500 11px Inter, system-ui, sans-serif; opacity: .85; max-width: 190px; overflow: hidden; text-overflow: ellipsis; }
.sm-r .sm-byt { background: #40e0ff; border-color: #40e0ff; color: #04121a; } .sm-fri { position: absolute; left: 50%; bottom: 146px; transform: translateX(-50%); z-index: 13; padding: 0 10px; box-sizing: border-box; } .pe-panel .sm-r { margin: 8px 0 4px; } .ws .pe-props.smal .pe-panel > .sm-r:not(.pe-x) { display: flex !important; margin: 6px 0 0; } .ws .pe-props.smal .pe-panel > .row ~ .row { display: none; }
@keyframes sm-ind { from { opacity: 0; transform: translateY(8px) scale(.94); } } @media (prefers-reduced-motion: reduce) { .sm-r button { animation: none; } }`; let ind = false;
const sidsteKar = new Map();   // rummets karakter, sidst den blev vist: giver ▲ og ▼
let sidst = { m: null, id: null, L: [] };
const forslag = (m, id) => { if (sidst.m === m && sidst.id === id) return sidst.L; let L = []; try { L = passerTil(m, id); } catch (e) { console.warn("forslag", e); } sidst = { m, id, L }; return L; };
/** Rækken med "Byt" og forslag til tingen id. ctx: { get, set(m), toast }. efter(id) kaldes, når noget er ændret. Returnerer elementet eller null. */
export function raekke(ctx, id, { fri = false, efter = null } = {}) {
  const m = ctx.get(), t = (m.items || []).find((x) => x.id === id); if (!t || t.type === "trappe") return null; if (!ind) { ind = true; const s = document.createElement("style"); s.textContent = CSS; document.head.appendChild(s); }
  const L = forslag(m, id), el = document.createElement("div"); el.className = "sm-r" + (fri ? " sm-fri" : ""); el.setAttribute("role", "group"); el.setAttribute("aria-label", "Forslag fra Jarvis");
  const rn = rumVedTing(m, id), kar = rn && rumTjek(m, rn), foer = sidsteKar.get(rn), nu0 = kar?.score; if (nu0 != null) sidsteKar.set(rn, nu0);
  const pil = nu0 != null && foer != null && foer !== nu0 ? (nu0 > foer ? ` ▲${nu0 - foer}` : ` ▼${foer - nu0}`) : "", galt = kar?.problemer?.[0] || "";
  el.innerHTML = `${nu0 != null ? `<button type="button" class="sm-kar ${nu0 >= 85 ? "god" : nu0 >= 65 ? "mid" : "lav"}" data-sk="${esc(rn)}" aria-label="${esc(rn)}: ${nu0} af 100. ${esc(galt)} Tryk for at gøre rummet bedre">${esc(rn)} ${nu0}${pil}${galt ? `<small>${esc(galt)}</small>` : ""}</button>` : ""}<button type="button" class="sm-byt" data-sb="1">⟲ Byt</button><button type="button" data-sp="1">⌖ Bedste plads</button>${L.map((x) => `<button type="button" data-sf="${x.id}" data-rum="${esc(x.rum)}">＋ ${esc(x.navn)}</button>`).join("")}`;
  el.onclick = (e) => { const b = e.target.closest("button"); if (!b) return; e.stopPropagation(); const nu = ctx.get(); if (b.dataset.sk || b.dataset.sp) { const q = b.dataset.sk ? goerBedre(nu, b.dataset.sk) : bedstePlads(nu, id); if (q.fejl) return ctx.toast("⚠️ " + q.fejl); if (q.m !== nu) ctx.set(q.m); ctx.toast((q.m !== nu ? "✓ " : "") + q.tekst); if (q.m !== nu) efter?.(id); return; }
    const r = b.dataset.sb ? byt(nu, id, 1) : tilfoej(nu, b.dataset.rum, b.dataset.sf); if (r.fejl) return ctx.toast("⚠️ " + r.fejl); ctx.set(r.m); ctx.toast(b.dataset.sb ? `Byttet til ${r.navn}` : `✓ ${r.navn} sat ind. Fortryd med ↶.`); efter?.(id); };
  el.onpointerdown = (e) => e.stopPropagation(); return el; }

// ---------------- Smagen ----------------
export const smag = () => state.settings.cadSmag || null;
export function husk(slags, k, v = 1) { try { state.settings.cadSmag = laer(state.settings.cadSmag, slags, k, v); save("settings"); } catch (e) { console.warn("smag", e); } }
export function glem() { delete state.settings.cadSmag; save("settings"); }
export const smagStil = (n = 6) => dinSmag(smag(), n);
