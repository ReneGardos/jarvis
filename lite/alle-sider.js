// "Alle sider": byggetegninger af hele bygningen i 2D – oppefra, taget, de fire sider og snittene – samlet ét sted og i samme målestok.
// Hentes som PDF på A3, som én DXF med alle tegninger ved siden af hinanden, eller som SVG. Rene funktioner; siderSide tegner skærmen.
import { bounds, facadeDXF, floorsOf, sectionDXF, toDXF } from "./cad.js";
import { vaelgSnit } from "./snitvalg.js";
import { detailSectionSVG } from "./cad-build.js";
import { sheetSVG } from "./cad-plan.js";
import { levelName, levelView } from "./levels.js";
import { erInde } from "./objekt.js";
import { roomsOf } from "./finishes.js";
import { opslagSVG } from "./vaegopslag.js";
import { arkSaet, tagplan, fladeAf, placer, snitRum } from "./tegningssaet.js";
import { facadeProjekt, forklaringArk, tegningsTjek, typeListe, typeOpstalt } from "./projekttegning.js";
import { oversigt, typeArk } from "./vaegtype-ret.js";

export const SIDER = [["south", "Set fra syd"], ["east", "Set fra øst"], ["north", "Set fra nord"], ["west", "Set fra vest"]];
const VAEG = [["n", "Væg mod nord"], ["e", "Væg mod øst"], ["s", "Væg mod syd"], ["w", "Væg mod vest"]];
export const snitAf = vaelgSnit;
/** Alle 2D-tegninger: [{ id, navn, svg }], hvor svg er i mm i virkeligheden. Et rum inde i en bygning vises med sine fire vægge i stedet for facader. */
export function alleSider(m, { date = new Date() } = {}) {
  if (!m?.walls?.length) throw new Error("Der er ingen tegning endnu. Tegn noget først."); const ud = [], mangler = [], n = floorsOf(m), inde = erInde(m), sn = snitAf(m);
  const til = (id, navn, f) => { try { const svg = f(); if (svg) ud.push({ id, navn, svg }); else mangler.push(navn); } catch (e) { console.warn("alle sider", navn, e); mangler.push(navn); } };
  for (let k = 0; k < n; k++) til(`plan${k}`, n > 1 ? `Oppefra, ${k ? levelName(k) : "stueplan"}` : "Oppefra (plan)", () => sheetSVG(levelView(m, k), { sections: k || inde ? [] : sn, ark: true, date }));
  if (inde) { const R = roomsOf(m); for (const r of R) for (const [s, navn] of VAEG) til(`v-${r.name}-${s}`, R.length > 1 ? `${r.name}: ${navn.toLowerCase()}` : navn, () => opslagSVG(m, r, s)); return { sider: ud, mangler }; }
  for (const [s, navn] of SIDER) til(s, navn, () => facadeProjekt(m, s));
  if (!m.roof?.ingen) til("tag", "Taget oppefra", () => { return tagplan(m); });
  sn.forEach((s, i) => til(`snit${i}`, i ? "Snit B-B" : "Snit A-A", () => detailSectionSVG(m, { title: i ? "Snit B-B" : "Snit A-A", axis: s.axis, frac: s.frac, ark: true, rum: snitRum(m, s) })));
  return { sider: ud, mangler };
}
/** Læg tegningen på det mindste ark (A3, A2 eller A1), hvor den kan være i 1:50. Ellers i 1:100. */
function laeg(views, titel, { skalaer = [50], formater = ["A3", "A2", "A1"] } = {}) { for (const f of formater) { const p = placer(views, { box: fladeAf(f), skalaer }); if (p) return { titel, skala: p.skala, body: p.svg, format: f }; } for (const f of formater) { const p = placer(views, { box: fladeAf(f), skalaer: [100, 200, 500] }); if (p) return { titel, skala: p.skala, body: p.svg, format: f }; } return null; }
const PRE = [[/^plan/, "A-1"], [/^(south|east|north|west)$/, "A-2"], [/^tag$/, "A-4"], [/^snit/, "A-3"], [/^v-/, "A-5"]];
/** Tegningens navn på arket, som en myndighed kender det. */
const arkNavn = (s) => ({ south: "Facade mod syd", east: "Facade mod øst", north: "Facade mod nord", west: "Facade mod vest", tag: "Tagplan", plan0: "Stueplan" })[s.id] || (/^plan/.test(s.id) ? `Plan, ${s.navn.replace(/^Oppefra, /, "")}` : s.navn);
/** Projekttegninger: plan, facader, tag og snit i 1:50, og – når det hele hentes – vindues-/dørtyper, vægtyper, signaturer og kontrol. */
export function siderArk(m, { valgt = null, date = new Date() } = {}) {
  const { sider } = alleSider(m, { date }), V = valgt ? sider.filter((s) => valgt.includes(s.id)) : sider, A = [], nej = [], tael = {}; const nr = (p) => { tael[p] = tael[p] ?? 0; return `${p}${tael[p]++}`; }, put = (p, a, navn) => (a ? A.push({ ...a, nr: nr(p) }) : nej.push(navn));
  for (const s of V) put(PRE.find(([re]) => re.test(s.id))?.[1] || "A-9", laeg([{ svg: s.svg, titel: arkNavn(s) }], arkNavn(s), s.id === "tag" ? { skalaer: [100] } : {}), s.navn);
  if (!valgt) {
    // Alle typer på så få ark som muligt: 1:20, og 1:50 når der er mange
    const T = typeListe(m), proev = (i, n, mst) => { const p = placer(T.slice(i, i + n).map((q) => ({ svg: typeOpstalt(m, q, { mst }) })), { box: fladeAf("A3"), skalaer: [mst], tekst: 0 }); return p && { titel: "Vindues- og dørtyper", skala: mst, body: p.svg, format: "A3" }; };
    for (let i = 0; i < T.length; ) { let a = null, n = 0; const r = T.length - i; for (const [mst, mindst] of [[20, Math.min(4, r)], [50, 1]]) { for (n = Math.min(24, r); n >= mindst && !(a = proev(i, n, mst)); n--); if (a) break; } if (!a) { n = 1; a = laeg([{ svg: typeOpstalt(m, T[i]) }], "Vindues- og dørtyper"); } put("A-6", a, T[i].kode); i += n; }
    const VT = oversigt(m), F = fladeAf("A3"); for (let i = 0; i < VT.length; i += 9) { const s = typeArk(m, { bredde: F.w - 4, medTitel: false, fra: i, antal: 9 }); A.push({ nr: nr("A-7"), titel: "Vægtyper", skala: null, body: `<g transform="translate(${F.x + 1} ${F.y + 1})">${s.replace(/^[\s\S]*?<svg[^>]*>/, "").replace(/<\/svg>\s*$/, "")}</g>` }); }
    A.push({ nr: "A-00", titel: "Signaturer, noter og kontrol", skala: null, body: `<g transform="translate(${F.x + 1} ${F.y + 1})">${forklaringArk(m)}</g>` });
  }
  if (!A.length) throw new Error("Tegningen er for stor til et ark."); A.sort((a, b) => a.nr.localeCompare(b.nr, "da", { numeric: true })); return { ark: arkSaet(m, A, date), nej };
}
export async function siderPdf(m, o = {}) { const { sheetsToPdf } = await import("./svg-pdf.js"), { ark, nej } = siderArk(m, o); return { pdf: await sheetsToPdf(ark, { title: "Byggetegninger", author: "Jarvis", images: new Map(), date: o.date || new Date() }), ark, nej }; }

// ---- Én DXF ----
const krop = (t) => t.slice(t.indexOf("ENTITIES\n") + 9, t.lastIndexOf("0\nENDSEC")), par = (t) => { const l = t.split("\n"), ud = []; for (let i = 0; i + 1 < l.length; i += 2) ud.push([l[i].trim(), l[i + 1]]); return ud; };
const X = new Set(["10", "11", "12", "13"]), Y = new Set(["20", "21", "22", "23"]);
/** Tegningens grænser i en DXF-krop (streger, cirkler og tekster). */
function ramme(P) { const r = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity }; let type = ""; for (const [k, v] of P) { if (k === "0") type = v; if (type === "POLYLINE") continue; if (X.has(k)) { r.x0 = Math.min(r.x0, +v); r.x1 = Math.max(r.x1, +v); } else if (Y.has(k)) { r.y0 = Math.min(r.y0, +v); r.y1 = Math.max(r.y1, +v); } } return r; }
function flyt(P, dx, dy) { let type = "", s = ""; const r = (v) => Math.round(v * 1000) / 1000; for (const [k, v] of P) { if (k === "0") type = v; const f = type !== "POLYLINE"; s += `${k}\n${f && X.has(k) ? r(+v + dx) : f && Y.has(k) ? r(+v + dy) : v}\n`; } return s; }
/** Plan(er) øverst, de fire sider under, snittene nederst. Alt i 1:1 i mm på de sædvanlige lag. */
export function siderDXF(m) {
  const n = floorsOf(m), inde = erInde(m), plan0 = toDXF(m), hoved = plan0.slice(0, plan0.indexOf("ENTITIES\n") + 9), raekker = [Array.from({ length: n }, (_, k) => [n > 1 ? (k ? levelName(k) : "Stueplan") : "Oppefra (plan)", k ? toDXF(levelView(m, k)) : plan0])];
  if (!inde) { raekker.push(SIDER.map(([s, navn]) => [navn, facadeDXF(m, s)])); raekker.push(snitAf(m).map((s, i) => [i ? "Snit B-B" : "Snit A-A", sectionDXF(m, s.axis, s.frac)])); }
  let y = 0, ud = ""; for (const r of raekker) { const D = r.map(([navn, t]) => { const P = par(krop(t)); return { navn, P, b: ramme(P) }; }).filter((d) => Number.isFinite(d.b.x0)); if (!D.length) continue; const h = Math.max(...D.map((d) => d.b.y1 - d.b.y0)); let x = 0; for (const d of D) { ud += flyt(d.P, x - d.b.x0, y - h - d.b.y0) + dxfTitel(x, y - h - 900, d.navn); x += d.b.x1 - d.b.x0 + 4000; } y -= h + 4000; }
  return hoved + ud + "0\nENDSEC\n0\nEOF\n";
}
const dxfTitel = (x, y, t) => `0\nTEXT\n8\nTEXT\n10\n${Math.round(x)}\n20\n${Math.round(y)}\n40\n350\n1\n${t.replace(/[^\x20-\x7e]/gu, (c) => "\\U+" + c.codePointAt(0).toString(16).toUpperCase().padStart(4, "0"))}\n`;

// ---- Skærmen ----
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const CSS = `.as-h { display: flex; flex-wrap: wrap; gap: 10px; align-items: end; margin-bottom: 14px; } .as-h > div:first-child { flex: 1 1 240px; } .as-h h2 { margin: 0; font-size: 20px; } .as-h p { margin: 2px 0 0; font-size: 13.5px; line-height: 1.45; color: var(--muted); } .as-k { display: flex; flex-wrap: wrap; gap: 8px; } .as-k button { min-height: 46px; padding: 0 16px; border: 0; border-radius: 13px; background: var(--panel3, var(--panel2)); color: var(--text); font: 600 15px Inter, system-ui, sans-serif; cursor: pointer; } .as-k .pri { background: var(--blaek); color: #fff; } .as-k button:disabled { opacity: .5; }
.as-g { display: grid; gap: 12px; grid-template-columns: repeat(auto-fill, minmax(min(100%, 330px), 1fr)); } .as-g figure { margin: 0; display: flex; flex-direction: column; border: 1px solid var(--line); border-radius: 14px; overflow: hidden; background: #fff; } .as-g .as-v { flex: 1; display: grid; place-items: center; width: 100%; min-height: 170px; padding: 10px; border: 0; background: #fff; cursor: zoom-in; } .as-g svg { display: block; width: 100%; height: auto; max-height: 300px; } .as-g figcaption { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 4px 6px 4px 14px; color: #1b1d21; border-top: 1px solid #e3e6ea; font: 600 14.5px Inter, system-ui, sans-serif; } .as-g figcaption button { min-height: 44px; padding: 0 12px; border: 0; background: none; color: #0f6ea3; font: inherit; cursor: pointer; }
.as-t { margin-top: 18px; } .as-t h3 { margin: 0 0 8px; font-size: 16px; } .as-t ul { list-style: none; margin: 0; padding: 0; display: grid; gap: 8px; grid-template-columns: repeat(auto-fill, minmax(min(100%, 300px), 1fr)); } .as-t li { padding: 10px 14px 12px; border-radius: 12px; background: var(--panel2); border: 1px solid var(--line); } .as-t li b { display: block; font-size: 14.5px; } .as-t li b::after { font-weight: 600; font-size: 12.5px; float: right; } .as-t li span { font-size: 13.5px; line-height: 1.4; color: var(--muted); } .as-t .ok b::after { content: "I orden"; color: var(--ok); } .as-t .mangler b::after { content: "Mangler"; color: var(--bad); } .as-t .fagmand b::after { content: "Kræver fagperson"; color: var(--warn); }`;
/** api: { openViewer(svg, titel), download(navn, data, type), toast, navn } */
export function siderSide(host, m, api) {
  if (!host) return; if (!document.getElementById("asCss")) { const s = document.createElement("style"); s.id = "asCss"; s.textContent = CSS; document.head.appendChild(s); }
  let D; try { D = alleSider(m); } catch (e) { host.innerHTML = `<div class="empty">${esc(e.message)}</div>`; return; } const fil = api.navn || "tegning";
  host.innerHTML = `<div class="as-h"><div><h2>Byggetegninger fra alle sider</h2><p>I 1:50 med mål, koter, modullinjer og mærker. Tryk på en tegning for at se den stort. De følger med, når du ændrer noget.</p></div><div class="as-k"><button type="button" class="pri" data-alle>Hent alle som PDF</button><button type="button" data-dxf>Hent til AutoCAD (DXF)</button></div></div>
    <div class="as-g">${D.sider.map((s, i) => `<figure><button type="button" class="as-v" data-vis="${i}" aria-label="Vis stort: ${esc(s.navn)}">${s.svg.slice(s.svg.indexOf("<svg"))}</button><figcaption>${esc(s.navn)}<button type="button" data-pdf="${i}" aria-label="Hent ${esc(s.navn)} som PDF">Hent PDF</button></figcaption></figure>`).join("")}</div><section class="as-t"><h3>Jarvis har kontrolleret</h3><ul>${tegningsTjek(m).sort((a, b) => ["mangler", "fagmand", "ok"].indexOf(a.status) - ["mangler", "fagmand", "ok"].indexOf(b.status)).map((q) => `<li class="${q.status}"><b>${esc(q.navn)}</b><span>${esc(q.tekst)}</span></li>`).join("")}</ul></section>${D.mangler.length ? `<p class="muted">Kunne ikke tegnes: ${esc(D.mangler.join(", "))}.</p>` : ""}`;
  const hent = async (b, valgt, navn) => { b.disabled = true; try { const r = await siderPdf(m, { valgt }); api.download(`${fil}-${navn}.pdf`, r.pdf, "application/pdf"); api.toast(r.nej.length ? `Hentet, men for stort til papiret: ${r.nej.join(", ")}` : `${r.ark.length} ark hentet`); } catch (e) { api.toast("⚠️ " + e.message); } b.disabled = false; };
  host.querySelector("[data-alle]").onclick = (e) => hent(e.currentTarget, null, "alle-sider"); host.querySelector("[data-dxf]").onclick = () => { try { api.download(`${fil}-alle-sider.dxf`, siderDXF(m), "image/vnd.dxf"); } catch (e) { api.toast("⚠️ " + e.message); } };
  host.querySelectorAll("[data-vis]").forEach((b) => (b.onclick = () => api.openViewer(D.sider[+b.dataset.vis].svg, D.sider[+b.dataset.vis].navn)));
  host.querySelectorAll("[data-pdf]").forEach((b) => (b.onclick = () => { const s = D.sider[+b.dataset.pdf]; hent(b, [s.id], s.navn.toLowerCase().replace(/[^a-zæøå0-9]+/g, "-").replace(/^-|-$/g, "")); }));
}
/** "vis huset i 2D fra alle sider", "jeg vil have 2D-tegninger" → siden åbnes i stedet for at spørge AI'en. */
export const vilHaveSider = (t) => { t = String(t || "").toLowerCase(); return t.length < 120 && (/(bygge|arbejds|projekt|myndigheds)tegning/.test(t) || /(fra|på) alle (fire )?sider|alle fire sider|alle facader/.test(t) && /2\s*-?d|tegning|vis|hent|se\b|få|facade/.test(t) || /(vis|hent|få|giv|lav|have)\b.*\b2\s*-?d\b/.test(t)) && !/skift|flyt|isolering|male?\b|vindue|dør/.test(t); };
