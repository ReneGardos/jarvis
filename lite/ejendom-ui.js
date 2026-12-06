// Ejendomsmappe i Bolig-siden: skriv en adresse → matrikel, BBR, planer, byggeret, jord/støj/forurening, salg,
// annoncer og dokumenter (lokalplan-PDF, jordforureningsattest, kloak/byggesager …). Herfra bygges huset i Tegning,
// og en tilbygning planlægges med materialer, pris og opførelse.
import { $, esc, save, state, toast } from "./core.js";
import { api, isConnected } from "./account.js";
import { addExtension, houseFromDossier } from "./ejendom.js";

const kr = (n) => (n == null ? "–" : Math.round(n).toLocaleString("da-DK") + " kr");
const n0 = (n) => (n == null ? "–" : Math.round(n).toLocaleString("da-DK"));
const goto = (t) => dispatchEvent(new CustomEvent("jarvis:go", { detail: t }));
const FLAG = { advarsel: "⚠️", mulighed: "💡", info: "ℹ️" };
const DOC_ICON = { plan: "📄", miljø: "🌱", register: "🗂️", tegninger: "📐", jura: "⚖️", salg: "🏷️", kort: "🗺️" };

/** Grundens omrids og husets placering som lille SVG (UTM-koordinater, nord op). Ren funktion. */
export function plotSVG(d) {
  const ring = d.matrikel?.omrids;
  if (!ring?.length) return "";
  const xs = ring.map((p) => p[0]), ys = ring.map((p) => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), w = x1 - x0 || 1, h = y1 - y0 || 1, pad = Math.max(w, h) * 0.08;
  const pts = ring.map((p) => `${(p[0] - x0).toFixed(1)},${(y1 - p[1]).toFixed(1)}`).join(" ");
  const ax = d.adresse?.x, ay = d.adresse?.y, dot = ax && ay ? `<circle cx="${(ax - x0).toFixed(1)}" cy="${(y1 - ay).toFixed(1)}" r="${(Math.max(w, h) * 0.02).toFixed(1)}" fill="#e0574f"/>` : "";
  const fs = (Math.max(w, h) * 0.05).toFixed(1);
  return `<svg class="ej-plot" viewBox="${-pad} ${-pad} ${w + 2 * pad} ${h + 2 * pad}" role="img" aria-label="Grundens omrids"><polygon points="${pts}" fill="rgba(82,194,232,.15)" stroke="#52c2e8" stroke-width="${(Math.max(w, h) * 0.008).toFixed(2)}"/>${dot}
    <text x="${(w / 2).toFixed(1)}" y="${(h + pad * 0.8).toFixed(1)}" text-anchor="middle" font-size="${fs}" fill="currentColor">${n0(w)} × ${n0(h)} m · ${n0(d.matrikel.omrids_areal)} m²</text><text x="${(w + pad * 0.5).toFixed(1)}" y="${(-pad * 0.2).toFixed(1)}" font-size="${fs}" fill="currentColor" text-anchor="end">N↑</text></svg>`;
}

/** HTML for hele mappen. Ren funktion (ingen DOM-afhængigheder). */
export function dossierHTML(d) {
  const b = d.bygninger || [], mat = d.matrikel, br = d.byggeret || {}, g = d.geo, s = d.salg || {}, adr = s.adresse;
  const row = (k, v) => (v == null || v === "" ? "" : `<tr><th>${k}</th><td>${v}</td></tr>`);
  const plan = d.plan || {};
  const flags = (d.vurdering || []).map((v) => `<li class="ej-${v.type}">${FLAG[v.type] || "•"} ${esc(v.tekst)}</li>`).join("");
  const fejl = Object.entries(d.fejl || {});
  const byg = b.length ? `<table class="ej-tab"><thead><tr><th>Bygning</th><th class="n">Opført</th><th class="n">Bolig m²</th><th class="n">Bebygget</th><th>Tag / væg</th><th>Varme</th></tr></thead><tbody>
      ${b.map((x) => `<tr><td>${esc(x.anvendelse)}${x.asbest ? " ⚠️" : ""}</td><td class="n">${x.opfoert || "–"}${x.ombygget ? ` (omb. ${x.ombygget})` : ""}</td><td class="n">${n0(x.bolig_m2)}</td><td class="n">${n0(x.bebygget_m2)}</td><td>${esc([x.tag, x.ydervaeg].filter(Boolean).join(" / ") || "–")}</td><td>${esc([x.varme, x.braendsel].filter(Boolean).join(", ") || "–")}</td></tr>`).join("")}</tbody></table>`
    : `<p class="muted" style="font-size:12.5px">BBR-bygninger kræver Datafordeler-nøglen (Konto → Nøgler).${adr?.boligareal ? ` Boligsiden: ${n0(adr.boligareal)} m² bolig, opført ${adr.byggeaar || "?"}.` : ""}</p>`;
  const handler = adr?.handler?.length ? `<table class="ej-tab"><thead><tr><th>Dato</th><th>Type</th><th class="n">Pris</th></tr></thead><tbody>${adr.handler.map((h) => `<tr><td>${esc(h.dato || "–")}</td><td>${esc(h.type || "")}</td><td class="n">${kr(h.pris)}</td></tr>`).join("")}</tbody></table>` : "";
  const m = s.marked || {};
  const naboer = (s.handler || []).slice(0, 12);
  const annoncer = (s.annoncer || []).slice(0, 8);
  return `<div class="ej-head"><div><b>${esc(d.adresse?.adresse || "")}</b><div class="muted" style="font-size:12px">${esc([d.adresse?.kommune && d.adresse.kommune + " Kommune", mat?.matrikelnr && `matr. ${mat.matrikelnr}${mat.ejerlav ? ", " + mat.ejerlav : ""}`, mat?.bfe && "BFE " + mat.bfe].filter(Boolean).join(" · "))}</div></div>
      <div class="row" style="gap:6px;flex-wrap:wrap"><button class="btn sm" data-ej="house" type="button">📐 Byg huset i Tegning</button><button class="btn sub sm" data-ej="annex" type="button">➕ Planlæg tilbygning</button><button class="btn ghost sm" data-ej="json" type="button">⬇ Data</button></div></div>
    ${flags ? `<ul class="ej-flags">${flags}</ul>` : ""}
    <div class="ej-grid">
      <section class="card"><h4>Grund og byggeret</h4>${plotSVG(d)}<table class="ej-kv">
        ${row("Grundareal", mat?.grundareal ? n0(mat.grundareal) + " m²" : adr?.grundareal ? n0(adr.grundareal) + " m² (Boligsiden)" : null)}
        ${row("Anvendelse", esc(plan.anvendelse || ""))}${row("Lokalplan", plan.lokalplan ? `<a href="${esc(plan.lokalplan.link || "#")}" target="_blank" rel="noopener">${esc((plan.lokalplan.nr || "") + " " + (plan.lokalplan.navn || ""))}</a>` : "Ingen fundet")}
        ${row("Bebyggelsesprocent", br.bebygpct != null ? `${br.bebygpct} % (${esc(br.kilde || "")})` : null)}${row("Må bygges i alt", br.maks_etageareal != null ? n0(br.maks_etageareal) + " m² etageareal" : null)}
        ${row("Ledig byggeret", br.rest_m2 != null ? `<b>${n0(br.rest_m2)} m²</b>` : null)}</table></section>
      <section class="card"><h4>Jord, støj og miljø</h4>${g ? `<table class="ej-kv">${row("Jordart", esc(g.jordart || "Ukendt"))}${row("Fundering", g.jord ? esc(g.jord.tekst) : null)}
        ${row("Vejstøj", g.stoej_db ? `${g.stoej_db} dB (Lden)${g.stoej_db >= 58 ? " ⚠️" : ""}` : "Under 55 dB / ikke kortlagt")}
        ${row("Jordforurening", g.forurening?.length ? g.forurening.map((f) => `${esc(f.niveau)}: ${esc(f.navn || f.nr || "")}`).join("<br>") : "Ikke kortlagt ✓")}</table>` : `<p class="muted">Geodata kunne ikke hentes.</p>`}</section>
    </div>
    <section class="card"><h4>Bygninger (BBR)</h4>${byg}</section>
    <section class="card"><h4>Salg og marked</h4>
      ${adr?.til_salg ? `<p>🏷️ <b>Til salg nu</b>: ${kr(adr.til_salg.pris)}${adr.til_salg.url ? ` · <a href="${esc(adr.til_salg.url)}" target="_blank" rel="noopener">Se salgsopstillingen</a>` : ""}</p>` : ""}
      ${handler ? `<p style="margin:6px 0 2px"><b>Handler på adressen</b></p>${handler}` : ""}
      ${m.median_kvm_pris ? `<p style="margin:10px 0 2px"><b>Området (${esc(d.adresse?.postnr || "")})</b>: median ${n0(m.median_kvm_pris)} kr/m² · ${m.antal} handler${adr?.boligareal ? ` · ca. ${kr(m.median_kvm_pris * adr.boligareal)} for ${n0(adr.boligareal)} m²` : ""}</p>` : ""}
      ${naboer.length ? `<details><summary>Seneste salg i området (${s.handler.length})</summary><table class="ej-tab"><tbody>${naboer.map((h) => `<tr><td>${esc(h.adresse || "")}</td><td>${esc(h.dato || "")}</td><td class="n">${kr(h.pris)}</td><td class="n">${h.kvm_pris ? n0(h.kvm_pris) + " kr/m²" : ""}</td></tr>`).join("")}</tbody></table></details>` : ""}
      ${annoncer.length ? `<details><summary>Til salg i området (${s.annoncer.length})</summary><table class="ej-tab"><tbody>${annoncer.map((a) => `<tr><td>${a.url ? `<a href="${esc(a.url)}" target="_blank" rel="noopener">${esc(a.adresse || "Bolig")}</a>` : esc(a.adresse || "")}</td><td class="n">${kr(a.pris)}</td><td class="n">${a.boligareal ? n0(a.boligareal) + " m²" : ""}</td></tr>`).join("")}</tbody></table></details>` : ""}
      ${!adr && !naboer.length ? `<p class="muted" style="font-size:12.5px">Boligsiden svarede ikke – brug linket under Dokumenter.</p>` : ""}</section>
    <section class="card"><h4>Dokumenter og registre</h4><ul class="ej-docs">${(d.dokumenter || []).map((x) => `<li><a href="${esc(x.url)}" target="_blank" rel="noopener">${DOC_ICON[x.type] || "📄"} ${esc(x.titel)}</a><span class="muted">${esc(x.hvad || "")}</span></li>`).join("")}</ul>
      <p class="muted" style="font-size:12px">Kloaktegninger og gamle byggetegninger ligger i kommunens byggesagsarkiv (ofte Weblager) – nogle kommuner kræver, at du bestiller dem. LER viser ledninger i jorden.</p></section>
    <p class="muted" style="font-size:11.5px">Kilder: ${esc((d.kilder || []).join(", "))}. Hentet ${esc((d.hentet || "").slice(0, 16).replace("T", " "))}.${fejl.length ? ` Ikke hentet: ${fejl.map(([k, v]) => `${esc(k)} (${esc(v.slice(0, 80))})`).join("; ")}.` : ""}</p>`;
}

export function mountDossier(host) {
  const st = (state.settings.ejendom ||= {});
  host.innerHTML = `<div class="card ej-card"><h3 style="margin-top:0">Ejendomsmappe</h3>
    <p class="muted" style="font-size:12.5px;margin-top:0">Skriv en adresse – Jarvis samler matrikel, BBR, lokalplan og byggeret, jordart, støj, jordforurening, salg og annoncer samt links til lokalplan, attester, kloak- og byggesagstegninger. Derefter kan huset bygges i Tegning, og du kan planlægge en tilbygning.</p>
    <form class="row" id="ejForm" style="gap:6px" autocomplete="off"><input id="ejAdr" class="grow" placeholder="fx Skovvej 4, 8800 Viborg" value="${esc(st.adresse || "")}"/><button class="btn sm" id="ejGo" type="submit">Hent alt</button></form>
    <div id="ejOut" style="margin-top:10px"></div></div>`;
  const out = $("#ejOut");
  const show = (d) => { out.innerHTML = dossierHTML(d); bind(d); };
  const bind = (d) => {
    out.querySelector('[data-ej="house"]').onclick = () => toCad(d, false);
    out.querySelector('[data-ej="annex"]').onclick = () => toCad(d, true);
    out.querySelector('[data-ej="json"]').onclick = () => { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([JSON.stringify(d, null, 2)], { type: "application/json" })); a.download = "ejendomsmappe.json"; a.click(); };
  };
  const toCad = (d, annex) => {
    try {
      let { model, notes } = houseFromDossier(d);
      if (annex) {
        const rest = d.byggeret?.rest_m2, area = rest != null ? Math.max(10, Math.min(30, rest)) : 20, depth = 4000;
        model = addExtension(model, { side: "S", width: Math.round((area / 4) * 10) * 100, depth, roof: "flat" }).model;
      }
      state.settings.cadModel = model; state.settings.cadPane = annex ? "tilbyg" : "3d"; save("settings");
      toast(notes[0].slice(0, 120)); goto("tegning");
    } catch (e) { toast("⚠️ " + e.message); }
  };
  if (st.last && st.last.adresse?.adresse) show(st.last);
  $("#ejForm").onsubmit = async (e) => {
    e.preventDefault();
    const a = $("#ejAdr").value.trim(); if (a.length < 4) return toast("Skriv en adresse");
    if (!isConnected()) return toast("Log ind under Konto for at hente offentlige data");
    const btn = $("#ejGo"); btn.disabled = true; btn.textContent = "Henter…";
    out.innerHTML = `<p class="muted">Henter matrikel, BBR, planer, geodata, salg og dokumenter …</p>`;
    try {
      const d = await api(`/api/property/dossier?adresse=${encodeURIComponent(a)}`);
      st.adresse = a; st.last = d; save("settings"); show(d);
    } catch (err) { out.innerHTML = `<p class="muted">⚠️ ${esc(err.message)}</p>`; } finally { btn.disabled = false; btn.textContent = "Hent alt"; }
  };
}
