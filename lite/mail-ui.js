// Mail: forbind din mailkonto med en app-adgangskode, læs indbakken, og få Jarvis til at foreslå svar.
// Intet sendes uden at du trykker Send og bekræfter.
import { $, $$, esc, toast } from "./core.js";
import { ApiError, isConnected, mail } from "./account.js";
import { prefillReply } from "./reply.js";
import { openComposer } from "./email-ui.js";
import { ic } from "./icons.js";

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

let host, nav, unreadOnly = false, query = "";

export function renderMail(mount, { go }) {
  host = mount; nav = go;
  host.innerHTML = `<h2>Mail</h2><div id="mBody"><div class="muted">Henter…</div></div>`;
  if (!isConnected()) {
    $("#mBody").innerHTML = `<div class="card"><p>Mail går gennem din Jarvis-konto.</p><button class="btn sm" id="toAcc" type="button">Log ind</button></div>`;
    $("#toAcc").onclick = () => go("account");
    return;
  }
  // Hovedkonto (IMAP) – ellers de forbundne konti (Gmail via Google, Outlook, ekstra IMAP) gennem den fælles mailtjeneste
  mail.account().then(async (a) => {
    if (a.connected) return inbox(a);
    const list = await mail.accounts().catch(() => []);
    return list.length ? inbox({ email: list.map((x) => x.address).join(" · "), hub: true }) : setup();
  }).catch((e) => { $("#mBody").innerHTML = `<div class="warnbox">${esc(e.message)}</div>`; });
}

function setup() { mailSetupForm($("#mBody"), (a) => inbox(a)); }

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

async function inbox(acc) {
  const body = $("#mBody");
  body.innerHTML = `
    <div class="row" style="justify-content:space-between;align-items:center;margin-bottom:10px;gap:8px;flex-wrap:wrap">
      <span class="muted">${esc(acc.email)}</span>
      <span class="row" style="gap:6px"><button class="btn sm" id="mNew" type="button">${ic("mail", 15)} Ny mail</button>
      ${acc.hub ? "" : `<button class="btn ghost sm" id="mOff" type="button">Afbryd forbindelse</button>`}</span></div>
    <form class="row" id="mSearch" style="gap:8px;margin-bottom:10px">
      <input id="mQ" placeholder="Søg i afsender eller emne" value="${esc(query)}" style="flex:1"/>
      <label class="switch"><input type="checkbox" id="mUnread" ${unreadOnly ? "checked" : ""}/> Kun ulæste</label>
      <button class="btn sub sm" type="submit">Søg</button></form>
    <div class="card" style="padding:4px 16px" id="mList"><div class="muted" style="padding:12px 0">Henter indbakken…</div></div>
    <div id="mRead"></div>`;
  $("#mNew").onclick = () => openComposer({});
  if ($("#mOff")) $("#mOff").onclick = async () => {
    if (!confirm("Afbryd forbindelsen til din mail? Adgangskoden slettes fra Jarvis.")) return;
    try { await mail.disconnect(); toast("Afbrudt"); setup(); } catch (e) { toast(e.message); }
  };
  $("#mSearch").onsubmit = (e) => { e.preventDefault(); query = $("#mQ").value.trim(); unreadOnly = $("#mUnread").checked; inbox(acc); };
  let list;
  try { list = await mail.inbox(query, unreadOnly); }
  catch (e) { $("#mList").innerHTML = `<div class="warnbox">${esc(e.message)}</div>`; return; }
  $("#mList").innerHTML = list.length ? list.map((m) => `
    <button class="item mail-row ${m.unread ? "unread" : ""}" data-uid="${esc(m.uid)}" type="button">
      <div class="body"><b>${esc(m.from_name || m.from)}</b><div class="sub">${esc(m.subject)}</div></div>
      <time class="muted">${esc(when(m.date))}</time></button>`).join("") : `<div class="empty">Ingen mails${unreadOnly ? " uden at være læst" : ""}.</div>`;
  $$("[data-uid]", host).forEach((b) => (b.onclick = () => read(b.dataset.uid)));
}

async function read(uid) {
  const el = $("#mRead");
  el.innerHTML = `<div class="muted">Åbner…</div>`;
  let m;
  try { m = await mail.message(uid); } catch (e) { el.innerHTML = `<div class="warnbox">${esc(e.message)}</div>`; return; }
  el.innerHTML = `<article class="card mail-read">
    <div class="sub">Fra <b>${esc(m.from_name || m.from)}</b> &lt;${esc(m.from)}&gt; · ${esc(when(m.date))}</div>
    <h3>${esc(m.subject)}</h3>
    <div class="mail-text">${esc(m.message || m.text).replace(/\n/g, "<br>")}</div>
    ${m.attachments?.length ? `<div class="muted">Vedhæftet: ${esc(m.attachments.join(", "))}</div>` : ""}
    <div class="row" style="gap:8px;margin-top:12px;flex-wrap:wrap"><button class="btn" id="mReply" type="button">Svar med Jarvis</button>
      <button class="btn sub" id="mAnswer" type="button">Svar selv</button></div>
  </article>`;
  $("#mAnswer").onclick = () => openComposer({ to: [m.from], subject: /^\s*(re|sv|aw)\s*:/i.test(m.subject || "") ? m.subject : `Sv: ${m.subject || ""}`, replyUid: m.uid, title: "Svar" });
  $("#mReply").onclick = () => { prefillReply(m.message || m.text, { uid: m.uid, to: m.from, subject: m.subject, from: m.from_name || m.from }); nav("reply"); };
  el.scrollIntoView({ behavior: "smooth", block: "start" });
}
