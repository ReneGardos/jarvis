// Dokumenter – det man ser: kortet i chatten, preview-laget (lukkes med ✕, Esc eller et tryk udenfor), print/PDF,
// rettelser med læring, egne billeder, og siden "Dokumenter" med mapper.
import { $, $$, esc, generate, invalidateIndex, save, state, toast, uid } from "./core.js";
import { DOC_TYPES, docHtml, docSummary } from "./docs.js";
import { findImage, makeDoc, makeMethod, reviseDoc } from "./docs-make.js";
import { ic } from "./icons.js";
import { isConnected, api } from "./account.js";
import { gatherSources } from "./research.js";

const docs = () => (state.docs ||= []);
export const getDoc = (id) => docs().find((d) => d.id === id);
export function saveDoc(doc) {
  const i = docs().findIndex((d) => d.id === doc.id);
  if (i >= 0) docs()[i] = doc; else docs().unshift(doc);
  if (docs().length > 200) docs().length = 200;
  save("docs"); return doc;
}
/** Mapperne: dem med dokumenter i + tomme, du selv har oprettet. */
export function folders() { return [...new Set([...(state.settings.docFolders || []), ...docs().map((d) => d.folder).filter(Boolean)])].sort((a, b) => a.localeCompare(b, "da")); }

// ---------- Status mens Jarvis arbejder ----------
function pill(text) {
  let el = document.getElementById("docPill");
  if (!text) { el?.remove(); return; }
  if (!el) { el = document.createElement("div"); el.id = "docPill"; el.className = "doc-pill"; el.setAttribute("role", "status"); document.body.appendChild(el); }
  el.innerHTML = `<span class="spin" aria-hidden="true"></span><span>${esc(text)}</span>`;
}
const company = () => { const b = state.business || {}; return (b.companies || []).find((c) => c.id === state.settings.activeFirm) || (b.companies || [])[0] || b.company || {}; };
function deps(extra = {}) {
  return { generate, findImage, knowledge: state.knowledge, onStatus: pill,
    research: (q) => gatherSources(q, isConnected() ? (x) => api(`/api/search?q=${encodeURIComponent(x)}`) : null), ...extra };
}
/** Det, appen ved, som dokumentet må bruge (firma, kunde). Ingenting gættes. */
function appFacts(type, textIn) {
  const out = [], c = company();
  if (type === "tilbud" || type === "salgsopstilling" || type === "oplaeg") {
    if (c.navn) out.push(`Afsender: ${[c.navn, c.adresse, c.cvr && "CVR " + c.cvr, c.tlf, c.email].filter(Boolean).join(", ")}`);
    const k = (state.business?.customers || []).find((x) => x.navn && String(textIn).toLowerCase().includes(x.navn.toLowerCase()));
    if (k) out.push(`Kunde: ${[k.navn, k.adresse, k.email, k.tlf].filter(Boolean).join(", ")}`);
  }
  const p = state.settings.profile || {};
  if (type === "bog" && p.navn) out.push(`Forfatter: ${p.navn}`);
  if (["klage", "indsigelse", "anke", "juridisk_brev", "gdpr_indsigt"].includes(type) && (p.navn || p.adresse || p.email)) out.push(`Afsender: ${[p.navn, p.adresse, p.email, p.tlf].filter(Boolean).join(", ")}`);
  return out.join("\n");
}

/** Lav og gem et dokument ud fra en chat-handling. Returnerer dokumentet. */
export async function createDoc(a, { photos = [] } = {}) {
  const type = DOC_TYPES[a.type] ? a.type : "rapport";
  try {
    const doc = await makeDoc({ type, title: a.titel || a.title || "", brief: a.brief || "", folder: a.mappe || "", photos, images: a.billeder !== false,
      research: a.research === true || type === "analyse", chapters: a.kapitler, facts: [appFacts(type, `${a.titel} ${a.brief}`), a.facts].filter(Boolean).join("\n\n") }, deps());
    if (a.sources?.length) doc.sources = a.sources.slice(0, 12);
    return saveDoc(doc);
  } finally { pill(""); }
}
export async function createMethod(a) {
  try {
    const doc = saveDoc(await makeMethod({ emne: a.emne || "", nu: a.nu || a.nuvaerende || "", maal: a.maal || "", folder: a.mappe }, deps()));
    // Gem anbefalingen som viden, så Jarvis husker den næste gang emnet kommer op
    state.knowledge.unshift({ id: uid(), kind: "method", docType: "metode", title: "Metode: " + doc.method.emne.slice(0, 90), category: "Læring",
      text: `Til "${doc.method.emne}" anbefalede jeg: ${doc.method.valgt}. ${String(doc.sections[0]?.md || "").replace(/\*\*/g, "").slice(0, 500)} (Status: foreslået – ikke afprøvet endnu.)`, ts: Date.now(), source: "doc:" + doc.id });
    save("knowledge"); invalidateIndex();
    return doc;
  } finally { pill(""); }
}
/** Gem en erfaring/feedback, som bruges næste gang (i dokumenter og i chatten). */
export function saveLesson({ emne = "", laering = "", type = "", docId = "" }) {
  const text = String(laering || "").trim(); if (!text) return null;
  const k = { id: uid(), kind: "lesson", docType: type || undefined, title: "Læring: " + String(emne || DOC_TYPES[type]?.label || text).slice(0, 90), category: "Læring",
    text: (type && DOC_TYPES[type] ? `Når jeg laver ${DOC_TYPES[type].label.toLowerCase()}: ` : emne ? `Om ${emne}: ` : "") + text.slice(0, 600), ts: Date.now(), source: docId ? "doc:" + docId : "chat" };
  state.knowledge.unshift(k); save("knowledge"); invalidateIndex();
  // Hører erfaringen til en "bedre metode", så skriv den også ind dér
  const m = docs().find((d) => d.type === "metode" && (d.id === docId || (emne && d.method?.emne && emne.toLowerCase().includes(d.method.emne.toLowerCase().slice(0, 20)))));
  if (m) { (m.sections.find((s) => s.title === "Erfaringer") || m.sections[m.sections.push({ kind: "list", title: "Erfaringer", items: [] }) - 1]).items.push(`${new Date().toLocaleDateString("da-DK")}: ${text.slice(0, 400)}`); m.method.status = "afprøvet"; m.updatedAt = Date.now(); save("docs"); }
  return k;
}

// ---------- Kort i chatten og på listen ----------
export function docCardHtml(d, { compact = false } = {}) {
  if (!d) return `<div class="doc-card gone"><span class="muted">Dokumentet findes ikke længere.</span></div>`;
  const T = DOC_TYPES[d.type] || DOC_TYPES.rapport;
  return `<article class="doc-card ${compact ? "compact" : ""}" data-docid="${esc(d.id)}">
    <button type="button" class="doc-thumb" data-doc-open="${esc(d.id)}" aria-label="Åbn ${esc(d.title)}">${d.cover?.url ? `<img src="${esc(d.cover.url)}" alt="" loading="lazy"/>` : `<span class="doc-ic">${ic(T.icon, 26)}</span>`}</button>
    <div class="doc-body"><button type="button" class="doc-title" data-doc-open="${esc(d.id)}">${esc(d.title)}</button>
      <small>${esc(docSummary(d))}${d.folder ? ` · ${esc(d.folder)}` : ""}</small>
      <div class="row doc-acts"><button class="btn sm" type="button" data-doc-open="${esc(d.id)}">Åbn</button><button class="btn sub sm" type="button" data-doc-print="${esc(d.id)}">Print / PDF</button></div></div>
  </article>`;
}
/** Klik på et dokument-kort hvor som helst i appen. Returnerer true, hvis klikket blev brugt. */
export function handleDocClick(e) {
  const o = e.target.closest("[data-doc-open]"); if (o) { openDoc(o.dataset.docOpen); return true; }
  const p = e.target.closest("[data-doc-print]"); if (p) { printDoc(getDoc(p.dataset.docPrint)); return true; }
  return false;
}

const html = (d) => docHtml(d, { company: company(), customer: (state.business?.customers || []).find((k) => k.navn && k.navn === d.meta?.Kunde) });

// ---------- Print ----------
export function printDoc(d) {
  if (!d) return toast("Dokumentet findes ikke længere");
  // iPhone kan ikke printe en skjult ramme pålideligt – dér åbnes dokumentet som en side, hvor Del → Udskriv virker.
  const ios = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  if (ios) {
    const w = window.open("", "_blank");
    if (w) { w.document.open(); w.document.write(html(d).replace("</body>", `<script>setTimeout(function(){try{window.print()}catch(e){}},500)<\/script></body>`)); w.document.close(); return; }
    return downloadDoc(d);
  }
  const f = document.createElement("iframe"); f.className = "doc-printframe"; f.setAttribute("aria-hidden", "true");
  document.body.appendChild(f);
  f.onload = () => { const done = () => setTimeout(() => f.remove(), 800); try { f.contentWindow.onafterprint = done; f.contentWindow.focus(); f.contentWindow.print(); } catch { downloadDoc(d); done(); } setTimeout(() => f.isConnected && f.remove(), 120000); };
  f.srcdoc = html(d);
}
export function downloadDoc(d) {
  const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([html(d)], { type: "text/html" }));
  a.download = d.title.replace(/[^\p{L}\p{N} ._-]+/gu, "").trim().slice(0, 80) + ".html"; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

// ---------- Preview-lag ----------
let escHandler = null;
export function closeDoc() { document.getElementById("docOverlay")?.remove(); document.body.classList.remove("doc-open"); if (escHandler) { document.removeEventListener("keydown", escHandler, true); escHandler = null; } }
export function openDoc(id) {
  const d = getDoc(id); if (!d) return toast("Dokumentet findes ikke længere");
  closeDoc();
  const el = document.createElement("div"); el.id = "docOverlay"; el.className = "doc-overlay"; el.setAttribute("role", "dialog"); el.setAttribute("aria-modal", "true"); el.setAttribute("aria-label", d.title);
  el.innerHTML = `<div class="doc-sheet">
    <header class="doc-bar"><b class="doc-bar-t">${esc(d.title)}</b>
      <button class="btn sm" type="button" data-a="print">Print / PDF</button>
      <button class="btn ghost sm doc-x" type="button" data-a="close" aria-label="Luk">Luk ✕</button></header>
    <iframe class="doc-frame" title="${esc(d.title)}" sandbox="allow-same-origin allow-popups allow-modals"></iframe>
    <footer class="doc-tools">
      <form class="doc-fix" data-a="fix"><input name="fix" maxlength="600" placeholder="Hvad skal være anderledes? Fx 'kortere', 'tilføj et afsnit om pris'" aria-label="Ret dokumentet"/><button class="btn sm" type="submit">Ret</button></form>
      <div class="row doc-more">
        <label class="chip-check" title="Jarvis husker rettelsen, næste gang den laver samme slags dokument"><input type="checkbox" data-a="learn" checked/> Husk det til næste gang</label>
        <select data-a="folder" aria-label="Mappe"><option value="">Ingen mappe</option>${folders().map((f) => `<option ${f === d.folder ? "selected" : ""}>${esc(f)}</option>`).join("")}<option value="__ny">＋ Ny mappe…</option></select>
        <label class="btn ghost sm doc-file">Tilføj billeder<input type="file" accept="image/*" multiple hidden data-a="photos"/></label>
        <button class="btn ghost sm" type="button" data-a="good" title="Godt – lav dem sådan fremover">${ic("thumb", 15)} Godt</button>
        <button class="btn ghost sm" type="button" data-a="download">Hent fil</button>
        <button class="btn ghost sm" type="button" data-a="delete">Slet</button>
      </div>
    </footer></div>`;
  document.body.appendChild(el); document.body.classList.add("doc-open");
  const frame = el.querySelector(".doc-frame"); frame.srcdoc = html(d);
  const refresh = (nd) => { saveDoc(nd); frame.srcdoc = html(nd); el.querySelector(".doc-bar-t").textContent = nd.title; document.dispatchEvent(new CustomEvent("jarvis:docs")); };
  el.addEventListener("click", async (e) => {
    if (e.target === el) return closeDoc();                                   // tryk udenfor arket
    const a = e.target.closest("[data-a]")?.dataset.a; const cur = getDoc(id); if (!a || !cur) return;
    if (a === "close") closeDoc();
    else if (a === "print") printDoc(cur);
    else if (a === "download") downloadDoc(cur);
    else if (a === "good") { cur.rating = 1; save("docs"); saveLesson({ type: cur.type, docId: cur.id, laering: `Brugeren var tilfreds med "${cur.title}" – brug samme opbygning (${cur.sections.map((s) => s.title).filter(Boolean).slice(0, 8).join(", ")}), længde og tone.` }); toast("Tak – det husker jeg til næste gang"); }
    else if (a === "delete") { if (!confirm(`Slet "${cur.title}"? Det kan ikke fortrydes.`)) return; state.docs = docs().filter((x) => x.id !== id); save("docs"); closeDoc(); document.dispatchEvent(new CustomEvent("jarvis:docs")); toast("Dokumentet er slettet"); }
  });
  el.querySelector("[data-a=folder]").onchange = (e) => {
    const cur = getDoc(id); let v = e.target.value;
    if (v === "__ny") { v = (prompt("Navn på den nye mappe:") || "").trim().slice(0, 60); if (!v) { e.target.value = cur.folder || ""; return; } state.settings.docFolders = [...new Set([...(state.settings.docFolders || []), v])]; save("settings"); }
    cur.folder = v; refresh(cur); toast(v ? `Lagt i mappen "${v}"` : "Taget ud af mappen");
  };
  el.querySelector("[data-a=photos]").onchange = async (e) => {
    const cur = getDoc(id), files = [...e.target.files].slice(0, 12); if (!files.length) return;
    pill("Lægger billeder ind…");
    try { for (const f of files) { const url = await shrink(f); if (!cur.cover) cur.cover = { url, credit: "" }; else cur.sections.push({ kind: "image", title: "", image: { url, credit: "" } }); } cur.updatedAt = Date.now(); refresh(cur); }
    catch (err) { toast("Kunne ikke læse billedet: " + (err.message || err)); } finally { pill(""); e.target.value = ""; }
  };
  el.querySelector("[data-a=fix]").onsubmit = async (e) => {
    e.preventDefault(); const cur = getDoc(id), inp = e.target.fix, wish = inp.value.trim(); if (!wish) return;
    const btn = e.target.querySelector("button"); btn.disabled = inp.disabled = true;
    try {
      refresh(await reviseDoc(cur, wish, deps()));
      if (el.querySelector("[data-a=learn]").checked) saveLesson({ type: cur.type, docId: cur.id, laering: wish });
      inp.value = ""; toast("Rettet");
    } catch (err) { toast("Kunne ikke rette: " + (err.message || err)); } finally { pill(""); btn.disabled = inp.disabled = false; }
  };
  // Esc lukker kun dokumentet – ikke det, der ligger bagved
  escHandler = (e) => { if (e.key === "Escape") { e.preventDefault(); e.stopImmediatePropagation(); closeDoc(); } }; document.addEventListener("keydown", escHandler, true);
  el.querySelector(".doc-x").focus();
}

/** Gør et foto mindre (højst 1400 px, JPEG), så dokumentet ikke fylder for meget på enheden. */
export function shrink(file, max = 1400) {
  return new Promise((resolve, reject) => {
    const img = new Image(), url = URL.createObjectURL(file);
    img.onload = () => { const k = Math.min(1, max / Math.max(img.width, img.height)), c = document.createElement("canvas"); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url); resolve(c.toDataURL("image/jpeg", 0.82)); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("ukendt billedformat")); };
    img.src = url;
  });
}

// ---------- Siden "Dokumenter" ----------
let cur = { folder: "*", q: "" }, listening = false;
export function renderDocs(mount) {
  if (!listening) { listening = true; document.addEventListener("jarvis:docs", () => { const m = $("#docsPage"); if (m) renderDocs(m.parentElement); }); }
  const all = docs(), fs = folders();
  if (cur.folder !== "*" && cur.folder !== "" && !fs.includes(cur.folder)) cur.folder = "*";
  const q = cur.q.toLowerCase();
  const list = all.filter((d) => (cur.folder === "*" || (d.folder || "") === cur.folder) && (!q || `${d.title} ${d.subtitle} ${DOC_TYPES[d.type]?.label}`.toLowerCase().includes(q)));
  mount.innerHTML = `<div id="docsPage" class="docs-page">
    <header class="side-top docs-top"><h2>Dokumenter</h2>
      <div class="docs-find"><input id="docQ" type="search" placeholder="Søg" value="${esc(cur.q)}" aria-label="Søg i dokumenter"/><button class="btn sub sm" id="docNewFolder" type="button">${ic("folder", 17)} Ny mappe</button></div></header>
    <div class="doc-folders" role="tablist">
      <button type="button" class="${cur.folder === "*" ? "on" : ""}" data-f="*">Alle <span>${all.length}</span></button>
      ${fs.map((f) => `<button type="button" class="${cur.folder === f ? "on" : ""}" data-f="${esc(f)}">${esc(f)} <span>${all.filter((d) => d.folder === f).length}</span></button>`).join("")}
      ${all.some((d) => !d.folder) && fs.length ? `<button type="button" class="${cur.folder === "" ? "on" : ""}" data-f="">Uden mappe <span>${all.filter((d) => !d.folder).length}</span></button>` : ""}
    </div>
    <div class="doc-grid">${list.map((d) => docCardHtml(d)).join("") || `<div class="side-tom">${ic("file", 30)}<b>${all.length ? "Ingen dokumenter her" : "Dit første dokument"}</b><p>${all.length ? "Prøv en anden mappe eller et andet ord." : "Tryk på et forslag, eller skriv dit eget ønske i chatten."}</p>${all.length ? "" : `<div class="side-forslag">${["Lav en guide til ", "Lav et tilbud til ", "Lav en salgsopstilling for ", "Lav en opskrift på "].map((x) => `<button type="button" class="chip" data-oensk="${esc(x)}">${esc(x.trim())} …</button>`).join("")}</div>`}</div>`}</div></div>`;
  $$("[data-f]", mount).forEach((b) => (b.onclick = () => { cur.folder = b.dataset.f; renderDocs(mount); }));
  $("#docQ", mount).oninput = (e) => { cur.q = e.target.value; const pos = e.target.selectionStart; renderDocs(mount); const n = $("#docQ", mount); n.focus(); n.setSelectionRange(pos, pos); };
  $$("[data-oensk]", mount).forEach((b) => (b.onclick = () => document.dispatchEvent(new CustomEvent("jarvis-ask", { detail: b.dataset.oensk.trimEnd() + ": " }))));
  $("#docNewFolder", mount).onclick = () => { const v = (prompt("Navn på mappen:") || "").trim().slice(0, 60); if (!v) return; state.settings.docFolders = [...new Set([...(state.settings.docFolders || []), v])]; save("settings"); cur.folder = v; renderDocs(mount); };
}

/** Kaldes én gang ved start: fylder dokument-kort ind i chatten og lytter efter klik på dem overalt i appen. */
let inited = false;
export function fillDocSlots(root = document) {
  root.querySelectorAll?.("[data-doc-slot]").forEach((el) => { const d = getDoc(el.dataset.docSlot), stamp = d ? String(d.updatedAt) : "x"; if (el.dataset.at === stamp) return; el.dataset.at = stamp; el.innerHTML = docCardHtml(d, { compact: true }); });
}
export function initDocs() {
  if (inited) return; inited = true;
  document.addEventListener("click", (e) => { handleDocClick(e); });
  let queued = false;
  const run = () => { queued = false; fillDocSlots(); };
  new MutationObserver(() => { if (!queued) { queued = true; requestAnimationFrame(run); } }).observe(document.body, { childList: true, subtree: true });
  document.addEventListener("jarvis:docs", () => { document.querySelectorAll("[data-doc-slot]").forEach((el) => delete el.dataset.at); fillDocSlots(); });
  fillDocSlots();
}
