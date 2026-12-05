// Firma-faner: faste aftaler, tid & løn, kvalitetskontrol og rentabilitet.
import { $, esc, save, state, toast } from "./core.js";
import * as C from "./cleaning.js";

const money = (n) => (n == null ? "–" : Math.round(+n || 0).toLocaleString("da-DK") + " kr");
const today = () => new Date().toISOString().slice(0, 10);
const monthStart = (d = new Date()) => new Date(Date.UTC(d.getFullYear(), d.getMonth(), 1)).toISOString().slice(0, 10);
const addDays = (s, n) => new Date(+new Date(s + "T12:00:00Z") + n * 864e5).toISOString().slice(0, 10);
const opts = (list, sel = "") => list.map((x) => `<option value="${esc(x.id)}" ${x.id === sel ? "selected" : ""}>${esc(x.navn)}</option>`).join("");

export function contractsView(body, b, rerender) {
  C.ensure(b);
  const name = (id, l) => l.find((x) => x.id === id)?.navn || "—";
  body.innerHTML = `<div class="card"><h3 style="margin-top:0">Ny fast aftale</h3>
    <div class="bizform">
      <select data-f="kunde"><option value="">Kunde…</option>${opts(b.customers)}</select>
      <input data-f="ydelse" placeholder="Ydelse, fx Kontorrengøring" />
      <select data-f="frekvens">${Object.entries(C.FREQ).map(([k, l]) => `<option value="${k}" ${k === "ugentlig" ? "selected" : ""}>${l}</option>`).join("")}</select>
      <select data-f="ugedag">${["Mandag", "Tirsdag", "Onsdag", "Torsdag", "Fredag", "Lørdag", "Søndag"].map((d, i) => `<option value="${i + 1}">${d}</option>`).join("")}</select>
      <input data-f="tid" type="time" value="07:00" /><input data-f="timer" type="number" step="0.25" placeholder="Timer pr. besøg" />
      <select data-f="medarbejder"><option value="">Medarbejder…</option>${opts(b.employees)}</select>
      <input data-f="maanedspris" type="number" placeholder="Fast pris/md. ekskl. moms" /><input data-f="timepris" type="number" placeholder="…eller timepris" />
    </div><button class="btn" id="kAdd" style="margin-top:8px">Gem aftale</button></div>
    <div class="card"><div class="row"><h3 class="grow" style="margin:0">Aftaler (${b.contracts.length})</h3>
      <button class="btn sub sm" id="kPlan">Planlæg 4 uger</button><button class="btn sub sm" id="kInv">Fakturér sidste måned</button></div>
    ${b.contracts.length ? b.contracts.map((k) => `<div class="item"><div class="body"><b>${esc(name(k.kunde, b.customers))}</b> – ${esc(k.ydelse)}
      <div class="sub">${C.FREQ[k.frekvens]}${k.frekvens !== "daglig" ? " · " + ["man", "tir", "ons", "tor", "fre", "lør", "søn"][k.ugedag - 1] : ""} kl. ${esc(k.tid)} · ${k.timer} t · ${esc(name(k.medarbejder, b.employees))} · ${k.maanedspris ? money(k.maanedspris) + "/md." : money(k.timepris) + "/t"}${k.aktiv === false ? ' · <span class="badge">pause</span>' : ""}</div></div>
      <button class="x" data-pause="${k.id}" title="Pause/aktivér">${k.aktiv === false ? "▶" : "⏸"}</button><button class="x" data-del="${k.id}">✕</button></div>`).join("") : `<div class="empty">Ingen faste aftaler endnu.</div>`}
    <p class="muted" style="font-size:12px">Besøg lægges ind som opgaver (også i Opgaver-fanen). Faste priser faktureres pr. måned; timeaftaler efter de registrerede timer.</p></div>`;
  $("#kAdd").onclick = () => {
    const g = (k) => body.querySelector(`[data-f="${k}"]`).value;
    const kunde = b.customers.find((c) => c.id === g("kunde"))?.navn, med = b.employees.find((e) => e.id === g("medarbejder"))?.navn;
    try { C.upsertContract(b, { kunde, ydelse: g("ydelse"), frekvens: g("frekvens"), ugedag: g("ugedag"), tid: g("tid"), timer: g("timer"), medarbejder: med, maanedspris: g("maanedspris"), timepris: g("timepris") });
      const n = C.planVisits(b, today(), addDays(today(), 28)); save("business"); toast(`Aftale gemt · ${n} besøg planlagt`); rerender(); }
    catch (e) { toast("⚠️ " + e.message); }
  };
  $("#kPlan").onclick = () => { const n = C.planVisits(b, today(), addDays(today(), 28)); save("business"); toast(`${n} nye besøg planlagt`); rerender(); };
  $("#kInv").onclick = () => { const d = new Date(); d.setMonth(d.getMonth() - 1); const m = d.toISOString().slice(0, 7);
    const inv = C.invoiceContracts(b, m); save("business"); toast(inv.length ? `${inv.length} fakturakladder for ${m}` : `Intet at fakturere for ${m}`); rerender(); };
  body.querySelectorAll("[data-pause]").forEach((x) => (x.onclick = () => { const k = b.contracts.find((c) => c.id === x.dataset.pause); k.aktiv = k.aktiv === false; save("business"); rerender(); }));
  body.querySelectorAll("[data-del]").forEach((x) => (x.onclick = () => { if (!confirm("Slet aftalen? (planlagte besøg bliver liggende)")) return; b.contracts = b.contracts.filter((c) => c.id !== x.dataset.del); save("business"); rerender(); }));
}

export function timeView(body, b, rerender) {
  C.ensure(b);
  const from = monthStart(), to = today();
  const pay = C.payroll(b, from, to);
  const open = b.time.filter((t) => !t.slut);
  body.innerHTML = `<div class="card"><h3 style="margin-top:0">Stempel ind / ud</h3>
    <div class="row"><select id="tEmp" class="grow"><option value="">Medarbejder…</option>${opts(b.employees)}</select>
    <button class="btn" id="tIn">Ind</button><button class="btn sub" id="tOut">Ud</button></div>
    ${open.length ? `<div style="margin-top:8px">${open.map((t) => `<span class="badge ok">${esc(b.employees.find((e) => e.id === t.medarbejder)?.navn)} siden ${new Date(t.start).toLocaleTimeString("da-DK", { hour: "2-digit", minute: "2-digit" })}</span>`).join(" ")}</div>` : ""}
    <p class="muted" style="font-size:12px">Indstempling kobles automatisk til dagens planlagte opgave; udstempling markerer den som udført.</p></div>
    <div class="card"><h3 style="margin-top:0">Løn ${esc(from)} – ${esc(to)}</h3>
    ${pay.length ? `<table class="room-table"><thead><tr><th>Medarbejder</th><th>Timer</th><th>Overtid</th><th style="text-align:right">Bruttoløn</th><th style="text-align:right">Omkostning</th></tr></thead><tbody>
      ${pay.map((p) => `<tr><td>${esc(p.navn)}</td><td>${String(p.timer).replace(".", ",")}</td><td>${String(p.overtid).replace(".", ",")}</td><td style="text-align:right">${money(p.brutto)}</td><td style="text-align:right">${money(p.omkostning)}</td></tr>`).join("")}</tbody></table>
      <button class="btn sub sm" id="tCsv" style="margin-top:8px">⬇ Løngrundlag (CSV)</button>` : `<div class="empty">Ingen registreringer i perioden.</div>`}
    <p class="muted" style="font-size:12px">Overtid = timer over 37 pr. uge (×1,5). Omkostning inkl. ca. 25 % til feriepenge, ATP og pension – vejledende.</p></div>
    <div class="card"><h3 style="margin-top:0">Seneste registreringer</h3>${b.time.slice(0, 15).map((t) => `<div class="item"><div class="body">${esc(b.employees.find((e) => e.id === t.medarbejder)?.navn || "—")}<div class="sub">${new Date(t.start).toLocaleString("da-DK", { dateStyle: "short", timeStyle: "short" })} → ${t.slut ? new Date(t.slut).toLocaleTimeString("da-DK", { hour: "2-digit", minute: "2-digit" }) + " · " + C.hours(t).toFixed(2).replace(".", ",") + " t" : "i gang"}${t.job ? " · " + esc(b.jobs.find((j) => j.id === t.job)?.beskrivelse || "") : ""}</div></div><button class="x" data-del="${t.id}">✕</button></div>`).join("") || `<div class="empty">Ingen endnu.</div>`}</div>`;
  const emp = () => b.employees.find((e) => e.id === $("#tEmp").value)?.navn;
  $("#tIn").onclick = () => { try { const r = C.clockIn(b, emp()); save("business"); toast(`${r.employee.navn} stemplet ind`); rerender(); } catch (e) { toast("⚠️ " + e.message); } };
  $("#tOut").onclick = () => { try { const r = C.clockOut(b, emp()); save("business"); toast(`${r.employee.navn}: ${r.timer.toFixed(2).replace(".", ",")} t`); rerender(); } catch (e) { toast("⚠️ " + e.message); } };
  $("#tCsv")?.addEventListener("click", () => { const csv = [["Medarbejder", "Timer", "Overtid", "Timeløn", "Bruttoløn"], ...pay.map((p) => [p.navn, p.timer, p.overtid, p.timeloen, p.brutto])].map((r) => r.join(";")).join("\n");
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" })); a.download = `loen-${from}.csv`; a.click(); });
  body.querySelectorAll("[data-del]").forEach((x) => (x.onclick = () => { b.time = b.time.filter((t) => t.id !== x.dataset.del); save("business"); rerender(); }));
}

function shrinkPhoto(file, max = 640) {
  return new Promise((res, rej) => { const img = new Image(); img.onload = () => { const s = Math.min(1, max / Math.max(img.width, img.height)); const c = document.createElement("canvas");
    c.width = img.width * s; c.height = img.height * s; c.getContext("2d").drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(img.src); res(c.toDataURL("image/jpeg", 0.7)); };
    img.onerror = rej; img.src = URL.createObjectURL(file); });
}

export function qualityView(body, b, rerender) {
  C.ensure(b);
  let draft = { kunde: "", punkter: C.DEFAULT_CHECKLIST.map((t) => ({ tekst: t, ok: true, note: "", foto: "" })) };
  const q = C.qualityByCustomer(b);
  const draw = () => {
    body.innerHTML = `<div class="card"><h3 style="margin-top:0">Ny kvalitetskontrol</h3>
      <select id="qK"><option value="">Kunde…</option>${opts(b.customers, draft.kunde)}</select>
      <div style="margin-top:8px">${draft.punkter.map((p, i) => `<div class="qp"><label class="row" style="gap:8px"><input type="checkbox" data-ok="${i}" ${p.ok ? "checked" : ""}><span class="grow">${esc(p.tekst)}</span>
        <label class="btn ghost sm" title="Foto">📷<input type="file" accept="image/*" capture="environment" data-foto="${i}" style="display:none"></label></label>
        ${!p.ok ? `<input data-note="${i}" placeholder="Hvad manglede?" value="${esc(p.note)}" style="margin:4px 0 0 26px;width:calc(100% - 26px)">` : ""}${p.foto ? `<img src="${p.foto}" style="height:60px;border-radius:6px;margin-left:26px">` : ""}</div>`).join("")}</div>
      <button class="btn" id="qSave" style="margin-top:8px">Gem kontrol</button></div>
      <div class="card"><h3 style="margin-top:0">Kvalitet pr. kunde</h3>${q.length ? q.map((x) => `<div class="item"><div class="body"><b>${esc(x.kunde)}</b> <span class="badge ${x.snit >= 90 ? "ok" : x.snit >= 75 ? "warn" : "bad"}">${x.snit} %</span><div class="sub">${x.antal} kontroller · seneste ${esc(x.seneste)}${x.afvigelser.length ? " · afvigelser: " + x.afvigelser.map(esc).join(", ") : ""}</div></div></div>`).join("") : `<div class="empty">Ingen kontroller endnu.</div>`}</div>
      <div class="card"><h3 style="margin-top:0">Seneste kontroller</h3>${b.inspections.slice(0, 10).map((i) => `<div class="item"><div class="body">${esc(b.customers.find((c) => c.id === i.kunde)?.navn || "—")} · ${esc(i.dato)}<div class="sub">${i.score} % · ${i.punkter.filter((p) => !p.ok).length} afvigelser</div></div><button class="x" data-rep="${i.id}" title="Kunderapport (PDF)">📄</button><button class="x" data-del="${i.id}">✕</button></div>`).join("") || `<div class="empty">–</div>`}</div>`;
    $("#qK").onchange = (e) => { draft.kunde = e.target.value; };
    body.querySelectorAll("[data-ok]").forEach((x) => (x.onchange = () => { draft.punkter[+x.dataset.ok].ok = x.checked; draw(); }));
    body.querySelectorAll("[data-note]").forEach((x) => (x.oninput = () => { draft.punkter[+x.dataset.note].note = x.value; }));
    body.querySelectorAll("[data-foto]").forEach((x) => (x.onchange = async () => { const f = x.files?.[0]; if (!f) return; draft.punkter[+x.dataset.foto].foto = await shrinkPhoto(f); draw(); }));
    $("#qSave").onclick = () => { try { const i = C.addInspection(b, { kunde: draft.kunde, punkter: draft.punkter, af: state.settings.profile?.navn || "" }); save("business"); toast(`Kontrol gemt: ${i.score} %`); rerender(); } catch (e) { toast("⚠️ " + e.message); } };
    body.querySelectorAll("[data-rep]").forEach((x) => (x.onclick = () => { const i = b.inspections.find((y) => y.id === x.dataset.rep); const w = window.open("", "_blank"); if (!w) return toast("Tillad pop op");
      w.document.write(C.inspectionReportHTML(b, i, state.settings.company || {})); w.document.close(); setTimeout(() => w.print(), 300); }));
    body.querySelectorAll("[data-del]").forEach((x) => (x.onclick = () => { b.inspections = b.inspections.filter((i) => i.id !== x.dataset.del); save("business"); rerender(); }));
  };
  draw();
}

export function profitView(body, b) {
  C.ensure(b);
  let from = addDays(today(), -90), to = today();
  const draw = () => {
    const rows = C.profitability(b, from, to);
    const tot = rows.reduce((s, r) => ({ oms: s.oms + r.omsaetning, db: s.db + r.db, t: s.t + r.timer }), { oms: 0, db: 0, t: 0 });
    body.innerHTML = `<div class="card"><div class="row"><h3 class="grow" style="margin:0">Rentabilitet</h3><input type="date" id="pF" value="${from}"><input type="date" id="pT" value="${to}"></div>
      <div class="kpis" style="margin-top:8px"><div class="kpi"><div class="kpi-v">${money(tot.oms)}</div><div class="kpi-l">Omsætning ekskl. moms</div></div>
      <div class="kpi"><div class="kpi-v">${money(tot.db)}</div><div class="kpi-l">Dækningsbidrag</div></div><div class="kpi"><div class="kpi-v">${tot.t ? money(tot.oms / tot.t) : "–"}</div><div class="kpi-l">Effektiv timepris</div></div></div>
      ${rows.length ? `<table class="room-table" style="margin-top:10px"><thead><tr><th>Kunde</th><th style="text-align:right">Oms.</th><th style="text-align:right">Løn</th><th style="text-align:right">DB</th><th style="text-align:right">kr/t</th></tr></thead><tbody>
      ${rows.map((r) => `<tr><td>${esc(r.kunde)} ${r.status === "taber" ? '<span class="badge bad">taber</span>' : r.status === "lav" ? '<span class="badge warn">lav</span>' : ""}</td><td style="text-align:right">${money(r.omsaetning)}</td><td style="text-align:right">${money(r.loen)}</td><td style="text-align:right">${money(r.db)}${r.dbPct != null ? ` (${r.dbPct} %)` : ""}</td><td style="text-align:right">${r.timepris ?? "–"}</td></tr>`).join("")}</tbody></table>` : `<div class="empty">Ingen fakturaer eller udførte opgaver i perioden.</div>`}
      <p class="muted" style="font-size:12px">Løn regnes fra stemplede timer (ellers planlagte timer) × timeløn × 1,25. "Lav" = DB under 30 %. Overvej prisregulering eller kortere tid hos kunder der taber penge.</p></div>`;
    $("#pF").onchange = (e) => { from = e.target.value; draw(); };
    $("#pT").onchange = (e) => { to = e.target.value; draw(); };
  };
  draw();
}
