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

/** Grupper fra menu-arket: [{ title, items: [{ id, label, hint, icon(html) }] }]. Ren funktion over DOM-noder. */
export function readSheet(root) {
  const out = [];
  let cur = null;
  for (const el of root.querySelectorAll(".sheet-cat, .sheet-grid")) {
    if (el.classList.contains("sheet-cat")) { cur = el.classList.contains("sheet-samlet") ? null : { title: el.textContent.trim(), items: [] }; if (cur) out.push(cur); continue; }
    if (!cur) continue;
    for (const b of el.querySelectorAll("button[data-tool]")) {
      if (b.hidden || b.classList.contains("hidden")) continue;
      const ic = b.querySelector("[data-ic], svg");
      const hint = b.querySelector("small")?.textContent.trim() || "";
      const label = [...b.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join("").trim() || b.textContent.replace(hint, "").trim();
      cur.items.push({ id: b.dataset.tool, label, hint, icon: ic ? ic.outerHTML : "" });
    }
  }
  return out.filter((g) => g.items.length);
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
  const main = PRIMARY.filter(([id]) => id !== "code" || sheet.querySelector(".web-card:not(.hidden)"));
  const groups = readSheet(sheet).filter((g) => g.items.some((i) => !PRIMARY.some(([p]) => p === i.id)));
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
