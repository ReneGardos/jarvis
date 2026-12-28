// Fanen Tegningssæt: projektets oplysninger, revisioner, alle ark i målestok og filerne (PDF, Excel, IFC) – plus før/efter-spørgsmålet ved store ændringer.
import { sitePlanSVG } from "./cad-plan.js";
import { esc } from "./core.js";
import { addRevision, drawingSet, logEksport, projektOf, setImages, setPdf, setProjekt } from "./tegningssaet.js";
import { planSVGof } from "./arkitekt-plan.js";
import { levelView } from "./levels.js";
import { BILLEDER, fotoScript, VEJR } from "./foto-blender.js";
import { aabnFoto, STR } from "./foto-vis.js";

const FASER = ["Skitseprojekt", "Dispositionsforslag", "Myndighedsprojekt", "Hovedprojekt"];
const slug = (s) => String(s || "projekt").replace(/[^\p{L}\d ._-]/gu, "").trim().slice(0, 50) || "projekt";
let valgt = 0, foto = [], billeder = { key: "", map: null };

const rgbUrl = (im) => { const c = document.createElement("canvas"); c.width = im.w; c.height = im.h; const x = c.getContext("2d"), d = x.createImageData(im.w, im.h); for (let i = 0, j = 0; i < im.rgb.length; i += 3, j += 4) { d.data[j] = im.rgb[i]; d.data[j + 1] = im.rgb[i + 1]; d.data[j + 2] = im.rgb[i + 2]; d.data[j + 3] = 255; } x.putImageData(d, 0, 0); return c.toDataURL("image/jpeg", 0.9); };
async function visBilleder(host, m) {
  const els = [...host.querySelectorAll("image[data-img]")].filter((e) => !e.getAttribute("href")); if (!els.length) return; const key = JSON.stringify([m.walls, m.roof, m.design, m.levels, m.floors, m.wallHeight]);
  if (billeder.key !== key) { await new Promise((r) => setTimeout(r, 30)); const im = await setImages(m, { w: 900 }); billeder = { key, map: new Map([...im].map(([k, v]) => [k, rgbUrl(v)])) }; }
  for (const e of els) { const u = billeder.map.get(e.dataset.img); if (u) e.setAttribute("href", u); }
}

export const fotoValg = { billeder: ["gade", "have", "aften", "stue"], vejr: "klart", kvalitet: "god" };
/** Læg et billede fra fotostudiet i tegningssættet (de fire seneste). */
export function laegFoto(href, titel) { foto = [...foto, { navn: `foto${Date.now()}`, titel, href }].slice(-4); }
const fotoKort = () => `<div class="card as-form as-foto"><h3>Fotorealistiske billeder</h3><p>Billederne regnes her på enheden ud fra din tegning. Det er gratis, og tegningen bliver på enheden. Vil du selv vælge vinklen, så tryk Foto i 3D. Udhuse, solceller, terrasse og trapper på tegningen kommer med. Kortet kender ikke udhusenes højde, så den er skønnet. Træer, bede og gardiner er pynt.</p>
  <fieldset><legend>Billeder</legend>${Object.entries(BILLEDER).map(([k, b]) => `<label><input type="checkbox" data-foto="${k}"${fotoValg.billeder.includes(k) ? " checked" : ""}/> ${b.navn}</label>`).join("")}</fieldset>
  <div class="as-felter"><label class="as-f"><span>Vejr</span><select data-fv="vejr">${Object.entries(VEJR).map(([k, v]) => `<option value="${k}"${k === fotoValg.vejr ? " selected" : ""}>${v}</option>`).join("")}</select></label><label class="as-f"><span>Kvalitet</span><select data-fv="kvalitet">${Object.entries(STR).map(([k, v]) => `<option value="${k}"${k === fotoValg.kvalitet ? " selected" : ""}>${v.navn}</option>`).join("")}</select></label></div>
  <button class="btn" type="button" data-fotolav>Lav billederne</button> <button class="btn sub" type="button" data-facade>Gør facaden flottere</button> <span class="as-fmsg muted" aria-live="polite"></span>
  <details><summary>Endnu bedre billeder på en computer</summary><p>Blender er et gratis program, der laver de flotteste billeder på en Mac eller pc. Regn og sne laves kun på enheden her; i Blender bliver det overskyet.</p><button class="btn sub" type="button" data-fotohent>Hent filen til Blender</button><ol><li>Hent Blender gratis på <a href="https://www.blender.org/download/" target="_blank" rel="noopener">blender.org</a> (version 4.2 eller nyere). Vælg Apple Silicon til din Mac M1.</li><li>Er du på telefonen, så send filen til computeren, fx med AirDrop.</li><li>Åbn Blender, og vælg fanen <b>Scripting</b> øverst.</li><li>Tryk <b>Open</b>, vælg filen, og tryk på afspil-knappen ▶.</li><li>Vent. Blender svarer ikke imens. </li><li>Billederne ligger på skrivebordet i mappen <b>Jarvis billeder</b>.</li></ol></details></div>`;

/** ctx: { get, setModel, toast, download, openViewer, shot, setPane } */
export function renderSaet(host, m, ctx) {
  if (!host) return; if (!m.walls?.length) { host.innerHTML = `<div class="empty">Tegn eller beskriv et hus først – så samler Jarvis tegningssættet.</div>`; return; }
  let S; try { S = drawingSet(m, { foto }); } catch (e) { host.innerHTML = `<div class="empty">Tegningssættet kunne ikke laves: ${esc(e.message)}</div>`; return; }
  valgt = Math.min(valgt, S.ark.length - 1); const P = projektOf(m), felt = (k, l, ph = "") => `<label class="as-f"><span>${l}</span><input data-pf="${k}" value="${esc(P[k])}" placeholder="${esc(ph)}"/></label>`;
  host.innerHTML = `<div class="as-bar"><button class="btn" type="button" data-as="pdf">Hent tegningssæt (PDF)</button><button class="btn sub" type="button" data-as="xlsx">Mængder (Excel)</button><button class="btn sub" type="button" data-as="ifc">BIM (IFC)</button></div>
    <p class="as-msg muted" aria-live="polite">${S.ark.length} ark i A3. Alle tegninger kommer fra den samme model.</p>
    ${S.mangler.length ? `<ul class="as-mangler">${S.mangler.map((t) => `<li>${esc(t)}</li>`).join("")}</ul>` : ""}
    <div class="as-grid"><div class="as-liste" role="listbox" aria-label="Ark">${S.ark.map((a, i) => `<button type="button" role="option" data-ark="${i}" aria-selected="${i === valgt}"><b>${a.nr}</b><span>${esc(a.titel)}</span><small>${a.skala ? `1:${a.skala}` : ""}</small></button>`).join("")}</div>
      <button type="button" class="as-ark" aria-label="Åbn arket i fuld skærm">${S.ark[valgt].svg}</button></div>
    <div class="card as-form"><h3>Projekt</h3><div class="as-felter">${felt("navn", "Projektets navn", "fx Parcelhus Skovvej 4")}${felt("adresse", "Adresse")}${felt("bygherre", "Bygherre")}${felt("nr", "Sagsnummer")}${felt("tegner", "Tegnet af")}<label class="as-f"><span>Fase</span><select data-pf="fase">${FASER.map((f) => `<option${f === P.fase ? " selected" : ""}>${f}</option>`).join("")}</select></label><label class="as-f as-bred"><span>Beskrivelse</span><input data-pf="beskrivelse" value="${esc(P.beskrivelse)}"/></label></div></div>
    ${fotoKort()}
    <div class="card as-form"><h3>Revisioner</h3>${P.revisioner.length ? `<ul class="as-rev">${[...P.revisioner].reverse().map((r) => `<li><b>${esc(r.rev)}</b> ${esc(r.dato)} · ${esc(r.tekst)}</li>`).join("")}</ul>` : `<p class="muted">Ingen revisioner endnu.</p>`}<form class="as-revny"><input aria-label="Hvad er ændret?" placeholder="Hvad er ændret?" required maxlength="80"/><button class="btn sub" type="submit">Ny revision</button></form>
      <button class="btn sub sm" type="button" data-as="foto">Tilføj billede fra 3D</button>${foto.length ? ` <button class="btn ghost sm" type="button" data-as="fotovaek">Fjern ${foto.length} billede${foto.length > 1 ? "r" : ""}</button>` : ""}
      ${P.eksport.length ? `<details><summary>Hentede filer (${P.eksport.length})</summary><ul class="as-rev">${[...P.eksport].reverse().slice(0, 12).map((e) => `<li>${new Date(e.t).toLocaleString("da-DK", { dateStyle: "short", timeStyle: "short" })} · ${esc(e.fil)}${e.rev ? ` · rev. ${esc(e.rev)}` : ""}</li>`).join("")}</ul></details>` : ""}</div>`;
  const msg = (t) => { const e = host.querySelector(".as-msg"); if (e) e.textContent = t; }, igen = () => renderSaet(host, ctx.get(), ctx);
  void visBilleder(host, m);
  host.querySelectorAll("[data-ark]").forEach((b) => (b.onclick = () => { valgt = +b.dataset.ark; host.querySelectorAll("[data-ark]").forEach((x) => x.setAttribute("aria-selected", String(x === b))); host.querySelector(".as-ark").innerHTML = S.ark[valgt].svg; void visBilleder(host, m); }));
  host.querySelector(".as-ark").onclick = () => ctx.openViewer(host.querySelector(".as-ark svg").outerHTML, S.ark[valgt].title);
  host.querySelectorAll("[data-pf]").forEach((i) => (i.onchange = () => { ctx.setModel(setProjekt(ctx.get(), { [i.dataset.pf]: i.value.trim() })); igen(); }));
  host.querySelector(".as-revny").onsubmit = (e) => { e.preventDefault(); ctx.setModel(addRevision(ctx.get(), e.target.querySelector("input").value.trim())); igen(); };
  host.querySelectorAll("[data-foto]").forEach((i) => (i.onchange = () => { fotoValg.billeder = [...host.querySelectorAll("[data-foto]:checked")].map((x) => x.dataset.foto); }));
  host.querySelectorAll("[data-fv]").forEach((i) => (i.onchange = () => { fotoValg[i.dataset.fv] = i.value; }));
  host.querySelector("[data-fotolav]").onclick = () => { const ud = host.querySelector(".as-fmsg"); if (!fotoValg.billeder.length) { ud.textContent = "Vælg mindst ét billede."; return; } ud.textContent = ""; const p = projektOf(ctx.get()); void aabnFoto(ctx.get(), { ...fotoValg, navn: p.navn || p.adresse || "Hus" }, { toast: ctx.toast, iSaet: (u, t) => { laegFoto(u, t); igen(); } }); };
  // Vinduerne sat, som en arkitekt ville gøre det – altid med før og efter, og først når der trykkes ja
  host.querySelector("[data-facade]").onclick = async () => { const ud = host.querySelector(".as-fmsg"), nu = ctx.get(); try { const O = await import("./arkitekt-ord.js"), r = O.udfoer(nu, [{ op: "facade_arkitekt" }]); if (!r.changed) { ud.textContent = r.fejl.join(" "); return; } ud.textContent = ""; spoerg(nu, r.m, r.gjort.join(" "), O.forskel(nu, r.m).linjer, () => { ctx.setModel(r.m); igen(); ctx.toast?.("Vinduerne er sat om"); }); } catch (e) { ud.textContent = e.message; } };
  host.querySelector("[data-fotohent]").onclick = async (e) => {
    const b = e.currentTarget, ud = host.querySelector(".as-fmsg"); if (!fotoValg.billeder.length) { ud.textContent = "Vælg mindst ét billede."; return; } b.disabled = true; ud.textContent = "Laver filen …";
    try { const p = projektOf(ctx.get()), nv = slug(p.navn || p.adresse || "jarvis-projekt"), r = await fotoScript(ctx.get(), { ...fotoValg, navn: nv }); ctx.download(`${nv} - Blender.py`, r.py, "text/x-python"); ctx.setModel(logEksport(ctx.get(), `${nv} - Blender.py`)); ud.textContent = `Filen er hentet med ${r.billeder.length} billede${r.billeder.length === 1 ? "" : "r"}.${r.mangler.length ? ` Mangler: ${r.mangler.join("; ")}.` : ""}`; host.querySelector(".as-foto details").open = true; }
    catch (err) { ud.textContent = `Filen kunne ikke laves: ${err.message}`; } b.disabled = false;
  };
  const gem = async (b, fil, type, f) => { b.disabled = true; msg("Laver filen …"); try { const data = await f(ctx.get()); ctx.download(fil, data, type); ctx.setModel(logEksport(ctx.get(), fil)); igen(); host.querySelector(".as-msg").textContent = `${fil} er hentet.`; } catch (e) { b.disabled = false; msg(`Filen kunne ikke laves: ${e.message}`); } }, navn = slug(P.navn || P.adresse || "jarvis-projekt");
  host.querySelectorAll("[data-as]").forEach((b) => (b.onclick = async () => {
    const k = b.dataset.as;
    if (k === "pdf") return gem(b, `${navn} - tegningssaet.pdf`, "application/pdf", async (mm) => (await setPdf(mm, { foto })).pdf);
    if (k === "xlsx") return gem(b, `${navn} - maengder.xlsx`, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", async (mm) => (await import("./xlsx.js")).projectXlsx(mm));
    if (k === "ifc") return gem(b, `${navn}.ifc`, "application/x-step", async (mm) => (await import("./bim.js")).toBIM(mm));
    if (k === "fotovaek") { foto = []; return igen(); }
    if (k === "foto") { const u = ctx.shot(); if (!u) return ctx.toast("Åbn 3D først, og find den vinkel, du vil have"); foto = [...foto, { navn: `foto${foto.length}`, titel: `Visualisering ${foto.length + 1}`, href: u }].slice(-4); valgt = 99; igen(); ctx.toast("Billedet er lagt i sættet"); }
  }));
}

/** Vis før og efter, og udfør først ved ja. onJa kaldes ved ja. */
export function spoerg(a, b, tekst, linjer, onJa) {
  document.getElementById("arkSpoerg")?.remove(); const ov = document.createElement("div"); ov.id = "arkSpoerg"; ov.className = "cad-ov"; const foer = document.activeElement, have = JSON.stringify(a.walls) === JSON.stringify(b.walls) && JSON.stringify(a.site || null) !== JSON.stringify(b.site || null), sal = b.levels?.[1]?.walls && ((a.floors || 1) < 2 || JSON.stringify(a.levels?.[1]?.walls) !== JSON.stringify(b.levels[1].walls)) && (b.floors || 1) > 1;
  ov.innerHTML = `<div class="cad-ovbox" role="dialog" aria-modal="true" aria-label="Skal ændringen udføres?"><div class="cad-ovhead"><b>Skal ændringen udføres?</b></div><div class="cad-ovbody"><p>${esc(tekst)}</p><div class="as-fe">${sal ? `<figure>${planSVGof(b, a)}<figcaption>Stueplan med trappe</figcaption></figure><figure>${planSVGof(levelView(b, 1))}<figcaption>Ny 1. sal</figcaption></figure>` : have ? `<figure>${sitePlanSVG(a)}<figcaption>Før</figcaption></figure><figure>${sitePlanSVG(b)}<figcaption>Efter</figcaption></figure>` : `<figure>${planSVGof(a)}<figcaption>Før</figcaption></figure><figure>${planSVGof(b, a)}<figcaption>Efter</figcaption></figure>`}</div>${linjer.length ? `<table class="as-diff"><tbody>${linjer.map((l) => `<tr><th>${esc(l.navn)}</th><td>${esc(l.foer)}</td><td>${esc(l.efter)}</td></tr>`).join("")}</tbody></table>` : ""}<div class="as-knap"><button class="btn ghost" type="button" data-nej>Annuller</button><button class="btn" type="button" data-ja>Udfør ændringen</button></div></div></div>`;
  const luk = () => { ov.remove(); removeEventListener("keydown", tast, true); foer?.focus?.(); }, tast = (e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); luk(); } }; addEventListener("keydown", tast, true);
  ov.addEventListener("click", (e) => { if (e.target === ov || e.target.closest("[data-nej]")) luk(); if (e.target.closest("[data-ja]")) { luk(); onJa(); } }); document.body.appendChild(ov); ov.querySelector("[data-ja]").focus();
}
