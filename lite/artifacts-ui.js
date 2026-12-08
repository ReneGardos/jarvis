// Artefakt-panelet: live forhåndsvisning af sider, apps, SVG og diagrammer fra chatten (som Claudes artefakter).
// Computer (≥ 1100 px): panel til højre, chatten rykker til side. Telefon: fuld skærm, der glider op.
// Siden kører i en iframe med sandbox UDEN allow-same-origin → den kan ikke læse Jarvis' login, data eller nøgler.
import { artifactDoc, collectVersions, findArtifacts, fileName, fixPrompt, KIND_LABEL, mimeOf, versionOf } from "./artifacts.js";
import { esc } from "./md.js";
import { ic } from "./icons.js";
import { stripActions, toast } from "./core.js";

const strip = (t) => stripActions(String(t || ""));
let panel = null, cur = null;   // cur = { conv, key, list, k, tab, err }

const isDark = () => !document.documentElement.dataset.theme?.includes("light");
const wide = () => matchMedia("(min-width: 1100px)").matches;

// ---------------- Kort i chat-boblen ----------------
function cardHTML(a, v, { live = false } = {}) {
  const sub = live ? `Skriver … ${a.lines} linjer` : `${KIND_LABEL[a.kind]}${v.total > 1 ? ` · version ${v.n} af ${v.total}` : ""} · ${a.lines} linjer`;
  return `<div class="art-card${live ? " live" : ""}" ${live ? "" : `data-art-open="${esc(a.key)}" data-art-block="${a.block}" role="button" tabindex="0"`} aria-label="Åbn ${esc(a.title)}">
    <span class="art-ic">${ic(a.kind === "mermaid" ? "chart" : a.kind === "svg" ? "image" : "code", 20)}</span>
    <span class="art-txt"><b>${esc(a.title)}</b><small>${esc(sub)}</small></span>
    ${live ? `<span class="art-spin" aria-hidden="true"></span>` : `<span class="art-go">${ic("eye", 16)}<span>Åbn</span></span>`}
  </div>`;
}

/** Erstatter artefakt-kodeblokkene i en færdig boble med et kort (koden ses i panelets "Kode"-fane). */
export function decorateBubble(el, m, i, conv) {
  const content = el.querySelector(".content");
  if (!content || !m?.content) return [];
  const arts = findArtifacts(strip(m.content)).filter((a) => a.done);
  if (!arts.length) return arts;
  const blocks = content.querySelectorAll(":scope > .codeblock");
  const versions = collectVersions(conv.messages, strip);
  for (const a of arts) {
    const cb = blocks[a.block]; if (!cb) continue;
    const v = versionOf(versions, a.key, i, a.block);
    cb.insertAdjacentHTML("beforebegin", cardHTML(a, v));
    cb.remove();
  }
  return arts;
}

/** Under streaming: vis et "Skriver …"-kort i stedet for tusindvis af linjer kode, der ruller forbi. */
export function decorateLive(content, text) {
  if (!content) return;
  const arts = findArtifacts(strip(text));
  if (!arts.length) return;
  const blocks = content.querySelectorAll(":scope > .codeblock");
  for (const a of arts) {
    const cb = blocks[a.block]; if (!cb) continue;
    cb.insertAdjacentHTML("beforebegin", cardHTML(a, { n: 1, total: 1 }, { live: !a.done }));
    cb.remove();
  }
}

/** Klik på et kort i chatten (event delegation fra chat-containeren). */
export function wireChatArtifacts(chat, getConv) {
  const open = (e) => {
    const c = e.target.closest("[data-art-open]"); if (!c) return;
    if (e.type === "keydown" && e.key !== "Enter" && e.key !== " ") return;
    e.preventDefault();
    const i = c.closest("[data-i]")?.dataset.i;
    openArtifact(getConv(), c.dataset.artOpen, { msg: i == null ? undefined : +i, block: +c.dataset.artBlock });
  };
  chat.addEventListener("click", open);
  chat.addEventListener("keydown", open);
}

// ---------------- Panelet ----------------
function ensurePanel() {
  if (panel && document.body.contains(panel)) return panel;
  panel = document.createElement("aside");
  panel.className = "artp";
  panel.id = "artPanel";
  panel.setAttribute("aria-label", "Artefakt");
  panel.innerHTML = `
    <header class="artp-head">
      <button class="artp-x" data-a="close" type="button" aria-label="Luk">${ic("close", 18)}</button>
      <div class="artp-id"><b class="artp-title"></b><small class="artp-sub"></small></div>
      <div class="artp-ver" hidden><button data-a="prev" type="button" aria-label="Forrige version">‹</button><span></span><button data-a="next" type="button" aria-label="Næste version">›</button></div>
    </header>
    <div class="artp-bar">
      <div class="artp-tabs" role="tablist">
        <button role="tab" data-art-tab="view" type="button">${ic("eye", 15)}<span>Vis</span></button>
        <button role="tab" data-art-tab="code" type="button">${ic("code", 15)}<span>Kode</span></button>
      </div>
      <span class="artp-sp"></span>
      <button class="artp-b" data-a="reload" type="button" title="Genindlæs" aria-label="Genindlæs">${ic("refresh", 16)}</button>
      <button class="artp-b" data-a="copy" type="button" title="Kopiér koden" aria-label="Kopiér koden">${ic("copy", 16)}</button>
      <button class="artp-b" data-a="dl" type="button" title="Hent filen" aria-label="Hent filen">${ic("down", 16)}</button>
      <button class="artp-b artp-maxb" data-a="max" type="button" title="Fuld bredde" aria-label="Fuld bredde">${ic("arrow", 16)}</button>
    </div>
    <div class="artp-err" hidden role="alert"><span></span><button class="btn sm" data-a="fix" type="button">${ic("spark", 14)} Bed Jarvis rette fejlen</button></div>
    <div class="artp-body">
      <iframe class="artp-frame" title="Forhåndsvisning" sandbox="allow-scripts allow-forms allow-modals allow-pointer-lock allow-downloads" referrerpolicy="no-referrer"></iframe>
      <pre class="artp-code" hidden><code></code></pre>
    </div>`;
  document.body.appendChild(panel);
  panel.addEventListener("click", onPanelClick);
  addEventListener("message", onFrameMessage);
  addEventListener("keydown", (e) => { if (e.key === "Escape" && document.body.classList.contains("art-open")) closeArtifact(); });
  return panel;
}

function onFrameMessage(e) {
  if (!cur || !panel) return;
  const f = panel.querySelector(".artp-frame");
  if (e.source !== f?.contentWindow || !e.data?.jarvisArt || !e.data.err) return;
  if (cur.err) return;                                        // vis kun den første fejl
  cur.err = String(e.data.err);
  const box = panel.querySelector(".artp-err");
  box.querySelector("span").textContent = "Fejl i siden: " + cur.err;
  box.hidden = false;
}

function onPanelClick(e) {
  const tab = e.target.closest("[data-art-tab]");
  if (tab && cur) { cur.tab = tab.dataset.artTab; paint(false); return; }
  const b = e.target.closest("[data-a]"); if (!b || !cur) return;
  const a = cur.list[cur.k];
  switch (b.dataset.a) {
    case "close": closeArtifact(); break;
    case "prev": if (cur.k > 0) { cur.k--; paint(true); } break;
    case "next": if (cur.k < cur.list.length - 1) { cur.k++; paint(true); } break;
    case "reload": paint(true); break;
    case "max": panel.classList.toggle("max"); break;
    case "copy":
      (navigator.clipboard?.writeText(a.code) || Promise.reject()).then(() => toast("Koden er kopieret")).catch(() => toast("Kunne ikke kopiere"));
      break;
    case "dl": {
      const url = URL.createObjectURL(new Blob([a.code], { type: mimeOf(a) + ";charset=utf-8" }));
      const l = document.createElement("a"); l.href = url; l.download = fileName(a); document.body.appendChild(l); l.click(); l.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      break;
    }
    case "fix": {
      const text = fixPrompt(a, cur.err);
      if (!wide()) closeArtifact();
      dispatchEvent(new CustomEvent("jarvis:ask", { detail: text }));
      break;
    }
  }
}

function paint(reload) {
  if (!cur || !panel) return;
  const a = cur.list[cur.k];
  panel.querySelector(".artp-title").textContent = a.title;
  panel.querySelector(".artp-sub").textContent = `${KIND_LABEL[a.kind]} · ${a.lines} linjer`;
  const ver = panel.querySelector(".artp-ver");
  ver.hidden = cur.list.length < 2;
  ver.querySelector("span").textContent = `v${cur.k + 1} / ${cur.list.length}`;
  ver.querySelector('[data-a="prev"]').disabled = cur.k === 0;
  ver.querySelector('[data-a="next"]').disabled = cur.k === cur.list.length - 1;
  panel.querySelectorAll("[data-art-tab]").forEach((t) => t.setAttribute("aria-selected", String(t.dataset.artTab === cur.tab)));
  const f = panel.querySelector(".artp-frame"), pre = panel.querySelector(".artp-code");
  f.hidden = cur.tab !== "view"; pre.hidden = cur.tab !== "code";
  if (cur.tab === "code") pre.querySelector("code").textContent = a.code;
  if (reload || f.dataset.src !== `${cur.key}:${cur.k}`) {
    cur.err = null; panel.querySelector(".artp-err").hidden = true;
    f.dataset.src = `${cur.key}:${cur.k}`;
    f.srcdoc = artifactDoc(a, { dark: a.kind !== "html" && isDark() });
  }
}

/** Åbn et artefakt. `ref` peger på den version, der blev trykket på (ellers vises den nyeste). */
export function openArtifact(conv, key, ref = {}) {
  if (!conv) return false;
  const versions = collectVersions(conv.messages, strip);
  const list = versions.get(key);
  if (!list?.length) { toast("Artefaktet findes ikke længere i samtalen"); return false; }
  let k = list.length - 1;
  if (Number.isInteger(ref.msg)) {
    const hit = list.findIndex((v) => v.msg === ref.msg && (ref.block == null || v.block === ref.block));
    if (hit >= 0) k = hit;
  }
  ensurePanel();
  const same = cur && cur.key === key && cur.conv === conv;
  cur = { conv, key, list, k, tab: same ? cur.tab : "view", err: null };
  paint(true);
  document.body.classList.add("art-open");
  requestAnimationFrame(() => panel.classList.add("in"));
  return true;
}

export function closeArtifact() {
  if (!panel) return;
  panel.classList.remove("in", "max");
  document.body.classList.remove("art-open");
  const f = panel.querySelector(".artp-frame");
  setTimeout(() => { if (!document.body.classList.contains("art-open")) { f.srcdoc = ""; f.dataset.src = ""; } }, 400);
  cur = null;
}

export const artifactOpen = () => !!cur;

/** Efter et nyt svar: åbn det nyeste artefakt automatisk på computer (på telefon trykker man på kortet). */
export function autoOpenLatest(conv) {
  const i = conv?.messages?.length - 1, m = conv?.messages?.[i];
  if (!m || m.role !== "assistant" || m.error) return false;
  const arts = findArtifacts(strip(m.content)).filter((a) => a.done);
  if (!arts.length) return false;
  const a = arts[arts.length - 1];
  if (wide() || cur) return openArtifact(conv, a.key, { msg: i, block: a.block });
  return false;
}

/** Skift af samtale/side: luk panelet, hvis det hører til en anden samtale. */
export function syncPanel(conv) { if (cur && cur.conv !== conv) closeArtifact(); }
