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

/** Åbner kortsiden som en hel side ovenpå forsiden. Tilbage-knap og telefonens tilbage-greb lukker den.
 *  o: { key, title, cw, iconName, bodyHTML, related:[{type,title,desc}], onMount(el), onEdit, onRefresh, onRemove, onAsk, onAdd(type), onSize(size), size, sizes:[[v,label]], onClose } */
export function openCardPage(o) {
  $("#cardPage")?.remove();
  const page = cardTarget(o.key, o.cw);
  const el = document.createElement("div");
  el.id = "cardPage"; el.className = "card-page"; el.setAttribute("role", "dialog"); el.setAttribute("aria-label", o.title);
  const facts = cardFacts(o.cw, o.at);
  el.innerHTML = `<header class="cp-top">
      <button type="button" class="cp-back" data-cp="close" aria-label="Tilbage til forsiden"><span aria-hidden="true">←</span><span>Forsiden</span></button>
      <span class="cp-title-sm">${esc(o.title)}</span>
      ${o.onRefresh ? `<button type="button" class="x" data-cp="refresh" aria-label="Opdatér" title="Opdatér">↻</button>` : ""}</header>
    <div class="cp-scroll">
      <section class="cp-hero"><span class="wl-ic cp-ic">${icon(o.iconName || o.key)}</span>
        <div><h1>${esc(o.title)}</h1><p class="muted">${esc(facts[0][1])}${o.cw ? " · dit kort" : ""}</p></div></section>
      <section class="cp-body card"><div class="dash-body" id="cpBody">${o.bodyHTML || ""}</div></section>
      <section class="cp-actions">
        ${page ? `<button type="button" class="btn" data-cp="page">Åbn ${esc(pageName(page))} →</button>` : ""}
        ${o.onEdit ? `<button type="button" class="btn sub" data-cp="edit">${icon("edit")} Redigér</button>` : ""}
        ${o.onAsk ? `<button type="button" class="btn sub" data-cp="ask">✨ Spørg Jarvis om det</button>` : ""}
        <button type="button" class="btn ghost danger" data-cp="remove">${o.cw ? "Slet kortet" : "Fjern fra forsiden"}</button></section>
      ${o.sizes?.length ? `<section class="cp-sec"><h3 class="wl-preview-label">Størrelse på forsiden</h3><div class="segment">${o.sizes.map(([v, l]) => `<button type="button" data-size="${v}" class="${v === o.size ? "on" : ""}">${esc(l)}</button>`).join("")}</div></section>` : ""}
      <section class="cp-sec"><h3 class="wl-preview-label">Om kortet</h3><dl class="cp-facts">${facts.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join("")}</dl></section>
      ${o.related?.length ? `<section class="cp-sec"><h3 class="wl-preview-label">Lignende kort · ét tryk lægger det på</h3><div class="cp-related">${o.related.map((r) => `<button type="button" class="wl-sugg-item" data-add="${esc(r.type)}"><span class="wl-ic">${icon(r.type)}</span><b>${esc(r.title)}</b><span>${esc(r.desc)}</span><i>+</i></button>`).join("")}</div></section>` : ""}
    </div>`;
  document.body.appendChild(el);
  document.body.classList.add("cp-open");
  let closed = false;
  const close = (fromPop) => {
    if (closed) return; closed = true;
    removeEventListener("popstate", onPop); removeEventListener("keydown", onKey);
    el.classList.add("cp-out"); document.body.classList.remove("cp-open");
    setTimeout(() => el.remove(), 180);
    if (!fromPop && history.state?.cardPage) history.back();
    o.onClose?.();
  };
  const onPop = () => close(true);
  const onKey = (e) => { if (e.key === "Escape") close(); };
  try { history.pushState({ ...(history.state || {}), cardPage: o.key }, ""); } catch {}
  addEventListener("popstate", onPop); addEventListener("keydown", onKey);
  const act = { close: () => close(), refresh: () => o.onRefresh?.(el.querySelector("#cpBody")), edit: () => { close(); o.onEdit(); },
    ask: () => { close(); o.onAsk(); }, remove: () => { close(); o.onRemove(); }, page: () => { close(); setTimeout(() => o.go(page), 30); } };
  el.querySelectorAll("[data-cp]").forEach((b) => (b.onclick = () => act[b.dataset.cp]?.()));
  el.querySelectorAll("[data-size]").forEach((b) => (b.onclick = () => { o.onSize?.(+b.dataset.size); el.querySelectorAll("[data-size]").forEach((x) => x.classList.toggle("on", x === b)); }));
  el.querySelectorAll("[data-add]").forEach((b) => (b.onclick = () => { close(); o.onAdd?.(b.dataset.add); }));
  o.onMount?.(el.querySelector("#cpBody"), el);
  if (matchMedia("(hover: hover) and (pointer: fine)").matches) requestAnimationFrame(() => el.querySelector(".cp-back")?.focus({ preventScroll: true }));
  return { el, close };
}
