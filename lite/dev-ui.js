// Udviklingsvinduet: Jarvis ændrer sin egen kode – som når du beder Claude om det.
// Chat med Jarvis til venstre, live preview af ændringen til højre (på telefonen som faner).
// Træk og slip: filer og GitHub-links ind i chatten, peg på elementer i preview'et, eller træk et element til en ny plads.
// Hver session er en gren + pull request i GitHub. Intet går live, før testene er grønne og du trykker Udgiv.
import { $, esc, toast } from "./core.js";
import { md } from "./md.js";
import { cachedUser, github, isConnected, selfdev } from "./account.js";
import {
  canMerge, checksLabel, chipLabel, DEFAULT_REPO, describeElement, describeMove, elapsed, fileKind, githubLinks, guessPage,
  MAX_ATTACH, parsePatch, previewUrl, selectorFrom,
} from "./dev-core.js";

const LS_BRANCH = "jarvis_dev_branch";
const ls = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { try { v ? localStorage.setItem(k, v) : localStorage.removeItem(k); } catch {} } };

const S = {
  branch: ls.get(LS_BRANCH), session: null, sessions: [], repo: DEFAULT_REPO, draft: [], att: [], pane: "chat",
  busy: false, busySince: 0, pending: null, error: "", size: "mobil", mode: null, prefill: "", autoStart: false,
  previewRef: null, previewPage: "home", pollT: null, tickT: null, gh: null, ghWaiting: false,
};
let host = null, nav = null;

const SIZES = { mobil: [390, 844], ipad: [820, 1180], fuld: [0, 0] };
const EXAMPLES = [
  "Tilføj en knap i toppen, der skifter mellem lyst og mørkt tema",
  "Byg https://github.com/ejer/projekt ind i Jarvis, så jeg kan …",
  "Lav en ny side der viser dagens opgaver og vejret som kort",
  "Ret fejlen, når jeg trykker Gem på en faktura uden linjer",
];
const NEEDS_GITHUB = /GitHub er ikke forbundet|GitHub-nøgle|rettigheder|skriveadgang|afviste nøglen|ikke adgang til|afinstalleret/;

/** Kortet der forbinder GitHub med ét tryk (Jarvis opretter sin egen GitHub-app). */
function ghCard() {
  const g = S.gh;
  if (g?.connected && g.repos?.includes(S.repo)) return "";
  if (g?.installed && g.connected) {
    return `<div class="card dev-gh"><b>Giv Jarvis adgang til ${esc(S.repo)}</b>
      <p class="muted">GitHub-appen er forbundet, men har ikke adgang til Jarvis' eget repo.</p>
      <a class="btn" href="${esc(g.manage_url)}" target="_blank" rel="noopener">Vælg repo på GitHub</a></div>`;
  }
  return `<div class="card dev-gh"><b>Forbind GitHub</b>
    <p class="muted">Jarvis skal kunne gemme ændringer i sin egen kode. Tryk herunder, og godkend to gange på GitHub:
    <b>Create GitHub App</b> og derefter <b>Install</b> (vælg repoet <b>${esc(S.repo)}</b>). Kom så tilbage hertil.</p>
    ${S.ghWaiting ? `<p class="muted"><span class="dev-spin" style="display:inline-block;vertical-align:middle;width:14px;height:14px"></span> Venter på GitHub …</p>` : ""}
    <div class="row" style="gap:6px;flex-wrap:wrap"><button class="btn" type="button" data-gh="connect">${g?.app ? "Fortsæt på GitHub" : "Forbind GitHub"}</button>
    ${S.ghWaiting ? `<button class="btn ghost sm" type="button" data-gh="check">Jeg er færdig</button>` : ""}</div>
    <p class="muted" style="font-size:12px">Jarvis får kun adgang til kode, pull requests og testresultater – ikke til workflows eller andre indstillinger. Intet går live, før du trykker Udgiv.</p></div>`;
}
function wireGh(root) {
  root?.querySelectorAll("[data-gh]").forEach((b) => (b.onclick = () => (b.dataset.gh === "check" ? checkGh(true) : connectGh(b))));
}
async function connectGh(btn) {
  btn.disabled = true;
  try {
    const { startGithubConnect } = await import("./github-connect.js");
    await startGithubConnect(S.gh);
    S.ghWaiting = true; paintMsgs(); paintChanges();
  } catch (e) { toast(e.message || "Kunne ikke starte forbindelsen", 6000); }
  finally { if (btn.isConnected) btn.disabled = false; }
}
async function checkGh(loud = false) {
  try { S.gh = await github.status(); } catch { return; }
  const ok = S.gh.connected && S.gh.repos?.includes(S.repo);
  if (ok && (S.ghWaiting || loud)) { toast("GitHub er forbundet – Jarvis kan nu ændre sig selv"); S.error = ""; }
  else if (loud) toast(S.gh.installed ? "Appen er installeret, men mangler adgang til " + S.repo : "GitHub er ikke forbundet endnu");
  if (ok) S.ghWaiting = false;
  if (mounted()) { paintMsgs(); paintChanges(); if (ok) { loadSessions(); showAuto(); } }
}

/** Kortet "Selvkørende udvikling" øverst (først når GitHub er forbundet). */
function showAuto() {
  import("./dev-auto.js").then((M) => M.mountAuto($("#dvAuto"), {
    openBranch: (b) => { S.pane = "changes"; paintTabs(); openSession(b); } })).catch(() => {});
}
if (typeof document !== "undefined") document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && S.ghWaiting && mounted()) checkGh(); });

/** Fra chatten: åbn udviklingsvinduet med en opgave (og start en ny session med det samme). */
export function prefillDev(text, { autoStart = true } = {}) { S.prefill = String(text || ""); S.autoStart = autoStart; }

export function renderDev(mount, { go }) {
  host = mount; nav = go;
  clearTimeout(S.pollT);
  if (!isConnected()) {
    mount.innerHTML = `<h2>Udvikling</h2><div class="card"><p>Selvudvikling kører på din Jarvis-server. Log ind først.</p><button class="btn sm" id="dvLogin" type="button">Log ind</button></div>`;
    $("#dvLogin").onclick = () => go("account");
    return;
  }
  if (cachedUser()?.role !== "super_admin") {
    mount.innerHTML = `<h2>Udvikling</h2><div class="card">Kun ejeren kan lade Jarvis ændre sin egen kode.</div>`;
    return;
  }
  mount.innerHTML = `
  <div class="dev" id="dvRoot" data-pane="${S.pane}">
    <header class="dev-head">
      <div class="dev-title"><h2>Udvikling</h2><span class="muted" id="dvSub">Jarvis ændrer sig selv</span></div>
      <div class="dev-sess"><select id="dvSess" aria-label="Session"></select><button class="btn sub sm" id="dvNew" type="button">Ny</button></div>
    </header>
    <div id="dvAuto"></div>
    <nav class="dev-tabs" role="tablist">
      <button data-p="chat" type="button">Chat</button><button data-p="preview" type="button">Preview</button><button data-p="changes" type="button">Ændringer <span id="dvBadge"></span></button>
    </nav>
    <div class="dev-grid">
      <section class="dev-chat" aria-label="Chat med Jarvis">
        <div class="dev-msgs" id="dvMsgs"></div>
        <div class="dev-att" id="dvAtt"></div>
        <form class="dev-comp" id="dvForm">
          <button class="btn ghost sm dev-plus" id="dvAttach" type="button" aria-label="Vedhæft filer" title="Vedhæft filer">+</button>
          <input type="file" id="dvFile" multiple hidden accept="image/*,.js,.mjs,.jsx,.ts,.tsx,.css,.html,.json,.md,.txt,.py,.svg,.csv,.yml,.yaml,.swift,.sql">
          <textarea id="dvIn" rows="2" placeholder="Hvad skal Jarvis ændre eller bygge ved sig selv? Indsæt gerne GitHub-links." aria-label="Besked"></textarea>
          <button class="btn" id="dvSend" type="submit">Send</button>
        </form>
        <div class="dev-drop" aria-hidden="true">Slip filer, links eller elementer her</div>
      </section>
      <section class="dev-prev" aria-label="Preview">
        <div class="dev-tool">
          <div class="seg" role="group" aria-label="Skærmstørrelse">${Object.keys(SIZES).map((k) => `<button type="button" data-size="${k}">${k[0].toUpperCase() + k.slice(1)}</button>`).join("")}</div>
          <button class="btn ghost sm" id="dvPick" type="button" title="Tryk på et element i preview'et for at vise Jarvis det">Peg</button>
          <button class="btn ghost sm" id="dvMove" type="button" title="Træk et element til en ny plads">Flyt</button>
          <button class="btn ghost sm" id="dvReload" type="button" title="Genindlæs preview">Genindlæs</button>
        </div>
        <div class="dev-stage" id="dvStage"><div class="dev-fit" id="dvFit"><div class="dev-device" id="dvDevice"></div></div></div>
        <div class="dev-pnote muted" id="dvPNote"></div>
      </section>
      <section class="dev-changes" id="dvChanges" aria-label="Ændringer og test"></section>
    </div>
  </div>`;
  wire();
  paintTabs(); paintSize(); paintAtt(); paintMsgs(); paintChanges();
  if (S.prefill) {
    $("#dvIn").value = S.prefill; S.prefill = "";
    if (S.autoStart && !S.busy) { S.autoStart = false; S.branch = null; S.session = null; S.draft = []; ls.set(LS_BRANCH, null); $("#dvForm").requestSubmit(); }
  }
  checkGh().then(() => { if (S.gh?.connected) loadSessions(); });
  if (S.branch) refresh(); else loadPreview();
  if (S.busy) tick();
}

const mounted = () => host && host.isConnected && $("#dvRoot");

// ------------------------------------------------------------------ hændelser
function wire() {
  host.querySelectorAll(".dev-tabs [data-p]").forEach((b) => (b.onclick = () => { S.pane = b.dataset.p; paintTabs(); }));
  host.querySelectorAll("[data-size]").forEach((b) => (b.onclick = () => { S.size = b.dataset.size; paintSize(); }));
  $("#dvSess").onchange = (e) => { const v = e.target.value; v ? openSession(v) : newSession(); };
  $("#dvNew").onclick = newSession;
  $("#dvAttach").onclick = () => $("#dvFile").click();
  $("#dvFile").onchange = async (e) => { for (const f of e.target.files) await addFile(f); e.target.value = ""; };
  $("#dvReload").onclick = () => loadPreview(true);
  $("#dvPick").onclick = () => setMode(S.mode === "pick" ? null : "pick");
  $("#dvMove").onclick = () => setMode(S.mode === "move" ? null : "move");
  const inp = $("#dvIn");
  inp.addEventListener("keydown", (e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); $("#dvForm").requestSubmit(); } });
  inp.addEventListener("paste", async (e) => {
    const imgs = [...(e.clipboardData?.files || [])].filter((f) => f.type.startsWith("image/"));
    if (imgs.length) { e.preventDefault(); for (const f of imgs) await addFile(f); }
  });
  $("#dvForm").onsubmit = (e) => {
    e.preventDefault();
    const text = inp.value.trim();
    if (!text && !S.att.length) return;
    if (S.busy) return toast("Jarvis arbejder stadig på det forrige");
    if (S.gh && !(S.gh.connected && S.gh.repos?.includes(S.repo))) { S.pane = "chat"; paintTabs(); return toast("Forbind GitHub først (knappen øverst)", 4000); }
    inp.value = "";
    send(text || "Se vedhæftningerne og lav ændringen");
  };
  wireDrop($("#dvRoot"));
  const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(() => fitDevice()) : null;
  ro?.observe($("#dvStage"));
}

function wireDrop(root) {
  let depth = 0;
  const ok = (e) => { const t = [...(e.dataTransfer?.types || [])]; return t.includes("Files") || t.includes("text/uri-list") || t.includes("application/x-jarvis-element") || t.includes("text/plain"); };
  root.addEventListener("dragenter", (e) => { if (!ok(e)) return; depth++; root.classList.add("dropping"); e.preventDefault(); });
  root.addEventListener("dragover", (e) => { if (ok(e)) e.preventDefault(); });
  root.addEventListener("dragleave", () => { if (--depth <= 0) { depth = 0; root.classList.remove("dropping"); } });
  root.addEventListener("drop", async (e) => {
    e.preventDefault(); depth = 0; root.classList.remove("dropping");
    const dt = e.dataTransfer;
    const el = dt.getData("application/x-jarvis-element");
    if (el) { try { addElement(JSON.parse(el)); } catch {} return; }
    if (dt.files?.length) { for (const f of dt.files) await addFile(f); return; }
    const text = dt.getData("text/uri-list") || dt.getData("text/plain");
    const links = githubLinks(text);
    const inp = $("#dvIn");
    if (inp) { inp.value = (inp.value ? inp.value.trimEnd() + "\n" : "") + (links.length ? links.join("\n") : text.trim()); inp.focus(); }
    if (links.length) toast("GitHub-link tilføjet – Jarvis læser projektet og tjekker licensen");
    S.pane = "chat"; paintTabs();
  });
}

// ------------------------------------------------------------------ vedhæftninger
function readAs(f, how) {
  return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(r.error); how === "text" ? r.readAsText(f) : r.readAsDataURL(f); });
}
async function addFile(f) {
  if (S.att.length >= MAX_ATTACH) return toast(`Højst ${MAX_ATTACH} vedhæftninger pr. besked`);
  const k = fileKind(f);
  if (!k.ok) return toast(k.why, 4000);
  try {
    if (k.as === "image") S.att.push({ kind: "file", name: f.name, data_url: await readAs(f, "url") });
    else S.att.push({ kind: "file", name: f.name, text: await readAs(f, "text") });
    paintAtt();
  } catch { toast(`Kunne ikke læse ${f.name}`); }
}
function addElement(info) {
  if (S.att.length >= MAX_ATTACH) return toast(`Højst ${MAX_ATTACH} vedhæftninger pr. besked`);
  S.att.push({ kind: "element", name: "element", selector: info.selector, text: describeElement(info) });
  paintAtt();
  flashNote("Elementet er lagt i beskeden – skriv hvad der skal ske med det, og tryk Send.");
}
/** Kort besked under preview'et (i stedet for en toast, der ville dække preview'et). */
function flashNote(text) {
  const n = $("#dvPNote"); if (!n) return;
  n.textContent = text; n.classList.add("dev-hint");
}
function paintAtt() {
  const el = $("#dvAtt"); if (!el) return;
  el.innerHTML = S.att.map((a, i) => `<span class="chip dev-chip" title="${esc(a.text?.slice(0, 300) || a.name)}">
    ${a.data_url ? `<img src="${esc(a.data_url)}" alt="">` : ""}${esc(chipLabel(a))}
    <button type="button" data-rm="${i}" aria-label="Fjern">×</button></span>`).join("");
  el.querySelectorAll("[data-rm]").forEach((b) => (b.onclick = () => { S.att.splice(+b.dataset.rm, 1); paintAtt(); }));
}

// ------------------------------------------------------------------ sessioner
async function loadSessions() {
  try {
    const r = await selfdev.list();
    S.sessions = r.sessions || []; S.repo = r.repo || DEFAULT_REPO; S.error = "";
  } catch (e) { S.error = e.message; }
  paintSessions();
  if (S.error && !S.session) paintChanges();
}
function paintSessions() {
  const sel = $("#dvSess"); if (!sel) return;
  const opts = S.sessions.map((s) => `<option value="${esc(s.branch)}" ${s.branch === S.branch ? "selected" : ""}>${esc(s.title.slice(0, 50))}</option>`);
  sel.innerHTML = `<option value="" ${!S.branch ? "selected" : ""}>${S.branch && !S.sessions.some((s) => s.branch === S.branch) ? "Aktiv session" : "Ny session"}</option>` + opts.join("");
}
function newSession() {
  if (S.busy) return toast("Vent til Jarvis er færdig");
  S.branch = null; S.session = null; S.draft = []; ls.set(LS_BRANCH, null);
  paintSessions(); paintMsgs(); paintChanges(); loadPreview();
  $("#dvIn")?.focus();
}
function openSession(branch) {
  if (S.busy) return toast("Vent til Jarvis er færdig");
  S.branch = branch; S.session = null; S.draft = []; ls.set(LS_BRANCH, branch);
  paintMsgs(); paintChanges(); refresh();
}

async function refresh() {
  if (!S.branch) return;
  const b = S.branch;
  try {
    const s = await selfdev.session(b);
    if (S.branch !== b) return;
    S.session = s; S.error = "";
    if (s.state !== "open") { toast(s.state === "merged" ? "Sessionen er udgivet" : "Sessionen er lukket"); }
  } catch (e) {
    if (S.branch !== b) return;
    S.error = e.message;
    if (/findes ikke|Ukendt/.test(e.message)) { S.branch = null; ls.set(LS_BRANCH, null); }
  }
  if (!mounted()) return;
  paintMsgs(); paintChanges(); paintSessions(); loadPreview();
  clearTimeout(S.pollT);
  if (S.session?.state === "open" && ["pending", "none"].includes(S.session.checks?.state)) {
    S.pollT = setTimeout(() => { if (mounted() && document.visibilityState === "visible") refresh(); }, 15000);
  }
}

// ------------------------------------------------------------------ chat
/** Kaldet blev afbrudt (skærmen slukkede, netværket skiftede): vent på, at serveren bliver færdig, og find resultatet. */
async function recover(known, text) {
  const until = Date.now() + 5 * 60000;
  while (Date.now() < until) {
    await new Promise((r) => setTimeout(r, 6000));
    try {
      if (S.branch) {
        const s = await selfdev.session(S.branch);
        if (s.messages.filter((m) => m.role === "user" && m.text.trim() === text.trim()).length > known.said) return S.branch;
      } else {
        const hit = (await selfdev.list()).sessions.find((x) => !known.branches.includes(x.branch));
        if (hit) return hit.branch;
      }
    } catch { /* stadig uden forbindelse – prøv igen */ }
  }
  return null;
}

async function send(text) {
  const known = { branches: S.sessions.map((s) => s.branch),
    said: (S.session?.messages || []).filter((m) => m.role === "user" && m.text.trim() === text.trim()).length };
  const att = S.att.splice(0); paintAtt();
  S.busy = true; S.busySince = Date.now(); S.pending = { text, att }; S.error = "";
  paintMsgs(); tick();
  try {
    let r;
    if (S.branch) r = await selfdev.message(S.branch, text, att.map(clean));
    else r = await selfdev.start(text, S.draft, att.map(clean));
    if (!S.branch && !r.branch) {                         // Jarvis stiller et spørgsmål før den går i gang
      S.draft.push({ role: "user", text }, { role: "assistant", text: r.question || "" });
    } else if (r.branch && !S.branch) {
      S.branch = r.branch; S.draft = []; ls.set(LS_BRANCH, r.branch);
      loadSessions();
      toast("Ændringen ligger på sin egen gren – testene kører nu");
    } else if (r.commit) toast("Ny ændring gemt – testene kører");
    if (r.changed?.length) S.previewPage = guessPage(r.changed);
  } catch (e) {
    const found = e.status ? null : await recover(known, text);      // telefonen mistede forbindelsen – serveren arbejder videre
    if (found) {
      S.branch = found; S.draft = []; ls.set(LS_BRANCH, found); loadSessions();
      toast("Forbindelsen røg, men Jarvis blev færdig");
    } else {
    S.error = e.message || "Noget gik galt";
    S.att = att.concat(S.att); paintAtt();             // bevar vedhæftningerne, så man kan prøve igen
    const inp = $("#dvIn"); if (inp && !inp.value) inp.value = text;
    }
  } finally {
    S.busy = false; S.pending = null;
  }
  if (S.branch) await refresh(); else { paintMsgs(); paintChanges(); }
}
const clean = (a) => ({ kind: a.kind, name: a.name, ...(a.text ? { text: a.text } : {}), ...(a.data_url ? { data_url: a.data_url } : {}) });

function tick() {
  clearInterval(S.tickT);
  S.tickT = setInterval(() => {
    const el = $("#dvTimer");
    if (!S.busy || !el) { if (!S.busy) clearInterval(S.tickT); return; }
    el.textContent = elapsed(Date.now() - S.busySince);
  }, 1000);
}

function paintMsgs() {
  const el = $("#dvMsgs"); if (!el) return;
  const msgs = S.session?.messages?.length ? S.session.messages : S.draft;
  const bubble = (m) => `<div class="msg ${m.role === "user" ? "user" : "bot"} dev-msg">${m.role === "user" ? esc(m.text).replace(/\n/g, "<br>") : md(m.text || "")}</div>`;
  let html = msgs.map(bubble).join("");
  if (!msgs.length && !S.pending) {
    html = `<div class="dev-empty">
      <p><b>Bed Jarvis ændre sig selv</b> – præcis som du beder Claude. Jarvis planlægger, læser sin egen kode, laver ændringen på en separat gren og kører alle tests. Du ser resultatet i preview'et og trykker <b>Udgiv</b>, når du er tilfreds.</p>
      <p class="muted">Træk filer, billeder eller GitHub-links herind. Brug <b>Peg</b> og <b>Flyt</b> i preview'et til at vise, hvad du mener.</p>
      <div class="chips">${EXAMPLES.map((x) => `<button class="chip" type="button" data-ex="${esc(x)}">${esc(x)}</button>`).join("")}</div></div>`;
  }
  if (S.pending) {
    html += bubble({ role: "user", text: S.pending.text + (S.pending.att.length ? `\n(${S.pending.att.map(chipLabel).join(", ")})` : "") });
    html += `<div class="msg bot dev-msg dev-work"><span class="dev-spin" aria-hidden="true"></span><div><b>Jarvis arbejder</b> · <span id="dvTimer">${elapsed(Date.now() - S.busySince)}</span>
      <div class="muted">Planlægger, læser koden, laver ændringen og gemmer den på grenen. Typisk ½–2 minutter – du kan godt gå fra siden imens.</div></div></div>`;
  }
  const gh = S.gh && !(S.gh.connected && S.gh.repos?.includes(S.repo)) ? ghCard() : "";
  if (gh) html = gh + html;
  if (S.error && !(gh && NEEDS_GITHUB.test(S.error))) html += `<div class="warnbox dev-err">${esc(S.error)}</div>`;
  el.innerHTML = html;
  wireGh(el);
  el.querySelectorAll("[data-ex]").forEach((b) => (b.onclick = () => { const i = $("#dvIn"); i.value = b.dataset.ex; i.focus(); }));
  el.scrollTop = el.scrollHeight;
  const sub = $("#dvSub"); if (sub) sub.textContent = S.session ? S.session.title : S.branch ? "Henter session…" : "Ny session";
}

// ------------------------------------------------------------------ ændringer, test og udgivelse
function paintChanges() {
  const el = $("#dvChanges"); if (!el) return;
  const s = S.session;
  const badge = $("#dvBadge");
  if (badge) { const [, cls] = s ? checksLabel(s.checks) : ["", ""]; badge.className = s ? `dot ${cls}` : ""; }
  if (!s) {
    el.innerHTML = `<div class="card"><b>Sådan virker det</b>
      <ol class="muted" style="padding-left:18px;margin:8px 0">
        <li>Du skriver hvad der skal ændres (eller trækker et GitHub-projekt ind).</li>
        <li>Jarvis laver ændringen på en gren og åbner en pull request – den rigtige app er urørt.</li>
        <li>Alle tests kører automatisk. Fejler noget, trykker du <b>Ret fejlene</b>.</li>
        <li>Du afprøver ændringen i preview'et og trykker <b>Udgiv</b>.</li>
      </ol>
      <p class="muted" style="font-size:12px">Kode fra GitHub bygges kun ind, hvis licensen tillader det (MIT, Apache, BSD …). Kilden skrives i THIRD_PARTY_NOTICES.md. Ændringer i sikkerhedsfiler kræver et ekstra ja.</p></div>
      ${S.error && !S.branch && !NEEDS_GITHUB.test(S.error) ? `<div class="warnbox">${esc(S.error)}</div>` : ""}
      ${S.gh?.connected ? `<p class="muted" style="font-size:12px">GitHub forbundet (${esc(S.gh.account || "")}). <a href="${esc(S.gh.manage_url || "#")}" target="_blank" rel="noopener">Administrér på GitHub</a></p>` : ""}`;
    return;
  }
  const [lbl, cls] = checksLabel(s.checks);
  const m = canMerge(s);
  const adds = s.files.reduce((t, f) => t + f.additions, 0), dels = s.files.reduce((t, f) => t + f.deletions, 0);
  el.innerHTML = `
    <div class="card">
      <div class="row" style="justify-content:space-between;gap:8px;flex-wrap:wrap"><b>${esc(s.title)}</b><span class="badge ${cls}">${lbl}</span></div>
      <div class="sub muted"><a href="${esc(s.url)}" target="_blank" rel="noopener">Pull request #${s.pr}</a> · ${s.files.length} filer · <span class="add">+${adds}</span> <span class="del">−${dels}</span></div>
      ${s.sensitive?.length ? `<div class="warnbox" style="margin-top:8px"><b>Sikkerhedsfiler ændret:</b> ${s.sensitive.map(esc).join(", ")}. Læs ændringen grundigt før du udgiver.</div>` : ""}
      ${s.preview?.server ? `<p class="muted" style="font-size:12px;margin:8px 0 0">Serverændringer kan ikke ses i preview'et – de afprøves af testene og går live, når du udgiver.</p>` : ""}
      <div class="row dev-actions">
        <button class="btn" id="dvMerge" type="button" ${m.ok && s.state === "open" ? "" : "disabled"} title="${esc(m.why)}">Udgiv</button>
        ${s.checks?.state === "failure" ? `<button class="btn sub" id="dvFix" type="button">Ret fejlene</button>` : ""}
        <button class="btn ghost sm" id="dvUndo" type="button">Fortryd sidste</button>
        <button class="btn ghost sm" id="dvUpd" type="button">Hent nyeste fra main</button>
        <button class="btn ghost sm" id="dvClose" type="button">Luk session</button>
        <button class="btn ghost sm" id="dvRef" type="button">Opdatér</button>
      </div>
      ${!m.ok && s.state === "open" ? `<div class="muted" style="font-size:12px">${esc(m.why)}</div>` : ""}
    </div>
    ${s.checks?.runs?.length ? `<div class="card dev-checks"><b>Tests</b>${s.checks.runs.map((r) => `<div class="item"><span class="dot ${r.status !== "completed" ? "warn" : ["success", "skipped", "neutral"].includes(r.conclusion) ? "ok" : "bad"}"></span>
      <a href="${esc(r.url || s.url)}" target="_blank" rel="noopener">${esc(r.name)}</a><span class="muted">${esc(r.status !== "completed" ? "kører" : r.conclusion || "")}</span></div>`).join("")}</div>` : ""}
    <div class="card dev-files"><b>Filer</b>${s.files.map((f) => `<details><summary><code>${esc(f.path)}</code> <span class="add">+${f.additions}</span> <span class="del">−${f.deletions}</span></summary>
      <pre class="dev-diff">${parsePatch(f.patch).map((l) => `<span class="${l.k}">${esc(l.t)}</span>`).join("\n") || "<span class='muted'>(binær eller for stor til at vise)</span>"}</pre></details>`).join("")}</div>`;
  const act = (id, fn) => { const b = $(id); if (b) b.onclick = () => guard(b, fn); };
  act("#dvMerge", doMerge);
  act("#dvFix", async () => { await busyRun("Jarvis læser testfejlene og retter dem", () => selfdev.fix(S.branch)); });
  act("#dvUndo", async () => { if (!confirm("Fortryd Jarvis' sidste ændring i denne session?")) return; const r = await selfdev.undo(S.branch); toast("Fortrudt: " + r.undone); await refresh(); });
  act("#dvUpd", async () => { const r = await selfdev.update(S.branch); toast(r.updated ? "Det nyeste fra main er hentet ind" : "Sessionen er allerede opdateret"); await refresh(); });
  act("#dvClose", async () => { if (!confirm("Luk sessionen? Ændringerne udgives ikke (de kan stadig findes i GitHub).")) return; await selfdev.close(S.branch); toast("Sessionen er lukket"); newSession(); loadSessions(); });
  act("#dvRef", refresh);
}

async function guard(btn, fn) {
  btn.disabled = true;
  try { await fn(); } catch (e) { toast(e.message || "Noget gik galt", 6000); } finally { if (btn.isConnected) btn.disabled = false; }
}

async function busyRun(label, fn) {
  S.busy = true; S.busySince = Date.now(); S.pending = { text: label, att: [] }; S.pane = "chat";
  paintTabs(); paintMsgs(); tick();
  try { await fn(); } catch (e) { S.error = e.message; } finally { S.busy = false; S.pending = null; }
  await refresh();
}

async function doMerge() {
  const s = S.session;
  if (!confirm(`Udgiv “${s.title}”?\n\n${s.files.length} filer ændres i den rigtige Jarvis. Alle tests er grønne.`)) return;
  let r;
  try { r = await selfdev.merge(S.branch); }
  catch (e) {
    if (e.status !== 409) throw e;
    if (!confirm(`${e.message}\n\nDisse filer styrer sikkerhed, login eller opdatering af appen. Er du helt sikker på, at du vil udgive?`)) return;
    r = await selfdev.merge(S.branch, true);
  }
  toast("Udgivet! " + (r.deploy || []).join(". "), 8000);
  S.draft = [{ role: "assistant", text: `**Udgivet.** ${(r.deploy || []).join(". ")}.` }];
  S.branch = null; S.session = null; ls.set(LS_BRANCH, null);
  loadSessions(); paintMsgs(); paintChanges(); loadPreview(true);
}

// ------------------------------------------------------------------ faner og størrelse
function paintTabs() {
  const root = $("#dvRoot"); if (!root) return;
  root.dataset.pane = S.pane;
  root.querySelectorAll(".dev-tabs [data-p]").forEach((b) => b.classList.toggle("on", b.dataset.p === S.pane));
  if (S.pane === "preview") fitDevice();
}
function paintSize() {
  host?.querySelectorAll("[data-size]").forEach((b) => b.classList.toggle("on", b.dataset.size === S.size));
  fitDevice();
}
function fitDevice() {
  const stage = $("#dvStage"), fit = $("#dvFit"), dev = $("#dvDevice"); if (!stage || !fit || !dev) return;
  const [w, h] = SIZES[S.size];
  if (!w) { fit.style.cssText = "width:100%;height:100%"; dev.style.cssText = "width:100%;height:100%;transform:none"; return; }
  const sw = stage.clientWidth - 16, sh = stage.clientHeight - 16;
  const k = Math.max(0.2, Math.min(1, sw / w, sh / h) || 1);
  // Den ydre boks fylder det skalerede mål i layoutet; selve enheden tegnes i fuld størrelse og skaleres ned
  fit.style.cssText = `width:${Math.floor(w * k)}px;height:${Math.floor(h * k)}px`;
  dev.style.cssText = `width:${w}px;height:${h}px;transform:scale(${k});transform-origin:0 0`;
}

// ------------------------------------------------------------------ preview
function loadPreview(force = false) {
  const dev = $("#dvDevice"); if (!dev) return;
  const s = S.session;
  const ref = s && s.state === "open" && s.preview?.lite ? s.sha : "main";
  const key = `${ref}#${S.previewPage}`;
  const note = loadPreviewNote(ref, s);
  if (!force && S.previewRef === key && dev.querySelector("iframe")) return;
  S.previewRef = key;
  setMode(null);
  dev.innerHTML = "";
  const start = () => {
    if (S.previewRef !== key || !$("#dvDevice")) return;
    const f = document.createElement("iframe");
    f.title = "Preview af Jarvis"; f.id = "dvFrame";
    f.src = previewUrl(ref, s?.preview?.repo || S.repo, S.previewPage);
    f.addEventListener("load", () => {
      let flag = null;
      try { flag = f.contentWindow.__JARVIS_PREVIEW__; } catch {}
      if (flag !== ref && note) note.innerHTML = "Preview'et kunne ikke hente grenens filer og viser måske den udgivne version. Genindlæs appen og prøv igen.";
      if (S.mode) armFrame(S.mode);
    });
    $("#dvDevice").appendChild(f);
    fitDevice();
  };
  // Frisk kopi af dataene hver gang: slet preview-databasen (den kopieres igen fra de rigtige data ved opstart)
  try {
    const req = indexedDB.deleteDatabase("jarvis-lite-preview");
    let done = false; const go2 = () => { if (!done) { done = true; start(); } };
    req.onsuccess = go2; req.onerror = go2; req.onblocked = () => setTimeout(go2, 600); setTimeout(go2, 1500);
  } catch { start(); }
}

/** Teksten under preview'et: hvad der vises, og om service workeren styrer. */
function loadPreviewNote(ref = S.previewRef?.split("#")[0] || "main", s = S.session) {
  const note = $("#dvPNote"); if (!note) return null;
  note.classList.remove("dev-hint");
  note.textContent = !navigator.serviceWorker?.controller
    ? "Preview kræver, at appen er genindlæst én gang efter opdateringen (så den nye service worker styrer). Luk og åbn appen igen."
    : ref === "main" ? (s ? "Ændringen rører ikke appens filer – preview'et viser den nuværende version." : "Viser den nuværende version. Når Jarvis har lavet en ændring, vises den her.")
      : `Viser grenens version (commit ${ref.slice(0, 7)}) med en kopi af dine data – intet her påvirker den rigtige app.`;
  return note;
}

function frameDoc() { try { return $("#dvFrame")?.contentDocument || null; } catch { return null; } }

function setMode(mode) {
  const prev = S.mode; S.mode = mode;
  $("#dvPick")?.classList.toggle("on", mode === "pick");
  $("#dvMove")?.classList.toggle("on", mode === "move");
  if (prev) disarmFrame();
  if (mode) {
    if (!frameDoc()) { S.mode = null; return toast("Preview'et er ikke klar endnu"); }
    armFrame(mode);
  }
  const note = $("#dvPNote");
  if (note) note.classList.toggle("dev-hint", !!S.mode);
  if (note && S.mode) note.textContent = S.mode === "pick" ? "Peg: tryk på det element, du vil vise Jarvis (på en computer kan du også trække det over i chatten)."
    : "Flyt: træk et element hen til dets nye plads. Jarvis laver flytningen i koden, når du trykker Send.";
  else if (note && prev) loadPreviewNote();
}

const INTERACTIVE = "button,a,input,textarea,select,label,[data-tool],[data-tab],[role=button]";
const MEANINGFUL = "img,h1,h2,h3,h4,li,p,.card,.chip,section,article,header,nav";
function pickTarget(el) {
  if (!el || el.nodeType !== 1) return null;
  const t = el.closest(INTERACTIVE) || el.closest(MEANINGFUL) || el;
  return ["HTML", "BODY"].includes(t.tagName) || t.id === "view" ? null : t;
}
function infoOf(el, doc) {
  const chain = [];
  for (let n = el; n && n.nodeType === 1 && n !== doc.body && chain.length < 6; n = n.parentElement) {
    const sibs = n.parentElement ? [...n.parentElement.children].filter((x) => x.tagName === n.tagName) : [];
    chain.unshift({ tag: n.tagName, id: n.id, classes: [...n.classList], nth: sibs.length > 1 ? sibs.indexOf(n) + 1 : 0 });
  }
  const page = doc.querySelector("#view h2")?.textContent || doc.title || "";
  const html = (el.outerHTML || "").replace(/\s?jv-(hl|before|after)/g, "").replace(/ class=""/g, "").replace(/ draggable="true" data-jv-drag="1"/g, "");
  return { selector: selectorFrom(chain), text: (el.innerText || el.getAttribute?.("aria-label") || el.alt || "").slice(0, 300),
    html: html.slice(0, 1200), page };
}

let armed = null;
function armFrame(mode) {
  const doc = frameDoc(); if (!doc) return;
  disarmFrame();
  const style = doc.createElement("style");
  style.id = "jvDevStyle";
  style.textContent = `.jv-hl{outline:2px solid #D4AF37 !important;outline-offset:2px;cursor:${mode === "move" ? "grab" : "crosshair"} !important}
    .jv-before{box-shadow:0 -3px 0 0 #D4AF37 !important}.jv-after{box-shadow:0 3px 0 0 #D4AF37 !important}
    .jv-ghost{position:fixed !important;pointer-events:none !important;opacity:.75;z-index:2147483647;transform:scale(.9);max-width:300px;max-height:140px;overflow:hidden;box-shadow:0 10px 30px rgba(0,0,0,.4)}
    ${mode === "move" ? "html,body{touch-action:none !important;user-select:none !important}" : ""}`;
  doc.head.appendChild(style);
  let hl = null, drag = null;
  const mark = (el) => { if (hl === el) return; hl?.classList.remove("jv-hl"); hl = el; hl?.classList.add("jv-hl"); };
  const clearTarget = () => doc.querySelectorAll(".jv-before,.jv-after").forEach((x) => x.classList.remove("jv-before", "jv-after"));
  const under = (x, y) => pickTarget(doc.elementFromPoint(x, y));
  const H = {
    pointermove: (e) => {
      if (mode === "pick") return mark(under(e.clientX, e.clientY));
      if (!drag) return mark(under(e.clientX, e.clientY));
      if (!drag.on && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 8) return;
      if (!drag.on) {
        drag.on = true;
        drag.ghost = drag.el.cloneNode(true); drag.ghost.classList.add("jv-ghost"); drag.ghost.classList.remove("jv-hl");
        doc.body.appendChild(drag.ghost);
      }
      drag.ghost.style.left = e.clientX + 8 + "px"; drag.ghost.style.top = e.clientY + 8 + "px";
      clearTarget();
      const t = under(e.clientX, e.clientY);
      if (!t || t === drag.el || drag.el.contains(t) || t.contains(drag.el)) { drag.target = null; return; }
      const r = t.getBoundingClientRect(), ps = t.parentElement ? getComputedStyle(t.parentElement) : null;
      const row = ps && /flex|grid/.test(ps.display) && !String(ps.flexDirection).startsWith("column") && r.height < r.width * 1.5 && t.parentElement.children.length > 1 && ps.display.includes("flex");
      drag.where = row ? (e.clientX < r.left + r.width / 2 ? "før" : "efter") : (e.clientY < r.top + r.height / 2 ? "før" : "efter");
      drag.target = t; t.classList.add(drag.where === "før" ? "jv-before" : "jv-after");
      e.preventDefault();
    },
    pointerdown: (e) => {
      if (mode !== "move") return;
      const el = under(e.clientX, e.clientY); if (!el) return;
      e.preventDefault(); e.stopPropagation();
      drag = { el, x: e.clientX, y: e.clientY, on: false, info: infoOf(el, doc) };
    },
    pointerup: (e) => {
      if (mode !== "move" || !drag) return;
      e.preventDefault(); e.stopPropagation();
      const d = drag; drag = null; d.ghost?.remove(); clearTarget();
      if (!d.on || !d.target) return;
      const tinfo = infoOf(d.target, doc);
      d.where === "før" ? d.target.before(d.el) : d.target.after(d.el);
      if (S.att.length >= MAX_ATTACH) return toast(`Højst ${MAX_ATTACH} vedhæftninger pr. besked`);
      S.att.push({ kind: "move", name: "flyt", label: `${d.info.text || d.info.selector} → ${d.where} ${tinfo.text || tinfo.selector}`, text: describeMove(d.info, tinfo, d.where) });
      paintAtt();
      flashNote("Flytningen er lagt i beskeden – tryk Send, så laver Jarvis det i koden.");
    },
    click: (e) => {
      e.preventDefault(); e.stopPropagation();
      if (mode !== "pick") return;
      const el = under(e.clientX, e.clientY); if (!el) return;
      addElement(infoOf(el, doc));
      if (matchMedia("(max-width: 999px)").matches) { S.pane = "chat"; paintTabs(); }
    },
    dragstart: (e) => {          // computer: træk et peget element direkte over i chatten
      if (mode !== "pick") return;
      const el = under(e.clientX, e.clientY); if (!el) return;
      e.dataTransfer.setData("application/x-jarvis-element", JSON.stringify(infoOf(el, doc)));
      e.dataTransfer.setData("text/plain", infoOf(el, doc).selector);
    },
    mouseover: (e) => { if (mode === "pick") { const t = pickTarget(e.target); if (t && !t.draggable) { t.draggable = true; t.dataset.jvDrag = "1"; } } },
  };
  for (const [k, fn] of Object.entries(H)) doc.addEventListener(k, fn, true);
  armed = { doc, H, unmark: () => { mark(null); clearTarget(); doc.querySelectorAll("[data-jv-drag]").forEach((x) => { x.draggable = false; delete x.dataset.jvDrag; }); style.remove(); } };
}
function disarmFrame() {
  if (!armed) return;
  try { for (const [k, fn] of Object.entries(armed.H)) armed.doc.removeEventListener(k, fn, true); armed.unmark(); } catch {}
  armed = null;
}
