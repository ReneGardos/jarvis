// Byggesag fra en adresse – i Ejendomsmappen, i Tegning og direkte i chatten:
// arkivtegninger (plan + kloak) → huset som det er → ændringer → sagsmappe (projekt, ansøgning eller tilbud) som ZIP.
import { esc, generate, aiReady, save, state, toast } from "./core.js";
import { api } from "./account.js";
import { traceFromAerial } from "./aerial.js";
import { planVariants, pickBestPlan } from "./plan-variants.js";
import { measureAll, autoHouseSmart, checkOf } from "./house-auto.js";
import { measureDossier } from "./aerial-measure.js";
import { houseFromDossier, addExtension, roomChoice } from "./ejendom.js";
import { thumbSVG } from "./cad-projects.js";
import { PURPOSES, downloadZip, caseFacts, reportHTML } from "./case-folder.js";
import { fileToPages, classifyPage, readPlan, readSewer, mergePlan, sewerLengths, SEWER_STYLE, WELL_NAME } from "./drawing-import.js";

const goto = (t) => dispatchEvent(new CustomEvent("jarvis:go", { detail: t }));
const dk = (n, d = 1) => (n == null || !isFinite(n) ? "–" : (Math.round(n * 10 ** d) / 10 ** d).toLocaleString("da-DK"));
const kr = (n) => (n == null ? "–" : Math.round(n).toLocaleString("da-DK") + " kr");

// Originalerne fra arkivet holdes i hukommelsen (kan være flere MB) og kommer med i sagsmappen
const ARCHIVE = { addr: "", files: [], pages: [] };

// ---------------- model for adressen ----------------
const sameAddr = (a, b) => String(a || "").toLowerCase().split(",")[0].trim() === String(b || "").toLowerCase().split(",")[0].trim();
export function modelFor(d, { create = true } = {}) {
  const cur = state.settings.cadModel, adr = d?.adresse?.adresse;
  if (cur?.walls?.length && adr && sameAddr(cur.site?.adresse, adr)) return cur;
  if (!create) return null;
  const { model } = houseFromDossier(d);
  state.settings.cadModel = model; state.settings.cadProjectId = null; save("settings");
  return model;
}
function setModel(m) { state.settings.cadModel = m; save("settings"); dispatchEvent(new CustomEvent("jarvis:model", { detail: m })); }

// ---------------- Automatisk: skycomputeren henter tegningerne, AI'en læser dem, huset bygges ----------------
const b64bytes = (url) => { const b = atob(url.split(",")[1] || ""); const u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; };

/**
 * Hele kæden uden klik: find arkivet → søg adressen → hent plan/kloak-PDF'er (skycomputer) → sider som billeder →
 * AI genkender plantegning og kloaktegning → huset tegnes efter planen og kloakken lægges ind.
 * onProgress({ fase, tekst, trin, live }) kaldes undervejs. Returnerer { pages, plan, kloak, tekst }.
 */
export async function autoArchive(d, api, { onProgress = () => {} } = {}) {
  const adr = d?.adresse?.adresse; if (!adr) throw new Error("Mangler adressen");
  const url = d?.arkiv?.[0]?.url || "";
  onProgress({ fase: "start", tekst: "Starter Jarvis' skycomputer …" });
  let res;
  try { res = await api("/api/cloudpc/arkiv", { method: "POST", body: { adresse: adr, kommune: d?.adresse?.kommune || "", url } }); }
  catch (e) {
    if (/409|E2B/i.test(e.message)) throw new Error("Skycomputeren mangler en E2B-nøgle – læg den ind under Konto → Nøgler (gratis start).");
    if (/403/.test(e.message)) throw new Error("Kun ejeren kan bruge skycomputeren til at hente arkivtegninger.");
    throw e;
  }
  for (let round = 0; round < 6 && res && (res.status === "arbejder" || res.status === "pause"); round++) {
    onProgress({ fase: "soeger", tekst: res.trin?.at(-1)?.beskrivelse ? `Arkivet: ${res.trin.at(-1).beskrivelse}` : "Søger i arkivet …", trin: res.trin, live: res.view_url || res.live_url });
    res = await api("/api/cloudpc/arkiv", { method: "POST", body: { fortsaet: true } });
  }
  if (res?.status === "godkend" || res?.status === "spoergsmaal") throw Object.assign(new Error(res.tekst || "Arkivet kræver din hjælp"), { live: res.view_url || res.live_url });
  const sider = res?.sider || [];
  if (!sider.length) throw new Error(res?.tekst ? `Fandt ingen tegninger: ${res.tekst}` : "Fandt ingen tegninger i arkivet for adressen");
  // Gem siderne (til visning og sagsmappen)
  ARCHIVE.addr = adr; ARCHIVE.pages = []; ARCHIVE.files = [];
  for (const p of sider) {
    ARCHIVE.pages.push({ page: p.side, of: p.af, url: p.url, w: p.w, h: p.h, file: p.fil, type: "…" });
    ARCHIVE.files.push({ name: `${p.fil.replace(/\.[^.]+$/, "")}-s${p.side}.jpg`, data: b64bytes(p.url) });
  }
  onProgress({ fase: "laeser", tekst: `Hentede ${sider.length} sider – Jarvis ser hvad de viser …` });
  if (!aiReady()) return { pages: ARCHIVE.pages, tekst: "Tegningerne er hentet. AI'en er ikke klar, så vælg selv plantegning og kloaktegning." };
  for (const p of ARCHIVE.pages) { const c = await classifyPage(generate, p.url); p.type = TYPE_LABEL[c.type] ? c.type : "andet"; p.aar = c.aar || null; }
  let m = modelFor(d), plan = null, kloak = null;
  const planP = ARCHIVE.pages.filter((p) => p.type === "plantegning").sort((a, b) => (b.aar || 0) - (a.aar || 0))[0];
  const kloakP = ARCHIVE.pages.filter((p) => p.type === "kloaktegning").sort((a, b) => (b.aar || 0) - (a.aar || 0))[0];
  if (planP) { onProgress({ fase: "plan", tekst: "Tegner huset efter plantegningen …" }); try { plan = (await readPlan(generate, planP.url, d?.bygninger?.[0]?.bolig_m2 ? `BBR siger ${d.bygninger[0].bolig_m2} m² bolig.` : "")).model; m = mergePlan(m, plan); } catch (e) { plan = { fejl: e.message }; } }
  if (kloakP) { onProgress({ fase: "kloak", tekst: "Lægger kloakken ind …" }); try { kloak = await readSewer(generate, kloakP, m); m = { ...m, site: { ...(m.site || {}), kloak } }; } catch (e) { kloak = { fejl: e.message }; } }
  setModel(m);
  const ok = [planP && !plan?.fejl && "huset er tegnet efter plantegningen", kloakP && !kloak?.fejl && "kloakken er lagt ind"].filter(Boolean);
  return { pages: ARCHIVE.pages, plan, kloak, tekst: ok.length ? `✓ ${sider.length} sider hentet – ${ok.join(" og ")}.` : `Hentede ${sider.length} sider, men fandt ingen tydelig plan- eller kloaktegning – se siderne og vælg selv.` };
}

// ---------------- Plantegning fra salgsannoncer (Boligsiden – nuværende og tidligere salg) ----------------
/**
 * Hent billeder fra adressens salgsannoncer, find plantegningen (markeret i annoncen eller fundet af AI'en blandt billederne)
 * og aflæs den. Returnerer { plan, url, kilde } eller kaster en forklarende fejl.
 */
export async function plansFromListings(d, apiFn, { onProgress = () => {} } = {}) {
  const adr = d?.adresse?.adresse; if (!adr) throw new Error("Mangler adressen");
  onProgress("Leder efter salgsopstilling og plantegning …");
  const r = await apiFn(`/api/property/plantegninger?adresse=${encodeURIComponent(adr)}`);
  // Salgsopstillingens tal og dokumenter gemmes altid – de bruges til krydstjek mod BBR, kort og luftfoto
  if (r.fakta && Object.keys(r.fakta).length) d.salgFakta = r.fakta;
  if (r.dokumenter?.length) d.salgDok = r.dokumenter; if (r.kilder?.length) d.salgKilder = r.kilder;
  if (!aiReady()) throw new Error("AI'en er ikke klar til at aflæse plantegningen – vælg Server under Indstillinger");
  let urls = r.plantegninger || [];
  if (!urls.length && (r.andre || []).length) {
    onProgress(`Gennemgår ${Math.min(8, r.andre.length)} annoncebilleder for en plantegning …`);
    const found = [];
    for (let i = 0; i < Math.min(8, r.andre.length) && !found.length; i += 4) {
      const batch = r.andre.slice(i, i + 4), types = await Promise.all(batch.map((u) => classifyPage(generate, u)));
      types.forEach((t, k) => { if (t.type === "plantegning") found.push(batch[k]); });
    }
    urls = found;
  }
  if (!urls.length) throw new Error(r.note || "Ingen plantegning i salgsannoncerne");
  const b = d.bygninger?.[0], hint = b?.bolig_m2 ? `BBR siger ${b.bolig_m2} m² bolig.` : "";
  let lastErr = "";
  for (const u of urls.slice(0, 3)) {
    onProgress("Aflæser plantegningen fra annoncen …");
    try { const p = await readPlan(generate, u, hint); return { plan: p.model, url: u, kilde: r.kilder?.[0] || "Boligsiden" }; }
    catch (e) { lastErr = e.message; }
  }
  throw new Error(`Plantegningen kunne ikke aflæses (${lastErr})`);
}

// ---------------- Arkivtegninger ----------------
export function archiveCardHTML(d) {
  const links = d?.arkiv?.length ? d.arkiv : (d?.dokumenter || []).filter((x) => x.type === "tegninger" && /byggesag/i.test(x.titel)).map((x) => ({ titel: x.titel, url: x.url, system: "Søg" }));
  const kl = state.settings.cadModel?.site?.kloak && sameAddr(state.settings.cadModel.site.adresse, d?.adresse?.adresse) ? state.settings.cadModel.site.kloak : null;
  return `<section class="card cs-arch"><div class="cs-h"><span class="cs-ic">📐</span><div><h4>Tegninger og kloak fra byggesagsarkivet</h4><p class="muted">Kommunens arkiv har de godkendte plan- og kloaktegninger. Jarvis kan hente og læse dem selv – så tegnes huset som det er, og kloakken lægges på grunden.</p></div></div>
    <div class="cs-auto"><div class="row" style="gap:6px;flex-wrap:wrap"><button class="btn" type="button" data-cs="auto">🤖 Hent og læs tegningerne automatisk</button><button class="btn sub" type="button" data-cs="salg">🏷 Plantegning fra salgsannonce</button></div><small class="muted">Jarvis' skycomputer søger adressen i arkivet, henter plan- og kloaktegninger og bygger huset efter dem.</small></div>
    <details class="cs-manual"><summary>Eller hent dem selv</summary>
    <div class="cs-steps"><div class="cs-step"><b>1</b><span>Åbn arkivet${links.length ? "" : " (søg på kommunen)"}</span>
        <div class="cs-links">${links.length ? links.map((l) => `<a class="btn sub sm" href="${esc(l.url)}" target="_blank" rel="noopener">${esc(l.system === "Kommunen" ? "Kommunens arkiv" : l.system)} ↗</a>`).join("") : `<a class="btn sub sm" href="https://www.google.com/search?q=${encodeURIComponent((d?.adresse?.kommune || "") + " kommune byggesagsarkiv")}" target="_blank" rel="noopener">Find arkivet ↗</a>`}
        <button class="btn ghost sm" type="button" data-cs="copy">Kopiér adressen</button></div></div>
      <div class="cs-step"><b>2</b><span>Hent plan- og kloaktegningen som PDF (eller tag et foto)</span></div>
      <div class="cs-step"><b>3</b><span>Læg dem herind</span></div></div>
    <label class="cs-drop"><input type="file" accept="application/pdf,image/*" multiple hidden data-cs="files"><span class="cs-drop-ic">⇪</span><span><b>Vælg eller træk tegninger herind</b><small>PDF eller billeder · Jarvis finder selv plantegningen og kloaktegningen</small></span></label>
    </details>
    <div class="cs-live" data-cs="live" hidden></div>
    <div class="cs-pages" data-cs="pages">${pagesHTML()}</div>
    ${kl ? `<div class="cs-kloak">${kloakSummary(kl)}</div>` : ""}
    <div class="cs-msg muted" data-cs="msg" aria-live="polite"></div></section>`;
}
const TYPE_LABEL = { plantegning: "Plantegning", kloaktegning: "Kloaktegning", situationsplan: "Situationsplan", snit: "Snit", facade: "Facade", tekst: "Tekst", andet: "Andet", "…": "Læser…" };
function pagesHTML() {
  if (!ARCHIVE.pages.length) return "";
  return ARCHIVE.pages.map((p, i) => `<figure class="cs-page" data-i="${i}"><img src="${p.url}" alt="Side ${p.page} af ${esc(p.file)}"><figcaption>
      <select data-cs="type" aria-label="Hvad viser siden">${Object.entries(TYPE_LABEL).filter(([k]) => k !== "…" || p.type === "…").map(([k, l]) => `<option value="${k}"${p.type === k ? " selected" : ""}>${l}</option>`).join("")}</select>
      ${p.type === "plantegning" ? `<button class="btn sm" type="button" data-cs="plan">Tegn huset efter den</button>` : p.type === "kloaktegning" ? `<button class="btn sm" type="button" data-cs="sewer">Læg kloakken ind</button>` : ""}
      <small class="muted">${esc(p.file)} · s. ${p.page}${p.aar ? ` · ${p.aar}` : ""}</small></figcaption></figure>`).join("");
}
function kloakSummary(kl) {
  const L = sewerLengths(kl);
  return `<b>${kl.forslag ? "Kloakforslag (separatsystem)" : "Kloak fra kommunens tegning ✓"}</b> ${Object.entries(L).map(([t, v]) => `<span class="cs-pipe" style="--c:${SEWER_STYLE[t]?.c}">${SEWER_STYLE[t]?.navn || t} ${dk(v)} m</span>`).join("")}${(kl.broende || []).length ? ` · ${kl.broende.length} brønde (${[...new Set(kl.broende.map((b) => WELL_NAME[b.type] || b.type))].join(", ")})` : ""}<small class="muted">Vises på situationsplanen, i planen og under huset i hologrammet.</small>`;
}

export function wireArchive(root, d, { onModel } = {}) {
  const box = root.querySelector(".cs-arch"); if (!box) return;
  if (!sameAddr(ARCHIVE.addr, d?.adresse?.adresse)) { ARCHIVE.addr = d?.adresse?.adresse || ""; ARCHIVE.files = []; ARCHIVE.pages = []; }
  const msg = (t) => { const m = box.querySelector('[data-cs="msg"]'); if (m) m.textContent = t; };
  const repaint = () => { box.querySelector('[data-cs="pages"]').innerHTML = pagesHTML(); };
  const salgBtn = box.querySelector('[data-cs="salg"]');
  if (salgBtn) salgBtn.onclick = async () => {
    salgBtn.disabled = true; const t0 = salgBtn.textContent; salgBtn.textContent = "🏷 Leder …";
    try {
      const lp = await plansFromListings(d, api, { onProgress: msg });
      setModel(mergePlan(modelFor(d), lp.plan));
      ARCHIVE.addr = d.adresse?.adresse; ARCHIVE.pages = [...(ARCHIVE.pages || []), { url: lp.url, w: 1440, h: 960, page: 1, of: 1, file: "Salgsannonce", type: "plantegning" }];
      repaint(); msg("✓ Huset er tegnet efter plantegningen fra salgsannoncen."); onModel?.(state.settings.cadModel);
    } catch (e) { msg("⚠️ " + e.message); }
    finally { salgBtn.disabled = false; salgBtn.textContent = t0; }
  };
  const autoBtn = box.querySelector('[data-cs="auto"]');
  autoBtn.onclick = async () => {
    autoBtn.disabled = true; autoBtn.textContent = "🤖 Arbejder …";
    const live = box.querySelector('[data-cs="live"]');
    try {
      const r = await autoArchive(d, api, { onProgress: (p) => { msg(p.tekst); if (p.live) { live.hidden = false; live.innerHTML = `<a href="${esc(p.live)}" target="_blank" rel="noopener">Se skycomputeren arbejde ↗</a>${(p.trin || []).slice(-3).map((t) => `<small>${esc(t.beskrivelse || "")}</small>`).join("")}`; } } });
      repaint(); msg(r.tekst); live.hidden = true;
      if (state.settings.cadModel?.site?.kloak) { box.querySelector(".cs-kloak")?.remove(); box.querySelector('[data-cs="msg"]').insertAdjacentHTML("beforebegin", `<div class="cs-kloak">${kloakSummary(state.settings.cadModel.site.kloak)}</div>`); }
      onModel?.(state.settings.cadModel);
    } catch (e) { msg("⚠️ " + e.message + (e.live ? " – åbn skycomputeren og hjælp den videre." : "")); if (e.live) { live.hidden = false; live.innerHTML = `<a href="${esc(e.live)}" target="_blank" rel="noopener">Åbn skycomputeren ↗</a>`; } }
    finally { autoBtn.disabled = false; autoBtn.textContent = "🤖 Hent og læs tegningerne automatisk"; }
  };
  box.querySelector('[data-cs="copy"]').onclick = async () => { try { await navigator.clipboard.writeText(d.adresse.adresse); toast("Adressen er kopieret – sæt den ind i arkivets søgefelt"); } catch { toast(d.adresse.adresse); } };
  const add = async (files) => {
    if (!files?.length) return;
    for (const f of files) {
      msg(`Læser ${f.name} …`);
      try {
        ARCHIVE.files.push({ name: f.name, data: new Uint8Array(await f.arrayBuffer()) });
        const pages = await fileToPages(f);
        for (const p of pages) ARCHIVE.pages.push({ ...p, file: f.name, type: "…" });
        repaint();
      } catch (e) { msg(`⚠️ ${f.name}: ${e.message}${/pdf/i.test(f.type) ? " – prøv et foto eller et skærmbillede af siden" : ""}`); }
    }
    if (!aiReady()) { ARCHIVE.pages.forEach((p) => { if (p.type === "…") p.type = "andet"; }); repaint(); return msg("Vælg selv hvad hver side viser (AI'en er ikke klar)."); }
    msg("Jarvis ser på siderne …");
    for (const p of ARCHIVE.pages.filter((x) => x.type === "…")) { const c = await classifyPage(generate, p.url); p.type = TYPE_LABEL[c.type] ? c.type : "andet"; p.aar = c.aar || null; repaint(); }
    const n = ARCHIVE.pages.filter((p) => p.type === "plantegning").length, k = ARCHIVE.pages.filter((p) => p.type === "kloaktegning").length;
    msg(n || k ? `Fundet: ${n} plantegning${n === 1 ? "" : "er"} og ${k} kloaktegning${k === 1 ? "" : "er"}. Tryk på knappen under siden.` : "Ingen plan- eller kloaktegning genkendt – vælg typen under siden.");
  };
  const input = box.querySelector('[data-cs="files"]'), drop = box.querySelector(".cs-drop");
  input.onchange = () => { add([...input.files]); input.value = ""; };
  drop.addEventListener("dragover", (e) => { e.preventDefault(); drop.classList.add("over"); });
  drop.addEventListener("dragleave", () => drop.classList.remove("over"));
  drop.addEventListener("drop", (e) => { e.preventDefault(); drop.classList.remove("over"); add([...(e.dataTransfer?.files || [])]); });
  box.addEventListener("change", (e) => { const s = e.target.closest('[data-cs="type"]'); if (!s) return; ARCHIVE.pages[+s.closest("[data-i]").dataset.i].type = s.value; repaint(); });
  box.addEventListener("click", async (e) => {
    const b = e.target.closest('[data-cs="plan"],[data-cs="sewer"]'); if (!b) return;
    if (!aiReady()) return toast("AI'en er ikke klar – vælg Server under Indstillinger");
    const p = ARCHIVE.pages[+b.closest("[data-i]").dataset.i]; b.disabled = true; const old = b.textContent; b.textContent = "Arbejder …";
    try {
      const base = modelFor(d);
      if (b.dataset.cs === "plan") {
        msg("Aflæser vægge, døre, vinduer og rum …");
        const { model: plan } = await readPlan(generate, p.url, d?.bygninger?.[0]?.bolig_m2 ? `BBR siger ${d.bygninger[0].bolig_m2} m² bolig.` : "");
        const m = mergePlan(base, plan); setModel(m); onModel?.(m);
        msg("✓ Huset er tegnet efter arkivtegningen og skaleret til det rigtige omrids. Ret til i Tegning eller med ord i chatten.");
      } else {
        msg("Aflæser ledninger og brønde …");
        const k = await readSewer(generate, p, base), m = { ...base, site: { ...(base.site || {}), kloak: k } }; setModel(m); onModel?.(m);
        box.querySelector(".cs-kloak")?.remove(); box.querySelector('[data-cs="msg"]').insertAdjacentHTML("beforebegin", `<div class="cs-kloak">${kloakSummary(k)}</div>`);
        msg("✓ Kloakken er lagt ind på grunden.");
      }
    } catch (err) { msg("⚠️ " + err.message); } finally { b.disabled = false; b.textContent = old; }
  });
}

// ---------------- Sagsmappe ----------------
export function caseFolderCardHTML(sel = state.settings.casePurpose || "projekt") {
  return `<section class="card cs-case"><div class="cs-h"><span class="cs-ic">🗂️</span><div><h4>Sagsmappe</h4><p class="muted">Alt om ejendommen og projektet samlet i én mappe – rapport, tegninger, CAD/BIM, mængder, pris og tidsplan.</p></div></div>
    <div class="cs-purp" role="radiogroup" aria-label="Hvad skal mappen bruges til?">${Object.entries(PURPOSES).map(([k, p]) => `<button type="button" role="radio" aria-checked="${k === sel}" data-purp="${k}"><b>${esc(p.navn)}</b><small>${esc(p.tekst)}</small></button>`).join("")}</div>
    <div class="cs-who" ${sel === "tilbud" ? "" : "hidden"}><label>Kunde<input data-cs="kunde" placeholder="Kundens navn" value="${esc(state.settings.caseKunde || "")}"></label><label>Firma<input data-cs="firma" placeholder="Dit firmanavn" value="${esc(state.settings.company?.navn || "")}"></label></div>
    <div class="cs-act"><button class="btn" type="button" data-cs="zip">⬇ Download mappe (ZIP)</button><button class="btn sub" type="button" data-cs="view">Se rapporten</button></div>
    <p class="muted cs-note" data-cs="note"></p></section>`;
}
export function wireCaseFolder(root, getCtx) {
  const box = root.querySelector(".cs-case"); if (!box) return;
  const note = (t) => (box.querySelector('[data-cs="note"]').textContent = t);
  box.querySelectorAll("[data-purp]").forEach((b) => (b.onclick = () => {
    state.settings.casePurpose = b.dataset.purp; save("settings");
    box.querySelectorAll("[data-purp]").forEach((x) => x.setAttribute("aria-checked", String(x === b)));
    box.querySelector(".cs-who").hidden = b.dataset.purp !== "tilbud";
  }));
  const args = () => {
    const { d, m } = getCtx(), purpose = state.settings.casePurpose || "projekt";
    const kunde = box.querySelector('[data-cs="kunde"]')?.value.trim() || "", firma = box.querySelector('[data-cs="firma"]')?.value.trim() || "";
    if (kunde) { state.settings.caseKunde = kunde; save("settings"); }
    const extras = d && sameAddr(ARCHIVE.addr, d.adresse?.adresse) ? ARCHIVE.files : [];
    return { d, m, purpose, kunde, company: { ...(state.settings.company || {}), navn: firma || state.settings.company?.navn || "" }, extras };
  };
  box.querySelector('[data-cs="zip"]').onclick = () => {
    try { const r = downloadZip(args()); note(`✓ ${r.name} – ${r.count} filer. Åbn rapporten i mappen og vælg Print → Gem som PDF.`); }
    catch (e) { note("⚠️ " + e.message); }
  };
  box.querySelector('[data-cs="view"]').onclick = () => {
    try { const a = args(), html = reportHTML({ ...a, f: caseFacts(a.d, a.m) }), w = window.open(URL.createObjectURL(new Blob([html], { type: "text/html" })), "_blank"); if (!w) note("Tillad pop-up-vinduer for at se rapporten."); }
    catch (e) { note("⚠️ " + e.message); }
  };
}

/** Lille ark med sagsmappen (bruges fra Tegning → Eksport). */
export function openCaseSheet(getCtx) {
  const ov = document.createElement("div"); ov.className = "cp-sheet"; ov.setAttribute("role", "dialog"); ov.setAttribute("aria-label", "Sagsmappe");
  ov.innerHTML = `<div class="cp-panel cs-sheet"><div class="cp-head"><b>Sagsmappe</b><span class="grow"></span><button class="cp-x" type="button" aria-label="Luk">✕</button></div><div style="padding:12px;overflow:auto">${caseFolderCardHTML()}</div></div>`;
  document.body.appendChild(ov);
  const close = () => ov.remove();
  ov.addEventListener("click", (e) => { if (e.target === ov || e.target.closest(".cp-x")) close(); });
  wireCaseFolder(ov, getCtx);
}

// ---------------- Chat: "lav en byggesag for Skovvej 4, 8800 Viborg" ----------------
const ADDR = /([A-ZÆØÅ][\wæøåéü.'-]+(?:\s+[A-ZÆØÅa-zæøåéü][\wæøåéü.'-]+){0,3}\s+\d{1,4}[A-Za-z]?(?:,?\s*(?:\d+\.?\s*(?:sal|th|tv|mf)\.?\s*)?)?,?\s*\d{4}(?:\s+[A-ZÆØÅ][\wæøå-]+(?:\s+(?:[A-ZÆØÅ]{1,2}|Strand|By|Sogn)(?=[\s,.!?]|$))?)?)/;
// Adresse uden postnummer: "Danmarksgade 31 i Ikast" / "Danmarksgade 31, Ikast"
const ADDR2 = /([A-ZÆØÅ][\wæøåéü.'-]+(?:\s+(?:[A-ZÆØÅ][\wæøåéü.'-]+|vej|gade|allé|alle|plads|stræde|park|vænge|have|torv)){0,3}\s+\d{1,4}[A-Za-z]?)(?:\s*,\s*|\s+i\s+)([A-ZÆØÅa-zæøå][\wæøå-]{2,}(?:\s+[A-ZÆØÅ][\wæøå-]+)?)/;
const CASE_WORDS = /\b(byggesag|plantegninger|tegninger|tegning|byg(?:ge)?\s+(?:hele\s+)?huset|huset|hus|sag|sagsmappe|mappe|projekt|ansøgning|byggetilladelse|tilbud|tilbygning|tegn(?:ing)?\s+huset|hent\s+(?:alt|tegninger|info)|find\s+alt|ejendom|plantegning|kloak)/i;

// Ord der aldrig er en del af et vejnavn eller bynavn ("tegn huset på …", "plantegning af …")
const STOP = new Set("af på over for til ved i fra med og eller en et den det de der som kan du jeg vi mit min vores dit din huset hus husets tegn tegne lav lave find finde hent hente vis se byg bygge plantegning plantegninger tegning tegninger byggesag sag adresse adressen nr nummer the at om på mod nord syd øst vest bolig villa ejendom ejendommen kloak kloakken tilbygning projekt tilbud ansøgning gerne venligst please hvad hvor hvordan er har skal vil".split(" "));
const UNIT = /^\s*(?:m2|m²|m\b|cm|mm|kvm|kr|år|%|stk|gange|timer|min|dage|kl|etager?|værelser?|soveværelser?|bad)/i;
const STREETISH = /(?:vej|gade|allé|alle|plads|stræde|park|vænge|have|torv|vang|toft|bakke|bakken|høj|skov|lund|mark|eng|holm|boulevard|parken|haven|vej[a-z]?)$/i;
const cap = (w) => w.replace(/(^|[\s-])(\p{L})/gu, (m, a, b) => a + b.toUpperCase());
/** Find en dansk adresse i fri tekst – også små bogstaver og uden komma: "danmarksgade 31 ikast". Ren funktion. */
export function findAddress(text) {
  const t = String(text || "");
  const re = /(\d{1,4})([a-zA-Z])?(?![\d.,]\d)/g; let m;
  while ((m = re.exec(t))) {
    const before = t.slice(0, m.index), after = t.slice(m.index + m[0].length);
    if (UNIT.test(after) || /[:/]\s*$|kl\.?\s*$/i.test(before)) continue;
    const words = before.trimEnd().split(/\s+/), st = [];
    for (let i = words.length - 1; i >= 0 && st.length < 4; i--) {
      const w = words[i].replace(/^[("'«]+/, ""), lw = w.toLowerCase().replace(/[.,]+$/, "");
      if (!w || /[.,!?;:]$/.test(w) && st.length) break;
      if (!/^\p{L}[\p{L}.'-]*$/u.test(w) || STOP.has(lw)) break;
      if (st.length && !/^\p{Lu}/u.test(w)) break; // flere ord i vejnavnet skal være med stort ("Ny Østergade")
      st.unshift(w);
    }
    if (!st.length || st.join("").length < 4) continue;
    const street = cap(st.join(" ")) + " " + m[1] + (m[2] || "").toUpperCase();
    const rest = /^\s*,?\s*(?:(\d{4})\s*)?,?\s*(?:i\s+)?(\p{L}[\p{L}-]{2,}(?:\s+(?:\p{Lu}{1,2}|Strand|By|Sogn)(?=[\s,.!?]|$))?)?/u.exec(after) || [];
    let city = rest[2]; if (city && STOP.has(city.toLowerCase().split(" ")[0])) city = null;
    if (!city && !rest[1] && !STREETISH.test(st[st.length - 1])) continue;
    return [street, rest[1] && rest[1], city && cap(city)].filter(Boolean).join(rest[1] ? " " : ", ").replace(/(\d) (\d{4})/, "$1, $2");
  }
  return null;
}

/** Er beskeden en adresse + et ønske om en sag? → { adresse, purpose, annex } eller null. Ren funktion. */
export function detectCaseIntent(text) {
  const t = String(text || "").trim(); if (t.length > 400) return null;
  let a = ADDR.exec(t);
  if (a) { // fjern indledende ord som "Tegn huset på"
    const ws = a[1].split(" "); let k = 0; while (k < ws.length - 2 && (STOP.has(ws[k].toLowerCase()) || (k + 1 < ws.length && STOP.has(ws[k + 1].toLowerCase())))) k++;
    a = [a[0], ws.slice(k).join(" ")];
    if (!CASE_WORDS.test(t) && t.replace(a[0], "").trim().length > 25) return null;
  } else {
    const b = ADDR2.exec(t), f = findAddress(t);
    if (!CASE_WORDS.test(t) && !(f && t.trim().length - f.length < 12)) return null;
    if (b && !/^(?:og|at|det|der|en|et|for|med|til)$/i.test(b[2])) a = [b[0], `${b[1].replace(/^./, (c) => c.toUpperCase())}, ${b[2].replace(/^./, (c) => c.toUpperCase())}`];
    else if (f) a = [f, f]; else return null;
  }
  const purpose = /ansøg|byggetilladelse|kommunen|godkend/i.test(t) ? "ansoegning" : /tilbud|pris\s+på|kunde/i.test(t) ? "tilbud" : "projekt";
  const m2 = /tilbygning[^.\d]{0,40}?(\d{1,3})\s*(?:m2|m²|kvm)/i.exec(t) || /(\d{1,3})\s*(?:m2|m²|kvm)[^.]{0,30}tilbygning/i.exec(t);
  const side = /\bsyd/i.test(t) ? "S" : /\bnord/i.test(t) ? "N" : /\bøst/i.test(t) ? "E" : /\bvest/i.test(t) ? "W" : null;
  return { adresse: a[1].replace(/\s+/g, " ").replace(/\s*,\s*/g, ", ").trim(), purpose, annex: /tilbygning|byg(ge)?\s+til/i.test(t) ? { m2: m2 ? +m2[1] : 20, side } : null };
}

/** Er beskeden en rettelse til den åbne byggesag ("lav en tilbygning på 25 m² mod syd")? Ikke når den handler om noget andet
 *  (handlingsplan, købscase, ejendomsmappe, cases i et område) eller nævner en anden adresse end sagens. Ren funktion. */
export function isCaseFollowUp(text, caseAddr = "") {
  const t = String(text || "").trim();
  if (!caseAddr || /\?$/.test(t)) return false;
  if (!/^(gør|flyt|tilføj|fjern|lav|byg|udvid|ændr|forlæng|forkort|skift|sæt|del|hæv|sænk)\b/i.test(t)) return false;
  if (/handlingsplan|reno_plan|renovering(?:en|s)?\b|købs?\s*cases?|\bcases?\b|ejendomsmappe|forretningsplan|budget|faktura|mail|ansøgning til\b/i.test(t)) return false;
  const pn = t.match(/\b[1-9]\d{3}\s+[A-ZÆØÅ]/);                         // en adresse med postnummer …
  if (pn) {
    const vej = (t.match(/([A-ZÆØÅ][\wæøåÆØÅ.-]+(?:\s[A-ZÆØÅa-zæøå][\wæøå.-]+)?\s+\d+[A-Za-z]?)\s*,/) || [])[1] || "";
    if (!vej || !String(caseAddr).toLowerCase().includes(vej.toLowerCase())) return false;   // … som ikke er sagens
  }
  return true;
}

/** Vil brugeren have huset tegnet (uden at skrive adressen igen)? Ren funktion. */
export function wantsHouseDrawing(text) {
  const t = String(text || "");
  return t.length < 300 && /plantegning|tegn(?:e|ing)?\s+(?:af\s+)?(?:huset|hele huset|det)|byg(?:ge)?\s+(?:hele\s+)?huset|3d|snit|kloak(?:tegning)?|mål(?:ene|\s+på)\s+huset|husets\s+(?:mål|form)/i.test(t) && !/\?\s*$/.test(t.replace(/(?:kan|vil) du\b[^?]*\?\s*$/i, ""));
}
/** Seneste adresse i samtalen (nyeste først). Ren funktion. */
export function lastAddress(texts = []) {
  for (const x of [...texts].reverse()) { const r = detectCaseIntent(String(x || "") + " plantegning"); if (r?.adresse) return r.adresse; }
  return null;
}
/** Har AI'en svaret, at den ikke kan måle/tegne huset og bedt brugeren om mål? Ren funktion. */
export function refusesHouseDrawing(reply) {
  const t = String(reply || "").replace(/[*_`]/g, "");
  return /google\s*earth/i.test(t) || /(?:kan\s+(?:desværre\s+)?ikke|ingen\s+automatisk\s+metode|kender\s+ikke\s+husets)[^.]{0,120}(?:måle|mål|plantegning|tegne)/i.test(t) || /send\s+mig\s+(?:tallene|målene|bredde)/i.test(t);
}

/** Tilbygning i chatten: "tilbygning på 25 m² mod syd". Ren funktion (bygger på addExtension). */
export function annexFromIntent(m, a) {
  const area = Math.max(6, Math.min(80, a.m2 || 20)), depth = area <= 12 ? 3000 : area <= 25 ? 4000 : 5000, width = Math.round((area * 1e6) / depth / 100) * 100;
  return addExtension(m, { side: a.side || m.site?.annexSide || "S", width, depth, roof: area > 25 ? "gable" : "flat", pitch: 25 });
}

/** Et trin må aldrig hænge: giv op efter ms og gå videre. */
export const within = (p, ms, label) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error(`${label} tog for lang tid`)), ms))]);

/** Kortet i chatten. msg.card = { adresse, purpose, annex, status, err, steps } – dossieret ligger i state.settings.ejendom. */
export function caseCardHTML(card) {
  const d = card.adresse && sameAddr(state.settings.ejendom?.last?.adresse?.adresse, card.adresse) ? state.settings.ejendom.last : null;
  const m = d ? modelFor(d, { create: false }) : null;
  if (card.status !== "done") {
    return `<div class="cc"><div class="cc-head"><span class="cc-orb" aria-hidden="true"></span><div><b>${esc(card.adresse)}</b><small>${card.err ? "Kunne ikke hente alt" : esc(card.stepText || "Henter alt om ejendommen …")}</small></div></div>
      <ol class="cc-steps">${["Adresse og kort", "Matrikel og BBR", "Lokalplan og byggeret", "Jord, støj og forurening", "Bygningsomrids og luftfoto", "Salg og dokumenter", "Tegner huset"].map((s, i) => `<li class="${(card.steps || 0) > i ? "done" : (card.steps || 0) === i && !card.err ? "now" : ""}">${s}</li>`).join("")}</ol>
      ${card.err ? `<p class="cc-err">⚠️ ${esc(card.err)}</p><button class="btn sm" type="button" data-cc="retry">Prøv igen</button>` : ""}</div>`;
  }
  const f = m ? (() => { try { return caseFacts(d, m); } catch { return null; } })() : null;
  const flags = (d?.vurdering || []).slice(0, 4), P = PURPOSES[card.purpose] || PURPOSES.projekt;
  return `<div class="cc done"><div class="cc-head"><span class="cc-thumb">${m ? thumbSVG(m, 72) : ""}</span><div><b>${esc(d?.adresse?.adresse || card.adresse)}</b>
      <small>${esc([d?.adresse?.kommune && d.adresse.kommune + " Kommune", d?.matrikel?.matrikelnr && "matr. " + d.matrikel.matrikelnr, d?.bygninger?.[0]?.opfoert && "opført " + d.bygninger[0].opfoert].filter(Boolean).join(" · "))}</small></div></div>
    ${f ? `<div class="cc-kpis"><div><span>Bebygget</span><b>${dk(f.bebygget_efter)} m²</b></div><div><span>Grund</span><b>${f.grund ? dk(f.grund, 0) + " m²" : "–"}</b></div><div><span>Ledig ret</span><b>${f.rest_m2 != null ? dk(f.rest_m2, 0) + " m²" : "–"}</b></div>${m?.annex ? `<div><span>Tilbygning</span><b>${dk(f.tilbygning)} m² · ${kr(f.guide.inklMoms)}</b></div>` : `<div><span>Skel</span><b>${f.skel_m != null ? dk(f.skel_m) + " m" : "–"}</b></div>`}</div>` : ""}
    ${flags.length ? `<ul class="cc-flags">${flags.map((x) => `<li class="${x.type}">${esc(x.tekst)}</li>`).join("")}</ul>` : ""}
    ${d && d.noegle === false ? `<div class="cc-key"><b>🔑 Jarvis mangler de officielle kort</b><p>Uden den gratis Datafordeler-nøgle kan Jarvis ikke hente statens bygningsomrids, højdemodellen (tagform og hældning), det skarpe ortofoto eller BBR – så form og mål bliver mindre præcise.</p><ol><li>Opret en bruger på <a href="https://datafordeler.dk" target="_blank" rel="noopener">datafordeler.dk</a></li><li>Administration → IT-system → opret <b>API-nøgle</b></li><li>Indsæt den i Jarvis under <b>Konto → Nøgler → Datafordeler API-nøgle</b></li></ol></div>` : ""}
    ${d?._air?.data ? `<figure class="cc-proof"><canvas data-proof width="320" height="320" aria-label="Luftfoto med det målte omrids"></canvas><figcaption><b>Sådan så Jarvis huset</b><span><i class="p-hus"></i> brugt omrids</span>${d.fodaftryk?.hus?.ring ? `<span><i class="p-kort"></i> kortets bygning</span>` : ""}<span><i class="p-adr"></i> adressepunkt</span><small>Passer det ikke? Åbn Ejendomsmappen → 📏 Mål huset – så lærer Jarvis af rettelsen.</small></figcaption></figure>` : ""}
    ${card.kilder ? `<div class="cc-kilder"><b>Datakilder for adressen</b>${card.kilder.fejl ? `<p class="cc-err">${esc(card.kilder.fejl)}</p>` : `${card.kilder.noegle ? "" : `<p class="cc-err">Datafordeler API-nøglen mangler. Den er gratis og giver de officielle bygningsomrids, højdemodellen (tagform og hældning), skarpt ortofoto og BBR. Opret den på datafordeler.dk → Administration → IT-system → API-nøgle, og indsæt den under Konto → Nøgler → "Datafordeler API-nøgle".</p>`}<ul>${Object.entries(card.kilder.kilder || {}).map(([k, v]) => `<li class="${v.ok ? "ok" : "bad"}">${v.ok ? "✅" : "❌"} <b>${esc(k)}</b> – ${esc(v.ok ? String(v.svar) : v.fejl)} <small>(${v.ms} ms)</small></li>`).join("")}</ul>`}</div>` : ""}
    ${d ? (() => { const c = roomChoice(d), st = (k, navn, min, max) => `<span class="cc-step"><span>${navn}</span><button type="button" data-rum="${k}:-1" ${c[k] <= min ? "disabled" : ""} aria-label="Færre ${navn}">−</button><b>${c[k]}</b><button type="button" data-rum="${k}:1" ${c[k] >= max ? "disabled" : ""} aria-label="Flere ${navn}">+</button></span>`, tg = (k, navn) => `<button type="button" class="cc-chip${c[k] ? " on" : ""}" data-rum="${k}:t" aria-pressed="${!!c[k]}">${navn}</button>`;
      return `<details class="cc-rum"${card.rumOpen ? " open" : ""}><summary>🛏 Ret rummene${c.gaet ? " <small>(gættet ud fra BBR)</small>" : ""}</summary><div class="cc-rumrow">${st("sov", "Soveværelser", 1, 8)}${st("bad", "Badeværelser", 1, 4)}</div><div class="cc-rumrow">${tg("alrum", "Køkken-alrum")}${tg("bryggers", "Bryggers")}${tg("toilet", "Gæstetoilet")}${tg("kontor", "Kontor")}</div><small class="muted">Jarvis tegner planen om inde i husets omrids med det samme.</small></details>`; })() : ""}
    ${d ? (() => { let vs = card._vs; if (!vs) { try { vs = planVariants(d); } catch { vs = []; } Object.defineProperty(card, "_vs", { value: vs, writable: true, enumerable: false, configurable: true }); }
      if (vs.length < 2) return ""; const cur = d.planValg || {}, isCur = (v) => !!v.valg.flipX === !!cur.flipX && !!v.valg.flipY === !!cur.flipY && (v.valg.indgang || "") === (cur.indgang || "");
      return `<details class="cc-plan"${card.planOpen ? " open" : ""}><summary>🧩 Planforslag <small>(${vs.length} måder at lægge rummene på – ${cur.bruger ? "dit valg" : "Jarvis har valgt det bedste"})</small></summary><div class="cc-planrow">${vs.map((v, i) => `<button type="button" class="cc-planopt${isCur(v) ? " on" : ""}" data-plan="${v.id}" aria-pressed="${isCur(v)}"><span class="cc-planth">${thumbSVG(v.model, 110)}</span><b>${i === 0 ? "★ " : ""}${v.score} point</b><small class="cc-plantype">${esc(v.type || "")}</small><small>${esc(v.grunde.slice(0, 3).join(" · "))}</small></button>`).join("")}</div><small class="muted">Point gives for stue og terrasse mod sol, indgang mod vejen, terrasse mod haven og soverum mod den kølige side.</small></details>`; })() : ""}
    <div class="cc-sec">Sådan er huset fundet</div>
    <div class="cc-src">${(() => { const om = { kort: ["ok", "Husets form fra kortets bygningsomrids"], "AI-luftfoto": ["ai", "Husets form tegnet af AI ud fra luftfotoet – tjek den"], luftfoto: ["ok", "Husets form målt på luftfotoet"], "højdemodel": ["ok", "Husets form fundet i Danmarks Højdemodel"], kort_: null, manuelt: ["ok", "Husets form fra dit omrids"], gæt: ["warn", `Husets form er et gæt ud fra BBR${card.omridsErr ? " (" + card.omridsErr.split(" – ")[0] + ")" : ""} – tegn omridset i Ejendomsmappen`] }[card.omrids || (m?.site?.frame ? "kort" : "gæt")] || ["ok", ""];
      if (card.omridsGrund && om[0] !== "warn") om[1] = card.omridsGrund;
      const kl = m?.site?.kloak, tm = state.settings.ejendom?.last?.tagMaal?.tag?.[0], TY = { gable: "saddeltag", hip: "valmtag", flat: "fladt tag", mono: "ensidigt tag" };
      const roofChip = tm && m?.roof ? `<span class="${tm.conf >= 0.6 ? "ok" : "warn"}">📐 Tag målt: ${TY[m.roof.type] || m.roof.type}, rygning ${m.roof.ridgeAxis === "x" ? "langs" : "på tværs"} (${Math.round(tm.conf * 100)} %)</span>` : "";
      const dele = (m?.site?.udhuse || []).length ? `<span class="ok">🏚 ${m.site.udhuse.map((u) => esc(u.type)).join(", ")}</span>` : "";
      const tjekChip = card.tjek?.tillid != null ? `<span class="${card.tjek.tillid >= 60 ? "ok" : "warn"}" title="${esc((card.tjek.noter || []).join(" · "))}">🔎 ${esc(card.tjek.tekst)}${card.tjek.noter?.[0] ? " – " + esc(card.tjek.noter[0]) : ""}</span>` : "";
      const planChip = card.planKilde === "salg" ? `<span class="ok">📐 Rum og vægge fra plantegningen i salgsannoncen</span>` : card.planErr ? `<span class="warn" title="${esc(card.planErr)}">📐 Ingen plantegning i salgsannoncer – rummene er et gæt</span>` : "";
      const usik = "";
      const bgChip = card.bg ? `<span class="ai">⏳ ${esc(card.bg)} (huset er allerede tegnet)</span>` : "";
      const rt = (m?.meta?.rumtjek || []).filter((c) => c.ophold && !c.ok), nIt = (m?.items || []).length;
      const rumChip = m?.meta?.rumtjek ? `<span class="${rt.length ? "warn" : "ok"}">🪟 ${rt.length ? `Rumtjek: ${esc(rt.slice(0, 2).map((c) => `${c.navn} ${c.note}`).join("; "))}` : "Alle opholdsrum har dagslys og redningsåbning"}${nIt ? ` · ${nIt} stk. inventar sat ind` : ""}</span>` : "";
      return usik + bgChip + tjekChip + rumChip + planChip + roofChip + dele + `<span class="${om[0]}">${om[0] === "warn" ? "⚠" : om[0] === "ai" ? "🤖" : "✓"} ${esc(om[1])}</span>${kl ? `<span class="${kl.forslag ? "ai" : "ok"}">${kl.forslag ? "🧩 Kloakforslag – kommunens kloaktegning hentes" : "✓ Kloak fra kommunens tegning"}</span>` : ""}`; })()}</div>
    ${card.arkiv ? `<div class="cc-arkiv${card.arkiv.run ? " run" : card.arkiv.fejl ? " err" : " ok"}"><span>${card.arkiv.run ? "⏳" : card.arkiv.fejl ? "ℹ️" : "📄"}</span><span>${esc(card.arkiv.tekst)}${card.arkiv.live ? ` <a href="${esc(card.arkiv.live)}" target="_blank" rel="noopener">Se skycomputeren ↗</a>` : ""}</span></div>` : ""}
    <div class="cc-acts"><button class="btn sm" type="button" data-cc="cad">📐 Åbn tegningen</button><button class="btn sub sm" type="button" data-cc="holo">◈ Hologram</button><button class="btn ghost sm" type="button" data-cc="kilder" title="Test hvilke datakilder der virker for adressen">🔌 Datakilder</button><button class="btn ghost sm" type="button" data-cc="diag" title="Kopiér en teknisk rapport om, hvad Jarvis fandt">🩺 Diagnose</button><button class="btn sub sm" type="button" data-cc="kloak">🚰 Kloakplan</button><button class="btn sub sm" type="button" data-cc="map">🏠 Ejendom</button>${card.arkiv?.run ? "" : `<button class="btn sub sm" type="button" data-cc="auto">🤖 Hent arkiv</button>`}<button class="btn sub sm" type="button" data-cc="arch">📄 Arkivkortet</button></div>
    <div class="cc-folder"><span>Sagsmappe:</span>${Object.entries(PURPOSES).map(([k, p]) => `<button type="button" class="cc-chip${k === card.purpose ? " on" : ""}" data-ccp="${k}">${esc(p.kort)}</button>`).join("")}<button class="btn sm" type="button" data-cc="zip">⬇ ZIP</button></div>
    <p class="cc-hint">Skriv fx <i>“lav en tilbygning på 25 m² mod syd”</i>, <i>“gør stuen 1 meter længere”</i> eller <i>“lav et tilbud til Hansen”</i> – så retter jeg sagen. ${esc(P.navn)} er valgt.</p></div>`;
}

/** Kør den automatiske arkivhentning og vis fremdriften i sagskortet. */
function cardArchive(card, d, onStep) {
  card.arkiv = { tekst: "Henter tegninger fra kommunens byggesagsarkiv …", run: true }; onStep?.();
  return autoArchive(d, api, { onProgress: (p) => { card.arkiv = { tekst: p.tekst, run: true, live: p.live || card.arkiv?.live }; onStep?.(); } })
    .then((r) => { card.arkiv = { tekst: r.tekst, done: true }; onStep?.(); })
    .catch((e) => { card.arkiv = { tekst: e.message, fejl: true, live: e.live }; onStep?.(); });
}

/** Teknisk rapport om én adresse: hvad kilderne sagde, hvad der blev målt, og hvad der blev tegnet. Ingen billeder, ingen persondata ud over adressen. Ren funktion. */
export function diagnose(card, d, m) {
  const ax = d?.adresse?.x, ay = d?.adresse?.y, rel = (r) => (r && ax ? r.map(([x, y]) => [Math.round((x - ax) * 10) / 10, Math.round((y - ay) * 10) / 10]) : null);
  const ar = (r) => (r?.length >= 3 ? Math.round(Math.abs(r.reduce((q, a, i) => { const b = r[(i + 1) % r.length]; return q + a[0] * b[1] - b[0] * a[1]; }, 0)) / 2 * 10) / 10 : null);
  const ext = (m?.walls || []).filter((w) => w.type !== "int");
  return {
    v: 1, kort: card && { omrids: card.omrids, grund: card.omridsGrund, err: card.err, omridsErr: card.omridsErr, plan: card.planKilde, planErr: card.planErr, tjek: card.tjek, ark: card.arkTekst || card.arkErr },
    adr: d?.adresse && { a: d.adresse.adresse, praecis: d.adresse.praecis, kilde: d.adresse.kilde },
    bbr: (d?.bygninger || []).slice(0, 6).map((b) => [b.anvendelse, b.bebygget_m2, b.bolig_m2, b.etager, b.opfoert, b.tag]),
    osm: d?.fodaftryk?.hus && { areal: d.fodaftryk.hus.areal, type: d.fodaftryk.hus.type, ring: rel(d.fodaftryk.hus.ring) },
    udhuse: (d?.fodaftryk?.udhuse || []).slice(0, 8).map((u) => [u.type, u.areal, rel(u.ring)?.[0]]),
    maalt: d?.omrids_maalt, valg: d?.omrids_valg, kilde: d?.omrids_kilde, brugt: rel(d?.omrids_manuelt), brugtAreal: ar(d?.omrids_manuelt),
    luft: d?._air ? { bbox: d._air.bbox?.map(Math.round), mpp: d._air.m_pr_px, kilde: d._air.kilde, kb: Math.round((d._air.data?.length || 0) / 1365) } : null,
    tag: d?.tagMaal?.tag, tagKilde: d?.tagMaal?.kilde, eave: d?.tagMaal?.eave, fpKilde: d?.fodaftryk_kilde, dhm: d?._dhm ? "ok" : d?.dhmFejl || null, fejl: d?.fejl, tagValg: d?.tagValg, dele: d?.deleTyper, rum: d?.rumValg, plan: d?.planValg, grund: d?.matrikel?.grundareal, kilder: card?.kilder, salg: d?.salgFakta, planFakta: d?.planFakta, ai: aiReady(),
    model: m && { ydre: ext.length, indre: (m.walls || []).length - ext.length, hjoerner: ext.map((w) => [Math.round(w.x1 / 100) / 10, Math.round(w.y1 / 100) / 10]), tag: m.roof, tagdele: m.roofParts?.map((r) => [r.x0, r.y0, r.x1, r.y1, r.ridgeAxis]), rum: (m.labels || []).map((l) => l.text || l.navn).slice(0, 20), noter: (m.meta?.noter || m.notes || []).slice(0, 5), theta: m.site?.frame?.theta },
  };
}

/** Bevisbilledet: luftfotoet beskåret om huset med det omrids, Jarvis brugte (grønt), kortets bygning (blå stiplet) og adressepunktet. */
export function proofView(d, pad = 6) {
  const air = d?._air, used = d?.omrids_manuelt?.length >= 3 ? d.omrids_manuelt : d?.fodaftryk?.hus?.ring || null, osm = d?.fodaftryk?.hus?.ring || null; if (!air?.bbox) return null;
  const pts = [...(used || []), ...(osm || []), [d.adresse.x, d.adresse.y]], xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2, half = Math.min((air.bbox[2] - air.bbox[0]) / 2, Math.max(12, Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) / 2 + pad));
  return { used, osm, box: [cx - half, cy - half, cx + half, cy + half] };
}
function paintProof(cv, d) {
  if (!cv || !d?._air?.data) return; const v = proofView(d); if (!v) return;
  const air = d._air, S = air.size || 768, mpp = (air.bbox[2] - air.bbox[0]) / S, W = cv.width, g = cv.getContext("2d"), k = W / (v.box[2] - v.box[0]);
  const X = (x) => (x - v.box[0]) * k, Y = (y) => (v.box[3] - y) * k, im = new Image();
  im.onload = () => {
    g.drawImage(im, (v.box[0] - air.bbox[0]) / mpp, (air.bbox[3] - v.box[3]) / mpp, (v.box[2] - v.box[0]) / mpp, (v.box[3] - v.box[1]) / mpp, 0, 0, W, W);
    const poly = (r, col, dash, w) => { if (!r) return; g.beginPath(); r.forEach((p, i) => (i ? g.lineTo(X(p[0]), Y(p[1])) : g.moveTo(X(p[0]), Y(p[1])))); g.closePath(); g.setLineDash(dash); g.lineWidth = w; g.strokeStyle = col; g.stroke(); };
    if (v.osm && v.osm !== v.used) poly(v.osm, "#4aa8ff", [6, 5], 2);
    poly(v.used, "#3ddc84", [], 3);
    if (v.used) { g.setLineDash([]); g.font = "600 12px system-ui"; g.fillStyle = "#fff"; g.strokeStyle = "#000a"; g.lineWidth = 3; v.used.forEach((p, i) => { const q = v.used[(i + 1) % v.used.length], L = Math.hypot(q[0] - p[0], q[1] - p[1]); if (L < 2) return; const t = L.toFixed(1).replace(".", ",") + " m", mx = (X(p[0]) + X(q[0])) / 2, my = (Y(p[1]) + Y(q[1])) / 2; g.strokeText(t, mx - 16, my + 4); g.fillText(t, mx - 16, my + 4); }); }
    g.setLineDash([]); g.beginPath(); g.arc(X(d.adresse.x), Y(d.adresse.y), 5, 0, 7); g.fillStyle = "#ff4d4d"; g.fill(); g.lineWidth = 2; g.strokeStyle = "#fff"; g.stroke();
  };
  im.src = air.data;
}

export function mountCaseCard(slot, msg, { onChange, rerun } = {}) {
  const paint = () => { slot.innerHTML = caseCardHTML(msg.card); try { paintProof(slot.querySelector("[data-proof]"), state.settings.ejendom?.last); } catch (e) { console.warn("bevis:", e); } };
  paint();
  slot.onclick = async (e) => {
    const pv = e.target.closest("[data-plan]");
    if (pv) {
      const d0 = state.settings.ejendom?.last; if (!d0) return; const v = (msg.card._vs || []).find((x) => x.id === pv.dataset.plan); if (!v) return;
      d0.planValg = { ...v.valg, bruger: true, score: v.score }; msg.card.planKilde = null; msg.card.planOpen = true;
      let m2 = v.model; try { if (msg.card.annex) m2 = annexFromIntent(m2, msg.card.annex).model; } catch {}
      state.settings.cadModel = m2; state.settings.cadProjectId = null; save("settings"); toast("Planforslaget er valgt"); onChange?.(); paint(); return;
    }
    const rb = e.target.closest("[data-rum]");
    if (rb) {
      const d0 = state.settings.ejendom?.last; if (!d0) return; const [k, op] = rb.dataset.rum.split(":"), c = roomChoice(d0); delete c.gaet;
      c[k] = op === "t" ? !c[k] : Math.max(1, c[k] + +op); d0.rumValg = c; msg.card.rumOpen = true; msg.card.planKilde = null; msg.card._vs = null;
      try { pickBestPlan(d0); } catch {}
      try { let m2 = houseFromDossier(d0).model; if (msg.card.annex) m2 = annexFromIntent(m2, msg.card.annex).model; state.settings.cadModel = m2; state.settings.cadProjectId = null; save("settings"); } catch (err) { toast("⚠️ " + err.message); }
      onChange?.(); paint(); return;
    }
    const b = e.target.closest("[data-cc],[data-ccp]"); if (!b) return;
    const d = state.settings.ejendom?.last, act = b.dataset.cc;
    if (b.dataset.ccp) { msg.card.purpose = b.dataset.ccp; state.settings.casePurpose = b.dataset.ccp; save("settings"); onChange?.(); paint(); return; }
    if (act === "retry") return rerun?.();
    if (act === "auto") { if (!d) return toast("Slå adressen op først"); return cardArchive(msg.card, d, () => { onChange?.(); paint(); }); }
    if (act === "cad") { state.settings.cadPane = "plan"; save("settings"); return goto("tegning"); }
    if (act === "kloak") { state.settings.cadPane = "kloak"; save("settings"); return goto("tegning"); }
    if (act === "holo") { const m = modelFor(d); return import("./holo-cad.js").then((H) => H.openHologram({ model: m, edit: true, onChange: (x) => { setModel(x); paint(); } })); }
    if (act === "map" || act === "arch") { state.settings.boligMode = "mappe"; save("settings"); goto("bolig"); if (act === "arch") setTimeout(() => document.querySelector(".cs-arch")?.scrollIntoView({ behavior: "smooth", block: "start" }), 700); return; }
    if (act === "kilder") {
      b.disabled = true; b.textContent = "Tester …";
      try { msg.card.kilder = await api(`/api/property/kilder?adresse=${encodeURIComponent(msg.card.adresse)}`, { timeoutMs: 90000 }); } catch (err) { msg.card.kilder = { fejl: err.message }; }
      onChange?.(); paint(); return;
    }
    if (act === "diag") {
      const txt = JSON.stringify(diagnose(msg.card, d, d ? modelFor(d, { create: false }) : null));
      try { await navigator.clipboard.writeText(txt); toast("🩺 Diagnosen er kopieret – indsæt den i en besked til udvikleren"); }
      catch { prompt("Kopiér diagnosen:", txt); }
      return;
    }
    if (act === "zip") {
      try { const r = downloadZip({ d, m: modelFor(d), purpose: msg.card.purpose, company: state.settings.company || {}, kunde: msg.card.kunde || "", extras: sameAddr(ARCHIVE.addr, d?.adresse?.adresse) ? ARCHIVE.files : [] }); toast(`✓ ${r.name} (${r.count} filer)`); }
      catch (err) { toast("⚠️ " + err.message); }
    }
  };
  return { paint };
}

/** Kør hele kæden for en adresse og opdatér kortet undervejs. api = account.api */
export async function runCase(card, api, { onStep } = {}) {
  card.status = "run"; card.err = null; card.steps = 0; onStep?.();
  const tick = setInterval(() => { if (card.steps < 5) { card.steps++; onStep?.(); } }, 1400);
  try {
    let d; try { d = await api(`/api/property/dossier?adresse=${encodeURIComponent(card.adresse)}`, { timeoutMs: 60000 }); }
    catch (e) { if (!e.status) throw new Error("Serveren svarede ikke inden for 60 sekunder (offentlige data kan være langsomme) – prøv igen"); throw e; }
    clearInterval(tick); card.steps = 6; onStep?.();
    const st = (state.settings.ejendom ||= {});
    st.adresse = d.adresse?.adresse || card.adresse; st.last = d; st.hist = [st.adresse, ...(st.hist || []).filter((x) => x.toLowerCase() !== st.adresse.toLowerCase())].slice(0, 6);
    // Intet bygningsomrids på kortet → AI'en tegner det ud fra luftfotoet (vision-model)
    // Husets form: Jarvis vælger selv mellem kortets omrids og en måling af taget på luftfotoet (tjekket mod BBR)
    card.stepText = "Finder husets form på luftfotoet …"; onStep?.();
    let av; try { av = await within(autoHouseSmart(d, { api }), 30000, "Målingen på luftfotoet"); } catch (e) { av = { valgt: d.fodaftryk?.hus ? "kort" : null, grund: e.message }; }
    if (av.valgt) card.omrids = av.valgt;
    else if (aiReady() && d._air?.bbox) {
      try { await within(traceFromAerial(d, { api, generate, aiOk: true }), 45000, "AI-aflæsningen"); card.omrids = d.omrids_kilde === "Luftfoto (målt)" ? "luftfoto" : "AI-luftfoto"; }
      catch (e) { card.omrids = "gæt"; card.omridsErr = e.message; }
    } else { card.omrids = "gæt"; card.omridsErr = av.grund; }
    card.omridsGrund = av.grund; card.stepText = null;
    // Mål taget (rygningens retning) og bygningerne på luftfotoet
    if (d.adresse?.x && !d.tagMaal) {
      card.stepText = "Måler taget og bygningerne på luftfotoet …"; onStep?.();
      try { if (!d._air?.bbox) d._air = await api(`/api/property/luftfoto?x=${d.adresse.x}&y=${d.adresse.y}&r=40`, { timeoutMs: 30000 }); await within(measureAll(d, houseFromDossier), 20000, "Tagmålingen"); } catch {}
      card.stepText = null;
    }
    try { const bp = pickBestPlan(d); if (bp) card.planScore = bp.score; } catch (e) { console.warn("planforslag:", e); }
    let { model } = houseFromDossier(d);
    if (card.annex) model = annexFromIntent(model, card.annex).model;
    try { const cc = checkOf(d); card.tjek = { tekst: cc.tekst, tillid: cc.tillid, noter: cc.noter.slice(0, 3) }; st.last = d; } catch {}
    state.settings.cadModel = model; state.settings.cadProjectId = null; state.settings.casePurpose = card.purpose; save("settings");
    // Huset er tegnet → kortet er færdigt NU. Salgsopstilling/plantegning og arkivet hentes bagefter i baggrunden og forbedrer tegningen.
    card.adresse = st.adresse; card.status = "done"; card.steps = 7; onStep?.();
    (async () => {
      if (!card.noListing) {
        card.bg = "Leder efter salgsopstilling og plantegning …"; onStep?.();
        try {
          const lp = await within(plansFromListings(d, api, { onProgress: (t) => { card.bg = t; onStep?.(); } }), 90000, "Aflæsningen af plantegningen");
          if (sameAddr(state.settings.ejendom?.last?.adresse?.adresse, st.adresse)) {
            let m2 = mergePlan(houseFromDossier(d).model, lp.plan); if (card.annex) m2 = annexFromIntent(m2, card.annex).model;
            state.settings.cadModel = m2; card.planKilde = "salg";
            ARCHIVE.addr = d.adresse?.adresse; ARCHIVE.pages = [...(ARCHIVE.pages || []), { url: lp.url, w: 1440, h: 960, page: 1, of: 1, file: "Salgsannonce", type: "plantegning" }];
          }
        } catch (e) { card.planKilde = null; card.planErr = e.message; }
        try { const cc = checkOf(d); card.tjek = { tekst: cc.tekst, tillid: cc.tillid, noter: cc.noter.slice(0, 3) }; st.last = d; } catch {}
        card.bg = null; save("settings"); save("conversations"); onStep?.();
      }
      // Tegninger fra arkivet hentes automatisk i baggrunden (kræver skycomputeren); kortet viser fremdriften
      if (card.auto !== false) cardArchive(card, d, onStep);
    })();
    return { d, model };
  } catch (e) { clearInterval(tick); card.status = "err"; card.err = e.message || String(e); onStep?.(); throw e; }
}

/** Findes der en tegnet sag, som en rettelse kan ramme? Uden den skal beskeden gå til AI'en i stedet for at ende i en fejl. */
export function hasOpenCase() {
  const d = state.settings.ejendom?.last, m = d ? modelFor(d, { create: false }) : state.settings.cadModel;
  return !!m?.walls?.length;
}

/** Opfølgning i chatten på en åben sag: tilbygning eller ændring med ord. Returnerer en kort tekst. */
export async function followUp(text, { aiEdit } = {}) {
  const d = state.settings.ejendom?.last, m = d ? modelFor(d, { create: false }) : state.settings.cadModel;
  if (!m?.walls?.length) throw new Error("Der er ingen åben sag – skriv en adresse først");
  if (/tilbygning|byg(ge)?\s+til/i.test(text)) {
    const a = detectCaseIntent(`${d?.adresse?.adresse || "Vej 1, 1000"} ${text}`)?.annex || { m2: 20 };
    const r = annexFromIntent(m, a); setModel(r.model);
    return `Tilbygningen er tegnet: ${dk(r.model.annex.width / 1000)} × ${dk(r.model.annex.depth / 1000)} m mod ${{ S: "syd", N: "nord", E: "øst", W: "vest" }[r.model.annex.side]}.${r.notes.length ? " " + r.notes.join(" ") : ""}`;
  }
  if (!aiEdit) throw new Error("Åbn Tegning for at rette med ord");
  const nm = await aiEdit(m, text); setModel({ ...nm, site: m.site, annex: nm.annex ?? m.annex });
  return "Tegningen er rettet.";
}
