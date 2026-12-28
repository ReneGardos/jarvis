// Stabschefen på skærmen: siden #stab, kortene i chatten og knapperne på dem. Teksterne og HTML'en ligger i stab.js.
import { esc, toast } from "./core.js";
import { api, isConnected } from "./account.js";
import { anbefalingerHtml, FANER, faerdighedHtml, oekonomiHtml, oekonomiTekst, opslagHtml, planHtml, planTekst, overblikHtml, overblikTekst, rapportHtml, reglerHtml, tid, udkastHtml } from "./stab.js";
import { hjemHtml, HJEM_NYT, koebHtml, laegPaa } from "./hjem.js";
import { aendretHtml, briefTekst, familieHtml, skiftAflyst, tilfoejAktivitet } from "./stab-fam.js";
import { save, state } from "./core.js";
import { snack } from "./widget-ui.js";
import { arbejdeHtml, flytTil, friskNu, lukHtml, lukTekst, nuHtml, nuTekst, raadHtml, sigt, tilfoejVent, ur, venterHtml } from "./stab-nu.js";

const P = "/api/personal";
const S = { fane: "overblik", root: null, go: null, o: null, q: "", node: "", periode: "dag", dage: 1, ret: null, nu: null, nuAt: 0, luk: null, fra: new Set(), tid: 0, min: {}, skip: new Set(), en: false };
const post = (p, body = {}, timeoutMs = 90000) => api(P + p, { method: "POST", body, timeoutMs });
const fejl = (e) => (e?.status === 404 && /not found/i.test(e.message || "") ? "Serveren er ikke opdateret til Stabschefen endnu." : e?.message || "Det lykkedes ikke. Prøv igen.");
/** Åbn siden på en bestemt fane. */
export const visFane = (f) => { if (FANER.some(([id]) => id === f)) S.fane = f; };

// ---------------- Chatten ----------------
/** Værktøjerne stab_*. deps.api har get og post (samme som de andre værktøjer). */
export async function koerStab(a, deps) {
  if (a.tool === "stab_indkoeb") { const l = (state.settings.hjem ||= []), nye = a.tilfoej ? laegPaa(l, String(a.tilfoej)) : []; if (nye.length) save("settings"); const n = l.filter((x) => x.type === "indkoeb" && !x.done).length; return { ok: true, lead: nye.length ? `Skrevet på: ${nye.join(", ")}.` : a.tilfoej ? "Det står der allerede." : "", text: nye.length ? `Skrevet på: ${nye.join(", ")}.` : `Der er ${n} ting på listen.`, html: `<div class="st" data-hjem>${koebHtml(l)}</div>` }; }
  if (a.tool === "stab_familie") {
    const l = (state.settings.hjem ||= []), x = a.hvem ? tilfoejAktivitet(l, a) : null; if (x) save("settings");
    const text = x ? `${x.navn}: ${x.hvad} står nu i familiens uge.${x.koer ? " Planen holder tiden fri." : ""}` : "";
    return { ok: true, lead: text, text: text || "Familiens uge", html: `<div class="st" data-hjem="familie">${familieHtml(l)}</div>` };
  }
  if (a.tool === "stab_venter") {
    const l = (state.settings.hjem ||= []), x = a.hvem ? tilfoejVent(l, a) : null; if (x) save("settings"); const n = l.filter((y) => y.type === "venter" && !y.done).length;
    const text = x ? `Jeg holder øje med ${x.navn} og minder dig om det ${new Date(`${x.dato}T12:00`).toLocaleDateString("da-DK", { day: "numeric", month: "long" })}.` : n ? `Du venter på ${n} ${n === 1 ? "svar" : "svar"}.` : "Du har ikke skrevet, at du venter på nogen.";
    return { ok: true, lead: text, text, html: `<div class="st" data-hjem="venter">${venterHtml(l)}</div>` };
  }
  const get = (p) => deps.api.get(P + p), send = (p, b) => deps.api.post(P + p, b);
  switch (a.tool) {
    case "stab_overblik": { const o = await send("/refresh", {}); return { ok: true, lead: overblikTekst(o, a.kun), text: overblikTekst(o, a.kun), html: `<div class="st">${anbefalingerHtml(o.recommendations, { kun: a.kun || "", max: 6 })}${o.missing?.length ? `<p class="st-n">Ikke med lige nu: ${esc(o.missing.join(" og "))}.</p>` : ""}</div>`, openPage: "stab" }; }
    case "stab_nu": { const v = friskNu(await get(`/now${+a.minutter ? `?minutes=${+a.minutter}` : ""}`), state.tasks); return { ok: true, lead: "", text: nuTekst(v), html: `<div class="st">${nuHtml(v, state.tasks)}</div>`, openPage: "stab" }; }
    case "stab_brief": { const [v, o] = await Promise.all([get("/now"), get("/overview")]), t = briefTekst(friskNu(v, state.tasks), o); if (!deps.stemme) laes(t); return { ok: true, lead: "", text: t, html: `<div class="st"><p>${esc(t)}</p><div class="st-a"><button class="btn sub sm" type="button" data-stab="laes" data-hvad="kort">Læs op</button></div></div>`, openPage: "stab" }; }
    case "stab_aendret": { const r = await get(`/documents/changes?q=${encodeURIComponent(String(a.q || "").slice(0, 120))}`); return { ok: true, lead: "", text: r.text, html: aendretHtml(r) }; }
    case "stab_luk": { const c = await get("/close"); return { ok: true, lead: "", text: lukTekst(c), html: `<div class="st">${lukHtml(c, state.tasks)}</div>`, openPage: "stab" }; }
    case "stab_raad": { const r = await get(`/finance/afford?amount=${encodeURIComponent(+a.beloeb || 0)}&date=${encodeURIComponent(a.dato || "")}`); return { ok: true, lead: "", text: r.tekst, html: raadHtml(r) }; }
    case "stab_plan": { const p = await get(`/plan?days=${Math.max(1, Math.min(7, +a.dage || 1))}`); S.plan = p; if (a.hoejt && !deps.stemme) laes(planTekst(p)); return { ok: true, lead: "", text: planTekst(p), html: planHtml(p, { kort: true }), openPage: "stab" }; }
    case "stab_oekonomi": { const o = await get("/finance"); return { ok: true, lead: oekonomiTekst(o), text: oekonomiTekst(o), html: oekonomiHtml(o) }; }
    case "stab_rapport": { const r = await get(`/report?kind=${{ uge: "uge", maaned: "maaned", måned: "maaned" }[a.periode] || "dag"}`); return { ok: true, lead: "", text: r.text, html: rapportHtml(r) }; }
    case "stab_slaaop": { const c = await get(`/context?q=${encodeURIComponent(String(a.q || "").slice(0, 120))}`); return { ok: true, lead: "", text: c.text, html: opslagHtml(c) }; }
    case "stab_laer": { const u = await send("/skills/draft", { text: String(a.tekst || "").slice(0, 3000) }); return { ok: true, lead: "Er det rigtigt forstået?", text: `Udkast til færdigheden ${u.navn}: ${u.definition.trin.join(", ")}`, html: udkastHtml(u) }; }
    default: return null;
  }
}

/** Læs op med den stemme, appen allerede bruger. Er tale-siden åben, læser den selv svaret, og så siges det ikke to gange. */
let taler = false;
async function laes(t) {
  if (!t || document.body?.dataset.tab === "voice") return; const A = await import("./app.js");
  if (taler) { A.stopSpeaking(); taler = false; return; }
  taler = true; const u = A.speakText(t), slut = () => { taler = false; }; if (u) { u.onend = slut; u.onerror = slut; } setTimeout(slut, 90000);
}
// ---------------- Knapperne (virker både på siden og på kort i gamle samtaler) ----------------
const SVAR = { snooze: "Lagt til i morgen", done: "Klaret", reject: "Så hører du ikke mere om det, medmindre det ændrer sig" };
/** Start opgaven uden at vente på den. Lukkes appen, tager hjerteslaget den. */
const start = (jid) => { if (jid) return api(`/api/jobs/${jid}/run`, { method: "POST", body: {}, timeoutMs: 280000 }).then((j) => { toast(j.status === "waiting_approval" ? "Jarvis er klar og venter på dit ja" : j.status === "succeeded" ? "Jarvis er færdig" : "Jarvis blev ikke færdig. Se hvorfor under Live."); if (S.root?.isConnected) tegn(); }).catch(() => {}); };
async function svar(kort, what) {
  const id = +kort.dataset.rid, note = kort.querySelector("[data-note]")?.value || "", agent = kort.querySelector("[data-agent]")?.value || "";
  const r = await post(`/recommendations/${id}`, { what, note, agent });
  const liste = kort.parentElement, plads = kort.nextSibling;
  const vaek = () => { kort.remove(); if (liste && !liste.querySelector(".st-r")) liste.innerHTML = `<p class="st-tom">Der er ikke mere lige nu.</p>`; else { const n = liste?.querySelector(".st-r"); if (n && !liste.querySelector(".st-r[open]")) n.open = true; } };
  if (what === "accept") {
    kort.querySelector(".st-b").innerHTML = `<p>Sat i gang. Du får besked, når der er noget at se på.</p><div class="st-a"><button class="btn sub sm" type="button" data-stab="aabn" data-go="live">Følg med</button></div>`;
    kort.classList.add("er-i-gang"); if (S.en) enAdGangen(); return start(r.job_id);
  }
  vaek(); if (S.en) enAdGangen();
  snack(SVAR[what], [["Fortryd", async () => { try { await post(`/recommendations/${id}`, { what: "open" }); if (S.root?.isConnected) return tegn(); if (liste) { liste.querySelector(".st-tom")?.remove(); liste.insertBefore(kort, plads?.parentNode === liste ? plads : null); } } catch (e) { toast(fejl(e)); } }]]);
}
/** Ét sted for alle klik. app.js kalder den, så knapperne også virker i samtaler fra i går. */
export async function klik(b, go) {
  const k = b.dataset.stab, kort = b.closest("[data-rid]"), f = b.closest("[data-sid]"), sid = f && +f.dataset.sid;
  if (b.disabled) return; if (k === "aabn") return go(b.dataset.go);
  b.disabled = true;
  try {
    if (["accept", "snooze", "done", "reject"].includes(k)) return await svar(kort, k);
    if (k.startsWith("nu")) return await nuKlik(b, k, go);
    if (k === "laes") return await laes(b.dataset.hvad === "plan" ? planTekst(S.plan || { blocks: [], unplaced: [] }) : b.dataset.hvad === "kort" ? b.closest(".st").querySelector("p").textContent : briefTekst(friskNu(S.nu || {}, state.tasks, S.fra), S.o || {}));
    if (k === "en") { S.en = !S.en; return enAdGangen(); }
    if (k === "sag") { const ids = b.dataset.ids.split(",").map(Number), r = await post("/case", { ids }); toast("Jarvis skriver ét samlet udkast"); start(r.job_id); const s = b.closest("[data-sag]"); if (S.root?.isConnected) return await tegn(); s?.remove(); return; }
    if (k === "omlaeg") { const fra = [...b.closest("[data-plan]").querySelectorAll("[data-blok]:not(:checked)")]; if (!fra.length) return toast("Fjern hakket ved det, der skal vente"); fra.forEach((x) => S.skip.add(x.dataset.id)); return await tegn(); }
    if (k === "alt") {
      const r = await post("/prepare", { ids: b.dataset.ids.split(",").map(Number) }); toast(r.jobs.length ? `${r.jobs.length} ting er sat i gang` : "Der var ikke noget at gøre klar");
      (async () => { for (const j of r.jobs) await start(j.job_id); })(); return await tegn();   // én ad gangen: den gratis AI har et loft pr. minut
    }
    if (k === "kalender") {
      const bl = [...b.closest("[data-plan]").querySelectorAll("[data-blok]:checked")].map((x) => ({ title: x.dataset.titel, start: x.dataset.fra, end: x.dataset.til })); if (!bl.length) return toast("Vælg mindst én ting");
      const r = await post("/plan/commit", { blocks: bl.slice(0, 20) }); toast(r.added ? `${r.added} ting er lagt i ${r.calendar}` : "Det står allerede i kalenderen"); b.textContent = "Lagt i kalenderen"; return S.root?.isConnected ? await tegn() : undefined;
    }
    if (k === "glem") { await api(`${P}/settings`, { method: "PUT", body: { learn_reset: true } }); toast("Glemt. Alt vises igen ved næste gennemgang."); return await tegn(); }
    if (k === "node") { S.node = b.dataset.node; S.fane = "opslag"; return S.root?.isConnected ? await tegn() : go("stab"); }
    if (k === "skil") { await post("/context/unlink", { link: b.dataset.link }); const li = b.closest("li"); li.hidden = true; return snack("De to hører ikke længere sammen", [["Fortryd", async () => { await post("/context/unlink", { link: b.dataset.link, undo: true }); li.hidden = false; }]]); }
    if (k === "gem") {
      const u = JSON.parse(b.closest("[data-udkast]").dataset.udkast); await post("/skills", { navn: u.navn, beskrivelse: u.beskrivelse || "", definition: u.definition });
      visFane("laert"); toast("Gemt som kladde. Prøv den nu."); return S.root?.isConnected ? await tegn() : go("stab");
    }
    if (k === "proev" || k === "koer") {
      let data = null; const d = (S.skills || []).find((x) => x.id === sid)?.definition, ev = d?.naar?.haendelse;
      if (ev && ev !== "manuel") { const t = prompt(`Skriv et eksempel, der skal prøves på (${d.ind.join(", ")})`); if (t == null) return; data = { eksempel: t.slice(0, 2000) }; }
      const r = await post(`/skills/${sid}/run`, { test: k === "proev", data }); toast(k === "proev" ? "Prøver den. Det tager op til et par minutter." : "Sat i gang"); start(r.job_id); return void (await tegn());
    }
    if (k === "til" || k === "pause") { await api(`${P}/skills/${sid}`, { method: "PATCH", body: { status: k === "til" ? "active" : "paused" } }); toast(k === "til" ? "Slået til" : "Sat på pause"); return await tegn(); }
    if (k === "slet") { if (!confirm("Slet færdigheden og dens historik? Det kan ikke fortrydes.")) return; await api(`${P}/skills/${sid}`, { method: "DELETE" }); return await tegn(); }
    if (k === "ret") { S.ret = (S.skills || []).find((x) => x.id === sid); return await tegn(); }
  } catch (e) { toast(fejl(e)); } finally { b.disabled = false; }
}

// ---------------- Lige nu ----------------
const nuTegn = () => document.querySelectorAll("[data-nu]").forEach((r) => { if (S.nu) r.outerHTML = nuHtml(friskNu(S.nu, state.tasks, S.fra), state.tasks); });
async function hentNu() {
  const m = S.tid, v = await api(`${P}/now${m ? `?minutes=${m}` : ""}`, { timeoutMs: 30000 }); if (m !== S.tid) return; S.nu = v; S.nuAt = Date.now();
  const u = S.root?.querySelector("#stNu"); if (u && !u.firstElementChild) u.innerHTML = nuHtml(friskNu(v, state.tasks, S.fra), state.tasks); else nuTegn();
}
/** Start måler tiden. Klaret gemmer, hvor længe det tog, og det bruges næste gang noget lignende skal planlægges. */
async function nuKlik(b, k, go) {
  if (k === "nutid") { S.tid = +b.dataset.min; S.fra.clear(); return await hentNu(); }
  if (k === "nuluk") { const c = await api(`${P}/close`, { timeoutMs: 30000 }), r = b.closest("[data-nu]"); r.outerHTML = lukHtml(c, state.tasks); return; }
  if (k === "nufix" || k === "nuflyt") {
    const luk = b.closest("[data-luk]"), m = k === "nufix" ? S.nu?.fix?.moves || [] : [...luk.querySelectorAll("[data-flyt]:checked")].map((x) => ({ id: x.dataset.flyt, to: x.closest("li").querySelector("[type=date]").value }));
    const foer = flytTil(state.tasks, m); if (!foer.length) return toast(m.length ? "Opgaverne er ikke hentet til den her enhed endnu. Synkronisér, og prøv igen." : "Vælg mindst én ting");
    save("tasks"); const igen = async () => { await synk(); await hentNu(); };
    snack(`${foer.length} ${foer.length === 1 ? "opgave" : "opgaver"} er flyttet`, [["Fortryd", async () => { foer.forEach(([t, due]) => { t.due = due; t.updatedAt = Date.now(); }); save("tasks"); await igen(); }]]);
    if (luk) luk.innerHTML = `<h3>Dagen er lukket</h3><p class="st-hl">Det, der ikke blev nået, har fået en ny dag.</p>`; else { S.nu = { ...S.nu, fix: null, short: null }; nuTegn(); }
    return await igen();
  }
  const x = b.closest(".st-best"), id = x.dataset.id, t = state.tasks.find((y) => String(y.id) === id);
  if (k === "nuandet") { S.fra.add(`${x.dataset.type}:${id}`); if (!S.nu) await hentNu(); return nuTegn(); }
  if (k === "nuvis") { const r = S.root?.isConnected && S.root.querySelector(`[data-rid="${CSS.escape(id)}"]`); if (!r) { S.fane = "overblik"; return go("stab"); } r.open = true; r.scrollIntoView({ block: "center" }); return r.querySelector("summary").focus({ preventScroll: true }); }
  if (!t) return toast("Opgaven er ikke hentet til den her enhed endnu. Synkronisér, og prøv igen.");
  const foer = { ...t };
  if (k === "nustart") { state.tasks.forEach((y) => { if (y.startet) { delete y.startet; y.updatedAt = Date.now(); } }); t.startet = Date.now(); }
  if (k === "nustop") delete t.startet;
  if (k === "nuklar") { const m = t.startet ? Math.round((Date.now() - t.startet) / 60000) : 0; if (m >= 5 && m <= 600) t.brugt = m; delete t.startet; t.done = true; t.doneAt = Date.now(); }
  t.updatedAt = Date.now(); save("tasks"); if (!S.nu) await hentNu(); nuTegn();
  if (k === "nuklar") snack(t.brugt ? `Klaret på ${t.brugt} min` : "Klaret", [["Fortryd", () => { Object.keys(t).forEach((y) => delete t[y]); Object.assign(t, foer, { updatedAt: Date.now() }); save("tasks"); nuTegn(); }]]);
}
/** Send ændringerne til serveren nu, så det næste svar regner med dem. */
const synk = () => import("./app.js").then((A) => A.syncNow()).catch(() => {});
/** Siden følger selv med, mens den er åben: uret hvert halve minut, agenterne hvert tiende sekund, når de arbejder, og "lige nu" hvert tredje minut. */
let puls = 0, paa = false;
async function puls10() {
  if (paa || document.hidden) return; paa = true;
  try {
    document.querySelectorAll("[data-ur]").forEach((x) => { const t = ur(+x.dataset.ur, +x.dataset.af); if (x.textContent !== t) x.textContent = t; });
    if (!S.root?.isConnected || S.fane !== "overblik" || !isConnected()) return;
    const u = S.root.querySelector("#stArb");
    if (u && S.o?.working?.some((j) => !["waiting_approval", "paused"].includes(j.status))) {
      const o = await api(`${P}/overview`, { timeoutMs: 15000 }), html = arbejdeHtml(o); if (!u.isConnected) return; S.o = { ...S.o, working: o.working, done: o.done };
      if (html !== u.dataset.nu) { const aabne = [...u.querySelectorAll("[data-job][open]")].map((x) => x.dataset.job); u.innerHTML = html; u.dataset.nu = html; aabne.forEach((i) => { const x = u.querySelector(`[data-job="${i}"]`); if (x) x.open = true; }); }
    }
    if (S.nuAt && Date.now() - S.nuAt > 180000 && !S.root.querySelector("[data-luk]")) await hentNu();
  } catch { /* næste gang */ } finally { paa = false; }
}
if (typeof document !== "undefined" && typeof window !== "undefined") { puls = setInterval(puls10, 10000); puls?.unref?.(); document.addEventListener("visibilitychange", puls10); }
/** Én ad gangen: samme kort, men kun det første vises, og til sidst går det videre til planen. */
function enAdGangen() {
  const r = S.root?.querySelector("[data-stab-side]"); if (!r) return; const xs = [...r.querySelectorAll(".st-r[data-rid]:not(.er-i-gang)")];
  r.classList.toggle("st-en", S.en); r.querySelector(".st-trin")?.remove(); r.querySelectorAll(".st-her").forEach((x) => x.classList.remove("st-her")); if (!S.en) return;
  const n = xs.length; r.insertAdjacentHTML("afterbegin", `<div class="st-trin"><p role="status">${n ? `${n} ${n === 1 ? "ting" : "ting"} tilbage` : "Du er igennem det hele."}</p><button class="btn sub sm" type="button" data-stab="en">${n ? "Vis alle" : "Luk"}</button>${n ? "" : `<button class="btn sm" type="button" data-f="plan">Læg dagen</button>`}</div>`);
  if (n) { xs[0].classList.add("st-her"); xs[0].open = true; }
}

// ---------------- Siden ----------------
const vent = `<p class="st-tom" role="status">Henter …</p>`;
async function tegn({ ny = false } = {}) {
  const r = S.root, ud = r?.querySelector("#stUd"); if (!ud) return;
  const fane = S.fane, her = () => r.isConnected && S.fane === fane;
  r.querySelectorAll("#stF button").forEach((b) => { const on = b.dataset.f === fane; b.classList.toggle("on", on); b.setAttribute("aria-pressed", String(on)); });
  if (ud.dataset.f !== fane) { ud.innerHTML = vent; ud.dataset.f = fane; }
  try {
    if (fane === "overblik" || fane === "regler") {
      if (fane === "overblik") {   // vis straks det, der allerede er fundet, og gennemgå så igen
        if (!S.o || ny) { S.o = await api(`${P}/overview`, { timeoutMs: 20000 }); if (!her()) return; }   // er siden åbnet før, vises det sidste med det samme
        ud.innerHTML = overblikHtml(S.o, state.settings.hjem || []); if (S.nu) { ud.querySelector("#stNu").innerHTML = "<div data-nu></div>"; nuTegn(); } if (!S.nu) hentNu().catch(() => {}); if (S.en) enAdGangen(); naar(true);
        const o = await post(`/refresh${ny ? "?force=true" : ""}`); if (!her()) return;
        const i_gang = ud.querySelector("textarea[data-note]:focus, [data-hjem] input:focus, #stMaal input:focus") || [...ud.querySelectorAll("textarea[data-note]")].some((t) => t.value);   // skriv ikke hen over en besked, der er ved at blive skrevet
        S.o = o; if (o.now && !S.tid) { S.nu = o.now; S.nuAt = Date.now(); if (i_gang) nuTegn(); } else if (Date.now() - S.nuAt > 60000) hentNu().catch(() => {}); if (!i_gang) { const aabne = new Set([...ud.querySelectorAll(".st-r[open]")].map((x) => x.dataset.rid)); ud.innerHTML = overblikHtml(o, state.settings.hjem || []); if (aabne.size) ud.querySelectorAll(".st-r[data-rid]").forEach((x) => { x.open = aabne.has(x.dataset.rid); }); if (S.nu) { ud.querySelector("#stNu").innerHTML = "<div data-nu></div>"; nuTegn(); } if (S.en) enAdGangen(); } return naar(false);
      }
      S.o = await api(`${P}/overview`, { timeoutMs: 20000 }); if (her()) ud.innerHTML = reglerHtml(S.o);
    } else if (fane === "opslag") {
      if (!ud.querySelector("#stSoeg")) ud.innerHTML = `<form id="stSoeg" class="st-soeg"><input type="search" name="q" aria-label="Hvem eller hvad" placeholder="Et navn, et firma eller en sag" value="${esc(S.q)}"/><button class="btn sm" type="submit">Slå op</button></form><div id="stSvar"><p class="st-tom">Se alt, der hænger sammen: mails, aftaler, tilbud, fakturaer og opgaver, med kilde på hver ting.</p></div>`;
      if (S.q || S.node) { const u = ud.querySelector("#stSvar"); u.innerHTML = vent; const c = await api(`${P}/context?q=${encodeURIComponent(S.q)}&node=${encodeURIComponent(S.node)}`); S.node = ""; if (her()) u.innerHTML = opslagHtml(c); }
    } else if (fane === "hjem") ud.innerHTML = `<div class="st" data-hjem="alt">${hjemHtml(state.settings.hjem || [])}</div>`;
    else if (fane === "plan") { ud.innerHTML = `<div class="segment sm" role="group" aria-label="Hvor langt frem">${[[1, "I dag"], [7, "Ugen"]].map(([n, t]) => `<button type="button" data-dage="${n}" class="${S.dage === n ? "on" : ""}" aria-pressed="${S.dage === n}">${t}</button>`).join("")}</div><div>${vent}</div>`; const n = S.dage, x = await post("/plan", { days: n, minutes: S.min, skip: [...S.skip] }); S.plan = x; if (her() && n === S.dage) ud.lastElementChild.innerHTML = (S.skip.size ? `<p class="st-n">${S.skip.size} ting er valgt fra. <button type="button" class="st-link" data-alle>Tag dem med igen</button></p>` : "") + planHtml(x); }
    else if (fane === "oekonomi") { const o = await api(`${P}/finance`); if (her()) ud.innerHTML = oekonomiHtml(o); }
    else if (fane === "rapport") {
      ud.innerHTML = `<div class="segment sm" id="stP" role="group" aria-label="Periode">${[["dag", "I dag"], ["uge", "Ugen"], ["maaned", "Måneden"]].map(([k, n]) => `<button type="button" data-p="${k}" class="${S.periode === k ? "on" : ""}" aria-pressed="${S.periode === k}">${n}</button>`).join("")}</div><div>${vent}</div>`;
      const p = S.periode, x = await api(`${P}/report?kind=${p}`); if (her() && p === S.periode) ud.lastElementChild.innerHTML = rapportHtml(x);
    } else {
      const x = await api(`${P}/skills`); if (!her()) return; S.skills = x.skills;
      ud.innerHTML = S.ret ? retHtml(S.ret, x) : `<form id="stLaer" class="st-laer"><label for="stW"><b>Lær Jarvis noget</b></label><textarea id="stW" rows="3" maxlength="3000" placeholder="Fx: Hver gang jeg får en regning fra Norlys på mail, så find beløb og frist, og læg den i Regninger"></textarea><button class="btn sm" type="submit">Lav et udkast</button></form><div id="stUdkast"></div>
        ${x.skills.length ? `<div class="st-l">${x.skills.map(faerdighedHtml).join("")}</div>` : `<p class="st-tom">Du har ikke lært Jarvis noget endnu. Beskriv en ting, du gør igen og igen.</p>`}`;
    }
  } catch (e) { if (her()) { ud.innerHTML = `<p class="st-tom">${esc(fejl(e))}</p><button class="btn sub sm" type="button" data-igen>Prøv igen</button>`; naar(false); } }
}
const naar = (nu) => { const t = S.root?.querySelector("#stNaar"); if (t) t.textContent = nu ? "Gennemgår mail, kalender og resten …" : S.o?.at ? `Sidst gennemgået ${tid(S.o.at)}` : ""; };
/** Ret en færdighed som almindelig tekst: et trin pr. linje. Værktøjerne vælges på en liste, så intet andet kan bruges. */
function retHtml(s, x) {
  const d = s.definition;
  return `<form id="stRet" class="st-laer"><label>Navn<input name="navn" maxlength="80" value="${esc(s.navn)}" required/></label><label>Hvad gør den<input name="beskrivelse" maxlength="300" value="${esc(s.beskrivelse)}"/></label>
    <label>Trin, ét pr. linje<textarea name="trin" rows="6">${esc(d.trin.join("\n"))}</textarea></label>
    <details><summary>Værktøjer, den må bruge (${d.vaerktoejer.length})</summary><div class="st-vt">${Object.entries(x.tools).map(([k, v]) => `<label class="st-check"><input type="checkbox" name="vt" value="${esc(k)}"${d.vaerktoejer.includes(k) ? " checked" : ""}/> ${esc(k)}<small>${esc(v.text)}${v.risk > 1 ? " Kræver dit ja hver gang." : ""}</small></label>`).join("")}</div></details>
    <div class="st-a"><button class="btn sm" type="submit">Gem som ny version</button><button class="btn sub sm" type="button" data-fortryd>Fortryd</button></div><p class="st-n">En ny version skal prøves, før den kan slås til. Den gamle bliver gemt.</p></form>`;
}

export function renderStab(mount, { go }) {
  S.root = mount; S.go = go;
  if (!isConnected()) { mount.innerHTML = `<div class="st-side"><h2>Stabschef</h2><p class="st-tom">Log ind, så Jarvis kan gennemgå din mail, kalender og økonomi.</p><button class="btn" type="button" data-stab="aabn" data-go="account">Log ind</button><div class="st" data-hjem="alt">${hjemHtml(state.settings.hjem || [])}</div></div>`; return; }
  mount.innerHTML = `<div class="st-side"><div class="st-hoved"><div><h2>Stabschef</h2><p id="stNaar" class="muted" aria-live="polite"></p></div><button class="btn sub sm" type="button" id="stNy">Gennemgå nu</button></div>
    <div class="segment" id="stF" role="group" aria-label="Vis">${FANER.map(([id, n]) => `<button type="button" data-f="${id}">${n}</button>`).join("")}</div><div id="stUd"></div></div>`;
  const side = mount.querySelector(".st-side");
  mount.querySelector("#stNy").onclick = () => { S.fane = "overblik"; tegn({ ny: true }); };
  side.addEventListener("click", (e) => {
    const f = e.target.closest("button[data-f]"); if (f) { S.fane = f.dataset.f; S.en = false; S.ret = null; f.scrollIntoView({ inline: "center", block: "nearest" }); return tegn(); }
    const p = e.target.closest("[data-p]"); if (p) { S.periode = p.dataset.p; return tegn(); }
    const dg = e.target.closest("[data-dage]"); if (dg) { S.dage = +dg.dataset.dage; return tegn(); }
    if (e.target.closest("[data-alle]")) { S.skip.clear(); return tegn(); }
    if (e.target.closest("[data-igen]")) return tegn(); if (e.target.closest("[data-fortryd]")) { S.ret = null; tegn(); }
  });
  side.addEventListener("submit", async (e) => {
    e.preventDefault(); const F = e.target, b = F.querySelector("[type=submit]");
    if (F.closest("[data-hjem]")) return;
    if (F.id === "stSoeg") { S.q = F.q.value.trim(); if (S.q) tegn(); return; }
    b.disabled = true;
    try {
      if (F.id === "stLaer") { const t = F.querySelector("textarea").value.trim(); if (t.length < 8) return toast("Beskriv det med en hel sætning"); const u = side.querySelector("#stUdkast"); u.innerHTML = `<p class="st-tom" role="status">Laver et udkast …</p>`; try { u.innerHTML = udkastHtml(await post("/skills/draft", { text: t })); } catch (x) { u.innerHTML = `<p class="st-tom">${esc(fejl(x))}</p>`; } }
      if (F.id === "stMaal") { const g = F.maal.value.trim(); if (g.length < 5) return toast("Skriv målet som en hel sætning"); const j = await api("/api/plans", { method: "POST", body: { goal: g }, timeoutMs: 280000 }); F.reset(); toast("Jarvis er i gang. Følg trinene her på siden."); const id = j.job?.id || j.id; if (id) api(`/api/jobs/${id}/advance`, { method: "POST", body: {}, timeoutMs: 280000 }).catch(() => {}); await tegn(); }
      if (F.id === "stBase") { const r = await api(`${P}/settings`, { method: "PUT", body: { base: F.base.value.trim() }, timeoutMs: 30000 }); F.base.value = r.base || ""; toast(r.base ? `Jeg regner fra ${r.base}` : "Køretid er slået fra"); }
      if (F.id === "stSaldo") { await api(`${P}/settings`, { method: "PUT", body: { balance: +F.saldo.value } }); toast("Saldoen er gemt"); await tegn(); }
      if (F.id === "stRaad") side.querySelector("#stRaadSvar").innerHTML = raadHtml(await api(`${P}/finance/afford?amount=${+F.beloeb.value}&date=${F.dato.value}`, { timeoutMs: 40000 }));
      if (F.id === "stBud") { await api(`${P}/settings`, { method: "PUT", body: { budget: Object.fromEntries([...new FormData(F)].filter(([, v]) => +v > 0).map(([k, v]) => [k, +v])) } }); toast("Budgettet er gemt"); await tegn(); }
      if (F.id === "stRet") { const d = S.ret.definition, vt = [...F.querySelectorAll("[name=vt]:checked")].map((x) => x.value);
        await api(`${P}/skills/${S.ret.id}`, { method: "PUT", body: { navn: F.navn.value, beskrivelse: F.beskrivelse.value, definition: { ...d, trin: F.trin.value.split("\n").map((x) => x.trim()).filter(Boolean), vaerktoejer: vt, kontrol: d.kontrol.filter((k) => k.type !== "vaerktoej" || vt.includes(k.vaerdi)) } } });
        S.ret = null; toast("Gemt"); await tegn(); }
    } catch (x) { toast(fejl(x)); } finally { b.disabled = false; }
  });
  side.addEventListener("change", async (e) => {
    const t = e.target;
    try {
      if (t.matches("select[data-min]")) { S.min[t.dataset.id] = +t.value; const o = state.tasks.find((x) => String(x.id) === t.dataset.id); if (o) { o.minutter = +t.value; o.updatedAt = Date.now(); save("tasks"); } return await tegn(); }
      if (t.name === "stLv") { await api(`${P}/settings`, { method: "PUT", body: { level: +t.value } }); return toast("Gemt"); }
      if (["stDagFra", "stDagTil", "stWe"].includes(t.id)) { const v = (i) => side.querySelector(i); if (!v("#stDagFra").value || !v("#stDagTil").value) return; await api(`${P}/settings`, { method: "PUT", body: { hours: { from: v("#stDagFra").value, to: v("#stDagTil").value, weekend: v("#stWe").checked } } }); return toast("Gemt"); }
      if (["stQ", "stFra", "stTil"].includes(t.id)) { const v = (i) => side.querySelector(i); if (!v("#stFra").value || !v("#stTil").value) return; await api(`${P}/settings`, { method: "PUT", body: { quiet: { on: v("#stQ").checked, from: v("#stFra").value, to: v("#stTil").value } } }); return toast("Gemt"); }
      if (t.matches("[data-stab-auto]")) { await api(`${P}/skills/${+t.closest("[data-sid]").dataset.sid}`, { method: "PATCH", body: { auto: t.checked } }); toast(t.checked ? "Den kører nu selv" : "Den spørger først"); }
    } catch (x) { toast(fejl(x)); tegn(); }
  });
  tegn();
}

// ---------------- Hjem (indkøb, faste pligter, rejser). Virker også uden server, og på kortet i chatten ----------------
const hjemTegn = (root) => { root.innerHTML = root.dataset.hjem === "familie" ? familieHtml(state.settings.hjem || []) : root.dataset.hjem === "venter" ? venterHtml(state.settings.hjem || []) : root.dataset.hjem === "alt" ? hjemHtml(state.settings.hjem || []) : koebHtml(state.settings.hjem || []); };
if (typeof document !== "undefined") {
  const paa = (e) => { const f = e.target.closest?.("[data-kurve]"); if (f) { const r = f.querySelector("svg").getBoundingClientRect(); sigt(f, (e.clientX - r.left) / r.width); } };
  document.addEventListener("pointermove", paa, { passive: true }); document.addEventListener("pointerdown", paa, { passive: true });
  document.addEventListener("keydown", (e) => { const f = e.target.closest?.("[data-kurve]"), d = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (f && d) { e.preventDefault(); const n = JSON.parse(f.dataset.kurve).length - 1; sigt(f, (+(f.dataset.n || 0) + d) / n); } });
  document.addEventListener("submit", (e) => {
    const root = e.target.closest?.("[data-hjem]"); if (!root) return; e.preventDefault();
    const l = (state.settings.hjem ||= []), ok = HJEM_NYT[e.target.dataset.nyt]?.(l, new FormData(e.target)); if (ok === false) return toast("Udfyld felterne først");
    save("settings"); const nyt = e.target.dataset.nyt; hjemTegn(root); root.querySelector(`[data-nyt="${nyt}"] input`)?.focus();
  });
  document.addEventListener("click", (e) => {
    const b = e.target.closest?.("[data-hj]"), root = b?.closest("[data-hjem]"); if (!root) return;
    const l = (state.settings.hjem ||= []), i = l.findIndex((x) => x.id === b.dataset.id), x = l[i], k = b.dataset.hj, foer = JSON.stringify(l);
    if (k === "ryd") state.settings.hjem = l.filter((y) => !(y.type === "indkoeb" && y.done));
    else if (!x) return hjemTegn(root);
    else if (k === "hak") { x.done = !x.done; x.updatedAt = Date.now(); }
    else if (k === "aflys") skiftAflyst(x, b.dataset.dato);
    else if (k === "koer") { x.koer = !x.koer; x.updatedAt = Date.now(); }
    else if (k === "svaret") { x.done = true; x.updatedAt = Date.now(); }
    else if (k === "gjort") { x.sidst = new Date().toLocaleDateString("sv-SE"); x.updatedAt = Date.now(); }
    else if (k === "pak") { const p = x.liste[+b.dataset.n]; if (p) p.done = !p.done; x.updatedAt = Date.now(); }
    else if (k === "slet") l.splice(i, 1);
    save("settings"); hjemTegn(root);
    if (["slet", "ryd", "gjort", "svaret"].includes(k)) snack(k === "gjort" || k === "svaret" ? "Klaret" : "Fjernet", [["Fortryd", () => { state.settings.hjem = JSON.parse(foer); save("settings"); if (root.isConnected) hjemTegn(root); }]]);
  });
}
