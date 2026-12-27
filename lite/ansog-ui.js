// Siden "Jobsøgning": her indstiller brugeren selv alt – stillinger, områder, antal pr. dag, uopfordrede, fravalg,
// CV og om Jarvis må sende selv – og ser alle ansøgninger (sendt, klar, kræver dig). Selve arbejdet sker i ansog-run.js.
import { $, $$, download, esc, save, state, toast } from "./core.js";
import * as A from "./ansog.js";
import { entryMail, insight, interview, jobLog, jobSettings, jobTick, logHtml, mergeCv, readCv, recordSent, runAgent, stopPlanned } from "./ansog-run.js";
import { mail as srvMail, isConnected } from "./account.js";
import { openComposer } from "./email-ui.js";

let busy = false, tickedAt = 0;

function store(s) { state.settings.jobsoeg = s; save("settings"); }

const toggle = (id, on, label, hint) => `<label class="job-sw"><span><b>${esc(label)}</b><small class="muted">${esc(hint)}</small></span>
  <input type="checkbox" id="${id}" ${on ? "checked" : ""} role="switch"></label>`;
const tags = (key, list, ph) => `<div class="chips" data-tags="${key}">${list.map((t, i) => `<span class="chip on">${esc(t)} <button type="button" class="x" data-rm="${key}" data-i="${i}" aria-label="Fjern ${esc(t)}">✕</button></span>`).join("") || `<span class="muted">Ingen endnu</span>`}</div>
  <form class="row job-add" data-add="${key}"><input type="text" placeholder="${esc(ph)}" aria-label="${esc(ph)}"><button class="btn sub" style="flex:0 0 auto">Tilføj</button></form>`;
const checks = (key, all, on) => `<div class="chips">${all.map((x) => `<label class="chip ${on.includes(x) ? "on" : ""}"><input type="checkbox" data-chk="${key}" value="${esc(x)}" ${on.includes(x) ? "checked" : ""} hidden>${esc(x)}</label>`).join("")}</div>`;

export function renderJob(mount) {
  const s = jobSettings(), log = jobLog(), sum = A.logSummary(log), miss = A.missing(s);
  const files = state.ansogFiles || {};
  const need = log.filter((x) => x.status === "kraever" || x.status === "klar");
  const plan = A.planned(log);
  const answers = log.filter((x) => ["samtale", "svar", "afslag"].includes(x.status)).slice(0, 20);
  const rest = log.filter((x) => x.status === "sendt" || x.status === "sender" || x.status === "sprunget").slice(0, 40);
  mount.innerHTML = `<h2>Jobsøgning</h2>
    <p class="muted">Jarvis finder stillinger og virksomheder, skriver en personlig ansøgning til hver og sender den med din mail – kun inden for det, du vælger her. Du kan også bare skrive i chatten, fx “find job som lagermedarbejder i Aarhus og søg dem”.</p>
    <div class="hq-kpis">
      <div class="hq-kpi"><span>Sendt i dag</span><b>${sum.idag}</b><small>af højst ${s.max}</small></div>
      <div class="hq-kpi"><span>Planlagt</span><b>${sum.planlagt}</b><small>${plan[0] ? esc(A.whenText(plan[0].sendAt)) : "&nbsp;"}</small></div>
      <div class="hq-kpi ${sum.samtale ? "good" : ""}"><span>Samtaler</span><b>${sum.samtale}</b><small>${sum.sendt} sendt i alt</small></div>
      <div class="hq-kpi ${sum.kraever + sum.klar ? "warn" : ""}"><span>Venter på dig</span><b>${sum.kraever + sum.klar}</b><small>klar eller kræver dig</small></div>
    </div>
    <div class="card">
      ${miss.length ? `<p class="warnbox">Mangler: ${esc(miss.join(", "))}. Udfyld det herunder, før jobagenten kan gå i gang.</p>` : ""}
      <div class="row"><button class="btn" id="jobRun" type="button" ${busy ? "disabled" : ""}>${busy ? "Arbejder …" : "Find job og send ansøgninger nu"}</button>
        <button class="btn sub" id="jobMarket" type="button">Undersøg jobmarkedet</button></div>
      <p class="muted" id="jobStatus" style="margin:8px 0 0"></p>
    </div>
    <div class="card"><h3 style="margin-top:0">Sådan må Jarvis arbejde</h3>
      ${toggle("jobAktiv", s.aktiv, "Jobagenten er aktiv", "Slå fra for at sætte al søgning på pause.")}
      ${toggle("jobAuto", s.auto, "Send uden at spørge", "Ansøgninger, der matcher, sendes med det samme. Slået fra: de lægges klar her, og du trykker Send.")}
      ${toggle("jobUopf", s.uopfordret, "Uopfordrede ansøgninger", "Må også skrive til virksomheder uden et opslået job.")}
      ${toggle("jobSelv", s.selvKoer, "Kør selv hver hverdagsmorgen", "Jarvis søger om morgenen og skriver derefter én ansøgning ad gangen i løbet af dagen, højst dit antal pr. dag – også når appen er lukket.")}
      ${toggle("jobCvTilpas", s.tilpasCv, "Tilpas CV'et til hvert job", "Samme fakta – men profil, rækkefølge og nøgleord tilpasset opslaget. Finder den på noget, bruges dit originale CV.")}
      ${toggle("jobOpf", s.opfoelgning, "Følg op, hvis der ikke kommer svar", "Én venlig opfølgning efter det antal hverdage, du vælger (efter fristen). Svar i indbakken registreres selv.")}
      <label class="job-field">Hvornår skal ansøgningerne sendes? <small class="muted">Bedste = hverdagsmorgen, før fristen, straks ved løbende samtaler</small><select id="jobTid"><option value="bedst" ${s.tidspunkt === "bedst" ? "selected" : ""}>Bedste tidspunkt (anbefalet)</option><option value="straks" ${s.tidspunkt === "straks" ? "selected" : ""}>Med det samme</option></select></label>
      <label class="job-field">Opfølgning efter <b id="jobOpfOut">${s.opfDage}</b> hverdage<input type="range" id="jobOpfDage" min="3" max="20" value="${s.opfDage}"></label>
      <label class="job-field">Højst antal ansøgninger om dagen: <b id="jobMaxOut">${s.max}</b><input type="range" id="jobMax" min="1" max="30" value="${s.max}"></label>
      <label class="job-field">Mindste match (0-100) før der søges: <b id="jobMatchOut">${s.minMatch}</b><input type="range" id="jobMatch" min="0" max="100" step="5" value="${s.minMatch}"></label>
    </div>
    <div class="card"><h3 style="margin-top:0">Hvad skal der søges?</h3>
      <p class="muted">Stillinger eller fagområder</p>${tags("stillinger", s.stillinger, "fx kundeservice, lagermedarbejder")}
      ${s.forslag.length ? `<p class="muted">Forslag fra Jarvis ud fra dit CV</p><div class="chips">${s.forslag.map((t) => `<button type="button" class="chip" data-forslag="${esc(t)}">+ ${esc(t)}</button>`).join("")}</div>` : ""}
      <p class="muted">Områder</p>${checks("omraader", A.REGIONS, s.omraader)}
      <p class="muted">Byer (valgfrit)</p>${tags("byer", s.byer, "fx Aarhus, Vejle")}
      <p class="muted">Ansættelse</p>${checks("typer", A.JOB_TYPES, s.typer)}
      <div class="row">
        <label class="job-field">Niveau<select id="jobNiveau">${A.LEVELS.map((l) => `<option value="${esc(l)}" ${s.niveau === l ? "selected" : ""}>${esc(l || "Alle")}</option>`).join("")}</select></label>
        <label class="job-field">Sprog i ansøgningen<select id="jobSprog">${[["opslag", "Som opslaget"], ["da", "Altid dansk"], ["en", "Altid engelsk"]].map(([v, l]) => `<option value="${v}" ${s.sprog === v ? "selected" : ""}>${l}</option>`).join("")}</select></label>
        <label class="job-field">Mindsteløn pr. md. (valgfrit)<input id="jobLoen" inputmode="numeric" value="${esc(s.minLoen)}" placeholder="fx 30000"></label>
      </div>
      <p class="muted">Fravalg – firmaer eller ord, der aldrig skal søges</p>${tags("fravalg", s.fravalg, "fx vikarbureau, nattevagt")}
    </div>
    <div class="card"><h3 style="margin-top:0">Dig og dit CV</h3>
      <p class="muted">Bruges i alle ansøgninger. Jarvis opfinder aldrig erfaring.</p>
      <div class="row">
        <label class="job-field">Navn<input id="jobNavn" value="${esc(s.navn)}" autocomplete="name"></label>
        <label class="job-field">E-mail<input id="jobEmail" type="email" value="${esc(s.email)}" autocomplete="email"></label>
        <label class="job-field">Telefon<input id="jobTlf" type="tel" value="${esc(s.tlf)}" autocomplete="tel"></label>
      </div>
      <div class="row">
        <label class="job-field">Adresse (valgfri)<input id="jobAdr" value="${esc(s.adresse)}" autocomplete="street-address"></label>
        <label class="job-field">LinkedIn (valgfri)<input id="jobLi" value="${esc(s.linkedin)}" placeholder="https://linkedin.com/in/…"></label>
      </div>
      <label class="job-field">CV (tekst – uddannelse, job, kompetencer, resultater)<textarea id="jobCv" rows="9" placeholder="Indsæt dit CV her">${esc(s.cv)}</textarea></label>
      <div class="row"><label class="btn" style="flex:0 0 auto">Læs mit CV (PDF eller Word)<input type="file" id="jobCvRead" accept="application/pdf,.pdf,.docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document" hidden></label>
        <span class="muted" id="jobCvMsg">Jarvis udfylder selv CV-teksten, kontaktoplysninger og foreslår stillinger.</span></div>
      <div class="row"><label class="btn sub" style="flex:0 0 auto">${files.cvPdf ? "Skift CV-PDF" : "Vedhæft dit CV som PDF"}<input type="file" id="jobCvFile" accept="application/pdf" hidden></label>
        ${files.cvPdf ? `<span class="muted">${esc(files.cvName || "CV.pdf")} sendes med <button class="btn ghost sm" id="jobCvDel" type="button">Fjern</button></span>` : `<span class="muted">Uden PDF laver Jarvis selv en ud fra teksten.</span>`}</div>
      <p class="muted" style="margin-bottom:0">Det opslag ofte spørger om – bruges kun, når opslaget beder om det:</p>
      <div class="row">
        <label class="job-field">Lønforventning<input id="jobLoenF" value="${esc(s.loen)}" placeholder="fx 32.000 kr. pr. måned"></label>
        <label class="job-field">Kørekort<input id="jobKort" value="${esc(s.koerekort)}" placeholder="fx B"></label>
        <label class="job-field">Kan starte<input id="jobStart" value="${esc(s.start)}" placeholder="fx 1. februar / straks"></label>
      </div>
      <label class="job-field">Referencer (valgfrit)<textarea id="jobRef" rows="2" placeholder="fx Lone Holm, lagerchef, PostNord, 12 34 56 78 – eller: gives gerne på forespørgsel">${esc(s.referencer)}</textarea></label>
      <label class="job-field">Andet Jarvis skal vide (valgfrit)<textarea id="jobNoter" rows="3" placeholder="fx har kørekort B, kan starte med det samme">${esc(s.noter)}</textarea></label>
      <p class="muted" id="jobSaved"></p>
    </div>
    ${answers.length ? `<h3>Svar fra virksomheder (${answers.length})</h3>${answers.map((e) => `<div class="job-wait">${logHtml([e], { link: false })}${e.status === "samtale" && !e.forberedelse ? `<div class="row" style="margin:-6px 0 12px"><button class="btn sm" data-prep="${esc(e.id)}" type="button">Forbered samtalen</button></div>` : ""}</div>`).join("")}` : ""}
    ${sum.sendt >= 3 ? `<details class="card job-insight" id="jobInsight"><summary><b>Hvad virker?</b> <span class="muted">${sum.samtale} samtaler af ${sum.sendt} sendt</span></summary><div id="jobInsightBody" class="muted">Henter …</div></details>` : ""}
    <h3>Planlagt (${plan.length})</h3>
    ${plan.length ? plan.map((e) => `<div class="job-wait" data-id="${esc(e.id)}">${logHtml([e], { link: false })}<div class="row" style="margin:-6px 0 12px">
      <button class="btn sm" data-send="${esc(e.id)}" type="button">Send nu</button>
      <button class="btn ghost sm" data-stop="${esc(e.id)}" type="button">Stop</button></div></div>`).join("") : `<p class="muted">Intet planlagt. Jarvis sender på det bedste tidspunkt, når der er noget.</p>`}
    <h3>Venter på dig (${need.length})</h3>
    ${need.length ? need.map((e) => `<div class="job-wait" data-id="${esc(e.id)}">${logHtml([e], { link: false })}<div class="row" style="margin:-6px 0 12px">
      ${e.email ? `<button class="btn sm" data-send="${esc(e.id)}" type="button">Send nu til ${esc(e.email)}</button>` : ""}
      ${e.tekst ? `<button class="btn sub sm" data-copy="${esc(e.id)}" type="button">Kopiér ansøgningen</button>` : ""}
      ${e.url ? `<a class="btn ghost sm" href="${esc(e.url)}" target="_blank" rel="noopener">Åbn opslaget</a>` : ""}
      ${e.tekst ? `<button class="btn sub sm" data-pdf="${esc(e.id)}" type="button">Hent ansøgning og CV (PDF)</button>
      <button class="btn ghost sm" data-done="${esc(e.id)}" type="button">Jeg har sendt den</button>` : ""}
      <button class="btn ghost sm" data-skip="${esc(e.id)}" type="button">Drop</button></div></div>`).join("") : `<p class="muted">Intet venter på dig.</p>`}
    <h3>Seneste</h3>
    ${rest.length ? logHtml(rest, { link: false }) : `<p class="muted">Ingen ansøgninger endnu.</p>`}`;
  wire(mount);
}

function wire(mount) {
  const redraw = () => renderJob(mount);
  let t, pending = {};
  const saved = () => { const el = $("#jobSaved", mount); if (el) el.textContent = "Gemt ✓"; };
  // Alle ændringer samles, så hurtig indtastning i flere felter aldrig taber noget
  const upd = (patch, draw = false) => { clearTimeout(t); const all = { ...pending, ...patch }; pending = {}; store({ ...jobSettings(), ...all }); if (draw) redraw(); else saved(); };
  const bind = (id, key, ev = "change", map = (el) => el.value) => { const el = $("#" + id, mount); if (el) el.addEventListener(ev, () => {
    pending[key] = map(el);
    if (ev !== "input") return upd({});
    clearTimeout(t); t = setTimeout(() => upd({}), 500);
  }); };
  mount.addEventListener("focusout", () => { if (Object.keys(pending).length) upd({}); });
  bind("jobSelv", "selvKoer", "change", (el) => el.checked); bind("jobCvTilpas", "tilpasCv", "change", (el) => el.checked);
  bind("jobOpf", "opfoelgning", "change", (el) => el.checked); bind("jobTid", "tidspunkt");
  bind("jobAktiv", "aktiv", "change", (el) => el.checked); bind("jobAuto", "auto", "change", (el) => el.checked); bind("jobUopf", "uopfordret", "change", (el) => el.checked);
  for (const [id, key] of [["jobNiveau", "niveau"], ["jobSprog", "sprog"]]) bind(id, key);
  for (const [id, key] of [["jobLoen", "minLoen"], ["jobNavn", "navn"], ["jobEmail", "email"], ["jobTlf", "tlf"], ["jobAdr", "adresse"], ["jobLi", "linkedin"], ["jobCv", "cv"], ["jobNoter", "noter"], ["jobLoenF", "loen"], ["jobKort", "koerekort"], ["jobStart", "start"], ["jobRef", "referencer"]]) bind(id, key, "input");
  for (const [id, key, out] of [["jobMax", "max", "jobMaxOut"], ["jobMatch", "minMatch", "jobMatchOut"], ["jobOpfDage", "opfDage", "jobOpfOut"]]) {
    const el = $("#" + id, mount); if (!el) continue;
    el.addEventListener("input", () => { $("#" + out, mount).textContent = el.value; });
    el.addEventListener("change", () => upd({ [key]: +el.value }));
  }
  $$("[data-chk]", mount).forEach((c) => c.addEventListener("change", () => {
    const k = c.dataset.chk, cur = jobSettings()[k];
    upd({ [k]: c.checked ? [...new Set([...cur, c.value])] : cur.filter((x) => x !== c.value) }, true);
  }));
  $$("form[data-add]", mount).forEach((f) => f.addEventListener("submit", (e) => {
    e.preventDefault(); const k = f.dataset.add, inp = f.querySelector("input");
    const vals = inp.value.split(",").map((v) => v.trim()).filter(Boolean); if (!vals.length) return;
    upd({ [k]: [...new Set([...jobSettings()[k], ...vals])] }, true);
  }));
  $$("[data-rm]", mount).forEach((b) => b.addEventListener("click", () => { const k = b.dataset.rm, cur = [...jobSettings()[k]]; cur.splice(+b.dataset.i, 1); upd({ [k]: cur }, true); }));
  $("#jobCvFile", mount)?.addEventListener("change", (e) => {
    const f = e.target.files?.[0]; if (!f) return;
    if (f.size > 3 * 1024 * 1024) return toast("CV'et må højst fylde 3 MB");
    const rd = new FileReader();
    rd.onload = () => { state.ansogFiles = { ...(state.ansogFiles || {}), cvPdf: String(rd.result).split(",")[1] || "", cvName: f.name.replace(/[^\p{L}\p{N} ._-]/gu, "").slice(0, 80) || "CV.pdf" }; save("ansogFiles"); toast("CV'et sendes med som PDF"); redraw(); };
    rd.readAsDataURL(f);
  });
  $("#jobCvRead", mount)?.addEventListener("change", (e) => {
    const f = e.target.files?.[0]; if (!f) return;
    if (f.size > 2.8 * 1024 * 1024) return toast("CV'et må højst fylde 2,8 MB");
    const msg = $("#jobCvMsg", mount); if (msg) msg.textContent = "Læser dit CV …";
    const rd = new FileReader();
    rd.onload = async () => {
      const b64 = String(rd.result).split(",")[1] || "";
      try {
        const r = await readCv(f.name, b64);
        const before = state.settings.jobsoeg || {};
        const had = String(before.cv || "").trim().length >= 80;
        store(mergeCv(before, r));
        if (/\.pdf$/i.test(f.name) && !state.ansogFiles?.cvPdf) { state.ansogFiles = { ...(state.ansogFiles || {}), cvPdf: b64, cvName: f.name.replace(/[^\p{L}\p{N} ._-]/gu, "").slice(0, 80) || "CV.pdf" }; save("ansogFiles"); }
        redraw();
        const m2 = $("#jobCvMsg", mount);
        if (had && m2) { m2.innerHTML = `Dit CV var udfyldt i forvejen. <button class="btn ghost sm" type="button" id="jobCvReplace">Brug teksten fra filen</button>`;
          $("#jobCvReplace", mount)?.addEventListener("click", () => { store(mergeCv(state.settings.jobsoeg || {}, r, { replace: true })); redraw(); toast("CV-teksten er skiftet"); }); }
        else toast(r.stillinger?.length ? `CV'et er læst – se forslagene til stillinger` : "CV'et er læst");
      } catch (err) { const m3 = $("#jobCvMsg", mount); if (m3) m3.textContent = err.message || String(err); }
    };
    rd.readAsDataURL(f);
  });
  $("#jobCvDel", mount)?.addEventListener("click", () => { state.ansogFiles = { ...(state.ansogFiles || {}), cvPdf: "", cvName: "" }; save("ansogFiles"); redraw(); });
  const status = (txt) => { const el = $("#jobStatus", mount); if (el) el.textContent = txt || ""; };
  $("#jobRun", mount)?.addEventListener("click", async () => {
    if (busy) return; busy = true; redraw();
    try { const r = await runAgent({ onStatus: (x) => { const el = $("#jobStatus"); if (el) el.textContent = x || ""; } }); toast(r.text); }
    catch (e) { toast(e.message || String(e)); }
    finally { busy = false; if (document.body.contains(mount) && document.body.dataset.tab === "job") redraw(); }
  });
  $("#jobMarket", mount)?.addEventListener("click", () => document.dispatchEvent(new CustomEvent("jarvis-ask", { detail: `Undersøg jobmarkedet for ${jobSettings().stillinger.join(", ") || "mit fag"} i Danmark.` })));
  // "Send nu": ansøgningen åbnes i den fælles mail-skriver med bilag – du ser den og trykker selv "Ja, send"
  $$("[data-send]", mount).forEach((b) => b.addEventListener("click", async () => {
    let e = jobLog().find((x) => x.id === b.dataset.send); if (!e) return;
    if (e.status === "planlagt") {          // stop den først på serveren, så den ikke også sendes derfra
      b.disabled = true;
      try { const st = await stopPlanned(e.id); if (!st.stoppet) { toast("Den er allerede sendt eller ved at blive sendt"); return redraw(); } e = st.entry; }
      catch (err) { toast(err.message || String(err), 6000); return redraw(); }
    }
    const r = await openComposer({ ...entryMail(e), title: `Ansøgning til ${e.virksomhed || e.email}` });
    if (r) recordSent(e, r);
    redraw();
  }));
  // "Send uden at spørge" er en stående tilladelse, som serveren gemmer og håndhæver (med dagsloftet)
  const syncAuto = async (on) => {
    if (!isConnected()) return;
    try { await srvMail.setPermission("jobs", on, Math.min(30, jobSettings().max)); } catch (err) { toast(err.message || "Kunne ikke gemme tilladelsen", 6000); }
  };
  $("#jobAuto", mount)?.addEventListener("change", (ev) => syncAuto(ev.target.checked));
  $("#jobMax", mount)?.addEventListener("change", () => { if (jobSettings().auto) syncAuto(true); });
  if (jobSettings().auto && isConnected()) {
    srvMail.permissions().then((p) => {
      if (p?.standing?.jobs?.enabled || !document.body.contains(mount)) return;
      const box = document.createElement("div");
      box.className = "warnbox job-perm";
      box.innerHTML = `<p>"Send uden at spørge" er slået til her, men serveren har ikke fået din tilladelse endnu – så lægges ansøgningerne klar i stedet.</p>
        <button class="btn sm" type="button">Tillad automatisk afsendelse (højst ${Math.min(30, jobSettings().max)} om dagen)</button>`;
      box.querySelector("button").onclick = async () => { await syncAuto(true); box.remove(); toast("Jarvis må nu sende ansøgninger selv"); };
      mount.querySelector(".hq-kpi")?.closest("div")?.insertAdjacentElement("beforebegin", box) || mount.prepend(box);
    }).catch(() => {});
  }
  $$("[data-copy]", mount).forEach((b) => b.addEventListener("click", async () => {
    const e = jobLog().find((x) => x.id === b.dataset.copy); if (!e) return;
    try { await navigator.clipboard.writeText(e.tekst); toast("Ansøgningen er kopieret"); } catch { toast("Kunne ikke kopiere"); }
  }));
  // Til formularer: hent de samme PDF'er, som ellers var sendt med mailen
  $$("[data-pdf]", mount).forEach((b) => b.addEventListener("click", () => {
    const e = jobLog().find((x) => x.id === b.dataset.pdf); if (!e) return;
    entryMail(e).attachments.forEach((f, i) => setTimeout(() =>
      download(f.filename, Uint8Array.from(atob(f.content_b64), (c) => c.charCodeAt(0)), f.mime), i * 700));   // én ad gangen – ellers tager telefonen kun den første
  }));
  $$("[data-done]", mount).forEach((b) => b.addEventListener("click", () => {
    const e = jobLog().find((x) => x.id === b.dataset.done); if (!e) return;
    recordSent(e, {}); toast("Noteret som sendt – jeg holder øje med svar"); redraw();
  }));
  $$("[data-skip]", mount).forEach((b) => b.addEventListener("click", () => {
    const e = jobLog().find((x) => x.id === b.dataset.skip); if (!e) return;
    e.status = "sprunget"; e.grund = "Droppet af dig"; e.updatedAt = Date.now(); save("ansog"); redraw();
  }));
  $$("[data-forslag]", mount).forEach((b) => b.addEventListener("click", () => {
    const t = b.dataset.forslag, cur = jobSettings();
    upd({ stillinger: [...new Set([...cur.stillinger, t])], forslag: cur.forslag.filter((x) => x !== t) }, true);
    toast(`${t} er tilføjet`);
  }));
  $$("[data-prep]", mount).forEach((b) => b.addEventListener("click", async () => {
    b.disabled = true; b.textContent = "Forbereder …";
    const r = await interview({}, { id: b.dataset.prep }); toast(r.text); redraw();
  }));
  $("#jobInsight", mount)?.addEventListener("toggle", async (ev) => {
    if (!ev.target.open || ev.target.dataset.done) return;
    ev.target.dataset.done = "1";
    const r = await insight(); const el = $("#jobInsightBody", mount); if (el) el.innerHTML = `<p>${esc(r.text)}</p>${r.html}`;
  });
  $$("[data-stop]", mount).forEach((b) => b.addEventListener("click", async () => {
    b.disabled = true;
    try { const st = await stopPlanned(b.dataset.stop); toast(st.stoppet ? "Stoppet – den ligger under Venter på dig" : "For sent – den er allerede sendt eller ved at blive sendt", 6000); }
    catch (err) { toast(err.message || String(err), 6000); }
    redraw();
  }));
  status("");
  // Siden er åben: bed serveren sende det, der skal sendes nu, og tjekke svar (højst hvert 2. minut)
  if (Date.now() - tickedAt > 120000 && isConnected() && jobLog().some((x) => x.status === "planlagt" || x.status === "sendt")) {
    tickedAt = Date.now();
    jobTick().then((r) => { if (r?.changed?.length && document.body.contains(mount) && document.body.dataset.tab === "job") redraw(); });
  }
}
