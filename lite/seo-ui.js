// SEO-tjek: serveren henter siden (kun offentlige adresser) og giver en score og konkrete fund på dansk.
import { $, esc, save, state } from "./core.js";
import { api, isConnected } from "./account.js";

const SEV = { high: ["Vigtig", "bad"], medium: ["Middel", "warn"], low: ["Lille", ""] };

/** Gemmer de seneste tjek pr. adresse, så du kan se om siden er blevet bedre. */
export function rememberAudit(history, rep, now = Date.now()) {
  const h = (history || []).filter((x) => x.url !== rep.url);
  const prev = (history || []).find((x) => x.url === rep.url);
  h.unshift({ url: rep.url, score: rep.score, at: now, prev: prev ? prev.score : null });
  return h.slice(0, 12);
}

export function renderSeo(host, { go }) {
  const hist = state.settings.seoHistory || [];
  host.innerHTML = `
    <h2>SEO-tjek</h2>
    <p class="muted">Tjek en hjemmeside: titel, beskrivelse, overskrifter, billeder, mobilvisning, hastighed og strukturerede data.</p>
    ${isConnected() ? `<form class="card row" id="seoForm" style="gap:8px">
      <input id="seoUrl" type="url" inputmode="url" placeholder="https://din-side.dk" required style="flex:1 1 240px" autocomplete="url">
      <button class="btn" type="submit">Tjek siden</button></form>`
    : `<div class="card"><p>SEO-tjekket kører på serveren, så siden kan hentes sikkert. Log ind først.</p><button class="btn sm" id="seoLogin">Log ind</button></div>`}
    <div id="seoOut"></div>
    ${hist.length ? `<h3>Seneste tjek</h3><div class="card" style="padding:4px 16px">${hist.map((x) => `
      <div class="item"><div class="body"><button class="linkrow" data-url="${esc(x.url)}"><span>${esc(x.url)}</span></button>
        <div class="sub">${new Date(x.at).toLocaleDateString("da-DK", { day: "numeric", month: "short" })}${x.prev != null ? ` · før ${x.prev}` : ""}</div></div>
        <b class="seo-mini ${x.score >= 80 ? "ok-t" : x.score >= 50 ? "" : "bad-t"}">${x.score}</b></div>`).join("")}</div>` : ""}`;
  $("#seoLogin")?.addEventListener("click", () => go("account"));
  host.querySelectorAll("[data-url]").forEach((b) => (b.onclick = () => { const i = $("#seoUrl"); if (i) { i.value = b.dataset.url; $("#seoForm").requestSubmit(); } }));
  const f = $("#seoForm");
  if (!f) return;
  f.onsubmit = async (e) => {
    e.preventDefault();
    const btn = f.querySelector("button"), out = $("#seoOut");
    btn.disabled = true; btn.textContent = "Tjekker…"; out.innerHTML = "";
    try {
      const rep = await api("/api/seo/audit", { method: "POST", body: { url: $("#seoUrl").value.trim() } });
      state.settings.seoHistory = rememberAudit(state.settings.seoHistory, rep);
      save("settings");
      out.innerHTML = report(rep);
    } catch (x) { out.innerHTML = `<div class="warnbox">${esc(x.message)}</div>`; }
    finally { btn.disabled = false; btn.textContent = "Tjek siden"; }
  };
}

function report(r) {
  const bad = r.checks.filter((c) => !c.ok), good = r.checks.filter((c) => c.ok);
  const f = r.facts;
  return `<section class="card seo">
    <div class="seo-head">
      <div class="seo-score ${r.score >= 80 ? "ok" : r.score >= 50 ? "warn" : "bad"}" role="img" aria-label="Score ${r.score} af 100"><b>${r.score}</b><small>af 100</small></div>
      <div class="seo-meta"><b>${esc(f.title || r.url)}</b><div class="sub">${esc(r.url)}</div>
        <div class="sub">${f.words} ord · ${f.images} billeder · ${f.internal_links} interne og ${f.external_links} eksterne links${f.ms != null ? ` · ${f.ms} ms` : ""}</div></div>
    </div>
    ${bad.length ? `<h3>Det kan forbedres (${bad.length})</h3><ul class="seo-list">${bad.map((c) => `<li>
      <span class="badge ${SEV[c.severity][1]}">${SEV[c.severity][0]}</span><div><b>${esc(c.title)}</b>${c.detail ? `<div class="sub">${esc(c.detail)}</div>` : ""}</div></li>`).join("")}</ul>`
      : `<div class="okbox">Ingen fund – siden følger alle punkterne.</div>`}
    <details><summary>I orden (${good.length})</summary><ul class="seo-list ok">${good.map((c) => `<li><span class="st-light ok"></span><div>${esc(c.title)}${c.detail ? ` <span class="sub">· ${esc(c.detail)}</span>` : ""}</div></li>`).join("")}</ul></details>
    <div class="muted" style="font-size:12px;margin-top:8px">Tjekket ser på selve siden, ikke på placeringer i Google eller links fra andre sider.</div>
  </section>`;
}
