// Universer på skærmen: en holografisk arbejdsflade i fuld skærm (Iron Man-agtig).
// · Felterne er værktøjer, live-felter, "spørg Jarvis"-felter og fastgjorte beregnere, der regner direkte på fladen.
// · Beregnere åbner som vinduer INDE i universet (træk dem rundt på computer/iPad), og Fastgør lægger dem på fladen.
// · Langt tryk eller Indret: træk felter rundt, træk i hjørnet for bredde/højde, fjern, tilføj alt fra Mere.
// · Kommandolinjen: "tilføj beton", "gør firmatjek større", "flyt kursalarmer først" – alt andet går til Jarvis.
// · Computer/iPad på langs: chatten står ved siden af universet, så svar og kort fra Jarvis kommer uden at forlade det.
import { $, aiReady, esc, generate, save, state, toast, STT_API } from "./core.js";
import { sortable } from "./dnd.js";
import { catalogItems, renderDock } from "./menu-layout.js";
import { paperValue, newPaper, DEFAULT_WATCH } from "./trader.js";
import { sparkPath } from "./invest.js";
import { inlineCalc, calcTools, CALC_FORMS, GUIDED } from "./functions.js";
import * as M from "./univers.js";
import { ic, hasIcon } from "./icons.js";
import * as Nav from "./nav-ui.js";

/** Streg-ikon (ingen emojis). Ukendte navne – fx gamle emoji-ikoner – bliver til "spark". */
const I = (name, size = 18) => ic(hasIcon(name) ? name : "spark", size);

let cur = null, editing = false, deps = {}, palette = "", wins = [], zTop = 10, CAT = null, suppressClick = false;
const U = () => (state.settings.universer ||= { custom: [], layout: {}, recent: {} });
let saveT = 0;
const persist = (soon = false) => { clearTimeout(saveT); if (soon) saveT = setTimeout(() => save("settings"), 500); else save("settings"); };
const cat = () => { const list = CAT || (CAT = catalogItems()); return { list, byId: new Map(list.map((i) => [i.id, i])) }; };
const getU = (id) => M.getUniverse(U(), id, cat().list);
const wide = () => matchMedia("(min-width: 1000px)").matches;
const isPhone = () => matchMedia("(max-width: 767px)").matches;
const split = () => document.body.classList.contains("univ-split");
const TAG_SPEC = { title: "Tag (sadeltag)", fields: [["laengde_m", "Husets længde (m)", 12], ["bredde_m", "Husets bredde (m)", 8], ["haeldning_grader", "Taghældning (grader)", 35], ["udhaeng_m", "Udhæng (m)", 0.4]] };
const label = (id) => cat().byId.get(id)?.label || (CALC_FORMS[id]?.title) || (GUIDED[id]?.[0]) || id;

/** Åbn et univers ("raad", "beregn", "cat:<område>", eget id eller "ny"). */
export function openUnivers(id, d = {}, win = null) {
  deps = { ...deps, ...d };
  CAT = null;
    if (id === "ny") return openNew();
  const u = getU(id);
  if (!u) { toast("Universet findes ikke længere"); return; }
  const skift = cur !== id || !$("#univ"); if (skift) wins = [];
  if (win) wins = [{ ref: win, x: 80, y: 120, z: ++zTop }];
  cur = id; editing = false; palette = "";
  U().last = id; persist(true);
  applySplit();
  render();
  if (skift) { const r = $("#univ"); r.scrollTop = 0; r.classList.remove("rullet"); }
  if (isBiz(u) && !bizMods()) loadBiz().then(() => { refreshWidget("overblik"); refreshWidget("bizprojekter"); refreshWidget("bizokonomi"); refreshWidget("bizsammenlign"); });
  if (pendingSolve) { const q = pendingSolve; pendingSolve = null; setTimeout(() => solve(q), 250); }
}

export function closeUnivers() {
  $("#univ")?.remove(); wins = []; clearInterval(Q.timer); Q.timer = 0;
  document.body.classList.remove("univ-open", "univ-split");
}

function applySplit() {
  const on = wide() && U().chat !== false;
  document.body.classList.toggle("univ-split", on);
  if (on && document.body.dataset.tab !== "chat") Nav.uden(() => deps.go?.("chat"));
}
/** Hvor man står, til tilbage og frem. Et åbent beregnervindue er sit eget skridt, så tilbage lukker det først. */
function meldSted() {
  const u = cur && $("#univ") ? getU(cur) : null; if (!u) return;
  const w = wins.filter((x) => !x.ref.startsWith("__")).sort((a, b) => b.z - a.z)[0];
  Nav.her({ k: "univ", id: cur, ...(w ? { win: w.ref } : {}), navn: u.navn, ikon: u.ikon });
}
/** Åbn et sted fra historikken: universet og det vindue, der var fremme. */
export function visSted(s, d = {}) {
  deps = { ...deps, ...d }; CAT = null;
  if (s.id === "ny") return openNew();
  if (!getU(s.id)) { toast("Universet findes ikke længere"); closeUnivers(); return deps.go?.("home"); }
  if (cur !== s.id || !$("#univ")) return openUnivers(s.id, {}, s.win);
  if (editing) { editing = false; render(); }
  if (!s.win) wins = []; else if (!wins.some((w) => w.ref === s.win)) wins.push({ ref: s.win, x: 80, y: 120, z: ++zTop });
  renderWins();
}
/** Luk-knappen og Esc: tilbage til siden bagved. */
function luk() { closeUnivers(); Nav.lukket(); }
const navRaekke = (navn) => `<div class="univ-nav">${Nav.knapper()}${Nav.krummer([{ t: "Jarvis", a: 'data-u="close"' }, { t: "Universer", a: 'data-nav="hop"' }, { t: navn }])}${Nav.gaaTilKnap()}<button class="jn-b" type="button" data-u="close" aria-label="Luk universet">${I("close", 19)}</button></div>`;
/** Universets egne steder i "Gå til": felterne på fladen. */
const giver = () => (cur ? [{ navn: getU(cur)?.navn || "Universet", vis: 6, punkter: tiles().filter((t) => t.kind === "tool" || t.kind === "calc" || t.kind === "biz").map((t) => {
  const it = cat().byId.get(t.ref), b = t.kind === "biz" ? M.BIZ_ACTIONS[t.ref] : null; if (!it && !b && t.kind !== "calc") return null;
  return { t: b ? b.navn : label(t.ref), u: b ? b.hint : it?.hint || (M.isCalc(t.ref) ? "Beregner" : ""), ikon: b ? b.ikon : it ? iconOf(it) : "calc", gor: () => (b ? bizAction(t.ref) : openFromUniverse(t.ref)) }; }).filter(Boolean) }] : []);
Nav.saetRum("univ", { giver, op: () => { luk(); return true; } });

function root() {
  let r = $("#univ");
  if (!r) {
    r = document.createElement("section");
    r.id = "univ"; r.className = "univ"; r.setAttribute("role", "dialog"); r.setAttribute("aria-label", "Univers");
    r.innerHTML = `<div class="univ-grid-bg" aria-hidden="true"></div><div id="univMain"></div><div id="univWins"></div>`;
    document.body.append(r);
    r.addEventListener("click", click);
    r.addEventListener("submit", submit);
    r.addEventListener("change", (e) => { if (e.target.dataset.okproj != null) { state.settings.bizAktiv = e.target.value; save("settings"); okPatch = {}; refreshWidget("bizokonomi"); } });
  r.addEventListener("input", (e) => { if (e.target.dataset.okk) return okonomiSlide(e.target); if (e.target.id === "univFind") filterPalette(e.target.value); if (e.target.dataset.note) noteChange(e.target); if (e.target.id === "univAsk") liveFilter(e.target.value); });
    r.addEventListener("pointerdown", pressStart);
    r.addEventListener("dragover", (e) => { if (cur && [...(e.dataTransfer?.types || [])].some((t) => /uri-list|text\/plain/.test(t))) { e.preventDefault(); r.classList.add("dropping"); } });
    r.addEventListener("dragleave", (e) => { if (e.target === r || !r.contains(e.relatedTarget)) r.classList.remove("dropping"); });
    r.addEventListener("drop", (e) => {
      r.classList.remove("dropping");
      const url = (e.dataTransfer?.getData("text/uri-list") || e.dataTransfer?.getData("text/plain") || "").split("\n").find((l) => /^https?:\/\//i.test(l.trim()));
      if (!url || !cur) return;
      e.preventDefault();
      const lt = M.linkTile(url.trim()); if (!lt) return;
      setTiles([...tiles(), lt]); log("link", `Link: ${lt.titel}`); toast("Linket er lagt i universet"); flash(lt.ref);
    });
    r.addEventListener("pointermove", tilt);
    r.addEventListener("scroll", () => { r.classList.toggle("rullet", r.scrollTop > 64); Nav.universRul(r.scrollTop); }, { passive: true });
    if (!root._rs) { root._rs = true; addEventListener("resize", () => { if ($("#univ") && cur) { const was = split(); applySplit(); if (was !== split()) render(); } }); }
    if (!root._kb) { root._kb = true; document.addEventListener("keydown", keys); }
    let sx = 0, sy = 0, st = 0;
    r.addEventListener("touchstart", (e) => { const p = e.touches[0]; sx = p.clientX; sy = p.clientY; st = Date.now(); }, { passive: true });
    r.addEventListener("touchend", (e) => {
      if (editing || !cur || sx < 28 || e.target.closest(".uw, .univ-switch, .univ-chat, input, textarea, select, .ut-calc-b, .univ-pal")) return;
      const p = e.changedTouches[0], dx = p.clientX - sx, dy = p.clientY - sy;
      if (Math.abs(dx) > 90 && Math.abs(dy) < 50 && Date.now() - st < 600) swipe(dx < 0 ? 1 : -1);
    }, { passive: true });
  }
  document.body.classList.add("univ-open");
  return r;
}

// ---------------- Tegning ----------------
function render() {
  const r = root(), u = getU(cur), { byId, list } = cat();
  const all = M.listUniverses(U()), areas = M.listAreas(list);
  const nTools = u.tiles.filter((t) => t.kind === "tool" || t.kind === "calc" || t.kind === "biz").length, nLive = u.tiles.filter((t) => t.kind === "widget" || t.kind === "calc").length;
  r.style.setProperty("--u", u.farve || "#38D4FF");
  r.classList.toggle("dense", !!(U().taet || {})[cur]);
  const fri = freeOn(u), boxes = fri ? new Map(M.placeAll(u.tiles, cols()).map((b) => [b.id, b])) : null;
  $("#univMain").innerHTML = `${navRaekke(u.navn)}
  <header class="univ-top">
    <div class="univ-core" aria-hidden="true">${I(u.ikon, 22)}</div>
    <div class="univ-title"><b>${esc(u.navn)}</b><small>${esc(u.tekst || "")}</small><em>${nTools} værktøjer · ${nLive} live${u.indbygget ? "" : " · dit eget"}</em></div>
    ${wide() ? `<button class="btn ghost sm univ-chatbtn ${split() ? "on" : ""}" data-u="chat" aria-pressed="${split()}" title="Vis chatten ved siden af">${I("chat", 16)}<span>Chat</span></button>` : ""}
    <button class="btn sm univ-solvebtn" data-u="solve" title="Beskriv et problem – Jarvis finder selv løsningen med universets værktøjer">${I("spark", 16)}<span>Løs</span></button>
    <button class="btn ghost sm univ-dockbtn ${inDock(cur) ? "on" : ""}" data-u="dock" title="${inDock(cur) ? "Fjern fra docken" : "Læg universet i docken"}" aria-pressed="${inDock(cur)}">${I("pushpin", 16)}<span>Dock</span></button>
    <button class="btn ${editing ? "" : "ghost"} sm univ-editbtn" data-u="edit">${editing ? `${I("check", 16)}<span>Færdig</span>` : `${I("edit", 16)}<span>Indret</span>`}</button>
  </header>
  <nav class="univ-switch" aria-label="Universer">${all.map((x) => `<button class="${x.id === cur ? "on" : ""}" data-univ="${esc(x.id)}" style="--c:${esc(x.farve)}">${I(x.ikon, 15)}<span>${esc(x.navn)}</span></button>`).join("")}<button data-u="labs" style="--c:#4CC3F0">${I("cube", 15)}<span>Jarvis Labs</span></button><button data-univ="ny" class="nyt">${I("plus", 15)}<span>Nyt univers</span></button><span class="univ-sep">Områder</span>${areas.map((a) => `<button class="area ${"cat:" + a === cur ? "on" : ""}" data-univ="cat:${esc(a)}">${I(M.areaIkon(a), 14)}<span>${esc(a)}</span></button>`).join("")}</nav>
  ${editing ? editBar(u) : ""}
  <div class="univ-tiles ${editing ? "editing" : ""} ${fri ? "free" : ""}" id="univTiles">${u.tiles.map((t) => tileHtml(t, byId, boxes)).join("") || `<p class="muted univ-empty">Tomt univers. Tryk Indret og tilføj værktøjer – eller skriv "tilføj beton" nederst.</p>`}</div>
  ${editing ? paletteHtml(u) : `<p class="univ-hint muted">Hold fingeren på et felt for at indrette · beregnere regner direkte her · skriv fx "tilføj beton" eller "gør firmatjek større"</p>`}
  <form class="univ-chat" id="univChat"><label class="univ-ask"><span class="univ-chat-ic" aria-hidden="true">${I("spark", 16)}</span><input id="univAsk" placeholder="${isPhone() ? "Spørg Jarvis" : "Spørg Jarvis, eller skriv en kommando – fx “tilføj beton”"}" autocomplete="off" aria-label="Spørg Jarvis eller skriv en kommando"/></label><button class="univ-mic" type="button" data-u="mic" aria-label="Sig det" title="Sig det – fx “gør firmatjek større” eller “skift til beregnere”">${I("mic", 18)}</button><button class="univ-send" type="submit" aria-label="Send">${I("send", 18)}</button></form>`;
  deps.icon?.(r);
  if (editing) {
    if (!fri) sortable($("#univTiles"), { item: ".ut", handle: ".ut-grip", onDrop: (from, to) => setTiles(M.moveTile(tiles(), from, to)) });
  } else mountCalcs($("#univTiles"));
  if (palette) { const f = $("#univFind"); if (f) { f.value = palette; filterPalette(palette); } }
  renderWins();
}

const tiles = () => getU(cur).tiles;
function setTiles(t, keepScroll = true) { const y = $("#univ")?.scrollTop; M.setTiles(U(), cur, t); persist(); render(); if (keepScroll && $("#univ")) $("#univ").scrollTop = y; }

function editBar(u) {
  return `<div class="univ-editbar"><span class="muted">Træk i ${I("move", 13)} for at flytte${freeOn(u) ? " – hvorhen du vil" : ""} · træk i hjørnet for størrelse</span>
    ${!isPhone() ? `<button class="btn ${freeOn(u) ? "" : "ghost"} sm" data-u="fri" aria-pressed="${freeOn(u)}" title="Placér felterne præcis hvor du vil – med huller">${I("grid", 15)}<span>Fri placering</span></button>` : ""}
    <button class="btn ${(U().taet || {})[cur] ? "" : "ghost"} sm" data-u="taet" aria-pressed="${!!(U().taet || {})[cur]}" title="Flere og mindre felter">${I("layers", 15)}<span>${(U().taet || {})[cur] ? "Tæt" : "Luftig"}</span></button>
    <span class="univ-swatches" role="group" aria-label="Farve">${M.FARVER.map((f) => `<button class="sw ${f === u.farve ? "on" : ""}" data-farve="${f}" style="--c:${f}" aria-label="Farve ${f}"></button>`).join("")}</span>
    <button class="btn ghost sm" data-u="share">${I("share", 15)}<span>Del</span></button>
    ${u.indbygget ? `<button class="btn ghost sm" data-u="reset">Nulstil</button>` : `<button class="btn ghost sm" data-u="rename">Omdøb</button><button class="btn ghost sm" data-u="delete">Slet universet</button>`}</div>`;
}

function tileHtml(t, byId, boxes = null) {
  const { w, h } = M.dims(t);
  const b = boxes?.get(t.id), pos = b ? ` style="grid-column:${b.x + 1} / span ${b.w};grid-row:${b.y + 1} / span ${b.h}"` : "";
  const sek = t.sek ? `<div class="ut-sek">${esc(t.sek)}</div>` : "";
  const ctl = editing ? `<span class="ut-grip" aria-label="Flyt">${I("move", 15)}</span><span class="ut-ctl"><button data-size="${esc(t.id)}" aria-label="Skift størrelse">${I("expand", 14)}</button><button data-rm="${esc(t.id)}" aria-label="Fjern">${I("close", 14)}</button></span><span class="ut-rs" data-rs="${esc(t.id)}" aria-label="Træk for størrelse"></span>` : "";
  const cls = `ut w${w} h${h} ut-${t.kind}`;
  const attrs = `data-id="${esc(t.id)}" data-ref="${esc(t.ref)}"${pos}`;
  if (t.kind === "tool") {
    const it = byId.get(t.ref);
    if (!it) return "";
    const live = M.isCalc(t.ref) ? `<span class="ut-live" title="Regner her i universet">${I("bolt", 11)}</span>` : "";
    return `<div class="${cls}" ${attrs}>${sek}${ctl}${live}<button class="ut-btn" data-open="${esc(t.ref)}"><span class="ut-icon">${I(iconOf(it), 22)}</span><span class="ut-label">${esc(it.label)}</span>${it.hint ? `<small>${esc(it.hint)}</small>` : ""}</button></div>`;
  }
  if (t.kind === "biz") {
    const a = M.BIZ_ACTIONS[t.ref]; if (!a) return "";
    return `<div class="${cls}" ${attrs}>${sek}${ctl}<button class="ut-btn" data-biz="${esc(t.ref)}"><span class="ut-icon">${I(a.ikon, 22)}</span><span class="ut-label">${esc(a.navn)}</span><small>${esc(a.hint)}</small></button></div>`;
  }
  if (t.kind === "calc") return `<div class="${cls}" ${attrs}>${ctl}<div class="ut-calc-h"><span class="ut-hic">${I("calc", 14)}</span>${esc(label(t.ref))}<button class="ut-mini" data-win="${esc(t.ref)}" title="Åbn som vindue" aria-label="Åbn som vindue">${I("expand", 14)}</button></div><div class="ut-calc-b" data-calc="${esc(t.ref)}">${editing ? `<p class="muted">Beregneren regner, når du er færdig med at indrette.</p>` : ""}</div></div>`;
  if (t.kind === "link") { let host = ""; try { host = new URL(t.ref).hostname.replace(/^www\./, ""); } catch {} return `<div class="${cls}" ${attrs}>${ctl}<a class="ut-btn ut-link" href="${esc(t.ref)}" target="_blank" rel="noopener noreferrer" data-link="1"><span class="ut-icon">${I("link", 22)}</span><span class="ut-label">${esc(t.titel || host)}</span><small>${esc(host)}</small></a></div>`; }
  if (t.kind === "ask") return `<div class="${cls}" ${attrs}>${ctl}<button class="ut-btn ut-askbtn" data-ask="${esc(t.ref)}"><span class="ut-icon">${I("chat", 22)}</span><span class="ut-label">${esc(t.ref)}</span><small>Spørg Jarvis</small></button></div>`;
  const [navn] = M.WIDGETS[t.ref] || [t.ref];
  return `<div class="${cls}" ${attrs}>${sek}${ctl}<div class="ut-w"><div class="ut-wh"><span class="ut-hic">${I(W_ICON[t.ref] || "grid", 14)}</span>${esc(navn)}</div><div class="ut-wb">${widgetBody(t)}</div></div></div>`;
}

const fmtKr = (n) => Math.round(n).toLocaleString("da-DK") + " kr";
const dato = (d) => new Date(d).toLocaleDateString("da-DK", { day: "numeric", month: "short" });
function widgetBody(t) {
  const today = new Date().toISOString().slice(0, 10), big = M.dims(t).h > 1, n = big ? 7 : 3;
  switch (t.ref) {
    case "frister": {
      const f = (state.cases || []).filter((c) => c.status !== "lukket").flatMap((c) => (c.frister || []).filter((x) => x.dato && x.dato >= today).map((x) => ({ ...x, sag: c.titel || c.omraade || "Sag" })))
        .sort((a, b) => a.dato.localeCompare(b.dato)).slice(0, n);
      return f.length ? `<ul>${f.map((x) => { const d = Math.round((new Date(x.dato) - new Date(today)) / 864e5); return `<li><b class="${d <= 7 ? "hot" : ""}">${d === 0 ? "I dag" : d + " d"}</b> ${esc(x.hvad)} <small>${esc(x.sag)} · ${esc(dato(x.dato))}</small></li>`; }).join("")}</ul>` : `<p class="muted">Ingen kommende frister.</p><button class="chip" data-open="jura">Start en sag</button>`;
    }
    case "sager": {
      const c = (state.cases || []).filter((x) => x.status !== "lukket");
      return c.length ? `<div class="ut-big">${c.length}</div><ul>${c.slice(0, n - 1).map((x) => `<li>${I("folder", 14)}<span>${esc(x.titel || x.omraade || "Sag")}</span></li>`).join("")}</ul>` : `<p class="muted">Ingen åbne sager.</p><button class="chip" data-open="jura">Start en sag</button>`;
    }
    case "firmaer": {
      const w = state.settings.firmaWatch || [];
      return w.length ? `<ul>${w.slice(0, n + 1).map((x) => `<li>${I("building", 14)}<span>${esc(x.navn || x.cvr)} <small>${esc(x.cvr || "")}</small></span></li>`).join("")}</ul>` : `<p class="muted">Ingen firmaer overvåges.</p><button class="chip" data-open="firmatjek">Tjek et firma</button>`;
    }
    case "alarmer": {
      const a = (state.settings.trader?.alerts || []).filter((x) => !x.ramt);
      return a.length ? `<ul>${a.slice(0, n + 1).map((x) => `<li>${I("bell", 14)}<span>${esc(x.navn)} ${x.retning === "over" ? "over" : "under"} <b>${esc(x.graense)}</b></span></li>`).join("")}</ul>` : `<p class="muted">Ingen aktive kursalarmer.</p><button class="chip" data-open="kursalarm">Sæt en alarm</button>`;
    }
    case "papir": {
      const v = paperValue(state.settings.trader?.paper || newPaper());
      return `<div class="ut-big">${fmtKr(v.total)}</div><small class="${v.afkast_pct >= 0 ? "pos" : "neg"}">${v.afkast_pct >= 0 ? "+" : ""}${v.afkast_pct.toFixed(1)} % · ${v.handler} handler</small>${big ? `<div class="ut-chips"><button class="chip" data-open="papirkonto">Handl</button><button class="chip" data-open="tidsmaskine">Tidsmaskine</button></div>` : ""}`;
    }
    case "opgaver": {
      const o = (state.tasks || []).filter((x) => !x.done).sort((a, b) => String(a.due || "9").localeCompare(String(b.due || "9"))).slice(0, n);
      return o.length ? `<ul>${o.map((x) => `<li>${I("check", 14)}<span>${esc(x.title)}${x.due ? ` <small>${esc(dato(x.due))}</small>` : ""}</span></li>`).join("")}</ul>` : `<p class="muted">Ingen åbne opgaver.</p>`;
    }
    case "resultater": {
      const r = Object.entries((U().results || {})[cur] || {}).sort((a, b) => b[1].ts - a[1].ts).slice(0, big ? 5 : 2);
      return r.length ? `<ul class="ut-res">${r.map(([id, x]) => `<li><b>${esc(label(id))}</b><span>${esc(x.text.slice(0, 140))}</span><button class="chip" data-send="${esc(id)}">Spørg Jarvis</button></li>`).join("")}</ul>` : `<p class="muted">Åbn en beregner – den regner her, og resultatet lander her.</p>`;
    }
    case "seneste": {
      const r = (U().recent || {})[cur] || [], { byId } = cat();
      const it = r.map((id) => byId.get(id)).filter(Boolean);
      return it.length ? `<div class="ut-chips">${it.map((i) => `<button class="chip" data-open="${esc(i.id)}">${esc(i.label)}</button>`).join("")}</div>` : `<p class="muted">Det du bruger her, dukker op her.</p>`;
    }
    case "kurser": return kurserBody(t);
    case "bizprojekter": {
      const P = (state.biz || []).filter((x) => x?.slags === "projekt").sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)).slice(0, big ? 5 : 2);
      if (!P.length) return `<p class="muted">Ingen forretningsprojekter endnu.</p><div class="ut-chips"><button class="chip" data-biz="startup">${I("rocket", 13)}Byg en startup</button><button class="chip" data-biz="ideer">${I("bulb", 13)}Find idéer</button></div>`;
      const BM = bizMods(), nT = BM?.TRIN?.length || 9;
      return `<ul class="ut-biz">${P.map((p) => { const klar = BM ? BM.TRIN.filter((x) => p.trin?.[x.id]?.status === "klar").length : Object.values(p.trin || {}).filter((x) => x.status === "klar").length; let sc = null; try { sc = BM?.kontrol ? BM.kontrol(p).score : null; } catch {}
        return `<li><button class="ut-bizrow" data-cockpit="${esc(p.id || p.navn)}"><b>${esc(p.navn)}</b><small>${esc((BM?.STATUS || {})[p.status] || p.status || "")}${sc != null ? ` · kontrol ${sc}/100` : ""}</small><span class="ut-bar"><i style="width:${Math.round(klar / nT * 100)}%"></i></span><em>${klar}/${nT} trin</em></button></li>`; }).join("")}</ul>`;
    }
    case "bizideer": {
      const b = (state.biz || []).filter((x) => x?.slags === "ideer").sort((a, b2) => b2.createdAt - a.createdAt)[0];
      if (!b?.ideer?.length) return `<p class="muted">Ingen idéer endnu.</p><button class="chip" data-biz="ideer">${I("bulb", 13)}Find idéer med point</button>`;
      return `<ul class="ut-biz">${b.ideer.slice(0, big ? 5 : 3).map((i) => `<li><button class="ut-bizrow" data-asktxt="${esc(`Byg en startup: ${i.navn}`)}"><b>${esc(i.navn)}</b><small>${i.startpris > 0 ? `Start ca. ${esc(Math.round(i.startpris).toLocaleString("da-DK"))} kr` : "Startpris ikke oplyst"}</small><span class="ut-score">${esc(i.score?.total ?? "–")}</span></button></li>`).join("")}</ul>`;
    }
    case "bizokonomi": return okonomiBody(t);
    case "bizsammenlign": {
      const BM = bizMods(); if (!BM) return `<p class="muted">Henter …</p>`;
      const c = M.compareProjects(state.biz, { regn: BM.regn, kontrol: BM.kontrol });
      if (c.rows.length < 2) return `<p class="muted">Når du har to eller flere projekter med budget, står de her side om side.</p><button class="chip" data-biz="startup">${I("rocket", 13)}Byg en startup</button>`;
      const kr = (n) => { const a = Math.abs(n), sg = n < 0 ? "-" : ""; return a >= 1e6 ? `${sg}${(a / 1e6).toLocaleString("da-DK", { maximumFractionDigits: 1 })} mio` : a >= 1e4 ? `${sg}${Math.round(a / 1e3)} t.` : `${sg}${Math.round(a).toLocaleString("da-DK")} kr`; };
      const cell = (r, k, txt) => `<td class="${c.best[k] === r.id ? "best" : ""}">${txt}</td>`;
      return `<table class="cmp"><thead><tr><th></th><th>Point</th><th>Overskud</th><th>Mangler</th><th>Kasse 3 år</th></tr></thead><tbody>${c.rows.map((r) => `<tr><th><button class="linkbtn" data-cockpit="${esc(r.id)}">${esc(r.navn)}</button></th>${cell(r, "kontrol", r.kontrol ?? "–")}${cell(r, "break_even", r.break_even ? `md. ${r.break_even}` : "–")}${cell(r, "kapitalbehov", r.kapitalbehov != null ? kr(r.kapitalbehov) : "–")}${cell(r, "kasse", r.kasse != null ? kr(r.kasse) : "–")}</tr>`).join("")}</tbody></table>
        ${c.foerer ? `<p class="cmp-lead">${I("trend", 13)} ${esc(c.foerer.navn)} står stærkest på tallene.</p>` : ""}
        <button class="chip" data-asktxt="${esc(`Krigsrum: Hvilket af mine projekter skal vi satse på – ${c.rows.map((r) => r.navn).join(", ")}?`)}">${I("people", 13)}Krigsrum: hvilket skal vi satse på?</button>`;
    }
    case "bizbeslut": {
      const B = (state.biz || []).filter((x) => x?.slags === "projekt").flatMap((p) => (p.beslutninger || []).filter((d) => d.status === "foreslaaet").map((d) => ({ ...d, p: p.navn }))).slice(0, big ? 6 : 2);
      return B.length ? `<ul>${B.map((d) => `<li>${I("check", 14)}<span>${esc(d.tekst)} <small>${esc(d.p)}</small></span></li>`).join("")}</ul>` : `<p class="muted">Ingen beslutninger venter.</p>`;
    }
    case "historik": {
      const l = ((U().log || {})[cur] || []).slice(0, big ? 8 : 3);
      return l.length ? `<ul class="ut-log">${l.map((x) => `<li><span class="ut-li-ic">${I(x.ikon, 13)}</span><span>${esc(x.tekst)}</span><small>${esc(tid(x.ts))}</small></li>`).join("")}</ul>` : `<p class="muted">Det du laver her, bliver husket her.</p>`;
    }
    case "overblik": {
      const u = getU(cur), tr = state.settings.trader || {};
      let ins = M.insights({ navn: u.navn, tekst: u.tekst, egen: !u.indbygget, tools: u.tiles.filter((x) => x.kind === "tool" || x.kind === "calc").map((x) => x.ref),
        cases: state.cases, alerts: tr.alerts, paper: paperValue(tr.paper || newPaper()), tasks: state.tasks, results: (U().results || {})[cur] || {},
        watch: state.settings.firmaWatch, today, noter: u.tiles.filter((x) => x.ref === "note").map((x) => x.tekst), labels: Object.fromEntries(cat().list.map((c) => [c.id, c.label])) });
      if (isBiz(u)) { const BM = bizMods(); ins.unshift(...M.bizInsights(state.biz, { TRIN: BM?.TRIN || [], kontrol: BM?.kontrol })); ins.sort((a, b) => b.prio - a.prio); }
      ins.splice(big && !(isPhone() && M.dims(t).h < 3) ? 5 : 2);   // på telefonen er der plads til to hele
      return `<ul class="ut-ins">${ins.map((x, i) => `<li><button class="ut-insb" ${x.solve ? `data-solve="${esc(x.solve)}"` : x.biz ? `data-biz="${esc(x.biz)}"` : x.open ? `data-open="${esc(x.open)}"` : x.report ? `data-u="report"` : `data-askidx="${i}"`} ${x.ask ? `data-asktxt="${esc(x.ask)}"` : ""} data-tone="${x.tone || ""}"><span class="ut-insic">${I(x.ikon, 15)}</span><span class="ut-instx">${esc(x.tekst)}</span><span class="ut-inschev">${I("chevright", 14)}</span></button></li>`).join("")}</ul>`;
    }
    case "note": return editing ? `<p class="muted">${esc(t.tekst || "Note")}</p>` : `<textarea data-note="${esc(t.id)}" placeholder="Skriv en note …">${esc(t.tekst || "")}</textarea>`;
    default: return "";
  }
}
function refreshWidget(ref) {
  for (const el of document.querySelectorAll(`#univTiles .ut-widget[data-ref="${ref}"]`)) {
    const t = tiles().find((x) => x.id === el.dataset.id); const b = el.querySelector(".ut-wb"); if (t && b) b.innerHTML = widgetBody(t);
  }
}

// ---------------- Beregnere inde i universet ----------------
function renderCalc(id, host, onResult) {
  host.innerHTML = "";
  if (M.INLINE_CALC.includes(id)) {
    const orig = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function () {};     // beregnerkortet må ikke rulle universet
    // Problemer (røde mærker som "Over krav" / "mangler 2 m²") følger med resultatet, så Jarvis kan løse dem
    const withProblems = (txt) => setTimeout(() => { const bad = host.querySelector(".badge.bad"); onResult(bad ? `${txt} – PROBLEM: ${bad.textContent.trim()}` : txt); }, 0);
    try { inlineCalc(id, host, withProblems); } catch (e) { host.innerHTML = `<p class="muted">Beregneren kunne ikke åbnes: ${esc(e.message || e)}</p>`; }
    finally { Element.prototype.scrollIntoView = orig; }
    return;
  }
  const spec = id === "tag" ? TAG_SPEC : CALC_FORMS[id];
  if (!spec || !calcTools[id]) { host.innerHTML = `<p class="muted">Denne beregner findes ikke.</p>`; return; }
  const field = ([k, lab, dflt, type]) => Array.isArray(type)
    ? `<label>${esc(lab)}<select data-k="${k}">${type.map((o) => `<option ${o === dflt ? "selected" : ""}>${esc(o)}</option>`).join("")}</select></label>`
    : type === "check" ? `<label class="pick"><input type="checkbox" data-k="${k}" ${dflt ? "checked" : ""}/> ${esc(lab)}</label>`
    : `<label>${esc(lab)}<input data-k="${k}" type="text" inputmode="decimal" value="${esc(String(dflt))}"/></label>`;
  host.innerHTML = `<div class="uc-form">${spec.fields.map(field).join("")}</div><div class="uc-res" aria-live="polite"></div>`;
  const res = host.querySelector(".uc-res");
  host.dataset.calcform = id;
  // Fælles mål: felter med samme navn deler værdi på tværs af beregnerne i universet
  const sh = shared();
  host.querySelectorAll("input[data-k]").forEach((el) => {
    const k = el.dataset.k;
    if (M.SHARED_KEYS.includes(k)) { el.closest("label")?.classList.add("linkable"); if (sh[k] != null) { el.value = String(sh[k]).replace(".", ","); el.closest("label")?.classList.add("linked"); } }
  });
  host.addEventListener("input", (e) => {
    const el = e.target; if (!el.dataset?.k || el._sync || !M.SHARED_KEYS.includes(el.dataset.k)) return;
    const v = M.sharedFrom({ [el.dataset.k]: el.value });
    if (!Object.keys(v).length) return;
    setShared(v);
    el.closest("label")?.classList.add("linked");
    syncShared(v, host);
  });
  const calc = async () => {
    const a = {};
    host.querySelectorAll("[data-k]").forEach((el) => { const v = el.type === "checkbox" ? el.checked : el.value.trim(); if (v !== "") a[el.dataset.k] = v; });
    try { const out = await calcTools[id].run(a); res.innerHTML = `<b>${esc(out)}</b>`; onResult(out); }
    catch (e) { res.innerHTML = `<span class="muted">${esc(e.message || e)}</span>`; }
  };
  host.addEventListener("input", calc); host.addEventListener("change", calc);
  calc();
}
const lastOut = {};
function resultFor(id) {
  return (txt) => {
    if (!txt) return;
    lastOut[id] = txt;
    M.noteResult(U(), cur, id, txt); persist(true);
    const fr = M.sharedFromResult(id, txt); if (Object.keys(fr).length) { setShared(fr); syncShared(fr, null); }
    clearTimeout(resultFor["_l" + id]); resultFor["_l" + id] = setTimeout(() => { log("calc", `${label(id)}: ${String(txt).slice(0, 90)}`); refreshWidget("historik"); }, 2500);
    clearTimeout(resultFor._t); resultFor._t = setTimeout(() => { refreshWidget("resultater"); refreshWidget("overblik"); }, 300);
  };
}
function mountCalcs(scope) { scope?.querySelectorAll("[data-calc]").forEach((el) => renderCalc(el.dataset.calc, el, resultFor(el.dataset.calc))); }

function openWin(ref) {
  const w = wins.find((x) => x.ref === ref);
  if (w) w.z = ++zTop;
  else {
    const i = wins.length;
    wins.push({ ref, x: Math.min(innerWidth - 420, 80 + i * 36), y: 120 + i * 30, z: ++zTop });
  }
  renderWins();
}
function renderWins() {
  const host = $("#univWins"); if (!host) return;
  const have = new Set(wins.map((w) => w.ref));
  host.querySelectorAll(".uw").forEach((el) => { if (!have.has(el.dataset.win)) el.remove(); });
  for (const w of wins) {
    let el = host.querySelector(`.uw[data-win="${CSS.escape(w.ref)}"]`);
    if (!el && w.ref.startsWith("__")) continue;
    if (!el) {
      el = document.createElement("div");
      el.className = "uw"; el.dataset.win = w.ref; el.setAttribute("role", "dialog"); el.setAttribute("aria-label", label(w.ref));
      el.innerHTML = `<div class="uw-h"><span class="uw-t"><span class="ut-hic">${I("calc", 14)}</span>${esc(label(w.ref))}</span><button data-pin="${esc(w.ref)}" title="Fastgør som felt i universet">${I("pushpin", 14)}<span>Fastgør</span></button><button data-wx="${esc(w.ref)}" aria-label="Luk">${I("close", 14)}</button></div>
        <div class="uw-b"></div><div class="uw-f"><button class="btn ghost sm" data-send="${esc(w.ref)}">${I("chat", 15)}<span>Spørg Jarvis om resultatet</span></button></div>`;
      host.append(el);
      renderCalc(w.ref, el.querySelector(".uw-b"), resultFor(w.ref));
    }
    if (!isPhone()) { el.style.left = Math.max(8, Math.min(innerWidth - 300, w.x)) + "px"; el.style.top = Math.max(8, Math.min(innerHeight - 120, w.y)) + "px"; }
    el.style.zIndex = 20 + w.z;
  }
  meldSted();
}

// ---------------- Træk: vinduer, størrelse, langt tryk ----------------
function pressStart(e) {
  if (e.button > 0) return;
  const head = e.target.closest(".uw-h");
  if (head && !e.target.closest("button") && !isPhone()) return dragWin(e, head.closest(".uw"));
  const rs = e.target.closest("[data-rs]");
  if (rs) return dragSize(e, rs);
  const grip = e.target.closest(".ut-grip");
  if (grip && editing && freeOn(getU(cur))) return dragFree(e, grip.closest(".ut"));
  const tileEl = e.target.closest("#univTiles > .ut");
  if (!editing && tileEl && !e.target.closest("input,textarea,select,.ut-calc-b")) longPress(e, tileEl);
}
function dragWin(e, el) {
  const w = wins.find((x) => x.ref === el.dataset.win); if (!w) return;
  e.preventDefault(); w.z = ++zTop; el.style.zIndex = 20 + w.z;
  const sx = e.clientX - w.x, sy = e.clientY - w.y;
  const mv = (ev) => { w.x = ev.clientX - sx; w.y = ev.clientY - sy; el.style.left = Math.max(8, Math.min(innerWidth - 300, w.x)) + "px"; el.style.top = Math.max(8, Math.min(innerHeight - 80, w.y)) + "px"; };
  const up = () => { removeEventListener("pointermove", mv); removeEventListener("pointerup", up); };
  addEventListener("pointermove", mv); addEventListener("pointerup", up);
}
function dragSize(e, handle) {
  e.preventDefault(); e.stopPropagation();
  const el = handle.closest(".ut"), grid = $("#univTiles"), cs = getComputedStyle(grid);
  const cols = cs.gridTemplateColumns.split(" ").filter(Boolean);
  const colW = parseFloat(cols[0]) + parseFloat(cs.columnGap || 10), rowH = parseFloat(cs.gridAutoRows) + parseFloat(cs.rowGap || 10);
  const t = tiles().find((x) => x.id === el.dataset.id); if (!t) return;
  const { w: w0, h: h0 } = M.dims(t), sx = e.clientX, sy = e.clientY;
  let w = w0, h = h0;
  el.classList.add("resizing");
  const set = () => { el.className = el.className.replace(/\bw\d\b/, `w${w}`).replace(/\bh\d\b/, `h${h}`); el.dataset.size = `${w}×${h}`; };
  const mv = (ev) => {
    w = Math.max(1, Math.min(Math.min(M.MAX, cols.length), Math.round((w0 * colW + ev.clientX - sx) / colW)));
    h = Math.max(1, Math.min(M.MAX, Math.round((h0 * rowH + ev.clientY - sy) / rowH)));
    set();
  };
  const up = () => { removeEventListener("pointermove", mv); removeEventListener("pointerup", up); el.classList.remove("resizing"); if (w !== w0 || h !== h0) { const nt = M.setSize(tiles(), t.id, w, h); setTiles(freeOn(getU(cur)) ? M.settle(nt, t.id, cols()) : nt); } };
  addEventListener("pointermove", mv); addEventListener("pointerup", up);
}
function longPress(e, el) {
  const sx = e.clientX, sy = e.clientY;
  const timer = setTimeout(() => {
    done(); suppressClick = true; setTimeout(() => { suppressClick = false; }, 700);
    try { navigator.vibrate?.(12); } catch {}
    editing = true; render(); toast("Indret: træk, skift størrelse eller fjern");
  }, 550);
  const mv = (ev) => { if (Math.hypot(ev.clientX - sx, ev.clientY - sy) > 10) done(); };
  const done = () => { clearTimeout(timer); removeEventListener("pointermove", mv); removeEventListener("pointerup", done); removeEventListener("pointercancel", done); };
  addEventListener("pointermove", mv); addEventListener("pointerup", done); addEventListener("pointercancel", done);
}
function tilt(e) {
  if (editing || e.pointerType !== "mouse") return;
  const el = e.target.closest("#univTiles > .ut-tool"); if (!el) return;
  const r = el.getBoundingClientRect();
  el.style.setProperty("--rx", (((e.clientY - r.top) / r.height - 0.5) * -6).toFixed(2) + "deg");
  el.style.setProperty("--ry", (((e.clientX - r.left) / r.width - 0.5) * 8).toFixed(2) + "deg");
}

// ---------------- Paletten ----------------
function paletteHtml(u) {
  const { list } = cat(), have = new Set(u.tiles.filter((t) => t.kind === "tool").map((t) => t.ref)), pinned = new Set(u.tiles.filter((t) => t.kind === "calc").map((t) => t.ref));
  const groups = new Map();
  for (const i of list) if (!i.id.startsWith("univ:") && !have.has(i.id)) (groups.get(i.cat) || groups.set(i.cat, []).get(i.cat)).push(i);
  const calcs = [...M.INLINE_CALC, ...M.FORM_CALC].filter((c) => !pinned.has(c) && (cat().byId.has(c) || CALC_FORMS[c] || c === "tag"));
  return `<div class="univ-pal"><div class="univ-pal-h"><b>＋ Tilføj</b><input id="univFind" type="search" placeholder="Søg i alle værktøjer …" autocomplete="off"/></div>
    <div class="univ-pal-g" data-g><div class="sheet-cat">Live-felter</div><div class="univ-pal-row">${Object.entries(M.WIDGETS).map(([k, [n, h]]) => `<button class="chip" data-addw="${k}" title="${esc(h)}" data-txt="${esc((n + " " + h).toLowerCase())}">${esc(n)}</button>`).join("")}<button class="chip" data-u="addask" data-txt="spørg jarvis">${I("chat", 13)}Spørg-felt</button><button class="chip" data-u="addlink" data-txt="link hjemmeside">${I("link", 13)}Link</button></div></div>
    <div class="univ-pal-g" data-g><div class="sheet-cat">Forretningsmotoren</div><div class="univ-pal-row">${Object.entries(M.BIZ_ACTIONS).filter(([k]) => !u.tiles.some((t) => t.kind === "biz" && t.ref === k)).map(([k, a]) => `<button class="chip" data-addbiz="${k}" data-txt="${esc((a.navn + " " + a.hint + " forretning").toLowerCase())}">${I(a.ikon, 13)}${esc(a.navn)}</button>`).join("")}</div></div>
    <div class="univ-pal-g" data-g><div class="sheet-cat">Beregnere der regner direkte på fladen</div><div class="univ-pal-row">${calcs.map((c) => `<button class="chip" data-addcalc="${esc(c)}" data-txt="${esc(label(c).toLowerCase())}">${I("calc", 13)}${esc(label(c))}</button>`).join("")}</div></div>
    ${[...groups].map(([c, items]) => `<div class="univ-pal-g" data-g><div class="sheet-cat">${esc(c)}</div><div class="univ-pal-row">${items.map((i) => `<button class="chip" data-add="${esc(i.id)}" data-txt="${esc((i.label + " " + i.hint).toLowerCase())}">${esc(i.label)}</button>`).join("")}</div></div>`).join("")}</div>`;
}
function filterPalette(q) {
  palette = q; q = q.trim().toLowerCase();
  document.querySelectorAll("#univ [data-txt]").forEach((b) => { b.hidden = !!q && !b.dataset.txt.includes(q); });
  document.querySelectorAll("#univ [data-g]").forEach((g) => { g.hidden = !!q && ![...g.querySelectorAll("[data-txt]")].some((b) => !b.hidden); });
}

let noteT = 0;
function noteChange(el) {
  clearTimeout(noteT);
  noteT = setTimeout(() => { M.setTiles(U(), cur, tiles().map((t) => (t.id === el.dataset.note ? { ...t, tekst: el.value.slice(0, 2000) } : t))); persist(); }, 400);
}

// ---------------- Værktøjer og chat ----------------
function backPill(back) { const u = getU(back); if (u) Nav.pille({ k: "univ", id: back, navn: u.navn, ikon: u.ikon }); }
function leave() { const back = cur; closeUnivers(); backPill(back); }

function openFromUniverse(toolId) {
  M.noteUsed(U(), cur, toolId); log(M.isCalc(toolId) ? "calc" : "arrow", `Åbnede ${label(toolId)}`); persist(true);
  if (M.isCalc(toolId)) return openWin(toolId);
  if (split()) {
    deps.openTool?.(toolId);
    // Gik værktøjet til en side i stedet for chatten, så får siden hele skærmen
    setTimeout(() => { if (split() && document.body.dataset.tab !== "chat") leave(); }, 450);
    return;
  }
  const back = cur;
  closeUnivers();
  deps.openTool?.(toolId);
  backPill(back);
}

function ask(text) {
  if (!String(text || "").trim()) return;
  const q = String(text).trim();
  if (split()) { dispatchEvent(new CustomEvent("jarvis:ask", { detail: q })); toast("Sendt til Jarvis – svaret kommer i chatten ved siden af"); return; }
  const back = cur;
  closeUnivers();
  dispatchEvent(new CustomEvent("jarvis:ask", { detail: q }));
  backPill(back);
}

function flash(ref) {
  setTimeout(() => { const el = document.querySelector(`#univTiles > .ut-calc[data-ref="${CSS.escape(ref)}"]`) || document.querySelector(`#univTiles > .ut[data-ref="${CSS.escape(ref)}"]`); if (el) { el.classList.add("flash"); el.scrollIntoView?.({ block: "nearest", behavior: "smooth" }); setTimeout(() => el.classList.remove("flash"), 1400); } }, 30);
}

function command(text) {
  const cmd = M.parseCommand(text, cat().list);
  if (!cmd) return false;
  if (cmd.op === "open") { openFromUniverse(cmd.ref); return true; }
  if (cmd.op === "edit") { editing = true; render(); return true; }
  if (cmd.op === "report") { report(); return true; }
  if (cmd.op === "solve") { solve(cmd.text); return true; }
  if (cmd.op === "goto") { const g = M.findUniverse(U(), cmd.text, cat().list); if (!g) { toast(`Fandt intet univers, der hedder "${cmd.text}"`); return true; } openUnivers(g.id); return true; }
  if (cmd.op === "unknown") { toast(`Fandt ikke "${cmd.text}" – søg under Indret → Tilføj`); return true; }
  const r = M.applyCommand(tiles(), cmd);
  if (!r) return false;
  let nt = r.tiles;
  if (freeOn(getU(cur))) { const hit = nt.find((x) => cmd.widget ? x.ref === cmd.widget && x.kind === "widget" : x.ref === cmd.ref && x.kind !== "widget"); if (hit && (cmd.op === "first" || /bigger|smaller|huge/.test(cmd.op))) nt = cmd.op === "first" ? M.moveTo(nt, hit.id, 0, 0, cols()) : M.settle(nt, hit.id, cols()); }
  setTiles(nt); toast(r.msg); flash(cmd.ref || cmd.widget); log("edit", `${r.msg}: ${cmd.ref ? label(cmd.ref) : (M.WIDGETS[cmd.widget] || [cmd.widget])[0]}`);
  return true;
}

function submit(e) {
  e.preventDefault();
  if (e.target.id === "univChat") {
    const i = $("#univAsk"), v = i.value.trim(); if (!v) return; i.value = ""; liveFilter("");
    if (command(v)) return;
    const ex = M.exactTool(v, tileTexts()); if (ex) return openFromUniverse(ex.open);
    askWithContext(v);
  }
  if (e.target.id === "univNew") createNew(e.target);
  if (e.target.dataset.bizform) { const ref = e.target.dataset.bizform, a = M.BIZ_ACTIONS[ref], v = e.target.q.value.trim(); if (!v && !a.valgfri) { e.target.q.focus(); return; } wins = wins.filter((w) => w.ref !== "__biz"); $("#univWins .uw-bizw")?.remove(); log(a.ikon, `${a.navn}${v ? `: ${v.slice(0, 80)}` : ""}`); ask(M.bizPrompt(ref, v)); }
}

function click(e) {
  if (suppressClick) { e.preventDefault(); e.stopPropagation(); return; }
  const t = e.target.closest("button"); if (!t) return;
  const d = t.dataset;
  if (d.univ) return openUnivers(d.univ);
  if (d.tpl) return createFromTemplate(d.tpl);
  if (d.win) return openWin(d.win);
  if (d.wx) { wins = wins.filter((w) => w.ref !== d.wx); return renderWins(); }
  if (d.pin) { log("pushpin", `Fastgjorde ${label(d.pin)}`); wins = wins.filter((w) => w.ref !== d.pin); setTiles(M.addTile(tiles(), "calc", d.pin)); toast("Fastgjort – beregneren regner nu direkte på fladen"); flash(d.pin); return; }
  if (d.send) { const txt = lastOut[d.send] || ((U().results || {})[cur] || {})[d.send]?.text; if (!txt) return toast("Regn noget først"); return ask(`Min beregning (${label(d.send)}): ${txt}\nHvad betyder det for mig, og hvad skal jeg være opmærksom på?`); }
  if (d.solve && !editing) return solve(d.solve);
  if (d.biz && !editing) return bizAction(d.biz);
  if (d.bizeks) { const f = t.closest("form"); if (f) { f.q.value = d.bizeks; f.q.focus(); } return; }
  if (d.addbiz) { setTiles(M.addTile(tiles(), "biz", d.addbiz)); toast("Tilføjet"); return; }
  if (d.solvepin) return pinSolved();
  if (d.okgem) return okonomiSave();
  if (d.cockpit && !editing) return openCockpit(d.cockpit);
  if (d.oknul) { okPatch = {}; okScen = "forventet"; return refreshWidget("bizokonomi"); }
  if (d.okscen) { okScen = d.okscen; return refreshWidget("bizokonomi"); }
  if (d.solvesum) return sumSolved();
  if (d.solveask) return askWithContext(d.solveask);
  if (d.asktxt && !editing && !d.open) return ask(d.asktxt);
  if (d.open && !editing) return openFromUniverse(d.open);
  if (d.ask && !editing) return ask(d.ask);
  if (d.size) { const nt = M.resizeTile(tiles(), d.size); return setTiles(freeOn(getU(cur)) ? M.settle(nt, d.size, cols()) : nt); }
  if (d.rm) return setTiles(M.removeTile(tiles(), d.rm));
  if (d.add) { setTiles(M.addTile(tiles(), "tool", d.add)); toast("Tilføjet"); return; }
  if (d.addcalc) { setTiles(M.addTile(tiles(), "calc", d.addcalc)); toast("Beregneren er lagt på fladen"); return; }
  if (d.addw) return setTiles(M.addTile(tiles(), "widget", d.addw, d.addw === "note" ? { tekst: "" } : {}));
  if (d.pick) { t.classList.toggle("on"); return; }
  if (d.ikon) { const f = $("#univNew"); if (f) { f.ikon.value = d.ikon; f.querySelectorAll(".univ-icopt").forEach((b) => { const on = b === t; b.classList.toggle("on", on); b.setAttribute("aria-checked", String(on)); }); } return; }
  if (d.farve) { const c = (U().custom || []).find((x) => x.id === cur); if (c) c.farve = d.farve; else (U().farver ||= {})[cur] = d.farve; persist(); changed(); return render(); }
  switch (d.u) {
    case "close": return luk();
    case "labs": closeUnivers(); return deps.go?.("lab");
    case "edit": editing = !editing; palette = ""; return render();
    case "chat": U().chat = !split(); persist(true); applySplit(); return render();
    case "reset": if (confirmIt("Nulstil universet til standard?")) { M.resetUniverse(U(), cur); persist(); render(); } return;
    case "addlink": { const url = promptIt("Adresse (https://…)"); if (!url) return; const lt = M.linkTile(/^https?:/i.test(url) ? url : "https://" + url); if (!lt) return toast("Det er ikke en gyldig adresse"); setTiles([...tiles(), lt]); log("link", `Link: ${lt.titel}`); return; }
    case "report": return report();
    case "fri": { const f = (U().fri ||= {}); f[cur] = !f[cur]; if (f[cur]) M.setTiles(U(), cur, M.settle(tiles(), tiles()[0]?.id, cols())); persist(); toast(f[cur] ? "Fri placering: træk felterne hvorhen du vil" : "Felterne lægger sig automatisk igen"); return render(); }
    case "share": return share();
    case "solve": { const q = promptIt("Hvad skal løses? Fx “Jeg skal bygge et anneks på 6 x 4 m med 35 graders tag”"); if (q && q.trim()) solve(q.trim()); return; }
    case "taet": { const d = (U().taet ||= {}); d[cur] = !d[cur]; persist(); return render(); }
    case "import": return $("#univImport")?.click();
    case "addask": { const q = promptIt("Hvad skal feltet spørge Jarvis om?"); if (q && q.trim()) setTiles(M.addTile(tiles(), "ask", q.trim().slice(0, 200))); return; }
    case "rename": { const c = U().custom.find((x) => x.id === cur); const n = c && promptIt("Nyt navn", c.navn); if (n && n.trim()) { c.navn = n.trim().slice(0, 40); persist(); changed(); render(); } return; }
    case "delete": if (confirmIt("Slet dette univers? Værktøjerne forsvinder ikke – kun samlingen.")) { M.removeUniverse(U(), cur); persist(); changed(); openUnivers("raad"); } return;
    case "suggest": return suggestPicks();
    case "mic": return voice(t);
    case "dock": return toggleDock();
    case "design": return designWithJarvis(t);
  }
}

const confirmIt = (q) => { try { return confirm(q); } catch { return true; } };
const promptIt = (q, v = "") => { try { return prompt(q, v); } catch { return null; } };
const changed = () => document.dispatchEvent(new Event("jarvis-universer-changed"));

// ---------------- Nyt univers ----------------
function openNew() {
  cur = null; editing = false; wins = [];
  document.body.classList.remove("univ-split");
  const r = root(), { list } = cat();
  const groups = new Map();
  for (const i of list) if (!i.id.startsWith("univ:")) (groups.get(i.cat) || groups.set(i.cat, []).get(i.cat)).push(i);
  r.style.setProperty("--u", "#B388FF");
  $("#univWins").innerHTML = "";
  $("#univMain").innerHTML = `${navRaekke("Nyt univers")}
  <header class="univ-top">
    <div class="univ-core" aria-hidden="true">${I("plus", 22)}</div>
    <div class="univ-title"><b>Nyt univers</b><small>Saml de værktøjer, du skal bruge til et projekt</small></div></header>
  <h4 class="univ-h">Start fra en skabelon</h4>
  <div class="univ-tpls">${M.TEMPLATES.map((t) => `<button class="univ-tpl" data-tpl="${t.id}" style="--c:${t.farve}"><span class="ut-icon">${I(t.ikon, 22)}</span><b>${esc(t.navn)}</b><small>${esc(t.tekst)}</small></button>`).join("")}</div>
  <h4 class="univ-h">… eller beskriv dit projekt</h4>
  <form class="univ-new" id="univNew">
    <label class="wide">Hvad skal du lave? <input name="tekst" maxlength="160" placeholder="Fx bygge et anneks på 25 m² og finde en håndværker"/></label>
    <label>Navn <input name="navn" maxlength="40" placeholder="Fx Anneks 2027"/></label>
    <input type="hidden" name="ikon" value="spark"/>
    <div class="univ-icons" role="radiogroup" aria-label="Ikon">${M.UNIV_ICONS.map((n, i) => `<button type="button" class="univ-icopt ${i === 0 ? "on" : ""}" data-ikon="${n}" role="radio" aria-checked="${i === 0}" aria-label="${n}">${I(n, 18)}</button>`).join("")}</div>
    <div class="univ-new-act"><button class="btn sm" type="button" data-u="design">${I("spark", 15)}<span>Lad Jarvis designe det</span></button><button class="btn ghost sm" type="button" data-u="suggest">Foreslå værktøjer</button></div>
    <details class="univ-picks"><summary>Vælg værktøjerne selv</summary>${[...groups].map(([c, items]) => `<div class="sheet-cat">${esc(c)}</div><div class="univ-pal-row">${items.map((i) => `<button type="button" class="chip" data-pick="${esc(i.id)}">${esc(i.label)}</button>`).join("")}</div>`).join("")}</details>
    <button class="btn" type="submit">Lav universet</button>
  </form>
  <h4 class="univ-h">… eller hent et univers, nogen har delt med dig</h4>
  <button class="btn ghost sm" type="button" data-u="import">${I("download", 15)}<span>Importér univers</span></button><input type="file" id="univImport" accept=".json,application/json" hidden/>`;
  r.scrollTop = 0; Nav.her({ k: "univ", id: "ny", navn: "Nyt univers", ikon: "plus" });
  $("#univImport").onchange = (e) => importFile(e.target.files?.[0]);
}

function createFromTemplate(id) {
  try { const c = M.fromTemplate(U(), id); persist(); changed(); openUnivers(c.id); toast(`${c.navn} er klar – indret det som du vil`); }
  catch (e) { toast(e.message); }
}

function suggestPicks() {
  const f = $("#univNew"); if (!f) return;
  const ids = M.suggestTools(`${f.navn.value} ${f.tekst.value}`, cat().list);
  if (!ids.length) { toast("Skriv lidt mere om, hvad du skal lave"); return; }
  const det = f.querySelector(".univ-picks"); if (det) det.open = true;
  ids.forEach((id) => f.querySelector(`[data-pick="${CSS.escape(id)}"]`)?.classList.add("on"));
  toast(`${ids.length} værktøjer valgt – tilpas selv`);
}

async function designWithJarvis(btn) {
  const f = $("#univNew"); if (!f) return;
  const desc = `${f.tekst.value} ${f.navn.value}`.trim();
  if (desc.length < 4) { toast("Skriv først, hvad du skal lave"); f.tekst.focus(); return; }
  let d = null;
  if (aiReady()) {
    btn.disabled = true; const old = btn.textContent; btn.textContent = "Jarvis designer …";
    try {
      const out = await Promise.race([generate(M.designMessages(desc, cat().list), { temperature: 0.3, max_tokens: 500 }), new Promise((_, rej) => setTimeout(() => rej(new Error("tid")), 25000))]);
      d = M.parseDesign(out, cat().list);
    } catch {}
    btn.disabled = false; btn.textContent = old;
  }
  if (!d) {   // uden AI: ordlister
    const tools = M.suggestTools(desc, cat().list);
    if (!tools.length) { toast("Jeg kunne ikke gætte værktøjerne – vælg dem selv"); return; }
    d = { tools, store: null, widgets: null, navn: "", ikon: "", tekst: "" };
  }
  try {
    const c = M.newUniverse(U(), { navn: f.navn.value.trim() || d.navn || f.tekst.value.trim().slice(0, 30) || "Mit univers", ikon: (f.ikon.value !== "spark" && f.ikon.value) || d.ikon || "spark", tekst: f.tekst.value.trim() || d.tekst, tools: d.tools, widgets: d.widgets, store: d.store && Object.keys(d.store).length ? d.store : null });
    persist(); changed(); openUnivers(c.id); toast("Jarvis har designet dit univers – indret videre som du vil");
  } catch (e) { toast(e.message); }
}

function createNew(f) {
  const tools = [...f.querySelectorAll("[data-pick].on")].map((b) => b.dataset.pick);
  try {
    const auto = tools.length ? tools : M.suggestTools(`${f.navn.value} ${f.tekst.value}`, cat().list);
    const c = M.newUniverse(U(), { navn: f.navn.value.trim() || f.tekst.value.trim().slice(0, 30), ikon: f.ikon.value || "spark", tekst: f.tekst.value, tools: auto });
    persist(); changed();
    openUnivers(c.id);
  } catch (err) { toast(err.message); }
}

// ---------------- Chatten ----------------
/** Til chatten: åbn, lav eller ret et univers. */
export function universFromChat(a, d = {}) {
  deps = { ...deps, ...d };
  CAT = null;
  const list = cat().list;
  if (a.tool === "univers_create") {
    const valid = new Set(list.map((i) => i.id));
    const tools = (Array.isArray(a.vaerktoejer) ? a.vaerktoejer : []).map(String).filter((t) => valid.has(t));
    const tpl = M.TEMPLATES.find((t) => t.id === a.skabelon);
    const c = tpl && !tools.length ? M.fromTemplate(U(), tpl.id)
      : M.newUniverse(U(), { navn: a.navn, ikon: a.ikon || "spark", tekst: a.beskrivelse || "", tools: tools.length ? tools : M.suggestTools(`${a.navn} ${a.beskrivelse || ""}`, list) });
    persist(); changed();
    return { ok: true, text: `Universet "${c.navn}" er lavet med ${c.tiles.filter((t) => t.kind === "tool").length} værktøjer og ${c.tiles.filter((t) => t.kind === "widget").length} live-felter.`, html: `<button class="chip" data-mk="univ:${esc(c.id)}">Åbn ${esc(c.navn)}</button>`, univ: c.id };
  }
  if (a.tool === "univers_solve") {
    const q = String(a.problem || a.opgave || "").trim();
    if (!q) return { ok: false, text: "Hvad skal løses?" };
    const u = (a.navn && M.findUniverse(U(), a.navn, list)) || (U().last && getU(U().last) ? { id: U().last } : null) || { id: M.guessCalcs(q).length ? "beregn" : "raad" };
    pendingSolve = q;
    return { ok: true, text: `Jeg løser det i universet ${M.getUniverse(U(), u.id, list)?.navn || ""} – beregningerne kommer frem der.`, univ: u.id };
  }
  if (a.tool === "univers_edit") {
    const u = a.navn ? M.findUniverse(U(), a.navn, list) : (U().last && getU(U().last) ? { id: U().last } : null);
    if (!u) return { ok: false, text: "Hvilket univers? Sig navnet." };
    let t = M.getUniverse(U(), u.id, list).tiles; const done = [], miss = [];
    const run = (op, items) => { for (const s of (Array.isArray(items) ? items : items ? [items] : [])) {
      const g = M.parseCommand(`${op} ${s}`, list); const r = g && g.op !== "unknown" ? M.applyCommand(t, g) : null;
      if (r && /Tilføjet|Fjernet|Større|Mindre|Flyttet/.test(r.msg)) { t = r.tiles; done.push(`${r.msg.toLowerCase()}: ${s}`); } else miss.push(String(s)); } };
    run("tilføj", a.tilfoej); run("fjern", a.fjern); run("større", a.stor); run("mindre", a.mindre);
    for (const s of (Array.isArray(a.foerst) ? a.foerst : a.foerst ? [a.foerst] : [])) { const g = M.parseCommand(`flyt ${s} først`, list); const r = g && M.applyCommand(t, g); if (r && r.msg === "Flyttet først") { t = r.tiles; done.push(`flyttet først: ${s}`); } else miss.push(String(s)); }
    M.setTiles(U(), u.id, t); persist();
    if ($("#univ") && cur === u.id) render();
    const navn = M.getUniverse(U(), u.id, list).navn;
    return { ok: done.length > 0, text: done.length ? `${navn}: ${done.join(" · ")}${miss.length ? `\nFandt ikke: ${miss.join(", ")}` : ""}` : `Jeg kunne ikke finde ${miss.join(", ") || "det"} i menuen.`, univ: u.id };
  }
  const u = M.findUniverse(U(), a.navn || "", list);
  if (!u) return { ok: false, text: `Fandt intet univers, der hedder "${a.navn || ""}". Du har: ${M.listUniverses(U()).map((x) => x.navn).join(", ")} – og hvert område i Mere kan også åbnes som univers.` };
  return { ok: true, text: `Åbner ${u.navn}.`, univ: u.id };
}

// ---------------- Skift med swipe og tastatur ----------------
function swipe(dir) {
  const ids = M.listUniverses(U()).map((x) => x.id), i = ids.indexOf(cur);
  if (i < 0) return;
  const next = ids[(i + dir + ids.length) % ids.length];
  const r = $("#univ"); if (r) r.dataset.swipe = dir > 0 ? "l" : "r";
  openUnivers(next);
  setTimeout(() => { if ($("#univ")) delete $("#univ").dataset.swipe; }, 400);
}
function keys(e) {
  if (!$("#univ") || !cur) return;
  const typing = /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || "") || document.activeElement?.isContentEditable;
  if (e.key === "Escape") {
    if (wins.length) { wins.pop(); renderWins(); } else if (editing) { editing = false; render(); } else if (!typing) luk(); else document.activeElement.blur();
    e.preventDefault(); return;
  }
  if (typing || e.metaKey || e.ctrlKey) return;
  if (e.key === "/") { e.preventDefault(); $("#univAsk")?.focus(); return; }
  if (e.key === "e" || e.key === "E") { editing = !editing; render(); return; }
  if (e.altKey && /^[1-9]$/.test(e.key)) { const u = M.listUniverses(U())[+e.key - 1]; if (u) { e.preventDefault(); openUnivers(u.id); } return; }
  if (e.key === "ArrowRight" && e.shiftKey) return swipe(1);   // Alt + pil er tilbage og frem (nav-ui.js)
  if (e.key === "ArrowLeft" && e.shiftKey) return swipe(-1);
}

// ---------------- Docken ----------------
function dockList() { const L = (state.settings.menuLayout ||= { order: {}, hidden: [], catOrder: [], custom: [], dock: null }); return L; }
function inDock(id) { return !!id && (dockList().dock || []).includes("univ:" + id); }
function toggleDock() {
  const L = dockList(), key = "univ:" + cur;
  const d = [...(L.dock || ["home", "chat", "agents"])];
  if (d.includes(key)) d.splice(d.indexOf(key), 1, d.includes("chat") ? "agents" : "chat");
  else d.splice(2, 1, key);
  L.dock = [...new Set(d)].slice(0, 3);
  save("settings"); renderDock({ icon: deps.icon });
  toast(inDock(cur) ? "Universet ligger nu i docken" : "Fjernet fra docken");
  render();
}

// ---------------- Stemme ----------------
let rec = null;
async function voice(btn) {
  if (rec) { if (rec.state === "recording") rec.stop(); return; }
  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) return toast("Tale virker ikke i denne browser – skriv i stedet");
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); }
  catch { return toast("Giv Jarvis adgang til mikrofonen"); }
  const chunks = [];
  rec = new MediaRecorder(stream);
  rec.ondataavailable = (e) => { if (e.data?.size) chunks.push(e.data); };
  rec.onstop = async () => {
    stream.getTracks().forEach((t) => t.stop());
    const type = (rec.mimeType || chunks[0]?.type || "audio/webm").split(";")[0];
    rec = null; btn.classList.remove("rec"); btn.classList.add("wait");
    try {
      const blob = new Blob(chunks, { type });
      if (blob.size < 1500) return toast("Hørte ikke noget – tryk og tal, tryk igen når du er færdig");
      const r = await fetch(STT_API + "?lang=da", { method: "POST", headers: { "Content-Type": type }, body: blob });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || "serveren svarede " + r.status);
      const t = String(j.text || "").trim().replace(/^(hej |ok )?jarvis[,.]?\s*/i, "");
      if (!t) return toast("Hørte ikke noget");
      heard(t);
    } catch (e) { toast("Kunne ikke høre det: " + (e.message || e)); }
    finally { btn.classList.remove("wait"); }
  };
  rec.start(); btn.classList.add("rec");
  setTimeout(() => { if (rec?.state === "recording") rec.stop(); }, 30000);
}
/** Det, brugeren sagde (eller skrev): kommando i universet, ellers et spørgsmål til Jarvis. */
export function heard(text) {
  const i = $("#univAsk"); if (i) i.value = "";
  if (!command(text)) askWithContext(text);
}

// ---------------- Historik, kontekst og rapport ----------------
const tid = (ts) => { const d = new Date(ts), today = new Date().toDateString() === d.toDateString(); return today ? "kl. " + d.toLocaleTimeString("da-DK", { hour: "2-digit", minute: "2-digit" }) : d.toLocaleDateString("da-DK", { day: "numeric", month: "short" }); };
function log(ikon, tekst) { if (!cur) return; M.logEvent(U(), cur, ikon, tekst); persist(true); refreshWidget("historik"); }

function context() {
  const u = getU(cur);
  const res = Object.entries((U().results || {})[cur] || {}).sort((a, b) => b[1].ts - a[1].ts).slice(0, 8).map(([id, r]) => [label(id), r.text]);
  const today = new Date().toISOString().slice(0, 10);
  const frister = (state.cases || []).filter((c) => c.status !== "lukket").flatMap((c) => (c.frister || []).filter((f) => f.dato && f.dato >= today).map((f) => `${f.dato}: ${f.hvad} (${c.titel || c.omraade || "sag"})`)).slice(0, 8);
  return { navn: u.navn, tekst: u.indbygget ? "" : u.tekst, noter: u.tiles.filter((t) => t.ref === "note").map((t) => t.tekst || ""), resultater: res, frister };
}
function askWithContext(q) {
  log("chat", q.slice(0, 120));
  const c = context();
  ask(M.universePrompt(q, c));
}
function report() {
  const c = context();
  log("file", "Bad Jarvis om en rapport");
  ask(M.reportPrompt({ ...c, frister: getU(cur).tiles.some((t) => t.ref === "frister" || ["jura", "minesager"].includes(t.ref)) ? c.frister : [] }));
}

// ---------------- Live kurser ----------------
const Q = { at: 0, list: [], fejl: "", busy: false, timer: 0 };
async function fetchQuotes() {
  if (Q.busy) return; Q.busy = true;
  try {
    const watch = (state.settings.trader?.watch || DEFAULT_WATCH).slice(0, 12);
    const { api } = await import("./account.js");
    const r = await api(`/api/markets/quotes?symbols=${encodeURIComponent(watch.join(","))}`);
    Q.list = (r?.kurser || []).filter((q) => !q.fejl && q.kurs != null); Q.fejl = Q.list.length ? "" : "Ingen kurser lige nu";
  } catch (e) { Q.fejl = /401|log/i.test(String(e.message || e)) ? "Log ind for at se kurser" : "Kurserne kunne ikke hentes lige nu"; }
  Q.at = Date.now(); Q.busy = false;
  refreshWidget("kurser");
}
function kurserBody(t) {
  if (!Q.timer && $("#univ")) Q.timer = setInterval(() => { if (!$("#univ")) { clearInterval(Q.timer); Q.timer = 0; return; } if (document.querySelector('#univTiles .ut-widget[data-ref="kurser"]')) fetchQuotes(); }, 60000);
  if (!Q.at || Date.now() - Q.at > 60000) setTimeout(fetchQuotes, 0);
  if (!Q.list.length) return `<p class="muted">${Q.at ? esc(Q.fejl) : "Henter kurser …"}</p><button class="chip" data-open="aktier">Mine aktier</button>`;
  const big = M.dims(t).h > 1, n = big ? 8 : 3;
  return `<ul class="ut-q">${Q.list.slice(0, n).map((q) => { const p = +q.aendring_pct || 0, up = p >= 0, sp = Array.isArray(q.spark) && q.spark.length > 2 && big ? `<svg viewBox="0 0 60 18" class="ut-spark ${up ? "pos" : "neg"}"><path d="${sparkPath(q.spark, 60, 18)}"/></svg>` : "";
    return `<li><b>${esc(q.navn || q.symbol)}</b>${sp}<span>${Number(q.kurs).toLocaleString("da-DK", { maximumFractionDigits: 2 })}</span><em class="${up ? "pos" : "neg"}">${up ? "+" : ""}${p.toFixed(2)}%</em></li>`; }).join("")}</ul>`;
}

// ---------------- Fri placering ----------------
const cols = () => { const r = $("#univ"); const v = r ? parseInt(getComputedStyle(r).getPropertyValue("--cols")) : 0; return v || 6; };
const freeOn = (u) => !!u?.fri && !isPhone() && cols() >= 6;
function dragFree(e, el) {
  e.preventDefault(); e.stopPropagation();
  const grid = $("#univTiles"), cs = getComputedStyle(grid), n = cols();
  const colW = parseFloat(cs.gridTemplateColumns.split(" ")[0]) + parseFloat(cs.columnGap || 12), rowH = parseFloat(cs.gridAutoRows) + parseFloat(cs.rowGap || 12);
  const r0 = el.getBoundingClientRect(), dx = e.clientX - r0.left, dy = e.clientY - r0.top;
  const t = tiles().find((x) => x.id === el.dataset.id); if (!t) return;
  const { w } = M.dims(t), h = M.dims(t).h;
  const ghost = document.createElement("div"); ghost.className = "ut-ghost"; grid.append(ghost);
  Object.assign(el.style, { position: "fixed", left: r0.left + "px", top: r0.top + "px", width: r0.width + "px", height: r0.height + "px", zIndex: 80, pointerEvents: "none" });
  el.classList.add("dragging");
  let tx = 0, ty = 0;
  const mv = (ev) => {
    el.style.left = ev.clientX - dx + "px"; el.style.top = ev.clientY - dy + "px";
    const g = grid.getBoundingClientRect();
    tx = Math.max(0, Math.min(n - Math.min(w, n), Math.round((ev.clientX - dx - g.left) / colW)));
    ty = Math.max(0, Math.round((ev.clientY - dy - g.top) / rowH));
    ghost.style.gridColumn = `${tx + 1} / span ${Math.min(w, n)}`; ghost.style.gridRow = `${ty + 1} / span ${h}`;
    if (ev.clientY > innerHeight - 90) $("#univ").scrollBy(0, 12); else if (ev.clientY < 90) $("#univ").scrollBy(0, -12);
  };
  const up = () => { removeEventListener("pointermove", mv); removeEventListener("pointerup", up); ghost.remove(); setTiles(M.moveTo(tiles(), t.id, tx, ty, n)); };
  addEventListener("pointermove", mv); addEventListener("pointerup", up);
  mv(e);
}

// ---------------- Del og importér ----------------
async function share() {
  const u = getU(cur), data = JSON.stringify(M.exportUniverse(u), null, 1);
  const name = `Univers ${u.navn.replace(/[^\p{L}\p{N} _-]/gu, "").trim() || "Jarvis"}.json`;
  try {
    const file = new File([data], name, { type: "application/json" });
    if (navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file], title: u.navn, text: `Mit univers fra Jarvis: ${u.navn}` }); return; }
  } catch (e) { if (e?.name === "AbortError") return; }
  const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([data], { type: "application/json" })); a.download = name; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  toast("Universet er gemt som fil – send den til den, der skal have det");
}
async function importFile(f) {
  if (!f) return;
  try { const c = M.importUniverse(U(), await f.text(), cat().list); persist(); changed(); openUnivers(c.id); toast(`${c.navn} er hentet ind`); }
  catch (e) { toast(e.message); }
}

// Ikoner til live-felter og værktøjer
const W_ICON = { overblik: "spark", frister: "clock", sager: "folder", firmaer: "building", alarmer: "bell", papir: "target", resultater: "calc", opgaver: "check", seneste: "repeat", kurser: "trend", historik: "clock", note: "edit" };
/** Ikonnavnet fra Mere-menuens knap (data-ic), ellers et passende standardikon. */
function iconOf(it) {
  const m = /data-ic="([^"]+)"/.exec(it?.html || "");
  if (m && hasIcon(m[1])) return m[1];
  if (M.isCalc(it?.id)) return "calc";
  return "grid";
}

// ---------------- Find mens du skriver ----------------
function tileTexts() {
  const { byId } = cat();
  return tiles().map((t) => {
    const it = byId.get(t.ref);
    const navn = t.kind === "widget" ? (M.WIDGETS[t.ref] || [t.ref])[0] : t.kind === "link" ? (t.titel || t.ref) : t.kind === "ask" ? t.ref : (it?.label || label(t.ref));
    return { id: t.id, navn, tekst: `${navn} ${it?.hint || ""} ${t.ref}`, open: t.kind === "tool" || t.kind === "calc" ? t.ref : null };
  });
}
function liveFilter(q) {
  const grid = $("#univTiles"); if (!grid) return;
  const ids = M.parseCommand(q, cat().list) ? null : M.filterTiles(q, tileTexts());
  grid.classList.toggle("filtering", !!ids);
  const set = new Set(ids || []);
  grid.querySelectorAll(":scope > .ut").forEach((el) => el.classList.toggle("match", !!ids && set.has(el.dataset.id)));
  const hint = $("#univMain .univ-hint");
  if (hint) hint.textContent = ids ? (ids.length ? `${ids.length} felt${ids.length > 1 ? "er" : ""} passer – Enter åbner, hvis navnet passer præcist, ellers spørger du Jarvis` : "Ingen felter passer – Enter spørger Jarvis") : "Hold fingeren på et felt for at indrette · beregnere regner direkte her · skriv fx \"tilføj beton\" eller \"gør firmatjek større\"";
}

// ---------------- Fælles mål ----------------
function shared() { return ((U().vaerdier || {})[cur]) || {}; }
function setShared(v) { const all = (U().vaerdier ||= {}); all[cur] = { ...(all[cur] || {}), ...v }; persist(true); }
/** Send nye fælles værdier til de andre åbne beregnere (felter og vinduer) – de regner selv igen. */
function syncShared(v, from) {
  document.querySelectorAll("#univ [data-calcform]").forEach((host) => {
    if (host === from) return;
    let changed = false;
    for (const [k, val] of Object.entries(v)) {
      const el = host.querySelector(`input[data-k="${k}"]`); if (!el) continue;
      const txt = String(val).replace(".", ",");
      if (el.value === txt) continue;
      el._sync = true; el.value = txt; el.closest("label")?.classList.add("linked", "pulse"); changed = true;
      setTimeout(() => { el._sync = false; el.closest("label")?.classList.remove("pulse"); }, 900);
    }
    if (changed) host.dispatchEvent(new Event("change", { bubbles: false }));
  });
}

// ---------------- Løs et problem ----------------
let solved = null, pendingSolve = null;
function availableCalcs() { return Object.keys(calcTools).filter((k) => M.isCalc(k)); }
async function solve(problem) {
  const u = getU(cur); if (!u) return;
  log("spark", `Løs: ${problem.slice(0, 100)}`);
  wins = wins.filter((w) => w.ref !== "__solve");
  const host = $("#univWins"); host.querySelector(".uw-solve")?.remove();
  const el = document.createElement("div");
  el.className = "uw uw-solve"; el.dataset.win = "__solve"; el.setAttribute("role", "dialog"); el.setAttribute("aria-label", "Jarvis løser");
  el.innerHTML = `<div class="uw-h"><span class="uw-t"><span class="ut-hic">${I("spark", 14)}</span>Jarvis løser det</span><button data-wx="__solve" aria-label="Luk">${I("close", 14)}</button></div>
    <div class="uw-b"><p class="sv-q">${esc(problem)}</p><div class="sv-think"><span class="sv-dots"><i></i><i></i><i></i></span>Jarvis tænker og vælger værktøjer …</div><ol class="sv-steps"></ol><div class="sv-end"></div></div>`;
  host.append(el);
  if (!isPhone()) { el.style.left = Math.max(12, (innerWidth - (split() ? parseInt(getComputedStyle(document.body).getPropertyValue("--uc-w")) || 0 : 0)) / 2 - 260) + "px"; el.style.top = "90px"; }
  wins.push({ ref: "__solve", x: parseInt(el.style.left) || 40, y: 90, z: ++zTop }); el.style.zIndex = 20 + zTop;

  // Forretningsuniverset: problemet går til den rette del af forretningsmotoren (genkenderen fra biz-vil.js)
  if (isBiz(u) && !/^Løs problemet med/.test(problem)) {
    let route = null;
    try { const V = await import("./biz-vil.js"); const conv = state.conversations.find((c) => c.id === state.settings.currentConv); route = M.bizRoute(problem, V.vilForretning, V.tilstand(state, conv?.messages || [])); } catch { route = M.bizRoute(problem); }
    const a = M.BIZ_ACTIONS[route.tool] || null;
    el.querySelector(".sv-think").innerHTML = `${I(a?.ikon || "rocket", 15)} <span><b>${esc(a?.navn || route.tool.replace(/^biz_/, "").replace("_", " "))}</b> – ${esc(route.hvorfor)}. Svaret kommer i chatten${split() ? " ved siden af" : ""}.</span>`;
    setTimeout(() => ask(route.tekst), 700);
    return;
  }
  // Et problem i et resultat uden AI: Jarvis i chatten får det hele med og foreslår løsningen
  if (/^Løs problemet med/.test(problem) && !aiReady()) { el.querySelector(".sv-think").innerHTML = `${I("chat", 15)} Jeg sender problemet til Jarvis med alt fra universet …`; setTimeout(() => askWithContext(problem), 500); return; }
  const ctx = context(), calcs = availableCalcs(), toolsHere = u.tiles.filter((t) => t.kind === "tool").map((t) => t.ref);
  let plan = null;
  if (aiReady()) {
    try {
      const descs = Object.fromEntries(calcs.map((k) => [k, calcTools[k].desc]));
      const out = await Promise.race([generate(M.planMessages(problem, { ...ctx, shared: shared() }, descs, toolsHere), { temperature: 0.2, max_tokens: 900 }), new Promise((_, rej) => setTimeout(() => rej(new Error("tid")), 30000))]);
      plan = M.parsePlan(out, calcs, toolsHere);
    } catch {}
  }
  if (!plan || !plan.trin.length) { const rp = M.rulePlan(problem, { available: calcs, shared: shared() }); plan = plan ? { ...plan, trin: rp.trin } : rp; }
  const think = el.querySelector(".sv-think"), list = el.querySelector(".sv-steps"), end = el.querySelector(".sv-end");
  if (!plan.trin.length) {
    think.innerHTML = `${I("bulb", 15)} Det kan ikke regnes her – jeg spørger Jarvis i chatten med alt fra universet.`;
    setTimeout(() => askWithContext(problem), 600);
    return;
  }
  think.innerHTML = `${I("compass", 15)} ${esc(plan.forstaaelse || `Jeg regner ${plan.trin.length} ting ud${plan.kilde === "regler" ? " ud fra dine tal" : ""}.`)}`;
  const done = [];
  for (const st of plan.trin) {
    const li = document.createElement("li"); li.className = "sv-step run";
    li.innerHTML = `<span class="sv-ic">${I("calc", 15)}</span><div><b>${esc(label(st.tool))}</b><small>${esc(st.hvorfor || "")}</small><div class="sv-res">Regner …</div></div>`;
    list.append(li);
    await new Promise((r) => setTimeout(r, 260));
    try {
      const txt = String(await calcTools[st.tool].run(st.params));
      const bad = M.PROBLEM_RE.test(txt);
      li.className = `sv-step ${bad ? "bad" : "ok"}`;
      li.querySelector(".sv-ic").innerHTML = I(bad ? "shield" : "check", 15);
      li.querySelector(".sv-res").innerHTML = `${esc(txt)}${st.antaget?.length ? `<em>Antaget: ${esc(st.antaget.join(", "))}</em>` : ""}`;
      M.noteResult(U(), cur, st.tool, bad ? `${txt} – PROBLEM` : txt);
      setShared(M.sharedFrom(st.params)); const fr = M.sharedFromResult(st.tool, txt); if (Object.keys(fr).length) setShared(fr);
      done.push({ ...st, txt, bad });
    } catch (e) {
      li.className = "sv-step bad"; li.querySelector(".sv-ic").innerHTML = I("info", 15);
      li.querySelector(".sv-res").textContent = `Kunne ikke regne: ${e.message || e}`;
    }
  }
  persist(); refreshWidget("resultater"); refreshWidget("overblik"); refreshWidget("historik");
  solved = { problem, done, plan };
  const probs = done.filter((d) => d.bad);
  end.innerHTML = `${probs.length ? `<p class="sv-warn">${I("shield", 15)} ${probs.length} problem${probs.length > 1 ? "er" : ""} fundet – tryk "Spørg Jarvis om resten", så foreslår han en løsning.</p>` : ""}
    ${(plan.spoerg || []).length ? `<div class="sv-ask"><b>Jarvis mangler at vide:</b><ul>${plan.spoerg.map((q) => `<li>${esc(q)}</li>`).join("")}</ul></div>` : ""}
    ${(plan.forslag || []).length ? `<div class="ut-chips">${plan.forslag.map((f) => `<button class="chip" data-open="${esc(f.tool)}" title="${esc(f.hvorfor)}">${I("arrow", 13)}${esc(label(f.tool))}</button>`).join("")}</div>` : ""}
    <div class="sv-act"><button class="btn sm" data-solvepin="1">${I("pushpin", 15)}<span>Fastgør beregnerne</span></button>
    <button class="btn ghost sm" data-solvesum="1">${I("file", 15)}<span>Saml til overslag</span></button>
    <button class="btn ghost sm" data-solveask="${esc(`${problem}\n\nDet har jeg regnet ud i universet:\n${done.map((d) => `- ${label(d.tool)}: ${d.txt}`).join("\n")}\n\nHvad mangler, er der problemer, og hvad er næste skridt?`)}">${I("chat", 15)}<span>Spørg Jarvis om resten</span></button></div>`;
}
function pinSolved() {
  if (!solved) return;
  let t = tiles();
  for (const d of solved.done) t = M.addTile(t, "calc", d.tool);
  wins = wins.filter((w) => w.ref !== "__solve"); $("#univWins .uw-solve")?.remove();
  setTiles(t); toast("Beregnerne ligger på fladen med de samme tal – ret ét mål, så følger de andre med");
  log("pushpin", `Fastgjorde ${solved.done.length} beregnere`);
}
function sumSolved() {
  if (!solved) return;
  ask(M.reportPrompt({ ...context(), resultater: solved.done.map((d) => [label(d.tool), d.txt]) }).replace("status, beregninger med tal", "status, et overslag med priser, beregninger med tal"));
}

// ---------------- Forretning (business developer) ----------------
const isBiz = (u) => !!u && (u.id === "biz" || (u.tiles || []).filter((t) => t.kind === "biz").length >= 3);
let BIZM = null;
const bizMods = () => BIZM;
async function loadBiz() {
  try { const [L, P, Rg] = await Promise.all([import("./biz-labs.js"), import("./biz-projekt.js"), import("./biz-regn.js")]); BIZM = { TRIN: L.TRIN, kontrol: P.kontrol, STATUS: P.STATUS, regn: Rg.regn, rens: Rg.rens, medFaktor: Rg.medFaktor, SCENARIER: Rg.SCENARIER }; } catch { BIZM = { TRIN: [], kontrol: null, STATUS: {} }; }
  return BIZM;
}
function bizAction(ref) {
  const a = M.BIZ_ACTIONS[ref]; if (!a) return;
  M.noteUsed(U(), cur, "biz:" + ref); persist(true);
  if (!a.input) { log(a.ikon, a.navn); return ask(a.prompt()); }
  wins = wins.filter((w) => w.ref !== "__biz"); $("#univWins .uw-bizw")?.remove();
  const el = document.createElement("div");
  el.className = "uw uw-bizw"; el.dataset.win = "__biz"; el.setAttribute("role", "dialog"); el.setAttribute("aria-label", a.navn);
  el.innerHTML = `<div class="uw-h"><span class="uw-t"><span class="ut-hic">${I(a.ikon, 14)}</span>${esc(a.navn)}</span><button data-wx="__biz" aria-label="Luk">${I("close", 14)}</button></div>
    <form class="uw-b biz-form" data-bizform="${esc(ref)}"><p class="muted">${esc(a.hint)}</p>
      <label class="univ-ask"><span class="univ-chat-ic" aria-hidden="true">${I(a.ikon, 16)}</span><input name="q" placeholder="${esc(a.input)}" autocomplete="off"/></label>
      ${(a.eks || []).length ? `<div class="ut-chips">${a.eks.map((x) => `<button type="button" class="chip" data-bizeks="${esc(x)}">${esc(x)}</button>`).join("")}</div>` : ""}
      <button class="btn sm" type="submit">${I("send", 15)}<span>Send til forretningsmotoren</span></button></form>`;
  $("#univWins").append(el);
  if (!isPhone()) { el.style.left = Math.max(12, innerWidth / 2 - (split() ? 420 : 210)) + "px"; el.style.top = "120px"; }
  wins.push({ ref: "__biz", x: parseInt(el.style.left) || 40, y: 120, z: ++zTop }); el.style.zIndex = 20 + zTop;
  setTimeout(() => el.querySelector("input")?.focus(), 50);
}

/** Fra Mere → Forretning: åbn forretningsuniverset og start handlingen (vindue med eksempler, eller direkte til chatten). */
export function openBiz(ref, d = {}) {
  openUnivers("biz", d);
  if (M.BIZ_ACTIONS[ref]) setTimeout(() => bizAction(ref), 120);
}

// ---------------- Økonomi live (forretningsprojektets budget med skydere) ----------------
let okPatch = {};
function okBase() {
  const p = M.activeProject(state.biz, state.settings.bizAktiv), BM = bizMods();
  if (!p || !p.antagelser || !BM?.regn) return null;
  return { p, a: BM.rens ? BM.rens(p.antagelser) : p.antagelser };
}
let okScen = "forventet";
function okCalc(base) { const BM = bizMods(), a = { ...base.a, ...okPatch }, f = BM.SCENARIER?.[okScen]?.f; return BM.regn(f && BM.medFaktor ? BM.medFaktor(a, f) : a, { maaneder: 36 }); }
const kr = (n) => n == null ? "–" : `${Math.round(n).toLocaleString("da-DK")} kr`;
function okKpis(r) {
  const s = r.resume;
  return `<div class="ok-kpi"><span><small>Break-even</small><b>${s.break_even_maaned ? `md. ${s.break_even_maaned}` : "ikke inden 36 md."}</b></span>
    <span><small>Kapitalbehov</small><b class="${s.kapitalbehov > 0 ? "neg" : "pos"}">${kr(s.kapitalbehov)}</b></span>
    <span><small>Kassen efter 3 år</small><b class="${s.likviditet_slut < 0 ? "neg" : "pos"}">${kr(s.likviditet_slut)}</b></span>
    <span><small>LTV/CAC</small><b class="${s.ltv_cac != null && s.ltv_cac < 1 ? "neg" : ""}">${s.ltv_cac ?? "–"}</b></span></div>`;
}
function okChart(r) {
  const { d, zero } = M.cashPath(r.maaneder.map((x) => x.likviditet), 240, 64);
  return `<svg class="ok-chart" viewBox="0 0 240 64" preserveAspectRatio="none" aria-label="Kassebeholdning over 36 måneder">${zero != null ? `<line x1="0" x2="240" y1="${zero}" y2="${zero}"/>` : ""}<path d="${d}"/></svg><small class="ok-cap">Kassen måned for måned, 36 måneder</small>`;
}
function okonomiBody(t) {
  const base = okBase();
  if (!bizMods()) return `<p class="muted">Henter budgettet …</p>`;
  if (!base) return `<p class="muted">Intet budget endnu. Regn på et projekt, så kan du skrue på tallene her.</p><div class="ut-chips"><button class="chip" data-biz="budget">${I("calc", 13)}Lav et budget</button><button class="chip" data-biz="startup">${I("rocket", 13)}Byg en startup</button></div>`;
  const r = okCalc(base), v = { ...base.a, ...okPatch };
  const P = (state.biz || []).filter((x) => x?.slags === "projekt" && x.antagelser);
  const vaelg = P.length > 1 ? `<select class="ok-proj" data-okproj aria-label="Projekt">${P.map((p) => `<option value="${esc(p.id)}" ${p.id === base.p.id ? "selected" : ""}>${esc(p.navn)}</option>`).join("")}</select>` : `<b class="ok-navn">${esc(base.p.navn)}</b>`;
  const scen = `<div class="ok-scen" role="group" aria-label="Scenarie">${Object.entries(bizMods().SCENARIER || {}).map(([id, x]) => `<button class="${id === okScen ? "on" : ""}" data-okscen="${id}">${esc(x.navn)}</button>`).join("")}</div>`;
  return `<div class="ok-w" data-okw>${vaelg}${scen}<div class="ok-live">${okKpis(r)}${okChart(r)}</div>
    <div class="ok-sl">${M.BIZ_SLIDERS.map(([k, navn, enh, max, step]) => `<label><span>${esc(navn)}<em data-okv="${k}">${(+v[k]).toLocaleString("da-DK")} ${enh}</em></span><input type="range" data-okk="${k}" min="0" max="${max(+base.a[k] || 0)}" step="${step}" value="${+v[k] || 0}"/></label>`).join("")}</div>
    <div class="ut-chips"><button class="chip ok-save" data-okgem="1" ${Object.keys(okPatch).length ? "" : "disabled"}>${I("check", 13)}Gem i projektet</button><button class="chip" data-oknul="1">${I("repeat", 13)}Nulstil</button><button class="chip" data-asktxt="${esc(`Krigsrum: Hvordan får vi økonomien i ${base.p.navn} til at hænge bedre sammen?`)}">${I("people", 13)}Krigsrum om økonomien</button></div></div>`;
}
function okonomiSlide(el) {
  const base = okBase(); if (!base) return;
  okPatch[el.dataset.okk] = +el.value;
  if (Math.abs(+base.a[el.dataset.okk] - +el.value) < 1e-9) delete okPatch[el.dataset.okk];
  const w = el.closest("[data-okw]"), r = okCalc(base);
  w.querySelector(".ok-live").innerHTML = okKpis(r) + okChart(r);
  const sl = M.BIZ_SLIDERS.find((x) => x[0] === el.dataset.okk);
  w.querySelector(`[data-okv="${el.dataset.okk}"]`).textContent = `${(+el.value).toLocaleString("da-DK")} ${sl[2]}`;
  w.querySelector(".ok-save").disabled = !Object.keys(okPatch).length;
}
function okonomiSave() {
  const base = okBase(); if (!base) return;
  const txt = M.whatIfText(base.a, okPatch); if (!txt) return;
  log("calc", `Økonomi: ${txt.slice(10, 100)}`); okPatch = {};
  ask(txt);
}

// ---------------- Projektets cockpit ----------------
function openCockpit(idOrName) {
  const p = (state.biz || []).find((x) => x?.slags === "projekt" && (x.id === idOrName || x.navn === idOrName)); if (!p) return;
  const BM = bizMods() || {}, c = M.projectCockpit(p, { TRIN: BM.TRIN || [], kontrol: BM.kontrol });
  wins = wins.filter((w) => w.ref !== "__cockpit"); $("#univWins .uw-cockpit")?.remove();
  const el = document.createElement("div");
  el.className = "uw uw-cockpit"; el.dataset.win = "__cockpit"; el.setAttribute("role", "dialog"); el.setAttribute("aria-label", c.navn);
  el.innerHTML = `<div class="uw-h"><span class="uw-t"><span class="ut-hic">${I("rocket", 14)}</span>${esc(c.navn)}</span><button data-wx="__cockpit" aria-label="Luk">${I("close", 14)}</button></div>
    <div class="uw-b"><div class="ck-top"><span>${esc((BM.STATUS || {})[c.status] || c.status)}</span>${c.score != null ? `<span class="ck-score ${c.score < 50 ? "neg" : c.score < 75 ? "mid" : "pos"}">Kontrol ${c.score}/100</span>` : ""}<span>${c.klar}/${c.trin.length || 9} trin</span></div>
      <ol class="ck-trin">${c.trin.map((t) => `<li class="${t.klar ? "klar" : t.naeste ? "naeste" : ""}">${I(t.klar ? "check" : t.naeste ? "arrow" : "clock", 13)}<span>${esc(t.navn)}</span>${t.naeste ? `<button class="chip" data-asktxt="${esc(`Fortsæt projektet ${c.navn}`)}">Tag næste trin</button>` : ""}</li>`).join("")}</ol>
      ${c.huller.length ? `<h5>Huller, Jarvis har fundet</h5><ul class="ck-huller">${c.huller.map((h) => `<li class="${h.niveau}"><span>${I(h.niveau === "fejl" ? "shield" : "info", 14)}${esc(h.tekst)}</span><button class="chip" data-asktxt="${esc(h.ask)}">Luk hullet</button></li>`).join("")}</ul>` : `<p class="muted">Ingen huller fundet.</p>`}
      ${c.beslut.length ? `<h5>Beslutninger, der venter</h5><ul class="ck-huller">${c.beslut.map((b) => `<li><span>${I("check", 14)}${esc(b.tekst)}</span><button class="chip" data-asktxt="${esc(`Vis forretningsprojektet ${c.navn}`)}">Tag stilling</button></li>`).join("")}</ul>` : ""}
      <div class="sv-act"><button class="btn sm" data-asktxt="${esc(`Vis forretningsprojektet ${c.navn}`)}">${I("chat", 15)}<span>Åbn i chatten</span></button><button class="btn ghost sm" data-asktxt="${esc(`Lav et budget over 36 måneder for projektet ${c.navn}`)}">${I("calc", 15)}<span>Budget</span></button><button class="btn ghost sm" data-asktxt="${esc(`Krigsrum: Hvad er det vigtigste vi skal gøre nu med ${c.navn}?`)}">${I("people", 15)}<span>Krigsrum</span></button></div></div>`;
  $("#univWins").append(el);
  if (!isPhone()) { el.style.left = Math.max(12, innerWidth / 2 - (split() ? 460 : 250)) + "px"; el.style.top = "90px"; }
  wins.push({ ref: "__cockpit", x: parseInt(el.style.left) || 40, y: 90, z: ++zTop }); el.style.zIndex = 20 + zTop;
}
