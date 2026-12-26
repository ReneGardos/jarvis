// Sagsmappe: hele projektet samlet i én ZIP – til dit eget fremtidige projekt, en ansøgning til kommunen eller et tilbud.
// Rapport (HTML, klar til print/PDF), tegninger (SVG), CAD/BIM (DXF, IFC), lister (CSV), data (JSON) og originale arkivtegninger.
// Rene funktioner; kun download() rører DOM'en.
import { slabRects } from "./roof3d.js";
import { kloakPlanSVG } from "./kloak.js";
import { bounds, estimate, facade, section, stacked, toDXF, sectionDXF, facadeDXF } from "./cad.js";
import { detailSectionSVG, takeoff, heatLoss, buildSummary } from "./cad-build.js";
import { facadeProSVG, sheetSVG, sitePlanSVG, skelDistances, detectRooms } from "./cad-plan.js";
import { annexModel, buildGuide, mainModel } from "./ejendom.js";
import { makeZip } from "./zip.js";
import { toBIM } from "./bim.js";

export const PURPOSES = {
  projekt: { navn: "Mit fremtidige projekt", kort: "Projekt", tekst: "Overblik over huset, mulighederne, økonomien og næste skridt." },
  ansoegning: { navn: "Ansøgning til kommunen", kort: "Byggeansøgning", tekst: "Tegningssæt, beskrivelse og tjekliste til byggetilladelse på bygogmiljoe.dk." },
  tilbud: { navn: "Tilbud på byggeri", kort: "Tilbud", tekst: "Tilbud med mængder, priser, tidsplan og forbehold – klar til kunden." },
};

const PARTS = { ext: "Ydervæg", roof: "Tag/loft", floor: "Gulv", int: "Indervæg" };
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const kr = (n) => (n == null || !isFinite(n) ? "–" : Math.round(n).toLocaleString("da-DK") + " kr");
const dk = (n, d = 1) => (n == null || !isFinite(n) ? "–" : (Math.round(n * 10 ** d) / 10 ** d).toLocaleString("da-DK"));
const slug = (s) => String(s || "projekt").toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/æ/gi, "ae").replace(/ø/gi, "oe").replace(/å/gi, "aa").replace(/[^\w]+/g, "-").replace(/^-|-$/g, "").slice(0, 50) || "projekt";
const csv = (rows) => "﻿" + rows.map((r) => r.map((c) => { const v = String(c ?? ""); return /[;"\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v; }).join(";")).join("\r\n");

function sections(m) {
  if (Array.isArray(m.sections) && m.sections.length === 2) return m.sections;
  let a = "x"; try { a = section(m).axis; } catch {}
  return [{ axis: a, frac: 0.5 }, { axis: a === "x" ? "y" : "x", frac: 0.4 }];
}

/** Bebygget areal (ydermål) – L/T-huse regnes pr. bygningsdel, ikke som omskrevet rektangel. Ren funktion. */
export function footArea(m) {
  const ext = (m.walls || []).filter((w) => w.type !== "int" && w.phase !== "ny"); if (!ext.length) return 0;
  const t = (ext[0].thickness || 400) / 1000;
  // Husets rigtige omrids (L, T, U). Er husets dele målt op, bruges de. Den omskrevne firkant bruges kun, når væggene ikke danner en lukket form
  const helt = (m.roofParts || []).filter((r) => !r.tilbyg), R = helt.length ? helt : slabRects({ walls: ext, roof: { type: "flat" } });
  const core = R?.length ? R.reduce((s, r) => s + ((r.x1 - r.x0) * (r.y1 - r.y0)) / 1e6, 0) : (() => { const b = bounds({ walls: ext }); return (b.w * b.d) / 1e6; })();
  const per = ext.reduce((s, w) => s + Math.hypot(w.x2 - w.x1, w.y2 - w.y1) / 1000, 0);
  return Math.round((core + (per * t) / 2 + t * t) * 10) / 10;
}

/** Nøgletal for sagen (før/efter, byggeret, afstand til skel, økonomi). Ren funktion. */
export function caseFacts(d, m, opts = {}) {
  const q = estimate(m), an = annexModel(m), main = mainModel(m);
  const grund = d?.matrikel?.grundareal || m.site?.grund || null, br = d?.byggeret || m.site?.byggeret || {};
  const udhuse = (m.site?.udhuse || []).reduce((s, u) => s + (u.areal || 0), 0);
  const annexA = m.annex ? Math.round(((m.annex.width + 200) * (m.annex.depth + 200)) / 1e5) / 10 : 0;
  const foer = footArea(m) + udhuse, efter = foer + annexA;
  const skel = skelDistances(m)[0];
  const work = an || m, t = takeoff(work, estimate(work), m.prices || {}), g = buildGuide(t, opts.work || m.annexWork || {});
  let hl = null; try { hl = heatLoss(m); } catch {}
  return {
    adresse: d?.adresse?.adresse || m.site?.adresse || "", kommune: d?.adresse?.kommune || "", matrikel: d?.matrikel?.matrikelnr || "", ejerlav: d?.matrikel?.ejerlav || "",
    grund, bebygget_foer: Math.round(foer * 10) / 10, bebygget_efter: Math.round(efter * 10) / 10, tilbygning: m.annex ? Math.round((m.annex.width * m.annex.depth) / 1e5) / 10 : 0,
    pct_foer: grund ? Math.round((foer / grund) * 1000) / 10 : null, pct_efter: grund ? Math.round((efter / grund) * 1000) / 10 : null,
    maks_pct: br.bebygpct ?? null, rest_m2: br.rest_m2 ?? null, skel_m: skel ? Math.round(skel.d / 100) / 10 : null,
    // højden måles fra terræn (15 cm under gulv) til tagets overside – samme kip som facaderne
    hoejde_m: Math.round((Math.max(...["south", "east", "north", "west"].map((sd) => facade(stacked(main), sd).top)) + 150) / 100) / 10,
    takeoff: t, guide: g, heat: hl, rum: (() => { try { return detectRooms(m); } catch { return []; } })(),
  };
}

/** BR18-tjek for en ansøgning: hvad er opfyldt, og hvad skal du være opmærksom på. Ren funktion. */
export function br18Checks(f) {
  const out = [];
  if (f.maks_pct != null && f.pct_efter != null) out.push({ ok: f.pct_efter <= f.maks_pct, tekst: `Bebyggelsesprocent ${dk(f.pct_efter)} % (maks. ${f.maks_pct} %)` });
  if (f.skel_m != null) out.push({ ok: f.skel_m >= 2.5, tekst: `Afstand til skel ${dk(f.skel_m)} m${f.skel_m < 2.5 ? " – under 2,5 m: højdegrænseplan og facadelængde skal tjekkes (BR18 §§ 177–179)" : ""}` });
  out.push({ ok: f.hoejde_m <= 8.5, tekst: `Bygningshøjde ca. ${dk(f.hoejde_m)} m (parcelhus maks. 8,5 m, BR18 § 175)` });
  if (f.heat) out.push({ ok: true, tekst: `Varmetab gennem klimaskærmen ca. ${f.heat.kwh.toLocaleString("da-DK")} kWh/år – energiramme dokumenteres med Be18` });
  out.push({ ok: null, tekst: "Statik: gennembrydning af bærende væg og nye spær/bjælker skal dokumenteres af ingeniør (BR18 kap. 18)" });
  out.push({ ok: null, tekst: "Brand: tilbygning over 50 m² eller tæt på skel kræver brandteknisk dokumentation (BR18 kap. 5)" });
  return out;
}

export function applicationText(f, m, d) {
  const an = m.annex, br = br18Checks(f);
  return [
    `BYGGEANSØGNING – ${f.adresse}`, "",
    `Ejendom: ${f.adresse}${f.matrikel ? `, matr.nr. ${f.matrikel}${f.ejerlav ? ` ${f.ejerlav}` : ""}` : ""}${f.kommune ? `, ${f.kommune} Kommune` : ""}`,
    `Byggeriets art: ${an ? `Tilbygning til enfamiliehus (${dk(an.width / 1000)} × ${dk(an.depth / 1000)} m, ${dk(f.tilbygning)} m²)` : "Ændring af enfamiliehus"}`,
    `Anvendelse: Helårsbolig`,
    `Bebygget areal: før ${dk(f.bebygget_foer)} m², efter ${dk(f.bebygget_efter)} m²`,
    f.grund ? `Grundareal: ${dk(f.grund, 0)} m² – bebyggelsesprocent før ${dk(f.pct_foer)} %, efter ${dk(f.pct_efter)} %${f.maks_pct != null ? ` (maks. ${f.maks_pct} %)` : ""}` : "Grundareal: (indsæt fra BBR)",
    `Højde: ca. ${dk(f.hoejde_m)} m over terræn · Tag: ${{ gable: "saddeltag", hip: "valmtag", mono: "ensidigt tag", flat: "fladt tag" }[(an?.roof || m.roof)?.type] || "–"}`,
    f.skel_m != null ? `Mindste afstand til skel: ${dk(f.skel_m)} m` : "Afstand til skel: (mål på situationsplanen)",
    `Konstruktion: ${buildSummary(m.build, m).filter((x) => x.part !== "int").map((x) => `${PARTS[x.part]}: ${x.navn}, ${x.isolering} mm isolering${x.U ? `, U=${dk(x.U, 2)}` : ""}`).join(" · ")}`,
    "",
    "Vurdering efter BR18:", ...br.map((c) => `  ${c.ok === true ? "✓" : c.ok === false ? "✕" : "•"} ${c.tekst}`),
    "",
    "Bilag (ligger i mappen):",
    "  01 Situationsplan 1:200", "  02 Plantegning 1:100", "  03 Snit A-A og B-B", "  04 Facader", "  05 Beregning af bebyggelsesprocent (denne tekst)",
    "  + Energiramme (Be18) og evt. statik udarbejdes af rådgiver",
    "",
    "Sådan søger du: Log ind på bygogmiljoe.dk med MitID → Start nyt projekt → vælg adressen → upload filerne fra mappen “tegninger”.",
    d?.plan?.lokalplan ? `Lokalplan ${d.plan.lokalplan.nr || ""} ${d.plan.lokalplan.navn || ""} gælder – tjek bestemmelserne om materialer og placering.` : "",
  ].filter((x) => x !== null).join("\n");
}

const CSS = `@page{size:A4;margin:14mm}*{box-sizing:border-box}body{font:11pt/1.5 Inter,system-ui,-apple-system,Segoe UI,Arial,sans-serif;color:#18212b;margin:0;background:#eef2f6}
main{max-width:210mm;margin:0 auto;background:#fff}section{padding:14mm 16mm;page-break-after:always}section:last-child{page-break-after:auto}
.cover{background:linear-gradient(135deg,#071c2b,#0e3a52 60%,#11506d);color:#e8f6ff;min-height:260mm;display:flex;flex-direction:column;justify-content:space-between}
.cover h1{font-size:30pt;line-height:1.1;margin:0 0 6mm}.tag{display:inline-block;padding:2mm 4mm;border:1px solid #6fd6ff;border-radius:99px;color:#9fe6ff;font-size:9pt;letter-spacing:.08em;text-transform:uppercase}
.cover .plan{background:#fff;border-radius:4mm;padding:4mm;margin:8mm 0}.cover .plan svg{width:100%;height:auto;max-height:120mm}
.kpis{display:grid;grid-template-columns:repeat(4,1fr);gap:3mm}.kpi{background:rgba(255,255,255,.08);border:1px solid rgba(160,230,255,.3);border-radius:3mm;padding:3mm}
.kpi span{display:block;font-size:8pt;opacity:.75;text-transform:uppercase;letter-spacing:.06em}.kpi b{font-size:14pt}
h2{font-size:17pt;margin:0 0 5mm;color:#0e3a52}h3{font-size:12pt;margin:6mm 0 2mm;color:#0e3a52}
table{width:100%;border-collapse:collapse;font-size:9.5pt}th,td{text-align:left;padding:1.6mm 2mm;border-bottom:1px solid #e1e7ee;vertical-align:top}th{color:#5b6b7b;font-weight:600}td.n,th.n{text-align:right;font-variant-numeric:tabular-nums}
tfoot td{font-weight:700;border-top:2px solid #0e3a52}.flag{padding:2mm 3mm;border-radius:2mm;margin:1.5mm 0;font-size:10pt}.adv{background:#fdecea}.mul{background:#e8f7ee}.inf{background:#eaf4fb}
.chk li{list-style:none;margin:1mm 0}.ok{color:#1d7a3e}.bad{color:#b3261e}.sheet{border:1px solid #e1e7ee;border-radius:2mm;padding:2mm;margin:3mm 0;break-inside:avoid}.sheet svg{width:100%;height:auto;max-height:240mm;display:block}
.muted{color:#5b6b7b;font-size:9pt}.cols{display:grid;grid-template-columns:1fr 1fr;gap:6mm}@media screen{body{padding:10px}section{margin-bottom:10px;border-radius:8px}}`;

/** Rapporten som én selvstændig HTML-side (åbn og print til PDF). */
export function reportHTML({ d, m, f, purpose = "projekt", company = {}, kunde = "", date = new Date() }) {
  const P = PURPOSES[purpose] || PURPOSES.projekt, flags = d?.vurdering || [], b = d?.bygninger?.[0];
  const sheets = [
    ["Situationsplan 1:200", m.site?.grundPts?.length ? sitePlanSVG(m, { project: company.navn || "Jarvis" }) : ""],
    ["Plantegning 1:100", sheetSVG(m, { title: "Plantegning", project: company.navn || "Jarvis-projekt", sections: sections(m) })],
    ...sections(m).map((s, i) => [i ? "Snit B-B" : "Snit A-A", (() => { try { return detailSectionSVG(m, { title: i ? "Snit B-B" : "Snit A-A", axis: s.axis, frac: s.frac }); } catch { return ""; } })()]),
    ...["south", "east", "north", "west"].map((s) => [{ south: "Facade mod syd", east: "Facade mod øst", north: "Facade mod nord", west: "Facade mod vest" }[s], (() => { try { return facadeProSVG(m, s); } catch { return ""; } })()]),
  ].filter(([, s]) => s);
  const t = f.takeoff, g = f.guide, checks = br18Checks(f);
  const cover = `<section class="cover"><div><span class="tag">${esc(P.navn)}</span><h1>${esc(f.adresse || "Byggeprojekt")}</h1>
      <div class="muted" style="color:#bfe3f5">${esc([f.kommune && f.kommune + " Kommune", f.matrikel && "matr. " + f.matrikel, date.toLocaleDateString("da-DK", { day: "numeric", month: "long", year: "numeric" })].filter(Boolean).join(" · "))}${kunde ? ` · Til: ${esc(kunde)}` : ""}</div></div>
    <div class="plan">${sheets.find(([n]) => n.startsWith("Plan"))?.[1] || ""}</div>
    <div class="kpis"><div class="kpi"><span>Bebygget</span><b>${dk(f.bebygget_efter)} m²</b></div><div class="kpi"><span>${m.annex ? "Tilbygning" : "Grund"}</span><b>${m.annex ? dk(f.tilbygning) + " m²" : f.grund ? dk(f.grund, 0) + " m²" : "–"}</b></div>
      <div class="kpi"><span>Pris inkl. moms</span><b>${kr(g.inklMoms)}</b></div><div class="kpi"><span>Byggetid</span><b>${g.dage} dage</b></div></div>
    <div class="muted" style="color:#9fc7da">Udarbejdet med Jarvis${company.navn ? ` for ${esc(company.navn)}` : ""}. Tal er vejledende og skal kontrolleres af fagfolk før byggeri.</div></section>`;
  const ejendom = `<section><h2>Ejendommen</h2>${flags.length ? flags.map((x) => `<div class="flag ${x.type === "advarsel" ? "adv" : x.type === "mulighed" ? "mul" : "inf"}">${esc(x.tekst)}</div>`).join("") : ""}
    <div class="cols"><table><tbody>
      <tr><th>Adresse</th><td>${esc(f.adresse)}</td></tr><tr><th>Matrikel</th><td>${esc([f.matrikel, f.ejerlav].filter(Boolean).join(", ") || "–")}</td></tr>
      <tr><th>Grundareal</th><td>${f.grund ? dk(f.grund, 0) + " m²" : "–"}</td></tr><tr><th>Lokalplan</th><td>${esc(d?.plan?.lokalplan ? `${d.plan.lokalplan.nr || ""} ${d.plan.lokalplan.navn || ""}` : "Ingen fundet")}</td></tr>
      <tr><th>Bebyggelsesprocent</th><td>${f.pct_foer != null ? `${dk(f.pct_foer)} % nu → ${dk(f.pct_efter)} %` : "–"}${f.maks_pct != null ? ` (maks. ${f.maks_pct} %)` : ""}</td></tr>
    </tbody></table><table><tbody>
      <tr><th>Bygning</th><td>${esc(b?.anvendelse || "Enfamiliehus")}</td></tr><tr><th>Opført</th><td>${b?.opfoert || m.meta?.opfoert || "–"}</td></tr>
      <tr><th>Tag / væg</th><td>${esc([b?.tag, b?.ydervaeg].filter(Boolean).join(" / ") || "–")}</td></tr><tr><th>Jord</th><td>${esc(d?.geo?.jordart || "–")}</td></tr>
      <tr><th>Støj / forurening</th><td>${d?.geo ? `${d.geo.stoej_db ? d.geo.stoej_db + " dB" : "under 55 dB"} · ${d.geo.forurening?.length ? "kortlagt" : "ikke kortlagt"}` : "–"}</td></tr>
    </tbody></table></div>
    ${f.rum.length ? `<h3>Rum</h3><table><thead><tr><th>Rum</th><th class="n">Areal</th></tr></thead><tbody>${f.rum.map((r) => `<tr><td>${esc(r.name)}</td><td class="n">${dk(r.area)} m²</td></tr>`).join("")}</tbody></table>` : ""}
    ${f.heat ? `<h3>Konstruktion og energi</h3><table><tbody>${buildSummary(m.build, m).filter((x) => x.part !== "int").map((x) => `<tr><td>${PARTS[x.part]}</td><td>${esc(x.navn)} · ${x.isolering} mm isolering</td><td class="n">${x.U ? "U " + dk(x.U, 2) : ""}</td></tr>`).join("")}
      <tr><td>Varmetab (transmission)</td><td></td><td class="n">${f.heat.kwh.toLocaleString("da-DK")} kWh/år</td></tr></tbody></table>` : ""}</section>`;
  const tegn = `<section><h2>Tegninger</h2>${sheets.map(([n, s]) => `<div class="sheet"><h3 style="margin:0 0 2mm">${esc(n)}</h3>${s}</div>`).join("")}</section>`;
  const oko = `<section><h2>${purpose === "tilbud" ? "Tilbud" : "Økonomi"} – ${m.annex ? "tilbygningen" : "projektet"}</h2>
    ${purpose === "tilbud" ? `<p>${esc(company.navn || "Vi")} tilbyder hermed at udføre ${m.annex ? `tilbygning på ${dk(f.tilbygning)} m²` : "arbejdet"} på ${esc(f.adresse)} som beskrevet nedenfor og på tegningerne.</p>` : ""}
    <table><thead><tr><th>Post</th><th class="n">Mængde</th><th class="n">Pris</th><th class="n">Beløb</th></tr></thead><tbody>
      ${t.rows.map((r) => `<tr><td>${esc(r.post)}</td><td class="n">${dk(r.mængde)} ${esc(r.enhed)}</td><td class="n">${kr(r.pris)}</td><td class="n">${kr(r.beløb)}</td></tr>`).join("")}
      <tr><td>Arbejdsløn (${g.timer} timer à ${kr(g.timepris)})</td><td></td><td></td><td class="n">${kr(g.arbejde)}</td></tr></tbody>
    <tfoot><tr><td colspan="3">I alt ekskl. moms</td><td class="n">${kr(g.total)}</td></tr><tr><td colspan="3">I alt inkl. moms</td><td class="n">${kr(g.inklMoms)}</td></tr></tfoot></table>
    <h3>Tidsplan</h3><table><thead><tr><th>Fase</th><th class="n">Timer</th><th class="n">Dage</th></tr></thead><tbody>${g.phases.map((p, i) => `<tr><td>${i + 1}. ${esc(p.navn)}</td><td class="n">${p.timer}</td><td class="n">${p.dage}</td></tr>`).join("")}</tbody></table>
    ${purpose === "tilbud" ? `<h3>Forbehold</h3><ul><li>Prisen er baseret på tegningerne og forudsætter normale funderingsforhold.</li><li>El, VVS, statiker og myndighedsgebyrer er ikke inkluderet, medmindre det står ovenfor.</li><li>Tilbuddet gælder i 30 dage. Betaling efter aftalt rateplan: 30 % ved opstart, 40 % ved lukket råhus, 30 % ved aflevering.</li><li>Arbejdet udføres efter AB Forbruger.</li></ul>` : `<p class="muted">Uden el/VVS-materialer, rådgivning og uforudsete udgifter (læg 10–15 % til). Få altid 2–3 tilbud.</p>`}</section>`;
  const tjek = `<section><h2>${purpose === "ansoegning" ? "Ansøgning og BR18" : "Tjekliste"}</h2><ul class="chk">${checks.map((c) => `<li class="${c.ok === true ? "ok" : c.ok === false ? "bad" : ""}">${c.ok === true ? "✓" : c.ok === false ? "✕" : "•"} ${esc(c.tekst)}</li>`).join("")}</ul>
    <h3>Næste skridt</h3><ol>${g.phases.slice(0, 3).flatMap((p) => p.tjek.slice(0, 2)).map((x) => `<li>${esc(x)}</li>`).join("")}</ol>
    ${(d?.dokumenter || []).length ? `<h3>Dokumenter og registre</h3><table><tbody>${d.dokumenter.map((x) => `<tr><td>${esc(x.titel)}</td><td class="muted">${esc(x.url)}</td></tr>`).join("")}</tbody></table>` : ""}
    <p class="muted">Kilder: ${esc((d?.kilder || ["Jarvis"]).join(", "))}.</p></section>`;
  return `<!doctype html><html lang="da"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(P.kort)} – ${esc(f.adresse)}</title><style>${CSS}</style></head><body><main>${cover}${ejendom}${tegn}${oko}${tjek}</main></body></html>`;
}

/** Alle filer i mappen. extras: [{ name, data }] fx originale tegninger fra arkivet. */
export function caseFiles({ d = null, m, purpose = "projekt", company = {}, kunde = "", extras = [], date = new Date() }) {
  if (!m?.walls?.length) throw new Error("Der er ingen tegning endnu – byg huset først");
  const f = caseFacts(d, m), P = PURPOSES[purpose] || PURPOSES.projekt, base = `${slug(f.adresse)}-${slug(P.kort)}`;
  const files = [
    { name: `${base}/00 ${P.kort} – rapport.html`, data: reportHTML({ d, m, f, purpose, company, kunde, date }) },
    { name: `${base}/LÆS MIG.txt`, data: `${P.navn} – ${f.adresse}\n\nÅbn "00 ${P.kort} – rapport.html" i en browser og vælg Print → Gem som PDF.\n\nMapper:\n  tegninger/  situationsplan, plan, snit og facader (SVG – åbner i browser, Illustrator, Inkscape)\n  cad/        DXF til AutoCAD og IFC til Revit/ArchiCAD\n  lister/     materialer og priser (CSV – åbner i Excel/Numbers)\n  data/       ejendomsdata og projektfil (kan åbnes igen i Jarvis → Tegning → Eksport → Åbn projekt)\n${extras.length ? "  arkiv/      originale tegninger fra kommunens byggesagsarkiv\n" : ""}\nLavet med Jarvis ${date.toLocaleDateString("da-DK")}. Tal er vejledende.` },
    { name: `${base}/tegninger/02 Plantegning 1-100.svg`, data: sheetSVG(m, { title: "Plantegning", project: company.navn || "Jarvis-projekt", sections: sections(m) }) },
    ...sections(m).map((s, i) => { try { return { name: `${base}/tegninger/03 Snit ${i ? "B-B" : "A-A"}.svg`, data: detailSectionSVG(m, { title: i ? "Snit B-B" : "Snit A-A", axis: s.axis, frac: s.frac }) }; } catch { return null; } }),
    ...["south", "east", "north", "west"].map((s, i) => { try { return { name: `${base}/tegninger/04 Facade ${i + 1} ${{ south: "syd", east: "oest", north: "nord", west: "vest" }[s]}.svg`, data: facadeProSVG(m, s) }; } catch { return null; } }),
    { name: `${base}/cad/plan.dxf`, data: toDXF(m) },
    { name: `${base}/cad/model.ifc`, data: (() => { try { return toBIM(m, { name: f.adresse || "Jarvis" }); } catch { return ""; } })() },
    ...sections(m).map((s, i) => { try { return { name: `${base}/cad/snit-${i ? "B" : "A"}.dxf`, data: sectionDXF(m, s.axis) }; } catch { return null; } }),
    { name: `${base}/cad/facade-syd.dxf`, data: (() => { try { return facadeDXF(m, "south"); } catch { return ""; } })() },
    { name: `${base}/lister/materialer-og-priser.csv`, data: csv([["Post", "Mængde", "Enhed", "Pris pr. enhed", "Beløb"], ...f.takeoff.rows.map((r) => [r.post, String(r.mængde).replace(".", ","), r.enhed, r.pris, r.beløb]), ["Arbejdsløn", f.guide.timer, "timer", f.guide.timepris, f.guide.arbejde], ["I alt ekskl. moms", "", "", "", f.guide.total], ["I alt inkl. moms", "", "", "", f.guide.inklMoms]]) },
    { name: `${base}/lister/tidsplan.csv`, data: csv([["Fase", "Timer", "Dage", "Materialer", "Tjekliste"], ...f.guide.phases.map((p) => [p.navn, p.timer, p.dage, p.materialepris, p.tjek.join(" | ")])]) },
    { name: `${base}/data/projekt.jarvis.json`, data: JSON.stringify({ app: "Jarvis", version: 1, gemt: date.toISOString(), model: m }, null, 1) },
    ...(d ? [{ name: `${base}/data/ejendomsdata.json`, data: JSON.stringify(d, null, 1) }] : []),
    ...extras.map((x) => ({ name: `${base}/arkiv/${x.name}`, data: x.data })),
  ].filter((x) => x && x.data !== "");
  if (m.site?.kloak) try { files.push({ name: `${base}/tegninger/05 Kloakplan 1-100${m.site.kloak.forslag ? " (forslag)" : ""}.svg`, data: kloakPlanSVG(m, { project: f.adresse }) }); } catch {}
  for (const d2 of [1, 2]) try { const s0 = sections(m)[0]; files.push({ name: `${base}/tegninger/06 Detalje ${d2} ${d2 === 1 ? "fundament" : "tagfod"} 1-20.svg`, data: detailSectionSVG(m, { title: "Snit A-A", axis: s0.axis, frac: s0.frac, detail: d2 }) }); } catch {}
  if (m.site?.grundPts?.length) files.splice(2, 0, { name: `${base}/tegninger/01 Situationsplan 1-200.svg`, data: sitePlanSVG(m, { project: company.navn || "Jarvis" }) });
  if (purpose === "ansoegning") files.splice(1, 0, { name: `${base}/05 Ansøgningstekst til Byg og Miljø.txt`, data: applicationText(f, m, d) });
  return { files, base, facts: f };
}

export function buildZip(args) { const { files, base, facts } = caseFiles(args); return { zip: makeZip(files, args.date), name: `${base}.zip`, count: files.length, facts }; }

export function downloadZip(args) {
  const { zip, name, count, facts } = buildZip(args);
  const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([zip], { type: "application/zip" })); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  return { name, count, facts };
}
