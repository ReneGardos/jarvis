// Fjernsyn: telefonen (eller tabletten/computeren) som fjernbetjening til Jarvis på fjernsynet – pegeplade, tastatur, sider, kamera og stemme.
// Selve skærmen kører på fjernsynet (skaerm-tv.js). Her parres der med kode, og der sendes bevægelser og tekst.
import { $, $$, esc, state, STT_API, toast } from "./core.js";
import { ApiError, api, isConnected } from "./account.js";
import { deviceName } from "./styring-core.js";
import { CODE_KEY, EDGES, LINK_TEXT, PAGES, appBase, handPointer, imageMsgs, normCode, pageName, tvAddress, tvUrl, typed, ways } from "./skaerm-core.js";
import { Link } from "./skaerm-link.js";

const LS = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch {} } };
const SS = { get: (k) => { try { return sessionStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { sessionStorage.setItem(k, v); } catch {} }, del: (k) => { try { sessionStorage.removeItem(k); } catch {} } };
const NAME = deviceName(navigator.userAgent, navigator.maxTouchPoints);
const KEYS = [["Enter", "Enter"], ["Backspace", "⌫"], ["Tab", "Tab"], ["Escape", "Esc"], ["ArrowLeft", "←"], ["ArrowUp", "↑"], ["ArrowDown", "↓"], ["ArrowRight", "→"]];

let root = null, deps = {}, links = [], cur = null, link = null, tv = {}, ask = null, busy = false, hands = null, rec = null, wake = null;
const on = () => !!root?.isConnected;
const err = (e) => toast(e instanceof ApiError ? e.message : "Fejl: " + e.message, 5000);

function stopHands() { hands?.stop(); hands = null; try { wake?.release(); } catch {} wake = null; if (link) link.send({ k: "up" }); }
function drop() { stopHands(); try { if (rec?.state === "recording") rec.stop(); } catch {} link?.stop(); link = null; tv = {}; }

export function renderSkaerm(view, d) {
  deps = d; drop();
  view.innerHTML = `<section class="skm"></section>`; root = view.firstElementChild;
  if (!isConnected()) {
    root.innerHTML = `<header class="skm-head"><h2>Fjernsyn</h2></header><div class="card"><p>Fjernsynet får adgang gennem din Jarvis-konto, så log ind først.</p><button class="btn sm" id="skmAcc" type="button">Log ind</button></div>`;
    $("#skmAcc").onclick = () => deps.go("account"); return;
  }
  root.innerHTML = `<header class="skm-head"><h2>Fjernsyn</h2><span class="skm-pill" id="skmPill" role="status"></span></header><div id="skmBody"><p class="muted">Henter …</p></div>`;
  root.addEventListener("click", click);
  const code = normCode(SS.get(CODE_KEY)); if (code.length === 6) ask = { code, name: "" };
  load();
}

async function load() {
  try { links = await api("/api/tv"); } catch (e) { if (!on()) return; $("#skmBody").innerHTML = `<div class="card"><p>${esc(e instanceof ApiError ? e.message : "Kan ikke få forbindelse til serveren.")}</p><button class="btn sm sub" data-skm="reload" type="button">Prøv igen</button></div>`; return; }
  if (!on()) return;
  LS.set("jarvis_tv_has", links.length ? "1" : ""); document.dispatchEvent(new Event("jarvis:tv"));
  const want = +LS.get("jarvis_tv_cur");
  cur = links.find((l) => l.id === want) || links[0] || null;
  if (ask && !ask.name) { try { ask.name = (await api("/api/tv/look", { method: "POST", body: { code: ask.code } })).name; } catch (e) { SS.del(CODE_KEY); ask = null; err(e); } }
  if (on()) draw();
}

function draw() {
  drop();
  const W = ways(navigator.userAgent, { presentation: "PresentationRequest" in window, touch: navigator.maxTouchPoints });
  const how = {
    kode: `<p>Åbn browseren på fjernsynet (eller på en computer, Google TV eller spillekonsol, der er sat til det), og gå til</p><p class="skm-url">${esc(tvAddress())}</p><p>Fjernsynet viser en kode. Skriv den ovenfor.</p>`,
    airplay: `<p>iPhone, iPad og Mac kan vise hele skærmen på et Apple TV eller et fjernsyn med AirPlay: åbn <b>Kontrolcenter → Skærmdublering</b>, og vælg fjernsynet. Så ses Jarvis præcis som på enheden – drej telefonen på langs for at fylde skærmen.</p>
      <p class="muted">Apple TV har ingen browser, så her er det enheden selv, der er skærmen, og du styrer direkte på den.</p>`,
    cast: `${W.find((w) => w.k === "cast").button ? `<p>Tryk her, og vælg fjernsynet i Chromes liste. Fjernsynet starter selv og åbner Jarvis – uden kode.</p><button class="btn sm" data-skm="cast" type="button">Cast til fjernsyn</button>`
      : `<p>iPhone og iPad kan ikke selv caste fra en hjemmeside. Har du en computer derhjemme med Jarvis-hjælperen (hjemmebasen), starter den Chromecasten for dig: tryk på skærm-ikonet øverst, og vælg fjernsynet under “Start Jarvis på”.</p>`}
      <p class="muted">Det samme ikon starter også LG- og Samsung-fjernsyn, som hjemmebasen har fundet, og computere, du har forbundet under Styring.</p>`,
  };
  const pair = `<section class="card skm-pair"><h3>${links.length ? "Forbind et fjernsyn mere" : "Forbind et fjernsyn"}</h3>
      ${ask ? `<div class="skm-ask"><p><b>Forbind ${esc(ask.name || "fjernsynet")}?</b></p><p>Fjernsynet bliver logget ind på din Jarvis-konto i 30 dage og viser dine samtaler og projekter. Sig kun ja, hvis det er et fjernsyn, du selv sidder foran.</p>
          <div class="row"><button class="btn" data-skm="yes" type="button">Ja, forbind</button><button class="btn sub" data-skm="no" type="button">Nej</button></div></div>`
      : `<form class="skm-code" id="skmCode"><input id="skmCodeIn" inputmode="text" autocapitalize="characters" autocomplete="off" autocorrect="off" spellcheck="false" maxlength="7" placeholder="Kode fra fjernsynet" aria-label="Kode fra fjernsynet"><button class="btn" type="submit">Forbind</button></form>`}
      ${W.map((w, i) => `<details${!links.length && i === 0 ? " open" : ""}><summary>${esc(w.title)}</summary>${how[w.k]}</details>`).join("")}
      <details><summary>Webcam ved fjernsynet</summary><p>Kamera og mikrofon skal sidde i den enhed, der viser Jarvis – typisk en computer sat til fjernsynet. Så kan Jarvis se det, du holder op, og du kan tale med den fra sofaen.
        Et fjernsyns egen browser og en Chromecast har ikke noget kamera.</p></details></section>`;
  if (!cur) { $("#skmPill").textContent = ""; $("#skmBody").innerHTML = pair; wire(); return; }
  $("#skmBody").innerHTML = `
    ${links.length > 1 ? `<div class="skm-pick">${links.map((l) => `<button type="button" data-skm="pick:${l.id}"${l.id === cur.id ? ' class="on"' : ""}>${esc(l.name)}</button>`).join("")}</div>` : ""}
    <p class="skm-now" id="skmNow">${esc(cur.name)}</p>
    <div class="skm-pad" id="skmPad" tabindex="0" aria-label="Pegeplade: før fingeren for at flytte markøren på fjernsynet, tryk for at klikke"><span id="skmHint">Før fingeren her for at flytte markøren.<br>Tryk = klik · to fingre = rul · hold = træk</span></div>
    <div class="skm-keys"><button type="button" data-skm="tap">Klik</button><button type="button" data-skm="rtap">Højreklik</button>${KEYS.map(([k, l]) => `<button type="button" data-skm="key:${k}" aria-label="${k}">${l}</button>`).join("")}</div>
    <form class="skm-type" id="skmType"><input id="skmText" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="send" placeholder="Skriv her – det står på fjernsynet med det samme" aria-label="Skriv på fjernsynet"></form>
    <h3>Gå til</h3><div class="skm-chips">${PAGES.map(([k, l]) => `<button type="button" data-skm="go:${k}">${l}</button>`).join("")}</div>
    <h3>Kast op på fjernsynet</h3>
    <div class="skm-throw"><div class="skm-chips"><button type="button" data-skm="img">Billede</button><button type="button" data-skm="foto">Tag et foto til Jarvis</button><button type="button" data-skm="clear" id="skmClear" hidden>Ryd skærmen</button></div>
      <textarea id="skmBoard" placeholder="Tekst, der skal stå stort på fjernsynet" aria-label="Tekst til fjernsynet"></textarea><div class="skm-chips"><button type="button" data-skm="say">Vis teksten</button></div>
      <input type="file" id="skmFile" accept="image/*" hidden><input type="file" id="skmShot" accept="image/*" capture="environment" hidden></div>
    <h3>Hænder og stemme fra denne enhed</h3>
    <div class="skm-chips"><button type="button" data-skm="hands" id="skmHandsBtn" aria-pressed="false">Styr med hænderne</button><button type="button" data-skm="talk" id="skmTalk" aria-pressed="false">Tal til Jarvis</button></div>
    <p class="muted">Stil enheden, så kameraet ser dig. Peg for at flytte markøren, og knib tommel og pegefinger sammen for at klikke. Hold knibet for at trække.</p>
    <div class="skm-hands" id="skmHands"></div>
    <h3>Kamera og stemme ved fjernsynet</h3>
    <div class="skm-chips"><button type="button" data-skm="cam" id="skmCam" aria-pressed="false">Kamera</button><button type="button" data-skm="snap">Vis Jarvis det, kameraet ser</button><button type="button" data-skm="mic" id="skmMic" aria-pressed="false">Samtale på fjernsynet</button></div>
    <p class="skm-note" id="skmNote" role="status" aria-live="polite"></p>
    <h3>Udvidet skærm</h3>
    <p class="muted">Træk et billede, et link eller markeret tekst ud til kanten af skærmen, og slip: så vises det på fjernsynet. På en computer glider musen over samme kant og ind på fjernsynet, og tastaturet følger med.</p>
    <div class="skm-chips" id="skmEdge">${Object.entries(EDGES).map(([k, l]) => `<button type="button" data-skm="edge:${k}">Fjernsynet står ${l}</button>`).join("")}<button type="button" data-skm="udvid" id="skmUdvid" aria-pressed="true">Slået til</button></div>
    <h3>Størrelse på fjernsynet</h3>
    <div class="skm-chips">${[[1, "Normal"], [1.25, "Større"], [1.5, "Størst"]].map(([v, l]) => `<button type="button" data-skm="zoom:${v}">${l}</button>`).join("")}</div>
    <div class="skm-end"><button class="btn sub danger" data-skm="unlink" type="button">Afbryd fjernsynet</button></div>
    ${pair}`;
  wire(); connect();
}

function wire() {
  const f = $("#skmCode");
  if (f) f.onsubmit = async (e) => {
    e.preventDefault();
    const code = normCode($("#skmCodeIn").value);
    if (code.length !== 6) return toast("Koden er på 6 tegn");
    try { ask = { code, name: (await api("/api/tv/look", { method: "POST", body: { code } })).name }; draw(); } catch (x) { err(x); }
  };
  const t = $("#skmText");
  if (t) {
    let was = "";
    t.addEventListener("input", () => { for (const m of typed(was, t.value)) link?.send(m); was = t.value; });
    $("#skmType").onsubmit = (e) => { e.preventDefault(); link?.send({ k: "key", v: "Enter" }); t.value = was = ""; };
    t.addEventListener("keydown", (e) => { if (!t.value && ["Backspace", "Tab", "Escape", "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key)) { e.preventDefault(); link?.send({ k: "key", v: e.key }); } });
  }
  if ($("#skmPad")) pad($("#skmPad"));
  for (const [id, to] of [["skmFile", "board"], ["skmShot", "chat"]]) { const f = $("#" + id); if (f) f.onchange = async () => { const file = f.files?.[0]; f.value = ""; if (file) throwImage(file, to); }; }
}

const note = (t) => { const n = $("#skmNote"); if (n) n.textContent = t; };

function shrink(file, max = 1600) {
  return new Promise((ok, no) => { const img = new Image(), url = URL.createObjectURL(file); img.onerror = () => { URL.revokeObjectURL(url); no(new Error("Kunne ikke læse billedet")); };
    img.onload = () => { const k = Math.min(1, max / Math.max(img.width, img.height)), c = document.createElement("canvas"); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      const x = c.getContext("2d"); x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height); x.drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url); ok(c.toDataURL("image/jpeg", 0.8)); };
    img.src = url; });
}
async function throwImage(file, to) {
  try {
    const msgs = imageMsgs(await shrink(file), to);
    if (!msgs.length) return toast("Billedet er for stort til at sende");
    if (to === "chat") link?.send({ k: "go", page: "chat" });
    for (const m of msgs) link?.send(m);
    toast(to === "chat" ? "Sender fotoet til Jarvis på fjernsynet …" : "Sender billedet til fjernsynet …");
  } catch (e) { toast(e.message); }
}

/** Hænderne foran denne enheds kamera styrer markøren på fjernsynet. Billedet bliver på enheden – kun markørens plads sendes. */
async function toggleHands() {
  if (hands) { stopHands(); status(); return; }
  const b = $("#skmHandsBtn"); b.disabled = true;
  try {
    const H = await import("./holo-hands.js"); let st = {};
    hands = await H.startHands($("#skmHands"), { status: note, hands: (list, t) => { const r = handPointer(st, list, t); st = r.st; for (const m of r.msgs) link?.send(m); return st.pinch; } });
    try { wake = await navigator.wakeLock?.request("screen"); } catch {}
    note("Håndstyring er i gang. Peg for at flytte, knib for at klikke.");
  } catch (e) { hands = null; note(e.message); }
  b.disabled = false; status();
}

/** Tal ind på denne enhed: det sagte bliver til tekst og sendes til Jarvis på fjernsynet. */
async function toggleTalk() {
  if (rec) { if (rec.state === "recording") rec.stop(); return; }
  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) return toast("Denne browser kan ikke optage tale. Brug mikrofonen på tastaturet i skrivefeltet.");
  let stream; try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); } catch { return toast("Giv Jarvis adgang til mikrofonen for at tale"); }
  const chunks = [], r = (rec = new MediaRecorder(stream));
  r.ondataavailable = (e) => { if (e.data?.size) chunks.push(e.data); };
  r.onstop = async () => {
    stream.getTracks().forEach((t) => t.stop()); rec = null; status();
    const type = (r.mimeType || chunks[0]?.type || "audio/webm").split(";")[0], blob = new Blob(chunks, { type });
    if (blob.size < 1500) return note("Hørte ikke noget. Tryk, tal, og tryk igen.");
    note("Skriver det, du sagde …");
    try {
      const res = await fetch(STT_API + "?lang=" + (state.settings.lang === "en" ? "en" : "da"), { method: "POST", headers: { "Content-Type": type }, body: blob }), j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || "serveren svarede " + res.status);
      const t = String(j.text || "").trim();
      if (!t) return note("Hørte ikke noget.");
      if (!tv.edit) link?.send({ k: "go", page: "chat" });
      setTimeout(() => { link?.send({ k: "text", v: t }); link?.send({ k: "key", v: "Enter" }); }, tv.edit ? 0 : 900);
      note("Du sagde: " + t);
    } catch (e) { note("Kunne ikke skrive talen: " + (e.message || e)); }
  };
  r.start(); status(); note("Lytter … tryk igen, når du er færdig.");
  setTimeout(() => { if (rec === r && r.state === "recording") r.stop(); }, 60000);
}

const CAST_APP = "84912283", CAST_NS = "urn:x-cast:com.madmod.dashcast";      // DashCast: åben Cast-app, der viser en hjemmeside (samme som hjemmebasen bruger)
/** Chromes egen cast-vælger (Android og computer): fjernsynet starter selv og åbner Jarvis – uden kode og uden hjemmebase. */
async function chromeCast() {
  if (!window.cast?.framework) {
    await new Promise((ok, no) => {
      const t = setTimeout(() => no(new Error("Cast kunne ikke indlæses")), 12000);
      window.__onGCastApiAvailable = (ready) => { clearTimeout(t); ready ? ok() : no(new Error("Denne browser kan ikke caste. Brug Chrome.")); };
      const sc = document.createElement("script"); sc.src = "https://www.gstatic.com/cv/js/sender/v1/cast_sender.js?loadCastFramework=1"; sc.onerror = () => { clearTimeout(t); no(new Error("Cast kunne ikke indlæses")); };
      document.head.append(sc);
    });
  }
  const ctx = window.cast.framework.CastContext.getInstance();
  ctx.setOptions({ receiverApplicationId: CAST_APP, autoJoinPolicy: window.chrome.cast.AutoJoinPolicy.ORIGIN_SCOPED });
  try { await ctx.requestSession(); } catch (e) { if (e === "cancel" || e?.code === "cancel") return null; throw new Error("Der blev ikke fundet nogen Chromecast, eller forbindelsen blev afvist."); }
  const ses = ctx.getCurrentSession(), name = ses?.getCastDevice?.()?.friendlyName || "Chromecast";
  // Først nu, hvor et fjernsyn er valgt, laves forbindelsen – godkendt på forhånd, fordi det er dig selv, der trykker
  const t = await api("/api/tv/start", { method: "POST", body: { name }, tok: null });
  const l = await api("/api/tv/claim", { method: "POST", body: { code: t.code, phone: NAME } });
  try { await ses.sendMessage(CAST_NS, { url: `${tvUrl()}#s=${t.id}.${t.secret}`, force: true }); }
  catch (e) { await api(`/api/tv/${l.id}`, { method: "DELETE" }).catch(() => {}); throw new Error("Fjernsynet tog ikke imod siden."); }
  return l;
}
const canChromeCast = () => !!window.chrome && /Chrome\//.test(navigator.userAgent) && !/iPhone|iPad|CriOS/.test(navigator.userAgent);

/** Cast-knappen i topbjælken, som i en tv-app: en liste over fjernsyn. Forbundne fjernsyn får siden med det samme. Fjernsyn og computere,
 *  Jarvis selv kan starte (gennem hjemmebasen, Styring eller Chrome), åbner Jarvis af sig selv – uden kode. Bagefter står man ved fjernbetjeningen. */
export async function castMenu(anchor, page, go) {
  const old = document.querySelector(".skm-menu"); if (old) return old.remove();
  if (!isConnected()) return go("skaerm");
  const [list, targets] = await Promise.all([api("/api/tv"), api("/api/tv/targets").catch(() => [])]);
  LS.set("jarvis_tv_has", list.length ? "1" : "");
  const here = page && page !== "skaerm" ? [{ k: "show", kind: "clear" }, { k: "go", page }] : null;
  const post = (id) => (here ? api(`/api/tv/${id}/send`, { method: "POST", body: { to: "tv", msgs: here } }) : null);
  const send = async (l) => {
    LS.set("jarvis_tv_cur", String(l.id)); await post(l.id);
    toast(l.online ? (here ? `Viser ${pageName(page)} på ${l.name}` : `Forbundet til ${l.name}`) : `${l.name} svarer ikke. Åbn Jarvis-bogmærket på fjernsynet.`, l.online ? 3000 : 6000);
    go("skaerm");
  };
  const start = async (t) => {
    toast(`Starter Jarvis på ${t.name} …`, 20000);
    const l = await api("/api/tv/cast", { method: "POST", body: { kind: t.kind, id: t.id, base: appBase(), phone: NAME }, timeoutMs: 45000 });
    LS.set("jarvis_tv_cur", String(l.id)); LS.set("jarvis_tv_has", "1"); await post(l.id);       // siden venter i postkassen, til fjernsynet er startet
    toast(l.started ? `Jarvis starter på ${t.name}` : `${t.name} har fået beskeden – det kan tage et øjeblik`, 4000);
    go("skaerm");
  };
  const chrome = canChromeCast(), names = new Set(list.filter((l) => l.online).map((l) => l.name));
  const fresh = targets.filter((t) => !names.has(t.name));                          // et fjernsyn, der allerede kører Jarvis, står kun én gang
  if (list.length === 1 && list[0].online && !fresh.some((t) => t.ready) && !chrome) return send(list[0]);
  if (!list.length && !fresh.length && !chrome) return go("skaerm");
  const m = document.createElement("div"); m.className = "skm-menu"; m.setAttribute("role", "menu");
  m.innerHTML = `${list.length ? `<b>Vis på</b>${list.map((l) => `<button type="button" role="menuitem" data-l="${l.id}"><i class="${l.online ? "on" : ""}"></i>${esc(l.name)}</button>`).join("")}` : ""}
    ${fresh.length || chrome ? `<b>Start Jarvis på</b>${fresh.map((t, n) => `<button type="button" role="menuitem" data-t="${n}"${t.ready ? "" : " disabled"}><i class="${t.ready ? "on" : ""}"></i><span>${esc(t.name)}<small>${esc(t.ready ? t.way : t.why)}</small></span></button>`).join("")}
      ${chrome ? `<button type="button" role="menuitem" data-c="1"><i></i><span>Chromecast i nærheden<small>Vælg i Chromes liste</small></span></button>` : ""}` : ""}
    <button type="button" role="menuitem" data-add="1">Tilføj med kode</button>`;
  const r = anchor.getBoundingClientRect(); m.style.top = r.bottom + 6 + "px"; m.style.right = Math.max(8, innerWidth - r.right) + "px";
  document.body.append(m);
  const away = (e) => { if (!m.contains(e.target) && e.target !== anchor && !anchor.contains(e.target)) close(); }, close = () => { m.remove(); document.removeEventListener("pointerdown", away, true); };
  document.addEventListener("pointerdown", away, true);
  m.onclick = async (e) => {
    const b = e.target.closest("button"); if (!b || b.disabled) return; close();
    try {
      if (b.dataset.l) await send(list.find((x) => x.id === +b.dataset.l));
      else if (b.dataset.t) await start(fresh[+b.dataset.t]);
      else if (b.dataset.c) { const l = await chromeCast(); if (l) { LS.set("jarvis_tv_cur", String(l.id)); LS.set("jarvis_tv_has", "1"); await post(l.id); toast(`Jarvis starter på ${l.name}`); go("skaerm"); } }
      else go("skaerm");
    } catch (x) { err(x); }
  };
}

function status() {
  if (!on() || !cur) return;
  $("#skmPill").textContent = LINK_TEXT[link?.state] || "";
  $("#skmPill").dataset.s = link?.state || "";
  const now = $("#skmNow"); if (now) now.textContent = `${cur.name}${tv.page ? " · viser " + pageName(tv.page) : ""}${tv.edit ? " · skrivefelt" + (tv.label ? ": " + tv.label : "") : ""}`;
  const c = $("#skmCam"); if (c) c.setAttribute("aria-pressed", String(!!tv.cam));
  const m = $("#skmMic"); if (m) m.setAttribute("aria-pressed", String(!!tv.voice));
  if (tv.camErr || tv.note) note(tv.camErr || tv.note);
  const h = $("#skmHandsBtn"); if (h) h.setAttribute("aria-pressed", String(!!hands));
  const tk = $("#skmTalk"); if (tk) { tk.setAttribute("aria-pressed", String(!!rec)); tk.textContent = rec ? "Stop og send" : "Tal til Jarvis"; }
  const cl = $("#skmClear"); if (cl) cl.hidden = !tv.board;
  const eg = EDGES[LS.get("jarvis_tv_edge")] ? LS.get("jarvis_tv_edge") : "right", off = LS.get("jarvis_tv_udvid") === "0";
  $$('[data-skm^="edge:"]', root).forEach((b) => b.classList.toggle("on", !off && b.dataset.skm.slice(5) === eg));
  const ud = $("#skmUdvid"); if (ud) { ud.setAttribute("aria-pressed", String(!off)); ud.textContent = off ? "Slået fra" : "Slået til"; }
  $$('[data-skm^="zoom:"]', root).forEach((b) => b.classList.toggle("on", +b.dataset.skm.slice(5) === (tv.zoom || 1)));
}

function connect() {
  const id = cur.id;
  link = new Link({ id, role: "ctl", status: (s, why) => { if (s === "closed") { toast(why || "Fjernsynet er afbrudt"); if (on()) load(); return; } status(); },
    on: (m) => { if (m.k === "state") { const edit = !tv.edit && m.edit; tv = m; status(); if (edit && on() && matchMedia("(pointer: coarse)").matches) $("#skmText")?.focus({ preventScroll: true }); } } }).start();
  link.send({ k: "hello", name: NAME });
  const mine = link, t = setInterval(() => { if (link !== mine) return clearInterval(t); if (!on()) { clearInterval(t); drop(); } }, 1500);   // siden er forladt: slip forbindelsen
  status();
}

/** Pegepladen: én finger flytter, tryk klikker, to fingre ruller, hold og træk trækker. Mus: bevæg = flyt, klik = klik, hjul = rul. */
function pad(el) {
  const P = new Map(); let g = null, hold = null, lastTap = 0;
  const send = (m) => link?.send(m), buzz = (n) => { try { navigator.vibrate?.(n); } catch {} };
  el.addEventListener("contextmenu", (e) => e.preventDefault());
  el.addEventListener("pointerdown", (e) => {
    el.setPointerCapture?.(e.pointerId); $("#skmHint")?.remove();
    P.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (P.size === 1) {
      g = { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, t: Date.now(), moved: false, mouse: e.pointerType === "mouse", right: e.button === 2 };
      if (!g.mouse) hold = setTimeout(() => { if (g && !g.moved && P.size === 1) { g.drag = true; send({ k: "down" }); buzz(15); el.classList.add("drag"); } }, 450);
    } else { clearTimeout(hold); if (g?.drag) send({ k: "up" }); const [a, b] = [...P.values()]; g = { two: true, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, t: Date.now(), moved: false }; el.classList.remove("drag"); }
    e.preventDefault();
  });
  el.addEventListener("pointermove", (e) => {
    if (e.pointerType === "mouse" && !P.size) { send({ k: "move", dx: e.movementX || 0, dy: e.movementY || 0 }); return; }
    if (!P.has(e.pointerId) || !g) return;
    P.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (g.two) {
      if (P.size < 2) return;
      const [a, b] = [...P.values()], x = (a.x + b.x) / 2, y = (a.y + b.y) / 2, dx = x - g.x, dy = y - g.y;
      if (!g.moved && Math.hypot(dx, dy) < 6) return;
      g.moved = true; g.x = x; g.y = y; send({ k: "scroll", dx: -dx * 2.5, dy: -dy * 2.5 }); return;
    }
    const dx = e.clientX - g.x, dy = e.clientY - g.y;
    if (!g.moved && Math.hypot(e.clientX - g.x0, e.clientY - g.y0) < 6) return;
    if (!g.moved) { g.moved = true; clearTimeout(hold); if (g.mouse) { g.drag = true; send({ k: "down" }); } }
    g.x = e.clientX; g.y = e.clientY; send({ k: "move", dx, dy });
  });
  const up = (e) => {
    if (!P.has(e.pointerId)) return;
    P.delete(e.pointerId); clearTimeout(hold);
    if (!g) return;
    if (g.two) { if (!P.size) { if (!g.moved && Date.now() - g.t < 350 && e.type === "pointerup") send({ k: "tap", b: "right" }); g = null; } return; }
    if (g.drag) { send({ k: "up" }); el.classList.remove("drag"); }
    else if (!g.moved && e.type === "pointerup") { const dbl = Date.now() - lastTap < 320; lastTap = dbl ? 0 : Date.now(); send({ k: "tap", b: g.right ? "right" : "left", n: dbl ? 2 : 1 }); buzz(8); }
    g = null;
  };
  el.addEventListener("pointerup", up); el.addEventListener("pointercancel", up);
  el.addEventListener("wheel", (e) => { e.preventDefault(); send({ k: "scroll", dx: e.deltaX, dy: e.deltaY }); }, { passive: false });
  el.addEventListener("keydown", (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key.length === 1) { send({ k: "text", v: e.key }); e.preventDefault(); }
    else if (KEYS.some(([k]) => k === e.key) || ["Delete", "Home", "End", "PageUp", "PageDown"].includes(e.key)) { send({ k: "key", v: e.key, shift: e.shiftKey }); e.preventDefault(); }
  });
}

async function cast() {
  const l = await chromeCast();
  if (l) { LS.set("jarvis_tv_cur", String(l.id)); toast(`Jarvis starter på ${l.name}`); setTimeout(() => on() && load(), 1500); }
}

async function click(e) {
  const b = e.target.closest("[data-skm]"); if (!b || busy) return;
  const [k, v] = b.dataset.skm.split(":");
  const send = (m) => link?.send(m);
  try {
    if (k === "reload") return load();
    if (k === "tap") return send({ k: "tap" });
    if (k === "rtap") return send({ k: "tap", b: "right" });
    if (k === "key") return send({ k: "key", v });
    if (k === "go") return send({ k: "go", page: v });
    if (k === "zoom") return send({ k: "zoom", v: +v });
    if (k === "cam") return send({ k: "cam", on: !tv.cam });
    if (k === "snap") return send({ k: "snap" });
    if (k === "mic") return send({ k: "mic" });
    if (k === "edge") { LS.set("jarvis_tv_edge", v); LS.set("jarvis_tv_udvid", "1"); document.dispatchEvent(new Event("jarvis:tv")); return status(); }
    if (k === "udvid") { LS.set("jarvis_tv_udvid", LS.get("jarvis_tv_udvid") === "0" ? "1" : "0"); document.dispatchEvent(new Event("jarvis:tv")); return status(); }
    if (k === "img") return $("#skmFile").click();
    if (k === "foto") return $("#skmShot").click();
    if (k === "clear") return send({ k: "show", kind: "clear" });
    if (k === "say") { const t = $("#skmBoard").value.trim(); return t ? send({ k: "show", kind: "text", v: t.slice(0, 4000) }) : toast("Skriv teksten først"); }
    if (k === "hands") return toggleHands();
    if (k === "talk") return toggleTalk();
    if (k === "pick") { LS.set("jarvis_tv_cur", v); cur = links.find((l) => l.id === +v) || cur; return draw(); }
    if (k === "no") { SS.del(CODE_KEY); ask = null; return draw(); }
    busy = true;
    if (k === "yes") { const l = await api("/api/tv/claim", { method: "POST", body: { code: ask.code, phone: NAME } }); SS.del(CODE_KEY); ask = null; LS.set("jarvis_tv_cur", String(l.id)); toast(`${l.name} er forbundet`); await load(); }
    else if (k === "unlink") { if (confirm(`Afbryd ${cur.name}? Fjernsynet bliver logget af med det samme.`)) { drop(); await api(`/api/tv/${cur.id}`, { method: "DELETE" }); toast("Fjernsynet er afbrudt"); await load(); } }
    else if (k === "cast") await cast();
  } catch (x) { if (k === "yes") { SS.del(CODE_KEY); ask = null; if (on()) draw(); } err(x); } finally { busy = false; }
}
