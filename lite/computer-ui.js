// Computer: forbind din Mac (Jarvis til Mac), styr den med knapper, og se loggen over alt der er sket.
import { $, $$, esc, toast } from "./core.js";
import { ApiError, devices } from "./account.js";

const STATUS = { queued: ["I kø", ""], running: ["Kører", "acc"], done: ["Udført", "ok"], failed: ["Fejlede", "bad"],
  expired: ["Ikke hentet", "warn"], cancelled: ["Annulleret", ""] };
const RISK = ["læser", "harmløs", "ændrer", "skriver/taster", "terminal"];

/** Kommandoen René skal køre på Mac'en. Ren funktion (testes). */
export function pairCommand(code) {
  return `curl -fsSL https://raw.githubusercontent.com/ReneGardos/jarvis/main/mac/get.sh | bash -s -- ${code}`;
}

/** "for 2 min. siden" – ren funktion. */
export function ago(iso, now = Date.now()) {
  if (!iso) return "aldrig";
  const s = Math.max(0, Math.round((now - Date.parse(iso)) / 1000));
  if (s < 60) return "lige nu";
  if (s < 3600) return `for ${Math.round(s / 60)} min. siden`;
  if (s < 86400) return `for ${Math.round(s / 3600)} t. siden`;
  return `for ${Math.round(s / 86400)} d. siden`;
}

let host, busy = false;

async function act(fn, ok) {
  if (busy) return null;
  busy = true;
  try { const r = await fn(); if (ok) toast(ok); return r ?? true; }
  catch (e) { toast(e instanceof ApiError ? e.message : "Fejl: " + e.message, 5000); return null; }
  finally { busy = false; }
}

/** Hurtige handlinger, alle enkelthandlinger og loggen for én computer (vises i Styring → Flere handlinger). */
export function mountPanel(el, d) {
  host = el;
  host.innerHTML = panel(d);
  wirePanel(d);
}

function panel(d) {
  const quick = [["look", "Se skærmen"], ["frontmost", "Aktiv app"], ["battery", "Batteri"], ["eboks_fetch", "Hent e-Boks"]];
  return `<section class="card cmp-panel">
    <div class="row" style="justify-content:space-between;align-items:center">
      <b>${esc(d.name)}</b>
      <span class="badge ${d.online ? "ok" : ""}">${d.online ? "online" : "offline"}</span></div>
    ${d.online ? "" : `<p class="muted">Computeren svarer ikke. Den skal være tændt med Jarvis-hjælperen kørende (<code>jarvis-mac status</code>).</p>`}
    <div class="row cmp-quick">${quick.map(([a, l]) => `<button class="btn sub sm" data-q="${a}" type="button" ${d.online ? "" : "disabled"}>${l}</button>`).join("")}</div>
    <form class="cmp-form" id="cmpForm">
      <select id="cmpAct">
        <option value="computer_task">Lad Jarvis gøre det (hel opgave)</option><option value="open_app">Åbn app</option><option value="open_url">Åbn hjemmeside</option>
        <option value="say">Læs op</option><option value="notify">Vis notifikation</option>
        <option value="type_text">Skriv tekst i aktiv app</option><option value="hotkey">Tryk taster (fx cmd+s)</option>
        <option value="run_shortcut">Kør genvej</option><option value="clipboard_write">Læg i udklipsholder</option>
        <option value="generate_image">Lav billede (ComfyUI)</option><option value="edit_last">Redigér seneste billede (ComfyUI)</option><option value="upscale_last">Opskalér seneste billede 2× (ComfyUI)</option><option value="volume">Lydstyrke (0–100)</option>
      </select>
      <input id="cmpArg" maxlength="2000" placeholder="Fx: find åbningstiderne for genbrugspladsen og læg dem i Noter" required/>
      <button class="btn sm" type="submit" ${d.online ? "" : "disabled"}>Udfør</button>
    </form>
    <div id="cmpResult"></div>
    <h3>Log</h3><div id="cmpLog"><div class="muted">Henter…</div></div>
  </section>`;
}

const ARG_KEY = { computer_task: "task", open_app: "name", open_url: "url", say: "text", notify: "text", type_text: "text", hotkey: "keys",
  run_shortcut: "name", clipboard_write: "text", generate_image: "prompt", edit_last: "prompt", upscale_last: "prompt", volume: "level" };
// Varianter af generate_image: redigér/opskalér det seneste billede Jarvis lavede på Mac'en
const VARIANT = { edit_last: { source: "last", strength: 0.5 }, upscale_last: { source: "last", strength: 0.25, upscale: 2 } };
const PLACE = { computer_task: "Fx: find åbningstiderne for genbrugspladsen og læg dem i Noter", open_app: "Fx Spotify", open_url: "https://…", say: "Tekst der skal læses op", notify: "Besked",
  type_text: "Tekst der skrives hvor markøren står", hotkey: "cmd+s", run_shortcut: "Navn på genvejen",
  clipboard_write: "Tekst", generate_image: "Beskriv billedet (tilføj fx 16:9)", edit_last: "Hvad skal ændres, fx 'gør himlen orange'",
  upscale_last: "Beskriv billedet kort (hjælper detaljerne)", volume: "40" };

function showResult(a) {
  const el = $("#cmpResult");
  if (!a || !el) return;
  const r = a.result || {};
  const [t, c] = STATUS[a.status] || [a.status, ""];
  el.innerHTML = `<div class="${a.status === "done" ? "okbox" : a.status === "failed" ? "warnbox" : "card"}">
    <b>${esc(a.summary)}</b> <span class="badge ${c}">${t}</span>
    ${a.error ? `<div>${esc(a.error)}</div>` : ""}
    ${r.app ? `<div>Aktiv app: <b>${esc(r.app)}</b>${(r.windows || []).length ? ` – ${esc(r.windows.slice(0, 4).join(", "))}` : ""}</div>` : ""}
    ${r.note ? `<div class="muted">${esc(r.note)}</div>` : ""}
    ${r.result || r.letters_text ? `<div class="cmp-answer" style="white-space:pre-wrap;margin-top:6px">${esc(String(r.result || r.letters_text).slice(0, 4000))}</div>` : ""}
    ${(r.log || []).length ? `<details><summary>Sådan gjorde Jarvis (${r.steps || r.log.length} skridt)</summary><ol class="steps-mini">${r.log.slice(-30).map((l) => `<li>${esc(l)}</li>`).join("")}</ol></details>` : ""}
    ${r.image ? `<img class="cmp-shot" src="${esc(r.image)}" alt="Skærmbillede fra ${esc(r.app || "Mac'en")}"/>` : ""}
    ${r.text ? `<details><summary>Tekst på skærmen</summary><pre class="cmp-pre">${esc(String(r.text).slice(0, 4000))}</pre></details>` : ""}
    ${r.path ? `<div class="muted">Gemt: ${esc(r.path)}</div>` : ""}
    ${r.apps ? `<div>${esc(r.apps.join(", "))}</div>` : ""}
    ${a.status === "queued" || a.status === "running" ? `<div class="muted">Computeren arbejder stadig – se loggen om lidt.</div>` : ""}
  </div>`;
}

async function logView(d) {
  const el = $("#cmpLog");
  let rows;
  try { rows = await devices.log(d.id); } catch (e) { el.innerHTML = `<div class="warnbox">${esc(e.message)}</div>`; return; }
  el.innerHTML = rows.length ? `<div class="card" style="padding:4px 16px">${rows.map((a) => {
    const [t, c] = STATUS[a.status] || [a.status, ""];
    return `<div class="item"><div class="body"><button class="linkrow" data-aid="${a.id}" type="button">${esc(a.summary)}</button>
      <div class="sub">${a.requested_by.startsWith("agent") ? "agent" : "dig"} · ${RISK[a.risk] || ""} · ${esc(new Date(a.created_at).toLocaleString("da-DK", { dateStyle: "short", timeStyle: "short" }))}${a.error ? ` · <span class="bad-t">${esc(a.error.slice(0, 100))}</span>` : ""}</div></div>
      <span class="badge ${c}">${t}</span></div>`;
  }).join("")}</div>` : `<div class="empty">Intet er sket endnu.</div>`;
  $$("[data-aid]", el).forEach((b) => (b.onclick = async () => showResult(await act(() => devices.action(+b.dataset.aid)))));
}

function wirePanel(d) {
  const arg = $("#cmpArg"), sel = $("#cmpAct");
  sel.onchange = () => { arg.placeholder = PLACE[sel.value] || ""; arg.type = sel.value === "volume" ? "number" : "text"; };
  $$("[data-q]", host).forEach((b) => (b.onclick = async () => {
    b.disabled = true; $("#cmpResult").innerHTML = `<div class="muted">Venter på ${esc(d.name)}…</div>`;
    const a = await act(() => devices.run(d.id, b.dataset.q, b.dataset.q === "look" ? { ocr: true } : {}));
    b.disabled = false; showResult(a); logView(d);
  }));
  $("#cmpForm").onsubmit = async (e) => {
    e.preventDefault();
    const action = sel.value, v = arg.value.trim();
    if (!v) return;
    const btn = e.target.querySelector("button"); btn.disabled = true;
    $("#cmpResult").innerHTML = `<div class="muted">Venter på ${esc(d.name)}…</div>`;
    const real = VARIANT[action] ? "generate_image" : action;
    const args = { [ARG_KEY[action]]: action === "volume" ? +v : v, ...(VARIANT[action] || {}) };
    if (real === "generate_image") { const m = v.match(/\b(1:1|4:5|5:4|3:2|2:3|4:3|3:4|16:9|9:16)\b/); if (m) args.aspect = m[1]; }
    const a = await act(() => devices.run(d.id, real, args));
    btn.disabled = false; showResult(a); logView(d);
  };
  logView(d);
}

