// Styring: ét kontrolcenter for alle dine computere – samme data, opgaver og skærm på telefon, tablet og computer.
import { $, $$, esc, toast } from "./core.js";
import { ApiError, api, approvals, devices, isConnected, jobs } from "./account.js";
import { ago, mountPanel } from "./computer-ui.js";
import { register } from "./live-voice.js";
import { AFTER, commandOf, deviceName, installCommand, isOpen, join, size, SYSTEMS, TASK_STATUS, taskLine, WHERE } from "./styring-core.js";
import { Live } from "./styring-live.js";

const LS = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch {} } };
let CLIENT = LS.get("jarvis_cc_client");
if (!/^[a-z0-9]{8,40}$/.test(CLIENT || "")) { CLIENT = Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, "0")).join(""); LS.set("jarvis_cc_client", CLIENT); }
const NAME = deviceName(navigator.userAgent, navigator.maxTouchPoints);

let root = null, deps = {}, S = null, live = null, timer = null, dev = +LS.get("jarvis_cc_dev") || null, busy = new Set(), path = null, extra = null, pairT = null, sys = "mac";
const on = () => !!root?.isConnected;
const cur = () => S?.devices.find((d) => d.id === dev) || null;
const TABS = [["skaerm", "Skærm"], ["opgaver", "Opgaver"], ["godkend", "Godkend"], ["computere", "Computere"], ["mere", "Mere"]];

register({ name: "computer", live: () => on() && isConnected() && !!cur(), hear: (t) => { run(t); }, phase: () => { const b = $("#ccMic"); if (b) b.classList.toggle("on", !!deps.voiceOn?.()); },
  claims: (t) => { const c = commandOf(t); return !!c && c.do !== "task"; },
  vocab: () => `Åbn Safari. Åbn Chrome. Klik på Gem. Skriv hej. Tryk enter. Rul ned. Vis skærmen. Tag styringen. Pause. Fortsæt. Stop opgaven. Nødstop. ${(S?.devices || []).map((d) => d.name).join(", ").slice(0, 120)}` });

async function act(key, fn, ok) {
  if (busy.has(key)) return null;
  busy.add(key);
  try { const r = await fn(); if (ok) toast(ok); return r ?? true; }
  catch (e) { toast(e instanceof ApiError ? e.message : "Fejl: " + e.message, 5000); return null; }
  finally { busy.delete(key); }
}
const say = (t) => { const el = $("#ccSay"); if (el) el.textContent = t; };

export function renderStyring(view, d) {
  deps = d; live?.destroy(); live = null; clearTimeout(timer); path = null; extra = null; S = null;
  view.innerHTML = `<section class="sty" data-tab="${esc(LS.get("jarvis_cc_tab") || "skaerm")}"></section>`;
  root = view.firstElementChild;
  if (!isConnected()) {
    root.innerHTML = `<div class="sty-head"><h2>Styring</h2></div><div class="card"><p>Styring går gennem din Jarvis-konto, så du kan fortsætte den samme opgave på alle dine enheder.</p><button class="btn sm" id="toAcc" type="button">Log ind</button></div>`;
    $("#toAcc").onclick = () => deps.go("account"); return;
  }
  root.innerHTML = `
    <header class="sty-head"><h2>Styring</h2><span class="sty-pill" id="ccPill"></span><button class="sty-stop" data-cc="stopall" type="button">Nødstop</button></header>
    <div id="ccStopped"></div>
    <nav class="sty-tabs" role="tablist">${TABS.map(([k, l]) => `<button role="tab" data-cc="tab:${k}" type="button">${l}<i data-n="${k}"></i></button>`).join("")}</nav>
    <div class="sty-grid">
      <div class="sty-col sty-main" data-sec="skaerm">
        <div class="sty-pick" id="ccPick"></div>
        <div class="sty-stage" id="ccStage" tabindex="0" aria-label="Computerens skærm"><canvas id="ccCanvas" width="16" height="10"></canvas><div class="sty-over" id="ccOver"></div></div>
        <div class="sty-tools" id="ccTools" hidden>
          <span class="sty-who" id="ccWho"></span>
          <button data-cc="take" type="button" id="ccTake">Tag styringen</button><button data-cc="drag" type="button" id="ccDrag" aria-pressed="false" class="touch">Træk</button>
          <button data-cc="kb" type="button" aria-expanded="false" id="ccKb">Tastatur</button><button data-cc="hold" type="button" id="ccHold">Pause</button>
          <button data-cc="full" type="button" id="ccFull">Fuld skærm</button><button data-cc="unlive" type="button">Luk</button></div>
        <div class="sty-kb" id="ccKeys" hidden><form id="ccType"><input id="ccText" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="send" placeholder="Skriv på computeren …" aria-label="Skriv på computeren"><button class="btn sm" type="submit">Skriv</button></form>
          <div class="sty-keyrow">${[["return", "Enter"], ["backspace", "⌫"], ["tab", "Tab"], ["esc", "Esc"], ["left", "←"], ["up", "↑"], ["down", "↓"], ["right", "→"], ["cmd+c", "Kopiér"], ["cmd+v", "Sæt ind"], ["cmd+z", "Fortryd"], ["cmd+a", "Markér alt"], ["cmd+s", "Gem"], ["alt+tab", "Skift app"]].map(([k, l]) => `<button type="button" data-cc="key:${k}">${l}</button>`).join("")}</div></div>
        <form class="sty-cmd" id="ccCmd"><button type="button" class="sty-mic" id="ccMic" data-cc="mic" aria-label="Tal til computeren">🎤</button><input id="ccInput" autocomplete="off" maxlength="2000" placeholder="Hvad skal computeren gøre?" aria-label="Hvad skal computeren gøre?"><button class="btn sm" type="submit">Udfør</button></form>
        <p class="sty-say" id="ccSay" role="status" aria-live="polite"></p>
      </div>
      <div class="sty-col sty-side">
        <section data-sec="godkend"><h3>Venter på dig</h3><div id="ccAppr"></div></section>
        <section data-sec="opgaver"><h3>I gang</h3><div id="ccTasks"></div><h3>Færdige</h3><div id="ccHist"></div></section>
      </div>
      <div class="sty-col sty-left">
        <section data-sec="computere"><h3>Computere</h3><div id="ccDevs"></div><div id="ccPair"></div></section>
        <section data-sec="mere"><h3>Filer</h3><div id="ccFiles"></div><h3>Skycomputer</h3><div id="ccCloud"></div><details id="ccMore"><summary>Flere handlinger og log</summary><div id="ccPanel"></div></details></section>
      </div>
    </div>`;
  live = new Live($("#ccCanvas"), $("#ccStage"), { client: CLIENT, name: NAME, on: paintLive });
  root.addEventListener("click", click);
  $("#ccCmd").onsubmit = (e) => { e.preventDefault(); const i = $("#ccInput"); const t = i.value.trim(); if (t) { i.value = ""; run(t); } };
  $("#ccType").onsubmit = (e) => { e.preventDefault(); const i = $("#ccText"); if (!canType()) return; live.send(i.value ? { k: "text", v: i.value } : { k: "key", v: "return" }); i.value = ""; };
  $("#ccMore").ontoggle = () => { if ($("#ccMore").open && cur()) mountPanel($("#ccPanel"), cur()); };
  paintPair(); cloud(); refresh();
}

const canType = () => { if (live?.st.mine && live.st.phase === "live") return true; toast(live?.sid ? "Tryk “Tag styringen” først" : "Åbn skærmen først"); return false; };

// ---------- hent og vis
async function refresh() {
  clearTimeout(timer);
  if (!on()) { live?.destroy(); live = null; return; }
  if (!document.hidden) {
    try { S = await api("/api/control/overview", { timeoutMs: 20000 }); if (!on()) return; paint(); }
    catch (e) { if (on()) $("#ccPill").textContent = e.status === 404 ? "Serveren opdateres" : "Ingen forbindelse"; }
  }
  timer = setTimeout(refresh, S?.tasks.some(isOpen) ? 2000 : 4000);
}
const put = (sel, html) => { const el = $(sel); if (el && el._h !== html) { el._h = html; el.innerHTML = html; } };

function paint() {
  if (!cur()) { const d = S.devices.find((x) => x.online && x.live) || S.devices.find((x) => x.online) || S.devices[0]; dev = d?.id || null; }
  const nOn = S.devices.filter((d) => d.online).length;
  $("#ccPill").textContent = S.devices.length ? `${nOn} af ${S.devices.length} online` : "Ingen computere endnu";
  root.classList.toggle("stopped", !!S.stopped_at);
  put("#ccStopped", S.stopped_at ? `<div class="sty-alarm"><b>Alt er stoppet.</b> Computerne tager ikke imod noget, før du ophæver nødstoppet.<button class="btn sm" data-cc="release" type="button">Ophæv nødstop</button></div>` : "");
  put("#ccPick", S.devices.map((d) => `<button type="button" data-cc="dev:${d.id}" class="${d.id === dev ? "on" : ""}"><span class="st-light ${d.online ? "ok" : ""}"></span>${esc(d.name)}</button>`).join(""));
  paintApprovals(); paintTasks(); paintDevs(); paintLive(live?.st || {});
  if (path === null) files(); else if (!cur()) put("#ccFiles", "");
  const open = S.tasks.filter(isOpen).length + S.jobs.filter((j) => j.open).length;
  for (const [k, n] of [["opgaver", open], ["godkend", S.approvals.length]]) { const el = root.querySelector(`[data-n="${k}"]`); el.textContent = n || ""; }
}

function paintLive(st) {
  if (!on()) return;
  const d = cur(), over = $("#ccOver"), tools = $("#ccTools"), active = !!live?.sid && st.phase !== "closed";
  tools.hidden = !active; if (!active) { $("#ccKeys").hidden = true; root.classList.remove("full"); }
  if (active) {
    $("#ccWho").textContent = st.phase === "paused" ? "På pause" : st.live === false ? "Computeren svarer ikke lige nu …" : st.mine ? "Du styrer" : st.who ? `${st.who} styrer` : "Kun visning";
    $("#ccWho").title = st.via ? `Forbindelse: ${st.via}` : "";
    if (st.note !== live.told) { live.told = st.note; if (st.note) say(st.note); }
    $("#ccTake").hidden = !!st.mine; $("#ccHold").textContent = st.phase === "paused" ? "Fortsæt" : "Pause";
  }
  const other = d && S?.sessions.find((s) => s.device_id === d.id && s.live);
  let h = "";
  if (!d) h = S ? `<p>Forbind din første computer, så kan du se og styre den herfra.</p><button class="btn" data-cc="tab:computere" type="button">Forbind en computer</button>` : `<p>Henter …</p>`;
  else if (S.stopped_at) h = `<p>Nødstop er slået til.</p>`;
  else if (!d.online) h = `<p><b>${esc(d.name)}</b> er offline.</p><p class="muted">Set ${esc(ago(d.last_seen_at))}. Tænd den, så kommer den selv på igen.</p>`;
  else if (!d.live) h = `<p><b>${esc(d.name)}</b> kan ikke vise skærmen endnu.</p><p class="muted">${d.version && d.version !== d.latest ? `Den har version ${esc(d.version)}. Version ${esc(d.latest)} skal bruges.` : "Der er ingen skærm, Jarvis kan se her."}</p>${(d.capabilities || []).includes("self_update") && d.version !== d.latest ? `<button class="btn" data-cc="update" type="button">Opdatér hjælperen</button>` : ""}`;
  else if (!active) h = `${st.phase === "closed" && st.why ? `<p class="muted">${esc(st.why)}</p>` : ""}<button class="btn" data-cc="live" type="button">${other ? "Fortsæt her" : "Vis skærmen"}</button>${other ? `<p class="muted">Åben på ${esc(other.viewers.map((v) => v.name).join(", ") || other.controller_name || "en anden enhed")}</p>` : ""}`;
  else if (st.phase === "error") h = `<p>${esc(st.why)}</p><button class="btn" data-cc="live" type="button">Prøv igen</button>`;
  else if (st.phase === "connecting") h = `<p>Forbinder til ${esc(d.name)} …</p>${st.why ? `<p class="muted">${esc(st.why)}</p><button class="btn sub sm" data-cc="unlive" type="button">Annullér</button>` : ""}`;
  put("#ccOver", h); over.hidden = !h; $("#ccStage").classList.toggle("on", active && !h);
}

function paintApprovals() {
  put("#ccAppr", S.approvals.length ? S.approvals.map((a) => `<article class="sty-item warn"><b>${esc(a.summary)}</b><small>${esc(a.agent)} · ${esc(ago(a.created_at))}</small>
    <div class="row"><button class="btn sm" data-cc="ok:${a.id}" type="button">Godkend</button><button class="btn sub sm" data-cc="no:${a.id}" type="button">Afvis</button></div></article>`).join("") : `<p class="sty-none">Intet venter på dig.</p>`);
}

const JOB = { queued: "I kø", running: "Arbejder", retrying: "Prøver igen", waiting_approval: "Venter på dig", reviewing: "Tjekker svaret", waiting_steps: "Arbejder i trin", paused: "På pause", succeeded: "Færdig", review_failed: "Ikke godkendt", failed: "Mislykkedes", timed_out: "Tog for lang tid", cancelled: "Stoppet" };
function paintTasks() {
  const item = (t) => { const [l, c] = TASK_STATUS[t.status] || [t.status, ""], p = t.control === "pause";
    return `<article class="sty-item"><div class="sty-top"><b>${esc(t.args?.task || t.summary)}</b><span class="badge ${c}">${p && isOpen(t) ? "På pause" : l}</span></div><small>${esc(t.device)} · ${esc(ago(t.created_at))}</small>${taskLine(t) ? `<p>${esc(taskLine(t))}</p>` : ""}
      ${isOpen(t) ? `<div class="row">${["computer_task", "browser_task", "eboks_fetch"].includes(t.action) ? `<button class="btn sub sm" data-cc="${p ? "tresume" : "tpause"}:${t.id}" type="button">${p ? "Fortsæt" : "Pause"}</button>` : ""}<button class="btn danger sm" data-cc="tstop:${t.id}" type="button">Stop</button></div>` : (t.progress || []).length > 1 ? `<details><summary>${t.progress.length} skridt</summary><ol>${t.progress.map((x) => `<li>${esc(x.text)}</li>`).join("")}</ol></details>` : ""}</article>`; };
  const job = (j) => `<article class="sty-item"><div class="sty-top"><b>${esc(String(j.goal).slice(0, 160))}</b><span class="badge ${j.open ? "acc" : j.status === "succeeded" ? "ok" : j.status === "cancelled" ? "" : "bad"}">${JOB[j.status] || esc(j.status)}</span></div><small>${j.agent === "plan" ? "Flere agenter" : "Agent: " + esc(j.agent)} · ${esc(ago(j.created_at))}</small>
      ${j.open ? `<div class="row">${j.status === "paused" ? `<button class="btn sub sm" data-cc="jcont:${j.id}" type="button">Fortsæt</button>` : j.status === "waiting_approval" ? "" : `<button class="btn sub sm" data-cc="jpause:${j.id}" type="button">Pause</button>`}<button class="btn danger sm" data-cc="jstop:${j.id}" type="button">Stop</button></div>` : j.error ? `<p>${esc(String(j.error).slice(0, 200))}</p>` : j.result ? `<details><summary>Se svaret</summary><p>${esc(String(j.result).slice(0, 1500))}</p></details>` : ""}</article>`;
  const all = [...S.tasks.map((t) => [t.created_at, isOpen(t), item(t)]), ...S.jobs.map((j) => [j.created_at, j.open, job(j)])].sort((a, b) => (a[0] < b[0] ? 1 : -1));
  put("#ccTasks", all.filter((x) => x[1]).map((x) => x[2]).join("") || `<p class="sty-none">Ingen opgaver kører.</p>`);
  put("#ccHist", all.filter((x) => !x[1]).slice(0, 25).map((x) => x[2]).join("") || `<p class="sty-none">Her kommer det, du har fået lavet – på alle dine enheder.</p>`);
}

function paintDevs() {
  const openD = new Set($$("details[open][data-d]", root).map((x) => x.dataset.d));
  const P = S.perms || {};
  put("#ccDevs", S.devices.map((d) => `<article class="sty-item ${d.id === dev ? "sel" : ""}"><div class="sty-top"><button class="sty-name" data-cc="dev:${d.id}" type="button"><span class="st-light ${d.online ? "ok" : ""}"></span><b>${esc(d.name)}</b></button><small>${SYSTEMS[d.platform] || esc(d.platform)} · ${d.online ? "online" : "set " + esc(ago(d.last_seen_at))}</small></div>
    <details data-d="${d.id}" ${openD.has(String(d.id)) ? "open" : ""}><summary>Rettigheder og navn</summary>${Object.entries(P).map(([k, l]) => `<label class="sty-perm"><span>${esc(l)}</span><input type="checkbox" data-perm="${d.id}:${k}" ${d.perm[k] ? "checked" : ""}></label>`).join("")}
      <div class="row"><button class="btn sub sm" data-cc="rename:${d.id}" type="button">Omdøb</button>${d.version && d.version !== d.latest && (d.capabilities || []).includes("self_update") ? `<button class="btn sub sm" data-cc="update:${d.id}" type="button">Opdatér</button>` : ""}<button class="btn danger sm" data-cc="revoke:${d.id}" type="button">Fjern adgang</button></div><small>Version ${esc(d.version || "?")}</small></details></article>`).join(""));
  $$("[data-perm]", root).forEach((i) => (i.onchange = async () => { const [id, k] = i.dataset.perm.split(":"); if (!(await act("perm", () => api(`/api/devices/${id}`, { method: "PATCH", body: { perm: { [k]: i.checked } } }), "Gemt"))) i.checked = !i.checked; $("#ccDevs")._h = null; refresh(); }));
}

function paintPair(code) {
  put("#ccPair", `<div class="sty-item sty-new"><b>Forbind en computer</b><div class="sty-sys">${Object.entries(SYSTEMS).map(([k, l]) => `<button type="button" data-cc="sys:${k}" class="${sys === k ? "on" : ""}">${l}</button>`).join("")}</div>
    ${code ? `<ol><li>${esc(WHERE[sys])}</li><li>Indsæt linjen, og tryk Enter:<pre id="ccLine">${esc(installCommand(sys, code))}</pre><button class="btn sub sm" data-cc="copy" type="button">Kopiér linjen</button></li><li>${esc(AFTER[sys])}</li></ol><p class="muted">Koden <b>${esc(code)}</b> gælder i 10 minutter og kan kun bruges én gang. Venter på computeren …</p>` : `<button class="btn sm" data-cc="pair" type="button">Lav kode</button>`}</div>`);
}

async function cloud() {
  let c; try { c = await api("/api/cloudpc/status"); } catch { return put("#ccCloud", `<p class="sty-none">Skycomputeren er kun for ejeren.</p>`); }
  put("#ccCloud", c.zero_cost ? `<p class="sty-none">Skycomputeren koster penge pr. minut og er slået fra (gratis-tilstand). En server i skyen, du selv har, kan forbindes under Computere.</p>`
    : c.koerer ? `<article class="sty-item"><b>${esc(c.opgave || "Kører")}</b><div class="row">${c.live_url || c.view_url ? `<a class="btn sub sm" target="_blank" rel="noopener" href="${esc(c.live_url || c.view_url)}">Se skærmen</a>` : ""}<button class="btn danger sm" data-cc="cloudstop" type="button">Sluk</button></div></article>`
      : `<p class="sty-none">${c.noegle ? "Slukket. Bed Jarvis i chatten om at bruge skycomputeren." : "Ikke sat op."}</p>`);
}

// ---------- filer
async function files(p) {
  const d = cur(); path = p ?? "";
  if (!d) return put("#ccFiles", `<p class="sty-none">Forbind en computer først.</p>`);
  if (!d.online || !d.perm.files || !(d.capabilities || []).includes("list_dir")) return put("#ccFiles", `<p class="sty-none">${!d.online ? "Computeren er offline." : !d.perm.files ? "Filer er slået fra for denne computer." : "Computeren deler ingen mapper."}</p>`);
  if (p === undefined) return put("#ccFiles", `<button class="btn sub sm" data-cc="dir:" type="button">Vis filer på ${esc(d.name)}</button>`);
  put("#ccFiles", `<p class="sty-none">Henter …</p>`);
  const a = await act("dir", () => devices.run(d.id, "list_dir", p ? { path: p } : {}));
  if (!on()) return;
  if (!a || a.status !== "done") { put("#ccFiles", `<p class="sty-none">${esc(a?.error || "Computeren svarede ikke.")}</p><button class="btn sub sm" data-cc="dir:" type="button">Prøv igen</button>`); return; }
  const r = a.result; path = r.path;
  const full = (n) => esc(join(r.path, n)), can = (d.capabilities || []).includes("file_op");
  put("#ccFiles", `<div class="sty-crumb">${(r.folders || []).map((f) => `<button type="button" data-cc="dir:${esc(f)}" class="${r.path.startsWith(f) ? "on" : ""}">${esc(f.split(/[\\/]/).at(-1))}</button>`).join("")}</div><small class="sty-path">${esc(r.path)}</small>
    <ul class="sty-files">${r.parent ? `<li><button type="button" class="sty-f" data-cc="dir:${esc(r.parent)}">← Op</button></li>` : ""}${r.items.map((x) => `<li><button type="button" class="sty-f" data-cc="${x.dir ? "dir" : can ? "get" : "none"}:${full(x.name)}">${x.dir ? "📁" : "📄"} ${esc(x.name)}<small>${x.dir ? "" : size(x.size)}</small></button>${can ? `<button type="button" aria-label="Omdøb ${esc(x.name)}" data-cc="ren:${full(x.name)}">✎</button><button type="button" aria-label="Smid ${esc(x.name)} ud" data-cc="del:${full(x.name)}">🗑</button>` : ""}</li>`).join("") || "<li class='sty-none'>Tom mappe</li>"}</ul>
    ${can ? `<div class="row"><label class="btn sub sm">Læg fil her<input type="file" id="ccUp" hidden></label><button class="btn sub sm" data-cc="mkdir" type="button">Ny mappe</button></div><small class="muted">Højst 1 MB pr. fil.</small>` : ""}`);
  const up = $("#ccUp"); if (up) up.onchange = () => upload(up.files[0]);
}
async function fileOp(action, args, ok) { const a = await act("file", () => devices.run(cur().id, action, args)); if (a?.status === "done") { toast(ok); files(path); return a; } if (a) toast(a.error || "Computeren svarede ikke", 5000); return null; }
async function upload(f) {
  if (!f) return; if (f.size > 1e6) return toast("Filen er større end 1 MB – så stor kan jeg ikke sende gennem Jarvis", 5000);
  const b = new Uint8Array(await f.arrayBuffer()); let s = ""; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192));
  fileOp("file_put", { folder: path, name: f.name, data: btoa(s) }, `${f.name} ligger nu på ${cur().name}`);
}
async function download(p) {
  const a = await act("file", () => devices.run(cur().id, "file_get", { path: p }), null);
  if (!a?.result?.data) return a && toast(a.error || "Filen kunne ikke hentes", 5000);
  const raw = atob(a.result.data), u8 = Uint8Array.from(raw, (c) => c.charCodeAt(0)), url = URL.createObjectURL(new Blob([u8]));
  const l = Object.assign(document.createElement("a"), { href: url, download: a.result.name }); document.body.append(l); l.click(); l.remove(); setTimeout(() => URL.revokeObjectURL(url), 30000);
}

// ---------- ordrer (skrevet eller talt)
async function run(text) {
  const c = commandOf(text), d = cur();
  if (!c) return;
  if (c.do === "stopall") return stopAll(false);
  if (c.do === "release") return release();
  if (!d) return toast("Forbind en computer først");
  if (c.do === "live") return openLive(); if (c.do === "unlive") return closeLive(); if (c.do === "take") return take();
  if (["stop", "pause", "resume"].includes(c.do)) {
    const t = S.tasks.find((x) => isOpen(x) && x.device_id === dev) || S.tasks.find(isOpen);
    if (!t) return say("Der kører ingen opgave på computeren.");
    return steer(t.id, c.do);
  }
  if (c.do === "input" && live?.st.mine && live.st.phase === "live") { live.send(...c.ev); return say("Gjort: " + text); }
  if (c.do === "input") { const e = c.ev[0]; c.action = { key: "hotkey", text: "type_text", wheel: "scroll" }[e.k]; c.args = { key: { keys: e.v }, text: { text: e.v }, wheel: { amount: e.dy } }[e.k]; }
  if (c.do === "task") {
    say(`Sender til ${d.name} …`);
    if (await act("task", () => devices.run(d.id, "computer_task", { task: c.task }, false))) { say(`${d.name} går i gang: “${c.task}”`); refresh(); } else say("");
    return;
  }
  say("Et øjeblik …");
  const a = await act("cmd", () => devices.run(d.id, c.action, c.args));
  say(!a ? "" : a.status === "done" ? "Gjort: " + text : a.error || "Computeren svarede ikke."); refresh();
}
const steer = (id, what) => act("t" + id, () => api(`/api/device-actions/${id}/${what}`, { method: "POST" }), { stop: "Stoppet", pause: "På pause", resume: "Fortsætter" }[what]).then(refresh);

async function openLive() {
  const d = cur(); if (!d) return; tab("skaerm");
  const s = await act("live", () => api(`/api/devices/${d.id}/remote`, { method: "POST", body: { client: CLIENT, name: NAME } }));
  if (s && on()) {
    live.open(s.id);
    await api(`/api/remote/${s.id}/take`, { method: "POST", body: { client: CLIENT, name: NAME } }).catch(() => {});
    refresh();
  }
}
async function closeLive() { const sid = live?.sid; live?.close(); if (sid) { const s = S?.sessions.find((x) => x.id === sid); if (!s || s.viewers.filter((v) => v.client !== CLIENT).length === 0) await act("close", () => api(`/api/remote/${sid}/state/close`, { method: "POST" })); } refresh(); }
const take = () => live?.sid && act("take", () => api(`/api/remote/${live.sid}/take`, { method: "POST", body: { client: CLIENT, name: NAME } }), "Du styrer nu");
async function stopAll() { live?.close(); const r = await act("stop", () => api("/api/control/stop", { method: "POST" })); if (r) toast(`Alt er stoppet${r.actions + r.jobs ? ` (${r.actions + r.jobs} opgaver)` : ""}`, 5000); refresh(); }
const release = () => act("rel", () => api("/api/control/release", { method: "POST" }), "Nødstop er ophævet").then(refresh);
function tab(t) { root.dataset.tab = t; LS.set("jarvis_cc_tab", t); $$(".sty-tabs button", root).forEach((b) => b.setAttribute("aria-selected", b.dataset.cc === "tab:" + t)); }

async function click(e) {
  const b = e.target.closest("[data-cc]"); if (!b) return;
  const i = b.dataset.cc.indexOf(":"), k = i < 0 ? b.dataset.cc : b.dataset.cc.slice(0, i), v = i < 0 ? "" : b.dataset.cc.slice(i + 1);
  const d = k === "update" || k === "revoke" || k === "rename" ? S.devices.find((x) => x.id === (+v || dev)) : cur();
  switch (k) {
    case "tab": return tab(v);
    case "dev": if (+v !== dev) { live?.close(); dev = +v; LS.set("jarvis_cc_dev", v); $("#ccMore").open = false; files(); paint(); } if (root.dataset.tab === "computere" && getComputedStyle($(".sty-tabs", root)).display !== "none") tab("skaerm"); return;
    case "stopall": return stopAll(); case "release": return release();
    case "live": return openLive(); case "unlive": return closeLive(); case "take": return take();
    case "drag": live.drag = !live.drag; b.setAttribute("aria-pressed", live.drag); return toast(live.drag ? "Stryg med én finger for at trække" : "Stryg med én finger for at rulle");
    case "hold": return act("hold", () => api(`/api/remote/${live.sid}/state/${live.st.phase === "paused" ? "resume" : "pause"}`, { method: "POST" }));
    case "kb": { const x = $("#ccKeys"); x.hidden = !x.hidden; b.setAttribute("aria-expanded", !x.hidden); if (!x.hidden) $("#ccText").focus(); return; }
    case "key": return canType() && live.send({ k: "key", v });
    case "full": root.classList.toggle("full"); b.textContent = root.classList.contains("full") ? "Forlad fuld skærm" : "Fuld skærm"; return;
    case "mic": return deps.voiceOn?.() ? deps.stopVoice?.() : deps.voiceTap?.();
    case "ok": case "no": { const r = await act("a" + v, () => (k === "ok" ? approvals.approve(+v) : approvals.reject(+v)), k === "ok" ? "Godkendt" : "Afvist"); return r && refresh(); }
    case "tpause": return steer(v, "pause"); case "tresume": return steer(v, "resume"); case "tstop": return steer(v, "stop");
    case "jpause": return act("j" + v, () => jobs.pause(v), "På pause").then(refresh); case "jstop": return act("j" + v, () => jobs.cancel(v), "Stoppet").then(refresh);
    case "jcont": jobs.cont(v).catch((x) => toast(x.message, 5000)).finally(refresh); toast("Fortsætter"); return setTimeout(refresh, 800);
    case "sys": sys = v; return paintPair(extra);
    case "pair": { const r = await act("pair", () => devices.pair()); if (!r) return; extra = r.code; paintPair(extra); clearInterval(pairT); const end = Date.now() + 6e5;
      pairT = setInterval(() => { if (!on() || Date.now() > end) { clearInterval(pairT); extra = null; return on() && paintPair(); } const n = S?.devices.find((x) => x.id === r.device_id); if (n) { clearInterval(pairT); extra = null; dev = n.id; LS.set("jarvis_cc_dev", n.id); paintPair(); toast(`${n.name} er forbundet`, 5000); tab("skaerm"); files(); paint(); } }, 1500); return; }
    case "copy": try { await navigator.clipboard.writeText($("#ccLine").textContent); toast("Kopieret"); } catch { toast("Markér og kopiér teksten"); } return;
    case "rename": { const n = prompt("Hvad skal computeren hedde?", d.name); return n?.trim() && act("ren", () => api(`/api/devices/${d.id}`, { method: "PATCH", body: { name: n.trim() } })).then(refresh); }
    case "revoke": if (confirm(`Fjern adgangen til ${d.name}? Den kan først bruges igen, når du forbinder den på ny.`) && await act("rev", () => devices.remove(d.id), "Adgangen er fjernet")) { if (d.id === dev) { live?.close(); dev = null; } refresh(); } return;
    case "update": return act("upd", () => devices.run(d.id, "self_update", {}, false), "Opdaterer – det tager et minuts tid");
    case "cloudstop": return act("cloud", () => api("/api/cloudpc/stop", { method: "POST", body: {} }), "Slukket").then(cloud);
    case "dir": return files(v); case "get": return download(v);
    case "ren": { const old = v.split(/[\\/]/).at(-1), n = prompt("Nyt navn", old); return n?.trim() && n !== old && fileOp("file_op", { op: "rename", path: v, to: n.trim() }, "Omdøbt"); }
    case "del": return confirm(`Smid ${v.split(/[\\/]/).at(-1)} ud? Den flyttes til Jarvis' papirkurv på computeren.`) && fileOp("file_op", { op: "trash", path: v }, "Flyttet til papirkurven");
    case "mkdir": { const n = prompt("Mappens navn"); return n?.trim() && fileOp("file_op", { op: "mkdir", path: join(path, n.trim()) }, "Mappen er lavet"); }
  }
}
