// Siden "Skriv": Jarvis skriver og designer et dokument, mens du taler – og gemmer det som PDF.
// · Tal eller skriv: "skriv et brev til udlejer om …", "tilføj et afsnit om priser", "gør indledningen kortere"
// · "Diktér": det du siger skrives ordret ("ny overskrift Priser", "punkt gratis fragt", "slet sidste sætning", "stop diktat")
// · Design: "gør det elegant", "brug blå", "lav en forside" · "Gem som PDF"
// Dokumentet gemmes under Dokumenter, mens du arbejder. Stemmen lytter videre imens (live-voice.js).
import { ic } from "./icons.js";
import { esc, generate, state } from "./core.js";
import { DESIGNS, docHtml } from "./docs.js";
import { register, queue } from "./live-voice.js";
import { partialAdds } from "./sketch.js";
import { applyWriteOps, blankDoc, dictate, docFileName, wantsToDesign, wantsWrite, writeIntent, writePrompt } from "./write.js";

export { wantsWrite };
const KEY = "jarvis_write_doc";   // id på det dokument, du er i gang med
let root = null, deps = { voiceTap: () => {}, voiceOn: () => false, stopVoice: () => {} };
let undo = [], dictating = false, pending = 0, lastChanged = -1, previewTimer = 0, statusText = "";
const q = queue();

const R = () => (root && root.isConnected ? root : (root = document.querySelector(".wrx")));
export const live = () => !!R();
register({ name: "skriv", live, hear: (t) => { hear(t); }, phase: () => micState(),
  vocab: () => "Vi skriver et dokument sammen. Skriv et brev til udlejeren om varmen. Tilføj et afsnit om priser, gør det kortere, mere formelt, ny overskrift, punktopstilling. Gem som PDF. Åbn i Design-studiet." });

// ---------- Dokumentet ----------
const D = () => import("./docs-ui.js");
let cur = null;
async function current() {
  if (cur) return cur;
  const { getDoc } = await D();
  let id = ""; try { id = localStorage.getItem(KEY) || ""; } catch {}
  cur = (id && getDoc(id)) || null;
  return cur || (cur = blankDoc());
}
async function store(doc) {
  cur = doc;
  if (!doc.sections.length && doc.title === "Nyt dokument") return;        // gem ikke helt tomme dokumenter
  const { saveDoc } = await D(); saveDoc(doc);
  try { localStorage.setItem(KEY, doc.id); } catch {}
}

// ---------- Side ----------
export function renderWrite(view, d = {}) {
  deps = { ...deps, ...d };
  view.innerHTML = `<section class="wrx" aria-label="Skriv">
    <header class="wr-top">
      <h2 id="wrTitle">Skriv</h2>
      <label class="wr-design">Design <select id="wrDesign">${Object.entries(DESIGNS).map(([k, v]) => `<option value="${k}">${esc(v.label)}</option>`).join("")}</select></label>
      <label class="wr-color" title="Farve"><input type="color" id="wrColor" value="#2563eb" aria-label="Farve"></label>
      <label class="chip-check"><input type="checkbox" id="wrCover"> Forside</label>
    </header>
    <div class="wr-bar">
      <button type="button" class="sk-mic" id="wrMic" aria-label="Tal til Jarvis">${ic("mic", 18)} <span>Tal</span></button>
      <button type="button" id="wrDict" title="Skriv ordret det, du siger">${ic("edit", 18)} Diktér</button>
      <span class="sk-status" id="wrStatus" role="status"></span>
      <span class="sk-spacer"></span>
      <button type="button" data-wr="undo" title="Fortryd" aria-label="Fortryd">${ic("undo", 18)}</button>
      <button type="button" data-wr="new" title="Nyt dokument" aria-label="Nyt dokument">${ic("plus", 18)}</button>
      <button type="button" data-wr="design" title="Åbn dokumentet i Design-studiet og design det frit som i Canva">${ic("image", 18)} Design</button>
      <button type="button" data-wr="pdf" class="wr-pdf">Gem som PDF</button>
    </div>
    <div class="wr-stage"><iframe id="wrFrame" class="wr-frame" title="Dokumentet" sandbox="allow-same-origin"></iframe><div class="sk-heard" id="wrHeard" aria-live="polite"></div></div>
    <form class="sk-say" id="wrForm"><input id="wrInput" autocomplete="off" placeholder="Sig eller skriv: skriv et brev til udlejer · tilføj et afsnit om priser · gør det elegant · gem som PDF"><button type="submit">Skriv</button></form>
    <p class="sk-hint muted">Tal bare løs – Jarvis skriver videre for hver sætning. Sig “diktér” for at få det skrevet ordret, og “gem som PDF”, når du er færdig.</p>
  </section>`;
  root = view.querySelector(".wrx");
  root.querySelector("#wrMic").onclick = () => deps.voiceTap();
  root.querySelector("#wrDict").onclick = () => hear(dictating ? "stop diktat" : "diktér", { quiet: true });
  root.querySelector("#wrForm").onsubmit = (e) => { e.preventDefault(); const i = root.querySelector("#wrInput"); const t = i.value.trim(); if (!t) return; i.value = ""; hear(t); };
  root.querySelector('[data-wr="undo"]').onclick = () => hear("fortryd", { quiet: true });
  root.querySelector('[data-wr="new"]').onclick = () => hear("nyt dokument", { quiet: true });
  root.querySelector('[data-wr="design"]').onclick = () => hear("åbn i design-studiet", { quiet: true });
  root.querySelector('[data-wr="pdf"]').onclick = () => hear("gem som pdf", { quiet: true });
  root.querySelector("#wrDesign").onchange = (e) => q(() => setDesign({ tema: e.target.value, farve: DESIGNS[e.target.value].accent }));
  root.querySelector("#wrColor").onchange = (e) => q(() => setDesign({ farve: e.target.value }));
  root.querySelector("#wrCover").onchange = (e) => q(() => setDesign({ forside: e.target.checked }));
  micState(); dictState(); setStatus(statusText);
  current().then(paint);
  return root;
}

export function micState() {
  const b = R()?.querySelector("#wrMic"); if (!b) return;
  const on = !!deps.voiceOn(); b.classList.toggle("on", on); b.querySelector("span").textContent = on ? "Lytter" : "Tal";
}
function dictState() {
  const b = R()?.querySelector("#wrDict"); if (!b) return;
  b.classList.toggle("on", dictating); b.innerHTML = `${ic("edit", 18)} ${dictating ? "Diktat <b>til</b>" : "Diktér"}`;
}
function setStatus(t) { statusText = t; const el = R()?.querySelector("#wrStatus"); if (el) el.textContent = t; }
let heardT = 0;
function showHeard(t) {
  clearTimeout(heardT); const el = R()?.querySelector("#wrHeard"); if (!el) return;
  el.textContent = t ? "“" + t + "”" : ""; el.classList.toggle("on", !!t);
  if (t) heardT = setTimeout(() => R()?.querySelector("#wrHeard")?.classList.remove("on"), 4000);
}

/** Vis dokumentet. Hopper ned til det afsnit, der lige er ændret, og blinker det kort. */
function paint(doc = cur, { soon = false } = {}) {
  if (!doc || !R()) return;
  const draw = () => {
    const f = R()?.querySelector("#wrFrame"); if (!f) return;
    const t = R().querySelector("#wrTitle"); if (t) t.textContent = doc.title || "Skriv";
    const sel = R().querySelector("#wrDesign"); if (sel) sel.value = doc.design?.tema || "klassisk";
    const col = R().querySelector("#wrColor"); if (col && doc.design?.farve) col.value = doc.design.farve;
    const cov = R().querySelector("#wrCover"); if (cov) cov.checked = !!doc.design?.forside;
    const html = doc.sections.length || doc.title !== "Nyt dokument" ? docHtml(doc)
      : `<!doctype html><html><body style="font:17px/1.5 -apple-system,Segoe UI,Arial,sans-serif;color:#667;display:grid;place-items:center;height:90vh;text-align:center;padding:20px">Sig fx “skriv et brev til udlejeren om varmen”<br>eller “diktér”, og tal bare løs.</body></html>`;
    const flash = lastChanged >= 0 ? `<style>#s${lastChanged}{animation:wrFlash 1.6s ease-out}@keyframes wrFlash{0%{background:#fff3b0}100%{background:transparent}}</style><script>addEventListener("load",function(){var e=document.getElementById("s${lastChanged}");if(e)e.scrollIntoView({block:"center"})})<\/script>` : "";
    f.dataset.sections = String(doc.sections.length);
    f.srcdoc = html.replace("</body>", flash + "</body>");
  };
  clearTimeout(previewTimer);
  if (soon) previewTimer = setTimeout(draw, 350); else draw();
}

// ---------- Det René siger ----------
/** Én sætning ind (tale eller tekst). Køres i rækkefølge; kalderen venter ikke. */

async function toDesign(doc) {
  if (!doc?.sections?.length && !doc?.title) return setStatus("Skriv noget først – så laver jeg det om til et design");
  const G = await import("./grafik-ui.js");
  const d = G.fromDoc(doc);
  G.openDesign(d, { status: `“${doc.title}” er nu et design på ${d.pages.length} ${d.pages.length > 1 ? "sider" : "side"} – flyt, ret og pynt som i Canva` });
  setStatus("Åbnet i Design-studiet");
  deps.go?.("grafik");
}

export function hear(text, { quiet = false } = {}) {
  const t = String(text || "").trim(); if (!t) return Promise.resolve();
  if (!quiet) showHeard(t);
  pending++; setStatus(pending > 1 ? `Skriver … (${pending - 1} i kø)` : "Skriver …");
  return q(async () => { try { await act(t); } catch (e) { setStatus("Fejl: " + (e.message || e)); } finally { pending--; if (!pending && /^Skriver/.test(statusText)) setStatus(""); } });
}

async function act(text) {
  const doc = await current();
  if (wantsToDesign(text)) return toDesign(doc);
  const it = writeIntent(text, { dictating });
  if (it.mode === "none") return;
  if (it.mode === "stop") { deps.stopVoice?.(); return setStatus("Stoppet. Tryk Tal for at fortsætte."); }
  if (it.mode === "undo") { const prev = undo.pop(); if (!prev) return setStatus("Intet at fortryde"); lastChanged = -1; await store(prev); paint(prev); return setStatus("Fortrudt"); }
  if (it.mode === "new") { undo.push(doc); cur = blankDoc(); try { localStorage.removeItem(KEY); } catch {} lastChanged = -1; paint(cur); return setStatus("Nyt dokument – sig hvad jeg skal skrive"); }
  if (it.mode === "pdf") return pdf(doc);
  if (it.mode === "design") return setDesign({ tema: it.tema, farve: DESIGNS[it.tema].accent });
  if (it.mode === "dictate-off") { dictating = false; dictState(); return setStatus("Diktat slået fra – nu formulerer Jarvis selv"); }
  if (it.mode === "dictate-on" || it.mode === "dictate") {
    if (it.mode === "dictate-on") { dictating = true; dictState(); setStatus("Diktat: det du siger, skrives ordret. Sig “stop diktat” for at slutte."); }
    if (!it.rest) return;
    undo.push(doc);
    const next = dictate(doc, it.rest);
    if (next.title === "Nyt dokument" && next.sections.length) next.title = "Diktat " + new Date().toLocaleDateString("da-DK", { day: "numeric", month: "short" });
    lastChanged = next.sections.length - 1; await store(next); paint(next);
    return;
  }
  // Skriv: AI'en formulerer og bygger videre. Nye afsnit vises, mens den skriver.
  let raw = "", shown = 0;
  const onToken = (full) => {
    const adds = partialAdds(full); if (adds.length <= shown) return;
    shown = adds.length;
    const r = applyWriteOps(doc, { add: adds });
    lastChanged = r.added.at(-1) ?? -1; paint(r.doc, { soon: true });
  };
  try { raw = await generate(writePrompt(doc, text), { json: true, temperature: 0.5, max_tokens: 3000, onToken }); }
  catch (e) { paint(doc); return setStatus("AI'en svarede ikke: " + (e.message || e)); }
  const a = String(raw).indexOf("{"), b = String(raw).lastIndexOf("}");
  let ops = null; try { ops = JSON.parse(String(raw).slice(a, b + 1)); } catch {}
  if (!ops) { paint(doc); return setStatus("Jeg forstod ikke svaret – sig det gerne igen"); }
  undo.push(doc); if (undo.length > 30) undo.shift();
  const r = applyWriteOps(doc, ops);
  lastChanged = r.added.at(-1) ?? r.changed.at(-1) ?? -1;
  await store(r.doc); paint(r.doc);
  setStatus(r.added.length ? `Skrevet: ${r.added.length} ${r.added.length > 1 ? "nye afsnit" : "nyt afsnit"}` : r.changed.length ? "Rettet" : "Opdateret");
  images(r.doc);
}

/** Forsidebillede og billeder i afsnit (gratis fotos fra Wikimedia), når AI'en har foreslået søgeord. */
async function images(doc) {
  const jobs = [];
  if (doc.coverQuery && !doc.cover) jobs.push([doc, "cover", doc.coverQuery]);
  for (const s of doc.sections) if (s.imageQuery && !s.image && jobs.length < 4) jobs.push([s, "image", s.imageQuery]);
  if (!jobs.length) return;
  const { findImage } = await import("./docs-make.js");
  let got = 0;
  await Promise.all(jobs.map(async ([obj, key, query]) => { const im = await findImage(query); if (im) { obj[key] = im; got++; } }));
  if (got && cur === doc) { await store(doc); paint(doc); }
}

async function setDesign(patch) {
  const doc = await current();
  undo.push(doc);
  const next = { ...doc, design: { ...(doc.design || { tema: "klassisk", farve: DESIGNS.klassisk.accent }), ...patch }, updatedAt: Date.now() };
  lastChanged = -1; await store(next); paint(next);
  setStatus(`Design: ${DESIGNS[next.design.tema]?.label || ""}`);
}

async function pdf(doc) {
  if (!doc.sections.length) return setStatus("Der er ikke skrevet noget endnu");
  await store(doc);
  const { printDoc } = await D();
  printDoc(doc);
  setStatus(`PDF: vælg “Gem som PDF” i udskriftsvinduet (${docFileName(doc)}.pdf). Dokumentet ligger også under Dokumenter.`);
}

/** Til test og fejlfinding. */
export const snapshot = () => ({ doc: cur, dictating, pending });
