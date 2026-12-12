// Siden "Infrastruktur": de seks motorer (computer, telefoner, Google, sociale medier, medier, Mac-server/cloud) på én skærm.
// Samme holografiske stil og klasser som System og Live. Alle knapper kalder rigtige endpoints – intet er pynt.
import { esc } from "./core.js";
import { ic } from "./icons.js";
import { api, backendUrl, isConnected, token } from "./account.js";
import { qrSvg } from "./qr.js";
import { ENGINES, STATUS_TEXT, STATUS_TONE, engineLine, engineTone, globalRows, overall, scenesFromText, shortcutSteps } from "./infra.js";

let host = null, st = null, err = "", busy = false, timer = null, open = "", extra = {}, flash = "";
const TONE = { ok: "ok", warn: "warn", bad: "bad", idle: "idle", live: "live" };

const row = (r) => `<li class="lv-row"><span class="lv-dot ${TONE[r.tone] || "idle"}" aria-hidden="true"></span>
  <span class="lv-main"><span class="lv-top"><b>${esc(r.name)}</b></span><span class="lv-goal">${esc(r.text)}</span></span></li>`;

const taskRow = (t) => `<li class="lv-row" data-task="${t.id}"><span class="lv-dot ${TONE[STATUS_TONE[t.status]] || "idle"}" aria-hidden="true"></span>
  <span class="lv-main"><span class="lv-top"><b>${esc(t.title || t.kind)}</b><span class="lv-st">${esc(STATUS_TEXT[t.status] || t.status)}</span></span>
  ${t.error ? `<span class="lv-sub muted">${esc(t.error)}</span>` : ""}
  <span class="row">${["queued", "retrying", "paused", "waiting_approval", "running"].includes(t.status) ? `<button class="btn ghost sm" data-act="cancel" data-id="${t.id}">Annullér</button>` : ""}
  ${t.status === "failed" && t.error_kind !== "uncertain" ? `<button class="btn ghost sm" data-act="retry" data-id="${t.id}">Prøv igen</button>` : ""}
  ${t.result?.path ? `<button class="btn ghost sm" data-file="${t.id}">Hent fil</button>` : ""}</span></span></li>`;

function panel(e) {
  const d = st?.engines?.[e.id] || {};
  const tone = engineTone(d);
  const isOpen = open === e.id;
  return `<div class="card lv-card infra-panel" data-engine="${e.id}">
    <button class="infra-head" type="button" data-open="${e.id}" aria-expanded="${isOpen}">
      <span class="fn-ic">${ic(e.icon, 20)}</span><span class="lv-main"><span class="lv-top"><b>${esc(e.name)}</b>
      <span class="lv-st ${TONE[tone]}">${tone === "idle" ? "Klar" : tone === "live" ? "Arbejder" : tone === "ok" ? "OK" : tone === "warn" ? "Se her" : "Fejl"}</span></span>
      <span class="lv-goal">${esc(engineLine(d))}</span><span class="lv-sub muted">${esc(e.about)}</span></span></button>
    ${isOpen ? `<div class="infra-body">${body(e.id, d)}</div>` : ""}</div>`;
}

function tasksBlock(d) {
  const cur = d.current || [], errs = d.errors || [], rec = d.recent || [];
  return `${cur.length ? `<h3 class="lv-h">Nu</h3><ul class="lv-list">${cur.map(taskRow).join("")}</ul>` : ""}
    ${errs.length ? `<h3 class="lv-h">Fejl</h3><ul class="lv-list">${errs.map((x) => row({ tone: "bad", name: x.title, text: x.error })).join("")}</ul>` : ""}
    ${rec.length ? `<h3 class="lv-h">Seneste</h3><ul class="lv-list">${rec.map((x) => row({ tone: STATUS_TONE[x.status], name: x.title, text: STATUS_TEXT[x.status] || x.status })).join("")}</ul>` : ""}
    <details><summary class="muted">Kan (${(d.capabilities || []).length})</summary><ul class="lv-list">${(d.capabilities || []).map((c) =>
      row({ tone: c.needs_approval ? "warn" : "ok", name: c.description, text: `${c.risk_name}${c.needs_approval ? " · kræver dit ja" : ""}${c.local_only ? " · kører på Mac'en" : ""}` })).join("")}</ul></details>`;
}

function body(id, d) {
  if (id === "computer") return `<form class="infra-form" data-form="computer">
      <input name="url" type="url" required placeholder="https://…" aria-label="Adresse">
      <div class="row"><button class="btn sm" name="op" value="read">Læs siden</button><button class="btn ghost sm" name="op" value="screenshot">Skærmbillede</button></div>
      <p class="muted">Handlinger der sender, køber, udgiver eller sletter, spørger dig altid først. Adgangskoder og kort udfylder Jarvis aldrig.</p></form>${tasksBlock(d)}`;
  if (id === "phone") return phoneBody(d);
  if (id === "google") return googleBody(d);
  if (id === "social") return socialBody(d);
  if (id === "media") return mediaBody(d);
  return cloudBody(d);
}

function phoneBody(d) {
  const p = extra.phones || { phones: [], bridges: [] };
  const sc = extra.shortcuts || {};
  const auto = sc.links ? `<p><b>Åbn på iPhonen og tryk "Tilføj genvej":</b> scan koderne med kameraet (eller tryk på linkene, hvis du sidder på iPhonen).</p>
      <div class="infra-qrs">${[["spoerg", "Spørg Jarvis"], ["send", "Send til Jarvis (Del-arket)"]].map(([k, label]) => `<div class="infra-qr">
        <div class="infra-qr-img">${qrSvg(sc.links[k], 180)}</div><a href="${esc(sc.links[k])}">${esc(label)}</a></div>`).join("")}</div>
      <p class="muted">Linkene virker i 30 minutter. Bagefter: "Hey Siri, Spørg Jarvis".</p>`
    : sc.state ? `<p class="muted">${esc(sc.state)}</p>` : "";
  const tokenBox = extra.newPhone ? `<div class="lv-note">${auto}
    <details${sc.links ? "" : " open"}><summary>Manuel opsætning (nøglen vises kun nu)</summary><code class="infra-code">${esc(extra.newPhone.token)}</code>
    <ol>${shortcutSteps(extra.newPhone).map((s) => `<li>${esc(s)}</li>`).join("")}</ol></details></div>` : "";
  const macs = (p.bridges || []).map((b) => `<li class="lv-row"><span class="lv-dot ${b.online ? (b.outdated ? "warn" : "ok") : "idle"}"></span><span class="lv-main">
      <span class="lv-top"><b>${esc(b.name)}</b><span class="lv-st">Jarvis til Mac ${esc(b.version || "?")}</span></span>
      ${b.outdated ? `<span class="lv-sub">Ny version ${esc(p.latest || "")}: finder selv telefoner, bygger iPhone-genveje og opdaterer sig selv fremover.</span>
        ${b.can_update && b.online ? `<span class="row"><button class="btn sm" data-update="${b.id}">Opdatér</button></span>` : `<span class="lv-sub muted">${b.online ? "Kør installationslinjen fra Mere → Computer én gang til." : "Mac'en er ikke online."}</span>`}` : ""}</span></li>`).join("");
  const list = p.phones.map((x) => `<li class="lv-row"><span class="lv-dot ${x.online ? "ok" : "idle"}"></span><span class="lv-main">
      <span class="lv-top"><b>${esc(x.name)}</b><span class="lv-st">${x.platform === "ios" ? "iPhone" : "Android"}</span></span>
      <span class="lv-goal">${x.online ? "Online" : "Ikke set for nylig"}${x.last_seen_at ? " · sidst " + esc(x.last_seen_at.slice(0, 16).replace("T", " ")) : ""}${x.pending_approvals ? ` · ${x.pending_approvals} venter` : ""}</span>
      <span class="infra-perms">${Object.entries(x.available_permissions || {}).map(([k, v]) => `<label class="chk"><input type="checkbox" data-perm="${x.id}" value="${k}" ${x.permissions.includes(k) ? "checked" : ""}> ${esc(v.label)} <small class="muted">${esc(v.risk)}</small></label>`).join("")}</span>
      <span class="row">${x.platform === "android" ? `<button class="btn ghost sm" data-android="${x.id}" data-op="info">Status</button><button class="btn ghost sm" data-android="${x.id}" data-op="screenshot">Skærmbillede</button>` : ""}
      <button class="btn ghost sm" data-revoke="${x.id}">Fjern adgang</button></span></span></li>`).join("");
  const a = extra.android || {};
  const found = (a.found || []).map((f) => `<li class="lv-row"><span class="lv-dot idle"></span><span class="lv-main">
      <span class="lv-top"><b>${esc(f.model || (f.transport === "usb" ? "Android i kabel" : "Android på netværket"))}</b><span class="lv-st">${f.transport === "usb" ? "USB" : "Wi-Fi"} · ${esc(f.bridge || "")}</span></span>
      <span class="row">${f.transport === "usb" ? (f.state === "device" ? `<button class="btn sm" data-adopt="${esc(f.id)}" data-bridge="${f.bridge_id}">Tilføj</button>`
        : `<span class="lv-sub muted">Tryk "Tillad" på telefonen, og søg igen</span>`) : `<button class="btn sm" data-qr>Forbind med QR-kode</button>`}</span></span></li>`).join("");
  const qr = a.qr ? `<div class="lv-note infra-qr"><div class="infra-qr-img">${qrSvg(a.qr)}</div>
      <p><b>Scan koden med telefonen:</b> Indstillinger → Udviklerindstillinger → Trådløs fejlretning → <i>Par enhed med QR-kode</i>.</p>
      <p class="muted">${esc(a.qrState || "Venter på telefonen …")}</p></div>` : "";
  return `${tokenBox}${macs ? `<h3 class="lv-h">Computere, der forbinder telefonerne</h3><ul class="lv-list">${macs}</ul>` : ""}<ul class="lv-list">${list || row({ tone: "idle", name: "Ingen telefoner endnu", text: "Jarvis leder selv efter Android-telefoner på dit netværk" })}</ul>
    <div class="row"><button class="btn sm" type="button" data-add-ios>Tilføj iPhone (Genveje)</button>
      <button class="btn sm" type="button" data-qr>Forbind Android</button>
      <button class="btn ghost sm" type="button" data-find>${a.busy ? "Leder …" : "Find telefoner"}</button></div>
    ${qr}
    ${a.error ? `<p class="lv-note">${esc(a.error)}</p>` : ""}
    ${found ? `<h3 class="lv-h">Fundet – ikke forbundet endnu</h3><ul class="lv-list">${found}</ul>` : (a.done && !a.error ? `<p class="muted">Ingen nye telefoner fundet${a.added?.length ? ` – tilføjet: ${esc(a.added.join(", "))}` : ""}.</p>` : "")}
    <p class="muted">Første gang: slå <i>Trådløs fejlretning</i> til på telefonen (Udviklerindstillinger). Resten finder Jarvis selv – også når telefonen skifter adresse.</p>
    <details><summary class="muted">Hvad kan iPhone og Android?</summary>${["ios", "android"].map((k) => `<p><b>${k === "ios" ? "iPhone" : "Android"}</b></p>
      <ul>${(p.capabilities?.[k]?.supported || []).map((s) => `<li>✓ ${esc(s)}</li>`).join("")}${(p.capabilities?.[k]?.unsupported || []).map((s) => `<li class="muted">✗ ${esc(s)}</li>`).join("")}</ul>`).join("")}</details>
    ${tasksBlock(d)}`;
}

function googleBody(d) {
  const g = extra.google || { properties: [], connections: [] };
  const opts = (kind) => g.connections.filter((c) => c.kind === kind).map((c) => `<option value="${esc(c.id)}">${esc(c.account || c.id)}</option>`).join("");
  const props = g.properties.map((p) => {
    const s = p.summary?.search?.current, a = p.summary?.analytics?.totals;
    return `<li class="lv-row"><span class="lv-dot ${p.last_sync_at ? "ok" : "idle"}"></span><span class="lv-main"><span class="lv-top"><b>${esc(p.name)}</b>
      <span class="lv-st">${p.last_sync_at ? "Hentet " + esc(p.last_sync_at.slice(0, 10)) : "Ikke hentet"}</span></span>
      <span class="lv-goal">${s ? `${s.clicks} klik · ${s.impressions} visninger · CTR ${(s.ctr * 100).toFixed(1)} % · pos. ${s.position}` : "Ingen søgedata endnu"}${a ? ` · ${Math.round(a.activeUsers || 0)} brugere` : ""}</span>
      ${(p.recommendations || []).filter((r) => r.status === "open").slice(0, 3).map((r) => `<span class="lv-sub">• ${esc(r.text)} <button class="btn ghost sm" data-rec="${p.id}" data-rid="${esc(r.id)}">Gjort</button></span>`).join("")}
      <span class="row"><button class="btn ghost sm" data-gsync="${p.id}">Hent data</button>${p.last_sync_at ? `<button class="btn ghost sm" data-greport="${p.id}">Ugerapport</button>` : ""}</span></span></li>`;
  }).join("");
  return `${extra.report ? `<pre class="infra-report">${esc(extra.report)}</pre>` : ""}
    <ul class="lv-list">${props || row({ tone: "idle", name: "Ingen websites endnu", text: "Forbind Search Console og Analytics under Forbindelser, og tilføj websitet her" })}</ul>
    <form class="infra-form" data-form="gprop"><h3 class="lv-h">Tilføj website</h3>
      <input name="name" placeholder="Navn, fx Success Cleaning" required>
      <input name="site_url" placeholder="Search Console: sc-domain:eksempel.dk"><select name="gsc_conn_id"><option value="">Search Console-konto</option>${opts("gsc")}</select>
      <input name="ga4_property" placeholder="GA4-egenskab, fx 123456789"><select name="ga4_conn_id"><option value="">Analytics-konto</option>${opts("ga4")}</select>
      <div class="row"><button class="btn sm">Gem</button><button class="btn ghost sm" type="button" data-go-page="forbindelser">Forbind Google</button></div></form>
    ${tasksBlock(d)}`;
}

function socialBody(d) {
  const s = extra.social || { platforms: [], posts: { calendar: {} } };
  const cal = s.posts.calendar || {};
  const col = (k, label) => `<div class="infra-col"><b>${label} (${(cal[k] || []).length})</b>${(cal[k] || []).slice(0, 6).map((p) => `<div class="infra-post">
      <span>${esc((p.title || p.body || "").slice(0, 80))}</span><small class="muted">${esc((p.platforms || []).join(", "))}</small>
      ${["draft", "awaiting_approval", "failed"].includes(k) ? `<button class="btn sm" data-approve="${p.id}">Godkend og udgiv</button>` : ""}
      ${(p.publications || []).map((x) => `<small class="${x.status === "published" ? "" : "muted"}">${esc(x.platform)}: ${esc(x.status)}${x.url ? ` · <a href="${esc(x.url)}" target="_blank" rel="noopener">åbn</a>` : ""}</small>`).join("")}</div>`).join("")}</div>`;
  return `<div class="infra-cal">${col("draft", "Kladder")}${col("awaiting_approval", "Venter på dig")}${col("scheduled", "Planlagt")}${col("published", "Udgivet")}${col("failed", "Fejlet")}</div>
    <form class="infra-form" data-form="social"><h3 class="lv-h">Lav udkast</h3>
      <input name="topic" placeholder="Hvad skal opslaget handle om?" required><input name="profile" placeholder="Firma/profil (valgfrit)">
      <div class="infra-perms">${s.platforms.map((p) => `<label class="chk"><input type="checkbox" name="platforms" value="${p.key}" ${["facebook", "instagram", "linkedin"].includes(p.key) ? "checked" : ""}> ${esc(p.name)}</label>`).join("")}</div>
      <button class="btn sm">Lav udkast</button></form>
    <details><summary class="muted">Platforme og regler</summary><ul class="lv-list">${s.platforms.map((p) => `<li class="lv-row"><span class="lv-dot ${p.connected ? "ok" : "idle"}"></span><span class="lv-main">
      <span class="lv-top"><b>${esc(p.name)}</b><span class="lv-st">${p.connected ? "Forbundet" : "Ikke forbundet"}</span></span><span class="lv-sub muted">${esc(p.limits)}</span>
      <label class="chk"><input type="checkbox" data-trust="${p.key}" ${p.trusted ? "checked" : ""}> Udgiv automatisk uden at spørge</label></span></li>`).join("")}</ul></details>
    ${tasksBlock(d)}`;
}

function mediaBody(d) {
  const projects = extra.media || [];
  return `<ul class="lv-list">${projects.slice(0, 8).map((p) => `<li class="lv-row"><span class="lv-dot ${p.status === "done" ? "ok" : p.status === "rendering" ? "live" : p.status === "failed" ? "bad" : "idle"}"></span>
      <span class="lv-main"><span class="lv-top"><b>${esc(p.title)}</b><span class="lv-st">${esc(p.aspect)} · ${esc(p.status)}</span></span>
      ${p.output?.seconds ? `<span class="lv-goal">${p.output.seconds} s · ${p.output.width}×${p.output.height} · ${esc(p.output.profile || "")}</span>` : ""}
      <span class="row"><button class="btn ghost sm" data-render="${p.id}">Render</button>${p.status === "done" ? `<button class="btn ghost sm" data-mfile="${p.id}">Hent video</button>
      <button class="btn ghost sm" data-export="${p.id}">Lav 1:1 og 16:9</button>` : ""}</span></span></li>`).join("") || row({ tone: "idle", name: "Ingen projekter endnu", text: "Lav en video herunder" })}</ul>
    <form class="infra-form" data-form="media"><h3 class="lv-h">Ny video</h3>
      <input name="title" placeholder="Titel" required>
      <select name="aspect"><option value="9:16">9:16 (Reels, TikTok, Shorts)</option><option value="16:9">16:9 (YouTube)</option><option value="1:1">1:1 (feed)</option></select>
      <textarea name="scenes" rows="4" placeholder="Én linje pr. scene. Start en linje med # for et titelkort."></textarea>
      <label class="chk"><input type="checkbox" name="voice" checked> Dansk speak (Piper, lokalt)</label><button class="btn sm">Lav video</button></form>
    ${tasksBlock(d)}`;
}

function cloudBody(d) {
  const z = extra.zero || { services: [] };
  return `<ul class="lv-list">${(st?.workers || []).map((w) => row({ tone: w.online ? "ok" : "bad", name: w.id, text: `${w.online ? "Online" : "Offline"} · ${(w.workers || []).join(", ")}${w.serverless ? " · sky" : ""}` })).join("") || row({ tone: "bad", name: "Ingen arbejdere", text: "Start Mac-serveren: ./mac/server/start-jarvis.sh" })}</ul>
    <div class="row"><button class="btn ghost sm" data-health>Tjek sundhed</button></div>
    ${extra.health ? `<ul class="lv-list">${Object.entries(extra.health.services || {}).map(([k, v]) => row({ tone: v.ok ? "ok" : "bad", name: k, text: v.ok ? (v.models ? `${v.models.length} modeller` : "Svarer") : (v.error || "Svarer ikke") })).join("")}
      ${(extra.health.models || []).map((m) => row({ tone: m.fits_now ? "ok" : "warn", name: m.model, text: m.ram_gb ? `~${m.ram_gb} GB RAM · ${m.fits_now ? "passer nu" : m.note}` : "Ukendt størrelse" })).join("")}</ul>` : ""}
    <details><summary class="muted">0 kr.-politik (${z.zero_cost_mode ? "til" : "fra"})</summary><ul class="lv-list">${z.services.map((s) => row({ tone: s.active_allowed ? (s.class === "paid" ? "warn" : "ok") : "idle",
      name: s.service, text: `${s.class === "local" ? "Lokal" : s.class === "free" ? "Gratis" : s.class === "paid" ? "Betalt" : "Valgfri"} · ${s.note}${s.active_allowed ? "" : " · blokeret"}` })).join("")}</ul></details>
    ${tasksBlock(d)}`;
}

function html() {
  if (!isConnected()) return `<h2>Infrastruktur</h2><div class="card"><p>Log ind på din Jarvis-server for at se computer, telefoner, Google, sociale medier, medier og server.</p>
    <button class="btn" type="button" data-go-page="account">Log ind</button></div>`;
  const o = st ? overall(st) : { tone: "idle", text: busy ? "Henter…" : "Ingen data" };
  return `<h2>Infrastruktur</h2>
    <p class="muted lv-lead">Seks motorer på én fælles opgavekø – kører på din Mac, gratis først.${st?.zero_cost_mode ? " <b>0 kr.-tilstand er slået til.</b>" : ""}</p>
    ${err ? `<p class="lv-note">${esc(err)}</p>` : ""}${flash ? `<p class="lv-note">${esc(flash)}</p>` : ""}
    <div class="card lv-card" aria-live="polite"><p class="lv-head"><span class="lv-dot ${TONE[o.tone]}" aria-hidden="true"></span><b>${esc(o.text)}</b></p>
      <ul class="lv-list">${st ? globalRows(st).map(row).join("") : ""}</ul>
      <div class="row"><button class="btn sm" type="button" data-refresh>${busy ? "Henter…" : "Opdatér"}</button><button class="btn ghost sm" type="button" data-go-page="system">System</button></div></div>
    <div class="infra-grid">${ENGINES.map(panel).join("")}</div>`;
}

function paint() { if (host && host.isConnected !== false) { host.innerHTML = html(); } }

async function load() {
  if (!isConnected()) return paint();
  busy = true; paint();
  try { st = await api("/api/infra/status"); err = ""; } catch (e) { err = e.message || "Kunne ikke hente status"; }
  busy = false;
  await loadOpen();
  paint();
}

async function loadOpen() {
  try {
    if (open === "phone") extra.phones = await api("/api/infra/phones");
    if (open === "google") extra.google = await api("/api/infra/google/properties");
    if (open === "social") extra.social = { platforms: await api("/api/infra/social/platforms"), posts: await api("/api/infra/social/posts") };
    if (open === "media") extra.media = await api("/api/infra/media/projects");
    if (open === "cloud") extra.zero = await api("/api/infra/zero-cost");
  } catch (e) { err = e.message || "Kunne ikke hente data"; }
}

async function act(fn, ok = "") {
  try { await fn(); flash = ok; err = ""; } catch (e) { err = e.message || "Det lykkedes ikke"; flash = ""; }
  await load();
}

async function download(path, name) {
  const r = await fetch(backendUrl() + path, { headers: { Authorization: "Bearer " + token() } });
  if (!r.ok) throw new Error("Filen kunne ikke hentes");
  const url = URL.createObjectURL(await r.blob());
  const a = document.createElement("a"); a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

async function findPhones() {
  extra.android = { ...(extra.android || {}), busy: true, error: "", done: false }; paint();
  try {
    const r = await api("/api/infra/phones/android/discover", { method: "POST", timeoutMs: 60000 });
    extra.android = { ...extra.android, busy: false, done: true, found: r.found, added: r.added, error: (r.errors || []).join(" · ") };
  } catch (e) { extra.android = { ...extra.android, busy: false, done: true, found: [], error: e.message }; }
  await load();
}

function pollShortcuts(id, tries = 0) {
  setTimeout(async () => {
    if (!host || !document.body.contains(host)) return;
    let r;
    try { r = await api(`/api/infra/phones/ios/shortcuts/${id}`); } catch (e) { r = { status: "failed", error: e.message }; }
    if (r.status === "done") extra.shortcuts = { links: r.links };
    else if (r.status === "waiting" && tries < 45) { pollShortcuts(id, tries + 1); return; }
    else extra.shortcuts = { state: (r.error || "Mac'en svarede ikke") + " – brug den manuelle opsætning herunder." };
    paint();
  }, 2000);
}

let qrTimer = null;
async function startQr() {
  clearTimeout(qrTimer);
  try {
    const r = await api("/api/infra/phones/android/qr", { method: "POST" });
    extra.android = { ...(extra.android || {}), qr: r.qr, qrState: `Venter på telefonen … (${r.bridge})`, error: "" }; paint();
    const until = Date.now() + (r.seconds + 20) * 1000;
    const poll = async () => {
      if (!host || !document.body.contains(host)) return;
      let st;
      try { st = await api(`/api/infra/phones/android/qr/${r.pairing_id}`); } catch (e) { st = { status: "failed", error: e.message }; }
      if (st.status === "done") { extra.android = { ...extra.android, qr: "" }; flash = `${st.name} er forbundet.`; return load(); }
      if (st.status === "failed" || Date.now() > until) { extra.android = { ...extra.android, qr: "", error: st.error || "Telefonen nåede ikke at scanne koden – prøv igen." }; return paint(); }
      qrTimer = setTimeout(poll, 2000);
    };
    qrTimer = setTimeout(poll, 2000);
  } catch (e) { extra.android = { ...(extra.android || {}), error: e.message }; paint(); }
}

function wire() {
  host.addEventListener("click", (e) => {
    const b = e.target.closest("button, input[type=checkbox]");
    if (!b) return;
    const ds = b.dataset;
    if (ds.refresh !== undefined) return load();
    if (ds.open) {
      open = open === ds.open ? "" : ds.open; extra.newPhone = open === "phone" ? extra.newPhone : null; extra.report = "";
      if (open === "phone" && !extra.android?.done && !extra.android?.busy) { load().then(findPhones); return; }   // finder selv telefonerne
      return load();
    }
    if (ds.act) return act(() => api(`/api/infra/tasks/${ds.id}/${ds.act}`, { method: "POST" }));
    if (ds.file) return act(() => download(`/api/infra/tasks/${ds.file}/file`, `jarvis-${ds.file}`));
    if (ds.addIos !== undefined) return act(async () => {
      extra.newPhone = await api("/api/infra/phones/ios", { method: "POST", body: { name: "iPhone" } });
      extra.shortcuts = extra.newPhone.shortcut_job ? { state: "Mac'en bygger genvejene …" } : { state: "Ingen Mac online til at bygge genvejene – brug den manuelle opsætning herunder." };
      if (extra.newPhone.shortcut_job) pollShortcuts(extra.newPhone.shortcut_job);
    }, "iPhonen er tilføjet.");
    if (ds.update) return act(() => api(`/api/infra/computers/${ds.update}/update`, { method: "POST" }), "Mac'en henter den nye version og genstarter. Spørger den på skærmen, så tryk OK.");
    if (ds.revoke && confirm("Fjern telefonens adgang til Jarvis med det samme?")) return act(() => api(`/api/infra/phones/${ds.revoke}`, { method: "DELETE" }), "Adgangen er fjernet.");
    if (ds.perm) {
      const boxes = [...host.querySelectorAll(`[data-perm="${ds.perm}"]`)].filter((x) => x.checked).map((x) => x.value);
      return act(() => api(`/api/infra/phones/${ds.perm}`, { method: "PATCH", body: { permissions: boxes } }), "Tilladelser gemt.");
    }
    if (ds.find !== undefined) return findPhones();
    if (ds.qr !== undefined) return startQr();
    if (ds.adopt) return act(() => api("/api/infra/phones/android/adopt", { method: "POST", body: { bridge_id: Number(ds.bridge), id: ds.adopt } }), "Telefonen er tilføjet.");
    if (ds.android) return act(() => api(`/api/infra/phones/${ds.android}/android/${ds.op}`, { method: "POST", body: {} }), "Sat i kø.");
    if (ds.gsync) return act(() => api(`/api/infra/google/properties/${ds.gsync}/sync`, { method: "POST" }), "Henter data fra Google …");
    if (ds.greport) return act(async () => { extra.report = (await api(`/api/infra/google/properties/${ds.greport}/report`)).report; });
    if (ds.rec) return act(() => api(`/api/infra/google/properties/${ds.rec}/recommendations?rid=${encodeURIComponent(ds.rid)}`, { method: "POST", body: { status: "implemented" } }), "Markeret som gjort – Jarvis måler effekten.");
    if (ds.approve && confirm("Udgiv opslaget på de valgte platforme?")) return act(() => api(`/api/infra/social/posts/${ds.approve}/approve`, { method: "POST", body: {} }), "Godkendt – udgives nu.");
    if (ds.trust) return act(() => api("/api/infra/social/trust", { method: "PUT", body: { platform: ds.trust, trusted: b.checked } }));
    if (ds.render) return act(() => api(`/api/infra/media/projects/${ds.render}/render`, { method: "POST" }), "Rendering sat i kø.");
    if (ds.export) return act(() => api(`/api/infra/media/projects/${ds.export}/export`, { method: "POST", body: { aspects: ["1:1", "16:9"] } }), "Eksport sat i kø.");
    if (ds.mfile) return act(() => download(`/api/infra/media/projects/${ds.mfile}/file`, `jarvis-video-${ds.mfile}.mp4`));
    if (ds.health !== undefined) return act(async () => { extra.health = await api("/api/infra/health"); });
  });
  host.addEventListener("submit", (e) => {
    const f = e.target.closest("form[data-form]");
    if (!f) return;
    e.preventDefault();
    const v = Object.fromEntries(new FormData(f));
    const kind = f.dataset.form;
    if (kind === "computer") return act(() => api(`/api/infra/computer/${e.submitter?.value || "read"}`, { method: "POST", body: { url: v.url } }), "Sat i kø.");
    if (kind === "gprop") return act(() => api("/api/infra/google/properties", { method: "POST", body: v }), "Websitet er gemt.");
    if (kind === "social") {
      const platforms = [...f.querySelectorAll("[name=platforms]:checked")].map((x) => x.value);
      return act(() => api("/api/infra/social/generate", { method: "POST", body: { topic: v.topic, profile: v.profile, platforms } }), "Jarvis skriver udkast …");
    }
    if (kind === "media") {
      const spec = { scenes: scenesFromText(v.scenes), voice: !!v.voice };
      return act(async () => {
        const p = await api("/api/infra/media/projects", { method: "POST", body: { title: v.title, aspect: v.aspect, spec } });
        await api(`/api/infra/media/projects/${p.id}/render`, { method: "POST" });
      }, "Videoen renderes på Mac'en …");
    }
  });
}

export function renderInfra(root) {
  root.innerHTML = `<div id="infraRoot"></div>`;          // egne lyttere på egen container – aldrig på den fælles #view
  host = root.querySelector("#infraRoot"); st = null; err = ""; flash = ""; open = ""; extra = {};
  wire();
  load();
  clearInterval(timer);
  timer = setInterval(() => {
    if (!host || !document.body.contains(host)) { clearInterval(timer); return; }
    const typing = host.contains(document.activeElement) && document.activeElement.matches?.("input, textarea, select");
    if (!busy && !typing) load();
  }, 15000);
}
