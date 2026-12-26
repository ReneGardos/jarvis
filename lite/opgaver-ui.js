// Siden Opgaver: skriv, vælg frist og vigtighed med ét tryk, og se dem delt op efter, hvornår de skal være færdige.
import { esc, save, state, uid } from "./core.js";
import { ic } from "./icons.js";

export const VIGTIG = { 1: "Vigtig", 2: "Normal", 3: "Kan vente" };

/** Opgaverne delt op: over tid, i dag, i morgen, senere, uden frist. Tomme grupper udelades. Ren funktion. */
export function grupper(tasks, now = new Date()) {
  const dag = (n) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + n), g = { "Over tid": [], "I dag": [], "I morgen": [], Senere: [], "Uden frist": [] };
  for (const t of tasks.filter((x) => !x.done)) {
    const d = t.due ? new Date(t.due) : null;
    g[!d ? "Uden frist" : d < now ? "Over tid" : d < dag(1) ? "I dag" : d < dag(2) ? "I morgen" : "Senere"].push(t);
  }
  for (const l of Object.values(g)) l.sort((a, b) => (a.due || "9").localeCompare(b.due || "9") || a.priority - b.priority);
  return Object.entries(g).filter(([, l]) => l.length);
}

/** Frist fra en genvej: i dag kl. 17 (er klokken over 16: om en time, dog højst 23.59), i morgen kl. 9, mandag kl. 9. Ren funktion. */
export function genvejsfrist(k, now = new Date()) {
  const d = new Date(now);
  if (k === "idag") { if (d.getHours() < 16) d.setHours(17, 0, 0, 0); else { const slut = new Date(d); slut.setHours(23, 59, 0, 0); d.setTime(Math.min(d.getTime() + 3600e3, slut.getTime())); } }
  else if (k === "imorgen") { d.setDate(d.getDate() + 1); d.setHours(9, 0, 0, 0); }
  else if (k === "uge") { d.setDate(d.getDate() + ((8 - d.getDay()) % 7 || 7)); d.setHours(9, 0, 0, 0); }
  else return "";
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;   // det, et datetime-local-felt forstår
}

const naar = (iso, now = new Date()) => { const d = new Date(iso), kl = d.toLocaleTimeString("da-DK", { hour: "2-digit", minute: "2-digit" }); return d.toDateString() === now.toDateString() ? kl : `${d.toLocaleDateString("da-DK", { weekday: "short", day: "numeric", month: "short" })} ${kl}`; };

/** deps: { mailsI(tekst) → adresser, skrivMail(opgave), kalender(opgave) } */
export function renderOpgaver(mount, deps) {
  let ny = { titel: "", frist: "", vigtig: 2, genvej: "", valgt: false }, visUdfoert = false;
  const linje = (t) => {
    const sen = !t.done && t.due && new Date(t.due) < new Date(), m = !t.done && deps.mailsI(t.title);
    return `<li class="op-l${t.done ? " faerdig" : ""}" data-id="${esc(t.id)}"><label class="op-c"><input type="checkbox" ${t.done ? "checked" : ""} aria-label="Færdig: ${esc(t.title)}"/></label>
      <div class="op-t"><b>${esc(t.title)}</b>${t.due || t.priority !== 2 ? `<small>${t.due ? `<span class="${sen ? "bad-t" : ""}">${naar(t.due)}</span>` : ""}${t.priority !== 2 ? `<span class="pill ${t.priority === 1 ? "warn" : ""}">${VIGTIG[t.priority] || ""}</span>` : ""}</small>` : ""}</div>
      ${m?.length ? `<button type="button" class="iconbtn" data-mailto aria-label="Skriv mail til ${esc(m.join(", "))}">${ic("mail", 19)}</button>` : ""}
      ${t.due && !t.done ? `<button type="button" class="iconbtn" data-ics aria-label="Læg i telefonens kalender">${ic("calendar", 19)}</button>` : ""}
      <button type="button" class="iconbtn" data-del aria-label="Slet">${ic("trash", 19)}</button></li>`;
  };
  const draw = () => {
    const g = grupper(state.tasks), udfoert = state.tasks.filter((t) => t.done).sort((a, b) => (b.doneAt || 0) - (a.doneAt || 0)).slice(0, 20), n = g.reduce((s, [, l]) => s + l.length, 0);
    mount.innerHTML = `<header class="side-top"><h2>Opgaver</h2><p class="muted">${n ? `${n} ${n === 1 ? "åben" : "åbne"}` : "Ingen åbne opgaver"}</p></header>
      <form class="card op-ny" id="opNy"><div class="op-f"><input id="tTitle" placeholder="Hvad skal gøres?" aria-label="Ny opgave" autocomplete="off" value="${esc(ny.titel)}"/><button class="btn" id="tAdd" type="submit">Tilføj</button></div>
        <div class="op-valg" role="group" aria-label="Frist">${[["idag", "I dag"], ["imorgen", "I morgen"], ["uge", "Mandag"]].map(([k, l]) => `<button type="button" class="chip" data-frist="${k}" aria-pressed="${ny.genvej === k}">${l}</button>`).join("")}
          <button type="button" class="chip" data-frist="valgt" aria-pressed="${ny.genvej === "valgt"}">${ic("calendar", 16)} Vælg tid</button>
          <span class="op-skil" aria-hidden="true"></span><button type="button" class="chip" data-vigtig aria-pressed="${ny.vigtig === 1}">Vigtig</button><button type="button" class="chip" data-vent aria-pressed="${ny.vigtig === 3}">Kan vente</button></div>
        <label class="op-tid" ${ny.genvej ? "" : "hidden"}>Frist og påmindelse<input type="datetime-local" id="tDue" value="${esc(ny.frist)}"/></label></form>
      ${g.map(([navn, l]) => `<section class="op-g"><h3 class="${navn === "Over tid" ? "bad-t" : ""}">${navn} <span>${l.length}</span></h3><ul class="card op-liste">${l.map(linje).join("")}</ul></section>`).join("")
        || `<div class="side-tom">${ic("check", 30)}<b>Alt er klaret</b><p>Skriv en opgave herover, eller sig “husk at …” til Jarvis.</p></div>`}
      ${udfoert.length ? `<details class="op-g" id="opUdf" ${visUdfoert ? "open" : ""}><summary>Udført <span>${udfoert.length}</span></summary><ul class="card op-liste">${udfoert.map(linje).join("")}</ul></details>` : ""}
      <p class="muted side-note">Påmindelser vises, mens appen er åben. Skal telefonen minde dig om det, også når appen er lukket, så læg opgaven i kalenderen med kalenderknappen.</p>`;
    const $ = (s) => mount.querySelector(s), husk = () => { ny.titel = $("#tTitle").value; ny.frist = $("#tDue").value; };
    $("#opUdf")?.addEventListener("toggle", (e) => { visUdfoert = e.target.open; });
    $("#opNy").onclick = (e) => {
      const f = e.target.closest("[data-frist]"), v = e.target.closest("[data-vigtig]"), w = e.target.closest("[data-vent]"); if (!f && !v && !w) return;
      husk();
      if (f) { const k = f.dataset.frist; if (ny.genvej === k) { ny.genvej = ""; ny.frist = ""; } else { ny.genvej = k; ny.frist = genvejsfrist(k) || ny.frist; } }
      if (v) ny.vigtig = ny.vigtig === 1 ? 2 : 1;
      if (w) ny.vigtig = ny.vigtig === 3 ? 2 : 3;
      draw(); if (f && ny.genvej === "valgt") mount.querySelector("#tDue").focus();
    };
    $("#opNy").onsubmit = (e) => {
      e.preventDefault(); husk(); const title = ny.titel.trim(); if (!title) return $("#tTitle").focus();
      state.tasks.unshift({ id: uid(), title, priority: ny.vigtig, due: ny.frist ? new Date(ny.frist).toISOString() : null, done: false, createdAt: Date.now() });
      save("tasks"); ny = { titel: "", frist: "", vigtig: 2, genvej: "" }; draw();
      if (globalThis.Notification?.permission === "default") Notification.requestPermission();
    };
  };
  mount.onclick = (e) => {
    const id = e.target.closest("[data-id]")?.dataset.id, t = state.tasks.find((x) => x.id === id); if (!t) return;
    if (e.target.matches("input[type=checkbox]")) { t.done = e.target.checked; t.doneAt = Date.now(); save("tasks"); draw(); }
    else if (e.target.closest("[data-del]")) { state.tasks = state.tasks.filter((x) => x.id !== id); save("tasks"); draw(); }
    else if (e.target.closest("[data-ics]")) deps.kalender(t);
    else if (e.target.closest("[data-mailto]")) deps.skrivMail(t);
  };
  draw();
}
