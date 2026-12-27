// Universer på skærmen: en holografisk arbejdsflade i fuld skærm (Iron Man-agtig).
// · Felterne er værktøjer, live-felter, "spørg Jarvis"-felter og fastgjorte beregnere, der regner direkte på fladen.
// · Beregnere åbner som vinduer INDE i universet (træk dem rundt på computer/iPad), og 📌 fastgør dem som felt.
// · Langt tryk eller ✎ Indret: træk felter rundt, træk i hjørnet for bredde/højde, fjern, tilføj alt fra Mere.
// · Kommandolinjen: "tilføj beton", "gør firmatjek større", "flyt kursalarmer først" – alt andet går til Jarvis.
// · Computer/iPad på langs: chatten står ved siden af universet, så svar og kort fra Jarvis kommer uden at forlade det.
import { $, aiReady, esc, generate, save, state, toast, STT_API } from "./core.js";
import { sortable } from "./dnd.js";
import { catalogItems, renderDock } from "./menu-layout.js";
import { paperValue, newPaper, DEFAULT_WATCH } from "./trader.js";
import { sparkPath } from "./invest.js";
import { inlineCalc, calcTools, CALC_FORMS, GUIDED } from "./functions.js";
import * as M from "./univers.js";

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
export function openUnivers(id, d = {}) {
  deps = { ...deps, ...d };
  CAT = null;
  $("#univBack")?.remove();
  if (id === "ny") return openNew();
  const u = getU(id);
  if (!u) { toast("Universet findes ikke længere"); return; }
  if (cur !== id) wins = [];
  cur = id; editing = false; palette = "";
  U().last = id; persist(true);
  applySplit();
  render();
}

export function closeUnivers() {
  $("#univ")?.remove(); wins = []; clearInterval(Q.timer); Q.timer = 0;
  document.body.classList.remove("univ-open", "univ-split");
}

function applySplit() {
  const on = wide() && U().chat !== false;
  document.body.classList.toggle("univ-split", on);
  if (on && document.body.dataset.tab !== "chat") deps.go?.("chat");
}

function root() {
  let r = $("#univ");
  if (!r) {
    r = document.createElement("section");
    r.id = "univ"; r.className = "univ"; r.setAttribute("role", "dialog"); r.setAttribute("aria-label", "Univers");
    r.innerHTML = `<div class="univ-grid-bg" aria-hidden="true"></div><div id="univMain"></div><div id="univWins"></div>`;
    document.body.append(r);
    r.addEventListener("click", click);
    r.addEventListener("submit", submit);
    r.addEventListener("input", (e) => { if (e.target.id === "univFind") filterPalette(e.target.value); if (e.target.dataset.note) noteChange(e.target); });
    r.addEventListener("pointerdown", pressStart);
    r.addEventListener("dragover", (e) => { if (cur && [...(e.dataTransfer?.types || [])].some((t) => /uri-list|text\/plain/.test(t))) { e.preventDefault(); r.classList.add("dropping"); } });
    r.addEventListener("dragleave", (e) => { if (e.target === r || !r.contains(e.relatedTarget)) r.classList.remove("dropping"); });
    r.addEventListener("drop", (e) => {
      r.classList.remove("dropping");
      const url = (e.dataTransfer?.getData("text/uri-list") || e.dataTransfer?.getData("text/plain") || "").split("\n").find((l) => /^https?:\/\//i.test(l.trim()));
      if (!url || !cur) return;
      e.preventDefault();
      const lt = M.linkTile(url.trim()); if (!lt) return;
      setTiles([...tiles(), lt]); log("🔗", `Link: ${lt.titel}`); toast("Linket er lagt i universet"); flash(lt.ref);
    });
    r.addEventListener("pointermove", tilt);
    if (!root._rs) { root._rs = true; addEventListener("resize", () => { if ($("#univ") && cur) { const was = split(); applySplit(); if (was !== split()) render(); } }); }
    if (!root._kb) { root._kb = true; document.addEventListener("keydown", keys); }
    let sx = 0, sy = 0, st = 0;
    r.addEventListener("touchstart", (e) => { const p = e.touches[0]; sx = p.clientX; sy = p.clientY; st = Date.now(); }, { passive: true });
    r.addEventListener("touchend", (e) => {
      if (editing || !cur || e.target.closest(".uw, .univ-switch, .univ-chat, input, textarea, select, .ut-calc-b, .univ-pal")) return;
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
  const nTools = u.tiles.filter((t) => t.kind === "tool" || t.kind === "calc").length, nLive = u.tiles.filter((t) => t.kind === "widget" || t.kind === "calc").length;
  r.style.setProperty("--u", u.farve || "#38D4FF");
  $("#univMain").innerHTML = `
  <header class="univ-top">
    <button class="univ-x" data-u="close" aria-label="Luk universet">✕</button>
    <div class="univ-core" aria-hidden="true"><svg viewBox="0 0 44 44"><circle cx="22" cy="22" r="19" class="c1"/><circle cx="22" cy="22" r="14" class="c2"/><circle cx="22" cy="22" r="8" class="c3"/></svg><span>${esc(u.ikon || "✦")}</span></div>
    <div class="univ-title"><b>${esc(u.navn)}</b><small>${esc(u.tekst || "")}</small><em>${nTools} værktøjer · ${nLive} live${u.indbygget ? "" : " · dit eget"}</em></div>
    ${wide() ? `<button class="btn ghost sm univ-chatbtn ${split() ? "on" : ""}" data-u="chat" aria-pressed="${split()}" title="Vis chatten ved siden af">💬 Chat</button>` : ""}
    <button class="btn ghost sm univ-dockbtn ${inDock(cur) ? "on" : ""}" data-u="dock" title="${inDock(cur) ? "Fjern fra docken" : "Læg universet i docken"}" aria-pressed="${inDock(cur)}">📌<span> Dock</span></button>
    <button class="btn ${editing ? "" : "ghost"} sm" data-u="edit">${editing ? "✓ Færdig" : "✎ Indret"}</button>
  </header>
  <nav class="univ-switch" aria-label="Universer">${all.map((x) => `<button class="${x.id === cur ? "on" : ""}" data-univ="${esc(x.id)}" style="--c:${esc(x.farve)}">${esc(x.ikon)} ${esc(x.navn)}</button>`).join("")}<button data-univ="ny" class="nyt">＋ Nyt univers</button><span class="univ-sep">Områder</span>${areas.map((a) => `<button class="area ${"cat:" + a === cur ? "on" : ""}" data-univ="cat:${esc(a)}">${esc(M.areaIkon(a))} ${esc(a)}</button>`).join("")}</nav>
  ${editing ? editBar(u) : ""}
  <div class="univ-tiles ${editing ? "editing" : ""}" id="univTiles">${u.tiles.map((t) => tileHtml(t, byId)).join("") || `<p class="muted univ-empty">Tomt univers. Tryk ✎ Indret og tilføj værktøjer – eller skriv "tilføj beton" nederst.</p>`}</div>
  ${editing ? paletteHtml(u) : `<p class="univ-hint muted">Hold fingeren på et felt for at indrette · beregnere regner direkte her · skriv fx "tilføj beton" eller "gør firmatjek større"</p>`}
  <form class="univ-chat" id="univChat"><span class="univ-chat-ic" aria-hidden="true">◉</span><input id="univAsk" placeholder="${isPhone() ? "Spørg Jarvis eller giv en kommando" : "Spørg Jarvis, eller skriv en kommando – fx “tilføj beton”"}" autocomplete="off" aria-label="Spørg Jarvis eller skriv en kommando"/><button class="univ-mic" type="button" data-u="mic" aria-label="Sig det" title="Sig det – fx “gør firmatjek større” eller “skift til beregnere”">🎙</button><button class="btn sm" type="submit">Send</button></form>`;
  deps.icon?.(r);
  if (editing) {
    sortable($("#univTiles"), { item: ".ut", handle: ".ut-grip", onDrop: (from, to) => setTiles(M.moveTile(tiles(), from, to)) });
  } else mountCalcs($("#univTiles"));
  if (palette) { const f = $("#univFind"); if (f) { f.value = palette; filterPalette(palette); } }
  renderWins();
}

const tiles = () => getU(cur).tiles;
function setTiles(t, keepScroll = true) { const y = $("#univ")?.scrollTop; M.setTiles(U(), cur, t); persist(); render(); if (keepScroll && $("#univ")) $("#univ").scrollTop = y; }

function editBar(u) {
  return `<div class="univ-editbar"><span class="muted">⠿ træk for at flytte · træk i hjørnet ◢ for størrelse · ✕ fjerner</span>
    ${u.indbygget ? `<button class="btn ghost sm" data-u="reset">Nulstil</button>` : `<button class="btn ghost sm" data-u="rename">Omdøb</button><button class="btn ghost sm" data-u="delete">Slet universet</button>`}</div>`;
}

function tileHtml(t, byId) {
  const { w, h } = M.dims(t);
  const sek = t.sek ? `<div class="ut-sek">${esc(t.sek)}</div>` : "";
  const ctl = editing ? `<span class="ut-grip" aria-label="Flyt">⠿</span><span class="ut-ctl"><button data-size="${esc(t.id)}" aria-label="Skift størrelse">⤢</button><button data-rm="${esc(t.id)}" aria-label="Fjern">✕</button></span><span class="ut-rs" data-rs="${esc(t.id)}" aria-label="Træk for størrelse"></span>` : "";
  const cls = `ut w${w} h${h} ut-${t.kind}`;
  const attrs = `data-id="${esc(t.id)}" data-ref="${esc(t.ref)}"`;
  if (t.kind === "tool") {
    const it = byId.get(t.ref);
    if (!it) return "";
    const live = M.isCalc(t.ref) ? `<span class="ut-live" title="Regner her i universet">⚡</span>` : "";
    return `<div class="${cls}" ${attrs}>${sek}${ctl}${live}<button class="ut-btn" data-open="${esc(t.ref)}">${it.html}</button></div>`;
  }
  if (t.kind === "calc") return `<div class="${cls}" ${attrs}>${ctl}<div class="ut-calc-h">⚡ ${esc(label(t.ref))}<button class="ut-mini" data-win="${esc(t.ref)}" title="Åbn som vindue" aria-label="Åbn som vindue">⧉</button></div><div class="ut-calc-b" data-calc="${esc(t.ref)}">${editing ? `<p class="muted">Beregneren regner, når du er færdig med at indrette.</p>` : ""}</div></div>`;
  if (t.kind === "link") { let host = ""; try { host = new URL(t.ref).hostname.replace(/^www\./, ""); } catch {} return `<div class="${cls}" ${attrs}>${ctl}<a class="ut-btn ut-link" href="${esc(t.ref)}" target="_blank" rel="noopener noreferrer" data-link="1"><span class="univ-ic">🔗</span>${esc(t.titel || host)}<small>${esc(host)}</small></a></div>`; }
  if (t.kind === "ask") return `<div class="${cls}" ${attrs}>${ctl}<button class="ut-btn ut-askbtn" data-ask="${esc(t.ref)}"><span class="univ-ic">💬</span>${esc(t.ref)}<small>Spørg Jarvis</small></button></div>`;
  const [navn] = M.WIDGETS[t.ref] || [t.ref];
  return `<div class="${cls}" ${attrs}>${sek}${ctl}<div class="ut-w"><div class="ut-wh">${esc(navn)}</div><div class="ut-wb">${widgetBody(t)}</div></div></div>`;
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
      return c.length ? `<div class="ut-big">${c.length}</div><ul>${c.slice(0, n - 1).map((x) => `<li>📁 ${esc(x.titel || x.omraade || "Sag")}</li>`).join("")}</ul>` : `<p class="muted">Ingen åbne sager.</p><button class="chip" data-open="jura">Start en sag</button>`;
    }
    case "firmaer": {
      const w = state.settings.firmaWatch || [];
      return w.length ? `<ul>${w.slice(0, n + 1).map((x) => `<li>🏢 ${esc(x.navn || x.cvr)} <small>${esc(x.cvr || "")}</small></li>`).join("")}</ul>` : `<p class="muted">Ingen firmaer overvåges.</p><button class="chip" data-open="firmatjek">Tjek et firma</button>`;
    }
    case "alarmer": {
      const a = (state.settings.trader?.alerts || []).filter((x) => !x.ramt);
      return a.length ? `<ul>${a.slice(0, n + 1).map((x) => `<li>🔔 ${esc(x.navn)} ${x.retning === "over" ? "over" : "under"} <b>${esc(x.graense)}</b></li>`).join("")}</ul>` : `<p class="muted">Ingen aktive kursalarmer.</p><button class="chip" data-open="kursalarm">Sæt en alarm</button>`;
    }
    case "papir": {
      const v = paperValue(state.settings.trader?.paper || newPaper());
      return `<div class="ut-big">${fmtKr(v.total)}</div><small class="${v.afkast_pct >= 0 ? "pos" : "neg"}">${v.afkast_pct >= 0 ? "+" : ""}${v.afkast_pct.toFixed(1)} % · ${v.handler} handler</small>${big ? `<div class="ut-chips"><button class="chip" data-open="papirkonto">Handl</button><button class="chip" data-open="tidsmaskine">Tidsmaskine</button></div>` : ""}`;
    }
    case "opgaver": {
      const o = (state.tasks || []).filter((x) => !x.done).sort((a, b) => String(a.due || "9").localeCompare(String(b.due || "9"))).slice(0, n);
      return o.length ? `<ul>${o.map((x) => `<li>○ ${esc(x.title)}${x.due ? ` <small>${esc(dato(x.due))}</small>` : ""}</li>`).join("")}</ul>` : `<p class="muted">Ingen åbne opgaver.</p>`;
    }
    case "resultater": {
      const r = Object.entries((U().results || {})[cur] || {}).sort((a, b) => b[1].ts - a[1].ts).slice(0, big ? 5 : 2);
      return r.length ? `<ul class="ut-res">${r.map(([id, x]) => `<li><b>${esc(label(id))}</b><span>${esc(x.text.slice(0, 140))}</span><button class="chip" data-send="${esc(id)}">Spørg Jarvis</button></li>`).join("")}</ul>` : `<p class="muted">Åbn en beregner med ⚡ – den regner her, og resultatet lander her.</p>`;
    }
    case "seneste": {
      const r = (U().recent || {})[cur] || [], { byId } = cat();
      const it = r.map((id) => byId.get(id)).filter(Boolean);
      return it.length ? `<div class="ut-chips">${it.map((i) => `<button class="chip" data-open="${esc(i.id)}">${esc(i.label)}</button>`).join("")}</div>` : `<p class="muted">Det du bruger her, dukker op her.</p>`;
    }
    case "kurser": return kurserBody(t);
    case "historik": {
      const l = ((U().log || {})[cur] || []).slice(0, big ? 8 : 3);
      return l.length ? `<ul class="ut-log">${l.map((x) => `<li><span>${x.ikon}</span>${esc(x.tekst)} <small>${esc(tid(x.ts))}</small></li>`).join("")}</ul>` : `<p class="muted">Det du laver her, bliver husket her.</p>`;
    }
    case "overblik": {
      const u = getU(cur), tr = state.settings.trader || {};
      const ins = M.insights({ navn: u.navn, tekst: u.tekst, egen: !u.indbygget, tools: u.tiles.filter((x) => x.kind === "tool" || x.kind === "calc").map((x) => x.ref),
        cases: state.cases, alerts: tr.alerts, paper: paperValue(tr.paper || newPaper()), tasks: state.tasks, results: (U().results || {})[cur] || {},
        watch: state.settings.firmaWatch, today, noter: u.tiles.filter((x) => x.ref === "note").map((x) => x.tekst), labels: Object.fromEntries(cat().list.map((c) => [c.id, c.label])) }).slice(0, big ? 5 : 2);
      return `<ul class="ut-ins">${ins.map((x, i) => `<li><button class="ut-insb" ${x.open ? `data-open="${esc(x.open)}"` : x.report ? `data-u="report"` : `data-askidx="${i}"`} ${x.ask ? `data-asktxt="${esc(x.ask)}"` : ""}><span>${x.ikon}</span>${esc(x.tekst)}</button></li>`).join("")}</ul>`;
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
    try { inlineCalc(id, host, onResult); } catch (e) { host.innerHTML = `<p class="muted">Beregneren kunne ikke åbnes: ${esc(e.message || e)}</p>`; }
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
    clearTimeout(resultFor["_l" + id]); resultFor["_l" + id] = setTimeout(() => { log("🧮", `${label(id)}: ${String(txt).slice(0, 90)}`); refreshWidget("historik"); }, 2500);
    clearTimeout(resultFor._t); resultFor._t = setTimeout(() => refreshWidget("resultater"), 300);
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
    if (!el) {
      el = document.createElement("div");
      el.className = "uw"; el.dataset.win = w.ref; el.setAttribute("role", "dialog"); el.setAttribute("aria-label", label(w.ref));
      el.innerHTML = `<div class="uw-h"><span>⚡ ${esc(label(w.ref))}</span><button data-pin="${esc(w.ref)}" title="Fastgør som felt i universet">📌 Fastgør</button><button data-wx="${esc(w.ref)}" aria-label="Luk">✕</button></div>
        <div class="uw-b"></div><div class="uw-f"><button class="btn ghost sm" data-send="${esc(w.ref)}">💬 Spørg Jarvis om resultatet</button></div>`;
      host.append(el);
      renderCalc(w.ref, el.querySelector(".uw-b"), resultFor(w.ref));
    }
    if (!isPhone()) { el.style.left = Math.max(8, Math.min(innerWidth - 300, w.x)) + "px"; el.style.top = Math.max(8, Math.min(innerHeight - 120, w.y)) + "px"; }
    el.style.zIndex = 20 + w.z;
  }
}

// ---------------- Træk: vinduer, størrelse, langt tryk ----------------
function pressStart(e) {
  if (e.button > 0) return;
  const head = e.target.closest(".uw-h");
  if (head && !e.target.closest("button") && !isPhone()) return dragWin(e, head.closest(".uw"));
  const rs = e.target.closest("[data-rs]");
  if (rs) return dragSize(e, rs);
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
  const up = () => { removeEventListener("pointermove", mv); removeEventListener("pointerup", up); el.classList.remove("resizing"); if (w !== w0 || h !== h0) setTiles(M.setSize(tiles(), t.id, w, h)); };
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
    <div class="univ-pal-g" data-g><div class="sheet-cat">Live-felter</div><div class="univ-pal-row">${Object.entries(M.WIDGETS).map(([k, [n, h]]) => `<button class="chip" data-addw="${k}" title="${esc(h)}" data-txt="${esc((n + " " + h).toLowerCase())}">${esc(n)}</button>`).join("")}<button class="chip" data-u="addask" data-txt="spørg jarvis">💬 Spørg-felt</button><button class="chip" data-u="addlink" data-txt="link hjemmeside">🔗 Link</button></div></div>
    <div class="univ-pal-g" data-g><div class="sheet-cat">⚡ Beregnere der regner direkte på fladen</div><div class="univ-pal-row">${calcs.map((c) => `<button class="chip" data-addcalc="${esc(c)}" data-txt="${esc(label(c).toLowerCase())}">⚡ ${esc(label(c))}</button>`).join("")}</div></div>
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
function backPill(back) {
  setTimeout(() => {
    $("#univBack")?.remove();
    const b = document.createElement("button");
    b.id = "univBack"; b.className = "univ-back"; b.type = "button";
    const u = getU(back);
    b.innerHTML = `<span>◂</span> ${esc(u?.ikon || "")} ${esc(u?.navn || "Universet")}`;
    b.onclick = () => { b.remove(); openUnivers(back); };
    document.body.append(b);
  }, 50);
}
function leave() { const back = cur; closeUnivers(); backPill(back); }

function openFromUniverse(toolId) {
  M.noteUsed(U(), cur, toolId); log(M.isCalc(toolId) ? "⚡" : "↗", `Åbnede ${label(toolId)}`); persist(true);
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
  if (cmd.op === "goto") { const g = M.findUniverse(U(), cmd.text, cat().list); if (!g) { toast(`Fandt intet univers, der hedder "${cmd.text}"`); return true; } openUnivers(g.id); return true; }
  if (cmd.op === "unknown") { toast(`Fandt ikke "${cmd.text}" – søg i ✎ Indret → ＋ Tilføj`); return true; }
  const r = M.applyCommand(tiles(), cmd);
  if (!r) return false;
  setTiles(r.tiles); toast(r.msg); flash(cmd.ref || cmd.widget); log("⌘", `${r.msg}: ${cmd.ref ? label(cmd.ref) : (M.WIDGETS[cmd.widget] || [cmd.widget])[0]}`);
  return true;
}

function submit(e) {
  e.preventDefault();
  if (e.target.id === "univChat") { const i = $("#univAsk"), v = i.value.trim(); if (!v) return; i.value = ""; if (!command(v)) askWithContext(v); }
  if (e.target.id === "univNew") createNew(e.target);
}

function click(e) {
  if (suppressClick) { e.preventDefault(); e.stopPropagation(); return; }
  const t = e.target.closest("button"); if (!t) return;
  const d = t.dataset;
  if (d.univ) return openUnivers(d.univ);
  if (d.tpl) return createFromTemplate(d.tpl);
  if (d.win) return openWin(d.win);
  if (d.wx) { wins = wins.filter((w) => w.ref !== d.wx); return renderWins(); }
  if (d.pin) { log("📌", `Fastgjorde ${label(d.pin)}`); wins = wins.filter((w) => w.ref !== d.pin); setTiles(M.addTile(tiles(), "calc", d.pin)); toast("Fastgjort – beregneren regner nu direkte på fladen"); flash(d.pin); return; }
  if (d.send) { const txt = lastOut[d.send] || ((U().results || {})[cur] || {})[d.send]?.text; if (!txt) return toast("Regn noget først"); return ask(`Min beregning (${label(d.send)}): ${txt}\nHvad betyder det for mig, og hvad skal jeg være opmærksom på?`); }
  if (d.asktxt && !editing && !d.open) return ask(d.asktxt);
  if (d.open && !editing) return openFromUniverse(d.open);
  if (d.ask && !editing) return ask(d.ask);
  if (d.size) return setTiles(M.resizeTile(tiles(), d.size));
  if (d.rm) return setTiles(M.removeTile(tiles(), d.rm));
  if (d.add) { setTiles(M.addTile(tiles(), "tool", d.add)); toast("Tilføjet"); return; }
  if (d.addcalc) { setTiles(M.addTile(tiles(), "calc", d.addcalc)); toast("Beregneren er lagt på fladen"); return; }
  if (d.addw) return setTiles(M.addTile(tiles(), "widget", d.addw, d.addw === "note" ? { tekst: "" } : {}));
  if (d.pick) { t.classList.toggle("on"); return; }
  switch (d.u) {
    case "close": return closeUnivers();
    case "edit": editing = !editing; palette = ""; return render();
    case "chat": U().chat = !split(); persist(true); applySplit(); return render();
    case "reset": if (confirmIt("Nulstil universet til standard?")) { M.resetUniverse(U(), cur); persist(); render(); } return;
    case "addlink": { const url = promptIt("Adresse (https://…)"); if (!url) return; const lt = M.linkTile(/^https?:/i.test(url) ? url : "https://" + url); if (!lt) return toast("Det er ikke en gyldig adresse"); setTiles([...tiles(), lt]); log("🔗", `Link: ${lt.titel}`); return; }
    case "report": return report();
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
  $("#univMain").innerHTML = `
  <header class="univ-top"><button class="univ-x" data-u="close" aria-label="Luk">✕</button>
    <div class="univ-core" aria-hidden="true"><svg viewBox="0 0 44 44"><circle cx="22" cy="22" r="19" class="c1"/><circle cx="22" cy="22" r="14" class="c2"/><circle cx="22" cy="22" r="8" class="c3"/></svg><span>✦</span></div>
    <div class="univ-title"><b>Nyt univers</b><small>Saml de værktøjer, du skal bruge til et projekt</small></div></header>
  <h4 class="univ-h">Start fra en skabelon</h4>
  <div class="univ-tpls">${M.TEMPLATES.map((t) => `<button class="univ-tpl" data-tpl="${t.id}" style="--c:${t.farve}"><span class="univ-ic">${t.ikon}</span><b>${esc(t.navn)}</b><small>${esc(t.tekst)}</small></button>`).join("")}</div>
  <h4 class="univ-h">… eller beskriv dit projekt</h4>
  <form class="univ-new" id="univNew">
    <label class="wide">Hvad skal du lave? <input name="tekst" maxlength="160" placeholder="Fx bygge et anneks på 25 m² og finde en håndværker"/></label>
    <label>Navn <input name="navn" maxlength="40" placeholder="Fx Anneks 2027"/></label>
    <label>Ikon <input name="ikon" maxlength="4" value="✦" style="width:70px"/></label>
    <div class="univ-new-act"><button class="btn sm" type="button" data-u="design">✨ Lad Jarvis designe det</button><button class="btn ghost sm" type="button" data-u="suggest">Foreslå værktøjer</button></div>
    <details class="univ-picks"><summary>Vælg værktøjerne selv</summary>${[...groups].map(([c, items]) => `<div class="sheet-cat">${esc(c)}</div><div class="univ-pal-row">${items.map((i) => `<button type="button" class="chip" data-pick="${esc(i.id)}">${esc(i.label)}</button>`).join("")}</div>`).join("")}</details>
    <button class="btn" type="submit">Lav universet</button>
  </form>`;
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
    const c = M.newUniverse(U(), { navn: f.navn.value.trim() || d.navn || f.tekst.value.trim().slice(0, 30) || "Mit univers", ikon: (f.ikon.value !== "✦" && f.ikon.value) || d.ikon || "✦", tekst: f.tekst.value.trim() || d.tekst, tools: d.tools, widgets: d.widgets, store: d.store && Object.keys(d.store).length ? d.store : null });
    persist(); changed(); openUnivers(c.id); toast("Jarvis har designet dit univers – indret videre som du vil");
  } catch (e) { toast(e.message); }
}

function createNew(f) {
  const tools = [...f.querySelectorAll("[data-pick].on")].map((b) => b.dataset.pick);
  try {
    const auto = tools.length ? tools : M.suggestTools(`${f.navn.value} ${f.tekst.value}`, cat().list);
    const c = M.newUniverse(U(), { navn: f.navn.value.trim() || f.tekst.value.trim().slice(0, 30), ikon: f.ikon.value || "✦", tekst: f.tekst.value, tools: auto });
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
      : M.newUniverse(U(), { navn: a.navn, ikon: a.ikon || "✦", tekst: a.beskrivelse || "", tools: tools.length ? tools : M.suggestTools(`${a.navn} ${a.beskrivelse || ""}`, list) });
    persist(); changed();
    return { ok: true, text: `Universet "${c.navn}" er lavet med ${c.tiles.filter((t) => t.kind === "tool").length} værktøjer og ${c.tiles.filter((t) => t.kind === "widget").length} live-felter.`, html: `<button class="chip" data-mk="univ:${esc(c.id)}">Åbn ${esc(c.navn)}</button>`, univ: c.id };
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
    if (wins.length) { wins.pop(); renderWins(); } else if (editing) { editing = false; render(); } else if (!typing) closeUnivers(); else document.activeElement.blur();
    e.preventDefault(); return;
  }
  if (typing || e.metaKey || e.ctrlKey) return;
  if (e.key === "/") { e.preventDefault(); $("#univAsk")?.focus(); return; }
  if (e.key === "e" || e.key === "E") { editing = !editing; render(); return; }
  if (e.altKey && /^[1-9]$/.test(e.key)) { const u = M.listUniverses(U())[+e.key - 1]; if (u) { e.preventDefault(); openUnivers(u.id); } return; }
  if (e.key === "ArrowRight" && e.altKey) return swipe(1);
  if (e.key === "ArrowLeft" && e.altKey) return swipe(-1);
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
  log("💬", q.slice(0, 120));
  const c = context();
  ask(M.universePrompt(q, c));
}
function report() {
  const c = context();
  log("📄", "Bad Jarvis om en rapport");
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
