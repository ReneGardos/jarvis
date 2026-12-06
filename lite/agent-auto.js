// Automatik: opgaver agenterne udfører af sig selv på faste tidspunkter (bygger på serverens rutiner).
import { esc, toast } from "./core.js";
import { automations, isConnected } from "./account.js";
import { cronFrom, describeCron, FREQS } from "./cron.js";
import { deptLook } from "./company.js";
import { ic } from "./icons.js";
import { md } from "./md.js";
import { tile } from "./agent-chat-ui.js";

const WEEKDAYS = ["Søndag", "Mandag", "Tirsdag", "Onsdag", "Torsdag", "Fredag", "Lørdag"];
/** Færdige forslag: [navn, opgave, post i firmaet (eller ""), hyppighed, tidspunkt, ugedag] */
export const PRESETS = [
  ["Morgenoverblik", "Giv mig et kort overblik over dagen: kalender, vigtige mails, opgaver med frist og regninger der snart forfalder.", "sekretaer", "weekdays", "07:00", 1],
  ["Rykkere om mandagen", "Gennemgå ubetalte fakturaer, og skriv udkast til venlige rykkere på dem, der er over forfald.", "bogholder", "weekly", "08:00", 1],
  ["Ugens tal", "Lav en kort status på ugen: omsætning, udestående, nye kunder og hvad jeg bør gøre i næste uge.", "direktor", "weekly", "15:00", 5],
];

/** Byg rutinen til serveren. Ren funktion (testes). who: "c<id>" for en firma-agent, ellers agenttype. */
export function buildAutomation({ goal, who, freq, time, weekday, name }) {
  const g = String(goal || "").trim();
  if (g.length < 5) throw new Error("Skriv hvad agenten skal gøre");
  const config = { goal: g.slice(0, 4000) };
  if (/^c\d+$/.test(who || "")) config.custom_agent_id = +who.slice(1); else config.agent = who || "assistant";
  const n = String(name || "").trim() || g.replace(/\s+/g, " ").slice(0, 60);
  return { name: n, kind: "agent_job", cron: cronFrom({ freq, time, weekday }), config, enabled: true };
}

/** Hvem udfører rutinen – til visning. */
export function whoOf(a, agents = []) {
  const id = a.config?.custom_agent_id, ag = id ? agents.find((x) => x.id === id) : null;
  if (ag) return { name: ag.name, ...deptLook(ag.department) };
  const k = a.config?.agent;
  return { name: { assistant: "Jarvis-agent", research: "Research", developer: "Kode", browser: "Browser" }[k] || (a.kind === "agent_job" ? "Agent" : "Jarvis"), icon: k === "research" ? "search" : "brain", tone: 2 };
}

const when = (t) => t ? new Date(t).toLocaleString("da-DK", { weekday: "short", hour: "2-digit", minute: "2-digit" }) : "";

export async function mountAuto(el, { agents = [], nav } = {}) {
  if (!isConnected()) {
    el.innerHTML = `<div class="ac-empty"><h3>Opgaver der kører af sig selv</h3><p>Log ind, så kan agenterne arbejde på faste tidspunkter, også når appen er lukket.</p><button class="btn" id="auLogin" type="button">Log ind</button></div>`;
    el.querySelector("#auLogin").onclick = () => nav?.("account");
    return;
  }
  el.innerHTML = `<div class="au"><div class="hq-skel"><div></div><div></div></div></div>`;
  let items = [];
  try { items = (await automations.list()).items || []; } catch (e) { el.innerHTML = `<div class="au"><p class="ax-err">${esc(e.message)}</p></div>`; return; }
  const again = () => mountAuto(el, { agents, nav });
  const boss = agents.find((a) => a.department === "direktor");
  const opt = (v, n, sel) => `<option value="${v}" ${sel ? "selected" : ""}>${esc(n)}</option>`;
  const row = (a) => {
    const w = whoOf(a, agents), st = a.last_status === "ok" ? "ok" : a.last_status === "error" ? "bad" : "";
    return `<li class="au-row ${a.enabled ? "" : "off"}" data-id="${a.id}">
      <div class="au-top">${tile(w.icon, w.tone)}<div class="au-main"><b>${esc(a.name)}</b><small>${esc(describeCron(a.cron))} · ${esc(w.name)}</small></div>
        <label class="au-sw" title="${a.enabled ? "Slået til" : "Slået fra"}"><input type="checkbox" data-toggle ${a.enabled ? "checked" : ""} aria-label="Slå ${esc(a.name)} til eller fra"/><i></i></label></div>
      ${a.config?.goal && a.config.goal !== a.name ? `<p class="au-goal">${esc(a.config.goal)}</p>` : ""}
      ${a.last_run_at ? `<details class="au-last"><summary><i class="s-${st}"></i>Sidst kørt ${esc(when(a.last_run_at))}${st === "bad" ? " – fejlede" : ""}</summary><div class="ac-md">${md(String(a.last_output || "Intet resultat gemt."))}</div></details>` : `<p class="au-never">Har ikke kørt endnu${a.next_run_at ? ` · næste gang ${esc(when(a.next_run_at))}` : ""}</p>`}
      <div class="au-acts"><button class="ac-act" data-run type="button">${ic("play", 16)}Kør nu</button><button class="ac-act" data-del type="button">${ic("trash", 16)}Slet</button></div></li>`;
  };
  el.innerHTML = `<div class="au">
    <div class="ac-empty au-head"><h3>Opgaver der kører af sig selv</h3><p>Skriv hvad der skal ske, og hvornår. Agenten gør arbejdet og gemmer resultatet her. Det, der skal sendes eller betales, venter stadig på dit ja.</p></div>
    <form class="au-new" id="auForm">
      <label class="visually-hidden" for="auGoal">Hvad skal agenten gøre?</label>
      <textarea id="auGoal" rows="2" maxlength="4000" placeholder="Fx: Gennemgå ubetalte fakturaer og skriv udkast til rykkere"></textarea>
      <div class="au-pick">
        <label><span>Hvem</span><select id="auWho">${boss ? opt(`c${boss.id}`, "Direktøren (fordeler)", true) : ""}${agents.filter((a) => a !== boss).map((a) => opt(`c${a.id}`, a.name)).join("")}${opt("assistant", "Jarvis-agent", !boss)}${opt("research", "Research")}</select></label>
        <label><span>Hvor tit</span><select id="auFreq">${Object.entries(FREQS).map(([k, v]) => opt(k, v, k === "weekdays")).join("")}</select></label>
        <label id="auDayL" hidden><span>Dag</span><select id="auDay">${WEEKDAYS.map((d, i) => opt(i, d, i === 1)).join("")}</select></label>
        <label><span>Klokken</span><input id="auTime" type="time" value="07:00"/></label>
      </div>
      <div class="au-foot"><div class="au-presets">${PRESETS.map((p, i) => `<button type="button" class="ax-sug" data-preset="${i}">${esc(p[0])}</button>`).join("")}</div><button class="btn" type="submit">Opret</button></div>
    </form>
    <section class="ax-block"><h3 class="ax-h">${items.length ? `Dine faste opgaver` : "Ingen faste opgaver endnu"}</h3>
      ${items.length ? `<ul class="au-list">${items.map(row).join("")}</ul>` : `<p class="sd-note">Vælg et af forslagene ovenfor, eller skriv din egen.</p>`}
      <p class="au-fine">Serveren tjekker sit ur nogle gange i døgnet, så en opgave kan køre lidt senere end det valgte tidspunkt.</p></section></div>`;

  const f = el.querySelector("#auForm"), goal = f.querySelector("#auGoal"), freq = f.querySelector("#auFreq");
  let presetName = "";
  const dayVis = () => { f.querySelector("#auDayL").hidden = freq.value !== "weekly"; };
  freq.onchange = dayVis; dayVis();
  goal.addEventListener("input", () => { presetName = ""; goal.style.height = "auto"; goal.style.height = Math.min(goal.scrollHeight, 160) + "px"; });
  el.querySelectorAll("[data-preset]").forEach((b) => b.onclick = () => {
    const [name, g, dept, fr, time, day] = PRESETS[+b.dataset.preset];
    goal.value = g; presetName = name; freq.value = fr; f.querySelector("#auTime").value = time; f.querySelector("#auDay").value = day; dayVis();
    const ag = agents.find((a) => a.department === dept); f.querySelector("#auWho").value = ag ? `c${ag.id}` : "assistant";
    goal.dispatchEvent(new Event("input")); presetName = name; goal.focus();
  });
  f.onsubmit = async (e) => {
    e.preventDefault();
    const btn = f.querySelector("[type=submit]");
    try {
      const body = buildAutomation({ goal: goal.value, who: f.querySelector("#auWho").value, freq: freq.value, time: f.querySelector("#auTime").value, weekday: +f.querySelector("#auDay").value, name: presetName });
      btn.disabled = true; await automations.create(body); toast("Oprettet – den kører af sig selv fra nu af"); again();
    } catch (err) { toast(err.message); btn.disabled = false; }
  };
  el.querySelectorAll(".au-row").forEach((li) => {
    const a = items.find((x) => x.id === +li.dataset.id);
    li.querySelector("[data-toggle]").onchange = async (e) => {
      try { await automations.update(a.id, { name: a.name, kind: a.kind, cron: a.cron, config: a.config || {}, enabled: e.target.checked }); li.classList.toggle("off", !e.target.checked); toast(e.target.checked ? "Slået til" : "Sat på pause"); }
      catch (err) { toast(err.message); e.target.checked = !e.target.checked; }
    };
    li.querySelector("[data-run]").onclick = async (e) => {
      const b = e.currentTarget; b.disabled = true; b.lastChild.textContent = "Kører…";
      try { await automations.run(a.id); toast("Færdig – se resultatet under opgaven"); } catch (err) { toast(err.message); }
      again();
    };
    li.querySelector("[data-del]").onclick = async () => {
      if (!confirm(`Slet "${a.name}"? Den holder op med at køre.`)) return;
      try { await automations.remove(a.id); toast("Slettet"); again(); } catch (err) { toast(err.message); }
    };
  });
}
