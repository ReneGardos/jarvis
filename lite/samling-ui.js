// Fanerne øverst på sider, der hører sammen (fx Samlet indbakke · Mail · Svar), og oversigtssiderne Salg og Jura og tjek.
// Linjen ligger uden for #view, så ingen side skal kende den.
import { esc } from "./core.js";
import { familieFor, faner, maerke } from "./samling.js";

let navne = null;
/** Navn, tip og ikon pr. værktøj, læst fra menuen (index.html er registret). */
export function setRegister(items) { navne = new Map(items.map((i) => [i.tool, i])); }
const om = (t) => navne?.get(t) || { tool: t, navn: t, tip: "", ikon: "spark" };

/** Tegn fanerne for siden. deps: { sider, maa, go }. */
export function visFaner(tab, { sider, maa, go }) {
  let bar = document.getElementById("famBar");
  const f = navne ? faner(tab, { sider, maa, navn: (t) => om(t).navn }) : null;
  document.body.classList.toggle("har-faner", !!f);
  if (!f) { bar?.remove(); document.documentElement.style.setProperty("--fam-h", "0px"); return; }
  if (!bar) {
    bar = document.createElement("nav"); bar.id = "famBar"; bar.className = "fam-bar";
    document.getElementById("view").before(bar);
    bar.addEventListener("click", (e) => { const b = e.target.closest("[data-fane]"); if (b && b.getAttribute("aria-current") !== "page") bar._go(b.dataset.fane); });
  }
  bar._go = go;
  bar.setAttribute("aria-label", f.navn);
  bar.innerHTML = `<div class="fam-in">${f.alle.map((x) => `<button type="button" data-fane="${esc(x.tool)}"${x.tool === f.nu ? ` aria-current="page"` : ""}>${esc(x.navn)}</button>`).join("")}</div>`;
  const inde = bar.firstElementChild, nu = bar.querySelector("[aria-current]");
  if (nu) inde.scrollLeft = nu.offsetLeft - (inde.clientWidth - nu.offsetWidth) / 2;
  document.documentElement.style.setProperty("--fam-h", Math.round(bar.getBoundingClientRect().height) + "px");
}

const FELT = { leads: ["Hvem leder du efter?", "Rengøringskunder i Viborg"], annoncer: ["Hvilken konkurrent?", "Firmanavn eller hjemmeside"], annonceom: ["Din annonce", "Indsæt teksten her"],
  lovopslag: ["Hvad vil du vide?", "Opsigelse af lejemål"], klagebrev: ["Hvem klager du til, og over hvad?", "Teleselskab, for høj regning"] };

/** Oversigtsside for en familie, hvor værktøjerne er spørgsmål til Jarvis. Man skriver direkte på kortet. */
export function renderHub(mount, id, { ask, openTool, icon, maa, state }) {
  const f = familieFor(id), alle = f.alle.filter(maa).map(om).sort((a, b) => !!FELT[a.tool] - !!FELT[b.tool]);
  const m = maerke(f.id, state);
  mount.innerHTML = `<div class="hubs"><header class="side-top"><h2>${esc(f.navn)}</h2><p class="muted">${esc(f.linje)}.</p>${m ? `<span class="pill ${m.slags}">${esc(m.tekst)}</span>` : ""}</header>
    <div class="hubs-net">${alle.map((i) => {
      const felt = FELT[i.tool], a = ask[i.tool];
      const hoved = `<span class="mm-ic" data-ic="${esc(i.ikon)}"></span><span class="mm-tx"><b>${esc(i.navn)}</b><small>${esc(i.tip)}</small></span>`;
      return felt && a ? `<form class="hubs-kort" data-ask="${esc(i.tool)}"><div class="hubs-h">${hoved}</div>
          <label class="hubs-l" for="hub-${esc(i.tool)}">${esc(felt[0])}</label>
          <div class="hubs-f"><input id="hub-${esc(i.tool)}" name="q" required maxlength="1500" autocomplete="off" placeholder="${esc(felt[1])}"/><button class="btn" type="submit" aria-label="${esc(i.navn)}: spørg Jarvis"><span data-ic="send"></span></button></div></form>`
        : `<button type="button" class="hubs-kort hubs-knap" data-aabn="${esc(i.tool)}">${hoved}<span class="mm-go" data-ic="chevron"></span></button>`;
    }).join("")}</div></div>`;
  icon(mount);
  mount.querySelectorAll("[data-aabn]").forEach((b) => (b.onclick = () => openTool(b.dataset.aabn)));
  mount.querySelectorAll("form[data-ask]").forEach((x) => (x.onsubmit = (e) => {
    e.preventDefault(); const q = x.q.value.trim(); if (!q) return;
    document.dispatchEvent(new CustomEvent("jarvis-ask", { detail: ask[x.dataset.ask].trimEnd() + " " + q }));
  }));
}
