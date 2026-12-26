// Værktøjsmenuen ("Mere") og bundlinjen: værktøjerne er samlet i familier (samling.js), som du selv kan flytte, skjule og gendanne, med
// egne genveje (side, link eller "spørg Jarvis …") og valg af knapper i bundlinjen. Standardmenuen læses fra index.html.
import { $, $$, esc, save, state, toast } from "./core.js";
import { forsideFor, maerke, passer, saml } from "./samling.js";

let DEFAULTS = null;            // [{cat, items:[{tool, html}]}] – læst én gang fra den oprindelige menu
let editing = false;

const L = () => (state.settings.menuLayout ||= { order: {}, hidden: [], catOrder: [], custom: [], dock: null });

/** Læs standardmenuen fra DOM'en (kategorier + knapper). */
export function readDefaults(sheet) {
  const out = [];
  let cur = null;
  for (const el of sheet.querySelectorAll(".sheet-cat, .sheet-grid")) {
    if (el.classList.contains("sheet-cat")) { cur = { cat: el.textContent.trim(), items: [] }; out.push(cur); }
    else if (cur) for (const b of el.querySelectorAll("button[data-tool]")) cur.items.push({ tool: b.dataset.tool, html: b.innerHTML });
  }
  return out;
}

/** Brugerens indretning lagt ovenpå standarden. Ren funktion.
 *  Nye værktøjer (kommer med opdateringer) lander i deres standardkategori; ukendte id'er ignoreres. */
export function applyLayout(defaults, layout = {}) {
  const hidden = new Set(layout.hidden || []);
  const byTool = new Map(); defaults.forEach((c) => c.items.forEach((i) => byTool.set(i.tool, { ...i, cat: c.cat })));
  for (const c of layout.custom || []) byTool.set(c.id, { tool: c.id, custom: c, cat: "Mine genveje" });
  const cats = [...new Set([...(layout.catOrder || []), ...defaults.map((c) => c.cat), ...((layout.custom || []).length ? ["Mine genveje"] : [])])];
  const placed = new Set(), result = [];
  for (const cat of cats) {
    const want = (layout.order || {})[cat];
    const base = want ? want.filter((t) => byTool.has(t)) : (defaults.find((c) => c.cat === cat)?.items.map((i) => i.tool) || []);
    const items = [];
    for (const t of base) if (!placed.has(t)) { placed.add(t); items.push(byTool.get(t)); }
    result.push({ cat, items });
  }
  // alt der ikke er placeret endnu (nye værktøjer/genveje) → standardkategori
  for (const [t, it] of byTool) if (!placed.has(t)) { placed.add(t); (result.find((c) => c.cat === it.cat) || result[result.length - 1]).items.push(it); }
  return result.map((c) => ({ cat: c.cat, items: c.items.filter((i) => !hidden.has(i.tool)) })).filter((c) => c.items.length || c.cat === "Mine genveje" && (layout.custom || []).length);
}

/** Webstudiet hed før "Kode" og kunne ligge skjult eller langt nede i en menu, brugeren selv har indrettet: sæt det øverst ÉN gang.
 *  Bagefter bestemmer brugeren igen selv. Ren funktion (muterer layout); returnerer true, hvis noget blev ændret. */
export function pinWebstudio(layout, cat = "Web og apps", tool = "code") {
  if (layout.webPinned) return false;
  layout.webPinned = true;
  layout.hidden = (layout.hidden || []).filter((t) => t !== tool);
  for (const k of Object.keys(layout.order || {})) layout.order[k] = layout.order[k].filter((t) => t !== tool);
  if (layout.order?.[cat]) layout.order[cat].unshift(tool);
  if (layout.catOrder?.length) layout.catOrder = [cat, ...layout.catOrder.filter((c) => c !== cat)];
  return true;
}

/** Teknik fik sin egen del i menuen. Har brugeren selv indrettet menuen, ligger den gamle knap gemt et andet sted: saml den ÉN gang i den nye del,
 *  lige under Web og apps. Bagefter bestemmer brugeren igen selv. Ren funktion (muterer layout). */
export function pinTeknik(layout, cat = "Teknik og reparation", tools = ["teknik", "teknikfejl", "teknikviden"]) {
  if (layout.teknikPinned) return false;
  layout.teknikPinned = true;
  layout.hidden = (layout.hidden || []).filter((t) => !tools.includes(t));
  for (const k of Object.keys(layout.order || {})) layout.order[k] = layout.order[k].filter((t) => !tools.includes(t));
  if (layout.order) delete layout.order[cat];
  if (layout.catOrder?.length) { const o = layout.catOrder.filter((c) => c !== cat); o.splice(o[0] === "Web og apps" ? 1 : 0, 0, cat); layout.catOrder = o; }
  return true;
}

/** Flyt et værktøj til en kategori/position. Gemmer hele rækkefølgen for de berørte kategorier. Ren funktion (muterer layout). */
export function moveTool(layout, current, tool, toCat, toIndex) {
  layout.order ||= {};
  for (const c of current) layout.order[c.cat] = c.items.map((i) => i.tool).filter((t) => t !== tool);
  const arr = layout.order[toCat] ||= [];
  arr.splice(Math.max(0, Math.min(toIndex, arr.length)), 0, tool);
  return layout;
}

export function hideTool(layout, tool) { layout.hidden = [...new Set([...(layout.hidden || []), tool])]; return layout; }
export function showTool(layout, tool) { layout.hidden = (layout.hidden || []).filter((t) => t !== tool); return layout; }

/** Egen genvej: {label, sub, kind: page|url|ask|tool, value}. Ren funktion. */
export function makeShortcut({ label, sub = "", kind, value }) {
  const l = String(label || "").trim().slice(0, 30), v = String(value || "").trim();
  if (!l) throw new Error("Giv genvejen et navn");
  if (kind === "url" && !/^https:\/\//i.test(v)) throw new Error("Linket skal starte med https://");
  if (!["page", "url", "ask", "tool"].includes(kind) || !v) throw new Error("Vælg hvad genvejen skal gøre");
  return { id: "c_" + Math.random().toString(36).slice(2, 9), label: l, sub: String(sub).slice(0, 40), kind, value: v.slice(0, 500) };
}

export const DOCK_DEFAULT = ["home", "chat", "agents"];
export const DOCK_CHOICES = { home: ["home", "Hjem"], chat: ["chat", "Chat"], agents: ["bot", "Agenter"], tasks: ["calendar", "Opgaver"], firma: ["spray", "Firma"],
  tegning: ["cube", "Tegning"], bolig: ["home", "Bolig"], ejendomme: ["building", "Ejendomme"], know: ["book", "Viden"], mail: ["send", "Mail"], routines: ["repeat", "Rutiner"],
  company: ["briefcase", "HQ"], code: ["code", "Webstudie"], bills: ["tag", "Regninger"], job: ["send", "Job"], telefon: ["headset", "Telefon"], teknik: ["gear", "Teknik"] };

// ---------------- DOM ----------------
/** Familierne i brugerens egen rækkefølge. Rækkefølgen gemmes for sig (famOrder), for den gamle gjaldt enkelte knapper. */
function familier(lay) {
  return applyLayout(saml(DEFAULTS, { hidden: lay.hidden, custom: lay.custom }), { order: lay.famOrder || {} });
}

const SENEST = "jarvis_menu_senest";
const senest = () => { try { return JSON.parse(localStorage.getItem(SENEST) || "[]"); } catch { return []; } };
/** Husk de sidst åbnede værktøjer (kun på denne enhed). Ren funktion: ny liste ud. */
export const medSeneste = (liste, tool, max = 8) => [tool, ...(liste || []).filter((t) => t !== tool)].slice(0, max);
export function husk(tool) { try { localStorage.setItem(SENEST, JSON.stringify(medSeneste(senest(), tool))); } catch {} }

export function initMenu({ openTool, go, icon }) {
  const sheet = $("#sheet"); if (!sheet) return;
  DEFAULTS ||= readDefaults(sheet).map((c) => ({ cat: c.cat, items: c.items.map(laesKnap) }));
  if ([pinWebstudio(L()), pinTeknik(L())].some(Boolean)) save("settings");
  renderSheet({ openTool, go, icon });
  renderDock({ icon });
}

/** Navn, hjælpetekst og ikon ud af knappens HTML fra index.html. */
export function laesKnap({ tool, html }) {
  const ren = (x) => x.replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").trim();
  return { tool, html, ikon: /data-ic="([a-z0-9]+)"/i.exec(html)?.[1] || "spark", tip: ren(/<small>(.*?)<\/small>/s.exec(html)?.[1] || ""), navn: ren(html.replace(/<small>.*$/s, "")) };
}

/** Alle værktøjer med navn, tip og ikon (til fanerne og oversigterne). */
export const register = () => (DEFAULTS || []).flatMap((c) => c.items);

/** Familierne, som brugeren har indrettet dem (til sidemenuen på computer og liggende iPad). */
export const menuFamilier = () => (DEFAULTS ? familier(L()) : []);

function body() { return $("#sheet .sheet-panel"); }

const VIS = 5;   // så mange genveje vises på en familie, før resten foldes sammen
function kort(f) {
  if (f.custom) return `<div class="mm-card mm-en" data-fam="${esc(f.tool)}" draggable="${editing}"><button class="mm-top" type="button" data-tool="${esc(f.tool)}" data-custom="1">
      <span class="mm-ic" data-ic="${f.custom.kind === "url" ? "globe" : f.custom.kind === "ask" ? "chat" : "spark"}"></span><span class="mm-tx"><b>${esc(f.custom.label)}</b><small>${esc(f.custom.sub || { page: "Side", url: "Link", ask: "Spørg Jarvis", tool: "Værktøj" }[f.custom.kind] || "")}</small></span></button>
      ${editing ? `<span class="m-x" data-del="${esc(f.tool)}" role="button" aria-label="Slet genvejen">✕</span>` : ""}</div>`;
  const en = f.alle.length === 1 && !editing, m = maerke(f.id, state);
  const chip = (i, n) => `<button type="button" class="mm-chip${n >= VIS && f.alle.length > VIS + 1 && !editing ? " mm-fold" : ""}" data-tool="${esc(i.tool)}"><span class="mm-cic" data-ic="${esc(i.ikon)}"></span><span class="mm-ct">${esc(i.kort)}<small>${esc(i.tip)}</small></span>${editing ? `<span class="m-x" data-hide="${esc(i.tool)}" role="button" aria-label="Skjul ${esc(i.kort)}">✕</span>` : ""}</button>`;
  const top = `<span class="mm-ic" data-ic="${esc(f.ikon)}"></span><span class="mm-tx"><b>${esc(f.navn)}</b><small>${esc(f.linje)}</small></span>${m ? `<span class="mm-badge ${m.slags}">${esc(m.tekst)}</span>` : ""}<span class="mm-go" data-ic="chevron"></span>`;
  return `<div class="mm-card${en ? " mm-en" : ""}" data-fam="${esc(f.id)}" draggable="${editing}">
    <button class="mm-top" type="button" ${en ? `data-tool="${esc(f.alle[0].tool)}"` : `data-open="${esc(forsideFor(f))}"`}>${top}</button>
    ${en ? "" : `<div class="mm-chips">${f.alle.map(chip).join("")}${f.alle.length > VIS + 1 && !editing ? `<button type="button" class="mm-chip mm-flere" data-flere aria-expanded="false">${f.alle.length - VIS} mere</button>` : ""}</div>`}</div>`;
}

export function renderSheet(deps) {
  const panel = body(); if (!panel) return;
  panel.querySelectorAll(".sheet-cat, .sheet-grid, .mm-grid, .mm-nav, .mm-senest, .mm-tom, .menu-edit-bar, .menu-hidden, .menu-new").forEach((el) => el.remove());
  const lay = L(), cats = familier(lay), navne = new Map(DEFAULTS.flatMap((c) => c.items).map((i) => [i.tool, i]));
  const nyligt = senest().filter((t) => navne.has(t) && !(lay.hidden || []).includes(t)).slice(0, 6);
  if (!$("#menuEdit")) $("#sheetClose")?.insertAdjacentHTML("beforebegin", `<button class="btn ghost sm" id="menuEdit" type="button"></button>`);
  $("#menuEdit").textContent = editing ? "Færdig" : "Tilpas";
  const html = `${editing ? `<div class="menu-edit-bar"><button class="btn ghost sm" id="menuReset" type="button">Nulstil</button><span class="muted">Hold nede og træk for at flytte. ✕ skjuler.</span></div>`
    : `<div class="mm-nav" role="tablist" aria-label="Afsnit">${cats.map((c, n) => `<button type="button" role="tab" data-til="${esc(c.cat)}" aria-selected="${!n}">${esc(c.cat)}</button>`).join("")}</div>
      ${nyligt.length > 1 ? `<div class="mm-senest" aria-label="Senest brugt">${nyligt.map((t) => `<button type="button" data-open="${esc(t)}"><span data-ic="${esc(navne.get(t).ikon)}"></span>${esc(navne.get(t).navn)}</button>`).join("")}</div>` : ""}`}
    ${cats.map((c) => `<div class="sheet-cat">${esc(c.cat)}</div><div class="mm-grid ${editing ? "editing" : ""}" data-cat="${esc(c.cat)}">${c.items.map(kort).join("")}</div>`).join("")}
    <p class="mm-tom" hidden>Ingen værktøjer passer. <button type="button" class="linkbtn" data-spoerg>Spørg Jarvis i stedet</button></p>
    ${editing ? hiddenHtml(lay) + newHtml() + dockHtml(lay) : ""}`;
  panel.insertAdjacentHTML("beforeend", html);
  deps.icon?.(panel);
  wire(deps);
  if (!editing) { wireNav(panel); soeg($("#sheetSearch")?.value || ""); }
}

/** Søgning: alle værktøjer foldes ud som linjer med hjælpetekst, og kun dem, der passer, vises. */
export function soeg(tekst) {
  const panel = body(), q = String(tekst || "").trim(); if (!panel || editing) return;
  panel.classList.toggle("mm-soeger", !!q);
  let fundet = 0;
  const fam = new Map(familier(L()).flatMap((c) => c.items).map((f) => [f.tool, f]));
  panel.querySelectorAll(".mm-card").forEach((k) => {
    const f = fam.get(k.dataset.fam); let n = 0;
    k.querySelectorAll("button[data-tool]").forEach((b) => {
      const i = f?.alle.find((x) => x.tool === b.dataset.tool) || { tool: b.dataset.tool, navn: b.textContent };
      const vis = !q || passer(q, i, f?.custom ? null : f); b.hidden = !vis;
      if (vis && !b.classList.contains("hidden")) n++;
    });
    k.hidden = !!q && !n; fundet += n;
  });
  panel.querySelectorAll(".mm-grid").forEach((g) => { g.hidden = !!q && ![...g.children].some((k) => !k.hidden && !k.classList.contains("hidden")); g.previousElementSibling.hidden = g.hidden; });
  const tom = panel.querySelector(".mm-tom"); if (tom) tom.hidden = !q || fundet > 0;
}

/** Afsnitslinjen: tryk ruller derhen, og det afsnit, man ser, er markeret. */
function wireNav(panel) {
  const nav = panel.querySelector(".mm-nav"); if (!nav) return;
  const afsnit = [...panel.querySelectorAll(".sheet-cat")], knap = (c) => [...nav.children].find((b) => b.dataset.til === c);
  const vaelg = (b) => { if (!b || b.getAttribute("aria-selected") === "true") return; [...nav.children].forEach((x) => x.setAttribute("aria-selected", String(x === b))); nav.scrollTo({ left: b.offsetLeft - 60, behavior: "smooth" }); };
  let laas = 0;
  nav.onclick = (e) => {
    const b = e.target.closest("[data-til]"); if (!b) return;
    const a = afsnit.find((x) => x.textContent.trim() === b.dataset.til); if (!a) return;
    laas = Date.now() + 700; vaelg(b);
    panel.scrollTo({ top: panel.scrollTop + a.getBoundingClientRect().top - panel.getBoundingClientRect().top - nav.offsetHeight, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  };
  panel.onscroll = () => {
    if (Date.now() < laas) return;
    const kant = nav.getBoundingClientRect().bottom + 24;
    const synlig = afsnit.filter((a) => a.offsetParent);
    vaelg(knap((synlig.filter((a) => a.getBoundingClientRect().top <= kant).pop() || synlig[0])?.textContent.trim()));
  };
}

function hiddenHtml(lay) {
  const all = new Map(DEFAULTS.flatMap((c) => c.items).map((i) => [i.tool, i]));
  const hid = (lay.hidden || []).filter((t) => all.has(t));
  return hid.length ? `<div class="menu-hidden"><div class="sheet-cat">Skjulte</div><div class="row" style="gap:6px;flex-wrap:wrap">${hid.map((t) => `<button class="starter" data-show="${esc(t)}" type="button">＋ ${esc(all.get(t).html.replace(/<small>.*$/s, "").replace(/<[^>]+>/g, "").trim())}</button>`).join("")}</div></div>` : "";
}
function newHtml() {
  const pages = state.settings.customPages || [];
  return `<form class="menu-new card" id="menuNew"><b>Ny genvej</b>
    <div class="grid2"><input name="label" placeholder="Navn" maxlength="30" required/>
      <select name="kind"><option value="ask">Spørg Jarvis …</option><option value="url">Åbn link</option>${pages.length ? `<option value="page">Åbn en af mine sider</option>` : ""}<option value="tool">Åbn en side i appen</option></select></div>
    <input name="value" placeholder="Fx “lav dagens rengøringsrute” eller https://…" maxlength="500"/>
    ${pages.length ? `<select name="pageSel" hidden>${pages.map((p) => `<option value="${esc(p.id)}">${esc(p.title)}</option>`).join("")}</select>` : ""}
    <button class="btn sm" type="submit">Tilføj</button></form>`;
}
function dockHtml(lay) {
  const cur = lay.dock || DOCK_DEFAULT;
  return `<div class="menu-new card"><b>Bundlinjen</b><p class="muted" style="font-size:12px;margin:2px 0 6px">Vælg 3 knapper ud over mikrofonen og "Mere".</p>
    <div class="row" style="gap:6px;flex-wrap:wrap">${Object.entries(DOCK_CHOICES).map(([k, [, l]]) => `<label class="chip-check"><input type="checkbox" data-dock="${k}" ${cur.includes(k) ? "checked" : ""}/> ${l}</label>`).join("")}</div></div>`;
}

function wire(deps) {
  const lay = L(), panel = body();
  const redraw = () => { save("settings"); renderSheet(deps); };
  $("#menuEdit").onclick = (e) => { e.stopPropagation(); editing = !editing; renderSheet(deps); };
  $("#menuReset")?.addEventListener("click", (e) => { e.stopPropagation(); if (!confirm("Nulstil menuen til standard? Dine egne genveje bevares.")) return; Object.assign(lay, { order: {}, famOrder: {}, hidden: [], catOrder: [], dock: null }); redraw(); renderDock(deps); });
  panel.querySelectorAll("[data-hide]").forEach((x) => x.onclick = (e) => { e.stopPropagation(); hideTool(lay, x.dataset.hide); redraw(); });
  panel.querySelectorAll("[data-show]").forEach((x) => x.onclick = (e) => { e.stopPropagation(); showTool(lay, x.dataset.show); redraw(); });
  panel.querySelectorAll("[data-del]").forEach((x) => x.onclick = (e) => { e.stopPropagation(); lay.custom = (lay.custom || []).filter((c) => c.id !== x.dataset.del); redraw(); });
  panel.querySelectorAll("[data-dock]").forEach((x) => x.onchange = () => {
    const picked = [...panel.querySelectorAll("[data-dock]:checked")].map((c) => c.dataset.dock);
    if (picked.length > 3) { x.checked = false; return toast("Højst 3 knapper"); }
    lay.dock = picked.length ? picked : null; save("settings"); renderDock(deps);
  });
  panel.querySelectorAll("[data-flere]").forEach((x) => x.onclick = (e) => { e.stopPropagation(); x.closest(".mm-card").classList.add("mm-aaben"); x.setAttribute("aria-expanded", "true"); });
  panel.querySelector("[data-spoerg]")?.addEventListener("click", (e) => { e.stopPropagation(); const q = $("#sheetSearch")?.value.trim(); $("#sheetClose")?.click(); if (q) document.dispatchEvent(new CustomEvent("jarvis-ask", { detail: q })); });
  const form = $("#menuNew");
  if (form) {
    const kindSel = form.querySelector("[name=kind]"), pageSel = form.querySelector("[name=pageSel]"), val = form.querySelector("[name=value]");
    kindSel.onchange = () => { if (pageSel) pageSel.hidden = kindSel.value !== "page"; val.hidden = kindSel.value === "page"; val.placeholder = { ask: "Fx “lav dagens rengøringsrute”", url: "https://…", tool: "Fx bolig, tegning, firma, mail" }[kindSel.value] || ""; };
    form.onclick = (e) => e.stopPropagation();
    form.onsubmit = (e) => {
      e.preventDefault(); e.stopPropagation();
      const fd = new FormData(form);
      try {
        const kind = fd.get("kind");
        const c = makeShortcut({ label: fd.get("label"), kind, value: kind === "page" ? fd.get("pageSel") : fd.get("value") });
        lay.custom = [...(lay.custom || []), c].slice(-20); redraw(); toast("Genvejen er tilføjet under Mine genveje");
      } catch (err) { toast(err.message); }
    };
  }
  if (!editing) return;
  // Træk og slip (mus/pen) – og på touch: hold fingeren nede og træk
  let drag = null;
  panel.querySelectorAll(".mm-grid.editing button").forEach((b) => b.addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); }));   // i redigering åbner knapper ikke
  panel.querySelectorAll(".mm-grid.editing .mm-card").forEach((b) => {
    b.addEventListener("dragstart", (e) => { drag = b.dataset.fam; e.dataTransfer.effectAllowed = "move"; b.classList.add("dragging"); });
    b.addEventListener("dragend", () => b.classList.remove("dragging"));
  });
  panel.querySelectorAll(".mm-grid.editing").forEach((g) => {
    g.addEventListener("dragover", (e) => { e.preventDefault(); g.classList.add("drop-on"); });
    g.addEventListener("dragleave", () => g.classList.remove("drop-on"));
    g.addEventListener("drop", (e) => {
      e.preventDefault(); g.classList.remove("drop-on"); if (!drag) return;
      drop(g, drag, e.clientX, e.clientY); drag = null;
    });
  });
  touchDrag(panel, (tool, x, y) => { const g = document.elementFromPoint(x, y)?.closest(".mm-grid.editing"); if (g) drop(g, tool, x, y); });
  function drop(g, tool, x, y) {
    const others = [...g.querySelectorAll(".mm-card")].filter((b) => b.dataset.fam !== tool);
    let idx = others.findIndex((b) => { const r = b.getBoundingClientRect(); return y < r.top + r.height / 2 || (y < r.bottom && x < r.left + r.width / 2); });
    if (idx < 0) idx = others.length;
    const nu = { order: lay.famOrder || {} }; moveTool(nu, familier(lay), tool, g.dataset.cat, idx); lay.famOrder = nu.order;
    redraw();
  }
}

/** Touch: langt tryk (300 ms) på en knap → træk → slip. */
function touchDrag(panel, onDrop) {
  let timer = null, tool = null, ghost = null;
  panel.querySelectorAll(".mm-grid.editing .mm-card").forEach((b) => {
    b.addEventListener("touchstart", (e) => {
      const t = e.touches[0];
      timer = setTimeout(() => { tool = b.dataset.fam; ghost = b.querySelector(".mm-top").cloneNode(true); ghost.className = "menu-ghost"; document.body.appendChild(ghost); move(t.clientX, t.clientY); b.classList.add("dragging"); navigator.vibrate?.(10); }, 300);
    }, { passive: true });
    b.addEventListener("touchmove", (e) => { if (!tool) { clearTimeout(timer); return; } e.preventDefault(); const t = e.touches[0]; move(t.clientX, t.clientY); }, { passive: false });
    b.addEventListener("touchend", (e) => {
      clearTimeout(timer); b.classList.remove("dragging");
      if (tool) { const t = e.changedTouches[0]; ghost?.remove(); ghost = null; const tl = tool; tool = null; onDrop(tl, t.clientX, t.clientY); }
    });
  });
  function move(x, y) { if (ghost) ghost.style.transform = `translate(${x - 50}px, ${y - 30}px)`; }
}

/** Kør en egen genvej. */
export function runCustom(id, { go, openTool }) {
  const c = (L().custom || []).find((x) => x.id === id); if (!c) return false;
  if (c.kind === "url") window.open(c.value, "_blank", "noopener");
  else if (c.kind === "tool") openTool(c.value.trim().toLowerCase());
  else if (c.kind === "page") import("./pages-ui.js").then((P) => { P.openPage(c.value); go("pages"); });
  else if (c.kind === "ask") { go("chat"); setTimeout(() => { const i = $("#input"), f = $("#composer"); if (i && f) { i.value = c.value; f.requestSubmit(); } }, 80); }
  return true;
}

export function renderDock({ icon } = {}) {
  const nav = $("#tabs"); if (!nav) return;
  const pick = (L().dock || DOCK_DEFAULT).filter((k) => DOCK_CHOICES[k]).slice(0, 3);
  while (pick.length < 3) { const n = DOCK_DEFAULT.find((k) => !pick.includes(k)) || Object.keys(DOCK_CHOICES).find((k) => !pick.includes(k)); pick.push(n); }
  const b = (k) => `<button data-tab="${k}"><span class="ic" data-ic="${DOCK_CHOICES[k][0]}"></span><label>${DOCK_CHOICES[k][1]}</label></button>`;
  nav.innerHTML = `${b(pick[0])}${b(pick[1])}<button class="fab" data-tab="voice" aria-label="Stemme"><span class="ic" data-ic="mic"></span></button>${b(pick[2])}<button data-tab="menu"><span class="ic" data-ic="more"></span><label>Mere</label></button>`;
  icon?.(nav);
}
