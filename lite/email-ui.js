// Fælles mail-komponenter for hele Jarvis:
//  * enhanceEmailInput – kontrol af ét mailfelt (login, profil, kunde …): fejltekst, aria-invalid, rettelse af store
//    bogstaver i domænet, og (kun hvor det giver mening) kontaktforslag og advarsel om dubletter.
//  * installEmailInputs – gør det automatisk for ALLE input[type=email] i appen, også dem der tegnes senere.
//  * recipientField – modtagerfelt med "chips", flere modtagere, forslag, tastatur og skærmlæser.
//  * openComposer – den fælles mail-skriver (Fra, Til, CC, BCC, emne, tekst, bilag) med Gem kladde og Send.
//    Send kræver et ekstra tryk ("Ja, send") – afsendelsen går altid gennem serverens fælles mailtjeneste.
import { esc, generate, save, state, toast } from "./core.js";
import * as A from "./mail-ai.js";
import { ic } from "./icons.js";
import { mail as mailApi, isConnected } from "./account.js";
import {
  checkRecipients, contactWithEmail, deliveryText, emailProblem, gatherContacts, isValidEmail, labelOf, normalizeEmail,
  parseAddresses, rememberRecipients, suggestContacts,
} from "./email-kit.js";

let seq = 0;
const nid = (p) => `${p}${++seq}`;
export const contacts = () => gatherContacts(state);

// ------------------------------------------------------------------ forslagsliste (deles af felterne)
function listbox(input, { pick, items }) {
  const box = document.createElement("ul");
  box.className = "ek-list"; box.id = nid("ekl"); box.setAttribute("role", "listbox"); box.hidden = true;
  input.setAttribute("role", "combobox"); input.setAttribute("aria-autocomplete", "list");
  input.setAttribute("aria-controls", box.id); input.setAttribute("aria-expanded", "false");
  let cur = [], active = -1;
  const close = () => { box.hidden = true; active = -1; input.setAttribute("aria-expanded", "false"); input.removeAttribute("aria-activedescendant"); };
  const mark = () => [...box.children].forEach((li, i) => {
    li.classList.toggle("on", i === active); li.setAttribute("aria-selected", String(i === active));
    if (i === active) { input.setAttribute("aria-activedescendant", li.id); li.scrollIntoView?.({ block: "nearest" }); }
  });
  const open = () => {
    if (document.activeElement !== input) return close();
    cur = items(input.value);
    if (!cur.length) return close();
    box.innerHTML = cur.map((c, i) => `<li role="option" id="${box.id}-${i}" aria-selected="false" data-i="${i}"><b>${esc(c.name || c.email)}</b>
      <small>${c.name ? esc(c.email) + " · " : ""}${esc(c.sources?.[0] || "")}</small></li>`).join("");
    box.hidden = false; input.setAttribute("aria-expanded", "true"); active = -1; mark();
  };
  box.addEventListener("mousedown", (e) => { const li = e.target.closest("[data-i]"); if (!li) return; e.preventDefault(); pick(cur[+li.dataset.i]); close(); });
  input.addEventListener("input", open);          // forslag når der skrives – eller pil ned i et tomt felt (senest brugte)
  input.addEventListener("blur", () => setTimeout(() => { if (document.activeElement !== input) close(); }, 120));
  input.addEventListener("keydown", (e) => {
    if (box.hidden) { if (e.key === "ArrowDown") { open(); e.preventDefault(); } return; }
    if (e.key === "ArrowDown") { active = Math.min(cur.length - 1, active + 1); mark(); e.preventDefault(); }
    else if (e.key === "ArrowUp") { active = Math.max(-1, active - 1); mark(); e.preventDefault(); }
    else if (e.key === "Escape") { close(); e.stopPropagation(); }
    else if ((e.key === "Enter" || e.key === "Tab") && active >= 0) { pick(cur[active]); close(); e.preventDefault(); }
  });
  return { box, close, open, isOpen: () => !box.hidden, hasActive: () => active >= 0 };
}

function errorSlot(input) {
  let el = input.ekErr;
  if (!el) {
    el = document.createElement("small");
    el.className = "ek-err"; el.id = nid("eke"); el.setAttribute("aria-live", "polite");
    input.insertAdjacentElement("afterend", el);
    const ids = new Set(String(input.getAttribute("aria-describedby") || "").split(/\s+/).filter(Boolean)); ids.add(el.id);
    input.setAttribute("aria-describedby", [...ids].join(" "));
    input.ekErr = el;
  }
  return el;
}

/** Ét mailfelt. mode: "plain" (login – kun kontrol), "contact" (forslag + advarsel om dubletter). */
export function enhanceEmailInput(input, { mode = input.dataset.ek || "plain", self = "" } = {}) {
  if (!input || input.ekDone) return input;
  input.ekDone = true;
  input.setAttribute("inputmode", "email"); input.setAttribute("autocapitalize", "off"); input.setAttribute("spellcheck", "false");
  if (input.type !== "email" && !input.readOnly) input.type = "email";
  const err = errorSlot(input);
  const show = (msg, kind = "bad") => { err.textContent = msg; err.dataset.kind = msg ? kind : ""; input.setAttribute("aria-invalid", msg && kind === "bad" ? "true" : "false"); };
  const check = (final) => {
    const v = input.value.trim();
    if (!v) return show(input.required && final ? "Skriv en mailadresse" : "");
    const p = emailProblem(v);
    if (p) return final ? show(p) : show("");
    show("");
    if (mode === "contact") {
      const c = contactWithEmail(v, contacts());
      if (c && normalizeEmail(self).toLowerCase() !== c.email.toLowerCase()) show(`Bruges allerede af ${c.name || c.email} (${c.sources[0]})`, "info");
    }
  };
  input.addEventListener("input", () => { if (input.getAttribute("aria-invalid") === "true") check(true); else check(false); });
  input.addEventListener("blur", () => {
    if (!input.readOnly && input.value.trim()) { const n = normalizeEmail(input.value); if (n !== input.value) input.value = n; }
    check(true);
  });
  input.addEventListener("invalid", (e) => { e.preventDefault(); check(true); input.focus(); });
  if (mode === "contact" && !input.readOnly) {
    const lb = listbox(input, {
      items: (q) => (q.trim().length >= 1 ? suggestContacts(q, contacts(), { limit: 6 }) : []),
      pick: (c) => { input.value = c.email; input.dispatchEvent(new Event("input", { bubbles: true })); check(true); },
    });
    const wrap = document.createElement("span"); wrap.className = "ek-anchor";
    input.parentNode.insertBefore(wrap, input); wrap.appendChild(input); wrap.appendChild(lb.box);
    if (input.ekErr) wrap.insertAdjacentElement("afterend", input.ekErr);
  }
  return input;
}

/** Kører én gang: alle mailfelter i appen får kontrollen, når de får fokus første gang (også felter tegnet senere). */
export function installEmailInputs(root = document) {
  if (root.ekInstalled) return;
  root.ekInstalled = true;
  root.addEventListener("focusin", (e) => {
    const t = e.target;
    if (t?.matches?.('input[type="email"], input[data-ek]') && !t.ekDone && !t.hidden) enhanceEmailInput(t);
  });
}

/** Er alle mailfelter i en formular gyldige? Viser fejlen ved det første ugyldige og returnerer false. */
export function emailFieldsOk(root) {
  for (const i of root.querySelectorAll('input[type="email"], input[data-ek]')) {
    if (i.hidden || i.disabled || i.readOnly) continue;
    const v = i.value.trim();
    if ((v && emailProblem(v)) || (!v && i.required)) { enhanceEmailInput(i); i.focus(); i.dispatchEvent(new Event("blur")); return false; }
  }
  return true;
}

// ------------------------------------------------------------------ modtagerfelt med chips
export function recipientField({ label = "Til", name = "to", value = [], placeholder = "Navn eller mailadresse", onChange = () => {}, exclude = () => [] } = {}) {
  const id = nid("ekr");
  const root = document.createElement("div");
  root.className = "ek-field"; root.dataset.name = name;
  root.innerHTML = `<label class="ek-lab" for="${id}">${esc(label)}</label>
    <div class="ek-box"><ul class="ek-chips" aria-label="${esc(label)}: modtagere"></ul>
      <span class="ek-anchor"><input id="${id}" type="email" multiple autocomplete="off" placeholder="${esc(placeholder)}"/></span></div>
    <small class="ek-err" aria-live="polite"></small>`;
  const chips = root.querySelector(".ek-chips"), input = root.querySelector("input"), err = root.querySelector(".ek-err");
  input.ekDone = true; input.setAttribute("autocapitalize", "off"); input.setAttribute("spellcheck", "false"); input.setAttribute("enterkeyhint", "next");
  let items = [];
  const say = (m, kind = "bad") => { err.textContent = m; err.dataset.kind = m ? kind : ""; };
  const draw = () => {
    chips.innerHTML = items.map((c, i) => `<li class="ek-chip ${isValidEmail(c.email) ? "" : "bad"}" title="${esc(isValidEmail(c.email) ? c.email : emailProblem(c.email))}">
      <span>${esc(c.name || c.email)}</span><button type="button" data-rm="${i}" aria-label="Fjern ${esc(c.name || c.email)}">×</button></li>`).join("");
    const bad = items.filter((c) => !isValidEmail(c.email));
    input.setAttribute("aria-invalid", bad.length ? "true" : "false");
    if (bad.length) say(`${emailProblem(bad[0].email)}: ${bad[0].email}`);
    else if (err.dataset.kind === "bad") say("");
    input.placeholder = items.length ? "" : placeholder;
    onChange(get());
  };
  const add = (list) => {
    let dup = "";
    for (const c of list) {
      if (!c.email) continue;
      const known = contactWithEmail(c.email, contacts());
      const k = c.email.toLowerCase();
      if (items.some((x) => x.email.toLowerCase() === k) || exclude().includes(k)) { dup = c.email; continue; }
      items.push({ email: c.email, name: c.name || known?.name || "" });
    }
    say(dup ? `${dup} står der allerede` : "", "info");
    draw();
  };
  const commit = () => { const v = input.value.trim(); if (!v) return false; add(parseAddresses(v)); input.value = ""; return true; };
  const lb = listbox(input, {
    items: (q) => suggestContacts(q, contacts(), { limit: 6, exclude: [...items.map((c) => c.email), ...exclude()] }),
    pick: (c) => { add([{ email: c.email, name: c.name }]); input.value = ""; input.focus(); },
  });
  root.querySelector(".ek-anchor").appendChild(lb.box);
  input.addEventListener("keydown", (e) => {
    if ([",", ";"].includes(e.key) || (e.key === "Enter" && !lb.hasActive()) || (e.key === "Tab" && input.value.trim() && !lb.hasActive())) {
      if (commit()) e.preventDefault();
      else if (e.key === "Enter") e.preventDefault();
    } else if (e.key === "Backspace" && !input.value && items.length) { items.pop(); draw(); }
  });
  input.addEventListener("paste", (e) => {
    const t = e.clipboardData?.getData("text") || "";
    if (/[,;\n]/.test(t)) { e.preventDefault(); add(parseAddresses(t)); }
  });
  input.addEventListener("blur", () => setTimeout(() => { if (!lb.isOpen()) commit(); }, 150));
  chips.addEventListener("click", (e) => { const b = e.target.closest("[data-rm]"); if (!b) return; items.splice(+b.dataset.rm, 1); draw(); input.focus(); });
  root.querySelector(".ek-box").addEventListener("click", (e) => { if (e.target.classList.contains("ek-box") || e.target.classList.contains("ek-chips")) input.focus(); });
  const get = () => items.map((c) => c.email);
  add(parseAddresses(value));
  say("");
  return { el: root, input, list: get, get: () => { commit(); return get(); }, names: () => Object.fromEntries(items.map((c) => [c.email, c.name])), set: (v) => { items = []; add(parseAddresses(v)); } };
}

// ------------------------------------------------------------------ den fælles mail-skriver
let openNow = null;
const UNDO_MS = 5000;

const readFile = (f) => new Promise((ok, bad) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(",")[1] || ""); r.onerror = bad; r.readAsDataURL(f); });
const me = () => ({ navn: state.settings.profile?.navn || "", firma: state.settings.company?.navn || state.settings.profile?.firma || "" });
const aiOpts = () => ({ me: me(), tone: state.settings.mailTone || "venlig", extra: state.settings.mailRules || "" });

/**
 * Åbn mail-skriveren. opts: { to, cc, bcc, subject, text, attachments:[{filename,mime,content_b64}], replyUid, fromAccount,
 *   mode: "new"|"reply"|"replyAll"|"forward", original (mailen der svares på/videresendes), title, onDone(result) }.
 * Returnerer et løfte, der løses med serverens svar (eller null, hvis brugeren lukker).
 */
export function openComposer(opts = {}) {
  if (openNow) openNow.close(null);
  if (!isConnected()) { toast("Log ind på din Jarvis-konto for at sende mail"); return Promise.resolve(null); }
  return new Promise((resolve) => {
    const mode = opts.mode || (opts.replyUid ? "reply" : "new");
    const orig = opts.original || null;
    const sig = state.settings.mailSignature || "";
    const saved = mode === "new" && !opts.to?.length && !opts.text && state.settings.mailDraftLocal?.text ? state.settings.mailDraftLocal : null;
    let attach = [...(opts.attachments || [])];
    const quote = orig && (mode === "reply" || mode === "replyAll") ? A.quoteFor(orig) : "";
    const fwd = orig && mode === "forward" ? A.forwardBlock(orig) : "";
    const startText = saved ? saved.text : (opts.text != null ? opts.text : "") + (sig && mode === "new" && !opts.text ? `\n\n${sig}` : "");
    const dlg = document.createElement("div");
    dlg.className = "ek-sheet"; dlg.setAttribute("role", "dialog"); dlg.setAttribute("aria-modal", "true"); dlg.setAttribute("aria-labelledby", "ekTitle");
    const hasCc = !!((opts.cc || []).length || (opts.bcc || []).length);
    const title = opts.title || { reply: "Svar", replyAll: "Svar alle", forward: "Videresend", new: "Ny mail" }[mode];
    dlg.innerHTML = `<div class="ek-panel">
      <header class="ek-head"><h2 id="ekTitle">${esc(title)}</h2>
        <span class="ek-head-r"><button type="button" class="x ek-max" aria-label="Større" title="Større">${ic("expand", 18)}</button><button type="button" class="x ek-close" aria-label="Luk">✕</button></span></header>
      <label class="ek-from">Fra<select id="ekFrom" aria-label="Afsenderkonto"><option value="">Henter dine konti…</option></select></label>
      <div class="ek-rcpt"></div>
      <button type="button" class="btn ghost sm ek-cctoggle" ${hasCc ? "hidden" : ""} aria-expanded="${hasCc}">CC / BCC</button>
      <div class="ek-cc" ${hasCc ? "" : "hidden"}></div>
      <label class="ek-subj">Emne<input id="ekSubj" maxlength="300" value="${esc(saved?.subject || opts.subject || "")}" placeholder="Emne"/></label>
      <section class="ek-ai" aria-label="Skriv med Jarvis">
        <div class="ek-ai-row"><span class="ek-ai-ico" aria-hidden="true">${ic("spark", 18)}</span>
          <input id="ekAsk" placeholder="${orig && mode !== "forward" ? "Hvad vil du svare? Fx “ja tak, torsdag kl. 10”" : "Fortæl Jarvis, hvad mailen skal sige"}" aria-label="Fortæl Jarvis, hvad mailen skal sige"/>
          <button type="button" class="btn sm" id="ekWrite">${orig && mode !== "forward" ? "Lav svar" : "Skriv"}</button></div>
        <div class="ek-ai-chips" role="group" aria-label="Omskriv teksten">
          ${[["forbedr", "Forbedr"], ["kortere", "Kortere"], ["laengere", "Længere"], ["venligere", "Venligere"], ["professionel", "Professionel"], ["stavning", "Ret stavning"], ["engelsk", "Engelsk"], ["dansk", "Dansk"]]
            .map(([k, l]) => `<button type="button" class="chip" data-rw="${k}">${l}</button>`).join("")}
          <button type="button" class="chip ek-undo" id="ekUndo" hidden>↶ Fortryd</button></div>
      </section>
      <label class="ek-body">Tekst<textarea id="ekText" rows="10" maxlength="50000">${esc(startText)}</textarea></label>
      ${quote || fwd ? `<details class="ek-quote"><summary>${quote ? "Den oprindelige mail sendes med som citat" : "Den videresendte mail"}</summary><pre>${esc(quote || fwd)}</pre></details>` : ""}
      <div class="ek-attach"><ul class="ek-files"></ul>
        <label class="btn ghost sm ek-addfile">${ic("clip", 16)} Vedhæft<input type="file" id="ekFile" multiple accept="${A.ATTACH_MIME.join(",")}" hidden/></label>
        <button type="button" class="btn ghost sm" id="ekSig">${sig ? "Signatur" : "＋ Signatur"}</button></div>
      <div class="ek-foot"><div class="ek-msg" aria-live="polite"></div>
        <div class="ek-btns"><button type="button" class="btn ghost" id="ekDraft">Gem kladde</button><button type="button" class="btn" id="ekSend" title="Ctrl/⌘ + Enter">Send</button></div></div>
    </div>`;
    document.body.appendChild(dlg);
    const $q = (s) => dlg.querySelector(s);
    const msg = (t, kind = "") => { const m = $q(".ek-msg"); m.textContent = t; m.dataset.kind = kind; };
    const f = {};
    const clearBad = () => { const m = $q(".ek-msg"); if (m?.dataset.kind === "bad") msg(""); };
    const others = (meK) => ["to", "cc", "bcc"].filter((k) => k !== meK && f[k]).flatMap((k) => f[k].list()).map((x) => x.toLowerCase());
    const to = f.to = recipientField({ label: "Til", name: "to", value: saved?.to || opts.to || [], exclude: () => others("to"), onChange: clearBad });
    const cc = f.cc = recipientField({ label: "CC", name: "cc", value: opts.cc || [], placeholder: "Kopi til", exclude: () => others("cc"), onChange: clearBad });
    const bcc = f.bcc = recipientField({ label: "BCC", name: "bcc", value: opts.bcc || [], placeholder: "Skjult kopi til", exclude: () => others("bcc"), onChange: clearBad });
    $q(".ek-rcpt").appendChild(to.el); $q(".ek-cc").append(cc.el, bcc.el);
    $q(".ek-cctoggle").onclick = (e) => { $q(".ek-cc").hidden = false; e.target.hidden = true; cc.input.focus(); };
    $q(".ek-max").onclick = () => dlg.classList.toggle("max");
    if (saved) msg("Din usendte mail er hentet frem igen.");
    // ---- bilag
    const drawFiles = () => {
      $q(".ek-files").innerHTML = attach.map((a, i) => `<li class="ek-file">${ic("file", 15)}<span>${esc(a.filename || "bilag")}</span><button type="button" data-rmf="${i}" aria-label="Fjern ${esc(a.filename || "bilag")}">×</button></li>`).join("");
    };
    drawFiles();
    $q(".ek-files").onclick = (e) => { const b = e.target.closest("[data-rmf]"); if (b) { attach.splice(+b.dataset.rmf, 1); drawFiles(); } };
    $q("#ekFile").onchange = async (e) => {
      const files = [...(e.target.files || [])]; e.target.value = "";
      const p = A.attachProblem(attach, files); if (p) return msg(p, "bad");
      for (const file of files) attach.push({ filename: file.name.slice(0, 100), mime: file.type, content_b64: await readFile(file) });
      drawFiles(); msg("");
    };
    // ---- signatur
    $q("#ekSig").onclick = () => {
      const cur = state.settings.mailSignature || "";
      const v = prompt("Din signatur (sættes under nye mails og svar):", cur || `Venlig hilsen\n${me().navn}${me().firma ? "\n" + me().firma : ""}`);
      if (v == null) return;
      state.settings.mailSignature = v.trim(); save("settings");
      const t = $q("#ekText");
      t.value = cur && t.value.includes(cur) ? t.value.replace(cur, v.trim()) : A.withSignature(t.value, v.trim());
      $q("#ekSig").textContent = "Signatur";
    };
    // ---- Jarvis skriver
    let before = null;
    const ai = async (messages, label) => {
      const t = $q("#ekText");
      dlg.classList.add("ai-busy"); msg(`Jarvis ${label}…`);
      try {
        const out = A.cleanText(await generate(messages, { temperature: 0.5, max_tokens: 900 }));
        if (!out) throw new Error("Jarvis gav ikke noget svar – prøv igen");
        before = t.value;
        const sigNow = state.settings.mailSignature || "";
        t.value = sigNow ? A.withSignature(out, sigNow) : out;
        $q("#ekUndo").hidden = false; msg("");
        t.dispatchEvent(new Event("input", { bubbles: true }));
      } catch (e) { msg(e.message || "Jarvis kunne ikke skrive lige nu", "bad"); }
      finally { dlg.classList.remove("ai-busy"); }
    };
    const stripSig = (t) => { const s0 = state.settings.mailSignature || ""; return s0 ? t.replace(s0, "").trim() : t.trim(); };
    $q("#ekWrite").onclick = () => {
      const ask = $q("#ekAsk").value.trim(), draft = stripSig($q("#ekText").value);
      if (!ask && !draft && !(orig && mode !== "forward")) { $q("#ekAsk").focus(); return msg("Skriv kort, hvad mailen skal sige", "bad"); }
      ai(A.writePrompt({ instruction: ask, to: to.list(), subject: $q("#ekSubj").value, draft, reply: mode === "forward" ? null : orig, ...aiOpts() }), "skriver");
    };
    $q("#ekAsk").onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); $q("#ekWrite").click(); } };
    dlg.querySelectorAll("[data-rw]").forEach((b) => (b.onclick = () => {
      const t = stripSig($q("#ekText").value);
      if (!t) return msg("Der er ingen tekst at omskrive endnu – brug “Skriv” først", "bad");
      ai(A.rewritePrompt(b.dataset.rw, t, aiOpts()), "omskriver");
    }));
    $q("#ekUndo").onclick = () => { if (before == null) return; $q("#ekText").value = before; before = null; $q("#ekUndo").hidden = true; };
    // ---- afsenderkonti
    let accounts = [];
    mailApi.accounts().then((list) => {
      accounts = Array.isArray(list) ? list : [];
      const sel = $q("#ekFrom");
      const usable = accounts.filter((a) => a.can_send || a.can_draft);
      if (!usable.length) { sel.innerHTML = `<option value="">Ingen mailkonto forbundet</option>`; msg("Forbind en mailkonto under Indstillinger → Konti og forbindelser.", "bad"); return; }
      const pref = opts.fromAccount || (opts.replyUid?.includes("|") ? opts.replyUid.split("|")[0] : opts.replyUid ? "main" : "");
      sel.innerHTML = usable.map((a) => `<option value="${esc(a.id)}" ${a.id === pref || (!usable.some((x) => x.id === pref) && a.default) ? "selected" : ""}>${esc(a.label)}${a.can_send ? "" : " – kun kladde"}</option>`).join("");
    }).catch(() => { $q("#ekFrom").innerHTML = `<option value="">Standardkonto</option>`; });
    // ---- send / kladde
    let armed = false, timer = null, sent = false;
    const body = () => ({ to: to.get(), cc: cc.get(), bcc: bcc.get(), subject: $q("#ekSubj").value.trim(),
      text: A.composeBody($q("#ekText").value, { quote, forward: fwd }), reply_to_uid: mode === "forward" ? "" : opts.replyUid || "",
      from_account: $q("#ekFrom").value || "", attachments: attach });
    const valid = (b) => {
      const r = checkRecipients(b);
      if (!r.ok) { msg(r.errors[0], "bad"); return null; }
      if (!$q("#ekText").value.trim() && !fwd) { msg("Skriv en tekst – eller lad Jarvis skrive den", "bad"); $q("#ekText").focus(); return null; }
      return { ...b, to: r.to, cc: r.cc, bcc: r.bcc };
    };
    const finish = (r, b) => {
      sent = true;
      const names = { ...to.names(), ...cc.names(), ...bcc.names() };
      rememberRecipients(state.settings, [...b.to, ...b.cc, ...b.bcc], names);
      if (mode === "new") delete state.settings.mailDraftLocal;
      save("settings");
      toast(deliveryText(r, b.to), 5000);
      close(r); opts.onDone?.(r);
    };
    const busy = (on) => { $q("#ekSend").disabled = on; $q("#ekDraft").disabled = on; };
    const resetSend = () => { armed = false; clearInterval(timer); timer = null; $q("#ekSend").textContent = "Send"; $q("#ekSend").disabled = false; };
    const doSend = async (b) => {
      busy(true); msg("Sender…");
      try { finish(await mailApi.send(b), b); }
      catch (e) { busy(false); resetSend(); msg(e.message || "Kunne ikke sende", "bad"); }
    };
    $q("#ekSend").onclick = async () => {
      if (timer) { resetSend(); msg("Afsendelsen er fortrudt – mailen er ikke sendt."); return; }       // "Fortryd" under nedtællingen
      const b = valid(body()); if (!b) return;
      const acct = accounts.find((a) => a.id === b.from_account);
      if (acct && !acct.can_send) { msg("Den konto kan kun lave kladder – vælg en anden afsender eller tryk Gem kladde", "bad"); return; }
      if (!armed) {
        armed = true;
        const n = b.to.length + b.cc.length + b.bcc.length;
        $q("#ekSend").textContent = "Ja, send";
        msg(`Send til ${n === 1 ? b.to[0] : n + " modtagere"}${acct ? " fra " + acct.address : ""}${b.attachments.length ? ` med ${b.attachments.length} bilag` : ""}? Tryk "Ja, send".`, "ask");
        return;
      }
      // Fortryd-vindue: 5 sekunder, før mailen faktisk sendes
      let left = UNDO_MS / 1000;
      $q("#ekSend").textContent = `Fortryd (${left})`; msg("Sender om et øjeblik …", "ask");
      timer = setInterval(() => {
        left -= 1;
        if (left > 0) { $q("#ekSend").textContent = `Fortryd (${left})`; return; }
        clearInterval(timer); timer = null; doSend(b);
      }, 1000);
    };
    $q("#ekDraft").onclick = async () => {
      const b = valid(body()); if (!b) return;
      busy(true); msg("Gemmer kladde…");
      try { finish(await mailApi.draft(b), b); }
      catch (e) { busy(false); msg(e.message || "Kunne ikke gemme kladden", "bad"); }
    };
    dlg.addEventListener("input", (e) => {
      if (e.target.id === "ekAsk") return;
      if (armed && !timer) { armed = false; $q("#ekSend").textContent = "Send"; msg(""); } else clearBad();
    });
    const onKey = (e) => {
      if (e.key === "Escape" && !dlg.querySelector(".ek-list:not([hidden])")) close(null);
      if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); $q("#ekSend").click(); }
    };
    const close = (r) => {
      if (timer) { clearInterval(timer); timer = null; }
      // Ny mail lukket uden at sende: gem teksten på enheden, så den ikke går tabt
      if (!sent && mode === "new" && $q("#ekText").value.trim() && $q("#ekText").value.trim() !== sig.trim()) {
        state.settings.mailDraftLocal = { to: to.list(), subject: $q("#ekSubj").value, text: $q("#ekText").value, at: Date.now() }; save("settings");
        toast("Mailen er gemt her på enheden – den kommer frem, næste gang du trykker Ny mail");
      }
      dlg.remove(); removeEventListener("keydown", onKey); openNow = null; resolve(r);
    };
    addEventListener("keydown", onKey);
    $q(".ek-close").onclick = () => close(null);
    dlg.addEventListener("mousedown", (e) => { if (e.target === dlg) close(null); });
    openNow = { close };
    (opts.to?.length || saved?.to?.length ? (orig && mode !== "forward" ? $q("#ekAsk") : $q("#ekText")) : to.input).focus();
  });
}

/** Til andre moduler: send/kladde med samme kontrol, uden skriver (fx efter en bekræftelse i chatten). */
export async function sendChecked(body, { draft = false, basis } = {}) {
  const r = checkRecipients(body);
  if (!r.ok) throw new Error(r.errors[0]);
  const b = { ...body, to: r.to, cc: r.cc, bcc: r.bcc, ...(basis ? { basis } : {}) };
  const res = await (draft ? mailApi.draft(b) : mailApi.send(b));
  rememberRecipients(state.settings, [...r.to, ...r.cc, ...r.bcc]); save("settings");
  return res;
}

export { labelOf };
