// Panelerne til det frit tegnede: egenskaber for den valgte del, egne lag og egne komponenter. Regnearbejdet ligger i detalje.js.
import * as D from "./detalje.js";
import { symbolSVG } from "./cad-items.js";

const esc = (t) => String(t ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const opt = (o, v) => o.map(([k, n]) => `<option value="${esc(k)}"${String(k) === String(v) ? " selected" : ""}>${esc(n)}</option>`).join("");
const tal = (navn, k, v, x = "") => `<label>${navn}<input data-d="${k}" type="number" inputmode="numeric" step="10" value="${Math.round(v)}" ${x}></label>`;
/** Felterne for en tegnet del (eller for det næste, der tegnes, når e ikke har punkter). */
const stilFelter = (m, e) => `<label>Farve<select data-d="farve">${opt([["", "Som laget"], ...Object.entries(D.FARVER).map(([k, f]) => [k, f[0]])], e.farve || "")}</select></label>${e.k === "note" ? "" : `<label>Streg<select data-d="stil">${opt(Object.entries(D.STILE), e.stil || "fuld")}</select></label>`}<label>Tykkelse<select data-d="tyk">${opt(D.TYKKELSER.map((t) => [t, `${String(t).replace(".", ",")} mm`]), e.tyk || 0.25)}</select></label><label>Lag<select data-d="lag">${opt(D.lagAf(m).map((l) => [l.navn, l.navn]), e.lag || D.STD_LAG)}</select></label>`;
const moenster = (e) => `<label>Mønster<select data-d="moenster">${opt(Object.entries(D.MOENSTRE), e.moenster || "skraa")}</select></label>${tal("Afstand (mm)", "afst", e.afst || 200, 'min="20"')}`;
const luk = `<button type="button" class="pe-x" data-close aria-label="Luk">✕</button>`;

/** Panel for den valgte del. api: { ret(patch), gør(fn, besked), vaelg(id), ryd() } */
export function detaljePanel(box, m, id, api) {
  const e = (m.detalje || []).find((q) => q.id === id); if (!e) { box.innerHTML = ""; return; } const L = e.k === "linje" ? D.linjeMaal(e) : null, b = D.boks(e), laast = D.laast(m, id);
  const maal = e.k === "linje" ? (e.pts.length === 2 ? tal("Længde", "l", L.l) + tal("Vinkel (°)", "v", L.v, 'max="360"') : `<label>Samlet længde<input disabled value="${L.l} mm"></label>`) : e.k === "rekt" ? tal("Bredde", "rw", b.x1 - b.x0) + tal("Dybde", "rd", b.y1 - b.y0) : e.k === "cirkel" ? tal("Diameter", "dia", e.r * 2) : "";
  box.innerHTML = `<div class="pe-panel">${luk}<div class="row"><b class="grow">${D.NAVN[e.k]}${laast ? " 🔒" : ""}</b><button class="btn ghost sm" data-k="kopi" type="button">Kopiér</button>${e.k === "note" ? "" : `<button class="btn ghost sm" data-k="drej" type="button">Drej 90°</button>`}<button class="btn danger sm" data-k="slet" type="button">Slet</button></div>
    ${laast ? `<p class="muted pe-hint">Laget er låst. Lås det op under Lag for at rette.</p>` : `${e.k === "note" ? `<label class="pe-style">Tekst<textarea data-id="${esc(id)}" data-t="1" rows="2" maxlength="300">${esc(e.tekst || "")}</textarea></label>` : ""}
    <div class="pe-fields">${maal}${e.k === "skravering" ? moenster(e) : ""}${e.k === "note" ? `<label>Skrift på papir<select data-d="fs">${opt([1.8, 2.5, 3.5, 5].map((v) => [v, `${String(v).replace(".", ",")} mm`]), e.fs || 2.5)}</select></label>` : ""}${stilFelter(m, e)}</div>
    <p class="muted pe-hint">Træk delen for at flytte den, og de runde greb for at rette punkterne.</p>`}</div>`;
  const q = (k) => box.querySelector(`[data-k="${k}"]`); q("kopi").onclick = () => api.gør((mm) => { const r = D.kopierDetalje(mm, id); api.vaelg(r.id); return r.m; }, "Kopieret"); if (q("drej")) q("drej").onclick = () => api.gør((mm) => D.drejDetalje(mm, id)); q("slet").onclick = () => api.gør((mm) => { const n = D.sletDetalje(mm, id); api.ryd(); return n; }, "Slettet");
  box.querySelectorAll("[data-d]").forEach((f) => (f.onchange = () => { const k = f.dataset.d, v = f.value;
    if (k === "l" || k === "v") return api.gør((mm) => D.saetLinje(mm, id, { [k]: +v })); if (k === "dia") return api.gør((mm) => D.retDetalje(mm, id, { r: Math.max(5, Math.round(+v / 2)) })); if (k === "rw" || k === "rd") return api.gør((mm) => D.retDetalje(mm, id, { pts: [[b.x0, b.y0], [b.x0 + (k === "rw" ? Math.max(5, +v) : b.x1 - b.x0), b.y0 + (k === "rd" ? Math.max(5, +v) : b.y1 - b.y0)]] }));
    const p = { [k]: ["tyk", "fs", "afst"].includes(k) ? Math.max(k === "afst" ? 20 : 0.1, +v) : k === "stil" && v === "fuld" ? "" : v }; api.ret(p); }));
  const t = box.querySelector("textarea"); if (t) t.onblur = () => { t.onblur = null; delete t.dataset.id; if (t.value.trim() !== (e.tekst || "")) api.ret({ tekst: t.value.trim() || "Note" }); }; if (t && api.skriv) { api.skriv = false; t.focus(); t.select(); }
}
/** Panel, mens man tegner: stil for det næste. */
export function naestePanel(box, m, stil, k, ret) { box.innerHTML = `<div class="pe-panel">${luk}<div class="row"><b class="grow">${D.NAVN[k]} – udseende</b></div><div class="pe-fields">${k === "skravering" ? moenster(stil) : ""}${stilFelter(m, { ...stil, k })}</div></div>`; box.querySelectorAll("[data-d]").forEach((f) => (f.onchange = () => ret({ [f.dataset.d]: ["tyk", "afst"].includes(f.dataset.d) ? +f.value : f.value }))); }

/** Egne lag i lag-menuen. */
export function lagMenu(el, m, gør) {
  const L = D.lagAf(m); el.innerHTML = `<div class="pe-mh">Egne lag</div>${L.map((l, i) => `<div class="pe-lag"><button type="button" class="pe-toggle${l.vis !== false ? " on" : ""}" data-lv="${i}"><span>${esc(l.navn)}</span></button><select style="--c:${D.FARVER[l.farve]?.[1] || "#e9eef5"}" data-lf="${i}" aria-label="Farve på ${esc(l.navn)}">${opt(Object.entries(D.FARVER).map(([k, f]) => [k, f[0]]), l.farve || "auto")}</select><button type="button" class="pe-lb" data-ll="${i}" aria-label="${l.laas ? "Lås op" : "Lås"} ${esc(l.navn)}">${l.laas ? "🔒" : "🔓"}</button>${l.navn === D.STD_LAG ? "" : `<button type="button" class="pe-lb" data-ls="${i}" aria-label="Slet laget ${esc(l.navn)}">✕</button>`}</div>`).join("")}<button type="button" class="pe-toggle" data-ln>＋ Nyt lag</button>`;
  const w = (a, fn, ev = "onclick") => el.querySelectorAll(`[data-${a}]`).forEach((b) => (b[ev] = () => fn(L[+b.dataset[a]], b)));
  w("lv", (l) => gør((mm) => D.retLag(mm, l.navn, { vis: l.vis === false }))); w("ll", (l) => gør((mm) => D.retLag(mm, l.navn, { laas: !l.laas }))); w("ls", (l) => gør((mm) => D.sletLag(mm, l.navn), "Laget er slettet – det, der lå på det, er flyttet til Detaljer")); w("lf", (l, b) => gør((mm) => D.retLag(mm, l.navn, { farve: b.value })), "onchange");
  el.querySelector("[data-ln]").onclick = () => { const n = prompt("Hvad skal laget hedde? (fx El, VVS, Nedrivning)"); if (n) gør((mm) => D.nytLag(mm, n)); };
}

/** Miniature af en komponent. */
export function komponentSVG(k) { const p = Math.max(k.w, k.d, 200) * 0.08, s = Math.max(k.w, k.d, 200) / 60; return `<svg viewBox="${-k.w / 2 - p} ${-k.d / 2 - p} ${k.w + 2 * p} ${k.d + 2 * p}" aria-hidden="true">${(k.vaegge || []).map((w) => `<line x1="${w.x1}" y1="${-w.y1}" x2="${w.x2}" y2="${-w.y2}" stroke="#cfd8e3" stroke-width="${Math.max(w.thickness || 100, s)}"/>`).join("")}<g class="pal-sym" fill="none" stroke="#cfd8e3" color="#cfd8e3">${(k.ting || []).map((t, i) => symbolSVG({ id: "k" + i, ...t }, { sw: s, cls: "pal-sym" })).join("")}</g>${D.detaljeSVG({ detalje: (k.streger || []).map((e, i) => ({ id: "k" + i, ...e, lag: D.STD_LAG })) }, { s })}</svg>`; }
/** Panelet "Egne komponenter". api: { liste(), gem(liste), valgt, vaelg(k), toast } */
export function komponentPanel(box, api) {
  const L = api.liste();
  box.innerHTML = `<div class="pe-panel" data-komp="${L.map((k) => k.id)}|${api.valgt?.id || ""}">${luk}<div class="row"><b class="grow">Egne komponenter</b></div>
    ${L.length ? `<div class="pe-palette">${L.map((k) => `<div class="pe-komp"><button type="button" class="pe-pal ${api.valgt?.id === k.id ? "on" : ""}" data-kk="${k.id}">${komponentSVG(k)}<span>${esc(k.navn)}</span><small>${Math.round(k.w / 10)} × ${Math.round(k.d / 10)} cm</small></button><button type="button" class="pe-lb" data-ks="${k.id}" aria-label="Slet ${esc(k.navn)}">✕</button></div>`).join("")}</div>` : `<p class="muted pe-hint">Ingen endnu. Lav en ting herunder – eller markér vægge, møbler og streger med "Markér flere", og tryk "Gem som komponent".</p>`}
    <div class="pe-sub">Ny ting med egne mål (cm)</div><div class="pe-fields" style="grid-template-columns:repeat(3,minmax(0,1fr))"><label style="grid-column:1/-1">Navn<input data-ny="navn" maxlength="40" placeholder="fx Brændeovn"></label><label>Bredde<input data-ny="w" type="number" inputmode="decimal" value="60"></label><label>Dybde<input data-ny="d" type="number" inputmode="decimal" value="60"></label><label>Højde<input data-ny="h" type="number" inputmode="decimal" value="90"></label></div>
    <button type="button" class="btn sm" data-ok>Gem og sæt ind</button></div>`;
  box.querySelectorAll("[data-kk]").forEach((b) => (b.onclick = () => api.vaelg(L.find((k) => k.id === b.dataset.kk)))); box.querySelectorAll("[data-ks]").forEach((b) => (b.onclick = () => { const k = L.find((q) => q.id === b.dataset.ks); if (confirm(`Slet komponenten "${k.navn}"? Dem, der allerede står på tegninger, bliver stående.`)) { api.gem(L.filter((q) => q !== k)); komponentPanel(box, api); } }));
  const v = (k) => box.querySelector(`[data-ny="${k}"]`).value; box.querySelector("[data-ok]").onclick = () => { try { const k = D.egenTing({ navn: v("navn"), w: +v("w") * 10, d: +v("d") * 10, h: +v("h") * 10 }); api.gem([k, ...L].slice(0, 60)); api.vaelg(k); } catch (e) { api.toast("⚠️ " + e.message); } };
}
