// App-skal på computer: fast sidemenu (som OwnPilot / OpenClaw' kontrolpanel) i stedet for "Mere"-arket.
// Bygges ud fra menuens egne knapper, så din egen opsætning af menuen (menu-layout) følges automatisk.
// På telefon bruges docken som før.
const WIDE = "(min-width: 1024px)";
const PRIMARY = [["home", "home", "Hjem"], ["chat", "chat", "Chat"], ["voice", "mic", "Tale"], ["company", "briefcase", "Agent-HQ"], ["agents", "bot", "Agenter"]];

/** Grupper fra menu-arket: [{ title, items: [{ id, label, hint, icon(html) }] }]. Ren funktion over DOM-noder. */
export function readSheet(root) {
  const out = [];
  let cur = null;
  for (const el of root.querySelectorAll(".sheet-cat, .sheet-grid")) {
    if (el.classList.contains("sheet-cat")) { cur = { title: el.textContent.trim(), items: [] }; out.push(cur); continue; }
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
// Standard: de store tekniske grupper er foldet sammen, så menuen er kort. Dit eget valg huskes.
const DEFAULT_CLOSED = ["Byggeri", "Web & kode", "System"];
const collapsed = () => { try { const v = localStorage.getItem("jarvis_rail_closed"); return v ? JSON.parse(v) : DEFAULT_CLOSED; } catch { return DEFAULT_CLOSED; } };
const setCollapsed = (v) => { try { localStorage.setItem("jarvis_rail_closed", JSON.stringify(v)); } catch {} };

export function buildRail({ go, openTool, icon }) {
  const sheet = document.getElementById("sheet");
  if (!sheet) return;
  rail?.remove();
  rail = document.createElement("nav");
  rail.className = "rail"; rail.setAttribute("aria-label", "Hovedmenu");
  const closed = new Set(collapsed());
  const groups = readSheet(sheet).filter((g) => g.items.some((i) => !PRIMARY.some(([p]) => p === i.id)));
  rail.innerHTML = `<div class="rail-brand"><span class="rail-orb" aria-hidden="true"></span><b>Jarvis</b></div>
    <ul class="rail-main">${PRIMARY.map(([id, ic, label]) => `<li><button data-rail="${id}" data-primary type="button">${icon(ic)}<span>${label}</span></button></li>`).join("")}</ul>
    <div class="rail-groups">${groups.map((g) => `<section class="rail-group ${closed.has(g.title) ? "closed" : ""}">
      <button class="rail-gh" type="button" aria-expanded="${!closed.has(g.title)}" data-group="${g.title}">${g.title}<span aria-hidden="true">›</span></button>
      <ul>${g.items.filter((i) => !PRIMARY.some(([p]) => p === i.id)).map((i) => `<li><button data-rail="${i.id}" title="${i.hint}" type="button">${i.icon}<span>${i.label}</span></button></li>`).join("")}</ul></section>`).join("")}</div>
    <div class="rail-foot"><button data-rail="account" type="button">${icon("user")}<span>Konto</span></button><button data-rail="more" type="button">${icon("gear")}<span>Indstillinger</span></button></div>`;
  document.body.appendChild(rail);
  document.body.classList.add("has-rail");
  rail.addEventListener("click", (e) => {
    const g = e.target.closest("[data-group]");
    if (g) {
      const sec = g.parentElement; sec.classList.toggle("closed"); g.setAttribute("aria-expanded", String(!sec.classList.contains("closed")));
      const now = new Set(collapsed()); sec.classList.contains("closed") ? now.add(g.dataset.group) : now.delete(g.dataset.group); setCollapsed([...now]);
      return;
    }
    const b = e.target.closest("[data-rail]"); if (!b) return;
    const id = b.dataset.rail;
    if (["home", "chat", "voice", "agents", "account"].includes(id)) go(id); else openTool(id);   // openTool tjekker adgang
  });
}

export function markRail(id) {
  if (!rail) return;
  rail.querySelectorAll("[data-rail]").forEach((b) => b.classList.toggle("on", b.dataset.rail === id));
  rail.querySelector(".on")?.closest(".rail-group")?.classList.remove("closed");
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
