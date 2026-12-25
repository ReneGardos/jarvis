// Siden "Telefon": Ring for mig (bestil bord, bestil tid …), Svar for mig (Jarvis tager imod besked) og Call center
// (find firmaer → ringeliste → du ringer med ét tryk → Jarvis husker resten). Reglerne ligger i callcenter.js og på serveren.
import { esc, save, state, toast } from "./core.js";
import * as C from "./callcenter.js";
import * as P from "./phone.js";
import * as L from "./leads.js";
import * as K from "./leadcheck.js";
import * as S from "./leadsources.js";
import { isConnected } from "./account.js";

const FANER = { ring: "Ring for mig", svar: "Svar for mig", center: "Call center" };
let fane = "ring", tlf = null, valgt = "", soeger = false, filter = "ring", soegt = "", vis = 40;
const box = () => (state.settings.leads ||= { list: [], profil: {} });
const mitNavn = () => String(state.settings.profile?.navn || state.settings.userName || "").trim();
const fornavn = () => mitNavn().split(" ")[0];
const tid = (s) => { const d = new Date(s); return Number.isNaN(d.getTime()) ? "" : d.toLocaleString("da-DK", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }); };
const nr = (s) => String(s || "").replace(/[^\d+]/g, "");
const fejl = (e) => e?.detail || e?.message || String(e);

export function renderPhone(mount, { go, deps }) {
  mount.innerHTML = `<div class="tf"><h2>Telefon</h2>
    <div class="tf-tabs" role="tablist">${Object.entries(FANER).map(([k, v]) => `<button type="button" role="tab" data-fane="${k}" aria-selected="${fane === k}">${v}</button>`).join("")}</div>
    <div id="tfBody"></div></div>`;
  const body = mount.querySelector("#tfBody");
  const vis = () => { mount.querySelectorAll("[data-fane]").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.fane === fane))); ({ ring: ringUi, svar: svarUi, center: centerUi })[fane](body, { go, deps }); };
  mount.querySelectorAll("[data-fane]").forEach((b) => (b.onclick = () => { fane = b.dataset.fane; vis(); }));
  vis();
}

/** Mangler login eller Bland, så vis præcis hvad der skal til. Returnerer true, når telefonen er klar. */
async function klar(el, go) {
  if (!isConnected()) { el.innerHTML = `<p>Log ind på Jarvis-serveren for at bruge telefonen.</p><button class="btn sm" type="button" data-go="account">Log ind</button>`; }
  else {
    try { tlf = await P.phoneStatus(); } catch (e) { el.innerHTML = `<p class="warnbox">Kunne ikke hente telefonen: ${esc(fejl(e))}</p>`; return false; }
    if (tlf.bland) return true;
    el.innerHTML = `<p style="margin-top:0"><b>Telefonen er ikke forbundet endnu.</b> Jarvis ringer gennem tjenesten Bland:</p>
      <ol class="tf-steps"><li>Opret en konto på <a href="https://app.bland.ai" target="_blank" rel="noopener">app.bland.ai</a>.</li>
      <li>Køb et lille beløb. Bland åbner først for danske numre efter et køb.</li>
      <li>Kopiér din API-nøgle, og sæt den ind under Forbindelser.</li></ol>
      <p class="muted">Det koster ca. 0,14 dollar pr. minut plus selve opkaldet.</p>
      <button class="btn sm" type="button" data-go="forbindelser">Forbind Bland</button>`;
  }
  el.querySelector("[data-go]").onclick = (e) => go(e.currentTarget.dataset.go);
  return false;
}

const kald = (v) => `<li><button type="button" data-kald="${esc(v.id)}"><span><b>${esc((v.inbound ? v.from : v.to) || "Skjult nummer")}</b><small>${esc(tid(v.at))}${v.minutes ? ` · ${esc(String(v.minutes).replace(".", ","))} min` : ""}</small></span><span class="muted">${v.error ? "Gik ikke igennem" : v.done ? "Læs" : "I gang"}</span></button><div class="tf-res" hidden></div></li>`;

async function hentKald(el, retning) {
  try {
    const r = (await P.listCalls())[retning] || [];
    if (!el.isConnected) return;
    el.innerHTML = r.length ? `<ul class="tf-kald">${r.map(kald).join("")}</ul>` : `<p class="muted">${retning === "ind" ? "Ingen har ringet endnu." : "Ingen opkald endnu."}</p>`;
    el.querySelectorAll("[data-kald]").forEach((b) => (b.onclick = async () => {
      const ud = b.nextElementSibling; ud.hidden = !ud.hidden; if (ud.hidden || ud.dataset.ok) return;
      ud.textContent = "Henter …";
      try { ud.innerHTML = resultat(await P.callStatus(b.dataset.kald)); ud.dataset.ok = "1"; } catch (e) { ud.textContent = fejl(e); }
    }));
  } catch (e) { if (el.isConnected) el.innerHTML = `<p class="muted">Kunne ikke hente opkald: ${esc(fejl(e))}</p>`; }
}

function resultat(v) {
  const ok = v.result === "løst";
  return `${v.result ? `<span class="badge ${ok ? "ok" : "warn"}">${esc(ok ? "Løst" : v.result[0].toUpperCase() + v.result.slice(1))}</span>` : ""}
    <p>${esc(v.error || v.summary || (v.done ? "Der er ikke noget resumé." : "Opkaldet er stadig i gang."))}</p>
    ${v.inbound && nr(v.from) ? `<a class="btn sm" href="tel:${esc(nr(v.from))}">Ring tilbage</a>` : ""}
    ${v.transcript ? `<details><summary>Hele samtalen</summary><p class="tf-udskrift">${esc(v.transcript)}</p></details>` : ""}`;
}

// ---------------- Ring for mig ----------------
let form = { type: "bord", nummer: "", sted: "", dato: "", tid: "", antal: "2", navn: "", mit: "", hvad: "", note: "", spil: "0" };
const felt = (k, label, attr = "") => `<label class="job-field">${label}<input name="${k}" value="${esc(form[k] || "")}" ${attr}></label>`;

function ringUi(body, { go }) {
  form.navn ||= mitNavn(); form.dato ||= C.lokal(new Date()).slice(0, 10);
  const A = C.AERINDER[form.type], har = (k) => A.felter.includes(k);
  body.innerHTML = `<div class="card" id="tfSetup" hidden></div>
    <form class="card" id="tfRing"><div class="chips" role="radiogroup" aria-label="Hvad skal Jarvis?">${Object.entries(C.AERINDER).map(([k, v]) => `<button type="button" class="chip ${form.type === k ? "on" : ""}" role="radio" aria-checked="${form.type === k}" data-type="${k}">${v.navn}</button>`).join("")}</div>
      <div class="row">${felt("sted", form.type === "bord" ? "Restaurant" : "Hvem skal der ringes til?", 'maxlength="80"')}${felt("nummer", "Telefonnummer", 'type="tel" inputmode="tel" autocomplete="off" maxlength="20"')}</div>
      ${har("hvad") ? `<label class="job-field">${form.type === "tid" ? "Hvad skal du have lavet?" : form.type === "afbestil" ? "Hvilken aftale, og hvad skal der ske?" : "Hvad skal Jarvis finde ud af eller aftale?"}<textarea name="hvad" rows="2" maxlength="600">${esc(form.hvad)}</textarea></label>` : ""}
      ${har("dato") ? `<div class="row">${felt("dato", form.type === "afbestil" ? "Ny dato (hvis den flyttes)" : "Dato", 'type="date"')}${felt("tid", "Klokkeslæt", 'type="time"')}${har("antal") ? felt("antal", "Personer", 'type="number" min="1" max="40" inputmode="numeric"') : ""}</div>
      <label class="job-field">Hvis tiden er optaget<select name="spil">${[["0", "Sig ikke ja til andet"], ["30", "Op til 30 min. før eller efter er fint"], ["60", "Op til en time før eller efter er fint"]].map(([v, t]) => `<option value="${v}" ${form.spil === v ? "selected" : ""}>${t}</option>`).join("")}</select></label>
      <div class="row">${felt("navn", "I navnet", 'maxlength="60" autocomplete="name"')}${felt("mit", "Dit nummer (hvis de spørger)", 'type="tel" inputmode="tel" maxlength="20"')}</div>
      ${felt("note", "Ønsker (valgfrit)", 'maxlength="200"')}` : ""}
      <button class="btn" id="tfGo" type="submit">Ring op</button>
      <p class="muted" id="tfMsg" role="status">Jarvis siger altid først, at det er din AI-assistent. Du får opkaldet vist, før der ringes.</p><div id="tfSvar"></div></form>
    <div class="card"><h3>Jarvis har ringet</h3><div id="tfUd" class="muted">Henter …</div></div>`;
  const f = body.querySelector("#tfRing"), msg = body.querySelector("#tfMsg"), setup = body.querySelector("#tfSetup");
  const laes = () => { for (const i of f.elements) if (i.name) form[i.name] = i.value.trim(); };
  f.oninput = laes;
  f.querySelectorAll("[data-type]").forEach((b) => (b.onclick = () => { laes(); form.type = b.dataset.type; ringUi(body, { go }); }));
  klar(setup, go).then((ok) => { if (!setup.isConnected) return; setup.hidden = ok; if (ok) hentKald(body.querySelector("#tfUd"), "ud"); else body.querySelector("#tfUd").textContent = "Opkald vises her, når telefonen er forbundet."; });
  f.onsubmit = async (e) => {
    e.preventDefault(); laes();
    const m = C.mangler(form), knap = f.querySelector("#tfGo");
    if (m.length) { msg.textContent = `Jeg mangler: ${m.join(", ")}.`; return; }
    if (C.AERINDER[form.type].felter.includes("dato") && form.dato && form.tid && new Date(`${form.dato}T${form.tid}`) < new Date()) { msg.textContent = "Tidspunktet er allerede passeret."; return; }
    knap.disabled = true;
    try { await ring(form.nummer, C.opgave(form), {}, msg, f.querySelector("#tfSvar"), () => hentKald(body.querySelector("#tfUd"), "ud"), form.type === "bord" || form.type === "tid" ? { ...form } : null); }
    catch (err) { msg.textContent = fejl(err); }
    knap.disabled = false;
  };
}

/** Vis opkaldet → ja → ring → følg det til dørs. Returnerer resultatet via `faerdig`. */
async function ring(nummer, opgave, extra, msg, ud, faerdig, aftale) {
  const p = (await P.previewCall(nummer, opgave, mitNavn(), extra)).preview;
  if (!confirm(P.confirmText(p, opgave).replace(String(opgave).slice(0, 300), opgave))) { msg.textContent = "Ikke ringet op."; return false; }
  const r = await P.placeCall(nummer, opgave, mitNavn(), extra);
  msg.textContent = `Ringer til ${p.to} … Du kan lukke siden imens; opkaldet står på listen bagefter.`; ud.innerHTML = "";
  P.watchCall(r.call_id, (v) => {
    toast(v.error ? `Opkaldet gik ikke igennem: ${v.error}` : `Opkaldet er slut. ${v.summary || ""}`, 9000);
    if (!ud.isConnected) return;
    msg.textContent = "";
    ud.innerHTML = `<div class="tf-res">${resultat(v)}${aftale && v.result === "løst" ? kalender(aftale) : ""}</div>`; faerdig?.(v);
  });
  return true;
}

function kalender(a) {
  const ics = L.meetingIcs({ titel: a.type === "bord" ? `Bord til ${a.antal}${a.sted ? ` – ${a.sted}` : ""}` : `${a.hvad}${a.sted ? ` – ${a.sted}` : ""}`, start: `${a.dato}T${a.tid}`, minutter: a.type === "bord" ? 120 : 45, sted: a.sted, note: `Tlf. ${a.nummer}. I navnet ${a.navn}.` });
  return ics ? `<p><a class="btn sub sm" download="aftale.ics" href="data:text/calendar;charset=utf-8,${encodeURIComponent(ics)}">Læg kl. ${esc(a.tid)} i kalenderen</a></p>` : "";
}

// ---------------- Svar for mig ----------------
async function svarUi(body, { go }) {
  body.innerHTML = `<div class="card" id="tfSetup">Henter …</div><div class="card" id="tfIndCard" hidden><h3>Beskeder</h3><div id="tfInd" class="muted">Henter …</div></div>`;
  const s = body.querySelector("#tfSetup"); if (!(await klar(s, go)) || !s.isConnected) return;
  let numre = [], nfejl = ""; try { numre = (await P.phoneNumbers()).numbers; } catch (e) { nfejl = fejl(e); }
  if (!s.isConnected) return;
  const a = tlf.answer || {}, kode = C.viderestil(a.number);
  s.innerHTML = `<p style="margin-top:0">${a.number ? `<span class="badge ok">Klar</span> Jarvis svarer på <b>${esc(a.number)}</b>, spørger hvem der ringer og hvorfor, og sender dig beskeden.` : "Når du ikke tager telefonen, kan Jarvis svare, spørge hvem der ringer og hvorfor, og sende dig beskeden."}</p>
    ${nfejl ? `<p class="warnbox">${esc(nfejl)}</p>` : ""}
    <label class="job-field">Nummer, Jarvis svarer på${numre.length ? `<select id="svNr">${numre.map((n) => `<option ${n === a.number ? "selected" : ""}>${esc(n)}</option>`).join("")}</select>` : `<span class="warnbox">Du har ikke et nummer hos Bland endnu. Vælg et dansk nummer (fx via Twilio), så viderestillingen ikke bliver et udlandsopkald.</span>`}</label>
    <label class="job-field">Hvad må Jarvis svare på?<textarea id="svOm" rows="3" maxlength="1200" placeholder="Fx: Jeg har Success Cleaning. Vi pudser vinduer i Midtjylland. Jeg ringer tilbage samme dag inden kl. 17.">${esc(a.about || "")}</textarea></label>
    <button class="btn" id="svGem" type="button" ${numre.length ? "" : "disabled"}>${a.number ? "Gem ændringer" : "Lad Jarvis svare"}</button><p class="muted" id="svMsg" role="status"></p>
    ${kode ? `<h3>Viderestil fra din mobil</h3><p class="muted">Tast koden i telefonens opkaldsapp. Så går kun de opkald, du ikke tager, til Jarvis. Dit teleselskab kan tage betaling for viderestilling.</p>
      <div class="tf-koder">${[["Slå til", kode.ubesvaret], ["Slå fra", kode.fra], ["Tjek", kode.tjek]].map(([t, k]) => `<div><span>${t}</span><code>${esc(k)}</code><button class="btn ghost sm" type="button" data-kopi="${esc(k)}">Kopiér</button></div>`).join("")}</div>` : ""}
    <details class="tf-mere"><summary>Eget dansk nummer via Twilio</summary><p class="muted">Køb et dansk mobilnummer hos Twilio (ca. 15 dollar om måneden, kræver legitimation), forbind Twilio inde hos Bland, og indsæt den nøgle, Bland viser én gang ("encrypted key"). Den gemmes krypteret på din server og vises ikke igen.</p>
      <div class="row"><input id="svTw" type="password" autocomplete="off" placeholder="${tlf.twilio ? "Nøgle gemt. Indsæt en ny for at skifte" : "Indsæt nøglen"}" aria-label="Twilio-nøgle fra Bland"><button class="btn ghost sm" id="svTwGem" type="button">Gem</button></div></details>`;
  s.querySelectorAll("[data-kopi]").forEach((b) => (b.onclick = () => navigator.clipboard?.writeText(b.dataset.kopi).then(() => toast("Kopieret"), () => toast("Kunne ikke kopiere"))));
  s.querySelector("#svGem").onclick = async () => {
    const m = s.querySelector("#svMsg"); m.textContent = "Gemmer …";
    try { await P.saveAnswer({ number: s.querySelector("#svNr").value, about: s.querySelector("#svOm").value, owner: mitNavn() }); toast("Jarvis tager nu telefonen på nummeret"); svarUi(body, { go }); } catch (e) { m.textContent = fejl(e); }
  };
  s.querySelector("#svTwGem").onclick = async () => { const v = s.querySelector("#svTw").value.trim(); if (!v) return; try { await P.savePhoneSettings({ twilio_key: v }); toast("Nøglen er gemt"); svarUi(body, { go }); } catch (e) { toast(fejl(e)); } };
  const c = body.querySelector("#tfIndCard"); c.hidden = false; hentKald(c.querySelector("#tfInd"), "ind");
}

// ---------------- Call center ----------------
function centerUi(body, ctx) {
  const t = box(), p = t.profil || (t.profil = {}), k = C.koe(t.list), n = C.tal(t.list), l = t.list.find((x) => x.id === valgt && C.maaRinge(x).ok) || k[0];
  const kpi = (navn, v, sub) => `<div class="hq-kpi"><span>${navn}</span><b>${v}</b><small>${sub}</small></div>`;
  body.innerHTML = `<div class="hq-kpis">${kpi("Klar til opkald", n.koe, n.aftalt ? `${n.aftalt} aftalt senere` : "&nbsp;")}${kpi("Ringet i dag", n.idag.ringet, `fik fat i ${n.idag.fat_i}`)}${kpi("Møder i ugen", n.uge.moeder, `af ${n.uge.ringet} opkald`)}</div>
    ${l ? `<section class="card tf-nu" id="ccNu">${kort(l)}</section>` : `<div class="card"><p style="margin:0">${t.list.length ? "Ringelisten er tom lige nu. Find flere firmaer herunder." : "Start med at finde firmaer herunder. De lander på ringelisten, de bedste øverst."}</p></div>`}
    <details class="card tf-find" ${l ? "" : "open"}><summary><b>${l ? "Find flere firmaer" : "Find firmaer"}</b></summary><form id="ccFind">
      <label class="job-field">Hvad sælger du?<input name="tilbud" maxlength="300" required value="${esc(p.tilbud || "")}" placeholder="fx vinduespolering og erhvervsrengøring"></label>
      <label class="job-field">Hvem skal du have fat i?<input name="branche" maxlength="120" required value="${esc(p.branche || "")}" placeholder="fx tandlæger, revisorer og kontorer"></label>
      <div class="row"><label class="job-field">By eller postnummer<input name="omraade" maxlength="60" required value="${esc(p.omraade || "")}" placeholder="fx Viborg"></label>
        <label class="job-field">Omkreds<select name="km">${[[0, "Kun byen"], [10, "+ 10 km"], [20, "+ 20 km"], [40, "+ 40 km"]].map(([v, x]) => `<option value="${v}" ${Number(p.km || 0) === v ? "selected" : ""}>${x}</option>`).join("")}</select></label>
        <label class="job-field">Antal<select name="antal">${[5, 10, 25, 50, 100].map((v) => `<option ${v === (Number(p.antal) || 10) ? "selected" : ""}>${v}</option>`).join("")}</select></label></div>
      <div class="row"><label class="job-field">Ansatte<select name="stoerrelse">${[["", "Alle"], ["1-9", "1-9"], ["10-49", "10-49"], ["50-", "50 eller flere"]].map(([v, x]) => `<option value="${v}" ${p.stoerrelse === v ? "selected" : ""}>${x}</option>`).join("")}</select></label>
        <label class="job-field">Startet<select name="nye_dage">${[[0, "Når som helst"], [30, "Sidste måned"], [90, "Sidste 3 måneder"], [365, "Sidste år"]].map(([v, x]) => `<option value="${v}" ${Number(p.nye_dage || 0) === v ? "selected" : ""}>${x}</option>`).join("")}</select></label></div>
      <p class="muted">Ansatte og startdato kræver login til CVR-registret. <button class="linkbtn" type="button" id="ccCvr">Sådan får du det</button></p><div id="ccCvrHj" hidden><p>Skriv til <a href="mailto:cvrselvbetjening@erst.dk?subject=System-til-system-adgang%20til%20CVR">cvrselvbetjening@erst.dk</a>, og bed om system-til-system-adgang til CVR. Når du får brugernavn og adgangskode, sætter du dem ind under Konto → Nøgler. Så henter Jarvis firmaerne direkte fra registret.</p></div>
      <label class="check"><input type="checkbox" name="dagligt"> Søg igen hver dag, når jeg åbner Jarvis</label>
      <button class="btn" type="submit" ${soeger ? "disabled" : ""}>${soeger ? "Søger …" : "Find firmaer"}</button> <button class="btn sub" type="button" id="ccMaal">Foreslå målgrupper</button>
      <p class="muted" id="ccMsg" role="status"></p></form></details>
    ${K.venter() ? `<p class="muted" role="status">Jarvis undersøger ${K.venter()} ${K.venter() === 1 ? "firma" : "firmaer"} mere. Lad appen være åben.</p>` : ""}
    ${L.jagter().length ? `<div class="card"><h3>Søger hver dag</h3><ul class="tf-uden">${L.jagter().map((j) => `<li class="tf-jagt"><span>${esc(j.branche)} i ${esc(j.omraade)}</span><button class="btn ghost sm" type="button" data-stopjagt="${esc(j.id)}">Stop</button></li>`).join("")}</ul></div>` : ""}
    ${t.list.length ? `<div class="card" id="ccListe"><h3>Dine firmaer</h3>
      <input type="search" id="ccSoeg" placeholder="Søg i navn, by, branche eller note" aria-label="Søg i dine firmaer" value="${esc(soegt)}">
      <div class="chips" role="group" aria-label="Vis">${Object.entries(S.FILTRE).map(([k2, v]) => `<button type="button" class="chip ${filter === k2 ? "on" : ""}" aria-pressed="${filter === k2}" data-filter="${k2}">${v} ${S.filtrer(t.list, { filter: k2 }, C.maaRinge).length}</button>`).join("")}</div>
      <div id="ccRows"></div>
      <p><button class="btn sub sm" type="button" id="ccAlle">Undersøg de næste ${K.PR_GANG}</button> <button class="btn ghost sm" type="button" id="ccCsv">Hent til Excel</button></p></div>` : ""}
    <p class="muted tf-lov">${C.REGEL}</p>`;
  const om = () => centerUi(body, ctx);
  // Et firma er undersøgt i baggrunden: tegn om – men aldrig mens der skrives eller en rapport læses halvt
  const tegn = () => { if (body.isConnected && fane === "center" && !soeger && !body.contains(document.activeElement?.closest?.("input,textarea,select,details")) && !body.querySelector("#ccNote")?.value) om(); };
  if (K.venter() && !K.iGang()) L.undersoegISkjul([], ctx.deps, tegn);           // appen blev lukket midt i det: fortsæt
  body.querySelectorAll("[data-lead]").forEach((b) => (b.onclick = () => { valgt = b.dataset.lead; om(); body.querySelector("#ccNu")?.scrollIntoView({ block: "start" }); }));
  const rows = () => {
    const el = body.querySelector("#ccRows"); if (!el) return;
    const alle = S.filtrer(t.list, { filter, q: soegt }, C.maaRinge);
    el.innerHTML = alle.length ? `<ul class="tf-kald">${alle.slice(0, vis).map((x) => { const r = C.maaRinge(x), sub = !r.ok ? r.grund : x.undersoeg === "venter" ? "Undersøges …" : x.ring_igen ? `Ring ${tid(x.ring_igen)}` : x.rapport?.behov || x.hvorfor || x.branche || x.adresse || "";
      return `<li><button type="button" data-lead="${esc(x.id)}" ${r.ok ? "" : "disabled"}><span><b>${esc(x.navn)}</b><small>${esc(sub.slice(0, 140))}</small></span><b>${x.score ?? "–"}<small>/10</small></b></button></li>`; }).join("")}</ul>${alle.length > vis ? `<button class="btn ghost sm" type="button" id="ccMere">Vis ${Math.min(40, alle.length - vis)} mere</button>` : ""}` : `<p class="muted">Ingen firmaer her.</p>`;
    el.querySelectorAll("[data-lead]").forEach((b) => (b.onclick = () => { valgt = b.dataset.lead; om(); body.querySelector("#ccNu")?.scrollIntoView({ block: "start" }); }));
    const m = el.querySelector("#ccMere"); if (m) m.onclick = () => { vis += 40; rows(); };
  };
  rows();
  const sf = body.querySelector("#ccSoeg"); if (sf) sf.oninput = () => { soegt = sf.value; vis = 40; rows(); };
  body.querySelectorAll("[data-filter]").forEach((b) => (b.onclick = () => { filter = b.dataset.filter; vis = 40; body.querySelectorAll("[data-filter]").forEach((x) => { x.classList.toggle("on", x === b); x.setAttribute("aria-pressed", String(x === b)); }); rows(); }));
  body.querySelectorAll("[data-stopjagt]").forEach((b) => (b.onclick = () => { L.stopJagt(b.dataset.stopjagt); om(); }));
  body.querySelector("#ccAlle")?.addEventListener("click", async () => { const r = await L.leadResearch({ lead: "alle" }, { ...ctx.deps, efter: tegn }); toast(r.text, 6000); if (r.ok) om(); });
  body.querySelector("#ccCsv")?.addEventListener("click", () => { const a = document.createElement("a"), u = URL.createObjectURL(new Blob([S.csv(S.filtrer(t.list, { filter, q: soegt }, C.maaRinge), L.STATUS_TXT)], { type: "text/csv;charset=utf-8" })); a.href = u; a.download = "firmaer.csv"; a.click(); setTimeout(() => URL.revokeObjectURL(u), 5000); });
  if (l) wireKort(body.querySelector("#ccNu"), l, ctx, om, tegn);
  const f = body.querySelector("#ccFind"), msg = body.querySelector("#ccMsg");
  f.onsubmit = async (e) => {
    e.preventDefault();
    const a = Object.fromEntries(new FormData(f)); Object.assign(p, a, { dagligt: undefined }); save("settings");
    const [min, max] = String(a.stoerrelse || "").split("-"); Object.assign(a, { min_ansatte: Number(min) || 0, max_ansatte: Number(max) || 0, dagligt: !!a.dagligt });
    soeger = true; f.querySelector("[type=submit]").disabled = true; msg.textContent = "Finder firmaer, slår dem op i CVR og læser deres hjemmesider. Det tager lidt.";
    let r; try { r = await L.leadFind(a, { ...ctx.deps, efter: tegn }); } catch (err) { r = { ok: false, text: fejl(err) }; }
    soeger = false;
    if (!body.isConnected || fane !== "center") return toast(r.ok ? "Nye firmaer på ringelisten" : r.text, 6000);
    if (r.ok) { valgt = ""; om(); toast(`${r.fundet.length} firmaer fundet`); } else { f.querySelector("[type=submit]").disabled = false; msg.textContent = r.text; }
  };
  body.querySelector("#ccCvr").onclick = () => { const h = body.querySelector("#ccCvrHj"); h.hidden = !h.hidden; };
  body.querySelector("#ccMaal").onclick = async () => {
    const tilbud = f.elements.tilbud.value.trim(); if (!tilbud) { msg.textContent = "Skriv først, hvad du sælger."; return; }
    msg.textContent = "Tænker …";
    try {
      const raw = await ctx.deps.generate([{ role: "system", content: 'Foreslå 5 slags danske firmaer, der oftest køber det nævnte. Kun korte branchenavne i flertal, fx "tandlæger". Svar KUN med JSON: {"grupper":["…"]}' }, { role: "user", content: tilbud }], { max_tokens: 200, temperature: 0.3, json: true });
      const g = JSON.parse(String(raw).match(/\{[\s\S]*\}/)[0]).grupper.map(String).filter((x) => x && x.length < 40).slice(0, 5);
      msg.innerHTML = `<span class="chips">${g.map((x) => `<button type="button" class="chip" data-gr="${esc(x)}">${esc(x)}</button>`).join("")}</span>`;
      msg.querySelectorAll("[data-gr]").forEach((b) => (b.onclick = () => { const i = f.elements.branche, nu = i.value.split(/,\s*/).filter(Boolean); i.value = b.classList.toggle("on") ? [...nu.filter((x) => x !== b.dataset.gr), b.dataset.gr].join(", ") : nu.filter((x) => x !== b.dataset.gr).join(", "); }));
    } catch { msg.textContent = "Jeg kunne ikke foreslå noget lige nu. Skriv selv en branche."; }
  };
}

function kort(l) {
  const r = C.maaRinge(l), m = l.manus, sidst = (l.opkald || []).slice(-3).reverse();
  return `<div class="tf-top"><div><h3>${esc(l.navn)}</h3><p class="muted">${esc([l.branche, l.adresse, l.ansatte && `${l.ansatte} ansatte`].filter(Boolean).join(" · "))}</p></div><b class="tf-score">${l.score ?? "–"}<small>/10</small></b></div>
    ${K.rapportHtml(l) || (l.hvorfor ? `<p>${esc(l.hvorfor)}</p>` : "")}${l.undersoeg === "venter" ? "" : `<button class="btn ghost sm" type="button" id="ccUnd">${l.rapport ? "Undersøg igen" : "Undersøg dem grundigt"}</button>`}${l.ring_igen ? `<p class="muted">Aftalt: ${esc(tid(l.ring_igen))}</p>` : ""}
    ${r.tjek ? `<p class="warnbox">${esc(r.tjek)} <a href="https://datacvr.virk.dk/soegeresultater?fritekst=${encodeURIComponent(l.navn)}" target="_blank" rel="noopener">Slå op</a></p>` : ""}
    <a class="btn tf-ring" id="ccRing" href="tel:${esc(nr(l.telefon))}">Ring ${esc(l.telefon)}</a>
    <p class="tf-links">${[l.web && /^https?:\/\//i.test(l.web) && `<a href="${esc(l.web)}" target="_blank" rel="noopener">Hjemmeside</a>`, l.url && /^https:\/\//.test(l.url) && `<a href="${esc(l.url)}" target="_blank" rel="noopener">CVR</a>`].filter(Boolean).join("")}</p>
    <div id="ccManus">${m ? manusHtml(m) : `${l.krog ? `<p><b>Åbning:</b> ${esc(l.krog)}</p>` : ""}<button class="btn sub sm" type="button" id="ccSkriv">Skriv talemanus</button>`}</div>
    ${l.udkast?.text ? `<details class="tf-mere"><summary>Mailudkast</summary><p><b>${esc(l.udkast.subject || "")}</b></p><p class="tf-udskrift">${esc(l.udkast.text)}</p><p class="muted">Salgsmails kræver som udgangspunkt samtykke, også til firmaer.</p><button class="btn ghost sm" type="button" id="ccKopi">Kopiér</button></details>` : ""}
    ${sidst.length ? `<ul class="tf-hist">${sidst.map((o) => `<li>${esc(tid(o.at))}: ${esc(C.UDFALD[o.udfald] || o.udfald)}${o.note ? `. ${esc(o.note)}` : ""}</li>`).join("")}</ul>` : ""}
    <h4>Hvordan gik det?</h4><label class="job-field">Note<textarea id="ccNote" rows="2" maxlength="300"></textarea></label>
    <label class="job-field">Dato og tid (til møde eller ny opringning)<input type="datetime-local" id="ccTid"></label>
    <div class="tf-udfald">${Object.entries(C.UDFALD).map(([k, v]) => `<button type="button" class="btn sub sm" data-ud="${k}">${v}</button>`).join("")}</div><p class="muted" id="ccUdMsg" role="status"></p>
    <details class="tf-mere"><summary>Lad Jarvis ringe til dem</summary><p class="muted">Jarvis' stemme må kun ringe om salg, når firmaet har sagt ja til det på forhånd. Skriv hvornår og hvordan de sagde ja.</p>
      <label class="job-field">Samtykke<input id="ccJa" maxlength="200" value="${esc(l.samtykke || "")}" placeholder="fx 20/12: sagde ja i telefonen til at blive ringet op"></label>
      <label class="job-field">Hvad skal Jarvis aftale?<textarea id="ccOpg" rows="2" maxlength="600" placeholder="fx aftal en tid i næste uge, hvor René kan komme forbi"></textarea></label>
      <button class="btn sm" type="button" id="ccAi">Lad Jarvis ringe</button><p class="muted" id="ccAiMsg" role="status"></p><div id="ccAiSvar"></div></details>`;
}
const manusHtml = (m) => `<div class="tf-manus"><p>${esc(m.aabning)}</p><ul>${m.spoergsmaal.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>${m.afslutning ? `<p>${esc(m.afslutning)}</p>` : ""}${m.indvendinger.map((i) => `<details><summary>${esc(i.de)}</summary><p>${esc(i.dig)}</p></details>`).join("")}</div>`;

function wireKort(el, l, { deps }, om, tegn) {
  const find = () => box().list.find((x) => x.id === l.id) || l;      // en synk kan have skiftet objektet ud
  valgt = l.id;
  el.querySelector("#ccKopi")?.addEventListener("click", () => navigator.clipboard?.writeText(l.udkast.text).then(() => toast("Kopieret"), () => toast("Kunne ikke kopiere")));
  el.querySelector("#ccUnd")?.addEventListener("click", () => {
    if (!box().profil?.tilbud) return toast("Skriv først under Find firmaer, hvad du sælger");
    L.undersoegISkjul([l.id], deps, tegn); om();
  });
  el.querySelector("#ccSkriv")?.addEventListener("click", async (e) => {
    e.target.disabled = true; e.target.textContent = "Skriver …";
    const tilbud = box().profil?.tilbud; let m = null;
    try { m = C.parseManus(await deps.generate(C.manusPrompt(l, tilbud, fornavn()), { max_tokens: 900, temperature: 0.5, json: true })); } catch { /* standardmanus */ }
    if (m) { find().manus = m; save("settings"); }
    if (el.isConnected) el.querySelector("#ccManus").innerHTML = manusHtml(m || C.fastManus(l, tilbud, fornavn()));
  });
  el.querySelectorAll("[data-ud]").forEach((b) => (b.onclick = async () => {
    const x = find(), note = el.querySelector("#ccNote").value.trim(), igen = el.querySelector("#ccTid").value, ud = b.dataset.ud, m = el.querySelector("#ccUdMsg");
    if (ud === "moede" && !igen) { m.textContent = "Vælg dato og tid for mødet først."; el.querySelector("#ccTid").focus(); return; }
    if (igen && new Date(igen) < new Date()) { m.textContent = "Tidspunktet er allerede passeret."; return; }
    C.noter(x, ud, { note, igen });
    if (ud === "moede") { const r = await L.leadMeeting({ lead: x.id, tid: igen, note }, deps); toast(r.text, 7000); }
    else toast(x.ring_igen ? `${x.navn}: ringes op igen ${tid(x.ring_igen)}` : `${x.navn}: ${C.UDFALD[ud].toLowerCase()}`);
    save("settings"); valgt = ""; om(); document.querySelector("#ccNu")?.scrollIntoView({ block: "start" });
  }));
  el.querySelector("#ccAi").onclick = async (e) => {
    const x = find(), m = el.querySelector("#ccAiMsg"), opg = el.querySelector("#ccOpg").value.trim();
    x.samtykke = el.querySelector("#ccJa").value.trim(); save("settings");
    if (!C.aiMaaRinge(x)) { m.textContent = "Skriv først, hvornår og hvordan de sagde ja."; return; }
    if (opg.length < 8) { m.textContent = "Skriv, hvad Jarvis skal aftale."; return; }
    e.target.disabled = true;
    try { await ring(x.telefon, `Ring til ${x.navn}. ${opg}`, { purpose: "salg", consent: x.samtykke }, m, el.querySelector("#ccAiSvar")); } catch (err) { m.textContent = fejl(err); }
    e.target.disabled = false;
  };
}
