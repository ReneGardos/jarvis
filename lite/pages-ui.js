// Mine sider: sider som Jarvis har lavet i chatten (fx "lav en side med mine faste kunder og priser").
// Indholdet er markdown og vises med den sikre renderer – AI'en kan ikke indsætte HTML eller script.
import { $, $$, esc, generate, save, state, toast } from "./core.js";
import { md } from "./md.js";

let openId = null;
export function openPage(id) { openId = id; }

/** Omskriv kun den markerede del af teksten efter en instruks (som Canvas). Ren funktion til at bygge prompten. */
export function rewritePrompt(full, selected, instruction) {
  return [{ role: "system", content: "Du redigerer et dokument på dansk. Omskriv KUN det markerede afsnit efter instruksen, så det passer ind i resten. Svar kun med den nye tekst – ingen forklaring, ingen anførselstegn." },
    { role: "user", content: `Dokument (til kontekst):\n${String(full).slice(0, 6000)}\n\nMarkeret tekst:\n${selected}\n\nInstruks: ${instruction}` }];
}

export function renderPages(mount, { go }) {
  const pages = state.settings.customPages || [];
  const p = pages.find((x) => x.id === openId);
  if (p) return page(mount, p, go);
  mount.innerHTML = `<div class="row" style="justify-content:space-between;align-items:center;gap:8px"><h2 style="margin:0">Mine sider</h2>
      <button class="btn" id="pgBlank" type="button">＋ Ny side</button></div>
    <p class="muted">Træk blokke ind på siden – overskrifter, nøgletal, tabeller, grafer, billeder, tjeklister og live-tal fra dit firma – eller skriv til Jarvis i chatten ved siden af, så bygger han siden, mens du ser på.</p>
    ${pages.length ? `<div class="card" style="padding:4px 16px">${pages.map((x) => `
      <div class="item linkrow pg-row"><button class="pg-open" data-page="${esc(x.id)}" type="button">
        <div class="body"><b>${esc(x.title)}</b><div class="sub">${x.blocks?.length ? `${x.blocks.length} blokke · ` : ""}${esc(new Date(x.updatedAt || x.createdAt).toLocaleDateString("da-DK"))}</div></div></button>
        ${x.blocks?.some((b) => b.type !== "text") ? "" : `<button class="btn ghost sm" data-doc="${esc(x.id)}" type="button">Dokument</button>`}</div>`).join("")}</div>`
      : `<div class="empty">Ingen sider endnu.</div>`}
    <form class="studio-ask inline" id="pgBuild" autocomplete="off"><span class="studio-ask-dot" aria-hidden="true"></span>
      <input id="pgBuildIn" placeholder="Beskriv siden, fx “tilbudsoversigt med status og samlet beløb”" aria-label="Beskriv en ny side"/>
      <button class="btn sm" type="submit">Byg</button></form>
    <button class="btn ghost" id="pgNew" type="button" style="margin-top:8px">Eller skriv det i chatten</button>`;
  $$("[data-page]", mount).forEach((b) => (b.onclick = () => import("./studio.js").then((m) => m.openStudio(b.dataset.page, { fresh: true, workspace: true }))));
  $("#pgBlank").onclick = () => import("./studio.js").then((m) => m.newPage());
  $$("[data-doc]", mount).forEach((b) => (b.onclick = (e) => { e.stopPropagation(); openId = b.dataset.doc; renderPages(mount, { go }); }));
  $("#pgNew").onclick = () => askJarvis(go, "Lav en side med ");
  $("#pgBuild").onsubmit = (e) => { e.preventDefault(); const v = $("#pgBuildIn").value.trim(); if (v) import("./studio.js").then((m) => m.buildPage(v)); };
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
      <div class="pg-ai"><input id="pgInstr" placeholder="Markér tekst og skriv hvad Jarvis skal gøre, fx “gør det kortere” eller “mere professionelt”"/>
        <button class="btn sub sm" type="button" id="pgRewrite">Omskriv markering</button></div>
      <div class="row" style="gap:8px;margin-top:8px"><button class="btn sm" type="submit">Gem</button></div></form>`;
    $("#pgRewrite").onclick = async () => {
      const ta = $("#pgText"), a = ta.selectionStart, b = ta.selectionEnd, instr = $("#pgInstr").value.trim();
      const whole = a === b;                         // intet markeret = hele dokumentet
      const sel = whole ? ta.value : ta.value.slice(a, b);
      if (!instr) return toast("Skriv hvad Jarvis skal gøre");
      const btn = $("#pgRewrite"); btn.disabled = true; btn.textContent = "Skriver…";
      try {
        const out = (await generate(rewritePrompt(ta.value, sel, instr), { temperature: 0.4, max_tokens: 1500 })).trim();
        ta.value = whole ? out : ta.value.slice(0, a) + out + ta.value.slice(b);
        ta.focus(); if (!whole) ta.setSelectionRange(a, a + out.length);
        toast("Omskrevet – tryk Gem for at beholde det");
      } catch (e) { toast(e.message, 5000); }
      finally { btn.disabled = false; btn.textContent = "Omskriv markering"; }
    };
    $("#pgForm").onsubmit = (e) => { e.preventDefault(); p.content = $("#pgText").value.slice(0, 20000); delete p.blocks; p.updatedAt = Date.now(); save("settings"); toast("Gemt"); page(mount, p, go); };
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
  const next = [...pages]; next[i] = { ...pages[i], content: p.content, ...(p.blocks ? { blocks: p.blocks } : {}), updatedAt: Date.now() };
  return next;
}
