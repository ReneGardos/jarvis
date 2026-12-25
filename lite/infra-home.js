// Siden "Infrastruktur": kun det, der virker nu – på serveren og telefonen, uden Mac og uden opsætning.
// · Google-tal: ét login → websites findes selv → tal og råd hentes med det samme (GET /api/infra/google/overview).
// · Opslag: Jarvis skriver teksten (POST /api/infra/social/write) → telefonens egen Del-menu sender den til appen.
// · Video og billeder: appens egne værktøjer, der laver alt på telefonen (YouTube-studie, Animationer, Billeder).
// · Telefonen: notifikationer, Del til Jarvis og Siri.
// Mac, Android-styring og opgavekøen ligger under "Avanceret" (infra-ui.js) for den, der har en computer tændt.
import { esc, toast } from "./core.js";
import { ic } from "./icons.js";
import { api, isConnected } from "./account.js";
import { SOCIAL, TOOLS, deviceKind, googleState, linkify, shareHint, siteStats } from "./infra.js";

const KEY = "jarvis.infra.open";
let host = null, go = () => {}, open = "", g = null, gBusy = false, gErr = "", soc = { platforms: ["instagram", "facebook"], posts: null, busy: false, err: "", photo: null, topic: "" };
let pushState = null;

const mem = { get: () => { try { return sessionStorage.getItem(KEY) || ""; } catch { return ""; } },
  set: (v) => { try { sessionStorage.setItem(KEY, v); } catch {} } };

export function renderInfra(root, opts = {}) {
  go = opts.go || go;
  root.innerHTML = `<div id="infraHome" class="ih"></div>`;
  host = root.querySelector("#infraHome");
  const q = new URLSearchParams(location.search);
  open = q.get("forbundet") === "google_web" ? "google" : mem.get();
  if (q.get("forbundet") || q.get("forbind_fejl")) {
    const fejl = q.get("forbind_fejl");
    if (fejl) gErr = fejl;
    history.replaceState(null, "", location.pathname + location.hash);
  }
  host.addEventListener("click", onClick);
  host.addEventListener("submit", onSubmit);
  host.addEventListener("change", onChange);
  draw();
  if (open) start(open);
}

function draw() {
  if (!host) return;
  host.innerHTML = `<h2>Infrastruktur</h2>
    <p class="muted ih-intro">Alt herunder kører på Jarvis-serveren og din telefon. Ingen Mac, ingen koder.</p>
    <div class="ih-tiles" role="tablist">${TOOLS.map((t) => `<button class="ih-tile${open === t.id ? " on" : ""}" type="button" role="tab"
      aria-selected="${open === t.id}" data-tool="${t.id}"><span class="ih-ic">${ic(t.icon, 22)}</span><b>${esc(t.name)}</b><small>${esc(t.line)}</small></button>`).join("")}</div>
    ${open ? `<section class="card ih-panel" data-panel="${open}">${panel(open)}</section>` : ""}
    <details class="ih-adv"${open === "adv" ? " open" : ""}><summary>Avanceret: Mac, fuld styring af Android og opgavekøen</summary>
      <p class="muted">Kun hvis du har en computer, der står tændt derhjemme. Alt ovenfor virker uden.</p><div id="ihAdv"></div></details>`;
  const adv = host.querySelector(".ih-adv");
  adv.addEventListener("toggle", () => { if (adv.open && !adv.dataset.loaded) { adv.dataset.loaded = "1"; import("./infra-ui.js").then((I) => I.renderAdvanced(host.querySelector("#ihAdv"))); } });
}

function panel(id) {
  if (!isConnected()) return `<p>Log ind på din Jarvis-server først (Mere → Konto).</p>`;
  if (id === "google") return googlePanel();
  if (id === "social") return socialPanel();
  if (id === "media") return mediaPanel();
  return phonePanel();
}

function start(id) {
  if (id === "google" && !g && !gBusy) loadGoogle();
  if (id === "phone" && pushState === null) loadPush();
}

// ------------------------------------------------------------------ Google
async function loadGoogle(refresh = false) {
  gBusy = true; if (refresh) gErr = ""; redraw();
  try { g = await api(`/api/infra/google/overview${refresh ? "?refresh=1" : ""}`, { timeoutMs: 120000 }); }
  catch (e) { gErr = e.message || "Kunne ikke hente Google-tal"; }
  gBusy = false; redraw();
}

function googlePanel() {
  const st = googleState(g);
  const err = gErr || (g?.errors || []).join(" ");
  const errBox = err ? `<div class="lv-note ih-err">${linkify(err, esc)} <button class="btn ghost sm" data-g="retry">Prøv igen</button></div>` : "";
  if (gBusy && !g) return `<h3>Google-tal</h3><p class="ih-wait">Henter dine tal fra Google … første gang tager det op til et halvt minut.</p>`;
  if (st === "loading") return `<h3>Google-tal</h3>${errBox}`;
  if (st === "setup") return `<h3>Google-tal</h3><p>Google-login er ikke slået til på serveren endnu. Ejeren lægger ét OAuth-klient-id ind under Mere → Konto → Nøgler.</p>`;
  if (st === "connect") return `<h3>Google-tal</h3>${errBox}
    <p>Se klik, søgeord og besøgende for dine websites – og hvad du kan gøre for at få flere. Jarvis læser kun; intet ændres hos Google.</p>
    <button class="btn ih-big" type="button" data-g="connect">${ic("search", 18)} Forbind Google</button>
    <p class="muted">Log ind med den Google-konto, der ejer dine websites i Search Console eller Analytics. Websitene findes selv.</p>`;
  if (st === "empty") return `<h3>Google-tal</h3>${errBox}
    <p>Din Google-konto (${esc((g.accounts || []).join(", ") || "ukendt")}) har ingen websites i Search Console eller Analytics endnu.</p>
    <p class="muted">Tilføj dit website på <a href="https://search.google.com/search-console" target="_blank" rel="noopener">search.google.com/search-console</a>, og tryk Opdatér bagefter.</p>
    <button class="btn ghost sm" type="button" data-g="refresh">Opdatér</button>`;
  return `<div class="ih-head"><h3>Google-tal</h3><button class="btn ghost sm" type="button" data-g="refresh" ${gBusy ? "disabled" : ""}>${gBusy ? "Henter …" : "Opdatér"}</button></div>
    ${errBox}${g.sites.map(siteCard).join("")}
    <p class="muted ih-foot">Fra Google (${esc((g.accounts || []).join(", "))}), kun læsning. Tallene er de seneste 28 dage mod de 28 før.</p>`;
}

function siteCard(s) {
  const stats = siteStats(s);
  const list = (title, rows) => rows.length ? `<h4>${title}</h4><ol class="ih-list">${rows.join("")}</ol>` : "";
  return `<article class="ih-site"><div class="ih-site-top"><b>${esc(s.name)}</b><small class="muted">${esc(s.period || "Ingen data endnu")}</small></div>
    ${stats.length ? `<div class="ih-stats">${stats.map((x) => `<div class="ih-stat"><span class="ih-v">${esc(x.value)}</span><span class="ih-l">${esc(x.label)}</span>
      ${x.change ? `<span class="ih-c ${x.tone}">${esc(x.change)}</span>` : ""}</div>`).join("")}</div>`
      : `<p class="muted">Google har ingen tal for perioden endnu.</p>`}
    ${list("Det kan du gøre", (s.advice || []).map((a) => `<li>${esc(a.text)}</li>`))}
    ${list("Mest søgt", (s.top_queries || []).map((q) => `<li><span>${esc(q.query)}</span><small>${q.clicks} klik · plads ${q.position}</small></li>`))}
    ${list("Tæt på side 1 – små ændringer kan løfte dem", (s.almost || []).map((q) => `<li><span>${esc(q.query)}</span><small>plads ${q.position} · ${q.impressions} visninger</small></li>`))}
    ${list("Hvor besøgende kommer fra", (s.sources || []).map((x) => `<li><span>${esc(x.source)}</span><small>${x.sessions} besøg</small></li>`))}
    ${!s.has_search ? `<p class="muted">Ikke i Search Console – derfor ingen søgeord.</p>` : ""}${!s.has_analytics ? `<p class="muted">Ikke i Google Analytics – derfor ingen besøgstal.</p>` : ""}
  </article>`;
}

async function connectGoogle() {
  try {
    const r = await api("/api/connect/start", { method: "POST", body: { kind: "google_web" } });
    mem.set("google");
    location.href = r.auth_url;
  } catch (e) { gErr = e.message || "Kunne ikke starte Google-login"; redraw(); }
}

// ------------------------------------------------------------------ Opslag
function socialPanel() {
  const chips = SOCIAL.map((p) => `<label class="ih-chip"><input type="checkbox" name="platforms" value="${p.key}" ${soc.platforms.includes(p.key) ? "checked" : ""}> ${esc(p.name)}</label>`).join("");
  const res = (soc.posts || []).map((post) => `<div class="ih-post">${post.image_idea ? `<p class="muted">Billedidé: ${esc(post.image_idea)}</p>` : ""}
    ${Object.entries(post.variants || {}).map(([k, v]) => `<div class="ih-variant"><b>${esc(SOCIAL.find((s) => s.key === k)?.name || k)}</b>
      <textarea rows="5" data-variant="${esc(k)}">${esc(v.text)}</textarea>
      <div class="row"><button class="btn sm" type="button" data-share="${esc(k)}">Del</button><button class="btn ghost sm" type="button" data-copy="${esc(k)}">Kopiér</button></div>
      <small class="muted">${esc(shareHint(k))}</small></div>`).join("")}</div>`).join("");
  return `<h3>Opslag</h3>
    <form class="ih-form" data-form="write">
      <textarea name="topic" rows="3" required minlength="3" placeholder="Hvad skal opslaget handle om? Fx: Vi har ledige tider til vinduespudsning i Odense i januar">${esc(soc.topic)}</textarea>
      <div class="ih-chips">${chips}</div>
      <label class="ih-photo">${ic("image", 16)} <span>${soc.photo ? esc(soc.photo.name) : "Tilføj et billede (valgfrit)"}</span><input type="file" accept="image/*,video/*" name="photo" hidden></label>
      <button class="btn ih-big" ${soc.busy ? "disabled" : ""}>${soc.busy ? "Jarvis skriver …" : "Skriv opslag"}</button>
    </form>
    ${soc.err ? `<p class="lv-note ih-err">${esc(soc.err)}</p>` : ""}${res}
    <p class="muted ih-foot">Du deler selv fra telefonen – så skal Jarvis ikke have adgang til dine konti, og intet bliver lagt op uden dig.</p>`;
}

async function writePosts(form) {
  const fd = new FormData(form);
  soc.topic = String(fd.get("topic") || "").trim();
  soc.platforms = fd.getAll("platforms").map(String);
  if (!soc.platforms.length) { soc.err = "Vælg mindst ét sted at dele."; return redraw(); }
  soc.busy = true; soc.err = ""; redraw();
  try { soc.posts = (await api("/api/infra/social/write", { method: "POST", body: { topic: soc.topic, platforms: soc.platforms }, timeoutMs: 120000 })).posts; }
  catch (e) { soc.err = e.message || "Jarvis kunne ikke skrive opslaget"; }
  soc.busy = false; redraw();
  host.querySelector(".ih-post")?.scrollIntoView({ behavior: "smooth", block: "start" });
}

async function copy(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { return false; }
}

async function share(platform) {
  const text = host.querySelector(`textarea[data-variant="${platform}"]`)?.value || "";
  const copied = await copy(text);
  const data = { text };
  if (soc.photo && navigator.canShare?.({ files: [soc.photo] })) data.files = [soc.photo];
  if (navigator.share) {
    try { await navigator.share(data); return; } catch (e) { if (e?.name === "AbortError") return; }
  }
  toast(copied ? "Teksten er kopieret – åbn appen og sæt den ind" : "Markér teksten og kopiér den");
}

// ------------------------------------------------------------------ Video og billeder
function mediaPanel() {
  const item = (id, icon, title, text) => `<button class="ih-row" type="button" data-go="${id}"><span class="ih-ic">${ic(icon, 20)}</span>
    <span><b>${title}</b><small>${text}</small></span><span class="ih-chev">${ic("chevron", 16)}</span></button>`;
  return `<h3>Video og billeder</h3>
    <div class="ih-rows">${item("youtube", "play", "Kort video til Reels, Shorts og TikTok", "Jarvis skriver manus, finder billeder, læser op og laver videoen – på telefonen.")}
    ${item("animationer", "spark", "Animation med din egen tekst", "30 skabeloner i højformat. Skriv teksten, gem som video.")}
    ${item("images", "image", "Redigér eller lav et billede", "Beskær, lys, farver og filtre – uden server.")}</div>
    <p class="muted ih-foot">Alt laves på telefonen og koster ingenting. Gem filen, og del den fra Opslag eller direkte fra billedgalleriet.</p>`;
}

// ------------------------------------------------------------------ Telefonen
async function loadPush() {
  try {
    const P = await import("./push.js");
    const sup = P.support();
    const sub = sup.ok ? await Promise.race([P.currentSubscription(), new Promise((r) => setTimeout(() => r(undefined), 4000))]) : null;
    pushState = !sup.ok ? { ok: false, why: sup.why } : sub === undefined ? { ok: false, why: "Åbn Jarvis fra hjemmeskærmen (som app) for at slå notifikationer til." } : { ok: true, on: !!sub };
  } catch { pushState = { ok: false, why: "Notifikationer kunne ikke tjekkes på denne enhed." }; }
  redraw();
}

function phonePanel() {
  const kind = deviceKind(navigator.userAgent, navigator.maxTouchPoints || 0, navigator.platform || "");
  const p = pushState;
  const push = !p ? `<p class="muted">Tjekker …</p>` : !p.ok ? `<p>${esc(p.why)}</p>`
    : p.on ? `<p>Slået til på denne ${kind === "computer" ? "enhed" : "telefon"}.</p><button class="btn ghost sm" type="button" data-push="test">Send en test</button>`
      : `<button class="btn sm" type="button" data-push="on">Slå notifikationer til</button>`;
  const shareTxt = kind === "android" ? "Installér Jarvis (Chrome-menuen ⋮ → Installér app). Så står Jarvis i Del-menuen i alle apps: del et link, en tekst eller en boligannonce, og Jarvis tager over."
    : kind === "iphone" ? "Del-menuen på iPhone kan kun vise rigtige apps. Brug i stedet Siri herunder, eller kopiér og sæt ind i chatten."
      : "Åbn Jarvis på telefonen for at bruge Del-menuen.";
  return `<h3>Telefonen</h3>
    <div class="ih-block"><h4>${ic("bolt", 16)} Notifikationer</h4><p class="muted">Morgenbrief, påmindelser og svar fra Jarvis – også når appen er lukket.</p>${push}</div>
    <div class="ih-block"><h4>${ic("send", 16)} Del til Jarvis</h4><p>${esc(shareTxt)}</p></div>
    <div class="ih-block"><h4>${ic("mic", 16)} Tal med Jarvis</h4><p>${kind === "iphone" ? "Føj Jarvis til hjemmeskærmen (Del → Føj til hjemmeskærm). Hold ikonet nede → <i>Tal med Jarvis</i> åbner direkte i tale." : "Hold Jarvis-ikonet nede → <i>Tal med Jarvis</i> åbner direkte i tale."}</p>
      <button class="btn ghost sm" type="button" data-go="voice">Prøv nu</button></div>
    <div class="ih-block"><h4>${ic("headset", 16)} Styre andre apps på telefonen</h4>
      <p class="muted">At trykke og swipe i andre apps kan ingen app gøre på egen hånd – hverken på iPhone eller Android. Det kræver en computer, der står tændt og er forbundet til telefonen. Har du det, ligger det under Avanceret.</p></div>`;
}

// ------------------------------------------------------------------ hændelser
function redraw() {
  if (!host || !document.body.contains(host)) return;
  const sec = host.querySelector(".ih-panel");
  if (sec && sec.dataset.panel === open) {
    const keep = sec.querySelector("textarea[name=topic]")?.value;
    if (keep !== undefined) soc.topic = keep;
    sec.innerHTML = panel(open);
  } else draw();
}

function onClick(e) {
  const t = e.target.closest("button, a");
  if (!t || !host.contains(t)) return;
  if (t.dataset.tool) {
    open = open === t.dataset.tool ? "" : t.dataset.tool; mem.set(open); draw(); start(open);
    if (open) host.querySelector(".ih-panel")?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    return;
  }
  if (t.dataset.g === "connect") return connectGoogle();
  if (t.dataset.g === "refresh" || t.dataset.g === "retry") { gErr = ""; return loadGoogle(t.dataset.g === "refresh" || !!g); }
  if (t.dataset.share) return share(t.dataset.share);
  if (t.dataset.copy) {
    const v = host.querySelector(`textarea[data-variant="${t.dataset.copy}"]`)?.value || "";
    return copy(v).then((ok) => toast(ok ? "Kopieret" : "Markér teksten og kopiér den"));
  }
  if (t.dataset.go) return go(t.dataset.go);
  if (t.dataset.push) {
    return import("./push.js").then(async (P) => {
      try {
        if (t.dataset.push === "on") { await P.enable(); pushState = { ok: true, on: true }; toast("Notifikationer er slået til"); }
        else { await P.test(); toast("Test sendt – den kommer om et øjeblik"); }
      } catch (err) { toast(err.message || "Det lykkedes ikke"); }
      redraw();
    });
  }
}

function onSubmit(e) {
  const f = e.target.closest("form[data-form]");
  if (!f) return;
  e.preventDefault();
  if (f.dataset.form === "write") writePosts(f);
}

function onChange(e) {
  if (e.target.name === "photo") { soc.photo = e.target.files?.[0] || null; soc.topic = host.querySelector("textarea[name=topic]")?.value || soc.topic; redraw(); }
  if (e.target.name === "platforms") soc.platforms = [...host.querySelectorAll("input[name=platforms]:checked")].map((x) => x.value);
}
