// Det store Webstudie-kort øverst i Værktøjer (Mere) og i chattens +-menu. Det er ikke en del af den menu, man selv indretter,
// så det kan hverken være skjult eller ligge langt nede. Hver type åbner Webstudiets forside med typen valgt.
export const WEB_KINDS = [["side", "Hjemmeside"], ["app", "App"], ["spil", "Spil"], ["program", "Program"]];
const WORDS = "webstudie webstudio web website hjemmeside hjemmesider app apps spil program programmer kode github landingsside webshop byg udgiv";

/** Passer søgningen på Webstudiet? Tom søgning = ja. Hvert ord skal være begyndelsen på et af ordene. Ren funktion. */
export function webMatches(q) {
  return String(q || "").trim().toLowerCase().split(/\s+/).filter(Boolean).every((w) => WORDS.split(" ").some((x) => x.startsWith(w)));
}

/** attr: knappens attribut – "data-tool" i Værktøjer, "data-web" i +-menuen. */
export function webCard(attr = "data-tool") {
  return `<section class="web-card" aria-label="Webstudie">
    <button class="wc-main" type="button" ${attr}="code"><span class="wc-ic"><svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 5h18v14H3zM3 9h18M10 12.5 8 14.5l2 2M14 12.5l2 2-2 2"/></svg></span>
      <span class="wc-t"><b>Webstudie</b><small>Lav hjemmesider, apps, spil og programmer</small></span><span class="wc-go" aria-hidden="true">›</span></button>
    <div class="wc-kinds">${WEB_KINDS.map(([k, l]) => `<button type="button" ${attr}="code" data-kind="${k}">${l}</button>`).join("")}</div>
  </section>`;
}
