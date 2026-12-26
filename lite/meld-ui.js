// Feedback: arket, hvor alle kan melde noget, og siden "Feedback" (ejeren: arbejdslisten · andre: det, de selv har sendt).
import { $, $$, esc, serverUser, toast } from "./core.js";
import { api, isConnected } from "./account.js";
import { shrink } from "./docs-ui.js";
import { enhedNavn, fejlListe, fejlVersion } from "./fejl.js";
import { ic } from "./icons.js";
import { KINDS, KIND_SHORT, MAX_IMG, STATUS, buildText, guessKind, isOpen, jobTitle, listText, workList } from "./meld.js";

const S = { items: null, owner: false, link: undefined, tab: "liste", open: null, err: "" };
let prev = "", now = "", go = () => {};
/** Sidens navn, som det står i menuen. */
export function pageName(id) {
  const special = { home: "Hjem", chat: "Chat", voice: "Tale", agents: "Agenter", project: "Projekter" }; if (special[id]) return special[id];
  const b = document.querySelector(`#menuSheet [data-tool="${CSS.escape(id || "")}"], .sheet-grid [data-tool="${CSS.escape(id || "")}"]`);
  return b ? [...b.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join("").trim() : "";
}
const pages = () => { const m = new Map([["home", "Hjem"], ["chat", "Chat"], ["voice", "Tale"], ["agents", "Agenter"]]); document.querySelectorAll(".sheet-grid [data-tool]").forEach((b) => { const id = b.dataset.tool; if (!m.has(id) && id !== "feedback") m.set(id, pageName(id)); }); return m; };
const device = () => `${enhedNavn(navigator.userAgent, navigator.maxTouchPoints)}, ${innerWidth}×${innerHeight}`;
const recentErrors = (page) => fejlListe().filter((f) => Date.now() - new Date(f.tid).getTime() < 36e5 && (!f.side || f.side === page)).slice(-3).map((f) => `${f.side || "?"}: ${f.tekst}`).join("\n");
const when = (ts) => new Date(ts).toLocaleString("da-DK", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

async function picture(file) {
  for (const px of [1400, 1000, 700, 480]) { const d = await shrink(file, px); if (d.length <= MAX_IMG) return d; }
  throw new Error("Billedet er for stort");
}
export async function sendFeedback({ text, kind, page = now, image = null }) {
  if (!isConnected()) throw new Error("Log ind først, så din feedback kan sendes");
  const k = kind || guessKind(text);
  const r = await api("/api/feedback", { method: "POST", timeoutMs: 30000, body: { text, kind: k, page, page_name: pageName(page), device: device(), version: fejlVersion(), errors: k === "fejl" ? recentErrors(page) : "", image } });
  S.items = null; return r;
}

// ---------------- Arket ----------------
export function openMeld({ text = "", kind = "", page = now === "feedback" ? prev : now, onSent } = {}) {
  $("#meld")?.remove();
  const d = document.createElement("dialog"); d.id = "meld"; d.className = "md"; d.setAttribute("aria-labelledby", "mdT");
  let k = kind || "", img = null;
  d.innerHTML = `<form method="dialog" class="md-in"><header><h2 id="mdT">Hvad skal være bedre?</h2><button type="button" class="md-x" id="mdX" aria-label="Luk">${ic("close", 18)}</button></header>
    <div class="md-kinds" role="radiogroup" aria-label="Hvad handler det om?">${Object.entries(KINDS).map(([id, [l, i]]) => `<button type="button" role="radio" data-kind="${id}" aria-checked="${k === id}">${ic(i, 18)}<span>${l}</span></button>`).join("")}</div>
    <textarea id="mdText" rows="5" maxlength="3000" placeholder="Skriv, hvad der skete, eller hvad du savner" aria-label="Din feedback">${esc(text)}</textarea>
    <label class="md-row"><span>Handler om</span><select id="mdPage"><option value="">Jarvis generelt</option>${[...pages()].map(([id, n]) => `<option value="${esc(id)}" ${id === page ? "selected" : ""}>${esc(n)}</option>`).join("")}</select></label>
    <div class="md-row"><button type="button" class="md-soft" id="mdPick">${ic("clip", 16)}<span>Vedhæft skærmbillede</span></button><input type="file" id="mdFile" accept="image/*" hidden /><span id="mdImg"></span></div>
    <p class="md-err hidden" id="mdErr" role="alert"></p>
    <p class="md-hint">Din skærmstørrelse og app-version sendes med. Ved fejl følger også de seneste fejlbeskeder fra appen med.</p>
    <button type="submit" class="md-send" id="mdSend">Send feedback</button></form>`;
  document.body.appendChild(d);
  const close = () => { d.close(); d.remove(); }, err = (t) => { const e = $("#mdErr"); e.textContent = t; e.classList.toggle("hidden", !t); };
  const mark = () => d.querySelectorAll("[data-kind]").forEach((b) => b.setAttribute("aria-checked", b.dataset.kind === k));
  d.querySelectorAll("[data-kind]").forEach((b) => (b.onclick = () => { k = b.dataset.kind; mark(); $("#mdText").focus(); }));
  $("#mdX").onclick = close; d.onclick = (e) => { if (e.target === d && !$("#mdText").value.trim()) close(); }; d.oncancel = () => setTimeout(() => d.remove());
  $("#mdText").oninput = () => err("");
  $("#mdPick").onclick = () => $("#mdFile").click();
  const take = async (f) => { if (!f) return; try { img = await picture(f); err(""); } catch (e) { return err(`Billedet kunne ikke bruges: ${e.message}. Prøv et almindeligt skærmbillede.`); }
    $("#mdImg").innerHTML = `<img src="${img}" alt="Vedhæftet skærmbillede"/><button type="button" class="md-x" aria-label="Fjern billedet">${ic("close", 14)}</button>`; $("#mdImg button").onclick = () => { img = null; $("#mdImg").innerHTML = ""; }; };
  $("#mdFile").onchange = (e) => { take(e.target.files[0]); e.target.value = ""; };
  d.onpaste = (e) => { const f = [...(e.clipboardData?.files || [])].find((x) => x.type.startsWith("image/")); if (f) { e.preventDefault(); take(f); } };
  d.querySelector("form").onsubmit = async (e) => {
    e.preventDefault(); const t = $("#mdText").value.trim(), b = $("#mdSend");
    if (t.length < 3) { err("Skriv kort, hvad det handler om."); return $("#mdText").focus(); }
    b.disabled = true; b.textContent = "Sender …"; err("");
    try { await sendFeedback({ text: t, kind: k, page: $("#mdPage").value, image: img }); close(); toast("Tak. Din feedback er sendt."); onSent?.(); if (now === "feedback") load(); }
    catch (x) { b.disabled = false; b.textContent = "Send feedback"; err(`Den blev ikke sendt: ${x.message || x}. Teksten er her stadig, så du kan prøve igen.`); }
  };
  d.showModal(); if (!matchMedia("(pointer: coarse)").matches) $("#mdText").focus();
}

// ---------------- Siden ----------------
export function renderFeedback(mount, deps = {}) {
  if (deps.go) go = deps.go;
  mount.innerHTML = `<div class="fb" id="fbPage"></div>`; draw(); load();
}
async function load() {
  if (!isConnected()) { S.err = "login"; return draw(); }
  try { const r = await api("/api/feedback"); S.items = r.items; S.owner = r.owner; S.err = ""; if (S.owner && S.link === undefined) api("/api/feedback/link").then((l) => { S.link = l.code; drawLink(); }).catch(() => {}); }
  catch (e) { S.err = e.message || String(e); }
  draw();
}
const pic = (x) => (x.image ? `<button type="button" class="md-soft" data-img="${x.id}">${ic("file", 15)}<span>Se skærmbillede</span></button><div class="fb-pic" id="pic-${x.id}"></div>` : "");
const mine = (x) => `<li class="fb-mine"><div><b>${esc(KIND_SHORT[x.kind])}${x.page_name ? `, ${esc(x.page_name)}` : ""}</b><span class="fb-st ${x.status}">${STATUS[x.status]}</span></div><p>${esc(x.text)}</p>${x.reply ? `<p class="fb-reply"><b>Svar:</b> ${esc(x.reply)}</p>` : ""}<small>${when(x.ts)}</small></li>`;

function jobHTML(j) {
  const x = j.main, all = [x, ...j.more], open = S.open === x.id, who = [...new Set(all.map((a) => a.name))];
  return `<li class="fb-job ${open ? "open" : ""}" data-job="${x.id}"><button type="button" class="fb-line" data-open="${x.id}" aria-expanded="${open}">
      <span class="fb-kind ${x.kind}">${KIND_SHORT[x.kind]}</span><span class="fb-t"><b>${esc(jobTitle(x))}</b><small>${esc(who.slice(0, 3).join(", "))}${who.length > 3 ? ` og ${who.length - 3} mere` : ""}, ${when(x.ts)}${all.length > 1 ? `, meldt ${all.length} gange` : ""}</small></span>
      ${x.status === "igang" ? `<span class="fb-st igang">I gang</span>` : ""}${ic("chevdown", 16)}</button>
    ${open ? `<div class="fb-more">${all.map((a) => `<div class="fb-one"><p>${esc(a.text)}</p><small>${esc(a.name)}${a.outside ? " (uden login)" : ""}${a.contact ? `, ${esc(a.contact)}` : ""}. ${esc([a.device, a.version && `version ${a.version}`].filter(Boolean).join(", "))}</small>${a.errors ? `<details><summary>Fejl fra appen</summary><pre>${esc(a.errors)}</pre></details>` : ""}${pic(a)}</div>`).join("")}
      <label class="fb-f">Min note<textarea data-note="${x.id}" rows="2" placeholder="Kun du kan se den">${esc(x.note || "")}</textarea></label>
      <div class="fb-acts">${x.page ? `<button type="button" class="md-soft" data-goto="${esc(x.page)}">Gå til siden</button>` : ""}<button type="button" class="md-soft" data-st="${x.status === "igang" ? "ny" : "igang"}">${x.status === "igang" ? "Ikke i gang" : "Jeg er i gang"}</button><button type="button" class="md-soft" data-build>${ic("code", 15)}<span>${x.built ? "Byg igen" : "Lad Jarvis bygge det"}</span></button><button type="button" class="md-soft" data-reply>Svar</button><button type="button" class="md-soft" data-st="nej">Laves ikke</button><button type="button" class="md-send" data-st="loest">Løst</button></div><div class="fb-box"></div></div>` : ""}</li>`;
}
const jobs = () => workList(S.items || []), jobOf = (id) => jobs().flatMap((a) => a.jobs).find((j) => j.main.id === id);

function draw() {
  const el = $("#fbPage"); if (!el) return;
  const head = `<header class="fb-head"><h1>Feedback</h1><button type="button" class="md-send" id="fbNew">${ic("edit", 17)}<span>Meld noget</span></button></header>`;
  if (S.err === "login") { el.innerHTML = `${head}<p class="fb-empty">Log ind for at sende og se feedback.</p>`; }
  else if (!S.items) el.innerHTML = `${head}<p class="fb-empty">${S.err ? `Listen kunne ikke hentes: ${esc(S.err)}. <button type="button" class="md-soft" id="fbRetry">Prøv igen</button>` : "Henter …"}</p>`;
  else if (!S.owner) el.innerHTML = `${head}<p class="fb-lead">Fortæl, hvad der driller, eller hvad du savner. Du får besked her, når der er sket noget.</p>${S.items.length ? `<ul class="fb-list">${S.items.map(mine).join("")}</ul>` : `<p class="fb-empty">Du har ikke sendt noget endnu.</p>`}`;
  else {
    const areas = jobs(), n = areas.reduce((s, a) => s + a.count, 0), done = S.items.filter((x) => !isOpen(x)), ros = S.items.filter((x) => x.kind === "ros" && isOpen(x));
    const tabs = [["liste", "Skal laves", n], ["ros", "Ros", ros.length], ["faerdig", "Færdige", done.length]];
    const simple = (x) => `<li class="fb-mine" data-job="${x.id}"><div><b>${esc(x.name)}${x.page_name ? `, ${esc(x.page_name)}` : ""}</b>${S.tab === "faerdig" ? `<span class="fb-st ${x.status}">${STATUS[x.status]}</span>` : ""}</div><p>${esc(x.text)}</p><div class="fb-acts">${S.tab === "faerdig" ? `<button type="button" class="md-soft" data-st="ny">Åbn igen</button>` : `<button type="button" class="md-soft" data-st="loest">Set</button>`}<button type="button" class="md-soft bad" data-del>Slet</button></div></li>`;
    el.innerHTML = `${head}<div class="fb-tabs" role="tablist">${tabs.map(([k, l, c]) => `<button type="button" role="tab" data-t="${k}" aria-selected="${S.tab === k}">${l}<span>${c}</span></button>`).join("")}</div>
      ${S.tab === "liste" ? (n ? `<div class="fb-tools"><button type="button" class="md-soft" id="fbCopy">${ic("copy", 15)}<span>Kopiér hele listen</span></button></div>${areas.map((a) => `<section class="fb-area"><h2>${esc(a.name)}<span>${a.count}</span></h2><ul class="fb-list">${a.jobs.map(jobHTML).join("")}</ul></section>`).join("")}` : `<p class="fb-empty">Intet at rette lige nu. Når nogen melder noget, står det her, samlet efter side og med det vigtigste øverst.</p>`)
        : `<ul class="fb-list">${(S.tab === "ros" ? ros : done).map(simple).join("") || `<li class="fb-empty">${S.tab === "ros" ? "Ingen ros endnu." : "Intet er færdigt endnu."}</li>`}</ul>`}
      <section class="fb-link" id="fbLink"></section>`;
    drawLink();
  }
  $("#fbNew") && ($("#fbNew").onclick = () => openMeld());
  $("#fbRetry") && ($("#fbRetry").onclick = () => { S.err = ""; draw(); load(); });
  $$("#fbPage [data-t]").forEach((b) => (b.onclick = () => { S.tab = b.dataset.t; S.open = null; draw(); }));
  $("#fbCopy") && ($("#fbCopy").onclick = async () => { try { await navigator.clipboard.writeText(listText(jobs())); toast("Listen er kopieret"); } catch { toast("Kunne ikke kopiere"); } });
  el.onclick = onClick;
  $$("#fbPage [data-note]").forEach((t) => (t.onchange = () => patch(t.dataset.note, { note: t.value }, false)));
}
async function patch(id, body, redraw = true) {
  try { const r = await api(`/api/feedback/${id}`, { method: "PATCH", body }); S.items = S.items.map((x) => (x.id === id ? { ...x, ...r } : x)); if (redraw) draw(); return true; }
  catch (e) { toast(`Blev ikke gemt: ${e.message || e}`); return false; }
}
async function onClick(e) {
  const b = e.target.closest("button"); if (!b) return; const id = b.closest("[data-job]")?.dataset.job;
  if (b.dataset.open) { S.open = S.open === b.dataset.open ? null : b.dataset.open; return draw(); }
  if (b.dataset.img) { const box = $(`#pic-${b.dataset.img}`); if (box.innerHTML) { box.innerHTML = ""; return; } try { const r = await api(`/api/feedback/${b.dataset.img}/image`); if (/^data:image\/(jpeg|png|webp);base64,/.test(r.data)) box.innerHTML = `<img alt="Skærmbillede fra meldingen" src="${esc(r.data)}"/>`; } catch (x) { toast(x.message || "Billedet kunne ikke hentes"); } return; }
  if (b.dataset.goto) return go(b.dataset.goto);
  if (!id) return;
  if (b.dataset.st) { const j = jobOf(id), ids = j && S.tab === "liste" ? [j.main, ...j.more].map((x) => x.id) : [id], back = S.items.filter((x) => ids.includes(x.id)).map((x) => [x.id, x.status]);
    b.disabled = true; let ok = true; for (const i of ids) ok = (await patch(i, { status: b.dataset.st }, false)) && ok;
    if (b.dataset.st !== "igang" && b.dataset.st !== "ny") S.open = null; draw();
    if (ok) toast({ loest: "Markeret som løst", igang: "I gang", nej: "Lagt i Færdige", ny: "Åben igen" }[b.dataset.st]); return; }
  if ("del" in b.dataset) { if (b.dataset.sure !== "1") { b.dataset.sure = "1"; b.textContent = "Tryk igen for at slette"; return; } try { await api(`/api/feedback/${id}`, { method: "DELETE" }); S.items = S.items.filter((x) => x.id !== id); draw(); } catch (x) { toast(x.message || "Kunne ikke slettes"); } return; }
  const box = b.closest(".fb-more")?.querySelector(".fb-box"), j = jobOf(id); if (!box || !j) return;
  if ("reply" in b.dataset) { const inside = !j.main.outside;
    box.innerHTML = inside ? `<label class="fb-f">Svar til ${esc(j.main.name)}<textarea rows="3" maxlength="1000">${esc(j.main.reply || "")}</textarea></label><button type="button" class="md-send" data-ok>Send svar</button>` : `<p class="md-hint">${esc(j.main.name)} har skrevet uden login og kan ikke få svar i Jarvis.${j.main.contact ? ` Kontakt: ${esc(j.main.contact)}` : ""}</p>`;
    box.querySelector("[data-ok]")?.addEventListener("click", async (ev) => { ev.stopPropagation(); const t = box.querySelector("textarea").value.trim(); if (t && (await patch(id, { reply: t }))) toast("Svaret er sendt"); }); box.querySelector("textarea")?.focus(); }
  if ("build" in b.dataset) {
    box.innerHTML = `<label class="fb-f">Det her får Jarvis at bygge ud fra. Læs og ret det først.<textarea rows="6" maxlength="3000">${esc(buildText(j))}</textarea></label><button type="button" class="md-send" data-ok>Send til Udvikling</button><p class="md-hint">Jarvis bygger et forslag. Intet bliver live, før du selv trykker Udgiv under Udvikling.</p>`;
    box.querySelector("[data-ok]").addEventListener("click", async (ev) => { ev.stopPropagation(); const o = ev.currentTarget; o.disabled = true; try { const r = await api(`/api/feedback/${id}/build`, { method: "POST", body: { text: box.querySelector("textarea").value } }); S.items = S.items.map((x) => (x.id === id ? { ...x, ...r } : x)); draw(); toast("Lagt på ønskelisten i Udvikling"); } catch (x) { o.disabled = false; toast(x.message || "Kunne ikke sendes"); } }); box.querySelector("textarea").focus(); }
}
const linkUrl = (code) => new URL(`feedback.html#${code}`, location.href.split("#")[0]).href;
function drawLink() {
  const el = $("#fbLink"); if (!el) return; if (S.link === undefined) { el.innerHTML = ""; return; }
  el.innerHTML = S.link ? `<h2>Link til folk uden login</h2><p class="fb-url">${esc(linkUrl(S.link))}</p><div class="fb-acts"><button type="button" class="md-soft" data-l="share">Del linket</button><button type="button" class="md-soft bad" data-l="off">Sluk linket</button></div><p class="md-hint">Alle med linket kan sende feedback. De kan ikke se noget i Jarvis.</p>`
    : `<h2>Feedback fra folk uden login</h2><p class="md-hint">Lav et link, du kan sende til kunder, venner eller testere. De kan kun sende, ikke se noget.</p><button type="button" class="md-soft" data-l="on">Lav et link</button>`;
  el.querySelectorAll("[data-l]").forEach((b) => (b.onclick = async (e) => { e.stopPropagation();
    if (b.dataset.l === "share") { const url = linkUrl(S.link); try { if (navigator.share) await navigator.share({ title: "Feedback på Jarvis", url }); else { await navigator.clipboard.writeText(url); toast("Linket er kopieret"); } } catch {} return; }
    b.disabled = true; try { S.link = (await api("/api/feedback/link", { method: "POST", body: { on: b.dataset.l === "on" } })).code; } catch (x) { toast(x.message || "Prøv igen"); } drawLink(); }));
}

/** Hold øje med, hvilken side man kom fra, så meldingen selv ved, hvad den handler om. */
export function startMeld({ tab }) { now = tab(); document.addEventListener("jarvis-nav", (e) => { if (e.detail !== now) { prev = now; now = e.detail; } }); }
export const isOwnerUser = () => serverUser()?.role === "super_admin";
