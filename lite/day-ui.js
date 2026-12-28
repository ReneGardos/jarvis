// "Din dag" på skærmen: reaktoren øverst på forsiden og siden #dag. Al logik ligger i day.js.
import { save, state, stripActions, toast } from "./core.js";
import { api, approvals, isConnected } from "./account.js";
import { brief, dayItems, loadBrief, wantMail } from "./mail-brief.js";
import { buildDay, daySpeech, gauges, gaugesHtml, hideTill, homeBodyHtml, talkHtml, moveTask, pageBodyHtml, planPrompt, rate, ringHtml, toneOf } from "./day.js";
import { haptic } from "./native.js";
import { mountOrb } from "./orb.js";
import * as Pulse from "./pulse.js";
import { freshStyles } from "./update.js";
import { snack } from "./widget-ui.js";

const S = { events: null, mails: null, mailItems: null, approvals: null, raad: null, at: 0, busy: null };
/** Stemmen og chatten, sat af app.js: tap() starter eller fortsætter samtalen, live() er dens tilstand, send(tekst, { onToken }) spørger Jarvis. */
export const Talk = { tap: null, live: null, stop: null, send: null };
let typed = null;   // det seneste skrevne spørgsmål og svaret på det – overlever, at forsiden tegnes om

/** Målerne ved kernen og samtalen under den. Tegnes på den forside, der står på skærmen lige nu. */
function paintCockpit() {
  const root = document.querySelector("#rxHome"); if (!root) return;
  const g = gaugesHtml(gauges(state, new Date(), { mails: S.mails, approvals: S.approvals, online: isConnected(), working: Pulse.pulse.agents?.length || 0 }));
  const l = root.querySelector("[data-ck=l]"), r = root.querySelector("[data-ck=r]");
  if (l && l.innerHTML !== g.left) l.innerHTML = g.left; if (r && r.innerHTML !== g.right) r.innerHTML = g.right;
  const t = talkHtml(Talk.live?.() || {}, typed), say = root.querySelector("[data-ck=say]"), box = root.querySelector("#rxTalk");
  if (say && say.textContent !== t.label) say.textContent = t.label;
  if (box && box.innerHTML !== t.html) { box.innerHTML = t.html; const ja = box.querySelector(".ja"); if (ja) ja.scrollTop = ja.scrollHeight; }
  root.dataset.say = Talk.live?.().on ? Talk.live().phase : typed?.busy ? "thinking" : "off";
}
if (typeof document !== "undefined") document.addEventListener("voice-live", paintCockpit);

/** Et skrevet spørgsmål besvares lige på forsiden. Samtalen gemmes i chatten som altid, så man kan fortsætte dér. */
export async function askHere(text, { go } = {}) {
  if (!Talk.send) { dispatchEvent(new CustomEvent("jarvis:ask", { detail: text })); return; }
  const mine = (typed = { du: text, jarvis: "", busy: true, pending: false }); paintCockpit();
  const show = (t) => { if (typed !== mine) return; const s = stripActions(t || "").trim(); mine.jarvis = s.length > 900 ? s.slice(0, 900).trimEnd() + " …" : s; paintCockpit(); };
  let svar = "";
  try { svar = await Talk.send(text, { onToken: show }); } catch (e) { svar = `Det lykkedes ikke: ${e?.message || e}`; }
  if (typed !== mine) return;
  mine.busy = false; show(svar); mine.pending = stripActions(svar || "").trim().length < String(svar || "").trim().length - 20; if (!mine.jarvis) mine.jarvis = "Jeg fik ikke noget svar. Prøv igen, eller åbn chatten."; paintCockpit();
}
const mem = () => (state.settings.dag ||= {});
export const today = () => buildDay(state, new Date(), { events: S.events || [], mails: S.mails || [], approvals: S.approvals || [], ejendom: ejd(), raad: S.raad || [], ...(S.mailItems ? { mailItems: S.mailItems } : {}) });
/** Ejendommene regnes først, når der er nogen, og højst hvert minut (eller når de er ændret). */
const EJD = { navn: "", at: 0, L: [], mod: null };
function ejd() {
  const n = (state.estates || []).length + (state.byggesager || []).length + (state.boligcases || []).length; if (!n) return [];
  if (!EJD.mod) { EJD.mod = "henter"; Promise.all([import("./ejd-plan.js"), import("./ejd.js"), import("./ejd-ui.js")]).then(([P, J, U]) => { EJD.mod = { P, J, U }; document.dispatchEvent(new CustomEvent("jarvis-dag-ny")); }).catch((e) => console.warn("ejendomme i dagen:", e)); return []; }
  if (EJD.mod === "henter") return []; const stand = [state.estates, state.byggesager, state.boligcases].map((L) => `${(L || []).length}:${Math.max(0, ...(L || []).map((x) => x.updatedAt || x.updated || 0))}`).join("|") + (state.tasks || []).length;
  if (stand !== EJD.navn || Date.now() - EJD.at > 6e4) { try { EJD.L = EJD.mod.P.tilDagen(EJD.mod.J.samlede(state), EJD.mod.U.ctxFor, state.tasks || []); } catch (e) { console.warn("ejendomme i dagen:", e); EJD.L = []; } EJD.navn = stand; EJD.at = Date.now(); }
  return EJD.L;
}

/** Kalender, mail og agenternes spørgsmål. Hentes højst hvert 3. minut; en kilde, der fejler, siges som "ikke med". */
export function loadDay(force = false) {
  if (!isConnected()) { S.events = S.mails = S.mailItems = S.approvals = S.raad = null; return Promise.resolve(false); }
  if (S.busy) return S.busy;
  if (!force && Date.now() - S.at < 180e3) return Promise.resolve(false);
  const ask = (k, p) => p.then((v) => { S[k] = v; }, () => { S[k] = null; });
  return (S.busy = Promise.all([
    ask("events", api("/api/hub/agenda?days=4", { timeoutMs: 15000 }).then((r) => { if (!(r?.calendars || []).some((c) => !c.error) && !(r?.events || []).length) throw 0; return r.events || []; })),
    // Samme gennemgang som dashboardets mail-kort (mail-brief.js) – så tallene altid er ens
    loadBrief({ force }).then((b) => { if (!b || !(b.accounts || []).some((a) => !a.error)) throw 0; S.mails = b.items || []; S.mailItems = dayItems(b); S.unread = b.unread; }, () => { throw 0; })
      .catch(() => { S.mails = S.mailItems = null; }),
    ask("raad", api("/api/personal/overview", { timeoutMs: 15000 }).then((r) => r?.recommendations || [])),
    ask("approvals", approvals.list().then((r) => (Array.isArray(r) ? r : r?.approvals || r?.items || []).filter((x) => !x.status || x.status === "pending"))),
  ]).then(() => { S.at = Date.now(); return true; }).finally(() => { S.busy = null; }));
}

async function speak() {
  const { sayAloud } = await import("./voice.js");
  const r = await sayAloud(daySpeech(today(), String(state.settings.profile?.navn || "").split(" ")[0]));
  if (r?.why === "en samtale er i gang") toast("Du er midt i en samtale med Jarvis.");
}

/**
 * Én visning (forsiden eller siden): ring + tekst. root har [data-rx=ring] og [data-rx=body]. Én lytter, så knapperne
 * virker efter hver omtegning. body(day, cur, dir) giver HTML'en.
 */
function view(root, { go, body }) {
  let cur = null;
  const ring = root.querySelector("[data-rx=ring]"), text = root.querySelector("[data-rx=body]");
  const draw = (dir = "") => {
    const day = today(), all = [...day.nu, ...day.frem];
    if (!all.some((x) => x.key === cur)) cur = day.nu[0]?.key || null;
    root.dataset.tone = toneOf(all.find((x) => x.key === cur));
    root.querySelector(".rx-orb")?.dispatchEvent(new Event("orb-tint"));
    if (ring) ring.innerHTML = ringHtml(day, cur);
    text.innerHTML = body(day, cur, dir);
  };
  const step = (n) => { const xs = today().nu, i = xs.findIndex((x) => x.key === cur); if (xs.length < 2) return; cur = xs[(i + n + xs.length) % xs.length].key; haptic("light"); draw(n > 0 ? "from-r" : "from-l"); };
  root.addEventListener("click", (e) => {
    const p = e.target.closest("[data-pick]");
    if (p) { cur = p.dataset.pick; haptic("light"); draw("from-r"); const f = text.querySelector(".rx-focus"), t = f.getBoundingClientRect().top; if (t < 70) f.scrollIntoView({ block: "center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }); return; }
    const b = e.target.closest("[data-do]"); if (!b) return;
    const k = b.dataset.do, day = today(), all = [...day.nu, ...day.frem], x = all.find((i) => i.key === (b.closest("[data-dk]")?.dataset.dk));
    const ask = (t) => document.dispatchEvent(new CustomEvent("jarvis-ask", { detail: t }));
    if (k === "all") return go("dag");
    if (k === "say") return speak();
    if (k === "plan") return ask(planPrompt(day));
    if (k === "connect") return go("forbindelser");
    if (k === "unhide" || k === "reset") { delete mem()[k === "reset" ? "vaegt" : "skjul"]; save("settings"); return draw(); }
    if (!x) return draw();
    if (k === "more") { const m = text.querySelector(".rx-more"); m.hidden = !m.hidden; return b.setAttribute("aria-expanded", String(!m.hidden)); }
    if (k === "tasks") return go("tasks");
    if (k === "act" && x.act.ejd && EJD.mod?.U) { const q = x.act.ejd, p = EJD.mod.J.samlede(state).find((i) => i.key === q.key); if (p) return void EJD.mod.U.gaaTil({ side: q.side, id: q.maal, fane: q.fane }, p); }
    if (k === "act") { if (x.act.mail) wantMail(x.act.mail, { act: x.act.do, draft: brief()?.items?.find((i) => i.uid === x.act.mail)?.draft || "" }); return x.act.ask ? ask(x.act.ask) : go(x.act.go); }
    if (k === "alt") return x.alt.ask ? ask(x.alt.ask) : go(x.alt.go);
    if (k === "approve" || k === "deny") {   // svar agenten her: tingen forsvinder straks, og kommer tilbage, hvis serveren ikke fik svaret
      const id = k === "approve" ? x.act.approve : x.deny, før = S.approvals;
      S.approvals = (S.approvals || []).filter((a) => a.id !== id); haptic(); cur = null; draw("from-r"); paintCockpit();
      return (k === "approve" ? approvals.approve(id) : approvals.reject(id)).then(
        (r) => toast(k === "deny" ? "Afvist" : r?.ok === false ? `Godkendt, men det fejlede: ${r.error || ""}` : "Godkendt og udført"),
        (e) => { S.approvals = før; if (root.isConnected) { draw("from-l"); paintCockpit(); } toast(`Svaret nåede ikke frem: ${e?.message || "prøv igen"}`); });
    }
    if (k === "assign") {   // Jarvis' forslag: sæt den ledige medarbejder på vagten. Ændrer kun vagtplanen, og kan fortrydes.
      const j = (state.business?.jobs || []).find((i) => i.id === x.act.assign.job); if (!j || j.medarbejder) return draw();
      j.medarbejder = x.act.assign.emp; save("business"); haptic(); draw("from-r");
      return snack(`${x.act.assign.navn} er sat på vagten`, [["Fortryd", () => { delete j.medarbejder; save("business"); if (root.isConnected) draw("from-l"); }]]);
    }
    const nx = day.nu[(day.nu.findIndex((i) => i.key === x.key) + 1) % (day.nu.length || 1)]?.key, was = cur;
    const back = () => { cur = was; if (root.isConnected) draw("from-l"); };
    if (k === "done" || k === "move") {
      const t = (state.tasks || []).find((i) => i.id === x.task); if (!t) return draw();
      const old = { ...t }, undo = () => { for (const f of Object.keys(t)) if (!(f in old)) delete t[f]; Object.assign(t, old, { updatedAt: Date.now() }); save("tasks"); back(); };
      if (k === "done") { t.done = true; t.doneAt = t.updatedAt = Date.now(); } else moveTask(t);
      save("tasks"); haptic(); cur = nx; draw("from-r"); return snack(k === "done" ? "Klaret" : "Flyttet til i morgen", [["Fortryd", undo]]);
    }
    const before = JSON.stringify(mem()), undo = () => { state.settings.dag = JSON.parse(before); save("settings"); back(); };
    if (k === "hide") { hideTill(mem(), x.key); cur = nx; } else rate(mem(), x.kind, k === "up" ? 1 : -1);
    save("settings"); draw(k === "hide" ? "from-r" : "");
    snack(k === "hide" ? "Skjult til i morgen" : k === "up" ? "Tak. Den slags kommer højere op" : "Den slags kommer længere ned", [["Fortryd", undo]]);
  });
  // Stryg til siden på den store ting for at se den næste eller forrige
  let x0 = null, y0 = 0;
  text.addEventListener("touchstart", (e) => { x0 = e.target.closest(".rx-focus") ? e.touches[0].clientX : null; y0 = e.touches[0].clientY; }, { passive: true });
  text.addEventListener("touchend", (e) => { if (x0 == null) return; const dx = e.changedTouches[0].clientX - x0, dy = e.changedTouches[0].clientY - y0; x0 = null; if (Math.abs(dx) > 48 && Math.abs(dx) > 1.6 * Math.abs(dy)) step(dx < 0 ? 1 : -1); }, { passive: true });
  const busy = () => text.querySelector(".rx-more:not([hidden])");
  draw(); document.addEventListener("jarvis-dag-ny", () => { if (root.isConnected) draw(); }, { once: true });
  return { draw, busy };
}

/** Forsiden. root er bygget af dashboard.js; tegnes straks af det lokale og igen, når serveren har svaret. */
export function mountDayHome(root, { go }) {
  if (!root) return;
  freshStyles(root);
  const v = view(root, { go, body: homeBodyHtml });
  root.addEventListener("click", (e) => {
    const g = e.target.closest(".ck-g"); if (g) return go(g.dataset.go);
    if (e.target.closest("[data-ck=say]")) return Talk.tap ? Talk.tap() : go("voice");
    const t = e.target.closest("[data-talk]")?.dataset.talk; if (!t) return;
    if (t === "stop") Talk.stop?.(); else if (t === "clear") typed = null; else return go("chat");
    paintCockpit();
  });
  paintCockpit();
  loadDay().then((ny) => { if (!root.isConnected) return; paintCockpit(); if (ny && !v.busy()) v.draw(); });
}

export function renderDay(mount, { go }) {
  const date = new Date().toLocaleDateString("da-DK", { weekday: "long", day: "numeric", month: "long" });
  const root = document.createElement("div"); root.className = "rx rx-page";
  root.innerHTML = `<div class="rx-top"><h1>Din dag</h1><span>${date[0].toUpperCase() + date.slice(1)}</span></div><div class="rx-stage"><div data-rx="ring"></div><div class="rx-orb"></div></div><div data-rx="body"></div>`;
  mount.replaceChildren(root); freshStyles(root);
  let loading = isConnected() && !S.at;
  const src = () => { const on = isConnected(); return [{ navn: "opgaver, vagter, fakturaer, tilbud, regninger, leads og mål", ok: true }, { navn: "kalender", ok: on && !!S.events }, { navn: "mail", ok: on && !!S.mails }, { navn: "agenter", ok: on && !!S.approvals }]; };
  const v = view(root, { go, body: (day, cur, dir) => pageBodyHtml(day, cur, { sources: src(), loading, dir }) });
  const orb = mountOrb(root.querySelector(".rx-orb"), { mode: Pulse.pulse.state, onPulse: Pulse.onPulse, getPulse: () => Pulse.pulse, onHold: () => go("voice") });
  const gone = setInterval(() => { if (!root.isConnected) { clearInterval(gone); orb?.destroy?.(); } }, 1000);
  loadDay().then(() => { loading = false; if (root.isConnected && !v.busy()) v.draw(); });
}
