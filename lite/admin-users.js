// Brugeradministration på serveren (Konto → Brugere). Ejeren (super_admin) ser og styrer alle; en administrator
// (org_admin) kun brugere i egen organisation. Hver bruger har sin egen Jarvis: egne samtaler, minder, opgaver og
// assistent – serveren adskiller dem, og admins kan aldrig læse andres data herfra.
import { $, $$, esc, toast } from "./core.js";
import * as acc from "./account.js";

const STATUS = { active: ["Aktiv", "ok"], pending: ["Afventer", "warn"], suspended: ["Spærret", "bad"] };
let el, me, list = [], view = null; // view: null (liste) | "new" | bruger-id | { created/reset-info }

export function mountUsers(target, user) {
  el = target; me = user; view = null;
  load();
}

async function load() {
  if (!el?.isConnected) return;
  try { list = await acc.admin.users(); draw(); }
  catch (e) { el.innerHTML = `<div class="warnbox">${esc(e.message)}</div>`; }
}

// "restricted" findes i datamodellen, men håndhæves ikke endnu – derfor tilbydes den ikke
const roleOptions = () => me.role === "super_admin" ? ["user", "org_admin", "super_admin"] : ["user"];
const fmt = (d) => d ? new Date(d).toLocaleString("da-DK", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "aldrig";
const appUrl = () => location.origin + location.pathname.replace(/index\.html$/, "");

function draw() {
  if (!el?.isConnected) return;
  if (view === "new") return drawNew();
  if (view && typeof view === "object") return drawCredentials(view);
  if (view) { const u = list.find((x) => x.id === view); if (u) return drawEdit(u); view = null; }
  const order = { pending: 0, active: 1, suspended: 2 };
  const rows = [...list].sort((a, b) => (order[a.status] ?? 3) - (order[b.status] ?? 3) || String(a.name).localeCompare(String(b.name), "da"));
  el.innerHTML = `
    <div class="row" style="justify-content:space-between;align-items:center;margin-bottom:4px">
      <div class="muted" style="font-size:12px">${list.length} konto(er) · hver har sin egen Jarvis</div>
      <button class="btn sm" id="auNew">Ny bruger</button>
    </div>
    ${rows.map((u) => {
      const [st, cls] = STATUS[u.status] || [u.status, ""];
      const self = u.id === me.id;
      return `<div class="item">
        <div class="body"><b>${esc(u.name || u.email)}</b> <span class="badge ${cls}">${esc(st)}</span>${self ? ` <span class="badge acc">dig</span>` : ""}
          <div class="sub">${esc(u.email)}</div>
          <div class="sub">${esc(acc.ROLE_LABEL[u.role] || u.role)} · sidst logget ind ${esc(fmt(u.last_login))}</div></div>
        <div style="display:flex;flex-direction:column;gap:6px;flex:0 0 auto">
          ${u.status === "pending" ? `<button class="btn sm" data-ok="${u.id}">Godkend</button>` : ""}
          ${self ? "" : `<button class="btn sub sm" data-edit="${u.id}">Ret</button>`}</div>
      </div>`;
    }).join("") || `<div class="empty">Ingen brugere endnu.</div>`}`;
  $("#auNew", el).onclick = () => { view = "new"; draw(); };
  $$("[data-edit]", el).forEach((b) => (b.onclick = () => { view = +b.dataset.edit; draw(); }));
  $$("[data-ok]", el).forEach((b) => (b.onclick = async () => {
    b.disabled = true;
    try { await acc.admin.setStatus(+b.dataset.ok, "active"); toast("Konto godkendt"); load(); } catch (e) { toast(e.message, 5000); b.disabled = false; }
  }));
}

function drawNew() {
  const pw = acc.tempPassword();
  el.innerHTML = `
    <form id="auForm" autocomplete="off">
      <b>Ny bruger</b>
      <label>Navn<input name="name" required maxlength="100" autocomplete="off"/></label>
      <label>E-mail<input name="email" type="email" required autocomplete="off"/></label>
      <label>Rolle<select name="role">${roleOptions().map((r) => `<option value="${r}" ${r === "user" ? "selected" : ""}>${esc(acc.ROLE_LABEL[r] || r)}</option>`).join("")}</select></label>
      <label>Navn på brugerens assistent<input name="assistant" value="Jarvis" maxlength="60"/></label>
      <label>Midlertidig adgangskode<input name="password" value="${esc(pw)}" minlength="12" required spellcheck="false" autocomplete="off"/></label>
      <div class="muted" style="font-size:12px">Mindst 12 tegn. Brugeren kan selv skifte den bagefter. Administrator = kan oprette og styre almindelige brugere. Ejer = fuld adgang, også nøgler og modeller.</div>
      <div class="row" style="margin-top:10px"><button class="btn" type="submit">Opret</button><button class="btn ghost" type="button" id="auBack">Annullér</button></div>
      <div class="bad-t" id="auErr" role="alert"></div>
    </form>`;
  $("#auBack", el).onclick = () => { view = null; draw(); };
  $("#auForm", el).onsubmit = async (e) => {
    e.preventDefault();
    const f = new FormData(e.target), btn = e.target.querySelector("[type=submit]");
    btn.disabled = true;
    const body = { display_name: String(f.get("name")).trim(), email: String(f.get("email")).trim(), role: f.get("role"),
      assistant_name: String(f.get("assistant")).trim() || "Jarvis", password: String(f.get("password")) };
    try {
      const u = await acc.admin.create(body);
      list = await acc.admin.users();
      view = { title: `${u.name} er oprettet`, email: u.email, password: body.password };
      draw();
    } catch (x) { $("#auErr", el).textContent = x.message; btn.disabled = false; }
  };
}

function drawEdit(u) {
  const isOwner = me.role === "super_admin";
  el.innerHTML = `
    <form id="auEdit" autocomplete="off">
      <b>${esc(u.name || u.email)}</b><div class="sub muted">${esc(u.email)} · oprettet ${esc(fmt(u.created_at))}</div>
      <label>Navn<input name="name" value="${esc(u.name || "")}" required maxlength="100"/></label>
      <label>Rolle<select name="role">${[...new Set([...roleOptions(), u.role])].map((r) => `<option value="${r}" ${r === u.role ? "selected" : ""}>${esc(acc.ROLE_LABEL[r] || r)}</option>`).join("")}</select></label>
      <label>Status<select name="status">${Object.entries(STATUS).map(([k, [l]]) => `<option value="${k}" ${k === u.status ? "selected" : ""}>${l}</option>`).join("")}</select></label>
      <div class="muted" style="font-size:12px">Spærret = logges ud med det samme og kan ikke logge ind. Dataene bevares.</div>
      <div class="row" style="margin-top:10px"><button class="btn" type="submit">Gem</button><button class="btn ghost" type="button" id="auBack">Tilbage</button></div>
      <div class="bad-t" id="auErr" role="alert"></div>
    </form>
    <div class="row" style="margin-top:14px;border-top:1px solid var(--line);padding-top:12px">
      <button class="btn sub sm" id="auReset">Ny adgangskode</button>
      ${isOwner ? `<button class="btn ghost sm bad-t" id="auDel">Slet bruger</button>` : ""}
    </div>`;
  $("#auBack", el).onclick = () => { view = null; draw(); };
  $("#auEdit", el).onsubmit = async (e) => {
    e.preventDefault();
    const f = new FormData(e.target), patch = {};
    const name = String(f.get("name")).trim();
    if (name !== (u.name || "")) patch.display_name = name;
    if (f.get("role") !== u.role) patch.role = f.get("role");
    if (f.get("status") !== u.status) patch.status = f.get("status");
    if (!Object.keys(patch).length) { view = null; return draw(); }
    try { await acc.admin.update(u.id, patch); toast("Gemt"); view = null; load(); }
    catch (x) { $("#auErr", el).textContent = x.message; }
  };
  $("#auReset", el).onclick = async () => {
    if (!confirm(`Lav en ny adgangskode til ${u.name || u.email}? Brugeren logges ud på alle enheder.`)) return;
    const pw = acc.tempPassword();
    try { await acc.admin.resetPassword(u.id, pw); view = { title: `Ny adgangskode til ${u.name || u.email}`, email: u.email, password: pw }; draw(); }
    catch (x) { toast(x.message, 5000); }
  };
  $("#auDel", el) && ($("#auDel", el).onclick = async () => {
    const typed = prompt(`Slet ${u.name || u.email} og ALLE brugerens data (samtaler, minder, opgaver) for altid?\n\nSkriv brugerens e-mail for at bekræfte:`);
    if (typed === null) return;
    if (typed.trim().toLowerCase() !== u.email.toLowerCase()) return toast("E-mailen passede ikke – intet er slettet", 4000);
    try { await acc.admin.remove(u.id); toast("Brugeren er slettet"); view = null; load(); }
    catch (x) { toast(x.message, 5000); }
  });
}

function drawCredentials(info) {
  const text = `Din Jarvis er klar.\n\nÅbn: ${appUrl()}\nGå til Konto og log ind.\nE-mail: ${info.email}\nAdgangskode: ${info.password}\n\nSkift adgangskoden, når du er logget ind.`;
  el.innerHTML = `
    <div class="okbox"><b>${esc(info.title)}</b>
      <div style="margin-top:6px">Adgangskoden vises kun nu. Send loginoplysningerne til brugeren:</div>
      <pre style="white-space:pre-wrap;user-select:all;margin:10px 0 0;font-size:13px">${esc(text)}</pre></div>
    <div class="row"><button class="btn sm" id="auCopy">Kopiér</button>
      ${navigator.share ? `<button class="btn sub sm" id="auShare">Del</button>` : ""}
      <button class="btn ghost sm" id="auDone">Færdig</button></div>`;
  $("#auCopy", el).onclick = () => (navigator.clipboard?.writeText(text) || Promise.reject()).then(() => toast("Kopieret")).catch(() => toast("Kunne ikke kopiere – markér teksten"));
  $("#auShare", el) && ($("#auShare", el).onclick = () => navigator.share({ text }).catch(() => {}));
  $("#auDone", el).onclick = () => { view = null; draw(); };
}
