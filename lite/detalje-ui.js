// Panelerne til det frit tegnede: egenskaber for den valgte del, egne lag og egne komponenter. Regnearbejdet ligger i detalje.js.
import * as D from "./detalje.js";
import { symbolSVG } from "./cad-items.js";
import { FAM, MATERIALER, ens, nyFam, valgAf } from "./familier.js";

const esc = (t) => String(t ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const opt = (o, v) => o.map(([k, n]) => `<option value="${esc(k)}"${String(k) === String(v) ? " selected" : ""}>${esc(n)}</option>`).join("");
const tal = (navn, k, v, x = "") => `<label>${navn}<input data-d="${k}" type="number" inputmode="numeric" step="10" value="${Math.round(v)}" ${x}></label>`;
/** Felterne for en tegnet del (eller for det næste, der tegnes, når e ikke har punkter). */
const stilFelter = (m, e) => `<label>Farve<select data-d="farve">${opt([["", "Som laget"], ...Object.entries(D.FARVER).map(([k, f]) => [k, f[0]])], e.farve || "")}</select></label>${e.k === "note" ? "" : `<label>Streg<select data-d="stil">${opt(Object.entries(D.STILE), e.stil || "fuld")}</select></label>`}<label>Tykkelse<select data-d="tyk">${opt(D.TYKKELSER.map((t) => [t, `${String(t).replace(".", ",")} mm`]), e.tyk || 0.25)}</select></label><label>Lag<select data-d="lag">${opt(D.lagAf(m).map((l) => [l.navn, l.navn]), e.lag || D.STD_LAG)}</select></label>`;
const moenster = (e) => `<label>Mønster<select data-d="moenster">${opt(Object.entries(D.MOENSTRE), e.moenster || "skraa")}</select></label>${tal("Afstand (mm)", "afst", e.afst || 200, 'min="20"')}`;
const husk = { afst: 300, antal: 3 };
const luk = `<button type="button" class="pe-x" data-close aria-label="Luk">✕</button>`;

/** Panel for den valgte del. api: { ret(patch), gør(fn, besked), vaelg(id), ryd() } */
export function detaljePanel(box, m, id, api) {
  const e = (m.detalje || []).find((q) => q.id === id); if (!e) { box.innerHTML = ""; return; } const L = e.k === "linje" ? D.linjeMaal(e) : null, b = D.boks(e), laast = D.laast(m, id);
  const dkt = (v, d = 2) => v.toLocaleString("da-DK", { maximumFractionDigits: d }), vis = (n, v) => `<label>${n}<input disabled value="${esc(v)}"></label>`, revs = m.rev || [], rv = revs.find((r) => r.b === e.rev);
  const maal = e.k === "bue" ? vis("Radius", `${Math.round(D.bueData(e)?.r || 0)} mm`) + vis("Buelængde", `${Math.round(D.bueData(e)?.l || 0)} mm`) : e.k === "vinkel" ? vis("Vinkel", `${dkt(D.vinkelMaal(e).grader, 1)}°`) : e.k === "skravering" ? vis("Areal", `${dkt(D.areal(e))} m²`) : e.k === "sky" ? `<label>Revision<select data-rev>${opt([["", "Ingen"], ...revs.map((r) => [r.b, `${r.b} · ${r.dato.split("-").reverse().join(".")}`]), ["+", "＋ Ny revision"]], e.rev || "")}</select></label>${rv ? `<label style="grid-column:1/-1">Hvad er ændret? (kommer i revisionslisten på tegningen)<input data-revt data-id="${esc(id)}" maxlength="120" value="${esc(rv.tekst || "")}" placeholder="fx Dør flyttet 30 cm"></label>` : ""}` : e.k === "linje" ? (e.pts.length === 2 ? tal("Længde", "l", L.l) + tal("Vinkel (°)", "v", L.v, 'max="360"') : `<label>Samlet længde<input disabled value="${L.l} mm"></label>`) : e.k === "rekt" ? tal("Bredde", "rw", b.x1 - b.x0) + tal("Dybde", "rd", b.y1 - b.y0) : e.k === "cirkel" ? tal("Diameter", "dia", e.r * 2) : "";
  box.innerHTML = `<div class="pe-panel">${luk}<div class="row"><b class="grow">${D.NAVN[e.k]}${laast ? " 🔒" : ""}</b><button class="btn ghost sm" data-k="kopi" type="button">Kopiér</button>${e.k === "note" ? "" : `<button class="btn ghost sm" data-k="drej" type="button">Drej 90°</button>`}<button class="btn danger sm" data-k="slet" type="button">Slet</button></div>
    ${laast ? `<p class="muted pe-hint">Laget er låst. Lås det op under Lag for at rette.</p>` : `${e.k === "note" ? `<label class="pe-style">Tekst<textarea data-id="${esc(id)}" data-t="1" rows="2" maxlength="300">${esc(e.tekst || "")}</textarea></label>` : ""}
    <div class="pe-fields">${maal}${e.k === "skravering" ? moenster(e) : ""}${e.k === "note" ? `<label>Skrift på papir<select data-d="fs">${opt([1.8, 2.5, 3.5, 5].map((v) => [v, `${String(v).replace(".", ",")} mm`]), e.fs || 2.5)}</select></label>` : ""}${stilFelter(m, e)}</div>
    ${["note", "vinkel", "sky"].includes(e.k) ? "" : `<div class="pe-sub">Parallel, række og spejl</div><div class="pe-fields"><label>Afstand (mm)<input data-v="afst" type="number" inputmode="numeric" step="10" value="${husk.afst}"></label><label>Antal i række<input data-v="antal" type="number" inputmode="numeric" min="2" max="50" value="${husk.antal}"></label></div><div class="pe-ebtns">${[["par", "Parallel"], ["rkx", "Række →"], ["rky", "Række ↑"], ["spx", "Spejl ↔"], ["spy", "Spejl ↕"]].map(([k, n]) => `<button type="button" class="pe-eb" data-k="${k}">${n}</button>`).join("")}</div>`}
    <p class="muted pe-hint">Træk delen for at flytte den, og de runde greb for at rette punkterne.</p>`}</div>`;
  box.querySelectorAll("[data-v]").forEach((f) => (f.onchange = () => { husk[f.dataset.v] = +f.value || husk[f.dataset.v]; }));
  const kn = (k, fn) => { const b = box.querySelector(`[data-k="${k}"]`); if (b) b.onclick = () => api.gør(fn); };
  kn("par", (mm) => { const r = D.parallel(mm, id, husk.afst); api.vaelg(r.id); return r.m; }); kn("rkx", (mm) => D.raekke(mm, id, husk.antal, husk.afst, 0).m); kn("rky", (mm) => D.raekke(mm, id, husk.antal, 0, husk.afst).m); kn("spx", (mm) => D.spejl(mm, id, "x")); kn("spy", (mm) => D.spejl(mm, id, "y"));
  const rs = box.querySelector("[data-rev]"); if (rs) rs.onchange = () => api.gør((mm) => { if (rs.value !== "+") return D.retDetalje(mm, id, { rev: rs.value }); const r = D.nyRev(mm); return D.retDetalje(r.m, id, { rev: r.b }); });
  const rt = box.querySelector("[data-revt]"); if (rt) rt.onchange = () => { delete rt.dataset.id; api.gør((mm) => D.retRev(mm, e.rev, rt.value), "Revisionslisten er rettet"); };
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

/** Panel for en ting med valgbare mål. api: { ret(patch, alle), gem(), drej(), kopi(), slet() } */
const famHusk = { alle: false };
export function famPanel(box, m, t, api) {
  const F = FAM[t.fam], p = valgAf(t), n = ens(m, t), tal = (k, navn, v, a, b, trin = 10) => `<label>${navn}<input data-q="${k}" type="number" inputmode="numeric" min="${a}" max="${b}" step="${trin}" value="${v}"></label>`;
  box.innerHTML = `<div class="pe-panel">${luk}<div class="row"><b class="grow">${esc(t.navn || F.navn)}</b><button class="btn sub sm" data-p="rot" type="button">Drej 90°</button><button class="btn sub sm" data-p="kopi" type="button">Kopiér</button><button class="btn danger sm" data-p="delitem" type="button">Slet</button></div>
    <div class="pe-sub">Størrelse</div><div class="pe-ebtns tre">${F.str.map(([navn], i) => `<button type="button" class="pe-eb" data-str="${i}">${navn}</button>`).join("")}</div>
    <div class="pe-fields">${tal("w", "Bredde", t.w, ...F.maal.w)}${tal("d", "Dybde", t.d, ...F.maal.d)}${tal("h", "Højde", t.h, ...F.maal.h)}<label>Farve<select data-q="farve">${opt(Object.entries(MATERIALER).map(([k, q]) => [k, q[0]]), p.farve)}</select></label>
      ${F.valg.map((v) => (v.ja || v.ord ? `<label>${v.navn}<select data-q="${v.k}">${opt(v.ord ? v.ord.map((n, i) => [i, n]) : [[1, "Ja"], [0, "Nej"]], p[v.k])}</select></label>` : tal(v.k, v.navn, p[v.k], v.min, v.max, v.trin || 1))).join("")}<label style="grid-column:1/-1">Navn (type)<input data-q="navn" maxlength="40" value="${esc(t.navn || F.navn)}"></label></div>
    ${n > 1 ? `<label class="pe-alle"><input type="checkbox" data-alle${famHusk.alle ? " checked" : ""}> Ret alle ${n} med navnet "${esc(t.navn || F.navn)}"</label>` : ""}
    <button type="button" class="btn ghost sm" data-p="gem">Gem i Egne komponenter</button></div>`;
  const al = box.querySelector("[data-alle]"); if (al) al.onchange = () => { famHusk.alle = al.checked; }; const ret = (x) => api.ret(x, n > 1 && famHusk.alle);
  box.querySelectorAll("[data-q]").forEach((f) => (f.onchange = () => { if (f.value === "") return; const k = f.dataset.q; ret(["w", "d", "h", "navn"].includes(k) ? { [k]: f.value } : { p: { [k]: k === "farve" ? f.value : +f.value } }); }));
  box.querySelectorAll("[data-str]").forEach((b) => (b.onclick = () => ret(F.str[+b.dataset.str][1])));
  for (const [k, fn] of [["rot", api.drej], ["kopi", api.kopi], ["delitem", api.slet], ["gem", api.gem]]) box.querySelector(`[data-p="${k}"]`).onclick = fn;
}
/** Miniature af en komponent. */
export function komponentSVG(k) { const p = Math.max(k.w, k.d, 200) * 0.08, s = Math.max(k.w, k.d, 200) / 60; return `<svg viewBox="${-k.w / 2 - p} ${-k.d / 2 - p} ${k.w + 2 * p} ${k.d + 2 * p}" aria-hidden="true">${(k.vaegge || []).map((w) => `<line x1="${w.x1}" y1="${-w.y1}" x2="${w.x2}" y2="${-w.y2}" stroke="#cfd8e3" stroke-width="${Math.max(w.thickness || 100, s)}"/>`).join("")}<g class="pal-sym" fill="none" stroke="#cfd8e3" color="#cfd8e3">${(k.ting || []).map((t, i) => symbolSVG({ id: "k" + i, ...t }, { sw: s, cls: "pal-sym" })).join("")}</g>${D.detaljeSVG({ detalje: (k.streger || []).map((e, i) => ({ id: "k" + i, ...e, lag: D.STD_LAG })) }, { s })}</svg>`; }
/** Panelet "Egne komponenter". api: { liste(), gem(liste), valgt, vaelg(k), toast } */
export function komponentPanel(box, api) {
  const L = api.liste();
  box.innerHTML = `<div class="pe-panel" data-komp="${L.map((k) => k.id)}|${api.valgt?.id || ""}">${luk}<div class="row"><b class="grow">Egne komponenter</b></div>
    ${L.length ? `<div class="pe-palette">${L.map((k) => `<div class="pe-komp"><button type="button" class="pe-pal ${api.valgt?.id === k.id ? "on" : ""}" data-kk="${k.id}">${komponentSVG(k)}<span>${esc(k.navn)}</span><small>${Math.round(k.w / 10)} × ${Math.round(k.d / 10)} cm</small></button><button type="button" class="pe-lb" data-ks="${k.id}" aria-label="Slet ${esc(k.navn)}">✕</button></div>`).join("")}</div>` : `<p class="muted pe-hint">Ingen endnu. Lav en ting herunder – eller markér vægge, møbler og streger med "Vælg flere", og tryk "Gem som komponent".</p>`}
    <div class="pe-sub">Med valgbare mål</div><div class="pe-ebtns tre">${Object.entries(FAM).map(([k, f]) => `<button type="button" class="pe-eb" data-fam="${k}">${f.navn}</button>`).join("")}</div>
    <div class="pe-sub">Ny ting med egne mål (cm)</div><div class="pe-fields" style="grid-template-columns:repeat(3,minmax(0,1fr))"><label style="grid-column:1/-1">Navn<input data-ny="navn" maxlength="40" placeholder="fx Brændeovn"></label><label>Bredde<input data-ny="w" type="number" inputmode="decimal" value="60"></label><label>Dybde<input data-ny="d" type="number" inputmode="decimal" value="60"></label><label>Højde<input data-ny="h" type="number" inputmode="decimal" value="90"></label></div>
    <button type="button" class="btn sm" data-ok>Gem og sæt ind</button></div>`;
  box.querySelectorAll("[data-fam]").forEach((b) => (b.onclick = () => { const t = nyFam(b.dataset.fam); api.vaelg({ id: "fam-" + b.dataset.fam, navn: t.navn, w: t.w, d: t.d, vaegge: [], ting: [t], streger: [] }); }));
  box.querySelectorAll("[data-kk]").forEach((b) => (b.onclick = () => api.vaelg(L.find((k) => k.id === b.dataset.kk)))); box.querySelectorAll("[data-ks]").forEach((b) => (b.onclick = () => { const k = L.find((q) => q.id === b.dataset.ks); if (confirm(`Slet komponenten "${k.navn}"? Dem, der allerede står på tegninger, bliver stående.`)) { api.gem(L.filter((q) => q !== k)); komponentPanel(box, api); } }));
  const v = (k) => box.querySelector(`[data-ny="${k}"]`).value; box.querySelector("[data-ok]").onclick = () => { try { const k = D.egenTing({ navn: v("navn"), w: +v("w") * 10, d: +v("d") * 10, h: +v("h") * 10 }); api.gem([k, ...L].slice(0, 60)); api.vaelg(k); } catch (e) { api.toast("⚠️ " + e.message); } };
}
