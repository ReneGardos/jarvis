// Siden TEKNIK: tag et billede af en ting → Jarvis genkender den, finder dokumentation, forklarer delene, finder fejl og husker det.
// Serveren arbejder; her vises fremskridt og resultat. Undersøgelser ligger på serveren og kan åbnes på alle enheder.
import { $, $$, esc, toast } from "./core.js";
import { api, backendUrl, isConnected, token } from "./account.js";
import { ic } from "./icons.js";
import * as K from "./teknik.js";
import * as Pl from "./teknik-pleje.js";
import * as Mo from "./teknik-model.js";

const FILES = ".pdf,.docx,.txt,.md,.csv,.xlsx,.step,.stp,.stl,.obj,.dxf,.ifc,.fcstd,.dwg";
const MAX_FILE = 3.2e6, MAX_IMAGES = 8;
const blank = () => ({ images: [], files: [], codes: [], transcript: "", text: "", maker: "", model: "" });
let root = null, deps = { go() {}, transcribe: null }, S = { page: "home", mode: "", id: 0, tab: "overblik", sec: "dele", draft: blank(), view: null, open: null }, timer = 0, meta = null;

const get = (p) => api("/api/engineering" + p);
const post = (p, body = {}, ms = 120000) => api("/api/engineering" + p, { method: "POST", body, timeoutMs: ms });
const put = (p, body) => api("/api/engineering" + p, { method: "PUT", body }), del = (p) => api("/api/engineering" + p, { method: "DELETE" });
const here = (el) => el?.isConnected;

/** mode på forsiden: "" = undersøg, "fejl" = find en fejl, "viden" = det, Jarvis husker. */
export function openTeknik(page, id, mode = "") { S = { ...S, page, id, mode, tab: "overblik", sec: "dele", open: null }; }
export async function renderTeknik(host, d = {}) {
  root = host; deps = { ...deps, ...d }; clearTimeout(timer);
  if (!isConnected()) { root.innerHTML = `<h2>Teknik</h2><div class="card"><p>Undersøgelser kører på Jarvis-serveren. Log ind først.</p><button class="btn" type="button" data-go-page="account">Gå til Konto</button></div>`; return; }
  const box = document.createElement("div"); box.className = "tk"; root.replaceChildren(box);
  try { await ({ home, inv: investigation, obj: object })[S.page](box); }
  catch (e) { if (here(box)) { box.innerHTML = `<button class="btn ghost sm" type="button" data-home>Tilbage</button><div class="card"><p>${esc(e.status === 404 ? "Den findes ikke længere." : `Kunne ikke hentes: ${e.message || e}`)}</p></div>`; $("[data-home]", box).onclick = () => nav("home"); } }
}
const nav = (page, id = 0, extra = {}) => { S = { ...S, page, id, tab: "overblik", sec: "dele", open: null, ...extra }; renderTeknik(root, {}); scrollTo?.({ top: 0 }); };

/** Billeder, der kræver login: hentes som blob. */
async function blobOf(path) { const r = await fetch(`${backendUrl()}/api/engineering${path}`, { headers: { Authorization: "Bearer " + token() } }); if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.blob(); }
function thumbs(el) { $$("img[data-thumb], img[data-full]", el).forEach(async (im) => { if (im.dataset.got) return; im.dataset.got = 1; try { const u = URL.createObjectURL(await blobOf(im.dataset.full ? `/files/${im.dataset.full}` : `/files/${im.dataset.thumb}?thumb=true`)); im.onload = () => URL.revokeObjectURL(u); im.src = u; } catch { im.remove(); } }); }

// ---------------- billeder, video, filer, koder og tale ind ----------------
const shrink = async (file) => (await import("./drawing-import.js")).imageToDataURL(file, 2400).then((x) => x.url);   // stort, så serveren kan klippe typeskiltet ud og læse det forstørret
const smaller = (u, side) => new Promise((ok, no) => { const im = new Image(); im.onload = () => { const k = Math.min(1, side / Math.max(im.width, im.height)), c = Object.assign(document.createElement("canvas"), { width: Math.round(im.width * k), height: Math.round(im.height * k) }); c.getContext("2d").drawImage(im, 0, 0, c.width, c.height); ok(c.toDataURL("image/jpeg", 0.82)); }; im.onerror = () => no(new Error("Kunne ikke læse billedet")); im.src = u; });
/** Serveren tager højst 4,5 MB ad gangen: gør billederne mindre, til de kan være der sammen med filerne. */
async function fit(images, files) {
  const room = 4.2e6 - files.reduce((n, f) => n + f.data.length, 0), size = (l) => l.reduce((n, u) => n + u.length, 0); let out = images;
  for (const side of [2400, 1900, 1500, 1100]) { if (size(out) <= room) return out; out = await Promise.all(images.map((u) => smaller(u, side))); }
  if (size(out) > room) throw new Error("Billeder og filer fylder for meget. Send færre ad gangen."); return out;
}
async function frames(file, n = 6) {
  const { pickTimes } = await import("./media.js"), url = URL.createObjectURL(file), v = Object.assign(document.createElement("video"), { muted: true, playsInline: true, preload: "auto", src: url });
  const wait = (ev) => new Promise((ok, no) => { const t = setTimeout(() => no(new Error("Videoen kan ikke læses i denne browser")), 15000); v.addEventListener(ev, () => { clearTimeout(t); ok(); }, { once: true }); v.addEventListener("error", () => { clearTimeout(t); no(new Error("Videoen kan ikke læses i denne browser")); }, { once: true }); });
  try {
    await wait("loadeddata"); const out = [], k = Math.min(1, 1400 / Math.max(v.videoWidth, v.videoHeight)), c = Object.assign(document.createElement("canvas"), { width: Math.round(v.videoWidth * k), height: Math.round(v.videoHeight * k) });
    for (const t of pickTimes(isFinite(v.duration) ? v.duration : 0, n)) { if (Math.abs(v.currentTime - t) > 0.01) { const w = wait("seeked"); v.currentTime = t; await w; } c.getContext("2d").drawImage(v, 0, 0, c.width, c.height); out.push(c.toDataURL("image/jpeg", 0.82)); }
    return out;
  } finally { v.removeAttribute("src"); v.load?.(); URL.revokeObjectURL(url); }
}
async function speech(blob) { if (!deps.transcribe) return ""; const { videoAudio } = await import("./media.js"), a = await videoAudio(blob); return a.wav ? deps.transcribe(a.wav) : ""; }
const b64 = (file) => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(",")[1] || ""); r.onerror = () => no(new Error("Filen kunne ikke læses")); r.readAsDataURL(file); });
async function scan(dataUrl) { if (!("BarcodeDetector" in globalThis)) return []; try { const im = await createImageBitmap(await (await fetch(dataUrl)).blob()); return (await new BarcodeDetector().detect(im)).map((c) => c.rawValue).filter(Boolean).slice(0, 5); } catch { return []; } }

async function take(list, D, say) {
  for (const f of list) {
    try {
      if (/^image\//.test(f.type) || /\.(jpe?g|png|webp|heic)$/i.test(f.name)) {
        if (D.images.length >= MAX_IMAGES) { toast(`Højst ${MAX_IMAGES} billeder`); break; }
        say("Klargør billede"); const u = await shrink(f); D.images.push(u); D.codes = [...new Set([...D.codes, ...(await scan(u))])].slice(0, 5);
      } else if (/^video\//.test(f.type) || /\.(mp4|mov|m4v|webm)$/i.test(f.name)) {
        say("Klipper billeder ud af videoen"); D.images.push(...(await frames(f, Math.min(6, MAX_IMAGES - D.images.length))));
        say("Skriver talen ud"); try { D.transcript = (await speech(f)).slice(0, 4000); } catch { toast("Talen i videoen kunne ikke skrives ud. Billederne bruges stadig."); }
      } else {
        if (f.size > MAX_FILE) { toast(`${f.name} er for stor. Højst 3 MB.`); continue; }
        if (D.files.length >= 4) { toast("Højst 4 filer ad gangen"); break; }
        say("Læser fil"); D.files.push({ name: f.name.slice(-200), data: await b64(f) });
      }
    } catch (e) { toast(`${f.name}: ${e.message || "kunne ikke læses"}`); }
  }
  say("");
}

function composer(el, { D, button, tip = "", ask = true, hint = "Hvad er det? Hvordan virker den? Hvorfor larmer den?", onSend }) {
  const draw = () => {
    el.innerHTML = `<div class="tk-pick"><label class="btn tk-cam">${ic("eye", 20)}<span>Tag billede</span><input type="file" accept="image/*" capture="environment" data-in hidden></label>
      <label class="btn sub">${ic("clip", 18)}<span>Vælg billede, video eller fil</span><input type="file" accept="image/*,video/*,${FILES}" multiple data-in hidden></label></div>
      <p class="tk-say muted" role="status"></p>${tip && !D.images.length ? `<p class="muted tk-lim">${esc(tip)}</p>` : ""}
      ${D.images.length || D.files.length || D.codes.length ? `<div class="tk-thumbs">${D.images.map((u, i) => `<span><img src="${u}" alt="Billede ${i + 1}"><button type="button" data-rmi="${i}" aria-label="Fjern billede ${i + 1}">×</button></span>`).join("")}${D.files.map((f, i) => `<span class="tk-file">${esc(f.name)}<button type="button" data-rmf="${i}" aria-label="Fjern ${esc(f.name)}">×</button></span>`).join("")}${D.codes.map((c) => `<span class="tk-file">Kode: ${esc(c.slice(0, 40))}</span>`).join("")}</div>` : ""}
      ${ask ? `<div class="tk-ask"><textarea rows="2" data-text aria-label="Spørgsmål" placeholder="${esc(hint)}">${esc(D.text)}</textarea>${deps.transcribe && globalThis.MediaRecorder ? `<button class="btn sub" type="button" data-mic aria-label="Tal i stedet for at skrive">${ic("mic", 20)}</button>` : ""}</div>` : ""}
      <details class="tk-more"${D.maker || D.model ? " open" : ""}><summary>Jeg kender mærke eller model</summary><div class="tk-two"><label>Mærke<input data-maker maxlength="80" value="${esc(D.maker)}" autocomplete="off"></label><label>Model<input data-model maxlength="80" value="${esc(D.model)}" autocomplete="off" autocapitalize="characters"></label></div></details>
      <button class="btn tk-send" type="button" data-send>${button}</button>`;
    const say = (t) => { const s = $(".tk-say", el); if (s) s.textContent = t; $("[data-send]", el).disabled = !!t; };
    const keep = () => { D.text = $("[data-text]", el)?.value ?? D.text; D.maker = $("[data-maker]", el).value; D.model = $("[data-model]", el).value; };
    $$("[data-in]", el).forEach((i) => i.onchange = async () => { keep(); const l = [...i.files]; await take(l, D, say); if (here(el)) draw(); });
    $$("[data-rmi]", el).forEach((b) => b.onclick = () => { keep(); D.images.splice(+b.dataset.rmi, 1); draw(); });
    $$("[data-rmf]", el).forEach((b) => b.onclick = () => { keep(); D.files.splice(+b.dataset.rmf, 1); draw(); });
    const mic = $("[data-mic]", el); if (mic) mic.onclick = () => talk(mic, say, (t) => { keep(); D.text = [D.text, t].filter(Boolean).join(" "); draw(); });
    $("[data-send]", el).onclick = async (e) => {
      keep(); const b = e.currentTarget; if (!D.images.length && !D.files.length && !D.model.trim() && D.text.trim().length < 3) return toast("Tag et billede, eller skriv, hvad det er");
      b.disabled = true; say("Sender"); try { await onSend({ question: D.text.trim(), images: await fit(D.images, D.files), files: D.files, codes: D.codes, transcript: D.transcript, manufacturer: D.maker.trim(), model: D.model.trim() }); } catch (err) { say(""); toast(err.message || "Kunne ikke sendes"); }
    };
  };
  draw();
}
let rec = null;
async function talk(btn, say, done) {
  if (rec) { rec.stop(); return; }
  let stream; try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch { return toast("Jarvis må ikke bruge mikrofonen. Giv lov i browserens indstillinger."); }
  const parts = []; rec = new MediaRecorder(stream); rec.ondataavailable = (e) => e.data.size && parts.push(e.data);
  const max = setTimeout(() => rec?.stop(), 45000);
  rec.onstop = async () => { clearTimeout(max); stream.getTracks().forEach((t) => t.stop()); const type = rec.mimeType; rec = null; btn.classList.remove("on"); say("Skriver det ud"); try { const t = await speech(new Blob(parts, { type })); say(""); t ? done(t) : toast("Jeg hørte ikke noget. Prøv igen."); } catch (e) { say(""); toast(e.message || "Talen kunne ikke skrives ud"); } };
  rec.start(); btn.classList.add("on"); $(".tk-say", btn.closest(".card"))?.replaceChildren("Taler du? Tryk på mikrofonen igen, når du er færdig.");
}

// ---------------- forsiden ----------------
async function home(el) {
  const fejl = S.mode === "fejl", viden = S.mode === "viden";
  const modes = [["", "Undersøg"], ["fejl", "Find en fejl"], ["viden", "Mine ting"]];
  el.innerHTML = `<div class="tk-head"><h2>Teknik</h2><p class="tk-read" role="status"></p></div><nav class="tk-tabs" aria-label="Teknik">${modes.map(([k, l]) => `<button type="button" class="chip ${S.mode === k ? "on" : ""}" aria-pressed="${S.mode === k}" data-mode="${k}">${l}</button>`).join("")}</nav>
    ${viden ? "" : `<div class="card tk-new"></div>`}<div class="tk-lists"><p class="muted">Henter</p></div>`;
  $$("[data-mode]", el).forEach((b) => b.onclick = () => { const g = (k) => $(`.tk-new [data-${k}]`, el)?.value; S.draft.text = g("text") ?? S.draft.text; S.draft.maker = g("maker") ?? S.draft.maker; S.draft.model = g("model") ?? S.draft.model; nav("home", 0, { mode: b.dataset.mode }); });
  if (!viden) composer($(".tk-new", el), { D: S.draft, tip: "Tag ét billede af tingen og ét af typeskiltet. Så finder jeg den rigtige manual.", button: fejl ? "Find fejlen" : "Undersøg", hint: fejl ? "Hvad er der galt? Skriv, hvad du ser, hører eller lugter" : undefined, onSend: async (body) => { if (fejl) body.question = `Fejl: ${body.question || "find ud af, hvad der er galt"}`; const inv = await post("/investigations", body); S.draft = blank(); start(inv.id); nav("inv", inv.id); } });
  let o, h; const lists = $(".tk-lists", el);   // svarer serveren ikke, bliver billeder og tekst ovenfor stående
  const load = async () => { try { [o, h] = await Promise.all([get("/overview"), get("/research-history")]); return true; } catch (e) { if (here(el)) { lists.innerHTML = `<p class="tk-warn">${esc(e.message || "Serveren svarer ikke")}</p><button class="btn sub sm" type="button" data-igen>Prøv igen</button>`; $("[data-igen]", lists).onclick = async () => { if (await load()) fill(); }; } return false; } };
  const fill = () => { if (!here(el)) return; meta = o;
  $(".tk-read", el).textContent = [`${(o.objects_list || []).length} ting`, `${o.knowledge} oplysninger`, (o.due || []).length ? `${o.due.length} forfalden${o.due.length > 1 ? "e" : ""}` : ""].filter(Boolean).join(" · ");
  const invs = h.investigations || [], objs = (o.objects_list || []).map((x) => ({ ...x, cover: invs.find((i) => i.object_id === x.id && i.cover)?.cover }));
  $(".tk-lists", el).innerHTML = objs.length || invs.length ? `${fejl ? "" : Pl.dueHTML(o.due)}<form class="tk-find" role="search"><input type="search" aria-label="Søg i det, Jarvis ved" placeholder="Søg i ${o.knowledge} oplysninger" maxlength="300"><button class="btn sub" type="submit">Søg</button></form><div class="tk-hits"></div>
    ${objs.length ? `<h3>${fejl ? "Eller vælg en ting, jeg kender" : "Det kender jeg"}</h3><div class="tk-grid">${objs.map((x) => K.rowHTML(x, "obj")).join("")}</div>` : ""}
    ${invs.length ? `<h3>Undersøgelser</h3><div class="tk-grid">${invs.slice(0, 20).map((x) => K.rowHTML(x, "inv")).join("")}</div>` : ""}` : `<p class="muted tk-empty">${viden ? "Jeg har ikke undersøgt noget endnu. Tryk på Undersøg, og tag det første billede." : "Alt, du undersøger, bliver gemt her og kan åbnes på dine andre enheder."}</p>`;
  thumbs(el); rows(el);
  $$("[data-care]", el).forEach((b) => b.onclick = () => nav("obj", +b.dataset.care, { tab: "pleje" }));
  if (fejl) $$("[data-obj]", lists).forEach((b) => b.onclick = () => nav("obj", +b.dataset.obj, { tab: "fejl" }));   // direkte til fejlfindingen
  const f = $(".tk-find", el); if (f) f.onsubmit = async (e) => {
    e.preventDefault(); const q = $("input", f).value.trim(), out = $(".tk-hits", el); if (q.length < 2) return out.replaceChildren(); out.innerHTML = `<p class="muted">Søger</p>`;
    try { const r = await get(`/knowledge?q=${encodeURIComponent(q)}`); out.innerHTML = r.results.length || r.objects.length ? `<div class="tk-grid">${r.objects.map((x) => K.rowHTML(x, "obj")).join("")}</div>${r.results.map((x) => `<div class="tk-hit"><button class="tk-link" type="button" data-obj="${x.object_id}">${esc(x.object)}${x.component ? `, ${esc(x.component)}` : ""}</button>${K.factHTML(x, { actions: false })}</div>`).join("")}` : `<p class="muted">Det ved jeg ikke noget om endnu.</p>`; rows(out); } catch (err) { out.innerHTML = `<p class="tk-warn">${esc(err.message)}</p>`; }
  };
  };
  if (await load()) fill();
}
function rows(el) { $$("[data-obj]", el).forEach((b) => b.onclick = () => nav("obj", +b.dataset.obj, b.dataset.go ? { tab: b.dataset.go } : {})); $$("[data-inv]", el).forEach((b) => b.onclick = () => nav("inv", +b.dataset.inv)); }

// ---------------- en undersøgelse ----------------
const running = new Set();
/** Sætter serveren i gang. Kaldet varer op til fire minutter; fremskridt hentes ved siden af, så siden gerne må lukkes. */
async function start(id) {
  if (running.has(id)) return; running.add(id);
  try { for (let i = 0; i < 4; i++) { const r = await post(`/investigations/${id}/run`, {}, 295000); if (r.status !== "paused") break; } }
  catch (e) { if (e.status !== 409 && e.status !== 0) toast(e.message || "Undersøgelsen stoppede"); }
  finally { running.delete(id); }
}
async function investigation(el) {
  const id = S.id; let r = await get(`/investigations/${id}`); if (!here(el)) return; let shown = "";
  const draw = () => {
    const live = r.status === "running" || (r.status === "queued" || r.status === "paused") && running.has(id), known = r.object_id && r.status !== "running";
    const sure = r.identity?.status === "identified", open = $("[data-steps]", el)?.open, miss = r.identity?.missing || [], more = !live && (miss.length || ["needs_input", "done"].includes(r.status));
    el.innerHTML = `<button class="btn ghost sm" type="button" data-home>Tilbage</button>
      <div class="card">${K.scanHTML(r.images, r.marks, live)}${r.question && !(r.diagnosis && !live) ? `<p class="tk-q">${esc(r.question)}</p>` : ""}${K.answerHTML(r)}${K.safetyHTML(r.safety)}${r.status === "done" ? "" : K.progressHTML(r.steps, r.status, open)}
        ${live ? `<div class="row tk-act"><button class="btn ghost sm" type="button" data-cancel>Stop</button></div>` : !["done", "needs_input"].includes(r.status) ? `<div class="row tk-act"><button class="btn sm" type="button" data-run>${r.status === "failed" ? "Prøv igen" : "Fortsæt"}</button></div>` : ""}</div>
      ${more && !sure ? `<div class="card tk-need"><h3>Hjælp mig med at blive sikker</h3>${miss.length ? `<ul>${miss.map((m) => `<li>${esc(m)}</li>`).join("")}</ul>` : ""}<div class="tk-add"></div></div>` : ""}
      ${r.diagnosis && !live ? `<div class="card">${K.diagnosisHTML({ ...r.diagnosis, id: r.stored?.diagnosis_id })}</div>` : ""}
      ${r.identity?.name ? `<div class="card">${K.identityHTML(r.identity)}${known ? `<div class="tk-tiles"><button class="btn" type="button" data-obj="${r.object_id}">Åbn tingen</button><button class="btn sub" type="button" data-obj="${r.object_id}" data-go="pleje">Vedligehold</button></div>` : ""}</div>` : ""}
      ${r.files.filter((f) => f.cad).map((f) => K.cadHTML(f.cad, f.id)).join("")}<div class="tk-3d"></div>
      ${more && sure ? `<details class="card"><summary>Forkert ting, eller vil du tilføje mere?</summary><div class="tk-add"></div></details>` : ""}
      ${r.status === "done" ? `<details class="card"><summary>Sådan blev den undersøgt</summary>${K.stepsHTML(r.steps, r.status)}${(r.notes || []).map((n) => `<p class="muted">${esc(n)}</p>`).join("")}${(r.unknown || []).length ? `<p><b>Det fandt jeg ikke svar på:</b> ${r.unknown.map(esc).join("; ")}</p>` : ""}</details>` : ""}
      ${live ? "" : `<button class="btn ghost sm tk-del" type="button" data-del>Slet undersøgelsen</button>`}`;
    $("[data-home]", el).onclick = () => nav("home"); rows(el); thumbs(el); models(el);
    const on = (s, f) => { const b = $(s, el); if (b) b.onclick = f; };
    on("[data-run]", () => { start(id); r.status = "running"; draw(); poll(); });
    on("[data-cancel]", async () => { r = await post(`/investigations/${id}/cancel`); draw(); });
    on("[data-del]", async () => { if (!confirm("Slet undersøgelsen med billeder og filer? Det, jeg har lært om tingen, bliver.")) return; await api(`/api/engineering/investigations/${id}`, { method: "DELETE" }); nav("home"); });
    const add = $(".tk-add", el); if (add) composer(add, { D: blank(), button: "Undersøg igen", onSend: async (b) => { r = await post(`/investigations/${id}/input`, b); start(id); r.status = "running"; draw(); poll(); } });
    if (r.diagnosis && r.stored?.diagnosis_id) diagnosis(el, () => investigation(el));
  };
  const poll = () => { clearTimeout(timer); timer = setTimeout(async () => {
    if (!here(el) || S.page !== "inv" || S.id !== id) return;
    try { const n = await get(`/investigations/${id}`); if (!here(el)) return; const sig = JSON.stringify([n.status, n.steps, n.identity?.confidence]); r = n; if (sig !== shown) { shown = sig; draw(); } } catch {}
    if (r.status === "running" || running.has(id)) poll();
  }, 1800); };
  draw(); if (r.status === "queued" && !running.has(id)) start(id); if (["running", "queued", "paused"].includes(r.status)) poll();
}

// ---------------- en ting, Jarvis kender ----------------
async function object(el) {
  const id = S.id, [o, m, c0] = await Promise.all([get(`/objects/${id}`), meta ? meta : get("/overview"), get(`/objects/${id}/care`)]); if (!here(el)) return; meta = m; let care = c0; o.owned = care.owned;
  const by = Object.fromEntries(o.components.map((c) => [c.name, c.id])), links = o.system?.links || [], P = o.components.map((c) => ({ id: c.id, name: c.name }));
  el.innerHTML = `<button class="btn ghost sm" type="button" data-home>Tilbage</button><div class="tk-idh tk-top"><h2>${esc(o.owned.nickname || o.name)}</h2>${K.badge(K.STATUS, o.status)}</div>
    <nav class="tk-tabs" role="tablist">${K.TABS.map(([k, l]) => `<button type="button" role="tab" class="chip ${S.tab === k ? "on" : ""}" aria-selected="${S.tab === k}" data-tab="${k}">${l}</button>`).join("")}</nav><div class="tk-body"></div>`;
  $("[data-home]", el).onclick = () => nav("home"); const body = $(".tk-body", el);
  const show = async () => {
    $$("[data-tab]", el).forEach((b) => { b.classList.toggle("on", b.dataset.tab === S.tab); b.setAttribute("aria-selected", b.dataset.tab === S.tab); });
    { const t = $(".tk-tabs", el), on = $(".tk-tabs .on", el); if (on) t.scrollLeft = on.offsetLeft - t.offsetLeft - 40; }
    await VIEWS[S.tab](body); rows(body); thumbs(body); facts(body, () => object(el));
  };
  const askBox = (cid = null) => `<form class="tk-find" data-ask="${cid || ""}"><input aria-label="Spørg" placeholder="${cid ? "Spørg om delen" : "Spørg om tingen"}" maxlength="1000"><button class="btn sub" type="submit">Spørg</button></form><div class="tk-ans" role="status"></div>`;
  const bindAsk = (w) => $$("[data-ask]", w).forEach((f) => f.onsubmit = async (e) => {
    e.preventDefault(); const q = $("input", f).value.trim(), out = f.nextElementSibling; if (q.length < 2) return; out.innerHTML = `<p class="muted">Tænker</p>`;
    try { const r = await post("/ask", { object_id: id, component_id: +f.dataset.ask || null, question: q }); const { md } = await import("./md.js"); out.innerHTML = `<div class="tk-answer">${md(r.answer)}</div>${r.lines.length ? `<details><summary>Det bygger svaret på</summary><ol class="tk-lines">${r.lines.map((l) => `<li>${esc(l)}</li>`).join("")}</ol></details>` : ""}`; } catch (err) { out.innerHTML = `<p class="tk-warn">${esc(err.message)}</p>`; }
  });
  const component = async (w, cid) => { const c = await get(`/components/${cid}`); if (!here(w)) return; w.innerHTML = K.componentHTML(c, meta.kinds) + askBox(cid); rows(w); bindAsk(w); facts(w, () => component(w, cid)); };
  const VIEWS = {
    overblik(b) {
      const specs = o.facts.filter((f) => f.kind === "spec"), man = K.bestManual(o.documents), next = [...care.items].sort((x, y) => (x.next_due < y.next_due ? -1 : 1))[0], cover = o.investigations.find((x) => x.cover)?.cover;
      const why = K.explainHTML(o), own = Object.values(care.owned).some(Boolean);
      b.innerHTML = `<div class="card"><div class="tk-scanbox">${cover ? K.scanHTML([cover]) : ""}</div>${K.hudHTML(o)}${o.summary ? `<p>${esc(o.summary)}</p>` : ""}${askBox()}
          <div class="tk-tiles"><button class="btn sub" type="button" data-tabgo="fejl">Den virker ikke</button>${man ? `<a class="btn sub" href="${esc(man.url)}" target="_blank" rel="noopener noreferrer">Åbn manualen</a>` : `<button class="btn sub" type="button" data-tabgo="alt" data-secgo="dokumenter">Dokumenter</button>`}${Mo.outer(o.system?.geometry) ? `<button class="btn sub" type="button" data-tabgo="alt" data-secgo="model">Tegning og 3D</button>` : ""}<button class="btn sub" type="button" data-tabgo="pleje">${next ? `<span>${esc(next.title)}<small>${next.due === "late" ? "Overskredet" : Pl.da(next.next_due)}</small></span>` : "Vedligehold"}</button></div>${K.safetyHTML(o.safety)}</div>
        ${why ? `<details class="card tk-how"><summary>Sådan virker den</summary>${why}</details>` : ""}
        <details class="card" ${specs.length && specs.length < 7 ? "open" : ""}><summary>Mærke, model og data</summary><dl class="tk-dl">${[["Type", o.type], ["Mærke", o.manufacturer], ["Model", o.model], ["Genkendelse", K.pct(o.confidence)]].filter(([, v]) => v).map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join("")}</dl>${specs.map((f) => K.factHTML(f)).join("")}</details>
        ${Pl.ownedHTML(care.owned)}
        ${o.related.length ? `<div class="card"><h3>Ligner noget, jeg kender</h3>${o.related.map((r) => `<p><button class="tk-link" type="button" data-obj="${r.id}">${esc(r.name)}</button> <small class="muted">${esc(r.why)}</small></p>`).join("")}</div>` : ""}
        <div class="row tk-act"><button class="btn sub sm" type="button" data-pdf>Rapport som PDF</button><button class="btn sub sm" type="button" data-qr>QR-mærkat</button><button class="btn sub sm" type="button" data-again>Undersøg igen</button></div>`;
      const scanned = o.investigations.find((x) => x.cover); if (scanned) get(`/investigations/${scanned.id}`).then((r) => { const w = $(".tk-scanbox", b); if (w && r.marks?.length) { w.innerHTML = K.scanHTML(r.images, r.marks); thumbs(w); } }).catch(() => {});
      $$("[data-tabgo]", b).forEach((k) => k.onclick = () => { S.tab = k.dataset.tabgo; if (k.dataset.secgo) S.sec = k.dataset.secgo; show(); scrollTo?.({ top: 0 }); });
      const busy = (s, f) => { const k = $(s, b); k.onclick = async () => { k.disabled = true; try { await f(); } catch (e) { toast(e.message || "Filen kunne ikke laves"); } k.disabled = false; }; };
      busy("[data-pdf]", () => Pl.saveReport(o, care)); busy("[data-qr]", () => Pl.saveLabel(o)); Pl.bind(b, id, { post, put, del, changed: () => object(el) });
      bindAsk(b); $("[data-again]", b).onclick = async (e) => { e.currentTarget.disabled = true; try { const inv = await post("/research", { object_id: id }); start(inv.id); nav("inv", inv.id); } catch (err) { toast(err.message); e.target.disabled = false; } };
    },
    /** Alt det, man sjældent har brug for: ét afsnit ad gangen, hentet først når det åbnes. */
    async alt(b) {
      const n = { dele: o.components.length, dokumenter: o.documents.length, viden: o.facts.length };
      b.innerHTML = K.SECTIONS.map(([k, l]) => `<details class="tk-sec" data-sec="${k}"><summary><b>${l}</b>${n[k] ? `<small>${n[k]}</small>` : ""}</summary><div class="tk-body"></div></details>`).join("");
      const fill = async (d) => { if (d.dataset.full) return; d.dataset.full = 1; const w = $(".tk-body", d); try { await VIEWS[d.dataset.sec](w); rows(w); thumbs(w); facts(w, () => object(el)); } catch (e) { delete d.dataset.full; w.innerHTML = `<p class="tk-warn">${esc(e.message)}</p>`; } };
      $$("[data-sec]", b).forEach((d) => { d.ontoggle = () => { if (d.open) { S.sec = d.dataset.sec; fill(d); } }; });
      const first = $(`[data-sec="${S.sec}"]`, b); if (first) { first.open = true; await fill(first); }
    },
    dele(b) {
      const svg = K.systemSVG(P, links);
      b.innerHTML = `${svg ? `<div class="card">${svg}<p class="muted tk-lim">Principskitse: viser, hvad der hænger sammen, ikke mål eller placering. Tryk på en del.</p></div>` : ""}<div class="tk-chips">${o.components.map((c) => `<button type="button" class="chip" data-comp="${c.id}">${esc(c.name)}</button>`).join("") || `<p class="muted">Ingen dele fundet endnu.</p>`}</div><div class="card tk-one" hidden></div>`;
      const pick = (cid) => { const w = $(".tk-one", b); S.open = cid; w.hidden = false; $$(".chip[data-comp]", b).forEach((x) => x.classList.toggle("on", +x.dataset.comp === cid)); $$("g[data-comp]", b).forEach((x) => x.classList.toggle("on", +x.dataset.comp === cid)); w.innerHTML = `<p class="muted">Henter</p>`; component(w, cid).then(() => w.scrollIntoView({ block: "nearest", behavior: "smooth" })).catch((e) => { w.innerHTML = `<p class="tk-warn">${esc(e.message)}</p>`; }); };
      $$("[data-comp]", b).forEach((x) => { x.onclick = () => pick(+x.dataset.comp); x.onkeydown = (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pick(+x.dataset.comp); } }; });
      if (S.open) pick(S.open);
    },
    async model(b) {
      b.innerHTML = `<p class="muted">Henter</p>`; const all = await Promise.all(o.investigations.slice(0, 6).map((i) => get(`/investigations/${i.id}`).catch(() => null))); if (!here(b)) return;
      const cad = all.filter(Boolean).flatMap((i) => i.files.filter((f) => f.cad)), found = o.documents.filter((d) => d.doc_type === "cad");
      const geo = o.system?.geometry || null, file = Pl.fileName(o);
      const specs = o.facts.filter((f) => f.kind === "spec" && f.name && f.status !== "hypothesis").map((f) => [f.name, f.text, K.KNOW[f.status]?.[0] || ""]);
      b.innerHTML = `${Mo.cardHTML(geo, esc, { specs })}${cad.map((f) => K.cadHTML(f.cad, f.id)).join("")}<div class="tk-3d"></div>${found.length ? `<div class="card"><h3>CAD fundet på nettet</h3>${K.docsHTML(found)}<p class="muted tk-lim">Hent filen hos kilden, og tilføj den til en undersøgelse. Så læser jeg den.</p></div>` : ""}${cad.length ? "" : `<p class="muted tk-lim">Har du en rigtig CAD-fil (STL, OBJ, STEP, DXF, IFC eller FreeCAD), så tilføj den til en undersøgelse. Så viser jeg den i stedet.</p>`}`;
      const dims = $("[data-dims]", b); if (dims) dims.onsubmit = async (e) => { e.preventDefault(); const k = $("button", dims); k.disabled = true; try { const v = Object.fromEntries([...new FormData(dims)].filter(([, x]) => String(x).trim()).map(([n, x]) => [n, Pl.pris(x)])); if (!Object.keys(v).length) throw new Error("Skriv målene i mm"); o.system = { ...(o.system || {}), geometry: await put(`/objects/${id}/dimensions`, v) }; delete b.closest("[data-sec]")?.dataset.full; await VIEWS.model(b); } catch (err) { toast(err.message || "Målene kunne ikke gemmes"); k.disabled = false; } };
      $$("[data-bp]", b).forEach((k) => k.onclick = async () => { k.disabled = true; try { const S = Mo.sheet(geo, { specs, name: o.owned.nickname || o.name, model: [o.manufacturer, o.model].filter(Boolean).join(" "), date: Pl.da(new Date().toISOString()) }), t = k.dataset.bp;
        if (t === "dxf") await Pl.give(new Blob([S.ark.dxf()], { type: "application/dxf" }), `${file} måltegning.dxf`); else if (t === "stl") await Pl.give(new Blob([Mo.stl(Mo.build3d(geo))], { type: "model/stl" }), `${file}.stl`);
        else { const { sheetsToPdf } = await import("./svg-pdf.js"); await Pl.give(new Blob([await sheetsToPdf([{ svg: S.ark.svg(), w: S.ark.w, h: S.ark.h, title: "Måltegning" }], { title: `${o.name} – måltegning` })], { type: "application/pdf" }), `${file} måltegning.pdf`); } } catch (err) { toast(err.message || "Filen kunne ikke laves"); } k.disabled = false; });
      models(b, (name) => by[Object.keys(by).find((k) => k.toLowerCase() === name.toLowerCase())], (w, cid) => component(w, cid), () => Mo.build3d(o.system?.geometry));
    },
    dokumenter(b) { b.innerHTML = `<div class="card">${K.docsHTML(o.documents)}</div>`; },
    fejl(b) {
      const known = o.facts.filter((f) => f.kind === "failure");
      b.innerHTML = `<form class="card tk-sym"><h3>Hvad er der galt?</h3><textarea rows="2" maxlength="1500" aria-label="Beskriv fejlen" placeholder="Den larmer, når den centrifugerer"></textarea><button class="btn" type="submit">Find mulige årsager</button></form><div class="tk-gbox"></div>
        ${o.diagnoses.map((d) => `<div class="card">${K.diagnosisHTML(d)}</div>`).join("")}${known.length ? `<div class="card"><h3>Typiske fejl</h3>${known.map((f) => K.factHTML(f)).join("")}</div>` : ""}${Pl.soundHTML(care.log)}`;
      Pl.bindSound(b, id, care.log, { post });
      const open = o.diagnoses.find((d) => d.outcome === "open" && Pl.nextCause(d) !== null), g = $(".tk-gbox", b);
      if (open) { g.innerHTML = `<div class="card"><h3>${esc(open.symptom)}</h3><p>Jeg kan føre dig gennem kontrollerne én ad gangen.</p><button class="btn" type="button" data-guide>Led mig igennem</button></div>`;
        $("[data-guide]", g).onclick = () => Pl.runGuide($(".card", g), open, { outcome: (i, v) => post(`/diagnoses/${open.id}/outcome`, { cause: i, outcome: v }), close: () => object(el),
          plan: async (i) => { toast("Skriver planen"); await post("/repair-plan", { diagnosis_id: open.id, cause: i }, 180000); await object(el); $(".tk-plan", el)?.scrollIntoView({ behavior: "smooth" }); } }); }
      $(".tk-sym", b).onsubmit = async (e) => { e.preventDefault(); const t = $("textarea", b).value.trim(), s = $("button", e.target); if (t.length < 3) return toast("Beskriv fejlen med et par ord"); s.disabled = true; s.textContent = "Leder"; try { await post("/diagnose", { object_id: id, symptom: t }, 180000); await object(el); } catch (err) { toast(err.message); s.disabled = false; s.textContent = "Find mulige årsager"; } };
      diagnosis(b, () => object(el));
    },
    pleje(b) { b.innerHTML = Pl.careHTML(care); Pl.bind(b, id, { post, put, del, changed: (c) => { care = c; VIEWS.pleje(b); } }); },
    viden(b) {
      const n = o.counts, groups = Object.keys(meta.kinds).filter((k) => o.facts.some((f) => f.kind === k));
      b.innerHTML = `<div class="card"><p>${Object.entries(n).map(([k, v]) => `${K.badge(K.KNOW, k)} ${v}`).join(" ")}</p>${groups.map((k) => `<details><summary>${esc(meta.kinds[k])} (${o.facts.filter((f) => f.kind === k).length})</summary>${o.facts.filter((f) => f.kind === k).map((f) => `${f.component ? `<small class="muted">${esc(f.component)}</small>` : ""}${K.factHTML(f)}`).join("")}</details>`).join("") || `<p class="muted">Ingen viden endnu.</p>`}</div>
        <form class="card tk-know"><h3>Lær mig noget</h3><div class="tk-two"><label>Del<select data-c><option value="">Hele tingen</option>${o.components.map((c) => `<option value="${c.id}">${esc(c.name)}</option>`).join("")}</select></label><label>Slags<select data-k>${Object.entries(meta.kinds).map(([k, l]) => `<option value="${k}" ${k === "note" ? "selected" : ""}>${esc(l)}</option>`).join("")}</select></label></div><textarea rows="2" maxlength="2000" aria-label="Oplysning" placeholder="Remmen blev skiftet i maj 2026"></textarea><button class="btn sub" type="submit">Gem</button></form>
        <div class="card"><h3>Undersøgelser</h3>${o.investigations.map((x) => K.rowHTML(x, "inv")).join("") || `<p class="muted">Ingen.</p>`}</div><button class="btn ghost sm tk-del" type="button" data-delobj>Glem alt om tingen</button>`;
      $(".tk-know", b).onsubmit = async (e) => { e.preventDefault(); const t = $("textarea", e.target).value.trim(); if (t.length < 2) return; try { const r = await post("/knowledge/update", { object_id: id, component_id: +$("[data-c]", b).value || null, kind: $("[data-k]", b).value, text: t }); toast(r.action === "conflict" ? "Gemt. Den er uenig med noget, jeg ved i forvejen, så begge vises." : "Gemt"); await object(el); } catch (err) { toast(err.message); } };
      $("[data-delobj]", b).onclick = async () => { if (!confirm(`Glem alt, jeg har lært om ${o.name}? Det kan ikke fortrydes.`)) return; await api(`/api/engineering/objects/${id}`, { method: "DELETE" }); nav("home"); };
    },
  };
  $$("[data-tab]", el).forEach((b) => b.onclick = () => { S.tab = b.dataset.tab; show().catch((e) => { body.innerHTML = `<p class="tk-warn">${esc(e.message)}</p>`; }); });
  await show();
}

// ---------------- fælles knapper ----------------
function facts(el, again) { $$("[data-ok],[data-no]", el).forEach((b) => b.onclick = async () => { const ok = "ok" in b.dataset; try { await post("/knowledge/verify", { id: +(b.dataset.ok || b.dataset.no), correct: ok }); toast(ok ? "Tak, det husker jeg" : "Markeret som forkert"); await again(); } catch (e) { toast(e.message); } }); }
function diagnosis(el, again) {
  $$("[data-diag]", el).forEach((w) => { const id = +w.dataset.diag; if (!id) return;
    $$("[data-plan]", w).forEach((b) => b.onclick = async () => { b.disabled = true; b.textContent = "Skriver planen"; try { const d = await post("/repair-plan", { diagnosis_id: id, cause: +b.dataset.plan }, 180000); w.outerHTML = K.diagnosisHTML(d); diagnosis(el, again); $(".tk-plan", el)?.scrollIntoView({ behavior: "smooth" }); } catch (e) { toast(e.message); b.disabled = false; b.textContent = "Lav reparationsplan"; } });
    $$("[data-out]", w).forEach((b) => b.onclick = async () => { b.disabled = true; try { const d = await post(`/diagnoses/${id}/outcome`, { cause: +b.dataset.i, outcome: b.dataset.out }); toast(b.dataset.out === "solved" ? "Godt. Det husker jeg til næste gang." : "Noteret"); w.outerHTML = K.diagnosisHTML(d); diagnosis(el, again); } catch (e) { toast(e.message); b.disabled = false; } });
  });
}
function models(el, compOf = () => 0, showComp = null, built = () => []) {
  $$("[data-view3d]", el).forEach((b) => b.onclick = async () => {
    const box = $(".tk-3d", el); b.disabled = true; S.view?.stop?.();
    try {
      const parts = b.dataset.built ? built() : K.modelParts(await (await blobOf(`/files/${b.dataset.view3d}`)).arrayBuffer(), b.dataset.fmt), M = await import("./teknik-3d.js"); if (!here(box)) return;
      box.innerHTML = `<div class="card"><div class="tk-stage"></div><label class="tk-ex">Skil ad<input type="range" min="0" max="100" value="0" data-ex ${parts.length < 2 ? "disabled" : ""}></label><label class="tk-check"><input type="checkbox" data-solo> Vis kun den valgte del</label><label class="tk-check"><input type="checkbox" data-solid> Massiv i stedet for hologram</label><div class="tk-chips">${parts.map((p, i) => `<button type="button" class="chip" data-p="${i}">${esc(p.name)}</button>`).join("")}</div><div class="tk-pi" role="status"></div></div>`;
      const info = (i) => { $$("[data-p]", box).forEach((x) => x.classList.toggle("on", +x.dataset.p === i)); const w = $(".tk-pi", box); if (i < 0) return w.replaceChildren(); const p = parts[i], cid = compOf(p.name); w.innerHTML = `<p><b>${esc(p.name)}</b> ${p.size.map((x) => (+x.toFixed(2)).toLocaleString("da-DK")).join(" × ")} <small class="muted">${p.sure === false ? "skønnet størrelse, mm" : p.sure ? "mm, fra dokumentationen" : "i filens enhed"}</small></p><div class="tk-pc"></div>`; if (cid && showComp) showComp($(".tk-pc", w), cid).catch(() => {}); };
      S.view = await M.mountModel($(".tk-stage", box), parts, info);
      $("[data-solid]", box).onchange = async (e) => { S.view.stop(); S.view = await M.mountModel($(".tk-stage", box), parts, info, { holo: !e.target.checked }); S.view.explode($("[data-ex]", box).value / 100); S.view.hideOthers($("[data-solo]", box).checked); info(-1); };
      $("[data-ex]", box).oninput = (e) => S.view.explode(e.target.value / 100); $("[data-solo]", box).onchange = (e) => S.view.hideOthers(e.target.checked);
      $$("[data-p]", box).forEach((x) => x.onclick = () => { const i = x.classList.contains("on") ? -1 : +x.dataset.p; S.view.select(i); info(i); }); box.scrollIntoView({ behavior: "smooth", block: "nearest" });
    } catch (e) { toast(e.message || "Modellen kunne ikke vises"); } finally { b.disabled = false; }
  });
}

/** #teknik=12 (QR-mærkat eller notifikation) → tingens side. */
export const fromHash = (h) => { const m = String(h).match(/^#teknik=(\d{1,9})$/); if (m) openTeknik("obj", +m[1]); return !!m; };

// Fra chatten: åbn en kendt ting, eller undersøg et billede til bunds
if (typeof document !== "undefined") document.addEventListener("click", (e) => { const b = e.target.closest?.("[data-teknik-obj]"); if (b) { openTeknik("obj", +b.dataset.teknikObj); document.dispatchEvent(new CustomEvent("jarvis-go", { detail: "teknik" })); } });
export function fromChat(image, text = "") { S.draft = { ...blank(), images: [image], text: String(text || "").slice(0, 1000) }; openTeknik("home", 0); document.dispatchEvent(new CustomEvent("jarvis-go", { detail: "teknik" })); }
