// Bots: agenterne som en liste af navngivne medarbejdere. Vælg en bot → dens samtale, rutiner, regler og computer.
// Listen viser, hvad hver bot laver lige nu (ansigtet bevæger sig efter tilstanden), og det seneste, den har lavet.
import { esc, save, state, toast } from "./core.js";
import { api, automations, customAgents, devices, isConnected } from "./account.js";
import * as B from "./bots.js";
import { load as loadThreads } from "./agent-chat.js";
import { mountAgentChat, newChat, openHistory } from "./agent-chat-ui.js";
import { buildAutomation } from "./agent-auto.js";
import { describeCron, FREQS } from "./cron.js";
import { ic } from "./icons.js";

let host = null, opts = {}, data = null, live = null, sel = "", timer = null, phone = "list", fails = 0;
const SEL_KEY = "jarvis_bot";
const groups = () => (state.settings.botGroups = Array.isArray(state.settings.botGroups) ? state.settings.botGroups : []);
const bots = () => B.allBots(data?.agents || [], groups());
const rows = () => B.rosterRows(bots(), { threads: loadThreads(), live });
const current = () => rows().find((r) => r.key === sel) || rows()[0];
const SHAPES = ["30%", "44%", "50%", "38% 38% 48% 48%"];

/** Bottens ansigt. Tilstanden ses på bevægelsen: rolig, tænker, arbejder, venter på dig, sidder fast, færdig. */
export function avatar(name, status = "idle", cls = "") {
  const a = B.avatarOf(name);
  return `<span class="bv s-${status} e${a.eyes} ${cls}" style="--h:${a.hue};--r:${SHAPES[a.shape]}" aria-hidden="true"><i class="bv-face"><b></b><b></b></i></span>`;
}

function rowHtml(r) {
  return `<li><button class="bx-row ${r.key === sel ? "on" : ""} st-${r.status}" data-bot="${esc(r.key)}" type="button" title="${esc(B.STATUS_TEXT[r.status])}">
    ${avatar(r.name, r.status)}<span class="bx-rm"><span class="bx-r1"><b>${esc(r.name)}</b><time>${esc(r.time)}</time></span>
    <small class="bx-r2">${r.status === "waiting" ? `<i class="bx-dot warn"></i>` : ""}${esc(r.preview || r.title)}</small></span></button></li>`;
}

function listHtml() {
  return B.sections(rows()).map(([name, list]) => `<section class="bx-sec"><h3>${esc(name)}<span>${list.length}</span></h3><ul>${list.map(rowHtml).join("")}</ul></section>`).join("");
}

function topHtml(b) {
  return `<button class="iconbtn bx-back" id="bxBack" type="button" aria-label="Tilbage til listen">${ic("back", 22)}</button>
    ${avatar(b.name, b.status, "lg")}
    <button class="bx-id" id="bxInfo" type="button" aria-label="Om ${esc(b.name)}"><b>${esc(b.name)}</b><small id="bxSub" class="st-${b.status}">${esc(subLine(b))}</small></button>
    <div class="bx-acts"><button class="iconbtn" id="bxRout" type="button" aria-label="Rutiner" title="Rutiner">${ic("repeat", 20)}</button>
      <button class="iconbtn" id="bxHist" type="button" aria-label="Tidligere samtaler" title="Tidligere samtaler">${ic("clock", 20)}</button>
      <button class="iconbtn" id="bxNewChat" type="button" aria-label="Ny samtale" title="Ny samtale">${ic("edit", 20)}</button></div>`;
}
const subLine = (b) => (b.status === "idle" ? b.title : `${B.STATUS_TEXT[b.status]}${b.status === "working" || b.status === "thinking" ? ` · ${b.preview}` : ""}`);

function shell() {
  const b = current();
  return `<section class="hq ag2 bx show-${phone}"><h2 class="visually-hidden">Agenter</h2>
    <aside class="bx-roster" aria-label="Dine agenter">
      <header class="bx-rh"><b>Agenter</b><div><button class="iconbtn" id="bxGroup" type="button" aria-label="Ny gruppe" title="Ny gruppe: flere agenter i én samtale">${ic("people", 20)}</button>
        <button class="btn sm" id="bxNew" type="button">${ic("plus", 16)} Ny agent</button></div></header>
      <div class="bx-list" id="bxList">${listHtml()}</div>
      <footer class="bx-rf"><button class="linkbtn" id="bxLive" type="button">Live-overblik</button><button class="linkbtn" id="bxClassic" type="button">Virksomhed og indstillinger</button></footer>
    </aside>
    <div class="bx-main ag2-main"><header class="bx-top" id="bxTop">${topHtml(b)}</header><div id="acMount"></div></div></section>`;
}

function paintList() {
  const el = host?.querySelector("#bxList"); if (!el) return;
  el.innerHTML = listHtml();
  el.querySelectorAll("[data-bot]").forEach((x) => (x.onclick = () => pick(x.dataset.bot)));
  const b = current(), top = host.querySelector("#bxTop");
  if (top && b) {
    const av = top.querySelector(".bv"); if (av && !av.classList.contains(`s-${b.status}`)) av.outerHTML = avatar(b.name, b.status, "lg");
    const sub = top.querySelector("#bxSub"); if (sub) { sub.textContent = subLine(b); sub.className = `st-${b.status}`; }
  }
}

function mountChat() {
  const b = current(); if (!b) return;
  const scope = B.botScope(b, bots());
  scope.onThreads = paintList;
  scope.who = { name: b.name, html: avatar(b.name, "idle", "sm") };
  if (b.kind !== "group") scope.onRoutine = (text) => openInfo(b, text);
  mountAgentChat(host.querySelector("#acMount"), { agents: data?.agents || [], scope });
}

function pick(key, show = true) {
  sel = key; try { localStorage.setItem(SEL_KEY, key); } catch {}
  if (show) phone = "chat";
  draw();
}

function draw() {
  if (!host?.isConnected) return;
  if (!rows().some((r) => r.key === sel)) sel = rows()[0]?.key || "assistant";
  host.innerHTML = shell();
  const on = (id, fn) => host.querySelector(id)?.addEventListener("click", fn);
  host.querySelectorAll("[data-bot]").forEach((x) => (x.onclick = () => pick(x.dataset.bot)));
  on("#bxBack", () => { phone = "list"; host.querySelector(".bx").className = "hq ag2 bx show-list"; paintList(); });
  on("#bxNew", openNew);
  on("#bxGroup", openGroup);
  on("#bxClassic", () => opts.onClassic?.());
  on("#bxLive", () => opts.go?.("live"));
  on("#bxInfo", () => openInfo(current()));
  on("#bxRout", () => openInfo(current(), "", "rout"));
  on("#bxHist", openHistory);
  on("#bxNewChat", newChat);
  mountChat();
  const m = host.querySelector(".bx-main"); if (m) m.style.setProperty("--ag-top", `${Math.round(m.getBoundingClientRect().top + scrollY)}px`);
}

async function poll() {
  clearTimeout(timer);
  if (!host?.isConnected || !host.querySelector(".bx")) return;
  if (!document.hidden && isConnected()) {
    try {
      const res = await api(`/api/jobs/live${live?.version ? `?v=${encodeURIComponent(live.version)}` : ""}`, { timeoutMs: 12000 });
      if (!res?.unchanged && Array.isArray(res?.active)) { live = res; paintList(); }
      fails = 0;
    } catch (e) { fails++; if (e?.status === 401 || e?.status === 404) return; }
  }
  timer = setTimeout(poll, fails ? Math.min(60000, 5000 * 2 ** fails) : (live?.active || []).length ? 3000 : 10000);
}

/** Vis Bots. data = svaret fra /api/company (kan komme senere via updateBots). */
export function renderBots(mount, { go, data: d = null, onClassic, reload } = {}) {
  host = mount; opts = { go, onClassic, reload }; data = d || data;
  try { sel = localStorage.getItem(SEL_KEY) || sel || "assistant"; } catch {}
  phone = "list";
  draw();
  poll();
}
/** Nye data fra serveren: opdatér listen uden at røre samtalen (medmindre den valgte bot ikke fandtes før). */
export function updateBots(d) {
  const had = rows().some((r) => r.key === sel);
  data = d;
  if (!host?.querySelector(".bx")) return;
  if (!had && rows().some((r) => r.key === sel)) draw(); else paintList();
}

// ------------------------------------------------------------------ ark
function sheet(title, sub, body, wire) {
  const el = document.createElement("aside");
  el.className = "ax-sheet vf-sheet bx-sheet"; el.setAttribute("role", "dialog"); el.setAttribute("aria-modal", "true"); el.setAttribute("aria-label", title);
  el.innerHTML = `<div class="ax-sheet-bg"></div><div class="ax-sheet-panel"><header class="ax-shead"><button class="iconbtn" data-close type="button" aria-label="Luk">✕</button>
    <div class="ax-swho"><div><b>${esc(title)}</b>${sub ? `<small class="muted">${esc(sub)}</small>` : ""}</div></div></header><div class="ax-thread vf-body">${body}</div></div>`;
  document.body.appendChild(el); document.body.classList.add("ax-locked");
  requestAnimationFrame(() => el.classList.add("open"));
  const close = () => { document.removeEventListener("keydown", esck); document.body.classList.remove("ax-locked"); el.classList.remove("open"); setTimeout(() => el.remove(), 240); };
  const esck = (e) => { if (e.key === "Escape") close(); };
  document.addEventListener("keydown", esck);
  el.querySelector(".ax-sheet-bg").onclick = close; el.querySelector("[data-close]").onclick = close;
  wire?.(el.querySelector(".vf-body"), close);
  return close;
}

function openNew() {
  if (!isConnected()) { toast("Log ind for at lave dine egne bots"); return opts.go?.("account"); }
  sheet("Ny agent", "Giv den et navn – så ved den, hvad den skal", `
    <form class="bx-form" id="bnForm"><label><span>Navn</span><input name="n" maxlength="60" autocomplete="off" placeholder="Fx Mail-bot, Salg, Research …" required/></label>
      <div class="bx-guess" id="bnGuess"></div>
      <label><span>Noget den skal vide? (valgfrit)</span><textarea name="x" rows="2" maxlength="600" placeholder="Fx: skriv kort og uformelt, og svar altid på dansk"></textarea></label>
      <button class="btn" type="submit">Opret bot</button></form>
    <h3 class="ax-h">Eller start med en færdig</h3>
    <ul class="bx-tpl">${B.TEMPLATES.map(([n, w, t]) => `<li><button type="button" data-tpl="${esc(n)}">${avatar(n)}<span><b>${esc(n)}</b><small>${esc(B.inferRole(w).title)} · ${esc(t)}</small></span></button></li>`).join("")}</ul>`,
  (box, close) => {
    const f = box.querySelector("#bnForm"), g = box.querySelector("#bnGuess");
    const guess = () => { const n = f.n.value.trim(); if (!n) { g.innerHTML = ""; return; } const r = B.inferRole(n);
      g.innerHTML = `${avatar(n)}<span><b>${esc(r.title)}</b><small>${esc(r.desc)}</small></span>`; };
    f.n.addEventListener("input", guess);
    const create = async (name, extra) => {
      const btn = f.querySelector("button[type=submit]"); btn.disabled = true;
      try {
        const a = await customAgents.create(B.newBotPayload(name, extra));
        data = { ...(data || {}), agents: [...(data?.agents || []), { id: a.id, name: a.name, role: a.role, goal: a.goal, base_agent: a.base_agent, department: a.department || "", state: "idle" }] };
        close(); toast(`${a.name} er klar`); pick(`c${a.id}`); opts.reload?.();
      } catch (e) { toast(e.message); btn.disabled = false; }
    };
    f.onsubmit = (e) => { e.preventDefault(); create(f.n.value, f.x.value); };
    box.querySelectorAll("[data-tpl]").forEach((b) => (b.onclick = () => create(b.dataset.tpl, "")));
    setTimeout(() => f.n.focus(), 260);
  });
}

function openGroup() {
  const list = bots().filter((b) => b.kind !== "group");
  sheet("Ny gruppe", `Flere bots i én samtale – højst ${B.MAX_GROUP}`, `
    <form class="bx-form" id="bgForm"><label><span>Gruppens navn</span><input name="n" maxlength="60" autocomplete="off" placeholder="Fx Ledelsen eller Projekt Acme" required/></label>
      <fieldset class="bx-pick"><legend>Hvem er med?</legend>${list.map((b) => `<label>${avatar(b.name, "idle", "sm")}<span><b>${esc(b.name)}</b><small>${esc(b.title)}</small></span><input type="checkbox" name="m" value="${esc(b.key)}"/></label>`).join("")}</fieldset>
      <p class="muted">Du skriver opgaven én gang. Én bot koordinerer, spørger de andre og samler svaret. Du bliver kun spurgt, når noget kræver din vurdering.</p>
      <button class="btn" type="submit">Opret gruppe</button></form>`,
  (box, close) => {
    const f = box.querySelector("#bgForm");
    f.onsubmit = (e) => {
      e.preventDefault();
      try {
        const g = B.makeGroup(f.n.value, [...f.querySelectorAll("[name=m]:checked")].map((x) => x.value));
        groups().push(g); save("settings"); close(); toast(`${g.name} er oprettet`); pick(`g${g.id}`);
      } catch (err) { toast(err.message); }
    };
  });
}

/** Bottens side: hvad den er, hvad den har lært, dens rutiner og dens computer. */
function openInfo(b, routineText = "", focus = "") {
  if (!b) return;
  const guess = B.routineFrom(routineText) || { freq: "weekdays", time: "07:00", weekday: 1 };
  const opt = (v, n, cur) => `<option value="${v}" ${v === cur ? "selected" : ""}>${esc(n)}</option>`;
  const members = b.kind === "group" ? (b.members || []).map((k) => bots().find((x) => x.key === k)).filter(Boolean) : [];
  sheet(b.name, b.title, `
    <div class="bx-hero">${avatar(b.name, b.status, "xl")}<p>${esc(b.desc || "")}</p><span class="bx-chip st-${b.status}">${esc(B.STATUS_TEXT[b.status])}</span></div>
    ${b.kind === "group" ? `<section class="sd-sec"><h3>Deltagere</h3><ul class="bx-mem">${members.map((m) => `<li>${avatar(m.name, "idle", "sm")}<b>${esc(m.name)}</b><small>${esc(m.title)}</small></li>`).join("")}</ul>
        <button class="btn ghost sm" id="biDelG" type="button">Slet gruppen</button></section>` : `
    <section class="sd-sec" id="biRoutSec"><h3>Rutiner</h3><p class="muted">Opgaver, ${esc(b.name)} gør af sig selv på faste tidspunkter – også når appen er lukket.</p>
      <ul class="bx-rout" id="biRout"><li class="muted">Henter…</li></ul>
      <form class="bx-form" id="biRoutForm"><label><span>Ny rutine</span><textarea name="g" rows="2" maxlength="2000" placeholder="Fx: giv mig et overblik over nye mails og dagens aftaler">${esc(routineText)}</textarea></label>
        <div class="bx-two"><select name="f" aria-label="Hvor tit">${["daily", "weekdays", "weekly", "hourly"].map((k) => opt(k, FREQS[k], guess.freq)).join("")}</select>
          <input name="t" type="time" value="${guess.time}" aria-label="Tidspunkt"/></div>
        <button class="btn sm" type="submit">Opret rutine</button></form></section>
    <section class="sd-sec"><h3>Det har den lært</h3>
      ${b.kind === "custom" ? `<ul class="bx-less" id="biLess"><li class="muted">Henter…</li></ul>
        <form class="bx-form" id="biTeach"><label><span>Lær den noget</span><input name="l" maxlength="300" autocomplete="off" placeholder="Fx: brug altid fornavn, og hold mails under fem linjer"/></label>
          <button class="btn sm" type="submit">Gem regel</button></form>`
      : `<p class="muted">${esc(b.name)} bruger det, Jarvis husker om dig. Du kan se, rette og slette hvert minde.</p>`}
      <button class="btn ghost sm" id="biMem" type="button">Åbn hukommelsen</button></section>
    <section class="sd-sec"><h3>Computer</h3><p class="muted" id="biComp">Tjekker…</p><button class="btn ghost sm" id="biCompGo" type="button">Åbn Computer</button></section>
    ${b.kind === "custom" ? `<section class="sd-sec"><button class="btn ghost sm bx-danger" id="biDel" type="button">Slet ${esc(b.name)}</button></section>` : ""}`}`,
  (box, close) => {
    const on = (id, fn) => box.querySelector(id)?.addEventListener("click", fn);
    on("#biMem", () => { close(); opts.go?.("know"); });
    on("#biCompGo", () => { close(); opts.go?.("computer"); });
    on("#biDelG", () => { state.settings.botGroups = groups().filter((g) => `g${g.id}` !== b.key); save("settings"); close(); toast("Gruppen er slettet"); pick("assistant", false); });
    const del = box.querySelector("#biDel");
    if (del) del.onclick = async () => {
      if (!del.dataset.sure) { del.dataset.sure = "1"; del.textContent = "Tryk igen for at slette"; return; }
      try { await customAgents.remove(b.id); data = { ...data, agents: (data?.agents || []).filter((a) => a.id !== b.id) }; close(); toast(`${b.name} er slettet`); pick("assistant", false); opts.reload?.(); }
      catch (e) { toast(e.message); }
    };
    if (b.kind === "group") return;
    if (focus === "rout" || routineText) setTimeout(() => box.querySelector("#biRoutSec")?.scrollIntoView({ block: "start" }), 280);

    // Rutiner
    const paintRout = async () => {
      const ul = box.querySelector("#biRout"); if (!ul) return;
      if (!isConnected()) { ul.innerHTML = `<li class="muted">Log ind for at bruge rutiner.</li>`; return; }
      try {
        const items = B.routinesFor(b, (await automations.list()).items || []);
        ul.innerHTML = items.length ? items.map((a) => `<li data-id="${a.id}" class="${a.enabled ? "" : "off"}"><span><b>${esc(a.name)}</b><small>${esc(describeCron(a.cron))}${a.enabled ? "" : " · sat på pause"}</small></span>
          <button class="ac-act" data-run type="button" title="Kør nu">${ic("play", 16)}</button><button class="ac-act" data-tog type="button">${a.enabled ? "Pause" : "Start"}</button><button class="ac-act" data-rm type="button" title="Slet">${ic("trash", 16)}</button></li>`).join("")
          : `<li class="muted">Ingen rutiner endnu.</li>`;
        ul.querySelectorAll("li[data-id]").forEach((li) => {
          const a = items.find((x) => x.id === +li.dataset.id);
          li.querySelector("[data-run]").onclick = async (e) => { e.currentTarget.disabled = true; toast("Kører rutinen…"); try { await automations.run(a.id); toast("Rutinen er kørt"); } catch (err) { toast(err.message); } paintRout(); };
          li.querySelector("[data-tog]").onclick = async () => { try { await automations.update(a.id, { name: a.name, kind: a.kind, cron: a.cron, config: a.config || {}, enabled: !a.enabled }); } catch (err) { toast(err.message); } paintRout(); };
          li.querySelector("[data-rm]").onclick = async () => { try { await automations.remove(a.id); toast("Rutinen er slettet"); } catch (err) { toast(err.message); } paintRout(); };
        });
      } catch (e) { ul.innerHTML = `<li class="muted">${esc(e.message)}</li>`; }
    };
    paintRout();
    const rf = box.querySelector("#biRoutForm");
    rf.onsubmit = async (e) => {
      e.preventDefault();
      try {
        const g = B.routineFrom(rf.g.value);
        await automations.create(buildAutomation({ goal: rf.g.value, who: b.pick, freq: rf.f.value, time: rf.t.value, weekday: g?.weekday ?? 1 }));
        rf.g.value = ""; toast("Rutinen er oprettet"); paintRout();
      } catch (err) { toast(err.message); }
    };

    // Regler (egne bots)
    if (b.kind === "custom") {
      let full = null;
      const paintLess = () => { const ul = box.querySelector("#biLess"); const ls = B.lessons(full?.instructions);
        ul.innerHTML = ls.length ? ls.map((l) => `<li>${esc(l)}</li>`).join("") : `<li class="muted">Ingen regler endnu. Skriv, hvordan du vil have tingene gjort – så gør den det sådan fremover.</li>`; };
      customAgents.list().then((all) => { full = (Array.isArray(all) ? all : all?.items || []).find((a) => a.id === b.id) || null; paintLess(); }).catch(() => paintLess());
      const tf = box.querySelector("#biTeach");
      tf.onsubmit = async (e) => {
        e.preventDefault();
        if (!full) return toast("Kunne ikke hente botten – prøv igen");
        try {
          const instructions = B.teach(full.instructions, tf.l.value);
          full = await customAgents.update(b.id, { ...full, instructions });
          tf.l.value = ""; paintLess(); toast(`${b.name} husker det fremover`);
        } catch (err) { toast(err.message); }
      };
    }

    // Computer
    const comp = box.querySelector("#biComp");
    if (!isConnected()) comp.textContent = "Log ind for at forbinde en computer.";
    else devices.list().then((ds) => {
      const act = (ds || []).filter((d) => d.status === "active"), d = act.find((x) => x.online) || act[0];
      comp.textContent = d ? `${d.name} er ${d.online ? "tændt og klar" : "forbundet, men slukket lige nu"}. ${b.name} kan bruge den til opgaver på skærmen, i din browser og i Terminal – med dit ja til det, der ændrer noget.`
        : `Ingen computer er forbundet. Forbind din Mac med én kommando, så kan ${b.name} arbejde i dine programmer og din browser med dine egne logins.`;
    }).catch(() => { comp.textContent = "Kunne ikke hente dine computere lige nu."; });
  });
}
