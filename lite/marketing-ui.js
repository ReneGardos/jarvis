// SUCCESS MARKETING: siden. Henter data, tager imod tryk og skubber planerne videre, mens siden er åben.
// Alle knapper kalder rigtige endpoints. Indholdet tegnes i marketing-views.js.
import { save, state, toast } from "./core.js";
import { api, approvals, backendUrl, isConnected, jobs, platform, token } from "./account.js";
import { SECTIONS, fmt, parseRecipients, plansToPush } from "./marketing.js";
import { logo } from "./marketing-logo.js";
import { SETUP, fromLogin, single } from "./marketing-connect.js";
import { dkey, dropTime, monday, shift, weekNo } from "./marketing-calendar.js";
import { jumps, preview } from "./marketing-inbox.js";
import { countUp, dragging, morph } from "./marketing-live.js";
import { businessForm, frame, view } from "./marketing-views.js";

const M = "/api/marketing";
let host = null, nav = () => {}, s = null, data = null, timer = null, seq = 0, sig = "", drag = null, sending = null, lastLoad = 0;
const pushing = new Set(), blobs = new Map(), shownNumbers = new Map();
const B = () => `${M}/b/${s.biz.id}`;

/** Hvad hver sektion skal bruge fra serveren. */
const LOAD = {
  overview: () => ({ dash: "/dashboard", approvals: "/approvals", content: "/content", an: `/analytics?days=28&series=${s.series}` }), inbox: () => ({ inbox: "/inbox", accounts: "/accounts" }),
  director: () => ({ tasks: "/tasks", notes: "/notes" }),
  employees: () => ({ tasks: "/tasks?limit=200" }),
  social: () => ({ content: "/content", accounts: "/accounts", assets: "/assets", login: `${M}/login` }),
  calendar: () => ({ content: "/content", assets: "/assets" }),
  creative: () => ({ assets: "/assets" }),
  seo: () => ({ seo: "/seo" }),
  ads: () => ({ ads: "/ads", assets: "/assets" }),
  leads: () => ({ crm: "/crm", ...(s.open.deal ? { deal: `/crm/deals/${s.open.deal}` } : {}) }),
  crm: () => ({ crm: "/crm", ...(s.open.deal ? { deal: `/crm/deals/${s.open.deal}` } : {}) }),
  email: () => ({ email: "/email" }),
  campaigns: () => ({ campaigns: "/campaigns", ...(s.open.campaign ? { campaign: `/campaigns/${s.open.campaign}`, assets: "/assets" } : {}) }),
  analytics: () => ({ an: `/analytics?days=${s.days}&series=${s.series}`, compare: `${M}/compare?days=${s.days}` }),
  competitors: () => ({ competitors: "/competitors" }),
  automation: () => ({ plan: "/schedule" }),
  business: () => ({ notes: "/notes" }),
  settings: () => ({ accounts: "/accounts", seo: "/seo", log: "/log", login: `${M}/login` }),
};

const fresh = () => ({ section: "overview", open: {}, days: 28, series: "sessions", cal: { y: new Date().getFullYear(), m: new Date().getMonth(), day: dkey(new Date()), view: "month", only: "" }, pick: null, home: null, biz: null, names: {}, logo: "", flash: null });
const alive = () => host?.isConnected;
const post = (path, body = {}, method = "POST") => api(path, { method, body, timeoutMs: 120000 });

/** Åbn siden. where: {section, business, campaign} – fx fra chatten. */
export function renderMarketing(el, { go, where } = {}) {
  host = el; nav = go || nav; s = s || fresh(); sig = "";
  s.section = SECTIONS.some((x) => x.id === where?.section) ? where.section : s.section;
  const back = fromLogin(location.search);                      // tilbage fra login hos Facebook, LinkedIn eller WordPress
  if (back) { history.replaceState(null, "", location.pathname + location.hash); s.section = "settings"; s.open = {}; s.bid = back.business || s.bid; if (back.error) say(back.error, "bad"); }
  s.bid = back?.business || where?.business || s.bid || Number(state.settings.mkBusiness) || 0;
  if (where?.campaign) { s.section = "campaigns"; s.open = { campaign: where.campaign }; }
  host.innerHTML = `<div class="mkt" id="mkRoot"></div>`;
  const root = host.firstElementChild;
  if (!isConnected()) { root.innerHTML = `<div class="mk-hero">${logo(120)}<h2>SUCCESS MARKETING</h2><p>Log ind for at bruge bureauet. Dine virksomheder og kampagner ligger på din egen server.</p><button class="mk-btn gold" type="button" data-do="page" data-id="account">Log ind</button></div>`; wire(root); return; }
  root.innerHTML = `<div class="mk-hero">${logo(120)}<p role="status">Henter bureauet …</p></div>`;
  wire(root); drag?.off(); drag = dragging(root, dropped);
  load().then(() => back?.pick && picked(back.pick));
  clearTimeout(timer); loop(root);
}

async function load({ quiet = false } = {}) {
  const me = ++seq;
  try {
    const home = await api(M);
    if (me !== seq || !alive()) return;
    s.home = home; s.names = Object.fromEntries(home.team.map((a) => [a.key, a.name]));
    s.biz = home.businesses.find((b) => b.id === s.bid) || home.businesses.find((b) => !b.archived) || home.businesses[0] || null;
    remember(home);
    let d = null;
    if (s.biz) {
      s.bid = s.biz.id;
      const want = LOAD[s.section](), keys = Object.keys(want);
      const got = await Promise.all(keys.map((k) => api(want[k].startsWith(M) ? want[k] : B() + want[k])));
      if (me !== seq || !alive()) return;
      d = Object.fromEntries(keys.map((k, i) => [k, got[i]]));
    }
    data = d; lastLoad = Date.now(); if (d?.dash) s.unread = d.dash.unread || 0; if (d?.inbox) s.unread = (d.inbox.comments || d.inbox).filter?.((c) => c.status === "new").length ?? s.unread;
    if (drag?.busy()) return;                               // flyt ikke noget, mens brugeren trækker
    paint(quiet);
  } catch (e) {
    if (me !== seq || !alive()) return;
    if (e.status === 404 && s.open && Object.keys(s.open).length) { s.open = {}; return load(); }        // det åbne er slettet et andet sted
    if (quiet) return;
    root().innerHTML = `<div class="mk-hero">${logo(120)}<p class="mk-err" role="alert"></p><button class="mk-btn gold" type="button" data-do="reload">Prøv igen</button></div>`;
    root().querySelector(".mk-err").textContent = e.status === 403 ? "Du har ikke adgang til SUCCESS MARKETING. Spørg ejeren." : e.status === 404 ? "Serveren kender ikke SUCCESS MARKETING endnu. Den skal opdateres først." : e.message || "Serveren svarede ikke";
  }
}
const root = () => host.querySelector("#mkRoot");

function remember(home) {
  const names = home.businesses.filter((b) => !b.archived).flatMap((b) => [b.name, ...b.aliases]);
  try { localStorage.setItem("jarvis_mk_names", JSON.stringify(names)); } catch {}
}

function paint(quiet) {
  const body = !s.biz || s.open.newBusiness ? `<div class="mk-hero small"><h2>${s.biz ? "Ny virksomhed" : "Tilføj din første virksomhed"}</h2><p>Skriv til Marketing Director ovenfor, eller udfyld felterne. Hver virksomhed får sine egne data, konti og regler.</p></div><section class="mk-card">${businessForm()}</section>` : view(s, data);
  s.logo = logo(44);
  const html = frame(s, body);
  if (quiet && html === sig) return;
  const first = !sig; sig = html;
  const next = root().cloneNode(false); next.innerHTML = html;
  const y = scrollY, a = root().querySelector("#mkAsk"), text = s.clearAsk ? "" : a?.value || "";
  if (a && s.clearAsk) { a.blur(); a.value = ""; }
  const field = next.querySelector("#mkAsk"); if (field && text) field.textContent = text;      // det halvt skrevne bliver stående
  s.clearAsk = false;
  morph(root(), next, { fresh: first });
  if (Math.abs(scrollY - y) > 1) scrollTo(0, y);
  countUp(root(), shownNumbers, fmt); showPreview();
  images();
}

/** Forhåndsvisningen følger det, der står i felterne lige nu. */
function showPreview(full = false) {
  const box = root().querySelector("#mkPreview"); if (!box) return;
  const form = root().querySelector('form[data-form="content"]'), c = content(s.open.content), f = form ? Object.fromEntries(new FormData(form).entries()) : c; if (!f) return;
  const ids = form ? new FormData(form).getAll("media").map(Number) : (c.media || []).map((m) => m.asset_id), asset = (data.assets || []).find((a) => a.id === ids[0]);
  const html = preview({ platform: f.platform, kind: f.kind, body: f.body, hashtags: f.hashtags, asset, name: s.biz.name, full });
  if (box.dataset.shown !== html) { box.innerHTML = html; box.dataset.shown = html; images(); }
}
function showJumps(text) {
  const box = root().querySelector("#mkJump"); if (!box) return; box.replaceChildren(...jumps(text, s.home.businesses).map((j) => { const b = document.createElement("button"); b.type = "button"; b.className = "mk-btn"; b.dataset.do = "jump"; b.dataset.id = j.id; b.dataset.kind = j.kind; b.textContent = `Gå til ${j.name}`; return b; }));
}

/** Mediebibliotekets billeder kræver login, så de hentes med nøgle og vises som blob. */
async function images() {
  for (const img of root().querySelectorAll("img[data-asset]")) {
    const key = `${s.biz.id}/${img.dataset.asset}`; if (img.dataset.shown === key) continue;
    try {
      if (!blobs.has(key)) blobs.set(key, fetch(`${backendUrl()}${B()}/assets/${img.dataset.asset}/file`, { headers: { Authorization: "Bearer " + token() } }).then((r) => (r.ok ? r.blob() : Promise.reject(r.status))).then((b) => URL.createObjectURL(b)));
      img.src = await blobs.get(key); img.dataset.shown = key;
    } catch { blobs.delete(key); img.replaceWith(Object.assign(document.createElement("span"), { className: "mk-ph", textContent: "Kunne ikke hentes" })); }
  }
}

/** Skub planerne videre og hent status, mens siden er synlig. Lukkes den, overtager serverens hjerteslag. */
function loop(el) {
  const tick = async () => {
    if (!el.isConnected) return;
    let busy = false;
    if (!document.hidden && s.home) {
      for (const id of plansToPush(s.home.active)) if (!pushing.has(id)) push(id);
      busy = s.home.active.length > 0 || pushing.size > 0 || ["queued", "running"].includes(data?.seo?.last?.status);
      if (busy || Date.now() - lastLoad > 60000) await load({ quiet: true });
    }
    if (el.isConnected) timer = setTimeout(tick, busy ? 5000 : 8000);
  };
  timer = setTimeout(tick, 2500);
  const seen = () => { if (!el.isConnected) return document.removeEventListener("visibilitychange", seen); if (!document.hidden && Date.now() - lastLoad > 4000) load({ quiet: true }); };
  document.addEventListener("visibilitychange", seen);            // frisk med det samme, når man kommer tilbage til fanen
}
async function push(id) {
  pushing.add(id);
  try { while (alive() && !document.hidden) { const r = await api(`/api/jobs/${id}/advance`, { method: "POST", timeoutMs: 290000 }); if (r.job.terminal || !r.ran) break; } }
  catch {} finally { setTimeout(() => pushing.delete(id), 3000); }
}

const say = (text, tone = "") => { s.flash = { text, tone }; };
async function act(fn, okText = "") {
  try { const r = await fn(); if (okText) toast(okText); await load(); return r; }
  catch (e) { toast(e.message || "Det lykkedes ikke"); if (sending?.isConnected) sending.dataset.dirty = "1"; await load({ quiet: true }); return null; }
}
const open = (k, v) => { s.open = s.open[k] === v ? {} : { [k]: v }; return load(); };

async function makeOne(a) {
  const G = await import("./imagegen.js");
  s.status = `Laver "${a.title || a.prompt.slice(0, 40)}" …`; paint();
  const colors = (s.biz.colors || []).slice(0, 3).join(", ");
  const r = await G.makeImage(`${a.prompt}${colors ? `. Brand colours: ${colors}` : ""}`, { aspect: G.ASPECTS?.[a.aspect] ? a.aspect : "1:1", onStatus: (t) => { s.status = t; } });
  return { ...(String(r.image).startsWith("data:") ? { data: await shrink(r.image) } : { url: r.image }), model: r.source };
}
/** Højst ca. 1,7 MB, så det kan gemmes. */
async function shrink(src) {
  if (src.length < 2_300_000 && /^data:image\/(png|jpeg|webp)/.test(src)) return src;
  const img = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error("Billedet kunne ikke læses")); i.src = src; });
  for (const [max, q] of [[1920, 0.88], [1440, 0.82], [1080, 0.75]]) {
    const k = Math.min(1, max / Math.max(img.width, img.height)), c = document.createElement("canvas"); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
    c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
    const out = c.toDataURL("image/jpeg", q); if (out.length < 2_300_000) return out;
  }
  throw new Error("Billedet er for stort");
}
async function making(fn) {
  if (s.making) return;
  s.making = true; s.status = "";
  try { await fn(); } catch (e) { toast(e.message || "Billedet kunne ikke laves"); } finally { s.making = false; s.status = ""; await load(); }
}
const asset = (id) => data.assets.find((a) => a.id === id);
const content = (id) => (data.content || data.campaign?.content || []).find((c) => c.id === id);
const copy = async (t) => { try { await navigator.clipboard.writeText(t); toast("Kopieret"); } catch { toast("Kunne ikke kopiere"); } };

/** Én besked til direktøren. Bruges af feltet øverst og af eksemplerne. */
async function ask(text) {
  s.asking = true; paint();
  try {
    const r = await post(`${M}/ask`, { text, business_id: s.biz?.id || null });
    if (r.business_id) s.bid = r.business_id;
    if (r.business) { s.bid = r.business.id; s.section = "business"; s.open = {}; }
    if (r.type === "campaign") { s.section = "campaigns"; s.open = { campaign: r.campaign_id }; }
    else if (r.type === "plan") { s.section = "director"; s.open = { task: r.job_id }; }
    const { md } = await import("./md.js"), { esc } = await import("./core.js");
    s.flash = { html: `<div class="mk-md">${md(r.text)}</div>${(r.choices || []).map((c) => `<button type="button" class="mk-btn" data-choice="${c.id}" data-text="${esc(text)}">${esc(c.name)}</button>`).join("")}` };
    if (r.type !== "question") { s.clearAsk = true; s.askOpen = false; }
  } catch (e) { say(e.message || "Opgaven kunne ikke sendes", "bad"); }
  s.asking = false; await load();
}

function showDay(key) { s.cal.day = key; s.cal.y = +key.slice(0, 4); s.cal.m = +key.slice(5, 7) - 1; paint(); }

/** Videre til tjenestens egen loginside. Man kommer tilbage hertil med ?mk_valg=… */
async function login(kind, site = "") {
  try { const r = await post(`${B()}/login`, { kind, site, app: location.origin + location.pathname }); location.assign(r.auth_url); }
  catch (e) { say(e.message || "Login kunne ikke startes", "bad"); paint(); }
}
/** Login lykkedes. Er der kun én konto pr. platform, forbindes den med det samme; ellers vælger man. */
async function picked(id) {
  try {
    const p = { id, business: s.biz?.name, ...(await api(`${B()}/login/${id}`)) };
    if (single(p.found)) return finishLogin(id, p.found.map((f) => f.id));
    s.pick = p; paint(); root().querySelector(".mk-card.focus")?.scrollIntoView({ block: "center" });
  } catch (e) { say(e.message || "Login kunne ikke afsluttes", "bad"); paint(); }
}
const finishLogin = (id, ids) => act(async () => {
  const r = await post(`${B()}/login/${id}`, { ids }), bad = r.filter((a) => a.status !== "ok"); s.pick = null;
  say(bad.length ? `Logget ind, men testen fejlede for ${bad.map((a) => a.name).join(" og ")}: ${bad[0].error}` : `${r.map((a) => a.name).join(" og ")} er forbundet.`, bad.length ? "bad" : "");
});

/** Noget er trukket et nyt sted hen. Skærmen viser det med det samme; siger serveren nej, ryger det tilbage. */
async function dropped(el, zone) {
  const id = +el.dataset.id;
  if (zone.dataset.kind === "deal") {
    const x = data.crm.deals.find((d) => d.id === id), stage = zone.dataset.stage; if (!x || x.stage === stage) return;
    x.stage = stage; paint(); return act(() => post(`${B()}/crm/deals/${id}`, { stage }, "PATCH"), "Flyttet");
  }
  const c = content(id); if (!c) return;
  const when = dropTime(c, zone.dataset.day, zone.dataset.slot);
  if (c.status === "scheduled" && (!when || new Date(when) <= new Date())) return toast("Et planlagt opslag kan kun flyttes til et tidspunkt i fremtiden");
  c.scheduled_at = when; if (zone.dataset.day) s.cal.day = zone.dataset.day;
  paint(); return act(() => post(`${B()}/content/${id}/move`, { when }), when ? "Flyttet" : "Taget af kalenderen");
}

const DO = {
  jump: (id, b) => { root().querySelector("#mkAsk").value = ""; showJumps(""); if (b.dataset.kind === "sec") return section(id); s.bid = +id; state.settings.mkBusiness = s.bid; save("settings"); return section(s.section); },
  "preview-full": () => showPreview(true),
  folder: (id) => { s.folder = id; paint(); },
  "inbox-sync": () => act(async () => { const r = await post(`${B()}/inbox/sync`); if (r.errors.length) say(r.errors.join(" "), "bad"); else toast(r.new ? `${r.new} nye kommentarer` : "Ingen nye kommentarer"); }),
  "inbox-suggest": () => act(() => post(`${B()}/inbox/suggest`), "Holdet skriver forslag"),
  "inbox-hide": (id, b) => act(() => post(`${B()}/inbox/${id}/hide`, { on: b.dataset.on === "1" }), b.dataset.on === "1" ? "Skjult" : "Vist igen"),
  "inbox-done": (id, b) => act(() => post(`${B()}/inbox/${id}/done`, { on: b.dataset.on === "1" })),
  reload: () => load(), flash: () => { s.flash = null; paint(); }, close: () => { s.open = {}; s.draftMedia = null; load(); }, page: (id) => nav(id),
  menu: () => { s.menu = !s.menu; s.askOpen = false; paint(); }, "day-open": (id) => { s.cal.day = id; s.cal.y = +id.slice(0, 4); s.cal.m = +id.slice(5, 7) - 1; section("calendar"); },
  "ask-open": () => { s.askOpen = !s.askOpen; s.menu = false; paint(); if (s.askOpen) root().querySelector("#mkAsk").focus(); },
  goto: (id) => section(id), "new-business": () => { s.open = { newBusiness: true }; s.menu = false; paint(); scrollTo(0, 0); },
  "stop-all": () => (s.home.stopped ? confirm("Slå nødstoppet fra? Planer og tilbagetrukne opslag starter ikke af sig selv.") : true) && act(async () => { const r = await post(`${M}/stop`, { on: !s.home.stopped }); say(r.text, r.stopped ? "bad" : ""); }),
  "stop-biz": (_, b) => act(async () => { const on = b.dataset.on === "1", r = await post(`${B()}/stop`, { on }); say(on ? `Stoppet: ${r.plans} opgaver, ${r.posts} opslag, ${r.mailings} udsendelser og ${r.ads} annoncer. ${r.errors.join(" ")}` : `Nødstoppet er slået fra. ${r.resumed} opgaver fortsætter.`, on ? "bad" : ""); }),
  approve: (id) => act(async () => { const r = await approvals.approve(id); if (r && r.ok === false) throw new Error(r.error || "Handlingen lykkedes ikke"); say(r?.result?.message || r?.output?.message || "Godkendt"); }),
  reject: (id) => act(() => approvals.reject(id), "Afvist"),
  task: (id) => open("task", +id), agent: (id) => open("agent", id), note: (id) => open("note", +id), issue: (id) => open("issue", +id), account: (id) => open("account", id), asset: (id) => open("asset", +id),
  "plan-cancel": (id) => act(() => jobs.cancel(id), "Stopper opgaven"),
  adopt: (id) => act(() => post(`${B()}/notes/${id}/adopt`), "Strategien gælder nu"),
  "note-del": (id) => confirm("Slet noten?") && act(() => post(`${B()}/notes/${id}`, undefined, "DELETE")),
  // indhold
  content: (id) => { if (!["social", "calendar", "campaigns"].includes(s.section)) s.section = "social"; s.open = { ...(s.open.campaign ? { campaign: s.open.campaign } : {}), content: +id }; load().then(() => root().querySelector(".mk-card.focus")?.scrollIntoView({ block: "start" })); },
  "content-new": () => { s.open = { content: 0 }; paint(); },
  publish: (id) => { const c = content(+id); if (root().querySelector('form[data-form="content"][data-dirty]')) return toast("Gem ændringerne først"); return act(() => post(`${B()}/content/${id}/publish`, { version: c.version, when: c.scheduled_at }), "Godkendt"); },
  "review-ok": (id) => act(() => post(`${B()}/content/${id}/review`, { ok: true }), "Markeret som i orden"),
  unschedule: (id) => act(() => post(`${B()}/content/${id}/unschedule`), "Trukket tilbage"),
  manual: (id) => { const url = prompt("Adressen på opslaget (valgfri)", "https://"); if (url === null) return; return act(() => post(`${B()}/content/${id}/published-manually`, { url: url.length > 10 ? url : "" }), "Markeret som udgivet"); },
  "content-del": (id) => confirm("Slet teksten?") && act(() => { s.open = {}; return post(`${B()}/content/${id}`, undefined, "DELETE"); }),
  "copy-content": (id) => { const c = content(+id); return copy([c.title, c.body, (c.hashtags || []).join(" ")].filter(Boolean).join("\n\n")); },
  cal: (id) => { const c = s.cal; if (c.view === "week") c.day = shift(c.day, 7 * +id); else { const d = new Date(c.y, c.m + +id, 1); c.day = d.getFullYear() === new Date().getFullYear() && d.getMonth() === new Date().getMonth() ? dkey(new Date()) : dkey(d); } showDay(c.day); },
  "cal-day": (id) => { showDay(id); root().querySelector(".mk-day")?.scrollIntoView({ block: "nearest", behavior: "smooth" }); }, "cal-today": () => showDay(dkey(new Date())), "cal-view": (id) => { s.cal.view = id; paint(); }, "cal-only": (id) => { s.cal.only = id || ""; paint(); },
  "cal-plan": () => { const m = monday(s.cal.day); return ask(`Lav en indholdsplan for uge ${weekNo(m)} (${m} til ${shift(m, 6)}). Skriv opslagene som kladder med tidspunkt, så de står i kalenderen.`); },
  // forbind konti
  copy: (t) => copy(t), connect: (id) => { s.open = { connect: id }; paint(); }, login: (id) => login(id), "pick-off": () => { s.pick = null; paint(); },
  // medier
  "asset-make": (id) => making(async () => { await post(`${B()}/assets/${id}/fill`, await makeOne(asset(+id))); }),
  "asset-all": () => making(async () => { for (const a of data.assets.filter((x) => x.status === "requested" && x.kind === "image")) { if (!alive()) return; await post(`${B()}/assets/${a.id}/fill`, await makeOne(a)); } }),
  "asset-again": (id) => making(async () => { const a = asset(+id); await post(`${B()}/assets`, { title: a.title, kind: "image", prompt: a.prompt, aspect: a.aspect, parent_id: a.id, ...(await makeOne(a)) }); }),
  "asset-ok": (id) => act(() => post(`${B()}/assets/${id}/status`, { status: "approved" }, "PUT"), "Godkendt"), "asset-no": (id) => act(() => post(`${B()}/assets/${id}/status`, { status: "rejected" }, "PUT")),
  "asset-del": (id) => confirm("Slet fra mediebiblioteket?") && act(() => { s.open = {}; return post(`${B()}/assets/${id}`, undefined, "DELETE"); }),
  "asset-post": (id) => { if (asset(+id).status !== "approved") return toast("Godkend mediet først"); s.section = "social"; s.draftMedia = [{ asset_id: +id }]; s.open = { content: 0 }; return load(); },
  "asset-video": (id) => act(async () => {
    const a = asset(+id), { scenesFromText } = await import("./infra.js");
    const p = await post("/api/infra/media/projects", { title: a.title || "Video", aspect: ["9:16", "1:1", "16:9"].includes(a.aspect) ? a.aspect : "9:16", spec: { scenes: scenesFromText(a.prompt) } });
    await post(`/api/infra/media/projects/${p.id}/render`);
    await post(`${B()}/assets/${id}/fill`, { media_project_id: p.id, model: "JARVIS medie-motor (FFmpeg)" });
    say("Videoen er sat i kø. Den bliver lavet, når din Mac med JARVIS er tændt. Se den under Infrastruktur, Medier, før du godkender den.");
  }),
  // seo
  "seo-run": () => act(() => post(`${B()}/seo/audit`), "Gennemgangen er sat i gang"),
  "issue-apply": (id) => confirm("Læg rettelsen på hjemmesiden nu?") && act(async () => say((await post(`${B()}/seo/issues/${id}/apply`)).message)),
  "issue-done": (id) => act(() => post(`${B()}/seo/issues/${id}`, { status: "implemented" }, "PATCH"), "Tjekkes ved næste gennemgang"), "issue-skip": (id) => act(() => post(`${B()}/seo/issues/${id}`, { status: "ignored" }, "PATCH")),
  "kw-del": (id) => act(() => post(`${B()}/seo/keywords/${id}`, undefined, "DELETE")), "copy-schema": () => copy(data.seo.schema),
  // annoncer
  ad: (id) => { s.open = { ad: +id }; paint(); }, "ad-pause": (id) => act(() => post(`${B()}/ads/${id}/pause`), "Sat på pause"),
  share: (id) => act(async () => { const c = await post(`${B()}/content/${id}/share`); s.section = "social"; s.open = { content: c.id }; }, "Kladden er klar. Læs den, og godkend den."),
  "ad-start": (id) => { const a = data.ads.ads.find((x) => x.id === +id); return confirm(`Godkend op til ${a.daily_budget_dkk} kr. om dagen til "${a.name}" hos ${a.platform_name}? ${a.external_id ? "Annoncen begynder at bruge penge." : `Annoncen oprettes på pause med ${s.biz.name} som annoncør og betaler. Du bekræfter også, at den ikke er politisk.`}`) && act(async () => say((await post(`${B()}/ads/${id}/start`, { daily_budget_dkk: a.daily_budget_dkk })).message)); },
  sync: () => act(() => post(`${B()}/sync`), "Henter tal i baggrunden"),
  // salg
  "cvr-add": (i) => act(async () => { await post(`${B()}/crm/leads`, s.cvr[+i]); s.cvr = null; }, "Gemt som lead"),
  deal: (id) => { s.open = s.open.deal === +id ? {} : { deal: +id }; load().then(() => root().querySelector(".mk-card.focus")?.scrollIntoView({ block: "start" })); },
  "company-del": (id) => confirm("Slet virksomheden med kontakter, leads og noter? Det kan ikke fortrydes.") && act(() => { s.open = {}; return post(`${B()}/crm/companies/${id}`, undefined, "DELETE"); }, "Slettet"),
  // mail
  mail: (id) => { s.open = { mail: +id }; paint(); },
  "mail-send": (id) => { const m = data.email.mailings.find((x) => x.id === +id); return confirm(m.kind === "flow" ? `Start flowet "${m.name}"? Nye tilmeldte får mailen automatisk.` : `Send "${m.subject}" til ${m.audience} modtagere?`) && act(async () => say((await post(`${B()}/email/mailings/${id}/send`)).message)); },
  "mail-pause": (id) => act(() => post(`${B()}/email/mailings/${id}/pause`), "Stoppet"),
  "mail-copy": (id) => act(() => { const m = data.email.mailings.find((x) => x.id === +id); return post(`${B()}/email/mailings`, { ...m, kind: m.kind === "template" ? "newsletter" : m.kind, name: `${m.name} (kopi)`, campaign_id: null }); }, "Kopieret"),
  "sub-off": (id) => act(() => post(`${B()}/email/subscribers/${id}`, undefined, "DELETE"), "Afmeldt"), "sub-del": (id) => confirm("Slet modtageren helt? Så huskes afmeldingen heller ikke.") && act(() => post(`${B()}/email/subscribers/${id}?forget=true`, undefined, "DELETE")),
  // kampagner
  campaign: (id) => { s.open = +id ? { campaign: +id } : {}; if (s.section !== "campaigns") s.section = "campaigns"; return load(); },
  "campaign-start": (id) => act(async () => { await post(`${B()}/campaigns/${id}/start`); s.section = "campaigns"; s.open = { campaign: +id }; }, "Produktionen er i gang"),
  "campaign-approve": (id) => confirm("Godkend det kontrollerede indhold? Det planlægges i kampagnens periode. Annoncer og mails godkender du for sig.") && act(async () => { const r = await post(`${B()}/campaigns/${id}/approve`); say(`${r.scheduled} udgivelser er planlagt.${r.skipped.length ? ` Sprunget over: ${r.skipped.join("; ")}` : ""}`, r.scheduled ? "" : "bad"); }),
  explain: () => act(async () => { const r = await post(`${B()}/explain`); s.section = "director"; s.open = { task: r.job_id }; }, "Analysen er i gang"),
  "comp-del": (id) => confirm("Slet konkurrenten?") && act(() => post(`${B()}/competitors/${id}`, undefined, "DELETE")),
  slot: (id) => act(async () => { const r = await post(`${B()}/schedule/${id}/run`); say(r.text); }),
  archive: (id) => (+id ? confirm(`Arkivér ${s.biz.name}? Alt igangværende stoppes.`) : true) && act(() => post(`${B()}/rules`, { archived: !!+id }, "PUT")),
  "account-test": (id) => act(async () => { const r = await post(`${B()}/accounts/${id}/test`); if (r.status !== "ok") throw new Error(r.error || "Testen fejlede"); }, "Forbindelsen virker"),
  "account-del": (id) => confirm("Fjern kontoen fra virksomheden?") && act(() => post(`${B()}/accounts/${id}`, undefined, "DELETE"), "Fjernet"),
};

const num = (v) => (v === "" || v == null ? null : Number(v));
/** Formularer: name → (felter, FormData, id). */
const FORMS = {
  ask: (f) => ask(f.text.trim()),
  business: (f) => act(async () => {
    const body = { ...f }; for (const k of ["services", "products", "audiences", "aliases"]) body[k] = f[k].split("\n").map((x) => x.trim()).filter(Boolean);
    const isNew = !s.biz || s.open.newBusiness, r = await post(isNew ? `${M}/businesses` : B(), body, isNew ? "POST" : "PATCH");
    if (isNew) { s.bid = r.id; s.open = {}; s.section = "settings"; say(`${r.name} er oprettet på niveau 1. Vælg rammer, og forbind konti her.`); }
  }, "Gemt"),
  reply: (f, _, id) => act(() => post(`${B()}/inbox/${id}/reply`, { text: f.text }), "Svaret er sendt"),
  quick: (f, fd, day, form, how) => {
    const platforms = fd.getAll("platform"); if (!platforms.length) return toast("Vælg mindst én platform");
    const when = new Date(`${day}T${f.time}:00`);
    if (how === "ai") return ask(`Skriv et opslag til ${platforms.join(", ")} om: ${f.body.trim()}. Læg det i kalenderen ${day} kl. ${f.time}.`);
    return act(async () => { for (const p of platforms) await post(`${B()}/content`, { kind: "post", platform: p, title: "", body: f.body, hashtags: [], scheduled_at: when.toISOString() }); if (form.elements.body.value === f.body) form.reset(); }, "Lagt i kalenderen som kladde");
  },
  "app-setup": (f, _, app) => act(async () => { const w = SETUP[app]; await platform.setSecret(w.id, f.id.trim()); await platform.setSecret(w.secret, f.secret.trim()); s.open = {}; if (app === "meta") await login("meta"); else say("LinkedIn er klar. Vælg nu, hvad du vil forbinde."); }),
  "wp-login": (f) => login("wordpress", f.site.trim()),
  pick: (_, fd) => { const ids = [...fd.values()].filter(Boolean); return ids.length ? finishLogin(s.pick.id, ids) : toast("Vælg mindst én konto"); },
  repurpose: (f) => act(async () => { const r = await post(`${B()}/repurpose`, f); s.open = { task: r.job_id }; }, "Holdet er i gang"),
  content: (f, fd, id) => act(async () => {
    const body = { kind: f.kind, platform: f.platform, title: f.title, body: f.body, hashtags: f.hashtags.split(/[\s,]+/).filter(Boolean), media: fd.getAll("media").map((x) => ({ asset_id: +x })), campaign_id: s.open.campaign || null, scheduled_at: f.scheduled_at ? new Date(f.scheduled_at).toISOString() : null };
    const r = await post(`${B()}/content${id ? `/${id}` : ""}`, body, id ? "PUT" : "POST"); s.draftMedia = null; s.open = { ...(s.open.campaign ? { campaign: s.open.campaign } : {}), content: r.id };
  }, "Gemt"),
  image: (f) => making(async () => { await post(`${B()}/assets`, { title: f.title, prompt: f.prompt, aspect: f.aspect, kind: "image", ...(await makeOne(f)) }); }),
  issue: (f, _, id) => act(() => post(`${B()}/seo/issues/${id}`, { fix: f.fix }, "PATCH"), "Gemt"), keyword: (f) => act(() => post(`${B()}/seo/keywords`, f), "Tilføjet"),
  ad: (f, _, id) => act(async () => { await post(`${B()}/ads${id ? `/${id}` : ""}`, { platform: f.platform, objective: f.objective, name: f.name, audience: f.audience, landing_url: f.landing_url, external_id: f.external_id, daily_budget_dkk: num(f.daily_budget_dkk) || 0,
    setup: { places: f.places, keywords: f.keywords, asset_id: f.asset_id, pixel_id: f.pixel_id },
    variants: [0, 1, 2, 3].map((i) => ({ headline: f[`h${i}`], text: f[`t${i}`], cta: data.ads.ads.find((x) => x.id === +id)?.variants[i]?.cta || "" })).filter((v) => v.headline || v.text) }, id ? "PUT" : "POST"); s.open = {}; }, "Gemt som kladde"),
  leadsearch: (f) => ask(`Find ${num(f.n) || 20} relevante B2B-virksomheder: ${f.what}${f.where ? ` i ${f.where}` : ""}. Slå dem op i CVR, og gem dem som leads med kilde.`),
  cvr: (f) => act(async () => { s.cvr = await api(`${B()}/crm/cvr?q=${encodeURIComponent(f.q)}`); }),
  lead: (f) => act(() => post(`${B()}/crm/leads`, { ...f, value_dkk: num(f.value_dkk) }), "Gemt"),
  deal: (f, _, id) => act(() => post(`${B()}/crm/deals/${id}`, { ...f, value_dkk: num(f.value_dkk), follow_up_on: f.follow_up_on || null }, "PATCH"), "Gemt"),
  contact: (f, _, id) => act(() => post(`${B()}/crm/companies/${id}/contacts`, { ...f, source: "Indtastet af brugeren" }), "Tilføjet"),
  activity: (f, _, id) => act(() => post(`${B()}/crm/deals/${id}/activities`, { ...f, amount_dkk: num(f.amount_dkk) }), "Tilføjet"),
  mail: (f, fd, id) => act(async () => { await post(`${B()}/email/mailings${id ? `/${id}` : ""}`, { ...f, segment: fd.getAll("segment"), track_clicks: !!f.track_clicks, flow_delay_days: num(f.flow_delay_days) || 0 }, id ? "PUT" : "POST"); s.open = {}; }, "Gemt som kladde"),
  subs: (f) => act(async () => { const emails = parseRecipients(f.list); if (!emails.length) throw new Error("Jeg fandt ingen e-mailadresser i teksten");
    const r = await post(`${B()}/email/subscribers`, { emails, consent_source: f.consent_source, consent_at: f.consent_at || null, tags: f.tags.split(",").map((x) => x.trim()).filter(Boolean) }); say(`${r.added} tilføjet, ${r.updated} opdateret.${r.rejected.length ? ` Afvist: ${r.rejected.join("; ")}` : ""}`, r.rejected.length ? "bad" : ""); }),
  campaign: (f, fd) => act(async () => { const c = await post(`${B()}/campaigns`, { ...f, budget_dkk: num(f.budget_dkk) || 0, start_on: f.start_on || null, end_on: f.end_on || null, channels: fd.getAll("channels"), kpis: f.kpi && num(f.target) ? [{ key: f.kpi, target: num(f.target) }] : [] });
    await post(`${B()}/campaigns/${c.id}/start`); s.open = { campaign: c.id }; }, "Kampagnen er i gang"),
  schedule: (f) => act(async () => { const { on, ...slots } = f; const r = await post(`${B()}/schedule`, { on: !!on, slots }, "PUT"); say(r.on ? `Dagsplanen kører med ${r.automations} punkter.` : "Dagsplanen er slået fra."); }),
  note: (f) => act(() => post(`${B()}/notes`, f), "Gemt"),
  rules: (f, fd) => (Number(f.level) <= s.biz.level || confirm(`Skift til niveau ${f.level}? Frigivne kanaler kan så udgive uden at spørge dig hver gang.`)) && act(() => post(`${B()}/rules`, { level: Number(f.level), policy: { auto: fd.getAll("auto"), daily_posts: num(f.daily_posts) ?? 3, allow_web: !!f.allow_web }, monthly_budget_dkk: num(f.monthly_budget_dkk) || 0,
    ad_daily_limit_dkk: num(f.ad_daily_limit_dkk) || 0, ad_monthly_limit_dkk: num(f.ad_monthly_limit_dkk) || 0, google_property_id: num(f.google_property_id) }, "PUT"), "Rammerne er gemt"),
  account: (f, _, id, form) => act(async () => { const fields = {}, extra = {}; form.querySelectorAll("[data-f]").forEach((i) => (fields[i.name] = i.value)); form.querySelectorAll("[data-x]").forEach((i) => (extra[i.name] = i.value));
    const r = await post(`${B()}/accounts/${id}`, { fields, token: f.token, extra }, "PUT"); say(r.status === "ok" ? "Kontoen er forbundet." : `Kontoen er gemt, men testen fejlede: ${r.error}`, r.status === "ok" ? "" : "bad"); }),
};

function section(id) { s.section = id; s.open = {}; s.menu = false; s.askOpen = false; s.cvr = null; s.flash = null; load().then(() => { if (alive()) scrollTo(0, 0); }); }

function wire(el) {
  el.addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.dataset.sec) return section(b.dataset.sec);
    if (b.dataset.example) return ask(b.dataset.example);
    if (b.dataset.choice) { s.bid = +b.dataset.choice; s.biz = s.home.businesses.find((x) => x.id === s.bid); s.flash = null; return ask(b.dataset.text); }
    const f = DO[b.dataset.do]; if (!f) return;
    if (b.dataset.goto) s.section = b.dataset.goto;
    e.preventDefault(); return f(b.dataset.id, b);
  });
  el.addEventListener("submit", (e) => {
    e.preventDefault();
    const form = e.target, fd = new FormData(form), f = Object.fromEntries(fd.entries());
    delete form.dataset.dirty; document.activeElement?.blur?.(); sending = form;        // går det galt, bliver det skrevne stående
    FORMS[form.dataset.form]?.(f, fd, form.dataset.id || "", form, e.submitter?.value)?.finally?.(() => { sending = null; });
  });
  el.addEventListener("input", (e) => { const f = e.target.closest("form"); if (f && f.dataset.form !== "ask") f.dataset.dirty = "1"; if (f?.dataset.form === "content") showPreview(); if (e.target.id === "mkAsk") showJumps(e.target.value); });
  el.addEventListener("keydown", (e) => { if (e.key === "Escape" && (s.menu || s.askOpen)) { s.menu = s.askOpen = false; paint(); } if (e.target.id === "mkAsk" && e.key === "Enter" && !e.shiftKey) { e.preventDefault(); e.target.form.requestSubmit(); } });
  el.addEventListener("change", async (e) => {
    const t = e.target;
    if (t.dataset.pick !== undefined) { s.bid = +t.value; state.settings.mkBusiness = s.bid; save("settings"); t.blur(); s.cvr = null; return section(s.section); }
    if (t.dataset.section !== undefined) { t.blur(); return section(t.value); }
    if (t.dataset.days !== undefined) { s.days = +t.value; t.blur(); return load(); }
    if (t.dataset.series !== undefined) { s.series = t.value; t.blur(); return load(); }
    if (t.dataset.upload !== undefined && t.files[0]) {
      const file = t.files[0], src = await new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(r.result); r.readAsDataURL(file); });
      return act(async () => post(`${B()}/assets`, { title: file.name.replace(/\.\w+$/, ""), kind: "image", data: await shrink(src) }), "Uploadet");
    }
  });
  const tip = (e) => {
    const h = e.target.closest?.(".hit"), c = e.target.closest?.("[data-chart]"); if (!c) return;
    const box = c.querySelector(".mk-tip"), cross = c.querySelector(".cross");
    if (!h || e.type === "pointerleave") { box.hidden = true; cross.classList.remove("on"); return; }
    const svg = c.querySelector("svg"), k = svg.clientWidth / svg.viewBox.baseVal.width, x = +h.dataset.x;
    cross.setAttribute("x1", x); cross.setAttribute("x2", x); cross.classList.add("on");
    box.textContent = h.dataset.tip; box.hidden = false; box.style.left = `${Math.max(50, Math.min(svg.clientWidth - 50, x * k))}px`;
  };
  el.addEventListener("pointermove", tip); el.addEventListener("pointerdown", tip); el.addEventListener("pointerleave", tip, true);
}

// ---------------- Fra JARVIS-chatten ----------------
/** Er det en opgave til bureauet? "maybe"-sætninger sendes kun videre, når der findes en virksomhed i SUCCESS MARKETING. */
export async function takes(kind) {
  if (!kind || !isConnected()) return false;
  if (kind === "sure") return true;
  try { const h = await api(M, { timeoutMs: 8000 }); remember(h); return h.businesses.some((b) => !b.archived); } catch { return false; }
}
/** Send beskeden til Marketing Director. business: den virksomhed, samtalen senest handlede om. */
export const askFromChat = (text, business) => post(`${M}/ask`, { text: text.replace(/^\s*jarvis\s*[,:]?\s*/i, ""), business_id: business || null });
