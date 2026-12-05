// Bolig: analysér en adresse (byggeret, tilbygning, handler) eller scan et postnummer for købscases.
import { $, esc, save, state, toast } from "./core.js";
import { api, isConnected } from "./account.js";
import { DEFAULTS, marketHTML, reportHTML } from "./property.js";

export const propertyApi = {
  analyze: (adresse, type = "villa") => api("/api/property/analyze", { method: "POST", body: { adresse, type } }),
  market: (postnr, type = "villa") => api(`/api/property/market?postnr=${encodeURIComponent(postnr)}&type=${encodeURIComponent(type)}`),
};

const TYPES = [["villa", "Villa"], ["raekkehus", "Rækkehus"], ["ejerlejlighed", "Ejerlejlighed"], ["fritidshus", "Fritidshus"], ["landejendom", "Landejendom"]];

export function renderBolig(host, { go }) {
  const s = (state.settings.bolig ||= { byggepris: DEFAULTS.byggeprisTilbygning, kvm: 40, seneste: [] });
  host.innerHTML = `<h2>Bolig &amp; investering</h2>
    <p class="muted">Byggeret, tilbygning, handler og købscases – hentet fra Plandata, Adressevælger og Boligsiden.</p>
    ${isConnected() ? `
    <form class="card" id="bAdr"><b>Analysér en adresse</b>
      <div class="row" style="margin-top:8px"><input id="bAdrIn" class="grow" placeholder="fx Skovvej 4, 8800 Viborg" required autocomplete="street-address">
      <select id="bType">${TYPES.map(([v, l]) => `<option value="${v}">${l}</option>`).join("")}</select><button class="btn">Analysér</button></div>
      <div class="row" style="margin-top:8px;font-size:12.5px"><label>Tilbygning <input id="bKvm" type="number" min="5" max="200" value="${s.kvm}" style="width:70px"> m²</label>
      <label>Byggepris <input id="bPris" type="number" min="5000" max="60000" step="500" value="${s.byggepris}" style="width:90px"> kr./m²</label></div></form>
    <form class="card" id="bMkt"><b>Find købscases i et område</b>
      <div class="row" style="margin-top:8px"><input id="bZip" inputmode="numeric" pattern="\\d{4}" placeholder="Postnummer, fx 8800" required style="flex:1 1 140px">
      <select id="bType2">${TYPES.map(([v, l]) => `<option value="${v}">${l}</option>`).join("")}</select><button class="btn">Scan</button></div></form>`
    : `<div class="card"><p>Boligdata hentes på serveren. Log ind først.</p><button class="btn sm" id="bLogin">Log ind</button></div>`}
    <div id="bOut"></div>
    ${s.seneste.length ? `<h3>Seneste</h3><div class="card" style="padding:4px 16px">${s.seneste.map((x) => `<div class="item"><button class="linkrow" data-again="${esc(x.q)}" data-kind="${x.kind}"><span>${esc(x.q)}</span></button></div>`).join("")}</div>` : ""}`;
  $("#bLogin")?.addEventListener("click", () => go("account"));
  const out = $("#bOut");
  const remember = (q, kind) => { s.seneste = [{ q, kind }, ...s.seneste.filter((x) => x.q !== q)].slice(0, 8); save("settings"); };
  const run = async (fn, label) => {
    out.innerHTML = `<div class="card muted">${esc(label)}…</div>`;
    try { out.innerHTML = `<div class="card">${await fn()}</div>`; }
    catch (e) { out.innerHTML = `<div class="card"><span class="badge bad">Fejl</span> ${esc(e.message || e)}</div>`; }
  };
  $("#bAdr")?.addEventListener("submit", (e) => {
    e.preventDefault();
    const q = $("#bAdrIn").value.trim();
    s.kvm = +$("#bKvm").value || 40; s.byggepris = +$("#bPris").value || DEFAULTS.byggeprisTilbygning; save("settings");
    remember(q, "adr");
    run(async () => reportHTML(await propertyApi.analyze(q, $("#bType").value), { kvm: s.kvm, byggepris: s.byggepris }), "Henter adresse, planer og handler");
  });
  $("#bMkt")?.addEventListener("submit", (e) => {
    e.preventDefault();
    const z = $("#bZip").value.trim(); remember(z, "zip");
    run(async () => marketHTML(await propertyApi.market(z, $("#bType2").value)), "Scanner markedet");
  });
  host.querySelectorAll("[data-again]").forEach((b) => (b.onclick = () => {
    if (b.dataset.kind === "zip") { $("#bZip").value = b.dataset.again; $("#bMkt").requestSubmit(); }
    else { $("#bAdrIn").value = b.dataset.again; $("#bAdr").requestSubmit(); }
  }));
  if (!isConnected()) toast("Log ind for at hente boligdata");
}
