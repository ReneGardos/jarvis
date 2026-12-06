// Firma-siden: faste aftaler, ugeplan/rute/tidsregistrering og løn & dækningsbidrag (bygger på clean-ops.js).
import { $, esc, save, state, toast } from "./core.js";
import * as C from "./clean-ops.js";

// Firma-siden kan give et udsnit af det aktive firma (flere firmaer); ellers bruges hele state.business.
let src = null, store = null;
export function useBiz(get, persist) { src = get; store = persist; }
const B = () => C.ensure(src ? src() : (state.business ||= { customers: [], employees: [], jobs: [], invoices: [] }));
const persist = () => (store ? store() : save("business"));
const money = (n) => Math.round(+n || 0).toLocaleString("da-DK") + " kr";
const today = () => C.iso(new Date());
let week = null;

export function agreementsView(body, rerender) {
  const b = B();
  const name = (list, id) => list.find((x) => x.id === id)?.navn || "—";
  body.innerHTML = `<div class="card"><h3 style="margin-top:0">Ny fast aftale</h3>
    <div class="bizform">
      <input data-f="kunde" list="agKunder" placeholder="Kunde"/><datalist id="agKunder">${b.customers.map((c) => `<option value="${esc(c.navn)}">`).join("")}</datalist>
      <select data-f="frekvens">${Object.entries(C.FREKVENS).map(([k, v]) => `<option value="${k}">${v.navn}</option>`).join("")}</select>
      <select data-f="ugedag">${C.DAGE.slice(1).map((d, i) => `<option value="${i + 1}">${d}</option>`).join("")}</select>
      <input data-f="tid" type="time" value="08:00" aria-label="Starttid"/>
      <input data-f="timer" type="number" step="0.25" placeholder="Timer pr. besøg"/>
      <select data-f="medarbejder"><option value="">Medarbejder (valgfri)</option>${b.employees.map((e) => `<option value="${esc(e.navn)}">${esc(e.navn)}</option>`).join("")}</select>
      <select data-f="pris_type"><option value="time">Pris pr. time</option><option value="fast">Fast pris pr. måned</option></select>
      <input data-f="pris" type="number" placeholder="Pris ekskl. moms"/>
      <input data-f="start" type="date" value="${today()}" aria-label="Start"/>
      <input data-f="noter" placeholder="Adgang, nøgle, alarmkode-sted …" class="bizwide"/>
    </div><button class="btn" id="agAdd" style="margin-top:8px">Opret aftale</button></div>
    <div class="card"><h3 style="margin-top:0">Faste aftaler (${b.agreements.length})</h3>
    ${b.agreements.length ? b.agreements.map((a) => `<div class="item"><div class="body"><b>${esc(name(b.customers, a.kunde))}</b>
        <div class="sub">${C.FREKVENS[a.frekvens].navn} · ${C.DAGE[a.ugedag]} kl. ${esc(a.tid)} · ${a.timer} t · ${a.pris_type === "fast" ? `${money(a.pris)}/md` : `${money(a.pris)}/t`} · ${esc(name(b.employees, a.medarbejder))}${a.noter ? ` · ${esc(a.noter)}` : ""}</div></div>
        <button class="btn ghost sm" data-pause="${a.id}">${a.aktiv ? "Pause" : "Genoptag"}</button><button class="btn ghost sm" data-del="${a.id}" aria-label="Slet aftale">✕</button></div>`).join("")
      : `<p class="muted">Ingen aftaler endnu. En fast aftale laver automatisk besøgene i ugeplanen.</p>`}
    <button class="btn sub sm" id="agGen" style="margin-top:8px">Læg besøg ind for de næste 4 uger</button></div>`;
  $("#agAdd").onclick = () => {
    const f = {}; body.querySelectorAll("[data-f]").forEach((el) => f[el.dataset.f] = el.value.trim());
    try { C.addAgreement(b, f); C.generateJobs(b, today(), C.addDays(today(), 27)); persist(); toast("Aftalen er oprettet, og besøgene er lagt ind"); rerender(); } catch (e) { toast(e.message); }
  };
  $("#agGen").onclick = () => { const n = C.generateJobs(b, today(), C.addDays(today(), 27)); persist(); toast(n ? `${n} besøg lagt ind` : "Alle besøg ligger der allerede"); };
  body.querySelectorAll("[data-pause]").forEach((x) => x.onclick = () => { const a = b.agreements.find((y) => y.id === x.dataset.pause); a.aktiv = !a.aktiv; persist(); rerender(); });
  body.querySelectorAll("[data-del]").forEach((x) => x.onclick = () => { if (!confirm("Slet aftalen? Besøg der allerede er lagt ind, bliver liggende.")) return; b.agreements = b.agreements.filter((y) => y.id !== x.dataset.del); persist(); rerender(); });
}

export function weekView(body, rerender) {
  const b = B();
  week ||= C.monday(today());
  C.generateJobs(b, week, C.addDays(week, 6));
  const p = C.weekPlan(b, week);
  const cname = (id) => b.customers.find((x) => x.id === id)?.navn || "—";
  const chip = (j) => `<div class="wk-job ${j.status.replace(" ", "-")}" data-job="${j.id}"><b>${esc(j.tid || "")}</b> ${esc(cname(j.kunde))}<small>${j.faktisk_timer ?? j.timer} t${j.status !== "planlagt" ? " · " + esc(j.status) : ""}</small></div>`;
  const isToday = (d) => d === today();
  body.innerHTML = `<div class="card"><div class="row" style="gap:6px;flex-wrap:wrap;align-items:center">
      <button class="btn ghost sm" id="wkPrev" aria-label="Forrige uge">‹</button><b class="grow">Uge fra ${esc(p.start)} · ${p.timer_i_alt} timer</b>
      <button class="btn ghost sm" id="wkNext" aria-label="Næste uge">›</button><button class="btn sub sm" id="wkAuto">Fordel automatisk</button></div>
    ${p.advarsler.length ? `<div class="wk-warn">${p.advarsler.map((w) => `<div>⚠ ${esc(w)}</div>`).join("")}</div>` : `<p class="muted" style="font-size:12.5px">Ingen konflikter i ugen.</p>`}
    <div class="wk-grid" style="--cols:${p.days.length}">
      <div class="wk-h"></div>${p.days.map((d, i) => `<div class="wk-h ${isToday(d) ? "today" : ""}">${C.DAGE[i + 1].slice(0, 3)} ${d.slice(8)}/${d.slice(5, 7)}<button class="linkbtn" data-route="${d}">Rute</button></div>`).join("")}
      ${p.people.map((pp) => `<div class="wk-name">${esc(pp.navn)}<small>${pp.uge} t</small></div>${pp.perDag.map((l, i) => `<div class="wk-cell ${pp.timer[i] > 8 ? "over" : ""}">${l.map(chip).join("")}</div>`).join("")}`).join("")}
      ${p.uden.length ? `<div class="wk-name">Ikke fordelt</div>${p.days.map((d) => `<div class="wk-cell">${p.uden.filter((j) => j.dato === d).map(chip).join("")}</div>`).join("")}` : ""}
    </div></div><div id="wkDetail"></div>`;
  $("#wkPrev").onclick = () => { week = C.addDays(week, -7); rerender(); };
  $("#wkNext").onclick = () => { week = C.addDays(week, 7); rerender(); };
  $("#wkAuto").onclick = () => { try { const n = C.autoAssign(b, week); persist(); toast(n ? `${n} besøg fordelt` : "Intet at fordele"); rerender(); } catch (e) { toast(e.message); } };
  body.querySelectorAll("[data-route]").forEach((x) => x.onclick = () => showRoute(x.dataset.route));
  body.querySelectorAll("[data-job]").forEach((x) => x.onclick = () => showJob(x.dataset.job, rerender));
}

function showRoute(dato) {
  const r = C.route(B(), dato);
  $("#wkDetail").innerHTML = `<div class="card"><h3 style="margin-top:0">Rute ${esc(dato)} · ${r.timer} timer</h3>
    ${r.stops.length ? `<ol class="wk-route">${r.stops.map((s) => `<li><b>${esc(s.tid)} ${esc(s.kunde)}</b> – ${esc(s.adresse || "ingen adresse")}<small>${s.timer} t · ${esc(s.medarbejder || "ikke fordelt")}${s.noter ? " · " + esc(s.noter) : ""}</small></li>`).join("")}</ol>
      ${r.maps ? `<a class="btn sm" href="${esc(r.maps)}" target="_blank" rel="noopener">Åbn ruten i Google Maps</a>` : `<p class="muted">Tilføj adresser på kunderne for at få en rute.</p>`}` : `<p class="muted">Ingen besøg den dag.</p>`}</div>`;
  $("#wkDetail").scrollIntoView({ behavior: "smooth", block: "nearest" });
}

function showJob(id, rerender) {
  const b = B(), j = b.jobs.find((x) => x.id === id); if (!j) return;
  const c = b.customers.find((x) => x.id === j.kunde) || {};
  const a = b.agreements.find((x) => x.id === j.aftale);
  $("#wkDetail").innerHTML = `<div class="card"><h3 style="margin-top:0">${esc(c.navn || "Besøg")} · ${esc(j.dato)} kl. ${esc(j.tid || "")}</h3>
    <p class="muted" style="font-size:13px">${esc(c.adresse || "")}${a?.noter ? `<br>${esc(a.noter)}` : ""}<br>Planlagt ${j.timer} t${j.faktisk_timer != null ? ` · faktisk ${j.faktisk_timer} t` : ""} · status: ${esc(j.status)}</p>
    <div class="row" style="gap:6px;flex-wrap:wrap">
      ${j.status === "i gang" ? `<button class="btn sm" data-clk="stop">Stop – færdig</button>` : j.status === "planlagt" ? `<button class="btn sm" data-clk="start">Start besøg</button>` : ""}
      <select id="jobEmp" aria-label="Medarbejder"><option value="">Ikke fordelt</option>${b.employees.map((e) => `<option value="${e.id}" ${e.id === j.medarbejder ? "selected" : ""}>${esc(e.navn)}</option>`).join("")}</select>
      ${j.status === "planlagt" ? `<button class="btn ghost sm" data-cancel>Aflys</button>` : ""}</div></div>`;
  $("#wkDetail").querySelectorAll("[data-clk]").forEach((x) => x.onclick = () => { try { C.clock(b, id, x.dataset.clk); persist(); rerender(); } catch (e) { toast(e.message); } });
  $("#jobEmp").onchange = (e) => { j.medarbejder = e.target.value; persist(); rerender(); };
  $("#wkDetail").querySelector("[data-cancel]")?.addEventListener("click", () => { j.status = "aflyst"; persist(); rerender(); });
}

export function moneyView(body) {
  const b = B();
  const ym = today().slice(0, 7), from = `${ym}-01`, to = C.addDays(C.iso(new Date(+ym.slice(0, 4), +ym.slice(5), 1)), -1);
  const s = state.settings.cleanMoney ||= { from, to };
  const pay = C.payroll(b, s.from, s.to), pr = C.customerProfit(b, s.from, s.to);
  body.innerHTML = `<div class="card"><div class="row" style="gap:6px;flex-wrap:wrap;align-items:center">
      <label class="muted" style="font-size:12.5px">Fra <input type="date" id="mFrom" value="${s.from}"/></label>
      <label class="muted" style="font-size:12.5px">Til <input type="date" id="mTo" value="${s.to}"/></label>
      <button class="btn sub sm" id="mInv">Fakturér ${esc(s.from.slice(0, 7))}</button></div></div>
    <div class="card"><h3 style="margin-top:0">Løn · ${money(pay.i_alt)} (${pay.timer} timer)</h3>
      ${pay.rows.length ? `<table class="bl-calc"><thead><tr><th>Medarbejder</th><th>Timer</th><th>Løn</th><th>+${pay.tillaeg_pct} % feriepenge</th><th>I alt</th></tr></thead><tbody>
      ${pay.rows.map((r) => `<tr><td>${esc(r.navn)}${r.mangler_timeloen ? ' <span class="badge warn">mangler timeløn</span>' : ""}${r.afvigelse_timer ? `<small class="muted"> ${r.afvigelse_timer > 0 ? "+" : ""}${r.afvigelse_timer} t ift. plan</small>` : ""}</td><td>${r.timer}</td><td>${money(r.loen)}</td><td>${money(r.tillaeg)}</td><td><b>${money(r.i_alt)}</b></td></tr>`).join("")}</tbody></table>`
      : `<p class="muted">Ingen udførte besøg i perioden.</p>`}
      <p class="muted" style="font-size:12px">Lønnen er timer × timeløn + feriepenge. Pension, ATP og andre arbejdsgiverudgifter er ikke med – brug lønsystemet til selve lønkørslen.</p></div>
    <div class="card"><h3 style="margin-top:0">Dækningsbidrag pr. kunde · ${money(pr.db)}${pr.db_pct != null ? ` (${String(pr.db_pct).replace(".", ",")} %)` : ""}</h3>
      ${pr.rows.length ? `<table class="bl-calc"><thead><tr><th>Kunde</th><th>Omsætning</th><th>Løn</th><th>DB</th></tr></thead><tbody>
      ${pr.rows.map((r) => `<tr class="${r.db_pct != null && r.db_pct < 30 ? "low" : ""}"><td>${esc(r.kunde)}<small class="muted"> ${r.besoeg} besøg${r.uden_pris ? " · mangler pris" : ""}</small></td><td>${money(r.omsaetning)}</td><td>${money(r.loen)}</td><td><b>${money(r.db)}</b> ${r.db_pct != null ? `(${String(r.db_pct).replace(".", ",")} %)` : ""}</td></tr>`).join("")}</tbody></table>
      ${pr.lav.length ? `<p style="font-size:13px">⚠ Lavt dækningsbidrag (under 30 %): <b>${pr.lav.map(esc).join(", ")}</b> – overvej at hæve prisen eller korte tiden ned.</p>` : ""}`
      : `<p class="muted">Ingen udførte besøg i perioden.</p>`}</div>`;
  const upd = () => { s.from = $("#mFrom").value || s.from; s.to = $("#mTo").value || s.to; save("settings"); moneyView(body); };
  $("#mFrom").onchange = upd; $("#mTo").onchange = upd;
  $("#mInv").onclick = () => {
    try { const r = C.invoiceMonth(b, s.from.slice(0, 7)); persist(); toast(r.length ? `${r.length} fakturaer oprettet som kladder – se Fakturaer` : "Ingen udførte besøg at fakturere"); moneyView(body); } catch (e) { toast(e.message); }
  };
}
