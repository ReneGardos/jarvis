// Jarvis' kerne i toppen og i sidemenuen: den nye partikel-kerne i lille størrelse.
// · Telefon: tryk på kernen (eller "Jarvis") i toppen → Hjem.
// · Computer: tryk på kernen → tal med Jarvis, uanset hvilken side du er på (samme som tale-knappen i docken).
//   Derudover en tale-kerne nederst til højre, så du altid kan trykke og snakke.
import { mountOrb } from "./orb.js";
import * as Pulse from "./pulse.js";

const WIDE = "(min-width: 1024px)";
export const isWide = () => typeof matchMedia === "function" && matchMedia(WIDE).matches;

/** Hvad et tryk på kernen gør. Ren funktion. */
export function coreAction({ wide, place }) {
  if (place === "fab") return "voice";
  return wide ? "voice" : "home";
}

const mounted = new WeakSet();
function mini(el, size) {
  if (!el || mounted.has(el)) return;
  mounted.add(el);
  el.classList.add("pcore");
  try { mountOrb(el, { onPulse: Pulse.onPulse, getPulse: () => Pulse.pulse, size, mode: Pulse.pulse?.state || "idle", count: size > 40 ? 260 : 150 }); }
  catch (e) { console.warn("kerne:", e); }
}

let deps = null;
function act(place) {
  const a = coreAction({ wide: isWide(), place });
  if (a === "voice") deps.voiceTap(); else deps.go("home");
}

export function initCores(d) {
  deps = d;
  const top = document.getElementById("orb");
  if (top) {
    top.setAttribute("role", "button"); top.tabIndex = 0;
    const label = () => top.setAttribute("aria-label", isWide() ? "Tal med Jarvis" : "Hjem");
    label(); matchMedia(WIDE).addEventListener?.("change", label);
    top.addEventListener("click", () => act("top"));
    top.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); act("top"); } });
    mini(top, 34);
  }
  const brand = document.querySelector(".top .brand");
  if (brand) { brand.style.cursor = "pointer"; brand.addEventListener("click", (e) => { if (!e.target.closest("button")) deps.go("home"); }); }
  // Tale-kerne nederst til højre (kun computer – på telefonen er der tale-knappen i docken)
  if (!document.getElementById("talkFab")) {
    const fab = document.createElement("button");
    fab.id = "talkFab"; fab.type = "button"; fab.className = "talk-fab";
    fab.setAttribute("aria-label", "Tal med Jarvis"); fab.title = "Tal med Jarvis";
    fab.innerHTML = `<span class="talk-core"></span><span class="talk-lbl">Tal</span>`;
    document.body.appendChild(fab);
    fab.addEventListener("click", () => act("fab"));
    mini(fab.querySelector(".talk-core"), 46);
  }
}

/** Kernen i sidemenuen (bygges hver gang menuen bygges). */
export function mountRailCore(el) {
  if (!el) return;
  el.addEventListener("click", () => deps?.voiceTap());
  mini(el, 30);
}
