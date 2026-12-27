// INTELLIGENCE CENTER – JARVIS Intelligence Engine i appen.
// Søger på tværs af web, vidensbaser, arkiver, forskning, OSINT, GitHub og (kun når du vælger det) Ahmias indeks over onion-tjenester.
// Alt kører på Jarvis-serveren (nøgler forlader aldrig serveren). Hentet indhold er ubetroede data og kan aldrig styre Jarvis.
import { $, $$, download, esc, toast } from "./core.js";
import { md } from "./md.js";

export const CATS = { web: "Web", knowledge: "Vidensbaser", archive: "Arkiver", academic: "Forskning", osint: "OSINT", github: "GitHub", darkweb: "Tor/onion" };
export const DEPTHS = { quick: "Hurtig", standard: "Standard", deep: "Dyb", advanced: "Avanceret" };
export const VERIFY = { primary: ["Primær kilde", "ok"], corroborated: ["Omtalt af flere", "ok"], single: ["Enkelt kilde", "warn"], unverified: ["Ubekræftet", "bad"] };
export const CLAIM = { verified: ["Efterprøvet", "ok"], single: ["Én kilde", "warn"], unchecked: ["Ikke efterprøvet", "warn"], weak: ["Svag", "warn"], unsupported: ["Uden belæg", "bad"] };
// De 12 sektioner fra planen: forudindstillinger + faner
export const PRESETS = [
  { id: "global", label: "Alt", cats: null, depth: "standard" },
  { id: "deep", label: "Grundig research", cats: null, depth: "deep" },
  { id: "academic", label: "Forskning", cats: ["academic", "knowledge"], depth: "standard" },
  { id: "archive", label: "Historiske arkiver", cats: ["archive", "web"], depth: "standard" },
  { id: "osint", label: "Åbne kilder (OSINT)", cats: ["osint", "web", "knowledge"], depth: "standard" },
  { id: "github", label: "GitHub", cats: ["github", "web"], depth: "standard" },
  { id: "darkweb", label: "Dark web", cats: ["darkweb"], depth: "quick" },
];
const TABS = [["search", "Søg"], ["reports", "Rapporter"], ["knowledge", "Viden & graf"], ["github", "GitHub"], ["providers", "Kilder & API"], ["security", "Sikkerhed"]];

/** Server-Sent Events: del en tekstbuffer i hændelser. Ren funktion (testes). */
export function parseSSE(buf) {
  const events = [];
  const parts = buf.split(/\r?\n\r?\n/);
  const rest = parts.pop();
  for (const p of parts) {
    let event = "message"; const data = [];
    for (const ln of p.split(/\r?\n/)) {
      if (ln.startsWith(":")) continue;
      if (ln.startsWith("event:")) event = ln.slice(6).trim();
      else if (ln.startsWith("data:")) data.push(ln.slice(5).trimStart());
    }
    if (!data.length) continue;
    try { events.push({ event, data: JSON.parse(data.join("\n")) }); } catch { events.push({ event, data: data.join("\n") }); }
  }
  return { events, rest };
}

const isOnion = (u) => { try { return new URL(u).hostname.endsWith(".onion"); } catch { return false; } };
const pct = (x) => Math.round((+x || 0) * 100) + " %";
export const badge = (map, k) => { const [t, c] = map[k] || [k, ""]; return `<span class="badge ${c}">${esc(t)}</span>`; };

/** Én kilde som kort. Onion-adresser gøres aldrig klikbare (kræver Tor Browser og er ubekræftede). Ren funktion. */
export function sourceHtml(s, i) {
  const link = s.url && !isOnion(s.url) ? `<a href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">${esc(s.title)}</a>` : esc(s.title);
  const also = (s.also_found_in || s.meta?.also_found_in || []).map((x) => x.provider);
  return `<article class="isrc" id="isrc-${i}">
    <div class="isrc-head"><span class="isrc-n">${i}</span><div class="isrc-title">${link}</div>${badge(VERIFY, s.verification)}</div>
    <div class="isrc-meta">${esc(s.source_name || s.provider)} · ${esc(CATS[s.category] || s.category)} · ${s.published ? "udgivet " + esc(String(s.published).slice(0, 10)) : "ingen dato"} · hentet ${esc(String(s.retrieved_at || "").slice(0, 10))} · tillid ${pct(s.confidence)}${s.fetched || s.content ? " · original læst" : ""}${also.length ? " · også i " + esc(also.join(", ")) : ""}</div>
    ${s.snippet ? `<p class="isrc-snip">${esc(String(s.snippet).slice(0, 360))}</p>` : ""}
    ${isOnion(s.url) ? `<p class="isrc-warn">Onion-adresse: <code>${esc(s.url)}</code> – åbnes kun i Tor Browser. Anonym kilde, ikke bekræftet. Download intet.</p>` : ""}
    ${s.injection_warning ? `<p class="isrc-warn">⚠️ Kilden indeholdt tekst, der ligner forsøg på at give AI'en ordrer – den blev behandlet som data.</p>` : ""}
  </article>`;
}

/** Hele resultatet: rapport, påstandskontrol, kilder. Ren funktion (testes). */
export function resultHtml(r) {
  const sources = r.sources || r.source_list || [];
  const v = r.verification || {};
  const report = md(String(r.report || "").split(/\n## Kilder\n/)[0]).replace(/\[(\d{1,3})\]/g, (m, n) => (+n >= 1 && +n <= sources.length ? `<a class="cite" href="#isrc-${n}">[${n}]</a>` : `<span class="cite bad">[${n}?]</span>`));
  const claims = (r.claims || []).slice(0, 40);
  return `<div class="intel-res">
    <div class="hq-kpis intel-kpis">
      <div class="hq-kpi"><span>Kilder</span><b>${sources.length}</b><small>${esc(DEPTHS[r.depth] || r.depth || "")}</small></div>
      <div class="hq-kpi"><span>Primære + omtalt af flere</span><b>${(v.primary || 0) + (v.corroborated || 0)}</b><small>enkelt ${v.single || 0}</small></div>
      <div class="hq-kpi ${v.unverified ? "warn" : ""}"><span>Ubekræftede</span><b>${v.unverified || 0}</b><small>bør ikke bruges som fakta</small></div>
      <div class="hq-kpi"><span>Tid</span><b>${esc(String(r.stats?.seconds ?? "–"))} s</b><small>${r.stats?.fetched ?? 0} originaler læst</small></div>
    </div>
    ${(r.notes || r.stats?.notes || []).map((n) => `<p class="muted" style="font-size:12px">ℹ️ ${esc(n)}</p>`).join("")}
    ${r.ai === false && sources.length ? `<div class="warnbox">Ingen AI-model kunne skrive rapporten lige nu, så du får kildelisten. Prøv igen om lidt.</div>` : ""}
    <div class="card intel-report">${report}</div>
    ${claims.length ? `<details class="card"><summary>Påstandskontrol (${claims.filter((c) => c.status === "verified").length}/${claims.length} efterprøvet)</summary>
      <ul class="intel-claims">${claims.map((c) => `<li>${badge(CLAIM, c.status)} ${esc(c.text)}${c.reason ? ` <span class="muted">– ${esc(c.reason)}</span>` : ""}</li>`).join("")}</ul></details>` : ""}
    <h3>Kilder</h3><div class="isrc-list">${sources.map((s, i) => sourceHtml(s, i + 1)).join("") || `<p class="muted">Ingen kilder.</p>`}</div>
  </div>`;
}

/** Chat-værktøjet intel_research: kort svar i chatten + åbn hele rapporten i Intelligence Center. */
export async function runIntel(a, api) {
  const body = { query: String(a.q || a.query || "").slice(0, 2000), depth: DEPTHS[a.dybde] ? a.dybde : DEPTHS[a.depth] ? a.depth : "standard",
    categories: Array.isArray(a.kategorier) ? a.kategorier.filter((c) => CATS[c]) : null, save: a.gem !== false };
  if (body.query.length < 2) return { ok: false, text: "Skriv hvad Jarvis skal undersøge." };
  if (body.depth === "advanced") body.depth = "deep";      // fra chatten højst "dyb" – avanceret startes i Intelligence Center
  let r;
  try { r = await api.post("/api/intel/research", body, { timeoutMs: 290000 }); }
  catch (e) { return { ok: false, text: `Research fejlede: ${e.message}` }; }
  const short = String(r.report || "").split(/\n## /).find((s) => /^Kort svar/.test(s.replace(/^## /, ""))) || "";
  const top = (r.sources || []).slice(0, 8).map((s, i) => `[${i + 1}] ${s.title} – ${s.source_name} (${VERIFY[s.verification]?.[0] || s.verification}) ${s.url}`).join("\n");
  return { ok: true, text: `${short.replace(/^## ?Kort svar\s*/, "").trim()}\n\nKilder:\n${top}`.slice(0, 6000), html: resultHtml(r) + (r.id ? `<p><button class="btn sub sm" type="button" data-intel-open="${r.id}">Åbn i Intelligence Center</button></p>` : "") };
}

// ---------------------------------------------------------------- visningen
let ui = { tab: "search", cats: null, depth: "standard", save: true, last: null, preset: "global" };

async function authed(path, init = {}) {
  const A = await import("./account.js");
  const res = await fetch(A.backendUrl() + path, { ...init, headers: { ...(init.headers || {}), Authorization: "Bearer " + A.token(), ...(init.body ? { "Content-Type": "application/json" } : {}) } });
  if (!res.ok) { let d = null; try { d = await res.json(); } catch {} throw new Error(d?.detail || `HTTP ${res.status}`); }
  return res;
}

export async function renderIntel(mount) {
  const A = await import("./account.js");
  if (!A.isConnected()) {
    mount.innerHTML = `<h2>Intelligence Center</h2><div class="card"><p>Intelligence Engine kører på Jarvis-serveren. Log ind under <b>Konto</b> først.</p>
      <button class="btn" type="button" data-go-account>Gå til Konto</button></div>`;
    $("[data-go-account]", mount).onclick = () => document.querySelector('#sheet button[data-tool="account"]')?.click();
    return;
  }
  mount.innerHTML = `<div class="intel">
    <div class="intel-hero"><div class="intel-scan" aria-hidden="true"></div><div><h2>Intelligence Center</h2>
      <p class="muted">Jarvis finder kilderne, tjekker dem og skriver svaret.</p></div></div>
    <nav class="intel-tabs" role="tablist">${TABS.map(([k, l]) => `<button type="button" role="tab" data-itab="${k}" class="chip ${ui.tab === k ? "on" : ""}">${l}</button>`).join("")}</nav>
    <section id="intelBody"></section></div>`;
  $$("[data-itab]", mount).forEach((b) => b.onclick = () => { ui.tab = b.dataset.itab; renderIntel(mount); });
  const body = $("#intelBody", mount);
  const api = (p, o = {}) => A.api(p, o);
  try {
    await ({ search: tabSearch, reports: tabReports, knowledge: tabKnowledge, github: tabGithub, providers: tabProviders, security: tabSecurity }[ui.tab])(body, api, mount);
  } catch (e) { body.innerHTML = `<div class="warnbox">${esc(e.message || String(e))}</div>`; }
}

function tabSearch(el, api, mount) {
  const kilder = ui.cats ? ui.cats.map((k) => CATS[k] || k).join(", ") : "vælges automatisk";
  el.innerHTML = `<div class="card intel-ask">
    <textarea id="iq" rows="3" aria-label="Hvad skal Jarvis undersøge?" placeholder="Hvad skal Jarvis undersøge?">${esc(ui.q || "")}</textarea>
    <div class="intel-presets" role="group" aria-label="Hvor skal der søges?">${PRESETS.map((p) => `<button type="button" class="chip ${ui.preset === p.id ? "on" : ""}" aria-pressed="${ui.preset === p.id}" data-preset="${p.id}">${esc(p.label)}</button>`).join("")}</div>
    <button class="btn" id="igo" type="button">Undersøg</button>
    <details class="intel-mere" id="imere" ${ui.mere ? "open" : ""}><summary><b>Flere valg</b><small>Kilder: ${esc(kilder)} · ${esc(DEPTHS[ui.depth] || ui.depth)}</small></summary>
      <div class="intel-cats" role="group" aria-label="Kilder"><button type="button" class="chip ${ui.cats ? "" : "on"}" data-cat="auto">Automatisk</button>
        ${Object.entries(CATS).map(([k, l]) => `<button type="button" class="chip ${ui.cats?.includes(k) ? "on" : ""}" data-cat="${k}">${l}</button>`).join("")}</div>
      <label>Hvor grundigt?<select id="idepth">${Object.entries(DEPTHS).map(([k, l]) => `<option value="${k}" ${ui.depth === k ? "selected" : ""}>${l}</option>`).join("")}</select></label>
      <label class="intel-gem"><input type="checkbox" id="isave" ${ui.save ? "checked" : ""}/> Gem svaret i vidensbasen</label>
    </details>
    ${ui.cats?.includes("darkweb") ? `<p class="isrc-warn">Dark web: Jarvis søger kun i Ahmias offentlige, filtrerede indeks og viser titel, adresse og uddrag. Ingen onion-sider hentes, intet downloades, og ulovlige markedspladser filtreres fra. Alle onion-kilder er ubekræftede.</p>` : ""}
  </div>
  <div id="ilive"></div><div id="iout">${ui.last ? resultHtml(ui.last) + exportBar(ui.last) : ""}</div>`;
  $$("[data-preset]", el).forEach((b) => b.onclick = () => { const p = PRESETS.find((x) => x.id === b.dataset.preset); ui = { ...ui, preset: p.id, cats: p.cats, depth: p.depth }; tabSearch(el, api, mount); });
  $$("[data-cat]", el).forEach((b) => b.onclick = () => {
    const k = b.dataset.cat;
    if (k === "auto") ui.cats = null;
    else { const s = new Set(ui.cats || []); s.has(k) ? s.delete(k) : s.add(k); ui.cats = s.size ? [...s] : null; }
    ui.preset = ""; tabSearch(el, api, mount);
  });
  $("#iq", el).oninput = (e) => { ui.q = e.target.value; };      // teksten overlever, at man skifter kilde
  $("#imere", el).ontoggle = (e) => { ui.mere = e.target.open; };
  const pr = $(".intel-presets", el); pr.scrollLeft = Math.max(0, (pr.querySelector(".on")?.offsetLeft || 0) - pr.offsetLeft - 40);
  $("#idepth", el).onchange = (e) => { ui.depth = e.target.value; tabSearch(el, api, mount); };
  $("#isave", el).onchange = (e) => { ui.save = e.target.checked; };
  bindExport(el);
  $("#igo", el).onclick = () => runLive(el, $("#iq", el).value.trim());
}

function exportBar(r) {
  return r.id ? `<div class="row intel-export"><button class="btn sub sm" type="button" data-export="md" data-rid="${r.id}">Eksportér (Markdown)</button>
    <button class="btn ghost sm" type="button" data-export="json" data-rid="${r.id}">Eksportér (JSON)</button><span class="badge ok">Gemt i vidensbasen</span></div>` : `<p class="muted">Ikke gemt.</p>`;
}

function bindExport(el) {
  $$("[data-export]", el).forEach((b) => b.onclick = async () => {
    try {
      const res = await authed(`/api/intel/reports/${b.dataset.rid}/export?fmt=${b.dataset.export}`);
      download(`jarvis-research-${b.dataset.rid}.${b.dataset.export}`, await res.text(), b.dataset.export === "md" ? "text/markdown" : "application/json");
    } catch (e) { toast(e.message); }
  });
}

/** Live research: viser kildevalg, hver kildes status og fremskridt, mens Jarvis arbejder. */
async function runLive(el, query) {
  if (query.length < 2) return toast("Skriv hvad Jarvis skal undersøge");
  const live = $("#ilive", el), out = $("#iout", el), btn = $("#igo", el);
  btn.disabled = true; out.innerHTML = "";
  const prov = new Map();
  let stage = "Starter…";
  const draw = () => {
    live.innerHTML = `<div class="card intel-live"><div class="intel-radar" aria-hidden="true"><i></i></div><div style="flex:1;min-width:0">
      <b>${esc(stage)}</b><ul class="intel-prov">${[...prov.values()].map((p) => `<li class="${p.s}"><span>${p.s === "done" ? "✓" : p.s === "err" ? "!" : "…"}</span>${esc(p.name)}${p.n != null ? ` <small>${p.n} fund · ${p.ms} ms</small>` : ""}${p.err ? ` <small class="bad">${esc(p.err)}</small>` : ""}</li>`).join("")}</ul></div></div>`;
  };
  draw();
  try {
    const res = await authed("/api/intel/research/stream", { method: "POST", body: JSON.stringify({ query, depth: ui.depth, categories: ui.cats, save: ui.save }) });
    const reader = res.body.getReader(), dec = new TextDecoder();
    let buf = "", result = null, error = null;
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      const parsed = parseSSE(buf + dec.decode(value, { stream: true }));
      buf = parsed.rest;
      for (const { event, data } of parsed.events) {
        if (event === "result") result = data;
        else if (event === "error") error = data.message;
        else if (event === "progress") {
          if (data.type === "plan") data.providers.forEach((p) => prov.set(p.id, { name: p.name, s: "wait" }));
          else if (data.type === "provider_start") { const p = prov.get(data.provider) || { name: data.provider }; prov.set(data.provider, { ...p, s: "run" }); }
          else if (data.type === "provider_done") prov.set(data.provider, { ...(prov.get(data.provider) || { name: data.provider }), s: "done", n: data.n, ms: data.ms });
          else if (data.type === "provider_error") prov.set(data.provider, { ...(prov.get(data.provider) || { name: data.provider }), s: "err", err: data.error });
          else if (data.type === "stage") stage = data.text;
          else if (data.type === "subquestions") stage = `Delspørgsmål: ${data.items.join(" · ")}`;
          else if (data.type === "collected") stage = `${data.unique} unikke kilder (${data.raw} fund${data.off_topic ? `, ${data.off_topic} uden for emnet` : ""})`;
          draw();
        }
      }
    }
    if (error) throw new Error(error);
    if (!result) throw new Error("Serveren afbrød, før rapporten var klar (tidsloft). Prøv en lavere dybde.");
    ui.last = result; live.innerHTML = "";
    out.innerHTML = resultHtml(result) + exportBar(result); bindExport(out);
  } catch (e) { live.innerHTML = `<div class="warnbox">${esc(e.message)}</div>`; }
  btn.disabled = false;
}

async function tabReports(el, api) {
  const { reports } = await api("/api/intel/reports");
  el.innerHTML = reports.length ? `<div class="isrc-list">${reports.map((r) => `<article class="isrc"><div class="isrc-head"><div class="isrc-title"><b>${esc(r.query)}</b></div>
      <span class="badge acc">${esc(DEPTHS[r.depth] || r.depth)}</span></div>
      <div class="isrc-meta">${esc(String(r.created_at || "").slice(0, 16).replace("T", " "))} · ${r.sources} kilder · primære ${r.verification?.primary || 0}, omtalt af flere ${r.verification?.corroborated || 0}, ubekræftede ${r.verification?.unverified || 0}${r.expires_at ? " · slettes " + esc(r.expires_at.slice(0, 10)) : ""}</div>
      <div class="row" style="gap:6px;margin-top:6px"><button class="btn sm" type="button" data-open="${r.id}">Åbn</button><button class="btn sub sm" type="button" data-export="md" data-rid="${r.id}">Markdown</button>
      <button class="btn ghost sm" type="button" data-export="json" data-rid="${r.id}">JSON</button><button class="btn ghost sm" type="button" data-del="${r.id}">Slet</button></div></article>`).join("")}</div>`
    : `<p class="muted">Ingen rapporter endnu. Start en undersøgelse under Søg.</p>`;
  bindExport(el);
  $$("[data-open]", el).forEach((b) => b.onclick = async () => { const r = await api(`/api/intel/reports/${b.dataset.open}`); el.innerHTML = `<button class="btn ghost sm" type="button" id="iback">← Alle rapporter</button>` + resultHtml(r) + exportBar(r); bindExport(el); $("#iback", el).onclick = () => tabReports(el, api); });
  $$("[data-del]", el).forEach((b) => b.onclick = async () => { if (!confirm("Slet rapporten og de kilder, kun den bruger?")) return; await api(`/api/intel/reports/${b.dataset.del}?with_sources=true`, { method: "DELETE" }); tabReports(el, api); });
}

/** Simpel graf: noder i cirkel, bekræftede relationer fuldt optrukket, udledte stiplet. Ren funktion (testes). */
export function graphSvg(g, size = 520) {
  const nodes = (g.nodes || []).slice(0, 60), idx = new Map(nodes.map((n, i) => [n.id, i])), c = size / 2, R = size / 2 - 70;
  const pos = nodes.map((_, i) => [c + R * Math.cos((2 * Math.PI * i) / Math.max(1, nodes.length)), c + R * Math.sin((2 * Math.PI * i) / Math.max(1, nodes.length))]);
  const edges = (g.edges || []).filter((e) => idx.has(e.src) && idx.has(e.dst));
  return `<svg class="intel-graph" viewBox="0 0 ${size} ${size}" role="img" aria-label="Vidensgraf">
    ${edges.map((e) => { const [a, b] = [pos[idx.get(e.src)], pos[idx.get(e.dst)]]; return `<line x1="${a[0].toFixed(1)}" y1="${a[1].toFixed(1)}" x2="${b[0].toFixed(1)}" y2="${b[1].toFixed(1)}" class="${e.confirmed ? "conf" : "inf"}"><title>${esc(e.relation)}${e.confirmed ? "" : " (udledt)"}</title></line>`; }).join("")}
    ${nodes.map((n, i) => `<g class="k-${esc(n.kind)}"><circle cx="${pos[i][0].toFixed(1)}" cy="${pos[i][1].toFixed(1)}" r="5"/><text x="${pos[i][0].toFixed(1)}" y="${(pos[i][1] - 8).toFixed(1)}">${esc(String(n.name).slice(0, 22))}</text></g>`).join("")}
  </svg>`;
}

async function tabKnowledge(el, api) {
  const st = await api("/api/intel/stats");
  el.innerHTML = `<div class="hq-kpis"><div class="hq-kpi"><span>Rapporter</span><b>${st.reports}</b><small>i dag ${st.today}/${st.daily_limit}</small></div>
      <div class="hq-kpi"><span>Kilder i vidensbasen</span><b>${st.documents}</b><small>${Object.entries(st.by_category || {}).map(([k, v]) => `${CATS[k] || k} ${v}`).join(" · ") || "–"}</small></div>
      <div class="hq-kpi"><span>Verifikation</span><b>${(st.by_verification?.primary || 0) + (st.by_verification?.corroborated || 0)}</b><small>${Object.entries(st.by_verification || {}).map(([k, v]) => `${VERIFY[k]?.[0] || k} ${v}`).join(" · ") || "–"}</small></div></div>
    <div class="card"><div class="row"><input id="kq" type="search" placeholder="Søg i tidligere indsamlet viden…" style="flex:1"/><button class="btn" id="kgo" type="button">Søg</button></div><div id="kout"></div></div>
    <div class="card"><h3 style="margin-top:0">Vidensgraf</h3><p class="muted" style="font-size:12px">Fuld linje = bekræftet af kildens egne data. Stiplet = udledt (fx af AI) – ikke et fastslået faktum.</p>
      <div class="row"><input id="gq" type="search" placeholder="Filtrér på navn (person, firma, teknologi…)" style="flex:1"/><button class="btn sub" id="ggo" type="button">Vis</button></div><div id="gout"></div></div>`;
  const showGraph = async () => {
    const g = await api("/api/intel/graph?q=" + encodeURIComponent($("#gq", el).value.trim()));
    const name = new Map(g.nodes.map((n) => [n.id, n.name]));
    $("#gout", el).innerHTML = g.nodes.length ? graphSvg(g) + `<details><summary>${g.edges.length} relationer (af ${g.counts.relations})</summary><ul class="intel-claims">${g.edges.map((e) => `<li>${esc(name.get(e.src))} <b>${esc(e.relation)}</b> ${esc(name.get(e.dst))} ${e.confirmed ? `<span class="badge ok">bekræftet</span>` : `<span class="badge warn">udledt</span>`}</li>`).join("")}</ul></details>` : `<p class="muted">Grafen er tom endnu.</p>`;
  };
  $("#ggo", el).onclick = showGraph; showGraph().catch(() => {});
  $("#kgo", el).onclick = async () => {
    const r = await api("/api/intel/knowledge?q=" + encodeURIComponent($("#kq", el).value.trim()));
    $("#kout", el).innerHTML = (r.results || []).map((s, i) => sourceHtml(s, i + 1)).join("") || `<p class="muted">Intet fundet.</p>`;
  };
}

async function tabGithub(el, api) {
  el.innerHTML = `<div class="card"><p class="muted" style="font-size:12.5px">Analysér et offentligt GitHub-projekt: opbygning, sprog, afhængigheder, licens og om det kan bruges i Jarvis. Jarvis kører aldrig kode fra repoet.</p>
    <div class="row"><input id="ghr" placeholder="ejer/navn, fx microsoft/autogen" style="flex:1"/><button class="btn" id="ghgo" type="button">Analysér</button></div><div id="ghout"></div></div>`;
  $("#ghgo", el).onclick = async () => {
    const out = $("#ghout", el); out.innerHTML = `<p class="muted">Læser repoet…</p>`;
    try {
      const r = await api("/api/intel/github/analyze?repo=" + encodeURIComponent($("#ghr", el).value.trim().replace(/^https:\/\/github\.com\//, "").replace(/\/$/, "")), { timeoutMs: 120000 });
      const lic = r.license || {};
      out.innerHTML = `<h3><a href="${esc(r.url)}" target="_blank" rel="noopener noreferrer">${esc(r.repo)}</a> <span class="badge ${lic.type === "tilladende" ? "ok" : lic.type === "copyleft" ? "warn" : "bad"}">${esc(lic.spdx || "ingen licens")}</span></h3>
        <p>${esc(r.description)}</p><p class="muted">★ ${r.stars} · forks ${r.forks} · sidst ændret ${esc(String(r.pushed_at || "").slice(0, 10))}${r.archived ? " · ARKIVERET" : ""} · ${esc(Object.keys(r.languages || {}).slice(0, 5).join(", "))}</p>
        <p><b>Licens:</b> ${esc(lic.advice || "")}</p>
        <p><b>Opbygning:</b> ${esc((r.architecture?.signals || []).join(", ") || "–")} · ${r.architecture?.files || 0} filer · mapper: ${esc((r.architecture?.top_level || []).slice(0, 12).join(", "))}</p>
        ${Object.entries(r.dependencies || {}).map(([f, d]) => `<p><b>${esc(f)}:</b> ${esc(d.slice(0, 30).join(", "))}</p>`).join("")}
        ${r.suggestion ? `<div class="card">${md(r.suggestion)}</div>` : ""}<p class="muted" style="font-size:12px">${esc(r.safety)}</p>`;
    } catch (e) { out.innerHTML = `<div class="warnbox">${esc(e.message)}</div>`; }
  };
}

const PROBE = { ok: ["Virker", "ok"], empty: ["Tomt svar", "warn"], error: ["Fejler", "bad"] };
const STATE = { ready: ["Klar", "ok"], needs_key: ["Mangler nøgle", "warn"], disabled: ["Slået fra", ""], unavailable: ["Ikke tilgængelig", "bad"] };

async function tabProviders(el, api) {
  const [p, s] = await Promise.all([api("/api/intel/providers"), api("/api/intel/settings")]);
  const off = new Set(s.disabled || []);
  el.innerHTML = `<p class="muted" style="font-size:12.5px">Nøgler gemmes krypteret på serveren under <b>Konto → Nøgler</b> og sendes aldrig til appen. Kilder uden nøgle bruger gratis, offentlige API'er. </p>
    <div class="row" style="gap:8px;margin-bottom:10px"><button class="btn sub" id="iprobe" type="button">Test alle kilder</button><span id="iprobeOut" class="muted" role="status">Prøver hver kilde med en lille søgning (ca. 20 sek.)</span></div>
    ${Object.entries(p.categories).map(([cat, label]) => `<div class="card"><h3 style="margin-top:0">${esc(label)}</h3><table class="intel-table"><tbody>
      ${p.providers.filter((x) => x.category === cat).map((x) => `<tr><td><label class="row" style="gap:6px"><input type="checkbox" data-prov="${x.id}" ${off.has(x.id) ? "" : "checked"} ${x.state === "unavailable" ? "disabled" : ""}/> ${esc(x.name)}</label>
        ${x.note ? `<small class="muted">${esc(x.note)}</small>` : ""}${x.key ? `<small class="muted"> · nøgle: <code>${esc(x.key)}</code>${x.key_set ? " ✓" : ""}</small>` : ""}</td>
        <td data-pstate="${x.id}">${badge(STATE, x.state)}${x.paid ? ` <span class="badge">betalt</span>` : ""}</td>
        <td><small class="muted">${x.health?.calls ? `${x.health.calls} kald · ${x.health.errors} fejl · ${x.health.last_ms} ms${x.health.rate_remaining ? ` · ${esc(x.health.rate_remaining)} tilbage` : ""}` : "ikke brugt endnu"}${x.health?.last_error ? `<br><span class="bad">${esc(x.health.last_error)}</span>` : ""}</small></td></tr>`).join("")}
    </tbody></table></div>`).join("")}
    <div class="card"><h3 style="margin-top:0">Dine RSS-feeds</h3><textarea id="ifeeds" rows="3" placeholder="https://… (én pr. linje, kun https)">${esc((s.feeds || []).join("\n"))}</textarea>
      <button class="btn sub sm" id="ifsave" type="button" style="margin-top:6px">Gem feeds</button></div>`;
  $$("[data-prov]", el).forEach((b) => b.onchange = async () => {
    const disabled = $$("[data-prov]", el).filter((x) => !x.checked && !x.disabled).map((x) => x.dataset.prov);
    await api("/api/intel/settings", { method: "PUT", body: { disabled } }); toast("Gemt");
  });
  $("#iprobe", el).onclick = async (e) => {
    const out = $("#iprobeOut", el); e.target.disabled = true; out.textContent = "Tester kilderne …";
    try {
      const r = await api("/api/intel/probe", { method: "POST", timeoutMs: 60000 });
      for (const x of r.results) { const td = $(`[data-pstate="${x.id}"]`, el); if (td && x.state !== "skip") td.innerHTML = badge(PROBE, x.state) + `<small class="muted">${x.ms} ms${x.state === "ok" ? "" : " · " + esc(x.info)}</small>`; }
      out.textContent = `${r.ok} af ${r.tried} kilder svarede med resultater`;
    } catch (err) { out.textContent = err.message; }
    e.target.disabled = false;
  };
  $("#ifsave", el).onclick = async () => { const r = await api("/api/intel/settings", { method: "PUT", body: { feeds: $("#ifeeds", el).value.split(/\s+/).filter(Boolean) } }); toast(`${r.feeds.length} feeds gemt`); };
}

async function tabSecurity(el, api) {
  const s = await api("/api/intel/settings");
  el.innerHTML = `<div class="card"><h3 style="margin-top:0">Sådan er du beskyttet</h3><ul class="intel-claims">
      <li>Alt hentet indhold er <b>data, ikke ordrer</b>: det pakkes ind og scannes for prompt injection. En hjemmeside kan aldrig ændre Jarvis' indstillinger eller bruge hans værktøjer.</li>
      <li>Kun offentlige adresser hentes (SSRF-værn ved hver omdirigering). Ingen eksekverbare filer eller arkiver, størrelsesloft, kun tekst/HTML/PDF.</li>
      <li>Tor/onion: kun Ahmias offentlige indeks via almindeligt net. Onion-sider hentes aldrig af serveren, ulovlige markedspladser filtreres fra, og anonyme kilder er altid ubekræftede.</li>
      <li>Ingen omgåelse af login, betalingsmure eller adgangskontrol. Ingen opslag på privatpersoner.</li>
      <li>Hver research logges i aktivitetsloggen. Dagligt loft pr. bruger og loft pr. dybde for tid, kilder og kald.</li></ul></div>
    <div class="card"><h3 style="margin-top:0">Domæner</h3>
      <label>Blokér altid (ét pr. linje)<textarea id="iblock" rows="3">${esc((s.blocked_domains || []).join("\n"))}</textarea></label>
      <label>Tillad kun (tom = alle offentlige)<textarea id="iallow" rows="2">${esc((s.allowed_domains || []).join("\n"))}</textarea></label></div>
    <div class="card"><h3 style="margin-top:0">Opbevaring</h3>
      <label>Slet rapporter og kilder automatisk efter <input id="iret" type="number" min="0" max="3650" value="${+s.retention_days || 0}" style="width:90px"/> dage (0 = behold til du sletter)</label>
      <div class="row" style="margin-top:10px;gap:8px"><button class="btn" id="isecsave" type="button">Gem</button><button class="btn danger" id="iwipe" type="button">Slet hele vidensbasen</button></div></div>`;
  const lines = (id) => $(id, el).value.split(/\s+/).map((x) => x.trim()).filter(Boolean);
  $("#isecsave", el).onclick = async () => {
    const r = await api("/api/intel/settings", { method: "PUT", body: { blocked_domains: lines("#iblock"), allowed_domains: lines("#iallow"), retention_days: +$("#iret", el).value || 0 } });
    toast(`Gemt · ${r.blocked_domains?.length || 0} blokerede domæner`);
  };
  $("#iwipe", el).onclick = async () => {
    if (prompt('Skriv SLET for at slette alle rapporter, kilder og hele vidensgrafen') !== "SLET") return;
    await api("/api/intel/knowledge?confirm=SLET", { method: "DELETE" }); ui.last = null; toast("Vidensbasen er slettet");
  };
}

// Knap i chatten: åbn rapporten i Intelligence Center
if (typeof document !== "undefined") document.addEventListener("click", async (e) => {
  const b = e.target.closest?.("[data-intel-open]"); if (!b) return;
  const A = await import("./account.js");
  try { ui = { ...ui, tab: "search", last: await A.api(`/api/intel/reports/${b.dataset.intelOpen}`) }; document.dispatchEvent(new CustomEvent("jarvis-go", { detail: "intel" })); }
  catch (err) { toast(err.message); }
});
