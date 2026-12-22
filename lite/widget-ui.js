// Kørsel af biblioteks-kort på forsiden: hentning med cache, opdatering, opsætning, kortbiblioteket (galleri)
// og "Beskriv dit kort" – hvor Jarvis selv designer et kort ud fra din beskrivelse.
import { $$, esc, generate, save, state, toast, uid } from "./core.js";
import { md } from "./md.js";
import { myWidgets } from "./who.js";
import { icon } from "./dash-pro.js";
import { CATS, catCounts, catalogGroups, CITY_CHIPS, LIB, TZ_NAME, WIDGET_SPEC_HELP, agentSuccess, cleanCfg, dateChips, normPlace, parseIntent, placeFromCoords, placeName, placeSearch, priceArea, repoSearch, suggestFor, teaser, tzSearch, TOPIC_IDEAS, profileTopics } from "./widget-lib.js";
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
export function ctxFor(w) {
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
        const msg = e.message || "Kunne ikke hente";
        const fix = /log ind/i.test(msg) ? `<button class="btn sub sm" data-go="account" type="button">Log ind</button>`
          : s.fields?.length ? `<button class="btn sub sm" data-lib-edit="${esc(w.id)}" type="button">Ret kortet</button>` : "";
        el.insertAdjacentHTML(had ? "beforeend" : "afterbegin", `<div class="warnbox wl-err"><span>${esc(msg)}${had ? " – viser seneste data" : ""}</span>
          <span class="wl-err-act"><button class="btn ghost sm" data-retry type="button">Prøv igen</button>${fix}</span></div>`);
        el.querySelector("[data-retry]")?.addEventListener("click", () => { el.querySelector(".wl-err")?.remove(); refreshWidget(w, el, true); });
        el.querySelector("[data-lib-edit]")?.addEventListener("click", () => openConfig(w, () => goFn?.("home")));
        el.querySelectorAll("[data-go]").forEach((b) => (b.onclick = () => goFn?.(b.dataset.go)));
        el.querySelector(".wl-loading")?.remove();
      }
    } finally { el?.classList.remove("wl-busy"); inflight.delete(w.id); }
  })();
  inflight.set(w.id, p);
  return p;
}

const customs = () => myWidgets(state.settings.customWidgets);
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

/** Tal der tæller op, når et kort tegnes (springes over ved "reducér bevægelse"). Ren hjælper: finder tallet i en tekst. */
export function splitNumber(text) {
  const m = String(text).match(/^(\D*?)(-?\d[\d.]*(?:,\d+)?)(.*)$/s);
  if (!m) return null;
  const dec = (m[2].split(",")[1] || "").length, val = Number(m[2].replace(/\./g, "").replace(",", "."));
  return Number.isFinite(val) && Math.abs(val) >= 2 ? { pre: m[1], val, dec, post: m[3] } : null;
}
export function liven(el) {
  if (globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
  el.querySelectorAll(".wl-big b, .readouts dd, .bl-kpis b").forEach((n) => {
    if (n.children.length || n.dataset.live) return;
    const s = splitNumber(n.textContent); if (!s) return;
    n.dataset.live = "1"; const t0 = performance.now(), fin = n.textContent, ms = 700;
    const f = (now) => { const p = Math.min(1, (now - t0) / ms), e = 1 - (1 - p) ** 3; if (!n.isConnected) return;
      n.textContent = p >= 1 ? fin : s.pre + (s.val * e).toLocaleString("da-DK", { minimumFractionDigits: s.dec, maximumFractionDigits: s.dec }) + s.post; if (p < 1) requestAnimationFrame(f); };
    requestAnimationFrame(f);
  });
  el.querySelectorAll(".dash-list > li").forEach((li, i) => { li.classList.add("wl-in"); li.style.animationDelay = `${Math.min(i, 8) * 60}ms`; });
}

function wireInside(el) {
  liven(el);
  el.querySelectorAll("[data-go]").forEach((b) => (b.onclick = () => goFn?.(b.dataset.go)));
  el.querySelectorAll("[data-wask]").forEach((b) => (b.onclick = () => document.dispatchEvent(new CustomEvent("jarvis-ask", { detail: b.dataset.wask }))));
  el.querySelectorAll("[data-scratch]").forEach((t) => {
    let deb; t.oninput = () => { clearTimeout(deb); deb = setTimeout(() => { const w = customs().find((x) => x.id === t.dataset.scratch); if (w) { w.cfg = { ...(w.cfg || {}), text: t.value.slice(0, 4000) }; save("settings"); } }, 400); };
  });
  el.querySelectorAll("[data-focus]").forEach((b) => (b.onclick = () => startFocus(b, el)));
  el.querySelectorAll("[data-news-filter]").forEach((b) => (b.onclick = () => {
    const t = b.dataset.newsFilter;
    el.querySelectorAll("[data-news-filter]").forEach((x) => x.classList.toggle("on", x === b));
    el.querySelectorAll(".wl-news li").forEach((li) => (li.hidden = !!t && !li.dataset.topics.split("|").includes(t)));
  }));
  el.querySelectorAll("[data-news-sum]").forEach((b) => (b.onclick = () => summarizeNews(el, b)));
}

/** Jarvis læser overskrifterne og fortæller, hvad der er vigtigt for netop dig. */
async function summarizeNews(el, btn) {
  const out = el.querySelector(".wl-news-sum");
  const heads = [...el.querySelectorAll(".wl-news li:not([hidden]) a")].slice(0, 12).map((a) => "- " + a.textContent.trim());
  if (!out || !heads.length) return;
  out.hidden = false; out.innerHTML = `<span class="muted">Jarvis læser nyhederne…</span>`; btn.disabled = true;
  const p = state.settings.profile || {};
  try {
    const text = await generate([
      { role: "system", content: "Du er Jarvis. Skriv på dansk. Opsummér nyhederne i 3-5 korte punkter, og sig konkret hvad hvert punkt betyder for brugeren og brugerens firma. Brug kun overskrifterne – opfind ikke detaljer. Hvis intet er relevant, så sig det." },
      { role: "user", content: `Om mig: ${[p.firma, (p.om || "").slice(0, 400)].filter(Boolean).join(" · ")}\n\nOverskrifter:\n${heads.join("\n")}` },
    ], { max_tokens: 450, tier: "fast" });
    out.innerHTML = md(text);
  } catch (e) { out.innerHTML = `<div class="warnbox">${esc(e.message)}</div>`; }
  finally { btn.disabled = false; }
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
// Felter kan have: suggest ("place" | "repo" | "tz") = forslag mens man skriver, chips = hurtigvalg,
// geo = knap til "Brug min placering", geoArea = find elområde ud fra placering, type "date" = kalender.
const SUGGEST = {
  place: (q) => placeSearch(q),
  repo: (q) => repoSearch(q),
  tz: async (q) => tzSearch(q),
};
let repoChips = null;
async function chipsFor(f) {
  if (Array.isArray(f.chips)) return f.chips.map((c) => (typeof c === "string" ? { label: c, value: c } : c));
  if (f.chips === "cities") {
    const last = state.settings.wlPlace;
    return [...(last && !CITY_CHIPS.some((c) => c.label === last.name) ? [{ label: last.name, value: last }] : []), ...CITY_CHIPS];
  }
  if (f.chips === "tzs") return tzSearch("").slice(0, 7);
  if (f.chips === "dates") return dateChips(new Date());
  if (f.chips === "repos") {
    try { repoChips ||= (await repoSearch("")).slice(0, 5).map((r) => ({ label: r.value.split("/")[1], value: r.value })); } catch { repoChips = []; }
    return repoChips;
  }
  return [];
}
const shown = (f, v) => (f.type === "place" ? placeName(v) : f.type === "tz" ? (TZ_NAME[v] || v || "") : v ?? "");

function fieldHtml(f, v) {
  const id = "wf-" + f.k;
  const chips = f.chips ? `<div class="wl-chips" data-chips="${f.k}"></div>` : "";
  if (f.type === "select") return `<label for="${id}">${esc(f.label)}</label><div class="wl-row"><select id="${id}" data-f="${f.k}">${f.options.map((o) => `<option value="${esc(o)}" ${o === v ? "selected" : ""}>${esc(f.labels?.[o] || o)}</option>`).join("")}</select>
    ${f.geoArea ? `<button type="button" class="btn sub sm" data-geo="${f.k}">📍 Find mit område</button>` : ""}</div>`;
  if (f.type === "topics") {
    const auto = profileTopics(state);
    return `<fieldset class="wl-topics" data-topics-f="${f.k}"><legend>${esc(f.label)}</legend>
      <div class="wl-topic-list" data-f="${f.k}" data-val='${esc(JSON.stringify(v || []))}'></div>
      <div class="wl-row"><input type="text" class="wl-topic-in" placeholder="Tilføj et emne, fx ‘tagrenovering’ eller ‘Aarhus Kommune’" aria-label="Tilføj emne"/><button type="button" class="btn sub sm" data-topic-add>Tilføj</button></div>
      <span class="wl-preview-label" style="margin-top:8px">Jarvis foreslår</span>
      <div class="wl-chips" data-topic-ideas>${[...new Set([...auto, ...TOPIC_IDEAS])].slice(0, 16).map((t) => `<button type="button" class="chip" data-idea="${esc(t)}">+ ${esc(t.replace(/"/g, ""))}</button>`).join("")}</div></fieldset>`;
  }
  if (f.type === "multi") return `<fieldset class="wl-multi"><legend>${esc(f.label)}</legend>${f.options.map((o) => `<label class="wl-pill"><input type="checkbox" data-f="${f.k}" value="${esc(o)}" ${(v || []).includes(o) ? "checked" : ""}/><span>${esc(o)}</span></label>`).join("")}</fieldset>`;
  if (f.long) return `<label for="${id}">${esc(f.label)}</label><textarea id="${id}" data-f="${f.k}" rows="3" placeholder="${esc(f.placeholder || "")}">${esc(v ?? "")}</textarea>${chips}`;
  if (f.type === "date") return `<label for="${id}">${esc(f.label)}</label><input id="${id}" data-f="${f.k}" type="date" value="${esc(v || "")}"/>${chips}`;
  if (f.type === "number") return `<label for="${id}">${esc(f.label)}</label><input id="${id}" data-f="${f.k}" type="number" inputmode="numeric" min="${f.min ?? ""}" max="${f.max ?? ""}" value="${esc(v ?? "")}"/>`;
  const place = f.type === "place" ? normPlace(v) : null;
  return `<label for="${id}">${esc(f.label)}</label>
    <div class="wl-ac">
      <div class="wl-row"><input id="${id}" data-f="${f.k}" type="${f.type === "url" ? "url" : "text"}" autocomplete="off" placeholder="${esc(f.placeholder || (f.type === "url" ? "https://…" : ""))}"
        value="${esc(shown(f, v))}" ${place ? `data-place='${esc(JSON.stringify(place))}'` : ""} ${f.type === "tz" ? `data-tz="${esc(v || "")}"` : ""}
        ${f.suggest ? `role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="${id}-list"` : ""}/>
      ${f.geo ? `<button type="button" class="btn sub sm" data-geo="${f.k}" title="Brug min placering">📍 Her</button>` : ""}</div>
      ${f.suggest ? `<ul class="wl-ac-list" id="${id}-list" role="listbox" hidden></ul>` : ""}
    </div>${chips}`;
}

function readForm(root, spec) {
  const cfg = {};
  for (const f of spec.fields || []) {
    const el = root.querySelector(`[data-f="${f.k}"]`);
    if (f.type === "multi") cfg[f.k] = [...root.querySelectorAll(`[data-f="${f.k}"]:checked`)].map((x) => x.value);
    else if (f.type === "place") cfg[f.k] = el?.dataset.place ? JSON.parse(el.dataset.place) : el?.value || "";
    else if (f.type === "topics") cfg[f.k] = JSON.parse(el?.dataset.val || "[]");
    else if (f.type === "tz") cfg[f.k] = el?.dataset.tz || tzSearch(el?.value || "")[0]?.value || "";
    else cfg[f.k] = el?.value ?? "";
  }
  return cfg;
}

/** Sætter en værdi i et felt (fra forslag, hurtigvalg eller placering). */
function setField(root, f, value, fill) {
  const el = root.querySelector(`[data-f="${f.k}"]`);
  if (!el) return;
  if (f.type === "place") { const p = normPlace(value); el.value = p?.name || ""; el.dataset.place = JSON.stringify(p); }
  else if (f.type === "tz") { el.value = TZ_NAME[value] || value; el.dataset.tz = value; }
  else el.value = value;
  for (const [k, v] of Object.entries(fill || {})) { const o = root.querySelector(`[data-f="${k}"]`); if (o) o.value = v; }
  el.dispatchEvent(new Event("change", { bubbles: true }));
}

async function myPosition() {
  if (!navigator.geolocation) throw new Error("Din enhed kan ikke give en placering");
  const pos = await new Promise((ok, bad) => navigator.geolocation.getCurrentPosition(ok, () => bad(new Error("Placering blev ikke givet – tillad det i indstillingerne, eller vælg en by")), { timeout: 10000, maximumAge: 6e5 }));
  return placeFromCoords(+pos.coords.latitude.toFixed(4), +pos.coords.longitude.toFixed(4));
}

/** Gør felterne levende: forslag mens man skriver (piletaster + Enter), hurtigvalg og placering. onChange kaldes ved hver ændring. */
function wireFields(root, spec, onChange = () => {}) {
  const changed = () => onChange(readForm(root, spec));
  root.addEventListener("change", changed);
  for (const f of spec.fields || []) {
    const el = root.querySelector(`[data-f="${f.k}"]`);
    if (f.type === "topics" && el) {
      const fs = root.querySelector(`[data-topics-f="${f.k}"]`), inp = fs.querySelector(".wl-topic-in");
      const get = () => JSON.parse(el.dataset.val || "[]");
      const put = (list) => { el.dataset.val = JSON.stringify([...new Set(list)].slice(0, 8)); paintT(); el.dispatchEvent(new Event("change", { bubbles: true })); };
      const paintT = () => {
        const list = get();
        el.innerHTML = list.length ? list.map((t) => `<span class="chip on wl-topic">${esc(t.replace(/"/g, ""))}<button type="button" class="x" data-rm="${esc(t)}" aria-label="Fjern ${esc(t)}">×</button></span>`).join("")
          : `<span class="muted" style="font-size:12.5px">Ingen valgt – Jarvis vælger selv: ${esc(profileTopics(state).map((x) => x.replace(/"/g, "")).join(", ") || "tilføj et emne")}</span>`;
        el.querySelectorAll("[data-rm]").forEach((b) => (b.onclick = () => put(get().filter((x) => x !== b.dataset.rm))));
        fs.querySelectorAll("[data-idea]").forEach((b) => (b.hidden = list.includes(b.dataset.idea)));
      };
      const addIn = () => { const v = inp.value.trim(); if (v.length >= 2) { put([...get(), v.slice(0, 60)]); inp.value = ""; } };
      fs.querySelector("[data-topic-add]").onclick = addIn;
      inp.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); addIn(); } };
      fs.querySelectorAll("[data-idea]").forEach((b) => (b.onclick = () => put([...get(), b.dataset.idea])));
      paintT();
      continue;
    }
    const box = root.querySelector(`[data-chips="${f.k}"]`);
    if (box) chipsFor(f).then((cs) => {
      box.innerHTML = cs.map((c, i) => `<button type="button" class="chip" data-i="${i}">${esc(c.label)}</button>`).join("");
      box.querySelectorAll("button").forEach((b) => (b.onclick = () => {
        const c = cs[+b.dataset.i];
        if (f.long || (!f.suggest && f.type !== "date" && typeof c.value === "string" && !c.fill)) { el.value = c.value; el.dispatchEvent(new Event("change", { bubbles: true })); }
        else setField(root, f, c.value, c.fill);
        box.querySelectorAll("button").forEach((x) => x.classList.toggle("on", x === b));
      }));
    });
    root.querySelector(`[data-geo="${f.k}"]`)?.addEventListener("click", async (e) => {
      const b = e.currentTarget, txt = b.textContent; b.disabled = true; b.textContent = "Finder…";
      try {
        const p = await myPosition();
        if (f.geoArea) { el.value = priceArea(p.lon); el.dispatchEvent(new Event("change", { bubbles: true })); toast(`${p.name} ligger i ${el.value}`); }
        else setField(root, f, p);
        state.settings.wlPlace = p; save("settings");
      } catch (err) { toast(err.message); }
      finally { b.disabled = false; b.textContent = txt; }
    });
    if (!f.suggest || !el) continue;
    const ul = root.querySelector(`#wf-${f.k}-list`);
    let items = [], active = -1, deb, seq = 0;
    const close = () => { ul.hidden = true; el.setAttribute("aria-expanded", "false"); active = -1; };
    const paint = () => {
      ul.innerHTML = items.length ? items.map((it, i) => `<li role="option" id="wf-${f.k}-o${i}" aria-selected="${i === active}" data-i="${i}"><b>${esc(it.label)}</b>${it.sub ? `<small>${esc(it.sub)}</small>` : ""}</li>`).join("")
        : `<li class="muted wl-ac-none">Ingen forslag</li>`;
      ul.hidden = false; el.setAttribute("aria-expanded", "true");
      el.setAttribute("aria-activedescendant", active >= 0 ? `wf-${f.k}-o${active}` : "");
      ul.querySelectorAll("[data-i]").forEach((li) => li.addEventListener("pointerdown", (ev) => { ev.preventDefault(); choose(+li.dataset.i); }));
    };
    const choose = (i) => { const it = items[i]; if (!it) return; setField(root, f, it.value); close(); if (f.type === "place") { state.settings.wlPlace = normPlace(it.value); save("settings"); } };
    el.addEventListener("input", () => {
      if (f.type === "place") delete el.dataset.place;
      if (f.type === "tz") delete el.dataset.tz;
      clearTimeout(deb);
      const q = el.value, my = ++seq;
      deb = setTimeout(async () => {
        try { const r = await SUGGEST[f.suggest](q); if (my !== seq) return; items = r; active = r.length ? 0 : -1; paint(); }
        catch { if (my === seq) { items = []; close(); } }
      }, f.suggest === "tz" ? 0 : 250);
    });
    el.addEventListener("focus", () => { if (f.suggest === "tz" || f.suggest === "repo") el.dispatchEvent(new Event("input")); });
    el.addEventListener("keydown", (e) => {
      if (ul.hidden) return;
      if (e.key === "ArrowDown") { e.preventDefault(); active = Math.min(items.length - 1, active + 1); paint(); }
      else if (e.key === "ArrowUp") { e.preventDefault(); active = Math.max(0, active - 1); paint(); }
      else if (e.key === "Enter" && active >= 0) { e.preventDefault(); choose(active); }
      else if (e.key === "Escape") { e.stopPropagation(); close(); }
    });
    el.addEventListener("blur", () => setTimeout(() => {
      close();
      // Skrev man en by uden at vælge, tages første forslag, så kortet altid får et rigtigt sted.
      if (f.type === "place" && !el.dataset.place && items[0] && el.value.trim()) setField(root, f, items[0].value);
    }, 120));
  }
}

/** Levende forhåndsvisning af kortet med den opsætning, man er ved at lave. */
function previewer(box, type) {
  const s = LIB[type];
  let deb, seq = 0;
  return (cfg) => {
    clearTimeout(deb);
    deb = setTimeout(async () => {
      const my = ++seq, w = { id: "preview", kind: "lib", type, cfg: cleanCfg(type, cfg) };
      box.innerHTML = `<div class="muted wl-loading">Henter forhåndsvisning…</div>`;
      try {
        const data = await s.load(w.cfg, ctxFor(w));
        if (my === seq) box.innerHTML = s.render(data, w.cfg);
      } catch (e) { if (my === seq) box.innerHTML = `<div class="warnbox">${esc(e.message)}</div>`; }
    }, s.local ? 0 : 450);
  };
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
    <div class="wl-split"><div class="wl-form"><label for="wf-title">Titel</label><input id="wf-title" value="${esc(w.title)}"/>
    ${(s.fields || []).map((f) => fieldHtml(f, w.cfg?.[f.k])).join("")}</div>
    <div class="wl-preview-wrap"><span class="wl-preview-label">Forhåndsvisning</span><div class="dash-panel wl-preview"></div></div></div>
    <div class="wl-sheet-actions"><button class="btn sm" data-save type="button">Gem</button></div>`, "Redigér kort");
  m.querySelector("[data-close]").onclick = () => m.remove();
  const pv = previewer(m.querySelector(".wl-preview"), w.type);
  wireFields(m.querySelector(".wl-form"), s, pv); pv(w.cfg);
  m.querySelector("[data-save]").onclick = () => {
    w.title = m.querySelector("#wf-title").value.trim().slice(0, 80) || s.title;
    w.cfg = { ...cleanCfg(w.type, readForm(m, s)), ...(w.type === "scratch" ? { text: w.cfg?.text || "" } : {}) };
    dropCache(w.id); save("settings"); m.remove(); done?.();
  };
}

// ---------------- Jarvis finder selv: sted, elområde og repo ----------------
async function geoGranted() {
  try { return (await navigator.permissions?.query({ name: "geolocation" }))?.state === "granted"; } catch { return false; }
}
/** Bedste bud på hvor du er: husket sted → din placering (hvis tilladt, eller ask) → firmaadresse → København. */
export async function resolvePlace({ ask = false } = {}) {
  const known = normPlace(state.settings.wlPlace);
  if (known?.lat != null) return known;
  if (ask || await geoGranted()) {
    try { const p = await myPosition(); state.settings.wlPlace = p; save("settings"); return p; } catch {}
  }
  const addr = state.settings.company?.adresse || state.settings.profile?.adresse || "";
  const city = addr.match(/\b\d{4}\s+([^\d,]+)/)?.[1]?.trim();
  if (city) { try { const r = (await placeSearch(city))[0]; if (r) { state.settings.wlPlace = r.value; save("settings"); return r.value; } } catch {} }
  return CITY_CHIPS[0].value;
}
async function resolveRepo() {
  if (state.settings.wlRepo) return state.settings.wlRepo;
  try { const r = (await repoSearch(""))[0]?.value; if (r) { state.settings.wlRepo = r; save("settings"); return r; } } catch {}
  return "ReneGardos/jarvis";
}
/** Udfylder det brugeren ikke har sagt: præcist sted (også ud fra et bynavn), elområde og repo. */
export async function autoFill(type, cfg = {}, opts = {}) {
  const spec = LIB[type], out = { ...cfg };
  const pf = (spec.fields || []).find((f) => f.type === "place");
  if (pf) {
    const p = normPlace(out[pf.k]);
    if (p?.lat == null) {
      if (p?.name) { try { const r = (await placeSearch(p.name))[0]; out[pf.k] = r ? r.value : p; } catch { out[pf.k] = p; } }
      else out[pf.k] = await resolvePlace(opts);
    }
  }
  if (type === "elpris" && !cfg.area) { const p = await resolvePlace(opts); out.area = priceArea(p.lon); }
  if (type === "github" && !cfg.repo) out.repo = await resolveRepo();
  return out;
}
const autoTitle = (type, cfg, title) => {
  if (title && title !== LIB[type].title) return title;
  const pf = (LIB[type].fields || []).find((f) => f.type === "place");
  if (pf && placeName(cfg[pf.k])) return `${LIB[type].title} · ${placeName(cfg[pf.k])}`;
  if (type === "github" && cfg.repo) return `GitHub · ${cfg.repo.split("/")[1]}`;
  if (type === "elpris" && cfg.area) return `Elpris · ${cfg.area}`;
  return title || LIB[type].title;
};

/** Viser et levende resumé i et forslag (henter i baggrunden, rører intet hvis det fejler). */
async function liveTeaser(x, el) {
  const spec = LIB[x.type];
  if (!el || !spec || ["ai", "websearch", "mail", "devices"].includes(x.type)) return;
  try {
    const cfg = cleanCfg(x.type, await autoFill(x.type, x.cfg));
    const data = await spec.load(cfg, ctxFor({ id: "teaser", type: x.type, cfg }));
    const t = teaser(x.type, data);
    if (t && el.isConnected) { el.textContent = t; el.classList.add("live"); }
  } catch {}
}

/** Ét tryk: find det manglende selv, læg kortet på og tilbyd Fortryd/Tilpas. */
export async function quickAdd(type, cfg = {}, title, go, opts = {}) {
  const full = await autoFill(type, cfg, opts);
  const w = addWidget(libWidget(type, autoTitle(type, full, title), full));
  go?.("home");
  setTimeout(() => document.querySelector(`[data-w="cw:${CSS.escape(w.id)}"]`)?.scrollIntoView({ behavior: "smooth", block: "center" }), 150);
  snack(`“${w.title}” er lagt på forsiden`, [
    ...(LIB[type].fields?.length ? [["Tilpas", () => openConfig(w, () => go?.("home"))]] : []),
    ["Fortryd", () => { state.settings.customWidgets = (state.settings.customWidgets || []).filter((x) => x.id !== w.id); dropCache(w.id); save("settings"); go?.("home"); }],
  ]);
  return w;
}

/** Besked nederst med knapper (Fortryd, Tilpas …). */
export function snack(msg, actions = [], ms = 6000) {
  document.getElementById("wlSnack")?.remove();
  const el = document.createElement("div");
  el.id = "wlSnack"; el.className = "wl-snack"; el.setAttribute("role", "status");
  el.innerHTML = `<span>${esc(msg)}</span>${actions.map(([t], i) => `<button type="button" data-a="${i}">${esc(t)}</button>`).join("")}`;
  document.body.appendChild(el);
  el.querySelectorAll("[data-a]").forEach((b) => (b.onclick = () => { el.remove(); actions[+b.dataset.a][1](); }));
  setTimeout(() => el.remove(), ms);
}

/** "Byg min forside": de kort der giver mening for dig, udfyldt automatisk. */
export async function buildMyDashboard(go) {
  const existing = customs().filter((w) => w.kind === "lib").map((w) => w.type);
  await resolvePlace({ ask: true });
  const picks = suggestFor(state, { connected: isConnected(), existing }).slice(0, 6);
  const added = [];
  for (const x of picks) {
    try { const full = await autoFill(x.type, x.cfg); added.push(addWidget(libWidget(x.type, autoTitle(x.type, full), full))); } catch {}
  }
  state.settings.wlStarted = true; save("settings");
  go?.("home");
  snack(added.length ? `${added.length} kort er lagt på forsiden` : "Du har allerede de foreslåede kort", added.length ? [["Fortryd", () => {
    const ids = new Set(added.map((w) => w.id)); state.settings.customWidgets = (state.settings.customWidgets || []).filter((w) => !ids.has(w.id)); save("settings"); go?.("home");
  }]] : []);
  return added;
}

// ---------------- kortbiblioteket ----------------
const SIMPLE = { note: ["Note", "Tekst med overskrifter og punkter."], checklist: ["Tjekliste", "Punkter du kan krydse af."], links: ["Genveje", "Knapper til sider i Jarvis eller hjemmesider."],
  tasks: ["Opgavefilter", "Åbne opgaver der indeholder et ord."], stat: ["Nøgletal", "Et tal med en forklaring."] };

/** Menuen til forsiden. To faner:
 *  · "På forsiden" – alle dine kort med ikon, tænd/sluk, flyt op/ned, redigér og slet (kræver opts.manage fra dashboard.js)
 *  · "Tilføj" – kortbiblioteket med søgning, forslag med live-tal, ikoner og grupper. */
export function openCatalog(go, opts = {}) {
  const manage = opts.manage;
  let cat = "all", q = "", tab = manage && opts.tab === "mine" ? "mine" : "add";
  const m = sheet(`<div class="wl-grab" aria-hidden="true"></div>
    <div class="wl-sheet-head"><div class="wl-tabs" role="tablist">
      ${manage ? `<button type="button" role="tab" data-tab="mine">På forsiden <em id="wlMineN"></em></button>` : ""}
      <button type="button" role="tab" data-tab="add">${manage ? "Tilføj nyt" : "Tilføj kort"}</button></div>
      <button class="x" data-close type="button" aria-label="Luk">×</button></div>
    <div class="wl-top" id="wlTop">
      <div class="wl-smart">
        <label class="wl-search-wrap">${icon("search", "ic wl-search-ic")}
        <input class="wl-search" id="wlSearch" type="search" enterkeyhint="go" autocomplete="off" aria-label="Hvad vil du se på forsiden?"
          placeholder="Søg eller skriv hvad du vil se – fx vejret i Aarhus"/></label>
        <button type="button" class="btn sm wl-build" data-buildall title="Jarvis vælger og udfylder kort til dig">✨ Byg min forside</button>
      </div>
      <div id="wlBest" class="wl-best" hidden></div>
      <div class="muted wl-ai-out" id="wlDesignOut"></div>
      <div class="wl-cats" role="tablist" id="wlCats"></div>
    </div>
    <div class="wl-gallery" id="wlGallery"></div>`, "Forsiden");
  m.querySelector("[data-close]").onclick = () => m.remove();
  const gal = m.querySelector("#wlGallery"), sh = m.querySelector(".wl-sheet");
  const all = () => [...Object.entries(LIB).map(([k, s]) => ({ k, t: s.title, d: s.desc, c: s.cat })),
    ...Object.entries(SIMPLE).map(([k, [t, d]]) => ({ k, t, d, c: "custom", simple: true }))];
  const onTypes = () => customs().map((w) => (w.kind === "lib" ? w.type : w.kind));
  const setTab = (t) => {
    tab = t; sh.classList.toggle("is-mine", t === "mine");
    m.querySelectorAll("[data-tab]").forEach((b) => { b.classList.toggle("on", b.dataset.tab === t); b.setAttribute("aria-selected", b.dataset.tab === t); });
    t === "mine" ? drawMine() : draw();
  };
  m.querySelectorAll("[data-tab]").forEach((b) => (b.onclick = () => setTab(b.dataset.tab)));

  // ---- Fanen "På forsiden" ----
  function drawMine() {
    sh.classList.remove("is-config");
    const rows = manage.items(), on = rows.filter((r) => r.shown).length;
    m.querySelector("#wlMineN").textContent = `${on}/${rows.length}`;
    gal.dataset.view = "mine";
    gal.innerHTML = `<p class="wl-hint">Slå kort til og fra. På forsiden kan du også holde fingeren på et kort for at flytte det.</p>
      <div class="wl-mine-list">${rows.map((r, i) => `<div class="wl-mine-row ${r.shown ? "" : "is-off"}" data-key="${esc(r.key)}">
        <span class="wl-ic">${icon(r.icon || r.key)}</span>
        <div class="wl-mine-txt"><b>${esc(r.title)}</b><span>${esc(r.sub)}</span></div>
        <div class="wl-mine-act">
          <button type="button" class="wl-mini" data-mv="-1" ${i === 0 ? "disabled" : ""} aria-label="Flyt op">↑</button>
          <button type="button" class="wl-mini" data-mv="1" ${i === rows.length - 1 ? "disabled" : ""} aria-label="Flyt ned">↓</button>
          ${r.custom ? `<button type="button" class="wl-mini" data-ed aria-label="Redigér">${icon("edit")}</button><button type="button" class="wl-mini danger" data-del aria-label="Slet">×</button>` : ""}
          <label class="wl-switch" title="${r.shown ? "Vises" : "Skjult"}"><input type="checkbox" data-sw ${r.shown ? "checked" : ""} aria-label="Vis ${esc(r.title)}"/><span></span></label>
        </div></div>`).join("")}</div>
      <button type="button" class="wl-add-row" data-goadd>${icon("plus")}<b>Tilføj nyt kort</b><span>${Object.keys(LIB).length + Object.keys(SIMPLE).length} typer – vejr, nyheder, grafer, mål…</span></button>
      <div class="wl-mine-foot">
        <button type="button" class="btn sm" data-m="edit">Redigér forsiden</button>
        <div class="segment"><button type="button" data-mode="grid" class="${manage.mode() === "grid" ? "on" : ""}">Symmetrisk</button><button type="button" data-mode="free" class="${manage.mode() === "free" ? "on" : ""}">Fri</button></div>
        <button type="button" class="btn ghost sm" data-m="fold">Fold alle</button>
        <button type="button" class="btn ghost sm" data-m="unfold">Fold ud</button>
        <button type="button" class="btn ghost sm" data-m="reset">Nulstil</button></div>`;
    gal.querySelectorAll(".wl-mine-row").forEach((row) => {
      const key = row.dataset.key;
      row.querySelector("[data-sw]").onchange = (e) => { manage.toggle(key, e.target.checked); drawMine(); };
      row.querySelectorAll("[data-mv]").forEach((b) => (b.onclick = () => { manage.move(key, +b.dataset.mv); drawMine(); gal.querySelector(`[data-key="${CSS.escape(key)}"] [data-mv="${b.dataset.mv}"]`)?.focus(); }));
      row.querySelector("[data-ed]")?.addEventListener("click", () => { m.remove(); manage.edit(key); });
      row.querySelector("[data-del]")?.addEventListener("click", () => { manage.remove(key); drawMine(); });
    });
    gal.querySelector("[data-goadd]").onclick = () => setTab("add");
    gal.querySelectorAll("[data-mode]").forEach((b) => (b.onclick = () => { m.remove(); manage.setMode(b.dataset.mode); }));
    gal.querySelectorAll("[data-m]").forEach((b) => (b.onclick = () => {
      const a = b.dataset.m;
      if (a === "reset" && !confirm("Nulstil forsiden på denne skærm?")) return;
      if (a === "edit") { m.remove(); return manage.editDash(); }
      manage[a](); drawMine();
    }));
  }

  // ---- Fanen "Tilføj" ----
  const drawCats = () => {
    const n = catCounts(all());
    m.querySelector("#wlCats").innerHTML = [["all", "Alle"], ...Object.entries(CATS)].map(([k, v]) => `<button type="button" data-cat="${k}" class="chip ${k === cat ? "on" : ""}">${esc(v)} <em>${n[k] || 0}</em></button>`).join("");
    m.querySelectorAll("[data-cat]").forEach((b) => (b.onclick = () => { cat = b.dataset.cat; drawCats(); draw(); }));
  };
  const draw = () => {
    sh.classList.remove("is-config");
    const groups = catalogGroups(all(), { cat, q, onTypes: onTypes() });
    const sugg = cat === "all" && !q ? suggestFor(state, { connected: isConnected(), existing: customs().filter((w) => w.kind === "lib").map((w) => w.type) }) : [];
    gal.dataset.view = "list";
    const item = (x) => `<button type="button" class="wl-item" data-pick="${x.k}" data-simple="${x.simple ? 1 : ""}">
      <span class="wl-ic">${icon(x.k)}</span>
      <span class="wl-item-txt"><b>${esc(x.t)}${x.on ? ` <em class="wl-on">✓ På forsiden</em>` : ""}</b><span>${esc(x.d)}</span></span>
      ${!x.simple && LIB[x.k].fields?.length ? `<span class="wl-item-more" data-more="${x.k}" role="button" tabindex="0" title="Vælg indstillinger først" aria-label="Tilpas ${esc(x.t)} først">${icon("edit")}</span>` : ""}
      <i class="wl-item-add" aria-hidden="true">+</i></button>`;
    gal.innerHTML = (sugg.length ? `<div class="wl-sugg"><span class="wl-preview-label">Forslag til dig · ét tryk lægger det på</span><div class="wl-sugg-row">${sugg.map((x, i) => `<button type="button" class="wl-sugg-item" data-sugg="${i}">
      <span class="wl-ic">${icon(x.type)}</span><b>${esc(LIB[x.type].title)}</b><span data-teaser="${i}">${esc(x.why)}</span><i>+</i></button>`).join("")}</div></div>` : "")
      + groups.map((g) => `<section class="wl-group"><h3 class="wl-preview-label">${esc(g.title)}</h3><div class="wl-group-items">${g.items.map(item).join("")}</div></section>`).join("")
      + (!groups.length && q ? `<p class="muted wl-none">Intet færdigt kort hedder sådan – tryk “✨ Byg” ovenfor, så laver Jarvis det.</p>` : "");
    gal.querySelectorAll("[data-pick]").forEach((b) => (b.onclick = (e) => {
      if (e.target.closest("[data-more]")) return pickLib(b.dataset.pick);
      if (b.dataset.simple) return pickSimple(b.dataset.pick);
      const type = b.dataset.pick;
      // Kort der skal have et emne eller en adresse, åbner opsætningen. Resten lægges på med det samme.
      if (["source", "countdown", "websearch", "ai"].includes(type)) return pickLib(type);
      m.remove(); quickAdd(type, {}, undefined, go);
    }));
    gal.querySelectorAll("[data-sugg]").forEach((b) => (b.onclick = () => { const x = sugg[+b.dataset.sugg]; m.remove(); quickAdd(x.type, x.cfg, undefined, go); }));
    sugg.forEach((x, i) => liveTeaser(x, gal.querySelector(`[data-teaser="${i}"]`)));
  };
  drawCats();
  const best = m.querySelector("#wlBest");
  let bestItems = [];
  const showBest = () => {
    const raw = m.querySelector("#wlSearch").value.trim();
    bestItems = parseIntent(raw);
    if (!raw) { best.hidden = true; return; }
    best.hidden = false;
    best.innerHTML = `<span class="wl-preview-label">${bestItems.length ? "Bedste bud · tryk for at lægge på" : "Jarvis bygger det til dig"}</span>
      ${bestItems.map((x, i) => `<button type="button" class="wl-best-item" data-best="${i}"><b>${esc(x.title)}</b><span>${esc(x.why)}</span><i>+</i></button>`).join("")}
      <button type="button" class="wl-best-item ai" data-best="ai"><b>✨ Byg “${esc(raw.slice(0, 60))}”</b><span>Jarvis designer et kort til præcis det</span><i>→</i></button>`;
    best.querySelectorAll("[data-best]").forEach((b) => (b.onclick = () => (b.dataset.best === "ai" ? design() : useBest(+b.dataset.best))));
  };
  const useBest = (i) => { const x = bestItems[i]; if (!x) return; m.remove(); quickAdd(x.type, x.cfg, x.title, go); };
  m.querySelector("#wlSearch").oninput = (e) => { q = e.target.value.toLowerCase().trim(); if (tab !== "add") setTab("add"); showBest(); draw(); };
  m.querySelector("#wlSearch").onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); bestItems.length ? useBest(0) : design(); } };
  m.querySelector("[data-buildall]").onclick = async (e) => { e.currentTarget.disabled = true; e.currentTarget.textContent = "Finder dine kort…"; await buildMyDashboard(go); m.remove(); };
  // Fokus i søgefeltet kun på computer – på telefonen ville tastaturet dække menuen.
  if (tab === "add" && matchMedia("(hover: hover) and (pointer: fine)").matches) setTimeout(() => m.querySelector("#wlSearch")?.focus(), 50);
  const finish = (w) => { addWidget(w); m.remove(); toast(`“${w.title}” er lagt på forsiden`); go("home"); };

  function pickLib(type, preset = {}) {
    const s = LIB[type];
    if (!(s.fields || []).length) return finish(libWidget(type, s.title));
    m.querySelector(".wl-sheet").classList.add("is-config"); m.querySelector(".wl-sheet").scrollTop = 0;
    const def = (f) => preset[f.k] ?? (f.type === "place" && state.settings.wlPlace ? state.settings.wlPlace : f.def);
    gal.innerHTML = `<div class="wl-split"><div class="wl-form"><b>${esc(s.title)}</b><p class="muted">${esc(s.desc)}</p>
      ${s.presets ? `<div class="wl-chips">${s.presets.map((p, i) => `<button type="button" class="chip" data-preset="${i}">${esc(p.label)}</button>`).join("")}</div>` : ""}
      <label for="wf-title">Titel</label><input id="wf-title" value="${esc(preset.title || s.title)}"/>
      ${s.fields.map((f) => fieldHtml(f, def(f))).join("")}</div>
      <div class="wl-preview-wrap"><span class="wl-preview-label">Forhåndsvisning</span><div class="dash-panel wl-preview"></div></div></div>
      <div class="wl-sheet-actions"><button class="btn ghost sm" data-back type="button">Tilbage</button><button class="btn sm" data-add type="button">Læg på forsiden</button></div>`;
    gal.querySelector("[data-back]").onclick = draw;
    gal.querySelectorAll("[data-preset]").forEach((b) => (b.onclick = () => pickLib(type, s.presets[+b.dataset.preset].cfg)));
    const form = gal.querySelector(".wl-form"), pv = previewer(gal.querySelector(".wl-preview"), type);
    wireFields(form, s, (cfg) => {
      pv(cfg);
      // Titlen følger stedet, så man får "Vejr i Aarhus" uden at skrive det.
      const t = gal.querySelector("#wf-title"), pf = s.fields.find((f) => f.type === "place");
      if (pf && (t.value === s.title || t.dataset.auto) && placeName(cfg[pf.k])) { t.value = `${s.title} · ${placeName(cfg[pf.k])}`; t.dataset.auto = 1; }
    });
    pv(readForm(form, s));
    gal.querySelector("[data-add]").onclick = () => finish(libWidget(type, gal.querySelector("#wf-title").value, readForm(form, s)));
  }
  function pickSimple(kind) {
    m.querySelector(".wl-sheet").classList.add("is-config");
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
    const text = m.querySelector("#wlSearch").value.trim();
    if (!text) return;
    out.textContent = "Jarvis designer kortet…";
    try {
      const w = await designWidget(text);
      if (w.kind === "lib") { m.remove(); await quickAdd(w.type, w.cfg, w.title, go); } else finish(w);
    }
    catch (e) { out.innerHTML = `<span class="warnbox">${esc(e.message)}</span>`; }
  };
  setTab(tab);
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
