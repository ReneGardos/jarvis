// Indstillinger → "AI-modeller": overblik over gatewayen (udbydere, helbred, hvilende modeller, pris-politik).
// Modelvalget sker automatisk på serveren – her er intet, man SKAL vælge.
import { CHAT_API, esc } from "./core.js";
import { agentKeyRows, headline, loadGateway, policyText, providerRows, routingRows, usageRows, usageText } from "./ai-center.js";
import { api, isConnected } from "./account.js";

const FAIL = { old: "Serveren er ikke opdateret til den nye AI-gateway endnu – chatten virker som før.",
  offline: "Kunne ikke nå AI-serveren lige nu.", error: "AI-serveren svarede med en fejl." };

export function aiCenterHTML(res) {
  const head = `<h3 style="margin-top:0">AI-modeller</h3>
    <p class="muted" style="font-size:12.5px;margin-top:0">Jarvis vælger selv den bedste ledige model til hver opgave og skifter stille, hvis én har nået sit loft eller fejler. Samtalen følger med.</p>`;
  if (!res) return `<div class="card ai-center" id="aiCenter">${head}<p class="muted" style="font-size:13px">Henter status…</p></div>`;
  if (!res.ok) return `<div class="card ai-center" id="aiCenter">${head}<p class="own-state bad">${esc(FAIL[res.reason] || FAIL.error)}</p>
    <div class="row"><button class="btn ghost sm" id="aiCenterReload" type="button">Prøv igen</button></div></div>`;
  const h = headline(res.state), tone = { ok: "ok", wait: "bad", off: "" };
  return `<div class="card ai-center" id="aiCenter">${head}
    <p class="own-state ${tone[h.tone]}">${esc(h.text)}</p>
    <ul class="ai-list">${providerRows(res.state).map((r) => `<li class="ai-row" data-provider="${esc(r.id)}" data-tone="${r.tone}">
      <span class="ai-dot ${r.tone}"></span><span class="ai-main"><b>${esc(r.name)}</b><span class="muted">${esc(r.detail)}</span></span>
      <span class="ai-status">${esc(r.status)}</span></li>`).join("")}</ul>
    <details class="ai-route"><summary class="muted" style="font-size:12.5px">Hvem svarer lige nu?</summary>
      <ul class="ai-list">${routingRows(res.state).map((r) => `<li class="ai-row"><span class="ai-main"><b>${esc(r.label)}</b></span><span class="ai-status">${esc(r.text)}</span></li>`).join("")}</ul></details>
    <p class="muted ai-policy" style="font-size:12px;margin:8px 0">${esc(policyText(res.state.policy))} Gratis-status sidst tjekket ${esc(res.state.checked || "")}.</p>
    <div class="row"><button class="btn ghost sm" id="aiCenterReload" type="button">Opdatér</button></div></div>`;
}

/** Agenterne på serveren: hvilke gratis udbydere har en nøgle, og hvad er brugt de sidste 30 dage. Tom, hvis der ikke er data. */
export function agentsHTML(agents) {
  if (!agents?.models) return "";
  const use = usageRows(agents.usage || [], agents.models);
  return `<div class="ai-agents" id="aiAgents"><h4 class="ai-sub">Agenterne på serveren</h4>
    <ul class="ai-list">${agentKeyRows(agents.models).map((r) => `<li class="ai-row" data-key="${esc(r.id)}" data-tone="${r.tone}">
      <span class="ai-dot ${r.tone}"></span><span class="ai-main"><b>${esc(r.name)}</b><span class="muted">${esc(r.detail)}</span></span>
      <span class="ai-status">${esc(r.status)}</span></li>`).join("")}</ul>
    <h4 class="ai-sub">Forbrug de sidste 30 dage</h4>
    ${use.length ? `<ul class="ai-list">${use.map((r) => `<li class="ai-row"><span class="ai-main"><b>${esc(r.name)}</b></span><span class="ai-status">${esc(usageText(r))}</span></li>`).join("")}</ul>`
      : `<p class="muted" style="font-size:12.5px;margin:4px 0">Agenterne har ikke brugt AI de sidste 30 dage.</p>`}</div>`;
}

async function loadAgents() {
  if (!isConnected()) return null;
  try {
    const [m, u] = await Promise.all([api("/api/models"), api("/api/models/usage?days=30").catch(() => [])]);
    return m?.models ? { models: m.models, usage: Array.isArray(u) ? u : [] } : null;
  } catch { return null; }
}

export function wireAiCenter(slot) {
  const draw = async () => {
    slot.innerHTML = aiCenterHTML(null);
    const [res, agents] = await Promise.all([loadGateway(CHAT_API), loadAgents()]);
    if (!slot.isConnected) return;
    slot.innerHTML = aiCenterHTML(res);
    const box = slot.querySelector("#aiCenter"), extra = agentsHTML(agents);
    if (box && extra) (box.querySelector(".ai-policy") || box.lastElementChild).insertAdjacentHTML("beforebegin", extra);
    slot.querySelector("#aiCenterReload")?.addEventListener("click", draw);
  };
  draw();
}
