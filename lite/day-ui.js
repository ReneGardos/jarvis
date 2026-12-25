// "Din dag" på skærmen: kortet øverst på forsiden og siden #dag. Al logik ligger i day.js.
import { save, state, toast } from "./core.js";
import { api, approvals, isConnected } from "./account.js";
import { buildDay, dayCardHtml, dayPageHtml, daySpeech, hideTill, moveTask, planPrompt, rate } from "./day.js";
import { icon } from "./dash-pro.js";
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

/** Én lytter pr. boks, så knapperne virker efter hver omtegning. draw tegner boksen igen. */
function wire(el, { go, draw }) {
  el.onclick = (e) => {
    const sum = e.target.closest("summary");
    if (sum) { const row = sum.closest(".dy-row"); e.preventDefault(); const d = sum.parentElement, open = !d.open; d.open = open; row.querySelector(".dy-more").hidden = !open; return; }
    const b = e.target.closest("[data-do]"); if (!b) return;
    const k = b.dataset.do, all = today(), key = b.closest("[data-dk]")?.dataset.dk, x = [...all.nu, ...all.frem].find((i) => i.key === key);
    const ask = (t) => document.dispatchEvent(new CustomEvent("jarvis-ask", { detail: t }));
    if (k === "all") return go("dag");
    if (k === "say") return speak();
    if (k === "plan") return ask(planPrompt(all));
    if (k === "connect") return go("forbindelser");
    if (k === "unhide" || k === "reset") { delete mem()[k === "reset" ? "vaegt" : "skjul"]; save("settings"); return draw(); }
    if (!x) return draw();
    if (k === "act") return x.act.ask ? ask(x.act.ask) : go(x.act.go);
    if (k === "done" || k === "move") {
      const t = (state.tasks || []).find((i) => i.id === x.task); if (!t) return draw();
      const old = { ...t }, undo = () => { for (const f of Object.keys(t)) if (!(f in old)) delete t[f]; Object.assign(t, old, { updatedAt: Date.now() }); save("tasks"); if (el.isConnected) draw(); };
      if (k === "done") { t.done = true; t.doneAt = t.updatedAt = Date.now(); } else moveTask(t);
      save("tasks"); draw(); return snack(k === "done" ? "Markeret som færdig" : "Flyttet til i morgen", [["Fortryd", undo]]);
    }
    const before = JSON.stringify(mem()), undo = () => { state.settings.dag = JSON.parse(before); save("settings"); if (el.isConnected) draw(); };
    if (k === "hide") hideTill(mem(), x.key); else rate(mem(), x.kind, k === "up" ? 1 : -1);
    save("settings"); draw();
    snack(k === "hide" ? "Skjult til i morgen" : k === "up" ? "Tak – den slags kommer højere op" : "Den slags kommer længere ned", [["Fortryd", undo]]);
  };
}

/** Kortet på forsiden. slot = tom boks. Tegnes straks af det lokale og igen, når serveren har svaret. */
export function mountDayCard(slot, { go }) {
  if (!slot) return;
  const draw = () => { const h = dayCardHtml(today(), icon); slot.innerHTML = h; slot.hidden = !h; };
  wire(slot, { go, draw }); draw();
  loadDay().then((ny) => { if (ny && slot.isConnected && !slot.querySelector("details[open]")) draw(); });
}

export function renderDay(view, { go }) {
  const box = document.createElement("div"); view.replaceChildren(box);
  let loading = isConnected() && !S.at;
  const draw = () => {
    const on = isConnected(), date = new Date().toLocaleDateString("da-DK", { weekday: "long", day: "numeric", month: "long" });
    box.innerHTML = dayPageHtml(today(), icon, { loading, date: date[0].toUpperCase() + date.slice(1),
      sources: [{ navn: "opgaver, vagter, fakturaer, tilbud, regninger, leads og mål", ok: true }, { navn: "kalender", ok: on && !!S.events }, { navn: "mail", ok: on && !!S.mails }, { navn: "agenter", ok: on && !!S.approvals }] });
  };
  wire(box, { go, draw }); draw();
  loadDay().then(() => { loading = false; if (box.isConnected && !box.querySelector("details[open]")) draw(); });
}
