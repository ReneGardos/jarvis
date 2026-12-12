// Kortet "Forbindelser" øverst i Indstillinger: mail, GitHub og Mac med status og ét tryk for at forbinde.
import { $, esc, toast } from "./core.js";
import { cachedUser, devices, isConnected, mail } from "./account.js";
import { connectionRows } from "./connections.js";
import { githubStatus, startGithubConnect } from "./github-connect.js";
import { api, platform } from "./account.js";
import { accountReturn, addButtons, groupAccounts, serviceTiles } from "./accounts.js";
import { MAIL_PROVIDERS } from "./hub.js";

let waitingGh = false;
let lastGh = null;
let lastGo = () => {};
let devRow = null;           // GitHub til Jarvis' egen kode (Udvikling) – vises i GitHub-kortet

function drawDev(root) {
  const el = root?.querySelector("[data-gh-dev]");
  if (!el) return false;
  if (!devRow) { el.hidden = true; return true; }
  const a = devRow.action || {};
  el.hidden = false;
  el.innerHTML = `<span class="st-light ${LIGHT[devRow.state] || ""}" aria-hidden="true"></span>
    <div class="conn-body"><b>Jarvis' egen kode</b><small class="muted">${esc(devRow.detail)}</small></div>
    ${a.kind === "link" ? `<a class="btn ghost sm" href="${esc(a.url || "#")}" target="_blank" rel="noopener">${esc(a.label)}</a>`
      : `<button class="btn ghost sm" type="button" data-gh-devact>${esc(a.label)}</button>`}`;
  const b = el.querySelector("[data-gh-devact]");
  if (b) b.onclick = async () => {
    if (a.kind === "go") return lastGo(a.page);
    b.disabled = true;
    try { await startGithubConnect(lastGh); waitingGh = true; } catch (e) { toast(e.message || "Kunne ikke starte forbindelsen", 6000); b.disabled = false; }
  };
  return true;
}

export function connectionsCardHTML() {
  return `<div class="card conn-card" id="connCard"><h3 style="margin-top:0">Forbindelser</h3>
    <div id="connAccounts"></div>
    <div id="connRows"><div class="muted">Henter…</div></div></div>`;
}

const LIGHT = { ok: "ok", warn: "warn", off: "", unknown: "" };

function rowHTML(r) {
  const a = r.action || {};
  const btn = a.kind === "link"
    ? `<a class="btn sm" href="${esc(a.url || "#")}" target="_blank" rel="noopener">${esc(a.label)}</a>`
    : `<button class="btn sm ${r.state === "ok" ? "ghost" : ""}" type="button" data-conn="${esc(r.id)}">${esc(a.label)}</button>`;
  return `<div class="conn-row" data-row="${esc(r.id)}">
    <span class="st-light ${LIGHT[r.state] || ""}" aria-hidden="true"></span>
    <div class="conn-body"><b>${esc(r.title)}</b><small class="muted">${esc(r.detail)}</small><small class="muted conn-sub">${esc(r.sub)}</small></div>
    <div class="conn-act">${btn}${r.id === "github" && waitingGh && r.state !== "ok" ? `<button class="btn ghost sm" type="button" data-conn="gh-check">Jeg er færdig</button>` : ""}</div></div>`;
}

/** Hent status og tegn rækkerne. Kaldes igen, når man kommer tilbage fra GitHub. */
export async function wireConnections(slot, { go }) {
  lastGo = go;
  const box = slot?.querySelector("#connRows") || $("#connRows");
  if (!box) return;
  if (!isConnected()) {
    box.innerHTML = `<p class="muted" style="margin:0 0 8px">Mail, GitHub og Mac forbindes gennem din Jarvis-server. Log ind først.</p>
      <button class="btn sm" type="button" id="connLogin">Log ind</button>`;
    $("#connLogin").onclick = () => go("account");
    return;
  }
  const owner = cachedUser()?.role === "super_admin";
  const safe = (p) => p.then((x) => x, () => null);
  const accP = wireAccounts(slot, { go, owner });
  const [m, gh, devs] = await Promise.all([safe(mail.account()), owner ? safe(githubStatus()) : null, safe(devices.list())]);
  lastGh = gh;
  if (gh?.connected && waitingGh) { waitingGh = false; toast("GitHub er forbundet – Jarvis kan nu ændre sig selv"); }
  let rows = connectionRows({ mail: m, gh, devices: devs, owner });
  devRow = rows.find((r) => r.id === "github") || null;
  await accP.catch(() => {});
  if (drawDev(slot)) rows = rows.filter((r) => r.id !== "github");   // GitHub vises samlet i GitHub-kortet
  if (!box.isConnected) return;
  box.innerHTML = rows.map(rowHTML).join("");
  box.querySelectorAll("[data-conn]").forEach((b) => (b.onclick = async () => {
    const id = b.dataset.conn;
    const r = rows.find((x) => x.id === id);
    if (id === "gh-check") { b.disabled = true; await wireConnections(slot, { go }); if (!lastGh?.connected) toast("GitHub er ikke forbundet endnu"); return; }
    if (r?.action?.kind === "go") return go(r.action.page);
    if (r?.action?.kind === "gh-connect") {
      b.disabled = true;
      try { await startGithubConnect(lastGh); waitingGh = true; await wireConnections(slot, { go }); }
      catch (e) { toast(e.message || "Kunne ikke starte forbindelsen", 6000); b.disabled = false; }
    }
  }));
}

// Kommer man tilbage fra GitHub, opdateres kortet af sig selv
if (typeof document !== "undefined") {
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && waitingGh && $("#connRows")) {
      wireConnections($("#connCard"), { go: lastGo });
    }
  });
}

/** Hvilken version kører telefonen? (navnet på service workerens cache, fx jarvis-lite-v154) + knap til at hente den nyeste. */
export function versionHTML() {
  return `<p class="muted conn-ver" style="font-size:12px;margin:6px 2px 14px">App-version: <b data-appver>…</b>
    <button class="btn ghost sm" type="button" data-update style="margin-left:6px">Søg efter ny version</button></p>`;
}
export async function appVersion() {
  try {
    const ks = (await caches.keys()).filter((k) => /^jarvis-lite-v\d+$/.test(k)).map((k) => +k.split("-v")[1]);
    return ks.length ? Math.max(...ks) : null;
  } catch { return null; }
}
export function wireVersion(root) {
  const el = root?.querySelector("[data-appver]");
  if (el) appVersion().then((v) => { el.textContent = v ? "v" + v : "ukendt"; });
  const b = root?.querySelector("[data-update]");
  if (b) b.onclick = async () => {
    b.disabled = true; b.textContent = "Søger…";
    try {
      const reg = await navigator.serviceWorker?.getRegistration?.();
      await reg?.update?.();
      if (reg?.waiting || reg?.installing) { toast("Ny version hentes – appen genstarter"); setTimeout(() => location.reload(), 1500); return; }
      toast("Du har den nyeste version");
    } catch { toast("Kunne ikke søge – genindlæs siden"); }
    b.disabled = false; b.textContent = "Søg efter ny version";
  };
}


// Googles personlige opsætning: projekt, API'er + MCP-tjenester og en OAuth-klient til en AI-agent på én side
export const GOOGLE_PERSONAL = "https://console.cloud.google.com/auth/overview/personal?apis=ws,wsmcp,tasksmcp&clientType=web&isAgent=true";
const GOOGLE_GUIDE = "https://developers.google.com/workspace/guides/configure-mcp-servers";

// ---------- Konti: Google, GitHub, bank … med ét login (flere konti af samme slags er fint) ----------
const ICON = { google: "G", github: "GH", bank: "kr", mail: "@", imap: "@", microsoft: "M", notion: "N", slack: "#", dropbox: "D", other: "＋" };
let acctNote = "";

function accountsHTML({ conns, catalog, owner, redirect, composio, composioBad }) {
  const tiles = serviceTiles(conns, catalog, { owner });
  const big = new Set(["google", "microsoft", "github"]);
  const rest = groupAccounts(conns).filter((g) => !big.has(g.provider));
  const adds = addButtons(catalog, { owner, composio }).filter((a) => !big.has(a.kind));
  const msRedirect = String(redirect || "");
  const guide = { google: `<details class="acct-setup" id="acctGoogleSetup"><summary>Vejledning: slå Google-login til (ca. 3 min, én gang)</summary>
      <p class="muted acct-help">Googles personlige opsætning: én side, ingen app-gennemgang, og Google slår selv Gmail, Kalender, Drive og Kontakter til. Virker for din egen Google-konto.</p>
      <ol>
        <li>Åbn <a href="${GOOGLE_PERSONAL}" target="_blank" rel="noopener">Google Cloud → personlig opsætning</a>, og log ind med den Google-konto, Jarvis skal bruge.</li>
        <li>Under <b>Select Project</b>: opret et nyt projekt, og kald det "Jarvis".</li>
        <li>Name: "Jarvis". Application type: <b>Web application</b>. Under <b>Authorized redirect URIs</b> tryk <b>+ Add URI</b>, og indsæt:
          <div class="row" style="margin:6px 0"><input readonly value="${esc(redirect || "")}" id="acctRedirect" style="font-size:12px"/><button class="btn sub sm" type="button" data-acct-copy="acctRedirect">Kopiér</button></div></li>
        <li>Tjek at <b>Use this client for an AI-powered agent</b> er slået til, sæt flueben ved "I agree …", og tryk <b>Continue</b>.</li>
        <li>Kopiér <b>Client ID</b> og <b>Client Secret</b>, og indsæt dem her – eller vælg den JSON-fil, Google lader dig hente:
          <div class="row" style="margin-top:6px"><label class="btn sub sm" style="cursor:pointer">Vælg JSON-fil<input type="file" accept=".json,application/json" hidden data-acct-gjson/></label></div>
          <div class="grid2" style="margin-top:6px"><input id="acctGid" placeholder="Klient-id (…apps.googleusercontent.com)" autocomplete="off" autocapitalize="off" spellcheck="false"/>
          <input id="acctGsec" type="password" placeholder="Klienthemmelighed" autocomplete="off"/></div>
          <button class="btn sm" type="button" data-acct-gsave style="margin-top:8px">Gem og slå Google-login til</button></li>
      </ol>
      <p class="muted acct-help">Skal flere personer (fx ansatte) logge ind med deres egen Google-konto, kræver det en almindelig app hos Google i stedet: <a href="${GOOGLE_GUIDE}" target="_blank" rel="noopener">Googles vejledning</a>.</p></details>`, microsoft: `<details class="acct-setup" id="acctMsSetup"><summary>Vejledning: slå Microsoft-login til (ca. 5 min, én gang)</summary>
      <p class="muted acct-help">Microsoft kræver siden 2024 en "mappe" (tenant) for at oprette apps. Har du Microsoft 365 til firmaet (arbejdskonto), så log ind med den. Med kun en privat Hotmail/Outlook-konto skal du først oprette en gratis <a href="https://azure.microsoft.com/free" target="_blank" rel="noopener">Azure-konto</a> (de beder om et kort til bekræftelse). Appen virker bagefter for både private og arbejdskonti.</p>
      <ol>
        <li>Åbn <a href="https://entra.microsoft.com/#view/Microsoft_AAD_RegisteredApps/CreateApplicationBlade" target="_blank" rel="noopener">Microsoft Entra → Ny app-registrering</a> og log ind med din Microsoft-konto. Navn: "Jarvis".</li>
        <li>Under "Supported account types" vælg <b>Accounts in any organizational directory and personal Microsoft accounts</b>.</li>
        <li>Under "Redirect URI" vælg <b>Web</b> og indsæt:
          <div class="row" style="margin:6px 0"><input readonly value="${esc(msRedirect)}" id="acctMsRedirect" style="font-size:12px"/><button class="btn sub sm" type="button" data-acct-copy="acctMsRedirect">Kopiér</button></div> Tryk Register.</li>
        <li>Kopiér <b>Application (client) ID</b> fra oversigten. Gå til <b>Certificates &amp; secrets → New client secret</b>, og kopiér <b>Value</b> (vises kun én gang).</li>
        <li>Indsæt begge her:
          <div class="grid2" style="margin-top:6px"><input id="acctMsId" placeholder="Application (client) ID" autocomplete="off" autocapitalize="off" spellcheck="false"/>
          <input id="acctMsSec" type="password" placeholder="Client secret (Value)" autocomplete="off"/></div>
          <button class="btn sm" type="button" data-acct-mssave style="margin-top:8px">Gem og slå Microsoft-login til</button></li>
      </ol></details>` };
  const acctRow = (g) => `<div class="acct-row ${g.status === "error" ? "bad" : ""}">
        <div class="conn-body"><b>${esc(g.title.replace(/^GitHub – /, ""))}</b><small class="muted">${esc(g.status === "error" ? g.error : g.services.join(" · "))}</small></div>
        <button class="btn ghost sm" type="button" data-acct-del="${esc(g.ids.join(","))}" data-acct-name="${esc(g.title)}">Fjern</button></div>`;
  const viaCp = (k) => (catalog || []).some((i) => i.kind === k && i.via === "composio");
  const setupNeeded = tiles.some((t) => t.state === "setup" && t.kind !== "github");
  return `<div class="acct">
    ${acctNote}
    ${owner && composioBad ? `<p class="warnbox acct-cpbad" id="acctCpBad">Composio afviser nøglen (<code>composio_api_key</code>), så Notion, Slack og Dropbox via Composio kan ikke forbindes lige nu. Google, Microsoft og GitHub bruger dine egne apps og virker. Forny nøglen hos <a href="https://platform.composio.dev" target="_blank" rel="noopener">Composio</a>, eller fjern den under Konto → Nøgler.</p>` : ""}
    <div class="svc-list">${tiles.map((t) => `<div class="svc svc-${t.state}" data-svc="${t.kind}">
      <div class="svc-head">
        <span class="acct-ic acct-${t.kind}" aria-hidden="true">${ICON[t.kind]}</span>
        <div class="conn-body"><b>${esc(t.title)}</b><small class="svc-line">${esc(t.line)}</small>${t.state === "ok" || t.state === "error" ? "" : `<small class="muted">${esc(t.what)}</small>`}</div>
        ${t.action ? `<button class="btn sm ${t.state === "ok" ? "sub" : ""}" type="button" data-acct-add="${t.kind}" ${t.action.kind === "login" ? "" : `data-acct-setup="${t.action.kind === "gh-app" ? "github" : t.kind}"`}>${esc(t.action.label)}</button>` : ""}
      </div>
      ${t.accounts.length ? `<div class="acct-list">${t.accounts.map(acctRow).join("")}</div>` : ""}
      ${t.kind === "github" ? `<div class="svc-dev" data-gh-dev hidden></div>` : ""}
      ${guide[t.kind] && (t.state === "setup" || (owner && viaCp(t.kind))) ? (t.state === "setup" ? guide[t.kind]
        : guide[t.kind].replace(/<summary>[^<]*<\/summary>/, `<summary>Brug din egen ${t.kind === "google" ? "Google" : "Microsoft"}-app i stedet for Composio (ingen mellemmand)</summary>`)) : ""}
    </div>`).join("")}</div>
    ${rest.length ? `<div class="acct-list">${rest.map((g) => `<div class="acct-row ${g.status === "error" ? "bad" : ""}">
        <span class="acct-ic acct-${g.provider === "mail" ? "mail" : g.provider === "bank" ? "bank" : "other"}" aria-hidden="true">${ICON[g.provider]}</span>
        <div class="conn-body"><b>${esc(g.title)}</b><small class="muted">${esc(g.status === "error" ? g.error : g.services.join(" · "))}</small></div>
        <button class="btn ghost sm" type="button" data-acct-del="${esc(g.ids.join(","))}" data-acct-name="${esc(g.title)}">Fjern</button></div>`).join("")}</div>` : ""}
    <div class="acct-add">${adds.map((a) => `<button class="btn sub acct-btn" type="button" data-acct-add="${a.kind}" ${a.go ? `data-acct-go="${a.go}"` : ""} ${a.ready ? "" : "data-acct-setup=\"" + a.setup + "\""}>
        <span class="acct-ic acct-${a.kind === "imap" ? "mail" : "bank"}" aria-hidden="true">${ICON[a.kind] || "＋"}</span>
        <span><b>${esc(a.label)}</b><small>${esc(a.ready ? a.sub : a.setup === "ask" ? "Ejeren af Jarvis skal slå det til først" : "Sæt bankforbindelsen op under Forbindelser")}</small></span></button>`).join("")}
      <button class="btn ghost sm" type="button" data-acct-more>Flere tjenester (Notion, egen server …)</button></div>
    <form class="acct-imap" id="acctImap" hidden autocomplete="off">
      <h4>Tilføj anden mailkonto</h4>
      <label>Udbyder<select id="imProv">${MAIL_PROVIDERS.map((p) => `<option value="${p.id}">${esc(p.label)}</option>`).join("")}</select></label>
      <p class="muted acct-help" id="imHelp"></p>
      <label>Mailadresse<input id="imMail" type="email" inputmode="email" autocapitalize="off" spellcheck="false" required/></label>
      <label>Adgangskode<input id="imPass" type="password" autocomplete="new-password" required/></label>
      <label id="imHostL" hidden>IMAP-server<input id="imHost" placeholder="imap.dinudbyder.dk" autocapitalize="off" spellcheck="false"/></label>
      <div class="row"><button class="btn sm" type="submit">Forbind</button><button class="btn ghost sm" type="button" id="imCancel">Annullér</button></div>
      <p class="muted" style="font-size:12px;margin:6px 0 0">Jarvis tjekker, at login virker, før noget gemmes. Adgangskoden gemmes krypteret på din Jarvis-server og vises aldrig igen.</p>
    </form>
    ${owner && setupNeeded && !composio ? `<details class="acct-setup"><summary class="muted">Alternativ: Composio (hurtigere, men en mellemmand kan se dataene)</summary>
        <p class="muted">Composio har godkendte login-apps. Opret en gratis konto på <a href="https://platform.composio.dev" target="_blank" rel="noopener">platform.composio.dev</a>, og indsæt API-nøglen. Egen app ovenfor bruges altid først, når den er sat op.</p>
        <div class="row"><input id="acctCpKey" type="password" placeholder="Composio API-nøgle" autocomplete="off" autocapitalize="off" spellcheck="false" style="flex:1;min-width:180px"/>
        <button class="btn sm" type="button" data-acct-cpsave>Slå til</button></div></details>` : ""}
  </div>`;
}

async function wireAccounts(slot, { go, owner }) {
  const box = slot?.querySelector("#connAccounts") || $("#connAccounts");
  if (!box) return;
  // Tilbage fra Google/GitHub/banken
  const back = accountReturn(location.search);
  if (back) {
    toast(back.text, back.ok && !back.partial ? 4000 : 9000);
    acctNote = back.ok && !back.partial ? "" : `<div class="warnbox" style="margin-bottom:8px">${esc(back.text)}</div>`;
    try { history.replaceState(null, "", location.pathname + "#forbindelser"); } catch {}
  }
  const safe = (p) => p.then((x) => x, () => null);
  const [conns, cat] = await Promise.all([safe(api("/api/connect")), safe(api("/api/connect/catalog"))]);
  if (!box.isConnected) return;
  if (!Array.isArray(cat?.items) || !cat.items.length) { box.innerHTML = ""; return; }   // ældre server uden Forbindelser – vis kun de gamle rækker
  box.innerHTML = accountsHTML({ conns: Array.isArray(conns) ? conns : [], catalog: cat.items, owner, redirect: cat.redirect_uri, composio: !!cat.composio, composioBad: !!cat.composio_bad });
  drawDev(box);
  const redraw = () => wireAccounts(slot, { go, owner });
  box.querySelectorAll("[data-acct-add]").forEach((b) => (b.onclick = async () => {
    const kind = b.dataset.acctAdd, setup = b.dataset.acctSetup;
    if (setup === "github") return startGithubConnect();
    if (setup === "google" || setup === "microsoft") {
      const d = box.querySelector(setup === "google" ? "#acctGoogleSetup" : "#acctMsSetup");
      if (d) { d.open = true; d.scrollIntoView({ behavior: "smooth", block: "start" }); }
      return;
    }
    if (setup === "ask") return toast("Ejeren af Jarvis skal slå denne tjeneste til først", 6000);
    if (setup === "bank" || b.dataset.acctGo) return go(b.dataset.acctGo || "forbind");
    if (kind === "imap") { const f = box.querySelector("#acctImap"); f.hidden = false; showHelp(); f.scrollIntoView({ behavior: "smooth", block: "center" }); box.querySelector("#imMail").focus(); return; }
    b.disabled = true;
    try {
      const r = await api("/api/connect/start", { method: "POST", body: { kind } });
      if (r.auth_url) { location.href = r.auth_url; return; }
      redraw();
    } catch (e) { toast(e.message || "Kunne ikke starte login", 9000); b.disabled = false; }
  }));
  box.querySelectorAll("[data-acct-del]").forEach((b) => (b.onclick = async () => {
    if (!confirm(`Fjern ${b.dataset.acctName} fra Jarvis? Jarvis mister adgangen med det samme.`)) return;
    b.disabled = true;
    for (const id of b.dataset.acctDel.split(",")) { try { await api(`/api/connect/${encodeURIComponent(id)}`, { method: "DELETE" }); } catch {} }
    acctNote = ""; toast("Fjernet"); redraw();
  }));
  const more = box.querySelector("[data-acct-more]"); if (more) more.onclick = () => go("forbind");
  // Anden mailkonto (adgangskode)
  const form = box.querySelector("#acctImap");
  const prov = box.querySelector("#imProv");
  const showHelp = () => {
    const p = MAIL_PROVIDERS.find((x) => x.id === prov.value) || MAIL_PROVIDERS[0];
    box.querySelector("#imHelp").innerHTML = esc(p.help) + (p.url ? ` <a href="${esc(p.url)}" target="_blank" rel="noopener">Åbn</a>` : "");
    box.querySelector("#imHostL").hidden = p.id !== "custom";
  };
  if (form) {
    prov.onchange = showHelp;
    box.querySelector("#imCancel").onclick = () => { form.hidden = true; };
    form.onsubmit = async (e) => {
      e.preventDefault();
      const btn = form.querySelector("[type=submit]"); btn.disabled = true; btn.textContent = "Tjekker login…";
      try {
        const c = await api("/api/connect/imap", { method: "POST", body: { email: box.querySelector("#imMail").value.trim(), password: box.querySelector("#imPass").value,
          provider: prov.value, imap_host: box.querySelector("#imHost").value.trim() } });
        toast(`${c.account || "Mailen"} er forbundet – den står nu i din samlede indbakke`, 5000); redraw();
      } catch (err) { toast(err.message || "Login mislykkedes", 9000); btn.disabled = false; btn.textContent = "Forbind"; }
    };
  }
  box.querySelectorAll("[data-acct-copy]").forEach((b) => (b.onclick = async () => {
    const i = box.querySelector("#" + b.dataset.acctCopy); try { await navigator.clipboard.writeText(i.value); toast("Kopieret"); } catch { i.select(); }
  }));
  const gjson = box.querySelector("[data-acct-gjson]");
  if (gjson) gjson.onchange = async () => {
    try {
      const j = JSON.parse(await gjson.files[0].text()), w = j.web || j.installed || {};
      if (!w.client_id || !w.client_secret) throw new Error("Filen indeholder ikke client_id og client_secret");
      if (j.installed) toast("OBS: klienten er af typen 'Desktop' – den skal være 'Web application'", 9000);
      box.querySelector("#acctGid").value = w.client_id; box.querySelector("#acctGsec").value = w.client_secret;
      box.querySelector("[data-acct-gsave]").click();
    } catch (e) { toast("Kunne ikke læse filen: " + (e.message || e), 8000); }
    gjson.value = "";
  };
  const mssave = box.querySelector("[data-acct-mssave]");
  if (mssave) mssave.onclick = async () => {
    const id = box.querySelector("#acctMsId").value.trim(), sec = box.querySelector("#acctMsSec").value.trim();
    if (!/^[0-9a-f-]{36}$/i.test(id) || sec.length < 20) return toast("Indsæt Application (client) ID (36 tegn med bindestreger) og hele Value fra Client secret", 8000);
    mssave.disabled = true;
    try { await platform.setSecret("microsoft_oauth_client_id", id); await platform.setSecret("microsoft_oauth_client_secret", sec); toast("Microsoft-login er slået til – tryk Log ind ved Microsoft", 6000); redraw(); }
    catch (e) { toast(e.message || "Kunne ikke gemme", 7000); mssave.disabled = false; }
  };
  const cps = box.querySelector("[data-acct-cpsave]");
  if (cps) cps.onclick = async () => {
    const k = box.querySelector("#acctCpKey").value.trim();
    if (k.length < 16) return toast("Indsæt hele API-nøglen fra Composio", 6000);
    cps.disabled = true;
    try { await platform.setSecret("composio_api_key", k); toast("Ét-tryks-login er slået til – tryk Tilføj Google-konto", 6000); redraw(); }
    catch (e) { toast(e.message || "Kunne ikke gemme", 7000); cps.disabled = false; }
  };
  const gsave = box.querySelector("[data-acct-gsave]");
  if (gsave) gsave.onclick = async () => {
    const id = box.querySelector("#acctGid").value.trim(), sec = box.querySelector("#acctGsec").value.trim();
    if (!/\.apps\.googleusercontent\.com$/.test(id) || sec.length < 10) return toast("Indsæt både klient-id (slutter på .apps.googleusercontent.com) og klienthemmelighed", 7000);
    gsave.disabled = true;
    try { await platform.setSecret("google_oauth_client_id", id); await platform.setSecret("google_oauth_client_secret", sec); toast("Google-login er slået til – tryk Log ind ved Google", 6000); redraw(); }
    catch (e) { toast(e.message || "Kunne ikke gemme", 7000); gsave.disabled = false; }
  };
}
