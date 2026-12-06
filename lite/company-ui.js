// Agent-HQ: kommandocentral for agent-virksomheden. Alle afdelinger med live status, hvad Jarvis har opdaget,
// hvad der venter på dig, og en løbende aktivitetsstrøm. Mønstre: paperclip (org, budget, bestyrelse),
// agencycli (agenter vågner selv), SynthOrg (autonomi-spektrum).
import { $, $$, esc, state, toast } from "./core.js";
import { api, approvals, customAgents, isConnected, jobs } from "./account.js";
import { AUTONOMY, BY_KEY, DEPARTMENTS, groupAgents, lastLine, localSignals, suggestHires } from "./company.js";

let host = null, nav = null, data = null, view = "depts", timer = null, showSettings = false;
const since = (t) => { const a = ago(t); return a === "lige nu" ? a : `for ${a} siden`; };
const SEV = { high: "Vigtigt", medium: "Snart", low: "Lavt", info: "Info" };
const ago = (t) => { if (!t) return ""; const s = (Date.now() - new Date(t).getTime()) / 1000; return s < 60 ? "lige nu" : s < 3600 ? `${Math.round(s / 60)} min` : s < 86400 ? `${Math.round(s / 3600)} t` : `${Math.round(s / 86400)} d`; };
const JOBST = { queued: ["I kø", ""], running: ["Arbejder", "acc"], retrying: ["Prøver igen", "warn"], reviewing: ["Kontrol", "acc"], waiting_approval: ["Venter på dig", "warn"],
  succeeded: ["Færdig", "ok"], review_failed: ["QA-fejl", "bad"], failed: ["Fejlede", "bad"], timed_out: ["Tid løb ud", "bad"], cancelled: ["Annulleret", ""] };

export async function renderCompany(mount, { go } = {}) {
  host = mount; nav = go;
  clearInterval(timer);
  if (!isConnected()) return offline();
  if (!data) host.innerHTML = `<div class="hq-skel"><div></div><div></div><div></div></div>`;
  try { data = await api("/api/company"); }
  catch (e) {
    if (e.status === 404) return offline("Serveren er ikke opdateret til Agent-HQ endnu – deploy backend for at bruge det.");
    host.innerHTML = `<div class="warnbox">${esc(e.message)}</div>`; return;
  }
  draw();
  timer = setInterval(async () => {
    if (!host?.isConnected || !document.querySelector(".hq")) return clearInterval(timer);
    if (document.hidden || host.querySelector("form:focus-within, textarea:focus")) return;
    try { data = await api("/api/company"); draw(); } catch {}
  }, 15000);
}

function offline(note = "") {
  const sigs = localSignals(state);
  host.innerHTML = `<section class="hq">${header(false)}
    <div class="card hq-cta"><b>${note ? esc(note) : "Agent-virksomheden kører på serveren"}</b>
      <p class="muted">Log ind under Konto, så får du en agent til hver post i firmaet. De vågner selv, når der sker noget, klarer det de må, og spørger dig om resten.</p>
      ${note ? "" : `<button class="btn" id="hqLogin" type="button">Log ind</button>`}</div>
    ${signalsHtml(sigs)}
    <div class="hq-sec"><h3>Poster du kan besætte</h3><div class="hq-vacant">${DEPARTMENTS.map((d) => `<span class="hq-chip"><i>${d.icon}</i>${esc(d.name)}</span>`).join("")}</div></div></section>`;
  $("#hqLogin", host)?.addEventListener("click", () => nav?.("account"));
  wireSignalAsk();
}

function header(online) {
  const s = data?.settings || {};
  return `<header class="hq-head"><div><h2>Agent-HQ</h2><small class="muted">${online ? (s.paused ? "⏸ Pause – agenterne vågner ikke selv" : `<i class="hq-live"></i>Live${data.last_wake ? ` · sidste runde ${since(data.last_wake)}` : ""}`) : "Din virksomhed, drevet af agenter"}</small></div>
    ${online ? `<div class="row hq-tools"><div class="segment sm" role="tablist"><button data-view="depts" class="${view === "depts" ? "on" : ""}" type="button">Afdelinger</button><button data-view="org" class="${view === "org" ? "on" : ""}" type="button">Organisation</button></div>
      <button class="btn sub sm" id="hqWake" type="button" title="Lad agenterne kigge efter arbejde nu">⚡ Kør runde</button>
      <button class="iconbtn" id="hqSet" type="button" aria-label="Indstillinger">⚙︎</button></div>` : ""}</header>`;
}

function kpis(k) {
  const t = (label, val, cls = "", sub = "") => `<div class="hq-kpi ${cls}"><span>${label}</span><b data-count="${+val || 0}">${esc(String(val))}</b>${sub ? `<small>${esc(sub)}</small>` : ""}</div>`;
  return `<div class="hq-kpis">${t("Agenter", k.agents)}${t("Arbejder nu", k.busy, k.busy ? "acc" : "")}${t("Venter på dig", k.waiting, k.waiting ? "warn" : "")}
    ${t("Opgaver i dag", k.jobs_today)}${t("Opdaget", k.signals, k.signals ? "warn" : "")}${t("Forbrug", String(k.spent_month_dkk).replace(".", ",") + " kr", "", `${k.done_month} færdige · ${k.auto_today} selvst. i dag`)}</div>`;
}

function signalsHtml(sigs) {
  return `<div class="hq-sec"><h3>Opdaget af Jarvis <small class="muted">${sigs.length || ""}</small></h3>
    ${sigs.length ? `<ul class="hq-signals">${sigs.slice(0, 10).map((s, i) => `<li class="sev-${s.severity}"><span class="hq-sev">${SEV[s.severity] || ""}</span>
      <div><b>${esc(s.title)}</b>${s.detail ? `<small>${esc(s.detail)}</small>` : ""}<small class="muted">→ ${esc(BY_KEY[s.dept]?.name || s.dept)}</small></div>
      <button class="btn ghost sm" data-sigask="${i}" type="button">Klar det</button></li>`).join("")}</ul>` : `<p class="muted">Alt ser fint ud lige nu.</p>`}</div>`;
}

function agentCard(a) {
  const au = AUTONOMY[a.autonomy] || AUTONOMY.assist;
  const b = a.budget || {};
  return `<article class="hq-agent st-${a.state}" data-id="${a.id}">
    <header><span class="hq-ic">${esc(a.icon || "🤖")}</span><div><b>${esc(a.name)}</b><small>${esc(a.role || BY_KEY[a.department]?.name || a.base_agent)}</small></div>
      <span class="hq-dot" title="${a.state === "busy" ? "Arbejder" : a.state === "waiting" ? "Venter på dig" : "Klar"}"></span></header>
    <p class="hq-last">${esc(lastLine(a))}</p>
    <div class="hq-meta"><button class="hq-pill au-${esc(a.autonomy)}" data-au="${a.id}" type="button" title="${esc(au[1])}">${esc(au[0])}</button>
      ${a.signals ? `<span class="hq-pill warn">${a.signals} signal${a.signals > 1 ? "er" : ""}</span>` : ""}
      ${a.proactive ? `<span class="hq-pill ghost" title="Vågner selv af signaler">⚡ Proaktiv</span>` : ""}
      ${b.budget_dkk ? `<span class="hq-pill ${b.stop ? "bad" : ""}">${String(b.spent_dkk).replace(".", ",")}/${b.budget_dkk} kr</span>` : ""}</div>
    <div class="row hq-acts"><button class="btn sm" data-task="${a.id}" type="button">Giv opgave</button><button class="btn ghost sm" data-chat="${a.id}" type="button">Spørg</button></div></article>`;
}

function draw() {
  const d = data, hireOrder = suggestHires(d.vacant || [], d.signals || []);
  host.innerHTML = `<section class="hq">${header(true)}
    ${showSettings ? settingsHtml(d.settings) : ""}
    ${kpis(d.kpi)}
    ${d.agents.length ? "" : `<div class="card hq-cta"><b>Ansæt hele firmaet med ét tryk</b><p class="muted">${DEPARTMENTS.length} poster: direktør, salg, marketing, kundeservice, bogholder, drift, HR, jura, IT, data, sekretær m.fl. Alle starter forsigtigt (foreslår eller assisteret), og du kan give dem mere frihed bagefter.</p>
      <button class="btn" id="hqHireAll" type="button">Ansæt alle ${DEPARTMENTS.length}</button></div>`}
    <div class="hq-grid">
      <div class="hq-main">${view === "org" ? `<div id="hqOrg"></div>` : `<div class="hq-groups">${groupAgents(d.agents).map((g) => `<div class="hq-sec"><h3>${esc(g.group)} <small class="muted">${g.items.length}</small></h3><div class="hq-agents">${g.items.map(agentCard).join("")}</div></div>`).join("")}</div>`}
        ${hireOrder.length && d.agents.length ? `<div class="hq-sec"><h3>Ledige poster</h3><div class="hq-vacant">${hireOrder.map((v) => `<button class="hq-chip" data-hire="${esc(v.key)}" type="button"><i>${v.icon}</i>＋ ${esc(v.name)}</button>`).join("")}
          <button class="hq-chip" data-hire="*" type="button">＋ Alle ledige</button><button class="hq-chip" id="hqCustom" type="button">＋ Egen post</button></div></div>` : ""}</div>
      <aside class="hq-side">
        <div class="hq-sec"><h3>Venter på dig <small class="muted">${d.approvals.length || ""}</small></h3>
          ${d.approvals.length ? `<ul class="hq-appr">${d.approvals.slice(0, 12).map((x) => `<li><div><b>${esc(x.summary || x.tool)}</b><small class="muted">${esc(x.agent)} · ${since(x.created_at)}</small></div>
            <div class="row"><button class="btn sm" data-ok="${x.id}" type="button">Godkend</button><button class="btn ghost sm" data-no="${x.id}" type="button">Afvis</button></div></li>`).join("")}</ul>` : `<p class="muted">Intet venter. 👌</p>`}</div>
        ${signalsHtml(d.signals || [])}
        <div class="hq-sec"><h3>Live aktivitet</h3><ol class="hq-feed">${(d.activity || []).slice(0, 14).map((j) => { const [t, c] = JOBST[j.status] || [j.status, ""];
          return `<li class="${c}"><span class="hq-tl"></span><div><b>${esc(j.agent_name)}</b> <span class="badge ${c}">${esc(t)}</span><small class="muted"> · ${ago(j.created_at)}</small>
            <p>${esc(String(j.result || j.goal || "").replace(/\s+/g, " ").slice(0, 160))}</p></div></li>`; }).join("") || `<p class="muted">Ingen aktivitet endnu.</p>`}</ol></div>
      </aside></div></section>`;
  wire();
  if (view === "org") import("./team-ui.js").then((T) => T.renderTeam($("#hqOrg", host)));
}

function settingsHtml(s = {}) {
  return `<form class="card hq-settings" id="hqSettings"><h3 style="margin-top:0">Indstillinger for agent-firmaet</h3>
    <label class="row" style="gap:8px"><input type="checkbox" name="paused" ${s.paused ? "checked" : ""} style="width:auto"/> Sæt på pause (agenterne vågner ikke selv)</label>
    <label>Kendte kontakter, autonome agenter må skrive til (ud over dine kunder og medarbejdere) – én pr. linje
      <textarea name="trusted" rows="3" placeholder="kontor@firma.dk&#10;+4512345678">${esc((s.trusted || []).join("\n"))}</textarea></label>
    <label>Betalingsfrist på fakturaer (dage)<input name="invoice_frist" type="number" min="1" max="90" value="${+s.invoice_frist || 8}"/></label>
    <p class="muted" style="font-size:12px">Autonome agenter sender højst ${s.auto_cap || 20} mails/SMS om dagen og kun til kendte kontakter. Betalinger, køb, sletning og sikkerhed kræver altid dit ja.</p>
    <div class="row"><button class="btn" type="submit">Gem</button><button class="btn ghost" type="button" id="hqSetClose">Luk</button></div></form>`;
}

function wireSignalAsk() {
  $$("[data-sigask]", host).forEach((b) => b.onclick = () => {
    const s = (data?.signals || localSignals(state))[+b.dataset.sigask]; if (!s) return;
    ask(`${s.title}${s.detail ? ` (${s.detail})` : ""}. Hvad gør vi? Klar det, du kan, og sig hvad du har brug for fra mig.`);
  });
}
function ask(text) { document.dispatchEvent(new CustomEvent("jarvis-ask", { detail: text })); }

async function refresh() { try { data = await api("/api/company"); draw(); } catch (e) { toast(e.message); } }

function wire() {
  wireSignalAsk();
  $$("[data-view]", host).forEach((b) => b.onclick = () => { view = b.dataset.view; draw(); });
  $("#hqSet", host)?.addEventListener("click", () => { showSettings = !showSettings; draw(); });
  $("#hqSetClose", host)?.addEventListener("click", () => { showSettings = false; draw(); });
  $("#hqSettings", host)?.addEventListener("submit", async (e) => {
    e.preventDefault(); const fd = new FormData(e.target);
    try {
      await api("/api/company/settings", { method: "PUT", body: { paused: fd.get("paused") === "on", invoice_frist: +fd.get("invoice_frist") || 8,
        trusted: String(fd.get("trusted") || "").split(/[\n,]/).map((x) => x.trim()).filter(Boolean) } });
      showSettings = false; toast("Gemt"); refresh();
    } catch (err) { toast(err.message); }
  });
  $("#hqWake", host)?.addEventListener("click", async (e) => {
    e.target.disabled = true;
    try {
      const r = await api("/api/company/wake", { method: "POST" });
      toast(r.queued ? `${r.queued} agent(er) gik i gang (${r.signals} signaler)` : r.signals ? "Signalerne er allerede givet videre" : "Intet nyt at tage fat på");
      if (r.queued) api("/api/company/run-next", { method: "POST", timeoutMs: 120000 }).then(refresh).catch(() => {});
      refresh();
    } catch (err) { toast(err.message); e.target.disabled = false; }
  });
  const hire = async (keys, extra = {}) => {
    try { const r = await api("/api/company/hire", { method: "POST", body: { keys, ...extra } }); toast(r.count ? `${r.count} agent(er) ansat` : "De findes allerede"); refresh(); }
    catch (err) { toast(err.message); }
  };
  $("#hqHireAll", host)?.addEventListener("click", () => hire([]));
  $$("[data-hire]", host).forEach((b) => b.onclick = () => hire(b.dataset.hire === "*" ? (data.vacant || []).map((v) => v.key) : [b.dataset.hire]));
  $("#hqCustom", host)?.addEventListener("click", () => {
    const key = prompt(`Hvilken slags post? (${DEPARTMENTS.map((d) => d.key).join(", ")})`, "salg"); if (!key || !BY_KEY[key]) return key && toast("Ukendt post");
    const name = prompt("Navn på agenten (fx “Sælger Nord”)", BY_KEY[key].name + " 2"); if (name) hire([key], { name });
  });
  $$("[data-ok]", host).forEach((b) => b.onclick = async () => { b.disabled = true; try { const r = await approvals.approve(+b.dataset.ok); toast(r?.ok === false ? "Fejlede: " + (r.error || "") : "Godkendt og udført"); } catch (e) { toast(e.message); } refresh(); });
  $$("[data-no]", host).forEach((b) => b.onclick = async () => { try { await approvals.reject(+b.dataset.no); toast("Afvist"); } catch (e) { toast(e.message); } refresh(); });
  $$("[data-task]", host).forEach((b) => b.onclick = async () => {
    const a = data.agents.find((x) => x.id === +b.dataset.task); const goal = prompt(`Hvad skal ${a.name} gøre?`); if (!goal?.trim()) return;
    try { const j = await jobs.create(goal.trim(), a.base_agent, false, a.id); jobs.run(j.id).catch(() => {}); toast(`${a.name} er gået i gang`); setTimeout(refresh, 1500); }
    catch (e) { toast(e.message); }
  });
  $$("[data-chat]", host).forEach((b) => b.onclick = () => { const a = data.agents.find((x) => x.id === +b.dataset.chat); ask(`Spørg ${a.name}: `); });
  $$("[data-au]", host).forEach((b) => b.onclick = async () => {
    const a = data.agents.find((x) => x.id === +b.dataset.au), order = ["suggest", "assist", "auto"];
    const next = order[(order.indexOf(a.autonomy) + 1) % 3];
    if (next === "auto" && !confirm(`Gør ${a.name} autonom?\n\n${AUTONOMY.auto[1]}.`)) return;
    try {
      const full = (await customAgents.list()).find((x) => x.id === a.id);
      await customAgents.update(a.id, { ...full, autonomy: next, reports_to: full.reports_to ?? null });
      toast(`${a.name}: ${AUTONOMY[next][0]}`); refresh();
    } catch (e) { toast(e.message); }
  });
  // tal der tæller op
  if (!matchMedia("(prefers-reduced-motion: reduce)").matches) $$(".hq-kpi b[data-count]", host).forEach((el) => {
    const end = +el.dataset.count; if (!(end > 1) || el.dataset.done) return; el.dataset.done = 1; const suffix = el.textContent.replace(/^[\d.,]+/, "");
    const t0 = performance.now(); const step = (t) => { const p = Math.min(1, (t - t0) / 600); el.textContent = Math.round(end * (1 - (1 - p) ** 3)) + suffix; if (p < 1) requestAnimationFrame(step); }; requestAnimationFrame(step);
  });
}
