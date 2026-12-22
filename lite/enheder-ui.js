// Enheder (Universal Device Manager): alle netværk, alle enheder – overblik, kort, inventar, detaljer, broer og godkendelser.
// Alt går gennem skyens register (/api/network); broerne derhjemme gør selve arbejdet. Ingen knap uden rigtig funktion bag.
import { $, $$, esc, save, state, toast } from "./core.js";
import { ApiError, devices, isConnected, network, platform } from "./account.js";
import { ic } from "./icons.js";
import { pairCommand } from "./computer-ui.js";
import { CAT_ORDER, CAT_TITLE, KIND_ICON, LEVEL, commandOutcome, filterDevices, friendlyError, groupByCategory, hubCommand, idemKey, mapLayout } from "./enheder.js";

const TABS = [["overblik", "Overblik"], ["kort", "Kort"], ["enheder", "Enheder"], ["broer", "Broer"], ["godkend", "Godkendelser"]];
const KEYS = ["up", "down", "left", "right", "ok", "back", "home", "menu", "exit", "channel_up", "channel_down", "source", "info"];
let host, tab = "overblik", busy = false, pairTimer = null, detail = null, lastScan = "";
let data = { overview: null, bridges: [], devices: [], approvals: [], clouds: [] };
let hcTimer = null, autoTimer = null;
let filt = { q: "", category: "", status: "", bridge: "" };

const errText = (e) => friendlyError(e instanceof ApiError ? e.message : e?.message || String(e));
const ago = (iso) => {
  if (!iso) return "aldrig";
  const s = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 1000));
  return s < 60 ? "lige nu" : s < 3600 ? `for ${Math.round(s / 60)} min. siden` : s < 86400 ? `for ${Math.round(s / 3600)} t. siden` : `for ${Math.round(s / 86400)} d. siden`;
};

export function renderEnheder(mount, { go }) {
  host = mount; detail = null;
  host.innerHTML = `<div class="udm"><div class="udm-head"><h2>Enheder</h2>
      <p class="muted">Alt derhjemme – hjemme, kontor, sommerhus. Jarvis styrer dine apparater gennem producentens sky (ingen computer) eller via en bro derhjemme – også når du er ude. Du ser præcis, hvad hver enhed kan.</p></div>
    <nav class="udm-tabs" role="tablist">${TABS.map(([k, l]) => `<button role="tab" type="button" data-tab-udm="${k}" aria-selected="${k === tab}">${l}<span class="udm-count" data-count="${k}"></span></button>`).join("")}</nav>
    <div id="udmBody" aria-live="polite"></div></div>`;
  if (!isConnected()) {
    $("#udmBody").innerHTML = `<div class="card"><p>Enheder styres gennem din Jarvis-konto.</p><button class="btn sm" id="udmAcc" type="button">Log ind</button></div>`;
    $("#udmAcc").onclick = () => go("account");
    return;
  }
  $$("[data-tab-udm]", host).forEach((b) => (b.onclick = () => { tab = b.dataset.tabUdm; detail = null; draw(); }));
  try {
    const q = new URLSearchParams(location.search);
    if (q.get("enhed_forbundet")) { toast("Forbundet – dine enheder er hentet", 5000); tab = "enheder"; }
    if (q.get("enhed_fejl")) toast(q.get("enhed_fejl"), 8000);
    if (q.get("enhed_forbundet") || q.get("enhed_fejl")) history.replaceState(null, "", location.pathname + location.hash);
  } catch {}
  load();
}

let loadNo = 0;      // kun den nyeste hentning må tegne – ellers kan et langsomt, gammelt svar lægge sig oven på det nye
async function load(quiet = false) {
  const mine = ++loadNo;
  const body = $("#udmBody");
  if (!body) return;
  if (!quiet) body.innerHTML = `<div class="muted">Henter…</div>`;
  try {
    const [overview, bridges, devs, approvals, clouds] = await Promise.all([network.overview(), network.bridges(), network.devices({ hidden: true }),
      network.approvals(), network.clouds().catch(() => [])]);
    if (mine !== loadNo) return;
    data = { overview, bridges, devices: devs, approvals, clouds };
    state.settings.homeDevices = devs.filter((d) => !d.hidden).slice(0, 80).map((d) => ({ id: d.id, name: d.name, kind: d.category, kind_label: d.category_label, can: d.capabilities }));
    save("settings");
  } catch (e) {
    if (mine !== loadNo) return;
    body.innerHTML = /404|Not Found/i.test(String(e.message))
      ? `<div class="warnbox">Serveren kender ikke enhedsregistret endnu. Prøv igen om et par minutter (den er ved at blive opdateret).</div>`
      : `<div class="warnbox">${esc(errText(e))}</div>`;
    return;
  }
  if (!data.bridges.length && tab !== "broer") tab = "broer";
  draw();
}

function counts() {
  const pend = data.approvals.filter((a) => a.approval === "pending" && a.status === "awaiting").length;
  const set = (k, v) => { const el = $(`[data-count="${k}"]`, host); if (el) el.textContent = v ? ` ${v}` : ""; };
  set("enheder", data.devices.filter((d) => !d.hidden).length); set("broer", data.bridges.length); set("godkend", pend);
  $$("[data-tab-udm]", host).forEach((b) => b.setAttribute("aria-selected", String(b.dataset.tabUdm === tab)));
}

function draw() {
  counts();
  const body = $("#udmBody");
  if (!body) return;
  if (detail) return drawDetail(body);
  ({ overblik: drawOverview, kort: drawMap, enheder: drawInventory, broer: drawBridges, godkend: drawApprovals })[tab](body);
}

// ------------------------------------------------------------------ overblik
function drawOverview(body) {
  const o = data.overview || {};
  const tiles = [["Broer", `${o.bridges_online ?? 0}/${o.bridges ?? 0}`, "online"], ["Enheder", o.devices ?? 0, "i registret"], ["Online", o.online ?? 0, ""],
    ["Offline", o.offline ?? 0, ""], ["Ukendte", o.unknown ?? 0, "kun fundet"], ["Kan styres", o.controllable ?? 0, ""]];
  const health = { ok: ["Alt kører", "ok"], warning: ["Advarsel", "warn"], offline: ["Broer offline", "bad"], none: ["Ingen bro", "warn"] }[o.health || "none"];
  const offline = data.devices.filter((d) => !d.online && !d.hidden).slice(0, 6);
  body.innerHTML = `<section class="udm-tiles">${tiles.map(([l, v, s]) => `<div class="udm-tile"><b>${esc(String(v))}</b><span>${l}</span>${s ? `<small>${s}</small>` : ""}</div>`).join("")}</section>
    <section class="card"><div class="row udm-row"><b>Netværkets tilstand</b><span class="badge ${health[1]}">${health[0]}</span></div>
      <p class="muted">Seneste søgning: ${esc(ago(o.last_scan_at))}${o.pending_approvals ? ` · <b>${o.pending_approvals} venter på din godkendelse</b>` : ""}</p>
      <div class="row udm-row"><button class="btn sm" type="button" id="udmScanAll" ${data.bridges.some((b) => b.online) ? "" : "disabled"}>${ic("search", 15)} Søg på alle netværk</button>
      ${o.pending_approvals ? `<button class="btn sub sm" type="button" data-go-tab="godkend">Se godkendelser</button>` : ""}</div>
      <div class="udm-out muted" id="udmScanOut">${esc(lastScan)}</div></section>
    ${data.bridges.map((b) => `<section class="card"><div class="row udm-row"><b>${esc(b.name)}</b><span class="badge ${b.health === "ok" ? "ok" : b.health === "warning" ? "warn" : "bad"}">${b.online ? "online" : "offline"}</span></div>
      <p class="muted">${b.devices} enheder (${b.online_devices} online)${b.network?.cidr ? ` · netværk ${esc(b.network.cidr)}` : ""} · søgt ${esc(ago(b.last_scan_at))}${b.last_scan_error ? ` · <span class="bad-t">${esc(b.last_scan_error)}</span>` : ""}</p></section>`).join("")}
    ${offline.length ? `<section class="card"><b>Offline lige nu</b><ul class="udm-list">${offline.map((d) => `<li><button class="linkrow" type="button" data-open="${d.id}">${esc(d.name)}</button> <small class="muted">${esc(d.category_label)} · set ${esc(ago(d.last_seen_at))}</small></li>`).join("")}</ul></section>` : ""}`;
  $("#udmScanAll")?.addEventListener("click", (e) => scan(null, e.target.closest("button"), $("#udmScanOut")));
  wireCommon(body);
}

// ------------------------------------------------------------------ kort
function drawMap(body) {
  const devs = data.devices.filter((d) => !d.hidden);
  if (!data.bridges.length) { body.innerHTML = `<div class="empty">Tilføj en bro for at se kortet.</div>`; return; }
  const w = 760, h = Math.max(360, 300 + Math.ceil(devs.length / data.bridges.length / 14) * 60);
  const m = mapLayout(data.bridges, devs, { w, h });
  const pos = Object.fromEntries(m.nodes.map((n) => [n.id, n]));
  body.innerHTML = `<section class="card udm-mapcard"><p class="muted">Hver bro med de enheder, den har fundet. Streger viser kun den forbindelse, vi kender (bro ↔ enhed). Tryk på en enhed for detaljer.</p>
    <svg class="udm-map" viewBox="0 0 ${w} ${h}" role="img" aria-label="Netværkskort med ${data.bridges.length} broer og ${devs.length} enheder">
      ${m.links.map((l) => `<line class="udm-link ${l.online ? "on" : ""}" x1="${pos[l.from].x}" y1="${pos[l.from].y}" x2="${pos[l.to].x}" y2="${pos[l.to].y}"/>`).join("")}
      ${m.nodes.map((n) => n.kind === "bridge"
        ? `<g class="udm-node bridge ${n.online ? "on" : ""}"><circle cx="${n.x}" cy="${n.y}" r="26"/><text x="${n.x}" y="${n.y + 44}" text-anchor="middle">${esc(n.label.slice(0, 22))}</text></g>`
        : `<g class="udm-node ${n.online ? "on" : ""}" data-open="${n.device}" tabindex="0" role="button" aria-label="${esc(n.label)}"><circle cx="${n.x}" cy="${n.y}" r="11"/><title>${esc(n.label)}</title><text x="${n.x}" y="${n.y + 24}" text-anchor="middle">${esc(n.label.slice(0, 14))}</text></g>`).join("")}
    </svg>
    <div class="udm-legend"><span class="on">online</span><span>offline</span></div></section>`;
  $$("[data-open]", body).forEach((g) => { g.onclick = () => openDevice(+g.dataset.open); g.onkeydown = (e) => { if (e.key === "Enter" || e.key === " ") openDevice(+g.dataset.open); }; });
}

// ------------------------------------------------------------------ inventar
function drawInventory(body) {
  const cats = CAT_ORDER.filter((c) => data.devices.some((d) => d.category === c));
  body.innerHTML = `<section class="udm-filters">
      <input type="search" id="udmQ" placeholder="Søg: navn, mærke, model, IP …" value="${esc(filt.q)}" aria-label="Søg i enheder"/>
      <select id="udmCat" aria-label="Type"><option value="">Alle typer</option>${cats.map((c) => `<option value="${c}" ${filt.category === c ? "selected" : ""}>${esc(CAT_TITLE[c])}</option>`).join("")}</select>
      <select id="udmStatus" aria-label="Status"><option value="">Alle</option>${[["online", "Online"], ["offline", "Offline"], ["styrbar", "Kan styres"], ["ukendt", "Ukendte"], ["skjult", "Skjulte"]].map(([v, l]) => `<option value="${v}" ${filt.status === v ? "selected" : ""}>${l}</option>`).join("")}</select>
      ${data.bridges.length > 1 ? `<select id="udmBridge" aria-label="Netværk"><option value="">Alle netværk</option>${data.bridges.map((b) => `<option value="${b.id}" ${String(filt.bridge) === String(b.id) ? "selected" : ""}>${esc(b.name)}</option>`).join("")}</select>` : ""}
    </section><div id="udmInv"></div>`;
  const redraw = () => {
    const pool = filt.status === "skjult" ? data.devices.filter((d) => d.hidden) : data.devices.filter((d) => !d.hidden);
    const list = filterDevices(pool, { ...filt, status: filt.status === "skjult" ? "" : filt.status });
    $("#udmInv").innerHTML = !list.length ? `<div class="empty">${data.devices.length ? "Ingen enheder passer." : "Ingen enheder endnu – søg under Overblik."}</div>`
      : groupByCategory(list).map((g) => `<h3>${esc(g.title)} <small class="muted">${g.items.length}</small></h3><div class="udm-grid">${g.items.map(row).join("")}</div>`).join("");
    $$("[data-open]", $("#udmInv")).forEach((b) => (b.onclick = () => openDevice(+b.dataset.open)));
  };
  $("#udmQ").oninput = (e) => { filt.q = e.target.value; redraw(); };
  $("#udmCat").onchange = (e) => { filt.category = e.target.value; redraw(); };
  $("#udmStatus").onchange = (e) => { filt.status = e.target.value; redraw(); };
  if ($("#udmBridge")) $("#udmBridge").onchange = (e) => { filt.bridge = e.target.value; redraw(); };
  redraw();
}

function row(d) {
  return `<button class="udm-dev ${d.online ? "" : "off"}" type="button" data-open="${d.id}">
    <span class="enh-ic">${ic(KIND_ICON[d.category] || "grid", 18)}</span>
    <span class="udm-dev-t"><b>${esc(d.name)}</b><small>${esc([d.manufacturer, d.model].filter(Boolean).join(" ") || d.category_label)}${d.ip ? ` · ${esc(d.ip)}` : ""}${data.bridges.length > 1 ? ` · ${esc(d.bridge)}` : ""}</small></span>
    <span class="udm-dot ${d.online ? "on" : ""}" title="${d.online ? "online" : "offline"}"></span>
    <span class="badge ${d.controllable ? "acc" : ""}">${d.controllable ? "kan styres" : "kun set"}</span></button>`;
}

// ------------------------------------------------------------------ detaljer
async function openDevice(id) {
  detail = { id, loading: true };
  draw();
  try { detail = await network.device(id); } catch (e) { detail = null; toast(errText(e), 5000); }
  draw();
}

function drawDetail(body) {
  if (detail.loading) { body.innerHTML = `<div class="muted">Henter…</div>`; return; }
  const d = detail;
  const acts = d.actions || [];
  const info = [["Type", d.category_label], ["Mærke", d.manufacturer], ["Model", d.model], ["System", d.os], ["IP-adresse", d.ip], ["MAC-adresse", d.mac],
    ["Værtsnavn", d.hostname], ["Netværk (bro)", d.bridge], ["Protokoller", (d.protocols || []).join(", ")], ["Sikkerhed for identifikation", `${Math.round((d.confidence || 0) * 100)} %`],
    ["Tilstand", d.state], ["Først set", d.first_seen_at && new Date(d.first_seen_at).toLocaleString("da-DK")], ["Sidst set", ago(d.last_seen_at)]].filter(([, v]) => v);
  const btn = (a) => {
    const why = a.blocked ? "Spærret: det gør Jarvis aldrig" : !a.permitted ? `Kræver niveau ${a.level} (${LEVEL[a.level]}) – hæv tilladelsen nedenfor` : a.needs_approval ? "Følsom: du godkender bagefter" : "";
    return `<button class="btn ${a.needs_approval ? "ghost" : "sub"} sm" type="button" data-cmd="${a.command}" ${a.permitted && !a.blocked && d.bridge_online ? "" : "disabled"} title="${esc(why)}">${esc(a.label)}${a.needs_approval ? " ⚠" : ""}</button>`;
  };
  const simple = acts.filter((a) => !["volume", "set", "play_url", "key"].includes(a.command));
  const has = (c) => acts.find((a) => a.command === c && a.permitted && !a.blocked);
  body.innerHTML = `<button class="btn ghost sm" type="button" id="udmBack">← Tilbage</button>
    <section class="card udm-detail"><div class="row udm-row"><div class="row" style="gap:10px;align-items:center"><span class="enh-ic">${ic(KIND_ICON[d.category] || "grid", 22)}</span>
      <div><h3 style="margin:0">${esc(d.name)}</h3><small class="muted">${esc(d.category_label)}${d.discovered_name && d.discovered_name !== d.name ? ` · fundet som “${esc(d.discovered_name)}”` : ""}</small></div></div>
      <span class="badge ${d.online ? "ok" : ""}">${d.online ? "online" : "offline"}</span></div>
      ${d.how ? `<p class="muted">${esc(d.how)}</p>` : ""}
      ${d.bridge_online ? "" : `<div class="warnbox">Broen “${esc(d.bridge)}” er offline – enheden kan ikke styres lige nu.</div>`}
      <h4>Det kan Jarvis</h4>
      ${acts.length ? `<div class="row enh-btns">${simple.map(btn).join("")}</div>` : `<p class="muted">Enheden tilbyder ingen styring, Jarvis kan bruge. Den kan kun ses.</p>`}
      ${has("volume") ? `<label class="udm-field">Lydstyrke <input type="range" min="0" max="100" step="5" id="udmVol" value="20"/><output id="udmVolOut">20</output><button class="btn sub sm" type="button" id="udmVolGo">Sæt</button></label>` : ""}
      ${has("set") ? `<label class="udm-field">${d.category === "thermostat" ? "Temperatur (°C)" : "Lysstyrke (%)"} <input type="number" id="udmSet" min="${d.category === "thermostat" ? 5 : 1}" max="${d.category === "thermostat" ? 30 : 100}" value="${d.category === "thermostat" ? 21 : 60}"/><button class="btn sub sm" type="button" id="udmSetGo">Sæt</button></label>` : ""}
      ${has("play_url") ? `<form class="cmp-form" id="udmPlay"><input maxlength="300" placeholder="Radiokanal (fx P3) eller https://…" aria-label="Afspil på ${esc(d.name)}"/><button class="btn sm" type="submit">Afspil</button></form>` : ""}
      ${has("key") ? `<label class="udm-field">Fjernbetjening <select id="udmKey">${KEYS.map((k) => `<option>${k}</option>`).join("")}</select><button class="btn sub sm" type="button" id="udmKeyGo">Tryk</button></label>` : ""}
      <div class="udm-out" id="udmOut" aria-live="polite"></div>
      ${acts.some((a) => !a.permitted || a.blocked) ? `<p class="muted udm-small">Grå knapper: ${acts.filter((a) => !a.permitted || a.blocked).map((a) => `${esc(a.label)} (${a.blocked ? "aldrig" : `niveau ${a.level}`})`).join(", ")}.</p>` : ""}
    </section>
    <section class="card"><h4>Tilladelse og navn</h4>
      <label class="udm-field">Navn <input id="udmName" maxlength="80" value="${esc(d.custom_name || "")}" placeholder="${esc(d.discovered_name || "")}"/></label>
      <label class="udm-field">Jarvis må højst <select id="udmPerm">${[1, 2, 3, 4].map((l) => `<option value="${l}" ${d.permission_level === l ? "selected" : ""}>Niveau ${l} – ${LEVEL[l]}</option>`).join("")}</select></label>
      <p class="muted udm-small">1 Søgning · 2 Læse status · 3 Almindelig styring · 4 Følsom (du godkender hver gang) · Låse op og slå alarm fra: aldrig.</p>
      <label class="udm-check"><input type="checkbox" id="udmHide" ${d.hidden ? "checked" : ""}/> Skjul enheden i listerne</label>
      <div class="row udm-row"><button class="btn sm" type="button" id="udmSave">Gem</button><button class="btn ghost sm" type="button" id="udmForget">Glem enheden</button></div></section>
    <section class="card"><h4>Oplysninger</h4><dl class="udm-dl">${info.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(String(v))}</dd>`).join("")}</dl>
      ${(d.drivers || []).length ? `<h4>Drivere</h4><ul class="udm-list">${d.drivers.map((x) => `<li><b>${esc(x.label || x.name)}</b> <small class="muted">${esc(x.auth || "")}${x.notes ? " · " + esc(x.notes) : ""}</small></li>`).join("")}</ul>` : ""}</section>
    <section class="card"><h4>Seneste aktivitet</h4>${(d.activity || []).length ? `<ul class="udm-list">${d.activity.map((a) => `<li>${esc(a.summary)} <span class="badge ${a.status === "done" ? "ok" : a.status === "failed" ? "bad" : a.status === "awaiting" ? "warn" : ""}">${esc(statusText(a))}</span> <small class="muted">${esc(a.requested_by.startsWith("agent") ? "AI" : "dig")} · ${esc(new Date(a.created_at).toLocaleString("da-DK", { dateStyle: "short", timeStyle: "short" }))}</small>${a.error ? `<br><small class="bad-t">${esc(a.error)}</small>` : ""}</li>`).join("")}</ul>` : `<p class="muted">Intet endnu.</p>`}</section>`;
  $("#udmBack").onclick = () => { detail = null; draw(); };
  const out = $("#udmOut");
  $$("[data-cmd]", body).forEach((b) => (b.onclick = () => command(d, { command: b.dataset.cmd }, b, out)));
  if ($("#udmVol")) { $("#udmVol").oninput = (e) => ($("#udmVolOut").textContent = e.target.value); $("#udmVolGo").onclick = (e) => command(d, { command: "volume", value: +$("#udmVol").value }, e.target, out); }
  if ($("#udmSetGo")) $("#udmSetGo").onclick = (e) => command(d, { command: "set", value: +$("#udmSet").value }, e.target, out);
  if ($("#udmKeyGo")) $("#udmKeyGo").onclick = (e) => command(d, { command: "key", value: $("#udmKey").value }, e.target, out);
  if ($("#udmPlay")) $("#udmPlay").onsubmit = (e) => {
    e.preventDefault();
    const t = $("input", e.target).value.trim();
    if (!t) return;
    if (/^[a-z][a-z0-9+.-]*:/i.test(t) && !/^https?:\/\/\S+$/i.test(t)) return toast("Kun radiokanaler og adresser, der starter med https://");
    command(d, { command: "play_url", ...(/^https?:\/\//i.test(t) ? { url: t } : { radio: t.slice(0, 60) }) }, $("button", e.target), out);
  };
  $("#udmSave").onclick = async (e) => {
    e.target.disabled = true;
    try {
      detail = { ...(await network.updateDevice(d.id, { name: $("#udmName").value.trim(), permission_level: +$("#udmPerm").value, hidden: $("#udmHide").checked })), actions: null };
      toast("Gemt"); await load(true); await openDevice(d.id);
    } catch (err) { toast(errText(err), 5000); e.target.disabled = false; }
  };
  $("#udmForget").onclick = async () => {
    if (!confirm(`Glem ${d.name}? Den dukker op igen som ny, hvis broen finder den igen.`)) return;
    try { await network.forget(d.id); toast("Glemt"); detail = null; tab = "enheder"; load(); } catch (err) { toast(errText(err), 5000); }
  };
}

function statusText(a) {
  return a.status === "awaiting" ? "venter på dig" : { queued: "i kø", running: "kører", done: "udført", failed: "fejlede", expired: "udløbet", cancelled: a.approval === "rejected" ? "afvist" : "annulleret" }[a.status] || a.status;
}

async function command(d, body, btn, out) {
  if (busy) return;
  busy = true; btn.disabled = true; out.textContent = "Sender til broen…";
  try {
    const r = await network.command(d.id, { ...body, idempotency_key: idemKey("ui"), wait: true });
    out.textContent = commandOutcome(r, d.name).text;
    if (r.request_status === "awaiting_approval") { await load(true); detail = null; tab = "godkend"; draw(); return; }
  } catch (e) { out.textContent = errText(e); }
  finally { busy = false; btn.disabled = false; }
  try { const fresh = await network.device(d.id); $$(".udm-detail").length && (detail = fresh); } catch {}
}

// ------------------------------------------------------------------ broer
function drawBridges(body) {
  body.innerHTML = `${cloudSection()}${data.bridges.map((b) => `<section class="card udm-bridge" data-bridge="${b.id}">
      <div class="row udm-row"><div><b>${esc(b.name)}</b><br><small class="muted">${b.cloud ? "Producentens sky – ingen computer derhjemme" : `${esc(b.platform)}${b.version ? ` · version ${esc(b.version)}` : ""} · set ${esc(ago(b.last_seen_at))}`}</small></div>
        <span class="badge ${b.online ? "ok" : "bad"}">${b.online ? "online" : "offline"}</span></div>
      <p class="muted">${b.devices} enheder${b.network?.cidr ? ` · ${esc(b.network.cidr)}` : ""} · søgt ${esc(ago(b.last_scan_at))}${b.last_scan_error ? ` · <span class="bad-t">${esc(b.last_scan_error)}</span>` : ""}</p>
      <label class="udm-field">Navn <input data-bname maxlength="80" value="${esc(b.name)}"/></label>
      ${`<label class="udm-field">${b.cloud ? "Hent selv hvert" : "Søg selv hvert"} <select data-bmin>${[[0, "aldrig (kun når du beder om det)"], [5, "5. minut"], [15, "15. minut"], [60, "time"], [360, "6. time"], [1440, "døgn"]].map(([v, l]) => `<option value="${v}" ${b.scan_minutes === v ? "selected" : ""}>${l}</option>`).join("")}</select></label>`}
      <div class="row udm-row"><button class="btn sm" type="button" data-bsave>Gem</button><button class="btn sub sm" type="button" data-bscan ${b.online ? "" : "disabled"}>${ic("search", 15)} ${b.cloud ? "Hent enheder igen" : "Søg nu"}</button>
        <button class="btn ghost sm" type="button" data-brevoke>${b.cloud ? "Afbryd forbindelsen" : "Fjern broen"}</button></div><div class="udm-out muted" data-bout></div></section>`).join("")}
    <details class="card"><summary><b>Med en computer derhjemme (bro): TV, højttalere, Chromecast, printere …</b></summary>
      <p class="muted">Telefonen kan ikke se, hvad der er på dit netværk. En <b>bro</b> er en computer på netværket, der altid er tændt – en Raspberry Pi, en Linux-boks, en Windows-pc eller din Mac. Den forbinder sig selv til Jarvis (ingen porte i routeren) og taler med enhederne. Én bro pr. netværk: hjem, kontor, værksted, sommerhus.</p>
      <ol class="steps-mini"><li>Tryk <b>Lav kode</b>.</li><li>Kør linjen i Terminal på computeren på det netværk, du vil styre (Windows: se vejledningen <i>docs/NETWORK_BRIDGE_SETUP.md</i>).</li><li>Kom tilbage hertil – broen dukker op af sig selv.</li></ol>
      <button class="btn sm" id="udmPair" type="button">Lav kode</button><div id="udmPairOut"></div></details>`;
  $$("[data-bridge]", body).forEach((card) => {
    const b = data.bridges.find((x) => String(x.id) === card.dataset.bridge), out = $("[data-bout]", card);
    $("[data-bsave]", card).onclick = async (e) => {
      e.target.disabled = true;
      try { await network.updateBridge(b.id, { name: $("[data-bname]", card).value.trim() || b.name, ...($("[data-bmin]", card) ? { scan_minutes: +$("[data-bmin]", card).value } : {}) }); toast("Gemt"); load(true); }
      catch (err) { out.textContent = errText(err); } finally { e.target.disabled = false; }
    };
    $("[data-bscan]", card).onclick = (e) => scan(b.id, e.target.closest("button"), out);
    $("[data-brevoke]", card).onclick = async () => {
      if (!confirm(b.cloud ? `Afbryd ${b.name}? Nøglen slettes, og enhederne forsvinder fra listen.` : `Fjern broen “${b.name}”? Dens nøgle virker ikke mere, ventende kommandoer annulleres, og dens enheder forsvinder fra listen.`)) return;
      try { await devices.remove(b.id); toast("Broen er fjernet"); load(); } catch (err) { out.textContent = errText(err); }
    };
  });
  $("#udmPair").onclick = pair;
  wireClouds(body);
}

// ------------------------------------------------------------------ producenternes skyer (ingen computer derhjemme)
const KEY_LABEL = { homeconnect_client_id: "Client ID", smartthings_client_id: "OAuth Client Id", smartthings_client_secret: "Client Secret",
  sonos_client_id: "Key", sonos_client_secret: "Secret" };

/** Kun for ejeren: trinene og felterne til at slå en udbyder til (nøglerne gemmes krypteret på serveren). */
function ownerSetup(c) {
  return `<details class="udm-owner" ${c.auth === "device" ? "open" : ""}><summary>Slå ${esc(c.label)} til (kun dig som ejer, én gang)</summary>
    <ol class="steps-mini">${c.setup.map((x) => `<li>${esc(x)}</li>`).join("")}</ol>
    ${c.auth === "oauth" ? `<p class="udm-small">Redirect-adresse: <code>${esc(c.redirect)}</code> <button class="btn ghost sm" type="button" data-copyredir="${esc(c.redirect)}">Kopiér</button></p>` : ""}
    <a class="udm-small" href="${esc(c.url)}" target="_blank" rel="noopener">Åbn ${esc(new URL(c.url).hostname)} →</a>
    <form class="udm-ownerform" data-okeys="${c.id}">${c.owner_keys.map((k) => `<label class="udm-field">${esc(KEY_LABEL[k] || k)} <input name="${esc(k)}" type="${k.endsWith("secret") ? "password" : "text"}" autocomplete="off" required minlength="8"/></label>`).join("")}
      <button class="btn sm" type="submit">Gem og slå til</button></form></details>`;
}
const COUNTRIES = [["DK", "Danmark"], ["SE", "Sverige"], ["NO", "Norge"], ["DE", "Tyskland"], ["GB", "Storbritannien"], ["NL", "Holland"], ["US", "USA"]];

function cloudSection() {
  const list = data.clouds || [];
  if (!list.length) return "";
  const row = (c) => {
    const status = c.connected ? `<span class="badge ${c.error ? "warn" : "ok"}">${c.error ? "fejl" : "forbundet"}</span>` : !c.ready && !c.token_fallback ? `<span class="badge">kræver ejeren</span>` : "";
    let action = "";
    if (c.connected) action = c.error ? `<p class="bad-t udm-small">${esc(c.error)}</p>` : "";
    else if (c.auth === "token" || (c.token_fallback && !c.ready)) {
      action = `<p class="muted udm-small">${esc(c.how)}</p>
        <form class="udm-cloudform" data-ctoken="${c.id}"><input type="password" autocomplete="off" placeholder="Indsæt nøglen" aria-label="Nøgle til ${esc(c.label)}" required/>
        ${c.id === "lg" ? `<select aria-label="Land">${COUNTRIES.map(([k, l]) => `<option value="${k}">${l}</option>`).join("")}</select>` : ""}
        <button class="btn sm" type="submit">Forbind</button></form>
        <a class="udm-small" href="${esc(c.url)}" target="_blank" rel="noopener">Åbn ${esc(new URL(c.url).hostname)} →</a>
        ${c.token_fallback ? `<p class="muted udm-small">Samsung lader en personlig nøgle virke i 24 timer. Når ejeren slår Samsung-login til, bliver forbindelsen varig.</p>` : ""}`;
    } else if (!c.ready && c.setup) action = ownerSetup(c);
    else if (!c.ready) action = `<p class="muted udm-small">Ejeren af Jarvis slår det til én gang (gratis). Bed ham om det.</p>`;
    else if (c.auth === "device") action = `<button class="btn sm" type="button" data-chc>Forbind</button><div class="udm-out" data-chcout></div>`;
    else action = `<button class="btn sm" type="button" data-coauth="${c.id}">Log ind med ${esc(c.label.replace("Samsung ", ""))}</button>`;
    const sky = c.auto_via === "sky";
    const auto = !c.connected && c.auto ? `<button class="btn sm udm-auto" type="button" data-cauto="${c.id}">${ic("spark", 15)} Lad Jarvis gøre det</button>
      <small class="muted udm-small">${sky
        ? "Jarvis gør det på sin skycomputer – ingen computer derhjemme skal være tændt. Log ind på skærmen, hvis den beder om det."
        : "Jarvis åbner siden på din Mac og klarer resten selv. Du logger kun ind, hvis den beder om det."}</small>` : "";
    return `<div class="udm-cloud" data-cloud="${c.id}"><div class="row udm-row"><b>${esc(c.label)}</b>${status}</div>
      <small class="muted">${esc(c.covers)}</small>${auto}${action}<div class="udm-out" data-cout></div></div>`;
  };
  return `<section class="card udm-clouds"><h3 style="margin-top:0">Uden computer derhjemme</h3>
    <p class="muted">Har dine apparater wifi, er de allerede forbundet til producentens sky. Jarvis styrer dem gennem den – ligesom Google Home og Alexa – også når du er ude. Ingen computer, ingen bro.</p>
    ${list.map(row).join("")}</section>`;
}

// Skycomputeren: vis skærmen, lad brugeren logge ind / svare, og arbejd videre, til forbindelsen er oprettet.
async function skySetup(r, out, btn, rounds = 0) {
  if (!host?.isConnected) return;
  const before = r.setup_before?.message ? `<p class="ok-t udm-small">${esc(r.setup_before.message)}</p>` : "";
  if (r.setup) {
    out.innerHTML = `<p class="${r.setup.ok ? "ok-t" : "bad-t"} udm-small">${esc(r.setup.message)}</p>`;
    if (r.setup.ok) { toast(r.setup.message, 6000); load(); } else btn.disabled = false;
    return;
  }
  const auto = (r.status === "pause" || r.status === "arbejder") && rounds < 6;
  const shot = r.billede && /^data:image\/(jpeg|png);base64,/.test(r.billede) ? `<img class="udm-skyshot" alt="Skycomputerens skærm" src="${r.billede}"/>` : "";
  const live = r.live_url && /^https:\/\//.test(r.live_url) ? `<a class="btn sm" href="${esc(r.live_url)}" target="_blank" rel="noopener" data-skylive>${ic("eye", 14)} Åbn skærmen</a>` : "";
  const btns = r.status === "godkend"
    ? `<button class="btn sm" type="button" data-skynext="ja">Ja</button><button class="btn sm ghost" type="button" data-skynext="nej">Nej</button>`
    : r.status === "udloebet" ? "" : auto ? "" : `<button class="btn sm" type="button" data-skynext="">Fortsæt</button>`;
  out.innerHTML = `${before}<p class="udm-small">${esc(r.tekst || "Jarvis arbejder …")}</p>${shot}<div class="row udm-row">${live}${btns}</div>`;
  if (r.status === "udloebet") { btn.disabled = false; return; }
  const next = async (godkend) => {
    $$("[data-skynext]", out).forEach((x) => (x.disabled = true));
    let n;
    try { n = await network.cloudAutoNext(godkend); }
    catch (err) { out.insertAdjacentHTML("beforeend", `<p class="bad-t udm-small">${esc(errText(err))}</p>`); btn.disabled = false; return; }
    skySetup(n, out, btn, godkend === null && auto ? rounds + 1 : 0);
  };
  $$("[data-skynext]", out).forEach((x) => (x.onclick = () => next(x.dataset.skynext === "ja" ? true : x.dataset.skynext === "nej" ? false : null)));
  if (auto) next(null);
}

function wireClouds(body) {
  $$("[data-cauto]", body).forEach((b) => (b.onclick = async () => {
    const row = b.closest(".udm-cloud"), out = $("[data-cout]", row);
    b.disabled = true;
    let r;
    out.textContent = "Jarvis starter …";
    try { r = await network.cloudAuto(b.dataset.cauto, $("select", row)?.value || "DK"); }
    catch (err) { out.textContent = errText(err); b.disabled = false; return; }
    if (r.via === "sky") return skySetup(r, out, b);
    out.textContent = r.message;
    clearInterval(autoTimer);
    let id = r.action_id;
    const until = Date.now() + 15 * 60000;
    autoTimer = setInterval(async () => {
      if (!host?.isConnected || Date.now() > until) return clearInterval(autoTimer);
      let a;
      try { a = await devices.action(id); } catch { return; }
      if (a.status === "queued" || a.status === "running") return;
      const setup = a.result?.setup || {};
      if (setup.ok && /slået til/.test(setup.message || "")) { out.textContent = setup.message; await load(true); return; }   // næste trin kører selv
      clearInterval(autoTimer);
      out.textContent = setup.message || (a.status === "done" ? "Færdig" : friendlyError(a.error));
      if (setup.ok) { toast(setup.message, 6000); load(); } else b.disabled = false;
    }, 5000);
  }));
  $$("[data-copyredir]", body).forEach((b) => (b.onclick = async () => { try { await navigator.clipboard.writeText(b.dataset.copyredir); toast("Kopieret"); } catch { toast("Markér og kopiér adressen"); } }));
  $$("[data-okeys]", body).forEach((f) => (f.onsubmit = async (e) => {
    e.preventDefault();
    const out = $("[data-cout]", f.closest(".udm-cloud")), btn = $("button", f);
    btn.disabled = true; out.textContent = "Gemmer…";
    try {
      for (const inp of $$("input", f)) await platform.setSecret(inp.name, inp.value.trim());
      toast("Gemt – nu kan du forbinde"); load(true);
    } catch (err) { out.textContent = errText(err); btn.disabled = false; }
  }));
  $$("[data-ctoken]", body).forEach((f) => (f.onsubmit = async (e) => {
    e.preventDefault();
    const out = $("[data-cout]", f.closest(".udm-cloud")), btn = $("button", f), tok = $("input", f).value.trim();
    if (!tok) return;
    btn.disabled = true; out.textContent = "Forbinder og henter dine enheder…";
    try { const r = await network.cloudToken(f.dataset.ctoken, tok, $("select", f)?.value || "DK"); toast(`${r.name}: ${r.found} enheder fundet`, 5000); tab = "enheder"; load(); }
    catch (err) { out.textContent = errText(err); btn.disabled = false; }
  }));
  $$("[data-coauth]", body).forEach((b) => (b.onclick = async () => {
    const out = $("[data-cout]", b.closest(".udm-cloud"));
    b.disabled = true;
    try { const r = await network.cloudOauth(b.dataset.coauth); location.href = r.auth_url; }
    catch (err) { out.textContent = errText(err); b.disabled = false; }
  }));
  $$("[data-chc]", body).forEach((b) => (b.onclick = async () => {
    const out = $("[data-chcout]", b.closest(".udm-cloud"));
    b.disabled = true;
    let r;
    try { r = await network.hcStart(); } catch (err) { out.textContent = errText(err); b.disabled = false; return; }
    const link = r.verification_uri_complete || r.verification_uri;
    out.innerHTML = `<div class="okbox">Åbn <a href="${esc(link)}" target="_blank" rel="noopener">${esc(r.verification_uri || link)}</a> og log ind med din Home Connect-konto.
      ${r.user_code ? `<div>Kode: <b class="pair-code">${esc(r.user_code)}</b></div>` : ""}<div class="muted">Venter på dig…</div></div>`;
    try { window.open(link, "_blank", "noopener"); } catch {}
    clearInterval(hcTimer);
    const until = Date.now() + (r.expires_in || 300) * 1000;
    hcTimer = setInterval(async () => {
      if (!host?.isConnected || Date.now() > until) { clearInterval(hcTimer); if (host?.isConnected) { out.textContent = "Tiden løb ud – tryk Forbind igen."; b.disabled = false; } return; }
      try { const p = await network.hcPoll(r.flow); if (!p.pending) { clearInterval(hcTimer); toast(`Home Connect: ${p.found} apparater fundet`, 5000); tab = "enheder"; load(); } }
      catch (err) { clearInterval(hcTimer); out.textContent = errText(err); b.disabled = false; }
    }, Math.max(5, r.interval || 5) * 1000);
  }));
}

async function scan(bridgeId, btn, out) {
  if (busy) return;
  busy = true; if (btn) btn.disabled = true; if (out) out.textContent = "Søger på netværket (5–25 sekunder)…";
  try {
    const r = await network.scan(bridgeId, true);
    const txt = (r.scans || []).map((s) => `${s.bridge}: ${s.status === "done" ? `${s.devices ?? "?"} enheder` : s.status === "offline" ? "offline" : s.error || "svarede ikke i tide"}`).join(" · ");
    lastScan = txt || "Ingen broer";
    if (out) out.textContent = lastScan;
    await load(true);
  } catch (e) { if (out) out.textContent = errText(e); }
  finally { busy = false; if (btn) btn.disabled = false; }
}

async function pair() {
  let r;
  try { r = await devices.pair(); } catch (e) { return toast(errText(e), 5000); }
  const mac = pairCommand(r.code), other = hubCommand(r.code);
  const win = `py -m pip install "git+https://github.com/ReneGardos/jarvis.git#subdirectory=mac" && jarvis-mac pair ${r.code} && jarvis-mac run`;
  $("#udmPairOut").innerHTML = `<div class="okbox"><div>Kode: <b class="pair-code">${esc(r.code)}</b> <small class="muted">(gælder i 10 minutter, kan bruges én gang)</small></div>
    ${[["Raspberry Pi / Linux", other, "pi"], ["Mac", mac, "mac"], ["Windows (PowerShell)", win, "win"]].map(([l, cmd, k]) => `<p><b>${l}:</b></p><pre class="cmp-pre">${esc(cmd)}</pre><button class="btn sub sm" data-copy="${k}" type="button">Kopiér</button>`).join("")}
    <div class="muted">Venter på broen…</div></div>`;
  const cmds = { pi: other, mac, win };
  $$("[data-copy]", host).forEach((b) => (b.onclick = async () => { try { await navigator.clipboard.writeText(cmds[b.dataset.copy]); toast("Kopieret"); } catch { toast("Markér og kopiér teksten"); } }));
  clearInterval(pairTimer);
  const until = Date.now() + 10 * 60000;
  pairTimer = setInterval(async () => {
    if (!host?.isConnected || Date.now() > until) return clearInterval(pairTimer);
    try { if ((await devices.list()).find((x) => x.id === r.device_id && x.status === "active")) { clearInterval(pairTimer); toast("Broen er forbundet"); load(); } } catch {}
  }, 4000);
}

// ------------------------------------------------------------------ godkendelser
function drawApprovals(body) {
  const pend = data.approvals.filter((a) => a.status === "awaiting" && a.approval === "pending");
  const done = data.approvals.filter((a) => !pend.includes(a)).slice(0, 15);
  const card = (a, live) => `<section class="card udm-appr" data-cid="${a.id}"><div class="row udm-row"><b>${esc(a.device_name || "Enhed")}: ${esc(a.summary)}</b>
      <span class="badge ${a.level >= 4 ? "warn" : ""}">Niveau ${a.level} · ${esc(a.level_name || LEVEL[a.level] || "")}</span></div>
    <p class="muted">Bedt om af ${a.requested_by.startsWith("agent") ? `AI (${esc(a.requested_by.slice(6))})` : "dig"} · ${esc(new Date(a.created_at).toLocaleString("da-DK", { dateStyle: "short", timeStyle: "short" }))}${live && a.expires_at ? ` · udløber ${esc(new Date(a.expires_at).toLocaleTimeString("da-DK", { timeStyle: "short" }))}` : ""}</p>
    ${live ? `<div class="row udm-row"><button class="btn sm" type="button" data-approve>Godkend</button><button class="btn ghost sm" type="button" data-reject>Afvis</button></div>`
      : `<span class="badge ${a.status === "done" ? "ok" : a.status === "failed" ? "bad" : ""}">${esc(statusText(a))}</span>${a.error ? ` <small class="bad-t">${esc(a.error)}</small>` : ""}`}
    <div class="udm-out muted" data-aout></div></section>`;
  body.innerHTML = `<p class="muted">Følsomme handlinger (kameraer, skærmdeling, computere, porte) bliver først sendt til broen, når du har godkendt dem her. AI'en kan aldrig godkende selv. Låse op og slå alarmer fra kan slet ikke lade sig gøre.</p>
    ${pend.length ? pend.map((a) => card(a, true)).join("") : `<div class="empty">Intet venter på dig.</div>`}
    ${done.length ? `<h3>Tidligere</h3>${done.map((a) => card(a, false)).join("")}` : ""}`;
  $$("[data-cid]", body).forEach((c) => {
    const id = +c.dataset.cid, out = $("[data-aout]", c);
    const go = async (fn, b) => {
      b.disabled = true;
      try { const r = await fn(id); out.textContent = r.approval === "approved" ? "Godkendt – broen udfører den nu." : "Afvist."; setTimeout(() => load(true), 1500); }
      catch (e) { out.textContent = errText(e); b.disabled = false; }
    };
    $("[data-approve]", c)?.addEventListener("click", (e) => go(network.approve, e.target));
    $("[data-reject]", c)?.addEventListener("click", (e) => go(network.reject, e.target));
  });
}

function wireCommon(body) {
  $$("[data-open]", body).forEach((b) => (b.onclick = () => openDevice(+b.dataset.open)));
  $$("[data-go-tab]", body).forEach((b) => (b.onclick = () => { tab = b.dataset.goTab; draw(); }));
}
