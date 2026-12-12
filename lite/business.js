// Firma: flere firmaer med hver deres kunder, medarbejdere, opgaver, tilbud, fakturaer, udgifter og aftaler.
// Menuen glider ind fra venstre (☰ eller stryg fra kanten) med firmaskift, alle funktioner og hurtige handlinger.
// På store skærme står menuen fast i venstre side. Alt gemmes lokalt (state.business) og synkroniseres som før.
import { $, $$, esc, save, state, toast, uid } from "./core.js";
import { attachAddressSuggest } from "./addr-suggest.js";
if (typeof document !== "undefined") document.addEventListener("focusin", (e) => { if (e.target?.matches?.('input[data-f="adresse"]')) attachAddressSuggest(e.target); });
import { ic } from "./icons.js";
import { emailFieldsOk, openComposer } from "./email-ui.js";
import { isValidEmail } from "./email-kit.js";
import { invoicePdf } from "./pdf.js";
import { agreementsView, moneyView, useBiz, weekView } from "./clean-ui.js";
import { localSignals } from "./company.js";
import { blockBody, normalizeBlock } from "./blocks.js";
import * as F from "./firms.js";

const biz = () => F.ensureFirms(state.business ||= {}, state.settings);
let sub = "dash", bizHost = null, cur = null, drawer = null, q = "", jobFilter = "alle", editing = null, swipeOff = null;
let draft = { kunde: "", linjer: [{ tekst: "", antal: 1, pris: 0 }] }, qdraft = { kunde: "", titel: "", linjer: [{ tekst: "", antal: 1, pris: 0 }] };
const money = (n) => Math.round(+n || 0).toLocaleString("da-DK") + " kr";
const wide = () => matchMedia("(min-width: 1000px)").matches;
const persist = () => { F.commit(biz(), cur); save("business"); };
const firm = () => F.activeFirm(biz(), state.settings);
const re = () => renderBusiness(bizHost);

const SECTIONS = [
  ["dash", "Overblik", "home"], ["week", "Ugeplan", "calendar", "week"], ["agreements", "Faste aftaler", "repeat", "agreements"],
  ["customers", "Kunder", "briefcase"], ["employees", "Medarbejdere", "user"], ["jobs", "Opgaver", "check"],
  ["quotes", "Tilbud", "tag", "quotes"], ["invoices", "Fakturaer", "file"], ["expenses", "Udgifter", "down", "expenses"],
  ["money", "Løn & DB", "bolt", "money"], ["settings", "Firmaindstillinger", "gear"],
];
const sections = (f) => SECTIONS.filter(([, , , mod]) => !mod || (f.moduler || []).includes(mod));

export function renderBusiness(host) {
  try { draw(host); }
  catch (e) {
    console.error("Firma:", e);
    host.innerHTML = `<div class="card"><h2 style="margin-top:0">Firma kunne ikke åbne</h2>
      <p class="muted">Der er noget i dine firmadata, siden ikke kunne læse. Dine data er ikke ændret.</p>
      <pre class="warnbox" style="white-space:pre-wrap;font-size:12px">${esc(String(e?.stack || e?.message || e).slice(0, 600))}</pre>
      <div class="row" style="gap:8px;flex-wrap:wrap"><button class="btn" id="fmRetry" type="button">Prøv igen</button><button class="btn ghost" id="fmReset" type="button">Gå til overblik</button></div></div>`;
    $("#fmRetry", host).onclick = () => renderBusiness(host);
    $("#fmReset", host).onclick = () => { sub = "dash"; editing = null; renderBusiness(host); };
  }
}

function draw(host) {
  bizHost = host;
  if (drawer === null) drawer = wide();   // stor skærm: menuen står fremme; telefon: glider ind
  const b = biz(), f = firm();
  cur = F.scope(b, f.id);
  useBiz(() => cur, persist);
  const secs = sections(f);
  if (!["all", "new"].includes(sub) && !secs.some(([id]) => id === sub)) sub = "dash";
  const title = sub === "all" ? "Alle firmaer" : sub === "new" ? "Nyt firma" : (SECTIONS.find(([id]) => id === sub) || [])[1];
  host.innerHTML = `<section class="firm ${drawer ? "drawer-open" : ""}" style="--firm:${esc(f.farve || "#D4AF37")}">
    <header class="firm-head card">
      <button class="iconbtn firm-burger" id="fmMenu" type="button" aria-label="Åbn firmamenuen" aria-expanded="${drawer}">${ic("menu", 20)}</button>
      <button class="firm-cur" id="fmCur" type="button" aria-label="Skift firma"><span class="firm-ic">${esc(f.ikon || "🏢")}</span>
        <span class="firm-nm"><b>${esc(f.navn)}</b><small>${esc(title || "")}${f.branche ? " · " + esc(f.branche) : ""}</small></span><span class="firm-caret">▾</span></button>
      <form class="biz-ask" id="bizAsk"><input id="bizAskIn" placeholder="Sig det til Jarvis, fx “faktura til Byg ApS: 12 timer á 450 kr.”" aria-label="Bed Jarvis"/>
        <button class="btn sm" type="submit">Send</button></form>
    </header>
    <div class="firm-layout">
      <nav class="firm-drawer" id="fmDrawer" aria-label="Firmamenu">${drawerHtml(b, f, secs)}</nav>
      <div class="firm-scrim" id="fmScrim" aria-hidden="true"></div>
      <div class="firm-main" id="bizbody"></div>
    </div></section>`;
  wireShell(host);
  const body = $("#bizbody", host);
  const views = { dash, week: () => weekView(body, re), agreements: () => agreementsView(body, re), money: () => moneyView(body),
    customers: () => entity(body, "customers"), employees: () => entity(body, "employees"), jobs: () => jobsView(body), invoices: () => invoicesView(body),
    quotes: () => quotesView(body), expenses: () => expensesView(body), settings: () => settingsView(body), all: () => allView(body), new: () => newFirmView(body) };
  try { (views[sub] || dash)(body); } catch (e) { body.innerHTML = `<div class="warnbox">${esc(e.message || String(e))}</div>`; }
}

// ---------------- Menu fra venstre ----------------
function drawerHtml(b, f, secs) {
  const sum = F.allFirmsSummary(b);
  return `<div class="fd-sec"><div class="fd-h">Firmaer</div>
      ${sum.map((s) => `<button class="fd-firm ${s.id === f.id ? "on" : ""}" data-firm="${esc(s.id)}" type="button" style="--c:${esc(s.farve || "#D4AF37")}">
        <span class="firm-ic sm">${esc(s.ikon || "🏢")}</span><span class="fd-fn"><b>${esc(s.navn)}</b><small>${s.udestaaende ? `${money(s.udestaaende)} udestående` : `${s.kunder} kunder`}${s.overForfald ? ` · <i class="fd-warn">${s.overForfald} over forfald</i>` : ""}</small></span>
        ${s.id === f.id ? `<span class="fd-check">✓</span>` : ""}</button>`).join("")}
      <div class="fd-row"><button class="fd-link" data-sub="new" type="button">＋ Nyt firma</button>${sum.length > 1 ? `<button class="fd-link" data-sub="all" type="button">Alle firmaer</button>` : ""}</div></div>
    <div class="fd-sec"><div class="fd-h">${esc(f.navn)}</div>
      ${secs.map(([id, label, icon]) => `<button class="fd-item ${sub === id ? "on" : ""}" data-sub="${id}" type="button">${ic(icon, 18)}<span>${esc(label)}</span>${badge(id)}</button>`).join("")}</div>
    <div class="fd-sec"><div class="fd-h">Hurtigt</div>
      <div class="fd-quick">
        <button data-quick="invoice" type="button">＋ Faktura</button>${(f.moduler || []).includes("quotes") ? `<button data-quick="quote" type="button">＋ Tilbud</button>` : ""}
        <button data-quick="customer" type="button">＋ Kunde</button>${(f.moduler || []).includes("expenses") ? `<button data-quick="expense" type="button">＋ Udgift</button>` : ""}
        <button data-quick="page" type="button">✦ Lav en side over firmaet</button>
      </div></div>`;
}
function badge(id) {
  const n = { invoices: cur.invoices.filter((i) => i.status === "sendt").length, jobs: cur.jobs.filter((j) => j.status === "udført").length, quotes: cur.quotes.filter((x) => x.status === "sendt").length }[id];
  return n ? `<span class="fd-badge">${n}</span>` : "";
}

function setDrawer(open) {
  const sec = bizHost?.querySelector(".firm"); if (!sec) return;
  drawer = open;
  sec.classList.toggle("drawer-open", open);
  $("#fmMenu", bizHost)?.setAttribute("aria-expanded", String(open));
  if (open && !wide()) $("#fmDrawer .fd-firm.on, #fmDrawer .fd-item.on", bizHost)?.focus({ preventScroll: true });
}

function wireShell(host) {
  $("#fmMenu", host).onclick = () => setDrawer(!drawer);
  $("#fmCur", host).onclick = () => { setDrawer(true); $("#fmDrawer", host).scrollTop = 0; };
  $("#fmScrim", host).onclick = () => setDrawer(false);
  $$("[data-sub]", host).forEach((x) => x.onclick = () => { sub = x.dataset.sub; editing = null; if (!wide()) drawer = false; re(); });
  $$("[data-firm]", host).forEach((x) => x.onclick = () => switchFirm(x.dataset.firm));
  $$("[data-quick]", host).forEach((x) => x.onclick = () => quick(x.dataset.quick));
  $("#bizAsk", host).onsubmit = (e) => { e.preventDefault(); const t = $("#bizAskIn", host).value.trim(); if (t) askChat(t); };
  // Stryg fra venstre kant for at åbne, stryg mod venstre for at lukke
  swipeOff?.();
  let st = null;
  const down = (e) => { if (!host.isConnected || !host.querySelector(".firm") || wide() || document.body.classList.contains("studio-open")) return; const open = host.querySelector(".firm.drawer-open"); if (e.clientX < 26 || (open && e.target.closest(".firm-drawer"))) st = { x: e.clientX, y: e.clientY, open: !!open }; };
  const up = (e) => { if (!st) return; const dx = e.clientX - st.x, dy = Math.abs(e.clientY - st.y); if (dy < 60) { if (!st.open && dx > 50) setDrawer(true); if (st.open && dx < -60) setDrawer(false); } st = null; };
  const key = (e) => { if (e.key === "Escape" && drawer && !wide()) setDrawer(false); };
  window.addEventListener("pointerdown", down); window.addEventListener("pointerup", up); window.addEventListener("keydown", key);
  swipeOff = () => { window.removeEventListener("pointerdown", down); window.removeEventListener("pointerup", up); window.removeEventListener("keydown", key); };
}

function switchFirm(id) {
  const f = (biz().companies || []).find((c) => c.id === id); if (!f) return;
  state.settings.activeFirm = id; save("settings");
  draft = { kunde: "", linjer: [{ tekst: "", antal: 1, pris: 0 }] }; qdraft = { kunde: "", titel: "", linjer: [{ tekst: "", antal: 1, pris: 0 }] };
  if (sub === "all" || sub === "new") sub = "dash";
  if (!wide()) drawer = false;
  re(); toast(`Skiftet til ${f.navn}`);
}

function quick(kind) {
  if (!wide()) drawer = false;
  if (kind === "page") {
    const f = firm();
    return import("./studio.js").then((S) => S.createFirmPage(f));
  }
  sub = { invoice: "invoices", quote: "quotes", customer: "customers", expense: "expenses" }[kind] || "dash";
  re();
  setTimeout(() => $("#bizbody [data-first]", bizHost)?.focus(), 60);
}

async function askChat(text) {
  const { go } = await import("./app.js");
  state.settings.agent = "business"; save("settings");
  go("chat");
  setTimeout(() => { const i = $("#input"), f = $("#composer"); if (i && f) { i.value = text; f.requestSubmit(); } }, 60);
}

// ---------------- Overblik ----------------
function dash(body) {
  const f = firm(), s = F.firmStats(cur, new Date(), f.frist || 8);
  const sigs = localSignals({ business: cur, tasks: [], bills: [] }, new Date(), f.frist || 8);
  const kpi = (l, v, cls = "", go = "") => `<button class="fk ${cls}" type="button" ${go ? `data-sub="${go}"` : "disabled"}><span>${esc(l)}</span><b class="sv" data-count="${esc(v)}">${esc(v)}</b></button>`;
  const chart = normalizeBlock({ type: "chart", kind: "bar", title: "Omsætning", unit: "kr", items: s.revenue });
  const hasCost = s.costs.some(Boolean);
  const res = normalizeBlock({ type: "chart", kind: "line", title: "Resultat", unit: "kr", items: s.revenue.map((r, i) => ({ label: r.label, value: r.value - s.costs[i] })) });
  body.innerHTML = `<div class="firm-kpis">
      ${kpi("Omsætning i måneden", money(s.maanedOmsaetning), "", "invoices")}
      ${kpi("Udestående", money(s.udestaaende), s.udestaaende ? "acc" : "", "invoices")}
      ${kpi("Over forfald", s.overForfald ? `${s.overForfald} · ${money(s.overForfaldBeloeb)}` : "0", s.overForfald ? "bad" : "", "invoices")}
      ${(f.moduler || []).includes("expenses") ? kpi("Resultat i måneden", money(s.maanedResultat), s.maanedResultat < 0 ? "bad" : "ok", "expenses") : kpi("Betalt i alt", money(s.betalt), "ok", "invoices")}
      ${kpi("Åbne opgaver", s.aabneOpgaver, "", "jobs")}
      ${(f.moduler || []).includes("quotes") ? kpi("Tilbud ude", s.aabneTilbud ? `${s.aabneTilbud} · ${money(s.tilbudVaerdi)}` : "0", "", "quotes") : kpi("Kunder", s.kunder, "", "customers")}
    </div>
    <div class="firm-cols">
      <div class="card"><h3 style="margin-top:0">Omsætning – seneste 6 måneder</h3>${s.revenue.some((r) => r.value) ? (chart ? blockBody(chart) : "") : `<div class="firm-start"><p class="muted" style="margin:0 0 10px">Grafen fyldes ud, når du laver fakturaer. Kom i gang:</p>
          <button class="btn sub sm" type="button" data-sub="customers">＋ Tilføj første kunde</button> <button class="btn sub sm" type="button" data-sub="invoices">＋ Lav en faktura</button>${(f.moduler || []).includes("quotes") ? ` <button class="btn sub sm" type="button" data-sub="quotes">＋ Giv et tilbud</button>` : ""}</div>`}
        ${hasCost && res ? `<h3>Resultat</h3>${blockBody(res)}` : ""}</div>
      <div class="card"><h3 style="margin-top:0">Kræver handling</h3>
        ${sigs.length ? `<ul class="firm-todo">${sigs.slice(0, 6).map((x, i) => `<li class="sev-${x.severity}"><div><b>${esc(x.title)}</b>${x.detail ? `<small>${esc(x.detail)}</small>` : ""}</div><button class="btn ghost sm" data-fix="${i}" type="button">Klar det</button></li>`).join("")}</ul>` : `<p class="muted">Alt er på plads. 👌</p>`}
        <h3>Største kunder</h3>
        ${s.top.length ? `<ol class="firm-top">${s.top.map((t) => `<li><span>${esc(t.navn)}</span><b>${money(t.beloeb)}</b></li>`).join("")}</ol>` : `<p class="muted">Ingen fakturaer endnu.</p>`}</div>
    </div>
    ${!cur.customers.length ? `<div class="card firm-start"><b>Kom i gang med ${esc(f.navn)}</b><p class="muted">Opret kunder og medarbejdere, planlæg opgaver, send tilbud, og lav fakturaer ud fra det udførte arbejde. Eller skriv det hele til Jarvis i feltet øverst.</p>
      <div class="row" style="gap:6px;flex-wrap:wrap"><button class="btn sm" data-sub="customers" type="button">＋ Første kunde</button><button class="btn ghost sm" data-sub="settings" type="button">Firmaoplysninger</button></div></div>` : ""}`;
  $$("[data-sub]", body).forEach((x) => x.onclick = () => { sub = x.dataset.sub; re(); });
  $$("[data-fix]", body).forEach((x) => x.onclick = () => { const g = sigs[+x.dataset.fix]; if (g) askChat(`${f.navn}: ${g.title}${g.detail ? ` (${g.detail})` : ""}. Hvad gør vi? Klar det, du kan.`); });
}

// ---------------- Kunder og medarbejdere ----------------
const ENT = {
  customers: { title: "Kunder", one: "kunde", fields: [["navn", "Navn"], ["kontakt", "Kontaktperson"], ["tlf", "Telefon"], ["email", "E-mail"], ["adresse", "Adresse"], ["cvr", "CVR (valgfri)"], ["noter", "Noter"]] },
  employees: { title: "Medarbejdere", one: "medarbejder", fields: [["navn", "Navn"], ["rolle", "Rolle"], ["tlf", "Telefon"], ["email", "E-mail"], ["timeloen", "Timeløn (kr)", "number"]] },
};
function entity(body, key) {
  const cfg = ENT[key], list = cur[key];
  const hits = q ? list.filter((x) => Object.values(x).join(" ").toLowerCase().includes(q.toLowerCase())) : list;
  const custInfo = (c) => { const inv = cur.invoices.filter((i) => i.kunde === c.id); const tot = inv.filter((i) => i.status !== "kladde").reduce((s, i) => s + F.totals(i).ex, 0);
    const open = inv.filter((i) => i.status === "sendt").length; return inv.length ? `${inv.length} fakturaer · ${money(tot)}${open ? ` · ${open} ubetalt` : ""}` : ""; };
  const form = (x = {}) => `<div class="bizform">${cfg.fields.map(([k, l, t], i) => `<input data-f="${k}" placeholder="${l}" aria-label="${l}" ${t === "number" ? 'type="number"' : ""}${k === "email" ? ` type="email" data-ek="contact" data-self="${esc(x.email || "")}" autocomplete="off"` : ""} value="${esc(x[k] ?? "")}" ${i === 0 && !x.id ? "data-first" : ""}/>`).join("")}</div>`;
  body.innerHTML = `<div class="card"><h3 style="margin-top:0">Ny ${cfg.one}</h3>${form()}
    <button class="btn" id="bizAdd" style="margin-top:8px" type="button">Tilføj</button></div>
    <div class="card"><div class="row" style="justify-content:space-between;align-items:center;gap:8px"><h3 style="margin:0">${cfg.title} (${list.length})</h3>
      ${list.length > 5 ? `<input id="entQ" class="firm-search" placeholder="Søg…" value="${esc(q)}" aria-label="Søg"/>` : ""}</div>
    ${hits.length ? hits.map((x) => editing === x.id ? `<div class="item editing" data-row="${x.id}">${form(x)}<div class="row" style="gap:6px;margin-top:6px"><button class="btn sm" data-save="${x.id}" type="button">Gem</button><button class="btn ghost sm" data-cancel type="button">Annullér</button></div></div>`
      : `<div class="item linkrow"><button class="ent-open" data-edit="${x.id}" type="button"><div class="body"><b>${esc(x.navn || "(uden navn)")}</b><div class="sub">${cfg.fields.slice(1).map(([k]) => esc(x[k] || "")).filter(Boolean).join(" · ")}</div>
        ${key === "customers" && custInfo(x) ? `<div class="sub acc">${esc(custInfo(x))}</div>` : ""}</div></button>
        ${isValidEmail(x.email) ? `<button class="x" data-mail-to="${esc(x.email)}" data-mail-name="${esc(x.kontakt || x.navn || "")}" title="Skriv mail til ${esc(x.email)}" aria-label="Skriv mail til ${esc(x.navn || x.email)}">${ic("mail", 16)}</button>` : ""}
        ${key === "customers" && isValidEmail(x.email) ? `<button class="x" data-mail-hist="${esc(x.email)}" title="Mails med ${esc(x.navn || x.email)}" aria-label="Se mails med ${esc(x.navn || x.email)}">${ic("search", 16)}</button>` : ""}
        ${key === "customers" ? `<button class="x" data-inv-for="${x.id}" title="Ny faktura til kunden" aria-label="Ny faktura">＋</button>` : ""}<button class="x" data-del="${x.id}" aria-label="Slet">✕</button></div>`).join("") : `<div class="empty">${q ? "Ingen match." : "Ingen endnu."}</div>`}</div>`;
  const read = (scopeEl) => { const o = {}; cfg.fields.forEach(([k, , t]) => { const v = scopeEl.querySelector(`[data-f="${k}"]`).value.trim(); o[k] = t === "number" ? (+v || 0) : v; }); return o; };
  $("#bizAdd").onclick = () => { const o = { id: uid(), ...read(body.querySelector(".card")) }; if (!o.navn) return toast("Udfyld navn");
    if (o.email && !emailFieldsOk(body.querySelector(".card"))) return; list.unshift(o); persist(); re(); toast(`${o.navn} er tilføjet`); };
  $("#entQ")?.addEventListener("input", (e) => { q = e.target.value; const pos = e.target.selectionStart; entity(body, key); const i = $("#entQ"); i?.focus(); i?.setSelectionRange(pos, pos); });
  $$("[data-edit]", body).forEach((b) => b.onclick = () => { editing = b.dataset.edit; entity(body, key); body.querySelector(".item.editing input")?.focus(); });
  $$("[data-cancel]", body).forEach((b) => b.onclick = () => { editing = null; entity(body, key); });
  $$("[data-save]", body).forEach((b) => b.onclick = () => { const x = list.find((y) => y.id === b.dataset.save); const o = read(b.closest(".item")); if (!o.navn) return toast("Udfyld navn");
    if (o.email && !emailFieldsOk(b.closest(".item"))) return; Object.assign(x, o, { updatedAt: Date.now() }); editing = null; persist(); re(); toast("Gemt"); });
  $$("[data-inv-for]", body).forEach((b) => b.onclick = () => { draft.kunde = b.dataset.invFor; sub = "invoices"; re(); });
  // Fælles mail: skriv til kontakten, eller se mailene med kunden i den samlede indbakke
  $$("[data-mail-to]", body).forEach((b) => b.onclick = () => openComposer({ to: [b.dataset.mailName ? `${b.dataset.mailName} <${b.dataset.mailTo}>` : b.dataset.mailTo] }));
  $$("[data-mail-hist]", body).forEach((b) => b.onclick = () => { dispatchEvent(new CustomEvent("jarvis:ask", { detail: `Find mine mails med ${b.dataset.mailHist} i alle mailkonti og giv mig et kort overblik over samtalen: hvad er aftalt, og hvad mangler svar?` })); });
  $$("[data-del]", body).forEach((b) => b.onclick = () => { const i = list.findIndex((x) => x.id === b.dataset.del); if (i < 0 || !confirm(`Slet ${list[i].navn || cfg.one}?`)) return; list.splice(i, 1); persist(); re(); });
}

// ---------------- Opgaver ----------------
function jobsView(body) {
  const b = cur;
  const STAT = ["alle", "planlagt", "udført", "faktureret"];
  const jobs = b.jobs.filter((j) => jobFilter === "alle" || (j.status || "planlagt") === jobFilter);
  body.innerHTML = `<div class="card"><h3 style="margin-top:0">Ny opgave / vagt</h3>
    <div class="bizform">
      <input data-f="dato" type="date" aria-label="Dato" value="${new Date().toISOString().slice(0, 10)}"/>
      <select data-f="kunde" aria-label="Kunde" data-first><option value="">Vælg kunde…</option>${b.customers.map((c) => `<option value="${c.id}">${esc(c.navn)}</option>`).join("")}</select>
      <select data-f="medarbejder" aria-label="Medarbejder"><option value="">Medarbejder…</option>${b.employees.map((e) => `<option value="${e.id}">${esc(e.navn)}</option>`).join("")}</select>
      <input data-f="timer" type="number" step="0.25" placeholder="Timer" aria-label="Timer"/>
      <input data-f="beskrivelse" placeholder="Beskrivelse" class="bizwide" aria-label="Beskrivelse"/>
    </div><button class="btn" id="bizAdd" style="margin-top:8px" type="button">Tilføj opgave</button></div>
    <div class="card"><div class="row" style="justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap"><h3 style="margin:0">Opgaver (${b.jobs.length})</h3>
      <div class="segment sm">${STAT.map((x) => `<button type="button" data-jf="${x}" class="${jobFilter === x ? "on" : ""}">${x[0].toUpperCase() + x.slice(1)}</button>`).join("")}</div></div>
    ${jobs.length ? jobs.slice(0, 200).map((j) => { const c = b.customers.find((x) => x.id === j.kunde), e = b.employees.find((x) => x.id === j.medarbejder); return `<div class="item"><div class="body"><b>${esc(j.beskrivelse || "Opgave")}</b><div class="sub">${esc(j.dato || "")} · ${esc(c?.navn || "—")} · ${esc(e?.navn || "—")} · ${j.timer || 0} t · <span class="badge ${j.status === "faktureret" ? "ok" : j.status === "udført" ? "warn" : ""}">${esc(j.status || "planlagt")}</span></div></div><button class="x" data-cyc="${j.id}" title="Skift status" aria-label="Skift status">↻</button><button class="x" data-del="${j.id}" aria-label="Slet">✕</button></div>`; }).join("") : `<div class="empty">Ingen opgaver her.</div>`}
    ${b.jobs.some((j) => j.status === "udført") ? `<button class="btn sub sm" id="jobInv" type="button" style="margin-top:8px">Lav fakturaer for udførte opgaver</button>` : ""}</div>`;
  $("#bizAdd").onclick = () => { const g = (k) => body.querySelector(`[data-f="${k}"]`).value; const o = { id: uid(), dato: g("dato"), kunde: g("kunde"), medarbejder: g("medarbejder"), timer: +g("timer") || 0, beskrivelse: g("beskrivelse").trim(), status: "planlagt" }; if (!o.kunde && !o.beskrivelse) return toast("Vælg kunde eller skriv en beskrivelse"); b.jobs.unshift(o); persist(); re(); };
  $$("[data-jf]", body).forEach((x) => x.onclick = () => { jobFilter = x.dataset.jf; jobsView(body); });
  $$("[data-cyc]", body).forEach((x) => x.onclick = () => { const j = b.jobs.find((j) => j.id === x.dataset.cyc); const order = ["planlagt", "udført", "faktureret"]; j.status = order[(order.indexOf(j.status || "planlagt") + 1) % 3]; persist(); jobsView(body); });
  $$("[data-del]", body).forEach((x) => x.onclick = () => { b.jobs = b.jobs.filter((j) => j.id !== x.dataset.del); persist(); jobsView(body); });
  $("#jobInv")?.addEventListener("click", () => askChat(`Lav fakturakladder for de udførte opgaver i ${firm().navn} (én pr. kunde).`));
}

// ---------------- Fakturaer og tilbud ----------------
function linesEditor(d, prefix) {
  return `<div id="${prefix}Lines">${d.linjer.map((l, i) => `<div class="bizline"><input data-l="${i}" data-k="tekst" placeholder="Ydelse" value="${esc(l.tekst)}" class="bizwide" aria-label="Ydelse"/><input data-l="${i}" data-k="antal" type="number" step="0.25" value="${l.antal}" style="width:70px" aria-label="Antal"/><input data-l="${i}" data-k="pris" type="number" value="${l.pris}" placeholder="pris" style="width:96px" aria-label="Pris ekskl. moms"/><button class="x" data-rml="${i}" type="button" aria-label="Fjern linje">✕</button></div>`).join("")}</div>
    <button class="btn sub sm" id="${prefix}AddLine" style="margin-top:4px" type="button">＋ Linje</button>
    <div style="margin-top:8px;text-align:right" id="${prefix}Tot"></div>`;
}
function wireLines(body, d, prefix, rerender) {
  const recalc = () => { const t = F.totals(d); const el = $(`#${prefix}Tot`); if (el) el.innerHTML = `Netto ${money(t.ex)} · moms ${money(t.moms)} · <b>Total ${money(t.total)}</b>`; };
  recalc();
  $$(`#${prefix}Lines [data-l]`, body).forEach((inp) => inp.oninput = () => { d.linjer[+inp.dataset.l][inp.dataset.k] = inp.dataset.k === "tekst" ? inp.value : (+inp.value || 0); recalc(); });
  $(`#${prefix}AddLine`).onclick = () => { d.linjer.push({ tekst: "", antal: 1, pris: 0 }); rerender(); };
  $$(`#${prefix}Lines [data-rml]`, body).forEach((x) => x.onclick = () => { d.linjer.splice(+x.dataset.rml, 1); if (!d.linjer.length) d.linjer = [{ tekst: "", antal: 1, pris: 0 }]; rerender(); });
}
function downloadPdf(doc, kind) {
  const c = cur.customers.find((k) => k.id === doc.kunde) || {};
  const info = F.firmInfo(biz(), cur.firmId, state.settings);
  const blob = new Blob([invoicePdf(doc, c, info, { kind })], { type: "application/pdf" });
  const url = URL.createObjectURL(blob), link = document.createElement("a");
  link.href = url; link.download = `${kind}-${doc.nr}.pdf`; document.body.appendChild(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
const custOpts = (sel) => cur.customers.map((c) => `<option value="${esc(c.id)}" ${sel === c.id ? "selected" : ""}>${esc(c.navn)}</option>`).join("");

function invoicesView(body) {
  const b = cur, f = firm(), frist = f.frist || 8, today = new Date().toISOString().slice(0, 10);
  const late = (inv) => inv.status === "sendt" && new Date(Date.parse(inv.dato + "T12:00:00Z") + frist * 864e5).toISOString().slice(0, 10) < today;
  body.innerHTML = `<div class="card"><h3 style="margin-top:0">Ny faktura</h3>
    <select id="invKunde" style="margin-bottom:8px" aria-label="Kunde" data-first><option value="">Vælg kunde…</option>${custOpts(draft.kunde)}</select>
    ${linesEditor(draft, "inv")}
    <button class="btn" id="invSave" style="margin-top:8px" type="button">Gem faktura</button></div>
    <div class="card"><h3 style="margin-top:0">Fakturaer (${b.invoices.length})</h3>
    ${b.invoices.length ? b.invoices.map((inv) => { const c = b.customers.find((x) => x.id === inv.kunde), t = F.totals(inv); return `<div class="item"><div class="body"><b>Faktura ${esc(String(inv.nr))}</b> – ${esc(c?.navn || "—")}<div class="sub">${esc(inv.dato)} · ${money(t.total)} inkl. moms · <span class="badge ${inv.status === "betalt" ? "ok" : late(inv) ? "bad" : inv.status === "sendt" ? "warn" : ""}">${late(inv) ? "over forfald" : esc(inv.status)}</span>${inv.tilbud ? ` · fra tilbud #${esc(String(inv.tilbud))}` : ""}</div></div><button class="x" data-inv="${inv.id}" title="Skift status" aria-label="Skift status">↻</button><button class="x" data-dl="${inv.id}" title="Hent som PDF" aria-label="Hent som PDF">⬇</button><button class="x" data-send="${inv.nr}" title="Send til kunden" aria-label="Send til kunden">✉</button><button class="x" data-del="${inv.id}" aria-label="Slet">✕</button></div>`; }).join("") : `<div class="empty">Ingen fakturaer endnu.</div>`}</div>`;
  wireLines(body, draft, "inv", () => invoicesView(body));
  $("#invKunde").onchange = (e) => draft.kunde = e.target.value;
  $("#invSave").onclick = () => { if (!draft.kunde) return toast("Vælg kunde"); const lines = draft.linjer.filter((l) => l.tekst.trim()); if (!lines.length) return toast("Tilføj mindst én linje");
    const nr = Math.max(1000, ...b.invoices.map((i) => +i.nr || 0)) + 1;
    b.invoices.unshift({ id: uid(), nr, kunde: draft.kunde, dato: today, linjer: lines, status: "kladde" }); persist(); draft = { kunde: "", linjer: [{ tekst: "", antal: 1, pris: 0 }] }; re(); toast(`Faktura ${nr} gemt`); };
  $$("[data-inv]", body).forEach((x) => x.onclick = () => { const inv = b.invoices.find((i) => i.id === x.dataset.inv); const order = ["kladde", "sendt", "betalt"]; inv.status = order[(order.indexOf(inv.status) + 1) % 3]; persist(); invoicesView(body); });
  $$("[data-send]", body).forEach((x) => x.onclick = () => askChat(`Send faktura ${x.dataset.send} fra ${f.navn} til kunden`));
  $$("[data-dl]", body).forEach((x) => x.onclick = () => downloadPdf(b.invoices.find((i) => i.id === x.dataset.dl), "faktura"));
  $$("[data-del]", body).forEach((x) => x.onclick = () => { if (!confirm("Slet fakturaen?")) return; b.invoices = b.invoices.filter((i) => i.id !== x.dataset.del); persist(); invoicesView(body); });
}

function quotesView(body) {
  const b = cur;
  const ST = { kladde: "", sendt: "warn", accepteret: "ok", afvist: "bad" };
  body.innerHTML = `<div class="card"><h3 style="margin-top:0">Nyt tilbud</h3>
    <div class="bizform"><select id="qKunde" aria-label="Kunde" data-first><option value="">Vælg kunde…</option>${custOpts(qdraft.kunde)}</select>
      <input id="qTitel" placeholder="Overskrift, fx “Hovedrengøring af kontor”" value="${esc(qdraft.titel)}" class="bizwide" aria-label="Overskrift"/></div>
    <div style="height:8px"></div>${linesEditor(qdraft, "q")}
    <button class="btn" id="qSave" style="margin-top:8px" type="button">Gem tilbud</button></div>
    ${(() => { const q = F.quoteStats(b); return q.i_alt ? `<div class="card" id="qStats"><h3 style="margin-top:0">Konvertering</h3>
      <div class="bl-kpis"><div><b>${q.konvertering == null ? "–" : q.konvertering + " %"}</b><small>Tilbud der blev til ordrer</small></div><div><b>${money(q.vundet_vaerdi)}</b><small>Vundet (${q.accepteret})</small></div><div><b>${q.ude}</b><small>Ude · ${money(q.ude_vaerdi)}</small></div><div><b>${q.afvist}</b><small>Afvist</small></div></div>
      ${q.foelg_op.length ? `<p class="muted" style="font-size:12.5px;margin:8px 0 0">Følg op: ${q.foelg_op.map((x) => `tilbud ${esc(String(x.nr))} (${x.dage} dage)`).join(", ")}</p>` : ""}</div>` : ""; })()}
    <div class="card"><h3 style="margin-top:0">Tilbud (${b.quotes.length})</h3>
    ${b.quotes.length ? b.quotes.map((x) => { const c = b.customers.find((k) => k.id === x.kunde), t = F.totals(x); return `<div class="item"><div class="body"><b>Tilbud ${esc(String(x.nr))}${x.titel ? ` · ${esc(x.titel)}` : ""}</b> – ${esc(c?.navn || "—")}<div class="sub">${esc(x.dato)} · gyldigt til ${esc(x.gyldig || "")} · ${money(t.ex)} ekskl. moms · <span class="badge ${ST[x.status]}">${esc(x.status)}</span>${x.skjulTal ? ` · <span class="badge">tal skjult</span>` : ""}${x.faktura ? ` · faktura #${esc(String(x.faktura))}` : ""}</div></div>
      <button class="x" data-qs="${x.id}" title="Skift status" aria-label="Skift status">↻</button><button class="x" data-qhide="${x.id}" title="${x.skjulTal ? "Tal er skjult for kunden – vis dem igen" : "Skjul antal og priser pr. linje i PDF'en"}" aria-label="Skjul tal for kunden" aria-pressed="${x.skjulTal ? "true" : "false"}">${x.skjulTal ? "🙈" : "👁"}</button><button class="x" data-qdl="${x.id}" title="Hent som PDF" aria-label="Hent som PDF">⬇</button>${x.faktura ? "" : `<button class="x" data-qinv="${x.id}" title="Lav faktura" aria-label="Lav faktura">→€</button>`}<button class="x" data-del="${x.id}" aria-label="Slet">✕</button></div>`; }).join("") : `<div class="empty">Ingen tilbud endnu.</div>`}</div>`;
  wireLines(body, qdraft, "q", () => quotesView(body));
  $("#qKunde").onchange = (e) => qdraft.kunde = e.target.value;
  $("#qTitel").oninput = (e) => qdraft.titel = e.target.value;
  $("#qSave").onclick = () => { try { const x = F.addQuote(b, qdraft); persist(); qdraft = { kunde: "", titel: "", linjer: [{ tekst: "", antal: 1, pris: 0 }] }; re(); toast(`Tilbud ${x.nr} gemt`); } catch (e) { toast(e.message); } };
  $$("[data-qs]", body).forEach((x) => x.onclick = () => { const t = b.quotes.find((y) => y.id === x.dataset.qs); t.status = F.QUOTE_STATUS[(F.QUOTE_STATUS.indexOf(t.status) + 1) % F.QUOTE_STATUS.length]; persist(); quotesView(body); });
  import("./widget-ui.js").then((W) => { const q = $("#qStats", body); if (q) W.liven(q); }).catch(() => {});   // tallene i konverteringskortet tæller op
  $$("[data-qhide]", body).forEach((x) => x.onclick = () => { const t = b.quotes.find((y) => y.id === x.dataset.qhide); t.skjulTal = !t.skjulTal; persist(); toast(t.skjulTal ? "Kunden ser kun linjerne og den samlede pris" : "Kunden ser antal og priser igen"); quotesView(body); });
  $$("[data-qdl]", body).forEach((x) => x.onclick = () => downloadPdf(b.quotes.find((y) => y.id === x.dataset.qdl), "tilbud"));
  $$("[data-qinv]", body).forEach((x) => x.onclick = () => { try { const inv = F.quoteToInvoice(b, x.dataset.qinv); persist(); toast(`Faktura ${inv.nr} er lavet som kladde`); quotesView(body); } catch (e) { toast(e.message); } });
  $$("[data-del]", body).forEach((x) => x.onclick = () => { if (!confirm("Slet tilbuddet?")) return; b.quotes = b.quotes.filter((y) => y.id !== x.dataset.del); persist(); quotesView(body); });
}

// ---------------- Udgifter ----------------
function expensesView(body) {
  const b = cur, month = new Date().toISOString().slice(0, 7);
  const byMonth = new Map();
  for (const e of b.expenses) { const m = String(e.dato || "").slice(0, 7) || "uden dato"; byMonth.set(m, [...(byMonth.get(m) || []), e]); }
  const sumEx = (xs) => xs.reduce((s, e) => s + F.expenseParts(e).ex, 0), sumMoms = (xs) => xs.reduce((s, e) => s + F.expenseParts(e).moms, 0);
  const thisM = byMonth.get(month) || [];
  body.innerHTML = `<div class="card"><h3 style="margin-top:0">Ny udgift</h3>
    <div class="bizform"><input data-f="tekst" placeholder="Hvad, fx “Rengøringsmidler”" class="bizwide" aria-label="Hvad" data-first/>
      <input data-f="beloeb" type="number" step="0.01" placeholder="Beløb inkl. moms" aria-label="Beløb"/>
      <input data-f="dato" type="date" value="${new Date().toISOString().slice(0, 10)}" aria-label="Dato"/>
      <select data-f="kategori" aria-label="Kategori">${F.EXPENSE_CATS.map((c) => `<option>${c}</option>`).join("")}</select>
      <label class="row" style="gap:6px;font-size:13px"><input data-f="moms" type="checkbox" checked style="width:auto"/> Med moms</label></div>
    <button class="btn" id="exAdd" style="margin-top:8px" type="button">Tilføj</button></div>
    <div class="card"><h3 style="margin-top:0">Denne måned: ${money(sumEx(thisM))} ekskl. moms <small class="muted">· købsmoms ${money(sumMoms(thisM))}</small></h3>
      ${[...byMonth].sort((a, c) => c[0].localeCompare(a[0])).slice(0, 12).map(([m, xs]) => `<div class="ex-month"><div class="ex-mh"><b>${esc(m)}</b><span>${money(sumEx(xs))} ekskl. moms</span></div>
        ${xs.map((e) => `<div class="item"><div class="body"><b>${esc(e.tekst)}</b><div class="sub">${esc(e.dato)} · ${esc(e.kategori)} · ${money(e.beloeb)}${e.moms ? " inkl. moms" : " (uden moms)"}</div></div><button class="x" data-del="${e.id}" aria-label="Slet">✕</button></div>`).join("")}</div>`).join("") || `<div class="empty">Ingen udgifter endnu.</div>`}
      <p class="muted" style="font-size:12px">Udgifterne trækkes fra omsætningen på Overblik, så du ser resultatet pr. måned. Det er et overblik – ikke et regnskab.</p></div>`;
  $("#exAdd").onclick = () => { const g = (k) => body.querySelector(`[data-f="${k}"]`); try { F.addExpense(b, { tekst: g("tekst").value, beloeb: g("beloeb").value, dato: g("dato").value, kategori: g("kategori").value, moms: g("moms").checked }); persist(); re(); toast("Udgiften er gemt"); } catch (e) { toast(e.message); } };
  $$("[data-del]", body).forEach((x) => x.onclick = () => { b.expenses = b.expenses.filter((e) => e.id !== x.dataset.del); persist(); expensesView(body); });
}

// ---------------- Firmaer ----------------
function firmForm(f = {}, isNew = false) {
  const mods = new Set(f.moduler || F.modulesFor(f.branche));
  return `<div class="bizform">
      <input data-f="navn" placeholder="Firmanavn" value="${esc(f.navn || "")}" aria-label="Firmanavn" data-first/>
      <input data-f="branche" placeholder="Branche, fx Rengøring, Tømrer, Web" value="${esc(f.branche || "")}" aria-label="Branche"/>
      <input data-f="cvr" placeholder="CVR" value="${esc(f.cvr || "")}" aria-label="CVR"/>
      <input data-f="adresse" placeholder="Adresse" value="${esc(f.adresse || "")}" aria-label="Adresse"/>
      <input data-f="tlf" placeholder="Telefon" value="${esc(f.tlf || "")}" aria-label="Telefon"/>
      <input data-f="email" type="email" data-ek="contact" data-self="${esc(f.email || "")}" autocomplete="off" placeholder="E-mail" value="${esc(f.email || "")}" aria-label="E-mail"/>
      <input data-f="bank" placeholder="Bank: reg. og konto" value="${esc(f.bank || "")}" aria-label="Bank"/>
      <input data-f="frist" type="number" min="1" max="90" placeholder="Betalingsfrist (dage)" value="${esc(String(f.frist || 8))}" aria-label="Betalingsfrist i dage"/>
    </div>
    <div class="firm-pick"><span class="muted">Farve</span>${F.COLORS.map((c) => `<button type="button" class="sw ${f.farve === c ? "on" : ""}" data-color="${c}" style="--c:${c}" aria-label="Farve ${c}"></button>`).join("")}</div>
    <div class="firm-pick"><span class="muted">Ikon</span>${F.ICONS.map((i) => `<button type="button" class="ico ${f.ikon === i ? "on" : ""}" data-icon="${i}">${i}</button>`).join("")}</div>
    <div class="firm-mods"><span class="muted">Funktioner i menuen</span>${Object.entries(F.MODULES).map(([k, [n, d]]) => `<label class="firm-mod"><input type="checkbox" data-mod="${k}" ${mods.has(k) ? "checked" : ""} style="width:auto"/><span><b>${esc(n)}</b><small>${esc(d)}</small></span></label>`).join("")}</div>
    ${isNew ? "" : ""}`;
}
function readFirmForm(body, f) {
  const o = {}; ["navn", "branche", "cvr", "adresse", "tlf", "email", "bank", "frist"].forEach((k) => o[k] = body.querySelector(`[data-f="${k}"]`).value.trim());
  o.farve = body.querySelector("[data-color].on")?.dataset.color || f.farve; o.ikon = body.querySelector("[data-icon].on")?.dataset.icon || f.ikon;
  o.moduler = $$("[data-mod]", body).filter((x) => x.checked).map((x) => x.dataset.mod);
  return o;
}
function wirePickers(body) {
  $$("[data-color]", body).forEach((x) => x.onclick = () => { $$("[data-color]", body).forEach((y) => y.classList.toggle("on", y === x)); body.closest(".firm")?.style.setProperty("--firm", x.dataset.color); });
  $$("[data-icon]", body).forEach((x) => x.onclick = () => $$("[data-icon]", body).forEach((y) => y.classList.toggle("on", y === x)));
}

function settingsView(body) {
  const f = firm();
  body.innerHTML = `<div class="card"><h3 style="margin-top:0">Firmaoplysninger</h3><p class="muted" style="font-size:12.5px">Bruges på fakturaer og tilbud for ${esc(f.navn)}.</p>
    ${firmForm(f)}<div class="row" style="gap:8px;margin-top:10px"><button class="btn" id="fsSave" type="button">Gem</button></div></div>
    ${f.id !== F.MAIN ? `<div class="card"><h3 style="margin-top:0">Slet firma</h3><p class="muted" style="font-size:12.5px">Sletter firmaet og alle dets kunder, opgaver, tilbud, fakturaer og udgifter. Kan ikke fortrydes.</p><button class="btn ghost" id="fsDel" type="button">Slet ${esc(f.navn)}</button></div>` : ""}`;
  wirePickers(body);
  $("#fsSave").onclick = () => {
    if (!emailFieldsOk(body)) return;
    try {
      const o = readFirmForm(body, f); F.updateFirm(biz(), f.id, o);
      if (f.id === F.MAIN) { state.settings.company = { ...(state.settings.company || {}), navn: o.navn, adresse: o.adresse, cvr: o.cvr, tlf: o.tlf, email: o.email, bank: o.bank, frist: +o.frist || 8 }; save("settings"); }
      save("business"); re(); toast("Firmaoplysningerne er gemt");
    } catch (e) { toast(e.message); }
  };
  $("#fsDel")?.addEventListener("click", () => {
    if (prompt(`Skriv firmanavnet for at slette ${f.navn} og alle dets data`) !== f.navn) return toast("Ikke slettet");
    const n = F.removeFirm(biz(), f.id); state.settings.activeFirm = F.MAIN; save("settings"); save("business"); sub = "dash"; re(); toast(`${f.navn} er slettet (${n} poster)`);
  });
}

function newFirmView(body) {
  body.innerHTML = `<div class="card"><h3 style="margin-top:0">Nyt firma</h3><p class="muted" style="font-size:12.5px">Hvert firma har sine egne kunder, medarbejdere, opgaver, tilbud, fakturaer og udgifter. Du skifter mellem dem i menuen til venstre.</p>
    ${firmForm({ farve: F.COLORS[biz().companies.length % F.COLORS.length], ikon: F.ICONS[0] }, true)}
    <div class="row" style="gap:8px;margin-top:10px"><button class="btn" id="nfSave" type="button">Opret firma</button><button class="btn ghost" id="nfCancel" type="button">Annullér</button></div></div>`;
  wirePickers(body);
  // branche styrer standardfunktionerne
  body.querySelector('[data-f="branche"]').addEventListener("change", (e) => { const m = new Set(F.modulesFor(e.target.value)); $$("[data-mod]", body).forEach((x) => x.checked = m.has(x.dataset.mod));
    const ico = F.iconFor(e.target.value); $$("[data-icon]", body).forEach((y) => y.classList.toggle("on", y.dataset.icon === ico)); });
  $("#nfCancel").onclick = () => { sub = "dash"; re(); };
  $("#nfSave").onclick = () => {
    if (!emailFieldsOk(body)) return;
    try { const c = F.addFirm(biz(), readFirmForm(body, {})); save("business"); state.settings.activeFirm = c.id; save("settings"); sub = "dash"; re(); toast(`${c.navn} er oprettet`); }
    catch (e) { toast(e.message); }
  };
  body.querySelector("[data-first]")?.focus();
}

function allView(body) {
  const sum = F.allFirmsSummary(biz());
  const tot = (k) => sum.reduce((s, x) => s + (x[k] || 0), 0);
  body.innerHTML = `<div class="firm-kpis">
      <div class="fk"><span>Firmaer</span><b>${sum.length}</b></div><div class="fk"><span>Omsætning i måneden</span><b>${money(tot("maanedOmsaetning"))}</b></div>
      <div class="fk acc"><span>Udestående</span><b>${money(tot("udestaaende"))}</b></div><div class="fk ${tot("overForfald") ? "bad" : ""}"><span>Over forfald</span><b>${tot("overForfald")}</b></div></div>
    <div class="firm-cards">${sum.map((s) => `<button class="card firm-card" data-firm="${esc(s.id)}" type="button" style="--c:${esc(s.farve || "#D4AF37")}">
      <div class="row" style="gap:10px;align-items:center"><span class="firm-ic">${esc(s.ikon || "🏢")}</span><b>${esc(s.navn)}</b></div>
      <dl><dt>Måned</dt><dd>${money(s.maanedOmsaetning)}</dd><dt>Udestående</dt><dd>${money(s.udestaaende)}</dd><dt>Kunder</dt><dd>${s.kunder}</dd><dt>Åbne opgaver</dt><dd>${s.aabneOpgaver}</dd></dl>
      ${s.overForfald ? `<span class="badge bad">${s.overForfald} over forfald</span>` : ""}</button>`).join("")}</div>`;
  $$("[data-firm]", body).forEach((x) => x.onclick = () => switchFirm(x.dataset.firm));
}
