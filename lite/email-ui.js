// Fælles mail-komponenter for hele Jarvis:
//  * enhanceEmailInput – kontrol af ét mailfelt (login, profil, kunde …): fejltekst, aria-invalid, rettelse af store
//    bogstaver i domænet, og (kun hvor det giver mening) kontaktforslag og advarsel om dubletter.
//  * installEmailInputs – gør det automatisk for ALLE input[type=email] i appen, også dem der tegnes senere.
//  * recipientField – modtagerfelt med "chips", flere modtagere, forslag, tastatur og skærmlæser.
//  * openComposer – den fælles mail-skriver (Fra, Til, CC, BCC, emne, tekst, bilag) med Gem kladde og Send.
//    Send kræver et ekstra tryk ("Ja, send") – afsendelsen går altid gennem serverens fælles mailtjeneste.
import { esc, save, state, toast } from "./core.js";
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

/**
 * Åbn mail-skriveren. opts: { to, cc, bcc, subject, text, attachments:[{filename,mime,content_b64}], replyUid, fromAccount,
 *   title, onDone(result) }. Returnerer et løfte, der løses med serverens svar (eller null, hvis brugeren lukker).
 */
export function openComposer(opts = {}) {
  if (openNow) openNow.close(null);
  if (!isConnected()) { toast("Log ind på din Jarvis-konto for at sende mail"); return Promise.resolve(null); }
  return new Promise((resolve) => {
    const dlg = document.createElement("div");
    dlg.className = "ek-sheet"; dlg.setAttribute("role", "dialog"); dlg.setAttribute("aria-modal", "true"); dlg.setAttribute("aria-labelledby", "ekTitle");
    const hasCc = !!((opts.cc || []).length || (opts.bcc || []).length);
    dlg.innerHTML = `<div class="ek-panel">
      <header class="ek-head"><h2 id="ekTitle">${esc(opts.title || (opts.replyUid ? "Svar" : "Ny mail"))}</h2><button type="button" class="x ek-close" aria-label="Luk">✕</button></header>
      <label class="ek-from">Fra<select id="ekFrom" aria-label="Afsenderkonto"><option value="">Henter dine konti…</option></select></label>
      <div class="ek-rcpt"></div>
      <button type="button" class="btn ghost sm ek-cctoggle" ${hasCc ? "hidden" : ""} aria-expanded="${hasCc}">CC / BCC</button>
      <div class="ek-cc" ${hasCc ? "" : "hidden"}></div>
      <label class="ek-subj">Emne<input id="ekSubj" maxlength="300" value="${esc(opts.subject || "")}" placeholder="${opts.replyUid ? "Sv: (sættes automatisk)" : "Emne"}"/></label>
      <label class="ek-body">Tekst<textarea id="ekText" rows="9" maxlength="50000">${esc(opts.text || "")}</textarea></label>
      ${(opts.attachments || []).length ? `<p class="ek-att">📎 ${opts.attachments.map((a) => esc(a.filename || "bilag")).join(", ")}</p>` : ""}
      <div class="ek-foot"><div class="ek-msg" aria-live="polite"></div>
        <div class="ek-btns"><button type="button" class="btn ghost" id="ekDraft">Gem kladde</button><button type="button" class="btn" id="ekSend">Send</button></div></div>
    </div>`;
    document.body.appendChild(dlg);
    const $q = (s) => dlg.querySelector(s);
    const msg = (t, kind = "") => { const m = $q(".ek-msg"); m.textContent = t; m.dataset.kind = kind; };
    const f = {};
    const clearBad = () => { const m = $q(".ek-msg"); if (m?.dataset.kind === "bad") msg(""); };
    const others = (me) => ["to", "cc", "bcc"].filter((k) => k !== me && f[k]).flatMap((k) => f[k].list()).map((x) => x.toLowerCase());
    const to = f.to = recipientField({ label: "Til", name: "to", value: opts.to || [], exclude: () => others("to"), onChange: clearBad });
    const cc = f.cc = recipientField({ label: "CC", name: "cc", value: opts.cc || [], placeholder: "Kopi til", exclude: () => others("cc"), onChange: clearBad });
    const bcc = f.bcc = recipientField({ label: "BCC", name: "bcc", value: opts.bcc || [], placeholder: "Skjult kopi til", exclude: () => others("bcc"), onChange: clearBad });
    $q(".ek-rcpt").appendChild(to.el); $q(".ek-cc").append(cc.el, bcc.el);
    $q(".ek-cctoggle").onclick = (e) => { $q(".ek-cc").hidden = false; e.target.hidden = true; cc.input.focus(); };
    let accounts = [];
    mailApi.accounts().then((list) => {
      accounts = Array.isArray(list) ? list : [];
      const sel = $q("#ekFrom");
      const usable = accounts.filter((a) => a.can_send || a.can_draft);
      if (!usable.length) { sel.innerHTML = `<option value="">Ingen mailkonto forbundet</option>`; msg("Forbind en mailkonto under Indstillinger → Konti og forbindelser.", "bad"); return; }
      const pref = opts.fromAccount || (opts.replyUid?.includes("|") ? opts.replyUid.split("|")[0] : opts.replyUid ? "main" : "");
      sel.innerHTML = usable.map((a) => `<option value="${esc(a.id)}" ${a.id === pref || (!usable.some((x) => x.id === pref) && a.default) ? "selected" : ""}>${esc(a.label)}${a.can_send ? "" : " – kun kladde"}</option>`).join("");
    }).catch(() => { $q("#ekFrom").innerHTML = `<option value="">Standardkonto</option>`; });
    let armed = false;
    const body = () => ({ to: to.get(), cc: cc.get(), bcc: bcc.get(), subject: $q("#ekSubj").value.trim(), text: $q("#ekText").value,
      reply_to_uid: opts.replyUid || "", from_account: $q("#ekFrom").value || "", attachments: opts.attachments || [] });
    const valid = (b) => {
      const r = checkRecipients(b);
      if (!r.ok) { msg(r.errors[0], "bad"); return null; }
      if (!b.text.trim()) { msg("Skriv en tekst", "bad"); $q("#ekText").focus(); return null; }
      return { ...b, to: r.to, cc: r.cc, bcc: r.bcc };
    };
    const finish = (r, b) => {
      const names = { ...to.names(), ...cc.names(), ...bcc.names() };
      rememberRecipients(state.settings, [...b.to, ...b.cc, ...b.bcc], names); save("settings");
      toast(deliveryText(r, b.to), 5000);
      close(r); opts.onDone?.(r);
    };
    const busy = (on) => { $q("#ekSend").disabled = on; $q("#ekDraft").disabled = on; };
    $q("#ekSend").onclick = async () => {
      const b = valid(body()); if (!b) return;
      const acct = accounts.find((a) => a.id === b.from_account);
      if (acct && !acct.can_send) { msg("Den konto kan kun lave kladder – vælg en anden afsender eller tryk Gem kladde", "bad"); return; }
      if (!armed) {
        armed = true;
        const n = b.to.length + b.cc.length + b.bcc.length;
        $q("#ekSend").textContent = "Ja, send";
        msg(`Send til ${n === 1 ? b.to[0] : n + " modtagere"}${acct ? " fra " + acct.address : ""}? Tryk "Ja, send" for at sende.`, "ask");
        return;
      }
      busy(true); msg("Sender…");
      try { finish(await mailApi.send(b), b); }
      catch (e) { busy(false); armed = false; $q("#ekSend").textContent = "Send"; msg(e.message || "Kunne ikke sende", "bad"); }
    };
    $q("#ekDraft").onclick = async () => {
      const b = valid(body()); if (!b) return;
      busy(true); msg("Gemmer kladde…");
      try { finish(await mailApi.draft(b), b); }
      catch (e) { busy(false); msg(e.message || "Kunne ikke gemme kladden", "bad"); }
    };
    // et skift i modtagere eller tekst nulstiller "Ja, send"
    dlg.addEventListener("input", () => { if (armed) { armed = false; $q("#ekSend").textContent = "Send"; msg(""); } else clearBad(); });
    const onKey = (e) => { if (e.key === "Escape" && !dlg.querySelector(".ek-list:not([hidden])")) close(null); };
    const close = (r) => { dlg.remove(); removeEventListener("keydown", onKey); openNow = null; resolve(r); };
    addEventListener("keydown", onKey);
    $q(".ek-close").onclick = () => close(null);
    dlg.addEventListener("mousedown", (e) => { if (e.target === dlg) close(null); });
    openNow = { close };
    (opts.to?.length ? (opts.text ? $q("#ekSend") : $q("#ekText")) : to.input).focus();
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
