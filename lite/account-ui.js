// Konto: log ind / opret konto på Jarvis-serveren. Appen virker fuldt uden konto (alt gemmes på enheden);
// kontoen giver server-agenter og senere synkronisering mellem enheder.
import { ic } from "./icons.js";
import { $, $$, esc, save, state, toast } from "./core.js";
import { freshProfile } from "./login-gate.js";
import * as acc from "./account.js";
import { backups, onStatus, restore, status as syncStatus } from "./sync.js";

let host, nav, mode = "login", pending = null, owned = null;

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
    ${owned ? `<div class="warnbox"><b>Enheden bruges af en anden konto</b>
      <div style="margin-top:6px">Du loggede ind som ${esc(owned.name || owned.email)}, men data på denne enhed hører til en anden konto. For at holde jeres Jarvis adskilt skal enheden ryddes først. Det, den anden har synkroniseret, ligger stadig sikkert på serveren.</div>
      <div class="row" style="margin-top:10px"><button class="btn sm" id="accWipe" type="button">Ryd enheden</button><button class="btn ghost sm" id="accWipeNo" type="button">Annullér</button></div></div>` : ""}
    <form class="card" id="accForm" autocomplete="on">
      ${mode === "register" ? `<label>Navn<input name="name" autocomplete="name" maxlength="120"/></label>` : ""}
      <label>E-mail<input name="email" type="email" autocomplete="${mode === "login" ? "username" : "email"}" required/></label>
      <label>Adgangskode<input name="password" type="password" autocomplete="${mode === "login" ? "current-password" : "new-password"}" minlength="${mode === "register" ? 12 : 1}" required/></label>
      ${mode === "register" ? `<div class="muted" style="font-size:12px">Mindst 12 tegn. Nye konti skal godkendes af en administrator, før de kan bruges.</div>` : ""}
      <button class="btn" type="submit" style="margin-top:10px">${mode === "login" ? "Log ind" : "Opret konto"}</button>
      <div id="accErr" class="bad-t" role="alert"></div>
    </form>`;
  $$("[data-mode]", host).forEach((b) => (b.onclick = () => { mode = b.dataset.mode; pending = null; owned = null; renderAccount(host, { go }); }));
  $("#accWipeNo") && ($("#accWipeNo").onclick = () => { owned = null; renderAccount(host, { go }); });
  $("#accWipe") && ($("#accWipe").onclick = async () => {
    if (!confirm("Slet ALT på denne enhed (samtaler, minder, opgaver, indstillinger)? Det kan ikke fortrydes. Data, der allerede er synkroniseret, ligger stadig på serveren under den anden konto.")) return;
    await acc.wipeDevice();
    toast("Enheden er ryddet – log ind igen");
    setTimeout(() => location.reload(), 600);
  });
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
        owned = null;
        freshProfile(user);
        toast(`Logget ind som ${user.email}`);
        import("./app.js").then((m) => m.syncNow({ opened: true })).catch(() => {});
        renderAccount(host, { go });
      } else {
        const r = await acc.register(String(f.get("email")).trim(), String(f.get("password")), String(f.get("name") || "").trim());
        pending = r.message; mode = "login"; renderAccount(host, { go });
      }
    } catch (x) {
      if (x.code === "device_owned") { owned = x.user; return renderAccount(host, { go }); }
      err.textContent = x.message;
    }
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
    <button type="button" class="mm-top side-link" data-go-page="forbindelser"><span class="mm-ic">${ic("key", 22)}</span><span class="mm-tx"><b>Forbindelser</b><small>Mail, bank, kalender, GitHub og Mac</small></span><span class="mm-go">${ic("chevron", 18)}</span></button>
    <div class="card sync-card" id="accSync"></div>
    <div class="card" id="accPush"><div class="muted">Henter…</div></div>
    <div class="row"><button class="btn sub sm" id="toAgents">Server-agenter</button>
      <button class="btn ghost sm" id="accExport">Hent alle mine data</button></div>
    ${u.role !== "super_admin" ? `<div class="card" id="accSeen"><b>Hvem kan se dine data</b><div class="sub muted" style="margin-top:4px">Ejeren af denne Jarvis kan læse det, du gemmer. Hver gang det sker, står det her.</div><div class="sub" id="accSeenList" style="margin-top:6px">Henter…</div></div>` : ""}
    ${acc.isAdmin(u) ? `<div class="card tm-linkcard" id="accUsers"><div class="muted">Henter brugere…</div></div>` : ""}
    ${u.role === "super_admin" ? `<h3>Server og modeller</h3><div class="card" id="accPlatform"><div class="muted">Henter…</div></div>` : ""}
    <h3>Adgangskode</h3>
    <form class="card" id="accPw" autocomplete="on">
      <input type="email" name="username" value="${esc(u.email)}" autocomplete="username" hidden/>
      <label>Nuværende adgangskode<input name="cur" type="password" autocomplete="current-password" required/></label>
      <label>Ny adgangskode<input name="new" type="password" autocomplete="new-password" minlength="12" required/></label>
      <div class="muted" style="font-size:12px">Mindst 12 tegn. Du bliver logget ud på alle enheder og skal logge ind igen.</div>
      <button class="btn sub sm" type="submit" style="margin-top:10px">Skift adgangskode</button>
      <div class="bad-t" id="accPwErr" role="alert"></div>
    </form>`;
  $("#accPw").onsubmit = async (e) => {
    e.preventDefault();
    const f = new FormData(e.target), btn = e.target.querySelector("[type=submit]");
    btn.disabled = true;
    try {
      await acc.api("/api/auth/password", { method: "POST", body: { current_password: String(f.get("cur")), new_password: String(f.get("new")) } });
      acc.forget(); toast("Adgangskoden er skiftet – log ind igen", 4000); mode = "login"; renderAccount(host, { go: nav });
    } catch (x) { $("#accPwErr").textContent = x.message; btn.disabled = false; }
  };
  $("#accOut").onclick = async () => { await acc.logout(); toast("Logget ud"); renderAccount(host, { go: nav }); };
  $("#toAgents").onclick = () => nav("agents");
  $("#accExport").onclick = async (e) => {
    e.target.disabled = true;
    try {
      const data = await acc.api("/api/auth/export");
      const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
      const a = Object.assign(document.createElement("a"), { href: url, download: `jarvis-data-${new Date().toISOString().slice(0, 10)}.json` });
      document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 2000);
      toast("Dine data er hentet");
    } catch (x) { toast(x.message, 5000); }
    e.target.disabled = false;
  };
  // Sikkerhedskopier: vises kun, når serveren har noget, der mangler på denne enhed
  let bakHtml = "";
  const drawBak = async () => {
    try {
      const b = await backups({ api: acc.api, state });
      bakHtml = b.length ? `<div class="acc-bak"><b>Kan gendannes</b><div class="sub">Meget forsvandt på én gang, så serveren gemte en kopi (slettes efter ca. 30 dage).</div>
        ${b.map((x) => `<div class="acc-bakr"><span>${esc(x.navn)}: ${x.antal} <small class="muted">${esc(new Date(x.dato).toLocaleDateString("da-DK", { day: "numeric", month: "short" }))}</small></span><button class="btn sub sm" type="button" data-bak="${esc(x.name)}">Gendan</button></div>`).join("")}
        <button class="btn ghost sm" type="button" data-bakdel>Slet kopierne</button></div>` : "";
    } catch { bakHtml = ""; }
    const el = $("#accBak"); if (el) el.innerHTML = bakHtml;
  };
  $("#accSync")?.addEventListener("click", async (e) => {
    const g = e.target.closest("[data-bak]"), d = e.target.closest("[data-bakdel]");
    try {
      if (g) { g.disabled = true; const n = await restore(g.dataset.bak, { api: acc.api, state, save }); toast(n ? `${n} gendannet` : "Alt er her allerede"); await drawBak(); }
      if (d && confirm("Slet sikkerhedskopierne på serveren? Så kan det slettede ikke gendannes.")) { await acc.api("/api/sync/backups", { method: "DELETE" }); await drawBak(); }
    } catch (x) { toast(x.message, 5000); }
  });
  const drawSync = (st) => {
    const el = $("#accSync"); if (!el) return;
    const when = st.last ? new Date(st.last).toLocaleString("da-DK", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "aldrig";
    el.innerHTML = `<div class="row" style="justify-content:space-between"><div><b>Synkronisering</b>
      <div class="sub">${st.running ? "Synkroniserer…" : `Senest: ${esc(when)}`}${st.conflicts ? ` · ${st.conflicts} ændring(er) begge steder – den nyeste er beholdt` : ""}</div>
      ${st.error ? `<div class="sub bad-t">${esc(st.error)}</div>` : ""}
      ${st.skipped?.length ? `<div class="sub bad-t">For stor til at synkronisere: ${esc(st.skipped.join(", "))}</div>` : ""}</div>
      <button class="btn sub sm" id="syncNow" ${st.running ? "disabled" : ""}>Synkronisér nu</button></div>
      <div class="muted" style="font-size:12px;margin-top:6px">Opgaver, samtaler, viden, minder, firma og projekter følger med mellem dine enheder. Billeder i samtaler bliver på den enhed, de er taget på.</div>
      <div id="accBak">${bakHtml}</div>`;
    $("#syncNow").onclick = async () => { const { syncNow } = await import("./app.js"); syncNow(); };
  };
  drawSync(syncStatus);
  drawBak();
  drawPush();
  const off = onStatus((st) => { if (!$("#accSync")) return off(); drawSync(st); });
  let fresh = null;
  try { fresh = await acc.refreshMe(); if (fresh.role !== u.role) return renderAccount(host, { go: nav }); }
  catch (e) { if (e.status === 401 || e.status === 403) { toast(e.message); return renderAccount(host, { go: nav }); } }
  if (acc.isAdmin(u)) import("./admin-users.js").then((m) => $("#accUsers") && m.usersCard($("#accUsers"), nav));
  if (u.role === "super_admin") loadPlatform();
  else acc.dataAccess().then((rows) => {
    const el = $("#accSeenList"); if (!el) return;
    el.textContent = rows.length ? "Set af ejeren: " + rows.slice(0, 10).map((r) => new Date(r.at).toLocaleString("da-DK", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })).join(", ") : "Ejeren har ikke set dine data.";
  }).catch(() => { const el = $("#accSeenList"); if (el) el.textContent = ""; });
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

async function drawPush() {
  const el = $("#accPush");
  if (!el) return;
  const push = await import("./push.js");
  const sup = push.support();
  let sub = null, st = null;
  try { sub = await push.currentSubscription(); st = await push.serverStatus(); } catch {}
  const on = !!sub;
  el.innerHTML = `<div class="row" style="justify-content:space-between"><div><b>Notifikationer</b>
      <div class="sub">${on ? "Slået til på denne enhed" : sup.ok ? "Slået fra på denne enhed" : esc(sup.why)}${st?.devices?.length ? ` · ${st.devices.length} enhed(er) i alt` : ""}</div></div>
      ${sup.ok ? `<button class="btn ${on ? "ghost" : ""} sm" id="pushToggle">${on ? "Slå fra" : "Slå til"}</button>` : ""}</div>
    ${on && st ? `<div class="push-prefs">
      <label><input type="checkbox" id="pBrief" ${st.brief ? "checked" : ""}> Morgenbrief (kl. 6–7, kun når der er noget)</label>
      <label><input type="checkbox" id="pRem" ${st.reminders ? "checked" : ""}> Påmindelser når en opgaves frist er nået</label>
      <button class="btn sub sm" id="pushTest">Send en test</button></div>` : ""}
    <div class="muted" style="font-size:12px;margin-top:6px">Påmindelser sendes ca. hvert kvarter, når serverens tidsstyring er sat op – ellers én gang i døgnet.</div>`;
  $("#pushToggle")?.addEventListener("click", async (e) => {
    e.target.disabled = true;
    try { on ? await push.disable() : await push.enable(); toast(on ? "Notifikationer slået fra" : "Notifikationer slået til"); }
    catch (x) { toast(x.message, 6000); }
    drawPush();
  });
  $("#pushTest")?.addEventListener("click", async () => { try { const r = await push.test(); toast(`Sendt til ${r.ok} af ${r.devices} enhed(er)`); } catch (x) { toast(x.message, 5000); } });
  $("#pBrief")?.addEventListener("change", (e) => push.prefs({ brief: e.target.checked }).catch((x) => toast(x.message)));
  $("#pRem")?.addEventListener("change", (e) => push.prefs({ reminders: e.target.checked }).catch((x) => toast(x.message)));
}
