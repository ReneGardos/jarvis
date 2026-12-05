// n8n-workflows: Jarvis starter dine egne n8n-automatiseringer via deres webhook (gemmes krypteret på serveren).
import { $, esc, toast } from "./core.js";
import { api, isConnected } from "./account.js";

export async function renderN8n(host) {
  if (!host) return;
  if (!isConnected()) { host.innerHTML = ""; return; }
  let list = [];
  try { list = await api("/api/n8n/workflows"); } catch { host.innerHTML = ""; return; }
  host.innerHTML = `<div class="card"><h3 style="margin-top:0">n8n-workflows</h3>
    <p class="muted" style="font-size:12.5px">Byg automatiseringer i n8n (fx "ny kunde → opret i regnskab + send velkomstmail"), og lad Jarvis starte dem. Indsæt workflowets <b>Production URL</b> fra Webhook-noden. Adressen gemmes krypteret og vises kun forkortet.</p>
    <div id="n8nRows">${list.map((w, i) => row(w, i)).join("")}</div>
    <div class="row" style="gap:6px;margin-top:8px"><button class="btn sub sm" id="n8nAdd" type="button">＋ Tilføj workflow</button><button class="btn sm" id="n8nSave" type="button">Gem</button></div>
    <p class="muted" style="font-size:12px">I chatten: "start n8n-workflowet Ny kunde med navn Byg ApS". Jarvis spørger før den kører.</p></div>`;
  $("#n8nAdd").onclick = () => $("#n8nRows").insertAdjacentHTML("beforeend", row({ name: "", url: "", beskrivelse: "" }, Date.now()));
  $("#n8nRows").onclick = (e) => { const d = e.target.closest("[data-rm]"); if (d) d.closest(".n8n-row").remove(); };
  $("#n8nSave").onclick = async () => {
    const workflows = [...host.querySelectorAll(".n8n-row")].map((r) => ({ name: r.querySelector("[data-k=name]").value.trim(), url: r.querySelector("[data-k=url]").value.trim(), beskrivelse: r.querySelector("[data-k=beskrivelse]").value.trim() })).filter((w) => w.name);
    try { await api("/api/n8n/workflows", { method: "PUT", body: { workflows } }); toast("Gemt"); renderN8n(host); } catch (e) { toast(e.message, 5000); }
  };
}
const row = (w, i) => `<div class="n8n-row" data-i="${i}"><input data-k="name" placeholder="Navn, fx Ny kunde" value="${esc(w.name)}"/>
  <input data-k="url" placeholder="https://…/webhook/…" value="${esc(w.url)}" inputmode="url"/><input data-k="beskrivelse" placeholder="Hvad gør den? (valgfri)" value="${esc(w.beskrivelse || "")}"/>
  <button class="btn ghost sm" data-rm type="button" aria-label="Fjern">✕</button></div>`;
