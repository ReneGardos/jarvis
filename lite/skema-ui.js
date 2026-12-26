// Skærmene til skemaer, vægopslag og "Hvad vil du tegne?". Regnearbejdet ligger i skema.js, vaegopslag.js og objekt.js.
import * as S from "./skema.js";
import * as V from "./vaegopslag.js";
import * as O from "./objekt.js";
import { finishOf, roomsOf } from "./finishes.js";

const esc = (t) => String(t ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const CSS = `
.sk-h { margin: 0 0 4px; font-size: 19px; } .sk-sub { margin: 0 0 12px; font-size: 13.5px; line-height: 1.45; color: var(--muted); }
.sk-tabs { display: flex; gap: 6px; overflow-x: auto; scrollbar-width: none; margin-bottom: 10px; } .sk-tabs::-webkit-scrollbar { display: none; }
.sk-tabs button { flex: 0 0 auto; min-height: 42px; padding: 9px 14px; border-radius: 999px; border: 1px solid var(--line); background: var(--panel2); color: var(--muted); font: 650 13.5px Inter, system-ui, sans-serif; cursor: pointer; }
.sk-tabs button[aria-selected="true"] { background: var(--accent); color: #04121a; border-color: transparent; }
.sk-bar { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; padding: 10px; margin-bottom: 10px; border: 1px solid var(--accent); border-radius: 14px; background: rgba(64, 224, 255, .08); position: sticky; top: 0; z-index: 3; backdrop-filter: blur(12px); } .sk-bar b { flex: 1 0 100%; font-size: 14px; }
.sk-bar select, .sk-bar input { flex: 1 1 110px; min-width: 0; min-height: 42px; padding: 8px; border-radius: 10px; border: 1px solid var(--line); background: var(--panel); color: var(--text); font: inherit; font-size: 16px; } .sk-bar .btn { min-height: 42px; }
.sk-wrap { overflow-x: auto; border: 1px solid var(--line); border-radius: 14px; background: var(--panel2); -webkit-overflow-scrolling: touch; } .sk-t { border-collapse: collapse; font-size: 13.5px; width: 100%; }
.sk-t th { position: sticky; top: 0; text-align: left; font-size: 11.5px; font-weight: 650; color: var(--muted); padding: 9px 8px; white-space: nowrap; border-bottom: 1px solid var(--line); background: var(--panel2); }
.sk-t td { padding: 4px 6px; border-bottom: 1px solid var(--line); white-space: nowrap; } .sk-t tr:last-child td { border-bottom: 0; } .sk-t tr.paa td { background: rgba(64, 224, 255, .1); }
.sk-t td input:not([type=checkbox]), .sk-t td select { width: 100%; min-width: 78px; min-height: 40px; padding: 6px 8px; border-radius: 8px; border: 1px solid transparent; background: transparent; color: var(--text); font: inherit; font-size: 16px; } .sk-t td select { min-width: 128px; } .sk-t td input[data-a=tekst] { min-width: 150px; }
.sk-t td input:hover, .sk-t td select:hover { border-color: var(--line); } .sk-t td input:focus, .sk-t td select:focus { border-color: var(--accent); background: var(--panel); outline: none; }
.sk-t input[type=checkbox] { width: 22px; height: 22px; accent-color: var(--accent); margin: 8px; } .sk-t .nr { font-weight: 700; } .sk-vis { min-height: 40px; min-width: 44px; border: 0; background: none; color: var(--accent); cursor: pointer; font-size: 17px; }
.sk-note { font-size: 12.5px; color: var(--muted); line-height: 1.45; margin: 10px 2px 0; }
.vo-grid { display: grid; gap: 12px; grid-template-columns: repeat(auto-fit, minmax(min(100%, 330px), 1fr)); } .vo-grid figure { margin: 0; border-radius: 14px; overflow: hidden; background: #fff; border: 1px solid var(--line); cursor: zoom-in; } .vo-grid svg { display: block; width: 100%; height: auto; } .vo-grid figcaption { padding: 8px 12px 10px; font-size: 12.5px; color: #444; background: #fff; }
.ov-maal { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin: 4px 0 14px; } .ov-maal label { font-size: 12px; color: var(--muted); } .ov-maal input { width: 100%; margin-top: 4px; min-height: 44px; padding: 8px 10px; border-radius: 10px; border: 1px solid var(--line); background: var(--panel); color: var(--text); font: inherit; font-size: 16px; }
.ov-g { font-size: 12px; font-weight: 650; color: var(--muted); margin: 10px 0 6px; } .ov-v { display: grid; grid-template-columns: repeat(auto-fill, minmax(104px, 1fr)); gap: 8px; } .ov-v button { min-height: 48px; padding: 8px 6px; border-radius: 12px; border: 1px solid var(--line); background: var(--panel2); color: var(--text); font: 600 13px Inter, system-ui, sans-serif; cursor: pointer; } .ov-v button[aria-pressed="true"] { border-color: var(--accent); background: rgba(64, 224, 255, .14); }
.ov-ok { width: 100%; min-height: 50px; margin-top: 14px; border: 0; border-radius: 14px; background: var(--accent); color: #04121a; font: 700 15.5px Inter, system-ui, sans-serif; cursor: pointer; }
`;
let cssIn = false; const css = () => { if (cssIn) return; cssIn = true; const s = document.createElement("style"); s.textContent = CSS; document.head.appendChild(s); };
let skema = "aabninger", valgte = new Set(), rumValg = "", masse = { felt: "", v: "" };

const faner = (m) => `<div class="sk-tabs" role="tablist">${Object.entries(S.SKEMAER).map(([k, s]) => `<button type="button" role="tab" data-s="${k}" aria-selected="${k === skema}">${s.navn} (${m?.walls?.length ? S.raekker(m, k).length : 0})</button>`).join("")}<button type="button" role="tab" data-s="styk" aria-selected="${skema === "styk"}">Stykliste</button></div>`;
/** Åbn Skemaer på en bestemt fane næste gang (fx "styk" fra en komponent). */
export const vaelgSkema = (k) => { skema = k; };
function visStyk(host, m, api) {
  host.innerHTML = `<h3 class="sk-h">Skemaer</h3><p class="sk-sub">Alt på tegningen i tabeller.</p>${faner(m)}<div data-styk></div>`;
  host.querySelectorAll("[data-s]").forEach((b) => (b.onclick = () => { skema = b.dataset.s; valgte.clear(); masse = { felt: "", v: "" }; renderSkema(host, api.get(), api); }));
  const f = host.querySelector('[data-s="styk"]'), rk = f.parentElement; rk.scrollLeft = f.offsetLeft - rk.offsetLeft - 20;
  import("./stykliste-ui.js").then((U) => { const h = host.querySelector("[data-styk]"); if (h) U.visStykliste(h, api.hele?.() || api.get(), api); });
}
/** api: { get, hele, apply(model, besked) → bool, toast, download, print(html), openViewer(svg, titel), vis(id, skema) } */
export function renderSkema(host, m, api) {
  if (!host) return; css(); if (skema === "styk") return visStyk(host, m, api); if (!m?.walls?.length) { host.innerHTML = `<div class="empty">Tegn noget først – så står det her i skemaer.</div>`; return; }
  const K = S.SKEMAER[skema].kol, R = S.raekker(m, skema); valgte = new Set([...valgte].filter((id) => R.some((r) => r.id === id)));
  const rul = host.querySelector(".sk-wrap")?.scrollLeft || 0, retbar = K.filter((k) => k.art !== "vis" && !(skema === "rum" && k.k === "navn")), F = retbar.find((k) => k.k === masse.felt) || retbar[0], opts = (o, v) => o.map(([k, n]) => `<option value="${esc(k)}"${k === v ? " selected" : ""}>${esc(n)}</option>`).join("");
  const alleArt = [...new Set(R.filter((r) => valgte.has(r.id)).map((r) => r.art))], vl = F?.k === "style" ? R.find((r) => valgte.has(r.id))?.stilvalg || [] : F?.valg;
  const felt = (r, k) => { const v = r[k.k], d = `data-id="${esc(r.id)}" data-k="${k.k}" aria-label="${esc(k.navn)}, ${esc(r.nr || r.navn)}"`; if (k.art === "vis") return `<td class="${k.k === "nr" ? "nr" : ""}">${esc(v)}</td>`; if (["slag", "hs", "vend"].includes(k.k) && r.art === "window") return "<td></td>"; if (k.art === "valg") return `<td><select ${d}>${opts(k.k === "style" ? r.stilvalg : k.valg, v)}</select></td>`; return `<td><input ${d} data-a="${k.art}" ${k.art === "tal" ? 'type="number" inputmode="numeric" step="10"' : 'type="text" maxlength="60"'} value="${esc(v)}"></td>`; };
  host.innerHTML = `<h3 class="sk-h">Skemaer</h3><p class="sk-sub">Alt på tegningen i tabeller. Ret et felt, så ændres tegningen. Sæt flueben ved flere, og ret dem på én gang.</p>
    ${faner(m)}
    ${valgte.size ? `<div class="sk-bar"><b>${valgte.size} valgt</b><select data-m="felt" aria-label="Felt">${retbar.map((k) => `<option value="${k.k}"${k === F ? " selected" : ""}>${k.navn}</option>`).join("")}</select>${F.art === "valg" ? `<select data-m="v" aria-label="Ny værdi">${opts(vl, masse.v)}</select>` : `<input data-m="v" aria-label="Ny værdi" ${F.art === "tal" ? 'type="number" inputmode="numeric" placeholder="mm"' : 'type="text"'} value="${esc(masse.v)}">`}<button type="button" class="btn sm" data-m="ok">Ret alle valgte</button>${skema !== "rum" ? `<button type="button" class="btn danger sm" data-m="slet">Slet</button>` : ""}</div>` : ""}
    ${R.length ? `<div class="sk-wrap"><table class="sk-t"><thead><tr><th><input type="checkbox" data-alle aria-label="Vælg alle"${valgte.size === R.length ? " checked" : ""}></th>${K.map((k) => `<th>${k.navn}</th>`).join("")}<th></th></tr></thead><tbody>${R.map((r) => `<tr class="${valgte.has(r.id) ? "paa" : ""}"><td><input type="checkbox" data-v="${esc(r.id)}" aria-label="Vælg ${esc(r.nr || r.navn)}"${valgte.has(r.id) ? " checked" : ""}></td>${K.map((k) => felt(r, k)).join("")}<td><button type="button" class="sk-vis" data-vis="${esc(r.id)}" aria-label="Vis ${esc(r.nr || r.navn)} på planen">⌖</button></td></tr>`).join("")}</tbody></table></div>` : `<div class="empty">Ingen endnu.</div>`}
    <p class="sk-note">Mål i mm. ⌖ viser delen på planen. <button type="button" class="btn sub sm" data-csv>Hent som CSV (Excel)</button></p>`;
  void alleArt; const w = host.querySelector(".sk-wrap"); if (w) w.scrollLeft = rul;
  const igen = () => renderSkema(host, api.get(), api);
  host.querySelectorAll("[data-s]").forEach((b) => (b.onclick = () => { skema = b.dataset.s; valgte.clear(); masse = { felt: "", v: "" }; igen(); }));
  host.querySelectorAll("[data-id]").forEach((f) => (f.onchange = () => { try { api.apply(S.ret(api.get(), skema, f.dataset.id, f.dataset.k, f.value)); } catch (e) { api.toast("⚠️ " + e.message); } igen(); }));
  host.querySelectorAll("[data-v]").forEach((c) => (c.onchange = () => { c.checked ? valgte.add(c.dataset.v) : valgte.delete(c.dataset.v); igen(); }));
  const alle = host.querySelector("[data-alle]"); if (alle) alle.onchange = () => { valgte = alle.checked ? new Set(R.map((r) => r.id)) : new Set(); igen(); };
  const q = (k) => host.querySelector(`[data-m="${k}"]`);
  if (valgte.size) { q("felt").onchange = () => { masse = { felt: q("felt").value, v: "" }; igen(); }; q("v").onchange = () => { masse.v = q("v").value; };
    q("ok").onclick = () => { const v = q("v").value; masse = { felt: F.k, v }; const r = S.retFlere(api.get(), skema, [...valgte], F.k, v); if (r.ok) api.apply(r.m); api.toast(`${r.ok} rettet${r.fejl.length ? ` – ${r.fejl[0]}` : ""}`); igen(); };
    if (q("slet")) q("slet").onclick = () => { try { const n = valgte.size; api.apply(S.sletFlere(api.get(), skema, [...valgte])); valgte.clear(); api.toast(`${n} slettet – fortryd under Plan`); } catch (e) { api.toast("⚠️ " + e.message); } igen(); }; }
  host.querySelectorAll("[data-vis]").forEach((b) => (b.onclick = () => api.vis(b.dataset.vis)));
  host.querySelector("[data-csv]").onclick = () => api.download(`${skema}.csv`, "\ufeff" + S.csv(api.get(), skema), "text/csv");
}

/** Vægopslag for ét rum. api: { openViewer(svg), download, print(html), toast } */
export function renderOpslag(host, m, api) {
  if (!host) return; css(); const rooms = m?.walls?.length ? roomsOf(m) : []; if (!rooms.length) { host.innerHTML = `<div class="empty">Der er ingen lukkede rum på tegningen endnu.</div>`; return; }
  const pri = rooms.find((r) => /bad|toilet/i.test(r.name)) || rooms.find((r) => /køkken/i.test(r.name)) || rooms[0], r = rooms.find((q) => q.name === rumValg) || pri, vink = r.rects?.length > 1, svgs = V.SIDER.map(([s]) => [s, V.opslagSVG(m, r, s)]);
  host.innerHTML = `<div class="kl-bar"><select id="voRum" class="btn sub sm" aria-label="Rum">${rooms.map((q) => `<option${q === r ? " selected" : ""}>${esc(q.name)}</option>`).join("")}</select><button class="btn sm" type="button" id="voPrint">Udskriv</button><button class="btn sub sm" type="button" id="voSvg">Hent SVG</button>
    <p class="kl-note">Hver væg set inde fra rummet, i mm. Vægbeklædning: ${esc(finishOf(m, r.name).V.navn)} – skift den under Design → Indretning.${vink ? " Rummet har et hjørne, der går ind; opslaget viser de yderste vægge." : ""}</p></div>
    <div class="vo-grid">${svgs.map(([s, g]) => `<figure data-vo="${s}">${g}${V.fliseTekst(m, r, s) ? `<figcaption>${V.fliseTekst(m, r, s)}</figcaption>` : ""}</figure>`).join("")}</div>`;
  host.querySelector("#voRum").onchange = (e) => { rumValg = e.target.value; renderOpslag(host, m, api); };
  host.querySelectorAll("[data-vo]").forEach((f) => (f.onclick = () => api.openViewer(svgs.find(([s]) => s === f.dataset.vo)[1])));
  host.querySelector("#voSvg").onclick = () => svgs.forEach(([s, g]) => api.download(`vaegopslag-${r.name}-${s}.svg`.replace(/[^\p{L}\d.-]+/gu, "-"), g, "image/svg+xml"));
  host.querySelector("#voPrint").onclick = () => api.print(`<h2>${esc(r.name)} – vægopslag</h2>${svgs.map(([s, g]) => `<div style="page-break-inside:avoid;margin:0 0 8mm">${g}<p>${V.fliseTekst(m, r, s)}</p></div>`).join("")}`);
}

/** Vælgeren "Hvad vil du tegne?" som HTML + opførsel. ok(type, maal) når der trykkes Tegn. */
export function vaelger(ov, ok) {
  css(); let type = "badevaerelse"; const std = (k) => (O.INDE[k] || O.UDE[k])?.maal || (k === "lejlighed" ? [9000, 8000] : [14000, 9000]), m = (v) => String(v / 1000).replace(".", ","), q = (s) => ov.querySelector(s);
  const tal = (el) => { const v = Number(String(el.value).replace(",", ".")); return Number.isFinite(v) && v > 0 ? Math.round(v < 100 ? v * 1000 : v) : 0; };
  const mal = () => { ov.querySelectorAll("[data-t]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.t === type))); const s = std(type); q("#ovB").value = m(s[0]); q("#ovD").value = m(s[1]); q("#ovH").value = ""; q("#ovH").placeholder = m(O.UDE[type]?.hoejde || 2500); q("#ovTxt").textContent = O.UDE[type] || type === "hus" ? "Udvendige mål i meter." : "Indvendige mål i meter."; q(".ov-ok").textContent = `Tegn ${O.navnOf(type).toLowerCase()}`; };
  ov.querySelectorAll("[data-t]").forEach((b) => (b.onclick = () => { type = b.dataset.t; mal(); })); mal();
  q(".ov-ok").onclick = () => ok(type, { b: tal(q("#ovB")), d: tal(q("#ovD")), ...(tal(q("#ovH")) ? { h: tal(q("#ovH")) } : {}) });
}
export const vaelgerHTML = () => { css(); return `${O.VALG.map(([g, l]) => `<div class="ov-g">${g}</div><div class="ov-v">${l.map((k) => `<button type="button" data-t="${k}" aria-pressed="false">${O.navnOf(k)}</button>`).join("")}</div>`).join("")}
  <div class="ov-g" id="ovTxt"></div><div class="ov-maal"><label>Bredde (m)<input id="ovB" inputmode="decimal"></label><label>Dybde (m)<input id="ovD" inputmode="decimal"></label><label>Højde (m)<input id="ovH" inputmode="decimal"></label></div>
  <button type="button" class="ov-ok">Tegn</button><p class="sk-note">Du kan også skrive eller sige det: "tegn et badeværelse på 2,4 x 2,5 m med badekar og to vaske". Den tegning, du har åben, bliver liggende under Projekter.</p>`; };
