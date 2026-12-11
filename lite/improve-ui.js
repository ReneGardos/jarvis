// Forbedringer: GitHub-spejderen finder aktive open source-projekter, der kan gøre Jarvis bedre,
// og forklarer hvad de kunne bruges til. Intet installeres automatisk – du vælger selv.
import { $, esc, isOwner, toast } from "./core.js";
import { ApiError, automations, isConnected, scout, selfdev } from "./account.js";

const TOPICS = { "": "Alt relevant", mcp: "Værktøjer (MCP)", "ai-agents": "Agenter", "speech-recognition": "Tale",
  "workflow-automation": "Automatisering", rag: "Hukommelse", "browser-automation": "Webstyring", ios: "Mobil" };

export function renderImprove(mount, { go }) {
  mount.innerHTML = `
    <h2>Forbedringer</h2>
    <p class="muted">Jarvis holder øje med GitHub og finder populære, aktive projekter der kan gøre den mere selvstændig – flere værktøjer, bedre tale, hukommelse og automatisering.</p>
    <section id="impMine" class="imp-mine" hidden></section>
    <div class="chips" id="impTopics">${Object.entries(TOPICS).map(([k, v], i) => `<button class="chip ${i === 0 ? "on" : ""}" data-t="${k}" type="button">${v}</button>`).join("")}</div>
    <div id="impBody"></div>`;
  if (!isConnected()) {
    $("#impBody").innerHTML = `<div class="card"><p>Spejderen kører på serveren.</p><button class="btn sm" id="toAcc" type="button">Log ind</button></div>`;
    $("#toAcc").onclick = () => go("account");
    return;
  }
  mount.querySelectorAll("[data-t]").forEach((b) => (b.onclick = () => {
    mount.querySelectorAll("[data-t]").forEach((x) => x.classList.toggle("on", x === b));
    load(b.dataset.t);
  }));
  load("");
  if (isOwner()) loadProposals(go);
}

/** Jarvis' egne forbedringsforslag (grene med pull request): status og et klik for at åbne dem i Udvikler. */
export function proposalsHTML(r) {
  if (r?.error) return `<h3>Jarvis' forslag til sig selv</h3><p class="muted">${esc(r.error)}</p>`;
  const list = r?.sessions || [];
  if (!list.length) return `<h3>Jarvis' forslag til sig selv</h3><p class="muted">Ingen åbne forslag. Bed Jarvis om en ændring under Udvikler – den laves på en gren og vises her, til du godkender eller lukker den.</p>`;
  return `<h3>Jarvis' forslag til sig selv <span class="badge">${list.length}</span></h3>
    <ul class="imp-props">${list.map((p) => `<li class="card imp-prop"><span><b>${esc(p.title)}</b>
      <small class="muted">#${esc(String(p.pr))}${p.updated_at ? " · ændret " + esc(new Date(p.updated_at).toLocaleDateString("da-DK")) : ""}</small></span>
      <button class="btn sm" type="button" data-branch="${esc(p.branch)}">Åbn</button></li>`).join("")}</ul>`;
}

async function loadProposals(go) {
  const box = $("#impMine"); if (!box) return;
  let r;
  try { r = await selfdev.list(); }
  catch (e) { r = { error: /GitHub/i.test(e.message) ? "GitHub er ikke forbundet endnu – forbind det under Forbindelser for at se forslag." : e.message }; }
  if (!box.isConnected) return;
  box.hidden = false;
  box.innerHTML = proposalsHTML(r);
  box.querySelectorAll("[data-branch]").forEach((b) => (b.onclick = () => {
    try { localStorage.setItem("jarvis_dev_branch", b.dataset.branch); } catch {}
    go("dev");
  }));
}

async function load(topic) {
  const body = $("#impBody");
  body.innerHTML = `<div class="muted">Søger på GitHub…</div>`;
  let res;
  try { res = await scout(topic); }
  catch (e) { body.innerHTML = `<div class="warnbox">${esc(e instanceof ApiError ? e.message : e.message)}</div>`; return; }
  const items = res.items || [];
  body.innerHTML = `
    <div class="card row" style="justify-content:space-between;align-items:center">
      <span>Få nye fund som notifikation hver mandag.</span>
      <button class="btn sub sm" id="impFollow" type="button">Følg ugentligt</button>
    </div>
    ${items.length ? items.map((it) => `<article class="card imp-card">
      <div class="imp-top"><a href="${esc(it.url)}" target="_blank" rel="noopener"><b>${esc(it.name)}</b></a>
        <span class="badge">★ ${it.stars.toLocaleString("da-DK")}</span></div>
      <div class="imp-area">${esc(it.area)}</div>
      ${it.description ? `<p>${esc(it.description)}</p>` : ""}
      <small class="muted">${[it.language, it.license, it.pushed_at ? "opdateret " + new Date(it.pushed_at).toLocaleDateString("da-DK") : ""].filter(Boolean).map(esc).join(" · ")}</small>
    </article>`).join("") : `<div class="empty">Ingen fund lige nu – GitHub kan have begrænset antal søgninger. Prøv igen om lidt.</div>`}
    <p class="muted" style="font-size:12px">Licens betyder noget: MIT og Apache-2.0 kan frit bygges ind; GPL/AGPL kræver at Jarvis' kode også deles.</p>`;
  $("#impFollow").onclick = async (e) => {
    e.target.disabled = true;
    try {
      await automations.create({ name: "GitHub-spejder", kind: "github_scout", cron: "0 8 * * 1", enabled: true,
        config: topic ? { topics: [topic] } : {} });
      toast("Du får nye fund hver mandag kl. 8");
    } catch (err) { toast(err.message, 5000); e.target.disabled = false; }
  };
}
