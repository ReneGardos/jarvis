// Indstillinger → "AI-modeller": overblik over gatewayen (udbydere, helbred, hvilende modeller, pris-politik).
// Modelvalget sker automatisk på serveren – her er intet, man SKAL vælge.
import { CHAT_API, esc } from "./core.js";
import { headline, loadGateway, policyText, providerRows, routingRows } from "./ai-center.js";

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

export function wireAiCenter(slot) {
  const draw = async () => {
    slot.innerHTML = aiCenterHTML(null);
    const res = await loadGateway(CHAT_API);
    if (!slot.isConnected) return;
    slot.innerHTML = aiCenterHTML(res);
    slot.querySelector("#aiCenterReload")?.addEventListener("click", draw);
  };
  draw();
}
