// Webstudie: Jarvis' udviklingsværktøj til hjemmesider, webapps og spil (erstatter Kodeværkstedet).
//  Projekter · skabeloner · AI-udvikler (planlægger → skriver fil for fil → tester selv → retter fejl) · editor ·
//  live-forhåndsvisning (mobil/tablet/computer, flere sider, konsol) · checkpoints · billeder · ZIP ·
//  GitHub (opret repo, skub ændringer, åbn eksisterende repo) · udgivelse på GitHub Pages eller Vercel.
import { $, esc, generate, save, state, stopGenerating, toast } from "./core.js";
import { ic } from "./icons.js";
import { md } from "./md.js";
import { apps, cachedUser, isConnected, platform } from "./account.js";
import { TEMPLATES, addCheckpoint, canPatch, changesBetween, deployTarget, extractCode, fileMessages, fixRequest, githubTokenUrl, langOf, newProject,
  normPath, parsePlan, planMessages, quickTarget, restoreCheckpoint, slug, VERCEL_TOKEN_URL } from "./web-core.js";
import { buildDoc, navTarget, needsTransform } from "./web-preview.js";
import { mountEditor } from "./web-editor.js";
import { EFFECTS, FX_GROUPS, cleanFx, ensureFx } from "./web-fx.js";
import { animatePage, applyPatch, auditSite, autoFix, duplicateEl, elementAt, moveEl, parentOf, parsePatch, removeEl, setAttr, setFx, setStyle, setText } from "./web-edit.js";

const DEVICES = { mobil: 390, tablet: 820, fuld: 0 };
const ui = { project: null, file: null, page: "index.html", tab: "chat", device: "fuld", logs: [], busy: false, editor: null, frameKey: 0,
  stores: {}, showCode: true, view: "home", inspect: false, sel: null, hist: [], hi: -1, scroll: 0, full: false };
let host = null, nav = null, pendingAsk = "", previewTimer = 0, babelP = null;

const owner = () => { const u = cachedUser(); return !u || u.role === "super_admin"; };
const projects = () => (state.projects ||= []);
const touch = (p) => { p.updatedAt = Date.now(); save("projects"); };
const wide = () => matchMedia("(min-width: 1100px)").matches;

/** Chatten (værktøjet code_build) kan sende en opgave hertil. */
export function prefillCode(text) { pendingAsk = String(text || "").slice(0, 4000); }

export function renderWeb(mount, { go } = {}) {
  host = mount || $("#view"); nav = go;
  const cur = projects().find((p) => p.id === state.settings.currentProject && p.files);
  // En opgave fra chatten retter kun det åbne projekt, når den lyder som en rettelse – ellers er det et nyt projekt
  const fix = pendingAsk && cur && /^\s*(ret|ændr|tilføj|gør|fjern|skift|flyt|opdat|udvid|sæt)/i.test(pendingAsk);
  if (pendingAsk && !fix && !ui.busy) { const p = newProject(pendingAsk.split(/[.\n]/)[0].slice(0, 50), "tom"); projects().unshift(p); openProject(p); }
  else if (cur && (pendingAsk || ui.view === "project")) openProject(cur, false);
  else drawHome();
}

// =============================================================== Forside: projekter, skabeloner, GitHub
function drawHome() {
  ui.view = "home"; ui.project = null;
  document.body.classList.remove("web-full");
  const list = projects().filter((p) => p.files).sort((a, b) => (b.updatedAt || b.createdAt || 0) - (a.updatedAt || a.createdAt || 0));
  host.innerHTML = `<div class="web-home">
    <header class="web-hero"><div><h2>Webstudie</h2><p class="muted">Beskriv en hjemmeside, app eller et spil. Jarvis skriver koden, tester den og lægger den på nettet. Bagefter kan du pege på siden og rette den.</p></div></header>
    <div id="wsNeed"></div>
    <form class="card web-start" id="wsStart">
      <label for="wsIdea"><b>Hvad skal vi bygge?</b></label>
      <textarea id="wsIdea" rows="3" placeholder="Fx: En hjemmeside til Success Cleaning med ydelser, priser, anmeldelser og en tilbudsformular – sort og guld"></textarea>
      <div class="row web-start-row"><select id="wsTpl" aria-label="Start fra">${Object.entries(TEMPLATES).map(([k, t]) => `<option value="${k}"${k === "tom" ? " selected" : ""}>${esc(t.name)}</option>`).join("")}</select>
        <button class="btn" type="submit">${ic("spark", 16)} Byg det</button></div>
    </form>
    <h3 class="web-h">Start fra en skabelon</h3>
    <div class="web-tpls">${Object.entries(TEMPLATES).map(([k, t]) => `<button class="web-tpl" data-tpl="${k}" type="button"><span class="web-tpl-ic">${ic(t.icon, 22)}</span><b>${esc(t.name)}</b><small>${esc(t.sub)}</small></button>`).join("")}</div>
    ${list.length ? `<h3 class="web-h">Dine projekter</h3><div class="web-projs">${list.map((p) => `<button class="web-proj" data-open="${esc(p.id)}" type="button">
      <b>${esc(p.name)}</b><small>${Object.keys(p.files).length} filer · ${new Date(p.updatedAt || p.createdAt || Date.now()).toLocaleDateString("da-DK")}${p.repo ? " · " + esc(p.repo) : ""}</small>
      ${p.live ? `<span class="web-live">● Live</span>` : ""}</button>`).join("")}</div>` : ""}
    <button class="web-mi" id="wsPaper" type="button">${ic("file", 18)}<span class="grow"><b>Skal det være på papir?</b><br><small class="muted">Brochurer, flyers og plakater laves i Design-studiet (PDF)</small></span></button>
    <h3 class="web-h" id="wsGit">GitHub og udgivelse</h3>
    <div id="wsSetup" class="card web-setup"><div class="muted">Tjekker forbindelser…</div></div>
    <div id="wsRepos"></div>
    <details class="card web-guide"><summary><b>Det skal du bruge – og hvad det koster</b></summary>
      <ul>
        <li><b>Webstudiet</b> (her) – skriv, se og test koden. Gratis, intet at installere.</li>
        <li><b>GitHub</b> – gemmer koden med fuld historik. Gratis. Jarvis opretter selv repoet.</li>
        <li><b>GitHub Pages</b> – gratis hosting af hjemmesider, apps og spil uden server (adresse: <i>brugernavn.github.io/projekt</i>).</li>
        <li><b>Vercel</b> (valgfri) – gratis hosting med serverfunktioner i <code>/api</code> og build (Next.js, Vite). Bruges automatisk, når nøglen er sat.</li>
        <li><b>Database/login</b> – fx Neon (Postgres) eller Supabase via Vercel; bed Jarvis om det i chatten, når du har brug for det.</li>
        <li><b>Eget domæne</b> (fx successcleaning.dk) – købes hos en udbyder (ca. 100–150 kr./år) og peges på GitHub Pages eller Vercel med DNS.</li>
      </ul></details>
  </div>`;
  $("#wsPaper").onclick = () => nav?.("grafik");
  $("#wsStart").onsubmit = (e) => {
    e.preventDefault();
    const idea = $("#wsIdea").value.trim(), tpl = $("#wsTpl").value;
    if (!idea) return $("#wsIdea").focus();
    const p = newProject(idea.split(/[.\n]/)[0].slice(0, 50), tpl);
    projects().unshift(p); touch(p);
    pendingAsk = idea; openProject(p);
  };
  host.querySelector(".web-tpls").onclick = (e) => {
    const b = e.target.closest("[data-tpl]"); if (!b) return;
    const t = TEMPLATES[b.dataset.tpl];
    const name = prompt("Navn på projektet:", t.name); if (name == null) return;
    const p = newProject(name || t.name, b.dataset.tpl); projects().unshift(p); touch(p); openProject(p);
  };
  host.querySelector(".web-projs")?.addEventListener("click", (e) => {
    const b = e.target.closest("[data-open]"); if (!b) return;
    const p = projects().find((x) => x.id === b.dataset.open); if (p) openProject(p);
  });
  drawSetup($("#wsSetup"), () => drawRepos());
}

/** GitHub/Vercel-status med trin-for-trin-opsætning (nøglen indsættes direkte her). */
async function drawSetup(el, onReady) {
  if (!el) return;
  if (!isConnected()) { el.innerHTML = `<p>Udgivelse på GitHub kører gennem din Jarvis-server. <button class="btn sm" id="wsLogin" type="button">Log ind</button></p><p class="muted">Du kan stadig bygge, teste og hente projekter som ZIP uden login.</p>`; $("#wsLogin", el)?.addEventListener("click", () => nav?.("account")); return; }
  if (!owner()) { el.innerHTML = `<p class="muted">Udgivelse bruger ejerens GitHub-konto og er kun for ejeren. Du kan bygge, teste og hente ZIP.</p>`; return; }
  let st;
  try { st = await apps.setup(); } catch (e) { el.innerHTML = `<div class="warnbox">Kunne ikke tjekke GitHub: ${esc(e.message)}</div>`; return; }
  ui.setup = st;
  const gh = st.github || {}, vc = st.vercel || {};
  el.innerHTML = `
    <div class="web-conn"><span class="dot ${gh.ok ? "ok" : "bad"}"></span><div class="grow"><b>GitHub</b><small>${gh.ok ? `Forbundet som ${esc(gh.login)} – Jarvis kan oprette repos og udgive` : esc(gh.error || "Ikke forbundet")}</small></div></div>
    ${gh.ok ? "" : `<ol class="web-steps">
      <li><a class="btn sm" href="${esc(githubTokenUrl())}" target="_blank" rel="noopener">${ic("key", 14)} Lav GitHub-nøgle</a> – alt er udfyldt på forhånd. Vælg <b>All repositories</b> og tryk <b>Generate token</b>.</li>
      <li>Kopiér nøglen (starter med <code>github_pat_</code>) og indsæt den her:
        <div class="row"><input id="wsGhTok" type="password" autocomplete="off" placeholder="github_pat_…" class="grow" aria-label="GitHub-nøgle"><button class="btn sm" id="wsGhSave" type="button">Gem</button></div></li></ol>`}
    <div class="web-conn"><span class="dot ${vc.ok ? "ok" : ""}"></span><div class="grow"><b>Vercel</b> <small class="muted">(valgfri)</small><small>${vc.ok ? "Forbundet – apps med server/build udgives på Vercel" : vc.error ? esc(vc.error) : "Ikke sat op – hjemmesider udgives gratis på GitHub Pages"}</small></div>
      ${vc.ok ? "" : `<button class="btn ghost sm" id="wsVcShow" type="button">Tilføj</button>`}</div>
    <div id="wsVc" hidden class="web-steps"><p><a href="${VERCEL_TOKEN_URL}" target="_blank" rel="noopener">Lav et Vercel-token</a> (Scope: din konto, ingen udløb) og indsæt det:</p>
      <div class="row"><input id="wsVcTok" type="password" autocomplete="off" placeholder="Vercel-token" class="grow" aria-label="Vercel-token"><button class="btn sm" id="wsVcSave" type="button">Gem</button></div>
      <p class="muted">Vercel skal også have adgang til dine GitHub-repos: vercel.com → Settings → Git → GitHub → All repositories.</p></div>`;
  const need = $("#wsNeed");
  if (need) {
    need.innerHTML = gh.ok ? "" : `<button class="web-need" type="button">${ic("key", 18)}<span class="grow"><b>Ét trin mangler, før du kan udgive</b><br><small>Jarvis skal have en GitHub-nøgle. Det tager et par minutter. Du kan godt bygge og teste imens.</small></span>${ic("chevron", 16)}</button>`;
    need.onclick = () => $("#wsGit")?.scrollIntoView({ behavior: "smooth" });
  }
  const saveKey = async (name, input) => {
    const v = input.value.trim(); if (!v) return input.focus();
    try { await platform.setSecret(name, v); input.value = ""; toast("Nøglen er gemt krypteret på serveren"); drawSetup(el, onReady); }
    catch (e) { toast("Kunne ikke gemme: " + e.message, 6000); }
  };
  $("#wsGhSave", el)?.addEventListener("click", () => saveKey("github_token", $("#wsGhTok", el)));
  $("#wsVcSave", el)?.addEventListener("click", () => saveKey("vercel_token", $("#wsVcTok", el)));
  $("#wsVcShow", el)?.addEventListener("click", () => { $("#wsVc", el).hidden = false; });
  if (gh.ok) onReady?.(st);
}

async function drawRepos() {
  const el = $("#wsRepos"); if (!el) return;
  try {
    const { apps: list } = await apps.list();
    if (!list?.length) return;
    el.innerHTML = `<h3 class="web-h">Dine apps på GitHub</h3><div class="web-projs">${list.map((a) => {
      const local = projects().find((p) => p.repo === a.repo);
      return `<div class="web-proj"><b>${esc(a.name)}</b><small>${esc(a.repo)}${a.homepage ? ` · <a href="${esc(a.homepage)}" target="_blank" rel="noopener">live</a>` : ""}</small>
        <button class="btn sub sm" data-import="${esc(a.repo)}" type="button">${local ? "Åbn" : "Åbn i Webstudie"}</button></div>`;
    }).join("")}</div>`;
    el.onclick = async (e) => {
      const b = e.target.closest("[data-import]"); if (!b) return;
      const local = projects().find((p) => p.repo === b.dataset.import);
      if (local) return openProject(local);
      b.disabled = true; b.textContent = "Henter…";
      try {
        const r = await apps.files(b.dataset.import);
        const p = newProject(r.repo.split("/")[1], "tom");
        p.files = r.files; p.repo = r.repo; p.live = r.live || ""; p.published = { ...r.files };
        projects().unshift(p); touch(p); openProject(p);
        if (r.skipped?.length) toast(`${r.skipped.length} filer blev ikke hentet (for store eller binære)`);
      } catch (err) { toast("Kunne ikke hente: " + err.message, 6000); b.disabled = false; b.textContent = "Åbn i Webstudie"; }
    };
  } catch { /* ingen apps endnu */ }
}

// =============================================================== Projekt
function openProject(p, fresh = true) {
  ui.view = "project"; ui.project = p; state.settings.currentProject = p.id; save("settings");
  if (fresh || !ui.file || !(ui.file in p.files)) ui.file = p.files["index.html"] != null ? "index.html" : Object.keys(p.files).sort()[0] || null;
  if (fresh || !(ui.page in p.files)) ui.page = p.files["index.html"] != null ? "index.html" : Object.keys(p.files).find((k) => /\.html?$/.test(k)) || "index.html";
  if (fresh) { ui.hist = [ui.page]; ui.hi = 0; ui.scroll = 0; ui.inspect = false; ui.sel = null; }
  ui.logs = []; ui.full = false;
  p.chat ||= []; p.checkpoints ||= [];
  drawProject();
  if (pendingAsk) { const t = pendingAsk; pendingAsk = ""; setTimeout(() => runAgent(t), 60); }
}

function drawProject() {
  const p = ui.project;
  document.body.classList.add("web-full");
  host.innerHTML = `<div class="web" data-tab="${ui.tab}">
    <header class="web-top">
      <button class="iconbtn" id="wsBack" type="button" aria-label="Alle projekter">${ic("back", 18)}</button>
      <button class="web-name" id="wsName" type="button" title="Omdøb">${esc(p.name)}</button>
      ${p.live ? `<a class="web-live" href="${esc(p.live)}" target="_blank" rel="noopener">● Live</a>` : ""}
      <span class="grow"></span>
      <button class="btn sm" id="wsPub" type="button">${ic("globe", 15)} <span>Udgiv</span></button>
      <button class="iconbtn" id="wsMenu" type="button" aria-label="Mere">${ic("dots", 18)}</button>
    </header>
    <nav class="web-tabs" role="tablist" aria-label="Visning">
      <button role="tab" data-wtab="chat" type="button">${ic("chat", 15)} Chat</button>
      <button role="tab" data-wtab="code" type="button">${ic("code", 15)} Kode</button>
      <button role="tab" data-wtab="view" type="button">${ic("eye", 15)} Vis <span class="web-err-badge" id="wsErrBadge" hidden></span></button>
    </nav>
    <div class="web-panes">
      <section class="web-chat" aria-label="AI-udvikler">
        <div class="web-msgs" id="wsMsgs"></div>
        <div class="web-chips" id="wsChips"></div>
        <form class="web-ask" id="wsAsk">
          <textarea id="wsIn" rows="2" placeholder="Beskriv hvad der skal bygges eller ændres…" aria-label="Besked til Jarvis"></textarea>
          <button class="btn" id="wsSend" type="submit" aria-label="Send">${ic("send", 16)}</button>
        </form>
      </section>
      <section class="web-code" aria-label="Kode">
        <div class="web-files" id="wsFiles"></div>
        <div class="web-edit-wrap"><div class="web-edit-head"><b id="wsFileName"></b><span class="grow"></span><span class="muted" id="wsFileInfo"></span></div><div id="wsEditor" class="web-editor"></div></div>
      </section>
      <section class="web-view" aria-label="Forhåndsvisning">
        <div class="web-vbar web-addr">
          <button class="iconbtn" id="wsPrev" type="button" aria-label="Tilbage">${ic("back", 16)}</button>
          <button class="iconbtn flip" id="wsNext" type="button" aria-label="Frem">${ic("back", 16)}</button>
          <select id="wsPage" aria-label="Side"></select>
          <button class="iconbtn" id="wsReload" type="button" aria-label="Genindlæs">${ic("refresh", 16)}</button>
          <button class="iconbtn" id="wsFull" type="button" aria-label="Fuld skærm" aria-pressed="false">${ic("expand", 16)}</button>
        </div>
        <div class="web-vbar web-tools">
          <button class="wt" id="wsPick" type="button" aria-pressed="false">${ic("edit", 15)} Peg og ret</button>
          <button class="wt" id="wsLive" type="button">${ic("spark", 15)} Animér</button>
          <button class="wt" id="wsCheck" type="button">${ic("check", 15)} Tjek</button>
          <span class="grow"></span>
          <div class="seg" role="group" aria-label="Skærm">${Object.keys(DEVICES).map((d) => `<button data-dev="${d}" type="button" aria-pressed="${ui.device === d}">${d === "mobil" ? "Mobil" : d === "tablet" ? "Tablet" : "Fuld"}</button>`).join("")}</div>
        </div>
        <div class="web-stage" id="wsStage"><iframe id="wsFrame" title="Forhåndsvisning" sandbox="allow-scripts allow-forms allow-modals allow-pointer-lock allow-downloads"></iframe></div>
        <div class="web-pick" id="wsPanel" hidden></div>
        <details class="web-console" id="wsConsole"><summary>Konsol <span id="wsLogCount" class="muted"></span><button class="btn sm web-fix" id="wsFix" type="button" hidden>${ic("spark", 13)} Ret fejlene</button></summary><div class="web-logs" id="wsLogs"></div></details>
      </section>
    </div></div>`;
  wireProject();
  drawMsgs(); drawFiles(); drawEditor(); drawPages(); setTab(ui.tab, true); refreshPreview(true);
}

function setTab(t, quiet) {
  ui.tab = t;
  host.querySelector(".web").dataset.tab = t;
  host.querySelectorAll("[data-wtab]").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.wtab === t)));
  if (!quiet && t === "view" && ui.dirty) refreshPreview();      // siden er allerede indlæst – kun ny kode kræver en ny
}

function wireProject() {
  const p = ui.project;
  $("#wsBack").onclick = () => { ui.view = "home"; drawHome(); };
  $("#wsName").onclick = () => { const n = prompt("Nyt navn:", p.name); if (n?.trim()) { p.name = n.trim().slice(0, 80); touch(p); drawProject(); } };
  host.querySelector(".web-tabs").onclick = (e) => { const b = e.target.closest("[data-wtab]"); if (b) setTab(b.dataset.wtab); };
  $("#wsAsk").onsubmit = (e) => { e.preventDefault(); if (ui.busy) { stopGenerating(); ui.stop = true; return; } const t = $("#wsIn").value.trim(); if (t) { $("#wsIn").value = ""; runAgent(t); } };
  $("#wsIn").addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing && wide()) { e.preventDefault(); $("#wsAsk").requestSubmit(); } });
  $("#wsChips").onclick = (e) => { const b = e.target.closest("[data-chip]"); if (b && !ui.busy) runAgent(b.dataset.chip); };
  $("#wsMsgs").onclick = (e) => {
    const r = e.target.closest("[data-restore]");
    if (r && !ui.busy) { const i = +r.dataset.restore; if (confirm("Gå tilbage til før denne ændring? (Du kan fortryde igen bagefter.)")) { restoreCheckpoint(p, i); touch(p); toast("Gendannet"); drawFiles(); drawEditor(); drawPages(); drawMsgs(); refreshPreview(true); } }
    const f = e.target.closest("[data-gofile]"); if (f && p.files[f.dataset.gofile] != null) { ui.file = f.dataset.gofile; drawFiles(); drawEditor(); setTab("code"); }
  };
  host.querySelector(".seg").onclick = (e) => { const b = e.target.closest("[data-dev]"); if (!b) return; ui.device = b.dataset.dev; host.querySelectorAll("[data-dev]").forEach((x) => x.setAttribute("aria-pressed", String(x === b))); sizeStage(); };
  $("#wsPage").onchange = (e) => goPage(e.target.value);
  $("#wsPrev").onclick = () => step(-1); $("#wsNext").onclick = () => step(1);
  $("#wsFull").onclick = () => { ui.full = !ui.full; host.querySelector(".web").classList.toggle("full", ui.full); $("#wsFull").setAttribute("aria-pressed", String(ui.full)); $("#wsFull").setAttribute("aria-label", ui.full ? "Luk fuld skærm" : "Fuld skærm"); sizeStage(); };
  $("#wsPick").onclick = () => setInspect(!ui.inspect);
  $("#wsLive").onclick = () => openLive();
  $("#wsCheck").onclick = () => openCheck();
  $("#wsReload").onclick = () => refreshPreview(true);
  $("#wsFix").onclick = (e) => { e.preventDefault(); const errs = ui.logs.filter((l) => l.level === "error").map((l) => l.text); if (errs.length && !ui.busy) { setTab("chat"); runAgent(fixRequest(errs)); } };
  $("#wsPub").onclick = () => openPublish();
  $("#wsMenu").onclick = () => openMenu();
  if (!window.__jarvisWebHook) {
    window.__jarvisWebHook = true;
    addEventListener("message", onFrameMsg);
    addEventListener("resize", () => sizeStage());
  }
}

// ---------------- Chat med AI-udvikleren ----------------
const CHIPS_NEW = ["Gør designet mere eksklusivt", "Lav en vild forside med animationer", "Tilføj en kontaktformular", "Gør den hurtigere og SEO-venlig", "Tilføj mørk tilstand"];
function drawMsgs() {
  const p = ui.project, el = $("#wsMsgs"); if (!el) return;
  const msgs = p.chat.slice(-30);
  el.innerHTML = msgs.length ? msgs.map((m) => m.role === "user"
    ? `<div class="wm user">${esc(m.content)}</div>`
    : `<div class="wm bot${m.live ? " live" : ""}">${m.content ? `<div class="wm-txt">${md(m.content)}</div>` : ""}
        ${m.steps?.length ? `<ul class="wm-steps">${m.steps.map((s) => `<li class="st-${s.state}"><span class="st-ic" aria-hidden="true"></span><button type="button" data-gofile="${esc(s.path)}" class="linkish">${esc(s.path)}</button><small>${esc(s.note || "")}</small></li>`).join("")}</ul>` : ""}
        ${m.status ? `<div class="wm-status"><span class="spin" aria-hidden="true"></span>${esc(m.status)}</div>` : ""}
        ${m.changes?.length ? `<div class="wm-changes">${m.changes.map((c) => `<span class="chg"><b>${esc(c.path)}</b> <i class="add">+${c.added}</i> <i class="rem">−${c.removed}</i>${c.kind === "ny" ? " ny" : c.kind === "slettet" ? " slettet" : ""}</span>`).join("")}</div>` : ""}
        ${m.cp != null && !m.live && p.checkpoints?.[m.cp] ? `<button class="btn ghost sm" type="button" data-restore="${m.cp}">${ic("refresh", 13)} Fortryd denne ændring</button>` : ""}
      </div>`).join("")
    : `<div class="wm bot"><div class="wm-txt"><p>Hej! Fortæl mig, hvad <b>${esc(p.name)}</b> skal være eller kunne. Jeg planlægger, skriver alle filerne, tester siden og retter fejl – du ser det live under <b>Vis</b>.</p></div></div>`;
  el.scrollTop = el.scrollHeight;
  $("#wsChips").innerHTML = ui.busy ? "" : CHIPS_NEW.map((c) => `<button class="chip" type="button" data-chip="${esc(c)}">${esc(c)}</button>`).join("");
  host.querySelector(".web")?.classList.toggle("busy", ui.busy);
  const send = $("#wsSend"); if (send) { send.innerHTML = ui.busy ? ic("stop", 16) : ic("send", 16); send.setAttribute("aria-label", ui.busy ? "Stop" : "Send"); }
}

function setStatus(m, s) { m.status = s; drawMsgs(); }

const GEN = { tier: "code", temperature: 0.2 };

/** Kalder AI'en; fortsætter automatisk hvis svaret blev afskåret (lange filer). */
async function gen(messages, { max_tokens = 4096, onToken, json = false } = {}) {
  let finish = "", out = "";
  out = await generate(messages, { ...GEN, json, max_tokens, onToken, onMeta: (m) => { if (m?.finish) finish = m.finish; } });
  for (let i = 0; i < 3 && finish === "length" && !json && !ui.stop; i++) {
    finish = "";
    const base = out;
    const more = await generate([...messages, { role: "assistant", content: out }, { role: "user", content: "Du blev afbrudt. Fortsæt PRÆCIS hvor du slap – kun resten af koden, ingen gentagelse, ingen forklaring, ingen ``` i starten." }],
      { ...GEN, max_tokens, onToken: (t) => onToken?.(base + t), onMeta: (m) => { if (m?.finish) finish = m.finish; } });
    out = base + more.replace(/^```[^\n]*\n/, "");
  }
  return out;
}

async function babel() {
  if (window.Babel) return window.Babel;
  babelP ||= new Promise((res, rej) => {
    const s = document.createElement("script");
    s.src = "https://unpkg.com/@babel/standalone@7/babel.min.js"; s.crossOrigin = "anonymous";
    s.onload = () => (window.Babel ? res(window.Babel) : rej(new Error("Babel mangler")));
    s.onerror = () => { babelP = null; rej(new Error("Kunne ikke hente JSX-oversætteren (kræver net)")); };
    document.head.appendChild(s);
  });
  return babelP;
}
async function transformer(files) {
  if (!needsTransform(files)) return null;
  const B = await babel();
  return (code, path) => B.transform(code, { filename: path, sourceType: "module", presets: [["react", { runtime: "automatic" }],
    ...(/\.tsx?$/i.test(path) ? [["typescript", { isTSX: /\.tsx$/i.test(path), allExtensions: true }]] : [])] }).code;
}

/** Bygger og kører siden i en usynlig sandkasse og samler fejl (Jarvis tester sit eget arbejde). */
async function selfTest(files, page, { width = 1024 } = {}) {
  let tr = null;
  try { tr = await transformer(files); } catch (e) { return [e.message]; }
  let built;
  try { built = buildDoc(files, page, { transform: tr }); } catch (e) { return ["Kunne ikke samle siden: " + e.message]; }
  const errs = [...built.warnings.map((w) => "Advarsel: " + w)];
  return new Promise((resolve) => {
    const f = document.createElement("iframe");
    f.setAttribute("sandbox", "allow-scripts allow-forms");
    f.setAttribute("aria-hidden", "true"); f.tabIndex = -1;
    f.style.cssText = `position:fixed;left:-10000px;top:0;width:${width}px;height:768px;border:0;opacity:0;pointer-events:none`;
    let t2 = 0, m = null;
    const done = () => { clearTimeout(t1); clearTimeout(t2); removeEventListener("message", on); f.remove(); resolve(Object.assign([...new Set(errs)].slice(0, 10), { m })); };
    const on = (e) => {
      if (e.source !== f.contentWindow || !e.data?.jarvisWeb) return;
      if (e.data.kind === "log" && e.data.level === "error") errs.push(e.data.text);
      if (e.data.kind === "ready") { m = e.data.m || null; clearTimeout(t2); t2 = setTimeout(done, 1800); }
    };
    const t1 = setTimeout(done, 7000);
    addEventListener("message", on);
    f.srcdoc = built.html;
    document.body.appendChild(f);
  });
}

async function runAgent(request, { label = "" } = {}) {
  const p = ui.project; if (!p || ui.busy) return;
  ui.busy = true; ui.stop = false; if (ui.inspect) setInspect(false);
  const before = { ...p.files };
  addCheckpoint(p, label || request);
  const cp = p.checkpoints.length - 1;
  p.chat.push({ role: "user", content: label || request, ts: Date.now() });
  const m = { role: "assistant", content: "", steps: [], live: true, cp, ts: Date.now() };
  p.chat.push(m); touch(p);
  if (!wide()) setTab("chat");
  drawMsgs();
  let errors = [], answeredOnly = false;
  try {
    for (let round = 0; round < 3 && !ui.stop; round++) {
      const req = round === 0 ? request : fixRequest(errors);
      // 1) Plan (spring over ved én navngiven fil)
      setStatus(m, round === 0 ? "Planlægger…" : `Fandt ${errors.length} fejl – retter dem (forsøg ${round})…`);
      let plan;
      const quick = round === 0 && !label && quickTarget(p, request);   // peg-og-ret og tjek kan kræve flere filer (HTML + CSS)
      if (quick) plan = { summary: "", files: [{ path: quick, action: "edit", why: "" }] };
      else {
        const raw = await gen(planMessages(p, req, { errors: round ? errors : [] }), { max_tokens: 1200, json: true });
        plan = parsePlan(raw, p.files);
        if (!plan) throw new Error("AI'en lavede ingen brugbar plan – prøv at skrive mere konkret, hvad der skal laves.");
      }
      if (round === 0 && plan.summary) m.content = plan.summary;
      if (!plan.files.length) { answeredOnly = round === 0; break; }
      const steps = plan.files.map((f) => ({ path: f.path, state: "wait", note: f.action === "delete" ? "slettes" : f.action === "create" ? "ny fil" : "ændres" }));
      m.steps = round === 0 ? steps : [...m.steps, ...steps];
      drawMsgs();
      // 2) Skriv fil for fil
      const written = {};
      for (const [i, item] of plan.files.entries()) {
        if (ui.stop) break;
        const st = steps[i];
        st.state = "run"; setStatus(m, `Skriver ${item.path} (${i + 1}/${plan.files.length})…`);
        if (item.action === "delete") { delete p.files[item.path]; st.state = "ok"; st.note = "slettet"; continue; }
        if (ui.file !== item.path && (ui.tab === "code" || wide())) { ui.file = item.path; drawFiles(); drawEditor(); }
        let lines = 0;
        const patch = canPatch(p, item);
        const ask = (small) => gen(fileMessages(p, plan, item, req, { written, errors: round ? errors : [], patch: small }), {
          onToken: (t) => {
            const n = (t.match(/\n/g) || []).length;
            if (n !== lines) { lines = n; st.note = `${n} linjer…`; const li = $("#wsMsgs")?.querySelectorAll(".wm.bot.live .wm-steps li")[m.steps.indexOf(st)]; if (li) li.querySelector("small").textContent = st.note; }
            if (!small && ui.file === item.path && ui.editor) { ui.editor.setValue(extractCode(t, item.path) || ui.editor.getValue()); }
          } });
        let out = await ask(patch), code = "";
        if (patch && parsePatch(out).length) {
          const r = applyPatch(p.files[item.path], out);
          if (!r.failed.length) code = r.code;
          else if (!ui.stop) { st.note = "skriver filen forfra…"; drawMsgs(); out = await ask(false); }   // passede ikke entydigt: hele filen i stedet for et gæt
        }
        code ||= extractCode(out, item.path);
        if (patch && code && code.length < p.files[item.path].length * 0.4) code = "";   // et brudstykke må aldrig erstatte en stor fil
        if (!code.trim()) { st.state = "bad"; st.note = "fik ingen kode"; continue; }
        p.files[item.path] = code; written[item.path] = code;
        st.state = "ok"; st.note = `${code.split("\n").length} linjer`;
        touch(p); drawFiles(); if (ui.file === item.path) drawEditor(); drawPages(); schedulePreview();
      }
      ensureFx(p.files);
      if (ui.stop) break;
      // 3) Test i sandkassen
      setStatus(m, "Tester siden…");
      errors = (await selfTest(p.files, ui.page)).filter((x) => !/^Advarsel: Mangler https?:/.test(x));
      if (!errors.length) break;
    }
    m.changes = changesBetween(before, p.files);
    if (ui.stop) m.content = (m.content ? m.content + "\n\n" : "") + "_Stoppet._";
    else if (answeredOnly) { p.checkpoints.splice(cp, 1); m.cp = null; }
    else if (errors.length) m.content = (m.content || "Færdig.") + `\n\n⚠️ Der er stadig ${errors.length} fejl i forhåndsvisningen – tryk **Ret fejlene** under Vis, eller beskriv hvad der er galt.`;
    else if (!m.content) m.content = "Færdig – se resultatet under **Vis**.";
    if (!m.changes.length && !answeredOnly) { p.checkpoints.splice(cp, 1); m.cp = null; }
  } catch (e) {
    m.content = (m.content ? m.content + "\n\n" : "") + (e.code === "stopped" ? "_Stoppet._" : "⚠️ " + (e.message || e));
    m.changes = changesBetween(before, p.files);
    if (!m.changes.length) { p.checkpoints.splice(cp, 1); m.cp = null; }
  } finally {
    m.live = false; m.status = ""; ui.busy = false; touch(p);
    if (ui.project === p && $("#wsMsgs")) { ui.sel = null; drawPanel(); drawMsgs(); drawFiles(); drawEditor(); drawPages(); refreshPreview(true); if (!wide() && m.changes?.length && !errors.length) setTab("view", true); }
  }
}

// ---------------- Filer og editor ----------------
function drawFiles() {
  const p = ui.project, el = $("#wsFiles"); if (!el || !p) return;
  const paths = Object.keys(p.files).sort((a, b) => (a.split("/").length - b.split("/").length) || a.localeCompare(b));
  el.innerHTML = `<div class="web-files-head"><b>Filer</b><span class="grow"></span>
      <button class="iconbtn sm" id="wsNewFile" type="button" aria-label="Ny fil">${ic("plus", 15)}</button>
      <label class="iconbtn sm" aria-label="Upload billede eller fil">${ic("image", 15)}<input id="wsUpload" type="file" multiple hidden></label></div>
    ${paths.map((f) => `<button class="web-file${f === ui.file ? " on" : ""}" data-f="${esc(f)}" type="button" title="${esc(f)}"><span class="ext ext-${esc(f.split(".").pop())}">${esc((f.split(".").pop() || "").slice(0, 4))}</span><span class="nm">${esc(f)}</span></button>`).join("")}`;
  el.onclick = (e) => {
    const b = e.target.closest("[data-f]");
    if (b) { ui.file = b.dataset.f; if (/\.html?$/.test(ui.file)) ui.page = ui.file; drawFiles(); drawEditor(); drawPages(); return; }
    if (e.target.closest("#wsNewFile")) {
      const n = normPath(prompt("Filnavn (fx om.html, css/side.css, js/app.js):") || "");
      if (!n) return; if (p.files[n] != null) return toast("Filen findes allerede");
      p.files[n] = ""; ui.file = n; touch(p); drawFiles(); drawEditor(); drawPages();
    }
  };
  $("#wsUpload").onchange = async (e) => {
    for (const f of e.target.files) {
      const isText = /^text\/|json|javascript|xml|svg/.test(f.type) || /\.(html?|css|js|jsx|json|md|txt|svg)$/i.test(f.name);
      let path, value;
      try { if (isText) { path = normPath(f.name.replace(/\s+/g, "-").toLowerCase()); value = await f.text(); } else [path, value] = await readImage(f); }
      catch (err) { toast(err.message, 6000); continue; }
      if (!path) continue;
      p.files[path] = value;
      toast(`${path} er tilføjet${isText ? "" : " – brug den som src=\"" + path + "\""}`);
    }
    touch(p); drawFiles(); refreshPreview(true);
  };
}

const readData = (b) => new Promise((ok, no) => { const fr = new FileReader(); fr.onload = () => ok(fr.result); fr.onerror = () => no(new Error("Filen kunne ikke læses")); fr.readAsDataURL(b); });
/** Billede → [sti, data-URL]. Store billeder fra telefonen gøres mindre, så siden er hurtig og kan udgives. */
async function readImage(f) {
  const base = slug(f.name.replace(/\.[^.]+$/, "")), ext = (f.name.split(".").pop() || "bin").toLowerCase();
  if (f.size <= 350_000 && /^(png|jpe?g|gif|webp|ico|avif|mp3|woff2?)$/.test(ext)) return [normPath(`img/${base}.${ext}`), await readData(f)];
  if (!/^image\//.test(f.type)) { if (f.size > 600_000) throw new Error(`${f.name} er for stor (højst 600 KB)`); return [normPath(`img/${base}.${ext}`), await readData(f)]; }
  let bmp; try { bmp = await createImageBitmap(f); } catch { throw new Error(`${f.name} kunne ikke åbnes som billede`); }
  for (const [max, q] of [[1800, .82], [1400, .78], [1000, .72]]) {
    const k = Math.min(1, max / Math.max(bmp.width, bmp.height)), c = document.createElement("canvas");
    c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    const x = c.getContext("2d"); if (!/png|webp/.test(f.type)) { x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height); } x.drawImage(bmp, 0, 0, c.width, c.height);
    const b = await new Promise((r) => c.toBlob(r, "image/webp", q));
    if (b && b.size <= 580_000) return [normPath(`img/${base}.${b.type === "image/webp" ? "webp" : "png"}`), await readData(b)];   // ældre Safari giver PNG
    if (max === 1000) { const j = await new Promise((r) => c.toBlob(r, "image/jpeg", .75)); if (j && j.size <= 580_000) return [normPath(`img/${base}.jpg`), await readData(j)]; }
  }
  throw new Error(`${f.name} kunne ikke gøres lille nok`);
}

function drawEditor() {
  const p = ui.project, box = $("#wsEditor"); if (!box || !p) return;
  const f = ui.file, v = f ? p.files[f] : "";
  $("#wsFileName").textContent = f || "Ingen fil";
  const isMedia = typeof v === "string" && v.startsWith("data:");
  $("#wsFileInfo").innerHTML = f ? `${isMedia ? "billede" : `${String(v).split("\n").length} linjer`} <button class="linkish" id="wsDelFile" type="button">Slet</button>` : "";
  $("#wsDelFile")?.addEventListener("click", () => { if (!confirm(`Slet ${f}?`)) return; addCheckpoint(p, `Slet ${f}`); delete p.files[f]; ui.file = Object.keys(p.files)[0] || null; touch(p); drawFiles(); drawEditor(); drawPages(); refreshPreview(true); });
  if (isMedia) { ui.editor = null; box.innerHTML = `<div class="web-media">${/^data:image/.test(v) ? `<img src="${esc(v)}" alt="${esc(f)}">` : "Binær fil"}</div>`; return; }
  if (!ui.editor || !box.contains(ui.editor.el)) {
    ui.editor = mountEditor(box, { value: v ?? "", lang: langOf(f || ""), onChange: (val) => { if (!ui.file || ui.busy) return; ui.project.files[ui.file] = val; save("projects"); schedulePreview(); },
      onSave: () => { touch(ui.project); refreshPreview(true); toast("Gemt"); } });
  } else { ui.editor.setLang(langOf(f || "")); ui.editor.setValue(v ?? "", { keepScroll: false }); }
}

// ---------------- Forhåndsvisning ----------------
function drawPages() {
  const p = ui.project, sel = $("#wsPage"); if (!sel || !p) return;
  const pages = Object.keys(p.files).filter((k) => /\.html?$/i.test(k)).sort();
  if (!pages.includes(ui.page)) ui.page = pages.includes("index.html") ? "index.html" : pages[0] || "index.html";
  const site = p.live ? p.live.replace(/^https?:\/\//, "").replace(/\/$/, "") : slug(p.name);
  if (ui.hist[ui.hi] !== ui.page) { ui.hist = [...ui.hist.slice(0, ui.hi + 1), ui.page].slice(-50); ui.hi = ui.hist.length - 1; }
  if ($("#wsPrev")) { $("#wsPrev").disabled = ui.hi <= 0; $("#wsNext").disabled = ui.hi >= ui.hist.length - 1; }
  sel.innerHTML = pages.map((k) => `<option value="${esc(k)}"${k === ui.page ? " selected" : ""}>${esc(site)}/${esc(k === "index.html" ? "" : k)}</option>`).join("") || `<option>(ingen side)</option>`;
}
function goPage(t) { ui.page = t; ui.scroll = 0; ui.sel = null; drawPanel(); drawPages(); refreshPreview(true); }
function step(d) {
  const i = ui.hi + d; if (!ui.hist[i] || ui.project.files[ui.hist[i]] == null) return;
  ui.hi = i; goPage(ui.hist[i]);
}
const tell = (m) => $("#wsFrame")?.contentWindow?.postMessage(m, "*");
function schedulePreview() { clearTimeout(previewTimer); previewTimer = setTimeout(() => refreshPreview(), 700); }
async function refreshPreview(force) {
  const p = ui.project, f = $("#wsFrame"); if (!p || !f) return;
  if (!force && !wide() && ui.tab !== "view") { ui.dirty = true; return; }
  ui.dirty = false;
  ui.logs = []; drawLogs();
  let tr = null;
  try { tr = await transformer(p.files); } catch (e) { ui.logs.push({ level: "error", text: e.message }); drawLogs(); }
  try {
    const { html, warnings } = buildDoc(p.files, ui.page, { transform: tr, store: ui.stores[p.id] || {}, inspect: true, scroll: ui.scroll });
    warnings.forEach((w) => ui.logs.push({ level: "warn", text: w }));
    f.srcdoc = html;
  } catch (e) { ui.logs.push({ level: "error", text: e.message }); }
  drawLogs(); sizeStage();
}
function sizeStage() {
  const st = $("#wsStage"), f = $("#wsFrame"); if (!st || !f) return;
  const w = DEVICES[ui.device];
  if (!w) { f.style.width = "100%"; f.style.height = "100%"; f.style.transform = ""; st.classList.remove("dev"); return; }
  st.classList.add("dev");
  const avail = st.clientWidth - 24, h = ui.device === "mobil" ? 844 : 1100;
  const scale = Math.min(1, avail / w, (st.clientHeight - 24) / h);
  f.style.width = w + "px"; f.style.height = h + "px"; f.style.transform = `scale(${scale})`;
}
function onFrameMsg(e) {
  const f = $("#wsFrame"); const p = ui.project;
  if (!f || e.source !== f.contentWindow || !e.data?.jarvisWeb || !p) return;
  const d = e.data;
  if (d.kind === "log") { ui.logs.push({ level: d.level, text: String(d.text).slice(0, 2000) }); if (ui.logs.length > 300) ui.logs.shift(); drawLogs(); }
  else if (d.kind === "store") ui.stores[p.id] = d.data;
  else if (d.kind === "scroll") ui.scroll = Number(d.y) || 0;
  else if (d.kind === "ready") { if (ui.inspect) { tell({ jarvisCmd: "inspect", on: true }); if (ui.sel != null) setTimeout(() => ui.inspect && ui.sel != null && tell({ jarvisCmd: "select", off: ui.sel }), 500); } }
  else if (d.kind === "pick") { if (ui.inspect && Number.isInteger(d.off)) { const same = ui.sel === d.off; ui.sel = d.off; ui.css = d.css || {}; if (!same || !$("#wsPanel")?.childElementCount) drawPanel(); } }
  else if (d.kind === "nav") { const t = navTarget(p.files, ui.page, d.href); if (t) goPage(t); else toast(`Siden “${d.href}” findes ikke i projektet`); }
  else if (d.kind === "external") toast("Eksterne links åbnes ikke i forhåndsvisningen");
}
function drawLogs() {
  const el = $("#wsLogs"); if (!el) return;
  const errs = ui.logs.filter((l) => l.level === "error").length;
  el.innerHTML = ui.logs.length ? ui.logs.map((l) => `<div class="lg lg-${esc(l.level)}">${esc(l.text)}</div>`).join("") : `<div class="muted">Ingen beskeder</div>`;
  $("#wsLogCount").textContent = ui.logs.length ? `(${ui.logs.length}${errs ? `, ${errs} fejl` : ""})` : "";
  $("#wsFix").hidden = !errs || ui.busy;
  const b = $("#wsErrBadge"); if (b) { b.hidden = !errs; b.textContent = errs; }
  if (errs) $("#wsConsole").open = true;
}

// ---------------- Peg og ret ----------------
function setInspect(on) {
  if (on && ui.busy) return toast("Vent, til Jarvis er færdig");
  ui.inspect = on; ui.sel = null;
  $("#wsPick")?.setAttribute("aria-pressed", String(on));
  tell({ jarvisCmd: "inspect", on }); drawPanel();
}
/** Udfører en ændring i den viste sides kode. Flere hurtige rettelser deler én version, så "Versioner" ikke løber fuld. */
function editPage(fn, { label = "Rettet på siden", keep = true } = {}) {
  const p = ui.project; if (!p || ui.busy || p.files[ui.page] == null) return false;
  const before = p.files[ui.page], r = fn(before), html = typeof r === "string" ? r : r.html;
  if (html === before) return false;
  const last = p.checkpoints.at(-1);
  if (!last || last.label !== label || last.page !== ui.page || Date.now() - last.ts > 45_000) { addCheckpoint(p, label); p.checkpoints.at(-1).page = ui.page; } else last.ts = Date.now();
  p.files[ui.page] = html; ensureFx(p.files);
  if (typeof r !== "string") ui.sel = r.off; else if (!keep) ui.sel = null;
  touch(p); drawFiles(); if (ui.file === ui.page) drawEditor(); refreshPreview(true);
  return true;
}
const hex = (c) => { const m = String(c || "").match(/\d+(\.\d+)?/g); return m && m.length >= 3 && +(m[3] ?? 1) > 0 ? "#" + m.slice(0, 3).map((x) => Math.round(+x).toString(16).padStart(2, "0")).join("") : "#ffffff"; };
const NAMES = { h1: "Hovedoverskrift", h2: "Overskrift", h3: "Overskrift", p: "Tekst", a: "Link", button: "Knap", img: "Billede", section: "Sektion", header: "Top", footer: "Bund", nav: "Menu", li: "Punkt", ul: "Liste", form: "Formular", body: "Hele siden", input: "Felt", main: "Indhold", article: "Kort", div: "Boks", span: "Tekst", canvas: "Tegneflade" };
function drawPanel() {
  const el = $("#wsPanel"), p = ui.project; if (!el || !p) return;
  el.hidden = !ui.inspect; if (!ui.inspect) { el.innerHTML = ""; return; }
  const e = ui.sel == null ? null : elementAt(p.files[ui.page] || "", ui.sel);
  if (!e) { el.innerHTML = ui.sel == null ? `<p class="muted">Tryk på det på siden, du vil ændre.</p>` : `<p class="muted">Det kan kun rettes i koden eller ved at bede Jarvis om det.</p>`; return; }
  const fx = cleanFx(e.attrs["data-fx"]), body = e.name === "body";
  const b = (a, icon, label, cls = "") => `<button class="iconbtn ${cls}" data-pa="${a}" type="button" aria-label="${label}" title="${label}">${ic(icon, 16)}</button>`;
  el.innerHTML = `<div class="wp-head"><b>${NAMES[e.name] || esc(e.name)}</b><span class="grow"></span>${body ? "" : b("up", "back", "Flyt frem", "up") + b("down", "back", "Flyt tilbage", "dn") + b("dup", "copy", "Lav en kopi") + b("del", "trash", "Slet")}${b("parent", "layers", "Vælg det udenom")}${b("close", "close", "Luk")}</div>
    ${e.simple && !["textarea", "select", "canvas"].includes(e.name) && (e.text || /^(h\d|p|a|button|span|b|strong|li|label|small)$/.test(e.name)) ? `<textarea id="wpText" rows="${e.text.length > 60 ? 3 : 1}" aria-label="Tekst">${esc(e.text)}</textarea>` : ""}
    ${e.name === "a" ? `<label class="wp-row"><span>Link til</span><input id="wpHref" value="${esc(e.attrs.href || "")}" placeholder="om.html, https://… eller tel:…"></label>` : ""}
    ${e.name === "img" ? `<div class="wp-row"><label class="btn sm">${ic("image", 14)} Skift billede<input id="wpImg" type="file" accept="image/*" hidden></label><input id="wpAlt" value="${esc(e.attrs.alt || "")}" placeholder="Hvad viser billedet?" aria-label="Beskrivelse af billedet"></div>` : ""}
    <div class="wp-row wp-style"><label>Tekst<input type="color" data-css="color" value="${hex(ui.css?.color)}"></label><label>Baggrund<input type="color" data-css="background-color" value="${hex(ui.css?.background)}"></label>
      <span class="grow"></span><button class="wt" data-size="-1" type="button" aria-label="Mindre tekst">A−</button><button class="wt" data-size="1" type="button" aria-label="Større tekst">A+</button></div>
    ${body ? "" : `<details class="wp-fx"${fx.length ? " open" : ""}><summary>${ic("spark", 14)} Animation${fx.length ? ` <small class="muted">${fx.map((x) => esc(EFFECTS.find((f) => f.id === x)?.label)).join(", ")}</small>` : ""}</summary>${Object.entries(FX_GROUPS).map(([g, n]) => `<small class="muted">${n}</small><div class="wp-chips" role="group" aria-label="${n}">${EFFECTS.filter((f) => f.group === g).map((f) => `<button class="chip" data-fxid="${f.id}" type="button" aria-pressed="${fx.includes(f.id)}">${f.label}</button>`).join("")}</div>`).join("")}</details>`}
    <form class="wp-ask" id="wpAsk"><input id="wpIn" placeholder="Bed Jarvis ændre netop det her…" aria-label="Bed Jarvis ændre elementet"><button class="btn sm" type="submit" aria-label="Send">${ic("send", 14)}</button></form>`;
  const off = e.start;
  el.onclick = (ev) => {
    const a = ev.target.closest("[data-pa]")?.dataset.pa, f = ev.target.closest("[data-fxid]")?.dataset.fxid, z = ev.target.closest("[data-size]")?.dataset.size;
    if (f) { editPage((h) => setFx(h, off, f)); drawPanel(); }
    if (z) { const px = Math.max(10, Math.min(200, Math.round((parseFloat(ui.css?.size) || 16) * (z > 0 ? 1.12 : 1 / 1.12)))); ui.css = { ...ui.css, size: px + "px" }; editPage((h) => setStyle(h, off, "font-size", px + "px")); }
    if (a === "close") setInspect(false);
    if (a === "parent") { const u = parentOf(p.files[ui.page], off); if (u != null) { ui.sel = null; tell({ jarvisCmd: "select", off: u }); } }
    if (a === "up" || a === "down") { editPage((h) => moveEl(h, off, a === "up" ? -1 : 1)); drawPanel(); }
    if (a === "dup") { editPage((h) => duplicateEl(h, off)); drawPanel(); }
    if (a === "del") { if (editPage((h) => removeEl(h, off), { keep: false })) toast("Slettet. Du kan gå tilbage under ⋯ → Versioner"); drawPanel(); }
  };
  el.onchange = async (ev) => {
    const t = ev.target;
    if (t.dataset.css) { editPage((h) => setStyle(h, off, t.dataset.css, t.value)); ui.css = { ...ui.css }; }
    if (t.id === "wpText") editPage((h) => setText(h, off, t.value.trim()));
    if (t.id === "wpHref") editPage((h) => setAttr(h, off, "href", /^\s*(javascript|data|vbscript):/i.test(t.value) ? "#" : t.value.trim()));
    if (t.id === "wpAlt") editPage((h) => setAttr(h, off, "alt", t.value.trim()));
    if (t.id === "wpImg" && t.files[0]) {
      try { const [path, data] = await readImage(t.files[0]); if (ui.project !== p) return; p.files[path] = data; editPage((h) => setAttr(setAttr(h, off, "srcset", null), off, "src", "../".repeat(ui.page.split("/").length - 1) + path)); toast("Billedet er skiftet"); drawPanel(); }
      catch (err) { toast(err.message, 6000); }
    }
  };
  $("#wpAsk", el).onsubmit = (ev) => {
    ev.preventDefault(); const t = $("#wpIn", el).value.trim(); if (!t || ui.busy) return;
    const src = p.files[ui.page].slice(e.start, e.end), what = NAMES[e.name] || e.name;
    setInspect(false);
    runAgent(`Ret KUN dette element på ${ui.page} (og dets CSS, hvis det er nødvendigt):\n${src.length > 900 ? src.slice(0, 900) + "\n…" : src}\n\nØnske: ${t}`, { label: `${what}${e.text ? ` “${e.text.slice(0, 40)}”` : ""}: ${t}` });
  };
}

// ---------------- Animér hele siden ----------------
function openLive() {
  const p = ui.project; if (ui.busy) return toast("Vent, til Jarvis er færdig");
  const w = sheet(`<h3>Animér siden</h3><p class="muted">Jarvis sætter bevægelse på overskrifter, kort, tal og knapper. Det tager et øjeblik og kan fortrydes.</p>
    <button class="web-mi" data-l="elegant" type="button">${ic("spark", 18)}<span class="grow"><b>Rolig</b><br><small class="muted">Glider blødt ind, tal tæller op</small></span></button>
    <button class="web-mi" data-l="vild" type="button">${ic("bolt", 18)}<span class="grow"><b>Vild</b><br><small class="muted">3D-kort, partikler og ord for ord</small></span></button>
    <button class="web-mi" data-l="pick" type="button">${ic("edit", 18)}<span class="grow"><b>Vælg selv</b><br><small class="muted">Peg på det, der skal bevæge sig</small></span></button>
    <button class="web-mi" data-l="off" type="button">${ic("close", 18)}<span class="grow"><b>Fjern alle animationer</b></span></button>
    <button class="btn ghost" data-close type="button">Luk</button>`);
  w.addEventListener("click", (e) => {
    const a = e.target.closest("[data-l]")?.dataset.l; if (!a) return;
    w.remove();
    if (!wide()) setTab("view");
    if (a === "pick") return setInspect(true);
    const before = { ...p.files }; let n = 0;
    addCheckpoint(p, a === "off" ? "Fjern animationer" : "Animér siden");
    for (const k of Object.keys(p.files).filter((x) => /\.html?$/i.test(x))) {
      const clean = p.files[k].replace(/\sdata-fx(?:-progress)?(?:="[^"]*")?(?=[\s>])/g, "");
      if (a === "off") p.files[k] = clean; else { const r = animatePage(clean, a); if (r.count) p.files[k] = r.html; n += r.count; }
    }
    if (a === "off") { delete p.files["fx.css"]; delete p.files["fx.js"]; for (const k of Object.keys(p.files).filter((x) => /\.html?$/i.test(x))) p.files[k] = p.files[k].replace(/\s*<link[^>]*fx\.css[^>]*>/g, "").replace(/\s*<script[^>]*fx\.js[^>]*><\/script>/g, ""); }
    ensureFx(p.files);
    if (!changesBetween(before, p.files).length) p.checkpoints.pop();
    ui.scroll = 0; touch(p); drawFiles(); drawEditor(); refreshPreview(true);
    toast(a === "off" ? "Animationerne er fjernet" : n ? `${n} animationer sat på` : "Fandt ikke noget at animere – brug Vælg selv, eller bed Jarvis om det i chatten");
  });
}

// ---------------- Kvalitetstjek ----------------
async function openCheck() {
  const p = ui.project; if (ui.busy) return toast("Vent, til Jarvis er færdig");
  const w = sheet(`<h3>Tjek siden</h3><div id="wsAudit"><p class="wm-status"><span class="spin"></span>Åbner siden som en telefon og leder efter fejl…</p></div><button class="btn ghost" data-close type="button">Luk</button>`);
  const box = w.querySelector("#wsAudit");
  const draw = async () => {
    const page = ui.page, errs = await selfTest(p.files, page, { width: 390 });
    if (!w.isConnected || ui.project !== p) return;
    const real = errs.filter((x) => !/^Advarsel: /.test(x)), r = auditSite(p.files, { page, rt: errs.m });
    const score = Math.max(0, r.score - Math.min(40, real.length * 20)), auto = r.issues.filter((x) => x.auto).length, rest = r.issues.filter((x) => !x.auto);
    const many = Object.keys(p.files).filter((k) => /\.html?$/i.test(k)).length > 1;
    box.innerHTML = `<div class="wa-score" style="--p:${score / 100};--c:${score >= 85 ? "#3ccf91" : score >= 60 ? "#f5c46b" : "#f06b7e"}"><svg viewBox="0 0 80 80" aria-hidden="true"><circle cx="40" cy="40" r="34"/><circle class="v" cx="40" cy="40" r="34" pathLength="1"/></svg><b>${score}</b><span>${score >= 85 ? "Klar til at blive udgivet" : score >= 60 ? "Næsten klar" : "Bør rettes før udgivelse"}</span></div>
      <ul class="wa-list">${real.map((x) => `<li><small>Fejl i koden</small>${esc(x)}</li>`).join("")}${r.issues.map((x) => `<li><small>${esc(x.area)}${many ? " · " + esc(x.page) : ""}</small>${esc(x.text)}</li>`).join("") || (real.length ? "" : `<li>Ingen fejl fundet</li>`)}</ul>
      ${auto ? `<button class="btn" id="waAuto" type="button">Ret ${auto === 1 ? "den ene" : `de ${auto}`}, der ikke kræver AI</button>` : ""}
      ${rest.length || real.length ? `<button class="btn ${auto ? "sub" : ""}" id="waAi" type="button">${ic("spark", 14)} Bed Jarvis rette resten</button>` : ""}`;
    $("#waAuto", box)?.addEventListener("click", () => { addCheckpoint(p, "Kvalitetstjek"); autoFix(p.files, { name: p.name }); touch(p); drawFiles(); drawEditor(); refreshPreview(true); draw(); });
    $("#waAi", box)?.addEventListener("click", () => { w.remove(); runAgent(`Ret disse mangler uden at ændre design eller fjerne indhold. Opfind ikke kontaktoplysninger, priser eller udtalelser:\n${[...real, ...rest.map((x) => `${x.page}: ${x.text}`)].slice(0, 12).join("\n")}`, { label: "Ret det, tjekket fandt" }); });
  };
  draw();
}

// ---------------- Menu: ZIP, checkpoints, nyt, slet ----------------
function sheet(html) {
  const wrap = document.createElement("div");
  wrap.className = "web-sheet";
  wrap.innerHTML = `<div class="web-sheet-card" role="dialog" aria-modal="true">${html}</div>`;
  wrap.addEventListener("click", (e) => { if (e.target === wrap || e.target.closest("[data-close]")) wrap.remove(); });
  document.body.appendChild(wrap);
  return wrap;
}
function openMenu() {
  const p = ui.project;
  const w = sheet(`<h3>${esc(p.name)}</h3>
    <button class="web-mi" data-a="zip" type="button">${ic("down", 16)} Hent som ZIP</button>
    <button class="web-mi" data-a="cps" type="button">${ic("clock", 16)} Versioner (${p.checkpoints?.length || 0})</button>
    <button class="web-mi" data-a="dup" type="button">${ic("copy", 16)} Lav en kopi</button>
    ${p.repo ? `<a class="web-mi" href="https://github.com/${esc(p.repo)}" target="_blank" rel="noopener">${ic("code", 16)} Åbn på GitHub</a>` : ""}
    <button class="web-mi danger" data-a="del" type="button">${ic("trash", 16)} Slet projektet</button>
    <button class="btn ghost" data-close type="button">Luk</button>`);
  w.onclick = async (e) => {
    if (e.target === w || e.target.closest("[data-close]")) return w.remove();
    const a = e.target.closest("[data-a]")?.dataset.a; if (!a) return;
    if (a === "zip") { w.remove(); zip(p); }
    if (a === "dup") { const c = { ...newProject(p.name + " (kopi)", "tom"), files: { ...p.files } }; projects().unshift(c); touch(c); w.remove(); openProject(c); }
    if (a === "del") { if (!confirm(`Slet "${p.name}" fra Jarvis? (GitHub-repoet slettes ikke)`)) return; state.projects = projects().filter((x) => x.id !== p.id); save("projects"); w.remove(); drawHome(); }
    if (a === "cps") {
      w.querySelector(".web-sheet-card").innerHTML = `<h3>Versioner</h3><p class="muted">Gå tilbage til, hvordan projektet så ud før en ændring.</p>
        ${(p.checkpoints || []).map((c, i) => ({ c, i })).reverse().map(({ c, i }) => `<button class="web-mi" data-cp="${i}" type="button"><span class="grow">${esc(c.label)}</span><small class="muted">${new Date(c.ts).toLocaleString("da-DK", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</small></button>`).join("") || `<p class="muted">Ingen versioner endnu</p>`}
        <button class="btn ghost" data-close type="button">Luk</button>`;
      w.querySelector(".web-sheet-card").onclick = (ev) => {
        const b = ev.target.closest("[data-cp]"); if (!b) return;
        restoreCheckpoint(p, +b.dataset.cp); touch(p); w.remove(); toast("Gendannet"); drawProject();
      };
    }
  };
}

async function zip(p) {
  try {
    const { default: JSZip } = await import("https://esm.sh/jszip@3.10.1");
    const z = new JSZip();
    for (const [k, v] of Object.entries(p.files)) {
      if (typeof v === "string" && v.startsWith("data:") && v.includes(";base64,")) z.file(k, v.split(";base64,")[1], { base64: true });
      else z.file(k, v);
    }
    const blob = await z.generateAsync({ type: "blob" });
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = slug(p.name) + ".zip"; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  } catch (e) { toast("Kunne ikke lave ZIP: " + e.message); }
}

// ---------------- Udgivelse ----------------
async function openPublish() {
  const p = ui.project;
  const w = sheet(`<h3>Udgiv “${esc(p.name)}”</h3><div id="wsPubBody"><div class="muted">Tjekker GitHub…</div></div><button class="btn ghost" data-close type="button">Luk</button>`);
  const body = w.querySelector("#wsPubBody");
  if (!isConnected() || !owner()) {
    body.innerHTML = `<p>${!isConnected() ? "Log ind på din Jarvis-server for at udgive." : "Kun ejeren kan udgive."}</p><p class="muted">Du kan altid hente projektet som ZIP fra menuen (⋯).</p>`;
    return;
  }
  const setupBox = document.createElement("div"); setupBox.className = "web-setup";
  body.innerHTML = ""; body.appendChild(setupBox);
  await drawSetup(setupBox, (st) => {
    const target = deployTarget(p.files, { vercel: !!st.vercel?.ok });
    const changes = p.repo ? changesBetween(p.published || {}, p.files) : [];
    const box = document.createElement("div");
    box.className = "web-pubbox";
    box.innerHTML = target === "needs-vercel"
      ? `<div class="warnbox">Projektet har serverfunktioner (/api) eller et build-trin og kræver Vercel. Tilføj et Vercel-token ovenfor.</div>`
      : p.repo
        ? `<p>Repo: <a href="https://github.com/${esc(p.repo)}" target="_blank" rel="noopener">${esc(p.repo)}</a>${p.live ? ` · <a href="${esc(p.live)}" target="_blank" rel="noopener">${esc(p.live.replace(/^https?:\/\//, ""))}</a>` : ""}</p>
           <p class="muted">${changes.length ? `${changes.length} ${changes.length === 1 ? "fil er" : "filer er"} ændret siden sidste udgivelse.` : "Ingen ændringer siden sidste udgivelse."}</p>
           <input id="wsMsg" placeholder="Hvad er ændret? (valgfrit)" style="width:100%">
           <button class="btn" id="wsDoPush" type="button"${changes.length ? "" : " disabled"}>${ic("globe", 15)} Udgiv ændringer</button>`
        : `<label>Navn på repo og adresse<input id="wsRepo" value="${esc(slug(p.name))}" style="width:100%"></label>
           <p class="muted" id="wsAddr"></p>
           <button class="btn" id="wsDoCreate" type="button">${ic("globe", 15)} Opret repo og udgiv</button>
           <p class="muted">Jarvis opretter et ${target === "vercel" ? "privat repo og udgiver på Vercel" : "offentligt repo og udgiver gratis på GitHub Pages"}. Ændringer, du laver senere, udgives med ét tryk.</p>`;
    body.appendChild(box);
    const addr = () => { const s = slug($("#wsRepo")?.value || ""); const el = $("#wsAddr"); if (el) el.textContent = target === "vercel" ? `Adresse: https://${s}.vercel.app` : `Adresse: https://${(st.github.login || "dig").toLowerCase()}.github.io/${s}/`; };
    $("#wsRepo")?.addEventListener("input", addr); addr();
    $("#wsDoCreate")?.addEventListener("click", async (e) => {
      const b = e.target; b.disabled = true; b.textContent = "Opretter repo og udgiver… (op til et minut)";
      try {
        const r = await apps.create($("#wsRepo").value.trim() || p.name, p.name, p.files);
        p.repo = r.repo; p.live = r.live || ""; p.published = { ...p.files }; touch(p);
        box.innerHTML = resultHTML(r);
        pollDeploy(p, box);
        drawProjectTop();
      } catch (err) { b.disabled = false; b.textContent = "Prøv igen"; toast(err.message, 8000); }
    });
    $("#wsDoPush")?.addEventListener("click", async (e) => {
      const b = e.target; b.disabled = true; b.textContent = "Udgiver…";
      const ch = changesBetween(p.published || {}, p.files);
      const files = Object.fromEntries(ch.filter((c) => c.kind !== "slettet").map((c) => [c.path, p.files[c.path]]));
      const del = ch.filter((c) => c.kind === "slettet").map((c) => c.path);
      try {
        const r = await apps.push(p.repo, files, del, $("#wsMsg").value.trim() || `Opdateret fra Webstudiet (${ch.length} filer)`);
        p.published = { ...p.files }; touch(p);
        box.innerHTML = r.unchanged ? `<p>Der var ingen ændringer at udgive.</p>` : `<p>✓ Udgivet: <a href="${esc(r.commit.url)}" target="_blank" rel="noopener">se ændringen på GitHub</a>.</p>`;
        if (!r.unchanged) pollDeploy(p, box);
      } catch (err) { b.disabled = false; b.textContent = "Prøv igen"; toast(err.message, 8000); }
    });
  });
}
function resultHTML(r) {
  return `<p>✓ Repoet <a href="${esc(r.url)}" target="_blank" rel="noopener">${esc(r.repo)}</a> er oprettet med ${r.files?.length || 0} filer.</p>
    ${r.live ? `<p>Adresse: <a href="${esc(r.live)}" target="_blank" rel="noopener">${esc(r.live)}</a></p>` : ""}${r.note ? `<p class="muted">${esc(r.note)}</p>` : ""}`;
}
async function pollDeploy(p, box) {
  const line = document.createElement("p"); line.className = "web-deploy"; box.appendChild(line);
  for (let i = 0; i < 24; i++) {
    let st = null;
    try { st = (await apps.status(p.repo)).deploy; } catch { /* prøv igen */ }
    const s = String(st?.state || "").toLowerCase();
    if (st?.url && (s === "built" || s === "ready")) { p.live = st.url; touch(p); line.innerHTML = `● Live på <a href="${esc(st.url)}" target="_blank" rel="noopener">${esc(st.url)}</a>`; drawProjectTop(); return; }
    if (s === "errored" || s === "error") { line.innerHTML = `⚠️ Udgivelsen fejlede (${esc(st.state)}). Åbn repoet på GitHub for detaljer.`; return; }
    line.innerHTML = `<span class="spin" aria-hidden="true"></span> Bygger siden… (${esc(st?.state || "venter")})`;
    await new Promise((r) => setTimeout(r, 8000));
    if (!document.body.contains(line)) return;
  }
  line.textContent = "Det tager længere end normalt – siden kommer normalt op inden for et par minutter.";
}
function drawProjectTop() {
  const top = host?.querySelector(".web-top"); const p = ui.project; if (!top || !p) return;
  let a = top.querySelector(".web-live");
  if (p.live && !a) { a = document.createElement("a"); a.className = "web-live"; a.target = "_blank"; a.rel = "noopener"; top.querySelector("#wsName").after(a); }
  if (a) { a.href = p.live; a.textContent = "● Live"; }
}
