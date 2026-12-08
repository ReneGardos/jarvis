// Brugere (egen side): ejeren (super_admin) ser og styrer alle konti; en administrator (org_admin) kun brugere i egen
// organisation. Hver bruger har sin egen Jarvis. Ejeren kan LÆSE en brugers data – det logges, og brugeren kan se det.
// Bygget til telefonen først: kort i en liste, detaljer og formularer i et bundark (midt på skærmen på computer).
import { $, $$, esc, toast, FEATURES } from "./core.js";
import * as acc from "./account.js";
import { ic } from "./icons.js";
import { monogram } from "./company.js";

const STATUS = { active: ["Aktiv", "ok"], pending: ["Venter", "warn"], suspended: ["Spærret", "bad"] };
const ROLE_INFO = {
  user: ["Bruger", "Sin egen Jarvis. Ser kun egne data."],
  org_admin: ["Administrator", "Kan oprette og styre almindelige brugere."],
  super_admin: ["Ejer", "Fuld adgang: alle brugere, nøgler, modeller og brugernes data."],
  restricted: ["Begrænset", "Gammel rolle."],
};
const TONES = ["var(--accent)", "var(--accent2)", "var(--ok)", "var(--warn)", "color-mix(in srgb, var(--accent2) 55%, var(--bad))", "color-mix(in srgb, var(--accent) 50%, var(--ok))"];
const tone = (s) => TONES[[...String(s)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % TONES.length];
const avatar = (u, cls = "") => `<span class="mk tm-av ${cls}" style="--c:${tone(u.email)}" aria-hidden="true">${esc(monogram(u.name || u.email))}<i class="tm-dot ${STATUS[u.status]?.[1] || ""}"></i></span>`;

let host, nav, me, list = [], filter = "all", query = "";

/** Relativ tid på dansk: "lige nu", "for 5 min. siden", "i går", "3. dec." */
export function ago(t, now = Date.now()) {
  if (!t) return "aldrig";
  const ms = typeof t === "number" ? t : Date.parse(t);
  if (!Number.isFinite(ms)) return "aldrig";
  const s = Math.max(0, (now - ms) / 1000);
  if (s < 60) return "lige nu";
  if (s < 3600) return `for ${Math.floor(s / 60)} min. siden`;
  if (s < 86400) return `for ${Math.floor(s / 3600)} t siden`;
  if (s < 172800) return "i går";
  if (s < 7 * 86400) return `for ${Math.floor(s / 86400)} dage siden`;
  return new Date(ms).toLocaleDateString("da-DK", { day: "numeric", month: "short", ...(s > 300 * 86400 ? { year: "numeric" } : {}) });
}
const fullDate = (t) => t ? new Date(typeof t === "number" ? t : Date.parse(t)).toLocaleString("da-DK", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "";
const appUrl = () => location.origin + location.pathname.replace(/index\.html$/, "");
const copy = (text, label = "Kopieret") => (navigator.clipboard?.writeText(text) || Promise.reject()).then(() => toast(label)).catch(() => toast("Kunne ikke kopiere – markér teksten"));

// ------------------------------------------------------------------ siden
export async function renderTeam(mount, { go } = {}) {
  host = mount; nav = go;
  me = acc.cachedUser();
  if (!acc.isConnected() || !acc.isAdmin(me)) {
    host.innerHTML = `<div class="tm"><h2>Brugere</h2><div class="warnbox">Kun ejeren og administratorer kan styre brugere.</div></div>`;
    return;
  }
  host.innerHTML = `<div class="tm">
    <div class="tm-head">
      <div><h2>Brugere</h2><p class="muted">Hver bruger har sin egen Jarvis</p></div>
      <button class="btn tm-new" id="tmNew" type="button">${ic("plus", 18)}<span>Ny bruger</span></button>
    </div>
    <div class="tm-tools">
      <div class="tm-chips" role="tablist" aria-label="Filtrér"></div>
      <label class="tm-search">${ic("search", 18)}<input id="tmQ" type="search" placeholder="Søg navn eller e-mail" autocomplete="off" aria-label="Søg brugere" value="${esc(query)}"/></label>
    </div>
    <div class="tm-list" id="tmList"><div class="tm-skel"></div><div class="tm-skel"></div><div class="tm-skel"></div></div>
  </div>`;
  $("#tmNew").onclick = openCreate;
  $("#tmQ").oninput = (e) => { query = e.target.value; drawList(); };
  try { me = await acc.refreshMe(); } catch {}
  await load();
}

async function load() {
  try { list = await acc.admin.users(); }
  catch (e) { const el = $("#tmList"); if (el) el.innerHTML = `<div class="warnbox">${esc(e.message)}</div>`; return; }
  drawList();
}

function drawList() {
  const el = $("#tmList"), chips = $(".tm-chips");
  if (!el?.isConnected) return;
  const n = (s) => list.filter((u) => u.status === s).length;
  const tabs = [["all", "Alle", list.length], ["active", "Aktive", n("active")], ["pending", "Venter", n("pending")], ["suspended", "Spærret", n("suspended")]];
  chips.innerHTML = tabs.filter(([k, , c]) => k === "all" || k === "active" || c || filter === k).map(([k, label, c]) =>
    `<button type="button" role="tab" aria-selected="${filter === k}" class="tm-chip ${filter === k ? "on" : ""} ${k === "pending" && c ? "hot" : ""}" data-f="${k}">${label}<b>${c}</b></button>`).join("");
  $$("[data-f]", chips).forEach((b) => (b.onclick = () => { filter = b.dataset.f; drawList(); }));
  const q = query.trim().toLowerCase();
  const order = { pending: 0, active: 1, suspended: 2 };
  const rows = list.filter((u) => (filter === "all" || u.status === filter) && (!q || `${u.name} ${u.email}`.toLowerCase().includes(q)))
    .sort((a, b) => (order[a.status] ?? 3) - (order[b.status] ?? 3) || (a.id === me.id ? -1 : b.id === me.id ? 1 : 0)
      || String(a.name || a.email).localeCompare(String(b.name || b.email), "da"));
  el.innerHTML = rows.length ? rows.map(row).join("") : `<div class="tm-empty">${ic("people", 28)}<div>${q ? "Ingen brugere matcher søgningen." : "Ingen her endnu."}</div>
    ${!q && filter === "all" ? `<button class="btn sm" type="button" data-new>Opret den første</button>` : ""}</div>`;
  $$("[data-open]", el).forEach((b) => (b.onclick = () => openDetail(+b.dataset.open)));
  $$("[data-ok]", el).forEach((b) => (b.onclick = (e) => { e.stopPropagation(); setStatus(+b.dataset.ok, "active", b); }));
  $$("[data-no]", el).forEach((b) => (b.onclick = (e) => { e.stopPropagation(); setStatus(+b.dataset.no, "suspended", b); }));
  $("[data-new]", el)?.addEventListener("click", openCreate);
}

function row(u) {
  const self = u.id === me.id, [st, cls] = STATUS[u.status] || [u.status, ""];
  return `<div class="tm-card ${u.status}">
    <button class="tm-row" type="button" data-open="${u.id}" aria-label="${esc(u.name || u.email)}">
      ${avatar(u)}
      <span class="tm-main">
        <span class="tm-name">${esc(u.name || u.email)}${self ? `<span class="tm-pill acc">dig</span>` : ""}</span>
        <span class="tm-mail">${esc(u.email)}</span>
        <span class="tm-meta"><span class="tm-pill">${esc(ROLE_INFO[u.role]?.[0] || u.role)}</span>${u.role === "user" && Array.isArray(u.features) ? `<span class="tm-pill">${u.features.length} af ${Object.keys(FEATURES).length} dele</span>` : ""}${u.status === "active" ? `<span>${u.last_login ? "Aktiv " + esc(ago(u.last_login)) : "Har ikke logget ind endnu"}</span>` : `<span class="${cls}-t">${esc(st)}</span>`}</span>
      </span>
      <span class="tm-chev">${ic("chevron", 18)}</span>
    </button>
    ${u.status === "pending" ? `<div class="tm-ask"><span>Vil gerne bruge Jarvis</span><button class="btn sm" type="button" data-ok="${u.id}">Godkend</button><button class="btn ghost sm" type="button" data-no="${u.id}">Afvis</button></div>` : ""}
  </div>`;
}

async function setStatus(id, status, btn) {
  if (btn) btn.disabled = true;
  try {
    const u = await acc.admin.update(id, { status });
    list = list.map((x) => (x.id === id ? { ...x, ...u } : x));
    toast(status === "active" ? "Godkendt – brugeren kan logge ind" : status === "suspended" ? "Spærret og logget ud" : "Gemt");
    drawList();
    return true;
  } catch (e) { toast(e.message, 5000); if (btn) btn.disabled = false; return false; }
}

// ------------------------------------------------------------------ bundark
function sheet() {
  document.getElementById("tmSheet")?.remove();
  const wrap = document.createElement("div");
  wrap.className = "sheet-wrap tm-wrap"; wrap.id = "tmSheet";
  wrap.innerHTML = `<div class="sheet-bg"></div><div class="sheet-panel tm-sheet" role="dialog" aria-modal="true"><div class="sheet-grip"></div><div class="tm-sheet-body"></div></div>`;
  document.body.appendChild(wrap);
  const body = $(".tm-sheet-body", wrap), panel = $(".tm-sheet", wrap);
  const onKey = (e) => { if (e.key === "Escape") close(); };
  const close = () => { wrap.remove(); removeEventListener("keydown", onKey); };
  addEventListener("keydown", onKey);
  $(".sheet-bg", wrap).onclick = close;
  return { wrap, body, close, set: (html) => { body.innerHTML = html; $$("[data-close]", body).forEach((b) => (b.onclick = close)); panel.scrollTop = 0; } };
}
const sheetHead = (title, sub = "", back = false) => `<div class="tm-sh">
  ${back ? `<button class="iconbtn" type="button" data-back aria-label="Tilbage">${ic("back", 20)}</button>` : ""}
  <div class="tm-sh-t">${title ? `<h3>${title}</h3>` : ""}${sub ? `<div class="muted">${sub}</div>` : ""}</div>
  <button class="iconbtn" type="button" data-close aria-label="Luk">${ic("close", 20)}</button></div>`;

const roleSeg = (cur, opts) => `<div class="tm-seg" role="radiogroup" aria-label="Rolle">${opts.map((r) =>
  `<button type="button" role="radio" aria-checked="${r === cur}" class="${r === cur ? "on" : ""}" data-role="${r}">${esc(ROLE_INFO[r][0])}</button>`).join("")}</div>
  <div class="tm-hint" id="tmRoleHint">${esc(ROLE_INFO[cur]?.[1] || "")}</div>`;
function wireSeg(root, onChange) {
  $$("[data-role]", root).forEach((b) => (b.onclick = () => {
    $$("[data-role]", root).forEach((x) => { x.classList.toggle("on", x === b); x.setAttribute("aria-checked", x === b); });
    $("#tmRoleHint", root).textContent = ROLE_INFO[b.dataset.role][1];
    onChange(b.dataset.role);
  }));
}
// "restricted" findes i datamodellen, men håndhæves ikke endnu – derfor tilbydes den ikke
const roleOptions = () => (me.role === "super_admin" ? ["user", "org_admin", "super_admin"] : ["user"]);

// ------------------------------------------------------------------ adgang pr. bruger
/** Kontakter for funktioner. all = true betyder "alt, også nye funktioner" (features = null på serveren). */
function featureBox(features) {
  const all = features == null, on = new Set(all ? Object.keys(FEATURES) : features);
  return `<div class="tm-feats">
    <label class="tm-sw tm-sw-all"><span><b>Alt</b><small>Også nye dele, der kommer til</small></span><input type="checkbox" data-all ${all ? "checked" : ""}/><i></i></label>
    ${Object.entries(FEATURES).map(([k, f]) => `<label class="tm-sw"><span>${esc(f.label)}</span><input type="checkbox" data-feat="${k}" ${on.has(k) ? "checked" : ""} ${all ? "disabled" : ""}/><i></i></label>`).join("")}
    <div class="tm-hint">Chat, tale, opgaver, viden og indstillinger har alle altid. Det slåede fra skjules i appen og spærres på serveren.</div>
  </div>`;
}
function wireFeatures(root, onChange = () => {}) {
  const allBox = $("[data-all]", root), boxes = $$("[data-feat]", root);
  allBox.onchange = () => { boxes.forEach((b) => { b.disabled = allBox.checked; if (allBox.checked) b.checked = true; }); onChange(); };
  boxes.forEach((b) => (b.onchange = onChange));
  return () => (allBox.checked ? null : boxes.filter((b) => b.checked).map((b) => b.dataset.feat));
}
const sameFeatures = (a, b) => (a == null && b == null) || (Array.isArray(a) && Array.isArray(b) && [...a].sort().join() === [...b].sort().join());

// ------------------------------------------------------------------ ny bruger
function openCreate() {
  const sh = sheet();
  let role = "user", how = "invite";
  sh.set(`${sheetHead("Ny bruger", "Får sin egen Jarvis med egne samtaler og minder")}
    <form id="tmForm" class="tm-form" autocomplete="off" novalidate>
      <label class="tm-field"><span>Navn</span><input name="name" required maxlength="100" placeholder="Fx Lise Hansen" autocomplete="off" enterkeyhint="next"/></label>
      <label class="tm-field"><span>E-mail</span><input name="email" type="email" inputmode="email" required placeholder="lise@eksempel.dk" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="next"/></label>
      <div class="tm-field"><span>Rolle</span>${roleSeg(role, roleOptions())}</div>
      <div class="tm-field"><span>Sådan logger brugeren ind</span>
        <div class="tm-seg" role="radiogroup" aria-label="Login"><button type="button" role="radio" class="on" aria-checked="true" data-how="invite">Invitationslink</button><button type="button" role="radio" aria-checked="false" data-how="password">Adgangskode</button></div>
        <div class="tm-hint" id="tmHowHint">Du sender et link. Brugeren vælger selv sin adgangskode og er logget ind med det samme. Linket virker i 7 dage.</div>
        <div class="tm-pw" id="tmPwRow" hidden><input name="password" value="${esc(acc.tempPassword())}" minlength="12" spellcheck="false" autocomplete="off" autocapitalize="off" aria-label="Midlertidig adgangskode"/>
          <button class="iconbtn" type="button" data-regen aria-label="Lav en ny">${ic("refresh", 18)}</button></div></div>
      <details class="tm-more"><summary>Mere: assistentens navn og adgang</summary>
        <label class="tm-field"><span>Assistentens navn</span><input name="assistant" maxlength="60" placeholder="Brugeren vælger selv ved første login" autocomplete="off"/></label>
        <div class="tm-field" id="tmFeatField"><span>Adgang</span>${featureBox(null)}</div>
      </details>
      <div class="tm-err" id="tmErr" role="alert"></div>
      <button class="btn tm-big" type="submit">Opret og lav invitation</button>
    </form>`);
  const f = $("#tmForm", sh.body), submit = $("[type=submit]", f);
  wireSeg(f, (r) => { role = r; $("#tmFeatField", f).hidden = r !== "user"; });
  const readFeatures = wireFeatures(f);
  $$("[data-how]", f).forEach((b) => (b.onclick = () => {
    how = b.dataset.how;
    $$("[data-how]", f).forEach((x) => { x.classList.toggle("on", x === b); x.setAttribute("aria-checked", x === b); });
    $("#tmPwRow", f).hidden = how !== "password";
    $("#tmHowHint", f).textContent = how === "invite" ? "Du sender et link. Brugeren vælger selv sin adgangskode og er logget ind med det samme. Linket virker i 7 dage."
      : "Du giver brugeren en midlertidig adgangskode, som de skifter efter første login.";
    submit.textContent = how === "invite" ? "Opret og lav invitation" : "Opret bruger";
  }));
  $("[data-regen]", f).onclick = () => { f.password.value = acc.tempPassword(); };
  if (matchMedia("(min-width: 768px)").matches) setTimeout(() => f.name.focus(), 300);
  f.onsubmit = async (e) => {
    e.preventDefault();
    const err = $("#tmErr", f);
    const fail = (input, msg) => { err.textContent = msg; input.focus(); input.classList.add("bad"); setTimeout(() => input.classList.remove("bad"), 1400); };
    const body = { display_name: f.name.value.trim(), email: f.email.value.trim(), role,
      assistant_name: f.assistant.value.trim() || "Jarvis", ...(how === "password" ? { password: f.password.value } : {}),
      ...(role === "user" && readFeatures() ? { features: readFeatures() } : {}) };
    err.textContent = "";
    if (!body.display_name) return fail(f.name, "Skriv brugerens navn.");
    if (!/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(body.email)) return fail(f.email, "Skriv en gyldig e-mailadresse.");
    if (how === "password" && body.password.length < 12) return fail(f.password, "Adgangskoden skal være mindst 12 tegn.");
    if (role === "user" && Array.isArray(body.features) && !body.features.length && !confirm("Brugeren får kun chat, tale, opgaver og viden. Fortsæt?")) return;
    submit.disabled = true; submit.classList.add("busy");
    try {
      const u = await acc.admin.create(body);
      const { invite_token, ...row } = u;
      list = [row, ...list.filter((x) => x.id !== row.id)];
      drawList();
      if (invite_token) inviteResult(sh, { title: `${esc(row.name || body.display_name)} er oprettet`, user: row, token: invite_token });
      else credentials(sh, { title: `${esc(row.name || body.display_name)} er oprettet`, user: row, password: body.password });
    } catch (x) { err.textContent = x.message; submit.disabled = false; submit.classList.remove("busy"); }
  };
}

function inviteResult(sh, { title, user, token, back }) {
  const link = acc.inviteUrl(token);
  const first = esc((user.name || "brugeren").split(" ")[0]);
  const text = `Hej ${(user.name || "").split(" ")[0]}\n\nDu har fået din egen Jarvis – en personlig AI-assistent. Åbn linket, vælg en adgangskode, og så er du i gang:\n${link}\n\nLinket virker i 7 dage. Bemærk: ejeren af denne Jarvis kan se dine data.`;
  sh.set(`${sheetHead("", "", !!back)}
    <div class="tm-done">${ic("send", 28)}</div>
    <h3 class="tm-center">${title}</h3>
    <p class="tm-center muted">Send invitationen til ${first}. Linket virker én gang og i 7 dage.</p>
    <div class="tm-cred"><div class="tm-cred-row"><span class="tm-cred-k">Link</span><code class="tm-link-code">${esc(link)}</code><button class="iconbtn" type="button" data-copy aria-label="Kopiér link">${ic("copy", 17)}</button></div>
      <div class="tm-cred-row"><span class="tm-cred-k">E-mail</span><code>${esc(user.email)}</code></div></div>
    <div class="tm-actions">
      ${navigator.share ? `<button class="btn tm-big" type="button" id="tmShare">${ic("send", 18)}<span>Send til ${first}</span></button>` : ""}
      <a class="btn ${navigator.share ? "sub" : ""} tm-big" id="tmMail" href="mailto:${encodeURIComponent(user.email)}?subject=${encodeURIComponent("Din Jarvis er klar")}&body=${encodeURIComponent(text)}">${ic("mail", 18)}<span>Send som mail</span></a>
      <button class="btn sub tm-big" type="button" id="tmCopyAll">${ic("copy", 18)}<span>Kopiér besked</span></button>
      <button class="btn ghost tm-big" type="button" data-close>Færdig</button>
    </div>`);
  $("[data-copy]", sh.body).onclick = () => copy(link, "Link kopieret");
  $("#tmCopyAll", sh.body).onclick = () => copy(text, "Invitation kopieret");
  $("#tmShare", sh.body)?.addEventListener("click", () => navigator.share({ title: "Din Jarvis er klar", text }).catch(() => {}));
  $("[data-back]", sh.body)?.addEventListener("click", back);
}

// ------------------------------------------------------------------ detaljer
function openDetail(id, sh = sheet()) {
  const u = list.find((x) => x.id === id);
  if (!u) return sh.close();
  const self = u.id === me.id, owner = me.role === "super_admin";
  const [st, cls] = STATUS[u.status] || [u.status, ""];
  const canRole = !self && (owner || !["org_admin", "super_admin"].includes(u.role));
  sh.set(`${sheetHead("", "")}
    <div class="tm-hero">${avatar(u, "xl")}
      <h3>${esc(u.name || u.email)}</h3>
      <div class="muted">${esc(u.email)}</div>
      <div class="tm-hero-tags"><span class="badge ${cls}">${esc(st)}</span><span class="badge">${esc(ROLE_INFO[u.role]?.[0] || u.role)}</span></div>
    </div>
    <div class="tm-facts"><div><span>Sidst logget ind</span><b>${esc(ago(u.last_login))}</b></div><div><span>Oprettet</span><b>${esc(ago(u.created_at))}</b></div></div>
    ${self ? `<div class="tm-note">Det er dig. Navn og adgangskode ændrer du under Konto.</div>
      <button class="btn sub tm-big" type="button" id="tmToAcc">${ic("user", 18)}<span>Gå til Konto</span></button>` : `
    <div class="tm-grid">
      ${owner ? `<button type="button" class="tm-act" data-act="data">${ic("book", 22)}<b>Se data</b><small>Samtaler, minder, opgaver</small></button>` : ""}
      <button type="button" class="tm-act" data-act="invite">${ic("key", 22)}<b>Nyt login-link</b><small>Vælger selv ny adgangskode</small></button>
      ${u.status === "suspended" ? `<button type="button" class="tm-act" data-act="open">${ic("unlock", 22)}<b>Genåbn</b><small>Kan logge ind igen</small></button>`
        : u.status === "pending" ? `<button type="button" class="tm-act" data-act="open">${ic("check", 22)}<b>Godkend</b><small>Kan logge ind</small></button>`
        : `<button type="button" class="tm-act" data-act="block">${ic("lock", 22)}<b>Spær</b><small>Logges ud med det samme</small></button>`}
      ${owner ? `<button type="button" class="tm-act danger" data-act="delete">${ic("trash", 22)}<b>Slet</b><small>Fjerner alle data</small></button>` : ""}
    </div>
    <div class="tm-confirm" id="tmConfirm" hidden></div>
    <div class="tm-sec">Brug</div>
    <div class="tm-usage" id="tmUsage"><div class="tm-skel" style="height:120px"></div></div>
    ${u.role === "user" ? `<div class="tm-sec">Adgang</div>
    <form id="tmAccess" class="tm-form">${featureBox(u.features)}<button class="btn tm-big" type="submit" disabled>Gem adgang</button></form>`
      : `<div class="tm-sec">Adgang</div><div class="tm-hint" style="margin-bottom:6px">${esc(ROLE_INFO[u.role]?.[0] || "")} har altid adgang til alt.</div>`}
    <form class="tm-form tm-edit" id="tmEdit" autocomplete="off">
      <div class="tm-sec">Oplysninger</div>
      <label class="tm-field"><span>Navn</span><input name="name" value="${esc(u.name || "")}" required maxlength="100"/></label>
      ${canRole ? `<div class="tm-field"><span>Rolle</span>${roleSeg(u.role, [...new Set([...roleOptions(), u.role])].filter((r) => ROLE_INFO[r]))}</div>` : ""}
      <div class="tm-err" id="tmErr" role="alert"></div>
      <button class="btn tm-big" type="submit" disabled>Gem ændringer</button>
    </form>
    <div class="tm-sec">Sikkerhed</div>
    <div class="tm-safe">
      <button type="button" class="btn sub tm-big" data-act="logout">${ic("lock", 18)}<span>Log ud på alle enheder</span></button>
      <button type="button" class="btn ghost tm-big" data-act="reset">${ic("key", 18)}<span>Giv en midlertidig adgangskode</span></button>
    </div>`}`);
  $("#tmToAcc", sh.body)?.addEventListener("click", () => { sh.close(); nav?.("account"); });
  if (self) return;
  loadUsage(u, $("#tmUsage", sh.body));
  const af = $("#tmAccess", sh.body);
  if (af) {
    const btn = $("[type=submit]", af);
    const read = wireFeatures(af, () => { btn.disabled = sameFeatures(read(), u.features); });
    af.onsubmit = async (e) => {
      e.preventDefault();
      const feats = read();
      btn.disabled = true; btn.classList.add("busy");
      try {
        const nu = await acc.admin.update(u.id, feats == null ? { all_features: true } : { features: feats });
        list = list.map((x) => (x.id === u.id ? { ...x, ...nu } : x));
        drawList(); toast("Adgang gemt – gælder næste gang appen åbnes"); openDetail(u.id, sh);
      } catch (x) { toast(x.message, 5000); btn.disabled = false; btn.classList.remove("busy"); }
    };
  }
  const f = $("#tmEdit", sh.body), save = $("[type=submit]", f);
  let role = u.role;
  const dirty = () => { save.disabled = f.name.value.trim() === (u.name || "") && role === u.role; };
  f.name.oninput = dirty;
  if (canRole) wireSeg(f, (r) => { role = r; dirty(); });
  f.onsubmit = async (e) => {
    e.preventDefault();
    const patch = {}, name = f.name.value.trim();
    if (!name) return ($("#tmErr", f).textContent = "Navnet må ikke være tomt.");
    if (name !== (u.name || "")) patch.display_name = name;
    if (role !== u.role) patch.role = role;
    save.disabled = true; save.classList.add("busy");
    try {
      const nu = await acc.admin.update(u.id, patch);
      list = list.map((x) => (x.id === u.id ? { ...x, ...nu } : x));
      drawList(); toast("Gemt"); openDetail(u.id, sh);
    } catch (x) { $("#tmErr", f).textContent = x.message; save.classList.remove("busy"); dirty(); }
  };
  const conf = $("#tmConfirm", sh.body);
  const ask = (html, onYes) => {
    conf.hidden = false; conf.innerHTML = html;
    conf.scrollIntoView({ block: "nearest", behavior: "smooth" });
    $("[data-no]", conf).onclick = () => { conf.hidden = true; conf.innerHTML = ""; };
    $("[data-yes]", conf).onclick = (e) => onYes(e.currentTarget);
  };
  $$("[data-act]", sh.body).forEach((b) => (b.onclick = () => {
    const a = b.dataset.act, name = esc(u.name || u.email);
    if (a === "data") return showData(u, sh);
    if (a === "open") return setStatus(u.id, "active").then((ok) => ok && openDetail(u.id, sh));
    if (a === "block") return ask(`<b>Spær ${name}?</b><p>Brugeren logges ud på alle enheder og kan ikke logge ind, før du genåbner. Data bevares.</p>
      <div class="row"><button class="btn sm" type="button" data-yes>Spær</button><button class="btn ghost sm" type="button" data-no>Annullér</button></div>`,
      (btn) => { btn.disabled = true; setStatus(u.id, "suspended").then((ok) => ok && openDetail(u.id, sh)); });
    if (a === "invite") return ask(`<b>Nyt login-link til ${name}?</b><p>Brugeren vælger selv en ny adgangskode via linket. Den gamle virker, indtil linket bruges. Ældre links holder op med at virke.</p>
      <div class="row"><button class="btn sm" type="button" data-yes>Lav link</button><button class="btn ghost sm" type="button" data-no>Annullér</button></div>`,
      async (btn) => {
        btn.disabled = true;
        try { const r = await acc.admin.invite(u.id); inviteResult(sh, { title: "Nyt login-link", user: u, token: r.invite_token, back: () => openDetail(u.id, sh) }); }
        catch (x) { toast(x.message, 5000); btn.disabled = false; }
      });
    if (a === "logout") return ask(`<b>Log ${name} ud på alle enheder?</b><p>Brugeren skal logge ind igen. Intet slettes.</p>
      <div class="row"><button class="btn sm" type="button" data-yes>Log ud</button><button class="btn ghost sm" type="button" data-no>Annullér</button></div>`,
      async (btn) => {
        btn.disabled = true;
        try { await acc.admin.logoutUser(u.id); toast(`${u.name || u.email} er logget ud overalt`); openDetail(u.id, sh); }
        catch (x) { toast(x.message, 5000); btn.disabled = false; }
      });
    if (a === "reset") return ask(`<b>Ny adgangskode til ${name}?</b><p>Den gamle holder op med at virke, og brugeren logges ud overalt.</p>
      <div class="row"><button class="btn sm" type="button" data-yes>Lav ny</button><button class="btn ghost sm" type="button" data-no>Annullér</button></div>`,
      async (btn) => {
        btn.disabled = true;
        const pw = acc.tempPassword();
        try { await acc.admin.resetPassword(u.id, pw); credentials(sh, { title: "Ny adgangskode", user: u, password: pw, back: () => openDetail(u.id, sh) }); }
        catch (x) { toast(x.message, 5000); btn.disabled = false; }
      });
    if (a === "delete") {
      ask(`<b>Slet ${name} for altid?</b><p>Alle samtaler, minder, opgaver og indstillinger slettes og kan ikke hentes tilbage. Skriv e-mailen for at bekræfte.</p>
        <input type="email" placeholder="${esc(u.email)}" autocomplete="off" autocapitalize="off" spellcheck="false" aria-label="Skriv brugerens e-mail"/>
        <div class="row"><button class="btn sm danger" type="button" data-yes disabled>Slet for altid</button><button class="btn ghost sm" type="button" data-no>Annullér</button></div>`,
        async (btn) => {
          btn.disabled = true;
          try { await acc.admin.remove(u.id); list = list.filter((x) => x.id !== u.id); drawList(); sh.close(); toast(`${u.name || u.email} er slettet`); }
          catch (x) { toast(x.message, 5000); btn.disabled = false; }
        });
      const i = $("input", conf), y = $("[data-yes]", conf);
      i.oninput = () => { y.disabled = i.value.trim().toLowerCase() !== u.email.toLowerCase(); };
    }
  }));
}

// ------------------------------------------------------------------ brug (ingen indhold – kun tal)
const NUM = [["conversations", "Samtaler"], ["messages", "Beskeder"], ["memories", "Minder"], ["tasks", "Opgaver"]];
async function loadUsage(u, el) {
  if (!el) return;
  let x;
  try { x = await acc.admin.usage(u.id); }
  catch (e) { el.innerHTML = `<div class="tm-hint">${esc(e.status === 404 || e.status === 405 ? "Overblikket kræver den nyeste server." : e.message)}</div>`; return; }
  if (!el.isConnected) return;
  const val = (k) => (k === "messages" ? x.messages : x.counts?.[k] || 0);
  el.innerHTML = `<div class="tm-stats">${NUM.map(([k, l]) => `<div><b>${val(k).toLocaleString("da-DK")}</b><span>${l}</span></div>`).join("")}</div>
    <div class="tm-kv">
      <div><span>Sidst synkroniseret</span><b>${esc(ago(x.last_sync))}</b></div>
      <div><span>Logins (30 dage)</span><b>${x.logins_30d}</b></div>
      <div><span>Server-AI (30 dage)</span><b>${x.ai_30d.calls ? `${x.ai_30d.calls} kald · ${x.ai_30d.cost_dkk.toLocaleString("da-DK")} kr.` : "Ikke brugt"}</b></div>
      <div><span>Data på serveren</span><b>${x.data_kb.toLocaleString("da-DK")} KB</b></div>
    </div>
    <div class="tm-devs">${x.devices.length ? x.devices.map((d) => `<span class="tm-pill">${esc(d.device)} · ${esc(ago(d.since))}</span>`).join("") : `<span class="tm-hint">Ikke logget ind på nogen enhed lige nu.</span>`}</div>
    <div class="tm-hint">Kun tal – intet indhold. Almindelig chat i appen tælles ikke med i AI-forbruget (den går uden om serveren).</div>`;
}

// ------------------------------------------------------------------ brugerens data (kun ejeren, kun læsning)
function itemTitle(key, it) {
  if (key === "conversations") return it.title || "Samtale";
  if (key === "memories") return it.content || "";
  if (key === "profile") return [it.navn, it.firma].filter(Boolean).join(" · ") || "Profil";
  return it.title || it.name || it.navn || it.content || it.text || String(it.id || "");
}
function itemSub(key, it) {
  if (key === "conversations") return `${(it.messages || []).filter((m) => m.role === "user" || m.role === "assistant").length} beskeder · ${ago(it.createdAt)}`;
  if (key === "tasks") return [it.done ? "Færdig" : "Åben", it.due ? "frist " + fullDate(it.due) : ""].filter(Boolean).join(" · ");
  if (key === "profile") return it.om || "";
  return it.createdAt || it.updatedAt ? ago(it.createdAt || it.updatedAt) : "";
}
const short = (v, n) => { const t = typeof v === "string" ? v : JSON.stringify(v); return t.length > n ? t.slice(0, n) + "…" : t; };

async function showData(u, sh) {
  const who = esc(u.name || u.email);
  sh.set(`${sheetHead(`${who}s data`, "Henter…", true)}<div class="tm-skel"></div><div class="tm-skel"></div>`);
  $("[data-back]", sh.body).onclick = () => openDetail(u.id, sh);
  let data;
  try { data = acc.summarizeUserData(await acc.admin.data(u.id)); }
  catch (x) { sh.set(`${sheetHead("Kunne ikke hente data", "", true)}<div class="warnbox">${esc(x.message)}</div>`); $("[data-back]", sh.body).onclick = () => openDetail(u.id, sh); return; }
  let tab = data.sections[0]?.key;
  const draw = () => {
    const sec = data.sections.find((s) => s.key === tab);
    sh.set(`${sheetHead(`${who}s data`, "Kun læsning · visningen er logget, og brugeren kan se det", true)}
      ${sec ? `<div class="tm-tabs" role="tablist">${data.sections.map((s) => `<button type="button" role="tab" aria-selected="${s.key === tab}" class="tm-chip ${s.key === tab ? "on" : ""}" data-tab="${esc(s.key)}">${esc(s.label)}<b>${s.items.length}</b></button>`).join("")}</div>
      <div class="tm-dlist">${sec.items.slice(0, 300).map((it, i) => `<button type="button" class="tm-ditem" ${sec.key === "conversations" ? `data-conv="${i}"` : "disabled"}>
        <span class="tm-main"><span class="tm-name">${esc(short(itemTitle(sec.key, it), 140))}</span><span class="tm-mail">${esc(short(itemSub(sec.key, it), 160))}</span></span>
        ${sec.key === "conversations" ? `<span class="tm-chev">${ic("chevron", 18)}</span>` : ""}</button>`).join("")}
        ${sec.items.length > 300 ? `<div class="tm-hint">… og ${sec.items.length - 300} flere</div>` : ""}</div>`
      : `<div class="tm-empty">${ic("book", 28)}<div>Intet synkroniseret endnu.<br><span class="muted">Data kommer, når ${esc((u.name || "brugeren").split(" ")[0])} har brugt appen logget ind.</span></div></div>`}
      ${data.server.length ? `<div class="tm-hint" style="margin-top:12px">Også på serveren: ${data.server.map((x) => `${esc(x.table)} (${x.count})`).join(", ")}</div>` : ""}`);
    $("[data-back]", sh.body).onclick = () => openDetail(u.id, sh);
    $$("[data-tab]", sh.body).forEach((b) => (b.onclick = () => { tab = b.dataset.tab; draw(); }));
    $$("[data-conv]", sh.body).forEach((b) => (b.onclick = () => thread(sec.items[+b.dataset.conv])));
  };
  const thread = (c) => {
    const msgs = (c.messages || []).filter((m) => (m.role === "user" || m.role === "assistant") && m.content);
    sh.set(`${sheetHead(esc(short(c.title || "Samtale", 60)), `${msgs.length} beskeder · ${esc(fullDate(c.createdAt))}`, true)}
      <div class="tm-thread">${msgs.map((m) => `<div class="tm-bub ${m.role === "user" ? "me" : ""}"><div class="tm-bub-t">${esc(short(m.content, 6000))}</div><small>${m.role === "user" ? esc((u.name || "Bruger").split(" ")[0]) : "Assistent"} · ${esc(fullDate(m.ts))}</small></div>`).join("")
        || `<div class="tm-hint">Ingen beskeder.</div>`}</div>`);
    $("[data-back]", sh.body).onclick = draw;
  };
  draw();
}

/** Lille kort til Konto-siden: antal brugere og ventende, med vej til Brugere-siden. */
export async function usersCard(el, go) {
  try {
    const all = await acc.admin.users();
    const waiting = all.filter((u) => u.status === "pending").length;
    el.innerHTML = `<button type="button" class="tm-link" id="tmGo">
      <span class="gl t2">${ic("people", 20)}</span>
      <span class="tm-main"><span class="tm-name">Brugere</span><span class="tm-mail">${all.length} konto(er)${waiting ? ` · <b class="warn-t">${waiting} venter på dig</b>` : " · opret, ret og se data"}</span></span>
      <span class="tm-chev">${ic("chevron", 18)}</span></button>`;
    $("#tmGo", el).onclick = () => go("users");
  } catch (e) { el.innerHTML = `<div class="warnbox">${esc(e.message)}</div>`; }
}
