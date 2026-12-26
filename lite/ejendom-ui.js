// Ejendomsmappe i Bolig-siden: skriv en adresse → matrikel, BBR, planer, byggeret, jord/støj/forurening, salg,
// annoncer og dokumenter (lokalplan-PDF, jordforureningsattest, kloak/byggesager …). Herfra bygges huset i Tegning,
// og en tilbygning planlægges med materialer, pris og opførelse.
import { $, aiReady, esc, generate, save, state, toast } from "./core.js";
import { attachAddressSuggest } from "./addr-suggest.js";
import { api, isConnected } from "./account.js";
import { addExtension, houseFromDossier, partsOf, requiresAction } from "./ejendom.js";
import { measureDossier, PART_TYPES, dimsOf } from "./aerial-measure.js";
import { traceFromAerial } from "./aerial.js";
import { measureAll, autoHouseSmart, learnFromManual, checkHTML } from "./house-auto.js";
import { openMeasure } from "./measure-ui.js";
import { archiveCardHTML, caseFolderCardHTML, modelFor, wireArchive, wireCaseFolder } from "./case-ui.js";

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

/** Luftfoto med omrids ovenpå (SVG i billedets pixels). Ren funktion. */
export function airOverlay(d, air, draft = null) {
  const [x0, y0, x1, y1] = air.bbox, S = air.size || 768;
  const px = ([x, y]) => `${(((x - x0) / (x1 - x0)) * S).toFixed(1)},${(((y1 - y) / (y1 - y0)) * S).toFixed(1)}`;
  const poly = (ring, cls) => `<polygon class="${cls}" points="${ring.map(px).join(" ")}"/>`;
  let out = "";
  if (d.matrikel?.omrids?.length) out += poly(d.matrikel.omrids, "ej-o-grund");
  const hus = d.omrids_manuelt?.length >= 3 ? d.omrids_manuelt : d.fodaftryk?.hus?.ring;
  if (hus) out += poly(hus, "ej-o-hus") + label(hus, "1", px);
  (d.fodaftryk?.udhuse || []).forEach((u, i) => { out += poly(u.ring, "ej-o-udhus") + label(u.ring, String(i + 2), px); });
  // Målte rygninger (gule linjer)
  for (const ln of d.tagMaal?.lines || []) if (ln) { const [a, b] = ln.map((p) => px(p).split(",")); out += `<line class="ej-o-ridge" x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}"/>`; }
  if (draft?.length) out += `<polyline class="ej-o-draft" points="${draft.map(px).join(" ")}"/>` + draft.map((p) => `<circle class="ej-o-pt" cx="${px(p).split(",")[0]}" cy="${px(p).split(",")[1]}" r="7"/>`).join("");
  return `<svg viewBox="0 0 ${S} ${S}" class="ej-o" preserveAspectRatio="none">${out}</svg>`;
}
const label = (ring, t, px) => { const c = [ring.reduce((a, p) => a + p[0], 0) / ring.length, ring.reduce((a, p) => a + p[1], 0) / ring.length], [x, y] = px(c).split(","); return `<g class="ej-o-lbl"><circle cx="${x}" cy="${y}" r="15"/><text x="${x}" y="${+y + 6}" text-anchor="middle">${t}</text></g>`; };

/** Tag og bygninger målt på luftfotoet – med knapper til at rette. */
export function partsHTML(d) {
  const tm = d.tagMaal, dele = partsOf(d), valg = d.tagValg || {};
  const hr = d.omrids_manuelt?.length >= 3 ? d.omrids_manuelt : d.fodaftryk?.hus?.ring;
  let husMaal = "";
  if (hr?.length >= 3) {
    const { l, b } = dimsOf(hr), A = Math.abs(hr.reduce((s2, a, i) => { const q = hr[(i + 1) % hr.length]; return s2 + a[0] * q[1] - q[0] * a[1]; }, 0)) / 2;
    const sides = hr.map((p, i) => { const q = hr[(i + 1) % hr.length]; return Math.hypot(q[0] - p[0], q[1] - p[1]); });
    const src = { manuelt: "målt af dig", "Luftfoto (målt)": "målt på luftfotoet", "AI-luftfoto": "tegnet af AI" }[d.omrids_kilde] || (d.omrids_manuelt ? "dit omrids" : "kortets bygningsomrids");
    husMaal = `<div class="ej-husmaal"><b>Huset måler ${String(l).replace(".", ",")} × ${String(b).replace(".", ",")} m · ${String(Math.round(A * 10) / 10).replace(".", ",")} m²</b><small class="muted"> (${src})</small><div class="mz-sides">${sides.map((L, i) => `<span>${String.fromCharCode(65 + (i % 26))} ${L.toFixed(2).replace(".", ",")} m</span>`).join("")}</div>${d.omrids_valg?.grund ? `<small class="muted">🤖 ${esc(d.omrids_valg.grund)}</small>` : ""}</div>`;
  }
  husMaal += checkHTML(d);
  if (!tm && !dele.length) return husMaal;
  const TY = { gable: "Saddeltag", hip: "Valmtag", flat: "Fladt tag" }, pct = (v) => Math.round(v * 100) + " %";
  let m = null; try { m = houseFromDossier(d).model; } catch {}
  const n = tm?.tag?.length || 0, rect = (i) => m?.roofParts?.[i] || null;
  const tagRows = (tm?.tag || []).map((t, i) => {
    const r = rect(i), ax = valg[i] || t.ridge, long = r ? ((r.x1 - r.x0 >= r.y1 - r.y0) ? "x" : "y") === ax : null;
    return `<tr><th>${n > 1 ? `Del ${i + 1}${i === 0 ? " (hovedhus)" : ""}` : "Tag"}</th><td><b>${TY[valg.type || t.type] || t.type}</b>, rygning ${long == null ? (ax === "x" ? "langs huset" : "på tværs") : long ? "langs den lange side" : "på tværs (gavl mod den lange side)"}
      <small class="muted"> · sikkerhed ${pct(t.conf)}${valg[i] ? " · rettet af dig" : ""}</small><br><small class="muted">Målt: lysforskel ${pct(Math.max(t.maal.kontrastX, t.maal.kontrastY))}, spring ved kip ${pct(Math.max(t.maal.springX, t.maal.springY))}, tagstensretning ${t.maal.tekstur > 0 ? "langs x" : "langs y"}</small></td>
      <td class="ej-pa"><button class="btn ghost sm" type="button" data-flip="${i}" title="Vend rygningen 90°">↻ Vend</button></td></tr>`;
  }).join("");
  const typeSel = `<select data-rooftype><option value="">Tagform: målt</option>${Object.entries(TY).map(([k, v]) => `<option value="${k}"${valg.type === k ? " selected" : ""}>${v}</option>`).join("")}</select>`;
  const partRows = dele.map((p) => `<tr><th>${p.i + 2}</th><td><select data-part="${p.i}">${PART_TYPES.map((t) => `<option${t === p.type ? " selected" : ""}>${t}</option>`).join("")}</select>
      <div class="ej-pm">${p.areal} m² · ${String(p.l).replace(".", ",")} × ${String(p.b).replace(".", ",")} m · ${p.sammenbygget ? "<b>bygget sammen med huset</b>" : `${String(p.afstand).replace(".", ",")} m fra huset`}${p.valgt ? " · valgt af dig" : ` · sikkerhed ${pct(p.sikkerhed)}`}</div>
      ${p.grunde.length ? `<div class="ej-pm muted">${p.grunde.map(esc).join(" · ")}</div>` : ""}</td></tr>`).join("");
  return `${husMaal}<div class="ej-parts">
    ${tm ? `<div class="row" style="gap:6px;align-items:center"><b class="grow">Taget – målt på luftfotoet</b>${typeSel}</div><table class="ej-kv">${tagRows}</table>` : ""}
    ${dele.length ? `<b style="display:block;margin-top:8px">Bygninger på grunden – målt</b><p class="muted" style="font-size:11.5px;margin:2px 0 4px">Nummer = tallet på luftfotoet. Ret typen, hvis den er forkert – "Del af huset" lægges sammen med huset i Tegning.</p><table class="ej-kv ej-ptab">${partRows}</table>` : ""}
    ${(() => { let fl = []; try { fl = houseFromDossier({ ...d, husHelt: false }).model.site?.floeje || []; } catch {} if (!fl.length) return "";
      return `<b style="display:block;margin-top:8px">Husets fløje på kortet</b><p class="muted" style="font-size:11.5px;margin:2px 0 4px">Kortet tegner ofte sammenbyggede skure og garager med i husets omrids. Vælg, hvad hver fløj er – så tegnes skure som udhuse og ikke som rum i boligen.</p><table class="ej-kv ej-ptab">${fl.map((w) => `<tr><td>Fløj mod ${w.retning}<br><small class="muted">${String(w.l).replace(".", ",")} × ${String(w.b).replace(".", ",")} m · ${w.areal} m²${w.valgt ? "" : w.skur ? " · skilt fra, fordi husets areal ellers ikke passer" : ""}</small></td><td><select data-floej="${w.i}"><option value="hus"${w.skur ? "" : " selected"}>Del af huset</option><option value="skur"${w.skur ? " selected" : ""}>Skur / udhus / garage</option></select></td></tr>`).join("")}</table>`; })()}
    ${tm ? "" : `<p class="muted" style="font-size:12px">Taget måles, når luftfotoet er hentet.</p>`}</div>`;
}

const ROOF_DK = { saddeltag: "Saddeltag", valm: "Valmtag", valmtag: "Valmtag", fladt: "Fladt tag", ensidigt: "Ensidigt tag" };
export function aiHTML(a) {
  const t = a.tag || {}, g = a.grund || {}, yes = (v) => (v ? "ja" : "nej");
  return `<div class="ej-ai"><b>AI-analyse af luftfotoet</b><table class="ej-kv">
    ${t.type ? `<tr><th>Tag</th><td>${esc(ROOF_DK[String(t.type).toLowerCase()] || t.type)}${t.haeldning ? `, ca. ${esc(String(t.haeldning))}°` : ""}${t.materiale ? `, ${esc(t.materiale)}` : ""}${t.ryg ? ` – rygning på ${esc(t.ryg)}` : ""}</td></tr>` : ""}
    ${(a.bygninger || []).map((b) => `<tr><th>Bygning ${esc(String(b.nr ?? ""))}</th><td>${esc(b.type || "")}${b.note ? ` – ${esc(b.note)}` : ""}</td></tr>`).join("")}
    ${Object.keys(g).length ? `<tr><th>Grunden</th><td>${[g.terrasse != null && "terrasse: " + yes(g.terrasse), g.pool != null && "pool: " + yes(g.pool), g.solceller != null && "solceller: " + yes(g.solceller), g.traeer && "træer: " + g.traeer, g.indkoersel && "indkørsel: " + g.indkoersel, g.fri_have_m2 && "fri have ca. " + g.fri_have_m2 + " m²"].filter(Boolean).map(esc).join(" · ")}</td></tr>` : ""}
    ${a.tilbygning?.bedste_side ? `<tr><th>Tilbygning</th><td>Bedst mod <b>${esc(a.tilbygning.bedste_side)}</b>${a.tilbygning.begrundelse ? ` – ${esc(a.tilbygning.begrundelse)}` : ""}</td></tr>` : ""}
    ${(a.noter || []).length ? `<tr><th>Noter</th><td>${a.noter.map(esc).join("<br>")}</td></tr>` : ""}</table>
    <p class="muted" style="font-size:11.5px;margin:4px 0 0">Vurderet af AI ud fra billedet – tag og mål bør tjekkes på stedet.</p></div>`;
}

export const AIR_PROMPT = `Du er bygningskonstruktør og analyserer et lodret luftfoto (ortofoto) af en dansk ejendom. Nord er op. Billedet er {S}×{S} pixels og dækker {M}×{M} meter ({R} m pr. pixel).
Bygningerne er markeret med nummererede omrids: 1 = huset (blå), 2, 3 … = andre bygninger (grå). Den røde stiplede linje er skellet.
Svar KUN med JSON:
{"tag":{"type":"saddeltag|valm|fladt|ensidigt","haeldning":grader,"ryg":"langs|tværs","materiale":"fx røde tegl, sort eternit, tagpap","solceller":true/false},
 "bygninger":[{"nr":1,"type":"hus|garage|carport|udhus|drivhus|anneks|overdækning","note":"kort"}],
 "grund":{"terrasse":true/false,"pool":true/false,"solceller":true/false,"traeer":"få|nogle|mange","indkoersel":"fx grus mod vest","fri_have_m2":tal},
 "tilbygning":{"bedste_side":"syd|nord|øst|vest","begrundelse":"plads, sol, afstand til skel"},
 "omrids_px":[[x,y],…] (KUN hvis der ikke er et blåt omrids: husets hjørner i pixels, med uret),
 "noter":["maks 4 korte observationer – fx tilbygninger, skure der ikke står i BBR, skygge fra træer"]}
"ryg":"langs" betyder at rygningen løber langs husets længste side.`;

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
    <section class="card ej-air"><div class="row" style="gap:6px;align-items:center;flex-wrap:wrap"><h4 class="grow" style="margin:0">Luftfoto og bygninger</h4>
        <button class="btn sub sm" data-air="ai" type="button">🤖 Analysér med AI</button><button class="btn sub sm" data-air="seg" type="button">📐 Mål husets form</button><button class="btn sub sm" data-air="tap" type="button">👆 Tryk på huset</button><button class="btn sm" data-air="draw" type="button">📏 Mål huset</button></div>
      <p class="muted" style="font-size:12px;margin:4px 0 8px">${d.fodaftryk?.hus ? `Fundet: huset (${n0(d.fodaftryk.hus.areal)} m²)${d.fodaftryk.udhuse?.length ? " og " + d.fodaftryk.udhuse.map((u) => `${esc(u.type)} (${n0(u.areal)} m²)`).join(", ") : ""} – bruges til husets form i Tegning.` : "Ingen bygningsomrids i kortdata – tryk Tegn omrids og sæt husets hjørner på billedet, eller lad AI'en prøve."}</p>
      <div class="ej-airbox" id="ejAir"><div class="muted" style="padding:20px">Henter luftfoto …</div></div>
      <div id="ejParts">${partsHTML(d)}</div>
      <div id="ejAirAI">${d.luftfotoAI ? aiHTML(d.luftfotoAI) : ""}</div></section>
    ${archiveCardHTML(d)}
    ${caseFolderCardHTML()}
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
  st.cache ||= {};
  if (st.last?.adresse?.adresse) st.cache[st.last.adresse.adresse] = st.last;
  host.innerHTML = `<div class="card ej-card"><h3 style="margin-top:0">Ejendomsmappe</h3>
    <p class="muted" style="font-size:12.5px;margin-top:0">Skriv en adresse – Jarvis samler matrikel, BBR, lokalplan og byggeret, jordart, støj, jordforurening, salg og annoncer samt links til lokalplan, attester, kloak- og byggesagstegninger. Derefter kan huset bygges i Tegning, og du kan planlægge en tilbygning.</p>
    <div class="row" style="gap:6px;margin-bottom:8px">
      <button class="btn sub sm" id="ejFilterAction" type="button">Kræver handling</button>
    </div>
    <form class="row" id="ejForm" style="gap:6px" autocomplete="off"><input id="ejAdr" class="grow" placeholder="fx Skovvej 4, 8800 Viborg" value="${esc(st.adresse || "")}"/><button class="btn sm" id="ejGo" type="submit">Hent alt</button></form>
    <div id="ejRecentBox"></div>
    <div id="ejOut" style="margin-top:10px"></div></div>`;

  let filterActive = false;
  const filterBtn = host.querySelector("#ejFilterAction");
  const recentBox = host.querySelector("#ejRecentBox");

  const renderRecent = () => {
    if (!recentBox) return;
    const hist = st.hist || [];
    const filtered = filterActive ? hist.filter((h) => {
      const d = st.cache?.[h] || (st.last?.adresse?.adresse === h ? st.last : null);
      return requiresAction(d);
    }) : hist;
    recentBox.innerHTML = filtered.length ? `<div class="ej-recent" aria-label="Seneste adresser">${filtered.map((h) => `<button type="button" data-ejh="${esc(h)}">${esc(h.split(",")[0])}</button>`).join("")}</div>` : (filterActive ? `<p class="muted" style="font-size:12.5px;margin:4px 0">Ingen ejendomme kræver handling i historikken.</p>` : "");
    recentBox.querySelectorAll("[data-ejh]").forEach((b) => (b.onclick = () => {
      const addr = b.dataset.ejh;
      $("#ejAdr").value = addr;
      const cached = st.cache?.[addr] || (st.last?.adresse?.adresse === addr ? st.last : null);
      if (cached) show(cached); else $("#ejForm").requestSubmit();
    }));
  };

  if (filterBtn) {
    filterBtn.onclick = () => {
      filterActive = !filterActive;
      filterBtn.classList.toggle("on", filterActive);
      renderRecent();
    };
  }

  renderRecent();

  // Åbnet fra "Mine ejendomme": slå adressen op med det samme
  attachAddressSuggest($("#ejAdr"), { onPick: () => $("#ejForm").requestSubmit() });
  if (st.autoGo && st.adresse) { st.autoGo = false; setTimeout(() => $("#ejForm")?.requestSubmit(), 0); }
  const out = $("#ejOut");
  const show = (d) => { out.innerHTML = dossierHTML(d); bind(d); paintParts(d); loadAir(d); wireArchive(out, d); wireCaseFolder(out, () => ({ d, m: modelFor(d) })); };
  let air = null, draft = null;
  const paintAir = (d) => { const box = $("#ejAir"); if (!box || !air) return; box.innerHTML = `<img src="${air.data}" alt="Luftfoto af grunden">${airOverlay(d, air, draft)}<span class="ej-air-src">${esc(air.kilde)}</span>`; };
  const loadAir = async (d) => {
    const box = $("#ejAir"); if (!box) return;
    if (!isConnected() || !d.adresse?.x) { box.innerHTML = `<p class="muted" style="padding:12px">Log ind for at hente luftfoto.</p>`; return; }
    try {
      air = d._air && d._air.bbox ? d._air : await api(`/api/property/luftfoto?x=${d.adresse.x}&y=${d.adresse.y}&r=40`); d._air = air; persist(d); paintAir(d);
      // Mål taget og bygningerne på billedet (hurtigt, ingen AI)
      if (!d.omrids_valg) { try { await autoHouseSmart(d, { api }); d.tagMaal = null; persist(d); paintAir(d); } catch (e) { console.warn("omrids:", e); } }
      if (!d.tagMaal) { try { await measureAll(d, houseFromDossier); persist(d); paintAir(d); paintParts(d); } catch (e) { console.warn("måling:", e); } }
    }
    catch (e) { box.innerHTML = `<p class="muted" style="padding:12px">⚠️ Luftfoto: ${esc(e.message)}</p>`; }
  };
  const persist = (d) => {
    st.last = d;
    if (d?.adresse?.adresse) {
      st.cache ||= {};
      st.cache[d.adresse.adresse] = d;
    }
    save("settings");
    renderRecent();
  };
  const paintParts = (d) => {
    const box = $("#ejParts"); if (!box) return;
    box.innerHTML = partsHTML(d);
    box.querySelectorAll("[data-flip]").forEach((b) => (b.onclick = () => { const i = +b.dataset.flip, t = d.tagMaal?.tag?.[i]; const cur = d.tagValg?.[i] || t?.ridge || "x"; d.tagValg = { ...(d.tagValg || {}), [i]: cur === "x" ? "y" : "x" }; flipLine(d, i); persist(d); paintAir(d); paintParts(d); toast("Rygningen er vendt – byg huset igen i Tegning for at se det"); }));
    box.querySelectorAll("[data-floej]").forEach((sel) => (sel.onchange = () => { d.floeje = { ...(d.floeje || {}), [sel.dataset.floej]: sel.value }; delete d.husHelt; persist(d); paintParts(d); toast(sel.value === "skur" ? "Fløjen tegnes nu som udhus – byg huset igen i Tegning" : "Fløjen er nu en del af huset – byg huset igen i Tegning"); }));
    const ts = box.querySelector("[data-rooftype]"); if (ts) ts.onchange = () => { d.tagValg = { ...(d.tagValg || {}), type: ts.value || undefined }; if (!ts.value) delete d.tagValg.type; persist(d); paintParts(d); };
    box.querySelectorAll("[data-part]").forEach((sel) => (sel.onchange = () => { d.deleTyper = { ...(d.deleTyper || {}), [sel.dataset.part]: sel.value }; persist(d); paintParts(d); toast(`Bygning ${+sel.dataset.part + 2}: ${sel.value}`);
      if (sel.value === "Del af huset" || d.tagMaal) { d.tagMaal = null; measureAll(d, houseFromDossier).then(() => { persist(d); paintAir(d); paintParts(d); }).catch(() => {}); } }));
  };
  const flipLine = (d, i) => { const ln = d.tagMaal?.lines?.[i]; if (!ln) return; const c = [(ln[0][0] + ln[1][0]) / 2, (ln[0][1] + ln[1][1]) / 2], h = [(ln[1][0] - ln[0][0]) / 2, (ln[1][1] - ln[0][1]) / 2]; d.tagMaal.lines[i] = [[c[0] + h[1], c[1] - h[0]], [c[0] - h[1], c[1] + h[0]]]; };
  const analyse = async (d, btn) => {
    if (!air) return toast("Luftfotoet er ikke hentet endnu");
    if (!aiReady()) return toast("AI'en er ikke klar – vælg Server under Indstillinger");
    btn.disabled = true; btn.textContent = "Analyserer…";
    try {
      // Billede + omrids brændt ind, så AI'en ved hvilken bygning der er hvilken
      const S = air.size || 768, c = document.createElement("canvas"); c.width = S; c.height = S; const ctx = c.getContext("2d");
      const im = new Image(); await new Promise((ok, no) => { im.onload = ok; im.onerror = no; im.src = air.data; }); ctx.drawImage(im, 0, 0, S, S);
      const svg = airOverlay(d, air).replace("<svg ", `<svg xmlns="http://www.w3.org/2000/svg" width="${S}" height="${S}" `).replace(/class="ej-o-hus"/g, 'fill="none" stroke="#2aa7ff" stroke-width="3"').replace(/class="ej-o-udhus"/g, 'fill="none" stroke="#dddddd" stroke-width="3"').replace(/class="ej-o-grund"/g, 'fill="none" stroke="#ff3b30" stroke-width="2" stroke-dasharray="10 6"').replace(/<g class="ej-o-lbl">/g, '<g fill="#fff" font-size="18" font-weight="700" font-family="sans-serif">').replace(/<circle cx="([\d.]+)" cy="([\d.]+)" r="15"\/>/g, '<circle cx="$1" cy="$2" r="15" fill="#0b5cab"/>');
      const ov = new Image(); await new Promise((ok, no) => { ov.onload = ok; ov.onerror = no; ov.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg); }); ctx.drawImage(ov, 0, 0);
      const M = Math.round(air.bbox[2] - air.bbox[0]);
      const sys = AIR_PROMPT.replace(/\{S\}/g, S).replace(/\{M\}/g, M).replace("{R}", String(air.m_pr_px).replace(".", ","));
      const ctxTxt = `Adresse: ${d.adresse?.adresse || ""}. BBR: ${(d.bygninger || []).map((b) => `${b.anvendelse} ${b.bebygget_m2 || "?"} m² (tag: ${b.tag || "?"})`).join("; ") || "ukendt"}.`;
      const raw = await generate([{ role: "system", content: sys }, { role: "user", content: [{ type: "text", text: ctxTxt }, { type: "image_url", image_url: { url: c.toDataURL("image/jpeg", 0.88) } }] }], { temperature: 0.2, max_tokens: 1500 });
      const a = JSON.parse(raw.match(/\{[\s\S]*\}/)?.[0] || "{}");
      if (!a.tag && !a.bygninger) throw new Error("AI'en gav ikke et brugbart svar – prøv igen");
      const hasRing = d.omrids_manuelt?.length >= 3 || d.fodaftryk?.hus?.ring;
      if (!hasRing && Array.isArray(a.omrids_px) && a.omrids_px.length >= 4) {
        const [x0, , x1, y1] = air.bbox, k = (x1 - x0) / S;
        d.omrids_manuelt = a.omrids_px.map(([px, py]) => [x0 + px * k, y1 - py * k]); d.omrids_kilde = "AI";
        toast("AI'en har tegnet husets omrids – tjek det på billedet");
      }
      delete a.omrids_px; d.luftfotoAI = a; persist(d);
      $("#ejAirAI").innerHTML = aiHTML(a); paintAir(d);
    } catch (e) { toast("⚠️ " + e.message); } finally { btn.disabled = false; btn.textContent = "🤖 Analysér med AI"; }
  };
  const drawMode = (d, btn) => {
    const box = $("#ejAir"); if (!air || !box) return toast("Luftfotoet er ikke hentet endnu");
    if (draft) { // færdig
      if (draft.length >= 3) { d.omrids_manuelt = draft; d.omrids_kilde = "manuelt"; persist(d); toast("Omrids gemt – bruges når du bygger huset"); }
      draft = null; box.classList.remove("drawing"); btn.textContent = "✏️ Tegn omrids"; paintAir(d); box.onclick = null; return;
    }
    draft = []; box.classList.add("drawing"); btn.textContent = "✓ Færdig"; toast("Tryk på husets hjørner én efter én – tryk Færdig bagefter");
    box.onclick = (e) => {
      const r = box.getBoundingClientRect(), [x0, y0, x1, y1] = air.bbox;
      draft.push([x0 + ((e.clientX - r.left) / r.width) * (x1 - x0), y1 - ((e.clientY - r.top) / r.height) * (y1 - y0)]); paintAir(d);
    };
  };
  const bind = (d) => {
    out.querySelector('[data-ej="house"]').onclick = () => toCad(d, false);
    out.querySelector('[data-ej="annex"]').onclick = () => toCad(d, true);
    out.querySelector('[data-air="ai"]').onclick = (e) => analyse(d, e.currentTarget);
    out.querySelector('[data-air="draw"]').onclick = async (e) => {
      const b = e.currentTarget; if (!d.adresse?.x) return toast("Adressen mangler koordinater");
      b.disabled = true; const t0 = b.textContent; b.textContent = "Henter skarpt luftfoto …";
      try {
        const ring = d.omrids_manuelt?.length >= 3 ? d.omrids_manuelt : d.fodaftryk?.hus?.ring || null;
        const c = ring ? ring.reduce((a, p) => [a[0] + p[0] / ring.length, a[1] + p[1] / ring.length], [0, 0]) : [d.adresse.x, d.adresse.y];
        // skarpere udsnit (50 × 50 m) centreret på huset – ca. 6,5 cm pr. pixel
        let sharp; try { sharp = await api(`/api/property/luftfoto?x=${c[0].toFixed(2)}&y=${c[1].toFixed(2)}&r=25`); } catch { sharp = air || d._air; }
        if (!sharp?.bbox) throw new Error("Luftfotoet kunne ikke hentes");
        const bbr = (d.bygninger || []).find((x) => x.bebygget_m2);
        openMeasure({ air: sharp, ring, title: d.adresse?.adresse || "Mål huset", bbrArea: bbr?.bebygget_m2 || null, onSave: async (r, as) => {
          if (as === "hus") { d.omrids_manuelt = r; d.omrids_kilde = "manuelt"; toast("Husets omrids er gemt – Jarvis lærer af din måling"); learnFromManual(d, r, { api }).then(() => { persist(d); const bx = document.getElementById("ejParts"); if (bx) bx.innerHTML = partsHTML(d); }); }
          else { const u = [...(d.fodaftryk?.udhuse || [])]; u.push({ ring: r, areal: Math.round(Math.abs(r.reduce((s2, a, i) => { const q = r[(i + 1) % r.length]; return s2 + a[0] * q[1] - q[0] * a[1]; }, 0)) / 2), type: as }); d.fodaftryk = { ...(d.fodaftryk || {}), udhuse: u }; d.deleTyper = { ...(d.deleTyper || {}), [u.length - 1]: as }; toast(`${as} er gemt`); }
          d.tagMaal = null; try { await measureAll(d, houseFromDossier); } catch {}
          persist(d); show(d);
        } });
      } catch (err) { toast("⚠️ " + err.message); }
      finally { b.disabled = false; b.textContent = t0; }
    };
    out.querySelector('[data-air="tap"]').onclick = (e) => {
      const b = e.currentTarget, box = $("#ejAir"); if (!box || !air) return toast("Luftfotoet er ikke hentet endnu");
      b.classList.add("on"); box.classList.add("ej-tap"); toast("Tryk midt på taget af huset på luftfotoet");
      box.addEventListener("click", async (ev) => {
        box.classList.remove("ej-tap"); b.classList.remove("on");
        const r = box.getBoundingClientRect(), S = air.size || 768, seed = [((ev.clientX - r.left) / r.width) * S, ((ev.clientY - r.top) / r.height) * S];
        try { const t = await traceFromAerial(d, { api, generate, aiOk: false, seedPx: seed }); d.tagMaal = null; await measureAll(d, houseFromDossier); persist(d); show(d); toast(`Huset er målt ud fra dit tryk: ${t.seg?.area || "?"} m²`); }
        catch (err) { toast("⚠️ " + err.message + " – prøv at trykke et andet sted på taget"); }
      }, { once: true });
    };
    out.querySelector('[data-air="seg"]').onclick = async (e) => {
      const b = e.currentTarget; b.disabled = true; b.textContent = "Måler …";
      try { const r = await traceFromAerial(d, { api, generate, aiOk: false }); d.tagMaal = null; await measureAll(d, houseFromDossier); persist(d); show(d); toast(`Husets form målt på luftfotoet: ${r.seg?.area || "?"} m² (sikkerhed ${Math.round((r.seg?.conf || 0) * 100)} %)`); }
      catch (err) { toast("⚠️ " + err.message); b.disabled = false; b.textContent = "📐 Mål husets form"; }
    };
    out.querySelector('[data-ej="json"]').onclick = () => { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([JSON.stringify(d, null, 2)], { type: "application/json" })); a.download = "ejendomsmappe.json"; a.click(); };
  };
  const toCad = (d, annex) => {
    try {
      let { model, notes } = houseFromDossier(d);
      if (annex) {
        const rest = d.byggeret?.rest_m2, area = rest != null ? Math.max(10, Math.min(30, rest)) : 20, depth = 4000;
        model = addExtension(model, { side: model.site?.annexSide || "S", width: Math.round((area / 4) * 10) * 100, depth, roof: "flat" }).model;
      }
      state.settings.cadModel = model; state.settings.cadProjectId = null; state.settings.cadPane = annex ? "tilbyg" : "3d"; save("settings");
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
      st.adresse = a; st.last = d;
      st.cache ||= {}; st.cache[a] = d;
      st.hist = [a, ...(st.hist || []).filter((x) => x.toLowerCase() !== a.toLowerCase())].slice(0, 6);
      save("settings"); show(d); renderRecent();
    } catch (err) { out.innerHTML = `<p class="muted">⚠️ ${esc(err.message)}</p>`; } finally { btn.disabled = false; btn.textContent = "Hent alt"; }
  };
}
