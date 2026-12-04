// Svar-assistent: indsæt (eller del) en besked fra SMS, Messenger, mail … og få tre svarforslag i din egen stil.
// Jarvis kan ikke læse andre apps' beskeder på iPhone (Apple tillader det ikke) – derfor deler du beskeden ind,
// via Del-menuen, udklipsholderen eller ved at indsætte den. Svaret kopieres eller åbnes direkte i SMS/Mail.
import { $, $$, esc, generate, save, searchMemories, state, toast } from "./core.js";
import { mail as mailApi } from "./account.js";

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

export function renderReply(mount) {
  const s = state.settings;
  const tone = s.replyTone || "venlig", channel = s.replyChannel || "sms";
  mount.innerHTML = `
    <h2>Svar på en besked</h2>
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
  $$("[data-send]", out).forEach((b) => (b.onclick = async () => {
    const t = text(b.dataset.send);
    if (!confirm(`Send dette svar til ${meta.to}?\n\n${t.slice(0, 400)}`)) return;
    b.disabled = true; b.textContent = "Sender…";
    try {
      await mailApi.send({ to: [meta.to], text: t, reply_to_uid: meta.uid });
      used(t); toast("Svaret er sendt");
      b.textContent = "Sendt ✓";
    } catch (e) { toast(e.message, 6000); b.disabled = false; b.textContent = "Send svar"; }
  }));
  $$("[data-open]", out).forEach((a) => (a.onclick = (e) => { e.preventDefault(); const t = text(a.dataset.open); used(t); location.href = channel === "mail" ? mailLink(t) : smsLink(t); }));
}
