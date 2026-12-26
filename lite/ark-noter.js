// Noter, mål og streger direkte på snit og facader. Tryk på "Note" eller "Mål" over arket, og tryk så på tegningen.
// Punkterne fanger hjørnerne på det, der er tegnet. Gemmes i m.noter pr. ark og kommer med på udskrift og i tegningssættet (detalje.js: medNoter).
import * as D from "./detalje.js";
import { toast } from "./core.js";

const esc = (t) => String(t ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const VK = [["note", "Note", 2], ["maal", "Mål", 3], ["linje", "Linje", 2], ["rekt", "Firkant", 2], ["sky", "Sky", 2]];
const HJ = { note: ["Tryk på det, noten handler om", "Tryk, hvor teksten skal stå"], maal: ["Tryk på det første punkt", "Tryk på det andet punkt", "Tryk, hvor mållinjen skal ligge"], linje: ["Tryk på linjens start", "Tryk på linjens slutning"], rekt: ["Tryk på det ene hjørne", "Tryk på det modsatte hjørne"], sky: ["Tryk på det ene hjørne", "Tryk på det modsatte hjørne"], flyt: ["Tryk, hvor den skal hen"] };

/** Alle hjørner i tegningen (arkets mm, y opad), så et tryk kan fange dem. */
function hjoerner(svg) {
  if (svg._hj) return svg._hj; const P = [], add = (x, y) => { if (Number.isFinite(x) && Number.isFinite(y) && P.length < 9000) P.push([x, -y]); }, n = (e, k) => parseFloat(e.getAttribute(k));
  for (const e of svg.querySelectorAll("line,rect,polygon,polyline,path")) { if (e.closest("defs,[transform],pattern,clipPath")) continue; const t = e.tagName.toLowerCase();
    if (t === "line") { add(n(e, "x1"), n(e, "y1")); add(n(e, "x2"), n(e, "y2")); } else if (t === "rect") { const x = n(e, "x"), y = n(e, "y"), w = n(e, "width"), h = n(e, "height"); for (const q of [[x, y], [x + w, y], [x + w, y + h], [x, y + h]]) add(...q); }
    else if (t === "path") { const d = e.getAttribute("d") || ""; if (/^[MLZ\d\s.,eE+-]*$/.test(d)) for (const q of d.matchAll(/[ML]\s*(-?[\d.]+)[\s,]+(-?[\d.]+)/g)) add(+q[1], +q[2]); } else { const q = (e.getAttribute("points") || "").trim().split(/[\s,]+/).map(Number); for (let i = 0; i + 1 < q.length; i += 2) add(q[i], q[i + 1]); } }
  return (svg._hj = P);
}
/**
 * bar = elementet til knapperne, flade = elementet med ark(ene). arkAf(svg) → nøgle ("f:south", "s:A"). get/set = tegningen, tegn = tegn arkene igen.
 */
export function arkNoter({ bar, flade, arkAf, get, set, tegn }) {
  if (flade._noter) return flade._noter;   /* fanen kan blive bygget to gange, mens modulet hentes */
  let vk = "", pts = [], valgt = null, ark = "", skriv = false;
  const liste = () => ({ detalje: get().noter?.[ark] || [], lag: get().lag }), svgAf = (k) => [...flade.querySelectorAll("svg")].find((s) => arkAf(s) === k), del = () => liste().detalje.find((e) => e.id === valgt);
  const gem = (fn) => { try { set(D.noterPaa(get(), ark, fn)); tegn(); } catch (e) { toast("⚠️ " + e.message); } vis(); };
  const slip = () => { vk = ""; pts = []; valgt = null; };
  function vis() {
    const e = valgt && del(); if (valgt && !e) valgt = null;
    bar.innerHTML = `<div class="an-rk" role="toolbar" aria-label="Noter og mål">${VK.map(([k, n]) => `<button type="button" class="btn ghost sm" data-an="${k}" aria-pressed="${vk === k}">${n}</button>`).join("")}</div>${vk ? `<div class="an-hj" aria-live="polite"><span>${HJ[vk][pts.length] || ""}</span><button type="button" class="btn sub sm" data-an="stop">Færdig</button></div>` : ""}
      ${e ? `<div class="an-ret"><b>${D.NAVN[e.k]}</b>${["note", "maal"].includes(e.k) ? `<textarea rows="${e.k === "note" ? 2 : 1}" maxlength="300" aria-label="Tekst" placeholder="${e.k === "maal" ? `${D.maalData(e).l} (målet – skriv kun, hvis der skal stå noget andet)` : "Skriv noten"}">${esc(e.tekst === "Note" ? "" : e.tekst || "")}</textarea>` : ""}<select aria-label="Farve">${Object.entries(D.FARVER).map(([k, f]) => `<option value="${k}"${(e.farve || "auto") === k ? " selected" : ""}>${k === "auto" ? "Sort" : f[0]}</option>`).join("")}</select><button type="button" class="btn ghost sm" data-an="flyt">Flyt</button><button type="button" class="btn danger sm" data-an="slet">Slet</button><button type="button" class="btn sub sm" data-an="luk">Luk</button></div>` : ""}`;
    flade.classList.toggle("an-aktiv", !!vk); marker();
    const t = bar.querySelector("textarea"); if (t) { t.onblur = () => { if (!valgt || t.value.trim() === (e.tekst === "Note" ? "" : e.tekst || "")) return; const id = valgt, v = t.value.trim(); gem((q) => D.retDetalje(q, id, { tekst: v || (e.k === "note" ? "Note" : "") })); }; if (skriv) { skriv = false; t.focus(); } }
    const f = bar.querySelector("select"); if (f) f.onchange = () => { const id = valgt; gem((q) => D.retDetalje(q, id, { farve: f.value === "auto" ? "" : f.value })); };
  }
  /** Punkterne undervejs og den valgte del vises oven på arket. */
  function marker() {
    flade.querySelectorAll(".an-mk").forEach((g) => g.remove()); const svg = ark && svgAf(ark); if (!svg) return; const s = svg.viewBox.baseVal.width / Math.max(1, svg.getBoundingClientRect().width), g = document.createElementNS("http://www.w3.org/2000/svg", "g"), e = valgt && del(); g.setAttribute("class", "an-mk"); g.setAttribute("pointer-events", "none");
    let h = pts.map((p) => `<circle cx="${p[0]}" cy="${-p[1]}" r="${5 * s}" fill="#0a84c6" stroke="#fff" stroke-width="${1.5 * s}"/>`).join(""); if (e) { const b = D.boks(e), m = 7 * s; h += `<rect x="${b.x0 - m}" y="${-b.y1 - m}" width="${b.x1 - b.x0 + 2 * m}" height="${b.y1 - b.y0 + 2 * m}" fill="none" stroke="#0a84c6" stroke-width="${1.6 * s}" stroke-dasharray="${5 * s} ${4 * s}"/>`; } g.innerHTML = h; svg.appendChild(g);
  }
  bar.onclick = (ev) => { const k = ev.target.closest("[data-an]")?.dataset.an; if (!k) return; const a = document.activeElement; if (a?.tagName === "TEXTAREA" && bar.contains(a)) a.blur();
    if (k === "stop" || k === "luk") slip(); else if (k === "slet") { const id = valgt; valgt = null; gem((q) => D.sletDetalje(q, id)); } else if (k === "flyt") { vk = "flyt"; pts = []; } else { const samme = vk === k; slip(); vk = samme ? "" : k; } vis(); };
  // Før arkets eget "tryk for fuld skærm": er et værktøj valgt, eller rammer man en note, er trykket til noten
  flade.addEventListener("click", (ev) => {
    const svg = ev.target.closest("svg"), k = svg && arkAf(svg); if (!k) return; const M = svg.getScreenCTM(); if (!M) return; const s = 1 / (M.a || 1), raw = [(ev.clientX - M.e) / M.a, -(ev.clientY - M.f) / M.d];
    if (!vk) { ark = k; const id = D.naerDel(liste(), raw, 14 * s, 2.5 * D.arkSkala(svg.viewBox.baseVal.width)); if (id) { ev.stopPropagation(); ev.preventDefault(); valgt = id; vis(); } else if (valgt) { ev.stopPropagation(); slip(); vis(); } return; }
    ev.stopPropagation(); ev.preventDefault(); if (vk !== "flyt" && pts.length && ark !== k) pts = []; if (vk === "flyt" && ark !== k) return toast("Den kan kun flyttes på samme ark"); ark = k;
    const sidst = vk === "note" && pts.length === 1 || vk === "maal" && pts.length === 2 || vk === "flyt"; let p = raw; if (!sidst) { let b = 16 * s; for (const q of hjoerner(svg)) { const d = Math.hypot(q[0] - raw[0], q[1] - raw[1]); if (d < b) { b = d; p = q; } } } p = p.map(Math.round);
    if (vk === "flyt") { const e = del(), o = e.pts[e.pts.length - 1], id = valgt; vk = ""; if (e.k === "note" && e.pts.length > 1) return gem((q) => D.flytPunkt(q, id, 1, p)); if (e.k === "maal") return gem((q) => D.flytPunkt(q, id, 2, p)); return gem((q) => D.flytDetalje(q, id, p[0] - o[0], p[1] - o[1])); }
    pts.push(p); if (pts.length < VK.find((q) => q[0] === vk)[2]) return vis();
    const e = { k: vk, pts, ...(vk === "note" ? { tekst: "Note" } : {}), ...(vk === "sky" ? { farve: "roed" } : {}) }; pts = []; let id = null; if (vk === "maal" && Math.hypot(e.pts[0][0] - e.pts[1][0], e.pts[0][1] - e.pts[1][1]) < 5) { vis(); return toast("De to punkter er ens – prøv igen"); }
    if (vk === "note") { vk = ""; skriv = true; } gem((q) => { const r = D.tilfoej(q, e); id = r.id; return r.m; }); if (!vk) { valgt = id; skriv = true; vis(); }
  }, true);
  vis(); return (flade._noter = { nulstil: () => { slip(); vis(); }, marker });
}
