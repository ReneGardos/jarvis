// Brugerstyring: ejeren (René) kan oprette andre brugere og tildele dem
// netop de AI-funktioner og assistenter, de må bruge. Alt gemmes lokalt på enheden.
import { $, $$, AGENTS, ALL_TOOLS, TOOL_LABELS, activeUser, esc, isOwner, save, state, switchUser, toast, uid, userLabel } from "./core.js";

let host, editing = null; // editing: bruger-objekt under redigering, "new", eller null

export function renderUsers(mount) {
  host = mount;
  const cur = activeUser();
  host.innerHTML = `
    <h2>Brugere</h2>
    <div class="card">
      <div class="row" style="justify-content:space-between;align-items:center">
        <div><div class="muted" style="font-size:12px">Aktiv bruger</div>
          <b style="font-size:16px">${esc(userLabel())}</b>
          ${cur ? (cur.admin ? `<span class="badge acc">admin</span>` : `<span class="badge">begrænset</span>`) : `<span class="badge ok">ejer</span>`}</div>
        ${cur ? `<button class="btn sub sm" id="toOwner">Skift til ejer</button>` : ""}
      </div>
    </div>
    ${isOwner() ? admin() : `<div class="warnbox">Kun ejeren eller en admin kan oprette og styre brugere. Åbn drawer-menuen (☰) og skift til ejer-profilen først.</div>`}`;

  $("#toOwner") && ($("#toOwner").onclick = () => trySwitch(null));
  if (!isOwner()) return;
  wire();
}

function admin() {
  if (editing) return form();
  const pin = state.settings.ownerPin || "";
  return `
    <div class="row" style="justify-content:space-between;align-items:center;margin:4px 0 8px">
      <h3 style="margin:0">Brugere (${state.users.length})</h3>
      <button class="btn sm" id="uNew">＋ Ny bruger</button>
    </div>
    <div class="card" style="padding:6px 14px">
      ${state.users.length ? state.users.map(userRow).join("") : `<div class="empty">Ingen brugere endnu. Opret fx en medarbejder med adgang til rengørings-funktionerne.</div>`}
    </div>
    <h3>Sikkerhed</h3>
    <div class="card">
      <label>Ejer-PIN (valgfri) – kræves for at skifte tilbage til ejer/admin
        <input id="ownerPin" type="text" inputmode="numeric" maxlength="8" value="${esc(pin)}" placeholder="fx 1234" /></label>
      <div class="row" style="margin-top:10px"><button class="btn sub sm" id="savePin">Gem PIN</button>${pin ? `<button class="btn ghost sm" id="clrPin">Fjern PIN</button>` : ""}</div>
      <div class="muted" style="font-size:11.5px;margin-top:8px">Brugere og rettigheder gemmes kun på denne enhed. Rigtige konti med login på tværs af enheder kræver, at server-delen tændes.</div>
    </div>`;
}

function userRow(u) {
  const active = state.settings.activeUser === u.id;
  const n = u.admin ? "fuld adgang" : `${(u.tools || []).length} funktioner · ${(u.agents || []).length} assistenter`;
  return `<div class="item">
    <div class="body"><b>${esc(u.name)}</b> ${u.admin ? `<span class="badge acc">admin</span>` : ""} ${active ? `<span class="badge ok">aktiv</span>` : ""}
      <div class="sub">${esc(u.role || "bruger")} · ${n}</div></div>
    <button class="btn ghost sm" data-switch="${u.id}">Skift til</button>
    <button class="x" data-edit="${u.id}" title="Rediger">✎</button>
    <button class="x" data-del="${u.id}" title="Slet">✕</button></div>`;
}

function form() {
  const u = editing === "new"
    ? { id: "", name: "", role: "", admin: false, tools: [], agents: ["personal"], pin: "" }
    : editing;
  const toolBox = ALL_TOOLS.map((id) => `<label class="pick"><input type="checkbox" data-tool="${id}" ${(u.tools || []).includes(id) ? "checked" : ""} /> ${esc(TOOL_LABELS[id])}</label>`).join("");
  const agentBox = Object.entries(AGENTS).map(([k, a]) => `<label class="pick"><input type="checkbox" data-agent="${k}" ${(u.agents || []).includes(k) ? "checked" : ""} /> ${esc(a.name)}</label>`).join("");
  return `
    <h3>${editing === "new" ? "Ny bruger" : "Rediger bruger"}</h3>
    <div class="card">
      <div class="grid2"><label>Navn<input id="uName" value="${esc(u.name)}" placeholder="fx Mette (rengøring)" /></label>
        <label>Rolle<input id="uRole" value="${esc(u.role || "")}" placeholder="fx medarbejder" /></label></div>
      <label class="pick" style="margin-top:12px;font-size:14px"><input type="checkbox" id="uAdmin" ${u.admin ? "checked" : ""} /> <b>Admin – fuld adgang til alt</b></label>
      <div id="perms" style="${u.admin ? "opacity:.4;pointer-events:none" : ""}">
        <h3 style="margin-top:16px">Funktioner brugeren må bruge</h3>
        <div class="row" style="gap:8px;margin-bottom:8px"><button class="btn ghost sm" id="allTools" type="button">Vælg alle</button><button class="btn ghost sm" id="noTools" type="button">Ryd</button></div>
        <div class="picks">${toolBox}</div>
        <h3 style="margin-top:16px">Assistenter</h3>
        <div class="picks">${agentBox}</div>
      </div>
      <div class="row" style="margin-top:16px"><button class="btn" id="uSave">Gem bruger</button><button class="btn ghost" id="uCancel">Annullér</button></div>
    </div>`;
}

function wire() {
  // Opret / rediger / slet
  $("#uNew") && ($("#uNew").onclick = () => { editing = "new"; renderUsers(host); });
  $$("[data-edit]").forEach((b) => b.onclick = () => { editing = state.users.find((u) => u.id === b.dataset.edit); renderUsers(host); });
  $$("[data-del]").forEach((b) => b.onclick = () => {
    if (!confirm("Slet denne bruger?")) return;
    state.users = state.users.filter((u) => u.id !== b.dataset.del);
    if (state.settings.activeUser === b.dataset.del) switchUser(null);
    save("users"); editing = null; renderUsers(host);
  });
  $$("[data-switch]").forEach((b) => b.onclick = () => trySwitch(b.dataset.switch));

  // PIN
  $("#savePin") && ($("#savePin").onclick = () => { state.settings.ownerPin = ($("#ownerPin").value || "").trim(); save("settings"); toast("PIN gemt"); renderUsers(host); });
  $("#clrPin") && ($("#clrPin").onclick = () => { state.settings.ownerPin = ""; save("settings"); toast("PIN fjernet"); renderUsers(host); });

  // Form
  const admEl = $("#uAdmin");
  admEl && (admEl.onchange = () => { const p = $("#perms"); p.style.opacity = admEl.checked ? ".4" : ""; p.style.pointerEvents = admEl.checked ? "none" : ""; });
  $("#allTools") && ($("#allTools").onclick = () => $$("[data-tool]").forEach((c) => c.checked = true));
  $("#noTools") && ($("#noTools").onclick = () => $$("[data-tool]").forEach((c) => c.checked = false));
  $("#uCancel") && ($("#uCancel").onclick = () => { editing = null; renderUsers(host); });
  $("#uSave") && ($("#uSave").onclick = () => {
    const name = ($("#uName").value || "").trim();
    if (!name) return toast("Skriv et navn");
    const admin = $("#uAdmin").checked;
    const tools = admin ? [] : $$("[data-tool]").filter((c) => c.checked).map((c) => c.dataset.tool);
    const agents = admin ? Object.keys(AGENTS) : $$("[data-agent]").filter((c) => c.checked).map((c) => c.dataset.agent);
    if (editing === "new") {
      state.users.unshift({ id: uid(), name, role: ($("#uRole").value || "").trim(), admin, tools, agents, createdAt: Date.now() });
    } else {
      Object.assign(editing, { name, role: ($("#uRole").value || "").trim(), admin, tools, agents });
    }
    save("users"); editing = null; renderUsers(host); toast("Bruger gemt");
  });
}

// Skift bruger – kræver ejer-PIN hvis man går fra en begrænset bruger op til ejer/admin.
export function trySwitch(id) {
  const target = id ? state.users.find((u) => u.id === id) : null; // null = ejer
  const targetPrivileged = !target || !!target.admin;
  const pin = state.settings.ownerPin || "";
  if (pin && !isOwner() && targetPrivileged) {
    const entered = prompt("Indtast ejer-PIN:");
    if (entered == null) return;
    if (entered.trim() !== pin) return toast("Forkert PIN");
  }
  switchUser(id);
  location.reload(); // enkel og sikker måde at anvende de nye rettigheder overalt
}
