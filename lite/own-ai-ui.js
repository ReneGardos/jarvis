// Indstillinger → "Egen AI-server": indsæt forbindelseskoden fra install.sh, test, og vælg hvornår den bruges.
import { esc, toast } from "./core.js";
import { ownAiConfig, ownStatus, parseConnectionCode, saveOwnAi, testOwnAi, normalizeUrl } from "./own-ai.js";

const GUIDE = "https://github.com/ReneGardos/jarvis/blob/main/docs/EGEN-AI-SERVER.md";
const MODE_TEXT = { first: "Bruges først – gratis-AI'en er reserve", backup: "Kun som reserve, når gratis-AI'en er travl", off: "Slået fra" };

export function ownAiCardHTML() {
  const c = ownAiConfig(), st = ownStatus();
  const state = !c ? "" : c.mode === "off" ? "Slået fra" : st.down ? `Kan ikke nås lige nu – gratis-AI'en bruges (${esc(st.lastError || "ukendt fejl")})` : `Klar${c.model ? " · " + esc(c.model) : ""}`;
  return `<div class="card own-ai" id="ownAiCard"><h3 style="margin-top:0">Egen AI-server</h3>
    <p class="muted" style="font-size:12.5px;margin-top:0">Din egen sprogmodel på din Mac eller server – intet tokenloft. Er maskinen slukket, bruger Jarvis gratis-AI'en som reserve.</p>
    ${c ? `<p class="own-state ${st.down ? "bad" : c.mode === "off" ? "" : "ok"}">${state}</p>
      <div class="segment" style="margin:8px 0">${["first", "backup", "off"].map((m) => `<button data-ownmode="${m}" class="${c.mode === m ? "on" : ""}">${m === "first" ? "Brug først" : m === "backup" ? "Kun reserve" : "Fra"}</button>`).join("")}</div>
      <p class="muted" style="font-size:12px;margin:0 0 8px">${MODE_TEXT[c.mode]}. Adresse: ${esc(c.url)}${c.vision === false ? " · billeder går til gratis-AI'en" : ""}</p>
      <div class="row"><button class="btn sub sm" id="ownTest" type="button">Test forbindelsen</button><button class="btn ghost sm" id="ownRemove" type="button">Fjern</button></div>`
    : `<label>Forbindelseskode (fra <code>./install.sh</code>)<textarea id="ownCode" rows="2" placeholder="jarvis-ai:…" autocomplete="off" autocapitalize="off" spellcheck="false"></textarea></label>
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
  root.querySelector("#ownTest")?.addEventListener("click", async (e) => { e.currentTarget.disabled = true; try { await runTest(ownAiConfig()); } finally { e.currentTarget.disabled = false; } });
  root.querySelector("#ownRemove")?.addEventListener("click", () => { if (!confirm("Fjern forbindelsen til din egen AI-server på denne enhed?")) return; saveOwnAi(null); toast("Fjernet – gratis-AI'en bruges"); rerender(); });
  root.querySelectorAll("[data-ownmode]").forEach((b) => b.addEventListener("click", () => { saveOwnAi({ ...ownAiConfig(), mode: b.dataset.ownmode }); rerender(); }));
}
