// Udseende: tema og bevægelse. Temaerne er sæt af CSS-variabler i style.css ([data-theme=…]).
export const THEMES = {
  studio: { name: "Studio", desc: "Rolig grafit med klare kort – samme stil som Tegning", color: "#0e1115" },
  holo: { name: "Holo", desc: "Holografisk HUD – turkis glas, skarpe hjørner, scanlinjer", color: "#01060d" },
  azur: { name: "Azur", desc: "Elektrisk blå kerne på dyb nat", color: "#030b1c" },
  guld: { name: "Guld", desc: "Sort og guld – Success Cleaning", color: "#0a0805" },
  arktis: { name: "Arktis", desc: "Iskold hvid og lyseblå, roligt og skarpt", color: "#06121a" },
  nova: { name: "Nova", desc: "Violet og pink energi", color: "#0b0618" },
};
/** Gamle temaer flyttes til det nye, der ligner mest. */
const OLD = { nexus: "azur", reactor: "azur", gold: "guld", precision: "arktis" };
export const MOTIONS = { calm: "Rolig", standard: "Standard", full: "Fuld" };
/** Stil: "skarp" (standard fra v226 – samme HUD-sprog overalt, mindre glød) eller "klassisk" (som før). */
export const STYLES = { skarp: "Skarp", klassisk: "Klassisk" };

/** Gyldigt tema og bevægelse ud fra indstillingerne. Ren funktion. */
export function lookOf(settings = {}) {
  const t = OLD[settings.theme] || settings.theme;
  return { theme: THEMES[t] ? t : "studio", motion: MOTIONS[settings.motion] ? settings.motion : "standard",
    // Studio har sit eget formsprog; Skarp/Klassisk gælder de andre temaer
    style: (THEMES[t] ? t : "studio") === "studio" ? "studio" : STYLES[settings.look] ? settings.look : "skarp" };
}

export function applyLook(settings = {}) {
  const { theme, motion, style } = lookOf(settings);
  const d = document.documentElement;
  d.dataset.theme = theme; d.dataset.motion = motion; d.dataset.look = style;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", THEMES[theme].color);
  document.dispatchEvent(new CustomEvent("theme-changed", { detail: { theme, motion } }));
}

/** Kort til Indstillinger. */
export function lookCardHTML(settings = {}) {
  const { theme, motion, style } = lookOf(settings);
  return `<div class="card"><h3 style="margin-top:0">Udseende</h3>
    <div class="muted" data-only-hud ${theme === "studio" ? "hidden" : ""} style="font-size:12.5px;margin:0 0 6px">Stil</div>
    <div class="segment" data-only-hud ${theme === "studio" ? "hidden" : ""} style="margin-bottom:12px">${Object.entries(STYLES).map(([k, v]) => `<button type="button" data-style-pick="${k}" class="${k === style ? "on" : ""}">${v}</button>`).join("")}</div>
    <div class="look-grid">${Object.entries(THEMES).map(([k, t]) => `<button type="button" class="look-opt ${k === theme ? "on" : ""}" data-theme-pick="${k}">
      <span class="look-sw sw-${k}"></span><b>${t.name}</b><small>${t.desc}</small></button>`).join("")}</div>
    <div class="muted" style="font-size:12.5px;margin:12px 0 6px">Bevægelse</div>
    <div class="segment">${Object.entries(MOTIONS).map(([k, v]) => `<button type="button" data-motion-pick="${k}" class="${k === motion ? "on" : ""}">${v}</button>`).join("")}</div>
    <p class="muted" style="font-size:12px;margin-bottom:0">“Reducer bevægelse” i iOS respekteres altid.</p></div>`;
}

export function wireLook(scope, settings, save) {
  scope.querySelectorAll("[data-theme-pick]").forEach((b) => (b.onclick = () => {
    settings.theme = b.dataset.themePick; save(); applyLook(settings);
    scope.querySelectorAll("[data-theme-pick]").forEach((x) => x.classList.toggle("on", x === b));
    scope.querySelectorAll("[data-only-hud]").forEach((x) => (x.hidden = settings.theme === "studio"));
  }));
  scope.querySelectorAll("[data-style-pick]").forEach((b) => (b.onclick = () => {
    settings.look = b.dataset.stylePick; save(); applyLook(settings);
    scope.querySelectorAll("[data-style-pick]").forEach((x) => x.classList.toggle("on", x === b));
  }));
  scope.querySelectorAll("[data-motion-pick]").forEach((b) => (b.onclick = () => {
    settings.motion = b.dataset.motionPick; save(); applyLook(settings);
    scope.querySelectorAll("[data-motion-pick]").forEach((x) => x.classList.toggle("on", x === b));
  }));
}
