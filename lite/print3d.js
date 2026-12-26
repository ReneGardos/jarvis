// 3D-værkstedet: beskriv en ting i chatten, se den blive bygget på din egen printplade, tryk på en del og ret den, og hent filen til printeren.
// Reglerne ligger i print3d-core.js, scenen i print3d-view.js, formerne i form3d.js. Foto → relief, lysbillede og silhuet i print3d-geo.js.
import { $, aiReady, download, esc, friendlyError, generate, save, state, stopGenerating, toast, uid } from "./core.js";
import { ic } from "./icons.js";
import { attach, checkForm, cleanForm, loose, threeMF } from "./form3d.js";
import { FARVE, dimsOf, editForm, formFromWords, formPrompt, parseForm, partialForm, polishNote, printAsk, scaleForm, sizeForm, textIn, wantsForm } from "./form3d-ord.js";
import { FORMS, formOf } from "./form3d-lib.js";
import { fineMesh, letterField, meshOf } from "./form3d-view.js";
import { parseMaal } from "./maal.js";
import { queue as voiceQueue, register as registerVoice } from "./live-voice.js";
import * as C from "./print3d-core.js";

const W = () => (state.settings.print3d ||= {}), gem = () => save("settings");
const FANER = [["chat", "Chat", "chat"], ["dele", "Dele", "layers"], ["maal", "Mål", "ruler"], ["print", "Print", "box"], ["samling", "Samling", "grid"]];
const FOTO = { relief: ["Relief", "Billedet som en plade med højder"], litho: ["Lysbillede", "Hold det op mod lys, så ses billedet"], silhuet: ["Silhuet", "Logo, tegning eller kageform"] };
const FOTO_STD = { relief: { width: 100, depth: 3, base: 1.2, res: 200 }, litho: { width: 100, depth: 2.4, base: 0.8, res: 240, frame: 4 }, silhuet: { width: 80, height: 5, thr: 50, res: 200 } };
const FINT = 170, plads = () => W().hist || (W().hist = []);
let host = null, stage = null, valgt = [], net = null, info = null, travl = 0, vedh = null, deps = {}, stil = "", retry = null, tryk = 0;

// ---------- Tilstand: modellen, historik og samtalen ----------
const nu = () => W().doc || null, spec = () => (nu()?.type === "form" ? nu().spec : null);
function ryddeGammelt() { // den gamle side gemte klodser i wordParts og alle felter løst
  const s = W(); if (s.v === 2) return; const parts = C.fraGammel(s.wordParts), doc = parts.length ? { id: uid(), navn: s.wordName || "Model", type: "form", spec: { navn: s.wordName || "Model", parts } } : null;
  const ny = { v: 2, fane: "chat", setup: { ...C.STD, material: C.MATERIALER[s.material] ? s.material : "PLA", infill: Number(s.infill) >= 0 ? Number(s.infill) : C.STD.infill }, doc, hist: doc ? [doc] : [], hi: 0, chat: [], lib: s.lib || [] }; for (const k of Object.keys(s)) delete s[k]; Object.assign(s, ny); gem();
}
/** Vis en ny udgave af modellen og husk den gamle, så den kan fortrydes. */
function skift(doc, { husk = true, grow = false, vælg = null, fit = false } = {}) {
  const s = W(); if (doc?.type === "form") { doc = { ...doc, spec: { ...doc.spec, live: undefined } }; } s.doc = doc; if (husk) { s.hist = [...plads().slice(0, (s.hi ?? -1) + 1), doc].slice(-30); s.hi = s.hist.length - 1; } gem();
  if (vælg) valgt = vælg.filter((i) => spec()?.parts[i]); else if (!spec()) valgt = []; else valgt = valgt.filter((i) => spec().parts[i]); return tegn({ grow, fit });
}
const skiftSpec = (sp, o) => skift({ ...(nu()?.type === "form" ? nu() : { id: uid() }), type: "form", navn: o?.navn || (nu()?.type === "form" ? nu().navn : sp.navn) || "Model", spec: sp }, o);
/** Rettet i hånden: skabelonens felter passer ikke længere. */
const ret = (sp, o) => { const { skab, ...r } = sp; return skiftSpec(r, o); };
function fortryd(d) { const s = W(), i = (s.hi ?? 0) + d; if (!plads()[i]) return; s.hi = i; s.doc = s.hist[i]; valgt = []; gem(); tegn({}); }
function sig(r, t, x = {}) { const s = W(), m = { id: uid(), r, t, ...x }; s.chat = [...(s.chat || []), m].slice(-60); gem(); visChat(); return m; }

// ---------- Fra model til net ----------
let billeder = new Map();
const hentBillede = (url) => billeder.get(url) || (billeder.set(url, new Promise((ok, no) => { const im = new Image(); im.onload = () => ok(im); im.onerror = () => no(new Error("Billedet kunne ikke læses")); im.src = url; })), billeder.get(url));
const fotoNet = new WeakMap();
async function netAf(doc) {
  if (doc.type === "form") return meshOf(doc.spec, doc.spec.live ? 44 : 72, letterField); if (fotoNet.has(doc)) return fotoNet.get(doc);
  const G = await import("./print3d-geo.js"); let m, farve = "#8fb7d6";
  if (doc.type === "hus") {
    const [{ mesh3d }, { roofGroups }] = await Promise.all([import("./cad.js"), import("./ejendom.js")]), cm = state.settings.cadModel; if (!cm?.walls?.length) throw new Error("Tegn eller hent et hus i Tegning først"); const k = doc.skala || 100;
    // vægge og gulv for hele huset, ét tag pr. bygningsdel, udhuse som klodser og en bundplade under det hele
    const parts = [G.houseMesh(mesh3d({ ...cm, roof: { type: "flat", overhang: 0 } }), { scale: k, groups: ["wall", "slab"], base: false }), ...roofGroups(cm).map((g) => G.houseMesh(mesh3d(g), { scale: k, groups: ["roof"], base: false }))];
    for (const u of cm.site?.udhuse || []) { const xs = u.pts.map((p) => p[0] / k), ys = u.pts.map((p) => p[1] / k); parts.push(G.box(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys), (/carport/i.test(u.type) ? 2300 : 2400) / k, [Math.min(...xs), Math.min(...ys), 2])); }
    const all = G.merge(...parts), bb = G.bbox(all); m = G.merge(all, G.box(bb.size[0] + 6, bb.size[1] + 6, 2, [bb.min[0] - 3, bb.min[1] - 3, 0])); farve = "#e9d9bd";
  } else {
    const f = doc.foto, im = await hentBillede(doc.img), r = Math.min(1, f.res / Math.max(im.width, im.height)), w = Math.max(8, Math.round(im.width * r)), h = Math.max(8, Math.round(im.height * r)), c = document.createElement("canvas"); c.width = w; c.height = h; const x = c.getContext("2d"); x.fillStyle = "#fff"; x.fillRect(0, 0, w, h); x.drawImage(im, 0, 0, w, h);
    const g = G.blur(G.toGray(x.getImageData(0, 0, w, h).data, w, h), w, h, 1);
    if (f.mode === "silhuet") { const mask = G.largestBlob(G.maskFrom(g, w, h, f.thr / 100, f.invert), w, h); if (!mask.some(Boolean)) throw new Error("Jeg fandt ingen figur i billedet. Prøv at ændre tærsklen, eller byt om på lys og mørk under Mål."); m = G.extrudeMask(mask, w, h, { widthMm: f.width, height: f.height }); }
    else { m = G.heightmapSolid(g, w, h, { widthMm: f.width, depth: f.depth, base: f.base, invert: f.invert, frame: f.mode === "litho" ? f.frame : 0 }); if (f.mode === "litho") farve = "#f4f1ea"; }
  }
  m = C.samlNet(m, doc.farve || farve); fotoNet.set(doc, m); return m;
}
let runde = 0;
async function tegn({ grow = false, fit = false } = {}) {
  const doc = nu(), n = ++runde; if (!host?.isConnected) return; const forside = $("#p3Tom", host); if (forside) forside.hidden = !!doc;
  if (!doc) { net = info = null; stage?.set(null); if (stage) stage.spøg(null); visAlt(); return; }
  let m; try { m = await netAf(doc); } catch (e) { besked(e.message); return; } if (n !== runde || !host?.isConnected) return; if (!m) { besked("Den form kunne ikke bygges. Fortryd, eller sig det på en anden måde."); return; }
  vis(m, { grow, fit }); if (doc.type === "form" && !doc.spec.live) { clearTimeout(tryk); tryk = setTimeout(async () => { const f = await fineMesh(doc.spec, 140); if (f && nu() === doc && host?.isConnected) vis(f, { fin: true }); }, 260); }
}
function vis(m, { grow = false, fit = false, fin = false } = {}) {
  net = m; const S = C.setupOf(W().setup); info = C.printInfo(m, W().setup, spec() || {}); if (stage) { stage.lagH(S.mm); stage.bed(S.bed, S.navn, info.fits); stage.set(m, { grow, fit }); stage.vælg(valgt); hulSpøg(); $("#p3View", host).dataset.ready = String(m.tri.length / 3); if (fin) $("#p3View", host).dataset.fine = "1"; else delete $("#p3View", host).dataset.fine; } visAlt();
}
/** Et valgt hul har ingen flade at lyse op – vis det som en gennemsigtig form. */
function hulSpøg() {
  const sp = spec(), ids = valgt.filter((i) => sp?.parts[i]?.cut); if (!stage || !net || !ids.length) return stage?.spøg(null); const h = Math.max(...net.size) * 1.25, parts = ids.map((i) => ({ ...sp.parts[i], cut: undefined, blend: undefined, ...(sp.parts[i].h ? { h: Math.min(sp.parts[i].h, h) } : {}) })), g = meshOf({ ...sp, parts }, 40, letterField); if (g) stage.spøg(g, [0, 1, 2].map((k) => g.shift[k] - net.shift[k]));
}
const besked = (t) => { const el = $("#p3Msg", host); if (el) { el.textContent = t || ""; el.hidden = !t; } };

// ---------- Chatten ----------
const koe = voiceQueue();
/** Én sætning fra feltet, en knap eller stemmen. */
export const hoer = (t, img = null) => koe(() => tag(String(t || "").trim(), img));
const faerdig = (tekst, x = {}) => sig("j", tekst, { doc: W().hi, ...x });
const fakta = () => (info ? `${info.size.map((v) => String(+(v / 10).toFixed(1)).replace(".", ",")).join(" × ")} cm, ${info.gram} g, ca. ${C.tidT(info.minutes)}` : "");
async function tag(t, img) {
  if (!t && !img) return; if (!host?.isConnected) return; besked(""); sig("u", t || "Byg det her", img ? { img: img.lille } : {}); retry = null;
  try { await (img ? medFoto(t, img) : udfoer(t)); } catch (e) { travl = 0; if (e?.code === "stopped") faerdig("Stoppet."); else { retry = [t, img]; sig("j", friendlyError(e) || "Det gik galt. Prøv igen.", { fejl: true }); } } finally { travl = 0; stil = ""; visChat(); }
}
async function udfoer(t) {
  const sp = spec(), kort = t.replace(/[.!]+$/, "");
  if (/^(?:fortryd|gå tilbage|nej,? tilbage)$/i.test(kort)) { fortryd(-1); return void faerdig("Så er vi et skridt tilbage."); } if (/^(?:gendan|annullér fortryd|frem igen)$/i.test(kort)) { fortryd(1); return void faerdig("Så er den der igen."); }
  if (/^(?:start forfra|ryd (?:pladen|det hele)|ny model|slet modellen)$/i.test(kort)) { valgt = []; skift(null); return void faerdig("Pladen er ryddet. Hvad skal vi lave?"); }
  const fil = printAsk(kort); if (fil && nu()) return hentFil(fil);
  if (/^(?:vend|læg|drej) (?:den|modellen)(?: så den| på)? ?(?:er )?(?:bedst|nemmest|rigtigt|smartest)|uden støtte$/i.test(kort) && sp) return loes("vend");
  if (/^gør den (?:mindre )?så den passer/i.test(kort) && sp) return loes("passer");
  if (!C.erNy(kort) || C.erSpoerg(t)) {
    if (nu() && nu().type !== "form") { const f = retFoto(kort); if (f) return void faerdig(f); }
    if (sp && !C.erSpoerg(t)) {
      const h = C.lavHul(sp, kort, valgt); if (h) { if (h.spec) await ret(h.spec, { vælg: [] }); return void faerdig(h.tekst + (h.spec ? "." : "")); }
      const r = C.retDel(sp, kort, valgt) || editForm(sp, /^skriv mit navn/i.test(kort) ? `skriv ${navnet()} på den` : kort); if (r) { await ret(r.spec, { vælg: r.valgt || valgt }); return void faerdig(`${r.tekst}. ${/cm|mm|større|mindre/i.test(r.tekst) ? fakta() + "." : ""}`.trim()); }
    }
    if (C.erSpoerg(t)) { const a = C.svarSelv(t, info); if (a) return void faerdig(a); return svarAI(t); }
    if (sp) return retAI(kort);
  }
  return ny(kort);
}
const navnet = () => String(state.settings.profile?.navn || state.settings.name || "René").split(" ")[0];
const krav = () => { if (!aiReady()) throw new Error("AI'en er ikke klar. Vælg Server under Indstillinger."); };
async function svarAI(t) {
  krav(); travl = 1; stil = "Tænker"; const m = sig("j", "", { live: true }); let sidst = 0;
  try { const a = await generate(C.svarPrompt(t, info, nu() && { ...spec(), navn: nu().navn }), { temperature: 0.3, max_tokens: 400, onToken: (f) => { m.t = f; if (performance.now() - sidst > 120) { sidst = performance.now(); visChat(); } } }); m.t = a || "Det ved jeg ikke."; } catch (e) { W().chat = W().chat.filter((x) => x !== m); throw e; } delete m.live; gem(); visChat();
}
/** Spørg AI'en om en form. En ny model vokser frem på pladen, mens den bliver bygget. */
async function form(sp, said, { note = "", img = null } = {}) {
  krav(); let n = 0, sidst = 0; const msgs = formPrompt(sp, said, { note: [C.noteTil(W().setup, sp, valgt), note].filter(Boolean).join("\n") }); if (img) msgs[1].content = [{ type: "text", text: msgs[1].content + "\nBilledet viser tingen. Genskab den, så den ligner: samme form, forhold og farver. Gæt på realistiske mål, hvis der ikke står nogen." }, { type: "image_url", image_url: { url: img } }];
  const ask = () => generate(msgs, { json: true, temperature: sp ? 0.2 : 0.35, max_tokens: sp ? 2600 : 3800, onToken: (full) => { if (sp) return; const l = partialForm(full), now = performance.now(); if (l.length <= n || now - sidst < 650 || !l.some((p) => !p.cut)) return; n = l.length; sidst = now; stil = `Bygger, ${n} dele`; visChat(); W().doc = { id: "live", navn: "Bygger …", type: "form", spec: { navn: "", parts: l, live: true } }; valgt = []; tegn({ grow: n < 5 }); } });
  let r = parseForm(await ask(), sp, said); if (!r) { n = 0; r = parseForm(await ask(), sp, said); } if (!r) return null; const m = meshOf(r.spec, 64, letterField); if (!m) return null; const c = checkForm(m); if (c.pieces > (r.spec.pieces || 1)) { const a = attach(r.spec, letterField); if (a.moved.length) r.spec = { ...r.spec, parts: a.parts }; } return r;
}
async function ny(t, img = null) {
  const w = wantsForm(t) || wantsForm(`lav en 3d-model af ${t.replace(/^(?:kan du |vil du |jeg vil gerne have |lave? |byg |design |print )+/i, "")}`), før = nu(); valgt = [];
  let klar = img ? null : formFromWords(w); const tekst = w ? textIn(w.said) : "";
  if (klar) {
    if (tekst) klar = editForm(klar, `skriv ${tekst} på den`)?.spec || klar; await skiftSpec(klar, { navn: klar.navn, grow: true, vælg: [], fit: true }); const rest = tekst ? "" : w.rest.replace(/^(?:til|som|i) .*/, "").trim(); faerdig(`${klar.navn} er klar: ${fakta()}.${klar.note ? " " + klar.note : ""}`); if (rest) return retAI(`${rest} (modellen er lige lavet; tilføj eller ret kun det)`); return;
  }
  travl = 1; stil = "Finder formen"; visChat(); let r; const tilbage = () => { if (W().doc?.id === "live") { W().doc = før; tegn({}); } };
  try { r = await form(null, (img ? t : w?.what || t) + (tekst ? ` (med teksten "${tekst}")` : ""), { img }); } catch (e) { tilbage(); throw e; }
  if (!r) { tilbage(); return void sig("j", "Den fik jeg ikke formet. Beskriv den gerne med lidt flere ord: hvad er det, hvor stor er den, og hvad skal den bruges til?", { fejl: true }); }
  const M = parseMaal(w?.what || t), sp = M.h || M.w || M.d || M.one || M.list.length === 3 ? sizeForm(r.spec, M) : r.spec; if (W().doc?.id === "live") W().doc = før; await skift({ id: uid(), type: "form", navn: sp.navn, spec: sp }, { vælg: [], fit: true }); faerdig(`${r.svar || sp.navn + " er klar"}${/[.!?]$/.test(r.svar) ? "" : "."} ${fakta()}.`);
  // anden runde: Jarvis ser sin egen model efter og gør den mere detaljeret
  const d = nu(); stil = "Finpudser"; visChat(); try { const c = checkForm(meshOf(sp, 64, letterField)), b = await form(sp, w?.what || t, { note: polishNote(c), img }); if (b && nu() === d) { const m = meshOf(b.spec, 64, letterField), y = m && checkForm(m); if (y && y.pieces <= Math.max(1, c.pieces) && !y.open) { await skift({ ...d, spec: b.spec }, {}); faerdig("Jeg har finpudset detaljerne. Synes du bedre om den første, så tryk Fortryd."); } } } catch (e) { if (e?.code === "stopped") throw e; console.warn("3D: finpuds", e); }
}
async function retAI(t) {
  const sp = spec(); travl = 1; stil = "Retter modellen"; visChat(); const r = await form(sp, t); if (!r) return void sig("j", "Det fik jeg ikke lavet om til en ændring. Prøv at nævne delen, fx “gør hjulene større”, eller tryk på den i modellen først.", { fejl: true });
  if (spec() !== sp) return; await (r.spec.ai && r.spec.navn !== sp.navn ? skift({ id: uid(), type: "form", navn: r.spec.navn, spec: r.spec }, { vælg: [], fit: true }) : ret(r.spec, {})); faerdig(`${r.svar || "Rettet"}${/[.!?]$/.test(r.svar) ? "" : "."}`);
}
async function medFoto(t, img) {
  const m = /relief/i.test(t) ? "relief" : /litho|lysbillede|lampe|mod lyset/i.test(t) ? "litho" : /silhuet|logo|kageform|udstikker|klip.* ud|skilt/i.test(t) ? "silhuet" : ""; if (!m) return ny(t || "tingen på billedet", img.stor);
  await skift({ id: uid(), type: "foto", navn: FOTO[m][0], img: img.stor, foto: { mode: m, ...FOTO_STD[m] } }, { grow: true, vælg: [], fit: true }); const x = retFoto(t); faerdig(`${FOTO[m][0]} er klar: ${fakta()}. ${m === "litho" ? "Print den stående i hvid PLA med 100 % fyld." : "Ret målene under Mål."}${x ? " " + x : ""}`);
}
/** Ret et relief, lysbillede, en silhuet eller huset med ord. */
function retFoto(t) {
  const d = nu(); if (!d || d.type === "form") return ""; const M = parseMaal(t); if (d.type === "hus") { const k = /1 ?(?::|til) ?(\d+)/.exec(t)?.[1]; if (k) { skift({ ...d, skala: Math.min(500, Math.max(20, +k)) }); return `Nu i 1:${k}.`; } return ""; }
  const f = { ...d.foto }, tyk = f.mode === "silhuet" ? "height" : "depth"; let s = ""; if (/byt om|omvendt|invert/i.test(t)) { f.invert = !f.invert; s = "Lys og mørk er byttet om."; } else if (/tykkere|højere|dybere|tydeligere/i.test(t)) { f[tyk] = +(f[tyk] * 1.4).toFixed(1); s = `Nu ${C.mm(f[tyk])} højt.`; } else if (/tyndere|lavere|fladere/i.test(t)) { f[tyk] = Math.max(0.4, +(f[tyk] / 1.4).toFixed(1)); s = `Nu ${C.mm(f[tyk])} højt.`; } else if (/(?:større|mindre)$/i.test(t)) { f.width = Math.min(300, Math.max(10, Math.round(f.width * (/større/i.test(t) ? 1.25 : 0.8)))); s = `Nu ${C.mm(f.width)} bred.`; } else if (M.w || M.one) { f.width = Math.min(300, Math.max(10, M.w || M.one)); s = `Nu ${C.mm(f.width)} bred.`; } if (s) skift({ ...d, foto: f }); return s;
}
/** Løsningerne på printtjekket. */
async function loes(k) {
  const sp = spec(); if (!sp) return;
  if (k === "fod") { const e = editForm(sp, "sæt en fod på"); if (e) { await ret(e.spec, {}); faerdig("Nu har den en fod at stå på."); } }
  if (k === "passer") { await ret(C.saaDenPasser(sp, info.size, info.S.bed), { fit: true }); faerdig(`Nu passer den på printeren: ${fakta()}.`); }
  if (k === "saml") { const a = attach(sp, letterField); if (a.moved.length) { await ret({ ...sp, parts: a.parts }, {}); faerdig(`Flyttet, så det hænger sammen: ${a.moved.join(", ")}.`); } else faerdig("Jeg kunne ikke samle dem selv. Tryk på den løse del, og træk den på plads."); }
  if (k === "vend") { const b = C.bedstVend(net, sp.turn); if (b.bedre) { await skiftSpec({ ...sp, turn: b.turn }, { fit: true }); faerdig(info.support ? "Vendt til den side, der kræver mindst støtte. Der skal stadig lidt støtte til." : "Vendt, så den kan printes uden støtte."); } else faerdig("Den ligger allerede bedst, som den er."); }
}

// ---------- Filer, billeder og samling ----------
const filnavn = () => (nu()?.navn || "model").replace(/[^\p{L}\d _-]/gu, "").trim().replace(/\s+/g, "-").toLowerCase() || "model";
async function hentFil(as) {
  const d = nu(); if (!d) return; besked("Gør filen klar …"); try {
    const m = d.type === "form" ? (await fineMesh(d.spec, FINT)) || net : net; let blob, navn = `${filnavn()}.${as}`; if (as === "stl") { const G = await import("./print3d-geo.js"); blob = new Blob([G.toBinarySTL(loose(m), d.navn)], { type: "model/stl" }); } else { const { makeZip, packFiles } = await import("./zip.js"); blob = new Blob([makeZip(await packFiles(threeMF(m, d.navn)))], { type: "model/3mf" }); }
    const f = new File([blob], navn, { type: blob.type }); besked(""); if (matchMedia("(pointer: coarse)").matches && navigator.canShare?.({ files: [f] })) { try { await navigator.share({ files: [f], title: d.navn }); return; } catch (e) { if (e?.name === "AbortError") return; } }
    download(navn, blob, blob.type); faerdig(`${navn} er hentet. Åbn den i ${as === "3mf" ? "Bambu Studio, PrusaSlicer eller Cura – farverne er med" : "dit printprogram"}.`);
  } catch (e) { besked("Filen kunne ikke laves: " + e.message); }
}
function gemModel() { const d = nu(), s = W(); if (!d || d.id === "live") return; const old = (s.lib || []).find((x) => x.id === d.id), x = { ...d, billede: stage?.billede(220) || old?.billede || "", dato: Date.now() }; s.lib = [x, ...(s.lib || []).filter((q) => q.id !== d.id)].slice(0, 40); gem(); toast(old ? "Opdateret i din samling" : "Gemt i din samling"); visFane(); visTop(); }
async function vælgFoto(file) { if (!file) return; if (!file.type.startsWith("image/")) return toast("Vælg et billede"); try { const u = URL.createObjectURL(file), im = await hentBillede(u), lav = (px, q) => { const r = Math.min(1, px / Math.max(im.width, im.height)), c = document.createElement("canvas"); c.width = Math.round(im.width * r); c.height = Math.round(im.height * r); const x = c.getContext("2d"); x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height); x.drawImage(im, 0, 0, c.width, c.height); return c.toDataURL("image/jpeg", q); }; vedh = { stor: lav(720, 0.8), lille: lav(180, 0.72) }; billeder.delete(u); URL.revokeObjectURL(u); fane("chat"); visVedh(); } catch (e) { toast(e.message); } }

// ---------- Siden ----------
export function renderPrint3d(h, d = {}) {
  host = h; deps = d; ryddeGammelt(); const s = W(); valgt = []; net = info = null; vedh = null; travl = 0; if (s.doc?.id === "live") s.doc = s.hist?.[s.hi] || null; for (const m of s.chat || []) delete m.live;
  h.innerHTML = `<div class="p3-app" data-fane="${s.fane || "chat"}">
    <section class="p3-stage" aria-label="Modellen">
      <div class="p3-top"><button type="button" class="p3-navn" id="p3Navn" title="Omdøb"><b></b><small id="p3Stats"></small></button>
        <div class="p3-tk"><button type="button" class="p3-ib" data-a="fortryd" aria-label="Fortryd">${SVG.fortryd}</button><button type="button" class="p3-ib" data-a="gendan" aria-label="Gendan">${SVG.gendan}</button><button type="button" class="p3-ib" data-a="gem" aria-label="Gem i din samling">${SVG.gem}</button><button type="button" class="p3-hent" data-a="hent">${ic("down", 18)}<span>Hent fil</span></button></div></div>
      <div id="p3View" class="p3-view"></div>
      <div class="p3-tom" id="p3Tom" ${s.doc ? "hidden" : ""}><h2>Hvad skal vi printe?</h2><p>Beskriv tingen, eller tag et billede af den.</p><div class="p3-tomk"></div></div>
      <p class="p3-msg" id="p3Msg" role="status" hidden></p>
      <div class="p3-valgt" id="p3Valgt" hidden></div>
      <div class="p3-lag" id="p3Lag" hidden><button type="button" class="p3-ib" data-a="spil" aria-label="Afspil printet">${SVG.spil}</button><input type="range" id="p3LagR" min="1" max="100" value="100" aria-label="Lag"><output id="p3LagT"></output></div>
      <div class="p3-bund"><div class="p3-seg" role="group" aria-label="Visning"><button type="button" data-vis="farver" aria-pressed="true">Model</button><button type="button" data-vis="støtte" aria-pressed="false">Støtte</button><button type="button" data-vis="lag" aria-pressed="false">Lag</button></div>
        <div class="p3-kik"><button type="button" class="p3-ib" data-a="maal" aria-label="Vis mål" aria-pressed="true">${ic("ruler", 19)}</button><details class="p3-syn"><summary class="p3-ib" aria-label="Se fra">${ic("cube", 19)}</summary><div>${[["skraa", "Skråt"], ["for", "Forfra"], ["side", "Fra siden"], ["bag", "Bagfra"], ["top", "Oppefra"], ["under", "Nedefra"]].map(([k, l]) => `<button type="button" data-syn="${k}">${l}</button>`).join("")}</div></details></div></div>
    </section>
    <aside class="p3-panel" aria-label="Værktøj"><div class="p3-greb" id="p3Greb" role="separator" aria-orientation="horizontal" aria-label="Træk for at give modellen mere eller mindre plads" tabindex="0"></div>
      <div class="p3-faner" role="tablist">${FANER.map(([k, l, i]) => `<button type="button" role="tab" data-fane="${k}" aria-selected="${k === (s.fane || "chat")}">${ic(i, 18)}<span>${l}</span></button>`).join("")}</div>
      <div class="p3-rude" id="p3Rude" role="tabpanel"></div>
      <form class="p3-skriv" id="p3WordsForm"><div class="p3-vedh" id="p3Vedh" hidden></div><div class="p3-felt"><button type="button" class="p3-ib" data-a="foto" aria-label="Tilføj billede">${ic("image", 20)}</button><textarea id="p3Words" rows="1" placeholder="Beskriv eller ret modellen" autocomplete="off" enterkeyhint="send"></textarea><button type="button" class="p3-ib" data-a="tal" aria-label="Tal">${ic("mic", 20)}</button><button type="submit" class="p3-send" aria-label="Send">${ic("send", 18)}</button></div></form>
    </aside><input type="file" id="p3File" accept="image/*" hidden></div>`;
  const app = h.firstElementChild; plac(app); bind(app); visAlt(); start(app); tegn({ grow: true });
}
const svg = (d) => `<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const SVG = { fortryd: svg('<path d="M9 7L4 12l5 5"/><path d="M4 12h10a6 6 0 0 1 0 12" transform="translate(0 -4)"/>'), gendan: svg('<path d="M15 7l5 5-5 5"/><path d="M20 12H10a6 6 0 0 0 0 12" transform="translate(0 -4)"/>'), gem: svg('<path d="M6 4h12v16l-6-4.5L6 20z"/>'), spil: svg('<path d="M8 5l11 7-11 7z" fill="currentColor"/>'), pause: svg('<path d="M8 5v14M16 5v14" stroke-width="3"/>'), luk: svg('<path d="M6 6l12 12M18 6L6 18"/>'), slet: svg('<path d="M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13"/>'), hul: svg('<circle cx="12" cy="12" r="7" stroke-dasharray="3 3"/>') };
/** Siden fylder pladsen mellem topbjælken og menuen – og bliver over tastaturet. */
function plac(app) {
  const sæt = () => { if (!app.isConnected) return; const t = document.querySelector(".top")?.getBoundingClientRect(), dk = document.querySelector("#tabs")?.getBoundingClientRect(), rail = document.querySelector("nav.rail"), rr = rail && getComputedStyle(rail).display !== "none" ? rail.getBoundingClientRect() : null, vv = visualViewport, tast = vv && innerHeight - vv.height > 130 ? innerHeight - vv.height - vv.offsetTop : 0, st = (k, v) => app.style.setProperty(k, Math.round(v) + "px"); st("--p3-t", t?.height ? Math.max(0, t.bottom) : 0); st("--p3-l", Math.max(t?.width ? t.left : 0, rr?.width ? rr.right : 0)); st("--p3-b", tast || (dk?.height ? innerHeight - dk.top + 6 : 0)); app.classList.toggle("tast", !!tast); };
  sæt(); requestAnimationFrame(sæt); setTimeout(sæt, 400); const ro = new ResizeObserver(sæt); for (const q of [".top", "#tabs", "nav.rail"]) { const e = document.querySelector(q); if (e) ro.observe(e); }
  const af = () => { if (app.isConnected) return sæt(); ro.disconnect(); removeEventListener("resize", af); visualViewport?.removeEventListener("resize", af); visualViewport?.removeEventListener("scroll", af); }; addEventListener("resize", af); visualViewport?.addEventListener("resize", af); visualViewport?.addEventListener("scroll", af);
}
async function start(app) {
  const box = $("#p3View", app); stage?.stop(); stage = null; try {
    const { mountStage } = await import("./print3d-view.js"); if (!app.isConnected) return; const st = await mountStage(box, {
      luft: () => { const r = (q) => { const e = $(q, app); return e && !e.hidden ? box.getBoundingClientRect().bottom - e.getBoundingClientRect().top : 0; }; return [48, Math.min(box.clientHeight * 0.4, Math.max(r(".p3-bund"), r("#p3Lag")) + 4)]; },
      pick: (i) => vælg(i >= 0 ? (valgt.length === 1 && valgt[0] === i ? [] : [i]) : []), tilt: () => $(".p3-syn", app)?.removeAttribute("open"), spejl: () => spec()?.parts[valgt[0]]?.mirror || "",
      moving: (v) => { const el = $("#p3Valgt small", app); if (el) el.textContent = v ? ["→", "↗", "↑"].map((p, k) => (v[k] ? `${p} ${v[k]} mm` : "")).filter(Boolean).join("  ") || "0 mm" : delTekst(); },
      moved: (v, side) => { const sp = spec(); if (!sp) return; const s = sp.s || [1, 1, 1]; let q = [...v]; if (sp.turn) { const T = C.drejTilbage(sp.turn, q); q = T; } ret({ ...sp, parts: sp.parts.map((p, i) => { if (!valgt.includes(i)) return p; const b = C.delKasse(p), cx = b.lo[0] + b.hi[0]; return C.flyt(p, [(p.mirror === "x" && !sp.turn && cx * side < 0 ? -q[0] : q[0]) / s[0], q[1] / s[1], q[2] / s[2]]); }) }, {}); },
      lag: (z, slut) => { visLag(z); if (slut) spiller(false); }, lost: () => { besked("Grafikken blev afbrudt. Henter den igen …"); setTimeout(() => { if (app.isConnected) { box.innerHTML = ""; stage = null; start(app).then(() => tegn({})); besked(""); } }, 900); },
    }); if (!app.isConnected) return st.stop(); stage = st; if (net) vis(net, { grow: true }); else { const S = C.setupOf(W().setup); st.bed(S.bed, S.navn); st.ramme(true); }
  } catch (e) { console.warn("3D:", e); box.innerHTML = `<p class="p3-ingen">Din browser kan ikke vise 3D. Du kan stadig bygge og hente filen.</p>`; }
}
function vælg(ids) { valgt = ids; stage?.vælg(ids); hulSpøg(); visValgt(); visVedh(); if (["dele", "chat"].includes(W().fane)) visFane(); }
function fane(k) { const s = W(); s.fane = k; gem(); const a = $(".p3-app", host); a.dataset.fane = k; a.querySelectorAll(".p3-faner [data-fane]").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.fane === k))); visFane(); }

function bind(app) {
  const A = { fortryd: () => fortryd(-1), gendan: () => fortryd(1), gem: gemModel, hent: () => { fane("print"); $("#p3Rude [data-fil]", app)?.focus(); }, maal: (b) => { const p = b.getAttribute("aria-pressed") !== "true"; b.setAttribute("aria-pressed", String(p)); stage?.maal(p); }, foto: () => $("#p3File", app).click(), tal: () => deps.voiceTap?.(), spil: () => spiller(!stage?.state.play), stop: () => stopGenerating(), igen: () => { if (retry) { const [t, i] = retry; retry = null; hoer(t, i); } } };
  app.addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b) { if (!e.target.closest(".p3-syn")) $(".p3-syn", app).removeAttribute("open"); return; } const D = b.dataset;
    if (D.a) return A[D.a]?.(b); if (D.fane && b.role === "tab") return fane(D.fane); if (D.vis) return visning(D.vis); if (D.syn) { $(".p3-syn", app).removeAttribute("open"); return stage?.vend(D.syn); } if (D.sig) return hoer(D.sig); if (D.fil) return hentFil(D.fil); if (D.loes) return koe(() => loes(D.loes));
    if (D.til !== undefined) { const s = W(), i = +D.til; if (plads()[i]) { s.hi = i; s.doc = s.hist[i]; valgt = []; gem(); tegn({}); } return; }
    if (D.del !== undefined) return vælg(valgt.includes(+D.del) && valgt.length === D.ids.split(",").length ? [] : D.ids.split(",").map(Number)); if (D.farve) return farv(D.farve); if (D.gør) return delGør(D.gør); if (D.drej) return drej(D.drej); if (D.nydel) return nyDel(D.nydel);
    if (D.fmode) { const i = vedh; if (!i) return; vedh = null; visVedh(); return hoer(D.fmode, i); } if (D.skab) { valgt = []; const sp = C.skabelon(D.skab); koe(async () => { await skift({ id: uid(), type: "form", navn: sp.navn, spec: sp }, { grow: true, vælg: [], fit: true }); fane("maal"); }); return; }
    if (D.faerdig) { const sp = formOf(D.faerdig); sp.parts = cleanForm(sp.parts); koe(() => skift({ id: uid(), type: "form", navn: sp.navn, spec: sp }, { grow: true, vælg: [], fit: true })); return; } if (D.aabn) { const x = (W().lib || []).find((q) => q.id === D.aabn); if (x) { const { billede, dato, ...doc } = x; valgt = []; skift(doc, { grow: true, vælg: [], fit: true }); } return; }
    if (D.slet) { const s = W(), x = s.lib.find((q) => q.id === D.slet), i = s.lib.indexOf(x); s.lib = s.lib.filter((q) => q !== x); gem(); visFane(); besked(""); const el = $("#p3Msg", app); el.hidden = false; el.innerHTML = `${esc(x.navn)} er slettet. <button type="button">Fortryd</button>`; el.querySelector("button").onclick = (ev) => { ev.stopPropagation(); s.lib = [...s.lib.slice(0, i), x, ...s.lib.slice(i)]; gem(); besked(""); visFane(); }; setTimeout(() => { if (el.textContent.includes("er slettet")) besked(""); }, 7000); return; }
    if (D.hus) return koe(async () => { valgt = []; await skift({ id: uid(), type: "hus", navn: "Huset 1:100", skala: 100 }, { grow: true, vælg: [], fit: true }); fane("maal"); }); if (D.vedhvaek) { vedh = null; return visVedh(); } if (D.delvaek) return vælg([]);
  });
  $("#p3Navn", app).onclick = () => { const d = nu(); if (!d) return; const b = $("#p3Navn b", app), i = document.createElement("input"); i.value = d.navn; i.maxLength = 40; i.setAttribute("aria-label", "Navn"); b.replaceWith(i); i.focus(); i.select(); i.onclick = (e) => e.stopPropagation(); let væk = false; const ok = (brug) => { if (væk) return; væk = true; const v = i.value.trim(); if (brug && v && nu() === d) { const n = { ...d, navn: v }, s = W(); s.doc = n; if (s.hist?.[s.hi] === d) s.hist[s.hi] = n; const l = s.lib?.find((x) => x.id === d.id); if (l) l.navn = v; gem(); } i.replaceWith(b); visTop(); }; i.onblur = () => ok(true); i.onkeydown = (e) => { e.stopPropagation(); if (e.key === "Enter") { e.preventDefault(); ok(true); } if (e.key === "Escape") ok(false); }; };
  const ta = $("#p3Words", app), vokse = () => { ta.style.height = "auto"; ta.style.height = Math.min(120, ta.scrollHeight) + "px"; }; ta.oninput = vokse; ta.onkeydown = (e) => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); $("#p3WordsForm", app).requestSubmit(); } };
  $("#p3WordsForm", app).onsubmit = (e) => { e.preventDefault(); if (travl) return stopGenerating(); const t = ta.value.trim(), i = vedh; if (!t && !i) return; ta.value = ""; vedh = null; vokse(); visVedh(); if (W().fane !== "chat" && !valgt.length) fane("chat"); hoer(t, i); };
  $("#p3File", app).onchange = (e) => { vælgFoto(e.target.files?.[0]); e.target.value = ""; };
  app.addEventListener("dragover", (e) => { if ([...(e.dataTransfer?.types || [])].includes("Files")) { e.preventDefault(); app.classList.add("slip"); } }); app.addEventListener("dragleave", (e) => { if (!app.contains(e.relatedTarget)) app.classList.remove("slip"); }); app.addEventListener("drop", (e) => { app.classList.remove("slip"); const f = e.dataTransfer?.files?.[0]; if (f) { e.preventDefault(); vælgFoto(f); } }); app.addEventListener("paste", (e) => { const f = [...(e.clipboardData?.files || [])].find((x) => x.type.startsWith("image/")); if (f) { e.preventDefault(); vælgFoto(f); } });
  $("#p3LagR", app).oninput = (e) => { spiller(false); if (net) { const z = Math.max(0.05, (net.size[2] * e.target.value) / 100); stage?.lag(z); visLag(z); } };
  app.addEventListener("change", (e) => { const D = e.target.dataset; if (!D) return; if (D.op) return opsæt(D.op, e.target.value); if (D.dm) return delMålSæt(D.dm, e.target.value); if (D.md !== undefined) return helMål(+D.md, e.target.value); if (D.sk) return skabSæt(D.sk, e.target.value); if (D.fo) return fotoSæt(D.fo, e.target.type === "checkbox" ? e.target.checked : +e.target.value); if (D.navn !== undefined && spec()) { const v = e.target.value.trim().slice(0, 30); if (v) ret({ ...spec(), parts: spec().parts.map((p, i) => (valgt.includes(i) ? { ...p, name: v } : p)) }, {}); } });
  app.addEventListener("input", (e) => { const o = e.target.nextElementSibling; if (e.target.type === "range" && o?.tagName === "OUTPUT" && e.target.id !== "p3LagR") o.textContent = e.target.value + (o.dataset.e || ""); if (e.target.type === "color" && e.target.dataset.farver !== undefined) { clearTimeout(tryk); const v = e.target.value; e.target.onchange = () => farv(v); } });
  app.addEventListener("keydown", (e) => { if (/^(?:INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return; if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") { e.preventDefault(); fortryd(e.shiftKey ? 1 : -1); } else if ((e.key === "Delete" || e.key === "Backspace") && valgt.length) { e.preventDefault(); delGør("slet"); } else if (e.key === "Escape" && valgt.length) vælg([]); });
  const g = $("#p3Greb", app), mål = (y) => { const r = app.getBoundingClientRect(); W().del = Math.min(0.78, Math.max(0.2, (y - r.top) / r.height)); app.style.setProperty("--p3-del", (W().del * 100).toFixed(1) + "%"); }; if (W().del) app.style.setProperty("--p3-del", (W().del * 100).toFixed(1) + "%"); g.onpointerdown = (e) => { g.setPointerCapture(e.pointerId); g.onpointermove = (ev) => mål(ev.clientY); g.onpointerup = g.onpointercancel = () => { g.onpointermove = null; gem(); }; }; g.onkeydown = (e) => { const d = { ArrowUp: -0.06, ArrowDown: 0.06 }[e.key]; if (d) { e.preventDefault(); const r = app.getBoundingClientRect(); mål(r.top + ((W().del || 0.46) + d) * r.height); gem(); } };
}
function visning(v) { const a = $(".p3-app", host); a.querySelectorAll("[data-vis]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.vis === v))); $("#p3Lag", host).hidden = v !== "lag"; if (v !== "farver" && valgt.length) vælg([]); if (!stage) return; spiller(false); stage.mode(v === "støtte" ? "støtte" : "farver"); if (v === "lag" && net) { const z = net.size[2] * 0.55; stage.lag(z); visLag(z); } else stage.lag(null); if (v === "støtte") { stage.vend("under"); besked(info?.support ? "Rødt hænger frit og skal have støtte. Du ser den nedefra." : "Her er ikke noget, der skal støttes."); } else { besked(""); if (stage.state.pitch < 0 || stage.state.to) stage.vend("skraa"); } }
function visLag(z) { const n = info ? Math.max(1, Math.round(z / info.S.mm)) : 0, r = $("#p3LagR", host); if (!r || !net) return; if (document.activeElement !== r || stage?.state.play) r.value = (z / net.size[2]) * 100; $("#p3LagT", host).textContent = `Lag ${Math.min(n, info.lag)} af ${info.lag}`; }
function spiller(p) { const b = $('#p3Lag [data-a="spil"]', host); if (!b || !stage || !net) return; stage.spil(p); b.innerHTML = p ? SVG.pause : SVG.spil; b.setAttribute("aria-label", p ? "Sæt på pause" : "Afspil printet"); }

// ---------- Handlinger fra knapper og felter ----------
function farv(c) { const sp = spec(); if (!sp) { const d = nu(); if (d) skift({ ...d, farve: c }); return; } ret({ ...sp, parts: sp.parts.map((p, i) => ((valgt.length ? valgt.includes(i) : (p.color || "#8fb7d6") === farvSkift) ? { ...p, color: c } : p)) }, {}); if (!valgt.length) farvSkift = c; }
let farvSkift = "";
function delGør(k) { const sp = spec(); if (!sp || !valgt.length) return; const ord = { større: "gør den lidt større", mindre: "gør den lidt mindre", kopi: "kopier den", spejl: "spejl den" }[k]; if (k === "slet") { if (valgt.length >= sp.parts.length) return toast("Det er den eneste del"); return ret({ ...sp, parts: sp.parts.filter((_, i) => !valgt.includes(i)) }, { vælg: [] }); } if (k === "hul") return ret({ ...sp, parts: sp.parts.map((p, i) => (valgt.includes(i) ? { ...p, cut: p.cut ? undefined : true } : p)) }, {}); const r = C.retDel(sp, ord, valgt); if (r) ret(r.spec, { vælg: r.valgt }); }
function delMålSæt(k, v) { const sp = spec(); if (!sp) return; v = Number(String(v).replace(",", ".")); if (!Number.isFinite(v)) return; const m = /^p\.(\d)$/.exec(k); ret({ ...sp, parts: sp.parts.map((p, i) => { if (!valgt.includes(i)) return p; if (m) { const b = C.delKasse(p), a = +m[1], c = (b.lo[a] + b.hi[a]) / 2; return C.flyt(p, [0, 1, 2].map((q) => (q === a ? v - c : 0))); } return C.saetMaal(p, k, v); }) }, {}); }
function helMål(i, v) { const sp = spec(); if (!sp) return; v = Number(String(v).replace(",", ".")); if (!(v > 0)) return visFane(); const lås = W().laas !== false; if (sp.turn) { const k = v / info.size[i]; return lås || k <= 0 ? ret(scaleForm(sp, k), { fit: true }) : toast("En vendt model kan kun skaleres samlet"), visFane(); } const s = dimsOf(sp), q = lås ? scaleForm(sp, v / s[i]) : sizeForm(sp, { list: s.map((x, k) => (k === i ? v : x)) }); ret(q, { fit: true }); }
function drej(k) { if (k === "laas") { W().laas = W().laas === false; gem(); return visFane(); } if (k === "bedst") return koe(() => loes("vend")); const sp = spec(); if (!sp) return; const r = { x: [90, 0, 0], y: [0, 90, 0], z: [0, 0, 90] }[k]; if (k === "nul") return skiftSpec({ ...sp, turn: undefined }, { fit: true }); skiftSpec({ ...sp, turn: C.drejMere(sp.turn, r) }, { fit: true }); }
function nyDel(k) { const sp = spec(), s = sp ? dimsOf(sp) : [30, 30, 30], u = Math.max(6, Math.round(Math.max(...s) * 0.28)), at = [0, 0, sp ? +(s[2] + u * 0.35).toFixed(1) : u / 2], c = "#37c0ea", P = { box: { type: "box", name: "klods", size: [u, u, u], r: 1, at, color: c }, cyl: { type: "cyl", name: "cylinder", r: u / 2, h: u, at, color: c }, ball: { type: "ball", name: "kugle", size: [u, u, u], at, color: c }, ring: { type: "ring", name: "ring", R: u / 2, r: u / 8, at: [0, 0, sp ? s[2] + u / 10 : u / 8], color: c }, text: { type: "text", name: "tekst", text: navnet(), size: Math.max(6, u * 0.6), h: 2, at: [0, 0, sp ? s[2] + 0.6 : 1], color: "#ffd23f" } }; if (k === "hul") { if (sp) { const h = C.lavHul(sp, "lav et hul på 5 mm oppefra", []); if (h?.spec) return ret(h.spec, { vælg: [h.spec.parts.length - 1] }); toast(h?.tekst || "Der er ikke plads til et hul"); } return; } const q = cleanForm([P[k]]); if (sp) ret({ ...sp, parts: [...sp.parts, ...q] }, { vælg: [sp.parts.length] }); else skift({ id: uid(), type: "form", navn: "Ny model", spec: { navn: "Ny model", parts: q } }, { vælg: [0], fit: true }); }
function opsæt(k, v) { const s = (W().setup ||= { ...C.STD }), m = /^bed\.(\d)$/.exec(k); if (m) { s.bed = [...C.setupOf({ ...s, printer: "egen" }).bed]; s.bed[+m[1]] = +v; } else s[k] = ["infill", "pris"].includes(k) ? +v : v; gem(); if (net) vis(net); else { const S = C.setupOf(s); stage?.bed(S.bed, S.navn); visAlt(); } }
function skabSæt(k, v) { const sp = spec(); if (!sp?.skab) return; const n = C.skabelon(sp.skab.k, { ...sp.skab.v, [k]: v }); skift({ ...nu(), spec: n }, { fit: false }); }
function fotoSæt(k, v) { const d = nu(); if (!d) return; if (k === "skala") return skift({ ...d, skala: Math.min(500, Math.max(20, v || 100)), navn: /^Huset 1:/.test(d.navn) ? `Huset 1:${v}` : d.navn }); if (d.type === "foto") skift({ ...d, foto: { ...d.foto, [k]: v } }); }

// ---------- Tegn panelerne ----------
const visAlt = () => { visTop(); visValgt(); visVedh(); visFane(); };
function visTop() {
  const d = nu(), s = W(), a = $(".p3-app", host); if (!a) return; a.classList.toggle("tom", !d); const b = $("#p3Navn b", a); if (b) b.textContent = d?.navn || "3D-værksted"; $("#p3Stats", a).textContent = d && info ? fakta().split(", ").filter((_, i) => i !== 1).join(", ") : ""; a.querySelector('[data-a="fortryd"]').disabled = !(s.hi > 0); a.querySelector('[data-a="gendan"]').disabled = !(s.hist?.[s.hi + 1]); const g = a.querySelector('[data-a="gem"]'), lib = (s.lib || []).find((x) => x.id === d?.id); g.disabled = !d; g.classList.toggle("on", !!lib); a.querySelector('[data-a="hent"]').disabled = !d;
  const t = $(".p3-tomk", a); if (t && !d) t.innerHTML = C.forslag(null).map((x) => `<button type="button" data-sig="${esc(x)}">${esc(x.replace(/^Lav (?:en|et) /, "").replace(/^./, (q) => q.toUpperCase()))}</button>`).join("") + `<button type="button" data-a="foto">${ic("image", 17)}Fra et billede</button>`;
}
const delNavn = () => { const sp = spec(), n = [...new Set(valgt.map((i) => sp?.parts[i]?.name || "del"))].join(", "); return n.replace(/^./, (x) => x.toUpperCase()); };
const delTekst = () => { const p = spec()?.parts[valgt[0]]; return !p ? "" : p.cut ? "Skærer et hul i modellen" : "Træk i den for at flytte den"; };
function visValgt() {
  const el = $("#p3Valgt", host); if (!el) return; const sp = spec(); el.hidden = !valgt.length || !sp; if (el.hidden) return void (el.innerHTML = ""); const c = sp.parts[valgt[0]]?.color || "#8fb7d6";
  el.innerHTML = `<div class="p3-vn"><b>${esc(delNavn())}</b><small>${esc(delTekst())}</small></div><div class="p3-vk"><label class="p3-prik" style="--c:${c}" aria-label="Farve"><input type="color" value="${c}" data-farver></label><button type="button" class="p3-ib" data-gør="mindre" aria-label="Mindre">${svg('<path d="M5 12h14"/>')}</button><button type="button" class="p3-ib" data-gør="større" aria-label="Større">${ic("plus", 19)}</button><button type="button" class="p3-ib" data-gør="kopi" aria-label="Kopiér">${ic("copy", 18)}</button><button type="button" class="p3-ib" data-gør="slet" aria-label="Slet delen">${SVG.slet}</button><button type="button" class="p3-ib" data-delvaek="1" aria-label="Fravælg">${SVG.luk}</button></div>`;
}
function visVedh() {
  const el = $("#p3Vedh", host); if (!el) return; el.hidden = !vedh && !valgt.length; $("#p3Words", host).placeholder = vedh ? "Hvad skal det blive til?" : valgt.length ? `Hvad skal der ske med ${delNavn().toLowerCase()}?` : nu() ? "Ret den, eller lav en ny" : "Beskriv det, du vil printe";
  el.innerHTML = vedh ? `<div class="p3-vbil"><img src="${vedh.lille}" alt="Dit billede"><button type="button" data-vedhvaek="1" aria-label="Fjern billedet">${SVG.luk}</button></div><div class="p3-vvalg"><button type="button" data-fmode="Byg tingen på billedet">Byg tingen</button>${Object.entries(FOTO).map(([k, [l]]) => `<button type="button" data-fmode="Lav ${k === "silhuet" ? "en" : "et"} ${l.toLowerCase()}" title="${FOTO[k][1]}">${l}</button>`).join("")}</div>` : valgt.length ? `<span class="p3-token">${esc(delNavn())}<button type="button" data-delvaek="1" aria-label="Fravælg delen">${SVG.luk}</button></span>` : "";
}
function visChat() {
  const f = $("#p3WordsForm", host); if (f) { const b = $(".p3-send", f); b.innerHTML = travl ? ic("stop", 18) : ic("send", 18); b.setAttribute("aria-label", travl ? "Stop" : "Send"); } if (W().fane === "chat") visFane(); if (W().fane !== "chat") { const l = (W().chat || []).at(-1); if (travl) besked(stil + " …"); else if (l?.r === "j") { besked(l.t); clearTimeout(visChat.t); visChat.t = setTimeout(() => { if ($("#p3Msg", host)?.textContent === l.t) besked(""); }, 6000); } }
}
const RUDE = {
  chat() {
    const s = W(), L = s.chat || [], sidste = L.at(-1); return `<div class="p3-chat" role="log" aria-live="polite">${L.length ? "" : `<div class="p3-hej"><p>Skriv eller sig, hvad du vil have. Jeg bygger det i rigtige mål, og du kan rette det bagefter.</p><p>Tryk på en del af modellen, så retter vi kun den.</p></div>`}${L.map((m, nr) => `<div class="p3-m ${m.r}${m.fejl ? " fejl" : ""}">${m.img ? `<img src="${m.img}" alt="Dit billede">` : ""}${m.t ? `<p>${esc(m.t)}</p>` : ""}${m.r === "j" && m.doc !== undefined && m !== sidste && L.slice(0, nr).findLast((x) => x.doc !== undefined)?.doc !== m.doc && s.hist?.[m.doc] && m.doc !== s.hi && Array.isArray(s.hist) && s.hist.length < 30 ? `<button type="button" data-til="${m.doc}">Gå tilbage hertil</button>` : ""}${m.fejl && m === sidste && retry ? `<button type="button" data-a="igen">Prøv igen</button>` : ""}</div>`).join("")}${travl ? `<div class="p3-m j vent"><p><i></i><i></i><i></i><span>${esc(stil || "Tænker")}</span></p></div>` : ""}</div>${travl ? "" : `<div class="p3-chips">${C.forslag(nu() ? spec() || {} : null, info, valgt).map((x) => `<button type="button" data-sig="${esc(x)}">${esc(x)}</button>`).join("")}</div>`}`;
  },
  dele() {
    const sp = spec(); if (!sp) return nu() ? tomt("Den her model er ét stykke", "Den er lavet af et billede eller en tegning og har ingen løse dele. Mål og tykkelse ændres under Mål.") : tomt("Ingen dele endnu", "Beskriv en ting i chatten, eller læg den første del på pladen.") + tilføj();
    const G = new Map(); sp.parts.forEach((p, i) => { const k = `${p.name || p.type}|${p.color || ""}|${p.cut ? 1 : 0}`; (G.get(k) || G.set(k, []).get(k)).push(i); }); const brugt = [...new Set(sp.parts.filter((p) => !p.cut).map((p) => p.color || "#8fb7d6"))].slice(0, 10), p = sp.parts[valgt[0]], b = p && C.delKasse(p);
    const rediger = p ? `<div class="p3-red"><label class="p3-f bred">Navn<input data-navn value="${esc(p.name || "")}" maxlength="30"></label>${C.delMaal(p).map((m) => felt(m.navn, "dm", m.k, m.v, m.min, m.max)).join("")}${["Højre / venstre", "Frem / tilbage", "Op / ned"].map((l, i) => felt(l, "dm", "p." + i, +((b.lo[i] + b.hi[i]) / 2).toFixed(1), -400, 400)).join("")}
      <div class="p3-far bred" role="group" aria-label="Farve">${Object.entries(FARVE).slice(0, 16).map(([n, c]) => `<button type="button" data-farve="${c}" style="--c:${c}" aria-label="${n}" ${p.color === c ? 'class="on"' : ""}></button>`).join("")}</div><div class="p3-kn bred"><button type="button" data-gør="spejl">Også på den anden side</button><button type="button" data-gør="hul">${p.cut ? "Gør den massiv" : "Brug den som hul"}</button><button type="button" data-gør="kopi">Kopiér</button><button type="button" data-gør="slet">Slet</button></div></div>` : "";
    return `<div class="p3-liste">${[...G.values()].map((ids) => { const q = sp.parts[ids[0]], on = ids.some((i) => valgt.includes(i)); return `<button type="button" class="p3-del${on ? " on" : ""}" data-del="${ids[0]}" data-ids="${ids.join()}" aria-pressed="${on}"><i style="--c:${q.color || "#8fb7d6"}">${q.cut ? SVG.hul : ""}</i><span>${esc((q.name || q.type).replace(/^./, (x) => x.toUpperCase()))}</span><small>${q.cut ? "hul" : ""}${ids.length > 1 ? ` ${ids.length} stk.` : q.copies ? ` ${q.copies} stk.` : q.mirror ? " begge sider" : ""}</small></button>${on ? rediger : ""}`; }).join("")}</div>${tilføj()}
      <h3>Farver i modellen</h3><div class="p3-far">${brugt.map((c) => `<label class="p3-prik" style="--c:${c}" aria-label="Skift farven ${c}"><input type="color" value="${c}" data-skift="${c}"></label>`).join("")}</div>`;
  },
  maal() {
    const d = nu(); if (!d) return tomt("Intet at måle endnu", "Når der ligger en model på pladen, kan du sætte præcise mål her."); const sp = spec(), S = info?.size || [0, 0, 0];
    if (d.type === "hus") return `<div class="p3-gr">${felt("Skala 1:", "fo", "skala", d.skala, 20, 500, "")}</div><p class="p3-hj">1:100 giver typisk et hus på 10-20 cm. Ret selve huset i Tegning.</p>`;
    if (d.type === "foto") { const f = d.foto; return `<div class="p3-gr">${felt("Bredde", "fo", "width", f.width, 10, 300)}${f.mode === "silhuet" ? felt("Tykkelse", "fo", "height", f.height, 0.6, 100) : felt(f.mode === "litho" ? "Forskel på lys og mørk" : "Højde på relief", "fo", "depth", f.depth, 0.2, 20) + felt(f.mode === "litho" ? "Tyndeste sted" : "Bundplade", "fo", "base", f.base, 0.4, 10)}${f.mode === "litho" ? felt("Ramme", "fo", "frame", f.frame, 0, 20, "punkter") : ""}</div>${f.mode === "silhuet" ? `<label class="p3-sl">Tærskel<input type="range" data-fo="thr" min="5" max="95" value="${f.thr}"><output data-e=" %">${f.thr} %</output></label>` : ""}<label class="p3-sl">Detaljer<input type="range" data-fo="res" min="60" max="360" step="20" value="${f.res}"><output>${f.res}</output></label><label class="p3-tj"><input type="checkbox" data-fo="invert"${f.invert ? " checked" : ""}> Byt om på lys og mørk</label>`; }
    const T = sp.skab && C.SKABELONER[sp.skab.k];
    return `${T ? `<h3>${esc(T.navn)}</h3><div class="p3-gr">${T.tekst ? `<label class="p3-f bred">${T.tekst[1]}<input data-sk="${T.tekst[0]}" value="${esc(sp.skab.v[T.tekst[0]])}" maxlength="30"></label>` : ""}${T.felter.map(([k, l, , lo, hi]) => felt(l, "sk", k, sp.skab.v[k], lo, hi, k === "n" ? "stk." : "mm")).join("")}</div>` : ""}<h3>Hele modellen</h3><div class="p3-gr tre">${["Bredde", "Dybde", "Højde"].map((l, i) => felt(l, "md", i, Math.abs(S[i] - Math.round(S[i])) < 0.25 ? Math.round(S[i]) : +S[i].toFixed(1), 2, 1000)).join("")}</div><label class="p3-tj"><input type="checkbox" ${W().laas !== false ? "checked" : ""} data-laas> Behold formen, når jeg ændrer et mål</label>
      <h3>Vend den på pladen</h3><div class="p3-kn"><button type="button" data-drej="bedst" class="frem">Find bedste side</button><button type="button" data-drej="x">Vip frem</button><button type="button" data-drej="y">Vip til siden</button><button type="button" data-drej="z">Drej 90°</button>${sp.turn ? `<button type="button" data-drej="nul">Nulstil</button>` : ""}</div>${sp.note ? `<p class="p3-hj">${esc(sp.note)}</p>` : ""}`;
  },
  print() {
    const s = W().setup || C.STD, S = C.setupOf(s), i = info, d = nu(), op = `<h3>Printer og materiale</h3><div class="p3-gr"><label class="p3-f bred">Printer<select data-op="printer">${Object.entries(C.PRINTERS).map(([k, p]) => `<option value="${k}"${k === S.printer ? " selected" : ""}>${esc(p.navn)}</option>`).join("")}</select></label>${S.printer === "egen" ? ["Plade, bredde", "Plade, dybde", "Højde"].map((l, k) => felt(l, "op", "bed." + k, S.bed[k], 50, 1000)).join("") : ""}<label class="p3-f">Materiale<select data-op="material">${Object.keys(C.MATERIALER).map((k) => `<option${k === S.material ? " selected" : ""}>${k}</option>`).join("")}</select></label><label class="p3-f">Kvalitet<select data-op="lag">${Object.entries(C.LAG).map(([k, [h, l]]) => `<option value="${k}"${k === S.lag ? " selected" : ""}>${l} (${String(h).replace(".", ",")} mm lag)</option>`).join("")}</select></label>${felt("Filament pr. kg", "op", "pris", S.pris, 1, 5000, "kr.")}<label class="p3-sl bred">Fyld<input type="range" data-op="infill" min="0" max="100" step="5" value="${S.infill}"><output data-e=" %">${S.infill} %</output></label></div><p class="p3-hj">${C.MATERIALER[S.material]}</p>`;
    if (!d || !i) return tomt("Pladen er tom", "Når du har en model, ser du her, om den kan printes, hvad den koster, og hvor lang tid den tager.") + op; const slem = i.problemer.filter((p) => p.slem > 1).length;
    return `<div class="p3-stat ${i.klar ? "ok" : "nej"}"><b>${i.klar ? (i.problemer.length ? "Kan printes – læs lige her" : "Klar til print") : slem === 1 ? "Én ting skal rettes først" : `${slem} ting skal rettes først`}</b></div>${i.problemer.map((p) => `<div class="p3-pr s${p.slem}"><div><b>${esc(p.titel)}</b><p>${esc(p.hvad)}</p></div>${p.fix ? `<button type="button" data-loes="${p.fix[0]}">${esc(p.fix[1])}</button>` : ""}</div>`).join("")}
      <dl class="p3-tal"><div><dt>Tid, ca.</dt><dd>${C.tidT(i.minutes)}</dd></div><div><dt>Filament</dt><dd>${i.gram} g</dd></div><div><dt>Pris</dt><dd>${C.krT(i.kr)}</dd></div><div><dt>Lag</dt><dd>${i.lag.toLocaleString("da-DK")}</dd></div></dl>
      <div class="p3-filer"><button type="button" class="stor" data-fil="3mf">${ic("down", 19)}<span><b>Hent 3MF</b><small>Med farver. Bedst til Bambu Studio, PrusaSlicer og Cura</small></span></button><button type="button" data-fil="stl">Hent STL</button><button type="button" data-billede="1">Gem billede</button></div>${op}<p class="p3-hj">Tid og pris er et overslag. Dit printprogram regner det præcist.</p>`;
  },
  samling() {
    const L = W().lib || [], hus = state.settings.cadModel?.walls?.length, k = (t) => t.replace(/^./, (x) => x.toUpperCase()); return `<h3>Mine modeller</h3>${L.length ? `<div class="p3-kort">${L.map((x) => `<div class="p3-ko"><button type="button" data-aabn="${x.id}">${x.billede ? `<img src="${x.billede}" alt="">` : `<span class="p3-ub">${ic("cube", 30)}</span>`}<span>${esc(x.navn)}</span></button><button type="button" class="p3-ib" data-slet="${x.id}" aria-label="Slet ${esc(x.navn)}">${SVG.slet}</button></div>`).join("")}</div>` : `<p class="p3-hj">Gem en model med bogmærket øverst, så ligger den her.</p>`}
      <h3>Skabeloner med dine mål</h3><div class="p3-kn">${Object.entries(C.SKABELONER).map(([q, t]) => `<button type="button" data-skab="${q}">${esc(t.navn)}</button>`).join("")}</div><h3>Færdige figurer og ting</h3><div class="p3-kn">${Object.keys(FORMS).map((q) => `<button type="button" data-faerdig="${q}">${esc(k(q))}</button>`).join("")}</div><h3>Fra billede eller tegning</h3><div class="p3-kn"><button type="button" data-a="foto">Vælg et billede</button>${hus ? `<button type="button" data-hus="1">Mit hus fra Tegning</button>` : ""}</div>`;
  },
};
const tomt = (a, b) => `<div class="p3-intet"><b>${a}</b><p>${b}</p></div>`, tilføj = () => `<h3>Læg en del til</h3><div class="p3-kn">${[["box", "Klods"], ["cyl", "Cylinder"], ["ball", "Kugle"], ["ring", "Ring"], ["text", "Tekst"], ...(spec() ? [["hul", "Hul"]] : [])].map(([k, l]) => `<button type="button" data-nydel="${k}">${l}</button>`).join("")}</div>`;
const felt = (l, a, k, v, lo, hi, e = "mm") => `<label class="p3-f">${l}<span><input type="number" inputmode="decimal" step="any" data-${a}="${k}" value="${v}" min="${lo}" max="${hi}">${e ? `<i>${e}</i>` : ""}</span></label>`;
let sidsteFane = "";
function visFane() {
  const el = $("#p3Rude", host); if (!el) return; const k = RUDE[W().fane] ? W().fane : "chat", samme = sidsteFane === k, top = el.scrollTop, bund = el.scrollHeight - top - el.clientHeight < 80, c = el.querySelector(".p3-chips")?.scrollLeft, akt = el.contains(document.activeElement) ? document.activeElement : null, hvem = akt && Object.entries(akt.dataset).map(([q, v]) => `[data-${q}="${CSS.escape(v)}"]`).join(""); el.innerHTML = RUDE[k](); sidsteFane = k;
  if (k === "chat") { if (!samme || bund || travl || el.dataset.n !== String(W().chat?.length)) el.scrollTop = el.scrollHeight; else el.scrollTop = top; el.dataset.n = String(W().chat?.length); if (c && samme) { const q = el.querySelector(".p3-chips"); if (q) q.scrollLeft = c; } } else el.scrollTop = samme ? top : 0; if (hvem) el.querySelector(hvem)?.focus({ preventScroll: true });
  const l = el.querySelector("[data-laas]"); if (l) l.onchange = () => { W().laas = l.checked; gem(); }; const b = el.querySelector("[data-billede]"); if (b) b.onclick = () => { if (!stage) return; const u = stage.billede(0, "image/png"), a = document.createElement("a"); a.href = u; a.download = filnavn() + ".png"; a.click(); }; el.querySelectorAll("[data-skift]").forEach((i) => (i.onchange = () => { farvSkift = i.dataset.skift; const gl = valgt; valgt = []; farv(i.value); valgt = gl; stage?.vælg(gl); }));
}

// Stemmen: er siden åben, går hver sætning direkte hertil – du kan tale videre imens.
registerVoice({ name: "print3d", live: () => !!document.getElementById("p3View"), hear: (t) => hoer(t), missed: () => besked("Jeg hørte dig ikke tydeligt. Sig det igen."), phase: () => { const b = host && $('[data-a="tal"]', host); if (b) b.classList.toggle("on", !!document.body.dataset.voice && document.body.dataset.voice !== "off"); }, vocab: () => "Lav en telefonholder. Lav en raket på 15 centimeter. Gør den rød. Flyt den 5 millimeter op. Lav et hul på 5 millimeter. Sæt en fod på. Hent til printeren." + (spec() ? " " + [...new Set(spec().parts.map((p) => p.name).filter(Boolean))].slice(0, 15).join(", ") : "") });
