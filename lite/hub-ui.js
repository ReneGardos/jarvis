// Siden "Indbakke": alle mailkonti og alle kalendere samlet ét sted (læsning). Data: /api/hub/*.
import { $$, esc, toast } from "./core.js";
import { api, isConnected } from "./account.js";
import { ic } from "./icons.js";
import { accountChips, agendaDays, filterMail, mailWhen } from "./hub.js";
import { openComposer } from "./email-ui.js";

const ask = (text) => dispatchEvent(new CustomEvent("jarvis:ask", { detail: text }));
let ui = { tab: "mail", source: "", unread: false, q: "" };
let cache = { inbox: null, agenda: null, at: 0 };

export async function renderHub(mount, { go }) {
  if (!isConnected()) {
    mount.innerHTML = `<div class="hub-page"><h2>Indbakke</h2><div class="card"><p>Log ind på din Jarvis-konto for at samle dine mails og kalendere her.</p>
      <button class="btn" type="button" id="hubLogin">Log ind</button></div></div>`;
    mount.querySelector("#hubLogin").onclick = () => go("account");
    return;
  }
  const draw = () => {
    if (!mount.isConnected) return;
    mount.innerHTML = `<div class="hub-page">
      <div class="hub-head"><h2>Indbakke</h2>
        <div class="segment hub-tabs" role="tablist"><button role="tab" data-tab-h="mail" class="${ui.tab === "mail" ? "on" : ""}">${ic("mail", 15)} Mail</button>
        <button role="tab" data-tab-h="kal" class="${ui.tab === "kal" ? "on" : ""}">${ic("calendar", 15)} Kalender</button></div></div>
      <div id="hubBody">${ui.tab === "mail" ? mailHTML() : calHTML()}</div></div>`;
    $$("[data-tab-h]", mount).forEach((b) => (b.onclick = () => { ui.tab = b.dataset.tabH; draw(); load(); }));
    wire();
  };
  const mailHTML = () => {
    const d = cache.inbox;
    if (!d) return `<div class="muted hub-loading">Henter mail fra alle dine konti…</div>`;
    if (!d.accounts.length) return emptyHTML("Ingen mailkonti er forbundet endnu.", "Tilføj Google-konto eller anden mail under Forbindelser.");
    const chips = accountChips(d.accounts, d.messages);
    const list = filterMail(d.messages, ui);
    const errs = d.accounts.filter((a) => a.error);
    return `<div class="hub-bar">
        <div class="hub-chips">${chips.map((c) => `<button type="button" class="chip ${ui.source === c.source ? "on" : ""} ${c.error ? "bad" : ""}" data-src="${esc(c.source)}" title="${esc(c.error)}">${esc(c.label)}${c.unread ? ` <b>${c.unread}</b>` : ""}</button>`).join("")}</div>
        <div class="row hub-tools"><input type="search" id="hubQ" placeholder="Søg i alle konti" value="${esc(ui.q)}" aria-label="Søg i mail"/>
          <label class="chip-check"><input type="checkbox" id="hubUnread" ${ui.unread ? "checked" : ""}/> Kun ulæste</label></div></div>
      ${errs.length ? `<div class="warnbox hub-err">${errs.map((a) => `${esc(a.account)}: ${esc(a.error)}`).join("<br>")}</div>` : ""}
      <ul class="hub-list">${list.map((m) => `<li><button type="button" class="hub-mail ${m.unread ? "unread" : ""}" data-open="${esc(m.source)}|${esc(m.uid)}">
          <span class="hub-from">${esc(m.from_name || m.from || "Ukendt")}</span><span class="hub-when">${esc(mailWhen(m.date))}</span>
          <span class="hub-subj">${esc(m.subject)}${m.count > 1 ? ` <small>(${m.count})</small>` : ""}</span>
          <span class="hub-acct">${esc(m.account)}${m.snippet ? ` · ${esc(m.snippet)}` : ""}</span></button></li>`).join("") || `<li class="muted hub-none">Ingen mails${ui.unread ? " ulæste" : ""}${ui.q ? " der matcher" : ""}.</li>`}</ul>
      <div class="row hub-foot"><button class="btn sm" type="button" id="hubNew">${ic("mail", 15)} Ny mail</button><button class="btn sub sm" type="button" id="hubSum">${ic("spark", 15)} Hvad er vigtigt?</button><button class="btn ghost sm" type="button" id="hubReload">Opdatér</button><button class="btn ghost sm" type="button" data-go="forbindelser">Konti</button></div>`;
  };
  const calHTML = () => {
    const d = cache.agenda;
    if (!d) return `<div class="muted hub-loading">Henter dine kalendere…</div>`;
    const days = agendaDays(d.events);
    const errs = (d.calendars || []).filter((c) => c.error);
    const none = !(d.calendars || []).length && !d.events.length;
    if (none) return emptyHTML("Ingen kalendere er forbundet endnu.", "Tilføj en Google-konto under Forbindelser – så kommer kalenderen med.");
    return `${errs.length ? `<div class="warnbox hub-err">${errs.map((c) => `${esc(c.account)}: ${esc(c.error)}`).join("<br>")}</div>` : ""}
      ${days.map((g) => `<section class="hub-day"><h3>${esc(g.label)}</h3><ul>${g.items.map((e) => `<li class="hub-ev ${e.now ? "now" : ""}">
          <span class="hub-time">${esc(e.time)}</span><span class="hub-ev-body"><b>${esc(e.title)}</b>${e.location ? `<small>${esc(e.location)}</small>` : ""}${e.account ? `<small class="muted">${esc(e.account)}</small>` : ""}</span>
          ${e.url ? `<a class="btn ghost sm" href="${esc(e.url)}" target="_blank" rel="noopener">Åbn</a>` : ""}</li>`).join("")}</ul></section>`).join("") || `<p class="muted">Ingen aftaler de næste 7 dage.</p>`}
      <div class="row hub-foot"><button class="btn sub sm" type="button" id="hubDay">${ic("spark", 15)} Planlæg min dag</button><button class="btn ghost sm" type="button" id="hubReload">Opdatér</button></div>`;
  };
  const emptyHTML = (title, sub) => `<div class="card hub-empty"><p><b>${esc(title)}</b></p><p class="muted">${esc(sub)}</p>
      <button class="btn" type="button" data-go="forbindelser">${ic("bolt", 16)} Gå til Forbindelser</button></div>`;
  const wire = () => {
    $$("[data-go]", mount).forEach((b) => (b.onclick = () => go(b.dataset.go)));
    $$("[data-src]", mount).forEach((b) => (b.onclick = () => { ui.source = b.dataset.src; draw(); }));
    const unread = mount.querySelector("#hubUnread"); if (unread) unread.onchange = () => { ui.unread = unread.checked; draw(); };
    const q = mount.querySelector("#hubQ");
    if (q) q.onkeydown = (e) => { if (e.key === "Enter") { ui.q = q.value.trim(); cache.inbox = null; draw(); load(true); } };
    const rl = mount.querySelector("#hubReload"); if (rl) rl.onclick = () => { cache[ui.tab === "mail" ? "inbox" : "agenda"] = null; draw(); load(true); };
    const nw = mount.querySelector("#hubNew"); if (nw) nw.onclick = () => openComposer({});
    const sum = mount.querySelector("#hubSum"); if (sum) sum.onclick = () => { go("chat"); ask("Gå mine mails igennem fra alle konti: hvad er vigtigt, hvad skal besvares, og er der regninger eller Digital Post?"); };
    const day = mount.querySelector("#hubDay"); if (day) day.onclick = () => { go("chat"); ask("Se på mine aftaler i dag og i morgen fra alle kalendere og mine opgaver. Hvordan skal jeg planlægge dagen?"); };
    $$("[data-open]", mount).forEach((b) => (b.onclick = () => openMail(...b.dataset.open.split("|"))));
  };
  const openMail = async (source, uid) => {
    const body = mount.querySelector("#hubBody");
    body.innerHTML = `<div class="muted hub-loading">Åbner…</div>`;
    try {
      const m = await api(`/api/hub/message?source=${encodeURIComponent(source)}&uid=${encodeURIComponent(uid)}`);
      const item = cache.inbox?.messages.find((x) => x.source === source && x.uid === uid);
      if (item) item.unread = false;
      body.innerHTML = `<article class="hub-read">
        <button class="btn ghost sm" type="button" id="hubBack">← Tilbage</button>
        <h3>${esc(m.subject || item?.subject || "(intet emne)")}</h3>
        <p class="muted">${esc(m.from_name || m.from || item?.from || "")}${m.from && m.from_name ? ` &lt;${esc(m.from)}&gt;` : ""} · ${esc(m.account || "")}${m.date ? " · " + esc(new Date(m.date).toLocaleString("da-DK", { dateStyle: "medium", timeStyle: "short" })) : ""}</p>
        <div class="hub-text">${esc(String(m.message || m.text || "").slice(0, 20000))}</div>
        <div class="row hub-foot"><button class="btn sm" type="button" id="hubAnswer">${ic("mail", 15)} Svar</button><button class="btn sub sm" type="button" id="hubReply">${ic("spark", 15)} Lav et svar</button>
          ${m.url || item?.url ? `<a class="btn ghost sm" href="${esc(m.url || item.url)}" target="_blank" rel="noopener">Åbn i Gmail</a>` : ""}</div></article>`;
      body.querySelector("#hubBack").onclick = () => draw();
      const subj = m.subject || item?.subject || "";
      body.querySelector("#hubAnswer").onclick = () => openComposer({ to: [m.from || item?.from].filter(Boolean), replyUid: `${source}|${uid}`, title: "Svar",
        subject: /^\s*(re|sv|aw)\s*:/i.test(subj) ? subj : `Sv: ${subj}`, fromAccount: source, mode: "reply",
        original: { ...m, subject: subj, message: (m.thread || []).at(-1)?.text || m.message || m.text } });
      body.querySelector("#hubReply").onclick = () => { go("chat"); ask(`Lav et kort svar-udkast på denne mail (til ${m.account}). Send intet – jeg retter og sender selv.\n\nFra: ${m.from_name || ""} <${m.from || ""}>\nEmne: ${m.subject || ""}\n\n${String(m.message || m.text || "").slice(0, 4000)}`); };
    } catch (e) { toast(e.message || "Kunne ikke åbne mailen", 6000); draw(); }
  };
  const load = async (force = false) => {
    const fresh = Date.now() - cache.at < 60000 && !force;
    try {
      if (ui.tab === "mail" && (!cache.inbox || !fresh)) {
        cache.inbox = await api(`/api/hub/inbox?limit=40${ui.q ? "&q=" + encodeURIComponent(ui.q) : ""}`, { timeoutMs: 40000 });
        cache.at = Date.now();
      }
      if (ui.tab === "kal" && (!cache.agenda || !fresh)) {
        cache.agenda = await api("/api/hub/agenda?days=7", { timeoutMs: 40000 });
        cache.at = Date.now();
      }
    } catch (e) {
      const body = mount.querySelector("#hubBody");
      if (body) body.innerHTML = `<div class="warnbox">Kunne ikke hente: ${esc(e.message || "ukendt fejl")}</div><button class="btn sm" type="button" id="hubRetry">Prøv igen</button>`;
      mount.querySelector("#hubRetry")?.addEventListener("click", () => load(true));
      return;
    }
    draw();
  };
  draw();
  load();
}
