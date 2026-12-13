// Mail – Jarvis' mailklient (Mail Manager): alle dine konti i én indbakke, hele samtaler, svar / svar alle / videresend,
// Jarvis skriver og omskriver, hurtigsvar, opsummering – og "Jarvis svarer", der går ulæste mails igennem og laver svar.
// Afsendelse går altid gennem serverens fælles mailtjeneste: du trykker "Ja, send", eller du har selv givet Jarvis lov til
// at svare kendte kontakter (serveren tjekker modtagerne og dagsloftet).
import { $, $$, esc, generate, save, state, toast, uid as newId } from "./core.js";
import { ApiError, api, isConnected, mail } from "./account.js";
import { openComposer } from "./email-ui.js";
import { ic } from "./icons.js";
import * as A from "./mail-ai.js";

const HELP = {
  gmail: "Gmail kræver 2-trinsbekræftelse. Lav en app-adgangskode på myaccount.google.com/apppasswords (16 tegn) og brug den her – ikke din normale adgangskode.",
  icloud: "Lav en app-specifik adgangskode på account.apple.com → Log ind og sikkerhed.",
  onecom: "Brug adgangskoden til mailkontoen hos one.com.",
  simply: "Brug adgangskoden til mailkontoen hos Simply.com.",
  custom: "Angiv IMAP- og SMTP-server fra din udbyder. Kun krypterede forbindelser (IMAP 993, SMTP 465/587).",
};

/** "i dag 09:15" / "3. dec." – ren funktion. */
export function when(iso, now = new Date()) {
  if (!iso) return "";
  const d = new Date(iso);
  const same = d.toDateString() === now.toDateString();
  return same ? d.toLocaleTimeString("da-DK", { hour: "2-digit", minute: "2-digit" })
    : d.toLocaleDateString("da-DK", { day: "numeric", month: "short" });
}

/** Formularen til at forbinde mail – bruges også af "Kom i gang" (forbind-ui.js). onDone(konto) når login er testet. */
export function mailSetupForm(el, onDone) {
  el.innerHTML = `
    <p class="muted">Jarvis læser din indbakke og foreslår svar i din stil. Den sender aldrig noget uden at du trykker Send og bekræfter. Adgangskoden gemmes krypteret og vises aldrig igen.</p>
    <form class="card" id="mForm">
      <label>Udbyder<select name="provider" id="mProv">
        <option value="gmail">Gmail</option><option value="icloud">iCloud</option><option value="onecom">one.com</option>
        <option value="simply">Simply.com</option><option value="custom">Anden</option></select></label>
      <p class="muted" id="mHelp" style="font-size:13px">${HELP.gmail}</p>
      <label>Mailadresse<input name="email" type="email" required autocomplete="username"/></label>
      <label>App-adgangskode<input name="password" type="password" required autocomplete="new-password"/></label>
      <label>Dit navn som afsender (valgfrit)<input name="display_name" maxlength="120"/></label>
      <div id="mCustom" hidden>
        <label>IMAP-server<input name="imap_host" placeholder="imap.dinudbyder.dk"/></label>
        <label>SMTP-server<input name="smtp_host" placeholder="smtp.dinudbyder.dk"/></label>
        <label>SMTP-port<input name="smtp_port" type="number" value="587"/></label>
      </div>
      <button class="btn" type="submit">Forbind og test</button>
    </form>`;
  $("#mProv", el).onchange = (e) => { $("#mHelp", el).textContent = HELP[e.target.value]; $("#mCustom", el).hidden = e.target.value !== "custom"; };
  $("#mForm", el).onsubmit = async (e) => {
    e.preventDefault();
    const fd = Object.fromEntries(new FormData(e.target));
    fd.smtp_port = +fd.smtp_port || 587;
    const btn = e.target.querySelector("button[type=submit]"); btn.disabled = true; btn.textContent = "Tester login…";
    try { const a = await mail.connect(fd); toast("Mail forbundet"); onDone(a); }
    catch (err) { toast(err instanceof ApiError ? err.message : err.message, 6000); btn.disabled = false; btn.textContent = "Forbind og test"; }
  };
}


const AUTO_EVERY = 15 * 60 * 1000;
let host, nav, data = null, accounts = [], ui = { q: "", filter: "alle", open: null, view: "list" }, loading = false;
const aiOpts = () => ({ me: { navn: state.settings.profile?.navn || "", firma: state.settings.company?.navn || "" }, tone: state.settings.mailTone || "venlig", extra: state.settings.mailRules || "" });
const auto = () => (state.settings.mailAuto ||= { on: false, send: false, max: 10, last: 0, done: [], log: [] });
const myAddrs = () => accounts.map((a) => a.address);
const avatar = (name, email) => `<span class="mx-av" style="--h:${A.hueOf(email || name)}" aria-hidden="true">${esc(A.initials(name, email))}</span>`;
const fullDate = (iso) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? "" : d.toLocaleString("da-DK", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }); };

export function renderMail(mount, { go }) {
  host = mount; nav = go;
  host.innerHTML = `<div class="mx" id="mx"><div class="muted mx-loading">Henter din mail…</div></div>`;
  if (!isConnected()) {
    $("#mx").innerHTML = `<div class="card"><h2>Mail</h2><p>Mail går gennem din Jarvis-konto.</p><button class="btn sm" id="toAcc" type="button">Log ind</button></div>`;
    $("#toAcc").onclick = () => go("account");
    return;
  }
  mail.accounts().then((list) => {
    accounts = Array.isArray(list) ? list : [];
    if (!accounts.length) return setup();
    draw(); load();
  }).catch((e) => { $("#mx").innerHTML = `<div class="warnbox">${esc(e.message)}</div>`; });
}

function setup() {
  $("#mx").innerHTML = `<div class="mx-setup"><h2>Mail</h2>
    <div class="card"><p><b>Hurtigst:</b> log ind med Google eller Microsoft under Forbindelser – så kommer Gmail eller Outlook med.</p>
      <button class="btn" type="button" id="mGoConn">${ic("bolt", 16)} Gå til Forbindelser</button></div>
    <h3>Eller forbind en mailkonto med adgangskode</h3><div id="mSetup"></div></div>`;
  $("#mGoConn").onclick = () => nav("forbindelser");
  mailSetupForm($("#mSetup"), () => renderMail(host, { go: nav }));
}

async function load(force = false) {
  if (loading) return; loading = true;
  try {
    data = await api(`/api/hub/inbox?limit=50${ui.q ? "&q=" + encodeURIComponent(ui.q) : ""}`, { timeoutMs: 40000 });
  } catch (e) { data = data || { accounts: [], messages: [], error: e.message }; data.error = e.message; }
  finally { loading = false; }
  if (!host?.isConnected) return;
  drawList();
  const a = auto();
  if (a.on && Date.now() - (a.last || 0) > AUTO_EVERY && !force) runAuto({ quiet: true });
}

function draw() {
  $("#mx").innerHTML = `
    <header class="mx-top">
      <h2>Mail</h2>
      <div class="mx-tools">
        <button class="btn sm" type="button" id="mxNew">${ic("mail", 16)} Ny mail</button>
        <button class="btn sub sm" type="button" id="mxAuto">✦ Jarvis svarer${auto().on ? ` <b class="mx-on">til</b>` : ""}</button>
        <button class="btn ghost sm" type="button" id="mxReload" aria-label="Opdatér">↻</button></div>
    </header>
    <div class="mx-grid ${ui.view === "read" ? "reading" : ""}">
      <section class="mx-listpane" aria-label="Indbakke">
        <form class="mx-search" id="mxSearch" role="search"><input type="search" id="mxQ" placeholder="Søg i alle konti" value="${esc(ui.q)}" aria-label="Søg i mail"/></form>
        <div class="mx-filters" id="mxFilters"></div>
        <ul class="mx-list" id="mxList"><li class="muted mx-loading">Henter…</li></ul>
      </section>
      <section class="mx-reader" id="mxReader" aria-live="polite">${readerEmpty()}</section>
    </div>`;
  $("#mxNew").onclick = () => openComposer({ onDone: () => load(true) });
  $("#mxAuto").onclick = () => { ui.open = null; ui.view = "read"; showAuto(); };
  $("#mxReload").onclick = () => { $("#mxList").innerHTML = `<li class="muted mx-loading">Henter…</li>`; load(true); };
  $("#mxSearch").onsubmit = (e) => { e.preventDefault(); ui.q = $("#mxQ").value.trim(); load(true); };
}

const readerEmpty = () => `<div class="mx-empty"><p class="muted">Vælg en mail – eller lad Jarvis gå indbakken igennem.</p>
  <div class="row" style="gap:8px;flex-wrap:wrap;justify-content:center"><button class="btn sub sm" type="button" data-ask="important">✦ Hvad er vigtigt?</button>
  <button class="btn sub sm" type="button" data-show-auto>✦ Lav svar på ulæste</button></div></div>`;

function filtered() {
  const msgs = data?.messages || [];
  if (ui.filter === "ulaeste") return msgs.filter((m) => m.unread);
  if (ui.filter === "alle") return msgs;
  return msgs.filter((m) => m.source === ui.filter);
}

function drawList() {
  const list = $("#mxList"); if (!list) return;
  const msgs = data?.messages || [], unread = msgs.filter((m) => m.unread).length;
  const accts = (data?.accounts || []);
  $("#mxFilters").innerHTML = [["alle", "Alle"], ["ulaeste", `Ulæste${unread ? ` <b>${unread}</b>` : ""}`], ...(accts.length > 1 ? accts.map((a) => [a.source, esc(a.account)]) : [])]
    .map(([k, l]) => `<button type="button" class="chip ${ui.filter === k ? "on" : ""}" data-f="${esc(k)}">${l}</button>`).join("");
  $$("[data-f]", host).forEach((b) => (b.onclick = () => { ui.filter = b.dataset.f; drawList(); }));
  const errs = accts.filter((a) => a.error);
  const done = new Map((auto().log || []).map((x) => [x.key, x]));
  const rows = filtered();
  list.innerHTML = (errs.length ? `<li class="warnbox mx-err">${errs.map((a) => `${esc(a.account)}: ${esc(a.error)}`).join("<br>")}</li>` : "") + (data?.error ? `<li class="warnbox mx-err">${esc(data.error)}</li>` : "") +
    (rows.map((m) => { const key = `${m.source}|${m.uid}`, d = done.get(key); return `<li><button type="button" class="mx-row ${m.unread ? "unread" : ""} ${ui.open === key ? "on" : ""}" data-open="${esc(key)}">
      ${avatar(m.from_name, m.from)}<span class="mx-r-main"><span class="mx-r-top"><b class="mx-from">${esc(m.from_name || m.from || "Ukendt")}</b><time>${esc(when(m.date))}</time></span>
      <span class="mx-subj">${esc(m.subject || "(intet emne)")}${m.count > 1 ? ` <small>(${m.count})</small>` : ""}</span>
      <span class="mx-snip">${d ? `<em class="mx-tag ${d.status}">${esc({ sendt: "Jarvis svarede", kladde: "Svarudkast klar", skip: "Intet svar nødvendigt", fejl: "Fejl" }[d.status] || "")}</em> ` : ""}${esc(m.snippet || (accts.length > 1 ? m.account : "") || "")}</span></span></button></li>`; }).join("")
      || `<li class="muted mx-none">Ingen mails${ui.filter === "ulaeste" ? " ulæste" : ""}${ui.q ? " der matcher" : ""}.</li>`);
  $$("[data-open]", list).forEach((b) => (b.onclick = () => openMail(...b.dataset.open.split("|"))));
  wireReaderEmpty();
}

function wireReaderEmpty() {
  host.querySelector("[data-ask=important]")?.addEventListener("click", () => { nav("chat"); dispatchEvent(new CustomEvent("jarvis:ask", { detail: "Gå mine mails igennem fra alle konti: hvad er vigtigt, hvad skal besvares, og er der regninger eller Digital Post?" })); });
  host.querySelector("[data-show-auto]")?.addEventListener("click", () => { ui.view = "read"; showAuto(); });
}

function back() {
  ui.view = "list"; ui.open = null;
  $(".mx-grid", host)?.classList.remove("reading");
  $("#mxReader").innerHTML = readerEmpty(); wireReaderEmpty(); drawList();
}

async function openMail(source, uid) {
  const key = `${source}|${uid}`;
  ui.open = key; ui.view = "read";
  $(".mx-grid", host).classList.add("reading");
  const r = $("#mxReader");
  r.innerHTML = `<div class="muted mx-loading">Åbner…</div>`;
  const item = data?.messages.find((x) => x.source === source && x.uid === uid);
  if (item) item.unread = false;
  // Har du selv åbnet mailen, svarer "Jarvis svarer" ikke på den (du har set den – og svarer måske selv)
  const au = auto();
  if (!(au.done || []).includes(key)) { au.done = [key, ...(au.done || [])].slice(0, 400); save("settings"); }
  drawList();
  let m;
  try { m = await api(`/api/hub/message?source=${encodeURIComponent(source)}&uid=${encodeURIComponent(uid)}`); }
  catch (e) { r.innerHTML = `<div class="warnbox">${esc(e.message || "Kunne ikke åbne mailen")}</div>`; return; }
  if (ui.open !== key) return;
  m = { ...item, ...m, source, uid, key };
  const thread = (m.thread || []).length ? m.thread : [{ from_name: m.from_name, from: m.from, date: m.date, to: m.to || [], cc: m.cc || [], text: m.message || m.text || "" }];
  const last = thread.at(-1);
  m.to = m.to?.length ? m.to : last.to || []; m.cc = m.cc?.length ? m.cc : last.cc || [];
  const msgHtml = (x, i) => {
    const { main, quoted } = A.splitQuoted(x.text || "");
    const open = i === thread.length - 1;
    return `<article class="mx-msg ${open ? "open" : ""}" data-i="${i}">
      <button type="button" class="mx-msg-h" aria-expanded="${open}">${avatar(x.from_name, x.from)}
        <span class="mx-msg-who"><b>${esc(x.from_name || x.from || "")}</b>${x.from_name ? ` <small>&lt;${esc(x.from)}&gt;</small>` : ""}
        <small class="mx-msg-to">${(x.to || []).length ? `til ${esc(x.to.join(", "))}` : ""}${(x.cc || []).length ? ` · cc ${esc(x.cc.join(", "))}` : ""}</small></span>
        <time>${esc(fullDate(x.date))}</time></button>
      <div class="mx-msg-b"><div class="mx-text">${A.linkify(esc(main || "(tom mail)"))}</div>
        ${quoted ? `<details class="mx-q"><summary>Vis citeret tekst</summary><div class="mx-text">${A.linkify(esc(quoted))}</div></details>` : ""}</div></article>`;
  };
  r.innerHTML = `<div class="mx-read">
    <div class="mx-read-top"><button type="button" class="btn ghost sm mx-back" id="mxBack">← Indbakke</button>
      <h3>${esc(m.subject || "(intet emne)")}</h3><small class="muted">${esc(m.account || "")}${thread.length > 1 ? ` · ${thread.length} beskeder` : ""}</small></div>
    <div class="mx-actions" role="toolbar" aria-label="Handlinger">
      <button type="button" class="btn sm" data-act="reply">↩ Svar</button>
      <button type="button" class="btn sub sm" data-act="replyAll">↩↩ Svar alle</button>
      <button type="button" class="btn sub sm" data-act="forward">↪ Videresend</button>
      <button type="button" class="btn sub sm" data-act="quick">✦ Hurtigsvar</button>
      <button type="button" class="btn ghost sm" data-act="sum">✦ Opsummér</button>
      <button type="button" class="btn ghost sm" data-act="handle" title="Jarvis undersøger mailen og løser det – eller siger præcis, hvad du skal gøre">✦ Løs det</button>
      <button type="button" class="btn ghost sm" data-act="task">＋ Opgave</button>
      ${m.url ? `<a class="btn ghost sm" href="${esc(m.url)}" target="_blank" rel="noopener">Åbn i ${m.kind === "gmail" || /google/.test(m.url) ? "Gmail" : "mailen"}</a>` : ""}</div>
    <div id="mxAssist"></div>
    <div class="mx-thread">${thread.map(msgHtml).join("")}</div>
    <div class="mx-replybar"><button type="button" class="mx-replybox" data-act="reply">Svar ${esc(m.from_name || m.from || "")} …</button></div>
  </div>`;
  $("#mxBack").onclick = back;
  $$(".mx-msg-h", r).forEach((b) => (b.onclick = () => { const a = b.closest(".mx-msg"); a.classList.toggle("open"); b.setAttribute("aria-expanded", a.classList.contains("open")); }));
  const lastMsg = { ...m, from: last.from || m.from, from_name: last.from_name || m.from_name, date: last.date || m.date, message: last.text || m.message, text: last.text || m.text };
  const replyOpts = (extra = {}) => ({ mode: "reply", original: lastMsg, to: [lastMsg.from].filter(Boolean), subject: A.replySubject(m.subject), replyUid: key, fromAccount: source, onDone: () => load(true), ...extra });
  const act = {
    reply: () => openComposer(replyOpts()),
    replyAll: () => { const ra = A.replyAll(lastMsg, myAddrs()); openComposer(replyOpts({ mode: "replyAll", to: ra.to, cc: ra.cc })); },
    forward: () => openComposer({ mode: "forward", original: lastMsg, subject: A.forwardSubject(m.subject), fromAccount: source, attachments: [], onDone: () => load(true) }),
    quick: () => quickReplies(lastMsg, replyOpts),
    sum: () => summarize(m),
    handle: () => { nav("chat"); dispatchEvent(new CustomEvent("jarvis:ask", { detail: A.handlePrompt({ ...lastMsg, account: m.account, key }) })); },
    task: () => {
      state.tasks.unshift({ id: newId(), title: `Svar ${m.from_name || m.from}: ${m.subject || ""}`.slice(0, 200), priority: 2, due: null, done: false, createdAt: Date.now(), mail: key });
      save("tasks"); toast("Lagt i Opgaver");
    },
  };
  $$("[data-act]", r).forEach((b) => (b.onclick = () => act[b.dataset.act]()));
  r.scrollTop = 0;
}

async function quickReplies(m, replyOpts) {
  const box = $("#mxAssist");
  box.innerHTML = `<div class="mx-assist busy">✦ Jarvis finder på svar…</div>`;
  try {
    const list = A.parseQuickReplies(await generate(A.quickRepliesPrompt(m, aiOpts()), { temperature: 0.7, max_tokens: 900, json: true }));
    if (!list.length) throw new Error("Jarvis kom ikke med forslag – prøv igen");
    box.innerHTML = `<div class="mx-assist"><b>Hurtigsvar</b> <small class="muted">tryk for at åbne, rette og sende</small>
      <div class="mx-qr">${list.map((x, i) => `<button type="button" class="mx-qr-i" data-qr="${i}"><b>${esc(x.label)}</b><span>${esc(x.text.slice(0, 180))}${x.text.length > 180 ? "…" : ""}</span></button>`).join("")}</div></div>`;
    $$("[data-qr]", box).forEach((b) => (b.onclick = () => openComposer(replyOpts({ text: A.withSignature(list[+b.dataset.qr].text, state.settings.mailSignature || "") }))));
  } catch (e) { box.innerHTML = `<div class="warnbox">${esc(e.message || "Jarvis kunne ikke svare lige nu")}</div>`; }
}

async function summarize(m) {
  const box = $("#mxAssist");
  box.innerHTML = `<div class="mx-assist busy">✦ Jarvis læser…</div>`;
  try {
    const rows = A.parseSummary(await generate(A.summaryPrompt(m), { temperature: 0.1, max_tokens: 400 }));
    if (!rows.length) throw new Error("Jarvis kunne ikke opsummere mailen – prøv igen");
    box.innerHTML = `<div class="mx-assist mx-sum"><b>Kort fortalt</b><dl>${rows.map((r) => `${r.label ? `<dt>${esc(r.label)}</dt>` : ""}<dd class="${r.label === "Frist" ? "due" : ""}">${A.linkify(esc(r.text))}</dd>`).join("")}</dl>
      <div class="row" style="gap:6px;flex-wrap:wrap"><button type="button" class="btn sm" id="mxHandle">✦ Løs det med Jarvis</button></div></div>`;
    box.querySelector("#mxHandle").onclick = () => host.querySelector('[data-act="handle"]')?.click();
  } catch (e) { box.innerHTML = `<div class="warnbox">${esc(e.message || "Kunne ikke opsummere")}</div>`; }
}

// ------------------------------------------------------------------ Jarvis svarer
function showAuto() {
  $(".mx-grid", host)?.classList.add("reading");
  const a = auto(), s = state.settings;
  const r = $("#mxReader");
  r.innerHTML = `<div class="mx-read mx-auto">
    <div class="mx-read-top"><button type="button" class="btn ghost sm mx-back" id="mxBack">← Indbakke</button><h3>✦ Jarvis svarer</h3></div>
    <p class="muted">Jarvis går dine ulæste mails igennem, springer reklamer og notifikationer over og skriver et svar i din stil.
      Svarene lægges som <b>kladder</b> i din mail, så du kan rette og sende. Vil du, kan Jarvis også <b>sende selv</b> – men kun svar til dine kendte
      kontakter (kunder, medarbejdere og betroede), og højst det antal om dagen, du vælger. Serveren tjekker det hver gang.</p>
    <div class="card mx-auto-set">
      <label class="switch"><input type="checkbox" id="maOn" ${a.on ? "checked" : ""}/> Gå nye mails igennem af sig selv, når appen er åben (hvert kvarter)</label>
      <label class="switch"><input type="checkbox" id="maSend" ${a.send ? "checked" : ""}/> Send selv til kendte kontakter – andre får en kladde</label>
      <label>Højst automatiske svar om dagen: <b id="maMaxOut">${a.max}</b><input type="range" id="maMax" min="1" max="30" value="${a.max}"/></label>
      <label>Tone<select id="maTone">${A.TONES.map((t) => `<option ${t === (s.mailTone || "venlig") ? "selected" : ""}>${t}</option>`).join("")}</select></label>
      <label>Det skal Jarvis vide, når den svarer <small class="muted">(fx åbningstider, priser du må nævne, hvad du aldrig lover)</small>
        <textarea id="maRules" rows="3" maxlength="2000" placeholder="Fx: Vi har åbent man–fre 7–16. Tilbud sendes altid af mig selv. Svar på dansk.">${esc(s.mailRules || "")}</textarea></label>
      <label>Signatur<textarea id="maSig" rows="3" maxlength="600" placeholder="Venlig hilsen&#10;René">${esc(s.mailSignature || "")}</textarea></label>
      <div class="row" style="gap:8px;flex-wrap:wrap"><button type="button" class="btn" id="maRun">✦ Gå ulæste igennem nu</button><span class="muted" id="maStatus"></span></div>
    </div>
    <h4>Seneste</h4><ul class="mx-auto-log" id="maLog"></ul></div>`;
  $("#mxBack").onclick = back;
  const saveS = () => save("settings");
  $("#maOn").onchange = (e) => { a.on = e.target.checked; saveS(); draw(); load(true); };
  $("#maSend").onchange = async (e) => {
    a.send = e.target.checked; saveS();
    try { await mail.setPermission("auto_reply", a.send, a.max); toast(a.send ? "Jarvis må nu svare kendte kontakter selv" : "Jarvis laver kun kladder"); }
    catch (err) { a.send = false; e.target.checked = false; saveS(); toast(err.message || "Kunne ikke gemme tilladelsen", 6000); }
  };
  $("#maMax").oninput = (e) => { $("#maMaxOut").textContent = e.target.value; };
  $("#maMax").onchange = (e) => { a.max = +e.target.value; saveS(); if (a.send) mail.setPermission("auto_reply", true, a.max).catch(() => {}); };
  $("#maTone").onchange = (e) => { s.mailTone = e.target.value; saveS(); };
  $("#maRules").onchange = (e) => { s.mailRules = e.target.value.trim(); saveS(); };
  $("#maSig").onchange = (e) => { s.mailSignature = e.target.value.trim(); saveS(); };
  $("#maRun").onclick = () => runAuto({});
  drawLog();
}

function drawLog() {
  const el = typeof document !== "undefined" && $("#maLog"); if (!el) return;
  const log = auto().log || [];
  el.innerHTML = log.slice(0, 20).map((x, i) => `<li class="mx-al ${x.status}">
    <div class="mx-al-h"><b>${esc(x.from_name || x.from)}</b> · ${esc(x.subject || "")} <em class="mx-tag ${x.status}">${esc({ sendt: "Sendt af Jarvis", kladde: "Kladde klar", skip: "Intet svar", fejl: "Fejl" }[x.status])}</em></div>
    ${x.why ? `<small class="muted">${esc(x.why)}</small>` : ""}
    ${x.text ? `<details><summary>Svaret</summary><div class="mx-text">${esc(x.text)}</div></details>` : ""}
    ${x.status === "kladde" ? `<div class="row" style="gap:6px;margin-top:6px"><button type="button" class="btn sm" data-al-send="${i}">Ret og send</button>${x.url ? `<a class="btn ghost sm" href="${esc(x.url)}" target="_blank" rel="noopener">Åbn kladden</a>` : ""}</div>` : ""}</li>`).join("")
    || `<li class="muted">Intet endnu.</li>`;
  $$("[data-al-send]", el).forEach((b) => (b.onclick = () => {
    const x = log[+b.dataset.alSend];
    openComposer({ mode: "reply", original: x.original, to: [x.from], subject: A.replySubject(x.subject), text: x.text, replyUid: x.key, fromAccount: x.key.split("|")[0],
      onDone: (res) => { if (res && !res.draft) { x.status = "sendt"; x.why = "Sendt af dig"; save("settings"); drawLog(); } } });
  }));
}

let running = false;
/** Gå ulæste mails igennem: skriv svar; send selv til kendte kontakter (hvis slået til), ellers kladde. */
export async function runAuto({ quiet = false, deps = {} } = {}) {
  if (running) return; running = true;
  const a = auto(), G = deps.generate || generate, M = deps.mail || mail, get = deps.get || ((p) => api(p));
  const hasDom = typeof document !== "undefined";
  const status = (t) => { const el = hasDom && document.getElementById("maStatus"); if (el) el.textContent = t; };
  const out = { sendt: 0, kladde: 0, skip: 0, fejl: 0 };
  try {
    const inbox = deps.inbox || data || await get("/api/hub/inbox?limit=50");
    const todo = A.autoCandidates(inbox.messages || [], { done: a.done, me: deps.me || myAddrs(), limit: 8 });
    if (!todo.length) { status("Ingen nye mails, der skal besvares."); if (!quiet && hasDom) toast("Ingen nye mails, der skal besvares"); return out; }
    for (const [i, it] of todo.entries()) {
      const key = `${it.source}|${it.uid}`;
      status(`Læser ${i + 1} af ${todo.length}: ${it.subject || ""}`);
      let entry = { key, from: it.from, from_name: it.from_name, subject: it.subject, at: Date.now() };
      try {
        const full = { ...it, ...(await get(`/api/hub/message?source=${encodeURIComponent(it.source)}&uid=${encodeURIComponent(it.uid)}`)) };
        const lastT = (full.thread || []).at(-1);
        const orig = { ...full, message: lastT?.text || full.message || full.text, text: lastT?.text || full.text };
        entry.original = { from: orig.from, from_name: orig.from_name, date: orig.date, subject: orig.subject, message: String(orig.message || "").slice(0, 8000) };
        const r = A.parseAutoReply(await G(A.autoReplyPrompt(orig, aiOpts()), { temperature: 0.4, max_tokens: 900, json: true }));
        if (!r.reply) { entry = { ...entry, status: "skip", why: r.why || "Kræver ikke svar" }; out.skip++; }
        else {
          const text = A.withSignature(r.text, state.settings.mailSignature || "");
          const body = { to: [orig.from], subject: A.replySubject(orig.subject), text: A.composeBody(text, { quote: A.quoteFor(orig) }), reply_to_uid: key, from_account: it.source };
          let res = null;
          if (a.send && !r.needs_user) {
            try { res = await M.send({ ...body, basis: "standing:auto_reply" }); } catch (e) { entry.why = e.message; }
          }
          if (res && !res.draft) { entry = { ...entry, status: "sendt", text, why: r.why }; out.sendt++; }
          else {
            const d = await M.draft(body);
            entry = { ...entry, status: "kladde", text, url: d?.url || "", why: entry.why || (r.needs_user ? "Jarvis mangler oplysninger fra dig – tjek svaret" : r.why) };
            out.kladde++;
          }
        }
      } catch (e) { entry = { ...entry, status: "fejl", why: String(e.message || e).slice(0, 200) }; out.fejl++; }
      if (entry.status !== "fejl") a.done = [key, ...(a.done || []).filter((k) => k !== key)].slice(0, 400);
      a.log = [entry, ...(a.log || []).filter((x) => x.key !== key)].slice(0, 40);
      save("settings"); drawLog();
    }
    const txt = [out.sendt && `${out.sendt} sendt`, out.kladde && `${out.kladde} kladder klar`, out.skip && `${out.skip} kræver ikke svar`, out.fejl && `${out.fejl} fejl`].filter(Boolean).join(", ");
    status(`Færdig: ${txt}.`); if (hasDom) toast(`Jarvis svarer: ${txt}`, 6000);
    return out;
  } finally {
    a.last = Date.now(); save("settings"); running = false;
    if (hasDom && host?.isConnected && document.getElementById("mxList")) drawList();
  }
}
