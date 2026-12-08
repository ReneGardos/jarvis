// Indstillinger → "Egen AI-server": indsæt forbindelseskoden fra install.sh, test, og vælg hvornår den bruges.
import { esc, toast } from "./core.js";
import { api as serverApi, cachedUser, isConnected } from "./account.js";
import { linkAgents, unlinkAgents } from "./own-ai.js";
import { clearPending, cloudInitText, connectionCode, localStats, statsLine, ownAiConfig, ownStatus, parseConnectionCode, pendingKey, saveOwnAi, sslipUrl, testOwnAi, normalizeUrl } from "./own-ai.js";

const GUIDE = "https://github.com/ReneGardos/jarvis/blob/main/docs/EGEN-AI-SERVER.md";
const MODE_TEXT = { first: "Bruges først – gratis-AI'en er reserve", backup: "Kun som reserve, når gratis-AI'en er travl", off: "Slået fra" };

export function ownAiCardHTML() {
  const c = ownAiConfig(), st = ownStatus();
  const state = !c ? "" : c.mode === "off" ? "Slået fra" : st.down ? `Kan ikke nås lige nu – gratis-AI'en bruges (${esc(st.lastError || "ukendt fejl")})` : `Klar${c.model ? " · " + esc(c.model) : ""}`;
  return `<div class="card own-ai" id="ownAiCard"><h3 style="margin-top:0">Egen AI-server</h3>
    <p class="muted" style="font-size:12.5px;margin-top:0">Din egen sprogmodel på din Mac eller server – intet tokenloft. Er maskinen slukket, bruger Jarvis gratis-AI'en som reserve.</p>
    ${c ? `<p class="own-state ${st.down ? "bad" : c.mode === "off" ? "" : "ok"}">${state}</p>
      ${statsLine(localStats()) ? `<p class="muted own-stats" style="font-size:12px;margin:4px 0 0">${esc(statsLine(localStats()))}</p>` : ""}
      <div class="segment" style="margin:8px 0">${["first", "backup", "off"].map((m) => `<button data-ownmode="${m}" class="${c.mode === m ? "on" : ""}">${m === "first" ? "Brug først" : m === "backup" ? "Kun reserve" : "Fra"}</button>`).join("")}</div>
      <p class="muted" style="font-size:12px;margin:0 0 8px">${MODE_TEXT[c.mode]}. Adresse: ${esc(c.url)}${c.vision === false ? " · billeder går til gratis-AI'en" : ""}</p>
      ${isConnected() && cachedUser()?.role === "super_admin" ? `<div class="own-agents" style="margin:0 0 10px;padding:10px;border:1px solid var(--line);border-radius:12px">
        <b style="font-size:13px">Agenterne på Jarvis-serveren</b>
        <p class="muted" style="font-size:12px;margin:4px 0 8px">Lad også agenter og rutiner bruge din egen AI-server. Serverens nøgle gemmes krypteret på Jarvis-serveren. Tale-til-tekst bruger stadig gratis-tjenesten.</p>
        <div class="row"><button class="btn sub sm" id="ownAgents" type="button">Brug også til agenterne</button><button class="btn ghost sm" id="ownAgentsOff" type="button">Slå fra</button></div></div>` : ""}
      <div class="row"><button class="btn sub sm" id="ownTest" type="button">Test forbindelsen</button><button class="btn ghost sm" id="ownCopyCode" type="button" title="Til at forbinde en anden enhed">Kopiér kode til anden enhed</button><button class="btn ghost sm" id="ownRemove" type="button">Fjern</button></div>`
    : `<details class="own-cloud" id="ownCloud"><summary><b>Opret sky-server</b> <span class="muted">– uden Terminal, ca. 20 minutter</span></summary>
        <ol class="own-steps">
          <li>Opret en konto hos en serverudbyder, fx <a href="https://www.hetzner.com/cloud" target="_blank" rel="noopener">Hetzner Cloud</a>, og tryk <b>Add Server</b>. Vælg <b>Ubuntu 24.04</b> og en server med mindst 16 GB RAM (helst 32 GB). Serveren koster penge hver måned – prisen står hos udbyderen.</li>
          <li>Kopiér teksten herunder, og indsæt den i feltet <b>Cloud config</b> (også kaldet "User data"), før du trykker Create:
            <textarea id="ownCloudText" rows="4" readonly spellcheck="false"></textarea>
            <button class="btn sub sm" id="ownCloudCopy" type="button">Kopiér teksten</button>
            <span class="muted" style="font-size:11.5px;display:block;margin-top:4px">Teksten indeholder serverens hemmelige nøgle – del den ikke med andre.</span></li>
          <li>Når serveren er oprettet, står dens <b>IP-adresse</b> (fire tal med punktummer) på siden. Skriv den her:
            <div class="row" style="margin-top:6px"><input id="ownCloudIp" inputmode="decimal" placeholder="fx 65.108.12.34" autocomplete="off" style="max-width:190px"/><button class="btn sm" id="ownCloudGo" type="button">Forbind</button></div>
            <span class="muted" style="font-size:11.5px;display:block;margin-top:4px">Serveren henter selv modellen første gang. Det tager typisk 10-30 minutter – prøv igen, hvis den ikke svarer endnu.</span></li>
        </ol></details>
      <label style="margin-top:10px">Har du allerede en server? Forbindelseskode (fra <code>./install.sh</code>)<textarea id="ownCode" rows="2" placeholder="jarvis-ai:…" autocomplete="off" autocapitalize="off" spellcheck="false"></textarea></label>
      <details style="margin-top:6px"><summary class="muted" style="font-size:12.5px">Indtast adresse og nøgle i stedet</summary>
        <div class="grid2" style="margin-top:6px"><label>Adresse<input id="ownUrl" placeholder="https://min-mac.tailnet.ts.net" autocapitalize="off" spellcheck="false"/></label>
        <label>Nøgle<input id="ownKey" type="password" autocomplete="off"/></label></div></details>
      <div class="row" style="margin-top:8px"><button class="btn sm" id="ownSave" type="button">Forbind og test</button>
        <a class="btn ghost sm" href="${GUIDE}" target="_blank" rel="noopener">Sådan sætter du serveren op</a></div>`}
    <p class="muted own-result" id="ownResult" style="font-size:12.5px;margin:8px 0 0" role="status"></p>
    <p class="muted" style="font-size:11.5px;margin:6px 0 0">Adresse og nøgle gemmes kun på denne enhed. Sæt den op på hver enhed, du bruger.</p>
  </div>`;
}

export function wireOwnAi(root, rerender) {
  const out = root.querySelector("#ownResult");
  const show = (txt, ok) => { if (out) { out.textContent = txt; out.className = "muted own-result " + (ok ? "ok" : ok === false ? "bad" : ""); } };
  const agentBtn = root.querySelector("#ownAgents"), agentOff = root.querySelector("#ownAgentsOff");
  if (agentBtn) agentBtn.onclick = async () => {
    const cfg = ownAiConfig();
    if (!confirm("Lad agenterne på Jarvis-serveren bruge din egen AI-server?\n\nNøglen til din AI-server sendes til Jarvis-serveren og gemmes krypteret dér. Du kan slå det fra igen.")) return;
    agentBtn.disabled = true; show("Kobler agenterne på …");
    try { const r = await linkAgents(cfg, serverApi); show(r.ok ? `Agenterne kan nu bruge din egen AI-server ✓${r.updated ? " (opdateret)" : ""}. Den vælges, når den svarer – ellers bruges de andre modeller.` : r.error, r.ok); }
    catch (e) { show(`Kunne ikke koble agenterne på: ${e?.message || e}`, false); }
    agentBtn.disabled = false;
  };
  if (agentOff) agentOff.onclick = async () => {
    agentOff.disabled = true;
    try { const r = await unlinkAgents(serverApi); show(r.removed ? "Agenterne bruger ikke længere din egen AI-server." : "Agenterne var ikke koblet på.", true); }
    catch (e) { show(`Kunne ikke slå det fra: ${e?.message || e}`, false); }
    agentOff.disabled = false;
  };
  const runTest = async (cfg) => {
    show("Tester … (første gang kan modellen være op til et par minutter om at starte)");
    const r = await testOwnAi(cfg);
    if (!r.ok) { show(r.error, false); return r; }
    saveOwnAi({ ...cfg, model: r.model, vision: r.vision ? null : false, checkedAt: Date.now() });
    show(`Virker ✓ ${r.model} svarede på ${(r.ms / 1000).toFixed(1)} sek.${r.vision ? " Kan også se billeder." : ""}`, true);
    return r;
  };
  root.querySelector("#ownSave")?.addEventListener("click", async (e) => {
    const btn = e.currentTarget;
    const code = root.querySelector("#ownCode")?.value || "";
    let cfg = code.trim() ? parseConnectionCode(code) : null;
    if (!cfg && !code.trim()) { const url = normalizeUrl(root.querySelector("#ownUrl")?.value), key = (root.querySelector("#ownKey")?.value || "").trim(); if (url && key) cfg = { url, key }; }
    if (!cfg) return show(code.trim() ? "Koden kunne ikke læses. Kopiér hele linjen, der starter med jarvis-ai: (eller kør ./install.sh --show)." : "Indsæt forbindelseskoden, eller udfyld adresse (https://…) og nøgle.", false);
    btn.disabled = true;
    try {
      const r = await runTest(cfg);
      if (r.ok) { toast("Egen AI-server forbundet"); setTimeout(rerender, 900); }
    } finally { btn.disabled = false; }
  });
  // Sky-server: tekst til serverudbyderen + forbind via IP
  const cloud = root.querySelector("#ownCloud");
  if (cloud) {
    const fill = () => { const t = root.querySelector("#ownCloudText"); if (t && !t.value) t.value = cloudInitText(pendingKey()); };
    cloud.addEventListener("toggle", () => { if (cloud.open) fill(); });
    if (localStorage.getItem("jarvis_own_ai_pending")) { cloud.open = true; fill(); }
    root.querySelector("#ownCloudCopy").addEventListener("click", async () => {
      fill(); const t = root.querySelector("#ownCloudText");
      try { await navigator.clipboard.writeText(t.value); toast("Kopieret – indsæt den i feltet Cloud config"); } catch { t.focus(); t.select(); toast("Markér og kopiér teksten selv"); }
    });
    root.querySelector("#ownCloudGo").addEventListener("click", async (e) => {
      const url = sslipUrl(root.querySelector("#ownCloudIp").value);
      if (!url) return show("Skriv serverens IP-adresse – fire tal med punktummer, fx 65.108.12.34.", false);
      const btn = e.currentTarget; btn.disabled = true;
      try {
        const r = await runTest({ url, key: pendingKey() });
        if (r.ok) { clearPending(); toast("Din sky-server er forbundet"); setTimeout(rerender, 900); }
        else if (/svarer ikke/.test(r.error)) show("Serveren svarer ikke endnu. Den er nok stadig ved at gøre sig klar (10-30 minutter efter oprettelsen) – prøv igen om lidt. Tjek også, at IP-adressen er rigtig.", false);
      } finally { btn.disabled = false; }
    });
  }
  root.querySelector("#ownCopyCode")?.addEventListener("click", async () => {
    const code = connectionCode(ownAiConfig());
    try { await navigator.clipboard.writeText(code); toast("Kode kopieret – indsæt den under Egen AI-server på den anden enhed"); } catch { prompt("Kopiér koden:", code); }
  });
  root.querySelector("#ownTest")?.addEventListener("click", async (e) => { e.currentTarget.disabled = true; try { await runTest(ownAiConfig()); } finally { e.currentTarget.disabled = false; } });
  root.querySelector("#ownRemove")?.addEventListener("click", () => { if (!confirm("Fjern forbindelsen til din egen AI-server på denne enhed?")) return; saveOwnAi(null); toast("Fjernet – gratis-AI'en bruges"); rerender(); });
  root.querySelectorAll("[data-ownmode]").forEach((b) => b.addEventListener("click", () => { saveOwnAi({ ...ownAiConfig(), mode: b.dataset.ownmode }); rerender(); }));
}
