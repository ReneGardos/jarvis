// Kørsel af biblioteks-kort på forsiden: hentning med cache, opdatering, opsætning, kortbiblioteket (galleri)
// og "Beskriv dit kort" – hvor Jarvis selv designer et kort ud fra din beskrivelse.
import { $$, esc, generate, save, state, toast, uid } from "./core.js";
import { md } from "./md.js";
import { CATS, LIB, WIDGET_SPEC_HELP, cleanCfg, agentSuccess } from "./widget-lib.js";
import { api as srvApi, devices as srvDevices, isConnected, mail as srvMail } from "./account.js";
import { overview as bizOverview } from "./biz-ops.js";
import { WIDGET_KINDS, widgetFrom } from "./chat-actions.js";

export const MAX_WIDGETS = 40;

/** Opretter et biblioteks-kort. */
export function libWidget(type, title, cfg = {}) {
  if (!LIB[type]) throw new Error(`Ukendt korttype “${type}”`);
  return widgetFrom({ type, title, cfg });
}

/** Ethvert kort-spec (fra chatten, galleriet eller AI-designeren) → gemt kort. */
export const anyWidget = (a = {}) => widgetFrom(a);

export function addWidget(w) {
  state.settings.customWidgets = [...(state.settings.customWidgets || []), w].slice(-MAX_WIDGETS);
  save("settings");
  return w;
}

// ---------------- cache ----------------
const CK = "jarvis.wcache";
let cache = null;
const loadCache = () => { if (cache) return cache; try { cache = JSON.parse(localStorage.getItem(CK) || "{}"); } catch { cache = {}; } return cache; };
const sig = (w) => w.type + ":" + JSON.stringify(w.cfg || {});
function putCache(w, data) {
  const c = loadCache(); c[w.id] = { t: Date.now(), s: sig(w), data };
  try { localStorage.setItem(CK, JSON.stringify(c)); } catch { /* fuld: kun i hukommelsen */ }
}
function getCache(w) { const e = loadCache()[w.id]; return e && e.s === sig(w) ? e : null; }
export function dropCache(id) { const c = loadCache(); delete c[id]; try { localStorage.setItem(CK, JSON.stringify(c)); } catch {} }
const ttlOf = (w) => { const s = LIB[w.type]; return s.ttlOf ? s.ttlOf(w.cfg) : s.ttl; };
export const isStaleEntry = (e, ttl, now = Date.now()) => !e || now - e.t > ttl;

// ---------------- kontekst til load() ----------------
function ctxFor(w) {
  const on = isConnected();
  return {
    fetch: (...a) => globalThis.fetch(...a), now: new Date(), state, widget: w,
    server: on ? { devices: () => srvDevices.list(), mail: (q) => srvMail.inbox(q, true) } : null,
    search: on ? (q) => srvApi(`/api/search?q=${encodeURIComponent(q)}`) : null,
    analyze,
  };
}

/** Samler de valgte datakilder som tekst til Jarvis-analysen. */
async function gather(c) {
  const parts = [], src = c.sources || [];
  if (src.includes("opgaver")) {
    const open = (state.tasks || []).filter((t) => !t.done).slice(0, 25);
    parts.push("ÅBNE OPGAVER:\n" + (open.map((t) => `- ${t.title}${t.due ? " (frist " + t.due.slice(0, 10) + ")" : ""}`).join("\n") || "ingen"));
  }
  if (src.includes("firma") && state.business) parts.push("FIRMA:\n" + bizOverview(state.business));
  if (src.includes("agenter")) parts.push("AGENTER:\n" + (agentSuccess(state.runs).map((a) => `- ${a.agent}: ${a.done}/${a.steps} trin løst`).join("\n") || "ingen kørsler"));
  if (src.includes("hukommelse")) parts.push("HUKOMMELSE:\n" + (state.memories || []).slice(-20).map((m) => "- " + m.content).join("\n"));
  if (src.includes("github") && /^[\w.-]+\/[\w.-]+$/.test(c.repo || "")) {
    try {
      const b = `https://api.github.com/repos/${c.repo}`;
      const [cm, is] = await Promise.all([fetch(b + "/commits?per_page=10").then((r) => r.json()), fetch(b + "/issues?state=open&per_page=10").then((r) => r.json())]);
      parts.push(`GITHUB ${c.repo}:\nSeneste commits:\n` + (cm || []).map((x) => `- ${x.commit?.author?.date?.slice(0, 10)} ${x.commit?.message?.split("\n")[0]}`).join("\n") +
        "\nÅbne issues/PR:\n" + ((is || []).map((i) => `- #${i.number} ${i.title}`).join("\n") || "ingen"));
    } catch { parts.push(`GITHUB ${c.repo}: kunne ikke hentes`); }
  }
  if (src.includes("nettet")) {
    if (!isConnected()) parts.push("NETTET: ikke tilgængeligt (ikke logget ind på serveren)");
    else try {
      const r = await srvApi(`/api/search?q=${encodeURIComponent(c.q)}`);
      parts.push("FRA NETTET:\n" + (r.answer || "") + "\n" + (r.sources || []).slice(0, 5).map((s) => `- ${s.title}: ${s.url}`).join("\n"));
    } catch (e) { parts.push("NETTET: fejl – " + e.message); }
  }
  return parts.join("\n\n");
}

async function analyze(c) {
  const data = await gather(c);
  const text = await generate([
    { role: "system", content: "Du er Jarvis. Svar på dansk, kort (højst 6 punkter eller 120 ord), konkret og kun ud fra de givne data. Opfind aldrig tal. Mangler data, så sig det." },
    { role: "user", content: `Spørgsmål: ${c.q}\n\nDATA:\n${data || "(ingen data valgt)"}` },
  ], { max_tokens: 500, tier: "fast" });
  return { html: md(text), at: Date.now() };
}

// ---------------- visning ----------------
/** HTML for et biblioteks-kort med det samme (lokale kort beregnes, net-kort vises fra cache eller "Henter…"). */
export function libBody(w) {
  const s = LIB[w.type];
  if (!s) return `<div class="muted">Ukendt korttype.</div>`;
  if (s.local) {
    try { return `<div data-lib="${esc(w.id)}">${s.render(s.load(w.cfg, ctxFor(w)), w.cfg)}</div>`; }
    catch (e) { return `<div class="warnbox">${esc(e.message)}</div>`; }
  }
  const e = getCache(w);
  let inner = `<div class="muted wl-loading">Henter…</div>`;
  if (e) { try { inner = s.render(e.data, w.cfg); } catch { /* gammel cache – hentes igen */ } }
  return `<div data-lib="${esc(w.id)}" ${e ? `data-at="${e.t}"` : ""}>${inner}</div>`;
}

const inflight = new Map();
/** Henter friske data til et kort (én ad gangen pr. kort) og tegner det. */
export async function refreshWidget(w, el, force = false) {
  const s = LIB[w.type];
  if (!s || s.local) return;
  if (!force && !isStaleEntry(getCache(w), ttlOf(w))) return;
  if (inflight.has(w.id)) return inflight.get(w.id);
  el?.classList.add("wl-busy");
  const p = (async () => {
    try {
      const data = await s.load(w.cfg, ctxFor(w));
      putCache(w, data);
      if (el?.isConnected) { el.innerHTML = s.render(data, w.cfg); el.dataset.at = Date.now(); wireInside(el); }
    } catch (e) {
      if (el?.isConnected) {
        const had = getCache(w);
        el.insertAdjacentHTML(had ? "beforeend" : "afterbegin", `<div class="warnbox wl-err">${esc(e.message || "Kunne ikke hente")}${had ? " – viser seneste data" : ""}</div>`);
        el.querySelector(".wl-loading")?.remove();
      }
    } finally { el?.classList.remove("wl-busy"); inflight.delete(w.id); }
  })();
  inflight.set(w.id, p);
  return p;
}

const customs = () => state.settings.customWidgets || [];
let timer = null, goFn = null;

/** Kaldes efter forsiden er tegnet: henter data til kortene, kobler knapper og starter løbende opdatering. */
export function hydrateLib(host, go) {
  goFn = go;
  $$("[data-lib]", host).forEach((el) => {
    const w = customs().find((x) => x.id === el.dataset.lib);
    if (w) refreshWidget(w, el); wireInside(el);
  });
  $$("[data-lib-refresh]", host).forEach((b) => (b.onclick = (e) => {
    e.stopPropagation();
    const w = customs().find((x) => x.id === b.dataset.libRefresh), el = host.querySelector(`[data-lib="${CSS.escape(b.dataset.libRefresh)}"]`);
    if (w && LIB[w.type]?.local) { el.outerHTML = libBody(w); return hydrateLib(host, go); }
    if (w) refreshWidget(w, el, true);
  }));
  $$("[data-lib-edit]", host).forEach((b) => (b.onclick = (e) => { e.stopPropagation(); const w = customs().find((x) => x.id === b.dataset.libEdit); if (w) openConfig(w, () => go("home")); }));
  clearInterval(timer);
  timer = setInterval(() => {
    if (!host.isConnected) return clearInterval(timer);
    if (document.hidden) return;
    $$("[data-lib]", host).forEach((el) => {
      const w = customs().find((x) => x.id === el.dataset.lib);
      if (!w) return;
      if (LIB[w.type]?.live) { const s = LIB[w.type]; el.innerHTML = s.render(s.load(w.cfg, ctxFor(w)), w.cfg); }
      else refreshWidget(w, el);
    });
  }, 30e3);
}

function wireInside(el) {
  el.querySelectorAll("[data-go]").forEach((b) => (b.onclick = () => goFn?.(b.dataset.go)));
  el.querySelectorAll("[data-scratch]").forEach((t) => {
    let deb; t.oninput = () => { clearTimeout(deb); deb = setTimeout(() => { const w = customs().find((x) => x.id === t.dataset.scratch); if (w) { w.cfg = { ...(w.cfg || {}), text: t.value.slice(0, 4000) }; save("settings"); } }, 400); };
  });
  el.querySelectorAll("[data-focus]").forEach((b) => (b.onclick = () => startFocus(b, el)));
}

const focusTimers = new Map();
function startFocus(b, el) {
  const id = b.dataset.focus, out = el.querySelector(`[data-focus-out="${CSS.escape(id)}"]`);
  if (focusTimers.has(id)) { clearInterval(focusTimers.get(id)); focusTimers.delete(id); b.textContent = "Start"; return; }
  const end = Date.now() + (+b.dataset.min) * 60e3;
  b.textContent = "Stop";
  focusTimers.set(id, setInterval(() => {
    const left = Math.max(0, end - Date.now());
    if (out?.isConnected) out.textContent = `${String(Math.floor(left / 60e3)).padStart(2, "0")}:${String(Math.floor(left / 1e3) % 60).padStart(2, "0")}`;
    if (!left) { clearInterval(focusTimers.get(id)); focusTimers.delete(id); toast("Fokus-tid er gået – hold en pause"); try { navigator.vibrate?.(300); } catch {} if (b.isConnected) b.textContent = "Start"; }
  }, 1000));
}

// ---------------- formular til opsætning ----------------
function fieldHtml(f, v) {
  const id = "wf-" + f.k;
  if (f.type === "select") return `<label for="${id}">${esc(f.label)}</label><select id="${id}" data-f="${f.k}">${f.options.map((o) => `<option ${o === v ? "selected" : ""}>${esc(o)}</option>`).join("")}</select>`;
  if (f.type === "multi") return `<fieldset class="wl-multi"><legend>${esc(f.label)}</legend>${f.options.map((o) => `<label><input type="checkbox" data-f="${f.k}" value="${esc(o)}" ${(v || []).includes(o) ? "checked" : ""}/> ${esc(o)}</label>`).join("")}</fieldset>`;
  if (f.long) return `<label for="${id}">${esc(f.label)}</label><textarea id="${id}" data-f="${f.k}" rows="3">${esc(v ?? "")}</textarea>`;
  return `<label for="${id}">${esc(f.label)}</label><input id="${id}" data-f="${f.k}" ${f.type === "number" ? `type="number" min="${f.min ?? ""}" max="${f.max ?? ""}"` : f.type === "url" ? `type="url" placeholder="https://…"` : `type="text"`} value="${esc(v ?? "")}"/>`;
}
function readForm(root, spec) {
  const cfg = {};
  for (const f of spec.fields || []) {
    if (f.type === "multi") cfg[f.k] = [...root.querySelectorAll(`[data-f="${f.k}"]:checked`)].map((x) => x.value);
    else cfg[f.k] = root.querySelector(`[data-f="${f.k}"]`)?.value ?? "";
  }
  return cfg;
}

function sheet(html, label) {
  document.getElementById("wlSheet")?.remove();
  const m = document.createElement("div");
  m.id = "wlSheet"; m.className = "wl-sheet-wrap";
  m.innerHTML = `<div class="wl-sheet card" role="dialog" aria-modal="true" aria-label="${esc(label)}">${html}</div>`;
  document.body.appendChild(m);
  m.addEventListener("pointerdown", (e) => { if (e.target === m) m.remove(); });
  const esc_ = (e) => { if (e.key === "Escape") { m.remove(); removeEventListener("keydown", esc_); } };
  addEventListener("keydown", esc_);
  return m;
}

/** Opsætning af et eksisterende kort. */
export function openConfig(w, done) {
  const s = LIB[w.type];
  const m = sheet(`<div class="wl-sheet-head"><b>${esc(s.title)}</b><button class="x" data-close type="button" aria-label="Luk">×</button></div>
    <div class="wl-form"><label for="wf-title">Titel</label><input id="wf-title" value="${esc(w.title)}"/>
    ${(s.fields || []).map((f) => fieldHtml(f, w.cfg?.[f.k])).join("")}</div>
    <div class="wl-sheet-actions"><button class="btn sm" data-save type="button">Gem</button></div>`, "Redigér kort");
  m.querySelector("[data-close]").onclick = () => m.remove();
  m.querySelector("[data-save]").onclick = () => {
    w.title = m.querySelector("#wf-title").value.trim().slice(0, 80) || s.title;
    w.cfg = { ...cleanCfg(w.type, readForm(m, s)), ...(w.type === "scratch" ? { text: w.cfg?.text || "" } : {}) };
    dropCache(w.id); save("settings"); m.remove(); done?.();
  };
}

// ---------------- kortbiblioteket ----------------
const SIMPLE = { note: ["Note", "Tekst med overskrifter og punkter."], checklist: ["Tjekliste", "Punkter du kan krydse af."], links: ["Genveje", "Knapper til sider i Jarvis eller hjemmesider."],
  tasks: ["Opgavefilter", "Åbne opgaver der indeholder et ord."], stat: ["Nøgletal", "Et tal med en forklaring."] };

export function openCatalog(go) {
  let cat = "all", q = "";
  const m = sheet(`<div class="wl-sheet-head"><b>Tilføj kort</b><button class="x" data-close type="button" aria-label="Luk">×</button></div>
    <div class="wl-ai card">
      <label for="wlDescribe"><b>Beskriv dit eget kort</b> – Jarvis bygger det</label>
      <div class="wl-ai-row"><input id="wlDescribe" placeholder="Fx: elprisen i DK1 · commits i mit jarvis-repo · hvor meget kunderne skylder · nyt om robotstøvsugere"/>
      <button class="btn sm" data-design type="button">Byg</button></div>
      <div class="muted wl-ai-out" id="wlDesignOut"></div></div>
    <input class="wl-search" id="wlSearch" type="search" placeholder="Søg i ${Object.keys(LIB).length + Object.keys(SIMPLE).length} korttyper…" aria-label="Søg kort"/>
    <div class="segment wl-cats" role="tablist">${[["all", "Alle"], ...Object.entries(CATS)].map(([k, v]) => `<button type="button" data-cat="${k}" class="${k === "all" ? "on" : ""}">${esc(v)}</button>`).join("")}</div>
    <div class="wl-gallery" id="wlGallery"></div>`, "Tilføj kort");
  m.querySelector("[data-close]").onclick = () => m.remove();
  const gal = m.querySelector("#wlGallery");
  const draw = () => {
    const items = [...Object.entries(LIB).map(([k, s]) => ({ k, t: s.title, d: s.desc, c: s.cat })),
      ...Object.entries(SIMPLE).map(([k, [t, d]]) => ({ k, t, d, c: "custom", simple: true }))]
      .filter((x) => (cat === "all" || x.c === cat) && (!q || (x.t + " " + x.d).toLowerCase().includes(q)));
    gal.innerHTML = items.map((x) => `<button type="button" class="wl-item" data-pick="${x.k}" data-simple="${x.simple ? 1 : ""}">
      <span class="wl-item-cat">${esc(CATS[x.c])}</span><b>${esc(x.t)}</b><span>${esc(x.d)}</span></button>`).join("") || `<p class="muted">Intet fundet – beskriv kortet ovenfor, så bygger Jarvis det.</p>`;
    gal.querySelectorAll("[data-pick]").forEach((b) => (b.onclick = () => (b.dataset.simple ? pickSimple(b.dataset.pick) : pickLib(b.dataset.pick))));
  };
  m.querySelectorAll("[data-cat]").forEach((b) => (b.onclick = () => { cat = b.dataset.cat; m.querySelectorAll("[data-cat]").forEach((x) => x.classList.toggle("on", x === b)); draw(); }));
  m.querySelector("#wlSearch").oninput = (e) => { q = e.target.value.toLowerCase().trim(); draw(); };
  const finish = (w) => { addWidget(w); m.remove(); toast(`“${w.title}” er lagt på forsiden`); go("home"); };

  function pickLib(type) {
    const s = LIB[type];
    if (!(s.fields || []).length) return finish(libWidget(type, s.title));
    gal.innerHTML = `<div class="wl-form"><b>${esc(s.title)}</b><p class="muted">${esc(s.desc)}</p>
      <label for="wf-title">Titel</label><input id="wf-title" value="${esc(s.title)}"/>
      ${s.fields.map((f) => fieldHtml(f, f.def)).join("")}
      <div class="wl-sheet-actions"><button class="btn ghost sm" data-back type="button">Tilbage</button><button class="btn sm" data-add type="button">Læg på forsiden</button></div></div>`;
    gal.querySelector("[data-back]").onclick = draw;
    gal.querySelector("[data-add]").onclick = () => finish(libWidget(type, gal.querySelector("#wf-title").value, readForm(gal, s)));
  }
  function pickSimple(kind) {
    const ask = { note: "Tekst (markdown)", checklist: "Punkter, ét pr. linje", links: "Genveje, én pr. linje: Navn|side eller Navn|https://…", tasks: "Vis opgaver der indeholder (tom = alle)", stat: "Tal eller værdi" }[kind];
    gal.innerHTML = `<div class="wl-form"><b>${esc(SIMPLE[kind][0])}</b>
      <label for="wf-title">Titel</label><input id="wf-title" value="${esc(SIMPLE[kind][0])}"/>
      <label for="wf-v">${esc(ask)}</label><textarea id="wf-v" rows="4"></textarea>
      ${kind === "stat" ? `<label for="wf-l">Forklaring under tallet</label><input id="wf-l"/>` : ""}
      <div class="wl-sheet-actions"><button class="btn ghost sm" data-back type="button">Tilbage</button><button class="btn sm" data-add type="button">Læg på forsiden</button></div></div>`;
    gal.querySelector("[data-back]").onclick = draw;
    gal.querySelector("[data-add]").onclick = () => {
      const v = gal.querySelector("#wf-v").value;
      finish(widgetFrom({ kind, title: gal.querySelector("#wf-title").value, text: v, items: v.split("\n"), filter: v, value: v, label: gal.querySelector("#wf-l")?.value || "" }));
    };
  }

  const out = m.querySelector("#wlDesignOut");
  const design = async () => {
    const text = m.querySelector("#wlDescribe").value.trim();
    if (!text) return;
    out.textContent = "Jarvis designer kortet…";
    try { finish(await designWidget(text)); }
    catch (e) { out.innerHTML = `<span class="warnbox">${esc(e.message)}</span>`; }
  };
  m.querySelector("[data-design]").onclick = design;
  m.querySelector("#wlDescribe").onkeydown = (e) => { if (e.key === "Enter") design(); };
  draw();
}


/** Lader Jarvis lave et kort ud fra en beskrivelse. Returnerer et gyldigt, gemmeklart kort. */
export async function designWidget(text) {
  const raw = await generate([
    { role: "system", content: `Du laver kort til Jarvis' forside. Svar KUN med ét JSON-objekt: {"type":"…","title":"kort dansk titel", …felter}.\n${WIDGET_SPEC_HELP}` },
    { role: "user", content: text },
  ], { json: true, max_tokens: 400, temperature: 0.2, tier: "fast" });
  return parseDesign(raw, text);
}

/** Tolker AI'ens svar; falder tilbage til et analysekort, så brugeren altid får det, de bad om. Ren funktion. */
export function parseDesign(raw, text) {
  let a = null;
  try { a = JSON.parse(String(raw).match(/\{[\s\S]*\}/)?.[0] || "null"); } catch {}
  if (a && (LIB[a.type] || WIDGET_KINDS.includes(a.type) || LIB[a.kind] || WIDGET_KINDS.includes(a.kind))) return anyWidget(a);
  return libWidget("ai", String(text).slice(0, 60), { q: text, sources: ["opgaver", "firma", "nettet"] });
}
