// App-skal på computer: fast sidemenu (som OwnPilot / OpenClaw' kontrolpanel) i stedet for "Mere"-arket.
// Bygges af de samme familier som menuen (samling.js), så din egen opsætning af menuen (menu-layout) følges automatisk.
// På telefon bruges docken som før.
const WIDE = "(min-width: 1024px)";
// "Agenter" er en del af Agent-HQ (samme side) – derfor kun ét punkt.
const PRIMARY = [["home", "home", "Hjem"], ["chat", "chat", "Chat"], ["voice", "mic", "Tale"], ["company", "briefcase", "Agenter"], ["code", "code", "Webstudie"]];
import { mountRailCore } from "./cores.js";
import { menuFamilier } from "./menu-layout.js";
import { forsideFor } from "./samling.js";
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

// Sidemenuen kan skjules (« i menuen, ☰ i toppen viser den igen). Valget huskes.
const HIDE_KEY = "jarvis_rail_hidden";
export const railHidden = () => { try { return localStorage.getItem(HIDE_KEY) === "1"; } catch { return false; } };
export function setRailHidden(on) {
  try { localStorage.setItem(HIDE_KEY, on ? "1" : "0"); } catch {}
  document.body.classList.toggle("rail-hidden", !!on);
  document.getElementById("railShow")?.setAttribute("aria-expanded", String(!on));
}

const FAST = new Set([...PRIMARY.map(([id]) => id), "account", "more"]);   // har allerede en fast plads øverst eller nederst
/** Sidemenuens grupper: [{ title, items: [{ id, label, hint, ikon, under: [...] }] }]. Én linje pr. familie; resten foldes ud under den.
 *  Står familiens forside allerede fast i sidemenuen, vises de andre værktøjer direkte. Ren funktion. */
export function railGrupper(cats, maa = () => true) {
  const linje = (i) => ({ id: i.tool, label: i.kort || i.navn, hint: i.tip || "", ikon: i.ikon, under: [] });
  return cats.map((c) => ({ title: c.cat, items: c.items.flatMap((f) => {
    if (f.custom) return [];                                             // egne genveje ligger i "Mere"
    const alle = f.alle.filter((i) => maa(i.tool)); if (!alle.length) return [];
    const forside = f.hub ? f.id : alle[0].tool;
    if (FAST.has(forsideFor(f))) return alle.filter((i) => !FAST.has(i.tool)).map((i) => ({ ...linje(i), label: i.navn }));
    return [{ id: forside, label: f.navn, hint: f.linje, ikon: f.ikon, under: alle.length > 1 ? alle.map(linje).filter((i) => i.id !== forside) : [] }];
  }) })).filter((g) => g.items.length);
}

let rail = null;
// Standard: de sidste grupper er foldet sammen, så menuen er kort. Dit eget valg huskes.
const DEFAULT_CLOSED = ["Viden og hjælp", "Jarvis"];
const collapsed = () => { try { const v = localStorage.getItem("jarvis_rail_closed"); return v ? JSON.parse(v) : DEFAULT_CLOSED; } catch { return DEFAULT_CLOSED; } };
const setCollapsed = (v) => { try { localStorage.setItem("jarvis_rail_closed", JSON.stringify(v)); } catch {} };

export function buildRail({ go, openTool, icon, maa }) {
  rail?.remove();
  rail = document.createElement("nav");
  rail.className = "rail"; rail.setAttribute("aria-label", "Hovedmenu");
  const closed = new Set(collapsed());
  // Webstudiet står fast øverst, når brugeren har adgang til det (kortet i Værktøjer følger adgangen)
  const main = PRIMARY.filter(([id]) => id !== "code" || document.querySelector("#sheet .web-card:not(.hidden)"));
  const groups = railGrupper(menuFamilier(), maa);
  const knap = (i, sub = "") => `<button data-rail="${esc(i.id)}" title="${esc(i.hint)}" type="button">${sub ? "" : icon(i.ikon)}<span>${esc(i.label)}</span></button>`;
  rail.innerHTML = `<div class="rail-brand"><button class="rail-core" type="button" aria-label="Tal med Jarvis" title="Tryk og tal med Jarvis"></button><b>Jarvis</b>
      <button class="rail-hide" type="button" aria-label="Skjul menuen" title="Skjul menuen">«</button></div>
    <ul class="rail-main">${main.map(([id, ic, label]) => `<li><button data-rail="${id}" data-primary type="button">${icon(ic)}<span>${label}</span></button></li>`).join("")}</ul>
    <div class="rail-groups">${groups.map((g) => `<section class="rail-group ${closed.has(g.title) ? "closed" : ""}">
      <button class="rail-gh" type="button" aria-expanded="${!closed.has(g.title)}" data-group="${esc(g.title)}">${esc(g.title)}<span aria-hidden="true">›</span></button>
      <ul>${g.items.map((i) => `<li class="rail-fam">${knap(i)}${i.under.length ? `<button class="rail-fold" type="button" aria-expanded="false" aria-label="Vis alt i ${esc(i.label)}">${icon("chevdown")}</button><ul class="rail-under" hidden>${i.under.map((u) => `<li>${knap(u, "sub")}</li>`).join("")}</ul>` : ""}</li>`).join("")}</ul></section>`).join("")}</div>
    <div class="rail-foot"><button data-rail="account" type="button">${icon("user")}<span>Konto</span></button><button data-rail="more" type="button">${icon("gear")}<span>Indstillinger</span></button></div>`;
  document.body.appendChild(rail);
  document.body.classList.add("has-rail");
  mountRailCore(rail.querySelector(".rail-core"));
  rail.querySelector(".rail-hide").addEventListener("click", () => setRailHidden(true));
  if (!document.getElementById("railShow")) {
    const b = document.createElement("button");
    b.id = "railShow"; b.type = "button"; b.className = "iconbtn rail-show"; b.setAttribute("aria-label", "Vis menuen"); b.title = "Vis menuen";
    b.innerHTML = `<span aria-hidden="true">»</span>`;
    b.addEventListener("click", () => setRailHidden(!railHidden()));
    document.querySelector(".top")?.prepend(b);
  }
  setRailHidden(railHidden());
  rail.addEventListener("click", (e) => {
    const g = e.target.closest("[data-group]");
    if (g) {
      const sec = g.parentElement; sec.classList.toggle("closed"); g.setAttribute("aria-expanded", String(!sec.classList.contains("closed")));
      const now = new Set(collapsed()); sec.classList.contains("closed") ? now.add(g.dataset.group) : now.delete(g.dataset.group); setCollapsed([...now]);
      return;
    }
    const fold = e.target.closest(".rail-fold"); if (fold) return aabnUnder(fold.parentElement, fold.getAttribute("aria-expanded") !== "true");
    const b = e.target.closest("[data-rail]"); if (!b) return;
    const id = b.dataset.rail;
    if (["home", "chat", "voice", "account"].includes(id)) go(id); else openTool(id);   // openTool tjekker adgang
  });
}

function aabnUnder(li, paa) {
  const f = li?.querySelector(".rail-fold"); if (!f) return;
  f.setAttribute("aria-expanded", String(paa)); li.querySelector(".rail-under").hidden = !paa;
}

export function markRail(id) {
  if (!rail) return;
  const want = id === "agents" ? "company" : id;
  rail.querySelectorAll("[data-rail]").forEach((b) => b.classList.toggle("on", b.dataset.rail === want));
  const on = rail.querySelector(".on"); on?.closest(".rail-group")?.classList.remove("closed");
  if (on?.closest(".rail-under")) aabnUnder(on.closest(".rail-fam"), true);
}

/** Slå sidemenuen til/fra efter skærmbredde. */
export function initShell(deps) {
  const mq = matchMedia(WIDE);
  const apply = () => { if (mq.matches) buildRail(deps); else { rail?.remove(); rail = null; document.body.classList.remove("has-rail"); } };
  mq.addEventListener?.("change", apply);
  apply();
  document.addEventListener("jarvis-nav", (e) => markRail(e.detail));
  document.addEventListener("jarvis-menu-changed", apply);
  return { rebuild: apply };
}
