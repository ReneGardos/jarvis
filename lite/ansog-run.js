// Jobsøgning i chatten og på siden "Jobsøgning": udfører værktøjerne job_settings, job_market, job_find, job_apply,
// jobagent_run, ansog_write og job_log. Søgning og hentning af sider går gennem Jarvis-serveren (/api/search og
// /api/ansog/side), mails sendes med brugerens egen mailkonto (/api/mail/send) – kun inden for brugerens indstillinger.
// Logik, prompter og sikkerhedsregler ligger i ansog.js (rene funktioner).
import { esc, generate as coreGenerate, save, state, uid } from "./core.js";
import { api as srvApi, isConnected as srvConnected, mail as srvMail } from "./account.js";
import { isValidEmail } from "./email-kit.js";
import { md } from "./md.js";
import { textPdf, toBase64 } from "./pdf.js";
import * as A from "./ansog.js";

const OFFLINE = "Log ind på Jarvis-serveren (Konto), så kan jeg søge på nettet og sende ansøgninger.";

export const jobSettings = () => A.settingsOf(state.settings.jobsoeg, state.settings.profile || {});
export const jobLog = () => (state.ansog ||= []);
function addLog(e) {
  const log = jobLog(), i = log.findIndex((x) => x.id === e.id);
  if (i >= 0) log[i] = e; else log.unshift(e);
  if (log.length > 500) log.length = 500;
  save("ansog");
  try { dispatchEvent(new CustomEvent("jarvis:ansog")); } catch {}
  return e;
}

// Lille statusboble, mens Jarvis arbejder (samme stil som dokumenterne)
function pill(t) {
  if (typeof document === "undefined") return;
  let el = document.getElementById("jobPill");
  if (!t) { el?.remove(); return; }
  if (!el) { el = document.createElement("div"); el.id = "jobPill"; el.className = "doc-pill"; el.setAttribute("role", "status"); document.body.appendChild(el); }
  el.innerHTML = `<span class="spin" aria-hidden="true"></span><span>${esc(t)}</span>`;
  try { dispatchEvent(new CustomEvent("jarvis:ansog-status", { detail: t })); } catch {}
}
function env(deps = {}) {
  const connected = deps.isConnected || srvConnected;
  const get = deps.api?.get || ((p) => srvApi(p));
  const post = deps.api?.post || ((p, body) => srvApi(p, { method: "POST", body }));
  return {
    connected, generate: deps.generate || coreGenerate,
    search: deps.api?.search || ((q) => srvApi(`/api/search?q=${encodeURIComponent(q)}`)),
    page: (url, kontakt = false) => post("/api/ansog/side", { url, kontakt }),
    mail: deps.api?.mail || srvMail, get,
    status: deps.onStatus || pill,
    // Jobagenten på serveren (backend/app/services/jobagent.py). Tests uden jobagent i deps.api bruger appens egen kæde.
    server: deps.api ? deps.api.jobagent : (path, body, timeoutMs) => srvApi(path, { method: "POST", body, timeoutMs }),
  };
}

/** Kald jobagenten på serveren. null = serveren kender den ikke endnu (ældre udgave) → appens egen kæde bruges. */
async function viaServer(E, path, body, timeoutMs = 260000) {
  if (!E.server) return null;
  try { return await E.server(path, body, timeoutMs); }
  catch (e) {
    if (e?.status === 404 || e?.status === 405) return null;
    throw e;
  }
}

function summary(done, { mailOk = true } = {}) {
  const n = (st) => done.filter((x) => x.status === st).length;
  const next = A.planned(done)[0];
  const parts = [n("sendt") && `${n("sendt")} sendt`, n("planlagt") && `${n("planlagt")} planlagt${next ? ` (første ${A.whenText(next.sendAt)})` : ""}`,
    n("klar") && `${n("klar")} klar til at sende`, n("kraever") && `${n("kraever")} kræver dig`, n("sprunget") && `${n("sprunget")} sprunget over`].filter(Boolean);
  return `Jobagenten: ${parts.join(", ")}.${!mailOk ? " Forbind din mail (Indstillinger → Forbindelser), så sender jeg selv." : ""}`;
}

async function searchMany(E, queries) {
  const all = [], answers = [];
  for (const q of queries) {
    try { const r = await E.search(q); if (r?.answer) answers.push(r.answer); all.push(...(r?.sources || [])); } catch {}
  }
  return { sources: all, answers };
}
async function askJson(E, messages, max_tokens) {
  const raw = await E.generate(messages, { temperature: 0.4, max_tokens, json: true });
  const j = A.parseJson(raw);
  if (!j) throw new Error("AI'ens svar kunne ikke læses");
  return j;
}
// Kan der sendes? Enhver forbundet konto, der kan sende (Gmail via Google, Outlook, IMAP) – ikke kun hovedkontoen.
async function mailReady(E) {
  if (E.mail.accounts) { try { const l = await E.mail.accounts(); if (Array.isArray(l)) return l.some((a) => a.can_send); } catch {} }
  try { const a = await E.mail.account(); return !!a?.connected; } catch { return false; }
}
// Har brugeren givet jobagenten lov til at sende selv (gemt på serveren, som også håndhæver det og dagsloftet)?
async function autoAllowed(E) {
  if (!E.mail.permissions) return true;           // ældre server: serveren afgør ved afsendelsen
  try { const p = await E.mail.permissions(); return !!p?.standing?.jobs?.enabled; } catch { return true; }
}

/** PDF-bilag: ansøgningen + CV (uploadet PDF, ellers CV-teksten sat op som PDF). */
export function attachments(s, r) {
  const files = state.ansogFiles || {};
  const footer = [s.navn, s.tlf, s.email].filter(Boolean).join(" · ");
  const letter = textPdf({ title: r.titel ? `${r.sprog === "en" ? "Application" : "Ansøgning"}: ${r.titel}` : r.sprog === "en" ? "Application" : "Ansøgning", sub: [r.virksomhed, A.today()].filter(Boolean).join(" · "), body: r.tekst, footer });
  const out = [{ filename: A.fileName(r.sprog === "en" ? "Application" : "Ansøgning", s.navn), mime: "application/pdf", content_b64: toBase64(letter) }];
  if (r.cvTekst) out.push({ filename: A.fileName("CV", s.navn), mime: "application/pdf", content_b64: toBase64(textPdf({ title: `CV – ${s.navn}`, sub: [s.tlf, s.email, s.adresse, s.linkedin].filter(Boolean).join(" · "), body: r.cvTekst, footer: s.navn })) });
  else if (files.cvPdf) out.push({ filename: files.cvName || A.fileName("CV", s.navn), mime: "application/pdf", content_b64: files.cvPdf });
  else if (s.cv) out.push({ filename: A.fileName("CV", s.navn), mime: "application/pdf", content_b64: toBase64(textPdf({ title: `CV – ${s.navn}`, sub: [s.tlf, s.email, s.adresse, s.linkedin].filter(Boolean).join(" · "), body: s.cv, footer: s.navn })) });
  return out;
}

/** Mailen for en ansøgning (til den fælles mail-skriver eller til automatisk afsendelse). */
export function entryMail(entry) {
  const s = jobSettings(), r = { ...entry, tekst: entry.tekst };
  return { to: [entry.email], subject: entry.emne || A.subjectOf(s, r, entry.type), text: A.mailBody(s, r), attachments: attachments(s, r) };
}

/** Skriv resultatet af en afsendelse i loggen. */
export function recordSent(entry, sent) {
  if (sent?.draft) return addLog({ ...entry, status: "kraever", grund: "Ligger som kladde i din mail – tryk Send dér", kladde: sent.url || "", at: Date.now(), updatedAt: Date.now() });
  // sentAt: så serveren kan genkende virksomhedens svar. updatedAt: så serveren ved, at du har ændret den
  return addLog({ ...entry, status: "sendt", grund: "", dato: A.today(), at: Date.now(), sentAt: new Date().toISOString(), sendAt: "", updatedAt: Date.now() });
}

/** Send en færdig ansøgning (fra loggen eller lige skrevet). auto = jobagentens stående tilladelse (tjekkes af serveren). */
export async function sendEntry(entry, deps = {}, { auto = false } = {}) {
  const E = env(deps);
  if (!entry.email) throw new Error("Der er ingen mailadresse til denne ansøgning");
  if (!isValidEmail(entry.email)) throw new Error(`Mailadressen ${entry.email} er ikke gyldig`);
  const sent = await E.mail.send({ ...entryMail(entry), ...(auto ? { basis: "standing:jobs" } : {}) });
  return recordSent(entry, sent);
}

/** Læs ét opslag/én virksomhed, skriv den personlige ansøgning, og send den, hvis reglerne tillader det. */
async function applyOne(E, s, cand, kind, ctx) {
  let page;
  try { page = await E.page(cand.url, kind === "uopfordret"); } catch (e) { return addLog(A.logEntry({ id: uid(), kind, page: { url: cand.url, title: cand.title }, status: "sprunget", grund: `Siden kunne ikke hentes (${String(e.message || e).slice(0, 80)})` })); }
  if (!page?.text || page.text.length < 150) return addLog(A.logEntry({ id: uid(), kind, page: { url: cand.url, title: cand.title }, status: "sprunget", grund: "Siden havde ingen brugbar tekst" }));
  if (!page.emails?.length) page.emails = A.findEmails(page.text);
  let r;
  try { r = A.normalizeApply(await askJson(E, A.applyMessages({ s, page, kind }), 1700), { page }); }
  catch (e) { return addLog(A.logEntry({ id: uid(), kind, page, status: "kraever", grund: `AI'en svarede ikke (${String(e.message || e).slice(0, 80)}) – prøv igen om lidt` })); }
  if (!r.email && kind === "uopfordret") r.email = A.bestEmail(page.emails || []);
  if (A.alreadyApplied(jobLog(), { url: page.url, virksomhed: r.virksomhed, titel: r.titel, type: kind })) return null;
  const d = A.decide(s, r, { mailOk: ctx.mailOk, left: ctx.left });
  const entry = A.logEntry({ id: uid(), kind, page, r, status: d.status === "send" ? "klar" : d.status, grund: d.grund });
  if (d.status !== "send") return addLog(entry);
  if (!ctx.autoOk) return addLog({ ...entry, status: "klar", grund: "Klar – giv Jarvis lov til at sende selv under Jobsøgning, eller tryk Send" });
  try { const sent = await sendEntry(entry, ctx.deps, { auto: true }); ctx.left--; return sent; }
  catch (e) { return addLog({ ...entry, status: "klar", grund: `Mailen kunne ikke sendes: ${String(e.message || e).slice(0, 120)}` }); }
}

/** Hele turen: find stillinger (og evt. virksomheder), skriv og send – højst så mange som dagens maksimum tillader. */
export async function runAgent(deps = {}, { antal = 0, q = "" } = {}) {
  const E = env(deps), s = jobSettings();
  if (q) s.stillinger = [String(q).slice(0, 80), ...s.stillinger.filter((x) => A.norm(x) !== A.norm(q))];
  const miss = A.missing(s);
  if (miss.length) return { ok: false, openPage: "job", text: `Udfyld først ${miss.join(", ")} under Jobsøgning – så går jeg i gang.` };
  if (!s.aktiv) return { ok: false, openPage: "job", text: "Jobagenten er sat på pause under Jobsøgning." };
  if (!E.connected()) return { ok: false, text: OFFLINE };
  const want = Math.max(1, Math.min(+antal || s.max, s.max));
  E.status("Jobagenten søger, læser opslag, undersøger virksomhederne og skriver …");
  let srv;
  try { srv = await viaServer(E, "/api/jobagent/run", { antal: want, q: q ? String(q).slice(0, 80) : "", settings: state.settings.jobsoeg || {} }); }
  catch (e) { E.status(""); return { ok: false, text: e?.message || String(e) }; }
  if (srv) {
    E.status("");
    const done = (srv.entries || []).filter((x) => x && x.id);
    done.forEach(addLog);
    if (srv.forslag?.length) { state.settings.jobsoeg = { ...(state.settings.jobsoeg || {}), forslag: srv.forslag }; save("settings"); }
    if (!done.length) return { ok: true, openPage: "job", text: srv.forslag?.length
      ? `Jeg fandt ingen nye opslag. Ud fra dit CV kunne du også søge: ${srv.forslag.join(", ")}${srv.hvorfor ? ` (${srv.hvorfor})` : ""}. Tilføj dem under Jobsøgning med ét tryk.`
      : "Jeg fandt ingen nye opslag, du ikke allerede har søgt eller fravalgt. Prøv flere stillinger eller et større område under Jobsøgning." };
    return { ok: true, text: summary(done), html: logHtml(done) };
  }
  const ctx = { mailOk: await mailReady(E), autoOk: s.auto ? await autoAllowed(E) : false, left: A.remaining(s, jobLog()), deps };
  const results = [];
  E.status("Søger efter stillinger …");
  const jobs = A.candidates((await searchMany(E, A.jobQueries(s))).sources, { s, log: jobLog() });
  for (const c of jobs) {
    if (results.filter((x) => x && x.status !== "sprunget").length >= want) break;
    E.status(`Læser ${c.title || c.url} …`);
    results.push(await applyOne(E, s, c, "job", ctx));
  }
  if (s.uopfordret && results.filter((x) => x && x.status !== "sprunget").length < want) {
    E.status("Finder virksomheder til uopfordrede ansøgninger …");
    const comps = A.candidates((await searchMany(E, A.companyQueries(s))).sources, { s, log: jobLog(), kind: "uopfordret" });
    for (const c of comps) {
      if (results.filter((x) => x && x.status !== "sprunget").length >= want) break;
      E.status(`Skriver til ${c.title || c.url} …`);
      results.push(await applyOne(E, s, c, "uopfordret", ctx));
    }
  }
  E.status("");
  const done = results.filter(Boolean);
  if (!done.length) return { ok: true, openPage: "job", text: jobs.length ? "Jeg fandt kun stillinger, du allerede har søgt eller har fravalgt. Prøv flere stillinger eller byer under Jobsøgning." : "Jeg fandt ingen nye opslag lige nu. Prøv flere stillinger eller et større område under Jobsøgning." };
  return { ok: true, openPage: undefined, text: summary(done, { mailOk: ctx.mailOk }), html: logHtml(done) };
}

/** Én bestemt stilling eller virksomhed (link). */
export async function applyUrl(deps = {}, { url = "", type = "job" } = {}) {
  const E = env(deps), s = jobSettings();
  const u = A.safeUrl(String(url).trim());
  if (!u) return { ok: false, text: "Send mig linket (https://…) til opslaget eller virksomhedens hjemmeside." };
  const miss = A.missing(s).filter((m) => m !== "stillinger");
  if (miss.length) return { ok: false, openPage: "job", text: `Udfyld først ${miss.join(", ")} under Jobsøgning.` };
  if (!E.connected()) return { ok: false, text: OFFLINE };
  E.status("Læser opslaget, undersøger virksomheden og skriver ansøgningen …");
  let e, srv;
  try { srv = await viaServer(E, "/api/jobagent/apply", { url: u, type: type === "uopfordret" ? "uopfordret" : "job", settings: state.settings.jobsoeg || {} }, 200000); }
  catch (err) { E.status(""); return { ok: false, text: err?.message || String(err) }; }
  if (srv) { e = srv.entry || null; if (e) addLog(e); }
  else {
  const ctx = { mailOk: await mailReady(E), autoOk: s.auto ? await autoAllowed(E) : false, left: A.remaining(s, jobLog()), deps };
  e = await applyOne(E, { ...s, minMatch: 0 }, { url: u, title: "" }, type === "uopfordret" ? "uopfordret" : "job", ctx);
  }
  E.status("");
  if (!e) return { ok: true, text: "Den har du allerede søgt.", openPage: "job" };
  const head = { sendt: `Sendt til ${e.email}`, planlagt: `Sendes ${A.whenText(e.sendAt)} til ${e.email}`, klar: "Ansøgningen er klar", kraever: "Ansøgningen er klar – men kræver dig", sprunget: "Ikke søgt" }[e.status] || A.STATUS[e.status];
  return { ok: e.status !== "sprunget", text: `${head}${e.grund ? ": " + e.grund : ""}`, html: logHtml([e], { open: true }) };
}

export async function market(deps = {}, { q = "" } = {}) {
  const E = env(deps), s = jobSettings();
  if (!q && !s.stillinger.length) return { ok: false, text: "Hvilket fag eller hvilken stilling skal jeg undersøge?" };
  if (!E.connected()) return { ok: false, text: OFFLINE };
  E.status("Undersøger jobmarkedet …");
  const { sources, answers } = await searchMany(E, A.marketQueries(q, s));
  const list = [...answers.map((a) => ({ title: "Sammenfatning fra websøgning", url: "", snippet: a })), ...A.candidates(sources, { s: { fravalg: [] }, kind: "marked" })].slice(0, 14);
  if (!list.length) { E.status(""); return { ok: false, text: "Søgningen gav ingen resultater lige nu – prøv igen om lidt." }; }
  const answer = await E.generate(A.marketMessages({ q, s, sources: list }), { temperature: 0.3, max_tokens: 1100 });
  E.status("");
  const links = list.filter((x) => x.url).slice(0, 8);
  return { ok: true, text: `Jobmarkedet for ${q || s.stillinger.join(", ")}`, html: `<div class="jura-card">${md(String(answer || "").trim())}${links.length ? `<details class="jura-kilder"><summary>Kilder</summary><ol>${links.map((l) => `<li><a href="${esc(l.url)}" target="_blank" rel="noopener">${esc(l.title || l.url)}</a></li>`).join("")}</ol></details>` : ""}</div>` };
}

export async function find(deps = {}, { q = "", uopfordret = false } = {}) {
  const E = env(deps), s = jobSettings();
  if (q) s.stillinger = [String(q).slice(0, 80)];
  if (!s.stillinger.length) return { ok: false, openPage: "job", text: "Hvilke stillinger skal jeg finde? Skriv dem her eller under Jobsøgning." };
  if (!E.connected()) return { ok: false, text: OFFLINE };
  E.status("Søger …");
  const kind = uopfordret ? "uopfordret" : "job";
  const list = A.candidates((await searchMany(E, uopfordret ? A.companyQueries(s, 4) : A.jobQueries(s, 8))).sources, { s, log: jobLog(), kind }).slice(0, 12);
  E.status("");
  if (!list.length) return { ok: true, text: "Ingen nye fund lige nu." };
  return { ok: true, text: `${list.length} ${uopfordret ? "virksomheder" : "opslag"} – skriv "søg dem" eller "send ansøgning til nr. 2", så skriver jeg personlige ansøgninger.`,
    html: `<div class="jura-card"><ol class="job-list">${list.map((c) => `<li><a href="${esc(c.url)}" target="_blank" rel="noopener"><b>${esc(c.title || c.url)}</b></a><br><span class="muted">${esc(c.snippet.slice(0, 180))}</span><br><small class="muted">${esc(c.url)}</small></li>`).join("")}</ol></div>` };
}

/** Ansøgning til alt muligt andet (fond, uddannelse, bolig, kommune …) – gemmes som dokument, brugeren sender selv. */
export async function writeAny(deps = {}, a = {}) {
  const E = env(deps), s = jobSettings();
  const type = A.APP_TYPES[a.type] ? a.type : "andet";
  const brief = String(a.brief || deps.userText || "").trim();
  if (brief.length < 8 && !a.url) return { ok: false, text: "Hvad skal du søge, og hvem skal ansøgningen til?" };
  let page = null;
  const u = A.safeUrl(a.url);
  if (u && E.connected()) { try { page = await E.page(u, false); } catch {} }
  E.status("Skriver ansøgningen …");
  const j = await askJson(E, A.generalMessages({ type, modtager: a.modtager || "", brief, s, page }), 1800);
  E.status("");
  const tekst = String(j.ansoegning || "").trim();
  if (tekst.length < 120) return { ok: false, text: "Ansøgningen blev ikke færdig – prøv igen om lidt." };
  const { normalizeDoc } = await import("./docs.js");
  const D = await import("./docs-ui.js");
  const tjek = A.APP_TYPES[type] && Array.isArray(j.tjekliste) ? j.tjekliste.map(String).filter(Boolean).slice(0, 8) : [];
  const doc = D.saveDoc(normalizeDoc({ title: j.titel || `${A.APP_TYPES[type]}${a.modtager ? " – " + a.modtager : ""}`, subtitle: a.modtager || "", folder: "Ansøgninger",
    meta: { Type: A.APP_TYPES[type], ...(a.modtager ? { Modtager: a.modtager } : {}), ...(j.emne ? { Emne: j.emne } : {}) },
    sections: [{ kind: "text", title: "", md: tekst }, ...(tjek.length ? [{ kind: "list", title: "Husk", items: tjek }] : [])] }, { type: "ansoegning" }));
  const missing = (tekst.match(/\[udfyld[^\]]*\]/g) || []).length;
  return { ok: true, doc: doc.id, text: `${doc.title} er klar i mappen “Ansøgninger”.${missing ? ` Udfyld ${missing} sted${missing > 1 ? "er" : ""} markeret [udfyld …], før du sender.` : ""}` };
}

const nl = (t) => esc(t).replace(/\n/g, "<br>");
/** Jarvis' egne overvejelser om en ansøgning (vinkel, styrker, mangler, selvkontrol). */
function thoughtsHtml(n = {}) {
  if (!n || typeof n !== "object" || !(n.vinkel || n.styrker?.length || n.mangler?.length || n.kvalitet != null)) return "";
  const li = (a) => a.map((x) => `<li>${esc(x)}</li>`).join("");
  return `<div class="job-think"><b>Sådan tænkte jeg</b>${n.vinkel ? `<p>${esc(n.vinkel)}</p>` : ""}
    ${n.styrker?.length ? `<p class="muted">Det, der matcher:</p><ul>${li(n.styrker)}</ul>` : ""}${n.mangler?.length ? `<p class="muted">Det, du ikke dækker:</p><ul>${li(n.mangler)}</ul>` : ""}
    ${n.kvalitet != null ? `<p class="muted">Selvkontrol: ${esc(n.kvalitet)}/100${n.rettet ? " · rettet én gang" : ""}${n.fakta ? ` · påstande mod CV: ${esc({ ok: "alle har belæg", tjek: "se efter" }[n.fakta] || n.fakta)}` : ""}${n.hjemmeside ? ` · <a href="${esc(n.hjemmeside)}" target="_blank" rel="noopener">virksomhedens side</a> læst` : ""}</p>` : ""}
    ${n.tjek?.length ? `<p class="muted">Kunne stadig blive bedre: ${esc(n.tjek.join(" · "))}</p>` : ""}</div>`;
}
export function logHtml(list, { open = false, link = true } = {}) {
  if (!list.length) return "";
  const badge = (st) => `<span class="job-st job-${esc(st)}">${esc(A.STATUS[st] || st)}</span>`;
  return `<div class="jura-card job-log">${list.map((e) => `<details${open ? " open" : ""}><summary>${badge(e.status)} <b>${esc(e.titel || "Stilling")}</b>${e.virksomhed ? ` · ${esc(e.virksomhed)}` : ""}${e.match != null ? ` · <span class="muted">${e.match}/100</span>` : ""}${e.status === "planlagt" && e.sendAt ? ` · <span class="muted">${esc(A.whenText(e.sendAt))}</span>` : ""}</summary>
    ${e.svar?.emne ? `<p><b>Svar:</b> ${esc(e.svar.emne)}${e.svar.fra ? ` <span class="muted">fra ${esc(e.svar.fra)}</span>` : ""}</p>` : ""}
    ${e.grund ? `<p class="muted">${esc(e.grund)}</p>` : ""}${e.email ? `<p>Til: ${esc(e.email)}${e.kontaktperson ? ` (${esc(e.kontaktperson)})` : ""}${e.sted ? ` · ${esc(e.sted)}` : ""}${e.frist ? ` · frist ${esc(e.frist)}` : ""}</p>` : ""}${e.opfoelgning ? `<p class="muted">Opfølgning sendt ${esc(A.whenText(e.opfoelgning))}</p>` : ""}
    ${e.url ? `<p><a href="${esc(e.url)}" target="_blank" rel="noopener">Åbn ${e.type === "uopfordret" ? "virksomheden" : "opslaget"}</a></p>` : ""}
    ${e.kvittering && e.status === "sendt" ? `<p class="muted">Virksomheden har kvitteret for, at den er modtaget.</p>` : ""}
    ${thoughtsHtml(e.noter)}
    ${e.tekst ? `<div class="job-text">${nl(e.tekst)}</div>` : ""}
    ${e.svarudkast ? `<p class="muted">✉ Jeg har lagt et svarudkast i din mail – læs det igennem og tryk Send dér.</p>` : ""}
    ${e.kalender ? `<p class="muted">📅 Samtalen ligger i din kalender ${esc(A.whenText(e.kalender))}.</p>` : ""}
    ${e.noter?.oplyst?.length ? `<p class="muted">Oplyst fordi opslaget bad om det: ${esc(e.noter.oplyst.join(", "))}</p>` : ""}
    ${e.forberedelse ? `<details class="job-cv job-prep"${e.status === "samtale" ? " open" : ""}><summary>Forbered samtalen</summary><div class="job-text">${md(e.forberedelse)}</div></details>` : ""}
    ${e.cvTekst ? `<details class="job-cv"><summary>CV tilpasset til dette job</summary><div class="job-text">${nl(e.cvTekst)}</div></details>` : ""}</details>`).join("")}${link ? `<p><button class="btn ghost" data-go-page="job">Se alle under Jobsøgning</button></p>` : ""}</div>`;
}

/** Appen er åben: bed serveren sende det planlagte nu, tjekke svar og følge op (ellers sker det ved næste hjerteslag). */
export async function jobTick(deps = {}) {
  const E = env(deps);
  if (!E.connected() || !E.server) return null;
  try {
    const r = await E.server("/api/jobagent/tick", {}, 60000);
    (r?.changed || []).forEach(addLog);
    return r;
  } catch { return null; }
}

/** Forbered en samtale: brug den gemte forberedelse eller bed serveren lave én. */
export async function interview(deps = {}, { id = "", virksomhed = "" } = {}) {
  const E = env(deps), log = jobLog();
  const v = A.norm(virksomhed);
  const e = log.find((x) => x.id === id) || (v && log.find((x) => A.norm(x.virksomhed).includes(v) && A.SENT_LIKE.includes(x.status)))
    || log.find((x) => x.status === "samtale");
  if (!e) return { ok: false, text: "Hvilken samtale skal jeg forberede dig til? Skriv virksomhedens navn." };
  if (!e.forberedelse) {
    if (!E.connected() || !E.server) return { ok: false, text: OFFLINE };
    E.status(`Forbereder samtalen hos ${e.virksomhed || "virksomheden"} …`);
    try { const r = await E.server("/api/jobagent/prep", { id: e.id }, 120000); if (r?.entry) addLog(r.entry); }
    catch (err) { E.status(""); return { ok: false, text: err?.message || String(err) }; }
    E.status("");
  }
  const cur = jobLog().find((x) => x.id === e.id) || e;
  return { ok: !!cur.forberedelse, text: cur.forberedelse ? `Forberedelse til samtalen hos ${cur.virksomhed || "virksomheden"}` : "Forberedelsen blev ikke færdig – prøv igen om lidt.",
    html: cur.forberedelse ? `<div class="jura-card">${md(cur.forberedelse)}</div>` : "" };
}

/** Hvad virker? Svarprocent og den læring, jobagenten bruger i nye ansøgninger. */
export async function insight(deps = {}) {
  const E = env(deps), sum = A.logSummary(jobLog());
  let laering = "";
  if (E.connected() && E.get) { try { laering = (await E.get("/api/jobagent/indsigt"))?.laering || ""; } catch {} }
  const rate = sum.sendt ? Math.round((sum.samtale / sum.sendt) * 100) : 0;
  return { ok: true, text: `${sum.sendt} sendt · ${sum.svar} svar · ${sum.samtale} samtaler (${rate} %)`,
    html: `<div class="jura-card">${laering ? md(laering.replace(/^Erfaring fra brugerens/, "Erfaring fra dine")) : `<p class="muted">Jeg lærer, når der er sendt mindst 3 ansøgninger, og der er gået 10 dage – eller der er kommet svar.</p>`}</div>` };
}

/** Læs et CV (PDF/Word) på serveren → ryddet tekst, kontaktoplysninger og forslag til stillinger. */
export async function readCv(filename, b64, deps = {}) {
  const E = env(deps);
  if (!E.connected() || !E.server) throw new Error(OFFLINE);
  return E.server("/api/jobagent/cv", { filename, content_b64: b64 }, 90000);
}

/** Udfyld tomme felter fra et læst CV (overskriver aldrig det, brugeren selv har skrevet – undtagen med replace). Ren funktion. */
export function mergeCv(raw = {}, r = {}, { replace = false } = {}) {
  const out = { ...raw };
  for (const k of ["navn", "email", "tlf", "adresse", "linkedin", "koerekort"]) if (r[k] && !String(out[k] || "").trim()) out[k] = r[k];
  if (r.cv && (replace || String(out.cv || "").trim().length < 80)) out.cv = r.cv;
  if (r.niveau && !out.niveau) out.niveau = r.niveau;
  const have = new Set([...(out.stillinger || []), ...(out.forslag || [])].map((x) => A.norm(x)));
  if (r.stillinger?.length) out.forslag = [...(out.forslag || []), ...r.stillinger.filter((x) => !have.has(A.norm(x)))].slice(0, 6);
  return out;
}

/** Stop en planlagt ansøgning. Serveren afgør det under lås, for den kan være ved at sende i samme øjeblik.
 *  → { stoppet, entry }. Kaster, hvis serveren ikke kan nås – så er den IKKE stoppet. */
export async function stopPlanned(id, deps = {}) {
  const e = jobLog().find((x) => x.id === id);
  if (!e || e.status !== "planlagt") return { stoppet: false, entry: e };
  const E = env(deps);
  if (!E.connected()) throw new Error("Jeg kan ikke nå serveren, så ansøgningen er ikke stoppet. Prøv igen, når du har net.");
  const r = await E.server("/api/jobagent/stop", { id }, 30000);
  if (r?.entry) addLog(r.entry);
  return r;
}

/** Chat-værktøjerne. */
export async function runJob(a, deps = {}) {
  switch (a.tool) {
    case "job_settings": return { ok: true, openPage: "job", text: "Her styrer du jobsøgningen: stillinger, områder, antal pr. dag, fravalg, CV, om jeg må sende selv, kører selv hver morgen, tilpasser CV'et og følger op." };
    case "job_market": return market(deps, { q: a.q || a.fag || "" });
    case "job_find": return find(deps, { q: a.q || "", uopfordret: a.uopfordret === true });
    case "job_apply": return applyUrl(deps, { url: a.url || "", type: a.type });
    case "jobagent_run": return runAgent(deps, { antal: +a.antal || 0, q: a.q || "" });
    case "ansog_write": return writeAny(deps, a);
    case "job_interview": return interview(deps, { id: a.id || "", virksomhed: a.virksomhed || a.q || "" });
    case "job_insight": return insight(deps);
    case "job_log": {
      const st = A.STATUS[a.status] ? a.status : "";
      const list = jobLog().filter((x) => !st || x.status === st).slice(0, 15);
      const sum = A.logSummary(jobLog());
      const next = A.planned(jobLog())[0];
      return { ok: true, openPage: list.length ? undefined : "job", text: `${sum.sendt} sendt (${sum.idag} i dag) · ${sum.planlagt} planlagt${next ? ` (næste ${A.whenText(next.sendAt)})` : ""} · ${sum.samtale} samtaler · ${sum.klar} klar · ${sum.kraever} kræver dig`, html: logHtml(list) };
    }
  }
  return null;
}
