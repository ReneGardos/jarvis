// Enheder: find alt på hjemmenetværket og styr det – TV, radio, højttalere, streamingbokse. Virker også, når du er ude.
import { $, $$, esc, save, state, toast } from "./core.js";
import { ApiError, devices, isConnected } from "./account.js";
import { ic } from "./icons.js";
import { pairCommand } from "./computer-ui.js";
import { buttonsFor, canPlay, friendlyError, groupDevices, hubCommand, isUsable, KIND_ICON, pickHub, playArgs, resultText } from "./enheder.js";

let host, nav, hub = null, busy = false, pairTimer = null;

const known = () => state.settings.homeDevices || [];

export function renderEnheder(mount, { go }) {
  host = mount; nav = go;
  host.innerHTML = `<h2>Enheder</h2>
    <p class="muted">Jarvis finder selv TV, radio, højttalere og andre enheder på dit hjemmenetværk og styrer dem – herfra, i chatten eller med stemmen. Det virker også, når du ikke er hjemme.</p>
    <div id="enhBody"></div>`;
  if (!isConnected()) {
    $("#enhBody").innerHTML = `<div class="card"><p>Enheder styres gennem din Jarvis-konto.</p><button class="btn sm" id="enhAcc" type="button">Log ind</button></div>`;
    $("#enhAcc").onclick = () => go("account");
    return;
  }
  load();
}

async function load() {
  const body = $("#enhBody");
  if (!body) return;
  body.innerHTML = `<div class="muted">Henter…</div>`;
  let list;
  try { list = await devices.list(); }
  catch (e) { body.innerHTML = `<div class="warnbox">${esc(e.message)}</div>`; return; }
  hub = pickHub(list);
  body.innerHTML = `${hub ? hubCard() : ""}${hub ? `<div id="enhMsg"></div><div id="enhList"></div>` : ""}${addHub(!hub)}`;
  $("#enhPair")?.addEventListener("click", pair);
  if (hub) {
    $("#enhScan").onclick = () => scan();
    draw();
    if (hub.online && !known().length) scan();
  }
}

function hubCard() {
  return `<section class="card">
    <div class="row" style="justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
      <div><b>Hjemmebase: ${esc(hub.name)}</b><br><small class="muted">Computeren derhjemme, der taler med dine enheder</small></div>
      <span class="badge ${hub.online ? "ok" : "warn"}">${hub.online ? "online" : "offline"}</span></div>
    ${hub.online ? "" : `<p class="muted">Hjemmebasen svarer ikke. Den skal være tændt og på nettet, før Jarvis kan nå dine enheder.</p>`}
    <div class="row" style="gap:8px;margin-top:10px;flex-wrap:wrap">
      <button class="btn sm" id="enhScan" type="button" ${hub.online ? "" : "disabled"}>${ic("search", 15)} Find enheder</button></div>
  </section>`;
}

function addHub(open) {
  return `<details class="card" ${open ? "open" : ""}><summary><b>${open ? "Kom i gang: tilføj en hjemmebase" : "Tilføj hjemmebase"}</b></summary>
    <p class="muted">Telefonen kan ikke selv se, hvad der er på dit netværk. Derfor skal én computer derhjemme være hjemmebase: den finder og styrer enhederne, og Jarvis når den over nettet – også når du er ude. Brug en Mac, eller en lille boks, der altid er tændt (fx Raspberry Pi).</p>
    <ol class="steps-mini">
      <li>Tryk <b>Lav kode</b>.</li>
      <li>Kopiér linjen til computeren derhjemme, indsæt den i <b>Terminal</b> og tryk Enter. Den installerer, forbinder og starter selv.</li>
      <li>Kom tilbage hertil – så finder Jarvis dine enheder.</li>
    </ol>
    <button class="btn sm" id="enhPair" type="button">Lav kode</button>
    <div id="enhPairOut"></div>
  </details>`;
}

function card(d) {
  const btns = buttonsFor(d);
  return `<div class="card enh" data-id="${esc(d.id)}">
    <div class="row" style="gap:10px;align-items:center">
      <span class="enh-ic">${ic(KIND_ICON[d.kind] || "grid", 20)}</span>
      <div style="min-width:0;flex:1"><b>${esc(d.name)}</b><br>
        <small class="muted">${esc([d.kind_label, d.brand, d.model].filter((x, i, a) => x && a.indexOf(x) === i).join(" · "))}</small></div>
    </div>
    ${d.how ? `<p class="muted enh-how">${esc(d.how)}</p>` : ""}
    ${btns.length ? `<div class="row enh-btns">${btns.map((b) => `<button class="btn sub sm" type="button" data-b="${b.id}">${esc(b.label)}</button>`).join("")}</div>` : ""}
    ${canPlay(d) ? `<form class="cmp-form enh-play"><input maxlength="300" placeholder="Radiokanal (fx P3) eller adresse (https://…)" aria-label="Afspil på ${esc(d.name)}"/><button class="btn sm" type="submit">Afspil</button></form>` : ""}
    <div class="enh-out muted" aria-live="polite"></div>
  </div>`;
}

function draw() {
  const el = $("#enhList");
  if (!el) return;
  const list = known();
  if (!list.length) { el.innerHTML = hub?.online ? "" : `<div class="empty">Ingen enheder endnu.</div>`; return; }
  const usable = list.filter(isUsable).length;
  el.innerHTML = `<p class="muted">${list.length} enheder fundet – ${usable} kan styres herfra.</p>` + groupDevices(list).map((g) => `<h3>${esc(g.title)}</h3>${g.items.map(card).join("")}`).join("");
  $$(".enh", el).forEach((c) => {
    const d = list.find((x) => x.id === c.dataset.id);
    const out = $(".enh-out", c);
    $$("[data-b]", c).forEach((b) => (b.onclick = () => {
      const def = buttonsFor(d).find((x) => x.id === b.dataset.b);
      if (def.action === "net_mirror") return run(out, b, "net_mirror", { device: d.id }, false);
      run(out, b, "net_control", { device: d.id, command: def.command, ...(def.value ? { value: def.value } : {}) });
    }));
    const f = $(".enh-play", c);
    if (f) f.onsubmit = (e) => {
      e.preventDefault();
      const args = playArgs(d.id, $("input", f).value);
      if (!args) return toast("Skriv en radiokanal eller en adresse, der starter med https://");
      run(out, $("button", f), "net_play", args);
    };
  });
}

async function run(out, btn, action, args, wait = true) {
  if (busy || !hub) return;
  busy = true; btn.disabled = true; out.textContent = "Sender…";
  try {
    const a = await devices.run(hub.id, action, args, wait);
    if (!wait) out.textContent = `${hub.name} er i gang med at dele skærmen – det tager et øjeblik.`;
    else if (a.status === "done") out.textContent = resultText(action, { ...args, device: a.result?.device || "Enheden" }, a.result || {});
    else out.textContent = friendlyError(a.error || a.status);
  } catch (e) { out.textContent = friendlyError(e instanceof ApiError ? e.message : e.message); }
  finally { busy = false; btn.disabled = false; }
}

async function scan() {
  if (busy || !hub) return;
  const msg = $("#enhMsg"), btn = $("#enhScan");
  busy = true; btn.disabled = true;
  msg.innerHTML = `<div class="muted">Søger på netværket (ca. 5 sekunder)…</div>`;
  try {
    const a = await devices.run(hub.id, "net_scan", { seconds: 4 });
    if (a.status !== "done") throw new Error(a.error || a.status);
    state.settings.homeDevices = (a.result?.devices || []).slice(0, 60); save("settings");
    msg.innerHTML = known().length ? "" : `<div class="warnbox">Jeg fandt ingen enheder. Hjemmebasen skal være på samme netværk (wifi) som dine enheder, og enhederne skal være tændt.</div>`;
    draw();
  } catch (e) { msg.innerHTML = `<div class="warnbox">${esc(friendlyError(e.message))}</div>`; }
  finally { busy = false; btn.disabled = !hub.online; }
}

async function pair() {
  let r;
  try { r = await devices.pair(); } catch (e) { return toast(e.message, 5000); }
  const mac = pairCommand(r.code), other = hubCommand(r.code);
  $("#enhPairOut").innerHTML = `<div class="okbox">
    <div>Kode: <b class="pair-code">${esc(r.code)}</b> <small class="muted">(gælder i 10 minutter)</small></div>
    <p><b>Mac:</b></p><pre class="cmp-pre">${esc(mac)}</pre><button class="btn sub sm" data-copy="mac" type="button">Kopiér til Mac</button>
    <p><b>Raspberry Pi / Linux:</b></p><pre class="cmp-pre">${esc(other)}</pre><button class="btn sub sm" data-copy="other" type="button">Kopiér til Pi/Linux</button>
    <div class="muted" id="enhWait">Venter på hjemmebasen…</div></div>`;
  $$("[data-copy]", host).forEach((b) => (b.onclick = async () => {
    try { await navigator.clipboard.writeText(b.dataset.copy === "mac" ? mac : other); toast("Kopieret"); } catch { toast("Markér og kopiér teksten"); }
  }));
  clearInterval(pairTimer);
  const until = Date.now() + 10 * 60000;
  pairTimer = setInterval(async () => {
    if (!host?.isConnected || Date.now() > until) return clearInterval(pairTimer);
    try {
      const d = (await devices.list()).find((x) => x.id === r.device_id && x.status === "active");
      if (d) { clearInterval(pairTimer); toast(`${d.name} er forbundet`); load(); }
    } catch {}
  }, 4000);
}
