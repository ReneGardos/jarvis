// Rutiner: dine egne agenter, faste rutiner der kører på serveren, websideovervågning og forslag fra dine vaner.
import { $, $$, esc, save, state, toast } from "./core.js";
import { ApiError, automations, customAgents, isConnected, MODES, registry } from "./account.js";
import { analyze, insights } from "./patterns.js";
import { cronFrom, describeCron, FREQS } from "./cron.js";
import { describeWhen, needsValue, ruleRowHTML, whenFrom } from "./when.js";

const KIND_LABEL = { agent_job: "Agent-opgave", agent_prompt: "Spørgsmål til Jarvis", daily_report: "Dagsoverblik",
  web_watch: "Overvåg webside", github_scout: "GitHub-spejder", url_check: "Tjek webside", notify: "Påmindelse" };
const WEEKDAYS = ["Søndag", "Mandag", "Tirsdag", "Onsdag", "Torsdag", "Fredag", "Lørdag"];

let host, nav, busy = false;

async function act(fn, ok) {
  if (busy) return null;
  busy = true;
  try { const r = await fn(); if (ok) toast(ok); return r ?? true; }
  catch (e) { toast(e instanceof ApiError ? e.message : "Fejl: " + e.message, 5000); return null; }
  finally { busy = false; }
}

/** Forslag fra vanerne – bruges også på forsiden. */
export function habitSuggestions() {
  if (state.settings.learnPatterns === false) return [];
  return analyze(state.activity || [], state.tasks || [], { dismissed: state.settings.dismissedSuggestions || [] });
}

export async function acceptSuggestion(sug) {
  if (!isConnected()) { toast("Log ind under Konto for at slå rutiner til"); return false; }
  const r = await act(() => automations.create({ ...sug.automation, enabled: true }), "Rutinen er slået til");
  if (r) dismissSuggestion(sug.id);
  return !!r;
}
export function dismissSuggestion(id) {
  state.settings.dismissedSuggestions = [...new Set([...(state.settings.dismissedSuggestions || []), id])].slice(-200);
  save("settings");
}

export function suggestionCards(list) {
  return list.map((s) => `<div class="sugg" data-sug="${esc(s.id)}"><p>${esc(s.text)}</p>
    <div class="row"><button class="btn sm" data-sug-yes="${esc(s.id)}" type="button">Slå til</button>
    <button class="btn ghost sm" data-sug-no="${esc(s.id)}" type="button">Nej tak</button></div></div>`).join("");
}
export function wireSuggestions(root, list, after) {
  $$("[data-sug-yes]", root).forEach((b) => (b.onclick = async () => {
    const s = list.find((x) => x.id === b.dataset.sugYes); b.disabled = true;
    if (s && await acceptSuggestion(s)) after?.(); else b.disabled = false;
  }));
  $$("[data-sug-no]", root).forEach((b) => (b.onclick = () => { dismissSuggestion(b.dataset.sugNo); after?.(); }));
}

export function renderRoutines(mount, { go }) {
  host = mount; nav = go;
  setTimeout(() => import("./n8n-ui.js").then((N) => N.renderN8n(document.getElementById("n8nCard"))).catch(() => {}), 0);
  const learn = state.settings.learnPatterns !== false;
  const sugg = habitSuggestions();
  const ins = insights(state.activity || []);
  host.innerHTML = `
    <h2>Rutiner</h2>
    <div id="n8nCard"></div>
    <section>
      <h3>Fra dine vaner</h3>
      <div class="card">
        ${!learn ? `<p class="muted">Mønstergenkendelse er slået fra.</p>`
          : sugg.length ? `<div id="sugList">${suggestionCards(sugg)}</div>`
          : `<p class="muted">Ingen forslag endnu. Jarvis lægger mærke til hvornår du tjekker opgaver, hvilke spørgsmål du stiller igen og igen, og hvilke opgaver der går igen hver uge – og foreslår så at automatisere dem.</p>`}
        ${learn && ins.events ? `<p class="muted" style="font-size:13px">Seneste 4 uger: ${ins.activeDays} aktive dage${ins.peakHour != null ? `, mest omkring kl. ${ins.peakHour}` : ""}${ins.top.length ? `. Mest brugt: ${ins.top.map((t) => esc(t.name)).join(", ")}` : ""}.</p>` : ""}
        <div class="row" style="margin-top:8px">
          <label class="switch"><input type="checkbox" id="learnToggle" ${learn ? "checked" : ""}/> Lær af mine vaner (kun på denne enhed)</label>
          <button class="btn ghost sm" id="forget" type="button">Slet det lærte</button>
        </div>
      </div>
    </section>
    <div id="srv"></div>`;
  if (learn && sugg.length) wireSuggestions(host, sugg, () => renderRoutines(host, { go }));
  $("#learnToggle").onchange = (e) => { state.settings.learnPatterns = e.target.checked; save("settings"); renderRoutines(host, { go }); };
  $("#forget").onclick = () => {
    if (!confirm("Slet alt Jarvis har lært om dine vaner på denne enhed?")) return;
    state.activity = []; save("activity"); state.settings.dismissedSuggestions = []; save("settings");
    toast("Slettet"); renderRoutines(host, { go });
  };
  serverPart();
}

async function serverPart() {
  const el = $("#srv");
  if (!isConnected()) {
    el.innerHTML = `<div class="card"><p>Rutiner og dine egne agenter kører på serveren, også når appen er lukket.</p>
      <button class="btn sm" id="toAcc" type="button">Log ind</button></div>`;
    $("#toAcc").onclick = () => nav("account");
    return;
  }
  el.innerHTML = `<div class="muted">Henter…</div>`;
  let list, mine, reg;
  try { [list, mine, reg] = await Promise.all([automations.list(), customAgents.list(), registry.list()]); }
  catch (e) { el.innerHTML = `<div class="warnbox">${esc(e.message)}</div>`; return; }
  const items = list.items || [];
  const agents = reg.filter((a) => a.platform_enabled && a.limits.enabled);
  const agentOpts = (sel = "") => agents.map((a) => `<option value="${a.key}" ${a.key === sel ? "selected" : ""}>${esc(a.name)}</option>`).join("");
  el.innerHTML = `
    <section>
      <h3>Dine rutiner</h3>
      <div class="card" style="padding:4px 16px">${items.length ? items.map(row).join("") : `<div class="empty">Ingen rutiner endnu.</div>`}</div>
      <p class="muted" style="font-size:12px">Rutiner kører når serveren tjekker sit ur: lige nu én gang i døgnet kl. 6:07, og hvert 15. minut når den automatiske timer er slået til (CRON_SECRET).</p>
      <details class="card" ${items.length ? "" : "open"}><summary><b>Ny rutine</b></summary>
        <form id="rtForm" class="rt-form">
          <label>Hvad skal den gøre?
            <select id="rtKind">
              <option value="agent_job">Kør en agent-opgave</option>
              <option value="agent_prompt">Stil Jarvis et fast spørgsmål</option>
              <option value="daily_report">Send dagsoverblik</option>
              <option value="web_watch">Overvåg en webside for ændringer</option>
              <option value="github_scout">Find nye GitHub-projekter til Jarvis</option>
              <option value="notify">Send en påmindelse</option>
            </select></label>
          <label>Navn<input id="rtName" maxlength="200" required placeholder="Fx Mandagsplan"/></label>
          <div id="rtFields"></div>
          <div class="row">
            <select id="rtFreq">${Object.entries(FREQS).map(([k, v]) => `<option value="${k}">${v}</option>`).join("")}</select>
            <select id="rtDay" hidden>${WEEKDAYS.map((d, i) => `<option value="${i}" ${i === 1 ? "selected" : ""}>${d}</option>`).join("")}</select>
            <input id="rtTime" type="time" value="07:00"/>
          </div>
          <div id="rtWhen" class="rt-when" hidden>
            <p class="muted" style="font-size:12.5px;margin:4px 0">Kør kun, hvis dataene udefra opfylder (valgfrit). Felter skrives som i dataene, fx <code>ordre.total</code> eller <code>kunde.navn</code>.</p>
            <select id="rtMatch" aria-label="Alle eller mindst én"><option value="all">Alle betingelser skal passe</option><option value="any">Mindst én skal passe</option></select>
            <div id="rtRules"></div>
            <button class="btn ghost sm" type="button" id="rtAddRule">+ Betingelse</button>
          </div>
          <button class="btn" type="submit">Opret rutine</button>
        </form>
      </details>
    </section>
    <section>
      <h3>Dine agenter</h3>
      <p class="muted">En agent med faste instruktioner, fx “Tilbudsskriver: priser altid ex. moms, kort og præcist”.</p>
      <div class="agent-grid">${mine.map((a) => `<article class="agent-card">
        <div class="ac-top"><span class="ac-ic">${esc(a.icon || "★")}</span><b>${esc(a.name)}</b>${a.mode ? `<span class="badge">${esc(MODES[a.mode] || a.mode)}</span>` : ""}</div>
        <p>${esc(a.instructions.slice(0, 180) || "Ingen faste instruktioner")}</p>
        <small class="muted">Bygger på: ${esc((reg.find((r) => r.key === a.base_agent) || {}).name || a.base_agent)}</small>
        <div class="row"><button class="btn ghost sm" data-ca-del="${a.id}" type="button">Slet</button></div></article>`).join("")}</div>
      <details class="card"><summary><b>Ny agent</b></summary>
        <form id="caForm">
          <label>Navn<input name="name" maxlength="60" required placeholder="Tilbudsskriver"/></label>
          <label>Bygger på<select name="base_agent">${agentOpts()}</select></label>
          <label>Faste instruktioner<textarea name="instructions" rows="4" maxlength="6000" placeholder="Hvordan skal den arbejde? Tone, regler, hvad den altid skal huske."></textarea></label>
          <label>Model<select name="mode"><option value="">Som min standard</option>${Object.entries(MODES).map(([k, v]) => `<option value="${k}">${v}</option>`).join("")}</select></label>
          <button class="btn" type="submit">Opret agent</button>
        </form></details>
    </section>`;

  const fields = () => {
    const k = $("#rtKind").value;
    const mineOpts = mine.map((a) => `<option value="c:${a.id}">${esc(a.name)} (din)</option>`).join("");
    $("#rtFields").innerHTML = {
      agent_job: `<label>Agent<select id="rtAgent">${mineOpts}${agentOpts()}</select></label>
        <label>Opgave<textarea id="rtGoal" rows="3" maxlength="8000" required placeholder="Fx Lav en ugeplan ud fra mine opgaver og deadlines"></textarea></label>`,
      agent_prompt: `<label>Spørgsmål<input id="rtPrompt" maxlength="2000" required placeholder="Fx Hvad skal jeg i dag?"/></label>`,
      web_watch: `<label>Adresse<input id="rtUrl" type="url" required placeholder="https://…"/></label>
        <label>Følg kun tekst om (valgfrit)<input id="rtContains" maxlength="100" placeholder="Fx udbud, pris, ledig"/></label>`,
      github_scout: `<label>Emner (valgfrit, kommasepareret)<input id="rtTopics" maxlength="200" placeholder="mcp, ai-agents, speech-recognition"/></label>`,
      notify: `<label>Besked<input id="rtMsg" maxlength="500" required/></label>`,
      daily_report: `<p class="muted">Dagens aftaler, opgaver og deadlines samlet.</p>`,
    }[k] || "";
    if (k === "web_watch" || k === "github_scout") $("#rtFreq").value = k === "web_watch" ? "daily" : "weekly";
    $("#rtDay").hidden = $("#rtFreq").value !== "weekly";
  };
  $("#rtKind").onchange = fields;
  const whenUI = () => { const hook = $("#rtFreq").value === "webhook"; $("#rtWhen").hidden = !hook; $("#rtTime").hidden = hook; };
  $("#rtFreq").onchange = () => { $("#rtDay").hidden = $("#rtFreq").value !== "weekly"; whenUI(); };
  $("#rtAddRule").onclick = () => { if ($$(".rt-rule", host).length < 10) $("#rtRules").insertAdjacentHTML("beforeend", ruleRowHTML(esc)); };
  $("#rtRules").onclick = (e) => { if (e.target.closest("[data-w-del]")) e.target.closest(".rt-rule").remove(); };
  $("#rtRules").onchange = (e) => {
    const sel = e.target.closest("[data-w=op]");
    if (sel) { const v = sel.closest(".rt-rule").querySelector("[data-w=value]"); v.hidden = !needsValue(sel.value); }
  };
  whenUI();
  fields();

  $("#rtForm").onsubmit = async (e) => {
    e.preventDefault();
    const kind = $("#rtKind").value, config = {};
    if (kind === "agent_job") {
      const v = $("#rtAgent").value;
      if (v.startsWith("c:")) config.custom_agent_id = +v.slice(2); else config.agent = v;
      config.goal = $("#rtGoal").value.trim();
    }
    if (kind === "agent_prompt") config.prompt = $("#rtPrompt").value.trim();
    if (kind === "web_watch") { config.url = $("#rtUrl").value.trim(); const c = $("#rtContains").value.trim(); if (c) config.contains = c; }
    if (kind === "github_scout") { const t = $("#rtTopics").value.split(",").map((x) => x.trim()).filter(Boolean); if (t.length) config.topics = t; }
    if (kind === "notify") config.message = $("#rtMsg").value.trim();
    if ($("#rtFreq").value === "webhook") {
      const w = whenFrom($$(".rt-rule", host).map((r) => ({ field: r.querySelector("[data-w=field]").value, op: r.querySelector("[data-w=op]").value, value: r.querySelector("[data-w=value]").value })), $("#rtMatch").value);
      if (w) config.when = w;
    }
    const cron = cronFrom({ freq: $("#rtFreq").value, time: $("#rtTime").value, weekday: +$("#rtDay").value });
    if (await act(() => automations.create({ name: $("#rtName").value.trim(), kind, cron, config, enabled: true }), "Rutine oprettet")) serverPart();
  };
  $("#caForm").onsubmit = async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const body = { name: fd.get("name").trim(), base_agent: fd.get("base_agent"), instructions: fd.get("instructions").trim(), mode: fd.get("mode") };
    if (await act(() => customAgents.create(body), "Agent oprettet")) serverPart();
  };
  $$("[data-ca-del]", host).forEach((b) => (b.onclick = async () => {
    if (!confirm("Slet agenten? Rutiner der bruger den, holder op med at virke.")) return;
    if (await act(() => customAgents.remove(+b.dataset.caDel), "Slettet")) serverPart();
  }));
  $$("[data-rt]", host).forEach((b) => (b.onclick = async () => {
    const id = +b.dataset.id, it = items.find((x) => x.id === id), a = b.dataset.rt;
    if (a === "run") { b.disabled = true; b.textContent = "Kører…"; await act(() => automations.run(id), "Kørt"); }
    if (a === "toggle") await act(() => automations.update(id, { name: it.name, kind: it.kind, cron: it.cron, config: it.config, enabled: !it.enabled }));
    if (a === "del") { if (!confirm(`Slet rutinen “${it.name}”?`)) return; await act(() => automations.remove(id), "Slettet"); }
    if (a === "hook") {
      if (it.config?.webhook && !confirm("Lav en ny adresse? Den gamle holder op med at virke.")) return;
      const r = await act(() => automations.webhook(id));
      if (r?.url) { showHook(b.closest(".rt-row"), r.url); return; }
    }
    if (a === "unhook") { if (!confirm("Slå webhook'en fra? Adressen holder op med at virke.")) return; await act(() => automations.dropWebhook(id), "Webhook slået fra"); }
    serverPart();
  }));
}

/** Adressen vises én gang (serveren gemmer kun en hash af den). */
export function hookHTML(url) {
  return `<div class="rt-hook" role="status"><b>Webhook-adresse – gem den nu, den vises kun én gang</b>
    <code class="rt-hook-url">${esc(url)}</code>
    <span class="sub">Send en POST (gerne med JSON) hertil fra fx Zapier, Make, n8n, Shopify eller en formular, så kører rutinen. Det, der sendes med, bruges som data – aldrig som instruktioner.</span>
    <div class="row"><button class="btn sm" type="button" data-hook-copy>Kopiér</button></div></div>`;
}
function showHook(rowEl, url) {
  if (!rowEl) return;
  rowEl.querySelector(".rt-hook")?.remove();
  rowEl.querySelector(".body").insertAdjacentHTML("beforeend", hookHTML(url));
  rowEl.querySelector("[data-hook-copy]").onclick = async () => {
    try { await navigator.clipboard.writeText(url); toast("Adressen er kopieret"); } catch { toast("Markér og kopiér adressen"); }
  };
}

function row(a) {
  const st = a.last_status === "ok" ? "ok" : a.last_status === "error" ? "bad" : "";
  return `<div class="item rt-row ${a.enabled ? "" : "off"}">
    <span class="st-light ${st}" style="margin-top:7px"></span>
    <div class="body"><b>${esc(a.name)}</b>
      <div class="sub">${esc(KIND_LABEL[a.kind] || a.kind)} · ${esc(describeCron(a.cron))}${a.config?.webhook ? " · kan startes udefra" : ""}${a.when_text || a.config?.when ? ` · kun hvis ${esc(a.when_text || describeWhen(a.config.when))}` : ""}${a.enabled ? "" : " · sat på pause"}</div>
      ${a.last_output ? `<details><summary class="sub">Seneste: ${a.last_run_at ? esc(new Date(a.last_run_at).toLocaleString("da-DK", { dateStyle: "short", timeStyle: "short" })) : ""}</summary><div class="job-result">${esc(a.last_output.slice(0, 1500))}</div></details>` : ""}
    </div>
    <div class="job-side">
      <button class="btn sub sm" data-rt="run" data-id="${a.id}" type="button">Kør nu</button>
      <button class="btn ghost sm" data-rt="toggle" data-id="${a.id}" type="button">${a.enabled ? "Pause" : "Genoptag"}</button>
      <button class="btn ghost sm" data-rt="hook" data-id="${a.id}" type="button">${a.config?.webhook ? "Ny webhook" : "Webhook"}</button>
      ${a.config?.webhook ? `<button class="btn ghost sm" data-rt="unhook" data-id="${a.id}" type="button">Slå webhook fra</button>` : ""}
      <button class="btn ghost sm" data-rt="del" data-id="${a.id}" type="button" aria-label="Slet">Slet</button>
    </div></div>`;
}
