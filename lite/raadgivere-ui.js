// Siden Rådgivere: stil et spørgsmål til dem alle, eller find én, læs hvordan han eller hun tænkte, og spørg ind til det.
import { esc, save, state, toast } from "./core.js";
import { ic } from "./icons.js";
import { KATEGORIER, PERSONER } from "./knowledge/raadgivere.js";
import { emneNavn, soeg, trinFor } from "./raadgivere.js";

let q = "", kat = "", aaben = "";
/** Åbn siden med en bestemt person foldet ud (fra knappen under et svar). */
export const visPerson = (id) => { aaben = id; q = ""; kat = ""; };
const spoerg = (t) => dispatchEvent(new CustomEvent("jarvis:ask", { detail: t }));
const favs = () => (state.settings.raadFav ||= []);

function kort(p) {
  const f = favs().includes(p.id), link = (u, t) => `<a href="${esc(u)}" target="_blank" rel="noopener noreferrer">${t}</a>`;
  return `<details class="card rg-p" data-p="${p.id}"${aaben === p.id ? " open" : ""}><summary><span><b>${esc(p.navn)}</b><small>${esc(p.hvem)} · ${esc(p.aar)}</small></span></summary>
    <p class="rg-h"><b>Sådan tænker Jarvis med metoden</b></p><ol class="rg-t">${trinFor(p.id).map((x) => `<li>${esc(x)}</li>`).join("")}</ol>
    <p class="rg-h"><b>Hovedtanker</b></p><ul class="rg-t">${p.tanker.map((k) => `<li>${esc(k.t)}<small>${k.emner.map((e) => esc(emneNavn(e))).join(" · ")}</small></li>`).join("")}</ul>
    <p class="rg-v"><b>Bygger på:</b> ${p.vaerker.map(esc).join(", ")}</p>${p.obs ? `<p class="rg-v"><b>Forbehold:</b> ${esc(p.obs)}</p>` : ""}
    <p class="rg-l">${[p.laes && link(p.laes, "Læs teksterne gratis"), p.wq && link("https://en.wikiquote.org/wiki/" + encodeURIComponent(p.wq.replaceAll(" ", "_")), "Udsagn med kilde"), link(p.wiki, "Wikipedia")].filter(Boolean).join("")}</p>
    <form class="rg-ask" data-ask="${p.id}"><input aria-label="Spørgsmål om ${esc(p.navn)}" placeholder="Din sag eller dit spørgsmål" /><button class="btn sm" type="submit">Spørg</button></form>
    <button class="btn sm sub" data-fav="${p.id}" type="button" aria-pressed="${f}">${ic("pushpin", 14)} ${f ? "Favorit – bruges oftere" : "Brug oftere"}</button></details>`;
}
export function renderRaad(view) {
  view.innerHTML = `<div class="rg"><h1>Rådgivere</h1>
    <p class="muted">${PERSONER.length} store forretningsfolk og tænkere. Jarvis tænker med deres metoder, når du beder om et råd, og svarer som sig selv. Alt er skrevet med egne ord, ikke citater.</p>
    <form class="card rg-alle" id="rgAlle"><label for="rgQ"><b>Spørg dem alle</b></label><textarea id="rgQ" rows="3" placeholder="Fx: Skal jeg ansætte min første medarbejder nu eller vente?"></textarea><button class="btn" type="submit">Spørg rådgiverne</button></form>
    <label class="rg-auto"><input type="checkbox" id="rgAuto"${state.settings.raad !== false ? " checked" : ""}/> Brug dem selv i chatten, når jeg beder om et råd</label>
    <input id="rgS" type="search" aria-label="Søg i rådgivere" placeholder="Søg navn, bog eller emne" value="${esc(q)}"/>
    <div class="segment" id="rgK" role="group" aria-label="Vis">${[["", "Alle"], ["fav", "Favoritter"], ...KATEGORIER].map(([id, n]) => `<button type="button" data-k="${id}" class="${kat === id ? "on" : ""}" aria-pressed="${kat === id}">${n}</button>`).join("")}</div>
    <div id="rgL"></div></div>`;
  const L = view.querySelector("#rgL"), tegn = () => { const l = soeg(q, kat, favs()); L.innerHTML = l.length ? l.map(kort).join("") : `<p class="muted">${kat === "fav" && !q ? "Ingen favoritter endnu. Åbn en person, og tryk Brug oftere." : "Ingen passer på det. Prøv et andet ord."}</p>`; };
  tegn();
  if (aaben) { const el = L.querySelector(`[data-p="${aaben}"]`); aaben = ""; setTimeout(() => el?.scrollIntoView({ block: "start" }), 60); }
  view.querySelector("#rgS").oninput = (e) => { q = e.target.value; tegn(); };
  view.querySelector("#rgAuto").onchange = (e) => { state.settings.raad = e.target.checked; save("settings"); toast(e.target.checked ? "Rådgiverne er med i chatten" : "Rådgiverne bruges kun, når du spørger til dem"); };
  view.querySelector("#rgK").onclick = (e) => { const b = e.target.closest("[data-k]"); if (!b) return; kat = b.dataset.k; view.querySelectorAll("#rgK button").forEach((x) => { x.classList.toggle("on", x === b); x.setAttribute("aria-pressed", x === b); }); tegn(); };
  view.querySelector("#rgAlle").onsubmit = (e) => { e.preventDefault(); const t = view.querySelector("#rgQ").value.trim(); if (!t) return toast("Skriv, hvad du vil have råd om"); spoerg("Spørg rådgiverne: " + t); };
  L.addEventListener("submit", (e) => { e.preventDefault(); const f = e.target.closest("[data-ask]"), p = PERSONER.find((x) => x.id === f?.dataset.ask), t = f?.querySelector("input").value.trim(); if (!p) return; spoerg(t ? `Tænk som ${p.navn} om dette: ${t}` : `Hvordan tænkte ${p.navn}, og hvad kan jeg bruge det til?`); });
  L.addEventListener("click", (e) => { const b = e.target.closest("[data-fav]"); if (!b) return; const id = b.dataset.fav, a = favs(), i = a.indexOf(id); if (i < 0) a.push(id); else a.splice(i, 1); save("settings"); if (kat === "fav") tegn(); else b.closest("details").outerHTML = kort(PERSONER.find((p) => p.id === id)).replace("<details ", "<details open "); });
}
