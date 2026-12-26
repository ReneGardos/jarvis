// "Din dag" på skærmen: reaktoren øverst på forsiden og siden #dag. Al logik ligger i day.js.
import { save, state, toast } from "./core.js";
import { api, approvals, isConnected } from "./account.js";
import { buildDay, daySpeech, hideTill, homeBodyHtml, moveTask, pageBodyHtml, planPrompt, rate, ringHtml, toneOf } from "./day.js";
import { haptic } from "./native.js";
import { mountOrb } from "./orb.js";
import * as Pulse from "./pulse.js";
import { freshStyles } from "./update.js";
import { snack } from "./widget-ui.js";

const S = { events: null, mails: null, approvals: null, at: 0, busy: null };
const mem = () => (state.settings.dag ||= {});
export const today = () => buildDay(state, new Date(), { events: S.events || [], mails: S.mails || [], approvals: S.approvals || [] });

/** Kalender, mail og agenternes spørgsmål. Hentes højst hvert 3. minut; en kilde, der fejler, siges som "ikke med". */
export function loadDay(force = false) {
  if (!isConnected()) { S.events = S.mails = S.approvals = null; return Promise.resolve(false); }
  if (S.busy) return S.busy;
  if (!force && Date.now() - S.at < 180e3) return Promise.resolve(false);
  const ask = (k, p) => p.then((v) => { S[k] = v; }, () => { S[k] = null; });
  return (S.busy = Promise.all([
    ask("events", api("/api/hub/agenda?days=4", { timeoutMs: 15000 }).then((r) => { if (!(r?.calendars || []).some((c) => !c.error) && !(r?.events || []).length) throw 0; return r.events || []; })),
    ask("mails", api("/api/hub/inbox", { timeoutMs: 15000 }).then((r) => { if (!(r?.accounts || []).some((a) => !a.error)) throw 0; return r.messages || []; })),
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
    if (k === "act") return x.act.ask ? ask(x.act.ask) : go(x.act.go);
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
  draw();
  return { draw, busy };
}

/** Forsiden. root er bygget af dashboard.js; tegnes straks af det lokale og igen, når serveren har svaret. */
export function mountDayHome(root, { go }) {
  if (!root) return;
  freshStyles(root);
  const v = view(root, { go, body: homeBodyHtml });
  loadDay().then((ny) => { if (ny && root.isConnected && !v.busy()) v.draw(); });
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
