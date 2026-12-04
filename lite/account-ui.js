// Konto: log ind / opret konto på Jarvis-serveren. Appen virker fuldt uden konto (alt gemmes på enheden);
// kontoen giver server-agenter og senere synkronisering mellem enheder.
import { $, $$, esc, toast } from "./core.js";
import * as acc from "./account.js";

let host, nav, mode = "login", pending = null;

export function renderAccount(mount, { go }) {
  host = mount; nav = go;
  const u = acc.cachedUser();
  if (acc.isConnected() && u) return signedIn(u);
  const url = acc.backendUrl();
  host.innerHTML = `
    <h2>Konto</h2>
    <p class="muted">Uden konto virker alt som før, og dine data bliver på denne enhed. Med en konto kan agenter arbejde på serveren.</p>
    <div class="card">
      <label>Serveradresse<input id="accUrl" type="url" inputmode="url" placeholder="https://…vercel.app" value="${esc(url)}" autocomplete="off"/></label>
      <div class="row" style="margin-top:8px"><button class="btn sub sm" id="accTest" type="button">Tjek forbindelse</button><span id="accHealth" class="muted"></span></div>
    </div>
    <div class="segment"><button data-mode="login" class="${mode === "login" ? "on" : ""}">Log ind</button><button data-mode="register" class="${mode === "register" ? "on" : ""}">Opret konto</button></div>
    ${pending ? `<div class="okbox">${esc(pending)}</div>` : ""}
    <form class="card" id="accForm" autocomplete="on">
      ${mode === "register" ? `<label>Navn<input name="name" autocomplete="name" maxlength="120"/></label>` : ""}
      <label>E-mail<input name="email" type="email" autocomplete="${mode === "login" ? "username" : "email"}" required/></label>
      <label>Adgangskode<input name="password" type="password" autocomplete="${mode === "login" ? "current-password" : "new-password"}" minlength="${mode === "register" ? 12 : 1}" required/></label>
      ${mode === "register" ? `<div class="muted" style="font-size:12px">Mindst 12 tegn. Nye konti skal godkendes af en administrator, før de kan bruges.</div>` : ""}
      <button class="btn" type="submit" style="margin-top:10px">${mode === "login" ? "Log ind" : "Opret konto"}</button>
      <div id="accErr" class="bad-t" role="alert"></div>
    </form>`;
  $$("[data-mode]", host).forEach((b) => (b.onclick = () => { mode = b.dataset.mode; pending = null; renderAccount(host, { go }); }));
  $("#accTest").onclick = async () => {
    const el = $("#accHealth");
    try { const base = acc.setBackendUrl($("#accUrl").value); el.textContent = "Tjekker…"; await acc.health(base); el.textContent = "Serveren svarer"; el.className = "ok-t"; }
    catch (e) { el.textContent = e.message; el.className = "bad-t"; }
  };
  $("#accForm").onsubmit = async (e) => {
    e.preventDefault();
    const f = new FormData(e.target), err = $("#accErr"), btn = e.target.querySelector("button[type=submit]");
    err.textContent = "";
    try { acc.setBackendUrl($("#accUrl").value); } catch (x) { err.textContent = x.message; return; }
    if (!acc.backendUrl()) { err.textContent = "Angiv serveradressen først."; return; }
    btn.disabled = true;
    try {
      if (mode === "login") {
        const user = await acc.login(String(f.get("email")).trim(), String(f.get("password")));
        toast(`Logget ind som ${user.email}`);
        renderAccount(host, { go });
      } else {
        const r = await acc.register(String(f.get("email")).trim(), String(f.get("password")), String(f.get("name") || "").trim());
        pending = r.message; mode = "login"; renderAccount(host, { go });
      }
    } catch (x) { err.textContent = x.message; }
    finally { btn.disabled = false; }
  };
}

async function signedIn(u) {
  host.innerHTML = `
    <h2>Konto</h2>
    <div class="card">
      <div class="row" style="justify-content:space-between">
        <div><b>${esc(u.name || u.email)}</b><div class="muted">${esc(u.email)} · ${esc(acc.ROLE_LABEL[u.role] || u.role)}</div></div>
        <button class="btn ghost sm" id="accOut">Log ud</button>
      </div>
      <div class="muted" style="font-size:12px;margin-top:8px">Server: ${esc(acc.backendUrl())}</div>
    </div>
    <div class="row"><button class="btn sub sm" id="toAgents">Server-agenter</button></div>
    ${u.role === "super_admin" ? `<h3>Server og modeller</h3><div class="card" id="accPlatform"><div class="muted">Henter…</div></div>` : ""}
    ${acc.isAdmin(u) ? `<h3>Konti der venter på godkendelse</h3><div class="card" style="padding:4px 16px" id="accPending"><div class="muted" style="padding:12px 0">Henter…</div></div>` : ""}`;
  $("#accOut").onclick = async () => { await acc.logout(); toast("Logget ud"); renderAccount(host, { go: nav }); };
  $("#toAgents").onclick = () => nav("agents");
  try { const fresh = await acc.refreshMe(); if (fresh.role !== u.role) return renderAccount(host, { go: nav }); }
  catch (e) { if (e.status === 401 || e.status === 403) { toast(e.message); return renderAccount(host, { go: nav }); } }
  if (acc.isAdmin(u)) loadPending();
  if (u.role === "super_admin") loadPlatform();
}

async function loadPlatform() {
  const el = $("#accPlatform");
  if (!el) return;
  let health, models, secrets;
  try { [health, models, secrets] = await Promise.all([acc.health(), acc.platform.models(), acc.platform.secrets()]); }
  catch (e) { el.innerHTML = `<div class="warnbox">${esc(e.message)}</div>`; return; }
  const have = new Map(secrets.map((x) => [x.name, x]));
  const usable = models.models.filter((m) => m.enabled && m.available);
  el.innerHTML = `
    <div class="readouts" style="margin-bottom:12px">
      <div><dt>Database</dt><dd class="${health.database ? "ok-t" : "bad-t"}">${health.database ? "Forbundet" : "Fejl"}</dd></div>
      <div><dt>Modeller klar</dt><dd class="${usable.length ? "ok-t" : "bad-t"}">${usable.length}</dd></div>
    </div>
    ${usable.length ? "" : `<div class="warnbox">Ingen AI-model er klar, så server-agenterne kan ikke svare endnu. Indtast en nøgle herunder.</div>`}
    <div class="sub">Nøgler</div>
    ${acc.KEY_PROVIDERS.map(([name, label, prefix]) => `<form class="keyrow" data-key="${name}">
      <b>${label}</b>
      ${have.has(name) ? `<span class="muted">${esc(have.get(name).masked)}</span><button class="btn ghost sm" type="button" data-del="${name}">Fjern</button>`
        : `<input type="password" name="value" placeholder="${prefix}…" autocomplete="off" spellcheck="false" minlength="8" required aria-label="${label}-nøgle"><button class="btn sm" type="submit">Gem</button>`}
    </form>`).join("")}
    <div class="muted" style="font-size:12px;margin:4px 0 12px">Nøglen krypteres på serveren og kan ikke læses igen herfra.</div>
    <div class="sub">Modeller</div>
    ${models.models.filter((m) => m.enabled).map((m) => `<div class="item"><span class="st-light ${m.available ? "ok" : ""}" style="margin-top:7px"></span>
      <div class="body"><b>${esc(m.model)}</b><div class="sub">${esc(m.provider)} · ${esc(m.tier)}${m.available ? "" : " · mangler nøgle eller forbindelse"}</div><div class="sub" id="mt-${m.id}"></div></div>
      ${m.available ? `<button class="btn sub sm" data-test="${m.id}">Test</button>` : ""}</div>`).join("") || `<div class="empty">Ingen modeller slået til.</div>`}`;
  el.querySelectorAll("form.keyrow").forEach((f) => (f.onsubmit = async (e) => {
    e.preventDefault();
    const v = f.querySelector("input").value.trim();
    try { const r = await acc.platform.setSecret(f.dataset.key, v); toast(`Nøgle gemt – ${r.models_enabled} model(ler) slået til`); loadPlatform(); }
    catch (x) { toast(x.message, 5000); }
  }));
  el.querySelectorAll("[data-del]").forEach((b) => (b.onclick = async () => {
    if (!confirm("Fjern nøglen? Modeller der bruger den, slås fra.")) return;
    try { await acc.platform.deleteSecret(b.dataset.del); toast("Nøgle fjernet"); loadPlatform(); } catch (x) { toast(x.message, 5000); }
  }));
  el.querySelectorAll("[data-test]").forEach((b) => (b.onclick = async () => {
    const out = $(`#mt-${b.dataset.test}`); b.disabled = true; out.textContent = "Tester…";
    try {
      const r = await acc.platform.testModel(+b.dataset.test);
      out.innerHTML = r.ok ? `<span class="ok-t">Svarer (${r.ms} ms)</span>` : `<span class="bad-t">${esc(r.error)}</span>`;
    } catch (x) { out.innerHTML = `<span class="bad-t">${esc(x.message)}</span>`; }
    b.disabled = false;
  }));
}

async function loadPending() {
  const el = $("#accPending");
  if (!el) return;
  try {
    const list = await acc.admin.users("pending");
    el.innerHTML = list.length ? list.map((p) => `<div class="item"><div class="body"><b>${esc(p.name || p.email)}</b><div class="sub">${esc(p.email)}</div></div>
      <button class="btn sm" data-ok="${p.id}">Godkend</button><button class="btn ghost sm" data-no="${p.id}">Afvis</button></div>`).join("")
      : `<div class="empty">Ingen venter.</div>`;
    $$("[data-ok]", el).forEach((b) => (b.onclick = () => decide(+b.dataset.ok, "active")));
    $$("[data-no]", el).forEach((b) => (b.onclick = () => decide(+b.dataset.no, "suspended")));
  } catch (e) { el.innerHTML = `<div class="warnbox">${esc(e.message)}</div>`; }
}

async function decide(id, status) {
  try { await acc.admin.setStatus(id, status); toast(status === "active" ? "Konto godkendt" : "Konto afvist"); loadPending(); }
  catch (e) { toast(e.message, 5000); }
}
