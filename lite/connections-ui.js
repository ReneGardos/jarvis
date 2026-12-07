// Kortet "Forbindelser" øverst i Indstillinger: mail, GitHub og Mac med status og ét tryk for at forbinde.
import { $, esc, toast } from "./core.js";
import { cachedUser, devices, isConnected, mail } from "./account.js";
import { connectionRows } from "./connections.js";
import { githubStatus, startGithubConnect } from "./github-connect.js";

let waitingGh = false;
let lastGh = null;
let lastGo = () => {};

export function connectionsCardHTML() {
  return `<div class="card conn-card" id="connCard"><h3 style="margin-top:0">Forbindelser</h3>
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
  const [m, gh, devs] = await Promise.all([safe(mail.account()), owner ? safe(githubStatus()) : null, safe(devices.list())]);
  lastGh = gh;
  if (gh?.connected && waitingGh) { waitingGh = false; toast("GitHub er forbundet – Jarvis kan nu ændre sig selv"); }
  const rows = connectionRows({ mail: m, gh, devices: devs, owner });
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
