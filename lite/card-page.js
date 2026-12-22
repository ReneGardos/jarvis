// Kortsiden: tryk på et kort på forsiden → kortets egen side, eller en side Jarvis laver til kortet, hvis det ikke har en.
import { $, esc } from "./core.js";
import { icon } from "./dash-pro.js";
import { CATS, LIB } from "./widget-lib.js";

/** Faste kort og korttyper, der allerede har en rigtig side i appen. */
const PAGE_OF = {
  kpis: "firma", today: "tasks", inbox: "mail", money: "firma", invoices: "firma", agents: "agents", runs: "agents", business: "firma", chats: "chat", server: "agents",
  "lib:mail": "mail", "lib:revenue": "firma", "lib:topcustomers": "firma", "lib:week": "firma", "lib:taskstrend": "tasks", "lib:agentrate": "agents",
  "lib:pages": "pages", "lib:code": "code", "lib:devices": "computer", "kind:tasks": "tasks",
};
/** Hvor et tryk på kortet fører hen: navnet på en side, eller null = Jarvis laver en kortside. Ren funktion. */
export function cardTarget(key, cw) {
  if (!cw) return PAGE_OF[key] || null;
  return PAGE_OF[cw.kind === "lib" ? `lib:${cw.type}` : `kind:${cw.kind}`] || null;
}
const PAGE_NAME = { tasks: "Opgaver", mail: "Mail", firma: "Firma", agents: "Agenter", chat: "Chat", pages: "Sider", code: "Kode", computer: "Computer" };
export const pageName = (p) => PAGE_NAME[p] || p;

const KIND_NAME = { note: "Note", checklist: "Tjekliste", links: "Genveje", stat: "Tal", tasks: "Opgaver" };
/** Linjer om kortet til kortsiden (type, kilde, indstillinger). Ren funktion. */
export function cardFacts(cw, at, now = Date.now()) {
  if (!cw) return [["Type", "Fast kort"]];
  const out = [];
  if (cw.kind === "lib") {
    const s = LIB[cw.type];
    out.push(["Type", s?.title || cw.type]);
    if (s?.cat) out.push(["Kategori", CATS[s.cat] || s.cat]);
    for (const f of s?.fields || []) {
      const v = cw.cfg?.[f.k];
      const txt = v == null ? "" : Array.isArray(v) ? v.join(", ") : typeof v === "object" ? (v.name || v.label || "") : (f.labels?.[v] || String(v));
      if (txt) out.push([f.label || f.k, txt]);
    }
    out.push(["Data", s?.local ? "Fra Jarvis på denne enhed" : "Hentes fra nettet"]);
  } else out.push(["Type", KIND_NAME[cw.kind] || cw.kind]);
  if (at) { const m = Math.round((now - at) / 60000); out.push(["Opdateret", m < 1 ? "lige nu" : m < 60 ? `for ${m} min. siden` : `for ${Math.round(m / 60)} t. siden`]); }
  return out;
}

/** "opdateret lige nu" / "opdateret for 5 min. siden". Ren funktion. */
export function agoText(at, now = Date.now()) {
  if (!at) return "";
  const m = Math.round((now - at) / 60000);
  return m < 1 ? "opdateret lige nu" : m < 60 ? `opdateret for ${m} min. siden` : m < 1440 ? `opdateret for ${Math.round(m / 60)} t. siden` : `opdateret for ${Math.round(m / 1440)} d. siden`;
}

/** Åbner kortsiden som en hel side ovenpå forsiden. Tilbage-knap og telefonens tilbage-greb lukker den.
 *  o: { key, title, cw, iconName, bodyHTML, at, detail(el, onMeta) → { refresh, stop }, related:[{type,title,desc}], onMount(el), onEdit, onRefresh, onRemove, onAsk, onAdd(type), onSize(size), size, sizes:[[v,label]], onClose } */
export function openCardPage(o) {
  $("#cardPage")?.remove();
  const page = cardTarget(o.key, o.cw);
  const el = document.createElement("div");
  el.id = "cardPage"; el.className = `card-page${o.detail ? " has-detail" : ""}`; el.setAttribute("role", "dialog"); el.setAttribute("aria-modal", "true"); el.tabIndex = -1; el.setAttribute("aria-label", o.title);
  const canRefresh = o.onRefresh || o.detail;
  const back = `<svg viewBox="0 0 24 24" class="ic" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7"/></svg>`;
  el.innerHTML = `<header class="cp-top">
      <button type="button" class="cp-back" data-cp="close" aria-label="Tilbage til forsiden">${back}<span>Forsiden</span></button>
      <span class="cp-title-sm" aria-hidden="true">${esc(o.title)}</span>
      ${canRefresh ? `<button type="button" class="cp-round" data-cp="refresh" aria-label="Opdatér" title="Opdatér"><svg viewBox="0 0 24 24" class="ic" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 11a8 8 0 1 0-2.3 6.3M20 5v6h-6"/></svg></button>` : ""}
      <button type="button" class="cp-round" data-cp="menu" aria-label="Flere muligheder" aria-haspopup="menu" aria-expanded="false"><svg viewBox="0 0 24 24" class="ic" aria-hidden="true" fill="currentColor"><circle cx="5" cy="12" r="1.9"/><circle cx="12" cy="12" r="1.9"/><circle cx="19" cy="12" r="1.9"/></svg></button></header>
    <div class="cp-menu" role="menu" hidden>
      ${o.onEdit ? `<button type="button" role="menuitem" data-cp="edit">${o.cw?.kind === "lib" ? "Redigér kortet" : "Omdøb kortet"}</button>` : ""}
      ${o.sizes?.length ? `<div class="cp-msize"><span>Bredde på forsiden</span><div class="segment">${o.sizes.map(([v, l]) => `<button type="button" data-size="${v}" class="${v === o.size ? "on" : ""}">${esc(l)}</button>`).join("")}</div></div>` : ""}
      <button type="button" role="menuitem" class="danger" data-cp="remove">${o.cw ? "Slet kortet" : "Fjern fra forsiden"}</button></div>
    <div class="cp-scroll">
      <div class="cp-hd"><h1>${esc(o.title)}</h1><p id="cpMeta">${esc(agoText(o.at).replace(/^./, (c) => c.toUpperCase()))}</p></div>
      <div class="cp-main ${o.detail ? "wd" : "dash-body"}" id="cpBody">${o.detail ? "" : o.bodyHTML || ""}</div>
      <div class="cp-actions">
        ${page ? `<button type="button" class="btn" data-cp="page">Åbn ${esc(pageName(page))}</button>` : ""}
        ${o.onAsk ? `<button type="button" class="btn sub" data-cp="ask">${icon("chat")} Spørg Jarvis om det</button>` : ""}
        ${o.onEdit && o.cw?.kind === "lib" ? `<button type="button" class="btn sub" data-cp="edit">${icon("edit")} Redigér</button>` : ""}</div>
      ${o.related?.length ? `<section class="cp-more-cards"><h2>Læg også på forsiden</h2><div>${o.related.map((r) => `<button type="button" data-add="${esc(r.type)}" title="${esc(r.desc)}"><span class="wl-ic">${icon(r.type)}</span><b>${esc(r.title)}</b><i aria-hidden="true">+</i></button>`).join("")}</div></section>` : ""}
    </div>`;
  document.body.appendChild(el);
  document.body.classList.add("cardpage-open");
  const main = el.querySelector("#cpBody"), meta = el.querySelector("#cpMeta"), menu = el.querySelector(".cp-menu"), mb = el.querySelector('[data-cp="menu"]');
  let src = "", at = o.at || null, closed = false;
  const showMeta = () => { const t = agoText(at); meta.textContent = [src, src ? t : t.replace(/^./, (c) => c.toUpperCase())].filter(Boolean).join(" · "); };
  const metaTimer = setInterval(showMeta, 30000);
  const ctl = o.detail ? o.detail(main, (s, t) => { src = s; at = t; showMeta(); }) : null;
  const toggleMenu = (on) => { menu.hidden = !on; mb.setAttribute("aria-expanded", on); };
  const close = (fromPop) => {
    if (closed) return; closed = true;
    clearInterval(metaTimer); ctl?.stop?.();
    removeEventListener("popstate", onPop); removeEventListener("keydown", onKey);
    el.classList.add("cp-out"); document.body.classList.remove("cardpage-open");
    setTimeout(() => el.remove(), 180);
    if (!fromPop && history.state?.cardPage) history.back();
    o.onClose?.();
  };
  const onPop = () => close(true);
  const onKey = (e) => { if (e.key === "Escape") (menu.hidden ? close() : toggleMenu(false)); };
  try { history.pushState({ ...(history.state || {}), cardPage: o.key }, ""); } catch {}
  addEventListener("popstate", onPop); addEventListener("keydown", onKey);
  el.addEventListener("click", (e) => { if (!menu.hidden && !e.target.closest(".cp-menu, [data-cp='menu']")) toggleMenu(false); });
  el.querySelector(".cp-scroll").addEventListener("scroll", (e) => el.classList.toggle("is-scrolled", e.target.scrollTop > 44), { passive: true });
  const act = { close: () => close(), menu: () => toggleMenu(menu.hidden), refresh: () => (ctl ? ctl.refresh() : o.onRefresh?.(main)), edit: () => { close(); o.onEdit(); },
    ask: () => { const t = main.innerText; close(); o.onAsk(t); }, remove: () => { close(); o.onRemove(); }, page: () => { close(); setTimeout(() => o.go(page), 30); } };
  el.querySelectorAll("[data-cp]").forEach((b) => (b.onclick = () => act[b.dataset.cp]?.()));
  el.querySelectorAll("[data-size]").forEach((b) => (b.onclick = () => { o.onSize?.(+b.dataset.size); el.querySelectorAll("[data-size]").forEach((x) => x.classList.toggle("on", x === b)); }));
  el.querySelectorAll("[data-add]").forEach((b) => (b.onclick = () => { close(); o.onAdd?.(b.dataset.add); }));
  if (!ctl) o.onMount?.(main, el);
  if (matchMedia("(hover: hover) and (pointer: fine)").matches) requestAnimationFrame(() => el.focus({ preventScroll: true }));
  return { el, close };
}
