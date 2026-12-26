// Boligkort: vælg et område på kortet (tegn, cirkel eller postnummer/by) → Jarvis gennemgår boligerne og rangerer de bedste købscases.
// Boliger til salg kommer fra brugerens egen browser (bogmærke/genvej/indsat søgeside) – serveren henter aldrig boligportalerne.
// Kort: Leaflet + OpenStreetMap. Hver bolig får lokalplan/byggeret, markedspris og en score på serveren.
import { $, esc, save, state, toast } from "./core.js";
import { attachAddressSuggest } from "./addr-suggest.js";
import { api, isConnected } from "./account.js";

const kr = (n) => (Math.round(Number(n) || 0)).toLocaleString("da-DK") + " kr";
const mio = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(2).replace(".", ",")} mio` : kr(n));
const S = () => (state.settings.bolig ||= {});
const LEAFLET = "https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/";
const SLOW = { timeoutMs: 120000 };

// ---------------- Læs mange boliger fra en søgeside (ren funktion) ----------------
// "Vestergade 12", "Søndersøvej 4, 1. th", "Østervang 19, Sparkær" (stednavn), "Mosegårdsvej 25 - 31, Sparkær" – evt. med ", 8800 Viborg" på samme linje
const ADR = /^([A-ZÆØÅ][A-Za-zÆØÅæøåéü .'-]{1,40}?\s\d{1,4}\s?[A-Za-z]?(?:\s?-\s?\d{1,4})?(?:,\s*(?:\d{1,2}\.?\s*(?:th|tv|mf|sal)?\.?|st\.?\s*(?:th|tv|mf)?\.?))?)(?:,\s*([A-ZÆØÅ][A-Za-zÆØÅæøå .-]{1,30}))?(?:,\s*(\d{4}\s+[A-ZÆØÅ][\wæøåÆØÅ .-]+))?\s*$/;
const POST = /^(\d{4})\s+([A-ZÆØÅ][\wæøåÆØÅ .-]+)$/;
const PRIS = /^(?:kr\.?\s*)?(\d{1,2}[.\s]\d{3}[.\s]\d{3})\s*(?:kr\.?|,-)?$/i;
const n = (s) => Number(String(s).replace(/\./g, "").replace(/\s/g, "").replace(",", ".")) || 0;

export function parseListings(text) {
  const lines = String(text || "").replace(/ /g, " ").split(/\n+/).map((l) => l.trim()).filter(Boolean);
  const starts = [];
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(ADR);
    if (!m) continue;
    const post = m[3] || (lines[i + 1]?.match(POST) ? lines[i + 1] : "") || (lines[i + 2]?.match(POST) ? lines[i + 2] : "");
    if (!post) continue;
    // Boliga m.fl. skriver prisen LIGE FØR adressen ("1.295.000 kr." / "Klintevej 3" / "8800 Viborg") – så hører den til denne bolig
    let pre = -1; for (let k = i - 1; k >= Math.max(0, i - 3); k--) { if (PRIS.test(lines[k])) { pre = k; break; } if (lines[k].match(ADR) || POST.test(lines[k])) break; }
    starts.push({ i, pre, adresse: `${m[1].replace(/\s?-\s?\d{1,4}$/, "")}, ${post}`.replace(/\s+/g, " ") });
  }
  const foer = starts.length > 0 && starts.filter((s) => s.pre >= 0).length >= starts.length * 0.6;     // sidens opbygning: pris før adresse?
  const from = (s) => (foer && s.pre >= 0 ? s.pre : s.i);
  const out = [], seen = new Set();
  starts.forEach((s, k) => {
    const next = starts[k + 1];
    const chunk = lines.slice(from(s), next ? from(next) : Math.min(lines.length, s.i + 25)).join("\n");
    const prices = [...chunk.matchAll(/(\d{1,2}[.\s]\d{3}[.\s]\d{3})\s*kr/gi)].map((m) => n(m[1]));
    const pris = prices.find((p) => p >= 200000) || 0;      // første pris = udbudsprisen (reklamer o.l. kommer efter)
    const erGrund = /^(helårsgrund|fritidsgrund|sommerhusgrund|byggegrund|grund)$/im.test(chunk);
    const m2s = [...chunk.matchAll(/(grund\w*\s*[:\-]?\s*)?(\d{1,3}(?:\.\d{3})?|\d{2,5})\s*(?:m²|m2|kvm)/gi)].map((m) => ({ grund: !!m[1], v: n(m[2]) }));
    let bolig = m2s.find((x) => !x.grund && x.v >= 20 && x.v <= 600)?.v || 0;
    let grund = m2s.find((x) => x.grund)?.v || m2s.filter((x) => !x.grund && x.v > bolig && x.v >= 150).map((x) => x.v)[0] || 0;
    const aar = (chunk.match(/(?:opført|bygget|byggeår)\D{0,6}((?:17|18|19|20)\d{2})/i) || [])[1];
    const em = (chunk.match(/energi[\wæøå]*\s*[:\-]?\s*([A-G])\b/i) || chunk.match(/\b([A-G])(?:2010|2015|2020)?\s*energi/i) || [])[1];
    // Liggetid: "143 dage", "12 dg.", "8 md.", "2 år"
    const lt = chunk.match(/(?:^|\n|\s)(\d{1,4})\s*(dage?|dg|md|mdr|måneder?|år)\.?(?=\n|$|\s*·)/i);
    const dage = lt ? Math.round(+lt[1] * (/^d/i.test(lt[2]) ? 1 : /^m/i.test(lt[2]) ? 30 : 365)) : 0;
    const key = s.adresse.toLowerCase();
    if (!pris || seen.has(key) || erGrund) return;           // grunde uden hus er ikke en renoveringscase
    seen.add(key);
    out.push({ adresse: s.adresse, pris, boligareal: bolig, grund, opfoert: aar ? +aar : 0, energimaerke: em ? em.toUpperCase() : "",
      dage_til_salg: dage, prisfald: /prisfald|nedsat|reduceret|ny pris/i.test(chunk) ? 1 : 0 });
  });
  return out;
}

/** Sidste udvej: lad AI'en læse en søgeside, som reglerne ikke kunne dele op. */
export async function parseListingsAI(text, generate) {
  const raw = await generate([{ role: "system", content: 'Uddrag ALLE boliger til salg fra teksten. Svar KUN med JSON: {"boliger":[{"adresse":"vej nr, postnr by","pris":0,"boligareal":0,"grund":0,"opfoert":0,"energimaerke":"","dage_til_salg":0}]}. Opfind intet – udelad felter du ikke ser.' },
    { role: "user", content: String(text).slice(0, 14000) }], { max_tokens: 3000, temperature: 0, json: true });
  const m = String(raw).match(/\{[\s\S]*\}/); if (!m) return [];
  try { return (JSON.parse(m[0]).boliger || []).filter((b) => b.adresse && b.pris); } catch { return []; }
}

// ---------------- Kort (Leaflet) ----------------
let leafletP = null;
export function loadLeaflet() {
  if (typeof window === "undefined") return Promise.reject(new Error("intet vindue"));
  if (window.L) return Promise.resolve(window.L);
  return (leafletP ||= new Promise((res, rej) => {
    const css = document.createElement("link"); css.rel = "stylesheet"; css.href = LEAFLET + "leaflet.css"; document.head.appendChild(css);
    const js = document.createElement("script"); js.src = LEAFLET + "leaflet.js"; js.onload = () => res(window.L); js.onerror = () => rej(new Error("Kortet kunne ikke hentes"));
    document.head.appendChild(js);
  }));
}

/** Tekst til chatten: komplet renoveringsplan (materialer, maskiner, budget) for én bolig. */
export const planAsk = (b) => `Lav en komplet handlingsplan for renoveringen af ${b.adresse} (reno_plan): ${b.boligareal || "?"} m²${b.opfoert ? `, opført ${b.opfoert}` : ""}${b.energimaerke ? `, energimærke ${b.energimaerke}` : ""}.`;
if (typeof document !== "undefined") document.addEventListener("click", (e) => { const b = e.target.closest?.("[data-bkplan]"); if (b) dispatchEvent(new CustomEvent("jarvis:ask", { detail: b.dataset.bkplan })); });

export const scoreColor = (s) => (s == null ? "#8a8f98" : s >= 70 ? "#2fb67c" : s >= 55 ? "#9bc53d" : s >= 40 ? "#f0b429" : "#e5484d");

function popupHtml(b, i) {
  const v = b.vurdering || {};
  return `<div class="bk-pop"><b>${i + 1}. ${esc(b.adresse)}</b><br>${mio(b.pris)} · ${b.boligareal || "?"} m²${b.grund ? ` · grund ${b.grund} m²` : ""}
    ${v.score != null ? `<br>Score <b>${v.score}</b> · margin ${String(v.margin_pct).replace(".", ",")} % · maks. bud ${mio(v.maks_bud)}` : ""}
    <br><button type="button" class="btn sm" data-bkcase="${i}">Regn casen</button></div>`;
}

/** Tegn kort i et element. opts: { area, boliger, editable, onArea(area) }. Returnerer { map, setArea, setBoliger }. */
export async function mountMap(el, opts = {}) {
  el.dataset.ready = "1";                      // markér straks, så observeren ikke starter det samme kort igen
  const L = await loadLeaflet();
  el.innerHTML = "";
  const map = L.map(el, { zoomControl: true, attributionControl: true, tap: true }).setView([56.2, 10.2], 7);
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "© OpenStreetMap-bidragydere" }).addTo(map);
  const areaLayer = L.layerGroup().addTo(map), pinLayer = L.layerGroup().addTo(map), draft = L.layerGroup().addTo(map);
  const style = { color: "#4f7cff", weight: 2, fillOpacity: 0.08 };
  const setArea = (a) => {
    areaLayer.clearLayers(); if (!a) return;
    const shape = a.type === "polygon" ? L.polygon(a.punkter, style) : a.lat ? L.circle([a.lat, a.lon], { ...style, radius: a.radius_m || 2000 }) : null;
    if (shape) { shape.addTo(areaLayer); map.fitBounds(shape.getBounds(), { padding: [20, 20] }); }
  };
  const setBoliger = (list = []) => {
    pinLayer.clearLayers();
    const pts = [];
    list.forEach((b, i) => {
      if (b.lat == null) return;
      const s = b.vurdering?.score;
      const icon = L.divIcon({ className: "bk-pin", html: `<span style="background:${scoreColor(s)}">${s ?? "?"}</span>`, iconSize: [30, 30], iconAnchor: [15, 15] });
      L.marker([b.lat, b.lon], { icon, title: b.adresse }).bindPopup(popupHtml(b, i)).addTo(pinLayer);
      pts.push([b.lat, b.lon]);
    });
    if (pts.length && !opts.area) map.fitBounds(pts, { padding: [30, 30], maxZoom: 15 });
  };
  setArea(opts.area); setBoliger(opts.boliger);
  if (opts.editable) {
    let mode = null, poly = [];
    const ctl = L.control({ position: "topright" });
    ctl.onAdd = () => {
      const d = L.DomUtil.create("div", "bk-tools");
      d.innerHTML = `<button type="button" data-t="poly">Tegn område</button><button type="button" data-t="circle">Cirkel</button><button type="button" data-t="done" hidden>Færdig</button><button type="button" data-t="clear">Ryd</button>`;
      L.DomEvent.disableClickPropagation(d);
      d.onclick = (e) => {
        const t = e.target.dataset.t; if (!t) return;
        if (t === "poly") { mode = "poly"; poly = []; draft.clearLayers(); d.querySelector("[data-t=done]").hidden = false; toast("Tryk på kortet for hvert hjørne – tryk Færdig til sidst"); }
        if (t === "circle") { mode = "circle"; draft.clearLayers(); toast("Tryk på midten af området"); }
        if (t === "clear") { mode = null; poly = []; draft.clearLayers(); setArea(null); opts.onArea?.(null); d.querySelector("[data-t=done]").hidden = true; }
        if (t === "done" && poly.length >= 3) { const a = { type: "polygon", punkter: poly, navn: "Tegnet område" }; draft.clearLayers(); setArea(a); opts.onArea?.(a); mode = null; d.querySelector("[data-t=done]").hidden = true; }
      };
      return d;
    };
    ctl.addTo(map);
    map.on("click", (e) => {
      const p = [+e.latlng.lat.toFixed(5), +e.latlng.lng.toFixed(5)];
      if (mode === "poly") { poly.push(p); draft.clearLayers(); L.polyline(poly, { color: "#4f7cff", dashArray: "4 4" }).addTo(draft); poly.forEach((q) => L.circleMarker(q, { radius: 4 }).addTo(draft)); }
      if (mode === "circle") { const a = { type: "cirkel", lat: p[0], lon: p[1], radius_m: (S().radiusKm || 2) * 1000, navn: "Cirkel" }; mode = null; setArea(a); opts.onArea?.(a); }
    });
  }
  setTimeout(() => map.invalidateSize(), 150);
  el.addEventListener("click", (e) => { const b = e.target.closest?.("[data-bkcase]"); if (b) openCase((opts.boligerRef?.() || opts.boliger || [])[+b.dataset.bkcase]); });
  return { map, setArea, setBoliger };
}

/** Læg en bolig over i købscasen og vis den. */
export function openCase(b) {
  if (!b) return;
  const s = S();
  s.case = { adresse: b.adresse, koebspris: b.pris, boligareal: b.boligareal, grund: b.grund || undefined, m2pris: s.scan?.m2pris || undefined,
    tilbyg_m2: b.vurdering?.tilbyg_m2 || 0, renovering: b.vurdering?.renovering || 0, standard: b.vurdering?.standard > 1 ? b.vurdering.standard : undefined, opfoert: b.opfoert || undefined, energimaerke: b.energimaerke || undefined };
  s.kilder = { koebspris: "søgesiden", boligareal: "søgesiden", m2pris: "kommunens gennemsnit", ...(b.vurdering?.renovering ? { renovering: "handlingsplanen" } : {}), ...(b.vurdering?.standard > 1 ? { standard: "handlingsplanen" } : {}) }; s.adresse = b.adresse;
  state.settings.boligMode = "case"; save("settings");
  dispatchEvent(new CustomEvent("jarvis:ask", { detail: `Regn købscasen for ${b.adresse} (pris ${b.pris} kr, ${b.boligareal} m², grund ${b.grund || "?"} m²) og sig hvad jeg skal byde.` }));
}

// ---------------- Resultat (bruges både på siden og i chatten) ----------------
/** Cases med fortjeneste ved udbudsprisen (bedste først) og dem, der kun hænger sammen med et afslag. Ren funktion. */
export function splitCases(list) {
  const ok = (list || []).filter((b) => b.vurdering?.score != null);
  const plus = ok.filter((b) => b.vurdering.fortjeneste > 0);
  const minus = ok.filter((b) => !(b.vurdering.fortjeneste > 0)).sort((x, y) => (x.vurdering.afslag_pct ?? 99) - (y.vurdering.afslag_pct ?? 99));
  return { plus, minus };
}

const pct = (n) => String(n).replace(".", ",") + " %";
const row = (k, v, cls = "") => `<tr${cls ? ` class="${cls}"` : ""}><th>${k}</th><td>${v}</td></tr>`;

/** Én case: kort linje (altid synlig) + hele regnestykket, når man folder den ud. Ren funktion. */
export function caseHtml(b, idx, { open = false, maal = 15 } = {}) {
  const v = b.vurdering, tab = !(v.fortjeneste > 0);
  const facts = [b.boligareal ? `${b.boligareal} m²` : "", b.grund ? `grund ${b.grund} m²` : "", b.opfoert ? `opført ${b.opfoert}` : "", b.energimaerke ? `energimærke ${esc(b.energimaerke)}` : "",
    b.dage_til_salg ? `${b.dage_til_salg} dage til salg` : "", b.prisfald_pct ? `pris sat ${pct(Math.abs(b.prisfald_pct))} ned` : "", b.lokalplan ? `lokalplan ${esc(b.lokalplan)}` : "",
    b.tvangsauktion ? "tvangsauktion" : ""].filter(Boolean);
  const url = typeof b.url === "string" && /^https:\/\//.test(b.url) ? b.url : "";
  return `<li><details class="bk-item bk-case${tab ? " bk-tab" : ""}"${open ? " open" : ""}>
      <summary><span class="bk-score" style="--sc:${scoreColor(v.score)}">${v.score}</span>
        <span class="bk-body"><b>${esc(b.adresse)}</b>
          <span class="bk-sub">${mio(b.pris)} · ${b.boligareal || "?"} m²${b.grund ? ` · grund ${b.grund} m²` : ""}</span>
          <span class="bk-nums"><span>Fortjeneste <b class="${tab ? "bad-t" : "ok-t"}">${mio(v.fortjeneste)}</b></span><span>Margin <b>${pct(v.margin_pct)}</b></span><span>Maks. bud <b>${mio(v.maks_bud)}</b></span></span>
          ${tab && v.afslag_pct != null ? `<span class="bk-sub">Hænger først sammen med ca. ${pct(v.afslag_pct)} i afslag</span>` : ""}</span></summary>
      <div class="bk-more">
        <table class="bk-calc">
          ${row("Udbudspris", mio(b.pris))}
          ${row("Værdi i dag (områdets m²-pris)", `${mio(v.vaerdi_nu)} <small>${v.rabat_pct > 0 ? pct(v.rabat_pct) + " under" : pct(Math.abs(v.rabat_pct)) + " over"}</small>`)}
          ${row("Renovering", mio(v.renovering))}
          ${v.tilbyg_m2 ? row(`Tilbygning ${v.tilbyg_m2} m²`, mio(v.tilbyg_pris ?? 0)) : ""}
          ${v.handelsomk != null ? row("Handelsomkostninger (køb og salg)", mio(v.handelsomk)) : ""}
          ${row("Salgspris efter renovering", mio(v.salgspris))}
          ${row("Fortjeneste", mio(v.fortjeneste), tab ? "bk-neg" : "bk-pos")}
          ${row("Margin", pct(v.margin_pct))}
          ${row(`Maks. bud (mål ${maal} % margin)`, `${mio(v.maks_bud)}${v.afslag_pct ? ` <small>${pct(v.afslag_pct)} under udbud</small>` : ""}`)}
        </table>
        ${facts.length ? `<div class="bk-sub">${facts.join(" · ")}</div>` : ""}
        ${b.byggeret ? `<div class="bk-sub">Byggeret: ${b.byggeret.bebygpct} % (${esc(b.byggeret.kilde || "")})${b.byggeret.rest_m2 != null ? ` · ca. ${b.byggeret.rest_m2} m² tilbage` : ""}</div>` : ""}
        <div class="bk-why">${esc((v.hvorfor || []).join(" · "))}</div>
        <div class="bk-act">${url ? `<a class="btn sub sm" href="${esc(url)}" target="_blank" rel="noopener">Se annoncen</a>` : ""}<button type="button" class="btn sub sm" data-bkcase="${idx}">Regn casen</button><button type="button" class="btn ghost sm" data-bkplan="${esc(planAsk(b))}">Handlingsplan</button><button type="button" class="btn ghost sm" data-bkplan="${esc(`Vis ejendomsmappen for ${b.adresse}`)}">Ejendomsdata</button></div>
      </div></details></li>`;
}

function casesHtml(r, list, top) {
  const { plus, minus } = splitCases(top), open = S().caseVisning === "detaljeret", maal = r.maal_margin || 15;
  const item = (b) => caseHtml(b, list.indexOf(b), { open, maal });
  return `<div class="bk-res">
    <div class="bk-view" role="group" aria-label="Visning"><span class="muted">${plus.length} med fortjeneste${minus.length ? ` · ${minus.length} kræver afslag` : ""}${r.detalje === "hurtig" ? " · hurtig søgning (uden lokalplaner)" : ""}</span>
      <button type="button" class="btn ghost sm" data-bkview="kort" aria-pressed="${!open}">Kort</button><button type="button" class="btn ghost sm" data-bkview="detaljeret" aria-pressed="${open}">Detaljeret</button></div>
    ${plus.length ? `<ol class="bk-list">${plus.slice(0, 25).map(item).join("")}</ol>`
      : `<p class="muted" style="font-size:13px">Ingen af boligerne giver fortjeneste ved udbudsprisen. Se nedenfor, hvad du højst kan byde.</p>`}
    ${minus.length ? `<details class="bk-minus"${plus.length ? "" : " open"}><summary>${minus.length} boliger uden fortjeneste ved udbudsprisen – vis hvad de kræver i afslag</summary>
      <ol class="bk-list">${minus.slice(0, 25).map(item).join("")}</ol></details>` : ""}
    <p class="muted" style="font-size:12px">Tryk på en bolig for at se hele regnestykket.</p></div>`;
}

// Kort/Detaljeret: fold alle cases ind eller ud, og husk valget. "Regn casen" virker også i chatten (sidste gennemgang).
if (typeof document !== "undefined") document.addEventListener("click", (e) => {
  const v = e.target.closest?.("[data-bkview]");
  if (v) {
    const open = v.dataset.bkview === "detaljeret", box = v.closest(".bk-res");
    box?.querySelectorAll("details.bk-case").forEach((d) => (d.open = open));
    box?.querySelectorAll("[data-bkview]").forEach((x) => x.setAttribute("aria-pressed", String((x.dataset.bkview === "detaljeret") === open)));
    S().caseVisning = open ? "detaljeret" : "kort"; save("settings");
    return;
  }
  const c = e.target.closest?.("[data-bkcase]");
  if (c && !c.closest(".bl-map")) openCase(S().scan?.boliger?.[+c.dataset.bkcase]);
});

export function resultsHtml(r, { kortId = "" } = {}) {
  const list = r.boliger || [];
  const mk = r.marked || {};
  const top = list.filter((b) => b.vurdering?.score != null);
  return `${kortId ? `<div class="bl-map bk-map" id="${kortId}" data-map='${esc(JSON.stringify({ area: r.omraade, boliger: list.map(({ adresse, pris, boligareal, grund, lat, lon, vurdering }) => ({ adresse, pris, boligareal, grund, lat, lon, vurdering: vurdering && { score: vurdering.score, margin_pct: vurdering.margin_pct, maks_bud: vurdering.maks_bud } })) }))}'></div>` : ""}
    <div class="bl-kpis"><div><b>${list.length}</b><small>boliger i området</small></div>
      <div><b>${r.m2pris ? kr(r.m2pris).replace(" kr", "") : "–"}</b><small>kr/m² (${esc(r.kommune || "kommunen")}, ${r.m2pris_kilde === "udbud" ? "udbudspriser −4 %" : "solgte"})</small></div>
      ${mk.aendring_1aar_pct != null ? `<div><b>${mk.aendring_1aar_pct > 0 ? "+" : ""}${String(mk.aendring_1aar_pct).replace(".", ",")} %</b><small>prisudvikling 1 år</small></div>` : ""}
      ${mk.salgstid_dage ? `<div><b>${mk.salgstid_dage} dage</b><small>salgstid</small></div>` : ""}</div>
    ${top.length ? casesHtml(r, list, top)
      : `<p class="muted" style="font-size:13px">${list.length ? "Boligerne mangler pris eller areal." : "Ingen boliger i området endnu. Send en søgeside fra Boligsiden/Boliga med bogmærket – eller indsæt listen – så gennemgår Jarvis dem alle."}</p>`}
    ${r.ikke_fundet?.length ? `<p class="muted" style="font-size:12px">Kunne ikke finde: ${esc(r.ikke_fundet.join(", "))}</p>` : ""}
    ${r.uden_for ? `<p class="muted" style="font-size:12px">${r.uden_for} bolig(er) lå uden for området og er sorteret fra.</p>` : ""}
    ${scanNotes(r).map((t) => `<p class="muted bk-note" style="font-size:12px">⚠ ${esc(t)}</p>`).join("")}
    <p class="muted bl-src">Overslag: områdets gennemsnitlige m²-pris, renovering fra handlingsplanen (${r.reno_mode === "haandvaerker" ? "håndværkere" : "du laver selv arbejdet"}), byggeret fra lokalplan (ellers BR18), ca. 6 % handelsomkostninger. Kilder: ${esc(r.kilde || "")}. Tjek altid den konkrete bolig.</p>`;
}

// Kort i chatten: tegnes, når et .bl-map-element dukker op
if (typeof document !== "undefined" && typeof MutationObserver !== "undefined") {
  let queued = false;
  const boot = () => document.querySelectorAll(".bl-map[data-map]:not([data-ready])").forEach((el) => {
    let d = {}; try { d = JSON.parse(el.dataset.map); } catch { /* tomt kort */ }
    mountMap(el, { area: d.area, boliger: d.boliger }).catch(() => { el.innerHTML = `<p class="muted">Kortet kunne ikke vises.</p>`; });
  });
  new MutationObserver(() => { if (queued) return; queued = true; requestAnimationFrame(() => { queued = false; boot(); }); }).observe(document.documentElement, { childList: true, subtree: true });
  boot();
}

// ---------------- Kald fra chatten ----------------
function areaFromArgs(a) {
  const s = S();
  if (a.omraade && typeof a.omraade === "object") return a.omraade;
  if (a.omraade) return { omraade: String(a.omraade), radius_m: (Number(a.radius_km) || 3) * 1000 };
  if (s.kortOmraade) return s.kortOmraade;
  const pn = (s.boliger || []).map((b) => (String(b.adresse).match(/\b(\d{4}\s+[A-ZÆØÅ][\wæøå .-]+)$/) || [])[1]).find(Boolean);
  return pn ? { omraade: pn, radius_m: 8000 } : null;       // søgesidens eget område
}

/** Mange boliger fra datatjenesten → de mest lovende til den grundige gennemgang (billigst pr. m² først). Ren funktion. */
export function pickCandidates(list, maxPris = 0, n = 60) {
  const m2 = (b) => Number(b.kvm_pris) || (Number(b.boligareal) > 0 ? Number(b.pris) / Number(b.boligareal) : Infinity);
  return (list || []).filter((b) => b && b.adresse && Number(b.pris) > 0 && (!maxPris || Number(b.pris) <= maxPris))
    .sort((x, y) => m2(x) - m2(y)).slice(0, n);
}

/** Det, gennemgangen måtte undvære (markedstal, lokalplaner) – i almindeligt sprog. Ren funktion. */
export function scanNotes(r) {
  const out = [];
  for (const f of r?.fejl || []) {
    const t = String(f);
    if (/^markedstal/.test(t)) out.push(r.m2pris_kilde === "udbud" ? "Danmarks Statistik svarede ikke – områdets m²-pris er beregnet ud fra boligerne til salg (−4 %)." : "Danmarks Statistik svarede ikke – der er ingen m²-pris for området.");
    else if (/^lokalplaner/.test(t)) out.push(t.replace(/^lokalplaner:\s*/, "").replace(/\s*\(\w+\)/, ""));
  }
  return out;
}

export async function areaScan(a, deps) {
  const s = S();
  const area = areaFromArgs(a);
  if (!area) return { ok: false, text: "Hvilket område? Skriv et postnummer/by (fx 8800 Viborg) eller tegn det på Bolig → Kort." };
  const txt = (a.annoncer === "brugerens besked" || a.annoncer === true ? deps.userText : a.annoncer) || s.pendingListText || "";
  if (s.pendingListText) s.pendingListText = "";
  let boliger = Array.isArray(a.boliger) ? a.boliger : txt ? parseListings(txt) : [];
  if (txt && boliger.length < 2 && String(txt).length > 400 && deps.generate) { try { boliger = await parseListingsAI(txt, deps.generate); } catch { /* reglerne må række */ } }
  const detalje = (a.detalje || s.detalje) === "hurtig" ? "hurtig" : "detaljeret";
  let hentet = null, hentFejl = "";
  const navn = typeof a.omraade === "string" ? a.omraade : area.navn || area.omraade || s.kortSoeg || "";
  const nytOmraade = !s.boliger?.length || s.boligerOmraade !== String(navn);   // også en gammel liste uden kendt område
  if (!boliger.length && !txt && navn && deps.get && (nytOmraade || a.hent_selv)) {   // Jarvis henter selv annoncerne (serverbrowseren)
    try {
      hentet = await deps.get(`/api/property/annoncer?${new URLSearchParams({ omraade: String(navn), kategori: a.kategori || s.kat || "hus" })}`);
      if (Array.isArray(hentet.boliger)) {
        hentet.antal = hentet.boliger.length;
        boliger = pickCandidates(hentet.boliger, Number(a.max_pris) || 0, detalje === "hurtig" ? 30 : 60);
        if (!a.radius_km && area.omraade) area.radius_m = 12000;        // hele postnummeret, ikke kun 3 km fra midten
      } else {
        boliger = parseListings(hentet.tekst);
        if (boliger.length < 2 && deps.generate) { try { boliger = await parseListingsAI(hentet.tekst, deps.generate); } catch { /* reglerne må række */ } }
      }
    } catch (e) { hentFejl = e?.message || String(e); }
  }
  const pnNavn = (String(navn).match(/\b[1-9]\d{3}\b/) || [])[0];
  const andetOmraade = navn && (s.boligerOmraade ? s.boligerOmraade !== String(navn)
    : !!pnNavn && !(s.boliger || []).some((b) => String(b.adresse || "").includes(pnNavn)));   // gammel liste: samme postnummer?
  if (!boliger.length && s.boliger?.length && !andetOmraade) boliger = s.boliger;      // genbrug sidste søgeside (samme område)
  const mode = a.reno_mode || s.renoMode || "selv", geo = (s.geo ||= {});
  const { renoQuick, planKey } = await import("./reno-plan.js");
  const send = boliger.slice(0, 60).map((b) => { const g = geo[planKey(b.adresse)], q = b.boligareal > 0 ? renoQuick(b, mode) : null;
    return { ...b, ...(g ? { lat: g[0], lon: g[1] } : {}), ...(q || {}) }; });
  const r = await deps.api.post("/api/property/area-scan", { omraade: area, boliger: send, kategori: a.kategori || s.kat || "hus",
    maal_margin: Number(a.maal_margin) || 15, max_pris: Number(a.max_pris) || 0, detalje }, { timeoutMs: 280000 });
  s.kortOmraade = r.omraade && Number(r.omraade.lat) && Number(r.omraade.lon) ? r.omraade   // serverens fundne sted (ellers centreres kortet forkert)
    : area.type ? area : { omraade: area.omraade, radius_m: area.radius_m };
  for (const b of r.boliger || []) if (b.lat && b.lon) geo[planKey(b.adresse)] = [b.lat, b.lon];      // næste gennemgang slipper for adresseopslag
  const gk = Object.keys(geo); if (gk.length > 400) gk.slice(0, gk.length - 400).forEach((k) => delete geo[k]);
  s.boliger = boliger; s.scan = { ...r, reno_mode: mode, tid: Date.now() };
  if (navn && (hentet || txt)) s.boligerOmraade = String(navn);
  save("settings");
  const delt = splitCases(r.boliger);
  const top = (delt.plus.length ? delt.plus : delt.minus).slice(0, 3);
  const text = top.length
    ? `${r.boliger.length} boliger gennemgået i ${r.kommune || "området"} (${r.m2pris ? r.m2pris.toLocaleString("da-DK") + " kr/m²" : "ukendt m²-pris"}). ${delt.plus.length ? `${delt.plus.length} giver fortjeneste ved udbudsprisen${delt.minus.length ? `, ${delt.minus.length} kræver afslag` : ""}. Bedste cases` : "Ingen giver fortjeneste ved udbudsprisen – tættest på"}: ${top.map((b, i) => `${i + 1}) ${b.adresse} – score ${b.vurdering.score}, margin ${b.vurdering.margin_pct} %, maks. bud ${Math.round(b.vurdering.maks_bud / 1000)}k`).join("; ")}.`
    : `Området ${r.kommune ? `i ${r.kommune} ` : ""}er sat (${r.m2pris ? r.m2pris.toLocaleString("da-DK") + " kr/m²" : "ingen markedstal"}). ${hentFejl ? `Jeg kunne ikke hente annoncerne selv (${hentFejl}). ` : ""}Send en søgeside fra Boligsiden/Boliga med bogmærket, så gennemgår jeg alle boligerne.`;
  const kilde = hentet && boliger.length ? ` (hentet selv fra ${hentet.kilde}${hentet.antal > boliger.length ? `: ${hentet.antal} til salg, de ${boliger.length} billigste pr. m² gennemgået` : ""})` : "";
  return { ok: true, text: text + (top.length ? kilde : ""), html: resultsHtml(r, { kortId: "bk" + Date.now().toString(36) }), openPage: "bolig" };
}

// ---------------- Siden: Kort og områder ----------------
export async function renderKort(host) {
  const s = S(), on = isConnected();
  host.innerHTML = `<div class="bk-wrap">
    <div class="bk-bar"><input id="bkQ" placeholder="Postnummer, by eller adresse – fx 8800 Viborg" value="${esc(s.kortSoeg || "")}" aria-label="Område"/>
      <label class="bk-rad">Radius <input id="bkR" type="range" min="0.5" max="15" step="0.5" value="${s.radiusKm || 2}"/><span id="bkRv">${s.radiusKm || 2} km</span></label>
      <button class="btn sm" id="bkFind" type="button">Vis område</button></div>
    <div class="bk-map bk-map-big" id="bkMap"></div>
    <div class="bk-bar"><input id="bkMax" type="number" inputmode="numeric" placeholder="Maks. pris (valgfri)" value="${s.maxPris || ""}" aria-label="Maks. pris"/>
      <select id="bkKat" aria-label="Boligtype"><option value="hus">Hus</option><option value="lejlighed">Ejerlejlighed</option><option value="fritidshus">Fritidshus</option></select>
      <select id="bkMode" aria-label="Hvem laver renoveringen"><option value="selv">Jeg laver selv arbejdet</option><option value="haandvaerker">Håndværkere laver arbejdet</option></select>
      <select id="bkDet" aria-label="Hvor grundig søgning"><option value="detaljeret">Detaljeret (med lokalplaner)</option><option value="hurtig">Hurtig (30 billigste, uden lokalplaner)</option></select>
      <button class="btn sm" id="bkScan" type="button" ${on ? "" : "disabled"}>Find de bedste cases</button></div>
    <details class="bk-in" ${s.boliger?.length ? "" : "open"}><summary>Boliger at gennemgå (${s.boliger?.length || 0})</summary>
      <p class="muted" style="font-size:12.5px">Åbn en søgning på Boligsiden/Boliga for området og tryk på dit "Send til Jarvis"-bogmærke – eller kopiér søgesiden og indsæt den her. Jarvis gennemgår alle boligerne: lokalplan, byggeret, markedspris, renovering og maks. bud. <a href="#" id="bkHow">Sådan laver du bogmærket</a></p>
      <textarea id="bkTxt" rows="4" placeholder="Indsæt søgesiden eller en liste med boliger"></textarea>
      <button class="btn sub sm" id="bkRead" type="button">Læs boligerne</button></details>
    <div id="bkOut">${s.scan ? resultsHtml(s.scan) : ""}</div>
    ${on ? "" : `<p class="muted">Log ind under Konto for at gennemgå områder.</p>`}</div>`;
  $("#bkDet").value = s.detalje === "hurtig" ? "hurtig" : "detaljeret"; $("#bkDet").onchange = (e) => { s.detalje = e.target.value; save("settings"); };
  $("#bkKat").value = s.kat || "hus"; $("#bkMode").value = s.renoMode === "haandvaerker" ? "haandvaerker" : "selv";
  $("#bkMode").onchange = (e) => { s.renoMode = e.target.value; save("settings"); };
  const el = $("#bkMap");
  let area = s.kortOmraade?.type ? s.kortOmraade : null;
  const M = await mountMap(el, { area, boliger: s.scan?.boliger, editable: true, boligerRef: () => S().scan?.boliger,
    onArea: (a) => { area = a; s.kortOmraade = a; save("settings"); } }).catch((e) => { el.innerHTML = `<p class="muted">${esc(e.message)}</p>`; return null; });
  if (!el.isConnected) return;   // man er gået til en anden side, mens kortet blev hentet
  attachAddressSuggest($("#bkQ"), { types: "alle", onPick: () => $("#bkFind")?.click() });
  $("#bkHow").onclick = (e) => { e.preventDefault(); document.querySelector('[data-blm="case"]')?.click(); setTimeout(() => { const d = document.querySelector(".bl-send"); if (d) { d.open = true; d.scrollIntoView({ block: "start" }); } }, 80); };
  $("#bkR").oninput = (e) => { s.radiusKm = +e.target.value; $("#bkRv").textContent = `${s.radiusKm} km`; save("settings"); };
  $("#bkFind").onclick = async () => {
    const q = $("#bkQ").value.trim(); if (!q) return toast("Skriv et postnummer eller en by");
    s.kortSoeg = q; save("settings");
    try {
      const r = await api(`/api/property/lookup?${new URLSearchParams({ adresse: q })}`);
      area = { type: "cirkel", lat: r.adresse.lat, lon: r.adresse.lon, radius_m: (s.radiusKm || 2) * 1000, navn: q };
      s.kortOmraade = area; save("settings"); M?.setArea(area);
    } catch (e) { toast(e.message); }
  };
  $("#bkRead").onclick = () => {
    const t = $("#bkTxt").value; const list = parseListings(t);
    if (!list.length) return toast("Fandt ingen boliger med adresse og pris – prøv i chatten, så læser AI'en siden");
    s.boliger = list; save("settings"); toast(`${list.length} boliger klar`);
    host.querySelector(".bk-in summary").textContent = `Boliger at gennemgå (${list.length})`;
  };
  $("#bkScan").onclick = async (e) => {
    if (!area && !$("#bkQ").value.trim()) return toast("Vælg et område først");
    s.maxPris = Number($("#bkMax").value) || 0; s.kat = $("#bkKat").value; save("settings");
    const b = e.target; b.disabled = true; b.textContent = s.boliger?.length ? `Gennemgår ${s.boliger.length} boliger…` : "Henter området…";
    try {
      const r = await areaScan({ omraade: area || $("#bkQ").value.trim(), radius_km: s.radiusKm, max_pris: s.maxPris, kategori: s.kat },
        { api: { post: (p, body, o) => api(p, { method: "POST", body, ...o }) }, get: (p) => api(p, SLOW) });
      $("#bkOut").innerHTML = resultsHtml(S().scan); M?.setBoliger(S().scan.boliger); if (area) M?.setArea(area);
      if (!r.ok) toast(r.text);
    } catch (err) { $("#bkOut").innerHTML = `<p class="muted">⚠️ ${esc(err.message)}</p>`; }
    finally { b.disabled = false; b.textContent = "Find de bedste cases"; }
  };

}
