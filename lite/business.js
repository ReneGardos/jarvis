// Success Cleaning – virksomhedsmodul: kunder, medarbejdere, opgaver/vagter, fakturaer, overblik.
// Alt gemmes lokalt (state.business). Beløb i DKK, moms 25%.
import { $, download, esc, save, state, toast, uid } from "./core.js";
import { invoicePdf } from "./pdf.js";
import { contractsView, profitView, qualityView, timeView } from "./cleaning-ui.js";

function B() { state.business = state.business || { customers: [], employees: [], jobs: [], invoices: [] }; return state.business; }
let sub = "dash", bizHost = null;
const money = (n) => Math.round(+n || 0).toLocaleString("da-DK") + " kr";
const invTotal = (inv) => { const net = (inv.linjer || []).reduce((s, l) => s + (+l.antal || 0) * (+l.pris || 0), 0); return { net, moms: net * 0.25, total: net * 1.25 }; };
let draft = { kunde: "", linjer: [{ tekst: "", antal: 1, pris: 0 }] };

export function renderBusiness(host) {
  bizHost = host; B();
  const tabs = [["dash", "Overblik"], ["customers", "Kunder"], ["employees", "Medarbejdere"], ["jobs", "Opgaver"], ["contracts", "Aftaler"], ["time", "Tid & løn"], ["quality", "Kvalitet"], ["profit", "Rentabilitet"], ["invoices", "Fakturaer"]];
  host.innerHTML = `<div class="card" style="padding:14px 16px">
      <h2 style="margin:0 0 2px">Success Cleaning</h2>
      <div class="muted" style="font-size:12.5px;margin-bottom:10px">Kunder, medarbejdere, opgaver og fakturaer. Gemmes lokalt på din enhed.</div>
      <form class="biz-ask" id="bizAsk"><input id="bizAskIn" placeholder="Sig det til Jarvis, fx “faktura til Byg ApS: 12 timer á 450 kr.”" aria-label="Bed Jarvis"/>
        <button class="btn sm" type="submit">Send</button></form>
      <div class="biztabs">${tabs.map(([id, l]) => `<button class="biztab ${sub === id ? "on" : ""}" data-sub="${id}">${l}</button>`).join("")}</div>
    </div><div id="bizbody"></div>`;
  $("#bizAsk").onsubmit = async (e) => {
    e.preventDefault();
    const text = $("#bizAskIn").value.trim();
    if (!text) return;
    const { go } = await import("./app.js");
    state.settings.agent = "business"; save("settings");
    go("chat");
    setTimeout(() => { const i = $("#input"), f = $("#composer"); if (i && f) { i.value = text; f.requestSubmit(); } }, 60);
  };
  host.querySelectorAll("[data-sub]").forEach((b) => b.onclick = () => { sub = b.dataset.sub; renderBusiness(host); });
  const body = $("#bizbody");
  ({ dash, customers: () => entity(body, "customers"), employees: () => entity(body, "employees"), jobs: () => jobsView(body), invoices: () => invoicesView(body),
    contracts: () => contractsView(body, B(), () => renderBusiness(host)), time: () => timeView(body, B(), () => renderBusiness(host)),
    quality: () => qualityView(body, B(), () => renderBusiness(host)), profit: () => profitView(body, B()) }[sub] || dash)(body);
}

function dash(body) {
  const b = B();
  const open = b.jobs.filter((j) => j.status !== "faktureret").length;
  const paid = b.invoices.filter((i) => i.status === "betalt").reduce((s, i) => s + invTotal(i).total, 0);
  const out = b.invoices.filter((i) => i.status === "sendt").reduce((s, i) => s + invTotal(i).total, 0);
  const kpi = (l, v) => `<div class="kpi"><div class="kpi-v">${v}</div><div class="kpi-l">${l}</div></div>`;
  body.innerHTML = `<div class="card"><div class="kpis">
    ${kpi("Kunder", b.customers.length)}${kpi("Medarbejdere", b.employees.length)}${kpi("Åbne opgaver", open)}
    ${kpi("Omsætning (betalt)", money(paid))}${kpi("Udestående", money(out))}${kpi("Fakturaer", b.invoices.length)}</div>
    <p class="muted" style="font-size:12px;margin:10px 0 0">Tip: opret kunder og medarbejdere først, planlæg så opgaver, og lav fakturaer ud fra det udførte arbejde.</p></div>`;
}

const ENT = {
  customers: { title: "Kunder", one: "kunde", fields: [["navn", "Navn"], ["kontakt", "Kontaktperson"], ["tlf", "Telefon"], ["email", "E-mail"], ["adresse", "Adresse"]] },
  employees: { title: "Medarbejdere", one: "medarbejder", fields: [["navn", "Navn"], ["rolle", "Rolle"], ["tlf", "Telefon"], ["timeloen", "Timeløn (kr)", "number"]] },
};
function entity(body, key) {
  const cfg = ENT[key], list = B()[key];
  body.innerHTML = `<div class="card"><h3 style="margin-top:0">Ny ${cfg.one}</h3>
    <div class="bizform">${cfg.fields.map(([k, l, t]) => `<input data-f="${k}" placeholder="${l}" ${t === "number" ? 'type="number"' : ""} />`).join("")}</div>
    <button class="btn" id="bizAdd" style="margin-top:8px">Tilføj</button></div>
    <div class="card"><h3 style="margin-top:0">${cfg.title} (${list.length})</h3>
    ${list.length ? list.map((x) => `<div class="item"><div class="body"><b>${esc(x.navn || "(uden navn)")}</b><div class="sub">${cfg.fields.slice(1).map(([k]) => esc(x[k] || "")).filter(Boolean).join(" · ")}</div></div><button class="x" data-del="${x.id}">✕</button></div>`).join("") : `<div class="empty">Ingen endnu.</div>`}</div>`;
  $("#bizAdd").onclick = () => { const o = { id: uid() }; cfg.fields.forEach(([k]) => o[k] = body.querySelector(`[data-f="${k}"]`).value.trim()); if (!o.navn) return toast("Udfyld navn"); list.unshift(o); save("business"); renderBusiness(bizHost); };
  body.querySelectorAll("[data-del]").forEach((b) => b.onclick = () => { const i = list.findIndex((x) => x.id === b.dataset.del); if (i >= 0) { list.splice(i, 1); save("business"); renderBusiness(bizHost); } });
}

function jobsView(body) {
  const b = B();
  body.innerHTML = `<div class="card"><h3 style="margin-top:0">Ny opgave / vagt</h3>
    <div class="bizform">
      <input data-f="dato" type="date" />
      <select data-f="kunde"><option value="">Vælg kunde…</option>${b.customers.map((c) => `<option value="${c.id}">${esc(c.navn)}</option>`).join("")}</select>
      <select data-f="medarbejder"><option value="">Medarbejder…</option>${b.employees.map((e) => `<option value="${e.id}">${esc(e.navn)}</option>`).join("")}</select>
      <input data-f="timer" type="number" placeholder="Timer" />
      <input data-f="beskrivelse" placeholder="Beskrivelse" class="bizwide" />
    </div><button class="btn" id="bizAdd" style="margin-top:8px">Tilføj opgave</button></div>
    <div class="card"><h3 style="margin-top:0">Opgaver (${b.jobs.length})</h3>
    ${b.jobs.length ? b.jobs.map((j) => { const c = b.customers.find((x) => x.id === j.kunde), e = b.employees.find((x) => x.id === j.medarbejder); return `<div class="item"><div class="body"><b>${esc(j.beskrivelse || "Opgave")}</b><div class="sub">${esc(j.dato || "")} · ${esc(c?.navn || "—")} · ${esc(e?.navn || "—")} · ${j.timer || 0} t · <span class="badge ${j.status === "faktureret" ? "ok" : j.status === "udført" ? "warn" : ""}">${j.status || "planlagt"}</span></div></div><button class="x" data-cyc="${j.id}" title="Skift status">↻</button><button class="x" data-del="${j.id}">✕</button></div>`; }).join("") : `<div class="empty">Ingen opgaver endnu.</div>`}</div>`;
  $("#bizAdd").onclick = () => { const g = (k) => body.querySelector(`[data-f="${k}"]`).value; const o = { id: uid(), dato: g("dato"), kunde: g("kunde"), medarbejder: g("medarbejder"), timer: +g("timer") || 0, beskrivelse: g("beskrivelse").trim(), status: "planlagt" }; b.jobs.unshift(o); save("business"); renderBusiness(bizHost); };
  body.querySelectorAll("[data-cyc]").forEach((x) => x.onclick = () => { const j = b.jobs.find((j) => j.id === x.dataset.cyc); const order = ["planlagt", "udført", "faktureret"]; j.status = order[(order.indexOf(j.status || "planlagt") + 1) % 3]; save("business"); renderBusiness(bizHost); });
  body.querySelectorAll("[data-del]").forEach((x) => x.onclick = () => { b.jobs = b.jobs.filter((j) => j.id !== x.dataset.del); save("business"); renderBusiness(bizHost); });
}

function invoiceText(inv) {
  const b = B(), c = b.customers.find((x) => x.id === inv.kunde), t = invTotal(inv);
  const L = ["SUCCESS CLEANING ApS", "Erhvervsrengøring", "================================", "",
    `Faktura nr. ${inv.nr}`, `Dato: ${inv.dato}`, `Kunde: ${c?.navn || "—"}`, c?.adresse ? c.adresse : "", "", "Ydelser:"];
  (inv.linjer || []).forEach((l) => L.push(`  ${l.tekst}  ${l.antal} × ${money(l.pris)} = ${money((+l.antal || 0) * (+l.pris || 0))}`));
  L.push("", `Netto: ${money(t.net)}`, `Moms 25%: ${money(t.moms)}`, `I alt: ${money(t.total)}`, "", "Betaling: 8 dage netto.", "Tak for samarbejdet.");
  return L.filter((x) => x !== undefined).join("\n");
}
function invoicesView(body) {
  const b = B();
  body.innerHTML = `<div class="card"><h3 style="margin-top:0">Ny faktura</h3>
    <select id="invKunde" style="margin-bottom:8px"><option value="">Vælg kunde…</option>${b.customers.map((c) => `<option value="${c.id}" ${draft.kunde === c.id ? "selected" : ""}>${esc(c.navn)}</option>`).join("")}</select>
    <div id="invLines">${draft.linjer.map((l, i) => `<div class="bizline"><input data-l="${i}" data-k="tekst" placeholder="Ydelse" value="${esc(l.tekst)}" class="bizwide" /><input data-l="${i}" data-k="antal" type="number" value="${l.antal}" style="width:62px" /><input data-l="${i}" data-k="pris" type="number" value="${l.pris}" placeholder="pris" style="width:86px" /><button class="x" data-rml="${i}">✕</button></div>`).join("")}</div>
    <button class="btn sub sm" id="invAddLine" style="margin-top:4px">＋ Linje</button>
    <div style="margin-top:8px;text-align:right" id="invTot"></div>
    <button class="btn" id="invSave" style="margin-top:8px">Gem faktura</button></div>
    <div class="card"><h3 style="margin-top:0">Fakturaer (${b.invoices.length})</h3>
    ${b.invoices.length ? b.invoices.map((inv) => { const c = b.customers.find((x) => x.id === inv.kunde), t = invTotal(inv); return `<div class="item"><div class="body"><b>Faktura ${esc(String(inv.nr))}</b> – ${esc(c?.navn || "—")}<div class="sub">${esc(inv.dato)} · ${money(t.total)} inkl. moms · <span class="badge ${inv.status === "betalt" ? "ok" : inv.status === "sendt" ? "warn" : ""}">${inv.status}</span></div></div><button class="x" data-inv="${inv.id}" title="Skift status">↻</button><button class="x" data-dl="${inv.id}" title="Hent som PDF">⬇</button><button class="x" data-send="${inv.nr}" title="Send til kunden">✉</button><button class="x" data-del="${inv.id}">✕</button></div>`; }).join("") : `<div class="empty">Ingen fakturaer endnu.</div>`}</div>`;
  const recalc = () => { const t = invTotal(draft); const el = $("#invTot"); if (el) el.innerHTML = `Netto ${money(t.net)} · moms ${money(t.moms)} · <b>Total ${money(t.total)}</b>`; };
  recalc();
  $("#invKunde").onchange = (e) => draft.kunde = e.target.value;
  body.querySelectorAll("[data-l]").forEach((inp) => inp.oninput = () => { draft.linjer[+inp.dataset.l][inp.dataset.k] = inp.dataset.k === "tekst" ? inp.value : (+inp.value || 0); recalc(); });
  $("#invAddLine").onclick = () => { draft.linjer.push({ tekst: "", antal: 1, pris: 0 }); renderBusiness(bizHost); };
  body.querySelectorAll("[data-rml]").forEach((x) => x.onclick = () => { draft.linjer.splice(+x.dataset.rml, 1); if (!draft.linjer.length) draft.linjer = [{ tekst: "", antal: 1, pris: 0 }]; renderBusiness(bizHost); });
  $("#invSave").onclick = () => { if (!draft.kunde) return toast("Vælg kunde"); const lines = draft.linjer.filter((l) => l.tekst.trim()); if (!lines.length) return toast("Tilføj mindst én linje"); b.invoices.unshift({ id: uid(), nr: 1000 + b.invoices.length + 1, kunde: draft.kunde, dato: new Date().toISOString().slice(0, 10), linjer: lines, status: "kladde" }); save("business"); draft = { kunde: "", linjer: [{ tekst: "", antal: 1, pris: 0 }] }; renderBusiness(bizHost); toast("Faktura gemt"); };
  body.querySelectorAll("[data-inv]").forEach((x) => x.onclick = () => { const inv = b.invoices.find((i) => i.id === x.dataset.inv); const order = ["kladde", "sendt", "betalt"]; inv.status = order[(order.indexOf(inv.status) + 1) % 3]; save("business"); renderBusiness(bizHost); });
  body.querySelectorAll("[data-send]").forEach((x) => x.onclick = async () => {
    const { go } = await import("./app.js");
    state.settings.agent = "business"; save("settings"); go("chat");
    setTimeout(() => { const i = $("#input"), f = $("#composer"); if (i && f) { i.value = `Send faktura ${x.dataset.send} til kunden`; f.requestSubmit(); } }, 60);
  });
  body.querySelectorAll("[data-dl]").forEach((x) => x.onclick = () => { const inv = b.invoices.find((i) => i.id === x.dataset.dl); const c = b.customers.find((k) => k.id === inv.kunde) || {};
    const blob = new Blob([invoicePdf(inv, c, state.settings.company || {})], { type: "application/pdf" });
    const url = URL.createObjectURL(blob), link = document.createElement("a");
    link.href = url; link.download = `faktura-${inv.nr}.pdf`; document.body.appendChild(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000); });
  body.querySelectorAll("[data-del]").forEach((x) => x.onclick = () => { b.invoices = b.invoices.filter((i) => i.id !== x.dataset.del); save("business"); renderBusiness(bizHost); });
}
