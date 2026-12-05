// Studio: siden kommer op, mens du skriver med Jarvis.
// Skriv i chatten "lav en side med …" → siden materialiserer ved siden af chatten (computer/iPad) eller som et
// panel der glider op (telefon). Blokkene kan trækkes rundt, gøres halv/fuld bredde, redigeres og slettes,
// og du kan bede Jarvis ændre siden direkte herfra. Slip en CSV-fil på siden → tabel og graf.
import { $, $$, esc, generate, save, state, toast, uid } from "./core.js";
import { BLOCK_TYPES, blankBlock, blockBody, blocksOf, csvToBlocks, fromLines, normalizeBlocks, pagePrompt, pageText, parsePageJson, toLines } from "./blocks.js";
import { moveItem, sortable } from "./dnd.js";
import * as Pulse from "./pulse.js";
import { widgetFrom } from "./chat-actions.js";

let go = () => {};
let openId = null, root = null, unsort = null;

export function initStudio(deps) { go = deps.go || go; }
export const studioOpenId = () => openId;

const pages = () => state.settings.customPages || (state.settings.customPages = []);
const find = (id) => pages().find((p) => p.id === id);
const wide = () => matchMedia("(min-width: 1100px)").matches;

function persist(p) {
  p.blocks = normalizeBlocks(p.blocks);
  p.content = pageText(p.blocks).slice(0, 20000);
  p.updatedAt = Date.now();
  save("settings");
}

function ensureRoot() {
  if (root?.isConnected) return root;
  root = document.createElement("aside");
  root.id = "studio"; root.className = "studio hidden";
  root.setAttribute("aria-label", "Side");
  root.innerHTML = `
    <div class="studio-scan" aria-hidden="true"></div>
    <header class="studio-head">
      <div class="studio-id"><span class="studio-tag" id="stTag">SIDE</span><h2 id="stTitle" tabindex="0" title="Tryk for at omdøbe"></h2></div>
      <div class="studio-actions">
        <button class="iconbtn" id="stAdd" type="button" aria-label="Tilføj blok" title="Tilføj blok">＋</button>
        <button class="iconbtn" id="stPin" type="button" aria-label="Fastgør til forsiden" title="Fastgør til forsiden">⌖</button>
        <button class="iconbtn" id="stMax" type="button" aria-label="Fuld skærm" title="Fuld skærm">⤢</button>
        <button class="iconbtn" id="stClose" type="button" aria-label="Luk siden" title="Luk">✕</button>
      </div>
    </header>
    <div class="studio-menu hidden" id="stMenu" role="menu">${Object.entries(BLOCK_TYPES).map(([k, v]) => `<button type="button" role="menuitem" data-add="${k}">${esc(v)}</button>`).join("")}</div>
    <div class="studio-body" id="stBody"><div class="studio-grid" id="stGrid"></div></div>
    <div class="studio-drop" aria-hidden="true"><div>Slip filen her<small>CSV → tabel og graf · tekst → tekstblok</small></div></div>
    <form class="studio-ask" id="stAsk" autocomplete="off">
      <span class="studio-ask-dot" aria-hidden="true"></span>
      <input id="stAskIn" placeholder="Bed Jarvis ændre siden, fx “tilføj en graf over omsætning”" aria-label="Bed Jarvis ændre siden"/>
      <button class="btn sm" type="submit">Byg</button>
    </form>`;
  document.body.appendChild(root);
  wireRoot();
  return root;
}

/** Åbn en side i Studio. fresh = den er lige blevet lavet (materialiser-effekt). */
export function openStudio(id, { fresh = false } = {}) {
  const p = find(id);
  if (!p) return toast("Siden findes ikke længere");
  openId = id; live = null;
  ensureRoot();
  root.classList.remove("building");
  root.classList.remove("hidden", "max");
  document.body.classList.add("studio-open");
  requestAnimationFrame(() => root.classList.add("in"));
  const wasLive = root.classList.contains("building");
  render(p, fresh);
  if (!wasLive) $("#stBody", root).scrollTop = 0;
  if (fresh) Pulse.flash("page");
}

export function closeStudio() {
  if (!root) return;
  openId = null;
  root.classList.remove("in");
  document.body.classList.remove("studio-open");
  setTimeout(() => { if (!openId) root.classList.add("hidden"); }, 260);
}

// ---------------- Live: siden bygger sig op, mens Jarvis skriver ----------------
let live = null;
/** Kaldes under streaming med de blokke, der er skrevet færdigt indtil nu. */
export function streamStudio(part) {
  if (!part) return;
  ensureRoot();
  if (!live) {
    live = { n: -1, title: "" }; openId = null;
    root.classList.remove("hidden", "max"); root.classList.add("building");
    document.body.classList.add("studio-open"); requestAnimationFrame(() => root.classList.add("in"));
    Pulse.flash("page");
  }
  if (part.blocks.length === live.n && part.title === live.title) return;
  const grid = $("#stGrid", root);
  // kun de nye blokke tilføjes, så de færdige ikke blinker
  if (part.blocks.length < live.n || live.n < 0) grid.innerHTML = "";
  $$(".skel", grid).forEach((x) => x.remove());
  part.blocks.slice(Math.max(0, live.n)).forEach((b, k) => grid.insertAdjacentHTML("beforeend", blockHtml(b, k)));
  grid.insertAdjacentHTML("beforeend", skeleton().split("</section>")[0] + "</section>");
  live.n = part.blocks.length; live.title = part.title;
  $("#stTitle", root).textContent = part.title || "Bygger side…";
  $("#stTag", root).textContent = `BYGGER · ${part.blocks.length} ${part.blocks.length === 1 ? "BLOK" : "BLOKKE"}`;
  const body = $("#stBody", root); body.scrollTop = body.scrollHeight;
}
/** Streaming slut. ok=false → luk igen (fx hvis siden ikke kunne gemmes). */
export function endStream(ok = true) {
  if (!live) return;
  live = null; root?.classList.remove("building");
  if (!ok && !openId) closeStudio();
}
export const isStreaming = () => !!live;

/** Opdater Studio hvis siden er åben (fx når chatten har ændret den). */
export function refreshStudio(id, fresh = true) { if (openId && (!id || id === openId)) { const p = find(openId); if (p) render(p, fresh); } }

/** Ny side ud fra en beskrivelse – bygges af Jarvis og åbner straks. */
export async function buildPage(instruction) {
  const tmp = { id: uid(), title: "Bygger…", blocks: [], createdAt: Date.now() };
  ensureRoot(); openId = tmp.id;
  root.classList.remove("hidden"); document.body.classList.add("studio-open"); requestAnimationFrame(() => root.classList.add("in"));
  $("#stTitle", root).textContent = "Bygger side…"; $("#stGrid", root).innerHTML = skeleton();
  root.classList.add("building");
  try {
    const out = parsePageJson(await generate(pagePrompt(null, instruction, profileText()), { json: true, temperature: 0.4, max_tokens: 2500 }));
    if (!out) throw new Error("Jarvis kunne ikke bygge siden – prøv at beskrive den lidt mere");
    const p = { ...tmp, title: out.title, blocks: out.blocks };
    pages().push(p); state.settings.customPages = pages().slice(-30); persist(p);
    root.classList.remove("building"); openStudio(p.id, { fresh: true });
  } catch (e) { root.classList.remove("building"); toast(e.message || String(e), 5000); closeStudio(); Pulse.flash("error"); }
}

function profileText() { const pr = state.settings.profile || {}; return [pr.navn, pr.firma, pr.om].filter(Boolean).join(" · ").slice(0, 400); }
const skeleton = () => Array.from({ length: 4 }, (_, i) => `<section class="blk skel w-${i === 1 || i === 2 ? "half" : "full"}" style="--i:${i}"><div class="sk"></div><div class="sk s2"></div></section>`).join("");

function blockHtml(b, k) {
  return `<section class="blk t-${b.type} w-${b.w}" data-id="${esc(b.id)}" style="--i:${k}">
    <header class="blk-h">
      <button class="blk-grip" type="button" aria-label="Træk for at flytte ${esc(BLOCK_TYPES[b.type])}" title="Træk for at flytte">⠿</button>
      <h3>${esc(b.title || "")}</h3>
      <div class="blk-tools">
        <button type="button" data-act="width" aria-label="Skift bredde" title="${b.w === "half" ? "Fuld bredde" : "Halv bredde"}">${b.w === "half" ? "⇤⇥" : "⇥⇤"}</button>
        <button type="button" data-act="edit" aria-label="Redigér" title="Redigér">✎</button>
        <button type="button" data-act="del" aria-label="Slet blok" title="Slet blok">✕</button>
      </div>
    </header>
    <div class="blk-b">${blockBody(b)}</div>
  </section>`;
}

function render(p, fresh = false) {
  const blocks = blocksOf(p);
  p.blocks = blocks;
  $("#stTitle", root).textContent = p.title;
  $("#stTag", root).textContent = `SIDE · ${blocks.length} ${blocks.length === 1 ? "BLOK" : "BLOKKE"}`;
  const grid = $("#stGrid", root);
  grid.innerHTML = blocks.length ? blocks.map(blockHtml).join("") : `<div class="studio-empty">Tom side. Tryk ＋ for en blok, eller bed Jarvis bygge den nedenfor.</div>`;
  root.classList.toggle("fresh", !!fresh);
  if (fresh) setTimeout(() => root?.classList.remove("fresh"), 1600);
  countUp(grid);
  unsort?.();
  unsort = sortable(grid, { item: ".blk", handle: ".blk-grip", onDrop: (from, to) => {
    const cur = find(openId); if (!cur) return;
    cur.blocks = moveItem(blocksOf(cur), from, to); persist(cur);
    $("#stTag", root).textContent = `SIDE · ${cur.blocks.length} BLOKKE`;
  } });
}

/** Tal tæller op fra 0 til værdien (beholder tekst før/efter tallet, fx "12.500 kr"). */
function countUp(scope) {
  if (document.documentElement.dataset.motion === "calm" || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  $$(".sv[data-count]", scope).forEach((el) => {
    const raw = el.dataset.count, m = raw.match(/-?\d[\d.]*(,\d+)?/);
    if (!m) return;
    const target = parseFloat(m[0].replace(/\./g, "").replace(",", ".")); if (!Number.isFinite(target) || Math.abs(target) < 2) return;
    const dec = (m[1] || "").length - 1, pre = raw.slice(0, m.index), post = raw.slice(m.index + m[0].length);
    const t0 = performance.now(), dur = 900;
    const tick = (now) => {
      const k = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - k, 3);
      el.textContent = pre + (target * e).toLocaleString("da-DK", { minimumFractionDigits: Math.max(0, dec), maximumFractionDigits: Math.max(0, dec) }) + post;
      if (k < 1 && el.isConnected) requestAnimationFrame(tick); else el.textContent = raw;
    };
    requestAnimationFrame(tick);
  });
}

function editBlock(sec, b) {
  const body = $(".blk-b", sec);
  const hint = { text: "Markdown", callout: "Tekst", stats: "Én pr. linje: Label | værdi | ændring", checklist: "Én pr. linje: [x] færdig / [ ] mangler",
    table: "Første linje er kolonner. Felter adskilles med |", chart: "Én pr. linje: Label | tal", links: "Én pr. linje: Navn | https://… eller chat/mail/tasks",
    timeline: "Én pr. linje: Hvornår | Hvad", progress: "Én pr. linje: Label | 0-100" }[b.type];
  sec.classList.add("editing");
  body.innerHTML = `<form class="blk-edit">
    <input name="btitle" placeholder="Overskrift (valgfri)" value="${esc(b.title || "")}"/>
    <textarea name="bbody" rows="${Math.min(14, Math.max(4, toLines(b).split("\n").length + 1))}">${esc(toLines(b))}</textarea>
    <div class="muted blk-hint">${esc(hint)}</div>
    <div class="row" style="gap:6px"><button class="btn sm" type="submit">Gem</button><button class="btn ghost sm" type="button" data-cancel>Annullér</button></div></form>`;
  const f = $("form", body), fT = $("[name=btitle]", f), fB = $("[name=bbody]", f);
  fB.focus();
  f.onsubmit = (e) => {
    e.preventDefault();
    const nb = fromLines({ ...b, title: fT.value.trim() }, fB.value);
    if (!nb) return toast("Blokken blev tom – skriv noget, eller slet den");
    const cur = find(openId); cur.blocks = blocksOf(cur).map((x) => (x.id === b.id ? nb : x)); persist(cur); render(cur);
  };
  $("[data-cancel]", f).onclick = () => render(find(openId));
}

function wireRoot() {
  $("#stClose", root).onclick = closeStudio;
  $("#stMax", root).onclick = () => root.classList.toggle("max");
  $("#stAdd", root).onclick = (e) => { e.stopPropagation(); $("#stMenu", root).classList.toggle("hidden"); };
  document.addEventListener("click", (e) => { if (root && !e.target.closest("#stMenu, #stAdd")) $("#stMenu", root)?.classList.add("hidden"); });
  $("#stMenu", root).onclick = (e) => {
    const t = e.target.closest("[data-add]")?.dataset.add; if (!t) return;
    $("#stMenu", root).classList.add("hidden");
    const cur = find(openId); if (!cur) return;
    const b = blankBlock(t); cur.blocks = [...blocksOf(cur), b]; persist(cur); render(cur);
    const sec = $(`.blk[data-id="${b.id}"]`, root); sec?.scrollIntoView({ behavior: "smooth", block: "center" }); if (sec) editBlock(sec, b);
  };
  $("#stPin", root).onclick = () => {
    const cur = find(openId); if (!cur) return;
    const ws = state.settings.customWidgets || [];
    if (ws.some((w) => (w.items || []).includes(`${cur.title}|page:${cur.id}`))) return toast("Siden ligger allerede på forsiden");
    state.settings.customWidgets = [...ws, widgetFrom({ kind: "links", title: cur.title, items: [`${cur.title}|page:${cur.id}`] })].slice(-20);
    save("settings"); toast("Fastgjort til forsiden");
  };
  const titleEl = $("#stTitle", root);
  const rename = () => {
    const cur = find(openId); if (!cur) return;
    const t = prompt("Sidens navn", cur.title); if (!t?.trim()) return;
    cur.title = t.trim().slice(0, 80); persist(cur); titleEl.textContent = cur.title;
  };
  titleEl.onclick = rename; titleEl.onkeydown = (e) => { if (e.key === "Enter") rename(); };

  // Blokkenes knapper, tjeklister og links
  $("#stGrid", root).addEventListener("click", (e) => {
    const cur = find(openId); if (!cur) return;
    const sec = e.target.closest(".blk"); const b = sec && blocksOf(cur).find((x) => x.id === sec.dataset.id);
    const act = e.target.closest("[data-act]")?.dataset.act;
    if (act && b) {
      if (act === "del") { sec.classList.add("leaving"); setTimeout(() => { cur.blocks = blocksOf(cur).filter((x) => x.id !== b.id); persist(cur); render(cur); }, 220); }
      if (act === "width") { cur.blocks = blocksOf(cur).map((x) => (x.id === b.id ? { ...x, w: x.w === "half" ? "full" : "half" } : x)); persist(cur); render(cur); }
      if (act === "edit") editBlock(sec, b);
      return;
    }
    const g = e.target.closest("[data-go]"); if (g) { if (!wide()) closeStudio(); return go(g.dataset.go); }
    const op = e.target.closest("[data-open-page]"); if (op) return openStudio(op.dataset.openPage, { fresh: true });
  });
  $("#stGrid", root).addEventListener("change", (e) => {
    const k = e.target.dataset.check; if (k == null) return;
    const cur = find(openId); const sec = e.target.closest(".blk");
    cur.blocks = blocksOf(cur).map((x) => (x.id === sec.dataset.id ? { ...x, items: x.items.map((it, i) => (i === +k ? { ...it, done: e.target.checked } : it)) } : x));
    persist(cur);
    const bb = cur.blocks.find((x) => x.id === sec.dataset.id);
    e.target.closest("li").classList.toggle("done", e.target.checked);
    const m = $(".cl-meter span", sec); if (m) m.style.width = Math.round((bb.items.filter((i) => i.done).length / bb.items.length) * 100) + "%";
    if (bb.items.every((i) => i.done)) Pulse.flash("success");
  });

  // Bed Jarvis ændre siden
  $("#stAsk", root).onsubmit = async (e) => {
    e.preventDefault();
    const inp = $("#stAskIn", root), instr = inp.value.trim(); if (!instr) return;
    const cur = find(openId); if (!cur) return buildPage(instr);
    inp.value = ""; inp.disabled = true; root.classList.add("building");
    try {
      const out = parsePageJson(await generate(pagePrompt(cur, instr, profileText()), { json: true, temperature: 0.35, max_tokens: 3000 }));
      if (!out) throw new Error("Jarvis svarede ikke med en gyldig side – prøv igen med andre ord");
      cur.blocks = out.blocks; if (out.title && out.title !== "Ny side") cur.title = out.title;
      persist(cur); render(cur, true); Pulse.flash("page");
    } catch (err) { toast(err.message || String(err), 5000); inp.value = instr; Pulse.flash("error"); }
    finally { inp.disabled = false; root.classList.remove("building"); }
  };

  // Slip filer på siden
  let depth = 0;
  root.addEventListener("dragenter", (e) => { if ([...(e.dataTransfer?.types || [])].includes("Files")) { depth++; root.classList.add("drop"); e.preventDefault(); } });
  root.addEventListener("dragover", (e) => { if (root.classList.contains("drop")) e.preventDefault(); });
  root.addEventListener("dragleave", () => { if (--depth <= 0) { depth = 0; root.classList.remove("drop"); } });
  root.addEventListener("drop", async (e) => {
    e.preventDefault(); depth = 0; root.classList.remove("drop");
    const cur = find(openId); if (!cur) return;
    const add = [];
    for (const f of [...(e.dataTransfer?.files || [])].slice(0, 5)) {
      if (f.size > 2e6) { toast(`${f.name} er for stor (maks 2 MB)`); continue; }
      const text = await f.text().catch(() => "");
      if (/\.(csv|tsv)$/i.test(f.name) || /text\/csv/.test(f.type)) add.push(...csvToBlocks(text, f.name));
      else if (/^text\//.test(f.type) || /\.(md|txt|json)$/i.test(f.name)) { const b = normalizeBlocks([{ type: "text", title: f.name, md: /\.json$/i.test(f.name) ? "```json\n" + text.slice(0, 8000) + "\n```" : text }]); add.push(...b); }
      else toast(`${f.name}: kun CSV- og tekstfiler kan lægges på en side`);
    }
    if (!add.length) return;
    cur.blocks = [...blocksOf(cur), ...add]; persist(cur); render(cur, true); Pulse.flash("page");
    toast(`${add.length} ${add.length === 1 ? "blok" : "blokke"} tilføjet`);
  });

  // Esc lukker
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && openId && !e.target.closest?.(".blk-edit")) closeStudio(); });
}
