// Mine sider: sider som Jarvis har lavet i chatten (fx "lav en side med mine faste kunder og priser").
// Indholdet er markdown og vises med den sikre renderer – AI'en kan ikke indsætte HTML eller script.
import { $, $$, esc, save, state, toast } from "./core.js";
import { md } from "./md.js";

let openId = null;

export function renderPages(mount, { go }) {
  const pages = state.settings.customPages || [];
  const p = pages.find((x) => x.id === openId);
  if (p) return page(mount, p, go);
  mount.innerHTML = `<h2>Mine sider</h2>
    <p class="muted">Bed Jarvis i chatten om en side, fx “lav en side med mine faste kunder, adresser og priser” eller “lav en tjekliste til hovedrengøring”.</p>
    ${pages.length ? `<div class="card" style="padding:4px 16px">${pages.map((x) => `
      <button class="item linkrow" data-page="${esc(x.id)}" type="button" style="width:100%;text-align:left">
        <div class="body"><b>${esc(x.title)}</b><div class="sub">${esc(new Date(x.updatedAt || x.createdAt).toLocaleDateString("da-DK"))}</div></div></button>`).join("")}</div>`
      : `<div class="empty">Ingen sider endnu.</div>`}
    <button class="btn" id="pgNew" type="button">Bed Jarvis om en side</button>`;
  $$("[data-page]", mount).forEach((b) => (b.onclick = () => { openId = b.dataset.page; renderPages(mount, { go }); }));
  $("#pgNew").onclick = () => askJarvis(go, "Lav en ny side til mig om: ");
}

function page(mount, p, go) {
  mount.innerHTML = `<div class="row" style="justify-content:space-between;align-items:center">
      <button class="btn ghost sm" id="pgBack" type="button">← Mine sider</button>
      <div class="row" style="gap:6px"><button class="btn ghost sm" id="pgEdit" type="button">Redigér</button>
      <button class="btn ghost sm" id="pgAsk" type="button">Bed Jarvis ændre</button>
      <button class="btn ghost sm" id="pgDel" type="button">Slet</button></div></div>
    <h2>${esc(p.title)}</h2>
    <article class="card content page-body" id="pgBody">${md(p.content)}</article>`;
  $("#pgBack").onclick = () => { openId = null; renderPages(mount, { go }); };
  $("#pgDel").onclick = () => {
    if (!confirm(`Slet siden “${p.title}”?`)) return;
    state.settings.customPages = (state.settings.customPages || []).filter((x) => x.id !== p.id); save("settings");
    openId = null; renderPages(mount, { go });
  };
  $("#pgAsk").onclick = () => askJarvis(go, `Opdatér siden “${p.title}” (brug page_create med samme titel og hele det nye indhold): `);
  $("#pgEdit").onclick = () => {
    $("#pgBody").outerHTML = `<form class="card" id="pgForm"><textarea id="pgText" rows="16" style="width:100%">${esc(p.content)}</textarea>
      <div class="row" style="gap:8px;margin-top:8px"><button class="btn sm" type="submit">Gem</button></div></form>`;
    $("#pgForm").onsubmit = (e) => { e.preventDefault(); p.content = $("#pgText").value.slice(0, 20000); p.updatedAt = Date.now(); save("settings"); toast("Gemt"); page(mount, p, go); };
  };
}

function askJarvis(go, prefix) {
  go("chat");
  setTimeout(() => { const i = $("#input"); if (i) { i.value = prefix; i.focus(); i.setSelectionRange(prefix.length, prefix.length); } }, 80);
}

/** Når chatten laver en side med en titel der findes, erstattes den (så "opdatér siden" virker). Ren funktion. */
export function upsertPage(pages, p) {
  const i = (pages || []).findIndex((x) => x.title.toLowerCase() === p.title.toLowerCase());
  if (i < 0) return [...(pages || []), p];
  const next = [...pages]; next[i] = { ...pages[i], content: p.content, updatedAt: Date.now() };
  return next;
}
