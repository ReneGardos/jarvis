// Apps: Jarvis bygger rigtige apps i dit eget GitHub-repo, udgiver dem (Vercel eller GitHub Pages) og retter dem,
// når du beder om det – hver ændring er et commit, og "Fortryd" genskaber forrige version.
import { $, esc, toast } from "./core.js";
import { apps, cachedUser, isConnected } from "./account.js";
import { appResult as resultText } from "./chat-actions.js";

const STATES = { READY: ["Live", "ok"], built: ["Live", "ok"], BUILDING: ["Bygger…", "warn"], building: ["Bygger…", "warn"],
  QUEUED: ["I kø", "warn"], queued: ["I kø", "warn"], INITIALIZING: ["Starter…", "warn"], ERROR: ["Fejl i build", "bad"],
  errored: ["Fejl i build", "bad"], CANCELED: ["Annulleret", ""] };

/** Udgivelsesstatus → [tekst, farve]. Ren funktion. */
export function deployLabel(d) {
  if (!d) return ["Ikke udgivet", ""];
  return STATES[d.state] || [String(d.state || "Ukendt"), ""];
}

const TOKEN_HELP = `<ol class="muted" style="padding-left:18px">
  <li>Åbn <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener">GitHub → nyt fine-grained token</a>.</li>
  <li>Repository access: <b>All repositories</b>.</li>
  <li>Permissions: <b>Administration</b>, <b>Contents</b> og <b>Pages</b> = Read and write.</li>
  <li>Indsæt tokenet under Konto → Nøgler → GitHub.</li>
  <li>Valgfrit: et <a href="https://vercel.com/account/tokens" target="_blank" rel="noopener">Vercel-token</a> – så udgives apps på Vercel (også React/Next.js), ellers på GitHub Pages.</li>
</ol>`;

let host, nav, current = null;

export function renderApps(mount, { go }) {
  host = mount; nav = go;
  host.innerHTML = `<h2>Apps</h2><p class="muted">Beskriv en app – Jarvis skriver koden, lægger den i dit GitHub og udgiver den. Bagefter kan du bede om ændringer, og de går live af sig selv.</p><div id="apBody"><div class="muted">Henter…</div></div>`;
  if (!isConnected()) {
    $("#apBody").innerHTML = `<div class="card"><p>Apps bygges på din Jarvis-server. Log ind først.</p><button class="btn sm" id="apLogin" type="button">Log ind</button></div>`;
    $("#apLogin").onclick = () => go("account");
    return;
  }
  if (cachedUser()?.role !== "super_admin") {
    $("#apBody").innerHTML = `<div class="card">Apps bruger ejerens GitHub-konto og er kun for ejeren.</div>`;
    return;
  }
  current ? detail(current) : list();
}

export function openApp(repo) { current = repo; }

async function list() {
  current = null;
  const el = $("#apBody");
  let data;
  try { data = await apps.list(); }
  catch (e) {
    const needKey = /GitHub-nøgle|afviste nøglen|rettigheder/.test(e.message);
    el.innerHTML = needKey ? `<div class="card"><b>Forbind GitHub</b><p class="muted">${esc(e.message)}</p>${TOKEN_HELP}
      <button class="btn sm" id="apKey" type="button">Gå til Konto → Nøgler</button></div>` : `<div class="warnbox">${esc(e.message)}</div>`;
    $("#apKey")?.addEventListener("click", () => nav("account"));
    return;
  }
  el.innerHTML = `
    <form class="card" id="apNew">
      <b>Ny app</b>
      <input name="name" placeholder="Navn, fx Booking til vinduespudsning" required minlength="2" maxlength="80" style="width:100%;margin:8px 0">
      <textarea name="desc" rows="5" placeholder="Hvad skal den kunne? Hvem bruger den? Farver/stil? Jo mere præcist, jo bedre." required minlength="5" style="width:100%"></textarea>
      <div class="row" style="justify-content:space-between;margin-top:8px"><span class="muted" style="font-size:12px">Udgives på ${data.vercel ? "Vercel (privat repo)" : "GitHub Pages (offentligt repo)"}</span>
      <button class="btn" type="submit">Byg appen</button></div>
      <div id="apNewOut"></div>
    </form>
    <h3>Dine apps (${data.apps.length})</h3>
    <div class="card" style="padding:4px 16px">${data.apps.map((a) => `<div class="item"><div class="body">
        <button class="linkrow" data-open="${esc(a.repo)}"><span><b>${esc(a.name)}</b></span></button>
        <div class="sub">${esc(a.description || "")}${a.homepage ? ` · <a href="${esc(a.homepage)}" target="_blank" rel="noopener">Åbn app</a>` : ""}</div></div>
        ${a.updated_at ? `<span class="muted" style="font-size:12px">${new Date(a.updated_at).toLocaleDateString("da-DK", { day: "numeric", month: "short" })}</span>` : ""}</div>`).join("")
      || `<div class="empty">Ingen apps endnu – byg din første ovenfor, eller bed om det i chatten.</div>`}</div>
    <details class="card"><summary>Tilføj et eksisterende repo</summary>
      <form id="apAdopt" class="row" style="gap:8px;margin-top:8px"><input name="repo" placeholder="ejer/repo" required style="flex:1 1 200px"><button class="btn sub sm" type="submit">Tilføj</button></form>
      <div class="muted" style="font-size:12px">Så kan Jarvis også rette i den (fx din hjemmeside).</div></details>`;
  host.querySelectorAll("[data-open]").forEach((b) => (b.onclick = () => detail(b.dataset.open)));
  $("#apNew").onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target, btn = f.querySelector("button[type=submit]"), out = $("#apNewOut");
    btn.disabled = true; btn.textContent = "Jarvis bygger…";
    out.innerHTML = `<div class="muted" style="margin-top:8px">Skriver koden, opretter repo og udgiver – typisk 1–2 minutter. Du kan godt forlade siden.</div>`;
    try {
      const r = await apps.create(f.name.value.trim(), f.desc.value.trim());
      toast("Appen er bygget");
      current = r.repo; detail(r.repo, r);
    } catch (x) { out.innerHTML = `<div class="warnbox">${esc(x.message)}</div>`; btn.disabled = false; btn.textContent = "Byg appen"; }
  };
  $("#apAdopt").onsubmit = async (e) => {
    e.preventDefault();
    try { const r = await apps.adopt(e.target.repo.value.trim()); toast(`${r.name} er tilføjet`); detail(r.repo); }
    catch (x) { toast(x.message, 5000); }
  };
}

async function detail(repo, fresh) {
  current = repo;
  const el = $("#apBody");
  if (!el) return;
  el.innerHTML = `<button class="btn ghost sm" id="apBack" type="button">← Alle apps</button>${fresh ? `<div class="okbox" style="white-space:pre-line;margin-top:8px">${esc(resultText(fresh))}</div>` : ""}<div id="apDet"><div class="muted">Henter…</div></div>`;
  $("#apBack").onclick = list;
  let s;
  try { s = await apps.status(repo); } catch (e) { $("#apDet").innerHTML = `<div class="warnbox">${esc(e.message)}</div>`; return; }
  const [lbl, cls] = deployLabel(s.deploy);
  const live = s.deploy?.url || s.homepage;
  $("#apDet").innerHTML = `
    <section class="card">
      <div class="row" style="justify-content:space-between;gap:8px"><h3 style="margin:0">${esc(s.name)}</h3><span class="badge ${cls}">${lbl}</span></div>
      <div class="sub">${esc(s.description || "")}</div>
      <div class="row" style="gap:8px;margin-top:10px;flex-wrap:wrap">
        ${live ? `<a class="btn sm" href="${esc(live)}" target="_blank" rel="noopener">Åbn appen</a>` : ""}
        <a class="btn sub sm" href="${esc(s.url)}" target="_blank" rel="noopener">GitHub</a>
        <button class="btn ghost sm" id="apRefresh" type="button">Opdatér status</button>
      </div>
    </section>
    <form class="card" id="apChange">
      <b>Hvad skal ændres?</b>
      <textarea name="ins" rows="4" required minlength="3" style="width:100%;margin-top:8px" placeholder="Fx: Tilføj en kontaktformular, gør knapperne guld (#D4AF37), ret fejlen når man trykker Gem…"></textarea>
      <div class="row" style="justify-content:flex-end;margin-top:8px"><button class="btn" type="submit">Ret appen</button></div>
      <div id="apChOut"></div>
    </form>
    <h3>Historik</h3>
    <div class="card" style="padding:4px 16px">${(s.commits || []).map((c, i) => `<div class="item"><div class="body"><b>${esc(c.message)}</b>
      <div class="sub">${new Date(c.date).toLocaleString("da-DK", { dateStyle: "short", timeStyle: "short" })} · <a href="${esc(c.url)}" target="_blank" rel="noopener">${esc(c.sha)}</a></div></div>
      ${i === 0 && (s.commits.length > 1) ? `<button class="btn ghost sm" id="apUndo" type="button">Fortryd</button>` : ""}</div>`).join("")}</div>`;
  $("#apRefresh").onclick = () => detail(repo);
  $("#apUndo")?.addEventListener("click", async () => {
    if (!confirm(`Fortryd “${s.commits[0].message}”? Den forrige version går live igen.`)) return;
    try { const r = await apps.undo(repo); toast(`Fortrudt: ${r.undone}`); detail(repo); } catch (x) { toast(x.message, 5000); }
  });
  $("#apChange").onsubmit = async (e) => {
    e.preventDefault();
    const btn = e.target.querySelector("button"), out = $("#apChOut");
    btn.disabled = true; btn.textContent = "Jarvis retter…";
    out.innerHTML = `<div class="muted" style="margin-top:8px">Læser koden og laver ændringen – typisk under et minut.</div>`;
    try { const r = await apps.change(repo, e.target.ins.value.trim()); detail(repo, r); }
    catch (x) { out.innerHTML = `<div class="warnbox">${esc(x.message)}</div>`; btn.disabled = false; btn.textContent = "Ret appen"; }
  };
}
