// Siderne "Kom i gang" (forbind) og "Status" – lavet til telefonen først: én kolonne, store knapper, intet der kræver mus.
// Logikken ligger i forbind.js (rene funktioner, testet). Her er kun DOM og kald til serveren/Mac'en.
import { $, $$, esc, save, state, toast } from "./core.js";
import * as acc from "./account.js";
import { ic } from "./icons.js";
import { isNative } from "./native.js";
import { STEPS, agenda, catalogView, identityCards, identityLookups, mergeIdentity, prefs, progress, returnNote, statusCards, statusLine, stepOfKind } from "./forbind.js";

const F = () => (state.settings.forbind ||= {});
const setF = (patch) => { Object.assign(F(), patch); save("settings"); };
const ask = (text) => dispatchEvent(new CustomEvent("jarvis:ask", { detail: text }));
const standalone = () => { try { return matchMedia("(display-mode: standalone)").matches || navigator.standalone === true; } catch { return false; } };

/** Mac'en (Jarvis til Mac) – samme valg som chat-værktøjerne: den første aktive, helst online. */
async function onMac(action, args) {
  const devs = (await acc.devices.list()).filter((d) => d.status === "active");
  const d = devs.find((x) => x.online) || devs[0];
  if (!d) throw new Error("Ingen Mac er forbundet. Installér Jarvis til Mac (Menu → Computer).");
  const r = await acc.devices.run(d.id, action, args);
  if (r.status !== "done") throw new Error(r.error || `Mac'en svarede: ${r.status}`);
  return r.result || {};
}

/** Samler alt, guiden skal vide. Hurtigt: alle kald parallelt, og intet af det er påkrævet. */
export async function gatherCtx() {
  const f = F(), on = acc.isConnected();
  const safe = (p) => p.then((x) => x, () => null);
  const [mailAcc, cal, devs, sub, conns, cat, tools] = await Promise.all([
    on ? safe(acc.mail.account()) : null,
    on ? safe(acc.api("/api/calendar/status")) : null,
    on ? safe(acc.devices.list()) : null,
    safe(import("./push.js").then((P) => P.currentSubscription())),
    on ? safe(acc.api("/api/connect")) : null,
    on ? safe(acc.api("/api/connect/catalog")) : null,
    on ? safe(acc.api("/api/connect/tools")) : null,
  ]);
  if (Array.isArray(tools)) state.settings.connectTools = tools;      // chatten slår op her (connectCtx)
  const mac = (devs || []).filter((d) => d.status === "active");
  const ctx = {
    settings: state.settings,
    mail: { connected: !!mailAcc?.connected, email: mailAcc?.email || "" },
    calendar: { connected: !!cal?.caldav_configured },
    mac: { online: mac.some((d) => d.online), any: mac.length > 0, sms: !!f.macSms, eboks: !!f.macEboks },
    phone: { standalone: standalone(), push: !!sub, native: isNative() },
    conns: Array.isArray(conns) ? conns : [],
    catalog: cat?.items || [], redirect: cat?.redirect_uri || "",
  };
  // Gem det sidste svar, så forsiden kan vise fremdriften uden at spørge serveren.
  f.cache = { mail: ctx.mail.connected, calendar: ctx.calendar.connected, mac: ctx.mac, phone: ctx.phone, conns: ctx.conns.map((c) => ({ kind: c.kind, status: c.status })), at: Date.now() };
  save("settings");
  return ctx;
}

/** Fremdrift uden netværk (forsiden) – bygger på det sidst gemte. */
export function cachedProgress() {
  const c = F().cache || {};
  return progress({ settings: state.settings, mail: { connected: !!c.mail }, calendar: { connected: !!c.calendar }, mac: c.mac || {}, phone: { ...(c.phone || {}), standalone: standalone() }, conns: c.conns || [] });
}

const NUDGE_CHEV = `<svg class="nudge-chev" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 5 7 7-7 7"/></svg>`;
/** Linjen på forsiden, indtil alt er forbundet eller kortet er lukket. */
export function homeCardHTML() {
  const f = prefs(state.settings);
  if (f.dismissed) return "";
  const p = cachedProgress();
  if (p.complete) return "";
  return `<section class="fb-home card nudge" aria-label="Kom i gang">
    <button class="nudge-row" type="button" data-go="forbind"><span class="nudge-n">${p.done}/${p.total}</span><b>Kom i gang</b><span class="nudge-t">${p.next ? `Næste: ${esc(p.next.title)}` : "Næsten færdig"}</span>${NUDGE_CHEV}</button>
    <button class="nudge-x" type="button" id="fbHide" aria-label="Skjul">${ic("close", 16)}</button>
  </section>`;
}
/** Samme kort øverst på Forbindelser – vises altid dér (også når alt er klaret), så de to sider hænger sammen. */
export function guideCardHTML() {
  const p = cachedProgress();
  return `<section class="fb-home card fb-guide" aria-label="Kom i gang">
    <div class="fb-ring" style="--p:${p.pct}"><span>${p.done}/${p.total}</span></div>
    <div class="fb-home-txt"><b>${p.complete ? "Alt er forbundet" : "Kom i gang – trin for trin"}</b><span>${p.complete ? "Mail, kalender, bank, Digital Post, Mac og telefon." : p.next ? `Næste: ${esc(p.next.title)} – ${esc(p.next.sub)}` : "Næsten færdig"}</span></div>
    <div class="fb-home-act"><button class="btn sm ${p.complete ? "ghost" : ""}" type="button" data-go="forbind">${p.complete ? "Se guiden" : "Fortsæt"}</button></div>
  </section>`;
}
export function wireHomeCard(root, go) {
  const b = root.querySelector("#fbHide");
  if (b) b.onclick = () => { setF({ dismissed: true }); b.closest(".fb-home")?.remove(); toast("Du finder det igen under Menu → Kom i gang"); };
  root.querySelectorAll(".fb-home [data-go]").forEach((x) => (x.onclick = () => go(x.dataset.go)));
}

// =====================================================================================
// Kom i gang
// =====================================================================================
let host = null, nav = null, ctx = null, openId = null;
const notes = {};   // korte beskeder pr. trin ("Virker – …"), så de overlever at siden tegnes igen
const sig = (c) => progress(c).rows.map((r) => +r.done).join("");
let drawnSig = "";   // hvad siden viser lige nu

export async function renderForbind(mount, { go }) {
  // Modulet hentes først nu – har brugeren allerede trykket videre til en anden side, tegner vi ikke.
  if (document.body.dataset.tab && document.body.dataset.tab !== "forbind") return;
  host = mount; nav = go;
  F().seen = true; save("settings");
  ctx = { settings: state.settings };
  // Tilbage fra Google/banken: ?forbundet=gmail eller ?forbind_fejl=… → besked, åbn trinnet, ryd adressen.
  const back = returnNote(location.search, Object.fromEntries(Object.entries(KIND_NAMES)));
  if (back) {
    toast(back.text, back.ok ? 3500 : 8000);
    if (back.kind) openId = stepOfKind(back.kind);
    if (!back.ok) notes[openId || "flere"] = `<div class="warnbox">${esc(back.text)}</div>`;
    try { history.replaceState(null, "", location.pathname + "#forbind"); } catch {}
  }
  draw();
  try { ctx = await gatherCtx(); } catch {}
  if (onPage()) draw();
}
/** Er Kom i gang stadig siden, der vises? (#view genbruges af alle sider – tegn aldrig oven i en anden side.) */
const onPage = () => !!host?.isConnected && !!host.querySelector(":scope > .fb-page");

function draw() {
  const p = progress(ctx);
  drawnSig = sig(ctx);
  if (openId == null) openId = p.next?.id || "";
  host.innerHTML = `
    <div class="fb-page">
      <header class="fb-head">
        <div class="fb-ring big" style="--p:${p.pct}"><span>${p.pct}%</span></div>
        <div><h2>Kom i gang</h2>
          <p class="muted">${p.complete ? "Alt er forbundet. Jarvis har overblikket." : `${p.done} af ${p.total} klaret. Det tager et par minutter – du kan springe over og komme tilbage.`}</p></div>
      </header>
      <p class="fb-trust">${ic("shield", 15)}<span>Jarvis betaler aldrig, godkender aldrig noget med MitID og sender intet uden dit ja. Adgangskoder gemmes krypteret.</span></p>
      <ol class="fb-steps">${p.rows.map((r, i) => `
        <li class="fb-step ${r.done ? "done" : ""} ${r.skipped && !r.done ? "skipped" : ""} ${openId === r.id ? "open" : ""}" data-step="${r.id}">
          <button class="fb-step-head" type="button" aria-expanded="${openId === r.id}" data-toggle="${r.id}">
            <span class="fb-dot">${r.done ? ic("check", 16) : i + 1}</span>
            <span class="fb-step-txt"><b>${esc(r.title)}</b><small>${r.done ? "Klaret" : r.skipped ? "Sprunget over" : esc(r.sub)}</small></span>
            ${ic("chevron", 16)}
          </button>
          <div class="fb-step-body" ${openId === r.id ? "" : "hidden"}></div>
        </li>`).join("")}
      </ol>
      <div class="fb-foot"><button class="btn sub" type="button" data-go="status">${ic("grid", 16)} Se dit overblik</button>
        <button class="btn sub" type="button" data-go="forbindelser">${ic("bolt", 16)} Alle konti og forbindelser</button></div>
    </div>`;
  $$("[data-toggle]", host).forEach((b) => (b.onclick = () => { openId = openId === b.dataset.toggle ? "" : b.dataset.toggle; draw(); }));
  $$(".fb-foot [data-go]", host).forEach((b) => (b.onclick = () => nav(b.dataset.go)));
  const body = openId && $(`.fb-step[data-step="${openId}"] .fb-step-body`, host);
  if (body) {
    const id = openId;
    Promise.resolve(BODY[id]?.(body)).then(() => {
      if (openId !== id || !body.isConnected || !onPage()) return;
      if (notes[id]) body.insertAdjacentHTML("beforeend", notes[id]);
      body.insertAdjacentHTML("beforeend", stepNav(id)); wireNav(body, id);
    });
  }
}

function stepNav(id) {
  const done = progress(ctx).rows.find((r) => r.id === id)?.done;
  return `<div class="fb-nav">${done ? "" : `<button class="btn ghost sm" type="button" data-skip>Spring over</button>`}<button class="btn sm" type="button" data-next>${done ? "Næste" : "Videre"}</button></div>`;
}
function wireNav(body, id) {
  const next = () => { const ids = STEPS.map((s) => s.id); openId = ids[ids.indexOf(id) + 1] || ""; draw(); host.querySelector(".fb-step.open")?.scrollIntoView({ block: "start", behavior: "smooth" }); };
  const sk = body.querySelector("[data-skip]");
  if (sk) sk.onclick = () => { setF({ skipped: { ...(F().skipped || {}), [id]: true } }); next(); };
  body.querySelector("[data-next]").onclick = next;
}
/** Hent status igen. Tegn kun om, hvis et trin skiftede – ellers mister man det, man er i gang med at skrive. */
const refresh = async (force = false) => {
  try { ctx = await gatherCtx(); } catch {}
  if (!onPage()) return;
  if (force || sig(ctx) !== drawnSig) draw();
};
const needLogin = (el) => { el.innerHTML = `<p>Det her går gennem din Jarvis-konto.</p><button class="btn sm" type="button" id="fbAcc">Log ind</button>`; el.querySelector("#fbAcc").onclick = () => nav("account"); };
const choice = (name, cur, opts) => `<div class="fb-choices" role="radiogroup">${opts.map((o) => `
  <label class="fb-choice ${cur === o.v ? "on" : ""}"><input type="radio" name="${name}" value="${o.v}" ${cur === o.v ? "checked" : ""}/>
    <span><span class="fb-ct"><b>${esc(o.t)}</b>${o.badge ? `<em class="fb-badge">${esc(o.badge)}</em>` : ""}</span><small>${o.d}</small></span></label>`).join("")}</div>`;
const wireChoice = (el, name, fn) => $$(`input[name="${name}"]`, el).forEach((r) => (r.onchange = () => fn(r.value)));

const KIND_NAMES = { gmail: "Gmail", gcal: "Google Kalender", gdrive: "Google Drive", gpeople: "Google Kontakter", bank: "Banken", github: "GitHub", openart: "OpenArt", composio: "Composio", bland: "Bland", phoneharness: "Phone Harness", custom: "Forbindelsen" };
const catItem = (kind) => (ctx.catalog || []).find((c) => c.kind === kind);
const connOf = (kind) => (ctx.conns || []).find((c) => c.kind === kind);

/** Ét tryk: spørg serveren, og gå til login (Google/banken), eller færdig med det samme (nøgle/åben server). */
async function connectKind(kind, extra = {}, btn = null) {
  if (btn) { btn.disabled = true; btn.dataset.t = btn.innerHTML; btn.textContent = "Forbinder…"; }
  try {
    const r = await acc.api("/api/connect/start", { method: "POST", body: { kind, ...extra } });
    if (r.auth_url) { location.href = r.auth_url; return; }
    toast(`${r.conn?.name || KIND_NAMES[kind]} er forbundet`);
    refresh(true);
  } catch (e) {
    toast(e.message, 9000);
    if (btn) { btn.disabled = false; btn.innerHTML = btn.dataset.t; }
  }
}

/** Knap "Forbind X med ét tryk" – eller en forklaring, hvis ejeren ikke har lagt nøglen ind endnu. */
function oneTap(kind, label) {
  const it = catItem(kind), c = connOf(kind);
  if (c) return `<div class="okbox fb-conn">${ic("check", 15)} <b>${esc(c.name)}</b> er forbundet${c.detail ? ` · ${esc(c.detail)}` : ""}${c.tools ? ` · ${c.tools} værktøjer` : ""}</div>`;
  if (!it) return "";
  return `<div class="fb-onetap"><button class="btn fb-big" type="button" data-connect="${kind}" ${it.ready ? "" : "disabled"}>${ic(it.icon || "link", 18)} ${esc(label || "Forbind " + it.name)}</button>
    <small class="muted">${it.ready ? esc(it.about) : "Ejeren af Jarvis skal lægge nøglen ind én gang (Konto → Nøgler) – se Flere forbindelser."}</small></div>`;
}
const wireOneTap = (el) => $$("[data-connect]", el).forEach((b) => (b.onclick = () => connectKind(b.dataset.connect, {}, b)));

const BODY = {
  // ---------- Dig ----------
  dig(el) {
    const p = state.settings.profile || {}, idn = F().identity;
    el.innerHTML = `
      <p class="muted">Skriv det du vil have Jarvis til at kende. Jarvis slår op i <b>CVR</b> og <b>Danmarks Adresseregister</b> med det, du skriver, og du vælger selv, hvad der er dig. CPR-nummer og MitID bruges aldrig.</p>
      ${idn ? `<div class="okbox">Gemt ${esc(new Date(idn.at).toLocaleDateString("da-DK"))}: ${esc([p.navn, p.firma, p.adresse].filter(Boolean).join(" · "))}</div>` : ""}
      <form class="fb-form" id="fbId">
        <label>Dit fulde navn<input name="navn" required autocomplete="name" value="${esc(p.navn || "")}" enterkeyhint="next"/></label>
        <label>Firma eller CVR-nr. <small class="muted">(valgfrit)</small><input name="firma" autocomplete="organization" value="${esc(p.cvr || p.firma || "")}" enterkeyhint="next"/></label>
        <label>Adresse <small class="muted">(valgfrit)</small><input name="adresse" autocomplete="street-address" value="${esc(p.adresse || "")}" enterkeyhint="search"/></label>
        <button class="btn" type="submit">${ic("search", 16)} Find mig</button>
      </form>
      <div id="fbFound"></div>`;
    el.querySelector("#fbId").onsubmit = async (e) => {
      e.preventDefault();
      const fd = Object.fromEntries(new FormData(e.target));
      const form = { navn: fd.navn.trim(), firma: /^\d[\d\s]{7,}$/.test(fd.firma.trim()) ? "" : fd.firma.trim(), cvr: fd.firma.replace(/\D/g, "").length === 8 ? fd.firma : "", adresse: fd.adresse.trim() };
      if (!form.navn) return toast("Skriv dit navn");
      const out = el.querySelector("#fbFound"), btn = e.target.querySelector("[type=submit]");
      btn.disabled = true; out.innerHTML = `<p class="muted">Slår op…</p>`;
      const R = await import("./research.js");
      const found = {};
      for (const l of identityLookups(form)) {
        try {
          if (l.kind === "cvr") found.cvr = await R.cvr(l.q);
          if (l.kind === "adresse") found.adresse = (await R.dawa(l.q))[0] || null;
        } catch { /* et register der ikke svarer, må ikke stoppe resten */ }
      }
      btn.disabled = false;
      const cards = identityCards(form, found);
      const accepted = new Set(cards.map((_, i) => i));
      out.innerHTML = `${cards.length ? `<h4>Fundet – fjern det, der ikke er dig</h4>` : `<p class="muted">Intet fundet i registrene. Det er helt fint – Jarvis gemmer det, du har skrevet.</p>`}
        ${cards.map((c, i) => `<article class="card fb-id" data-i="${i}">
          <div><b>${esc(c.title)}</b>${c.hint ? ` <em class="fb-badge">${esc(c.hint)}</em>` : ""}<small>${c.lines.map(esc).join(" · ")}</small>
          ${c.url ? `<a href="${esc(c.url)}" target="_blank" rel="noopener">Se i registret</a>` : ""}</div>
          <button class="btn ghost sm" type="button" data-not="${i}">Ikke mig</button></article>`).join("")}
        <button class="btn" type="button" id="fbSave">Det er mig – gem</button>`;
      $$("[data-not]", out).forEach((b) => (b.onclick = () => {
        const i = +b.dataset.not, on = accepted.has(i);
        on ? accepted.delete(i) : accepted.add(i);
        b.closest(".fb-id").classList.toggle("off", on); b.textContent = on ? "Fortryd" : "Ikke mig";
      }));
      out.querySelector("#fbSave").onclick = () => {
        const chosen = cards.filter((_, i) => accepted.has(i));
        state.settings.profile = mergeIdentity(state.settings.profile || {}, form, chosen);
        if (!state.settings.userName) state.settings.userName = form.navn.split(" ")[0];
        setF({ identity: { at: Date.now(), kinds: chosen.map((c) => c.kind) } });
        toast("Gemt i din profil"); refresh(true);
      };
    };
  },

  // ---------- Mail ----------
  async mail(el) {
    if (!acc.isConnected()) return needLogin(el);
    if (ctx.mail?.connected) {
      el.innerHTML = `<div class="okbox">Forbundet: <b>${esc(ctx.mail.email)}</b></div>
        <p class="muted">Jarvis læser nu din indbakke, finder Digital Post og regninger og foreslår svar. Den sender aldrig noget uden dit tryk.</p>
        <button class="btn sub sm" type="button" id="fbInbox">Åbn indbakken</button>`;
      el.querySelector("#fbInbox").onclick = () => nav("mail");
      return;
    }
    const g = connOf("gmail");
    el.innerHTML = `${oneTap("gmail", "Forbind Gmail – ét tryk")}
      ${g ? "" : `<details class="fb-more"${catItem("gmail")?.ready ? "" : " open"}><summary>iCloud, Outlook eller anden mail</summary>
        <p class="muted"><b>iCloud-mail:</b> lav en app-specifik adgangskode på account.apple.com → Log ind og sikkerhed, og brug den her – ikke din normale adgangskode.</p><div id="fbMail"></div></details>`}`;
    wireOneTap(el);
    if (!g) { const M = await import("./mail-ui.js"); M.mailSetupForm(el.querySelector("#fbMail"), () => refresh()); }
  },

  // ---------- Digital Post / e-Boks ----------
  post(el) {
    const cur = F().post || "";
    el.innerHTML = `
      <p class="muted">e-Boks og mit.dk har ikke et åbent API, så ingen app kan logge ind for dig. Sådan får Jarvis alligevel posten:</p>
      ${choice("fbPost", cur, [
        { v: "mail", t: "Besked på mail", badge: "Anbefalet", d: "Digital Post sender en mail, når der er ny post – Jarvis ser den og siger til. Vigtige breve videresender du til din mail, så læser Jarvis dem." },
        { v: "mac", t: "Postboks på Mac'en", d: "Har du en Mac, henter Postboks/Net-Eboks dine breve ned, og Jarvis til Mac læser dem." },
        { v: "del", t: "Jeg deler selv", d: "Åbn brevet i e-Boks/mit.dk → Del → Jarvis. Jarvis læser PDF'en og finder beløb, frister og hvad du skal gøre." },
      ])}
      <div id="fbPostHow"></div>`;
    const how = (v) => {
      const box = el.querySelector("#fbPostHow");
      if (v === "mail") box.innerHTML = `<ol class="fb-how">
          <li>Log ind på <a href="https://www.borger.dk/internet-og-sikkerhed/Digital-Post" target="_blank" rel="noopener">Digital Post på borger.dk</a> med MitID.</li>
          <li>Menu → Indstillinger → <b>Besked om ny post</b> → skriv din mail → Gem.</li>
          <li>I <b>e-Boks</b>- og <b>mit.dk</b>-appen: Indstillinger → Notifikationer → slå mail til (post fra bank, forsikring m.fl. ligger der).</li>
          <li>Vigtigt brev? Tryk <b>Videresend</b> → din egen mail. Så kan Jarvis læse selve brevet.</li></ol>
          ${ctx.mail?.connected || connOf("gmail") ? `<div class="okbox">Din mail er forbundet – Jarvis holder øje.</div>` : `<div class="warnbox">Forbind din mail i trinnet ovenfor, ellers ser Jarvis ikke beskederne.</div>`}`;
      else if (v === "mac") {
        box.innerHTML = `<ol class="fb-how"><li>Installér <b>Postboks</b> (Mac App Store) og log ind med MitID.</li><li>Installér Jarvis til Mac (Menu → Computer).</li><li>Tryk Test.</li></ol>
          <button class="btn sub sm" type="button" id="fbEboks">Test – hent breve fra Mac'en</button><div id="fbEboksOut"></div>`;
        box.querySelector("#fbEboks").onclick = async (e) => {
          const out = box.querySelector("#fbEboksOut"); e.target.disabled = true; out.innerHTML = `<p class="muted">Spørger Mac'en…</p>`;
          try { const r = await onMac("eboks_list", { days: 30 }); setF({ macEboks: true }); out.innerHTML = notes.post = `<div class="okbox">Virker – ${(r.letters || []).length} breve de sidste 30 dage.</div>`; refresh(); }
          catch (x) { out.innerHTML = `<div class="warnbox">${esc(x.message)}</div>`; }
          e.target.disabled = false;
        };
      } else if (v === "del") box.innerHTML = `<p class="muted">Åbn brevet → <b>Del</b>-ikonet → vælg <b>Jarvis</b> (eller Gem i Filer og vedhæft i chatten). Spørg fx "hvad skal jeg gøre?" eller "hvornår er fristen?".</p>`;
      else box.innerHTML = "";
    };
    how(cur);
    wireChoice(el, "fbPost", (v) => { setF({ post: v }); how(v); el.querySelectorAll(".fb-choice").forEach((c) => c.classList.toggle("on", c.querySelector("input").checked)); refresh(); });
  },

  // ---------- Bank ----------
  bank(el) {
    const cur = F().bank || "", it = catItem("bank"), c = connOf("bank");
    el.innerHTML = `
      ${c ? oneTap("bank") : it ? `<div class="fb-onetap">
        <label>Din bank<select id="fbBankPick" ${it.ready ? "" : "disabled"}><option value="">${it.ready ? "Henter banker…" : "Ikke sat op endnu"}</option></select></label>
        <button class="btn fb-big" type="button" id="fbBankGo" disabled>${ic("tag", 18)} Forbind banken – log ind med MitID</button>
        <small class="muted">${it.ready ? "Kun læsning: saldo og posteringer. Jarvis kan aldrig flytte penge. Adgangen gælder 180 dage." : "Ejeren af Jarvis lægger Enable Banking-nøglen ind én gang – se Flere forbindelser."}</small></div>` : ""}
      <p class="muted">${c ? "Derudover:" : "Uden bankforbindelse får Jarvis overblikket sådan:"}</p>
      ${choice("fbBank", cur, [
        { v: "regninger", t: "Regninger fra mail og e-Boks", badge: "Virker nu", d: "Jarvis finder faktura, opkrævninger og rykkere, lægger dem i Regninger og minder dig om forfald. Du betaler selv i bankappen." },
        { v: "udtog", t: "Kontoudtog som fil", d: "Hent udtoget som CSV/Excel/PDF i netbank → Del → Jarvis. Jarvis lægger tallene sammen i kode og viser, hvad pengene går til." },
      ])}
      <div class="fb-row"><button class="btn sub sm" type="button" id="fbBills">${ic("tag", 15)} Åbn Regninger</button></div>`;
    const pick = el.querySelector("#fbBankPick"), go = el.querySelector("#fbBankGo");
    if (pick && it?.ready) {
      acc.api("/api/connect/banks").then((list) => {
        pick.innerHTML = `<option value="">Vælg din bank</option>` + list.map((b) => `<option value="${esc(b)}">${esc(b)}</option>`).join("");
        const mine = F().bankName; if (mine && list.includes(mine)) { pick.value = mine; go.disabled = false; }
      }, (e) => { pick.innerHTML = `<option value="">${esc(e.message)}</option>`; });
      pick.onchange = () => { go.disabled = !pick.value; };
      go.onclick = () => { setF({ bankName: pick.value }); connectKind("bank", { bank: pick.value }, go); };
    }
    wireChoice(el, "fbBank", (v) => { setF({ bank: v }); el.querySelectorAll(".fb-choice").forEach((c) => c.classList.toggle("on", c.querySelector("input").checked)); refresh(); });
    el.querySelector("#fbBills").onclick = () => nav("bills");
  },

  // ---------- Kalender ----------
  async kalender(el) {
    if (ctx.calendar?.connected) {
      el.innerHTML = `<div class="okbox">Kalenderen er forbundet.</div><div id="fbAg" class="muted">Henter dine aftaler…</div>`;
      try {
        const ev = await acc.api("/api/calendar/events?days=2");
        const a = agenda(ev);
        el.querySelector("#fbAg").innerHTML = a.length ? `<ul class="fb-list">${a.map((x) => `<li><b>${esc(x.tomorrow ? "I morgen " + x.when : x.when)}</b> ${esc(x.title)}</li>`).join("")}</ul>` : "Ingen aftaler i dag og i morgen.";
      } catch (e) { el.querySelector("#fbAg").textContent = e.message; }
      return;
    }
    el.innerHTML = `${oneTap("gcal", "Forbind Google Kalender – ét tryk")}
      <p class="muted">Bruger du iCloud-kalenderen på iPhonen? Så går det gennem serveren:</p>
      <ol class="fb-how"><li>Lav en app-specifik adgangskode på <b>account.apple.com</b> → Log ind og sikkerhed.</li>
        <li>Ejeren af Jarvis lægger den på serveren (CALDAV_URL = https://caldav.icloud.com, CALDAV_USERNAME, CALDAV_PASSWORD).</li></ol>
      ${choice("fbKal", F().kalender || "", [{ v: "jarvis", t: "Brug Jarvis' egen kalender indtil da", d: "Aftaler og frister, du giver Jarvis, ligger under Opgaver og kommer som påmindelser på telefonen." }])}`;
    wireChoice(el, "fbKal", (v) => { setF({ kalender: v }); refresh(true); });
    wireOneTap(el);
  },

  // ---------- Beskeder ----------
  beskeder(el) {
    const n = (state.settings.replyExamples || []).length;
    el.innerHTML = `
      <p class="muted">Apple lader ingen app læse dine SMS'er på iPhone. Det her virker i stedet:</p>
      <ul class="fb-how">
        <li><b>Én besked:</b> tryk og hold → Kopiér → Svar → “Indsæt”. Eller Del → Jarvis.</li>
        <li><b>Hele samtalen:</b> markér flere beskeder, eller eksportér en WhatsApp-chat (Mere → Eksportér chat) → Svar → “Hele samtalen”. Jarvis laver et resumé, finder det der mangler svar på og giver tre svar.</li>
        <li><b>Mac:</b> Beskeder synker via iCloud. Med Jarvis til Mac kan Jarvis selv hente samtalen.</li></ul>
      <div class="fb-row"><button class="btn sm" type="button" id="fbReply">${ic("reply", 15)} Åbn Svar</button>
        <button class="btn sub sm" type="button" id="fbSms">Test Mac'en</button></div>
      <div id="fbSmsOut"></div>
      <h4>Lær din skrivestil ${n ? `<small class="muted">(${n} eksempler)</small>` : ""}</h4>
      <p class="muted">Indsæt nogle beskeder, du selv har skrevet – én pr. linje. Jarvis efterligner længde, ordvalg og emojis, ikke indholdet.</p>
      <textarea id="fbStyle" rows="4" placeholder="Fx:&#10;Fint, jeg kigger forbi ved 10-tiden 👍&#10;Tak for i dag! Sender tilbuddet i aften"></textarea>
      <button class="btn sub sm" type="button" id="fbStyleSave">Gem eksempler</button>`;
    el.querySelector("#fbReply").onclick = () => nav("reply");
    el.querySelector("#fbSms").onclick = async (e) => {
      const out = el.querySelector("#fbSmsOut"); e.target.disabled = true; out.innerHTML = `<p class="muted">Spørger Mac'en…</p>`;
      try { const r = await onMac("sms_read", { limit: 5 }); setF({ macSms: true }); notes.beskeder = `<div class="okbox fb-note">Virker – Jarvis kan læse dine beskeder (${(r.messages || []).length} hentet).</div>`; out.innerHTML = notes.beskeder; refresh(); }
      catch (x) { out.innerHTML = `<div class="warnbox">${esc(x.message)}<br><small>Kør <code>mac/install.sh --messages</code> og giv Fuld diskadgang.</small></div>`; }
      e.target.disabled = false;
    };
    el.querySelector("#fbStyleSave").onclick = async () => {
      const lines = el.querySelector("#fbStyle").value.split("\n").map((x) => x.trim()).filter((x) => x.length >= 2);
      if (!lines.length) return toast("Indsæt mindst én besked");
      const { rememberExample } = await import("./reply.js");
      let list = state.settings.replyExamples || [];
      for (const l of lines) list = rememberExample(list, l);
      state.settings.replyExamples = list; save("settings");
      toast(`${lines.length} eksempler gemt`); refresh(true);
    };
  },

  // ---------- Flere forbindelser (MCP) ----------
  flere(el) {
    if (!acc.isConnected()) return needLogin(el);
    const view = catalogView(ctx.catalog || [], ctx.conns || []);
    const mine = ctx.conns || [];
    el.innerHTML = `
      <p class="muted">Alt her er <b>MCP</b> – den åbne standard, som Google, GitHub, Notion og mange andre udgiver deres værktøjer i. Forbind en gang, så kan du bare spørge Jarvis: “hvad står der i min kalender i morgen?”, “find kontrakten i Drive”, “hvad har jeg brugt på benzin i november?”.</p>
      ${mine.length ? `<h4>Forbundet</h4><ul class="fb-conns">${mine.map((c) => `<li class="${c.status !== "ok" ? "bad" : ""}">
          ${ic(c.icon || "link", 16)}<span><b>${esc(c.name)}</b><small>${esc([c.host, c.tools ? c.tools + " værktøjer" : "", c.detail, c.error].filter(Boolean).join(" · "))}</small></span>
          <button class="iconbtn" type="button" data-cref="${esc(c.id)}" aria-label="Opdatér ${esc(c.name)}">${ic("refresh", 16)}</button>
          <button class="iconbtn" type="button" data-cdel="${esc(c.id)}" aria-label="Fjern ${esc(c.name)}">${ic("trash", 16)}</button></li>`).join("")}</ul>` : ""}
      ${view.map((g) => `<h4>${esc(g.group)}</h4><div class="fb-cat">${g.list.filter((it) => it.kind !== "custom").map((it) => `
        <div class="fb-cat-item ${it.connected ? "on" : ""}">${ic(it.icon || "link", 18)}<span><b>${esc(it.name)}</b><small>${esc(it.about)}</small></span>
          ${it.connected ? `<em class="fb-badge">Forbundet</em>` : it.auth === "token" ? `<button class="btn sub sm" type="button" data-tokfor="${it.kind}">Tilføj</button>`
            : it.kind === "bank" ? `<button class="btn sub sm" type="button" data-gostep="bank">Vælg bank</button>`
            : `<button class="btn sm" type="button" data-connect="${it.kind}" ${it.ready ? "" : "disabled"}>Forbind</button>`}</div>`).join("")}</div>`).join("")}
      <h4>Egen MCP-server</h4>
      <form class="fb-form" id="fbCustom">
        <label>Adresse<input name="url" type="url" inputmode="url" required placeholder="https://…/mcp" autocomplete="off" autocapitalize="off" spellcheck="false"/></label>
        <label>Navn <small class="muted">(valgfrit)</small><input name="name" placeholder="Fx Notion" autocomplete="off"/></label>
        <label>Nøgle/token <small class="muted">(hvis tjenesten giver dig én – ellers logger du ind bagefter)</small><input name="token" type="password" autocomplete="off"/></label>
        <button class="btn" type="submit">${ic("link", 16)} Forbind</button>
      </form>
      ${(ctx.catalog || []).some((it) => !it.ready) ? `<details class="fb-more"><summary>Til ejeren: nøgler der gør ét tryk muligt</summary>
        <ol class="fb-how">
          <li><b>Google</b> (Gmail, Kalender, Drive, Kontakter): <a href="https://console.cloud.google.com/auth/overview/personal?apis=ws,wsmcp,tasksmcp&amp;clientType=web&amp;isAgent=true" target="_blank" rel="noopener">Googles personlige opsætning</a> (én side, ingen app-gennemgang; type Web application, "AI-powered agent" slået til) → kopiér klient-id og hemmelighed til <code>google_oauth_client_id</code> og <code>google_oauth_client_secret</code>. Godkendt redirect: <code>${esc(ctx.redirect)}</code></li>
          <li><b>Bank</b>: gratis konto hos Enable Banking → ny produktions-app (redirect som ovenfor) → link dine egne konti → læg app-id og privatnøgle i <code>enablebanking_app_id</code> og <code>enablebanking_private_key</code>.</li>
        </ol><button class="btn sub sm" type="button" data-gostep="keys">Åbn Konto → Nøgler</button></details>` : ""}`;
    wireOneTap(el);
    $$("[data-gostep]", el).forEach((b) => (b.onclick = () => { if (b.dataset.gostep === "keys") return nav("account"); openId = b.dataset.gostep; draw(); }));
    $$("[data-tokfor]", el).forEach((b) => (b.onclick = () => {
      const it = catItem(b.dataset.tokfor);
      const t = prompt(`${it.name}: indsæt ${it.key_help || "nøgle/token"}`);
      if (t && t.trim()) connectKind(b.dataset.tokfor, { token: t.trim() }, b);
    }));
    $$("[data-cdel]", el).forEach((b) => (b.onclick = async () => {
      if (!confirm("Fjern forbindelsen? Jarvis glemmer adgangen.")) return;
      try { await acc.api(`/api/connect/${encodeURIComponent(b.dataset.cdel)}`, { method: "DELETE" }); toast("Fjernet"); refresh(true); } catch (e) { toast(e.message, 6000); }
    }));
    $$("[data-cref]", el).forEach((b) => (b.onclick = async () => {
      b.disabled = true;
      try { const c = await acc.api(`/api/connect/${encodeURIComponent(b.dataset.cref)}/refresh`, { method: "POST" }); toast(c.status === "ok" ? `${c.name}: ${c.tools} værktøjer` : c.error, 6000); refresh(true); }
      catch (e) { toast(e.message, 6000); b.disabled = false; }
    }));
    el.querySelector("#fbCustom").onsubmit = (e) => {
      e.preventDefault();
      const fd = Object.fromEntries(new FormData(e.target));
      connectKind("custom", { url: fd.url.trim(), name: fd.name.trim(), token: fd.token.trim() }, e.target.querySelector("[type=submit]"));
    };
  },

  // ---------- iPhone ----------
  async telefon(el) {
    const P = await import("./push.js");
    const sup = P.support(), ph = ctx.phone || {};
    el.innerHTML = `
      <ul class="fb-checks">
        <li class="${ph.native || ph.standalone ? "ok" : ""}">${ic(ph.native || ph.standalone ? "check" : "plus", 16)}
          <span><b>På hjemmeskærmen</b><small>${ph.native ? "Du bruger iOS-appen." : ph.standalone ? "Jarvis kører som app." : "Safari → Del-ikonet → <b>Føj til hjemmeskærm</b>. Åbn derefter Jarvis fra ikonet."}</small></span></li>
        <li class="${ph.push || ph.native ? "ok" : ""}">${ic(ph.push || ph.native ? "check" : "plus", 16)}
          <span><b>Notifikationer</b><small>${ph.push ? "Slået til – morgenbrief og påmindelser kommer, også når appen er lukket." : sup.ok ? "Morgenbrief, påmindelser og ny Digital Post." : esc(sup.why)}</small></span>
          ${!ph.push && sup.ok ? `<button class="btn sm" type="button" id="fbPush">Slå til</button>` : ""}</li>
        <li>${ic("mic", 16)}<span><b>Siri og genveje</b><small>Lav en genvej “Spørg Jarvis” eller “Svar på besked” – så kan du dele direkte fra Beskeder.</small></span>
          <button class="btn ghost sm" type="button" id="fbShort">Genveje</button></li>
      </ul>`;
    const pb = el.querySelector("#fbPush");
    if (pb) pb.onclick = async () => { pb.disabled = true; try { await P.enable(); toast("Notifikationer slået til"); refresh(); } catch (e) { toast(e.message, 6000); pb.disabled = false; } };
    el.querySelector("#fbShort").onclick = () => nav("shortcuts");
  },
};

// =====================================================================================
// Status – dit overblik
// =====================================================================================
export async function renderStatus(mount, { go }) {
  if (document.body.dataset.tab && document.body.dataset.tab !== "status") return;
  const draw = (mailState, events, prog) => {
    const cards = statusCards({ tasks: state.tasks, bills: state.bills, mail: mailState, events, now: new Date(), prog });
    const name = (state.settings.profile?.navn || "").split(" ")[0];
    const h = new Date().getHours(), hi = h < 10 ? "Godmorgen" : h < 18 ? "Hej" : "Godaften";
    mount.innerHTML = `
      <div class="st-page">
        <header class="st-head"><div class="st-orb" aria-hidden="true"><i></i></div>
          <div><h2>${esc(hi)}${name ? ", " + esc(name) : ""}</h2><p class="st-line">${esc(statusLine(cards))}</p></div></header>
        <div class="st-grid">${cards.map((c) => `
          <button class="st-card ${c.tone || ""} ${c.off ? "off" : ""}" type="button" data-go="${c.off ? "forbind" : c.go}">
            <span class="st-top">${ic(c.icon, 16)}<span>${esc(c.title)}</span></span>
            <span class="st-val">${c.off ? "–" : c.value == null ? "…" : c.value}<small>${c.off ? "Ikke forbundet" : esc(c.unit)}${c.extra ? " · " + esc(c.extra) : ""}</small></span>
            ${c.items.length ? `<span class="st-items">${c.items.map((x) => `<span>${esc(x)}</span>`).join("")}</span>` : ""}
          </button>`).join("")}</div>
        <div class="st-act">
          <button class="btn" type="button" id="stAsk">${ic("spark", 16)} Jarvis, giv mig overblikket</button>
          <button class="btn sub" type="button" data-go="forbind">${ic("bolt", 16)} Forbindelser</button>
        </div>
      </div>`;
    $$("[data-go]", mount).forEach((b) => (b.onclick = () => go(b.dataset.go)));
    mount.querySelector("#stAsk").onclick = () => ask("Giv mig et kort overblik over min dag: aftaler, opgaver, mail, Digital Post og regninger. Hvad skal jeg gøre først?");
  };
  draw(acc.isConnected() ? { connected: true, list: null } : null, [], cachedProgress());
  if (!acc.isConnected()) return;
  const safe = (p) => p.then((x) => x, () => null);
  // Alle konti: den samlede indbakke og kalender (falder tilbage til hovedkontoen/CalDAV på en ældre server)
  const oldMail = () => acc.mail.account().then((a) => (a.connected ? acc.mail.inbox("", false).then((list) => ({ connected: true, list })) : { connected: false }));
  const [m, ev] = await Promise.all([
    safe(acc.api("/api/hub/inbox?limit=30").then((h) => (Array.isArray(h?.accounts) && Array.isArray(h?.messages)
      ? { connected: h.accounts.length > 0, list: h.messages } : oldMail()), oldMail)),
    safe(acc.api("/api/hub/agenda?days=2").then((h) => (Array.isArray(h?.events) ? h.events : acc.api("/api/calendar/events?days=2")),
      () => acc.api("/api/calendar/events?days=2"))),
  ]);
  if (mount.querySelector(":scope > .st-page")) draw(m || { connected: false }, ev || [], cachedProgress());   // brugeren kan være gået videre
  gatherCtx().catch(() => {});
}
