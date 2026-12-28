// Mail – Jarvis' mailklient (Mail Manager): alle dine konti i én indbakke, hele samtaler, svar / svar alle / videresend,
// Jarvis skriver og omskriver, hurtigsvar, opsummering – og "Jarvis svarer", der går ulæste mails igennem og laver svar.
// Afsendelse går altid gennem serverens fælles mailtjeneste: du trykker "Ja, send", eller du har selv givet Jarvis lov til
// at svare kendte kontakter (serveren tjekker modtagerne og dagsloftet).
import { $, $$, esc, generate, save, state, toast, uid as newId } from "./core.js";
import { ApiError, api, isConnected, mail } from "./account.js";
import { openComposer, sendChecked } from "./email-ui.js";
import { deliveryText } from "./email-kit.js";
import { ic } from "./icons.js";
import * as A from "./mail-ai.js";
import { brief as mailBrief, loadBrief, onBrief, takeWanted } from "./mail-brief.js";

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
const shortDate = (iso) => {
  const d = new Date(iso); if (Number.isNaN(d.getTime())) return "";
  const now = new Date(), t = d.toLocaleTimeString("da-DK", { hour: "2-digit", minute: "2-digit" });
  if (d.toDateString() === now.toDateString()) return t;
  return d.toLocaleDateString("da-DK", { day: "numeric", month: "short", ...(d.getFullYear() !== now.getFullYear() ? { year: "numeric" } : {}) }) + " " + t;
};

export function renderMail(mount, { go }) {
  host = mount; nav = go;
  ui.view = "list"; ui.open = null;      // tilbage til mailsiden = indbakken (ikke en tom læserude på telefonen)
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
  // Mail-assistentens gennemgang giver "Vigtige" og grundene ved hver mail
  briefOff ||= onBrief(() => { if (host?.isConnected) drawList(); });
  loadBrief({ ai: true });
  const w = takeWanted();
  if (w?.uid.includes("|")) { const [src, ...rest] = w.uid.split("|"); openMail(src, rest.join("|"), { draft: w.draft, act: w.act }); }
  const a = auto();
  if (a.on && Date.now() - (a.last || 0) > AUTO_EVERY && !force) runAuto({ quiet: true });
}

function draw() {
  const me = (myAddrs()[0] || state.settings.profile?.navn || "?").trim();
  $("#mx").innerHTML = `
    <header class="mx-top gm-top">
      <form class="gm-search" id="mxSearch" role="search">
        <span class="gm-search-ic" aria-hidden="true">${ic("search", 20)}</span>
        <input type="search" id="mxQ" placeholder="Søg i mail" value="${esc(ui.q)}" aria-label="Søg i mail" enterkeyhint="search"/>
        <button type="button" class="gm-icon" id="mxReload" aria-label="Opdatér" title="Opdatér">${ic("refresh", 20)}</button>
        <span class="gm-me" style="--h:${A.hueOf(me)}" title="${esc(myAddrs().join(", "))}">${esc(A.initials("", me))}</span>
      </form>
      <div class="mx-filters" id="mxFilters"></div>
    </header>
    <div class="mx-grid ${ui.view === "read" ? "reading" : ""}">
      <section class="mx-listpane" aria-label="Indbakke">
        <div class="gm-label" id="mxLabel">Indbakke</div>
        <ul class="mx-list" id="mxList"><li class="muted mx-loading">Henter…</li></ul>
      </section>
      <section class="mx-reader" id="mxReader" aria-live="polite">${readerEmpty()}</section>
    </div>
    <button class="gm-fab" type="button" id="mxNew" aria-label="Skriv ny mail">${ic("edit", 22)}<span>Skriv</span></button>`;
  $("#mxNew").onclick = () => openComposer({ onDone: () => load(true) });
  $("#mxReload").onclick = () => { $("#mxList").innerHTML = `<li class="muted mx-loading">Henter…</li>`; load(true); };
  $("#mxSearch").onsubmit = (e) => { e.preventDefault(); ui.q = $("#mxQ").value.trim(); load(true); };
}

const readerEmpty = () => `<div class="mx-empty"><p class="muted">Vælg en mail – eller lad Jarvis gå indbakken igennem.</p>
  <div class="row" style="gap:8px;flex-wrap:wrap;justify-content:center"><button class="btn sub sm" type="button" data-ask="important">✦ Hvad er vigtigt?</button>
  <button class="btn sub sm" type="button" data-show-auto>✦ Lav svar på ulæste</button></div></div>`;

let briefOff = null;
const briefBy = () => new Map((mailBrief()?.items || []).map((i) => [i.uid, i]));
function filtered() {
  const msgs = data?.messages || [];
  if (ui.filter === "vigtige") { const by = briefBy(); return msgs.filter((m) => by.get(`${m.source}|${m.uid}`)?.important).sort((a, b) => by.get(`${b.source}|${b.uid}`).rank - by.get(`${a.source}|${a.uid}`).rank); }
  if (ui.filter === "ulaeste") return msgs.filter((m) => m.unread);
  if (ui.filter === "alle") return msgs;
  return msgs.filter((m) => m.source === ui.filter);
}

function drawList() {
  const list = $("#mxList"); if (!list) return;
  const msgs = data?.messages || [], unread = msgs.filter((m) => m.unread).length;
  const accts = (data?.accounts || []);
  const by = briefBy(), nImp = msgs.filter((m) => by.get(`${m.source}|${m.uid}`)?.important).length;
  $("#mxFilters").innerHTML = [["vigtige", `${ic("spark", 14)} Vigtige${nImp ? ` <b>${nImp}</b>` : ""}`], ["alle", "Alle"], ["ulaeste", `Ulæste${unread ? ` <b>${unread}</b>` : ""}`], ...(accts.length > 1 ? accts.map((a) => [a.source, esc(a.account)]) : [])]
    .map(([k, l]) => `<button type="button" class="chip ${ui.filter === k ? "on" : ""}" data-f="${esc(k)}">${l}</button>`).join("")
    + `<button type="button" class="chip gm-jarvis" id="mxAuto">${ic("spark", 15)} Jarvis svarer${auto().on ? ` <b class="mx-on">til</b>` : ""}</button>`;
  $$("[data-f]", host).forEach((b) => (b.onclick = () => { ui.filter = b.dataset.f; drawList(); }));
  $("#mxAuto").onclick = () => { ui.open = null; ui.view = "read"; showAuto(); };
  const lab = $("#mxLabel"); if (lab) lab.textContent = ui.q ? `Søgeresultater for “${ui.q}”` : ui.filter === "vigtige" ? (mailBrief()?.overview || mailBrief()?.headline || "Vigtige – Jarvis går indbakken igennem …") : ui.filter === "ulaeste" ? "Ulæste" : ui.filter === "alle" ? "Indbakke" : (accts.find((a) => a.source === ui.filter)?.account || "Indbakke");
  const errs = accts.filter((a) => a.error);
  const done = new Map((auto().log || []).map((x) => [x.key, x]));
  const rows = filtered();
  list.innerHTML = (errs.length ? `<li class="warnbox mx-err">${errs.map((a) => `${esc(a.account)}: ${esc(a.error)}`).join("<br>")}</li>` : "") + (data?.error ? `<li class="warnbox mx-err">${esc(data.error)}</li>` : "") +
    (rows.map((m) => { const key = `${m.source}|${m.uid}`, d = done.get(key), bi = by.get(key); return `<li><button type="button" class="mx-row ${m.unread ? "unread" : ""} ${ui.open === key ? "on" : ""}" data-open="${esc(key)}">
      ${avatar(A.displayName(m.from_name, m.from), m.from)}<span class="mx-r-main"><span class="mx-r-top"><b class="mx-from">${esc(A.displayName(m.from_name, m.from))}</b><time>${esc(when(m.date))}</time></span>
      <span class="mx-subj">${esc(m.subject || "(intet emne)")}${m.count > 1 ? ` <small>(${m.count})</small>` : ""}</span>
      <span class="mx-snip">${bi?.important ? `<em class="mx-tag vigtig c-${esc(bi.cat)}" title="${esc((bi.reasons || []).join(" · "))}">${esc(bi.ai ? "✦ " + bi.ai : bi.reasons?.[0] || bi.cat_label)}</em> ` : ""}${ui.drafts?.[key]?.text ? `<em class="mx-tag kladde">Kladde</em> ` : ""}${d ? `<em class="mx-tag ${d.status}">${esc({ sendt: "Jarvis svarede", kladde: "Svarudkast klar", skip: "Intet svar nødvendigt", fejl: "Fejl" }[d.status] || "")}</em> ` : ""}${esc(m.snippet || (accts.length > 1 ? m.account : "") || "")}</span></span></button></li>`; }).join("")
      || `<li class="muted mx-none">${ui.filter === "vigtige" ? (mailBrief() ? "Intet kræver dig lige nu – godt gået." : "Jarvis går indbakken igennem …") : `Ingen mails${ui.filter === "ulaeste" ? " ulæste" : ""}${ui.q ? " der matcher" : ""}.`}</li>`);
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

async function openMail(source, uid, want = {}) {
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
  const thread = (m.thread || []).length ? m.thread : [{ from_name: m.from_name, from: m.from, date: m.date, to: m.to || [], cc: m.cc || [],
    text: m.text || m.message || "", html: m.html || "", attachments: m.attachments || [] }];
  const last = thread.at(-1);
  m.to = m.to?.length ? m.to : last.to || []; m.cc = m.cc?.length ? m.cc : last.cc || [];
  const isMe = (e) => myAddrs().some((a) => a.toLowerCase() === String(e || "").toLowerCase());
  const msgHtml = (x, i) => {
    const { main, quoted } = A.splitQuoted(x.text || "");
    const open = i === thread.length - 1;
    const who = isMe(x.from) ? "mig" : A.displayName(x.from_name, x.from);
    const to = (x.to || []).map((e) => (isMe(e) ? "mig" : A.displayName("", e).split("@")[0]));
    const files = (x.attachments || []).filter((a) => a && typeof a === "object" && !a.inline);
    return `<article class="mx-msg ${open ? "open" : ""}" data-i="${i}">
      <div class="gm-mh">
        <button type="button" class="mx-msg-h" aria-expanded="${open}">${avatar(who === "mig" ? "Mig" : who, x.from)}
          <span class="mx-msg-who"><span class="mx-msg-l1"><b>${esc(who)}</b><time>${esc(shortDate(x.date))}</time></span>
          <small class="mx-msg-l2 gm-snip">${esc(main.replace(/\s+/g, " ").slice(0, 110))}</small></span></button>
        <span class="gm-mh-act">${open ? `<button type="button" class="gm-icon" data-act="reply" aria-label="Svar" title="Svar">${ic("mreply", 20)}</button>` : ""}</span>
      </div>
      <button type="button" class="gm-to" aria-expanded="false" data-det="${i}">til ${esc(to.length ? to.slice(0, 3).join(", ") + (to.length > 3 ? ` +${to.length - 3}` : "") : "ukendt")}${(x.cc || []).length ? `, cc ${esc(String(x.cc.length))}` : ""} ▾</button>
      <dl class="gm-det" id="mxDet${i}" hidden>
        <dt>Fra</dt><dd>${esc(x.from_name ? `${x.from_name} <${x.from}>` : x.from || "")}</dd>
        ${(x.to || []).length ? `<dt>Til</dt><dd>${esc(x.to.join(", "))}</dd>` : ""}
        ${(x.cc || []).length ? `<dt>Cc</dt><dd>${esc(x.cc.join(", "))}</dd>` : ""}
        ${x.date ? `<dt>Dato</dt><dd>${esc(new Date(x.date).toLocaleString("da-DK", { dateStyle: "long", timeStyle: "short" }))}</dd>` : ""}
        <dt>Konto</dt><dd>${esc(m.account || "")}</dd>
      </dl>
      <div class="mx-msg-b">${x.html ? `<div class="mx-html" data-html="${i}"></div>` : `<div class="mx-text">${A.linkify(esc(main || "(tom mail)"))}</div>
        ${quoted ? `<details class="mx-q"><summary>···</summary><div class="mx-text">${A.linkify(esc(quoted))}</div></details>` : ""}`}
        ${files.length ? `<div class="mx-att">${files.map((a, j) =>
          `<button type="button" class="mx-file" data-att="${i}:${j}" title="Åbn ${esc(a.filename)}"><span class="gm-ftype">${esc((a.filename.split(".").pop() || "").slice(0, 4).toUpperCase())}</span><span><b>${esc(a.filename)}</b><small>${esc(A.fileSize(a.size))}</small></span></button>`).join("")}</div>`
          : (x.attachments || []).filter((a) => typeof a === "string").length ? `<p class="mx-att-names">${ic("clip", 15)} ${esc(x.attachments.join(", "))}</p>` : ""}</div></article>`;
  };
  r.innerHTML = `<div class="mx-read">
    <div class="mx-bar" role="toolbar" aria-label="Handlinger">
      <button type="button" class="mx-ib mx-back" id="mxBack" aria-label="Tilbage til indbakken">${ic("back", 22)}<span>Indbakke</span></button>
      <span class="mx-bar-sp"></span>
      <span class="mx-more-w"><button type="button" class="mx-ib" id="mxMore" aria-haspopup="menu" aria-expanded="false" aria-label="Mere">${ic("dots", 21)}<span>Mere</span></button>
        <div class="mx-menu" id="mxMenu" role="menu" hidden>
          <button type="button" role="menuitem" data-act="replyAll">${ic("mreplyall", 18)} Svar til alle</button>
          <button type="button" role="menuitem" data-act="forward">${ic("mforward", 18)} Videresend</button>
          <button type="button" role="menuitem" data-act="task">${ic("check", 18)} Læg i Opgaver</button>
          ${m.url ? `<a role="menuitem" href="${esc(m.url)}" target="_blank" rel="noopener">${ic("external", 18)} Åbn i ${m.kind === "gmail" || /google/.test(m.url) ? "Gmail" : "mailprogrammet"}</a>` : ""}
          <button type="button" role="menuitem" data-act="copy">${ic("copy", 18)} Kopiér teksten</button>
        </div></span>
    </div>
    <header class="mx-head"><h3>${esc(m.subject || "(intet emne)")} <span class="gm-chip-label">Indbakke</span></h3>
      ${thread.length > 1 ? `<small>${thread.length} beskeder</small>` : ""}</header>
    <div class="mx-ai" role="group" aria-label="Jarvis">
      <button type="button" class="mx-chip" data-act="sum">${ic("spark", 16)} Opsummér</button>
      <button type="button" class="mx-chip" data-act="quick">${ic("spark", 16)} Hurtigsvar</button>
      <button type="button" class="mx-chip" data-act="handle" title="Jarvis undersøger mailen og løser det – eller siger præcis, hvad du skal gøre">${ic("spark", 16)} Løs det</button>
    </div>
    <div id="mxAssist"></div>
    <div class="mx-thread">${thread.map(msgHtml).join("")}</div>
    <div id="mxCompose"></div>
    <div class="mx-replybar gm-replies">
      <button type="button" class="mx-rb" data-act="reply">${ic("mreply", 18)}<span>Svar</span></button>
      <button type="button" class="mx-rb" data-act="replyAll">${ic("mreplyall", 18)}<span>Svar til alle</span></button>
      <button type="button" class="mx-rb" data-act="forward">${ic("mforward", 18)}<span>Videresend</span></button>
      <button type="button" class="mx-rb gm-rb-j" data-act="jarvis" title="Jarvis læser tråden og skriver svaret – du retter og sender">${ic("spark", 17)}<span>Lad Jarvis svare</span></button>
    </div>
  </div>`;
  const sender = A.displayName(m.from_name, m.from);
  $$("[data-det]", r).forEach((b) => (b.onclick = () => { const d = $(`#mxDet${b.dataset.det}`); d.hidden = !d.hidden; b.setAttribute("aria-expanded", String(!d.hidden)); }));
  $$("[data-html]", r).forEach((el) => mountHtml(el, thread[+el.dataset.html].html));
  $$("[data-att]", r).forEach((b) => (b.onclick = () => {
    const [i, j] = b.dataset.att.split(":").map(Number), x = thread[i], a = x.attachments.filter((y) => typeof y === "object" && !y.inline)[j];
    openAttachment(source, x.id, a, b);
  }));
  const menu = $("#mxMenu"), more = $("#mxMore");
  more.onclick = (e) => { e.stopPropagation(); menu.hidden = !menu.hidden; more.setAttribute("aria-expanded", String(!menu.hidden)); };
  r.addEventListener("click", (e) => { if (!menu.hidden && !e.target.closest("#mxMenu, #mxMore")) { menu.hidden = true; more.setAttribute("aria-expanded", "false"); } });
  $("#mxBack").onclick = back;
  $$(".mx-msg-h", r).forEach((b) => (b.onclick = () => { const a = b.closest(".mx-msg"); a.classList.toggle("open"); b.setAttribute("aria-expanded", a.classList.contains("open")); }));
  const lastMsg = { ...m, from: last.from || m.from, from_name: last.from_name || m.from_name, date: last.date || m.date, message: last.text || m.message, text: last.text || m.text };
  const replyOpts = (extra = {}) => ({ mode: "reply", original: lastMsg, to: [lastMsg.from].filter(Boolean), subject: A.replySubject(m.subject), replyUid: key, fromAccount: source, onDone: () => load(true), ...extra });
  // ---- Svar direkte under tråden (som i Gmail): skriv selv, eller lad Jarvis skrive ud fra hele tråden
  const UNDO_S = 5, drafts = (ui.drafts ||= {});
  const openReply = (mode = "reply", { text = null, write: autoWrite = false } = {}) => {
    const box = $("#mxCompose"), read = $(".mx-read", r); if (!box) return;
    const ra = mode === "replyAll" ? A.replyAll(lastMsg, myAddrs()) : { to: [lastMsg.from].filter(Boolean), cc: [] };
    const acct = accounts.find((a) => a.id === source), sig = state.settings.mailSignature || "";
    const jd = (auto().log || []).find((x) => x.key === key && x.status === "kladde" && x.text);
    const start = text != null ? text : drafts[key]?.text ?? (jd ? jd.text : "");
    const label = (e) => (String(e).toLowerCase() === String(lastMsg.from || "").toLowerCase() ? sender : e);
    const sendLabel = acct && !acct.can_send ? "Gem som kladde" : "Send";
    read.classList.add("composing");
    box.innerHTML = `<section class="mx-compose" aria-label="${mode === "replyAll" ? "Svar alle" : "Svar"}">
      <header class="mx-c-h">${ic(mode === "replyAll" ? "mreplyall" : "mreply", 18)}
        <span class="mx-c-to"><b>${esc(ra.to.map(label).join(", ") || "(ingen modtager)")}</b>${ra.cc.length ? `<small>cc ${esc(ra.cc.join(", "))}</small>` : ""}</span>
        <button type="button" class="mx-c-ib" id="mxcBig" aria-label="Åbn i stor skriver" title="Stor skriver: ret modtagere, emne og bilag">${ic("expand", 17)}</button>
        <button type="button" class="mx-c-ib" id="mxcClose" aria-label="Luk svaret">✕</button></header>
      <div class="mx-c-ai"><span class="mx-c-spark" aria-hidden="true">${ic("spark", 17)}</span>
        <input id="mxcAsk" placeholder="Hvad vil du svare? Fx “ja tak, torsdag kl. 10”" aria-label="Fortæl Jarvis, hvad du vil svare" enterkeyhint="go"/>
        <button type="button" class="mx-c-write" id="mxcWrite">Skriv svaret</button></div>
      <textarea id="mxcText" rows="4" placeholder="Skriv dit svar – eller lad Jarvis skrive det" aria-label="Dit svar"></textarea>
      <div class="mx-c-re" id="mxcRe" role="group" aria-label="Ret teksten" hidden>
        ${[["kortere", "Kortere"], ["venligere", "Venligere"], ["professionel", "Mere formel"], ["igen", "Prøv igen"]].map(([k, l]) => `<button type="button" class="chip" data-re="${k}">${l}</button>`).join("")}
        <button type="button" class="chip" id="mxcUndo" hidden>Fortryd</button></div>
      <p class="mx-c-msg" id="mxcMsg" role="status" aria-live="polite"></p>
      <footer class="mx-c-f"><button type="button" class="btn" id="mxcSend">${sendLabel}</button>
        ${sendLabel === "Send" ? `<button type="button" class="btn sub" id="mxcDraft">Gem kladde</button>` : ""}
        <small class="mx-c-from">${esc(m.account ? `fra ${m.account}` : "")}</small></footer></section>`;
    const q = (sel) => box.querySelector(sel), ta = q("#mxcText");
    let prev = null, lastAsk = "", timer = null, working = false;
    const grow = () => { ta.style.height = "auto"; ta.style.height = `${Math.min(Math.max(ta.scrollHeight + 2, 110), 380)}px`; };
    const msg = (t, cls = "") => { const el = q("#mxcMsg"); if (el) { el.textContent = t; el.className = `mx-c-msg ${cls}`; } };
    const setText = (t) => { ta.value = t; if (t.trim()) drafts[key] = { text: t, mode }; else delete drafts[key]; grow(); q("#mxcRe").hidden = !t.trim(); };
    const busy = (on, t = "") => {
      working = on; q(".mx-compose")?.classList.toggle("busy", on);
      ["#mxcWrite", "#mxcSend", "#mxcDraft"].forEach((x) => { const b = q(x); if (b) b.disabled = on; });
      $$("[data-re]", box).forEach((b) => (b.disabled = on));
      if (t || on) msg(t, on ? "busy" : "");
    };
    const stripSig = (t) => (sig && t.trim().endsWith(sig.trim()) ? t.trim().slice(0, -sig.trim().length).trimEnd() : t);
    const warnBlanks = () => {
      const bl = A.blanks(ta.value);
      if (bl.length) msg(`Jarvis mangler ${bl.length === 1 ? "en oplysning" : `${bl.length} oplysninger`} fra dig: ${bl.join(" · ")}. Ret [UDFYLD …] i teksten, før du sender.`, "ask");
      return bl.length;
    };
    const ai = async (prompt, okMsg) => {
      if (working) return;
      busy(true, "✦ Jarvis skriver…");
      try {
        const out = A.cleanText(await generate(prompt, { temperature: 0.5, max_tokens: 900 }));
        if (!out) throw new Error("Jarvis kom ikke med et svar – prøv igen");
        if (!box.isConnected || !q("#mxcText")) return;
        prev = ta.value; q("#mxcUndo").hidden = false;
        setText(A.withSignature(out, sig)); busy(false);
        if (!warnBlanks()) msg(okMsg);
      } catch (e) { if (q("#mxcText")) { busy(false); msg(e.message || "Jarvis kunne ikke skrive lige nu", "bad"); } }
    };
    const write = (ask = "") => { lastAsk = ask; return ai(A.replyPrompt({ thread, subject: m.subject, instruction: ask, mine: myAddrs(), to: sender, ...aiOpts() }), "Jarvis har skrevet svaret. Læs det igennem – ret det, eller tryk Send."); };
    const body = () => ({ to: ra.to, cc: ra.cc, bcc: [], subject: A.replySubject(m.subject), text: A.composeBody(A.withSignature(ta.value.trim(), sig), { quote: A.quoteFor(lastMsg) }), reply_to_uid: key, from_account: source, attachments: [] });
    const close = () => { if (timer) { clearInterval(timer); timer = null; } if (!ta.value.trim()) delete drafts[key]; box.innerHTML = ""; read.classList.remove("composing"); drawList(); };
    const done = (res, draft) => {
      const sentText = ta.value.trim(), asDraft = draft || !!res?.draft; delete drafts[key];
      if (jd) { jd.status = asDraft ? "kladde" : "sendt"; save("settings"); }
      toast(deliveryText(res || {}, ra.to), 5000);
      if (q("#mxcText")) {
        box.innerHTML = ""; read.classList.remove("composing");
        if (!asDraft) $(".mx-thread", r)?.insertAdjacentHTML("beforeend", `<article class="mx-msg open mx-sent"><div class="mx-msg-h">${avatar("Dig", m.account)}<span class="mx-msg-who"><span class="mx-msg-l1"><b>Dig</b><time>lige nu</time></span><small class="mx-msg-l2">til ${esc(ra.to.map(label).join(", "))} · sendt</small></span></div><div class="mx-msg-b"><div class="mx-text">${A.linkify(esc(sentText))}</div></div></article>`);
      }
      load(true);
    };
    const deliver = async (draft) => {
      const b = body();
      busy(true, draft ? "Gemmer kladde…" : "Sender…");
      try { done(await sendChecked(b, { draft }), draft); }
      catch (e) { if (q("#mxcText")) { busy(false); q("#mxcSend").textContent = sendLabel; msg(e.message || "Det lykkedes ikke", "bad"); } else toast(e.message || "Mailen blev ikke sendt", 6000); }
    };
    const ready = () => {
      if (!ta.value.trim()) { msg("Skriv et svar – eller tryk “Skriv svaret”, så gør Jarvis det", "bad"); ta.focus(); return false; }
      if (A.blanks(ta.value).length) { warnBlanks(); q("#mxcMsg").classList.add("bad"); return false; }
      if (!ra.to.length) { msg("Der er ingen afsender at svare – åbn den store skriver og vælg modtager", "bad"); return false; }
      return true;
    };
    q("#mxcSend").onclick = () => {
      if (timer) { clearInterval(timer); timer = null; q("#mxcSend").textContent = sendLabel; ta.readOnly = false; return msg("Fortrudt – mailen er ikke sendt."); }
      if (!ready()) return;
      if (sendLabel !== "Send") return deliver(true);
      let left = UNDO_S; ta.readOnly = true;
      q("#mxcSend").textContent = `Fortryd (${left})`; msg(`Sender til ${ra.to.map(label).join(", ")} om et øjeblik…`, "ask");
      timer = setInterval(() => {
        left -= 1;
        if (left > 0) { if (q("#mxcSend")) q("#mxcSend").textContent = `Fortryd (${left})`; return; }
        clearInterval(timer); timer = null; ta.readOnly = false; deliver(false);
      }, 1000);
    };
    if (q("#mxcDraft")) q("#mxcDraft").onclick = () => { if (!timer && ready()) deliver(true); };
    q("#mxcWrite").onclick = () => write(q("#mxcAsk").value.trim());
    q("#mxcAsk").onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); q("#mxcWrite").click(); } };
    $$("[data-re]", box).forEach((b) => (b.onclick = () => (b.dataset.re === "igen" ? write(lastAsk || q("#mxcAsk").value.trim()) : ai(A.rewritePrompt(b.dataset.re, stripSig(ta.value), aiOpts()), "Teksten er rettet."))));
    q("#mxcUndo").onclick = () => { if (prev != null) { setText(prev); prev = null; q("#mxcUndo").hidden = true; msg("Fortrudt."); } };
    q("#mxcClose").onclick = close;
    q("#mxcBig").onclick = () => { const t = ta.value; delete drafts[key]; ta.value = ""; close(); openComposer(replyOpts({ mode, to: ra.to, cc: ra.cc, text: t })); };
    ta.oninput = () => { if (ta.value.trim()) drafts[key] = { text: ta.value, mode }; else delete drafts[key]; grow(); q("#mxcRe").hidden = !ta.value.trim(); if (!timer && !working) msg(""); };
    ta.onkeydown = (e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); q("#mxcSend").click(); } };
    setText(start);
    if (jd && start === jd.text) msg("Jarvis har allerede skrevet et udkast til denne mail. Ret det, eller tryk Send.");
    box.scrollIntoView({ block: "nearest", behavior: "smooth" });
    if (autoWrite && !start.trim()) write("");
    else { if (autoWrite) msg("Der står allerede et svar. Tryk “Prøv igen” for et nyt."); ta.focus({ preventScroll: true }); }
  };

  const act = {
    reply: () => openReply("reply"),
    replyAll: () => openReply("replyAll"),
    jarvis: () => openReply("reply", { write: true }),
    forward: () => openComposer({ mode: "forward", original: lastMsg, subject: A.forwardSubject(m.subject), fromAccount: source, attachments: [], onDone: () => load(true) }),
    quick: () => quickReplies(lastMsg, (text) => openReply("reply", { text })),
    sum: () => summarize(m),
    handle: () => { nav("chat"); dispatchEvent(new CustomEvent("jarvis:ask", { detail: A.handlePrompt({ ...lastMsg, account: m.account, key }) })); },
    task: () => {
      state.tasks.unshift({ id: newId(), title: `Svar ${sender}: ${m.subject || ""}`.slice(0, 200), priority: 2, due: null, done: false, createdAt: Date.now(), mail: key });
      save("tasks"); toast("Lagt i Opgaver"); menu.hidden = true;
    },
    copy: async () => { menu.hidden = true; try { await navigator.clipboard.writeText(lastMsg.text || lastMsg.message || ""); toast("Teksten er kopieret"); } catch { toast("Kunne ikke kopiere"); } },
  };
  $$("[data-act]", r).forEach((b) => (b.onclick = () => { menu.hidden = true; more.setAttribute("aria-expanded", "false"); act[b.dataset.act](); }));
  r.scrollTop = 0;
  if (drafts[key]?.text) openReply(drafts[key].mode || "reply");
  else if (want.draft) { openReply("reply", { text: A.withSignature(want.draft, state.settings.mailSignature || "") }); toast("Jarvis har skrevet et udkast – ret det, eller tryk Send", 4500); }
  else if (want.act === "reply") act.jarvis();
}

// ------------------------------------------------------------------ HTML-mails i en lukket ramme
const MAIL_CSS = `html,body{margin:0;background:#fff;color:#1f2328;height:auto!important;min-height:0!important;max-height:none!important}body{padding:16px;font:15px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;overflow-wrap:break-word;-webkit-text-size-adjust:100%}
img{max-width:100%;height:auto}table{max-width:100%}pre{white-space:pre-wrap}a{color:#0b63ce}
.gmail_quote,blockquote.gmail_quote,blockquote[type=cite],#appendonsend,div[id^=divRplyFwdMsg],div[id^=divRplyFwdMsg]~*{display:none}
body.q .gmail_quote,body.q blockquote,body.q #appendonsend,body.q div[id^=divRplyFwdMsg],body.q div[id^=divRplyFwdMsg]~*{display:revert}`;

/** Mailens egen HTML i en iframe uden scripts, formularer og plugins. Links åbner i en ny fane. Højden følger indholdet,
 *  og en for bred mail (typisk 600-700 px nyhedsbreve) skaleres ned, så den passer på telefonen. */
function mountHtml(el, html) {
  const f = document.createElement("iframe");
  f.className = "mx-frame"; f.title = "Mailens indhold";
  f.setAttribute("sandbox", "allow-same-origin allow-popups allow-popups-to-escape-sandbox");
  f.setAttribute("referrerpolicy", "no-referrer");
  f.srcdoc = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<meta http-equiv="Content-Security-Policy" content="script-src 'none'; object-src 'none'; frame-src 'none'; form-action 'none'; base-uri 'none'">
<base target="_blank"><style>${MAIL_CSS}</style></head><body>${fixedHeights(html)}</body></html>`;
  el.appendChild(f);
  const hasQuote = /gmail_quote|blockquote|divRplyFwdMsg|appendonsend/i.test(html);
  let grows = 0, since = 0, ro = null, queued = false;
  const fit = (fromObserver) => {
    const d = f.contentDocument; if (!d?.body) return;
    d.body.style.zoom = "";
    const w = f.clientWidth || el.clientWidth, sw = d.documentElement.scrollWidth;
    if (sw > w + 4 && w > 0) d.body.style.zoom = String(Math.max(0.4, w / sw));
    const now = parseFloat(f.style.height) || 0;
    const h = Math.min(Math.ceil(d.documentElement.scrollHeight) + 2, 20000);
    if (Math.abs(h - now) <= 2) return;
    // Mails med "100 % høj"-layout vokser med rammen: stop, når højden bliver ved med at stige af sig selv.
    if (fromObserver === true && h > now) {
      const t = performance.now();
      if (t - since > 2000) { since = t; grows = 0; }
      if (++grows > 6) { ro?.disconnect(); ro = null; return; }
    }
    f.style.height = h + "px";
  };
  const queue = () => { if (queued) return; queued = true; requestAnimationFrame(() => { queued = false; fit(true); }); };
  if (hasQuote) {
    const b = document.createElement("button");
    b.type = "button"; b.className = "mx-qbtn"; b.textContent = "···"; b.title = "Vis citeret tekst";
    b.onclick = () => { const d = f.contentDocument; d?.body.classList.toggle("q"); fit(); };
    el.appendChild(b);
  }
  f.addEventListener("load", () => {
    fit();
    const d = f.contentDocument;
    d?.addEventListener("load", () => fit(), true);           // billeder, der indlæses senere
    try { ro = new ResizeObserver(queue); ro.observe(d.body); } catch {}
    setTimeout(() => fit(), 400); setTimeout(() => fit(), 1500);
  });
}

/** Højder i vh/100 % får mailen til at vokse med rammen – gør dem automatiske. */
export function fixedHeights(html) {
  return String(html || "")
    .replace(/((?:min-|max-)?height)\s*:\s*[\d.]+\s*(?:vh|dvh|svh|lvh|%)/gi, "$1:auto")
    .replace(/(<(?:table|td|div|body|html|center)\b[^>]*?)\sheight\s*=\s*["']?100%["']?/gi, "$1");
}

async function openAttachment(source, msgId, a, btn) {
  if (!a?.id) return toast("Bilaget kan ikke hentes herfra – åbn mailen i Gmail");
  btn.disabled = true;
  try {
    const { backendUrl, token } = await import("./account.js");
    const res = await fetch(`${backendUrl()}/api/hub/attachment?${new URLSearchParams({ source, msg: msgId, id: a.id, name: a.filename })}`,
      { headers: { Authorization: "Bearer " + token() }, credentials: "omit" });
    if (!res.ok) throw new Error(res.status === 404 ? "Bilaget findes ikke længere" : `Kunne ikke hente bilaget (${res.status})`);
    const url = URL.createObjectURL(await res.blob());
    const w = window.open(url, "_blank", "noopener");
    if (!w) { const l = document.createElement("a"); l.href = url; l.download = a.filename; l.click(); }
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  } catch (e) { toast(e.message || "Kunne ikke hente bilaget"); }
  finally { btn.disabled = false; }
}

async function quickReplies(m, useReply) {
  const box = $("#mxAssist");
  box.innerHTML = `<div class="mx-assist busy">✦ Jarvis finder på svar…</div>`;
  try {
    const list = A.parseQuickReplies(await generate(A.quickRepliesPrompt(m, aiOpts()), { temperature: 0.7, max_tokens: 900, json: true }));
    if (!list.length) throw new Error("Jarvis kom ikke med forslag – prøv igen");
    box.innerHTML = `<div class="mx-assist"><b>Hurtigsvar</b> <small class="muted">tryk for at åbne, rette og sende</small>
      <div class="mx-qr">${list.map((x, i) => `<button type="button" class="mx-qr-i" data-qr="${i}"><b>${esc(x.label)}</b><span>${esc(x.text.slice(0, 180))}${x.text.length > 180 ? "…" : ""}</span></button>`).join("")}</div></div>`;
    $$("[data-qr]", box).forEach((b) => (b.onclick = () => { useReply(A.withSignature(list[+b.dataset.qr].text, state.settings.mailSignature || "")); box.innerHTML = ""; }));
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
