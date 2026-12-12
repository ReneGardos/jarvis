// Svar-assistent: indsæt (eller del) en besked fra SMS, Messenger, mail … og få tre svarforslag i din egen stil.
// Jarvis kan ikke læse andre apps' beskeder på iPhone (Apple tillader det ikke) – derfor deler du beskeden ind,
// via Del-menuen, udklipsholderen eller ved at indsætte den. Svaret kopieres eller åbnes direkte i SMS/Mail.
import { $, $$, esc, generate, save, searchMemories, state, toast } from "./core.js";
import { devices as devApi } from "./account.js";
import { openComposer } from "./email-ui.js";
import { buildThreadPrompt, guessMe, myLines, parseThread, parseThreadAnswer, threadFromMac } from "./forbind.js";

export const TONES = {
  venlig: "venlig og imødekommende",
  kort: "meget kort – én til to sætninger",
  professionel: "professionel og høflig, som en håndværksvirksomhed skriver til en kunde",
  ja: "et klart ja / en bekræftelse",
  nej: "et høfligt nej med en kort begrundelse",
  udsæt: "et høfligt svar der udskyder og foreslår et nyt tidspunkt",
};
export const CHANNELS = { sms: "SMS/Messenger", mail: "e-mail", social: "kommentar på sociale medier" };
const MAX_EXAMPLES = 8;

/** Bygger prompten. Ren funktion (testes). */
export function buildReplyPrompt({ message, from = "", intent = "", tone = "venlig", channel = "sms", examples = [], facts = [], name = "" }) {
  const sys = [
    "Du skriver svarforslag på dansk på vegne af brugeren" + (name ? ` (${name})` : "") + ".",
    `Tone: ${TONES[tone] || TONES.venlig}. Kanal: ${CHANNELS[channel] || CHANNELS.sms}.`,
    channel === "mail" ? "Skriv med hilsen og afslutning, men uden emnelinje." : "Ingen hilsen-formalia; skriv som en rigtig besked.",
    "Opfind aldrig priser, datoer, aftaler eller løfter som brugeren ikke har nævnt. Mangler noget, så hold svaret åbent eller spørg.",
    "Svar KUN med JSON: {\"replies\": [\"…\", \"…\", \"…\"]} – tre forskellige forslag, kortest først.",
  ];
  if (examples.length) sys.push("Sådan plejer brugeren at skrive (efterlign stil og længde, ikke indhold):\n" + examples.slice(-MAX_EXAMPLES).map((e) => `- ${e.slice(0, 240)}`).join("\n"));
  if (facts.length) sys.push("Fakta du må bruge hvis relevant:\n" + facts.slice(0, 4).map((f) => `- ${f.slice(0, 200)}`).join("\n"));
  const user = [`Besked${from ? ` fra ${from}` : ""}:\n"""${String(message).slice(0, 4000)}"""`];
  if (intent.trim()) user.push(`Det vil jeg svare (indhold): ${intent.trim().slice(0, 600)}`);
  return [{ role: "system", content: sys.join("\n") }, { role: "user", content: user.join("\n\n") }];
}

/** Får forslag ud af modellens svar: JSON, ellers nummereret liste, ellers hele teksten. Ren funktion. */
export function parseReplies(text) {
  const t = String(text || "").trim();
  const m = t.match(/\{[\s\S]*\}/);
  if (m) {
    try {
      const j = JSON.parse(m[0]);
      const r = (j.replies || j.svar || []).map((x) => String(x).trim()).filter(Boolean);
      if (r.length) return r.slice(0, 3);
    } catch {}
  }
  const list = t.split(/\n(?=\s*(?:\d+[.)]|[-•]))/).map((x) => x.replace(/^\s*(?:\d+[.)]|[-•])\s*/, "").replace(/^"|"$/g, "").trim()).filter(Boolean);
  if (list.length > 1) return list.slice(0, 3);
  return t ? [t.replace(/^"|"$/g, "")] : [];
}

/** Husk de svar du faktisk bruger, så forslagene ligner dig mere og mere. */
export function rememberExample(list, text) {
  const t = String(text || "").trim();
  if (!t) return list;
  const next = (list || []).filter((x) => x !== t);
  next.push(t.slice(0, 400));
  return next.slice(-MAX_EXAMPLES);
}

export const smsLink = (body) => `sms:&body=${encodeURIComponent(body)}`;
export const mailLink = (body) => `mailto:?body=${encodeURIComponent(body)}`;

let pending = "", pendingMeta = null, meta = null;
/** Andre dele af appen (Del-menu, Siri, widget, Mail) kan lægge en besked klar, før siden vises.
 *  meta = { uid, to, subject, from } når beskeden er en mail, så svaret kan sendes direkte. */
export function prefillReply(text, m = null) { pending = String(text || "").slice(0, 4000); pendingMeta = m; }

const MODE_SEG = (m) => `<div class="segment r-mode" role="tablist" aria-label="Hvad vil du svare på">
  <button type="button" data-mode="one" class="${m === "one" ? "on" : ""}" role="tab" aria-selected="${m === "one"}">Én besked</button>
  <button type="button" data-mode="thread" class="${m === "thread" ? "on" : ""}" role="tab" aria-selected="${m === "thread"}">Hele samtalen</button></div>`;
const wireMode = (mount) => $$(".r-mode [data-mode]", mount).forEach((b) => (b.onclick = () => {
  state.settings.replyMode = b.dataset.mode; save("settings");
  b.dataset.mode === "thread" ? renderThread(mount) : renderReply(mount, { forceOne: true });
}));

export function renderReply(mount, { forceOne = false } = {}) {
  const s = state.settings;
  // En delt tekst med flere afsendere ("Navn: …") er en hel samtale → gå direkte til samtale-visningen.
  if (!forceOne && !pendingMeta && (pending ? parseThread(pending).people.length >= 2 : s.replyMode === "thread")) return renderThread(mount);
  const tone = s.replyTone || "venlig", channel = s.replyChannel || "sms";
  mount.innerHTML = `
    <h2>Svar på en besked</h2>
    ${MODE_SEG("one")}
    <p class="muted">Del en besked til Jarvis fra SMS, Messenger eller Mail – eller indsæt den her – og få tre svar i din stil.</p>
    <form class="card reply-form" id="rForm">
      <label>Beskeden du har fået
        <textarea id="rMsg" rows="5" maxlength="4000" required placeholder="Fx: Hej, kan I komme og se på taget i næste uge?">${esc(pending)}</textarea></label>
      <div class="row"><button class="btn ghost sm" type="button" id="rPaste">Indsæt fra udklipsholder</button>
        <input id="rFrom" placeholder="Fra (valgfrit)" maxlength="60"/></div>
      <label>Hvad vil du svare? <small class="muted">(valgfrit – fx “ja, men først torsdag”)</small>
        <input id="rIntent" maxlength="600"/></label>
      <div class="chips" role="radiogroup" aria-label="Tone">${Object.keys(TONES).map((k) => `<button type="button" class="chip ${k === tone ? "on" : ""}" data-tone="${k}" role="radio" aria-checked="${k === tone}">${{ venlig: "Venlig", kort: "Kort", professionel: "Professionel", ja: "Sig ja", nej: "Sig nej", udsæt: "Udsæt" }[k]}</button>`).join("")}</div>
      <div class="segment" role="tablist">${Object.entries({ sms: "SMS", mail: "Mail", social: "Socialt" }).map(([k, v]) => `<button type="button" data-ch="${k}" class="${k === channel ? "on" : ""}">${v}</button>`).join("")}</div>
      <button class="btn" type="submit" id="rGo">Lav svar</button>
    </form>
    <div id="rOut"></div>`;
  wireMode(mount);
  pending = ""; meta = pendingMeta; pendingMeta = null;
  let curTone = tone, curCh = meta ? "mail" : channel;
  if (meta) {
    $("#rFrom").value = meta.from || "";
    $$("[data-ch]", mount).forEach((x) => x.classList.toggle("on", x.dataset.ch === "mail"));
    mount.querySelector("h2").insertAdjacentHTML("afterend", `<div class="okbox">Svar på mail fra <b>${esc(meta.from || meta.to)}</b>: ${esc(meta.subject || "")}</div>`);
  }
  $$("[data-tone]", mount).forEach((b) => (b.onclick = () => { curTone = b.dataset.tone; $$("[data-tone]", mount).forEach((x) => { x.classList.toggle("on", x === b); x.setAttribute("aria-checked", x === b); }); }));
  $$("[data-ch]", mount).forEach((b) => (b.onclick = () => { curCh = b.dataset.ch; $$("[data-ch]", mount).forEach((x) => x.classList.toggle("on", x === b)); }));
  $("#rPaste").onclick = async () => {
    try { const t = await navigator.clipboard.readText(); if (t) $("#rMsg").value = t.slice(0, 4000); else toast("Udklipsholderen er tom"); }
    catch { toast("Tryk og hold i feltet og vælg Indsæt"); }
  };
  $("#rForm").onsubmit = async (e) => {
    e.preventDefault();
    const message = $("#rMsg").value.trim();
    if (!message) return;
    s.replyTone = curTone; s.replyChannel = curCh; save("settings");
    const btn = $("#rGo"); btn.disabled = true; btn.textContent = "Skriver…";
    $("#rOut").innerHTML = `<div class="muted">Jarvis skriver forslag…</div>`;
    try {
      const facts = (searchMemories(message, 4) || []).map((m) => m.text || m.content || "").filter(Boolean);
      const msgs = buildReplyPrompt({ message, from: $("#rFrom").value.trim(), intent: $("#rIntent").value, tone: curTone,
        channel: curCh, examples: s.replyExamples || [], facts, name: s.userName || "" });
      const replies = parseReplies(await generate(msgs, { temperature: 0.7, max_tokens: 700, json: true }));
      if (!replies.length) throw new Error("Ingen forslag kom tilbage");
      showReplies(replies, curCh);
    } catch (err) {
      $("#rOut").innerHTML = `<div class="warnbox">Kunne ikke lave forslag: ${esc(err.message || String(err))}</div>`;
    } finally { btn.disabled = false; btn.textContent = "Lav svar"; }
  };
}

function showReplies(replies, channel) {
  const out = $("#rOut");
  out.innerHTML = `<h3>Forslag</h3>${replies.map((r, i) => `
    <article class="card reply-card">
      <textarea class="reply-text" data-i="${i}" rows="${Math.min(8, Math.max(2, Math.ceil(r.length / 48)))}">${esc(r)}</textarea>
      <div class="row">
        <button class="btn sm" data-copy="${i}" type="button">Kopiér</button>
        ${navigator.share ? `<button class="btn sub sm" data-share="${i}" type="button">Del</button>` : ""}
${meta?.uid ? `<button class="btn sm" data-send="${i}" type="button">Send svar</button>` : `
        <a class="btn ghost sm" data-open="${i}" href="#">${channel === "mail" ? "Åbn i Mail" : "Åbn i Beskeder"}</a>`}
      </div>
    </article>`).join("")}
    <p class="muted" style="font-size:12px">Du kan rette i forslaget før du kopierer. De svar du bruger, husker Jarvis lokalt, så stilen ligner dig mere.</p>`;
  const text = (i) => $(`.reply-text[data-i="${i}"]`, out).value.trim();
  const used = (t) => { state.settings.replyExamples = rememberExample(state.settings.replyExamples, t); save("settings"); };
  $$("[data-copy]", out).forEach((b) => (b.onclick = async () => {
    const t = text(b.dataset.copy);
    try { await navigator.clipboard.writeText(t); toast("Kopieret – sæt ind i din besked"); } catch { toast("Markér teksten og kopiér"); }
    used(t);
  }));
  $$("[data-share]", out).forEach((b) => (b.onclick = async () => { const t = text(b.dataset.share); try { await navigator.share({ text: t }); used(t); } catch {} }));
  // Svaret åbnes i den fælles mail-skriver (afsender, CC/BCC, ret teksten) – Send kræver dér et ekstra "Ja, send".
  $$("[data-send]", out).forEach((b) => (b.onclick = async () => {
    const t = text(b.dataset.send);
    const r = await openComposer({ to: [meta.to], subject: meta.subject ? (/^\s*(re|sv|aw)\s*:/i.test(meta.subject) ? meta.subject : `Sv: ${meta.subject}`) : "",
      text: t, replyUid: meta.uid, title: "Svar" });
    if (r) { used(t); b.textContent = r.draft ? "Kladde ✓" : "Sendt ✓"; b.disabled = true; }
  }));
  $$("[data-open]", out).forEach((a) => (a.onclick = (e) => { e.preventDefault(); const t = text(a.dataset.open); used(t); location.href = channel === "mail" ? mailLink(t) : smsLink(t); }));
}

// ---------------- Hele samtalen ----------------
// Indsæt en hel samtale (SMS, Messenger, WhatsApp-eksport) eller hent den fra Mac'ens Beskeder.
// Jarvis laver et resumé, finder det der mangler svar på og giver tre svar – og lærer din stil af dine egne beskeder.
let thread = null, me = "";

export function renderThread(mount) {
  const s = state.settings, tone = s.replyTone || "venlig";
  const start = pending; pending = "";
  mount.innerHTML = `
    <h2>Svar på en samtale</h2>
    ${MODE_SEG("thread")}
    <p class="muted">Indsæt hele samtalen – fx “Navn: besked” linje for linje, eller en WhatsApp-eksport. Har du Jarvis til Mac, kan den hente samtalen fra Beskeder.</p>
    <form class="card reply-form" id="tForm">
      <label>Samtalen
        <textarea id="tTxt" rows="9" maxlength="40000" placeholder="Anne: Hej! Kan du torsdag?&#10;Mig: Ja, efter kl. 14&#10;Anne: Super, hvor mødes vi?">${esc(start)}</textarea></label>
      <div class="row wrap">
        <button class="btn ghost sm" type="button" id="tPaste">Indsæt</button>
        <label class="btn ghost sm file-btn">Vælg fil (.txt)<input type="file" id="tFile" accept=".txt,text/plain" hidden/></label>
      </div>
      <details class="t-mac"><summary>Hent fra Beskeder på Mac'en</summary>
        <div class="row"><input id="tContact" placeholder="Navn eller nummer, fx +4512345678" autocomplete="off"/>
          <button class="btn sub sm" type="button" id="tMac">Hent</button></div></details>
      <div id="tWho"></div>
      <label>Hvad vil du svare? <small class="muted">(valgfrit)</small><input id="tIntent" maxlength="600" placeholder="Fx: ja tak, men først efter kl. 16"/></label>
      <div class="chips" role="radiogroup" aria-label="Tone">${["venlig", "kort", "professionel", "ja", "nej", "udsæt"].map((k) => `<button type="button" class="chip ${k === tone ? "on" : ""}" data-ttone="${k}" role="radio" aria-checked="${k === tone}">${{ venlig: "Venlig", kort: "Kort", professionel: "Professionel", ja: "Sig ja", nej: "Sig nej", udsæt: "Udsæt" }[k]}</button>`).join("")}</div>
      <button class="btn" type="submit" id="tGo">Gennemgå samtalen</button>
    </form>
    <div id="rOut"></div>`;
  wireMode(mount);
  let curTone = tone;
  const txt = $("#tTxt", mount);
  const reparse = () => {
    thread = parseThread(txt.value);
    if (!thread.people.includes(me)) me = guessMe(thread.people, s.profile?.navn || s.userName || "");
    const who = $("#tWho", mount);
    who.innerHTML = thread.people.length >= 2 ? `<div class="t-who"><span class="muted">${thread.msgs.length} beskeder. Hvem er dig?</span>
      <div class="chips">${thread.people.slice(0, 6).map((p) => `<button type="button" class="chip ${p === me ? "on" : ""}" data-me="${esc(p)}">${esc(p)}</button>`).join("")}</div></div>` : "";
    $$("[data-me]", who).forEach((b) => (b.onclick = () => { me = b.dataset.me; reparse(); }));
  };
  txt.addEventListener("input", () => { clearTimeout(txt._t); txt._t = setTimeout(reparse, 300); });
  reparse();
  $$("[data-ttone]", mount).forEach((b) => (b.onclick = () => { curTone = b.dataset.ttone; $$("[data-ttone]", mount).forEach((x) => { x.classList.toggle("on", x === b); x.setAttribute("aria-checked", x === b); }); }));
  $("#tPaste", mount).onclick = async () => {
    try { const t = await navigator.clipboard.readText(); if (t) { txt.value = t.slice(0, 40000); reparse(); } else toast("Udklipsholderen er tom"); }
    catch { toast("Tryk og hold i feltet og vælg Indsæt"); }
  };
  $("#tFile", mount).onchange = async (e) => {
    const f = e.target.files?.[0]; if (!f) return;
    if (f.size > 5e6) return toast("Filen er for stor");
    txt.value = (await f.text()).slice(-40000); reparse();
  };
  $("#tMac", mount).onclick = async (e) => {
    const contact = $("#tContact", mount).value.trim();
    if (!contact) return toast("Skriv navn eller nummer");
    e.target.disabled = true; e.target.textContent = "Henter…";
    try {
      const devs = (await devApi.list()).filter((d) => d.status === "active");
      const d = devs.find((x) => x.online) || devs[0];
      if (!d) throw new Error("Ingen Mac er forbundet – installér Jarvis til Mac (Menu → Computer)");
      const r = await devApi.run(d.id, "sms_read", { limit: 60, contact });
      if (r.status !== "done") throw new Error(r.error || `Mac'en svarede: ${r.status}`);
      const t = threadFromMac(r.result?.messages || [], /\d{6,}/.test(contact) ? "" : contact);
      if (!t.msgs.length) throw new Error("Ingen beskeder fundet med " + contact);
      txt.value = t.msgs.map((m) => `${m.who}: ${m.text.replace(/\n/g, " ")}`).join("\n"); me = "Mig"; reparse();
      (state.settings.forbind ||= {}).macSms = true; save("settings");
    } catch (x) { toast(x.message, 6000); }
    e.target.disabled = false; e.target.textContent = "Hent";
  };
  $("#tForm", mount).onsubmit = async (e) => {
    e.preventDefault();
    reparse();
    if (!thread.msgs.length) return toast("Indsæt en samtale først");
    s.replyTone = curTone; save("settings");
    const btn = $("#tGo", mount); btn.disabled = true; btn.textContent = "Læser samtalen…";
    $("#rOut").innerHTML = `<div class="muted">Jarvis læser samtalen…</div>`;
    try {
      const msgs = buildThreadPrompt({ thread, me, intent: $("#tIntent", mount).value, tone: TONES[curTone] || curTone, examples: s.replyExamples || [], name: s.userName || "" });
      const a = parseThreadAnswer(await generate(msgs, { temperature: 0.6, max_tokens: 1100, json: true }));
      if (!a.replies.length) throw new Error("Ingen forslag kom tilbage");
      // Dine egne beskeder i samtalen gør stilen mere din (kun de seneste, og kun hvis du har valgt hvem du er).
      if (me) { let list = s.replyExamples || []; for (const l of myLines(thread, me).slice(-4)) list = rememberExample(list, l); s.replyExamples = list; save("settings"); }
      showReplies(a.replies, "sms");
      $("#rOut").insertAdjacentHTML("afterbegin", `<article class="card t-sum">
        <h3>Samtalen kort</h3><p>${esc(a.resume || "–")}</p>
        ${a.aabent.length ? `<h4>Mangler svar</h4><ul>${a.aabent.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : ""}
        ${a.stemning ? `<p class="muted">Stemning: ${esc(a.stemning)}</p>` : ""}</article>`);
    } catch (err) {
      $("#rOut").innerHTML = `<div class="warnbox">Kunne ikke gennemgå samtalen: ${esc(err.message || String(err))}</div>`;
    } finally { btn.disabled = false; btn.textContent = "Gennemgå samtalen"; }
  };
}
