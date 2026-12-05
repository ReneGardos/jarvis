// Udseende: tema og bevægelse. Temaerne er sæt af CSS-variabler i style.css ([data-theme=…]).
export const THEMES = {
  nexus: { name: "Nexus", desc: "High-tech: levende baggrund, glas og lys der følger Jarvis", color: "#05070c" },
  precision: { name: "Precision", desc: "Roligt og dæmpet – kun orben gløder", color: "#0b0d12" },
  reactor: { name: "Reaktor", desc: "Blå holografisk kerne i 3D, der lever med din stemme", color: "#030b1c" },
  gold: { name: "Gold", desc: "Sort og guld (Success Cleaning)", color: "#0a0a0a" },
};
export const MOTIONS = { calm: "Rolig", standard: "Standard", full: "Fuld" };

/** Gyldigt tema og bevægelse ud fra indstillingerne. Ren funktion. */
export function lookOf(settings = {}) {
  return { theme: THEMES[settings.theme] ? settings.theme : "nexus", motion: MOTIONS[settings.motion] ? settings.motion : "standard" };
}

export function applyLook(settings = {}) {
  const { theme, motion } = lookOf(settings);
  const d = document.documentElement;
  d.dataset.theme = theme; d.dataset.motion = motion;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", THEMES[theme].color);
  document.dispatchEvent(new CustomEvent("theme-changed", { detail: { theme, motion } }));
}

/** Kort til Indstillinger. */
export function lookCardHTML(settings = {}) {
  const { theme, motion } = lookOf(settings);
  return `<div class="card"><h3 style="margin-top:0">Udseende</h3>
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
  }));
  scope.querySelectorAll("[data-motion-pick]").forEach((b) => (b.onclick = () => {
    settings.motion = b.dataset.motionPick; save(); applyLook(settings);
    scope.querySelectorAll("[data-motion-pick]").forEach((x) => x.classList.toggle("on", x === b));
  }));
}
