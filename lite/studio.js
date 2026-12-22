// Studio: byg sider med træk og slip og med Jarvis i en chat ved siden af.
// · Paletten (venstre/øverst): træk blokke ind på siden – overskrift, tekst, nøgletal, tabel, graf, billede,
//   tjekliste, tidslinje … og live-blokke med appens egne tal (firmaets omsætning, ubetalte fakturaer, opgaver).
// · Siden (midten): træk blokkene rundt, halv/fuld bredde, redigér, slet, fortryd. Slip CSV, tekst og billeder.
// · Chatten (højre/nederst): skriv hvad siden skal kunne – Jarvis svarer og bygger siden live, blok for blok.
// Fra hovedchatten ("lav en side med …") materialiserer siden ved siden af chatten som før.
import { $, $$, esc, generate, save, state, toast, uid } from "./core.js";
import { BLOCK_TYPES, LIVE_SOURCES, PALETTE, blankBlock, blockBody, blocksOf, csvToBlocks, fromLines, normalizeBlocks, pagePrompt, pageText, parsePageJson,
  parseStudioReply, partialStudio, setLiveResolver, studioChatPrompt, toLines } from "./blocks.js";
import { moveItem, paletteDrag, sortable } from "./dnd.js";
import { firmPageBlocks, liveBlock } from "./live-blocks.js";
import * as Pulse from "./pulse.js";
import { widgetFrom } from "./chat-actions.js";
import { queue as voiceQueue, register as registerVoice } from "./live-voice.js";

setLiveResolver((b) => liveBlock(b, state));

let go = () => {};
let openId = null, root = null, unsort = null, busy = false;
const undo = new Map();   // side-id → tidligere blokke (kun i hukommelsen)

export function initStudio(deps) { go = deps.go || go; }
export const studioOpenId = () => openId;

// Stemmen: når Studio er åben, går hver sætning direkte til Studios chat, og siden bygger sig op, mens du taler videre.
const voiceQ = voiceQueue();
registerVoice({
  name: "studio",
  live: () => !!(openId && root?.classList.contains("in") && document.body.classList.contains("studio-open")),
  hear: (text) => { const id = openId; voiceQ(async () => { while (busy) await new Promise((r) => setTimeout(r, 150)); if (id && find(id)) await sendChat(text, id); }); },
});

const pages = () => state.settings.customPages || (state.settings.customPages = []);
const find = (id) => pages().find((p) => p.id === id);
const wide = () => matchMedia("(min-width: 1100px)").matches;

function persist(p) {
  p.blocks = normalizeBlocks(p.blocks);
  p.content = pageText(p.blocks).slice(0, 20000);
  p.updatedAt = Date.now();
  save("settings");
}
function remember(p) {
  const st = undo.get(p.id) || [];
  st.push(JSON.stringify({ title: p.title, blocks: blocksOf(p) }));
  undo.set(p.id, st.slice(-15));
  updateUndo();
}
function updateUndo() { const b = root && $("#stUndo", root); if (b) b.disabled = !(undo.get(openId) || []).length; }

const paletteHtml = () => `<div class="pal-h">Træk ind på siden <small>eller tryk for at tilføje nederst</small></div>
  ${PALETTE.map(([group, items]) => `<div class="pal-g"><div class="pal-gh">${esc(group)}</div><div class="pal-items">${items.map(([type, sym, desc, name]) =>
    `<button class="pal-tile ${type.startsWith("live:") ? "live" : ""}" type="button" data-add="${esc(type)}" title="${esc(desc)}"><i aria-hidden="true">${esc(sym)}</i><span><b>${esc(name || BLOCK_TYPES[type])}</b><small>${esc(desc)}</small></span></button>`).join("")}</div></div>`).join("")}`;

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
        <button class="iconbtn st-tg" id="stPalT" type="button" aria-label="Vis blokke" aria-pressed="false" title="Blokke">▦</button>
        <button class="iconbtn st-tg" id="stChatT" type="button" aria-label="Vis chat" aria-pressed="false" title="Chat med Jarvis">✦</button>
        <button class="iconbtn" id="stUndo" type="button" aria-label="Fortryd" title="Fortryd" disabled>↶</button>
        <button class="iconbtn" id="stPin" type="button" aria-label="Fastgør til forsiden" title="Fastgør til forsiden">⌖</button>
        <button class="iconbtn" id="stMax" type="button" aria-label="Fuld skærm" title="Fuld skærm">⤢</button>
        <button class="iconbtn" id="stClose" type="button" aria-label="Luk siden" title="Luk">✕</button>
      </div>
    </header>
    <div class="studio-work">
      <nav class="st-pal" id="stPal" aria-label="Blokke">${paletteHtml()}</nav>
      <div class="studio-body" id="stBody"><div class="studio-grid" id="stGrid"></div></div>
      <section class="st-chat" id="stChat" aria-label="Chat om siden">
        <div class="st-thread" id="stThread" aria-live="polite"></div>
        <form class="studio-ask" id="stAsk" autocomplete="off">
          <span class="studio-ask-dot" aria-hidden="true"></span>
          <textarea id="stAskIn" rows="1" placeholder="Fortæl Jarvis hvad siden skal vise …" aria-label="Skriv til Jarvis om siden"></textarea>
          <button class="btn sm" type="submit">Send</button>
        </form>
      </section>
    </div>
    <div class="studio-drop" aria-hidden="true"><div>Slip filen her<small>CSV → tabel og graf · billede → billedblok · tekst → tekstblok</small></div></div>`;
  document.body.appendChild(root);
  wireRoot();
  return root;
}

function setPanels({ pal, chat } = {}) {
  if (pal != null) { root.classList.toggle("pal-on", pal); $("#stPalT", root).setAttribute("aria-pressed", String(pal)); }
  if (chat != null) { root.classList.toggle("chat-on", chat); $("#stChatT", root).setAttribute("aria-pressed", String(chat)); }
}

/** Åbn en side i Studio. fresh = lige lavet (materialiser-effekt). workspace = fuld arbejdsflade med blokke og chat. */
export function openStudio(id, { fresh = false, workspace = false } = {}) {
  const p = find(id);
  if (!p) return toast("Siden findes ikke længere");
  const same = openId === id && root?.classList.contains("in");
  openId = id; live = null;
  ensureRoot();
  root.classList.remove("building", "hidden");
  if (!same) {
    root.classList.toggle("max", workspace);
    setPanels({ pal: workspace || (!blocksOf(p).length), chat: workspace || !!(p.chat || []).length });
  }
  document.body.classList.add("studio-open");
  requestAnimationFrame(() => root.classList.add("in"));
  render(p, fresh);
  renderThread(p);
  if (!same) $("#stBody", root).scrollTop = 0;
  updateUndo();
  if (fresh) Pulse.flash("page");
}

export function closeStudio() {
  if (!root) return;
  openId = null;
  root.classList.remove("in");
  document.body.classList.remove("studio-open");
  setTimeout(() => { if (!openId) root.classList.add("hidden"); }, 260);
}

/** Ny tom side, der åbner som arbejdsflade (træk blokke ind eller skriv til Jarvis). */
export function newPage(title = "Ny side") {
  const p = { id: uid(), title, blocks: [], chat: [], createdAt: Date.now() };
  pages().push(p); state.settings.customPages = pages().slice(-30); persist(p);
  openStudio(p.id, { fresh: true, workspace: true });
  setTimeout(() => $("#stAskIn", root)?.focus({ preventScroll: true }), 300);
  return p;
}

/** Side over et firma med live-blokke (nøgletal, omsætning, kunder, fakturaer, besøg). */
export function createFirmPage(firm) {
  const title = `${firm.navn} – overblik`;
  const ex = pages().find((p) => p.title === title);
  if (ex) return openStudio(ex.id, { fresh: true, workspace: true });
  const p = { id: uid(), title, blocks: firmPageBlocks(firm), chat: [{ role: "jarvis", text: `Siden viser ${firm.navn}s tal live og opdaterer sig selv. Træk flere blokke ind, eller bed mig om ændringer.`, ts: Date.now() }], createdAt: Date.now() };
  pages().push(p); state.settings.customPages = pages().slice(-30); persist(p);
  openStudio(p.id, { fresh: true, workspace: true });
}

// ---------------- Live: siden bygger sig op, mens Jarvis skriver i hovedchatten ----------------
let live = null;
/** Kaldes under streaming med de blokke, der er skrevet færdigt indtil nu. */
export function streamStudio(part) {
  if (!part) return;
  ensureRoot();
  if (!live) {
    live = { n: -1, title: "" }; openId = null;
    root.classList.remove("hidden", "max"); root.classList.add("building"); setPanels({ pal: false, chat: false });
    $("#stThread", root).innerHTML = "";
    document.body.classList.add("studio-open"); requestAnimationFrame(() => root.classList.add("in"));
    Pulse.flash("page");
  }
  if (part.blocks.length === live.n && part.title === live.title) return;
  const grid = $("#stGrid", root);
  if (part.blocks.length < live.n || live.n < 0) grid.innerHTML = "";
  $$(".skel", grid).forEach((x) => x.remove());
  part.blocks.slice(Math.max(0, live.n)).forEach((b, k) => grid.insertAdjacentHTML("beforeend", blockHtml(b, k)));
  grid.insertAdjacentHTML("beforeend", skeleton(1));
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

/** Ny side ud fra en beskrivelse – åbner som arbejdsflade, og Jarvis bygger den live i chatten. */
export async function buildPage(instruction) {
  const p = newPage("Ny side");
  return sendChat(instruction, p.id);
}

function profileText() { const pr = state.settings.profile || {}; return [pr.navn, pr.firma, pr.om].filter(Boolean).join(" · ").slice(0, 400); }
function appContext() {
  const cs = state.business?.companies || [];
  const act = cs.find((c) => c.id === state.settings.activeFirm) || cs[0];
  return cs.length ? `Brugerens firmaer: ${cs.map((c) => `${c.navn} (id ${c.id})`).join(", ")}. Aktivt: ${act?.navn}. Live-blokke for et bestemt firma kan have "firm":"id".` : "";
}
const skeleton = (n = 4) => Array.from({ length: n }, (_, i) => `<section class="blk skel w-${n > 1 && (i === 1 || i === 2) ? "half" : "full"}" style="--i:${i}"><div class="sk"></div><div class="sk s2"></div></section>`).join("");

function blockHtml(b, k) {
  const fixed = b.type === "heading" || b.type === "divider";
  return `<section class="blk t-${b.type} w-${b.w}" data-id="${esc(b.id)}" style="--i:${k}">
    <header class="blk-h">
      <button class="blk-grip" type="button" aria-label="Træk for at flytte ${esc(BLOCK_TYPES[b.type])}" title="Træk for at flytte">⠿</button>
      <h3>${esc(b.title || (fixed ? "" : ""))}</h3>
      <div class="blk-tools">
        ${fixed ? "" : `<button type="button" data-act="width" aria-label="Skift bredde" title="${b.w === "half" ? "Fuld bredde" : "Halv bredde"}">${b.w === "half" ? "⇤⇥" : "⇥⇤"}</button>`}
        <button type="button" data-act="dup" aria-label="Kopiér blok" title="Kopiér">⧉</button>
        ${b.type === "divider" ? "" : `<button type="button" data-act="edit" aria-label="Redigér" title="Redigér">✎</button>`}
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
  grid.innerHTML = blocks.length ? blocks.map(blockHtml).join("")
    : `<div class="studio-empty"><b>Tom side</b><span>Træk blokke herind fra paletten, slip en fil, eller skriv til Jarvis hvad siden skal vise.</span>
       <div class="st-starters">${["Overblik over mit firma med live tal", "Ugeplan med tjekliste", "Projektside med tidslinje og budget"].map((s) => `<button type="button" class="chip" data-starter="${esc(s)}">${esc(s)}</button>`).join("")}</div></div>`;
  root.classList.toggle("fresh", !!fresh);
  if (fresh) setTimeout(() => root?.classList.remove("fresh"), 1600);
  countUp(grid);
  unsort?.();
  unsort = sortable(grid, { item: ".blk", handle: ".blk-grip", onDrop: (from, to) => {
    const cur = find(openId); if (!cur) return;
    remember(cur);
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
  if (b.type === "live") {
    sec.classList.add("editing");
    body.innerHTML = `<form class="blk-edit"><input name="btitle" placeholder="Overskrift (valgfri)" value="${esc(b.title || "")}"/>
      <select name="bsrc" aria-label="Datakilde">${Object.entries(LIVE_SOURCES).map(([k, [n]]) => `<option value="${k}" ${k === b.source ? "selected" : ""}>${esc(n)}</option>`).join("")}</select>
      <div class="muted blk-hint">Live-blokke henter tallene fra appen, hver gang siden vises.</div>
      <div class="row" style="gap:6px"><button class="btn sm" type="submit">Gem</button><button class="btn ghost sm" type="button" data-cancel>Annullér</button></div></form>`;
    const f = $("form", body);
    f.onsubmit = (e) => { e.preventDefault(); const cur = find(openId); remember(cur); cur.blocks = blocksOf(cur).map((x) => (x.id === b.id ? { ...x, title: f.btitle.value.trim(), source: f.bsrc.value } : x)); persist(cur); render(cur); };
    $("[data-cancel]", f).onclick = () => render(find(openId));
    return;
  }
  const hint = { text: "Markdown", callout: "Tekst", stats: "Én pr. linje: Label | værdi | ændring", checklist: "Én pr. linje: [x] færdig / [ ] mangler",
    table: "Første linje er kolonner. Felter adskilles med |", chart: "Én pr. linje: Label | tal", links: "Én pr. linje: Navn | https://… eller chat/mail/tasks",
    timeline: "Én pr. linje: Hvornår | Hvad", progress: "Én pr. linje: Label | 0-100", heading: "Overskrift | undertekst (valgfri)",
    image: b.src?.startsWith("data:") ? "Billedtekst (slip et nyt billede på siden for at skifte)" : "https://adresse-til-billedet | billedtekst" }[b.type];
  const noTitle = b.type === "heading";
  sec.classList.add("editing");
  body.innerHTML = `<form class="blk-edit">
    ${noTitle ? "" : `<input name="btitle" placeholder="Overskrift (valgfri)" value="${esc(b.title || "")}"/>`}
    <textarea name="bbody" rows="${Math.min(14, Math.max(b.type === "heading" || b.type === "image" ? 2 : 4, toLines(b).split("\n").length + 1))}">${esc(toLines(b))}</textarea>
    ${b.type === "chart" ? `<label class="row" style="gap:6px;font-size:13px">Type <select name="bkind"><option value="bar" ${b.kind !== "line" ? "selected" : ""}>Søjler</option><option value="line" ${b.kind === "line" ? "selected" : ""}>Linje</option></select></label>` : ""}
    ${b.type === "callout" ? `<label class="row" style="gap:6px;font-size:13px">Farve <select name="btone">${[["info", "Info"], ["ok", "Grøn"], ["warn", "Gul"], ["bad", "Rød"]].map(([k, n]) => `<option value="${k}" ${b.tone === k ? "selected" : ""}>${n}</option>`).join("")}</select></label>` : ""}
    <div class="muted blk-hint">${esc(hint || "")}</div>
    <div class="row" style="gap:6px"><button class="btn sm" type="submit">Gem</button><button class="btn ghost sm" type="button" data-cancel>Annullér</button></div></form>`;
  const f = $("form", body), fB = $("[name=bbody]", f);
  fB.focus(); fB.select?.();
  f.onsubmit = (e) => {
    e.preventDefault();
    const extra = { ...(f.bkind ? { kind: f.bkind.value } : {}), ...(f.btone ? { tone: f.btone.value } : {}) };
    const nb = fromLines({ ...b, ...extra, title: noTitle ? b.title : f.btitle.value.trim() }, fB.value);
    if (!nb) return toast("Blokken blev tom – skriv noget, eller slet den");
    const cur = find(openId); remember(cur); cur.blocks = blocksOf(cur).map((x) => (x.id === b.id ? nb : x)); persist(cur); render(cur);
  };
  $("[data-cancel]", f).onclick = () => render(find(openId));
}

/** Tilføj blokke på en plads (eller nederst). */
function insertBlocks(add, at = -1, { edit = false } = {}) {
  const cur = find(openId); if (!cur || !add.length) return;
  remember(cur);
  const list = blocksOf(cur), i = at < 0 || at > list.length ? list.length : at;
  cur.blocks = [...list.slice(0, i), ...add, ...list.slice(i)]; persist(cur); render(cur);
  const sec = $(`.blk[data-id="${add[0].id}"]`, root);
  if (sec) { sec.classList.add("dropped"); sec.scrollIntoView({ behavior: "smooth", block: "nearest" }); }
  if (edit && sec && !["live", "divider"].includes(add[0].type)) editBlock(sec, add[0]);
}

// ---------------- Chat om siden ----------------
function bubbleHtml(m) {
  return `<div class="st-msg ${m.role === "user" ? "me" : "ai"}${m.err ? " err" : ""}">${m.role === "user" ? "" : `<span class="st-av" aria-hidden="true">✦</span>`}<div class="st-txt">${esc(m.text).replace(/\n/g, "<br>")}${m.changed ? `<small class="st-chg">Siden er opdateret · ↶ fortryder</small>` : ""}</div></div>`;
}
function renderThread(p) {
  const th = $("#stThread", root);
  const msgs = p?.chat || [];
  th.innerHTML = msgs.length ? msgs.map(bubbleHtml).join("")
    : `<div class="st-hello"><b>Byg siden sammen med Jarvis</b><span>Skriv fx “lav et overblik over mit firma”, “tilføj en graf over omsætningen” eller “gør tabellen kortere”. Siden bygger sig op, mens jeg skriver.</span></div>`;
  th.scrollTop = th.scrollHeight;
}

async function sendChat(text, id = openId) {
  const cur = find(id); if (!cur || busy) return;
  busy = true;
  setPanels({ chat: true });
  cur.chat = [...(cur.chat || []), { role: "user", text: text.slice(0, 1500), ts: Date.now() }].slice(-40);
  renderThread(cur);
  const th = $("#stThread", root);
  th.insertAdjacentHTML("beforeend", `<div class="st-msg ai pending"><span class="st-av" aria-hidden="true">✦</span><div class="st-txt"><span class="st-typing"><i></i><i></i><i></i></span><small class="st-stat"></small></div></div>`);
  th.scrollTop = th.scrollHeight;
  const pend = th.lastElementChild, ptxt = $(".st-txt", pend), stat = $(".st-stat", pend);
  root.classList.add("building"); $("#stAskIn", root).disabled = true;
  const grid = $("#stGrid", root), before = blocksOf(cur);
  let shown = 0, started = false;
  try {
    const raw = await generate(studioChatPrompt(cur, cur.chat.slice(0, -1), text, profileText(), appContext()), {
      json: true, temperature: 0.35, max_tokens: 3500,
      onToken: (full) => {
        const part = partialStudio(full);
        if (part.reply) { ptxt.firstChild?.classList?.contains("st-typing") && ptxt.firstChild.remove(); let t = $(".st-live", ptxt); if (!t) { ptxt.insertAdjacentHTML("afterbegin", `<span class="st-live"></span>`); t = $(".st-live", ptxt); } t.textContent = part.reply; }
        if (part.blocks.length > shown) {
          if (!started) { started = true; $$(".blk, .studio-empty", grid).forEach((x) => x.classList.add("stale")); $(".studio-empty", grid)?.remove(); }
          for (const b of part.blocks.slice(shown)) {
            $(".blk.stale", grid)?.remove();
            const ref = $(".blk.stale", grid), html = blockHtml(b, 0);
            if (ref) ref.insertAdjacentHTML("beforebegin", html); else grid.insertAdjacentHTML("beforeend", html);
          }
          shown = part.blocks.length;
          stat.textContent = `Bygger · ${shown} ${shown === 1 ? "blok" : "blokke"}`;
          $("#stTag", root).textContent = `BYGGER · ${shown} ${shown === 1 ? "BLOK" : "BLOKKE"}`;
        }
        th.scrollTop = th.scrollHeight;
      },
    });
    const out = parseStudioReply(raw);
    if (!out) throw new Error("Jarvis svarede ikke forståeligt – prøv igen med andre ord");
    const changed = !!(out.page && out.page.blocks.length);
    if (changed) {
      const now = find(id) || cur;
      now.blocks = before; remember(now);
      now.blocks = out.page.blocks;
      if (out.page.title && out.page.title !== "Ny side" && (now.title === "Ny side" || /navn|titel|omdøb|kald/i.test(text))) now.title = out.page.title;
      persist(now);
    }
    cur.chat.push({ role: "jarvis", text: out.reply, ts: Date.now(), ...(changed ? { changed: true } : {}) });
    save("settings");
    if (openId === id) { render(find(id), changed); renderThread(find(id)); }
    if (changed) Pulse.flash("page");
  } catch (e) {
    cur.chat.push({ role: "jarvis", text: e.message || String(e), ts: Date.now(), err: true }); save("settings");
    if (openId === id) { render(find(id)); renderThread(find(id)); }
    Pulse.flash("error");
  } finally {
    busy = false; root.classList.remove("building");
    const inp = $("#stAskIn", root); inp.disabled = false; if (matchMedia("(hover: hover)").matches) inp.focus({ preventScroll: true });
    updateUndo();
  }
}

// ---------------- Billeder fra enheden ----------------
function imageToDataUrl(file, max = 1400) {
  return new Promise((res, rej) => {
    const url = URL.createObjectURL(file), img = new Image();
    img.onload = () => {
      const k = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement("canvas"); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      let q = 0.82, d = c.toDataURL("image/jpeg", q);
      while (d.length > 540000 && q > 0.4) { q -= 0.12; d = c.toDataURL("image/jpeg", q); }
      d.length > 540000 ? rej(new Error("Billedet er for stort")) : res(d);
    };
    img.onerror = () => { URL.revokeObjectURL(url); rej(new Error("Kunne ikke læse billedet")); };
    img.src = url;
  });
}

async function filesToBlocks(files) {
  const add = [];
  for (const f of [...(files || [])].slice(0, 5)) {
    if (/^image\//.test(f.type)) {
      if (f.size > 15e6) { toast(`${f.name} er for stor`); continue; }
      try { add.push(...normalizeBlocks([{ type: "image", src: await imageToDataUrl(f), caption: f.name.replace(/\.[^.]+$/, "") }])); } catch (e) { toast(e.message); }
      continue;
    }
    if (f.size > 2e6) { toast(`${f.name} er for stor (maks 2 MB)`); continue; }
    const text = await f.text().catch(() => "");
    if (/\.(csv|tsv)$/i.test(f.name) || /text\/csv/.test(f.type)) add.push(...csvToBlocks(text, f.name));
    else if (/^text\//.test(f.type) || /\.(md|txt|json)$/i.test(f.name)) add.push(...normalizeBlocks([{ type: "text", title: f.name, md: /\.json$/i.test(f.name) ? "```json\n" + text.slice(0, 8000) + "\n```" : text }]));
    else toast(`${f.name}: kun billeder, CSV- og tekstfiler kan lægges på en side`);
  }
  return add;
}

function wireRoot() {
  $("#stClose", root).onclick = closeStudio;
  $("#stMax", root).onclick = () => root.classList.toggle("max");
  $("#stPalT", root).onclick = () => setPanels({ pal: !root.classList.contains("pal-on") });
  $("#stChatT", root).onclick = () => { const on = !root.classList.contains("chat-on"); setPanels({ chat: on }); if (on) setTimeout(() => $("#stAskIn", root).focus(), 50); };
  $("#stUndo", root).onclick = () => {
    const cur = find(openId), st = undo.get(openId) || []; if (!cur || !st.length) return;
    const prev = JSON.parse(st.pop()); cur.blocks = prev.blocks; cur.title = prev.title; persist(cur); render(cur); updateUndo(); toast("Fortrudt");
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

  // Paletten: træk ind på en plads, eller tryk for at tilføje nederst
  paletteDrag($("#stPal", root), {
    tile: ".pal-tile", item: ".blk", target: () => $("#stGrid", root),
    onDrop: (t, at) => insertBlocks([blankBlock(t.dataset.add)], at, { edit: !wide() ? false : true }),
    onTap: (t) => { insertBlocks([blankBlock(t.dataset.add)], -1, { edit: true }); if (!wide() && !root.classList.contains("max")) setPanels({ pal: false }); },
  });

  // Blokkenes knapper, tjeklister og links
  $("#stGrid", root).addEventListener("click", (e) => {
    const st = e.target.closest("[data-starter]"); if (st) return sendChat(st.dataset.starter);
    const cur = find(openId); if (!cur) return;
    const sec = e.target.closest(".blk"); const b = sec && blocksOf(cur).find((x) => x.id === sec.dataset.id);
    const act = e.target.closest("[data-act]")?.dataset.act;
    if (act && b) {
      if (act === "del") { remember(cur); sec.classList.add("leaving"); setTimeout(() => { cur.blocks = blocksOf(cur).filter((x) => x.id !== b.id); persist(cur); render(cur); }, 220); }
      if (act === "width") { remember(cur); cur.blocks = blocksOf(cur).map((x) => (x.id === b.id ? { ...x, w: x.w === "half" ? "full" : "half" } : x)); persist(cur); render(cur); }
      if (act === "dup") { const i = blocksOf(cur).findIndex((x) => x.id === b.id); insertBlocks(normalizeBlocks([{ ...b, id: uid() }]), i + 1); }
      if (act === "edit") editBlock(sec, b);
      return;
    }
    const g = e.target.closest("[data-go]"); if (g) { if (!wide()) closeStudio(); return go(g.dataset.go); }
    const op = e.target.closest("[data-open-page]"); if (op) return openStudio(op.dataset.openPage, { fresh: true });
  });
  $("#stGrid", root).addEventListener("change", (e) => {
    const k = e.target.dataset.check; if (k == null) return;
    const cur = find(openId); const sec = e.target.closest(".blk");
    const bb0 = blocksOf(cur).find((x) => x.id === sec.dataset.id); if (!bb0) return;
    if (bb0.type === "live" && bb0.source === "opgaver") {      // live: sæt hak ved den rigtige opgave i Opgaver
      const t = (state.tasks || []).filter((x) => !x.done)[+k];
      if (t) { t.done = e.target.checked; t.doneAt = Date.now(); save("tasks"); e.target.closest("li").classList.add("done"); setTimeout(() => render(find(openId)), 600); toast(`“${String(t.title || "").slice(0, 40)}” er klaret`); }
      return;
    }
    if (bb0.type !== "checklist") return;
    cur.blocks = blocksOf(cur).map((x) => (x.id === sec.dataset.id ? { ...x, items: x.items.map((it, i) => (i === +k ? { ...it, done: e.target.checked } : it)) } : x));
    persist(cur);
    const bb = cur.blocks.find((x) => x.id === sec.dataset.id);
    e.target.closest("li").classList.toggle("done", e.target.checked);
    const m = $(".cl-meter span", sec); if (m) m.style.width = Math.round((bb.items.filter((i) => i.done).length / bb.items.length) * 100) + "%";
    if (bb.items.every((i) => i.done)) Pulse.flash("success");
  });

  // Chat med Jarvis om siden
  const inp = $("#stAskIn", root);
  const grow = () => { inp.style.height = "auto"; inp.style.height = Math.min(140, inp.scrollHeight) + "px"; };
  inp.addEventListener("input", grow);
  inp.addEventListener("focus", () => { if (!root.classList.contains("chat-on") && (find(openId)?.chat || []).length) setPanels({ chat: true }); });
  inp.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); $("#stAsk", root).requestSubmit(); } });
  $("#stAsk", root).onsubmit = (e) => {
    e.preventDefault();
    const text = inp.value.trim(); if (!text || busy) return;
    if (!openId) return buildPage(text);
    inp.value = ""; grow(); sendChat(text);
  };

  // Slip filer på siden
  let depth = 0;
  root.addEventListener("dragenter", (e) => { if ([...(e.dataTransfer?.types || [])].includes("Files")) { depth++; root.classList.add("drop"); e.preventDefault(); } });
  root.addEventListener("dragover", (e) => { if (root.classList.contains("drop")) e.preventDefault(); });
  root.addEventListener("dragleave", () => { if (--depth <= 0) { depth = 0; root.classList.remove("drop"); } });
  root.addEventListener("drop", async (e) => {
    e.preventDefault(); depth = 0; root.classList.remove("drop");
    if (!find(openId)) return;
    const add = await filesToBlocks(e.dataTransfer?.files);
    if (!add.length) return;
    insertBlocks(add); Pulse.flash("page");
    toast(`${add.length} ${add.length === 1 ? "blok" : "blokke"} tilføjet`);
  });

  // Esc lukker (men ikke midt i en redigering eller chatbesked)
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && openId && !e.target.closest?.(".blk-edit, .studio-ask")) closeStudio();
    if ((e.metaKey || e.ctrlKey) && e.key === "z" && openId && !e.target.closest?.("input, textarea")) { e.preventDefault(); $("#stUndo", root)?.click(); }
  });
}

// Bagudkompatibilitet: den gamle "byg ud fra beskrivelse" uden chat (bruges ikke længere internt)
export async function buildPageOnce(instruction) {
  const out = parsePageJson(await generate(pagePrompt(null, instruction, profileText()), { json: true, temperature: 0.4, max_tokens: 2500 }));
  if (!out) throw new Error("Jarvis kunne ikke bygge siden");
  const p = { id: uid(), title: out.title, blocks: out.blocks, createdAt: Date.now() };
  pages().push(p); persist(p); openStudio(p.id, { fresh: true });
}
